/**
 * ปริศนาฆาตกรรม — ส่วนที่ผูกกับ socket/timer/คลังคดี/สถิติ (engine ล้วนอยู่ที่ games/mysteryEngine.js)
 * จอดับ/หลุดไม่ทำให้เกมจบ — จบเฉพาะเมื่อ app.js เรียก handleLeft หลังหมดเวลากันที่นั่ง
 * (ระหว่างเกมกัน 30 นาที · ห้องรอ/หลังจบเกมสั้นกว่านั้น ตาม roomManager.getOfflineGraceMs)
 */
const engine = require('./mysteryEngine');
const contentMemory = require('../managers/contentMemory');

const MODE = 'mystery';
// ผลแบบนี้นับสถิติ (หัวห้องสั่งจบ / คนออกจนเหลือไม่พอ = ไม่นับ)
const RECORDED_REASONS = new Set(['vote', 'killer-left']);

module.exports = function createMysteryRuntime(getDeps) {
    const timers = new Map();
    const deps = () => getDeps();
    const isRoom = room => !!(room && room.settings && room.settings.gameMode === MODE);

    function clearTimers(roomId) {
        const timer = timers.get(roomId);
        if (timer) { clearTimeout(timer.id); timers.delete(roomId); }
    }

    function report(room, label, error) {
        if (typeof deps().reportGameError === 'function') deps().reportGameError(room, '[mystery] ' + label, error);
        console.error('[mystery] ' + label + ':', error.message);
    }

    function syncPhaseTimer(room) {
        if (!isRoom(room)) return;
        const endsAt = engine.nextDeadline(room);
        if (!endsAt) { clearTimers(room.roomId); return; }
        const existing = timers.get(room.roomId);
        if (existing && existing.endsAt === endsAt) return;
        clearTimers(room.roomId);
        const id = setTimeout(() => {
            timers.delete(room.roomId);
            const current = deps().roomManager.getRoom(room.roomId);
            if (!isRoom(current)) return;
            try {
                engine.autoResolvePhase(current);
                emitRoomState(current);
            } catch (error) { report(current, 'auto resolve failed', error); }
        }, Math.max(100, endsAt - Date.now()));
        timers.set(room.roomId, { id, endsAt });
    }

    function buildPayload(room, playerId) {
        if (!isRoom(room)) return null;
        return { ...engine.buildClientState(room, playerId), serverNow: Date.now() };
    }

    // ส่งทีละ socket: การ์ดตัวละคร/เบาะแสส่วนตัว/โหวตของตัวเองห้ามออกทาง room broadcast
    function emitState(room, targetSocketId = null, playerId = null) {
        if (!isRoom(room)) return;
        const { io } = deps();
        syncPhaseTimer(room);
        if (targetSocketId && playerId) {
            io.to(targetSocketId).emit('mystery_state', buildPayload(room, playerId));
            return;
        }
        const targets = new Map();
        (room.players || []).forEach(p => { if (p.socketId) targets.set(p.socketId, p.playerId); });
        const members = new Set((room.players || []).map(p => p.playerId));
        const live = io.sockets && io.sockets.sockets;
        if (live && typeof live.forEach === 'function') {
            live.forEach(sock => { if (sock.connected && sock.roomId === room.roomId && members.has(sock.playerId)) targets.set(sock.id, sock.playerId); });
        }
        const cache = new Map();
        targets.forEach((pid, socketId) => {
            if (!cache.has(pid)) cache.set(pid, buildPayload(room, pid));
            io.to(socketId).emit('mystery_state', cache.get(pid));
        });
    }

    function recordStats(room) {
        const state = room.gameState;
        const result = state.result;
        if (!result || !RECORDED_REASONS.has(result.reason)) return;
        const { statsManager } = deps();
        if (!statsManager || typeof statsManager.recordGameEnd !== 'function') return;
        statsManager.recordGameEnd(room.roomId, {
            mode: MODE,
            roomName: room.name,
            caught: result.caught === true,
            killerId: result.killerId,
            caseId: result.caseId,
            caseTitle: state.case ? state.case.title : null,
            players: (state.players || []).filter(p => p.characterId).map(p => ({
                playerId: p.playerId,
                name: p.name,
                kind: p.kind,
                votedKiller: state.votes ? state.votes[p.playerId] === result.killerId : false
            }))
        });
    }

    function finalizeIfNeeded(room) {
        const state = room?.gameState;
        if (!state || state.mode !== MODE || state.status !== 'finished' || state.finalizedAt) return;
        const { notifyGameEndAfterRecord, scheduleFinishedGameReturnToLobby } = deps();
        state.finalizedAt = new Date().toISOString();
        clearTimers(room.roomId);
        try { recordStats(room); } catch (error) { report(room, 'record stats failed', error); }
        notifyGameEndAfterRecord(room);
        scheduleFinishedGameReturnToLobby(room);
    }

    function emitRoomState(room) {
        if (!isRoom(room)) return;
        const { io, buildRoomUpdatePayload } = deps();
        finalizeIfNeeded(room);
        emitState(room);
        io.to(room.roomId).emit('roomUpdate', buildRoomUpdatePayload(room));
    }

    /** คนหลุด/กลับมา: ระหว่างเกมคำนวณเฟสใหม่แล้วส่งทั้งห้อง · นอกเกมส่ง state ให้คนที่เพิ่งกลับมา */
    function handlePresence(room, targetSocketId = null, playerId = null) {
        if (!isRoom(room)) return;
        if (room.gameState?.status !== 'playing') {
            if (targetSocketId && playerId) emitState(room, targetSocketId, playerId);
            return;
        }
        try { engine.refreshPresence(room); } catch (error) { report(room, 'presence failed', error); }
        emitRoomState(room);
    }

    function recover(room) {
        if (!isRoom(room) || room.gameState?.status !== 'playing') return;
        const endsAt = engine.nextDeadline(room);
        if (endsAt && endsAt <= Date.now()) {
            try { engine.autoResolvePhase(room); } catch (error) { report(room, 'recover failed', error); }
            emitRoomState(room);
            return;
        }
        syncPhaseTimer(room);
    }

    // ห้องที่ถูกเก็บกวาด: เลื่อนเฟสที่เลยเวลาแล้วเท่านั้น (ห้ามจบเกมเพราะคนหลุด)
    function forceResolve(room) {
        recover(room);
    }

    function handleLeft(room, playerId) {
        if (isRoom(room)) engine.handlePlayerLeft(room, playerId);
    }

    function startGame(room) {
        const { caseManager } = deps();
        clearTimers(room.roomId);
        const seated = (room.players || []).filter(p => p.socketId);
        const playerIds = contentMemory.playersIn({ players: seated });
        const caseObj = caseManager.drawCase(playerIds);
        if (!caseObj) throw new Error('ยังไม่มีคดีพร้อมเล่น ลองใหม่อีกครั้ง');
        engine.startGame(room, caseObj);
    }

    /** รายงาน "คดีนี้ไขไม่ได้" — หลังจบเกม และเฉพาะคนที่นั่งเล่นจนจบ (ที่นั่งที่ออกไปแล้วรายงานไม่ได้) */
    function reportCase(room, playerId) {
        const state = room.gameState;
        if (!state || state.mode !== MODE || state.status !== 'finished' || !state.result) throw new Error('รายงานคดีได้หลังจบเกมเท่านั้น');
        // คนที่ออกแล้วกลับเข้าห้องตอนจบเกม: roomManager เพิ่ม entry ใหม่ (ไม่มีตัวละคร) — ที่นั่งเดิมยังเป็น left จึงยังรายงานไม่ได้
        if (!(state.players || []).some(p => p.playerId === playerId && p.characterId && !p.left)) throw new Error('คุณไม่ได้เล่นคดีนี้');
        return deps().caseManager.report(state.result.caseId, playerId);
    }

    function gameEndNotification(room) {
        const state = room.gameState || {};
        const result = state.result || {};
        const killerChar = state.case ? state.case.characters.find(c => c.id === result.killerId) : null;
        const killerSeat = (state.players || []).find(p => p.characterId === result.killerId);
        const who = killerChar ? `${killerChar.name}${killerSeat ? ` (${killerSeat.name})` : ''}` : 'ไม่ทราบ';
        const reasonText = {
            vote: result.caught ? 'จับฆาตกรได้!' : 'ฆาตกรลอยนวล',
            'killer-left': 'ฆาตกรออกจากเกม ฝ่ายผู้บริสุทธิ์ชนะ',
            abandoned: 'ผู้เล่นเหลือไม่พอ จบคดี',
            'host-ended': 'หัวห้องจบเกม'
        }[result.reason] || 'จบคดี';
        const title = state.case ? state.case.title : '';
        return {
            chatMessage: `ปิดคดี${title ? ` "${title}"` : ''} — ${reasonText} · ฆาตกรคือ ${who}`,
            chatColor: '#ef5350',
            logMessage: `🔎 ปริศนาฆาตกรรม จบ — ${reasonText} · ฆาตกร ${who}${title ? ` · ${title}` : ''}`,
            logType: 'success',
            meta: { winnerName: null, playerCount: (state.players || []).filter(p => p.characterId).length, caseId: result.caseId || null, caught: result.caught === true, reason: result.reason || null }
        };
    }

    return {
        MODE, engine, isRoom, clearTimers, syncPhaseTimer, buildPayload, emitState, emitRoomState,
        finalizeIfNeeded, handlePresence, recover, forceResolve, handleLeft, startGame, reportCase, gameEndNotification
    };
};

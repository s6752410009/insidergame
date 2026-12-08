/**
 * ปริศนาฆาตกรรม — ส่วนที่ผูกกับ socket/timer/คลังคดี/สถิติ (engine ล้วนอยู่ที่ games/mysteryEngine.js)
 * จอดับ/หลุดไม่ทำให้เกมจบ — จบเฉพาะเมื่อ app.js เรียก handleLeft หลังหมดเวลากันที่นั่ง
 * (ระหว่างเกมกัน 30 นาที · ห้องรอ/หลังจบเกมสั้นกว่านั้น ตาม roomManager.getOfflineGraceMs)
 */
const engine = require('./mysteryEngine');
const contentMemory = require('../managers/contentMemory');

const MODE = 'mystery';
const isBotId = id => String(id || '').startsWith('bot_');
// บอททดสอบ: หน่วงพอให้คนเห็นว่าบอททำอะไร · บอทผู้เล่ารอให้คนอ่านบทบนจอตัวเองก่อน
const BOT_MS = () => Number(process.env.MYSTERY_BOT_MS) || 1200;
const BOT_NARRATE_MS = () => Number(process.env.MYSTERY_BOT_NARRATE_MS) || 8000;
// ผลแบบนี้นับสถิติ (หัวห้องสั่งจบ / คนออกจนเหลือไม่พอ = ไม่นับ)
const RECORDED_REASONS = new Set(['vote', 'killer-left']);

module.exports = function createMysteryRuntime(getDeps) {
    const timers = new Map();
    const botTimers = new Map();
    const botAddInFlight = new Set();
    const deps = () => getDeps();
    const isRoom = room => !!(room && room.settings && room.settings.gameMode === MODE);

    function clearBotTimer(roomId) {
        const timer = botTimers.get(roomId);
        if (timer) { clearTimeout(timer.id); botTimers.delete(roomId); }
    }

    function clearTimers(roomId) {
        const timer = timers.get(roomId);
        if (timer) { clearTimeout(timer.id); timers.delete(roomId); }
        clearBotTimer(roomId);
    }

    /** เกมที่มีบอทนั่งอยู่ = เกมทดสอบ (ไม่นับสถิติ/รอบเล่นของคดี/รายงานคดี) */
    function hasBotSeat(room) {
        const state = room && room.gameState;
        if (!state || state.mode !== MODE) return false;
        const list = state.case ? (state.players || []).filter(p => p.characterId) : (room.players || []);
        return list.some(p => isBotId(p.playerId));
    }

    /** แอดมินเว็บที่นั่งเล่นอยู่ใช้ /m ดูเฉลย = เกมนี้ไม่นับเหมือนเกมที่มีบอท */
    function hasAdminPeek(room) {
        const state = room && room.gameState;
        return !!(state && state.mode === MODE && state.adminPeeked);
    }

    function isTestGame(room) {
        return hasBotSeat(room) || hasAdminPeek(room);
    }

    function testReason(room) {
        if (hasBotSeat(room)) return 'bots';
        return hasAdminPeek(room) ? 'admin-reveal' : null;
    }

    /** /m: ตั้งธงเกมทดสอบเมื่อคนขอเป็นที่นั่งในเกมที่กำลังเล่น · คืน true ถ้าตั้งใหม่ */
    function markAdminPeek(room, playerId) {
        const state = room && room.gameState;
        if (!state || state.mode !== MODE || state.status !== 'playing' || state.adminPeeked) return false;
        const seated = (state.players || []).some(p => p.playerId === playerId && p.characterId && !p.left);
        if (!seated) return false;
        state.adminPeeked = true;
        return true;
    }

    // ---------- บอท: เรียกคำสั่งปกติของ engine (พร้อม step ปัจจุบัน) ให้ engine ตรวจกติกาเอง ----------

    function activeBots(room) {
        const state = room.gameState;
        return (state.players || []).filter(p => p.characterId && !p.left && isBotId(p.playerId)
            && (room.players || []).some(e => e.playerId === p.playerId));
    }

    function botPlan(room) {
        const state = room.gameState;
        if (!state || state.mode !== MODE || state.status !== 'playing') return null;
        const bots = activeBots(room);
        if (!bots.length) return null;
        if (state.phase === 'reveal') {
            const ids = bots.filter(b => !state.ready[b.playerId]).map(b => b.playerId);
            return ids.length ? { delay: BOT_MS(), ids, act: (r, id, ctx) => engine.markReady(r, id, ctx) } : null;
        }
        if (state.phase === 'narrate') {
            return isBotId(state.narratorId) && bots.some(b => b.playerId === state.narratorId)
                ? { delay: BOT_NARRATE_MS(), ids: [state.narratorId], act: (r, id, ctx) => engine.finishNarration(r, id, ctx) } : null;
        }
        if (state.phase === 'discuss') {
            // บอทไม่ข้ามช่วงคุยเอง (คนต้องมีเวลาอ่านเบาะแส) — ตามหลังเมื่อคนจริง "ทุกคน" กด "พร้อมไปต่อ" แล้ว
            // (ไม่งั้นโต๊ะคน 2 + บอท 2 คนเดียวกดแล้วบอทโหวตทับคนที่ยังอ่านอยู่) · ไม่ครบ = รอหมดเวลาคุยตามปกติ
            const humans = (state.players || []).filter(p => p.characterId && !p.left && !isBotId(p.playerId));
            const humanSkipped = humans.length > 0 && humans.every(p => state.skips[p.playerId]);
            const ids = bots.filter(b => !state.skips[b.playerId]).map(b => b.playerId);
            return humanSkipped && ids.length ? { delay: Math.min(BOT_MS(), 400), ids, act: (r, id, ctx) => engine.voteSkip(r, id, ctx) } : null;
        }
        if (state.phase === 'vote') {
            const ids = bots.filter(b => state.votes[b.playerId] === undefined).map(b => b.playerId);
            return ids.length ? {
                delay: BOT_MS(),
                ids,
                act: (r, id, ctx) => {
                    const options = engine.buildClientState(r, id).voteOptions || [];
                    if (!options.length) return;
                    engine.submitVote(r, id, options[Math.floor(Math.random() * options.length)].id, ctx);
                }
            } : null;
        }
        return null;
    }

    function scheduleBots(room) {
        if (!isRoom(room)) return;
        const plan = botPlan(room);
        if (!plan) { clearBotTimer(room.roomId); return; }
        const state = room.gameState;
        const key = state.step + ':' + state.phase;
        const existing = botTimers.get(room.roomId);
        if (existing && existing.key === key) return;
        clearBotTimer(room.roomId);
        const id = setTimeout(() => {
            botTimers.delete(room.roomId);
            const current = deps().roomManager.getRoom(room.roomId);
            if (!isRoom(current) || current.gameState?.status !== 'playing' || current.gameState.step + ':' + current.gameState.phase !== key) return;
            const next = botPlan(current);
            if (!next) return;
            const step = current.gameState.step;
            for (const botId of next.ids) {
                if (current.gameState.step !== step || current.gameState.status !== 'playing') break;
                try { next.act(current, botId, { step }); } catch (error) { report(current, 'bot action failed', error); }
            }
            emitRoomState(current);
        }, plan.delay);
        botTimers.set(room.roomId, { id, key });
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
        const view = engine.buildClientState(room, playerId);
        view.players = (view.players || []).map(p => (isBotId(p.playerId) ? { ...p, isBot: true } : p));
        return { ...view, testGame: isTestGame(room), testReason: testReason(room), serverNow: Date.now() };
    }

    // ส่งทีละ socket: การ์ดตัวละคร/เบาะแสส่วนตัว/โหวตของตัวเองห้ามออกทาง room broadcast
    function emitState(room, targetSocketId = null, playerId = null) {
        if (!isRoom(room)) return;
        const { io } = deps();
        syncPhaseTimer(room);
        scheduleBots(room);
        if (targetSocketId && playerId) {
            io.to(targetSocketId).emit('mystery_state', buildPayload(room, playerId));
            return;
        }
        const targets = new Map();
        (room.players || []).forEach(p => { if (p.socketId && !isBotId(p.playerId)) targets.set(p.socketId, p.playerId); });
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
        // เกมทดสอบ (มีบอท หรือแอดมินที่นั่งเล่นใช้ /m): ไม่นับสถิติของใครเลย
        if (isTestGame(room)) return;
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
        scheduleBots(room);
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
        const seated = (room.players || []).filter(p => p.socketId || isBotId(p.playerId));
        const playerIds = contentMemory.playersIn({ players: seated.filter(p => !isBotId(p.playerId)) });
        // เกมทดสอบ: เลือกคดีที่คนจริงยังไม่เคยเล่น แต่ไม่จำว่าเล่นแล้ว และไม่นับรอบเล่นของคดี
        const testGame = seated.some(p => isBotId(p.playerId));
        const caseObj = caseManager.drawCase(playerIds, { record: !testGame });
        if (!caseObj) throw new Error('ยังไม่มีคดีพร้อมเล่น ลองใหม่อีกครั้ง');
        engine.startGame(room, caseObj);
    }

    /** รายงาน "คดีนี้ไขไม่ได้" — หลังจบเกม และเฉพาะคนที่นั่งเล่นจนจบ (ที่นั่งที่ออกไปแล้วรายงานไม่ได้) */
    function reportCase(room, playerId) {
        const state = room.gameState;
        if (!state || state.mode !== MODE || state.status !== 'finished' || !state.result) throw new Error('รายงานคดีได้หลังจบเกมเท่านั้น');
        if (hasBotSeat(room)) throw new Error('เกมทดสอบที่มีบอท รายงานคดีไม่ได้');
        if (hasAdminPeek(room)) throw new Error('เกมทดสอบ (แอดมินดูเฉลยแล้ว) รายงานคดีไม่ได้');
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
        const testGame = isTestGame(room);
        const testNote = hasBotSeat(room) ? ' · เกมทดสอบ มีบอท ไม่นับสถิติ' : ' · เกมทดสอบ แอดมินใช้ /m ไม่นับสถิติ';
        return {
            chatMessage: `ปิดคดี${title ? ` "${title}"` : ''} — ${reasonText} · ฆาตกรคือ ${who}`,
            chatColor: '#ef5350',
            logMessage: `🔎 ปริศนาฆาตกรรม จบ — ${reasonText} · ฆาตกร ${who}${title ? ` · ${title}` : ''}${testGame ? testNote : ''}`,
            logType: 'success',
            meta: { winnerName: null, playerCount: (state.players || []).filter(p => p.characterId).length, caseId: result.caseId || null, caught: result.caught === true, reason: result.reason || null, ranked: !testGame }
        };
    }

    return {
        MODE, engine, isRoom, isBotId, botAddInFlight, hasBotSeat, isTestGame, markAdminPeek, scheduleBots, clearTimers, syncPhaseTimer, buildPayload, emitState, emitRoomState,
        finalizeIfNeeded, handlePresence, recover, forceResolve, handleLeft, startGame, reportCase, gameEndNotification
    };
};

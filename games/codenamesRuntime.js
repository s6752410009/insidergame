/**
 * สายลับคำใบ้ — ส่วนฝั่งเซิร์ฟเวอร์ที่ผูกกับ socket/timer (แยกจาก app.js ให้ merge ง่าย)
 * engine ล้วนอยู่ที่ games/codenamesEngine.js — ไฟล์นี้แค่เดินนาฬิกา ยิง state ทีละ socket และบันทึกสถิติ
 *
 * ใช้: const codenames = require('./games/codenamesRuntime')(() => ({ io, roomManager, ... }))
 * getDeps ถูกเรียกตอนใช้งานจริง (ไม่ใช่ตอน require) จึงไม่ติดลำดับประกาศใน app.js
 *
 * ความลับ: กุญแจ (สีการ์ดที่ยังไม่เปิด) ห้ามออกทาง io.to(room) — ส่งทีละ socket ผ่าน buildClientState เท่านั้น
 */

const engine = require('./codenamesEngine');
const botKit = require('./partyBotKit');
const { createCodenamesBotPlan } = require('./codenamesBots');

const MODE = 'codenames';
const TICK_MS = Number(process.env.CODENAMES_TICK_MS) || 1000;

module.exports = function createCodenamesRuntime(getDeps) {
    const tickers = new Map();
    const deps = () => getDeps();

    function isRoom(room) {
        return !!(room && room.settings && room.settings.gameMode === MODE);
    }

    function isPlaying(room) {
        return isRoom(room) && room.gameState && room.gameState.status === 'playing';
    }

    // บอท (games/codenamesBots.js): ตั้งเวลาใหม่ทุกครั้งที่ยิง state
    const botPlan = createCodenamesBotPlan(engine, room => emitRoomState(room));
    const bots = botKit.createBotScheduler({
        label: MODE,
        getRoom: roomId => deps().roomManager.getRoom(roomId),
        isRoom: room => isPlaying(room),
        plan: room => botPlan(room),
        report: (room, error) => { if (typeof deps().reportGameError === 'function') deps().reportGameError(room, '[codenames] bot action failed', error); }
    });

    function clearTimers(roomId) {
        bots.clear(roomId);
        const handle = tickers.get(roomId);
        if (handle) {
            clearInterval(handle);
            tickers.delete(roomId);
        }
    }

    // นาฬิกาเดียวต่อห้อง: หมดเวลา/หัวหน้าหลุด/ทีมไม่มีคนเล่น ตัดสินใน engine.tick
    function ensureTicker(room) {
        if (!isPlaying(room)) {
            clearTimers(room && room.roomId);
            return;
        }
        if (tickers.has(room.roomId)) return;
        const roomId = room.roomId;
        const handle = setInterval(() => {
            const current = deps().roomManager.getRoom(roomId);
            if (!isPlaying(current)) {
                clearTimers(roomId);
                if (isRoom(current)) finalizeIfNeeded(current);
                return;
            }
            try {
                if (engine.tick(current, Date.now())) emitRoomState(current);
            } catch (error) {
                if (typeof deps().reportGameError === 'function') deps().reportGameError(room, '[codenames] tick failed', error);
                console.error('[codenames] tick failed:', error.message);
            }
        }, TICK_MS);
        if (typeof handle.unref === 'function') handle.unref();
        tickers.set(roomId, handle);
    }

    function buildPayload(room, playerId) {
        if (!isRoom(room)) return null;
        return engine.buildClientState(room, playerId, Date.now());
    }

    function emitState(room, targetSocketId = null, playerId = null) {
        if (!isRoom(room)) return;
        const { io } = deps();
        ensureTicker(room);
        if (!targetSocketId) bots.schedule(room);
        if (targetSocketId && playerId) {
            io.to(targetSocketId).emit('codenamesState', buildPayload(room, playerId));
            return;
        }
        (room.players || []).forEach(player => {
            if (player.socketId && !String(player.playerId).startsWith('bot_')) {
                io.to(player.socketId).emit('codenamesState', buildPayload(room, player.playerId));
            }
        });
    }

    function flushHistoryToLogs(room) {
        const history = room.gameState && room.gameState.history;
        if (!Array.isArray(history) || !history.length) return;
        const { io, addServerLog } = deps();
        const lastAt = Number(room.gameState.lastLoggedHistoryAt) || 0;
        const fresh = history.filter(item => item && item.at && new Date(item.at).getTime() > lastAt);
        fresh.forEach(item => {
            if (!['assassin', 'promote', 'finished', 'left'].includes(item.kind)) return;
            addServerLog(io, 'game', room.roomId, `🕵️ ${item.icon || ''} ${item.text || ''}`.replace(/\s+/g, ' ').trim(),
                item.kind === 'promote' || item.kind === 'left' ? 'warning' : 'info',
                { gameMode: MODE, meta: { kind: item.kind || null, event: 'codenames_history' } });
        });
        if (fresh.length) {
            room.gameState.lastLoggedHistoryAt = new Date(fresh[fresh.length - 1].at).getTime();
        }
    }

    function finalizeIfNeeded(room) {
        const state = room && room.gameState;
        if (!state || state.phase !== 'finished' || state.statsRecordedAt) return;
        const { statsManager, notifyGameEndAfterRecord, scheduleFinishedGameReturnToLobby } = deps();
        state.statsRecordedAt = new Date().toISOString();
        // โหมดร่วมมือไม่มีทีมคู่แข่งจริง — ลงประวัติผลทีมให้ทุกคนในทีม แต่ไม่นับอันดับ/อัตราชนะ (กันปั๊มชนะ)
        // มีบอทร่วมเล่น = เกมทดสอบ ไม่นับ
        const withBots = (state.roster || []).some(p => botKit.isBotId(p.playerId));
        if (state.winner && !withBots) {
            try {
                const result = engine.buildResult(room);
                statsManager.recordGameEnd(room.roomId, { ...result, roomName: room.name });
            } catch (error) {
                if (typeof deps().reportGameError === 'function') deps().reportGameError(room, '[codenames] record stats failed', error);
                console.error('[codenames] record stats failed:', error.message);
            }
        }
        clearTimers(room.roomId);
        notifyGameEndAfterRecord(room);
        scheduleFinishedGameReturnToLobby(room);
    }

    function emitRoomState(room) {
        if (!isRoom(room)) return;
        const { io, buildRoomUpdatePayload, roomManager } = deps();
        flushHistoryToLogs(room);
        finalizeIfNeeded(room);
        emitState(room);
        io.to(room.roomId).emit('roomUpdate', buildRoomUpdatePayload(room));
        if (roomManager && typeof roomManager.schedulePersistRooms === 'function') roomManager.schedulePersistRooms();
    }

    // หลังรีสตาร์ต: เดินนาฬิกาต่อ (เฟสที่เลยเวลาแล้วจะถูกตัดสินใน tick แรก) · จบแล้วแต่ยังไม่บันทึก = บันทึก
    function recover(room) {
        if (!isRoom(room)) return;
        if (room.gameState && room.gameState.phase === 'finished') {
            if (room.gameState.statsRecordedAt) {
                // รีสตาร์ตตอนอยู่หน้าจบ: ตัวจับเวลากลับห้องหายไปกับ process เดิม → ตั้งใหม่ ไม่งั้นค้างหน้าจบ
                deps().scheduleFinishedGameReturnToLobby(room);
                return;
            }
            finalizeIfNeeded(room);
            return;
        }
        ensureTicker(room);
        bots.schedule(room);
    }

    function handleLeft(room, playerId) {
        if (!isRoom(room)) return;
        engine.handlePlayerLeft(room, playerId, Date.now());
    }

    function startGame(room) {
        clearTimers(room.roomId);
        engine.startGame(room, Math.random, Date.now());
        ensureTicker(room);
    }

    // ---- ห้องรอ: เลือกทีม/บท ----
    function pickTeam(room, playerId, choice) {
        if (!isRoom(room)) throw new Error('ห้องนี้ไม่ใช่สายลับคำใบ้');
        return engine.pickTeam(room, playerId, choice || {});
    }

    function shuffleTeams(room, playerId) {
        if (!isRoom(room)) throw new Error('ห้องนี้ไม่ใช่สายลับคำใบ้');
        if (room.admin !== playerId) throw new Error('เฉพาะหัวหน้าห้องที่สุ่มทีมได้');
        return engine.shuffleTeams(room, Math.random);
    }

    // หัวหน้าห้องข้ามเทิร์นที่ค้าง (engine ตรวจว่าค้างนานพอ)
    function hostSkipTurn(room, playerId, context) {
        if (!isRoom(room)) throw new Error('ห้องนี้ไม่ใช่สายลับคำใบ้');
        return engine.hostSkipTurn(room, playerId, room.admin === playerId, context, Date.now());
    }

    function startBlockReason(room) {
        if (!isRoom(room)) return null;
        return engine.getStartBlockReason(room);
    }

    function gameEndNotification(room) {
        const state = room.gameState || {};
        const label = state.winner ? engine.TEAM_LABEL[state.winner] : null;
        const reason = {
            words: 'เจอสายลับครบ',
            gift: 'อีกทีมเปิดคำสุดท้ายให้',
            assassin: 'อีกทีมเปิดเจอมือสังหาร',
            forfeit: 'อีกทีมไม่เหลือผู้เล่น'
        }[state.winReason] || '';
        let text = label ? `${label}ชนะ!${reason ? ' — ' + reason : ''}` : 'จบเกม ไม่มีผู้ชนะ';
        if (state.coop && state.winner) {
            text = state.winner === state.coop.team
                ? `โหมดร่วมมือ ชนะ! คะแนน ${state.coopScore || 0}/${engine.OTHER_TEAM_CARDS}`
                : `โหมดร่วมมือ แพ้ — ${{ assassin: 'เจอมือสังหาร', gift: 'เปิดสายลับฝ่ายตรงข้ามใบสุดท้าย', covered: 'ฝ่ายตรงข้ามถูกปิดครบ' }[state.winReason] || 'ลองใหม่'}`;
        }
        const playerCount = (state.roster || []).filter(p => p.team && !p.left).length;
        return {
            chatMessage: `จบเกมสายลับคำใบ้! ${text}`,
            chatColor: state.winner === 'blue' ? '#7cb4ff' : '#ff8a7a',
            logMessage: `🕵️ สายลับคำใบ้ จบ — ${text} · ${state.turnNumber || 0} เทิร์น · ${playerCount} คน`,
            logType: 'success',
            meta: { winner: state.winner || null, winReason: state.winReason || null, playerCount, turns: state.turnNumber || 0 }
        };
    }

    // บอทที่หัวห้องเพิ่งเติม: จัดลงทีม/บทให้เลย (เริ่มเกมได้ทันที หรือกดสุ่มทีมใหม่ก็ได้)
    function seatBots(room, botIds) {
        if (!isRoom(room)) return;
        (botIds || []).forEach(id => engine.assignBotSeat(room, id));
    }

    return {
        MODE,
        engine,
        seatBots,
        isRoom,
        clearTimers,
        ensureTicker,
        buildPayload,
        emitState,
        emitRoomState,
        finalizeIfNeeded,
        recover,
        handleLeft,
        startGame,
        pickTeam,
        shuffleTeams,
        hostSkipTurn,
        startBlockReason,
        gameEndNotification
    };
};

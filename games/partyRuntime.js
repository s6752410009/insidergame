/**
 * ใครน่าจะ… — ส่วนที่ผูกกับ socket/timer (engine ล้วนอยู่ที่ games/partyEngine.js)
 * ไม่บันทึกสถิติ/อันดับ (statsManager.recordGameEnd ไม่รู้จักโหมดนี้ จะเขียนเป็น Insider)
 */
const engine = require('./partyEngine');
const botKit = require('./partyBotKit');

const MODE = 'party';

module.exports = function createPartyRuntime(getDeps) {
    const timers = new Map();
    const deps = () => getDeps();
    const isRoom = room => !!(room && room.settings && room.settings.gameMode === MODE);

    // บอท: โหวตลับช่วงคำถาม (ใครน่าจะ = สุ่มคนอื่นในวง, ไม่เคย = สุ่ม เคย/ไม่เคย) · ไม่กดรอบถัดไปเอง ให้คนจริงคุมจังหวะ
    const bots = botKit.createBotScheduler({
        label: 'party',
        getRoom: roomId => deps().roomManager.getRoom(roomId),
        isRoom: room => isRoom(room) && room.gameState?.status === 'playing',
        report: (room, error) => report(room, 'bot action failed', error),
        plan(room) {
            const state = room.gameState;
            if (state.phase !== 'question' || !state.question) return null;
            const inRoom = new Set((room.players || []).map(p => p.playerId));
            const waiting = (state.players || []).filter(p => p.active && inRoom.has(p.playerId) && botKit.isBotId(p.playerId) && state.votes[p.playerId] === undefined);
            if (!waiting.length) return null;
            return {
                key: `q:${state.step}:${waiting.map(p => p.playerId).join(',')}`,
                delay: botKit.thinkMs(2500, 6000),
                run(current) {
                    const s = current.gameState;
                    for (const bot of waiting) {
                        if (s.phase !== 'question' || s.status !== 'playing') break;
                        let value;
                        if (s.question.kind === 'mostlikely') {
                            const targets = (s.players || []).filter(p => p.active && p.playerId !== bot.playerId && inRoom.has(p.playerId));
                            value = botKit.pick(targets)?.playerId;
                        } else {
                            value = Math.random() < 0.45 ? 'yes' : 'no';
                        }
                        if (value) engine.submitVote(current, bot.playerId, value);
                    }
                    emitRoomState(current);
                }
            };
        }
    });

    function clearTimers(roomId) {
        const timer = timers.get(roomId);
        if (timer) { clearTimeout(timer.id); timers.delete(roomId); }
        bots.clear(roomId);
    }

    function report(room, label, error) {
        if (typeof deps().reportGameError === 'function') deps().reportGameError(room, '[party] ' + label, error);
        console.error('[party] ' + label + ':', error.message);
    }

    function syncPhaseTimer(room) {
        if (!isRoom(room)) return;
        const state = room.gameState;
        if (!state || state.status !== 'playing' || !state.phaseEndsAt) { clearTimers(room.roomId); return; }
        const existing = timers.get(room.roomId);
        if (existing && existing.endsAt === state.phaseEndsAt) return;
        clearTimers(room.roomId);
        const id = setTimeout(() => {
            timers.delete(room.roomId);
            const current = deps().roomManager.getRoom(room.roomId);
            if (!isRoom(current)) return;
            try {
                engine.autoResolvePhase(current);
                emitRoomState(current);
            } catch (error) { report(room, 'auto resolve failed', error); }
        }, Math.max(100, state.phaseEndsAt - Date.now()));
        timers.set(room.roomId, { id, endsAt: state.phaseEndsAt });
    }

    function buildPayload(room, playerId) {
        if (!isRoom(room)) return null;
        return { ...engine.buildClientState(room, playerId), serverNow: Date.now() };
    }

    // ส่งทีละ socket: โหวตของตัวเองอยู่ใน payload ห้ามออกทาง room broadcast
    function emitState(room, targetSocketId = null, playerId = null) {
        if (!isRoom(room)) return;
        const { io } = deps();
        syncPhaseTimer(room);
        bots.schedule(room);
        if (targetSocketId && playerId) {
            io.to(targetSocketId).emit('partyState', buildPayload(room, playerId));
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
            io.to(socketId).emit('partyState', cache.get(pid));
        });
    }

    function finalizeIfNeeded(room) {
        const state = room?.gameState;
        if (!state || state.phase !== 'finished' || state.finalizedAt) return;
        const { notifyGameEndAfterRecord, scheduleFinishedGameReturnToLobby } = deps();
        state.finalizedAt = new Date().toISOString();
        clearTimers(room.roomId);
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

    function handlePresence(room) {
        if (!isRoom(room) || room.gameState?.status !== 'playing') return;
        try { engine.refreshPresence(room); } catch (error) { report(room, 'presence failed', error); }
        emitRoomState(room);
    }

    function recover(room) {
        if (!isRoom(room) || room.gameState?.status !== 'playing') return;
        if (room.gameState.phaseEndsAt && room.gameState.phaseEndsAt <= Date.now()) {
            engine.autoResolvePhase(room);
            emitRoomState(room);
            return;
        }
        syncPhaseTimer(room);
        bots.schedule(room);
    }

    function forceResolve(room) {
        if (!isRoom(room) || room.gameState?.status !== 'playing') return;
        if (room.gameState.phase === 'question') {
            room.gameState.phaseEndsAt = Date.now() - 1;
            engine.autoResolvePhase(room);
        }
        emitRoomState(room);
    }

    function handleLeft(room, playerId) {
        if (isRoom(room)) engine.handlePlayerLeft(room, playerId);
    }

    function startGame(room) {
        clearTimers(room.roomId);
        engine.startGame(room);
    }

    function gameEndNotification(room) {
        const state = room.gameState || {};
        const top = (engine.buildClientState(room, null).tally || [])[0];
        const text = top ? `โดนบ่อยสุด: ${top.name} (${top.hits} ครั้ง)` : 'ไม่มีใครโดนเลย';
        return {
            chatMessage: `จบวง! ${state.round || 0} รอบ · ${text}`,
            chatColor: '#ef5350',
            logMessage: `🫵 ใครน่าจะ… จบ — ${state.round || 0} รอบ · ${text}`,
            logType: 'success',
            meta: { winnerName: null, playerCount: (state.players || []).length, rounds: state.round || 0 }
        };
    }

    return { MODE, engine, isRoom, botAddInFlight: bots.addInFlight, clearTimers, syncPhaseTimer, buildPayload, emitState, emitRoomState, finalizeIfNeeded, handlePresence, recover, forceResolve, handleLeft, startGame, gameEndNotification };
};

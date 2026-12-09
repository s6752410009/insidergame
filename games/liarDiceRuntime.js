/**
 * เต๋าโกหก — ส่วนฝั่งเซิร์ฟเวอร์ที่ผูกกับ socket/timer (แบบเดียวกับ dummyRuntime / diceTableRuntime)
 * engine ล้วนอยู่ที่ games/liarDiceEngine.js — ไฟล์นี้ตั้งนาฬิกาต่อตา ขับบอท ยิง state กู้เกมหลังรีสตาร์ต และบันทึกสถิติ
 *
 * ใช้: const liardice = require('./games/liarDiceRuntime')(() => ({ io, roomManager, statsManager, ... }))
 * getDeps ถูกเรียกตอนใช้งานจริง (ไม่ใช่ตอน require) จึงไม่ติดลำดับประกาศใน app.js
 *
 * เดินช่วง: bidding (ตาเดียว นาฬิกาเดียว 20 วิ) → ตาถัดไป / reveal (เปิดถ้วย พัก REVEAL_MS) → รอบใหม่ / finished
 * นาฬิกาหมดช่วงทาย = engine.autoPlayTurn · ตาบอท = engine.playBotTurn — ทั้งคู่แนบ { turnNo, step } ที่จำไว้ตอนตั้ง
 * นาฬิกาหมดช่วงเปิดถ้วย = engine.resolveReveal({ round }) — idempotent (รอบนี้ปิดไปแล้ว = ไม่ทำอะไร) จึงหักเต๋า/เริ่มรอบใหม่ครั้งเดียว
 *   แม้รีสตาร์ตกลางช่วงเปิดถ้วย (เต๋าถูกหักตั้งแต่ call() ใน snapshot แล้ว — กู้แล้วแค่ปิดช่วงนี้)
 * state ไปที่ socket ของแต่ละคนผ่าน 'liardice_state' (engine.buildClientState ซ่อนเต๋าคนอื่นจนกว่าจะเปิดถ้วย)
 */

const engine = require('./liarDiceEngine');

const MODE = engine.MODE; // 'liardice'
const STATE_EVENT = 'liardice_state';
const LABEL = 'เต๋าโกหก';
const EMOJI = '🎲';
const BOT_DELAY_MIN_MS = Number(process.env.LIARDICE_BOT_DELAY_MS) || 1300;
const BOT_DELAY_JITTER_MS = Number(process.env.LIARDICE_BOT_JITTER_MS) || 900;
// เดินหน้าพลาด (engine โยน error) = ลองใหม่แบบถอยห่าง 150ms → ×2 … สูงสุด 30 วิ · รายงานครั้งแรกครั้งเดียวต่อ step
const RETRY_BASE_MS = 150;
const RETRY_CAP_MS = Number(process.env.LIARDICE_RETRY_CAP_MS) || 30000;

module.exports = function createLiarDiceRuntime(getDeps) {
    const phaseTimeouts = new Map();
    const botTimeouts = new Map();
    const botAddInFlight = new Set();
    const failures = new Map(); // roomId → { step, count } ของจังหวะที่เดินหน้าไม่สำเร็จติดกัน
    const deps = () => getDeps();

    function isMode(gameMode) {
        return gameMode === MODE;
    }

    function isRoom(room) {
        return !!(room && room.settings && isMode(room.settings.gameMode));
    }

    function isLive(room) {
        return isRoom(room) && !!room.gameState && room.gameState.mode === MODE
            && room.gameState.status === 'playing' && room.gameState.phase !== 'finished';
    }

    function report(room, label, error) {
        const { reportGameError } = deps();
        if (typeof reportGameError === 'function') reportGameError(room, `[liardice] ${label}`, error);
        console.error(`[liardice] ${label}:`, error && error.message ? error.message : error);
    }

    function clearPhaseTimer(roomId) {
        const timer = phaseTimeouts.get(roomId);
        if (timer) {
            clearTimeout(timer.timeoutId);
            phaseTimeouts.delete(roomId);
        }
    }

    function clearBotTimer(roomId) {
        const timer = botTimeouts.get(roomId);
        if (timer) {
            clearTimeout(timer.timeoutId);
            botTimeouts.delete(roomId);
        }
    }

    // ห้องปิด/จบ — ล้างทุก timer (ห้ามเรียกระหว่างเล่นปกติ นาฬิกาจะหยุด)
    function clearTimers(roomId) {
        clearPhaseTimer(roomId);
        clearBotTimer(roomId);
        failures.delete(roomId);
    }

    /** หน่วงเพิ่มเมื่อ step นี้เดินหน้าพลาดมาแล้ว (0 = ไม่เคยพลาด) */
    function retryDelay(room) {
        const f = failures.get(room.roomId);
        if (!f || f.step !== room.gameState.step) return 0;
        return Math.min(RETRY_CAP_MS, RETRY_BASE_MS * 2 ** f.count);
    }

    /** จดว่าพลาด · รายงานเฉพาะครั้งแรกของ step นั้น (ไม่ท่วม log ทุก 150ms) */
    function noteFailure(room, label, error) {
        const prev = failures.get(room.roomId);
        const step = room.gameState.step;
        const count = prev && prev.step === step ? prev.count + 1 : 1;
        failures.set(room.roomId, { step, count });
        if (count === 1) report(room, label, error);
    }

    function failureCount(roomId) {
        const f = failures.get(roomId);
        return f ? f.count : 0;
    }

    function label() {
        return LABEL;
    }

    /** เลขผลเกมที่คงที่ (ตั้งตอน createGame) — statsManager ใช้กันบันทึกซ้ำหลังกู้จาก snapshot เก่า */
    function resultIdOf(room) {
        return engine.resultIdOf(room);
    }

    /** ตัวกันของ timer: ตา + step ตอนตั้ง (ตาเปลี่ยน/state ขยับ = engine ปฏิเสธ) + รอบที่กำลังเปิดถ้วย */
    function guardOf(state) {
        return {
            turnNo: state.turn ? state.turn.no : null,
            step: state.step,
            round: state.phase === 'reveal' && state.reveal ? state.reveal.round : null
        };
    }

    /**
     * เดินหน้าหนึ่งจังหวะ (นาฬิกาหมด / ห้องร้าง / กู้หลังรีสตาร์ต)
     * bidding → เล่นแทนตานี้ (โกหก/ทายต่ำสุด) · reveal → ปิดช่วงเปิดถ้วย (รอบใหม่/จบเกม)
     * guard = { turnNo, step, round } ที่จำไว้ตอนตั้งนาฬิกา (ไม่ส่ง = ใช้ของปัจจุบัน)
     * reveal ใช้ guard.round เท่านั้น — engine.resolveReveal ไม่ทำซ้ำถ้ารอบนั้นปิดไปแล้ว (เต๋าไม่ถูกหักสองครั้ง)
     */
    function advance(room, guard = null) {
        const state = room.gameState;
        if (state.phase === 'bidding') {
            if (!state.turn) return;
            engine.autoPlayTurn(room, state.turn.playerId, guard || guardOf(state));
        } else if (state.phase === 'reveal') {
            if (!state.reveal) return;
            const round = guard && guard.round !== undefined && guard.round !== null ? guard.round : state.reveal.round;
            engine.resolveReveal(room, { round });
        }
    }

    function syncPhaseTimer(room) {
        if (!isRoom(room)) return;
        const state = room.gameState;
        if (!isLive(room) || !state.phaseEndsAt) {
            clearPhaseTimer(room.roomId);
            return;
        }
        const existing = phaseTimeouts.get(room.roomId);
        // ตั้งใหม่เมื่อเวลาจบช่วงหรือ step เปลี่ยน (ทุกคำสั่งขยับ step · /m skipTimer ตั้ง phaseEndsAt = ตอนนี้)
        if (existing && existing.endsAt === state.phaseEndsAt && existing.step === state.step) return;
        clearPhaseTimer(room.roomId);
        const guard = guardOf(state);
        const delay = Math.max(150, state.phaseEndsAt - Date.now(), retryDelay(room));
        const timeoutId = setTimeout(() => {
            const mine = phaseTimeouts.get(room.roomId);
            if (mine && mine.timeoutId === timeoutId) phaseTimeouts.delete(room.roomId);
            const current = deps().roomManager.getRoom(room.roomId);
            if (!isLive(current)) return;
            if (current.gameState.step !== guard.step) {
                // state ขยับโดยไม่มีใครตั้งนาฬิกาใหม่ — ตั้งตาม state ปัจจุบันแทน (ไม่เล่นแทนตาใหม่)
                syncPhaseTimer(current);
                scheduleBots(current);
                return;
            }
            try {
                advance(current, guard);
                failures.delete(current.roomId);
            } catch (error) {
                noteFailure(current, 'auto play failed', error);
            }
            emitRoomState(current);
        }, delay);
        phaseTimeouts.set(room.roomId, { timeoutId, endsAt: state.phaseEndsAt, step: state.step });
    }

    function currentBotTurn(room) {
        if (!isLive(room)) return null;
        const state = room.gameState;
        if (state.phase !== 'bidding') return null;
        const id = state.turn && state.turn.playerId;
        if (!id || !engine.isBotId(id)) return null;
        const seat = state.players.find(p => p.playerId === id);
        return seat && !seat.left ? id : null;
    }

    /** ตาบอท: เล่นทั้งตาหลังหน่วงสักพัก (ให้คนเห็นจังหวะ) */
    function scheduleBots(room) {
        if (!isRoom(room)) return;
        const botId = currentBotTurn(room);
        if (!botId) {
            clearBotTimer(room.roomId);
            return;
        }
        const state = room.gameState;
        const existing = botTimeouts.get(room.roomId);
        if (existing && existing.step === state.step && existing.turnNo === state.turn.no) return;
        clearBotTimer(room.roomId);
        const guard = guardOf(state);
        const timeoutId = setTimeout(() => {
            const mine = botTimeouts.get(room.roomId);
            if (mine && mine.timeoutId === timeoutId) botTimeouts.delete(room.roomId);
            const current = deps().roomManager.getRoom(room.roomId);
            if (!isLive(current) || current.gameState.step !== guard.step || currentBotTurn(current) !== botId) return;
            try {
                engine.playBotTurn(current, botId, guard);
                failures.delete(current.roomId);
            } catch (error) {
                report(current, 'bot turn failed', error);
                // บอทพลาด = เล่นแทนแบบหมดเวลา (ถ้ายังเป็นตาเดิม) ตาไม่ค้าง
                try {
                    if (currentBotTurn(current) === botId) engine.autoPlayTurn(current, botId, { turnNo: guard.turnNo });
                    failures.delete(current.roomId);
                } catch (fallbackError) {
                    noteFailure(current, 'bot fallback failed', fallbackError);
                }
            }
            emitRoomState(current);
        }, BOT_DELAY_MIN_MS + Math.floor(Math.random() * BOT_DELAY_JITTER_MS) + retryDelay(room));
        botTimeouts.set(room.roomId, { timeoutId, step: state.step, turnNo: state.turn.no });
    }

    function buildPayload(room, playerId) {
        if (!isRoom(room) || !room.gameState || room.gameState.mode !== MODE) return null;
        try {
            const payload = engine.buildClientState(room, playerId);
            return payload ? { ...payload, roomId: room.roomId, serverNow: Date.now() } : null;
        } catch (error) {
            report(room, 'build state failed', error);
            return null;
        }
    }

    function emitState(room, targetSocketId = null, playerId = null) {
        if (!isRoom(room)) return;
        const { io } = deps();
        if (targetSocketId) {
            io.to(targetSocketId).emit(STATE_EVENT, buildPayload(room, playerId));
            return;
        }
        (room.players || []).forEach(player => {
            if (player.socketId && !engine.isBotId(player.playerId)) {
                io.to(player.socketId).emit(STATE_EVENT, buildPayload(room, player.playerId));
            }
        });
    }

    /** จบเกม: บันทึกสถิติครั้งเดียว (เฉพาะเกมคนล้วน ไม่ใช้ /m ไม่มีคนออกจนเกมล้ม) แล้วนับถอยหลังกลับห้องรอ
     *  อันดับตามลำดับตกรอบ (engine.computeStandings) · resultId กันนับซ้ำหลังกู้ snapshot เก่า */
    function finalizeIfNeeded(room) {
        const state = room && room.gameState;
        if (!state || state.mode !== MODE || state.phase !== 'finished' || state.statsRecordedAt) return;
        const { statsManager, notifyGameEndAfterRecord, scheduleFinishedGameReturnToLobby } = deps();
        state.statsRecordedAt = new Date().toISOString();
        state.ranked = engine.isRanked(state);
        if (state.ranked && state.winner && statsManager && typeof statsManager.recordGameEnd === 'function') {
            try {
                statsManager.recordGameEnd(room.roomId, {
                    mode: MODE,
                    resultId: resultIdOf(room),
                    winner: state.winner,
                    standings: state.standings || [],
                    roomName: room.name,
                    rounds: state.round,
                    reason: state.finishReason
                });
            } catch (error) {
                report(room, 'record stats failed', error);
            }
        }
        clearTimers(room.roomId);
        if (typeof notifyGameEndAfterRecord === 'function') notifyGameEndAfterRecord(room);
        if (typeof scheduleFinishedGameReturnToLobby === 'function') scheduleFinishedGameReturnToLobby(room);
    }

    function emitRoomState(room, opts = {}) {
        if (!isRoom(room)) return;
        const { io, roomManager, buildRoomUpdatePayload } = deps();
        finalizeIfNeeded(room);
        syncPhaseTimer(room);
        scheduleBots(room);
        emitState(room);
        if (opts.roomUpdate !== false && typeof buildRoomUpdatePayload === 'function') io.to(room.roomId).emit('roomUpdate', buildRoomUpdatePayload(room));
        // engine แก้ state ตรง ๆ — สั่งเซฟ (debounce ใน roomManager) ให้รีสตาร์ตแล้วกู้เกมได้สด
        if (roomManager && typeof roomManager.schedulePersistRooms === 'function') roomManager.schedulePersistRooms();
    }

    /**
     * หลังรีสตาร์ต: ตาที่เลยเวลาแล้ว = เล่นแทนหนึ่งจังหวะ · ที่เหลือตั้งนาฬิกา/บอทใหม่ (เวลาเดิมจาก phaseEndsAt)
     * เกมที่จบแล้วแต่ยังไม่บันทึกสถิติ = บันทึกตอนนี้ (resultId กันนับซ้ำ)
     */
    function recover(room) {
        if (!isRoom(room) || !room.gameState || room.gameState.mode !== MODE) return;
        const state = room.gameState;
        if (state.phase === 'finished') {
            if (!state.statsRecordedAt) emitRoomState(room);
            return;
        }
        if (!isLive(room)) return;
        // นาฬิกายังเดินอยู่ (sweep เรียกทุกนาที) = ไม่แตะ แค่ตรวจนาฬิกา/บอท
        if (phaseTimeouts.has(room.roomId)) {
            syncPhaseTimer(room);
            scheduleBots(room);
            return;
        }
        try {
            if (state.phaseEndsAt && state.phaseEndsAt <= Date.now()) advance(room);
        } catch (error) {
            report(room, 'recover failed', error);
        }
        emitRoomState(room);
    }

    /**
     * มีคนเปิดจอ/ต่อกลับ: ถ้าเกมกำลังเล่นแต่ยังไม่มีนาฬิกา (บูตใหม่แล้วไม่มีใครออนไลน์ ระบบกู้ตอนบูตจึงข้ามห้องนี้)
     * กู้ทันที ไม่ต้องรอรอบเก็บกวาด
     */
    function ensureRunning(room) {
        if (!isLive(room) || phaseTimeouts.has(room.roomId)) return false;
        recover(room);
        return true;
    }

    /** ห้องร้าง (sweep): เดินหนึ่งจังหวะเหมือนนาฬิกาหมด */
    function forceResolve(room) {
        if (!isLive(room)) return;
        try {
            advance(room);
        } catch (error) {
            report(room, 'force resolve failed', error);
        }
        emitRoomState(room);
    }

    /**
     * ออกจริงเท่านั้น (กดออก / โดนเตะ / แบน / sweep ลบหลังหลุดเกินเวลาพัก) — ห้ามเรียกตอนรีเฟรช/เน็ตหลุดชั่วครู่
     * engine ตั้ง left = true ถาวร: 2 คน = จบเกม "มีคนออก" ไม่นับสถิติ · 3+ คน = เต๋าของคนนั้นออกจากโต๊ะ เกมเดินต่อ
     */
    function handleLeft(room, playerId) {
        if (!isRoom(room) || !isLive(room)) return;
        engine.handlePlayerLeft(room, playerId);
        // ตาเดินต่อ/เกมจบได้ทันที — ตั้งนาฬิกา/บอท + ส่ง state เอง (บางทาง เช่น เตะ ไม่ broadcast ต่อ)
        emitRoomState(room);
    }

    function startGame(room) {
        clearTimers(room.roomId);
        engine.createGame(room);
    }

    /** /m — แอดมินเว็บเท่านั้น (หัวห้องเป็นผู้เล่นด้วย ปล่อยให้ดูมือคนอื่นคือโกง) */
    function canDebug(room, playerId) {
        const { isSiteAdminPlayer } = deps();
        return !!playerId && typeof isSiteAdminPlayer === 'function' && isSiteAdminPlayer(playerId);
    }

    function debug(room, playerId, action, args) {
        if (!isLive(room)) throw new Error('ยังไม่ได้เปิดเกม หรือเกมจบแล้ว');
        return engine.debugAction(room, playerId, action, args || {});
    }

    function gameEndNotification(room) {
        const state = room.gameState || {};
        const winner = state.winner || null;
        const rounds = Number(state.round) || 0;
        const text = state.abandoned
            ? (state.finishReason || 'มีคนออก')
            : (winner ? `${winner.name} เหลือเต๋าคนสุดท้าย ชนะ!` : 'ไม่มีผู้ชนะ');
        return {
            chatMessage: `จบ${LABEL}! ${text} (${rounds} รอบ)`,
            chatColor: '#f5c86b',
            logMessage: `${EMOJI} ${LABEL} จบ — ${text} · ${rounds} รอบ · ${(state.standings || []).length} คน${state.ranked === false ? ' · ไม่นับสถิติ' : ''}`,
            logType: 'success',
            meta: { winnerName: winner ? winner.name : null, rounds, ranked: state.ranked !== false, abandoned: !!state.abandoned, reason: state.finishReason || null }
        };
    }

    /**
     * /m ดูเต๋าทุกคน — ห้องรอยังไม่มีเกม = null (app.js ตอบ liardice_admin_reveal_empty) · ส่งเฉพาะ socket แอดมินที่ขอ
     * เกมยังเล่นอยู่ = ตีตรา debugUsed (เห็นเต๋าใต้ถ้วยคนอื่น = เกมนี้ไม่นับสถิติ) แล้วสั่งเซฟ — ไม่ broadcast
     */
    function adminRevealPayload(room, playerId) {
        if (!isRoom(room) || !room.gameState || room.gameState.mode !== MODE || room.gameState.status === 'waiting') return null;
        if (isLive(room) && !room.gameState.debugUsed) {
            engine.debugAction(room, playerId, 'revealAll');
            const { roomManager } = deps();
            if (roomManager && typeof roomManager.schedulePersistRooms === 'function') roomManager.schedulePersistRooms();
        }
        return engine.buildAdminReveal(room);
    }

    return {
        MODE,
        STATE_EVENT,
        engine,
        botAddInFlight,
        isMode,
        isRoom,
        isLive,
        clearTimers,
        clearPhaseTimer,
        clearBotTimer,
        failureCount,
        syncPhaseTimer,
        scheduleBots,
        buildPayload,
        emitState,
        emitRoomState,
        label,
        resultIdOf,
        finalizeIfNeeded,
        recover,
        ensureRunning,
        forceResolve,
        handleLeft,
        startGame,
        canDebug,
        debug,
        gameEndNotification,
        adminRevealPayload
    };
};

/**
 * โต๊ะเต๋า (ไฮโล + น้ำเต้าปูปลา) — ส่วนฝั่งเซิร์ฟเวอร์ที่ผูกกับ socket/timer (แบบเดียวกับ pokdengRuntime)
 * engine ล้วนอยู่ที่ games/diceTableEngine.js — ไฟล์นี้ตั้งนาฬิกา ขับบอท ยิง state กู้เกมหลังรีสตาร์ต และบันทึกสถิติ
 *
 * ใช้: const dice = require('./games/diceTableRuntime')(() => ({ io, roomManager, statsManager, ... }))
 * getDeps ถูกเรียกตอนใช้งานจริง (ไม่ใช่ตอน require) จึงไม่ติดลำดับประกาศใน app.js
 *
 * เดินช่วง: bet (หมดเวลา หรือทุกที่นั่งกด ✔) → roll → payout → bet รอบถัดไป / finished
 * state ไปที่ socket ของแต่ละคนผ่าน event 'dice_state' (ผลเต๋าซ่อนระหว่าง roll · ไม่มีเต๋าบังคับจาก /m)
 */

const engine = require('./diceTableEngine');

const MODES = engine.VARIANTS.slice(); // ['hilo', 'fishprawncrab']
const STATE_EVENT = 'dice_state';
const BOT_DELAY_MIN_MS = Number(process.env.DICE_BOT_DELAY_MS) || 1200;
const LABELS = { hilo: 'ไฮโล', fishprawncrab: 'น้ำเต้าปูปลา' };
const EMOJI = { hilo: '🎲', fishprawncrab: '🦀' };
// ลงชิปรัว ๆ: คนกดเห็นของตัวเองทันที ส่วนทั้งโต๊ะรวมเป็นครั้งเดียวต่อช่วงนี้ (ไม่ท่วมห้อง)
const BROADCAST_COALESCE_MS = Number(process.env.DICE_BROADCAST_COALESCE_MS) || 150;
// เดินหน้าพลาด (engine โยน error) = ลองใหม่แบบถอยห่าง 150ms → ×2 … สูงสุด 30 วิ · รายงานครั้งแรกครั้งเดียวต่อ step
const RETRY_BASE_MS = 150;
const RETRY_CAP_MS = Number(process.env.DICE_RETRY_CAP_MS) || 30000;

module.exports = function createDiceTableRuntime(getDeps) {
    const phaseTimeouts = new Map();
    const botTimeouts = new Map();
    const botAddInFlight = new Set();
    const pendingBroadcasts = new Map();
    const failures = new Map(); // roomId → { step, count } ของช่วงที่เดินหน้าไม่สำเร็จติดกัน
    const deps = () => getDeps();

    function isMode(gameMode) {
        return MODES.includes(gameMode);
    }

    function isRoom(room) {
        return !!(room && room.settings && isMode(room.settings.gameMode));
    }

    function isLive(room) {
        return isRoom(room) && room.gameState && room.gameState.status === 'playing'
            && engine.VARIANTS.includes(room.gameState.variant);
    }

    function report(room, label, error) {
        const { reportGameError } = deps();
        if (typeof reportGameError === 'function') reportGameError(room, `[dice] ${label}`, error);
        console.error(`[dice] ${label}:`, error && error.message ? error.message : error);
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
        clearPendingBroadcast(roomId);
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

    function clearPendingBroadcast(roomId) {
        const timeoutId = pendingBroadcasts.get(roomId);
        if (timeoutId) {
            clearTimeout(timeoutId);
            pendingBroadcasts.delete(roomId);
        }
    }

    function label(mode) {
        return LABELS[mode] || 'โต๊ะเต๋า';
    }

    /** เลขผลเกมที่คงที่ (ห้อง + เวลาเปิดโต๊ะ) — statsManager ใช้กันบันทึกซ้ำหลังกู้จาก snapshot เก่า */
    function resultIdOf(room) {
        const state = room.gameState || {};
        return `dice:${state.variant}:${room.roomId}:${state.startedAt || 'unknown'}`;
    }

    /**
     * เดินหน้าหนึ่งช่วง (นาฬิกาหมด / /m ข้ามเวลา / กู้หลังรีสตาร์ต)
     * bet → บอทที่ยังไม่ลงได้ลงก่อน แล้วทอย · roll → จ่าย (settle กันจ่ายซ้ำด้วยเช็คช่วงใน engine) · payout → รอบต่อไป
     */
    function advance(room) {
        const state = room.gameState;
        if (state.phase === 'bet') {
            engine.playBotBets(room);
            engine.roll(room);
        } else if (state.phase === 'roll') {
            engine.settle(room);
        } else if (state.phase === 'payout') {
            engine.nextRound(room);
        }
    }

    /** ทุกที่นั่งกด ✔ แล้ว = ทอยเลย ไม่ต้องรอนาฬิกา */
    function advanceIfAllReady(room) {
        if (!isLive(room)) return false;
        if (room.gameState.phase !== 'bet' || !engine.allReady(room)) return false;
        engine.roll(room);
        return true;
    }

    function syncPhaseTimer(room) {
        if (!isRoom(room)) return;
        const state = room.gameState;
        if (!isLive(room) || !state.phaseEndsAt) {
            clearPhaseTimer(room.roomId);
            return;
        }
        const existing = phaseTimeouts.get(room.roomId);
        // ตั้งใหม่เมื่อเวลาจบช่วงเปลี่ยน (รวม /m skipTimer ที่ตั้ง phaseEndsAt = ตอนนี้)
        if (existing && existing.endsAt === state.phaseEndsAt && existing.step === state.step) return;
        clearPhaseTimer(room.roomId);
        const expectedStep = state.step;
        const delay = Math.max(150, state.phaseEndsAt - Date.now(), retryDelay(room));
        const timeoutId = setTimeout(() => {
            phaseTimeouts.delete(room.roomId);
            const current = deps().roomManager.getRoom(room.roomId);
            if (!isLive(current) || current.gameState.step !== expectedStep) return;
            try {
                advance(current);
                failures.delete(current.roomId);
            } catch (error) {
                noteFailure(current, 'auto advance failed', error);
            }
            emitRoomState(current);
        }, delay);
        phaseTimeouts.set(room.roomId, { timeoutId, endsAt: state.phaseEndsAt, step: state.step });
    }

    /** บอทลงชิปหลังเปิดช่วงลงชิปสักพัก (ทีเดียวทุกตัว) แล้วกด ✔ */
    function scheduleBots(room) {
        if (!isRoom(room)) return;
        const state = room.gameState;
        const needs = isLive(room) && state.phase === 'bet'
            && state.players.some(p => engine.isBotId(p.playerId) && !p.left && !p.ready);
        if (!needs) {
            clearBotTimer(room.roomId);
            return;
        }
        const existing = botTimeouts.get(room.roomId);
        if (existing && existing.step === state.step) return;
        clearBotTimer(room.roomId);
        const expectedStep = state.step;
        const timeoutId = setTimeout(() => {
            botTimeouts.delete(room.roomId);
            const current = deps().roomManager.getRoom(room.roomId);
            if (!isLive(current) || current.gameState.step !== expectedStep || current.gameState.phase !== 'bet') return;
            try {
                engine.playBotBets(current);
            } catch (error) {
                report(current, 'bots failed', error);
            }
            emitRoomState(current);
        }, BOT_DELAY_MIN_MS + Math.floor(Math.random() * 900));
        botTimeouts.set(room.roomId, { timeoutId, step: state.step });
    }

    function buildPayload(room, playerId) {
        if (!isRoom(room) || !room.gameState) return null;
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

    /** จบเกม: บันทึกสถิติครั้งเดียว (เฉพาะเกมคนล้วนที่ไม่ใช้ /m) แล้วนับถอยหลังกลับห้องรอ */
    function finalizeIfNeeded(room) {
        const state = room && room.gameState;
        if (!state || state.phase !== 'finished' || state.statsRecordedAt) return;
        const { statsManager, notifyGameEndAfterRecord, scheduleFinishedGameReturnToLobby } = deps();
        state.statsRecordedAt = new Date().toISOString();
        state.ranked = engine.isRanked(state);
        if (state.ranked && state.winner && statsManager && typeof statsManager.recordGameEnd === 'function') {
            try {
                statsManager.recordGameEnd(room.roomId, {
                    mode: state.variant,
                    resultId: resultIdOf(room),
                    winner: state.winner,
                    standings: state.standings || [],
                    roomName: room.name,
                    rounds: state.round,
                    totalRounds: state.totalRounds,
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
        clearPendingBroadcast(room.roomId);
        try {
            advanceIfAllReady(room);
        } catch (error) {
            report(room, 'early roll failed', error);
        }
        finalizeIfNeeded(room);
        syncPhaseTimer(room);
        scheduleBots(room);
        emitState(room);
        if (opts.roomUpdate !== false && typeof buildRoomUpdatePayload === 'function') io.to(room.roomId).emit('roomUpdate', buildRoomUpdatePayload(room));
        // engine แก้ state ตรง ๆ — สั่งเซฟ (debounce ใน roomManager) ให้รีสตาร์ตแล้วกู้เกมได้สด
        if (roomManager && typeof roomManager.schedulePersistRooms === 'function') roomManager.schedulePersistRooms();
    }

    /**
     * หลังลงชิป: คนกดได้ state ของตัวเองทันที (กองชิปขึ้นเลย) · ทั้งโต๊ะได้รอบเดียวภายใน BROADCAST_COALESCE_MS
     * ไม่ต้องส่ง roomUpdate (รายชื่อห้องไม่เปลี่ยนเพราะชิป) · คำสั่งอื่น (พร้อม/ล้าง/ขอชิป) ยังส่งทั้งโต๊ะทันที
     */
    function emitRoomStateSoon(room, actorSocketId = null, actorId = null) {
        if (!isRoom(room)) return;
        if (actorSocketId) emitState(room, actorSocketId, actorId);
        if (pendingBroadcasts.has(room.roomId)) return;
        const timeoutId = setTimeout(() => {
            pendingBroadcasts.delete(room.roomId);
            const current = deps().roomManager.getRoom(room.roomId);
            if (current) emitRoomState(current, { roomUpdate: false });
        }, BROADCAST_COALESCE_MS);
        pendingBroadcasts.set(room.roomId, timeoutId);
    }

    /**
     * หลังรีสตาร์ต: roll = เต๋าออกแล้ว จ่ายเลย (settle เช็คช่วง ไม่จ่ายซ้ำ) · ช่วงอื่นที่เลยเวลาแล้วเดินหนึ่งช่วง
     * ที่เหลือตั้งนาฬิกา/บอทใหม่ · เกมที่จบแล้วแต่ยังไม่บันทึกสถิติ = บันทึกตอนนี้
     */
    function recover(room) {
        if (!isRoom(room) || !room.gameState) return;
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
            if (state.phase === 'roll' || (state.phaseEndsAt && state.phaseEndsAt <= Date.now())) advance(room);
        } catch (error) {
            report(room, 'recover failed', error);
        }
        emitRoomState(room);
    }

    /**
     * มีคนเปิดจอ/ต่อกลับ: ถ้าโต๊ะกำลังเล่นแต่ยังไม่มีนาฬิกา (บูตใหม่แล้วไม่มีใครออนไลน์ ระบบกู้ตอนบูตจึงข้ามห้องนี้)
     * กู้ทันที ไม่ต้องรอรอบเก็บกวาด
     */
    function ensureRunning(room) {
        if (!isLive(room) || phaseTimeouts.has(room.roomId)) return false;
        recover(room);
        return true;
    }

    /** ห้องร้าง (sweep): เดินหนึ่งช่วงเหมือนนาฬิกาหมด */
    function forceResolve(room) {
        if (!isLive(room)) return;
        try {
            advance(room);
        } catch (error) {
            report(room, 'force resolve failed', error);
        }
        emitRoomState(room);
    }

    function handleLeft(room, playerId) {
        if (!isRoom(room)) return;
        engine.handlePlayerLeft(room, playerId);
    }

    function startGame(room) {
        clearTimers(room.roomId);
        engine.createGame(room, { variant: room.settings.gameMode });
    }

    /** /m — แอดมินเว็บเท่านั้น (หัวห้องเป็นผู้เล่นด้วย ปล่อยให้บังคับเต๋าคือโกง) */
    function canDebug(room, playerId) {
        const { isSiteAdminPlayer } = deps();
        return !!playerId && typeof isSiteAdminPlayer === 'function' && isSiteAdminPlayer(playerId);
    }

    function debug(room, playerId, action, args) {
        if (!isLive(room)) throw new Error('ยังไม่ได้เปิดโต๊ะ หรือเกมจบแล้ว');
        return engine.debugAction(room, playerId, action, args || {});
    }

    function gameEndNotification(room) {
        const state = room.gameState || {};
        const mode = state.variant || room.settings.gameMode;
        const modeLabel = label(mode);
        const rows = (state.standings || []).filter(r => !r.left);
        const top = rows[0] || null;
        const text = top && top.net > 0 ? `${top.name} กำไรสูงสุด +${top.net}` : 'ไม่มีใครได้กำไร';
        const rounds = Number(state.round) || 0;
        return {
            chatMessage: `จบ${modeLabel}! ${text} (${rounds} รอบ)`,
            chatColor: '#f5c86b',
            logMessage: `${EMOJI[mode] || '🎲'} ${modeLabel} จบ — ${text} · ${rounds} รอบ · ${(state.standings || []).length} คน${state.ranked === false ? ' · ไม่นับสถิติ' : ''}`,
            logType: 'success',
            meta: { winnerName: top ? top.name : null, net: top ? top.net : 0, rounds, ranked: state.ranked !== false, reason: state.finishReason || null }
        };
    }

    /** ห้องรอยังไม่มีโต๊ะ = null (app.js ตอบ dice_admin_reveal_empty) */
    function adminRevealPayload(room) {
        if (!isRoom(room) || !room.gameState || room.gameState.status === 'waiting') return null;
        return engine.buildAdminReveal(room);
    }

    return {
        MODES,
        STATE_EVENT,
        engine,
        botAddInFlight,
        isMode,
        isRoom,
        isLive,
        clearTimers,
        failureCount,
        clearPhaseTimer,
        clearBotTimer,
        syncPhaseTimer,
        scheduleBots,
        buildPayload,
        emitState,
        emitRoomState,
        emitRoomStateSoon,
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

/**
 * เต๋าโกหก (Liar's Dice, กติกาชาวบ้าน) — engine บริสุทธิ์ · 2–6 คน · คนละ 5 ลูก ซ่อนใต้ถ้วย
 *
 * - เต๋า 1 = ไวลด์ นับเป็นทุกหน้า · ห้ามทายหน้า 1 (ทายได้ 2–6)
 * - ทาย "จำนวน × หน้า" = ทั้งโต๊ะมีหน้านั้น (รวมเต๋า 1) อย่างน้อยเท่านี้
 * - ตาตัวเอง: ทายสูงขึ้น (จำนวนมากขึ้นหน้าอะไรก็ได้ 2–6 · หรือจำนวนเท่าเดิมแต่หน้าสูงขึ้น) หรือ "โกหก!" (ตาแรกของรอบโกหกไม่ได้)
 * - เปิดถ้วย: นับหน้าที่ทาย + เต๋า 1 · นับได้ >= ที่ทาย → คนโกหกเสียเต๋า 1 ลูก · นับได้ < ที่ทาย → คนทายเสีย
 * - ผู้แพ้รอบเริ่มรอบถัดไป (ถ้าตกรอบแล้ว = ที่นั่งถัดไปที่ยังมีเต๋า) · คนสุดท้ายที่มีเต๋า = ชนะ
 *
 * เฟส: lobby → bidding → reveal (พักเปิดถ้วย REVEAL_MS) → bidding ... → finished
 * call() ตัดสินและหักเต๋าทันที แล้วเข้า reveal · resolveReveal() ปิดช่วงเปิดถ้วย (เริ่มรอบใหม่/จบเกม) ทำครั้งเดียวพอ — เรียกซ้ำไม่มีผล
 * ทุกคำสั่งต้องแนบ step ปัจจุบัน (เพิ่มทุกครั้งที่ state เปลี่ยน) — กดซ้ำ/หน้าจอเก่าถูกปฏิเสธ
 * นาฬิกาอยู่ใน runtime — engine ตั้ง phaseEndsAt ให้ client นับถอยหลัง · rng(min,max) ฉีดได้ (max ไม่รวม)
 * /m คำสั่งทดสอบที่แก้เกม (debugAction) ตีตรา debugUsed = ไม่นับสถิติ · แค่ดูเต๋า (revealAll) ไม่ตีตรา (เจ้าของตัดสิน 2026-12-09) · เต๋าคนอื่นไม่หลุดไปใน client state ก่อนเปิดถ้วย
 * ประวัติรอบ (state.rounds) สร้างตอน call เท่านั้น = หลังเปิดถ้วยของรอบนั้นแล้ว
 */

const crypto = require('crypto');
const { avatarImageField } = require('../public/js/playerAvatar');

const MODE = 'liardice';
const MIN_PLAYERS = 2;
const MAX_PLAYERS = 6;
const START_DICE = 5;
const MIN_FACE = 2;
const MAX_FACE = 6;
const WILD = 1;
const BLUFF_PERCENT = 15;

const TURN_MS = Number(process.env.LIARDICE_TURN_MS) || 20000;
const REVEAL_MS = Number(process.env.LIARDICE_REVEAL_MS) || 5000;

function defaultRng(min, max) {
    return crypto.randomInt(min, max);
}

function isBotId(playerId) {
    return String(playerId || '').startsWith('bot_');
}

// ---------- state ----------

function createPlayerState(player) {
    return {
        playerId: player.playerId,
        name: player.playerName || player.name || 'ผู้เล่น',
        color: player.color || '#f5c86b',
        avatar: player.avatar || '👤',
        avatarFrame: player.avatarFrame || 'none',
        ...avatarImageField(player),
        dice: [],
        left: false
    };
}

function createInitialState() {
    return {
        mode: MODE,
        status: 'waiting',
        phase: 'lobby',
        round: 0,
        step: 0,
        phaseEndsAt: null,
        turn: null,
        bid: null,
        bids: [],
        reveal: null,
        rounds: [],
        eliminated: [],
        debugUsed: false,
        abandoned: false,
        standings: null,
        winner: null,
        finishReason: null,
        statsRecordedAt: null,
        history: [],
        fxSeq: 0,
        fx: [],
        players: []
    };
}

function resetRoomGame(room) {
    const state = createInitialState();
    state.players = (room?.players || []).filter(p => p && p.playerId).map(createPlayerState);
    return state;
}

function createGame(room, opts = {}) {
    const rng = opts.rng || defaultRng;
    const players = (room.players || []).filter(p => p && p.playerId);
    if (players.length < MIN_PLAYERS || players.length > MAX_PLAYERS) throw new Error(`เต๋าโกหกเล่นได้ ${MIN_PLAYERS}–${MAX_PLAYERS} คน`);
    const startedAt = new Date().toISOString();
    room.gameState = {
        mode: MODE,
        status: 'playing',
        phase: 'bidding',
        round: 0,
        step: 0,
        phaseEndsAt: null,
        resultId: `liardice:${room.roomId || 'room'}:${startedAt}`,
        startedAt,
        endedAt: null,
        turn: null,
        turnNo: 0,
        startSeat: 0,
        bid: null,
        bids: [],
        reveal: null,
        rounds: [],
        eliminated: [],
        debugUsed: false,
        abandoned: false,
        standings: null,
        winner: null,
        finishReason: null,
        statsRecordedAt: null,
        history: [],
        fxSeq: 0,
        fx: [],
        players: players.map(createPlayerState)
    };
    room.gameState.players.forEach(p => { p.dice = new Array(START_DICE).fill(0); }); // ทอยจริงใน beginRound
    const first = Number(rng(0, players.length));
    beginRound(room, Number.isInteger(first) && first >= 0 && first < players.length ? first : 0, rng);
    return room.gameState;
}

function getPlayer(room, playerId) {
    return ((room.gameState && room.gameState.players) || []).find(p => p.playerId === playerId) || null;
}

function seatIndexOf(state, playerId) {
    return state.players.findIndex(p => p.playerId === playerId);
}

function bumpStep(state) {
    state.step = (Number(state.step) || 0) + 1;
}

function pushFx(room, event) {
    const state = room.gameState;
    state.fxSeq = (Number(state.fxSeq) || 0) + 1;
    state.fx = [...(state.fx || []), { seq: state.fxSeq, ...event }].slice(-16);
}

/** บันทึกสาธารณะ (ห้ามใส่หน้าเต๋าที่ยังไม่เปิด) */
function pushHistory(room, icon, text, kind = null) {
    room.gameState.history = [{ icon, text, kind, at: new Date().toISOString() }, ...(room.gameState.history || [])].slice(0, 40);
}

function alivePlayers(state) {
    return state.players.filter(p => !p.left && p.dice.length > 0);
}

function totalDice(state) {
    return state.players.reduce((n, p) => n + p.dice.length, 0);
}

/** ที่นั่งแรกตั้งแต่ from (รวม from) ที่ยังมีเต๋าและไม่ได้ออก · ไม่มี = -1 */
function nextAliveSeat(state, from) {
    const n = state.players.length;
    for (let i = 0; i < n; i += 1) {
        const idx = (from + i) % n;
        const p = state.players[idx];
        if (!p.left && p.dice.length > 0) return idx;
    }
    return -1;
}

function rollDie(rng) {
    const v = Number(rng(1, 7));
    if (!Number.isInteger(v) || v < 1 || v > 6) throw new Error('ทอยเต๋าผิดพลาด');
    return v;
}

function rollAll(state, rng) {
    state.players.forEach(p => {
        const n = p.dice.length;
        p.dice = [];
        for (let i = 0; i < n; i += 1) p.dice.push(rollDie(rng));
    });
}

function beginTurn(room, idx) {
    const state = room.gameState;
    const player = state.players[idx];
    state.turnNo = (Number(state.turnNo) || 0) + 1;
    state.turn = { playerId: player.playerId, no: state.turnNo };
    state.phase = 'bidding';
    state.phaseEndsAt = Date.now() + TURN_MS;
    bumpStep(state);
}

/** เริ่มรอบใหม่: ทอยเต๋าทุกคนที่ยังเล่น · startSeat ต้องเป็นที่นั่งที่มีเต๋า */
function beginRound(room, startSeat, rng = defaultRng) {
    const state = room.gameState;
    state.round += 1;
    state.bid = null;
    state.bids = [];
    state.reveal = null;
    state.startSeat = startSeat;
    rollAll(state, rng);
    pushHistory(room, '🎲', `รอบ ${state.round}`, 'round');
    pushFx(room, { kind: 'roll', round: state.round });
    beginTurn(room, startSeat);
}

// ---------- กติกาทาย ----------

function isLegalFace(face) {
    return Number.isInteger(face) && face >= MIN_FACE && face <= MAX_FACE;
}

/** ทายสูงกว่า current ได้ไหม (ไม่ตรวจเพดานเต๋าบนโต๊ะ) */
function isHigherBid(quantity, face, current) {
    if (!current) return true;
    return quantity > current.quantity || (quantity === current.quantity && face > current.face);
}

function isLegalBid(state, quantity, face) {
    if (!Number.isInteger(quantity) || quantity < 1 || quantity > totalDice(state)) return false;
    if (!isLegalFace(face)) return false;
    return isHigherBid(quantity, face, state.bid);
}

/** ทายต่ำสุดที่ถูกกติกา (ไม่มี = null) */
function minBid(state) {
    const total = totalDice(state);
    const cur = state.bid;
    let q;
    let f;
    if (!cur) { q = 1; f = MIN_FACE; }
    else if (cur.face < MAX_FACE) { q = cur.quantity; f = cur.face + 1; }
    else { q = cur.quantity + 1; f = MIN_FACE; }
    return q <= total ? { quantity: q, face: f } : null;
}

/** ทายต่ำสุดบนหน้า face (ไม่ได้ = null) */
function minBidOnFace(state, face) {
    if (!isLegalFace(face)) return null;
    const cur = state.bid;
    const q = !cur ? 1 : (face > cur.face ? cur.quantity : cur.quantity + 1);
    return q <= totalDice(state) ? { quantity: q, face } : null;
}

function countMatching(dice, face) {
    return dice.filter(d => d === face || d === WILD).length;
}

// ---------- ตรวจคำสั่ง ----------

function assertPlaying(room) {
    const state = room && room.gameState;
    if (!state || state.mode !== MODE) throw new Error('ยังไม่ได้เปิดเกมเต๋าโกหก');
    if (state.status !== 'playing' || state.phase === 'finished') throw new Error('เกมจบแล้ว');
    return state;
}

function assertStep(state, step) {
    if (step === undefined || step === null || step === '' || Number(step) !== Number(state.step)) {
        throw new Error('จังหวะเปลี่ยนไปแล้ว — ดูหน้าจออีกครั้ง');
    }
}

/** step ก่อน (คำสั่งค้าง/กดซ้ำ) → ที่นั่ง → ช่วง → ตา */
function assertTurn(room, playerId, step) {
    const state = assertPlaying(room);
    assertStep(state, step);
    const player = getPlayer(room, playerId);
    if (!player || player.left) throw new Error('คุณไม่ได้อยู่ในโต๊ะนี้');
    if (state.phase === 'reveal') throw new Error('กำลังเปิดถ้วย — รอรอบต่อไป');
    if (state.phase !== 'bidding') throw new Error('ตอนนี้ทายไม่ได้');
    if (!state.turn || state.turn.playerId !== playerId) throw new Error('ยังไม่ถึงตาคุณ');
    return { state, player };
}

// ---------- คำสั่งผู้เล่น ----------

function bid(room, playerId, { quantity, face, step } = {}) {
    const { state, player } = assertTurn(room, playerId, step);
    const q = typeof quantity === 'string' && quantity.trim() !== '' ? Number(quantity) : quantity;
    const f = typeof face === 'string' && face.trim() !== '' ? Number(face) : face;
    if (!isLegalFace(f)) throw new Error('ทายได้เฉพาะหน้า 2–6 (เต๋า 1 เป็นไวลด์)');
    if (!Number.isInteger(q) || q < 1) throw new Error('จำนวนไม่ถูกต้อง');
    if (q > totalDice(state)) throw new Error('จำนวนเกินเต๋าที่มีบนโต๊ะ');
    if (!isHigherBid(q, f, state.bid)) throw new Error('ต้องทายสูงกว่าเดิม — จำนวนมากขึ้น หรือจำนวนเท่าเดิมแต่หน้าสูงขึ้น');
    state.bid = { quantity: q, face: f, by: playerId };
    state.bids.push({ playerId, quantity: q, face: f });
    pushHistory(room, '🗣️', `${player.name} ทาย ${q} × ${f}`, 'bid');
    pushFx(room, { kind: 'bid', playerId, quantity: q, face: f });
    const nextIdx = nextAliveSeat(state, seatIndexOf(state, playerId) + 1);
    beginTurn(room, nextIdx);
    return state;
}

function removeDie(state, player) {
    player.dice.pop();
    if (player.dice.length === 0 && !state.eliminated.includes(player.playerId)) state.eliminated.push(player.playerId);
}

/** โกหก! — เปิดถ้วย ตัดสิน หักเต๋า แล้วเข้า reveal (ยังไม่เริ่มรอบใหม่) */
function call(room, playerId, { step } = {}) {
    const { state, player } = assertTurn(room, playerId, step);
    if (!state.bid) throw new Error('ตาแรกของรอบโกหกไม่ได้ — ต้องทายก่อน');
    const bidder = getPlayer(room, state.bid.by);
    const count = state.players.reduce((n, p) => n + countMatching(p.dice, state.bid.face), 0);
    const bidTrue = count >= state.bid.quantity;
    const loser = bidTrue ? player : bidder;
    const record = {
        round: state.round,
        bid: { quantity: state.bid.quantity, face: state.bid.face },
        bidderId: bidder.playerId,
        bidderName: bidder.name,
        callerId: player.playerId,
        callerName: player.name,
        bids: state.bids.map(b => ({ ...b })),
        dice: state.players.filter(p => p.dice.length > 0).map(p => ({ playerId: p.playerId, name: p.name, dice: p.dice.slice() })),
        count,
        outcome: bidTrue ? 'truth' : 'lie',
        loserId: loser.playerId,
        loserName: loser.name,
        loserOut: false
    };
    removeDie(state, loser);
    record.loserOut = loser.dice.length === 0;
    state.rounds.push(record);
    state.reveal = { ...record, dice: record.dice.map(d => ({ ...d, dice: d.dice.slice() })), bids: record.bids.map(b => ({ ...b })) };
    state.phase = 'reveal';
    state.turn = null;
    state.phaseEndsAt = Date.now() + REVEAL_MS;
    bumpStep(state);
    pushHistory(room, bidTrue ? '✅' : '🤥', `${player.name} โกหก! — ${bidTrue ? 'จริง' : 'โกหกจริง'} (นับได้ ${count}) · ${loser.name} เสียเต๋า`, 'call');
    if (record.loserOut) pushHistory(room, '💀', `${loser.name} ตกรอบ`, 'out');
    pushFx(room, { kind: 'call', playerId, outcome: record.outcome, loserId: loser.playerId, count, out: record.loserOut });
    return state;
}

/**
 * ปิดช่วงเปิดถ้วย: เหลือคนเดียว = จบเกม · ไม่งั้นเริ่มรอบใหม่ (ผู้แพ้เริ่ม)
 * ใช้ guard { round, rng } เท่านั้น · idempotent: ไม่ได้อยู่ในช่วง reveal (หรือ guard.round ไม่ตรง) = ไม่ทำอะไร คืน false · ทำแล้ว = true
 */
function resolveReveal(room, guard = {}) {
    const state = room && room.gameState;
    if (!state || state.mode !== MODE || state.status !== 'playing' || state.phase !== 'reveal' || !state.reveal) return false;
    if (guard.round !== undefined && guard.round !== null && Number(guard.round) !== Number(state.reveal.round)) return false;
    // guard.round เท่านั้น (ไม่มี step guard: คนออก//skipTimer เพิ่ม step ระหว่างเปิดถ้วยได้)
    const rng = guard.rng || defaultRng;
    const alive = alivePlayers(state);
    if (alive.length <= 1) {
        finishGame(room, alive.length === 1 ? 'เหลือผู้ชนะคนเดียว' : 'ไม่มีผู้ชนะ', { abandoned: alive.length === 0 });
        return true;
    }
    const loserSeat = seatIndexOf(state, state.reveal.loserId);
    beginRound(room, nextAliveSeat(state, loserSeat), rng);
    return true;
}

// ---------- จบเกม / คนออก ----------

function computeStandings(stateOrRoom) {
    const state = stateOrRoom && stateOrRoom.gameState ? stateOrRoom.gameState : stateOrRoom;
    const alive = (state.players || [])
        .map((p, seat) => ({ p, seat }))
        .filter(({ p }) => p.dice.length > 0)
        .sort((a, b) => (b.p.dice.length - a.p.dice.length) || (a.seat - b.seat));
    const order = alive.map(x => x.p.playerId).concat((state.eliminated || []).slice().reverse());
    // ผู้เล่นที่ไม่อยู่ในลำดับใดเลย (ไม่น่าเกิด) ต่อท้าย
    (state.players || []).forEach(p => { if (!order.includes(p.playerId)) order.push(p.playerId); });
    return order.map((id, i) => {
        const seat = state.players.findIndex(p => p.playerId === id);
        const p = state.players[seat];
        return { rank: i + 1, seat, playerId: p.playerId, name: p.name, dice: p.dice.length, isBot: isBotId(p.playerId), left: !!p.left };
    });
}

function finishGame(room, reason, { abandoned = false } = {}) {
    const state = room.gameState;
    state.status = 'finished';
    state.phase = 'finished';
    state.phaseEndsAt = null;
    state.turn = null;
    state.reveal = null;
    state.abandoned = !!(state.abandoned || abandoned);
    state.finishReason = reason || 'จบเกม';
    state.endedAt = new Date().toISOString();
    state.standings = computeStandings(state);
    const top = state.standings[0];
    state.winner = !state.abandoned && top ? { playerId: top.playerId, name: top.name } : null;
    bumpStep(state);
    pushHistory(room, '🏁', state.finishReason, 'finished');
    pushFx(room, { kind: 'finished', abandoned: state.abandoned });
    return state;
}

/**
 * คนออกกลางเกม: 2 คน (หรือไม่มีคนจริงเหลือ) = จบ "มีคนออก" ไม่นับสถิติ
 * 3+ คน = เต๋าของคนออกถูกเอาออกจากโต๊ะ เกมเล่นต่อ · ออกกลางรอบทาย = รอบนั้นเป็นโมฆะ (ทอยใหม่ ไม่เสียเต๋า)
 *   ถ้าเป็นตาเขา ตาไปคนถัดไป · ไม่งั้นคนที่ถึงตาอยู่เริ่มต่อ · ออกช่วงเปิดถ้วย = ผลที่เปิดแล้วยังมีผล
 * เหลือผู้เล่นที่มีเต๋าคนเดียว = ชนะปกติ
 */
function handlePlayerLeft(room, playerId, opts = {}) {
    const state = room.gameState;
    if (!state || state.mode !== MODE || state.status !== 'playing') return state;
    const player = getPlayer(room, playerId);
    if (!player || player.left) return state;
    const wasTurn = state.phase === 'bidding' && state.turn && state.turn.playerId === playerId;
    const turnSeat = state.turn ? seatIndexOf(state, state.turn.playerId) : -1;
    player.left = true;
    pushHistory(room, '🚪', `${player.name} ออกจากโต๊ะ`, 'left');
    const hadDice = player.dice.length > 0;
    const aliveNow = state.players.filter(p => p.dice.length > 0).length;
    // ผลตัดสินแล้วระหว่างเปิดถ้วย (เหลือผู้มีเต๋าคนเดียว) — คนออกไม่ล้มผล: ผู้ชนะยังชนะ ไม่ abandoned
    if (state.phase === 'reveal' && aliveNow <= 1) {
        bumpStep(state);
        return state;
    }
    if (state.players.length <= 2) return finishGame(room, 'มีคนออก', { abandoned: true });
    if (!state.players.some(p => !p.left && !isBotId(p.playerId))) return finishGame(room, 'คนจริงออกหมดแล้ว — จบเกม', { abandoned: true });
    // ตกรอบอยู่แล้ว (ไม่มีเต๋า) = แค่ทำเครื่องหมายว่าออก ไม่แตะรอบที่เล่นอยู่
    if (!hadDice) {
        bumpStep(state);
        return state;
    }
    player.dice = [];
    if (!state.eliminated.includes(playerId)) state.eliminated.push(playerId);
    const alive = alivePlayers(state);
    if (alive.length <= 1 && state.phase !== 'reveal') return finishGame(room, alive.length === 1 ? 'เหลือผู้ชนะคนเดียว' : 'มีคนออก', { abandoned: alive.length === 0 });
    if (state.phase === 'bidding') {
        const resume = wasTurn ? seatIndexOf(state, playerId) + 1 : turnSeat;
        beginRound(room, nextAliveSeat(state, resume), opts.rng || defaultRng);
    } else {
        bumpStep(state);
    }
    return state;
}

// ---------- เล่นแทน (หมดเวลา) และบอท ----------

function assertCurrentTurn(state, playerId, guard) {
    if (!state.turn || state.turn.playerId !== playerId || state.phase !== 'bidding') throw new Error('ยังไม่ถึงตาผู้เล่นนี้');
    const g = guard || {};
    if (g.turnNo !== undefined && g.turnNo !== null && Number(g.turnNo) !== Number(state.turn.no)) throw new Error('ตานี้ผ่านไปแล้ว');
    if (g.step !== undefined && g.step !== null && Number(g.step) !== Number(state.step)) throw new Error('จังหวะเปลี่ยนไปแล้ว — ดูหน้าจออีกครั้ง');
}

/** หน้าที่ถือมากสุดในหมู่ 2–6 (นับรวมเต๋า 1) · เสมอ = หน้าสูงกว่า */
function bestHeldFace(dice) {
    let best = MIN_FACE;
    let bestCount = -1;
    for (let f = MIN_FACE; f <= MAX_FACE; f += 1) {
        const c = countMatching(dice, f);
        if (c >= bestCount) { best = f; bestCount = c; }
    }
    return best;
}

/** จำนวนที่คาดว่ามีบนโต๊ะสำหรับหน้า face: เต๋าตัวเองที่ตรง + เต๋าที่ไม่รู้ / 3 (หน้า face + เต๋า 1 = 2/6) */
function expectedCount(state, player, face) {
    const unknown = totalDice(state) - player.dice.length;
    return countMatching(player.dice, face) + unknown / 3;
}

/** ตัดสินใจเล่นแทน/บอท — คืน { type: 'call' } หรือ { type: 'bid', quantity, face } ที่ถูกกติกาเสมอ */
function decideMove(state, player, { bluff = false } = {}) {
    const cur = state.bid;
    const held = bestHeldFace(player.dice);
    if (cur) {
        const callIt = cur.quantity > expectedCount(state, player, cur.face);
        if (callIt && !bluff) return { type: 'call' };
        const raise = minBidOnFace(state, held) || minBid(state);
        if (raise) return { type: 'bid', ...raise };
        return { type: 'call' };
    }
    return { type: 'bid', ...(minBidOnFace(state, held) || minBid(state)) };
}

function applyMove(room, playerId, move) {
    const state = room.gameState;
    if (move.type === 'call') return call(room, playerId, { step: state.step });
    return bid(room, playerId, { quantity: move.quantity, face: move.face, step: state.step });
}

/** หมดเวลา: โกหกถ้าที่ทาย > คาดการณ์ · ไม่งั้นทายต่ำสุดบนหน้าที่ถือมากสุด */
function autoPlayTurn(room, playerId, guard = {}) {
    const state = assertPlaying(room);
    assertCurrentTurn(state, playerId, guard);
    return applyMove(room, playerId, decideMove(state, getPlayer(room, playerId)));
}

/** บอท: เหมือนหมดเวลา + บลัฟเล็กน้อย (สุ่ม 15% ที่จะทายต่อบนหน้าที่ถือแทนการโกหก) */
function playBotTurn(room, playerId, guard = {}) {
    const state = assertPlaying(room);
    assertCurrentTurn(state, playerId, guard);
    const rng = guard.rng || defaultRng;
    const bluff = Number(rng(0, 100)) < BLUFF_PERCENT;
    return applyMove(room, playerId, decideMove(state, getPlayer(room, playerId), { bluff }));
}

// ---------- นับสถิติ ----------

function isRanked(state) {
    if (!state || state.debugUsed || state.abandoned) return false;
    return !(state.players || []).some(p => isBotId(p.playerId));
}

function resultIdOf(room) {
    return room?.gameState?.resultId || `liardice:${room?.roomId}:unknown`;
}

// ---------- /m เมนูทดสอบ (สิทธิ์ตรวจใน app.js) ----------

function debugTarget(room, actorId, target) {
    const id = target === undefined || target === null || target === '' ? actorId : target;
    const player = getPlayer(room, id);
    if (!player) throw new Error('ไม่พบผู้เล่นนี้ในโต๊ะ');
    if (player.left) throw new Error('ผู้เล่นนี้ออกจากโต๊ะแล้ว');
    return player;
}

function assertBidding(state) {
    if (state.phase !== 'bidding') throw new Error('ใช้ได้ระหว่างรอบทายเท่านั้น');
}

/** คืนข้อความสั้นไว้ลงบันทึกแอดมิน · คำสั่งที่แก้เกมตีตรา debugUsed (revealAll แค่ดู ไม่ตีตรา) · ไม่ประกาศในห้อง */
function debugAction(room, actorId, action, args = {}) {
    const state = assertPlaying(room);
    args = args || {};
    const rng = args.rng || defaultRng;
    switch (action) {
        case 'revealAll':
            // แค่ดู ไม่แก้เกม = ยังนับสถิติ (เจ้าของตัดสิน 2026-12-09)
            return 'เปิดดูเต๋าทุกคน';
        case 'setDice': {
            assertBidding(state);
            const player = debugTarget(room, actorId, args.target);
            const dice = Array.isArray(args.dice) ? args.dice.map(Number) : null;
            if (!dice || dice.length !== player.dice.length || dice.some(d => !Number.isInteger(d) || d < 1 || d > 6)) {
                throw new Error(`ต้องระบุเต๋า ${player.dice.length} ลูก (หน้า 1–6)`);
            }
            player.dice = dice;
            state.debugUsed = true;
            bumpStep(state);
            return `ตั้งเต๋า ${player.name} = ${dice.join(',')}`;
        }
        case 'takeDie': {
            assertBidding(state);
            const player = debugTarget(room, actorId, args.target);
            if (player.dice.length === 0) throw new Error('ผู้เล่นนี้ไม่มีเต๋าแล้ว');
            if (state.bid && state.bid.by === player.playerId && player.dice.length === 1) throw new Error('เอาเต๋าลูกสุดท้ายของคนที่ทายอยู่ไม่ได้ — จบรอบก่อน');
            state.debugUsed = true;
            removeDie(state, player);
            if (alivePlayers(state).length <= 1) {
                finishGame(room, 'เหลือผู้ชนะคนเดียว');
            } else if (player.dice.length === 0 && state.turn && state.turn.playerId === player.playerId) {
                beginTurn(room, nextAliveSeat(state, seatIndexOf(state, player.playerId) + 1));
            } else {
                bumpStep(state);
            }
            return `เอาเต๋า 1 ลูกจาก ${player.name}`;
        }
        case 'giveDie': {
            assertBidding(state);
            const player = debugTarget(room, actorId, args.target);
            if (player.dice.length === 0) throw new Error('ผู้เล่นตกรอบแล้ว');
            if (player.dice.length >= START_DICE) throw new Error(`มีเต๋าครบ ${START_DICE} ลูกแล้ว`);
            player.dice.push(rollDie(rng));
            state.debugUsed = true;
            bumpStep(state);
            return `ให้เต๋า 1 ลูกกับ ${player.name}`;
        }
        case 'skipTimer':
            state.debugUsed = true;
            state.phaseEndsAt = Date.now();
            bumpStep(state);
            return `ข้ามเวลา (${state.phase})`;
        case 'endRound': {
            assertBidding(state);
            state.debugUsed = true;
            beginRound(room, nextAliveSeat(state, state.startSeat), rng);
            return 'จบรอบนี้ (ไม่เสียเต๋า)';
        }
        case 'botTurn': {
            assertBidding(state);
            const id = state.turn.playerId;
            state.debugUsed = true;
            playBotTurn(room, id, { rng });
            return `ให้บอทเล่นตาของ ${getPlayer(room, id)?.name || id}`;
        }
        default:
            throw new Error('ไม่รู้จักคำสั่งทดสอบ: ' + action);
    }
}

/** /m ของแอดมินเว็บ: เต๋าทุกคน (ส่งเฉพาะ socket ที่ขอ) */
function buildAdminReveal(room) {
    const state = room && room.gameState;
    if (!state || state.mode !== MODE) return null;
    return {
        mode: MODE,
        status: state.status,
        phase: state.phase,
        round: state.round,
        step: state.step,
        debugUsed: !!state.debugUsed,
        ranked: isRanked(state),
        turn: state.turn ? { ...state.turn } : null,
        bid: state.bid ? { ...state.bid } : null,
        players: state.players.map(p => ({
            playerId: p.playerId, name: p.name, dice: p.dice.slice(), left: !!p.left, isBot: isBotId(p.playerId)
        }))
    };
}

// ---------- ส่งให้ client ----------

function buildClientState(room, viewerId) {
    const state = room.gameState;
    if (!state || state.mode !== MODE) return null;
    const viewer = getPlayer(room, viewerId);
    const bidding = state.phase === 'bidding';
    const revealing = state.phase === 'reveal' && !!state.reveal;
    const myTurn = !!viewer && !viewer.left && bidding && state.turn?.playerId === viewerId;
    const min = myTurn ? minBid(state) : null;
    const reveal = revealing ? {
        round: state.reveal.round,
        bid: { ...state.reveal.bid },
        bidderId: state.reveal.bidderId,
        callerId: state.reveal.callerId,
        count: state.reveal.count,
        outcome: state.reveal.outcome,
        loserId: state.reveal.loserId,
        loserOut: state.reveal.loserOut,
        dice: state.reveal.dice.map(d => ({ playerId: d.playerId, dice: d.dice.slice() }))
    } : null;
    // เต๋าตัวเอง: ระหว่างทาย = เต๋าปัจจุบัน · ระหว่างเปิดถ้วย = เต๋าที่เปิด (ก่อนหักลูก)
    let myDice = [];
    if (viewer && !viewer.left) {
        if (bidding) myDice = viewer.dice.slice();
        else if (revealing) myDice = (state.reveal.dice.find(d => d.playerId === viewerId)?.dice || []).slice();
    }
    const seat = p => ({
        playerId: p.playerId,
        name: p.name,
        color: p.color,
        avatar: p.avatar,
        avatarFrame: p.avatarFrame,
        ...avatarImageField(p),
        diceCount: p.dice.length,
        out: p.dice.length === 0,
        left: !!p.left,
        isBot: isBotId(p.playerId),
        isSelf: p.playerId === viewerId,
        isTurn: bidding && state.turn?.playerId === p.playerId,
        isBidder: !!state.bid && state.bid.by === p.playerId && bidding
    });
    return {
        mode: MODE,
        status: state.status,
        phase: state.phase,
        step: Number(state.step) || 0,
        round: state.round,
        phaseEndsAt: state.phaseEndsAt,
        isHost: room.admin === viewerId,
        hasBots: state.players.some(p => isBotId(p.playerId)),
        rules: { startDice: START_DICE, wild: WILD, minFace: MIN_FACE, maxFace: MAX_FACE, turnMs: TURN_MS, revealMs: REVEAL_MS },
        totalDice: totalDice(state),
        turn: bidding && state.turn ? { playerId: state.turn.playerId, no: state.turn.no } : null,
        bid: state.bid && bidding ? { quantity: state.bid.quantity, face: state.bid.face, by: state.bid.by } : (revealing ? { quantity: state.reveal.bid.quantity, face: state.reveal.bid.face, by: state.reveal.bidderId } : null),
        bids: ((bidding ? state.bids : (revealing ? state.reveal.bids : [])) || []).map(b => ({ playerId: b.playerId, quantity: b.quantity, face: b.face })),
        reveal,
        // ประวัติรอบ: สร้างตอน call เท่านั้น = เห็นได้หลังเปิดถ้วยของรอบนั้นแล้ว
        rounds: (state.rounds || []).map(r => ({
            round: r.round, bid: { ...r.bid }, bidderId: r.bidderId, bidderName: r.bidderName,
            callerId: r.callerId, callerName: r.callerName, bids: r.bids.map(b => ({ ...b })),
            dice: r.dice.map(d => ({ playerId: d.playerId, name: d.name, dice: d.dice.slice() })),
            count: r.count, outcome: r.outcome, loserId: r.loserId, loserName: r.loserName, loserOut: r.loserOut
        })),
        standings: state.phase === 'finished' ? state.standings : null,
        winner: state.phase === 'finished' ? state.winner : null,
        finishReason: state.phase === 'finished' ? state.finishReason : null,
        abandoned: !!state.abandoned,
        returnLobbyEndsAt: state.phase === 'finished' ? (state.returnLobbyEndsAt || null) : null,
        history: state.history || [],
        self: viewer ? {
            playerId: viewer.playerId,
            dice: myDice,
            out: viewer.dice.length === 0,
            left: !!viewer.left,
            isTurn: myTurn
        } : null,
        players: state.players.map(seat),
        availableActions: {
            canBid: myTurn && !!min,
            canCall: myTurn && !!state.bid,
            minBid: min,
            maxQuantity: totalDice(state),
            faces: [2, 3, 4, 5, 6]
        },
        fx: (state.fx || []).map(f => ({ ...f }))
    };
}

module.exports = {
    keepSeatOnLeave: true, // ที่นั่งคนออกยังอยู่ใน state (เต๋าถูกเอาออก) — engine จัดการต่อ
    finishedReturnMs: 20000,
    id: MODE,
    label: 'เต๋าโกหก',
    description: 'ทายจำนวนเต๋าใต้ถ้วย บลัฟหรือจับโกหก 2–6 คน เต๋า 1 เป็นไวลด์ · ใส่บอทได้',
    minPlayers: MIN_PLAYERS,
    maxPlayers: MAX_PLAYERS,
    MODE,
    START_DICE,
    MIN_FACE,
    MAX_FACE,
    WILD,
    BLUFF_PERCENT,
    TURN_MS,
    REVEAL_MS,
    isBotId,
    createPlayerState,
    createInitialState,
    resetRoomGame,
    createGame,
    bid,
    call,
    resolveReveal,
    isLegalBid,
    minBid,
    minBidOnFace,
    countMatching,
    expectedCount,
    decideMove,
    autoPlayTurn,
    playBotTurn,
    handlePlayerLeft,
    finishGame,
    isRanked,
    resultIdOf,
    debugAction,
    buildAdminReveal,
    buildClientState,
    computeStandings
};

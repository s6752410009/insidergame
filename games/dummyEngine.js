/**
 * ดัมมี่ (Dummy) — engine บริสุทธิ์ · 2–4 คน · ไพ่ 52 ใบ · 3 มือ รวมแต้ม
 *
 * แจก 11/9/7 ใบ (2/3/4 คน) แล้วเปิดใบถัดไปเป็น "หัว" (ใบแรกของกองทิ้ง)
 * ตาหนึ่ง: draw (จั่วกอง หรือ เก็บกองทิ้งตั้งแต่ใบที่เลือกขึ้นไป) → play (เกิด/ฝาก) → ทิ้ง 1 ใบ = จบตา
 *   - เก็บกองทิ้ง: ใบล่างสุดที่เก็บ (ใบที่เลือก) ต้องใช้ทันทีในตานั้น — เกิด หรือฝาก (ถ้าเคยเกิดแล้ว)
 *     ถ้าใช้ไม่ได้ เซิร์ฟเวอร์ปฏิเสธการเก็บ และ state ไม่เปลี่ยน
 *     คำสั่งเกิด/ฝากแรกหลังเก็บต้องใช้ใบนั้น (ไม่มีทางติดค้าง) · ยังไม่ได้ใช้ = ทิ้งไม่ได้
 *   - เกิด/ฝากต้องเหลือไพ่ในมือ ≥ 1 ใบไว้ทิ้ง
 *   - ฝากได้หลังเกิดแล้วอย่างน้อย 1 ครั้งในมือนี้
 * จบมือ: น็อก (ทิ้งใบสุดท้าย +50 · ไม่เคยเกิดก่อนตานี้ = น็อกมืด +100) · หรือต้องจั่วแต่กองจั่วหมด
 * แต้มมือ = แต้มที่เกิด/ฝาก + หัว 50 + โบนัสน็อก − ไพ่ค้างมือ (ไม่เกิด ×2) − โง่ 50 ต่อครั้ง
 *
 * ไพ่: สตริง rank+suit เช่น 'AS' '10H' '2C' 'QS' (แบบเดียวกับป๊อกเด้ง) รูปใช้ /assets/games/poker/<id ตัวเล็ก>.svg
 * กองจั่ว stock[0] = ใบถัดไป · กองทิ้ง discard[0] = ล่างสุด (หัว) · ไพ่ 52 ใบอยู่ใน มือ+กองจั่ว+กองทิ้ง+กองเกิด เสมอ
 *
 * ทุกคำสั่งต้องแนบ step ปัจจุบัน (เพิ่มทุกครั้งที่ state เปลี่ยน) — กดซ้ำ/หน้าจอเก่าถูกปฏิเสธ
 * นาฬิกาอยู่ใน runtime — engine ตั้ง phaseEndsAt ให้ client นับถอยหลัง
 * /m (debugAction) ตีตรา debugUsed = ไม่นับสถิติ · มือคนอื่นและลำดับกองจั่วไม่หลุดไปใน client state
 */

const crypto = require('crypto');
const { avatarImageField } = require('../public/js/playerAvatar');
const { gameAssetImage } = require('./gameAssets');

const MODE = 'dummy';
const MIN_PLAYERS = 2;
const MAX_PLAYERS = 4;
const TOTAL_HANDS = 3;
const HAND_SIZE = { 2: 11, 3: 9, 4: 7 };
const KNOCK_BONUS = 50;
const DARK_KNOCK_BONUS = 100;
const HEAD_BONUS = 50;
const FOOL_PENALTY = 50;
const SPETO_POINTS = 50;

const TURN_MS = Number(process.env.DUMMY_TURN_MS) || 30000;
const HAND_END_MS = Number(process.env.DUMMY_HAND_END_MS) || 9000;

const SUITS = ['S', 'H', 'D', 'C'];
const RANKS = ['A', '2', '3', '4', '5', '6', '7', '8', '9', '10', 'J', 'Q', 'K'];
const RANK_NUM = { A: 1, 2: 2, 3: 3, 4: 4, 5: 5, 6: 6, 7: 7, 8: 8, 9: 9, 10: 10, J: 11, Q: 12, K: 13 };
const SUIT_META = {
    S: { icon: '♠', red: false },
    H: { icon: '♥', red: true },
    D: { icon: '♦', red: true },
    C: { icon: '♣', red: false }
};
const SPETO = new Set(['2C', 'QS']);
const CARD_BACK = gameAssetImage('poker', 'back');

// ---------- ไพ่ ----------

function parseCard(id) {
    const m = typeof id === 'string' ? /^(A|[2-9]|10|J|Q|K)([SHDC])$/.exec(id) : null;
    return m ? { id, rank: m[1], suit: m[2], n: RANK_NUM[m[1]] } : null;
}

function isCardId(id) {
    return !!parseCard(id);
}

function isSpeto(id) {
    return SPETO.has(id);
}

/** แต้มไพ่: A 15 · 2–9 5 · 10 J Q K 10 · สเปโต (2♣ Q♠) 50 */
function cardPoints(id) {
    const c = parseCard(id);
    if (!c) return 0;
    if (SPETO.has(id)) return SPETO_POINTS;
    if (c.rank === 'A') return 15;
    if (c.n <= 9) return 5;
    return 10;
}

function describeCard(id) {
    const c = parseCard(id);
    if (!c) return null;
    return {
        id,
        rank: c.rank,
        suit: c.suit,
        icon: SUIT_META[c.suit].icon,
        red: SUIT_META[c.suit].red,
        label: c.rank + SUIT_META[c.suit].icon,
        points: cardPoints(id),
        speto: SPETO.has(id),
        image: gameAssetImage('poker', c.rank.toLowerCase() + c.suit.toLowerCase())
    };
}

function buildDeck() {
    const deck = [];
    SUITS.forEach(s => RANKS.forEach(r => deck.push(r + s)));
    return deck;
}

function defaultRng(min, max) {
    return crypto.randomInt(min, max);
}

function shuffle(items, rng = defaultRng) {
    const a = items.slice();
    for (let i = a.length - 1; i > 0; i -= 1) {
        const j = Number(rng(0, i + 1));
        if (!Number.isInteger(j) || j < 0 || j > i) throw new Error('สุ่มไพ่ผิดพลาด');
        [a[i], a[j]] = [a[j], a[i]];
    }
    return a;
}

/** เรียงไพ่ในมือ: ตามดอก (♠♥♦♣) แล้วตามแต้ม A→K */
function sortHand(cards) {
    return cards.slice().sort((x, y) => {
        const a = parseCard(x);
        const b = parseCard(y);
        return (SUITS.indexOf(a.suit) - SUITS.indexOf(b.suit)) || (a.n - b.n);
    });
}

function sortMeldCards(cards) {
    return cards.slice().sort((x, y) => {
        const a = parseCard(x);
        const b = parseCard(y);
        return (a.n - b.n) || (SUITS.indexOf(a.suit) - SUITS.indexOf(b.suit));
    });
}

// ---------- ตอง / เรียง ----------

/** 'set' (ตอง 3–4 ใบแต้มเดียวกัน) · 'run' (เรียง 3+ ใบดอกเดียวกัน A ต่ำเท่านั้น ไม่วน) · null */
function meldKind(cardIds) {
    if (!Array.isArray(cardIds) || cardIds.length < 3) return null;
    if (new Set(cardIds).size !== cardIds.length) return null;
    const cards = cardIds.map(parseCard);
    if (cards.some(c => !c)) return null;
    if (cards.length <= 4 && cards.every(c => c.rank === cards[0].rank)) return 'set';
    if (cards.every(c => c.suit === cards[0].suit)) {
        const ns = cards.map(c => c.n).sort((a, b) => a - b);
        if (ns.every((n, i) => i === 0 || n === ns[i - 1] + 1)) return 'run';
    }
    return null;
}

function isValidMeld(cardIds) {
    return meldKind(cardIds) !== null;
}

/** ฝากไพ่ใบนี้ลงกองเกิดนี้ได้ไหม (ต้องยังเป็นแบบเดิม) */
function canLayOffOn(meld, cardId) {
    if (!meld || !isCardId(cardId)) return false;
    const ids = meld.cards.map(c => c.card);
    if (ids.includes(cardId)) return false;
    return meldKind(ids.concat(cardId)) === meld.kind;
}

function layOffTargets(melds, cardId) {
    return (melds || []).filter(m => canLayOffOn(m, cardId)).map(m => m.id);
}

/** ตอง 3 ใบ / เรียง 3 ใบ ทั้งหมดในกองไพ่ pool ที่มีใบ cardId อยู่ด้วย */
function triplesWith(pool, cardId) {
    const c = parseCard(cardId);
    if (!c) return [];
    const have = new Set(pool);
    const out = [];
    const same = pool.filter(x => x !== cardId && parseCard(x)?.rank === c.rank);
    for (let i = 0; i < same.length; i += 1) {
        for (let j = i + 1; j < same.length; j += 1) out.push([cardId, same[i], same[j]]);
    }
    for (let start = c.n - 2; start <= c.n; start += 1) {
        if (start < 1 || start + 2 > 13) continue;
        const ids = [0, 1, 2].map(k => RANKS[start + k - 1] + c.suit);
        if (ids.every(id => have.has(id) || id === cardId)) out.push(ids);
    }
    return out;
}

/** ตอง/เรียงที่ยาวที่สุดในกอง pool ที่มีใบ cardId (คืน [] ถ้าไม่มี) */
function biggestMeldWith(pool, cardId) {
    const c = parseCard(cardId);
    if (!c) return [];
    const have = new Set(pool);
    const set = pool.filter(x => parseCard(x)?.rank === c.rank);
    let lo = c.n;
    let hi = c.n;
    while (lo > 1 && have.has(RANKS[lo - 2] + c.suit)) lo -= 1;
    while (hi < 13 && have.has(RANKS[hi] + c.suit)) hi += 1;
    const run = [];
    for (let n = lo; n <= hi; n += 1) run.push(RANKS[n - 1] + c.suit);
    const options = [set, run].filter(o => o.length >= 3);
    if (!options.length) return [];
    return options.sort((a, b) => sumPoints(b) - sumPoints(a) || b.length - a.length)[0];
}

/** ตัดกองเกิดให้เหลือไม่เกิน maxLen ใบ โดยยังมีใบ keep (ถ้ามี) — คืน [] ถ้าทำไม่ได้ */
function trimMeld(cards, maxLen, keep = null) {
    if (cards.length <= maxLen) return cards.slice();
    if (maxLen < 3) return [];
    const kind = meldKind(cards);
    if (kind === 'set') {
        const rest = cards.filter(c => c !== keep).sort((a, b) => cardPoints(b) - cardPoints(a));
        const out = (keep ? [keep] : []).concat(rest).slice(0, maxLen);
        return meldKind(out) ? out : [];
    }
    const sorted = sortMeldCards(cards);
    let best = [];
    for (let s = 0; s + maxLen <= sorted.length; s += 1) {
        const win = sorted.slice(s, s + maxLen);
        if (keep && !win.includes(keep)) continue;
        if (!best.length || sumPoints(win) > sumPoints(best)) best = win;
    }
    return best;
}

function sumPoints(cards) {
    return (cards || []).reduce((a, c) => a + cardPoints(c), 0);
}

// ---------- state ----------

function isBotId(playerId) {
    return String(playerId || '').startsWith('bot_');
}

function createPlayerState(player) {
    return {
        playerId: player.playerId,
        name: player.playerName || player.name || 'ผู้เล่น',
        color: player.color || '#f5c86b',
        avatar: player.avatar || '👤',
        avatarFrame: player.avatarFrame || 'none',
        ...avatarImageField(player),
        hand: [],
        melded: false,
        headBonus: 0,
        foolPenalty: 0,
        total: 0,
        handScores: [],
        left: false
    };
}

/** state ห้องรอ (roomManager เรียกตอนสร้าง/รีเซ็ตห้อง) */
function createInitialState() {
    return {
        mode: MODE,
        status: 'waiting',
        phase: 'lobby',
        hand: 0,
        totalHands: TOTAL_HANDS,
        step: 0,
        phaseEndsAt: null,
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

/** เปิดเกม: room.gameState ใหม่ แจกมือ 1 · opts.rng(min,max) ใช้แทน crypto.randomInt ในเทส */
function createGame(room, opts = {}) {
    const players = (room.players || []).filter(p => p && p.playerId);
    if (players.length < MIN_PLAYERS || players.length > MAX_PLAYERS) throw new Error(`ดัมมี่เล่นได้ ${MIN_PLAYERS}–${MAX_PLAYERS} คน`);
    const startedAt = new Date().toISOString();
    room.gameState = {
        mode: MODE,
        status: 'playing',
        phase: 'draw',
        hand: 0,
        totalHands: TOTAL_HANDS,
        step: 0,
        phaseEndsAt: null,
        resultId: `dummy:${room.roomId || 'room'}:${startedAt}`,
        startedAt,
        endedAt: null,
        stock: [],
        discard: [],
        headCard: null,
        melds: [],
        meldSeq: 0,
        turn: null,
        turnNo: 0,
        startSeat: 0,
        lastHand: null,
        handResults: [],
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
    dealHand(room, opts.rng || defaultRng);
    return room.gameState;
}

function getPlayer(room, playerId) {
    return ((room.gameState && room.gameState.players) || []).find(p => p.playerId === playerId) || null;
}

function bumpStep(state) {
    state.step = (Number(state.step) || 0) + 1;
}

function pushFx(room, event) {
    const state = room.gameState;
    state.fxSeq = (Number(state.fxSeq) || 0) + 1;
    state.fx = [...(state.fx || []), { seq: state.fxSeq, ...event }].slice(-16);
}

/** ประวัติสาธารณะเท่านั้น — ใส่ไพ่ (cards) ได้เฉพาะใบที่ทุกคนเห็นบนโต๊ะอยู่แล้ว: กองเกิด กองทิ้ง ใบที่เก็บจากกองทิ้ง (กองจั่ว/มือไม่เคยลงประวัติ) ถึงใบนั้นจะย้ายเข้ามือคนอื่นทีหลังก็เป็นข้อมูลที่ทุกคนเคยเห็น · ล้างทุกครั้งที่แจกมือใหม่ */
function pushHistory(room, icon, text, kind = null, extra = null) {
    // by = ผู้กระทำ · cards = เฉพาะไพ่ที่ทุกคนเห็นบนโต๊ะ ณ ตอนนั้น (กองเกิด/กองทิ้ง/ใบที่เก็บจากกองทิ้ง) — ห้องใส่ไพ่มือ/กองจั่ว
    const entry = { icon, text, kind, at: new Date().toISOString() };
    if (extra && extra.by) entry.by = extra.by;
    if (extra && Array.isArray(extra.cards) && extra.cards.length) entry.cards = extra.cards.slice();
    room.gameState.history = [entry, ...(room.gameState.history || [])].slice(0, 60);
}

function labelOf(id) {
    return describeCard(id)?.label || id;
}

function dealHand(room, rng = defaultRng) {
    const state = room.gameState;
    const n = state.players.length;
    const size = HAND_SIZE[n];
    const deck = shuffle(buildDeck(), rng);
    state.hand += 1;
    state.players.forEach(p => {
        p.hand = sortHand(deck.splice(0, size));
        p.melded = false;
        p.headBonus = 0;
        p.foolPenalty = 0;
    });
    const head = deck.shift();
    state.headCard = head;
    state.discard = [{ card: head, by: null, head: true, speto: SPETO.has(head), fool: false }];
    state.stock = deck;
    state.melds = [];
    state.lastHand = null;
    // fx/ประวัติของมือก่อนมีไพ่ที่ตอนนี้อาจอยู่ในมือคนอื่นแล้ว — ล้างทิ้ง (fxSeq ยังเดินต่อ · ตารางคะแนนอยู่ใน handResults)
    state.fx = [];
    state.history = [];
    state.startSeat = (state.hand - 1) % n;
    pushHistory(room, '🃏', `มือ ${state.hand}/${state.totalHands}`, 'deal');
    pushFx(room, { kind: 'deal', hand: state.hand });
    beginTurn(room, state.startSeat);
}

function seatIndexOf(state, playerId) {
    return state.players.findIndex(p => p.playerId === playerId);
}

/** เริ่มตาของที่นั่ง idx · คนที่ออกไปแล้ว = เล่นแทนทันที (มือไม่ค้าง) */
function beginTurn(room, idx) {
    const state = room.gameState;
    const player = state.players[idx % state.players.length];
    state.turnNo = (Number(state.turnNo) || 0) + 1;
    state.turn = {
        playerId: player.playerId,
        no: state.turnNo,
        drew: null,
        mustCard: null,
        taken: [],
        foolCheck: null,
        meldedAtStart: !!player.melded
    };
    state.phase = 'draw';
    state.phaseEndsAt = Date.now() + TURN_MS;
    bumpStep(state);
    if (player.left) autoPlayTurn(room, player.playerId);
}

function assertPlaying(room) {
    const state = room && room.gameState;
    if (!state || state.mode !== MODE) throw new Error('ยังไม่ได้เปิดเกมดัมมี่');
    if (state.status !== 'playing' || state.phase === 'finished') throw new Error('เกมจบแล้ว');
    return state;
}

function assertStep(state, step) {
    if (step === undefined || step === null || step === '' || Number(step) !== Number(state.step)) {
        throw new Error('จังหวะเปลี่ยนไปแล้ว — ดูหน้าจออีกครั้ง');
    }
}

/** ตรวจ step ก่อน (คำสั่งค้าง/กดซ้ำ) → ที่นั่ง → ตา → ช่วง */
function assertTurn(room, playerId, step, phase) {
    const state = assertPlaying(room);
    assertStep(state, step);
    const player = getPlayer(room, playerId);
    if (!player || (player.left && !state._auto)) throw new Error('คุณไม่ได้อยู่ในโต๊ะนี้');
    if (state.phase === 'handEnd') throw new Error('มือนี้จบแล้ว — รอมือต่อไป');
    if (!state.turn || state.turn.playerId !== playerId) throw new Error('ยังไม่ถึงตาคุณ');
    if (state.phase !== phase) throw new Error(phase === 'draw' ? 'จั่วไปแล้วในตานี้' : 'ต้องจั่วหรือเก็บไพ่ก่อน');
    return { state, player };
}

function removeFromHand(player, cardIds) {
    player.hand = player.hand.filter(c => !cardIds.includes(c));
}

/** เก็บกองทิ้งตั้งแต่ index ได้ไหม (ใบ index ต้องเกิดหรือฝากได้ทันที และเหลือไพ่ไว้ทิ้ง) */
function canTakeAt(state, player, index) {
    if (!Number.isInteger(index) || index < 0 || index >= state.discard.length) return false;
    const taken = state.discard.slice(index).map(e => e.card);
    const must = taken[0];
    const pool = player.hand.concat(taken);
    if (pool.length >= 4 && triplesWith(pool, must).length) return true;
    return !!player.melded && pool.length >= 2 && layOffTargets(state.melds, must).length > 0;
}

function takeableIndexes(state, player) {
    if (!player) return [];
    return state.discard.map((_, i) => i).filter(i => canTakeAt(state, player, i));
}

// ---------- คำสั่งผู้เล่น ----------

/** จั่วกองจั่ว · กองจั่วหมด = จบมือ (ไม่มีน็อก) */
function drawStock(room, playerId, { step } = {}) {
    const { state, player } = assertTurn(room, playerId, step, 'draw');
    if (!state.stock.length) {
        endHand(room, 'stock');
        return state;
    }
    const card = state.stock.shift();
    player.hand.push(card);
    player.hand = sortHand(player.hand);
    state.turn.drew = 'stock';
    state.phase = 'play';
    bumpStep(state);
    pushFx(room, { kind: 'draw', playerId });
    return state;
}

/**
 * เก็บกองทิ้งตั้งแต่ใบ index ขึ้นไปทั้งหมด · ใบ index ต้องเกิด/ฝากได้ทันที ไม่งั้นปฏิเสธ (state ไม่เปลี่ยน)
 * ส่ง cardIds มาด้วย = เก็บแล้วเกิดชุดนั้นในคำสั่งเดียว (ชุดไม่ถูก = ปฏิเสธทั้งคำสั่ง)
 */
function takeDiscard(room, playerId, { index, step, cardIds } = {}) {
    const { state, player } = assertTurn(room, playerId, step, 'draw');
    const idx = typeof index === 'string' && /^\d+$/.test(index) ? Number(index) : index;
    if (!Number.isInteger(idx) || idx < 0 || idx >= state.discard.length) throw new Error('ไม่มีไพ่ใบนี้ในกองทิ้ง');
    const taken = state.discard.slice(idx).map(e => e.card);
    const must = taken[0];
    if (cardIds !== undefined && cardIds !== null) {
        const pool = player.hand.concat(taken);
        validateMeld(pool, cardIds, must);
    } else if (!canTakeAt(state, player, idx)) {
        throw new Error(`เก็บไม่ได้ — ${labelOf(must)} ต้องเกิดหรือฝากได้ทันที`);
    }
    const top = state.discard[state.discard.length - 1];
    const entry = state.discard[idx];
    state.discard.splice(idx);
    player.hand = sortHand(player.hand.concat(taken));
    state.turn.drew = 'discard';
    state.turn.mustCard = must;
    state.turn.taken = taken.slice();
    state.turn.foolCheck = entry === top && entry.by && entry.by !== playerId && (entry.fool || entry.speto)
        ? { card: entry.card, discarder: entry.by, fool: !!entry.fool, speto: !!entry.speto }
        : null;
    state.phase = 'play';
    bumpStep(state);
    pushHistory(room, '🫴', `${player.name} เก็บกองทิ้ง ${taken.length} ใบ`, 'take', { by: playerId, cards: taken });
    pushFx(room, { kind: 'take', playerId, cards: taken.slice() });
    if (cardIds !== undefined && cardIds !== null) meld(room, playerId, { cardIds, step: state.step });
    return state;
}

function validateMeld(pool, cardIds, mustCard) {
    if (!Array.isArray(cardIds) || cardIds.some(c => typeof c !== 'string')) throw new Error('เลือกไพ่ที่จะเกิด');
    if (new Set(cardIds).size !== cardIds.length) throw new Error('เลือกไพ่ซ้ำ');
    if (cardIds.some(c => !pool.includes(c))) throw new Error('ไม่มีไพ่ใบนี้ในมือ');
    const kind = meldKind(cardIds);
    if (!kind) throw new Error('ต้องเป็นตอง (แต้มเดียวกัน 3–4 ใบ) หรือเรียง (ดอกเดียวกัน 3 ใบขึ้นไป)');
    if (mustCard && !cardIds.includes(mustCard)) throw new Error(`ต้องเกิด ${labelOf(mustCard)} ที่เก็บมาก่อน`);
    if (pool.length - cardIds.length < 1) throw new Error('ต้องเหลือไพ่ไว้ทิ้งอย่างน้อย 1 ใบ');
    return kind;
}

/** ไพ่ออกจากมือลงโต๊ะ: หัว +50 · ใบที่เก็บมาใช้แล้ว · ตรวจโง่ของคนทิ้ง */
function creditUsed(room, player, cardIds, how) {
    const state = room.gameState;
    cardIds.forEach(card => {
        if (SPETO.has(card)) pushFx(room, { kind: 'speto', playerId: player.playerId, card });
        if (card === state.headCard) {
            player.headBonus += HEAD_BONUS;
            pushFx(room, { kind: 'head', playerId: player.playerId, card });
            pushHistory(room, '👑', `${player.name} หัว +${HEAD_BONUS}`, 'head', { by: player.playerId, cards: [card] });
        }
    });
    const turn = state.turn;
    if (turn.mustCard && cardIds.includes(turn.mustCard)) {
        const check = turn.foolCheck;
        if (check && check.card === turn.mustCard && (check.speto || (check.fool && how === 'layoff'))) {
            const fool = getPlayer(room, check.discarder);
            if (fool) {
                fool.foolPenalty += FOOL_PENALTY;
                pushFx(room, { kind: 'fool', playerId: fool.playerId, card: check.card });
                pushHistory(room, '🤦', `${fool.name} โง่ −${FOOL_PENALTY}`, 'fool', { by: fool.playerId, cards: [check.card] });
            }
        }
        turn.mustCard = null;
        turn.foolCheck = null;
    }
}

/** เกิด: ตอง/เรียงจากมือ 1 ชุด */
function meld(room, playerId, { cardIds, step } = {}) {
    const { state, player } = assertTurn(room, playerId, step, 'play');
    const kind = validateMeld(player.hand, cardIds, state.turn.mustCard);
    removeFromHand(player, cardIds);
    state.meldSeq = (Number(state.meldSeq) || 0) + 1;
    const m = { id: 'm' + state.meldSeq, owner: playerId, kind, cards: sortMeldCards(cardIds).map(card => ({ card, by: playerId })) };
    state.melds.push(m);
    player.melded = true;
    creditUsed(room, player, cardIds, 'meld');
    bumpStep(state);
    pushHistory(room, '✨', `${player.name} เกิด ${m.cards.map(c => labelOf(c.card)).join(' ')}`, 'meld', { by: playerId, cards: m.cards.map(c => c.card) });
    pushFx(room, { kind: 'meld', playerId, meldId: m.id, cards: cardIds.slice() });
    return state;
}

/** ฝาก: ไพ่ 1 ใบลงกองเกิดใดก็ได้บนโต๊ะ (ต้องเคยเกิดแล้วในมือนี้) */
function layOff(room, playerId, { cardId, targetMeldId, step } = {}) {
    const { state, player } = assertTurn(room, playerId, step, 'play');
    if (!player.melded) throw new Error('ต้องเกิดก่อนถึงจะฝากได้');
    if (!player.hand.includes(cardId)) throw new Error('ไม่มีไพ่ใบนี้ในมือ');
    if (state.turn.mustCard && cardId !== state.turn.mustCard) throw new Error(`ต้องใช้ ${labelOf(state.turn.mustCard)} ที่เก็บมาก่อน`);
    if (player.hand.length < 2) throw new Error('ต้องเหลือไพ่ไว้ทิ้งอย่างน้อย 1 ใบ');
    const target = state.melds.find(m => m.id === targetMeldId);
    if (!target) throw new Error('ไม่มีกองเกิดนี้บนโต๊ะ');
    if (!canLayOffOn(target, cardId)) throw new Error('ฝากใบนี้ลงกองนี้ไม่ได้');
    removeFromHand(player, [cardId]);
    target.cards.push({ card: cardId, by: playerId });
    const order = sortMeldCards(target.cards.map(c => c.card));
    target.cards.sort((a, b) => order.indexOf(a.card) - order.indexOf(b.card));
    creditUsed(room, player, [cardId], 'layoff');
    bumpStep(state);
    pushHistory(room, '📥', `${player.name} ฝาก ${labelOf(cardId)}`, 'layoff', { by: playerId, cards: [cardId] });
    pushFx(room, { kind: 'layoff', playerId, meldId: target.id, card: cardId });
    return state;
}

/** ทิ้ง 1 ใบ = จบตา · ใบสุดท้าย = น็อก */
function discard(room, playerId, { cardId, step } = {}) {
    const { state, player } = assertTurn(room, playerId, step, 'play');
    if (state.turn.mustCard) throw new Error(`ต้องเกิด ${labelOf(state.turn.mustCard)} ที่เก็บมาก่อนทิ้ง`);
    if (!player.hand.includes(cardId)) throw new Error('ไม่มีไพ่ใบนี้ในมือ');
    removeFromHand(player, [cardId]);
    const knock = player.hand.length === 0;
    // โง่: ทิ้งใบที่ตัวเองฝากได้ (เกิดแล้ว) — ตรวจตอนคนถัดไปเก็บไปใช้
    const fool = !knock && player.melded && layOffTargets(state.melds, cardId).length > 0;
    state.discard.push({ card: cardId, by: playerId, head: false, speto: SPETO.has(cardId), fool });
    pushFx(room, { kind: 'discard', playerId, card: cardId });
    if (knock) {
        endHand(room, 'knock', playerId);
        return state;
    }
    pushHistory(room, '🗑️', `${player.name} ทิ้งไพ่`, 'discard', { by: playerId, cards: [cardId] });
    beginTurn(room, seatIndexOf(state, playerId) + 1);
    return state;
}

// ---------- จบมือ / จบเกม ----------

function scoreHand(state, reason, knockerId) {
    const dark = reason === 'knock' && state.turn && !state.turn.meldedAtStart;
    return state.players.map(p => {
        const meldCards = [];
        state.melds.forEach(m => m.cards.forEach(c => { if (c.by === p.playerId) meldCards.push(c.card); }));
        const meldPoints = sumPoints(meldCards);
        const knockBonus = knockerId === p.playerId ? (dark ? DARK_KNOCK_BONUS : KNOCK_BONUS) : 0;
        const handCards = sortHand(p.hand);
        const headInHand = handCards.includes(state.headCard);
        const handPoints = sumPoints(handCards) + (headInHand ? HEAD_BONUS : 0);
        const notMelded = !p.melded;
        const handPenalty = notMelded ? handPoints * 2 : handPoints;
        const net = meldPoints + p.headBonus + knockBonus - handPenalty - p.foolPenalty;
        return {
            playerId: p.playerId,
            name: p.name,
            meldCards: sortMeldCards(meldCards),
            meldPoints,
            headBonus: p.headBonus,
            knockBonus,
            darkKnock: knockBonus === DARK_KNOCK_BONUS,
            handCards,
            headInHand,
            handPoints,
            notMelded,
            handPenalty,
            foolPenalty: p.foolPenalty,
            net,
            left: !!p.left
        };
    });
}

/** จบมือ: reason 'knock' | 'stock' | 'admin' */
function endHand(room, reason, knockerId = null) {
    const state = room.gameState;
    const rows = scoreHand(state, reason, knockerId);
    rows.forEach(r => {
        const p = getPlayer(room, r.playerId);
        p.total += r.net;
        p.handScores.push(r.net);
    });
    const knocker = knockerId ? getPlayer(room, knockerId) : null;
    const dark = rows.some(r => r.darkKnock);
    state.lastHand = { hand: state.hand, reason, knockerId, darkKnock: dark, headCard: state.headCard, rows };
    state.handResults = [...(state.handResults || []), { hand: state.hand, reason, knockerId, rows: rows.map(r => ({ playerId: r.playerId, net: r.net })) }];
    state.turn = null;
    if (reason === 'knock') {
        const lastDiscard = state.discard[state.discard.length - 1];
        pushHistory(room, '💥', `${knocker.name} ${dark ? 'น็อกมืด' : 'น็อก'}!`, 'knock', { by: knockerId, cards: lastDiscard && lastDiscard.by === knockerId ? [lastDiscard.card] : [] });
        pushFx(room, { kind: dark ? 'darkKnock' : 'knock', playerId: knockerId });
    } else {
        // แอดมินจบมือ (/m) ต้องดูเหมือนจบมือปกติ — ห้องไม่รู้ว่ามีคนใช้ /m
        pushHistory(room, '📭', 'กองจั่วหมด — จบมือ', 'handEnd');
    }
    pushFx(room, { kind: 'handEnd', hand: state.hand, reason });
    if (state.hand >= state.totalHands) return finishGame(room, `ครบ ${state.totalHands} มือ`);
    state.phase = 'handEnd';
    state.phaseEndsAt = Date.now() + HAND_END_MS;
    bumpStep(state);
    return state;
}

/** มือต่อไป (runtime เรียกหลังหน้าสรุปมือ) */
function nextHand(room, opts = {}) {
    const state = assertPlaying(room);
    if (state.phase !== 'handEnd') throw new Error('มือนี้ยังไม่จบ');
    dealHand(room, opts.rng || defaultRng);
    return state;
}

/** อันดับตามแต้มรวม · เสมอ = ลำดับที่นั่ง · คนออกไปท้าย — รับ state หรือ room */
function computeStandings(stateOrRoom) {
    const state = stateOrRoom && stateOrRoom.gameState ? stateOrRoom.gameState : stateOrRoom;
    return (state.players || [])
        .map((p, seat) => ({
            seat,
            playerId: p.playerId,
            name: p.name,
            total: p.total,
            handScores: p.handScores.slice(),
            isBot: isBotId(p.playerId),
            left: !!p.left
        }))
        .sort((a, b) => (a.left - b.left) || (b.total - a.total) || (a.seat - b.seat))
        .map((row, i) => ({ ...row, rank: i + 1 }));
}

function finishGame(room, reason, { abandoned = false } = {}) {
    const state = room.gameState;
    state.status = 'finished';
    state.phase = 'finished';
    state.phaseEndsAt = null;
    state.turn = null;
    state.abandoned = !!(state.abandoned || abandoned);
    state.finishReason = reason || `ครบ ${state.totalHands} มือ`;
    state.endedAt = new Date().toISOString();
    state.standings = computeStandings(state);
    const top = state.standings.find(r => !r.left) || state.standings[0] || null;
    state.winner = top ? { playerId: top.playerId, name: top.name, total: top.total } : null;
    bumpStep(state);
    pushHistory(room, '🏁', state.finishReason, 'finished');
    pushFx(room, { kind: 'finished', abandoned: state.abandoned });
    return state;
}

/**
 * คนออกกลางเกม: 2 คน (หรือเหลือคนเล่นไม่ถึง 2) = จบเกม "มีคนออก" ไม่นับสถิติ
 * 3+ คน = เล่นแทนทุกตาของคนออก (ถ้าเป็นตาเขาอยู่ เล่นแทนทันที) · คนจริงออกหมด = จบเกม
 */
function handlePlayerLeft(room, playerId) {
    const state = room.gameState;
    if (!state || state.mode !== MODE || state.status !== 'playing') return state;
    const player = getPlayer(room, playerId);
    if (!player || player.left) return state;
    player.left = true;
    pushHistory(room, '🚪', `${player.name} ออกจากโต๊ะ`, 'left');
    const remaining = state.players.filter(p => !p.left);
    if (state.players.length <= 2 || remaining.length < 2) return finishGame(room, 'มีคนออก', { abandoned: true });
    if (!remaining.some(p => !isBotId(p.playerId))) return finishGame(room, 'คนจริงออกหมดแล้ว — จบเกม', { abandoned: true });
    if ((state.phase === 'draw' || state.phase === 'play') && state.turn && state.turn.playerId === playerId) {
        autoPlayTurn(room, playerId);
    }
    return state;
}

// ---------- เล่นแทน (หมดเวลา / คนออก) และบอท ----------

/** ใช้ใบที่เก็บมาให้ได้ (เกิดชุดใหญ่สุดที่มีใบนั้น ไม่ได้ก็ฝาก) */
function settleMustCard(room, playerId) {
    const state = room.gameState;
    const player = getPlayer(room, playerId);
    const must = state.turn && state.turn.mustCard;
    if (!must) return;
    const best = trimMeld(biggestMeldWith(player.hand, must), player.hand.length - 1, must);
    if (best.length >= 3) {
        meld(room, playerId, { cardIds: best, step: state.step });
        return;
    }
    const target = layOffTargets(state.melds, must)[0];
    if (target && player.melded) {
        layOff(room, playerId, { cardId: must, targetMeldId: target, step: state.step });
        return;
    }
    throw new Error('ใช้ไพ่ที่เก็บมาไม่ได้');
}

/** เกิดทุกชุดที่เกิดได้ (ชุดแต้มสูงก่อน) โดยเหลือไพ่ไว้ทิ้ง ≥ 1 ใบ */
function meldEverything(room, playerId) {
    const state = room.gameState;
    const player = getPlayer(room, playerId);
    for (let guard = 0; guard < 20; guard += 1) {
        if (state.phase !== 'play' || state.turn?.playerId !== playerId) return;
        let best = [];
        player.hand.forEach(card => {
            const m = trimMeld(biggestMeldWith(player.hand, card), player.hand.length - 1);
            if (m.length >= 3 && (sumPoints(m) > sumPoints(best) || (sumPoints(m) === sumPoints(best) && m.length > best.length))) best = m;
        });
        if (!best.length) return;
        meld(room, playerId, { cardIds: best, step: state.step });
    }
}

function layOffEverything(room, playerId) {
    const state = room.gameState;
    const player = getPlayer(room, playerId);
    if (!player.melded) return;
    for (let guard = 0; guard < 60; guard += 1) {
        if (state.phase !== 'play' || player.hand.length < 2) return;
        const card = player.hand.find(c => layOffTargets(state.melds, c).length);
        if (!card) return;
        layOff(room, playerId, { cardId: card, targetMeldId: layOffTargets(state.melds, card)[0], step: state.step });
    }
}

function highestFirst(a, b) {
    const pa = parseCard(a);
    const pb = parseCard(b);
    return (cardPoints(b) - cardPoints(a)) || (pb.n - pa.n) || (SUITS.indexOf(pa.suit) - SUITS.indexOf(pb.suit));
}

/** ใบทิ้งตอนหมดเวลา: แต้มสูงสุดที่ไม่ใช่สเปโต (เหลือแต่สเปโตก็ทิ้งสเปโต) */
function autoDiscardChoice(hand) {
    const plain = hand.filter(c => !SPETO.has(c)).sort(highestFirst);
    return plain[0] || hand.slice().sort(highestFirst)[0];
}

/** ใบนี้ช่วยมือไหม: มีแต้มเดียวกัน หรือดอกเดียวกันห่าง ≤ 2 */
function helpsHand(hand, card) {
    const c = parseCard(card);
    return hand.some(o => {
        if (o === card) return false;
        const x = parseCard(o);
        return x.rank === c.rank || (x.suit === c.suit && Math.abs(x.n - c.n) <= 2);
    });
}

function botDiscardChoice(state, hand) {
    const score = card => {
        let s = cardPoints(card);
        if (SPETO.has(card)) s -= 1000;
        if (helpsHand(hand, card)) s -= 200;
        if (layOffTargets(state.melds, card).length) s -= 100; // ไม่ทิ้งใบที่คนถัดไปเก็บไปฝากได้
        return s;
    };
    return hand.slice().sort((a, b) => (score(b) - score(a)) || highestFirst(a, b))[0];
}

/**
 * นาฬิกา/บอทของ runtime ส่ง { turnNo, step } ที่จำไว้ตอนตั้ง — ตาเปลี่ยนแล้ว (หรือ state ขยับ) = ปฏิเสธ
 * กัน timer ค้างไปเล่นตาถัดไปของคนเดิมทันที · ไม่ส่ง = ไม่เช็ค (ใช้ภายใน engine/เทส)
 */
function assertCurrentTurn(state, playerId, guard) {
    if (!state.turn || state.turn.playerId !== playerId || !['draw', 'play'].includes(state.phase)) throw new Error('ยังไม่ถึงตาผู้เล่นนี้');
    const g = guard || {};
    if (g.turnNo !== undefined && g.turnNo !== null && Number(g.turnNo) !== Number(state.turn.no)) throw new Error('ตานี้ผ่านไปแล้ว');
    if (g.step !== undefined && g.step !== null && Number(g.step) !== Number(state.step)) throw new Error('จังหวะเปลี่ยนไปแล้ว — ดูหน้าจออีกครั้ง');
}

/** เล่นทั้งตาแทน: จั่วกอง · เกิดทุกอย่างที่เกิดได้ · ทิ้งใบแต้มสูงสุดที่ไม่ใช่สเปโต */
function autoPlayTurn(room, playerId, guard = {}) {
    const state = assertPlaying(room);
    assertCurrentTurn(state, playerId, guard);
    const wasAuto = state._auto;
    state._auto = true;
    try {
        if (state.phase === 'draw') {
            drawStock(room, playerId, { step: state.step });
            if (state.phase !== 'play') return state;
        }
        settleMustCard(room, playerId);
        meldEverything(room, playerId);
        const player = getPlayer(room, playerId);
        discard(room, playerId, { cardId: autoDiscardChoice(player.hand), step: state.step });
    } finally {
        if (!wasAuto) delete state._auto;
    }
    return state;
}

/** บอท: เก็บกองทิ้งเมื่อเกิดได้ (ใบบนสุดก่อน) · เกิดทุกอย่าง · ฝาก · ทิ้งใบสูงสุดที่ไม่ช่วยมือ */
function playBotTurn(room, playerId, guard = {}) {
    const state = assertPlaying(room);
    assertCurrentTurn(state, playerId, guard);
    const wasAuto = state._auto;
    state._auto = true;
    try {
        const player = getPlayer(room, playerId);
        if (state.phase === 'draw') {
            const options = takeableIndexes(state, player);
            if (options.length) {
                takeDiscard(room, playerId, { index: options[options.length - 1], step: state.step });
            } else {
                drawStock(room, playerId, { step: state.step });
                if (state.phase !== 'play') return state;
            }
        }
        settleMustCard(room, playerId);
        meldEverything(room, playerId);
        layOffEverything(room, playerId);
        discard(room, playerId, { cardId: botDiscardChoice(state, player.hand), step: state.step });
    } finally {
        if (!wasAuto) delete state._auto;
    }
    return state;
}

// ---------- นับสถิติ ----------

function isRanked(state) {
    if (!state || state.debugUsed || state.abandoned) return false;
    return !(state.players || []).some(p => isBotId(p.playerId));
}

function resultIdOf(room) {
    return room?.gameState?.resultId || `dummy:${room?.roomId}:unknown`;
}

// ---------- /m เมนูทดสอบ (สิทธิ์ตรวจใน app.js) ----------

function debugTarget(room, actorId, target) {
    const id = target === undefined || target === null || target === '' ? actorId : target;
    const player = getPlayer(room, id);
    if (!player) throw new Error('ไม่พบผู้เล่นนี้ในโต๊ะ');
    if (player.left) throw new Error('ผู้เล่นนี้ออกจากโต๊ะแล้ว');
    return player;
}

function assertInHand(state) {
    if (state.phase !== 'draw' && state.phase !== 'play') throw new Error('ใช้ได้ระหว่างเล่นมือเท่านั้น');
}

/** หาตองหรือเรียง 3 ใบในกอง pool (ใบในมือก่อน) */
function findAnyTriple(pool) {
    for (const card of pool) {
        const t = triplesWith(pool, card);
        if (t.length) return t[0];
    }
    return null;
}

/** คืนข้อความสั้นไว้ลงบันทึกแอดมิน · ทุกคำสั่งตีตรา debugUsed · ไม่ประกาศในห้อง */
function debugAction(room, actorId, action, args = {}) {
    const state = assertPlaying(room);
    args = args || {};
    switch (action) {
        case 'giveCard': {
            assertInHand(state);
            const player = debugTarget(room, actorId, args.target);
            const card = String(args.card || '').toUpperCase();
            const pos = state.stock.indexOf(card);
            if (pos < 0) throw new Error('ไพ่ใบนี้ไม่อยู่ในกองจั่ว');
            if (state.turn?.playerId === player.playerId && state.turn.mustCard) throw new Error('รอให้ใช้ใบที่เก็บมาก่อน');
            const out = args.replace && player.hand.includes(args.replace) ? args.replace : player.hand.slice().sort((a, b) => -highestFirst(a, b))[0];
            state.stock[pos] = out;
            player.hand = sortHand(player.hand.filter(c => c !== out).concat(card));
            state.debugUsed = true;
            bumpStep(state);
            return `ให้ ${labelOf(card)} กับ ${player.name} (คืน ${labelOf(out)} ลงกองจั่ว)`;
        }
        case 'setNextStock': {
            assertInHand(state);
            const card = String(args.card || '').toUpperCase();
            const pos = state.stock.indexOf(card);
            if (pos < 0) throw new Error('ไพ่ใบนี้ไม่อยู่ในกองจั่ว');
            state.stock.splice(pos, 1);
            state.stock.unshift(card);
            state.debugUsed = true;
            bumpStep(state);
            return `ใบถัดไปในกองจั่ว = ${labelOf(card)}`;
        }
        case 'knockReady': {
            assertInHand(state);
            const player = debugTarget(room, actorId, args.target || state.turn?.playerId);
            const inPlay = state.turn?.playerId === player.playerId && state.phase === 'play';
            if (inPlay && state.turn.mustCard) throw new Error('รอให้ใช้ใบที่เก็บมาก่อน');
            const pool = player.hand.concat(state.stock);
            const triple = findAnyTriple(pool);
            if (!triple) throw new Error('หาชุดเกิดไม่ได้');
            const extra = inPlay ? pool.filter(c => !triple.includes(c)).slice(0, 1) : [];
            const newHand = triple.concat(extra);
            const back = player.hand.filter(c => !newHand.includes(c));
            state.stock = state.stock.filter(c => !newHand.includes(c)).concat(back);
            player.hand = sortHand(newHand);
            state.debugUsed = true;
            bumpStep(state);
            return `${player.name} มือพร้อมน็อก (${player.hand.length} ใบ)`;
        }
        case 'skipTimer':
            state.debugUsed = true;
            state.phaseEndsAt = Date.now();
            bumpStep(state); // client/runtime เห็นนาฬิกาใหม่ทันที
            return `ข้ามเวลา (${state.phase})`;
        case 'endHand':
            assertInHand(state);
            state.debugUsed = true;
            endHand(room, 'admin');
            return 'จบมือนี้';
        case 'botTurn': {
            assertInHand(state);
            const id = state.turn.playerId;
            state.debugUsed = true;
            playBotTurn(room, id);
            return `ให้บอทเล่นตาของ ${getPlayer(room, id)?.name || id}`;
        }
        default:
            throw new Error('ไม่รู้จักคำสั่งทดสอบ: ' + action);
    }
}

/** /m ของแอดมินเว็บ: ทุกมือ + ลำดับกองจั่ว (ส่งเฉพาะ socket ที่ขอ) */
function buildAdminReveal(room) {
    const state = room && room.gameState;
    if (!state || state.mode !== MODE) return null;
    return {
        mode: MODE,
        status: state.status,
        phase: state.phase,
        hand: state.hand,
        step: state.step,
        debugUsed: !!state.debugUsed,
        ranked: isRanked(state),
        turn: state.turn ? { ...state.turn, taken: (state.turn.taken || []).slice(), foolCheck: state.turn.foolCheck ? { ...state.turn.foolCheck } : null } : null,
        headCard: state.headCard,
        stock: (state.stock || []).slice(),
        discard: (state.discard || []).map(e => ({ ...e })),
        players: state.players.map(p => ({
            playerId: p.playerId, name: p.name, hand: p.hand.slice(), melded: !!p.melded, total: p.total,
            headBonus: p.headBonus, foolPenalty: p.foolPenalty, left: !!p.left, isBot: isBotId(p.playerId)
        }))
    };
}

// ---------- ส่งให้ client ----------

/** /m จบมือ = 'admin' ในเซิร์ฟเวอร์ · ฝั่งผู้เล่นเห็นเป็นจบมือแบบกองหมด (ไม่เปิดเผยว่ามีคนใช้ /m) */
function publicReason(reason) {
    return reason === 'admin' ? 'stock' : reason;
}

function publicMeld(m) {
    return { id: m.id, owner: m.owner, kind: m.kind, cards: m.cards.map(c => ({ ...describeCard(c.card), by: c.by })) };
}

function buildClientState(room, viewerId) {
    const state = room.gameState;
    if (!state || state.mode !== MODE) return null;
    const viewer = getPlayer(room, viewerId);
    const inHand = state.phase === 'draw' || state.phase === 'play';
    const myTurn = !!viewer && !viewer.left && inHand && state.turn?.playerId === viewerId;
    const revealHand = state.phase === 'handEnd' || state.phase === 'finished';
    const must = state.turn?.mustCard || null;
    const melds = state.melds || [];
    // ไพ่ที่ผู้ชมคนนี้ต้องไม่เห็น: มือคนอื่น + กองจั่ว (รวมใบที่เคยเปิดในกองทิ้งแล้วถูกเก็บเข้ามือคนอื่น)
    const hidden = new Set(state.stock || []);
    const handRevealed = revealHand && state.lastHand && state.lastHand.hand === state.hand;
    if (!handRevealed) state.players.forEach(p => { if (p.playerId !== viewerId) p.hand.forEach(c => hidden.add(c)); });
    const visible = ids => (ids || []).filter(c => !hidden.has(c));
    const fx = (state.fx || []).map(f => {
        const out = { ...f };
        if (out.reason === 'admin') out.reason = 'stock';
        if (out.card && hidden.has(out.card)) delete out.card;
        if (Array.isArray(out.cards)) out.cards = visible(out.cards);
        return out;
    });
    const seat = p => ({
        playerId: p.playerId,
        name: p.name,
        color: p.color,
        avatar: p.avatar,
        avatarFrame: p.avatarFrame,
        ...avatarImageField(p),
        handCount: p.hand.length,
        melded: !!p.melded,
        total: p.total,
        handScores: p.handScores.slice(),
        left: !!p.left,
        isBot: isBotId(p.playerId),
        isSelf: p.playerId === viewerId,
        isTurn: inHand && state.turn?.playerId === p.playerId
    });
    const myHand = viewer ? sortHand(viewer.hand) : [];
    const actions = {
        canDraw: myTurn && state.phase === 'draw',
        takeableIndexes: myTurn && state.phase === 'draw' ? takeableIndexes(state, viewer) : [],
        canMeld: myTurn && state.phase === 'play' && myHand.length >= 4,
        canLayOff: myTurn && state.phase === 'play' && !!viewer.melded && myHand.length >= 2,
        canDiscard: myTurn && state.phase === 'play' && !must,
        mustCard: myTurn ? must : null
    };
    return {
        mode: MODE,
        status: state.status,
        phase: state.phase,
        step: Number(state.step) || 0,
        hand: state.hand,
        totalHands: state.totalHands,
        phaseEndsAt: state.phaseEndsAt,
        isHost: room.admin === viewerId,
        hasBots: state.players.some(p => isBotId(p.playerId)),
        cardBack: CARD_BACK,
        rules: { handSize: HAND_SIZE[state.players.length] || null, knock: KNOCK_BONUS, darkKnock: DARK_KNOCK_BONUS, head: HEAD_BONUS, fool: FOOL_PENALTY, spetoPoints: SPETO_POINTS },
        turn: inHand && state.turn ? { playerId: state.turn.playerId, drew: state.turn.drew, mustCard: must && !hidden.has(must) ? must : null, taken: visible(state.turn.taken), mustPending: !!must } : null,
        // นับกองจั่วเฉพาะระหว่างเล่น — หน้าสรุปมือ/จบเกมไม่ส่ง (ไม่บอกว่ากองเหลือกี่ใบตอนน็อก)
        stockCount: inHand ? (state.stock || []).length : null,
        headCard: state.headCard ? describeCard(state.headCard) : null,
        discard: (state.discard || []).map(e => ({ ...describeCard(e.card), by: e.by, head: !!e.head })),
        melds: melds.map(publicMeld),
        // ไพ่ในมือคนอื่นเปิดเฉพาะหน้าสรุปมือ (มือที่จบแล้ว)
        lastHand: revealHand && state.lastHand ? {
            ...state.lastHand,
            reason: publicReason(state.lastHand.reason),
            rows: state.lastHand.rows.map(r => ({ ...r, meldCards: r.meldCards.map(describeCard), handCards: r.handCards.map(describeCard) }))
        } : null,
        handResults: (state.handResults || []).map(h => ({ hand: h.hand, reason: publicReason(h.reason), knockerId: h.knockerId, rows: h.rows.map(r => ({ ...r })) })),
        standings: state.phase === 'finished' ? state.standings : null,
        winner: state.phase === 'finished' ? state.winner : null,
        finishReason: state.phase === 'finished' ? state.finishReason : null,
        abandoned: !!state.abandoned,
        returnLobbyEndsAt: state.phase === 'finished' ? (state.returnLobbyEndsAt || null) : null,
        history: (state.history || []).map(h => ({ icon: h.icon, text: h.text, kind: h.kind, by: h.by || null, cards: Array.isArray(h.cards) ? h.cards.slice() : [], at: h.at })),
        self: viewer ? {
            playerId: viewer.playerId,
            hand: myHand.map(describeCard),
            melded: !!viewer.melded,
            total: viewer.total,
            left: !!viewer.left,
            isTurn: myTurn
        } : null,
        players: state.players.map(seat),
        availableActions: actions,
        fx
    };
}

module.exports = {
    keepSeatOnLeave: true, // ที่นั่งคนออกยังอยู่ — engine เล่นแทนตาของเขา (3+ คน)
    finishedReturnMs: 20000,
    id: MODE,
    label: 'ดัมมี่',
    description: 'ไพ่ดัมมี่ 2–4 คน เกิด ฝาก น็อก สเปโต หัว — 3 มือ รวมแต้ม · ใส่บอทได้',
    minPlayers: MIN_PLAYERS,
    maxPlayers: MAX_PLAYERS,
    MODE,
    TOTAL_HANDS,
    HAND_SIZE,
    KNOCK_BONUS,
    DARK_KNOCK_BONUS,
    HEAD_BONUS,
    FOOL_PENALTY,
    TURN_MS,
    HAND_END_MS,
    SPETO: Array.from(SPETO),
    CARD_BACK,
    parseCard,
    isCardId,
    isSpeto,
    cardPoints,
    describeCard,
    buildDeck,
    shuffle,
    sortHand,
    meldKind,
    isValidMeld,
    canLayOffOn,
    layOffTargets,
    triplesWith,
    isBotId,
    createPlayerState,
    createInitialState,
    resetRoomGame,
    createGame,
    drawStock,
    takeDiscard,
    meld,
    layOff,
    discard,
    takeableIndexes,
    autoPlayTurn,
    playBotTurn,
    handlePlayerLeft,
    endHand,
    nextHand,
    finishGame,
    isRanked,
    resultIdOf,
    debugAction,
    buildAdminReveal,
    buildClientState,
    computeStandings
};

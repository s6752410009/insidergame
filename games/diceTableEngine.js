/**
 * โต๊ะเต๋า: ไฮโล (hilo) + น้ำเต้าปูปลา (fishprawncrab) — engine เดียว 2 แบบ · 1–10 คน แทงกับเจ้ามือ (บ้าน)
 *
 * ชิปในโต๊ะเท่านั้น (ไม่ผูกกระเป๋า ไม่มีมูลค่าจริง): ทุกคนเริ่ม 1,000 · ชิปหมดขอใหม่ 1,000 ได้ 2 ครั้ง
 * 10 รอบ แล้วเรียงอันดับตามกำไรสุทธิ (ชิป − ทุนรวมชิปที่ขอใหม่) — ขอชิปใหม่ไม่ช่วยให้ชนะ
 *
 * รอบหนึ่ง: bet (ลงชิปหลายช่อง ชิป 10/50/100/500 · สูงสุด 500 ต่อช่อง · กด ✔ ครบ = ทอยเลย)
 *   → roll (เขย่า · ผลเต๋าเก็บที่เซิร์ฟเวอร์ client ยังไม่เห็น) → payout (เปิดผล จ่ายชิป) → รอบต่อไป / finished
 * นาฬิกาอยู่ใน runtime — engine แค่ตั้ง phaseEndsAt ให้ client นับถอยหลัง
 *
 * ไฮโล (เต๋า 3 ลูก):
 *   ต่ำ 4–10 ไม่ใช่ตอง 1:1 · สูง 12–17 ไม่ใช่ตอง 1:1 · ไฮ (11) 5:1
 *   เต็ง 1–6 1:1 ต่อลูกที่ออก · โต๊ด (15 คู่) ออกทั้งสองหน้า 5:1 · ตองใดก็ได้ 24:1
 * น้ำเต้าปูปลา (หน้าเต๋า 1..6 = น้ำเต้า ปู ปลา ไก่ กุ้ง เสือ): 1:1 ต่อลูกที่ออก
 * ชนะ = ได้ทุนคืน + ทุน × อัตรา · แพ้ = เสียทุน
 *
 * ทุกคำสั่งของผู้เล่นต้องแนบ step ปัจจุบัน (เปลี่ยนเมื่อเปลี่ยนช่วง) — คำสั่งจากหน้าจอเก่าถูกปฏิเสธ
 * /m (debugAction) ตีตรา debugUsed = ไม่นับสถิติ · ไม่ประกาศในห้อง · เต๋าบังคับไม่หลุดไปใน client state
 */

const crypto = require('crypto');
const { avatarImageField } = require('../public/js/playerAvatar');

const VARIANTS = ['hilo', 'fishprawncrab'];
const START_CHIPS = 1000;
const REBUY_CHIPS = 1000;
const MAX_REBUYS = 2;
const CHIP_VALUES = [10, 50, 100, 500];
const MIN_CHIP = CHIP_VALUES[0];
const SPOT_MAX = 500;
const TOTAL_ROUNDS = 10;
const MIN_PLAYERS = 1;
const MAX_PLAYERS = 10;
const MAX_ROLLS = 60;
const DEBUG_CHIPS_MAX = 1000000;

const BET_MS = Number(process.env.DICE_BET_MS) || 20000;
const ROLL_MS = Number(process.env.DICE_ROLL_MS) || 2500;
// ฉากเปิดฝา + ป้ายตอง + ริบบิ้นปังมาก ยาวราว 4.3 วิ — ช่วงจ่ายต้องยาวกว่านั้น (ไม่ตัดฉากกลางทาง)
const PAYOUT_MS = Number(process.env.DICE_PAYOUT_MS) || 5200;

const FISH_SYMBOLS = ['gourd', 'crab', 'fish', 'chicken', 'prawn', 'tiger'];
const FISH_LABELS = { gourd: 'น้ำเต้า', crab: 'ปู', fish: 'ปลา', chicken: 'ไก่', prawn: 'กุ้ง', tiger: 'เสือ' };

function buildHiloSpots() {
    const spots = [
        { id: 'low', kind: 'low', pays: 1, label: 'ต่ำ' },
        { id: 'high', kind: 'high', pays: 1, label: 'สูง' },
        { id: 'eleven', kind: 'eleven', pays: 5, label: 'ไฮ' }
    ];
    for (let f = 1; f <= 6; f += 1) spots.push({ id: 'single' + f, kind: 'single', faces: [f], pays: 1, label: 'เต็ง ' + f });
    for (let a = 1; a <= 6; a += 1) {
        for (let b = a + 1; b <= 6; b += 1) spots.push({ id: `pair${a}${b}`, kind: 'pair', faces: [a, b], pays: 5, label: `โต๊ด ${a}-${b}` });
    }
    spots.push({ id: 'anyTriple', kind: 'anyTriple', pays: 24, label: 'ตอง' });
    return spots;
}

const SPOTS = Object.freeze({
    hilo: Object.freeze(buildHiloSpots().map(Object.freeze)),
    fishprawncrab: Object.freeze(FISH_SYMBOLS.map((id, i) => Object.freeze({ id, kind: 'symbol', faces: [i + 1], pays: 1, label: FISH_LABELS[id] })))
});

function spotOf(variant, spotId) {
    if (typeof spotId !== 'string') return null;
    return (SPOTS[variant] || []).find(s => s.id === spotId) || null;
}

function countFace(dice, face) {
    return dice.filter(d => d === face).length;
}

function isTriple(dice) {
    return dice.length === 3 && dice[0] === dice[1] && dice[1] === dice[2];
}

/** อัตรากำไรของช่องนี้กับเต๋าชุดนี้ (0 = แพ้) — ชนะได้ทุนคืน + ทุน × อัตรา */
function spotMultiplier(spot, dice) {
    const total = dice.reduce((a, b) => a + b, 0);
    const triple = isTriple(dice);
    switch (spot.kind) {
        case 'low': return !triple && total >= 4 && total <= 10 ? spot.pays : 0;
        case 'high': return !triple && total >= 12 && total <= 17 ? spot.pays : 0;
        case 'eleven': return total === 11 ? spot.pays : 0;
        case 'single':
        case 'symbol': return countFace(dice, spot.faces[0]) * spot.pays;
        case 'pair': return spot.faces.every(f => dice.includes(f)) ? spot.pays : 0;
        case 'anyTriple': return triple ? spot.pays : 0;
        default: return 0;
    }
}

function defaultRng(min, max) {
    return crypto.randomInt(min, max);
}

function rollDice(rng = defaultRng) {
    return [0, 1, 2].map(() => {
        const v = Number(rng(1, 7));
        if (!Number.isInteger(v) || v < 1 || v > 6) throw new Error('สุ่มเต๋าผิดพลาด');
        return v;
    });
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
        chips: START_CHIPS,
        buyIn: START_CHIPS,
        rebuys: 0,
        bets: {},
        ready: false,
        lastDelta: 0,
        roundsPlayed: 0,
        left: false
    };
}

function resolveVariant(room, opts) {
    const v = (opts && opts.variant) || room?.settings?.gameMode || room?.gameState?.variant;
    if (!VARIANTS.includes(v)) throw new Error('ไม่รู้จักโหมดโต๊ะเต๋า: ' + v);
    return v;
}

/** state ห้องรอ (roomManager เรียกตอนสร้าง/รีเซ็ตห้อง) — ยังไม่มีรอบ ยังไม่มีชิป */
function createInitialState(variant) {
    const v = VARIANTS.includes(variant) ? variant : 'hilo';
    return {
        mode: v,
        variant: v,
        status: 'waiting',
        phase: 'lobby',
        round: 0,
        totalRounds: TOTAL_ROUNDS,
        step: 0,
        phaseEndsAt: null,
        dice: null,
        debugNextRoll: null,
        debugUsed: false,
        lastResult: null,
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

/** กลับห้องรอ: ที่นั่งตามคนในห้องตอนนี้ */
function resetRoomGame(room) {
    const state = createInitialState(room?.settings?.gameMode || room?.gameState?.variant);
    state.players = (room?.players || []).filter(p => p && p.playerId).map(createPlayerState);
    state.rolls = carryRolls(room, state.variant);
    state.rollSeq = lastSeq(state.rolls);
    return state;
}

/** ผลที่เปิดแล้ว (สูงสุด 60) ข้ามรอบ rematch ในห้องเดิม เฉพาะโหมดเดียวกัน */
function carryRolls(room, variant) {
    const prev = room?.gameState;
    if (!prev || prev.variant !== variant || !Array.isArray(prev.rolls)) return [];
    return prev.rolls.slice(-MAX_ROLLS).map(r => ({ seq: r.seq, round: r.round, dice: r.dice.slice(), total: r.total, triple: !!r.triple }));
}

function lastSeq(rolls) {
    return rolls.reduce((m, r) => Math.max(m, Number(r.seq) || 0), 0);
}

/** เปิดโต๊ะ: room.gameState ใหม่ เริ่มรอบ 1 ช่วงลงชิป */
function createGame(room, opts = {}) {
    const variant = resolveVariant(room, opts);
    const players = (room.players || []).filter(p => p && p.playerId);
    if (players.length < MIN_PLAYERS || players.length > MAX_PLAYERS) throw new Error(`โต๊ะเต๋าเล่นได้ ${MIN_PLAYERS}–${MAX_PLAYERS} คน`);
    const rolls = carryRolls(room, variant);
    room.gameState = {
        mode: variant,
        variant,
        status: 'playing',
        phase: 'bet',
        round: 1,
        totalRounds: TOTAL_ROUNDS,
        step: 1,
        phaseEndsAt: Date.now() + BET_MS,
        dice: null,
        debugNextRoll: null,
        debugUsed: false,
        lastResult: null,
        standings: null,
        winner: null,
        finishReason: null,
        startedAt: new Date().toISOString(),
        endedAt: null,
        statsRecordedAt: null,
        history: [],
        rolls,
        rollSeq: lastSeq(rolls),
        fxSeq: 0,
        fx: [],
        players: players.map(createPlayerState)
    };
    return room.gameState;
}

function getPlayer(room, playerId) {
    return ((room.gameState && room.gameState.players) || []).find(p => p.playerId === playerId) || null;
}

function betTotal(player) {
    return Object.values(player.bets || {}).reduce((a, b) => a + (Number(b) || 0), 0);
}

function pushFx(room, event) {
    const state = room.gameState;
    state.fxSeq = (Number(state.fxSeq) || 0) + 1;
    state.fx = [...(state.fx || []), { seq: state.fxSeq, ...event }].slice(-16);
}

function pushHistory(room, icon, text, kind = null) {
    room.gameState.history = [{ icon, text, kind, at: new Date().toISOString() }, ...(room.gameState.history || [])].slice(0, 40);
}

function setPhase(room, phase, durationMs) {
    const state = room.gameState;
    state.phase = phase;
    state.phaseEndsAt = durationMs ? Date.now() + durationMs : null;
    state.step = (Number(state.step) || 0) + 1;
}

function assertPlaying(room) {
    const state = room && room.gameState;
    if (!state || !VARIANTS.includes(state.variant)) throw new Error('ยังไม่ได้เปิดโต๊ะเต๋า');
    if (state.status !== 'playing' || state.phase === 'finished') throw new Error('เกมจบแล้ว');
    return state;
}

function assertStep(state, step) {
    if (step === undefined || step === null || step === '' || Number(step) !== Number(state.step)) {
        throw new Error('จังหวะเปลี่ยนไปแล้ว — ดูหน้าจออีกครั้ง');
    }
}

/** ผู้เล่นที่สั่งได้ในช่วงลงชิป (ตรวจ step ก่อนช่วง เพื่อให้คำสั่งค้างจากหน้าจอเก่าได้ข้อความ "จังหวะเปลี่ยน") */
function assertBettor(room, playerId, step) {
    const state = assertPlaying(room);
    assertStep(state, step);
    if (state.phase !== 'bet') throw new Error('ยังไม่ถึงช่วงลงชิป');
    const player = getPlayer(room, playerId);
    if (!player || player.left) throw new Error('คุณไม่ได้อยู่ในโต๊ะนี้');
    return { state, player };
}

// ---------- คำสั่งผู้เล่น ----------

function placeBet(room, playerId, { spot, amount, step } = {}) {
    const { state, player } = assertBettor(room, playerId, step);
    const def = spotOf(state.variant, spot);
    if (!def) throw new Error('ไม่มีช่องนี้บนโต๊ะ');
    const value = typeof amount === 'number' ? amount : (typeof amount === 'string' && /^\d+$/.test(amount) ? Number(amount) : NaN);
    if (!CHIP_VALUES.includes(value)) throw new Error('ชิปต้องเป็น ' + CHIP_VALUES.join('/'));
    const current = Number(player.bets[def.id]) || 0;
    if (current + value > SPOT_MAX) throw new Error(`ช่องละสูงสุด ${SPOT_MAX}`);
    if (player.chips < value) throw new Error('ชิปไม่พอ');
    player.chips -= value;
    player.bets[def.id] = current + value;
    player.ready = false;
    return state;
}

function clearBets(room, playerId, step) {
    const { state, player } = assertBettor(room, playerId, step);
    player.chips += betTotal(player);
    player.bets = {};
    player.ready = false;
    return state;
}

function setReady(room, playerId, step) {
    const { state, player } = assertBettor(room, playerId, step);
    player.ready = true;
    return state;
}

/** ทุกที่นั่งที่ยังอยู่กด ✔ แล้ว — runtime ใช้ตัดช่วงลงชิปให้จบก่อนเวลา */
function allReady(room) {
    const state = room.gameState;
    if (!state || state.phase !== 'bet') return false;
    const active = state.players.filter(p => !p.left);
    return active.length > 0 && active.every(p => p.ready);
}

function canRebuy(player) {
    return !!player && !player.left && player.rebuys < MAX_REBUYS && player.chips < MIN_CHIP && betTotal(player) === 0;
}

/** ขอชิปใหม่ · step ไม่บังคับใน engine (บอทเรียกตรง) — ส่ง step มา (รวม null) ต้องตรง step ปัจจุบัน
 *  socket dice_rebuy ส่ง step เสมอ คำสั่งจากหน้าจอเก่าจึงถูกปฏิเสธ */
function rebuy(room, playerId, step) {
    const state = assertPlaying(room);
    if (step !== undefined) assertStep(state, step);
    const player = getPlayer(room, playerId);
    if (!player || player.left) throw new Error('คุณไม่ได้อยู่ในโต๊ะนี้');
    if (player.rebuys >= MAX_REBUYS) throw new Error(`ขอชิปใหม่ได้ ${MAX_REBUYS} ครั้งต่อเกม`);
    if (player.chips >= MIN_CHIP) throw new Error('ยังมีชิปพอเล่น');
    if (betTotal(player) > 0) throw new Error('มีชิปค้างบนโต๊ะ — ล้างก่อน');
    player.chips += REBUY_CHIPS;
    player.buyIn += REBUY_CHIPS;
    player.rebuys += 1;
    pushHistory(room, '🪙', `${player.name} ขอชิปใหม่ ${REBUY_CHIPS}`);
    return state;
}

// ---------- ช่วงของรอบ ----------

/** ปิดรับชิปแล้วทอย — ใช้เต๋าบังคับจาก /m ถ้ามี (ใช้ครั้งเดียว) */
function roll(room, rng = defaultRng) {
    const state = assertPlaying(room);
    if (state.phase !== 'bet') throw new Error('ทอยไปแล้ว');
    const forced = Array.isArray(state.debugNextRoll) && state.debugNextRoll.length === 3 ? state.debugNextRoll.slice() : null;
    state.dice = forced || rollDice(rng);
    state.debugNextRoll = null;
    state.players.forEach(p => { p.ready = false; });
    setPhase(room, 'roll', ROLL_MS);
    pushFx(room, { kind: 'roll', round: state.round });
    return state;
}

function settle(room) {
    const state = assertPlaying(room);
    if (state.phase !== 'roll' || !Array.isArray(state.dice)) throw new Error('ยังไม่ถึงช่วงจ่าย');
    const dice = state.dice.slice();
    const spots = SPOTS[state.variant];
    const winningSpots = spots.filter(s => spotMultiplier(s, dice) > 0).map(s => s.id);
    const rows = [];
    state.players.forEach(p => {
        const entries = Object.entries(p.bets || {}).filter(([, amt]) => Number(amt) > 0);
        if (!entries.length) { p.lastDelta = 0; return; }
        let staked = 0;
        let returned = 0;
        const bets = entries.map(([spotId, amt]) => {
            const def = spotOf(state.variant, spotId);
            const stake = Number(amt);
            const mult = def ? spotMultiplier(def, dice) : 0;
            const payout = mult > 0 ? stake + stake * mult : 0;
            staked += stake;
            returned += payout;
            return { spot: spotId, amount: stake, mult, payout, win: mult > 0 };
        });
        p.chips += returned;
        p.bets = {};
        p.lastDelta = returned - staked;
        p.roundsPlayed += 1;
        rows.push({ playerId: p.playerId, name: p.name, staked, returned, delta: returned - staked, bigWin: returned - staked >= staked * 5, bets });
    });
    const total = dice.reduce((a, b) => a + b, 0);
    const triple = isTriple(dice);
    const banner = state.variant === 'hilo'
        ? (triple ? 'triple' : total === 11 ? 'eleven' : null)
        : (triple ? 'symbolTriple' : null);
    state.lastResult = { round: state.round, dice, total, triple, banner, winningSpots, rows };
    // ทางเต๋า (ผลที่เปิดแล้วเท่านั้น) ให้กระดานโชว์ผลย้อนหลัง
    state.rollSeq = (Number(state.rollSeq) || lastSeq(state.rolls || [])) + 1;
    state.rolls = [...(state.rolls || []), { seq: state.rollSeq, round: state.round, dice, total, triple }].slice(-MAX_ROLLS);
    setPhase(room, 'payout', PAYOUT_MS);
    pushFx(room, { kind: 'payout', round: state.round, banner });
    return state;
}

/** อันดับตามกำไรสุทธิ (ชิป − ทุนทั้งหมดรวมชิปที่ขอใหม่) · เสมอ = ชิปมากกว่า → ลำดับที่นั่ง · คนออกไปท้าย */
function computeStandings(room) {
    return room.gameState.players
        .map((p, seat) => ({
            seat,
            playerId: p.playerId,
            name: p.name,
            chips: p.chips,
            buyIn: p.buyIn,
            net: p.chips - p.buyIn,
            rebuys: p.rebuys,
            isBot: isBotId(p.playerId),
            left: !!p.left
        }))
        .sort((a, b) => (a.left - b.left) || (b.net - a.net) || (b.chips - a.chips) || (a.seat - b.seat))
        .map((row, i) => ({ ...row, rank: i + 1 }));
}

/** จบเกม: ชิปที่ยังไม่ได้วัดผล (ช่วงลง/เขย่า) คืนเจ้าของ */
function finishGame(room, reason) {
    const state = room.gameState;
    if (state.phase === 'bet' || state.phase === 'roll') {
        state.players.forEach(p => { p.chips += betTotal(p); p.bets = {}; });
    }
    state.players.forEach(p => { p.ready = false; });
    state.debugNextRoll = null;
    state.status = 'finished';
    state.finishReason = reason || 'ครบ 10 รอบ';
    state.endedAt = new Date().toISOString();
    state.standings = computeStandings(room);
    const top = state.standings.find(r => !r.left) || state.standings[0] || null;
    state.winner = top ? { playerId: top.playerId, name: top.name, chips: top.chips } : null;
    setPhase(room, 'finished', 0);
    pushHistory(room, '🏁', state.finishReason, 'finished');
    pushFx(room, { kind: 'finished' });
    return state;
}

function nextRound(room) {
    const state = assertPlaying(room);
    if (state.phase !== 'payout') throw new Error('ยังไม่จบรอบนี้');
    if (state.round >= state.totalRounds) return finishGame(room, `ครบ ${state.totalRounds} รอบ`);
    state.round += 1;
    state.dice = null;
    state.players.forEach(p => { p.bets = {}; p.ready = false; });
    setPhase(room, 'bet', BET_MS);
    return state;
}

function handlePlayerLeft(room, playerId) {
    const state = room.gameState;
    if (!state || state.status !== 'playing') return state;
    const player = getPlayer(room, playerId);
    if (!player || player.left) return state;
    player.left = true;
    player.ready = false;
    // ช่วงลงชิป: คืนชิปบนโต๊ะ · ช่วงเขย่า: ชิปวัดผลตามเต๋าตามปกติ (ผลออกแล้ว)
    if (state.phase === 'bet') {
        player.chips += betTotal(player);
        player.bets = {};
    }
    pushHistory(room, '🚪', `${player.name} ออกจากโต๊ะ`);
    const remaining = state.players.filter(p => !p.left);
    if (!remaining.length) return finishGame(room, 'ทุกคนออกจากโต๊ะ');
    if (!remaining.some(p => !isBotId(p.playerId))) return finishGame(room, 'คนจริงออกหมดแล้ว — จบเกม');
    return state;
}

// ---------- บอท ----------

/** บอทที่ยังไม่พร้อม: ชิปหมดขอใหม่ (ถ้าได้) แล้วลง 1–3 ช่องสุ่ม ด้วยชิปที่ถูกกติกา แล้วกดพร้อม */
function playBotBets(room, rng = defaultRng) {
    const state = room.gameState;
    if (!state || state.status !== 'playing' || state.phase !== 'bet') return state;
    const pick = n => Number(rng(0, n));
    state.players.filter(p => isBotId(p.playerId) && !p.left && !p.ready).forEach(bot => {
        if (canRebuy(bot)) rebuy(room, bot.playerId);
        const spots = SPOTS[state.variant].slice();
        const want = 1 + pick(3);
        for (let i = 0; i < want && spots.length; i += 1) {
            const spot = spots.splice(pick(spots.length), 1)[0];
            const headroom = Math.min(bot.chips, SPOT_MAX - (Number(bot.bets[spot.id]) || 0));
            const chips = CHIP_VALUES.filter(c => c <= headroom && c <= 100);
            if (!chips.length) break;
            placeBet(room, bot.playerId, { spot: spot.id, amount: chips[pick(chips.length)], step: state.step });
        }
        bot.ready = true;
    });
    return state;
}

// ---------- นับสถิติ ----------

function isRanked(state) {
    if (!state || state.debugUsed) return false;
    return !(state.players || []).some(p => isBotId(p.playerId));
}

// ---------- /m เมนูทดสอบ (สิทธิ์ตรวจใน app.js) ----------

function debugTarget(room, actorId, target) {
    const id = target === undefined || target === null || target === '' ? actorId : target;
    const player = getPlayer(room, id);
    if (!player) throw new Error('ไม่พบผู้เล่นนี้ในโต๊ะ');
    if (player.left) throw new Error('ผู้เล่นนี้ออกจากโต๊ะแล้ว');
    return player;
}

/** คืนข้อความสั้นไว้ลงบันทึกแอดมิน · ทุกคำสั่งตีตรา debugUsed · ไม่ประกาศในห้อง */
function debugAction(room, actorId, action, args = {}) {
    const state = assertPlaying(room);
    args = args || {};
    switch (action) {
        case 'nextRoll': {
            const dice = Array.isArray(args.dice) ? args.dice.map(Number) : [];
            if (dice.length !== 3 || !dice.every(v => Number.isInteger(v) && v >= 1 && v <= 6)) throw new Error('หน้าเต๋า 1–6 สามลูก');
            state.debugNextRoll = dice;
            state.debugUsed = true;
            return `เต๋าถัดไป = ${dice.join('-')}`;
        }
        case 'addChips':
        case 'setChips': {
            const player = debugTarget(room, actorId, args.target);
            const value = Number(args.amount);
            const min = action === 'setChips' ? 0 : 1;
            if (!Number.isInteger(value) || value < min || value > DEBUG_CHIPS_MAX) throw new Error(`ใส่จำนวนเต็ม ${min}–${DEBUG_CHIPS_MAX}`);
            const next = action === 'setChips' ? value : player.chips + value;
            if (next > DEBUG_CHIPS_MAX) throw new Error(`ชิปรวมเกิน ${DEBUG_CHIPS_MAX}`);
            player.chips = next;
            state.debugUsed = true;
            return `${action === 'setChips' ? 'ตั้งชิป' : 'เพิ่มชิป'} ${player.name} = ${next}`;
        }
        case 'finish':
            state.debugUsed = true;
            finishGame(room, 'แอดมินจบเกม');
            return 'จบเกม';
        case 'botBets': {
            if (state.phase !== 'bet') throw new Error('บอทลงชิปได้เฉพาะช่วงลงชิป');
            const bots = state.players.filter(p => isBotId(p.playerId) && !p.left && !p.ready);
            if (!bots.length) throw new Error('ไม่มีบอทที่ยังไม่ลงชิป');
            playBotBets(room);
            state.debugUsed = true;
            return `ให้บอทลงชิป ${bots.length} ตัว`;
        }
        case 'skipTimer':
            state.debugUsed = true;
            state.phaseEndsAt = Date.now();
            return `ข้ามเวลา (${state.phase})`;
        default:
            throw new Error('ไม่รู้จักคำสั่งทดสอบ: ' + action);
    }
}

/** /m ของแอดมินเว็บ: เต๋าถัดไป + ชิปบนโต๊ะทุกคน (ส่งเฉพาะ socket ที่ขอ) */
function buildAdminReveal(room) {
    const state = room && room.gameState;
    if (!state || !VARIANTS.includes(state.variant)) return null;
    return {
        variant: state.variant,
        status: state.status,
        phase: state.phase,
        round: state.round,
        step: state.step,
        dice: Array.isArray(state.dice) ? state.dice.slice() : null,
        debugNextRoll: Array.isArray(state.debugNextRoll) ? state.debugNextRoll.slice() : null,
        debugUsed: !!state.debugUsed,
        ranked: isRanked(state),
        players: state.players.map(p => ({
            playerId: p.playerId, name: p.name, chips: p.chips, buyIn: p.buyIn, rebuys: p.rebuys,
            bets: { ...p.bets }, ready: !!p.ready, left: !!p.left, isBot: isBotId(p.playerId)
        }))
    };
}

// ---------- ส่งให้ client ----------

function buildClientState(room, viewerId) {
    const state = room.gameState;
    if (!state || !VARIANTS.includes(state.variant)) return null;
    const viewer = getPlayer(room, viewerId);
    const finished = state.phase === 'finished';
    // ระหว่างเขย่า ผลเต๋ายังเป็นความลับ — เปิดตอนจ่าย
    const showDice = (state.phase === 'payout' || finished) && Array.isArray(state.dice);
    const dice = showDice ? state.dice.slice() : null;
    const betting = state.phase === 'bet';
    const seat = p => ({
        playerId: p.playerId,
        name: p.name,
        color: p.color,
        avatar: p.avatar,
        avatarFrame: p.avatarFrame,
        ...avatarImageField(p),
        chips: p.chips,
        bets: { ...p.bets },
        betTotal: betTotal(p),
        ready: !!p.ready,
        lastDelta: p.lastDelta,
        rebuys: p.rebuys,
        left: !!p.left,
        isBot: isBotId(p.playerId),
        isSelf: p.playerId === viewerId
    });
    const actions = {
        canBet: !!viewer && !viewer.left && betting && viewer.chips >= MIN_CHIP,
        canClear: !!viewer && !viewer.left && betting && betTotal(viewer) > 0,
        canReady: !!viewer && !viewer.left && betting && !viewer.ready,
        canRebuy: state.status === 'playing' && !finished && canRebuy(viewer),
        rebuysLeft: viewer ? Math.max(0, MAX_REBUYS - viewer.rebuys) : 0
    };
    return {
        mode: state.variant,
        variant: state.variant,
        status: state.status,
        phase: state.phase,
        step: Number(state.step) || 0,
        round: state.round,
        totalRounds: state.totalRounds,
        phaseEndsAt: state.phaseEndsAt,
        isHost: room.admin === viewerId,
        hasBots: state.players.some(p => isBotId(p.playerId)),
        spots: SPOTS[state.variant].map(s => ({ ...s, faces: s.faces ? s.faces.slice() : undefined })),
        symbols: state.variant === 'fishprawncrab' ? FISH_SYMBOLS.slice() : null,
        limits: { chipValues: CHIP_VALUES.slice(), spotMax: SPOT_MAX, startChips: START_CHIPS, rebuyChips: REBUY_CHIPS, maxRebuys: MAX_REBUYS },
        timers: { bet: BET_MS, roll: ROLL_MS, payout: PAYOUT_MS },
        dice,
        faces: dice && state.variant === 'fishprawncrab' ? dice.map(d => FISH_SYMBOLS[d - 1]) : null,
        total: dice ? dice.reduce((a, b) => a + b, 0) : null,
        lastResult: state.phase === 'payout' || finished ? state.lastResult : null,
        rolls: (state.rolls || []).map(r => ({ seq: r.seq, round: r.round, dice: r.dice.slice(), total: r.total, triple: !!r.triple })),
        standings: finished ? state.standings : null,
        winner: finished ? state.winner : null,
        finishReason: finished ? state.finishReason : null,
        returnLobbyEndsAt: finished ? (state.returnLobbyEndsAt || null) : null,
        history: state.history || [],
        self: viewer ? {
            playerId: viewer.playerId,
            chips: viewer.chips,
            buyIn: viewer.buyIn,
            bets: { ...viewer.bets },
            betTotal: betTotal(viewer),
            ready: !!viewer.ready,
            lastDelta: viewer.lastDelta,
            rebuys: viewer.rebuys,
            left: !!viewer.left
        } : null,
        players: state.players.map(seat),
        availableActions: actions,
        fx: state.fx || []
    };
}

const VARIANT_META = {
    hilo: { label: 'ไฮโล', description: 'เขย่าเต๋า 3 ลูก แทงต่ำ สูง ไฮ 11 เต็ง โต๊ด ตอง — 10 รอบ ชิปในโต๊ะ ไม่มีมูลค่าจริง · 1–10 คน ใส่บอทได้' },
    fishprawncrab: { label: 'น้ำเต้าปูปลา', description: 'แทงน้ำเต้า ปู ปลา ไก่ กุ้ง เสือ ออกกี่ลูกได้เท่านั้นเท่า — 10 รอบ ชิปในโต๊ะ ไม่มีมูลค่าจริง · 1–10 คน ใส่บอทได้' }
};

module.exports = {
    keepSeatOnLeave: true, // roomManager เก็บที่นั่งไว้ให้ handlePlayerLeft คืนชิปบนโต๊ะ
    finishedReturnMs: 20000, // ดูโพเดียม 20 วิ ก่อนกลับห้องรอ (หัวห้องกดเล่นอีก/กลับห้องเองได้)
    id: 'diceTable',
    label: 'โต๊ะเต๋า',
    minPlayers: MIN_PLAYERS,
    maxPlayers: MAX_PLAYERS,
    VARIANTS,
    SPOTS,
    FISH_SYMBOLS,
    FISH_LABELS,
    START_CHIPS,
    REBUY_CHIPS,
    MAX_REBUYS,
    CHIP_VALUES,
    MIN_CHIP,
    SPOT_MAX,
    TOTAL_ROUNDS,
    BET_MS,
    ROLL_MS,
    PAYOUT_MS,
    spotOf,
    spotMultiplier,
    isTriple,
    rollDice,
    isBotId,
    createPlayerState,
    createInitialState,
    resetRoomGame,
    createGame,
    placeBet,
    clearBets,
    setReady,
    allReady,
    canRebuy,
    rebuy,
    roll,
    settle,
    nextRound,
    finishGame,
    handlePlayerLeft,
    playBotBets,
    isRanked,
    debugAction,
    buildAdminReveal,
    buildClientState,
    computeStandings
};

/** engine ต่อโหมด (engineRegistry): id/label ของโหมด + state ห้องรอของแบบนั้น — ฟังก์ชันอื่นใช้ร่วมกัน */
module.exports.forVariant = function forVariant(variant) {
    if (!VARIANTS.includes(variant)) throw new Error('ไม่รู้จักโหมดโต๊ะเต๋า: ' + variant);
    return Object.freeze({
        ...module.exports,
        id: variant,
        label: VARIANT_META[variant].label,
        description: VARIANT_META[variant].description,
        variant,
        createInitialState: () => createInitialState(variant)
    });
};
module.exports.VARIANT_META = VARIANT_META;

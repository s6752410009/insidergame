/**
 * ใครน่าจะ… — เกมวงเพื่อนนั่งเล่นด้วยกัน (เว็บทำแค่ส่วนที่ทำต่อหน้าไม่ได้: โหวตลับ เปิดผลพร้อมกัน สุ่มไพ่)
 *
 * 3 แบบ (หัวห้องสลับได้ระหว่างรอบ):
 *  - mostlikely: ทุกคนโหวตลับว่าใครน่าจะทำตามคำถามที่สุด (โหวตตัวเองไม่ได้) → คนได้มากสุดโดน (เสมอโดนทุกคน)
 *    ไม่มีใครเห็นว่าใครโหวตใคร — แม้จบรอบก็เห็นแค่จำนวน
 *  - never: ทุกคนกด เคย/ไม่เคย พร้อมกัน → เปิดพร้อมกัน คนที่ "เคย" โดน
 *  - cards: ไพ่วงเหล้า เปิดทีละใบตามคิว จอบอกกติกาของไพ่ใบนั้น (คนในวงตัดสินกันเองว่าใครโดน)
 * ไม่มีผู้ชนะ ไม่นับสถิติ/อันดับ · เข้ากลางเกมได้ (เริ่มเล่นรอบถัดไป)
 */
const { avatarImageField } = require('../public/js/playerAvatar');
const contentMemory = require('../managers/contentMemory');
const Q = require('./partyQuestions');

const MODE = 'party';
const MIN_PLAYERS = 3;
const MAX_PLAYERS = 20;
const QUESTION_MS = Number(process.env.PARTY_QUESTION_MS) || 30000;
const KINDS = ['mostlikely', 'never', 'cards'];
const LEVELS = ['normal', 'spicy', 'adult'];
const PENALTY_MODES = ['drink', 'dare'];
const KIND_META = {
    mostlikely: { label: 'ใครน่าจะ…', icon: '🫵' },
    never: { label: 'ไม่เคย', icon: '🙊' },
    cards: { label: 'ไพ่วงเหล้า', icon: '🃏' }
};
const LEVEL_META = { normal: 'ทั่วไป', spicy: 'แซวแรง', adult: '18+' };
const SUITS = ['♠', '♥', '♦', '♣'];
const RANKS = ['A', '2', '3', '4', '5', '6', '7', '8', '9', '10', 'J', 'Q', 'K'];

const clampKind = value => KINDS.includes(value) ? value : 'mostlikely';
const clampLevel = value => LEVELS.includes(value) ? value : 'normal';
const clampPenalty = value => PENALTY_MODES.includes(value) ? value : 'drink';
const now = env => (env && typeof env.now === 'number' ? env.now : Date.now());
const random = env => (env && typeof env.random === 'function' ? env.random() : Math.random());

/** คำถามทุกข้อมี id คงที่ (ใช้จำว่าใครเจอแล้ว) */
function bank(kind, level) {
    const source = kind === 'never' ? Q.NEVER_HAVE_I_EVER : Q.MOST_LIKELY;
    const allowed = LEVELS.slice(0, LEVELS.indexOf(clampLevel(level)) + 1);
    return allowed.flatMap(lv => (source[lv] || []).map((text, index) => ({ id: `${kind}:${lv}:${index}`, text, level: lv })));
}

function createInitialState() {
    return {
        mode: MODE,
        status: 'waiting',
        phase: 'lobby',
        players: [],
        kind: 'mostlikely',
        level: 'normal',
        penalty: 'drink',
        round: 0,
        question: null,
        votes: {},
        result: null,
        card: null,
        deck: [],
        turnId: null,
        phaseEndsAt: null,
        tally: {},
        history: [],
        // ผลรอบที่เปิดแล้ว (ใหม่→เก่า) สำหรับแผ่น 🕘 · มีแต่ข้อมูลที่เปิดบนจอทุกคนแล้ว (ไม่มีว่าใครโหวตใคร)
        rounds: [],
        step: 0,
        fx: [],
        fxSeq: 0
    };
}

function createPlayerState(player) {
    return {
        playerId: player.playerId,
        name: player.playerName || player.name || 'ผู้เล่น',
        color: player.color || '#ef5350',
        avatar: player.avatar || '👤',
        avatarFrame: player.avatarFrame || 'none',
        ...avatarImageField(player),
        // false = เข้ามากลางเกม ได้เล่นรอบถัดไป
        active: false
    };
}

function resetRoomGame(room) {
    return { ...createInitialState(), players: (room.players || []).map(createPlayerState) };
}

const roomEntry = (room, id) => (room.players || []).find(p => p.playerId === id) || null;
const getPlayer = (room, id) => (room.gameState.players || []).find(p => p.playerId === id) || null;
const isOnline = (room, id) => !!(roomEntry(room, id) && roomEntry(room, id).socketId);
const present = room => (room.gameState.players || []).filter(p => p.active && roomEntry(room, p.playerId));
const voters = room => present(room).filter(p => isOnline(room, p.playerId));

function bumpStep(room) { room.gameState.step = (Number(room.gameState.step) || 0) + 1; }
function pushFx(room, event) {
    const state = room.gameState;
    state.fxSeq = (state.fxSeq || 0) + 1;
    state.fx = [...(state.fx || []), { seq: state.fxSeq, ...event }].slice(-8);
}
function pushHistory(room, icon, text) {
    room.gameState.history = [{ icon, text, round: room.gameState.round, at: new Date().toISOString() }, ...(room.gameState.history || [])].slice(0, 40);
}
const ROUND_LOG_LIMIT = 40;
function pushRound(room, entry) {
    room.gameState.rounds = [{ round: room.gameState.round, at: Date.now(), ...entry }, ...(room.gameState.rounds || [])].slice(0, ROUND_LOG_LIMIT);
}
function assertPlaying(room) {
    if (!room?.gameState || room.gameState.mode !== MODE || room.gameState.status !== 'playing') throw new Error('เกมยังไม่เริ่มหรือจบไปแล้ว');
}
function assertStep(room, context) {
    if (context && context.step !== undefined && Number(context.step) !== room.gameState.step) throw new Error('หน้าจอยังไม่อัปเดต ลองอีกครั้ง');
}
function assertSeat(room, playerId) {
    const player = getPlayer(room, playerId);
    if (!player || !roomEntry(room, playerId)) throw new Error('คุณไม่ได้อยู่ในเกมนี้');
    if (!player.active) throw new Error('รอเล่นรอบถัดไป');
    return player;
}

function activatePending(room) {
    room.gameState.players.forEach(p => { if (!p.active && roomEntry(room, p.playerId)) p.active = true; });
}

function newDeck(env) {
    const deck = SUITS.flatMap(suit => RANKS.map(rank => ({ rank, suit })));
    for (let i = deck.length - 1; i > 0; i -= 1) {
        const j = Math.floor(random(env) * (i + 1));
        [deck[i], deck[j]] = [deck[j], deck[i]];
    }
    return deck;
}

function pickQuestion(room, kind) {
    const items = bank(kind, room.gameState.level);
    const ids = present(room).map(p => p.playerId);
    room.partyUsed = room.partyUsed && typeof room.partyUsed === 'object' ? room.partyUsed : {};
    const used = new Set(room.partyUsed[kind] || []);
    let pool = items.filter(item => !used.has(item.id));
    if (!pool.length) { used.clear(); pool = items; }
    const question = contentMemory.pick(`party-${kind}`, pool, ids, { idOf: item => item.id });
    contentMemory.remember(`party-${kind}`, question.id, ids);
    used.add(question.id);
    room.partyUsed[kind] = Array.from(used);
    return { ...question, kind };
}

function nextTurn(room) {
    const list = present(room);
    if (!list.length) return null;
    const at = list.findIndex(p => p.playerId === room.gameState.turnId);
    return list[(at + 1) % list.length].playerId;
}

function startRound(room, env = null) {
    const state = room.gameState;
    activatePending(room);
    if (present(room).length < 2) return finishGame(room, 'ผู้เล่นเหลือไม่พอ');
    state.round += 1;
    state.votes = {};
    state.result = null;
    state.question = null;
    state.card = null;
    if (state.kind === 'cards') {
        if (!state.deck || !state.deck.length) state.deck = newDeck(env);
        const card = state.deck.shift();
        const rule = Q.CARD_RULES[card.rank];
        state.turnId = nextTurn(room);
        state.card = { ...card, title: rule.title, text: rule.text, left: state.deck.length };
        // 10 = ไม่เคย, K = ใครน่าจะ: ขึ้นคำถามให้เลย ไม่ต้องคิดเอง
        if (card.rank === '10') state.question = pickQuestion(room, 'never');
        if (card.rank === 'K') state.question = pickQuestion(room, 'mostlikely');
        state.phase = 'card';
        state.phaseEndsAt = null;
        const turn = getPlayer(room, state.turnId);
        pushHistory(room, '🃏', `${turn ? turn.name : ''} เปิด ${card.rank}${card.suit} · ${rule.title}`);
        pushRound(room, { kind: 'cards', rank: card.rank, suit: card.suit, title: rule.title, turnId: state.turnId, turnName: turn ? turn.name : '', text: state.question ? state.question.text : null });
    } else {
        state.question = pickQuestion(room, state.kind);
        state.phase = 'question';
        state.phaseEndsAt = now(env) + QUESTION_MS;
    }
    bumpStep(room);
    pushFx(room, { kind: 'round', round: state.round });
    return state;
}

function startGame(room, env = null) {
    const state = resetRoomGame(room);
    const kept = room.gameState && room.gameState.mode === MODE ? room.gameState : null;
    state.kind = clampKind(room.settings?.partyKind);
    state.level = clampLevel(room.settings?.partyLevel);
    state.penalty = clampPenalty(room.settings?.partyPenalty);
    state.tally = {};
    state.revealedRounds = 0;
    // กันบันทึกผลซ้ำหลังกู้ snapshot (statsManager เช็ค resultId)
    state.resultId = `party:${room.roomId || 'room'}:${Date.now()}`;
    state.step = kept ? (kept.step || 0) + 1 : 0;
    state.players.forEach(p => { p.active = isOnline(room, p.playerId); });
    room.gameState = state;
    if (present(room).length < MIN_PLAYERS) throw new Error(`ต้องมีผู้เล่นออนไลน์อย่างน้อย ${MIN_PLAYERS} คน`);
    state.status = 'playing';
    return startRound(room, env);
}

function penaltyText(room, env) {
    if (room.gameState.penalty === 'drink') return 'ดื่ม 1 จิบ';
    const dares = Q.PENALTIES.filter(text => !text.startsWith('ดื่ม'));
    return dares[Math.floor(random(env) * dares.length)];
}

function revealRound(room, env = null) {
    const state = room.gameState;
    if (state.phase !== 'question') return state;
    const counts = {};
    let hitIds = [];
    if (state.question.kind === 'mostlikely') {
        Object.values(state.votes).forEach(target => { counts[target] = (counts[target] || 0) + 1; });
        const top = Math.max(0, ...Object.values(counts));
        hitIds = top > 0 ? Object.keys(counts).filter(id => counts[id] === top) : [];
    } else {
        hitIds = Object.keys(state.votes).filter(id => state.votes[id] === 'yes');
    }
    hitIds.forEach(id => { state.tally[id] = (state.tally[id] || 0) + 1; });
    state.revealedRounds = (Number(state.revealedRounds) || 0) + 1;
    state.result = {
        counts,
        hitIds,
        voters: Object.keys(state.votes).length,
        // ไม่เคย: เปิดเผยว่าใครเคย (ตามกติกาเล่นต่อหน้า) · ใครน่าจะ: เห็นแค่จำนวน ไม่เห็นว่าใครโหวตใคร
        yesIds: state.question.kind === 'never' ? hitIds : [],
        penalty: hitIds.length ? penaltyText(room, env) : null
    };
    state.phase = 'reveal';
    state.phaseEndsAt = null;
    const names = hitIds.map(id => getPlayer(room, id)?.name).filter(Boolean);
    pushRound(room, {
        kind: state.question.kind,
        text: state.question.text,
        hits: hitIds.map(id => ({ playerId: id, name: getPlayer(room, id)?.name || 'ผู้เล่น' })),
        counts: Object.entries(counts).map(([id, n]) => ({ playerId: id, name: getPlayer(room, id)?.name || 'ผู้เล่น', n })).sort((a, b) => b.n - a.n),
        voters: state.result.voters,
        penalty: state.result.penalty
    });
    pushHistory(room, state.question.kind === 'never' ? '🙊' : '🫵', names.length ? `${names.join(', ')} โดน — ${state.question.text}` : `ไม่มีใครโดน — ${state.question.text}`);
    pushFx(room, { kind: 'reveal', hitIds });
    bumpStep(room);
    return state;
}

function everyoneVoted(room) {
    const list = voters(room);
    return list.length > 0 && list.every(p => room.gameState.votes[p.playerId] !== undefined);
}

function submitVote(room, playerId, value, context = null, env = null) {
    assertPlaying(room);
    assertStep(room, context);
    const state = room.gameState;
    if (state.phase !== 'question') throw new Error('ตอนนี้ยังไม่ใช่ช่วงโหวต');
    assertSeat(room, playerId);
    if (state.question.kind === 'mostlikely') {
        if (value === playerId) throw new Error('โหวตตัวเองไม่ได้');
        const target = getPlayer(room, value);
        if (!target || !target.active || !roomEntry(room, value)) throw new Error('เลือกคนในวงเท่านั้น');
    } else if (value !== 'yes' && value !== 'no') {
        throw new Error('ตอบ เคย หรือ ไม่เคย');
    }
    // เปลี่ยนใจได้จนกว่าจะเปิดผล (ไม่เพิ่ม step — ปุ่มบนจอคนอื่นไม่ต้องรีเฟรช)
    state.votes[playerId] = value;
    if (everyoneVoted(room)) return revealRound(room, env);
    return state;
}

function nextRound(room, playerId, context = null, env = null) {
    assertPlaying(room);
    assertStep(room, context);
    const state = room.gameState;
    if (state.phase !== 'reveal' && state.phase !== 'card') throw new Error('ยังเปิดผลไม่เสร็จ');
    // เล่นต่อหน้า: ใครในวงกดต่อก็ได้ (หัวห้องเมาหลับเกมไม่ค้าง)
    if (!getPlayer(room, playerId) || !roomEntry(room, playerId)) throw new Error('คุณไม่ได้อยู่ในเกมนี้');
    return startRound(room, env);
}

/** หัวห้องเปลี่ยนแบบเกม/ระดับ/บทลงโทษ — มีผลรอบถัดไป */
function configure(room, playerId, options = {}) {
    assertPlaying(room);
    if (room.admin !== playerId) throw new Error('หัวห้องเท่านั้นที่เปลี่ยนได้');
    const state = room.gameState;
    if (options.kind !== undefined) state.kind = clampKind(options.kind);
    if (options.level !== undefined) state.level = clampLevel(options.level);
    if (options.penalty !== undefined) state.penalty = clampPenalty(options.penalty);
    room.settings = { ...(room.settings || {}), partyKind: state.kind, partyLevel: state.level, partyPenalty: state.penalty };
    bumpStep(room);
    return state;
}

function finishGame(room, reason) {
    const state = room.gameState;
    state.status = 'party_finished';
    state.phase = 'finished';
    state.phaseEndsAt = null;
    state.finishReason = reason || 'จบเกม';
    pushHistory(room, '🏁', state.finishReason);
    pushFx(room, { kind: 'finished' });
    bumpStep(room);
    return state;
}

function endGame(room, playerId) {
    assertPlaying(room);
    if (room.admin !== playerId) throw new Error('มีแค่หัวห้องที่จบเกมได้');
    return finishGame(room, 'หัวห้องจบเกม');
}

function autoResolvePhase(room, env = null) {
    const state = room.gameState;
    if (!state || state.mode !== MODE || state.status !== 'playing') return state;
    if (state.phase === 'question' && state.phaseEndsAt && now(env) >= state.phaseEndsAt) return revealRound(room, env);
    return state;
}

/** มีคนหลุด/กลับมา: ถ้าคนที่ออนไลน์โหวตครบแล้วก็เปิดผลเลย */
function refreshPresence(room, env = null) {
    const state = room.gameState;
    if (!state || state.mode !== MODE || state.status !== 'playing') return false;
    if (state.phase === 'question' && everyoneVoted(room)) { revealRound(room, env); return true; }
    return false;
}

function handlePlayerLeft(room, playerId, env = null) {
    const state = room.gameState;
    if (!state || state.mode !== MODE || state.status !== 'playing') return state;
    delete state.votes[playerId];
    Object.keys(state.votes).forEach(id => { if (state.votes[id] === playerId) delete state.votes[id]; });
    if (present(room).length < 2) return finishGame(room, 'ผู้เล่นเหลือไม่พอ');
    if (state.phase === 'card' && state.turnId === playerId) state.turnId = nextTurn(room);
    if (state.phase === 'question' && everyoneVoted(room)) return revealRound(room, env);
    bumpStep(room);
    return state;
}

/** อันดับตอนจบวง: โดนเลือกมากสุด = อันดับ 1 (เสมอกันอันดับร่วม) + ฉายาสั้น ๆ ของหน้าโพเดียม */
function buildStandings(room) {
    const state = room.gameState || {};
    const rows = (state.players || []).map(p => ({
        playerId: p.playerId,
        name: p.name,
        color: p.color,
        avatar: p.avatar,
        avatarFrame: p.avatarFrame,
        ...avatarImageField(p),
        hits: (state.tally || {})[p.playerId] || 0
    })).sort((a, b) => b.hits - a.hits || String(a.name).localeCompare(String(b.name), 'th'));
    let rank = 0;
    let prev = null;
    rows.forEach((row, index) => {
        if (row.hits !== prev) { rank = index + 1; prev = row.hits; }
        row.rank = rank;
    });
    const top = rows.length ? rows[0].hits : 0;
    const low = rows.length ? rows[rows.length - 1].hits : 0;
    rows.forEach(row => {
        row.title = top > 0 && row.hits === top ? '👑 ตัวตึงของวง'
            : (rows.length > 2 && row.hits === low && low < top ? '😇 ใสซื่อสุด' : '');
    });
    return rows;
}

/** ผลสำหรับบันทึกประวัติ (ไม่นับอันดับ) — วงที่ยังไม่เปิดผลสักข้อไม่ต้องบันทึก */
function buildResult(room) {
    const state = room.gameState || {};
    return {
        mode: MODE,
        resultId: state.resultId || null,
        rounds: Number(state.revealedRounds) || 0,
        standings: buildStandings(room).map(row => ({ playerId: row.playerId, name: row.name, hits: row.hits, rank: row.rank, title: row.title }))
    };
}

function playerView(room, p, viewerId) {
    return {
        playerId: p.playerId,
        name: p.name,
        color: p.color,
        avatar: p.avatar,
        avatarFrame: p.avatarFrame,
        ...avatarImageField(p),
        active: !!p.active,
        online: isOnline(room, p.playerId),
        present: !!roomEntry(room, p.playerId),
        isSelf: p.playerId === viewerId,
        isHost: p.playerId === room.admin,
        voted: room.gameState.phase === 'question' && room.gameState.votes[p.playerId] !== undefined,
        hits: room.gameState.tally[p.playerId] || 0
    };
}

function buildClientState(room, viewerId) {
    const state = room.gameState && room.gameState.mode === MODE ? room.gameState : createInitialState();
    const self = getPlayer(room, viewerId);
    const players = (state.players || []).filter(p => roomEntry(room, p.playerId)).map(p => playerView(room, p, viewerId));
    return {
        mode: MODE,
        roomId: room.roomId,
        status: state.status,
        phase: state.phase,
        step: state.step,
        round: state.round,
        kind: state.kind,
        level: state.level,
        penalty: state.penalty,
        question: state.question ? { text: state.question.text, kind: state.question.kind, level: state.question.level } : null,
        // โหวตของคนอื่นไม่ออกจากเซิร์ฟเวอร์ — ส่งแค่ของตัวเอง
        myVote: state.phase === 'question' ? (state.votes[viewerId] ?? null) : null,
        result: state.result,
        card: state.card,
        turnId: state.turnId,
        phaseEndsAt: state.phaseEndsAt,
        isHost: room.admin === viewerId,
        self: self ? { playerId: self.playerId, active: !!self.active } : null,
        players,
        tally: Object.entries(state.tally || {}).map(([playerId, hits]) => ({ playerId, hits, name: getPlayer(room, playerId)?.name || 'ผู้เล่น' })).sort((a, b) => b.hits - a.hits),
        history: (state.history || []).slice(0, 12),
        rounds: state.rounds || [],
        fx: state.fx || [],
        fxSeq: state.fxSeq || 0,
        finishReason: state.finishReason || null,
        revealedRounds: Number(state.revealedRounds) || 0,
        returnLobbyEndsAt: state.returnLobbyEndsAt || null,
        standings: state.phase === 'finished' ? buildStandings(room) : null
    };
}

/** /m ของแอดมินเว็บ: ใครโหวตอะไร (ลับแม้หลังเปิดผล) + คะแนนรอบนี้ + ไพ่ใบถัดไป · ยังไม่เริ่มรอบ = null */
function buildAdminReveal(room) {
    const state = room && room.gameState;
    if (!state || state.mode !== MODE || state.status !== 'playing' || !state.round) return null;
    const nameOf = id => (getPlayer(room, id) || {}).name || id;
    const kind = state.question ? state.question.kind : state.kind;
    const label = value => (kind === 'mostlikely' ? nameOf(value) : (value === 'yes' ? 'เคย' : value === 'no' ? 'ไม่เคย' : String(value)));
    const counts = {};
    Object.values(state.votes || {}).forEach(value => { counts[value] = (counts[value] || 0) + 1; });
    const waiting = state.phase === 'question' ? voters(room).filter(p => state.votes[p.playerId] === undefined) : [];
    return {
        status: state.status,
        phase: state.phase,
        round: state.round,
        kind: state.kind,
        question: state.question ? { kind: state.question.kind, text: state.question.text } : null,
        card: state.card ? { rank: state.card.rank, suit: state.card.suit, title: state.card.title } : null,
        turnName: state.turnId ? nameOf(state.turnId) : null,
        votes: Object.entries(state.votes || {}).map(([playerId, value]) => ({
            playerId, name: nameOf(playerId), value, valueLabel: label(value),
            ...(kind === 'mostlikely' ? { targetId: value, targetName: nameOf(value) } : {})
        })),
        tally: Object.entries(counts).map(([value, count]) => ({
            value, label: label(value), count,
            ...(kind === 'mostlikely' ? { targetId: value, targetName: nameOf(value) } : {})
        })).sort((a, b) => b.count - a.count),
        waiting: waiting.map(p => ({ playerId: p.playerId, name: p.name })),
        nextCards: (state.deck || []).slice(0, 5).map(c => ({ rank: c.rank, suit: c.suit }))
    };
}

module.exports = {
    id: MODE,
    label: 'ใครน่าจะ…',
    description: 'เกมวงเพื่อนนั่งเล่นด้วยกัน: ใครน่าจะ… · ไม่เคย · ไพ่วงเหล้า โหวตลับบนมือถือแล้วเปิดผลพร้อมกัน',
    minPlayers: MIN_PLAYERS,
    maxPlayers: MAX_PLAYERS,
    allowsLateJoin: true,
    MODE, KINDS, LEVELS, PENALTY_MODES, KIND_META, LEVEL_META, QUESTION_MS,
    bank, clampKind, clampLevel, clampPenalty,
    createInitialState, createPlayerState, resetRoomGame,
    startGame, startRound, submitVote, revealRound, nextRound, configure, endGame, finishGame,
    autoResolvePhase, refreshPresence, handlePlayerLeft, buildClientState, buildAdminReveal, isOnline,
    buildStandings, buildResult
};

/**
 * ปริศนาฆาตกรรม — เกมสืบคดีฆาตกรรม 4–8 คน (เล่นด้วยกันบนมือถือ)
 *
 * เฟส: reveal → narrate(1) → discuss(1) → narrate(2) → discuss(2) → narrate(3) → discuss(3) → vote → finished
 *  - reveal: ดูการ์ดตัวละครของตัวเอง (พร้อมทุกคน หรือครบ 90 วิ)
 *  - narrate: ผู้เล่า 1 คนอ่านเนื้อเรื่องบท (60 วิ หรือกด "อ่านจบแล้ว"; ใครก็กด "อ่านแทน" ได้)
 *  - discuss: คุยกัน (ค่าเริ่ม 5 นาที, 3–8) · เสียงข้างมากกด "พร้อมไปต่อ" ข้ามได้
 *  - vote: โหวตลับ 90 วิ → นับคะแนน (ฝ่ายถูกต้องชนะเมื่อคนที่ได้คะแนนสูงสุดเพียงคนเดียวคือฆาตกร)
 * เป็น state ล้วน ๆ — ไม่มี socket / timer (runtime เรียก autoResolvePhase เอง)
 */
const { avatarImageField } = require('../public/js/playerAvatar');
const { validateCase, publicView, CHARACTER_COUNT, CHAPTER_COUNT } = require('./mystery/caseSchema');

const MODE = 'mystery';
const MIN_PLAYERS = 4;
const MAX_PLAYERS = 8;
const REVEAL_MS = 90000;
const NARRATE_MS = 60000;
const VOTE_MS = 90000;
const DEFAULT_DISCUSS_MINUTES = 5;
const MIN_DISCUSS_MINUTES = 3;
const MAX_DISCUSS_MINUTES = 8;
// หน้าเฉลยต้องมีเวลาอ่าน + กดรายงานคดี (app.js อ่าน engine.finishedReturnMs แบบสายลับคำใบ้)
const FINISHED_RETURN_MS = 3 * 60 * 1000;

const now = env => (env && typeof env.now === 'number' ? env.now : Date.now());
const random = env => (env && typeof env.random === 'function' ? env.random() : Math.random());
const clampMinutes = (value, current = DEFAULT_DISCUSS_MINUTES) => {
    const n = Math.round(Number(value));
    if (value === null || value === '' || !Number.isFinite(n)) return current;
    return Math.min(MAX_DISCUSS_MINUTES, Math.max(MIN_DISCUSS_MINUTES, n));
};

function shuffle(list, env) {
    const out = list.slice();
    for (let i = out.length - 1; i > 0; i -= 1) {
        const j = Math.floor(random(env) * (i + 1));
        [out[i], out[j]] = [out[j], out[i]];
    }
    return out;
}

function createInitialState() {
    return {
        mode: MODE,
        status: 'waiting',
        phase: 'waiting',
        players: [],
        case: null,
        chapter: 0,
        openedChapters: 0,
        phaseEndsAt: null,
        discussMinutes: DEFAULT_DISCUSS_MINUTES,
        narratorOrder: [],
        characterOrder: [],
        narrated: [],
        narratorId: null,
        revealNarratorId: null,
        ready: {},
        skips: {},
        votes: {},
        sharedClues: [],
        // บทที่เล่าจบแล้ว (เก่า→ใหม่) สำหรับแผ่น 🕘: ใครเล่า · คุยจบเพราะโหวตข้ามหรือหมดเวลา — ข้อมูลที่เห็นบนจอทุกคนอยู่แล้ว
        chapterLog: [],
        result: null,
        finishReason: null,
        step: 0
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
        characterId: null,
        kind: null, // killer | suspect | witness
        left: false
    };
}

function resetRoomGame(room) {
    const state = createInitialState();
    // สมาชิกห้องต้องมี entry ใน gameState.players (หน้า /room ใช้เช็ค) — แบบเดียวกับ engine อื่น; ยังไม่มีตัวละคร = ไม่ใช่ที่นั่ง
    state.players = ((room && room.players) || []).map(createPlayerState);
    const minutes = room && room.settings && room.settings.mysteryDiscussMinutes;
    if (minutes !== undefined) state.discussMinutes = clampMinutes(minutes);
    const prev = room && room.gameState && room.gameState.mode === MODE ? room.gameState : null;
    if (prev) state.step = (prev.step || 0) + 1;
    return state;
}

const roomEntry = (room, id) => (room.players || []).find(p => p.playerId === id) || null;
const getPlayer = (room, id) => (room.gameState.players || []).find(p => p.playerId === id) || null;
// บอททดสอบ (bot_…) ไม่มี socket จริง และรีสตาร์ตแล้ว socketId ถูกล้าง — นับว่าออนไลน์เสมอ (runtime เป็นคนกดแทน)
const isBotId = id => String(id || '').startsWith('bot_');
const isOnline = (room, id) => !!(roomEntry(room, id) && (roomEntry(room, id).socketId || isBotId(id)));
/** ที่นั่งที่ยังอยู่ในห้อง (ไม่ได้ออก) */
// ที่นั่งในเกม = มีตัวละคร (คนที่เข้าห้องหลังเกมจบ roomManager ใส่ไว้ใน gameState.players โดยไม่มีตัวละคร)
const isSeat = p => !!(p && p.characterId);
const active = room => (room.gameState.players || []).filter(p => isSeat(p) && !p.left && roomEntry(room, p.playerId));
const characterOf = (state, characterId) => state.case.characters.find(c => c.id === characterId)
    || state.case.witnesses.find(w => w.id === characterId) || null;

function bumpStep(room) { room.gameState.step = (Number(room.gameState.step) || 0) + 1; }
function assertPlaying(room) {
    if (!room?.gameState || room.gameState.mode !== MODE || room.gameState.status !== 'playing') throw new Error('เกมยังไม่เริ่มหรือจบไปแล้ว');
}
function assertStep(room, context) {
    if (context && context.step !== undefined && Number(context.step) !== room.gameState.step) throw new Error('หน้าจอยังไม่อัปเดต ลองอีกครั้ง');
}
function assertSeat(room, playerId) {
    const player = getPlayer(room, playerId);
    if (!isSeat(player) || player.left || !roomEntry(room, playerId)) throw new Error('คุณไม่ได้อยู่ในเกมนี้');
    return player;
}
function assertPhase(room, phase, message) {
    if (room.gameState.phase !== phase) throw new Error(message || 'ตอนนี้ยังไม่ใช่ช่วงนี้');
}

// ---------- ผู้เล่า ----------

function pickNarrator(room, env) {
    const state = room.gameState;
    const alive = active(room).map(p => p.playerId);
    let fresh = state.narratorOrder.filter(id => alive.includes(id) && !state.narrated.includes(id));
    if (!fresh.length) {
        // ทุกคนเคยเล่าแล้ว — เริ่มรอบใหม่ สุ่มจากคนที่ออนไลน์
        state.narrated = [];
        fresh = shuffle(alive, env);
    }
    const online = fresh.filter(id => isOnline(room, id));
    return (online[0] || fresh[0]) || null;
}

function claimNarrator(room, id) {
    const state = room.gameState;
    state.narratorId = id;
    if (id && !state.narrated.includes(id)) state.narrated.push(id);
}

// ---------- เปลี่ยนเฟส ----------

function enterNarrate(room, chapter, env) {
    const state = room.gameState;
    state.phase = 'narrate';
    state.chapter = chapter;
    state.skips = {};
    claimNarrator(room, pickNarrator(room, env));
    state.phaseEndsAt = now(env) + NARRATE_MS;
    bumpStep(room);
    return state;
}

function enterDiscuss(room, env) {
    const state = room.gameState;
    state.phase = 'discuss';
    state.openedChapters = state.chapter;
    const narrator = getPlayer(room, state.narratorId);
    state.chapterLog = (state.chapterLog || []).filter(c => c.chapter !== state.chapter)
        .concat({ chapter: state.chapter, narratorId: state.narratorId || null, narratorName: narrator ? narrator.name : null, ended: null });
    state.skips = {};
    state.phaseEndsAt = now(env) + state.discussMinutes * 60000;
    bumpStep(room);
    return state;
}

function enterVote(room, env) {
    const state = room.gameState;
    state.phase = 'vote';
    state.votes = {};
    state.skips = {};
    state.phaseEndsAt = now(env) + VOTE_MS;
    bumpStep(room);
    return state;
}

function tallyVotes(state) {
    const tally = {};
    Object.values(state.votes).forEach(id => { tally[id] = (tally[id] || 0) + 1; });
    return tally;
}

/** ฝ่ายถูกต้องชนะเมื่อมีคนได้คะแนนสูงสุดเพียงคนเดียว และคนนั้นคือฆาตกร (เสมอ = ฆาตกรรอด) */
function isCaught(tally, killerId) {
    const entries = Object.entries(tally);
    if (!entries.length) return false;
    const top = Math.max(...entries.map(([, n]) => n));
    const leaders = entries.filter(([, n]) => n === top).map(([id]) => id);
    return leaders.length === 1 && leaders[0] === killerId;
}

function finishGame(room, reason, env, forcedCaught) {
    const state = room.gameState;
    const killerId = state.case.solution.killerId;
    const tally = tallyVotes(state);
    const caught = typeof forcedCaught === 'boolean' ? forcedCaught : isCaught(tally, killerId);
    state.result = { killerId, caught, tally, caseId: state.case.id, reason };
    state.status = 'finished';
    state.phase = 'finished';
    state.phaseEndsAt = null;
    state.finishReason = reason;
    // ผู้เล่าเฉลย: สุ่มจากคนที่ยังไม่เคยเล่า ไม่งั้นสุ่มทั้งหมด
    const alive = active(room).map(p => p.playerId);
    const fresh = alive.filter(id => !state.narrated.includes(id));
    const pool = fresh.length ? fresh : alive;
    const onlinePool = pool.filter(id => isOnline(room, id));
    const from = onlinePool.length ? onlinePool : pool;
    state.revealNarratorId = from.length ? from[Math.floor(random(env) * from.length)] : null;
    if (state.revealNarratorId && !state.narrated.includes(state.revealNarratorId)) state.narrated.push(state.revealNarratorId);
    bumpStep(room);
    return state;
}

// จอล็อกต้องไม่เสียสิทธิ์: ปิดโหวต/ดูการ์ดก่อนเวลาเฉพาะเมื่อทุกที่นั่งที่ยังไม่ออกครบแล้ว (ออนไลน์หรือไม่ก็ตาม)
function votersDone(room) {
    const list = active(room);
    return list.length > 0 && list.every(p => room.gameState.votes[p.playerId] !== undefined);
}
function allReady(room) {
    const list = active(room);
    return list.length > 0 && list.every(p => room.gameState.ready[p.playerId]);
}
// จอล็อกนับเป็นคนที่ยังไม่พร้อม (ตัวหารคือที่นั่งที่ยังไม่ออก) — คนหายไปจริง ๆ รอหมดเวลาคุยแทน
function skipMajority(room) {
    const list = active(room);
    const yes = list.filter(p => room.gameState.skips[p.playerId]).length;
    return list.length > 0 && yes * 2 > list.length;
}

function advanceFromDiscuss(room, env) {
    const state = room.gameState;
    const log = (state.chapterLog || []).find(c => c.chapter === state.chapter);
    if (log && !log.ended) log.ended = skipMajority(room) ? 'skip' : 'time';
    return state.chapter < CHAPTER_COUNT ? enterNarrate(room, state.chapter + 1, env) : enterVote(room, env);
}

// ---------- เริ่มเกม ----------

function startGame(room, caseObj, env = null) {
    const check = validateCase(caseObj);
    if (!check.ok) throw new Error('คดีไม่ถูกต้อง: ' + check.errors.join('; '));
    const seated = (room.players || []).filter(p => p.socketId || isBotId(p.playerId));
    if (seated.length < MIN_PLAYERS || seated.length > MAX_PLAYERS) throw new Error(`ต้องมีผู้เล่นออนไลน์ ${MIN_PLAYERS}–${MAX_PLAYERS} คน`);
    const state = resetRoomGame(room);
    state.players = seated.map(createPlayerState);
    const order = shuffle(state.players.map(p => p.playerId), env);
    const killerChar = caseObj.characters.find(c => c.isKiller);
    const innocents = shuffle(caseObj.characters.filter(c => !c.isKiller), env);
    const suspectCount = Math.min(seated.length, CHARACTER_COUNT) - 1;
    order.forEach((id, i) => {
        const player = state.players.find(p => p.playerId === id);
        if (i === 0) { player.kind = 'killer'; player.characterId = killerChar.id; }
        else if (i <= suspectCount) { player.kind = 'suspect'; player.characterId = innocents[i - 1].id; }
        else { player.kind = 'witness'; player.characterId = caseObj.witnesses[i - suspectCount - 1].id; }
    });
    state.case = caseObj;
    state.status = 'playing';
    state.phase = 'reveal';
    state.chapter = 0;
    state.narratorOrder = shuffle(state.players.map(p => p.playerId), env);
    // ลำดับแสดงตัวละคร: สุ่มครั้งเดียวต่อเกม (ลำดับในไฟล์คดีมักวางฆาตกรไว้ท้าย)
    state.characterOrder = shuffle(caseObj.characters.map(c => c.id), env);
    // สมาชิกที่จอดับตอนเริ่ม: ใส่ไว้แบบไม่มีที่นั่ง (ดูอย่างเดียว) — /room กับ /game ต้องเจอ entry ไม่งั้นเด้งวนกัน
    (room.players || []).filter(p => !p.socketId && !isBotId(p.playerId)).forEach(p => state.players.push(createPlayerState(p)));
    state.phaseEndsAt = now(env) + REVEAL_MS;
    room.gameState = state;
    bumpStep(room);
    return state;
}

// ---------- คำสั่งผู้เล่น ----------

function markReady(room, playerId, context = null, env = null) {
    assertPlaying(room);
    assertStep(room, context);
    assertPhase(room, 'reveal', 'ตอนนี้ไม่ใช่ช่วงดูการ์ด');
    assertSeat(room, playerId);
    room.gameState.ready[playerId] = true;
    if (allReady(room)) return enterNarrate(room, 1, env);
    return room.gameState;
}

function finishNarration(room, playerId, context = null, env = null) {
    assertPlaying(room);
    assertStep(room, context);
    assertPhase(room, 'narrate', 'ตอนนี้ไม่ใช่ช่วงเล่าเรื่อง');
    assertSeat(room, playerId);
    // ใครก็กด "อ่านแทน" ได้ — ผู้เล่าคนนั้นเปลี่ยนเป็นคนที่กด
    if (room.gameState.narratorId !== playerId) claimNarrator(room, playerId);
    return enterDiscuss(room, env);
}

function voteSkip(room, playerId, context = null, env = null) {
    assertPlaying(room);
    assertStep(room, context);
    assertPhase(room, 'discuss', 'ตอนนี้ไม่ใช่ช่วงคุยกัน');
    assertSeat(room, playerId);
    room.gameState.skips[playerId] = true;
    if (skipMajority(room)) return advanceFromDiscuss(room, env);
    return room.gameState;
}

/** ตัวละครตามลำดับแสดงที่สุ่มไว้ตอนเริ่ม (state เก่าที่ไม่มีลำดับ = ลำดับในคดี) */
function orderedCharacters(state, list = state.case.characters) {
    const order = Array.isArray(state.characterOrder) ? state.characterOrder : [];
    const rank = id => { const i = order.indexOf(id); return i < 0 ? order.length : i; };
    return list.map((c, i) => [c, i]).sort((a, b) => (rank(a[0].id) - rank(b[0].id)) || (a[1] - b[1])).map(([c]) => c);
}

function voteOptions(room, playerId) {
    const state = room.gameState;
    const self = getPlayer(room, playerId);
    return orderedCharacters(state)
        .filter(c => !self || c.id !== self.characterId)
        .map(({ id, name, role, portrait }) => ({ id, name, role, portrait }));
}

function submitVote(room, playerId, characterId, context = null, env = null) {
    assertPlaying(room);
    assertStep(room, context);
    assertPhase(room, 'vote', 'ตอนนี้ยังไม่ใช่ช่วงโหวต');
    assertSeat(room, playerId);
    if (!voteOptions(room, playerId).some(o => o.id === characterId)) throw new Error('โหวตตัวละครนี้ไม่ได้');
    // เปลี่ยนใจได้จนกว่าจะนับคะแนน (ไม่เพิ่ม step)
    room.gameState.votes[playerId] = characterId;
    if (votersDone(room)) return finishGame(room, 'vote', env);
    return room.gameState;
}

function shareClue(room, playerId, clueId, context = null) {
    assertPlaying(room);
    assertStep(room, context);
    const state = room.gameState;
    const player = assertSeat(room, playerId);
    for (let i = 0; i < CHAPTER_COUNT; i += 1) {
        const clue = state.case.chapters[i].privateClues[player.characterId];
        if (!clue || clue.id !== clueId) continue;
        if (i + 1 > state.openedChapters) throw new Error('บทนี้ยังไม่เปิด');
        if (state.sharedClues.some(s => s.id === clueId)) throw new Error('เปิดเบาะแสนี้ให้ทุกคนแล้ว');
        state.sharedClues.push({ chapter: i + 1, id: clue.id, text: clue.text, byPlayerId: playerId, byName: player.name, during: state.chapter });
        // ไม่เพิ่ม step — ไม่ใช่การเปลี่ยนเฟส
        return state;
    }
    throw new Error('ไม่พบเบาะแสของคุณ');
}

/** หัวห้องตั้งเวลาคุย — ก่อนเริ่มหรือหลังจบเกมเท่านั้น */
function configure(room, playerId, options = {}) {
    if (room.admin !== playerId) throw new Error('หัวห้องเท่านั้นที่เปลี่ยนได้');
    const state = room.gameState && room.gameState.mode === MODE ? room.gameState : null;
    if (!state) throw new Error('เกมยังไม่พร้อม');
    if (state.status === 'playing') throw new Error('เปลี่ยนได้ก่อนเริ่มหรือหลังจบเกมเท่านั้น');
    if (options.discussMinutes !== undefined) state.discussMinutes = clampMinutes(options.discussMinutes, state.discussMinutes);
    room.settings = { ...(room.settings || {}), mysteryDiscussMinutes: state.discussMinutes };
    return state;
}

function endGame(room, playerId) {
    assertPlaying(room);
    if (room.admin !== playerId) throw new Error('มีแค่หัวห้องที่จบเกมได้');
    return finishGame(room, 'host-ended', null, false);
}

// ---------- เวลา / การเข้าออก ----------

function nextDeadline(room) {
    const state = room && room.gameState;
    if (!state || state.mode !== MODE || state.status !== 'playing') return null;
    return state.phaseEndsAt || null;
}

function autoResolvePhase(room, env = null) {
    const state = room.gameState;
    if (!state || state.mode !== MODE || state.status !== 'playing') return state;
    if (!state.phaseEndsAt || now(env) < state.phaseEndsAt) return state;
    if (state.phase === 'reveal') return enterNarrate(room, 1, env);
    if (state.phase === 'narrate') return enterDiscuss(room, env);
    if (state.phase === 'discuss') return advanceFromDiscuss(room, env);
    if (state.phase === 'vote') return finishGame(room, 'vote', env);
    return state;
}

/** เงื่อนไขที่อาจเปลี่ยนเมื่อคนออก/หลุด/กลับมา — คืน true ถ้าเฟสเปลี่ยน */
function settle(room, env) {
    const state = room.gameState;
    const before = state.step;
    // ล็อกจอ/หลุดไม่ทำให้เกมจบ (เล่นต่อหน้า) — จบเฉพาะเมื่อคนที่ยังไม่ออกเหลือน้อยกว่า 2
    if (active(room).length < 2) { finishGame(room, 'abandoned', env, false); return true; }
    if (state.phase === 'reveal' && allReady(room)) enterNarrate(room, 1, env);
    else if (state.phase === 'narrate' && !active(room).some(p => p.playerId === state.narratorId)) { claimNarrator(room, pickNarrator(room, env)); state.phaseEndsAt = now(env) + NARRATE_MS; }
    else if (state.phase === 'discuss' && skipMajority(room)) advanceFromDiscuss(room, env);
    else if (state.phase === 'vote' && votersDone(room)) finishGame(room, 'vote', env);
    return state.step !== before;
}

function refreshPresence(room, env = null) {
    const state = room.gameState;
    if (!state || state.mode !== MODE || state.status !== 'playing') return false;
    return settle(room, env);
}

function handlePlayerLeft(room, playerId, env = null) {
    const state = room.gameState;
    if (!state || state.mode !== MODE || state.status !== 'playing') return state;
    const player = getPlayer(room, playerId);
    if (!isSeat(player) || player.left) return state;
    player.left = true;
    delete state.votes[playerId];
    delete state.skips[playerId];
    delete state.ready[playerId];
    if (player.kind === 'killer') return finishGame(room, 'killer-left', env, true);
    if (!settle(room, env)) bumpStep(room);
    return state;
}

// ---------- มุมมองของผู้เล่นแต่ละคน ----------

function playerView(room, p, viewerId) {
    const state = room.gameState;
    const character = state.case ? characterOf(state, p.characterId) : null;
    return {
        playerId: p.playerId,
        name: p.name,
        color: p.color,
        avatar: p.avatar,
        avatarFrame: p.avatarFrame,
        ...avatarImageField(p),
        characterId: p.characterId,
        characterName: character ? character.name : null,
        online: isOnline(room, p.playerId),
        present: !!roomEntry(room, p.playerId) && !p.left,
        isSelf: p.playerId === viewerId,
        isHost: p.playerId === room.admin,
        ready: state.phase === 'reveal' && !!state.ready[p.playerId],
        skip: state.phase === 'discuss' && !!state.skips[p.playerId],
        voted: state.phase === 'vote' && state.votes[p.playerId] !== undefined,
        isNarrator: (state.phase === 'narrate' && state.narratorId === p.playerId)
            || (state.phase === 'finished' && state.revealNarratorId === p.playerId)
    };
}

function ownCard(state, self) {
    const base = characterOf(state, self.characterId);
    const card = { characterId: self.characterId, kind: self.kind, name: base.name, role: base.role, publicBio: base.publicBio, portrait: base.portrait };
    if (self.kind !== 'witness') {
        card.alibi = base.alibi;
        card.secret = base.secret;
        card.isKiller = self.kind === 'killer';
        if (card.isKiller) card.motive = base.motive;
    }
    card.privateClues = state.case.chapters
        .slice(0, state.openedChapters)
        .map((ch, i) => (ch.privateClues[self.characterId] ? { chapter: i + 1, ...ch.privateClues[self.characterId] } : null))
        .filter(Boolean);
    return card;
}

function buildReveal(room) {
    const state = room.gameState;
    const c = state.case;
    const clueIndex = {};
    c.chapters.forEach((ch, i) => {
        ch.publicClues.forEach(cl => { clueIndex[cl.id] = { chapter: i + 1, ...cl }; });
        Object.values(ch.privateClues).forEach(cl => { clueIndex[cl.id] = { chapter: i + 1, ...cl }; });
    });
    return {
        killerId: c.solution.killerId,
        explanation: c.solution.explanation,
        keyClues: c.solution.keyClueIds.map(id => clueIndex[id]).filter(Boolean),
        characters: orderedCharacters(state).map(ch => {
            const owner = state.players.find(p => p.characterId === ch.id);
            return { id: ch.id, name: ch.name, role: ch.role, portrait: ch.portrait, secret: ch.secret, motive: ch.motive, isKiller: !!ch.isKiller, playerId: owner ? owner.playerId : null, playerName: owner ? owner.name : null };
        })
    };
}

function buildClientState(room, viewerId) {
    const state = room.gameState && room.gameState.mode === MODE ? room.gameState : createInitialState();
    const base = {
        mode: MODE,
        roomId: room.roomId,
        status: state.status,
        phase: state.phase,
        step: state.step,
        chapter: state.chapter,
        discussMinutes: state.discussMinutes,
        phaseEndsAt: state.status === 'playing' ? state.phaseEndsAt : null,
        isHost: room.admin === viewerId,
        players: (state.players || []).filter(p => (roomEntry(room, p.playerId) || p.left) && (!state.case || isSeat(p))).map(p => playerView(room, p, viewerId))
    };
    if (!state.case) return { ...base, case: null, characters: [], witnesses: [], clues: [], sharedClues: [], voteOptions: [], myVote: null, me: null, narratorId: null, revealNarratorId: null, result: null, reveal: null, finishReason: state.finishReason };
    const self = getPlayer(room, viewerId);
    const pub = publicView(state.case, { upToChapter: state.openedChapters });
    const seatedChars = new Set(state.players.map(p => p.characterId));
    const finished = state.status === 'finished';
    return {
        ...base,
        case: { id: state.case.id, title: state.case.title, setting: state.case.setting, era: state.case.era, tone: state.case.tone, victim: state.case.victim, intro: pub.intro },
        chapterText: state.phase === 'narrate' || state.phase === 'discuss'
            ? { index: state.chapter, narration: state.case.chapters[state.chapter - 1].narration } : null,
        characters: orderedCharacters(state, pub.characters).map(c => ({ ...c, seated: seatedChars.has(c.id) })),
        witnesses: pub.witnesses.map(w => ({ ...w, seated: seatedChars.has(w.id) })),
        clues: pub.clues,
        sharedClues: state.sharedClues.slice(),
        chapterLog: (state.chapterLog || []).slice(),
        me: isSeat(self) && !self.left ? ownCard(state, self) : null,
        voteOptions: isSeat(self) && !self.left && state.phase === 'vote' ? voteOptions(room, viewerId) : [],
        myVote: state.phase === 'vote' ? (state.votes[viewerId] ?? null) : null,
        narratorId: state.phase === 'narrate' ? state.narratorId : null,
        revealNarratorId: finished ? state.revealNarratorId : null,
        result: finished ? state.result : null,
        reveal: finished ? buildReveal(room) : null,
        finishReason: state.finishReason
    };
}

/** /m ของแอดมินเว็บ: ความลับทั้งคดี (ส่งเฉพาะ socket ที่ขอ) · ยังไม่มีคดี = null */
function buildAdminReveal(room) {
    const state = room && room.gameState;
    if (!state || state.mode !== MODE || !state.case) return null;
    const c = state.case;
    const seat = id => {
        const p = (state.players || []).find(x => x.characterId === id);
        return p ? { playerId: p.playerId, name: p.name, kind: p.kind, left: !!p.left } : null;
    };
    const nameOf = id => (characterOf(state, id) || {}).name || id;
    const killer = c.characters.find(ch => ch.isKiller) || null;
    const shared = new Set((state.sharedClues || []).map(s => s.id));
    return {
        status: state.status,
        phase: state.phase,
        chapter: state.chapter,
        openedChapters: state.openedChapters,
        caseId: c.id,
        title: c.title,
        setting: c.setting,
        victim: c.victim ? { name: c.victim.name, description: c.victim.description } : null,
        killerId: c.solution ? c.solution.killerId : (killer ? killer.id : null),
        killer: killer ? { id: killer.id, name: killer.name, role: killer.role, motive: killer.motive, seat: seat(killer.id) } : null,
        characters: c.characters.map(ch => ({
            id: ch.id, name: ch.name, role: ch.role, isKiller: !!ch.isKiller,
            secret: ch.secret, alibi: ch.alibi, motive: ch.motive, seat: seat(ch.id)
        })),
        witnesses: c.witnesses.map(w => ({ id: w.id, name: w.name, role: w.role, seat: seat(w.id) })),
        chapters: c.chapters.map((ch, i) => ({
            chapter: i + 1,
            opened: i < state.openedChapters,
            privateClues: Object.entries(ch.privateClues || {}).map(([ownerId, clue]) => ({
                ownerId, ownerName: nameOf(ownerId), seat: seat(ownerId), id: clue.id, text: clue.text, shared: shared.has(clue.id)
            }))
        })),
        solution: c.solution ? { killerId: c.solution.killerId, explanation: c.solution.explanation, keyClueIds: (c.solution.keyClueIds || []).slice() } : null,
        votes: Object.entries(state.votes || {}).map(([playerId, characterId]) => ({
            playerId, name: (getPlayer(room, playerId) || {}).name || playerId, characterId, characterName: characterId ? nameOf(characterId) : null
        }))
    };
}

module.exports = {
    id: MODE,
    label: 'ปริศนาฆาตกรรม',
    description: 'เกมสืบคดีฆาตกรรม 4–8 คน: รับบทตัวละคร ฟังเรื่องทีละบท แลกเบาะแส แล้วโหวตจับฆาตกร',
    minPlayers: MIN_PLAYERS,
    maxPlayers: MAX_PLAYERS,
    allowsLateJoin: false,
    finishedReturnMs: FINISHED_RETURN_MS,
    // roomManager.leaveRoom เก็บที่นั่งไว้ให้ handlePlayerLeft ทำเครื่องหมาย left (ฆาตกรออก = จบ · คนเหลือไม่พอ = abandoned)
    // ไม่เก็บ rejoinableGamePlayers → คนที่ออกกลับเข้าเกมเดิมไม่ได้ (ตรงกับความหมาย left ของ engine)
    keepSeatOnLeave: true,
    MODE, REVEAL_MS, NARRATE_MS, VOTE_MS, DEFAULT_DISCUSS_MINUTES, MIN_DISCUSS_MINUTES, MAX_DISCUSS_MINUTES,
    createInitialState, createPlayerState, resetRoomGame,
    startGame, markReady, finishNarration, voteSkip, submitVote, shareClue, configure, endGame,
    autoResolvePhase, handlePlayerLeft, refreshPresence, buildClientState, buildAdminReveal, nextDeadline, isOnline
};

/**
 * คำใครไม่เหมือน (Undercover / 谁是卧底) — 3–10 คน เล่นหน้ากัน พูดใบ้ด้วยปาก
 * กติกาตามแอป Undercover (Yanstar) — ดู rules/undercover/rules.md
 *
 * พลเมืองทุกคนได้คำ A · สายแฝงได้คำ B ที่คล้ายกันแต่ไม่เหมือน (ไม่มีใครรู้ว่าตัวเองอยู่ฝั่งไหน)
 * Mr. White (เปิดเป็นค่าเริ่ม มีเมื่อ 5 คนขึ้นไป) ไม่ได้คำ และรู้ตัวว่าเป็น Mr. White
 * จำนวนบทแนะนำ: 3–6 คน สายแฝง 1 · 7–9 คน สายแฝง 2 · 10 คน สายแฝง 3 (+ Mr. White 1 ตั้งแต่ 5 คน)
 *
 * รอบ: ดูคำ (reveal) → ใบ้ทีละคน (clue) → โหวตออก 1 คน (vote) → เฉลยบท (elimination)
 *      โหวตเสมอ (ค่าเริ่ม 'speak'): คนที่เสมอใบ้เพิ่มคนละ 1 คำ แล้วคนที่เหลือโหวตใหม่เฉพาะคนที่เสมอ
 *      เสมออีก = รอบนั้นไม่มีใครออก
 *      ถ้าคนที่ออกเป็น Mr. White ได้ทายคำพลเมือง 1 ครั้ง (mrwhite) ทายถูก = Mr. White ชนะทันที
 * ชนะ: พลเมืองชนะเมื่อฝ่ายแฝง (สายแฝง + Mr. White) ออกหมด
 *      ฝ่ายแฝงชนะเมื่อเหลือพลเมืองแค่ 1 คน (หรือไม่เหลือ)
 * แต้ม (สะสมในห้อง): พลเมืองชนะ 2 · Mr. White ชนะ 6 · สายแฝงชนะ 10
 *
 * ทุกคำสั่งจาก client ต้องแนบ step (เพิ่มทุกครั้งที่เฟส/คนพูดเปลี่ยน) — กดค้างจากจอเก่าจะถูกปัด
 */

const fs = require('fs');
const { avatarImageField } = require('../public/js/playerAvatar');
const path = require('path');
const { gameAssetImage } = require('./gameAssets');
const contentMemory = require('../managers/contentMemory');

const MODE = 'undercover';
const MIN_PLAYERS = 3;
const MAX_PLAYERS = 10;
const MR_WHITE_MIN_PLAYERS = 5;
// ค่าตั้งห้อง: จำนวนสายแฝง ('auto' = ตามจำนวนคน) · วิธีตัดสินโหวตเสมอ
const UNDERCOVER_COUNT_OPTIONS = ['auto', 1, 2, 3];
const TIE_RULES = ['speak', 'revote', 'none'];
const DEFAULT_TIE_RULE = 'speak';
// แต้มต่อเกมของคนฝั่งที่ชนะ (ตามแอป Undercover)
const ROLE_POINTS = { civilian: 2, mrwhite: 6, undercover: 10 };
const CLUE_MAX_LENGTH = 40;
const GUESS_MAX_LENGTH = 40;
// โหวตเสมอ/ไม่มีใครโหวตติดกันกี่รอบถึงถือว่าวงหาตัวไม่เจอ — ฝ่ายแฝงรอด (กันเกมวนไม่จบเมื่อโต๊ะ AFK)
const MAX_STALE_ROUNDS = 3;

const REVEAL_MS = Number(process.env.UNDERCOVER_REVEAL_MS) || 30000;
const CLUE_MS = Number(process.env.UNDERCOVER_CLUE_MS) || 45000;
const VOTE_MS = Number(process.env.UNDERCOVER_VOTE_MS) || 60000;
const MRWHITE_MS = Number(process.env.UNDERCOVER_MRWHITE_MS) || 30000;
const RESULT_MS = Number(process.env.UNDERCOVER_RESULT_MS) || 7000;

const IMAGE = id => gameAssetImage(MODE, id);

const ROLE_DEFINITIONS = {
    civilian: {
        id: 'civilian',
        name: 'คนคำเดียวกัน',
        team: 'civilians',
        icon: '🙂',
        blurb: 'ได้คำเดียวกับคนส่วนใหญ่',
        image: IMAGE('civilian')
    },
    undercover: {
        id: 'undercover',
        name: 'คนคำแปลก',
        team: 'undercover',
        icon: '🕶️',
        blurb: 'ได้คำที่คล้ายแต่ไม่เหมือน',
        image: IMAGE('undercover')
    },
    mrwhite: {
        id: 'mrwhite',
        name: 'คนไม่มีคำ',
        team: 'undercover',
        icon: '❔',
        blurb: 'ไม่มีคำ ต้องเนียนตามวง',
        image: IMAGE('mrwhite')
    }
};

const TEAM_LABELS = {
    civilians: 'ฝั่งคำเดียวกัน',
    undercover: 'ฝั่งคำแปลก',
    mrwhite: 'คนไม่มีคำ'
};

// ---------------------------------------------------------------- word pairs

function parseWordPairs(text) {
    return String(text || '')
        .split(/\r?\n/)
        .slice(1)
        .map(line => line.trim())
        .filter(Boolean)
        .map(line => line.split(',').map(cell => cell.trim()))
        .filter(cells => cells.length >= 3 && cells[1] && cells[2] && cells[1] !== cells[2])
        .map(([category, a, b]) => ({ id: `${a}|${b}`, category, a, b }));
}

let WORD_PAIRS = [];
try {
    WORD_PAIRS = parseWordPairs(fs.readFileSync(path.join(__dirname, '..', 'words', 'undercover-th.csv'), 'utf8'));
} catch (error) {
    WORD_PAIRS = [];
}
if (!WORD_PAIRS.length) {
    WORD_PAIRS = [{ id: 'กาแฟ|ชา', category: 'เครื่องดื่ม', a: 'กาแฟ', b: 'ชา' }];
}

function shuffle(items) {
    const clone = [...items];
    for (let i = clone.length - 1; i > 0; i -= 1) {
        const j = Math.floor(Math.random() * (i + 1));
        [clone[i], clone[j]] = [clone[j], clone[i]];
    }
    return clone;
}

/** เลือกคู่คำที่ห้องนี้ยังไม่เคยใช้ — ใช้ครบทุกคู่แล้วค่อยวนใหม่ */
function pickWordPair(room, dealtIds) {
    const previous = Array.isArray(room.undercoverUsedPairs)
        ? room.undercoverUsedPairs
        : (Array.isArray(room.gameState?.usedPairIds) ? room.gameState.usedPairIds : []);
    let used = new Set(previous);
    let pool = WORD_PAIRS.filter(pair => !used.has(pair.id));
    if (!pool.length) {
        used = new Set();
        pool = WORD_PAIRS;
    }
    // ห้องใหม่แต่วงเดิม: เลี่ยงคู่ที่คนในวงเคยเจอจากห้องก่อนด้วย
    // จำเฉพาะคนที่ได้คำจริง (คนในห้องที่ออฟไลน์ตอนเริ่มไม่ได้เห็นคู่นี้)
    const playerIds = Array.isArray(dealtIds) ? dealtIds : contentMemory.playersIn(room);
    const pair = contentMemory.pick(MODE, pool, playerIds, { idOf: item => item.id });
    contentMemory.remember(MODE, pair.id, playerIds);
    used.add(pair.id);
    room.undercoverUsedPairs = Array.from(used);
    const swap = Math.random() < 0.5;
    return {
        id: pair.id,
        category: pair.category,
        civilian: swap ? pair.b : pair.a,
        undercover: swap ? pair.a : pair.b,
        usedPairIds: room.undercoverUsedPairs
    };
}

/** เทียบคำแบบหลวม: ตัดช่องว่าง/ตัวพิมพ์/อักขระมองไม่เห็น */
function normalizeWord(text) {
    return String(text == null ? '' : text)
        .normalize('NFC')
        // พิมพ์ ํ + า แยกกันหน้าตาเหมือน ำ (ต้มยํา = ต้มยำ) — NFC ไม่รวมให้
        .replace(/\u0E4D([\u0E48-\u0E4B]?)\u0E32/g, '$1\u0E33')
        .replace(/[​-‍﻿]/g, '')
        .toLowerCase()
        .replace(/[\s\-_.·'"!?]+/g, '');
}

const THAI_WORDS = typeof Intl !== 'undefined' && typeof Intl.Segmenter === 'function'
    ? new Intl.Segmenter('th', { granularity: 'word' })
    : null;

/**
 * คำใบ้มีคำของตัวเองอยู่ไหม — คำยาวเช็กแบบ substring (กาแฟเย็น)
 * คำสั้น 1–2 ตัวอักษร (ชา/ลา/มด) ถ้าเช็ก substring จะปัดคำใบ้ปกติอย่าง "เวลา" "หมดแรง" "ชาวนา"
 * เลยตัดเป็นคำไทยก่อน แล้วปัดเฉพาะเมื่อมีคำที่ตรงกันทั้งคำ
 */
function clueRevealsWord(text, word) {
    const target = normalizeWord(word);
    const clue = normalizeWord(text);
    if (!target || !clue) return false;
    if (clue === target) return true;
    // นับเฉพาะพยัญชนะ/สระเต็มตัว — วรรณยุกต์และสระบนล่างไม่ทำให้คำ "ยาว" (หมา = 3 ไม่ใช่ 4)
    const letters = Array.from(target.replace(/[\u0E31\u0E34-\u0E3A\u0E47-\u0E4E]/g, '')).length;
    if (letters > 4 || !THAI_WORDS) return clue.includes(target);
    // คำสั้น: ต้องเป็นคำทั้งคำในคำใบ้ (ต่อกันได้หลายท่อน เช่น ต้ม+ยำ) — "หมา" ไม่ปัด "หมากฝรั่ง", "ลา" ไม่ปัด "เวลา"
    const parts = Array.from(THAI_WORDS.segment(String(text).normalize('NFC'))).map(part => normalizeWord(part.segment)).filter(Boolean);
    for (let start = 0; start < parts.length; start += 1) {
        let joined = '';
        for (let end = start; end < parts.length && joined.length < target.length; end += 1) {
            joined += parts[end];
            if (joined === target) return true;
        }
    }
    return false;
}

function cleanText(text, maxLength) {
    return String(text == null ? '' : text)
        .replace(/[\u0000-\u001F\u007F]/g, ' ')
        .replace(/\s+/g, ' ')
        .trim()
        .slice(0, maxLength);
}

function sanitizeUndercoverCount(value) {
    if (value === undefined || value === null || value === '' || value === 'auto') return 'auto';
    const count = Number(value);
    return UNDERCOVER_COUNT_OPTIONS.includes(count) ? count : 'auto';
}

function sanitizeTieRule(value) {
    return TIE_RULES.includes(value) ? value : DEFAULT_TIE_RULE;
}

/** Mr. White เปิดเป็นค่าเริ่ม — ปิดเฉพาะเมื่อหัวห้องตั้ง false */
function isMrWhiteEnabled(settings) {
    return !settings || settings.undercoverMrWhite !== false;
}

function recommendedUndercovers(playerCount) {
    if (playerCount >= 10) return 3;
    if (playerCount >= 7) return 2;
    return 1;
}

/**
 * จำนวนบทจริงของเกม — พลเมืองต้องมากกว่าฝ่ายแฝงเสมอ (ไม่งั้นเกมจบตั้งแต่ยังไม่เริ่ม)
 * หัวห้องเลือกสายแฝงมากเกินไปจะถูกลดลงเอง ลดสายแฝงจนเหลือ 1 ก่อน แล้วค่อยตัด Mr. White
 */
function getRoleCounts(playerCount, mrWhiteEnabled, undercoverSetting = 'auto') {
    const count = Number(playerCount) || 0;
    const wanted = sanitizeUndercoverCount(undercoverSetting);
    let undercover = wanted === 'auto' ? recommendedUndercovers(count) : wanted;
    let mrWhite = mrWhiteEnabled && count >= MR_WHITE_MIN_PLAYERS ? 1 : 0;
    const tooMany = () => count - undercover - mrWhite <= undercover + mrWhite;
    while (undercover > 1 && tooMany()) undercover -= 1;
    if (mrWhite && tooMany()) mrWhite = 0;
    return { undercover, mrWhite };
}

// ---------------------------------------------------------------- state

function createInitialState() {
    return {
        mode: MODE,
        status: 'waiting',
        phase: 'lobby',
        step: 0,
        round: 0,
        players: [],
        pair: null,
        usedPairIds: [],
        roleCounts: { undercover: 0, mrWhite: 0 },
        startOffset: 0,
        speakerOrder: [],
        speakerIndex: 0,
        votes: {},
        voteCandidates: [],
        isRevote: false,
        tieBreak: null,
        tieRule: DEFAULT_TIE_RULE,
        points: {},
        lastElimination: null,
        mrWhiteGuess: null,
        clues: [],
        voteLog: [],
        departed: {},
        staleRounds: 0,
        winner: null,
        history: [],
        rosterSnapshot: [],
        phaseEndsAt: null,
        statsRecordedAt: null,
        returnLobbyEndsAt: null,
        fxSeq: 0,
        fx: []
    };
}

function createPlayerState(player, context = {}) {
    return {
        playerId: player.playerId,
        name: player.playerName || player.name || 'ผู้เล่น',
        color: player.color,
        avatar: player.avatar || '👤',
        avatarFrame: player.avatarFrame || 'none',
        ...avatarImageField(player),
        permission: context.isAdmin ? 'admin' : null,
        role: null,
        word: null,
        alive: true,
        ready: false,
        spokeRound: 0,
        eliminatedRound: null,
        left: false
    };
}

function isConnectedRoomPlayer(player) {
    return !!(player && player.playerId && player.socketId);
}

/** แจกเฉพาะคนที่ออนไลน์อยู่ตอนเริ่ม (บอทมี socketId ปลอม = นับว่าออนไลน์) */
function resetRoomGame(room) {
    const seated = (room.players || []).filter(isConnectedRoomPlayer);
    return {
        ...createInitialState(),
        players: seated.map(player => createPlayerState(player, {
            isAdmin: player.permission === 'admin' || player.playerId === room.admin
        }))
    };
}

function getPlayer(room, playerId) {
    return (room.gameState?.players || []).find(player => player.playerId === playerId) || null;
}

function getAlivePlayers(room) {
    return (room.gameState?.players || []).filter(player => player.alive);
}

function isOnline(room, playerId) {
    const roomPlayer = (room.players || []).find(player => player.playerId === playerId);
    return !!(roomPlayer && roomPlayer.socketId);
}

function isInPerson(room) {
    return (room?.settings?.tableMode || 'inPerson') !== 'remote';
}

// หลุดสั้น ๆ (รีเฟรช/เปลี่ยนหน้า) ยังนับว่าอยู่ — ถือว่า "ไม่อยู่" เมื่อหลุดเกิน AWAY_GRACE_MS
const AWAY_GRACE_MS = 8000;
function isPresent(room, playerId, now = Date.now()) {
    const roomPlayer = (room.players || []).find(player => player.playerId === playerId);
    if (!roomPlayer) return false;
    if (roomPlayer.socketId) return true;
    const since = roomPlayer.disconnectedAt ? new Date(roomPlayer.disconnectedAt).getTime() : 0;
    return Number.isFinite(since) && since > 0 && now - since < AWAY_GRACE_MS;
}

/**
 * roomManager.leaveRoom ตัดคนออกจาก gameState.players ก่อนเรียก handlePlayerLeft และถ้ากลับเข้าห้อง
 * จะดันสำเนาตอนก่อนออก (ยัง alive) กลับมา — ต้องกันไม่ให้ซ้ำ/ฟื้นคืนชีพ
 */
function syncRoster(room) {
    const state = room?.gameState;
    if (!state || state.mode !== MODE || !Array.isArray(state.players)) return;
    const seen = new Set();
    state.players = state.players.filter(player => {
        if (!player || !player.playerId || seen.has(player.playerId)) return false;
        seen.add(player.playerId);
        return true;
    });
    const departed = state.departed || {};
    state.players.forEach(player => {
        if (!departed[player.playerId]) return;
        player.alive = false;
        player.left = true;
        if (player.eliminatedRound == null) player.eliminatedRound = departed[player.playerId].round;
    });
}

function wordForRole(state, role) {
    if (!state.pair || role === 'mrwhite') return null;
    return role === 'undercover' ? state.pair.undercover : state.pair.civilian;
}

/** คนที่ถูกตัดออกจาก players ไปแล้ว — ใส่ที่นั่งกลับเป็นคนที่ออก เพื่อให้ทั้งวงยังเห็นบท/นับสถิติ */
function restoreDepartedSeat(room, playerId) {
    const state = room.gameState;
    const roster = state.rosterSnapshot || [];
    const snap = roster.find(entry => entry.playerId === playerId);
    if (!snap) return null;
    const stored = room.rejoinableGamePlayers instanceof Map ? room.rejoinableGamePlayers.get(playerId) : null;
    const seat = {
        ...createPlayerState({ playerId, playerName: snap.name }),
        ...(stored || {}),
        playerId,
        name: (stored && stored.name) || snap.name,
        role: snap.role,
        word: wordForRole(state, snap.role),
        alive: stored ? stored.alive !== false : true
    };
    delete seat.socketId;
    delete seat.leftAt;
    delete seat.lastKnownRoomProfile;
    const order = roster.map(entry => entry.playerId);
    const at = state.players.filter(player => order.indexOf(player.playerId) < order.indexOf(playerId)).length;
    state.players.splice(at, 0, seat);
    return seat;
}

function isUndercoverSide(player) {
    return player && (player.role === 'undercover' || player.role === 'mrwhite');
}

function bumpStep(room) {
    room.gameState.step = (Number(room.gameState.step) || 0) + 1;
}

function setPhase(room, phase, durationMs) {
    const state = room.gameState;
    state.phase = phase;
    state.phaseEndsAt = durationMs ? Date.now() + durationMs : null;
    bumpStep(room);
}

// แผ่น 🕘: ผลโหวตทีละครั้ง (บันทึกหลังนับคะแนนเท่านั้น — ระหว่างโหวตไม่มีใครเห็นว่าใครโหวตใคร)
// บทของคนออกเปิดเผยอยู่แล้วตอนออก (players[].role) · โหวตเสมอเก็บแค่จำนวน ไม่เก็บว่าใครโหวตใคร
function pushVoteLog(room, entry) {
    const state = room.gameState;
    state.voteLog = [...(Array.isArray(state.voteLog) ? state.voteLog : []), { round: state.round, at: Date.now(), ...entry }].slice(-60);
}

function pushHistory(room, icon, text, kind = null) {
    room.gameState.history = [
        { icon, text, kind, round: room.gameState.round || 0, at: new Date().toISOString() },
        ...(room.gameState.history || [])
    ].slice(0, 60);
}

function pushFx(room, event) {
    const state = room.gameState;
    state.fxSeq = (state.fxSeq || 0) + 1;
    state.fx = [...(state.fx || []), { seq: state.fxSeq, ...event }].slice(-8);
}

// ---------------------------------------------------------------- start

function startGame(room) {
    const state = resetRoomGame(room);
    const count = state.players.length;
    if (count < MIN_PLAYERS || count > MAX_PLAYERS) {
        throw new Error(`คำใครไม่เหมือนเล่นได้ ${MIN_PLAYERS}–${MAX_PLAYERS} คน (ออนไลน์ตอนนี้ ${count} คน)`);
    }

    const pair = pickWordPair(room, state.players.map(player => player.playerId));
    const counts = getRoleCounts(count, isMrWhiteEnabled(room.settings), room.settings?.undercoverCount);
    const shuffled = shuffle(state.players.map(player => player.playerId));
    const undercoverIds = new Set(shuffled.slice(0, counts.undercover));
    const mrWhiteIds = new Set(shuffled.slice(counts.undercover, counts.undercover + counts.mrWhite));

    state.players.forEach(player => {
        if (mrWhiteIds.has(player.playerId)) {
            player.role = 'mrwhite';
            player.word = null;
        } else if (undercoverIds.has(player.playerId)) {
            player.role = 'undercover';
            player.word = pair.undercover;
        } else {
            player.role = 'civilian';
            player.word = pair.civilian;
        }
    });

    state.status = 'playing';
    state.pair = { id: pair.id, category: pair.category, civilian: pair.civilian, undercover: pair.undercover };
    state.usedPairIds = pair.usedPairIds;
    state.roleCounts = counts;
    state.tieRule = sanitizeTieRule(room.settings?.undercoverTieRule);
    state.startOffset = Math.floor(Math.random() * count);
    state.rosterSnapshot = state.players.map(player => ({
        playerId: player.playerId,
        name: player.name,
        role: player.role
    }));
    room.gameState = state;

    setPhase(room, 'reveal', REVEAL_MS);
    const extra = counts.mrWhite ? ' + คนไม่มีคำ 1 คน' : '';
    pushHistory(room, '🃏', `แจกคำแล้ว — คนคำแปลก ${counts.undercover} คน${extra} · แตะการ์ดดูคำ แล้วกดพร้อม`, 'deal');
    pushFx(room, { kind: 'deal' });
    return room.gameState;
}

// ---------------------------------------------------------------- guards

function assertPlaying(room) {
    syncRoster(room);
    const state = room?.gameState;
    if (!state || state.mode !== MODE || state.phase === 'lobby') {
        throw new Error('เกมยังไม่เริ่ม');
    }
    if (state.phase === 'finished') {
        throw new Error('เกมจบแล้ว');
    }
    return state;
}

function assertStep(state, context) {
    const step = context && context.step;
    if (step === undefined || step === null || step === '' || Number(step) !== Number(state.step)) {
        throw new Error('จังหวะเกมเปลี่ยนไปแล้ว — ดูหน้าจออีกครั้งแล้วกดใหม่');
    }
}

function assertPhase(state, phase, message) {
    if (state.phase !== phase) throw new Error(message);
}

function assertAlivePlayer(room, playerId) {
    const player = getPlayer(room, playerId);
    if (!player) throw new Error('คุณไม่ได้อยู่ในเกมนี้');
    if (!player.alive) throw new Error('คุณถูกโหวตออกแล้ว — ดูเกมต่อได้');
    return player;
}

function isHost(room, playerId) {
    return !!playerId && room.admin === playerId;
}

// ---------------------------------------------------------------- reveal

function allReady(room) {
    return getAlivePlayers(room).every(player => player.ready);
}

function submitReady(room, playerId, context = {}) {
    const state = assertPlaying(room);
    assertPhase(state, 'reveal', 'ตอนนี้ไม่ใช่ช่วงดูคำ');
    assertStep(state, context);
    const player = assertAlivePlayer(room, playerId);
    if (player.ready) throw new Error('กดพร้อมไปแล้ว');
    player.ready = true;
    if (allReady(room)) startClueRound(room);
    return room.gameState;
}

// ---------------------------------------------------------------- clue

function buildSpeakerOrder(room) {
    const state = room.gameState;
    const alive = getAlivePlayers(room);
    if (!alive.length) return [];
    const offset = ((state.startOffset || 0) + Math.max(0, state.round - 1)) % alive.length;
    return mrWhiteNotFirst(alive.slice(offset).concat(alive.slice(0, offset))).map(player => player.playerId);
}

/** Mr. White ห้ามพูดคนแรก (ไม่มีคำให้เกาะ) — เลื่อนไปคนถัดไปที่ไม่ใช่ Mr. White */
function mrWhiteNotFirst(order) {
    const firstOk = order.findIndex(player => player.role !== 'mrwhite');
    return firstOk > 0 ? order.slice(firstOk).concat(order.slice(0, firstOk)) : order;
}

function currentSpeakerId(state) {
    return state.phase === 'clue' ? (state.speakerOrder[state.speakerIndex] || null) : null;
}

function startClueRound(room) {
    const state = room.gameState;
    state.round += 1;
    state.votes = {};
    state.voteCandidates = [];
    state.isRevote = false;
    state.tieBreak = null;
    state.speakerOrder = buildSpeakerOrder(room);
    state.speakerIndex = -1;
    pushHistory(room, '🗣️', `รอบที่ ${state.round} — ใบ้คนละ 1 คำ ตามลำดับ`, 'round');
    pushFx(room, { kind: 'round', round: state.round });
    return advanceSpeaker(room);
}

/** ไปคนพูดถัดไปที่ยังรอดและออนไลน์ — หมดคิวแล้วเข้าโหวต */
function advanceSpeaker(room) {
    const state = room.gameState;
    let index = state.speakerIndex + 1;
    while (index < state.speakerOrder.length) {
        const candidate = getPlayer(room, state.speakerOrder[index]);
        // เล่นต่อหน้า: จอดับ ≠ ไม่อยู่ — คนนั้นยังนั่งพูดอยู่ในวง (หมดเวลา/หัวห้องข้ามแทน)
        if (candidate && candidate.alive && (isInPerson(room) || isPresent(room, candidate.playerId))) break;
        if (candidate && candidate.alive) {
            pushHistory(room, '📴', `${candidate.name} ออฟไลน์ — ข้ามตาพูด`, 'skip');
        }
        index += 1;
    }
    state.speakerIndex = index;
    if (index >= state.speakerOrder.length) {
        return startVote(room, state.tieBreak ? state.tieBreak.candidates : null);
    }
    setPhase(room, 'clue', CLUE_MS);
    return state;
}

function submitClueDone(room, playerId, context = {}) {
    const state = assertPlaying(room);
    assertPhase(state, 'clue', 'ตอนนี้ไม่ใช่ช่วงใบ้');
    assertStep(state, context);
    const player = assertAlivePlayer(room, playerId);
    if (currentSpeakerId(state) !== playerId) throw new Error('ยังไม่ถึงตาคุณพูด');

    const text = cleanText(context.text, CLUE_MAX_LENGTH);
    if ((room.settings?.tableMode || 'inPerson') === 'remote' && !text) {
        throw new Error('โหมดเล่นออนไลน์ต้องพิมพ์คำใบ้ก่อน จึงจะไปโหวตได้');
    }
    if (text && player.word && clueRevealsWord(text, player.word)) {
        throw new Error('ห้ามพิมพ์คำของตัวเองตรง ๆ — ใบ้อ้อม ๆ');
    }
    player.spokeRound = state.round;
    if (text) {
        const clue = { round: state.round, playerId, name: player.name, text, at: Date.now() };
        if (state.tieBreak) clue.tiebreak = true;
        state.clues = [...(state.clues || []), clue].slice(-80);
        pushHistory(room, '💬', `${player.name}: “${text}”`, 'clue');
    } else {
        pushHistory(room, '🗣️', `${player.name} ใบ้แล้ว`, 'clue');
    }
    return advanceSpeaker(room);
}

/** หัวห้องข้ามคนที่ไม่พูด (AFK) */
function skipSpeaker(room, actorId, context = {}) {
    const state = assertPlaying(room);
    assertPhase(state, 'clue', 'ตอนนี้ไม่ใช่ช่วงใบ้');
    assertStep(state, context);
    if (!isHost(room, actorId)) throw new Error('มีแค่หัวหน้าห้องที่ข้ามตาได้');
    const speaker = getPlayer(room, currentSpeakerId(state));
    if (speaker) pushHistory(room, '⏭️', `ข้ามตา ${speaker.name}`, 'skip');
    return advanceSpeaker(room);
}

// ---------------------------------------------------------------- vote

/**
 * โหวตเสมอ (กติกา 'speak'): คนที่เสมอใบ้เพิ่มคนละ 1 คำตามลำดับเดิม แล้วโหวตใหม่เฉพาะคนที่เสมอ
 * (แอป Undercover: "Voted players give 1 more description each, and the remaining players re-vote")
 */
function startTieBreak(room, candidates) {
    const state = room.gameState;
    const order = state.speakerOrder || [];
    const seated = order.filter(id => candidates.includes(id))
        .concat(candidates.filter(id => !order.includes(id)))
        .map(id => getPlayer(room, id))
        .filter(player => player && player.alive);
    state.tieBreak = { candidates: seated.map(player => player.playerId) };
    state.votes = {};
    state.voteCandidates = [...state.tieBreak.candidates];
    state.isRevote = false;
    // สุ่มลำดับก่อนกัน Mr. White พูดคนแรก: ถ้าใช้ลำดับรอบเดิมแล้วสลับเฉพาะตอนมี Mr. White ทั้งวงจะรู้ว่าใครคือ Mr. White
    // (เหลือข้อมูลแค่ "คนเริ่มไม่ใช่ Mr. White" เท่ากับรอบปกติตามกติกาแอป)
    state.speakerOrder = mrWhiteNotFirst(shuffle(seated)).map(player => player.playerId);
    state.speakerIndex = -1;
    const names = seated.map(player => player.name).join(' / ');
    pushHistory(room, '⚖️', `โหวตเสมอ — ${names} ใบ้เพิ่มคนละ 1 คำ แล้วโหวตใหม่`, 'tiebreak');
    pushFx(room, { kind: 'tiebreak', candidates: [...state.tieBreak.candidates] });
    return advanceSpeaker(room);
}

function startVote(room, candidates) {
    const state = room.gameState;
    state.tieBreak = null;
    state.votes = {};
    state.isRevote = Array.isArray(candidates) && candidates.length > 0;
    state.voteCandidates = state.isRevote
        ? candidates.filter(id => getPlayer(room, id)?.alive)
        : getAlivePlayers(room).map(player => player.playerId);
    state.speakerIndex = state.speakerOrder.length;
    setPhase(room, 'vote', VOTE_MS);
    if (state.isRevote) {
        const names = state.voteCandidates.map(id => getPlayer(room, id)?.name).filter(Boolean).join(' / ');
        pushHistory(room, '⚖️', `โหวตเสมอ — โหวตใหม่เฉพาะ ${names}`, 'revote');
    } else {
        pushHistory(room, '🗳️', 'ถึงเวลาโหวต — เลือกคนที่คิดว่าคำไม่เหมือน', 'vote');
    }
    pushFx(room, { kind: 'vote', isRevote: state.isRevote });
    return state;
}

/** โหวตตัดสินเสมอ: คนที่ไม่ได้เสมอเป็นคนโหวต (ถ้าทุกคนที่อยู่ในวงเสมอกันหมด ทุกคนโหวตได้) */
function revoteVoterIds(room) {
    const state = room.gameState;
    const alive = getAlivePlayers(room).map(player => player.playerId);
    const outsiders = alive.filter(id => !(state.voteCandidates || []).includes(id) && isPresent(room, id));
    return outsiders.length ? outsiders : alive;
}

function validVoteTargets(room, voterId) {
    const state = room.gameState;
    if (state.isRevote && !revoteVoterIds(room).includes(voterId)) return [];
    return (state.voteCandidates || []).filter(id => id !== voterId && getPlayer(room, id)?.alive);
}

function allVoted(room) {
    const state = room.gameState;
    return getAlivePlayers(room)
        .filter(player => isPresent(room, player.playerId))
        .filter(player => validVoteTargets(room, player.playerId).length > 0)
        .every(player => Object.prototype.hasOwnProperty.call(state.votes, player.playerId));
}

function submitVote(room, playerId, targetPlayerId, context = {}) {
    const state = assertPlaying(room);
    assertPhase(state, 'vote', 'ตอนนี้ไม่ใช่ช่วงโหวต');
    assertStep(state, context);
    assertAlivePlayer(room, playerId);
    if (Object.prototype.hasOwnProperty.call(state.votes, playerId)) throw new Error('โหวตไปแล้ว');
    if (targetPlayerId === playerId) throw new Error('โหวตตัวเองไม่ได้');
    if (state.isRevote && !revoteVoterIds(room).includes(playerId)) {
        throw new Error('คุณเสมออยู่ — รอบนี้ให้คนอื่นโหวต');
    }
    if (!validVoteTargets(room, playerId).includes(targetPlayerId)) {
        throw new Error(state.isRevote ? 'โหวตรอบนี้เลือกได้เฉพาะคนที่เสมอ' : 'เลือกผู้เล่นที่ยังอยู่ในเกม');
    }
    state.votes[playerId] = targetPlayerId;
    if (allVoted(room)) resolveVotes(room);
    return room.gameState;
}

function tallyVotes(room) {
    const state = room.gameState;
    const counts = {};
    Object.entries(state.votes || {}).forEach(([voterId, targetId]) => {
        if (!getPlayer(room, voterId)?.alive) return;
        if (!state.voteCandidates.includes(targetId) || !getPlayer(room, targetId)?.alive) return;
        counts[targetId] = (counts[targetId] || 0) + 1;
    });
    return counts;
}

function resolveVotes(room) {
    const state = room.gameState;
    const counts = tallyVotes(room);
    const voteMap = { ...(state.votes || {}) };
    const entries = Object.entries(counts);
    const top = entries.reduce((max, [, value]) => Math.max(max, value), 0);
    const leaders = entries.filter(([, value]) => value === top && top > 0).map(([id]) => id);

    if (leaders.length === 1) {
        return eliminate(room, leaders[0], { counts, votes: voteMap });
    }

    const rule = sanitizeTieRule(state.tieRule);
    if (leaders.length > 1 && !state.isRevote && rule !== 'none') {
        // ไม่เก็บคะแนนรอบแรกของคนที่เสมอ — ระหว่างรอโหวตใหม่ จอเดิมบอกแค่ว่าใครเสมอ
        pushVoteLog(room, { kind: 'tie', candidates: [...leaders], rule });
        pushFx(room, { kind: 'tie', candidates: leaders });
        return rule === 'speak' ? startTieBreak(room, leaders) : startVote(room, leaders);
    }

    // เสมอ (ซ้ำ) หรือไม่มีใครโหวต — รอบนี้ไม่มีใครออก
    const message = leaders.length > 1
        ? (state.isRevote ? 'เสมออีก — รอบนี้ไม่มีใครออก' : 'โหวตเสมอ — รอบนี้ไม่มีใครออก')
        : 'ไม่มีใครโหวต — รอบนี้ไม่มีใครออก';
    return endRoundWithoutElimination(room, leaders.length > 1 ? 'tie' : 'novotes', message, { counts, votes: voteMap });
}

/**
 * จบรอบโดยไม่มีใครถูกโหวตออก
 * reason 'left' = คนที่เสมอออกจากห้องไปเอง (มีคนหายจากวงแล้ว ไม่นับเป็นรอบที่โหวตไม่ลง)
 */
function endRoundWithoutElimination(room, reason, message, tally = {}) {
    const state = room.gameState;
    state.tieBreak = null;
    if (reason !== 'left') state.staleRounds = (state.staleRounds || 0) + 1;
    state.lastElimination = {
        round: state.round,
        playerId: null,
        name: null,
        role: null,
        reason,
        counts: tally.counts || {},
        votes: tally.votes || {}
    };
    pushVoteLog(room, { kind: 'noelim', reason, counts: { ...(tally.counts || {}) }, votes: { ...(tally.votes || {}) } });
    pushHistory(room, '🤝', message, 'noelim');
    pushFx(room, { kind: 'elimination', playerId: null });
    if (state.staleRounds >= MAX_STALE_ROUNDS) {
        return finishGame(room, 'undercover', `วงโหวตไม่ลงติดกัน ${MAX_STALE_ROUNDS} รอบ — ฝั่งคำแปลกรอด`);
    }
    setPhase(room, 'elimination', RESULT_MS);
    return state;
}

function eliminate(room, playerId, tally) {
    const state = room.gameState;
    const player = getPlayer(room, playerId);
    player.alive = false;
    player.eliminatedRound = state.round;
    state.staleRounds = 0;
    const role = ROLE_DEFINITIONS[player.role] || ROLE_DEFINITIONS.civilian;
    state.lastElimination = {
        round: state.round,
        playerId,
        name: player.name,
        role: player.role,
        reason: 'vote',
        counts: tally.counts,
        votes: tally.votes
    };
    pushVoteLog(room, { kind: 'out', playerId, name: player.name, role: player.role, counts: { ...(tally.counts || {}) }, votes: { ...(tally.votes || {}) } });
    pushHistory(room, role.icon, `${player.name} ถูกโหวตออก — เป็น${role.name}`, 'elimination');
    pushFx(room, { kind: 'elimination', playerId, role: player.role });

    if (player.role === 'mrwhite') {
        state.mrWhiteGuess = { round: state.round, playerId, name: player.name, guess: null, correct: null, pending: true };
        setPhase(room, 'mrwhite', MRWHITE_MS);
        pushHistory(room, '❔', `${player.name} คือคนไม่มีคำ — ได้ทายคำของคนส่วนใหญ่ 1 ครั้ง`, 'mrwhite');
        return state;
    }

    if (checkWinner(room)) return state;
    setPhase(room, 'elimination', RESULT_MS);
    return state;
}

// ---------------------------------------------------------------- mr. white

function submitMrWhiteGuess(room, playerId, guess, context = {}) {
    const state = assertPlaying(room);
    assertPhase(state, 'mrwhite', 'ตอนนี้ไม่ใช่ช่วงทายคำ');
    assertStep(state, context);
    const pending = state.mrWhiteGuess;
    if (!pending || !pending.pending || pending.playerId !== playerId) {
        throw new Error('มีแค่คนไม่มีคำที่เพิ่งออกที่ทายได้');
    }
    const text = cleanText(guess, GUESS_MAX_LENGTH);
    if (!text) throw new Error('พิมพ์คำที่คิดว่าเป็นคำของคนส่วนใหญ่');
    return resolveMrWhiteGuess(room, text);
}

function resolveMrWhiteGuess(room, text) {
    const state = room.gameState;
    const pending = state.mrWhiteGuess;
    const correct = !!text && normalizeWord(text) === normalizeWord(state.pair?.civilian);
    state.mrWhiteGuess = { ...pending, guess: text || null, correct, pending: false };
    const outEntry = (state.voteLog || []).slice().reverse().find(e => e.kind === 'out' && e.playerId === pending.playerId);
    if (outEntry) { outEntry.guess = text || null; outEntry.correct = correct; }
    pushFx(room, { kind: 'mrwhite', correct });
    if (correct) {
        pushHistory(room, '🎯', `${pending.name} ทายถูก “${text}” — คนไม่มีคำ ชนะ!`, 'mrwhite-win');
        return finishGame(room, 'mrwhite', `คนไม่มีคำ ทายคำของคนส่วนใหญ่ถูก: ${text}`);
    }
    pushHistory(room, '❌', text ? `${pending.name} ทาย “${text}” — ผิด` : `${pending.name} ไม่ได้ทาย — หมดเวลา`, 'mrwhite-miss');
    if (checkWinner(room)) return state;
    setPhase(room, 'elimination', RESULT_MS);
    return state;
}

// ---------------------------------------------------------------- next round / win

/** หัวห้องกดไปต่อจากหน้าเฉลยได้เลย ไม่ต้องรอเวลา */
function continueAfterResult(room, actorId, context = {}) {
    const state = assertPlaying(room);
    assertPhase(state, 'elimination', 'ตอนนี้ยังไปรอบต่อไม่ได้');
    assertStep(state, context);
    if (!isHost(room, actorId)) throw new Error('มีแค่หัวหน้าห้องที่กดไปต่อได้');
    return startClueRound(room);
}

function checkWinner(room) {
    const state = room.gameState;
    if (state.phase === 'finished') return true;
    const alive = getAlivePlayers(room);
    const sideAlive = alive.filter(isUndercoverSide).length;
    const civAlive = alive.length - sideAlive;
    if (sideAlive === 0) {
        finishGame(room, 'civilians', 'จับฝั่งคำแปลกได้ครบ');
        return true;
    }
    // แอป Undercover: ฝ่ายแฝงชนะเมื่อรอดจน "เหลือพลเมืองแค่ 1 คน"
    if (civAlive <= 1) {
        finishGame(room, 'undercover', civAlive === 1 ? 'เหลือคนคำเดียวกันแค่ 1 คน — ฝั่งคำแปลกรอด' : 'คนคำเดียวกันหมดวง — ฝั่งคำแปลกรอด');
        return true;
    }
    return false;
}

function finishGame(room, team, reason) {
    const state = room.gameState;
    if (state.phase === 'finished') return state;
    const roster = getRosterWithRoles(room);
    const winnerIds = roster
        .filter(player => (team === 'civilians'
            ? player.role === 'civilian'
            : (team === 'mrwhite' ? player.role === 'mrwhite' : isUndercoverSide(player))))
        .map(player => player.playerId);
    state.points = awardPoints(room, roster, winnerIds);
    state.winner = {
        team,
        label: TEAM_LABELS[team] || team,
        reason,
        winnerIds,
        points: { ...state.points },
        name: `${TEAM_LABELS[team] || team}ชนะ`
    };
    state.phase = 'finished';
    state.status = 'undercover_finished';
    state.phaseEndsAt = null;
    state.speakerIndex = state.speakerOrder.length;
    bumpStep(room);
    pushHistory(room, '🏆', `${TEAM_LABELS[team] || team}ชนะ — ${reason}`, 'winner');
    pushFx(room, { kind: 'finish', team });
    return state;
}

/** แต้มของเกมนี้ (เฉพาะฝั่งที่ชนะ) + บวกเข้าคะแนนสะสมของห้อง (หายเมื่อห้องปิด) */
function awardPoints(room, roster, winnerIds) {
    const points = {};
    const winners = new Set(winnerIds);
    const scores = room.undercoverScores && typeof room.undercoverScores === 'object' ? room.undercoverScores : {};
    roster.forEach(player => {
        const earned = winners.has(player.playerId) ? (ROLE_POINTS[player.role] || 0) : 0;
        points[player.playerId] = earned;
        const prev = scores[player.playerId] || { points: 0, games: 0 };
        scores[player.playerId] = {
            name: player.name || prev.name || 'ผู้เล่น',
            points: (Number(prev.points) || 0) + earned,
            games: (Number(prev.games) || 0) + 1
        };
    });
    room.undercoverScores = scores;
    return points;
}

function getRosterWithRoles(room) {
    const state = room.gameState;
    const current = state.players || [];
    const presentIds = new Set(current.map(player => player.playerId));
    return current.concat((state.rosterSnapshot || []).filter(player => !presentIds.has(player.playerId)));
}

/** ผู้เล่นที่ต้องนับสถิติ = ทุกคนที่ได้บทตอนเริ่ม (รวมคนที่ออกกลางเกม) */
function getScoringPlayers(room) {
    return getRosterWithRoles(room).filter(player => player.playerId && player.role);
}

// ---------------------------------------------------------------- timeouts

function autoResolvePhase(room, now = Date.now()) {
    const state = room?.gameState;
    if (!state || state.mode !== MODE) return state;
    if (state.phase === 'finished' || state.phase === 'lobby') return state;
    if (state.phaseEndsAt && now < state.phaseEndsAt) return state;
    syncRoster(room);

    if (state.phase === 'reveal') {
        getAlivePlayers(room).forEach(player => { player.ready = true; });
        pushHistory(room, '⏰', 'หมดเวลาดูคำ — เริ่มใบ้เลย', 'timeout');
        return startClueRound(room);
    }
    if (state.phase === 'clue') {
        const speaker = getPlayer(room, currentSpeakerId(state));
        if (speaker) pushHistory(room, '⏰', `${speaker.name} หมดเวลาพูด — ไปคนถัดไป`, 'timeout');
        return advanceSpeaker(room);
    }
    if (state.phase === 'vote') {
        const missing = getAlivePlayers(room)
            .filter(player => validVoteTargets(room, player.playerId).length > 0)
            .filter(player => !Object.prototype.hasOwnProperty.call(state.votes, player.playerId));
        if (missing.length) pushHistory(room, '⏰', `หมดเวลาโหวต — ${missing.length} คนงดออกเสียง`, 'timeout');
        return resolveVotes(room);
    }
    if (state.phase === 'mrwhite') {
        return resolveMrWhiteGuess(room, '');
    }
    if (state.phase === 'elimination') {
        return startClueRound(room);
    }
    return state;
}

// ---------------------------------------------------------------- leave

function handlePlayerLeft(room, playerId) {
    const state = room?.gameState;
    if (!state || state.mode !== MODE || state.phase === 'finished' || state.phase === 'lobby') return state;
    syncRoster(room);
    if (state.departed && state.departed[playerId]) return state;
    const player = getPlayer(room, playerId) || restoreDepartedSeat(room, playerId);
    if (!player) return state;
    state.departed = { ...(state.departed || {}), [playerId]: { round: state.round } };

    const wasAlive = player.alive;
    player.left = true;
    if (wasAlive) {
        player.alive = false;
        player.eliminatedRound = state.round;
        pushHistory(room, '🚪', `${player.name} ออกจากเกม`, 'left');
        pushVoteLog(room, { kind: 'left', playerId, name: player.name, role: player.role });
    }

    if (state.phase === 'mrwhite' && state.mrWhiteGuess?.pending && state.mrWhiteGuess.playerId === playerId) {
        return resolveMrWhiteGuess(room, '');
    }
    if (!wasAlive) return state;
    // Mr. White กำลังทายอยู่: ตัดสินแพ้ชนะหลังเขาทาย (resolveMrWhiteGuess ตรวจผู้ชนะเอง) ไม่งั้นเขาเสียสิทธิ์ทาย
    if (state.phase === 'mrwhite' && state.mrWhiteGuess?.pending) return state;

    if (checkWinner(room)) return state;

    if (state.phase === 'reveal') {
        if (allReady(room)) startClueRound(room);
        return room.gameState;
    }
    if (state.phase === 'clue') {
        if (state.tieBreak) {
            state.tieBreak.candidates = state.tieBreak.candidates.filter(id => id !== playerId);
            state.voteCandidates = state.voteCandidates.filter(id => id !== playerId);
            // คนที่เสมอออกจากห้องไปเอง = คู่เสมอหายไปแล้ว ไม่ต้องโหวตตัดสิน
            if (state.tieBreak.candidates.length < 2) {
                return endRoundWithoutElimination(room, 'left', `${player.name} ที่เสมออยู่ออกจากเกม — รอบนี้ไม่โหวตต่อ`);
            }
        }
        if (currentSpeakerId(state) === playerId) return advanceSpeaker(room);
        return state;
    }
    if (state.phase === 'vote') {
        delete state.votes[playerId];
        Object.keys(state.votes).forEach(voterId => {
            if (state.votes[voterId] === playerId) delete state.votes[voterId];
        });
        state.voteCandidates = state.voteCandidates.filter(id => id !== playerId);
        // โหวตตัดสินเสมอ แต่คนที่เสมอออกไปเองจนเหลือไม่ถึง 2 = ไม่มีใครถูกโหวตออกเพิ่ม
        if (state.isRevote && state.voteCandidates.length < 2) {
            return endRoundWithoutElimination(room, 'left', `${player.name} ที่เสมออยู่ออกจากเกม — รอบนี้ไม่โหวตต่อ`);
        }
        if (allVoted(room)) resolveVotes(room);
        return room.gameState;
    }
    return state;
}

// ---------------------------------------------------------------- client view

function roleMeta(roleId) {
    const role = ROLE_DEFINITIONS[roleId];
    return role ? { id: role.id, name: role.name, team: role.team, icon: role.icon, image: role.image, blurb: role.blurb } : null;
}

function buildClientState(room, viewerPlayerId) {
    syncRoster(room);
    const state = room?.gameState || createInitialState();
    const viewer = getPlayer(room, viewerPlayerId);
    const isFinished = state.phase === 'finished';
    const speakerId = currentSpeakerId(state);
    const votePhase = state.phase === 'vote';
    const hostId = room?.admin || null;

    const players = (state.players || []).map(player => {
        return {
            playerId: player.playerId,
            name: player.name,
            color: player.color,
            avatar: player.avatar,
            avatarFrame: player.avatarFrame,
            ...avatarImageField(player),
            alive: player.alive,
            left: !!player.left,
            online: isOnline(room, player.playerId),
            ready: !!player.ready,
            spoke: player.spokeRound === state.round && state.round > 0,
            hasVoted: votePhase && Object.prototype.hasOwnProperty.call(state.votes || {}, player.playerId),
            isSelf: player.playerId === viewerPlayerId,
            isHost: player.playerId === hostId,
            isSpeaker: player.playerId === speakerId,
            eliminatedRound: player.eliminatedRound,
            // บทเปิดเมื่อถูกโหวตออก/จบเกม — คำเปิดตอนจบเกมเท่านั้น
            role: (isFinished || !player.alive) ? roleMeta(player.role) : null,
            word: isFinished ? player.word : null
        };
    });

    const selfRoleVisible = viewer && (isFinished || !viewer.alive || viewer.role === 'mrwhite');
    const self = viewer ? {
        playerId: viewer.playerId,
        alive: viewer.alive,
        word: viewer.word,
        isMrWhite: viewer.role === 'mrwhite',
        role: selfRoleVisible ? roleMeta(viewer.role) : null,
        ready: !!viewer.ready,
        isSpeaker: viewer.playerId === speakerId,
        isHost: viewer.playerId === hostId,
        hasVoted: votePhase && Object.prototype.hasOwnProperty.call(state.votes || {}, viewer.playerId),
        voteTargetId: votePhase ? (state.votes || {})[viewer.playerId] || null : null,
        voteTargets: votePhase && viewer.alive ? validVoteTargets(room, viewer.playerId) : [],
        canVote: votePhase && viewer.alive && validVoteTargets(room, viewer.playerId).length > 0,
        isTied: (votePhase && !!state.isRevote) || (state.phase === 'clue' && !!state.tieBreak)
            ? (state.voteCandidates || []).includes(viewer.playerId) : false,
        canGuess: state.phase === 'mrwhite' && !!state.mrWhiteGuess?.pending && state.mrWhiteGuess.playerId === viewer.playerId
    } : null;

    const alivePlayers = getAlivePlayers(room);
    const last = state.lastElimination;

    return {
        mode: MODE,
        status: state.status,
        phase: state.phase,
        step: Number(state.step) || 0,
        round: state.round || 0,
        isFinished,
        phaseEndsAt: state.phaseEndsAt,
        returnLobbyEndsAt: state.returnLobbyEndsAt || null,
        tableMode: room?.settings?.tableMode || 'inPerson',
        roleCounts: { ...(state.roleCounts || {}) },
        tieRule: sanitizeTieRule(state.tieRule),
        tieBreak: state.phase === 'clue' && state.tieBreak ? { candidates: [...state.tieBreak.candidates] } : null,
        rolePoints: { ...ROLE_POINTS },
        aliveCount: getAlivePlayers(room).length,
        readyCount: alivePlayers.filter(player => player.ready).length,
        readyTotal: alivePlayers.length,
        speakerId,
        speakerOrder: state.phase === 'clue' ? [...(state.speakerOrder || [])] : [],
        speakerIndex: state.speakerIndex,
        vote: votePhase ? {
            isRevote: !!state.isRevote,
            candidates: [...(state.voteCandidates || [])],
            votedCount: Object.keys(state.votes || {}).length,
            voterCount: getAlivePlayers(room).filter(player => validVoteTargets(room, player.playerId).length > 0).length
        } : null,
        lastElimination: last ? {
            round: last.round,
            playerId: last.playerId,
            name: last.name,
            role: last.playerId ? roleMeta(last.role) : null,
            reason: last.reason,
            counts: { ...(last.counts || {}) },
            votes: { ...(last.votes || {}) }
        } : null,
        mrWhiteGuess: state.mrWhiteGuess ? {
            playerId: state.mrWhiteGuess.playerId,
            name: state.mrWhiteGuess.name,
            pending: !!state.mrWhiteGuess.pending,
            guess: state.mrWhiteGuess.pending ? null : state.mrWhiteGuess.guess,
            correct: state.mrWhiteGuess.pending ? null : state.mrWhiteGuess.correct
        } : null,
        clues: (state.clues || []).map(clue => ({ ...clue })),
        voteLog: (state.voteLog || []).map(entry => ({
            round: entry.round,
            at: entry.at || 0,
            kind: entry.kind,
            playerId: entry.playerId || null,
            name: entry.name || null,
            role: entry.role ? roleMeta(entry.role) : null,
            reason: entry.reason || null,
            rule: entry.rule || null,
            // แถวเสมอไม่มีคะแนน (และ room state เก่าที่เคยเก็บไว้ก็ไม่ส่ง)
            counts: entry.kind === 'tie' ? {} : { ...(entry.counts || {}) },
            votes: entry.kind === 'tie' ? {} : { ...(entry.votes || {}) },
            candidates: [...(entry.candidates || [])],
            guess: entry.guess === undefined ? undefined : entry.guess,
            correct: entry.correct === undefined ? undefined : entry.correct
        })),
        winner: isFinished && state.winner ? { ...state.winner, winnerIds: [...(state.winner.winnerIds || [])] } : null,
        points: isFinished ? { ...(state.points || {}) } : null,
        roomScores: isFinished ? roomScoreboard(room) : null,
        pair: isFinished && state.pair ? { civilian: state.pair.civilian, undercover: state.pair.undercover, category: state.pair.category } : null,
        history: (state.history || []).slice(0, 30),
        self,
        players,
        roles: Object.values(ROLE_DEFINITIONS).map(role => roleMeta(role.id)),
        cardBack: IMAGE('back'),
        cardFront: IMAGE('card-front'),
        timers: { reveal: REVEAL_MS, clue: CLUE_MS, vote: VOTE_MS, mrwhite: MRWHITE_MS, result: RESULT_MS },
        fx: state.fx || []
    };
}

/** คะแนนสะสมในห้องนี้ เรียงมากไปน้อย */
function roomScoreboard(room) {
    const scores = room?.undercoverScores && typeof room.undercoverScores === 'object' ? room.undercoverScores : {};
    return Object.entries(scores)
        .map(([playerId, entry]) => ({ playerId, name: entry.name, points: Number(entry.points) || 0, games: Number(entry.games) || 0 }))
        .sort((a, b) => b.points - a.points || a.name.localeCompare(b.name, 'th'));
}

/** /m สำหรับแอดมินเว็บเท่านั้น — app.js ต้องเช็กสิทธิ์ก่อนเรียก */
function buildAdminReveal(room) {
    const state = room?.gameState || createInitialState();
    return {
        phase: state.phase,
        round: state.round,
        pair: state.pair ? { ...state.pair } : null,
        players: (state.players || []).map(player => ({
            playerId: player.playerId,
            name: player.name,
            role: player.role,
            roleName: ROLE_DEFINITIONS[player.role]?.name || '-',
            word: player.word,
            alive: player.alive
        }))
    };
}

module.exports = {
    id: MODE,
    label: 'คำใครไม่เหมือน',
    description: 'ทุกคนได้คำเหมือนกัน ยกเว้นคนคำแปลกที่ได้คำคล้าย ๆ — ใบ้คนละคำแล้วโหวตหาคนที่คำไม่เหมือน · 3–10 คน',
    minPlayers: MIN_PLAYERS,
    maxPlayers: MAX_PLAYERS,
    MR_WHITE_MIN_PLAYERS,
    UNDERCOVER_COUNT_OPTIONS,
    TIE_RULES,
    DEFAULT_TIE_RULE,
    ROLE_POINTS,
    ROLE_DEFINITIONS,
    TEAM_LABELS,
    WORD_PAIRS,
    REVEAL_MS,
    CLUE_MS,
    VOTE_MS,
    MRWHITE_MS,
    RESULT_MS,
    MAX_STALE_ROUNDS,
    parseWordPairs,
    pickWordPair,
    normalizeWord,
    clueRevealsWord,
    getRoleCounts,
    recommendedUndercovers,
    sanitizeUndercoverCount,
    sanitizeTieRule,
    isMrWhiteEnabled,
    roomScoreboard,
    createInitialState,
    createPlayerState,
    resetRoomGame,
    startGame,
    submitReady,
    submitClueDone,
    skipSpeaker,
    submitVote,
    submitMrWhiteGuess,
    continueAfterResult,
    autoResolvePhase,
    handlePlayerLeft,
    getScoringPlayers,
    buildClientState,
    buildAdminReveal
};

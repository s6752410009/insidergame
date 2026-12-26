/**
 * RoomManager - จัดการห้องเกมหลายห้อง
 * - สร้าง/ลบห้อง
 * - จัดการผู้เล่นในห้อง
 * - แยก game state ต่อห้อง
 */

const playerManager = require('./playerManager');
const { avatarImageField } = require('../public/js/playerAvatar');
const { normalizeGameMode, getGameEngine, getAvailableGameModes } = require('../games/engineRegistry');
const gameSettingsManager = require('./gameSettingsManager');
const { cleanName } = require('./displayText');
const { readAll } = require('./readAll');
const { createSaveQueue } = require('./saveQueue');
const fs = require('fs');
const path = require('path');

// เก็บห้องทั้งหมด (key: roomId, value: room object)
const rooms = new Map();
const { ROOMS_FILE } = require('./dataPaths');
let persistTimer = null;
let persistQueued = false;
let useDatabase = false;
let RoomSnapshot = null;

try {
    ({ RoomSnapshot } = require('./models'));
} catch (error) {
    RoomSnapshot = null;
}

// Game Master Role constant
const gameMasterRole = 'ผู้ดำเนินเกม';
const traitorRole = 'จอมบงการ';
const defaultRole = 'พลเมือง';

function nowIso() {
    return new Date().toISOString();
}

function normalizeRoomId(roomId) {
    if (roomId == null) return null;
    const normalized = String(roomId).trim();
    return normalized || null;
}

function getMappedRoom(roomId) {
    const id = normalizeRoomId(roomId);
    if (!id) return null;
    const room = rooms.get(id) || null;
    if (room && repairRoomGameMode(room)) {
        schedulePersistRooms();
    }
    return room;
}

// Mongo: หนึ่งแถวต่อห้อง · ห้องที่ไม่อยู่ในหน่วยความจำแล้ว = ลบแถวนั้น
// ลบเฉพาะห้องที่ตั้งใจลบ (เข้าคิวเอง) ห้ามลบด้วย "อะไรที่ไม่อยู่ใน memory ฉัน"
// เพราะถ้าโหลดพลาดหรือมีหลาย instance จะกวาดห้องของคนอื่นทิ้งหมด
const roomSaves = createSaveQueue({
    name: 'rooms',
    key: 'roomId',
    model: () => RoomSnapshot,
    row: roomId => {
        const room = rooms.get(roomId);
        if (!room) return null;
        if (unstorableRooms.has(roomId)) throw new Error(unstorableRooms.get(roomId));
        return { payload: serializeRoom(room) };
    },
    soon: 0,
    about: describeRoom
});

function deleteMappedRoom(roomId) {
    const id = normalizeRoomId(roomId);
    if (!id) return false;
    const removed = rooms.delete(id);
    if (removed && useDatabase) roomSaves.mark(id);
    return removed;
}

function schedulePersistRooms() {
    persistQueued = true;
    if (persistTimer) return;
    persistTimer = setTimeout(() => {
        persistTimer = null;
        if (!persistQueued) return;
        persistQueued = false;
        persistRooms();
    }, 250);
}

/** ใส่ห้องที่เกมแก้ตรงๆ โดยไม่ได้สั่งเซฟเข้าคิว (ไม่รอเขียน) */
function noteRoomChanges() {
    if (useDatabase) markChangedRooms(false);
}

/** เขียนที่ค้างอยู่เดี๋ยวนี้ (force = ทุกห้อง) · true = ลงครบทุกห้องที่เก็บได้ */
async function flushPersistRooms(options = { force: true }) {
    if (persistTimer) {
        clearTimeout(persistTimer);
        persistTimer = null;
    }
    persistQueued = false;
    persistRooms(options);
    return useDatabase ? roomSaves.flush(options.ms) : true;
}

// stamp = เวลาที่ใส่แทนช่องว่าง (null = ใช้ทำลายนิ้วมือ ไม่ให้เวลาปัจจุบันทำให้ "เปลี่ยน" ทุกรอบ)
function serializeRoom(room, stamp = nowIso()) {
    return {
        roomId: room.roomId,
        name: room.name,
        players: (room.players || []).map(player => ({
            ...player,
            socketId: null,
            disconnectedAt: player.disconnectedAt || stamp
        })),
        admin: room.admin,
        settings: room.settings,
        gameState: room.gameState,
        chatHistory: Array.isArray(room.chatHistory) ? room.chatHistory.slice(-80) : [],
        rejoinableGamePlayers: room.rejoinableGamePlayers instanceof Map
            ? Array.from(room.rejoinableGamePlayers.entries())
            : [],
        createdAt: room.createdAt || stamp,
        zeroOnlineSince: room.zeroOnlineSince || stamp,
        lastAbandonedAt: room.lastAbandonedAt || null,
        // คำใครไม่เหมือน: คะแนนสะสมในห้อง + คู่คำที่ห้องใช้แล้ว ต้องรอดรีสตาร์ต/deploy
        undercoverScores: room.undercoverScores || undefined,
        undercoverUsedPairs: Array.isArray(room.undercoverUsedPairs) ? room.undercoverUsedPairs : undefined,
        partyUsed: room.partyUsed && typeof room.partyUsed === 'object' ? room.partyUsed : undefined,
        kicked: room.kicked?.length ? room.kicked : undefined,
        // Insider: ประวัติรอบที่จบแล้ว (แผ่น 🕘) ต้องรอดรีสตาร์ต/deploy
        insiderRoundLog: Array.isArray(room.insiderRoundLog) ? room.insiderRoundLog : undefined,
        insiderRoundCount: room.insiderRoundCount || undefined,
        // หมาป่า: แชททีมกลางคืน แชทผี บทที่เพิ่งได้ (กันได้บทเดิมซ้ำ)
        werewolfChatHistory: Array.isArray(room.werewolfChatHistory) ? room.werewolfChatHistory.slice(-80) : undefined,
        werewolfGhostChatHistory: Array.isArray(room.werewolfGhostChatHistory) ? room.werewolfGhostChatHistory.slice(-80) : undefined,
        lastWerewolfRolesByPlayerId: room.lastWerewolfRolesByPlayerId || undefined,
        lastWerewolfPlanRoleIds: Array.isArray(room.lastWerewolfPlanRoleIds) ? room.lastWerewolfPlanRoleIds : undefined,
        // วาดแล้วทาย: คำที่ห้องใช้ไปแล้ว · โค่นอำนาจ: ผู้ชนะเกมก่อนได้เริ่มก่อน
        drawguessUsedWords: Array.isArray(room.drawguessUsedWords) ? room.drawguessUsedWords : undefined,
        coupLastWinnerId: room.coupLastWinnerId || undefined
    };
}

/** รวมแชทหลายช่องของห้องตามลำดับที่ส่ง · messageId = msg-<เวลาที่เซิร์ฟเวอร์เปิด ฐาน 36>-<ลำดับ เริ่มนับใหม่ทุกครั้งที่เปิด> */
function mergeChats(...lists) {
    const sentAt = entry => {
        const parts = /^msg-([0-9a-z]+)-(\d+)$/.exec(String((entry && entry.messageId) || ''));
        return parts ? [parseInt(parts[1], 36), Number(parts[2])] : [0, 0];
    };
    return lists.flat()
        .map(entry => ({ entry, at: sentAt(entry) }))
        .sort((left, right) => left.at[0] - right.at[0] || left.at[1] - right.at[1])
        .map(item => item.entry);
}

// Mongo: เขียนเฉพาะห้องที่เปลี่ยนจากรอบก่อน — เดิม bulkWrite ทุกห้อง (payload เต็ม) ทุกครั้งที่ห้องไหนขยับ
// (ทุก 250 มิลลิวินาทีตอนมีคนเล่น) ห้อง 150 ห้อง = upsert 150 ก้อนต่อรอบ
// เวลา "หลุดตอนไหน" ของคนที่ยังออนไลน์อิงเวลาที่เขียน → เขียนครบทุกห้องอย่างน้อยทุก 60 วิ และตอนปิดเซิร์ฟเวอร์
const persistedFingerprints = new Map();
const FULL_PERSIST_INTERVAL_MS = 60 * 1000;
let lastFullPersistAt = 0;
// เอกสารหนึ่งชิ้นของ MongoDB ใหญ่ได้ไม่เกิน 16 MB
const ROOM_MAX_BYTES = 15 * 1024 * 1024;
// ห้องที่เก็บไม่ได้ → เพราะอะไร (ห้องอื่นเก็บตามปกติ ของรอบก่อนของห้องนั้นยังอยู่ในฐานข้อมูล)
const unstorableRooms = new Map();

function describeRoom(roomId) {
    const text = persistedFingerprints.get(roomId);
    return `ห้อง ${roomId} (${text ? `${(Buffer.byteLength(text) / 1e6).toFixed(1)} MB` : 'แปลงเป็นข้อความไม่ได้'})`;
}

/** ห้องที่เปลี่ยนจากรอบก่อน (full = ทุกห้อง) เข้าคิวเขียน */
function markChangedRooms(full) {
    rooms.forEach((room, roomId) => {
        let fingerprint;
        try {
            fingerprint = JSON.stringify(serializeRoom(room, null));
        } catch (error) {
            persistedFingerprints.delete(roomId);
            unstorableRooms.set(roomId, error.message.split('\n')[0]);
            roomSaves.mark(roomId);
            return;
        }
        if (!full && persistedFingerprints.get(roomId) === fingerprint) return;
        persistedFingerprints.set(roomId, fingerprint);
        if (fingerprint.length * 3 > ROOM_MAX_BYTES && Buffer.byteLength(fingerprint) > ROOM_MAX_BYTES) unstorableRooms.set(roomId, 'ใหญ่เกินที่ฐานข้อมูลรับ');
        else unstorableRooms.delete(roomId);
        roomSaves.mark(roomId);
    });
    [persistedFingerprints, unstorableRooms].forEach(store => {
        Array.from(store.keys()).forEach(roomId => { if (!rooms.has(roomId)) store.delete(roomId); });
    });
}

function restoredBotSocketId(playerId) {
    return 'bot_socket_restored_' + String(playerId);
}

function hydrateRoom(raw) {
    if (!raw || !raw.roomId) return null;
    const room = {
        ...raw,
        roomId: String(raw.roomId),
        name: cleanRoomName(raw.name) || `ห้อง ${raw.roomId}`,
        // บอทไม่มี socket จริง: คืน socket ปลอมให้หลังรีสตาร์ต ไม่งั้นทุกโหมดที่ดูว่า "ออนไลน์" จาก socketId จะค้าง
        players: Array.isArray(raw.players) ? raw.players.map(player => ({
            ...player,
            socketId: isBotPlayerId(player && player.playerId) ? restoredBotSocketId(player.playerId) : null
        })) : [],
        chatHistory: Array.isArray(raw.chatHistory) ? raw.chatHistory : [],
        rejoinableGamePlayers: new Map(Array.isArray(raw.rejoinableGamePlayers) ? raw.rejoinableGamePlayers : []),
        createdAt: raw.createdAt || nowIso(),
        zeroOnlineSince: raw.zeroOnlineSince || nowIso()
    };
    if (room.settings) {
        const previousMode = room.settings.gameMode;
        const inferred = inferGameModeFromRoomData({
            gameMode: room.settings.gameMode,
            name: room.name
        });
        if (inferred) room.settings.gameMode = inferred;
        room._modeRepaired = inferred && inferred !== previousMode;
    }
    // รูป Google ที่ค้างใน snapshot อาจเก่า (ผู้เล่นปิดใช้รูปไปแล้ว) — ยึดค่าปัจจุบันจาก playerManager
    const resyncAvatarImage = target => {
        if (target && target.playerId) setAvatarImage(target, playerManager.getPlayer(target.playerId)?.avatarImage);
    };
    room.players.forEach(resyncAvatarImage);
    if (room.gameState && Array.isArray(room.gameState.players)) {
        room.gameState.players.forEach(resyncAvatarImage);
        room.gameState.players.forEach(player => {
            if (player && isBotPlayerId(player.playerId) && 'socketId' in player) player.socketId = restoredBotSocketId(player.playerId);
        });
    }
    return room;
}

function persistRoomsToFileSync() {
    const texts = [];
    rooms.forEach((room, roomId) => {
        try {
            texts.push(JSON.stringify(serializeRoom(room), null, 2));
            unstorableRooms.delete(roomId);
        } catch (error) {
            if (!unstorableRooms.has(roomId)) console.error(`[RoomManager] เก็บ${describeRoom(roomId)}ไม่ได้ ห้องอื่นเก็บตามปกติ: ${error.message.split('\n')[0]}`);
            unstorableRooms.set(roomId, error.message);
        }
    });
    const directory = path.dirname(ROOMS_FILE);
    fs.mkdirSync(directory, { recursive: true });
    const temporaryFile = `${ROOMS_FILE}.${process.pid}.tmp`;
    fs.writeFileSync(temporaryFile, `[${texts.join(',\n')}]`, 'utf8');
    fs.renameSync(temporaryFile, ROOMS_FILE);
}

function persistRooms(options = {}) {
    if (useDatabase && RoomSnapshot) {
        const full = options.force === true || Date.now() - lastFullPersistAt > FULL_PERSIST_INTERVAL_MS;
        if (full) lastFullPersistAt = Date.now();
        markChangedRooms(full);
        return;
    }
    try {
        persistRoomsToFileSync();
    } catch (error) {
        console.error('[RoomManager] Failed to persist rooms:', error.message);
    }
}

function loadRoomsFromFile() {
    if (!fs.existsSync(ROOMS_FILE)) {
        return [];
    }
    const raw = JSON.parse(fs.readFileSync(ROOMS_FILE, 'utf8'));
    return Array.isArray(raw) ? raw : Object.values(raw || {});
}

async function loadPersistedRooms(fromDatabase) {
    let stored = [];

    if (fromDatabase) {
        // อ่านให้จบก่อนค่อยแทนห้องในหน่วยความจำ · อ่านไม่ครบ = error ให้ผู้เรียกลองใหม่
        const docs = await readAll(RoomSnapshot);
        stored = docs.map(doc => doc.payload).filter(Boolean);
        useDatabase = true;
        console.log(`📁 RoomManager restored ${stored.length} room(s) from MongoDB`);
    } else {
        try {
            stored = loadRoomsFromFile();
            console.log(stored.length
                ? `📁 RoomManager restored ${stored.length} room(s) from disk`
                : '📁 RoomManager: no rooms.json yet');
        } catch (error) {
            console.error('[RoomManager] Could not read rooms.json:', error.message);
            stored = [];
        }
    }

    rooms.clear();
    // คิวค้างจากรอบก่อนต้องล้าง ไม่งั้นห้องที่เพิ่งกู้คืนมาอาจโดนลบตาม
    roomSaves.reset();
    persistedFingerprints.clear();
    unstorableRooms.clear();
    lastFullPersistAt = 0;
    let persistAfterLoad = false;
    stored.forEach(entry => {
        if (!entry || !entry.roomId) return;
        try {
            if (!entry.settings || !entry.gameState) throw new Error('ข้อมูลห้องไม่ครบ');
            const room = hydrateRoom(entry);
            if (room._modeRepaired) persistAfterLoad = true;
            delete room._modeRepaired;
            rooms.set(room.roomId, room);
        } catch (error) {
            console.error(`[RoomManager] ห้อง ${entry.roomId} ที่เก็บไว้เสีย ข้ามห้องนี้ ห้องอื่นเปิดตามปกติ: ${error.message}`);
        }
    });
    if (persistAfterLoad) schedulePersistRooms();
    return rooms.size;
}

async function initRoomManager() {
    let fromDatabase = false;
    try {
        const { isDBConnected } = require('./database');
        fromDatabase = Boolean(RoomSnapshot && isDBConnected());
    } catch (error) {
        fromDatabase = false;
    }

    if (fromDatabase) {
        console.log('✅ RoomManager using MongoDB');
    } else {
        useDatabase = false;
        console.log('📁 RoomManager using JSON file fallback');
    }

    return loadPersistedRooms(fromDatabase);
}

const FINISHED_GAME_STATUSES = new Set([
    'werewolf_finished',
    'blackmarket_finished',
    'spyfall_finished',
    'undercover_finished',
    'coup_finished',
    'avalon_finished',
    'liar_finished',
    'poker_finished',
    'pokdeng_finished',
    'codenames_finished',
    'wavelength_finished',
    'party_finished',
    'mystery_finished',
    'drawguess_finished',
    'colorcards_finished',
    'slave_finished',
    'setthi_finished',
    'end',
    'finished'
]);

const ROOM_NAME_MODE_HINTS = {
    'วงจับจอมบงการ': 'insider',
    'ตลาดมืดคืนนี้': 'blackmarket',
    'คืนล่าหมาป่า': 'werewolf',
    'วงโค่นอำนาจ': 'coup',
    'อวาลอน': 'avalon',
    'อัศวินโต๊ะกลม': 'avalon',
    'วงสายลับสถานที่': 'spyfall',
    'คำใครไม่เหมือน': 'undercover',
    'วงคำใครไม่เหมือน': 'undercover',
    'วงโกหก': 'liar',
    'ไพ่โกหก': 'liar',
    'ห้าใบเลือกสาม': 'poker5',
    'ไพ่ 5 ใบ': 'poker5',
    'โป๊กเกอร์ 5 ใบ': 'poker5',
    'โป๊กเกอร์5ใบ': 'poker5',
    'สี่ใบเก': 'poker4',
    '4 ใบเก': 'poker4',
    '4ใบเก': 'poker4',
    'ป๊อกเด้ง': 'pokdeng',
    'วงป๊อกเด้ง': 'pokdeng',
    'คลื่นความคิด': 'wavelength',
    'วงใครน่าจะ': 'party',
    'วงคลื่นความคิด': 'wavelength',
    'ไพ่ทิ้งสี': 'colorcards',
    'วงไพ่ทิ้งสี': 'colorcards'
};
ROOM_NAME_MODE_HINTS['สายลับคำใบ้'] = 'codenames';
ROOM_NAME_MODE_HINTS['วงสายลับคำใบ้'] = 'codenames';
ROOM_NAME_MODE_HINTS['วาดแล้วทาย'] = 'drawguess';
ROOM_NAME_MODE_HINTS['วงวาดแล้วทาย'] = 'drawguess';
ROOM_NAME_MODE_HINTS['เศรษฐี'] = 'setthi';
ROOM_NAME_MODE_HINTS['วงเศรษฐี'] = 'setthi';
ROOM_NAME_MODE_HINTS['ปริศนาฆาตกรรม'] = 'mystery';
ROOM_NAME_MODE_HINTS['วงปริศนาฆาตกรรม'] = 'mystery';
ROOM_NAME_MODE_HINTS['ไฮโล'] = 'hilo';
ROOM_NAME_MODE_HINTS['วงไฮโล'] = 'hilo';
ROOM_NAME_MODE_HINTS['น้ำเต้าปูปลา'] = 'fishprawncrab';
ROOM_NAME_MODE_HINTS['วงน้ำเต้าปูปลา'] = 'fishprawncrab';
ROOM_NAME_MODE_HINTS['ดัมมี่'] = 'dummy';
ROOM_NAME_MODE_HINTS['วงดัมมี่'] = 'dummy';
ROOM_NAME_MODE_HINTS['เต๋าโกหก'] = 'liardice';
ROOM_NAME_MODE_HINTS['วงเต๋าโกหก'] = 'liardice';

/**
 * วาดแล้วทาย: รอบ 2/3/4 · เวลาวาด 60/80/100 วิ · หมวดคำ (mixed หรือหมวดเดียว)
 * · คำใบ้เปิด/ปิด (ค่าเริ่ม เปิด) · คำของห้อง (≤ 200 คำ) · ใช้เฉพาะคำของห้อง (ต้องมี ≥ 10 คำ)
 */
/** คลื่นความคิด: teams (ค่าเริ่มต้น ตามบอร์ดเกม) · coop · solo (แข่งเดี่ยวแบบเดิม) */
function sanitizeWavelengthMode(value) {
    return ['teams', 'coop', 'solo'].includes(value) ? value : 'teams';
}

// ใครน่าจะ…: แบบเกม / ระดับคำถาม / บทลงโทษ (18+ หัวห้องเลือกเอง ค่าเริ่มต้นทั่วไป)
const partyEngineForSettings = () => require('../games/partyEngine');
function sanitizePartySetting(key, value) {
    const engine = partyEngineForSettings();
    if (key === 'partyKind') return engine.clampKind(value);
    if (key === 'partyLevel') return engine.clampLevel(value);
    return engine.clampPenalty(value);
}

// ปริศนาฆาตกรรม: เวลาคุยต่อบท 3–8 นาที (ค่าเริ่ม 5)
function sanitizeMysteryDiscussMinutes(value) {
    const engine = getGameEngine('mystery');
    const n = Math.round(Number(value));
    if (value === null || value === undefined || value === '' || !Number.isFinite(n)) return engine.DEFAULT_DISCUSS_MINUTES;
    return Math.min(engine.MAX_DISCUSS_MINUTES, Math.max(engine.MIN_DISCUSS_MINUTES, n));
}

function sanitizeDrawGuessSettings(source) {
    const clean = getGameEngine('drawguess').sanitizeSettings(source || {});
    return {
        drawguessRounds: clean.rounds,
        drawguessSeconds: clean.drawSeconds,
        drawguessCategory: clean.category,
        drawguessHints: clean.hints,
        drawguessCustomWords: clean.customWords,
        drawguessCustomOnly: clean.customOnly
    };
}
const DRAWGUESS_SETTING_KEYS = ['drawguessRounds', 'drawguessSeconds', 'drawguessCategory', 'drawguessHints', 'drawguessCustomWords', 'drawguessCustomOnly'];

// ชื่อห้องเป็นข้อความสั้นเสมอ · ไม่ใช่ข้อความหรือว่างเปล่า = ''
const ROOM_NAME_MAX = 40;
function cleanRoomName(value) {
    return cleanName(value, ROOM_NAME_MAX);
}

/** ล็อกห้อง = เปิดล็อกจริง (true) และมีรหัส — ไม่มีรหัส = ไม่ล็อก (ไม่งั้นไม่มีใครเข้าได้เลย) */
function roomLock(locked, value) {
    const password = typeof value === 'string' || typeof value === 'number' ? String(value).trim().slice(0, 32) : '';
    return locked === true && password ? { locked: true, password } : { locked: false, password: null };
}

// ชื่อห้องที่ระบบตั้งให้ตามเกม (หน้าสร้างห้องใช้ชุดเดียวกัน)
const DEFAULT_ROOM_NAMES = {
    insider: 'เกมจับคนแอบรู้คำ',
    blackmarket: 'ตลาดมืดคืนนี้',
    werewolf: 'คืนล่าหมาป่า',
    spyfall: 'วงสายลับสถานที่',
    undercover: 'คำใครไม่เหมือน',
    coup: 'วงโค่นอำนาจ',
    avalon: 'อวาลอน',
    liar: 'ไพ่โกหก',
    poker5: 'ไพ่ 5 ใบ',
    poker4: 'สี่ใบเก',
    codenames: 'สายลับคำใบ้',
    pokdeng: 'ป๊อกเด้ง',
    wavelength: 'คลื่นความคิด',
    party: 'วงใครน่าจะ',
    mystery: 'วงปริศนาฆาตกรรม',
    drawguess: 'วาดแล้วทาย',
    slave: 'สลาฟ',
    colorcards: 'ไพ่ทิ้งสี',
    setthi: 'เศรษฐี',
    hilo: 'วงไฮโล',
    fishprawncrab: 'วงน้ำเต้าปูปลา',
    dummy: 'วงดัมมี่',
    liardice: 'วงเต๋าโกหก'
};
function isAutoRoomName(name) {
    const trimmed = String(name || '').trim();
    return !trimmed || Object.values(DEFAULT_ROOM_NAMES).includes(trimmed) || !!inferGameModeFromRoomName(trimmed);
}

function inferGameModeFromRoomName(roomName) {
    const trimmed = String(roomName || '').trim();
    if (ROOM_NAME_MODE_HINTS[trimmed]) {
        return ROOM_NAME_MODE_HINTS[trimmed];
    }
    const compact = trimmed.toLowerCase().replace(/[\s_-]+/g, '');
    for (const [hint, mode] of Object.entries(ROOM_NAME_MODE_HINTS)) {
        if (hint.toLowerCase().replace(/[\s_-]+/g, '') === compact) {
            return mode;
        }
    }
    return null;
}

function inferGameModeFromRoomData(roomData) {
    const requestedMode = normalizeGameMode(roomData?.gameMode || 'insider');
    const hintedMode = inferGameModeFromRoomName(roomData?.name);

    if (!hintedMode) {
        return requestedMode;
    }

    const normalizedHint = normalizeGameMode(hintedMode);
    if (requestedMode === 'insider' && normalizedHint !== 'insider') {
        return normalizedHint;
    }

    return requestedMode;
}

function repairRoomGameMode(room) {
    if (!room?.settings) return false;
    if (isRoomGameInProgress(room)) return false;
    const inferred = inferGameModeFromRoomData({
        gameMode: room.settings.gameMode,
        name: room.name
    });
    if (!inferred || inferred === room.settings.gameMode) return false;
    room.settings.gameMode = inferred;
    const engine = getGameEngine(inferred);
    if (engine && typeof engine.createInitialState === 'function') {
        const nextState = engine.createInitialState();
        if (typeof engine.createPlayerState === 'function' && Array.isArray(room.players)) {
            nextState.players = room.players.map((roomPlayer) => {
                const player = playerManager.getPlayer(roomPlayer.playerId) || roomPlayer;
                return engine.createPlayerState(player, {
                    socketId: roomPlayer.socketId,
                    isAdmin: roomPlayer.playerId === room.admin
                });
            });
        }
        room.gameState = nextState;
    }
    return true;
}

const WAITING_GAME_STATUSES = new Set(['', 'waiting']);

function isBotPlayerId(playerId) {
    return String(playerId || '').startsWith('bot_');
}

function isHumanPlayer(player) {
    return !!(player && !isBotPlayerId(player.playerId));
}

function getHumanPlayers(room) {
    return (room?.players || []).filter(isHumanPlayer);
}

function getOnlineHumanCount(room) {
    return getHumanPlayers(room).filter(player => !!player.socketId).length;
}

function stripBotPlayers(room) {
    if (!room || !Array.isArray(room.players)) return 0;
    const before = room.players.length;
    room.players = room.players.filter(isHumanPlayer);
    if (room.gameState && Array.isArray(room.gameState.players)) {
        room.gameState.players = room.gameState.players.filter(player => !isBotPlayerId(player.playerId));
    }
    return before - room.players.length;
}

function findRoomIdsForPlayer(playerId) {
    const ids = [];
    if (!playerId) return ids;
    for (const room of rooms.values()) {
        if ((room.players || []).some(player => player.playerId === playerId)) {
            ids.push(room.roomId);
        }
    }
    return ids;
}

function findRoomIdForPlayer(playerId) {
    return findRoomIdsForPlayer(playerId)[0] || null;
}

function leavePlayerFromOtherRooms(playerId, keepRoomId) {
    const keep = keepRoomId ? normalizeRoomId(keepRoomId) : null;
    const updated = [];
    const closed = [];
    findRoomIdsForPlayer(playerId).forEach(roomId => {
        if (keep && normalizeRoomId(roomId) === keep) return;
        const room = leaveRoom(roomId, playerId);
        if (room) updated.push(room);
        else closed.push(roomId);
    });
    return { updated, closed };
}

function closeBotOnlyRoom(room) {
    if (!room || getHumanPlayers(room).length > 0) return false;
    if (!room.players.length) return false;
    stripBotPlayers(room);
    deleteMappedRoom(room.roomId);
    schedulePersistRooms();
    return true;
}

function getOnlinePlayerCount(room) {
    return room.players.filter(player => !!player.socketId).length;
}

function isPlayerOnlineInRoom(room, playerId) {
    const player = room?.players?.find(entry => entry.playerId === playerId);
    return !!(player && player.socketId);
}

function isRoomGameFinished(room) {
    if (!room?.gameState) {
        return false;
    }

    const status = room.gameState.status || '';
    if (FINISHED_GAME_STATUSES.has(status)) {
        return true;
    }
    // โป๊กเกอร์ตั้ง winner ทุกมือตอนเปิดไพ่ แต่ status ยัง playing — ห้ามถือว่าจบโต๊ะ
    if (WAITING_GAME_STATUSES.has(status) || status === 'playing') {
        return false;
    }
    return !!room.gameState.winner;
}

function isRoomGameInProgress(room) {
    if (!room?.gameState) {
        return false;
    }

    const status = room.gameState.status || '';
    if (!status || WAITING_GAME_STATUSES.has(status)) {
        return false;
    }

    return !isRoomGameFinished(room);
}

/** @deprecated use isRoomGameInProgress */
function isRoomGameActive(room) {
    return isRoomGameInProgress(room);
}

function getRoomGameStatusLabel(room) {
    if (isRoomGameInProgress(room)) {
        return 'playing';
    }
    if (isRoomGameFinished(room)) {
        return 'finished';
    }
    return 'waiting';
}

function normalizeTableMode(tableMode) {
    return tableMode === 'remote' ? 'remote' : 'inPerson';
}

function applySmokeFastMs(ms) {
    if (process.env.SMOKE_FAST_CLEANUP === '1') {
        return Math.min(ms, 2500);
    }
    return ms;
}

// ระหว่างเกม: คนเล่นต่อหน้าดูบท/คำแล้วคว่ำมือถือ (จอดับ = socket หลุด) เป็นเรื่องปกติ
// กันที่นั่งและห้องไว้นาน ๆ ไม่งั้นทั้งวงโดนเตะ/เกมรีเซ็ตกลางตา (ไม่ย่อด้วย SMOKE_FAST_CLEANUP)
const IN_GAME_OFFLINE_HOLD_MS = Number(process.env.IN_GAME_OFFLINE_HOLD_MS) || 30 * 60 * 1000;

function withInGameHold(room, ms) {
    return isRoomGameInProgress(room) ? Math.max(ms, IN_GAME_OFFLINE_HOLD_MS) : ms;
}

function getOfflineGraceMs(room) {
    const base = normalizeTableMode(room?.settings?.tableMode) === 'remote'
        ? 10 * 60 * 1000
        : 2 * 60 * 1000;
    return withInGameHold(room, applySmokeFastMs(base));
}

function getAbandonGraceMs(room) {
    const base = normalizeTableMode(room?.settings?.tableMode) === 'remote'
        ? 5 * 60 * 1000
        : 3 * 60 * 1000;
    return withInGameHold(room, applySmokeFastMs(base));
}

function getDisconnectRemoveMs(room) {
    const base = normalizeTableMode(room?.settings?.tableMode) === 'remote'
        ? 5 * 60 * 1000
        : 3 * 60 * 1000;
    let removeMs = applySmokeFastMs(base);
    // ห้องเพิ่งสร้าง: อย่าลบผู้สร้างตอนกำลัง navigate /rooms → /room
    const createdAtMs = new Date(room?.createdAt || 0).getTime();
    if (Number.isFinite(createdAtMs) && createdAtMs > 0) {
        const ageMs = Date.now() - createdAtMs;
        const protectMs = applySmokeFastMs(2 * 60 * 1000);
        if (ageMs < protectMs) {
            removeMs = Math.max(removeMs, protectMs - ageMs);
        }
    }
    return withInGameHold(room, removeMs);
}

// เวลาที่ห้อง "ว่าง" (ไม่มีใครออนไลน์) แล้วยังไม่ได้เริ่มเกม ก่อนจะถูกเก็บกวาด
// เผื่อเวลาให้ reload หน้า / เดินทางจาก lobby ไปกระดานเกมได้ทัน
function getEmptyRoomGraceMs(room) {
    const base = normalizeTableMode(room?.settings?.tableMode) === 'remote'
        ? 10 * 60 * 1000
        : 5 * 60 * 1000;
    const grace = applySmokeFastMs(base);
    // ห้องเพิ่งสร้าง: อย่าเก็บกวาดตอนผู้สร้างกำลัง navigate จาก /rooms → /room
    const createdAtMs = new Date(room?.createdAt || 0).getTime();
    if (Number.isFinite(createdAtMs) && createdAtMs > 0) {
        const ageMs = Date.now() - createdAtMs;
        const protectMs = applySmokeFastMs(2 * 60 * 1000);
        if (ageMs < protectMs) {
            return Math.max(grace, protectMs - ageMs);
        }
    }
    return grace;
}

function syncZeroOnlineTracker(room) {
    if (!room) {
        return;
    }

    if (getOnlineHumanCount(room) > 0) {
        room.zeroOnlineSince = null;
        return;
    }

    // ติดตามทุกห้องที่ไม่มีคนออนไลน์ ไม่ใช่เฉพาะห้องที่กำลังเล่น/จบเกม —
    // เดิมห้องที่ยังรอเริ่มเกมถูกล้าง zeroOnlineSince ทุกรอบ ทำให้ไม่เคยเข้าเงื่อนไข
    // abandon เลย ห้องร้างจึงค้างอยู่จนกว่าผู้เล่นออฟไลน์จะหมดอายุทีละคน
    if (!room.zeroOnlineSince) {
        room.zeroOnlineSince = nowIso();
    }
}

function isRoomJoinable(room, options = {}) {
    if (!room) {
        return false;
    }

    const existingPlayerIndex = room.players.findIndex(player => player.playerId === options.playerId);
    if (existingPlayerIndex >= 0) {
        return true;
    }

    if (room.players.length >= room.settings.maxPlayers) {
        return false;
    }

    return !isRoomGameInProgress(room) || !!getGameEngine(room.settings.gameMode).allowsLateJoin;
}

function clampMaxPlayers(gameEngine, requestedMaxPlayers, currentPlayers = 0) {
    const minPlayers = Number(gameEngine?.minPlayers || 3);
    const maxPlayers = Number(gameEngine?.maxPlayers || 10);
    const normalizedRequested = Number(requestedMaxPlayers) || Math.max(minPlayers, currentPlayers, 5);
    return Math.max(Math.max(minPlayers, currentPlayers), Math.min(maxPlayers, normalizedRequested));
}

/**
 * สุ่ม Room ID เป็นตัวเลข 6 หลัก (อ่าน/พิมพ์/บอกต่อง่ายกว่า hex เดิม)
 * วนสุ่มจนกว่าจะไม่ชนกับห้องที่มีอยู่ — พื้นที่ 900,000 เลข ชนกันยากมาก
 */
function generateRoomId() {
    let roomId;
    do {
        roomId = String(Math.floor(100000 + Math.random() * 900000));
    } while (rooms.has(roomId));
    return roomId;
}

/** การตั้งค่าห้องทั้งก้อนของเกมหนึ่ง — ใช้ทั้งตอนสร้างห้องและตอนเปลี่ยนเกมในห้องเดิม */
function buildRoomSettings(gameMode, normalizedRoomData) {
    const gameEngine = getGameEngine(gameMode);
    const hasExplicitWerewolfRoles = gameMode === 'werewolf'
        && Array.isArray(normalizedRoomData.werewolfRoles)
        && normalizedRoomData.werewolfRoles.length > 0;
    const werewolfRoles = gameMode === 'werewolf'
        ? (hasExplicitWerewolfRoles && typeof gameEngine.sanitizeRoleSelection === 'function'
            ? gameEngine.sanitizeRoleSelection(normalizedRoomData.werewolfRoles)
            : [])
        : undefined;
    const wolfCount = gameMode === 'werewolf'
        ? (hasExplicitWerewolfRoles
            ? null
            // ไม่ส่ง/ส่ง 0 = อัตโนมัติตามตารางบทแนะนำ · 1–5 = หัวห้องกำหนดเอง
            : (typeof gameEngine.sanitizeWolfCount === 'function'
                ? gameEngine.sanitizeWolfCount(normalizedRoomData.wolfCount)
                : Math.min(Math.max(1, Number(normalizedRoomData.wolfCount) || 2), 3)))
        : null;
    const spyfallVoteMinutes = gameMode === 'spyfall'
        ? Math.min(10, Math.max(0.5, Number(normalizedRoomData.spyfallVoteMinutes) || 1.5))
        : null;

    return {
        gameMode,
        maxPlayers: clampMaxPlayers(gameEngine, normalizedRoomData.maxPlayers, 1),
        roundTime: gameMode === 'werewolf' ? 5 * 60
            : (gameMode === 'insider' ? Math.round(gameEngine.sanitizeRoundMinutes(normalizedRoomData.roundTime) * 60) : (Number(normalizedRoomData.roundTime) || 5) * 60),
        // Insider: กล่องจริงมีจอมบงการทุกรอบ — "อาจไม่มีจอมบงการ" เป็นกติกาเสริม ปิดไว้ก่อน
        traitorOptional: normalizedRoomData.traitorOptional === true,
        dualTraitorMode: normalizedRoomData.dualTraitorMode === true,
        // Insider R7: โหวตก่อนว่าคนทายถูกคือจอมบงการไหม (กติกาจริง) — ปิด = โหวตชี้ตัวรอบเดียว
        insiderGuesserVote: gameMode === 'insider' ? gameEngine.sanitizeGuesserVote(normalizedRoomData.insiderGuesserVote) : undefined,
        spyfallVoteSeconds: spyfallVoteMinutes != null ? Math.round(spyfallVoteMinutes * 60) : 90,
        // Spyfall: จำนวนรอบในแมตช์ (คู่มือแนะนำ 5) · แบบโหวต เอกฉันท์ (คู่มือ) / เสียงข้างมาก
        spyfallRounds: gameMode === 'spyfall' ? gameEngine.sanitizeRounds(normalizedRoomData.spyfallRounds) : undefined,
        spyfallVoteMode: gameMode === 'spyfall' ? gameEngine.sanitizeVoteMode(normalizedRoomData.spyfallVoteMode) : undefined,
        // Mr. White เปิดเป็นค่าเริ่ม (ตามจำนวนบทแนะนำของแอป Undercover) — ปิดได้ในห้อง
        undercoverMrWhite: gameMode === 'undercover' ? normalizedRoomData.undercoverMrWhite !== false : false,
        undercoverCount: gameMode === 'undercover' ? gameEngine.sanitizeUndercoverCount(normalizedRoomData.undercoverCount) : undefined,
        undercoverTieRule: gameMode === 'undercover' ? gameEngine.sanitizeTieRule(normalizedRoomData.undercoverTieRule) : undefined,
        werewolfRoles,
        wolfCount,
        ...(gameMode === 'werewolf' && typeof gameEngine.sanitizeWerewolfSettings === 'function'
            ? gameEngine.sanitizeWerewolfSettings(normalizedRoomData)
            : {}),
        avalonRoles: gameMode === 'avalon' && typeof gameEngine.sanitizeRoleSelection === 'function'
            ? gameEngine.sanitizeRoleSelection(normalizedRoomData.avalonRoles)
            : undefined,
        avalonLady: gameMode === 'avalon' && typeof gameEngine.sanitizeLadySetting === 'function'
            ? gameEngine.sanitizeLadySetting(normalizedRoomData.avalonLady)
            : undefined,
        pokerAnte: Math.max(10, Number(normalizedRoomData.pokerAnte) || 500),
        pokerTableType: normalizedRoomData.pokerTableType === 'cash' ? 'cash' : 'fun',
        pokerThirdCard: gameMode === 'poker4' && normalizedRoomData.pokerThirdCard === 'up' ? 'up' : 'down',
        pokdengRotateDealer: gameMode === 'pokdeng' && normalizedRoomData.pokdengRotateDealer === true,
        pokdengStraights: gameMode === 'pokdeng' ? normalizedRoomData.pokdengStraights !== false : undefined,
        pokdengMustDraw: gameMode === 'pokdeng' ? normalizedRoomData.pokdengMustDraw === true : undefined,
        pokdengMaxBet: gameMode !== 'pokdeng' ? undefined
            : ([100, 200, 500].includes(Number(normalizedRoomData.pokdengMaxBet)) ? Number(normalizedRoomData.pokdengMaxBet) : 500),
        codenamesClueSeconds: gameMode === 'codenames' ? gameEngine.sanitizeClueSeconds(normalizedRoomData.codenamesClueSeconds) : undefined,
        codenamesGuessSeconds: gameMode === 'codenames' ? gameEngine.sanitizeGuessSeconds(normalizedRoomData.codenamesGuessSeconds) : undefined,
        codenamesClueFlag: gameMode === 'codenames' ? gameEngine.sanitizeClueFlag(normalizedRoomData.codenamesClueFlag) : undefined,
        codenamesTeams: gameMode === 'codenames' ? {} : undefined,
        wavelengthLaps: Number(normalizedRoomData.wavelengthLaps) === 2 ? 2 : 1,
        slavePlayMode: gameMode === 'slave' ? gameEngine.sanitizePlayMode(normalizedRoomData.slavePlayMode) : undefined,
        liarPunishment: gameMode === 'liar' ? gameEngine.sanitizePunishment(normalizedRoomData.liarPunishment) : undefined,
        liarDevil: gameMode === 'liar' ? gameEngine.sanitizeDevil(normalizedRoomData.liarDevil) : undefined,
        wavelengthMode: gameMode === 'wavelength' ? sanitizeWavelengthMode(normalizedRoomData.wavelengthMode) : undefined,
        partyKind: gameMode === 'party' ? sanitizePartySetting('partyKind', normalizedRoomData.partyKind) : undefined,
        partyLevel: gameMode === 'party' ? sanitizePartySetting('partyLevel', normalizedRoomData.partyLevel) : undefined,
        partyPenalty: gameMode === 'party' ? sanitizePartySetting('partyPenalty', normalizedRoomData.partyPenalty) : undefined,
        mysteryDiscussMinutes: gameMode === 'mystery' ? sanitizeMysteryDiscussMinutes(normalizedRoomData.mysteryDiscussMinutes) : undefined,
        ...(gameMode === 'drawguess' ? sanitizeDrawGuessSettings(normalizedRoomData) : {}),
        colorcardsTurnSeconds: gameMode !== 'colorcards' ? undefined
            : ([15, 20, 30].includes(Number(normalizedRoomData.colorcardsTurnSeconds)) ? Number(normalizedRoomData.colorcardsTurnSeconds) : 20),
        colorcardsTarget: gameMode !== 'colorcards' ? undefined
            : ([0, 300, 500].includes(Number(normalizedRoomData.colorcardsTarget)) ? Number(normalizedRoomData.colorcardsTarget) : 0),
        colorcardsStacking: gameMode === 'colorcards' && normalizedRoomData.colorcardsStacking === true,
        colorcardsMulti: gameMode === 'colorcards' ? normalizedRoomData.colorcardsMulti !== false : undefined,
        setthiMinutes: gameMode === 'setthi' ? gameEngine.sanitizeMinutes(normalizedRoomData.setthiMinutes) : undefined,
        // สกิล 🪙 ในห้องนี้ (ค่าเริ่ม = เปิด · ส่ง false มาเท่านั้นถึงปิด)
        setthiSkills: gameMode === 'setthi' ? normalizedRoomData.setthiSkills !== false : undefined,
        coupActionSeconds: gameMode === 'coup' ? gameEngine.sanitizeActionSeconds(normalizedRoomData.coupActionSeconds) : undefined,
        ...roomLock(normalizedRoomData.locked, normalizedRoomData.password),
        tableMode: normalizeTableMode(normalizedRoomData.tableMode)
    };
}

/**
 * สร้างห้องใหม่
 */
function createRoom(roomData, creatorPlayerId) {
    const named = { ...(roomData || {}), name: cleanRoomName(roomData?.name) };
    const requested = { ...named, gameMode: inferGameModeFromRoomData(named) };
    const normalizedRoomData = gameSettingsManager.applyCreateRoomDefaults(requested);
    const roomId = generateRoomId();
    const creator = playerManager.getPlayer(creatorPlayerId);
    const gameMode = inferGameModeFromRoomData(normalizedRoomData);
    const gameEngine = getGameEngine(gameMode);

    if (!creator) {
        throw new Error('Creator player not found');
    }

    const room = {
        roomId,
        name: normalizedRoomData.name || `ห้อง ${roomId}`,
        players: [], // Array of { playerId, playerName, color, socketId, permission }
        admin: creatorPlayerId, // playerId ของ admin
        settings: buildRoomSettings(gameMode, normalizedRoomData),
        gameState: gameEngine.createInitialState(),
        chatHistory: [],
        rejoinableGamePlayers: new Map(),
        createdAt: new Date().toISOString()
    };

    // ปริศนาฆาตกรรม: state ห้องรอต้องเห็นเวลาคุยที่ตั้งตอนสร้างห้อง
    if (gameMode === 'mystery') room.gameState = gameEngine.resetRoomGame(room);
    rooms.set(roomId, room);
    
    // เพิ่มผู้สร้างเป็นผู้เล่นคนแรก
    joinRoom(roomId, creatorPlayerId, null, room.settings.password);
    flushPersistRooms({ force: false }); // ห้องใหม่เท่านั้นที่เปลี่ยน
    
    return room;
}

/** ที่นั่งในเกมของคนหนึ่งคน (โหมดที่ไม่มี createPlayerState ใช้รูปแบบกลาง) */
function createGameStatePlayer(room, player, socketId) {
    const gameEngine = getGameEngine(room.settings.gameMode);
    const isAdmin = player.playerId === room.admin;
    if (typeof gameEngine.createPlayerState === 'function') {
        return gameEngine.createPlayerState(player, { socketId, isAdmin });
    }
    return {
        playerId: player.playerId,
        name: player.playerName,
        playerName: player.playerName,
        color: player.color,
        avatar: player.avatar || '👤',
        avatarFrame: player.avatarFrame || 'none',
        ...avatarImageField(player),
        socketId,
        permission: isAdmin ? 'admin' : null
    };
}

/** เช็กก่อนแตะอะไรในห้อง: เปลี่ยนไม่ได้ = throw พร้อมเหตุผล */
function assertCanChangeRoomGame(roomId, adminPlayerId, requestedMode) {
    const room = getMappedRoom(roomId);
    if (!room) throw new Error('ห้องไม่มีอยู่แล้ว');
    if (room.admin !== adminPlayerId) throw new Error('หัวห้องเท่านั้นที่เปลี่ยนเกมได้');
    if (!getAvailableGameModes().some(mode => mode.id === requestedMode)) throw new Error('ไม่พบเกมนี้');
    if (isRoomGameInProgress(room) || room.gameStarting) throw new Error('เกมกำลังเล่นอยู่ จบก่อนแล้วค่อยเปลี่ยน');
    const gameEngine = getGameEngine(requestedMode);
    const seatCap = Number(gameEngine.maxPlayers || 10);
    const humans = getHumanPlayers(room).length;
    if (humans > seatCap) throw new Error(`เกมนี้เล่นได้ไม่เกิน ${seatCap} คน ตอนนี้มี ${humans} คน`);
    return { room, gameMode: requestedMode, gameEngine, seatCap };
}

/**
 * เปลี่ยนเกมในห้องเดิม — เลขห้อง/ลิงก์/คน/แชท/รหัสผ่านเหมือนเดิม การตั้งค่าเกมเริ่มใหม่ตามเกมที่เลือก
 * ชื่อห้องที่ระบบตั้งให้เปลี่ยนตามเกม (ชื่อที่หัวห้องตั้งเองไม่แตะ) — ต้องเปลี่ยน ไม่งั้น repairRoomGameMode เดาเกมเดิมจากชื่อ
 */
function changeRoomGame(roomId, adminPlayerId, requestedMode) {
    const { room, gameMode, gameEngine, seatCap } = assertCanChangeRoomGame(roomId, adminPlayerId, requestedMode);
    if (gameMode === room.settings.gameMode) return room;

    // บอทเกินที่นั่งของเกมใหม่ — เอาตัวที่มาทีหลังออก คนจริงอยู่ครบ
    while (room.players.length > seatCap) {
        let last = room.players.length - 1;
        while (isHumanPlayer(room.players[last])) last -= 1;
        room.players.splice(last, 1);
    }

    const normalized = gameSettingsManager.applyCreateRoomDefaults({ gameMode });
    const settings = buildRoomSettings(gameMode, normalized);
    settings.maxPlayers = clampMaxPlayers(gameEngine, normalized.maxPlayers, room.players.length);
    ['locked', 'password', 'tableMode'].forEach(key => { settings[key] = room.settings[key]; });
    room.settings = settings;
    if (isAutoRoomName(room.name)) room.name = DEFAULT_ROOM_NAMES[gameMode] || gameEngine.label;

    room.gameState = gameEngine.createInitialState();
    room.gameState.players = room.players.map(roomPlayer =>
        createGameStatePlayer(room, playerManager.getPlayer(roomPlayer.playerId) || roomPlayer, roomPlayer.socketId));
    if (Array.isArray(room.gameState.alivePlayerIds)) {
        room.gameState.alivePlayerIds = room.players.map(player => player.playerId);
    }
    if (gameMode === 'mystery') room.gameState = gameEngine.resetRoomGame(room);
    if (gameMode === 'codenames') {
        room.players.filter(player => !isHumanPlayer(player)).forEach(bot => gameEngine.assignBotSeat(room, bot.playerId));
    }
    room.rejoinableGamePlayers = new Map();
    schedulePersistRooms();
    return room;
}

/**
 * เข้าห้อง
 */
function joinRoom(roomId, playerId, socketId = null, password = null, options = {}) {
    roomId = normalizeRoomId(roomId);
    const room = getMappedRoom(roomId);
    if (!room) {
        throw new Error('ไม่พบห้องนี้ ห้องอาจปิดไปแล้ว');
    }

    const player = playerManager.getPlayer(playerId);
    const gameEngine = getGameEngine(room.settings.gameMode);
    if (!player) {
        throw new Error('Player not found');
    }

    // ตรวจสอบว่าผู้เล่นอยู่ในห้องนี้แล้วหรือยัง (reconnect)
    const existingPlayerIndex = room.players.findIndex(p => p.playerId === playerId);
    const isReconnecting = existingPlayerIndex >= 0;
    const rejoinableGamePlayer = room.rejoinableGamePlayers instanceof Map
        ? room.rejoinableGamePlayers.get(playerId)
        : null;
    
    // คนที่นั่งอยู่แล้ว (reconnect) เข้าได้เลย นอกนั้นต้องผ่านทุกข้อ
    if (!isReconnecting) {
        // แอดมินเว็บเข้าได้ทุกห้อง
        if (!options.bypassLock) {
            if (isKicked(room, playerId)) throw new Error('หัวห้องเตะคุณออกจากห้องนี้ จะกลับเข้าได้เมื่อหัวห้องกดให้กลับ');
            if (!passwordFits(room, password)) throw new Error('รหัสห้องไม่ถูก');
        }

        const currentPlayerCount = room.players.length;
        if (currentPlayerCount >= room.settings.maxPlayers) {
            throw new Error('ห้องเต็มแล้ว');
        }

        // บางโหมด (คลื่นความคิด) รับคนเข้ากลางเกมได้ — engine เป็นคนพาเข้าร่วมรอบหน้า
        if (isRoomGameInProgress(room) && !rejoinableGamePlayer && !gameEngine.allowsLateJoin) {
            throw new Error('เกมกำลังดำเนินอยู่ ไม่สามารถเข้าร่วมได้');
        }
    }
    if (existingPlayerIndex >= 0) {
        // อัปเดต socketId ถ้ามี
        if (socketId) {
            room.players[existingPlayerIndex].socketId = socketId;
            room.players[existingPlayerIndex].lastActiveAt = nowIso();
            room.players[existingPlayerIndex].disconnectedAt = null;
        }
        setAvatarImage(room.players[existingPlayerIndex], player.avatarImage);
        if (!isBotPlayerId(playerId)) {
            leavePlayerFromOtherRooms(playerId, room.roomId);
        }
        syncZeroOnlineTracker(room);
        return room;
    }

    // เพิ่มผู้เล่นใหม่
    room.players.push({
        playerId: player.playerId,
        playerName: player.playerName,
        color: player.color,
        avatar: player.avatar || '👤',
        avatarFrame: player.avatarFrame || 'none',
        ...avatarImageField(player),
        socketId: socketId,
        permission: playerId === room.admin ? 'admin' : null,
        joinedAt: nowIso(),
        lastActiveAt: nowIso(),
        disconnectedAt: socketId ? null : nowIso()
    });

    // เพิ่มใน gameState.players ด้วย (สำหรับเกม)
    // Bug #5 Fix: เพิ่ม socketId เพื่อใช้เช็คว่า online หรือไม่
    if (rejoinableGamePlayer && isRoomGameActive(room)) {
        const rejoined = {
            ...rejoinableGamePlayer,
            name: player.playerName,
            color: player.color,
            avatar: player.avatar || '👤',
            avatarFrame: player.avatarFrame || 'none',
            socketId,
            permission: playerId === room.admin ? 'admin' : null
        };
        setAvatarImage(rejoined, player.avatarImage);
        room.gameState.players.push(rejoined);
        room.rejoinableGamePlayers.delete(playerId);
    } else {
        if (!room.gameState) {
            room.gameState = typeof gameEngine.createInitialState === 'function'
                ? gameEngine.createInitialState()
                : { players: [] };
        }
        if (!Array.isArray(room.gameState.players)) {
            room.gameState.players = [];
        }
        room.gameState.players.push(createGameStatePlayer(room, player, socketId));
    }

    if (Array.isArray(room.gameState.alivePlayerIds)) {
        room.gameState.alivePlayerIds = room.players.map(existingPlayer => existingPlayer.playerId);
    }

    if (!isBotPlayerId(playerId)) {
        leavePlayerFromOtherRooms(playerId, room.roomId);
    }

    syncZeroOnlineTracker(room);
    schedulePersistRooms();
    return room;
}

/**
 * ผู้เล่น disconnect (แค่เคลียร์ socketId ไม่ลบออกจากห้อง)
 * ใช้เมื่อ socket disconnect เพื่อรอให้ผู้เล่น reconnect
 * Bug #5 Fix: อัปเดตทั้งใน room.players และ room.gameState.players
 */
function disconnectPlayer(roomId, playerId) {
    const room = getMappedRoom(roomId);
    if (!room) {
        return null;
    }

    const playerIndex = room.players.findIndex(p => p.playerId === playerId);
    if (playerIndex < 0) {
        return null;
    }

    // แค่เคลียร์ socketId ไม่ลบผู้เล่นออก
    room.players[playerIndex].socketId = null;
    room.players[playerIndex].disconnectedAt = nowIso();

    // Bug #5 Fix: อัปเดตใน gameState.players ด้วย
    const gameStatePlayer = room.gameState.players.find(p => p.playerId === playerId);
    if (gameStatePlayer) {
        gameStatePlayer.socketId = null;
    }

    syncZeroOnlineTracker(room);
    schedulePersistRooms();
    return room;
}

/**
 * ออกจากห้อง (ลบผู้เล่นออกจริงๆ)
 */
function leaveRoom(roomId, playerId) {
    const room = getMappedRoom(roomId);
    if (!room) {
        return null;
    }

    const playerIndex = room.players.findIndex(p => p.playerId === playerId);
    if (playerIndex < 0) {
        if (closeBotOnlyRoom(room)) return null;
        return null;
    }

    const wasAdmin = room.admin === playerId;
    
    const wasGameActive = isRoomGameActive(room);
    const roomPlayer = room.players[playerIndex];

    // ลบผู้เล่นออก
    room.players.splice(playerIndex, 1);
    
    // ลบออกจาก gameState.players ด้วย
    // engine ที่ประกาศ keepSeatOnLeave (เช่น ไพ่โกหก, ป๊อกเด้ง) ใช้ gameState.players เป็นลำดับตา —
    // ระหว่างเล่นเก็บที่นั่งไว้ให้ engine.handlePlayerLeft ทำเครื่องหมายออก/ส่งตาต่อเอง
    // (ถ้าลบตรงนี้ engine จะหาคนออกไม่เจอ แล้วตาค้างที่คนที่ไม่อยู่แล้ว)
    const keepSeatForEngine = wasGameActive && getGameEngine(room.settings?.gameMode)?.keepSeatOnLeave === true;
    const gameStatePlayerIndex = room.gameState.players.findIndex(p => p.playerId === playerId);
    if (gameStatePlayerIndex >= 0 && !keepSeatForEngine) {
        // ช่วง transition หลัง start อาจยังไม่ถูกนับเป็น in-progress ทั้งที่แจก role แล้ว
        // เก็บ snapshot เมื่อมี role ด้วย เพื่อให้ explicit leave/rejoin ไม่ทำ role หายจาก race นี้
        const gameStatePlayer = room.gameState.players[gameStatePlayerIndex];
        const hasAssignedGameRole = !!(gameStatePlayer.role || gameStatePlayer.roleInfo);
        if (wasGameActive || hasAssignedGameRole) {
            if (!(room.rejoinableGamePlayers instanceof Map)) {
                room.rejoinableGamePlayers = new Map();
            }

            room.rejoinableGamePlayers.set(playerId, {
                ...gameStatePlayer,
                socketId: null,
                permission: wasAdmin ? null : room.gameState.players[gameStatePlayerIndex].permission,
                leftAt: nowIso(),
                lastKnownRoomProfile: roomPlayer ? {
                    playerName: roomPlayer.playerName,
                    color: roomPlayer.color,
                    avatar: roomPlayer.avatar || '👤',
                    avatarFrame: roomPlayer.avatarFrame || 'none',
                    ...avatarImageField(roomPlayer)
                } : null
            });
        }

        room.gameState.players.splice(gameStatePlayerIndex, 1);
    }

    // บอทมี socket ปลอม — คนสุดท้ายออกแล้วต้องลบห้องทันที ไม่งั้นค้างในลิสต์
    if (closeBotOnlyRoom(room)) {
        return null;
    }
    if (getHumanPlayers(room).length === 0) {
        room.zeroOnlineSince = room.zeroOnlineSince || nowIso();
        schedulePersistRooms();
        return null;
    }

    // ถ้า admin ออก ให้โอนสิทธิให้คนจริงคนแรก ไม่โอนให้บอท
    if (wasAdmin && room.players.length > 0) {
        const nextAdminPlayer = getHumanPlayers(room)[0] || room.players[0];
        const newAdmin = nextAdminPlayer.playerId;
        room.admin = newAdmin;
        nextAdminPlayer.permission = 'admin';
        
        // อัปเดตใน gameState ด้วย
        const newAdminGameState = room.gameState.players.find(p => p.playerId === newAdmin);
        if (newAdminGameState) {
            newAdminGameState.permission = 'admin';
        }
    }

    // ถ้าไม่มีผู้เล่นแล้ว อย่าลบห้องทันที
    // create → navigate / disconnect ช่วงสั้นๆ เคยทำให้ room_not_found
    // เก็บเปล่าไว้ให้ grace แล้วให้ sweep ลบ
    if (room.players.length === 0) {
        room.zeroOnlineSince = room.zeroOnlineSince || nowIso();
        schedulePersistRooms();
        return null;
    }

    syncZeroOnlineTracker(room);
    schedulePersistRooms();
    return room;
}

const KICKED_MAX = 50;
const isKicked = (room, playerId) => (room.kicked || []).some(player => player.playerId === playerId);
const passwordFits = (room, password) => !room.settings.locked || room.settings.password === password;

/**
 * เตะผู้เล่น (สิทธิ์ของคนสั่งเช็คมาแล้ว) → ห้องที่เหลือ หรือ null ถ้าไม่มีคนจริงเหลือ
 * คนที่ยังออนไลน์อยู่กลับเข้าเองไม่ได้จนกว่าหัวห้องจะให้กลับ · ที่นั่งของคนที่หลุดไปแล้ว = แค่เก็บที่ กลับมาเองได้
 */
function kickPlayer(roomId, targetPlayerId) {
    const room = getMappedRoom(roomId);
    const seat = room?.players.find(player => player.playerId === targetPlayerId);
    if (!seat) {
        throw new Error('ไม่พบผู้เล่นในห้อง');
    }

    const remaining = leaveRoom(roomId, targetPlayerId);
    if (room.rejoinableGamePlayers instanceof Map) {
        room.rejoinableGamePlayers.delete(targetPlayerId);
    }
    if (seat.socketId && !isBotPlayerId(targetPlayerId)) {
        room.kicked = [...(room.kicked || []), { playerId: targetPlayerId, playerName: seat.playerName }].slice(-KICKED_MAX);
    }
    return remaining;
}

/** ให้คนที่เคยเตะกลับเข้าห้องได้ → คนนั้น หรือ null ถ้าไม่ได้ถูกเตะอยู่ */
function allowKickedPlayer(room, playerId) {
    const player = (room.kicked || []).find(entry => entry.playerId === playerId);
    if (!player) return null;
    room.kicked = room.kicked.filter(entry => entry !== player);
    schedulePersistRooms();
    return player;
}

/**
 * โอนสิทธิ admin
 */
function transferAdmin(roomId, currentAdminId, newAdminPlayerId) {
    const room = getMappedRoom(roomId);
    if (!room) {
        throw new Error('Room not found');
    }

    // ตรวจสอบสิทธิ admin ปัจจุบัน
    if (room.admin !== currentAdminId) {
        throw new Error('Only current admin can transfer admin');
    }

    // ตรวจสอบว่าผู้เล่นใหม่อยู่ในห้องนี้
    const newAdminPlayer = room.players.find(p => p.playerId === newAdminPlayerId);
    if (!newAdminPlayer) {
        throw new Error('New admin not in room');
    }
    if (isBotPlayerId(newAdminPlayerId)) {
        throw new Error('บอทเป็นหัวห้องไม่ได้');
    }

    // อัปเดต admin
    const oldAdminPlayer = room.players.find(p => p.playerId === currentAdminId);
    if (oldAdminPlayer) {
        oldAdminPlayer.permission = null;
    }

    room.admin = newAdminPlayerId;
    newAdminPlayer.permission = 'admin';

    // อัปเดตใน gameState ด้วย
    const oldAdminGameState = room.gameState.players.find(p => p.playerId === currentAdminId);
    if (oldAdminGameState) {
        oldAdminGameState.permission = null;
    }

    const newAdminGameState = room.gameState.players.find(p => p.playerId === newAdminPlayerId);
    if (newAdminGameState) {
        newAdminGameState.permission = 'admin';
    }

    return room;
}

/**
 * อัปเดตการตั้งค่าห้อง
 */
function updateRoom(roomId, adminPlayerId, updates) {
    const room = getMappedRoom(roomId);
    if (!room) {
        throw new Error('Room not found');
    }

    // ตรวจสอบสิทธิ admin
    if (room.admin !== adminPlayerId) {
        throw new Error('Only admin can update room');
    }

    // บอทบนโต๊ะเงินจริง = ชิปงอกจากอากาศ แล้วไหลเข้ากระเป๋าคนที่ชนะบอท
    // เช็คก่อนแก้อะไรทั้งนั้น จะได้ไม่เหลือการตั้งค่าครึ่งๆ กลางๆ
    if (updates.pokerTableType === 'cash' && room.players.some(p => String(p.playerId || '').startsWith('bot_'))) {
        throw new Error('โต๊ะเงินจริงใส่บอทไม่ได้ — เอาบอทออกก่อน');
    }
    // สายลับคำใบ้: กลางเกมห้ามแก้ห้อง — callback ของ updateRoom ส่ง room ทั้งก้อน (มีกุญแจกระดาน) กลับไปหาหัวห้อง
    // วาดแล้วทาย: เหมือนกัน — room ที่ส่งกลับมีคำที่กำลังวาด (gameState.word) และหัวห้องเป็นคนทายด้วย
    if ((room.settings.gameMode === 'codenames' || room.settings.gameMode === 'drawguess') && isRoomGameInProgress(room)) {
        throw new Error('เกมกำลังเล่นอยู่ แก้ห้องไม่ได้');
    }

    if (room.settings.gameMode === 'slave' && updates.slavePlayMode !== undefined
        && (isRoomGameInProgress(room) || room.gameState.nextMatchAt)) {
        throw new Error('เปลี่ยนโหมดได้ในห้องรอ');
    }
    // อัปเดตชื่อห้อง
    if (updates.name !== undefined) {
        room.name = cleanRoomName(updates.name) || room.name;
    }

    // อัปเดต settings
    if (updates.maxPlayers !== undefined) {
        const gameEngine = getGameEngine(room.settings.gameMode);
        room.settings.maxPlayers = clampMaxPlayers(gameEngine, updates.maxPlayers, room.players.length);
    }

    if (updates.roundTime !== undefined && room.settings.gameMode !== 'werewolf') {
        // แปลงนาทีเป็นวินาที — เดิมคูณตรงๆ (ส่ง string/ติดลบ/ล้านนาทีมาได้)
        if (room.settings.gameMode === 'insider') {
            room.settings.roundTime = Math.round(getGameEngine('insider').sanitizeRoundMinutes(updates.roundTime) * 60);
        } else if (Number.isFinite(Number(updates.roundTime)) && Number(updates.roundTime) > 0) {
            room.settings.roundTime = Math.min(60, Number(updates.roundTime)) * 60;
        }
    }

    if (updates.traitorOptional !== undefined) {
        room.settings.traitorOptional = updates.traitorOptional === true;
    }

    if (updates.insiderGuesserVote !== undefined && room.settings.gameMode === 'insider') {
        room.settings.insiderGuesserVote = getGameEngine('insider').sanitizeGuesserVote(updates.insiderGuesserVote);
    }
    
    // อัปเดตโหมด 2 จอมบงการ (ต้องมีผู้เล่น 5+ คนถึงจะเปิดได้)
    if (updates.dualTraitorMode !== undefined) {
        room.settings.dualTraitorMode = updates.dualTraitorMode === true && room.players.length >= 5;
    }

    if (updates.avalonRoles !== undefined && room.settings.gameMode === 'avalon') {
        const avalonEngine = getGameEngine('avalon');
        room.settings.avalonRoles = avalonEngine.sanitizeRoleSelection(updates.avalonRoles);
    }

    if (updates.avalonLady !== undefined && room.settings.gameMode === 'avalon') {
        room.settings.avalonLady = getGameEngine('avalon').sanitizeLadySetting(updates.avalonLady);
    }

    if (room.settings.gameMode === 'undercover') {
        const undercoverEngine = getGameEngine('undercover');
        if (updates.undercoverMrWhite !== undefined) room.settings.undercoverMrWhite = updates.undercoverMrWhite === true;
        if (updates.undercoverCount !== undefined) room.settings.undercoverCount = undercoverEngine.sanitizeUndercoverCount(updates.undercoverCount);
        if (updates.undercoverTieRule !== undefined) room.settings.undercoverTieRule = undercoverEngine.sanitizeTieRule(updates.undercoverTieRule);
    }

    if (updates.pokerTableType !== undefined) {
        room.settings.pokerTableType = updates.pokerTableType === 'cash' ? 'cash' : 'fun';
    }
    if (updates.pokerAnte !== undefined) {
        room.settings.pokerAnte = Math.max(10, Number(updates.pokerAnte) || 500);
    }
    if (updates.pokerThirdCard !== undefined) {
        room.settings.pokerThirdCard = updates.pokerThirdCard === 'up' ? 'up' : 'down';
    }
    // ระหว่างเล่น แบบเจ้ามือเปลี่ยนผ่านปุ่มในโต๊ะ (ก่อนแจกมือแรก) เท่านั้น
    if (updates.pokdengRotateDealer !== undefined && !(room.settings.gameMode === 'pokdeng' && isRoomGameInProgress(room))) {
        room.settings.pokdengRotateDealer = updates.pokdengRotateDealer === true;
    }
    // กติกาโต๊ะป๊อกเด้ง — เปลี่ยนได้ตอนอยู่ห้องรอเท่านั้น (เกมอ่านค่าตอนเปิดโต๊ะ)
    if (room.settings.gameMode === 'pokdeng' && !isRoomGameInProgress(room)) {
        if (updates.pokdengStraights !== undefined) room.settings.pokdengStraights = updates.pokdengStraights !== false;
        if (updates.pokdengMustDraw !== undefined) room.settings.pokdengMustDraw = updates.pokdengMustDraw === true;
        if ([100, 200, 500].includes(Number(updates.pokdengMaxBet))) room.settings.pokdengMaxBet = Number(updates.pokdengMaxBet);
    }
    if (room.settings.gameMode === 'codenames') {
        const codenamesEngine = getGameEngine('codenames');
        if (updates.codenamesClueSeconds !== undefined) room.settings.codenamesClueSeconds = codenamesEngine.sanitizeClueSeconds(updates.codenamesClueSeconds);
        if (updates.codenamesGuessSeconds !== undefined) room.settings.codenamesGuessSeconds = codenamesEngine.sanitizeGuessSeconds(updates.codenamesGuessSeconds);
        if (updates.codenamesClueFlag !== undefined) room.settings.codenamesClueFlag = codenamesEngine.sanitizeClueFlag(updates.codenamesClueFlag);
    }
    if (updates.wavelengthLaps !== undefined) {
        room.settings.wavelengthLaps = Number(updates.wavelengthLaps) === 2 ? 2 : 1;
    }
    // ไพ่โกหก: แบบลงโทษ (ปืน/หัวใจ) + ไพ่ปีศาจ — เปลี่ยนได้ตอนอยู่ห้องรอ เกมอ่านค่าตอนเริ่ม
    if (room.settings.gameMode === 'liar' && !isRoomGameInProgress(room)) {
        const liarEngine = getGameEngine('liar');
        if (updates.liarPunishment !== undefined) room.settings.liarPunishment = liarEngine.sanitizePunishment(updates.liarPunishment);
        if (updates.liarDevil !== undefined) room.settings.liarDevil = liarEngine.sanitizeDevil(updates.liarDevil);
    }
    if (updates.wavelengthMode !== undefined && room.settings.gameMode === 'wavelength' && !isRoomGameInProgress(room)) {
        room.settings.wavelengthMode = sanitizeWavelengthMode(updates.wavelengthMode);
    }
    ['partyKind', 'partyLevel', 'partyPenalty'].forEach(key => {
        if (updates[key] !== undefined && room.settings.gameMode === 'party' && !isRoomGameInProgress(room)) room.settings[key] = sanitizePartySetting(key, updates[key]);
    });
    if (updates.mysteryDiscussMinutes !== undefined && room.settings.gameMode === 'mystery' && !isRoomGameInProgress(room)) {
        room.settings.mysteryDiscussMinutes = sanitizeMysteryDiscussMinutes(updates.mysteryDiscussMinutes);
        if (room.gameState && room.gameState.mode === 'mystery') room.gameState.discussMinutes = room.settings.mysteryDiscussMinutes;
    }
    if (room.settings.gameMode === 'drawguess'
        && DRAWGUESS_SETTING_KEYS.some(key => updates[key] !== undefined)) {
        Object.assign(room.settings, sanitizeDrawGuessSettings({ ...room.settings, ...updates }));
    }
    if (room.settings.gameMode === 'slave' && updates.slavePlayMode !== undefined) {
        room.settings.slavePlayMode = getGameEngine('slave').sanitizePlayMode(updates.slavePlayMode);
    }
    if (room.settings.gameMode === 'colorcards' && !isRoomGameInProgress(room)) {
        if ([15, 20, 30].includes(Number(updates.colorcardsTurnSeconds))) room.settings.colorcardsTurnSeconds = Number(updates.colorcardsTurnSeconds);
        if ([0, 300, 500].includes(Number(updates.colorcardsTarget))) room.settings.colorcardsTarget = Number(updates.colorcardsTarget);
        if (updates.colorcardsStacking !== undefined) room.settings.colorcardsStacking = updates.colorcardsStacking === true;
        if (updates.colorcardsMulti !== undefined) room.settings.colorcardsMulti = updates.colorcardsMulti === true;
    }
    if (room.settings.gameMode === 'coup' && !isRoomGameInProgress(room) && updates.coupActionSeconds !== undefined) {
        room.settings.coupActionSeconds = getGameEngine('coup').sanitizeActionSeconds(updates.coupActionSeconds);
    }
    // กติกา Spyfall — เปลี่ยนได้ตอนอยู่ห้องรอเท่านั้น (เกมอ่านค่าตอนเริ่มแมตช์)
    if (room.settings.gameMode === 'spyfall' && !isRoomGameInProgress(room)) {
        const spyfallEngine = getGameEngine('spyfall');
        if (updates.spyfallRounds !== undefined) room.settings.spyfallRounds = spyfallEngine.sanitizeRounds(updates.spyfallRounds);
        if (updates.spyfallVoteMode !== undefined) room.settings.spyfallVoteMode = spyfallEngine.sanitizeVoteMode(updates.spyfallVoteMode);
    }
    if (room.settings.gameMode === 'setthi' && !isRoomGameInProgress(room) && updates.setthiMinutes !== undefined) {
        room.settings.setthiMinutes = getGameEngine('setthi').sanitizeMinutes(updates.setthiMinutes);
    }
    if (room.settings.gameMode === 'setthi' && !isRoomGameInProgress(room) && typeof updates.setthiSkills === 'boolean') {
        room.settings.setthiSkills = updates.setthiSkills;
    }

    if (updates.locked !== undefined) {
        Object.assign(room.settings, roomLock(updates.locked, updates.password));
    }

    if (updates.tableMode !== undefined) {
        room.settings.tableMode = normalizeTableMode(updates.tableMode);
    }

    if (room.settings.gameMode === 'werewolf') {
        const gameEngine = getGameEngine(room.settings.gameMode);
        const hasExplicitWerewolfRoles = Array.isArray(updates.werewolfRoles) && updates.werewolfRoles.length > 0;
        // เวลาแต่ละช่วง + คนตายเห็นบท: แก้ได้ก่อนเริ่มเกมเท่านั้น
        if (typeof gameEngine.sanitizeWerewolfSettings === 'function' && !isRoomGameInProgress(room)) {
            Object.assign(room.settings, gameEngine.sanitizeWerewolfSettings(updates, room.settings));
        }
        // แพตช์เฉพาะเวลา (จากหน้าห้องรอ) ห้ามล้างบทที่เลือกไว้
        const touchesRoles = updates.werewolfRoles !== undefined || updates.wolfCount !== undefined;

        if (!touchesRoles) {
            // keep current role selection
        } else if (hasExplicitWerewolfRoles) {
            room.settings.werewolfRoles = typeof gameEngine.sanitizeRoleSelection === 'function'
                ? gameEngine.sanitizeRoleSelection(updates.werewolfRoles)
                : updates.werewolfRoles;
            room.settings.wolfCount = null;
        } else {
            room.settings.werewolfRoles = [];
            if (updates.wolfCount !== undefined) {
                const wc = Number(updates.wolfCount) || 0;
                const maxWolves = Number(gameEngine.MAX_WOLF_COUNT || 3);
                room.settings.wolfCount = (Number.isInteger(wc) && wc >= 1 && wc <= maxWolves) ? wc : null;
            }
        }
    }

    if (room.settings.gameMode === 'werewolf') {
        const gameEngine = getGameEngine(room.settings.gameMode);
        if (typeof gameEngine.getRolePlan === 'function') {
            room.gameState.rolePlan = gameEngine.getRolePlan(room.players.length, room.settings);
        }
    }

    return room;
}

/**
 * ดึงข้อมูลห้อง
 */
function getRoom(roomId) {
    return getMappedRoom(roomId);
}

/**
 * ดึงรายการห้องทั้งหมด (สำหรับ Room List)
 */
function getAllRooms() {
    const list = [];
    let repaired = false;
    forEachRoom(room => {
        if (closeBotOnlyRoom(room)) {
            repaired = true;
            return;
        }
        if (getHumanPlayers(room).length === 0) return;
        if (repairRoomGameMode(room)) repaired = true;

        const gameEngine = getGameEngine(room.settings.gameMode);
        const onlineCount = getOnlinePlayerCount(room);
        const gameStatus = getRoomGameStatusLabel(room);
        const isStuck = gameStatus === 'playing' && onlineCount === 0;

        list.push({
            roomId: room.roomId,
            name: room.name,
            playerCount: room.players.length,
            onlineCount,
            totalPlayerCount: room.players.length,
            maxPlayers: room.settings.maxPlayers,
            locked: room.settings.locked,
            admin: room.admin,
            gameMode: room.settings.gameMode,
            gameModeLabel: gameEngine.label,
            gameStatus,
            isJoinable: isRoomJoinable(room),
            isStuck,
            settings: {
                gameMode: room.settings.gameMode,
                dualTraitorMode: room.settings.dualTraitorMode || false,
                tableMode: normalizeTableMode(room.settings.tableMode)
            }
        });
    }, '[ห้อง] แสดงในรายชื่อห้องไม่ได้');
    if (repaired) schedulePersistRooms();
    return list;
}

/**
 * อัปเดต socketId ของผู้เล่น (เมื่อ reconnect)
 * อัปเดตทั้งใน room.players และ room.gameState.players
 */
function updatePlayerSocketId(roomId, playerId, socketId) {
    const room = getMappedRoom(roomId);
    if (!room) {
        return null;
    }

    // อัปเดตใน room.players
    const player = room.players.find(p => p.playerId === playerId);
    if (player) {
        player.socketId = socketId;
        player.lastActiveAt = nowIso();
        player.disconnectedAt = socketId ? null : (player.disconnectedAt || nowIso());
    }

    // Bug #5 Fix: อัปเดตใน gameState.players ด้วย
    const gameStatePlayer = room.gameState.players.find(p => p.playerId === playerId);
    if (gameStatePlayer) {
        gameStatePlayer.socketId = socketId;
    }

    syncZeroOnlineTracker(room);
    return room;
}

function markPlayerActive(roomId, playerId) {
    const room = getMappedRoom(roomId);
    if (!room) {
        return null;
    }

    const player = room.players.find(p => p.playerId === playerId);
    if (player) {
        player.lastActiveAt = nowIso();
        if (player.socketId) {
            player.disconnectedAt = null;
        }
    }

    return room;
}

// avatarImage มีเฉพาะคนที่เปิดใช้รูป Google — ไม่มีก็ลบ key ทิ้ง payload จะได้ไม่พก null ไปทุกที่
function setAvatarImage(target, avatarImage) {
    if (!target) return;
    if (avatarImage && !isBotPlayerId(target.playerId)) {
        target.avatarImage = avatarImage;
    } else {
        delete target.avatarImage;
    }
}

// บางเกมเก็บก๊อปปี้ข้อมูลผู้เล่นไว้ในโครงสร้างของตัวเอง (ที่นั่ง, roster, ledger)
// เดินหา object ที่เป็นของผู้เล่นคนนี้ (playerId ตรง + มี avatarFrame) แล้วอัปเดตรูปให้ด้วย
// จำกัดความลึก — gameState ไม่ลึก และกันวนลูป
function syncAvatarImageDeep(node, playerId, avatarImage, depth = 0, seen = new Set()) {
    if (!node || typeof node !== 'object' || depth > 5 || seen.has(node)) return;
    seen.add(node);
    if (node.playerId === playerId && 'avatarFrame' in node) setAvatarImage(node, avatarImage);
    const children = node instanceof Map ? node.values() : (Array.isArray(node) ? node : Object.values(node));
    for (const child of children) {
        if (child && typeof child === 'object') syncAvatarImageDeep(child, playerId, avatarImage, depth + 1, seen);
    }
}

function syncPlayerProfile(playerId, updates = {}) {
    rooms.forEach(room => {
        if (updates.avatarImage !== undefined && room.players.some(player => player.playerId === playerId)) {
            syncAvatarImageDeep(room.gameState, playerId, updates.avatarImage);
            if (room.rejoinableGamePlayers instanceof Map) syncAvatarImageDeep(room.rejoinableGamePlayers, playerId, updates.avatarImage);
        }
        const roomPlayer = room.players.find(player => player.playerId === playerId);
        if (roomPlayer) {
            if (updates.playerName !== undefined) roomPlayer.playerName = updates.playerName;
            if (updates.color !== undefined) roomPlayer.color = updates.color;
            if (updates.avatar !== undefined) roomPlayer.avatar = updates.avatar;
            if (updates.avatarFrame !== undefined) roomPlayer.avatarFrame = updates.avatarFrame;
            if (updates.avatarImage !== undefined) setAvatarImage(roomPlayer, updates.avatarImage);
        }

        const gameStatePlayer = room.gameState.players.find(player => player.playerId === playerId);
        if (gameStatePlayer) {
            if (updates.playerName !== undefined) gameStatePlayer.name = updates.playerName;
            if (updates.color !== undefined) gameStatePlayer.color = updates.color;
            if (updates.avatar !== undefined) gameStatePlayer.avatar = updates.avatar;
            if (updates.avatarFrame !== undefined) gameStatePlayer.avatarFrame = updates.avatarFrame;
            if (updates.avatarImage !== undefined) setAvatarImage(gameStatePlayer, updates.avatarImage);
        }
    });
}

/**
 * บัญชีถูกลบ: เกมที่เปิดอยู่เดินต่อได้ แต่ที่นั่งของคนนั้นไม่มีชื่อและรูปแล้ว ข้อความที่พิมพ์ในห้องหายไป
 * (บรรทัดเก่าในประวัติของรอบนี้อยู่จนห้องปิด)
 * @param {Array<{playerId: string, names: string[]}>} people คนที่ลบ กับชื่อที่เคยใช้
 */
function forgetPlayers(people, label) {
    const namesOf = new Map(people.map(({ playerId, names }) => [playerId, new Set(names)]));
    const anyName = new Set(people.flatMap(person => person.names));
    let changed = false;
    function walk(node, owner, depth = 0, seen = new Set()) {
        if (!node || typeof node !== 'object' || depth > 6 || seen.has(node)) return;
        seen.add(node);
        const mine = namesOf.get(node.playerId) || owner;
        if (mine) {
            ['name', 'playerName', 'displayName'].filter(key => mine.has(node[key])).forEach(key => { node[key] = label; changed = true; });
            if ('avatarImage' in node) setAvatarImage(node, null);
        }
        if (node.names) Object.keys(node.names).filter(id => namesOf.get(id)?.has(node.names[id])).forEach(id => { node.names[id] = label; });
        (node instanceof Map ? [...node] : Object.entries(node)).forEach(([key, child]) => walk(child, namesOf.get(key), depth + 1, seen));
    }
    rooms.forEach(room => {
        if (room.kicked?.some(player => namesOf.has(player.playerId))) {
            room.kicked = room.kicked.filter(player => !namesOf.has(player.playerId));
            changed = true;
        }
        const { settings, chatHistory, werewolfChatHistory, werewolfGhostChatHistory, ...rest } = room;
        walk(rest);
        ['chatHistory', 'werewolfChatHistory', 'werewolfGhostChatHistory'].filter(channel => Array.isArray(room[channel])).forEach(channel => {
            const lines = room[channel];
            room[channel] = lines.filter(line => !namesOf.has(line?.playerId));
            if (room[channel].length < lines.length) changed = true;
            room[channel].filter(line => anyName.has(line?.replyTo?.name)).forEach(line => { line.replyTo = { ...line.replyTo, name: label, content: '(ลบข้อความแล้ว)' }; });
        });
    });
    if (changed) schedulePersistRooms();
}

/**
 * ดึง playerId จาก socketId ในห้อง
 */
function getPlayerIdBySocket(roomId, socketId) {
    const room = getMappedRoom(roomId);
    if (!room) {
        return null;
    }

    const player = room.players.find(p => p.socketId === socketId);
    return player ? player.playerId : null;
}

function purgeDisconnectedPlayers(defaultMaxOfflineMs = 10 * 60 * 1000) {
    const now = Date.now();
    const removedPlayers = [];

    forEachRoom((room, roomId) => {
        const maxOfflineMs = getOfflineGraceMs(room) || defaultMaxOfflineMs;
        const stalePlayers = room.players.filter(player => {
            if (String(player.playerId || '').startsWith('bot_')) return false;
            if (player.socketId) return false;

            const referenceTime = player.disconnectedAt || player.lastActiveAt || player.joinedAt;
            if (!referenceTime) return false;

            return (now - new Date(referenceTime).getTime()) >= maxOfflineMs;
        });

        stalePlayers.forEach(player => {
            const roomName = room.name;
            leaveRoom(roomId, player.playerId);
            removedPlayers.push({
                roomId,
                roomName,
                playerId: player.playerId,
                playerName: player.playerName,
                reason: 'offline-timeout'
            });
        });
    }, '[ห้อง] เอาคนที่หลุดนานออกไม่ได้');

    return removedPlayers;
}

function reconcileSocketState(activeSocketIds, defaultStaleSocketMs = 10 * 60 * 1000) {
    const now = Date.now();
    const affectedPlayers = [];

    forEachRoom((room, roomId) => {
        const staleSocketMs = getOfflineGraceMs(room) || defaultStaleSocketMs;
        const snapshot = [...room.players];

        snapshot.forEach(player => {
            if (String(player.playerId || '').startsWith('bot_')) {
                return;
            }
            if (!player.socketId || activeSocketIds.has(player.socketId)) {
                return;
            }

            const referenceTime = player.lastActiveAt || player.joinedAt;
            const ageMs = referenceTime ? (now - new Date(referenceTime).getTime()) : Number.MAX_SAFE_INTEGER;

            if (ageMs >= staleSocketMs) {
                const roomName = room.name;
                leaveRoom(roomId, player.playerId);
                affectedPlayers.push({
                    roomId,
                    roomName,
                    playerId: player.playerId,
                    playerName: player.playerName,
                    reason: 'stale-socket-removed'
                });
            } else {
                disconnectPlayer(roomId, player.playerId);
                affectedPlayers.push({
                    roomId,
                    roomName: room.name,
                    playerId: player.playerId,
                    playerName: player.playerName,
                    reason: 'stale-socket-marked-offline'
                });
            }
        });
    }, '[ห้อง] เช็กคนออนไลน์ไม่ได้');

    return affectedPlayers;
}

function collectAbandonCandidates() {
    const now = Date.now();
    const candidates = [];

    forEachRoom((room, roomId) => {
        syncZeroOnlineTracker(room);

        // ห้องว่างเปล่า หรือเหลือแต่บอท — เข้าเกณฑ์ลบ
        if (room.players.length === 0 || getHumanPlayers(room).length === 0) {
            if (getHumanPlayers(room).length === 0 && room.players.length > 0) {
                candidates.push({ roomId, roomName: room.name, gameMode: room.settings?.gameMode });
                return;
            }
            const emptySinceMs = new Date(room.zeroOnlineSince || room.createdAt || 0).getTime();
            const graceMs = getEmptyRoomGraceMs(room);
            if (Number.isFinite(emptySinceMs) && (now - emptySinceMs) >= graceMs) {
                candidates.push({ roomId, roomName: room.name, gameMode: room.settings?.gameMode });
            }
            return;
        }

        if (getOnlineHumanCount(room) > 0 || !room.zeroOnlineSince) {
            return;
        }

        const graceMs = (isRoomGameInProgress(room) || isRoomGameFinished(room))
            ? getAbandonGraceMs(room)
            : getEmptyRoomGraceMs(room);

        if ((now - new Date(room.zeroOnlineSince).getTime()) < graceMs) {
            return;
        }

        candidates.push({ roomId, roomName: room.name, gameMode: room.settings.gameMode });
    }, '[ห้อง] เช็กห้องร้างไม่ได้');

    return candidates;
}

function removeOfflinePlayers(roomId) {
    const removed = [];
    const room = getMappedRoom(roomId);
    if (!room) {
        return removed;
    }

    const offlineIds = room.players.filter(player => !player.socketId).map(player => player.playerId);
    offlineIds.forEach(playerId => {
        const player = room.players.find(entry => entry.playerId === playerId);
        leaveRoom(roomId, playerId);
        if (player) {
            removed.push(player);
        }
    });

    return removed;
}

function finalizeAbandonedRoom(roomId) {
    const room = getMappedRoom(roomId);
    if (!room) {
        return { room: null, removedPlayers: [] };
    }

    if (isRoomGameInProgress(room) || isRoomGameFinished(room)) {
        resetRoomGame(roomId);
    }

    const removedPlayers = removeOfflinePlayers(roomId);
    const refreshedRoom = getMappedRoom(roomId);
    if (refreshedRoom && getHumanPlayers(refreshedRoom).length === 0) {
        stripBotPlayers(refreshedRoom);
    }
    if (!refreshedRoom || refreshedRoom.players.length === 0) {
        deleteMappedRoom(roomId);
        schedulePersistRooms();
        return { room: null, removedPlayers };
    }

    refreshedRoom.zeroOnlineSince = null;
    refreshedRoom.lastAbandonedAt = nowIso();
    syncZeroOnlineTracker(refreshedRoom);
    schedulePersistRooms();

    return {
        room: refreshedRoom,
        removedPlayers
    };
}

function endTableSession(roomId, adminPlayerId) {
    const room = getMappedRoom(roomId);
    if (!room) {
        throw new Error('Room not found');
    }

    if (room.admin !== adminPlayerId) {
        throw new Error('Only room admin can end the game session');
    }

    if (isRoomGameInProgress(room) || isRoomGameFinished(room)) {
        resetRoomGame(roomId);
    }

    const removedPlayers = removeOfflinePlayers(roomId);
    const refreshedRoom = getMappedRoom(roomId);
    if (refreshedRoom) {
        refreshedRoom.zeroOnlineSince = null;
    }

    return {
        room: refreshedRoom,
        removedPlayers
    };
}

// app.js ตั้งตัวรับไว้ให้ขึ้นแท็บ Logs
let roomFailed = (room, label, error) => console.error(`${label}:`, room.roomId, error.message);
function onRoomError(handler) {
    roomFailed = handler;
}

/** ไล่ทุกห้อง · ห้องที่พังไม่หยุดห้องอื่น */
function forEachRoom(callback, label = '[ห้อง] งานประจำไม่สำเร็จ') {
    Array.from(rooms.entries()).forEach(([roomId, room]) => {
        try {
            callback(room, roomId);
        } catch (error) {
            roomFailed(room, label, error);
        }
    });
}

// ========== ADMIN FUNCTIONS ==========

/**
 * บังคับปิดห้อง (Admin)
 */
function forceCloseRoom(roomId) {
    if (rooms.has(roomId)) {
        const room = getMappedRoom(roomId);
        deleteMappedRoom(roomId);
        schedulePersistRooms();
        return { success: true, roomName: room.name, playerCount: room.players.length };
    }
    return { success: false, error: 'Room not found' };
}

/**
 * เตะผู้เล่นออกจากห้อง (Admin)
 */
function adminKickPlayer(roomId, playerId) {
    const room = getMappedRoom(roomId);
    if (!room) {
        return { success: false, error: 'Room not found' };
    }
    
    const playerIndex = room.players.findIndex(p => p.playerId === playerId);
    if (playerIndex === -1) {
        return { success: false, error: 'Player not in room' };
    }
    
    const kickedPlayer = room.players[playerIndex];
    room.players.splice(playerIndex, 1);
    
    // ลบออกจาก gameState ด้วย
    const gsIndex = room.gameState.players.findIndex(p => p.playerId === playerId);
    if (gsIndex >= 0) {
        room.gameState.players.splice(gsIndex, 1);
    }
    
    // ถ้าเป็น admin ให้โอนให้คนอื่น
    if (room.admin === playerId && room.players.length > 0) {
        room.admin = room.players[0].playerId;
        room.players[0].permission = 'admin';
    }
    
    return { success: true, kickedPlayer: kickedPlayer };
}

/**
 * ปลดล็อคห้อง (Admin)
 */
function unlockRoom(roomId) {
    const room = getMappedRoom(roomId);
    if (!room) {
        return { success: false, error: 'Room not found' };
    }
    
    room.settings.locked = false;
    room.settings.password = null;
    return { success: true };
}

/**
 * ล็อคห้อง (Admin)
 */
function lockRoom(roomId, password) {
    const room = getMappedRoom(roomId);
    if (!room) {
        return { success: false, error: 'Room not found' };
    }
    
    room.settings.locked = true;
    room.settings.password = password;
    return { success: true };
}

/**
 * เคลียร์ห้องว่างทั้งหมด (Admin)
 */
function clearEmptyRooms() {
    let clearedCount = 0;
    for (const [roomId, room] of rooms.entries()) {
        const hasNoPlayers = room.players.length === 0;
        const botOnly = getHumanPlayers(room).length === 0 && room.players.length > 0;
        const hasNoOnlineWhileIdle = getOnlineHumanCount(room) === 0
            && !isRoomGameInProgress(room)
            && room.players.length > 0
            && room.zeroOnlineSince
            && ((Date.now() - new Date(room.zeroOnlineSince).getTime()) >= 30 * 60 * 1000);

        if (hasNoPlayers || botOnly || hasNoOnlineWhileIdle) {
            deleteMappedRoom(roomId);
            clearedCount++;
        }
    }
    if (clearedCount > 0) {
        schedulePersistRooms();
    }
    return clearedCount;
}

/**
 * เคลียร์ห้องทั้งหมด (Admin) - ใช้ระวัง!
 */
function clearAllRooms() {
    const count = rooms.size;
    // ต้องเข้าคิวลบทีละห้อง ไม่งั้นห้องจะหายจาก memory แต่ค้างอยู่ใน Mongo
    Array.from(rooms.keys()).forEach(deleteMappedRoom);
    schedulePersistRooms();
    return count;
}

/**
 * รีเซ็ตเกมในห้อง (Admin)
 */
function resetRoomGame(roomId) {
    const room = getMappedRoom(roomId);
    if (!room) {
        return { success: false, error: 'Room not found' };
    }

    if (room.settings.gameMode === 'werewolf' && room.gameState && Array.isArray(room.gameState.players)) {
        room.lastWerewolfRolesByPlayerId = room.gameState.players.reduce((result, playerState) => {
            if (playerState.role) {
                result[playerState.playerId] = playerState.role;
            }
            return result;
        }, {});
    }

    const gameEngine = getGameEngine(room.settings.gameMode);
    room.gameState = gameEngine.resetRoomGame(room);
    room.rejoinableGamePlayers = new Map();
    room.zeroOnlineSince = null;

    return { success: true };
}

/**
 * นับจำนวนห้องทั้งหมด
 */
function getRoomCount() {
    return rooms.size;
}

/**
 * ดึงห้องที่กำลังเล่นอยู่
 */
function getActiveRooms() {
    const activeStatuses = ['role', 'word', 'vote1', 'vote2', 'in_progress'];
    return Array.from(rooms.values()).filter(room => 
        activeStatuses.includes(room.gameState.status)
    );
}

module.exports = {
    initRoomManager,
    schedulePersistRooms,
    noteRoomChanges,
    flushPersistRooms,
    createRoom,
    changeRoomGame,
    assertCanChangeRoomGame,
    DEFAULT_ROOM_NAMES,
    joinRoom,
    leaveRoom,
    findRoomIdForPlayer,
    findRoomIdsForPlayer,
    leavePlayerFromOtherRooms,
    disconnectPlayer,
    kickPlayer,
    isKicked,
    allowKickedPlayer,
    passwordFits,
    transferAdmin,
    updateRoom,
    getRoom,
    getAllRooms,
    getOnlinePlayerCount,
    isPlayerOnlineInRoom,
    isRoomGameInProgress,
    isRoomGameFinished,
    getRoomGameStatusLabel,
    isRoomJoinable,
    getOfflineGraceMs,
    getAbandonGraceMs,
    getDisconnectRemoveMs,
    updatePlayerSocketId,
    markPlayerActive,
    syncPlayerProfile,
    forgetPlayers,
    getPlayerIdBySocket,
    purgeDisconnectedPlayers,
    reconcileSocketState,
    collectAbandonCandidates,
    finalizeAbandonedRoom,
    endTableSession,
    removeOfflinePlayers,
    forEachRoom,
    onRoomError,
    mergeChats,
    gameMasterRole,
    traitorRole,
    defaultRole,
    // Admin functions
    forceCloseRoom,
    adminKickPlayer,
    unlockRoom,
    lockRoom,
    clearEmptyRooms,
    clearAllRooms,
    resetRoomGame,
    repairRoomGameMode,
    inferGameModeFromRoomData,
    getRoomCount,
    getActiveRooms
};

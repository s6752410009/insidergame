/**
 * จำว่าผู้เล่นแต่ละคนเจอโจทย์ไหนไปแล้ว (คำ Insider · คู่คำ · สถานที่ Spyfall)
 * วงเพื่อนเดิมเปิดห้องใหม่ก็ไม่เจอโจทย์เดิม — เก็บเฉพาะ id ของโจทย์ในคลัง ไม่เก็บคำที่คนพิมพ์เอง
 *
 * ก่อน init() เป็นหน่วยความจำล้วน (unit test ของ engine ไม่เขียนไฟล์) · หลัง init: MongoDB หรือ contentMemory.json
 */
const fs = require('fs');
const path = require('path');
const { dataFile } = require('./dataPaths');
const { isDeleted } = require('./deletedPlayers');
const { readAll } = require('./readAll');
const { reportSave, RETRY_LATER_MS, WRITE_LIMIT_MS } = require('./saveQueue');

const FILE = process.env.CONTENT_MEMORY_FILE || dataFile('contentMemory.json');
const MAX_PER_MODE = 2000;
const rows = new Map(); // playerId -> { mode: Map(id -> at) }
const dirty = new Set();
const removed = new Set();
let Model = null;
let useDatabase = false;
let persist = false;
let saveTimer = null;
let clock = 0;

const validId = id => typeof id === 'string' && id.length >= 1 && id.length <= 80 && !id.startsWith('bot_') && !isDeleted(id);

function seenOf(playerId, mode, create) {
    let row = rows.get(playerId);
    if (!row) {
        if (!create) return null;
        row = {};
        rows.set(playerId, row);
    }
    if (!row[mode]) {
        if (!create) return null;
        row[mode] = new Map();
    }
    return row[mode];
}

function serialize(row) {
    const out = {};
    Object.keys(row).forEach(mode => { out[mode] = Array.from(row[mode]); });
    return out;
}

/** รวมแถวที่โหลดมากับที่จำไว้ระหว่างรอโหลด (ตัวที่ใหม่กว่าชนะ) */
function absorb(playerId, raw) {
    if (!validId(playerId) || removed.has(playerId) || !raw || typeof raw !== 'object') return;
    Object.entries(raw).forEach(([mode, list]) => {
        if (!Array.isArray(list)) return;
        const seen = seenOf(playerId, mode, true);
        const newer = new Map(seen);
        seen.clear();
        list.forEach(entry => {
            if (Array.isArray(entry) && typeof entry[0] === 'string' && Number.isFinite(entry[1])) seen.set(entry[0], entry[1]);
        });
        newer.forEach((at, id) => { seen.delete(id); seen.set(id, at); });
    });
}

function persistFileNow() {
    try {
        fs.mkdirSync(path.dirname(FILE), { recursive: true });
        const data = {};
        rows.forEach((row, id) => { data[id] = serialize(row); });
        const tmp = `${FILE}.${process.pid}.tmp`;
        fs.writeFileSync(tmp, JSON.stringify(data));
        fs.renameSync(tmp, FILE);
        dirty.clear();
        removed.clear();
    } catch (error) {
        console.error('[contentMemory] save failed:', error.message);
    }
}

async function persistDbNow() {
    const ids = Array.from(dirty);
    const gone = Array.from(removed);
    dirty.clear();
    removed.clear();
    const ops = ids.filter(id => rows.has(id)).map(id => ({
        updateOne: { filter: { playerId: id }, update: { $set: { seen: serialize(rows.get(id)) } }, upsert: true }
    })).concat(gone.filter(id => !rows.has(id)).map(id => ({ deleteOne: { filter: { playerId: id } } })));
    if (!ops.length) return;
    try {
        await Model.bulkWrite(ops, { ordered: false, timeoutMS: WRITE_LIMIT_MS });
        reportSave('content-memory', null);
    } catch (error) {
        ids.forEach(id => dirty.add(id));
        gone.forEach(id => removed.add(id));
        console.error('[contentMemory] db save failed:', error.message);
        reportSave('content-memory', error);
        scheduleSave(RETRY_LATER_MS);
    }
}

async function persistNow() {
    clearTimeout(saveTimer);
    saveTimer = null;
    if (!persist || (!dirty.size && !removed.size)) return;
    if (useDatabase) await persistDbNow();
    else persistFileNow();
}

function scheduleSave(ms = 1000) {
    if (!persist || saveTimer) return;
    saveTimer = setTimeout(() => {
        saveTimer = null;
        persistNow().catch(error => console.error('[contentMemory] save failed:', error.message));
    }, ms);
    if (saveTimer.unref) saveTimer.unref();
}

/** อ่านไม่สำเร็จ = จำในหน่วยความจำไปก่อน (persist ยังปิด ไม่เขียนทับของเดิม) เรียกซ้ำทีหลังได้ ของสองฝั่งรวมกัน */
async function init() {
    try {
        const { isDBConnected } = require('./database');
        Model = require('./models').ContentMemory;
        useDatabase = Boolean(Model && isDBConnected());
    } catch (error) {
        useDatabase = false;
    }
    if (useDatabase) {
        (await readAll(Model)).forEach(doc => absorb(doc.playerId, doc.seen));
    } else if (fs.existsSync(FILE)) {
        try {
            Object.entries(JSON.parse(fs.readFileSync(FILE, 'utf8')) || {}).forEach(([id, raw]) => absorb(id, raw));
        } catch (error) {
            // ข้อมูลนี้แค่กันโจทย์ซ้ำ ไฟล์พังก็เริ่มจำใหม่ได้ แต่เก็บไฟล์เดิมไว้ตรวจ
            console.error('[contentMemory] load failed:', error.message);
            try { fs.renameSync(FILE, `${FILE}.broken`); } catch (_) {}
        }
    }
    persist = true;
    if (dirty.size || removed.size) scheduleSave();
    console.log(`✅ ContentMemory using ${useDatabase ? 'MongoDB' : 'JSON file'} (${rows.size} player(s))`);
}

/**
 * สุ่มโจทย์ที่คนในวงยังไม่เคยเจอ · ถ้าเจอหมดแล้วเลือกจากที่เจอน้อยคนและนานสุด
 * minChoices = จำนวนตัวเลือกขั้นต่ำตอนสุ่ม (Spyfall ต้องเหลือเยอะ ไม่งั้นสายลับเดาได้จากที่ที่ยังไม่ออก)
 */
function pick(mode, items, playerIds, { idOf = item => String(item), minChoices = 1, exclude = [] } = {}) {
    if (!Array.isArray(items) || !items.length) return null;
    const skip = new Set(exclude);
    let source = items.filter(item => !skip.has(idOf(item)));
    if (!source.length) source = items;
    const histories = (playerIds || []).map(id => seenOf(id, mode, false)).filter(Boolean);
    const ranked = source.map(item => {
        const id = idOf(item);
        let people = 0;
        let last = 0;
        histories.forEach(seen => {
            const at = seen.get(id);
            if (at === undefined) return;
            people += 1;
            if (at > last) last = at;
        });
        return { item, people, last };
    }).sort((a, b) => a.people - b.people || a.last - b.last);
    let size = ranked.filter(entry => entry.people === 0).length;
    // เจอครบทุกข้อแล้ว: สุ่มจาก 10% ที่เก่าสุด ไม่วนลำดับเดิมเป๊ะ
    if (!size) size = Math.ceil(ranked.length / 10);
    size = Math.min(ranked.length, Math.max(1, size, Math.min(minChoices, source.length)));
    return ranked[Math.floor(Math.random() * size)].item;
}

function remember(mode, id, playerIds) {
    if (typeof id !== 'string' || !id) return;
    clock = Math.max(Date.now(), clock + 1);
    (playerIds || []).filter(validId).forEach(playerId => {
        const seen = seenOf(playerId, mode, true);
        seen.delete(id);
        seen.set(id, clock); // ตัวท้ายสุดของ Map = ใหม่สุด
        while (seen.size > MAX_PER_MODE) seen.delete(seen.keys().next().value);
        dirty.add(playerId);
        removed.delete(playerId);
    });
    scheduleSave();
}

function forget(playerId) {
    const had = rows.delete(playerId);
    dirty.delete(playerId);
    removed.add(playerId);
    scheduleSave();
    return had;
}

/** ผู้เล่นที่นั่งในเกมนี้ */
function playersIn(room) {
    const list = room?.gameState?.players?.length ? room.gameState.players : (room?.players || []);
    return list.filter(player => player && !player.isGhost && !player.isBot).map(player => player.playerId);
}

module.exports = { init, persistNow, pick, remember, forget, playersIn };

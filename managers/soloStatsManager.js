/**
 * สถิติเกมเล่นคนเดียว (หนึ่งแถวต่อ ผู้เล่น × เกม)
 *
 * ใช้ MongoDB ถ้ามี (รอด deploy) ไม่งั้นเก็บไฟล์ data/soloStats.json
 * รูปแบบ data เป็นของแต่ละเกมเอง — ตัวนี้แค่เก็บ/อ่าน/ไล่อันดับ
 */

const fs = require('fs');
const path = require('path');
const { isDeepStrictEqual } = require('util');
const { dataFile } = require('./dataPaths');
const { isDeleted } = require('./deletedPlayers');
const { readAll } = require('./readAll');
const { isRehearsing, reportSave, WRITE_LIMIT_MS } = require('./saveQueue');

const SOLO_FILE = process.env.SOLO_STATS_FILE || dataFile('soloStats.json');

const rows = new Map(); // `${gameId}:${playerId}` -> { playerId, gameId, data, updatedAt }
const dirty = new Map(); // key -> เวลาที่ต้องเขียน (แต่ละแถวมีกำหนดของตัวเอง)
const failed = new Map(); // key -> { n, since } แถวที่เขียนไม่ผ่านติดต่อกัน
let saveTimer = null;
let saveAt = 0;
let writing = null;       // { since, keys, done } การเขียนที่กำลังวิ่งอยู่ (มีได้ครั้งละหนึ่ง กันของเก่าลงทับของใหม่)
let outageSince = 0;      // ฐานข้อมูลไม่ตอบทั้งก้อนตั้งแต่เมื่อไร (0 = ปกติ)
let closing = false;      // กำลังปิดเครื่อง: เขียนไม่ผ่านแล้วไม่ลองใหม่ (instance ใหม่อาจเขียนต่อไปแล้ว)
const unanswered = new Set(); // ชุดที่เลิกรอตอนปิดเครื่อง ไม่รู้ว่าลงหรือไม่
const SAVE_MS = 300;
const RETRY_MS = 5000, RETRY_MAX_MS = 60000, RETRY_OUTAGE_MS = 15000;
const WRITE_TIMEOUT_MS = WRITE_LIMIT_MS; // นานกว่านี้ไม่ได้: ของเก่าอาจลงหลังเซิร์ฟเวอร์ใหม่รับช่วงไปแล้ว (serverLease)
const FINAL_WAIT_MS = 2000, FINAL_MS = 4500; // ปิดเครื่อง: app.js ให้เวลารวม 6.5 วินาที · รอชุดที่ค้างอยู่ไม่เกิน 2 วินาที
const READ_TIMEOUT_MS = 5000; // อ่านแถวซ้ำ: ไม่ตอบก็เลิกรอ ไม่งั้นช่องเขียนเดียวค้างและทุกเกมหยุดเซฟ
const OUTAGE_MS = 30000;
const clock = () => performance.now(); // นาฬิกาที่ไม่ถอยหลังเมื่อเครื่องปรับเวลา
let useDatabase = false;
let fromFile = true; // ในหน่วยความจำยังเป็นของจากไฟล์ · false = อ่านจากฐานข้อมูลแล้ว ห้ามเอากลับไปเติมให้ฐานข้อมูล
let SoloStat = null;
let persistBlocked = false;

const keyOf = (playerId, gameId) => `${gameId}:${playerId}`;

function readFile(file) {
    const parsed = JSON.parse(fs.readFileSync(file, 'utf8'));
    const out = new Map();
    Object.values(parsed || {}).forEach(row => {
        if (row && row.playerId && row.gameId) out.set(keyOf(row.playerId, row.gameId), row);
    });
    return out;
}

function loadFromFile() {
    rows.clear();
    persistBlocked = false;
    if (!fs.existsSync(SOLO_FILE)) return;
    try {
        readFile(SOLO_FILE).forEach((row, key) => rows.set(key, row));
        return;
    } catch (error) {
        console.error('[solo] load failed:', error.message);
    }
    try {
        readFile(`${SOLO_FILE}.bak`).forEach((row, key) => rows.set(key, row));
        console.error('[solo] restored from backup file');
    } catch (error) {
        // ไฟล์พังทั้งคู่ — ห้ามเซฟทับ ไม่งั้นสถิติทุกคนหาย
        persistBlocked = true;
        console.error('[solo] backup load failed too — saving disabled:', error.message);
    }
}

function persistFileNow() {
    if (persistBlocked) return;
    try {
        fs.mkdirSync(path.dirname(SOLO_FILE), { recursive: true });
        const out = {};
        rows.forEach((row, key) => { out[key] = row; });
        const tmp = `${SOLO_FILE}.${process.pid}.tmp`;
        fs.writeFileSync(tmp, JSON.stringify(out));
        if (fs.existsSync(SOLO_FILE)) fs.copyFileSync(SOLO_FILE, `${SOLO_FILE}.bak`);
        fs.renameSync(tmp, SOLO_FILE);
    } catch (error) {
        console.error('[solo] save failed:', error.message);
    }
}

const hasRev = row => Number.isInteger(row.data && row.data.rev);

/** แถวที่มี data.rev เขียนเฉพาะเมื่อของในฐานข้อมูลเก่ากว่า · แถวของเกมอื่นเขียนทับตามเดิม */
function opsOf(row) {
    const filter = { playerId: row.playerId, gameId: row.gameId };
    if (!hasRev(row)) return [{ updateOne: { filter, update: { $set: { data: row.data } }, upsert: true } }];
    return [
        { updateOne: { filter: { ...filter, $or: [{ 'data.rev': { $lt: row.data.rev } }, { 'data.rev': { $exists: false } }] }, update: { $set: { data: row.data } } } },
        // แถวที่มีอยู่แล้วต้องไม่ถูกแตะเลย (รวม updatedAt)
        { updateOne: { filter, update: { $setOnInsert: { data: row.data, updatedAt: new Date() } }, upsert: true, timestamps: { updatedAt: false } } }
    ];
}

/** อ่านแบบจำกัดเวลา: เกินเวลา = error และคำตอบที่มาช้าถูกทิ้ง (ผู้เรียกเลิกไปแล้ว) */
function readWithin(query) {
    let timer;
    const limit = new Promise((resolve, reject) => { timer = setTimeout(() => reject(new Error(`no answer in ${READ_TIMEOUT_MS} ms`)), READ_TIMEOUT_MS); });
    return Promise.race([query, limit]).finally(() => clearTimeout(timer));
}

/** ใช้ของจากฐานข้อมูลแทนของในหน่วยความจำ: ไม่มีอะไรค้างเขียนของแถวนี้แล้ว สถานะเขียนไม่ผ่านจึงจบไปด้วย */
function adopt(doc) {
    if (isDeleted(doc.playerId)) return;
    const key = keyOf(doc.playerId, doc.gameId);
    rows.set(key, { playerId: doc.playerId, gameId: doc.gameId, data: doc.data, updatedAt: new Date(doc.updatedAt || Date.now()).toISOString() });
    dirty.delete(key);
    failed.delete(key);
    if (!dirty.size) outageSince = 0; // ไม่เหลือแถวไหนจะลองใหม่แล้ว ไม่งั้นไม่มีใครปลดล็อกให้
}

/** บางแถวไม่ถูกเขียนเพราะฐานข้อมูลมีของใหม่กว่า (instance อื่นเล่นต่อไปแล้ว): ใช้ของใหม่กว่านั้นต่อ */
async function adoptNewer(list) {
    const sent = new Map(list.map(row => [keyOf(row.playerId, row.gameId), row]));
    const docs = await readWithin(SoloStat.find({ $or: list.map(row => ({ playerId: row.playerId, gameId: row.gameId })) }, null, { timeoutMS: READ_TIMEOUT_MS }).lean());
    docs.forEach(doc => {
        if (!hasRev(doc)) return;
        const key = keyOf(doc.playerId, doc.gameId), now = rows.get(key), mine = sent.get(key);
        if (now && hasRev(now) && doc.data.rev > now.data.rev) adopt(doc);
        // เลขเท่ากันแต่เนื้อหาต่าง = สอง instance เขียนพร้อมกัน บอกไม่ได้ว่าใครใหม่กว่า: เก็บของที่ลงก่อน คำสั่งถัดไปของผู้เล่นแก้ให้เอง
        else if (mine && doc.data.rev === mine.data.rev && !isDeepStrictEqual(JSON.parse(JSON.stringify(doc.data)), JSON.parse(JSON.stringify(mine.data)))) console.warn(`[solo] ${key}: kept the stored row, same rev ${doc.data.rev} with other content`);
    });
}

async function writeBatch(keys, timeoutMS) {
    const ops = [], owner = [], guarded = [];
    keys.forEach(key => {
        dirty.delete(key);
        const row = rows.get(key);
        if (!row) return;
        if (hasRev(row)) guarded.push(row);
        opsOf(row).forEach(op => { ops.push(op); owner.push(key); });
    });
    if (!ops.length) return;
    const started = clock();
    const retry = (list, max) => list.forEach(key => {
        const f = failed.get(key) || { n: 0, since: started };
        f.n++;
        failed.set(key, f);
        if (closing) { if (!dirty.has(key)) dirty.set(key, Infinity); return; } // เก็บไว้ให้รอบปิดเครื่องเท่านั้น ไม่ตั้งเวลา
        markDirty(key, Math.min(max, RETRY_MS * Math.pow(2, f.n - 1)));
    });
    try {
        const r = await SoloStat.bulkWrite(ops, { ordered: false, timeoutMS });
        outageSince = 0;
        reportSave('solo', null);
        owner.forEach(key => failed.delete(key));
        if (guarded.length && (r.matchedCount || 0) + (r.upsertedCount || 0) < ops.length) {
            await adoptNewer(guarded).catch(error => console.error('[solo] re-read failed:', error.message));
        }
    } catch (error) {
        console.error('[solo] db save failed:', error.message);
        reportSave('solo', error);
        const bad = [].concat(error.writeErrors || []).map(e => owner[e.index !== undefined ? e.index : (e.err || {}).index]).filter(Boolean);
        if (bad.length) { // ฐานข้อมูลตอบ แต่บางแถวไม่ผ่าน
            outageSince = 0;
            const set = new Set(bad);
            owner.forEach(key => { if (!set.has(key)) failed.delete(key); });
            retry([...set], RETRY_MAX_MS);
            const fine = guarded.filter(row => !set.has(keyOf(row.playerId, row.gameId))); // จำนวนที่ตรงไม่บอกเมื่อมีแถวพลาด อ่านกลับเสมอ
            if (fine.length) await adoptNewer(fine).catch(e => console.error('[solo] re-read failed:', e.message));
        } else {
            outageSince = outageSince || started;
            retry([...new Set(owner)], RETRY_OUTAGE_MS);
        }
    }
}

/** true = เสร็จใน ms */
function within(promise, ms) {
    let timer;
    return Promise.race([promise.then(() => true), new Promise(resolve => { timer = setTimeout(resolve, ms, false); })]).finally(() => clearTimeout(timer));
}

/**
 * เขียนทีละชุด: ถ้ามีชุดที่กำลังเขียนอยู่ รอให้จบก่อนแล้วค่อยเขียนต่อ · all = ทุกแถวที่ค้าง ไม่สนกำหนดเวลา
 * final = ปิดเครื่อง: ชุดที่ค้างไม่ตอบใน 2 วินาที ไม่รอแล้ว ไม่งั้นเกมอื่นหายไปด้วย
 */
async function flushDb(all, final) {
    const start = clock();
    while (writing) {
        const job = writing;
        if (!final) { await job.done; continue; }
        if (await within(job.done, Math.max(0, start + FINAL_WAIT_MS - clock()))) continue;
        console.error('[solo] a write did not answer, saving the rest without it');
        // แถวในชุดที่ค้าง: มี rev ส่งซ้ำได้ปลอดภัย · ไม่มี rev ไม่ส่งซ้ำ (อาจทับของที่ instance ใหม่เขียนไปแล้ว)
        job.keys.forEach(key => { if (hasRev(rows.get(key) || {}) && !dirty.has(key)) dirty.set(key, 0); });
        unanswered.add(job);
        job.done.finally(() => unanswered.delete(job));
        if (writing === job) writing = null;
    }
    const now = clock(), keys = [...dirty].filter(([, at]) => all || at <= now).map(([key]) => key);
    if (keys.length) {
        const job = { since: now, keys };
        writing = job;
        // จำนวนเต็มเท่านั้น: เศษทศนิยม = ฐานข้อมูลปฏิเสธทั้งชุด
        job.done = writeBatch(keys, final ? Math.round(Math.max(500, start + FINAL_MS - now)) : WRITE_TIMEOUT_MS).finally(() => { if (writing === job) writing = null; });
        await job.done;
    }
    schedule();
}

/** กี่แถวที่ค่าล่าสุดยังไม่ลงฐานข้อมูล · 0 = ปิดเครื่องได้ */
function unsaved() {
    if (!useDatabase) return 0;
    return dirty.size + (writing ? writing.keys.length : 0) + unanswered.size;
}

/** เขียนทุกอย่างที่ค้างเดี๋ยวนี้ (รอชุดที่กำลังเขียนด้วย) · final = กำลังปิดเครื่อง เลิกลองใหม่ */
function persistNow({ final = false } = {}) {
    if (final) closing = true;
    if (useDatabase) return flushDb(true, final);
    if (saveTimer) clearTimeout(saveTimer);
    saveTimer = null;
    dirty.clear();
    persistFileNow();
    return Promise.resolve();
}

function schedule() {
    let at = Infinity;
    dirty.forEach(x => { if (x < at) at = x; });
    if (saveTimer && saveAt === at) return;
    if (saveTimer) clearTimeout(saveTimer);
    saveTimer = null;
    if (at === Infinity) return;
    saveAt = at;
    saveTimer = setTimeout(() => {
        saveTimer = null;
        if (useDatabase) flushDb(false).catch(error => console.error('[solo] save loop failed:', error.message));
        else persistNow();
    }, Math.max(0, at - clock()));
}

/** delay: เกมที่เขียนถี่ (idle) ขอรวมการเขียนให้ห่างขึ้นได้ ไม่กระทบกำหนดของแถวอื่น */
function markDirty(key, delay = SAVE_MS) {
    if (isRehearsing()) return;
    const at = clock() + delay;
    if (!(dirty.get(key) <= at)) dirty.set(key, at);
    schedule();
}

// อ่านไม่ครบ = error ให้ผู้เรียกลองใหม่ · ใช้ฐานข้อมูลก็ต่อเมื่ออ่านจบแล้วเท่านั้น
async function initSoloStatsManager() {
    let fromDatabase = false;
    try {
        const { isDBConnected } = require('./database');
        SoloStat = require('./models').SoloStat;
        fromDatabase = Boolean(SoloStat && isDBConnected());
    } catch (error) {
        fromDatabase = false;
    }
    if (!fromDatabase) {
        useDatabase = false;
        console.log('📁 SoloStatsManager using JSON file');
        return;
    }
    const docs = await readAll(SoloStat, { _id: 0, __v: 0, createdAt: 0 }); // ใช้ updatedAt
    useDatabase = true;
    if (docs.length === 0 && fromFile && rows.size > 0) {
        rows.forEach((row, key) => markDirty(key, 0));
        await persistNow();
        if (dirty.size) console.error(`[solo] ${dirty.size} of ${rows.size} row(s) not copied to MongoDB yet, retrying`);
        else console.log(`✅ SoloStatsManager migrated ${rows.size} row(s) to MongoDB`);
        return;
    }
    fromFile = false;
    rows.clear();
    docs.forEach(doc => rows.set(keyOf(doc.playerId, doc.gameId), {
        playerId: doc.playerId,
        gameId: doc.gameId,
        data: doc.data || {},
        updatedAt: doc.updatedAt ? new Date(doc.updatedAt).toISOString() : null
    }));
    console.log(`✅ SoloStatsManager using MongoDB (${rows.size} row(s))`);
}

function getData(playerId, gameId) {
    const row = rows.get(keyOf(playerId, gameId));
    return row ? row.data : null;
}

/**
 * false = ห้ามรับความคืบหน้าใหม่ตอนนี้: ต่อ MongoDB ไม่ติดตั้งแต่บูต (ของในหน่วยความจำไม่ใช่ของจริง)
 * หรือเขียนไม่ลงต่อเนื่องเกิน 30 วินาที (ถ้าเครื่องรีสตาร์ต ทุกอย่างหลังจากนั้นจะหาย)
 * ส่ง playerId, gameId มาด้วย = เช็กแถวของคนนั้นด้วย
 */
function isReady(playerId, gameId) {
    if (!useDatabase) return !process.env.MONGO_URL;
    const now = clock(), long = since => Boolean(since && now - since > OUTAGE_MS), row = playerId && failed.get(keyOf(playerId, gameId));
    return !long(outageSince) && !long(writing && writing.since) && !(row && long(row.since));
}

/**
 * อ่านแถวเดียวจากฐานข้อมูลอีกครั้ง แล้วใช้ถ้า newer(ของฐานข้อมูล, ของในหน่วยความจำ)
 * ใช้ตอน instance เก่ากับใหม่ซ้อนกันช่วง deploy: ตัวเก่าอาจเขียนหลังตัวใหม่โหลดข้อมูลไปแล้ว
 */
async function refresh(playerId, gameId, newer) {
    if (!useDatabase) return;
    const doc = await readWithin(SoloStat.findOne({ playerId, gameId }, null, { timeoutMS: READ_TIMEOUT_MS }).lean());
    if (!doc || !newer(doc.data, getData(playerId, gameId))) return;
    adopt({ playerId, gameId, data: doc.data, updatedAt: doc.updatedAt });
}

function setData(playerId, gameId, data, { delay } = {}) {
    if (isDeleted(playerId)) return data; // เกมที่ค้างอยู่ตอนลบบัญชี: ไม่เก็บแล้ว
    const key = keyOf(playerId, gameId);
    rows.set(key, { playerId, gameId, data, updatedAt: new Date().toISOString() });
    markDirty(key, delay);
    return data;
}

/** ทุกแถวของเกมหนึ่ง (ใช้ทำตารางอันดับ) */
function listGame(gameId) {
    const out = [];
    rows.forEach(row => {
        if (row.gameId === gameId) out.push(row);
    });
    return out;
}

/** ทุกคนที่มีความคืบหน้าในเกมเดี่ยว */
function playerIds() {
    return new Set(Array.from(rows.values(), row => row.playerId));
}

/** บัญชีถูกลบ: ทิ้งทุกเกมของคนเหล่านี้ (แถวในฐานข้อมูลลบที่ playerErasure.js) · คืนจำนวนแถว */
function forget(playerIds) {
    const gone = new Set(playerIds), keys = [];
    rows.forEach((row, key) => { if (gone.has(row.playerId)) keys.push(key); });
    keys.forEach(key => { rows.delete(key); dirty.delete(key); failed.delete(key); });
    if (!dirty.size) outageSince = 0; // เหตุผลเดียวกับ adopt
    if (keys.length && !useDatabase) persistNow();
    return keys.length;
}

loadFromFile();

module.exports = {
    initSoloStatsManager,
    getData,
    setData,
    listGame,
    playerIds,
    forget,
    isReady,
    refresh,
    unsaved,
    persistNow
};

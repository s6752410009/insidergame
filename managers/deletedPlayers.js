'use strict';
/**
 * จำว่าบัญชีไหนถูกลบไปแล้ว — เก็บแค่ลายนิ้วมือ (sha256) ของรหัส ไม่เก็บรหัสหรือชื่อ
 *
 * - คุกกี้เก่าของบัญชีที่ลบต้องไม่ปลุกบัญชีเดิมกลับมา: ทุกที่ที่สร้างแถวให้ผู้เล่นถาม isDeleted ก่อน
 * - ระหว่างที่ยังเก็บกวาดไม่ครบ (ดู playerErasure.js) จดรหัสกับชื่อที่ต้องลบไว้เป็น "งานค้าง"
 *   ปิดเครื่องกลางทางก็ทำต่อได้ · ทำครบแล้วทิ้งทั้งรหัสและชื่อ
 * - จดลงแล้วเท่านั้นถึงนับว่าลบ: ระหว่างรอ หรือจดไม่ลง บัญชียังใช้ได้ตามปกติ
 *
 * MongoDB ถ้ามี (คอลเลกชัน deletedplayers) ไม่งั้นไฟล์ deletedPlayers.json ใน GAME_DATA_DIR
 */
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { dataFile } = require('./dataPaths');
const { createSaveQueue, WRITE_LIMIT_MS } = require('./saveQueue');

const DELETED_NAME = 'ผู้เล่นที่ลบบัญชี';
const FILE = dataFile('deletedPlayers.json');
const rows = new Map();  // ลายนิ้วมือ -> { deletedAt, job: { playerId, names } | null }
const asked = new Map(); // แบบเดียวกัน แต่กำลังจด ยังไม่รู้ว่าลงไหม
let Model = null;
let useDatabase = false;

const saves = createSaveQueue({ name: 'deleted-accounts', model: () => Model, row: hash => asked.get(hash) || rows.get(hash) || null, soon: 0, key: '_id' });
const hashOf = playerId => crypto.createHash('sha256').update(String(playerId).trim().toLowerCase()).digest('hex');

function isDeleted(playerId) {
    return rows.size > 0 && typeof playerId === 'string' && playerId.length >= 16 && rows.has(hashOf(playerId));
}

/** รหัสแทนตัวในบันทึกเก่า: คนเดิมได้ตัวเดิมเสมอ ยอด "กี่คน" จึงไม่เปลี่ยน แต่ย้อนกลับเป็นรหัสจริงไม่ได้ */
const aliasOf = playerId => `deleted_${hashOf(playerId).slice(0, 12)}`;

const jobs = () => Array.from(rows.values(), row => row.job).filter(Boolean);

function saveFile() {
    fs.mkdirSync(path.dirname(FILE), { recursive: true });
    const temporary = `${FILE}.${process.pid}.tmp`;
    fs.writeFileSync(temporary, JSON.stringify(Object.fromEntries([...rows, ...asked])));
    fs.renameSync(temporary, FILE);
}

/** แถวเหล่านี้เปลี่ยนแล้ว: ไฟล์เขียนเลย (ไม่ลง = throw) · ฐานข้อมูลให้คิวเขียนจนกว่าจะลง */
function save(hashes) {
    if (!hashes.length) return;
    if (useDatabase) hashes.forEach(hash => saves.mark(hash));
    else saveFile();
}

async function init() {
    rows.clear();
    asked.clear();
    saves.reset();
    Model = require('./models').DeletedPlayer;
    useDatabase = require('./database').isDBConnected();
    const stored = useDatabase
        ? (await Model.find({}).lean()).map(({ _id, deletedAt, job }) => [_id, { deletedAt, job: job || null }])
        : Object.entries(fs.existsSync(FILE) ? JSON.parse(fs.readFileSync(FILE, 'utf8')) : {});
    stored.forEach(([hash, row]) => rows.set(hash, row));
    if (useDatabase) await forgetUndone();
}

/**
 * ที่จดไว้แต่ไม่ได้ลบ: ฐานข้อมูลรับไปแล้วแต่ตอบไม่ถึง แอดมินเห็นว่าลบไม่ได้ แล้วเครื่องดับก่อนเอาออก
 * การลบจริงเอาบัญชีออกทันทีที่จดเสร็จ (ไม่เกิน WRITE_LIMIT_MS) → บัญชีที่ยังมีคนใช้หลังจากนั้นคือบัญชีที่ไม่ได้ลบ
 */
async function forgetUndone() {
    const waiting = jobs().map(job => job.playerId);
    if (!waiting.length) return;
    const accounts = await require('./models').Player.find({ playerId: { $in: waiting } }, { _id: 0, playerId: 1, lastSeen: 1 }).lean();
    const used = accounts.filter(({ playerId, lastSeen }) => lastSeen - rows.get(hashOf(playerId)).deletedAt > WRITE_LIMIT_MS);
    if (used.length) console.log(`[erase] ${used.length} บัญชีมีคนใช้หลังการลบที่ไม่สำเร็จ — เก็บไว้ ไม่ลบต่อ`);
    takeBack(used.map(account => account.playerId));
}

/** จดก่อนลบอะไรทั้งนั้น: พังหลังจากนี้ตรงไหนก็ตามทำต่อได้ · จดไม่ลง = throw ยังไม่ลบใคร ทุกอย่างเหมือนเดิม */
async function mark(people) {
    const next = new Map(people.map(({ playerId, names }) => {
        const hash = hashOf(playerId), old = asked.get(hash) || rows.get(hash);
        return [hash, { deletedAt: old?.deletedAt || new Date(), job: { playerId, names: [...new Set([...(old?.job?.names || []), ...names])] } }];
    }));
    const hashes = [...next.keys()];
    next.forEach((row, hash) => asked.set(hash, row));
    let stored = true, reason;
    try {
        save(hashes);
        if (useDatabase) stored = (await Promise.all(hashes.map(hash => saves.saved(hash, WRITE_LIMIT_MS)))).every(Boolean);
    } catch (error) {
        [stored, reason] = [false, error];
    }
    if (stored) {
        // ระหว่างรออาจมีคนจดชื่อเพิ่มให้คนเดียวกัน: ที่ลงไปคือตัวล่าสุดเสมอ
        hashes.filter(hash => asked.has(hash)).forEach(hash => { rows.set(hash, asked.get(hash)); asked.delete(hash); });
        return;
    }
    const mine = hashes.filter(hash => asked.get(hash) === next.get(hash));
    mine.forEach(hash => asked.delete(hash));
    // บางแถวอาจลงไปแล้วโดยที่เราไม่ได้คำตอบ → เขียนของเดิมกลับ (ไม่เคยมี = ลบแถว)
    if (useDatabase) save(mine);
    throw new Error('จดรายชื่อที่จะลบไม่ได้ จึงยังไม่ได้ลบใคร ลองใหม่อีกครั้ง', { cause: reason });
}

/** ไม่ลบแล้ว: บัญชีใช้ได้ทันที */
function takeBack(playerIds) {
    save(playerIds.map(hashOf).filter(hash => rows.delete(hash)));
}

/** เก็บกวาดครบแล้ว: เหลือแค่ลายนิ้วมือกับวันที่ */
function finish(playerIds) {
    const done = playerIds.map(hashOf).filter(hash => rows.has(hash)), before = done.map(hash => rows.get(hash));
    done.forEach(hash => rows.set(hash, { deletedAt: rows.get(hash).deletedAt, job: null }));
    try {
        save(done);
    } catch (error) {
        done.forEach((hash, i) => rows.set(hash, before[i])); // งานยังอยู่ ลองใหม่รอบหน้า
        throw error;
    }
}

/** ปิดเครื่อง: เขียนที่ค้างอยู่ให้หมด · true = ลงครบ */
const persistNow = ms => (useDatabase ? saves.flush(ms) : Promise.resolve(true));

module.exports = { DELETED_NAME, FILE, init, isDeleted, aliasOf, hashOf, mark, takeBack, jobs, finish, persistNow };

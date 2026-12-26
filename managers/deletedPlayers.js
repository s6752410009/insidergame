'use strict';
/**
 * จำว่าบัญชีไหนถูกลบไปแล้ว — เก็บแค่ลายนิ้วมือ (sha256) ของรหัส ไม่เก็บรหัสหรือชื่อ
 *
 * - คุกกี้เก่าของบัญชีที่ลบต้องไม่ปลุกบัญชีเดิมกลับมา: ทุกที่ที่สร้างแถวให้ผู้เล่นถาม isDeleted ก่อน
 * - ระหว่างที่ยังเก็บกวาดไม่ครบ (ดู playerErasure.js) จดรหัสกับชื่อที่ต้องลบไว้เป็น "งานค้าง"
 *   ปิดเครื่องกลางทางก็ทำต่อได้ · ทำครบแล้วทิ้งทั้งรหัสและชื่อ
 *
 * MongoDB ถ้ามี (คอลเลกชัน deletedplayers) ไม่งั้นไฟล์ deletedPlayers.json ใน GAME_DATA_DIR
 */
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { dataFile } = require('./dataPaths');
const { WRITE_LIMIT_MS } = require('./saveQueue');

const DELETED_NAME = 'ผู้เล่นที่ลบบัญชี';
const FILE = dataFile('deletedPlayers.json');
const rows = new Map(); // ลายนิ้วมือ -> { deletedAt, job: { playerId, names } | null }
let Model = null;
let useDatabase = false;

const hashOf = playerId => crypto.createHash('sha256').update(String(playerId).trim().toLowerCase()).digest('hex');

function isDeleted(playerId) {
    return rows.size > 0 && typeof playerId === 'string' && playerId.length >= 16 && rows.has(hashOf(playerId));
}

/** รหัสแทนตัวในบันทึกเก่า: คนเดิมได้ตัวเดิมเสมอ ยอด "กี่คน" จึงไม่เปลี่ยน แต่ย้อนกลับเป็นรหัสจริงไม่ได้ */
const aliasOf = playerId => `deleted_${hashOf(playerId).slice(0, 12)}`;

function saveFile() {
    fs.mkdirSync(path.dirname(FILE), { recursive: true });
    const temporary = `${FILE}.${process.pid}.tmp`;
    fs.writeFileSync(temporary, JSON.stringify(Object.fromEntries(rows)));
    fs.renameSync(temporary, FILE);
}

async function save(hashes) {
    if (!useDatabase) return saveFile();
    await Model.bulkWrite(hashes.map(hash => ({ updateOne: { filter: { _id: hash }, update: { $set: rows.get(hash) }, upsert: true } })), { ordered: false, timeoutMS: WRITE_LIMIT_MS });
}

async function init() {
    rows.clear();
    Model = require('./models').DeletedPlayer;
    useDatabase = require('./database').isDBConnected();
    const stored = useDatabase
        ? (await Model.find({}).lean()).map(({ _id, deletedAt, job }) => [_id, { deletedAt, job: job || null }])
        : Object.entries(fs.existsSync(FILE) ? JSON.parse(fs.readFileSync(FILE, 'utf8')) : {});
    stored.forEach(([hash, row]) => rows.set(hash, row));
}

/** จดก่อนลบอะไรทั้งนั้น: พังหลังจากนี้ตรงไหนก็ตามทำต่อได้ · จดไม่ลง = ยังไม่ลบใคร */
async function mark(people) {
    const before = new Map();
    people.forEach(({ playerId, names }) => {
        const hash = hashOf(playerId), old = rows.get(hash);
        before.set(hash, old);
        rows.set(hash, { deletedAt: old?.deletedAt || new Date(), job: { playerId, names: [...new Set([...(old?.job?.names || []), ...names])] } });
    });
    try {
        await save([...before.keys()]);
    } catch (error) {
        before.forEach((old, hash) => (old ? rows.set(hash, old) : rows.delete(hash)));
        throw error;
    }
}

const jobs = () => Array.from(rows.values(), row => row.job).filter(Boolean);

/** เก็บกวาดครบแล้ว: เหลือแค่ลายนิ้วมือกับวันที่ */
async function finish(playerIds) {
    const done = playerIds.map(hashOf).filter(hash => rows.has(hash));
    done.forEach(hash => rows.set(hash, { deletedAt: rows.get(hash).deletedAt, job: null }));
    if (done.length) await save(done);
}

module.exports = { DELETED_NAME, FILE, init, isDeleted, aliasOf, hashOf, mark, jobs, finish };

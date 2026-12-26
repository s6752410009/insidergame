'use strict';
/**
 * สำรองข้อมูลทุกวัน (ตัวกู้คืนอยู่ที่ scripts/restore-backup.js · วิธีใช้ docs/backup-and-health.md)
 *
 * - ตีห้าเวลาไทย หรือไม่นานหลังเปิดเซิร์ฟเวอร์ถ้าชุดของรอบล่าสุดยังไม่มี: อ่านทุกคอลเลกชันที่สร้างใหม่ไม่ได้
 *   ทีละชุดเล็กๆ เว้นจังหวะ เขียนเป็น NDJSON บีบอัดลง <GAME_DATA_DIR>/backups/<วันที่>/
 * - เขียนในโฟลเดอร์ชั่วคราว อ่านกลับมานับแถวเทียบก่อน ผ่านแล้วค่อยเปลี่ยนชื่อ → ไม่มีชุดครึ่งๆ กลางๆ
 * - ไม่มี MongoDB: บีบอัดไฟล์ข้อมูลในโฟลเดอร์เดียวกันแทน
 * - เก็บ 7 วันล่าสุด + อาทิตย์ละชุดอีก 4 อาทิตย์ · ไม่ลบอะไรจนกว่าจะมีชุดใหม่ที่ใช้ได้
 */
const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const zlib = require('node:zlib');
const { Readable, Transform, pipeline: join } = require('node:stream');
const { pipeline } = require('node:stream/promises');
const paths = require('./dataPaths');

const HOUR = 3600000;
const DAY = 24 * HOUR;
const THAI = 7 * HOUR;
const BACKUP_HOUR = 5;
const KEEP_DAILY = 7;
const KEEP_WEEKLY = 4;
const MAX_AGE_DAYS = 35;
const CHECK_EVERY = 5 * 60000;
const START_DELAY = Number(process.env.BACKUP_START_DELAY_MS) || 3 * 60000;
const RETRY_AFTER = HOUR;
const RUN_LIMIT = HOUR;
const DAY_NAME = /^\d{4}-\d{2}-\d{2}$/;

// key = ใช้หาแถวเดียวกันตอนกู้ · person = มีแถวของผู้เล่นรายคน · core = เว็บที่มีคนเล่นไม่มีวันว่าง
const COLLECTIONS = [
    { name: 'players', label: 'ผู้เล่น', key: ['playerId'], person: true, core: true },
    { name: 'playerstats', label: 'สถิติ', key: ['playerId'], person: true, core: true },
    { name: 'wallets', label: 'ชิป', key: ['playerId'], person: true, core: true },
    { name: 'solostats', label: 'เกมเล่นคนเดียว', key: ['playerId', 'gameId'], person: true, core: true },
    { name: 'setthigolds', label: 'เหรียญเศรษฐี', key: ['playerId'], person: true },
    { name: 'adminmessagethreads', label: 'ข้อความถึงแอดมิน', key: ['playerId'], person: true },
    { name: 'contentmemories', label: 'โจทย์ที่เคยเจอ', key: ['playerId'], person: true },
    { name: 'bannedplayers', label: 'รายการแบน', key: ['playerId'] },
    { name: 'seasonarchives', label: 'ประวัติซีซัน', key: ['key'] },
    { name: 'worldchatstates', label: 'แชทโลก', key: ['key'] },
    { name: 'activitydailies', label: 'ยอดเล่นรายวัน', key: ['_id'] },
    { name: 'mysterycases', label: 'คดีปริศนา', key: ['caseId'] },
    { name: 'deletedplayers', label: 'บัญชีที่ลบแล้ว', key: ['_id'] }
];
// ใหญ่และไม่คุ้มเก็บ: บันทึกดิบ (มียอดรายวันแล้ว) · log หลังบ้าน 7 วัน · ห้องที่เปิดอยู่
const NOT_BACKED_UP = ['activityarchives', 'serverlogs', 'roomsnapshots'];

// อยู่ในโฟลเดอร์ข้อมูลเสมอ แม้ตั้ง MongoDB ไว้
const SITE_FILES = { 'gameSettings.json': paths.dataFile('gameSettings.json'), 'addedWords.json': paths.dataFile('addedWords.json') };
// ใช้แทนฐานข้อมูลตอนไม่ได้ตั้ง MONGO_URL
const DATA_FILES = {
    'players.json': paths.PLAYERS_FILE,
    'playerStats.json': paths.STATS_FILE,
    'wallets.json': paths.dataFile('wallets.json'),
    'soloStats.json': paths.dataFile('soloStats.json'),
    'setthiGold.json': paths.dataFile('setthiGold.json'),
    'seasons.json': paths.SEASONS_FILE,
    'bannedPlayers.json': paths.BANNED_FILE,
    'adminMessages.json': paths.ADMIN_MESSAGES_FILE,
    'contentMemory.json': paths.dataFile('contentMemory.json'),
    'worldChat.json': paths.WORLD_CHAT_FILE,
    'mysteryCases.json': paths.dataFile('mysteryCases.json'),
    'deletedPlayers.json': paths.dataFile('deletedPlayers.json'),
    'activityArchive.ndjson.daily.json': paths.dataFile('activityArchive.ndjson.daily.json')
};
const CORE_PARTS = new Set([...COLLECTIONS.filter(item => item.core).map(item => item.name), 'players.json', 'playerStats.json', 'wallets.json', 'soloStats.json']);
/** ชื่อไทยของส่วนหนึ่งในชุดสำรอง (wallets หรือ wallets.json → ชิป) */
const labelOf = part => COLLECTIONS.find(item => item.name === part.replace(/\.json$/, '').toLowerCase())?.label || part;

const wait = ms => new Promise(resolve => setTimeout(resolve, ms));
const thaiDay = at => new Date(at + THAI).toISOString().slice(0, 10);
const ejson = () => require('mongoose').mongo.BSON.EJSON;

/** รอบสำรองล่าสุดที่ผ่านมาแล้ว (ตีห้าเวลาไทย) */
function lastSlot(at) {
    const slot = Math.floor((at + THAI) / DAY) * DAY + BACKUP_HOUR * HOUR - THAI;
    return slot > at ? slot - DAY : slot;
}

function hashing(hash, counter = {}) {
    counter.bytes = 0;
    return new Transform({
        transform(chunk, encoding, done) {
            hash.update(chunk);
            counter.bytes += chunk.length;
            done(null, chunk);
        }
    });
}

async function writePart(file, source, signal) {
    const hash = crypto.createHash('sha256'), size = {};
    await pipeline(source, zlib.createGzip(), hashing(hash, size), fs.createWriteStream(file, { mode: 0o600, flush: true }), { signal });
    return { bytes: size.bytes, sha256: hash.digest('hex') };
}

function openPart(file, hash = crypto.createHash('sha256')) {
    return join(fs.createReadStream(file), hashing(hash), zlib.createGunzip(), () => {}).setEncoding('utf8');
}

// แยกบรรทัดเอง: ชื่อคนมีตัวขึ้นบรรทัดแบบอื่น (U+2028) ได้ ตัวอ่านบรรทัดสำเร็จรูปจะตัดแถวขาดครึ่ง
async function* readLines(file, hash) {
    let rest = '';
    for await (const chunk of openPart(file, hash)) {
        const pieces = chunk.split('\n');
        pieces[0] = rest + pieces[0];
        rest = pieces.pop();
        yield* pieces;
    }
    if (rest) yield rest;
}

/** แถวของคอลเลกชันหนึ่งในชุดสำรอง (วันที่/ObjectId กลับมาเป็นชนิดเดิม) */
async function* readRows(folder, name) {
    for await (const line of readLines(path.join(folder, `${name}.ndjson.gz`))) yield ejson().parse(line);
}

/** เนื้อไฟล์ข้อมูลหนึ่งไฟล์ในชุดสำรอง */
async function readFile(folder, name) {
    let text = '';
    for await (const chunk of openPart(path.join(folder, `${name}.gz`))) text += chunk;
    return text;
}

// อ่านไฟล์ที่เขียนลงดิสก์แล้วกลับมาทั้งไฟล์: checksum ตรง ทุกแถวอ่านออก แล้วบอกจำนวนแถว
async function checkPart(folder, part) {
    const file = path.join(folder, part.file), hash = crypto.createHash('sha256');
    let rows = 0;
    if (part.kind === 'collection') {
        for await (const line of readLines(file, hash)) { JSON.parse(line); rows += 1; }
    } else {
        let text = '';
        for await (const chunk of openPart(file, hash)) text += chunk;
        rows = Object.keys(JSON.parse(text) || {}).length;
    }
    if (hash.digest('hex') !== part.sha256) throw new Error('checksum ไม่ตรง');
    return rows;
}

function readManifest(folder) {
    try {
        const manifest = JSON.parse(fs.readFileSync(path.join(folder, 'manifest.json'), 'utf8'));
        return Array.isArray(manifest.parts) ? manifest : null;
    } catch (error) {
        return null;
    }
}

/** ชุดสำรองทั้งหมด ใหม่ → เก่า · good = มีใบสรุปและไฟล์ครบขนาดตรง (ตรวจ checksum ใช้ verifyBackup) */
function listBackups(dir) {
    let names = [];
    try { names = fs.readdirSync(dir); } catch (error) { return []; }
    return names.filter(name => DAY_NAME.test(name)).sort().reverse().map(day => {
        const folder = path.join(dir, day), manifest = readManifest(folder);
        const good = Boolean(manifest) && manifest.parts.every(part => {
            try { return fs.statSync(path.join(folder, part.file)).size === part.bytes; } catch (error) { return false; }
        });
        return { day, folder, good, createdAt: Date.parse(manifest?.createdAt) || 0, source: manifest?.source || null,
            rows: manifest?.rows || 0, bytes: manifest?.bytes || 0, parts: manifest?.parts || [] };
    });
}

/** ตรวจทั้งชุดแบบละเอียด: อ่านทุกไฟล์ นับทุกแถว เทียบกับใบสรุป */
async function verifyBackup(folder) {
    const manifest = readManifest(folder);
    if (!manifest) return { ok: false, problems: ['ไม่มีใบสรุป (manifest.json)'] };
    const problems = [];
    for (const part of manifest.parts) {
        try {
            const rows = await checkPart(folder, part);
            if (rows !== part.rows) problems.push(`${part.name}: ได้ ${rows} จาก ${part.rows} แถว`);
        } catch (error) {
            problems.push(`${part.name}: ${error.message}`);
        }
    }
    return { ok: problems.length === 0, problems };
}

// เก็บ 7 ชุดล่าสุด + ชุดท้ายสุดของแต่ละอาทิตย์ก่อนหน้านั้นอีก 4 อาทิตย์ · รับเฉพาะชุดดี เรียงใหม่ → เก่า
function daysToKeep(backups) {
    const keep = new Set(backups.slice(0, KEEP_DAILY).map(item => item.day));
    const weeks = new Set();
    let weekly = 0;
    for (const { day } of backups) {
        const week = Math.floor((Date.parse(day) / DAY + 3) / 7); // อาทิตย์เริ่มวันจันทร์
        if (weeks.has(week)) continue;
        weeks.add(week);
        if (!keep.has(day) && weekly < KEEP_WEEKLY) { keep.add(day); weekly += 1; }
    }
    return keep;
}

// ข้อมูลหลักที่ชุดก่อนๆ มี แต่ชุดล่าสุดว่างเปล่า = น่าจะมีอะไรลบข้อมูลไป
function emptiedParts(backups) {
    const [newest, ...older] = backups;
    if (!newest) return [];
    const rows = (backup, name) => backup.parts.find(part => part.name === name)?.rows || 0;
    return [...CORE_PARTS].filter(name => rows(newest, name) === 0
        && older.some(backup => backup.source === newest.source && rows(backup, name) >= 20));
}

function databaseInUse() {
    const { isDBConnected, mongoose } = require('./database');
    if (isDBConnected() && mongoose.connection.readyState === 1) return true;
    // ตั้ง MongoDB ไว้แต่ต่อไม่ได้: ไฟล์ในเครื่องเป็นของเก่า ห้ามสำรองแล้วบอกว่าเรียบร้อย
    if (process.env.MONGO_URL) throw new Error('ต่อฐานข้อมูลไม่ได้');
    return false;
}

function openDatabaseCursor(name, batchSize) {
    return require('mongoose').connection.collection(name).find({}, { sort: { _id: 1 }, batchSize });
}

function createBackupManager({
    dir = paths.BACKUP_DIR, now = Date.now, useDatabase = databaseInUse, openCursor = openDatabaseCursor,
    batchSize = 50, pauseMs = 25, onResult = () => {}
} = {}) {
    let running = null, timer = null, retryAt = 0, lastError = null;
    const good = () => listBackups(dir).filter(item => item.good);

    async function* rowsOf(name, counter) {
        const { stringify } = ejson();
        for await (const row of openCursor(name, batchSize)) {
            yield stringify(row) + '\n';
            counter.rows += 1;
            if (counter.rows % batchSize === 0) await wait(pauseMs); // เว็บต้องลื่นระหว่างสำรอง
        }
    }

    async function build(work, signal) {
        const database = useDatabase(), parts = [];
        const files = database ? SITE_FILES : { ...DATA_FILES, ...SITE_FILES };
        for (const { name } of database ? COLLECTIONS : []) {
            const counter = { rows: 0 }, file = `${name}.ndjson.gz`;
            parts.push({ name, kind: 'collection', file, ...await writePart(path.join(work, file), Readable.from(rowsOf(name, counter)), signal), rows: counter.rows });
        }
        for (const [name, source] of Object.entries(files)) {
            if (!fs.existsSync(source)) continue;
            const file = `${name}.gz`;
            parts.push({ name, kind: 'file', file, ...await writePart(path.join(work, file), fs.createReadStream(source), signal) });
        }
        if (!parts.length) throw new Error('ไม่มีข้อมูลให้สำรอง');
        for (const part of parts) {
            const rows = await checkPart(work, part);
            if (part.kind === 'collection' && rows !== part.rows) throw new Error(`อ่าน ${part.name} กลับได้ ${rows} จาก ${part.rows} แถว`);
            part.rows = rows;
            signal.throwIfAborted();
        }
        return { source: database ? 'mongo' : 'files', parts };
    }

    function clean() {
        for (const name of fs.readdirSync(dir)) {
            const folder = path.join(dir, name);
            if (name.startsWith('.tmp-') && Date.now() - fs.statSync(folder).mtimeMs > 2 * HOUR) fs.rmSync(folder, { recursive: true, force: true });
        }
        const all = listBackups(dir), usable = all.filter(item => item.good);
        if (!usable.length) return;
        const oldest = Date.parse(thaiDay(now())) - MAX_AGE_DAYS * DAY;
        const keep = emptiedParts(usable).length ? new Set(usable.map(item => item.day)) : daysToKeep(usable);
        all.forEach((item, index) => {
            const wanted = item.good ? keep.has(item.day) : index < KEEP_DAILY;
            if (item.day !== usable[0].day && (!wanted || Date.parse(item.day) < oldest)) fs.rmSync(item.folder, { recursive: true, force: true });
        });
    }

    async function runOnce() {
        const startedAt = now(), day = thaiDay(startedAt);
        const work = path.join(dir, `.tmp-${day}-${process.pid}-${crypto.randomBytes(3).toString('hex')}`);
        try {
            await fs.promises.mkdir(work, { recursive: true, mode: 0o700 });
            const { source, parts } = await build(work, AbortSignal.timeout(RUN_LIMIT));
            const total = key => parts.reduce((sum, part) => sum + part[key], 0);
            const manifest = { version: 1, day, createdAt: new Date(startedAt).toISOString(), source, rows: total('rows'), bytes: total('bytes'), parts };
            fs.writeFileSync(path.join(work, 'manifest.json'), JSON.stringify(manifest, null, 2), { mode: 0o600, flush: true });
            const target = path.join(dir, day);
            if (fs.existsSync(target)) fs.renameSync(target, `${work}-old`);
            fs.renameSync(work, target);
            retryAt = 0;
            lastError = null;
            console.log(`[backup] ${day} ok: ${manifest.rows} rows, ${(manifest.bytes / 1048576).toFixed(1)} MB`);
            await tidy(`${work}-old`);
            return { ok: true, day, rows: manifest.rows, bytes: manifest.bytes };
        } catch (error) {
            retryAt = now() + RETRY_AFTER;
            lastError = error;
            console.error('[backup] failed:', error.message);
            await tidy(work);
            return { ok: false, error: error.message };
        }
    }

    // เก็บกวาดไม่ได้ ไม่ทำให้ชุดที่สำรองเสร็จแล้วกลายเป็นไม่สำเร็จ
    async function tidy(leftover) {
        try {
            await fs.promises.rm(leftover, { recursive: true, force: true });
            if (!lastError) clean();
        } catch (error) {
            console.error('[backup] cleaning up failed:', error.message);
        }
    }

    function run() {
        if (!running) running = runOnce().then(result => { running = null; onResult(result.ok ? null : lastError); return result; });
        return running;
    }

    function isDue() {
        if (running || now() < retryAt) return false;
        const newest = good()[0];
        return !newest || newest.createdAt < lastSlot(now());
    }

    function start() {
        if (timer) return;
        const check = () => { if (isDue()) void run(); };
        timer = setTimeout(() => {
            check();
            timer = setInterval(check, CHECK_EVERY);
            timer.unref();
        }, START_DELAY);
        timer.unref();
    }

    /** ใช้กับการ์ดสุขภาพของระบบ */
    function status() {
        const backups = good(), newest = backups[0] || null;
        return {
            running: Boolean(running), count: backups.length, bytes: backups.reduce((sum, item) => sum + item.bytes, 0),
            newest: newest && { day: newest.day, createdAt: newest.createdAt, rows: newest.rows, bytes: newest.bytes },
            lastError: lastError ? lastError.message : null, emptied: emptiedParts(backups)
        };
    }

    return { run, start, isDue, status };
}

module.exports = { createBackupManager, listBackups, verifyBackup, readRows, readFile, labelOf, COLLECTIONS, NOT_BACKED_UP };

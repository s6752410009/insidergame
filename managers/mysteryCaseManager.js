/**
 * คลังคดี ปริศนาฆาตกรรม (mode `mystery`) — เคส AI ที่ผ่านการตรวจ + เคส seed 3 เรื่อง
 *
 * ใช้ MongoDB ถ้ามี ไม่งั้นไฟล์ data/mysteryCases.json (env MYSTERY_CASES_FILE)
 * บันทึกแบบหน่วง + เขียนไฟล์แบบ atomic พร้อม .bak (แบบเดียวกับ soloStatsManager)
 */
const fs = require('fs');
const path = require('path');
const { dataFile } = require('./dataPaths');
const contentMemory = require('./contentMemory');
const { aliasOf } = require('./deletedPlayers');
const { reportSave, RETRY_LATER_MS, WRITE_LIMIT_MS } = require('./saveQueue');
const { validateCase, loadSeedCases } = require('../games/mystery/caseSchema');

const MODE = 'mystery';
const REPORT_THRESHOLD = 3;

const records = new Map(); // caseId -> record
const dirty = new Set();
const listeners = [];
let file = null;
let saveTimer = null;
let useDatabase = false;
let Model = null;
let persistBlocked = false;
// โหลดจาก Mongo ไม่สำเร็จตอนบูต: seed ในหน่วยความจำไม่มี plays/reporters จริง — ห้ามเขียนทับของใน DB
let dbLoadFailed = false;

const clone = value => JSON.parse(JSON.stringify(value));
const currentFile = () => process.env.MYSTERY_CASES_FILE || dataFile('mysteryCases.json');

function normalize(raw) {
    if (!raw || typeof raw.caseId !== 'string' || !raw.case) return null;
    return {
        caseId: raw.caseId,
        source: raw.source === 'seed' ? 'seed' : 'ai',
        status: ['verified', 'rejected', 'reported'].includes(raw.status) ? raw.status : 'rejected',
        case: raw.case,
        checks: raw.checks || {},
        plays: Number.isFinite(raw.plays) ? raw.plays : 0,
        reporters: Array.isArray(raw.reporters) ? raw.reporters.filter(r => typeof r === 'string') : [],
        createdAt: raw.createdAt ? new Date(raw.createdAt).toISOString() : new Date().toISOString()
    };
}

function readFile(target) {
    const parsed = JSON.parse(fs.readFileSync(target, 'utf8'));
    return (Array.isArray(parsed) ? parsed : []).map(normalize).filter(Boolean);
}

function loadFromFile() {
    persistBlocked = false;
    if (!fs.existsSync(file)) return;
    try {
        readFile(file).forEach(r => records.set(r.caseId, r));
        return;
    } catch (error) {
        console.error('[mystery] load failed:', error.message);
    }
    try {
        readFile(`${file}.bak`).forEach(r => records.set(r.caseId, r));
        console.error('[mystery] restored from backup file');
    } catch (error) {
        persistBlocked = true; // ไฟล์พังทั้งคู่ — ห้ามเซฟทับ
        console.error('[mystery] backup load failed too — saving disabled:', error.message);
    }
}

function persistFileNow() {
    if (persistBlocked) return;
    try {
        fs.mkdirSync(path.dirname(file), { recursive: true });
        const tmp = `${file}.${process.pid}.tmp`;
        fs.writeFileSync(tmp, JSON.stringify(Array.from(records.values())));
        if (fs.existsSync(file)) fs.copyFileSync(file, `${file}.bak`);
        fs.renameSync(tmp, file);
    } catch (error) {
        console.error('[mystery] save failed:', error.message);
    }
}

async function persistDbNow() {
    const ids = Array.from(dirty);
    dirty.clear();
    const ops = ids.filter(id => records.has(id) && !(dbLoadFailed && records.get(id).source === 'seed')).map(id => {
        const r = records.get(id);
        return {
            updateOne: {
                filter: { caseId: id },
                update: { $set: { source: r.source, status: r.status, case: r.case, checks: r.checks, plays: r.plays, reporters: r.reporters } },
                upsert: true
            }
        };
    });
    if (!ops.length) return;
    try {
        await Model.bulkWrite(ops, { ordered: false, timeoutMS: WRITE_LIMIT_MS });
        reportSave('mystery', null);
    } catch (error) {
        ids.forEach(id => dirty.add(id));
        console.error('[mystery] db save failed:', error.message);
        reportSave('mystery', error);
        scheduleSave(RETRY_LATER_MS);
    }
}

function persistNow() {
    if (saveTimer) {
        clearTimeout(saveTimer);
        saveTimer = null;
    }
    if (!file) return Promise.resolve();
    if (useDatabase) return persistDbNow();
    persistFileNow();
    return Promise.resolve();
}

function markDirty(caseId) {
    dirty.add(caseId);
    scheduleSave(300);
}

function scheduleSave(ms) {
    if (saveTimer) return;
    saveTimer = setTimeout(() => {
        saveTimer = null;
        persistNow();
    }, ms);
    if (saveTimer.unref) saveTimer.unref();
}

function ensureSeeds() {
    loadSeedCases().forEach(seed => {
        const existing = records.get(seed.id);
        if (!existing) {
            records.set(seed.id, {
                caseId: seed.id, source: 'seed', status: 'verified', case: seed,
                checks: { passed: true, seed: true }, plays: 0, reporters: [],
                createdAt: new Date().toISOString()
            });
            markDirty(seed.id);
        } else if (JSON.stringify(existing.case) !== JSON.stringify(seed)) {
            existing.case = seed; // seed ใน repo คือต้นฉบับ
            markDirty(seed.id);
        }
    });
}

async function init() {
    // รอบก่อนอ่านคลังไม่ขึ้น: คดีใหม่ที่ค้างอยู่ต้องลงฐานข้อมูลก่อน ไม่งั้นหายตอนโหลดใหม่
    if (dbLoadFailed && dirty.size) await persistNow();
    if (saveTimer) { clearTimeout(saveTimer); saveTimer = null; }
    records.clear();
    dirty.clear();
    file = currentFile();
    try {
        const { isDBConnected } = require('./database');
        Model = require('./models').MysteryCase;
        useDatabase = Boolean(Model && isDBConnected());
    } catch (error) {
        useDatabase = false;
    }
    dbLoadFailed = false;
    if (useDatabase) {
        try {
            (await Model.find({}).lean()).forEach(doc => {
                const r = normalize({ ...doc, caseId: doc.caseId });
                if (r) records.set(r.caseId, r);
            });
            console.log(`✅ MysteryCaseManager using MongoDB (${records.size} case(s))`);
        } catch (error) {
            // โหลดไม่ได้ก็ยังต้องมีคดี seed ให้เล่น · useDatabase คงไว้ให้คดีใหม่/รายงานบันทึกลง Mongo
            dbLoadFailed = true;
            console.error('[mystery] db load failed — using seed cases only:', error.message);
        }
    } else {
        loadFromFile();
        console.log('📁 MysteryCaseManager using JSON file');
    }
    ensureSeeds();
}

function uniqueId(base) {
    let id = base;
    for (let n = 2; records.has(id); n += 1) id = `${base}-${n}`;
    return id;
}

function addCase(caseObj, { source = 'ai', checks = {} } = {}) {
    const passed = Boolean(checks && checks.passed);
    if (passed) {
        const result = validateCase(caseObj);
        if (!result.ok) throw new Error(`invalid case: ${result.errors.join('; ')}`);
    }
    const stored = clone(caseObj || {});
    const baseId = typeof stored.id === 'string' && stored.id ? stored.id : 'case';
    const caseId = uniqueId(baseId);
    stored.id = caseId;
    const record = {
        caseId, source: source === 'seed' ? 'seed' : 'ai', status: passed ? 'verified' : 'rejected',
        case: stored, checks: clone(checks || {}), plays: 0, reporters: [],
        createdAt: new Date().toISOString()
    };
    records.set(caseId, record);
    markDirty(caseId);
    return clone(record);
}

function onDrawn(listener) {
    if (typeof listener === 'function') listeners.push(listener);
}

// seed ไม่หลุดจากคลังแม้โดนรายงานครบ (AI refill ปิดอยู่ = seed คือทั้งคลัง) — สถานะ reported ไว้ให้แอดมินเห็น
const isDrawable = r => r.status === 'verified' || (r.source === 'seed' && r.status === 'reported');

// record: false = เกมทดสอบ (มีบอท) — เลือกคดีตามความจำของคนจริงได้ แต่ไม่จำว่าเล่นแล้ว ไม่นับรอบเล่น ไม่แจ้ง listener
function drawCase(playerIds = [], { record: countPlay = true } = {}) {
    const pool = Array.from(records.values()).filter(isDrawable).map(r => r.case);
    const chosen = contentMemory.pick(MODE, pool, playerIds, { idOf: c => c.id });
    if (!chosen) return null;
    if (!countPlay) return clone(chosen);
    contentMemory.remember(MODE, chosen.id, playerIds);
    const record = records.get(chosen.id);
    if (record) {
        record.plays += 1;
        markDirty(record.caseId);
    }
    listeners.forEach(listener => {
        try { listener(chosen.id); } catch (error) { console.error('[mystery] onDrawn listener failed:', error.message); }
    });
    return clone(chosen);
}

function report(caseId, playerId) {
    const record = records.get(caseId);
    if (!record) return { status: 'unknown' };
    if (playerId && !record.reporters.includes(playerId)) {
        record.reporters.push(playerId);
        if (record.status === 'verified' && record.reporters.length >= REPORT_THRESHOLD) record.status = 'reported';
        markDirty(caseId);
    }
    return { status: record.status };
}

function freshAiCount() {
    let n = 0;
    records.forEach(r => { if (r.source === 'ai' && r.status === 'verified' && r.plays === 0) n += 1; });
    return n;
}

function list({ status } = {}) {
    return Array.from(records.values()).filter(r => !status || r.status === status).map(clone);
}

/** บัญชีถูกลบ: รายงานยังนับเป็นหนึ่งคน แต่ไม่เก็บรหัสเดิม · คืนจำนวนคดีที่แก้ */
async function forgetReporters(playerIds) {
    const gone = new Set(playerIds), changed = Array.from(records.values()).filter(record => record.reporters.some(id => gone.has(id)));
    if (!changed.length && !dirty.size) return 0;
    changed.forEach(record => {
        record.reporters = record.reporters.map(id => (gone.has(id) ? aliasOf(id) : id));
        dirty.add(record.caseId);
    });
    await persistNow();
    if (useDatabase && dirty.size) throw new Error('mystery cases not saved');
    return changed.length;
}

module.exports = { init, isLoaded: () => !dbLoadFailed, addCase, drawCase, report, freshAiCount, list, onDrawn, forgetReporters, persistNow };

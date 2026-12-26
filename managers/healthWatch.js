'use strict';
/**
 * สุขภาพของเว็บ: เรื่องที่เจ้าของเว็บต้องรู้ รวมไว้ที่เดียว (คำอธิบายแต่ละเรื่อง docs/backup-and-health.md)
 * ใช้กับการ์ดบนหน้าแอดมิน · แถบเตือนของแอดมินเว็บ · ข้อความเข้า Discord/Slack เมื่อตั้ง ALERT_WEBHOOK_URL
 *
 * ทุก 1 นาทีสรุปเป็นรายการปัญหาสั้นๆ: ต่อฐานข้อมูลไม่ได้ · บันทึกไม่ผ่าน · ข้อมูลสำรองขาด · พื้นที่ใกล้เต็ม · error ซ้ำ · หน่วยความจำ · งานเบื้องหลังค้าง
 * ป้ายต้องไม่กะพริบ: เรื่องที่สะดุดได้ต้องเสียติดกันถึงเตือน ดีติดกันถึงหาย · ตัวเลขมีเส้นขึ้นกับเส้นลงคนละค่า
 * ตัวอื่นบอกผลงานของตัวเองด้วย report('wallets', error|null)
 */
const fs = require('node:fs');
const os = require('node:os');
const v8 = require('node:v8');
const { dataFile } = require('./dataPaths');
const { labelOf } = require('./backupManager');
const { isNoRoom } = require('./saveQueue');

const MINUTE = 60000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;
const THAI = 7 * HOUR;
const MB = 1024 * 1024;
const CHECK_EVERY = Number(process.env.HEALTH_CHECK_MS) || MINUTE;
const SIZE_EVERY = 10 * MINUTE;
const QUOTA_MB = Number(process.env.DB_QUOTA_MB) || 512; // แบบฟรีของ Atlas
const QUIET_FOR = 4 * HOUR; // ข้อความเข้า Discord/Slack: เรื่องเดิมไม่บอกซ้ำในช่วงนี้
const MAX_ERRORS = 200;
const WARNING = 1, SERIOUS = 2, LEVELS = ['', 'warning', 'serious'];

// [ขึ้นเมื่อถึง, ลงเมื่อต่ำกว่า] ของคำเตือนและเรื่องด่วน
const SPACE_LINES = [[80, 75], [90, 87]];
const MEMORY_LINES = [[85, 78], [95, 90]];
const ERROR_LINES = [[100, 50], [1000, 500]];

const SAVES = {
    players: 'ผู้เล่น', bans: 'รายการแบน', stats: 'สถิติ', wallets: 'ชิป', solo: 'เกมเล่นคนเดียว', gold: 'เหรียญเศรษฐี',
    season: 'ตารางซีซัน', rooms: 'ห้องที่เปิดอยู่', support: 'ข้อความถึงแอดมิน', 'content-memory': 'โจทย์ที่เคยเจอ',
    'deleted-accounts': 'บัญชีที่ลบแล้ว', mystery: 'คดีปริศนา', 'world-chat': 'แชทโลก', activity: 'บันทึกกิจกรรม', 'server-logs': 'บันทึกเซิร์ฟเวอร์'
};
// งานเบื้องหลังที่ลองใหม่เอง ไม่เกี่ยวกับการบันทึก: เตือนเมื่อไม่ผ่านเกิน 1 ชม.
const JOBS = { erase: 'ลบข้อมูลของบัญชีที่ลบแล้วยังไม่ครบ', trim: 'ลบบันทึกกิจกรรมเก่าไม่สำเร็จ' };
const OVER = {
    database: 'ต่อฐานข้อมูลได้แล้ว', saves: 'บันทึกข้อมูลได้ครบแล้ว', backup: 'สำรองข้อมูลได้ตามปกติแล้ว', space: 'พื้นที่ฐานข้อมูลลดลงแล้ว',
    errors: 'ข้อผิดพลาดซ้ำหยุดแล้ว', memory: 'หน่วยความจำลดลงแล้ว', erase: 'ลบข้อมูลของบัญชีที่ลบครบแล้ว',
    trim: 'ลบบันทึกกิจกรรมเก่าได้แล้ว'
};

const thaiFormat = options => new Intl.DateTimeFormat('th-TH', { timeZone: 'Asia/Bangkok', ...options });
const TIME = thaiFormat({ hour: '2-digit', minute: '2-digit' });
const DATE = thaiFormat({ day: 'numeric', month: 'short' });
const LONG_DATE = thaiFormat({ day: 'numeric', month: 'short', year: 'numeric' });
const number = value => Math.round(value).toLocaleString('en-US');
const size = bytes => `${number(bytes / MB)} MB`;
const dayNumber = at => Math.floor((at + THAI) / DAY);

/** ระดับจากตัวเลข · was = ระดับที่กำลังเตือนอยู่ (ใช้เส้นลงแทนเส้นขึ้น) */
const levelOf = (value, was, lines) => lines.reduce((level, [up, down], i) => (value >= (was > i ? down : up) ? i + 1 : level), 0);

function within(promise, ms) {
    let timer;
    return Promise.race([promise, new Promise((_, reject) => { timer = setTimeout(() => reject(new Error('ตอบช้าเกินไป')), ms); })])
        .finally(() => clearTimeout(timer));
}

/** พื้นที่ที่ใช้อยู่ตามที่ Atlas แบบฟรีนับ: ข้อมูล + ดัชนี */
async function databaseSize() {
    const { dataSize, indexSize } = await require('mongoose').connection.db.stats();
    return dataSize + indexSize;
}

const mongo = {
    expected: () => Boolean(process.env.MONGO_URL),
    async ping() {
        const { connection } = require('mongoose');
        if (connection.readyState !== 1) throw new Error('ไม่ได้ต่ออยู่');
        await connection.db.command({ ping: 1 });
    },
    size: databaseSize
};

/** เพดานของ container หรือของ Node เอง ดูอันที่ใกล้เต็มกว่า */
function memoryUse() {
    const { rss, heapUsed } = process.memoryUsage(), container = process.constrainedMemory(), machine = os.totalmem();
    const limit = container > 0 && container < machine ? container : machine, heap = v8.getHeapStatistics().heap_size_limit;
    return heapUsed / heap > rss / limit ? { used: heapUsed, limit: heap } : { used: rss, limit };
}

/** Discord กับ Slack รับคนละแบบ */
function alertBody(url, text) {
    const discord = /(^|\.)discord(app)?\.com$/.test(URL.parse(url)?.hostname || '');
    return discord ? { content: text, allowed_mentions: { parse: [] } } : { text };
}

function createHealthWatch({
    now = () => Date.now(), backup = () => null, activity = () => '', database = mongo, memory = memoryUse, siteUrl = 'http://localhost',
    quotaMb = QUOTA_MB, webhook = process.env.ALERT_WEBHOOK_URL || '', waitMs = 5000
} = {}) {
    const startedAt = now();
    const failing = new Map(); // งานที่ครั้งล่าสุดไม่ผ่าน → { since, noRoom }
    const states = new Map(); // เรื่อง → { bad, good, shown }
    const seen = new Map(); // error แบบเดียวกัน → จำนวนต่อนาที
    const all = new Map();
    let problems = [], downSince = 0, bytes = 0, sizeAt = -Infinity, checkedAt = 0, checking = null, timer = null;

    // ---------- เวลาแบบคนอ่าน ----------
    function when(at) {
        const days = dayNumber(now()) - dayNumber(at);
        return `${days === 0 ? 'วันนี้' : days === 1 ? 'เมื่อวาน' : DATE.format(at)} ${TIME.format(at)}`;
    }
    const since = at => (dayNumber(now()) === dayNumber(at) ? `ตั้งแต่ ${TIME.format(at)}` : `ตั้งแต่${/^\d/.test(when(at)) ? ' ' : ''}${when(at)}`);

    // ---------- รับเรื่องจากส่วนอื่น ----------
    /** ผลของงานหนึ่งอย่าง: error = ยังไม่ผ่าน · null = ผ่านแล้ว */
    function report(key, error) {
        if (!error) failing.delete(key);
        else failing.set(key, { since: failing.has(key) ? failing.get(key).since : now(), noRoom: isNoRoom(error) });
    }

    const minute = () => Math.floor(now() / MINUTE);
    const add = counts => counts.set(minute(), (counts.get(minute()) || 0) + 1);
    function lastHour(counts) {
        let sum = 0;
        counts.forEach((count, at) => { if (at <= minute() - 60) counts.delete(at); else sum += count; });
        return sum;
    }

    function countError(text) {
        add(all);
        // รหัสกับตัวเลขต่างกันทุกครั้ง ตัดออกจึงรวมเป็นเรื่องเดียวกันได้
        const key = String(text).replace(/\b[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}\b/gi, '#').replace(/\d+/g, '#').slice(0, 200);
        if (!seen.has(key) && seen.size >= MAX_ERRORS) {
            const [least] = [...seen].map(([name, counts]) => [name, lastHour(counts)]).sort((a, b) => a[1] - b[1])[0];
            seen.delete(least);
        }
        if (!seen.has(key)) seen.set(key, new Map());
        add(seen.get(key));
    }

    function mostRepeated() {
        let top = { count: 0, text: '' };
        seen.forEach((counts, text) => {
            const count = lastHour(counts);
            if (!count) seen.delete(text);
            else if (count > top.count) top = { count, text };
        });
        return top;
    }

    // ---------- แต่ละเรื่อง: null = ปกติ ----------
    const shown = id => states.get(id)?.shown?.level || 0;
    const percent = () => bytes / MB / quotaMb * 100;

    function databaseProblem() {
        return downSince && { level: SERIOUS, since: downSince, title: `ต่อฐานข้อมูลไม่ได้${since(downSince)}`,
            detail: 'เว็บยังเปิดอยู่ แต่ของใหม่ยังไม่ถูกเก็บ อย่าเพิ่งรีสตาร์ต · ดูสถานะได้ที่หน้า MongoDB Atlas' };
    }

    function waitingSaves() {
        return [...failing].filter(([key]) => !JOBS[key]).map(([key, value]) => ({ ...value, name: SAVES[key] || 'อื่นๆ' }));
    }

    function savesProblem() {
        const waiting = waitingSaves();
        if (!waiting.length) return null;
        const first = Math.min(...waiting.map(item => item.since)), noRoom = waiting.some(item => item.noRoom);
        return { level: SERIOUS, since: first, title: `${noRoom ? 'พื้นที่ฐานข้อมูลเต็ม บันทึกไม่ได้' : 'บันทึกข้อมูลไม่ผ่าน'}${since(first)}`,
            detail: `ยังไม่ได้เก็บ: ${[...new Set(waiting.map(item => item.name))].join(', ')} · ${noRoom ? 'เพิ่มพื้นที่ที่ MongoDB Atlas แล้วระบบบันทึกต่อเอง' : 'ระบบลองใหม่เองเรื่อยๆ'} อย่าเพิ่งรีสตาร์ต` };
    }

    function backupProblem() {
        const state = backup();
        if (!state) return null;
        const { newest, lastError, emptied } = state;
        const about = [newest ? `ชุดล่าสุดที่ใช้ได้ ${when(newest.createdAt)}` : '', 'ระบบลองใหม่เองทุก 1 ชม.', lastError].filter(Boolean).join(' · ');
        if (emptied.length) return { level: SERIOUS, title: `ข้อมูลหายไปทั้งก้อน: ${emptied.map(labelOf).join(', ')}`, detail: 'ชุดสำรองวันก่อนๆ ยังอยู่ครบ กู้คืนได้' };
        if (newest && now() - newest.createdAt > 2 * DAY) return { level: SERIOUS, title: 'สำรองข้อมูลล่าสุดเกิน 2 วัน', detail: about };
        if (!newest && now() - startedAt > 2 * HOUR) return { level: SERIOUS, title: 'ยังไม่มีข้อมูลสำรองเลย', detail: about };
        return lastError ? { level: WARNING, title: 'สำรองข้อมูลรอบล่าสุดไม่สำเร็จ', detail: about } : null;
    }

    function spaceProblem() {
        const level = levelOf(percent(), shown('space'), SPACE_LINES);
        return level && { level, title: `พื้นที่ฐานข้อมูลใช้ไป ${number(percent())}%`, detail: `${size(bytes)} จาก ${number(quotaMb)} MB · ถ้าเต็ม เว็บจะบันทึกอะไรไม่ได้เลย ควรเพิ่มพื้นที่ที่ MongoDB Atlas` };
    }

    function errorsProblem() {
        const { count, text } = mostRepeated(), level = levelOf(count, shown('errors'), ERROR_LINES);
        return level && { level, title: `ข้อผิดพลาดซ้ำ ${number(count)} ครั้งใน 1 ชม.`, detail: text };
    }

    function memoryProblem() {
        const { used, limit } = memory(), share = used / limit * 100, level = levelOf(share, shown('memory'), MEMORY_LINES);
        return level && { level, title: `หน่วยความจำใช้ไป ${number(share)}%`, detail: `${size(used)} จาก ${size(limit)} · ถ้าเต็ม เว็บจะปิดแล้วเปิดใหม่เอง คนที่เล่นอยู่จะหลุดชั่วครู่` };
    }

    function jobProblem(key) {
        const late = failing.get(key);
        return late && now() - late.since > HOUR && { level: WARNING, title: JOBS[key], detail: 'ระบบลองใหม่เองเรื่อยๆ' };
    }

    /** ต้องเสียติดกัน on รอบถึงเตือน ดีติดกัน off รอบถึงหาย */
    function settle(id, found, { on = 1, off = 1 } = {}) {
        const state = states.get(id) || { bad: 0, good: 0, shown: null };
        states.set(id, state);
        if (found) {
            state.good = 0;
            state.bad += 1;
            if (state.shown || state.bad >= on) state.shown = { since: state.shown?.since || now(), ...found, id };
        } else {
            state.bad = 0;
            state.good += 1;
            if (state.good >= off) state.shown = null;
        }
        state.over = !found && state.good >= off;
    }

    // ---------- รอบตรวจ ----------
    async function measure() {
        if (!database.expected()) return;
        try {
            await within(database.ping(), waitMs);
            downSince = 0;
        } catch (error) {
            downSince = downSince || now();
            return;
        }
        if (now() - sizeAt < SIZE_EVERY - MINUTE / 2) return;
        try {
            bytes = await within(database.size(), waitMs);
            sizeAt = now();
        } catch (error) { /* ใช้ค่าเดิมไปก่อน */ }
    }

    function check() {
        if (!checking) {
            checking = measure().then(async () => {
                settle('database', databaseProblem(), { on: 2, off: 2 });
                settle('saves', savesProblem(), { on: 2, off: 2 });
                settle('backup', backupProblem());
                settle('space', spaceProblem());
                settle('errors', errorsProblem());
                settle('memory', memoryProblem(), { on: 5 });
                Object.keys(JOBS).forEach(key => settle(key, jobProblem(key)));
                problems = [...states.values()].map(state => state.shown).filter(Boolean).sort((a, b) => b.level - a.level || a.since - b.since);
                checkedAt = now();
                await tell();
            }).finally(() => { checking = null; });
        }
        return checking;
    }

    // ---------- ข้อความเข้า Discord/Slack ----------
    const memoryFile = dataFile('healthAlerts.json');
    let told = null; // เรื่อง → { level ที่บอกไปแล้ว, quietUntil } · เก็บลงไฟล์ เปิดเว็บใหม่จะได้ไม่บอกซ้ำ
    function loadTold() {
        try { return JSON.parse(fs.readFileSync(memoryFile, 'utf8')) || {}; } catch (error) { return {}; }
    }

    async function tell() {
        if (!webhook) return;
        told = told || loadTold();
        const news = [];
        states.forEach((state, id) => {
            const last = told[id] || { level: 0, quietUntil: 0 };
            if (state.shown && state.shown.level > last.level && now() >= last.quietUntil) {
                told[id] = { level: state.shown.level, quietUntil: now() + QUIET_FOR };
                news.push(`${state.shown.level === SERIOUS ? '🔴' : '🟠'} ${host}: ${state.shown.title}\nดูที่ ${siteUrl}/admin`);
            } else if (state.over && last.level) {
                told[id] = { level: 0, quietUntil: last.quietUntil };
                news.push(`✅ ${host}: ${OVER[id]}`);
            }
        });
        if (!news.length) return;
        // จดก่อนส่ง: ส่งไม่ถึงก็ไม่ส่งซ้ำ ดีกว่าส่งรัว
        try { fs.writeFileSync(memoryFile, JSON.stringify(told)); } catch (error) { console.error('[health] cannot remember alerts:', error.message); }
        await Promise.all(news.map(async text => {
            try {
                const response = await fetch(webhook, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(alertBody(webhook, text)), signal: AbortSignal.timeout(waitMs) });
                await response.body?.cancel();
            } catch (error) { /* ปลายทางมีปัญหา ไม่เกี่ยวกับเว็บ */ }
        }));
    }
    const host = URL.parse(siteUrl)?.host || 'เว็บ';

    // ---------- ให้หน้าเว็บ ----------
    function snapshot() {
        const { used, limit } = memory(), saved = backup(), waiting = waitingSaves(), top = mostRepeated(), errors = lastHour(all), completeFrom = activity();
        const backupText = saved?.newest ? when(saved.newest.createdAt) : saved?.running ? 'กำลังทำชุดแรก' : 'ยังไม่มี';
        const databaseText = !database.expected() ? 'เก็บเป็นไฟล์ในเครื่อง' : downSince ? 'ต่อไม่ได้' : sizeAt < 0 ? 'ต่อได้' : `${size(bytes)} จาก ${number(quotaMb)} MB (${number(percent())}%)`;
        return {
            checkedAt: checkedAt ? TIME.format(checkedAt) : '',
            problems: problems.map(({ id, level, title, detail }) => ({ id, level: LEVELS[level], title, detail })),
            facts: [
                { id: 'saves', label: 'บันทึกข้อมูล', value: waiting.length ? `ยังไม่ผ่าน ${waiting.length} อย่าง` : 'ผ่านหมด' },
                { id: 'backup', label: 'สำรองล่าสุด', value: backupText, note: saved?.count ? `เก็บไว้ ${saved.count} ชุด (${size(saved.bytes)})` : '' },
                { id: 'database', label: 'ฐานข้อมูล', value: databaseText },
                { id: 'activity', label: 'บันทึกกิจกรรม', value: completeFrom ? `เก็บครบตั้งแต่ ${LONG_DATE.format(Date.parse(completeFrom))}` : 'เก็บครบทุกรายการ',
                    note: completeFrom ? 'ก่อนหน้านั้นลบรายการย่อยแล้ว ยอดรายวันกับเริ่ม/จบเกมยังอยู่' : database.expected() ? 'พื้นที่เกิน 70% จะลบรายการย่อยเก่ากว่า 90 วัน' : '' },
                { id: 'errors', label: 'ข้อผิดพลาดใน 1 ชม.', value: errors ? `${number(errors)} ครั้ง` : 'ไม่มี', note: top.count > 1 ? `ซ้ำที่สุด ${number(top.count)} ครั้ง: ${top.text}` : '' },
                { id: 'memory', label: 'หน่วยความจำ', value: `${size(used)} จาก ${size(limit)} (${number(used / limit * 100)}%)` }
            ]
        };
    }

    const serious = () => problems.find(problem => problem.level === SERIOUS);

    function start() {
        if (timer) return;
        const round = () => check().catch(error => console.error('[health] check failed:', error.message));
        timer = setInterval(round, CHECK_EVERY);
        timer.unref();
        round();
    }

    return {
        report, countError, check, start, snapshot, remembered: () => seen.size,
        isSerious: () => Boolean(serious()), seriousTitle: () => serious()?.title || ''
    };
}

module.exports = { createHealthWatch, alertBody, databaseSize, QUOTA_MB };

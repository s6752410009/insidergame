/**
 * ศึกปากซอย (solo) — server ตัดสินผลเอง
 *
 * client ส่ง { runId, mode, stageId, seed, deck, dish, dishLv, dish2, dishLv2, ability, units, parts, log:[[tick, action, arg], ...] }
 * verifyResult() เล่นซ้ำทั้งรอบแบบแบ่งช่วงสั้นๆ (ไม่บล็อก event loop) แล้ว recordResult() รวมผลลงสถิติ
 * ดาว/คะแนน/เหรียญที่ client ส่งมาไม่ถูกใช้เลย · เลเวลที่อ้างต้องไม่เกินที่มีจริง
 */
const crypto = require('crypto');
const D = require('../../public/js/solo/soi-defs');
const S = require('../../public/js/solo/soi-stages');
const C = require('../../public/js/solo/soi-core');
const P = require('../../public/js/solo/soi-progress');

const GAME_ID = 'soi';
const SLICE_MS = 8;             // เล่นซ้ำต่อช่วงไม่เกินเท่านี้ แล้วคืนคิวให้งานอื่น
const MAX_ACTIVE = 2, MAX_WAITING = 24;
const START_RETRY_MS = 60 * 1000;       // /daily/start ซ้ำด้วย runId เดิมในช่วงนี้ = เน็ตหลุด ไม่ใช่โหลดหน้าใหม่
const PAUSE_BUDGET_MS = 60 * 60 * 1000; // รอบรายวัน: เวลาพัก + เวลาส่งผลซ้ำ รวมกันได้ไม่เกินนี้
const TOWER_TTL_MS = 12 * 60 * 60 * 1000;
const MAX_SPEED = 8;                    // หน้าเว็บเร่งได้ถึง x8
const DAILY_SECRET = process.env.SOI_DAILY_SECRET || process.env.SESSION_SECRET || 'soi-daily';
const DEBUG_ACTIONS = ['reveal', 'unlock', 'lock', 'money', 'killall', 'spawn', 'skip', 'freeze', 'bosshp', 'relic', 'win', 'charge'];
const RUN_ID = /^[a-z0-9-]{6,40}$/;

function fail(message) { throw new Error(message); }
/** ยังไม่ได้ตรวจ ไม่ใช่ผลผิด: client เก็บรอบไว้แล้วส่งใหม่ได้ */
function busy(message, status) { throw Object.assign(new Error(message), { status, retry: true }); }

/** seed ของวัน: เดาล่วงหน้าไม่ได้ */
function dailySeed(date) { return `daily-${date}-${crypto.createHmac('sha256', DAILY_SECRET).update(`soi|${date}`).digest('hex').slice(0, 10)}`; }
const dailySetup = seed => S.dailySetup(seed, C.hashString(seed));

/** รอบจัดอันดับของวันนั้นจบแล้ว (มีผล หรือถูกทิ้งไป) — หลังจากนี้เป็นการซ้อม */
function dailyClosed(data, date) { return Boolean(data.daily.last && data.daily.last.date === date); }
function abandonDaily(data, date) { data.daily.last = { date, score: 0, ticks: 0, floors: 0, abandoned: true }; return data; }

/** ตรวจทุกอย่างที่ไม่ต้องเล่นซ้ำ → { duplicate } หรือ { run, date } */
function inspect(prevData, payload, now) {
    const body = payload && typeof payload === 'object' && !Array.isArray(payload) ? payload : {};
    const data = P.normalize(prevData);
    if (typeof body.runId !== 'string' || !RUN_ID.test(body.runId)) fail('ข้อมูลรอบนี้ไม่ครบ');
    if (data.recent.some(r => r.runId === body.runId)) return { duplicate: true, data };
    const bad = C.checkRun(body);
    if (bad === 'debug') fail('รอบทดสอบของแอดมิน ไม่บันทึกผล');
    if (bad) fail('ข้อมูลการเล่นไม่ถูกต้อง');

    let date = null;
    if (body.mode === 'daily') {
        date = P.dateFromDailySeed(body.seed);
        const today = P.bangkokDate(now);
        if (!date || (date !== today && date !== P.shiftDate(today, -1)) || body.seed !== dailySeed(date)) fail('ศึกประจำวันนี้หมดเวลาแล้ว');
        if (!dailyClosed(data, date)) {
            const open = data.daily.open;
            if (!open || open.date !== date) fail('ยังไม่ได้เริ่มศึกประจำวัน');
            if (open.runId !== body.runId) fail('เล่นรอบจัดอันดับให้จบก่อน แล้วค่อยซ้อม');
        }
    } else if (body.seed.startsWith('daily-') || body.seed.startsWith('tower-') !== (body.mode === 'tower')) fail('ข้อมูลการเล่นไม่ถูกต้อง');
    else if (data.recent.some(r => r.seed === body.seed && r.mode === body.mode)) fail('รอบนี้ส่งผลไปแล้ว');
    if (body.mode === 'tower') {
        const open = data.tower.open;
        if (!open || open.runId !== body.runId || open.seed !== body.seed) fail('ยังไม่ได้เริ่มหอคอยรอบนี้');
        if (now.getTime() - open.at > TOWER_TTL_MS) fail('รอบนี้หมดเวลาแล้ว');
    }
    if ((body.mode === 'campaign' || body.mode === 'hard') && !P.isUnlocked(data, body.stageId, body.mode === 'hard')) fail('ด่านนี้ยังไม่ปลดล็อก');
    const built = P.buildRun(data, body, body.mode === 'daily' ? dailySetup(body.seed) : null);
    if (built.error) fail(built.error);
    built.run.log = body.log;
    return { run: built.run, date, data, runId: body.runId };
}

function settle(replay) {
    if (replay.error) fail(replay.error === 'unfinished' ? 'รอบนี้ยังเล่นไม่จบ' : 'ผลนี้ไม่ตรงกับการเล่น');
    const result = C.result(replay.game);
    if (result.debug) fail('รอบทดสอบของแอดมิน ไม่บันทึกผล');
    return result;
}

// ---------- คิวเล่นซ้ำ ----------
let active = 0;
const waiting = [];
const busyPlayers = new Set();
async function acquire() {
    if (active < MAX_ACTIVE) { active++; return; }
    if (waiting.length >= MAX_WAITING) busy('ระบบกำลังตรวจผลหลายคน ลองใหม่อีกครั้ง', 503);
    await new Promise(resolve => waiting.push(resolve));
}
function release() {
    const next = waiting.shift();
    if (next) next(); else active--;
}
function replayChunked(run) {
    const r = C.createReplay(run);
    return new Promise((resolve, reject) => {
        const slice = () => {
            try {
                const until = Date.now() + SLICE_MS;
                while (!r.run(60)) if (Date.now() >= until) { setImmediate(slice); return; }
                resolve(r);
            } catch (error) { reject(error); }
        };
        slice();
    });
}

/** เรียกก่อน recordResult (app.js) — ส่วนที่กินเวลา ทำแบบ async */
async function verifyResult(prevData, payload, ctx) {
    const info = inspect(prevData, payload, ctx.now);
    if (info.duplicate) return null;
    if (busyPlayers.has(ctx.playerId)) busy('กำลังตรวจผลรอบก่อนอยู่ รอสักครู่', 429);
    busyPlayers.add(ctx.playerId);
    try {
        await acquire();
        try { return { runId: info.runId, result: settle(await replayChunked(info.run)) }; }
        finally { release(); }
    } finally { busyPlayers.delete(ctx.playerId); }
}

function recordResult(prevData, payload, ctx) {
    const now = ctx && ctx.now ? ctx.now : new Date();
    const info = inspect(prevData, payload, now); // ตรวจซ้ำกับข้อมูลล่าสุด (ระหว่างรอเล่นซ้ำอาจเปลี่ยนไปแล้ว)
    if (info.duplicate) return info.data;
    let result = ctx && ctx.verified && ctx.verified.runId === info.runId ? ctx.verified.result : null;
    if (!result) {
        const r = C.createReplay(info.run);
        while (!r.run(5000)) { /* ไม่มี ctx.verified = เรียกตรง (เทสต์) */ }
        result = settle(r);
    }
    const played = result.ticks / C.HZ * 1000;
    const tooFast = passed => passed < played / MAX_SPEED * 0.95 - 3000;
    let ranked = false;
    if (info.run.mode === 'daily' && !dailyClosed(info.data, info.date)) { // inspect รับรองแล้วว่า open เป็นของรอบนี้
        const passed = now.getTime() - info.data.daily.open.at;
        if (tooFast(passed)) fail('เวลาเร็วเกินกว่าที่คนเล่นได้');
        ranked = passed <= played + PAUSE_BUDGET_MS;
        if (!ranked) abandonDaily(info.data, info.date).daily.last.late = true; // ส่งช้า ไม่ใช่ออกกลางคัน
    }
    if (info.run.mode === 'tower') {
        if (tooFast(now.getTime() - info.data.tower.open.at)) fail('เวลาเร็วเกินกว่าที่คนเล่นได้');
        info.data.tower.open = null;
    }
    return P.mergeRun(info.data, { runId: info.runId, result, ranked, date: info.date }, now.toISOString());
}
/** ส่งผลรอบเดิมซ้ำ → app.js ไม่ต้องจด log จบเกมอีกบรรทัด */
function isRepeat(prevData, payload) { return Boolean(prevData && Array.isArray(prevData.recent) && payload && prevData.recent.some(r => r.runId === payload.runId)); }

function summary(data) {
    if (!data || !data.plays) return null;
    const bits = [`★ ${Number(data.totalStars) || 0}/${S.STAGES.length * 3}`];
    if (data.tower && data.tower.bestFloor) bits.push(`หอคอยชั้น ${data.tower.bestFloor}`);
    const streak = P.liveStreak(data, P.bangkokDate(new Date()));
    if (streak > 1) bits.push(`รายวันติดกัน ${streak} วัน`);
    return bits.join(' · ');
}
function leaderboardEntry(data) {
    const t = data && data.tower;
    if (!t || !t.best) return null;
    return { score: t.best, label: `ชั้น ${t.bestFloor} · ${t.best.toLocaleString('en-US')} คะแนน` };
}
function dailyEntry(date) {
    return data => {
        const last = data && data.daily && data.daily.last;
        if (!last || last.date !== date || last.abandoned) return null;
        return { score: last.score, label: `${last.score.toLocaleString('en-US')} คะแนน · ยก ${last.floors}/${S.DAILY_ROUNDS}` };
    };
}
/** รายละเอียดใน log หลังบ้าน (จากผลที่ server คิดเอง) */
function logFields(data) {
    const r = data && data.lastResult;
    if (!r) return {};
    return { mode: r.mode, stageId: r.stageId, win: r.win, score: r.score, stars: r.stars, floors: r.floors, seconds: Math.round(r.ticks / C.HZ), ranked: r.ranked };
}

function registerRoutes(router, helpers) {
    const { getPlayerId, soloStats, rateLimit, ensurePersistedPlayer, log, adminLog, isSiteAdmin, leaderboard } = helpers;
    router.use((req, res, next) => { res.set('Cache-Control', 'no-store'); next(); });
    const admin = playerId => Boolean(playerId && typeof isSiteAdmin === 'function' && isSiteAdmin(playerId));

    function identify(req, res, bucket, max) {
        const playerId = getPlayerId(req);
        if (!playerId) { res.status(403).json({ success: false, error: 'เปิดหน้าใหม่แล้วลองอีกครั้ง' }); return null; }
        if (!rateLimit(`${GAME_ID}:${bucket}:${playerId}`, max, 60 * 1000)) { res.status(429).json({ success: false, error: 'กดถี่เกินไป รอสักครู่', retry: true }); return null; }
        return playerId;
    }
    const post = (path, bucket, max, handler) => router.post(path, async (req, res) => {
        if (!req.is('application/json')) return res.status(415).json({ success: false, error: 'ส่งข้อมูลผิดรูปแบบ' });
        const playerId = identify(req, res, bucket, max);
        if (!playerId) return undefined;
        try {
            await ensurePersistedPlayer(playerId);
        } catch (error) {
            return res.status(503).json({ success: false, error: 'ระบบไม่ว่างชั่วคราว ลองใหม่อีกครั้ง', retry: true });
        }
        // หลังจากนี้ไม่มี await: อ่าน-แก้-เขียนในจังหวะเดียว
        return handler(req.body && typeof req.body === 'object' ? req.body : {}, playerId, res);
    });
    const read = playerId => P.normalize(soloStats.getData(playerId, GAME_ID));
    function dailyInfo(data, now) {
        const date = P.bangkokDate(now), seed = dailySeed(date), setup = dailySetup(seed);
        const open = data && data.daily.open && data.daily.open.date === date ? data.daily.open : null;
        const last = data && data.daily.last && data.daily.last.date === date ? data.daily.last : null;
        // seed ออกให้ตอน /daily/start เท่านั้น (ไม่งั้นซ้อมก่อนเริ่มรอบจัดอันดับได้) · สำรับกับกติกาดูก่อนได้
        return { date, seed: last ? seed : null, deck: setup.deck, units: setup.units, dish: setup.dish, dishLv: setup.dishLv, dish2: setup.dish2, dishLv2: setup.dishLv2, ability: setup.ability, modifiers: setup.modifiers, rounds: S.DAILY_ROUNDS, started: Boolean(open), closed: Boolean(last), rankedRunId: open ? open.runId : null, openAgeMs: open ? now.getTime() - open.at : 0, startRetryMs: START_RETRY_MS, result: last, streak: data ? P.liveStreak(data, date) : 0 };
    }

    router.get('/state', (req, res) => {
        const playerId = getPlayerId(req), now = new Date();
        const data = playerId ? read(playerId) : P.normalize(null);
        res.json({ success: true, data, daily: dailyInfo(data, now), missions: P.missionList(data, P.bangkokDate(now)), isAdmin: admin(playerId) });
    });
    // รอบแรกที่ "เริ่ม" ของวันคือรอบจัดอันดับ (กันซ้อมก่อนแล้วค่อยส่งรอบดีสุด)
    post('/daily/start', 'daily', 20, (body, playerId, res) => {
        const now = new Date(), data = read(playerId), date = P.bangkokDate(now);
        if (typeof body.runId !== 'string' || !RUN_ID.test(body.runId)) return res.status(400).json({ success: false, error: 'ข้อมูลรอบนี้ไม่ครบ' });
        const open = data.daily.open && data.daily.open.date === date ? data.daily.open : null;
        let ranked = false, abandoned = false;
        if (!dailyClosed(data, date)) {
            if (!open) { data.daily.open = { date, runId: body.runId, at: now.getTime() }; ranked = true; }
            else if (open.runId === body.runId && now.getTime() - open.at < START_RETRY_MS) ranked = true;
            else { abandonDaily(data, date); abandoned = true; } // เริ่มใหม่ทั้งที่รอบแรกยังไม่จบ = ทิ้งรอบแรก
            soloStats.setData(playerId, GAME_ID, data);
        }
        return res.json({ success: true, ranked, abandoned, seed: dailySeed(date), pauseBudgetSec: PAUSE_BUDGET_MS / 1000, daily: { ...dailyInfo(data, now), seed: dailySeed(date) } });
    });
    router.get('/daily/leaderboard', (req, res) => {
        const date = P.bangkokDate(new Date());
        res.json({ success: true, date, entries: leaderboard(dailyEntry(date), { order: 'desc', limit: 20 }) });
    });
    // หอคอย: server ออก seed ให้ (เลือก seed ง่ายๆ มาเล่นไม่ได้) และรอบต้องใช้เวลาจริง
    post('/tower/start', 'tower', 20, (body, playerId, res) => {
        if (typeof body.runId !== 'string' || !RUN_ID.test(body.runId)) return res.status(400).json({ success: false, error: 'ข้อมูลรอบนี้ไม่ครบ' });
        const now = Date.now(), data = read(playerId), open = data.tower.open;
        if (!open || open.runId !== body.runId) { data.tower.open = { runId: body.runId, seed: `tower-${crypto.randomBytes(8).toString('hex')}`, at: now }; soloStats.setData(playerId, GAME_ID, data); }
        return res.json({ success: true, seed: data.tower.open.seed, ranked: S.RANKED });
    });
    const LABEL = { unit: 'ตัวละคร', level: 'เลเวล', evolve: 'วิวัฒนาการ', branch: 'เปลี่ยนสาย', part: 'อะไหล่', dish: 'สูตรจาน' };
    post('/buy', 'shop', 60, (body, playerId, res) => {
        const out = P.buy(soloStats.getData(playerId, GAME_ID), body.kind, body.id, body.level, body.branch);
        if (!out.ok) return res.status(400).json({ success: false, error: out.error, data: out.data });
        soloStats.setData(playerId, GAME_ID, out.data);
        const item = D.UNITS[body.id] || D.PARTS[body.id] || D.DISHES[body.id];
        log(playerId, `ซื้อ${LABEL[body.kind]} ${item.title}${Number.isInteger(body.level) ? ` ${body.level}` : ''}`, 'info', { event: 'solo_soi_buy', kind: body.kind, item: body.id, price: out.price });
        return res.json({ success: true, data: out.data, price: out.price });
    });
    post('/equip', 'shop', 60, (body, playerId, res) => {
        const out = P.equip(soloStats.getData(playerId, GAME_ID), body);
        if (!out.ok) return res.status(400).json({ success: false, error: out.error, data: out.data });
        soloStats.setData(playerId, GAME_ID, out.data);
        return res.json({ success: true, data: out.data });
    });
    /**
     * /m — UI ต้องเรียกและได้ success ก่อนถึงใช้ปุ่มดีบักในเครื่อง
     * การกระทำที่เปลี่ยนเกมถูกจดใน log ของรอบ (รหัส >= 90) และ server ปฏิเสธรอบนั้นเสมอ
     */
    post('/debug', 'debug', 120, (body, playerId, res) => {
        if (!admin(playerId)) return res.status(403).json({ success: false, error: 'เฉพาะแอดมินเว็บ' });
        if (DEBUG_ACTIONS.indexOf(body.action) < 0) return res.status(400).json({ success: false, error: 'ไม่รู้จักคำสั่งนี้' });
        const detail = typeof body.detail === 'string' ? body.detail.slice(0, 40) : '';
        const data = read(playerId);
        if (body.action === 'unlock' || body.action === 'lock') {
            data.debugUnlock = body.action === 'unlock';
            soloStats.setData(playerId, GAME_ID, data);
        }
        adminLog(playerId, `ใช้ /m: ${body.action}${detail ? ` ${detail}` : ''}`, { event: 'solo_soi_admin_debug', action: body.action, detail });
        return res.json({ success: true, data });
    });
}

module.exports = {
    meta: {
        id: GAME_ID,
        order: 6,
        title: 'ศึกปากซอย',
        emoji: '🐕',
        tagline: 'ส่งแก๊งหมาแมวปกป้องรถเข็นจากผียามดึก สองเลน ยิงพริก เก็บของขลัง',
        accent: '#e53935',
        cover: '/assets/games/solo/soi/cover.jpg'
    },
    verifyResult,
    recordResult,
    isRepeat,
    summary,
    leaderboardEntry,
    leaderboardOrder: 'desc',
    logFields,
    registerRoutes,
    _internal: { dailySeed, dailyEntry }
};

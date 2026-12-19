/**
 * สี่แยกวุ่นวาย (solo) — server ตัดสินผลเอง
 *
 * client ส่ง { runId, mode, levelId, seed, tools, toolLevels, log:[[tick, action, target], ...] }
 * verifyResult() เล่นซ้ำทั้งรอบแบบแบ่งช่วงสั้นๆ (ไม่บล็อก event loop) แล้ว recordResult() รวมผลลงสถิติ
 * ตัวเลขคะแนน/ดาว/เหรียญที่ client ส่งมาไม่ถูกใช้เลย
 */
const crypto = require('crypto');
const D = require('../../public/js/solo/traffic-defs');
const L = require('../../public/js/solo/traffic-levels');
const C = require('../../public/js/solo/traffic-core');
const P = require('../../public/js/solo/traffic-progress');

const GAME_ID = 'traffic';
const SLICE_MS = 8;             // เล่นซ้ำต่อช่วงไม่เกินเท่านี้ แล้วคืนคิวให้งานอื่น
const MAX_ACTIVE = 2, MAX_WAITING = 24;
const START_RETRY_MS = 60 * 1000;       // /daily/start ซ้ำด้วย runId เดิมในช่วงนี้ = คำขอเดิมส่งซ้ำ ไม่นับเป็นการเริ่มใหม่
const START_MAX = 4;                    // เริ่มรอบจัดอันดับได้กี่ครั้งต่อวัน ถ้าครั้งก่อนไม่มีอะไรถึง server เลย (กันซ้อมแล้วไม่ส่งจุดเก็บ)
const POINT_MAX = 1000;                 // จุดเก็บหนึ่งครั้งส่งการแตะใหม่ได้ไม่เกินเท่านี้
const PAUSE_BUDGET_MS = 60 * 60 * 1000; // รอบจัดอันดับ: เวลาพัก + เวลาส่งผลซ้ำ รวมกันได้ไม่เกินนี้
const DAILY_SECRET = process.env.TRAFFIC_DAILY_SECRET || process.env.SESSION_SECRET || 'traffic-daily';
const DEBUG_ACTIONS = ['reveal', 'unlock', 'lock', 'hearts', 'event', 'spawn', 'skip', 'win'];

function fail(message) { throw new Error(message); }
/** ยังไม่ได้ตรวจ ไม่ใช่ผลผิด: client เก็บรอบไว้แล้วส่งใหม่ได้ */
function busy(message, status) { throw Object.assign(new Error(message), { status, retry: true }); }

/** seed ของวัน: เดาล่วงหน้าไม่ได้ (ไม่งั้นซ้อมของพรุ่งนี้ได้ก่อน) */
function dailySeed(date) {
    return `daily-${date}-${crypto.createHmac('sha256', DAILY_SECRET).update(`traffic|${date}`).digest('hex').slice(0, 10)}`;
}

/** รอบจัดอันดับของวันนั้นจบแล้ว (มีผล หรือถูกทิ้งไป) — หลังจากนี้เป็นการซ้อม */
function dailyClosed(data, date) { return Boolean(data.daily.last && data.daily.last.date === date); }
/** ทิ้งรอบ/โหลดหน้าใหม่: ปิดด้วยคะแนนที่ server มี = 0 */
function abandonDaily(data, date) {
    data.daily.last = { date, score: 0, ticks: 0, stage: 0, cleared: 0, abandoned: true };
    if (data.daily.open) delete data.daily.open.cp;
    return data;
}

/**
 * จุดเก็บ (checkpoint) ของรอบจัดอันดับ: data.daily.open.cp = { tools, tick, log }
 * client ส่งเฉพาะการแตะใหม่ทุก ~15 วิและตอนซ่อนแท็บ · server แค่ต่อท้าย ไม่เล่นซ้ำจนกว่าจะปิดรอบ
 * กลับมาแล้วเห็นอะไร:
 *   เครื่องเดิม = จบรอบที่จุดล่าสุดในเครื่องแล้วส่งให้เอง · เครื่องอื่น/ข้อมูลหาย = หน้ารายวันบอกว่าเก็บไว้ถึงนาทีไหน กดนับได้เลย
 *   ไม่กลับมาเลย = ปิดให้หลังหมดเวลาส่ง (60 นาที) ตอนมีคนเปิดตารางอันดับ · กดเริ่มแล้วไม่มีอะไรถึง server = เริ่มใหม่ได้
 * กติกา: ต่อท้ายได้อย่างเดียว · ผลจบรอบต้องต่อจากจุดเก็บ ไม่งั้นนับจากจุดเก็บ · มีจุดเก็บแล้วเริ่มวันนั้นใหม่ไม่ได้
 */
const sameEntry = (a, b) => a[0] === b[0] && a[1] === b[1] && a[2] === b[2];
const pointRun = (date, cp) => ({ mode: 'daily', seed: dailySeed(date), tools: cp.tools, toolLevels: {}, log: cp.log.concat([[cp.tick, C.ACTIONS.end, 0]]) });
/** log เต็มนี้เล่นต่อจากจุดเก็บจริงไหม */
function extendsPoint(run, cp) {
    const n = cp.log.length, last = run.log[run.log.length - 1];
    if (run.tools.join() !== cp.tools.join() || run.log.length < n || !cp.log.every((e, i) => sameEntry(e, run.log[i]))) return false;
    return (run.log.length === n || run.log[n][0] >= cp.tick) && (!last || last[1] !== C.ACTIONS.end || last[0] >= cp.tick);
}
/** ต่อจุดเก็บ → { status, error } หรือ { changed, open, have } (แก้ data ในที่) */
function addPoint(data, body, now) {
    const no = (status, error) => ({ status, error }), bad = () => no(400, 'ข้อมูลการเล่นไม่ถูกต้อง');
    const { runId, tools, tick, from, log } = body;
    if (typeof runId !== 'string' || !/^[a-z0-9-]{6,40}$/.test(runId)) return bad();
    if (!Number.isInteger(tick) || tick < 0 || tick > C.ENDLESS_MAX_TICKS || !Number.isInteger(from) || from < 0 || !Array.isArray(log) || log.length > POINT_MAX) return bad();
    const open = data.daily.open;
    if (!open || open.runId !== runId || dailyClosed(data, open.date)) return { open: false, have: 0 };
    const cp = open.cp || { tools, tick: 0, log: [] }, have = cp.log.length;
    if (from > have) return { open: true, have }; // ส่งข้ามช่วง: บอกว่ามีถึงไหน
    const merged = cp.log.slice(0, from).concat(log);
    if (C.checkRun({ mode: 'daily', seed: 'x', tools, log: merged }) || (log.length && log[log.length - 1][0] > tick) || merged.some(e => e[1] === C.ACTIONS.end)) return bad();
    if (tools.join() !== cp.tools.join()) return no(409, 'รอบนี้ไม่ตรงกับที่บันทึกไว้');
    const both = Math.min(have, merged.length);
    for (let i = from; i < both; i++) if (!sameEntry(cp.log[i], merged[i])) return no(409, 'รอบนี้ไม่ตรงกับที่บันทึกไว้');
    if (open.cp && (merged.length < have || tick <= cp.tick)) return { open: true, have }; // ของเก่าที่มาถึงช้า/ส่งซ้ำ
    if (merged.length > have && merged[have][0] < cp.tick) return no(409, 'รอบนี้ไม่ตรงกับที่บันทึกไว้');
    const passed = now.getTime() - open.at;
    if (passed < tick / C.HZ * 1000 * 0.95 - 3000) return no(400, 'เวลาเร็วเกินกว่าที่คนเล่นได้');
    if (passed > tick / C.HZ * 1000 + PAUSE_BUDGET_MS) return { open: true, have };
    open.cp = { tools: tools.slice(), tick, log: merged };
    return { changed: true, open: true, have: merged.length };
}
/** ปิดรอบที่ค้างด้วยคะแนน ณ จุดเก็บล่าสุด · replay = ผลเล่นซ้ำของ pointRun */
function closeAtPoint(data, replay, now) {
    const { date, runId, cp } = data.daily.open;
    if (!cp.tick || replay.error) return abandonDaily(data, date); // ยังไม่ได้เล่น หรือข้อมูลเพี้ยน
    const next = P.mergeRun(data, { runId, result: C.result(replay.game), ranked: true, date, cut: true }, now.toISOString());
    delete next.daily.open.cp;
    return next;
}

/** ตรวจทุกอย่างที่ไม่ต้องเล่นซ้ำ → { duplicate } หรือ { run, date } */
function inspect(prevData, payload, now) {
    const body = payload && typeof payload === 'object' && !Array.isArray(payload) ? payload : {};
    const data = P.normalize(prevData);
    if (typeof body.runId !== 'string' || !/^[a-z0-9-]{6,40}$/.test(body.runId)) fail('ข้อมูลรอบนี้ไม่ครบ');
    if (data.recent.some(r => r.runId === body.runId)) return { duplicate: true, data };
    const run = { mode: body.mode, levelId: body.levelId, seed: body.seed, tools: body.tools || [], toolLevels: {}, log: body.log };
    const bad = C.checkRun(run);
    if (bad === 'debug') fail('รอบทดสอบของแอดมิน ไม่บันทึกผล');
    if (bad) fail('ข้อมูลการเล่นไม่ถูกต้อง');

    let date = null;
    if (run.mode === 'daily') {
        date = P.dateFromDailySeed(run.seed);
        const today = P.bangkokDate(now);
        if (!date || (date !== today && date !== P.shiftDate(today, -1)) || run.seed !== dailySeed(date)) fail('ด่านประจำวันนี้หมดเวลาแล้ว');
        const open = data.daily.open;
        const ours = open && open.date === date;
        if (!dailyClosed(data, date)) {
            if (!ours) fail('ยังไม่ได้เริ่มด่านประจำวัน');
            if (open.runId !== body.runId) fail('เล่นรอบจัดอันดับให้จบก่อน แล้วค่อยซ้อม');
        }
    } else if (run.seed.startsWith('daily-')) fail('ข้อมูลการเล่นไม่ถูกต้อง');
    else if (data.recent.some(r => r.seed === run.seed && r.mode === run.mode)) fail('รอบนี้ส่งผลไปแล้ว');

    if (run.mode === 'campaign') {
        if (!P.isUnlocked(data, run.levelId)) fail('ด่านนี้ยังไม่ปลดล็อก');
        const claimed = body.toolLevels && typeof body.toolLevels === 'object' ? body.toolLevels : {};
        run.tools.forEach(id => {
            if (!P.toolUnlocked(data, id)) fail('ยังไม่ปลดล็อกเครื่องมือนี้');
            const lv = claimed[id] === undefined ? 0 : claimed[id];
            if (!Number.isInteger(lv) || lv < 0 || lv > data.tools[id]) fail('เลเวลเครื่องมือไม่ถูกต้อง');
            run.toolLevels[id] = lv;
        });
    }
    const open = data.daily.open, cp = date && !dailyClosed(data, date) ? open.cp : null;
    const cut = Boolean(cp && cp.tick && !extendsPoint(run, cp)); // สั้นกว่า/ไม่ตรงกับที่เก็บไว้ = นับจากจุดเก็บ
    return { run: cut ? pointRun(date, cp) : run, cp, cut, date, data, runId: body.runId };
}

const REPLAY_ERRORS = { unfinished: 'รอบนี้ยังเล่นไม่จบ' };
function settle(replay) {
    if (replay.error) fail(REPLAY_ERRORS[replay.error] || 'ผลนี้ไม่ตรงกับการเล่น');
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
                while (!r.run(120)) if (Date.now() >= until) { setImmediate(slice); return; }
                resolve(r);
            } catch (error) { reject(error); }
        };
        slice();
    });
}

/** เรียกก่อน recordResult (app.js) — ส่วนที่กินเวลา ทำแบบ async */
const isLate = (info, result, now) => now.getTime() - info.data.daily.open.at > result.ticks / C.HZ * 1000 + PAUSE_BUDGET_MS;
async function verifyResult(prevData, payload, ctx) {
    const info = inspect(prevData, payload, ctx.now);
    if (info.duplicate) return null;
    if (busyPlayers.has(ctx.playerId)) busy('กำลังตรวจผลรอบก่อนอยู่ รอสักครู่', 429);
    busyPlayers.add(ctx.playerId);
    try {
        await acquire();
        try { 
            const result = settle(await replayChunked(info.run));
            const late = info.cp && info.cp.tick && !info.cut && isLate(info, result, ctx.now); // ส่งช้าแต่มีจุดเก็บ: นับเท่าที่เก็บไว้
            return { runId: info.runId, result: late ? settle(await replayChunked(pointRun(info.date, info.cp))) : result, cut: info.cut || Boolean(late), tick: info.cp ? info.cp.tick : 0 };
        }
        finally { release(); }
    } finally { busyPlayers.delete(ctx.playerId); }
}

function recordResult(prevData, payload, ctx) {
    const now = ctx && ctx.now ? ctx.now : new Date();
    const info = inspect(prevData, payload, now); // ตรวจซ้ำกับข้อมูลล่าสุด (ระหว่างรอเล่นซ้ำอาจเปลี่ยนไปแล้ว)
    if (info.duplicate) return info.data;
    const ready = ctx && ctx.verified && ctx.verified.runId === info.runId ? ctx.verified : null;
    if (ready && (info.cut || ready.cut) && ready.tick !== (info.cp ? info.cp.tick : 0)) busy('กำลังตรวจผลรอบก่อนอยู่ รอสักครู่', 503); // จุดเก็บใหม่มาถึงระหว่างตรวจ
    const replayNow = run => { const r = C.createReplay(run); while (!r.run(5000)) { /* เรียกตรง (เทสต์) */ } return settle(r); };
    let result = ready ? ready.result : replayNow(info.run), cut = ready ? ready.cut : info.cut;
    if (!ready && info.cp && info.cp.tick && !cut && isLate(info, result, now)) { result = replayNow(pointRun(info.date, info.cp)); cut = true; }
    let ranked = false;
    if (info.run.mode === 'daily') {
        const open = info.data.daily.open;
        if (!dailyClosed(info.data, info.date)) { // inspect รับรองแล้วว่า open เป็นของรอบนี้
            const passed = now.getTime() - open.at;
            // รอบจัดอันดับต้องใช้เวลาจริงเท่ากับที่เล่น (จำลองล่วงหน้าแล้วส่งทันทีไม่ได้)
            if (passed < result.ticks / C.HZ * 1000 * 0.95 - 3000) fail('เวลาเร็วเกินกว่าที่คนเล่นได้');
            ranked = cut || passed <= result.ticks / C.HZ * 1000 + PAUSE_BUDGET_MS; // จุดเก็บมาถึงทันเวลาแล้ว
            if (!ranked) abandonDaily(info.data, info.date).daily.last.late = true; // บอกผู้เล่นตามจริงว่าส่งช้า ไม่ใช่ออกกลางคัน
        }
    }
    const next = P.mergeRun(info.data, { runId: info.runId, result, ranked, date: info.date, cut }, now.toISOString());
    if (next.daily.open && dailyClosed(next, next.daily.open.date)) delete next.daily.open.cp;
    return next;
}

function summary(data) {
    if (!data || !data.plays) return null;
    const bits = [`★ ${Number(data.totalStars) || 0}/${L.LEVELS.length * 3}`];
    if (data.endless && data.endless.best) bits.push(`ไม่รู้จบ ${Number(data.endless.best).toLocaleString('en-US')}`);
    const streak = P.liveStreak(data, P.bangkokDate(new Date()));
    if (streak > 1) bits.push(`รายวันติดกัน ${streak} วัน`);
    return bits.join(' · ');
}
function leaderboardEntry(data) {
    const e = data && data.endless;
    if (!e || !e.best) return null;
    return { score: e.best, label: `${e.best.toLocaleString('en-US')} คะแนน` };
}
function dailyEntry(date) {
    return data => {
        const last = data && data.daily && data.daily.last;
        if (!last || last.date !== date || last.abandoned) return null;
        return { score: last.score, label: `${last.score.toLocaleString('en-US')} คะแนน · ${Math.floor(last.ticks / C.HZ / 60)}:${String(Math.floor(last.ticks / C.HZ) % 60).padStart(2, '0')}` };
    };
}
/** ส่งผลรอบเดิมซ้ำ → app.js ไม่ต้องจด log จบเกมอีกบรรทัด */
function isRepeat(prevData, payload) { return Boolean(prevData && Array.isArray(prevData.recent) && payload && prevData.recent.some(r => r.runId === payload.runId)); }
/** รายละเอียดใน log หลังบ้าน (จากผลที่ server คิดเอง) */
function logFields(data) {
    const r = data && data.lastResult;
    if (!r) return {};
    return { mode: r.mode, levelId: r.levelId, win: r.win, score: r.score, stars: r.stars, seconds: Math.round(r.ticks / C.HZ), ranked: r.ranked };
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
        // handler ที่แก้ข้อมูลต้องอ่าน-แก้-เขียนโดยไม่มี await คั่น
        return handler(req.body && typeof req.body === 'object' ? req.body : {}, playerId, res);
    });
    const read = playerId => P.normalize(soloStats.getData(playerId, GAME_ID));
    function dailyInfo(data, now) {
        const date = P.bangkokDate(now), seed = dailySeed(date);
        const open = data && data.daily.open && data.daily.open.date === date ? data.daily.open : null;
        const last = data && data.daily.last && data.daily.last.date === date ? data.daily.last : null;
        // seed ออกให้ตอน /daily/start เท่านั้น (ไม่งั้นซ้อมก่อนเริ่มรอบจัดอันดับได้)
        return { date, seed: last ? seed : null, city: L.endlessLevel(seed, C.hashString(seed)).kind, modifiers: C.dailyModifiers(seed), started: Boolean(open), closed: Boolean(last), rankedRunId: open ? open.runId : null, openAgeMs: open ? now.getTime() - open.at : 0, savedTicks: open && open.cp ? open.cp.tick : null, canRestart: Boolean(open && !last && !open.cp && (open.tries || 1) < START_MAX), result: last, streak: data ? P.liveStreak(data, date) : 0 };
    }

    router.get('/state', (req, res) => {
        const playerId = getPlayerId(req);
        const data = playerId ? read(playerId) : P.normalize(null);
        if (playerId && expired(data, Date.now())) closeOpen(playerId).catch(() => {}); // เปิดครั้งหน้าเห็นคะแนน
        res.json({ success: true, data: forClient(data), daily: dailyInfo(data, new Date()), isAdmin: admin(playerId) });
    });
    // รอบแรกที่ "เริ่ม" ของวันคือรอบจัดอันดับ (กันซ้อมก่อนแล้วค่อยส่งรอบดีสุด)
    /** จุดเก็บเป็นเรื่องของ server ไม่ต้องส่งกลับไปให้เบราว์เซอร์เก็บซ้ำ */
    function forClient(data) { if (!data.daily.open || !data.daily.open.cp) return data; const open = { ...data.daily.open }; delete open.cp; return { ...data, daily: { ...data.daily, open } }; }
    /** เลยเวลาส่งผลแล้ว ผู้เล่นไม่กลับมา: server ปิดให้ */
    function expired(data, at) { const o = data && data.daily && data.daily.open; return Boolean(o && o.cp && !dailyClosed(data, o.date) && at > o.at + o.cp.tick / C.HZ * 1000 + PAUSE_BUDGET_MS); }
    /** ปิดรอบที่มีจุดเก็บ (เล่นซ้ำแบบแบ่งช่วง) · ปิดไปแล้วหรือไม่มีจุดเก็บ = ไม่ทำอะไร */
    async function closeOpen(playerId) {
        for (let i = 0; i < 4; i++) {
            const before = read(playerId).daily.open;
            if (!before || !before.cp || dailyClosed(read(playerId), before.date)) return;
            let replay = { error: 'empty' };
            if (before.cp.tick) { await acquire(); try { replay = await replayChunked(pointRun(before.date, before.cp)); } finally { release(); } }
            const data = read(playerId), open = data.daily.open; // ระหว่างเล่นซ้ำ ผลจบรอบหรือจุดเก็บใหม่อาจมาถึงแล้ว
            if (!open || open.runId !== before.runId || !open.cp || open.cp.tick !== before.cp.tick || dailyClosed(data, open.date)) continue;
            const next = closeAtPoint(data, replay, new Date());
            soloStats.setData(playerId, GAME_ID, next);
            log(playerId, `ปิดรอบรายวันจากจุดที่เก็บไว้ (${next.daily.last.score} คะแนน)`, 'info', { event: 'game_end', ranked: true, cut: true, date: open.date, score: next.daily.last.score, seconds: Math.round(before.cp.tick / C.HZ) });
            return;
        }
        busy('กำลังตรวจผลรอบก่อนอยู่ รอสักครู่', 503);
    }
    let sweeping = false, sweptAt = 0;
    /** เก็บกวาดตอนมีคนเปิดตารางอันดับ: ทีละคน ไม่ต้องมีตัวจับเวลา */
    async function sweep() {
        if (sweeping || Math.abs(Date.now() - sweptAt) < 5000) return;
        sweeping = true; sweptAt = Date.now();
        try { for (const row of soloStats.listGame(GAME_ID)) if (expired(row.data, Date.now())) await closeOpen(row.playerId); }
        catch (error) { /* คิวเต็ม: รอบหน้าค่อยทำต่อ */ } finally { sweeping = false; }
    }
    const tryClose = async (playerId, res) => { try { await closeOpen(playerId); return true; } catch (error) { res.status(503).json({ success: false, error: 'ระบบไม่ว่างชั่วคราว ลองใหม่อีกครั้ง', retry: true }); return false; } };
    post('/daily/start', 'daily', 20, async (body, playerId, res) => {
        if (typeof body.runId !== 'string' || !/^[a-z0-9-]{6,40}$/.test(body.runId)) return res.status(400).json({ success: false, error: 'ข้อมูลรอบนี้ไม่ครบ' });
        const before = read(playerId).daily.open;
        // runId เดิม = คำขอเดิมที่มาถึงช้า ห้ามไปปิดรอบที่กำลังเล่น · runId อื่น (หรือรอบเมื่อวาน) = ปิดรอบนั้นด้วยคะแนนที่เก็บไว้
        if (before && before.cp && (before.runId !== body.runId || before.date !== P.bangkokDate(new Date())) && !await tryClose(playerId, res)) return undefined;
        const now = new Date(), data = read(playerId), date = P.bangkokDate(now), at = now.getTime();
        const open = data.daily.open && data.daily.open.date === date ? data.daily.open : null;
        let ranked = false, abandoned = false;
        if (!dailyClosed(data, date)) {
            const same = open && open.runId === body.runId, tries = open ? open.tries || 1 : 0;
            if (same && (open.cp || at - open.at < START_RETRY_MS)) ranked = true;
            else if (!open || (!open.cp && tries < START_MAX)) { data.daily.open = { date, runId: body.runId, at, tries: tries + 1 }; ranked = true; } // ครั้งก่อนไม่มีอะไรถึงเราเลย = ยังไม่ได้เล่น
            else { abandonDaily(data, date); abandoned = true; }
            soloStats.setData(playerId, GAME_ID, data);
        } else abandoned = Boolean(data.daily.last.abandoned);
        return res.json({ success: true, ranked, abandoned, seed: dailySeed(date), pauseBudgetSec: PAUSE_BUDGET_MS / 1000, daily: { ...dailyInfo(data, now), seed: dailySeed(date) } });
    });
    post('/daily/checkpoint', 'point', 20, (body, playerId, res) => {
        const data = read(playerId), out = addPoint(data, body, new Date());
        if (out.error) return res.status(out.status).json({ success: false, error: out.error });
        if (out.changed) soloStats.setData(playerId, GAME_ID, data);
        return res.json({ success: true, open: out.open, have: out.have });
    });
    // ผู้เล่นกลับมาแล้วเลือกนับคะแนนที่เก็บไว้เลย
    post('/daily/close', 'daily', 20, async (body, playerId, res) => {
        if (!await tryClose(playerId, res)) return undefined;
        const data = read(playerId);
        return res.json({ success: true, data: forClient(data), daily: dailyInfo(data, new Date()) });
    });
    router.get('/daily/leaderboard', (req, res) => {
        const date = P.bangkokDate(new Date());
        sweep();
        res.json({ success: true, date, entries: leaderboard(dailyEntry(date), { order: 'desc', limit: 20 }) });
    });
    post('/buy', 'shop', 30, (body, playerId, res) => {
        const out = P.buy(soloStats.getData(playerId, GAME_ID), body.kind, body.id, body.level);
        if (!out.ok) return res.status(400).json({ success: false, error: out.error, data: forClient(out.data) });
        soloStats.setData(playerId, GAME_ID, out.data);
        log(playerId, `ซื้อ ${body.kind === 'tool' ? `${D.TOOLS[body.id].title} เลเวล ${body.level}` : `สกิน ${D.SKINS[body.id].title}`}`, 'info', { event: 'solo_traffic_buy', item: body.id, price: out.price });
        return res.json({ success: true, data: forClient(out.data) });
    });
    post('/equip', 'shop', 30, (body, playerId, res) => {
        const out = P.equip(soloStats.getData(playerId, GAME_ID), body);
        if (!out.ok) return res.status(400).json({ success: false, error: out.error, data: forClient(out.data) });
        soloStats.setData(playerId, GAME_ID, out.data);
        return res.json({ success: true, data: forClient(out.data) });
    });
    /**
     * /m — UI ต้องเรียกและได้ success ก่อนถึงใช้ปุ่มดีบักในเครื่อง
     * การกระทำที่เปลี่ยนเกมถูกจดใน log ของรอบ (รหัส ≥ 90) และ server ปฏิเสธรอบนั้นเสมอ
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
        adminLog(playerId, `ใช้ /m: ${body.action}${detail ? ` ${detail}` : ''}`, { event: 'solo_traffic_admin_debug', action: body.action, detail });
        return res.json({ success: true, data: forClient(data) });
    });
}

module.exports = {
    meta: {
        id: GAME_ID,
        order: 5,
        title: 'สี่แยกวุ่นวาย',
        emoji: '🚦',
        tagline: 'แตะสลับไฟแดงไฟเขียว คุมเมืองไม่ให้รถติดและไม่ให้ชน',
        accent: '#e11d48',
        cover: '/assets/games/solo/traffic/cover.jpg'
    },
    verifyResult,
    recordResult,
    summary,
    leaderboardEntry,
    leaderboardOrder: 'desc',
    logFields,
    isRepeat,
    registerRoutes,
    _internal: { dailySeed, dailyEntry }
};

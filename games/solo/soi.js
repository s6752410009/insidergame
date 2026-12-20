/**
 * ศึกปากซอย (solo) — server ตัดสินผลเอง
 *
 * client ส่ง { runId, mode, stageId, seed, deck, dish, dishLv, dish2, dishLv2, ability, units, parts, log:[[tick, action, arg], ...] }
 * verifyResult() เล่นซ้ำทั้งรอบแบบแบ่งช่วงสั้นๆ (ไม่บล็อก event loop) แล้ว recordResult() รวมผลลงสถิติ
 * ดาว/คะแนน/เหรียญที่ client ส่งมาไม่ถูกใช้เลย · เลเวลที่อ้างต้องไม่เกินที่มีจริง
 * ver = รุ่นของเครื่องเกมที่ใช้เล่น (ดู lib/soiEngines.js): แก้สมดุลแล้ว ผลที่ค้างส่งยังตรวจด้วยเครื่องรุ่นเดิม
 */
const crypto = require('crypto');
const D = require('../../public/js/solo/soi-defs');
const S = require('../../public/js/solo/soi-stages');
const C = require('../../public/js/solo/soi-core');
const P = require('../../public/js/solo/soi-progress');
const Engines = require('./lib/soiEngines');
const replayQueue = require('./lib/replayQueue');

const GAME_ID = 'soi';
const START_RETRY_MS = 60 * 1000;       // /daily/start ซ้ำด้วย runId เดิมในช่วงนี้ = คำขอเดิมส่งซ้ำ ไม่นับเป็นการเริ่มใหม่
const START_MAX = 4;                    // เริ่มรอบจัดอันดับได้กี่ครั้งต่อวัน ถ้าครั้งก่อนไม่มีอะไรถึง server เลย
const POINT_MAX = 1000;                 // จุดเก็บหนึ่งครั้งส่งการแตะใหม่ได้ไม่เกินเท่านี้
const PAUSE_BUDGET_MS = 60 * 60 * 1000; // รอบจัดอันดับ: เวลาพัก + เวลาส่งผลซ้ำ รวมกันได้ไม่น้อยกว่านี้
// เส้นตายเดียวของแต่ละโหมด นับจากเวลาเริ่ม: รับจุดเก็บ ปิดรอบให้เอง และเวลาที่บอกผู้เล่น ใช้ค่านี้ทั้งหมด
const DAY_MS = 24 * 60 * 60 * 1000;
const WINDOW_MS = { daily: C.MAX_TICKS.daily / C.HZ * 1000 + PAUSE_BUDGET_MS, tower: 7 * DAY_MS };
const TOWER_KEEP = 4;                   // หอคอยที่เปิดค้างได้พร้อมกัน (หลายเครื่อง) · เกินนี้ปิดรอบเก่าสุดด้วยคะแนนที่เก็บไว้
const MAX_SPEED = 8;                    // หน้าเว็บเร่งได้ถึง x8
const PACE_BANK_MS = 2 * 60 * 60 * 1000, PACE_FIRST_MS = 30 * 60 * 1000; // ผลด่าน: เวลาจริงที่สะสมไว้ใช้ได้มากสุด (เล่นออฟไลน์แล้วส่งรวด) · บัญชีใหม่
const MAX_LIVE = 100, LIVE_IDLE_MS = 5 * 60 * 1000; // รอบที่ตรวจคะแนนตามไปด้วยพร้อมกันได้ · เงียบเกินนี้ปล่อยหน่วยความจำ
const DAILY_SECRET = process.env.SOI_DAILY_SECRET || process.env.SESSION_SECRET || 'soi-daily';
const DEBUG_ACTIONS = ['reveal', 'unlock', 'lock', 'money', 'killall', 'spawn', 'skip', 'freeze', 'bosshp', 'relic', 'win', 'charge'];
const RUN_ID = /^[a-z0-9-]{6,40}$/;

function fail(message) { throw new Error(message); }
/** ยังไม่ได้ตรวจ ไม่ใช่ผลผิด: client เก็บรอบไว้แล้วส่งใหม่ได้ */
function busy(message, status) { throw Object.assign(new Error(message), { status, retry: true }); }

/** seed ของวัน: เดาล่วงหน้าไม่ได้ */
function dailySeed(date) { return `daily-${date}-${crypto.createHmac('sha256', DAILY_SECRET).update(`soi|${date}`).digest('hex').slice(0, 10)}`; }
const dailySetup = (seed, E = Engines.current) => E.S.dailySetup(seed, E.C.hashString(seed));

/** รอบจัดอันดับของวันนั้นจบแล้ว (มีผล หรือถูกทิ้งไป) — หลังจากนี้เป็นการซ้อม */
function dailyClosed(data, date) { return Boolean(data.daily.last && data.daily.last.date === date); }
/** ปิดวันนั้นที่ 0 · why: late ส่งช้า · empty ไม่มีคะแนนเก็บไว้เลย · broken ตรวจที่เก็บไว้ไม่ผ่าน · ไม่มี = เริ่มใหม่ครบจำนวนแล้ว */
function abandonDaily(data, date, why) {
    data.daily.last = { date, score: 0, ticks: 0, floors: 0, abandoned: true };
    if (why) data.daily.last[why] = true;
    if (data.daily.open) delete data.daily.open.cp;
    return data;
}

/**
 * รอบที่ server ออก seed ให้และยังไม่จบ (แบบเดียวกับสี่แยกวุ่นวาย)
 *   data.daily.open  = { date, runId, at, seed, engine, tries, used, cp }
 *   data.tower.opens = [{ runId, at, seed, engine, cp }] เก่าไปใหม่ ไม่เกิน TOWER_KEEP
 * จุดเก็บ cp = { tick, log, ok, kit } · client ส่งเฉพาะคำสั่งใหม่ทุก ~15 วิและตอนพัก/ซ่อนแท็บ · server ต่อท้ายแล้วเล่นต่อ (follow)
 *   ok = { tick, n, digest, result } ผลที่ตรวจแล้ว: ปิดรอบใช้ค่านี้ได้เลย · เครื่องเกมรุ่นเดิมไม่อยู่แล้ว = นับ ok
 *   kit = ทีมของหอคอย (รายวันได้จาก seed)
 * กติกา: ต่อท้ายได้อย่างเดียว · ผลจบรอบต้องต่อจากจุดเก็บ ไม่งั้นนับจากจุดเก็บ · มีจุดเก็บแล้วเริ่มวันนั้นใหม่ไม่ได้
 */
const sameEntry = (a, b) => a[0] === b[0] && a[1] === b[1] && a[2] === b[2];
const modeOf = open => (open.date ? 'daily' : 'tower');
const engineOf = open => Engines.get(open.engine) || Engines.current;
const isLate = (open, now) => now.getTime() - open.at > WINDOW_MS[modeOf(open)];
const tooFast = (open, ticks, now) => now.getTime() - open.at < ticks / C.HZ * 1000 / MAX_SPEED * 0.95 - 3000;
function findOpen(data, runId) {
    const o = data.daily.open;
    if (o && o.runId === runId && !dailyClosed(data, o.date)) return o;
    return data.tower.opens.find(x => x.runId === runId) || null;
}
const kitOf = run => { const { log, seed, mode, stageId, parts, ...kit } = run; return kit; };
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
/** ทุกอย่างของรอบยกเว้น log */
function baseRun(open) {
    const E = engineOf(open), mode = modeOf(open);
    return mode === 'daily' ? E.P.buildRun(null, { mode, seed: open.seed }, dailySetup(open.seed, E)).run : { mode, seed: open.seed, parts: {}, ...open.cp.kit };
}
const pointRun = open => ({ ...baseRun(open), log: open.cp.log.concat([[open.cp.tick, C.ACTIONS.end, 0]]) });
/** log เต็มนี้เล่นต่อจากจุดเก็บจริงไหม */
function extendsPoint(run, cp) {
    const n = cp.log.length, last = run.log[run.log.length - 1];
    if (cp.kit && !same(kitOf(run), cp.kit) || run.log.length < n || !cp.log.every((e, i) => sameEntry(e, run.log[i]))) return false;
    return (run.log.length === n || run.log[n][0] >= cp.tick) && (!last || last[1] !== C.ACTIONS.end || last[0] >= cp.tick);
}
/** ต่อจุดเก็บ → { status, error } หรือ { changed, open, have } (แก้ data ในที่) */
function addPoint(data, body, now) {
    const no = (status, error) => ({ status, error }), bad = () => no(400, 'ข้อมูลการเล่นไม่ถูกต้อง'), other = () => no(409, 'รอบนี้ไม่ตรงกับที่บันทึกไว้');
    const { runId, tick, from, log } = body;
    if (typeof runId !== 'string' || !RUN_ID.test(runId)) return bad();
    const open = findOpen(data, runId);
    if (!open) return { open: false, have: 0 };
    const mode = modeOf(open), E = engineOf(open);
    if (!Number.isInteger(tick) || tick < 0 || tick > E.C.MAX_TICKS[mode] || !Number.isInteger(from) || from < 0 || !Array.isArray(log) || log.length > POINT_MAX) return bad();
    let kit = null;
    if (mode === 'tower' && (!open.cp || from === 0)) {
        const built = E.P.buildRun(null, { ...body, mode, seed: open.seed });
        if (built.error) return bad();
        kit = JSON.parse(JSON.stringify(kitOf(built.run)));
        if (open.cp && !same(kit, open.cp.kit)) return other();
    }
    const cp = open.cp || { tick: 0, log: [], ...(kit ? { kit } : {}) }, have = cp.log.length;
    if (from > have) return { open: true, have }; // ส่งข้ามช่วง: บอกว่ามีถึงไหน
    const merged = cp.log.slice(0, from).concat(log), base = baseRun({ ...open, cp });
    if (E.C.checkRun({ ...base, log: merged }) || (log.length && log[log.length - 1][0] > tick) || merged.some(e => e[1] === C.ACTIONS.end)) return bad();
    const both = Math.min(have, merged.length);
    for (let i = from; i < both; i++) if (!sameEntry(cp.log[i], merged[i])) return other();
    if (open.cp && (merged.length < have || tick < cp.tick || tick === cp.tick && merged.length === have)) return { open: true, have }; // ของเก่าที่มาถึงช้า/ส่งซ้ำ
    if (merged.length > have && merged[have][0] < cp.tick) return other();
    if (tooFast(open, tick, now)) return no(400, 'เวลาเร็วเกินกว่าที่คนเล่นได้');
    if (isLate(open, now)) return { open: true, have };
    open.used = true; // runId นี้ใช้ไปแล้ว เริ่มวันอื่นด้วยไม่ได้
    open.cp = { ...cp, tick, log: merged };
    return { changed: true, open: true, have: merged.length };
}
/**
 * คะแนนของรอบที่ค้าง ณ จุดเก็บ · yield [เครื่องเกม, run, mark] รับผลเล่นซ้ำกลับ
 * ตรวจไว้ครบแล้ว = ไม่ต้องเล่นซ้ำ · เล่นซ้ำไม่ผ่าน/ไม่ตรงของที่เคยตรวจ = ใช้ของที่เคยตรวจ · null = ไม่มีอะไรใช้ได้
 */
function* savedResult(open) {
    const cp = open.cp, ok = cp.ok || null, E = engineOf(open);
    if (ok && ok.tick === cp.tick && ok.n === cp.log.length) return ok.result;
    const replay = yield [E, pointRun(open), ok];
    return !replay.error ? E.C.result(replay.game) : ok ? ok.result : null;
}
const dropTower = (data, runId) => { data.tower.opens = data.tower.opens.filter(x => x.runId !== runId); return data; };
/** ปิดรอบที่ค้างด้วยคะแนน ณ จุดเก็บล่าสุด · result = จาก savedResult */
function closeAtPoint(data, open, result, now) {
    const { date, runId, cp } = open, iso = now.toISOString();
    if (!date) {
        dropTower(data, runId);
        if (!cp || !cp.tick) return data; // ไม่เคยเล่น: ไม่มีอะไรให้นับ
        const next = result ? P.mergeRun(data, { runId, result, cut: true }, iso) : data;
        next.tower.cut = result ? { runId, score: result.score, floors: result.floors, at: iso } : { runId, broken: true, score: 0, floors: 0, at: iso };
        return next;
    }
    if (!cp.tick || !result) return abandonDaily(data, date, cp.tick ? 'broken' : 'empty');
    const next = P.mergeRun(data, { runId, result, ranked: true, date, cut: true }, iso);
    delete next.daily.open.cp;
    return next;
}

/** ตรวจทุกอย่างที่ไม่ต้องเล่นซ้ำ → { duplicate } หรือ { run, E, date, open, cp, cut } */
function inspect(prevData, payload, now) {
    const body = payload && typeof payload === 'object' && !Array.isArray(payload) ? payload : {};
    const data = P.normalize(prevData);
    if (typeof body.runId !== 'string' || !RUN_ID.test(body.runId)) fail('ข้อมูลรอบนี้ไม่ครบ');
    if (data.recent.some(r => r.runId === body.runId)) return { duplicate: true, data };
    const mine = findOpen(data, body.runId), E = mine ? engineOf(mine) : Engines.get(body.ver) || Engines.current;
    const unknown = Boolean(body.ver) && !Engines.get(mine ? mine.engine : body.ver); // เครื่องรุ่นที่ใช้เล่นไม่มีแล้ว
    const bad = E.C.checkRun(body);
    if (bad === 'debug') fail('รอบทดสอบของแอดมิน ไม่บันทึกผล');
    if (bad) fail('ข้อมูลการเล่นไม่ถูกต้อง');

    let date = null, open = null;
    if (body.mode === 'daily') {
        date = P.dateFromDailySeed(body.seed);
        const today = P.bangkokDate(now), ours = mine && mine.date === date;
        if (!date || (date !== today && date !== P.shiftDate(today, -1)) || body.seed !== (ours ? mine.seed : dailySeed(date))) fail('ศึกประจำวันนี้หมดเวลาแล้ว');
        if (!dailyClosed(data, date)) {
            const o = data.daily.open;
            if (date !== today && (!o || o.date !== date)) fail('ขึ้นวันใหม่แล้ว รอบเมื่อวานปิดไปแล้ว');
            if (!o || o.date !== date) fail('ยังไม่ได้เริ่มศึกประจำวัน');
            if (!ours) fail('เล่นรอบจัดอันดับให้จบก่อน แล้วค่อยซ้อม');
            open = mine;
        }
    } else if (body.seed.startsWith('daily-') || body.seed.startsWith('tower-') !== (body.mode === 'tower')) fail('ข้อมูลการเล่นไม่ถูกต้อง');
    else if (data.recent.some(r => r.seed === body.seed && r.mode === body.mode)) fail('รอบนี้ส่งผลไปแล้ว');
    if (body.mode === 'tower') {
        if (!mine || mine.seed !== body.seed) fail('หอคอยรอบนี้ปิดไปแล้ว');
        open = mine;
    }
    if ((body.mode === 'campaign' || body.mode === 'hard') && !P.isUnlocked(data, body.stageId, body.mode === 'hard')) fail('ด่านนี้ยังไม่ปลดล็อก');
    const built = E.P.buildRun(data, body, body.mode === 'daily' ? dailySetup(body.seed, E) : null, now.getTime());
    if (built.error) fail(built.error);
    built.run.log = body.log;
    const print = C.hashString(JSON.stringify(body.log));
    if (body.mode === 'daily' && !open && data.recent.some(r => r.seed === body.seed && r.print === print)) fail('เล่นเหมือนรอบก่อนทุกอย่าง ไม่นับซ้ำ');
    const cp = open && open.cp && open.cp.tick ? open.cp : null;
    return { run: built.run, E, unknown, date, open, cp, cut: Boolean(cp && !extendsPoint(JSON.parse(JSON.stringify(built.run)), cp)), data, runId: body.runId, print };
}

function settle(replay, info) {
    if (replay.error) fail(info.unknown ? 'เกมอัปเดตไปแล้ว ผลของรุ่นเก่ารอบนี้ตรวจไม่ได้' : replay.error === 'unfinished' ? 'รอบนี้ยังเล่นไม่จบ' : 'ผลนี้ไม่ตรงกับการเล่น');
    const result = info.E.C.result(replay.game);
    if (result.debug) fail('รอบทดสอบของแอดมิน ไม่บันทึกผล');
    return result;
}
/** ผลที่นับของรอบที่ส่งมา → { result, cut } · yield แบบเดียวกับ savedResult */
function* judge(info, now) {
    const mark = info.cp ? info.cp.ok : null;
    if (info.cut) return { result: (yield* savedResult(info.open)) || fail('ผลนี้ไม่ตรงกับการเล่น'), cut: true };
    const replay = yield [info.E, info.run, mark];
    if (info.cp && (replay.error ? mark : info.date && isLate(info.open, now))) { // เครื่องเกมรุ่นเดิมหายไป หรือส่งช้า: นับเท่าที่เก็บไว้
        const result = yield* savedResult(info.open);
        if (result) return { result, cut: true };
    }
    return { result: settle(replay, info), cut: false };
}

const busyPlayers = new Set();
const { acquire, release, drive, solve, solveNow } = replayQueue({ make: (E, run, mark) => E.C.createReplay(run, mark), busy, steps: 60, maxChecks: MAX_LIVE });

/** เรียกก่อน recordResult (app.js) — ส่วนที่กินเวลา ทำแบบ async */
async function verifyResult(prevData, payload, ctx) {
    const info = inspect(prevData, payload, ctx.now);
    if (info.duplicate) return null;
    if (busyPlayers.has(ctx.playerId)) busy('กำลังตรวจผลรอบก่อนอยู่ รอสักครู่', 429);
    busyPlayers.add(ctx.playerId);
    try { return { runId: info.runId, tick: info.cp ? info.cp.tick : 0, ...await solve(judge(info, ctx.now)) }; } finally { busyPlayers.delete(ctx.playerId); }
}

// รอบที่กำลังตรวจตาม: playerId|runId → { open, log, r, at } · หนึ่งรายการเป็นของการเริ่มหนึ่งครั้งเท่านั้น
const lives = new Map(), liveKey = (playerId, runId) => `${playerId}|${runId}`;
/** การเริ่มครั้งเดียวกันไหม (runId อย่างเดียวไม่พอ: client เป็นคนตั้ง ใช้ซ้ำข้ามวันได้) */
const sameStart = (a, b) => Boolean(a && b && a.runId === b.runId && a.date === b.date && a.at === b.at && a.seed === b.seed);

function recordResult(prevData, payload, ctx) {
    const now = ctx && ctx.now ? ctx.now : new Date();
    const info = inspect(prevData, payload, now); // ตรวจซ้ำกับข้อมูลล่าสุด (ระหว่างรอเล่นซ้ำอาจเปลี่ยนไปแล้ว)
    if (info.duplicate) return info.data;
    const ready = ctx && ctx.verified && ctx.verified.runId === info.runId ? ctx.verified : null;
    if (ready && (info.cut || ready.cut) && ready.tick !== (info.cp ? info.cp.tick : 0)) busy('กำลังตรวจผลรอบก่อนอยู่ รอสักครู่', 503); // จุดเก็บใหม่มาถึงระหว่างตรวจ
    const { result, cut } = ready || solveNow(judge(info, now)), data = info.data;
    let ranked = false;
    if (info.open) { // รอบจัดอันดับ/หอคอยต้องใช้เวลาจริงเท่ากับที่เล่นที่ความเร็วสูงสุด (จำลองล่วงหน้าแล้วส่งทันทีไม่ได้)
        if (tooFast(info.open, result.ticks, now)) fail('เวลาเร็วเกินกว่าที่คนเล่นได้');
        if (info.date) { ranked = cut || !isLate(info.open, now); if (!ranked) abandonDaily(data, info.date, 'late'); } // จุดเก็บมาถึงทันเวลาแล้ว
        else dropTower(data, info.runId);
    } else { // ผลด่าน/ซ้อม: ไม่รู้เวลาเริ่ม จึงคุมว่ารวมกันแล้วเล่นไม่เร็วกว่าเวลาจริง · เกิน = ให้รอแล้วส่งใหม่ ไม่ทิ้ง
        const t = now.getTime(), from = Math.max(data.pace || t - PACE_FIRST_MS, t - PACE_BANK_MS), end = from + result.ticks / C.HZ * 1000 / MAX_SPEED * 0.95;
        if (end > t) busy('ส่งผลถี่เกินไป รอสักครู่', 429);
        data.pace = end;
    }
    const next = P.mergeRun(data, { runId: info.runId, result, ranked, date: info.date, cut, print: info.print }, now.toISOString());
    if (next.daily.open && dailyClosed(next, next.daily.open.date)) delete next.daily.open.cp;
    if (ctx) lives.delete(liveKey(ctx.playerId, info.runId));
    return next;
}
/** ส่งผลรอบเดิมซ้ำ → app.js ไม่ต้องจด log จบเกมอีกบรรทัด */
function isRepeat(prevData, payload) { return Boolean(prevData && Array.isArray(prevData.recent) && payload && prevData.recent.some(r => r.runId === payload.runId)); }
/** จุดเก็บและ seed ของรอบที่ยังเปิดเป็นเรื่องของ server ไม่ส่งให้เบราว์เซอร์ (app.js เรียกก่อนตอบทุกที่) */
function clientData(data) {
    if (!data || !data.daily) return data;
    const bare = o => { const { cp, seed, ...open } = o; return open; }, out = { ...data };
    if (data.daily.open) out.daily = { ...data.daily, open: bare(data.daily.open) };
    if (data.tower && data.tower.opens) out.tower = { ...data.tower, opens: data.tower.opens.map(bare) };
    return out;
}
/** รุ่นของเครื่องเกมที่หน้านี้ใช้ และรุ่นเก่าที่ยังเล่นศึกที่ค้างต่อได้ */
const pageData = () => ({ engine: Engines.current.ver, engines: Engines.older });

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
        // handler ที่แก้ข้อมูลต้องอ่าน-แก้-เขียนโดยไม่มี await คั่น
        return handler(req.body && typeof req.body === 'object' ? req.body : {}, playerId, res);
    });
    const read = playerId => P.normalize(soloStats.getData(playerId, GAME_ID));
    const bad = (res, error) => res.status(400).json({ success: false, error });
    /** หน้าเก่าที่เปิดค้างข้าม deploy: เริ่มรอบใหม่ไม่ได้จนกว่าจะโหลดหน้าใหม่ (ทุกคนในวันเดียวกันต้องเล่นเครื่องเดียวกัน) */
    const stale = (body, res) => { if (!body.engine || body.engine === Engines.current.ver) return false; res.status(409).json({ success: false, reload: true, error: 'เกมอัปเดตแล้ว โหลดหน้าใหม่ก่อนเริ่ม' }); return true; };
    /** รอบจัดอันดับของวันก่อนที่ยังไม่ปิด (เล่นคร่อมเที่ยงคืน) */
    function previous(data, date, now) {
        const o = data && data.daily.open;
        return o && o.date !== date && o.cp && !dailyClosed(data, o.date) && !isLate(o, now) ? { date: o.date, runId: o.runId, savedTicks: o.cp.tick, closesInMs: o.at + WINDOW_MS.daily - now.getTime() } : null;
    }
    function dailyInfo(data, now) {
        const date = P.bangkokDate(now), seed = dailySeed(date), setup = dailySetup(seed);
        const open = data && data.daily.open && data.daily.open.date === date ? data.daily.open : null;
        const last = data && data.daily.last && data.daily.last.date === date ? data.daily.last : null;
        // seed ออกให้ตอน /daily/start เท่านั้น (ไม่งั้นซ้อมก่อนเริ่มรอบจัดอันดับได้) · สำรับกับกติกาดูก่อนได้
        return { date, dayEndsInMs: Date.parse(P.shiftDate(date, 1) + 'T00:00:00+07:00') - now.getTime(), seed: last ? seed : null, deck: setup.deck, units: setup.units, dish: setup.dish, dishLv: setup.dishLv, dish2: setup.dish2, dishLv2: setup.dishLv2, ability: setup.ability, modifiers: setup.modifiers, rounds: S.DAILY_ROUNDS, started: Boolean(open), closed: Boolean(last), rankedRunId: open ? open.runId : null, openAgeMs: open ? now.getTime() - open.at : 0, closesInMs: open ? open.at + WINDOW_MS.daily - now.getTime() : 0, previous: previous(data, date, now), savedTicks: open && open.cp ? open.cp.tick : null, canRestart: Boolean(open && !last && !open.cp && (open.tries || 1) < START_MAX), result: last, streak: data ? P.liveStreak(data, date) : 0 };
    }
    /** เลยเส้นตายแล้ว ผู้เล่นไม่กลับมา: server ปิดให้ → [runId] */
    function expired(data) {
        const now = new Date(), o = data && data.daily && data.daily.open;
        return (o && o.cp && !dailyClosed(data, o.date) && isLate(o, now) ? [o.runId] : []).concat((data && data.tower && data.tower.opens || []).filter(x => isLate(x, now)).map(x => x.runId));
    }

    router.get('/state', async (req, res) => {
        const playerId = getPlayerId(req);
        let data = playerId ? read(playerId) : P.normalize(null);
        const over = playerId ? expired(data) : [];
        if (over.length) { // กลับมาแล้วต้องเห็นคะแนนเลย · คิวช้า/เต็ม = ตอบไปก่อน ครั้งหน้าเห็น
            await Promise.race([Promise.all(over.map(id => closeOpen(playerId, id))).catch(() => {}), new Promise(done => setTimeout(done, 4000))]);
            data = read(playerId);
        }
        const now = new Date();
        res.json({ success: true, data: clientData(data), daily: dailyInfo(data, now), missions: P.missionList(data, P.bangkokDate(now)), isAdmin: admin(playerId), ...pageData() });
    });

    // ---------- ตรวจคะแนนตามรอบที่กำลังเล่น ----------
    // เล่นต่อจากจุดก่อนหน้าเฉพาะช่วงใหม่ ทั้งรอบจึงเท่ากับเล่นซ้ำครั้งเดียว (+1 ครั้งเมื่อ server เริ่มใหม่หรือเงียบไปนาน)
    const following = new Set();
    async function follow(playerId, runId) {
        const key = liveKey(playerId, runId);
        if (following.has(key)) return;
        following.add(key);
        try {
            for (;;) {
                const open = findOpen(read(playerId), runId), cp = open && open.cp;
                if (!cp) lives.delete(key); // จบไปแล้วทางใดทางหนึ่ง
                if (!cp || !cp.tick || (cp.ok && cp.ok.tick === cp.tick && cp.ok.n === cp.log.length)) return;
                const E = engineOf(open);
                let live = lives.get(key);
                if (!live || !sameStart(live.open, open)) {
                    lives.forEach((x, id) => { if (Date.now() - x.at > LIVE_IDLE_MS && !following.has(id)) lives.delete(id); });
                    if (!live && lives.size >= MAX_LIVE) return; // คนเยอะมาก: ไปตรวจตอนปิดรอบแทน
                    const runLog = [];
                    live = { open: { runId: open.runId, date: open.date, at: open.at, seed: open.seed }, log: runLog, r: E.C.createReplay({ ...baseRun(open), log: runLog }, cp.ok) };
                    lives.set(key, live);
                }
                live.at = Date.now();
                if (live.r.done) return; // เดินต่อไม่ได้แล้ว: ใช้ของที่ตรวจผ่านล่าสุด
                live.log.push(...cp.log.slice(live.log.length)); live.r.until = cp.tick;
                await acquire(true); try { await drive(live.r); } finally { release(true); }
                if (live.r.done) { if (live.r.error) log(playerId, `ตรวจจุดเก็บไม่ผ่าน (${live.r.error})`, 'warning', { event: 'solo_soi_point_rejected', reason: live.r.error, mode: modeOf(open), ticks: cp.tick, verifiedTicks: cp.ok ? cp.ok.tick : 0 }); return; }
                const data = read(playerId), now = findOpen(data, runId);
                if (!sameStart(now, open) || !now.cp) continue; // ปิดไปแล้ว (หรือเป็นรอบใหม่แล้ว) ระหว่างตรวจ
                now.cp.ok = { tick: cp.tick, n: cp.log.length, digest: E.C.digest(live.r.game), result: E.C.quitResult(live.r.game) };
                soloStats.setData(playerId, GAME_ID, JSON.parse(JSON.stringify(data))); // ตัดขาดจากเกมที่ยังเดินอยู่
            }
        } catch (error) { if (!error.retry) log(playerId, `ตรวจจุดเก็บไม่สำเร็จ (${error.message})`, 'warning', { event: 'solo_soi_point_rejected', reason: 'error' }); /* คิวเต็ม: จุดเก็บหน้าค่อยตรวจต่อ */ } finally { following.delete(key); }
    }

    const closing = new Map(); // playerId|runId → งานปิดรอบที่กำลังทำ: เรียกกี่ครั้งก็ตรวจครั้งเดียว
    function closeOpen(playerId, runId) {
        const key = liveKey(playerId, runId);
        if (!closing.has(key)) closing.set(key, closeNow(playerId, runId).finally(() => closing.delete(key)));
        return closing.get(key);
    }
    /** ปิดรอบที่มีจุดเก็บ · ปิดไปแล้ว หรือรายวันที่ไม่มีจุดเก็บ = ไม่ทำอะไร */
    async function closeNow(playerId, runId) {
        for (let i = 0; i < 4; i++) {
            const before = findOpen(read(playerId), runId);
            if (!before || before.date && !before.cp) return;
            const saved = before.cp && before.cp.tick, result = saved ? await solve(savedResult(before)) : null;
            const data = read(playerId), open = findOpen(data, runId); // ระหว่างเล่นซ้ำ ผลจบรอบหรือจุดเก็บใหม่อาจมาถึงแล้ว
            if (!sameStart(open, before) || (open.cp && open.cp.log.length) !== (before.cp && before.cp.log.length) || (open.cp && open.cp.tick) !== (before.cp && before.cp.tick)) continue;
            const next = closeAtPoint(data, open, result, new Date()), score = result ? result.score : 0;
            soloStats.setData(playerId, GAME_ID, next);
            lives.delete(liveKey(playerId, runId));
            if (saved || open.date) log(playerId, `ปิดรอบ${open.date ? 'รายวัน' : 'หอคอย'}จากจุดที่เก็บไว้ (${score} คะแนน)`, 'info', { event: 'game_end', mode: modeOf(open), ranked: Boolean(open.date), cut: true, score, seconds: Math.round((saved || 0) / C.HZ), ...(saved && !result ? { broken: true, actions: before.cp.log.length } : {}) });
            return;
        }
        busy('กำลังตรวจผลรอบก่อนอยู่ รอสักครู่', 503);
    }
    let sweeping = false, sweptAt = 0;
    /** เก็บกวาดตอนมีคนเปิดตารางอันดับ: ทีละคน ไม่ต้องมีตัวจับเวลา */
    async function sweep() {
        if (sweeping || Math.abs(Date.now() - sweptAt) < 5000) return;
        sweeping = true; sweptAt = Date.now();
        try { for (const row of soloStats.listGame(GAME_ID)) for (const id of expired(row.data)) await closeOpen(row.playerId, id); }
        catch (error) { /* คิวเต็ม: รอบหน้าค่อยทำต่อ */ } finally { sweeping = false; }
    }
    const tryClose = async (playerId, runId, res) => { try { await closeOpen(playerId, runId); return true; } catch (error) { res.status(503).json({ success: false, error: 'ระบบไม่ว่างชั่วคราว ลองใหม่อีกครั้ง', retry: true }); return false; } };

    // รอบแรกที่ "เริ่ม" ของวันคือรอบจัดอันดับ (กันซ้อมก่อนแล้วค่อยส่งรอบดีสุด)
    post('/daily/start', 'daily', 20, async (body, playerId, res) => {
        if (typeof body.runId !== 'string' || !RUN_ID.test(body.runId)) return bad(res, 'ข้อมูลรอบนี้ไม่ครบ');
        if (stale(body, res)) return undefined;
        const seenNow = new Date(), known = read(playerId), before = known.daily.open, today = P.bangkokDate(seenNow);
        if (body.practice === true) { // ขอซ้อมเท่านั้น: ไม่มีทางเปิดรอบจัดอันดับ
            const refuse = () => { const info = dailyInfo(read(playerId), new Date()), held = info.started && !info.closed; return res.status(409).json({ success: false, confirm: held, newDay: !held, error: held ? 'มีรอบจัดอันดับค้างอยู่' : 'ขึ้นวันใหม่แล้ว เล่นรอบจัดอันดับก่อนซ้อม', daily: info }); };
            if (!dailyClosed(known, today)) { // ซ้อมได้ต่อเมื่อปิดรอบของวันนี้แล้ว หรือยืนยันให้ปิดรอบที่เริ่มใหม่ไม่ได้แล้ว
                if (!before || before.date !== today || body.drop !== true || (!before.cp && (before.tries || 1) < START_MAX)) return refuse();
                if (!before.cp) soloStats.setData(playerId, GAME_ID, abandonDaily(known, today));
                else if (!await tryClose(playerId, before.runId, res)) return undefined;
            }
            const now = new Date(), data = read(playerId), date = P.bangkokDate(now);
            if (!dailyClosed(data, date)) return refuse(); // ข้ามเที่ยงคืนระหว่างปิดรอบ
            return res.json({ success: true, ranked: false, abandoned: Boolean(data.daily.last.abandoned), seed: dailySeed(date), daily: dailyInfo(data, now) });
        }
        // runId ที่เล่นไปแล้ว (จบแล้ว หรือเป็นรอบของวันอื่นที่มีจุดเก็บ) เปิดรอบจัดอันดับใหม่ไม่ได้ · เริ่มแล้วคำตอบหายและยังไม่ได้เล่น = ใช้ต่อได้
        if (!dailyClosed(known, today) && (known.recent.some(r => r.runId === body.runId) || (before && before.runId === body.runId && before.date !== today && before.used))) {
            if (expired(known).includes(body.runId) && !await tryClose(playerId, body.runId, res)) return undefined;
            return res.status(409).json({ success: false, used: true, error: 'รอบนี้ใช้ไปแล้ว โหลดหน้าใหม่แล้วลองอีกครั้ง', daily: dailyInfo(read(playerId), new Date()) });
        }
        // runId เดิม = คำขอเดิมที่มาถึงช้า ห้ามไปปิดรอบที่กำลังเล่น · รอบอื่นยังเปิดอยู่ (อีกเครื่อง/หน้าเก่า) = ต้องยืนยันก่อน (drop)
        const live = before && before.runId !== body.runId && !dailyClosed(known, before.date) && (before.date === today ? !expired(known).includes(before.runId) : Boolean(previous(known, today, seenNow)));
        if (live && body.drop !== true) return res.status(409).json({ success: false, confirm: true, error: 'มีรอบจัดอันดับค้างอยู่ โหลดหน้าใหม่แล้วลองอีกครั้ง', daily: dailyInfo(known, seenNow) });
        // ยืนยันแล้ว หรือหมดเวลาไปแล้ว = ปิดรอบนั้นด้วยคะแนนที่เก็บไว้
        if (before && before.cp && (before.runId !== body.runId || before.date !== P.bangkokDate(new Date())) && !await tryClose(playerId, before.runId, res)) return undefined;
        const now = new Date(), data = read(playerId), date = P.bangkokDate(now), at = now.getTime();
        const open = data.daily.open && data.daily.open.date === date ? data.daily.open : null;
        let ranked = false, abandoned = false;
        if (!dailyClosed(data, date)) {
            const again = open && open.runId === body.runId, tries = open ? open.tries || 1 : 0;
            if (open) lives.delete(liveKey(playerId, open.runId));
            if (again && (open.cp || at - open.at < START_RETRY_MS)) ranked = true;
            else if (!open || (!open.cp && tries < START_MAX)) { data.daily.open = { date, runId: body.runId, at, tries: tries + 1, seed: dailySeed(date), engine: Engines.current.ver }; ranked = true; } // ครั้งก่อนไม่มีอะไรถึงเราเลย = ยังไม่ได้เล่น
            else { abandonDaily(data, date); abandoned = true; }
            soloStats.setData(playerId, GAME_ID, data);
        } else abandoned = Boolean(data.daily.last.abandoned);
        const seed = ranked ? data.daily.open.seed : dailySeed(date);
        return res.json({ success: true, ranked, abandoned, seed, windowSec: WINDOW_MS.daily / 1000, daily: { ...dailyInfo(data, now), seed } });
    });
    // จุดเก็บของรอบจัดอันดับและหอคอย
    post('/checkpoint', 'point', 24, (body, playerId, res) => {
        const data = read(playerId), out = addPoint(data, body, new Date());
        if (out.error) return res.status(out.status).json({ success: false, error: out.error });
        if (out.changed) { soloStats.setData(playerId, GAME_ID, data); follow(playerId, body.runId); }
        return res.json({ success: true, open: out.open, have: out.have });
    });
    // นับคะแนนที่เก็บไว้เลย (เครื่องที่เล่นหายไป หรือเล่นต่อไม่ได้แล้ว)
    post('/close', 'daily', 20, async (body, playerId, res) => {
        if (typeof body.runId !== 'string' || !RUN_ID.test(body.runId)) return bad(res, 'ข้อมูลรอบนี้ไม่ครบ');
        if (!await tryClose(playerId, body.runId, res)) return undefined;
        const data = read(playerId);
        return res.json({ success: true, data: clientData(data), daily: dailyInfo(data, new Date()) });
    });
    // ผู้เล่นเห็นแล้วว่ารอบก่อนหลุดและนับเท่าไร: ไม่ต้องบอกซ้ำ (ทุกเครื่อง)
    post('/seen', 'shop', 60, (body, playerId, res) => {
        const data = read(playerId), last = body.tower === true ? data.tower.cut : data.daily.last;
        if (last && !last.told && (body.tower === true || last.date === body.date)) { last.told = true; soloStats.setData(playerId, GAME_ID, data); }
        return res.json({ success: true, data: clientData(data) });
    });
    router.get('/daily/leaderboard', (req, res) => {
        const date = P.bangkokDate(new Date());
        sweep();
        res.json({ success: true, date, entries: leaderboard(dailyEntry(date), { order: 'desc', limit: 20 }) });
    });
    // หอคอย: server ออก seed ให้ (เลือก seed ง่ายๆ มาเล่นไม่ได้) · หลายเครื่องเล่นคนละรอบพร้อมกันได้
    post('/tower/start', 'tower', 20, async (body, playerId, res) => {
        if (typeof body.runId !== 'string' || !RUN_ID.test(body.runId)) return bad(res, 'ข้อมูลรอบนี้ไม่ครบ');
        if (stale(body, res)) return undefined;
        const known = read(playerId);
        if (known.recent.some(r => r.runId === body.runId)) return res.status(409).json({ success: false, used: true, error: 'รอบนี้ใช้ไปแล้ว โหลดหน้าใหม่แล้วลองอีกครั้ง' });
        if (!findOpen(known, body.runId)) {
            const others = known.tower.opens, late = expired(known), spare = others.filter(x => !late.includes(x.runId)), over = late.filter(id => others.some(x => x.runId === id)).concat(spare.slice(0, Math.max(0, spare.length - TOWER_KEEP + 1)).map(x => x.runId));
            for (const id of over) if (!await tryClose(playerId, id, res)) return undefined;
        }
        const now = Date.now(), data = read(playerId);
        let open = data.tower.opens.find(x => x.runId === body.runId);
        if (!open) { open = { runId: body.runId, seed: `tower-${crypto.randomBytes(8).toString('hex')}`, at: now, engine: Engines.current.ver }; data.tower.opens = data.tower.opens.concat(open).slice(-TOWER_KEEP); soloStats.setData(playerId, GAME_ID, data); }
        return res.json({ success: true, seed: open.seed, ageMs: now - open.at, windowSec: WINDOW_MS.tower / 1000, ranked: S.RANKED });
    });
    const LABEL = { unit: 'ตัวละคร', level: 'เลเวล', evolve: 'วิวัฒนาการ', branch: 'เปลี่ยนสาย', part: 'อะไหล่', dish: 'สูตรจาน' };
    post('/buy', 'shop', 60, (body, playerId, res) => {
        const out = P.buy(soloStats.getData(playerId, GAME_ID), body.kind, body.id, body.level, body.branch, Date.now());
        if (!out.ok) return res.status(400).json({ success: false, error: out.error, data: clientData(out.data) });
        soloStats.setData(playerId, GAME_ID, out.data);
        const item = D.UNITS[body.id] || D.PARTS[body.id] || D.DISHES[body.id];
        log(playerId, `ซื้อ${LABEL[body.kind]} ${item.title}${Number.isInteger(body.level) ? ` ${body.level}` : ''}`, 'info', { event: 'solo_soi_buy', kind: body.kind, item: body.id, price: out.price });
        return res.json({ success: true, data: clientData(out.data), price: out.price });
    });
    post('/equip', 'shop', 60, (body, playerId, res) => {
        const out = P.equip(soloStats.getData(playerId, GAME_ID), body);
        if (!out.ok) return res.status(400).json({ success: false, error: out.error, data: clientData(out.data) });
        soloStats.setData(playerId, GAME_ID, out.data);
        return res.json({ success: true, data: clientData(out.data) });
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
        return res.json({ success: true, data: clientData(data) });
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
    clientData,
    pageData,
    registerRoutes,
    _internal: { dailySeed, dailyEntry, lives }
};

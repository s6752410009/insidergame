/**
 * ตลาดนัดไม่มีวันหลับ (solo) — server ถือเซฟและนาฬิกา
 *
 * client ส่งเป็นชุดคำสั่ง { sid, seq, actions } เครื่องยนต์ตัวเดียวกับหน้าเว็บทำตามที่เวลาของ server แล้วตอบสภาพจริงกลับไป
 *   - seq ซ้ำ = เน็ตหลุดตอนรอคำตอบ → ตอบผลเดิม ไม่ทำซ้ำ · seq ข้าม = server ยังไม่ได้รับชุดก่อน → บอก expected
 *   - เปิดเครื่องใหม่ = sid ใหม่ · ชุดที่ค้างของเครื่องเก่ายังรับอีกหนึ่งชุดใน 1 นาที แล้วบอกให้หยุด
 * ไม่แตะกระเป๋าชิป/เหรียญทองของเว็บ
 *
 * ยังไม่มีหน้า UI: เกมนี้ไม่ถูกลงทะเบียนจนกว่าจะตั้ง SOLO_PREVIEW=market (หรือลบ meta.preview ตอนเปิดตัว)
 */
const crypto = require('crypto');
const C = require('../../public/js/solo/market-core');
const D = require('../../public/js/solo/market-defs');
const E = require('../../public/js/solo/market-events');
const N = require('../../public/js/solo/market-num');
const Race = require('../../public/js/solo/market-race');

const GAME_ID = 'market', TEST_ID = 'market_test';
const MAX_ACTIONS = 40, MAX_BYTES = 16 * 1024;
const SAVE_DELAY = 15000;           // รวมการเขียนฐานข้อมูล: ช้าสุด 15 วินาที (เครื่องดับกะทันหัน client ส่งชุดท้ายๆ ซ้ำได้) · /open ย้ายทำเล และ /m เขียนทันที
const BOARD_MS = 10 * 1000, SUMMARY_MS = 60 * 1000;
const GRACE_MS = 60 * 1000;         // เครื่องเก่าส่งชุดสุดท้ายที่ค้างได้ภายในเวลานี้
const CHECK_PLAYER_MS = 5 * 60 * 1000;
const HOUR = 3600 * 1000, DAY = 24 * HOUR;

class ApiError extends Error {
    constructor(status, code, message, extra) { super(message); Object.assign(this, { status, code, extra: extra || {} }); }
}
const retry = message => new ApiError(503, 'busy', message || 'ระบบไม่ว่างชั่วคราว ลองใหม่อีกครั้ง', { retry: true });
const digest = x => crypto.createHash('sha1').update(JSON.stringify(x)).digest('hex').slice(0, 16);
const idOk = x => typeof x === 'string' && /^[a-zA-Z0-9-]{8,40}$/.test(x);

// เซฟที่ผ่าน C.load() แล้ว (ตรวจ/ย้ายเวอร์ชันครั้งเดียวต่อ object)
const checked = new WeakSet();
function open(raw, now) {
    if (raw && checked.has(raw)) return JSON.parse(JSON.stringify(raw)); // ทำงานบนสำเนาเสมอ: พังกลางทาง = ของเดิมไม่เสีย
    const out = C.load(raw, now);
    // เซฟจากรุ่นใหม่กว่าหรือรูปแบบเสีย: ลองซ้ำไม่ช่วย ไม่เขียนทับ
    if (out.error) throw Object.assign(new ApiError(423, 'save_locked', 'ยังเปิดเซฟนี้ไม่ได้ ข้อมูลของคุณอยู่ครบ ไม่มีอะไรหาย รีเฟรชหน้าอีกครั้ง ถ้ายังไม่หายแจ้งแอดมินได้เลย'), { saveError: out.error });
    return out.S;
}
const freshSave = now => C.create(now, { seed: crypto.randomBytes(8).toString('hex'), look: crypto.randomInt(1, 1e9) });
const clock = (S, now) => Math.max(S.t, now + (S.skew || 0));
function view(S) {
    const out = C.view(S);
    delete out.sess; delete out.adminOp; delete out.logDay;
    out.evNext = null;
    return out;
}

// ---------- คำสั่งของ /m ----------
const RESET_NOTE = 'ล้างเซฟแล้ว ตลาดจิ๋วสัปดาห์นี้เล่นใหม่ได้แต่ไม่ติดอันดับ สัปดาห์หน้ากลับมาติดอันดับตามปกติ';
const ADMIN = {
    /** { minutes } หรือ { log: 10^x } */
    cash(S, x) {
        if (Number.isFinite(x.log) && x.log >= 0 && x.log <= 300) C.earn(S, N.pow10(x.log));
        else if (Number.isFinite(x.minutes) && x.minutes > 0 && x.minutes <= 1e6) C.earn(S, N.mul(N.of(Math.max(1, C.rates(S, S.t, 'base').total)), x.minutes * 60));
        else return false;
        return true;
    },
    /** { hours } ข้ามเวลาเหมือนปิดเกมไป (1-720) */
    skip(S, x, now) {
        if (!Number.isFinite(x.hours) || x.hours < .1 || x.hours > 720) return false;
        S.skew = (S.skew || 0) + Math.round(x.hours * HOUR);
        C.advance(S, clock(S, now));
        return true;
    },
    event(S, x) {
        if (typeof x.id !== 'string' || !Object.prototype.hasOwnProperty.call(E.EVENTS, x.id)) return false;
        C.spawn(S, S.t, x.id);
        return true;
    },
    /** { what: 'stalls' | 'staff' | 'locs' | 'features' } */
    unlock(S, x) {
        if (x.what === 'stalls') D.STALL_IDS.forEach(id => { if (!S.stalls[id]) S.stalls[id] = { lv: 1, cell: C.freeCell(S), spec: 0 }; });
        else if (x.what === 'staff') Object.keys(D.STAFF).forEach(id => C.hire(S, id));
        else if (x.what === 'locs') S.locs = D.LOC_IDS.slice();
        else if (x.what === 'features') while (S.fame.lv < 20) C.addFame(S, D.fameNeed(S.fame.lv) - S.fame.xp);
        else return false;
        return true;
    },
    /** ออร์เดอร์เสร็จ โปรเจกต์เต็ม ยอดขายถึงเป้าย้าย */
    goals(S) {
        S.orders.forEach(o => { o.done = 1; });
        C.addProject(S, E.PROJECT_STAGES[E.PROJECT_STAGES.length - 1].at);
        if (N.log10(S.life) < C.moveNeed(S)) S.life = N.pow10(C.moveNeed(S) + .01);
        return true;
    },
    race(S) { S.race = Race.fresh(S.race.week); S.race.debug = 1; return true; }
};
/** ดูอย่างเดียว ไม่ทำเครื่องหมายเซฟ */
function reveal(S) {
    const next = S.ev ? null : JSON.parse(JSON.stringify(S));
    if (next) { next.evNext = next.t; C.advance(next, next.t + 1); }
    return { nextEventAt: S.ev ? null : S.evNext, nextEvent: next && next.ev ? next.ev.id : S.ev && S.ev.id, race: Race.setup(S.race.week), cardOffer: C.cardOffer(S), followUps: S.next, taste: C.taste(S.loc, S.t), hearts: C.heartsToday(S), twist: C.twist(S), ranked: !S.debug && !S.race.debug, notes: { reset: RESET_NOTE, touched: 'ใช้คำสั่งที่แก้เซฟ = เซฟนี้ไม่ติดอันดับจนกว่าจะล้างเซฟ' } };
}

// ---------- อันดับ ----------
const nights = n => `${n}/${Race.NIGHTS} คืน`;
function raceEntry(week) {
    return S => {
        if (!S || S.debug) return null;
        const r = S.race && S.race.week === week ? S.race : S.raceLast && S.raceLast.week === week ? S.raceLast : null;
        if (!r || r.debug || !(r.value > 0)) return null;
        return { score: r.value, label: `${N.format(N.of(r.value))} บาท · ${nights(r.night)}` };
    };
}
function leaderboardEntry(S) { return raceEntry(C.weekOf(Date.now()))(S); }
const summaries = new WeakMap(); // ต่อหนึ่งแถว (ทุกครั้งที่เซฟได้ object ใหม่)
function summary(raw) {
    if (!raw || !raw.stalls) return null;
    const now = Date.now(), old = summaries.get(raw);
    if (old && Math.abs(now - old.at) < SUMMARY_MS) return old.text;
    let text = null;
    try {
        const S = open(raw, now);
        C.advance(S, clock(S, now));
        const loc = D.LOCS[S.loc].name;
        text = S.till[0] ? `เงินรอเก็บ ${N.format(S.till)} บาท · ${loc}` : `${loc} · เลเวลตลาด ${S.fame.lv}`;
    } catch (error) { if (!error.saveError) throw error; }
    summaries.set(raw, { at: now, text });
    return text;
}
/** ข้อมูลที่ฝังในหน้าเว็บ · เปิดเซฟไม่ได้ = null (หน้าเกมไปขอ /open แล้วโชว์ข้อความ save_locked เอง) */
function publicData(raw) {
    if (!raw || !raw.stalls) return null;
    try { return view(open(raw, Date.now())); } catch (error) { if (error.saveError) return null; throw error; }
}

function registerRoutes(router, helpers) {
    const { getPlayerId, soloStats, rateLimit, ensurePersistedPlayer, log, adminLog, isSiteAdmin, leaderboard } = helpers;
    const admin = id => Boolean(id && typeof isSiteAdmin === 'function' && isSiteAdmin(id));
    const playerSeen = new Map();
    const newer = (a, b) => Boolean(a && (!b || (a.rev || 0) > (b.rev || 0)));

    router.use((req, res, next) => { res.set('Cache-Control', 'no-store'); next(); });

    async function prepare(req, bucket, max) {
        const playerId = getPlayerId(req);
        if (!playerId) throw new ApiError(403, 'identity', 'เปิดหน้าใหม่แล้วลองอีกครั้ง');
        if (!rateLimit(`${GAME_ID}:${bucket}:${playerId}`, max, 60 * 1000)) throw new ApiError(429, 'rate', 'กดถี่เกินไป รอสักครู่', { retry: true });
        if (soloStats.isReady && !soloStats.isReady(playerId, req.body && req.body.slot === 'test' ? TEST_ID : GAME_ID)) throw retry();
        return playerId;
    }
    const post = (path, bucket, max, handler) => router.post(path, async (req, res) => {
        try {
            if (!req.is('application/json')) throw new ApiError(415, 'bad_request', 'ส่งข้อมูลผิดรูปแบบ');
            const playerId = await prepare(req, bucket, max), body = req.body && typeof req.body === 'object' && !Array.isArray(req.body) ? req.body : {};
            if (Number(req.headers['content-length']) > MAX_BYTES || JSON.stringify(body).length > MAX_BYTES) throw new ApiError(413, 'too_big', 'ข้อมูลยาวเกินไป');
            if (body.slot !== undefined && body.slot !== 'main' && body.slot !== 'test') throw new ApiError(400, 'bad_request', 'ข้อมูลไม่ครบ');
            const test = body.slot === 'test';
            if (test && !admin(playerId)) throw new ApiError(403, 'admin', 'เฉพาะแอดมินเว็บ');
            // เวลาเห็นล่าสุดของผู้เล่นไม่ต้องเขียนทุกไม่กี่วินาที
            if (path === '/open' || Date.now() - (playerSeen.get(playerId) || 0) > CHECK_PLAYER_MS) {
                try { await ensurePersistedPlayer(playerId); } catch (error) { console.error('[solo market] player store unavailable:', error.message); throw retry(); }
                if (playerSeen.size > 5000) playerSeen.clear();
                playerSeen.set(playerId, Date.now());
            }
            const key = test ? TEST_ID : GAME_ID;
            res.json(Object.assign({ success: true }, await handler({ playerId, body, key, test, now: Date.now() })));
        } catch (error) {
            if (!(error instanceof ApiError)) console.error('[solo market]', error);
            else if (error.saveError) console.error(`[solo market] save not loaded (${error.saveError})`);
            const e = error instanceof ApiError ? error : new ApiError(500, 'internal', 'มีบางอย่างผิดพลาด ลองใหม่อีกครั้ง', { retry: true });
            res.status(e.status).json(Object.assign({ success: false, code: e.code, error: e.message }, e.extra));
        }
    });
    /** หลัง await สุดท้าย: อ่าน-แก้-เขียนในจังหวะเดียว */
    function commit(ctx, S, urgent) {
        S.rev = (S.rev || 0) + 1;
        checked.add(S);
        soloStats.setData(ctx.playerId, ctx.key, S, { delay: urgent ? 0 : SAVE_DELAY });
    }
    /** อ่านจากฐานข้อมูลอีกครั้งเผื่อ instance ก่อนหน้า (ช่วง deploy) เขียนใหม่กว่าที่โหลดไว้ตอนบูต */
    async function refresh(ctx) {
        if (!soloStats.refresh) return;
        try { await soloStats.refresh(ctx.playerId, ctx.key, newer); } catch (error) { console.error('[solo market] refresh failed:', error.message); throw retry(); }
    }
    const reply = (S, now, extra) => Object.assign({ now: clock(S, now), serverNow: now, save: view(S) }, extra || {});

    /** ดูเฉยๆ ไม่ยึดเครื่อง */
    router.get('/state', async (req, res) => {
        const playerId = getPlayerId(req), now = Date.now();
        try {
            if (playerId && !rateLimit(`${GAME_ID}:state:${playerId}`, 60, 60 * 1000)) return res.status(429).json({ success: false, code: 'rate', error: 'กดถี่เกินไป รอสักครู่', retry: true });
            if (soloStats.isReady && !soloStats.isReady(playerId, GAME_ID)) throw retry();
            const raw = playerId ? soloStats.getData(playerId, GAME_ID) : null, S = raw ? open(raw, now) : null;
            if (S) C.advance(S, clock(S, now));
            return res.json(Object.assign({ success: true, exists: Boolean(S), isAdmin: admin(playerId), now }, S ? reply(S, now) : {}));
        } catch (error) {
            const e = error instanceof ApiError ? error : retry();
            if (e !== error) console.error('[solo market]', error);
            return res.status(e.status).json(Object.assign({ success: false, code: e.code, error: e.message }, e.extra));
        }
    });
    // เส้นทางกลางของเกมเดี่ยวใช้กับเกมนี้ไม่ได้ (เซฟดิบมีของที่ server ต้องเก็บไว้เอง)
    router.get('/stats', (req, res) => res.status(404).json({ success: false, error: 'ใช้ /state' }));
    router.post('/result', (req, res) => res.status(404).json({ success: false, error: 'ใช้ /sync' }));

    /** เริ่มเล่นบนเครื่องนี้ { openId, slot? } · ส่ง openId เดิมซ้ำได้ (เน็ตหลุด) */
    post('/open', 'open', 20, async ctx => {
        if (!idOk(ctx.body.openId)) throw new ApiError(400, 'bad_request', 'ข้อมูลไม่ครบ');
        await refresh(ctx);
        ctx.now = Date.now();
        const raw = soloStats.getData(ctx.playerId, ctx.key), S = raw ? open(raw, ctx.now) : freshSave(ctx.now);
        if (ctx.test) S.debug = 1;
        const t = clock(S, ctx.now), old = S.sess || null;
        C.advance(S, t); C.touch(S, t);
        let sess = old;
        if (!old || old.openId !== ctx.body.openId) {
            sess = S.sess = { sid: crypto.randomUUID(), openId: ctx.body.openId, seq: 0, sum: '', res: [], prev: old ? { sid: old.sid, seq: old.seq, sum: old.sum, res: old.res, at: ctx.now, used: 0 } : null };
        }
        const day = C.dateOf(ctx.now), first = !ctx.test && S.logDay !== day;
        if (first) S.logDay = day;
        commit(ctx, S, true);
        if (first) log(ctx.playerId, raw ? 'กลับมาเปิดตลาด' : 'เปิดตลาดครั้งแรก', 'info', { event: 'solo_market_open', fame: S.fame.lv, loc: S.loc });
        return reply(S, ctx.now, { sid: sess.sid, seq: sess.seq, isAdmin: admin(ctx.playerId), slot: ctx.test ? 'test' : 'main' });
    });

    /** { sid, seq, actions: [...] } actions ว่าง = บอกว่ายังอยู่หน้าจอ */
    post('/sync', 'sync', 90, async ctx => {
        const { sid, seq, actions } = ctx.body;
        if (!idOk(sid) || !Number.isSafeInteger(seq) || seq < 1 || !Array.isArray(actions) || actions.length > MAX_ACTIONS) throw new ApiError(400, 'bad_request', 'ข้อมูลไม่ครบ');
        const sum = digest(actions);
        for (let round = 0; ; round++) {
            const raw = soloStats.getData(ctx.playerId, ctx.key);
            const S = raw ? open(raw, ctx.now) : null, sess = S && S.sess;
            const mine = sess && sess.sid === sid ? sess : null;
            const late = !mine && sess && sess.prev && sess.prev.sid === sid && ctx.now - sess.prev.at < GRACE_MS ? sess.prev : null;
            const s = mine || late;
            if (!s || seq > s.seq + 1) {
                // อาจเพิ่งสลับ instance: อ่านของล่าสุดจากฐานข้อมูลก่อนตัดสิน
                if (round === 0) { await refresh(ctx); ctx.now = Date.now(); continue; }
                if (!S) throw new ApiError(409, 'taken_over', 'เปิดตลาดใหม่อีกครั้ง');
                C.advance(S, clock(S, ctx.now));
                // รู้แน่ว่าอีกเครื่องเปิดทีหลังก็ต่อเมื่อ sid นี้คือเครื่องก่อนหน้า ไม่งั้นแค่บอกให้เปิดใหม่
                const other = sess && sess.prev && sess.prev.sid === sid;
                if (!s) throw new ApiError(409, 'taken_over', other ? 'ตลาดนี้กำลังเปิดอยู่ที่อีกเครื่อง ความคืบหน้าอยู่ครบ' : 'ตลาดถูกเปิดใหม่ไปแล้ว กดเปิดต่อที่นี่ได้เลย ความคืบหน้าอยู่ครบ', reply(S, ctx.now));
                throw new ApiError(409, 'gap', 'เชื่อมต่อใหม่ครู่หนึ่ง', reply(S, ctx.now, { expected: s.seq + 1 }));
            }
            const t = clock(S, ctx.now);
            if (seq <= s.seq) { // ส่งซ้ำ: ไม่ทำอีก
                C.advance(S, t);
                if (seq === s.seq && s.sum !== sum) throw new ApiError(409, 'conflict', 'เชื่อมต่อใหม่ครู่หนึ่ง', reply(S, ctx.now, { expected: s.seq + 1 }));
                return reply(S, ctx.now, { seq: s.seq, dup: true, results: seq === s.seq ? s.res : [], takenOver: Boolean(late) });
            }
            if (late && late.used) throw new ApiError(409, 'taken_over', 'ตลาดนี้กำลังเปิดอยู่ที่อีกเครื่อง ความคืบหน้าอยู่ครบ', reply(S, ctx.now));
            const before = S.moves, raceNight = S.race.night;
            C.advance(S, t); C.touch(S, t);
            const results = actions.map(a => C.apply(S, a));
            Object.assign(s, { seq, sum, res: results });
            if (late) late.used = 1;
            commit(ctx, S, S.moves > before);
            if (S.race.night !== raceNight) board.clear(); // ผู้เล่นเห็นคะแนนตัวเองทันที
            if (!ctx.test && S.moves > before) log(ctx.playerId, `ย้ายทำเลไป${D.LOCS[S.loc].name}`, 'success', { event: 'solo_market_move', moves: S.moves, loc: S.loc, fame: S.fame.lv });
            if (!ctx.test && raceNight < Race.NIGHTS && S.race.night >= Race.NIGHTS) log(ctx.playerId, `จบตลาดจิ๋วประจำสัปดาห์ ${N.format(N.of(S.race.value))} บาท`, 'success', { event: 'solo_market_race', week: S.race.week, value: S.race.value });
            return reply(S, ctx.now, { seq, results, takenOver: Boolean(late) });
        }
    });

    const board = new Map(); // week -> { at, body } อันดับไม่ต้องไล่ใหม่ทุกคำขอ
    router.get('/race/leaderboard', (req, res) => {
        const now = Date.now(), week = req.query.week === 'last' ? C.weekOf(now - 7 * DAY) : C.weekOf(now), old = board.get(week);
        if (old && Math.abs(now - old.at) < BOARD_MS) return res.json(old.body);
        const body = { success: true, week, setup: Race.setup(week), entries: leaderboard(raceEntry(week), { order: 'desc', limit: 20 }) };
        if (board.size > 4) board.clear();
        board.set(week, { at: now, body });
        return res.json(body);
    });

    /** /m — { op, opId, slot?, ... } เฉพาะแอดมินเว็บ ตรวจที่นี่ทุกครั้ง · opId เดิม = ไม่ทำซ้ำ */
    post('/admin', 'admin', 60, async ctx => {
        const x = ctx.body, op = x.op;
        if (!admin(ctx.playerId)) throw new ApiError(403, 'admin', 'เฉพาะแอดมินเว็บ');
        const changes = op === 'reset' || (typeof op === 'string' && Object.prototype.hasOwnProperty.call(ADMIN, op));
        if (!idOk(x.opId) || (op !== 'reveal' && !changes)) throw new ApiError(400, 'bad_request', 'ไม่รู้จักคำสั่งนี้');
        await refresh(ctx);
        ctx.now = Date.now();
        const raw = soloStats.getData(ctx.playerId, ctx.key);
        if (!raw) throw new ApiError(400, 'bad_request', 'เปิดตลาดก่อนแล้วค่อยใช้ /m');
        let S = open(raw, ctx.now);
        C.advance(S, clock(S, ctx.now));
        const detail = { slot: ctx.test ? 'test' : 'main' };
        ['id', 'what', 'hours', 'minutes', 'log'].forEach(k => { if (['string', 'number'].includes(typeof x[k])) detail[k] = typeof x[k] === 'string' ? x[k].slice(0, 40) : x[k]; });
        if (op === 'reveal') {
            adminLog(ctx.playerId, 'ใช้ /m: reveal', { event: 'solo_market_admin', op, ...detail });
            return reply(S, ctx.now, { reveal: reveal(S) });
        }
        if (S.adminOp === x.opId) return reply(S, ctx.now, { dup: true });
        if (op === 'reset') {
            if (x.confirm !== true) throw new ApiError(400, 'bad_request', 'ยืนยันก่อนล้างเซฟ');
            const old = S;
            S = freshSave(ctx.now);
            S.sess = old.sess; S.rev = old.rev; S.logDay = old.logDay; S.debug = ctx.test ? 1 : 0;
            S.race.debug = 1; // ตลาดจิ๋วสัปดาห์นี้เล่นใหม่ได้แต่ไม่ติดอันดับ
        } else {
            if (!ADMIN[op](S, x, ctx.now)) throw new ApiError(400, 'bad_request', 'ค่าที่ส่งมาไม่ถูกต้อง');
            C.settle(S, S.t);
            S.debug = 1;
        }
        S.adminOp = x.opId;
        commit(ctx, S, true);
        board.clear();
        adminLog(ctx.playerId, `ใช้ /m: ${op}${ctx.test ? ' (เซฟทดสอบ)' : ''}`, { event: 'solo_market_admin', op, ...detail });
        return reply(S, ctx.now, op === 'reset' ? { note: RESET_NOTE } : {});
    });
}

module.exports = {
    meta: {
        id: GAME_ID,
        order: 3,
        title: 'ตลาดนัดไม่มีวันหลับ',
        emoji: '🏮',
        tagline: 'จัดแผง เลือกคน แล้วปล่อยให้ตลาดทำเงินทั้งคืน',
        accent: '#e11d48',
        cover: '/assets/games/solo/market/cover.jpg',
        preview: true // ยังไม่มีหน้าเล่น: ลงทะเบียนเฉพาะเมื่อ SOLO_PREVIEW มี "market"
    },
    recordResult() { throw new Error('เกมนี้บันทึกผ่าน /sync'); },
    publicData,
    summary,
    leaderboardEntry,
    leaderboardOrder: 'desc',
    registerRoutes,
    _internal: { ADMIN, freshSave, raceEntry, MAX_ACTIONS, GRACE_MS }
};

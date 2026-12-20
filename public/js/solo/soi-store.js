/**
 * ศึกปากซอย — ข้อมูลผู้เล่น: สถานะจาก server + ผลที่ยังรอส่ง, ตั้งค่า, รอบที่ค้างอยู่
 *
 * ที่แสดง = ข้อมูล server ล่าสุด + ผลในคิว (รวมในเครื่องไว้ก่อน) · ผลเดิมใช้ runId เดิมเสมอ server จึงนับครั้งเดียว
 * คิวตัวจริงอยู่ในหน่วยความจำ · localStorage เป็นสำเนาไว้กู้ตอนปิดหน้า (เขียนไม่ได้ก็ยังส่ง)
 * ทุกรอบจำรุ่นของเครื่องเกม (ver) ไว้: แก้สมดุลแล้ว server ยังตรวจด้วยรุ่นเดิม และหน้าเว็บโหลดรุ่นเดิมมาเล่นศึกที่ค้างต่อ
 * server ตอบ 400 = ปฏิเสธถาวร (ทิ้ง แล้วบอกผู้เล่นเสมอ) · 403/429/5xx/เน็ตหลุด = เก็บไว้ส่งใหม่
 */
(function () {
    'use strict';
    const P = window.SoiProgress, C = window.SoiCore, D = window.SoiDefs;
    const API = '/api/solo/soi';
    const BOOT = window.SOI_BOOT || {};
    const KEY = { queue: 'soi:queue:v1', base: 'soi:data:v1', run: 'soi:run:v1', prefs: 'soi:prefs:v1', seen: 'soi:seen:v1', start: 'soi:start:v1', tower: 'soi:tower:v1' }, QUEUE_MAX = 100, POINT_MS = 15000;
    function load(key, fallback) { try { const raw = localStorage.getItem(key); return raw ? JSON.parse(raw) : fallback; } catch (e) { return fallback; } }
    function save(key, value) { try { if (value === null) localStorage.removeItem(key); else localStorage.setItem(key, JSON.stringify(value)); return true; } catch (e) { return false; /* เต็ม/ปิดไว้ */ } }
    const listeners = [];
    const changed = what => listeners.forEach(fn => fn(what));

    let base = P.normalize(BOOT.data || load(KEY.base, null)), daily = null, dailyAt = 0, dailyWall = 0, view = null;
    const mem = [], gone = new Set(), keyOf = x => x.payload.runId + '|' + x.at;
    let copied = true; // สำเนาในเครื่องตรงกับคิวไหม (ไม่ตรง = ปิดหน้าแล้วผลหาย)
    /** ผลของแท็บนี้ + สำเนาในเครื่อง (จากครั้งก่อน/อีกแท็บ) เรียงตามเวลา */
    function queue() {
        const q = load(KEY.queue, []), have = new Set(mem.map(keyOf));
        return (Array.isArray(q) ? q : []).filter(x => x && x.payload && x.result && !gone.has(keyOf(x)) && !have.has(keyOf(x))).concat(mem).sort((a, b) => (a.at < b.at ? -1 : a.at > b.at ? 1 : 0));
    }
    function keep() {
        const q = queue();
        copied = save(KEY.queue, q.length ? q : null);
        if (!copied) { save(KEY.base, null); copied = save(KEY.queue, q.length ? q : null); } // ที่เต็ม: ข้อมูลที่ server มีอยู่แล้วลบได้
    }
    /** ข้อมูลที่ใช้แสดง (รวมผลที่ยังไม่ถึง server) */
    function real() {
        if (view) return view;
        view = base;
        queue().forEach(it => { if (!view.recent.some(r => r.runId === it.payload.runId)) { try { view = P.mergeRun(view, { runId: it.payload.runId, result: it.result, ranked: it.ranked, date: it.date }, it.at); } catch (e) { /* ข้อมูลเก่าเพี้ยน */ } } });
        return view;
    }
    // แอดมินเปิด "ปลดล็อกทุกด่าน" (/m): เห็นทุกอย่างเปิดหมด · ตัวที่ยังไม่มีจริงเป็นตัวทดสอบเลเวลเต็ม จัดทีมเก็บในเครื่อง ไม่ส่ง server
    let test = load('soi:test:v1', null) || {}, shown = null, shownOf = null;
    function setTest(next) { test = next; save('soi:test:v1', test); shownOf = null; changed('data'); }
    function data() {
        const d = real(); if (!d.debugUnlock || !BOOT.admin) return d;
        if (shownOf === d) return shown;
        const units = Object.assign({}, d.units), branches = test.branches || {};
        D.UNIT_IDS.forEach(id => { if (!units[id]) units[id] = { own: true, lv: D.LEVEL_MAX, evo: 2, branch: branches[id] || 'A', test: true }; });
        shownOf = d; shown = Object.assign({}, d, { openAll: true, units, dish2: d.dish2 || D.DISH_MATES[d.dish][0] }, test.loadout); return shown;
    }
    /** รอบนี้ server จะรับไหม (ด่านกับทีมปลดล็อกจริง) */
    const isReal = (id, hard, req) => P.isUnlocked(real(), id, hard) && !P.buildRun(real(), req).error;
    function testEquip(body) {
        const d = data(), next = Object.assign({ deck: d.deck, dish: d.dish, dish2: d.dish2, ability: d.ability }, body);
        if (next.dish === next.dish2) { if (body.dish) next.dish2 = d.dish; else next.dish = d.dish2; }
        setTest(Object.assign({}, test, { loadout: next })); return { ok: true };
    }
    let toldDate = null, toldTower = null; // กันคำตอบที่ออกจาก server ก่อนรู้ว่าบอกแล้ว
    function setBase(next) { base = P.normalize(next); const l = base.daily.last, t = base.tower.cut; if (l && l.date === toldDate) l.told = true; if (t && t.runId === toldTower) t.told = true; save(KEY.base, base); view = null; changed('data'); }

    function id(prefix) { const b = new Uint32Array(2); if (window.crypto && window.crypto.getRandomValues) window.crypto.getRandomValues(b); else { b[0] = Math.random() * 4294967296; b[1] = Date.now() % 4294967296; } return prefix + '-' + b[0].toString(36) + b[1].toString(36); }

    async function call(method, path, body, limit, keepalive) {
        const stop = new AbortController(), timer = setTimeout(() => stop.abort(), limit || 12000); // ค้าง = ถือว่าเน็ตหลุด
        try {
            const res = await fetch(API + path, { method, signal: stop.signal, keepalive: Boolean(keepalive), credentials: 'same-origin', cache: 'no-store', headers: body ? { 'Content-Type': 'application/json' } : undefined, body: body ? JSON.stringify(body) : undefined });
            let json = null;
            try { json = await res.json(); } catch (e) { json = null; }
            return { ok: res.ok && Boolean(json && json.success), status: res.status, json: json || {}, retryAfter: Number(res.headers.get('retry-after')) || 0 };
        } finally { clearTimeout(timer); }
    }
    function keepDaily(d) { daily = d; dailyAt = performance.now(); dailyWall = Date.now(); }
    function setDaily(d) { keepDaily(d); changed('daily'); }
    /** เลยเที่ยงคืนไทยไปแล้วตั้งแต่ server ตอบล่าสุด (นาฬิกาสองแบบ: เครื่องหลับแล้ว performance.now อาจหยุด) */
    const dayOver = () => Boolean(daily && daily.dayEndsInMs && Math.max(performance.now() - dailyAt, Date.now() - dailyWall) >= daily.dayEndsInMs);
    async function refresh() {
        try { const r = await call('GET', '/state'); if (r.ok) { keepDaily(r.json.daily || null); setBase(r.json.data); changed('daily'); } return r.ok; } catch (e) { return false; }
    }

    // ---------- คิวส่งผล ----------
    let flushing = false, timer = null, delay = 3000;
    const status = {}; // runId → 'sending' | 'ok' | 'late' | 'closed' | 'cut' | 'repeat' | 'offline' | ข้อความปฏิเสธ
    const refused = []; // ผลที่ server ไม่รับและยังไม่ได้บอกผู้เล่น
    const counted = {}; // runId → lastResult ที่ server คิดให้ (ดาว/เหรียญจริง)
    function mark(runId, s) { status[runId] = s; changed('result'); }
    /** เก็บผลแล้วเริ่มส่ง · คืนสรุปที่คิดในเครื่อง (ดาวใหม่ เหรียญ ความสำเร็จ) · opts.sendBy = เส้นตายของรอบจัดอันดับ */
    function submit(payload, result, opts) {
        const at = new Date().toISOString(), o = opts || {};
        const entry = { payload: Object.assign({}, payload, { ver: BOOT.engine }), result, ranked: Boolean(o.ranked), date: o.date || null, at, sendBy: o.ranked ? o.sendBy || 0 : 0 };
        const preview = P.mergeRun(real(), { runId: payload.runId, result, ranked: entry.ranked, date: entry.date }, at).lastResult;
        mem.push(entry);
        // คิวยาวเกิน: ทิ้งรอบที่แพ้ → รอบชนะซ้ำของด่านที่มีชัยชนะก่อนหน้าแล้ว · ชัยชนะแรกของด่านกับรอบจัดอันดับไม่ทิ้ง (ด่านถัดไปต้องพึ่ง)
        for (let list = queue(); list.length > QUEUE_MAX; list = queue()) {
            const old = list.slice(0, -1), camp = x => x.payload.mode === 'campaign' || x.payload.mode === 'hard', key = x => x.payload.mode + x.payload.stageId;
            const again = (x, i) => { const t = base[x.payload.mode === 'hard' ? 'hard' : 'stages'][x.payload.stageId]; return Boolean(t && t.wins) || old.slice(0, i).some(y => camp(y) && y.result.win && key(y) === key(x)); };
            const out = old.find(x => !x.ranked && camp(x) && !x.result.win) || old.find((x, i) => camp(x) && again(x, i)) || old.find(x => !x.ranked && x.payload.mode === 'daily');
            if (!out) break;
            forget(out);
        }
        keep();
        view = null; mark(payload.runId, 'sending'); changed('data');
        delay = 3000; flush();
        return preview;
    }
    function forget(it) { gone.add(keyOf(it)); for (let i = mem.length - 1; i >= 0; i--) if (keyOf(mem[i]) === keyOf(it)) mem.splice(i, 1); }
    function drop(it) { forget(it); keep(); view = null; }
    /** server นับรอบนี้ไว้อย่างไร: ส่งซ้ำได้ของเดิม = ok · คนละผล = อีกแท็บส่งไปก่อน · รอบจัดอันดับที่ไม่เข้าอันดับต้องบอก */
    function verdict(it) {
        const id = it.payload.runId, rec = base.recent.find(r => r.runId === id), done = base.lastResult, last = base.daily.last;
        if (rec && (Number(rec.score) !== Number(it.result.score) || done && done.runId === id && done.ticks !== it.result.ticks)) return rec.cut ? 'cut' : 'repeat';
        if (!it.ranked) return 'ok';
        if (done && done.runId === id) return done.ranked ? 'ok' : last && last.date === it.date && last.late ? 'late' : 'closed';
        return last && last.date === it.date && !last.abandoned && last.score === it.result.score ? 'ok' : last && last.date === it.date && last.late ? 'late' : 'closed';
    }
    async function flush() {
        if (flushing) return;
        clearTimeout(timer);
        flushing = true;
        let wait = 0;
        try {
            for (let it = queue()[0]; it; it = queue()[0]) { // ทีละผลตามลำดับ: ด่านถัดไปปลดล็อกจากผลก่อนหน้า
                const runId = it.payload.runId;
                let r;
                try { r = await call('POST', '/result', it.payload, 20000); } catch (e) { mark(runId, 'offline'); wait = delay; break; }
                if (r.ok) { drop(it); const last = r.json.data.lastResult; if (last && last.runId === runId) counted[runId] = last; setBase(r.json.data); mark(runId, verdict(it)); if (it.payload.mode === 'tower' || it.payload.mode === 'daily') changed('board'); }
                else if (r.status === 400 || r.status === 404 || r.status === 413) { drop(it); refused.push({ runId, mode: it.payload.mode, stageId: it.payload.stageId, win: it.result.win, error: r.json.error || 'บันทึกผลนี้ไม่ได้' }); mark(runId, r.json.error || 'บันทึกผลนี้ไม่ได้'); changed('refused'); refresh(); }
                else { mark(runId, 'offline'); wait = Math.max(delay, r.retryAfter * 1000); break; }
            }
        } finally { flushing = false; }
        if (wait) { timer = setTimeout(flush, wait); delay = Math.min(delay * 2, 60000); } else delay = 3000;
    }
    window.addEventListener('beforeunload', e => { if (!copied && queue().length) { e.preventDefault(); e.returnValue = ''; } });
    window.addEventListener('online', () => { delay = 3000; flush(); });

    // ---------- ร้าน / เครื่องมือ ----------
    async function shop(path, body) {
        if (data().openAll) {
            if (path === '/buy' && body.kind === 'branch' && data().units[body.id].test) { setTest(Object.assign({}, test, { branches: Object.assign({}, test.branches, { [body.id]: body.branch }) })); return { ok: true }; }
            if (path === '/equip') { if (test.loadout || !P.equip(real(), body).ok) return testEquip(body); }
        }
        try { const r = await call('POST', path, body); if (r.json.data) setBase(r.json.data); return r.ok ? { ok: true } : { ok: false, error: r.json.error || 'ลองใหม่อีกครั้ง' }; }
        catch (e) { return { ok: false, error: 'ต่อเน็ตไม่ได้ ลองใหม่อีกครั้ง' }; }
    }

    // ---------- รายวัน ----------
    // runId ของการเริ่มที่ยังไม่ได้คำตอบ: เก็บไว้ก่อนส่งครั้งแรก ใช้ซ้ำจน server ตอบ (รีเฟรชก็ยังเป็นรอบเดิม)
    let startId = load(KEY.start, null);
    if (typeof startId !== 'string') startId = null;
    let startCopied = Boolean(startId);
    function startPending() { if (startId && startCopied && load(KEY.start, null) !== startId) startId = null; return Boolean(startId); } // อีกแท็บได้คำตอบไปแล้ว = ไม่ใช่ของเรา
    /** การเริ่มที่ค้างยังต่อเป็นรอบเดิมได้ไหม: 'none' ไม่มี · 'open' ต่อได้ (ยังไม่มีอะไรถึง server = ยังไม่ได้เล่น) · 'stale' เริ่มใหม่ครบจำนวนแล้ว */
    function startState() {
        if (!startPending() || !daily || daily.rankedRunId !== startId || daily.closed) return 'none';
        return daily.canRestart || daily.openAgeMs + (performance.now() - dailyAt) < 50000 ? 'open' : 'stale';
    }
    /** ส่งคำขอเริ่ม · เน็ตสะดุด: ส่งซ้ำด้วย runId เดิม server จึงนับเป็นรอบเดียวกัน → { r, sent } */
    async function ask(path, body) {
        let r = null, sent = 0;
        for (let i = 0; i < 3; i++) {
            if (i) await new Promise(ok => setTimeout(ok, 900));
            sent = Date.now(); // เวลาที่บอกผู้เล่นนับจากตอนส่ง จึงไม่มีทางช้ากว่าของ server
            try { r = await call('POST', path, Object.assign({ engine: BOOT.engine }, body), 6000); } catch (e) { r = null; }
            if (r && r.status < 500) break;
        }
        return { r, sent };
    }
    const failed = r => ({ ok: false, reload: Boolean(r && r.json.reload), error: r ? r.json.error || 'เริ่มไม่ได้ ลองใหม่อีกครั้ง' : 'ต่อเน็ตไม่ได้ ลองใหม่อีกครั้ง' });
    /** drop = ผู้เล่นยืนยันแล้วว่าให้ปิดรอบที่ค้าง · ไม่ยืนยันแล้วมีรอบค้าง → { confirm: true } */
    async function startDaily(drop, practice, again) {
        if (!practice && !startPending()) { startId = id('daily'); startCopied = save(KEY.start, startId); }
        const runId = practice ? id('daily') : startId; // ซ้อม = รอบของตัวเอง ไม่ยุ่งกับการเริ่มจัดอันดับที่ค้าง
        const { r, sent } = await ask('/daily/start', { runId, drop: Boolean(drop), practice: Boolean(practice) });
        if (r && r.status === 409 && r.json.used && !again) { startId = null; save(KEY.start, null); return startDaily(drop, practice, true); } // runId ค้างจากรอบที่เล่นไปแล้ว: ขอใหม่ครั้งเดียว
        if (r && r.status === 409 && r.json.daily && !r.json.used) { setDaily(r.json.daily); return { ok: false, confirm: Boolean(r.json.confirm), newDay: Boolean(r.json.newDay) }; }
        if (!r || !r.ok) { if (!r || !r.json.reload) await refresh(); return failed(r); }
        if (!practice) { startId = null; save(KEY.start, null); }
        setDaily(Object.assign({}, daily, r.json.daily));
        return { ok: true, runId, ranked: r.json.ranked, seed: r.json.seed || daily.seed, date: daily.date, sendBy: sent - (daily.openAgeMs || 0) + (r.json.windowSec || 0) * 1000 };
    }
    // ---------- หอคอย: server ออก seed ให้ ----------
    async function startTower(again) {
        let runId = load(KEY.tower, null);
        if (typeof runId !== 'string') { runId = id('tower'); save(KEY.tower, runId); }
        const { r, sent } = await ask('/tower/start', { runId });
        if (r && r.status === 409 && r.json.used && !again) { save(KEY.tower, null); return startTower(true); }
        if (!r || !r.ok) return failed(r);
        save(KEY.tower, null);
        return { ok: true, runId, seed: r.json.seed, sendBy: sent - (r.json.ageMs || 0) + (r.json.windowSec || 0) * 1000 };
    }

    // ---------- จุดเก็บ ----------
    /**
     * ส่งเฉพาะคำสั่งที่ server ยังไม่มี ทุก 15 วิ · force = ตอนพัก ซ่อนแท็บ ปิดหน้า เลือกของขลัง
     * พลาดก็ไม่เป็นไร ครั้งหน้าส่งต่อจากที่ server มี
     */
    let point = { runId: null };
    async function checkpoint(g, meta, force) {
        if (!(meta.mode === 'tower' || meta.ranked) || g.over || !g.tick) return; // tick 0 = ยังโหลดภาพอยู่: หลุดตรงนี้ยังเริ่มใหม่ได้
        if (point.runId !== meta.runId) point = { runId: meta.runId, have: 0, tick: -1, at: -Infinity, busy: false, off: false };
        const p = point, now = performance.now();
        if (p.off || g.tick <= p.tick && g.log.length <= p.have || (!force && (p.busy || now - p.at < POINT_MS))) return;
        const from = p.have, log = g.log.slice(from, from + 1000), all = from + log.length === g.log.length, tick = all ? g.tick : log[log.length - 1][0];
        p.at = now; p.busy = true;
        try {
            const r = await call('POST', '/checkpoint', Object.assign(C.exportRun(g, meta.runId), { tick, from, log }), 10000, true);
            if (r.ok && !r.json.open) { p.off = true; if (!g.over) changed('closed-elsewhere'); }
            else if (r.ok) { p.have = r.json.have; if (p.have >= from + log.length) p.tick = Math.max(p.tick, tick); }
            else if (r.status === 409) { p.off = true; if (!g.over) changed('closed-elsewhere'); }
        } catch (e) { /* เน็ตหลุด: รอบหน้าค่อยส่ง */ } finally { p.busy = false; }
    }
    /** ปิดรอบที่ค้างด้วยคะแนนที่ server เก็บไว้ → { error } หรือ { rec } ผลที่นับ (null = ไม่มีอะไรให้นับ) */
    async function closeRun(runId) {
        try {
            const r = await call('POST', '/close', { runId }, 15000); if (!r.ok) return { error: r.json.error || 'ลองใหม่อีกครั้ง' };
            setBase(r.json.data); setDaily(r.json.daily); changed('board'); return { rec: base.recent.find(x => x.runId === runId) || null };
        } catch (e) { return { error: 'ต่อเน็ตไม่ได้ ลองใหม่อีกครั้ง' }; }
    }
    /** ผู้เล่นเห็นผลของรอบที่หลุดแล้ว: จำไว้ที่ server จะได้บอกครั้งเดียวทุกเครื่อง */
    function told(tower) {
        const last = tower ? base.tower.cut : base.daily.last; if (!last || last.told || !(tower || last.cut || last.abandoned)) return;
        last.told = true; if (tower) toldTower = last.runId; else toldDate = last.date; view = null; save(KEY.base, base);
        call('POST', '/seen', tower ? { tower: true } : { date: last.date }, 8000, true).catch(() => { /* ครั้งหน้าบอกซ้ำ ดีกว่าไม่บอก */ });
    }
    async function board(kind) { const r = await call('GET', kind === 'daily' ? '/daily/leaderboard' : '/leaderboard'); if (!r.ok) throw new Error('board'); return r.json.entries || []; }
    async function debug(action, detail) { try { const r = await call('POST', '/debug', { action, detail: detail || '' }); if (r.ok && r.json.data && (action === 'unlock' || action === 'lock')) { test = {}; save('soi:test:v1', null); shownOf = null; setBase(r.json.data); } return r.ok ? null : (r.json.error || 'ใช้คำสั่งนี้ไม่ได้'); } catch (e) { return 'ต่อเน็ตไม่ได้'; } }

    // ---------- ตั้งค่า + สิ่งที่เคยเห็นแล้ว ----------
    const prefs = Object.assign({ speed: 1, lane: 0, eco: false, upright: false, tower: null }, load(KEY.prefs, {}));
    const seen = load(KEY.seen, {}) || {};
    function learn(key) { seen[key] = (seen[key] || 0) + 1; save(KEY.seen, seen); }

    // ---------- รอบที่ค้าง ----------
    function saveRun(g, meta) { save(KEY.run, g ? { v: 1, ver: BOOT.engine, run: C.exportRun(g, meta.runId), tick: g.tick, meta } : null); }
    /** เล่นซ้ำ log จนถึงจุดที่ค้างไว้ → { g, meta } หรือ null (เครื่องเกมเปลี่ยนรุ่น/ข้อมูลเพี้ยน) */
    function loadRun() {
        const s = load(KEY.run, null);
        if (!s || s.v !== 1 || !s.run || !s.meta || C.checkRun(s.run)) return null;
        if (s.ver !== BOOT.engine && (s.meta.mode === 'tower' || s.meta.ranked)) return null; // server ตรวจด้วยรุ่นที่เริ่ม: เล่นต่อด้วยรุ่นอื่นไม่นับ
        try {
            const g = C.createGame(s.run), log = s.run.log;
            let i = 0;
            for (;;) {
                while (i < log.length && log[i][0] === g.tick) { if (!C.act(g, log[i][1], log[i][2])) return null; i++; }
                if (i < log.length && log[i][0] < g.tick) return null;
                if (g.over || g.tick >= s.tick || g.offer) break;
                C.step(g);
            }
            return g.over || i < log.length ? null : { g, meta: s.meta };
        } catch (e) { return null; }
    }

    window.SoiStore = {
        data, isReal, refresh, submit, flush, status, counted, id, shop, startDaily, startTower, startState, checkpoint, closeRun, told, dayOver, refused, board, debug, prefs, seen, learn, saveRun, loadRun,
        savePrefs: () => save(KEY.prefs, prefs), hasSavedRun: () => Boolean(load(KEY.run, null)), savedMeta: () => { const s = load(KEY.run, null); return s && s.meta || null; }, savedTick: () => { const s = load(KEY.run, null); return s && s.tick || 0; },
        get daily() { return daily; }, /** ผลที่ server ปิดให้ระหว่างที่ไม่อยู่ */ get cuts() { return { daily: base.daily.last, tower: base.tower.cut || null }; }, record: runId => base.recent.find(r => r.runId === runId), /** เวลานาฬิกาที่ server จะปิดรอบซึ่งเหลืออีก ms */ closeClock: ms => Date.now() + ms - (performance.now() - dailyAt), get copied() { return copied; }, pending: () => queue().length, startPending, rankedPending: () => queue().some(x => x.ranked),
        /** เวลาสุดท้ายที่คะแนนจัดอันดับที่ค้างอยู่ต้องถึง server (ms) · 0 = ไม่มี */
        sendBy: () => { const it = queue().find(x => x.ranked); return it ? it.sendBy || 0 : 0; }, onChange: fn => listeners.push(fn)
    };
})();

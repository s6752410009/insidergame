/**
 * สี่แยกวุ่นวาย — ข้อมูลผู้เล่น: สถานะจาก server + ผลที่ยังรอส่ง, ตั้งค่า, รอบที่ค้างอยู่
 *
 * ที่แสดง = ข้อมูล server ล่าสุด + ผลในคิว (รวมในเครื่องไว้ก่อน) · ผลเดิมใช้ runId เดิมเสมอ server จึงนับครั้งเดียว
 * คิวตัวจริงอยู่ในหน่วยความจำ · localStorage เป็นสำเนาไว้กู้ตอนปิดหน้า (เขียนไม่ได้ก็ยังส่ง)
 * server ตอบ 400 = ปฏิเสธถาวร (ทิ้ง) · 403/429/5xx/เน็ตหลุด = เก็บไว้ส่งใหม่
 */
(function () {
    'use strict';
    const P = window.TrafficProgress, C = window.TrafficCore;
    const API = '/api/solo/traffic';
    const BOOT = window.TRAFFIC_BOOT || {};
    const KEY = { queue: 'traffic:queue:v1', base: 'traffic:data:v1', run: 'traffic:run:v1', prefs: 'traffic:prefs:v1', seen: 'traffic:seen:v1', start: 'traffic:start:v1' }, QUEUE_MAX = 60, POINT_MS = 15000;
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
    function data() {
        if (view) return view;
        view = base;
        queue().forEach(it => { if (!view.recent.some(r => r.runId === it.payload.runId)) { try { view = P.mergeRun(view, { runId: it.payload.runId, result: it.result, ranked: it.ranked, date: it.date }, it.at); } catch (e) { /* ข้อมูลเก่าเพี้ยน */ } } });
        return view;
    }
    let toldDate = null; // กันคำตอบที่ออกจาก server ก่อนรู้ว่าบอกแล้ว
    function setBase(next) { base = P.normalize(next); if (base.daily.last && base.daily.last.date === toldDate) base.daily.last.told = true; save(KEY.base, base); view = null; changed('data'); }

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
    const counted = {}; // runId → lastResult ที่ server คิดให้ (ดาว/เหรียญจริง)
    function mark(runId, s) { status[runId] = s; changed('result'); }
    /** เก็บผลแล้วเริ่มส่ง · คืนสรุปที่คิดในเครื่อง (ดาวใหม่ เหรียญ ความสำเร็จ) · opts.sendBy = เส้นตายของรอบจัดอันดับ (sendBase = รอบที่เริ่มก่อนมีเส้นตายเดียว) */
    function submit(payload, result, opts) {
        const at = new Date().toISOString(), o = opts || {};
        const entry = { payload, result, ranked: Boolean(o.ranked), date: o.date || null, at, sendBy: !o.ranked ? 0 : o.sendBy || (o.sendBase ? o.sendBase + result.ticks / C.HZ * 1000 : 0) };
        const preview = P.mergeRun(data(), { runId: payload.runId, result, ranked: entry.ranked, date: entry.date }, at).lastResult;
        mem.push(entry);
        // คิวยาวเกิน: ทิ้งรอบที่แพ้ก่อน แล้วค่อยรอบเก่าสุด · รอบจัดอันดับและชนะครั้งแรกของแต่ละด่านไม่ทิ้งเด็ดขาด (ด่านหลังๆ ปลดล็อกจากมัน)
        for (let list = queue(); list.length > QUEUE_MAX; list = queue()) {
            const old = list.slice(0, -1), won = new Set(), camp = x => x.payload.mode === 'campaign';
            const first = new Set(list.filter(x => { const id = x.payload.levelId; if (!camp(x) || !x.result.win || won.has(id) || (base.levels[id] && base.levels[id].wins)) return false; won.add(id); return true; }));
            const out = old.find(x => camp(x) && !x.result.win) || old.find(x => !x.ranked && !first.has(x));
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
        const rec = base.recent.find(r => r.runId === it.payload.runId), last = base.daily.last;
        if (rec && Number.isFinite(rec.score) && (rec.score !== it.result.score || rec.ticks !== it.result.ticks)) return rec.cut ? 'cut' : 'repeat';
        if (it.ranked && rec && !rec.ranked) return last && last.date === it.date && last.late ? 'late' : 'closed';
        return 'ok';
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
                if (r.ok) { drop(it); const last = r.json.data.lastResult; if (last && last.runId === runId) counted[runId] = last; setBase(r.json.data); mark(runId, verdict(it)); if (it.payload.mode !== 'campaign') changed('board'); }
                else if (r.status === 400 || r.status === 404 || r.status === 413) { drop(it); mark(runId, r.json.error || 'บันทึกผลนี้ไม่ได้'); refresh(); }
                else { mark(runId, 'offline'); wait = Math.max(delay, r.retryAfter * 1000); break; }
            }
        } finally { flushing = false; }
        if (wait) { timer = setTimeout(flush, wait); delay = Math.min(delay * 2, 60000); } else delay = 3000;
    }
    window.addEventListener('beforeunload', e => { if (!copied && queue().length) { e.preventDefault(); e.returnValue = ''; } });
    window.addEventListener('online', () => { delay = 3000; flush(); });

    // ---------- ร้าน / เครื่องมือ ----------
    async function shop(path, body) {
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
    /** drop = ผู้เล่นยืนยันแล้วว่าให้ปิดรอบที่ค้าง · ไม่ยืนยันแล้วมีรอบค้าง → { confirm: true } */
    async function startDaily(drop, practice, again) {
        if (!practice && !startPending()) { startId = id('daily'); startCopied = save(KEY.start, startId); }
        const runId = practice ? id('daily') : startId; // ซ้อม = รอบของตัวเอง ไม่ยุ่งกับการเริ่มจัดอันดับที่ค้าง
        let r = null, sent = 0;
        for (let i = 0; i < 3; i++) { // เน็ตสะดุด: ส่งซ้ำด้วย runId เดิม server จึงนับเป็นรอบเดียวกัน
            if (i) await new Promise(ok => setTimeout(ok, 900));
            sent = Date.now();
            try { r = await call('POST', '/daily/start', { runId, drop: Boolean(drop), practice: Boolean(practice) }, 6000); } catch (e) { r = null; }
            if (r && r.status < 500) break;
        }
        if (r && r.status === 409 && r.json.used && !again) { startId = null; save(KEY.start, null); return startDaily(drop, practice, true); } // runId ค้างจากรอบที่เล่นไปแล้ว: ขอใหม่ครั้งเดียว
        if (r && r.status === 409 && r.json.daily && !r.json.used) { setDaily(r.json.daily); return { ok: false, confirm: Boolean(r.json.confirm), newDay: Boolean(r.json.newDay) }; }
        if (!r || !r.ok) { await refresh(); return { ok: false, error: r ? r.json.error || 'เริ่มไม่ได้ ลองใหม่อีกครั้ง' : 'ต่อเน็ตไม่ได้ ลองใหม่อีกครั้ง' }; }
        startId = null; save(KEY.start, null);
        setDaily(Object.assign({}, daily, r.json.daily));
        return { ok: true, runId, ranked: r.json.ranked, seed: r.json.seed || daily.seed, date: daily.date, sendBy: sent - (daily.openAgeMs || 0) + (r.json.windowSec || 0) * 1000 }; // นับจากตอนส่งคำขอ: เวลาที่บอกผู้เล่นไม่มีทางช้ากว่าของ server
    }
    /**
     * จุดเก็บของรอบจัดอันดับ: ส่งเฉพาะการแตะที่ server ยังไม่มี ทุก 15 วิ · force = ตอนเริ่ม พัก ซ่อนแท็บ ปิดหน้า
     * พลาดก็ไม่เป็นไร ครั้งหน้าส่งต่อจากที่ server มี
     */
    let point = { runId: null };
    async function checkpoint(g, meta, force) {
        if (!meta.ranked || g.over) return;
        if (point.runId !== meta.runId) point = { runId: meta.runId, have: 0, tick: -1, at: 0, busy: false, off: false };
        const p = point, now = performance.now();
        if (p.off || g.tick <= p.tick || (!force && (p.busy || now - p.at < POINT_MS))) return;
        const from = p.have, log = g.log.slice(from, from + 1000), all = from + log.length === g.log.length, tick = all ? g.tick : log[log.length - 1][0];
        p.at = now; p.busy = true;
        try {
            const r = await call('POST', '/daily/checkpoint', { runId: meta.runId, tools: g.tools.map(t => t.id), tick, from, log }, 10000, true);
            if (r.ok && !r.json.open) { p.off = true; if (!g.over) changed('closed-elsewhere'); }
            else if (r.ok) { p.have = r.json.have; if (p.have >= from + log.length) p.tick = Math.max(p.tick, tick); }
            else if (r.status === 409) p.off = true;
        } catch (e) { /* เน็ตหลุด: รอบหน้าค่อยส่ง */ } finally { p.busy = false; }
    }
    /** ปิดรอบที่ค้างด้วยคะแนนที่ server เก็บไว้ */
    async function closeDaily() {
        try { const r = await call('POST', '/daily/close', {}, 15000); if (!r.ok) return r.json.error || 'ลองใหม่อีกครั้ง'; setBase(r.json.data); setDaily(r.json.daily); changed('board'); return null; }
        catch (e) { return 'ต่อเน็ตไม่ได้ ลองใหม่อีกครั้ง'; }
    }
    /** ผู้เล่นเห็นผลของรอบที่หลุดแล้ว: จำไว้ที่ server จะได้บอกครั้งเดียวทุกเครื่อง */
    function told() {
        const last = base.daily.last; if (!last || last.told || !(last.cut || last.abandoned)) return;
        last.told = true; toldDate = last.date; view = null; save(KEY.base, base);
        call('POST', '/daily/seen', { date: last.date }, 8000, true).catch(() => { /* ครั้งหน้าบอกซ้ำ ดีกว่าไม่บอก */ });
    }
    async function board(kind) { const r = await call('GET', kind === 'daily' ? '/daily/leaderboard' : '/leaderboard'); if (!r.ok) throw new Error('board'); return r.json.entries || []; }
    async function debug(action, detail) { try { const r = await call('POST', '/debug', { action, detail: detail || '' }); if (r.ok && r.json.data && (action === 'unlock' || action === 'lock')) setBase(r.json.data); return r.ok ? null : (r.json.error || 'ใช้คำสั่งนี้ไม่ได้'); } catch (e) { return 'ต่อเน็ตไม่ได้'; } }

    // ---------- ตั้งค่า + สิ่งที่เคยเห็นแล้ว ----------
    const prefs = Object.assign({ tools: ['officer', 'freeze', 'calm'], eco: false }, load(KEY.prefs, {}));
    const seen = load(KEY.seen, {}) || {};
    function learn(key) { seen[key] = (seen[key] || 0) + 1; save(KEY.seen, seen); }

    // ---------- รอบที่ค้าง ----------
    function saveRun(g, meta) { save(KEY.run, g ? { v: 1, run: C.exportRun(g, meta.runId), tick: g.tick, meta } : null); }
    /** เล่นซ้ำ log จนถึงจุดที่ค้างไว้ → { g, meta } หรือ null */
    function loadRun() {
        const s = load(KEY.run, null);
        if (!s || s.v !== 1 || !s.run || !s.meta || C.checkRun(s.run)) return null;
        try {
            const g = C.createGame(s.run), log = s.run.log;
            let i = 0;
            for (;;) {
                while (i < log.length && log[i][0] === g.tick) { if (!C.act(g, log[i][1], log[i][2])) return null; i++; }
                if (g.over || g.tick >= s.tick || g.offer) break;
                C.step(g);
            }
            return g.over || i < log.length ? null : { g, meta: s.meta };
        } catch (e) { return null; }
    }

    window.TrafficStore = {
        data, refresh, submit, flush, status, counted, id, shop, startDaily, startState, checkpoint, closeDaily, told, dayOver, record: runId => base.recent.find(r => r.runId === runId), board, debug, prefs, seen, learn, saveRun, loadRun,
        savePrefs: () => save(KEY.prefs, prefs), hasSavedRun: () => Boolean(load(KEY.run, null)),
        get daily() { return daily; }, get lastDaily() { return base.daily.last; }, /** เวลานาฬิกาที่ server จะปิดรอบซึ่งเหลืออีก ms */ closeClock: ms => Date.now() + ms - (performance.now() - dailyAt), get copied() { return copied; }, pending: () => queue().length, startPending, rankedPending: () => queue().some(x => x.ranked),
        /** เวลาสุดท้ายที่คะแนนจัดอันดับที่ค้างอยู่ต้องถึง server (ms) · 0 = ไม่มี */
        sendBy: () => { const it = queue().find(x => x.ranked); return it ? it.sendBy || 0 : 0; }, onChange: fn => listeners.push(fn)
    };
})();

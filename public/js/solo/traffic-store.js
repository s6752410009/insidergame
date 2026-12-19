/**
 * สี่แยกวุ่นวาย — ข้อมูลผู้เล่น: สถานะจาก server + ผลที่ยังรอส่ง, ตั้งค่า, รอบที่ค้างอยู่
 *
 * ที่แสดง = ข้อมูล server ล่าสุด + ผลในคิว (รวมในเครื่องไว้ก่อน) · ผลเดิมใช้ runId เดิมเสมอ server จึงนับครั้งเดียว
 * server ตอบ 400 = ปฏิเสธถาวร (ทิ้ง) · 403/429/5xx/เน็ตหลุด = เก็บไว้ส่งใหม่
 */
(function () {
    'use strict';
    const P = window.TrafficProgress, C = window.TrafficCore;
    const API = '/api/solo/traffic';
    const BOOT = window.TRAFFIC_BOOT || {};
    const KEY = { queue: 'traffic:queue:v1', base: 'traffic:data:v1', run: 'traffic:run:v1', prefs: 'traffic:prefs:v1', seen: 'traffic:seen:v1' };
    function load(key, fallback) { try { const raw = localStorage.getItem(key); return raw ? JSON.parse(raw) : fallback; } catch (e) { return fallback; } }
    function save(key, value) { try { if (value === null) localStorage.removeItem(key); else localStorage.setItem(key, JSON.stringify(value)); } catch (e) { /* เต็ม/ปิดไว้ */ } }
    const listeners = [];
    const changed = what => listeners.forEach(fn => fn(what));

    let base = P.normalize(BOOT.data || load(KEY.base, null)), daily = null, view = null;
    function queue() { const q = load(KEY.queue, []); return Array.isArray(q) ? q.filter(x => x && x.payload && x.result) : []; }
    /** ข้อมูลที่ใช้แสดง (รวมผลที่ยังไม่ถึง server) */
    function data() {
        if (view) return view;
        view = base;
        queue().forEach(it => { if (!view.recent.some(r => r.runId === it.payload.runId)) { try { view = P.mergeRun(view, { runId: it.payload.runId, result: it.result, ranked: it.ranked, date: it.date }, it.at); } catch (e) { /* ข้อมูลเก่าเพี้ยน */ } } });
        return view;
    }
    function setBase(next) { base = P.normalize(next); save(KEY.base, base); view = null; changed('data'); }

    function id(prefix) { const b = new Uint32Array(2); if (window.crypto && window.crypto.getRandomValues) window.crypto.getRandomValues(b); else { b[0] = Math.random() * 4294967296; b[1] = Date.now() % 4294967296; } return prefix + '-' + b[0].toString(36) + b[1].toString(36); }

    async function call(method, path, body) {
        const res = await fetch(API + path, { method, credentials: 'same-origin', cache: 'no-store', headers: body ? { 'Content-Type': 'application/json' } : undefined, body: body ? JSON.stringify(body) : undefined });
        let json = null;
        try { json = await res.json(); } catch (e) { json = null; }
        return { ok: res.ok && Boolean(json && json.success), status: res.status, json: json || {}, retryAfter: Number(res.headers.get('retry-after')) || 0 };
    }
    async function refresh() {
        try { const r = await call('GET', '/state'); if (r.ok) { daily = r.json.daily || null; setBase(r.json.data); changed('daily'); } return r.ok; } catch (e) { return false; }
    }

    // ---------- คิวส่งผล ----------
    let flushing = false, timer = null, delay = 3000;
    const status = {}; // runId → 'sending' | 'ok' | 'offline' | ข้อความปฏิเสธ
    function mark(runId, s) { status[runId] = s; changed('result'); }
    /** เก็บผลแล้วเริ่มส่ง · คืนสรุปที่คิดในเครื่อง (ดาวใหม่ เหรียญ ความสำเร็จ) */
    function submit(payload, result, opts) {
        const at = new Date().toISOString();
        const entry = { payload, result, ranked: Boolean(opts && opts.ranked), date: (opts && opts.date) || null, at };
        const preview = P.mergeRun(data(), { runId: payload.runId, result, ranked: entry.ranked, date: entry.date }, at).lastResult;
        save(KEY.queue, queue().concat([entry]).slice(-20));
        view = null; mark(payload.runId, 'sending'); changed('data');
        delay = 3000; flush();
        return preview;
    }
    function drop(runId) { save(KEY.queue, queue().filter(x => x.payload.runId !== runId)); view = null; }
    async function flush() {
        if (flushing) return;
        clearTimeout(timer);
        flushing = true;
        let wait = 0;
        try {
            for (let it = queue()[0]; it; it = queue()[0]) { // ทีละผลตามลำดับ: ด่านถัดไปปลดล็อกจากผลก่อนหน้า
                const runId = it.payload.runId;
                let r;
                try { r = await call('POST', '/result', it.payload); } catch (e) { mark(runId, 'offline'); wait = delay; break; }
                if (r.ok) { drop(runId); setBase(r.json.data); mark(runId, 'ok'); if (it.payload.mode !== 'campaign') changed('board'); }
                else if (r.status === 400 || r.status === 404 || r.status === 413) { drop(runId); mark(runId, r.json.error || 'บันทึกผลนี้ไม่ได้'); refresh(); }
                else { mark(runId, 'offline'); wait = Math.max(delay, r.retryAfter * 1000); break; }
            }
        } finally { flushing = false; }
        if (wait) { timer = setTimeout(flush, wait); delay = Math.min(delay * 2, 60000); } else delay = 3000;
    }
    window.addEventListener('online', () => { delay = 3000; flush(); });

    // ---------- ร้าน / เครื่องมือ ----------
    async function shop(path, body) {
        try { const r = await call('POST', path, body); if (r.json.data) setBase(r.json.data); return r.ok ? { ok: true } : { ok: false, error: r.json.error || 'ลองใหม่อีกครั้ง' }; }
        catch (e) { return { ok: false, error: 'ต่อเน็ตไม่ได้ ลองใหม่อีกครั้ง' }; }
    }

    // ---------- รายวัน ----------
    async function startDaily(runId) {
        try {
            let r = null;
            for (let i = 0; i < 3 && !r; i++) { // เน็ตสะดุด: ส่งซ้ำด้วย runId เดิมทันที server จึงนับเป็นรอบเดียวกัน
                try { r = await call('POST', '/daily/start', { runId }); if (r.status >= 500 && i < 2) r = null; } catch (e) { if (i === 2) throw e; }
                if (!r) await new Promise(ok => setTimeout(ok, 900));
            }
            if (r.ok) { daily = Object.assign({}, daily, r.json.daily); changed('daily'); return { ok: true, ranked: r.json.ranked, seed: r.json.seed || daily.seed, date: daily.date }; } return { ok: false, error: r.json.error || 'เริ่มไม่ได้ ลองใหม่อีกครั้ง' };
        } catch (e) { return { ok: false, error: 'ต่อเน็ตไม่ได้ ลองใหม่อีกครั้ง' }; }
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
        data, refresh, submit, flush, status, id, shop, startDaily, board, debug, prefs, seen, learn, saveRun, loadRun,
        savePrefs: () => save(KEY.prefs, prefs), hasSavedRun: () => Boolean(load(KEY.run, null)),
        get daily() { return daily; }, pending: () => queue().length, rankedPending: () => queue().some(x => x.ranked), onChange: fn => listeners.push(fn)
    };
})();

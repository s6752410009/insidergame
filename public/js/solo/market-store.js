/**
 * ตลาดนัดไม่มีวันหลับ — คุยกับ server: คาดผลในเครื่องทันที ส่งคำสั่งเป็นชุด แล้วใช้สภาพจริงที่ server ตอบกลับ
 * สัญญา API อยู่ใน games/solo/market.js · เวลาทุกอย่างในเกมใช้ gameNow() (นาฬิกา server) ไม่ใช้นาฬิกาเครื่อง
 */
(function () {
    'use strict';
    const C = window.MarketCore, API = '/api/solo/market';
    const GAP = 1500, LAZY = 3500, BEAT = 30000, BACKOFF = [2000, 4000, 8000, 15000], MAX = 40, TIMEOUT = 15000, SAFE = 20000, STALE = 12 * 3600000; // SAFE: server เขียนลงฐานข้อมูลช้าสุด 15 วินาที
    const rid = () => (window.crypto && crypto.randomUUID ? crypto.randomUUID() : 'x' + Math.random().toString(36).slice(2, 12) + Date.now().toString(36));
    let S = null, sid = '', seq = 0, slot = 'main', offset = 0, admin = false, openId = '';
    let queue = [], history = [], inflight = null, timer = 0, fails = 0, lastSent = 0, phase = 'boot', openedOnce = false, generation = 0;
    const subs = { save: [], state: [], refuse: [], news: [] };
    const on = (k, fn) => subs[k].push(fn), emit = (k, ...a) => subs[k].forEach(fn => fn(...a));
    const gameNow = () => performance.now() + offset;
    const setPhase = (p, info) => { if (phase === p && !info) return; phase = p; if (p === 'taken') drop(); emit('state', p, info || {}); };

    async function call(path, body, opt) {
        const ctl = window.AbortController ? new AbortController() : null, t = ctl && setTimeout(() => ctl.abort(), TIMEOUT);
        let r, j = null;
        try {
            r = await fetch(API + path, Object.assign({ method: body ? 'POST' : 'GET', credentials: 'same-origin', headers: body ? { 'Content-Type': 'application/json' } : undefined, body: body ? JSON.stringify(body) : undefined, signal: ctl ? ctl.signal : undefined }, opt || {}));
            try { j = await r.json(); } catch (e) { j = null; }
        } catch (e) { return { net: true, retry: true }; } finally { clearTimeout(t); }
        if (r.ok && j && j.success) return j;
        return Object.assign({ status: r.status, retry: r.status >= 500 || r.status === 429 }, j || {}, { success: false });
    }

    /** ใช้สภาพจริงจาก server แล้วทำคำสั่งที่ยังไม่ถึงซ้ำ */
    function adopt(reply) {
        if (!reply.save) return;
        offset = reply.now - performance.now();
        const read = queue.reduce((n, q) => n + (q.x.a === 'read' ? q.x.n : 0), 0), fresh = reply.save.news.slice(read);
        S = reply.save;
        queue.forEach(q => C.apply(S, q.x, gameNow()));
        if (fresh.length) act({ a: 'read', n: fresh.length });
        emit('save', S);
        if (fresh.length) emit('news', fresh);
    }

    // ---------- ของค้าง: ปิดหน้า/โหลดใหม่ตอนยังส่งไม่ถึง (เช่น deploy ระหว่างเล่น) ----------
    // เก็บ { sid, slot, batches: [{ seq, actions, sent }] } ไว้ในเครื่อง แล้วส่งก่อน /open ครั้งหน้า
    // เลขชุดเดิมกับ sid เดิม = server ไม่ทำซ้ำ · เครื่องอื่นเปิดทับไปแล้ว server ตอบ taken_over = ทิ้ง
    const KEY = 'market:unsent:v1:' + ((window.MARKET_BOOT || {}).playerId || '');
    let parkedAt = 0;
    const drop = () => { try { localStorage.removeItem(KEY); } catch (e) { /* ไม่มีที่เก็บ */ } };
    function unsent() {
        const out = history.map(h => ({ seq: h.seq, actions: h.actions, sent: 1 })); let n = seq;
        if (inflight) out.push({ seq: n = inflight.seq, actions: inflight.actions });
        for (let i = 0; i < queue.length; i += MAX) out.push({ seq: ++n, actions: queue.slice(i, i + MAX).map(q => q.x) });
        return { sid, slot, at: Date.now(), batches: out };
    }
    function park() {
        if (!sid || !['live', 'retry'].includes(phase)) return; // ระหว่างเปิดใหม่ ของค้างเดิมในเครื่องยังต้องอยู่
        prune(); parkedAt = performance.now();
        if (!queue.length && !inflight && !history.length) { drop(); return; }
        try { localStorage.setItem(KEY, JSON.stringify(unsent())); } catch (e) { /* เต็มหรือปิดไว้ */ }
    }
    function parked() {
        try { const p = JSON.parse(localStorage.getItem(KEY)); return p && typeof p.sid === 'string' && Array.isArray(p.batches) && p.batches.length && Math.abs(Date.now() - p.at) < STALE ? p : null; } catch (e) { return null; }
    }
    /** ส่งของค้างตามลำดับ · false = มีการเปิดรอบใหม่แทรก */
    async function resend(p, gen) {
        const list = p.batches; let i = list.findIndex(b => !b.sent), n = 0; if (i < 0) i = list.length - 1; // ส่งถึงหมดแล้ว: ถามแค่ชุดท้ายว่า server ยังจำได้
        while (i < list.length) {
            const b = list[i], r = await call('/sync', { sid: p.sid, seq: b.seq, actions: b.actions, slot: p.slot });
            if (gen !== generation) return false;
            if (r.success) { n = 0; i++; if (r.takenOver) break; continue; }
            if (r.retry) { setPhase('retry', { error: r.error }); await new Promise(ok => setTimeout(ok, BACKOFF[Math.min(n++, BACKOFF.length - 1)])); if (gen !== generation) return false; continue; }
            const back = r.code === 'gap' ? list.findIndex(x => x.seq === r.expected) : -1; // server เริ่มใหม่และลืมชุดก่อนหน้า
            if (back < 0 || back >= i) break;
            i = back;
        }
        drop(); return true;
    }

    async function open(nextSlot) {
        park(); const left = parked(), gen = ++generation;
        clearTimeout(timer); timer = 0; inflight = null; queue = []; history = []; openId = rid(); if (nextSlot) slot = nextSlot;
        setPhase(openedOnce ? 'reopen' : 'boot');
        if (left) { if (!await resend(left, gen)) return false; } else drop();
        for (let n = 0; ; n++) {
            const r = await call('/open', { openId, slot });
            if (gen !== generation) return false;
            if (r.success) {
                sid = r.sid; seq = r.seq; admin = Boolean(r.isAdmin); slot = r.slot; fails = 0; lastSent = performance.now(); openedOnce = true;
                adopt(r); setPhase('live'); arm(queue.length ? GAP : BEAT); return true;
            }
            if (!r.retry) { setPhase(r.code === 'identity' ? 'reload' : r.code === 'save_locked' ? 'locked' : 'stopped', { error: r.error }); return false; }
            setPhase('retry', { error: r.error });
            await new Promise(ok => setTimeout(ok, BACKOFF[Math.min(n, BACKOFF.length - 1)]));
            if (gen !== generation) return false;
        }
    }

    const MERGE = { tap: 100, buy: 1000 };
    function push(x, cb) {
        const last = queue[queue.length - 1];
        if (last && !last.cb && !cb && MERGE[x.a] && last.x.a === x.a && last.x.s === x.s && x.cell === undefined && last.x.cell === undefined && Number.isInteger(x.n) && Number.isInteger(last.x.n) && last.x.n + x.n <= MERGE[x.a]) { last.x = Object.assign({}, last.x, { n: last.x.n + x.n }); return; }
        queue.push({ x, cb });
    }
    /** ทำคำสั่ง: คืนผลที่คาดในเครื่องทันที · cb(ผลจริง) เรียกเมื่อ server ตอบ */
    function act(x, cb) {
        if (!S || phase === 'taken' || phase === 'locked' || phase === 'stopped') return { ok: false, code: 'off', error: 'ตลาดหยุดอยู่' };
        const r = C.apply(S, x, gameNow());
        if (!r.ok) return r;
        push(x, cb);
        if (phase === 'retry' && performance.now() - parkedAt > 1000) park();
        if (phase === 'live') arm(x.a === 'tap' || x.a === 'read' ? LAZY : r.pending || cb ? 0 : GAP);
        return r;
    }
    let due = 0;
    function arm(ms) {
        const at = Math.max(performance.now() + ms, lastSent + (ms === BEAT ? BEAT : ms === 0 ? 350 : GAP));
        if (timer && due <= at) return;
        clearTimeout(timer); due = at;
        timer = setTimeout(() => { timer = 0; flush(); }, Math.max(0, at - performance.now()));
    }
    function batch() {
        if (!inflight) { const take = queue.splice(0, MAX); inflight = { seq: seq + 1, take, actions: take.map(q => q.x) }; }
        return inflight;
    }
    let sending = false;
    /** เก็บชุดที่ส่งแล้วไว้จนแน่ใจว่า server เขียนลงฐานข้อมูลแล้ว */
    function prune() { const old = performance.now() - SAFE; while (history.length > 45 || (history.length && history[0].at < old)) history.shift(); }
    async function flush(opt) {
        if (sending || !sid || !['live', 'retry'].includes(phase)) return;
        if (document.hidden && !queue.length && !inflight) return; // ซ่อนอยู่ = เงียบ ให้ server นับเป็นไม่อยู่
        sending = true;
        const gen = generation, b = batch(); lastSent = performance.now();
        // ระหว่างรอคำตอบ คำสั่งในชุดนี้ยังต้องนับเป็น "ยังไม่ถึง"
        const r = await call('/sync', { sid, seq: b.seq, actions: b.actions, slot }, opt);
        sending = false;
        if (gen !== generation) return;
        if (r.success) {
            inflight = null; fails = 0; seq = Math.max(seq, b.seq);
            history.push({ seq: b.seq, actions: b.actions, at: performance.now() }); prune();
            adopt(r);
            (r.results || []).forEach((x, i) => { const q = b.take[i]; if (!q) return; if (q.cb) q.cb(x); else if (!x.ok && q.x.a !== 'read' && q.x.a !== 'flag') emit('refuse', x, q.x); });
            if (r.takenOver) { setPhase('taken', { error: 'ตลาดนี้กำลังเปิดอยู่ที่อีกเครื่อง ความคืบหน้าอยู่ครบ' }); return; }
            setPhase('live'); arm(queue.length ? GAP : BEAT); return;
        }
        if (r.code === 'gap') return heal(r, b);
        if (r.code === 'conflict') { inflight = null; seq = r.expected - 1; queue = b.take.concat(queue); adopt(r); arm(GAP); return; }
        if (r.code === 'taken_over') { if (r.save) { queue = []; inflight = null; adopt(r); } setPhase('taken', { error: r.error }); return; }
        if (r.code === 'save_locked') { setPhase('locked', { error: r.error }); return; }
        if (r.code === 'identity') { setPhase('reload', { error: r.error }); return; }
        if (r.retry) { // ชุดเดิม เลขเดิม
            fails++; setPhase('retry', { error: r.error }); park();
            clearTimeout(timer); due = performance.now() + BACKOFF[Math.min(fails - 1, 3)]; timer = setTimeout(() => { timer = 0; flush(); }, BACKOFF[Math.min(fails - 1, 3)]); return;
        }
        if (inflight) inflight.take.forEach(q => { if (q.cb) q.cb({ ok: false, code: 'lost' }); });
        open(); // คำสั่งผิดรูป: ทิ้งชุดนี้แล้วเปิดใหม่
    }
    /** server เพิ่งเริ่มใหม่และไม่เคยได้รับบางชุด: ส่งชุดที่เก็บไว้ซ้ำตั้งแต่เลขที่ขอ */
    async function heal(r, b) {
        const need = history.filter(h => h.seq >= r.expected), gen = generation;
        if (!need.length || need[0].seq !== r.expected) { open(); return; }
        sending = true;
        for (const h of need) {
            const q = await call('/sync', { sid, seq: h.seq, actions: h.actions, slot });
            if (gen !== generation) { sending = false; return; }
            if (!q.success) { sending = false; if (q.retry) { setPhase('retry', {}); clearTimeout(timer); timer = setTimeout(() => { timer = 0; flush(); }, 4000); } else open(); return; }
        }
        sending = false; void b; arm(0);
    }
    /** หน้ากำลังจะหาย: ส่งที่ค้างทั้งหมดแบบ keepalive */
    function leave() {
        if (!sid || !['live', 'retry'].includes(phase)) return;
        park();
        if (!sending) { if (queue.length || inflight) flush({ keepalive: true, signal: undefined }); return; }
        if (!queue.length) return;
        const actions = queue.slice(0, MAX).map(q => q.x), next = seq + 2; // ชุดที่ seq+1 กำลังเดินทางอยู่
        try { fetch(API + '/sync', { method: 'POST', keepalive: true, credentials: 'same-origin', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ sid, seq: next, actions, slot }) }).catch(() => {}); } catch (e) { /* เบราว์เซอร์ไม่ยอม */ }
        orphan = true;
    }
    let orphan = false; // ส่งชุดล่วงหน้าไปแล้ว ถ้าหน้ายังอยู่ต้องเปิดใหม่ให้เลขชุดตรงกัน
    document.addEventListener('visibilitychange', () => {
        if (document.hidden) { park(); if (queue.length || inflight) flush({ keepalive: true }); return; }
        if (phase === 'live' && !queue.length && !inflight) drop();
        if (orphan) { orphan = false; open(); } else if (phase === 'live') { clearTimeout(timer); timer = 0; flush(); } else if (phase === 'retry' && !sending) { clearTimeout(timer); timer = 0; if (sid) flush(); }
    });
    window.addEventListener('pagehide', leave);
    window.addEventListener('pageshow', e => { if (e.persisted && sid) { orphan = false; open(); } });
    window.addEventListener('online', () => { if (phase === 'retry' && sid && !sending) { clearTimeout(timer); timer = 0; flush(); } });

    /** /m: ส่งคำสั่งที่ค้างก่อน แล้วใช้เซฟที่ตอบกลับ */
    async function debug(op, extra) {
        for (let i = 0; i < 20 && (sending || queue.length || inflight); i++) { if (!sending) await flush(); await new Promise(ok => setTimeout(ok, 120)); }
        const r = await call('/admin', Object.assign({ op, opId: rid(), slot }, extra || {}));
        if (r.success) adopt(r);
        return r;
    }

    window.MarketStore = {
        on, open, act, debug, flush: () => flush(), gameNow, call,
        tick() { if (S && phase !== 'taken') C.advance(S, gameNow()); return S; },
        get S() { return S; }, get phase() { return phase; }, get isAdmin() { return admin; }, get slot() { return slot; }, get pending() { return queue.length + (inflight ? inflight.take.length : 0); }, get seq() { return seq; }
    };
})();

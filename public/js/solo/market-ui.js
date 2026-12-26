/**
 * ตลาดนัดไม่มีวันหลับ — โครงหน้าจอ: แถบบน แท่นล่าง แผ่นเลื่อนขึ้น ข้อความเด้ง
 * แผงย่อยลงทะเบียนด้วย UI.panel(ชื่อ, { title, body(args), foot, cls }) · ปุ่มทุกปุ่มใช้ data-go เรียก UI.actions
 */
(function () {
    'use strict';
    const C = window.MarketCore, D = window.MarketDefs, E = window.MarketEvents, N = window.MarketNum, A = window.MarketArt, St = window.MarketStore, Snd = window.MarketSound;
    const $ = id => document.getElementById(id), root = $('mk'), scrim = $('mkScrim'), sheetEl = $('mkSheet');
    const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
    const fmt = x => N.format(N.of(x)), icon = (n, s) => A.icon(n, s);
    const reduced = window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches;
    /** วินาที → 0:45 / 12:05 / 3 ชม. 20 น. / 2 วัน */
    function clock(sec) {
        sec = Math.max(0, Math.ceil(sec)); if (!Number.isFinite(sec) || sec > 86400 * 99) return 'อีกนาน';
        if (sec < 3600) return Math.floor(sec / 60) + ':' + String(sec % 60).padStart(2, '0');
        if (sec < 86400) { const h = Math.floor(sec / 3600), m = Math.floor(sec % 3600 / 60); return h + ' ชม.' + (m ? ' ' + m + ' น.' : ''); }
        return Math.floor(sec / 86400) + ' วัน' + (Math.floor(sec % 86400 / 3600) ? ' ' + Math.floor(sec % 86400 / 3600) + ' ชม.' : '');
    }
    /** ความยาวแบบอ่านเป็นคำ: 45 วิ / 18 นาที / 3 ชม. */
    const dur = sec => (sec < 60 ? Math.round(sec) + ' วิ' : sec < 3600 ? Math.round(sec / 60) + ' นาที' : clock(sec));
    const until = at => clock((at - St.gameNow()) / 1000);

    // ---------- แก้ DOM เฉพาะจุดที่เปลี่ยน (ปุ่มที่กำลังกดค้างไม่หาย ไม่เลื่อนกลับบน) ----------
    const tpl = document.createElement('template');
    function same(a, b) {
        if (a.nodeType !== b.nodeType || a.nodeName !== b.nodeName) return false;
        return a.nodeType !== 1 || (a.getAttribute('data-key') === b.getAttribute('data-key'));
    }
    function sync(a, b) {
        if (a.nodeType === 3) { if (a.data !== b.data) a.data = b.data; return; }
        if (a.nodeType !== 1) return;
        const at = b.attributes; for (let i = 0; i < at.length; i++) if (a.getAttribute(at[i].name) !== at[i].value) a.setAttribute(at[i].name, at[i].value);
        for (let i = a.attributes.length - 1; i >= 0; i--) if (!b.hasAttribute(a.attributes[i].name)) a.removeAttribute(a.attributes[i].name);
        kids(a, b);
    }
    function kids(a, b) {
        let x = a.firstChild, y = b.firstChild;
        while (y) { const ny = y.nextSibling; if (!x) a.appendChild(y); else if (same(x, y)) { sync(x, y); x = x.nextSibling; } else { const nx = x.nextSibling; a.replaceChild(y, x); x = nx; } y = ny; }
        while (x) { const nx = x.nextSibling; a.removeChild(x); x = nx; }
    }
    const htmls = new WeakMap();
    function put(el, html) { if (htmls.get(el) === html) return; const fresh = !htmls.has(el); htmls.set(el, html); if (fresh) { el.innerHTML = html; return; } tpl.innerHTML = html; kids(el, tpl.content); }

    // ---------- แผ่นเลื่อนขึ้น ----------
    const panels = {}, actions = {};
    let now = null, backTo = null, trail = [];
    function open(name, args, keepTrail) {
        const p = panels[name]; if (!p) return;
        if (now && keepTrail) trail.push(now); else if (!keepTrail) trail = [];
        if (!now) backTo = document.activeElement;
        const change = !now || now.name !== name; now = { name, args: args || {} };
        if (p.enter) p.enter(now.args);
        sheetEl.className = 'mk-sheet mk-sheet--' + (p.kind || 'bottom') + (change && !reduced ? ' mk-in' : ''); scrim.className = 'mk-scrim mk-scrim--' + (p.kind || 'bottom');
        htmls.delete(sheetEl); refresh(); scrim.hidden = false; const b = sheetEl.querySelector('.mk-body'); if (b) b.scrollTop = 0;
        sheetEl.focus({ preventScroll: true }); holdToast(); nav();
    }
    function refresh() {
        if (!now || !St.S) return;
        const p = panels[now.name], a = now.args, title = typeof p.title === 'function' ? p.title(a) : p.title, body = p.body(a), foot = p.foot ? p.foot(a) : '';
        put(sheetEl, `${title === null ? '' : `<div class="mk-head">${trail.length ? `<button type="button" class="mk-ib" data-go="back" aria-label="ย้อนกลับ">${svg.back}</button>` : ''}<h2 id="mkSheetTitle">${title}</h2>${p.tools ? p.tools(a) : ''}${p.locked ? '' : `<button type="button" class="mk-ib" data-go="close" aria-label="ปิด">${svg.close}</button>`}</div>`}<div class="mk-body">${body}</div>${foot ? `<div class="mk-foot">${foot}</div>` : ''}`);
    }
    function close() {
        if (!now) return; const p = panels[now.name], a = now.args; now = null; trail = []; scrim.hidden = true; sheetEl.innerHTML = ''; htmls.delete(sheetEl);
        if (p.leave) p.leave(a); if (backTo && backTo.isConnected && backTo.focus) backTo.focus({ preventScroll: true }); nav();
    }
    actions.close = close; actions.back = () => { const t = trail.pop(); if (!t) { close(); return; } const rest = trail; now = null; open(t.name, t.args); trail = rest; refresh(); };
    actions.open = (d) => { const a = Object.assign({}, d); delete a.go; delete a.p; delete a.deep; open(d.p, a, d.deep === '1' && Boolean(now)); };
    scrim.addEventListener('click', e => { if (e.target === scrim && now && !panels[now.name].locked) close(); });
    document.addEventListener('keydown', e => {
        if (e.key === 'Escape') { if (now && !panels[now.name].locked) close(); else if (hooks.escape) hooks.escape(); return; }
        if (e.key === 'Tab' && now) { const f = [...sheetEl.querySelectorAll('button:not([disabled]),a[href],input,select')]; if (!f.length) return; const i = f.indexOf(document.activeElement); if (e.shiftKey ? i <= 0 : i === f.length - 1) { e.preventDefault(); f[e.shiftKey ? f.length - 1 : 0].focus(); } }
    });

    // ---------- แตะ / กดค้าง ----------
    let held = 0, heldCount = 0, holdEl = null;
    const run = el => { const fn = actions[el.dataset.go]; if (fn) return fn(Object.assign({}, el.dataset), el); };
    const release = () => { clearTimeout(held); held = 0; holdEl = null; if (heldCount) setTimeout(() => { if (!holdEl) heldCount = 0; }, 60); };
    root.addEventListener('pointerdown', e => {
        Snd.unlock(); const el = e.target.closest('[data-hold]'); if (!el || el.disabled || e.button > 0) return;
        release(); heldCount = 0; holdEl = el; const key = el.dataset.go + el.dataset.s, every = Number(el.dataset.hold) || 130;
        const again = () => { if (!holdEl || !holdEl.isConnected || holdEl.dataset.go + holdEl.dataset.s !== key) { release(); return; } heldCount++; if (run(holdEl) === false) { release(); return; } held = setTimeout(again, every); };
        held = setTimeout(again, 380);
    });
    ['pointerup', 'pointercancel', 'blur'].forEach(n => window.addEventListener(n, release));
    root.addEventListener('contextmenu', e => { if (e.target.closest('[data-hold],canvas')) e.preventDefault(); });
    root.addEventListener('click', e => {
        const el = e.target.closest('[data-go]'); if (!el || el.disabled) return; if (el.closest('.mk-toast')) showing = null; // แตะแล้ว = อ่านแล้ว
        if (heldCount) { heldCount = 0; return; } // กดค้างซื้อไปแล้ว ไม่นับซ้ำ
        run(el);
    });

    // ---------- ข้อความ ----------
    const snackEl = $('mkSnack'), toastEl = $('mkToast'); let snackT = 0, toastT = 0; const toasts = [];
    function snack(text, kind) { snackEl.textContent = text; snackEl.className = 'mk-snack on' + (kind ? ' mk-snack--' + kind : ''); clearTimeout(snackT); snackT = setTimeout(() => { snackEl.className = 'mk-snack'; }, 2200); }
    /** { pic, title, text, go, sound, big } เรียงคิวทีละใบ แตะแล้วพาไปที่เกี่ยวข้อง */
    function toast(t) { if (toasts.length > 7) toasts.splice(1, 1); toasts.push(t); if (!toastT) nextToast(); }
    let showing = null;
    /** มีแผ่นขึ้นมาทับ: เก็บใบที่ค้างไว้แสดงใหม่ตอนปิดแผ่น */
    function holdToast() { if (toastEl.hidden || !showing) return; toasts.unshift(showing); showing = null; toastEl.hidden = true; clearTimeout(toastT); toastT = setTimeout(nextToast, 500); }
    function nextToast() {
        if (now || (hooks.busy && hooks.busy())) { toastEl.hidden = true; toastT = setTimeout(nextToast, 500); return; } // แผ่นเปิดหรือกำลังจัดผัง: รอก่อน ไม่บัง
        const t = showing = toasts.shift(); if (!t) { toastT = 0; toastEl.hidden = true; return; }
        toastEl.innerHTML = `<button type="button" class="mk-toastbox${reduced ? '' : ' mk-drop'}" ${t.go || 'data-go="dismiss"'}>${t.pic || ''}<span><b>${esc(t.title)}</b>${t.text ? `<small>${esc(t.text)}</small>` : ''}</span></button>`; toastEl.hidden = false;
        if (t.sound) Snd.play(t.sound); if (t.big) Snd.haptic([18, 50, 24]); toastT = setTimeout(nextToast, toasts.length > 3 ? 1500 : t.big ? 3200 : 2300);
    }
    actions.dismiss = () => { showing = null; clearTimeout(toastT); nextToast(); };

    const path = d => `<svg viewBox="0 0 24 24" width="24" height="24" fill="currentColor" aria-hidden="true"><path d="${d}"/></svg>`;
    const svg = {
        close: path('m6.400 5 5.600 5.600L17.600 5 19 6.400 13.400 12l5.600 5.600-1.400 1.400-5.600-5.600L6.400 19 5 17.600l5.600-5.600L5 6.400z'), back: path('M20 11H7.800l5.600-5.600L12 4l-8 8 8 8 1.400-1.400L7.800 13H20z'), menu: path('M3 6h18v2.200H3zm0 5h18v2.200H3zm0 5h18v2.200H3z'),
        sound: path('M4 9v6h4l5 5V4L8 9zm11.500 3a4 4 0 0 0-2-3.500v7a4 4 0 0 0 2-3.500zM13.500 3.200v2.100a7 7 0 0 1 0 13.400v2.100a9 9 0 0 0 0-17.600z'), mute: path('M4 9v6h4l5 5V4L8 9zm16.300.1L18.900 7.700 16.600 10l-2.300-2.300-1.400 1.400 2.300 2.300'), check: path('m9.500 16.200-4-4L4 13.700l5.500 5.500L20.500 8.200 19 6.700z')
    };

    // ---------- แถบบน ----------
    let shown = null, rates = null, lastRate = 0, evSeen = -1;
    const FEATURE = { staff: ['ลูกทีม', 'จ้างคนยืนแผง แต่ละคนเก่งไม่เหมือนกัน', 'staff', 'staff'], events: ['เหตุการณ์', 'ตัดสินใจเรื่องไม่คาดฝัน ได้รางวัลทุกแบบ', 'event', 'place'], golden: ['นาทีทอง', 'เรียกแขกจนไฟเต็ม แล้วรายได้พุ่งสามเท่า', 'golden', 'level'], skills: ['ความสามารถ', 'ได้แต้มทุกเลเวลตลาด เลือกสายของคุณเอง', 'skill', 'skills'], orders: ['ออร์เดอร์', 'งานประจำวันสามใบ ได้ตั๋วกับเงินก้อน', 'order', 'orders'], race: ['ตลาดจิ๋ว', 'แข่งจัดตลาดประจำสัปดาห์ ทุกคนเริ่มเท่ากัน', 'race', 'race'], twist: ['ธีมสัปดาห์', 'ทุกวันจันทร์ตลาดเปลี่ยนกติกาเล็กน้อย', 'festival', 'place'], project: ['โปรเจกต์ย่าน', 'ช่วยกันสร้างของให้ย่าน ได้โบนัสถาวร', 'gift', 'orders'] };
    function hud() {
        const S = St.S, t = St.gameNow(), real = S.cash;
        if (!shown || N.cmp(real, shown) < 0 || !real[0]) shown = real; else { const gap = N.sub(real, shown), k = reduced ? 1 : .45; shown = N.ratio(gap, real) < .0005 ? real : N.add(shown, N.mul(gap, k)); }
        put($('mkCash'), fmt(shown)); teachUnit(N.millions(real));
    }
    let unitSeen = 1; try { unitSeen = Number(localStorage.getItem('market:unit:v1')) || 1; } catch (e) { /* จำไม่ได้ */ }
    /** เจอหน่วยใหญ่ขึ้นครั้งแรก: บอกชื่อเต็มหนึ่งครั้ง */
    function teachUnit(n) { if (n <= unitSeen) return; unitSeen = n; try { localStorage.setItem('market:unit:v1', n); } catch (e) { /* จำไม่ได้ */ } toast({ pic: icon('coins', 48), title: `หน่วยใหม่: ${N.unit(n)}`, text: unitText(n), sound: 'good', big: 1, go: 'data-go="open" data-p="income"' }); }
    const unitText = n => (n <= 4 ? `อ่านว่า ${N.unitWords(n)}` : `ล้าน ${n} ครั้ง หรือ${N.unitWords(n)}`);
    function chips() {
        const S = St.S, t = St.gameNow(), need = D.fameNeed(S.fame.lv), pct = S.fame.lv >= D.MAX_FAME ? 1 : S.fame.xp / need, on = C.buffsNow(S, t), list = S.buffs.filter(b => b.until > t), good = list.filter(b => b.m >= 1).length;
        const soon = list.length ? Math.min(...list.map(b => b.until)) : 0, mul = (on.all || 1) * (on.glow || 1) * (on.gold || 1);
        put($('mkChips'), `<button type="button" class="mk-chip mk-lv" data-go="open" data-p="level" aria-label="เลเวลตลาด ${S.fame.lv}"><span class="mk-ring" style="--p:${Math.round(pct * 100)}">${icon('fame', 22)}</span><b>${S.fame.lv}</b></button>
            <button type="button" class="mk-chip" data-go="open" data-p="tickets" aria-label="ตั๋วตลาด ${S.tix} ใบ">${icon('ticket', 24)}<b>${S.tix}</b></button>
            ${list.length ? `<button type="button" class="mk-chip mk-buff${good ? '' : ' mk-buff--bad'}" data-go="open" data-p="buffs" aria-label="โบนัสที่กำลังทำงาน">${icon('hype', 20)}<b>${mul > 1.01 ? '×' + (Math.round(mul * 10) / 10) : list.length}</b><small>${until(soon)}</small></button>` : ''}
            <span class="mk-gap"></span>
            ${S.ev ? `<button type="button" class="mk-chip mk-chip--ib mk-event" id="mkEvent" data-key="ev" data-go="open" data-p="event" aria-label="เหตุการณ์: ${E.EVENTS[S.ev.id].title}">${icon('event', 32)}</button>` : ''}
            <button type="button" class="mk-chip mk-chip--ib" data-go="open" data-p="menu" aria-label="เมนู">${svg.menu}</button>`);
    }
    let phaseWas = '';
    /** ช่วงของคืนแค่เปลี่ยนว่าใครมาเดิน ตลาดไม่เคยปิด: ผู้เล่นใหม่จึงยังไม่เห็นเวลานับถอยหลัง และช่วงใกล้หมดบอกสิ่งที่กำลังมา */
    function phaseLine(S, t, sc, ph, st) {
        const start = Math.floor(t / 1800000) * 1800000, first = S.born >= start && !S.moves;
        if (S.loc !== 'fair' && !(S.loc === 'air' && sc.state === 'calm')) return `${st.name} ${until(stateEnd(S, t, sc))}`;
        if (first) return 'เปิดทั้งคืน'; if (sc.next - t < 120000) return `${C.phaseAt(sc.next).name}ใน ${until(sc.next)}`;
        return `${ph.name} ${until(sc.next)}`;
    }
    /** สภาพทำเลนี้อยู่ถึงเมื่อไร (ถามเครื่องคำนวณตรงๆ ทีละนาที) */
    const ends = { key: '', at: 0 };
    function stateEnd(S, t, sc) {
        const key = S.loc + sc.state; if (ends.key === key && ends.at > t) return ends.at;
        const M = 60000; let at = (Math.floor(t / M) + 1) * M; for (let i = 0; i < 1440 && C.scene(S, at).state === sc.state; i++) at += M; ends.key = key; ends.at = at; return at;
    }
    function place() {
        const S = St.S, t = St.gameNow(), sc = C.scene(S, t), ph = C.phaseAt(t), st = D.LOCS[S.loc].states[sc.state];
        put($('mkLoc'), D.LOCS[S.loc].name); put($('mkPhase'), phaseLine(S, t, sc, ph, st));
        if (phaseWas && phaseWas !== ph.id && !now) toast({ pic: icon('people', 40), title: ph.name + 'แล้ว', text: ph.text, go: 'data-go="open" data-p="place"' }); phaseWas = ph.id;
        const r = rates ? rates.total : 0; if (Math.abs(r - lastRate) > 0) { lastRate = r; put($('mkRate'), r ? `+${fmt(r)} ต่อวินาที` : 'เปิดแผงแรกได้เลย'); } else if (!r) put($('mkRate'), 'เปิดแผงแรกได้เลย');
        if (S.ev) { if (evSeen !== S.ev.n) { evSeen = S.ev.n; if (!now) { Snd.play('bell'); Snd.haptic(20); } } }
    }

    // ---------- เหรียญบินเข้ากระเป๋า ----------
    const cashEl = root.querySelector('.mk-cash'), gainEl = $('mkGain'); let flying = 0;
    /** เหรียญจากจุดบนจอบินเข้าถุงเงิน แล้วถุงเด้ง (ภาพล้วนๆ เงินจริงเข้าไปแล้ว) */
    function fly(x, y, n) {
        if (reduced || document.hidden || now || !cashEl.animate) return;
        const to = $('mkCashPic').getBoundingClientRect(), tx = to.left + to.width / 2 - 13, ty = to.top + to.height / 2 - 13;
        for (let i = 0; i < n && flying < 14; i++) {
            const el = document.createElement('span'), a = [x - 13, y - 13], b = [a[0] + (Math.random() - .5) * 90, a[1] - 20 - Math.random() * 50], at = p => `translate(${p[0].toFixed(1)}px, ${p[1].toFixed(1)}px)`;
            el.className = 'mk-fly'; el.innerHTML = icon('coin', 26); root.appendChild(el); flying++;
            const run = el.animate([{ transform: at(a) + ' scale(.5)' }, { transform: at(b) + ' scale(1.1)', offset: .32, easing: 'cubic-bezier(.5, 0, .8, .5)' }, { transform: at([tx, ty]) + ' scale(.7)' }], { duration: 620 + i * 70, easing: 'ease-out' });
            const done = () => { el.remove(); flying--; }; run.oncancel = done;
            run.onfinish = () => { done(); cashEl.classList.remove('is-up'); void cashEl.offsetWidth; cashEl.classList.add('is-up'); };
        }
    }
    /** อัปเกรดแล้วรายได้ขึ้นเท่าไร: เด้งข้างยอดเงิน */
    function gain(before) {
        const up = (rates ? rates.total : 0) - before; if (up < .5 || !gainEl.animate) return;
        gainEl.textContent = `+${fmt(up)}/วิ`; gainEl.getAnimations().forEach(a => a.cancel());
        gainEl.animate(reduced ? [{ opacity: 1 }, { opacity: 1, offset: .8 }, { opacity: 0 }] : [{ opacity: 0, transform: 'translateY(12px) scale(.8)' }, { opacity: 1, transform: 'none', offset: .18 }, { opacity: 1, transform: 'none', offset: .75 }, { opacity: 0, transform: 'translateY(-10px)' }], { duration: 1100 });
    }

    // ---------- ซื้อ ----------
    const QTY = [['1', '×1'], ['10', '×10'], ['next', 'ถึงโฉมใหม่'], ['max', 'สูงสุด']], QKEY = 'market:qty:v1';
    let qty = null; try { qty = localStorage.getItem(QKEY); } catch (e) { /* จำไม่ได้ */ }
    const qtyNow = () => (QTY.some(q => q[0] === qty) ? qty : St.S && (St.S.fame.lv >= 6 || St.S.moves) ? '10' : '1');
    function setQty(v) { qty = v; try { localStorage.setItem(QKEY, v); } catch (e) { /* จำไม่ได้ */ } }
    /** จะซื้อกี่เลเวล ราคาเท่าไร พอไหม ต้องรออีกกี่วินาที */
    function quote(id, mode) {
        const S = St.S, me = S.stalls[id], lv = me ? me.lv : 0, m = mode || (me ? qtyNow() : '1');
        const want = !me || m === '1' ? 1 : m === '10' ? 10 : m === 'next' ? Math.max(1, C.nextMilestone(lv) - lv) : D.MAX_LEVEL;
        const can = C.maxBuy(S, id, want), n = can || 1, cost = C.costOf(S, id, lv, n), r = rates ? rates.total : 0;
        return { n, cost, ok: can > 0, want, wait: can ? 0 : r > 0 ? N.toNumber(N.sub(cost, S.cash)) / r : Infinity, part: can ? 1 : N.ratio(S.cash, cost), max: lv >= D.MAX_LEVEL };
    }
    function buy(id, mode, cell) {
        const q = quote(id, mode), fresh = !St.S.stalls[id], before = fresh ? 0 : St.S.stalls[id].lv;
        if (q.max) { snack('แผงนี้เต็มเลเวลแล้ว'); return false; }
        const x = { a: 'buy', s: id, n: q.n }; if (fresh && cell >= 0) x.cell = cell;
        const r = St.act(x);
        if (!r.ok) { Snd.play('no'); snack(r.code === 'cash' ? (q.wait < 1e6 ? `เงินยังไม่พอ อีก ${clock(q.wait)}` : 'เงินยังไม่พอ ลองเรียกลูกค้า') : r.code === 'full' ? 'ช่องเต็มแล้ว ขยายตลาดหรือเก็บแผงก่อน' : r.error); return false; }
        Snd.play(fresh ? 'open' : 'buy'); Snd.haptic(fresh ? [14, 40, 20] : 8);
        if (hooks.bought) hooks.bought(id, before, r.lv, fresh);
        return true;
    }
    actions.buy = d => { const was = rates ? rates.total : 0, ok = buy(d.s, d.q || undefined, d.cell === undefined ? undefined : Number(d.cell)); pulse(); if (ok) gain(was); return ok; };
    actions.qty = d => { setQty(d.q); Snd.play('ui'); pulse(); };
    actions.qtyNext = () => { const i = QTY.findIndex(q => q[0] === qtyNow()); setQty(QTY[(i + 1) % QTY.length][0]); Snd.play('ui'); pulse(); };
    const qtyBar = () => `<div class="mk-seg" role="group" aria-label="จำนวนที่อัปเกรด">${QTY.map(q => `<button type="button" data-go="qty" data-q="${q[0]}" aria-pressed="${qtyNow() === q[0]}">${q[1]}</button>`).join('')}</div>`;
    /** ปุ่มซื้อ: แดง = พร้อม · เทามีแถบ = กำลังเก็บเงิน พร้อมเวลาที่ต้องรอ */
    function buyBtn(id, opt) {
        const o = opt || {}, q = quote(id, o.mode), fresh = !St.S.stalls[id], label = q.max ? 'เต็มแล้ว' : fresh ? 'เปิดแผง' : 'อัปเกรด' + (q.n > 1 ? ' ×' + q.n : '');
        return `<button type="button" class="mk-buy${q.ok ? '' : ' mk-buy--wait'}${o.cls ? ' ' + o.cls : ''}" data-go="buy" data-s="${id}" data-hold="130"${o.mode ? ` data-q="${o.mode}"` : ''}${o.cell >= 0 && fresh ? ` data-cell="${o.cell}"` : ''} style="--p:${Math.round(q.part * 100)}%"><b>${label}</b><span>${icon('coin', 18)}${fmt(q.cost)}</span>${q.ok ? '' : `<small>${q.wait < 86400 ? 'อีก ' + clock(q.wait) : 'เก็บเงินอยู่'}</small>`}</button>`;
    }
    /** เหลืออีกกี่เลเวลจะเกิดอะไร */
    function milestone(id) {
        const lv = St.S.stalls[id] ? St.S.stalls[id].lv : 0, next = C.nextMilestone(lv), prev = [...D.MILESTONES].reverse().find(x => x <= lv) || (lv >= 350 ? Math.floor(lv / 50) * 50 : 0);
        return { lv, next, left: next - lv, part: (lv - prev) / (next - prev), look: D.TIERS.indexOf(next) > 0 };
    }

    // ---------- แท่นล่าง ----------
    let picked = null, pickedCell = -1;
    const nextStall = () => D.STALL_IDS.find(id => !St.S.stalls[id]);
    function pick(id, cell) { picked = id; pickedCell = cell === undefined ? -1 : cell; if (hooks.pick) hooks.pick(id, pickedCell); dock(); }
    function current() { const S = St.S; if (picked && (S.stalls[picked] || C.stallOpen(S, picked))) return picked; const own = C.placedIds(S); return own.length ? own.reduce((a, b) => (S.stalls[b].lv > S.stalls[a].lv ? b : a)) : 'meatball'; }
    function card() {
        const id = current(), S = St.S, st = D.STALLS[id], me = S.stalls[id], m = milestone(id), r = rates && rates.stalls[id];
        const spec = me && me.lv >= D.SPEC_LEVEL && !me.spec, full = !me && C.freeCell(S) < 0;
        return `<button type="button" class="mk-pick" data-go="open" data-p="stall" data-s="${id}" data-key="p${id}" aria-label="ดู${st.name}">${A.stallPic(id, 58)}${me ? `<em>ระดับ ${me.lv}</em>` : ''}</button>
            <button type="button" class="mk-info" data-go="open" data-p="stall" data-s="${id}"><b>${st.name}</b>${me ? `<span class="mk-inc">${r ? '+' + fmt(r.inc) + '/วิ' : 'อยู่ในคลัง'}</span><u class="mk-bar"><i style="width:${Math.round(m.part * 100)}%"></i></u><small>${spec ? 'เลือกทางพิเศษ' : `อีก ${m.left} ${m.look ? 'โฉมใหม่' : 'รายได้'} ×2`}</small>` : `<span>${D.CATS[st.cat]}</span><small>${full ? 'ช่องเต็ม ขยายตลาดก่อน' : pickedCell >= 0 ? 'เปิดที่ช่องที่เลือก' : 'แผงใหม่ คนมาเพิ่ม'}</small>`}</button>
            ${me ? `<button type="button" class="mk-qty" data-go="qtyNext" aria-label="เปลี่ยนจำนวนที่อัปเกรด">${{ 1: '×1', 10: '×10', next: 'โฉม<br>ใหม่', max: 'สูง<br>สุด' }[qtyNow()]}</button>` : ''}${full ? '<button type="button" class="mk-buy" data-go="arrange"><b>ขยาย</b><span>ดูผัง</span></button>' : buyBtn(id, { cell: pickedCell })}`;
    }
    /** ก้าวต่อไปที่คุ้มที่สุด → { pic, title, sub, part, go } */
    function goal() {
        const S = St.S, x = C.nextStep(S), t = St.gameNow();
        const go = (p, more) => `data-go="open" data-p="${p}"${more || ''}`;
        if (!x) return { pic: icon('fame', 34), title: 'ตลาดเดินเต็มกำลัง', sub: 'แวะมาดูเรื่อยๆ นะ', go: go('income') };
        switch (x.a) {
            case 'collect': return { pic: icon('till', 34), title: 'เปิดกล่องเงิน', sub: fmt(S.till) + ' บาท', go: go('return'), hot: 1 };
            case 'event': return { pic: icon('event', 34), title: E.EVENTS[S.ev.id].title, sub: 'เลือกได้เลย มีรางวัล', go: go('event'), hot: 1 };
            case 'order': return { pic: icon('order', 34), title: 'รับรางวัลออร์เดอร์', sub: 'งานเสร็จแล้ว', go: go('orders'), hot: 1 };
            case 'spec': return { pic: A.stallPic(x.s, 34), title: x.change ? 'เปลี่ยนทางให้ถูกใจย่าน' : 'เลือกทางพิเศษ', sub: D.STALLS[x.s].name, go: go('stall', ` data-s="${x.s}" data-at="spec"`), hot: 1 };
            case 'move': return { pic: icon('move', 34), title: 'ย้ายทำเลได้แล้ว', sub: 'รายได้คูณถาวร', go: go('move'), hot: 1 };
            case 'expand': return { pic: icon('expand', 34), title: 'ขยายตลาด', sub: fmt(C.gridCost(S)) + ' พร้อมแล้ว', go: 'data-go="arrange"', hot: 1 };
            case 'staff': return { pic: A.staffFace(x.st, 36), title: `ให้${D.STAFF[x.st].name}ยืนแผง`, sub: D.STALLS[x.s].name, go: go('assign', ` data-st="${x.st}"`), hot: 1 };
            case 'skill': return { pic: icon('skill', 34), title: `มีแต้ม ${C.skillPoints(S) - C.spent(S)} แต้ม`, sub: 'เลือกความสามารถใหม่', go: go('skills'), hot: 1 };
            case 'golden': return { pic: icon('golden', 34), title: 'นาทีทองพร้อม', sub: `รายได้ ×${3 + C.bag(S).gold} ทันที`, go: 'data-go="gold"', hot: 1 };
            default: {
                const me = S.stalls[x.s], m = milestone(x.s), q = quote(x.s, '1');
                return { pic: A.stallPic(x.s, 34), title: me ? `${D.STALLS[x.s].name} คุ้มสุดตอนนี้` : `เปิด${D.STALLS[x.s].name}`, sub: q.ok ? (me ? `ระดับ ${me.lv} ถึง ${m.next} รายได้ ×2` : fmt(q.cost) + ' พร้อมแล้ว') : q.wait < 86400 ? `อีก ${clock(q.wait)} พร้อม` : 'กำลังเก็บเงิน', part: q.ok ? (me ? m.part : 1) : q.part, go: `data-go="goalbuy" data-s="${x.s}" data-hold="150"`, hot: !me && q.ok };
            }
        }
        void t;
    }
    actions.goalbuy = d => { if (picked !== d.s) pick(d.s); const was = rates ? rates.total : 0, ok = buy(d.s, '1'); pulse(); if (ok) gain(was); return ok; };
    /** แตะลูกศรบนแผง = อัปเกรดไปถึงโฉมใหม่เลย */
    function jump(id) { const was = rates ? rates.total : 0; pick(id); if (buy(id, 'next')) { pulse(); gain(was); } }
    function voice() {
        const S = St.S, t = St.gameNow(), e = C.energyInfo(S, t), c = C.comboNow(S, t), n = Math.floor(e.now), has = C.placedIds(S).length > 0, gold = S.buffs.find(b => b.k === 'gold' && b.until > t), hype = C.has(S, 'golden');
        const g = goal();
        return `<button type="button" class="mk-goal${g.hot ? ' mk-goal--hot' : ''}" ${g.go}>${g.pic}<span><b>${g.title}</b><small>${g.sub}</small>${g.part === undefined ? '' : `<u class="mk-bar"><i style="width:${Math.round(g.part * 100)}%"></i></u>`}</span></button>
            ${hype ? `<button type="button" class="mk-round mk-gold${gold ? ' is-on' : S.hype >= C.HYPE_FULL ? ' is-ready' : ''}" data-go="gold" style="--p:${gold ? 100 : Math.round(S.hype / C.HYPE_FULL * 100)}" aria-label="นาทีทอง">${icon('golden', 34)}<small>${gold ? until(gold.until) : S.hype >= C.HYPE_FULL ? 'พร้อม!' : S.hype + '/' + C.HYPE_FULL}</small></button>` : ''}
            <button type="button" class="mk-round mk-voice${n < 1 || !has ? ' is-off' : ''}" data-go="tap" data-hold="150" style="--p:${Math.round(e.now / e.max * 100)}" aria-label="เรียกลูกค้า แรงเหลือ ${n} จาก ${e.max}">${icon('voice', 42)}<small>${n < 1 ? 'อีก ' + Math.ceil((1 - e.now) * e.sec) + ' วิ' : n + '/' + e.max}</small>${c.n > 1 ? `<em>×${c.mul.toFixed(2).replace(/0$/, '')}</em>` : ''}</button>`;
    }
    let tapNews = 0;
    function shoutOut() {
        const S = St.S; if (!C.placedIds(S).length) { snack('เปิดแผงแรกก่อน แล้วค่อยเรียกลูกค้า'); return false; }
        const r = St.act({ a: 'tap', n: 1 });
        if (!r.ok) { Snd.play('no'); if (performance.now() - tapNews > 3000) { tapNews = performance.now(); snack('พักเสียงก่อน แรงกลับมาเองเรื่อยๆ'); } return false; }
        Snd.play('shout', C.comboNow(S, St.gameNow()).n); Snd.play('coin'); Snd.haptic(6); if (hooks.shout) hooks.shout(r.cash); return true;
    }
    actions.tap = () => { const ok = shoutOut(); pulse(); return ok; };
    actions.gold = () => {
        const S = St.S, r = St.act({ a: 'golden' });
        if (!r.ok) { snack(r.code === 'hype' ? `เรียกลูกค้าอีก ${C.HYPE_FULL - S.hype} ครั้ง ไฟก็เต็ม` : 'นาทีทองเปิดที่เลเวลตลาด 4'); Snd.play('no'); return; }
        Snd.play('gold'); Snd.haptic([30, 40, 30, 40, 60]); if (hooks.gold) hooks.gold(); pulse();
    };
    const badge = n => (n ? `<sup>${n > 9 ? '9+' : n}</sup>` : '');
    const TABS = [['storage', 'แผง', 'stalls'], ['staff', 'ลูกทีม', 'staff'], ['layout', 'จัดผัง', 'arrange'], ['order', 'ออร์เดอร์', 'orders'], ['skill', 'ความสามารถ', 'skills']];
    function nav() {
        const S = St.S; if (!S || !A.m) return; const free = Object.keys(S.staff).filter(id => !S.staff[id].at).length, open = C.placedIds(S).filter(id => !Object.keys(S.staff).some(p => S.staff[p].at === id)).length;
        const cnt = { staff: Math.min(free, open), orders: S.orders.filter(o => o.done && !o.got).length, skills: C.has(S, 'skills') ? C.skillPoints(S) - C.spent(S) : 0, stalls: C.placedIds(S).filter(id => S.stalls[id].lv >= D.SPEC_LEVEL && !S.stalls[id].spec).length, arrange: 0 };
        const lock = { staff: !C.has(S, 'staff'), orders: !C.has(S, 'orders'), skills: !C.has(S, 'skills') }, at = now && { stall: 'stalls', assign: 'staff', race: 'orders' }[now.name] || now && now.name;
        put($('mkNav'), TABS.map(x => `<button type="button" ${x[2] === 'arrange' ? 'data-go="arrange"' : `data-go="open" data-p="${x[2]}"`} class="${at === x[2] ? 'on' : ''}${lock[x[2]] ? ' mk-locked' : ''}"${at === x[2] ? ' aria-current="page"' : ''}><span>${icon(x[0], 32)}${lock[x[2]] ? `<i>${icon('lock', 16)}</i>` : badge(cnt[x[2]])}</span>${x[1]}</button>`).join(''));
    }
    function dock() { if (!St.S || !A.m) return; put($('mkCard'), card()); put($('mkGoalRow'), voice()); nav(); }
    /** เพิ่งกดอะไรไป: อัปเดตทุกส่วนทันที */
    function pulse() { if (hooks.state) hooks.state(); hud(); chips(); place(); dock(); aside(); refresh(); }
    /** จอใหญ่: รายการแผงเปิดค้างไว้เหนือแท่น ไม่ต้องกดเข้าออก */
    function aside() { const el = $('mkAside'); if (!el.offsetParent || !St.S || now) return; put(el, `<div class="mk-head"><h2>แผงของเรา</h2></div><div class="mk-body">${panels.stalls.body({ aside: 1 })}</div>`); }
    const hooks = {};
    window.MarketUI = { $, esc, fmt, icon, clock, dur, until, put, panel(name, def) { panels[name] = def; }, actions, open, close, refresh, snack, toast, svg, hooks, aside, stateEnd, unitText, hud, chips, place, dock, nav, pulse, quote, holdToast, buy, fly, jump, buyBtn, qtyBar, qtyNow, milestone, goal, pick, shoutOut, nextStall, FEATURE, reduced, sheetEl, setRates(r) { rates = r; }, get rates() { return rates; }, get current() { return St.S ? current() : null; }, get pickedCell() { return pickedCell; }, get now() { return now; } };
})();

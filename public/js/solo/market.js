/**
 * ตลาดนัดไม่มีวันหลับ — ตัวเดินเกม: เปิดตลาด จังหวะอัปเดต แตะบนฉาก โหมดจัดผัง ข่าว
 */
(function () {
    'use strict';
    const C = window.MarketCore, D = window.MarketDefs, E = window.MarketEvents, N = window.MarketNum, A = window.MarketArt, St = window.MarketStore, Snd = window.MarketSound, UI = window.MarketUI;
    const { $, icon, fmt, clock, put, snack, toast, actions, hooks } = UI, root = $('mk'), stage = $('mkStage'), cv = $('mkCanvas'), cover = $('mkCover');
    let scene = null, live = false, jump = {}, plan = null, lastTouch = performance.now();

    // ---------- หน้าปก ----------
    function coverShow(text, btn, fn) { cover.hidden = false; $('mkCoverText').textContent = text; $('mkLoad').hidden = Boolean(btn); const b = $('mkCoverBtn'); b.hidden = !btn; if (btn) { b.textContent = btn; b.onclick = fn; } }
    const coverHide = () => { cover.hidden = true; };
    St.on('state', (p, info) => {
        const net = $('mkNet'); net.hidden = !(p === 'retry' && live);
        if (p === 'retry') { if (live) net.textContent = 'กำลังเชื่อมต่อ เล่นต่อได้'; else coverShow(info.error || 'เน็ตช้าหน่อย กำลังลองใหม่'); }
        else if (p === 'live') { if (live) coverHide(); }
        else if (p === 'taken') { UI.close(); arrangeEnd(); coverShow(info.error, 'เล่นต่อที่เครื่องนี้', () => { coverShow('กำลังเปิดไฟตลาด'); St.open(); }); }
        else if (p === 'locked') coverShow(info.error || 'เปิดเซฟนี้ไม่ได้ เซฟยังอยู่ครบ', 'ลองอีกครั้ง', () => location.reload());
        else if (p === 'reload' || p === 'stopped') coverShow(info.error || 'ต้องเปิดหน้าใหม่', 'โหลดใหม่', () => location.reload());
    });

    // ---------- ขนาด ----------
    function layout() {
        const w = window.innerWidth, h = window.innerHeight, wide = w > h && w >= 560; $('mkAside').hidden = !(wide && w >= 1000 && h >= 620) || Boolean(plan); root.classList.toggle('mk--wide', wide); root.classList.toggle('mk--low', h < 700 && !wide);
        const dock = plan ? $('mkArrange') : $('mkDock'), d = dock.getBoundingClientRect(), hud = $('mkHud').getBoundingClientRect();
        root.style.setProperty('--hud', Math.round(hud.bottom) + 'px'); root.style.setProperty('--dock', Math.round(wide ? 0 : h - d.top) + 'px');
        if (!$('mkAside').hidden) { $('mkAside').style.bottom = Math.round(h - d.top + 12) + 'px'; UI.aside(); }
        scene.resize(); scene.inset(wide ? { t: Math.round(hud.bottom) + 4, r: Math.round(w - d.left) + 6, b: 6, l: 6 } : { t: Math.round(hud.bottom) + 2, r: 0, b: Math.round(h - d.top), l: 0 }); zoomBtn();
    }
    let sizeT = 0; const relayout = () => { clearTimeout(sizeT); sizeT = setTimeout(() => { if (scene) layout(); }, 60); };
    window.addEventListener('resize', relayout); window.addEventListener('orientationchange', relayout);

    // ---------- จังหวะ ----------
    let rateAt = 0, lastPhase = '', shownPick = null;
    /** อ่านสภาพล่าสุดให้ฉากกับแถบต่างๆ */
    function state() {
        const S = St.tick(); if (!S || !scene) return; const t = St.gameNow();
        const r = C.rates(S, t, 'on'); UI.setRates(r); rateAt = performance.now(); scene.set(S, r, t);
        const cur = UI.current; if (cur !== shownPick && S.stalls[cur]) { shownPick = cur; scene.select(cur); } // กรอบบนฉากต้องตรงกับการ์ดด้านล่างเสมอ
        jump = {}; C.placedIds(S).forEach(id => { const lv = S.stalls[id].lv, n = C.nextMilestone(lv); if (D.TIERS.includes(n) && C.maxBuy(S, id, n - lv) >= n - lv) jump[id] = 1; });
        const ups = Object.keys(jump).sort((a, b) => N.cmp(C.costOf(S, a, S.stalls[a].lv, 1), C.costOf(S, b, S.stalls[b].lv, 1))).slice(0, 2), best = C.nextStep(S), on = {}; if (best && S.stalls[best.s]) on[best.s] = 'best'; ups.forEach(x => { on[x] = 'up'; }); scene.marks(on);
        const id = UI.nextStall(), free = C.freeCell(S), used = C.placedIds(S).map(x => S.stalls[x].cell), want = UI.pickedCell >= 0 && !used.includes(UI.pickedCell) ? UI.pickedCell : free;
        if (id && want >= 0 && C.stallOpen(S, id)) { const q = UI.quote(id, '1'); scene.offer({ id, cell: want, price: fmt(q.cost), ready: q.ok, part: q.part }); } else scene.offer(null);
        const sc = C.scene(S, t), now = S.loc + sc.state + sc.phase; if (lastPhase && now !== lastPhase && sc.state === 'train') Snd.play('train'); lastPhase = now;
        const gold = S.buffs.some(b => b.k === 'gold' && b.until > t); Snd.scene((gold ? ['gold'] : []).concat([S.loc, 'market']));
    }
    let beat = 0, soldAt = 0;
    function step() {
        if (!live || document.hidden || !St.S) return;
        beat++; UI.hud();
        if (performance.now() - rateAt > 480) { state(); UI.chips(); UI.place(); if (plan) planPanel(); else { UI.dock(); UI.aside(); } UI.refresh(); }
        if (beat % 8 === 0) scene.pace(UI.now && UI.now.name === 'race' ? 4 : performance.now() - lastTouch > 120000 ? 12 : UI.now || performance.now() - lastTouch > 45000 ? 20 : 30);
        if (beat % 40 === 0) scene.warm();
    }
    root.addEventListener('pointerdown', () => { lastTouch = performance.now(); }, true);

    // เน็ตกลับมาหรือเปิดแท็บอีกครั้ง: ขอภาพที่เคยโหลดไม่ได้ใหม่
    window.addEventListener('online', () => A.revive()); document.addEventListener('visibilitychange', () => { if (!document.hidden) A.revive(); });

    // ---------- สภาพจาก server ----------
    St.on('save', S => {
        if (!live) return;
        state(); UI.chips(); UI.place(); if (!plan) UI.dock();
        if (S.away && S.away.ms >= C.AWAY_MIN && C.returnChoices(S).length && !(UI.now && UI.now.name === 'return')) { arrangeEnd(); UI.open('return'); Snd.play('bell'); }
        else if (UI.now && UI.now.name === 'return' && !C.returnChoices(S).length) UI.close();
        UI.refresh();
    });
    St.on('refuse', (r, x) => { if (x.a === 'tap') return; snack(r.error || 'ทำไม่สำเร็จ'); UI.pulse(); });
    const FEAT = UI.FEATURE, openTo = UI.openTo;
    const NEWS = {
        fame: n => { const next = Object.keys(D.FEATURES).filter(f => D.FEATURES[f] > n.id).sort((a, b) => D.FEATURES[a] - D.FEATURES[b])[0]; return { pic: icon('fame', 44), title: `เลเวลตลาด ${n.id}`, text: next ? `เลเวล ${D.FEATURES[next]} ปลดล็อก${FEAT[next][0]}` : 'แต้มความสามารถ +1', sound: 'level', go: openTo('level') }; },
        feature: n => { const f = FEAT[n.id]; return { pic: icon(f[2], 56), title: 'ปลดล็อก' + f[0], text: f[1], sound: 'gold', big: 1, go: n.id === 'golden' ? 'data-go="dismiss"' : openTo(f[3]) }; },
        staff: n => ({ pic: A.staffFace(n.id, 60), title: D.STAFF[n.id].name + 'มาร่วมทีม', text: D.STAFF[n.id].text, sound: 'hire', big: 1, go: openTo('assign', ` data-st="${n.id}"`) }),
        staffup: n => ({ pic: A.staffFace(n.id, 44), title: `${D.STAFF[n.id].name} เลเวล ${n.lv}`, text: 'เก่งขึ้นแล้ว', go: openTo('staff') }),
        cust: n => ({ pic: A.custFace(n.id, 54), title: 'ลูกค้าใหม่: ' + D.CUSTOMERS[n.id].name, text: D.CUSTOMERS[n.id].text, sound: 'good', go: openTo('album', ' data-tab="cust"') }),
        pal: n => ({ pic: A.custFace(n.id, 54), title: `${D.CUSTOMERS[n.id].name} เป็น${D.PAL_NAMES[n.lv - 1]}`, text: n.lv >= D.PAL_STORY ? D.CUSTOMERS[n.id].story : 'ได้ 1 ตั๋ว', go: openTo('album', ' data-tab="cust"') }),
        duo: n => ({ pic: A.later('duos', n.id, 56) || D.DUOS[n.id].who.map(w => A.staffFace(w, 40)).join(''), title: 'คู่หู: ' + D.DUOS[n.id].name, text: D.DUOS[n.id].text, sound: 'star', big: 1, go: openTo('album', ' data-tab="duo"') }),
        star: n => ({ pic: icon('fame', 56), title: `ดาวทำเลดวงที่ ${n.lv}`, text: 'รายได้ +3% ตลอดไป', sound: 'star', big: 1, go: openTo('place') }),
        ach: n => ({ pic: icon('race', 44), title: E.ACHIEVEMENTS[n.id].name, text: `${E.ACHIEVEMENTS[n.id].text} ได้ ${E.ACH_REWARD.tix} ตั๋ว`, sound: 'star', go: openTo('album', ' data-tab="ach"') }),
        order: () => ({ pic: icon('order', 48), title: 'ออร์เดอร์เสร็จแล้ว', text: 'แตะเพื่อรับรางวัล', sound: 'good', go: openTo('orders') }),
        orderauto: () => ({ pic: icon('order', 44), title: 'ออร์เดอร์เมื่อวานจ่ายให้แล้ว', go: openTo('orders') }),
        project: n => ({ pic: icon('gift', 56), title: n.id >= 3 ? 'โปรเจกต์ย่านสำเร็จ!' : `โปรเจกต์ถึงขั้น ${n.id}`, text: 'ได้ตั๋วเพิ่ม', sound: 'star', big: 1, go: openTo('orders') }),
        card: n => ({ pic: UI.cardPic(n.id, 48), title: 'ได้การ์ด ' + D.CARDS[n.id].name, text: D.CARDS[n.id].text, go: openTo('cards') }),
        week: () => ({ pic: icon('festival', 52), title: 'สัปดาห์ใหม่', text: 'รสนิยมของย่านเปลี่ยนแล้ว', sound: 'bell', go: openTo('place') })
    };
    St.on('news', list => { if (!live) return; const big = list.filter(n => ['feature', 'staff', 'star', 'duo', 'project'].includes(n.k)), rest = list.filter(n => !big.includes(n)); (list.length > 7 ? big.concat(rest.slice(-3)) : list).forEach(n => { if (NEWS[n.k]) toast(NEWS[n.k](n)); }); });

    // ---------- ฉาก ----------
    Object.assign(hooks, {
        state, canJump: id => Boolean(jump[id]),
        pick(id, cell) { shownPick = id; if (scene) scene.select(id, cell); },
        bought(id, before, after, fresh) {
            scene.bump(id); if (fresh) { UI.pick(id); scene.burst(St.S.stalls[id].cell, 'confetti', 16); scene.warm(); }
            const hit = D.MILESTONES.find(m => before < m && after >= m);
            if (hit) { scene.warm(); if (!D.TIERS.includes(hit)) { Snd.play('tier'); scene.burst(St.S.stalls[id].cell, 'star', 8); } snack(`${D.STALLS[id].name} ระดับ ${hit} รายได้ ×2`, 'good'); Snd.haptic([20, 50, 30]); }
        },
        sold: (x, y) => { if (performance.now() - soldAt > 700) { soldAt = performance.now(); UI.fly(x, y, 1); } },
        shout: cash => { scene.shout(cash); const b = root.querySelector('.mk-voice'), q = b && b.getBoundingClientRect(); if (q && q.width) UI.fly(q.left + q.width / 2, q.top, 2); }, gold: () => scene.rain(), rain: () => scene.rain(), burst: id => { const c = St.S.stalls[id].cell; if (c >= 0) scene.burst(c, 'star', 10); }, joy: id => { const c = St.S.stalls[id].cell; if (c >= 0) scene.burst(c, 'heart', 4); },
        moved() { UI.pick(null); scene.select(null); state(); scene.warm(); coverShow(`กำลังย้ายไป${D.LOCS[St.S.loc].name}`); setTimeout(coverHide, reducedMs(900)); St.flush(); },
        busy: () => Boolean(plan), escape() { if (plan) arrangeEnd(); }, onTier: () => { Snd.play('tier'); }
    });
    const reducedMs = n => (UI.reduced ? 200 : n);
    const stallAt = cell => C.placedIds(St.S).find(id => St.S.stalls[id].cell === cell) || null;
    let down = null, pinch = null; const fingers = new Map();
    const span = () => { const [a, b] = [...fingers.values()]; return { d: Math.hypot(a.x - b.x, a.y - b.y) || 1, x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }; };
    function zoomStep() { const v = scene.view; if (v.zoom > 1.05 || v.maxZoom < 1.05) scene.resetView(); else { const w = UI.current && St.S.stalls[UI.current], p = w && w.cell >= 0 ? scene.where(w.cell) : { x: innerWidth / 2, y: innerHeight / 2 }; scene.zoomAt(Math.min(1.8, v.maxZoom), p.x, p.y); } }
    actions.zoom = () => { zoomStep(); Snd.play('ui'); zoomBtn(); };
    const zoomBtn = () => { const b = $('mkZoom'), v = scene.view; b.hidden = v.z / v.zoom > .62; b.setAttribute('aria-pressed', String(v.zoom > 1.05)); b.setAttribute('aria-label', v.zoom > 1.05 ? 'ดูทั้งตลาด' : 'ขยายดูใกล้ๆ'); };
    cv.addEventListener('wheel', e => { if (!live) return; e.preventDefault(); if (e.ctrlKey || !scene.pan(-e.deltaX, -e.deltaY)) scene.zoomAt(Math.exp(-e.deltaY * .0016), e.clientX, e.clientY); zoomBtn(); }, { passive: false });
    cv.addEventListener('pointerdown', e => {
        if (!live || e.button > 0) return; fingers.set(e.pointerId, { x: e.clientX, y: e.clientY });
        if (fingers.size === 2 && !(plan && plan.id)) { if (down) { clearTimeout(down.timer); down = null; } pinch = span(); return; }
        if (down || fingers.size > 1) return; const cell = scene.cellAt(e.clientX, e.clientY), id = cell >= 0 ? stallAt(cell) : null;
        down = { id, cell, x: e.clientX, y: e.clientY, p: e.pointerId, moved: false, timer: 0, rep: 0 }; try { cv.setPointerCapture(e.pointerId); } catch (x) { /* บางเครื่องไม่มี */ }
        if (id && plan) down.timer = setTimeout(() => { if (down) grab(); }, 130);
        else if (id) down.timer = setTimeout(() => { if (down && !down.moved) { arrangeStart(id); grab(); Snd.haptic(25); } }, 430);
        else if (cell < 0 && !plan) { const again = () => { if (!down) return; down.rep++; if (UI.shoutOut()) down.timer = setTimeout(again, 160); UI.pulse(); }; down.timer = setTimeout(again, 380); }
    });
    cv.addEventListener('pointermove', e => {
        if (fingers.has(e.pointerId)) fingers.set(e.pointerId, { x: e.clientX, y: e.clientY });
        if (pinch && fingers.size === 2) { const n = span(); scene.pan(n.x - pinch.x, n.y - pinch.y); scene.zoomAt(n.d / pinch.d, n.x, n.y); pinch = n; zoomBtn(); return; }
        if (!down || e.pointerId !== down.p) return; if (Math.hypot(e.clientX - down.x, e.clientY - down.y) > 9) { if (!down.moved && plan && down.id && !plan.id) { clearTimeout(down.timer); grab(); } if (!down.moved) { down.moved = true; down.lx = e.clientX; down.ly = e.clientY; if (!down.id || !plan) clearTimeout(down.timer); } }
        if (down.moved && !(plan && plan.id)) { if (!down.rep) scene.pan(e.clientX - down.lx, e.clientY - down.ly); down.lx = e.clientX; down.ly = e.clientY; return; }
        if (plan && plan.id) drag(e.clientX, e.clientY);
    });
    const finish = (e, cancel) => {
        if (e) { fingers.delete(e.pointerId); if (pinch) { if (fingers.size < 2) pinch = null; return; } }
        if (!down || (e && e.pointerId !== down.p)) return; const d = down; down = null; clearTimeout(d.timer);
        if (plan && plan.id) { drop(cancel); return; } if (cancel || d.rep) return;
        if (plan) { plan.focus = d.id; scene.arrange(plan); planPanel(); Snd.play('ui'); return; }
        if (d.moved) return; const up = scene.upAt(d.x, d.y); if (up) { UI.jump(up); return; } tapCell(d.cell, d.id);
    };
    cv.addEventListener('pointerup', e => finish(e)); cv.addEventListener('pointercancel', e => finish(e, true));
    function tapCell(cell, id) {
        const S = St.S;
        if (id) { if (UI.current === id) { scene.bump(id); Snd.play('ui'); UI.open('stall', { s: id }); } else { UI.pick(id); scene.bump(id); Snd.play('pick'); state(); } return; }
        if (cell < 0) { UI.shoutOut(); UI.pulse(); return; }
        const next = UI.nextStall(); if (!next || !C.stallOpen(S, next)) return; const q = UI.quote(next, '1'), same = UI.pickedCell === cell || (UI.pickedCell < 0 && C.freeCell(S) === cell);
        UI.pick(next, cell); if (same && q.ok) { UI.buy(next, '1', cell); UI.pulse(); return; } Snd.play('pick'); if (!q.ok) snack(`เก็บเงินอีก ${fmt(N.sub(q.cost, S.cash))}${q.wait < 1e5 ? ' ราว ' + clock(q.wait) : ''}`); state();
    }

    // ---------- จัดผัง ----------
    const arr = $('mkArrange'), mapOf = S => C.placedIds(S).reduce((o, id) => { o[id] = S.stalls[id].cell; return o; }, {});
    function arrangeStart(focus) {
        if (!live || !C.placedIds(St.S).length) { snack('เปิดแผงแรกก่อน'); return; }
        UI.close(); plan = { id: null, map: {}, delta: {}, over: -1, from: -1, focus: focus || null, px: 0, py: 0, first: mapOf(St.S), was: C.rates(St.S, St.S.t, 'base').total }; $('mkDock').hidden = true; arr.hidden = false; root.classList.add('mk--plan'); UI.holdToast(); scene.arrange(plan); planPanel(); layout(); Snd.play('pick');
    }
    function arrangeEnd() { if (!plan) return; if (plan.id) drop(true); plan = null; scene.arrange(null); arr.hidden = true; $('mkDock').hidden = false; root.classList.remove('mk--plan'); UI.dock(); layout(); St.flush(); }
    function grab() {
        const S = St.S, id = down.id; clearTimeout(down.timer); if (!S.stalls[id] || S.stalls[id].cell < 0) return; const from = S.stalls[id].cell, g = scene.grid; plan.id = id; plan.focus = id; plan.from = from; plan.over = from; plan.delta = {};
        for (let r = 0; r < g.rows; r++) for (let c = 0; c < g.cols; c++) { const cell = r * D.COLS + c; if (cell === from) continue; const m = { [id]: cell }, o = stallAt(cell); if (o) m[o] = from; const v = C.compareLayout(S, m).total; plan.delta[cell] = v[0] > 0 ? v[1] / v[0] - 1 : 0; }
        drag(down.x, down.y); Snd.play('pick'); Snd.haptic(12);
    }
    function drag(x, y) {
        plan.px = x; plan.py = y; edge(); const cell = scene.cellAt(x, y - 18); if (cell === plan.over) return; plan.over = cell; Snd.haptic(5);
        const S = St.S; plan.hits = null; if (cell >= 0 && cell !== plan.from) { const o = stallAt(cell), stalls = Object.assign({}, S.stalls, { [plan.id]: Object.assign({}, S.stalls[plan.id], { cell }) }); if (o) stalls[o] = Object.assign({}, S.stalls[o], { cell: plan.from }); plan.hits = C.hitsOf(Object.assign({}, S, { stalls }), plan.id); }
        scene.redraw(); planPanel();
    }
    let edgeT = 0;
    /** ลากไปใกล้ขอบตอนตลาดล้นจอ: ฉากเลื่อนตาม */
    function edge() {
        if (edgeT || !scene.view.over && scene.view.zoom <= 1.01) return;
        const b = { l: 44, r: innerWidth - 44, t: $('mkHud').getBoundingClientRect().bottom + 40, d: arr.getBoundingClientRect().top - 40 }; if (root.classList.contains('mk--wide')) { b.r = arr.getBoundingClientRect().left - 44; b.d = innerHeight - 40; }
        edgeT = setInterval(() => { if (!plan || !plan.id) { clearInterval(edgeT); edgeT = 0; return; } const dx = plan.px < b.l ? 7 : plan.px > b.r ? -7 : 0, dy = plan.py < b.t ? 7 : plan.py > b.d ? -7 : 0; if (dx || dy) { if (scene.pan(dx, dy)) drag(plan.px, plan.py); } }, 33);
    }
    function drop(cancel) {
        const id = plan.id, to = plan.over, from = plan.from; plan.id = null; plan.delta = {}; plan.over = -1; plan.hits = null;
        if (!cancel && to >= 0 && to !== from) { const r = St.act({ a: 'place', s: id, cell: to }); if (r.ok) { Snd.play('drop'); Snd.haptic(14); scene.burst(to, 'spark', 3); } else snack(r.error); }
        scene.arrange(plan); state(); planPanel();
    }
    function planPanel() {
        if (!plan) return; const S = St.S, now = C.rates(S, S.t, 'base').total, ch = plan.was > 0 ? now / plan.was - 1 : 0, g = C.gridCost(S), able = g && N.gte(S.cash, g), id = plan.focus && S.stalls[plan.focus] ? plan.focus : null, store = Object.keys(S.stalls).filter(x => S.stalls[x].cell < 0);
        const d = plan.id && plan.delta[plan.over], hits = plan.hits || (id && S.stalls[id].cell >= 0 ? C.hitsOf(S, id) : []), same = JSON.stringify(mapOf(S)) === JSON.stringify(plan.first), next = D.GRID[S.grid + 1];
        put(arr, `<div class="mk-planhead"><span><small>${plan.id ? 'วางตรงนี้' : 'รายได้ปกติ'}</small><b>${plan.id ? (d === undefined ? 'ที่เดิม' : `<strong class="mk-delta ${d > .002 ? 'up' : d < -.002 ? 'down' : ''}">${d > 0 ? '+' : d < 0 ? '−' : ''}${(Math.abs(d) * 100).toFixed(1)}%</strong>`) : fmt(now) + '/วิ'}</b></span>${!plan.id && Math.abs(ch) > .001 ? `<strong class="mk-delta ${ch > 0 ? 'up' : 'down'}">${ch > 0 ? '+' : '−'}${(Math.abs(ch) * 100).toFixed(1)}%</strong>` : ''}<span class="mk-gap"></span><button type="button" class="mk-btn mk-btn--soft mk-btn--sm" data-go="planUndo" ${same ? 'disabled' : ''}>คืนที่เดิม</button><button type="button" class="mk-btn mk-btn--sm" data-go="planDone">เสร็จ</button></div>
            ${id ? `<div class="mk-plansel">${A.stallPic(id, 44)}<ul class="mk-hits mk-hits--row">${hits.length ? hits.map(UI.hitRow).join('') : `<li><span><b>${D.STALLS[id].name}</b><small>ยังไม่มีผลจากเพื่อนบ้าน</small></span></li>`}</ul>${S.stalls[id].cell >= 0 && !plan.id ? `<button type="button" class="mk-btn mk-btn--soft mk-btn--sm" data-go="planStore" data-s="${id}" aria-label="เก็บเข้าคลัง">${icon('storage', 22)}เก็บ</button>` : ''}</div>` : `<div class="mk-plansel mk-plantip">${icon('layout', 40)}<span><b>ลากแผงไปช่องสีฟ้า</b><small>ย้ายฟรี ไม่จำกัดครั้ง แตะแผงเพื่อดูเพื่อนบ้าน</small></span></div>`}
            <div class="mk-planfoot">${store.map(x => `<button type="button" class="mk-stored" data-go="planOut" data-s="${x}" aria-label="เอา${D.STALLS[x].name}ออกจากคลัง">${A.stallPic(x, 40)}</button>`).join('')}${g ? `<button type="button" class="mk-buy mk-buy--row${able ? '' : ' mk-buy--wait'}" data-go="expand" style="--p:${Math.round(Math.min(1, N.ratio(S.cash, g)) * 100)}%"><b>ขยายเป็น ${next.cols}×${next.rows}</b><span>${icon('coin', 18)}${fmt(g)}</span></button>` : '<p class="mk-tip">ตลาดใหญ่สุดแล้ว</p>'}</div>`);
    }
    actions.arrange = d => { UI.close(); arrangeStart(d.s); }; actions.planDone = () => { Snd.play('good'); arrangeEnd(); };
    actions.planUndo = () => { const r = St.act({ a: 'layout', map: plan.first }); if (!r.ok) snack(r.error); else Snd.play('drop'); state(); scene.arrange(plan); planPanel(); };
    actions.planStore = d => { const r = St.act({ a: 'place', s: d.s, cell: -1 }); if (r.ok) { plan.focus = null; Snd.play('drop'); } else snack(r.error); state(); scene.arrange(plan); planPanel(); };
    actions.planOut = d => { const c = C.freeCell(St.S); if (c < 0) { snack('ช่องเต็ม เก็บแผงอื่นก่อน'); return; } St.act({ a: 'place', s: d.s, cell: c }); plan.focus = d.s; Snd.play('drop'); state(); scene.arrange(plan); planPanel(); };
    actions.expand = () => { const S = St.S, r = St.act({ a: 'expand' }); if (!r.ok) { const g = C.gridCost(S), rt = UI.rates ? UI.rates.total : 0; Snd.play('no'); snack(r.code === 'cash' && rt ? `เงินยังไม่พอ อีก ${clock(N.toNumber(N.sub(g, S.cash)) / rt)}` : r.error); return; } Snd.play('gold'); Snd.haptic([20, 50, 30]); snack('ได้ช่องใหม่แล้ว', 'good'); if (plan) plan.first = mapOf(S); state(); layout(); planPanel(); };

    // ---------- เริ่ม ----------
    async function start() {
        coverShow('กำลังเปิดไฟตลาด');
        const opening = St.open(), ok = await A.ready;
        if (!ok) { coverShow('โหลดภาพไม่สำเร็จ เซฟยังอยู่ครบ', 'โหลดใหม่', () => location.reload()); return; }
        $('mkCashPic').innerHTML = icon('coins', 46); scene = window.MarketScene.create(stage, hooks); window.MarketGame = { get scene() { return scene; }, get plan() { return plan; }, layout, arrangeStart, arrangeEnd, get live() { return live; } };
        const go = async () => {
            if (live || !St.S) return; state(); await Promise.race([scene.warm(), new Promise(r => setTimeout(r, 9000))]); if (live) return; live = true;
            state(); UI.chips(); UI.place(); UI.hud(); UI.dock(); layout(); scene.start(); coverHide(); document.documentElement.classList.add('mk-ready'); setInterval(step, 120); if (document.fonts && document.fonts.ready) document.fonts.ready.then(() => layout());
            const S = St.S; scene.select(UI.current); if (S.away && C.returnChoices(S).length) { UI.open('return'); Snd.play('bell'); }
        };
        St.on('save', () => { if (!live) go(); }); await opening; go();
    }
    start();
})();

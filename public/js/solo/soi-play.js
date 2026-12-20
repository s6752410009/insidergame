/**
 * ศึกปากซอย — สนามเล่น: จอแนวนอน (หมุนเองบน iPhone), ปุ่ม, เล็งปืน, HUD, ลูปเกม, สอนเล่น, บันทึกรอบ
 * ผลเข้าคิวส่งทันทีที่เกมจบ (ก่อนแผ่นสรุปขึ้น) ปิดหน้าตอนไหนผลก็ไม่หาย
 */
(function () {
    'use strict';
    const C = window.SoiCore, D = window.SoiDefs, A = window.SoiArt, P = window.SoiProgress, S = window.SoiStages, St = window.SoiStore, Snd = window.SoiSound;
    const $ = id => document.getElementById(id), HZ = C.HZ, STEP_MS = 9, FRAME_MS = 14.5;
    const root = $('so'), play = $('soPlay'), stageEl = $('soStage'), tray = $('soTray');
    const scene = window.SoiScene.create(stageEl);
    const touch = window.matchMedia('(pointer: coarse)').matches || navigator.maxTouchPoints > 1;
    let g = null, meta = null, state = 'idle', speed = 1, acc = 0, lastT = 0, raf = 0, savedAt = 0, lane = 0, rotated = false, vw = 0, vh = 0;
    let hooks = {}, lesson = null, slow = 0, loadToken = 0, box = { x: 0, y: 0, w: 0, h: 0 }, overTimer = 0;
    const clamp = (v, a, b) => v < a ? a : v > b ? b : v;
    const GOAL = {
        win: ['flag', () => 'ชนะด่าน'], cart: ['cart', n => `รถเข็นเหลือ ${n}%`], time: ['clock', n => `ชนะใน ${n} วิ`], lost: ['paw', n => n ? `เสียไม่เกิน ${n} ตัว` : 'ไม่เสียใครเลย'], deploy: ['paw', n => `ส่งไม่เกิน ${n} ตัว`],
        combo: ['combo', n => `คอมโบ ${n} ครั้ง`], kinds: ['combo', n => `คอมโบ ${n} แบบ`], shells: ['cannon', n => `ยิงโดน ${n} ตัว`], stolen: ['coin', n => n ? `โดนขโมยไม่เกิน ${n}` : 'ไม่โดนขโมยเงิน'], rage: ['rage', n => n ? `ผีคลั่งไม่เกิน ${n}` : 'ไม่ให้ผีคลั่งออกมา'],
        escort: ['shield', n => `พาน้องถึงที่ เลือด ${n}%`], train: ['train', n => `รถไฟทับผี ${n} ตัว`], stagger: ['stagger', n => `บอสเสียหลัก ${n} ครั้ง`], spend: ['coin', n => `ใช้เงินไม่เกิน ${n}`]
    };
    const goalText = x => GOAL[x.t][1](x.n || 0), goalIcon = x => GOAL[x.t][0];
    const mmss = s => { s = Math.max(0, Math.ceil(s)); return Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0'); };

    // ---------- จอ ----------
    const landscapeReal = () => window.innerWidth >= window.innerHeight;
    function layout() {
        if (play.hidden) return;
        vw = window.innerWidth; vh = window.innerHeight;
        rotated = touch && !landscapeReal() && !St.prefs.upright && Math.min(vw, vh) < 600;
        const pw = rotated ? vh : vw, ph = rotated ? vw : vh, port = pw < ph * 1.05, desk = !port && pw >= 1000 && ph >= 620;
        root.classList.toggle('so-rot', rotated); root.classList.toggle('so-port', port); root.classList.toggle('so-land', !port); root.classList.toggle('so-desk', desk); root.classList.toggle('so-short', !port && ph < 400);
        root.style.setProperty('--vw', vw + 'px'); root.style.setProperty('--pw', pw + 'px'); root.style.setProperty('--ph', ph + 'px');
        const trayH = port ? 0 : desk ? 136 : clamp(Math.round(ph * 0.25), 92, 112), fit = desk ? Math.round(Math.min(pw - 48, 1560, (ph - trayH - 40) / 0.44)) : 0;
        root.style.setProperty('--tray', trayH + 'px'); root.style.setProperty('--fit', fit + 'px'); root.style.setProperty('--fith', desk ? Math.round(fit * 0.44 + trayH) + 'px' : '100%');
        root.style.setProperty('--stage', port ? Math.round(clamp(pw * 0.74, 200, ph * 0.5)) + 'px' : 'auto');
        box = { x: 0, y: 0, w: stageEl.clientWidth, h: stageEl.clientHeight };
        for (let e = stageEl; e && e !== play; e = e.offsetParent) { box.x += e.offsetLeft; box.y += e.offsetTop; }
        scene.resize(box.w, box.h);
        root.style.setProperty('--laney', Math.round(scene.ly(1)) + 'px');
        if (g) { scene.frame(1, 0, 0); hud(true); }
    }
    /** จุดบนจอจริง → พิกัดในสนาม (คิดการหมุน 90° เอง) */
    function local(e) { const x = rotated ? e.clientY : e.clientX, y = rotated ? vw - e.clientX : e.clientY; return { x: x - box.x, y: y - box.y }; }
    async function goWide() {
        if (!touch || Math.min(window.innerWidth, window.innerHeight) >= 600) return;
        const el = document.documentElement;
        try { if (!document.fullscreenElement && el.requestFullscreen) await el.requestFullscreen({ navigationUI: 'hide' }); } catch (e) { /* iPhone/ผู้ใช้ไม่อนุญาต */ }
        if (state === 'idle') { leaveWide(); return; }
        try { if (!St.prefs.upright && screen.orientation && screen.orientation.lock) await screen.orientation.lock('landscape'); } catch (e) { /* ใช้การหมุนภาพแทน */ }
        layout();
    }
    function leaveWide() { try { if (screen.orientation && screen.orientation.unlock) screen.orientation.unlock(); } catch (e) { /* ไม่รองรับ */ } try { if (document.fullscreenElement) document.exitFullscreen().catch(() => {}); } catch (e) { /* ไม่รองรับ */ } }

    // ---------- แถบล่าง ----------
    let cards = [], cmds = [];
    /** ปุ่มสลับจาน (อยู่เหนือปืน): โชว์จานที่รออยู่ */
    function dishHud() {
        const b = $('soSwap'), o = g.dishes.length > 1 ? g.dishes[1 - g.dishI].dish : null; b.hidden = !o; if (!o) return;
        b.style.setProperty('--dish', A.DISH_COLOR[o.id]); b.innerHTML = A.icon(o.id, 26) + `<i>${A.icon('rotate', 13)}</i>`; b.setAttribute('aria-label', `สลับเป็น${o.title}`);
        const gun = $('soGun'); gun.style.setProperty('--dish', A.DISH_COLOR[g.dish.id]); const ic = gun.querySelector('.so-i'); if (ic) ic.outerHTML = A.icon(g.dish.id, 34);
    }
    function swap() { if (act('swap', 0)) { Snd.play('reload'); Snd.haptic(12); dishHud(); bump($('soSwap'), 'is-sent'); bump(E.gun, 'is-sent'); cache.gun = undefined; if (drag && drag.aim) drag.dirty = true; } else Snd.play('no'); }
    function buildTray() {
        $('soCards').innerHTML = g.deck.map((d, i) => { const look = A.lookOf(d.evo, d.branch), u = D.UNITS[d.id]; return `<div class="so-seat"><button type="button" class="so-card" data-card="${i}" data-el="${d.T.el}" aria-label="${d.T.title || u.title}"><img src="${A.cardUrl(d.id, look)}" alt="" draggable="false"><i class="so-el" data-el="${d.T.el}">${A.icon(d.T.el, 13)}</i>${d.T.lanes === 's' && g.lanes > 1 ? `<i class="so-only">${A.icon('street', 12)}</i>` : ''}<span class="so-cd"><u></u></span><span class="so-charge" hidden><i></i></span><b></b></button><button type="button" class="so-cast" data-cast="${i}" hidden></button></div>`; }).join('');
        cards = [...$('soCards').children].map(box => { const el = box.firstElementChild; return { el, cd: el.querySelector('.so-cd'), cost: el.querySelector('b'), img: el.querySelector('img'), charge: el.querySelector('.so-charge'), cast: box.lastElementChild }; });
        $('soCmds').innerHTML = ['charge', 'hold', 'retreat'].map((id, i) => `<button type="button" class="so-cmd" data-order="${i + 1}" aria-pressed="false" aria-label="${D.ORDER[id].title}" title="${D.ORDER[id].title}">${A.icon(id, 24)}<span class="so-cd"></span></button>`).join('') + `<button type="button" class="so-cmd so-ability" id="soAbility" aria-label="${g.ability.title || D.ABILITIES[g.ability.id].title}" title="${D.ABILITIES[g.ability.id].title}">${A.icon(g.ability.id, 25)}<span class="so-cd"><u></u></span></button>`;
        cmds = [...$('soCmds').querySelectorAll('[data-order]')];
        dishHud();
        $('soGun').innerHTML = `${A.icon(g.dish.id, 34)}<span class="so-pips">${'<i></i>'.repeat(g.shotMax)}</span><em>ยิง</em><span class="so-cd"><u></u></span>`; $('soGun').style.setProperty('--dish', A.DISH_COLOR[g.dish.id]);
        const lanes = g.tw.twoside ? g.lanes > 1 ? [1, 0, 2] : [0, 2] : g.lanes > 1 ? [1, 0] : [];
        $('soLanes').innerHTML = lanes.map(n => `<button type="button" data-lane="${n}" aria-pressed="false" aria-label="${['ถนน', 'หลังคา', 'ข้างหลัง'][n]}">${A.icon(['street', 'roof', 'rear'][n], 22)}</button>`).join('');
        $('soLanes').hidden = !lanes.length; if (lanes.indexOf(lane) < 0) lane = 0; if (!lanes.length) scene.setLane(-1); else pickLane(lane, true);
        $('soGoals').innerHTML = g.mode === 'campaign' || g.mode === 'hard' ? g.stage.goals.slice(1).map((x, i) => `<span data-goal="${i + 1}">${A.icon('star', 13, 'so-gold')}${A.icon(goalIcon(x), 14)}<b></b></span>`).join('') : `<span>${A.icon(g.mode === 'tower' ? 'tower' : 'calendar', 15)}<b id="soFloor"></b></span>`;
        cache = {};
    }
    function pickLane(n, quiet) { lane = n; St.prefs.lane = n; scene.setLane(n); $('soLanes').querySelectorAll('button').forEach(b => b.setAttribute('aria-pressed', String(Number(b.dataset.lane) === n))); if (!quiet) Snd.play('ui'); }

    // ---------- HUD: แตะ DOM เฉพาะค่าที่เปลี่ยน ----------
    let cache = {};
    const put = (key, v, fn) => { if (cache[key] !== v) { cache[key] = v; fn(v); } };
    const text = (el, key, v) => put(key, v, x => { el.textContent = x; });
    const scaleX = (el, key, v) => put(key, Math.round(v * 200), x => { el.style.transform = `scaleX(${x / 200})`; });
    const E = { money: $('soMoney'), cap: $('soCap'), up: $('soUp'), price: $('soPrice'), cart: $('soCartFill'), foe: $('soFoeFill'), foeBar: $('soFoe'), foeName: $('soFoeName'), poise: $('soPoise'), time: $('soTime'), rage: $('soRage'), gun: $('soGun'), next: $('soNext'), status: $('soStatus') };
    /** ม่านกวาดแบบนาฬิกา + วินาทีที่เหลือ: ภาษาเดียวกันทั้งการ์ด แตร ปืน คำสั่ง · left = ส่วนที่ยังต้องรอ 0..1 */
    function sweep(key, el, left, ticks) {
        put(key, Math.round(clamp(left, 0, 1) * 72), v => el.style.setProperty('--p', v / 72));
        const n = ticks > 0 ? ticks / HZ : 0; put(key + 's', n >= 1 ? String(Math.ceil(n)) : n > 0 ? n.toFixed(1) : '', v => { if (el.firstElementChild) el.firstElementChild.textContent = v; });
    }
    function gunHud() {
        const full = g.shots >= g.shotMax, need = C.shotReload(g), wait = full ? 0 : need - g.shotT, done = full ? 0 : clamp(g.shotT / need, 0, 1);
        put('shots', g.shots, v => { E.gun.classList.toggle('is-empty', !v); E.gun.setAttribute('aria-label', v ? `ยิงปืน มี ${v} นัด ลากเพื่อเล็ง` : 'ปืนกำลังบรรจุ'); });
        put('pip', g.shots * 100 + Math.round(done * 24), () => [...E.gun.querySelectorAll('.so-pips i')].forEach((p, i) => { p.classList.toggle('on', i < g.shots); p.style.setProperty('--f', i < g.shots ? 1 : i === g.shots ? done : 0); }));
        sweep('gun', E.gun.lastElementChild, g.shots ? 0 : 1 - done, g.shots ? 0 : wait);
        put('gunsec', g.shots && !full ? `+1 ใน ${Math.ceil(wait / HZ)}` : full ? 'เต็ม' : '', v => { E.gun.querySelector('em').textContent = v; });
    }
    const CAST_ICON = { cut: 'stagger', save: 'shield', burst: 'combo', move: 'charge', econ: 'coin' }; // ใช้ตอนไหน
    /** ท่าของการ์ด: หลอดบนการ์ด · เต็มและมีตัวในสนาม = ปุ่มลอยเหนือการ์ด (แตะการ์ดยังเป็นส่งตัวเหมือนเดิม) · ทอง = จังหวะแรงสุด */
    let castN = 0;
    function castHud(i, o) {
        const q = C.castInfo ? C.castInfo(g, i) : null, open = Boolean(q && q.open);
        put('qo' + i, open, v => { o.charge.hidden = !v; }); if (!open) { put('qr' + i, 0, () => { o.cast.hidden = true; }); return; }
        scaleX(o.charge.firstElementChild, 'q' + i, q.charge); put('qf' + i, q.full, v => o.charge.classList.toggle('is-full', v));
        put('qr' + i, q.ready ? q.gold ? 2 : 1 : 0, v => {
            const was = !o.cast.hidden; o.cast.hidden = !v; if (!v) return;
            if (!was) { o.cast.innerHTML = A.icon(CAST_ICON[q.use] || 'combo', 24); bump(o.cast, 'is-pop'); }
            o.cast.classList.toggle('is-gold', v === 2); o.cast.setAttribute('aria-label', `ใช้ท่า ${q.title}${v === 2 ? ' จังหวะทอง' : ''}`);
        });
    }
    /** ปุ่มที่แก้ท่าเปิดช่วงของบอส/ลมสวน เต้นให้เห็นว่ากดอะไร */
    let answer = null;
    function answerHud(boss) {
        const a = boss && boss.guard > 0 ? answer : g.fx.windIn > 0 && g.fx.windNext < 0 ? 'hold' : null, other = g.dishes.length > 1 && g.dishes[1 - g.dishI].dish.id === 'ice', ab = $('soAbility');
        const on = { cut: ab && g.abilityT <= 0 && (g.ability.id === 'airhorn' || g.ability.id === 'neon') ? [ab] : [E.gun], lane: [$('soLanes')], ice: g.dish.id === 'ice' ? [E.gun] : other ? [$('soSwap')] : [cmds[2]], hold: g.order === 2 ? [] : [cmds[1]], tank: [] }[a] || [];
        put('answer', (a || '') + on.map(x => x.id || x.dataset.order).join(), () => { root.querySelectorAll('.is-answer').forEach(x => x.classList.remove('is-answer')); on.forEach(x => x.classList.add('is-answer')); });
    }
    /** ธงลม: ชี้ทางที่ลมพัดตอนนี้ + นับถอยหลังก่อนเปลี่ยน (แดง = พัดใส่เรา) */
    function windHud() {
        const el = $('soWind'), has = Boolean(g.tw.wind); put('windon', has, v => { el.hidden = !v; }); if (!has) return;
        const v = g.fx.wind || 0, left = g.fx.windIn > 0 ? Math.ceil(g.fx.windIn / HZ) : 0, n = left ? g.fx.windNext : 0, way = x => x < 0 ? 'is-bad' : x > 0 ? 'is-good' : 'is-calm', arrow = x => `<i class="${way(x)}">${x ? A.icon('charge', 16) : '–'}</i>`;
        put('wind', [Math.sign(v), left, Math.sign(n)].join(), () => { el.innerHTML = A.icon('wind', 16) + arrow(v) + (left ? `<b>${left}</b>${arrow(n)}` : ''); el.classList.toggle('is-soon', left > 0); el.setAttribute('aria-label', v < 0 ? 'ลมพัดใส่เรา' : v > 0 ? 'ลมพัดใส่ผี' : 'ลมสงบ'); });
    }
    const CART_ICON = { 1: 'wheel', 2: 'gas', 3: 'cannon', 4: 'pan', 5: 'cart' }; // ของที่ได้จากการอัปเกรดครั้งถัดไป
    function hud(force) {
        if (!g) return;
        if (force) cache = {};
        castN++;
        const money = Math.floor(g.money), up = C.cartInfo(g);
        text(E.money, 'money', money); text(E.cap, 'cap', '/' + Math.round(g.cap));
        put('price', up.price === null ? -1 : up.price, v => {
            E.price.innerHTML = v < 0 ? 'MAX' : A.icon(CART_ICON[up.level] || 'up', 18) + v; E.up.setAttribute('aria-label', v < 0 ? 'รถเข็นเลเวลสูงสุด' : `อัปเกรดรถเข็นเป็น ${up.next.title} ${v}`);
            $('soCartLv').innerHTML = Array.from({ length: up.max }, (_, i) => `<i class="${i < up.level ? 'on' : ''}"></i>`).join('');
        });
        put('upok', up.can, v => { if (v && !force) bump(E.up, 'is-arrive'); E.up.classList.toggle('is-ready', v); E.up.setAttribute('aria-disabled', String(!v)); });
        for (let i = 0; i < cards.length; i++) {
            const c = g.deck[i], o = cards[i], cost = C.cost(g, i), full = c.cdMax ? clamp(c.cd / c.cdMax, 0, 1) : 0;
            text(o.cost, 'c' + i, cost); sweep('d' + i, o.cd, full, c.cd); put('w' + i, c.cd > 0, v => o.el.classList.toggle('is-cooling', v));
            put('k' + i, g.money >= cost, v => o.el.classList.toggle('is-poor', !v)); put('r' + i, C.canDeploy(g, i, lane) ? 2 : c.cd <= 0 && g.money >= cost ? 1 : 0, v => { o.el.classList.toggle('is-ready', v === 2); o.el.classList.toggle('is-blocked', v === 1); });
            if (force || castN % 6 === i) castHud(i, o); // ทีละใบต่อเฟรม (~10 ครั้ง/วินาที): เช็กจังหวะทองต้องวนดูทั้งสนาม
            put('s' + i, g.sale ? (g.sale.cheap === i ? 1 : g.sale.dear === i ? 2 : 0) : g.surge && g.surge.card === i ? 2 : 0, v => { o.el.classList.toggle('is-cheap', v === 1); o.el.classList.toggle('is-dear', v === 2); });
        }
        put('order', g.order, v => cmds.forEach((b, i) => b.setAttribute('aria-pressed', String(i + 1 === v)))); cmds.forEach((b, i) => sweep('o' + i, b.lastElementChild, g.orderT / Math.max(1, Math.round(D.ORDER_CD * g.m.orderCd)), 0));
        const ab = $('soAbility'); if (ab) { sweep('ab', ab.lastElementChild, g.abilityT / g.abilityMax, g.abilityT); put('abok', g.abilityT <= 0, v => { ab.classList.toggle('is-ready', v); if (v && !force) bump(ab, 'is-arrive'); }); }
        gunHud();
        scaleX(E.cart, 'cart', clamp(g.cart / g.cartMax, 0, 1)); put('low', g.cart / g.cartMax < 0.3, v => $('soCart').classList.toggle('is-low', v)); text($('soCartN'), 'cartn', Math.ceil(100 * Math.max(0, g.cart) / g.cartMax) + '%');
        const boss = g.B.find(u => u.boss && !u.dead), kind = boss ? 'boss' : g.tw.survive ? 'survive' : g.tw.escort ? 'escort' : 'base';
        put('notch', boss ? boss.type : '', () => { $('soNotch').innerHTML = boss ? boss.T.phases.slice(1).map(x => `<s style="right:${x.at * 100}%"></s>`).join('') : ''; });
        put('guard', Boolean(boss && boss.guard > 0), v => E.foeBar.classList.toggle('is-guard', v)); answerHud(boss); windHud();
        put('kind', kind + (boss ? boss.type : ''), () => { E.foeBar.dataset.kind = kind; E.foeName.textContent = boss ? D.BOSSES[boss.type].title : ''; $('soFoeIcon').innerHTML = A.icon({ boss: 'boss', survive: 'clock', escort: 'flag', base: 'foe' }[kind], 20); });
        scaleX(E.foe, 'foe', boss ? clamp(boss.hp / boss.maxHp, 0, 1) : kind === 'base' ? clamp(g.base / g.baseMax, 0, 1) : kind === 'survive' ? 1 - C.progress(g) : C.progress(g));
        put('hasp', Boolean(boss), v => { E.poise.parentNode.hidden = !v; }); if (boss) scaleX(E.poise, 'poise', clamp(boss.stagger > 0 ? 1 : boss.poise / boss.T.poise, 0, 1));
        text(E.time, 'time', mmss(g.stage.time - g.stageTick / HZ)); put('late', g.stage.time - g.stageTick / HZ < 30, v => E.time.parentNode.classList.toggle('is-late', v));
        put('rage', Math.round(g.rage), v => { E.rage.style.transform = `scaleX(${v / 100})`; E.rage.parentNode.classList.toggle('is-hot', v >= 75); });
        if (g.mode === 'campaign' || g.mode === 'hard') g.stage.goals.forEach((x, i) => { if (!i) return; const v = C.goalValue(g, x), el = $('soGoals').children[i - 1]; if (!el) return; put('g' + i, v.value + '|' + v.met, () => { el.classList.toggle('is-off', !v.met); el.lastElementChild.textContent = x.t === 'cart' || x.t === 'escort' ? `${v.value}/${x.n}%` : `${v.value}/${x.n || 0}`; }); });
        else text($('soFloor'), 'floor', g.mode === 'tower' ? 'ชั้น ' + g.floor : `ยก ${g.floor}/${S.DAILY_ROUNDS}`);
        const next = C.forecast(g, 5 * HZ), seen = []; next.forEach(f => { const k = f.type + '|' + f.lane; if (seen.length < 4 && !seen.some(x => x.k === k)) seen.push({ k, f, n: next.filter(y => y.type === f.type && y.lane === f.lane).length }); });
        put('next', seen.map(x => x.k + x.n).join(), () => { E.next.innerHTML = seen.map(x => `<span class="${D.BOSSES[x.f.type] ? 'is-boss' : ''}"><img src="${A.cardUrl(x.f.type, D.BOSSES[x.f.type] ? 'p1' : 'base')}" alt="">${x.n > 1 ? `<b>${x.n}</b>` : ''}${g.lanes > 1 && (x.f.lane === 'r' || x.f.lane === 's') ? A.icon(x.f.lane === 'r' ? 'roof' : 'street', 12) : ''}</span>`).join(''); });
        const syn = g.syn ? Object.keys(g.syn).filter(k => g.syn[k] >= 2) : [], fx = g.fx, on = []; if (fx.rain) on.push('rain'); if (fx.dark) on.push('dark'); if (fx.heat) on.push('heat'); if (g.train) on.push('train');
        put('status', syn.map(k => k + g.syn[k]).join() + '|' + on.join() + g.relics.length, () => { E.status.innerHTML = syn.map(k => `<span class="so-clan" title="${D.CLANS[k].title}">${A.icon(k, 14)}${g.syn[k] >= 4 ? '<b>4</b>' : ''}</span>`).join('') + on.map(k => `<span>${A.icon(k, 14)}</span>`).join('') + (g.relics.length ? `<span>${A.icon('bag', 14)}<b>${g.relics.length}</b></span>` : ''); });
    }

    // ---------- สั่งการ ----------
    function act(name, arg) { return Boolean(g && (state === 'run') && C.act(g, name, arg)); }
    const bump = (el, cls) => { if (!el) return; el.classList.remove(cls); void el.offsetWidth; el.classList.add(cls); };
    function deploy(i, ln) {
        const to = g.deck[i] && g.deck[i].T.lanes === 's' && ln === 1 ? 0 : ln;
        if (act('deploy', i + 10 * to)) { Snd.play('deploy'); Snd.haptic(8); bump(cards[i].el, 'is-sent'); return true; }
        Snd.play('no'); bump(cards[i].el, 'is-no'); if (g.money < C.cost(g, i)) bump(E.up, 'is-no'); return false;
    }
    function order(n) { const to = g.order === n ? 0 : n; if (act('order', to)) { Snd.play('order'); Snd.haptic(10); } else Snd.play('no'); }
    function upgrade() { const u = C.cartInfo(g); if (act('upgrade', 0)) { Snd.play('up'); Snd.haptic(20); bump(E.up, 'is-sent'); banner(u.next.title, u.next.desc, 'is-good', 1500); } else { Snd.play('no'); bump(E.up, 'is-no'); } }
    function ability() { if (act('ability', 0)) { Snd.play(g.ability.id === 'airhorn' ? 'airhorn' : 'ability'); Snd.haptic([20, 40, 20]); } else { Snd.play('no'); bump($('soAbility'), 'is-no'); } }
    function cast(i) { const q = cards[i] && C.castInfo ? C.castInfo(g, i) : null; if (q && q.ready && act('cast', i)) { Snd.haptic(q.gold ? [20, 30, 50] : 20); bump(cards[i].el, 'is-sent'); return true; } if (q && q.open) { Snd.play('no'); if (cards[i]) bump(cards[i].el, 'is-no'); } return false; }
    /** เป้าที่ยิงได้ใกล้จุดนี้ที่สุด */
    function solve(x, ln) { const back = Boolean(g.tw.twoside && x < g.cartX); for (const d of [0, 30, -30, 70, -70, 120, 180, 250, -120]) { const s = C.solveAim(g, ln, clamp(x + (back ? -d : d), 10, 985), back); if (s) return { angle: s.angle, power: s.power, x: s.x, lane: ln, back }; } return null; }
    function shoot(a) { if (!a || !act('fire', C.encodeFire(a.angle, a.power, a.back))) { Snd.play('no'); bump(E.gun, 'is-no'); return false; } Snd.haptic(14); return true; }
    function nearestFoe() { let best = null; g.B.forEach(u => { if (u.dead || u.under || u.hide > 0) return; if (!best || Math.abs(u.x - g.cartX) < Math.abs(best.x - g.cartX)) best = u; }); return best; }
    function quickFire() { if (!g.shots) { Snd.play('no'); bump(E.gun, 'is-no'); return; } const f = nearestFoe(); shoot(solve(f ? f.x - f.speed * 0.6 * Math.sign(f.x - g.cartX || 1) : g.cartX + 420, f ? f.lane === 1 ? 1 : 0 : 0)); }

    // ---------- นิ้ว: ลากบนสนาม = เล็ง · ลากการ์ดขึ้นสนาม = เลือกเลน ----------
    let drag = null;
    const ghost = $('soGhost');
    function aimTo(pt) { const w = scene.toWorld(pt.x, pt.y), a = solve(w.x, w.lane); if (!a) return; const pts = []; C.trace(g, a.angle, a.power, a.back, pts); drag.aim = Object.assign(a, { pts, r: g.dish.radius || D.DISHES[g.dish.id].radius }); scene.setAim(drag.aim); }
    function cancelDrag() { if (!drag) return; drag = null; scene.setAim(null); ghost.hidden = true; root.classList.remove('so-aiming'); if (g && !$('soLanes').hidden) scene.setLane(lane); else scene.setLane(-1); }
    play.addEventListener('pointerdown', e => {
        if (state !== 'run' || drag || e.button) return;
        const card = e.target.closest('[data-card]'), gun = e.target.closest('#soGun'), field = !card && !gun && e.target.closest('#soStage') && !e.target.closest('button');
        if (!card && !gun && !field) return;
        const pt = local(e); drag = { id: e.pointerId, kind: card ? 'card' : 'gun', i: card ? Number(card.dataset.card) : -1, from: pt, moved: false, aim: null, field };
        try { play.setPointerCapture(e.pointerId); } catch (x) { /* นิ้วหลุดไปแล้ว */ }
        if (field) { if (!g.shots) { bump(E.gun, 'is-no'); Snd.play('no'); drag = null; return; } drag.moved = true; root.classList.add('so-aiming'); aimTo(pt); }
        if (e.pointerType !== 'mouse' || field) e.preventDefault();
    });
    play.addEventListener('pointermove', e => {
        if (!drag || e.pointerId !== drag.id) return;
        const pt = local(e); drag.pt = pt;
        if (!drag.moved && Math.hypot(pt.x - drag.from.x, pt.y - drag.from.y) > 12) { drag.moved = true; if (drag.kind === 'gun' && !g.shots) { cancelDrag(); bump(E.gun, 'is-no'); return; } root.classList.add('so-aiming'); if (drag.kind === 'card') { ghost.src = cards[drag.i].img.src; ghost.hidden = false; } }
        if (!drag.moved) return;
        const out = pt.y > box.h - 4; drag.out = out;
        if (drag.kind === 'card') { ghost.style.transform = `translate(${(box.x + pt.x - 34).toFixed(0)}px,${(box.y + pt.y - 62).toFixed(0)}px)`; drag.lane = g.tw.twoside && scene.toWorld(pt.x, pt.y).x < g.cartX - 30 ? 2 : scene.toWorld(pt.x, pt.y).lane; if (g.deck[drag.i].T.lanes === 's' && drag.lane === 1) drag.lane = 0; scene.setLane(out ? -1 : drag.lane, true); }
        else drag.dirty = true;
    });
    function end(e, cancel) {
        if (!drag || e.pointerId !== drag.id) return;
        const d = drag, pt = local(e);
        if (cancel || state !== 'run') { cancelDrag(); return; }
        if (d.kind === 'card') { cancelDrag(); if (!d.moved) deploy(d.i, lane); else if (!d.out) deploy(d.i, d.lane); return; }
        if (!d.moved) { cancelDrag(); quickFire(); return; }
        if (pt.y > box.h - 4) { cancelDrag(); return; }
        aimTo(pt); const a = d.aim; cancelDrag(); if (a) shoot(a);
    }
    play.addEventListener('pointerup', e => end(e)); play.addEventListener('pointercancel', e => end(e, true));
    play.addEventListener('contextmenu', e => e.preventDefault());
    play.addEventListener('click', e => {
        const b = e.target.closest('button'); if (!b) return;
        if (b.id === 'soPause') { pause(); return; }
        if (b.dataset.speed) { setSpeed(Number(b.dataset.speed)); return; }
        if (state !== 'run') return;
        if (b.dataset.card !== undefined) { if (!e.detail) deploy(Number(b.dataset.card), lane); return; } // detail 0 = คีย์บอร์ด/ตัวช่วยอ่าน (นิ้วจัดการที่ pointerup แล้ว)
        if (b.id === 'soGun') { if (!e.detail) quickFire(); return; }
        if (b.dataset.cast !== undefined) { cast(Number(b.dataset.cast)); return; }
        if (b.id === 'soSwap') swap(); else if (b.id === 'soUp') upgrade(); else if (b.dataset.order) order(Number(b.dataset.order)); else if (b.id === 'soAbility') ability(); else if (b.dataset.lane) pickLane(Number(b.dataset.lane));
    });
    const ranked = () => g && (g.mode === 'tower' || g.mode === 'daily'), RANKED_SPEED = 8; // เท่ากับ MAX_SPEED ใน games/solo/soi.js
    function setSpeed(n, quiet) { const max = ranked() ? RANKED_SPEED : 8; speed = Math.min(n, max); if (!ranked()) { St.prefs.speed = speed; St.savePrefs(); } $('soSpeeds').querySelectorAll('button').forEach(b => { const v = Number(b.dataset.speed); b.setAttribute('aria-pressed', String(v === speed)); b.disabled = v > max; }); if (!quiet) Snd.play('ui'); }
    document.addEventListener('keydown', e => {
        if (state === 'idle' || e.ctrlKey || e.metaKey || e.altKey || /^(INPUT|SELECT|TEXTAREA)$/.test(e.target.tagName)) return;
        const k = e.key.toLowerCase();
        if (k === 'escape' || k === 'p') { if (state === 'run') pause(); return; }
        if (state !== 'run' || e.repeat) return;
        const n = Number((/^Digit(\d)$/.exec(e.code) || [0, k])[1]);
        if (n >= 1 && n <= g.deck.length) { if (e.shiftKey) cast(n - 1); else deploy(n - 1, lane); } // Shift+เลข = ใช้ท่า
        else if (k === 'u') upgrade(); else if (k === 'a') order(1); else if (k === 's') order(2); else if (k === 'd') order(3); else if (k === 'f') quickFire(); else if (k === 'q') ability(); else if (k === 'e') swap();
        else if (k === 'arrowup' && g.lanes > 1) pickLane(1); else if (k === 'arrowdown') { if (!$('soLanes').hidden) pickLane(0); } else if (k === 'arrowleft' && g.tw.twoside) pickLane(2);
        else if (k === '+' || k === '=') setSpeed(Math.min(8, speed * 2)); else if (k === '-') setSpeed(Math.max(1, speed / 2)); else return;
        e.preventDefault();
    });

    // ---------- เหตุการณ์: เสียง + ป้าย ----------
    let bannerT = 0;
    function banner(title, sub, cls, ms) { const b = $('soBanner'); b.className = 'so-banner ' + (cls || ''); b.innerHTML = `<b>${title}</b>${sub ? `<span>${sub}</span>` : ''}`; void b.offsetWidth; b.classList.add('show'); clearTimeout(bannerT); bannerT = setTimeout(() => b.classList.remove('show'), ms || 1500); }
    function heard(e) {
        switch (e.t) {
        case 'hit': if (e.kind === 'melee' || e.kind === 'slam' || e.kind === 'shell') Snd.play(e.strong ? 'strong' : 'hit'); else if (e.kind === 'shot') Snd.play('shot'); if (lesson && e.kind === 'shell') lesson.hit = true; break;
        case 'die': if (e.boss) { Snd.play('bossDie'); Snd.haptic([40, 60, 80]); } else Snd.play(e.side ? 'foeDie' : 'ourDie'); break;
        case 'fire': Snd.play('fire'); break; case 'splat': Snd.play('splat'); break; case 'combo': Snd.play('combo'); break; case 'money': Snd.play('coin'); break;
        case 'cart': Snd.play('cart'); Snd.haptic(18); bump($('soCart'), 'is-hit'); bump($('soHurt'), 'show'); break; case 'base': Snd.play('gate'); break;
        case 'boss': Snd.play('boss'); banner(D.BOSSES[e.type].title, '', 'is-bad', 2000); break;
        case 'phase': answer = e.answer || null; Snd.play('boss'); banner(e.title, e.hint || '', 'is-bad', e.hint ? 2800 : 1700); break;
        case 'guardEnd': answer = null; if (e.how === 'break') { Snd.play('stagger'); Snd.play('combo'); Snd.haptic([20, 30, 50]); banner('โล่แตก!', '', 'is-good', 1300); } break;
        case 'stagger': Snd.play('stagger'); Snd.haptic([15, 30, 30]); break;
        case 'surgeWave': Snd.play('warn'); banner('คลื่นใหญ่มาแล้ว', '', 'is-bad', 1400); break;
        case 'avenger': Snd.play('boss'); banner('ผีคลั่งออกมาแล้ว', '', 'is-bad', 1500); break;
        case 'warn': Snd.play('warn'); if (e.kind === 'wind') { if (e.v < 0) banner('ตั้งรับ! ลมสวน', '', 'is-warn', 1600); } else if (e.kind !== 'wires') banner(e.kind === 'tide' ? 'น้ำกำลังขึ้น' : 'รถไฟกำลังมา', '', 'is-warn', 1400); break;
        case 'tele': Snd.play('warn'); break; case 'slam': Snd.play('slam'); Snd.haptic(30); break;
        case 'train': Snd.play('train'); break; case 'zap': Snd.play('zap'); break; case 'flood': if (e.on) Snd.play('water'); break;
        case 'howl': case 'crow': Snd.play('howl'); break; case 'ready': Snd.play(e.what === 'ability' || e.what === 'cast' ? 'ready' : 'reload'); if (e.what !== 'ability' && e.what !== 'cast') bump(E.gun, 'is-arrive'); break;
        case 'skillCast': Snd.play(e.gold ? 'castGold' : 'cast'); if (e.gold) banner(e.title, 'จังหวะทอง!', 'is-good', 1100); break;
        case 'shrine': if (e.owner === 1) { Snd.play('up'); banner('ยึดศาลได้แล้ว', '', 'is-good', 1200); } else if (e.owner === -1) banner('ผียึดศาล', '', 'is-bad', 1200); break;
        case 'sale': Snd.play('ui'); break; case 'steal': Snd.play('no'); break;
        case 'floor': Snd.play('combo'); banner(g.mode === 'tower' ? `ผ่านชั้น ${e.n}` : `ผ่านยก ${e.n}`, '', 'is-good', 1300); break;
        case 'stage': buildTray(); A.release(scene.files(g)); scene.resize(box.w, box.h); hooks.stage && hooks.stage(g); scene.preload(g); break;
        }
    }

    // ---------- สอนด้วยมือชี้ ----------
    const hand = $('soHand');
    function place(el) { let x = el.offsetWidth / 2, y = el.offsetHeight / 2; for (let n = el; n && n !== play; n = n.offsetParent) { x += n.offsetLeft - (n.scrollLeft || 0); y += n.offsetTop; } return { x, y }; }
    let handKey = '';
    function point(target, to) {
        if (!target) { if (handKey) { hand.hidden = true; handKey = ''; } return; }
        const a = target.el ? place(target.el) : { x: box.x + target.x, y: box.y + target.y }, key = [a.x, a.y, to ? Math.round(to.x / 24) : ''].join();
        if (key === handKey) return; handKey = key;
        hand.hidden = false; hand.classList.toggle('is-drag', Boolean(to)); hand.style.setProperty('--x', a.x + 'px'); hand.style.setProperty('--y', a.y + 'px'); hand.style.setProperty('--dx', (to ? box.x + to.x - a.x : 0) + 'px'); hand.style.setProperty('--dy', (to ? box.y + to.y - a.y : 0) + 'px');
    }
    function teach() {
        if (!lesson || drag) { point(null); return; }
        const L = lesson;
        if (L.tip === 'deploy') {
            if (g.stats.deployed >= 4 && (g.stats.upgrades || g.tick > 900)) { done('deploy'); return; }
            if (g.stats.deployed < 4) { const i = g.deck.findIndex((c, n) => C.canDeploy(g, n, 0)); point(i >= 0 ? { el: cards[i].el } : null); } else point(C.cartInfo(g).can && g.stats.deployed >= 4 ? { el: E.up } : null);
        } else if (L.tip === 'fire') {
            if (L.hit) { done('fire'); return; }
            const f = g.shots ? nearestFoe() : null; point(f && f.x < 900 ? { el: E.gun } : null, f ? { x: scene.px(f.x), y: scene.ly(f.lane === 1 ? 1 : 0) - 20 } : null);
        } else if (L.tip === 'swap') {
            if (g.stats.swaps) { done('swap'); return; }
            point(g.tick > 60 && g.shots ? { el: $('soSwap') } : null);
        } else if (L.tip === 'cast') {
            if (g.stats.casts) { done('cast'); return; }
            const o = cards.find(x => !x.cast.hidden); point(o ? { el: o.cast } : null);
        } else if (L.tip === 'order') {
            if (g.order === 1) { done('order'); return; }
            point(g.A.length >= 3 && g.orderT <= 0 ? { el: cmds[0] } : null);
        }
    }
    /** บทสอนถัดไปที่ด่านนี้มีของให้ลองและยังไม่เคยทำ */
    function nextLesson() { return g.mode === 'campaign' && g.stage.tip && !St.seen[g.stage.tip] ? { tip: g.stage.tip, hit: false } : g.dishes.length > 1 && !St.seen.swap ? { tip: 'swap' } : g.tools.cast && C.castInfo && !St.seen.cast ? { tip: 'cast' } : null; }
    function done(key) { St.learn(key); lesson = nextLesson(); if (lesson && lesson.tip === key) lesson = null; point(null); }

    // ---------- ลูป ----------
    function frame(t) {
        raf = requestAnimationFrame(frame);
        if (document.hidden) return;
        const ms = t - lastT; if (ms < FRAME_MS && ms >= 0) return;
        const dt = Math.min(0.1, Math.max(0, ms / 1000)); lastT = t;
        if (state !== 'run') { if (state === 'over' || state === 'relic') { scene.frame(1, dt, dt); } return; }
        acc = Math.min(acc + dt * HZ * speed, HZ * 0.6 * Math.max(1, speed / 2));
        const t0 = performance.now(); let n = 0;
        while (acc >= 1 && state === 'run') {
            C.step(g); acc--; n++;
            for (let i = 0; i < g.events.length; i++) { const e = g.events[i]; scene.onEvent(e); heard(e); }
            if (g.over) { finish(); break; }
            if (g.offer) { acc = 0; offer(); break; }
            if (performance.now() - t0 > STEP_MS) { acc = Math.min(acc, 1); break; }
        }
        if (drag && drag.dirty) { drag.dirty = false; if (drag.pt.y > box.h - 4) { drag.aim = null; scene.setAim(null); } else aimTo(drag.pt); }
        scene.frame(Math.min(1, acc), dt * Math.min(3, Math.sqrt(speed) * (speed > 1 ? 1.1 : 1)), dt);
        hud(); if (castN % 4 === 0) teach(); // วัดตำแหน่งปุ่มทุกเฟรมไม่จำเป็น
        Snd.scene(g.over ? null : g.cart / g.cartMax < 0.3 || g.B.some(u => u.boss && !u.dead) ? 'boss' : 'battle');
        const cost = performance.now() - t0; slow = cost > 15 ? slow + 1 : Math.max(0, slow - 0.25); if (slow > 40) { slow = -400; scene.setQuality(0.72); }
        if (t - savedAt > 5000) { savedAt = t; keep(); }
    }
    /** เก็บในเครื่อง + ส่งจุดเก็บให้ server (รอบจัดอันดับ/หอคอย) · force = ส่งเดี๋ยวนี้ ไม่รอรอบ 15 วิ */
    function keep(force) { if (g && !g.over && !g.debug && meta) { meta.floor = g.floor; St.saveRun(g, meta); St.checkpoint(g, meta, Boolean(force)); } }
    function finish() {
        state = 'over'; Snd.stop(); cancelDrag(); point(null); lesson = null; hud(true);
        const result = C.result(g), win = result.win, m = meta; let preview = null;
        St.saveRun(null);
        if (!g.debug) preview = St.submit(C.exportRun(g, m.runId), result, { ranked: m.ranked, date: m.date, sendBy: m.sendBy });
        banner(win ? 'ปกป้องได้แล้ว!' : g.mode === 'tower' || g.mode === 'daily' ? 'จบรอบ' : 'รถเข็นไม่รอด', '', win ? 'is-good' : 'is-bad', 1500);
        if (win) { Snd.cue('tada'); Snd.haptic([30, 50, 30, 50, 80]); } else Snd.play('lose');
        const my = g; overTimer = setTimeout(() => { if (g === my && hooks.over) hooks.over({ g, result, preview, meta: m, debug: Boolean(g.debug) }); }, win ? 1500 : 1300);
    }
    function offer() { state = 'relic'; cancelDrag(); point(null); Snd.play('combo'); keep(true); hud(true); if (hooks.offer) hooks.offer(g); }
    function takeRelic(i) { if (state !== 'relic' || !C.act(g, 'relic', i)) return false; state = 'run'; lastT = performance.now(); acc = 0; buildTray(); layout(); keep(); return true; }
    function pause(silent) { if (state !== 'run') return; state = 'pause'; cancelDrag(); keep(true); Snd.stop(); if (!silent && hooks.pause) hooks.pause(g, meta); }
    function resume() { if (state !== 'pause') return; state = 'run'; lastT = performance.now(); Snd.unlock(); layout(); }
    /** จบหอคอย/รายวันตรงนี้ เก็บคะแนนที่ได้ */
    function endRun() { if (!g || g.over || !C.act(g, 'end', 0)) return false; state = 'over'; finish(); return true; }

    // ---------- เริ่ม / ออก ----------
    async function start(game, m, opts) {
        const token = ++loadToken; stop(); const o = opts || {};
        g = game; meta = m; state = 'load'; acc = 0; slow = 0; lane = St.prefs.lane === 1 && g.lanes > 1 ? 1 : 0;
        play.hidden = false; document.documentElement.classList.add('so-playing'); $('soDebugTag').hidden = !g.debug;
        goWide(); Snd.unlock(); Snd.stop();
        keep(); // เก็บรอบไว้ก่อนโหลดภาพ: แอปถูกปิดระหว่างโหลดก็ยังกลับมาเล่นต่อได้
        answer = null; lesson = nextLesson(); A.revive(); A.release(scene.files(g));
        $('soLoad').hidden = false; $('soLoadName').textContent = o.title || g.stage.title || ''; $('soLoadArt').src = o.art || A.cardUrl(g.deck[0].id, A.lookOf(g.deck[0].evo, g.deck[0].branch));
        buildTray(); scene.setGame(g); layout(); setSpeed(ranked() ? Math.min(RANKED_SPEED, St.prefs.speed) : St.prefs.speed || 1, true);
        const limit = new Promise(ok => setTimeout(ok, 15000));
        await Promise.race([scene.preload(g, (n, all) => { if (token === loadToken) $('soLoadBar').style.transform = `scaleX(${n / Math.max(1, all)})`; }), limit]);
        if (token !== loadToken) return;
        $('soLoad').hidden = true; scene.resize(box.w, box.h); hud(true); lastT = performance.now(); savedAt = lastT; raf = requestAnimationFrame(frame);
        if (g.offer) { state = 'run'; offer(); }
        else if (o.paused || document.hidden) { state = 'run'; scene.frame(1, 0, 0); pause(); }
        else { state = 'run'; const tw = Object.keys(g.tw).find(k => D.TWISTS[k]); banner(g.stage.title || (g.mode === 'tower' ? `ชั้น ${g.floor}` : `ยก ${g.floor}`), tw && D.TWISTS[tw].title !== g.stage.title ? D.TWISTS[tw].title : '', '', 1500); keep(); }
    }
    function stop() { cancelAnimationFrame(raf); clearTimeout(overTimer); cancelDrag(); point(null); Snd.stop(); scene.close(); A.cancel(); g = null; meta = null; state = 'idle'; lesson = null; $('soBanner').classList.remove('show'); }
    /** ออกไปหน้าหลัก · forget = ทิ้งรอบที่ค้างด้วย */
    function exit(forget) { if (forget) St.saveRun(null); else keep(true); loadToken++; stop(); play.hidden = true; document.documentElement.classList.remove('so-playing'); root.classList.remove('so-rot', 'so-port', 'so-land', 'so-desk', 'so-short'); leaveWide(); }

    let resizeT = 0; const again = () => { layout(); clearTimeout(resizeT); resizeT = setTimeout(layout, 260); };
    window.addEventListener('resize', again); window.addEventListener('orientationchange', again); if (window.visualViewport) window.visualViewport.addEventListener('resize', again);
    window.addEventListener('online', () => { if (g) { A.revive(); layout(); } });
    document.addEventListener('visibilitychange', () => { if (document.hidden) { if (state === 'run') pause(); else keep(true); Snd.stop(); } });
    window.addEventListener('pagehide', keep); window.addEventListener('blur', () => { if (drag) cancelDrag(); });
    // กันหน้าเลื่อน/ซูมระหว่างสู้
    play.addEventListener('touchmove', e => { if (e.cancelable && !e.target.closest('.so-scroll')) e.preventDefault(); }, { passive: false });

    window.SoiPlay = { start, exit, pause, resume, endRun, takeRelic, setSpeed, layout, scene, goalText, goalIcon, mmss, on: h => { hooks = h; }, setUpright(v) { St.prefs.upright = v; St.savePrefs(); goWide(); layout(); }, banner, refresh: () => { buildTray(); hud(true); }, touch, get game() { return g; }, get meta() { return meta; }, get state() { return state; }, get speed() { return speed; }, get rotated() { return rotated; }, get box() { return box; }, get lane() { return lane; } };
})();

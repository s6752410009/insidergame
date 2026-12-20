/**
 * ศึกปากซอย — แท็บทีม (สำรับ เลเวล วิวัฒนาการ สาย จาน ท่าไม้ตาย) และแท็บรถเข็น (อะไหล่ + สูตรจาน)
 * ราคากับเงื่อนไขมาจาก SoiProgress · server เป็นคนตัดเหรียญ หน้านี้แค่ส่งคำขอแล้ววาดใหม่
 */
(function () {
    'use strict';
    const C = window.SoiCore, D = window.SoiDefs, A = window.SoiArt, P = window.SoiProgress, UI = window.SoiUI, St = window.SoiStore, Snd = window.SoiSound;
    const icon = A.icon, num = UI.num, coin = n => `${icon('coin', 20)}<b>${num(n)}</b>`;
    const pips = (n, max) => `<span class="so-lv" aria-hidden="true">${Array.from({ length: max }, (_, i) => `<i class="${i < n ? 'on' : ''}"></i>`).join('')}</span>`;

    // ---------- อะไรซื้อได้ตอนนี้ ----------
    /** ขั้นถัดไปของตัวนี้: { kind, level, price, ok, need } หรือ null ถ้าเต็ม */
    function nextUnit(d, id) {
        const u = d.units[id];
        if (!u) { const s = P.unitState(d, id); return s === 'buy' ? { kind: 'unit', price: P.UNLOCK[id].price, ok: d.coins >= P.UNLOCK[id].price } : null; }
        if (u.test) return null; // ตัวทดสอบของแอดมิน
        if (u.evo < 1 && u.lv >= D.EVO1_LEVEL) return { kind: 'evolve', level: 1, price: D.EVO1_PRICE, ok: d.coins >= D.EVO1_PRICE };
        if (u.evo === 1 && u.lv >= D.EVO2_LEVEL) return { kind: 'evolve', level: 2, price: D.EVO2_PRICE, ok: d.coins >= D.EVO2_PRICE };
        if (u.lv >= D.LEVEL_MAX) return null;
        const price = D.LEVEL_PRICES[u.lv - 1]; return { kind: 'level', level: u.lv + 1, price, ok: d.coins >= price };
    }
    function nextPart(d, id) { const lv = d.parts[id]; return lv >= D.PART_PRICES.length ? null : { kind: 'part', level: lv + 1, price: D.PART_PRICES[lv], ok: d.coins >= D.PART_PRICES[lv] }; }
    function nextDish(d, id) { const lv = d.dishes[id]; return !P.dishUnlocked(d, id) || lv >= D.DISH_LEVEL_MAX ? null : { kind: 'dish', level: lv + 1, price: D.DISH_PRICES[lv - 1], ok: d.coins >= D.DISH_PRICES[lv - 1] }; }
    const crewReady = d => D.UNIT_IDS.some(id => { const n = nextUnit(d, id); return n && n.ok && (d.deck.indexOf(id) >= 0 || n.kind === 'unit'); });
    const cartReady = d => D.PART_IDS.some(id => { const n = nextPart(d, id); return n && n.ok; }) || D.DISH_IDS.some(id => { const n = nextDish(d, id); return n && n.ok; });
    UI.canUpgrade = d => crewReady(d) ? 'crew' : cartReady(d) ? 'cart' : '';

    // ---------- ส่งคำขอ ----------
    let busy = false;
    async function send(path, body, sound) {
        if (busy) return false;
        busy = true; document.getElementById('so').classList.add('is-busy');
        try {
            // เหรียญ/ตัวใหม่อาจมาจากผลที่ยังไม่ถึง server: ส่งให้หมดก่อน
            if (St.pending()) { St.flush(); for (let i = 0; i < 40 && St.pending(); i++) await new Promise(r => setTimeout(r, 150)); if (St.pending()) { UI.snack('รอส่งผลรอบก่อนให้เสร็จ แล้วลองอีกครั้ง'); return false; } }
            const r = await St.shop(path, body);
            if (!r.ok) { Snd.play('no'); UI.snack(r.error); return false; }
            Snd.play(sound || 'up'); Snd.haptic(14); return true;
        } finally { busy = false; document.getElementById('so').classList.remove('is-busy'); }
    }

    // ---------- ตัวใหญ่ขยับได้ ----------
    let stage = null;
    function show(cv, draw) { stage = { cv, draw, t: performance.now() }; requestAnimationFrame(tick); }
    function tick(t) {
        if (!stage || !stage.cv.isConnected) { stage = null; return; }
        requestAnimationFrame(tick); if (document.hidden || t - stage.t < 40) return; stage.t = t;
        const cv = stage.cv, dpr = Math.min(2, window.devicePixelRatio || 1), w = cv.clientWidth, h = cv.clientHeight; if (!w) return;
        if (cv.width !== Math.round(w * dpr)) { cv.width = Math.round(w * dpr); cv.height = Math.round(h * dpr); }
        const c = cv.getContext('2d'); c.setTransform(dpr, 0, 0, dpr, 0, 0); c.clearRect(0, 0, w, h); c.imageSmoothingQuality = 'high'; stage.draw(c, w, h, t / 1000);
    }
    function drawUnit(id, look) {
        A.load(id, look);
        return (c, w, h, t) => {
            const e = A.sprite(id, look); if (!e) return; const r0 = e.anims.idle[0], k = Math.min((h - 26) / (r0[3] / e.scale), (w - 20) / (r0[2] / e.scale));
            const loop = t % 4, an = loop < 2.8 ? e.anims.idle : e.anims.attack || e.anims.idle, r = loop < 2.8 ? an[Math.floor(t * 6) % an.length] : an[Math.min(an.length - 1, Math.floor((loop - 2.8) / 1.2 * an.length))];
            c.fillStyle = 'rgba(8,9,40,.45)'; c.beginPath(); c.ellipse(w / 2, h - 12, w * 0.3, 9, 0, 0, Math.PI * 2); c.fill(); A.draw(c, e, r, w / 2, h - 12, k, false);
        };
    }
    function drawCart(c, w, h, t) {
        const e = A.sprite('cart', 's0'), g = A.sprite('cannon', 'base'); if (!e) return; const k = Math.min((h - 24) / 142, w / 168), x = w * 0.48, y = h - 14, m = A.cart.mount.s0, l = e.anims.idle;
        c.fillStyle = 'rgba(8,9,40,.5)'; c.beginPath(); c.ellipse(x, y - 2, 76 * k, 9 * k, 0, 0, Math.PI * 2); c.fill(); A.draw(c, e, l[Math.floor(t * 5) % l.length], x, y, k, false);
        if (g) { c.save(); c.translate(x + m[0] * k, y + m[1] * k); c.rotate(-(26 + Math.sin(t) * 7) * Math.PI / 180); A.draw(c, g, g.anims.idle[0], 0, 0, k, false); c.restore(); }
    }

    // ---------- แท็บทีม ----------
    const lookU = (d, id) => A.cardUrl(id, A.lookOf(d.units[id] ? d.units[id].evo : 0, d.units[id] && d.units[id].branch));
    function unitTile(d, id, cls) {
        const u = d.units[id], T = D.UNITS[id], n = nextUnit(d, id), st = P.unitState(d, id);
        return `<button type="button" class="so-unit ${cls || ''} ${u ? '' : st === 'buy' ? 'is-buy' : 'is-locked'}" data-go="unit" data-id="${id}" aria-label="${T.title}${u ? ' เลเวล ' + u.lv : ''}"><i class="so-el" data-el="${T.el}">${icon(T.el, 13)}</i><img src="${lookU(d, id)}" alt="" loading="lazy">${u ? `<b>Lv ${u.lv}</b>` : st === 'buy' ? `<b class="is-price">${icon('coin', 13)}${P.UNLOCK[id].price}</b>` : `<b>${icon('lock', 13)} ${P.UNLOCK[id].stage}</b>`}${u && u.evo ? `<em class="so-evo">${icon('star', 12).repeat(u.evo)}</em>` : ''}${n && n.ok && (n.kind === 'unit' || d.deck.indexOf(id) >= 0) ? `<span class="so-upmark">${icon('up', 12)}</span>` : ''}</button>`;
    }
    function crewTab(el, d) {
        const rest = D.UNIT_IDS.filter(id => d.deck.indexOf(id) < 0), rank = id => d.units[id] ? 0 : P.unitState(d, id) === 'buy' ? 1 : 2; rest.sort((a, b) => rank(a) - rank(b));
        const clans = {}; d.deck.forEach(id => { const k = D.UNITS[id].clan; clans[k] = (clans[k] || 0) + 1; });
        el.innerHTML = `<div class="so-team"><div class="so-teamhead"><h2>ทีม ${d.deck.length}/${D.DECK_SIZE}</h2>${Object.keys(clans).filter(k => clans[k] >= 2).map(k => `<span class="so-clan" title="${D.CLANS[k].title}: ${D.CLANS[k].two}">${icon(k, 16)}${D.CLANS[k].title}</span>`).join('')}</div>
            <div class="so-deck">${d.deck.map(id => unitTile(d, id)).join('')}${Array.from({ length: D.DECK_SIZE - d.deck.length }, () => '<span class="so-slot"></span>').join('')}</div>
            <div class="so-loads"><button type="button" data-go="pickdish" style="--dish:${A.DISH_COLOR[d.dish]}"><i>${icon(d.dish, 26)}</i><span><em>กระสุน</em><b>${D.DISHES[d.dish].title}</b></span></button><button type="button" data-go="pickdish2" ${d.dish2 ? `style="--dish:${A.DISH_COLOR[d.dish2]}"` : ''}><i>${icon(d.dish2 || 'lock', 26)}</i><span><em>กระสุนสำรอง</em><b>${d.dish2 ? D.DISHES[d.dish2].title : `ผ่าน ${D.DISHES.ice.unlock} ด่าน`}</b></span></button><button type="button" data-go="pickability"><i>${icon(d.ability, 26)}</i><span><em>ท่าไม้ตาย</em><b>${D.ABILITIES[d.ability].title}</b></span></button></div></div>
            <div class="so-units">${rest.map(id => unitTile(d, id)).join('')}</div>`;
    }

    // ---------- แผ่นตัวละคร ----------
    let open = null; // { type: 'unit'|'pick', id, swap }
    const stat = (T, lv, evo, key) => Math.round(T[key] * C.statMult(lv, evo));
    const row = (ic, name, now, next) => `<li>${icon(ic, 20)}<span>${name}</span><b>${now}</b>${next !== undefined && next !== now ? `${icon('march', 14)}<b class="is-up">${next}</b>` : ''}</li>`;
    function unitSheet(id, keepScroll) {
        const d = St.data(), T = D.UNITS[id], u = d.units[id], n = nextUnit(d, id), lv = u ? u.lv : 1, evo = u ? u.evo : 0, inDeck = d.deck.indexOf(id) >= 0, look = A.lookOf(evo, u && u.branch);
        const to = n && n.kind === 'level' ? { lv: lv + 1, evo } : n && n.kind === 'evolve' ? { lv, evo: evo + 1 } : null, name = T.names[evo >= 2 ? (u.branch === 'B' ? 3 : 2) : evo], choose = n && n.kind === 'evolve' && n.level === 2;
        const skill = (k, on, label) => `<li class="${on ? 'on' : ''}">${icon(on ? 'star' : 'lock', 18, on ? 'so-gold' : '')}<span><b>${T[k].title}</b>${T[k].desc}</span>${label ? `<em>${label}</em>` : ''}</li>`;
        open = { type: 'unit', id };
        const top = keepScroll ? document.getElementById('soSheet').scrollTop : 0;
        const buy = !n ? (u ? `<p class="so-full">${icon('star', 18, 'so-gold')}${u.test ? 'ตัวทดสอบ /m' : 'เต็มแล้ว'}</p>` : `<p class="so-full">${icon('lock', 18)}ได้เมื่อผ่านด่าน ${P.UNLOCK[id].stage}</p>`)
            : choose ? `<div class="so-branches">${['A', 'B'].map((k, i) => `<button type="button" data-go="buy" data-kind="evolve" data-id="${id}" data-level="2" data-branch="${k}" ${n.ok ? '' : 'aria-disabled="true"'}><img src="${A.cardUrl(id, k)}" alt=""><b>${T.names[2 + i]}</b><em>${T[k].desc}</em><span class="so-pay">${coin(n.price)}</span></button>`).join('')}</div>`
                : `<button type="button" class="so-btn so-btn--xl ${n.ok ? 'so-btn--primary' : 'is-short'}" data-go="buy" data-kind="${n.kind}" data-id="${id}" ${n.level ? `data-level="${n.level}"` : ''}>${n.kind === 'unit' ? 'รับเข้าทีม' : n.kind === 'evolve' ? 'วิวัฒนาการ' : 'อัปเกรด'}<span class="so-pay">${coin(n.price)}</span></button>`;
        UI.sheet(`<div class="so-sheethead"><h2><i class="so-el" data-el="${T.el}">${icon(T.el, 15)}</i>${name}</h2><span class="so-wallet">${icon('coin', 18, 'so-gold')}<b>${num(d.coins)}</b></span><button type="button" class="so-iconbtn" data-go="close" aria-label="ปิด">${icon('close', 22)}</button></div>
            <div class="so-unitcols"><div class="so-portrait" data-evo="${evo}"><canvas id="soBig" aria-hidden="true"></canvas>${u ? `<span class="so-lvtag">Lv ${lv}${to && to.lv > lv ? `${icon('march', 12)}${to.lv}` : ''}</span>${pips(lv, D.LEVEL_MAX)}` : ''}</div>
            <div class="so-unitinfo"><ul class="so-stats">${row('heart', 'เลือด', stat(T, lv, evo, 'hp'), to ? stat(T, to.lv, to.evo, 'hp') : undefined)}${row('sword', 'พลังตี', stat(T, lv, evo, 'atk'), to ? stat(T, to.lv, to.evo, 'atk') : undefined)}</ul>
            <ul class="so-skills">${skill('base', Boolean(u))}${skill('evo', evo >= 1, evo >= 1 ? '' : 'Lv ' + D.EVO1_LEVEL)}${D.CASTS && D.CASTS[id] ? `<li class="on so-castrow">${icon('combo', 18)}<span><b>${D.CASTS[id].title}</b>${D.CASTS[id].desc}${D.CAST_GOLD.hint ? `<small>${icon('star', 13, 'so-gold')}${D.CAST_GOLD.hint[D.CASTS[id].use]}</small>` : ''}</span><em>กดเอง</em></li>` : ''}${evo >= 2 ? skill(u.branch, true) : choose ? '' : `<li>${icon('lock', 18)}<span><b>เลือกสาย</b>${T.A.title} หรือ ${T.B.title}</span><em>Lv ${D.EVO2_LEVEL}</em></li>`}</ul></div></div>
            ${buy}
            <div class="so-btnrow">${u ? (inDeck ? (d.deck.length > 1 ? `<button type="button" class="so-btn so-btn--tonal" data-go="unequip" data-id="${id}">เอาออกจากทีม</button>` : '') : `<button type="button" class="so-btn so-btn--tonal" data-go="equip" data-id="${id}">${icon('paw', 20)}ใส่ทีม</button>`) : ''}${u && evo >= 2 ? `<button type="button" class="so-btn so-btn--tonal" data-go="buy" data-kind="branch" data-id="${id}" data-branch="${u.branch === 'A' ? 'B' : 'A'}">เปลี่ยนเป็น ${T.names[u.branch === 'A' ? 3 : 2]}<span class="so-pay">${coin(D.BRANCH_SWAP_PRICE)}</span></button>` : ''}</div>`,
        { cls: 'so-sheet--unit', onClose: () => { open = null; } });
        document.getElementById('soSheet').scrollTop = top; show(document.getElementById('soBig'), drawUnit(id, look));
    }
    function swapSheet(id) {
        const d = St.data(); open = { type: 'swap', id };
        UI.sheet(`<div class="so-sheethead"><h2>เปลี่ยนกับใคร</h2><button type="button" class="so-iconbtn" data-go="close" aria-label="ปิด">${icon('close', 22)}</button></div><div class="so-swapnew"><img src="${lookU(d, id)}" alt=""><b>${D.UNITS[id].title}</b></div><div class="so-deck">${d.deck.map(x => `<button type="button" class="so-unit" data-go="swap" data-id="${id}" data-out="${x}" aria-label="แทน ${D.UNITS[x].title}"><i class="so-el" data-el="${D.UNITS[x].el}">${icon(D.UNITS[x].el, 13)}</i><img src="${lookU(d, x)}" alt=""><b>Lv ${d.units[x].lv}</b></button>`).join('')}</div>`, { onClose: () => { open = null; } });
    }
    /** ชื่อคอมโบที่สองจานนี้ทำด้วยกันได้ */
    function mix(a, b) { const s = [D.DISHES[a].status, D.DISHES[b].status], c = Object.keys(D.COMBOS).find(k => D.COMBOS[k].mix.every(x => s.indexOf(x) >= 0)); return c ? D.COMBOS[c].title : null; }
    UI.mix = mix;
    function pickSheet(kind) {
        const d = St.data(), dish = kind !== 'ability', other = kind === 'dish' ? d.dish2 : d.dish, mate = id => dish && other && id !== other ? mix(id, other) : null, ids = dish ? D.DISH_IDS : D.ABILITY_IDS, T = dish ? D.DISHES : D.ABILITIES, ok = dish ? P.dishUnlocked : P.abilityUnlocked; open = { type: 'pick', id: kind };
        UI.sheet(`<div class="so-sheethead"><h2>${kind === 'dish' ? 'กระสุน' : dish ? 'กระสุนสำรอง' : 'ท่าไม้ตาย'}</h2><button type="button" class="so-iconbtn" data-go="close" aria-label="ปิด">${icon('close', 22)}</button></div><div class="so-picks">${ids.map(id => `<button type="button" data-go="pick" data-kind="${kind}" data-id="${id}" aria-pressed="${d[kind] === id}" class="${ok(d, id) ? '' : 'is-locked'}" ${dish ? `style="--dish:${A.DISH_COLOR[id]}"` : ''}><i>${icon(id, 30)}</i><span><b>${T[id].title}${mate(id) ? `<span class="so-mate">${icon('combo', 12)}${mate(id)}</span>` : ''}</b><em>${ok(d, id) ? T[id].desc : `ผ่านครบ ${T[id].unlock} ด่าน`}</em></span>${dish && ok(d, id) ? pips(d.dishes[id], D.DISH_LEVEL_MAX) : ok(d, id) ? '' : icon('lock', 20)}</button>`).join('')}</div>`, { onClose: () => { open = null; } });
    }

    // ---------- แท็บรถเข็น ----------
    let sel = { kind: 'part', id: 'wheel' };
    /** ผลรวมของอะไหล่ที่เลเวลนี้ */
    const PART = { wheel: ['heart', 'เลือดรถเข็น', n => `+${n * 10}%`], gas: ['coin', 'เงินเริ่มต้น', n => `+${n * D.PARTS.gas.step}`], sign: ['up', 'เงินเข้าเร็วขึ้น', n => `+${Math.round(n * D.PARTS.sign.step * 100)}%`], barrel: ['cannon', 'กระสุนเติมเร็วขึ้น', n => `+${Math.round(n * D.PARTS.barrel.step * 100)}%`], pan: ['sword', 'กระสุนแรงขึ้น', n => `+${Math.round(n * D.PARTS.pan.step * 100)}%`], bell: ['clock', 'ท่าไม้ตายเร็วขึ้น', n => `+${Math.round(n * D.PARTS.bell.step * 100)}%`] };
    const SPOT = { sign: [-34, -104], pan: [-44, -70], wheel: [-52, -18], barrel: [78, -98], bell: [40, -84], gas: [24, -40] }; // จุดบนรถเข็น (พิกัดภาพ)
    const SIDE = [['sign', 'pan', 'wheel'], ['barrel', 'bell', 'gas']];
    function cartTab(el, d) {
        const part = sel.kind === 'part', n = part ? nextPart(d, sel.id) : nextDish(d, sel.id), lv = part ? d.parts[sel.id] : d.dishes[sel.id], T = part ? D.PARTS[sel.id] : D.DISHES[sel.id], max = part ? D.PART_PRICES.length : D.DISH_LEVEL_MAX, locked = !part && !P.dishUnlocked(d, sel.id);
        const spot = id => { const m = nextPart(d, id); return `<button type="button" data-go="sel" data-kind="part" data-id="${id}" aria-pressed="${part && sel.id === id}" aria-label="${D.PARTS[id].title} เลเวล ${d.parts[id]}">${icon(id, 28)}${pips(d.parts[id], D.PART_PRICES.length)}${m && m.ok ? `<span class="so-upmark">${icon('up', 12)}</span>` : ''}</button>`; };
        const dmg = x => Math.round(D.DISHES[sel.id].dmg * (1 + (x - 1) * 0.12)), rad = x => `${100 + (x - 1) * 4}%`;
        const keep = el.querySelector('#soCartBig') && el.querySelector('.so-cartshow');
        const html = `<div class="so-side">${SIDE[0].map(spot).join('')}</div><div class="so-side">${SIDE[1].map(spot).join('')}</div>`;
        if (!keep) { el.innerHTML = `<div class="so-cartshow"><svg aria-hidden="true"></svg><canvas id="soCartBig" aria-hidden="true"></canvas><div class="so-sides"></div></div><div class="so-partinfo"></div><div class="so-dishrow" role="group" aria-label="สูตรจาน"></div>`; A.load('cart', 's0'); A.load('cannon', 'base'); }
        el.querySelector('.so-sides').innerHTML = html;
        if (!keep) show(el.querySelector('#soCartBig'), drawCart);
        el.querySelector('.so-partinfo').innerHTML = `<span class="so-partpic" ${part ? '' : `style="--dish:${A.DISH_COLOR[sel.id]}"`}>${icon(sel.id, 38)}</span><div><h2>${T.title}</h2>${pips(lv, max)}</div>
            <ul class="so-stats">${part ? row(PART[sel.id][0], PART[sel.id][1], PART[sel.id][2](lv), n ? PART[sel.id][2](lv + 1) : undefined) : locked ? `<li>${icon('lock', 20)}<span>ผ่านครบ ${T.unlock} ด่าน</span></li>` : row('sword', 'ความแรง', dmg(lv), n ? dmg(lv + 1) : undefined) + row('combo', 'วงระเบิด', rad(lv), n ? rad(lv + 1) : undefined)}</ul>
            ${n ? `<button type="button" class="so-btn so-btn--xl ${n.ok ? 'so-btn--primary' : 'is-short'}" data-go="buy" data-kind="${n.kind}" data-id="${sel.id}" data-level="${n.level}">อัปเกรด<span class="so-pay">${coin(n.price)}</span></button>` : locked ? '' : `<p class="so-full">${icon('star', 18, 'so-gold')}เต็มแล้ว</p>`}`;
        el.querySelector('.so-dishrow').innerHTML = D.DISH_IDS.map(id => { const ok = P.dishUnlocked(d, id), m = nextDish(d, id); return `<button type="button" data-go="sel" data-kind="dish" data-id="${id}" aria-pressed="${!part && sel.id === id}" aria-label="${D.DISHES[id].title}" class="${ok ? '' : 'is-locked'}" style="--dish:${A.DISH_COLOR[id]}">${icon(ok ? id : 'lock', 28)}${ok ? pips(d.dishes[id], D.DISH_LEVEL_MAX) : ''}${m && m.ok ? `<span class="so-upmark">${icon('up', 12)}</span>` : ''}</button>`; }).join('');
        wires(el);
    }
    /** เส้นโยงปุ่มกับชิ้นส่วนบนรถ */
    function wires(el) {
        const box = el.querySelector('.so-cartshow'), cv = el.querySelector('#soCartBig'), svg = box && box.querySelector('svg'); if (!svg || !box.clientWidth) return;
        const w = cv.clientWidth, h = cv.clientHeight, k = Math.min((h - 24) / 142, w / 168), x = cv.offsetLeft + w * 0.48, y = cv.offsetTop + h - 14; svg.setAttribute('viewBox', `0 0 ${box.clientWidth} ${box.clientHeight}`);
        const b = box.getBoundingClientRect();
        svg.innerHTML = [...box.querySelectorAll('.so-sides button')].map(q => { const r = q.getBoundingClientRect(), id = q.dataset.id, p = SPOT[id], left = SIDE[0].indexOf(id) >= 0, x1 = (left ? r.right : r.left) - b.left, y1 = r.top + r.height / 2 - b.top, x2 = x + p[0] * k, y2 = y + p[1] * k, on = q.getAttribute('aria-pressed') === 'true'; return `<path d="M${x1} ${y1}L${x2} ${y2}" class="${on ? 'on' : ''}"/><circle cx="${x2}" cy="${y2}" r="${on ? 7 : 4}" class="${on ? 'on' : ''}"/>`; }).join('');
    }
    window.addEventListener('resize', () => { const el = document.getElementById('soTab-cart'); if (el) wires(el); });

    // ---------- ปุ่ม ----------
    const flash = sel2 => { const e = document.querySelector(sel2); if (e) { e.classList.remove('is-up'); void e.offsetWidth; e.classList.add('is-up'); } };
    function redraw() { if (open && open.type === 'unit') unitSheet(open.id, true); }
    const deckTo = (deck, id) => send('/equip', { deck }, 'ui').then(ok => { if (ok) { if (id) unitSheet(id, true); else UI.closeSheet(); } });
    Object.assign(UI.actions, {
        unit: (b, x) => unitSheet(x.id), deck: () => { UI.closeSheet(true); UI.go('crew'); }, crew: () => { const to = UI.canUpgrade(St.data()) || 'crew'; UI.home(false); UI.go(to); },
        async buy(b, x) {
            const d = St.data(), price = x.kind === 'branch' ? (d.units[x.id].test ? 0 : D.BRANCH_SWAP_PRICE) : (x.kind === 'part' ? nextPart(d, x.id) : x.kind === 'dish' ? nextDish(d, x.id) : nextUnit(d, x.id) || {}).price;
            if (price > d.coins) { Snd.play('no'); UI.snack(`ขาดอีก ${num(price - d.coins)} เหรียญ`); return; }
            const ok = await send('/buy', { kind: x.kind, id: x.id, level: x.level ? Number(x.level) : undefined, branch: x.branch }, x.kind === 'evolve' ? 'ability' : 'up');
            if (!ok) { redraw(); return; }
            if (x.kind === 'part' || x.kind === 'dish') flash('.so-partpic'); else { unitSheet(x.id, true); flash('.so-portrait'); if (x.kind === 'evolve' || x.kind === 'unit') Snd.cue('tada'); }
        },
        equip(b, x) { const deck = St.data().deck; if (deck.length < D.DECK_SIZE) deckTo(deck.concat(x.id), x.id); else swapSheet(x.id); },
        unequip(b, x) { deckTo(St.data().deck.filter(i => i !== x.id), x.id); },
        swap(b, x) { deckTo(St.data().deck.map(i => i === x.out ? x.id : i)); },
        pickdish: () => pickSheet('dish'), pickdish2: () => { if (!St.data().dish2) { Snd.play('no'); UI.snack(`ผ่าน ${D.DISHES.ice.unlock} ด่านก่อน`); return; } pickSheet('dish2'); }, pickability: () => pickSheet('ability'),
        pick(b, x) { if (b.classList.contains('is-locked')) { Snd.play('no'); return; } send('/equip', { [x.kind]: x.id }, 'ui').then(ok => { if (ok) UI.closeSheet(); }); },
        sel(b, x) { sel = { kind: x.kind, id: x.id }; UI.render(); }
    });
    UI.editDeck = true;
    UI.tab({ id: 'crew', title: 'ทีม', icon: 'paw', render: crewTab, dot: () => crewReady(St.data()) });
    UI.tab({ id: 'cart', title: 'รถเข็น', icon: 'cart', render: cartTab, dot: () => cartReady(St.data()) });
})();

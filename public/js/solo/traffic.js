/** สี่แยกวุ่นวาย — หน้าหลักของเกม: แผนที่ย่าน, ไม่รู้จบ, รายวัน, ร้าน, รางวัล และหน้าต่างผลลัพธ์ */
document.addEventListener('DOMContentLoaded', function () {
    'use strict';
    const C = window.TrafficCore, D = window.TrafficDefs, L = window.TrafficLevels, P = window.TrafficProgress, A = window.TrafficArt, City = window.TrafficCity, Store = window.TrafficStore, Snd = window.TrafficSound, Play = window.TrafficPlay;
    const $ = id => document.getElementById(id);
    const BOOT = window.TRAFFIC_BOOT || {};
    const esc = t => String(t == null ? '' : t).replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));
    const num = n => Number(n || 0).toLocaleString('en-US');
    const clock = s => Math.floor(s / 60) + ':' + String(Math.floor(s % 60)).padStart(2, '0');
    const coin = '<span class="tf-coin" aria-hidden="true"></span>';
    const starRow = n => `<span class="tf-stars" role="img" aria-label="${n} ดาว">${[0, 1, 2].map(i => `<i class="${i < n ? 'on' : ''}">★</i>`).join('')}</span>`;
    const UNIT = { clear: 'คัน', survive: '', ambulances: 'คัน', parades: 'ขบวน', chases: 'ครั้ง', trains: 'ขบวน', boats: 'ลำ', peds: 'คน', platoons: 'ชุด', waves: 'ครั้ง', buses: 'คัน', delivery: 'คัน', taps: 'ครั้ง', time: 'วิ', combo: '', score: '', hearts: '' };
    const goalText = x => Play.GOAL[x.type][1] + (['survive', 'hearts', 'nocrash', 'calm', 'notools'].indexOf(x.type) >= 0 ? '' : ` ${num(x.n)} ${UNIT[x.type] || ''}`);
    const CITY_ICON = { river: 'event_boat', rail: 'event_train', ring: 'ui_signal', walk: 'event_pedestrians' };
    const MOD_ICON = { wet: 'event_rain', owl: 'event_night', busday: 'perk_bus_bonus', bikes: 'perk_moto_bonus', hurry: 'perk_fast_cars', heavy: 'event_roadworks', newbie: 'perk_safe_junction', tuk: 'perk_taxi_bonus', slowlight: 'perk_slow_time', sunny: 'perk_patience' };
    const ACH_ICON = { first: 'ui_signal', town1: 'event_train', town2: 'event_night', town3: 'event_flood', town4: 'event_parade', town5: 'perk_champion', stars60: 'ui_star', stars120: 'ui_star', combo25: 'perk_combo', combo50: 'perk_combo', wave10: 'tool_greenwave', wave200: 'tool_greenwave', saver: 'event_ambulance', sheriff: 'event_police', festival: 'event_parade', station: 'event_train', captain: 'event_boat', walker: 'event_pedestrians', electric: 'event_powercut', busfan: 'perk_bus_bonus', thousand: 'perk_safe_junction', tenk: 'event_rushhour', survivor5: 'ui_clock', survivor10: 'perk_long_green', score30k: 'ui_trophy', perks: 'perk_luck', streak7: 'perk_turbo', pure: 'tool_officer', maxed: 'perk_repair' };
    const TABS = [['map', 'ui_signal', 'ด่าน'], ['endless', 'perk_turbo', 'ไม่รู้จบ'], ['daily', 'ui_trophy', 'รายวัน'], ['shop', 'perk_coins', 'ร้าน'], ['awards', 'ui_star', 'รางวัล']];
    const MONTHS = ['ม.ค.', 'ก.พ.', 'มี.ค.', 'เม.ย.', 'พ.ค.', 'มิ.ย.', 'ก.ค.', 'ส.ค.', 'ก.ย.', 'ต.ค.', 'พ.ย.', 'ธ.ค.'];
    const dateThai = d => { const [, m, day] = d.split('-').map(Number); return `${day} ${MONTHS[m - 1]}`; };
    const FREE_TOOLS = D.TOOL_IDS;
    let tab = 'map', play = null, hubHooks = [];

    // ---------- แผ่น / แจ้งเตือน ----------
    let onClose = null, sticky = false, backTo = null;
    function sheet(html, o) {
        o = o || {};
        if ($('tfScrim').hidden) backTo = document.activeElement;
        onClose = o.onClose || null; sticky = Boolean(o.sticky);
        const el = $('tfSheet');
        el.className = 'tf-sheet ' + (o.cls || ''); el.innerHTML = html; $('tfScrim').hidden = false; el.scrollTop = 0;
        const h = el.querySelector('h2'); if (h) { h.id = 'tfSheetTitle'; el.setAttribute('aria-labelledby', 'tfSheetTitle'); }
        el.focus({ preventScroll: true });
        return el;
    }
    function close(silent) { if ($('tfScrim').hidden) return; $('tfScrim').hidden = true; $('tfSheet').innerHTML = ''; const fn = onClose; onClose = null; if (fn && !silent) fn(); if (backTo && backTo.isConnected) backTo.focus({ preventScroll: true }); }
    $('tfScrim').addEventListener('pointerdown', e => { if (e.target === $('tfScrim') && !sticky) close(); });
    document.addEventListener('keydown', e => {
        if ($('tfScrim').hidden) return;
        if (e.key === 'Escape' && !sticky) { e.preventDefault(); e.stopImmediatePropagation(); close(); return; }
        if (e.key === 'Tab') { const list = Array.from($('tfSheet').querySelectorAll('button:not(:disabled),a[href],select')); if (!list.length) return; const i = list.indexOf(document.activeElement); if (e.shiftKey ? i <= 0 : i === list.length - 1 || i < 0) { e.preventDefault(); list[e.shiftKey ? list.length - 1 : 0].focus(); } }
    }, true);
    let snackTimer = 0;
    function snack(text) { const el = $('tfSnack'); el.textContent = text; el.classList.add('is-on'); clearTimeout(snackTimer); snackTimer = setTimeout(() => el.classList.remove('is-on'), 2600); }

    // ---------- เครื่องมือที่พก ----------
    const toolsFor = mode => { const d = Store.data(); return mode === 'campaign' ? d.equipped.filter(id => P.toolUnlocked(d, id)) : Store.prefs.tools.filter(id => D.TOOLS[id]).slice(0, D.MAX_EQUIPPED); };
    function loadout(mode) {
        const d = Store.data(), on = toolsFor(mode);
        return `<div class="tf-load" data-load="${mode}"><div class="tf-load-head"><b>เครื่องมือ</b><span>${on.length}/${D.MAX_EQUIPPED}</span></div><div class="tf-load-row">${D.TOOL_IDS.map(id => {
            const t = D.TOOLS[id], open = mode !== 'campaign' || P.toolUnlocked(d, id), sel = on.indexOf(id) >= 0;
            return `<button type="button" class="tf-loadbtn${sel ? ' is-on' : ''}" data-equip="${id}" aria-pressed="${sel}" ${open ? '' : 'disabled'} aria-label="${t.title}: ${open ? t.desc : 'ผ่าน ' + t.unlock + ' ด่านเพื่อปลดล็อก'}">${A.icon(A.TOOL_ICON[id], 42)}<small>${open ? t.title : `<i class="tf-lock"></i>${t.unlock} ด่าน`}</small></button>`;
        }).join('')}</div></div>`;
    }
    async function toggleTool(mode, id) {
        const on = toolsFor(mode), i = on.indexOf(id);
        if (i >= 0) on.splice(i, 1); else { if (on.length >= D.MAX_EQUIPPED) on.shift(); on.push(id); }
        Snd.play('ui');
        if (mode === 'campaign') { const p = Store.shop('/equip', { tools: on }); Store.data().equipped = on.slice(); repaintLoad(mode); const r = await p; if (!r.ok) snack(r.error); }
        else { Store.prefs.tools = on; Store.savePrefs(); }
        repaintLoad(mode);
    }
    function repaintLoad(mode) { document.querySelectorAll(`[data-load="${mode}"]`).forEach(el => { const t = document.createElement('div'); t.innerHTML = loadout(mode); el.replaceWith(t.firstChild); }); }

    // ---------- แท็บ ----------
    function nav() {
        $('tfNav').innerHTML = TABS.map(t => `<button type="button" role="tab" id="tfNav-${t[0]}" data-tab="${t[0]}" aria-controls="tfTab-${t[0]}" aria-selected="${t[0] === tab}">${A.icon(t[1], 30)}<span>${t[2]}</span></button>`).join('');
    }
    function showTab(id) {
        tab = id;
        TABS.forEach(t => { $('tfTab-' + t[0]).hidden = t[0] !== id; $('tfNav-' + t[0]).setAttribute('aria-selected', String(t[0] === id)); });
        renderTab(); window.scrollTo(0, 0);
        if (id === 'map') scrollToCurrent();
        if (id === 'endless' || id === 'daily') loadBoard(id);
    }
    function renderTop() {
        const d = Store.data(), n = Store.pending();
        $('tfStars').innerHTML = `<i class="tf-star">★</i>${d.totalStars}`; $('tfCoins').innerHTML = coin + num(d.coins);
        $('tfPending').hidden = !n; if (n) $('tfPending').textContent = Store.rankedPending() && Store.sendBy() ? sendByText() : Store.copied ? `มี ${n} ผลรอส่ง จะบันทึกให้อัตโนมัติ` : `มี ${n} ผลรอส่ง อย่าเพิ่งปิดหน้านี้ ผลจะหาย`;
    }
    /** รอบจัดอันดับยังส่งไม่ได้: บอกเส้นตายตรงๆ */
    function sendByText() {
        const by = Store.sendBy(), t = new Date(by);
        if (Date.now() > by) return 'เลยเวลาส่งคะแนนจัดอันดับแล้ว นับได้เท่าที่เซิร์ฟเวอร์เก็บไว้ล่าสุด';
        return `ยังส่งคะแนนจัดอันดับไม่ได้ ต้องถึงก่อน ${t.getHours()}:${String(t.getMinutes()).padStart(2, '0')} น. ${Store.copied ? 'เปิดหน้านี้ไว้ กำลังลองใหม่ให้' : 'อย่าเพิ่งปิดหน้านี้ ผลจะหาย'}`;
    }
    function renderTab() { renderTop(); ({ map: renderMap, endless: renderEndless, daily: renderDaily, shop: renderShop, awards: renderAwards })[tab](); hubHooks.forEach(fn => fn()); }

    // ---------- แผนที่ย่าน ----------
    const unlocked = id => P.isUnlocked(Store.data(), id) || Boolean(window.TrafficUI && Store.data().debugUnlock && document.querySelector('.tf-m'));
    function currentLevel() { const d = Store.data(); return L.LEVELS.find(l => P.isUnlocked(d, l.id) && !(d.levels[l.id] && d.levels[l.id].wins)) || null; }
    const spot = (i, w) => { const pad = 46, step = (w - pad * 2) / 3, row = i > 3, c = row ? 7 - i : i; return [pad + c * step, (row ? 206 : 88) + HEAD]; };
    const HEAD = 74, PLACE = { 1: ['#c92a20', '#7f9fe6'], 2: ['#4a1fb0', '#33247f'], 3: ['#0b62d0', '#86b6f7'], 4: ['#c9207c', '#e79acb'], 5: ['#2338a8', '#6484ea'] }; // [สีป้ายย่าน, สีพื้น]
    function renderMap() {
        const d = Store.data(), el = $('tfTab-map'), w = Math.min(el.clientWidth || 360, 640), cur = currentLevel();
        el.innerHTML = L.DISTRICTS.map(x => {
            const levels = L.LEVELS.filter(l => l.district === x.id), stars = levels.reduce((s, l) => s + ((d.levels[l.id] || {}).stars || 0), 0), open = d.totalStars >= x.need || unlocked(levels[0].id);
            return `<article class="tf-district${open ? '' : ' is-locked'}" data-district="${x.id}" style="--place:${PLACE[x.id][0]}"><div class="tf-road"><canvas aria-hidden="true"></canvas>
                <div class="tf-district-head"><h2>${x.title}</h2>${open ? `<span class="tf-chip"><i class="tf-star">★</i>${stars}/24</span>` : `<span class="tf-chip" aria-label="ปลดล็อกเมื่อมี ${x.need} ดาว"><i class="tf-lock"></i><i class="tf-star">★</i>${d.totalStars}/${x.need}</span>`}</div>${levels.map((l, i) => {
                const p = spot(i, w), s = d.levels[l.id] || {}, ok = unlocked(l.id), now = cur && cur.id === l.id;
                return `<button type="button" class="tf-lv${l.boss ? ' is-boss' : ''}${ok ? '' : ' is-locked'}${s.wins ? ' is-done' : ''}${now ? ' is-now' : ''}" style="left:${(p[0] / w * 100).toFixed(2)}%;top:${p[1]}px" data-level="${l.id}" aria-label="ด่าน ${l.id} ${l.name}${ok ? `, ${s.stars || 0} ดาว` : ', ยังล็อก'}"><b>${i + 1}</b>${ok ? starRow(s.stars || 0) : '<span class="tf-lvlock"><i class="tf-lock"></i></span>'}</button>`;
            }).join('')}</div></article>`;
        }).join('') + `<a class="tf-btn tf-btn--text" href="/how-to-play#traffic">ดูวิธีเล่นทั้งหมด</a>
            ${cur ? `<div class="tf-cta"><button type="button" class="tf-btn tf-btn--primary tf-btn--xl" data-level="${cur.id}"><span>${d.levelsWon ? 'เล่นต่อ' : 'เริ่มเล่น'}</span><small>${cur.id} ${esc(cur.name)}</small></button></div>` : ''}`;
        const draw = x => { const c = x.querySelector('canvas'); if (!c.dataset.done) { c.dataset.done = '1'; paintDistrict(c, Number(x.dataset.district), w); } };
        const cards = Array.from(el.querySelectorAll('.tf-district'));
        if (window.IntersectionObserver) { const io = new IntersectionObserver(list => list.forEach(e => { if (e.isIntersecting) { io.unobserve(e.target); draw(e.target); } }), { rootMargin: '250px' }); cards.forEach(x => io.observe(x)); } else cards.forEach(draw);
    }
    function scrollToCurrent() { const c = currentLevel(); if (!c || c.district === 1) return; const el = document.querySelector(`[data-district="${c.district}"]`); if (el) window.scrollTo(0, el.offsetTop - 70); }
    function paintDistrict(canvas, id, w) {
        const H = 270 + HEAD, k = Math.min(window.devicePixelRatio || 1, 2), x = canvas.getContext('2d');
        canvas.width = w * k; canvas.height = H * k; x.setTransform(k, 0, 0, k, 0, 0); x.imageSmoothingQuality = 'high';
        const m = 7.6, t = 8 * m, mid = 147 + HEAD;
        for (let i = 0; i < w; i += t - 0.3) for (let j = 0; j < H; j += t - 0.3) A.draw(x, 'ground_pavement', i + t / 2, j + t / 2, m);
        x.globalCompositeOperation = 'multiply'; x.fillStyle = PLACE[id][1]; x.fillRect(0, 0, w, H); x.globalCompositeOperation = 'source-over';
        const set = { 1: ['d1_shophouse_a', 'd1_flat', 'd1_house', 'd1_shophouse_b'], 2: ['d2_glass', 'd2_club', 'd2_tower_a', 'd2_club'], 3: ['d3_house', 'd3_warehouse_a', 'd3_market', 'd3_warehouse_b'], 4: ['d4_shophouse', 'd3_market', 'd4_hotel', 'd4_shophouse'], 5: ['d5_tower_a', 'd5_tower_c', 'd5_tower_b', 'd2_glass'] }[id];
        const tree = { 1: 'tree_a', 2: 'tree_purple', 3: 'palm', 4: 'tree_pink', 5: 'tree_yellow' }[id];
        let q = 0;
        for (let cx = 26; cx < w + 24; cx += 57) { A.draw(x, set[q++ % 4], cx, HEAD + 22, m); A.draw(x, (q % 3) ? set[q % 4] : tree, cx + 4, mid, (q % 3) ? m : 12); if (id !== 3) A.draw(x, q % 4 === 2 ? tree : set[(q + 1) % 4], cx, HEAD + 266, q % 4 === 2 ? 12 : m); }
        if (id === 3) { for (let i = 0; i < w; i += t - 0.3) A.draw(x, 'river_straight', i + t / 2, HEAD + 254, m); A.draw(x, 'boat_barge', w * 0.3, HEAD + 254, m, Math.PI / 2); A.draw(x, 'boat_longtail', w * 0.74, HEAD + 254, m, Math.PI / 2); }
        if (id === 1) A.draw(x, 'station', w * 0.58, mid, m); if (id === 2) A.draw(x, 'stadium', w * 0.5, mid, 4.8); if (id === 5) A.draw(x, 'mall', w * 0.42, mid, m); if (id === 4) A.draw(x, 'd4_temple', w * 0.5, mid, 10);
        // แถบหัวย่าน: ของเด่นของย่านเรียงขวา ไล่สีย่านมาทางซ้ายให้อ่านชื่อได้
        const show = { 1: ['d1_shophouse_a', 'd1_house', 'd1_shophouse_b'], 2: ['d2_club', 'stadium', 'd2_glass'], 3: ['d3_market', 'd3_house', 'd3_warehouse_a'], 4: ['tree_pink', 'd4_temple', 'd4_shophouse'], 5: ['d5_tower_a', 'd5_tower_b', 'd5_tower_c'] }[id];
        x.fillStyle = PLACE[id][0]; x.fillRect(0, 0, w, HEAD);
        x.save(); x.beginPath(); x.rect(0, 0, w, HEAD); x.clip();
        show.forEach((n, i) => A.draw(x, n, w - 34 - (2 - i) * 74, HEAD / 2 + 4, n === 'stadium' ? 5.4 : n === 'tree_pink' ? 17 : 10.4));
        const fade = x.createLinearGradient(w * 0.3, 0, w, 0); fade.addColorStop(0, PLACE[id][0]); fade.addColorStop(0.25, PLACE[id][0] + 'd0'); fade.addColorStop(1, PLACE[id][0] + '10'); x.fillStyle = fade; x.fillRect(0, 0, w, HEAD); x.restore();
        const a = spot(0, w), b = spot(3, w), c = spot(4, w), e = spot(7, w), r = 59;
        const path = () => { x.beginPath(); x.moveTo(-20, a[1]); x.lineTo(b[0] - 14, b[1]); x.arc(b[0] - 14, b[1] + r, r, -Math.PI / 2, Math.PI / 2); x.lineTo(id < 5 ? e[0] : e[0], e[1]); x.lineTo(-20, e[1]); };
        x.lineJoin = 'round';
        [[44, '#66728f'], [42, '#f4f6fb'], [36, '#454f68']].forEach(p => { x.lineWidth = p[0]; x.strokeStyle = p[1]; path(); x.stroke(); });
        x.lineWidth = 1.6; x.strokeStyle = '#ffc928'; x.setLineDash([9, 8]); path(); x.stroke(); x.setLineDash([]);
        const cars = { 1: ['car_red', 'tuktuk_blue'], 2: ['bus_blue', 'taxi_pink'], 3: ['truck_orange', 'songthaew_red'], 4: ['parade_lead', 'icecream'], 5: ['ambulance', 'police'] }[id], step = b[0] - spot(2, w)[0];
        A.draw(x, cars[0], a[0] + step * 1.5, a[1] - 9, 7, Math.PI / 2); A.draw(x, cars[1], a[0] + step * 1.5, e[1] + 9, 7, -Math.PI / 2);
        if (id === 2) { x.fillStyle = 'rgba(13,12,66,0.42)'; x.fillRect(0, HEAD, w, H - HEAD); x.globalCompositeOperation = 'lighter'; for (let i = 0; i < 8; i++) { const s = spot(i, w); A.draw(x, 'fx_glow_white', s[0], s[1], 34); } x.globalCompositeOperation = 'source-over'; }
    }

    // ---------- ใบด่าน ----------
    function openLevel(id) {
        const l = L.getLevel(id), d = Store.data(), s = d.levels[id] || {};
        if (!unlocked(id)) { const x = L.DISTRICTS[l.district - 1]; snack(d.totalStars < x.need ? `ต้องมี ${x.need} ดาวก่อน` : 'ผ่านด่านก่อนหน้านี้ก่อน'); return; }
        const keys = (Play.TEACH[l.teach] || [l.teach]).filter(k => Play.CARD[k]);
        const el = sheet(`<div class="tf-lvart"><canvas width="720" height="340" aria-hidden="true"></canvas><span class="tf-lvno">${id}</span>${l.boss ? '<span class="tf-bosstag">บอส</span>' : ''}<button type="button" class="tf-iconbtn tf-x" data-act="close" aria-label="ปิด">✕</button></div>
            <h2>${esc(l.name)}</h2>
            <div class="tf-new">${keys.map(k => `<span>${A.icon(Play.CARD[k][0], 34)}<b>${Play.CARD[k][1]}</b></span>`).join('')}</div>
            <ul class="tf-goallist">${[l.goal].concat(l.stars).map((g, i) => `<li><i class="tf-star${(s.stars || 0) > i ? '' : ' off'}">★</i>${A.icon(Play.GOAL[g.type][0], 30)}<span>${goalText(g)}</span></li>`).join('')}</ul>
            ${loadout('campaign')}
            <button type="button" class="tf-btn tf-btn--primary tf-btn--xl" data-act="play" data-id="${id}">เล่น</button>`, { cls: 'is-level' });
        requestAnimationFrame(() => { const c = el.querySelector('canvas'); if (c) City.thumb(c, l, d.skin); });
    }
    const newSeed = () => Store.id('s');
    function startLevel(id) {
        const d = Store.data(); close(true);
        play.start({ mode: 'campaign', levelId: id, seed: newSeed(), tools: toolsFor('campaign'), toolLevels: d.tools, skin: d.skin });
    }

    // ---------- อันดับ ----------
    const boards = {};
    function boardHtml(kind) {
        const list = boards[kind];
        if (!list) return '<li class="tf-empty">กำลังโหลด…</li>';
        if (list === 'error') return '<li class="tf-empty">โหลดอันดับไม่ได้ ลองใหม่ภายหลัง</li>';
        if (!list.length) return '<li class="tf-empty">ยังไม่มีใครติดอันดับ คุณเป็นคนแรกได้เลย</li>';
        return list.map(e => `<li class="${e.playerId === BOOT.playerId ? 'is-me' : ''}"><b class="tf-rank r${e.rank}">${e.rank}</b><span class="tf-ava">${window.PlayerAvatar ? window.PlayerAvatar.renderContent(e, { size: 30, emojiHtml: esc(e.avatar || '👤') }) : esc(e.avatar || '👤')}</span><span class="tf-name">${esc(e.playerName)}</span><span class="tf-pts">${esc(e.label)}</span></li>`).join('');
    }
    async function loadBoard(kind) {
        try { boards[kind] = await Store.board(kind); } catch (e) { if (!Array.isArray(boards[kind])) boards[kind] = 'error'; }
        const el = $('tfBoard-' + kind); if (el) el.innerHTML = boardHtml(kind);
    }

    // ---------- ไม่รู้จบ ----------
    function renderEndless() {
        const d = Store.data(), e = d.endless;
        $('tfTab-endless').innerHTML = `<article class="tf-hero"><canvas width="800" height="460" aria-hidden="true"></canvas><div class="tf-hero-text"><h2>ไม่รู้จบ</h2><p>เมืองโตขึ้นเรื่อยๆ เลือกเพิร์กทุก 45 วินาที</p></div></article>
            <div class="tf-stats"><div><b>${num(e.best)}</b><span>คะแนนสูงสุด</span></div><div><b>${clock(e.bestTicks / C.HZ)}</b><span>อยู่ได้นานสุด</span></div><div><b>${e.plays ? e.bestStage + 1 : 0}/6</b><span>เมืองใหญ่สุด</span></div></div>
            ${loadout('free')}
            <button type="button" class="tf-btn tf-btn--primary tf-btn--xl" data-act="endless">เริ่มเมืองใหม่</button>
            <section class="tf-box"><h3>อันดับไม่รู้จบ</h3><p class="tf-note">ใช้เครื่องมือเลเวลเริ่มต้นเท่ากันทุกคน</p><ol class="tf-board" id="tfBoard-endless">${boardHtml('endless')}</ol></section>`;
        const c = $('tfTab-endless').querySelector('canvas'); requestAnimationFrame(() => City.thumb(c, L.endlessLevel('x', 0), d.skin, 4, 1.15));
    }
    function startEndless() { close(true); play.start({ mode: 'endless', seed: newSeed(), tools: toolsFor('free'), skin: Store.data().skin }); }

    // ---------- รายวัน ----------
    const hhmm = t => { const d = new Date(t); return `${d.getHours()}:${String(d.getMinutes()).padStart(2, '0')}`; };
    /** "หลัง 14:21 น." ปัดขึ้นเป็นนาทีถัดไป: ไม่บอกเวลาที่เร็วกว่าจริง */
    const closesText = ms => `ไม่อย่างนั้นระบบนับให้เองหลัง ${hhmm(Math.ceil(Store.closeClock(ms) / 60000) * 60000)} น.`;
    /** ทำไมวันนั้นได้ 0 */
    const zeroText = x => (x.late ? 'คะแนนส่งถึงช้าเกินเวลา จึงไม่เข้าอันดับ' : x.empty ? 'รอบหลุดก่อนเก็บคะแนนครั้งแรก เลยไม่มีคะแนนให้นับ' : x.broken ? 'ตรวจคะแนนที่เก็บไว้ไม่ผ่าน จึงนับให้ไม่ได้' : 'รอบปิดไปแล้วเพราะออกกลางคัน');
    /** กลับมาวันใหม่: บอกครั้งเดียวว่ารอบก่อนที่หลุดไปนับเท่าไร */
    function tellLast() {
        const x = Store.lastDaily, i = Store.daily;
        if (!ready || !i || !x || x.told || !(x.cut || x.abandoned) || x.date >= i.date || $('tfHub').hidden || !$('tfScrim').hidden) return;
        const day = x.date === P.shiftDate(i.date, -1) ? 'เมื่อวาน' : `วันที่ ${dateThai(x.date)}`;
        sheet(`<div class="tf-bigicon">${A.icon(x.cut ? 'ui_trophy' : 'event_powercut', 84)}</div><h2>รอบ${day}${x.cut ? 'หลุดกลางทาง' : 'ไม่ได้คะแนน'}</h2>
            ${x.cut ? `<div class="tf-bigscore">${num(x.score)}</div><p class="tf-sub">นับถึงนาที ${clock(x.ticks / C.HZ)} เท่าที่เก็บไว้ได้</p>` : `<p class="tf-sub">${zeroText(x)}</p>`}
            <button type="button" class="tf-btn tf-btn--primary tf-btn--xl" data-act="close">รับทราบ</button>`, { cls: 'is-center', onClose: Store.told });
    }
    function renderDaily() {
        const i = Store.daily, el = $('tfTab-daily');
        if (!i) { el.innerHTML = '<p class="tf-empty">กำลังโหลดด่านวันนี้…</p>'; return; }
        const mods = i.modifiers || [], done = i.result || (dailyClosed() ? Store.data().daily.last : null), saved = !done && i.started && i.savedTicks > 0, used = i.started && !done && Store.startState() !== 'open';
        el.innerHTML = `<article class="tf-hero is-daily"><canvas width="800" height="460" aria-hidden="true"></canvas><div class="tf-hero-text"><h2>รายวัน ${dateThai(i.date)}</h2><p>เมืองเดียวกันทุกคน แข่งกันวันละรอบเดียว</p></div>${i.streak ? `<span class="tf-streak">${A.icon('perk_combo', 26)}${i.streak} วันติด</span>` : ''}</article>
            ${mods.length ? `<div class="tf-mods">${mods.map(m => `<div>${A.icon(MOD_ICON[m] || 'perk_luck', 42)}<b>${D.MODIFIERS[m] ? D.MODIFIERS[m].title : m}</b></div>`).join('')}</div>` : '<div class="tf-mods"><div>' + A.icon('perk_luck', 42) + '<b>กติกาลับ เปิดดูตอนเริ่ม</b></div></div>'}
            ${done && done.abandoned ? `<p class="tf-warnbox"><b>!</b><span>${zeroText(done)} ซ้อมต่อได้ไม่จำกัด</span></p>` : done ? `<div class="tf-dailydone"><span>คะแนนของคุณวันนี้</span><b>${num(done.score)}</b><small id="tfMyRank"></small>${done.cut ? `<span>รอบหลุดกลางทาง นับถึงนาที ${clock(done.ticks / C.HZ)}</span>` : ''}</div>` : saved ? `<p class="tf-warnbox"><b>!</b><span>รอบจัดอันดับค้างอยู่ <strong>เก็บคะแนนถึงนาที ${clock(i.savedTicks / C.HZ)} ไว้แล้ว</strong> ถ้ายังเล่นอยู่เครื่องอื่น กลับไปเล่นให้จบ ${closesText(i.closesInMs)}</span></p>` : used ? `<p class="tf-warnbox"><b>!</b><span>${i.canRestart ? 'มีรอบที่กดเริ่มไว้ แต่ยังไม่มีอะไรถึงเซิร์ฟเวอร์ ถ้าไม่ได้เล่นอยู่เครื่องอื่น เริ่มใหม่ได้' : 'มีรอบจัดอันดับเปิดอยู่ในแท็บหรือเครื่องอื่น กลับไปเล่นให้จบก่อน' + (i.savedTicks === 0 ? ' <strong>ยังไม่มีคะแนนเก็บไว้เลย</strong> ถ้ารอบนั้นหายไปแล้ว วันนี้จะได้ 0 คะแนน' : '')}</span></p>` : i.previous ? `<p class="tf-warnbox"><b>!</b><span>รอบเมื่อวานยังค้างอยู่ เก็บคะแนนถึงนาที ${clock(i.previous.savedTicks / C.HZ)} ไว้แล้ว ถ้ายังเล่นอยู่เครื่องอื่น กลับไปเล่นให้จบ ${closesText(i.previous.closesInMs)}</span></p>` : ''}
            ${loadout('free')}
            ${saved ? '<button type="button" class="tf-btn tf-btn--primary tf-btn--xl" data-act="daily-close">นับคะแนนที่เก็บไว้</button>' : (used && !i.canRestart) || done ? '<button type="button" class="tf-btn tf-btn--tonal tf-btn--xl" data-act="daily-practice">ซ้อมเมืองวันนี้</button>' : '<button type="button" class="tf-btn tf-btn--primary tf-btn--xl" data-act="daily">เล่นรอบจัดอันดับ</button>'}
            <section class="tf-box"><h3>อันดับวันนี้</h3><ol class="tf-board" id="tfBoard-daily">${boardHtml('daily')}</ol></section>`;
        if (done && i.result) Store.told(); // เห็นในหน้านี้แล้ว พรุ่งนี้ไม่ต้องบอกซ้ำ
        const kind = L.CITY_KINDS.indexOf(i.city), c = el.querySelector('canvas'); requestAnimationFrame(() => City.thumb(c, L.endlessLevel('x', kind < 0 ? 1 : kind), Store.data().skin, 4, 1.15));
    }
    function dailyClosed() { const i = Store.daily, last = Store.data().daily.last; return Boolean(i && (i.closed || i.result || (last && last.date === i.date))); }
    function warnDaily() {
        if (Store.daily && Store.daily.canRestart && !dailyClosed() && Store.startState() !== 'open') { // กดเริ่มไว้ที่อื่นแต่ไม่มีอะไรถึง server
            sheet(`<div class="tf-bigicon">${A.icon('ui_trophy', 84)}</div><h2>เริ่มรอบจัดอันดับใหม่ไหม</h2>
                <p class="tf-warnbox"><b>!</b><span>รอบที่กดเริ่มไว้ยังไม่มีอะไรถึงเซิร์ฟเวอร์ ถ้า<strong>กำลังเล่นอยู่เครื่องอื่น</strong> อย่าเริ่มใหม่ คะแนนเครื่องนั้นจะไม่นับ</span></p>
                <button type="button" class="tf-btn tf-btn--primary tf-btn--xl" data-act="daily-restart">เริ่มใหม่เลย</button><button type="button" class="tf-btn tf-btn--text" data-act="close">ยังก่อน</button>`, { cls: 'is-center' });
            return;
        }
        if (Store.daily && Store.daily.started && !dailyClosed() && Store.startState() !== 'open') { // รอบแรกยังค้างอยู่ (เครื่อง/แท็บอื่น) เริ่มใหม่ = ปิดรอบนั้น
            sheet(`<div class="tf-bigicon">${A.icon('event_powercut', 84)}</div><h2>มีรอบจัดอันดับค้างอยู่</h2>
                <p class="tf-warnbox"><b>!</b><span>ถ้าเริ่มตอนนี้ รอบนั้นจะ<strong>ปิดด้วย${Store.daily.savedTicks > 0 ? `คะแนนที่เก็บไว้ถึงนาที ${clock(Store.daily.savedTicks / C.HZ)}` : ' 0 คะแนน'}</strong> และรอบนี้เป็นการซ้อม ถ้ายังเล่นค้างในแท็บหรือเครื่องอื่น กลับไปเล่นให้จบก่อน</span></p>
                <button type="button" class="tf-btn tf-btn--primary tf-btn--xl" data-act="close">กลับก่อน</button><button type="button" class="tf-btn tf-btn--tonal" data-act="daily-drop">ปิดรอบนั้นแล้วซ้อม</button>`, { cls: 'is-center' });
            return;
        }
        if (Store.daily && Store.daily.previous) { // เล่นคร่อมเที่ยงคืน: เริ่มวันนี้ = ปิดรอบเมื่อวาน
            sheet(`<div class="tf-bigicon">${A.icon('event_powercut', 84)}</div><h2>รอบเมื่อวานยังค้างอยู่</h2>
                <p class="tf-warnbox"><b>!</b><span>ถ้าเริ่มรอบวันนี้ รอบเมื่อวานจะ<strong>ปิดด้วย${Store.daily.previous.savedTicks > 0 ? `คะแนนที่เก็บไว้ถึงนาที ${clock(Store.daily.previous.savedTicks / C.HZ)}` : ' 0 คะแนน'}</strong> ถ้ายังเล่นอยู่เครื่องอื่น กลับไปเล่นให้จบก่อน</span></p>
                <button type="button" class="tf-btn tf-btn--primary tf-btn--xl" data-act="close">กลับก่อน</button><button type="button" class="tf-btn tf-btn--tonal" data-act="daily-next">ปิดรอบเมื่อวาน เริ่มรอบวันนี้</button>`, { cls: 'is-center' });
            return;
        }
        sheet(`<div class="tf-bigicon">${A.icon('ui_trophy', 84)}</div><h2>รอบนี้นับเลย มีรอบเดียว</h2>
            <ul class="tf-rules"><li>${A.icon('ui_star', 32)}<span>รอบแรกที่<strong>กดเริ่ม</strong>คือรอบจัดอันดับของวันนี้</span></li><li>${A.icon('event_powercut', 32)}<span>ปิดหรือรีเฟรชหน้า = <strong>จบรอบทันที</strong> นับคะแนนถึงตรงนั้น</span></li><li>${A.icon('perk_long_green', 32)}<span>ซ้อมได้หลังจบรอบนี้</span></li></ul>
            <button type="button" class="tf-btn tf-btn--primary tf-btn--xl" data-act="daily-go">พร้อมแล้ว เริ่มเลย</button><button type="button" class="tf-btn tf-btn--text" data-act="close">ยังก่อน</button>`, { cls: 'is-center' });
    }
    let starting = false;
    /** drop = ผ่านหน้าเตือนแล้วว่ารอบที่ค้างจะถูกปิด · หน้าเก่าที่ไม่รู้ว่ามีรอบค้าง server จะตอบให้กลับมาเตือนก่อน */
    async function startDaily(btn, practice, drop) {
        if (starting) return; // กดซ้ำไม่ได้: รอบแรกที่เริ่มคือรอบที่นับ
        if (Store.rankedPending()) { // ผลรอบจัดอันดับยังไม่ถึง server: เริ่มรอบใหม่ตอนนี้จะทำให้รอบนั้นกลายเป็น 0
            starting = true; await Store.flush(); starting = false;
            if (Store.rankedPending()) { snack('รอส่งคะแนนรอบจัดอันดับให้เสร็จก่อน'); return; }
        }
        starting = true; if (btn) { btn.disabled = true; btn.textContent = 'กำลังเริ่ม…'; }
        if (practice === false && Store.startPending()) { // ครั้งก่อนไม่ได้คำตอบ: ถาม server ก่อนว่าเปิดรอบไปแล้วหรือยัง จะได้ไม่เผลอปิดเป็น 0
            const known = await Store.refresh();
            if (!known || (Store.daily.started && !dailyClosed() && Store.startState() !== 'open')) { starting = false; close(true); if (known) warnDaily(); else snack('ต่อเน็ตไม่ได้ ลองใหม่อีกครั้ง'); return; }
        }
        const r = await Store.startDaily(drop, practice === true);
        starting = false;
        if (r.confirm || r.newDay) {
            close(true); if ($('tfHub').hidden) play.leave(); showTab('daily');
            if (r.confirm) warnDaily(); else snack('ขึ้นวันใหม่แล้ว เล่นรอบจัดอันดับก่อนซ้อม'); return;
        }
        if (!r.ok || !r.seed) { close(true); snack(r.error || 'เริ่มไม่ได้ ลองใหม่อีกครั้ง'); renderTab(); return; }
        close(true);
        if (practice !== true && !r.ranked) snack('รอบจัดอันดับใช้ไปแล้ว รอบนี้เป็นรอบซ้อม');
        play.start({ mode: 'daily', runId: r.runId, seed: r.seed, date: r.date, ranked: r.ranked, sendBy: r.sendBy, tools: toolsFor('free'), skin: Store.data().skin });
    }
    /** หน้าแผนที่เปิดค้างข้ามเที่ยงคืน: โหลดของวันใหม่ */
    let turning = false;
    async function newDay() {
        if (turning || document.hidden || !ready || $('tfHub').hidden || !Store.dayOver()) return;
        turning = true; try { if (await Store.refresh()) { delete boards.daily; if (tab === 'daily') loadBoard('daily'); } } finally { turning = false; }
    }
    setInterval(newDay, 15000); document.addEventListener('visibilitychange', newDay);
    /** กลับมาโดยไม่มีรอบค้างในเครื่องนี้: ปิดแล้วนับเท่าที่ server เก็บไว้ */
    function confirmClose() {
        sheet(`<div class="tf-bigicon">${A.icon('ui_trophy', 84)}</div><h2>นับคะแนนที่เก็บไว้ไหม</h2><p class="tf-sub">นับถึงนาที ${clock(Store.daily.savedTicks / C.HZ)} แล้วปิดรอบจัดอันดับของวันนี้ เล่นต่อหรือเริ่มใหม่ไม่ได้</p>
            <button type="button" class="tf-btn tf-btn--primary tf-btn--xl" data-act="daily-close-yes">นับเลย</button><button type="button" class="tf-btn tf-btn--text" data-act="close">ยังก่อน</button>`, { cls: 'is-center' });
    }
    async function closeDaily(b) { b.disabled = true; const error = await Store.closeDaily(); close(true); if (error) snack(error); renderTab(); }
    window.addEventListener('beforeunload', e => { if (play && play.game && !play.game.over && play.meta.ranked) { e.preventDefault(); e.returnValue = ''; } });

    // ---------- ร้าน ----------
    const toolStat = (id, lv) => { const t = D.TOOLS[id]; return (t.dur[lv] ? `${t.dur[lv]} วิ · ` : '') + `รอ ${t.cd[lv]} วิ`; };
    function renderShop() {
        const d = Store.data(), max = D.TOOL_PRICES.length;
        $('tfTab-shop').innerHTML = `<h2 class="tf-h">อัปเกรดเครื่องมือ</h2><p class="tf-note">ใช้ในโหมดด่าน</p><div class="tf-shop">${D.TOOL_IDS.map(id => {
            const t = D.TOOLS[id], lv = d.tools[id], open = P.toolUnlocked(d, id), price = D.TOOL_PRICES[lv];
            return `<article class="tf-item${open ? '' : ' is-locked'}">${A.icon(A.TOOL_ICON[id], 56)}<div><h3>${t.title}</h3><p>${t.desc}</p><span class="tf-pips" role="img" aria-label="เลเวล ${lv} จาก ${max}">${Array.from({ length: max }, (_, i) => `<i class="${i < lv ? 'on' : ''}"></i>`).join('')}</span><small>${toolStat(id, lv)}${lv < max && open ? ` <em>→ ${toolStat(id, lv + 1)}</em>` : ''}</small></div>
                ${!open ? `<span class="tf-need"><i class="tf-lock"></i>ผ่าน ${t.unlock} ด่าน</span>` : lv >= max ? '<span class="tf-need">เต็มแล้ว</span>' : `<button type="button" class="tf-btn tf-btn--primary tf-buy" data-buy="tool" data-id="${id}" data-lv="${lv + 1}" data-price="${price}" ${d.coins < price ? 'aria-disabled="true"' : ''}>${coin}${price}</button>`}</article>`;
        }).join('')}</div><h2 class="tf-h">สกินเมือง</h2><div class="tf-skins">${Object.keys(D.SKINS).map(id => {
            const s = D.SKINS[id], have = d.skins.indexOf(id) >= 0, on = d.skin === id;
            return `<article class="tf-skin${on ? ' is-on' : ''}"><canvas width="320" height="220" data-skin="${id}" aria-hidden="true"></canvas><h3>${s.title}</h3>${on ? '<span class="tf-need">ใช้อยู่</span>' : have ? `<button type="button" class="tf-btn tf-btn--tonal" data-skinset="${id}">ใช้</button>` : `<button type="button" class="tf-btn tf-btn--primary tf-buy" data-buy="skin" data-id="${id}" data-price="${s.price}" ${d.coins < s.price ? 'aria-disabled="true"' : ''}>${coin}${s.price}</button>`}</article>`;
        }).join('')}</div>`;
        const list = Array.from($('tfTab-shop').querySelectorAll('canvas'));
        (function next() { const c = list.shift(); if (!c || !c.isConnected) return; City.thumb(c, L.getLevel('1-5'), c.dataset.skin, 0, 1.5); requestAnimationFrame(next); })(); // ทีละภาพ ไม่ให้หน้าค้าง
    }
    async function buy(b) {
        const d = Store.data(), price = Number(b.dataset.price);
        if (d.coins < price) { snack(`ขาดอีก ${num(price - d.coins)} เหรียญ`); b.classList.remove('is-no'); void b.offsetWidth; b.classList.add('is-no'); return; }
        b.disabled = true;
        const r = await Store.shop('/buy', b.dataset.buy === 'tool' ? { kind: 'tool', id: b.dataset.id, level: Number(b.dataset.lv) } : { kind: 'skin', id: b.dataset.id });
        if (r.ok) { Snd.play('combo'); Snd.haptic([15, 40, 20]); snack('ซื้อแล้ว'); } else snack(r.error);
        if (tab === 'shop') renderTab();
    }

    // ---------- รางวัล ----------
    function renderAwards() {
        const d = Store.data(), n = P.ACHIEVEMENTS.filter(a => d.achievements[a.id]).length;
        $('tfTab-awards').innerHTML = `<h2 class="tf-h">ความสำเร็จ <span class="tf-chip">${n}/${P.ACHIEVEMENTS.length}</span></h2><div class="tf-bar"><i style="width:${(n / P.ACHIEVEMENTS.length * 100).toFixed(1)}%"></i></div>
            <div class="tf-achs">${P.ACHIEVEMENTS.slice().sort((a, b) => Boolean(d.achievements[b.id]) - Boolean(d.achievements[a.id])).map(a => `<article class="${d.achievements[a.id] ? 'is-got' : ''}">${A.icon(ACH_ICON[a.id] || 'ui_star', 46)}<b>${a.title}</b><span>${a.desc}</span></article>`).join('')}</div>
            <section class="tf-box"><h3>ยอดรวม</h3><div class="tf-stats is-4"><div><b>${num(d.totals.cleared)}</b><span>รถที่ปล่อย</span></div><div><b>${num(d.totals.peds)}</b><span>คนข้าม</span></div><div><b>${num(d.totals.waves)}</b><span>คลื่นเขียว</span></div><div><b>${num(d.totals.crashes)}</b><span>รถชน</span></div></div></section>`;
    }

    // ---------- หน้าต่างระหว่างเล่น ----------
    const ui = {
        pause(api) {
            const ranked = api.meta.ranked, g = api.game, camp = g.mode === 'campaign';
            sheet(`<h2>พักก่อน</h2>${ranked ? `<p class="tf-warnbox"><b>!</b><span>รอบจัดอันดับ: ปิดหรือรีเฟรชหน้า = จบรอบทันที นับคะแนนถึงตรงนั้น และพักรวมได้ไม่เกิน 60 นาที</span></p>` : ''}
                <button type="button" class="tf-btn tf-btn--primary tf-btn--xl" data-act="resume">เล่นต่อ</button>
                <div class="tf-row">${camp ? '<button type="button" class="tf-btn tf-btn--tonal" data-act="restart">เริ่มใหม่</button>' : ''}<button type="button" class="tf-btn tf-btn--tonal" data-act="${camp ? 'quit' : 'end'}">${camp ? 'ออก' : 'จบรอบนี้'}</button></div>
                <div class="tf-row tf-toggles"><button type="button" class="tf-toggle" id="tfSheetSound" aria-label="เสียง"><span>เสียง</span><i></i></button><button type="button" class="tf-toggle" data-act="eco" aria-pressed="${Store.prefs.eco}"><span>ประหยัดแบต</span><i></i></button></div>`, { cls: 'is-center', onClose: () => api.resume() });
            if (window.gameCues) window.gameCues.bindToggle($('tfSheetSound'));
        },
        perks(api, ids) {
            sheet(`<h2>เมืองโตขึ้น เลือก 1 อย่าง</h2><div class="tf-perklist">${ids.map((id, i) => { const p = D.PERKS[id]; return `<button type="button" class="tf-perk${p.bad ? ' has-bad' : ''}" data-perk="${i}">${A.icon(A.PERK_ICON[id], 68)}<b>${p.title}</b><span class="tf-good">${p.desc}</span>${p.bad ? `<span class="tf-bad"><i>!</i>${p.bad}</span>` : ''}</button>`; }).join('')}</div>
                <div class="tf-row is-mini"><button type="button" class="tf-btn tf-btn--text" data-act="end">จบรอบ เก็บคะแนน ${num(api.game.score)}</button></div>`, { cls: 'is-perks', sticky: true });
        },
        result(api, o) { showResult(api, o); }
    };
    let lastResult = null;
    function showResult(api, o) {
        const r = o.result, p = o.preview, s = r.stats, camp = r.mode === 'campaign', win = r.win, lv = o.level;
        lastResult = o;
        const next = camp && win ? L.LEVELS[lv.index + 1] : null, nextOk = next && unlocked(next.id), lose = Play.LOSE[r.reason] || Play.LOSE.patience;
        const bits = [['perk_safe_junction', s.cleared], ['perk_combo', '×' + s.bestCombo], ['tool_greenwave', s.waves], ['event_pedestrians', s.peds], ['event_ambulance', s.ambulances], ['event_train', s.trains], ['event_boat', s.boats], ['event_police', s.chases], ['event_parade', s.parades], ['event_breakdown', s.crashes, 'bad']].filter((b, i) => i < 2 || (b[1] && b[1] !== '×0')).slice(0, 8);
        const tool = camp && win && D.TOOL_IDS.find(id => D.TOOLS[id].unlock === Store.data().levelsWon && Store.data().levels[lv.id] && Store.data().levels[lv.id].wins === 1);
        const title = camp ? (win ? (r.stars === 3 ? 'สุดยอด!' : 'ผ่านแล้ว!') : lose[1]) : (p && p.ranked ? 'จบรอบจัดอันดับ' : p && p.isBest ? 'สถิติใหม่!' : 'จบรอบ');
        sheet(`${camp && win ? `<div class="tf-bigstars">${[0, 1, 2].map(i => `<i class="${i < r.stars ? 'on' : ''}" style="--d:${0.25 + i * 0.28}s">★</i>`).join('')}</div>` : camp ? `<div class="tf-bigicon">${A.icon(lose[0], 78)}</div>` : `<div class="tf-bigicon">${A.icon(p && p.isBest ? 'perk_champion' : 'ui_trophy', 78)}</div>`}
            <h2>${title}</h2><p class="tf-sub">${camp ? `${lv.id} ${esc(lv.name)}` : `${clock(r.ticks / C.HZ)} · เมือง ${r.stage + 1}/6${r.reason !== 'quit' ? ' · ' + lose[1] : ''}`}</p>
            <div class="tf-bigscore" id="tfBigScore">${num(r.score)}</div>
            ${camp ? `<ul class="tf-goallist is-result">${r.goals.map(g => `<li class="${g.met ? 'is-met' : ''}">${A.icon(Play.GOAL[g.type][0], 28)}<span>${goalText(g)}</span><b>${g.met ? '✓' : ['hearts', 'nocrash', 'calm', 'notools', 'survive'].indexOf(g.type) >= 0 ? '✕' : num(g.value) + '/' + num(g.n)}</b></li>`).join('')}</ul>` : ''}
            <div class="tf-bits">${bits.map(b => `<span class="${b[2] || ''}">${A.icon(b[0], 28)}<b>${typeof b[1] === 'number' ? num(b[1]) : b[1]}</b></span>`).join('')}</div>
            ${o.debug ? '<p class="tf-warnbox"><b>!</b><span>รอบทดสอบของแอดมิน ไม่บันทึกผล</span></p>' : `<div class="tf-earn"><span>${coin}<b id="tfEarnCoins">+${p.coins}</b></span>${p.newStars ? `<span><i class="tf-star">★</i><b>+${p.newStars}</b></span>` : ''}</div>`}
            ${tool ? `<div class="tf-unlock">${A.icon(A.TOOL_ICON[tool], 44)}<div><b>ได้เครื่องมือใหม่: ${D.TOOLS[tool].title}</b><span>${D.TOOLS[tool].desc}</span></div></div>` : ''}
            ${p && p.achievements.length ? `<div class="tf-newach">${p.achievements.map(id => { const a = P.ACHIEVEMENTS.find(x => x.id === id); return `<div>${A.icon(ACH_ICON[id] || 'ui_star', 38)}<b>${a.title}</b></div>`; }).join('')}</div>` : ''}
            <p class="tf-save" id="tfSave" role="status"></p>
            <div class="tf-actions">${nextOk ? `<button type="button" class="tf-btn tf-btn--primary tf-btn--xl" data-act="next" data-id="${next.id}">ด่านต่อไป</button>` : ''}<button type="button" class="tf-btn ${nextOk ? 'tf-btn--tonal' : 'tf-btn--primary tf-btn--xl'}" data-act="again">${r.mode === 'daily' ? 'ซ้อมอีกรอบ' : camp && !win ? 'ลองใหม่' : 'เล่นอีกรอบ'}</button><button type="button" class="tf-btn tf-btn--text" data-act="hub">กลับแผนที่</button></div>`, { cls: 'is-result', sticky: true });
        if (tool && toolsFor('campaign').length < D.MAX_EQUIPPED) Store.shop('/equip', { tools: toolsFor('campaign').concat(tool) }).then(x => { if (!x.ok) autoEquip = tool; });
        if (camp && win && !window.TrafficScene.reduce.matches) for (let i = 0; i < r.stars; i++) setTimeout(() => { Snd.play('star', i); Snd.haptic(15); }, 330 + i * 280);
        countUp($('tfBigScore'), r.score);
        paintSave();
    }
    let autoEquip = null; // เครื่องมือใหม่จะใส่ช่องได้หลังผลด่านถึง server แล้ว
    function countUp(el, to) { if (window.TrafficScene.reduce.matches || to < 50) return; const t0 = performance.now(); (function f(t) { const k = Math.min(1, Math.max(0, (t - t0) / 800)); el.textContent = num(Math.round(to * (1 - Math.pow(1 - k, 3)))); if (k < 1 && el.isConnected) requestAnimationFrame(f); })(t0); }
    function paintSave() {
        const el = $('tfSave'); if (!el || !lastResult || lastResult.debug) return;
        const id = lastResult.meta.runId, s = Store.status[id], ranked = lastResult.meta.ranked, real = Store.counted[id];
        const note = { late: 'ส่งถึงช้าเกินเวลา คะแนนนี้ไม่เข้าอันดับ', closed: 'รอบจัดอันดับวันนี้ถูกปิดไปก่อนแล้ว คะแนนนี้ไม่เข้าอันดับ', cut: `นับ ${num((Store.record(id) || {}).score)} คะแนน เท่าที่เซิร์ฟเวอร์เก็บไว้ล่าสุด`, repeat: 'รอบนี้ส่งผลจากอีกแท็บไปแล้ว นับผลแรกเท่านั้น คะแนนนี้ไม่ถูกบันทึก' }[s];
        el.className = 'tf-save' + (s === 'ok' ? ' is-ok' : s === 'offline' ? ' is-wait' : s && s !== 'sending' ? ' is-err' : '');
        el.textContent = s === 'ok' ? 'บันทึกแล้ว' : s === 'offline' ? (ranked && Store.sendBy() ? sendByText() : Store.copied ? 'ยังส่งผลไม่ได้ เก็บไว้ส่งใหม่ให้อัตโนมัติ' : 'ยังส่งผลไม่ได้ กำลังลองใหม่ อย่าเพิ่งปิดหน้านี้ ผลจะหาย') : !s || s === 'sending' ? 'กำลังบันทึก…' : note || `บันทึกไม่ได้: ${s}`;
        if (ranked && s === 'ok') $('tfSheetTitle').textContent = 'ส่งคะแนนวันนี้แล้ว'; else if (ranked && note && s !== 'cut') $('tfSheetTitle').textContent = 'คะแนนไม่เข้าอันดับ';
        if (s === 'cut' || s === 'late') Store.told(); // บอกตรงนี้แล้ว
        if (s === 'repeat') { $('tfSheetTitle').textContent = 'รอบนี้นับไปแล้ว'; $('tfEarnCoins').closest('.tf-earn').hidden = true; } else if (note && real) $('tfEarnCoins').textContent = '+' + real.coins; // เหรียญที่ได้จริง
    }
    Store.onChange(what => {
        if (what === 'result') paintSave();
        if (what === 'data' || what === 'daily') setTimeout(tellLast, 0); // หลังวาดหน้าเสร็จ
        if (what === 'closed-elsewhere') snack('รอบจัดอันดับถูกปิดจากเครื่องอื่นแล้ว คะแนนต่อจากนี้ไม่นับ');
        if (what === 'data' && autoEquip && !Store.pending()) { const t = autoEquip; autoEquip = null; const on = toolsFor('campaign'); if (on.length < D.MAX_EQUIPPED && on.indexOf(t) < 0) Store.shop('/equip', { tools: on.concat(t) }); }
        if (!ready || $('tfHub').hidden) return;
        if (what === 'data' && $('tfScrim').hidden && tab !== 'endless') renderTab(); else if (what === 'data') renderTop();
        if (what === 'daily' && tab === 'daily') renderTab();
        if (what === 'board' && (tab === 'endless' || tab === 'daily')) loadBoard(tab);
    });

    // ---------- ปุ่ม ----------
    function toHub() { const m = play.game ? play.game.mode : 'campaign'; close(true); play.leave(); Store.refresh(); showTab(m === 'campaign' ? 'map' : m === 'endless' ? 'endless' : 'daily'); }
    function confirmEnd() {
        const ranked = play.meta.ranked;
        sheet(`<h2>จบรอบนี้เลยไหม</h2><p class="tf-sub">คะแนนตอนนี้ ${num(play.game.score)}${ranked ? '<br><strong>นี่คือรอบจัดอันดับของวันนี้ จบแล้วแก้ไม่ได้</strong>' : ''}</p><button type="button" class="tf-btn tf-btn--primary tf-btn--xl" data-act="back">เล่นต่อ</button><button type="button" class="tf-btn tf-btn--tonal" data-act="end-yes">จบรอบ</button>`, { cls: 'is-center', sticky: true });
    }
    const ACT = {
        close: () => close(), play: b => startLevel(b.dataset.id), next: b => startLevel(b.dataset.id), endless: startEndless,
        daily: warnDaily, 'daily-go': b => startDaily(b, false), 'daily-practice': b => { if (dailyClosed()) startDaily(b, true); else warnDaily(); }, 'daily-drop': b => startDaily(b, true, true), 'daily-restart': b => startDaily(b, null, true), 'daily-next': b => startDaily(b, null, true), 'daily-close': confirmClose, 'daily-close-yes': closeDaily,
        resume: () => close(), restart: () => { const id = play.game.levelId; startLevel(id); }, quit: toHub, end: confirmEnd,
        back: () => { if (play.game.offer) ui.perks(play, play.game.offer.slice()); else { close(true); play.resume(); } }, 'end-yes': () => { close(true); play.endRun(); },
        eco: b => { Store.prefs.eco = !Store.prefs.eco; Store.savePrefs(); b.setAttribute('aria-pressed', String(Store.prefs.eco)); }, hub: toHub,
        again: b => { const r = lastResult.result; if (r.mode === 'campaign') startLevel(r.levelId); else if (r.mode === 'endless') startEndless(); else startDaily(b, true); }
    };
    $('tf').addEventListener('click', e => {
        const b = e.target.closest('button'); if (!b) return;
        const d = b.dataset;
        if (d.act) { Snd.play('ui'); if (ACT[d.act]) ACT[d.act](b); }
        else if (d.tab) { Snd.play('ui'); showTab(d.tab); }
        else if (d.level) { Snd.play('ui'); openLevel(d.level); }
        else if (d.equip) toggleTool(b.closest('[data-load]').dataset.load, d.equip);
        else if (d.buy) buy(b);
        else if (d.skinset) Store.shop('/equip', { skin: d.skinset }).then(r => { if (!r.ok) snack(r.error); else if (tab === 'shop') renderTab(); });
        else if (d.perk) { const i = Number(d.perk); b.classList.add('is-picked'); $('tfSheet').querySelectorAll('button').forEach(x => { x.disabled = true; }); setTimeout(() => { close(true); play.choose(i); }, 260); }
    });
    let w0 = window.innerWidth, rt = 0;
    window.addEventListener('resize', () => { clearTimeout(rt); rt = setTimeout(() => { if (window.innerWidth !== w0 && !$('tfHub').hidden && ready) { w0 = window.innerWidth; if (tab === 'map') renderMap(); } }, 150); });

    // ---------- เริ่ม ----------
    let ready = false;
    window.TrafficUI = { sheet, close, snack, onHub: fn => { hubHooks.push(fn); if (ready) fn(); }, get play() { return play; } };
    if (window.gameCues) window.gameCues.bindToggle($('tfSound'));
    function boot() {
        $('tfTab-map').innerHTML = '<p class="tf-empty">กำลังโหลดเมือง…</p>';
        const fonts = document.fonts && document.fonts.load ? Promise.race([document.fonts.load('700 14px "Chakra Petch"'), new Promise(r => setTimeout(r, 1500))]).catch(() => {}) : null;
        Promise.all([A.load(), fonts]).then(() => {
            ready = true; nav();
            const saved = Store.hasSavedRun() ? Store.loadRun() : null;
            const elsewhere = saved && saved.meta.ranked ? openElsewhere(saved.meta.runId) : Promise.resolve(false);
            return elsewhere.then(busy => enter(busy ? null : saved, busy));
        }).catch(() => { $('tfTab-map').innerHTML = '<p class="tf-empty">โหลดภาพเกมไม่สำเร็จ</p><button type="button" class="tf-btn tf-btn--primary" id="tfRetry">ลองใหม่</button>'; $('tfRetry').addEventListener('click', boot); });
    }
    // รอบจัดอันดับที่กำลังเล่นอยู่อีกแท็บ: แท็บนี้ห้ามไปปิดแทน
    const channel = window.BroadcastChannel ? new BroadcastChannel('traffic-run') : null;
    if (channel) channel.addEventListener('message', e => { if (e.data && e.data.ask && play && play.game && !play.game.over && play.meta.runId === e.data.ask) channel.postMessage({ live: e.data.ask }); });
    function openElsewhere(runId) {
        if (!channel) return Promise.resolve(false);
        return new Promise(done => {
            const hear = e => { if (e.data && e.data.live === runId) end(true); }, end = v => { clearTimeout(t); channel.removeEventListener('message', hear); done(v); }, t = setTimeout(() => end(false), 350);
            channel.addEventListener('message', hear); channel.postMessage({ ask: runId });
        });
    }
    function enter(saved, busy) {
        if (busy) snack('กำลังเล่นรอบจัดอันดับอยู่อีกแท็บ');
        if (saved && saved.meta.ranked) { // รอบจัดอันดับที่ปิดหน้าไป = จบรอบตรงนั้น
            if (C.act(saved.g, 'end')) Store.submit(C.exportRun(saved.g, saved.meta.runId), C.result(saved.g), saved.meta);
            Store.saveRun(null); snack('รอบจัดอันดับที่ปิดไปจบแล้ว กำลังส่งคะแนน');
        } else if (!saved && !busy) Store.saveRun(null);
        showTab(saved && saved.meta.ranked ? 'daily' : 'map');
        if (saved && !saved.meta.ranked) play.start({ resume: saved, skin: saved.meta.skin });
        Store.refresh().then(ok => { if (!ok && !Store.daily) { const el = $('tfTab-daily'); el.innerHTML = '<p class="tf-empty">โหลดด่านวันนี้ไม่ได้ ลองใหม่อีกครั้ง</p>'; } Store.flush(); });
        document.documentElement.classList.add('tf-ready');
    }
    play = Play.create(ui);
    boot();
});

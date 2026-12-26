/**
 * ศึกปากซอย — หน้าหลัก: แผนที่ด่าน แผ่นเริ่มด่าน พักเกม สรุปผล (แท็บอื่นลงทะเบียนผ่าน SoiUI.tab)
 */
(function () {
    'use strict';
    const C = window.SoiCore, D = window.SoiDefs, A = window.SoiArt, P = window.SoiProgress, S = window.SoiStages, St = window.SoiStore, Snd = window.SoiSound, Play = window.SoiPlay;
    const $ = id => document.getElementById(id), icon = A.icon, num = n => Number(n || 0).toLocaleString('en-US');
    const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
    const root = $('so'), scrim = $('soScrim'), sheetEl = $('soSheet');
    const stars = (n, size) => [0, 1, 2].map(i => icon('star', size || 16, i < n ? 'so-gold' : 'so-off')).join('');
    const unitCard = (id, u) => A.cardUrl(id, A.lookOf(u ? u.evo : 0, u && u.branch));

    // ---------- แผ่น + แถบแจ้ง ----------
    let sheetOpts = null, backTo = null, readyAt = 0; const GUARD_MS = 700; // แผ่นที่เด้งขึ้นเองกลางการแตะรัว: ยังไม่รับแตะจนกว่าจะได้เห็น
    sheetEl.addEventListener('click', e => { if (performance.now() < readyAt) { e.stopPropagation(); e.preventDefault(); } }, true);
    function sheet(html, opts) {
        const was = !scrim.hidden; sheetOpts = opts || {}; if (!was) backTo = document.activeElement;
        sheetEl.className = 'so-sheet so-scroll ' + (sheetOpts.cls || ''); sheetEl.innerHTML = html; scrim.hidden = false; sheetEl.scrollTop = 0; readyAt = sheetOpts.guard ? performance.now() + GUARD_MS : 0;
        sheetEl.focus({ preventScroll: true });
    }
    function closeSheet(quiet) { if (scrim.hidden) return; const o = sheetOpts || {}; scrim.hidden = true; sheetEl.innerHTML = ''; sheetOpts = null; if (backTo && backTo.isConnected && backTo.focus) backTo.focus({ preventScroll: true }); if (!quiet && o.onClose) o.onClose(); }
    scrim.addEventListener('click', e => { if (e.target === scrim && sheetOpts && !sheetOpts.locked) closeSheet(); });
    document.addEventListener('keydown', e => {
        if (scrim.hidden) return;
        if (e.key === 'Escape') { if (sheetOpts && !sheetOpts.locked) { e.stopImmediatePropagation(); closeSheet(); } return; }
        if (e.key !== 'Tab') return;
        const f = [...sheetEl.querySelectorAll('button:not(:disabled),a[href],select')].filter(x => x.offsetParent); if (!f.length) return;
        const a = document.activeElement; if (e.shiftKey && (a === f[0] || a === sheetEl)) { e.preventDefault(); f[f.length - 1].focus(); } else if (!e.shiftKey && a === f[f.length - 1]) { e.preventDefault(); f[0].focus(); }
    }, true);
    let snackT = 0;
    function snack(text) { const s = $('soSnack'); s.textContent = text; s.classList.add('show'); clearTimeout(snackT); snackT = setTimeout(() => s.classList.remove('show'), 2600); }

    // ---------- ฉากย่อของย่าน (ชั้นภาพเดียวกับสนาม) ----------
    function sceneHtml(bg) {
        const set = A.scenes.items[bg] || A.scenes.items.market || {}, w = A.scenes.w, h = A.scenes.h;
        return `<span class="so-mini" data-bg="${bg}">${A.scenes.order.filter(l => set[l]).map(l => { const r = set[l].rect; return `<img src="${A.ROOT}${set[l].file}${A.V}" alt="" loading="lazy" style="left:${r[0] / w * 100}%;top:${r[1] / h * 100}%;width:${r[2] / w * 100}%">`; }).join('')}</span>`;
    }

    // ---------- แท็บ ----------
    const tabs = []; let cur = 'map';
    function tab(t) { tabs.push(t); }
    function nav() {
        $('soNav').innerHTML = tabs.map(t => `<button type="button" role="tab" id="soNav-${t.id}" data-tab="${t.id}" aria-selected="${t.id === cur}" aria-controls="soTab-${t.id}">${icon(t.icon, 24)}<span>${t.title}</span>${t.dot && t.dot() ? '<i class="so-dot"></i>' : ''}</button>`).join('');
        $('soNav').hidden = tabs.length < 2;
    }
    function go(id) { cur = id; render(); window.scrollTo(0, 0); }
    function render() {
        if (document.documentElement.classList.contains('so-playing')) return;
        const d = St.data();
        $('soStars').innerHTML = icon('star', 18, 'so-gold') + `<b>${d.totalStars}</b>`; $('soCoins').innerHTML = icon('coin', 18, 'so-gold') + `<b>${num(d.coins)}</b>`;
        const n = St.pending(), p = $('soPending'); p.hidden = !n; if (n) p.textContent = St.rankedPending() && St.sendBy() ? `คะแนนจัดอันดับยังไม่ถูกส่ง ต่อเน็ตก่อน ${until(St.sendBy())}` : `ผล ${n} รอบรอส่ง จะส่งให้เองเมื่อต่อเน็ตได้`;
        nav();
        const t = tabs.find(x => x.id === cur) || tabs[0];
        let el = $('soPanels').firstElementChild; if (!el || el.id !== 'soTab-' + t.id) { $('soPanels').innerHTML = `<section class="so-panel" id="soTab-${t.id}" role="tabpanel" aria-labelledby="soNav-${t.id}"></section>`; el = $('soPanels').firstElementChild; }
        t.render(el, d);
    }
    $('soNav').addEventListener('click', e => { const b = e.target.closest('[data-tab]'); if (b) { Snd.unlock(); Snd.play('ui'); go(b.dataset.tab); } });

    // ---------- แผนที่ ----------
    let dist = 0, hard = false;
    const open = (d, id, h) => P.isUnlocked(d, id, h), shut = (d, z) => !d.openAll && d.totalStars < z.need;
    function nextStage(d) { return S.STAGES.find(s => open(d, s.id, false) && !(d.stages[s.id] && d.stages[s.id].wins)) || null; }
    function mapTab(el, d) {
        if (!dist) { const n = nextStage(d); dist = n ? n.district : S.DISTRICTS.length; }
        const z = S.DISTRICTS[dist - 1], list = S.STAGES.filter(s => s.district === dist), table = hard ? d.hard : d.stages, got = list.reduce((a, s) => a + ((table[s.id] || {}).stars || 0), 0), hardOpen = open(d, dist + '-1', true); if (hard && !hardOpen) hard = false;
        const nx = nextStage(d), locked = shut(d, z), cont = St.hasSavedRun();
        const focus = hard ? list.find(s => open(d, s.id, true) && !(d.hard[s.id] && d.hard[s.id].wins)) : nx && nx.district === dist ? nx : null;
        el.innerHTML = `<div class="so-hero${hard ? ' is-hard' : ''}">${sceneHtml(z.bg)}<span class="so-herocrew">${d.deck.slice(0, 4).map(id => `<img src="${unitCard(id, d.units[id])}" alt="">`).join('')}</span>
            <div class="so-herotext"><h2>${z.title}</h2><span>${icon('star', 16, 'so-gold')}<b>${got}/30</b></span></div>
            ${hardOpen ? `<div class="so-seg" role="group" aria-label="ความยาก"><button type="button" data-hard="0" aria-pressed="${!hard}">ปกติ</button><button type="button" data-hard="1" aria-pressed="${hard}">${icon('skull', 16)}ยาก</button></div>` : ''}</div>
        <div class="so-dists" role="group" aria-label="ย่าน">${S.DISTRICTS.map(x => `<button type="button" data-dist="${x.id}" aria-pressed="${x.id === dist}" class="${shut(d, x) ? 'is-locked' : ''}"><b>${x.id}</b><span>${x.title}</span>${shut(d, x) ? `<em>${icon('lock', 12)}${x.need}${icon('star', 12)}</em>` : ''}</button>`).join('')}</div>
        ${cont ? `<button type="button" class="so-btn so-btn--primary so-btn--xl" data-go="continue">${icon('play', 22)}เล่นต่อจากที่ค้าง</button>` : locked ? `<p class="so-note">${icon('lock', 18)}สะสมอีก ${z.need - d.totalStars} ดาวเพื่อเปิดย่านนี้</p>` : focus ? `<button type="button" class="so-btn so-btn--primary so-btn--xl" data-stage="${focus.id}">${icon('play', 22)}ด่าน ${focus.id} ${focus.title}</button>` : ''}
        <ol class="so-stages">${list.map(s => {
            const r = table[s.id] || {}, ok = open(d, s.id, hard), boss = s.boss ? s.spawns.find(x => D.BOSSES[x.type]) : null, tw = Object.keys(s.tw).find(k => TW[k]);
            return `<li><button type="button" data-stage="${s.id}" class="${ok ? '' : 'is-locked'}${r.wins ? ' is-won' : ''}${focus && focus.id === s.id ? ' is-next' : ''}${boss ? ' is-boss' : ''}" aria-label="ด่าน ${s.id} ${s.title}${ok ? ` ได้ ${r.stars || 0} ดาว` : ' ยังไม่เปิด'}">${boss ? `<img src="${A.cardUrl(boss.type, 'p1')}" alt="">` : ''}<b>${s.id}</b>${ok ? `<span class="so-stars">${stars(r.stars || 0, 15)}</span>` : icon('lock', 18)}${tw && !boss && ok ? `<i>${icon(TW[tw], 15)}</i>` : ''}</button></li>`;
        }).join('')}</ol>`;
    }
    const TW = { rain: 'rain', dark: 'dark', heat: 'heat', wind: 'wind', train: 'train', shrine: 'shrine', sale: 'sale', tide: 'canal', escort: 'flag', survive: 'clock', dawnrush: 'clock', noincome: 'coin', puzzle: 'bag', twoside: 'rear', outpost: 'tower', wires: 'neon', stalls: 'cart', escalator: 'up', reflect: 'shield', bossrush: 'boss' };
    const foesOf = s => { const t = []; s.spawns.concat(s.loop ? s.loop.spawns : []).forEach(x => { if (t.indexOf(x.type) < 0) t.push(x.type); }); return t; };

    // ---------- เริ่มด่าน ----------
    function stageSheet(id, h) {
        const d = St.data(), s = S.getStage(id, h); if (!s) return;
        if (!open(d, id, h)) { const z = S.DISTRICTS[s.district - 1]; snack(d.totalStars < z.need ? `ต้องมี ${z.need} ดาวก่อน` : 'ผ่านด่านก่อนหน้าก่อน'); Snd.play('no'); return; }
        const r = (h ? d.hard : d.stages)[id] || {}, tw = Object.keys(s.tw).filter(k => D.TWISTS[k]), deck = s.kit ? s.kit.deck : d.deck, z = S.DISTRICTS[s.district - 1];
        sheet(`<div class="so-sheethead"><h2>${h ? icon('skull', 20) : ''}${id} ${s.title}</h2><button type="button" class="so-iconbtn" data-go="close" aria-label="ปิด">${icon('close', 22)}</button></div>
            <div class="so-stagecols"><div><div class="so-foes">${foesOf(s).map(t => `<img src="${A.cardUrl(t, D.BOSSES[t] ? 'p1' : 'base')}" alt="${(D.ENEMIES[t] || D.BOSSES[t]).title}" title="${(D.ENEMIES[t] || D.BOSSES[t]).title}" class="${D.BOSSES[t] ? 'is-boss' : ''}">`).join('')}</div>
            ${tw.map(k => `<p class="so-twist">${icon(TW[k] || 'combo', 22)}<span><b>${D.TWISTS[k].title}</b>${D.TWISTS[k].desc}</span></p>`).join('')}${h ? `<p class="so-twist">${icon('skull', 22)}<span><b>${z.hard.title}</b>${z.hard.desc}</span></p>` : ''}</div>
            <div>            <ul class="so-goallist">${s.goals.map((x, i) => `<li class="${(r.goals || 0) >> i & 1 ? 'is-met' : ''}">${icon('star', 22, (r.goals || 0) >> i & 1 ? 'so-gold' : 'so-off')}${icon(Play.goalIcon(x), 18)}<span>${Play.goalText(x)}</span></li>`).join('')}</ul>
            <div class="so-decrow">${deck.map(u => `<img src="${unitCard(u, s.kit ? null : d.units[u])}" alt="${D.UNITS[u].title}">`).join('')}${s.kit ? '<em>สำรับของด่าน</em>' : UI.editDeck ? `<button type="button" class="so-btn so-btn--tonal" data-go="deck">จัดทีม</button>` : ''}</div></div></div>
            <button type="button" class="so-btn so-btn--primary so-btn--xl" data-go="play" data-id="${id}" data-h="${h ? 1 : ''}">${icon('play', 22)}เริ่ม</button>`, { cls: 'so-sheet--stage' });
    }
    const freshGame = built => C.createGame(built.run);
    function playStage(id, h) {
        if (UI.guardSaved && !Play.game) { UI.guardSaved(() => startStage(id, h)); return; }
        startStage(id, h);
    }
    function startStage(id, h) {
        const d = St.data(), req = { mode: h ? 'hard' : 'campaign', stageId: id, seed: St.id('run'), deck: d.deck, dish: d.dish, dish2: d.dish2, ability: d.ability }, built = P.buildRun(d, req);
        if (built.error) { snack(built.error); return; }
        const game = freshGame(built); if (d.openAll && !St.isReal(id, h, req)) game.debug = true; // ด่าน/ตัวที่ยังไม่ปลดล็อกจริง = รอบทดสอบ ไม่ส่งผล
        closeSheet(true); launch(game, { runId: St.id('run'), mode: h ? 'hard' : 'campaign', stageId: id }, { title: `${id} ${S.getStage(id).title}` });
    }
    function launch(game, meta, opts) { $('soHub').hidden = true; Play.start(game, meta, opts); }
    function home(forget) { closeSheet(true); Play.exit(forget); $('soHub').hidden = false; render(); Snd.scene('hub'); if (UI.tell) UI.tell(); }
    /** เวลาเส้นตาย: วันนี้ = นาฬิกา · วันอื่น = วันที่ */
    const until = ms => { const t = new Date(ms); return t.toDateString() === new Date().toDateString() ? t.toLocaleTimeString('th-TH', { hour: '2-digit', minute: '2-digit', hour12: false }) + ' น.' : t.toLocaleDateString('th-TH', { day: 'numeric', month: 'short' }); };
    root.addEventListener('pointerup', () => { if (!Play.game) { Snd.unlock(); Snd.scene('hub'); } }); // เพลงเริ่มหลังแตะครั้งแรก
    function musicBtn() { const b = $('soMusic'); b.innerHTML = icon(Snd.music ? 'music' : 'musicOff', 24); b.setAttribute('aria-pressed', String(Snd.music)); b.setAttribute('aria-label', Snd.music ? 'ปิดเพลง' : 'เปิดเพลง'); }
    $('soMusic').addEventListener('click', () => { Snd.setMusic(!Snd.music); musicBtn(); });
    function resumeSaved(paused) {
        const m = St.savedMeta(); if (!m) return false;
        const done = St.data().recent.find(r => r.runId === m.runId); if (done) { St.saveRun(null); snack(`รอบที่ค้างนับไปแล้ว ${num(done.score)} คะแนน`); render(); return true; } // อีกแท็บ/เครื่องเล่นจบ หรือ server ปิดให้แล้ว
        const late = Boolean(m.sendBy && Date.now() > m.sendBy), s = late ? null : St.loadRun(); if (!s) { UI.lostRun(m, late); return true; } // เล่นต่อไม่ได้: บอกเสมอ
        closeSheet(true); launch(s.g, s.meta, { paused, title: s.g.stage.title }); return true;
    }

    // ---------- พัก / จบ ----------
    function pauseSheet(g, meta) {
        const r = g.mode === 'tower' || g.mode === 'daily', up = St.prefs.upright;
        sheet(`<div class="so-sheethead"><h2>พักเกม</h2></div>${meta && meta.sendBy ? `<p class="so-tip">${icon('clock', 18)}เล่นให้จบก่อน ${until(meta.sendBy)}</p>` : ''}
            ${!r ? `<ul class="so-goallist">${g.stage.goals.map(x => { const v = C.goalValue(g, x); return `<li>${icon('star', 20, v.met ? 'so-gold' : 'so-off')}${icon(Play.goalIcon(x), 18)}<span>${Play.goalText(x)}</span>${x.t === 'win' ? '' : `<b>${v.value}</b>`}</li>`; }).join('')}</ul>` : ''}
            ${g.relics.length ? `<div class="so-owned">${g.relics.map(id => `<span title="${relicText(g, id)}">${icon(UI.relicIcon ? UI.relicIcon(D.RELICS[id]) : 'bag', 20)}${D.RELICS[id].title}</span>`).join('')}</div>` : ''}
            <button type="button" class="so-btn so-btn--primary so-btn--xl" data-go="resume">${icon('play', 22)}เล่นต่อ</button>
            <div class="so-btnrow">${r ? `<button type="button" class="so-btn so-btn--tonal" data-go="endrun">${icon('flag', 20)}จบและเก็บคะแนน</button>` : `<button type="button" class="so-btn so-btn--tonal" data-go="restart">${icon('rotate', 20)}เริ่มใหม่</button>`}<button type="button" class="so-btn so-btn--tonal" data-go="leave">${icon('back', 20)}หน้าหลัก</button></div>
            <div class="so-btnrow">${Play.touch && Math.min(window.innerWidth, window.innerHeight) < 600 ? `<button type="button" class="so-btn so-btn--text" data-go="upright">${icon('rotate', 20)}${up ? 'เล่นแนวนอน' : 'เล่นแนวตั้ง'}</button>` : ''}<button type="button" class="so-btn so-btn--text" data-go="music">${icon(Snd.music ? 'music' : 'musicOff', 20)}${Snd.music ? 'ปิดเพลง' : 'เปิดเพลง'}</button><button type="button" class="so-btn so-btn--text" data-go="sound">${Snd.enabled() ? 'ปิดเสียง' : 'เปิดเสียง'}</button></div>`, { locked: true, cls: 'so-sheet--pause' });
    }
    let overRun = null;
    const SEND = { sending: 'กำลังบันทึก…', ok: 'บันทึกแล้ว', offline: 'เก็บไว้ในเครื่อง จะส่งให้เองเมื่อต่อเน็ตได้', late: 'ส่งช้าเกินเวลา รอบนี้ไม่เข้าอันดับ', closed: 'รอบจัดอันดับวันนี้ปิดไปแล้ว รอบนี้ไม่เข้าอันดับ', cut: 'รอบหลุดกลางทาง นับถึงจุดที่เก็บไว้', repeat: 'รอบนี้ถูกส่งจากอีกแท็บไปแล้ว' };
    function sendLine() { if (!overRun) return ''; const s = St.status[overRun], rec = s === 'cut' && St.record(overRun); if (rec) return `${SEND.cut} ${num(rec.score)} คะแนน`; if (s === 'offline' && St.rankedPending() && St.sendBy()) return `ยังส่งไม่ได้ ต่อเน็ตก่อน ${until(St.sendBy())} คะแนนถึงเข้าอันดับ`; return SEND[s] || s || ''; }
    function overSheet(o) {
        const { g, result: r, preview: pv, meta: m } = o, camp = r.mode === 'campaign' || r.mode === 'hard', d = St.data(); overRun = o.debug ? null : m.runId;
        const next = camp && r.win ? S.STAGES[S.getStage(r.stageId).index + 1] : null, canNext = next && open(d, next.id, r.mode === 'hard');
        const news = pv ? pv.unlocked.concat() : [], earned = pv ? pv.coins : 0;
        sheet(`<div class="so-over ${r.win ? 'is-win' : 'is-lose'}">
            <div class="so-overside"><div class="so-overhead">${camp ? `<span class="so-bigstars">${[0, 1, 2].map(i => `<i style="--i:${i}" class="${i < r.stars ? 'on' : ''}">${icon('star', 56)}</i>`).join('')}</span>` : `<span class="so-bigscore">${icon(r.mode === 'tower' ? 'tower' : 'calendar', 34)}<b>${num(r.score)}</b><em>${r.mode === 'tower' ? 'ผ่าน ' + r.floors + ' ชั้น' : `ผ่าน ${r.floors}/${S.DAILY_ROUNDS} ยก`}</em></span>`}
            <h2>${r.win ? 'ชนะแล้ว!' : camp ? { time: 'หมดเวลา', escort: 'น้องไปไม่ถึง' }[r.reason] || 'รถเข็นพังแล้ว' : pv && pv.isBest ? 'สถิติใหม่!' : 'จบรอบ'}</h2></div>
            <div class="so-gain">${earned ? `<span class="so-coinsgot">${icon('coin', 26, 'so-gold')}<b>+${num(earned)}</b></span>` : ''}${news.map(id => `<span class="so-newunit"><img src="${A.cardUrl(id, 'base')}" alt=""><b>${D.UNITS[id].title}</b><em>ตัวใหม่</em></span>`).join('')}${pv && pv.achievements ? pv.achievements.map(id => { const a = P.ACHIEVEMENTS.find(x => x.id === id); return a ? `<span class="so-badge">${icon('trophy', 20, 'so-gold')}<b>${a.title}</b></span>` : ''; }).join('') : ''}</div>
            ${o.debug ? '<p class="so-send">รอบทดสอบ ไม่บันทึกผล</p>' : `<p class="so-send" id="soSend">${esc(sendLine())}</p>`}</div>
            <div class="so-overside">${camp ? `<ul class="so-goallist">${g.stage.goals.map((x, i) => { const v = r.goals[i] || {}; return `<li class="${v.met ? 'is-met' : ''}">${icon('star', 20, v.met ? 'so-gold' : 'so-off')}${icon(Play.goalIcon(x), 18)}<span>${Play.goalText(x)}</span>${x.t === 'win' ? '' : `<b>${v.value}</b>`}</li>`; }).join('')}</ul>` : `<div class="so-statrow"><span>${icon('skull', 18)}<b>${r.stats.killed}</b></span><span>${icon('combo', 18)}<b>${r.stats.combos}</b></span><span>${icon('cannon', 18)}<b>${r.stats.shellHits}</b></span></div>`}
            ${!camp ? `<button type="button" class="so-btn so-btn--primary so-btn--xl" data-go="tomodes">${icon('trophy', 22)}ดูอันดับ</button>` : ''}${canNext ? `<button type="button" class="so-btn so-btn--primary so-btn--xl" data-go="next" data-id="${next.id}" data-h="${r.mode === 'hard' ? 1 : ''}">${icon('play', 22)}ด่าน ${next.id}</button>` : camp && !r.win ? `<button type="button" class="so-btn so-btn--primary so-btn--xl" data-go="again">${icon('rotate', 22)}ลองใหม่</button>` : ''}
            <div class="so-btnrow">${camp && r.win ? `<button type="button" class="so-btn so-btn--tonal" data-go="again">${icon('rotate', 20)}อีกครั้ง</button>` : ''}${UI.canUpgrade && UI.canUpgrade(d) ? `<button type="button" class="so-btn so-btn--gold" data-go="crew">${icon('up', 18)}อัปเกรด</button>` : ''}<button type="button" class="so-btn so-btn--tonal" data-go="home">${icon('back', 20)}หน้าหลัก</button></div></div></div>`, { locked: true, guard: true, cls: 'so-sheet--over' });
        if (r.win) [0, 1, 2].forEach(i => { if (i < r.stars) setTimeout(() => Snd.play('star', i), 250 + i * 260); });
        sheetEl._again = { mode: r.mode, id: r.stageId };
    }
    /** คำอธิบายของขลังเฉพาะโหมดที่เล่นอยู่ (ศึกเดี่ยวไม่พูดถึงหอคอย) */
    const relicText = (g, id) => g.mode === 'campaign' || g.mode === 'hard' ? D.RELICS[id].desc.split(' หอคอย')[0] : D.RELICS[id].desc.replace(' หอคอย', ' และ');
    function relicSheet(g) {
        const hp = Math.ceil(100 * g.cart / g.cartMax), noFix = g.m.noRepair ? 'ซ่อมไม่ได้' : g.cart >= g.cartMax ? 'เลือดเต็มแล้ว' : '';
        const pick = g.offer || [], camp = g.mode === 'campaign' || g.mode === 'hard', fits = id => camp && C.relicFit && C.relicFit(g, id) === 2;
        sheet(`<div class="so-relichead"><h2>${camp ? g.picks > 1 ? 'ใกล้ชนะแล้ว!' : 'ได้ของขลัง!' : `ผ่าน${g.mode === 'daily' ? 'ยก' : 'ชั้น'} ${g.floor}`}</h2><b>เลือก 1 อย่าง</b></div><div class="so-relics">${pick.map((id, i) => { const r = D.RELICS[id]; return `<button type="button" data-relic="${i}" data-tier="${r.tier}" style="--i:${i}">${fits(id) ? '<u>เข้ากับทีม</u>' : ''}<span>${icon(UI.relicIcon ? UI.relicIcon(r) : 'bag', 34)}</span><b>${r.title}</b><em>${relicText(g, id)}</em></button>`; }).join('')}<button type="button" data-relic="3" data-tier="0" ${noFix ? 'disabled' : ''}><span>${icon('heal', 34)}</span><b>ซ่อมรถเข็น</b><em>${noFix || `${hp}% → ${Math.min(100, hp + 30)}%`}</em></button></div>${g.mode === 'tower' ? `<button type="button" class="so-btn so-btn--tonal so-rest" data-go="home">${icon('pause', 20)}พักไว้ก่อน</button>` : ''}`, { locked: true, guard: true, cls: 'so-sheet--relic' });
    }
    Play.on({ pause: pauseSheet, over: overSheet, offer: relicSheet });

    root.addEventListener('click', e => {
        const b = e.target.closest('button'); if (!b || b.closest('#soPlay') && !b.closest('.so-sheet')) return;
        const d = b.dataset;
        if (d.dist) { Snd.play('ui'); dist = Number(d.dist); hard = false; render(); return; }
        if (d.hard) { Snd.play('ui'); hard = d.hard === '1'; render(); return; }
        if (d.stage) { Snd.unlock(); Snd.play('ui'); stageSheet(d.stage, hard); return; }
        if (d.relic !== undefined) { if (Play.takeRelic(Number(d.relic))) { Snd.play('up'); closeSheet(true); } return; }
        if (!d.go) return;
        Snd.play('ui');
        const m = Play.meta, ag = sheetEl._again;
        switch (d.go) {
        case 'close': closeSheet(); break;
        case 'play': case 'next': playStage(d.id, d.h === '1'); break;
        case 'continue': if (!resumeSaved(false)) { snack('รอบที่ค้างใช้ต่อไม่ได้แล้ว'); render(); } break;
        case 'resume': closeSheet(true); Play.resume(); break;
        case 'restart': playStage(m.stageId, m.mode === 'hard'); break;
        case 'again': if (ag) playStage(ag.id, ag.mode === 'hard'); break;
        case 'tomodes': home(false); go('modes'); break; case 'leave': home(false); break; case 'home': home(false); break;
        case 'endrun': closeSheet(true); if (!Play.endRun()) { pauseSheet(Play.game, m); snack('ยังจบไม่ได้ ลองอีกครั้ง'); } break;
        case 'upright': Play.setUpright(!St.prefs.upright); pauseSheet(Play.game, m); break;
        case 'music': Snd.setMusic(!Snd.music); musicBtn(); pauseSheet(Play.game, m); break;
        case 'sound': if (window.partyPlay && window.partyPlay.setSoundEnabled) window.partyPlay.setSoundEnabled(!Snd.enabled()); else $('soSound').click(); pauseSheet(Play.game, m); break;
        default: if (UI.actions[d.go]) UI.actions[d.go](b, d);
        }
    });
    St.onChange(what => { if (what === 'result' || what === 'data') { const s = $('soSend'); if (s) s.textContent = sendLine(); } if (what !== 'result' || !$('soPending').hidden) render(); });

    const UI = window.SoiUI = { tab, go, render, sheet, closeSheet, snack, launch, home, playStage, stageSheet, resumeSaved, stars, unitCard, num, esc, foesOf, play: Play, store: St, actions: {}, editDeck: false, relicIcon: null, until, get hard() { return hard; }, get overRun() { return $('soSend') ? overRun : null; } };
    Object.defineProperty(UI, 'tabNow', { get: () => cur });
    tab({ id: 'map', title: 'ด่าน', icon: 'flag', render: mapTab });

    // gameCues.js โหลดจาก layout หลังสคริปต์ของเกม จึงต้องรอให้หน้าโหลดครบก่อนผูกปุ่มเสียง
    const bindSound = () => { if (window.gameCues && window.gameCues.bindToggle) window.gameCues.bindToggle($('soSound')); };
    if (window.gameCues) bindSound(); else document.addEventListener('DOMContentLoaded', bindSound, { once: true });
    musicBtn();
    document.querySelector('#soCart .so-baricon').innerHTML = icon('heart', 20);
    A.ready.then(ok => {
        if (!ok) { // ไม่มีรายการภาพ = สนามว่างเปล่า: บอกตรงๆ แล้วให้โหลดใหม่ (รอบที่ค้างไว้ยังอยู่)
            $('soPanels').innerHTML = `<div class="so-fail" role="alert">${icon('rotate', 44)}<b>โหลดภาพเกมไม่สำเร็จ</b><button type="button" class="so-btn so-btn--primary so-btn--xl" id="soReload">โหลดใหม่</button></div>`; $('soNav').hidden = true;
            $('soReload').addEventListener('click', () => location.reload()); document.documentElement.classList.add('so-failed'); return;
        }
        render(); St.flush(); St.refresh().then(() => UI.tell());
        const resumed = St.hasSavedRun() && resumeSaved(true); // รีเฟรชกลางศึก: กลับเข้าสนามเดิมแบบพักไว้
        if (window.SOI_BOOT && window.SOI_BOOT.old && !St.hasSavedRun() && scrim.hidden) { location.reload(); return; } // เครื่องเกมรุ่นก่อนมีไว้เล่นศึกที่ค้างเท่านั้น
        document.documentElement.classList.add('so-ready'); void resumed;
    });
})();

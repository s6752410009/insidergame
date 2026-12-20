/**
 * ศึกปากซอย — แท็บท้าทาย (ศึกประจำวัน + หอคอย + อันดับ) และแท็บรางวัล (ภารกิจ ความสำเร็จ สมุดภาพผี)
 * server ออก seed ให้ทั้งสองโหมด · รอบแรกของวันที่กดเริ่มคือรอบจัดอันดับ
 */
(function () {
    'use strict';
    const C = window.SoiCore, D = window.SoiDefs, S = window.SoiStages, A = window.SoiArt, P = window.SoiProgress, UI = window.SoiUI, St = window.SoiStore, Snd = window.SoiSound;
    const icon = A.icon, num = UI.num, esc = UI.esc, BOOT = window.SOI_BOOT || {}, $ = id => document.getElementById(id);
    const MOD_ICON = { rich: 'coin', glass: 'sword', cannon: 'cannon', rush: 'charge', grudge: 'rage', chain: 'combo', frugal: 'bag', armoured: 'shield' };
    // ไอคอนของขลัง: ดูจากสิ่งที่มันเปลี่ยน
    const FX = [['reload', 'cannon'], ['shell', 'cannon'], ['shellRadius', 'cannon'], ['combo', 'combo'], ['comboBolt', 'combo'], ['income', 'coin'], ['refund', 'coin'], ['bounty', 'coin'], ['floorMoney', 'coin'], ['cost', 'coin'], ['roofAtk', 'roof'], ['streetTaken', 'street'], ['spicyAtk', 'spicy'], ['sweetHp', 'sweet'], ['sourHaste', 'sour'], ['startShield', 'shield'], ['envproof', 'rain'], ['holdCut', 'hold'], ['orderCd', 'charge'], ['speed', 'march'], ['cool', 'clock'], ['rage', 'rage'], ['vsChill', 'ice'], ['burn', 'chilli'], ['boom', 'cannon'], ['repair', 'cart'], ['revive', 'cart'], ['abilityCd', 'airhorn'], ['lifesteal', 'heal'], ['kb', 'wind'], ['twin', 'paw'], ['crowd', 'clan'], ['lonely', 'paw'], ['atk', 'sword'], ['hp', 'heart']];
    UI.relicIcon = r => (FX.find(x => r.fx && r.fx[x[0]] !== undefined) || [0, 'bag'])[1];
    const seedRun = (d, mode, seed, o) => P.buildRun(d, Object.assign({ mode, seed }, o), mode === 'daily' ? S.dailySetup(seed, C.hashString(seed)) : null);
    const thaiDate = date => new Date(date + 'T12:00:00Z').toLocaleDateString('th-TH', { day: 'numeric', month: 'short' });

    // ---------- อันดับ ----------
    const boards = {};
    let boardKind = 'daily';
    function boardHtml(kind) {
        const list = boards[kind];
        if (!list) return '<li class="so-empty">กำลังโหลด…</li>';
        if (list === 'error') return '<li class="so-empty">โหลดอันดับไม่ได้ ลองใหม่ภายหลัง</li>';
        if (!list.length) return '<li class="so-empty">ยังว่างอยู่ ขึ้นเป็นที่หนึ่งได้เลย</li>';
        return list.map(e => `<li class="${e.playerId === BOOT.playerId ? 'is-me' : ''}"><b class="so-rank r${Number(e.rank) || 0}">${Number(e.rank) || ''}</b><span class="so-ava">${window.PlayerAvatar ? window.PlayerAvatar.renderContent(e, { size: 30, emojiHtml: esc(e.avatar || '') }) : esc(e.avatar || '')}</span><span class="so-name">${esc(e.playerName)}</span><em>${esc(e.label)}</em></li>`).join('');
    }
    async function loadBoard(kind) { try { boards[kind] = await St.board(kind); } catch (e) { if (!Array.isArray(boards[kind])) boards[kind] = 'error'; } const el = $('soBoard'); if (el && boardKind === kind) el.innerHTML = boardHtml(kind); }

    // ---------- แท็บท้าทาย ----------
    let asked = 0, starting = false;
    const mmss = ticks => { const n = Math.floor(ticks / C.HZ); return `${Math.floor(n / 60)}:${String(n % 60).padStart(2, '0')}`; };
    const closesText = ms => `ไม่อย่างนั้นระบบนับให้เองหลัง ${UI.until(St.closeClock(ms))}`;
    function dailyCard(d) {
        const i = St.daily, saved = St.savedMeta();
        if (!i) return `<article class="so-mode is-daily"><h2>${icon('calendar', 24)}ศึกประจำวัน</h2><p class="so-empty">กำลังโหลด…</p></article>`;
        const done = i.result || (d.daily.last && d.daily.last.date === i.date ? d.daily.last : null), mine = !done && saved && saved.mode === 'daily' && saved.ranked && saved.date === i.date, held = !done && !mine && i.started && i.savedTicks > 0, used = i.started && !done && !mine && St.startState() !== 'open' && !i.canRestart;
        if (done && i.result) St.told(); // เห็นในหน้านี้แล้ว พรุ่งนี้ไม่ต้องบอกซ้ำ
        return `<article class="so-mode is-daily"><h2>${icon('calendar', 24)}ศึกประจำวัน<em>${thaiDate(i.date)}</em>${i.streak > 1 ? `<span class="so-streak">${icon('chilli', 16)}${i.streak} วัน</span>` : ''}</h2>
            <div class="so-modecrew">${i.deck.map(id => `<img src="${A.cardUrl(id, i.units[id].branch)}" alt="${D.UNITS[id].title}">`).join('')}</div>
            <div class="so-mods">${i.modifiers.map(m => `<button type="button" data-go="modinfo" data-id="${m}">${icon(MOD_ICON[m] || 'bag', 22)}${D.MODIFIERS[m].title}</button>`).join('')}</div>
            ${done && !done.abandoned ? `<p class="so-myscore"><b>${num(done.score)}</b><span>ผ่าน ${done.floors}/${i.rounds} ยก</span></p>${done.cut ? `<p class="so-tip">รอบหลุดกลางทาง นับถึงนาที ${mmss(done.ticks)}</p>` : ''}` : done ? `<p class="so-tip">${done.late ? 'ผลส่งถึงช้าเกินเวลา วันนี้ไม่เข้าอันดับ' : 'รอบจัดอันดับวันนี้จบไปแล้ว'}</p>` : ''}
            ${mine ? `<button type="button" class="so-btn so-btn--primary so-btn--xl" data-go="continue">${icon('play', 22)}เล่นต่อจากที่ค้าง</button>${saved.sendBy ? `<p class="so-tip">${icon('clock', 16)}เล่นให้จบก่อน ${UI.until(saved.sendBy)}</p>` : ''}`
            : held ? `<p class="so-tip">${icon('clock', 16)}<span>ค้างอยู่เครื่องอื่น เก็บไว้ถึงนาที ${mmss(i.savedTicks)} กลับไปเล่นให้จบได้ ${closesText(i.closesInMs)}</span></p><button type="button" class="so-btn so-btn--tonal so-btn--xl" data-go="dailyclose">${icon('trophy', 20)}นับคะแนนนี้เลย</button>`
            : done ? `<button type="button" class="so-btn so-btn--tonal so-btn--xl" data-go="practice">${icon('rotate', 20)}ซ้อม</button>` : `<button type="button" class="so-btn so-btn--primary so-btn--xl" data-go="${used ? 'dailyask' : 'daily'}">${icon('play', 22)}เริ่มรอบจัดอันดับ</button><p class="so-tip">${icon('star', 14, 'so-gold')}วันละรอบเดียว ได้ ${P.COINS.dailyRanked}+ เหรียญ</p>`}</article>`;
    }
    function towerCard(d) {
        const saved = St.savedMeta(), mine = saved && saved.mode === 'tower';
        return `<article class="so-mode is-tower"><h2>${icon('tower', 24)}หอคอยผี</h2><p class="so-myscore"><b>${d.tower.bestFloor || 0}</b><span>ชั้นสูงสุด${d.tower.best ? ` · ${num(d.tower.best)} คะแนน` : ''}</span></p><p class="so-tip">${icon('paw', 16)}ใช้ได้ครบ 24 ตัว · เลือกของขลังทุกชั้น</p>
            ${mine ? `${saved.sendBy ? `<p class="so-tip">${icon('clock', 16)}เล่นต่อได้ถึง ${UI.until(saved.sendBy)}</p>` : ''}<button type="button" class="so-btn so-btn--primary so-btn--xl" data-go="continue">${icon('play', 22)}เล่นต่อ ชั้น ${saved.floor || 1}</button>` : `<button type="button" class="so-btn so-btn--primary so-btn--xl" data-go="tower">${icon('play', 22)}ขึ้นหอคอย</button>`}</article>`;
    }
    function modesTab(el, d) {
        const i = St.daily; if ((!i || i.date !== P.bangkokDate(Date.now())) && Date.now() - asked > 15000) { asked = Date.now(); St.refresh(); }
        el.innerHTML = `<div class="so-modes">${dailyCard(d)}${towerCard(d)}</div><section class="so-box"><div class="so-seg so-seg--wide" role="group" aria-label="อันดับ">${[['daily', 'อันดับวันนี้'], ['tower', 'อันดับหอคอย']].map(x => `<button type="button" data-go="board" data-id="${x[0]}" aria-pressed="${boardKind === x[0]}">${x[1]}</button>`).join('')}</div><ol class="so-board" id="soBoard">${boardHtml(boardKind)}</ol></section>`;
        if (!boards[boardKind]) loadBoard(boardKind);
    }

    // ---------- จัดทีมหอคอย ----------
    let pick = null;
    function towerPick(d) {
        const t = St.prefs.tower || {}, ok = id => D.UNITS[id], deck = (Array.isArray(t.deck) ? t.deck : d.deck).filter((id, i, a) => ok(id) && a.indexOf(id) === i).slice(0, D.DECK_SIZE);
        return { deck, branches: Object.assign({}, t.branches), dish: D.DISHES[t.dish] ? t.dish : d.dish, dish2: D.DISHES[t.dish2] && t.dish2 !== (t.dish || d.dish) ? t.dish2 : D.DISH_MATES[D.DISHES[t.dish] ? t.dish : d.dish][0], ability: D.ABILITIES[t.ability] ? t.ability : d.ability };
    }
    function towerSheet(keep) {
        if (!pick) pick = towerPick(St.data()); const sheetEl = $('soSheet'), top = keep ? sheetEl.scrollTop : 0, full = pick.deck.length === D.DECK_SIZE;
        const choices = (list, key) => `<div class="so-iconrow" role="group">${list.map(id => `<button type="button" data-go="tset" data-kind="${key}" data-id="${id}" aria-pressed="${pick[key] === id || key === 'dish' && pick.dish2 === id}" aria-label="${(key === 'dish' ? D.DISHES : D.ABILITIES)[id].title}" ${key === 'dish' ? `style="--dish:${A.DISH_COLOR[id]}"` : ''}>${icon(id, 26)}${key === 'dish' && (pick.dish === id || pick.dish2 === id) ? `<em>${pick.dish === id ? 1 : 2}</em>` : ''}</button>`).join('')}</div>`;
        UI.sheet(`<div class="so-sheethead"><h2>${icon('tower', 22)} เลือก 6 ตัว</h2><b class="so-count">${pick.deck.length}/${D.DECK_SIZE}</b><button type="button" class="so-iconbtn" data-go="close" aria-label="ปิด">${icon('close', 22)}</button></div>
            <div class="so-towercols"><div class="so-towergrid">${D.UNIT_IDS.map(id => { const at = pick.deck.indexOf(id), b = pick.branches[id] === 'B' ? 'B' : 'A'; return `<button type="button" data-go="tpick" data-id="${id}" aria-pressed="${at >= 0}" aria-label="${D.UNITS[id].title}"><i class="so-el" data-el="${D.UNITS[id].el}">${icon(D.UNITS[id].el, 11)}</i><img src="${A.cardUrl(id, b)}" alt="" loading="lazy"></button>`; }).join('')}</div>
            <div class="so-towerside"><div class="so-branchrow">${pick.deck.map(id => { const b = pick.branches[id] === 'B' ? 'B' : 'A'; return `<button type="button" data-go="tbranch" data-id="${id}" aria-label="เปลี่ยนสาย ${D.UNITS[id].title}"><img src="${A.cardUrl(id, b)}" alt=""><span><b>${D.UNITS[id].names[b === 'A' ? 2 : 3]}</b><em>${D.UNITS[id][b].title}</em></span>${icon('rotate', 16)}</button>`; }).join('')}</div>${choices(D.DISH_IDS, 'dish')}${choices(D.ABILITY_IDS, 'ability')}</div></div>
            <button type="button" class="so-btn so-btn--xl ${full ? 'so-btn--primary' : 'is-short'}" data-go="towergo">${full ? icon('play', 22) + 'เริ่ม' : `เลือกอีก ${D.DECK_SIZE - pick.deck.length} ตัว`}</button>`, { cls: 'so-sheet--tower so-sheet--stage' });
        sheetEl.scrollTop = top;
    }

    // ---------- เริ่ม ----------
    function wait(on) { starting = on; $('so').classList.toggle('is-busy', on); }
    const head = t => `<div class="so-sheethead"><h2>${t}</h2></div>`, btn = (go, text, kind, extra) => `<button type="button" class="so-btn so-btn--${kind || 'primary so-btn--xl'}" data-go="${go}" ${extra || ''}>${text}</button>`;
    /** มีรอบหอคอย/รอบจัดอันดับค้างอยู่ → ถามก่อน · ไม่เล่นต่อ = จบรอบนั้นแล้วนับคะแนนที่ทำได้ */
    UI.guardSaved = function (go) {
        const m = St.savedMeta(); if (!m || m.mode !== 'tower' && !(m.mode === 'daily' && m.ranked)) { go(); return; }
        const t = m.mode === 'tower' ? 'หอคอย' : 'ศึกประจำวัน';
        UI.sheet(`${head(t + 'ยังเล่นค้างอยู่')}${btn('continue', `${icon('play', 22)}เล่น${t}ต่อ`)}${btn('dropsaved', `${icon('flag', 20)}จบรอบนั้น นับคะแนนที่ได้`, 'tonal')}`);
        UI.actions.dropsaved = () => {
            const s = m.sendBy && Date.now() > m.sendBy ? null : St.loadRun(); if (!s || !C.act(s.g, 'end', 0)) { UI.lostRun(m, Boolean(m.sendBy && Date.now() > m.sendBy)); return; }
            St.submit(C.exportRun(s.g, m.runId), C.result(s.g), { ranked: m.ranked, date: m.date, sendBy: m.sendBy }); St.saveRun(null); UI.closeSheet(true); go();
        };
    };
    /** ศึกที่ค้างเล่นต่อไม่ได้แล้ว: บอกเสมอ และนับส่วนที่ server เก็บไว้ */
    UI.lostRun = async function (m, late) {
        const why = late ? 'เลยเวลาที่เล่นต่อได้แล้ว' : 'เกมอัปเดตใหม่ ศึกที่ค้างไว้เล่นต่อไม่ได้';
        if (m.mode !== 'tower' && !m.ranked) { St.saveRun(null); UI.render(); UI.sheet(`${head(m.stageId ? `ด่าน ${m.stageId} ต้องเริ่มใหม่` : 'รอบซ้อมต้องเริ่มใหม่')}<p>${why}</p>${m.stageId ? btn('play', `${icon('play', 22)}เริ่มด่าน ${m.stageId}`, '', `data-id="${m.stageId}" data-h="${m.mode === 'hard' ? 1 : ''}"`) : ''}${btn('close', 'ไว้ก่อน', 'tonal')}`); return; }
        const name = m.mode === 'tower' ? 'หอคอย' : 'ศึกประจำวัน'; UI.sheet(`${head(name)}<p>${why}</p><p class="so-empty">กำลังนับคะแนนที่เก็บไว้…</p>`, { locked: true });
        const r = await St.closeRun(m.runId);
        if (r.error) { UI.sheet(`${head(name)}<p>${why} คะแนนที่เก็บไว้ยังอยู่ แต่ยังนับไม่ได้ (${esc(r.error)})</p>${btn('continue', 'ลองอีกครั้ง')}${btn('close', 'ไว้ก่อน', 'tonal')}`); return; }
        St.saveRun(null); St.told(m.mode === 'tower'); UI.render();
        UI.sheet(`${head(`${name}นับให้แล้ว`)}<p>${why}</p>${r.rec ? `<p class="so-myscore"><b>${num(r.rec.score)}</b><span>คะแนน · ถึงนาที ${mmss(r.rec.ticks)}</span></p>` : '<p class="so-tip">ยังไม่มีคะแนนที่เก็บไว้</p>'}${btn('close', 'รับทราบ')}`);
    };
    /** เรื่องที่เกิดตอนไม่อยู่ บอกทีละเรื่องเมื่ออยู่หน้าหลัก: ผลที่ไม่ถูกรับ · รอบเมื่อวาน/หอคอยที่ปิดให้ */
    UI.tell = function () {
        if ($('soHub').hidden || !$('soScrim').hidden || !document.documentElement.classList.contains('so-ready')) return;
        const bad = St.refused.shift(), x = St.cuts, i = St.daily;
        if (bad) { const st = bad.stageId; UI.sheet(`${head(`${st ? `ด่าน ${st}` : bad.mode === 'tower' ? 'หอคอย' : 'ศึกประจำวัน'} ผลไม่ถูกนับ`)}<p>${esc(bad.error)}</p>${st ? btn('play', `${icon('play', 22)}เล่นด่าน ${st} อีกครั้ง`, '', `data-id="${st}" data-h="${bad.mode === 'hard' ? 1 : ''}"`) : ''}${btn('close', 'รับทราบ', st ? 'tonal' : '')}`, { onClose: UI.tell }); return; }
        if (x.tower && !x.tower.told && x.tower.runId !== (St.savedMeta() || {}).runId) { UI.sheet(`${head('หอคอยรอบก่อนนับให้แล้ว')}${x.tower.broken ? '<p>ตรวจคะแนนที่เก็บไว้ไม่ผ่าน</p>' : `<p class="so-myscore"><b>${num(x.tower.score)}</b><span>คะแนน · ผ่าน ${x.tower.floors} ชั้น</span></p><p class="so-tip">รอบนั้นไม่ได้เล่นจนจบ นับถึงจุดที่เก็บไว้</p>`}${btn('close', 'รับทราบ')}`, { onClose: () => { St.told(true); UI.tell(); } }); return; }
        const l = x.daily; if (!i || !l || l.told || !(l.cut || l.abandoned) || l.date >= i.date) return;
        UI.sheet(`${head(l.late ? 'รอบเมื่อวานส่งช้า' : 'รอบเมื่อวานหลุดกลางทาง')}${l.abandoned ? '<p>ไม่มีคะแนนที่นับได้ วันนี้เริ่มใหม่ได้เลย</p>' : `<p class="so-myscore"><b>${num(l.score)}</b><span>คะแนน · นับถึงนาที ${mmss(l.ticks)}</span></p>`}${btn('close', 'รับทราบ')}`.replace('รอบเมื่อวาน', l.date === P.shiftDate(i.date, -1) ? 'รอบเมื่อวาน' : `รอบวันที่ ${thaiDate(l.date)}`), { onClose: () => St.told() });
    };
    /** เปิดหน้าค้างไว้ข้ามเที่ยงคืนไทย: โหลดของวันใหม่ */
    let turning = false;
    async function newDay() { if (turning || document.hidden || $('soHub').hidden || !St.dayOver()) return; turning = true; try { if (await St.refresh()) { loadBoard('daily'); UI.tell(); } } finally { turning = false; } }
    setInterval(newDay, 15000); document.addEventListener('visibilitychange', newDay);

    /** เริ่มไม่ได้ด้วยเหตุที่ผู้เล่นต้องตัดสินใจ */
    function cannot(r) {
        if (r.reload) { UI.sheet(`${head('เกมมีอัปเดตใหม่')}<p>โหลดหน้าใหม่ก่อน แล้วค่อยเริ่มรอบนี้</p>${btn('reloadgame', `${icon('rotate', 22)}โหลดใหม่`)}`); return; }
        if (r.newDay) { UI.closeSheet(true); UI.render(); UI.snack('ขึ้นวันใหม่แล้ว เล่นรอบจัดอันดับก่อนซ้อม'); return; }
        if (r.confirm) { askDaily(); return; }
        UI.snack(r.error);
    }
    /** มีรอบจัดอันดับค้างที่เครื่องอื่น (หรือของเมื่อวาน): บอกก่อนว่าปิดแล้วได้เท่าไร */
    function askDaily() {
        const i = St.daily || {}, p = i.previous, keeps = t => (t > 0 ? `คะแนนที่เก็บไว้ถึงนาที ${mmss(t)}` : ' 0 คะแนน');
        if (p) { UI.sheet(`${head('รอบเมื่อวานยังไม่จบ')}<p>ถ้าเริ่มรอบวันนี้ รอบเมื่อวานจะปิดด้วย${keeps(p.savedTicks)} ถ้ายังเล่นอยู่เครื่องอื่น กลับไปเล่นให้จบก่อน</p>${btn('close', 'ไว้ก่อน')}${btn('dailynext', 'ปิดรอบเมื่อวาน เริ่มวันนี้', 'tonal')}`); return; }
        UI.sheet(`${head('มีรอบจัดอันดับค้างอยู่')}<p>ถ้าเริ่มตอนนี้ รอบนั้นจะปิดด้วย${keeps(i.savedTicks)} และรอบนี้เป็นแค่ซ้อม ถ้ายังเล่นอยู่แท็บหรือเครื่องอื่น กลับไปเล่นให้จบก่อน</p>${btn('close', 'ไว้ก่อน')}${btn('dailydrop', 'ปิดรอบนั้น แล้วซ้อม', 'tonal')}`);
    }
    async function daily(drop, practice) {
        if (starting) return; wait(true);
        try {
            const r = await St.startDaily(drop, practice); if (!r.ok) { cannot(r); return; }
            const b = seedRun(St.data(), 'daily', r.seed); if (b.error) { UI.snack(b.error); return; }
            if (!r.ranked && !practice) UI.snack('รอบนี้เป็นรอบซ้อม ไม่เข้าอันดับ');
            UI.closeSheet(true); UI.launch(C.createGame(b.run), { runId: r.runId, mode: 'daily', ranked: r.ranked, date: r.date, sendBy: r.ranked ? r.sendBy : 0 }, { title: r.ranked ? 'ศึกประจำวัน' : 'ซ้อมศึกประจำวัน' });
        } finally { wait(false); }
    }
    async function tower() {
        if (starting) return; if (pick.deck.length < D.DECK_SIZE) { Snd.play('no'); return; }
        St.prefs.tower = pick; St.savePrefs(); wait(true);
        try {
            const r = await St.startTower(); if (!r.ok) { cannot(r); return; }
            const b = seedRun(St.data(), 'tower', r.seed, pick); if (b.error) { UI.snack(b.error); return; }
            UI.closeSheet(true); UI.launch(C.createGame(b.run), { runId: r.runId, mode: 'tower', sendBy: r.sendBy }, { title: 'หอคอยผี' });
        } finally { wait(false); }
    }
    async function closeHeld() { if (starting) return; wait(true); try { const r = await St.closeRun(St.daily.rankedRunId); UI.closeSheet(true); UI.render(); if (r.error) UI.snack(r.error); } finally { wait(false); } }

    // ---------- แท็บรางวัล ----------
    function awardsTab(el, d) {
        const day = P.bangkokDate(Date.now()), list = P.missionList(d, day), all = list.every(m => m.done), got = P.ACHIEVEMENTS.filter(a => d.achievements[a.id]).length, foes = D.ENEMY_IDS.concat(D.BOSS_IDS), met = id => D.BOSSES[id] ? d.bosses[id] : d.foes[id];
        el.innerHTML = `<section class="so-box"><h2>ภารกิจวันนี้<span class="so-pay">${icon('coin', 18)}<b>${all ? 'ครบแล้ว' : '+' + P.COINS.missionAll}</b></span></h2><ul class="so-missions">${list.map(m => `<li class="${m.done ? 'is-done' : ''}">${icon(m.icon, 26)}<span><b>${m.title}</b><i><u style="width:${Math.min(100, 100 * m.value / m.n)}%"></u></i></span>${m.done ? icon('star', 24, 'so-gold') : `<em>${num(m.value)}/${num(m.n)}</em>`}</li>`).join('')}</ul></section>
            <section class="so-box"><h2>สมุดภาพผี<em>${foes.filter(met).length}/${foes.length}</em></h2><div class="so-book">${foes.map(id => `<button type="button" data-go="foe" data-id="${id}" class="${met(id) ? '' : 'is-locked'}" aria-label="${met(id) ? (D.ENEMIES[id] || D.BOSSES[id]).title : 'ยังไม่เคยปราบ'}"><img src="${A.cardUrl(id, D.BOSSES[id] ? 'p1' : 'base')}" alt="" loading="lazy"></button>`).join('')}</div></section>
            <section class="so-box"><h2>ความสำเร็จ<em>${got}/${P.ACHIEVEMENTS.length}</em></h2><ul class="so-achs">${P.ACHIEVEMENTS.slice().sort((a, b) => (d.achievements[b.id] ? 1 : 0) - (d.achievements[a.id] ? 1 : 0)).map(a => `<li class="${d.achievements[a.id] ? 'on' : ''}">${icon(d.achievements[a.id] ? 'trophy' : 'lock', 24, d.achievements[a.id] ? 'so-gold' : '')}<span><b>${a.title}</b>${a.desc}</span></li>`).join('')}</ul></section>`;
    }
    const abilitiesOf = T => (T.skills || []).concat(...(T.phases || []).map(p => p.moves || [])).filter((x, i, a) => x && x.title && a.findIndex(y => y.id === x.id) === i);
    function foeSheet(id) {
        const d = St.data(), T = D.ENEMIES[id] || D.BOSSES[id], n = D.BOSSES[id] ? d.bosses[id] : d.foes[id]; if (!n) { Snd.play('no'); UI.snack('ปราบให้ได้ก่อน'); return; }
        UI.sheet(`<div class="so-sheethead"><h2>${T.el ? `<i class="so-el" data-el="${T.el}">${icon(T.el, 15)}</i>` : ''}${T.title}</h2><button type="button" class="so-iconbtn" data-go="close" aria-label="ปิด">${icon('close', 22)}</button></div><div class="so-swapnew"><img src="${A.cardUrl(id, D.BOSSES[id] ? 'p1' : 'base')}" alt=""></div><ul class="so-stats"><li>${icon('skull', 20)}<span>ปราบแล้ว</span><b>${num(typeof n === 'number' ? n : 1)}</b></li></ul><ul class="so-skills">${abilitiesOf(T).map(a => `<li class="on">${icon('star', 18, 'so-gold')}<span><b>${a.title}</b>${a.desc || ''}</span></li>`).join('')}</ul>`, { cls: 'so-sheet--unit' });
    }

    Object.assign(UI.actions, {
        board: (b, x) => { boardKind = x.id; UI.render(); loadBoard(x.id); }, modinfo: (b, x) => UI.snack(D.MODIFIERS[x.id].desc),
        daily: () => UI.guardSaved(() => daily()), dailyask: askDaily, dailydrop: () => daily(true, true), dailynext: () => daily(true), practice: () => UI.guardSaved(() => daily(false, true)),
        dailyclose: () => UI.sheet(`${head('นับคะแนนที่เก็บไว้ไหม')}<p>นับถึงนาที ${mmss(St.daily.savedTicks)} แล้วปิดรอบจัดอันดับของวันนี้ เล่นต่อหรือเริ่มใหม่ไม่ได้</p>${btn('close', 'ไว้ก่อน')}${btn('dailycloseyes', 'นับเลย', 'tonal')}`), dailycloseyes: closeHeld,
        reloadgame: () => { St.saveRun(null); location.reload(); },
        tower: () => UI.guardSaved(() => { pick = null; towerSheet(); }), towergo: () => tower(),
        tpick(b, x) { const i = pick.deck.indexOf(x.id); if (i >= 0) pick.deck.splice(i, 1); else if (pick.deck.length < D.DECK_SIZE) pick.deck.push(x.id); else { Snd.play('no'); UI.snack('ครบ 6 ตัวแล้ว แตะตัวที่เลือกไว้เพื่อเอาออก'); return; } towerSheet(true); },
        tbranch(b, x) { pick.branches[x.id] = pick.branches[x.id] === 'B' ? 'A' : 'B'; towerSheet(true); }, tset(b, x) { if (x.kind === 'dish') { if (x.id === pick.dish || x.id === pick.dish2) { const a = pick.dish; pick.dish = pick.dish2; pick.dish2 = a; } else { pick.dish = pick.dish2; pick.dish2 = x.id; } } else pick[x.kind] = x.id; towerSheet(true); }, foe: (b, x) => foeSheet(x.id)
    });
    St.onChange(what => { if (what === 'closed-elsewhere') UI.snack('รอบนี้ถูกปิดหรือเล่นต่อจากที่อื่นแล้ว คะแนนต่อจากนี้ไม่นับ'); if (what === 'refused' && UI.overRun && St.refused.length && St.refused[St.refused.length - 1].runId === UI.overRun) St.refused.pop(); else if (what === 'refused') UI.tell(); if (what === 'board') { loadBoard('daily'); loadBoard('tower'); } });
    UI.tab({ id: 'modes', title: 'ท้าทาย', icon: 'tower', render: modesTab, dot: () => Boolean(St.daily && !St.daily.started && !St.daily.closed) });
    UI.tab({ id: 'awards', title: 'รางวัล', icon: 'trophy', render: awardsTab });
})();

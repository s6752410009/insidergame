/**
 * ตลาดนัดไม่มีวันหลับ — ตลาดจิ๋วประจำสัปดาห์: วางแผงบนตาราง 3x4 ลงทุน แล้วเปิดทีละคืน
 * ทุกคนได้โจทย์เดียวกัน · แตะแผงแล้วแตะช่อง = ย้าย · แตะคนแล้วแตะแผง = ให้ยืน
 */
(function () {
    'use strict';
    const C = window.MarketCore, D = window.MarketDefs, N = window.MarketNum, R = window.MarketRace, A = window.MarketArt, St = window.MarketStore, Snd = window.MarketSound, UI = window.MarketUI, { icon, fmt, panel, actions, snack, until } = UI;
    let sel = null, view = 'play', board = null, week = 'now', last = null;
    const act = (x, sound) => { const r = St.act(Object.assign({ a: 'race' }, x)); if (!r.ok) { Snd.play('no'); snack(r.error); } else { Snd.play(sound); Snd.haptic(8); } UI.refresh(); return r; };
    async function load() { board = null; const r = await St.call('/race/leaderboard' + (week === 'last' ? '?week=last' : '')); board = r.success ? r : { entries: [], error: true }; UI.refresh(); }
    const NIGHT = { food: ['meatball'], drink: ['thaitea'], fashion: ['tee'], games: ['balloon'], service: ['photobooth'] };
    const nightPic = (id, s) => (NIGHT[id] ? A.stallPic(NIGHT[id][0], s) : icon(id === 'busy' ? 'people' : 'speed', s));
    function play(S) {
        const r = S.race, set = R.setup(r.week), done = r.night >= R.NIGHTS, open = R.openNights(C.dayIndex(S.t)), p = done ? null : R.preview(r), who = {}; Object.keys(r.staff).forEach(id => { who[r.staff[id]] = id; });
        const cells = []; for (let y = R.GRID.rows - 1; y >= 0; y--) for (let x = 0; x < R.GRID.cols; x++) cells.push(y * D.COLS + x);
        const at = {}; Object.keys(r.stalls).forEach(id => { at[r.stalls[id].cell] = id; });
        return `<div class="mk-racecols"><div><div class="mk-racehead"><div>${icon('race', 36)}<span><small>ยอดขายรวม</small><b>${fmt(r.value)}</b></span></div><div>${icon('coins', 36)}<span><small>เงินลงทุน</small><b>${fmt(r.cash)}</b></span></div></div>
            <div class="mk-raceline">${sel && sel.t === 'stall' && r.stalls[sel.id] && p ? `<ul class="mk-hits mk-hits--row">${p.layout.at[sel.id].hits.map(h => { const x = D.RULES.find(q => q.id === h.rule); return `<li class="${h.good ? 'good' : 'bad'}"><span class="mk-emo">${x.icon}</span><span><b>${x.text}</b></span></li>`; }).join('') || '<li><span>แตะช่องอื่นเพื่อย้าย</span></li>'}</ul>` : `<p class="mk-tip mk-mod">${icon('festival', 24)}<span><b>${set.mod.name}</b> ${set.mod.text}</span></p>`}</div>
            <div class="mk-nights" aria-label="พยากรณ์ 14 คืน">${set.nights.map((n, i) => `<span class="${i < r.night ? 'past' : i === r.night ? 'now' : i < open ? 'open' : ''}" title="${R.NIGHT_KINDS.find(k => k.id === n).name}">${nightPic(n, 22)}<small>${i + 1}</small></span>`).join('')}</div>
            </div><div class="mk-mini">${cells.map(c => { const id = at[c], on = sel && sel.id === id && sel.t === 'stall'; return `<button type="button" class="${on ? 'on' : ''}${id ? ' has' : ''}${!id && sel && sel.t === 'stall' && r.stalls[sel.id] ? ' free' : ''}" data-key="c${c}" data-go="miniCell" data-c="${c}" aria-label="${id ? D.STALLS[id].name : 'ช่องว่าง'}">${id ? `${A.stallPic(id, 42)}<b>${r.stalls[id].lv}</b>${who[id] ? `<i>${A.staffFace(who[id], 24)}</i>` : ''}${p ? `<small>${fmt(p.per[id] || 0)}</small>` : ''}` : ''}</button>`; }).join('')}</div>
            <div>
            <div class="mk-minilist">${set.stalls.map(id => { const me = r.stalls[id], c = R.cost(set, id, me ? me.lv : 0), ok = r.cash >= c, max = me && me.lv >= R.MAX_LV; return `<button type="button" class="${ok && !max ? 'ok' : ''}" data-key="${id}" data-go="miniBuy" data-s="${id}" data-hold="130">${A.stallPic(id, 40)}<b>${me ? 'ระดับ ' + me.lv : 'ใหม่'}</b><small>${max ? 'เต็ม' : icon('coin', 15) + fmt(c)}</small></button>`; }).join('')}</div>
            <div class="mk-crew">${set.staff.map(id => `<button type="button" class="${sel && sel.id === id ? 'on' : ''}" data-go="miniStaff" data-id="${id}">${A.staffFace(id, 40)}<span><b>${D.STAFF[id].name}</b><small>${D.STAFF[id].text}</small></span></button>`).join('')}</div></div></div>`;
    }
    const list = () => `<div class="mk-seg" role="group" aria-label="สัปดาห์"><button type="button" data-go="miniWeek" data-w="now" aria-pressed="${week === 'now'}">สัปดาห์นี้</button><button type="button" data-go="miniWeek" data-w="last" aria-pressed="${week === 'last'}">สัปดาห์ก่อน</button></div>${!board ? '<p class="mk-tip">กำลังโหลดอันดับ</p>' : board.error ? '<p class="mk-tip">โหลดอันดับไม่ได้ ลองใหม่อีกครั้ง</p>' : board.entries.length ? `<ol class="mk-board">${board.entries.map((e, i) => `<li class="${e.playerId === window.MARKET_BOOT.playerId ? 'me' : ''}"><b>${i + 1}</b><span>${UI.esc(e.playerName || 'ผู้เล่น')}</span><i>${UI.esc(e.label)}</i></li>`).join('')}</ol>` : `<div class="mk-empty">${icon('race', 72)}<b>ยังไม่มีใครขึ้นอันดับ</b><p>เปิดตลาดคืนแรกก็ติดแล้ว</p></div>`}`;
    panel('race', {
        kind: 'full', title: 'ตลาดจิ๋ว', tools: () => (C.has(St.S, 'race') ? `<button type="button" class="mk-btn mk-btn--soft mk-btn--sm" data-go="miniView" data-v="${view === 'play' ? 'rank' : 'play'}">${view === 'play' ? 'ดูอันดับ' : 'จัดตลาด'}</button>` : ''), enter() { sel = null; view = 'play'; last = null; },
        body() { const S = St.S; if (!C.has(S, 'race')) return UI.lvGate('race'); return `<div data-key="${view}">${view === 'play' ? play(S) : list()}</div>`; },
        foot() {
            const S = St.S; if (!C.has(S, 'race') || view !== 'play') return ''; const r = S.race, open = R.openNights(C.dayIndex(S.t)), midnight = UI.monday() - (6 - C.dayIndex(S.t)) * 86400000;
            if (r.night >= R.NIGHTS) return `<p class="mk-tip">ครบ 14 คืนแล้ว โจทย์ใหม่ใน ${until(UI.monday())}</p>`;
            if (r.night >= open) return `<button type="button" class="mk-btn" disabled>เปิดได้อีก 2 คืนใน ${until(midnight)}</button>`;
            const p = R.preview(r), any = Object.keys(r.stalls).length; return `${last ? `<p class="mk-tip">คืนที่แล้วได้ ${fmt(last)}</p>` : ''}<button type="button" class="mk-btn" data-go="miniOpen" ${any ? '' : 'disabled'}>${any ? `เปิด${p.kind.name} จะได้ ${fmt(p.total)}` : 'วางแผงแรกก่อน แตะแผงด้านบนนี้'}</button>`;
        }
    });
    actions.miniView = d => { view = d.v; if (view === 'rank') load(); UI.refresh(); };
    actions.miniWeek = d => { week = d.w; load(); UI.refresh(); };
    actions.miniBuy = d => { const r = act({ op: 'buy', s: d.s, n: 1 }, 'buy'); if (r.ok) { sel = { t: 'stall', id: d.s }; UI.refresh(); } return r.ok; };
    actions.miniStaff = d => { const S = St.S; if (S.race.staff[d.id]) { act({ op: 'staff', st: d.id, s: null }, 'drop'); sel = { t: 'staff', id: d.id }; } else sel = sel && sel.id === d.id ? null : { t: 'staff', id: d.id }; Snd.play('pick'); UI.refresh(); if (sel) snack(`${D.STAFF[d.id].name}: ${D.STAFF[d.id].text} แตะแผงที่จะให้ยืน`); };
    actions.miniCell = d => {
        const r = St.S.race, c = Number(d.c), id = Object.keys(r.stalls).find(x => r.stalls[x].cell === c);
        if (sel && sel.t === 'staff' && id) { act({ op: 'staff', st: sel.id, s: id }, 'hire'); sel = { t: 'stall', id }; UI.refresh(); return; }
        if (sel && sel.t === 'stall' && r.stalls[sel.id] && id !== sel.id) { act({ op: 'place', s: sel.id, cell: c }, 'drop'); UI.refresh(); return; }
        sel = id && !(sel && sel.id === id) ? { t: 'stall', id } : null; Snd.play('pick'); UI.refresh();
    };
    actions.miniOpen = () => { const r = act({ op: 'open' }, 'bank'); if (r.ok) { last = r.got; snack(`ขายได้ ${fmt(r.got)} บาท`); St.flush(); } };
    void N;
})();

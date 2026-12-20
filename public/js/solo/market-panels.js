/**
 * ตลาดนัดไม่มีวันหลับ — แผ่นคำสั่งหลัก: แผง ลูกทีม ออร์เดอร์ ความสามารถ ทำเล เหตุการณ์ กลับมารับเงิน
 * ทุกแผ่นวาดใหม่จากเซฟเสมอ (UI.refresh) ไม่เก็บสภาพเอง
 */
(function () {
    'use strict';
    const C = window.MarketCore, D = window.MarketDefs, E = window.MarketEvents, N = window.MarketNum, L = window.MarketLayout, A = window.MarketArt, St = window.MarketStore, Snd = window.MarketSound, UI = window.MarketUI;
    const { fmt, icon, clock, until, panel, actions, snack, esc } = UI, pct = x => (x > 0 ? '+' : '−') + Math.round(Math.abs(x) * 100) + '%';
    const bar = (p, cls) => `<u class="mk-bar${cls ? ' ' + cls : ''}"><i style="width:${Math.round(Math.max(0, Math.min(1, p)) * 100)}%"></i></u>`;
    const go = (p, more) => `data-go="open" data-p="${p}"${more || ''}`;
    const tag = (text, kind) => `<em class="mk-tag${kind ? ' mk-tag--' + kind : ''}">${text}</em>`;
    const whoAt = (S, id) => Object.keys(S.staff).find(p => S.staff[p].at === id) || null;
    /** ทำคำสั่งทั่วไป: สำเร็จ = เสียง + อัปเดตทุกส่วน */
    function doIt(x, sound, cb) { const r = St.act(x, cb); if (!r.ok) { Snd.play('no'); snack(r.error); } else { Snd.play(sound || 'good'); Snd.haptic(10); } UI.pulse(); return r; }
    const locked = (what, text) => `<div class="mk-empty">${icon('lock', 56)}<b>${what}</b><p>${text}</p></div>`;
    const lvGate = f => locked(`เปิดที่เลเวลตลาด ${D.FEATURES[f]}`, `ตอนนี้เลเวล ${St.S.fame.lv} · อัปเกรดแผงและเปิดแผงใหม่เพื่อเพิ่มเลเวล`);

    // ---------- แผงทั้งหมด ----------
    const load = r => (r.queue > 1.35 ? ['คนล้น', 'hot'] : r.queue < .6 ? ['ยังว่าง', 'cool'] : ['กำลังดี', '']);
    panel('stalls', {
        title: 'แผงของเรา',
        body() {
            const S = St.S, R = UI.rates, own = D.STALL_IDS.filter(id => S.stalls[id]).sort((a, b) => D.STALLS[b].index - D.STALLS[a].index), fresh = D.STALL_IDS.filter(id => !S.stalls[id]), open = fresh.filter(id => C.stallOpen(S, id)), rest = fresh.filter(id => !C.stallOpen(S, id)), full = C.freeCell(S) < 0, g = C.gridCost(S);
            const row = id => {
                const st = D.STALLS[id], me = S.stalls[id], m = UI.milestone(id), r = R && R.stalls[id], q = r && load(r), w = whoAt(S, id);
                return `<li class="mk-item" data-key="${id}"><button type="button" class="mk-pick" ${go('stall', ` data-s="${id}" data-deep="1"`)} aria-label="ดู${st.name}">${A.stallPic(id, 50)}${w ? `<i class="mk-who">${A.staffFace(w, 24)}</i>` : ''}</button>
                    <button type="button" class="mk-info" ${go('stall', ` data-s="${id}" data-deep="1"`)}><b>${st.name}</b><span><i>ระดับ ${me.lv}</i><i>${r ? '+' + fmt(r.inc) + '/วิ' : 'ในคลัง'}</i></span>${bar(m.part)}<small>${me.lv >= D.SPEC_LEVEL && !me.spec ? 'เลือกทางพิเศษได้แล้ว' : `อีก ${m.left} ระดับ ${m.look ? 'โฉมใหม่ ×2' : 'รายได้ ×2'}`}${q && q[1] ? ' · ' + q[0] : ''}</small></button>${UI.buyBtn(id)}</li>`;
            };
            return `${UI.qtyBar()}${full && g && open.length ? `<button type="button" class="mk-note mk-note--go" data-go="arrange">${icon('expand', 30)}<span><b>ช่องเต็มแล้ว</b><small>ขยายตลาด ${fmt(g)} ได้ช่องเพิ่ม</small></span></button>` : ''}
                ${open.length ? `<h3>เปิดแผงใหม่</h3><ul class="mk-list">${open.map(id => `<li class="mk-item mk-item--new" data-key="${id}"><button type="button" class="mk-pick" ${go('stall', ` data-s="${id}" data-deep="1"`)} aria-label="ดู${D.STALLS[id].name}">${A.stallPic(id, 50)}</button><button type="button" class="mk-info" ${go('stall', ` data-s="${id}" data-deep="1"`)}><b>${D.STALLS[id].name}</b><span><i>${D.CATS[D.STALLS[id].cat]}</i></span><small>${D.STALLS[id].tags.map(t => D.TAGS[t]).join(' · ')}</small></button>${full ? '' : UI.buyBtn(id)}</li>`).join('')}</ul>` : ''}
                ${own.length ? `<h3>เปิดแล้ว ${own.length} แผง</h3><ul class="mk-list">${own.map(row).join('')}</ul>` : ''}
                ${rest.length ? `<h3>รออยู่อีก ${rest.length} แผง</h3><div class="mk-faces">${rest.map(id => `<span class="mk-dim" title="${D.STALLS[id].name}">${A.stallPic(id, 40)}</span>`).join('')}</div>` : ''}`;
        }
    });

    // ---------- แผงเดียว ----------
    const meter = (ic, name, val, part, kind) => `<div class="mk-meter${kind ? ' mk-meter--' + kind : ''}">${icon(ic, 26)}<span><small>${name}</small><b>${val}</b>${bar(part)}</span></div>`;
    const effText = e => [['d', 'คนซื้อ'], ['k', 'ทำทัน'], ['p', 'ราคา']].filter(x => e[x[0]]).map(x => `${x[1]} ${pct(e[x[0]])}`).join(' ');
    const hitRow = h => `<li class="${h.good ? 'good' : 'bad'}"><span class="mk-emo">${h.icon}</span><span><b>${h.text}</b><small>${h.from ? D.STALLS[h.from].name + ' · ' : ''}${effText(h.eff)}</small></span></li>`;
    UI.hitRow = hitRow;
    panel('stall', {
        title: a => D.STALLS[a.s].name,
        enter(a) { UI.pick(a.s, St.S.stalls[a.s] ? -1 : UI.pickedCell); if (a.at) setTimeout(() => { const x = UI.sheetEl.querySelector('.mk-specs'); if (x) x.scrollIntoView({ block: 'center' }); }, 30); },
        body(a) {
            const S = St.S, id = a.s, st = D.STALLS[id], me = S.stalls[id], v = L.variant(id, me ? me.spec : 0), tags = v.tags.map(t => tag(D.TAGS[t])).join('');
            const specs = (pv) => `<h3>ทางพิเศษ ${me && me.lv >= D.SPEC_LEVEL ? '' : `<small>เลือกได้ที่ระดับ ${D.SPEC_LEVEL}</small>`}</h3><div class="mk-specs">${[1, 2].map(k => {
                const x = st.specs[k - 1], p = pv && pv[k - 1], mine = me && me.spec === k, right = C.rightSpec(S, id) === k, best = pv && pv[k - 1].inc >= pv[2 - k].inc;
                return `<button type="button" class="mk-spec${mine ? ' on' : ''}" ${pv && !mine ? `data-go="spec" data-s="${id}" data-k="${k}"` : 'disabled'}>${A.later('spec', id + '-' + k, 72) || ''}<span class="mk-kind">${icon(x.kind, 24)}${x.kind === 'premium' ? 'พรีเมียม' : 'ทันใจ'}</span><b>${x.name}</b><small>${x.text}</small>${p ? `<strong class="${best ? 'up' : ''}">${fmt(p.inc)}/วิ</strong>` : ''}${right ? tag('ย่านนี้ชอบ ×1.5', 'red') : tag('ย่านนี้เฉยๆ ×0.7')}<i>${mine ? 'ใช้อยู่' : !pv ? `${icon('lock', 18)}ระดับ ${D.SPEC_LEVEL}` : p.cost ? `${icon('ticket', 20)}เปลี่ยน ${p.cost} ตั๋ว` : 'เลือกฟรี'}</i></button>`;
            }).join('')}</div>`;
            if (!me) return `<div class="mk-hero">${A.stallLook(id, 0, 120)}<div><div class="mk-tags">${tag(D.CATS[st.cat], 'blue')}${tags}</div><p>${C.stallOpen(S, id) ? 'เปิดแล้วลูกค้ากลุ่มใหม่จะเริ่มเดินเข้ามา' : 'เปิดแผงก่อนหน้านี้ก่อน'}</p></div></div>${C.stallOpen(S, id) && C.freeCell(S) >= 0 ? `<div class="mk-wide">${UI.buyBtn(id, { cell: UI.pickedCell })}</div>` : ''}${specs(null)}`;
            const m = UI.milestone(id), R = UI.rates, r = R && R.stalls[id], tier = C.tierOf(me.lv), nextTier = D.TIERS[tier + 1], hits = C.hitsOf(S, id), w = whoAt(S, id), q = r && load(r);
            const pv = me.lv >= D.SPEC_LEVEL && me.cell >= 0 ? C.specPreview(S, id) : null;
            return `<div class="mk-hero"><div class="mk-looks">${A.stallLook(id, tier, 108)}${nextTier ? `<span class="mk-to">${UI.svg.back}</span><span class="mk-nextlook">${A.stallLook(id, tier + 1, 84)}<small>โฉมใหม่ระดับ ${nextTier}</small></span>` : ''}</div>
                <div class="mk-lvline"><b>ระดับ ${me.lv}</b><span>อีก ${m.left} รายได้ ×2</span></div>${bar(m.part)}</div>
                ${UI.qtyBar()}<div class="mk-wide">${UI.buyBtn(id)}</div>
                ${r ? `<div class="mk-meters">${meter('people', 'คนอยากซื้อ', r.d.toFixed(1), r.d / Math.max(r.d, r.k), q[1] === 'cool' ? 'low' : '')}${meter('speed', 'ทำทัน', r.k.toFixed(1), r.k / Math.max(r.d, r.k), q[1] === 'hot' ? 'low' : '')}${meter('price', 'ราคา', '×' + r.p.toFixed(2), Math.min(1, r.p / 3))}</div>
                <p class="mk-tip">${q[1] === 'hot' ? 'คนรอเยอะ หาคนทำไว หรือวางข้างที่ว่าง' : q[1] === 'cool' ? 'ยังรับคนได้อีก ย้ายไปข้างแผงที่เข้ากัน' : 'คนกับความเร็วพอดีกัน'} · แผงนี้ได้ ${fmt(r.inc)} ต่อวินาที</p>` : '<p class="mk-tip">แผงนี้อยู่ในคลัง ยังไม่ขาย</p>'}
                <h3>คนยืนแผง</h3><button type="button" class="mk-note mk-note--go" ${C.has(S, 'staff') ? go('keeper', ` data-s="${id}" data-deep="1"`) : 'disabled'}>${w ? `${A.staffFace(w, 44)}<span><b>${D.STAFF[w].name} เลเวล ${C.staffLv(S.staff[w])}</b><small>${D.STAFF[w].text}</small></span><i>เปลี่ยน</i>` : `${icon(C.has(S, 'staff') ? 'staff' : 'lock', 40)}<span><b>${C.has(S, 'staff') ? 'ยังไม่มีลูกทีม' : 'ลูกทีมมาที่เลเวลตลาด 2'}</b><small>คนถูกแผง รายได้พุ่ง</small></span>${C.has(S, 'staff') ? '<i>เลือก</i>' : ''}`}</button>
                ${specs(pv)}
                <h3>เพื่อนบ้านและตำแหน่ง</h3>${hits.length ? `<ul class="mk-hits">${hits.map(hitRow).join('')}</ul>` : '<p class="mk-tip">ยังไม่มีผลจากเพื่อนบ้าน ลองย้ายไปติดแผงที่เข้ากัน</p>'}<div class="mk-tags">${tag(D.CATS[st.cat], 'blue')}${tags}</div>
                <button type="button" class="mk-btn mk-btn--soft" data-go="arrange" data-s="${id}">${icon('layout', 24)}ย้ายแผงนี้</button>`;
        }
    });
    actions.spec = d => { const r = doIt({ a: 'spec', s: d.s, k: Number(d.k) }, 'tier'); if (r.ok && UI.hooks.burst) UI.hooks.burst(d.s); };

    // ---------- ลูกทีม ----------
    const memo = { key: '', v: {} };
    /** รายได้ทั้งตลาดเปลี่ยนเท่าไรถ้าให้คนนี้ไปยืนแผงนี้ (บาทต่อวินาที ไม่นับโบนัสชั่วคราว) */
    function worth(st, s) {
        const S = St.S, key = Object.keys(S.staff).map(p => S.staff[p].at + C.staffLv(S.staff[p])).join() + Object.keys(S.stalls).map(x => S.stalls[x].lv + '.' + S.stalls[x].cell + S.stalls[x].spec).join() + Math.floor(S.t / 60000);
        if (memo.key !== key) { memo.key = key; memo.v = { base: C.rates(S, S.t, 'base').total }; }
        const k = st + '>' + s; if (memo.v[k] === undefined) { const staff = {}; Object.keys(S.staff).forEach(p => { staff[p] = Object.assign({}, S.staff[p], p === st ? { at: s } : S.staff[p].at === s ? { at: null } : {}); }); memo.v[k] = C.rates(Object.assign({}, S, { staff }), S.t, 'base').total - memo.v.base; }
        return memo.v[k];
    }
    const skilled = (st, s) => { const x = D.STAFF[st], v = L.variant(s, St.S.stalls[s].spec); return x.cat === '*' || x.cat === v.cat || Boolean(x.tag && v.tags.includes(x.tag)); };
    const moodPic = m => (m >= 75 ? 'อารมณ์ดี' : m >= 45 ? 'เฉยๆ' : 'เหนื่อย');
    const delta = n => `<strong class="mk-delta ${n > .005 ? 'up' : n < -.005 ? 'down' : ''}">${n > .005 ? '+' : n < -.005 ? '−' : ''}${fmt(Math.abs(n) < .005 ? 0 : Math.abs(n))}/วิ</strong>`;
    const xpPart = p => { const lv = C.staffLv(p); return lv >= D.STAFF_MAX_LV ? 1 : (p.xp - D.STAFF_XP[lv]) / (D.STAFF_XP[lv + 1] - D.STAFF_XP[lv]); };
    function needPart(S, need) {
        if (need.stat) return [Math.min(need.n, Math.floor(C.measure(S, need.stat))), need.n]; if (need.fame) return [Math.min(S.fame.lv, need.fame), need.fame];
        if (need.stall) return [Math.min(need.lv, S.stalls[need.stall] ? S.stalls[need.stall].lv : 0), need.lv]; return null;
    }
    UI.needPart = needPart;
    panel('staff', {
        title: 'ลูกทีม',
        body() {
            const S = St.S; if (!C.has(S, 'staff')) return lvGate('staff');
            const ids = Object.keys(S.staff).sort((a, b) => (S.staff[a].at ? 1 : 0) - (S.staff[b].at ? 1 : 0)), rest = Object.keys(D.STAFF).filter(id => !S.staff[id]), duos = C.duosOn(S);
            return `<ul class="mk-list">${ids.map(id => {
                const p = S.staff[id], x = D.STAFF[id], lv = C.staffLv(p), on = p.at, duo = duos.includes(x.duo), mate = S.staff[x.mate];
                return `<li class="mk-item mk-mate" data-key="${id}"><span class="mk-pick">${A.staffFace(id, 54)}</span><div class="mk-info"><b>${x.name} <small>เลเวล ${lv}</small></b><small>${x.text}</small>${bar(xpPart(p), 'mk-bar--thin')}<small>${moodPic(p.mood)} ${Math.round(p.mood)}${duo ? ' · คู่หูอยู่ติดกัน' : mate ? ` · คู่หู ${D.STAFF[x.mate].name}` : ''}</small></div>
                    <button type="button" class="mk-post${on ? '' : ' is-free'}" ${go('assign', ` data-st="${id}" data-deep="1"`)}>${on ? `${A.stallPic(on, 34)}<small>ย้าย</small>` : `${icon('storage', 30)}<small>ให้ยืนแผง</small>`}</button></li>`;
            }).join('')}</ul>${rest.length ? `<h3>มาสมัครเองเมื่อครบเงื่อนไข</h3><ul class="mk-grid2">${rest.map(id => { const x = D.STAFF[id], n = needPart(S, x.need); return `<li data-key="${id}"><span class="mk-dim">${A.staffFace(id, 44)}</span><span><b>${x.name}</b><small>${x.needText}</small>${n ? bar(n[0] / n[1], 'mk-bar--thin') : ''}</span></li>`; }).join('')}</ul>` : ''}`;
        }
    });
    panel('assign', {
        title: a => `${D.STAFF[a.st].name} ยืนแผงไหนดี`,
        body(a) {
            const S = St.S, x = D.STAFF[a.st], p = S.staff[a.st], list = C.placedIds(S).map(id => ({ id, v: worth(a.st, id) })).sort((q, w) => w.v - q.v), mate = S.staff[x.mate], spot = C.duoSpot(S, a.st);
            return `<div class="mk-note">${A.staffFace(a.st, 56)}<span><b>${x.job}</b><small>${x.text}</small><small>${moodPic(p.mood)} · เลเวล ${C.staffLv(p)} จาก ${D.STAFF_MAX_LV}</small></span><button type="button" class="mk-btn mk-btn--soft mk-btn--sm" data-go="treat" data-st="${a.st}">${icon('ticket', 20)}3 เลี้ยงข้าว</button></div>
                <div class="mk-note">${A.staffFace(x.mate, 44)}<span><b>คู่หู ${D.STAFF[x.mate].name}</b><small>${D.DUOS[x.duo].text}${mate ? spot ? ` · ว่างข้างกันที่${D.STALLS[spot].name}` : '' : ' · ยังไม่มาสมัคร'}</small></span></div>
                <ul class="mk-list">${list.map(q => { const w = whoAt(S, q.id), here = p.at === q.id; return `<li data-key="${q.id}"><button type="button" class="mk-item mk-choose${here ? ' on' : ''}" data-go="assign" data-st="${a.st}" data-s="${q.id}">${A.stallPic(q.id, 44)}<span class="mk-info"><b>${D.STALLS[q.id].name}</b><small>${skilled(a.st, q.id) ? tag('ถนัด', 'blue') : tag('ไม่ถนัด')}${spot === q.id ? tag('ข้างคู่หู', 'red') : ''}${w && !here ? ' มี' + D.STAFF[w].name : ''}</small></span>${here ? '<strong class="mk-delta">ยืนอยู่</strong>' : delta(q.v)}</button></li>`; }).join('')}</ul>${p.at ? `<button type="button" class="mk-btn mk-btn--soft" data-go="assign" data-st="${a.st}">พักก่อน</button>` : ''}`;
        }
    });
    panel('keeper', {
        title: a => `ใครยืน${D.STALLS[a.s].name}`,
        body(a) {
            const S = St.S, list = Object.keys(S.staff).map(id => ({ id, v: worth(id, a.s) })).sort((q, w) => w.v - q.v);
            return list.length ? `<ul class="mk-list">${list.map(q => { const p = S.staff[q.id], here = p.at === a.s; return `<li data-key="${q.id}"><button type="button" class="mk-item mk-choose${here ? ' on' : ''}" data-go="assign" data-st="${q.id}" data-s="${a.s}" data-keep="1">${A.staffFace(q.id, 48)}<span class="mk-info"><b>${D.STAFF[q.id].name} <small>เลเวล ${C.staffLv(p)}</small></b><small>${D.STAFF[q.id].text}</small><small>${skilled(q.id, a.s) ? tag('ถนัด', 'blue') : tag('ไม่ถนัด')}${p.at && !here ? ' อยู่' + D.STALLS[p.at].name : ''}</small></span>${here ? '<strong class="mk-delta">ยืนอยู่</strong>' : delta(q.v)}</button></li>`; }).join('')}</ul>` : '<p class="mk-tip">ยังไม่มีลูกทีม</p>';
        }
    });
    actions.assign = d => { const r = doIt({ a: 'staff', st: d.st, s: d.s || null }, d.s ? 'hire' : 'drop'); if (r.ok) { if (d.s && UI.hooks.joy) UI.hooks.joy(d.s); actions.back(); } };
    actions.treat = d => { const r = doIt({ a: 'treat', st: d.st }, 'hire'); if (r.ok) snack(`${D.STAFF[d.st].name}อิ่มแล้ว อารมณ์เต็ม`); };

    // ---------- ออร์เดอร์ + โปรเจกต์ ----------
    const midnight = () => { const t = St.gameNow(), day = 86400000, tz = 7 * 3600000; return (Math.floor((t + tz) / day) + 1) * day - tz; };
    const monday = () => midnight() + (6 - C.dayIndex(St.gameNow())) * 86400000;
    UI.monday = monday;
    const ORDER_ICON = { levels: 'storage', taps: 'voice', golds: 'golden', events: 'event', collects: 'till', pairs: 'layout', swap: 'layout', team: 'staff' }, ORDER_STALL = { food: 'meatball', drink: 'thaitea', fashion: 'tee', games: 'balloon' };
    const ORDER_GO = { pairs: 'data-go="arrange"', swap: 'data-go="arrange"', team: go('staff'), taps: 'data-go="close"', golds: 'data-go="close"', events: go('event'), collects: go('income') };
    panel('orders', {
        title: 'ออร์เดอร์',
        body() {
            const S = St.S, mw = C.minutesWorth(S, E.ORDER_REWARD.cash, S.t), P = C.projectOf(S), stage = E.PROJECT_STAGES[S.proj.got], gave = S.proj.gave === S.day, price = C.priceOf(S, 15, S.t), last = E.PROJECT_STAGES[E.PROJECT_STAGES.length - 1].at;
            const orders = C.has(S, 'orders') ? `<h3>วันนี้ <small>ชุดใหม่ใน ${until(midnight())}</small></h3><ul class="mk-list">${S.orders.map((o, i) => {
                const def = E.ORDERS[o.id], have = o.done ? o.n : C.orderProgress(S, o);
                return `<li class="mk-item mk-order${o.got ? ' is-got' : o.done ? ' is-done' : ''}" data-key="${o.id}"><span class="mk-pick">${ORDER_STALL[o.id] ? A.stallPic(ORDER_STALL[o.id], 46) : icon(ORDER_ICON[o.id] || 'order', 46)}</span><div class="mk-info"><b>${def.name.replace('{n}', o.n)}</b>${bar(have / o.n)}<span><i>${Math.floor(have)}/${o.n}</i><i class="mk-prize">${icon('ticket', 18)}${E.ORDER_REWARD.tix} ${icon('coin', 18)}${fmt(mw)}</i></span></div>
                    ${o.got ? `<span class="mk-okmark">${UI.svg.check}</span>` : o.done ? `<button type="button" class="mk-buy mk-buy--sm" data-go="claim" data-i="${i}"><b>รับ</b></button>` : `<span class="mk-stack"><button type="button" class="mk-btn mk-btn--soft mk-btn--sm" ${ORDER_GO[o.id] || go('stalls')}>ไปทำ</button>${S.reroll ? `<button type="button" class="mk-btn mk-btn--text mk-btn--sm" data-go="reroll" data-i="${i}">เปลี่ยนใบ</button>` : ''}</span>`}</li>`;
            }).join('')}</ul>` : `<h3>งานประจำวัน</h3>${lvGate('orders')}`;
            const proj = C.has(S, 'project') ? `<h3>โปรเจกต์ย่าน <small>จบใน ${until(monday())}</small></h3><div class="mk-proj">${A.later('projects', P.id, 72) || icon('gift', 64)}<div class="mk-info"><b>${P.name}</b><small>${P.text}</small><u class="mk-bar mk-steps"><i style="width:${Math.min(100, S.proj.pts / last * 100)}%"></i>${E.PROJECT_STAGES.map(x => `<s style="left:${x.at / last * 100}%"></s>`).join('')}</u><span><i>${Math.min(S.proj.pts, last)}/${last}</i>${stage ? `<i class="mk-prize">ขั้นต่อไป ${icon('ticket', 18)}${stage.tix}${stage.plaque ? ' + ป้ายถาวร' : ''}</i>` : '<i>สำเร็จแล้ว!</i>'}</span></div></div>
                ${stage ? `<button type="button" class="mk-btn${gave || !N.gte(S.cash, price) ? ' mk-btn--soft' : ''}" data-go="donate" ${gave ? 'disabled' : ''}>${gave ? 'วันนี้ช่วยแล้ว พรุ่งนี้มาใหม่' : `${icon('coin', 22)}สมทบ ${fmt(price)} ได้ 12 แต้ม`}</button>` : `<button type="button" class="mk-btn" data-go="seeProject">${icon('gift', 22)}ดูในตลาด</button>`}` : `<h3>โปรเจกต์ย่าน</h3><p class="mk-tip">${icon('lock', 20)} เปิดที่เลเวลตลาด ${D.FEATURES.project}</p>`;
            return `${orders}<button type="button" class="mk-note mk-note--go" ${go('race', ' data-deep="1"')}>${icon('race', 44)}<span><b>ตลาดจิ๋วประจำสัปดาห์</b><small>${C.has(S, 'race') ? `แข่งจัดตลาด เล่นแล้ว ${S.race.night}/14 คืน` : `เปิดที่เลเวลตลาด ${D.FEATURES.race}`}</small></span><i>${C.has(S, 'race') ? 'เข้าแข่ง' : 'ดู'}</i></button>${proj}`;
        }
    });
    actions.claim = d => { const r = doIt({ a: 'order', i: Number(d.i) }, 'bank'); if (r.ok) { snack(`ได้ ${fmt(r.cash)} บาท กับ ${r.tix} ตั๋ว`); if (UI.hooks.rain) UI.hooks.rain(); } };
    actions.reroll = d => doIt({ a: 'reroll', i: Number(d.i) }, 'drop');
    actions.seeProject = () => { UI.close(); window.MarketGame.scene.entrance(); };
    actions.donate = () => { const r = doIt({ a: 'donate' }, 'star'); if (r.ok) snack('ขอบคุณ! ได้ 12 แต้มโปรเจกต์'); };

    // ---------- ความสามารถ + การ์ด ----------
    const BR = { active: 'voice', premium: 'premium', offline: 'till' }; let branch = 'active';
    panel('skills', {
        title: 'ความสามารถ', enter(a) { if (a.b) branch = a.b; },
        body() {
            const S = St.S; if (!C.has(S, 'skills')) return lvGate('skills');
            const left = C.skillPoints(S) - C.spent(S), wait = S.skillAt ? S.skillAt + C.RESPEC_WAIT : 0, inB = C.spent(S, branch), cap = Object.keys(S.skills).find(id => D.SKILLS[id].at === 14);
            const rows = Object.keys(D.SKILLS).filter(id => D.SKILLS[id].branch === branch).map(id => {
                const x = D.SKILLS[id], n = S.skills[id] || 0, lock = inB < x.at, blocked = x.at === 14 && cap && cap !== id, full = n >= x.max;
                return `<li class="mk-item${lock ? ' is-lock' : ''}${x.at === 14 ? ' is-cap' : ''}" data-key="${id}"><div class="mk-info"><b>${x.name}</b><small>${x.text}</small><span class="mk-dots">${Array.from({ length: x.max }, (_, i) => `<i class="${i < n ? 'on' : ''}"></i>`).join('')}</span></div>${full ? `<span class="mk-okmark">${UI.svg.check}</span>` : lock ? `<span class="mk-need">${icon('lock', 22)}ลงอีก ${x.at - inB}</span>` : `<button type="button" class="mk-buy mk-buy--sm${left < 1 || blocked ? ' mk-buy--wait' : ''}" data-go="skill" data-id="${id}" ${left < 1 || blocked ? 'disabled' : ''} aria-label="เพิ่ม${x.name}"><b>+1</b></button>`}</li>`;
            }).join('');
            return `<div class="mk-seg mk-seg--3" role="group" aria-label="สาย">${Object.keys(D.BRANCHES).map(b => `<button type="button" data-go="branch" data-b="${b}" aria-pressed="${branch === b}">${icon(BR[b], 24)}${D.BRANCHES[b].replace('สาย', '')} ${C.spent(S, b) || ''}</button>`).join('')}</div>
                <div class="mk-points"><b>${left}</b><span>แต้มที่ใช้ได้<small>เลเวลตลาดขึ้นได้แต้มทุกครั้ง</small></span>${C.spent(S) ? `<button type="button" class="mk-btn mk-btn--soft mk-btn--sm" data-go="respec" ${wait > St.gameNow() ? 'disabled' : ''}>${wait > St.gameNow() ? 'ล้างได้ใน ' + until(wait) : 'ล้างแต้มฟรี'}</button>` : ''}</div>
                <ul class="mk-list">${rows}</ul><button type="button" class="mk-note mk-note--go" ${go('cards', ' data-deep="1"')}>${icon('premium', 40)}<span><b>การ์ดแฟรนไชส์ ${Object.keys(S.cards).length}/${D.CARD_IDS.length}</b><small>ได้หนึ่งใบทุกครั้งที่ย้ายทำเล อยู่ติดตัวตลอด</small></span><i>ดู</i></button>`;
        }
    });
    actions.branch = d => { branch = d.b; Snd.play('ui'); UI.refresh(); };
    actions.skill = d => doIt({ a: 'skill', id: d.id }, 'level');
    actions.respec = () => doIt({ a: 'respec' }, 'drop');
    const cardPic = (id, s) => A.later('cards', id, s) || icon({ tap: 'voice', off: 'till', offcap: 'till', flow: 'people', price: 'price', cap: 'speed', staff: 'staff', event: 'event', order: 'ticket', gold: 'golden', good: 'layout', bad: 'layout', cheap: 'coin' }[Object.keys(D.CARDS[id].eff)[0]] || 'premium', s);
    const cardPower = (S, id, lv) => `เลเวล ${lv}/${D.CARD_MAX}${lv > 1 ? ` แรงขึ้น ${Math.round(35 * (lv - 1))}%` : ''}`;
    panel('cards', {
        title: 'การ์ดแฟรนไชส์',
        body() {
            const S = St.S, own = Object.keys(S.cards), slots = D.cardSlots(S.moves);
            return `<p class="mk-tip">ใช้ได้พร้อมกัน ${slots} ใบ ใช้อยู่ ${S.deck.length} ใบ</p>${own.length ? `<div class="mk-cards">${own.map(id => `<button type="button" class="mk-fcard${S.deck.includes(id) ? ' on' : ''}" data-go="deck" data-id="${id}">${cardPic(id, 64)}<b>${D.CARDS[id].name}</b><small>${D.CARDS[id].text}</small><small>${cardPower(S, id, S.cards[id])}</small><i>${S.deck.includes(id) ? 'ใช้อยู่' : 'แตะเพื่อใช้'}</i></button>`).join('')}</div>` : `<div class="mk-empty">${icon('move', 64)}<b>ยังไม่มีการ์ด</b><p>ย้ายทำเลครั้งแรกเลือกได้ 1 จาก 3 ใบ</p></div>`}<h3>ทั้งหมด</h3><div class="mk-cards mk-cards--sm">${D.CARD_IDS.filter(id => !S.cards[id]).map(id => `<div class="mk-fcard mk-dimcard">${cardPic(id, 44)}<b>${D.CARDS[id].name}</b><small>${D.CARDS[id].text}</small></div>`).join('')}</div>`;
        }
    });
    actions.deck = d => { const S = St.S, ids = S.deck.includes(d.id) ? S.deck.filter(x => x !== d.id) : S.deck.concat(d.id); if (ids.length > D.cardSlots(S.moves)) { snack(`ใส่ได้ ${D.cardSlots(S.moves)} ใบ เอาใบอื่นออกก่อน`); Snd.play('no'); return; } doIt({ a: 'deck', ids }, 'drop'); };

    // ---------- ทำเล ----------
    const PLACE_ICON = { fair: 'festival', rail: 'speed', float: 'people', roof: 'premium', beach: 'fame', air: 'move' };
    UI.placePic = (id, s) => (A.has('places', id) ? `<span class="mk-placepic" style="width:${s}px;height:${Math.round(s * .62)}px;background-image:url('${A.ROOT + A.m.places[id].back.file + A.V}')"></span>` : `<span class="mk-placepic mk-placepic--soon" style="width:${s}px;height:${Math.round(s * .62)}px">${icon(PLACE_ICON[id], Math.round(s * .4))}</span>`);
    const starRow = list => `<ul class="mk-stars">${list.map(x => `<li class="${x.got ? 'on' : ''}">${icon('fame', 30)}<span><b>${x.text}</b>${bar(x.got ? 1 : x.now / x.n, 'mk-bar--thin')}</span><i>${x.got ? '+3%' : x.now + '/' + x.n}</i></li>`).join('')}</ul>`;
    panel('place', {
        title: () => D.LOCS[St.S.loc].name,
        body() {
            const S = St.S, t = St.gameNow(), loc = D.LOCS[S.loc], sc = C.scene(S, t), st = loc.states[sc.state], like = C.taste(S.loc, t), tw = C.twist(S, t), h = C.heartsToday(S), fest = C.festivalAt(t), need = C.moveNeed(S), life = Math.max(0, N.log10(S.life)), ready = life >= need, crowd = C.crowd(S, t);
            return `<button type="button" class="mk-note mk-note--go mk-note--move" ${go('move', ' data-deep="1"')}>${icon('move', 46)}<span><b>${ready ? 'ย้ายทำเลได้แล้ว!' : 'ย้ายทำเล เพิ่มรายได้ถาวร'}</b><small>ขายรวม ${fmt(S.life)} จาก ${fmt(N.pow10(need))}</small>${bar(ready ? 1 : life / need)}</span><i>ดู</i></button>
                <h3>คืนนี้ <small>เปลี่ยนใน ${until(sc.next)}</small></h3><div class="mk-phases">${D.PHASES.map(p => `<span class="${p.id === sc.phase ? 'on' : ''}"><b>${p.name}</b><small>${p.text}</small></span>`).join('')}</div>
                <div class="mk-note">${icon('people', 40)}<span><b>${st.name}${S.loc === 'fair' ? '' : ` อีก ${until(UI.stateEnd(S, t, sc))}`}</b><small>${st.text}</small></span></div>${sc.forecast ? `<p class="mk-tip">พยากรณ์: ${sc.forecast.map(x => D.LOCS.roof.states[x].name).join(' → ')}</p>` : ''}${fest ? `<div class="mk-note mk-note--fest">${A.festPic(fest.id, 64) || icon('festival', 40)}<span><b>${fest.name}</b><small>${fest.text}</small></span></div>` : ''}
                <h3>สัปดาห์นี้คนย่านนี้ชอบ <small>เปลี่ยนใน ${until(monday())}</small></h3><div class="mk-tastes">${Object.keys(D.CATS).map(c => `<span>${A.stallPic({ food: 'meatball', drink: 'thaitea', fashion: 'tee', games: 'balloon', service: 'photobooth' }[c], 34)}<b>${D.CATS[c]}</b><em>${icon(like[c], 20)}${like[c] === 'premium' ? 'พรีเมียม' : 'ทันใจ'}</em></span>`).join('')}</div>
                <div class="mk-note">${icon('heart', 40)}<span><b>หัวใจวันนี้ ${h.got}/3 · สะสม ${h.total}</b><small>แผงระดับ ${D.SPEC_LEVEL}+ ที่เลือกทางถูกใจย่าน ${h.right}/${Math.max(h.of, h.need)} · ดวงละ +5% ถาวร</small></span></div>
                ${tw ? `<div class="mk-note">${icon('festival', 40)}<span><b>ธีมสัปดาห์: ${tw.name}</b><small>${tw.text}</small></span></div>` : ''}
                <h3>ดาวทำเล <small>ดวงละ +3% ตลอดไป</small></h3>${starRow(C.starsHere(S))}
                ${crowd.length ? `<h3>คนที่เดินอยู่</h3><div class="mk-faces">${crowd.map(id => `<span>${A.custFace(id, 46)}<small>${D.CUSTOMERS[id].name}</small></span>`).join('')}</div>` : ''}<p class="mk-tip">${loc.rule}</p>`;
        }
    });
    let trip = {};
    panel('move', {
        title: 'ย้ายทำเล', enter() { trip = {}; },
        body() {
            const S = St.S, need = C.moveNeed(S), life = Math.max(0, N.log10(S.life)), ok = life >= need, list = C.locsOpen(S).filter(id => id !== S.loc), offer = C.cardOffer(S), gain = C.moveGain(S), r = UI.rates ? UI.rates.total : 0, left = ok || !r ? 0 : N.toNumber(N.sub(N.pow10(need), S.life)) / r;
            return `<div class="mk-note mk-note--move">${icon('move', 54)}<span><b>รายได้ทั้งตลาด ×${gain.toFixed(1)} ถาวร</b><small>ขายรวม ${fmt(S.life)} จาก ${fmt(N.pow10(need))}</small>${bar(ok ? 1 : life / need)}<small>${ok ? 'ครบแล้ว เลือกที่ใหม่ได้เลย' : left < 86400 * 30 ? `อีกราว ${clock(left)} ถ้ารายได้เท่านี้ ยิ่งอัปเกรดยิ่งเร็ว` : 'ยิ่งอัปเกรด ยิ่งถึงเร็ว'}</small></span></div>
                <h3>${ok ? 'เลือกที่ใหม่' : 'ที่ต่อไป'}</h3><div class="mk-places">${list.map(id => `<button type="button" class="mk-place${trip.loc === id ? ' on' : ''}" data-go="trip" data-loc="${id}" ${ok ? '' : 'disabled'}>${UI.placePic(id, 140)}<b>${D.LOCS[id].name}</b><small>${D.LOCS[id].text}</small></button>`).join('')}</div>
                ${offer.length ? `<h3>${ok ? 'เลือกการ์ด 1 ใบ' : 'การ์ดที่จะได้เลือก'}</h3><div class="mk-cards">${offer.map(id => `<button type="button" class="mk-fcard${trip.card === id ? ' on' : ''}" data-go="trip" data-card="${id}" ${ok ? '' : 'disabled'}>${cardPic(id, 56)}<b>${D.CARDS[id].name}</b><small>${D.CARDS[id].text}</small>${S.cards[id] ? `<i>เลเวล ${S.cards[id]} → ${S.cards[id] + 1}</i>` : '<i>ใบใหม่</i>'}</button>`).join('')}</div>` : ''}
                <div class="mk-cols"><div><b>เอาไปด้วย</b><small>ลูกทีม ความสามารถ เลเวลตลาด การ์ด หัวใจ ดาว สมุดสะสม ตั๋ว</small></div><div><b>เริ่มใหม่</b><small>เงิน แผง และขนาดตลาด</small></div></div>`;
        },
        foot() { const S = St.S, ok = N.log10(S.life) >= C.moveNeed(S), full = trip.loc && (trip.card || !C.cardOffer(S).length), box = S.away && S.away.ms >= C.AWAY_MIN; return ok ? `${trip.sure && full && !box ? '<p class="mk-tip"><b>เงิน แผง และขนาดตลาดจะเริ่มใหม่</b> อย่างอื่นอยู่ครบ</p>' : ''}<button type="button" class="mk-btn" data-go="${box ? 'open' : trip.sure ? 'moveNow' : 'moveAsk'}" data-p="return" ${full ? '' : 'disabled'}>${!full ? 'เลือกที่ใหม่กับการ์ดก่อน' : box ? 'เก็บกล่องเงินก่อนย้าย' : trip.sure ? `ยืนยัน ย้ายไป${D.LOCS[trip.loc].name}` : `ย้ายไป${D.LOCS[trip.loc].name}`}</button>` : ''; }
    });
    actions.trip = d => { if (d.loc) trip.loc = d.loc; if (d.card) trip.card = d.card; trip.sure = false; Snd.play('ui'); UI.refresh(); };
    actions.moveAsk = () => { trip.sure = true; Snd.play('pick'); UI.refresh(); };
    actions.moveNow = () => { const r = doIt({ a: 'move', loc: trip.loc, card: trip.card }, 'gold'); if (r.ok) { UI.close(); if (UI.hooks.moved) UI.hooks.moved(); } };

    // ---------- เลเวลตลาด / ตั๋ว / โบนัส / รายได้ ----------
    panel('level', {
        title: () => `เลเวลตลาด ${St.S.fame.lv}`,
        body() {
            const S = St.S, need = D.fameNeed(S.fame.lv), hs = Math.pow(D.HEART_PERK, S.hearts), stars = Object.keys(S.stars).reduce((n, l) => n + S.stars[l].length, 0);
            return `<div class="mk-note">${icon('fame', 54)}<span><b>${Math.floor(S.fame.xp)}/${need} ชื่อเสียง</b>${bar(S.fame.xp / need)}<small>ได้จากการเปิดแผง ครบระดับ เหตุการณ์ ออร์เดอร์ และความสำเร็จ</small></span></div>
                <h3>ปลดล็อกตามเลเวล</h3><ul class="mk-list">${Object.keys(D.FEATURES).sort((a, b) => D.FEATURES[a] - D.FEATURES[b]).map(f => { const x = UI.FEATURE[f], on = C.has(S, f); return `<li data-key="${f}"><button type="button" class="mk-item mk-choose${on ? ' on' : ''}" ${on ? go(x[3], ' data-deep="1"') : 'disabled'}>${icon(x[2], 42)}<span class="mk-info"><b>${x[0]}</b><small>${x[1]}</small></span>${on ? `<span class="mk-okmark">${UI.svg.check}</span>` : `<span class="mk-need">${icon('lock', 22)}เลเวล ${D.FEATURES[f]}</span>`}</button></li>`; }).join('')}</ul>
                <h3>โบนัสถาวรของคุณ</h3><div class="mk-perks"><span>${icon('move', 28)}<b>×${fmt(S.rep)}</b><small>ย้าย ${S.moves} ครั้ง</small></span><span>${icon('fame', 28)}<b>+${stars * 3}%</b><small>ดาว ${stars} ดวง</small></span><span>${icon('heart', 28)}<b>×${fmt(Math.round(hs * 100) / 100)}</b><small>หัวใจ ${S.hearts} ดวง</small></span><span>${icon('race', 28)}<b>+${S.ach.length}%</b><small>สำเร็จ ${S.ach.length} อย่าง</small></span></div>`;
        }
    });
    panel('tickets', {
        title: () => `ตั๋วตลาด ${St.S.tix} ใบ`,
        body() {
            const S = St.S, t = St.gameNow(), e = C.energyInfo(S, t), wait = S.callAt > t, ev = C.has(S, 'events');
            const row = (ic, name, text, n, act, off) => `<li class="mk-item">${icon(ic, 46)}<div class="mk-info"><b>${name}</b><small>${text}</small></div><button type="button" class="mk-buy mk-buy--sm${off || S.tix < n ? ' mk-buy--wait' : ''}" ${act} ${off || S.tix < n ? 'disabled' : ''}><b>${icon('ticket', 20)}${n}</b></button></li>`;
            return `<ul class="mk-list">${row('voice', 'เติมแรงเรียกแขก', `ตอนนี้ ${Math.floor(e.now)}/${e.max}`, 3, 'data-go="use" data-k="energy"', e.now > e.max - 1)}${row('event', 'เรียกเหตุการณ์ใหม่', !ev ? `เปิดที่เลเวลตลาด ${D.FEATURES.events}` : S.ev ? 'มีเรื่องรออยู่แล้ว' : wait ? 'เรียกได้อีกใน ' + until(S.callAt) : 'ได้เรื่องใหม่ทันที', 2, 'data-go="use" data-k="event"', !ev || Boolean(S.ev) || wait)}${row('staff', 'เลี้ยงข้าวลูกทีม', 'อารมณ์เต็ม เก่งขึ้น 3 ชั่วโมง', 3, go('staff', ' data-deep="1"'), !Object.keys(S.staff).length)}${row('quick', 'เปลี่ยนทางพิเศษของแผง', 'ให้ถูกใจย่านสัปดาห์นี้', 3, go('stalls', ' data-deep="1"'), !Object.keys(S.stalls).some(id => S.stalls[id].spec))}</ul><p class="mk-tip">ได้ตั๋วจากออร์เดอร์ ความสำเร็จ ดาวทำเล เหตุการณ์ และคนคุ้นหน้า ไม่มีการขายตั๋ว</p>`;
        }
    });
    actions.use = d => { const r = doIt({ a: 'use', k: d.k }, d.k === 'energy' ? 'level' : 'bell', d.k === 'event' ? () => UI.pulse() : undefined); if (r.ok) snack(d.k === 'energy' ? 'แรงเต็มแล้ว!' : 'กำลังมีเรื่องเข้ามา'); };
    const BUFF = { all: ['รายได้ทั้งตลาด', 'coins'], flow: ['คนเข้าตลาด', 'people'], price: ['ราคา', 'price'], cap: ['ทำทัน', 'speed'], gold: ['นาทีทอง', 'golden'], glow: ['ตลาดคึกคักหลังนาทีทอง', 'hype'] };
    const buffName = k => BUFF[k] || (D.CATS[k] ? [D.CATS[k] + 'ขายดี', 'storage'] : [(D.TAGS[k.slice(4)] || k) + 'ขายดี', 'storage']);
    UI.buffName = buffName;
    panel('buffs', { title: 'โบนัสตอนนี้', body() { const S = St.S, t = St.gameNow(), list = S.buffs.filter(b => b.until > t).sort((a, b) => a.until - b.until); return list.length ? `<ul class="mk-list">${list.map(b => { const x = buffName(b.k); return `<li class="mk-item">${icon(x[1], 42)}<div class="mk-info"><b>${x[0]}</b><small>${b.m >= 1 ? 'เพิ่มเป็น' : 'ลดเหลือ'} ×${Math.round(b.m * 100) / 100}</small></div><strong class="mk-delta ${b.m >= 1 ? 'up' : 'down'}">${until(b.until)}</strong></li>`; }).join('')}</ul><p class="mk-tip">โบนัสชนิดเดียวกันนับอันที่แรงสุด</p>` : '<p class="mk-tip">ยังไม่มีโบนัส ลองตัดสินใจเหตุการณ์หรือเปิดนาทีทอง</p>'; } });
    panel('income', {
        title: 'เงินของตลาด',
        body() {
            const S = St.S, t = St.gameNow(), R = UI.rates, off = C.rates(S, t, 'off').total, cap = C.tillCap(S), ids = R ? Object.keys(R.stalls).sort((a, b) => R.stalls[b].inc - R.stalls[a].inc) : [], top = ids.length ? R.stalls[ids[0]].inc : 1;
            return `<div class="mk-perks mk-perks--3"><span>${icon('coins', 34)}<b>${R ? fmt(R.total) : 0}</b><small>ต่อวินาทีตอนนี้</small></span><span>${icon('till', 34)}<b>${fmt(off)}</b><small>ต่อวินาทีตอนไม่อยู่</small></span><span>${icon('speed', 34)}<b>${clock(cap / 1000)}</b><small>กล่องเงินเก็บได้</small></span></div>
                <p class="mk-tip">ปิดเกมแล้วตลาดขายต่อเอง กลับมาเปิดกล่องเงินได้ทุกเมื่อ</p><h3>แผงไหนทำเงิน</h3><ul class="mk-rank">${ids.map(id => `<li data-key="${id}"><button type="button" ${go('stall', ` data-s="${id}" data-deep="1"`)}>${A.stallPic(id, 34)}<span><b>${D.STALLS[id].name}</b>${bar(R.stalls[id].inc / top)}</span><i>${fmt(R.stalls[id].inc)}</i></button></li>`).join('')}</ul>${N.millions(S.total) > 1 || N.millions(S.cash) > 1 ? `<p class="mk-tip">${N.unit(Math.max(N.millions(S.total), N.millions(S.cash)))} ${UI.unitText(Math.max(N.millions(S.total), N.millions(S.cash)))}</p>` : ''}<div class="mk-cols"><div><b>${fmt(S.life)}</b><small>ขายรวมในทำเลนี้</small></div><div><b>${fmt(S.total)}</b><small>ขายรวมทั้งหมด</small></div></div>`;
        }
    });

    // ---------- เหตุการณ์ ----------
    const gotText = g => (g.cash ? [icon('coin', 26), '+' + fmt(g.cash)] : g.buff ? [icon(buffName(g.buff[0])[1], 26), `${buffName(g.buff[0])[0]} ×${Math.round(g.buff[1] * 100) / 100} นาน ${UI.dur(g.buff[2] * 60)}`] : g.tix ? [icon('ticket', 26), `ตั๋ว +${g.tix}`] : g.fame ? [icon('fame', 26), `ชื่อเสียง +${g.fame}`] : g.mood ? [icon('heart', 26), `อารมณ์ลูกทีม ${g.mood > 0 ? '+' : ''}${g.mood}`] : g.xp ? [icon('staff', 26), `ลูกทีมเก่งขึ้น ${g.xp} ชั่วโมง`] : g.lvl ? [A.stallPic(g.s, 26), `${D.STALLS[g.s].name} +${g.lvl} ระดับ`] : g.proj ? [icon('gift', 26), `โปรเจกต์ +${g.proj}`] : g.staff ? [A.staffFace(g.staff, 30), `${D.STAFF[g.staff].name}มาร่วมทีม`] : ['', '']);
    const fxText = fx => fx.map(f => (f.cash ? [icon('coin', 20), `เงินเท่าขาย ${UI.dur(f.cash * E.SCALE * 60)}`] : f.buff ? [icon(buffName(f.buff[0])[1], 20), `${buffName(f.buff[0])[0]} ×${f.buff[1]} นาน ${UI.dur(f.buff[2] * E.SCALE * 60)}`] : f.tix ? [icon('ticket', 20), `+${f.tix}`] : f.fame ? [icon('fame', 20), `+${f.fame}`] : f.mood ? [icon('heart', 20), `ลูกทีม ${f.mood > 0 ? '+' : ''}${f.mood}`] : f.xp ? [icon('staff', 20), `เก่งขึ้น ${f.xp} ชม.`] : f.lvl ? [icon('storage', 20), `แผงเล็กสุด +${f.lvl}`] : f.proj ? [icon('gift', 20), `โปรเจกต์ +${f.proj}`] : f.staff ? [A.staffFace(f.staff, 24), 'มาร่วมทีม'] : ['', ''])).map(x => `<em>${x[0]}${x[1]}</em>`).join('');
    const needText = n => (n.staff ? `ต้องมี${D.STAFF[n.staff].name}` : n.staffN ? `ต้องมีลูกทีม ${n.staffN} คน` : n.stall ? `ต้องเปิด${D.STALLS[n.stall].name}` : n.cat ? `ต้องมี${D.CATS[n.cat]} ${n.n} แผง` : n.tag ? `ต้องมีแผง${D.TAGS[n.tag]} ${n.n} แผง` : n.fame ? `ต้องถึงเลเวล ${n.fame}` : 'ยังไม่ครบเงื่อนไข');
    let result = null;
    panel('event', {
        kind: 'card', title: () => (result ? '' : St.S.ev ? E.EVENTS[St.S.ev.id].title : 'เหตุการณ์'), enter() { result = null; }, leave() { result = null; },
        body() {
            const S = St.S;
            if (result) return result.wait ? `<div class="mk-empty"><span class="mk-shake">${icon('event', 88)}</span><b>ลุ้นอยู่…</b><p>ผลกำลังออก</p></div>` : `<div class="mk-empty">${A.later('events', result.id, 120) || icon(result.win ? 'gift' : 'event', 88)}<b>${result.say}</b><ul class="mk-got">${result.got.map(g => { const x = gotText(g); return `<li>${x[0]}${x[1]}</li>`; }).join('')}</ul>${result.more ? '<p>เรื่องนี้ยังไม่จบ รอดูตอนต่อไป</p>' : ''}<button type="button" class="mk-btn" data-go="close">ไปต่อ</button></div>`;
            if (!S.ev) return C.has(S, 'events') ? `<div class="mk-empty">${icon('event', 72)}<b>ตอนนี้ยังเงียบๆ</b><p>เรื่องใหม่มาเองเรื่อยๆ ตอนเปิดตลาดอยู่</p><button type="button" class="mk-btn" ${go('tickets')}>${icon('ticket', 24)}ใช้ตั๋วเรียกเหตุการณ์</button></div>` : lvGate('events');
            const e = E.EVENTS[S.ev.id];
            return `<div class="mk-evhead">${A.later('events', S.ev.id, 120) || icon('event', 72)}<p>${e.text}</p></div><div class="mk-choices">${C.eventChoices(S).filter(x => x.open).map(x => { const ch = e.choices[x.c], off = !x.met || !x.afford; return `<button type="button" class="mk-choice" data-go="choose" data-c="${x.c}" ${off ? 'disabled' : ''}><b>${x.text}</b><span class="mk-fx">${fxText(ch.fx)}</span>${x.cost ? `<small class="${x.afford ? '' : 'bad'}">จ่าย ${fmt(x.cost)}${x.afford ? '' : ' เงินยังไม่พอ'}</small>` : ''}${x.met ? '' : `<small class="bad">${needText(x.need)}</small>`}${x.chance < 1 ? `<small>โอกาสสำเร็จ ${Math.round(x.chance * 100)}% พลาดก็ยังได้ของปลอบใจ</small>` : ''}${x.next ? '<small>มีเรื่องต่อ</small>' : ''}</button>`; }).join('')}</div>`;
        }
    });
    actions.choose = d => {
        const S = St.S; if (!S.ev || result) return;
        const show = r => { if (!r.ok) { result = null; snack(r.error || 'เรื่องนี้ผ่านไปแล้ว'); UI.close(); return; } if (!UI.now || UI.now.name !== 'event') { result = null; snack(r.say); UI.pulse(); return; } result = r; Snd.play(r.win ? 'good' : 'bad'); Snd.haptic(r.win ? [14, 40, 22] : 20); if (UI.hooks.rain && r.got.some(g => g.cash)) UI.hooks.rain(); UI.pulse(); };
        const x = { a: 'event', n: S.ev.n, c: Number(d.c) }, risky = E.EVENTS[S.ev.id].choices[x.c].p;
        const r = St.act(x, risky ? show : undefined);
        if (!r.ok) { snack(r.error); Snd.play('no'); return; }
        if (r.pending) { result = { wait: true }; Snd.play('pick'); UI.refresh(); } else show(r);
    };

    // ---------- กลับมาแล้ว ----------
    panel('return', {
        kind: 'card', title: null, locked: true,
        body() {
            const S = St.S, list = C.returnChoices(S), v = C.returnPreview(S), cap = C.tillCap(S), full = S.tillMs >= cap - 1000, h = S.heartDay, away = S.away ? S.away.ms : 0, w = C.staffLv;
            void w; if (!list.length) return '';
            const opt = { cash: ['coins', 'เงินโบนัส', `+${fmt(N.mul(S.till, v.cash))}`], crowd: ['people', 'คนแห่มา', `รายได้ ×2 นาน ${UI.dur(v.crowdMin * 60)}`], team: ['staff', 'ให้ทีมพัก', `อารมณ์ +${v.mood} เก่งขึ้น ${v.xp} ชม.`], tix: ['ticket', 'ตั๋วตลาด', `+${v.tix} ใบ`] };
            return `<div class="mk-back">${icon('till', 96)}<h2 id="mkSheetTitle">กลับมาแล้ว!</h2><p>ตลาดขายเองมา ${UI.dur(away / 1000)}</p><strong>${icon('coin', 34)}${fmt(S.till)}</strong>${bar(S.tillMs / cap)}<small>${full ? `กล่องเงินเต็มที่ ${clock(cap / 1000)} เลเวลตลาดสูงขึ้นเก็บได้นานขึ้น` : `กล่องเก็บได้ ${UI.dur(cap / 1000)}`}</small>${h && h.got ? `<p class="mk-hearts">${icon('heart', 24).repeat(h.got)} หัวใจเมื่อวาน +${h.got}</p>` : ''}</div><h3>เลือกของแถมหนึ่งอย่าง</h3><div class="mk-choices">${list.map(c => `<button type="button" class="mk-choice mk-choice--pic" data-go="collect" data-c="${c}">${icon(opt[c][0], 44)}<span><b>${opt[c][1]}</b><small>${opt[c][2]}</small></span></button>`).join('')}</div>`;
        }
    });
    actions.collect = d => { const r = doIt({ a: 'collect', c: d.c }, 'bank'); if (r.ok) { UI.close(); snack(`เก็บเงิน ${fmt(r.bonus ? N.add(r.cash, r.bonus) : r.cash)} บาท`); if (UI.hooks.rain) UI.hooks.rain(); } };

    // ---------- เมนู ----------
    const toggle = (name, on, act) => `<li class="mk-item"><div class="mk-info"><b>${name}</b></div><button type="button" class="mk-switch" role="switch" aria-checked="${on}" aria-label="${name}" data-go="${act}"><i></i></button></li>`;
    panel('menu', {
        title: 'เมนู',
        body() {
            const n = Object.keys(Snd.tracks || {}).length;
            return `<ul class="mk-list">${toggle('เสียงเอฟเฟกต์', Snd.enabled(), 'sndToggle')}${toggle(`เพลง${n ? '' : ' (กำลังเตรียมเพลง)'}`, Snd.feel.music, 'musToggle')}${toggle('สั่นตอนแตะ', Snd.feel.haptic, 'hapToggle')}</ul><div class="mk-menu"><button type="button" ${go('album', ' data-deep="1"')}>${icon('album', 40)}สมุดสะสม</button><button type="button" ${go('race', ' data-deep="1"')}>${icon('race', 40)}ตลาดจิ๋ว</button><button type="button" ${go('move', ' data-deep="1"')}>${icon('move', 40)}ย้ายทำเล</button><button type="button" ${go('help', ' data-deep="1"')}>${icon('layout', 40)}วิธีเล่น</button></div><a class="mk-btn mk-btn--soft" href="/solo">ออกจากตลาด</a><p class="mk-tip">บันทึกให้อัตโนมัติ ปิดเมื่อไรก็ได้ · ${esc(St.slot === 'test' ? 'กำลังใช้เซฟทดสอบ' : 'ความคืบหน้าอยู่ครบทุกเครื่องที่ใช้บัญชีนี้')}</p>`;
        }
    });
    actions.sndToggle = () => { Snd.setSound(!Snd.enabled()); Snd.play('ui'); UI.refresh(); };
    actions.musToggle = () => { Snd.set('music', !Snd.feel.music); UI.refresh(); };
    actions.hapToggle = () => { Snd.set('haptic', !Snd.feel.haptic); Snd.haptic(15); UI.refresh(); };
    panel('help', { title: 'วิธีเล่น', body: () => `<ul class="mk-help">${[[A.stallPic('meatball', 56), 'เปิดแผง แล้วอัปเกรด', 'ครบทุกขีด รายได้คูณสอง แผงได้โฉมใหม่'], [icon('voice', 56), 'แตะเรียกลูกค้า', 'กดค้างได้ คอมโบยิ่งสูงเงินยิ่งมาก'], [icon('layout', 56), 'จัดผัง', 'ลากแผงไปข้างเพื่อนที่เข้ากัน ฟ้าดี แดงไม่ดี'], [icon('staff', 56), 'เลือกคนให้ถูกแผง', 'ตัวเลขบอกเลยว่าได้เพิ่มเท่าไร'], [icon('event', 56), 'ตัดสินใจเหตุการณ์', 'ทุกทางได้รางวัล ต่างกันที่แบบไหน'], [icon('till', 56), 'ปิดเกมก็ยังขาย', 'กลับมาเปิดกล่องเงิน แล้วเลือกของแถม'], [icon('move', 56), 'ย้ายทำเล', 'ขายถึงเป้าแล้วย้าย รายได้คูณถาวร']].map(x => `<li>${x[0]}<span><b>${x[1]}</b><small>${x[2]}</small></span></li>`).join('')}</ul>` });
    Object.assign(UI, { bar, tag, doIt, lvGate, starRow, cardPic, worth, whoAt, openTo: go });
})();

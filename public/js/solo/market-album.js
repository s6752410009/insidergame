/** ตลาดนัดไม่มีวันหลับ — สมุดสะสม: ลูกค้า คู่หู ความสำเร็จ */
(function () {
    'use strict';
    const C = window.MarketCore, D = window.MarketDefs, E = window.MarketEvents, A = window.MarketArt, St = window.MarketStore, Snd = window.MarketSound, UI = window.MarketUI, { icon, panel, actions, bar } = UI;
    let tab = 'cust', open = null;
    const ACH_ICON = { maxLv: 'storage', stallsN: 'storage', grid: 'expand', staffN: 'staff', staffLv: 'staff', custN: 'people', pairs: 'layout', tidy: 'layout', taps: 'voice', golds: 'golden', events: 'event', evKinds: 'event', specs: 'premium', orders: 'order', projects: 'gift', moves: 'move', offH: 'till', raceFull: 'race', fests: 'festival', cardsN: 'premium', served: 'people', duosN: 'heart', starsN: 'fame' };
    const views = {
        cust(S) {
            const crowd = C.crowd(S, S.t);
            return `<p class="mk-tip">คนที่เดินอยู่ตอนคุณกลับมาเปิดตลาดจะสนิทขึ้นทีละครั้ง</p><div class="mk-book">${Object.keys(D.CUSTOMERS).map(id => {
                const x = D.CUSTOMERS[id], met = S.cust.includes(id), n = S.pals[id] || 0, lv = C.palLv(n), next = D.PAL_STEPS[lv], prev = lv ? D.PAL_STEPS[lv - 1] : 0, pic = A.later('stickers', id, 76) || A.custFace(id, 72);
                return `<button type="button" class="mk-stick${met ? '' : ' is-new'}${open === id ? ' on' : ''}" data-key="${id}" data-go="stick" data-id="${id}">${pic}<b>${met ? x.name : '???'}</b>${met ? `<small>${lv ? D.PAL_NAMES[lv - 1] : 'เพิ่งรู้จัก'}</small>${bar(next ? (n - prev) / (next - prev) : 1, 'mk-bar--thin')}${crowd.includes(id) ? '<i>เดินอยู่</i>' : ''}` : `<small>${x.hint}</small>`}${open === id && met ? `<span class="mk-story"><em>${x.text}</em>ชอบ${x.likes.map(c => D.CATS[c]).join(' และ')} มาคืนไหนขายดีขึ้น<br>${lv >= D.PAL_STORY ? x.story : `สนิทระดับ ${D.PAL_STORY} มีเรื่องเล่า`}${next ? `<br>อีก ${next - n} ครั้งถึง “${D.PAL_NAMES[lv]}”` : ''}</span>` : ''}</button>`;
            }).join('')}</div>`;
        },
        duo(S) {
            const on = C.duosOn(S);
            return `<p class="mk-tip">ให้สองคนนี้ยืนแผงติดกัน บน ล่าง ซ้าย หรือขวา</p><ul class="mk-list">${D.DUO_IDS.map(id => { const x = D.DUOS[id], have = x.who.map(w => Boolean(S.staff[w])); return `<li class="mk-item${on.includes(id) ? ' is-done' : ''}" data-key="${id}">${A.later('duos', id, 64) || `<span class="mk-pairpic">${x.who.map((w, i) => `<span class="${have[i] ? '' : 'mk-dim'}">${A.staffFace(w, 40)}</span>`).join('')}</span>`}<div class="mk-info"><b>${S.duos.includes(id) ? x.name : x.who.map(w => D.STAFF[w].name).join(' กับ ')}</b><small>${x.text}</small><small>${on.includes(id) ? 'กำลังทำงานอยู่' : have.every(Boolean) ? 'พร้อมแล้ว ย้ายมายืนติดกัน' : 'รออีก' + x.who.filter((w, i) => !have[i]).map(w => D.STAFF[w].name).join(' กับ ')}</small></div>${have.every(Boolean) && !on.includes(id) ? `<button type="button" class="mk-btn mk-btn--soft mk-btn--sm" ${UI.openTo('assign', ` data-st="${x.who[0]}" data-deep="1"`)}>จัด</button>` : ''}</li>`; }).join('')}</ul>`;
        },
        ach(S) {
            const ids = Object.keys(E.ACHIEVEMENTS), val = id => C.measure(S, E.ACHIEVEMENTS[id].stat), left = ids.filter(id => !S.ach.includes(id)).sort((a, b) => val(b) / E.ACHIEVEMENTS[b].n - val(a) / E.ACHIEVEMENTS[a].n);
            const row = (id, got) => { const a = E.ACHIEVEMENTS[id], v = Math.min(a.n, Math.floor(val(id))); return `<li class="mk-item${got ? ' is-done' : ''}" data-key="${id}">${icon(ACH_ICON[a.stat] || 'fame', 42)}<div class="mk-info"><b>${a.name}</b><small>${a.text}</small>${got ? '' : bar(v / a.n, 'mk-bar--thin')}</div>${got ? `<span class="mk-okmark">${UI.svg.check}</span>` : `<span class="mk-need">${v.toLocaleString('en-US')}/${a.n.toLocaleString('en-US')}</span>`}</li>`; };
            return `<p class="mk-tip">แต่ละอย่างได้ ${E.ACH_REWARD.tix} ตั๋ว กับรายได้ +1% ถาวร</p><h3>ใกล้สำเร็จ</h3><ul class="mk-list">${left.map(id => row(id, false)).join('')}</ul><h3>สำเร็จแล้ว ${S.ach.length}/${ids.length}</h3><ul class="mk-list">${S.ach.slice().reverse().map(id => row(id, true)).join('')}</ul>`;
        }
    };
    panel('album', {
        title: 'สมุดสะสม', enter(a) { if (a.tab) tab = a.tab; },
        body() { const S = St.S; return `<div class="mk-seg mk-seg--3" role="group" aria-label="หมวด">${[['cust', `ลูกค้า ${S.cust.length}/28`], ['duo', `คู่หู ${S.duos.length}/12`], ['ach', `สำเร็จ ${S.ach.length}`]].map(t => `<button type="button" data-go="albumTab" data-t="${t[0]}" aria-pressed="${tab === t[0]}">${t[1]}</button>`).join('')}</div><div data-key="${tab}">${views[tab](S)}</div>`; }
    });
    actions.albumTab = d => { tab = d.t; open = null; Snd.play('ui'); UI.refresh(); };
    actions.stick = d => { open = open === d.id ? null : d.id; Snd.play('ui'); UI.refresh(); };
})();

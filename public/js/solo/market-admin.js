/** ตลาดนัดไม่มีวันหลับ — /m ของแอดมินเว็บ (โหลดเฉพาะแอดมิน · server ตรวจสิทธิ์และจดบันทึกทุกคำสั่ง · เซฟที่ใช้แล้วไม่ติดอันดับ) */
(function () {
    'use strict';
    const C = window.MarketCore, D = window.MarketDefs, E = window.MarketEvents, St = window.MarketStore, Snd = window.MarketSound, UI = window.MarketUI, { panel, actions, snack, esc, fmt } = UI;
    let info = null, sure = false, busy = false;
    const b = (op, text, more) => `<button type="button" class="mk-btn mk-btn--soft" data-go="adm" data-op="${op}"${more || ''} ${busy ? 'disabled' : ''}>${text}</button>`;
    panel('admin', {
        title: '/m แอดมิน', enter() { sure = false; info = null; },
        body() {
            const S = St.S;
            return `<div class="mk-note"><span><b>${St.slot === 'test' ? 'เซฟทดสอบ' : 'เซฟจริง'}${S.debug ? ' · ไม่ติดอันดับแล้ว' : ''}</b><small>คำสั่งที่แก้เกมทำให้เซฟนี้ไม่ติดอันดับ และถูกจดไว้ในบันทึกแอดมิน</small></span>${`<button type="button" class="mk-btn mk-btn--sm" data-go="admSlot">${St.slot === 'test' ? 'กลับเซฟจริง' : 'ใช้เซฟทดสอบ'}</button>`}</div>
                <h3>เงิน</h3><div class="mk-adm">${b('cash', 'รายได้ 1 ชม.', ' data-minutes="60"')}${b('cash', 'รายได้ 1 วัน', ' data-minutes="1440"')}${b('cash', '1 ล้าน', ' data-log="6"')}${b('cash', '1 ล้านล้าน', ' data-log="12"')}</div>
                <h3>ข้ามเวลา (เหมือนปิดเกม)</h3><div class="mk-adm">${b('skip', '10 นาที', ' data-hours="0.17"')}${b('skip', '1 ชม.', ' data-hours="1"')}${b('skip', '8 ชม.', ' data-hours="8"')}${b('skip', '1 วัน', ' data-hours="24"')}${b('skip', '7 วัน', ' data-hours="168"')}</div>
                <h3>ปลดล็อก</h3><div class="mk-adm">${b('unlock', 'ทุกระบบ', ' data-what="features"')}${b('unlock', 'ทุกแผง', ' data-what="stalls"')}${b('unlock', 'ทุกคน', ' data-what="staff"')}${b('unlock', 'ทุกทำเล', ' data-what="locs"')}${b('goals', 'งานครบ + ย้ายได้')}${b('race', 'เริ่มตลาดจิ๋วใหม่')}</div>
                <h3>เหตุการณ์</h3><div class="mk-admrow"><select id="mkAdmEv" aria-label="เหตุการณ์">${E.EVENT_IDS.map(id => `<option value="${id}">${E.EVENTS[id].title}</option>`).join('')}</select>${b('event', 'เรียก')}</div>
                <h3>ดูของซ่อน</h3><div class="mk-adm">${b('reveal', 'เหตุการณ์ถัดไปกับโจทย์')}</div>${info ? `<dl class="mk-reveal">${info.map(x => `<dt>${esc(x[0])}</dt><dd>${esc(x[1])}</dd>`).join('')}</dl>` : ''}
                <h3>ล้างเซฟ</h3>${b('reset', sure ? 'แตะอีกครั้งเพื่อล้างทั้งหมด' : 'ล้างเซฟนี้')}`;
        }
    });
    actions.admin = () => { if (St.S) UI.open('admin'); };
    actions.admSlot = async () => { UI.close(); await St.open(St.slot === 'test' ? 'main' : 'test'); if (UI.hooks.state) UI.hooks.state(); snack(St.slot === 'test' ? 'ใช้เซฟทดสอบอยู่' : 'กลับมาเซฟจริงแล้ว'); };
    actions.adm = async d => {
        const x = {}; ['minutes', 'log', 'hours'].forEach(k => { if (d[k]) x[k] = Number(d[k]); }); if (d.what) x.what = d.what;
        if (d.op === 'event') x.id = document.getElementById('mkAdmEv').value;
        if (d.op === 'reset') { if (!sure) { sure = true; UI.refresh(); return; } x.confirm = true; sure = false; }
        busy = true; UI.refresh(); const r = await St.debug(d.op, x); busy = false;
        if (!r.success) { Snd.play('no'); snack(r.error || 'ทำไม่สำเร็จ ลองใหม่'); UI.refresh(); return; }
        if (r.reveal) { const v = r.reveal; info = [['เหตุการณ์ถัดไป', v.nextEvent ? E.EVENTS[v.nextEvent].title : '-'], ['เวลา', v.nextEventAt ? UI.until(v.nextEventAt) : 'รออยู่แล้ว'], ['เรื่องที่จะมีต่อ', v.followUps.map(q => E.EVENTS[q.id].title + ' ' + UI.until(q.at)).join(', ') || '-'], ['การ์ดที่จะได้เลือก', v.cardOffer.map(id => D.CARDS[id].name).join(', ')], ['ติดอันดับไหม', v.ranked ? 'ติด' : 'ไม่ติด'], ['คืนตลาดจิ๋ว', v.race.nights.join(' ')]]; }
        else { Snd.play('good'); snack(r.note || `ทำแล้ว เงิน ${fmt(St.S.cash)}`); }
        UI.pulse();
    };
    let typed = ''; document.addEventListener('keydown', e => { if (/input|select|textarea/i.test(e.target.tagName)) return; typed = (typed + e.key).slice(-2); if (typed === '/m') { typed = ''; actions.admin(); } });
    void C;
})();

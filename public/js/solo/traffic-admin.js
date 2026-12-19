/** สี่แยกวุ่นวาย — /m ของแอดมินเว็บ (ไฟล์นี้โหลดเฉพาะแอดมิน, server ตรวจสิทธิ์ซ้ำทุกคำสั่ง) */
document.addEventListener('DOMContentLoaded', function () {
    'use strict';
    const C = window.TrafficCore, D = window.TrafficDefs, A = window.TrafficArt, Store = window.TrafficStore, UI = window.TrafficUI;
    if (!UI) return;
    const play = UI.play;
    const opt = list => list.map(([v, t]) => `<option value="${v}">${t}</option>`).join('');
    async function run(action, detail, fn) {
        const error = await Store.debug(action, detail);
        if (error) { UI.snack(error); return; }
        if (fn && !fn()) UI.snack('ใช้ตอนนี้ไม่ได้'); else UI.snack('ทำแล้ว');
        if (!fn) open();
    }
    function open() {
        const live = play.game && !play.game.over;
        if (live) play.pause(true);
        const unlocked = Store.data().debugUnlock;
        UI.sheet(`<h2>/m แอดมิน</h2>
            <p class="tf-warnbox"><b>!</b><span>ใช้คำสั่งในเกมแล้ว รอบนั้น<strong>ไม่ถูกบันทึก</strong> ไม่ได้ดาว เหรียญ หรืออันดับ</span></p>
            <div class="tf-m-grid">
                <button class="tf-btn tf-btn--tonal" data-m="${unlocked ? 'lock' : 'unlock'}">${unlocked ? 'ล็อกด่านกลับ' : 'ปลดล็อกทุกด่าน'}</button>
                ${live ? `<button class="tf-btn tf-btn--tonal" data-m="reveal">ดูเหตุการณ์ล่วงหน้า</button>
                <button class="tf-btn tf-btn--tonal" data-m="hearts">หัวใจ +1</button>
                <button class="tf-btn tf-btn--tonal" data-m="skip" data-n="15">ข้าม 15 วิ</button>
                <button class="tf-btn tf-btn--tonal" data-m="skip" data-n="45">ข้าม 45 วิ</button>
                <button class="tf-btn tf-btn--tonal" data-m="win">ชนะเลย</button>` : ''}
            </div>
            ${live ? `<div class="tf-m-row"><select id="tfMEvent" aria-label="เหตุการณ์">${opt(C.EVENT_IDS.map(id => [id, D.EVENTS[id].title]))}</select><button class="tf-btn tf-btn--tonal" data-m="event">เรียก</button></div>
            <div class="tf-m-row"><select id="tfMCar" aria-label="รถ">${opt(D.VEHICLE_IDS.map(id => [id, D.VEHICLES[id].title]))}</select><select id="tfMPortal" aria-label="ทางเข้า">${opt([['', 'สุ่มทาง']].concat(play.game.portals.map((p, i) => [i, p.id])))}</select><button class="tf-btn tf-btn--tonal" data-m="spawn">ปล่อยรถ</button></div>
            <ol class="tf-m-list" id="tfMList">${C.forecast(play.game, true).sort((a, b) => a.inTicks - b.inTicks).slice(0, 8).map(e => `<li>${A.icon(A.EVENT_ICON[e.type], 22)}<span>${e.title}</span><b>${e.state === 'active' ? 'กำลังเกิด' : Math.ceil(e.inTicks / 30) + ' วิ'}</b></li>`).join('') || '<li><span>ยังไม่มีเหตุการณ์ในคิว</span></li>'}</ol>` : '<p>เข้าเล่นด่านก่อน จะมีคำสั่งเรียกเหตุการณ์ ปล่อยรถ และข้ามเวลา</p>'}
            <button class="tf-btn tf-btn--primary" data-m="close">${live ? 'เล่นต่อ' : 'ปิด'}</button>`, { cls: 'is-admin', onClose: back });
    }
    function back() { if (play.state === 'paused') play.resume(); }
    document.getElementById('tfSheet').addEventListener('click', e => {
        const b = e.target.closest('[data-m]');
        if (!b) return;
        const m = b.dataset.m, val = id => document.getElementById(id).value;
        if (m === 'close') { UI.close(); return; }
        if (m === 'unlock' || m === 'lock') run(m, 'all', null);
        else if (m === 'reveal') run(m, '', () => play.debug('reveal'));
        else if (m === 'hearts') run(m, '1', () => play.debug('dbgHeart', 0));
        else if (m === 'skip') run(m, b.dataset.n, () => play.debug('dbgSkip', Number(b.dataset.n)));
        else if (m === 'win') run(m, '', () => { UI.close(true); return play.debug('dbgWin', 0); });
        else if (m === 'event') { const id = val('tfMEvent'); run(m, id, () => play.debug('dbgEvent', C.debugEventTarget(id))); }
        else if (m === 'spawn') { const id = val('tfMCar'), p = val('tfMPortal'); run(m, id, () => play.debug('dbgSpawn', C.debugSpawnTarget(id, p === '' ? null : Number(p)))); }
    });
    document.getElementById('tfMBtn').addEventListener('click', open);
    // พิมพ์ /m ได้เหมือนทุกเกม
    let typed = '';
    document.addEventListener('keydown', e => { if (/input|select|textarea/i.test(e.target.tagName)) return; typed = (typed + e.key).slice(-2); if (typed === '/m') { typed = ''; open(); } });
    UI.onHub(() => { const top = document.querySelector('.tf-top'); if (top && !document.getElementById('tfMHub')) { const b = document.createElement('button'); b.type = 'button'; b.id = 'tfMHub'; b.className = 'tf-iconbtn tf-m'; b.textContent = '/m'; b.setAttribute('aria-label', 'เครื่องมือแอดมิน'); b.addEventListener('click', open); top.appendChild(b); } });
});

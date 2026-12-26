/* "บันทึกทุกอย่าง" ท้ายหน้าภาพรวม: เข้า/ออกห้อง ข้อผิดพลาด แอดมิน ฯลฯ
 * โหลดเมื่อกดเปิดเท่านั้น · ช่วงวัน/เกม/คน ใช้ตัวกรองของ adminPlays.js
 */

/* หนึ่งช่องในไฟล์ .csv: ข้อความที่ขึ้นต้นด้วย = + - @ ต้องไม่กลายเป็นสูตรตอนเปิดใน Excel (ไฟล์สถิติใน admin.ejs ใช้ตัวเดียวกัน) */
window.csvCell = value => '"' + String(value ?? '').replace(/^\s*[=+@-]/, "'$&").replace(/"/g, '""') + '"';

(() => {
    'use strict';
    const section = document.getElementById('insightRaw');
    if (!section || !window.AdminPlays) return;
    const $ = id => document.getElementById(id);
    const kind = $('insightKind'), search = $('insightSearch'), list = $('insightActivity');
    const number = value => (Number(value) || 0).toLocaleString('th-TH');
    const esc = value => String(value ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
    const date = value => { const d = new Date(value); return Number.isFinite(d.getTime()) ? d.toLocaleString('th-TH', { timeZone:'Asia/Bangkok', day:'numeric', month:'short', hour:'2-digit', minute:'2-digit' }) : '—'; };
    const kinds = {start:'เริ่มเล่น',end:'เล่นจบ',join:'เข้าห้อง',leave:'ออกห้อง',admin:'แอดมิน',error:'ข้อผิดพลาด',detail:'ระหว่างเล่น',abort:'หยุดกลางเกม',system:'ระบบ',chat:'แชท'};
    const paths = {
        start:'<path d="m9 5 11 7-11 7z"/>', end:'<path d="m5 12 4 4L19 6"/><path d="M20 12v7H4V3h11"/>',
        join:'<path d="M13 4h7v16h-7M3 12h12m-4-4 4 4-4 4"/>', leave:'<path d="M10 4H3v16h7m1-8h10m-4-4 4 4-4 4"/>',
        error:'<path d="m12 3 10 18H2zM12 9v5m0 3v1"/>', more:'<path d="m9 5 7 7-7 7"/>',
        detail:'<circle cx="12" cy="12" r="8"/><path d="M12 8v5m0 3v1"/>', admin:'<path d="m12 3 8 3v6c0 5-8 9-8 9s-8-4-8-9V6z"/>'
    };
    const icon = name => '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' + (paths[name] || paths.detail) + '</svg>';
    const avatar = player => window.renderPlayerAvatar ? window.renderPlayerAvatar(player,{size:28,className:'insights-profile',title:player.playerName || ''}) : '<span class="insights-avatar" aria-hidden="true">👤</span>';
    let page = 1, response = null, controller = null, timer, stale = true;
    async function load() {
        clearTimeout(timer);
        if (!section.open) { stale = true; return; }
        stale = false;
        controller?.abort();
        const mine = controller = new AbortController();
        const query = window.AdminPlays.query({ page:String(page), kind:kind.value === 'all' ? '' : kind.value, search:search.value.trim() });
        list.setAttribute('aria-busy','true'); $('insightError').hidden = true;
        try {
            const res = await fetch('/admin/api/insights?' + query, { credentials:'same-origin', cache:'no-store', signal:mine.signal });
            if (res.status === 401 || res.status === 403) throw new Error('หมดเวลาใช้งานแล้ว เข้าสู่ระบบแอดมินใหม่อีกครั้ง');
            const data = await res.json();
            if (!res.ok || !data.success) throw new Error(data.error || 'โหลดข้อมูลไม่สำเร็จ ลองอีกครั้ง');
            if (mine !== controller) return;
            response = data; page = data.activity.page; render(data.activity);
        } catch (error) {
            if (mine !== controller || error.name === 'AbortError') return;
            stale = true;
            $('insightError').textContent = error instanceof TypeError ? 'เชื่อมต่อเซิร์ฟเวอร์ไม่ได้ ลองรีเฟรชอีกครั้ง' : error.message; $('insightError').hidden = false;
        }
        if (mine === controller) list.setAttribute('aria-busy','false');
    }
    function render(activity) {
        // พื้นที่ฐานข้อมูลเคยใกล้เต็ม: วันเก่าเหลือเฉพาะเริ่ม/จบเกม (managers/activityTrim.js)
        const from = response.coverage?.completeFrom, since = from && new Date(from).toLocaleDateString('th-TH', { timeZone:'Asia/Bangkok', day:'numeric', month:'short', year:'numeric' });
        $('insightActivityMeta').textContent = number(activity.total) + ' รายการ' + (since ? ' · ก่อน ' + since + ' เหลือเฉพาะเริ่ม/จบเกม' : '');
        list.innerHTML = activity.rows.length ? activity.rows.map((e,index) => {
            const person = e.players.find(p => !p.playerId.startsWith('bot_')) || e.players[0];
            const player = person ? avatar(person) + '<button class="insights-player-link" type="button" data-player="' + esc(person.playerId) + '" title="' + esc(person.playerId) + '">' + esc(person.playerName || person.playerId) + '</button>' + (e.players.length > 1 ? '<small>+' + number(e.players.length-1) + '</small>' : '') : e.recordedNames?.length ? '<span class="insights-recorded-name" title="ชื่อจากประวัติเดิม">' + esc(e.recordedNames.join(', ')) + '</span>' : '<span class="insights-muted">' + (['system','admin','error'].includes(e.kind) ? 'ระบบ' : '—') + '</span>';
            return '<li class="insights-event"><div class="insights-event-line"><time datetime="' + esc(e.timestamp) + '">' + esc(date(e.timestamp)) + '</time><div class="insights-event-user">' + player + '</div><span class="insights-event-mode" title="' + esc(e.roomName || e.roomId || '') + '">' + esc(e.modeLabel || '—') + '</span><span class="insights-event-kind insights-event-kind--' + esc(e.kind) + '">' + icon(e.kind) + esc(kinds[e.kind] || e.kind) + '</span><button type="button" class="insights-button insights-icon-button insights-expand" data-detail="' + index + '" aria-expanded="false" aria-controls="insightDetail' + index + '" aria-label="ดูรายละเอียดกิจกรรม">' + icon('more') + '</button></div><div id="insightDetail' + index + '" class="insights-detail-body" hidden><div class="insights-event-message">' + esc(e.message) + '</div><div>' + esc(e.roomName || e.roomId || '') + (e.bot ? ' · มีบอท' : '') + (e.debug ? ' · ทดสอบ' : '') + '</div><div class="insights-detail-players">' + e.players.map(p => '<button class="insights-player-link" type="button" data-player="' + esc(p.playerId) + '" title="' + esc(p.playerId) + '">' + esc(p.playerName || p.playerId) + '</button>').join('') + '</div></div></li>';
        }).join('') : '<li class="insights-empty">ไม่พบกิจกรรม</li>';
        $('insightPage').textContent = number(activity.page) + ' / ' + number(activity.pages);
        $('insightPrev').disabled = activity.page <= 1; $('insightNext').disabled = activity.page >= activity.pages; $('insightExport').disabled = !activity.rows.length;
        $('insightClear').hidden = !search.value && kind.value === 'all';
    }
    const restart = () => { page = 1; load(); };
    section.addEventListener('toggle', () => { if (section.open && stale) load(); });
    document.addEventListener('plays:filter', restart);
    $('insightActivityFilters').addEventListener('submit', e => { e.preventDefault(); restart(); });
    kind.addEventListener('change', restart);
    search.addEventListener('input', () => { clearTimeout(timer); timer = setTimeout(restart,300); });
    $('insightPrev').addEventListener('click', () => { page--; load(); });
    $('insightNext').addEventListener('click', () => { page++; load(); });
    $('insightClear').addEventListener('click', () => { search.value = ''; kind.value = 'all'; restart(); });
    list.addEventListener('click', e => {
        const detail = e.target.closest('[data-detail]');
        if (!detail) return;
        const expanded = detail.getAttribute('aria-expanded') === 'true';
        detail.setAttribute('aria-expanded',String(!expanded)); $(detail.getAttribute('aria-controls')).hidden = expanded;
    });
    $('insightExport').addEventListener('click', () => {
        if (!response?.activity.rows.length) return;
        const rows=[['เวลาไทย','กิจกรรม','เกม','ห้อง','รหัสผู้เล่น','ข้อความ'],...response.activity.rows.map(e => [date(e.timestamp),kinds[e.kind] || e.kind,e.modeLabel,e.roomId,e.players.map(p => p.playerId).join(' | '),e.message])];
        const blob=new Blob(['\uFEFF'+rows.map(row => row.map(window.csvCell).join(',')).join('\r\n')],{type:'text/csv;charset=utf-8'});
        const url=URL.createObjectURL(blob), link=document.createElement('a');link.href=url;link.download='insider-activity-page-'+response.activity.page+'.csv';link.click();setTimeout(() => URL.revokeObjectURL(url),1000);
    });
})();

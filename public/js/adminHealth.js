/* การ์ดสุขภาพของเว็บ บนสุดของหน้าภาพรวม — ข้อความทั้งหมดมาจาก managers/healthWatch.js */
(() => {
    'use strict';
    const card = document.getElementById('adminHealth');
    if (!card) return;
    const EVERY = 60000;
    const esc = value => String(value ?? '').replace(/[&<>"']/g, c => ({ '&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&#39;' }[c]));
    const paths = {
        ok: '<circle cx="12" cy="12" r="9"/><path d="m8 12 3 3 5-6"/>',
        warning: '<path d="m12 3 10 18H2zM12 9v5m0 3v1"/>',
        serious: '<circle cx="12" cy="12" r="9"/><path d="M12 7v6m0 3v1"/>',
        lost: '<circle cx="12" cy="12" r="9"/><path d="M8 12h8"/>'
    };
    const icon = name => '<svg viewBox="0 0 24 24" aria-hidden="true">' + paths[name] + '</svg>';
    let painted = '';

    /** ไม่มีอะไรเปลี่ยน = ไม่วาดใหม่ (โปรแกรมอ่านหน้าจอจะได้ไม่พูดซ้ำทุกนาที) */
    function show(html) {
        if (html === painted) return;
        const open = card.querySelector('details')?.open;
        card.innerHTML = painted = html;
        const details = card.querySelector('details');
        if (details && open) details.open = true;
    }

    const trouble = text => show('<p class="health-wait" role="status">' + icon('lost') + esc(text) + '</p>');

    function paint(state) {
        const level = state.problems.length ? state.problems[0].level : 'ok', fact = id => state.facts.find(item => item.id === id) || {};
        const brief = ['สำรองล่าสุด ' + fact('backup').value, 'ฐานข้อมูล ' + (/\(([^)]+)\)/.exec(fact('database').value)?.[1] || fact('database').value), 'ข้อผิดพลาดใน 1 ชม. ' + fact('errors').value];
        show('<details class="health-card" data-level="' + level + '"><summary>' + icon(level) +
            '<strong role="status">' + (level === 'ok' ? 'ระบบปกติดี' : 'มีเรื่องต้องดู ' + state.problems.length + ' เรื่อง') + '</strong>' +
            '<span class="insights-muted">' + brief.map(esc).join(' · ') + '</span></summary>' +
            '<dl class="health-facts">' + state.facts.map(item => '<div><dt>' + esc(item.label) + '</dt><dd>' + esc(item.value) + (item.note ? '<small>' + esc(item.note) + '</small>' : '') + '</dd></div>').join('') + '</dl></details>' +
            (state.problems.length ? '<ul class="health-problems">' + state.problems.map(problem => '<li data-level="' + esc(problem.level) + '">' + icon(problem.level) + '<div><strong>' + esc(problem.title) + '</strong><p>' + esc(problem.detail) + '</p></div></li>').join('') + '</ul>' : ''));
    }

    async function load() {
        if (document.hidden) return;
        try {
            const response = await fetch('/admin/api/health', { credentials: 'same-origin', cache: 'no-store' });
            if (response.status === 401) return trouble('หมดเวลาใช้งานแล้ว เข้าสู่ระบบแอดมินใหม่อีกครั้ง');
            if (!response.ok) throw new Error('status ' + response.status);
            paint(await response.json());
        } catch (error) {
            trouble('ต่อเซิร์ฟเวอร์ไม่ได้ กำลังลองใหม่');
        }
    }
    load();
    setInterval(load, EVERY);
    document.addEventListener('visibilitychange', load);
})();

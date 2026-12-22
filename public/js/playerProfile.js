/* Shared public profile: the home screen and room lobby must show the same game results. */
(function (root, factory) {
    const api = factory();
    if (typeof module === 'object' && module.exports) module.exports = api;
    else root.PlayerProfile = api;
}(typeof window !== 'undefined' ? window : globalThis, function () {
    'use strict';
    const MODES = [
        ['insider', '🎯', 'Insider'], ['werewolf', '🐺', 'Werewolf'],
        ['blackmarket', '🎩', 'Black Market'], ['spyfall', '🕵️', 'Spyfall'],
        ['undercover', '🫥', 'คำใครไม่เหมือน'], ['coup', '👑', 'Coup'],
        ['avalon', '🏰', 'อวาลอน'], ['liar', '🃏', 'ไพ่โกหก'],
        ['poker5', '♠', 'ไพ่ 5 ใบ'], ['poker4', '♦', 'สี่ใบเก'],
        ['pokdeng', '🎴', 'ป๊อกเด้ง'], ['codenames', '🕵️', 'สายลับคำใบ้'],
        ['wavelength', '📡', 'คลื่นความคิด'], ['drawguess', '🎨', 'วาดแล้วทาย'],
        ['colorcards', '🃏', 'ไพ่ทิ้งสี'], ['setthi', '💰', 'เศรษฐี'],
        ['slave', '♠', 'สลาฟ'], ['mystery', '🔎', 'ปริศนาฆาตกรรม'],
        ['hilo', '🎲', 'ไฮโล'], ['fishprawncrab', '🦀', 'น้ำเต้าปูปลา'],
        ['dummy', '🃏', 'ดัมมี่'], ['liardice', '🎲', 'เต๋าโกหก'],
        ['party', '🫵', 'ใครน่าจะ…']
    ].map(([id, icon, label]) => ({ id, icon, label }));
    // ชื่อบทที่โชว์ · ค่าที่เก็บในประวัติคงเดิม
    const UNDERCOVER_ROLE_NOW = { 'พลเมือง': 'คนคำเดียวกัน', 'สายแฝง': 'คนคำแปลก', 'Mr. White': 'คนไม่มีคำ' };
    const ROLE_GROUPS = [
        { id: 'insider', rows: [['gameMasterCount', '👑 คนตอบ', null], ['traitorCount', '😈 คนแอบรู้คำ', 'winAsTraitor'], ['citizenCount', '👤 คนทาย', 'winAsCitizen']] },
        { id: 'werewolf', rows: [['werewolf', '🐺 หมาป่า'], ['seer', '🔮 ผู้หยั่งรู้'], ['doctor', '💊 หมอ'], ['villager', '👤 ชาวบ้าน']] },
        { id: 'blackmarket', rows: [['boss', '🎩 เจ้าพ่อ'], ['broker', '🕴️ นายหน้า'], ['smuggler', '🚚 คนส่งของ'], ['fixer', '🧹 คนเคลียร์ทาง'], ['hitman', '🔫 มือเก็บงาน'], ['mole', '🕶️ สายข่าว'], ['doubleAgent', '🃏 สองหน้า']] }
    ];
    const escape = value => String(value == null ? '' : value).replace(/[&<>"']/g, char => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[char]));
    const count = value => Number.isFinite(Number(value)) ? Math.max(0, Math.floor(Number(value))) : 0;
    const modeMeta = id => MODES.find(mode => mode.id === (id || 'insider')) || { id: 'other', icon: '🎮', label: 'เกมอื่น' };
    function date(value, withTime) {
        const parsed = new Date(value);
        if (!value || !Number.isFinite(parsed.getTime())) return '—';
        return parsed.toLocaleString('th-TH', { timeZone: 'Asia/Bangkok', day: 'numeric', month: 'short', year: '2-digit', ...(withTime ? { hour: '2-digit', minute: '2-digit' } : {}) });
    }
    /** สรุปเกมเดี่ยวเขียนไว้เตือนเจ้าตัว ("วันนี้ยังไม่ได้เล่น") — คนอื่นดูไม่ต้องเห็น */
    const soloText = summary => String(summary || '').split(' · ').filter(part => part && !part.startsWith('วันนี้')).join(' · ') || (summary ? 'เล่นแล้ว' : 'ยังไม่เคยเล่น');
    function historyDetail(game) {
        const mode = game.mode || 'insider';
        if (mode === 'slave') return game.resultText || [game.round ? 'รอบ ' + count(game.round) : '', game.place ? 'อันดับ ' + count(game.place) + '/4' : '', game.title || game.role || ''].filter(Boolean).join(' · ');
        if (game.resultText) return game.resultText;
        if (mode === 'werewolf') return 'ทีมชนะ: ' + (game.winnerLabel || (game.winner === 'werewolf' ? 'หมาป่า' : 'ชาวบ้าน'));
        if (mode === 'blackmarket') return 'เจ้าโต๊ะ: ' + (game.winnerLabel || '—');
        if (mode === 'spyfall') return [game.location ? 'สถานที่: ' + game.location : '', game.citizensWon ? 'จับสายลับได้' : 'สายลับรอด'].filter(Boolean).join(' · ');
        if (mode === 'mystery') return [game.caseTitle ? 'คดี ' + game.caseTitle : '', game.caughtAsKiller === true ? 'ฆาตกรโดนจับ' : game.caughtAsKiller === false ? 'ฆาตกรรอด' : game.votedKiller === true ? 'โหวตถูกตัว' : game.votedKiller === false ? 'โหวตพลาด' : ''].filter(Boolean).join(' · ');
        if (mode === 'undercover') return [game.civilianWord, game.undercoverWord].filter(Boolean).join(' / ');
        if (mode === 'insider') return [game.word ? 'คำ: ' + game.word : '', game.traitor ? 'คนแอบรู้คำ: ' + game.traitor : ''].filter(Boolean).join(' · ');
        return game.winnerName ? 'ผู้ชนะ: ' + game.winnerName : '';
    }
    function render(data, avatarHtml) {
        data = data || {};
        const stats = data.stats || {};
        const total = count(stats.totalGames), wins = count(stats.wins);
        // unranked = ใครน่าจะ… / โหมดร่วมมือ: โชว์แค่ "เล่น N" ไม่มีชนะ/%
        const played = MODES.map(mode => { const row = (stats.modeStats || {})[mode.id] || {}; return { ...mode, games: count(row.games), wins: count(row.wins), unranked: count(row.unranked) }; });
        const unplayed = played.filter(mode => mode.games === 0 && mode.unranked === 0);
        const ranked = played.filter(mode => mode.games > 0 || mode.unranked > 0).sort((a, b) => (b.games + b.unranked) - (a.games + a.unranked));
        const modesHtml = (ranked.length ? ranked.map(mode => {
            const games = count(mode.games), modeWins = count(mode.wins);
            if (!games) return `<div class="pp-mode" data-profile-mode="${mode.id}"><span>${mode.icon} ${mode.label}</span><span>เล่น ${count(mode.unranked)}</span></div>`;
            return `<div class="pp-mode" data-profile-mode="${mode.id}"><span>${mode.icon} ${mode.label}</span><span>${games} ${mode.id === 'slave' ? 'รอบ · คิง' : 'เกม · ชนะ'} ${modeWins}${mode.unranked ? ' · 🤝 เล่น ' + count(mode.unranked) : ''}<small>${Math.round(modeWins / games * 100)}%</small></span></div>`;
        }).join('') : '<p class="pp-empty">ยังไม่มีเกมที่เล่นจบ</p>') + (unplayed.length ? `<p class="pp-note">ยังไม่เคยเล่น ${unplayed.length} เกม</p><div class="pp-chips">${unplayed.map(mode => `<span data-profile-unplayed="${mode.id}">${mode.icon} ${mode.label}</span>`).join('')}</div>` : '');
        const solo = (Array.isArray(data.soloGames) ? data.soloGames : []).map(row => `<div class="pp-mode${row.summary ? '' : ' is-empty'}" data-profile-solo="${escape(row.id)}"><span>${escape(row.emoji || '🎮')} ${escape(row.title)}</span><span>${escape(soloText(row.summary))}</span></div>`).join('');
        const soloHtml = solo ? `<section class="pp-card"><h3>เกมเล่นคนเดียว</h3>${solo}</section>` : '';
        const roleHtml = ROLE_GROUPS.map(group => {
            const counts = group.id === 'insider' ? (stats.roleStats || {}) : ((stats.roleStats || {})[group.id] || {});
            const roleWins = group.id === 'insider' ? (stats.winByRole || {}) : ((stats.winByRole || {})[group.id] || {});
            const rows = group.rows.filter(([id]) => count(counts[id]) > 0).map(([id, label, winKey]) => `<div class="pp-mode"><span>${label}</span><span>${count(counts[id])} ครั้ง${winKey === null ? '' : ' · ชนะ ' + count(roleWins[winKey || id])}</span></div>`).join('');
            return rows ? `<details class="pp-roles"><summary>บทบาท ${modeMeta(group.id).label}</summary>${rows}</details>` : '';
        }).join('');
        const history = (Array.isArray(stats.gameHistory) ? stats.gameHistory : []).slice(0, 20);
        const historyRow = game => {
            const meta = modeMeta(game.mode);
            const placed = game.mode === 'slave' && count(game.place) >= 1 && count(game.place) <= 4;
            // ไม่นับอันดับ: ใครน่าจะ… = จบวง (อันดับในวง) · โหมดร่วมมือ = ชนะ/แพ้ทั้งทีม 🤝
            const outcome = placed ? 'อันดับ ' + count(game.place) + '/4'
                : game.mode === 'party' ? (count(game.rank) ? '#' + count(game.rank) + ' ในวง' : 'จบวง')
                : (game.coop ? '🤝 ' : '') + (game.won ? 'ชนะ' : 'แพ้');
            return `<li class="pp-game"><div class="pp-game-top"><strong>${meta.icon} ${meta.label}</strong><span class="pp-outcome${game.won ? ' is-win' : placed ? ' is-place' : ''}">${outcome}</span></div><p>${escape(historyDetail(game))}${game.mode !== 'slave' && game.role && game.role !== 'ไม่ทราบ' ? ' · ' + escape((game.mode === 'undercover' && UNDERCOVER_ROLE_NOW[game.role]) || (game.mode === 'spyfall' && game.role === 'พลเมือง' && 'คนรู้สถานที่') || game.role) : ''}</p><div class="pp-game-meta"><span>${escape(game.roomName || 'ห้องเกม')} · ${count(game.playerCount)} คน</span><time>${date(game.date, true)}</time></div></li>`;
        };
        const historyHtml = history.length
            ? `<ol class="pp-history">${history.slice(0, 5).map(historyRow).join('')}</ol>` + (history.length > 5 ? `<details class="pp-more"><summary>ดูย้อนหลังอีก ${history.length - 5} เกม</summary><ol class="pp-history">${history.slice(5).map(historyRow).join('')}</ol></details>` : '')
            : '<p class="pp-empty">ยังไม่มีประวัติให้ดู</p>';
        const color = /^#[\da-f]{6}$/i.test(data.color || '') ? data.color : '#d32f2f';
        return `<div class="pp-public"><div class="pp-card pp-header"><div class="pp-avatar">${avatarHtml || escape(data.avatar || '👤')}</div><div><h2 style="--pp-accent:${color}">${escape(data.playerName || 'ผู้เล่น')}</h2><p>เข้าร่วม ${date(data.createdAt)}<br>เล่นล่าสุด ${stats.lastPlayedAt ? date(stats.lastPlayedAt) : 'ยังไม่เคยเล่น'}</p></div></div><div class="pp-totals"><div class="pp-card"><b>${total}</b><span>เกม / รอบที่จบ</span></div><div class="pp-card"><b>${wins}</b><span>ชนะ</span></div><div class="pp-card"><b>${total ? Math.round(wins / total * 100) : 0}%</b><span>อัตราชนะ</span></div></div><section class="pp-card"><h3>เกมที่เล่น <small>เล่นแล้ว ${ranked.length} จาก ${MODES.length} เกม</small></h3>${modesHtml}${ranked.some(mode => mode.id === 'slave') ? '<p class="pp-note">สลาฟนับสถิติโต๊ะคนเล่น 4 คนเมื่อจบรอบ · อันดับ 1 (คิง) นับเป็นชนะ</p>' : ''}</section>${roleHtml ? `<section class="pp-card">${roleHtml}</section>` : ''}${soloHtml}<section class="pp-card"><h3>เกม / รอบล่าสุด</h3>${historyHtml}</section></div>`;
    }
    function show(targetPlayerId) {
        const jq = window.jQuery || window.$;
        jq.get('/api/player/' + encodeURIComponent(targetPlayerId) + '/profile', data => {
            const avatarHtml = window.PlayerAvatar ? window.PlayerAvatar.render(data, { size: 64 }) : '';
            window.Swal.fire({ title: '', html: render(data, avatarHtml), background: '#eef1f5', color: '#1b1f27', showConfirmButton: true, confirmButtonText: 'ปิด', confirmButtonColor: '#d32f2f', width: 680, customClass: { popup: 'pp-popup' } });
        }).fail(() => window.Swal.fire({ icon: 'error', title: 'ไม่พบข้อมูล', text: 'ไม่สามารถโหลดโปรไฟล์ได้', background: '#eef1f5', color: '#1b1f27', confirmButtonColor: '#d32f2f' }));
    }
    return { MODES, render, show };
}));

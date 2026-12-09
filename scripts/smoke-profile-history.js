/**
 * /api/player/:playerId/history — ประวัติทีละหน้า + กรองโหมด (โปรไฟล์ "โหลดเพิ่ม" / ชิปโหมด)
 *  - offset/limit ต่อกันไม่ซ้ำ · hasMore ถูก · limit เกิน 50 ถูกตัด · โหมดไม่รู้จัก = ทั้งหมด
 *  - html แถวชุดเดียวกับหน้าโปรไฟล์ (ใครน่าจะ… = อันดับในวง · ร่วมมือ = 🤝) · escape ชื่อห้อง
 *  - ผู้เล่นที่ไม่มี = 404 · /profile แสดงชิปโหมด + ปุ่มโหลดเพิ่ม
 * รัน: node scripts/smoke-profile-history.js (seed ข้อมูลในโฟลเดอร์ชั่วคราว ไม่แตะ data/)
 */
require('./isolateTestData');
const fs = require('fs');
const path = require('path');
const { runSmoke } = require('./bot-smoke-kit');

const PID = '5b1f0c2e-7d7a-4c1e-9a55-3f1c2b9d0e11';
const now = Date.now();
const history = [];
for (let i = 0; i < 45; i++) {
    const mode = i % 3 === 0 ? 'party' : (i % 3 === 1 ? 'codenames' : 'coup');
    history.push({
        mode,
        date: new Date(now - i * 60000).toISOString(),
        roomName: i === 0 ? '<img src=x onerror=alert(1)>' : 'ห้อง ' + i,
        role: mode === 'party' ? '👑 ตัวตึงของวง' : 'ผู้เล่น',
        won: mode === 'codenames',
        coop: mode === 'codenames' ? true : undefined,
        unranked: mode !== 'coup' ? true : undefined,
        rank: mode === 'party' ? 1 : undefined,
        hits: mode === 'party' ? 3 : undefined,
        playerCount: 4,
        resultText: 'แถว ' + i
    });
}
const dir = process.env.GAME_DATA_DIR;
fs.writeFileSync(path.join(dir, 'players.json'), JSON.stringify({
    [PID]: { playerId: PID, playerName: 'คนมีประวัติ', color: '#00bcd4', avatar: '🦊', avatarFrame: 'none', createdAt: new Date(now - 86400000).toISOString(), lastSeen: new Date(now).toISOString() }
}));
fs.writeFileSync(path.join(dir, 'playerStats.json'), JSON.stringify({
    [PID]: { playerId: PID, playerName: 'คนมีประวัติ', totalGames: 15, wins: 5, losses: 10, modeStats: { coup: { games: 15, wins: 5, losses: 10 }, party: { games: 0, unranked: 15 }, codenames: { games: 0, unranked: 15 } }, gameHistory: history, lastPlayedAt: history[0].date }
}));

runSmoke('PROFILE_HISTORY', {}, async ({ check, base }) => {
    const get = async q => {
        const res = await fetch(base + '/api/player/' + PID + '/history' + q);
        return { status: res.status, body: await res.json() };
    };
    const p1 = (await get('?offset=0&limit=20')).body;
    check.assert(p1.rows.length === 20 && p1.total === 45 && p1.hasMore === true && p1.offset === 0, 'หน้าแรก 20 แถวจาก 45 ' + JSON.stringify({ n: p1.rows.length, total: p1.total }));
    const p2 = (await get('?offset=20&limit=20')).body;
    const p3 = (await get('?offset=40&limit=20')).body;
    check.assert(p2.rows.length === 20 && p2.hasMore === true, 'หน้าสอง 20 แถว');
    check.assert(p3.rows.length === 5 && p3.hasMore === false, 'หน้าสุดท้าย 5 แถว ไม่มีต่อ');
    const all = [...p1.rows, ...p2.rows, ...p3.rows].map(r => r.resultText);
    check.assert(new Set(all).size === 45 && all[0] === 'แถว 0' && all[44] === 'แถว 44', 'สามหน้าต่อกันครบ ไม่ซ้ำ เรียงใหม่ไปเก่า');

    const party = (await get('?mode=party&limit=20')).body;
    check.assert(party.total === 15 && party.rows.every(r => r.mode === 'party') && party.mode === 'party', 'กรองโหมดใครน่าจะ…');
    check.assert(/#1 ในวง/.test(party.html) && !/>แพ้</.test(party.html), 'html ใครน่าจะ… = อันดับในวง ไม่ใช่แพ้');
    const cn = (await get('?mode=codenames&limit=5&offset=10')).body;
    check.assert(cn.rows.length === 5 && cn.total === 15 && cn.hasMore === false && /🤝 ชนะ/.test(cn.html), 'กรองโหมดร่วมมือ + หน้า + ป้าย 🤝');
    check.assert(['party', 'codenames', 'coup'].every(m => p1.modes.includes(m)), 'บอกโหมดที่มีในประวัติ');

    const capped = (await get('?limit=999')).body;
    check.assert(capped.limit === 50 && capped.rows.length === 45, 'limit สูงสุด 50');
    const unknown = (await get('?mode=nope')).body;
    check.assert(unknown.mode === null && unknown.total === 45, 'โหมดไม่รู้จัก = ทั้งหมด');
    const neg = (await get('?offset=-3&limit=abc')).body;
    check.assert(neg.offset === 0 && neg.limit === 20, 'ค่าผิด = ค่าเริ่ม');
    check.assert(!p1.html.includes('<img src=x') && p1.html.includes('&lt;img'), 'ชื่อห้องถูก escape');
    check.assert((p1.html.match(/class="pf-game"/g) || []).length === 20, 'html 20 แถว');

    const missing = await get('').then(() => fetch(base + '/api/player/nobody-here/history'));
    check.assert(missing.status === 404, 'ผู้เล่นที่ไม่มี = 404');

    const page = await fetch(base + '/profile?playerId=' + PID).then(r => r.text());
    check.assert(page.includes('id="pfHistoryMore"') && !/id="pfHistoryMore"[^>]*hidden/.test(page), 'หน้าโปรไฟล์มีปุ่มโหลดเพิ่ม');
    check.assert(page.includes('data-history-mode="party"') && page.includes('data-history-mode="codenames"'), 'หน้าโปรไฟล์มีชิปโหมด');
    check.assert((page.match(/class="pf-game"/g) || []).length === 20, 'หน้าโปรไฟล์แสดง 20 แถวแรก');
    const partyStat = (page.match(/data-unranked>[^<]*/) || [''])[0];
    check.assert(/เล่น 15/.test(partyStat), 'สถิติใครน่าจะ… = "เล่น 15" ' + partyStat);
    const partyItem = page.slice(page.indexOf('ใครน่าจะ…</span>'), page.indexOf('ใครน่าจะ…</span>') + 400);
    check.assert(!/pf-mode-rate|แพ้ 15|ชนะ 0/.test(partyItem), 'สถิติใครน่าจะ… ไม่มีชนะ/แพ้/%');
    const lb = await fetch(base + '/api/leaderboard?mode=party').then(r => r.json()).catch(() => null);
    const lbRows = Array.isArray(lb) ? lb : (lb && (lb.leaderboard || lb.players || lb.rows)) || [];
    check.assert(!lbRows.some(r => r.playerId === PID), 'ใครน่าจะ… ไม่อยู่ในลีดเดอร์บอร์ดรายโหมด');

    // เบราว์เซอร์: แท็บประวัติ → โหลดเพิ่ม → กรองโหมด (390×844 + ภาพ 360×740)
    if (process.env.SKIP_BROWSER) return;
    const { chromium } = require('playwright');
    const { SHOTS } = require('./endgame-probe');
    const browser = await chromium.launch({ headless: true });
    try {
        const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2 });
        await ctx.addInitScript(`try { sessionStorage.insiderPromoSeen = '1'; localStorage.setItem('insiderGamePlayerId', '${PID}'); } catch (e) {}`);
        const tab = await ctx.newPage();
        const errors = [];
        tab.on('pageerror', e => errors.push(e.message));
        await tab.goto(base + '/profile?playerId=' + PID, { waitUntil: 'domcontentloaded' });
        await tab.click('#tab-history');
        await tab.waitForSelector('#pfGames', { state: 'visible' });
        const rows = () => tab.$$eval('#pfGames .pf-game', els => els.length);
        check.assert(await rows() === 20, 'เบราว์เซอร์: 20 แถวแรก');
        const chipH = await tab.$eval('[data-history-mode]', el => el.getBoundingClientRect().height);
        check.assert(chipH >= 44, 'ชิปสูง ≥44px (' + chipH + ')');
        fs.mkdirSync(SHOTS, { recursive: true });
        await tab.screenshot({ path: path.join(SHOTS, 'profile-history-390.png') });
        await tab.click('#pfHistoryMore');
        await tab.waitForFunction(() => document.querySelectorAll('#pfGames .pf-game').length === 40);
        await tab.click('#pfHistoryMore');
        await tab.waitForFunction(() => document.querySelectorAll('#pfGames .pf-game').length === 45);
        check.assert(await tab.isHidden('#pfHistoryMore'), 'ครบแล้วปุ่มโหลดเพิ่มหาย');
        await tab.click('[data-history-mode="party"]');
        await tab.waitForFunction(() => document.querySelectorAll('#pfGames .pf-game').length === 15);
        check.assert(await tab.$eval('[data-history-mode="party"]', el => el.getAttribute('aria-pressed')) === 'true', 'ชิปที่เลือกติดสถานะ');
        check.assert(await tab.isHidden('#pfHistoryMore'), 'โหมดเดียว 15 แถว ไม่มีโหลดเพิ่ม');
        await tab.setViewportSize({ width: 360, height: 740 });
        await tab.evaluate(() => document.getElementById('pfHistoryChips').scrollIntoView({ block: 'start' }));
        await tab.waitForTimeout(400);
        await tab.screenshot({ path: path.join(SHOTS, 'profile-history-party-360.png') });
        const wide = await tab.evaluate(() => document.documentElement.scrollWidth - innerWidth);
        check.assert(wide <= 1, 'ไม่เลื่อนข้าง (' + wide + ')');
        check.assert(errors.length === 0, 'ไม่มี JS error: ' + errors.join(' | '));
    } finally {
        await browser.close();
    }
});

'use strict';
// การ์ดสุขภาพของเว็บในหน้าแอดมิน + แถบเตือนของแอดมินเว็บ ในเบราว์เซอร์จริง
//   node scripts/browser-admin-health.js
require('./isolateTestData');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { randomUUID } = require('node:crypto');
const { chromium } = require('playwright');

let checks = 0;
const ok = (value, label) => { assert.ok(value, label); checks++; };
const same = (actual, expected, label) => { assert.deepEqual(actual, expected, label); checks++; };
const root = path.join(__dirname, '..'), dir = process.env.GAME_DATA_DIR, sick = path.join(dir, 'sick'), preload = path.join(dir, 'preload.js');
const admin = randomUUID(), player = randomUUID(), at = new Date().toISOString();
const person = (playerId, playerName, isSiteAdmin) => ({ playerId, playerName, isSiteAdmin, color: '#3498db', avatar: '🐼', avatarFrame: 'none', approved: true, createdAt: at, lastSeen: at });
fs.writeFileSync(path.join(dir, 'players.json'), JSON.stringify({ [admin]: person(admin, 'แอดมินทดสอบ', true), [player]: person(player, 'ผู้เล่นทดสอบ', false) }));
// มีไฟล์ sick = บันทึกข้อมูลไม่ผ่าน + error ซ้ำที่ข้อความมีแท็ก HTML
fs.writeFileSync(preload, `const fs = require('node:fs'), health = require(${JSON.stringify(path.join(root, 'managers/healthWatch.js'))}), make = health.createHealthWatch;
    health.createHealthWatch = options => {
        const watch = make(options), sick = () => fs.existsSync(${JSON.stringify(sick)});
        let told = false;
        setInterval(() => {
            watch.report('save:wallets', sick() ? new Error('x') : null);
            if (sick() && !told) { told = true; for (let i = 0; i < 150; i++) watch.countError('<img src=x onerror="document.title=1"> ห้อง ' + i); }
        }, 20).unref();
        return watch;
    };`);

(async () => {
    const app = await require('./appTestServer')({ NODE_OPTIONS: `--require ${preload}`, HEALTH_CHECK_MS: '60' });
    const browser = await chromium.launch(require('./browserOptions')()), broken = [];
    try {
        const cookie = (name, value) => ({ name, value, url: app.base });
        const visit = async (id, extra = [], viewport = { width: 1280, height: 800 }) => {
            const context = await browser.newContext({ viewport, serviceWorkers: 'block' });
            await context.addCookies([cookie('insider_pid', encodeURIComponent('s:' + require('cookie-signature').sign(id, 'test-secret'))), ...extra]);
            const page = await context.newPage();
            page.on('pageerror', error => broken.push(error.message));
            return page;
        };
        const boss = await app.admin(), session = boss.cookie.split('; ').map(pair => pair.split(/=(.*)/)).filter(([name]) => name !== 'insider_pid').map(([name, value]) => cookie(name, value));
        const page = await visit(admin, session), card = page.locator('#adminHealth'), again = () => page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
        const problems = count => app.until(async () => (await (await boss.get('/admin/api/health')).json()).problems.length === count, count + ' problems', 8000);
        const text = async locator => (await locator.innerText()).replace(/\s+/g, ' ').trim();

        await page.goto(app.base + '/admin');
        await card.getByText('ระบบปกติดี').waitFor();
        ok(!(await card.locator('.health-facts').isVisible()) && await card.locator('.health-problems').count() === 0, 'one line while all is well');
        await card.locator('summary').click();
        ok(/บันทึกข้อมูล ผ่านหมด/.test(await text(card.locator('.health-facts'))), 'a click shows the figures');

        fs.writeFileSync(sick, '');
        await problems(2);
        await again();
        await card.getByText('มีเรื่องต้องดู 2 เรื่อง').waitFor();
        same(await card.locator('.health-problems strong').allInnerTexts().then(list => list.map(title => title.replace(/\d\d:\d\d/, '00:00'))), ['บันทึกข้อมูลไม่ผ่านตั้งแต่ 00:00', 'ข้อผิดพลาดซ้ำ 150 ครั้งใน 1 ชม.'], 'problems are listed, the serious one first');
        ok(await card.locator('.health-facts').isVisible(), 'and what was open stays open');
        same([await card.locator('img').count(), (await text(card.locator('.health-problems'))).includes('<img src=x'), await page.title() !== '1'], [0, true, true], 'the text of an error is only text');

        // บันทึกทุกอย่าง: ช่วงที่ลบรายการย่อยไปแล้วต้องบอกว่าทำไมมีน้อย
        const meta = page.locator('#insightActivityMeta'), listed = completeFrom => page.route('**/admin/api/insights?*', async route => {
            const answer = await route.fetch(), data = await answer.json();
            return route.fulfill({ response: answer, json: { ...data, coverage: { ...data.coverage, completeFrom } } });
        });
        await page.locator('#insightRaw summary').click();
        await meta.getByText(/^[\d,]+ รายการ$/).waitFor();
        await listed('2027-03-18');
        await page.locator('#insightKind').selectOption('start');
        await meta.getByText(/^[\d,]+ รายการ · ก่อน 18 มี\.ค\. 2570 เหลือเฉพาะเริ่ม\/จบเกม$/).waitFor();
        ok(true, 'the list of rows says from which day it is complete');
        await page.unroute('**/admin/api/insights?*');

        const phone = await visit(admin, session, { width: 320, height: 640 });
        await phone.goto(app.base + '/admin');
        await phone.locator('#adminHealth .health-problems').waitFor();
        same(await phone.evaluate(() => document.documentElement.scrollWidth - innerWidth), 0, 'fits a small phone');

        // แถบเตือนบนหน้าอื่น
        await phone.goto(app.base + '/rooms');
        const notice = phone.locator('#healthNotice');
        await notice.waitFor();
        ok(/^เว็บมีปัญหา บันทึกข้อมูลไม่ผ่านตั้งแต่ \d\d:\d\d ดูรายละเอียด/.test(await text(notice)) && new URL(await notice.locator('a').getAttribute('href'), app.base).pathname === '/admin', 'a site admin is told, with a link');
        same(await phone.evaluate(() => document.documentElement.scrollWidth - innerWidth), 0, 'the notice fits too');
        await phone.reload(); await notice.waitFor();
        ok(true, 'a page that is loaded again at once still shows it');
        await notice.getByRole('button').click();
        same(await notice.isVisible(), false, 'it can be closed');
        await phone.reload(); await phone.waitForLoadState('load');
        same([await notice.count(), await notice.isVisible()], [1, false], 'and stays away for hours');
        await phone.evaluate(() => localStorage.setItem('healthNoticeAt', String(Date.now() - 7 * 3600000)));
        await phone.reload(); await notice.waitFor();
        await phone.waitForFunction(() => Date.now() - Number(localStorage.getItem('healthNoticeAt')) < 60000, null, { timeout: 8000 });
        ok(true, 'then it comes back, and counts as seen after a few seconds');
        const other = await visit(player);
        await other.goto(app.base + '/rooms'); await other.waitForLoadState('load');
        same(await other.locator('#healthNotice').count(), 0, 'a player gets nothing');

        fs.rmSync(sick);
        await problems(1);
        await again();
        await card.getByText('มีเรื่องต้องดู 1 เรื่อง').waitFor();
        ok(await card.getByText('บันทึกข้อมูลไม่ผ่าน').count() === 0, 'a problem that is over leaves the list');
        await page.route('**/admin/api/health', route => route.abort()); await again();
        await card.getByText('ต่อเซิร์ฟเวอร์ไม่ได้').waitFor();
        await page.unroute('**/admin/api/health'); await page.context().clearCookies(); await again();
        await card.getByText('หมดเวลาใช้งานแล้ว').waitFor();
        ok(true, 'no answer and an old session are said plainly');
        same(broken, [], 'no script errors');
        console.log(`Health card in the browser: ${checks} checks passed`);
    } finally { await browser.close(); await app.stop(); }
})().catch(error => { console.error(error); process.exitCode = 1; });

/**
 * มือถือ 390×844: แก้ชื่อจากหน้าแรก/โปรไฟล์ และหัวห้องเปลี่ยนเกมในห้องเดิมโดยเพื่อนตามมาเอง
 * รัน: node scripts/browser-room-ux.js (ข้อมูลชั่วคราว ไม่แตะ production)
 */
require('./isolateTestData');
const assert = require('node:assert/strict');
const net = require('node:net');
const path = require('node:path');
const { spawn } = require('node:child_process');
const { randomUUID } = require('node:crypto');
const { chromium } = require('playwright');
const artifacts = require('./testArtifacts')('room-ux');

async function boot() {
    const port = await new Promise(resolve => { const s = net.createServer(); s.listen(0, '127.0.0.1', () => { const { port } = s.address(); s.close(() => resolve(port)); }); });
    const server = spawn(process.execPath, ['app.js'], { cwd: path.join(__dirname, '..'), env: { ...process.env, PORT: String(port), MONGO_URL: '', ALLOW_LEGACY_SOCKET_IDENTITY: '1' }, stdio: ['ignore', 'pipe', 'pipe'] });
    let logs = '';
    await new Promise((resolve, reject) => {
        const timer = setTimeout(() => { server.kill('SIGKILL'); reject(new Error('Server startup: ' + logs.slice(-800))); }, 30000);
        server.stdout.on('data', d => { logs += d; if (logs.includes('Server started on port ' + port)) { clearTimeout(timer); resolve(); } });
        server.stderr.on('data', d => { logs += d; });
    });
    return { server, base: 'http://127.0.0.1:' + port };
}

(async () => {
    const { server, base } = await boot();
    const errors = [];
    let browser;
    try {
        browser = await chromium.launch(require('./browserOptions')());
        const person = async (viewport = { width: 390, height: 844 }) => {
            const context = await browser.newContext({ viewport, hasTouch: true });
            await context.route('**/sound/bgm*', route => route.abort());
            const page = await context.newPage();
            page.on('pageerror', e => errors.push(e.message));
            page.id = randomUUID();
            await page.goto(`${base}/?playerId=${page.id}`, { waitUntil: 'load' });
            return page;
        };
        const shot = (page, name) => page.screenshot({ path: path.join(artifacts, name + '.png') });
        const fits = async (page, label) => assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), label + ': horizontal overflow');
        const bigEnough = async (locator, label) => { const b = await locator.boundingBox(); assert(b && b.height >= 43.5, `${label}: ${b && b.height}px`); return b; };

        // ---- ชื่อ ----
        const host = await person();
        const open = host.locator('.home-pass .ne-open');
        assert.match(await open.innerText(), /ตั้งชื่อของคุณ/, 'new guests are invited to choose a name');
        const box = await bigEnough(open, 'name button');
        assert(box.y + box.height < 844, 'name button is on the first screen');
        await shot(host, '1-home-guest');
        await open.tap();
        await host.locator('.ne-input').fill('ก');
        await host.evaluate(() => scrollTo(0, 0));
        const save = await host.locator('.ne-save').boundingBox();
        await host.touchscreen.tap(save.x + save.width / 2, save.y + save.height / 2); // แตะพิกัดจริง: locator.tap เลื่อนหน้าเอง
        assert.match(await host.locator('.ne-error').innerText(), /2 ตัวอักษร/);
        assert.equal(await host.evaluate(() => scrollY), 0, 'editing the name does not move the page');
        await shot(host, '2-home-edit');
        await fits(host, 'home editing');
        await host.locator('.ne-input').fill('เจ้าของห้อง');
        await host.locator('.ne-save').tap();
        await host.locator('.home-name', { hasText: 'เจ้าของห้อง' }).waitFor();
        assert.match(await open.innerText(), /เปลี่ยนชื่อ/);
        await shot(host, '3-home-named');

        const friend = await person({ width: 360, height: 640 });
        await friend.locator('.ne-open').tap();
        await friend.locator('.ne-input').fill('เจ้าของห้อง');
        await friend.locator('.ne-save').tap();
        await friend.locator('.ne-error:not(:empty)').waitFor();
        assert.match(await friend.locator('.ne-error').innerText(), /[ก-๙]/, 'taken name explains itself in Thai');
        await friend.locator('.ne-cancel').tap();
        await friend.goto(base + '/profile', { waitUntil: 'load' });
        await friend.locator('.ne-open').tap();
        await fits(friend, 'profile editing 360');
        await friend.locator('.ne-input').fill('<b>เพื่อน</b>');
        await friend.locator('.ne-save').tap();
        await friend.waitForFunction(() => document.querySelector('.ne-error').textContent || document.getElementById('pfName').textContent.includes('เพื่อน'));
        assert.equal(await friend.locator('#pfName b').count(), 0, 'names are never rendered as HTML');
        if (await friend.locator('.ne-form').isVisible()) { await friend.locator('.ne-input').fill('เพื่อนซี้'); await friend.locator('.ne-save').tap(); await friend.locator('.ne-open').waitFor(); }
        await shot(friend, '4-profile');
        await friend.reload();
        assert.match(await friend.locator('#pfName').innerText(), /เพื่อน/, 'name is saved');
        console.log('ok - names: home, profile, errors');

        // ---- เปลี่ยนเกม ----
        await host.goto(base + '/rooms?mode=werewolf', { waitUntil: 'load' });
        await host.waitForSelector('#roomSetupStep:not([hidden])');
        await host.locator('.room-popup .swal2-confirm').tap();
        await host.waitForURL(/\/room\//);
        await host.locator('#btnChangeGame').waitFor();
        const roomUrl = host.url();
        await friend.goto(roomUrl, { waitUntil: 'load' });
        await friend.waitForFunction(() => document.body.innerText.includes('เจ้าของห้อง'), null, { timeout: 10000 });
        assert.equal(await friend.locator('#btnChangeGame').isVisible(), false, 'only the host can change the game');
        const button = await bigEnough(host.locator('#btnChangeGame'), 'change game button');
        assert(button.y + button.height < 844, 'change game is on the first screen');
        await fits(host, 'lobby');
        await shot(host, '5-lobby');
        await host.locator('#btnChangeGame').tap();
        await host.locator('.game-pick-popup .mode-quick-card').first().waitFor();
        assert.equal(await host.locator('.game-pick-popup .mode-quick-card').count(), 23);
        assert(await host.locator('.game-pick-popup [data-mode-id="werewolf"]').isDisabled(), 'current game is marked');
        await host.waitForTimeout(900);
        await fits(host, 'picker');
        await shot(host, '6-picker');
        await host.locator('.game-pick-popup [data-mode-id="undercover"]').tap();
        for (const [page, who] of [[host, 'host'], [friend, 'friend']]) {
            await page.waitForFunction(() => document.querySelector('[data-game-mode="undercover"]') && document.getElementById('btnChangeGame'), null, { timeout: 10000 });
            assert.equal(new URL(page.url()).pathname, new URL(roomUrl).pathname, who + ' stays in the same room');
        }
        await host.waitForFunction(() => document.body.innerText.includes('เพื่อน'));
        assert.equal(await host.locator('#roomTitleText').innerText(), 'คำใครไม่เหมือน');
        await shot(host, '7-changed-host');
        await shot(friend, '8-changed-friend');
        // หัวห้องส่งต่อสิทธิ์ → เพื่อนเห็นปุ่มทันที
        await host.evaluate(id => new Promise(done => { window.appSocket.emit('transferAdmin', { newAdminId: id, newAdminPlayerId: id }, done); setTimeout(done, 1500); }), friend.id);
        await friend.locator('#btnChangeGame').waitFor({ state: 'visible', timeout: 8000 });
        assert.equal(await host.locator('#btnChangeGame').isVisible(), false, 'old host loses the button');
        const wide = await person({ width: 1280, height: 860 });
        await wide.goto(roomUrl, { waitUntil: 'load' });
        await fits(wide, 'lobby desktop');
        await shot(wide, '9-desktop');
        assert.deepEqual(errors, []);
        console.log('ok - change game: same room, friend follows, host only');
        console.log('PASS room ux · ' + artifacts);
    } finally {
        if (browser) await browser.close();
        server.kill('SIGKILL');
    }
})().then(() => process.exit(0)).catch(e => { console.error('FAIL', e.stack || e); process.exit(1); });

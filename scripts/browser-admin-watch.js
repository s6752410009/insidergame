/** Ghost เห็นกระดานจริงทุกโหมดแบบอ่านอย่างเดียว · ข้อมูลชั่วคราว ไม่แตะ production */
require('./isolateTestData');
const assert = require('node:assert/strict');
const path = require('node:path');
const net = require('node:net');
const { spawn } = require('node:child_process');
const { randomUUID } = require('node:crypto');
const { chromium } = require('playwright');
const { io } = require('socket.io-client');
const { getAvailableGameModes } = require('../games/engineRegistry');
const artifacts = require('./testArtifacts')('admin-watch');
const delay = ms => new Promise(r => setTimeout(r, ms));
const PASS = 'watch-' + randomUUID();
let server, base, logs = '';
const ack = (s, e, d = {}) => new Promise((ok, no) => s.timeout(8000).emit(e, d, (err, r) => err ? no(new Error('ack ' + e)) : ok(r)));
async function until(fn, label, ms = 12000) { const end = Date.now() + ms; while (Date.now() < end) { const v = await fn(); if (v) return v; await delay(80); } throw new Error('timeout: ' + label); }
async function boot() {
    const port = await new Promise(r => { const p = net.createServer(); p.listen(0, '127.0.0.1', () => { const n = p.address().port; p.close(() => r(n)); }); });
    base = 'http://127.0.0.1:' + port;
    server = spawn(process.execPath, ['app.js'], { cwd: path.join(__dirname, '..'), stdio: ['ignore', 'pipe', 'pipe'],
        env: { ...process.env, PORT: String(port), NODE_ENV: 'test', MONGO_URL: '', MONGODB_URI: '', ADMIN_PASSWORD: PASS, ALLOW_LEGACY_SOCKET_IDENTITY: '1', INSIDER_DEV_FAST: '0' } });
    server.stdout.on('data', c => logs += c); server.stderr.on('data', c => logs += c);
    await until(() => logs.includes('Server started on port ' + port), 'boot', 30000);
}
async function client() {
    const socket = io(base, { transports: ['websocket'], forceNew: true, reconnection: false }), c = { id: randomUUID(), socket, events: {} };
    socket.onAny((e, p) => { c.events[e] = p; });
    await new Promise(r => socket.once('connect', r)); socket.emit('initPlayer', c.id); await delay(60); return c;
}
async function watchMode(context, mode) {
    const problems = [], players = [];
    const n = Math.max(mode.minPlayers, Math.min(4, mode.maxPlayers));
    for (let i = 0; i < n; i++) players.push(await client());
    const host = players[0];
    const made = await ack(host.socket, 'createRoom', { playerId: host.id, name: 'watch ' + mode.id, gameMode: mode.id, maxPlayers: Math.max(n, mode.minPlayers) });
    assert(made.success, mode.id + ' create ' + made.error);
    const roomId = made.roomId;
    for (const p of players.slice(1)) assert((await ack(p.socket, 'joinRoom', { roomId, playerId: p.id })).success);
    for (const p of players) p.socket.emit('setRoom', { roomId, playerId: p.id });
    await delay(200);
    if (mode.id === 'codenames') await ack(host.socket, 'codenames_shuffleTeams', {});
    const started = await ack(host.socket, 'startGameFromLobby', { roomId });
    assert(started.success, mode.id + ' start ' + started.error);
    await until(() => host.events.gameStarting, mode.id + ' gameStarting');
    for (const p of players) p.socket.emit('setRoom', { roomId, playerId: p.id });
    await delay(300);
    const page = await context.newPage();
    page.on('pageerror', e => problems.push(e.message));
    let requested = 0; page.on('request', r => { if (r.url().includes('/admin/watch/')) requested++; });
    await page.goto(base + '/admin/observe/' + roomId);
    const frame = await until(() => page.frames().find(f => f.url().includes('/admin/watch/')), mode.id + ' frame');
    await frame.waitForLoadState('domcontentloaded');
    await until(() => frame.evaluate(() => !!window.installSpectatorSocket && !!window.appSocket && window.appSocket.connected).catch(() => false), mode.id + ' spectator connected');
    await delay(1200);
    const info = await frame.evaluate(() => ({ origin: self.origin, text: document.body.innerText.trim().length, storage: Object.prototype.toString.call(localStorage) }));
    assert.equal(info.origin, 'null', mode.id + ' board runs in an opaque origin');
    assert(info.text > 60, mode.id + ' board renders content: ' + info.text);
    const views = await page.locator('.ao-view').count();
    assert.equal(views, mode.id === 'slave' ? 0 : n, mode.id + ' one view per player');
    await page.screenshot({ path: path.join(artifacts, mode.id + '.png') });
    // เปิดดูแล้วผู้เล่นตัวจริงต้องไม่หลุด และรับ update ต่อได้
    assert(players.every(p => p.socket.connected && !p.events.kickedFromRoom), mode.id + ' players undisturbed');
    // อัปเดตสด: ผู้เล่นคนสุดท้ายส่งแชท กระดานที่ดูอยู่ต้องได้ event
    await frame.evaluate(() => { window.__got = 0; window.appSocket.onAny(() => { window.__got++; }); });
    players[n - 1].socket.emit('sendMessage', { message: 'สวัสดี', roomId });
    players[n - 1].socket.emit('setRoom', { roomId, playerId: players[n - 1].id });
    await until(() => frame.evaluate(() => window.__got > 0), mode.id + ' live event');
    if (mode.id !== 'slave') {
        await page.locator('.ao-view').nth(1).click();
        await until(() => page.frames().some(f => f.url().includes('/admin/watch/' + roomId + '/' + players[1].id)), mode.id + ' switch view');
        await delay(900);
    }
    if (requested > 3) problems.push('reload loop: ' + requested);
    // โจมตี: socket ผู้ดูสั่งอะไรไม่ได้
    const html = await (await context.request.get(base + '/admin/watch/' + roomId + '/' + host.id)).text();
    const token = (/data-spectator-token="([a-f0-9]+)"/.exec(html) || [])[1];
    assert(token, mode.id + ' token');
    if (mode.id === 'slave') {
        assert(!JSON.stringify(html).includes('"hand":[{'), 'slave watch page carries no hand');
        const ghost = io(base, { transports: ['websocket'], forceNew: true, reconnection: false, auth: { spectatorToken: token } });
        const state = await new Promise((r, no) => { ghost.once('slaveState', r); setTimeout(() => no(new Error('slaveState')), 4000); });
        assert.equal(state.self, null, 'slave spectator has no private hand'); ghost.disconnect();
    }
    const evil = io(base, { transports: ['websocket'], forceNew: true, reconnection: false, auth: { spectatorToken: token } });
    await new Promise(r => evil.once('connect', r));
    for (const e of ['initPlayer', 'setRoom', 'leaveRoom']) evil.emit(e, { roomId, playerId: host.id });
    const answered = await new Promise(r => evil.timeout(700).emit('resetGame', { roomId }, err => r(!err)));
    assert(!answered && host.socket.connected, mode.id + ' spectator socket is inert'); evil.disconnect();
    const anon = await fetch(base + '/admin/watch/' + roomId + '/' + host.id); assert.equal(anon.status, 403, 'anonymous denied');
    await page.close();
    players.forEach(p => p.socket.disconnect());
    return problems;
}
(async () => {
    let browser, failed = 0;
    try {
        await boot();
        browser = await chromium.launch({ ...require('./browserOptions')() });
        const context = await browser.newContext({ viewport: { width: 1366, height: 900 } });
        const login = await context.request.post(base + '/admin/login', { form: { password: PASS } }); assert(login.ok());
        const only = process.env.WATCH_MODES && process.env.WATCH_MODES.split(',');
        for (const mode of getAvailableGameModes().filter(m => !only || only.includes(m.id))) {
            try {
                const problems = await watchMode(context, mode);
                if (problems.length) { failed++; console.log('FAIL', mode.id, [...new Set(problems)].join(' | ')); } else console.log('PASS', mode.id);
            } catch (e) { failed++; console.log('FAIL', mode.id, e.message.split('\n')[0]); }
        }
        // logout ต้องหยุดการดูทันที
        const c = await client(), other = await ack(c.socket, 'createRoom', { playerId: c.id, name: 'x', gameMode: 'insider' });
        c.socket.emit('setRoom', { roomId: other.roomId, playerId: c.id });
        assert.equal((await context.request.get(base + '/admin/watch/' + other.roomId + '/' + c.id)).status(), 200);
        await context.request.get(base + '/admin/logout');
        assert.equal((await context.request.get(base + '/admin/watch/' + other.roomId + '/' + c.id)).status(), 403, 'logout revokes'); console.log('PASS logout revokes');
        c.socket.disconnect();
        // หน้าแรก
        const p = await client(); await ack(p.socket, 'createRoom', { playerId: p.id, name: 'online', gameMode: 'insider' });
        for (const [label, viewport] of [['desktop', { width: 1280, height: 900 }], ['mobile', { width: 390, height: 844 }]]) {
            const ctx = await browser.newContext({ viewport }), page = await ctx.newPage(), errs = [];
            page.on('pageerror', e => errs.push(e.message));
            await page.goto(base, { waitUntil: 'networkidle' });
            assert.equal(await page.locator('.home-fab:visible').count(), 3, 'three FABs');
            await page.waitForFunction(() => /\d/.test(document.getElementById('homeOnlineCount').textContent) && document.querySelector('#homeOnlineList li'), null, { timeout: 18000 });
            assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), 'no overflow');
            await page.screenshot({ path: path.join(artifacts, 'home-' + label + '.png') });
            await page.locator('#donateBtn').click(); await page.waitForSelector('.donate-modal.show');
            assert.deepEqual(errs, []); await ctx.close();
        }
        console.log('PASS home FABs + online'); p.socket.disconnect();
    } catch (e) { failed++; console.error(e.stack); console.error(logs.slice(-1200)); }
    finally { await browser?.close(); server?.kill('SIGTERM'); process.exitCode = failed ? 1 : 0; setTimeout(() => process.exit(), 1500); }
})();

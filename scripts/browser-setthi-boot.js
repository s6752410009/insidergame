#!/usr/bin/env node
/** เปิดกระดานเศรษฐีระหว่างนับถอยหลังเริ่มเกม: state แรกยังไม่มีที่นั่ง หมากต้องวางครบเมื่อ state จริงมา และไม่มี error */
require('./isolateTestData');
const { spawn } = require('node:child_process');
const net = require('node:net');
const path = require('node:path');
const { randomUUID } = require('node:crypto');
const { io } = require('socket.io-client');
const { chromium } = require('playwright');
const ROOT = path.join(__dirname, '..');
const delay = ms => new Promise(resolve => setTimeout(resolve, ms));
const ack = (s, e, d) => new Promise((ok, no) => s.timeout(12000).emit(e, d, (err, res) => err ? no(err) : ok(res)));
let child, output = '';
async function main() {
    const port = await new Promise(resolve => { const srv = net.createServer().listen(0, '127.0.0.1', () => { const p = srv.address().port; srv.close(() => resolve(p)); }); });
    const base = 'http://127.0.0.1:' + port;
    child = spawn(process.execPath, [path.join(ROOT, 'app.js')], { cwd: ROOT, env: { ...process.env, PORT: String(port), NODE_ENV: 'test', MONGO_URL: '', MONGODB_URI: '', ALLOW_LEGACY_SOCKET_IDENTITY: '1', INSIDER_DEV_FAST: '0' } });
    child.stdout.on('data', d => { output += d; }); child.stderr.on('data', d => { output += d; });
    while (!output.includes('Server started on port ' + port)) await delay(50);
    const browser = await chromium.launch(require("./browserOptions")());
    try {
        // ข้อผิดพลาดเกิดตามจังหวะโหลดฟอนต์ เลยวนหลายรอบ (ก่อนแก้: พังราว 1 ใน 3)
        for (const width of [390, 390, 390, 390, 390, 390, 1280, 1280]) {
            const players = [];
            for (let i = 0; i < 3; i++) {
                const id = randomUUID();
                const s = io(base, { transports: ['websocket'], forceNew: true, reconnection: false });
                await new Promise(resolve => s.on('connect', resolve));
                s.emit('initPlayer', id); await delay(100);
                players.push({ id, s });
            }
            const made = await ack(players[0].s, 'createRoom', { playerId: players[0].id, name: 'boot', gameMode: 'setthi', maxPlayers: 4 });
            for (const p of players.slice(1)) await ack(p.s, 'joinRoom', { roomId: made.roomId, playerId: p.id });
            for (const p of players) p.s.emit('setRoom', { roomId: made.roomId, playerId: p.id });
            await delay(400);
            const page = await browser.newPage({ viewport: { width, height: 844 } });
            const errors = [];
            page.on('pageerror', e => errors.push(e.message));
            if (!(await ack(players[0].s, 'startGameFromLobby', { roomId: made.roomId })).success) throw new Error('start failed');
            // เปิดทันทีระหว่างนับถอยหลัง — HTML ได้ state ที่ยังไม่มีที่นั่ง
            await page.goto(`${base}/game/${made.roomId}?playerId=${players[1].id}`);
            const bootSeats = await page.evaluate(() => (window.SETTHI_BOOT.state?.seats || []).length);
            await page.waitForFunction(() => (window.__setthi.state()?.seats || []).length === 3, null, { timeout: 15000 });
            await page.waitForFunction(() => !window.__setthi.running(), null, { timeout: 20000 });
            await page.evaluate(() => document.fonts.ready);
            await delay(300);
            const placed = await page.$$eval('.st-tokens .st-token', els => els.filter(el => /translate\(/.test(el.style.transform)).length);
            console.log(`${width}px: boot seats ${bootSeats}, tokens placed ${placed}/3, errors ${errors.length}`);
            if (bootSeats !== 0) throw new Error('test did not reach the countdown window (boot state already had seats)');
            if (errors.length) throw new Error(`${width}px page errors: ${errors.join(' | ')}`);
            if (placed !== 3) throw new Error(`${width}px: only ${placed}/3 tokens placed on the board`);
            await page.close();
            players.forEach(p => p.s.disconnect());
        }
        console.log('PASS setthi boot during countdown');
    } finally { await browser.close(); }
}
main().catch(error => { console.error(error.message || error); process.exitCode = 1; }).finally(() => { if (child) child.kill('SIGTERM'); setTimeout(() => process.exit(), 500); });

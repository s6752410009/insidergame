/**
 * สายลับคำใบ้: เจ้าของห้องคนเดียว + บอท 3 ตัว ที่ 390×844 ในเบราว์เซอร์จริง
 * สร้างห้อง → เพิ่มบอท 3 → ห้องรอเห็นบอทในทีม + ปุ่มเริ่มกดได้ (สุ่มทีมรวมบอท) → เริ่ม → กระดานขึ้น → บอทลงมือภายใน 30 วิ
 * รัน: node scripts/browser-codenames-bots-lobby.js
 */
const path = require('path');
const fs = require('fs');
const os = require('os');
if (!process.env.GAME_DATA_DIR) {
    process.env.GAME_DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'cn-bots-lobby-'));
    process.on('exit', () => { try { fs.rmSync(process.env.GAME_DATA_DIR, { recursive: true, force: true }); } catch (e) { /* ignore */ } });
}
if (!process.env.WALLETS_FILE) process.env.WALLETS_FILE = path.join(process.env.GAME_DATA_DIR, 'wallets.json');
require('./isolateTestData');
const { spawn } = require('child_process');
const { randomUUID } = require('crypto');
const { chromium } = require('playwright');

const PORT = Number(process.env.CODENAMES_BOTS_LOBBY_PORT) || 8823;
const delay = ms => new Promise(r => setTimeout(r, ms));
let checks = 0;
function assert(c, m) { if (!c) throw new Error(m); checks += 1; }

function bootServer(port) {
    const child = spawn(process.execPath, [path.join(__dirname, '..', 'app.js')], {
        cwd: path.join(__dirname, '..'),
        env: { ...process.env, PORT: String(port) },
        stdio: ['ignore', 'pipe', 'pipe']
    });
    let logs = '';
    return new Promise((res, rej) => {
        const t = setTimeout(() => { child.kill('SIGKILL'); rej(new Error('server timeout\n' + logs.slice(-600))); }, 30000);
        child.stdout.on('data', c => { logs += c; if (String(c).includes(`Server started on port ${port}`)) { clearTimeout(t); res(child); } });
        child.stderr.on('data', c => { logs += c; });
        child.once('exit', code => { clearTimeout(t); rej(new Error('server exited ' + code + '\n' + logs.slice(-600))); });
    });
}
async function waitFor(fn, ms, label) {
    const until = Date.now() + ms;
    while (Date.now() < until) { const v = await fn(); if (v) return v; await delay(100); }
    throw new Error('รอไม่ถึง: ' + label);
}

(async () => {
    const server = await bootServer(PORT);
    const base = `http://127.0.0.1:${PORT}`;
    const browser = await chromium.launch();
    try {
        const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
        await ctx.addInitScript(() => {
            try { sessionStorage.setItem('insiderPromoSeen', '1'); localStorage.setItem('ig-firstplay-codenames', '1'); } catch (e) { /* ignore */ }
        });
        const page = await ctx.newPage();
        const errors = [];
        page.on('pageerror', e => errors.push(e.message));
        page.on('dialog', d => d.dismiss().catch(() => {}));
        await page.goto(`${base}/?playerId=${randomUUID()}`, { waitUntil: 'domcontentloaded' });
        await delay(400);
        const created = await page.evaluate(async () => {
            const res = await fetch('/api/rooms', { method: 'POST', credentials: 'same-origin', headers: { 'Content-Type': 'application/json', Accept: 'application/json' }, body: JSON.stringify({ name: 'สายลับคำใบ้', gameMode: 'codenames', maxPlayers: 12, codenamesClueSeconds: 120, codenamesGuessSeconds: 0 }) });
            return res.json();
        });
        assert(created && created.success && created.roomId, 'สร้างห้อง: ' + JSON.stringify(created));
        await page.goto(`${base}/room/${created.roomId}`, { waitUntil: 'domcontentloaded' });
        await page.waitForSelector('#btnGroupAddBots:visible', { timeout: 10000 });
        await waitFor(() => page.evaluate(() => document.querySelectorAll('[data-cn-pick]').length >= 4), 10000, 'team panel');

        for (let n = 1; n <= 3; n += 1) {
            await page.click('#btnGroupAddBots');
            await waitFor(() => page.evaluate(k => document.querySelectorAll('.cnl-name').length >= k, n), 8000, 'bot ' + n + ' seated');
        }
        const bots = await page.evaluate(() => Array.from(document.querySelectorAll('.cnl-name')).filter(el => /🤖/.test(el.textContent)).length);
        assert(bots === 3, 'บอท 3 ตัวต้องโผล่ในช่องทีม: ' + bots);

        // เจ้าของห้องยังไม่เลือกทีม → เหตุผลต้องเป็น "ยังไม่ได้เลือกทีม" ไม่ใช่ "ต้องมีผู้เล่นออนไลน์อย่างน้อย 2 คน"
        const status = await page.$eval('#lobbyStatusText', el => el.textContent);
        assert(!/ออนไลน์อย่างน้อย/.test(status) && /ยังไม่ได้เลือกทีม/.test(status), 'เหตุผลบล็อกต้องนับบอท: ' + status);

        await page.click('[data-cn-shuffle]');
        await page.waitForSelector('.swal2-popup', { timeout: 1500 }).then(() => page.click('.swal2-confirm')).catch(() => {});
        await waitFor(() => page.evaluate(() => !document.getElementById('btnStartGameLobby').disabled), 8000, 'start enabled after shuffle');
        const after = await page.evaluate(() => ({
            bots: Array.from(document.querySelectorAll('.cnl-name')).filter(el => /🤖/.test(el.textContent)).length,
            unassigned: /ยังไม่เลือก/.test(document.querySelector('.cnl-others')?.textContent || ''),
            scrollW: document.documentElement.scrollWidth
        }));
        assert(after.bots === 3 && !after.unassigned, 'สุ่มทีมแล้วบอทอยู่ในทีม: ' + JSON.stringify(after));
        assert(after.scrollW <= 391, 'ห้องรอล้นแนวนอน ' + after.scrollW);

        await page.click('#btnStartGameLobby');
        await page.waitForURL(/\/game\//, { timeout: 20000 });
        await page.waitForSelector('#cnBoard .cn-card', { timeout: 15000 });
        assert(await page.$$eval('#cnBoard .cn-card', c => c.length) === 25, 'กระดาน 25 ใบ');

        const snap = () => page.evaluate(() => JSON.stringify({
            t: document.getElementById('cnNowTitle')?.textContent,
            w: document.getElementById('cnNowWho')?.textContent,
            r: document.querySelectorAll('#cnBoard .cn-card.is-revealed').length,
            h: document.getElementById('cnRoot')?.dataset.turn + '|' + (document.getElementById('cnSide')?.textContent || '').length
        }));
        const first = await snap();
        // ถ้าหัวหน้าทีมที่เริ่มคือเรา ต้องใบ้เองก่อน บอทถึงจะขยับ
        if (await page.$('#cnClueWord')) {
            const words = await page.$$eval('#cnBoard .cn-word', e => e.map(x => x.textContent));
            let clue = 'ทดสอบ';
            while (words.includes(clue)) clue += 'x';
            await page.fill('#cnClueWord', clue);
            await page.click('#cnClueSend');
        }
        await waitFor(async () => (await snap()) !== first, 30000, 'บอทลงมือ (สถานะกระดานเปลี่ยน)');
        assert(errors.length === 0, 'JS error: ' + errors.join(' | '));
        console.log(`browser-codenames-bots-lobby OK (${checks} checks)`);
    } finally {
        await browser.close().catch(() => {});
        server.kill('SIGKILL');
    }
})().catch(e => { console.error(e); process.exit(1); });

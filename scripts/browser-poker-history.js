/**
 * โป๊กเกอร์ (สี่ใบเก + บอท) บนมือถือ: เล่น 1 รอบจนเปิดไพ่ แล้วเปิดแผ่น "ประวัติ" (ปุ่มนาฬิกาบน HUD)
 *  ต้องเห็นรอบที่จบ (ผู้ชนะ ชื่อมือ กอง ไพ่ที่เปิดเทียบ กำไร/ขาดทุน) · ไพ่ในแผ่นต้องเป็นไพ่ที่เปิดบนโต๊ะเท่านั้น
 *  ที่ 390×844 และ 360×740: หน้าไม่เลื่อน · แผ่นอยู่ในจอ · ปุ่มประวัติกดได้ ≥ 44px · Escape ปิด · ไม่มี JS error
 * ภาพ → POKER_SHOT_DIR (ค่าเริ่ม .superpowers/sdd/audit-fixes/screens/2a)
 * รัน: npm run smoke:poker:history
 */
require('./isolateTestData');
const fs = require('fs');
const path = require('path');
const { randomUUID } = require('crypto');
const { io } = require('socket.io-client');
const { chromium } = require('playwright');
const { spawnServer, stopServer, delay } = require('./mobile-e2e-utils');
const browserOptions = require('./browserOptions');

const SHOTS = process.env.POKER_SHOT_DIR || path.join(__dirname, '..', '.superpowers', 'sdd', 'audit-fixes', 'screens', '2a');
let checks = 0;
function assert(cond, msg) { if (!cond) throw new Error(msg); checks += 1; }
const ack = (socket, event, payload) => new Promise(resolve => {
    const timer = setTimeout(() => resolve({ __timeout: true }), 15000);
    socket.emit(event, payload, res => { clearTimeout(timer); resolve(res); });
});

async function inViewport(page) {
    return page.evaluate(() => {
        const card = document.querySelector('.hs .hs-card').getBoundingClientRect();
        return {
            inView: card.top >= 0 && card.bottom <= innerHeight + 0.5 && card.left >= -0.5 && card.right <= innerWidth + 0.5,
            pageScroll: document.scrollingElement.scrollHeight - innerHeight
        };
    });
}

(async () => {
    fs.mkdirSync(SHOTS, { recursive: true });
    const server = await spawnServer();
    let browser;
    let socket;
    try {
        socket = io(server.baseUrl, { transports: ['websocket'], forceNew: true });
        await new Promise(resolve => socket.once('connect', resolve));
        const playerId = randomUUID();
        socket.emit('initPlayer', playerId);
        await delay(250);
        const created = await ack(socket, 'createRoom', { playerId, name: 'Poker history', gameMode: 'poker4', maxPlayers: 10, pokerAnte: 300, pokerTableType: 'fun' });
        assert(created && created.success, 'create room: ' + JSON.stringify(created));
        const roomId = created.roomId;
        socket.emit('setRoom', { roomId, playerId });
        assert((await ack(socket, 'poker_addBots', { roomId, count: 1 })).success, 'add bot');
        assert((await ack(socket, 'startGameFromLobby', { roomId })).success, 'start game');

        browser = await chromium.launch(browserOptions());
        const context = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, reducedMotion: 'reduce' });
        await context.addInitScript(() => { try { sessionStorage.setItem('insiderPromoSeen', '1'); localStorage.setItem('ig-firstplay-poker4', '1'); } catch (e) { /* ignore */ } });
        const page = await context.newPage();
        const errors = [];
        page.on('pageerror', e => errors.push(e.message));
        await page.goto(`${server.baseUrl}/game/${roomId}?playerId=${playerId}`, { waitUntil: 'networkidle' });

        // ก่อนมีรอบที่จบ: แผ่นว่าง
        await page.click('#pkHistBtn');
        await page.waitForSelector('.hs:not([hidden])');
        assert(await page.locator('.hs .hs-hand').count() === 0 && await page.locator('.hs .hs-empty').count() === 1, 'empty history before any hand');
        await page.keyboard.press('Escape');
        await page.waitForSelector('.hs[hidden]', { state: 'attached' });

        // เล่นจนเปิดไพ่ (เลือกทิ้งตามที่ระบบเลือกให้ · ลงชิป ผ่าน/ตาม)
        const deadline = Date.now() + 60000;
        let text = '';
        while (Date.now() < deadline) {
            text = await page.textContent('#pkNowCopy');
            if (/ชนะ|ได้กอง|แบ่งกอง/.test(text)) break;
            const select = await page.$('#pkSelectBtn:not([disabled])');
            if (select) await select.click().catch(() => {});
            const move = await page.$('[data-pk-bet="call"], [data-pk-bet="check"]');
            if (move) await move.click().catch(() => {});
            await delay(300);
        }
        assert(/ชนะ|ได้กอง|แบ่งกอง/.test(text), 'hand reached showdown: ' + text);
        await delay(600);

        for (const [vw, vh] of [[390, 844], [360, 740]]) {
            await page.setViewportSize({ width: vw, height: vh });
            await delay(300);
            const btn = await page.evaluate(() => { const r = document.querySelector('#pkHistBtn').getBoundingClientRect(); return { l: r.left, r: r.right, w: r.width, h: r.height, vw: innerWidth, scroll: document.scrollingElement.scrollHeight - innerHeight }; });
            assert(btn.l >= 0 && btn.r <= btn.vw && btn.w >= 44 && btn.h >= 44, `${vw}: history button fits ${JSON.stringify(btn)}`);
            assert(btn.scroll <= 1, `${vw}: page scrolls ${btn.scroll}px`);
            await page.click('#pkHistBtn');
            await page.waitForSelector('.hs:not([hidden]) .hs-hand', { timeout: 10000 });
            await delay(450);
            const hv = await page.evaluate(() => {
                const hs = document.querySelector('.hs');
                const imgs = Array.from(hs.querySelectorAll('.hs-pcards img'));
                return {
                    hands: hs.querySelectorAll('.hs-hand').length,
                    cards: imgs.length,
                    winners: hs.querySelectorAll('.hs-hand .hs-row.is-new').length,
                    nums: hs.querySelectorAll('.hs-num').length,
                    backs: imgs.filter(i => /back/.test(i.src)).length,
                    title: (hs.querySelector('.hs-hand-head .hs-mid') || {}).textContent || '',
                    pot: (hs.querySelector('.hs-pot') || {}).textContent || ''
                };
            });
            assert(hv.hands >= 1 && hv.cards === 6 && hv.winners >= 1 && hv.nums >= 2 && hv.title && /\d/.test(hv.pot), `${vw}: hand block ${JSON.stringify(hv)}`);
            assert(hv.backs === 0, `${vw}: no card backs in history`);
            const fit = await inViewport(page);
            assert(fit.inView && fit.pageScroll <= 1, `${vw}: sheet/page fit ${JSON.stringify(fit)}`);
            await page.screenshot({ path: path.join(SHOTS, `poker-history-${vw}x${vh}.png`) });
            await page.keyboard.press('Escape');
            await page.waitForSelector('.hs[hidden]', { state: 'attached' });
        }
        // ฉากหลังกดปิดได้
        await page.click('#pkHistBtn');
        await page.waitForSelector('.hs:not([hidden])');
        await page.click('.hs-scrim', { position: { x: 10, y: 10 } });
        await page.waitForSelector('.hs[hidden]', { state: 'attached' });
        assert(errors.length === 0, 'JS errors: ' + errors.join(' | '));
        console.log(`browser-poker-history: pass ${checks} checks · screenshots in ${SHOTS}`);
    } finally {
        try { if (socket) socket.close(); } catch (e) { /* ignore */ }
        if (browser) await browser.close();
        await stopServer(server);
    }
})().catch(error => { console.error(error.stack || error.message); process.exitCode = 1; });

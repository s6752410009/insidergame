/**
 * เบราว์เซอร์จริง 390×844 ตัดเว็บนอกทั้งหมด — ตัวหนังสือยังวาดด้วยฟอนต์ของเรา ไม่ใช่ฟอนต์ของเครื่อง
 * แล้วไฟล์ฟอนต์ทุกไฟล์เปิดได้ และเบราว์เซอร์เก็บไว้ได้ 1 ปี
 * รัน: node scripts/browser-fonts.js
 */
const { assert, bootServer, stopServer, makePlayer, delay, waitFor, report } = require('./exit-e2e-utils');
const fs = require('fs');
const path = require('path');
const { chromium } = require('playwright');

const PAGES = {
    '/': ['Bai Jamjuree', 'Chakra Petch'],
    '/games/insider': ['Bai Jamjuree', 'Chakra Petch'], // หน้าเดี่ยว ไม่ใช้ layout หลัก
    '/solo/market': ['Mitr'],
    '/admin/login': ['Orbitron']
};

/** ข้อความล้วน (ไม่ปนอีโมจิ) ทุกชิ้นที่หน้าเว็บสั่งให้ใช้ family ถูกวาดด้วยไฟล์ที่เว็บส่งมา */
async function drawnByOurs(page, cdp, family) {
    await page.evaluate(name => {
        for (const el of document.querySelectorAll('body *')) {
            const text = el.textContent.trim();
            const first = getComputedStyle(el).fontFamily.split(',')[0].replace(/"/g, '');
            el.toggleAttribute('data-font-check', !el.children.length && first === name && el.checkVisibility() && /^[฀-๿a-zA-Z0-9 .,:/-]+$/.test(text));
        }
    }, family);
    const { root } = await cdp.send('DOM.getDocument', { depth: 0 });
    const { nodeIds } = await cdp.send('DOM.querySelectorAll', { nodeId: root.nodeId, selector: '[data-font-check]' });
    const used = await Promise.all(nodeIds.map(nodeId => cdp.send('CSS.getPlatformFontsForNode', { nodeId })));
    return used.length > 0 && used.every(({ fonts }) => fonts.length > 0 && fonts.every(font => font.isCustomFont));
}

(async () => {
    const server = await bootServer();
    const browser = await chromium.launch();
    try {
        const me = await makePlayer(server.base, 'ฟอนต์');
        await delay(300);
        await Promise.all(Object.entries(PAGES).map(async ([url, families]) => {
            const context = await browser.newContext({ viewport: { width: 390, height: 844 } });
            const outside = [];
            await context.route(u => u.origin !== server.base, route => { outside.push(new URL(route.request().url()).host); return route.abort(); });
            const page = await context.newPage();
            await page.goto(`${server.base}${url}?playerId=${me.id}`, { waitUntil: 'domcontentloaded' });
            const cdp = await context.newCDPSession(page);
            await cdp.send('DOM.enable');
            await cdp.send('CSS.enable');
            for (const family of families) await waitFor(() => drawnByOurs(page, cdp, family), 8000, `${url} วาดตัวหนังสือด้วย ${family}`);
            assert(!outside.some(host => /^fonts\./.test(host)), `${url} ยังไปขอฟอนต์จาก ${outside.join(', ')}`);
        }));

        const files = fs.readdirSync(path.join(__dirname, '..', 'public', 'fonts'), { recursive: true }).filter(file => file.endsWith('.woff2'));
        const page = await browser.newPage();
        await page.goto(server.base + '/games/insider', { waitUntil: 'domcontentloaded' });
        const broken = await page.evaluate(async names => (await Promise.all(names.map(name =>
            new FontFace('t', `url(/static/fonts/${name})`).load().then(() => '', () => name)))).filter(Boolean), files);
        assert(files.length > 0 && !broken.length, 'ไฟล์ฟอนต์เปิดไม่ได้: ' + broken.join(', '));
        const { headers } = await fetch(`${server.base}/static/fonts/${files[0]}`);
        assert(headers.get('content-type') === 'font/woff2', 'ชนิดไฟล์ฟอนต์: ' + headers.get('content-type'));
        assert(headers.get('cache-control') === 'public, max-age=31536000, immutable', 'ฟอนต์ต้องเก็บในเครื่องได้ 1 ปี: ' + headers.get('cache-control'));
        me.socket.close();
        report('ฟอนต์ของเราเอง');
    } finally {
        await browser.close();
        await stopServer(server);
    }
})().then(() => process.exit(0), error => { console.error(error); process.exit(1); });

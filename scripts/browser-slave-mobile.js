/**
 * สลาฟบนมือถือ 390×844 (และ 360×740) — "จอเดียวจบ" ทุกช่วงที่ต้องกด
 *   หน้าไม่เลื่อนขึ้นลง (scrollHeight <= innerHeight+1) · มือ + กองกลาง + ปุ่มลงไพ่/ผ่าน อยู่ในจอพร้อมกัน
 *   กติกา/บันทึกการลงไพ่ เปิดจากปุ่มบนแถบเป็นแผ่นล่าง (ไม่ต่อท้ายใต้โต๊ะแล้ว)
 *
 * หัวห้อง 1 คน (เบราว์เซอร์) + บอท 3 ตัว เล่นผ่าน UI จนจบ 2 รอบ:
 *   ตาเรา (ลงไพ่) · ตาคนอื่น · จบรอบ (ปุ่มรอบ 2) · แลกไพ่ · จบเกม
 *
 * รัน: npm run smoke:slave:mobile   (SHOTS_DIR=… เก็บภาพหน้าจอ)
 */
require('./isolateTestData');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { randomUUID } = require('crypto');
const { io } = require('socket.io-client');
const { chromium } = require('playwright');
const { spawnServer, stopServer, auditBoard } = require('./mobile-e2e-utils');

const SHOTS = process.env.SHOTS_DIR || fs.mkdtempSync(path.join(os.tmpdir(), 'insider-slave-mobile-'));
fs.mkdirSync(SHOTS, { recursive: true });
const delay = ms => new Promise(r => setTimeout(r, ms));
let checks = 0;
function assert(c, m) { if (!c) throw new Error(m); checks += 1; }
function ack(s, e, p) { return new Promise(r => { const t = setTimeout(() => r({ __timeout: true }), 15000); s.emit(e, p, x => { clearTimeout(t); r(x); }); }); }

async function oneScreen(page, label, selectors) {
    const fit = await page.evaluate(sels => {
        const out = { scroll: document.scrollingElement.scrollHeight - window.innerHeight, hscroll: document.documentElement.scrollWidth - window.innerWidth, bad: [] };
        sels.forEach(sel => {
            const els = [...document.querySelectorAll(sel)].filter(el => el.getClientRects().length);
            if (!els.length) { out.bad.push(sel + ' (ไม่มี/ซ่อน)'); return; }
            els.forEach((el, i) => {
                const r = el.getBoundingClientRect();
                if (!(r.top >= -0.5 && r.bottom <= window.innerHeight + 0.5 && r.left >= -0.5 && r.right <= window.innerWidth + 0.5)) out.bad.push(`${sel}[${i}] top=${Math.round(r.top)} bottom=${Math.round(r.bottom)}`);
                else if (el.tagName === 'BUTTON' && r.height < 43.5) out.bad.push(`${sel}[${i}] เตี้ยกว่า 44px (${Math.round(r.height)})`);
            });
        });
        return out;
    }, selectors);
    if (fit.scroll > 1 || fit.hscroll > 1 || fit.bad.length) await page.screenshot({ path: path.join(SHOTS, 'FAIL-' + label.replace(/[^\w฀-๿]+/g, '_') + '.png') });
    assert(fit.scroll <= 1, `${label}: หน้าเลื่อนขึ้นลงได้ (เกินจอ ${fit.scroll}px)`);
    assert(fit.hscroll <= 1, `${label}: หน้าเลื่อนข้างได้ (${fit.hscroll}px)`);
    assert(!fit.bad.length, `${label}: ไม่อยู่ในจอ → ${fit.bad.join(' | ')}`);
}

async function newTable(base, mode) {
    const s = io(base, { transports: ['websocket'], forceNew: true });
    await new Promise(r => s.once('connect', r));
    const id = randomUUID();
    s.emit('initPlayer', id);
    await delay(250);
    const created = await ack(s, 'createRoom', { playerId: id, name: 'สลาฟจอเดียว', gameMode: 'slave', maxPlayers: 4, slavePlayMode: mode || 'two-rounds' });
    assert(created?.success, 'สร้างห้องไม่ได้ ' + JSON.stringify(created));
    s.emit('setRoom', { roomId: created.roomId, playerId: id });
    await delay(150);
    assert((await ack(s, 'slave_addBots', { roomId: created.roomId, count: 3 }))?.added === 3, 'เพิ่มบอท 3 ตัวไม่ได้');
    assert((await ack(s, 'startGameFromLobby', { roomId: created.roomId }))?.success, 'เริ่มเกมไม่ได้');
    s.close();
    return { id, roomId: created.roomId };
}

async function openPage(browser, base, table, viewport) {
    const ctx = await browser.newContext({ viewport, deviceScaleFactor: 2, isMobile: true, hasTouch: true, reducedMotion: 'reduce' });
    await ctx.addInitScript(() => { try { sessionStorage.setItem('insiderPromoSeen', '1'); localStorage.setItem('ig-firstplay-slave', '1'); } catch (e) { /* ignore */ } });
    const page = await ctx.newPage();
    page.jsErrors = [];
    page.on('pageerror', e => page.jsErrors.push(e.message));
    await page.goto(`${base}/?playerId=${table.id}`, { waitUntil: 'domcontentloaded' });
    await page.goto(`${base}/game/${table.roomId}?playerId=${table.id}`, { waitUntil: 'domcontentloaded' });
    await page.waitForSelector('#slHand .sl-card', { timeout: 20000 });
    await delay(600);
    return page;
}

/** ตาเรา: แตะไพ่ที่ระบบแนะนำจนลงได้ แล้วกดลง · ลงไม่ได้ก็ผ่าน */
async function playTurn(page) {
    for (let n = 0; n < 4 && !(await page.locator('#slPlay').isEnabled().catch(() => false)); n++) {
        const next = page.locator('#slHand [data-playable="true"][aria-pressed="false"]').first();
        if (!(await next.count())) break;
        await next.click({ position: { x: 8, y: 12 } });
    }
    if (await page.locator('#slPlay').isVisible() && await page.locator('#slPlay').isEnabled()) { await page.locator('#slPlay').click(); return 'play'; }
    if (await page.locator('#slPass').isVisible() && await page.locator('#slPass').isEnabled()) { await page.locator('#slPass').click(); return 'pass'; }
    return null;
}

(async () => {
    const server = await spawnServer({ SLAVE_BOT_MS: '60', MONGO_URL: '' });
    const base = server.baseUrl;
    let browser;
    for (let attempt = 0; attempt < 2 && !browser; attempt++) {
        browser = await chromium.launch({ headless: true, timeout: 60000 }).catch(e => { if (attempt) throw e; return null; });
    }
    const pages = [];
    try {
        const table = await newTable(base);
        const page = await openPage(browser, base, table, { width: 390, height: 844 });
        pages.push(page);

        // 1. เริ่มรอบ: มือ 13 ใบ + กองกลาง + ปุ่ม อยู่ในจอเดียว · กติกาไม่ต่อท้ายใต้โต๊ะแล้ว
        await oneScreen(page, 'เริ่มรอบ', ['#slHand .sl-card', '#slPile', '#slExit', '#slInfo', '#slChat']);
        assert(await page.locator('#slHand .sl-card').count() === 13, 'มือ 13 ใบ');
        assert(!(await page.locator('.slave > .sl-under-table').count()), 'กติกา/บันทึกย้ายออกจากใต้โต๊ะบนมือถือ');
        await auditBoard(page, 'slave start');
        assert(await page.locator('#slSound').count() === 1, 'มีปุ่มปิดเสียง');
        await page.screenshot({ path: path.join(SHOTS, '1-start.png') });

        // 1b. ปุ่ม ? เปิดแผ่นกติกา/บันทึก
        await page.locator('#slInfo').click();
        await page.waitForSelector('#slInfoDialog[open]');
        assert(/ลงเดี่ยว/.test(await page.locator('#slInfoDialog').innerText()), 'แผ่นกติกามีกติกา');
        await page.screenshot({ path: path.join(SHOTS, '1b-info-sheet.png') });
        await page.locator('#slInfoDialog [data-sl-close]').click();
        assert(!(await page.locator('#slInfoDialog[open]').count()), 'ปิดแผ่นกติกาได้');
        console.log('1. เริ่มรอบ: มือ + กองกลาง ในจอเดียว · กติกาเปิดจากปุ่ม ? ✓');

        // 2. เล่นผ่าน UI จนจบรอบ — ทุกตาที่เป็นของเรา เช็กจอเดียวจบ
        let histChecked = false;
        let myTurns = 0, exchangeWait = false, waitShot = false, roundEnd = false, exchangeSeen = false, finished = false;
        const until = Date.now() + 240000;
        while (Date.now() < until) {
            const status = (await page.locator('#slStatus').innerText().catch(() => '')).trim();
            if (/จบเกม/.test(status) && await page.locator('#slResults').isVisible()) { finished = true; break; }
            if (await page.locator('#slNext').isVisible()) {
                await oneScreen(page, 'จบรอบ 1', ['#slNext', '#slRanks .sl-rank']);
                await page.screenshot({ path: path.join(SHOTS, '3-round-end.png') });
                roundEnd = true;
                await page.locator('#slNext').click();
                await delay(600);
                continue;
            }
            if (/คืนไพ่/.test(status)) {
                if (!exchangeSeen) {
                    await oneScreen(page, 'แลกไพ่ (เลือกคืน)', ['#slHand .sl-card', '#slPlay']);
                    await page.screenshot({ path: path.join(SHOTS, '4-exchange.png') });
                    exchangeSeen = true;
                }
                await playTurn(page);
                await delay(400);
                continue;
            }
            if (/รอแลก/.test(status) && !exchangeWait) {
                await oneScreen(page, 'แลกไพ่ (รอคนอื่น)', ['#slHand .sl-card']);
                await page.screenshot({ path: path.join(SHOTS, '4b-exchange-waiting.png') });
                exchangeWait = true;
            }
            if (/ตาคุณ/.test(status)) {
                myTurns += 1;
                if (myTurns <= 3) {
                    await oneScreen(page, `ตาเรา #${myTurns}`, ['#slHand .sl-card', '#slPile', '#slActions button:not([hidden])']);
                    if (myTurns === 1) await page.screenshot({ path: path.join(SHOTS, '2-my-turn.png') });
                }
                const r = await playTurn(page);
                if (myTurns === 1 && r === 'play') { await delay(150); await page.screenshot({ path: path.join(SHOTS, '2b-after-play.png') }); }
                if (myTurns === 2 && !histChecked) {
                    histChecked = true;
                    // ประวัติ 🕘: แถวภาพ (อวาตาร์ + ไอคอน + ไพ่จิ๋ว) ไม่มีประโยค · ไม่มีไพ่บนมือคนอื่น
                    await delay(400);
                    await require('./history-sheet-check')(page, { button: '#slHistBtn', label: 'slave/390', minRows: 2, require: [/รอบ 1/], forbidSel: ['[data-kind="exchange"] .hs-card-mini'], shot: path.join(process.env.HISTORY_SHOT_DIR || SHOTS, 'slave-history-390.png'), assert });
                    await require('./history-sheet-check').checkFit(page, { bar: '.sl-tools', label: 'slave/390', assert });
                }
                await delay(300);
                continue;
            }
            if (!waitShot && /^ตา /.test(status)) {
                await oneScreen(page, 'ตาคนอื่น', ['#slHand .sl-card', '#slPile']);
                await page.screenshot({ path: path.join(SHOTS, '2c-waiting.png') });
                waitShot = true;
            }
            await delay(150);
        }
        assert(myTurns > 0, 'ได้เล่นตาตัวเองอย่างน้อย 1 ตา');
        assert(roundEnd, 'เห็นหน้าจบรอบ 1 พร้อมปุ่มรอบ 2');
        assert(finished, 'เล่นจนจบเกม 2 รอบ');
        await delay(500);
        await oneScreen(page, 'จบเกม', ['#slRanks .sl-rank', '#slExit']);
        await page.screenshot({ path: path.join(SHOTS, '5-finished.png') });
        console.log(`2. เล่นจนจบ 2 รอบ (เช็กตาเรา ${myTurns} ครั้ง · แลกไพ่: เลือกคืนเอง ${exchangeSeen ? '✓' : '-'} / รอคนอื่น ${exchangeWait ? '✓' : '-'}) ทุกช่วงอยู่ในจอเดียว ✓`);
        assert(page.jsErrors.length === 0, 'JS error: ' + page.jsErrors.join(' | '));

        // 3. จอเล็ก 360×740
        const small = await openPage(browser, base, await newTable(base), { width: 360, height: 740 });
        pages.push(small);
        await oneScreen(small, '360×740 เริ่มรอบ', ['#slHand .sl-card', '#slPile', '#slExit', '#slInfo']);
        await small.screenshot({ path: path.join(SHOTS, '6-start-360.png') });
        // 360×740: แถบบนทุกปุ่ม ≥44px ไม่ล้น · หน้าไม่เลื่อน · แผ่นประวัติพอดีจอ ปิดด้วย Escape · ไม่มีไพ่ที่แลก
        await require('./history-sheet-check').checkFit(small, { bar: '.sl-tools', label: 'slave/360', assert });
        await require('./history-sheet-check')(small, { button: '#slHistBtn', label: 'slave/360', minRows: 0, forbidSel: ['[data-kind="exchange"] .hs-card-mini'], shot: path.join(process.env.HISTORY_SHOT_DIR || SHOTS, 'slave-history-360.png'), assert });
        assert(small.jsErrors.length === 0, 'JS error (360): ' + small.jsErrors.join(' | '));
        console.log('3. 360×740: มือ + กองกลาง ในจอเดียว ✓');

        console.log(`\n✅ SLAVE MOBILE จอเดียวจบ ผ่าน ${checks} checks · ภาพ: ${SHOTS}`);
    } finally {
        await Promise.all(pages.map(p => p.context().close().catch(() => {})));
        if (browser) await browser.close().catch(() => {});
        await stopServer(server);
    }
    process.exit(0);
})().catch(e => { console.error('❌ SLAVE MOBILE', e.message); process.exit(1); });

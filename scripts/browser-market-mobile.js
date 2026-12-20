#!/usr/bin/env node
/**
 * ตลาดนัดไม่มีวันหลับ — เทสเบราว์เซอร์จริงด้วยนิ้ว (touch) บนเซิร์ฟเวอร์ชั่วคราว
 * เปิดแผง อัปเกรด ให้ลูกทีมยืน ลากย้ายแผง เน็ตหลุดแล้วส่งต่อ ปิดแล้วกลับมารับเงิน สองเครื่อง เหตุการณ์ ตลาดจิ๋ว /m เฉพาะแอดมิน พอดีจอทุกขนาด
 *
 * รัน: npm run smoke:solo:market:browser   (SHOTS_DIR=<โฟลเดอร์> เพื่อเก็บภาพ)
 */
const { DATA_DIR } = require('./isolateTestData');
const assert = require('assert/strict');
const fs = require('fs');
const path = require('path');
const { spawn } = require('child_process');
const { randomUUID } = require('crypto');
const { chromium } = require('playwright');

const PORT = Number(process.env.MARKET_BROWSER_PORT) || 8543, BASE = `http://127.0.0.1:${PORT}`, SHOTS = process.env.SHOTS_DIR || null;
if (SHOTS) fs.mkdirSync(SHOTS, { recursive: true });
const delay = ms => new Promise(r => setTimeout(r, ms));
const admin = randomUUID(), me = randomUUID(), now = new Date().toISOString();
fs.writeFileSync(path.join(DATA_DIR, 'players.json'), JSON.stringify({ [admin]: { playerId: admin, playerName: 'แอดมิน', color: '#3498db', avatar: '👤', avatarFrame: 'none', isSiteAdmin: true, approved: true, createdAt: now, lastSeen: now } }));
const errors = []; let browser;

async function openPage(opts = {}) {
    const ctx = await browser.newContext({ viewport: { width: opts.w || 390, height: opts.h || 844 }, hasTouch: !opts.desktop, isMobile: !opts.desktop, deviceScaleFactor: 1 });
    await ctx.addInitScript(() => { try { sessionStorage.setItem('insiderPromoSeen', '1'); } catch (e) { /* ignore */ } });
    const page = await ctx.newPage();
    page.on('pageerror', e => errors.push('pageerror ' + e.message));
    page.on('console', m => { const at = (m.location() || {}).url || ''; if (m.type() === 'error' && (!at || at.startsWith(BASE)) && !(opts.quiet && /Failed to load|ERR_FAILED/.test(m.text()))) errors.push('console ' + m.text() + ' ' + at); });
    if (opts.before) await opts.before(page);
    await page.goto(`${BASE}/?playerId=${opts.id || randomUUID()}`, { waitUntil: 'domcontentloaded' });
    await page.goto(BASE + '/solo/market', { waitUntil: 'domcontentloaded' });
    if (!opts.noWait) await page.waitForSelector('html.mk-ready', { timeout: 25000 });
    return page;
}
const shot = async (page, name) => { if (SHOTS) await page.screenshot({ path: path.join(SHOTS, name + '.png') }); };
const save = page => page.evaluate(() => window.MarketStore.S);
const settled = page => page.waitForFunction(() => window.MarketStore.pending === 0 && window.MarketStore.phase === 'live', null, { timeout: 25000 });
/** เซฟที่ server เก็บจริง (อ่านแถวในหน้าใหม่ ไม่ใช่ของที่เครื่องเดาไว้) */
const closeSheet = async page => { if (await page.locator('.mk-sheet [data-go="close"]').count()) await page.locator('.mk-sheet [data-go="close"]').first().tap(); await page.waitForFunction(() => document.getElementById('mkScrim').hidden); };
/** แตะปุ่มซื้อของแผงนี้จนถึงเลเวลที่ต้องการ ระหว่างรอเงินก็เรียกลูกค้าด้วยนิ้วจริง */
async function raise(page, id, lv) {
    for (const t0 = Date.now(); Date.now() - t0 < 60000;) {
        const s = await page.evaluate(x => { const S = window.MarketStore.S, st = S.stalls[x], n = window.MarketUI.now; return { lv: st ? st.lv : 0, sheet: n && n.name, cur: window.MarketUI.current, ok: window.MarketUI.quote(x, '1').ok, open: window.MarketCore.stallOpen(S, x), e: window.MarketCore.energyInfo(S, window.MarketStore.gameNow()).now, has: Object.keys(S.stalls).length }; }, id);
        if (s.lv >= lv) return; if (s.sheet) { await closeSheet(page); continue; }
        if (s.cur !== id && (s.lv || s.open)) { await page.evaluate(x => window.MarketUI.pick(x), id); }
        if (s.ok && await page.evaluate(() => window.MarketUI.quote(window.MarketUI.current).ok)) await page.tap('#mkCard .mk-buy'); else if (s.e >= 1 && s.has) await page.tap('.mk-voice'); else await delay(250);
        await delay(40);
    }
    throw new Error(`${id} ไม่ถึงเลเวล ${lv} ใน 60 วินาที`);
}
async function drag(page, a, b, mid) {
    const cdp = await page.context().newCDPSession(page), send = (type, p) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: p ? [{ x: p.x, y: p.y }] : [] });
    await send('touchStart', a); await delay(250); for (let i = 1; i <= 6; i++) { await send('touchMove', { x: a.x + (b.x - a.x) * i / 6, y: a.y + (b.y - a.y) * i / 6 }); await delay(30); }
    if (mid) await mid(); await send('touchEnd'); await cdp.detach();
}
/** ไม่มีอะไรล้นจอ ปุ่มใหญ่พอ และทุกช่องของตลาดอยู่ระหว่างแถบบนกับแท่นล่าง */
async function fits(page, label) {
    const r = await page.evaluate(() => {
        const bad = [], W = innerWidth, H = innerHeight, box = e => e.getBoundingClientRect(), hit = (a, b) => a.width && b.width && Math.min(a.right, b.right) - Math.max(a.left, b.left) > 1 && Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) > 1;
        document.querySelectorAll('#mk button, #mk select').forEach(b => { if (!b.offsetParent) return; const q = box(b); if (Math.min(q.width, q.height) < 43.5) bad.push(`เล็ก ${b.className || b.dataset.go} ${q.width.toFixed(0)}x${q.height.toFixed(0)}`); if (!b.closest('.mk-sheet,.mk-planfoot,.mk-minilist,#mkAside') && (q.left < -1 || q.top < -1 || q.right > W + 1 || q.bottom > H + 1)) bad.push(`ล้นจอ ${b.className} ${b.dataset.go}`); });
        const hud = [...document.querySelectorAll('.mk-cash,.mk-loc,.mk-chips > button,#mkM')].map(box); hud.forEach((a, i) => hud.slice(i + 1).forEach(b => { if (hit(a, b)) bad.push('แถบบนทับกัน'); }));
        const G = window.MarketGame.scene, dock = box([...document.querySelectorAll('.mk-dock')].find(e => !e.hidden)), top = box(document.getElementById('mkHud')).bottom, wide = document.getElementById('mk').classList.contains('mk--wide');
        // ตลาดใหญ่บนจอเล็ก: ช่องไม่เล็กกว่า 44 px แล้วเลื่อนดูทีละส่วนได้ ทุกช่องต้องเลื่อนมาแตะได้
        const right = wide ? dock.left : W, floor = wide ? H : dock.top, v0 = G.view; if (v0.z * 116 < 43.5) bad.push(`ช่องเล็ก ${(v0.z * 116).toFixed(0)}px`);
        for (let y = 0; y < G.grid.rows; y++) for (let x = 0; x < G.grid.cols; x++) { const c = y * 5 + x; let p = G.where(c); if (v0.over) { G.pan(right / 2 - p.x, (top + floor) / 2 - p.y); p = G.where(c); } if (p.x < 0 || p.x > right || p.y < top - 2 || p.y > floor) bad.push(`ช่อง ${x},${y} ถูกบัง`); if (G.cellAt(p.x, p.y) !== c) bad.push(`แตะช่อง ${x},${y} ไม่ตรง`); }
        if (v0.over) G.resetView();
        document.querySelectorAll('#mk .mk-item .mk-info > span i, #mk .mk-buy b').forEach(e => { if (e.offsetParent && e.scrollWidth - e.clientWidth > 1 && getComputedStyle(e).display !== 'inline') bad.push(`ตัวหนังสือถูกตัด ${e.textContent}`); }); document.querySelectorAll('#mk .mk-buy b').forEach(e => { if (!e.offsetParent) return; const a = box(e), b = box(e.closest('.mk-buy')); if (a.left < b.left - .5 || a.right > b.right + .5) bad.push(`ปุ่มล้น ${e.textContent}`); });
        const body = document.querySelector('.mk-body'); if (body && body.scrollWidth - body.clientWidth > 1) bad.push(`แผ่นเลื่อนแนวนอน ${body.scrollWidth - body.clientWidth}px`);
        return { bad: [...new Set(bad)], sw: document.documentElement.scrollWidth - W, sh: document.documentElement.scrollHeight - H };
    });
    assert.deepEqual(r.bad, [], `${label}: ${r.bad.join(', ')}`); assert.ok(r.sw <= 1 && r.sh <= 1, `${label}: หน้าเลื่อนได้ ${r.sw}/${r.sh}px`);
}

(async () => {
    if (await fetch(BASE + '/').then(() => true, () => false)) throw new Error(`port ${PORT} มี server อื่นใช้อยู่ ผลเทสจะเป็นของเครื่องนั้น`);
    const server = spawn(process.execPath, ['-r', path.join(__dirname, 'marketTestHooks.js'), 'app.js'], { cwd: path.join(__dirname, '..'), env: { ...process.env, GAME_DATA_DIR: DATA_DIR, NODE_ENV: 'test', SOLO_PREVIEW: 'market', PORT: String(PORT), MONGO_URL: '', MONGODB_URI: '', ALLOW_LEGACY_SOCKET_IDENTITY: '1' }, stdio: ['ignore', 'ignore', 'pipe'] });
    let log = ''; server.stderr.on('data', d => { log += d; });
    try {
        for (let i = 0; ; i++) { if (server.exitCode !== null) throw new Error('server หยุดเอง (port ชน?) ' + log.slice(-400)); try { if ((await fetch(BASE + '/solo/market')).ok) break; } catch (e) { /* ยังไม่ขึ้น */ } if (i > 60) throw new Error('server ไม่ขึ้น ' + log.slice(-400)); await delay(250); }
        browser = await chromium.launch();

        // 1) ผู้เล่นใหม่: ไม่มี /m · เปิดแผง อัปเกรด โฉมใหม่ ลูกค้าเดิน
        let page = await openPage({ id: me });
        assert.equal(await page.locator('#mkM').count(), 0, 'ผู้เล่นทั่วไปต้องไม่มี /m'); assert.deepEqual(await page.evaluate(() => [[...document.scripts].some(s => /market-admin/.test(s.src)), 'admin' in window.MARKET_BOOT]), [false, false], 'โค้ดแอดมินต้องไม่หลุดถึงผู้เล่น');
        assert.equal(await page.evaluate(() => fetch('/api/solo/market/admin', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ op: 'cash', log: 9, sid: 'x', seq: 1 }) }).then(r => r.status)), 403); errors.splice(0, errors.length, ...errors.filter(e => !/ 403 /.test(e)));
        await fits(page, 'ผู้เล่นใหม่ 390x844'); await shot(page, '1-new');
        assert.match(await page.locator('#mkPhase').innerText(), /ทั้งคืน/, 'คืนแรกต้องไม่นับถอยหลัง');
        await page.tap('#mkCard .mk-buy'); await page.waitForFunction(() => window.MarketStore.S.stalls.meatball); await settled(page);
        const e0 = await page.evaluate(() => window.MarketCore.energyInfo(window.MarketStore.S, window.MarketStore.gameNow()).now);
        await page.tap('.mk-voice'); await delay(60); assert.ok(await page.evaluate(() => window.MarketCore.energyInfo(window.MarketStore.S, window.MarketStore.gameNow()).now) < e0, 'เรียกลูกค้าต้องใช้แรง');
        const look0 = await page.evaluate(() => window.MarketCore.tierOf(window.MarketStore.S.stalls.meatball.lv)); await raise(page, 'meatball', 10); assert.ok(await page.evaluate(() => window.MarketCore.tierOf(window.MarketStore.S.stalls.meatball.lv)) > look0, 'ถึงเลเวล 10 ต้องได้โฉมใหม่');
        await raise(page, 'thaitea', 10); await raise(page, 'tee', 1); await settled(page); await delay(1500);
        const alive = await page.evaluate(() => window.MarketGame.scene.stats); assert.ok(alive.running && alive.agents >= 3, 'ต้องมีลูกค้าเดิน ' + JSON.stringify(alive)); await shot(page, '2-three');

        // เพลงคลอเล่นหลังแตะครั้งแรก ปิดด้วยสวิตช์เพลงได้ เปิดกลับได้
        await page.waitForFunction(() => window.MarketSound.humming, null, { timeout: 5000 }); await page.evaluate(() => window.MarketUI.open('menu')); await delay(300); assert.ok(!/กำลังเตรียม/.test(await page.locator('.mk-sheet').innerText()));
        await page.tap('[data-go="musToggle"]'); await page.waitForFunction(() => !window.MarketSound.humming, null, { timeout: 3000 }); await page.tap('[data-go="musToggle"]'); await page.waitForFunction(() => window.MarketSound.humming, null, { timeout: 3000 }); await closeSheet(page);

        // 2) ลูกทีมมาที่เลเวลตลาด 2 → ให้ยืนแผงด้วยนิ้ว รายได้เพิ่ม
        for (const t0 = Date.now(); !(Object.keys((await save(page)).staff).length);) { if (Date.now() - t0 > 60000) throw new Error('ไม่มีลูกทีมมาสมัคร'); await raise(page, 'meatball', (await save(page)).stalls.meatball.lv + 1); }
        const base = () => page.evaluate(() => window.MarketCore.rates(window.MarketStore.S, window.MarketStore.S.t, 'base').total), before = await base();
        await page.tap('#mkNav [data-p="staff"]'); await delay(350); await fits(page, 'ลูกทีม'); await shot(page, '3-staff'); await page.locator('.mk-post').first().tap(); await delay(250); await fits(page, 'เลือกแผงให้ลูกทีม'); await shot(page, '4-assign');
        await page.locator('.mk-choose').first().tap(); await page.waitForFunction(() => Object.values(window.MarketStore.S.staff).some(p => p.at)); assert.ok(await base() > before, 'ให้คนยืนแผงที่แนะนำแล้วรายได้ต้องเพิ่ม'); await closeSheet(page); await settled(page);

        // 3) จัดผัง: ลากแผงไปช่องว่าง เห็นผลต่างก่อนปล่อย · คืนที่เดิมได้
        await page.tap('#mkNav [data-go="arrange"]'); await delay(350); await fits(page, 'จัดผัง');
        const spot = cell => page.evaluate(c => window.MarketGame.scene.where(c), cell), from = (await save(page)).stalls.meatball.cell, p0 = await spot(from), p1 = await spot(11);
        await drag(page, { x: p0.x, y: p0.y }, { x: p1.x, y: p1.y + 18 }, async () => { const t = await page.locator('.mk-planhead').innerText(); assert.match(t, /%/, 'ต้องบอกผลก่อนวาง: ' + t); await shot(page, '5-drag'); });
        await settled(page); assert.equal((await save(page)).stalls.meatball.cell, 11, 'ลากแล้วต้องย้าย');
        await page.tap('[data-go="planUndo"]'); await settled(page); assert.equal((await save(page)).stalls.meatball.cell, from, 'คืนที่เดิม'); await page.tap('[data-go="planDone"]');

        // 4) เน็ตหลุดตอนซื้อ: เล่นต่อได้ แล้วส่งเองเมื่อเน็ตกลับ
        let cut = 0; await page.route('**/api/solo/market/sync', r => (cut++ < 2 ? r.abort() : r.continue())); const lv = (await save(page)).stalls.thaitea.lv; await raise(page, 'thaitea', lv + 1);
        await settled(page); assert.ok(cut >= 3, 'ต้องส่งซ้ำเอง'); await page.unroute('**/api/solo/market/sync'); errors.splice(0, errors.length, ...errors.filter(e => !/ERR_FAILED/.test(e)));
        // พักเมื่อซ่อนแท็บ
        const hide = v => page.evaluate(h => { Object.defineProperty(document, 'hidden', { configurable: true, get: () => h }); Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => (h ? 'hidden' : 'visible') }); document.dispatchEvent(new Event('visibilitychange')); }, v);
        await hide(true); assert.equal(await page.evaluate(() => window.MarketGame.scene.stats.running), false, 'ซ่อนแท็บต้องหยุดวาด'); await hide(false); await delay(200); assert.equal(await page.evaluate(() => window.MarketGame.scene.stats.running), true); await settled(page);

        // 5) ปิดเกมสามชั่วโมงแล้วกลับมา: เห็นเงินที่ขายได้ เลือกของแถม เงินเข้า เซฟอยู่ครบ
        const was = await save(page); await page.context().close(); fs.writeFileSync(path.join(DATA_DIR, 'test-clock'), String(3 * 3600000));
        page = await openPage({ id: me }); await page.waitForSelector('[data-go="collect"]', { timeout: 10000 }); let s = await save(page);
        assert.equal(s.stalls.thaitea.lv, was.stalls.thaitea.lv, 'เลเวลต้องอยู่ครบ'); assert.ok(s.till[0] > 0, 'กล่องเงินต้องมีเงิน'); await fits(page, 'กลับมา'); await shot(page, '6-return');
        const more = await page.evaluate(() => window.MarketNum.toNumber(window.MarketNum.add(window.MarketStore.S.cash, window.MarketStore.S.till))); await page.locator('[data-go="collect"]').last().tap(); await page.waitForFunction(() => document.getElementById('mkScrim').hidden); await settled(page); s = await save(page);
        assert.equal(s.till[0], 0, 'กล่องต้องว่าง'); assert.ok(await page.evaluate(m => window.MarketNum.toNumber(window.MarketStore.S.cash) >= m * .999, more), 'เงินในกล่องต้องเข้ากระเป๋า');

        // 6) เครื่องที่สองเปิดเซฟเดียวกัน: เครื่องแรกบอกชัดและกดเล่นต่อได้
        const two = await openPage({ id: me }); await two.evaluate(() => window.MarketUI.buy('meatball', '1')); await settled(two); await page.evaluate(() => { window.MarketUI.shoutOut(); window.MarketStore.flush(); });
        await page.waitForFunction(() => window.MarketStore.phase === 'taken' && !document.getElementById('mkCover').hidden, null, { timeout: 40000 }); await shot(page, '7-taken'); await page.tap('#mkCoverBtn'); await page.waitForFunction(() => window.MarketStore.phase === 'live' && document.getElementById('mkCover').hidden, null, { timeout: 15000 }); await two.context().close(); await page.context().close();
        errors.splice(0, errors.length, ...errors.filter(e => !/ 409 /.test(e)));

        // 7) แอดมิน: /m ด้วยนิ้ว ปลดล็อกระบบ เรียกเหตุการณ์ ตัดสินใจ ไม่ติดอันดับ
        const boss = await openPage({ id: admin }); await boss.tap('#mkM'); await delay(300); await boss.tap('[data-go="admSlot"]'); await boss.waitForFunction(() => window.MarketStore.slot === 'test' && window.MarketStore.phase === 'live');
        const op = async sel => { if (!await boss.evaluate(() => window.MarketUI.now && window.MarketUI.now.name === 'admin')) await boss.tap('#mkM'); await boss.waitForSelector(sel + ':not([disabled])'); await boss.tap(sel); await boss.waitForFunction(() => document.querySelector('[data-op="cash"]:not([disabled])')); };
        await op('[data-op="unlock"][data-what="features"]'); await op('[data-op="unlock"][data-what="stalls"]'); await op('[data-op="unlock"][data-what="staff"]'); await op('[data-op="cash"][data-log="12"]'); await op('[data-op="event"]'); await fits(boss, '/m'); await shot(boss, '8-admin'); await closeSheet(boss);
        s = await save(boss); assert.ok(s.debug && s.ev, 'ต้องมีเหตุการณ์และติดธงทดสอบ'); await boss.tap('#mkEvent'); await delay(300); await fits(boss, 'เหตุการณ์'); await shot(boss, '9-event');
        await boss.locator('.mk-choice:not([disabled])').last().tap(); await boss.waitForSelector('.mk-got', { timeout: 10000 }); await shot(boss, '10-event-done'); await boss.tap('.mk-empty [data-go="close"]'); await settled(boss); assert.equal((await save(boss)).ev, null);
        await boss.evaluate(() => window.MarketUI.open('race')); await delay(300); await fits(boss, 'ตลาดจิ๋ว'); await boss.locator('[data-go="miniBuy"]').first().tap(); await boss.tap('[data-go="miniOpen"]'); await settled(boss); assert.equal((await save(boss)).race.night, 1); await shot(boss, '11-race');
        await boss.tap('[data-go="miniView"]'); await delay(900); assert.equal(await boss.locator('.mk-board .me').count(), 0, 'เซฟทดสอบต้องไม่ติดอันดับ'); await closeSheet(boss);

        // 8) ขยายตลาดจนสุด แล้วพอดีจอทุกขนาด ทุกแผ่น
        await boss.evaluate(() => window.MarketStore.debug('cash', { log: 40 })); for (let i = 0; i < 4; i++) await boss.evaluate(() => window.MarketStore.act({ a: 'expand' })); await settled(boss); assert.equal((await save(boss)).grid, 4);
        const sheets = await boss.evaluate(() => ['stalls', 'staff', 'orders', 'skills', 'cards', 'place', 'move', 'level', 'tickets', 'income', 'buffs', 'album', 'menu', 'help', 'race', 'admin']);
        for (const [w, h] of [[360, 640], [390, 844], [740, 360], [1280, 800]]) {
            await boss.setViewportSize({ width: w, height: h }); await delay(500); await fits(boss, `ตลาดใหญ่สุด ${w}x${h}`); await shot(boss, `12-full-${w}x${h}`);
            await boss.evaluate(() => window.MarketGame.arrangeStart('meatball')); await delay(150); await fits(boss, `จัดผัง ${w}x${h}`); await boss.evaluate(() => window.MarketGame.arrangeEnd());
            for (const n of sheets) { await boss.evaluate(x => window.MarketUI.open(x), n); await delay(60); await fits(boss, `${n} ${w}x${h}`); } await boss.evaluate(() => window.MarketUI.open('stall', { s: 'meatball' })); await delay(60); await fits(boss, `แผง ${w}x${h}`); await boss.evaluate(() => window.MarketUI.close());
        }
        // ซูมด้วยปุ่ม แล้วลากพื้นด้วยนิ้วเดียวเพื่อเลื่อนดู แผงต้องไม่ย้าย
        await boss.setViewportSize({ width: 360, height: 640 }); await delay(400); const cells = () => boss.evaluate(() => JSON.stringify(Object.values(window.MarketStore.S.stalls).map(x => x.cell))), c0 = await cells(), z0 = await boss.evaluate(() => window.MarketGame.scene.view.z);
        await boss.tap('#mkZoom'); await delay(350); assert.ok(await boss.evaluate(() => window.MarketGame.scene.view.z) > z0 * 1.2, 'ปุ่มซูมต้องขยาย'); const w0 = await boss.evaluate(() => window.MarketGame.scene.where(6)); await drag(boss, { x: 180, y: 300 }, { x: 120, y: 360 }); await delay(100); const w1 = await boss.evaluate(() => window.MarketGame.scene.where(6)); assert.ok(Math.hypot(w1.x - w0.x, w1.y - w0.y) > 15, 'ลากแล้วภาพต้องเลื่อน'); assert.equal(await cells(), c0); await shot(boss, '13-zoom');
        await boss.tap('#mkZoom'); await delay(350);
        const st = await boss.evaluate(() => window.MarketGame.scene.stats); assert.ok(st.ms < 14, 'วาดช้าเกินไป ' + JSON.stringify(st)); await boss.context().close();

        // 9) โหลด manifest ไม่ได้: มีปุ่มโหลดใหม่ ไม่ค้างหน้าปก
        const bad = await openPage({ noWait: true, quiet: true, before: p => p.route('**/market/manifest.json*', r => r.abort()) }); await bad.waitForFunction(() => /โหลดใหม่/.test(document.getElementById('mkCoverBtn').textContent), null, { timeout: 60000 }); await bad.context().close();

        assert.deepEqual(errors, [], errors.join('\n'));
        console.log('✅ browser-market-mobile: เปิดแผง อัปเกรด ลูกทีม ย้ายแผง เน็ตหลุด กลับมารับเงิน สองเครื่อง เหตุการณ์ ตลาดจิ๋ว /m และทุกขนาดจอ ผ่าน');
    } finally { if (browser) await browser.close().catch(() => {}); server.kill(); }
})().catch(e => { console.error('❌', e.stack || e, errors.length ? '\n' + errors.join('\n') : ''); process.exit(1); });

#!/usr/bin/env node
/**
 * ศึกปากซอย — เทสเบราว์เซอร์จริงด้วยนิ้ว (touch) บนเซิร์ฟเวอร์ชั่วคราว
 * ชนะ 1-1 ด้วยการแตะ/ลากจริงบนจอที่หมุนเอง, ผลถึง server แม้ส่งครั้งแรกไม่ผ่าน, รีเฟรชกลางศึกแล้วเล่นต่อ, พัก/สลับแท็บ,
 * ความเร็ว x1-x8 เห็นตลอด, พอดีจอและเป้าแตะ ≥44px ทุกขนาด, /m เฉพาะแอดมิน
 *
 * รัน: npm run smoke:solo:soi:browser   (SHOTS_DIR=<โฟลเดอร์> เพื่อเก็บภาพ)
 */
const { DATA_DIR } = require('./isolateTestData');
const assert = require('assert/strict');
const fs = require('fs');
const path = require('path');
const { spawn } = require('child_process');
const { randomUUID } = require('crypto');
const { chromium } = require('playwright');

const PORT = Number(process.env.SOI_BROWSER_PORT) || 8537, BASE = `http://127.0.0.1:${PORT}`, SHOTS = process.env.SHOTS_DIR || null;
if (SHOTS) fs.mkdirSync(SHOTS, { recursive: true });
const delay = ms => new Promise(r => setTimeout(r, ms));
const admin = randomUUID(), now = new Date().toISOString();
fs.writeFileSync(path.join(DATA_DIR, 'players.json'), JSON.stringify({ [admin]: { playerId: admin, playerName: 'แอดมิน', color: '#3498db', avatar: '👤', avatarFrame: 'none', isSiteAdmin: true, approved: true, createdAt: now, lastSeen: now } }));
const errors = [];
let browser;

async function openPage(opts = {}) {
    const ctx = await browser.newContext({ viewport: { width: opts.w || 390, height: opts.h || 844 }, hasTouch: !opts.desktop, isMobile: !opts.desktop, deviceScaleFactor: 1 });
    await ctx.addInitScript(() => { delete Element.prototype.requestFullscreen; /* เหมือน Safari บน iPhone */ try { sessionStorage.setItem('insiderPromoSeen', '1'); } catch (e) { /* ignore */ } });
    const page = await ctx.newPage();
    page.on('pageerror', e => errors.push('pageerror ' + e.message));
    page.on('console', m => { const at = (m.location() || {}).url || ''; if (m.type() === 'error' && (!at || at.startsWith(BASE)) && !/ (503|429) /.test(m.text())) errors.push('console ' + m.text() + ' ' + at); });
    await page.goto(`${BASE}/?playerId=${opts.id || randomUUID()}`, { waitUntil: 'domcontentloaded' });
    await page.goto(BASE + '/solo/soi', { waitUntil: 'domcontentloaded' });
    await page.waitForSelector('html.so-ready', { timeout: 20000 });
    return page;
}
const shot = async (page, name) => { if (SHOTS) await page.screenshot({ path: path.join(SHOTS, name + '.png') }); };
const waitState = (page, state, timeout = 25000) => page.waitForFunction(s => window.SoiPlay.state === s, state, { timeout });
const serverState = page => page.evaluate(() => fetch('/api/solo/soi/state').then(r => r.json()));
/** จุดกลางปุ่มบนจอจริง (คิดการหมุนให้แล้วจาก getBoundingClientRect) */
const center = (page, sel) => page.evaluate(q => { const r = document.querySelector(q).getBoundingClientRect(); return [r.left + r.width / 2, r.top + r.height / 2]; }, sel);
const tap = async (page, sel) => { const [x, y] = await center(page, sel); await page.touchscreen.tap(x, y); };
/** ลากนิ้ว: พิกัดสนาม → จอจริง */
async function dragShot(page, from, world) {
    const pts = await page.evaluate(([q, w]) => {
        const P = window.SoiPlay, b = P.box, r = document.querySelector(q).getBoundingClientRect(), vw = innerWidth;
        const x = b.x + P.scene.px(w), y = b.y + P.scene.ly(0) - 10;
        return { a: [r.left + r.width / 2, r.top + r.height / 2], b: P.rotated ? [vw - y, x] : [x, y] };
    }, [from, world]);
    const cdp = await page.context().newCDPSession(page), send = (type, p) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: p ? [{ x: p[0], y: p[1] }] : [] });
    await send('touchStart', pts.a); for (let i = 1; i <= 4; i++) await send('touchMove', [pts.a[0] + (pts.b[0] - pts.a[0]) * i / 4, pts.a[1] + (pts.b[1] - pts.a[1]) * i / 4]);
    await delay(60); await send('touchEnd'); await cdp.detach();
}
/** เล่นด้วยนิ้ว: ส่งตัวที่พร้อม + ยิงเมื่อมีกระสุน จนจบ */
async function fight(page, until) {
    const t0 = Date.now();
    while (Date.now() - t0 < 90000) {
        const s = await page.evaluate(() => { const P = window.SoiPlay, g = P.game; if (!g || P.state !== 'run') return { state: P.state }; const i = g.deck.findIndex((c, n) => window.SoiCore.canDeploy(g, n, 0)), f = g.B.find(u => u.x < 900); return { state: 'run', tick: g.tick, i, shots: g.shots, foe: f ? f.x : 0 }; });
        if (s.state === 'relic') { await delay(800); await page.evaluate(() => document.querySelector('[data-relic="0"]').click()); await delay(150); continue; }
        if (s.state !== 'run' || until && s.tick >= until) return s;
        if (s.i >= 0) await tap(page, `[data-card="${s.i}"]`); else if (s.shots > 1 && s.foe) await dragShot(page, '#soGun', s.foe);
        await delay(90);
    }
    throw new Error('สู้ไม่จบใน 90 วินาที');
}
/** ไม่มีอะไรล้นจอ และปุ่มที่เห็นใหญ่พอ */
async function fits(page, label) {
    const r = await page.evaluate(() => {
        const bad = [], W = innerWidth, H = innerHeight;
        document.querySelectorAll('#so button').forEach(b => { if (!b.offsetParent || b.closest('.so-dists')) return; const q = b.getBoundingClientRect(); if (Math.min(q.width, q.height) < 43.5) bad.push(`${b.id || b.className || b.textContent} ${q.width.toFixed(0)}x${q.height.toFixed(0)}`); if (b.closest('#soPlay') && (q.left < -1 || q.top < -1 || q.right > W + 1 || q.bottom > H + 1)) bad.push(`ล้นจอ ${b.id || b.className}`); });
        const hud = [...document.querySelectorAll('.so-hud > *')].map(e => e.getBoundingClientRect()); hud.forEach((a, i) => hud.slice(i + 1).forEach(b => { if (a.width && b.width && Math.min(a.right, b.right) - Math.max(a.left, b.left) > 1 && Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) > 1) bad.push('HUD ทับกัน'); }));
        return { bad, sw: document.documentElement.scrollWidth - W, play: !document.getElementById('soPlay').hidden && document.documentElement.scrollHeight - H };
    });
    assert.deepEqual(r.bad, [], `${label}: ${r.bad.join(', ')}`); assert.ok(r.sw <= 1, `${label}: เลื่อนแนวนอนได้ ${r.sw}px`);
}

(async () => {
    if (await fetch(BASE + '/').then(() => true, () => false)) throw new Error(`port ${PORT} มี server อื่นใช้อยู่ ผลเทสจะเป็นของเครื่องนั้น`);
    const server = spawn(process.execPath, ['app.js'], { cwd: path.join(__dirname, '..'), env: { ...process.env, NODE_ENV: 'test', SOLO_PREVIEW: 'soi', PORT: String(PORT), MONGO_URL: '', MONGODB_URI: '', ALLOW_LEGACY_SOCKET_IDENTITY: '1' }, stdio: ['ignore', 'ignore', 'pipe'] });
    let log = ''; server.stderr.on('data', d => { log += d; });
    try {
        for (let i = 0; ; i++) { if (server.exitCode !== null) throw new Error('server หยุดเอง (port ชน?) ' + log.slice(-400)); try { if ((await fetch(BASE + '/solo/soi')).ok) break; } catch (e) { /* ยังไม่ขึ้น */ } if (i > 60) throw new Error('server ไม่ขึ้น ' + log.slice(-400)); await delay(250); }
        browser = await chromium.launch();

        // 1) มือถือแนวตั้ง: จอหมุนเอง ชนะ 1-1 ด้วยนิ้ว ส่งผลครั้งแรกไม่ผ่าน
        const page = await openPage();
        assert.equal(await page.locator('#soMBtn').count(), 0, 'ผู้เล่นทั่วไปต้องไม่มี /m');
        await fits(page, 'หน้าหลัก 390x844'); await shot(page, 'hub-390');
        await page.tap('.so-panel .so-btn--primary'); await page.tap('[data-go="play"]'); await waitState(page, 'run');
        assert.equal(await page.evaluate(() => window.SoiPlay.rotated), true, 'แนวตั้งต้องหมุนสนามให้');
        await page.waitForFunction(() => !document.getElementById('soHand').hidden, null, { timeout: 8000 }); await shot(page, 'teach-390');
        await fits(page, 'สนามหมุน 390x844');
        for (const n of [2, 8, 4]) { await tap(page, `[data-speed="${n}"]`); assert.equal(await page.evaluate(() => window.SoiPlay.speed), n); }
        await fight(page, 260);
        // พัก → รีเฟรช → กลับมาที่เดิม
        await tap(page, '#soPause'); await waitState(page, 'pause'); await delay(300); await shot(page, 'pause-390');
        const was = await page.evaluate(() => window.SoiPlay.game.tick);
        await page.reload({ waitUntil: 'domcontentloaded' }); await page.waitForSelector('html.so-ready'); await waitState(page, 'pause');
        assert.equal(await page.evaluate(() => window.SoiPlay.game.tick), was, 'รีเฟรชแล้วต้องกลับมา tick เดิม');
        await tap(page, '[data-go="resume"]'); await waitState(page, 'run');
        let failed = 0; await page.route('**/api/solo/soi/result', r => failed++ ? r.continue() : r.fulfill({ status: 503, contentType: 'application/json', body: '{"success":false,"retry":true}' }));
        await fight(page);
        const end = await page.evaluate(() => ({ state: window.SoiPlay.state, over: window.SoiPlay.game && window.SoiPlay.game.over }));
        assert.equal(end.over, 'win', 'ต้องชนะ 1-1 ' + JSON.stringify(end));
        // แตะรัวค้างจากตอนสู้: แผ่นผลต้องไม่รับแตะทันทีที่ขึ้น
        // แตะจากในหน้าทันทีที่แผ่นขึ้น จึงไม่ขึ้นกับว่าเครื่องทดสอบช้าแค่ไหน
        await page.evaluate(() => new Promise((ok, no) => { const t0 = performance.now(); (function look() { const b = document.querySelector('.so-over') && document.querySelector('[data-go="next"]'); if (b) { for (let i = 0; i < 4; i++) b.click(); ok(); } else if (performance.now() - t0 > 6000) no(new Error('แผ่นผลไม่ขึ้น')); else requestAnimationFrame(look); })(); }));
        assert.equal(await page.locator('.so-over').count(), 1, 'แผ่นผลต้องยังอยู่แม้แตะรัวตอนเพิ่งขึ้น'); await delay(900); await shot(page, 'win-390'); await fits(page, 'ผล 390x844');
        await page.waitForFunction(() => window.SoiStore.pending() === 0, null, { timeout: 15000 });
        let s = await serverState(page); assert.equal(s.data.stages['1-1'].wins, 1); assert.ok(s.data.stages['1-1'].stars >= 1 && s.data.coins > 0); assert.ok(failed >= 2, 'ต้องส่งซ้ำเอง');
        assert.equal(await page.evaluate(() => Object.values(window.SoiStore.status)[0]), 'ok');

        // 2) ปิดหน้าทันทีที่จบ ก่อนแผ่นสรุปขึ้น: ผลต้องไม่หาย
        await tap(page, '[data-go="next"]'); await waitState(page, 'run'); await tap(page, '[data-speed="8"]');
        await page.route('**/api/solo/soi/result', r => r.abort());
        await fight(page); assert.equal(await page.evaluate(() => window.SoiPlay.state), 'over');
        await page.unroute('**/api/solo/soi/result'); await page.reload({ waitUntil: 'domcontentloaded' }); await page.waitForSelector('html.so-ready');
        await page.waitForFunction(() => window.SoiStore.pending() === 0, null, { timeout: 15000 });
        s = await serverState(page); assert.equal(s.data.stages['1-2'].plays, 1, 'ผล 1-2 ต้องถึง server');
        errors.splice(0, errors.length, ...errors.filter(e => !/ERR_FAILED/.test(e)));

        // อัปเกรด: จากแผ่นผล → ทีม → เลเวล 2 → อะไหล่ · ตัดเหรียญที่ server, ใส่/เอาออกทีม, เหรียญไม่พอไม่ซื้อ
        await page.evaluate(() => window.SoiUI.playStage('1-1')); await waitState(page, 'run'); await tap(page, '[data-speed="8"]'); await fight(page);
        await page.waitForSelector('.so-over [data-go="crew"]', { timeout: 6000 }); await delay(900); await fits(page, 'ผลมีปุ่มอัปเกรด'); await tap(page, '.so-over [data-go="crew"]');
        await page.waitForSelector('#soTab-crew'); await fits(page, 'ทีม 390x844'); await shot(page, 'crew-390'); const coins = (await serverState(page)).data.coins;
        await page.tap('.so-unit[data-id="dog"]'); await delay(350); await shot(page, 'unit-390'); await fits(page, 'แผ่นตัวละคร'); await page.tap('.so-sheet [data-go="buy"]');
        await page.waitForFunction(() => window.SoiStore.data().units.dog.lv === 2, null, { timeout: 12000 }); s = await serverState(page); assert.equal(s.data.units.dog.lv, 2); assert.equal(s.data.coins, coins - 20);
        await page.tap('.so-sheet [data-go="unequip"]'); await page.waitForFunction(() => !window.SoiStore.data().deck.includes('dog')); await page.tap('.so-sheet [data-go="equip"]'); await page.waitForFunction(() => window.SoiStore.data().deck.includes('dog')); await page.tap('.so-sheet [data-go="close"]');
        await page.tap('[data-tab="cart"]'); await page.tap('.so-side [data-id="barrel"]'); await delay(300); await shot(page, 'cart-390'); await fits(page, 'รถเข็น 390x844');
        for (let i = 0; i < 6; i++) { await page.tap('.so-partinfo [data-go="buy"]'); await delay(250); } s = await serverState(page); assert.ok(s.data.parts.barrel >= 1 && s.data.coins >= 0, JSON.stringify([s.data.parts, s.data.coins]));
        await page.tap('[data-tab="map"]');

        // สองจาน: สลับแล้วยิงเป็นจานใหม่ และผลยังตรงกับ server (ด่าน 1-5 ขึ้นไป ใช้รอบทดสอบในเครื่อง)
        assert.equal(await page.evaluate(() => { const d = window.SoiStore.data(), run = { mode: 'campaign', stageId: '1-5', seed: 'swap-test', deck: d.deck, dish: 'chilli', dish2: 'ice', dishLv: 1, dishLv2: 1, ability: 'airhorn', units: {}, parts: {} }; d.deck.forEach(u => { run.units[u] = { lv: 1, evo: 0, branch: null }; }); const g = window.SoiCore.createGame(run); g.debug = true; window.SoiUI.launch(g, { runId: 'swap-test-1', mode: 'campaign', stageId: '1-5' }, {}); return g.dishes.length; }), 2);
        await waitState(page, 'run'); await fits(page, 'ปุ่มสลับจาน'); await tap(page, '#soSwap'); assert.equal(await page.evaluate(() => window.SoiPlay.game.dish.id), 'ice'); await page.evaluate(() => window.SoiUI.home(true));

        // ของขลังกลางศึก: หยุดรอให้เลือก รีเฟรชแล้วยังรออยู่ เลือกแล้วศึกเดิมเดินต่อ
        await page.evaluate(() => { window.SoiUI.playStage('1-2'); }); await waitState(page, 'run'); await tap(page, '[data-speed="8"]'); await page.waitForSelector('.so-relics', { timeout: 20000 }); const held = await page.evaluate(() => window.SoiPlay.game.tick); await fits(page, 'เลือกของขลัง');
        await page.reload({ waitUntil: 'domcontentloaded' }); await page.waitForSelector('.so-relics', { timeout: 20000 }); assert.equal(await page.evaluate(() => window.SoiPlay.game.tick), held); await delay(900); await shot(page, 'relic-390');
        const offer = await page.evaluate(() => { const g = window.SoiPlay.game; return { full: g.cart >= g.cartMax, off: document.querySelector('[data-relic="3"]').disabled, text: document.querySelector('.so-relics').textContent }; }); assert.equal(offer.off, offer.full, 'ซ่อมรถเข็นตอนเลือดเต็มต้องกดไม่ได้'); assert.ok(!offer.text.includes('หอคอย'), 'ศึกเดี่ยวไม่พูดถึงหอคอย'); await tap(page, '[data-relic="0"]'); await waitState(page, 'run'); await delay(300);
        assert.ok(await page.evaluate(t => window.SoiPlay.game.relics.length === 1 && window.SoiPlay.game.tick > t, held), 'เลือกแล้วต้องเล่นต่อ'); await page.evaluate(() => window.SoiUI.home(true));
        // ท่าจากการ์ด: หลอดเต็ม = ปุ่มลอยขึ้นมา แตะแล้วใช้ท่าโดยไม่ส่งตัวเพิ่ม · แตะการ์ดยังส่งตัวเหมือนเดิม
        await page.evaluate(() => { window.SoiStore.learn('swap'); window.SoiUI.playStage('1-3'); }); await waitState(page, 'run'); await page.evaluate(() => { const g = window.SoiPlay.game; g.debug = true; g.money = 500; });
        assert.equal(await page.locator('.so-cast:visible').count(), 0); await tap(page, '[data-card="0"]'); await delay(500); await page.evaluate(() => { window.SoiPlay.game.deck[0].charge = 100; }); await page.waitForSelector('[data-cast="0"]:not([hidden])', { timeout: 4000 }); await delay(400); await fits(page, 'ปุ่มท่า'); await shot(page, 'cast-390');
        const sent = await page.evaluate(() => window.SoiPlay.game.stats.deployed); await tap(page, '[data-cast="0"]'); await page.waitForFunction(() => window.SoiPlay.game.stats.casts === 1, null, { timeout: 4000 }); assert.equal(await page.evaluate(() => window.SoiPlay.game.stats.deployed), sent, 'ใช้ท่าต้องไม่ส่งตัวเพิ่ม'); await page.evaluate(() => window.SoiUI.home(true));

        // ไฟล์ฉากเสีย: ขอไม่เกิน 3 ครั้ง เล่นต่อได้ และไม่ขออีกหลังออกจากศึก
        const bad = await openPage(); let skyAsks = 0; await bad.route('**/market-sky.webp*', r => { skyAsks++; return r.abort(); });
        await bad.evaluate(() => { window.SoiUI.playStage('1-1'); }); await waitState(bad, 'run'); await delay(4500); assert.equal(skyAsks, 3, 'ฉากเสียต้องขอ 3 ครั้ง'); await bad.evaluate(() => window.SoiUI.home(true)); await delay(600); const left = skyAsks; assert.ok(left <= 4, 'หน้าหลักโหลดภาพย่านได้อีกครั้งเดียว'); await delay(2500); assert.equal(skyAsks, left, 'ออกจากศึกแล้วต้องไม่ขอต่อ');
        // รายการภาพเสีย: ไม่เข้าสนามเปล่า มีปุ่มโหลดใหม่ แล้วกลับมาเล่นได้
        let down = true; await bad.route('**/soi/manifest.json*', r => down ? r.abort() : r.continue()); await bad.reload({ waitUntil: 'domcontentloaded' }); await bad.waitForSelector('#soReload', { timeout: 15000 }); await fits(bad, 'โหลดภาพไม่สำเร็จ'); await shot(bad, 'load-failed'); down = false; await bad.tap('#soReload'); await bad.waitForSelector('html.so-ready', { timeout: 15000 });
        // รอบจัดอันดับต้องถูกเก็บก่อนภาพโหลดเสร็จ (แอปโดนปิดระหว่างโหลดก็ไม่เสียรอบ)
        await bad.evaluate(() => window.SoiArt.release([])); await bad.route('**/soi/scenes/**', () => {}); await bad.setViewportSize({ width: 640, height: 360 }); await bad.tap('[data-tab="modes"]'); await bad.tap('.is-tower [data-go="tower"]'); await bad.waitForSelector('.so-sheet--tower'); await bad.evaluate(() => { for (let i = 0; i < 6; i++) { const b = [...document.querySelectorAll('[data-go="tpick"]')]; if (b.filter(x => x.getAttribute('aria-pressed') === 'true').length < 6) b.find(x => x.getAttribute('aria-pressed') !== 'true').click(); } }); await delay(400);
        for (const [w, h] of [[640, 360], [360, 640], [740, 360]]) { await bad.setViewportSize({ width: w, height: h }); await delay(250); const t = await bad.evaluate(() => { const el = document.getElementById('soSheet'); return { scroll: el.scrollHeight - el.clientHeight, small: [...el.querySelectorAll('button')].filter(b => b.offsetWidth < 43.5 || b.offsetHeight < 43.5).map(b => b.dataset.go + b.offsetWidth + 'x' + b.offsetHeight) }; }); assert.ok(t.scroll <= 1 && !t.small.length, `ทีมหอคอย ${w}x${h} ` + JSON.stringify(t)); await shot(bad, `tower-team-${w}`); }
        await bad.evaluate(() => document.querySelector('[data-go="towergo"]').click()); await bad.waitForFunction(() => window.SoiPlay.state === 'load', null, { timeout: 8000 }).catch(async () => { throw new Error('หอคอยไม่เริ่มโหลด ' + await bad.evaluate(() => [window.SoiPlay.state, document.getElementById('soSheet').textContent.slice(-40), document.getElementById('soSnack').textContent].join('|'))); }); await delay(200); assert.equal(await bad.evaluate(() => window.SoiPlay.state === 'load' && window.SoiStore.hasSavedRun()), true, 'ต้องเก็บรอบก่อนภาพมา'); await bad.close(); for (let i = errors.length - 1; i >= 0; i--) if (/ERR_FAILED .*(market-sky|soi\/manifest\.json)/.test(errors[i])) errors.splice(i, 1); // ตัวที่เราตั้งใจให้เสียเท่านั้น

        // เพลง (ไฟล์จำลอง): เริ่มหลังแตะ, สลับตามสถานการณ์, พัก = หยุด, ปิดเพลงแล้วจำไว้, ปิดเสียงรวม = เงียบหมด
        const wav = () => { const n = 22050 * 2, b = Buffer.alloc(44 + n * 2); b.write('RIFF', 0); b.writeUInt32LE(36 + n * 2, 4); b.write('WAVEfmt ', 8); b.writeUInt32LE(16, 16); b.writeUInt16LE(1, 20); b.writeUInt16LE(1, 22); b.writeUInt32LE(22050, 24); b.writeUInt32LE(44100, 28); b.writeUInt16LE(2, 32); b.writeUInt16LE(16, 34); b.write('data', 36); b.writeUInt32LE(n * 2, 40); for (let i = 1100; i < n - 1100; i++) b.writeInt16LE(Math.round(Math.sin(i / 8) * 6000), 44 + i * 2); return b; };
        const song = await openPage(); await song.route('**/soi/music/*', r => r.request().url().includes('music.json') ? r.fulfill({ json: { tracks: { hub: { file: 'hub.wav' }, battle: { file: 'battle.wav' }, boss: { file: 'boss.wav' } } } }) : r.fulfill({ contentType: 'audio/wav', body: wav() }));
        const playing = async name => { try { await song.waitForFunction(n => window.SoiSound.playing === n, name, { timeout: 6000 }); } catch (e) { throw new Error('เพลงต้องเป็น ' + name + ' แต่เป็น ' + JSON.stringify(await song.evaluate(() => [window.SoiSound.playing, window.SoiPlay.state, Object.keys(window.SoiSound.tracks).join()]))); } };
        assert.equal(await song.evaluate(() => window.SoiSound.playing), null, 'ยังไม่แตะต้องไม่มีเพลง'); await song.tap('[data-tab="crew"]'); await playing('hub');
        const t = await song.evaluate(() => { const x = window.SoiSound.tracks.hub; return [x.start, x.end]; }); assert.ok(Math.abs(t[0] - 0.05) < 0.01 && Math.abs(t[1] - 1.95) < 0.01, 'จุดวนต้องข้ามความเงียบหัวท้าย ' + t);
        await song.evaluate(() => window.SoiUI.playStage('1-1')); await waitState(song, 'run'); await playing('battle'); await song.evaluate(() => { const g = window.SoiPlay.game; g.debug = true; g.cart = g.cartMax * 0.2; }); await playing('boss');
        await tap(song, '#soPause'); await playing(null); await fits(song, 'พักเกม'); await tap(song, '[data-go="music"]'); await tap(song, '[data-go="resume"]'); await waitState(song, 'run'); await delay(300); assert.equal(await song.evaluate(() => window.SoiSound.playing), null, 'ปิดเพลงแล้วต้องเงียบ');
        await song.evaluate(() => window.SoiUI.home(true)); await song.reload({ waitUntil: 'domcontentloaded' }); await song.waitForSelector('html.so-ready'); assert.equal(await song.evaluate(() => window.SoiSound.music), false, 'ต้องจำว่าปิดเพลง');
        await song.tap('#soMusic'); await playing('hub'); await song.tap('#soSound'); await playing(null); await fits(song, 'หน้าหลักมีปุ่มเพลง'); await shot(song, 'hub-music'); await song.close();

        // โหมดอื่น: หอคอยเริ่มได้ ออกแล้วมีทางกลับ ไม่โดนด่านอื่นทับเงียบๆ · รายวันเริ่มเป็นรอบจัดอันดับ
        await page.tap('[data-tab="modes"]'); await page.waitForSelector('[data-go="daily"]'); await fits(page, 'ท้าทาย'); await page.tap('.is-tower [data-go="tower"]'); await fits(page, 'ทีมหอคอย'); await page.tap('[data-go="towergo"]'); await waitState(page, 'run'); await fits(page, 'หอคอย');
        await page.evaluate(() => { window.SoiUI.home(false); window.SoiUI.playStage('1-1'); }); await page.waitForSelector('[data-go="dropsaved"]'); await page.tap('.so-sheet [data-go="continue"]'); await waitState(page, 'run'); assert.equal(await page.evaluate(() => window.SoiPlay.game.mode), 'tower');
        // ผ่านชั้น 1 จริงๆ → พักไว้ก่อน → การ์ดหอคอยบอกชั้น → เล่นต่อกลับมาที่หน้าเลือกของขลังเดิม
        await page.evaluate(() => { window.SoiPlay.setSpeed(8); window.__bot = setInterval(() => { const P = window.SoiPlay, C = window.SoiCore, g = P.game; if (!g || P.state !== 'run') return; for (let i = 0; i < 6; i++) if (C.canDeploy(g, i, 0)) C.act(g, 'deploy', i); const f = g.B.find(u => !u.dead && !u.fort && u.x < 900); if (f && g.shots) { const x = C.solveAim(g, f.lane === 1 ? 1 : 0, f.x, false); if (x) C.act(g, 'fire', C.encodeFire(x.angle, x.power, false)); } }, 60); });
        await page.waitForFunction(() => window.SoiPlay.state === 'relic' || window.SoiPlay.state === 'over', null, { timeout: 60000 }); await page.evaluate(() => clearInterval(window.__bot)); assert.equal(await page.evaluate(() => window.SoiPlay.state), 'relic', 'ต้องผ่านชั้น 1');
        for (const [w, h] of [[640, 360], [390, 844]]) { await page.setViewportSize({ width: w, height: h }); await delay(800); await fits(page, `พักหอคอย ${w}`); assert.ok(await page.evaluate(() => { const e = document.getElementById('soSheet'); return e.scrollHeight - e.clientHeight; }) <= 1, 'หน้าเลือกของขลังต้องไม่เลื่อน ' + w); await shot(page, `tower-rest-${w}`); }
        const kept2 = await page.evaluate(() => [window.SoiPlay.game.tick, window.SoiPlay.game.offer.join()]); await tap(page, '.so-rest'); await page.waitForSelector('.is-tower [data-go="continue"]'); assert.match(await page.textContent('.is-tower [data-go="continue"]'), /ชั้น 1/); await page.tap('.is-tower [data-go="continue"]'); await page.waitForSelector('.so-relics', { timeout: 15000 });
        assert.deepEqual(await page.evaluate(() => [window.SoiPlay.game.tick, window.SoiPlay.game.offer.join()]), kept2, 'พักแล้วต้องกลับมาที่เดิม'); await delay(900); await tap(page, '[data-relic="0"]'); await waitState(page, 'run'); assert.equal(await page.evaluate(() => window.SoiPlay.game.floor), 2);
        await page.evaluate(() => window.SoiPlay.endRun()); await page.waitForSelector('.so-over [data-go="tomodes"]', { timeout: 6000 }); await delay(900); await fits(page, 'ผลหอคอย'); await tap(page, '[data-go="tomodes"]');
        await page.tap('.is-daily [data-go="daily"]'); await waitState(page, 'run'); assert.equal(await page.evaluate(() => window.SoiPlay.meta.ranked), true, 'รอบแรกของวันต้องจัดอันดับ'); await page.evaluate(() => window.SoiPlay.endRun()); await page.waitForSelector('.so-over [data-go="tomodes"]', { timeout: 6000 }); await delay(900); await tap(page, '[data-go="tomodes"]');
        await page.waitForSelector('[data-go="practice"]', { timeout: 10000 }); await page.tap('[data-tab="awards"]'); await fits(page, 'รางวัล'); await page.tap('[data-tab="map"]');

        // 3) หมุนเครื่องจริง → เลิกหมุนภาพ · สลับแท็บ → พักเอง
        await page.evaluate(() => window.SoiUI.playStage('1-1')); await waitState(page, 'run'); await page.setViewportSize({ width: 844, height: 390 }); await delay(500);
        assert.equal(await page.evaluate(() => window.SoiPlay.rotated), false); await fits(page, '844x390'); await fight(page, 200); await shot(page, 'battle-844');
        await page.evaluate(() => { Object.defineProperty(document, 'hidden', { configurable: true, get: () => true }); document.dispatchEvent(new Event('visibilitychange')); });
        await waitState(page, 'pause', 3000); await fits(page, 'พัก 844x390');
        await page.evaluate(() => { delete document.hidden; });

        // คูลดาวน์อ่านออก: กระสุนหมด = ปุ่มทึบ + วินาทีที่เหลือ, การ์ดติดคูลดาวน์ต่างจากเงินไม่พอ
        await page.evaluate(() => window.SoiUI.playStage('1-1')); await waitState(page, 'run'); await tap(page, '[data-speed="1"]'); await delay(200);
        await dragShot(page, '#soGun', 500); await tap(page, '[data-card="0"]'); await delay(250);
        const cd = await page.evaluate(() => { const q = s => document.querySelector(s), g = window.SoiPlay.game; return { empty: q('#soGun').classList.contains('is-empty'), sec: q('#soGun .so-cd u').textContent, left: (window.SoiCore.shotReload(g) - g.shotT) / 20, cool: q('[data-card="0"]').className, card: q('[data-card="0"] .so-cd u').textContent, poor: q('[data-card="2"]').className }; });
        assert.ok(cd.empty && Math.abs(Number(cd.sec) - cd.left) <= 1.1, 'ปืนต้องบอกวินาที ' + JSON.stringify(cd)); assert.ok(/is-cooling/.test(cd.cool) && Number(cd.card) > 0 && /is-poor/.test(cd.poor) && !/is-cooling/.test(cd.poor), JSON.stringify(cd)); await shot(page, 'cooldown-844');

        // 4) ขนาดจออื่น
        for (const [w, h] of [[640, 360], [740, 360], [844, 390], [360, 640]]) {
            await page.evaluate(() => window.SoiUI.home(true)); await page.setViewportSize({ width: w, height: h }); await delay(150); await fits(page, `หน้าหลัก ${w}x${h}`); await shot(page, `hub-${w}x${h}`);
            for (const id of ['1-1', '1-2']) { await page.evaluate(x => window.SoiUI.stageSheet(x), id); await delay(260); const over = await page.evaluate(() => { const e = document.getElementById('soSheet'); return e.scrollHeight - e.clientHeight; }); assert.ok(over <= 1, `แผ่นด่าน ${id} ${w}x${h} ต้องไม่ต้องเลื่อน (${over}px)`); await shot(page, `stage-${id}-${w}x${h}`); await page.evaluate(() => window.SoiUI.closeSheet()); }
            await page.evaluate(() => window.SoiUI.playStage('1-1')); await waitState(page, 'run'); await fight(page, 130); await fits(page, `สนาม ${w}x${h}`); await shot(page, `battle-${w}x${h}`);
        }
        await page.evaluate(() => window.SoiPlay.setUpright(true)); await delay(400); await fits(page, 'แนวตั้ง 360x640'); await shot(page, 'upright-360x640');
        await page.setViewportSize({ width: 390, height: 844 }); await delay(400); await fits(page, 'แนวตั้ง 390x844'); await shot(page, 'upright-390x844');
        await page.context().close();

        // 5) เดสก์ท็อป + คีย์บอร์ด + แอดมิน
        const desk = await openPage({ w: 1280, h: 800, desktop: true, id: admin }); assert.equal(await desk.locator('#soMBtn').count(), 1, 'แอดมินต้องมี /m'); await shot(desk, 'hub-1280');
        await desk.evaluate(() => window.SoiUI.playStage('1-1')); await waitState(desk, 'run'); await delay(400); await desk.keyboard.press('1'); await delay(300);
        assert.equal(await desk.evaluate(() => window.SoiPlay.game.stats.deployed), 1, 'ปุ่ม 1 ต้องส่งตัวแรก'); await desk.click('[data-card="0"]', { force: true }); await delay(2500); await fits(desk, '1280x800'); await shot(desk, 'battle-1280');
        await desk.setViewportSize({ width: 1920, height: 1000 }); await delay(400); await fits(desk, '1920x1000'); await shot(desk, 'battle-1920');
        // /m: คำสั่งผ่าน server ก่อน, รอบที่ใช้ไม่ถูกบันทึก, ปลดล็อกแล้วเล่นโหมดยากได้ · โหมดยากส่งผลจริงไม่ได้ถ้าใช้ /m
        const before = (await serverState(desk)).data.plays; await desk.setViewportSize({ width: 1280, height: 800 }); await desk.click('#soMBtn'); assert.equal(await desk.evaluate(() => window.SoiPlay.state), 'pause'); await fits(desk, '/m'); await shot(desk, 'admin-1280');
        await desk.click('[data-m="money"]'); await waitState(desk, 'run'); assert.ok(await desk.evaluate(() => window.SoiPlay.game.money > 400 && window.SoiPlay.game.debug)); assert.equal(await desk.locator('#soDebugTag').isVisible(), true);
        await desk.click('#soMBtn'); await desk.click('[data-m="charge"]'); await waitState(desk, 'run'); assert.ok(await desk.evaluate(() => window.SoiPlay.game.deck.every(c => c.charge === 100)), '/m ท่าเต็มทุกใบ');
        await desk.click('#soMBtn'); await desk.click('[data-m="win"]'); await desk.waitForSelector('.so-over', { timeout: 8000 }); await delay(900); assert.equal((await serverState(desk)).data.plays, before, 'รอบที่ใช้ /m ต้องไม่ถูกบันทึก'); await desk.click('[data-go="home"]');
        await desk.click('#soMHub'); await desk.click('[data-m="unlock"]'); await desk.waitForFunction(() => window.SoiStore.data().debugUnlock); await desk.click('.so-sheet [data-go="close"]');
        const open5 = async () => { await desk.click('[data-dist="5"]'); assert.equal(await desk.locator('.so-stages .is-locked').count(), 0, 'ปลดล็อกแล้วทุกด่านต้องเปิด'); assert.equal(await desk.locator('.so-dists .is-locked').count(), 0); };
        await open5(); await desk.reload({ waitUntil: 'domcontentloaded' }); await desk.waitForSelector('html.so-ready'); await open5(); await shot(desk, 'unlocked-1280'); // อยู่ต่อหลังรีเฟรช
        await desk.click('[data-tab="crew"]'); assert.equal(await desk.locator('#soTab-crew .so-unit.is-locked').count(), 0, 'ตัวละครต้องเปิดหมด'); await desk.click('.so-unit[data-id="elephant"]'); await desk.click('.so-sheet [data-go="equip"]'); await desk.waitForSelector('[data-go="swap"], .so-sheet [data-go="unequip"]'); if (await desk.locator('[data-go="swap"]').count()) await desk.locator('[data-go="swap"]').first().click(); else await desk.click('.so-sheet [data-go="close"]');
        await desk.waitForFunction(() => window.SoiStore.data().deck.includes('elephant')); await desk.click('[data-go="pickdish2"]'); assert.equal(await desk.locator('.so-picks .is-locked').count(), 0, 'จานต้องเปิดหมด'); await desk.click('.so-picks [data-id="durian"]'); await desk.waitForFunction(() => window.SoiStore.data().dish2 === 'durian');
        await desk.click('[data-tab="map"]'); await desk.click('[data-dist="5"]'); await desk.click('[data-hard="1"]'); await desk.click('[data-stage="5-10"]'); await desk.click('.so-sheet [data-go="play"]'); await waitState(desk, 'run'); assert.deepEqual(await desk.evaluate(() => [window.SoiPlay.game.mode, window.SoiPlay.game.debug, window.SoiPlay.game.deck.some(c => c.id === 'elephant')]), ['hard', true, true], 'ด่านที่ยังไม่ปลดล็อกจริงต้องเป็นรอบทดสอบ'); await delay(800); await shot(desk, 'hard-1280');
        const kept = (await serverState(desk)).data; assert.equal(kept.deck.includes('elephant'), false, 'ตัวทดสอบต้องไม่เข้าเซฟจริง'); assert.equal(kept.plays, before); await desk.evaluate(() => window.SoiUI.home(true));
        await desk.evaluate(() => window.SoiStore.debug('lock')); await desk.waitForFunction(() => !window.SoiStore.data().openAll); await desk.click('[data-dist="5"]'); assert.ok(await desk.locator('.so-stages .is-locked').count() > 5, 'ล็อกกลับแล้วต้องล็อก'); assert.equal(await desk.evaluate(() => window.SoiStore.data().deck.includes('elephant')), false);

        assert.deepEqual(errors, []);
        console.log('browser-soi-mobile: ผ่าน');
    } finally { if (browser) await browser.close().catch(() => {}); server.kill('SIGTERM'); }
})().catch(error => { console.error('browser-soi-mobile ไม่ผ่าน:', error.message, errors.slice(0, 4)); process.exitCode = 1; setTimeout(() => process.exit(1), 300); });

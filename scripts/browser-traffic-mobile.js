#!/usr/bin/env node
/**
 * สี่แยกวุ่นวาย — เทสเบราว์เซอร์จริงด้วยนิ้วจริง (touch) บนเซิร์ฟเวอร์ชั่วคราว
 * หน้าแผนที่, เล่น 1-1 จนชนะ, ส่งผลไม่ผ่านแล้วส่งใหม่เอง, แพ้, พัก/เล่นต่อ/สลับแท็บ/รีเฟรช, เลือกเพิร์ก,
 * คำเตือนรายวัน, /m เฉพาะแอดมิน, พอดีจอและเป้าแตะที่ 360×640 / 360×740 / 390×844 / แนวนอน / เดสก์ท็อป
 * ไม่ผูกกับตัวเลขของด่าน: อ่านสถานะจาก engine แล้วแตะแยกที่แดงรออยู่เยอะกว่า
 *
 * รัน: npm run smoke:solo:traffic:browser   (SHOTS_DIR=<โฟลเดอร์> เพื่อเก็บภาพ)
 */
const { DATA_DIR } = require('./isolateTestData');
const assert = require('assert/strict');
const fs = require('fs');
const path = require('path');
const { spawn } = require('child_process');
const { randomUUID } = require('crypto');
const { chromium } = require('playwright');

const PORT = Number(process.env.TRAFFIC_BROWSER_PORT) || 8498, BASE = `http://127.0.0.1:${PORT}`, SHOTS = process.env.SHOTS_DIR || null;
if (SHOTS) fs.mkdirSync(SHOTS, { recursive: true });
const delay = ms => new Promise(r => setTimeout(r, ms));
const admin = randomUUID(), now = new Date().toISOString();
fs.writeFileSync(path.join(DATA_DIR, 'players.json'), JSON.stringify({ [admin]: { playerId: admin, playerName: 'แอดมิน', color: '#3498db', avatar: '👤', avatarFrame: 'none', isSiteAdmin: true, approved: true, createdAt: now, lastSeen: now } }));
const errors = [];
let browser;

async function openPage(opts = {}) {
    const ctx = await browser.newContext({ viewport: { width: opts.w || 390, height: opts.h || 844 }, hasTouch: true, isMobile: !opts.desktop, deviceScaleFactor: 1 });
    await ctx.addInitScript(() => { try { sessionStorage.setItem('insiderPromoSeen', '1'); } catch (e) { /* ignore */ } });
    const page = await ctx.newPage();
    page.on('pageerror', e => errors.push('pageerror ' + e.message));
    page.on('console', m => { const at = (m.location() || {}).url || ''; if (m.type() === 'error' && (!at || at.startsWith(BASE)) && !/ (503|429) /.test(m.text())) errors.push('console ' + m.text() + ' ' + at); });
    await page.goto(`${BASE}/?playerId=${opts.id || randomUUID()}`, { waitUntil: 'domcontentloaded' });
    await page.goto(BASE + '/solo/traffic', { waitUntil: 'domcontentloaded' });
    await page.waitForSelector('html.tf-ready', { timeout: 20000 });
    return page;
}
const shot = async (page, name) => { if (SHOTS) await page.screenshot({ path: path.join(SHOTS, name + '.png') }); };
const status = page => page.evaluate(() => { const p = window.TrafficUI.play, g = p.game; return g ? { state: p.state, tick: g.tick, over: g.over, hearts: g.hearts, perks: g.perks.length, stage: g.stage } : { state: 'idle' }; });
const waitState = (page, state, timeout = 15000) => page.waitForFunction(s => window.TrafficUI.play.state === s, state, { timeout });
const serverState = page => page.evaluate(() => fetch('/api/solo/traffic/state').then(r => r.json()));

/** หาแยกที่ควรแตะตอนนี้ (จุดกลางเป้าบนจอ) จากสถานะจริงของ engine */
const nextTap = page => page.evaluate(() => {
    const P = window.TrafficUI.play, C = window.TrafficCore, g = P.game;
    if (P.state !== 'run') return { state: P.state };
    const box = document.getElementById('tfStage').getBoundingClientRect(), q = { x: 0, y: 0 };
    const at = n => { if (n.type === 'x' || n.type === 't3' || n.type === 'o') { q.x = n.x; q.y = n.y; } else P.scene.nodeBadge(n, q); P.scene.toCss(q.x, q.y, q); return { state: 'run', x: q.x + box.left, y: q.y + box.top }; };
    const rush = {}; // ชุดรถ/รถพิเศษกำลังถึงแยกไหน: ได้เขียวอยู่ห้ามสลับ, ติดแดงให้รีบเปิด
    for (const v of g.vehicles) {
        if (!(v.platoon && !v.platoon.cut) && !v.siren) continue;
        const seg = g.segs[v.route[v.ri]], c = g.segs[v.route[v.ri + 1]];
        if (!seg || !c || !(c.node >= 0) || !c.mask) continue;
        const r = rush[c.node] = rush[c.node] || { green: false, red: false };
        if ((c.mask >> g.nodes[c.node].phase) & 1) r.green = true; else if (seg.len - v.s < 150) r.red = true;
    }
    let best = null, gain = 0.8;
    for (const n of g.nodes) {
        if (n.passive || !n.open) continue;
        if (n.dark || (n.crash && !n.crash.tow)) return at(n);
        if (n.sig !== C.GREEN || n.crash || n.type === 'b' || n.type === 'g') continue;
        let d = 0;
        if (n.type === 'l') { const eta = P.scene.trainEta(n); if (n.phase === 0 && eta >= 0 && eta < 120) d = 99; else if (n.phase === 1 && eta < 0 && !n.trainIn && n.since > 25) d = 50; }
        else if (n.type === 'p') d = n.phase === 0 ? (n.crowd >= 6 && n.since > 90 ? 30 : 0) : (n.since > 80 ? 40 : 0);
        else if (rush[n.i] && rush[n.i].green) d = 0;
        else if (rush[n.i] && rush[n.i].red) d = 20;
        else if (n.since > 55) d = C.pressure(g, n, 1 - n.phase) - C.pressure(g, n, n.phase) * 1.3;
        if (d > gain) { gain = d; best = n; }
    }
    return best ? at(best) : { state: 'run' };
});
async function playUntil(page, done, ms = 150000) {
    const limit = Date.now() + ms;
    while (Date.now() < limit) {
        const s = await status(page);
        if (done(s)) return s;
        const t = await nextTap(page);
        if (t.x) await page.touchscreen.tap(t.x, t.y);
        await delay(120);
    }
    throw new Error('timed out: ' + JSON.stringify(await status(page)));
}

/** หน้าเล่น: ทุกอย่างอยู่ในจอเดียว ไม่ทับกัน ปุ่ม ≥44px และแยกทุกแยกแตะโดนจริง */
async function checkFit(page, label) {
    const r = await page.evaluate(() => {
        const P = window.TrafficUI.play, W = innerWidth, H = innerHeight, bad = [], q = { x: 0, y: 0 };
        const doc = document.documentElement;
        if (doc.scrollWidth > W + 1) bad.push('horizontal scroll ' + doc.scrollWidth);
        window.scrollTo(0, 500); if (window.scrollY > 0) bad.push('page scrolls while playing');
        document.querySelectorAll('#tfPlay button').forEach(b => { const x = b.getBoundingClientRect(); if (!x.width) return; if (x.width < 43.5 || x.height < 43.5) bad.push(`small ${b.id || b.className} ${x.width}x${x.height}`); if (x.left < -1 || x.top < -1 || x.right > W + 1 || x.bottom > H + 1) bad.push('off screen ' + (b.id || b.className)); });
        document.querySelectorAll('#tfPlay .tf-goal b, #tfScore, #tfTime').forEach(b => { const x = b.getBoundingClientRect(), p = b.parentElement.getBoundingClientRect(); if (x.right > p.right + 1 || x.left < p.left - 1) bad.push('clipped ' + b.id); });
        const stage = document.getElementById('tfStage').getBoundingClientRect();
        if (stage.width * stage.height < W * H * 0.55) bad.push('stage is only ' + Math.round(stage.width * stage.height / W / H * 100) + '%');
        P.game.nodes.forEach((n, i) => {
            if (n.passive || !n.open) return;
            if (n.type === 'x' || n.type === 't3' || n.type === 'o') { q.x = n.x; q.y = n.y; } else P.scene.nodeBadge(n, q);
            P.scene.toCss(q.x, q.y, q);
            if (q.x < 16 || q.y < 16 || q.x > stage.width - 16 || q.y > stage.height - 16) bad.push('junction off stage ' + i);
            for (const [dx, dy] of [[0, 0], [21, 0], [-21, 0], [0, 21], [0, -21]]) { const h = P.scene.hit(q.x + dx, q.y + dy); if (!h || (h.node !== i && !h.tow)) { bad.push(`junction ${i} misses ${dx},${dy}`); break; } }
        });
        return bad;
    });
    assert.deepEqual(r, [], label);
    await shot(page, 'fit-' + label);
}
async function checkHub(page, label) {
    for (const tab of ['map', 'endless', 'daily', 'shop', 'awards']) {
        await page.locator('#tfNav-' + tab).tap();
        const r = await page.evaluate(() => {
            const bad = [];
            if (document.documentElement.scrollWidth > innerWidth + 1) bad.push('horizontal scroll');
            document.querySelectorAll('#tfHub button, #tfHub a').forEach(b => { const x = b.getBoundingClientRect(); if (x.width && (x.width < 43.5 || x.height < 43.5)) bad.push(`small ${b.className} ${x.width}x${x.height}`); });
            document.querySelectorAll('#tfHub h3, #tfHub b, #tfHub small, #tfHub .tf-btn, #tfHub .tf-nav span').forEach(b => { if (b.scrollWidth > b.clientWidth + 2 && b.clientWidth && getComputedStyle(b).display !== 'inline' && getComputedStyle(b).textOverflow !== 'ellipsis') bad.push('clipped ' + b.textContent.trim().slice(0, 20)); });
            return bad;
        });
        assert.deepEqual(r, [], label + ' ' + tab);
    }
    await page.locator('#tfNav-map').tap();
}
/** แถบความเร็ว: เห็นครบ 4 ปุ่มติดกับเมือง ตัวเลขอ่านออกทุกสถานะ ปุ่มที่ใช้อยู่เป็นสีแดงปุ่มเดียว */
async function checkSpeeds(page, label) {
    for (const n of [1, 2, 4, 8]) {
        await page.locator(`[data-speed="${n}"]`).click(); await delay(40);
        const r = await page.evaluate(n => {
            const rgb = c => c.match(/[\d.]+/g).map(Number), lum = c => { const [a, b, d] = c.map(v => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; }); return 0.2126 * a + 0.7152 * b + 0.0722 * d; };
            const bad = [], stage = document.getElementById('tfStage').getBoundingClientRect(), box = document.getElementById('tfSpeeds').getBoundingClientRect();
            if (innerWidth > 900 && stage.height < innerHeight * 0.9) bad.push('speed bar eats the map');
            if (window.TrafficUI.play.speed !== n) bad.push('speed is ' + window.TrafficUI.play.speed);
            if (Math.max(stage.left - box.right, box.left - stage.right, stage.top - box.bottom, box.top - stage.bottom) > 8) bad.push('far from the map');
            document.querySelectorAll('[data-speed]').forEach(b => {
                const st = getComputedStyle(b), x = b.getBoundingClientRect(), bg = rgb(st.backgroundColor), fg = rgb(st.color), on = Number(b.dataset.speed) === n, a = lum(fg), c = lum(bg), ratio = (Math.max(a, c) + 0.05) / (Math.min(a, c) + 0.05);
                if (bg[3] === 0 || ratio < 4.5) bad.push(`${b.textContent} contrast ${ratio.toFixed(1)}`);
                if (x.width < 44 || x.height < 44) bad.push(`${b.textContent} is ${x.width}x${x.height}`);
                const red = bg[0] > 180 && bg[1] < 90 && bg[2] < 90;
                if (red !== on || (b.getAttribute('aria-pressed') === 'true') !== on) bad.push(`${b.textContent} ${on ? 'is not' : 'is'} marked as current`);
                const top = document.elementFromPoint(x.left + x.width / 2, x.top + x.height / 2); if (top !== b) bad.push(b.textContent + ' is covered');
            });
            return bad;
        }, n);
        assert.deepEqual(r, [], `speed ×${n} ${label}`);
    }
}
const startDebug = (page, cfg) => page.evaluate(c => { window.TrafficUI.close(true); window.TrafficUI.play.start(c); }, cfg);

(async () => {
    const child = spawn(process.execPath, [path.join(__dirname, '..', 'app.js')], { cwd: path.join(__dirname, '..'), env: { ...process.env, PORT: String(PORT), MONGO_URL: '', MONGODB_URI: '', NODE_ENV: 'test', ALLOW_LEGACY_SOCKET_IDENTITY: '1' }, stdio: ['ignore', 'pipe', 'pipe'] });
    let out = ''; child.stdout.on('data', c => { out += c; }); child.stderr.on('data', c => { out += c; });
    const step = name => console.log('ok', name);
    try {
        const limit = Date.now() + 40000;
        while (!/HTTP ready on port|Server started on port/.test(out)) { if (Date.now() > limit || child.exitCode !== null) throw new Error('boot failed\n' + out.slice(-1500)); await delay(100); }
        browser = await chromium.launch(require('./browserOptions')());

        // หน้าแผนที่
        const page = await openPage();
        assert.equal(await page.locator('.tf-lv').count(), 40);
        assert.equal(await page.locator('.tf-lv.is-locked').count(), 39);
        assert.equal(await page.locator('#tfMBtn, #tfMHub').count(), 0, '/m must not exist for players');
        assert.equal(await page.evaluate(() => Array.from(document.scripts).some(s => /traffic-admin/.test(s.src))), false);
        await checkHub(page, '390x844');
        await shot(page, 'hub'); step('hub');

        // 1-1 จนชนะด้วยการแตะจริง · ส่งผลครั้งแรกโดน 503 ต้องเก็บแล้วส่งเองใหม่
        let blocked = 0;
        await page.route('**/api/solo/traffic/result', route => (blocked++ ? route.continue() : route.fulfill({ status: 503, contentType: 'application/json', body: JSON.stringify({ ok: false, error: 'busy', retry: true }) })));
        await page.locator('.tf-cta button').tap();
        await page.locator('[data-act="play"]').tap();
        await waitState(page, 'card'); await waitState(page, 'run');
        await page.waitForFunction(() => !document.getElementById('tfHand').hidden, null, { timeout: 60000 });
        await shot(page, 'hand');
        await page.locator('[data-speed="2"]').tap();
        assert.equal((await playUntil(page, s => s.over)).over, 'win');
        await page.waitForSelector('.is-result .tf-bigstars .on');
        await page.waitForFunction(() => /ส่งใหม่ให้อัตโนมัติ/.test(document.getElementById('tfSave').textContent), null, { timeout: 8000 });
        await page.waitForFunction(() => document.getElementById('tfSave').textContent === 'บันทึกแล้ว', null, { timeout: 40000 });
        let s = await serverState(page);
        assert.equal(s.data.levels['1-1'].wins, 1); assert.equal(s.data.plays, 1, 'a retried result counts once');
        await shot(page, 'result-win'); step('1-1 won by taps, 503 retried once');

        await page.locator('[data-act="next"]').tap(); assert.equal(await page.evaluate(() => window.TrafficUI.play.game.levelId), '1-2');

        // ×8: เดินทุก tick, แตะลงตรง tick ที่เห็น, เล่นซ้ำได้ผลเดิม
        const fast = await page.evaluate(() => new Promise(done => {
            const P = window.TrafficUI.play, C = window.TrafficCore; window.TrafficUI.close(true);
            P.start({ mode: 'endless', seed: 'fast8', tools: [], skin: 'city' }); document.querySelector('[data-speed="8"]').click();
            const g = P.game; let steps = 0, n = 0, begun = 0;
            const stage = document.getElementById('tfStage'), q = { x: 0, y: 0 };
            (function watch() {
                if (P.state === 'card') stage.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, pointerId: 9, clientX: 5, clientY: 200 }));
                if (P.state === 'run' && !begun) begun = performance.now();
                if (P.state === 'run' && ++n % 12 === 0) { const t = g.nodes.find(x => x.open && !x.passive && x.type === 'x'), b = stage.getBoundingClientRect(); P.scene.toCss(t.x, t.y, q); const o = { bubbles: true, pointerId: 7, clientX: q.x + b.left, clientY: q.y + b.top }, at = g.tick; stage.dispatchEvent(new PointerEvent('pointerdown', o)); window.dispatchEvent(new PointerEvent('pointerup', o)); const last = C.exportRun(g, 'x-test-1').log.slice(-1)[0]; if (last && last[0] > at) steps++; }
                if (g.over || g.offer || g.tick > 1200) { const wall = (performance.now() - begun) / 1000; if (!g.over) { if (g.offer) C.act(g, 'perk', 0); C.act(g, 'end'); }
                    const r = C.createReplay(C.exportRun(g, 'x-test-1')); while (!r.run(5000)); const a = C.result(g), b = C.result(r.game); P.start({ mode: 'campaign', levelId: '1-2', seed: 'after', tools: [], skin: 'city' });
                    done({ error: r.error || null, same: JSON.stringify(a) === JSON.stringify(b), taps: C.exportRun(g, 'x-test-1').log.length, rate: g.tick / wall / 30, steps }); return; }
                requestAnimationFrame(watch);
            })();
        }));
        assert.equal(fast.error, null); assert.equal(fast.same, true, 'the replay of a ×8 run gives the same result'); assert.ok(fast.taps > 5); assert.equal(fast.steps, 0);
        step(`×8 run replays exactly (${fast.rate.toFixed(1)}× measured here)`);

        // พัก เวลาหยุด → เล่นต่อมีนับถอยหลัง → สลับแท็บพักเอง → รีเฟรชแล้วเล่นต่อได้
        await playUntil(page, x => x.state === 'run' && x.tick > 40);
        await page.locator('#tfPause').tap();
        let a = await status(page); await delay(500); let b = await status(page);
        assert.equal(a.state, 'paused'); assert.equal(a.tick, b.tick, 'time stops while paused');
        await page.locator('[data-act="resume"]').tap();
        await waitState(page, 'count'); assert.equal((await status(page)).tick, a.tick); await waitState(page, 'run');
        await page.evaluate(() => { Object.defineProperty(document, 'hidden', { configurable: true, get: () => true }); document.dispatchEvent(new Event('visibilitychange')); });
        assert.equal((await status(page)).state, 'paused', 'hidden tab pauses');
        a = await status(page);
        await page.reload({ waitUntil: 'domcontentloaded' }); await page.waitForSelector('html.tf-ready');
        b = await status(page); assert.equal(b.state, 'paused'); assert.equal(b.tick, a.tick, 'reload resumes the same tick'); step('pause, resume, hidden tab, reload');

        // แพ้: ไม่แตะอะไรเลย
        await page.locator('[data-act="resume"]').tap(); await waitState(page, 'run'); await page.locator('[data-speed="2"]').tap();
        await page.waitForSelector('.is-result', { timeout: 150000 });
        assert.equal((await status(page)).over, 'lose');
        await shot(page, 'result-lose');
        await page.locator('[data-act="again"]').tap();
        await page.waitForFunction(() => window.TrafficUI.play.game && !window.TrafficUI.play.game.over); step('loss and one-tap retry');

        // ไม่รู้จบ: เลือกเพิร์กจากการ์ด
        await page.locator('#tfPause').tap(); await page.locator('[data-act="quit"]').tap();
        await page.locator('#tfNav-endless').tap(); await page.locator('[data-act="endless"]').tap();
        await waitState(page, 'run'); await page.locator('[data-speed="2"]').tap();
        await playUntil(page, x => x.state === 'offer' || x.over);
        await page.waitForSelector('.tf-perk'); assert.equal(await page.locator('.tf-perk').count(), 3);
        await delay(600); await shot(page, 'perks');
        await page.locator('.tf-perk').nth(1).tap();
        await page.waitForFunction(() => window.TrafficUI.play.game.perks.length === 1 && window.TrafficUI.play.state === 'run');
        await checkFit(page, 'endless-390x844');
        await page.locator('#tfPause').tap(); await page.locator('[data-act="end"]').tap(); await page.locator('[data-act="end-yes"]').tap();
        await page.waitForFunction(() => (document.getElementById('tfSave') || {}).textContent === 'บันทึกแล้ว', null, { timeout: 20000 });
        assert.equal((await serverState(page)).data.endless.plays, 1); step('endless perk pick');

        // รายวัน: เตือนก่อน ยกเลิกแล้วต้องยังไม่ถูกใช้
        await page.locator('[data-act="hub"]').tap(); await page.locator('#tfNav-daily').tap();
        await page.locator('[data-act="daily"]').tap();
        assert.match(await page.locator('#tfSheet').innerText(), /มีรอบเดียว/); await shot(page, 'daily-warning');
        await page.locator('#tfSheet [data-act="close"]').tap();
        assert.equal((await serverState(page)).daily.started, false, 'cancelling the warning does not use the ranked run');
        await page.locator('[data-act="daily"]').tap(); await page.locator('[data-act="daily-go"]').tap();
        await page.waitForFunction(() => window.TrafficUI.play.game && window.TrafficUI.play.game.mode === 'daily');
        assert.equal(await page.evaluate(() => window.TrafficUI.play.meta.ranked), true);
        await playUntil(page, x => x.tick > 150);
        await page.locator('#tfPause').tap(); assert.match(await page.locator('#tfSheet').innerText(), /จบรอบทันที/);
        await page.route('**/api/solo/traffic/result', route => route.fulfill({ status: 429, contentType: 'application/json', body: JSON.stringify({ success: false, error: 'busy', retry: true }) }));
        await page.locator('[data-act="end"]').tap(); await page.locator('[data-act="end-yes"]').tap();
        await page.waitForSelector('#tfSave.is-wait'); const score = await page.evaluate(() => window.TrafficUI.play.game.score);
        await page.locator('[data-act="again"]').tap(); await delay(600);
        assert.equal(await page.evaluate(() => window.TrafficUI.play.state), 'over', 'practice must wait until the ranked result is delivered');
        await page.unroute('**/api/solo/traffic/result');
        await page.waitForFunction(() => (document.getElementById('tfSave') || {}).textContent === 'บันทึกแล้ว', null, { timeout: 40000 });
        assert.equal((await serverState(page)).daily.result.score, score);
        await page.locator('[data-act="hub"]').tap(); await page.waitForSelector('[data-act="daily-practice"]');
        assert.equal(await page.locator('[data-act="daily"]').count(), 0); step('daily warning and ranked run');
        await page.context().close();

        // /m
        const boss = await openPage({ id: admin });
        await boss.locator('#tfMHub').tap(); await boss.locator('[data-m="unlock"]').tap();
        await boss.waitForFunction(() => window.TrafficStore.data().debugUnlock); await boss.locator('[data-m="close"]').tap();
        await startDebug(boss, { mode: 'campaign', levelId: '5-8', seed: 'fit', tools: ['officer', 'freeze', 'wave'], toolLevels: {}, skin: 'classic' });
        await boss.waitForFunction(() => window.TrafficUI.play.state !== 'idle'); await waitState(boss, 'run', 20000);
        for (const [w, h] of [[360, 640], [360, 740], [390, 844], [740, 360], [1280, 800]]) { await boss.setViewportSize({ width: w, height: h }); await delay(350); await checkFit(boss, `${w}x${h}`); await checkSpeeds(boss, `${w}x${h} with tools`); }
        await startDebug(boss, { mode: 'campaign', levelId: '5-8', seed: 'fit2', tools: [], toolLevels: {}, skin: 'classic' }); await delay(300);
        assert.equal((await boss.evaluate(() => window.TrafficUI.play.speed)), 8, 'speed is remembered between levels');
        for (const [w, h] of [[360, 640], [740, 360], [1280, 800], [1920, 1000], [2560, 1080]]) { await boss.setViewportSize({ width: w, height: h }); await delay(350); await checkFit(boss, `${w}x${h} no tools`); await checkSpeeds(boss, `${w}x${h} no tools`); }
        for (const n of [2, 4, 1]) { await boss.keyboard.press(String(n)); assert.equal(await boss.evaluate(() => window.TrafficUI.play.speed), n, 'key ' + n); }
        await boss.setViewportSize({ width: 360, height: 640 }); await delay(250); step('fit at five sizes');
        await boss.locator('#tfMBtn').tap(); await boss.locator('[data-m="event"]').tap();
        await boss.waitForSelector('#tfDebugTag:not([hidden])', { state: 'attached' }); await shot(boss, 'admin');
        await boss.locator('[data-m="win"]').tap(); await boss.waitForSelector('.is-result');
        assert.match(await boss.locator('#tfSheet').innerText(), /ไม่บันทึกผล/);
        assert.equal((await serverState(boss)).data.plays, 0, 'debug runs are never recorded');
        await boss.locator('[data-act="hub"]').tap();
        for (const [w, h] of [[360, 640], [360, 740]]) { await boss.setViewportSize({ width: w, height: h }); await delay(300); await checkHub(boss, `${w}x${h}`); }
        step('/m for admins only');
        assert.deepEqual([...new Set(errors)], [], 'no page or console errors');
        console.log('browser-traffic-mobile OK');
    } finally {
        if (browser) await browser.close();
        child.kill('SIGTERM'); await delay(300); if (child.exitCode === null && child.signalCode === null) child.kill('SIGKILL');
    }
})().catch(e => { console.error(e); process.exitCode = 1; });

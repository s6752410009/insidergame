#!/usr/bin/env node
/**
 * ศึกปากซอย — เบราว์เซอร์จริง: รอบที่เล่นแล้วต้องไม่หายเงียบๆ (เครื่องเกมเปลี่ยนรุ่น, สองเครื่อง, ข้ามวัน, จบรอบไม่ได้)
 * แต่ละข้อแยกผู้เล่นกัน รันครบทุกข้อแล้วค่อยสรุป · เลือกข้อ: node scripts/browser-soi-save.js old-battle two-devices
 */
const { DATA_DIR } = require('./isolateTestData');
const assert = require('assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawn } = require('child_process');
const { randomUUID } = require('crypto');
const { chromium } = require('playwright');
const ARCHIVE = fs.mkdtempSync(path.join(os.tmpdir(), 'soi-engines-')); process.env.SOI_ENGINE_ARCHIVE = ARCHIVE;
process.on('exit', () => fs.rmSync(ARCHIVE, { recursive: true, force: true }));
const { versionOf, HOME, FILES, current } = require('../games/solo/lib/soiEngines');
const A = require('./soi-autoplayer'), P = require('../public/js/solo/soi-progress'), C = require('../public/js/solo/soi-core');

const PORT = Number(process.env.SOI_SAVE_PORT) || 8541, BASE = `http://127.0.0.1:${PORT}`, SHOTS = process.env.SHOTS_DIR || null;
if (SHOTS) fs.mkdirSync(SHOTS, { recursive: true });
const delay = ms => new Promise(r => setTimeout(r, ms));
let shift = 0; const clock = ms => { shift = ms; fs.writeFileSync(path.join(DATA_DIR, 'test-clock'), String(ms)); }, pass = ms => clock(shift + ms);
let browser;

// รุ่นก่อน: ไฟล์จริงที่เลือดผีตัวเล็กต่างไป
const OLD = (() => {
    const tmp = path.join(ARCHIVE, 'tmp'); fs.mkdirSync(tmp);
    FILES.forEach(f => { let t = fs.readFileSync(path.join(HOME, f), 'utf8'); if (f === 'soi-defs.js') t = t.replace(/(foe\('shade'[^\n]*?\bhp: )(\d+)/, (m, a) => a + 140); fs.writeFileSync(path.join(tmp, f), t); });
    const ver = versionOf(tmp); fs.renameSync(tmp, path.join(ARCHIVE, ver)); assert.notEqual(ver, current.ver); return { ver, C: require(path.join(ARCHIVE, ver, 'soi-core.js')) };
})();
// รุ่นที่เก็บไว้จริงทุกรุ่น + รุ่นที่หน้าเว็บนี้ใช้ไม่ได้ (ไม่มีฟังก์ชันที่หน้าเรียก / ไฟล์หาย)
const REAL = path.join(HOME, 'soi-engines'), KEPT = fs.existsSync(REAL) ? fs.readdirSync(REAL).filter(n => fs.statSync(path.join(REAL, n)).isDirectory()) : [];
KEPT.forEach(v => fs.cpSync(path.join(REAL, v), path.join(ARCHIVE, v), { recursive: true }));
const BROKEN = '00000000bad1', HALF = '00000000bad2';
[BROKEN, HALF].forEach(v => fs.cpSync(HOME, path.join(ARCHIVE, v), { recursive: true, filter: f => f === HOME || FILES.includes(path.basename(f)) }));
(f => { const was = fs.readFileSync(f, 'utf8'), t = was.replace('normalize, isUnlocked,', 'normalize,'); assert.notEqual(t, was); fs.writeFileSync(f, t); })(path.join(ARCHIVE, BROKEN, 'soi-progress.js'));
fs.rmSync(path.join(ARCHIVE, HALF, 'soi-core.js'));
/** ชนะ 1-1 บนรุ่นก่อน และเล่นซ้ำบนรุ่นนี้ไม่ผ่าน */
const oldWin = () => { const d = P.normalize(null); for (let i = 0; i < 80; i++) { const seed = 'old' + i, g = OLD.C.createGame(P.buildRun(d, { mode: 'campaign', stageId: '1-1', seed, deck: d.deck, dish: 'chilli', ability: 'airhorn' }).run), b = A.PROFILES.expert(seed); while (!g.over) { b.tick(g); OLD.C.step(g); } const run = JSON.parse(JSON.stringify(OLD.C.exportRun(g, 'x'))), r = C.createReplay(run); while (!r.run(5000)); if (g.over === 'win' && r.error === 'rejected') return { run, ticks: g.tick }; } throw new Error('no old win'); };

async function device(id) {
    const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });
    await ctx.addInitScript(() => { delete Element.prototype.requestFullscreen; try { sessionStorage.setItem('insiderPromoSeen', '1'); } catch (e) { /* ignore */ } });
    await ctx.route('**/js/solo/soi-engines/**', r => { const [ver, f] = new URL(r.request().url()).pathname.split('/').slice(-2); r.fulfill({ contentType: 'text/javascript; charset=utf-8', body: fs.existsSync(path.join(ARCHIVE, ver, f)) ? fs.readFileSync(path.join(ARCHIVE, ver, f)) : '', status: fs.existsSync(path.join(ARCHIVE, ver, f)) ? 200 : 404 }); });
    const page = await ctx.newPage(); page.on('pageerror', e => { page.bad = e.message; });
    await page.goto(`${BASE}/?playerId=${id || randomUUID()}`, { waitUntil: 'domcontentloaded' }); await page.goto(BASE + '/solo/soi', { waitUntil: 'domcontentloaded' }); await ready(page); return page;
}
const ready = page => page.waitForSelector('html.so-ready', { timeout: 20000 });
const loadsOf = page => { const l = []; page.on('request', r => { if (r.isNavigationRequest() && r.frame() === page.mainFrame()) l.push(r.url()); }); return l; };
const reload = async page => { await page.reload({ waitUntil: 'domcontentloaded' }); await ready(page); };
const state = page => page.evaluate(() => fetch('/api/solo/soi/state').then(r => r.json()));
const waitState = (page, s) => page.waitForFunction(x => window.SoiPlay && window.SoiPlay.state === x, s, { timeout: 25000 });
const sheet = async (page, re) => { await page.waitForFunction(s => { const e = document.getElementById('soSheet'); return e.offsetParent && new RegExp(s).test(e.textContent); }, re, { timeout: 12000 }); await delay(150); return page.locator('#soSheet').textContent(); };
const tap = async (page, sel) => { const p = await page.evaluate(q => { const r = document.querySelector(q).getBoundingClientRect(); return [r.left + r.width / 2, r.top + r.height / 2]; }, sel); await page.touchscreen.tap(...p); };
const shot = async (page, name) => { if (SHOTS) { await delay(350); await page.screenshot({ path: path.join(SHOTS, name + '.png') }); } };
const modes = page => page.tap('[data-tab="modes"]');
async function startDaily(page) { await modes(page); await page.waitForSelector('[data-go="daily"]'); await page.tap('[data-go="daily"]'); await waitState(page, 'run'); assert.equal(await page.evaluate(() => window.SoiPlay.meta.ranked), true); }
async function startTower(page) { await page.evaluate(deck => { window.SoiStore.prefs.tower = { deck, branches: {} }; }, A.ranked('tower', 'x', 0).deck); await modes(page); await page.tap('.is-tower [data-go="tower"]'); await page.tap('[data-go="towergo"]'); await waitState(page, 'run'); }
/** เดินเครื่องเกมในหน้าตรงๆ ถึง tick นี้ (ส่งตัวถูกสุดเรื่อยๆ) แล้วเลื่อนเวลา server ให้ทัน */
async function play(page, ticks) { await page.evaluate(n => { const g = window.SoiPlay.game, C = window.SoiCore; while (g.tick < n && !g.over) { if (g.offer) C.act(g, 'relic', 0); if (g.tick % 10 === 0) g.deck.forEach((c, i) => C.act(g, 'deploy', i)); C.step(g); } }, ticks); pass(ticks / 20 * 1000); }
const hide = page => page.evaluate(() => { Object.defineProperty(document, 'hidden', { configurable: true, get: () => true }); document.dispatchEvent(new Event('visibilitychange')); });
const saved = page => page.evaluate(() => JSON.parse(localStorage.getItem('soi:run:v1')));
const until = async (fn, what) => { for (let i = 0; i < 80; i++) { if (await fn()) return; await delay(100); } throw new Error('ไม่เกิดขึ้น: ' + what); };
const putSaved = (page, x) => page.evaluate(v => localStorage.setItem('soi:run:v1', JSON.stringify(v)), x);

const CASES = {
    async 'old-battle'() { // I2: ศึกที่ค้างเล่นต่อด้วยเครื่องรุ่นเดิม ส่งผลได้ แล้วกลับมารุ่นปัจจุบัน
        const page = await device(), w = oldWin(), at = Math.floor(w.ticks * 0.6), run = { ...w.run, runId: 'run-oldbattle', log: w.run.log.filter(e => e[0] < at) };
        await putSaved(page, { v: 1, ver: OLD.ver, run, tick: at, meta: { runId: 'run-oldbattle', mode: 'campaign', stageId: '1-1' } }); await reload(page); await waitState(page, 'pause');
        assert.equal(await page.evaluate(() => window.SoiPlay.game.tick), at); assert.equal(await page.evaluate(() => window.SoiDefs.ENEMIES.shade.hp), 140, 'เครื่องรุ่นก่อน');
        await page.evaluate(log => { const g = window.SoiPlay.game, C = window.SoiCore; let i = 0; for (;;) { while (i < log.length && log[i][0] === g.tick) { C.act(g, log[i][1], log[i][2]); i++; } if (i >= log.length && g.tick > (log[log.length - 1] || [0])[0] + 5 || g.over) break; C.step(g); } }, w.run.log.filter(e => e[0] >= at));
        await tap(page, '[data-go="resume"]'); await waitState(page, 'over'); await page.waitForFunction(() => window.SoiStore.pending() === 0, null, { timeout: 15000 });
        assert.equal((await state(page)).data.stages['1-1'].wins, 1); await reload(page); assert.equal(await page.evaluate(() => window.SOI_BOOT.engine), current.ver); assert.notEqual(await page.evaluate(() => window.SoiDefs.ENEMIES.shade.hp), 140);
    },
    async 'kept-engines'() { // N1: หน้าเว็บของรุ่นนี้ต้องเล่นศึกที่ค้างบนเครื่องรุ่นที่เก็บไว้จริงได้ทุกรุ่น: เปิด เล่นต่อ ออกหน้าหลัก ทุกแท็บ
        for (const ver of KEPT) {
            const page = await device(), E = require('../games/solo/lib/soiEngines').get(ver), P2 = E.P, g = E.C.createGame(P2.buildRun(P2.normalize(null), { mode: 'campaign', stageId: '1-1', seed: 'kept', deck: P2.normalize(null).deck, dish: 'chilli', ability: 'airhorn' }).run);
            while (g.tick < 300) E.C.step(g); assert.ok(!g.over); await putSaved(page, { v: 1, ver, run: E.C.exportRun(g, 'run-kept-1'), tick: 300, meta: { runId: 'run-kept-1', mode: 'campaign', stageId: '1-1' } });
            const loads = loadsOf(page); await reload(page); await waitState(page, 'pause'); assert.equal(await page.evaluate(() => window.SOI_BOOT.engine), ver); assert.equal(loads.length, 1, ver + ' เปิดได้ในครั้งเดียว');
            await tap(page, '[data-go="resume"]'); await page.waitForFunction(() => window.SoiPlay.game.tick > 360, null, { timeout: 15000 }); await tap(page, '#soPause'); await waitState(page, 'pause'); await tap(page, '[data-go="leave"]');
            for (const t of await page.locator('#soNav [data-tab]').evaluateAll(l => l.map(b => b.dataset.tab))) { await page.tap(`[data-tab="${t}"]`); await delay(150); } assert.equal(page.bad, undefined, ver); await page.context().close();
        }
        console.log('     รุ่นที่เก็บไว้จริง: ' + (KEPT.join(', ') || 'ยังไม่มี'));
    },
    async 'broken-battle'() { // N1: เครื่องรุ่นก่อนที่หน้านี้ใช้ไม่ได้ = โหลดใหม่ด้วยรุ่นปัจจุบันครั้งเดียว บอก แล้วเล่นได้ปกติ
        for (const [ver, most] of [[BROKEN, 2], [HALF, 3]]) {
            const page = await device(), w = oldWin(), at = w.ticks - 1; await putSaved(page, { v: 1, ver, run: { ...w.run, runId: 'run-brokenbattle', log: w.run.log.filter(e => e[0] < at) }, tick: at, meta: { runId: 'run-brokenbattle', mode: 'campaign', stageId: '1-1' } });
            const loads = loadsOf(page); await page.reload({ waitUntil: 'domcontentloaded' }); assert.match(await sheet(page, 'อัปเดต'), /ด่าน 1-1 ต้องเริ่มใหม่/); assert.equal(await page.evaluate(() => window.SOI_BOOT.engine), current.ver); await delay(2500); assert.ok(loads.length <= most, `${ver}: โหลด ${loads.length} ครั้ง`); assert.equal(new URL(page.url()).search, '');
            await page.tap('.so-sheet [data-go="play"]'); await waitState(page, 'run'); await page.context().close();
        }
    },
    async 'broken-tower'() { // N1: หอคอยบนเครื่องที่ใช้ไม่ได้ ยังได้คะแนนส่วนที่ตรวจแล้ว
        const page = await device(); await startTower(page); await play(page, 900); await tap(page, '#soPause'); await waitState(page, 'pause'); const id = (await saved(page)).meta.runId; await delay(800);
        await putSaved(page, { ...(await saved(page)), ver: BROKEN }); await page.evaluate(() => { window.SoiStore.saveRun = () => {}; }); const loads = loadsOf(page); await page.reload({ waitUntil: 'domcontentloaded' });
        const text = await sheet(page, 'นับให้แล้ว'); await shot(page, 'broken-tower'); const rec = (await state(page)).data.recent.find(r => r.runId === id); assert.ok(rec && rec.cut && rec.score > 0); assert.ok(text.includes(rec.score.toLocaleString('en-US')), text); assert.equal(loads.length, 2); assert.equal(await saved(page), null);
    },
    async 'broken-offline'() { // N1: นับคะแนนไม่ได้เพราะเน็ตหลุด: บอก ไม่วนโหลด รอบยังอยู่ แล้วนับได้เมื่อเน็ตกลับมา · รายการภาพโหลดไม่ได้ ไม่ใช่ความผิดของเครื่องเกม
        const page = await device(); await startTower(page); await play(page, 900); await tap(page, '#soPause'); await waitState(page, 'pause'); await delay(800); await putSaved(page, { ...(await saved(page)), ver: BROKEN }); await page.evaluate(() => { window.SoiStore.saveRun = () => {}; });
        let off = true; await page.route('**/api/solo/soi/close', r => off ? r.abort() : r.continue()); const loads = loadsOf(page); await page.reload({ waitUntil: 'domcontentloaded' }); await sheet(page, 'ยังนับไม่ได้'); await delay(2500); assert.equal(loads.length, 2); assert.ok(await saved(page));
        off = false; await page.tap('.so-sheet [data-go="continue"]'); await sheet(page, 'นับให้แล้ว');
        const p2 = await device(), w = oldWin(), at = Math.floor(w.ticks * 0.6); await putSaved(p2, { v: 1, ver: OLD.ver, run: { ...w.run, runId: 'run-noart', log: w.run.log.filter(e => e[0] < at) }, tick: at, meta: { runId: 'run-noart', mode: 'campaign', stageId: '1-1' } });
        await p2.route('**/soi/manifest.json*', r => r.abort()); const n = loadsOf(p2); await p2.reload({ waitUntil: 'domcontentloaded' }); await p2.waitForSelector('#soReload', { timeout: 15000 }); await delay(2500); assert.equal(n.length, 1); await p2.unroute('**/soi/manifest.json*'); await p2.tap('#soReload'); await waitState(p2, 'pause'); assert.equal(await p2.evaluate(() => window.SoiPlay.game.tick), at, 'ศึกเดิมยังเล่นต่อได้');
    },
    async 'queued-win'() { // I2: ชัยชนะที่รอส่งจากก่อน deploy
        const page = await device(), w = oldWin(), result = { ...C.result(C.createGame(P.buildRun(P.normalize(null), { mode: 'campaign', stageId: '1-1', seed: 'a', deck: ['dog'], dish: 'chilli', ability: 'airhorn' }).run)), win: true, score: 1 };
        await page.evaluate(q => localStorage.setItem('soi:queue:v1', JSON.stringify(q)), [{ payload: { ...w.run, runId: 'run-queuedwin', ver: OLD.ver }, result, at: new Date().toISOString() }]); await reload(page);
        await page.waitForFunction(() => window.SoiStore.pending() === 0, null, { timeout: 15000 }); assert.equal((await state(page)).data.stages['1-1'].wins, 1);
    },
    async 'gone-battle'() { // I2: ไม่มีรุ่นเดิมแล้ว = บอกผู้เล่น และเริ่มด่านเดิมได้เลย
        const page = await device(), w = oldWin(), at = w.ticks - 1;
        await putSaved(page, { v: 1, ver: 'ffffffffffff', run: { ...w.run, runId: 'run-gonebattle', log: w.run.log.filter(e => e[0] < at) }, tick: at, meta: { runId: 'run-gonebattle', mode: 'campaign', stageId: '1-1' } }); await reload(page);
        assert.match(await sheet(page, 'อัปเดต'), /ด่าน 1-1 ต้องเริ่มใหม่/); await shot(page, 'gone-battle'); await page.tap('.so-sheet [data-go="play"]'); await waitState(page, 'run'); assert.equal(await page.evaluate(() => window.SoiPlay.game.stageId), '1-1');
    },
    async 'gone-tower'() { // I2: หอคอยเล่นต่อไม่ได้ = นับส่วนที่ตรวจแล้ว และบอก
        const page = await device(); await startTower(page); await play(page, 900); await tap(page, '#soPause'); await waitState(page, 'pause'); assert.match(await sheet(page, 'พักเกม'), /เล่นให้จบก่อน \d/); await shot(page, 'tower-pause');
        const id = (await saved(page)).meta.runId; await delay(800); await putSaved(page, { ...(await saved(page)), ver: 'ffffffffffff' }); await page.evaluate(() => { window.SoiStore.saveRun = () => {}; }); await reload(page);
        const text = await sheet(page, 'นับให้แล้ว'); await shot(page, 'gone-tower'); const d = (await state(page)).data, rec = d.recent.find(r => r.runId === id); assert.ok(rec && rec.cut && rec.score > 0); assert.ok(text.includes(rec.score.toLocaleString('en-US')), text); assert.equal(await saved(page), null);
    },
    async 'left-open'() { // I2: หน้าที่เปิดค้างข้าม deploy
        const page = await device(); await page.evaluate(v => { window.SOI_BOOT.engine = v; }, OLD.ver); await modes(page); await page.waitForSelector('[data-go="daily"]'); await page.tap('[data-go="daily"]');
        await sheet(page, 'เกมมีอัปเดตใหม่'); await shot(page, 'left-open'); await Promise.all([page.waitForNavigation({ waitUntil: 'domcontentloaded' }), page.tap('[data-go="reloadgame"]')]); await ready(page); await startDaily(page);
    },
    async refused() { // I2: ผลที่ server ไม่รับต้องบอก แม้อยู่หน้าหลัก
        const page = await device(), w = oldWin(); await page.evaluate(q => localStorage.setItem('soi:queue:v1', JSON.stringify(q)), [{ payload: { ...w.run, runId: 'run-refused1', ver: 'ffffffffffff' }, result: { win: true, stats: {}, ticks: 1, goals: [] }, at: new Date().toISOString() }]); await reload(page);
        assert.match(await sheet(page, 'ผลไม่ถูกนับ'), /อัปเดต/); await shot(page, 'refused'); await page.tap('.so-sheet [data-go="close"]'); assert.equal(await page.locator('#soScrim').isVisible(), false);
    },
    async 'two-devices'() { // I1: โน้ตบุ๊กที่เปิดหน้าค้างไว้กดเริ่ม = ถามก่อน รอบในมือถือยังเข้าอันดับ
        const id = randomUUID(), phone = await device(id), lap = await device(id); await modes(lap); await lap.waitForSelector('[data-go="daily"]'); await startDaily(phone); await play(phone, 700); await hide(phone); await waitState(phone, 'pause');
        await until(async () => (await state(phone)).daily.savedTicks >= 700, 'จุดเก็บถึง server'); await lap.tap('[data-go="daily"]'); assert.match(await sheet(lap, 'ค้างอยู่'), /ถึงนาที 0:3\d/); await shot(lap, 'two-devices-ask');
        await lap.tap('.so-sheet [data-go="close"]'); await lap.waitForSelector('[data-go="dailyclose"]'); await shot(lap, 'two-devices-hub'); await phone.evaluate(() => { delete document.hidden; }); await tap(phone, '[data-go="resume"]'); await waitState(phone, 'run'); await play(phone, 950); /* ด่านประจำวันบางวันยาก ยืนเฉยๆ อยู่ไม่ถึงนาที */ await phone.evaluate(() => window.SoiPlay.endRun());
        await phone.waitForFunction(() => window.SoiStore.pending() === 0, null, { timeout: 15000 }); const last = (await state(phone)).daily.result; assert.ok(last.score > 0 && !last.cut && last.ticks >= 950, JSON.stringify(last));
    },
    async 'lost-phone'() { // I1: เครื่องที่เล่นหายไป กดนับคะแนนจากอีกเครื่อง
        const id = randomUUID(), phone = await device(id); await startDaily(phone); await play(phone, 900); await hide(phone); await until(async () => (await state(phone)).daily.savedTicks >= 900, 'จุดเก็บ'); await phone.context().close();
        const lap = await device(id); await modes(lap); await lap.waitForSelector('[data-go="dailyclose"]'); await lap.tap('[data-go="dailyclose"]'); await lap.tap('[data-go="dailycloseyes"]'); await lap.waitForSelector('[data-go="practice"]'); await shot(lap, 'lost-phone-counted'); assert.match(await lap.locator('.is-daily').textContent(), /นับถึงนาที 0:4\d/);
    },
    async 'closed-elsewhere'() { // I1: หน้าที่เล่นอยู่ต้องรู้ว่ารอบถูกปิดแล้ว
        const id = randomUUID(), phone = await device(id); await startDaily(phone); await play(phone, 300); await until(async () => (await state(phone)).daily.savedTicks > 0, 'จุดเก็บแรก'); await play(phone, 500); await phone.evaluate(() => fetch('/api/solo/soi/state').then(r => r.json()).then(s => fetch('/api/solo/soi/close', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ runId: s.daily.rankedRunId }) })));
        await hide(phone); await phone.waitForFunction(() => /ไม่นับ/.test(document.getElementById('soSnack').textContent), null, { timeout: 10000 });
    },
    async 'killed-loading'() { // แอปถูกปิดระหว่างโหลดภาพ: ยังไม่ได้เล่น จึงไม่มีจุดเก็บ และเริ่มรอบจัดอันดับต่อได้
        const page = await device(), ticks = []; page.on('request', r => { if (r.url().endsWith('/checkpoint')) ticks.push(r.postDataJSON().tick); });
        await startDaily(page); await play(page, 200); await hide(page); await until(async () => (await state(page)).daily.savedTicks >= 200, 'จุดเก็บ'); assert.ok(ticks.length && ticks.every(t => t > 0), 'ส่งจุดเก็บก่อนเริ่มเล่น: ' + ticks);
    },
    async yesterday() { // M4 + M5: กลับมาวันถัดไป บอกครั้งเดียว
        const page = await device(); await startDaily(page); await play(page, 900); await tap(page, '#soPause'); assert.match(await sheet(page, 'พักเกม'), /เล่นให้จบก่อน \d\d:\d\d น\./); await until(async () => (await state(page)).daily.savedTicks >= 900, 'จุดเก็บ');
        await tap(page, '[data-go="leave"]'); await modes(page); assert.match(await page.locator('.is-daily').textContent(), /เล่นให้จบก่อน/); await shot(page, 'deadline-hub'); await page.evaluate(() => localStorage.removeItem('soi:run:v1'));
        pass((new Date().getHours() >= 21 ? 20 : 26) * 3600000); /* ต้องตกวันถัดไปเสมอ: หลัง 22:00 บวก 26 ชม. จะข้ามไปสองวัน */ await reload(page); await sheet(page, 'รอบเมื่อวานหลุดกลางทาง'); await shot(page, 'yesterday'); await page.tap('.so-sheet [data-go="close"]'); await delay(500); await reload(page); await delay(1200); assert.equal(await page.locator('#soScrim').isVisible(), false, 'บอกครั้งเดียว');
    },
    async 'late-resume'() { // M5: กลับมาเล่นต่อหลังเส้นตาย: บอกก่อนเล่น ไม่ใช่หลังเล่นจบ
        const page = await device(); await startDaily(page); await play(page, 900); await hide(page); await until(async () => (await state(page)).daily.savedTicks >= 900, 'จุดเก็บ'); const s = await saved(page); await page.evaluate(() => { window.SoiStore.saveRun = () => {}; }); await putSaved(page, { ...s, meta: { ...s.meta, sendBy: Date.now() - 1000 } });
        await reload(page); const text = await sheet(page, 'นับให้แล้ว'); assert.match(text, /เลยเวลา/); await shot(page, 'late-resume');
    },
    async 'end-burst'() { // M1: แตะรัวแล้วกดจบ · จบไม่ได้ = แผ่นพักยังอยู่
        const page = await device(); await startTower(page); await play(page, 300); await page.evaluate(() => { const g = window.SoiPlay.game; for (let i = 0; i < 12; i++) g.log.push([g.tick, 3, 0]); }); await tap(page, '#soPause'); await waitState(page, 'pause');
        await page.evaluate(() => { const C = window.SoiCore; C._act = C.act; C.act = () => false; }); await tap(page, '[data-go="endrun"]'); await sheet(page, 'พักเกม'); assert.equal(await page.evaluate(() => window.SoiPlay.state), 'pause'); await page.evaluate(() => { const C = window.SoiCore; C.act = C._act; });
        await tap(page, '[data-go="endrun"]'); await waitState(page, 'over');
    },
    async 'tower-finish-saved'() { // I3/I1: เลือกไม่เล่นต่อ = จบและนับ ไม่ใช่ทิ้ง
        const page = await device(); await startTower(page); await play(page, 900); await page.evaluate(() => { window.SoiUI.home(false); window.SoiUI.playStage('1-1'); }); await sheet(page, 'ยังเล่นค้างอยู่'); await shot(page, 'tower-held'); await page.tap('[data-go="dropsaved"]'); await waitState(page, 'run');
        await page.waitForFunction(() => window.SoiStore.pending() === 0, null, { timeout: 15000 }); const t = (await state(page)).data.tower; assert.equal(t.plays, 1); assert.ok(t.best > 0);
    }
};

(async () => {
    if (await fetch(BASE + '/').then(() => true, () => false)) throw new Error(`port ${PORT} มี server อื่นใช้อยู่ ผลเทสจะเป็นของเครื่องนั้น`);
    const server = spawn(process.execPath, ['-r', path.join(__dirname, 'soiTestHooks.js'), 'app.js'], { cwd: path.join(__dirname, '..'), env: { ...process.env, NODE_ENV: 'test', SOLO_PREVIEW: 'soi', PORT: String(PORT), MONGO_URL: '', MONGODB_URI: '', ALLOW_LEGACY_SOCKET_IDENTITY: '1' }, stdio: ['ignore', 'ignore', 'pipe'] });
    let log = '', bad = 0; server.stderr.on('data', d => { log += d; });
    try {
        for (let i = 0; ; i++) { if (server.exitCode !== null) throw new Error('server หยุดเอง ' + log.slice(-400)); try { if ((await fetch(BASE + '/solo/soi')).ok) break; } catch (e) { /* ยังไม่ขึ้น */ } if (i > 100) throw new Error('server ไม่ขึ้น ' + log.slice(-400)); await delay(250); }
        browser = await chromium.launch(); const only = process.argv.slice(2);
        for (const [name, fn] of Object.entries(CASES)) { if (only.length && !only.includes(name)) continue; try { await fn(); console.log('  ok ' + name); } catch (e) { bad++; console.log('  FAIL ' + name + ': ' + String(e.message).slice(0, 400) + (String(e.stack).match(/soi-save\.js:\d+/g) || []).slice(0, 3).join(' ')); if (SHOTS) for (const c of browser.contexts()) for (const p of c.pages()) await p.screenshot({ path: path.join(SHOTS, 'fail-' + name + '.png') }).catch(() => {}); } for (const c of browser.contexts()) await c.close(); }
        console.log(bad ? `browser-soi-save: ไม่ผ่าน ${bad}` : 'browser-soi-save: ผ่าน'); process.exitCode = bad ? 1 : 0;
    } finally { if (browser) await browser.close().catch(() => {}); server.kill('SIGTERM'); }
})().catch(e => { console.error(e.message); process.exitCode = 1; });

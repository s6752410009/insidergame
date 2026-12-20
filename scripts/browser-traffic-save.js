#!/usr/bin/env node
/**
 * สี่แยกวุ่นวาย — เบราว์เซอร์จริง: รอบที่เล่นจบแล้วต้องไม่หาย และข้อความบนหน้าผลต้องตรงกับที่ server นับ
 * แต่ละข้อแยกผู้เล่นกัน รันครบทุกข้อแล้วค่อยสรุป · เลือกข้อ: node scripts/browser-traffic-save.js reload late
 */
const { DATA_DIR } = require('./isolateTestData');
const assert = require('assert/strict');
const fs = require('fs');
const path = require('path');
const { spawn } = require('child_process');
const { randomUUID } = require('crypto');
const { chromium } = require('playwright');

const PORT = Number(process.env.TRAFFIC_SAVE_PORT) || 8496, BASE = `http://127.0.0.1:${PORT}`, SHOTS = process.env.SHOTS_DIR || null;
if (SHOTS) fs.mkdirSync(SHOTS, { recursive: true });
const delay = ms => new Promise(r => setTimeout(r, ms));
const clock = ms => fs.writeFileSync(path.join(DATA_DIR, 'test-clock'), String(ms));
const RESULT = '**/api/solo/traffic/result', START = '**/api/solo/traffic/daily/start';
let browser;

async function newPlayer(init, id) {
    const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });
    await ctx.addInitScript(() => { try { sessionStorage.setItem('insiderPromoSeen', '1'); } catch (e) { /* ignore */ } });
    if (init) await ctx.addInitScript(init);
    const page = await ctx.newPage();
    await page.goto(`${BASE}/?playerId=${id || randomUUID()}`, { waitUntil: 'domcontentloaded' });
    await open(page);
    return page;
}
async function open(page) { await page.goto(BASE + '/solo/traffic', { waitUntil: 'domcontentloaded' }); await page.waitForSelector('html.tf-ready', { timeout: 20000 }); }
const state = page => page.evaluate(() => fetch('/api/solo/traffic/state').then(r => r.json()));
const saveText = page => page.locator('#tfSave').textContent();
const untilSave = (page, re, ms = 30000) => page.waitForFunction(s => new RegExp(s).test((document.getElementById('tfSave') || {}).textContent || ''), re, { timeout: ms });
const busy = route => route.fulfill({ status: 503, contentType: 'application/json', body: JSON.stringify({ success: false, error: 'busy', retry: true }) });
const shot = async (page, name) => { if (SHOTS) { await delay(900); await page.screenshot({ path: path.join(SHOTS, name + '.png') }); } };
/** เล่นไม่รู้จบไป n tick (เดิน engine ตรงๆ) */
const endless = (page, seed, ticks) => page.evaluate(([s, n]) => { const P = window.TrafficUI.play, C = window.TrafficCore; window.TrafficUI.close(true); P.start({ mode: 'endless', seed: s, tools: [], skin: 'city' }); for (let i = 0; i < n; i++) C.step(P.game); }, [seed, ticks]);
const end = page => page.evaluate(() => window.TrafficUI.play.endRun());
async function tapDaily(page) { await page.locator('#tfNav-daily').tap(); await page.locator('[data-act="daily"]').tap(); await page.locator('[data-act="daily-go"]').tap(); }
const ranked = page => page.waitForFunction(() => { const P = window.TrafficUI.play; return P.game && P.game.mode === 'daily'; }, null, { timeout: 40000 }).then(() => page.evaluate(() => window.TrafficUI.play.meta.ranked));
/** รอบจัดอันดับที่มีคะแนน: เดินเวลา server ให้ทันเวลาที่เล่น */
async function playRanked(page) {
    await tapDaily(page); assert.equal(await ranked(page), true);
    const ticks = await page.evaluate(() => { const P = window.TrafficUI.play, C = window.TrafficCore; while (P.game.tick < 900 && !P.game.over) C.step(P.game); return P.game.tick; });
    clock(ticks / 30 * 1000 + 2000);
}

const hide = page => page.evaluate(() => { Object.defineProperty(document, 'hidden', { configurable: true, get: () => true }); document.dispatchEvent(new Event('visibilitychange')); });

const CASES = {
    async 'storage-full'() { // I1: เขียน localStorage ไม่ได้
        const page = await newPlayer(() => { Storage.prototype.setItem = function () { throw new DOMException('full', 'QuotaExceededError'); }; });
        let n = 0; await page.route(RESULT, route => (n++ ? route.continue() : busy(route)));
        await endless(page, 'full-1', 300); await end(page);
        await untilSave(page, 'อย่าเพิ่งปิด', 8000); await shot(page, 'save-no-storage');
        await untilSave(page, '^บันทึกแล้ว$'); assert.equal((await state(page)).data.plays, 1);
    },
    async 'storage-blocked'() { // I1: แตะ localStorage แล้ว throw
        const page = await newPlayer(() => { Object.defineProperty(window, 'localStorage', { get() { throw new DOMException('blocked', 'SecurityError'); } }); });
        await endless(page, 'block-1', 300); await end(page);
        await untilSave(page, '^บันทึกแล้ว$', 10000); assert.equal((await state(page)).data.plays, 1);
    },
    async reload() { // I2: รีเฟรชทันทีที่จบ
        const page = await newPlayer();
        await page.evaluate(() => { // เดินจนเกือบแพ้ แล้วให้หน้าเกมเล่นต่อจนจบเอง
            const P = window.TrafficUI.play, C = window.TrafficCore, cfg = { mode: 'endless', seed: 'reload-1', tools: [], skin: 'city' }, probe = C.createGame(cfg); while (!probe.over) { if (probe.offer) C.act(probe, 'perk', 0); C.step(probe); }
            P.start(cfg); const g = P.game; while (g.tick < probe.tick - 20) { if (g.offer) C.act(g, 'perk', 0); C.step(g); }
        });
        await page.waitForFunction(() => { const P = window.TrafficUI.play; if (P.state === 'card') document.getElementById('tfCard').dispatchEvent(new PointerEvent('pointerdown', { bubbles: true })); return P.game.over; }, null, { timeout: 20000 });
        await page.reload({ waitUntil: 'domcontentloaded' }); await page.waitForSelector('html.tf-ready'); await delay(2500);
        assert.equal((await state(page)).data.plays, 1, 'the finished run reaches the server');
    },
    async 'slow-start'() { // I3: คำตอบแรกหายหลังค้าง 11 วิ
        const page = await newPlayer(); let n = 0; const ids = [];
        await page.route(START, async route => { ids.push(route.request().postDataJSON().runId); if (n++) return route.continue(); await route.fetch(); clock(0); await delay(11000); return route.abort().catch(() => {}); });
        await tapDaily(page); assert.equal(await ranked(page), true, 'still the ranked run'); assert.equal(new Set(ids).size, 1);
    },
    async 'lost-start'() { // I3: คำตอบหายทุกครั้ง แล้วผู้เล่นกดใหม่ / รีเฟรชแล้วกดใหม่
        const page = await newPlayer(); let lose = true; const ids = [];
        await page.route(START, async route => { ids.push(route.request().postDataJSON().runId); if (!lose) return route.continue(); await route.fetch(); return route.abort(); });
        await tapDaily(page); await page.waitForFunction(() => document.getElementById('tfSnack').classList.contains('is-on'), null, { timeout: 20000 }); await delay(500);
        assert.ok(await page.locator('[data-act="daily"]').count(), 'the ranked button is still there'); lose = false;
        await open(page); await tapDaily(page);
        assert.equal(await ranked(page), true, 'same run after a reload'); assert.equal(new Set(ids).size, 1);
    },
    async 'stale-start'() { // N1: คำตอบหายหมด กลับมาอีกทีหลายนาทีต่อมา = ยังไม่ได้เล่น ต้องเริ่มรอบจัดอันดับได้
        const page = await newPlayer(); let lose = true;
        await page.route(START, async route => { if (!lose) return route.continue(); await route.fetch(); return route.abort(); });
        await tapDaily(page); await page.waitForFunction(() => document.getElementById('tfSnack').classList.contains('is-on'), null, { timeout: 20000 }); lose = false; clock(5 * 60000);
        await open(page); await page.locator('#tfNav-daily').tap(); await page.waitForSelector('[data-act="daily"]', { timeout: 8000 });
        assert.ok(!/แท็บเดิม/.test(await page.locator('#tfTab-daily').innerText())); await shot(page, 'daily-restart');
        await tapDaily(page); assert.equal(await ranked(page), true);
    },
    async 'other-device-restart'() { // N1: เครื่องที่ไม่มี runId ค้าง (ล้างข้อมูล/เปลี่ยนเครื่อง) ก็เริ่มใหม่ได้หลังเตือน
        const id = randomUUID(), page = await newPlayer(null, id);
        await page.route(START, async route => { await route.fetch(); return route.abort(); });
        await tapDaily(page); await page.waitForFunction(() => document.getElementById('tfSnack').classList.contains('is-on'), null, { timeout: 20000 });
        const other = await newPlayer(null, id); await other.locator('#tfNav-daily').tap(); await other.locator('[data-act="daily"]').tap();
        assert.match(await other.locator('#tfSheet').innerText(), /เครื่องอื่น/); await shot(other, 'daily-restart-other'); await other.locator('[data-act="daily-restart"]').tap();
        assert.equal(await ranked(other), true);
    },
    async 'checkpoint-interval'() { // ส่งทันทีที่เริ่ม แล้วทุก ~15 วิ เฉพาะการแตะใหม่
        const page = await newPlayer(), sent = []; page.on('request', r => { if (/daily\/checkpoint/.test(r.url())) sent.push({ at: Date.now(), body: r.postDataJSON() }); });
        await tapDaily(page); await ranked(page); await page.waitForFunction(() => window.TrafficUI.play.state !== 'card', null, { timeout: 10000 });
        for (let i = 0; i < 30; i++) { await page.evaluate(() => { const g = window.TrafficUI.play.game, n = g.nodes.find(x => x.open && !x.passive); if (n && !g.over) window.TrafficCore.act(g, 'tap', n.i); }); await delay(1200); }
        assert.ok(sent.length >= 3 && sent.length <= 4, sent.length + ' checkpoints in 36 s'); assert.equal(sent[0].body.tick, 0);
        assert.ok(sent[1].at - sent[0].at > 12000 && sent[1].at - sent[0].at < 21000, String(sent[1].at - sent[0].at)); assert.equal(sent[2].body.from, sent[1].body.from + sent[1].body.log.length); assert.ok(sent[2].body.log.length > 0);
    },
    async 'dead-phone'() { // เครื่องดับกลางรอบ กลับมาด้วยเครื่องที่ไม่มีข้อมูลค้าง
        const id = randomUUID(), page = await newPlayer(null, id); await playRanked(page); const score = await page.evaluate(() => window.TrafficUI.play.game.score); assert.ok(score > 0);
        await hide(page); const ticks = await page.evaluate(() => window.TrafficUI.play.game.tick); await delay(800); assert.equal((await state(page)).daily.savedTicks, ticks);
        await page.context().setOffline(true);
        const other = await newPlayer(null, id); await other.locator('#tfNav-daily').tap(); await other.waitForSelector('[data-act="daily-close"]', { timeout: 8000 });
        assert.match(await other.locator('#tfTab-daily').innerText(), /0:\d\d[^]*หลัง \d{1,2}:\d\d น\./); assert.equal(await other.locator('[data-act="daily"]').count(), 0); await shot(other, 'daily-saved');
        await other.locator('[data-act="daily-close"]').tap(); await other.locator('[data-act="daily-close-yes"]').tap();
        await other.waitForFunction(() => document.querySelector('.tf-dailydone'), null, { timeout: 10000 }); assert.equal((await state(other)).daily.result.score, score); await shot(other, 'daily-cut');
        // เครื่องแรกกลับมาออนไลน์แล้วเล่นต่อจนจบ: ต้องรู้ว่านับเท่าที่เก็บไว้
        await page.context().setOffline(false);
        await page.evaluate(() => { const P = window.TrafficUI.play; window.TrafficUI.close(true); for (let i = 0; i < 300 && !P.game.over; i++) window.TrafficCore.step(P.game); }); clock(60 * 1000); await end(page);
        await untilSave(page, 'เซิร์ฟเวอร์เก็บไว้', 20000); assert.equal((await state(page)).daily.result.score, score); await shot(page, 'save-cut');
    },
    async 'next-day'() { // I3: รอบเมื่อคืนหลุด กลับมาอีกวัน (เครื่องไหนก็ได้) ต้องเห็นคะแนน ครั้งเดียว
        const id = randomUUID(), now = Date.now(), DAY = 86400000, base = ((16.5 * 3600000 - now % DAY) + DAY) % DAY; clock(base); // 23:30 น.
        const page = await newPlayer(null, id); await tapDaily(page); assert.equal(await ranked(page), true);
        const score = await page.evaluate(() => { const g = window.TrafficUI.play.game; while (g.tick < 1200) window.TrafficCore.step(g); return g.score; }); clock(base + 42000); await hide(page); await delay(600); await page.context().setOffline(true);
        const soon = async p => { await p.waitForFunction(() => window.TrafficStore.daily, null, { timeout: 8000 }); await delay(900); return (await p.locator('#tfSheet').innerText()).replace(/\s+/g, ' '); };
        clock(base + 40 * 60000); const mid = await newPlayer(null, id); assert.equal(await soon(mid), '', 'still open, nothing to report'); await mid.locator('#tfNav-daily').tap(); assert.match(await mid.locator('#tfTab-daily').innerText(), /รอบเมื่อวานยังค้างอยู่/); await shot(mid, 'daily-previous-open');
        await mid.locator('[data-act="daily"]').tap(); assert.match(await mid.locator('#tfSheet').innerText(), /เมื่อวานยังค้าง/); await mid.context().close();
        clock(base + 9 * 3600000); const back = await newPlayer(null, id), text = await soon(back); await shot(back, 'daily-yesterday');
        assert.match(text, /เมื่อวานหลุดกลางทาง/); assert.ok(text.includes(score.toLocaleString('en-US')), text); assert.match(text, /0:40/);
        await back.locator('#tfSheet [data-act="close"]').tap(); await delay(500); await open(back); assert.equal(await soon(back), '', 'only once');
        const third = await newPlayer(null, id); assert.equal(await soon(third), '', 'only once, on any device');
    },
    async midnight() { // หน้ารายวันที่เปิดค้างข้ามเที่ยงคืน: ปุ่มซ้อมต้องไม่เริ่มรอบจัดอันดับ และหน้าเปลี่ยนเป็นวันใหม่เอง
        const now = Date.now(), DAY = 86400000, base = ((16.5 * 3600000 - now % DAY) + DAY) % DAY; clock(base); // 23:30 น.
        const page = await newPlayer(), started = []; page.on('response', async r => { if (/daily\/start/.test(r.url())) started.push(await r.json().catch(() => ({}))); });
        await tapDaily(page); assert.equal(await ranked(page), true); await page.evaluate(() => { const g = window.TrafficUI.play.game; while (g.tick < 900) window.TrafficCore.step(g); }); clock(base + 32000); await end(page); await untilSave(page, '^บันทึกแล้ว$');
        clock(base + 31 * 60000); await page.locator('[data-act="again"]').tap(); // หน้าผลที่เปิดค้างไว้
        await page.waitForFunction(() => /วันใหม่/.test(document.getElementById('tfSnack').textContent), null, { timeout: 8000 }); await shot(page, 'daily-new-day'); assert.equal(await page.evaluate(() => window.TrafficUI.play.game), null);
        assert.equal(await page.locator('#tfTab-daily [data-act="daily"]').count(), 1, 'the new day offers the ranked run'); assert.deepEqual(started.map(x => Boolean(x.ranked)), [true, false]); assert.equal((await state(page)).daily.started, false);
        // เปิดหน้ารายวันทิ้งไว้เฉยๆ: เปลี่ยนวันเองโดยไม่ต้องกด
        const other = await newPlayer(null); clock(base + DAY); await open(other); await other.locator('#tfNav-daily').tap(); await other.waitForFunction(() => window.TrafficStore.daily); const was = await other.evaluate(() => window.TrafficStore.daily.date);
        await other.evaluate(() => { const real = Date.now; Date.now = () => real() + 31 * 60000; }); clock(base + DAY + 31 * 60000);
        await other.waitForFunction(d => window.TrafficStore.daily.date !== d, was, { timeout: 30000 }); await delay(300);
        const day = await other.evaluate(() => Number(window.TrafficStore.daily.date.slice(8))); assert.ok((await other.locator('#tfTab-daily h2').innerText()).includes(`รายวัน ${day} `));
    },
    async 'used-id'() { // runId ที่เล่นไปแล้วค้างอยู่ในเครื่อง: server ไม่รับ หน้าเว็บขอใหม่เอง ผู้เล่นไม่ติด
        const page = await newPlayer(); await playRanked(page); const runId = await page.evaluate(() => window.TrafficUI.play.meta.runId); await end(page); await untilSave(page, '^บันทึกแล้ว$');
        clock(86400000); await page.evaluate(id => localStorage.setItem('traffic:start:v1', JSON.stringify(id)), runId); await open(page); await tapDaily(page);
        assert.equal(await ranked(page), true); assert.notEqual(await page.evaluate(() => window.TrafficUI.play.meta.runId), runId);
    },
    async 'old-hub'() { // M2: หน้ารายวันที่เปิดทิ้งไว้ก่อนเริ่มบนมือถือ
        const id = randomUUID(), laptop = await newPlayer(null, id); await laptop.locator('#tfNav-daily').tap(); await laptop.waitForSelector('[data-act="daily"]');
        const phone = await newPlayer(null, id); await playRanked(phone); await hide(phone); await delay(600);
        await laptop.locator('[data-act="daily"]').tap(); await laptop.locator('[data-act="daily-go"]').tap(); await laptop.waitForSelector('[data-act="daily-drop"]', { timeout: 8000 });
        assert.match(await laptop.locator('#tfSheet').innerText(), /ค้างอยู่[^]*0:30/); await shot(laptop, 'daily-old-hub'); assert.equal((await state(phone)).daily.closed, false, 'the phone run is still open');
        await end(phone); await untilSave(phone, '^บันทึกแล้ว$');
    },
    async 'nothing-saved'() { // M3: ไปถึง server แค่จุดแรกตอนเริ่ม แล้วข้อมูลในเครื่องหาย
        const id = randomUUID(), page = await newPlayer(null, id); await tapDaily(page); await ranked(page); await delay(600); await page.context().setOffline(true);
        const other = await newPlayer(null, id); await other.locator('#tfNav-daily').tap(); await other.waitForFunction(() => /ยังไม่มีคะแนนเก็บไว้เลย/.test(document.getElementById('tfTab-daily').innerText), null, { timeout: 8000 }); await shot(other, 'daily-nothing-saved');
        await other.locator('[data-act="daily-practice"]').tap(); await other.locator('[data-act="daily-drop"]').tap(); assert.equal(await ranked(other), false);
        const later = await newPlayer(null, id); await later.locator('#tfNav-daily').tap(); await later.waitForFunction(() => /ก่อนเก็บคะแนนครั้งแรก/.test(document.getElementById('tfTab-daily').innerText), null, { timeout: 8000 }); await shot(later, 'daily-zero');
    },
    async 'burst-close'() { // M1: แตะรัวๆ แล้วปิดหน้าทันที เครื่องเดิมต้องส่งคะแนนได้
        const page = await newPlayer(), ctx = page.context(); await playRanked(page);
        const r = await page.evaluate(() => { const P = window.TrafficUI.play, C = window.TrafficCore, g = P.game, k = g.nodes.findIndex(x => x.open && !x.passive); let n = 0; while (C.act(g, 'tap', k) && n < 50) n++; return { n, score: g.score }; }); assert.equal(r.n, 12); assert.ok(r.score > 0);
        await page.route('**/daily/checkpoint', x => x.abort()); await hide(page); await delay(300); await page.close();
        const again = await ctx.newPage(); await open(again); await again.waitForFunction(() => window.TrafficStore.daily && window.TrafficStore.daily.result, null, { timeout: 10000 }).catch(() => {}); await again.evaluate(() => window.TrafficStore.refresh());
        const last = (await state(again)).daily.result; assert.ok(last, 'the run reached the server'); assert.equal(last.score, r.score); assert.ok(!last.cut);
    },
    async late() { // I5: คะแนนจัดอันดับถึง server ช้าเกินเส้นตาย
        const page = await newPlayer(); await playRanked(page);
        let block = true; await page.route(RESULT, route => (block ? busy(route) : route.continue()));
        await end(page); await untilSave(page, 'ก่อน \\d{1,2}:\\d\\d', 8000); await shot(page, 'save-deadline');
        const ahead = (await state(page)).daily.closesInMs + 32000 - await page.evaluate(() => window.TrafficStore.sendBy() - Date.now()); // นาฬิกา server เดินนำหน้าอยู่ 32 วิ
        assert.ok(ahead > -100 && ahead < 3000, 'the shown deadline is never later than the real one: ' + ahead);
        assert.ok(!/ส่งคะแนนวันนี้แล้ว/.test(await page.locator('#tfSheet h2').innerText()), 'no "sent" title before it is sent');
        clock(82 * 60000); block = false;
        await page.waitForFunction(() => !window.TrafficStore.pending(), null, { timeout: 40000 });
        assert.match(await saveText(page), /ช้าเกิน/); assert.ok(!/ส่งคะแนนวันนี้แล้ว/.test(await page.locator('#tfSheet h2').innerText())); await shot(page, 'save-late');
        await page.locator('[data-act="hub"]').tap(); await page.waitForFunction(() => /ช้าเกิน/.test(document.getElementById('tfTab-daily').textContent), null, { timeout: 8000 });
        assert.ok(!/ออกกลางคัน/.test(await page.locator('#tfTab-daily').innerText())); await shot(page, 'daily-late');
    },
    async 'in-time'() { // I5: ช้า 78 นาทียังนับ และบอกว่าส่งแล้ว
        const page = await newPlayer(); await playRanked(page);
        let block = true; await page.route(RESULT, route => (block ? busy(route) : route.continue()));
        await end(page); await page.waitForSelector('#tfSave.is-wait'); clock(78 * 60000); block = false;
        await untilSave(page, '^บันทึกแล้ว$'); assert.match(await page.locator('#tfSheet h2').innerText(), /ส่งคะแนนวันนี้แล้ว/); assert.ok(!(await state(page)).daily.result.abandoned);
    },
    async 'two-tabs'() { // M4: รอบเดียวกันเปิดสองแท็บ เล่นจบคนละแบบ
        const page = await newPlayer(); await endless(page, 'tabs-1', 300); await page.evaluate(() => window.TrafficUI.play.pause());
        const other = await page.context().newPage(); await open(other);
        assert.equal(await other.evaluate(() => window.TrafficUI.play.meta.runId), await page.evaluate(() => window.TrafficUI.play.meta.runId));
        await end(page); await untilSave(page, '^บันทึกแล้ว$');
        await other.evaluate(() => { const P = window.TrafficUI.play; window.TrafficUI.close(true); for (let i = 0; i < 200; i++) window.TrafficCore.step(P.game); P.endRun(); });
        await untilSave(other, 'อีกแท็บ', 10000); assert.ok(!/สถิติ/.test(await other.locator('#tfSheet h2').innerText())); await shot(other, 'save-twice'); assert.equal((await state(page)).data.plays, 1);
    },
    async 'same-resend'() { // M4: ส่งซ้ำเพราะคำตอบหาย = ผลเดิม ต้องบอกว่าบันทึกแล้ว
        const page = await newPlayer(); let n = 0; await page.route(RESULT, async route => { if (n++) return route.continue(); await route.fetch(); return route.abort(); });
        await endless(page, 'again-1', 300); await end(page); await untilSave(page, '^บันทึกแล้ว$'); assert.equal((await state(page)).data.plays, 1);
    },
    async 'keeps-ranked'() { // M5: คิวเต็มต้องไม่ทิ้งรอบจัดอันดับ
        const page = await newPlayer(); await page.route(RESULT, busy);
        const r = await page.evaluate(() => {
            const C = window.TrafficCore, S = window.TrafficStore, g = C.createGame({ mode: 'endless', seed: 'q', tools: [] }); for (let i = 0; i < 60; i++) C.step(g); C.act(g, 'end');
            for (let i = 0; i < 30; i++) S.submit(Object.assign(C.exportRun(g, 'queue-' + (100 + i)), { seed: 'q' + i }), C.result(g), { ranked: i === 0, date: null });
            return { ranked: S.rankedPending(), n: S.pending() };
        });
        assert.equal(r.ranked, true); assert.ok(r.n >= 20 && r.n <= 30);
    },
    async 'keeps-first-wins'() { // N2: ออฟไลน์นาน ชนะแต่ละด่านครั้งแรกต้องอยู่ครบ
        const page = await newPlayer(); await page.route(RESULT, busy);
        const r = await page.evaluate(() => {
            const C = window.TrafficCore, L = window.TrafficLevels, S = window.TrafficStore; let n = 0;
            const add = (levelId, win) => { const g = C.createGame({ mode: 'campaign', levelId, seed: 'w' + n, tools: [] }), x = C.result(g); x.win = win; S.submit(C.exportRun(g, 'wins-' + (1000 + n++)), x, {}); };
            L.LEVELS.forEach(l => { add(l.id, false); add(l.id, true); add(l.id, true); });
            const q = JSON.parse(localStorage.getItem('traffic:queue:v1')); return { won: new Set(q.filter(x => x.result.win).map(x => x.payload.levelId)).size, first: q.find(x => x.payload.levelId === '1-1' && x.result.win).payload.runId, n: q.length };
        });
        assert.equal(r.won, 40); assert.equal(r.first, 'wins-1001'); assert.ok(r.n <= 60, r.n + ' kept');
    },
    async colours() { // M1: ไม่มีพื้นเหลืองซีด
        const page = await newPlayer(); await endless(page, 'ink', 10);
        const bad = await page.evaluate(() => ['tf-newach', 'tf-goal is-done'].map(c => { const a = document.createElement('div'); a.className = c; const b = c === 'tf-newach' ? a.appendChild(document.createElement('div')) : a; document.getElementById('tf').appendChild(a); const v = getComputedStyle(b).backgroundColor; a.remove(); return [c, v, v.match(/\d+/g).map(Number)]; }).filter(x => x[2][2] < x[2][0]).map(x => x[0] + ' ' + x[1]));
        assert.deepEqual(bad, []);
    },
    async floats() { // 5-1: ตัวเลขลอยไม่กองทับโคมไฟ
        const page = await newPlayer();
        const r = await page.evaluate(async () => {
            const P = window.TrafficUI.play, C = window.TrafficCore; P.start({ mode: 'campaign', levelId: '5-1', seed: 'fl', tools: ['officer'], skin: 'city' });
            const g = P.game, S = P.scene, hits = {}; let most = 0, seen = 0;
            for (const f of [0, 1, 2, 3, 4, 5, 6, 7, 8, 9]) {
                for (const [x, y] of [[190, 60], [170, 455], [60, 110]]) { S.onEvent({ t: 'clear', x, y, points: 90, smooth: true, node: -1 }); if (f % 2) S.onEvent({ t: 'wave', x, y, junctions: 3, points: 76, node: -1 }); }
                for (let k = 0; k < 6; k++) { S.frame(1, 0.05); const list = S.floatBoxes(); most = Math.max(most, list.length); seen += list.length; S.lampSpots().forEach(l => list.forEach(b => { const dx = Math.max(b.x0 - l.x, l.x - b.x1, 0), dy = Math.max(b.y0 - l.y, l.y - b.y1, 0); if (Math.hypot(dx, dy) < l.r) hits[b.text] = 1; })); for (let i = 0; i < list.length; i++) for (let j = 0; j < i; j++) { const a = list[i], b = list[j]; if (Math.min(a.x1, b.x1) - Math.max(a.x0, b.x0) > 4 && Math.min(a.y1, b.y1) - Math.max(a.y0, b.y0) > 4) hits['overlap ' + a.text + ' / ' + b.text] = 1; } }
            }
            return { hits: Object.keys(hits), most, seen, lamps: S.lampSpots().length, over: Boolean(g.over), tick: C.HZ };
        });
        assert.ok(r.lamps >= 12 && r.seen > 20, JSON.stringify(r)); assert.deepEqual(r.hits, []); assert.ok(r.most <= 6, r.most + ' texts at once'); await shot(page, 'floats-5-1');
    }
};

(async () => {
    const child = spawn(process.execPath, ['-r', path.join(__dirname, 'trafficTestHooks.js'), path.join(__dirname, '..', 'app.js')], { cwd: path.join(__dirname, '..'), env: { ...process.env, PORT: String(PORT), MONGO_URL: '', MONGODB_URI: '', NODE_ENV: 'test', ALLOW_LEGACY_SOCKET_IDENTITY: '1' }, stdio: ['ignore', 'pipe', 'pipe'] });
    let out = '', failed = 0; child.stdout.on('data', c => { out += c; }); child.stderr.on('data', c => { out += c; });
    try {
        const limit = Date.now() + 40000;
        while (!/HTTP ready on port|Server started on port/.test(out)) { if (Date.now() > limit || child.exitCode !== null) throw new Error('boot failed\n' + out.slice(-1500)); await delay(100); }
        browser = await chromium.launch(require('./browserOptions')());
        const only = process.argv.slice(2);
        for (const name of Object.keys(CASES).filter(n => !only.length || only.includes(n))) {
            clock(0);
            try { await CASES[name](); console.log('ok', name); } catch (e) { failed++; console.error('FAIL', name, '-', String(e.message).split('\n').slice(0, 4).join(' | ').slice(0, 300)); }
            for (const c of browser.contexts()) await c.close();
        }
        if (failed) throw new Error(failed + ' failed');
        console.log('browser-traffic-save OK');
    } finally {
        if (browser) await browser.close();
        child.kill('SIGTERM'); await delay(300); if (child.exitCode === null && child.signalCode === null) child.kill('SIGKILL');
    }
})().catch(e => { console.error(e.message); process.exitCode = 1; });

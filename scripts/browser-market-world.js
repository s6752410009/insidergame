#!/usr/bin/env node
/**
 * ตลาดนัดไม่มีวันหลับ — เทสเวลาของโลกในเบราว์เซอร์จริง (เลื่อนนาฬิกาเซิร์ฟเวอร์ชั่วคราว)
 * ข้ามวันและข้ามสัปดาห์ตอนเปิดหน้าค้างไว้ ตลาดจิ๋วครบ 14 คืนและอันดับ ย้ายทำเล เทศกาล รถไฟ น้ำขึ้นน้ำลง ฝน ลม กลางวันกลางคืน เครื่องลง
 *
 * รัน: npm run smoke:solo:market:world   (SHOTS_DIR=<โฟลเดอร์> เพื่อเก็บภาพ)
 */
const { DATA_DIR } = require('./isolateTestData');
const assert = require('assert/strict');
const fs = require('fs');
const path = require('path');
const { spawn } = require('child_process');
const { randomUUID } = require('crypto');
const { chromium } = require('playwright');
const C = require('../public/js/solo/market-core.js'), D = require('../public/js/solo/market-defs.js'), N = require('../public/js/solo/market-num.js');

const PORT = Number(process.env.MARKET_WORLD_PORT) || 8544, BASE = `http://127.0.0.1:${PORT}`, SHOTS = process.env.SHOTS_DIR || null;
if (SHOTS) fs.mkdirSync(SHOTS, { recursive: true });
const delay = ms => new Promise(r => setTimeout(r, ms)), MIN = 60000, HOUR = 60 * MIN, DAY = 24 * HOUR, TZ = 7 * HOUR;
const T0 = Date.now(), iso = new Date(T0).toISOString(), ids = {}, errors = []; let browser;
/** ตั้งนาฬิกาเซิร์ฟเวอร์ให้เป็นเวลานี้ (เดินต่อเอง) */
const goTo = t => fs.writeFileSync(path.join(DATA_DIR, 'test-clock'), String(Math.round(t - Date.now())));

// เซฟของผู้เล่นจริง (ไม่ใช่ /m) หนึ่งคนต่อทำเล: ตลาดเต็มตาราง ลูกทีมครบ ระบบเปิดครบ
function seed(loc, i) {
    const S = C.create(T0, { seed: 'world' + i, look: 7 + i }); S.loc = loc; S.locs = Array.from(new Set(['fair', loc]));
    while (S.fame.lv < 12) C.addFame(S, D.fameNeed(S.fame.lv) - S.fame.xp);
    S.grid = 2; D.STALL_IDS.forEach((id, k) => { const cell = C.freeCell(S); if (cell >= 0) S.stalls[id] = { lv: 12 + k * 7 % 60, cell, spec: 0 }; });
    Object.keys(D.STAFF).forEach(id => C.hire(S, id)); const placed = C.placedIds(S); Object.keys(S.staff).forEach((id, k) => { if (placed[k]) S.staff[id].at = placed[k]; });
    S.cash = N.pow10(9); if (loc === 'fair') S.life = N.pow10(C.moveNeed(S) + .1); S.news = []; S.evNext = T0 + 400 * DAY; return S;
}
const players = {}, saves = {};
D.LOC_IDS.forEach((loc, i) => { const id = ids[loc] = randomUUID(); players[id] = { playerId: id, playerName: 'คน' + loc, color: '#3498db', avatar: '👤', avatarFrame: 'none', approved: true, createdAt: iso, lastSeen: iso }; saves['market:' + id] = { playerId: id, gameId: 'market', data: seed(loc, i), updatedAt: iso }; });
fs.writeFileSync(path.join(DATA_DIR, 'players.json'), JSON.stringify(players)); fs.writeFileSync(path.join(DATA_DIR, 'soloStats.json'), JSON.stringify(saves));

async function openPage(id) {
    const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, deviceScaleFactor: 1 });
    await ctx.addInitScript(() => { try { sessionStorage.setItem('insiderPromoSeen', '1'); localStorage.setItem('market:unit:v1', '9'); } catch (e) { /* ignore */ } });
    const page = await ctx.newPage(); page.on('pageerror', e => errors.push('pageerror ' + e.message));
    page.on('console', m => { const at = (m.location() || {}).url || ''; if (m.type() === 'error' && (!at || at.startsWith(BASE))) errors.push('console ' + m.text() + ' ' + at); });
    await page.goto(`${BASE}/?playerId=${id}`, { waitUntil: 'domcontentloaded' }); await page.goto(BASE + '/solo/market', { waitUntil: 'domcontentloaded' }); await page.waitForSelector('html.mk-ready', { timeout: 25000 });
    await delay(600); if (await page.evaluate(() => window.MarketUI.now && window.MarketUI.now.name === 'return')) { await page.locator('[data-go="collect"]').last().tap(); await page.waitForFunction(() => !window.MarketUI.now || window.MarketUI.now.name !== 'return'); } await page.evaluate(() => window.MarketUI.close());
    return page;
}
const shot = async (page, name) => { if (SHOTS) await page.screenshot({ path: path.join(SHOTS, name + '.png') }); };
const save = page => page.evaluate(() => window.MarketStore.S);
const settled = page => page.waitForFunction(() => window.MarketStore.pending === 0 && window.MarketStore.phase === 'live', null, { timeout: 25000 });

(async () => {
    if (await fetch(BASE + '/').then(() => true, () => false)) throw new Error(`port ${PORT} มี server อื่นใช้อยู่ ผลเทสจะเป็นของเครื่องนั้น`);
    const server = spawn(process.execPath, ['-r', path.join(__dirname, 'marketTestHooks.js'), 'app.js'], { cwd: path.join(__dirname, '..'), env: { ...process.env, GAME_DATA_DIR: DATA_DIR, NODE_ENV: 'test', SOLO_PREVIEW: 'market', PORT: String(PORT), MONGO_URL: '', MONGODB_URI: '', ALLOW_LEGACY_SOCKET_IDENTITY: '1' }, stdio: ['ignore', 'ignore', 'pipe'] });
    let log = ''; server.stderr.on('data', d => { log += d; });
    try {
        for (let i = 0; ; i++) { if (server.exitCode !== null) throw new Error('server หยุดเอง (port ชน?) ' + log.slice(-400)); try { if ((await fetch(BASE + '/solo/market')).ok) break; } catch (e) { /* ยังไม่ขึ้น */ } if (i > 60) throw new Error('server ไม่ขึ้น ' + log.slice(-400)); await delay(250); }
        browser = await chromium.launch();

        // 1) คืนวันอาทิตย์ก่อนเที่ยงคืน: เปิดตลาดจิ๋วครบ 14 คืน ขึ้นอันดับ
        let monday = Math.floor((T0 + TZ) / DAY) * DAY - TZ; do monday += DAY; while (C.dayIndex(monday) !== 0 || monday - T0 < HOUR);
        goTo(monday - 5 * MIN); let page = await openPage(ids.fair); const was = await save(page); assert.equal(await page.evaluate(() => window.MarketCore.dayIndex(window.MarketStore.gameNow())), 6);
        await page.evaluate(() => window.MarketUI.open('race')); await delay(250);
        for (let i = 0; i < 3; i++) { const b = page.locator('.mk-minilist button.ok', { hasText: 'ใหม่' }); if (await b.count()) await b.first().tap(); await delay(60); }
        await shot(page, 'race-first');
        assert.ok(await page.locator('.mk-raceline .mk-hits').isVisible(), 'วางแล้วต้องเห็นผลเพื่อนบ้านทันที');
        const box = await page.evaluate(() => { const q = document.querySelector('.mk-raceline').getBoundingClientRect(); return [q.top, q.bottom, innerHeight]; }); assert.ok(box[0] >= 0 && box[1] <= box[2], 'ต้องเห็นโดยไม่เลื่อน ' + box);
        for (let i = 0; i < 14; i++) { for (let k = 0; k < 2; k++) { const b = page.locator('.mk-minilist button.ok'); if (await b.count()) await b.first().tap(); } await page.tap('[data-go="miniOpen"]'); await settled(page); if (i === 6) await shot(page, 'race-mid'); }
        let s = await save(page); assert.equal(s.race.night, 14); assert.ok(s.race.value > 0); assert.match(await page.locator('.mk-sheet').innerText(), /ครบ 14 คืนแล้ว/); await shot(page, 'race-done');
        await page.tap('[data-go="miniView"]'); await page.waitForSelector('.mk-board .me', { timeout: 15000 }); assert.match(await page.locator('.mk-board .me').innerText(), /14\/14/); await shot(page, 'race-rank'); await page.evaluate(() => window.MarketUI.close());
        await page.evaluate(() => { window.MarketUI.actions.donate({}); }); await settled(page); assert.ok((await save(page)).proj.pts > 0, 'ลงแรงโปรเจกต์ได้'); const value = s.race.value; await page.context().close();

        // 2) เปิดหน้าค้างไว้ข้ามเที่ยงคืนวันอาทิตย์: วันใหม่ ออร์เดอร์ใหม่ สัปดาห์ใหม่ โจทย์ใหม่ โดยไม่ต้องรีเฟรช
        goTo(monday - 9000); page = await openPage(ids.fair); s = await save(page); assert.equal(s.week, was.week); assert.equal(s.day, was.day);
        await page.waitForFunction(w => window.MarketStore.S.week !== w, was.week, { timeout: 25000 }); await delay(400); s = await save(page);
        assert.notEqual(s.day, was.day); assert.equal(s.race.night, 0, 'ตลาดจิ๋วเริ่มโจทย์ใหม่'); assert.equal(s.raceLast.value, value); assert.equal(s.proj.gave, ''); assert.ok(s.orders.length === 3 && s.orders.every(o => !o.done));
        await page.evaluate(() => { window.MarketUI.shoutOut(); window.MarketStore.flush(); }); await settled(page); await shot(page, 'new-week');
        await page.evaluate(() => window.MarketUI.open('race')); await delay(250); await page.tap('[data-go="miniView"]'); await page.tap('[data-go="miniWeek"][data-w="last"]'); await page.waitForSelector('.mk-board .me', { timeout: 15000 }); await page.tap('[data-go="miniView"]');
        await page.locator('.mk-minilist button.ok').first().tap(); for (let i = 0; i < 2; i++) { await page.tap('[data-go="miniOpen"]'); await settled(page); }
        assert.match(await page.locator('.mk-sheet button[disabled]').last().innerText(), /เปิดได้อีก 2 คืนใน/, 'วันจันทร์เปิดได้สองคืนแล้วบอกเวลารอ'); await page.context().close();
        goTo(monday + DAY + HOUR); page = await openPage(ids.fair); await page.evaluate(() => window.MarketUI.open('race')); await delay(250); await page.tap('[data-go="miniOpen"]'); await settled(page); assert.equal((await save(page)).race.night, 3); await page.evaluate(() => window.MarketUI.close());

        // 3) ย้ายทำเลด้วยนิ้ว: เลือกที่ เลือกการ์ด ยืนยันสองชั้น แล้วฉากเปลี่ยน
        await page.evaluate(() => window.MarketUI.open('move')); await delay(300); const loc = await page.locator('.mk-place').first().getAttribute('data-loc'); await page.locator('.mk-place').first().tap(); await page.locator('.mk-fcard').first().tap(); await shot(page, 'move'); await page.tap('[data-go="moveAsk"]'); await page.tap('[data-go="moveNow"]'); await settled(page);
        s = await save(page); assert.equal(s.loc, loc); assert.equal(s.moves, 1); assert.equal(Object.keys(s.cards).length, 1); await delay(1200); await shot(page, 'moved'); await page.context().close();

        // 4) สภาพของแต่ละทำเล: ป้ายบนจอ ฉาก และเงินเข้าตรงกับสภาพนั้น
        const STATES = { rail: ['train', 'clear'], float: ['high', 'low'], roof: ['rain', 'wind', 'clear'], beach: ['day', 'night'], air: ['landing', 'calm'] }; let t = monday + DAY + 2 * HOUR;
        for (const l of Object.keys(STATES)) for (const left = STATES[l].slice(); left.length;) {
            const S = saves['market:' + ids[l]].data; let i = 0; while (!(left.includes(C.scene(S, t).state) && C.scene(S, t + MIN).state === C.scene(S, t).state)) { t += MIN; if (i++ > 20 * 1440) throw new Error(`${l} ไม่มีสภาพ ${left}`); }
            const want = C.scene(S, t).state; left.splice(left.indexOf(want), 1); goTo(t); page = await openPage(ids[l]); await delay(want === 'train' || want === 'landing' ? 2600 : 900);
            const got = await page.evaluate(() => ({ state: window.MarketCore.scene(window.MarketStore.S, window.MarketStore.gameNow()).state, chip: document.getElementById('mkPhase').textContent, st: window.MarketGame.scene.stats, rail: window.MarketUI.rates.total })); assert.equal(got.state, want, `${l} ต้องเป็น ${want} ได้ ${JSON.stringify(got)}`); assert.match(got.chip, /\d/, 'ต้องบอกเวลาที่เหลือ'); assert.ok(got.st.ms < 14 && got.rail > 0, JSON.stringify(got)); await shot(page, `${l}-${want}`);
            if (want === 'landing') { t = Math.max(t, Date.now()); } await page.context().close(); t += MIN;
        }

        // 5) เทศกาลถัดไปตามปฏิทิน
        let f = Math.ceil(t / DAY) * DAY; while (!C.festivalAt(f)) f += DAY; goTo(f + 5 * HOUR); page = await openPage(ids.float); await page.evaluate(() => window.MarketUI.open('place')); await delay(300); const name = C.festivalAt(f + 5 * HOUR).name; assert.ok((await page.locator('.mk-sheet').innerText()).includes(name), 'ต้องบอกเทศกาล ' + name); await page.evaluate(() => window.MarketUI.close()); await delay(500); await shot(page, 'festival'); await page.context().close();

        assert.deepEqual(errors, [], errors.join('\n'));
        console.log('✅ browser-market-world: ข้ามวัน ข้ามสัปดาห์ ตลาดจิ๋ว 14 คืน ย้ายทำเล สภาพห้าทำเล และเทศกาล ผ่าน');
    } finally { if (browser) await browser.close().catch(() => {}); server.kill(); }
})().catch(e => { console.error('❌', e.stack || e, errors.length ? '\n' + errors.join('\n') : ''); process.exit(1); });

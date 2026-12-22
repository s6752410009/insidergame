#!/usr/bin/env node
/**
 * ตลาดนัดไม่มีวันหลับ — สิ่งที่ผู้เล่นทำตอนเซิร์ฟเวอร์ดับต้องไม่หาย และต้องไม่ถูกทำซ้ำ
 * deploy ระหว่างเล่น (หน้าโหลดใหม่เอง) ชุดเดิมส่งซ้ำ เครื่องอื่นเปิดทับ ช่องเซฟของแอดมิน เครื่องดับกะทันหัน พับจอระหว่างส่ง ภาพโหลดไม่ได้แล้วเน็ตกลับ
 *
 * รัน: npm run smoke:solo:market:deploy
 */
const { DATA_DIR } = require('./isolateTestData');
const assert = require('assert/strict');
const fs = require('fs');
const path = require('path');
const { spawn } = require('child_process');
const { randomUUID } = require('crypto');
const { chromium } = require('playwright');
const C = require('../public/js/solo/market-core.js'), D = require('../public/js/solo/market-defs.js'), N = require('../public/js/solo/market-num.js');

const PORT = Number(process.env.MARKET_DEPLOY_PORT) || 8545, BASE = `http://127.0.0.1:${PORT}`, T0 = Date.now(), iso = new Date(T0).toISOString();
const delay = ms => new Promise(r => setTimeout(r, ms)), ids = [0, 1, 2, 3].map(() => randomUUID()), players = {}, saves = {}, errors = []; let browser, server, log = '';
ids.forEach((id, i) => {
    const S = C.create(T0, { seed: 'deploy' + i, look: 3 + i }); while (S.fame.lv < 3) C.addFame(S, D.fameNeed(S.fame.lv) - S.fame.xp);
    S.stalls.meatball = { lv: 5, cell: 0, spec: 0 }; S.cash = N.pow10(14); S.news = []; S.evNext = T0 + 1e10;
    players[id] = { playerId: id, playerName: 'ผู้เล่น' + i, color: '#3498db', avatar: '👤', avatarFrame: 'none', approved: true, createdAt: iso, lastSeen: iso }; saves['market:' + id] = { playerId: id, gameId: 'market', data: S, updatedAt: iso };
});
fs.writeFileSync(path.join(DATA_DIR, 'players.json'), JSON.stringify(players)); fs.writeFileSync(path.join(DATA_DIR, 'soloStats.json'), JSON.stringify(saves));

async function boot(build) {
    server = spawn(process.execPath, ['-r', path.join(__dirname, 'marketTestHooks.js'), 'app.js'], { cwd: path.join(__dirname, '..'), env: { ...process.env, GAME_DATA_DIR: DATA_DIR, NODE_ENV: 'test', SOLO_PREVIEW: '', SOURCE_COMMIT: build, PORT: String(PORT), MONGO_URL: '', MONGODB_URI: '', ALLOW_LEGACY_SOCKET_IDENTITY: '1' }, stdio: ['ignore', 'ignore', 'pipe'] });
    server.stderr.on('data', d => { log += d; });
    for (let i = 0; ; i++) { if (server.exitCode !== null) throw new Error('server หยุดเอง ' + log.slice(-400)); try { if ((await fetch(BASE + '/solo/market')).ok) return; } catch (e) { /* ยังไม่ขึ้น */ } if (i > 80) throw new Error('server ไม่ขึ้น ' + log.slice(-400)); await delay(200); }
}
const down = sig => new Promise(ok => { if (!server || server.exitCode !== null || server.signalCode) { ok(); return; } server.once('exit', ok); server.kill(sig); });
async function context() { const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true }); await ctx.addInitScript(() => { try { sessionStorage.setItem('insiderPromoSeen', '1'); } catch (e) { /* ignore */ } }); return ctx; }
async function play(ctx, id, opt) {
    const page = await ctx.newPage(); page.on('pageerror', e => errors.push(e.message)); if (opt && opt.before) await opt.before(page);
    if (id) await page.goto(`${BASE}/?playerId=${id}`, { waitUntil: 'domcontentloaded' }); await page.goto(BASE + '/solo/market', { waitUntil: 'domcontentloaded' }); await ready(page); return page;
}
const ready = page => page.waitForFunction(() => document.documentElement.classList.contains('mk-ready') && window.MarketStore && window.MarketStore.phase === 'live', null, { timeout: 30000 });
const settled = page => page.waitForFunction(() => window.MarketStore.pending === 0 && window.MarketStore.phase === 'live', null, { timeout: 30000 });
/** ซื้อทีละเลเวล เว้นจังหวะเหมือนคนกด */
async function buys(page, s, ms) { const t = Date.now(); let n = 0; while (Date.now() - t < ms) { if (await page.evaluate(x => window.MarketStore.act({ a: 'buy', s: x, n: 1 }).ok, s)) n++; await delay(120); } return n; }
const look = page => page.evaluate(() => { const S = window.MarketStore.S; return { lv: S.stalls.meatball.lv, levels: S.st.levels || 0 }; });
const parked = page => page.evaluate(() => Object.keys(localStorage).filter(k => k.startsWith('market:unsent:')).map(k => [k, localStorage.getItem(k)]));

(async () => {
    if (await fetch(BASE + '/').then(() => true, () => false)) throw new Error(`port ${PORT} มี server อื่นใช้อยู่`);
    try {
        await boot('build-a'); browser = await chromium.launch();

        // 1) deploy: server ดับ 8 วินาที ผู้เล่นซื้อต่อ รุ่นใหม่ขึ้น หน้าโหลดใหม่เอง ของที่ซื้ออยู่ครบ ไม่เกิน ไม่ขาด
        const ctx = await context(); let page = await play(ctx, ids[0]); await buys(page, 'meatball', 2500); await down('SIGTERM');
        assert.ok(await buys(page, 'meatball', 8000) > 20); await page.waitForFunction(() => window.MarketStore.phase === 'retry'); const was = await look(page); let saved = null;
        await page.evaluate(() => { window.__old = 1; }); await boot('build-b');
        await page.waitForFunction(() => !window.__old, null, { timeout: 30000 }); await ready(page); await settled(page); assert.deepEqual(await look(page), was, 'ซื้อไว้ตอน server ดับต้องอยู่ครบพอดี'); assert.deepEqual(await parked(page), [], 'ส่งแล้วต้องลบของค้าง');
        console.log('  deploy: ผ่าน', was);

        // 2) ของค้างชุดเดิมกลับมาอีก (ลบไม่ทัน / ปิดหน้าซ้ำ): ไม่ทำซ้ำ
        await page.route('**/api/solo/market/**', r => r.abort()); await buys(page, 'meatball', 600); const twice = await look(page); await page.close(); page = await ctx.newPage(); await page.goto(BASE + '/solo'); saved = await parked(page); assert.equal(saved.length, 1, 'ปิดหน้าตอนเน็ตหลุดต้องเก็บของค้าง'); await page.close();
        page = await play(ctx); await settled(page); assert.deepEqual(await look(page), twice); await page.close();
        page = await ctx.newPage(); await page.goto(BASE + '/solo'); await page.evaluate(x => localStorage.setItem(x[0], x[1]), saved[0]); await page.close(); page = await play(ctx); await settled(page); assert.deepEqual(await look(page), twice, 'ส่งของค้างชุดเดิมซ้ำต้องไม่ซื้อเพิ่ม');

        // 3) เครื่องอื่นเปิดทับไปแล้วสองครั้ง: ของค้างเก่าทิ้ง ตลาดของเครื่องใหม่ไม่เปลี่ยน · ช่องเซฟทดสอบที่ไม่มีสิทธิ์ก็ทิ้งแล้วเปิดได้ปกติ
        await page.route('**/api/solo/market/**', r => r.abort()); await buys(page, 'meatball', 500); await page.close();
        const other = await context(); let two = await play(other, ids[0]); await two.close(); two = await play(other); await two.evaluate(() => window.MarketStore.act({ a: 'buy', s: 'meatball', n: 3 })); await settled(two); const newer = await look(two); await two.context().close();
        page = await play(ctx); await settled(page); assert.deepEqual(await look(page), newer, 'ของค้างเก่าต้องไม่ทับเครื่องที่เล่นทีหลัง'); assert.deepEqual(await parked(page), []);
        saved[0][1] = JSON.stringify(Object.assign(JSON.parse(saved[0][1]), { slot: 'test' })); await page.close(); page = await ctx.newPage(); await page.goto(BASE + '/solo'); await page.evaluate(x => localStorage.setItem(x[0], x[1]), saved[0]); await page.close(); page = await play(ctx); assert.equal(await page.evaluate(() => window.MarketStore.slot), 'main'); assert.deepEqual(await look(page), newer); assert.deepEqual(await parked(page), []); await ctx.close();
        console.log('  ส่งซ้ำ เครื่องอื่น ช่องเซฟ: ผ่าน');

        // 4) เครื่องเซิร์ฟเวอร์ดับกะทันหันก่อนเขียนลงดิสก์: ชุดที่ตอบไปแล้วส่งซ้ำได้ครบ
        const c4 = await context(); page = await play(c4, ids[1]); await buys(page, 'meatball', 13000); await down('SIGKILL'); const hard = await look(page); await boot('build-b'); await page.waitForFunction(() => window.MarketStore.phase === 'live' && window.MarketStore.pending === 0, null, { timeout: 40000 }); await page.evaluate(() => window.MarketStore.flush()); await delay(1500); await settled(page); assert.deepEqual(await look(page), hard, 'SIGKILL หลังซื้อ 13 วินาที'); await c4.close();
        console.log('  เครื่องดับกะทันหัน: ผ่าน', hard);

        // 5) พับจอระหว่างรอคำตอบ: ของที่ยังไม่ส่งถูกเก็บไว้ในเครื่องทันที เผื่อมือถือปิดแอป
        const c5 = await context(); page = await play(c5, ids[2]); await page.route('**/api/solo/market/sync', () => {}); await page.evaluate(() => { window.MarketStore.act({ a: 'buy', s: 'meatball', n: 1 }); window.MarketStore.flush(); window.MarketStore.act({ a: 'buy', s: 'meatball', n: 2 }); Object.defineProperty(document, 'hidden', { configurable: true, get: () => true }); document.dispatchEvent(new Event('visibilitychange')); });
        const p5 = await parked(page); assert.equal(p5.length, 1); const kept = JSON.parse(p5[0][1]).batches.flatMap(b => b.actions); /* อาจมี read/flag ของหน้าจอที่ส่งแล้วแต่ยังเก็บสำรองไว้ */ assert.ok(kept.every(a => ['buy', 'read', 'flag'].includes(a.a)), JSON.stringify(kept)); assert.deepEqual(kept.filter(a => a.a === 'buy').map(a => a.n), [1, 2], JSON.stringify(kept)); await c5.close();

        // 6) ภาพโหลดไม่ได้จนเลิกลอง แล้วเน็ตกลับมา: ขอใหม่และไอคอนบนจอกลับมา · คุณภาพภาพขึ้นคืนได้เมื่อเครื่องลื่น
        const c6 = await context(); let fail = true; page = await play(c6, ids[3], { before: p => p.route('**/market/ui/**', r => (fail ? r.abort() : r.continue())) }); await delay(10500); fail = false; await page.evaluate(() => window.dispatchEvent(new Event('online')));
        await page.waitForFunction(() => { const i = document.querySelector('#mkNav .mk-pic i'); return window.MarketArt.loaded().includes('ui/icons.webp') && i && /r=/.test(i.style.backgroundImage); }, null, { timeout: 8000 }).catch(() => { throw new Error('ภาพต้องกลับมาเมื่อเน็ตกลับ'); });
        assert.deepEqual(await page.evaluate(() => { const t = window.MarketScene.tuner(), out = [t(20)]; for (let i = 0; i < 19; i++) t(3); out.push(t(3)); out.push(t(20)); for (let i = 0; i < 20; i++) t(3); out.push(t(3)); return out; }), [1, 0, 1, 1], 'ลดเมื่อช้า คืนเมื่อลื่นราว 30 วินาที และรอนานขึ้นถ้าช้าอีก'); await c6.close();

        assert.deepEqual(errors, []); console.log('✅ browser-market-deploy: deploy ระหว่างเล่น ส่งซ้ำ เครื่องอื่น เครื่องดับ พับจอ และภาพกลับมา ผ่าน');
    } finally { if (browser) await browser.close().catch(() => {}); await down('SIGTERM'); }
})().catch(e => { console.error('❌', e.stack || e, errors.join('\n')); process.exit(1); });

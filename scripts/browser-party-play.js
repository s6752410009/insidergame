#!/usr/bin/env node
/** ใครน่าจะ…: เล่นจริงผ่านจอ 4 คน — โหวตลับ เปิดผล ข้อต่อไป ไม่เคย ไพ่ คนมาสาย หัวห้องเปลี่ยนเกม ไม่มี JS error */
require('./isolateTestData');
const assert = require('node:assert/strict');
const { spawn } = require('node:child_process');
const fs = require('node:fs');
const net = require('node:net');
const os = require('node:os');
const path = require('node:path');
const { randomUUID } = require('node:crypto');
const { io } = require('socket.io-client');
const { chromium } = require('playwright');
const checkHistory = require('./history-sheet-check');
const { checkPodium, dismissPodium } = require('./endgame-probe');
const ROOT = path.join(__dirname, '..');
const SHOTS = process.env.SHOT_DIR || fs.mkdtempSync(path.join(os.tmpdir(), 'party-play-'));
const delay = ms => new Promise(r => setTimeout(r, ms));
const ack = (s, e, d) => new Promise((ok, no) => s.timeout(12000).emit(e, d, (err, res) => err ? no(err) : ok(res)));
let child, output = '', checks = 0;
const ok = (c, m) => { assert.ok(c, m); checks += 1; };
// จอเดียวจบ: บนมือถือหน้าไม่เลื่อนขึ้นลง และปุ่มเล่น (ตัวเลือกโหวต / ข้อต่อไป / กลับห้องรอ) อยู่ในจอทั้งปุ่ม — เช็ก 390×844 และ 360×740
async function fitsOneScreen(page, label) {
    const probe = () => page.evaluate(() => {
        const inView = el => { const r = el.getBoundingClientRect(); return r.height > 0 && r.top >= 0 && r.bottom <= innerHeight + 1; };
        const primary = Array.from(document.querySelectorAll('[data-vote], #ptNextBtn, #ptBackBtn'));
        return { scroll: document.scrollingElement.scrollHeight - innerHeight, hidden: primary.filter(el => !inView(el)).map(el => el.id || el.dataset.vote) };
    });
    for (const size of [{ width: 360, height: 740 }, { width: 390, height: 844 }]) {
        await page.setViewportSize(size);
        await delay(120);
        const fit = await probe();
        ok(fit.scroll <= 1, `${label} ${size.width}×${size.height}: page must not scroll vertically (overflow ${fit.scroll}px)`);
        ok(fit.hidden.length === 0, `${label} ${size.width}×${size.height}: play controls must be on screen: ${fit.hidden.join(', ')}`);
    }
}
async function main() {
    const port = await new Promise(r => { const s = net.createServer().listen(0, '127.0.0.1', () => { const p = s.address().port; s.close(() => r(p)); }); });
    const base = 'http://127.0.0.1:' + port;
    child = spawn(process.execPath, [path.join(ROOT, 'app.js')], { cwd: ROOT, env: { ...process.env, PORT: String(port), NODE_ENV: 'test', MONGO_URL: '', MONGODB_URI: '', ALLOW_LEGACY_SOCKET_IDENTITY: '1', INSIDER_DEV_FAST: '0' } });
    child.stdout.on('data', d => { output += d; }); child.stderr.on('data', d => { output += d; });
    while (!output.includes('Server started on port ' + port)) await delay(50);
    const ids = Array.from({ length: 5 }, () => randomUUID());
    const sock = io(base, { transports: ['websocket'], forceNew: true });
    await new Promise(r => sock.on('connect', r));
    sock.emit('initPlayer', ids[0]); await delay(150);
    const made = await ack(sock, 'createRoom', { playerId: ids[0], name: 'วงทดสอบ', gameMode: 'party', maxPlayers: 12, partyLevel: 'spicy' });
    ok(made.success, 'create party room');
    const roomId = made.roomId;
    const browser = await chromium.launch({ headless: true });
    const errors = [];
    const pages = [];
    for (let i = 0; i < 4; i += 1) {
        const ctx = await browser.newContext({ viewport: i === 0 ? { width: 1280, height: 860 } : { width: 390, height: 844 } });
        const page = await ctx.newPage();
        page.on('pageerror', e => errors.push(`p${i}: ${e.message}`));
        await page.goto(`${base}/room/${roomId}?playerId=${ids[i]}`);
        pages.push(page);
    }
    sock.disconnect();
    await delay(800);
    await pages[0].screenshot({ path: path.join(SHOTS, '01-lobby-host.png') });
    ok(await pages[1].locator('#btnPartyHowTo').isVisible(), 'lobby has a visible how-to button');
    await pages[1].click('#btnPartyHowTo');
    await pages[1].waitForSelector('.swal2-popup');
    ok((await pages[1].textContent('.swal2-popup')).includes('ใครน่าจะ'), 'lobby guide explains the game');
    await pages[1].screenshot({ path: path.join(SHOTS, '01b-lobby-guide.png') });
    await pages[1].click('.swal2-confirm');
    // หัวห้องเปลี่ยนระดับในห้องรอ
    await pages[0].click('.party-opt[data-party-value="spicy"]').catch(() => {});
    const host = io(base, { transports: ['websocket'], forceNew: true });
    await new Promise(r => host.on('connect', r));
    host.emit('initPlayer', ids[0]); host.emit('setRoom', { roomId, playerId: ids[0] }); await delay(300);
    ok((await ack(host, 'startGameFromLobby', { roomId })).success, 'host starts');
    host.disconnect();
    for (const page of pages) await page.waitForURL(/\/game\//, { timeout: 15000 });
    for (const page of pages) await page.waitForSelector('.pt-question', { timeout: 15000 });
    await pages[1].screenshot({ path: path.join(SHOTS, '02-question-mobile.png') });
    for (const i of [1, 2, 3]) await fitsOneScreen(pages[i], `p${i} question (tip open)`);
    ok(await pages[1].locator('#ptTip').isVisible(), 'first-time tip shows on the board');
    await pages[1].click('#ptTipClose');
    ok(!(await pages[1].locator('#ptTip').isVisible()), 'tip can be closed');
    await pages[1].reload();
    await pages[1].waitForSelector('.pt-question');
    ok(!(await pages[1].locator('#ptTip').isVisible()), 'closed tip stays closed');
    // 🕘 ประวัติรอบ: แถบบนพอดี 360/390 (ปุ่ม ≥44px) · วิธีเล่นอยู่ในหัวแผ่น 📋 บนมือถือ · รอบที่กำลังโหวตเห็นแค่คำถาม ไม่มีนับเสียง
    for (const size of [{ width: 390, height: 844 }, { width: 360, height: 740 }]) {
        await pages[1].setViewportSize(size);
        await delay(200);
        await checkHistory.checkFit(pages[1], { bar: '.pt-tools', label: `party/question/${size.width}`, assert: ok });
    }
    ok(await pages[1].locator('#ptInfo .pt-sheet-head #ptHowBtn').count() === 1, 'mobile: how-to button lives in the 📋 sheet head');
    ok(await pages[0].locator('.pt-tools #ptHowBtn').count() === 1, 'desktop: how-to stays in the top bar');
    await checkHistory(pages[1], { button: '#ptHistBtn', label: 'party/question/360', assert: ok, minRows: 1, require: [/▶ รอบนี้/], forbid: [/\d\s*เสียง/], forbidSel: ['.hs-hand:has(.hs-tag) .hs-row:not([data-kind="question"])'] });
    await pages[0].screenshot({ path: path.join(SHOTS, '02-question-desktop.png') });
    ok(await pages[1].locator('[data-vote]').count() === 3, 'mobile voter sees the 3 other players, not self');
    ok(await pages[1].getByRole('button', { name: 'ออกจากเกม' }).count() === 1, 'exit control present');
    // ทุกคนโหวตคนที่ 0 (หัวห้องโหวตคนที่ 1)
    for (let i = 0; i < 4; i += 1) {
        const target = i === 0 ? ids[1] : ids[0];
        await pages[i].click(`[data-vote="${target}"]`);
        if (i < 3) {
            await delay(250);
            ok(await pages[i].locator(`[data-vote="${target}"][aria-pressed="true"]`).count() === 1, `p${i} sees own vote selected`);
        }
    }
    for (const page of pages) await page.waitForSelector('.pt-penalty', { timeout: 10000 });
    const hit = await pages[2].textContent('.pt-hit');
    ok(hit.includes('โดน') && /ดื่ม/.test(hit), 'reveal shows who got hit and the penalty');
    ok(await pages[2].locator('.pt-bar').count() >= 1, 'vote counts shown');
    await pages[1].screenshot({ path: path.join(SHOTS, '03-reveal-mobile.png') });
    for (const i of [1, 2, 3]) await fitsOneScreen(pages[i], `p${i} reveal`);
    await pages[2].setViewportSize({ width: 390, height: 844 });
    const h1 = await checkHistory(pages[2], { button: '#ptHistBtn', label: 'party/reveal/390', assert: ok, minRows: 3, require: [/3 เสียง/, /โดน/, /ดื่ม/], forbid: [/▶ รอบนี้/] });
    ok(!/โหวตให้|โหวต .* →/.test(h1.text), 'history never says who voted for whom');
    // มือถือ: 📋 โดนบ่อยสุด + บันทึกวง เป็นแผ่นล่าง
    await pages[1].click('#ptInfoBtn');
    await pages[1].waitForSelector('#ptInfo.is-open #ptTallyCard');
    ok(await pages[1].locator('#ptTally > div').count() >= 1, 'info sheet shows the hit tally');
    await pages[1].screenshot({ path: path.join(SHOTS, '03b-info-sheet-mobile.png') });
    await pages[1].click('#ptInfoClose');
    ok(!(await pages[1].locator('#ptInfo').isVisible()), 'info sheet closes');
    await pages[0].screenshot({ path: path.join(SHOTS, '03-reveal-desktop.png') });
    // คนมาสายเข้าระหว่างเปิดผล
    const late = await (await browser.newContext({ viewport: { width: 390, height: 844 } })).newPage();
    late.on('pageerror', e => errors.push('late: ' + e.message));
    await late.goto(`${base}/room/${roomId}?playerId=${ids[4]}`);
    await late.waitForURL(/\/game\//, { timeout: 15000 });
    // หัวห้องเปลี่ยนเป็นไม่เคย แล้วคนที่ 3 กดข้อต่อไป
    await pages[0].click('#ptMenuBtn');
    await pages[0].selectOption('#ptKind', 'never');
    await delay(600);
    await pages[0].click('#closeSidebarBtn');
    await pages[3].click('#ptNextBtn');
    for (const page of [...pages, late]) await page.waitForSelector('[data-vote="yes"]', { timeout: 10000 });
    ok(true, 'late joiner plays the next round');
    for (const [i, page] of [pages[1], pages[2], pages[3], late].entries()) await fitsOneScreen(page, `m${i} never question`);
    await late.screenshot({ path: path.join(SHOTS, '04a-never-question-late.png') });
    for (const [i, page] of [...pages, late].entries()) await page.click(`[data-vote="${i % 2 ? 'yes' : 'no'}"]`);
    for (const page of pages) await page.waitForSelector('.pt-hit-label', { timeout: 10000 });
    ok((await pages[0].textContent('.pt-hit-label')).includes('เคย'), 'never reveal lists who has');
    await late.screenshot({ path: path.join(SHOTS, '04-never-reveal-late.png') });
    await late.waitForSelector('.pt-hit-label', { timeout: 10000 });
    for (const [i, page] of [pages[1], pages[2], pages[3], late].entries()) await fitsOneScreen(page, `m${i} never reveal`);
    // คนมาสายเห็นรอบก่อนหน้าด้วย (ประวัติอยู่ในสถานะห้อง) · ไม่เคย: เห็นแค่คนที่เคย
    await late.setViewportSize({ width: 360, height: 740 });
    const h2 = await checkHistory(late, { button: '#ptHistBtn', label: 'party/never/late/360', assert: ok, minRows: 5, require: [/เคย · โดน/, /เคย \d\/5/, /3 เสียง/] });
    ok(/รอบ 2[\s\S]*รอบ 1/.test(h2.text), 'history is newest-first');
    // ไพ่
    await pages[0].click('#ptMenuBtn');
    await pages[0].selectOption('#ptKind', 'cards');
    await delay(600);
    await pages[0].click('#closeSidebarBtn');
    await pages[2].click('#ptNextBtn');
    for (const page of pages) await page.waitForSelector('.pt-playing', { timeout: 10000 });
    ok((await pages[1].textContent('.pt-rule h2')).length > 1, 'card rule shown');
    await pages[1].screenshot({ path: path.join(SHOTS, '05-card-mobile.png') });
    for (const i of [1, 2, 3]) await fitsOneScreen(pages[i], `p${i} card`);
    await pages[1].click('#ptNextBtn');
    await delay(800);
    for (const [i, page] of pages.entries()) {
        const blocked = await page.evaluate(() => { const b = document.querySelector('#ptNextBtn'); if (!b) return false; const r = b.getBoundingClientRect(); const top = document.elementFromPoint(r.left + r.width - 20, r.top + r.height / 2); return top && !b.contains(top); });
        ok(!blocked, `p${i} next button is not covered by another control`);
        const overflow = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
        ok(overflow <= 0, `p${i} no horizontal overflow (${overflow})`);
    }
    // จบวง
    await pages[0].click('#ptMenuBtn');
    await pages[0].click('#ptEndBtn');
    await pages[0].click('.swal2-confirm');
    for (const page of pages.slice(1)) await page.waitForSelector('#ptBackBtn, .pt-chip:has-text("จบวง")', { timeout: 10000 });
    // หน้าจบโพเดียม (public/js/endGame.js): ตัวตึงของวง + เล่นอีก (หัวห้อง) / กลับห้อง · จอเดียว
    ok(await checkPodium(pages[0], 'party-podium-host', { host: true }), 'host podium');
    ok(await checkPodium(pages[1], 'party-podium-guest', { host: false }), 'guest podium');
    const podTitle = await pages[1].textContent('#egEnd .eg-title');
    ok(/ตัวตึง|จบวง/.test(podTitle), 'podium title: ' + podTitle);
    for (const page of pages) await dismissPodium(page);
    await pages[1].screenshot({ path: path.join(SHOTS, '06-finished-mobile.png') });
    for (const i of [1, 2, 3]) await fitsOneScreen(pages[i], `p${i} finished`);
    await pages[1].setViewportSize({ width: 360, height: 740 });
    await checkHistory.checkFit(pages[1], { bar: '.pt-tools', label: 'party/finished/360', assert: ok });
    const h3 = await checkHistory(pages[1], { button: '#ptHistBtn', label: 'party/finished/360', assert: ok, minRows: 7, require: [/🃏 ไพ่/], shot: path.join(SHOTS, 'hist-finished-360.png') });
    ok(/รอบ 4[\s\S]*รอบ 3[\s\S]*รอบ 2[\s\S]*รอบ 1/.test(h3.text), 'finished history is newest-first across all rounds');
    await pages[1].reload();
    await pages[1].waitForSelector('#ptBackBtn, .pt-chip:has-text("จบวง")', { timeout: 10000 });
    await dismissPodium(pages[1]);
    const h4 = await checkHistory(pages[1], { button: '#ptHistBtn', label: 'party/finished/reload', assert: ok, minRows: 7 });
    ok(h4.rows === h3.rows, `history survives a refresh (${h4.rows} vs ${h3.rows})`);
    ok(errors.length === 0, 'no page errors: ' + errors.join(' | '));
    await browser.close();
    console.log(`PASS party browser play: ${checks} checks · screenshots ${SHOTS}`);
}
main().catch(e => { console.error(e.stack || e.message); console.error(output.slice(-1500)); process.exitCode = 1; }).finally(() => { if (child) child.kill('SIGTERM'); setTimeout(() => process.exit(), 600); });

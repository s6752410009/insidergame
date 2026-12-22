#!/usr/bin/env node
/**
 * Insider บนมือถือ (390×844): 4 คนเล่นผ่านหน้าเว็บจริงทุกเฟส แล้วเช็ก "จอเดียวจบ"
 *  - หน้าไม่เลื่อนขึ้นลง (scrollHeight <= innerHeight + 1) ทั้ง 390×844 และ 360×740
 *  - ปุ่มหลักของเฟส (ตั้งคำ / เปิดคำ / เริ่มจับเวลา / ทายถูกแล้ว / จบช่วงคุย / โหวต / ยืนยัน / กลับห้อง) อยู่ในจอทั้งปุ่ม
 *  - ไม่เลื่อนแนวนอน ไม่มี JS error · เก็บภาพทุกเฟส
 *
 * รัน: npm run smoke:insider:mobile   (ภาพอยู่ที่ INSIDER_SHOT_DIR หรือโฟลเดอร์ชั่วคราว)
 */
require('./isolateTestData');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { checkPodium, dismissPodium } = require('./endgame-probe');
const { randomUUID } = require('crypto');
const { io } = require('socket.io-client');
const { chromium } = require('playwright');
const { spawnServer, stopServer, snapshotDataFiles, restoreDataFiles } = require('./mobile-e2e-utils');

const SHOT_DIR = process.env.INSIDER_SHOT_DIR || fs.mkdtempSync(path.join(os.tmpdir(), 'insider-mobile-'));
fs.mkdirSync(SHOT_DIR, { recursive: true });
const GM = 'ผู้ดำเนินเกม';
const SECRET = 'ช้างเผือก';
const delay = ms => new Promise(r => setTimeout(r, ms));
let checks = 0;
function assert(c, m) { if (!c) throw new Error(m); checks += 1; }
// INSIDER_FIT_SOFT=1: รายงานจุดที่ไม่พอดีจอแต่เล่นต่อจนจบ (ใช้ตอนไล่แก้ CSS)
const SOFT = process.env.INSIDER_FIT_SOFT === '1';
function assert_noRows(n) { if (n) throw new Error('ประวัติระหว่างเล่นต้องว่าง แต่มี ' + n + ' แถว'); }
function fitAssert(c, m) { if (!c && SOFT) { console.log('  ⚠️ ' + m); return; } assert(c, m); }
const IGNORE = /favicon|manifest|service-worker|autoplay|play\(\) failed|AudioContext|\.mp3|vibrate|googleapis|gstatic|ERR_SOCKET_NOT_CONNECTED|Failed to load resource/i;

function emitAck(socket, event, payload) {
    return new Promise((resolve, reject) => {
        const t = setTimeout(() => reject(new Error('ack timeout: ' + event)), 15000);
        socket.emit(event, payload, r => { clearTimeout(t); resolve(r); });
    });
}
function connect(base) {
    return new Promise((resolve, reject) => {
        const s = io(base, { transports: ['websocket'], forceNew: true, reconnection: false });
        const t = setTimeout(() => reject(new Error('socket connect timeout')), 15000);
        s.once('connect', () => { clearTimeout(t); resolve(s); });
    });
}
async function waitUntil(fn, ms, label) {
    const until = Date.now() + ms;
    while (Date.now() < until) { const v = await fn(); if (v) return v; await delay(120); }
    throw new Error('รอไม่ถึง: ' + label);
}

// หน้าไม่เลื่อน + ปุ่มหลักที่มองเห็นได้ต้องอยู่ในจอทั้งปุ่ม
function fitProbe(selectors) {
    const visible = el => { const cs = getComputedStyle(el); const r = el.getBoundingClientRect(); return cs.display !== 'none' && cs.visibility !== 'hidden' && r.width > 0 && r.height > 0; };
    const inView = el => { const r = el.getBoundingClientRect(); return r.top >= 0 && r.bottom <= window.innerHeight + 1 && r.left >= 0 && r.right <= window.innerWidth + 1; };
    const primary = selectors.flatMap(sel => Array.from(document.querySelectorAll(sel))).filter(visible);
    return {
        scroll: document.scrollingElement.scrollHeight - window.innerHeight,
        wide: document.documentElement.scrollWidth - window.innerWidth,
        primaryCount: primary.length,
        hidden: primary.filter(el => !inView(el)).map(el => (el.id ? '#' + el.id : el.className) + ' ' + Math.round(el.getBoundingClientRect().top) + '..' + Math.round(el.getBoundingClientRect().bottom))
    };
}

(async () => {
    const dataSnapshot = snapshotDataFiles();
    const server = await spawnServer({ MONGO_URL: '', MONGODB_URI: '' });
    const base = server.baseUrl;
    let browser;
    try {
        browser = await chromium.launch({ headless: true });
    } catch (error) {
        await delay(2000);
        browser = await chromium.launch({ headless: true });
    }
    const players = [];
    const shots = [];
    try {
        for (let i = 0; i < 4; i += 1) {
            const socket = await connect(base);
            const playerId = randomUUID();
            socket.emit('initPlayer', playerId);
            players.push({ socket, playerId, tag: 'p' + (i + 1) });
        }
        await delay(400);
        const created = await emitAck(players[0].socket, 'createRoom', { playerId: players[0].playerId, name: 'วงอินไซเดอร์', gameMode: 'insider', maxPlayers: 8, roundTime: 5 });
        assert(created?.success, 'createRoom failed');
        const roomId = created.roomId;
        players[0].socket.emit('setRoom', { roomId, playerId: players[0].playerId });
        for (const p of players.slice(1)) {
            assert((await emitAck(p.socket, 'joinRoom', { roomId, playerId: p.playerId }))?.success, 'join failed');
            p.socket.emit('setRoom', { roomId, playerId: p.playerId });
        }
        await delay(500);
        const roles = new Map();
        players.forEach(p => p.socket.on('newRole', d => roles.set(p.playerId, d.role)));
        assert((await emitAck(players[0].socket, 'startGameFromLobby', { roomId }))?.success, 'start failed');
        await waitUntil(() => roles.size === 4, 10000, 'newRole ทุกคน');

        for (const p of players) {
            p.role = roles.get(p.playerId);
            p.tag += '-' + (p === players[0] ? 'host-' : '') + ({ [GM]: 'gm', 'จอมบงการ': 'insider' }[p.role] || 'citizen');
            p.socket.close();
            const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true, reducedMotion: 'reduce' });
            await ctx.addInitScript(() => {
                try {
                    sessionStorage.insiderPromoSeen = '1';
                    localStorage.setItem('ig-firstplay-insider', '1');
                    localStorage.setItem('gameSettings', JSON.stringify({ confirmLeave: false }));
                } catch (e) {}
            });
            const page = await ctx.newPage();
            p.errors = [];
            page.on('pageerror', e => p.errors.push('pageerror: ' + e.message));
            page.on('console', m => { if (m.type() === 'error' && !IGNORE.test(m.text())) p.errors.push('console: ' + m.text().slice(0, 160)); });
            await page.goto(`${base}/game/${roomId}?playerId=${p.playerId}`, { waitUntil: 'domcontentloaded' });
            await page.waitForFunction(() => window.jQuery && document.querySelector('#chatMessages'), null, { timeout: 15000 });
            p.page = page;
        }
        await delay(1500);
        const host = players[0];
        const gm = players.find(p => p.role === GM);
        assert(gm, 'ไม่มีผู้ดำเนินเกม');

        const PRIMARY = ['#wordForm button[type=submit]', '#wordInput', '#reveal .reveal-container > button', '#startGame .ins-cta', '#wordFoundBtn',
            '#openChatFromCountdown', '#insEndDiscussionBtn', '.ins-vote1-btn', '#confirmVote2Btn', '.btn-vote2-player', '#insiderBackRoomBtn', '#insRoleToggle', '#insExitBtn'];
        async function snap(label, { only = null } = {}) {
            await delay(400);
            for (const p of players) {
                if (only && !only.includes(p)) continue;
                for (const size of [{ width: 360, height: 740 }, { width: 390, height: 844 }]) {
                    await p.page.setViewportSize(size);
                    await delay(150);
                    const fit = await p.page.evaluate(fitProbe, PRIMARY);
                    fitAssert(fit.scroll <= 1, `${label}/${p.tag} ${size.width}×${size.height}: หน้าต้องไม่เลื่อนขึ้นลง (เกิน ${fit.scroll}px)`);
                    fitAssert(fit.wide <= 1, `${label}/${p.tag} ${size.width}×${size.height}: หน้าเลื่อนแนวนอน (${fit.wide}px)`);
                    fitAssert(fit.hidden.length === 0, `${label}/${p.tag} ${size.width}×${size.height}: ปุ่มหลักต้องอยู่ในจอ ${fit.hidden.join(', ')}`);
                }
                assert(p.errors.length === 0, `${label}/${p.tag}: ${p.errors.join(' | ')}`);
                const file = path.join(SHOT_DIR, `${label}-${p.tag}-390.png`);
                await p.page.screenshot({ path: file, fullPage: true });
                shots.push(file);
            }
        }

        // ---------- 1. ผู้ดำเนินเกมตั้งคำ (คนอื่นรอ)
        await gm.page.waitForSelector('#wordInput', { state: 'visible', timeout: 10000 });
        await snap('01-choose-word');
        await gm.page.fill('#wordInput', SECRET);
        await gm.page.click('#wordForm button[type=submit]');

        // ---------- 2. เปิดเผยคำ
        await gm.page.waitForSelector('#reveal .reveal-container > button:not(.hidden)', { state: 'visible', timeout: 8000 });
        await snap('02-reveal');
        await gm.page.click('#reveal .reveal-container > button');

        // ---------- 3. หัวห้องเริ่มจับเวลา
        await host.page.waitForSelector('#startGame .ins-cta', { state: 'visible', timeout: 10000 });
        await snap('03-start');
        await delay(2200); // startGame มี cooldown ร่วมกับ reveal
        await host.page.click('#startGame .ins-cta');

        // ---------- 4. ช่วงถาม–ตอบ (นาฬิกา + แชท)
        for (const p of players) await p.page.waitForSelector('#countdown:not(.hidden) #timer', { state: 'visible', timeout: 10000 });
        await snap('04-countdown');
        // แชทเปิดบนมือถือ: ช่องพิมพ์ต้องอยู่ในจอ
        const asker = players.find(p => p !== gm);
        await asker.page.click('#openChatFromCountdown');
        await asker.page.waitForSelector('#chatBox', { state: 'visible' });
        await asker.page.fill('#chatInput', 'เป็นสัตว์ไหม');
        await asker.page.click('#sendChat');
        const chatFit = await asker.page.evaluate(fitProbe, ['#chatInput', '#sendChat']);
        fitAssert(chatFit.scroll <= 1 && chatFit.hidden.length === 0, 'แชทบนมือถือ: ช่องพิมพ์/ปุ่มส่งต้องอยู่ในจอ ' + JSON.stringify(chatFit));
        await asker.page.screenshot({ path: path.join(SHOT_DIR, '04b-chat-open-' + asker.tag + '-390.png') });
        await asker.page.click('#closeChat');
        // ผู้ดำเนินเกมตอบ ✅ ใช่ 1 ข้อ → ประวัติรอบต้องนับ "ถาม 1 ข้อ"
        await gm.page.click('#openChatFromCountdown');
        await gm.page.waitForSelector('.gm-reply-btn.gm-yes', { state: 'visible', timeout: 5000 });
        await gm.page.waitForFunction(() => document.querySelectorAll('#chatMessages .chat-message-wrapper').length > 0, null, { timeout: 5000 });
        await gm.page.click('.gm-reply-btn.gm-yes');
        await delay(400);
        await gm.page.click('#closeChat');
        // ดูบทของฉัน (แผ่นบท)
        await asker.page.click('#insRoleToggle');
        await asker.page.waitForSelector('#insRolePanel', { state: 'visible' });
        const roleFit = await asker.page.evaluate(fitProbe, ['#insRoleToggle']);
        fitAssert(roleFit.scroll <= 1, 'เปิดบทแล้วหน้าต้องไม่เลื่อน ' + JSON.stringify(roleFit));
        await asker.page.screenshot({ path: path.join(SHOT_DIR, '04c-role-open-' + asker.tag + '-390.png') });
        await asker.page.click('#insRoleToggle');

        // ---------- 5. ผู้ดำเนินเกมกด "มีคนทายถูกแล้ว" → เลือกคนทาย
        await gm.page.click('#wordFoundBtn');
        await gm.page.waitForSelector('.ins-guesser-pick', { timeout: 5000 });
        await gm.page.screenshot({ path: path.join(SHOT_DIR, '05-pick-guesser-' + gm.tag + '-390.png') });
        const guesserId = await gm.page.$eval('.ins-guesser-pick', el => el.getAttribute('data-guesser'));
        await gm.page.click('.ins-guesser-pick >> nth=0');
        const guesser = players.find(p => p.playerId === guesserId);

        // ---------- 6. ช่วงคุย
        for (const p of players) await p.page.waitForSelector('#insDiscussion', { state: 'visible', timeout: 8000 });
        await snap('06-discussion');
        await gm.page.click('#insEndDiscussionBtn');

        // ---------- 7. โหวตรอบ 1 (คนทายถูกไม่โหวต)
        const voters1 = players.filter(p => p !== guesser);
        for (const p of voters1) await p.page.waitForSelector('.ins-vote1-btn[data-vote1="no"]', { state: 'visible', timeout: 8000 });
        await snap('07-vote1');
        for (const p of voters1) await p.page.click('.ins-vote1-btn[data-vote1="no"]');

        // ---------- 7b. ประวัติ 🕘 ระหว่างเล่น: ต้องว่าง (ห้ามรั่วคำลับ/จอมบงการก่อนรอบจบ)
        // (assert จริง ไม่ผ่าน fitAssert — โหมด INSIDER_FIT_SOFT ห้ามทำให้เช็กการรั่วกลายเป็นแค่คำเตือน)
        const checkHistory = require('./history-sheet-check');
        const insiderSecret = { forbid: [new RegExp(SECRET), /คนแอบรู้คำ|คนทายชนะ|ทุกคนแพ้/], forbidSel: ['[data-kind="word"]', '[data-kind="insider"]', '[data-kind="picked"]', '[data-kind="questions"]'] };
        for (const p of players) {
            await checkHistory(p.page, { button: '#insHistBtn', label: 'insider/play/' + p.tag, minRows: 0, ...insiderSecret, assert, shot: path.join(process.env.HISTORY_SHOT_DIR || SHOT_DIR, 'insider-history-play-' + p.tag + '.png') });
            assert_noRows(await p.page.$$eval('.hs:not([hidden]) .hs-row', e => e.length));
        }
        // ---------- 8. ชี้ตัว
        for (const p of players) await p.page.waitForSelector('.btn-vote2-player', { state: 'visible', timeout: 10000 });
        for (const p of players) {
            if (await p.page.$('.btn-vote2-player:not([disabled])')) await p.page.click('.btn-vote2-player:not([disabled]) >> nth=0');
        }
        await snap('08-vote2-picked');
        const voters2 = [];
        for (const p of players) if (await p.page.$('#confirmVote2Btn:not([disabled])')) voters2.push(p);
        assert(voters2.length >= 2, 'ต้องมีคนโหวตชี้ตัวอย่างน้อย 2 คน');
        await voters2[0].page.click('#confirmVote2Btn');
        // โหวตสดบนมือถือ: แถบ "ใคร → ใคร" เห็นบนกระดาน (ไม่ซ่อนแล้ว) และในแผ่น 🕘 · ยังไม่เฉลยอะไร · ที่ 360 ก็ยังพอดีจอ
        const watcher2 = voters2[1];
        await watcher2.page.waitForFunction(() => /→/.test(document.getElementById('vote2LiveFeedList')?.textContent || ''), null, { timeout: 8000 });
        assert(await watcher2.page.isVisible('#vote2LiveFeedList'), 'insider: แถบโหวตสดต้องเห็นบนมือถือ');
        for (const size of [{ width: 360, height: 740 }, { width: 390, height: 844 }]) {
            await watcher2.page.setViewportSize(size);
            await delay(200);
            await checkHistory.checkFit(watcher2.page, { bar: '.ins-exitbar', label: `insider/vote2/${size.width}`, assert });
            const f = await watcher2.page.evaluate(fitProbe, ['#confirmVote2Btn', '#vote2LiveFeedList']);
            assert(f.hidden.length === 0, `insider/vote2/${size.width}: ปุ่มยืนยัน/แถบโหวตสดต้องอยู่ในจอ ${f.hidden.join(', ')}`);
            await checkHistory(watcher2.page, { button: '#insHistBtn', label: `insider/vote2/${size.width}`, minRows: 1, require: [/โหวตตอนนี้/], ...insiderSecret, assert, shot: path.join(process.env.HISTORY_SHOT_DIR || SHOT_DIR, `insider-history-vote2-${size.width}.png`) });
        }
        for (const p of voters2.slice(1)) await p.page.click('#confirmVote2Btn');

        // ---------- 9. ผล (เลื่อนในกล่องผลได้ แต่หน้าไม่เลื่อน)
        for (const p of players) await p.page.waitForSelector('#vote2Result', { state: 'visible', timeout: 25000 });
        await delay(1200);
        // หน้าจบโพเดียม (public/js/endGame.js): เฉลยบททุกคน + MVP + เล่นอีก (หัวห้อง) / กลับห้อง · จอเดียว
        for (const p of players) {
            await checkPodium(p.page, 'insider-podium-' + p.tag, { host: p === host });
            const seats = await p.page.$$eval('#egEnd .eg-seat, #egEnd .eg-mvp', els => els.length);
            assert(seats >= players.length, 'หน้าจบ Insider ต้องเฉลยบทครบ: ' + seats);
            await dismissPodium(p.page);
        }
        await snap('09-result');
        // ---------- 10. ประวัติ 🕘 หลังรอบจบ: มีคำลับ + จอมบงการ เป็นแถวภาพ
        const endRequire = [/รอบ 1/, new RegExp(SECRET), /ถาม 1 ข้อ/, /คนทายชนะ|คนแอบรู้คำชนะ/, /คนแอบรู้คำ/, /โดนชี้/, /\d+ เสียง/];
        for (const p of players) {
            await checkHistory(p.page, { button: '#insHistBtn', label: 'insider/end/' + p.tag, minRows: 4, require: endRequire, forbidSel: ['[data-kind="live-vote"]'], assert, shot: path.join(process.env.HISTORY_SHOT_DIR || SHOT_DIR, 'insider-history-end-' + p.tag + '.png') });
        }
        await players[0].page.setViewportSize({ width: 360, height: 740 });
        await delay(200);
        await checkHistory.checkFit(players[0].page, { bar: '.ins-exitbar', label: 'insider/end/360', assert });
        await checkHistory(players[0].page, { button: '#insHistBtn', label: 'insider/end/360', minRows: 4, require: endRequire, assert, shot: path.join(process.env.HISTORY_SHOT_DIR || SHOT_DIR, 'insider-history-end-360.png') });
        // ประวัติอยู่ที่เซิร์ฟเวอร์: เปิดแท็บใหม่ (อีกเครื่อง/ไม่มี sessionStorage เดิม) ก็ยังเห็นรอบที่จบ
        const fresh = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
        await fresh.addInitScript(() => { try { sessionStorage.insiderPromoSeen = '1'; localStorage.setItem('ig-firstplay-insider', '1'); } catch (e) {} });
        const freshPage = await fresh.newPage();
        await freshPage.goto(`${base}/game/${roomId}?playerId=${players[1].playerId}`, { waitUntil: 'domcontentloaded' });
        await freshPage.waitForSelector('#insHistBtn', { state: 'visible', timeout: 15000 });
        await delay(1500);
        await dismissPodium(freshPage);
        await checkHistory(freshPage, { button: '#insHistBtn', label: 'insider/end/new-tab', minRows: 4, require: [/รอบ 1/, new RegExp(SECRET), /ถาม 1 ข้อ/], assert });
        await fresh.close();

        console.log(`✅ Insider มือถือจอเดียวจบ ผ่าน ${checks} checks · ${shots.length} ภาพ → ${SHOT_DIR}`);
    } catch (error) {
        for (const p of players) {
            if (!p.page) continue;
            try { await p.page.screenshot({ path: path.join(SHOT_DIR, `fail-${p.tag}.png`), fullPage: true }); } catch (e) {}
        }
        console.error('❌', error.message, '\nภาพ →', SHOT_DIR);
        process.exitCode = 1;
    } finally {
        players.forEach(p => { try { p.socket.close(); } catch (e) {} });
        if (browser) await browser.close();
        await stopServer(server);
        restoreDataFiles(dataSnapshot);
    }
    process.exit(process.exitCode || 0);
})();

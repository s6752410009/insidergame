#!/usr/bin/env node
/**
 * ไพ่โกหกบนมือถือ (390×844): 4 คนเล่นผ่านหน้าเว็บจริงจนจบเกม แล้วเช็ก "จอเดียวจบ"
 *  - หน้าไม่เลื่อนขึ้นลง (scrollHeight <= innerHeight + 1) ทั้ง 390×844 และ 360×740
 *  - ไพ่ในมือ + ปุ่มลงไพ่ / โกหก! / ปุ่มหน้าจบ อยู่ในจอทั้งปุ่ม · ไม่เลื่อนแนวนอน · ไม่มี JS error
 *  - เก็บภาพ: ตาฉัน, ตาคนอื่น, หลังท้า (หงายไพ่), แผ่นบันทึก, หน้าจบ
 *
 * รัน: npm run smoke:liar:mobile   (ภาพอยู่ที่ LIAR_SHOT_DIR หรือโฟลเดอร์ชั่วคราว)
 */
require('./isolateTestData');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { randomUUID } = require('crypto');
const { io } = require('socket.io-client');
const { chromium } = require('playwright');
const { spawnServer, stopServer, snapshotDataFiles, restoreDataFiles, auditBoard } = require('./mobile-e2e-utils');

const SHOT_DIR = process.env.LIAR_SHOT_DIR || fs.mkdtempSync(path.join(os.tmpdir(), 'liar-mobile-'));
fs.mkdirSync(SHOT_DIR, { recursive: true });
const delay = ms => new Promise(r => setTimeout(r, ms));
let checks = 0;
function assert(c, m) { if (!c) throw new Error(m); checks += 1; }
// LIAR_FIT_SOFT=1: รายงานจุดที่ไม่พอดีจอแต่เล่นต่อจนจบ (ใช้ตอนไล่แก้ CSS)
const SOFT = process.env.LIAR_FIT_SOFT === '1';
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

function fitProbe(selectors) {
    const visible = el => { const cs = getComputedStyle(el); const r = el.getBoundingClientRect(); return cs.display !== 'none' && cs.visibility !== 'hidden' && r.width > 0 && r.height > 0; };
    const inView = el => { const r = el.getBoundingClientRect(); return r.top >= 0 && r.bottom <= window.innerHeight + 1; };
    const primary = selectors.flatMap(sel => Array.from(document.querySelectorAll(sel))).filter(visible);
    return {
        scroll: document.scrollingElement.scrollHeight - window.innerHeight,
        wide: document.documentElement.scrollWidth - window.innerWidth,
        hidden: primary.filter(el => !inView(el)).map(el => (el.id ? '#' + el.id : el.className) + ' ' + Math.round(el.getBoundingClientRect().top) + '..' + Math.round(el.getBoundingClientRect().bottom))
    };
}
const PRIMARY = ['#lrPlayBtn', '#lrChallengeBtn', '#myHand .lr-playing', '#lrBackLobbyBtn', '#lrRestartBtn', '#lrShareBtn', '#lrExitBtn', '#lrNowCopy'];

(async () => {
    const dataSnapshot = snapshotDataFiles();
    const server = await spawnServer({ MONGO_URL: '', MONGODB_URI: '', LIAR_AFK_MS: '600000', LIAR_PLAY_MS: '600000', LIAR_REACT_MS: '600000', FINISHED_RETURN_MS: '600000' });
    const base = server.baseUrl;
    let browser;
    try { browser = await chromium.launch({ headless: true }); } catch (error) { await delay(2000); browser = await chromium.launch({ headless: true }); }
    const players = [];
    const shots = [];
    try {
        for (let i = 0; i < 4; i += 1) {
            const socket = await connect(base);
            const playerId = randomUUID();
            socket.emit('initPlayer', playerId);
            players.push({ socket, playerId, tag: 'p' + (i + 1) + (i === 0 ? '-host' : '') });
        }
        await delay(400);
        const created = await emitAck(players[0].socket, 'createRoom', { playerId: players[0].playerId, name: 'วงไพ่โกหก', gameMode: 'liar', maxPlayers: 6 });
        assert(created?.success, 'createRoom failed');
        const roomId = created.roomId;
        players[0].socket.emit('setRoom', { roomId, playerId: players[0].playerId });
        for (const p of players.slice(1)) {
            assert((await emitAck(p.socket, 'joinRoom', { roomId, playerId: p.playerId }))?.success, 'join failed');
            p.socket.emit('setRoom', { roomId, playerId: p.playerId });
        }
        await delay(500);
        assert((await emitAck(players[0].socket, 'startGameFromLobby', { roomId }))?.success, 'start failed');
        for (const p of players) {
            p.socket.close();
            const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true, reducedMotion: 'reduce' });
            await ctx.addInitScript(() => { try { sessionStorage.insiderPromoSeen = '1'; localStorage.setItem('ig-firstplay-liar', '1'); } catch (e) {} });
            const page = await ctx.newPage();
            p.errors = [];
            page.on('pageerror', e => p.errors.push('pageerror: ' + e.message));
            page.on('console', m => { if (m.type() === 'error' && !IGNORE.test(m.text())) p.errors.push('console: ' + m.text().slice(0, 160)); });
            await page.goto(`${base}/game/${roomId}?playerId=${p.playerId}`, { waitUntil: 'domcontentloaded' });
            p.page = page;
        }
        for (const p of players) await p.page.waitForSelector('#myHand .lr-playing', { timeout: 15000 });
        await delay(1200);

        async function fit(p, label) {
            for (const size of [{ width: 360, height: 740 }, { width: 390, height: 844 }]) {
                await p.page.setViewportSize(size);
                await delay(150);
                const f = await p.page.evaluate(fitProbe, PRIMARY);
                fitAssert(f.scroll <= 1, `${label}/${p.tag} ${size.width}×${size.height}: หน้าต้องไม่เลื่อนขึ้นลง (เกิน ${f.scroll}px)`);
                fitAssert(f.wide <= 1, `${label}/${p.tag} ${size.width}×${size.height}: หน้าเลื่อนแนวนอน (${f.wide}px)`);
                fitAssert(f.hidden.length === 0, `${label}/${p.tag} ${size.width}×${size.height}: ปุ่ม/ไพ่ต้องอยู่ในจอ ${f.hidden.join(', ')}`);
            }
            // ไม่มีกติกาตั้งบนบอร์ด (text node <= 60 ตัว) + มีปุ่มปิดเสียง
            await auditBoard(p.page, `${label}/${p.tag}`, { sound: '#lrSoundBtn' });
            assert(p.errors.length === 0, `${label}/${p.tag}: ${p.errors.join(' | ')}`);
        }
        async function snapAll(label) {
            await delay(350);
            for (const p of players) {
                await fit(p, label);
                const file = path.join(SHOT_DIR, `${label}-${p.tag}-390.png`);
                await p.page.screenshot({ path: file, fullPage: true });
                shots.push(file);
            }
        }
        const actor = async () => {
            for (const p of players) if (await p.page.$('#lrPlayBtn, #lrChallengeBtn')) return p;
            return null;
        };

        // ---------- ตาแรก: คนลงไพ่ + คนดู
        await snapAll('01-first-turn');

        // ---------- เล่นจนจบ: ลงไพ่ 1 ใบ / ท้าทุก ๆ ตาที่ 2
        let turns = 0;
        let challengeShot = false;
        let logShot = false;
        const until = Date.now() + 150000;
        while (Date.now() < until) {
            if (await players[0].page.$('.lr-standings li')) break;
            const p = await actor();
            if (!p) { await delay(250); continue; }
            turns += 1;
            if (turns % 3 === 0) await fit(p, `turn${turns}`);
            const challenge = await p.page.$('#lrChallengeBtn:not([disabled])');
            if (challenge && (turns % 2 === 0 || !(await p.page.$('#lrPlayBtn:not([disabled])')))) {
                await challenge.click();
                if (!challengeShot) {
                    challengeShot = true;
                    await delay(1500);
                    await snapAll('02-after-challenge');
                }
            } else {
                const play = await p.page.$('#lrPlayBtn:not([disabled])');
                if (play) await play.click();
                else {
                    const card = await p.page.$('#myHand .lr-playing');
                    if (card) await card.click();
                }
            }
            if (!logShot && turns === 4) {
                logShot = true;
                const watcher = players.find(x => x !== p);
                // ประวัติ 🕘: แถวภาพ (อวาตาร์ + ไอคอน + ไพ่จิ๋วที่หงายแล้ว) · ไม่มีประโยค · หน้าไม่เลื่อน
                // ไพ่ที่ลงคว่ำห้ามโผล่หน้าไพ่ (แสดงเป็นหลังไพ่ + คำอ้าง) — ทุกคนในโต๊ะ ทั้ง 390 และ 360
                const hiddenCards = { forbidSel: ['[data-kind="play"] .hs-card-mini'] };
                for (const viewer of players) {
                    await require('./history-sheet-check')(viewer.page, { button: '#lrLogBtn', label: 'liar/' + viewer.tag, minRows: 3, require: [/รอบ \d/, /บอก/], ...hiddenCards, shot: viewer === watcher ? path.join(process.env.HISTORY_SHOT_DIR || SHOT_DIR, 'liar-history-' + viewer.tag + '-390.png') : null, assert });
                }
                // หัวรอบต้องอยู่เหนือแถวของรอบตัวเอง: คำอ้างในกลุ่มต้องตรงกับไพ่บนโต๊ะของรอบนั้น
                await watcher.page.click('#lrLogBtn');
                await watcher.page.waitForSelector('.hs:not([hidden]) .hs-card');
                const grouping = await watcher.page.evaluate(() => {
                    let rank = null; let ok = 0; const bad = [];
                    document.querySelectorAll('.hs:not([hidden]) .hs-body > *').forEach(el => {
                        if (el.classList.contains('hs-sep')) { rank = el.querySelector('.hs-card-mini')?.textContent || null; return; }
                        if (el.dataset.kind !== 'play' || !rank) return;
                        if (el.querySelector('.hs-tag').textContent.includes(rank)) ok += 1; else bad.push(rank + ' ≠ ' + el.querySelector('.hs-tag').textContent);
                    });
                    return { ok, bad };
                });
                await watcher.page.keyboard.press('Escape');
                assert(grouping.ok >= 1 && !grouping.bad.length, 'liar: แถวลงไพ่อยู่ใต้หัวรอบผิดรอบ ' + JSON.stringify(grouping));
                await watcher.page.setViewportSize({ width: 360, height: 740 });
                await delay(200);
                await require('./history-sheet-check')(watcher.page, { button: '#lrLogBtn', label: 'liar/360/' + watcher.tag, minRows: 3, ...hiddenCards, shot: path.join(process.env.HISTORY_SHOT_DIR || SHOT_DIR, 'liar-history-' + watcher.tag + '-360.png'), assert });
                await require('./history-sheet-check').checkFit(watcher.page, { bar: '.lr-meta', label: 'liar/360/' + watcher.tag, assert });
                await watcher.page.setViewportSize({ width: 390, height: 844 });
            }
            await delay(500);
        }
        for (const p of players) await p.page.waitForSelector('.lr-standings li', { timeout: 20000 });
        await delay(1200);
        await snapAll('04-finished');

        console.log(`✅ ไพ่โกหกมือถือจอเดียวจบ ผ่าน ${checks} checks · ${turns} ตา · ${shots.length} ภาพ → ${SHOT_DIR}`);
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

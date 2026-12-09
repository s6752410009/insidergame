#!/usr/bin/env node
'use strict';
/**
 * โต๊ะเต๋า (ไฮโล + น้ำเต้าปูปลา) — กระดานมือถือจอเดียว เล่นจริงผ่าน UI กับบอท 3 ตัวจนจบ 10 รอบ ทั้งสองแบบ
 *  ลงชิป (แตะช่องด้วยชิปที่เลือก → กองชิปบนช่องขึ้น) → /m (พิมพ์ในแชท) บังคับตอง → ✔ → ฝาสั่น → เปิดฝา
 *  → ป้าย "ตอง!" → ชิปบิน + ยอดเปลี่ยน (+/−) → … → โพเดียมเรียงกำไร
 * ทุกเฟสที่ 390×844 และ 360×740: หน้าไม่เลื่อน · dock อยู่ในจอครบ · ไม่มีข้อความยาวเกิน 60 ตัวอักษร
 *  · ไม่มีอะไรล้นแนวนอน · ไม่มี console error
 * ภาพหน้าจอ → DICE_SCREENS_DIR · หรือ TEST_ARTIFACT_DIR/dice-mobile · ค่าเริ่ม .superpowers/sdd/2026-12-08-dice-table/task-3-screens
 *
 * รัน: npm run smoke:dice:mobile
 */
const fs = require('fs');
const path = require('path');
const { randomUUID } = require('crypto');
const { chromium } = require('playwright');
const {
    assert,
    attachStateEvent,
    bindRoom,
    closeSessions,
    connectClient,
    createClient,
    createMobilePage,
    delay,
    emitAck,
    spawnServer,
    stopServer,
    waitState
} = require('./mobile-e2e-utils');

const ROOT = path.join(__dirname, '..');
const SHOTS = process.env.DICE_SCREENS_DIR || (process.env.TEST_ARTIFACT_DIR ? path.join(process.env.TEST_ARTIFACT_DIR, 'dice-mobile') : path.join(ROOT, '.superpowers/sdd/2026-12-08-dice-table/task-3-screens'));
const ENV = { DICE_BET_MS: '60000', DICE_ROLL_MS: '2500', DICE_PAYOUT_MS: '5200', DICE_BOT_DELAY_MS: '250' };
let checks = 0;
const shots = [];
function ok(cond, msg) { assert(cond, msg); checks += 1; }

function seedSiteAdmin(playerId) {
    const dir = process.env.GAME_DATA_DIR;
    fs.mkdirSync(dir, { recursive: true });
    const file = path.join(dir, 'players.json');
    let all = {};
    try { all = JSON.parse(fs.readFileSync(file, 'utf8')); } catch (error) { all = {}; }
    const now = new Date().toISOString();
    all[playerId] = { playerId, playerName: 'นัท', color: '#e53935', avatar: '😎', avatarFrame: 'none', isSiteAdmin: true, createdAt: now, lastSeen: now };
    fs.writeFileSync(file, JSON.stringify(all, null, 2));
}

async function shoot(page, name) {
    const file = path.join(SHOTS, name + '.png');
    await page.screenshot({ path: file, fullPage: false });
    shots.push(file);
}

/** กติกาจอเดียว + ไม่มีย่อหน้า */
async function assertScreen(page, tag) {
    const m = await page.evaluate(() => {
        const vw = window.innerWidth;
        const vh = window.innerHeight;
        const dock = document.getElementById('dtDock').getBoundingClientRect();
        const ready = document.getElementById('dtReadyBtn').getBoundingClientRect();
        const visible = node => {
            const elx = node.parentElement;
            if (!elx || elx.closest('#chatBox, script, style, [hidden]')) return false;
            if (!elx.getClientRects().length) return false;
            const cs = getComputedStyle(elx);
            return cs.visibility !== 'hidden' && cs.display !== 'none' && Number(cs.opacity) > 0;
        };
        const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
        const long = [];
        for (let n = walker.nextNode(); n; n = walker.nextNode()) {
            const t = n.textContent.replace(/\s+/g, ' ').trim();
            if (t.length > 60 && visible(n)) long.push(t.slice(0, 80));
        }
        const board = document.getElementById('dice-board');
        const wide = Array.from(board.querySelectorAll('*')).filter(x => {
            if (x.closest('[data-hscroll]')) return false;
            const r = x.getBoundingClientRect();
            return r.width > 0 && (r.right > vw + 1 || r.left < -1);
        }).map(x => x.className).slice(0, 4);
        return {
            overflowY: document.scrollingElement.scrollHeight - vh,
            overflowX: document.documentElement.scrollWidth - vw,
            dockIn: dock.top >= 0 && dock.bottom <= vh + 0.5 && dock.left >= -0.5 && dock.right <= vw + 0.5,
            readyIn: ready.top >= 0 && ready.bottom <= vh && ready.height >= 44,
            dockRect: [Math.round(dock.top), Math.round(dock.bottom), vh],
            long,
            wide,
            junk: (board.textContent.match(/undefined|NaN|\[object/) || [])[0] || ''
        };
    });
    ok(m.overflowY <= 1, `${tag}: page scrolls vertically by ${m.overflowY}px`);
    ok(m.overflowX <= 1, `${tag}: page scrolls horizontally by ${m.overflowX}px`);
    ok(m.dockIn, `${tag}: dock not fully visible ${JSON.stringify(m.dockRect)}`);
    ok(m.readyIn, `${tag}: primary button not fully visible / under 44px`);
    ok(m.long.length === 0, `${tag}: text node over 60 chars: ${m.long.join(' | ')}`);
    ok(m.wide.length === 0, `${tag}: elements wider than viewport: ${m.wide.join(', ')}`);
    ok(!m.junk, `${tag}: board shows "${m.junk}"`);
}

async function both(page, tag) {
    await shoot(page, tag + '-390x844');
    await assertScreen(page, tag + '-390');
    await page.setViewportSize({ width: 360, height: 740 });
    await delay(250);
    await shoot(page, tag + '-360x740');
    await assertScreen(page, tag + '-360');
    await page.setViewportSize({ width: 390, height: 844 });
    await delay(150);
}

const uiPhase = page => page.evaluate(() => document.getElementById('dice-board').dataset.phase);
async function waitUi(page, pred, arg, timeout = 30000) { await page.waitForFunction(pred, arg, { timeout }); }

async function tapSpot(page, spot, expectTotal) {
    await page.locator(`.dt-spot[data-spot="${spot}"]`).click();
    await waitUi(page, ([s, v]) => {
        const b = document.querySelector(`.dt-spot[data-spot="${s}"] .dt-stack`);
        return b && !b.hidden && b.querySelector('b').textContent.replace(/,/g, '') === String(v);
    }, [spot, expectTotal], 8000);
}

/** ประวัติผลทอย: แถบย้อนหลัง (≥2 ผลหลังเล่น 2 รอบ) + แตะเปิดแผ่น "ประวัติ" พร้อมสถิติ · หน้าไม่เลื่อน */
async function checkHistory(page, mode) {
    const n = await page.evaluate(() => document.querySelectorAll('#dtRoad .dt-road-i').length);
    ok(n >= 2, `${mode}: history strip shows >= 2 entries after 2 rounds (${n})`);
    ok(await page.evaluate(() => document.querySelector('#dtRoad .dt-road-i').classList.contains('is-new') && !!document.querySelector('#dtRoad .dt-road-ico svg')), `${mode}: newest entry ringed + history icon`);
    await both(page, `${mode}-12-history-strip`);
    await page.locator('#dtRoad').click();
    await waitUi(page, () => !document.getElementById('dtSheet').hidden && document.querySelector('.dt-hist-grid'));
    const sheet = await page.evaluate(m => ({
        cells: document.querySelectorAll('.dt-hist-cell').length,
        stats: m === 'hilo' ? document.querySelectorAll('.dt-hist-bar').length : 0,
        counts: document.querySelectorAll('.dt-hist-cnt').length
    }), mode);
    ok(sheet.cells >= 2 && sheet.counts === 6 && (mode !== 'hilo' || sheet.stats === 4), `${mode}: history sheet has grid + stats ${JSON.stringify(sheet)}`);
    await delay(450);
    await both(page, `${mode}-13-history-sheet`);
    await page.locator('.dt-sheet-scrim').click({ position: { x: 20, y: 20 } });
    await waitUi(page, () => document.getElementById('dtSheet').hidden);
    await assertScreen(page, `${mode}-history-closed`);
}

async function playVariant(server, browser, mode, adminId) {
    const label = mode;
    const client = attachStateEvent(createClient(server.baseUrl, label, 'dice_state'), 'dice_state');
    client.playerId = adminId;
    await connectClient(client);
    const created = await emitAck(client.socket, 'createRoom', { playerId: adminId, name: `Dice ${mode} ${Date.now()}`, gameMode: mode, maxPlayers: 10 });
    ok(created && created.success, `${mode}: create room ${JSON.stringify(created)}`);
    const roomId = created.roomId;
    bindRoom(client, roomId, 'dice_requestState');
    const bots = await emitAck(client.socket, 'dice_addBots', { roomId, count: 3 });
    ok(bots && bots.success && bots.added === 3, `${mode}: add 3 bots ${JSON.stringify(bots)}`);
    const started = await emitAck(client.socket, 'startGameFromLobby', { roomId }, 30000);
    ok(started && started.success, `${mode}: start ${JSON.stringify(started)}`);
    await delay(400);
    bindRoom(client, roomId, 'dice_requestState');
    await waitState(client, roomId, st => st.status === 'playing' && st.phase === 'bet', 30000);

    const session = await createMobilePage(browser, server.baseUrl, roomId, client, '#dice-board');
    const { page } = session;
    await waitUi(page, () => document.getElementById('dice-board').dataset.phase === 'bet' && document.querySelectorAll('.dt-spot').length > 0);
    ok(await page.locator('.dt-spot').count() === (mode === 'hilo' ? 25 : 6), `${mode}: every spot on the mat`);
    await page.evaluate(() => document.fonts && document.fonts.ready);
    await delay(400);
    await both(page, `${mode}-01-bet-empty`);

    // ลงชิป: เลือกชิป 50 แตะช่องสองครั้ง → กองชิปบนช่องเป็น 100 · ยอดในกระเป๋าลดตาม
    const bigSpot = mode === 'hilo' ? 'anyTriple' : 'crab';
    const sideSpot = mode === 'hilo' ? 'low' : 'fish';
    await page.locator('.dt-chip[data-chip="50"]').click();
    ok(await page.evaluate(() => window.__dice.chip()) === 50, `${mode}: chip 50 selected`);
    await tapSpot(page, bigSpot, 50);
    await tapSpot(page, bigSpot, 100);
    await page.locator('.dt-chip[data-chip="10"]').click();
    await tapSpot(page, sideSpot, 10);
    await waitUi(page, () => document.getElementById('dtBalance').textContent.replace(/,/g, '') === '890');
    ok(true, `${mode}: balance shows 890 after 110 on the mat`);
    await both(page, `${mode}-02-bet-placed`);

    // ช่องเกินเพดาน: ชิป 500 บนช่องที่มี 100 แล้ว → ปฏิเสธที่ client (กองเดิม)
    await page.locator('.dt-chip[data-chip="500"]').click();
    await page.locator(`.dt-spot[data-spot="${bigSpot}"]`).click();
    await delay(300);
    ok(await page.evaluate(s => document.querySelector(`.dt-spot[data-spot="${s}"] .dt-stack b`).textContent, bigSpot) === '100', `${mode}: over-max tap does not change the stack`);
    await page.locator('.dt-chip[data-chip="10"]').click();

    // ตารางจ่าย + อันดับ (แผ่นล่าง)
    await page.locator('#dtHelpBtn').click();
    await waitUi(page, () => !document.getElementById('dtSheet').hidden);
    await assertScreen(page, `${mode}-help`);
    await shoot(page, `${mode}-03-help-390x844`);
    await page.locator('.dt-sheet-x').click();
    await page.locator('#dtRankBtn').click();
    await waitUi(page, () => !document.getElementById('dtSheet').hidden);
    await shoot(page, `${mode}-04-rank-390x844`);
    await page.locator('.dt-sheet-x').click();

    // /m: พิมพ์ในแชท → แผง (เลือกเป้า + หมวดพับได้) → บังคับตอง
    await page.locator('#toggleChat').click();
    await page.locator('#chatInput').fill('/m');
    await page.locator('#sendChat').click();
    await waitUi(page, () => !document.getElementById('dtDebug').hidden);
    await waitUi(page, () => /สุ่มปกติ|ตั้งไว้/.test(document.getElementById('dtDbgNext').textContent));
    const tripleFace = mode === 'hilo' ? 6 : 2;
    for (let k = 0; k < 3; k += 1) await page.locator(`.dt-dbg-face[data-die="${k}"][data-face="${tripleFace}"]`).click();
    await page.locator('[data-dbg="nextRoll"]').click();
    await waitUi(page, () => /✓/.test(document.getElementById('dtDbgStatus').textContent));
    await waitUi(page, () => /ตั้งไว้/.test(document.getElementById('dtDbgNext').textContent));
    ok(true, `${mode}: /m forced the next roll`);
    await shoot(page, `${mode}-05-debug-panel-390x844`);
    await page.setViewportSize({ width: 360, height: 740 });
    await delay(200);
    await shoot(page, `${mode}-05-debug-panel-360x740`);
    const dbgBottom = await page.evaluate(() => document.getElementById('dtDebug').getBoundingClientRect().bottom);
    ok(dbgBottom <= 740 * 0.66, `${mode}: /m panel leaves the lower board usable at 360×740 (bottom ${Math.round(dbgBottom)})`);
    await page.locator('#dtDebugToggle').click();
    await waitUi(page, () => document.getElementById('dtDebug').classList.contains('is-min'));
    const minH = await page.evaluate(() => document.getElementById('dtDebug').getBoundingClientRect().height);
    ok(minH <= 70, `${mode}: /m panel minimises to a small bar (${Math.round(minH)}px)`);
    await page.locator('#dtDebugToggle').click();
    await waitUi(page, () => !document.getElementById('dtDebug').classList.contains('is-min'));
    await page.setViewportSize({ width: 390, height: 844 });
    await page.locator('#dtDebugClose').click();

    // ✔ → เขย่า (ฝาสั่น ไม่มีเต๋าใน state)
    await page.locator('#dtReadyBtn').click();
    await waitUi(page, () => document.getElementById('dice-board').dataset.phase === 'roll' && document.getElementById('dice-board').dataset.lid === 'shake');
    ok(await page.evaluate(() => window.__dice.state().dice === null), `${mode}: dice hidden while shaking`);
    await delay(500);
    await assertScreen(page, `${mode}-roll`);
    await shoot(page, `${mode}-06-roll-shake-390x844`);

    // เปิดฝา → ป้ายตอง → ชิปบิน → ยอด +
    await waitUi(page, () => !!document.querySelector('.dt-fx .dt-ribbon'), null, 15000);
    await delay(330);
    await shoot(page, `${mode}-07-triple-banner-390x844`);
    ok(await page.evaluate(() => /ตอง/.test(document.querySelector('.dt-fx .dt-ribbon').textContent)), `${mode}: triple banner`);
    await waitUi(page, () => document.getElementById('dtDelta').classList.contains('is-on'), null, 15000);
    const delta = await page.evaluate(() => document.getElementById('dtDelta').textContent);
    ok(/^\+/.test(delta), `${mode}: payout delta animates with a plus (${delta})`);
    const winSpot = await page.evaluate(s => document.querySelector(`.dt-spot[data-spot="${s}"]`).classList.contains('is-win'), bigSpot);
    ok(winSpot, `${mode}: winning spot glows`);
    await delay(200);
    await both(page, `${mode}-08-payout-win`);

    // รอบที่เหลือ: แตะหนึ่งช่องแล้ว ✔ — จนจบ · เก็บภาพรอบที่เสีย (ยอด −) หนึ่งครั้ง
    let shotLoss = false;
    let lastRound = 1;
    const until = Date.now() + 160000;
    while (Date.now() < until) {
        const st = await page.evaluate(() => { const s = window.__dice.state(); return s && { phase: s.phase, round: s.round, ready: s.self && s.self.ready, chips: s.self && s.self.chips, canRebuy: s.availableActions && s.availableActions.canRebuy }; });
        if (st.phase === 'finished') break;
        if (st.phase === 'bet' && !st.ready && (await uiPhase(page)) === 'bet') {
            if (st.round !== lastRound) {
                lastRound = st.round;
                if (st.canRebuy) { await page.locator('#dtReadyBtn').click(); await delay(300); continue; }
                const spot = mode === 'hilo' ? ['high', 'single3', 'pair25', 'eleven', 'low'][st.round % 5] : ['gourd', 'tiger', 'prawn', 'chicken'][st.round % 4];
                if (st.chips >= 10) {
                    const before = await page.evaluate(s => { const st = document.querySelector(`.dt-spot[data-spot="${s}"] .dt-stack`); return st && !st.hidden ? Number(st.querySelector('b').textContent.replace(/,/g, '')) : 0; }, spot);
                    await tapSpot(page, spot, before + 10);
                }
                if (st.round === 2) await both(page, `${mode}-09-round2-bet`);
                if (st.round === 3) await checkHistory(page, mode);
            }
            await page.locator('#dtReadyBtn').click().catch(() => {});
            await delay(200);
            continue;
        }
        if (!shotLoss && (await uiPhase(page)) === 'payout') {
            const d = await page.evaluate(() => document.getElementById('dtDelta').classList.contains('is-on') ? document.getElementById('dtDelta').textContent : '');
            if (/^−/.test(d)) { shotLoss = true; await shoot(page, `${mode}-10-payout-loss-390x844`); }
        }
        await delay(150);
    }
    await waitUi(page, () => !document.getElementById('dtEnd').hidden, null, 20000);
    await delay(900);
    const end = await page.evaluate(() => ({
        pods: document.querySelectorAll('.dt-pod:not(.is-empty)').length,
        nets: Array.from(document.querySelectorAll('.dt-pod .dt-net')).map(n => n.textContent),
        title: document.querySelector('.dt-end-title').textContent,
        back: !!document.getElementById('dtBackBtn'),
        again: !!document.getElementById('dtAgainBtn')
    }));
    ok(end.pods === 3 && end.nets.every(t => /^[+−±]/.test(t)), `${mode}: podium shows net profit for top 3 ${JSON.stringify(end)}`);
    ok(end.back && end.again, `${mode}: host sees เล่นอีก + กลับห้อง`);
    const fin = await page.evaluate(() => window.__dice.state());
    ok(fin.round === 10 && fin.standings.length === 4, `${mode}: finished after 10 rounds`);
    await shoot(page, `${mode}-11-podium-390x844`);
    await page.setViewportSize({ width: 360, height: 740 });
    await delay(250);
    await shoot(page, `${mode}-11-podium-360x740`);
    ok(session.errors.length === 0, `${mode}: console errors ${session.errors.join(' | ')}`);
    await closeSessions([session]);
    client.socket.close();
    console.log(`  ✓ ${mode}: เล่นจนจบ 10 รอบผ่าน UI (390×844 + 360×740)`);
}

async function main() {
    fs.mkdirSync(SHOTS, { recursive: true });
    const adminId = randomUUID();
    seedSiteAdmin(adminId);
    let server;
    let browser;
    try {
        server = await spawnServer(ENV);
        browser = await chromium.launch();
        for (const mode of (process.env.DICE_MODES || 'hilo,fishprawncrab').split(',')) await playVariant(server, browser, mode, adminId);
    } catch (error) {
        if (server) console.error(server.output().slice(-2500));
        throw error;
    } finally {
        if (browser) await browser.close();
        await stopServer(server);
    }
    console.log(`browser-dice-mobile: ผ่าน ${checks} ข้อ · ภาพ ${shots.length} รูปที่ ${SHOTS}`);
}

main().then(() => process.exit(0)).catch(error => { console.error(error); process.exit(1); });

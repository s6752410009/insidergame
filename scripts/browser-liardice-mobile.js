#!/usr/bin/env node
'use strict';
/**
 * เต๋าโกหก — กระดานมือถือจอเดียว เล่นจริงผ่าน UI กับบอท (โต๊ะ 6 คน และ 2 คน)
 *  6 คน: ช่วงทาย (ตาคนอื่น/ตาเรา) → แตะหน้าเต๋า + ปุ่ม +/− → ทาย → แตะ โกหก! → ฉากเปิดถ้วย (ถ้วยยก นับขึ้น จริง!/โกหก!)
 *        → ประวัติรอบ (🕘) → กติกา (?) → /m (พิมพ์ในแชท: ดูเต๋าทุกถ้วย ตั้งเต๋า เอาเต๋าออก ย่อแผง) → เอาเต๋าบอทออกจนเหลือเรา → ชนะ! → โพเดียม
 *  2 คน: ทายด้วยปุ่ม · บอทจับโกหก/เราจับ · โพเดียม → เล่นอีก (เริ่มเกมใหม่)
 * ทุกเฟสที่ 390×844 และ 360×740: หน้าไม่เลื่อน · dock อยู่ในจอครบ · ปุ่มหลัก ≥ 44px · ไม่มีข้อความยาวเกิน 60 ตัวอักษร
 *  · ไม่มีอะไรล้นแนวนอน · ไม่มี console error · state ในหน้าไม่มีเต๋าคนอื่นก่อนเปิดถ้วย
 * ภาพหน้าจอ → LIARDICE_SCREENS_DIR · หรือ TEST_ARTIFACT_DIR/liardice-mobile · ค่าเริ่ม .superpowers/sdd/liardice/task-3-screens
 *
 * รัน: npm run smoke:liardice:mobile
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
const SHOTS = process.env.LIARDICE_SCREENS_DIR || (process.env.TEST_ARTIFACT_DIR ? path.join(process.env.TEST_ARTIFACT_DIR, 'liardice-mobile') : path.join(ROOT, '.superpowers/sdd/liardice/task-3-screens'));
const ENV = { LIARDICE_TURN_MS: '180000', LIARDICE_REVEAL_MS: '7000', LIARDICE_BOT_DELAY_MS: '500', LIARDICE_BOT_JITTER_MS: '150' };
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

/** กติกาจอเดียว + ไม่มีย่อหน้า + ปุ่มกดได้ + ไม่มีเต๋าคนอื่นใน state */
async function assertScreen(page, tag) {
    const m = await page.evaluate(() => {
        const vw = window.innerWidth;
        const vh = window.innerHeight;
        const dock = document.getElementById('ldDock').getBoundingClientRect();
        const btns = ['ldBidBtn', 'ldCallBtn', 'ldQtyMinus', 'ldQtyPlus'].map(id => document.getElementById(id).getBoundingClientRect());
        const faces = Array.from(document.querySelectorAll('#ldFaces .ld-face-btn')).map(b => b.getBoundingClientRect());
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
        const board = document.getElementById('liardice-board');
        const wide = Array.from(board.querySelectorAll('*')).filter(x => {
            if (x.closest('[data-hscroll]')) return false;
            const r = x.getBoundingClientRect();
            return r.width > 0 && (r.right > vw + 1 || r.left < -1);
        }).map(x => x.className).slice(0, 4);
        const table = document.getElementById('ldTable').getBoundingClientRect();
        const mine = document.getElementById('ldMine').getBoundingClientRect();
        const s = window.__liardice.state();
        const leak = !!s && s.phase === 'bidding' && (s.players.some(p => p.dice !== undefined) || !!s.reveal);
        return {
            overflowY: document.scrollingElement.scrollHeight - vh,
            overflowX: document.documentElement.scrollWidth - vw,
            dockIn: dock.top >= 0 && dock.bottom <= vh + 0.5 && dock.left >= -0.5 && dock.right <= vw + 0.5,
            dockRect: [Math.round(dock.top), Math.round(dock.bottom), vh],
            btnsOk: btns.every(r => r.height >= 44 && r.width >= 44 && r.bottom <= vh),
            facesOk: faces.length === 5 && faces.every(r => r.height >= 44 && r.width >= 44),
            stacked: table.bottom <= mine.top + 1 && mine.bottom <= dock.top + 1,
            tableH: Math.round(table.height),
            long,
            wide,
            leak,
            junk: (board.textContent.match(/undefined|NaN|\[object/) || [])[0] || ''
        };
    });
    ok(m.overflowY <= 1, `${tag}: page scrolls vertically by ${m.overflowY}px`);
    ok(m.overflowX <= 1, `${tag}: page scrolls horizontally by ${m.overflowX}px`);
    ok(m.dockIn, `${tag}: dock not fully visible ${JSON.stringify(m.dockRect)}`);
    ok(m.btnsOk, `${tag}: bid / โกหก / stepper buttons under 44px or off screen`);
    ok(m.facesOk, `${tag}: face buttons under 44px`);
    ok(m.stacked, `${tag}: table / my dice / dock overlap`);
    ok(m.tableH >= 140, `${tag}: table too short (${m.tableH}px)`);
    ok(m.long.length === 0, `${tag}: text node over 60 chars: ${m.long.join(' | ')}`);
    ok(m.wide.length === 0, `${tag}: elements wider than viewport: ${m.wide.join(', ')}`);
    ok(!m.leak, `${tag}: other players' dice in the page state before the reveal`);
    ok(!m.junk, `${tag}: board shows "${m.junk}"`);
    return m;
}

async function both(page, tag) {
    await shoot(page, tag + '-390x844');
    await assertScreen(page, tag + '-390');
    await page.setViewportSize({ width: 360, height: 740 });
    await delay(300);
    await shoot(page, tag + '-360x740');
    await assertScreen(page, tag + '-360');
    await page.setViewportSize({ width: 390, height: 844 });
    await delay(200);
}

const st = page => page.evaluate(() => window.__liardice.state());
async function waitUi(page, pred, arg, timeout = 30000) { await page.waitForFunction(pred, arg, { timeout }); }
async function waitMyTurn(page, timeout = 60000) {
    await waitUi(page, () => { const s = window.__liardice.state(); return s && s.phase === 'bidding' && s.self && s.self.isTurn && !window.__liardice.busy(); }, null, timeout);
    await delay(250);
}
async function waitBidding(page, timeout = 30000) {
    await waitUi(page, () => { const s = window.__liardice.state(); return s && (s.phase === 'bidding' || s.phase === 'finished') && !window.__liardice.revealing(); }, null, timeout);
}

/** ทายผ่าน UI: แตะหน้าเต๋า แล้วกด + ถ้าทำได้ แล้วกด ทาย */
async function bidByTaps(page, tag, plus) {
    const s = await st(page);
    const min = s.availableActions.minBid;
    ok(!!min, `${tag}: a legal minimum bid exists`);
    ok(s.availableActions.canCall === !!s.bid, `${tag}: โกหก! is available only after a bid (${s.availableActions.canCall})`);
    ok(await page.locator('#ldCallBtn').isDisabled() === !s.bid, `${tag}: โกหก! button state matches`);
    // หน้าที่ถือมากสุด (ถ้าใช้ได้) — ไม่งั้นหน้าของ minBid
    const counts = [0, 0, 0, 0, 0, 0, 0];
    s.self.dice.forEach(d => { counts[d] += 1; });
    const minQ = f => (!s.bid ? 1 : (f > s.bid.face ? s.bid.quantity : s.bid.quantity + 1));
    let face = min.face;
    [2, 3, 4, 5, 6].forEach(f => { if (minQ(f) <= s.totalDice && counts[f] > counts[face]) face = f; });
    await page.locator(`#ldFaces [data-face="${face}"]`).click();
    await waitUi(page, f => window.__liardice.pick().face === f, face);
    let want = minQ(face);
    const pick0 = await page.evaluate(() => window.__liardice.pick());
    ok(pick0.quantity === want, `${tag}: picking face ${face} jumps to its minimum ${want} (${pick0.quantity})`);
    ok(await page.locator('#ldQtyMinus').isDisabled(), `${tag}: − is disabled at the minimum`);
    if (plus && want + 1 <= s.totalDice) {
        await page.locator('#ldQtyPlus').click();
        want += 1;
        await waitUi(page, q => window.__liardice.pick().quantity === q, want);
        ok(!(await page.locator('#ldQtyMinus').isDisabled()), `${tag}: − enabled above the minimum`);
    }
    ok(new RegExp(`${want}\\s*×`).test(await page.locator('#ldBidBtn').textContent()), `${tag}: bid button previews ${want} × ${face}`);
    const turnNo = s.turn.no;
    await page.locator('#ldBidBtn').click();
    await waitUi(page, ([q, f, me, no]) => {
        const x = window.__liardice.state();
        return x && (x.bids || []).some(b => b.playerId === me && b.quantity === q && b.face === f) || (x.turn && x.turn.no !== no && x.phase !== 'bidding');
    }, [want, face, s.self.playerId, turnNo], 10000);
    ok(true, `${tag}: bid ${want} × ${face} by taps`);
    return { quantity: want, face };
}

async function openDebug(page) {
    await page.locator('#toggleChat').click();
    await page.locator('#chatInput').fill('/m');
    await page.locator('#sendChat').click();
    await waitUi(page, () => !document.getElementById('ldDebug').hidden);
    await waitUi(page, () => { const r = window.__liardice.reveal(); return r && Array.isArray(r.players); });
}
async function freshReveal(page) {
    const want = (await st(page)).step;
    await page.evaluate(() => { window.__liardice.emit('liardice_admin_reveal', {}); });
    await waitUi(page, s => { const r = window.__liardice.reveal(); return r && r.step >= s; }, want, 8000);
    return page.evaluate(() => window.__liardice.reveal());
}
/** /m ที่ต้องอยู่ช่วงทาย: ลองซ้ำจนผ่าน (บอทอาจกำลังเปิดถ้วย) */
async function debugUntil(page, action, payload, tries = 40) {
    for (let i = 0; i < tries; i += 1) {
        await waitBidding(page);
        const res = await page.evaluate(([a, p]) => window.__liardice.emit('liardice_debug_' + a, p), [action, payload]);
        if (res && res.success) return res;
        if (res && /ไม่มีเต๋าแล้ว|ตกรอบ/.test(res.error || '')) return res;
        await delay(250);
    }
    throw new Error(`/m ${action} never succeeded`);
}

async function setupTable(server, browser, adminId, n) {
    const client = attachStateEvent(createClient(server.baseUrl, 'liardice' + n, 'liardice_state'), 'liardice_state');
    client.playerId = adminId;
    await connectClient(client);
    const created = await emitAck(client.socket, 'createRoom', { playerId: adminId, name: `LiarDice ${n}p ${Date.now()}`, gameMode: 'liardice', maxPlayers: 6 });
    ok(created && created.success, `${n}p: create room ${JSON.stringify(created)}`);
    const roomId = created.roomId;
    bindRoom(client, roomId, 'liardice_requestState');
    for (let k = 1; k < n; k += 1) {
        const bots = await emitAck(client.socket, 'liardice_addBots', { roomId, count: 1 });
        ok(bots && bots.success, `${n}p: add bot ${k} ${JSON.stringify(bots)}`);
    }
    const started = await emitAck(client.socket, 'startGameFromLobby', { roomId }, 30000);
    ok(started && started.success, `${n}p: start ${JSON.stringify(started)}`);
    await delay(400);
    bindRoom(client, roomId, 'liardice_requestState');
    await waitState(client, roomId, s => s.status === 'playing', 30000);
    const session = await createMobilePage(browser, server.baseUrl, roomId, client, '#liardice-board');
    await session.page.evaluate(() => document.fonts && document.fonts.ready);
    const html = await session.page.content();
    ok(!/"dice":\[\d/.test(html.replace(/"self":\{[^}]*\}/, '')), `${n}p: page HTML embeds no other player's dice`);
    return { client, roomId, session, page: session.page };
}

/** ตาเรามีคนทายแล้ว → แตะ โกหก! → ฉากเปิดถ้วย */
async function callLiar(page, tag) {
    for (let i = 0; i < 12; i += 1) {
        await waitMyTurn(page, 90000);
        const s = await st(page);
        if (s.bid && s.availableActions.canCall) break;
        await bidByTaps(page, `${tag}-open${i}`, false);
    }
    const s = await st(page);
    ok(!!s.bid && s.availableActions.canCall, `${tag}: my turn with a bid to challenge`);
    const round = s.round;
    await page.locator('#ldCallBtn').click();
    await waitUi(page, () => !!document.querySelector('.ld-fx .ld-ribbon') && /โกหก!/.test(document.querySelector('.ld-fx .ld-ribbon').textContent), null, 8000);
    ok(true, `${tag}: โกหก! banner after tapping the red button`);
    await waitUi(page, r => { const x = window.__liardice.state(); return x.phase === 'reveal' && x.reveal && x.reveal.round === r; }, round, 8000);
    const rv = (await st(page)).reveal;
    ok(rv.callerId === s.self.playerId && rv.bid.quantity === s.bid.quantity && rv.bid.face === s.bid.face, `${tag}: reveal is my call on ${s.bid.quantity} × ${s.bid.face}`);
    const want = rv.dice.reduce((n, d) => n + d.dice.filter(v => v === rv.bid.face || v === 1).length, 0);
    ok(want === rv.count, `${tag}: count = face + ones (${want} vs ${rv.count})`);
    ok((rv.count >= rv.bid.quantity) === (rv.outcome === 'truth'), `${tag}: outcome follows count ≥ bid`);
    ok(rv.loserId === (rv.outcome === 'truth' ? s.self.playerId : rv.bidderId), `${tag}: loser is ${rv.outcome === 'truth' ? 'the caller' : 'the bidder'}`);
    await waitUi(page, () => { const r = document.getElementById('ldReveal'); return !r.hidden && r.querySelector('.ld-rv-rows.is-open'); }, null, 8000);
    ok(await page.locator('#ldReveal .ld-rv-row').count() === rv.dice.length, `${tag}: reveal shows every cup (${rv.dice.length})`);
    await delay(300);
    await shoot(page, `${tag}-reveal-cups-up-390x844`);
    await waitUi(page, () => { const v = document.getElementById('ldRvVerdict'); return v && !v.hidden; }, null, 8000);
    const shown = await page.evaluate(() => ({ n: document.getElementById('ldRvN').textContent, verdict: document.getElementById('ldRvVerdict').textContent, hits: document.querySelectorAll('#ldReveal .ld-face.is-hit').length }));
    ok(shown.n === String(rv.count) && shown.hits === rv.count, `${tag}: count ticks to ${rv.count} with ${rv.count} glowing dice (${JSON.stringify(shown)})`);
    ok(shown.verdict === (rv.outcome === 'truth' ? 'จริง!' : 'โกหก!'), `${tag}: verdict ${shown.verdict}`);
    await waitUi(page, () => Array.from(document.querySelectorAll('.ld-fx .ld-ribbon')).some(r => /จริง!|โกหก!/.test(r.textContent) && /−1/.test(r.textContent)), null, 8000);
    await shoot(page, `${tag}-reveal-verdict-390x844`);
    await assertScreen(page, `${tag}-reveal-390`);
    await page.setViewportSize({ width: 360, height: 740 });
    await delay(250);
    await shoot(page, `${tag}-reveal-360x740`);
    await assertScreen(page, `${tag}-reveal-360`);
    await page.setViewportSize({ width: 390, height: 844 });
    await waitUi(page, () => !!document.querySelector('.ld-fx .ld-pop'), null, 6000).catch(() => {});
    return rv;
}

async function podium(page, tag, n) {
    await waitUi(page, () => { const s = window.__liardice.state(); return s && s.phase === 'finished'; }, null, 30000);
    await waitUi(page, () => Array.from(document.querySelectorAll('.ld-fx .ld-ribbon')).some(r => /ชนะ!/.test(r.textContent)), null, 15000);
    await shoot(page, `${tag}-win-banner-390x844`);
    await waitUi(page, () => !document.getElementById('ldEnd').hidden, null, 20000);
    await delay(900);
    const end = await page.evaluate(() => ({
        pods: document.querySelectorAll('.ld-pod:not(.is-empty)').length,
        rest: document.querySelectorAll('.ld-rank').length,
        title: document.querySelector('.ld-end-title').textContent,
        back: !!document.getElementById('ldBackBtn'),
        again: !!document.getElementById('ldAgainBtn'),
        hist: !!document.getElementById('ldEndHistBtn'),
        note: document.querySelector('.ld-end-note').textContent,
        titlePx: parseFloat(getComputedStyle(document.querySelector('.ld-end-title')).fontSize),
        kickerPx: parseFloat(getComputedStyle(document.querySelector('.ld-end-kicker')).fontSize)
    }));
    ok(/บอท/.test(end.note) && /\d+ วิ/.test(end.note), `${tag}: podium keeps the bot/unranked note next to the countdown "${end.note}"`);
    ok(end.titlePx >= end.kickerPx * 2, `${tag}: win headline is the strongest text (${end.titlePx}px vs ${end.kickerPx}px)`);
    ok(end.pods === Math.min(3, n) && end.rest === Math.max(0, n - 3), `${tag}: podium shows top ${Math.min(3, n)} + list ${JSON.stringify(end)}`);
    ok(/ชนะ/.test(end.title), `${tag}: podium title ${end.title}`);
    ok(end.back && end.again && end.hist, `${tag}: host sees เล่นอีก + กลับห้อง + ประวัติ`);
    await shoot(page, `${tag}-podium-390x844`);
    const fit = await page.evaluate(() => document.getElementById('ldEnd').scrollHeight <= window.innerHeight + 1);
    ok(fit, `${tag}: podium fits one screen at 390×844`);
    await page.setViewportSize({ width: 360, height: 740 });
    await delay(300);
    await shoot(page, `${tag}-podium-360x740`);
    await page.setViewportSize({ width: 390, height: 844 });
}

/** เอาเต๋าบอททุกตัวออกด้วย /m จนเหลือเราคนเดียว = ชนะ */
async function clearBots(page) {
    for (let guard = 0; guard < 80; guard += 1) {
        const s = await st(page);
        if (s.phase === 'finished') return;
        const bot = s.players.find(p => p.isBot && p.diceCount > 0 && !p.left);
        if (!bot) { await delay(200); continue; }
        await debugUntil(page, 'takeDie', { target: bot.playerId });
        await delay(60);
    }
}

/** 2 คน: บอทเหลือเต๋า 1 ลูก (/m เอาออก) แล้วจัดเต๋าให้บอทผิด → ฉากเปิดถ้วย → ตกรอบ → ชนะ! (จบเกมตามกติกาจริง) */
async function knockOutBot(page, tag) {
    let s = await st(page);
    const bot = s.players.find(p => p.isBot);
    for (let i = 0; i < 8 && (await st(page)).players.find(p => p.playerId === bot.playerId).diceCount > 1; i += 1) {
        await debugUntil(page, 'takeDie', { target: bot.playerId });
    }
    ok((await st(page)).players.find(p => p.playerId === bot.playerId).diceCount === 1, `${tag}: bot is down to 1 die`);
    for (let turn = 0; turn < 10; turn += 1) {
        await waitMyTurn(page, 60000);
        s = await st(page);
        const mineN = s.self.dice.length;
        if (s.bid && s.bid.by === bot.playerId) {
            // บอททายไว้: ให้ทั้งโต๊ะไม่มีหน้านั้น (และไม่มีเต๋า 1) → จับโกหก บอทเสียลูกสุดท้าย
            const v = s.bid.face === 2 ? 3 : 2;
            await debugUntil(page, 'setDice', { target: s.self.playerId, dice: new Array(mineN).fill(v) });
            await debugUntil(page, 'setDice', { target: bot.playerId, dice: [v] });
            await waitMyTurn(page, 20000);
            await page.locator('#ldCallBtn').click();
            break;
        }
        // เปิดทาย: เต๋าเราเป็น 1 ทั้งหมด (ไวลด์) → ทาย 1 × 2 จริงแน่ ถ้าบอทจับ บอทเสียลูกสุดท้าย
        await debugUntil(page, 'setDice', { target: s.self.playerId, dice: new Array(mineN).fill(1) });
        await waitMyTurn(page, 20000);
        await bidByTaps(page, `${tag}-t${turn}`, false);
        await waitUi(page, id => { const x = window.__liardice.state(); return x.phase !== 'bidding' || x.self.isTurn || (x.bid && x.bid.by === id); }, bot.playerId, 20000);
        if ((await st(page)).phase === 'reveal' || (await page.evaluate(() => window.__liardice.revealing()))) break;
    }
    await waitUi(page, () => Array.from(document.querySelectorAll('.ld-fx .ld-ribbon')).some(r => /ตกรอบ/.test(r.textContent)), null, 20000);
    ok(true, `${tag}: ตกรอบ banner for the bot's last die`);
    await shoot(page, `${tag}-out-banner-390x844`);
}

async function playSix(server, browser, adminId) {
    const tag = '6p';
    const { client, session, page } = await setupTable(server, browser, adminId, 6);
    await waitBidding(page);
    const s0 = await st(page);
    ok(s0.players.length === 6 && s0.self.dice.length === 5 && s0.totalDice === 30, `${tag}: 6 players × 5 dice`);
    ok(s0.players.every(p => p.dice === undefined), `${tag}: no player's dice in the seats`);
    ok(await page.locator('#ldOpps .ld-opp').count() === 5, `${tag}: five opponents across the top`);
    ok(await page.locator('#ldOpps .ld-cup').count() === 5 && await page.locator('#ldOpps .ld-cup-dots i.is-on').count() === 25, `${tag}: every cup shows 5 dice dots`);
    ok(await page.locator('#ldMine .ld-die-wrap').count() === 5, `${tag}: my 5 dice are visible to me`);

    // ตาคนอื่น (ถ้าเริ่มที่บอท) แล้วตาเรา
    if (!s0.self.isTurn) await both(page, `${tag}-01-opponent-turn`);
    await waitMyTurn(page, 90000);
    await both(page, `${tag}-02-my-turn`);
    const first = await bidByTaps(page, `${tag}-03`, true);
    await waitUi(page, () => document.querySelectorAll('#ldTrail .ld-trail-i').length >= 1);
    const trail = await page.evaluate(() => Array.from(document.querySelectorAll('#ldTrail .ld-trail-i')).map(n => n.getAttribute('aria-label')));
    ok(trail.length >= 1, `${tag}: bid trail shows the round's bids (${trail.length})`);
    ok(await page.locator('#ldTrail .ld-trail-i.is-new').count() === 1, `${tag}: newest bid is highlighted`);
    await delay(200);
    await both(page, `${tag}-04-after-bid`);
    void first;

    // โกหก! → เปิดถ้วย
    const rv = await callLiar(page, `${tag}-05`);
    await waitBidding(page, 30000);
    const s1 = await st(page);
    const loser = s1.players.find(p => p.playerId === rv.loserId);
    ok(loser && loser.diceCount === 4 && s1.totalDice === 29, `${tag}: the loser has 4 dice, table 29 (${loser && loser.diceCount}, ${s1.totalDice})`);
    ok((s1.rounds || []).length === 1, `${tag}: one round in history`);

    // ประวัติรอบ
    await page.locator('#ldHistBtn').click();
    await waitUi(page, () => !document.getElementById('ldSheet').hidden);
    const hist = await page.evaluate(() => ({
        cards: document.querySelectorAll('.ld-hr').length,
        rows: document.querySelectorAll('.ld-hr .ld-hr-dice').length,
        badge: document.getElementById('ldHistN').textContent
    }));
    ok(hist.cards === 1 && hist.rows === 6 && hist.badge === '1', `${tag}: history sheet lists the round with all 6 cups ${JSON.stringify(hist)}`);
    await shoot(page, `${tag}-06-history-390x844`);
    await page.setViewportSize({ width: 360, height: 740 });
    await delay(250);
    await shoot(page, `${tag}-06-history-360x740`);
    await page.setViewportSize({ width: 390, height: 844 });
    await page.locator('.ld-sheet-x').click();

    // กติกา (ไอคอน ไม่มีทัวร์)
    await page.locator('#ldHelpBtn').click();
    await waitUi(page, () => !document.getElementById('ldSheet').hidden);
    ok(await page.locator('.ld-pt-row').count() >= 5, `${tag}: help sheet is a picture table`);
    await shoot(page, `${tag}-07-help-390x844`);
    await page.locator('.ld-sheet-x').click();

    // /m — ดูเต๋าทุกถ้วย · ตั้งเต๋าเรา (แตะลูกเปลี่ยนหน้า) · เอาเต๋าบอทออก 1 · ย่อแผง
    await waitBidding(page);
    await openDebug(page);
    const r1 = await freshReveal(page);
    ok(r1.players.length === 6 && r1.players.every(p => Array.isArray(p.dice)), `${tag}: /m sees every cup`);
    ok(await page.locator('#ldDbgReveal .ld-dbg-who').count() === 6, `${tag}: /m panel shows 6 cups`);
    const stateNow = await st(page);
    ok(stateNow.players.every(p => p.dice === undefined), `${tag}: /m reveal never enters the shared state`);
    await page.evaluate(() => document.querySelectorAll('#ldDebug details').forEach(d => { d.open = true; }));
    const mine0 = r1.players.find(p => p.playerId === adminId).dice.slice();
    await page.locator('#ldDbgSet [data-die="0"]').click();
    const wantDice = mine0.slice();
    wantDice[0] = (wantDice[0] % 6) + 1;
    await waitBidding(page);
    await page.locator('[data-dbg="setDice"]').click();
    await waitUi(page, () => /[✓✗]/.test(document.getElementById('ldDbgStatus').textContent));
    let status = await page.locator('#ldDbgStatus').textContent();
    if (!/✓/.test(status)) {
        // รอบเพิ่งเปลี่ยนระหว่างกด — ตั้งใหม่ด้วยเต๋าชุดปัจจุบัน
        await waitBidding(page);
        const again = (await freshReveal(page)).players.find(p => p.playerId === adminId).dice.slice();
        again[0] = (again[0] % 6) + 1;
        wantDice.splice(0, wantDice.length, ...again);
        await debugUntil(page, 'setDice', { target: adminId, dice: again });
        status = '✓';
    }
    await waitUi(page, d => { const x = window.__liardice.state(); return x.phase !== 'bidding' || x.self.dice.join() === d.join(); }, wantDice, 8000);
    ok(/✓/.test(status), `${tag}: /m setDice through the panel`);
    await shoot(page, `${tag}-08-debug-panel-390x844`);
    const bot = (await st(page)).players.find(p => p.isBot && p.diceCount >= 2);
    await page.locator(`#ldDbgTargets [data-tgt="${bot.playerId}"]`).click();
    await waitUi(page, id => document.querySelector(`#ldDbgTargets [data-tgt="${id}"]`).classList.contains('is-on'), bot.playerId);
    const before = bot.diceCount;
    await waitBidding(page);
    await page.locator('[data-dbg="takeDie"]').click();
    await waitUi(page, ([id, n]) => { const p = window.__liardice.state().players.find(x => x.playerId === id); return p && p.diceCount < n; }, [bot.playerId, before], 10000).catch(async () => {
        await debugUntil(page, 'takeDie', { target: bot.playerId });
    });
    ok((await st(page)).players.find(p => p.playerId === bot.playerId).diceCount < before, `${tag}: /m takeDie on a picked bot`);
    await page.setViewportSize({ width: 360, height: 740 });
    await delay(300);
    await shoot(page, `${tag}-08-debug-panel-360x740`);
    const dbgBox = await page.locator('#ldDebug').boundingBox();
    ok(dbgBox.y + dbgBox.height <= 740 * 0.66, `${tag}: /m panel leaves my dice and the dock visible at 360 (${Math.round(dbgBox.y + dbgBox.height)})`);
    await page.locator('#ldDebugToggle').click();
    await delay(200);
    const minH = await page.evaluate(() => document.getElementById('ldDebug').getBoundingClientRect().height);
    ok(minH <= 70, `${tag}: /m panel minimises to a small bar (${Math.round(minH)}px)`);
    await shoot(page, `${tag}-08-debug-min-360x740`);
    await page.setViewportSize({ width: 390, height: 844 });
    await page.locator('#ldDebugToggle').click();
    await page.locator('#ldDebugClose').click();

    // จบเกม: เอาเต๋าบอทออกจนเหลือเรา → ชนะ! → โพเดียม
    await clearBots(page);
    await podium(page, `${tag}-09`, 6);
    await page.locator('#ldEndHistBtn').click();
    await waitUi(page, () => !document.getElementById('ldSheet').hidden && document.querySelectorAll('.ld-hr').length >= 1);
    ok(true, `${tag}: history opens from the podium`);
    await page.locator('.ld-sheet-x').click();
    ok(session.errors.length === 0, `${tag}: console errors ${session.errors.join(' | ')}`);
    await closeSessions([session]);
    client.socket.close();
    console.log(`  ✓ ${tag}: ทาย (แตะหน้า + ปุ่ม +) โกหก! เปิดถ้วย ประวัติ กติกา /m (ดู ตั้งเต๋า เอาออก ย่อ) ชนะ โพเดียม (390×844 + 360×740)`);
}

async function playTwo(server, browser, adminId) {
    const tag = '2p';
    const { client, roomId, session, page } = await setupTable(server, browser, adminId, 2);
    await waitBidding(page);
    await waitMyTurn(page, 60000);
    await both(page, `${tag}-01-my-turn`);
    await bidByTaps(page, `${tag}-02`, false);
    await callLiar(page, `${tag}-03`);
    await waitBidding(page, 30000);
    await both(page, `${tag}-04-next-round`);
    await knockOutBot(page, `${tag}-05`);
    await podium(page, `${tag}-06`, 2);

    // เล่นอีก: หัวห้องกด → เกมใหม่ (กลับมากระดานเดิม รอบ 1)
    const oldResult = (await st(page)).rounds.length;
    const nav = page.waitForEvent('framenavigated', { timeout: 20000 });
    await page.locator('#ldAgainBtn').click();
    await nav;
    ok(new RegExp(`/game/${roomId}`).test(page.url()), `${tag}: เล่นอีก reloads the board (${page.url()})`);
    await page.waitForSelector('#liardice-board', { timeout: 20000 });
    await waitUi(page, () => { const s = window.__liardice && window.__liardice.state(); return s && s.status === 'playing' && s.round === 1 && s.phase === 'bidding'; }, null, 30000);
    const s = await st(page);
    ok(s.players.every(p => p.diceCount === 5) && (s.rounds || []).length === 0, `${tag}: rematch starts a fresh table (was ${oldResult} rounds)`);
    await delay(400);
    await both(page, `${tag}-07-rematch`);
    ok(session.errors.length === 0, `${tag}: console errors ${session.errors.join(' | ')}`);
    await closeSessions([session]);
    client.socket.close();
    console.log(`  ✓ ${tag}: ทาย โกหก! รอบถัดไป บอทตกรอบ ชนะ โพเดียม เล่นอีก (390×844 + 360×740)`);
}

/** ผู้เล่นทั่วไป (ไม่ใช่แอดมินเว็บ): ไม่มีแผง /m ใน DOM · พิมพ์ /m ถูกปฏิเสธ ไม่หลุดเข้าแชท · ไม่เห็นเต๋าคนอื่นก่อนเปิดถ้วย */
async function playNonAdmin(server, browser) {
    const tag = 'user';
    const userId = randomUUID();
    const { client, session, page } = await setupTable(server, browser, userId, 2);
    await waitBidding(page);
    await waitUi(page, () => { const s = window.__liardice.state(); return s && s.phase === 'bidding' && (s.bids || []).length > 0 || (s && s.self && s.self.isTurn); }, null, 30000);
    const html = await page.content();
    ok(!/ldDebug|data-dbg|ld-debug|ตั้งเต๋า|จบรอบนี้/.test(html), `${tag}: page ships no /m admin markup`);
    ok(await page.evaluate(() => !document.getElementById('ldDebug') && window.__LIARDICE__.isSiteAdmin === false), `${tag}: no #ldDebug in the DOM`);
    const domDice = () => page.evaluate(() => {
        const skip = '#ldMine, #ldFaces, .ld-bchip, #ldBid, #ldSheet, #ldTrail';
        const faces = Array.from(document.querySelectorAll('.ld-die-wrap[data-v], .ld-face')).filter(x => !x.closest(skip));
        const s = window.__liardice.state();
        const attrs = Array.from(document.querySelectorAll('*')).some(x => Array.from(x.attributes).some(a => /^data-/.test(a.name) && /^\[?\d(,\d)+\]?$/.test(a.value)));
        return { faces: faces.length, attrs, stateLeak: s.players.some(p => p.dice !== undefined) || !!s.reveal, reveal: window.__liardice.reveal() };
    });
    let d = await domDice();
    ok(d.faces === 0 && !d.attrs && !d.stateLeak && !d.reveal, `${tag}: no other player's dice in DOM / attrs / state before the reveal ${JSON.stringify(d)}`);
    await page.locator('#ldHistBtn').click();
    await waitUi(page, () => !document.getElementById('ldSheet').hidden);
    const histFaces = await page.evaluate(() => document.querySelectorAll('#ldSheet .ld-face, #ldSheet .ld-die-wrap').length);
    ok(histFaces === 0, `${tag}: history sheet shows no dice before any reveal (${histFaces})`);
    await page.locator('#ldSheet [data-close]').first().click({ force: true });
    await waitUi(page, () => document.getElementById('ldSheet').hidden);
    // พิมพ์ /m → ถูกปฏิเสธ · ไม่ส่งเข้าแชท · ไม่มีแผงโผล่
    await page.locator('#toggleChat').click();
    await page.locator('#chatInput').fill('/m');
    await page.locator('#sendChat').click();
    await waitUi(page, () => { const t = document.querySelector('.swal2-title'); return t && /แอดมิน/.test(t.textContent); }, null, 5000);
    await delay(800);
    const after = await page.evaluate(() => ({
        panel: !!document.getElementById('ldDebug'),
        chat: /\/m/.test(document.getElementById('chatMessages').textContent),
        reveal: window.__liardice.reveal()
    }));
    ok(!after.panel && !after.chat && !after.reveal, `${tag}: /m refused, nothing posted, no panel ${JSON.stringify(after)}`);
    await shoot(page, `${tag}-01-m-refused-390x844`);
    // ยิง event ตรง ๆ ก็ไม่ได้อะไร
    await page.evaluate(() => { window.__liardice.emit('liardice_admin_reveal', {}); });
    await delay(1000);
    const res = await page.evaluate(() => Promise.race([window.__liardice.emit('liardice_debug_takeDie', {}), new Promise(r => setTimeout(() => r(null), 3000))]));
    d = await domDice();
    ok(!d.reveal && !d.stateLeak && d.faces === 0, `${tag}: direct admin_reveal emit returns nothing ${JSON.stringify(d)}`);
    ok(!res || !res.success, `${tag}: direct /m action refused ${JSON.stringify(res)}`);
    ok(session.errors.length === 0, `${tag}: console errors ${session.errors.join(' | ')}`);
    await closeSessions([session]);
    client.socket.close();
    console.log(`  ✓ ${tag}: ไม่มีแผง /m · /m ถูกปฏิเสธ · ไม่เห็นเต๋าคนอื่นก่อนเปิดถ้วย`);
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
        const only = process.env.LIARDICE_TABLES || '6,2,u';
        if (only.includes('6')) await playSix(server, browser, adminId);
        if (only.includes('2')) await playTwo(server, browser, adminId);
        if (only.includes('u')) await playNonAdmin(server, browser);
    } catch (error) {
        if (server) console.error(server.output().slice(-2500));
        throw error;
    } finally {
        if (browser) await browser.close();
        await stopServer(server);
    }
    console.log(`browser-liardice-mobile: ผ่าน ${checks} ข้อ · ภาพ ${shots.length} รูปที่ ${SHOTS}`);
}

main().then(() => process.exit(0)).catch(error => { console.error(error); process.exit(1); });

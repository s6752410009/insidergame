#!/usr/bin/env node
'use strict';
/**
 * ดัมมี่ — กระดานมือถือจอเดียว เล่นจริงผ่าน UI กับบอทจนจบ 3 มือ (โต๊ะ 4 คน และ 2 คน)
 *  4 คน: แตะกองจั่ว → ทิ้ง (แตะไพ่ + ปุ่ม) → /m (พิมพ์ในแชท: ดูไพ่ ตั้งใบถัดไปผ่านตัวเลือกไพ่ ให้ไพ่)
 *        → แตะกองทิ้งลึก (ไพ่ใบนั้นกับที่ทับยกขึ้น + ป้ายจำนวน) → เก็บ → ระบบเลือกชุดให้ → เกิด → ลากไพ่ไปฝาก
 *        → /m มือพร้อมน็อก → จั่ว → เกิด → น็อก (ป้าย) → สรุปมือ (ไม่มีจำนวนกองจั่ว) → /m จบมือ → … → โพเดียม
 *  2 คน: 11–12 ใบสองแถว (เป้ากด ≥ 44px) · เรียงตามแต้ม · ลากไปทิ้ง · น็อกมืด x2 · สรุปมือ · โพเดียม
 * ทุกเฟสที่ 390×844 และ 360×740: หน้าไม่เลื่อน · dock อยู่ในจอครบ · ไม่มีข้อความยาวเกิน 60 ตัวอักษร
 *  · ไม่มีอะไรล้นแนวนอน · ไพ่ในมือกดได้ ≥ 44px · ไม่มี console error
 * ภาพหน้าจอ → DUMMY_SCREENS_DIR · หรือ TEST_ARTIFACT_DIR/dummy-mobile · ค่าเริ่ม .superpowers/sdd/dummy/task-3-screens
 *
 * รัน: npm run smoke:dummy:mobile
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
const engine = require('../games/dummyEngine');

const ROOT = path.join(__dirname, '..');
const SHOTS = process.env.DUMMY_SCREENS_DIR || (process.env.TEST_ARTIFACT_DIR ? path.join(process.env.TEST_ARTIFACT_DIR, 'dummy-mobile') : path.join(ROOT, '.superpowers/sdd/dummy/task-3-screens'));
const ENV = { DUMMY_TURN_MS: '180000', DUMMY_HAND_END_MS: '8000', DUMMY_BOT_DELAY_MS: '450', DUMMY_BOT_JITTER_MS: '150' };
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

/** กติกาจอเดียว + ไม่มีย่อหน้า + ไพ่ในมือกดได้ */
async function assertScreen(page, tag, opts = {}) {
    const m = await page.evaluate(() => {
        const vw = window.innerWidth;
        const vh = window.innerHeight;
        const dock = document.getElementById('dmDock').getBoundingClientRect();
        const main = document.getElementById('dmMainBtn').getBoundingClientRect();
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
        const board = document.getElementById('dummy-board');
        const wide = Array.from(board.querySelectorAll('*')).filter(x => {
            if (x.closest('[data-hscroll]')) return false;
            const r = x.getBoundingClientRect();
            return r.width > 0 && (r.right > vw + 1 || r.left < -1);
        }).map(x => x.className).slice(0, 4);
        // เป้ากดของไพ่ในมือ: ส่วนที่ไม่ถูกใบอื่นทับ (กว้าง × สูง)
        const cards = Array.from(document.querySelectorAll('#dmHand .dm-card'));
        const rects = cards.map(c => ({ r: c.getBoundingClientRect(), z: Number(c.style.zIndex) }));
        let minW = Infinity;
        let minH = Infinity;
        rects.forEach((a, i) => {
            let right = a.r.right;
            let bottom = a.r.bottom;
            rects.forEach((b, j) => {
                if (i === j || b.z <= a.z) return;
                const overlapY = b.r.top < a.r.bottom - 1 && b.r.bottom > a.r.top + 1;
                const overlapX = b.r.left < a.r.right - 1 && b.r.right > a.r.left + 1;
                if (overlapY && b.r.left > a.r.left && Math.abs(b.r.top - a.r.top) < 4) right = Math.min(right, b.r.left);
                if (overlapX && b.r.top > a.r.top + 4) bottom = Math.min(bottom, b.r.top);
            });
            minW = Math.min(minW, right - a.r.left);
            minH = Math.min(minH, bottom - a.r.top);
        });
        const handBox = document.getElementById('dmHand').getBoundingClientRect();
        return {
            overflowY: document.scrollingElement.scrollHeight - vh,
            overflowX: document.documentElement.scrollWidth - vw,
            dockIn: dock.top >= 0 && dock.bottom <= vh + 0.5 && dock.left >= -0.5 && dock.right <= vw + 0.5,
            mainIn: main.top >= 0 && main.bottom <= vh && main.height >= 44,
            dockRect: [Math.round(dock.top), Math.round(dock.bottom), vh],
            handIn: handBox.bottom <= dock.top + 1,
            long,
            wide,
            cards: cards.length,
            minW: Math.round(minW),
            minH: Math.round(minH),
            junk: (board.textContent.match(/undefined|NaN|\[object/) || [])[0] || ''
        };
    });
    ok(m.overflowY <= 1, `${tag}: page scrolls vertically by ${m.overflowY}px`);
    ok(m.overflowX <= 1, `${tag}: page scrolls horizontally by ${m.overflowX}px`);
    ok(m.dockIn, `${tag}: dock not fully visible ${JSON.stringify(m.dockRect)}`);
    ok(m.mainIn, `${tag}: main button not fully visible / under 44px`);
    ok(m.handIn, `${tag}: hand overlaps the dock`);
    ok(m.long.length === 0, `${tag}: text node over 60 chars: ${m.long.join(' | ')}`);
    ok(m.wide.length === 0, `${tag}: elements wider than viewport: ${m.wide.join(', ')}`);
    ok(!m.junk, `${tag}: board shows "${m.junk}"`);
    if (m.cards > 1 && m.cards <= 14 && !opts.skipHit) ok(m.minW >= 44 && m.minH >= 44, `${tag}: hand hit area ${m.minW}×${m.minH} (< 44px) with ${m.cards} cards`);
    return m;
}

async function both(page, tag, opts) {
    await shoot(page, tag + '-390x844');
    await assertScreen(page, tag + '-390', opts);
    await page.setViewportSize({ width: 360, height: 740 });
    await delay(300);
    await shoot(page, tag + '-360x740');
    await assertScreen(page, tag + '-360', opts);
    await page.setViewportSize({ width: 390, height: 844 });
    await delay(200);
}

const st = page => page.evaluate(() => window.__dummy.state());
/** แผ่น "ประวัติ": เปิดได้ · มีแถวการเล่น + ผลมือก่อน · ไพ่ในแถวมาจาก state เท่านั้น · หน้าไม่เลื่อน · Escape ปิด */
async function historySheetCheck(page, tag, pastHands) {
    await page.locator('#dmHistBtn').click();
    await waitUi(page, () => { const h = document.querySelector('.hs'); return h && !h.hidden; });
    await delay(450);
    const info = await page.evaluate(() => {
        const st = window.__dummy.state();
        const hs = document.querySelector('.hs');
        const card = hs.querySelector('.hs-card').getBoundingClientRect();
        const known = new Set((st.history || []).flatMap(h => h.cards || []));
        const shown = Array.from(hs.querySelectorAll('.hs-body [data-card]')).map(n => n.dataset.card);
        return {
            rows: hs.querySelectorAll('.hs-body .hs-row').length,
            handRows: hs.querySelectorAll('.hs-body .hs-row--hand').length,
            foreign: shown.filter(id => !known.has(id)),
            shownCount: shown.length,
            inView: card.top >= 0 && card.bottom <= window.innerHeight + 0.5 && card.left >= -0.5 && card.right <= window.innerWidth + 0.5,
            pageScroll: document.scrollingElement.scrollHeight - window.innerHeight
        };
    });
    ok(info.rows >= 1, `${tag}: history sheet has rows`);
    ok(info.handRows >= pastHands, `${tag}: previous hand result rows ${info.handRows} < ${pastHands}`);
    ok(info.foreign.length === 0, `${tag}: sheet shows cards not in public history ${info.foreign.join(',')}`);
    ok(info.inView, `${tag}: sheet not inside viewport`);
    ok(info.pageScroll <= 1, `${tag}: page scrolls ${info.pageScroll}px with sheet open`);
    await shoot(page, tag + '-390x844');
    await page.setViewportSize({ width: 360, height: 740 });
    await delay(300);
    await shoot(page, tag + '-360x740');
    const inView360 = await page.evaluate(() => { const c = document.querySelector('.hs .hs-card').getBoundingClientRect(); return c.top >= 0 && c.bottom <= innerHeight + 0.5 && c.right <= innerWidth + 0.5 && document.scrollingElement.scrollHeight - innerHeight <= 1; });
    ok(inView360, `${tag}: sheet/page fit at 360x740`);
    await page.setViewportSize({ width: 390, height: 844 });
    await delay(200);
    await page.keyboard.press('Escape');
    await waitUi(page, () => document.querySelector('.hs').hidden);
}

async function waitUi(page, pred, arg, timeout = 30000) { await page.waitForFunction(pred, arg, { timeout }); }
async function waitMyTurn(page, phase, timeout = 60000) {
    await waitUi(page, ph => { const s = window.__dummy.state(); return s && s.self && s.self.isTurn && (!ph || s.phase === ph) && !window.__dummy.busy(); }, phase, timeout);
    await delay(250);
}
async function idle(page) { await waitUi(page, () => !window.__dummy.busy(), null, 15000); await delay(650); }

/** แตะไพ่ในมือที่มุมซ้ายบน (ส่วนที่ไม่ถูกใบอื่นทับ) */
async function tapCard(page, id) {
    const box = await page.locator(`#dmHand .dm-card[data-card="${id}"]`).boundingBox();
    ok(!!box, `card ${id} in hand`);
    await page.mouse.click(box.x + 12, box.y + 18);
    await delay(60);
}
async function selectOnly(page, ids) {
    for (const id of await page.evaluate(() => window.__dummy.sel())) if (!ids.includes(id)) await tapCard(page, id);
    for (const id of ids) if (!(await page.evaluate(() => window.__dummy.sel())).includes(id)) await tapCard(page, id);
    const now = await page.evaluate(() => window.__dummy.sel());
    ok(now.length === ids.length && ids.every(id => now.includes(id)), `selected ${ids.join(',')} (got ${now.join(',')})`);
}
async function dragCard(page, id, targetSel) {
    const box = await page.locator(`#dmHand .dm-card[data-card="${id}"]`).boundingBox();
    const to = await page.locator(targetSel).first().boundingBox();
    ok(!!box && !!to, `drag ${id} → ${targetSel}`);
    const sx = box.x + 12;
    const sy = box.y + 20;
    await page.mouse.move(sx, sy);
    await page.mouse.down();
    const tx = to.x + to.width / 2;
    const ty = to.y + to.height / 2;
    for (let k = 1; k <= 8; k += 1) { await page.mouse.move(sx + (tx - sx) * k / 8, sy + (ty - sy) * k / 8); await delay(25); }
    await page.mouse.up();
}
async function clickMain(page, act) {
    await waitUi(page, a => { const b = document.getElementById('dmMainBtn'); return b.dataset.act === a && !b.disabled; }, act, 8000);
    await page.locator('#dmMainBtn').click();
}

async function openDebug(page) {
    await page.locator('#toggleChat').click();
    await page.locator('#chatInput').fill('/m');
    await page.locator('#sendChat').click();
    await waitUi(page, () => !document.getElementById('dmDebug').hidden);
    await waitUi(page, () => { const r = window.__dummy.reveal(); return r && Array.isArray(r.stock); });
}
async function debugEmit(page, action, payload = {}) {
    const res = await page.evaluate(([a, p]) => window.__dummy.emit('dummy_debug_' + a, p), [action, payload]);
    ok(res && res.success, `/m ${action} ${JSON.stringify(payload)} → ${JSON.stringify(res)}`);
    await delay(150);
    return res;
}
async function freshReveal(page) {
    await page.evaluate(() => { window.__dummyRevealSeen = window.__dummy.reveal(); });
    await page.evaluate(() => { window.__dummy.emit('dummy_admin_reveal', {}); });
    const want = (await st(page)).step;
    await waitUi(page, s => { const r = window.__dummy.reveal(); return r && r.step === s; }, want, 8000);
    return page.evaluate(() => window.__dummy.reveal());
}

/** เก็บใบที่ i แล้วเกิด (ชุดไหนก็ได้ที่มีใบนั้น เพราะหน้าเกมเลือกให้) ต้องยังเหลือใบไว้ทดสอบการฝาก */
function canLayOffAfter(s, i, partners, stock) {
    const x = s.discard[i].id;
    const rest = s.self.hand.map(c => c.id).slice(2).concat(partners, s.discard.slice(i + 1).map(c => c.id));
    const left = stock.filter(id => !partners.includes(id));
    const fits = (cards, ids) => ids.some(id => !cards.includes(id) && engine.canLayOffOn({ kind: engine.meldKind(cards), cards: cards.map(card => ({ card })) }, id));
    if (s.melds.some(m => fits(m.cards.map(c => c.id), left))) return true;
    for (let pick = 1; pick < 2 ** rest.length; pick += 1) {
        const cards = [x, ...rest.filter((id, bit) => pick >> bit & 1)];
        if (engine.meldKind(cards) && !fits(cards, left)) return false;
    }
    return true;
}

/** ชุดที่เกิดได้ 3 ใบจากมือ (ไว้ให้เทสเลือก) */
function findMeld(ids) {
    for (let a = 0; a < ids.length; a += 1) for (let b = a + 1; b < ids.length; b += 1) for (let c = b + 1; c < ids.length; c += 1) {
        const set = [ids[a], ids[b], ids[c]];
        if (engine.meldKind(set)) return set;
    }
    return null;
}
/** คู่ไพ่ในกองจั่วที่ทำให้ใบ x เกิดได้ */
function partnersFor(x, stock) {
    return stock.flatMap((a, i) => stock.slice(i + 1).map(b => [a, b])).filter(pair => engine.meldKind([x, ...pair]));
}

async function setupTable(server, browser, adminId, n) {
    const client = attachStateEvent(createClient(server.baseUrl, 'dummy' + n, 'dummy_state'), 'dummy_state');
    client.playerId = adminId;
    await connectClient(client);
    const created = await emitAck(client.socket, 'createRoom', { playerId: adminId, name: `Dummy ${n}p ${Date.now()}`, gameMode: 'dummy', maxPlayers: 4 });
    ok(created && created.success, `${n}p: create room ${JSON.stringify(created)}`);
    const roomId = created.roomId;
    bindRoom(client, roomId, 'dummy_requestState');
    const bots = await emitAck(client.socket, 'dummy_addBots', { roomId, count: n - 1 });
    ok(bots && bots.success && bots.added === n - 1, `${n}p: add ${n - 1} bots ${JSON.stringify(bots)}`);
    const started = await emitAck(client.socket, 'startGameFromLobby', { roomId }, 30000);
    ok(started && started.success, `${n}p: start ${JSON.stringify(started)}`);
    await delay(400);
    bindRoom(client, roomId, 'dummy_requestState');
    await waitState(client, roomId, s => s.status === 'playing', 30000);
    const session = await createMobilePage(browser, server.baseUrl, roomId, client, '#dummy-board');
    await session.page.evaluate(() => document.fonts && document.fonts.ready);
    return { client, roomId, session, page: session.page };
}

/** /m จบมือ ผ่านปุ่มในแผง (ยืนยัน) หรือ emit */
async function endHandViaPanel(page) {
    if (await page.locator('#dmDebug').isHidden()) await openDebug(page);
    await page.evaluate(() => document.querySelectorAll('#dmDebug details').forEach(d => { d.open = true; }));
    await page.locator('[data-dbg="endHand"]').click();
    await page.locator('.swal2-confirm').click();
    await waitUi(page, () => /✓/.test(document.getElementById('dmDbgStatus').textContent));
}

async function knockFlow(page, tag, expectDark) {
    // มือพร้อมน็อก (ช่วงจั่ว = ตอง/เรียง 3 ใบ) ผ่านปุ่มในแผง → แตะกองจั่ว → เกิด → ทิ้งใบสุดท้าย = น็อก
    await openDebug(page);
    await page.evaluate(() => document.querySelectorAll('#dmDebug details').forEach(d => { d.open = true; }));
    await page.locator('[data-dbg="knockReady"]').click();
    await waitUi(page, () => /✓/.test(document.getElementById('dmDbgStatus').textContent));
    await waitUi(page, () => window.__dummy.state().self.hand.length === 3);
    await page.locator('#dmDebugClose').click();
    await page.locator('#dmStock').click();
    await waitUi(page, () => { const s = window.__dummy.state(); return s.phase === 'play' && s.self.hand.length === 4; });
    const ids = (await st(page)).self.hand.map(c => c.id);
    const set = findMeld(ids);
    ok(!!set, `${tag}: knock-ready hand has a meld ${ids.join(',')}`);
    await selectOnly(page, set);
    ok(await page.evaluate(() => document.getElementById('dmHand').classList.contains('is-valid')), `${tag}: valid meld glows`);
    await clickMain(page, 'meld');
    await waitUi(page, () => window.__dummy.state().self.hand.length === 1);
    await idle(page);
    const last = (await st(page)).self.hand[0].id;
    await tapCard(page, last);
    ok(/น็อก/.test(await page.locator('#dmMainBtn').textContent()), `${tag}: last card button says น็อก`);
    await clickMain(page, 'discard');
    await waitUi(page, () => !!document.querySelector('.dm-fx .dm-ribbon') && /น็อก/.test(document.querySelector('.dm-fx .dm-ribbon').textContent), null, 15000);
    await delay(380);
    const text = await page.evaluate(() => Array.from(document.querySelectorAll('.dm-fx .dm-ribbon')).map(r => r.textContent).join(' | '));
    ok(expectDark ? /น็อกมืด/.test(text) : /น็อก!/.test(text) && !/มืด/.test(text), `${tag}: knock banner (${text})`);
    await shoot(page, `${tag}-knock-banner-390x844`);
    await assertScreen(page, `${tag}-knock-banner`, { skipHit: true });
}

async function assertHandEnd(page, tag, n, reasonRe) {
    await waitUi(page, () => !document.getElementById('dmEnd').hidden && document.getElementById('dmEnd').dataset.view === 'hand', null, 20000);
    await delay(400);
    const info = await page.evaluate(() => ({
        rows: document.querySelectorAll('#dmEnd .dm-hr').length,
        nets: Array.from(document.querySelectorAll('#dmEnd .dm-hr-net')).map(x => x.textContent),
        title: document.querySelector('#dmEnd .dm-end-title').textContent,
        stockShown: document.getElementById('dmStockN').textContent,
        endText: document.getElementById('dmEnd').textContent,
        cards: document.querySelectorAll('#dmEnd .dm-mini').length
    }));
    ok(info.rows === n, `${tag}: hand-end shows ${n} player rows (${info.rows})`);
    ok(info.nets.every(t => /^[+−]?\d/.test(t)), `${tag}: every row has a net total ${info.nets}`);
    ok(reasonRe.test(info.title), `${tag}: hand-end title ${info.title}`);
    ok(info.stockShown === '', `${tag}: stock count hidden on hand end ("${info.stockShown}")`);
    ok(info.cards > 0, `${tag}: hand-end rows show card images`);
    ok(!/กองจั่ว \d/.test(info.endText), `${tag}: no stock count text`);
    return info;
}

async function podium(page, tag, n) {
    await waitUi(page, () => { const s = window.__dummy.state(); return s && s.phase === 'finished'; }, null, 30000);
    await waitUi(page, () => !document.getElementById('dmEnd').hidden, null, 20000);
    if (await page.locator('#dmToPodium').count()) {
        await delay(300);
        await shoot(page, `${tag}-final-hand-390x844`);
        await page.locator('#dmToPodium').click();
    }
    await waitUi(page, () => document.getElementById('dmEnd').dataset.view === 'podium', null, 15000);
    await delay(900);
    const end = await page.evaluate(() => ({
        pods: document.querySelectorAll('.dm-pod:not(.is-empty)').length,
        nets: Array.from(document.querySelectorAll('.dm-pod .dm-net')).map(x => x.textContent),
        back: !!document.getElementById('dmBackBtn'),
        again: !!document.getElementById('dmAgainBtn'),
        hands: document.querySelectorAll('.dm-pod-hands span').length
    }));
    ok(end.pods === Math.min(3, n), `${tag}: podium shows top ${Math.min(3, n)} ${JSON.stringify(end)}`);
    ok(end.nets.every(t => /^[+−]?\d/.test(t)), `${tag}: podium totals ${end.nets}`);
    ok(end.hands >= Math.min(3, n) * 3, `${tag}: podium shows per-hand scores`);
    ok(end.back && end.again, `${tag}: host sees เล่นอีก + กลับห้อง`);
    await shoot(page, `${tag}-podium-390x844`);
    await page.setViewportSize({ width: 360, height: 740 });
    await delay(300);
    await shoot(page, `${tag}-podium-360x740`);
    await page.setViewportSize({ width: 390, height: 844 });
}

async function playFour(server, browser, adminId) {
    const tag = '4p';
    const { client, session, page } = await setupTable(server, browser, adminId, 4);
    await waitMyTurn(page, 'draw');
    const s0 = await st(page);
    ok(s0.players.length === 4 && s0.self.hand.length === 7 && s0.discard.length === 1 && s0.headCard, `${tag}: 7 cards each + head card`);
    ok(await page.locator('#dmOpps .dm-opp').count() === 3, `${tag}: three opponents across the top`);
    ok(await page.locator('#dmDiscard .dm-bcrown').count() === 1, `${tag}: head card wears the crown`);
    ok(await page.locator('#dmStock.is-go').count() === 1, `${tag}: stock glows on my draw`);
    await both(page, `${tag}-01-draw`);

    // จั่ว: แตะกองจั่ว
    await page.locator('#dmStock').click();
    await waitUi(page, () => { const s = window.__dummy.state(); return s.phase === 'play' && s.self.hand.length === 8; });
    await idle(page);
    await both(page, `${tag}-02-play`);

    // กติกา + ตารางแต้ม (แผ่นล่าง)
    await page.locator('#dmHelpBtn').click();
    await waitUi(page, () => !document.getElementById('dmSheet').hidden);
    await shoot(page, `${tag}-03-help-390x844`);
    await assertScreen(page, `${tag}-help`, { skipHit: true });
    await page.locator('.dm-sheet-x').click();

    // ทิ้ง: แตะไพ่ 1 ใบ → ปุ่มเป็น "ทิ้ง" → กด → ตาผ่านไปบอท
    const discardId = (await st(page)).self.hand[0].id;
    await selectOnly(page, [discardId]);
    await clickMain(page, 'discard');
    await waitUi(page, () => { const s = window.__dummy.state(); return !s.self.isTurn && s.discard.some(c => c.id && c.by === s.self.playerId); });
    ok(true, `${tag}: discard via tap + ทิ้ง`);
    await delay(150);
    await both(page, `${tag}-04-opponent-turn`);

    // ตาสอง: /m (แผง) — ดูไพ่ทุกมือ + กองจั่ว · ตั้งใบถัดไปผ่านตัวเลือกไพ่
    await waitMyTurn(page, 'draw');
    await openDebug(page);
    const rev = await freshReveal(page);
    ok(rev.players.length === 4 && rev.stock.length > 10, `${tag}: /m reveals every hand and the stock`);
    ok(await page.locator('#dmDbgReveal .dm-dbg-who').count() === 5, `${tag}: /m shows 4 hands + stock row`);
    const nextCard = rev.stock[3];
    const p = engine.parseCard(nextCard);
    await page.locator(`#dmDbgSuits [data-suit="${p.suit}"]`).click();
    await page.locator(`#dmDbgRanks [data-rank="${p.rank}"]`).click();
    await page.locator('[data-dbg="setNextStock"]').click();
    await waitUi(page, () => /✓/.test(document.getElementById('dmDbgStatus').textContent));
    const rev2 = await freshReveal(page);
    ok(rev2.stock[0] === nextCard, `${tag}: /m picker set next stock card ${nextCard} (${rev2.stock[0]})`);
    await shoot(page, `${tag}-05-debug-panel-390x844`);
    await page.setViewportSize({ width: 360, height: 740 });
    await delay(300);
    await shoot(page, `${tag}-05-debug-panel-360x740`);
    const dbgBox = await page.locator('#dmDebug').boundingBox();
    ok(dbgBox.y + dbgBox.height <= 740 * 0.66, `${tag}: /m panel leaves the hand and dock visible at 360 (${Math.round(dbgBox.y + dbgBox.height)})`);
    await page.locator('#dmDebugToggle').click();
    await delay(200);
    await shoot(page, `${tag}-05-debug-min-360x740`);
    await assertScreen(page, `${tag}-debug-min-360`);
    await page.setViewportSize({ width: 390, height: 844 });
    await page.locator('#dmDebugToggle').click();
    await page.locator('#dmDebugClose').click();

    // เก็บกองทิ้งลึก: กองทิ้งต้องมี ≥ 3 ใบ และใบที่เลือกต้องอยู่ลึก (ได้ ≥ 2 ใบ) — ไม่มีทางถอยไปเก็บใบบนสุด
    // ถ้ายังไม่ถึง: จั่ว + ทิ้ง ผ่าน UI แล้วรอตาใหม่ (บอทก็ทิ้งเพิ่มทุกตา) · ใบคู่ให้จากกองจั่วด้วย /m giveCard
    let s = await st(page);
    let plan = null;
    for (let round = 0; round < 8 && !plan; round += 1) {
        s = await st(page);
        if (s.discard.length >= 3) {
            const stock = (await freshReveal(page)).stock;
            for (let i = 0; i <= s.discard.length - 2 && !plan; i += 1) {
                const partners = partnersFor(s.discard[i].id, stock).find(pair => canLayOffAfter(s, i, pair, stock));
                if (partners) plan = { i, x: s.discard[i].id, partners };
            }
        }
        if (plan) break;
        await page.locator('#dmStock').click();
        await waitUi(page, () => window.__dummy.state().phase === 'play' && window.__dummy.state().self.isTurn);
        await idle(page);
        const dropId = (await st(page)).self.hand.slice(-1)[0].id;
        await selectOnly(page, [dropId]);
        await clickMain(page, 'discard');
        await waitUi(page, () => !window.__dummy.state().self.isTurn);
        await waitMyTurn(page, 'draw');
    }
    ok(!!plan && s.discard.length >= 3 && s.discard.length - plan.i >= 2, `${tag}: deep discard planned in a pile of ${s.discard.length} (${s.discard.map(c => c.id).join(',')})`);
    const keep = s.self.hand.map(c => c.id);
    await debugEmit(page, 'giveCard', { target: s.self.playerId, card: plan.partners[0], replace: keep[0] });
    await debugEmit(page, 'giveCard', { target: s.self.playerId, card: plan.partners[1], replace: keep[1] });
    await waitUi(page, ids => { const h = window.__dummy.state().self.hand.map(c => c.id); return ids.every(id => h.includes(id)); }, plan.partners);
    s = await st(page);
    ok(s.availableActions.takeableIndexes.includes(plan.i), `${tag}: index ${plan.i} is takeable`);
    ok(await page.locator(`#dmDiscard .dm-dcard[data-i="${plan.i}"].is-take`).count() === 1, `${tag}: takeable discard is marked`);
    await page.locator(`#dmDiscard .dm-dcard[data-i="${plan.i}"]`).click();
    const want = s.discard.length - plan.i;
    ok(want >= 2, `${tag}: deep pick takes ${want} cards (≥ 2)`);
    await waitUi(page, ([i, n]) => { const b = document.querySelector(`#dmDiscard .dm-dcard[data-i="${i}"]`); return b && b.classList.contains('is-pickroot') && b.dataset.n === String(n) && document.querySelectorAll('#dmDiscard .dm-dcard.is-pick').length === n; }, [plan.i, want]);
    ok(/เก็บ/.test(await page.locator('#dmMainBtn').textContent()), `${tag}: main button becomes เก็บ ${want}`);
    await both(page, `${tag}-06-deep-pick`);
    await clickMain(page, 'take');
    await waitUi(page, () => { const s2 = window.__dummy.state(); return s2.phase === 'play' && s2.availableActions.mustCard; });
    await idle(page);
    const auto = await page.evaluate(() => window.__dummy.sel());
    ok(auto.includes(plan.x) && auto.length >= 3, `${tag}: after the take the meld with ${plan.x} is preselected (${auto})`);
    ok(await page.locator(`#dmHand .dm-card.is-must[data-card="${plan.x}"]`).count() === 1, `${tag}: taken card marked must-use`);
    await shoot(page, `${tag}-07-took-preselected-390x844`);
    await clickMain(page, 'meld');
    await waitUi(page, () => { const s2 = window.__dummy.state(); return s2.melds.some(m => m.owner === s2.self.playerId) && !s2.availableActions.mustCard; });
    ok(true, `${tag}: meld through the เกิด button`);
    await idle(page);

    // ฝาก: ลากไพ่ไปวางบนกองที่เรือง
    s = await st(page);
    const asEngine = m => ({ kind: m.kind, cards: m.cards.map(c => ({ card: c.id })) });
    const handIds = s.self.hand.map(c => c.id);
    let mine = null;
    let layId = null;
    for (const m of s.melds) { const hit = handIds.find(id => engine.canLayOffOn(asEngine(m), id)); if (hit && handIds.length > 1) { mine = m; layId = hit; break; } }
    if (!layId) {
        const st2 = (await freshReveal(page)).stock;
        for (const m of s.melds.slice().sort((a, b) => (b.owner === s.self.playerId) - (a.owner === s.self.playerId))) {
            const hit = st2.find(id => engine.canLayOffOn(asEngine(m), id));
            if (hit) { mine = m; layId = hit; break; }
        }
        ok(!!layId, `${tag}: a stock card extends a meld on the table`);
        await debugEmit(page, 'giveCard', { target: s.self.playerId, card: layId, replace: handIds[handIds.length - 1] });
        await waitUi(page, id => window.__dummy.state().self.hand.some(c => c.id === id), layId);
    }
    await idle(page);
    await tapCard(page, layId);
    await waitUi(page, id => !!document.querySelector(`.dm-meld.is-target[data-meld="${id}"]`), mine.id);
    ok(true, `${tag}: selecting a fitting card lights up the meld`);
    await shoot(page, `${tag}-08-layoff-target-390x844`);
    await tapCard(page, layId); // เลิกเลือก แล้วลากแทน
    const before = mine.cards.length;
    await dragCard(page, layId, `.dm-meld[data-meld="${mine.id}"]`);
    await waitUi(page, ([id, n]) => { const m = window.__dummy.state().melds.find(x => x.id === id); return m && m.cards.length === n + 1; }, [mine.id, before]);
    ok(true, `${tag}: drag a card onto a meld = lay off`);
    await waitUi(page, () => !!document.querySelector('.dm-fx .dm-ribbon'), null, 5000).catch(() => {});
    await shoot(page, `${tag}-09-layoff-banner-390x844`);
    await idle(page);
    const s3 = await st(page);
    await selectOnly(page, [s3.self.hand[s3.self.hand.length - 1].id]);
    await clickMain(page, 'discard');
    await waitUi(page, () => !window.__dummy.state().self.isTurn);

    // ตาสาม: มือพร้อมน็อก → เกิด → น็อก (เคยเกิดแล้ว = น็อกธรรมดา)
    await waitMyTurn(page, 'draw', 90000);
    await knockFlow(page, `${tag}-10`, false);
    await assertHandEnd(page, `${tag}-11-hand-end`, 4, /น็อก/);
    await both(page, `${tag}-11-hand-end`, { skipHit: true });

    // มือ 2: เริ่มที่บอท → ตาเรา → ตารางแต้ม → /m จบมือ (ผู้เล่นเห็นเป็นกองจั่วหมด)
    await waitUi(page, () => { const st0 = window.__dummy.state(); return st0.hand === 2 && (st0.phase === 'draw' || st0.phase === 'play'); }, null, 30000);
    await waitMyTurn(page, 'draw', 90000);
    await page.locator('#dmRankBtn').click();
    await waitUi(page, () => !document.getElementById('dmSheet').hidden);
    ok(await page.locator('.dm-score tr').count() === 5, `${tag}: score sheet has 4 rows + header`);
    await shoot(page, `${tag}-12-score-sheet-390x844`);
    await page.locator('.dm-sheet-x').click();
    await historySheetCheck(page, `${tag}-12b-history`, 1);
    await endHandViaPanel(page);
    await assertHandEnd(page, `${tag}-13-hand-end-stock`, 4, /กองจั่วหมด/);
    await shoot(page, `${tag}-13-hand-end-stock-390x844`);

    // มือ 3 → จบเกม → โพเดียม
    await waitUi(page, () => { const st0 = window.__dummy.state(); return st0.hand === 3 && (st0.phase === 'draw' || st0.phase === 'play'); }, null, 30000);
    await idle(page);
    await debugEmit(page, 'endHand');
    await podium(page, `${tag}-14`, 4);
    ok(session.errors.length === 0, `${tag}: console errors ${session.errors.join(' | ')}`);
    await closeSessions([session]);
    client.socket.close();
    console.log(`  ✓ ${tag}: จั่ว ทิ้ง /m เก็บลึก เกิด ลากฝาก น็อก สรุปมือ จบ 3 มือ (390×844 + 360×740)`);
}

async function playTwo(server, browser, adminId) {
    const tag = '2p';
    const { client, session, page } = await setupTable(server, browser, adminId, 2);
    await waitMyTurn(page, 'draw');
    const s0 = await st(page);
    ok(s0.self.hand.length === 11 && s0.players.length === 2, `${tag}: 11 cards each`);
    const g0 = await page.evaluate(() => window.__dummy.geom());
    ok(g0.rows === 2 && g0.step >= 44, `${tag}: 11 cards in two rows, step ${g0.step}`);
    await both(page, `${tag}-01-draw`);
    await page.locator('#dmMainBtn').click(); // ปุ่ม จั่ว
    await waitUi(page, () => { const s = window.__dummy.state(); return s.phase === 'play' && s.self.hand.length === 12; });
    await idle(page);
    await both(page, `${tag}-02-play`);

    // เรียงตามแต้ม (ปุ่มเรียง)
    const order = () => page.evaluate(() => Array.from(document.querySelectorAll('#dmHand .dm-card')).sort((a, b) => (parseFloat(a.style.top) - parseFloat(b.style.top)) || (parseFloat(a.style.left) - parseFloat(b.style.left))).map(c => c.dataset.card));
    const bySuit = await order();
    await page.locator('#dmSortBtn').click();
    await delay(400);
    const byRank = await order();
    const RN = id => engine.parseCard(id).n;
    ok(byRank.every((id, i) => i === 0 || RN(byRank[i - 1]) <= RN(id)) && byRank.join() !== bySuit.join(), `${tag}: sort button orders by rank`);
    await shoot(page, `${tag}-03-sorted-rank-390x844`);

    // เลือก 3 ใบที่ไม่เป็นชุด = ปุ่มเกิดยังกดไม่ได้ (ขอบแดง)
    const ids = (await st(page)).self.hand.map(c => c.id);
    let bad = null;
    for (let a = 0; a < ids.length && !bad; a += 1) for (let b = a + 1; b < ids.length && !bad; b += 1) for (let c = b + 1; c < ids.length && !bad; c += 1) if (!engine.meldKind([ids[a], ids[b], ids[c]])) bad = [ids[a], ids[b], ids[c]];
    await selectOnly(page, bad);
    ok(await page.evaluate(() => document.getElementById('dmHand').classList.contains('is-bad') && document.getElementById('dmMainBtn').disabled), `${tag}: non-meld selection is flagged and เกิด is disabled`);
    await shoot(page, `${tag}-04-invalid-select-390x844`);
    await selectOnly(page, []);

    // ลากไพ่ไปทิ้งที่กองทิ้ง
    const dropId = (await st(page)).self.hand[5].id;
    await dragCard(page, dropId, '#dmDiscard');
    await waitUi(page, id => { const s = window.__dummy.state(); return !s.self.isTurn && s.discard.some(c => c.id === id); }, dropId);
    ok(true, `${tag}: drag a card onto the discard pile = discard`);
    await delay(150);
    await both(page, `${tag}-05-opponent-turn`);

    // น็อกมืด: ยังไม่เคยเกิดมือนี้ → มือพร้อมน็อก → เกิด → ทิ้งใบสุดท้าย
    await waitMyTurn(page, 'draw', 60000);
    const meNow = await st(page);
    if (meNow.self.melded) console.log('  (2p: already melded — dark knock not possible, plain knock)');
    await knockFlow(page, `${tag}-06`, !meNow.self.melded);
    await assertHandEnd(page, `${tag}-07-hand-end`, 2, /น็อก/);
    await both(page, `${tag}-07-hand-end`, { skipHit: true });

    // มือ 2, 3: /m จบมือ → โพเดียม
    await waitUi(page, () => { const s = window.__dummy.state(); return s.hand === 2 && (s.phase === 'draw' || s.phase === 'play'); }, null, 30000);
    await idle(page);
    await debugEmit(page, 'endHand');
    await waitUi(page, () => { const s = window.__dummy.state(); return s.hand === 3 && (s.phase === 'draw' || s.phase === 'play'); }, null, 30000);
    await idle(page);
    await debugEmit(page, 'endHand');
    await podium(page, `${tag}-08`, 2);
    ok(session.errors.length === 0, `${tag}: console errors ${session.errors.join(' | ')}`);
    await closeSessions([session]);
    client.socket.close();
    console.log(`  ✓ ${tag}: 11–12 ใบสองแถว เรียงตามแต้ม ลากทิ้ง น็อกมืด สรุปมือ จบ 3 มือ (390×844 + 360×740)`);
}

async function main() {
    fs.mkdirSync(SHOTS, { recursive: true });
    const adminId = randomUUID();
    seedSiteAdmin(adminId);
    let server;
    let browser;
    try {
        server = await spawnServer(ENV);
        browser = await chromium.launch(require("./browserOptions")());
        const only = process.env.DUMMY_TABLES || '4,2';
        if (only.includes('4')) await playFour(server, browser, adminId);
        if (only.includes('2')) await playTwo(server, browser, adminId);
    } catch (error) {
        if (server) console.error(server.output().slice(-2500));
        throw error;
    } finally {
        if (browser) await browser.close();
        await stopServer(server);
    }
    console.log(`browser-dummy-mobile: ผ่าน ${checks} ข้อ · ภาพ ${shots.length} รูปที่ ${SHOTS}`);
}

main().then(() => process.exit(0)).catch(error => { console.error(error); process.exit(1); });

/**
 * Coup บนมือถือ 390×844 — "จอเดียวจบ" ทุกช่วงที่ต้องกด
 *   หน้าไม่เลื่อนขึ้นลง (scrollHeight <= innerHeight+1) และปุ่มหลักของช่วงนั้นอยู่ในจอครบ ไม่โดนอะไรทับ
 *   ช่วงตอบโต้ (ท้า/ปล่อยผ่าน/ขวาง) ต้องเห็นการ์ดในมือพร้อมกัน
 *
 * ห้อง 6 คน: p0, p1 เล่นผ่านเบราว์เซอร์ · อีก 4 คนเป็น socket
 *   1. ตา p0 เลือกแอ็กชัน (เมนู 7 ปุ่ม) + p1 รอ
 *   2. p0 ขโมยจาก p1 → p1 เห็น ปล่อยผ่าน/ท้า/ขวาง×2 + การ์ดในมือ
 *   3. ตา p1: เลือกเป้าหมาย (5 คน + ยกเลิก) → ทูต → เลือกเก็บการ์ด 4 ใบ
 *   4. ตา p0 บลัฟ → socket ท้า → p0 เลือกหงายการ์ด + ยืนยัน
 *   5. ห้อง 2 คนเล่นจนจบ → หน้าสรุปผล ปุ่มกลับห้องอยู่ในจอ
 *   + 🕘 ประวัติทีละตา (แทน 📜 บนมือถือ) · ไม่มีการ์ดคว่ำ/การ์ดที่แลก · 360×740 แถบบนพอดี
 *
 * รัน: npm run smoke:coup:mobile   (SHOTS_DIR=… เก็บภาพหน้าจอ)
 */
require('./isolateTestData');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { checkPodium, dismissPodium, checkHostBackConfirm } = require('./endgame-probe');
const { randomUUID } = require('crypto');
const { io } = require('socket.io-client');
const { chromium } = require('playwright');
const { spawnServer, stopServer, auditBoard } = require('./mobile-e2e-utils');
const checkHistory = require('./history-sheet-check');

const SHOTS = process.env.SHOTS_DIR || fs.mkdtempSync(path.join(os.tmpdir(), 'insider-coup-mobile-'));
fs.mkdirSync(SHOTS, { recursive: true });
const delay = ms => new Promise(r => setTimeout(r, ms));
let checks = 0;
function assert(c, m) { if (!c) throw new Error(m); checks += 1; }

function ack(s, e, p) { return new Promise(r => { const t = setTimeout(() => r({ __timeout: true }), 15000); s.emit(e, p, x => { clearTimeout(t); r(x); }); }); }
function conn(base) { return new Promise(r => { const s = io(base, { transports: ['websocket'], forceNew: true }); s.once('connect', () => r(s)); }); }

const INIT = `
try { sessionStorage.insiderPromoSeen = '1'; localStorage.setItem('ig-firstplay-coup', '1'); } catch (e) {}
(function () {
  let real;
  Object.defineProperty(window, 'io', { configurable: true, get() { return real; }, set(fn) {
    real = function () { const s = fn.apply(this, arguments); s.on('coupState', st => { window.__state = st; }); return s; };
    Object.assign(real, fn);
  } });
})();
`;

async function newRoom(base, n) {
    const players = [];
    for (let i = 0; i < n; i++) {
        const socket = await conn(base);
        const id = randomUUID();
        socket.emit('initPlayer', id);
        const states = [];
        socket.on('coupState', s => states.push(s));
        players.push({ socket, id, states, last: () => states[states.length - 1] });
    }
    await delay(400);
    const created = await ack(players[0].socket, 'createRoom', { playerId: players[0].id, name: 'ห้องทดสอบจอเดียว Coup', gameMode: 'coup', maxPlayers: 6 });
    assert(created?.success, 'สร้างห้องไม่ได้: ' + JSON.stringify(created));
    const roomId = created.roomId;
    players[0].socket.emit('setRoom', { roomId, playerId: players[0].id });
    for (const p of players.slice(1)) {
        assert((await ack(p.socket, 'joinRoom', { roomId, playerId: p.id }))?.success, 'join ไม่ได้');
        p.socket.emit('setRoom', { roomId, playerId: p.id });
    }
    await delay(500);
    assert((await ack(players[0].socket, 'startGameFromLobby', { roomId }))?.success, 'เริ่มเกมไม่ได้');
    // นับถอยหลัง 3 วิ แล้วเช็กคนออนไลน์อีกครั้ง — รอเริ่มจริงก่อนปิด socket
    for (let i = 0; i < 100 && !players.every(p => p.last()?.phase === 'action'); i++) await delay(100);
    assert(players.every(p => p.last()?.phase === 'action'), 'เกมต้องเริ่มหลังนับถอยหลัง');
    return { players, roomId };
}

async function openPhone(browser, base, roomId, player) {
    const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
    await ctx.addInitScript(INIT);
    const page = await ctx.newPage();
    page.jsErrors = [];
    page.on('pageerror', e => page.jsErrors.push(e.message));
    await page.goto(`${base}/?playerId=${player.id}`, { waitUntil: 'domcontentloaded' });
    await page.goto(`${base}/game/${roomId}?playerId=${player.id}`, { waitUntil: 'networkidle' });
    await delay(1000);
    await auditBoard(page, 'coup', { text: false, sound: '#cpSoundBtn' });
    return page;
}
const stateOf = page => page.evaluate(() => window.__state);
async function waitPhase(page, test, label) {
    await page.waitForFunction(fn => { const s = window.__state; return s && new Function('s', 'return ' + fn)(s); }, test, { timeout: 15000 })
        .catch(() => { throw new Error('รอเฟสไม่ถึง: ' + label); });
    await delay(500);
}

// จอเดียวจบ: หน้าไม่เลื่อน + ทุกตัวที่ระบุอยู่ในจอครบ และจุดกลางไม่โดนอะไรทับ
async function assertOneScreen(page, label, selectors) {
    const fit = await page.evaluate(sels => {
        const out = { scroll: document.scrollingElement.scrollHeight - window.innerHeight, hscroll: document.documentElement.scrollWidth - window.innerWidth, bad: [] };
        sels.forEach(sel => {
            const els = Array.from(document.querySelectorAll(sel));
            if (!els.length) { out.bad.push(sel + ' (ไม่มี)'); return; }
            els.forEach((el, i) => {
                const r = el.getBoundingClientRect();
                if (!(r.height > 0 && r.top >= 0 && r.bottom <= window.innerHeight + 0.5 && r.left >= 0 && r.right <= window.innerWidth + 0.5)) {
                    out.bad.push(`${sel}[${i}] top=${Math.round(r.top)} bottom=${Math.round(r.bottom)}`);
                    return;
                }
                const hit = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
                if (!hit || !(el === hit || el.contains(hit))) out.bad.push(`${sel}[${i}] โดนทับโดย ${hit && (hit.id || hit.className)}`);
                if (r.height < 43.5 && /BUTTON/.test(el.tagName)) out.bad.push(`${sel}[${i}] เตี้ยกว่า 44px (${Math.round(r.height)})`);
            });
        });
        return out;
    }, selectors);
    if (fit.scroll > 1 || fit.hscroll > 1 || fit.bad.length) await page.screenshot({ path: path.join(SHOTS, 'FAIL-' + label.replace(/[^\w\u0E00-\u0E7F]+/g, '_') + '.png') });
    assert(fit.scroll <= 1, `${label}: หน้าเลื่อนขึ้นลงได้ (เกินจอ ${fit.scroll}px)`);
    assert(fit.hscroll <= 1, `${label}: หน้าเลื่อนข้างได้ (${fit.hscroll}px)`);
    assert(!fit.bad.length, `${label}: ปุ่มหลักไม่อยู่ในจอ/โดนทับ → ${fit.bad.join(' | ')}`);
}
async function shot(page, name) {
    const file = path.join(SHOTS, name + '.png');
    await page.screenshot({ path: file });
    return file;
}

(async () => {
    const server = await spawnServer({ COUP_ACTION_MS: '120000', COUP_RESPOND_MS: '120000', COUP_DECIDE_MS: '120000', MONGO_URL: '' });
    const base = server.baseUrl;
    let browser;
    for (let attempt = 0; attempt < 2 && !browser; attempt++) {
        browser = await chromium.launch({ headless: true, timeout: 60000 }).catch(e => { if (attempt) throw e; return null; });
    }
    const pages = [];
    try {
        const { players, roomId } = await newRoom(base, 6);
        players[0].socket.close(); players[1].socket.close();
        const p0 = await openPhone(browser, base, roomId, players[0]);
        const p1 = await openPhone(browser, base, roomId, players[1]);
        pages.push(p0, p1);
        const bots = players.slice(2);

        // 1. ตา p0 — เมนูแอ็กชันครบ 7 ปุ่มในจอ
        await waitPhase(p0, "s.phase === 'action' && s.isMyTurn", 'ตา p0');
        await assertOneScreen(p0, 'ตาเรา (เมนูแอ็กชัน)', ['.cp-action', '#myHand .cp-influence', '#cpExitBtn', '#toggleChat']);
        assert(await p0.$$eval('.cp-action', els => els.length) === 7, 'ต้องเห็นแอ็กชันครบ 7 ปุ่ม');
        await shot(p0, '1-action-mine');
        await assertOneScreen(p1, 'รอคนอื่น', ['#myHand .cp-influence', '.cp-player']);
        await shot(p1, '1-action-waiting');
        console.log('1. ตาเรา: เมนู 7 ปุ่ม + การ์ดในมือ อยู่ในจอเดียว ✓');

        // 1b. มือถือ: 🕘 แทน 📜 (ทุกเหตุการณ์มีแถวภาพ) · แถบบนหัวห้อง ≥44px ไม่ล้นที่ 390/360
        assert(!(await p1.isVisible('#cpLogOpen')), 'มือถือ: ไม่มีปุ่ม 📜 ซ้ำกับ 🕘');
        await checkHistory.checkFit(p0, { bar: '.cp-meta', label: 'coup/host/390', assert });
        await p0.setViewportSize({ width: 360, height: 740 });
        await delay(300);
        await checkHistory.checkFit(p0, { bar: '.cp-meta', label: 'coup/host/360', assert });
        await checkHistory(p0, { button: '#cpHistBtn', label: 'coup/start/360', assert, minRows: 1, require: [/เริ่มก่อน/, /▶ ตานี้/] });
        await p0.setViewportSize({ width: 390, height: 844 });
        await delay(300);
        console.log('1b. 🕘 ประวัติ + แถบบนพอดีจอ 390/360 ✓');

        // 2. p0 ขโมยจาก p1 → p1 ตอบโต้: ปล่อยผ่าน/ท้า/ขวาง + การ์ดในมือพร้อมกัน
        await p0.click('.cp-action[data-action="steal"]');
        await p0.waitForSelector(`[data-target="${players[1].id}"]`);
        await assertOneScreen(p0, 'เลือกเป้าหมาย (5 คน)', ['[data-target]', '[data-cancel-target]']);
        await shot(p0, '2a-pick-target');
        await p0.click(`[data-target="${players[1].id}"]`);
        await waitPhase(p1, "s.phase === 'respond' && s.availableResponses", 'p1 ตอบโต้');
        await assertOneScreen(p1, 'ตอบโต้ (โดนขโมย)', ['[data-respond="pass"]', '[data-respond="challenge"]', '[data-respond="block"]', '#myHand .cp-influence']);
        await shot(p1, '2b-respond-target');
        await assertOneScreen(p0, 'รอคนอื่นตอบ', ['#myHand .cp-influence', '.cp-player']);
        await shot(p0, '2c-respond-actor');
        await p1.click('[data-respond="pass"]');
        for (const b of bots) await ack(b.socket, 'coup_respond', { response: 'pass' });
        console.log('2. ตอบโต้: ปุ่มท้า/ผ่าน/ขวาง + การ์ดในมือ อยู่ในจอเดียว ✓');

        // 3. ตา p1: ทูต → ทุกคนผ่าน → เลือกเก็บการ์ด
        await waitPhase(p1, "s.phase === 'action' && s.isMyTurn", 'ตา p1');
        await p1.click('.cp-action[data-action="exchange"]');
        await waitPhase(p0, "s.phase === 'respond' && s.availableResponses", 'p0 ตอบทูต');
        await assertOneScreen(p0, 'ตอบโต้ (ทูต)', ['[data-respond="pass"]', '[data-respond="challenge"]', '#myHand .cp-influence']);
        await shot(p0, '3a-respond-other');
        await p0.click('[data-respond="pass"]');
        for (const b of bots) await ack(b.socket, 'coup_respond', { response: 'pass' });
        await waitPhase(p1, "s.phase === 'exchange' && s.pendingExchange && s.pendingExchange.options", 'p1 แลกการ์ด');
        await assertOneScreen(p1, 'แลกการ์ด', ['[data-exchange-index]', '#cpExchangeConfirm']);
        await shot(p1, '3b-exchange');
        await p1.click('#cpExchangeConfirm');
        console.log('3. แลกการ์ด: 4 ใบ + ปุ่มยืนยัน อยู่ในจอเดียว ✓');
        // 🕘 หลังแลก: แถวขโมย/ทูตไม่มีการ์ดใดเลย (การ์ดที่แลกเป็นความลับ) · payload meta ของการแลกไม่มีการ์ด
        await waitPhase(p0, "s.phase === 'action'", 'หลังแลก');
        for (const pg of [p0, p1]) {
            await checkHistory(pg, {
                button: '#cpHistBtn', label: 'coup/after-exchange', assert, minRows: 5,
                require: [/ขโมย/, /จั่ว 2 ใบมาแลก/, /แลกเสร็จ/],
                forbidSel: ['[data-kind="exchange"] .hs-tag.is-gold', '[data-kind="exchanged"] .hs-tag.is-gold']
            });
        }
        const exMeta = (await stateOf(p0)).history.filter(h => h.meta && /^exchange/.test(h.meta.ev)).map(h => h.meta);
        assert(exMeta.length >= 2 && exMeta.every(m => !m.card && !m.cards && !m.options), 'payload: meta การแลกไม่มีการ์ด');
        const hist3 = (await stateOf(p0)).history;
        assert(hist3.filter(h => h.meta && h.meta.by).every(h => h.meta.name) && hist3.filter(h => h.meta && h.meta.target).every(h => h.meta.targetName), 'payload: meta เก็บชื่อคนทำ/เป้า (คนที่ออกแล้วยังมีชื่อ)');
        assert(hist3.length <= 40, 'payload: ส่งประวัติไม่เกิน 40 แถว');

        // 4. socket 4 คนรับรายได้ → ตา p0 บลัฟ → socket ท้า → p0 เลือกหงาย
        for (const b of bots) {
            await delay(300);
            const r = await ack(b.socket, 'coup_submitAction', { actionId: 'income' });
            assert(r && r.success !== false, 'socket รับรายได้ไม่ได้: ' + JSON.stringify(r));
        }
        await waitPhase(p0, "s.phase === 'action' && s.isMyTurn", 'ตา p0 รอบสอง');
        const held = (await stateOf(p0)).self.influence.map(c => c.id);
        const bluff = !held.includes('duke') ? 'tax' : (!held.includes('ambassador') ? 'exchange' : 'steal');
        await p0.click(`.cp-action[data-action="${bluff}"]`);
        if (bluff === 'steal') await p0.click(`[data-target="${bots[0].id}"]`);
        await delay(700);
        await ack(bots[0].socket, 'coup_respond', { response: 'challenge' });
        await waitPhase(p0, "s.phase === 'lose-influence' && s.pendingLoss && s.pendingLoss.isMe", 'p0 หงายการ์ด');
        await p0.click('[data-loss-pick] >> nth=0');
        await delay(300);
        await assertOneScreen(p0, 'เลือกหงายการ์ด', ['[data-loss-pick]', '#cpLossConfirm', '#myHand .cp-influence']);
        await shot(p0, '4a-lose-influence');
        await assertOneScreen(p1, 'รอคนหงาย', ['#myHand .cp-influence']);
        await shot(p1, '4b-lose-waiting');
        await p0.click('#cpLossConfirm');
        await waitPhase(p0, "s.phase !== 'lose-influence'", 'หลังหงาย');
        await assertOneScreen(p0, 'หลังเสียการ์ด 1 ใบ', ['#myHand .cp-influence']);
        await shot(p0, '4c-after-loss');
        console.log('4. หงายการ์ด: ตัวเลือก + ปุ่มยืนยัน อยู่ในจอเดียว ✓');
        // 🕘 ท้า + หงาย: ใครท้าใคร ผลท้า และการ์ดที่หงาย (เปิดหน้าแล้ว) · ใหม่→เก่า
        await checkHistory(p1, {
            button: '#cpHistBtn', label: 'coup/after-challenge', assert, minRows: 8,
            require: [/ไม่มี (ดยุค|นักฆ่า|กัปตัน|ทูต|ท่านหญิง)/, /เสียการ์ด/, /อ้าง /], shot: path.join(SHOTS, 'hist-after-challenge-390.png')
        });
        const turnOrder = await p1.evaluate(() => [...document.querySelectorAll('.hs-hand[data-turn]')].map(e => Number(e.dataset.turn)));
        assert(turnOrder.every((t, i) => i === 0 || t < turnOrder[i - 1]), 'ตาเรียงใหม่→เก่า ' + turnOrder.join(','));

        assert(p0.jsErrors.length === 0 && p1.jsErrors.length === 0, 'JS error: ' + [...p0.jsErrors, ...p1.jsErrors].join(' | '));
        bots.forEach(b => b.socket.close());

        // 5. ห้อง 2 คนเล่นจนจบ → หน้าสรุปผล
        const duo = await newRoom(base, 2);
        duo.players[0].socket.close();
        const host = await openPhone(browser, base, duo.roomId, duo.players[0]);
        pages.push(host);
        const foe = duo.players[1];
        for (let guard = 0; guard < 60; guard++) {
            const st = await stateOf(host);
            if (st.phase === 'finished') break;
            if (st.phase === 'lose-influence' && !st.pendingLoss.isMe) {
                await ack(foe.socket, 'coup_loseInfluence', { cardId: foe.last().self.influence[0].id });
            } else if (st.phase === 'respond' && st.pendingAction.actorId === duo.players[0].id) {
                await ack(foe.socket, 'coup_respond', { response: 'pass' });
            } else if (st.phase === 'action' && !st.isMyTurn) {
                await ack(foe.socket, 'coup_submitAction', { actionId: 'income' });
            } else if (st.phase === 'action' && st.isMyTurn) {
                if (st.self.coins >= 7) {
                    await host.click('.cp-action[data-action="coup"]');
                    await host.click(`[data-target="${foe.id}"]`);
                    await delay(300);
                    if (guard < 30) await assertOneScreen(host, 'ยืนยันรัฐประหาร', ['[data-confirm-target]', '[data-cancel-target]']);
                    await shot(host, '5a-coup-confirm');
                    await host.click('[data-confirm-target]');
                } else {
                    await host.click('.cp-action[data-action="tax"]');
                }
            }
            await delay(500);
        }
        await waitPhase(host, "s.phase === 'finished'", 'จบเกม');
        // หน้าจบโพเดียม (public/js/endGame.js): อันดับตามลำดับตกรอบ + เล่นอีก/กลับห้อง จอเดียว
        await checkPodium(host, 'coup-podium-host', { host: true });
        const podRanks = await host.$$eval('#egEnd .eg-pod', els => els.length);
        assert(podRanks >= 2 && podRanks <= 3, 'โพเดียม Coup ต้องมี 2-3 อันดับ: ' + podRanks);
        await checkHostBackConfirm(host, 'coup-host-back');
        await dismissPodium(host);
        await assertOneScreen(host, 'จบเกม', ['#cpBackLobbyBtn', '#cpRestartBtn']);
        await shot(host, '5b-finished');
        // 🕘 จบเกม 360: ผู้ชนะ + รัฐประหาร + ตกรอบ · รีเฟรชแล้วยังอยู่ (state ห้อง)
        await host.setViewportSize({ width: 360, height: 740 });
        await delay(300);
        await checkHistory.checkFit(host, { bar: '.cp-meta', label: 'coup/finished/360', assert });
        const finInfo = await checkHistory(host, {
            button: '#cpHistBtn', label: 'coup/finished/360', assert, minRows: 4,
            require: [/ผู้ชนะ/, /โค่น/, /ตกรอบ/], shot: path.join(SHOTS, 'hist-finished-360.png')
        });
        await host.reload({ waitUntil: 'domcontentloaded' });
        await waitPhase(host, "s.phase === 'finished'", 'จบเกมหลังรีเฟรช');
        await delay(600);
        await dismissPodium(host);
        await host.click('#cpHistBtn');
        await host.waitForSelector('.hs:not([hidden]) .hs-row', { timeout: 5000 });
        assert((await host.$$('.hs:not([hidden]) .hs-row')).length === finInfo.rows, 'รีเฟรชแล้วประวัติครบเท่าเดิม');
        await host.keyboard.press('Escape');
        assert(host.jsErrors.length === 0, 'JS error: ' + host.jsErrors.join(' | '));
        foe.socket.close();
        console.log('5. จบเกม: ผลการแข่งขัน + ปุ่มกลับห้อง อยู่ในจอ ✓');

        console.log(`\n✅ COUP MOBILE จอเดียวจบ ผ่าน ${checks} checks · ภาพ: ${SHOTS}`);
    } finally {
        await Promise.all(pages.map(p => p.context().close().catch(() => {})));
        if (browser) await browser.close().catch(() => {});
        await stopServer(server);
    }
    process.exit(0);
})().catch(e => { console.error('❌ COUP MOBILE', e.message); process.exit(1); });

'use strict';
/**
 * ไพ่ทิ้งสี: ตรวจการแตะ/ลงคู่/ปุ่มเหลือใบเดียว บนหน้ากระดานจริง โดยคุมไพ่ด้วย colorcards-sim (กติกาจาก engine จริง)
 * เรียกจาก browser-colorcards.js — รันเฉพาะส่วนนี้: CC_ONLY=ux npm run smoke:colorcards:browser
 */
const path = require('path');
const { randomUUID } = require('crypto');
const sim = require('./colorcards-sim');
const delay = ms => new Promise(r => setTimeout(r, ms));

const H7 = ['r3', 'r7', 'y7', 'g2', 'b9', 'bs', 'w'];
const H12 = ['r1', 'r7', 'y7', 'g7', 'y4', 'g4', 'bs', 'rs', 'b2', 'gd', 'w', 'f'];
const H20 = ['r1', 'r3', 'r7', 'r9', 'rs', 'y2', 'y4', 'y7', 'yd', 'g0', 'g3', 'g6', 'g8', 'gv', 'b1', 'b5', 'b7', 'bs', 'w', 'f'];
const NAMES = ['ฉัน', 'สมศักดิ์ทิ้งไพ่แดง', 'มายด์', 'โอ๊ต', 'บอทมะลิ', 'บอทข้าวหอม', 'แพรว', 'บอทส้มโอ'];

/** ทุกใบมีพื้นที่แตะ 44×44 ตรงกลางที่ไม่มีอะไรทับ และอยู่ในจอ */
function hitTest(page) {
    return page.evaluate(() => {
        const bad = [];
        const cards = [...document.querySelectorAll('#ccHand .cc-card')];
        cards.forEach(el => {
            const r = el.getBoundingClientRect();
            const cx = r.left + r.width / 2;
            const cy = r.top + r.height / 2;
            for (const dx of [-21.5, -11, 0, 11, 21.5]) for (const dy of [-21.5, -11, 0, 11, 21.5]) {
                const hit = document.elementFromPoint(cx + dx, cy + dy);
                if (!hit || hit.closest('.cc-card') !== el) { bad.push(el.dataset.name + ' @' + dx + ',' + dy + ' → ' + (hit && (hit.id || hit.className))); return; }
            }
        });
        return {
            n: cards.length, bad: bad.slice(0, 4),
            scroll: document.scrollingElement.scrollHeight - window.innerHeight,
            sideways: document.scrollingElement.scrollWidth - window.innerWidth,
            handScroll: document.getElementById('ccHand').classList.contains('is-scroll'),
            pile: (() => { const p = document.querySelector('#ccPile').getBoundingClientRect(); const t = document.getElementById('ccTable').getBoundingClientRect(); return p.height >= 60 && p.top >= t.top - 4 && p.bottom <= t.bottom + 4; })()
        };
    });
}
const center = (page, name) => page.evaluate(n => {
    const el = [...document.querySelectorAll('#ccHand .cc-card')].find(e => e.dataset.name === n);
    const r = el.getBoundingClientRect();
    return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
}, name);
async function tap(page, name, settle = 330) { const p = await center(page, name); await page.mouse.click(p.x, p.y); await delay(settle); }
async function swipeUp(page, name) {
    const p = await center(page, name);
    await page.mouse.move(p.x, p.y); await page.mouse.down();
    await page.mouse.move(p.x, p.y - 40, { steps: 3 }); await page.mouse.move(p.x, p.y - 80, { steps: 3 });
    await page.mouse.up(); await delay(330);
}
const picked = page => page.evaluate(() => [...document.querySelectorAll('#ccHand .cc-card.is-selected')]
    .map(el => ({ name: el.dataset.name, badge: (el.querySelector('.cc-badge') || {}).textContent || '' }))
    .sort((a, b) => (a.badge === 'บนสุด') - (b.badge === 'บนสุด') || Number(a.badge) - Number(b.badge)).map(x => x.name).join(' > '));
const text = (page, sel) => page.evaluate(s => { const e = document.querySelector(s); return e ? e.innerText.replace(/\s+/g, ' ').trim() : ''; }, sel);
const topName = page => page.locator('#ccPile .cc-card.is-top').getAttribute('aria-label');
const plays = s => s.sent.filter(x => x.ev === 'colorcards_play').map(x => x.payload);
const handBox = page => page.evaluate(() => [...document.querySelectorAll('#ccHand .cc-card')].map(e => { const r = e.getBoundingClientRect(); return e.dataset.id + ':' + Math.round(r.left) + ',' + Math.round(r.top); }).join('|'));

async function run({ browser, base, socket, ack, SHOTS, assert, layoutProblems, ignore }) {
    const id = randomUUID();
    const s0 = socket;
    s0.emit('initPlayer', id);
    await delay(300);
    const room = await ack(s0, 'createRoom', { playerId: id, name: 'ไพ่ทิ้งสี', gameMode: 'colorcards', maxPlayers: 4 });
    assert(room && room.success, 'สร้างห้อง UX ไม่ได้');
    s0.emit('setRoom', { roomId: room.roomId, playerId: id });
    assert((await ack(s0, 'colorcards_addBots', { roomId: room.roomId, count: 1 })).success, 'เพิ่มบอทไม่ได้');
    assert((await ack(s0, 'startGameFromLobby', { roomId: room.roomId })).success, 'เริ่มเกมไม่ได้');
    await delay(3600);
    const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, hasTouch: true, isMobile: true });
    await ctx.addInitScript(() => { try { sessionStorage.setItem('insiderPromoSeen', '1'); localStorage.setItem('ig-firstplay-colorcards', '1'); localStorage.setItem('ccSound', 'off'); } catch (e) { /* ignore */ } });
    const page = await ctx.newPage();
    const errors = [];
    page.on('pageerror', e => errors.push(e.message));
    page.on('console', m => { if (m.type() === 'error' && !ignore.test(m.text())) errors.push(m.text()); });
    await sim.install(page);
    await page.goto(`${base}/?playerId=${id}`, { waitUntil: 'domcontentloaded' });
    await page.goto(`${base}/game/${room.roomId}?playerId=${id}`, { waitUntil: 'domcontentloaded' });
    await page.waitForSelector('#ccHand .cc-card', { timeout: 15000 });
    await page.addStyleTag({ content: '#ppTermsBar { display: none !important; }' }); // แถบข้อตกลงของเว็บ (หายเองใน 8 วิ)
    const deal = async (opts, settle = 650) => { const t = await sim.attach(page, { me: id, ...opts }); await delay(settle); return t; };
    const shot = name => page.screenshot({ path: path.join(SHOTS, 'ux-' + name + '.png') });
    try {
        // ---- 1. พื้นที่แตะ ----
        for (const [w, h] of [[360, 640], [360, 740], [390, 844], [667, 375], [844, 390]]) {
            await page.setViewportSize({ width: w, height: h });
            await delay(200);
            for (const players of [2, 4, 8]) {
                for (const hand of [H7, H12, H20]) {
                    const tag = `${w}×${h} ${players} คน มือ ${hand.length}`;
                    await deal({ hand, top: 'r5', names: NAMES.slice(0, players), target: players === 4 ? 500 : 0 });
                    for (const sel of [false, true]) {
                        if (sel) await tap(page, 'แดง 7');
                        const t = await hitTest(page);
                        if (t.bad.length || t.scroll > 1 || t.handScroll || !t.pile) await shot('FAIL-hit');
                        assert(t.n === hand.length && !t.bad.length, `${tag}${sel ? ' (เลือกชุด)' : ''}: พื้นที่แตะ 44×44 ถูกบัง ${t.bad.join(' | ')}`);
                        assert(t.scroll <= 1 && t.sideways <= 1 && !t.handScroll, `${tag}: ต้องไม่มีการเลื่อน ${JSON.stringify(t)}`);
                        assert(t.pile, `${tag}: กองทิ้งเห็นเต็มใบในโต๊ะ`);
                    }
                    const probs = await layoutProblems(page);
                    assert(!probs.length, `${tag} layout: ${probs.join(' | ')}`);
                }
            }
        }
        // เกิน 20 ใบมาก ๆ: เลื่อนเฉพาะในมือ หน้าไม่เลื่อน
        await page.setViewportSize({ width: 360, height: 640 });
        await deal({ hand: H20.concat(['r2', 'r4', 'r6', 'r8', 'y1', 'y3', 'y5', 'g1', 'g9', 'b3', 'b4', 'b6']), top: 'r5' });
        const huge = await hitTest(page);
        assert(huge.handScroll && huge.scroll <= 1, 'มือ 32 ใบ: เลื่อนเฉพาะมือ หน้าไม่เลื่อน');
        await page.setViewportSize({ width: 390, height: 844 });
        await delay(200);
        console.log('U1. ทุกใบแตะได้ 44×44 ไม่มีอะไรทับ: มือ 7/12/20 × 2/4/8 คน × 5 ขนาดจอ (รวมตอนเลือกชุด) · ไม่มีการเลื่อน ✓');

        // ---- 2. แตะค้างอยู่แล้ว state เข้ามา ----
        let t = await deal({ hand: H7, top: 'r5' });
        let pt = await center(page, 'แดง 3');
        await page.mouse.move(pt.x, pt.y); await page.mouse.down();
        t.hand.push(t.state.drawPile.pop()); // มือเปลี่ยนจำนวน ไพ่ย้ายที่ระหว่างนิ้วแตะ
        t.state.step += 1;
        for (let i = 0; i < 3; i += 1) { await sim.push(page); await delay(40); }
        await page.mouse.up(); await delay(300);
        assert(await picked(page) === 'แดง 3', 'แตะที่คร่อม state ใหม่ยังเลือกใบเดิม: ' + await picked(page));
        const btn = await page.locator('#ccPlayBtn').boundingBox();
        await page.mouse.move(btn.x + btn.width / 2, btn.y + btn.height / 2); await page.mouse.down();
        await sim.push(page); await delay(40); await sim.push(page);
        await page.mouse.up(); await delay(300);
        assert(plays(t).length === 1, 'กดปุ่มคร่อม state ใหม่ยังส่งคำสั่ง');
        // ช้า: กดเหลือใบเดียวแล้วลงไพ่ทันที ต้องไปทั้งสองคำสั่ง · กดซ้ำต้องมีคำตอบ
        t = await deal({ hand: ['r7', 'b2'], top: 'r5' });
        t.latency = 500;
        await tap(page, 'แดง 7', 120);
        await page.locator('#ccCallBtn').click();
        await page.locator('#ccPlayBtn').click();
        await page.locator('#ccPlayBtn').click().catch(() => {});
        assert(/กำลังส่ง/.test(await text(page, '#ccHint')), 'กดซ้ำระหว่างรอ ต้องบอกว่ากำลังส่ง');
        await delay(1400);
        assert(t.sent.map(x => x.ev).join() === 'colorcards_call,colorcards_play', 'กดบอกแล้วลงต่อทันที ไปครบสองคำสั่ง: ' + t.sent.map(x => x.ev));
        assert(t.state.seats[0].called && !t.state.catchWindow, 'บอกทันก่อนลง = ไม่โดนจับ');
        console.log('U2. แตะคร่อม state update ไม่หาย · กดบอก+ลงติดกันไปครบ · กดซ้ำมีคำตอบ ✓');

        // ---- 3. ลงคู่ ----
        t = await deal({ hand: H7, top: 'r5' });
        assert(await text(page, '#ccHand .cc-set-tag.is-live') === '×2', 'เห็น ×2 ก่อนแตะ');
        assert(/มีคู่/.test(await text(page, '#ccActions')), 'แถวปุ่มบอกว่ามีคู่');
        await shot('pair-before-390');
        await tap(page, 'แดง 7');
        assert(await picked(page) === 'แดง 7 > เหลือง 7', 'แตะเดียวหยิบทั้งคู่: ' + await picked(page));
        const side = await page.evaluate(() => { const r = [...document.querySelectorAll('#ccHand .is-selected')].map(e => e.getBoundingClientRect()).sort((a, b) => a.left - b.left); return { dy: Math.abs(r[0].top - r[1].top), gap: r[1].left - r[0].right }; });
        assert(side.dy < 2 && side.gap >= 0 && side.gap < 12, 'คู่อยู่ติดกัน ' + JSON.stringify(side));
        assert(!t.sent.length, 'แตะอย่างเดียวไม่ส่งอะไร');
        const size = await page.evaluate(() => ['ccPlayBtn', 'ccPlayOneBtn'].map(i => { const e = document.getElementById(i); const r = e.getBoundingClientRect(); return { w: r.width, h: r.height, minis: e.querySelectorAll('.cc-mini').length }; }));
        assert(size[0].minis === 2 && size[1].minis === 1 && size[0].w > size[1].w * 1.5 && size[1].h >= 48 && size[1].w >= 64, 'ปุ่มลงคู่ใหญ่กว่า เห็นไพ่จริง · ใบเดียวยังกดง่าย ' + JSON.stringify(size));
        await shot('pair-picked-390');
        await page.locator('#ccPlayBtn').click(); await delay(400);
        assert(plays(t).length === 1 && plays(t)[0].cardIds.length === 2 && await topName(page) === 'เหลือง 7', 'แตะ + ปุ่ม = ลงสองใบ');

        // เปลี่ยนสีบนสุดด้วยแตะเดียว (ลงได้ทั้งสองใบ)
        t = await deal({ hand: ['r7', 'y7', 'g2', 'b9', 'w'], top: 'b7' });
        await tap(page, 'แดง 7');
        assert(await picked(page) === 'แดง 7 > เหลือง 7', 'ใบที่แตะลงก่อน');
        await tap(page, 'แดง 7');
        assert(await picked(page) === 'เหลือง 7 > แดง 7', 'แตะใบในคู่ = สลับสีบนสุด');
        assert(/สีต่อไป แดง/.test(await text(page, '#ccPlayBtn')), 'ปุ่มบอกสีต่อไป');
        await swipeUp(page, 'เหลือง 7');
        assert(plays(t).length === 1 && plays(t)[0].cardIds.length === 2 && await topName(page) === 'แดง 7', 'ปัดชุดที่ยกขึ้น = ลงทั้งชุด');

        // แตะรัว/ปัดใบที่ยังไม่ยก ไม่มีวันลงใบเดียว
        t = await deal({ hand: H7, top: 'r5' });
        for (let i = 0; i < 5; i += 1) await tap(page, i % 2 ? 'เหลือง 7' : 'แดง 7', 60);
        await delay(300);
        assert(!t.sent.length && (await picked(page)).includes(' > '), 'แตะรัว 5 ครั้งไม่ส่งอะไร ยังเป็นคู่');
        t = await deal({ hand: H7, top: 'r5' });
        await swipeUp(page, 'แดง 7');
        assert(!t.sent.length && await picked(page) === 'แดง 7 > เหลือง 7', 'ปัดใบที่มีคู่ครั้งแรก = ยกชุด ยังไม่ลง');
        // ใบที่ลงเองไม่ได้: ยกชุดโดยให้ใบนั้นอยู่บนสุด · สลับไม่ได้ต้องบอกเหตุผล
        t = await deal({ hand: H7, top: 'r5' });
        await tap(page, 'เหลือง 7');
        assert(await picked(page) === 'แดง 7 > เหลือง 7', 'แตะใบที่ลงเองไม่ได้ = ไปอยู่บนสุด');
        await tap(page, 'แดง 7');
        assert(/ต้องลงก่อน/.test(await text(page, '#ccHint')) && await picked(page) === 'แดง 7 > เหลือง 7', 'สลับผิดกติกา → บอกเหตุผล');
        await page.locator('#ccPlayOneBtn').click(); await delay(350);
        assert(plays(t).length === 1 && !plays(t)[0].cardIds && await topName(page) === 'แดง 7' && t.hand.length === 6, 'ปุ่มใบเดียว ลงใบเดียวจริง');

        // ตอง: เลือกสีบนสุด · เอาออก · ใส่กลับ
        t = await deal({ hand: H12, top: 'r5' });
        await tap(page, 'แดง 7');
        assert((await picked(page)).split(' > ').length === 3 && /ลง 3 ใบ/.test(await text(page, '#ccPlayBtn')), 'ตองหยิบครบ 3');
        await tap(page, 'เหลือง 7');
        assert(await picked(page) === 'แดง 7 > เขียว 7 > เหลือง 7', 'แตะใบกลาง → ขึ้นบนสุด: ' + await picked(page));
        await shot('triple-390');
        await tap(page, 'เหลือง 7');
        assert(await picked(page) === 'แดง 7 > เขียว 7', 'แตะใบบนสุดของตอง = เก็บใบนั้นไว้');
        await tap(page, 'เหลือง 7');
        assert((await picked(page)).endsWith('เหลือง 7'), 'แตะอีกที = ใส่กลับ');
        await page.locator('#ccPlayBtn').click(); await delay(400);
        assert(t.hand.length === 9 && await topName(page) === 'เหลือง 7', 'ลง 3 ใบตามลำดับที่เห็น');

        // 4 ใบ / ข้าม / กลับทิศ / +2 (ซ้อน)
        const cases = [
            [{ hand: ['r7', 'y7', 'g7', 'b7', 'w'], top: 'r5' }, 'แดง 7', 4, /ลง 4 ใบ/],
            [{ hand: ['rs', 'bs', 'g1', 'g2'], top: 'r5' }, 'แดง ข้าม', 2, /ข้าม 2 คน/],
            [{ hand: ['rv', 'bv', 'g1', 'g2'], top: 'r5' }, 'แดง กลับทิศ', 2, /ทิศเดิม/],
            [{ hand: ['rd', 'bd', 'g1', 'g2'], top: 'r5' }, 'แดง +2', 2, /จั่ว 4/],
            [{ hand: ['rd', 'bd', 'g1', 'f'], top: 'gd', pending: 2, stacking: true }, 'น้ำเงิน +2', 2, /ค้าง \+6/]
        ];
        for (const [opts, name, n, note] of cases) {
            t = await deal(opts);
            await tap(page, name);
            assert(note.test(await text(page, '#ccPlayBtn')), `${name} ×${n}: ปุ่มบอกผล "${await text(page, '#ccPlayBtn')}"`);
            if (opts.pending) { assert(await text(page, '#ccDeckDue') === '+2', 'กองจั่วโชว์ +2 ที่ค้าง'); await shot('stack-390'); }
            await page.locator('#ccPlayBtn').click(); await delay(350);
            assert(plays(t).length === 1 && t.hand.length === opts.hand.length - n, `${name} ลงได้ ${n} ใบ`);
        }
        // ห้องปิดลงหลายใบ: ไม่มีป้าย ×2 · แตะซ้ำ = ลงแบบเดิม
        t = await deal({ hand: H7, top: 'r5', multi: false });
        assert(await page.locator('.cc-set-tag').count() === 0, 'ห้องลงทีละใบ ไม่มีป้าย ×2');
        await tap(page, 'แดง 7');
        assert(await picked(page) === 'แดง 7' && await page.locator('#ccPlayOneBtn').count() === 0, 'ห้องลงทีละใบ เลือกใบเดียว');
        await tap(page, 'แดง 7');
        assert(plays(t).length === 1, 'ไม่มีคู่: แตะซ้ำ = ลง');
        console.log('U3. ลงคู่: เห็น ×2 ก่อนแตะ · แตะ+ปุ่ม · สลับสี · ปัด · ตอง/สี่ใบ/ข้าม/กลับทิศ/+2 ซ้อน · แตะรัวไม่หลุดลงใบเดียว ✓');

        // ---- 4. เหลือใบเดียว ----
        const callInfo = () => page.evaluate(() => {
            const b = document.getElementById('ccCallBtn');
            if (!b) return null;
            const r = b.getBoundingClientRect();
            const hit = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
            const lum = c => { const cv = document.createElement('canvas'); cv.width = cv.height = 1; const x = cv.getContext('2d'); x.fillStyle = c; x.fillRect(0, 0, 1, 1); const d = x.getImageData(0, 0, 1, 1).data; const f = v => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; }; return 0.2126 * f(d[0]) + 0.7152 * f(d[1]) + 0.0722 * f(d[2]); };
            const cs = getComputedStyle(b);
            const a = lum(cs.backgroundColor); const c = lum(cs.color);
            const hand = document.getElementById('ccHand').getBoundingClientRect();
            return { w: b.offsetWidth, h: b.offsetHeight, cy: r.top + r.height / 2, hit: !!(hit && b.contains(hit)), contrast: (Math.max(a, c) + 0.05) / (Math.min(a, c) + 0.05), vw: innerWidth, vh: innerHeight, gap: hand.top - r.bottom, ring: !!b.querySelector('.cc-count'), text: b.innerText };
        });
        for (const [w, h] of [[360, 640], [390, 844], [844, 390]]) {
            await page.setViewportSize({ width: w, height: h }); await delay(200);
            t = await deal({ hand: ['r7', 'b2'], top: 'r5', turn: 1 });
            assert(!(await callInfo()), 'ยังไม่ถึงตา ไม่มีปุ่ม');
            const before = await handBox(page);
            t.setTurn(0);
            await sim.push(page); await delay(450);
            const pre = await callInfo();
            const tagS = `${w}×${h}`;
            assert(pre && pre.hit && /เหลือใบเดียว!/.test(pre.text), tagS + ' ก่อนลง: ปุ่มโผล่ใน 1 วิ ไม่ถูกบัง');
            assert(pre.h >= 60 && pre.w >= Math.min(300, pre.vw * (w > h ? 0.4 : 0.8)), tagS + ' ปุ่มใหญ่ ' + JSON.stringify(pre));
            assert(pre.contrast >= 4.5, tagS + ' คอนทราสต์ ' + pre.contrast.toFixed(2));
            assert(pre.cy > pre.vh * (w > h ? 0.2 : 0.5) && pre.gap >= 40, tagS + ' อยู่เหนือมือในระยะนิ้วโป้ง แยกจากไพ่ ' + JSON.stringify(pre));
            assert(await handBox(page) === before, tagS + ' ปุ่มโผล่แล้วมือไม่ขยับ');
            await shot(`call-before-${w}`);
            await tap(page, 'แดง 7'); await page.locator('#ccPlayBtn').click(); await delay(500);
            const post = await callInfo();
            assert(post && post.hit && post.ring, tagS + ' หลังลง: ปุ่มแดงพร้อมวงนับถอยหลัง');
            assert(Math.abs(post.cy - pre.cy) < 4 && post.h === pre.h, tagS + ` ปุ่มอยู่ที่เดิมทั้งสองจังหวะ ${pre.cy} / ${post.cy}`);
            assert(!t.sent.some(x => x.ev === 'colorcards_call') && !t.state.seats[0].called, 'ไม่กดให้เอง');
            await shot(`call-after-${w}`);
            await page.locator('#ccCallBtn').click(); await delay(350);
            assert(t.state.seats[0].called && !(await callInfo()) && /บอกแล้ว/.test(await text(page, '#ccCall')), tagS + ' กดแล้วขึ้นว่าบอกแล้ว');
        }
        await page.setViewportSize({ width: 390, height: 844 }); await delay(200);
        // ลงคู่แล้วจะเหลือใบเดียว: ปุ่มขึ้นตอนเลือกคู่
        t = await deal({ hand: ['r7', 'y7', 'g2'], top: 'r5' });
        assert(!(await callInfo()), 'มือ 3 ใบ ยังไม่เลือก = ยังไม่ขึ้น');
        await tap(page, 'แดง 7');
        assert((await callInfo())?.hit, 'เลือกคู่แล้วจะเหลือใบเดียว → ปุ่มขึ้น');
        await page.locator('#ccPlayBtn').click(); await delay(4600);
        assert(!(await callInfo()), 'พ้นเวลาโดนจับแล้ว ปุ่มหายไปเอง');
        // จับคนอื่น
        t = await deal({ hand: H7, top: 'r5', turn: 1 });
        const beforeCatch = await handBox(page);
        const seat = t.state.seats[1];
        seat.hand = seat.hand.slice(0, 1);
        t.state.catchWindow = { playerId: seat.playerId, openedAt: Date.now(), until: Date.now() + 4000 };
        await sim.push(page); await delay(350);
        assert(await page.locator('#ccCatchBtn').isVisible() && await handBox(page) === beforeCatch, 'ปุ่มจับได้โผล่โดยมือไม่ขยับ');
        await page.locator('#ccCatchBtn').click(); await delay(350);
        assert(seat.hand.length === 3, 'จับได้ → จั่ว 2');
        console.log('U4. ปุ่มเหลือใบเดียว: ใหญ่ คอนทราสต์พอ ที่เดิมทั้งก่อน/หลังลง มือไม่ขยับ นับถอยหลัง ไม่กดให้เอง ✓');

        // ---- 5. ไวลด์ / จั่วแล้วลงได้ / โดน +4 ----
        t = await deal({ hand: H7, top: 'r5' });
        await tap(page, 'เปลี่ยนสี'); await page.locator('#ccPlayBtn').click(); await delay(350);
        assert(await text(page, '#ccPickerGrid button[data-color="b"] .cc-picker-n') === '2', 'ตัวเลือกสีบอกว่าถือสีนั้นกี่ใบ');
        await page.locator('#ccPickerGrid button[data-color="g"]').click(); await delay(400);
        assert(await text(page, '#ccState') === 'สีตอนนี้ เขียว' || /เขียว/.test(await text(page, '#ccState')), 'สีหลังไวลด์ขึ้นบนโต๊ะ');
        t = await deal({ hand: ['g2', 'b9', 'y1'], top: 'r5', draw: ['r8'] });
        const d = await page.locator('#ccDrawBtn').boundingBox();
        await page.mouse.click(d.x + 30, d.y + 25); await delay(90); await page.mouse.click(d.x + 30, d.y + 25);
        await delay(300);
        assert(!t.sent.some(x => x.ev === 'colorcards_pass') && await page.locator('#ccPlayDrawnBtn').isVisible(), 'แตะจั่วเบิ้ล ไม่กลายเป็นผ่าน');
        await delay(300); await page.locator('#ccPassBtn').click(); await delay(300);
        assert(t.sent.some(x => x.ev === 'colorcards_pass'), 'เก็บไว้ = ผ่าน');

        // ---- 6. โดน +4 / จบรอบ / เน็ตหลุด ----
        for (const reducedMotion of ['no-preference', 'reduce']) {
            await page.emulateMedia({ reducedMotion });
            t = await deal({ hand: H7, top: 'r5', turn: 2 });
            const f = t.state.drawPile.concat(t.state.seats[1].hand).find(c => sim.engine.getCard(c).kind === 'd4');
            t.state.drawPile = t.state.drawPile.filter(c => c !== f);
            t.state.seats[1].hand = t.state.seats[1].hand.filter(c => c !== f);
            t.state.seats[2].hand.push(f);
            t.run('colorcards_play', { cardId: f, color: 'b' }, t.state.seats[2].playerId);
            await sim.push(page); await delay(700);
            const hit = await page.evaluate(() => { const b = document.getElementById('ccBanner'); return { t: b.innerText, o: Number(getComputedStyle(b).opacity) }; });
            assert(/โดน \+4/.test(hit.t) && /จาก บอทข้าวหอม/.test(hit.t) && hit.o > 0.9, `โดน +4 บอกชัดว่าใครทำ (${reducedMotion}) ` + JSON.stringify(hit));
        }
        await page.emulateMedia({ reducedMotion: 'no-preference' });
        for (const [w, h] of [[360, 640], [390, 844], [667, 375]]) {
            await page.setViewportSize({ width: w, height: h }); await delay(200);
            t = await deal({ hand: ['r7'], top: 'r5', names: NAMES, target: 500, others: 9 });
            await tap(page, 'แดง 7'); await page.locator('#ccPlayBtn').click(); await delay(600);
            const end = await page.evaluate(() => { const b = document.getElementById('ccNextBtn').getBoundingClientRect(); const ti = document.getElementById('ccSheetTitle').getBoundingClientRect(); const c = document.getElementById('toggleChat').getBoundingClientRect(); const e = document.elementFromPoint(b.left + b.width / 2, b.top + b.height / 2); return { bottom: b.bottom, vh: innerHeight, hit: e && e.id, overlap: c.bottom > ti.top && c.top < ti.bottom && c.right > ti.left + ti.width * 0.25 && c.left < ti.right - ti.width * 0.25 }; });
            await shot(`roundend-8p-${w}`);
            assert(end.bottom <= end.vh && end.hit === 'ccNextBtn' && !end.overlap, `จบรอบ 8 คน ${w}×${h}: ปุ่มรอบต่อไปอยู่ในจอ ` + JSON.stringify(end));
        }
        await page.setViewportSize({ width: 390, height: 844 }); await delay(200);
        t = await deal({ hand: H7, top: 'r5' });
        await page.evaluate(() => window.__sock.disconnect());
        await delay(150);
        assert(await page.locator('#connectionStatus').isVisible(), 'เน็ตหลุดมีป้ายบอก');
        await tap(page, 'แดง 7'); await page.locator('#ccPlayBtn').click(); await delay(250);
        assert(!t.sent.length && /เน็ตหลุด/.test(await text(page, '#ccHint')) && (await picked(page)).includes(' > '), 'ลงไพ่ตอนเน็ตหลุด → บอก และไพ่ที่เลือกยังอยู่');
        await shot('offline-390');
        await page.evaluate(() => window.__sock.connect());
        await page.waitForFunction(() => window.__sock.connected && getComputedStyle(document.getElementById('connectionStatus')).display === 'none', null, { timeout: 8000 });
        await delay(300);
        await page.locator('#ccPlayBtn').click(); await delay(350);
        assert(plays(t).length === 1, 'ต่อกลับมาแล้วลงต่อได้ทันที');
        assert(!/\buno\b/i.test(await page.evaluate(() => document.documentElement.innerText)), 'ไม่มีชื่อเครื่องหมายการค้าบนหน้า');
        assert(!errors.length, 'UX page error: ' + errors.slice(0, 3).join(' | '));
        console.log('U5. ไวลด์บอกจำนวนสีที่ถือ · จั่วเบิ้ลไม่กลายเป็นผ่าน · โดน +4 บอกว่าใคร · จบรอบ 8 คนปุ่มอยู่ในจอ · เน็ตหลุด/กลับ · ไม่มี error ✓');
    } catch (e) {
        await shot('FAIL').catch(() => {});
        throw e;
    } finally {
        await ctx.close().catch(() => {});
    }
}
module.exports = { run };

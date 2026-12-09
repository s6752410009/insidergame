#!/usr/bin/env node
'use strict';
/**
 * ปริศนาฆาตกรรม — กระดานมือถือจอเดียว (เล่นจริงผ่าน UI 4 จอ 390×844)
 *  ดูการ์ด (กดค้างดูความลับ) → พร้อม → ผู้เล่ากด "อ่านจบแล้ว" (บท 2 คนอื่นกด "อ่านแทน")
 *  → คุย (เปิดเบาะแสส่วนตัวให้ทุกคน · 3/4 กด "พร้อมไปต่อ") ×3 → โหวต 2 จังหวะ (ซ้ำที่ 360×740) → เฉลย + รายงานคดี
 * ทุกเฟส: หน้าไม่เลื่อน · ปุ่มหลักอยู่ในจอ ≥44px · ไม่มีอะไรล้นแนวนอน · ตัวอักษร ≥0.8rem · ไม่มี console error
 * ภาพหน้าจอทุกเฟสทุกบทบาท → โฟลเดอร์ชั่วคราว (พิมพ์ path ตอนจบ)
 *
 * รัน: npm run smoke:mystery:mobile
 */
const path = require('path');
const { chromium } = require('playwright');
const checkHistory = require('./history-sheet-check');
const {
    assert,
    attachStateEvent,
    bindRoom,
    closeSessions,
    connectClient,
    createArtifactDir,
    createClient,
    createMobilePage,
    delay,
    emitAck,
    restoreDataFiles,
    snapshotDataFiles,
    spawnServer,
    stopServer,
    waitState
} = require('./mobile-e2e-utils');

const ROOT_SELECTOR = '#myRoot';
let checks = 0;
const screenshots = [];

async function waitUiPhase(session, phase, extra = null) {
    await session.page.waitForFunction(([expected, chapter]) => {
        const root = document.getElementById('myRoot');
        if (!root || root.dataset.phase !== expected) return false;
        return chapter == null || root.dataset.chapter === String(chapter);
    }, [phase, extra], { timeout: 40000 });
}

/** กติกาจอเดียว: ไม่มีเลื่อนแนวตั้ง/แนวนอน · ปุ่มหลักอยู่ในจอ · ปุ่ม ≥44px · ตัวอักษร ≥0.8rem */
async function assertOneScreen(session, tag, primarySelector) {
    const m = await session.page.evaluate(sel => {
        const vw = window.innerWidth;
        const vh = window.innerHeight;
        const visible = el => {
            const r = el.getBoundingClientRect();
            if (r.width === 0 || r.height === 0) return false;
            const cs = getComputedStyle(el);
            return cs.visibility !== 'hidden' && cs.display !== 'none';
        };
        const primary = document.querySelector(sel);
        const pr = primary && primary.getBoundingClientRect();
        const root = document.getElementById('myRoot');
        const all = Array.from(root.querySelectorAll('*')).filter(visible);
        // ล้นแนวนอน: ไม่นับของที่อยู่ในกล่องเลื่อนแนวนอนเอง
        const wide = all.filter(el => {
            if (el.parentElement && el.parentElement.closest('[data-hscroll]')) return false;
            const r = el.getBoundingClientRect();
            return r.right > vw + 1 || r.left < -1;
        }).map(el => el.tagName + '.' + el.className);
        const smallButtons = all.filter(el => el.matches('button, a.my-btn'))
            .filter(el => el.getBoundingClientRect().height < 44)
            .map(el => (el.id || el.className) + ':' + Math.round(el.getBoundingClientRect().height));
        const tinyText = all.filter(el => Array.from(el.childNodes).some(n => n.nodeType === 3 && n.textContent.trim()))
            // ปุ่มไอคอน (ui-kit data-control-icon) ซ่อนตัวอักษรด้วย font-size 0
            .filter(el => { const f = parseFloat(getComputedStyle(el).fontSize); return f > 0 && f < 12.8; })
            .map(el => el.tagName + '.' + el.className + ':' + getComputedStyle(el).fontSize);
        return {
            overflowY: document.scrollingElement.scrollHeight - vh,
            overflowX: document.documentElement.scrollWidth - vw,
            primary: !!primary,
            primaryText: primary ? primary.textContent.trim() : '',
            primaryIn: !!pr && pr.top >= 0 && pr.bottom <= vh && pr.left >= 0 && pr.right <= vw && pr.height >= 44,
            primaryRect: pr ? [Math.round(pr.top), Math.round(pr.bottom), Math.round(pr.height)] : null,
            wide: wide.slice(0, 5),
            smallButtons: smallButtons.slice(0, 5),
            tinyText: tinyText.slice(0, 5),
            nowText: (document.getElementById('myNowText') || {}).textContent || '',
            // รวมแผ่นล่างที่ซ่อนอยู่ด้วย (textContent)
            junk: (root.textContent.match(/undefined|null|NaN|\[object/) || [])[0] || ''
        };
    }, primarySelector);
    const label = `${tag}/${session.client.label}`;
    assert(m.overflowY <= 1, `${label}: page scrolls vertically by ${m.overflowY}px`);
    assert(m.overflowX <= 1, `${label}: page scrolls horizontally by ${m.overflowX}px`);
    assert(m.primary, `${label}: primary action ${primarySelector} missing`);
    assert(m.primaryIn, `${label}: primary action ${primarySelector} not fully in viewport (${JSON.stringify(m.primaryRect)})`);
    assert(m.wide.length === 0, `${label}: elements wider than viewport: ${m.wide.join(', ')}`);
    assert(m.smallButtons.length === 0, `${label}: touch targets under 44px: ${m.smallButtons.join(', ')}`);
    assert(m.tinyText.length === 0, `${label}: text under 0.8rem: ${m.tinyText.join(', ')}`);
    assert(m.nowText.trim().length > 0, `${label}: now bar empty`);
    assert(!m.junk, `${label}: board shows "${m.junk}"`);
    checks += 9;
    return m;
}

/** รูปตัวละคร: มี .my-face อย่างน้อย min รูปที่โหลดแล้วจริง และไม่มีรูปแตกเลย (รูปเสีย → วงกลมตัวอักษร) */
async function assertFaces(session, tag, min = 1) {
    const label = `${tag}/${session.client.label}`;
    await session.page.waitForFunction(() => Array.from(document.querySelectorAll('#myRoot img.my-face'))
        .every(img => img.complete && img.naturalWidth > 0), null, { timeout: 10000 })
        .catch(() => {});
    const m = await session.page.evaluate(() => {
        const imgs = Array.from(document.querySelectorAll('#myMain img.my-face'));
        return {
            loaded: imgs.filter(img => img.complete && img.naturalWidth > 0).length,
            broken: Array.from(document.querySelectorAll('#myRoot img')).filter(img => img.complete && img.naturalWidth === 0).map(img => img.getAttribute('src')),
            noAlt: imgs.filter(img => !img.hasAttribute('alt')).length,
            emptyFallback: Array.from(document.querySelectorAll('#myRoot .my-pic.is-fallback .my-pic-letter')).filter(el => !el.textContent.trim()).length,
            red: document.querySelectorAll('#myRoot .my-pic.is-red').length
        };
    });
    // ก่อนเฉลย รูปฆาตกรต้องเหมือนคนอื่นทุกอย่าง
    if (tag !== 'finished') { assert(m.red === 0, `${label}: red ring before the reveal leaks the killer`); checks += 1; }
    assert(m.loaded >= min, `${label}: ${m.loaded} portraits loaded (need ${min})`);
    assert(m.broken.length === 0, `${label}: broken images ${m.broken.join(', ')}`);
    assert(m.noAlt === 0, `${label}: portrait without alt`);
    assert(m.emptyFallback === 0, `${label}: fallback circle without a letter`);
    checks += 4;
    return m;
}

/** หน้าจอนี้ได้ state ที่ลบรูปตัวละครแรก + ผู้ตาย และตั้งรูปตัวที่สองเป็น key ที่ไม่มีจริง (คดี AI/ข้อมูลเก่า) */
const STRIP_PORTRAITS = () => {
    const strip = st => {
        if (!st || typeof st !== 'object') return st;
        const chars = st.characters || [];
        const gone = chars[0] && chars[0].id;
        const bad = chars[1] && chars[1].id;
        const fix = c => { if (!c) return; if (c.id === gone || c.characterId === gone) delete c.portrait; if (c.id === bad || c.characterId === bad) c.portrait = 'not-a-key'; };
        [st.characters, st.voteOptions, st.reveal && st.reveal.characters].forEach(list => (list || []).forEach(fix));
        fix(st.me);
        if (st.case && st.case.victim) delete st.case.victim.portrait;
        return st;
    };
    let cfg;
    Object.defineProperty(window, '__MYSTERY__', { configurable: true, get: () => cfg, set: v => { if (v && v.state) strip(v.state); cfg = v; } });
    let realIo;
    Object.defineProperty(window, 'io', {
        configurable: true,
        get: () => realIo,
        set: v => {
            realIo = Object.assign(function(...args) {
                const sock = v.apply(this, args);
                const on = sock.on.bind(sock);
                sock.on = (ev, fn) => on(ev, ev === 'mystery_state' ? (st => fn(strip(st))) : fn);
                return sock;
            }, v);
        }
    });
};

/** จอที่ลบรูป: ต้องเห็นวงกลมตัวอักษร ไม่มีรูปแตก */
async function assertFallback(session, tag) {
    const m = await session.page.evaluate(() => ({
        fallback: Array.from(document.querySelectorAll('#myMain .my-pic.is-fallback')).filter(el => {
            const letter = el.querySelector('.my-pic-letter');
            return letter && getComputedStyle(letter).display !== 'none' && letter.textContent.trim();
        }).length,
        badImg: document.querySelectorAll('#myRoot img[src*="not-a-key"]').length
    }));
    assert(m.fallback >= 1, `${tag}/${session.client.label}: initial fallback renders (${m.fallback})`);
    assert(m.badImg === 0, `${tag}/${session.client.label}: unknown portrait key image removed after error`);
    checks += 2;
}

async function shoot(session, name, artifactDir) {
    const file = path.join(artifactDir, `${name}-${session.client.label}.png`);
    await session.page.screenshot({ path: file, fullPage: false });
    screenshots.push(file);
}

async function phaseCheck(sessions, phase, name, artifactDir, primaryFor, chapter = null) {
    for (const session of sessions) {
        await waitUiPhase(session, phase, chapter);
        await assertOneScreen(session, name, primaryFor(session));
        await shoot(session, name, artifactDir);
    }
}

async function setViewport(sessions, width, height) {
    for (const session of sessions) await session.page.setViewportSize({ width, height });
    await delay(250);
}

const latest = client => client.states[client.states.length - 1];

/** ห้องใหม่ count คน → เริ่มเกม → เปิดหน้าเกมมือถือทุกคน (label ตามบทบาท) */
async function setupGame(server, browser, count, clients, sessions, { sleeper = null, stripIndex = -1 } = {}) {
    for (let i = 0; i < count; i += 1) {
        const client = attachStateEvent(createClient(server.baseUrl, `seat-${i + 1}`, 'mystery_state'), 'mystery_state');
        await connectClient(client);
        clients.push(client);
    }
    const [admin, ...guests] = clients;
    const created = await emitAck(admin.socket, 'createRoom', {
        playerId: admin.playerId, name: `Mystery Mobile E2E ${count}p ${Date.now()}`, gameMode: 'mystery', maxPlayers: 8
    });
    assert(created?.success && created.roomId, `create room failed: ${created?.error || 'unknown'}`);
    const roomId = created.roomId;
    bindRoom(admin, roomId, 'mystery_requestState');
    for (const client of guests) {
        const joined = await emitAck(client.socket, 'joinRoom', { roomId, playerId: client.playerId });
        assert(joined?.success, `${client.label} join failed: ${joined?.error || 'unknown'}`);
        bindRoom(client, roomId, 'mystery_requestState');
    }
    if (sleeper) {
        // สมาชิกที่จอดับตอนหัวห้องกดเริ่ม → ได้ดูอย่างเดียว
        await connectClient(sleeper);
        const joined = await emitAck(sleeper.socket, 'joinRoom', { roomId, playerId: sleeper.playerId });
        assert(joined?.success, `sleeper join failed: ${joined?.error || 'unknown'}`);
        sleeper.socket.disconnect();
        await delay(400);
    }
    const started = await emitAck(admin.socket, 'startGameFromLobby', { roomId }, 30000);
    assert(started?.success, `start failed: ${started?.error || 'unknown'}`);
    await delay(400);
    clients.forEach(client => bindRoom(client, roomId, 'mystery_requestState'));

    const revealStates = await Promise.all(clients.map(c => waitState(c, roomId, st => st.phase === 'reveal' && st.me, 30000)));
    const counters = {};
    revealStates.forEach((state, i) => {
        const kind = state.me.kind;
        counters[kind] = (counters[kind] || 0) + 1;
        clients[i].label = kind === 'killer' ? 'killer' : `${kind}-${counters[kind]}`;
        if (count > 4) clients[i].label = `${count}p-${clients[i].label}`;
        clients[i].characterId = state.me.characterId;
        clients[i].kind = kind;
    });
    assert(revealStates.filter(st => st.me.kind === 'killer').length === 1, 'exactly one killer');
    for (const [i, client] of clients.entries()) {
        const session = await createMobilePage(browser, server.baseUrl, roomId, client, ROOT_SELECTOR, i === stripIndex ? { initScript: STRIP_PORTRAITS } : {});
        session.stripped = i === stripIndex;
        sessions.push(session);
    }
    return roomId;
}

/** กติกาจอเดียวที่ 360×740 บนจอเดียว (ย่อแล้วคืนขนาด) */
async function check360(session, name, primarySelector, artifactDir) {
    await session.page.setViewportSize({ width: 360, height: 740 });
    await delay(250);
    await assertOneScreen(session, `${name}-360`, primarySelector);
    await shoot(session, `${name}-360`, artifactDir);
    await session.page.setViewportSize({ width: 390, height: 844 });
    await delay(150);
}

/** รอให้จอกลับมาที่ช่วงดูการ์ด (หน้าโหลดใหม่ระหว่างทางได้) */
async function waitFreshReveal(session, minStep) {
    const until = Date.now() + 40000;
    while (Date.now() < until) {
        try {
            const ok = await session.page.evaluate(() => {
                const root = document.getElementById('myRoot');
                const btn = document.getElementById('myReadyBtn');
                return !!root && root.dataset.phase === 'reveal' && !!btn && !btn.disabled && /\(0\//.test(btn.textContent);
            });
            const st = latest(session.client);
            if (ok && st && st.phase === 'reveal' && st.step > minStep) return st;
        } catch (error) { /* หน้ากำลังโหลดใหม่ */ }
        await delay(250);
    }
    throw new Error(`${session.client.label}: board did not return to reveal after เล่นอีก`);
}

async function main() {
    const dataSnapshot = snapshotDataFiles();
    const artifactDir = createArtifactDir('mystery');
    const clients = [];
    const sessions = [];
    const clients6 = [];
    const sessions6 = [];
    let server;
    let browser;

    try {
        server = await spawnServer({ MONGO_URL: '', MONGODB_URI: '', GROQ_API_KEY: '', MYSTERY_AI_REFILL: '' });
        browser = await chromium.launch({ headless: true });
        const roomId = await setupGame(server, browser, 4, clients, sessions, { stripIndex: 1 });
        const strippedSession = sessions.find(s => s.stripped);
        const killerCharId = clients.find(c => c.label === 'killer').characterId;

        const byPlayer = id => sessions.find(s => s.client.playerId === id);
        const killerSession = sessions.find(s => s.client.label === 'killer');

        console.log('1. reveal: case + my card, hold to view the secret, ready pinned bottom');
        await phaseCheck(sessions, 'reveal', 'reveal', artifactDir, () => '#myReadyBtn');
        await check360(killerSession, 'reveal', '#myReadyBtn', artifactDir);
        for (const session of sessions) {
            const info = await session.page.evaluate(() => ({
                title: (document.querySelector('.my-case-title') || {}).textContent || '',
                me: (document.querySelector('.my-char-name') || {}).textContent || '',
                secretShown: !!document.querySelector('.my-secret') && getComputedStyle(document.querySelector('.my-secret')).display !== 'none'
            }));
            assert(info.title.length > 2, `${session.client.label}: case title shown`);
            assert(info.me.length > 1, `${session.client.label}: my character name shown`);
            assert(!info.secretShown, `${session.client.label}: secret hidden until held`);
            checks += 3;
            // การ์ดภาพ: รูปผู้ตาย + ผู้ต้องสงสัย 5 + ตัวเรา · ไม่มีกำแพงข้อความ · เรื่องย่อเป็นการ์ดปัด
            await assertFaces(session, 'reveal', session.stripped ? 3 : 7);
            const story = await session.page.evaluate(() => ({
                prose: document.querySelectorAll('#myMain .my-prose').length,
                cards: document.querySelectorAll('.my-story-card').length,
                pos: (document.querySelector('.my-story-pos') || {}).textContent || '',
                suspects: document.querySelectorAll('.my-suspects .my-pic').length
            }));
            assert(story.prose === 0, `${session.client.label}: reveal has no prose block`);
            assert(story.cards >= 4, `${session.client.label}: story is ${story.cards} cards`);
            assert(story.pos === '1/' + story.cards, `${session.client.label}: story position ${story.pos}`);
            assert(story.suspects === 5, `${session.client.label}: 5 suspects with portraits`);
            checks += 4;
        }
        await assertFallback(strippedSession, 'reveal');
        // ปัดเรื่องย่อ → ตำแหน่งเปลี่ยน
        const swiper = sessions[0];
        await swiper.page.evaluate(() => { const t = document.querySelector('.my-story-track'); t.scrollLeft = t.children[1].offsetLeft - t.children[0].offsetLeft; });
        await swiper.page.waitForFunction(() => /^2\//.test(document.querySelector('.my-story-pos').textContent), null, { timeout: 3000 });
        await shoot(swiper, 'reveal-story-2', artifactDir);
        checks += 1;
        // กดค้าง = เห็นความลับ · ปล่อย = ซ่อน
        const peek = killerSession.page.locator('#myPeek');
        const peekInView = await killerSession.page.evaluate(() => { const r = document.getElementById('myPeek').getBoundingClientRect(); return r.top >= 0 && r.bottom <= innerHeight; });
        assert(peekInView, 'hold-to-view area is on screen without scrolling');
        const box = await peek.boundingBox();
        await killerSession.page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
        await killerSession.page.mouse.down();
        await delay(150);
        const held = await killerSession.page.evaluate(() => {
            const el = document.querySelector('.my-secret');
            return el && getComputedStyle(el).display !== 'none' ? el.textContent : '';
        });
        assert(/ฆาตกร/.test(held), `killer sees "ฆาตกร" while holding: ${held.slice(0, 60)}`);
        await shoot(killerSession, 'reveal-hold', artifactDir);
        await killerSession.page.mouse.up();
        await delay(100);
        assert(await killerSession.page.evaluate(() => getComputedStyle(document.querySelector('.my-secret')).display === 'none'), 'secret hides on release');
        checks += 2;

        for (const session of sessions.slice(0, 3)) {
            await session.page.click('#myReadyBtn');
            await delay(200);
        }
        await sessions[0].page.waitForFunction(() => /\(3\/4\)/.test(document.getElementById('myReadyBtn').textContent), null, { timeout: 8000 });
        await shoot(sessions[0], 'reveal-waiting', artifactDir);
        await sessions[3].page.click('#myReadyBtn');

        let sharedTotal = 0;
        for (let chapter = 1; chapter <= 3; chapter += 1) {
            console.log(`2.${chapter} narrate: narrator reads big text, others listen`);
            const s = await waitState(clients[0], roomId, st => st.phase === 'narrate' && st.chapter === chapter, 30000);
            const narrator = byPlayer(s.narratorId);
            assert(narrator, 'narrator session found');
            await phaseCheck(sessions, 'narrate', `narrate-ch${chapter}`, artifactDir,
                session => (session === narrator ? '#myNarratedBtn' : '#myTakeoverBtn'), chapter);
            if (chapter === 1) {
                await check360(narrator, 'narrate', '#myNarratedBtn', artifactDir);
                await check360(sessions.find(x => x !== narrator), 'narrate', '#myTakeoverBtn', artifactDir);
            }
            const big = await narrator.page.evaluate(() => parseFloat(getComputedStyle(document.querySelector('.my-narration')).fontSize));
            assert(big >= 20, `narrator text must be large (got ${big}px)`);
            for (const session of sessions) {
                const n = await session.page.evaluate(() => ({ bubbles: document.querySelectorAll('.my-narration .my-bubble').length, faces: document.querySelectorAll('.my-narration .my-bubble.has-face').length }));
                assert(n.bubbles >= 2, `${session.client.label}: narration is ${n.bubbles} bubbles`);
                checks += 1;
                if (chapter === 1) {
                    assert(n.faces >= 1, `${session.client.label}: narration bubbles show who speaks`);
                    await assertFaces(session, 'narrate', session.stripped ? 0 : 1);
                    checks += 1;
                }
            }
            const listen = await sessions.find(x => x !== narrator).page.evaluate(() => document.getElementById('myNowText').textContent);
            assert(/ฟัง .+ อ่าน/.test(listen), `listeners see "ฟัง <name> อ่าน": ${listen}`);
            checks += 2;
            if (chapter === 2) {
                // อ่านแทน: กดแล้วจอกลายเป็นจอผู้เล่า (ยังไม่ส่ง) → กด "อ่านจบแล้ว" ค่อยส่ง
                const sub = sessions.find(x => x !== narrator);
                await sub.page.click('#myTakeoverBtn');
                await sub.page.waitForSelector('#myNarratedBtn', { timeout: 5000 });
                assert(latest(sub.client).phase === 'narrate', 'อ่านแทน alone does not end the narration');
                await assertOneScreen(sub, 'narrate-takeover', '#myNarratedBtn');
                await shoot(sub, 'narrate-takeover', artifactDir);
                await sub.page.click('#myNarratedBtn');
            } else {
                await narrator.page.click('#myNarratedBtn');
            }

            console.log(`3.${chapter} discuss: clues, share my private clue, ready to move on`);
            await phaseCheck(sessions, 'discuss', `discuss-ch${chapter}`, artifactDir, () => '#mySkipBtn', chapter);
            if (chapter === 1) {
                const withClue = [];
                for (const session of sessions) if (await session.page.$('#myMain .my-share-btn')) withClue.push(session);
                await check360(withClue[0] || sessions[0], 'discuss', '#mySkipBtn', artifactDir);
            }
            const skipText = await sessions[0].page.evaluate(() => document.getElementById('mySkipBtn').textContent);
            assert(/พร้อมไปต่อ \(0\/4\)/.test(skipText), `skip button shows count: ${skipText}`);
            const publicCount = await sessions[0].page.evaluate(() => document.querySelectorAll('#myMain .my-clue.is-public').length);
            assert(publicCount >= 1, `chapter ${chapter} public clues shown on the board`);
            const castN = await sessions[0].page.evaluate(() => document.querySelectorAll('#myMain .my-cast-item .my-pic').length);
            assert(castN === 5, `discuss shows a 5-suspect strip (${castN})`);
            checks += 3;
            if (chapter === 1) {
                // แตะรูปผู้ต้องสงสัย → แผ่นเบาะแสเปิด หน้าไม่เลื่อน
                await sessions[2].page.click('#myMain .my-cast-item:nth-child(3)');
                await sessions[2].page.waitForSelector('#myCluesSheet.is-open', { timeout: 3000 });
                assert(await sessions[2].page.evaluate(() => document.scrollingElement.scrollHeight <= innerHeight + 1), 'suspect tap keeps the page still');
                await shoot(sessions[2], 'discuss-cast-tap', artifactDir);
                await sessions[2].page.click('#myCluesClose');
                checks += 1;
            }
            for (const session of sessions) {
                const canShare = await session.page.$('#myMain .my-share-btn');
                if (!canShare) continue;
                // เปิดเบาะแส 2 จังหวะ: แตะ → ยืนยัน (กันเผลอเปิดของลับ)
                await session.page.click('#myMain .my-share-btn');
                await delay(150);
                assert(!latest(session.client).sharedClues.length || latest(session.client).sharedClues.every(c => c.byPlayerId !== session.client.playerId || c.chapter !== chapter), 'first tap only asks to confirm');
                await session.page.click('#myMain .my-share-btn.is-confirm');
                sharedTotal += 1;
                const other = sessions.find(x => x !== session);
                await other.page.waitForFunction(name => Array.from(document.querySelectorAll('#myMain .my-clue.is-shared')).some(el => el.textContent.includes(name)),
                    latest(session.client).players.find(p => p.isSelf).name, { timeout: 8000 });
                await assertOneScreen(other, `discuss-ch${chapter}-shared`, '#mySkipBtn');
                await shoot(other, `discuss-ch${chapter}-shared`, artifactDir);
                break;
            }
            // ชีตเบาะแส 🔎 เปิด/ปิดได้ ไม่ทำให้หน้าเลื่อน
            await sessions[1].page.click('#myCluesOpen');
            await sessions[1].page.waitForSelector('#myCluesSheet.is-open', { timeout: 3000 });
            assert(await sessions[1].page.evaluate(() => document.scrollingElement.scrollHeight <= innerHeight + 1), 'clue sheet keeps the page still');
            if (chapter === 3) await shoot(sessions[1], 'sheet-clues', artifactDir);
            await sessions[1].page.click('#myCluesClose');
            checks += 1;
            // 🕘 ประวัติคดี: บทนี้ (ใครเล่า · เบาะแสกลาง · เบาะแสที่เปิดเอง) · ไม่มีคำว่าฆาตกร/คะแนนโหวตก่อนจบ · แถบบน ≥44px พอดี 360
            {
                const viewer = sessions[2];
                await viewer.page.setViewportSize({ width: 360, height: 740 });
                await delay(250);
                await checkHistory.checkFit(viewer.page, { bar: '.my-top', label: `mystery/ch${chapter}/360`, assert });
                const forbid = [/ฆาตกร/, /\d+ โหวต/];
                const require = chapter === 1 ? [/บท 1/, /เล่าเรื่อง/, /▶ บทนี้/] : [new RegExp('บท ' + chapter + '[\\s\\S]*บท 1'), /โหวตข้ามการคุย/];
                if (chapter === 1 && sharedTotal) require.push(/📢/);
                const h = await checkHistory(viewer.page, { button: '#myHistBtn', label: `mystery/ch${chapter}`, assert, minRows: chapter + 1, forbid, require,
                    shot: chapter === 3 ? path.join(artifactDir, 'hist-ch3-360.png') : null });
                const log = latest(viewer.client).chapterLog || [];
                assert(log.length === chapter && log.every(c => Object.keys(c).every(k => ['chapter', 'narratorId', 'narratorName', 'ended'].includes(k))), `chapterLog payload has ${chapter} public entries only`);
                assert(h.rows >= chapter + 1, 'history has a row per chapter at least');
                checks += 2;
                await viewer.page.setViewportSize({ width: 390, height: 844 });
                await delay(150);
            }
            for (const session of sessions.slice(0, 3)) {
                await session.page.click('#mySkipBtn');
                await delay(200);
            }
        }
        assert(sharedTotal >= 1, 'at least one private clue shared through the UI');

        // ชีตตัวละคร 🕵️
        await killerSession.page.click('#myCardOpen');
        await killerSession.page.waitForSelector('#myCardSheet.is-open', { timeout: 3000 });
        await shoot(killerSession, 'sheet-card', artifactDir);
        await killerSession.page.click('#myCardClose');

        console.log('4. vote: 2-column grid, two-step select then confirm (390×844 and 360×740)');
        await phaseCheck(sessions, 'vote', 'vote', artifactDir, () => '#myVoteBtn');
        for (const session of sessions) await assertFaces(session, 'vote', session.stripped ? 1 : 3);
        await assertFallback(strippedSession, 'vote');
        await shoot(strippedSession, 'vote-fallback', artifactDir);
        await setViewport(sessions, 360, 740);
        await phaseCheck(sessions, 'vote', 'vote-360', artifactDir, () => '#myVoteBtn');
        for (const session of sessions) {
            const grid = await session.page.evaluate(() => {
                const tiles = Array.from(document.querySelectorAll('.my-vote-tile'));
                const r = tiles.map(t => t.getBoundingClientRect());
                return { count: tiles.length, twoCols: r.length > 1 && Math.abs(r[0].top - r[1].top) < 2 && r[1].left > r[0].right - 1, minH: Math.min(...r.map(x => x.height)), disabled: document.getElementById('myVoteBtn').disabled };
            });
            const options = latest(session.client).voteOptions.length;
            assert(grid.count === options, `${session.client.label}: ${grid.count} tiles for ${options} options`);
            assert(grid.twoCols, `${session.client.label}: vote grid is 2 columns`);
            assert(grid.minH >= 44, `${session.client.label}: vote tiles ≥44px`);
            assert(grid.disabled, `${session.client.label}: confirm disabled before picking`);
            checks += 4;
        }
        await setViewport(sessions, 390, 844);
        await checkHistory(sessions[1].page, { button: '#myHistBtn', label: 'mystery/vote', assert, minRows: 4, require: [/โหวตลับ/, /▶ ตอนนี้/], forbid: [/ฆาตกร/, /\d+ โหวต/] });
        checks += 1;
        let voted = 0;
        for (const session of sessions) {
            const target = session.client.label === 'killer'
                ? latest(session.client).voteOptions[0].id
                : killerCharId;
            await session.page.click(`.my-vote-tile[data-id="${target}"]`);
            await delay(150);
            assert(latest(session.client).myVote === null, `${session.client.label}: a single tap must not send the vote`);
            const btn = await session.page.evaluate(() => ({ disabled: document.getElementById('myVoteBtn').disabled, text: document.getElementById('myVoteBtn').textContent }));
            assert(!btn.disabled && /ยืนยัน/.test(btn.text), `${session.client.label}: confirm enabled after pick: ${btn.text}`);
            checks += 2;
            if (voted === 0) await shoot(session, 'vote-picked', artifactDir);
            await session.page.click('#myVoteBtn');
            voted += 1;
            if (voted === 1) {
                await session.page.waitForFunction(() => /โหวตแล้ว/.test(document.getElementById('myNowText').textContent), null, { timeout: 8000 });
                await assertOneScreen(session, 'vote-done', '#myVoteBtn');
                await shoot(session, 'vote-done', artifactDir);
            }
            await delay(200);
        }

        console.log('5. finished: banner, killer card, solution scrolls inside its panel, report');
        await phaseCheck(sessions, 'finished', 'finished', artifactDir, () => '#myBackBtn');
        for (const session of sessions) {
            const fin = await session.page.evaluate(() => {
                const sol = document.querySelector('.my-solution-scroll');
                return {
                    banner: (document.querySelector('.my-result') || {}).textContent || '',
                    killer: (document.querySelector('.my-killer-card') || {}).textContent || '',
                    keyClues: document.querySelectorAll('.my-clue.is-key').length,
                    solScrolls: sol ? getComputedStyle(sol).overflowY : '',
                    report: !!document.getElementById('myReportBtn')
                };
            });
            assert(/จับฆาตกรได้/.test(fin.banner), `${session.client.label}: result banner says caught: ${fin.banner}`);
            assert(fin.killer.length > 3, `${session.client.label}: killer card shown`);
            assert(fin.keyClues >= 1, `${session.client.label}: key clues highlighted`);
            assert(/auto|scroll/.test(fin.solScrolls), `${session.client.label}: solution scrolls inside its panel`);
            assert(fin.report, `${session.client.label}: report button`);
            checks += 5;
            await assertFaces(session, 'finished', session.stripped ? 1 : 3);
            const killerRing = await session.page.evaluate(() => !!document.querySelector('.my-killer-card .my-pic.is-red') && document.querySelectorAll('.my-roster .my-pic.is-red').length === 1);
            assert(killerRing, `${session.client.label}: killer portrait has the red ring (card + one roster row)`);
            const solBubbles = await session.page.evaluate(() => document.querySelectorAll('.my-solution-scroll .my-bubble').length);
            assert(solBubbles >= 2, `${session.client.label}: solution is ${solBubbles} bubbles`);
            checks += 2;
        }
        await assertFallback(strippedSession, 'finished');
        await setViewport(sessions.slice(0, 1), 360, 740);
        await assertOneScreen(sessions[0], 'finished-360', '#myBackBtn');
        await shoot(sessions[0], 'finished-360', artifactDir);
        await checkHistory.checkFit(sessions[0].page, { bar: '.my-top', label: 'mystery/finished/360', assert });
        const hFin = await checkHistory(sessions[0].page, { button: '#myHistBtn', label: 'mystery/finished/360', assert, minRows: 6,
            require: [/ผลคดี/, /ฆาตกร/, /\d+ โหวต/, /จับได้/, /ผลคดี[\s\S]*บท 3[\s\S]*บท 2[\s\S]*บท 1/], shot: path.join(artifactDir, 'hist-finished-360.png') });
        await setViewport(sessions.slice(0, 1), 390, 844);
        // ประวัติอยู่ในสถานะห้อง: โหลดหน้าใหม่แล้วยังครบ
        await sessions[2].page.reload();
        await waitUiPhase(sessions[2], 'finished');
        await sessions[2].page.setViewportSize({ width: 360, height: 740 });
        await delay(250);
        const hRe = await checkHistory(sessions[2].page, { button: '#myHistBtn', label: 'mystery/finished/reload', assert, minRows: 6 });
        assert(hRe.rows === hFin.rows, `history survives a refresh (${hRe.rows} vs ${hFin.rows})`);
        await sessions[2].page.setViewportSize({ width: 390, height: 844 });
        checks += 4;
        // รายงาน 2 จังหวะ: แตะ → ยืนยัน
        const reporter = sessions[1];
        await reporter.page.click('#myReportBtn');
        assert(await reporter.page.evaluate(() => /ยืนยัน/.test(document.getElementById('myReportBtn').textContent)), 'report asks to confirm first');
        await reporter.page.click('#myReportBtn');
        await reporter.page.waitForFunction(() => /รายงานแล้ว/.test(document.getElementById('myReportBtn').textContent), null, { timeout: 8000 });
        await shoot(reporter, 'finished-reported', artifactDir);
        checks += 2;

        console.log('6. เล่นอีก: host restarts from the result screen, every board returns to reveal');
        const host = sessions[0];
        const finishedStep = latest(host.client).step;
        assert(await host.page.$('#myAgainBtn'), 'host sees เล่นอีก');
        assert(!(await sessions[1].page.$('#myAgainBtn')), 'only the host sees เล่นอีก');
        await host.page.click('#myAgainBtn');
        for (const session of sessions) {
            const st = await waitFreshReveal(session, finishedStep);
            assert(st.chapter === 0 && st.sharedClues.length === 0 && st.myVote === null && !st.result, `${session.client.label}: new game starts clean`);
            assert(st.me && st.me.characterId, `${session.client.label}: has a new character card`);
            await assertOneScreen(session, 'again-reveal', '#myReadyBtn');
            checks += 2;
        }
        await shoot(host, 'again-reveal', artifactDir);

        console.log('7. 6 players: witnesses get a card + private clue, 5 vote options');
        // ปิดวง 4 คน (เก็บ errors ไว้ตรวจตอนท้าย)
        await closeSessions(sessions);
        clients.forEach(client => client.socket.disconnect());
        const sleeper = attachStateEvent(createClient(server.baseUrl, 'viewer', 'mystery_state'), 'mystery_state');
        const roomId6 = await setupGame(server, browser, 6, clients6, sessions6, { sleeper });
        // จอดับตอนเริ่ม → เปิดหน้าเกมได้ (ไม่เด้ง /room ↔ /game วน) เป็นผู้ชม ไม่มีการ์ด ไม่มีปุ่ม
        const viewerSession = await createMobilePage(browser, server.baseUrl, roomId6, sleeper, ROOT_SELECTOR);
        sessions6.push(viewerSession);
        await waitUiPhase(viewerSession, 'reveal');
        const viewerUi = await viewerSession.page.evaluate(() => ({
            now: (document.getElementById('myNowText') || {}).textContent || '',
            card: !!document.getElementById('myPeek'),
            ready: !!document.getElementById('myReadyBtn'),
            title: (document.querySelector('.my-case-title') || {}).textContent || '',
            junk: (document.getElementById('myRoot').textContent.match(/undefined|NaN|\[object/) || [])[0] || ''
        }));
        assert(/ดูอย่างเดียว/.test(viewerUi.now), `viewer now bar says ดูอย่างเดียว: ${viewerUi.now}`);
        assert(!viewerUi.card && !viewerUi.ready, 'viewer has no character card and no ready button');
        assert(viewerUi.title.length > 2, 'viewer sees the case title');
        assert(!viewerUi.junk, `viewer board shows "${viewerUi.junk}"`);
        await shoot(viewerSession, 'viewer-reveal', artifactDir);
        checks += 4;
        const players6 = sessions6.filter(x => x !== viewerSession);
        const witnesses = players6.filter(x => x.client.kind === 'witness');
        assert(witnesses.length >= 1, `6 players include a witness (${clients6.map(c => c.label).join(',')})`);
        await phaseCheck(players6, 'reveal', 'reveal', artifactDir, () => '#myReadyBtn');
        for (const w of witnesses) {
            const card = await w.page.evaluate(() => ({ name: (document.querySelector('.my-char-name') || {}).textContent || '', secret: (document.querySelector('.my-secret') || {}).textContent || '' }));
            assert(card.name.length > 1 && /พยาน/.test(card.secret), `${w.client.label}: witness card renders (${card.name} / ${card.secret.slice(0, 40)})`);
            checks += 1;
        }
        for (const session of players6) { await session.page.click('#myReadyBtn'); await delay(150); }
        for (let chapter = 1; chapter <= 3; chapter += 1) {
            const cur = await waitState(clients6[0], roomId6, x => x.phase === 'narrate' && x.chapter === chapter, 30000);
            const narrator = players6.find(x => x.client.playerId === cur.narratorId);
            await waitUiPhase(narrator, 'narrate', chapter);
            await narrator.page.click('#myNarratedBtn');
            if (chapter === 1) {
                await phaseCheck(players6, 'discuss', 'discuss-ch1', artifactDir, () => '#mySkipBtn', 1);
                for (const w of witnesses) {
                    const clue = await w.page.evaluate(() => (document.querySelector('#myMain .my-clue.is-private') || {}).textContent || '');
                    assert(clue.length > 10, `${w.client.label}: witness private clue shown`);
                    checks += 1;
                }
            } else {
                for (const session of players6) await waitUiPhase(session, 'discuss', chapter);
            }
            for (const session of players6.slice(0, 4)) { await session.page.click('#mySkipBtn'); await delay(150); }
        }
        await phaseCheck(players6, 'vote', 'vote', artifactDir, () => '#myVoteBtn');
        await waitUiPhase(viewerSession, 'vote');
        assert(!(await viewerSession.page.$('.my-vote-tile')), 'viewer gets no vote tiles');
        checks += 1;
        for (const w of witnesses) {
            const tiles = await w.page.evaluate(() => document.querySelectorAll('.my-vote-tile').length);
            assert(tiles === 5, `${w.client.label}: witness can vote for all 5 characters (got ${tiles})`);
            checks += 1;
        }
        await check360(witnesses[0], 'vote', '#myVoteBtn', artifactDir);

        const pageErrors = sessions.concat(sessions6).flatMap(session => session.errors.map(e => `${session.client.label}: ${e}`)
            .filter(e => !/Failed to load resource|Blocked attempt to show a 'beforeunload'|ERR_INTERNET_DISCONNECTED|net::/i.test(e)));
        assert(pageErrors.length === 0, `browser errors: ${pageErrors.join(' | ')}`);
        checks += 1;

        console.log('MYSTERY_MOBILE_E2E ' + JSON.stringify({ roomId, roles6: clients6.map(c => c.label), checks, screenshots: screenshots.length, sharedTotal }));
        console.log('SCREENSHOTS ' + artifactDir);
    } finally {
        clients.concat(clients6).forEach(client => client.socket.disconnect());
        await closeSessions(sessions.concat(sessions6));
        if (browser) await browser.close();
        await stopServer(server);
        restoreDataFiles(dataSnapshot);
    }
}

main().catch(error => {
    console.error('MYSTERY_MOBILE_E2E_FAIL', error.stack || error.message);
    console.error('SCREENSHOTS (partial) ' + screenshots.join('\n'));
    process.exitCode = 1;
});

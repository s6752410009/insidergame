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

async function main() {
    const dataSnapshot = snapshotDataFiles();
    const artifactDir = createArtifactDir('mystery');
    const clients = [];
    const sessions = [];
    let server;
    let browser;

    try {
        server = await spawnServer({ MONGO_URL: '', MONGODB_URI: '', GROQ_API_KEY: '', MYSTERY_AI_REFILL: '' });
        browser = await chromium.launch({ headless: true });

        for (let i = 0; i < 4; i += 1) {
            const client = attachStateEvent(createClient(server.baseUrl, `seat-${i + 1}`, 'mystery_state'), 'mystery_state');
            await connectClient(client);
            clients.push(client);
        }
        const [admin, ...guests] = clients;
        const created = await emitAck(admin.socket, 'createRoom', {
            playerId: admin.playerId, name: `Mystery Mobile E2E ${Date.now()}`, gameMode: 'mystery', maxPlayers: 8
        });
        assert(created?.success && created.roomId, `create room failed: ${created?.error || 'unknown'}`);
        const roomId = created.roomId;
        bindRoom(admin, roomId, 'mystery_requestState');
        for (const client of guests) {
            const joined = await emitAck(client.socket, 'joinRoom', { roomId, playerId: client.playerId });
            assert(joined?.success, `${client.label} join failed: ${joined?.error || 'unknown'}`);
            bindRoom(client, roomId, 'mystery_requestState');
        }
        const started = await emitAck(admin.socket, 'startGameFromLobby', { roomId }, 30000);
        assert(started?.success, `start failed: ${started?.error || 'unknown'}`);
        await delay(400);
        clients.forEach(client => bindRoom(client, roomId, 'mystery_requestState'));

        const revealStates = await Promise.all(clients.map(c => waitState(c, roomId, s => s.phase === 'reveal' && s.me, 30000)));
        let suspectNo = 0;
        revealStates.forEach((state, i) => {
            clients[i].label = state.me.kind === 'killer' ? 'killer' : `${state.me.kind}-${++suspectNo}`;
            clients[i].characterId = state.me.characterId;
        });
        assert(revealStates.filter(s => s.me.kind === 'killer').length === 1, 'exactly one killer');
        const killerCharId = clients.find(c => c.label === 'killer').characterId;

        for (const client of clients) sessions.push(await createMobilePage(browser, server.baseUrl, roomId, client, ROOT_SELECTOR));
        const byPlayer = id => sessions.find(s => s.client.playerId === id);
        const killerSession = sessions.find(s => s.client.label === 'killer');

        console.log('1. reveal: case + my card, hold to view the secret, ready pinned bottom');
        await phaseCheck(sessions, 'reveal', 'reveal', artifactDir, () => '#myReadyBtn');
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
        }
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
            const big = await narrator.page.evaluate(() => parseFloat(getComputedStyle(document.querySelector('.my-narration')).fontSize));
            assert(big >= 20, `narrator text must be large (got ${big}px)`);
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
            const skipText = await sessions[0].page.evaluate(() => document.getElementById('mySkipBtn').textContent);
            assert(/พร้อมไปต่อ \(0\/4\)/.test(skipText), `skip button shows count: ${skipText}`);
            const publicCount = await sessions[0].page.evaluate(() => document.querySelectorAll('#myMain .my-clue.is-public').length);
            assert(publicCount >= 1, `chapter ${chapter} public clues shown on the board`);
            checks += 2;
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
        }
        await setViewport(sessions.slice(0, 1), 360, 740);
        await assertOneScreen(sessions[0], 'finished-360', '#myBackBtn');
        await shoot(sessions[0], 'finished-360', artifactDir);
        await setViewport(sessions.slice(0, 1), 390, 844);
        // รายงาน 2 จังหวะ: แตะ → ยืนยัน
        const reporter = sessions[1];
        await reporter.page.click('#myReportBtn');
        assert(await reporter.page.evaluate(() => /ยืนยัน/.test(document.getElementById('myReportBtn').textContent)), 'report asks to confirm first');
        await reporter.page.click('#myReportBtn');
        await reporter.page.waitForFunction(() => /รายงานแล้ว/.test(document.getElementById('myReportBtn').textContent), null, { timeout: 8000 });
        await shoot(reporter, 'finished-reported', artifactDir);
        checks += 2;

        const pageErrors = sessions.flatMap(session => session.errors.map(e => `${session.client.label}: ${e}`)
            .filter(e => !/Failed to load resource|Blocked attempt to show a 'beforeunload'|ERR_INTERNET_DISCONNECTED|net::/i.test(e)));
        assert(pageErrors.length === 0, `browser errors: ${pageErrors.join(' | ')}`);
        checks += 1;

        console.log('MYSTERY_MOBILE_E2E ' + JSON.stringify({ roomId, roles: clients.map(c => c.label), checks, screenshots: screenshots.length, sharedTotal }));
        console.log('SCREENSHOTS ' + artifactDir);
    } finally {
        clients.forEach(client => client.socket.disconnect());
        await closeSessions(sessions);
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

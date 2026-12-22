#!/usr/bin/env node
'use strict';

const path = require('path');
const { chromium } = require('playwright');
const {
    assert,
    auditBoard,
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
    screenshotPhase,
    snapshotDataFiles,
    spawnServer,
    stopServer,
    waitState
} = require('./mobile-e2e-utils');

const PHASE_LABELS = {
    reveal: 'เปิดบท',
    discussion: 'ช่วงคุย',
    vote: 'โหวต',
    finished: 'เฉลย'
};

async function waitUiPhase(session, phase) {
    await session.page.waitForFunction(expected => {
        const label = document.getElementById('phaseChip')?.textContent || '';
        return label.includes(expected);
    }, PHASE_LABELS[phase], { timeout: 40000 });
}

async function validateSessions(sessions, phase) {
    for (const session of sessions) {
        await waitUiPhase(session, phase);
        const metrics = await session.page.evaluate(() => ({
            roleText: document.getElementById('rolePanel')?.textContent?.trim() || '',
            stageText: document.getElementById('mainStage')?.textContent?.trim() || '',
            brokenImages: Array.from(document.images).filter(image => image.complete && image.naturalWidth === 0).map(image => image.src)
        }));
        assert(metrics.roleText.length > 0, `${session.client.label}: role panel empty in ${phase}`);
        assert(metrics.stageText.length > 0, `${session.client.label}: stage empty in ${phase}`);
        assert(metrics.brokenImages.length === 0, `${session.client.label}: broken images in ${phase}: ${metrics.brokenImages.join(', ')}`);
    }
}

async function main() {
    const dataSnapshot = snapshotDataFiles();
    const artifactDir = createArtifactDir('spyfall');
    const clients = [];
    const sessions = [];
    let server;
    let browser;

    try {
        server = await spawnServer({ SPYFALL_REVEAL_PHASE_MS: '30000', MONGO_URL: '' });
        browser = await chromium.launch({ headless: true });

        for (let index = 0; index < 4; index += 1) {
            const client = attachStateEvent(createClient(server.baseUrl, `seat-${index + 1}`, 'spyfallState'), 'spyfallState');
            await connectClient(client);
            clients.push(client);
        }

        const [admin, ...guests] = clients;
        const created = await emitAck(admin.socket, 'createRoom', {
            playerId: admin.playerId,
            name: `Spyfall Mobile E2E ${Date.now()}`,
            gameMode: 'spyfall',
            maxPlayers: 4,
            roundTime: 1,
            spyfallVoteMinutes: 1,
            // ไฟล์นี้ทดสอบโหวตลับแบบเสียงข้างมาก (ค่าตั้งห้อง) · กติกาเอกฉันท์ดู browser-spyfall-exit.js
            spyfallVoteMode: 'majority',
            spyfallRounds: 1
        });
        assert(created?.success && created.roomId, `create room failed: ${created?.error || 'unknown'}`);
        const roomId = created.roomId;
        bindRoom(admin, roomId, 'spyfall_requestState');

        for (const client of guests) {
            const joined = await emitAck(client.socket, 'joinRoom', { roomId, playerId: client.playerId });
            assert(joined?.success, `${client.label} join failed: ${joined?.error || 'unknown'}`);
            bindRoom(client, roomId, 'spyfall_requestState');
        }

        const started = await emitAck(admin.socket, 'startGameFromLobby', { roomId }, 30000);
        assert(started?.success, `start failed: ${started?.error || 'unknown'}`);
        await delay(400);
        clients.forEach(client => bindRoom(client, roomId, 'spyfall_requestState'));

        const revealStates = await Promise.all(clients.map(client => waitState(client, roomId, state => state.phase === 'reveal' && state.self, 30000)));
        revealStates.forEach((state, index) => {
            clients[index].label = state.self.isSpy ? 'spy' : `citizen-${index + 1}`;
        });
        assert(revealStates.filter(state => state.self.isSpy).length === 1, 'expected exactly one spy');

        for (const client of clients) {
            sessions.push(await createMobilePage(browser, server.baseUrl, roomId, client, '.sf-shell'));
        }

        const screenshots = [];
        await auditBoard(sessions[0].page, 'spyfall', { text: false, sound: '#sfSoundBtn' });
        console.log('1. capture reveal across spy + citizen tabs');
        await validateSessions(sessions, 'reveal');
        screenshots.push(...await screenshotPhase(sessions, 'spyfall', 'reveal', artifactDir));

        console.log('2. wait for discussion');
        await Promise.all(sessions.map(session => waitUiPhase(session, 'discussion')));
        await validateSessions(sessions, 'discussion');
        screenshots.push(...await screenshotPhase(sessions, 'spyfall', 'discussion', artifactDir));

        const spySession = sessions.find(session => session.client.label === 'spy');
        const citizenSessions = sessions.filter(session => session !== spySession);

        console.log('2b. timer stays on screen while scrolling (sticky now-bar)');
        await spySession.page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
        await delay(200);
        const timerTop = await spySession.page.evaluate(() => document.getElementById('timerDisplay').getBoundingClientRect().top);
        assert(timerTop >= 0 && timerTop < 120, `timer should stay visible after scrolling, top=${timerTop}`);
        await spySession.page.evaluate(() => window.scrollTo(0, 0));

        console.log('2c. whose turn: asker taps who they ask → that player is told it is their turn');
        const turnInfo = await sessions[0].page.evaluate(() => document.getElementById('sfNowCopy').textContent);
        assert(/ตา/.test(turnInfo), `now-bar should say whose turn it is: ${turnInfo}`);
        let askerSession = null;
        for (const session of sessions) {
            if (/ตาคุณถาม/.test(await session.page.evaluate(() => document.getElementById('sfNowCopy').textContent))) askerSession = session;
        }
        assert(askerSession, 'one player should see "ตาคุณถาม"');
        const askTargetId = await askerSession.page.evaluate(() => document.querySelector('.sf-ask-btn:not([disabled])')?.dataset.targetId);
        assert(askTargetId, 'asker needs player buttons to pick who to ask');
        await askerSession.page.click(`.sf-ask-btn[data-target-id="${askTargetId}"]`);
        const targetSession = sessions.find(session => session.client.playerId === askTargetId);
        await targetSession.page.waitForFunction(() => /ตาคุณถาม/.test(document.getElementById('sfNowCopy').textContent), null, { timeout: 10000 });
        const blockedBack = await targetSession.page.evaluate(id => !!document.querySelector(`.sf-ask-btn[data-target-id="${id}"]`)?.disabled, askerSession.client.playerId);
        assert(blockedBack, 'cannot ask back the player who just asked you');

        console.log('2c2. answerer sees the answer hint + 3 suggested questions, reshuffle swaps them');
        assert(await targetSession.page.locator('.sf-answer-hint').isVisible(), 'answerer gets the answer-vaguely hint');
        assert(await targetSession.page.locator('.sf-prompt').count() === 3, 'asker sees 3 suggested questions');
        const before = await targetSession.page.$$eval('.sf-prompt', els => els.map(e => e.textContent).join('|'));
        await targetSession.page.click('#sfPromptShuffle');
        const after = await targetSession.page.$$eval('.sf-prompt', els => els.map(e => e.textContent).join('|'));
        assert(before !== after, 'reshuffle gives a new set');
        await targetSession.page.click('.sf-prompt >> nth=1');
        assert(await targetSession.page.$eval('.sf-prompt:nth-child(2)', el => el.classList.contains('is-picked')), 'tapping a question highlights it');
        // จอเดียวจบ: หน้าไม่เลื่อน และปุ่มพร้อมโหวตอยู่ในจอ (ทุกคน)
        for (const session of sessions) {
            const fit = await session.page.evaluate(() => ({
                scroll: document.scrollingElement.scrollHeight - window.innerHeight,
                ready: (() => { const b = document.getElementById('sfReadyVoteBtn'); if (!b) return false; const r = b.getBoundingClientRect(); return r.top >= 0 && r.bottom <= window.innerHeight; })(),
                roleHidden: getComputedStyle(document.querySelector('.sf-card-role')).display === 'none'
            }));
            assert(fit.scroll <= 1, `discussion page must not scroll on mobile (overflow ${fit.scroll}px)`);
            assert(fit.ready, 'ready button visible without scrolling');
            assert(fit.roleHidden, 'role card folds into the 🎭 sheet during play');
        }
        await targetSession.page.screenshot({ path: path.join(artifactDir, 'discussion-prompts.png'), fullPage: false });

        console.log('2d. spy: location grid starts folded, open it, strike out a location + tap-to-pick guess grid');
        await spySession.page.click('#sfRoleOpen');
        await spySession.page.waitForSelector('.sf-card-role', { state: 'visible' });
        assert(!(await spySession.page.locator('.sf-location-pool').isVisible()), 'spy location grid starts folded');
        await spySession.page.click('.sf-pool-details > summary');
        await spySession.page.click('.sf-location-pool .sf-location-pill >> nth=0');
        assert(await spySession.page.evaluate(() => document.querySelector('.sf-location-pool .sf-location-pill').classList.contains('is-out')), 'tapping a location should strike it out');
        await spySession.page.click('#sfGuessLocationBtn');
        await spySession.page.waitForSelector('.sf-guess-tile');
        const tileCount = await spySession.page.$$eval('.sf-guess-tile', tiles => tiles.length);
        assert(tileCount >= 18, `guess grid should list every location, got ${tileCount}`);
        const tileHeight = await spySession.page.$eval('.sf-guess-tile', tile => tile.getBoundingClientRect().height);
        assert(tileHeight >= 48, `guess tiles must be thumb-sized, got ${tileHeight}`);
        await spySession.page.click('.swal2-cancel');
        await delay(300);
        await spySession.page.click('#sfRoleClose');
        assert(!(await spySession.page.locator('.sf-card-role').isVisible()), 'role sheet closes');

        console.log('2e. ready-to-vote: a majority (3 of 4) skips the rest of the discussion');
        for (const session of sessions.slice(0, 3)) {
            await session.page.click('#sfReadyVoteBtn');
            await delay(250);
        }
        console.log('2f. history sheet during play: asks shown (who → who), no spy/location reveal yet — every role');
        const checkHistory = require('./history-sheet-check');
        const locationName = revealStates.find(state => !state.self.isSpy).location.name;
        const hiddenNow = { forbid: [new RegExp(locationName), /🕵️|สายลับ|คนรู้สถานที่ชนะ|จับถูก|จับผิด|ทายถูก|ทายผิด/], forbidSel: ['[data-kind="recap"]', '[data-kind="spy"]', '[data-kind="accused"]', '[data-kind="guess"]'] };
        for (const session of sessions) {
            await checkHistory(session.page, { button: '#sfHistBtn', label: 'spyfall/play/' + session.client.label, minRows: 1, require: [/ถาม/], ...hiddenNow, assert, shot: path.join(process.env.HISTORY_SHOT_DIR || artifactDir, 'spyfall-history-play-' + session.client.label + '.png') });
        }
        console.log('2g. 360x740: top bar fits (7 × 44px), no page scroll, history sheet fits + still hides the secret');
        for (const session of [spySession, citizenSessions[0]]) {
            await session.page.setViewportSize({ width: 360, height: 740 });
            await delay(300);
            await checkHistory.checkFit(session.page, { bar: '.sf-top-meta', label: 'spyfall/360/' + session.client.label, assert });
            await checkHistory(session.page, { button: '#sfHistBtn', label: 'spyfall/360/' + session.client.label, minRows: 1, ...hiddenNow, assert, shot: path.join(process.env.HISTORY_SHOT_DIR || artifactDir, 'spyfall-history-play-' + session.client.label + '-360.png') });
        }
        for (const session of [spySession, citizenSessions[0]]) await session.page.setViewportSize({ width: 390, height: 844 });
        await checkHistory.checkFit(citizenSessions[1].page, { bar: '.sf-top-meta', label: 'spyfall/390', assert });
        console.log('3. capture vote');
        await Promise.all(sessions.map(session => waitUiPhase(session, 'vote')));
        await validateSessions(sessions, 'vote');
        screenshots.push(...await screenshotPhase(sessions, 'spyfall', 'vote', artifactDir));

        const spyClient = clients.find(client => client.label === 'spy');
        const citizenClient = clients.find(client => client.label !== 'spy');
        assert(spyClient && citizenClient, 'missing spy/citizen clients');
        console.log('3b. vote is two-step: first tap only selects, confirm sends');
        for (const session of sessions) {
            const targetPlayerId = session.client === spyClient ? citizenClient.playerId : spyClient.playerId;
            await session.page.click(`.sf-vote-pick[data-target-id="${targetPlayerId}"]`);
            await delay(150);
            const stillMine = await session.page.evaluate(() => !document.querySelector('.sf-vote-pick[disabled]'));
            assert(stillMine, `${session.client.label}: a single tap must not lock the vote`);
            await session.page.click('#sfConfirmVoteBtn');
            await delay(250);
        }

        console.log('4. capture finished');
        await Promise.all(sessions.map(session => waitUiPhase(session, 'finished')));
        await validateSessions(sessions, 'finished');
        for (const session of sessions) {
            const recap = await session.page.evaluate(() => ({
                rows: document.querySelectorAll('.sf-roster-row').length,
                why: document.querySelector('.sf-recap-why')?.textContent || '',
                me: document.querySelector('.sf-recap-me')?.textContent || '',
                note: document.getElementById('sfReturnNote')?.textContent || ''
            }));
            assert(recap.rows === 4, `${session.client.label}: recap should list every player's role, got ${recap.rows}`);
            assert(recap.why.length > 5, `${session.client.label}: recap should explain why`);
            assert(/คุณ(ชนะ|แพ้)/.test(recap.me), `${session.client.label}: recap should say if I won`);
            assert(/กลับห้องรอ/.test(recap.note), `${session.client.label}: recap should show the auto-return countdown`);
        }
        screenshots.push(...await screenshotPhase(sessions, 'spyfall', 'finished', artifactDir));
        for (const session of sessions.slice(0, 2)) {
            await require('./history-sheet-check')(session.page, { button: '#sfHistBtn', label: 'spyfall/finished/' + session.client.label, minRows: 3, require: [/รอบ 1/, new RegExp(locationName), /คนรู้สถานที่ชนะ|สายลับชนะ/, /จับถูก|จับผิด/, /ถาม/], forbid: [/\[object Object\]/], assert, shot: path.join(process.env.HISTORY_SHOT_DIR || artifactDir, 'spyfall-history-finished-' + session.client.label + '.png') });
        }
        await sessions[0].page.setViewportSize({ width: 360, height: 740 });
        await delay(300);
        await require('./history-sheet-check').checkFit(sessions[0].page, { bar: '.sf-top-meta', label: 'spyfall/finished/360', assert });
        await require('./history-sheet-check')(sessions[0].page, { button: '#sfHistBtn', label: 'spyfall/finished/360', minRows: 3, assert, shot: path.join(process.env.HISTORY_SHOT_DIR || artifactDir, 'spyfall-history-finished-360.png') });

        const pageErrors = sessions.flatMap(session => session.errors.filter(error =>
            !/Failed to load resource|Blocked attempt to show a 'beforeunload'/i.test(error)
        ));
        assert(pageErrors.length === 0, `browser errors: ${pageErrors.join(' | ')}`);

        console.log('SPYFALL_MOBILE_E2E ' + JSON.stringify({
            roomId,
            roles: clients.map(client => client.label),
            phases: Object.keys(PHASE_LABELS),
            screenshots: screenshots.length,
            artifactDir
        }));
    } finally {
        clients.forEach(client => client.socket.disconnect());
        await closeSessions(sessions);
        if (browser) await browser.close();
        await stopServer(server);
        restoreDataFiles(dataSnapshot);
    }
}

main().catch(error => {
    console.error('SPYFALL_MOBILE_E2E_FAIL', error.stack || error.message);
    process.exitCode = 1;
});

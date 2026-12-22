#!/usr/bin/env node
/**
 * ตลาดมืด บนมือถือ 390×844: จอเดียวจบ — ทุกช่วงที่เล่น หน้าไม่เลื่อนขึ้นลง และปุ่มหลักของช่วงนั้นอยู่ในจอ
 * ผู้เล่น 2 คนเล่นผ่านเบราว์เซอร์ (แตะปุ่มจริง) + 2 คนผ่าน socket · เล่นครบ 5 ยกจนหน้าสรุป · ถ่ายภาพทุกช่วง
 * รัน: npm run smoke:blackmarket:mobile   (ภาพอยู่ที่โฟลเดอร์ที่พิมพ์ตอนจบ หรือ BM_SHOTS_DIR)
 */
'use strict';

const fs = require('fs');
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

const failures = [];

async function waitUiPhase(session, phase, roundNumber) {
    await session.page.waitForFunction(([expected, round]) => {
        const chip = document.getElementById('phaseChip');
        const roundChip = document.getElementById('roundChip');
        const map = { market: 'phase-market', action: 'phase-action', finished: 'phase-finished' };
        const ok = chip && (chip.className.includes(map[expected]) || (expected === 'finished' && /ปิดโต๊ะ|จบ/.test(chip.textContent)));
        const roundOk = !round || (roundChip && roundChip.textContent.includes('รอบ ' + round + ' '));
        return ok && roundOk;
    }, [phase, roundNumber || 0], { timeout: 40000 });
    // รอฉากเปิดยก/จบเกม (ceremony) หายก่อน
    await delay(400);
    await session.page.waitForFunction(() => !document.getElementById('bmCeremonyOverlay')?.classList.contains('active'), null, { timeout: 15000 }).catch(() => {});
    await delay(400);
}

/** จอเดียวจบ: หน้าไม่เลื่อน + ปุ่มหลักอยู่ในจอทั้งปุ่ม */
async function oneScreen(session, label, primarySelector, artifactDir, shots) {
    const fit = await session.page.evaluate(selector => {
        const nodes = selector ? Array.from(document.querySelectorAll(selector)) : [];
        const visible = nodes.filter(node => { const r = node.getBoundingClientRect(); return r.width > 0 && r.height > 0; });
        // อยู่ในจอทั้งปุ่ม และแตะได้จริง (ไม่ถูกตัดโดยแผงที่เลื่อนได้ หรือมีอะไรทับ)
        const outside = visible.filter(node => {
            const r = node.getBoundingClientRect();
            if (r.top < -1 || r.bottom > innerHeight + 1 || r.left < -1 || r.right > innerWidth + 1) return true;
            const hit = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
            return !hit || !(hit === node || node.contains(hit));
        }).map(node => (node.id || node.className || node.tagName) + ' ' + Math.round(node.getBoundingClientRect().top) + '–' + Math.round(node.getBoundingClientRect().bottom));
        return {
            scroll: document.scrollingElement.scrollHeight - innerHeight,
            scrollX: document.documentElement.scrollWidth - innerWidth,
            found: visible.length,
            outside
        };
    }, primarySelector);
    const file = path.join(artifactDir, `${label}.png`);
    await session.page.screenshot({ path: file });
    shots.push(file);
    if (fit.scroll > 1) failures.push(`${label}: หน้าเลื่อนได้ ${fit.scroll}px`);
    if (fit.scrollX > 1) failures.push(`${label}: ล้นแนวนอน ${fit.scrollX}px`);
    if (primarySelector && !fit.found) failures.push(`${label}: ไม่เห็นปุ่มหลัก ${primarySelector}`);
    if (fit.outside.length) failures.push(`${label}: ปุ่มหลักหลุดจอ ${fit.outside.slice(0, 3).join(', ')}`);
    console.log(`   ${label}: scroll ${fit.scroll}px · ปุ่มหลัก ${fit.found} (${fit.outside.length} หลุด)`);
}

function botActionPayload(state) {
    const targets = (state.players || []).filter(player => player.alive && !player.isSelf);
    const cargoItems = state.actionHelp?.cargoItems || [];
    if (cargoItems.length > 0) return { actionType: 'deliver', itemId: cargoItems[0].id };
    if (targets.length > 0) return { actionType: 'intel', targetPlayerId: targets[0].playerId };
    return { actionType: 'pass' };
}

async function checkFit390(session) {
    await checkHistory.checkFit(session.page, { bar: '.bm-top-meta', label: 'bm/390', assert });
}

async function main() {
    const dataSnapshot = snapshotDataFiles();
    const artifactDir = process.env.BM_SHOTS_DIR || createArtifactDir('blackmarket');
    fs.mkdirSync(artifactDir, { recursive: true });
    const clients = [];
    const sessions = [];
    const shots = [];
    let server;
    let browser;

    try {
        server = await spawnServer({ MONGO_URL: '' });
        browser = await chromium.launch(require('./browserOptions')());

        for (let index = 0; index < 4; index += 1) {
            const client = attachStateEvent(createClient(server.baseUrl, `seat-${index + 1}`, 'blackmarketState'), 'blackmarketState');
            client.socket.on('blackmarketState', state => { client.lastState = state; });
            await connectClient(client);
            clients.push(client);
        }
        const [admin, ...guests] = clients;
        const created = await emitAck(admin.socket, 'createRoom', {
            playerId: admin.playerId, name: `BM Mobile ${Date.now()}`, gameMode: 'blackmarket', maxPlayers: 7, roundTime: 3
        });
        assert(created?.success && created.roomId, 'สร้างห้องไม่ได้: ' + JSON.stringify(created));
        const roomId = created.roomId;
        bindRoom(admin, roomId, 'blackmarket_requestState');
        for (const client of guests) {
            const joined = await emitAck(client.socket, 'joinRoom', { roomId, playerId: client.playerId });
            assert(joined?.success, `${client.label} join ไม่ได้`);
            bindRoom(client, roomId, 'blackmarket_requestState');
        }
        const started = await emitAck(admin.socket, 'startGameFromLobby', { roomId }, 30000);
        assert(started?.success, 'เริ่มเกมไม่ได้: ' + JSON.stringify(started));
        await Promise.all(clients.map(client => waitState(client, roomId, state => state.phase === 'market' && state.playerRole?.id, 30000)));

        // 2 คนแรกเล่นผ่านเบราว์เซอร์ (หัวห้อง + แขก) · 2 คนหลังผ่าน socket
        for (const client of clients.slice(0, 2)) {
            sessions.push(await createMobilePage(browser, server.baseUrl, roomId, client, '.bm-shell'));
        }
        const [hostPage, guestPage] = sessions;
        const socketSeats = clients.slice(2);

        for (let round = 1; round <= 5; round += 1) {
            console.log(`ยก ${round}: ตลาด`);
            await Promise.all(sessions.map(session => waitUiPhase(session, 'market', round)));
            if (round <= 2) {
                await oneScreen(hostPage, `r${round}-market-host`, '.bm-card-stage .offer-buy', artifactDir, shots);
                await oneScreen(guestPage, `r${round}-market-guest`, '.bm-card-stage .offer-buy', artifactDir, shots);
            }
            // แท็บอื่น (คนบนโต๊ะ / ข่าว) ก็ต้องไม่เลื่อนหน้า
            if (round === 1) {
                for (const tab of ['players', 'history']) {
                    const button = hostPage.page.locator(`.bm-mobile-tab-btn[data-tab="${tab}"]`);
                    if (await button.isVisible()) {
                        await button.click();
                        await delay(250);
                        await oneScreen(hostPage, `r1-tab-${tab}`, `.bm-mobile-tab-btn[data-tab="game"]`, artifactDir, shots);
                        await hostPage.page.click('.bm-mobile-tab-btn[data-tab="game"]');
                        await delay(250);
                    }
                }
            }
            // 🕘 ประวัติทีละยก: แถบบน ≥44px พอดี 360 · ยกแรกยังไม่มีผล · ยกต่อไปเห็นผลตลาด/ลงมือของยกก่อน (ไม่มีโน้ตลับ/ชื่อของ)
            if (round === 1) {
                await hostPage.page.setViewportSize({ width: 360, height: 740 });
                await delay(300);
                await checkHistory.checkFit(hostPage.page, { bar: '.bm-top-meta', label: 'bm/r1/360', assert });
                await checkHistory(hostPage.page, { button: '#bmHistBtn', label: 'bm/r1/360', assert, minRows: 1, require: [/▶ รอบนี้/, /ตลาดเปิดอยู่/] });
                assert((clients[0].lastState.roundLog || []).length === 0, 'roundLog empty before the first market closes');
                await hostPage.page.setViewportSize({ width: 390, height: 844 });
                await delay(300);
            }
            if (round === 2) {
                await checkFit390(guestPage);
                const h = await checkHistory(guestPage.page, { button: '#bmHistBtn', label: 'bm/r2/390', assert, minRows: 8,
                    require: [/ผลลงมือ/, /ผลตลาด/, /ซื้อ 1 ชิ้น/, /แอบดู/, /รอบ 2[\s\S]*รอบ 1[\s\S]*ผลลงมือ[\s\S]*ผลตลาด/],
                    forbid: [/ข่าวลับ/, /เข้ากระเป๋า/, /💵 \d/], shot: path.join(artifactDir, 'hist-r2-390.png') });
                assert(h.rows >= 8, 'round 1 market + action rows shown');
                const payload = JSON.stringify(clients[1].lastState.roundLog || []);
                assert(!/ข่าวลับ|เข้ากระเป๋า|privateReport|inventory/.test(payload), 'roundLog payload carries only public report entries');
                assert((clients[1].lastState.roundLog || []).every(e => e.items.every(it => Object.keys(it).every(k => ['kind', 'a', 't', 'role', 'icon', 'text', 'tone'].includes(k)))), 'roundLog item shape');
            }
            // หัวห้องซื้อของชิ้นแรกที่ซื้อได้ · แขกผ่าน
            const buy = hostPage.page.locator('.bm-card-stage .bm-offer .offer-buy:not([disabled])').first();
            if (await buy.count()) await buy.click(); else await hostPage.page.click('.bm-card-stage .bm-btn.alt.offer-buy');
            await hostPage.page.waitForSelector('.bm-card-stage .bm-undo-choice', { timeout: 10000 });
            if (round === 1) await oneScreen(hostPage, 'r1-market-locked', '.bm-card-stage .bm-undo-choice', artifactDir, shots);
            await guestPage.page.click('.bm-card-stage .bm-btn.alt.offer-buy');
            for (const seat of socketSeats) {
                const state = seat.lastState;
                const ackMarket = await emitAck(seat.socket, 'blackmarket_buyOffer', { roomId, playerId: seat.playerId, itemId: state.passChoice || '__pass__' });
                assert(ackMarket?.success, `${seat.label} ผ่านตลาดไม่ได้: ${ackMarket?.error}`);
            }

            console.log(`ยก ${round}: ลงมือ`);
            await Promise.all(sessions.map(session => waitUiPhase(session, 'action', round)));
            await Promise.all(socketSeats.map(seat => waitState(seat, roomId, state => state.phase === 'action' && state.roundNumber === round, 20000)));
            if (round <= 2) {
                await oneScreen(hostPage, `r${round}-action-host`, '.bm-card-stage .bm-simple-btn', artifactDir, shots);
                await oneScreen(guestPage, `r${round}-action-guest`, '.bm-card-stage .bm-simple-btn', artifactDir, shots);
            }
            if (round === 2) {
                await guestPage.page.setViewportSize({ width: 360, height: 740 });
                await delay(300);
                await oneScreen(guestPage, 'r2-action-360x740', '.bm-card-stage .bm-simple-btn', artifactDir, shots);
                await guestPage.page.setViewportSize({ width: 390, height: 844 });
                await delay(300);
            }
            if (round === 1) {
                await guestPage.page.click('.bm-card-stage .bm-simple-btn[data-simple="intel"]');
                await guestPage.page.waitForSelector('.bm-simple-pick-btn');
                await oneScreen(guestPage, 'r1-action-pick-target', '.bm-card-stage .bm-simple-pick-btn', artifactDir, shots);
                await guestPage.page.click('[data-simple-cancel]');
                // ทุกท่าต้องเห็นตั้งแต่แรก ไม่มีเมนูซ่อน
                assert((await guestPage.page.$$('.bm-card-stage .bm-simple-btn')).length === 9, 'ต้องเห็นครบ 9 ท่า');
                const cut = await guestPage.page.$$eval('.bm-card-stage .bm-simple-btn', els => els.filter(el => { const r = el.getBoundingClientRect(); const top = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2); return r.top < 0 || r.bottom > innerHeight || r.right > innerWidth || !(top && el.contains(top)); }).map(el => el.dataset.simple));
                assert(cut.length === 0, 'ท่าที่ตกจอหรือโดนบัง: ' + cut.join(', '));
            }
            // หัวห้องส่งของถ้ามี ไม่งั้นผ่าน · แขกสืบข่าวคนแรก
            const deliver = hostPage.page.locator('.bm-card-stage .bm-simple-btn[data-simple="deliver"]:not([disabled])');
            if (await deliver.count()) {
                await deliver.click();
                const pick = hostPage.page.locator('.bm-simple-pick-btn[data-pick-action="deliver"]').first();
                if (await pick.count()) await pick.click();
            } else {
                await hostPage.page.click('.bm-card-stage .bm-simple-btn[data-simple="pass"]');
            }
            await hostPage.page.waitForSelector('.bm-card-stage .bm-undo-choice', { timeout: 10000 });
            if (round === 1) await oneScreen(hostPage, 'r1-action-locked', '.bm-card-stage .bm-undo-choice', artifactDir, shots);
            await guestPage.page.click('.bm-card-stage .bm-simple-btn[data-simple="intel"]');
            await guestPage.page.click('.bm-simple-pick-btn >> nth=0');
            for (const seat of socketSeats) {
                const state = seat.lastState;
                if (!state.self?.alive) continue;
                const result = await emitAck(seat.socket, 'blackmarket_submitAction', { roomId, playerId: seat.playerId, ...botActionPayload(state) });
                assert(result?.success, `${seat.label} ลงมือไม่ได้: ${result?.error}`);
            }
            if (round === 1) {
                await Promise.all(sessions.map(session => waitUiPhase(session, 'market', 2)));
                await hostPage.page.waitForSelector('#bmRoundSummary:not([style*="none"])', { timeout: 10000 }).catch(() => {});
                await oneScreen(hostPage, 'r2-market-with-report', '.bm-card-stage .offer-buy', artifactDir, shots);
                // ผลยกที่แล้วพับไว้ → แตะเปิดเป็นแผ่นล่าง → แตะหัวแผ่นปิด
                await hostPage.page.click('#bmRoundSummary');
                await hostPage.page.waitForSelector('#bmRoundSummary.is-open');
                await oneScreen(hostPage, 'r2-round-report-sheet', '#bmRoundSummary.is-open .bm-round-summary-title', artifactDir, shots);
                await hostPage.page.click('#bmRoundSummary.is-open .bm-round-summary-title');
                await hostPage.page.waitForSelector('#bmRoundSummary:not(.is-open)');
                // จอเล็ก 360×740 ก็ยังจบในจอเดียว
                await hostPage.page.setViewportSize({ width: 360, height: 740 });
                await delay(300);
                await oneScreen(hostPage, 'r2-market-360x740', '.bm-card-stage .offer-buy', artifactDir, shots);
                await hostPage.page.setViewportSize({ width: 390, height: 844 });
                await delay(300);
            }
        }

        console.log('จบเกม: หน้าสรุป');
        await Promise.all(sessions.map(session => waitUiPhase(session, 'finished')));
        await oneScreen(hostPage, 'finished-host', '#restartBlackMarket, #backToBlackMarketLobby', artifactDir, shots);
        await oneScreen(guestPage, 'finished-guest', '#backToBlackMarketLobby', artifactDir, shots);
        await hostPage.page.setViewportSize({ width: 360, height: 740 });
        await delay(300);
        await checkHistory.checkFit(hostPage.page, { bar: '.bm-top-meta', label: 'bm/finished/360', assert });
        const hFin = await checkHistory(hostPage.page, { button: '#bmHistBtn', label: 'bm/finished/360', assert, minRows: 20,
            require: [/จบเกม/, /👑 \d/, /จบเกม[\s\S]*รอบ 5[\s\S]*รอบ 4[\s\S]*รอบ 3[\s\S]*รอบ 2[\s\S]*รอบ 1/], forbid: [/▶ รอบนี้/],
            shot: path.join(artifactDir, 'hist-finished-360.png') });
        // อยู่ในสถานะห้อง: โหลดหน้าใหม่ยังครบ
        await hostPage.page.reload();
        await waitUiPhase(hostPage, 'finished');
        await delay(300);
        const hRe = await checkHistory(hostPage.page, { button: '#bmHistBtn', label: 'bm/finished/reload', assert, minRows: 20 });
        assert(hRe.rows === hFin.rows, `history survives a refresh (${hRe.rows} vs ${hFin.rows})`);
        await hostPage.page.setViewportSize({ width: 390, height: 844 });

        for (const session of sessions) {
            const errors = session.errors.filter(text => !/favicon|ERR_INTERNET|fonts\.g|autoplay|AudioContext/i.test(text));
            if (errors.length) failures.push(`${session.client.label}: JS error ${errors.slice(0, 3).join(' | ')}`);
        }
        console.log(`ภาพ: ${artifactDir}`);
        if (failures.length) throw new Error('จอเดียวจบไม่ผ่าน:\n - ' + failures.join('\n - '));
        console.log('✅ ตลาดมืดมือถือ 390×844: ทุกช่วงหน้าไม่เลื่อน ปุ่มหลักอยู่ในจอ');
    } finally {
        await closeSessions(sessions);
        clients.forEach(client => client.socket.close());
        if (browser) await browser.close();
        await stopServer(server);
        restoreDataFiles(dataSnapshot);
    }
}

main().catch(error => {
    console.error('❌', error.stack || error.message);
    process.exitCode = 1;
});

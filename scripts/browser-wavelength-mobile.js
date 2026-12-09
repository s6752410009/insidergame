#!/usr/bin/env node
'use strict';

/**
 * คลื่นความคิด — จอเดียวจบบนมือถือ (390×844 + 360×740)
 * เล่นจริง 3 จอ + บอท socket 1 ตัว ผ่านเฟส ใบ้ → ทาย → เปิดเป้า
 * ทุกเฟส: หน้าไม่เลื่อนขึ้นลง · ปุ่มหลัก (ส่งคำใบ้/ล็อก/รอบต่อไป/พร้อม) อยู่ในจอครบ ≥44px · หน้าปัดอยู่ในจอ · ถ่ายภาพทุกเฟส
 * รัน: npm run smoke:wavelength:mobile
 */
const path = require('path');
const { chromium } = require('playwright');
const checkHistory = require('./history-sheet-check');
const {
    assert,
    attachStateEvent,
    bindRoom,
    connectClient,
    createArtifactDir,
    createClient,
    delay,
    emitAck,
    restoreDataFiles,
    snapshotDataFiles,
    spawnServer,
    stopServer
} = require('./mobile-e2e-utils');

const IGNORE = /favicon|manifest|service-worker|autoplay|play\(\) failed|AudioContext|\.mp3|vibrate|googleapis|gstatic|ERR_QUIC|Failed to load resource|beforeunload/i;

async function openPhone(browser, baseUrl, roomId, client) {
    const context = await browser.newContext({
        viewport: { width: 390, height: 844 },
        deviceScaleFactor: 2,
        isMobile: true,
        hasTouch: true,
        userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 Mobile/15E148'
    });
    await context.addInitScript(() => {
        try { sessionStorage.setItem('insiderPromoSeen', '1'); localStorage.setItem('ig-firstplay-wavelength', '1'); } catch (e) { /* ignore */ }
    });
    const page = await context.newPage();
    const errors = [];
    page.on('pageerror', error => errors.push(String(error.message || error)));
    page.on('console', message => { if (message.type() === 'error' && !IGNORE.test(message.text())) errors.push(message.text()); });
    await page.goto(`${baseUrl}/game/${roomId}?playerId=${encodeURIComponent(client.playerId)}`, { waitUntil: 'domcontentloaded', timeout: 30000 });
    await page.waitForSelector('#wlRoot', { timeout: 30000 });
    return { context, page, errors, client };
}

// ลากเข็มบนหน้าปัดจริง (ค่า 0–100)
async function dialPoint(page, value) {
    const box = await page.locator('#wlDial').boundingBox();
    const a = (180 - value * 1.8) * Math.PI / 180;
    return { x: box.x + (200 + 150 * Math.cos(a)) / 400 * box.width, y: box.y + (200 - 150 * Math.sin(a)) / 214 * box.height };
}
async function drag(page, from, to) {
    const a = await dialPoint(page, from);
    const b = await dialPoint(page, to);
    await page.mouse.move(a.x, a.y);
    await page.mouse.down();
    for (let i = 1; i <= 12; i += 1) await page.mouse.move(a.x + (b.x - a.x) * i / 12, a.y + (b.y - a.y) * i / 12);
    await page.mouse.up();
}

async function waitFor(fn, ms, label) {
    const until = Date.now() + ms;
    while (Date.now() < until) {
        if (await fn()) return true;
        await delay(80);
    }
    throw new Error('รอไม่ถึง: ' + label);
}

// จอเดียวจบ: หน้าไม่เลื่อน · ปุ่มหลักอยู่ในจอครบและสูง ≥44px · หน้าปัดอยู่ในจอ · ไม่เลื่อนแนวนอน
async function assertOneScreen(session, label, primarySelector) {
    const fit = await session.page.evaluate(sel => {
        const vh = window.innerHeight;
        const inView = el => { const r = el.getBoundingClientRect(); return r.width > 0 && r.top >= -1 && r.bottom <= vh + 1; };
        const primary = sel ? document.querySelector(sel) : null;
        const dial = document.getElementById('wlDialWrap');
        const stage = document.querySelector('.wl-stage');
        const small = Array.from(document.querySelectorAll('#wlRoot button, #wlRoot input')).filter(el => {
            const r = el.getBoundingClientRect();
            return r.width > 0 && r.height > 0 && r.height < 43.5 && !el.closest('.wl-sheet');
        }).map(el => el.id || el.className);
        return {
            scroll: document.scrollingElement.scrollHeight - vh,
            wide: document.documentElement.scrollWidth - window.innerWidth,
            primary: primary ? { ok: inView(primary), h: primary.getBoundingClientRect().height } : null,
            dial: dial ? inView(dial) : false,
            stageOverflow: stage ? stage.scrollHeight - stage.clientHeight : 0,
            small
        };
    }, primarySelector || null);
    assert(fit.scroll <= 1, `${label}: หน้าเลื่อนขึ้นลงบนมือถือ (${fit.scroll}px)`);
    assert(fit.wide <= 1, `${label}: หน้าเลื่อนแนวนอน (${fit.wide}px)`);
    assert(fit.dial, `${label}: หน้าปัดต้องอยู่ในจอครบ`);
    assert(fit.stageOverflow <= 2, `${label}: เวทีล้นต้องเลื่อนในกรอบ (${fit.stageOverflow}px)`);
    assert(fit.small.length === 0, `${label}: ปุ่มเล็กกว่า 44px: ${fit.small.join(', ')}`);
    if (primarySelector) {
        assert(fit.primary, `${label}: ไม่พบปุ่มหลัก ${primarySelector}`);
        assert(fit.primary.ok && fit.primary.h >= 44, `${label}: ปุ่มหลัก ${primarySelector} ต้องอยู่ในจอและสูง ≥44px (${JSON.stringify(fit.primary)})`);
    }
    return fit;
}

async function main() {
    const dataSnapshot = snapshotDataFiles();
    const artifactDir = process.env.WAVELENGTH_MOBILE_SHOT_DIR || createArtifactDir('wavelength');
    const long = '600000';
    const clients = [];
    const sessions = [];
    const shots = [];
    let server;
    let browser;
    const shot = async (session, name) => {
        const file = path.join(artifactDir, `${name}.png`);
        await session.page.screenshot({ path: file });
        shots.push(file);
    };

    try {
        server = await spawnServer({ MONGO_URL: '', WAVELENGTH_CLUE_MS: long, WAVELENGTH_GUESS_MS: long, WAVELENGTH_REVEAL_MS: long });
        for (let index = 0; index < 4; index += 1) {
            const client = attachStateEvent(createClient(server.baseUrl, index === 3 ? 'bot' : `seat-${index + 1}`, 'wavelengthState'), 'wavelengthState');
            await connectClient(client);
            clients.push(client);
        }
        const [host, ...rest] = clients;
        const bot = clients[3];
        const created = await emitAck(host.socket, 'createRoom', {
            playerId: host.playerId, name: `Wavelength Mobile E2E ${Date.now()}`, gameMode: 'wavelength', maxPlayers: 8, wavelengthMode: 'solo'
        });
        assert(created?.success && created.roomId, `create room failed: ${created?.error || 'unknown'}`);
        const roomId = created.roomId;
        bindRoom(host, roomId, 'wavelength_requestState');
        for (const client of rest) {
            const joined = await emitAck(client.socket, 'joinRoom', { roomId, playerId: client.playerId });
            assert(joined?.success, `${client.label} join failed: ${joined?.error || 'unknown'}`);
            bindRoom(client, roomId, 'wavelength_requestState');
        }
        const started = await emitAck(host.socket, 'startGameFromLobby', { roomId }, 30000);
        assert(started?.success, `start failed: ${started?.error || 'unknown'}`);
        await delay(1500);
        bindRoom(bot, roomId, 'wavelength_requestState');
        // state ของคลื่นความคิดไม่มี roomId — ดูอันล่าสุดของบอทแทน
        await waitFor(() => { const st = bot.states[bot.states.length - 1]; return st && st.phase === 'clue'; }, 30000, 'clue phase');

        // 3 จอมือถือ (ปิด socket ของคนนั้น — หน้าเว็บต่อเอง) + บอท socket
        browser = await chromium.launch({ headless: true }).catch(() => chromium.launch({ headless: true }));
        for (const client of clients.slice(0, 3)) {
            client.socket.close();
            sessions.push(await openPhone(browser, server.baseUrl, roomId, client));
        }
        await delay(2000);
        const latest = () => bot.states[bot.states.length - 1];

        console.log('1. ช่วงใบ้: ผู้ใบ้เลือกการ์ด+พิมพ์ · คนอื่นรอ');
        await waitFor(async () => {
            for (const s of sessions) if (await s.page.$('.wl-option')) return true;
            return false;
        }, 10000, 'giver options');
        let giver = null;
        for (const s of sessions) if (await s.page.$('.wl-option')) giver = s;
        assert(giver, 'ต้องมีผู้ใบ้ในจอมือถือ (รอบแรก)');
        const guessers = sessions.filter(s => s !== giver);
        await delay(8200); // แถบข้อตกลงด้านบนหายก่อนถ่าย
        await assertOneScreen(giver, 'clue/giver', '#wlClueBtn');
        await shot(giver, 'clue-giver-pick');
        for (const s of guessers) await assertOneScreen(s, `clue/${s.client.label}`, null);
        await shot(guessers[0], 'clue-guesser-waiting');
        await giver.page.click('.wl-option[data-index="0"]');
        await waitFor(() => giver.page.$('.wl-option.is-picked'), 3000, 'picked');
        await giver.page.fill('#wlClueInput', 'ตลาดน้ำตอนเช้า');
        await delay(300);
        await assertOneScreen(giver, 'clue/giver-typing', '#wlClueBtn');
        await shot(giver, 'clue-giver-typing');
        await giver.page.click('#wlClueBtn');

        console.log('2. ช่วงทาย: หน้าปัด + คำใบ้ + ปุ่มล็อกอยู่ในจอเดียว');
        for (const s of guessers) await waitFor(() => s.page.$('#wlLockBtn'), 8000, `guess ${s.client.label}`);
        await delay(600);
        for (const s of guessers) await assertOneScreen(s, `guess/${s.client.label}`, '#wlLockBtn');
        await assertOneScreen(giver, 'guess/giver', null);
        await shot(guessers[0], 'guess-guesser');
        await shot(giver, 'guess-giver-watching');
        // จอเล็ก 360×740
        await guessers[0].page.setViewportSize({ width: 360, height: 740 });
        await delay(500);
        await assertOneScreen(guessers[0], 'guess/360x740', '#wlLockBtn');
        await shot(guessers[0], 'guess-guesser-360');
        // 🕘 ช่วงทายรอบแรก: ยังไม่มีรอบที่เปิดเป้า — แผ่นว่าง · payload ไม่มีรอบไหนเลย (เป้ารอบนี้ไม่หลุด)
        assert((latest().rounds || []).length === 0, 'ช่วงทาย: payload ยังไม่มีรอบที่เปิดเป้า');
        await checkHistory.checkFit(guessers[0].page, { bar: '.wl-tools', label: 'wavelength/guess/360', assert });
        await checkHistory(guessers[0].page, {
            button: '#wlHistBtn', label: 'wavelength/guess/360', assert, minRows: 0,
            forbidSel: ['[data-kind="round"]', '[data-kind="pin"]'], require: [/ยังไม่มี/]
        });
        await guessers[0].page.setViewportSize({ width: 390, height: 844 });
        await delay(400);
        // หัวห้องช่วงทาย: มีปุ่มข้าม/จบเกม/🕘 ในแถบบน — ต้องพอดีทั้ง 390 และ 360 (วิธีเล่นย้ายเข้าหัวแผ่น 📜)
        {
            const hostS = sessions[0];
            assert(await hostS.page.isVisible('#wlSkipBtn'), 'หัวห้องเห็นปุ่มข้ามช่วงทาย');
            for (const size of [{ width: 390, height: 844 }, { width: 360, height: 740 }]) {
                await hostS.page.setViewportSize(size);
                await delay(400);
                await checkHistory.checkFit(hostS.page, { bar: '.wl-tools', label: `wavelength/guess/host/${size.width}`, assert });
            }
            assert(await hostS.page.locator('#wlSheet .wl-sheet-head #wlHowBtn').count() === 1, 'มือถือ: วิธีเล่นอยู่ในหัวแผ่น 📜');
            await shot(hostS, 'guess-host-360');
            await hostS.page.setViewportSize({ width: 390, height: 844 });
            await delay(300);
        }
        await drag(guessers[0].page, 50, 28);
        await drag(guessers[1].page, 50, 70);
        await delay(300);
        await guessers[0].page.click('#wlLockBtn');
        await waitFor(async () => /ล็อกแล้ว/.test(await guessers[0].page.textContent('#wlDock')), 4000, 'locked');
        await assertOneScreen(guessers[0], 'guess/locked', null);
        await shot(guessers[0], 'guess-locked');
        await guessers[1].page.click('#wlLockBtn');
        await waitFor(() => latest() && latest().phase === 'guess' && latest().self && latest().self.isGuesser, 5000, 'bot guess');
        const lock = await emitAck(bot.socket, 'wavelength_lock', { value: 55, round: latest().round, phase: 'guess' });
        assert(lock?.success !== false, 'bot lock failed: ' + JSON.stringify(lock));

        console.log('3. เปิดเป้า: ผลรอบ + ปุ่มรอบต่อไป/พร้อม อยู่ในจอ');
        for (const s of sessions) await waitFor(() => s.page.$('.wl-pin'), 6000, `pins ${s.client.label}`);
        await delay(2800);
        for (const s of sessions) {
            const primary = (await s.page.$('#wlNextBtn')) ? '#wlNextBtn' : ((await s.page.$('#wlReadyBtn')) ? '#wlReadyBtn' : null);
            await assertOneScreen(s, `reveal/${s.client.label}`, primary);
        }
        await shot(sessions[0], 'reveal-host');
        await shot(sessions[1], 'reveal-player');

        console.log('3b. 🕘 ประวัติ: รอบที่เปิดแล้ว = หน้าปัดจิ๋ว + เป้า + ผู้ใบ้ + เข็มทุกคนพร้อมแต้ม');
        const target1 = latest().lastRound.target;
        const histOpts = {
            button: '#wlHistBtn', assert, minRows: 1 + 3,
            require: [new RegExp('เป้า ' + target1), /ผู้ใบ้/, /ตลาดน้ำตอนเช้า/, /\+\d/], forbidSel: ['[data-kind="skip"]']
        };
        await checkHistory.checkFit(sessions[0].page, { bar: '.wl-tools', label: 'wavelength/reveal/host/390', assert });
        await checkHistory(sessions[1].page, { ...histOpts, label: 'wavelength/reveal/390', shot: path.join(artifactDir, 'hist-reveal-390.png') });
        await sessions[0].page.setViewportSize({ width: 360, height: 740 });
        await delay(500);
        await checkHistory.checkFit(sessions[0].page, { bar: '.wl-tools', label: 'wavelength/reveal/host/360', assert });
        await checkHistory(sessions[0].page, { ...histOpts, label: 'wavelength/reveal/host/360', shot: path.join(artifactDir, 'hist-reveal-host-360.png') });
        assert(await sessions[0].page.$$eval('svg.wl-hs-dial line', els => els.length) >= 3, '🕘 หน้าปัดจิ๋วมีเข็มทุกคน');
        await sessions[0].page.setViewportSize({ width: 390, height: 844 });
        await delay(400);

        console.log('4. แผ่น 📜 คะแนน+บันทึก เปิด/ปิดได้ หน้าไม่เลื่อน');
        const p = sessions[1];
        await p.page.click('#wlSheetBtn');
        await p.page.waitForSelector('#wlSheet', { state: 'visible', timeout: 5000 });
        await delay(300);
        assert(/คะแนน/.test(await p.page.textContent('#wlBoard')), 'แผ่น 📜 ต้องมีตารางคะแนน');
        await shot(p, 'sheet-score-log');
        await p.page.click('#wlSheetClose');
        assert(!(await p.page.isVisible('#wlSheet')), 'ปิดแผ่นแล้วต้องหายไป');
        await assertOneScreen(p, 'reveal/after-sheet', (await p.page.$('#wlReadyBtn')) ? '#wlReadyBtn' : null);

        // รอบ 2 เริ่มได้จากปุ่มบนจอ (หัวห้อง)
        await sessions[0].page.click('#wlNextBtn');
        await waitFor(() => latest() && latest().phase === 'clue' && latest().round === 2, 6000, 'round 2');
        // รีเฟรชแล้วประวัติยังอยู่ (เก็บใน state ห้อง) · รอบ 2 ที่กำลังเล่นไม่อยู่ในประวัติ
        assert(latest().rounds.length === 1 && latest().rounds[0].round === 1, 'payload: มีแค่รอบที่จบ');
        await p.page.reload({ waitUntil: 'domcontentloaded' });
        await p.page.waitForSelector('#wlRoot', { timeout: 30000 });
        await delay(1500);
        await checkHistory(p.page, { button: '#wlHistBtn', label: 'wavelength/after-reload', assert, minRows: 4, require: [/ตลาดน้ำตอนเช้า/] });

        const pageErrors = sessions.flatMap(s => s.errors);
        assert(pageErrors.length === 0, `browser errors: ${pageErrors.join(' | ')}`);
        console.log('WAVELENGTH_MOBILE_E2E ' + JSON.stringify({ roomId, screenshots: shots.length, artifactDir }));
    } finally {
        clients.forEach(client => client.socket.disconnect());
        await Promise.all(sessions.map(s => s.context.close().catch(() => {})));
        if (browser) await browser.close();
        await stopServer(server);
        restoreDataFiles(dataSnapshot);
    }
}

main().catch(error => {
    console.error('WAVELENGTH_MOBILE_E2E_FAIL', error.stack || error.message);
    process.exitCode = 1;
});

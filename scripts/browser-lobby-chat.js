#!/usr/bin/env node
/**
 * ห้องรอจบในจอเดียว: แชทเป็นปุ่มลอยแบบเดียวกับบนโต๊ะ และไม่ต้องเลื่อนหน้าหาปุ่มไหนเลย
 *   node scripts/browser-lobby-chat.js [chat|fit]        (ภาพหน้าจอ: ดูบรรทัด artifacts)
 */
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { startSite } = require('./liveSite');
const { chromium } = require('playwright');

const TIMEOUT = Number(process.env.SMOKE_TIMEOUT_MS || 15000);
const SHOTS = fs.mkdtempSync(path.join(os.tmpdir(), 'lobby-chat-'));
const PHONE = { width: 390, height: 844 }, SMALL = { width: 320, height: 568 }, SHORT = { width: 360, height: 640 }, DESK = { width: 1280, height: 800 };
const MODES = require('../games/engineRegistry').getAvailableGameModes().map(mode => mode.id);
let checks = 0;
const ok = (value, label) => { assert.ok(value, label); checks++; };
const same = (actual, expected, label) => { assert.deepEqual(actual, expected, label); checks++; };

(async () => {
    const site = await startSite();
    const browser = await chromium.launch(require('./browserOptions')());
    const errors = [];
    let people = 0;

    async function open(size, { name = 'คน' + ++people, setup } = {}) {
        const context = await browser.newContext({ viewport: size, locale: 'th-TH', isMobile: size.width < 700, hasTouch: size.width < 700 });
        context.setDefaultTimeout(TIMEOUT);
        await context.route(/cdnjs|bgm/, route => route.abort());
        await context.addInitScript(() => { try { sessionStorage.setItem('insiderPromoSeen', '1'); } catch (error) { /* หน้าว่าง */ } });
        if (setup) await context.addInitScript(setup);
        const page = await context.newPage();
        page.on('pageerror', error => errors.push(page.url() + ' ' + error.message));
        page.on('dialog', dialog => dialog.accept());
        page.shot = label => page.screenshot({ path: path.join(SHOTS, `${label}-${size.width}.png`) });
        page.go = async route => { await page.goto(site.base + route); await page.waitForFunction(() => window.appSocket?.connected && window.Swal); };
        page.box = selector => page.evaluate(selector => {
            const item = [...document.querySelectorAll(selector)].find(one => one.getClientRects().length);
            if (!item) return null;
            const { left, top, right, bottom, width, height } = item.getBoundingClientRect();
            return { left, top, right, bottom, width, height, text: item.textContent.trim() };
        }, selector);
        if (name) {
            page.playerId = (await (await context.request.post(site.base + '/api/identity/start', { data: {} })).json()).playerId;
            ok((await (await context.request.post(site.base + '/profile/updateName', { data: { name } })).json()).success, 'ตั้งชื่อ ' + name);
        }
        return page;
    }

    /** หัวห้องกับแขกในห้องรอ */
    async function room(size, gameMode) {
        const host = await open(size), guest = await open(size);
        const { roomId } = await (await host.context().request.post(site.base + '/api/rooms', { data: { gameMode, name: 'บ้านเรา' } })).json();
        await host.go('/room/' + roomId);
        await guest.go('/rooms');
        ok((await guest.evaluate(roomId => new Promise(done => window.appSocket.emit('joinRoom', { roomId }, done)), roomId)).success, 'แขกเข้าห้อง');
        await guest.go('/room/' + roomId);
        await host.waitForSelector(`.kick-btn[data-player-id="${guest.playerId}"]`);
        return { host, guest, roomId };
    }

    /** ปุ่มที่คนใช้ในห้องรอ ต้องเห็นทั้งปุ่มโดยไม่ต้องเลื่อน และไม่มีอะไรทับ */
    const covered = (page, selectors) => page.evaluate(selectors => selectors.flatMap(selector => [...document.querySelectorAll(selector)].filter(item => item.getClientRects().length).flatMap(item => {
        const { left, top, right, bottom } = item.getBoundingClientRect(), middle = (left + right) / 2;
        if (left < 0 || top < 0 || right > innerWidth || bottom > innerHeight) return [`${selector} อยู่นอกจอ (${Math.round(top)}-${Math.round(bottom)} จาก ${innerHeight})`];
        return [top + 3, (top + bottom) / 2, bottom - 3].map(y => document.elementFromPoint(middle, y)).filter(hit => !item.contains(hit)).slice(0, 1).map(hit => `${selector} ถูก ${hit?.id || hit?.className} ทับ`);
    })), selectors);
    const scrolls = page => page.evaluate(() => { scrollTo({ top: 9999, behavior: 'instant' }); const moved = Math.round(scrollY); scrollTo({ top: 0, behavior: 'instant' }); return moved; });
    const MAIN = ['#btnStartGameLobby', '#btnCopyRoomLink', '#btnEditRoom', '.btn-add-bots', '#lobbySettings > summary', '#btnLeaveRoom', '#toggleChat', '#btnChangeGame'];

    /** ทุกเกม: หน้าไม่เลื่อน ทุกปุ่มหลักเห็นครบ ทั้งตอนอยู่คนเดียวและตอนคนเต็มห้อง */
    async function fit(size, modes) {
        const host = await open(size);
        for (const gameMode of modes) {
            const at = `${gameMode} ${size.width}x${size.height}`;
            const { roomId } = await (await host.context().request.post(site.base + '/api/rooms', { data: { gameMode, name: 'ห้องของเพื่อนๆ' } })).json();
            await host.go('/room/' + roomId);
            await host.waitForSelector('.lobby-player-item', { state: 'attached' });
            const settings = await host.$eval('#lobbySettings', panel => panel.open);
            if (settings) await host.click('#lobbySettings > summary');
            for (const people of [1, 12]) {
                await host.evaluate(people => {
                    const list = document.getElementById('lobbyPlayers'), row = list.querySelector('.lobby-player-item');
                    while (list.children.length < people) list.append(row.cloneNode(true));
                }, people);
                same(await scrolls(host), 0, `${at} ${people} คน: ทั้งหน้าไม่ต้องเลื่อน`);
                same(await covered(host, MAIN), [], `${at} ${people} คน: ปุ่มหลักเห็นครบ`);
            }
            ok((await host.box('#lobbyPlayers')).height >= 96, `${at}: เห็นชื่อผู้เล่นอย่างน้อยสองแถว`);
            if (['insider', 'slave', 'codenames'].includes(gameMode)) await host.shot('players-' + gameMode);
            await host.click('#lobbySettings > summary');
            same(await scrolls(host), 0, `${at}: เปิดตั้งค่าแล้วหน้าก็ไม่เลื่อน`);
            same(await covered(host, ['#btnStartGameLobby', '#lobbySettings > summary', '#btnLeaveRoom', '#toggleChat']), [], `${at}: เปิดตั้งค่าแล้วปุ่มหลักยังเห็นครบ`);
            if (['insider', 'coup', 'codenames'].includes(gameMode)) await host.shot('settings-' + gameMode);
        }
        await host.context().close();
    }

    async function chat(size) {
        const { host, guest } = await room(size, 'insider'), at = `แชท ${size.width}`;
        const shown = (page, selector) => page.evaluate(selector => !!document.querySelector(selector)?.getClientRects().length, selector);
        same([await shown(host, '#chatBox'), await shown(host, '#chatUnreadDot')], [false, false], `${at}: เริ่มมาปิดอยู่ และคนเข้าห้องไม่นับเป็นข้อความใหม่`);
        const button = await host.box('#toggleChat');
        ok(button.width >= 44 && button.height >= 44, `${at}: ปุ่มแชทกดง่าย`);

        // เพื่อนพิมพ์มาตอนแชทปิดอยู่: เห็นข้อความทันทีข้างปุ่ม
        await guest.click('#toggleChat');
        ok(await shown(guest, '#chatInput'), `${at}: กดแล้วเปิด`);
        await guest.fill('#chatInput', 'เล่น <b>เกมไหน</b> ดี');
        await guest.press('#chatInput', 'Enter');
        await host.waitForSelector('#lobbyChatPeek:not([hidden])');
        const peek = await host.box('#lobbyChatPeek');
        ok(peek.text.includes('เล่น <b>เกมไหน</b> ดี'), `${at}: ข้อความล่าสุดโผล่เหนือปุ่ม (${peek.text})`);
        ok(peek.left >= 0 && peek.right <= size.width && peek.bottom <= button.top + 1, `${at}: ไม่ล้นจอ ไม่ทับปุ่ม`);
        ok(await shown(host, '#chatUnreadDot'), `${at}: มีจุดบอกว่ามีข้อความใหม่`);
        same(await shown(guest, '#lobbyChatPeek'), false, `${at}: คนที่เปิดแชทอยู่ไม่เห็นซ้ำ`);
        await host.shot('peek');

        // กดข้อความที่โผล่มา = เปิดแชท
        await host.click('#lobbyChatPeek');
        same([await shown(host, '#chatBox'), await shown(host, '#lobbyChatPeek'), await shown(host, '#chatUnreadDot')], [true, false, false], `${at}: กดข้อความแล้วเปิดแชท`);
        const box = await host.box('#chatBox');
        ok(box.left >= 0 && box.top >= 0 && box.right <= size.width && box.bottom <= button.top, `${at}: กล่องแชทอยู่ในจอ เหนือปุ่ม`);
        same(await covered(host, ['#chatInput', '#sendChat', '#closeChat', '#toggleChat', '#btnLeaveRoom']), [], `${at}: พิมพ์และปิดได้`);
        same(await host.locator('#chatMessages .chat-note').count() > 0, true, `${at}: คนเข้าห้องเป็นบรรทัดเล็ก`);
        await host.fill('#chatInput', 'เอาเกมนี้แหละ');
        await host.click('#sendChat');
        await guest.locator('#chatMessages', { hasText: 'เอาเกมนี้แหละ' }).waitFor();
        await host.shot('open');
        await host.click('#toggleChat');
        same(await shown(host, '#chatBox'), false, `${at}: กดปุ่มเดิมแล้วปิด`);

        // เปิดหน้าใหม่: ข้อความเก่ายังอยู่ แต่ไม่เตือนซ้ำ
        await host.reload();
        await host.locator('#chatMessages', { hasText: 'เอาเกมนี้แหละ' }).waitFor({ state: 'attached' });
        same([await shown(host, '#chatUnreadDot'), await shown(host, '#lobbyChatPeek')], [false, false], `${at}: ข้อความเก่าไม่เตือน`);
        await host.context().close();
        await guest.context().close();
    }

    try {
        const half = Math.ceil(MODES.length / 2), only = process.argv[2];
        const jobs = [
            ...[PHONE, SMALL, DESK].map(size => ['chat', () => chat(size)]),
            ...[PHONE, SHORT, DESK].flatMap(size => [MODES.slice(0, half), MODES.slice(half)].map(modes => ['fit', () => fit(size, modes)]))
        ].filter(([name]) => !only || only === name);
        await Promise.all([0, 1, 2].map(async () => { while (jobs.length) await jobs.shift()[1](); }));
        same(errors, [], 'หน้าเว็บไม่พัง');
        console.log(`Lobby chat: ${checks} checks passed`);
    } finally {
        console.log('artifacts: ' + SHOTS);
        await browser.close();
        await site.stop();
    }
})().catch(error => { console.error(error); process.exit(1); });

#!/usr/bin/env node
/**
 * สิ่งที่หน้าเว็บบอกคนเล่น ต้องเห็นและอยู่ถูกที่ บนมือถือกับคอม:
 * เน็ตหลุดในห้องรอ · แชทที่ส่งไม่ผ่าน · กล่องข้อความอยู่บนสุดเสมอ · ปุ่มกดง่าย · ปุ่ม Google ไม่ล้นจอ
 *   node scripts/browser-page-notices.js        (ภาพหน้าจอ: ดูบรรทัด artifacts)
 */
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { startSite } = require('./liveSite');
const { createKit } = require('./googleAuthTestKit');
const { chromium } = require('playwright');

const TIMEOUT = Number(process.env.SMOKE_TIMEOUT_MS || 15000);
const SHOTS = fs.mkdtempSync(path.join(os.tmpdir(), 'page-notices-'));
const PHONE = { width: 390, height: 844 }, SMALL = { width: 320, height: 568 }, DESK = { width: 1280, height: 800 };
const OFFLINE = 'กำลังเชื่อมต่อใหม่';
let checks = 0;
const ok = (value, label) => { assert.ok(value, label); checks++; };
const same = (actual, expected, label) => { assert.deepEqual(actual, expected, label); checks++; };

/** ปุ่ม Google ตัวแทน: กว้างเท่าที่หน้าเว็บสั่ง */
const GOOGLE = `window.google = { accounts: { id: { initialize() { window.googleReady = true; }, renderButton(slot, options) {
    const button = document.createElement('div'); button.className = 'google-stand-in';
    button.style.cssText = 'height:44px;background:#1f1f1f;color:#fff;width:' + options.width + 'px'; button.textContent = 'Google'; slot.replaceChildren(button); } } } };`;

(async () => {
    const site = await startSite(createKit().serverEnv());
    const browser = await chromium.launch(require('./browserOptions')());
    const errors = [];
    let people = 0;

    async function open(size, { name = 'คน' + ++people, setup } = {}) {
        const context = await browser.newContext({ viewport: size, locale: 'th-TH', isMobile: size.width < 700, hasTouch: size.width < 700 });
        context.setDefaultTimeout(TIMEOUT);
        await context.route(/cdnjs|bgm/, route => route.abort());
        await context.route('https://accounts.google.com/gsi/client', route => route.fulfill({ contentType: 'text/javascript', body: GOOGLE }));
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

    /** บนโต๊ะหรือห้องรอ: ข้อความบอกเหตุผลอยู่เหนือช่องพิมพ์พอดี ไม่ใช่ขอบจอ */
    async function saysAbove(page, input, reason, label) {
        await page.waitForFunction(reason => [...document.querySelectorAll('[role="alert"]')].some(item => item.getClientRects().length && item.textContent.includes(reason)), reason)
            .catch(() => { throw new Error(`${label}: ไม่เห็น "${reason}"`); });
        const note = await page.box('.chat-refusal'), field = await page.box(input), { width } = page.viewportSize();
        ok(note && note.bottom <= field.top && field.top - note.bottom < 30, `${label}: เหตุผลอยู่เหนือช่องพิมพ์ (${JSON.stringify([note?.top, note?.bottom, field.top])})`);
        ok(note.left >= 0 && note.right <= width, `${label}: ไม่ล้นจอ`);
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

    async function lobby(size) {
        const { host, guest } = await room(size, 'party'), at = `ห้องรอ ${size.width}`;
        const help = await host.evaluate(() => { const button = document.getElementById('btnPartyHowTo'), style = getComputedStyle(button), other = getComputedStyle(document.getElementById('btnUndercoverHowTo')); return [style.backgroundColor === other.backgroundColor, style.color === other.color, button.getBoundingClientRect().height >= 44]; });
        same(help, [true, true, true], `${at}: ปุ่มวิธีเล่นหน้าตาเหมือนเกมอื่น`);
        const lines = await host.evaluate(playerId => {
            const name = document.querySelector(`.kick-btn[data-player-id="${playerId}"]`).closest('.lobby-player-item').querySelector('.lobby-player-name');
            name.textContent = 'แขกหลุดบ่อย';
            return Math.round(name.getBoundingClientRect().height / parseFloat(getComputedStyle(name).fontSize));
        }, guest.playerId);
        ok(lines <= 2, `${at}: ชื่อ 11 ตัวอยู่ในบรรทัดเดียว (สูง ${lines} เท่าของตัวอักษร)`);
        for (const button of ['.kick-btn', '.crown-btn']) { const { width, height } = await host.box(button); ok(width >= 44 && height >= 44, `${at}: ${button} กดง่าย (${width}x${height})`); }

        // เน็ตของเครื่องหลุด: บอกทันที และข้อความที่พิมพ์ไว้ไม่หาย
        same(await host.box('#connectionStatus'), null, `${at}: ต่ออยู่ ไม่ต้องบอกอะไร`);
        await host.context().setOffline(true);
        await host.waitForFunction(text => [...document.querySelectorAll('#connectionStatus')].some(item => item.getClientRects().length && item.textContent.includes(text)), OFFLINE, { timeout: 3000 })
            .catch(() => { throw new Error(`${at}: เน็ตหลุดแล้วไม่บอกอะไร`); });
        await host.locator('#lobbyChatInput').scrollIntoViewIfNeeded();
        await host.fill('#lobbyChatInput', 'รอแป๊บนะ');
        await host.press('#lobbyChatInput', 'Enter');
        await saysAbove(host, '#lobbyChatInput', OFFLINE, at);
        same(await host.inputValue('#lobbyChatInput'), 'รอแป๊บนะ', `${at}: ข้อความยังอยู่ในช่อง`);
        await host.shot('lobby-offline');
        await host.context().setOffline(false);
        await host.waitForFunction(() => !document.querySelector('#connectionStatus').getClientRects().length);
        await host.press('#lobbyChatInput', 'Enter');
        await guest.waitForFunction(() => document.querySelector('#lobbyChatMessages').textContent.includes('รอแป๊บนะ'));
        same(await host.inputValue('#lobbyChatInput'), '', `${at}: กลับมาแล้วส่งได้`);

        // ส่งถี่ไป: เหตุผลอยู่ตรงที่กำลังพิมพ์
        for (let i = 0; i < 22; i++) { await host.fill('#lobbyChatInput', 'ข้อความ ' + i); await host.press('#lobbyChatInput', 'Enter'); }
        await saysAbove(host, '#lobbyChatInput', 'เร็ว', at + ' ส่งถี่');
        await host.shot('lobby-refused');

        // กล่องถาม และแถวของคนที่เตะไป
        await host.click(`.kick-btn[data-player-id="${guest.playerId}"]`);
        await host.waitForSelector('.swal2-confirm');
        await host.waitForTimeout(400);
        const confirm = await host.box('.swal2-confirm');
        ok(confirm.height >= 44, `${at}: ปุ่มในกล่องกดง่าย (${confirm.height})`);
        await host.click('.swal2-confirm');
        await host.waitForSelector('.allow-back-btn');
        ok((await host.box('.allow-back-btn')).height >= 44, `${at}: ให้กลับ กดง่าย`);
        await guest.waitForSelector('.swal2-popup');
        ok(await host.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), `${at}: ไม่ล้นจอ`);
        await Promise.all([host, guest].map(page => page.context().close()));
    }

    /** โต๊ะหมาป่าตอนแจกบท: การ์ดบทใหญ่เต็มจอ แต่กล่องข้อความต้องอยู่บนสุด */
    async function table(size) {
        const { host, guest, roomId } = await room(size, 'werewolf'), at = `โต๊ะ ${size.width}`;
        const send = (page, event, data) => page.evaluate(([event, data]) => new Promise(done => window.appSocket.emit(event, data, done)), [event, data]);
        ok((await send(host, 'werewolf_addBots', { roomId, count: 5 })).success, 'เติมบอท');
        ok((await send(host, 'startGameFromLobby', { roomId })).success, 'เริ่มเกม');
        await guest.waitForURL('**/game/**');
        await guest.waitForFunction(() => window.appSocket?.connected && window.Swal);
        await guest.evaluate(() => { window.Swal.fire({ title: 'ทดสอบ' }); });
        await guest.waitForTimeout(400);
        const covered = await guest.evaluate(() => { const popup = document.querySelector('.swal2-popup'), box = popup.getBoundingClientRect(); return !popup.contains(document.elementFromPoint(box.left + box.width / 2, box.top + 20)); });
        same(covered, false, `${at}: ไม่มีอะไรบังกล่องข้อความ`);
        await guest.shot('table-dialog');
        const strip = () => guest.box('#connectionStatus');
        same(await strip(), null, `${at}: ต่ออยู่ ไม่มีแถบเน็ตหลุด`);
        await guest.evaluate(() => window.appSocket.io.engine.close());
        await guest.evaluate(() => document.getElementById('connectionStatus').style.display = 'block');
        await guest.waitForFunction(() => window.appSocket.connected && !document.getElementById('connectionStatus').getClientRects().length, null, { timeout: 6000 })
            .catch(() => { throw new Error(`${at}: ต่อกลับมาแล้วแถบเน็ตหลุดยังค้าง`); });
        await Promise.all([host, guest].map(page => page.context().close()));
    }

    /** หน้าโปรไฟล์: ปุ่ม Google อยู่ในแท็บที่ยังปิดอยู่ตอนหน้าโหลด */
    async function profile(size) {
        const page = await open(size), at = `โปรไฟล์ ${size.width}`;
        await page.go('/profile');
        await page.waitForFunction(() => window.googleReady);
        await page.click('#tab-account');
        await page.waitForSelector('#panel-account .google-stand-in');
        const widths = await page.evaluate(() => {
            const button = document.querySelector('#panel-account .google-stand-in');
            return { button: button.offsetWidth, slot: button.parentElement.clientWidth, right: Math.max(...[...document.querySelectorAll('#panel-account *')].map(item => item.getBoundingClientRect().right)) };
        });
        ok(widths.button <= widths.slot && widths.right <= size.width, `${at}: ปุ่ม Google ไม่ดันการ์ดล้นจอ (${JSON.stringify(widths)})`);
        await page.shot('profile-account');
        // แถบบอกผลใช้ความกว้างจอได้เต็ม ไม่บีบเหลือครึ่งจอ
        await page.evaluate(() => { const toast = document.getElementById('pfToast'); toast.textContent = 'เปลี่ยนชื่อไม่ได้ ชื่อนี้มีคนใช้แล้ว ลองชื่ออื่น'; toast.classList.add('is-on', 'is-error'); });
        await page.waitForTimeout(350);
        const toast = await page.box('#pfToast');
        ok(toast.height < 80 && toast.left >= 0 && toast.right <= size.width, `${at}: แถบบอกผลไม่เป็นก้อนกลม (${Math.round(toast.width)}x${Math.round(toast.height)})`);
        await page.context().close();
    }

    /** แอปที่ปิดคุกกี้และไม่ให้คัดลอก: ยังบอกครบว่าต้องทำอะไร */
    async function noCookies(size) {
        const page = await open(size, { name: null, setup: () => {
            Object.defineProperty(document, 'cookie', { get: () => '', set: () => {} });
            Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText: () => Promise.reject(new Error('no')) } });
        } });
        await page.goto(site.base + '/rooms?mode=insider');
        await page.waitForSelector('#copyLink:not([hidden])');
        await page.click('#copyLink');
        await page.waitForFunction(() => /rooms\?mode=insider/.test(document.getElementById('problem').innerText));
        const text = await page.innerText('#problem');
        ok(/Chrome หรือ Safari/.test(text) && /คัดลอกเองจากตรงนี้/.test(text), `ปิดคุกกี้ ${size.width}: ${text.replace(/\s+/g, ' ')}`);
        await page.shot('no-cookies');
        await page.context().close();
    }

    try {
        const parts = { lobby: [PHONE, DESK, SMALL], table: [PHONE, DESK], profile: [PHONE, SMALL], noCookies: [SMALL] }, run = { lobby, table, profile, noCookies };
        const jobs = Object.entries(parts).filter(([name]) => !process.argv[2] || process.argv[2] === name).flatMap(([name, sizes]) => sizes.map(size => () => run[name](size)));
        await Promise.all([0, 1, 2].map(async () => { while (jobs.length) await jobs.shift()(); }));
        same(errors, [], 'หน้าเว็บไม่พัง');
        console.log(`Page notices: ${checks} checks passed`);
        console.log('artifacts: ' + SHOTS);
    } finally {
        await browser.close();
        await site.stop();
    }
})().catch(error => { console.error(error); process.exit(1); });

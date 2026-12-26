#!/usr/bin/env node
/**
 * ห้องรอบนมือถือกับคอม: หัวห้องคนใหม่ / เตะ / ให้กลับ / แบน / ออกจากอีกแท็บ / รหัสห้อง / แชท ด้วยเบราว์เซอร์จริง
 *   node scripts/browser-room-doors.js        (ภาพหน้าจอ: ดูบรรทัด artifacts)
 */
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { startSite } = require('./liveSite');
const { chromium } = require('playwright');

const TIMEOUT = Number(process.env.SMOKE_TIMEOUT_MS || 15000);
const SHOTS = fs.mkdtempSync(path.join(os.tmpdir(), 'room-doors-'));
let checks = 0;
const ok = (value, label) => { assert.ok(value, label); checks++; };
const same = (actual, expected, label) => { assert.deepEqual(actual, expected, label); checks++; };

(async () => {
    const site = await startSite();
    const browser = await chromium.launch(require('./browserOptions')());
    const errors = [], prompts = [];

    /** เบราว์เซอร์ของคนหนึ่ง (หลายแท็บได้) */
    async function person(size, name) {
        const context = await browser.newContext({ viewport: size, locale: 'th-TH', isMobile: size.width < 700, hasTouch: size.width < 700 });
        context.setDefaultTimeout(TIMEOUT);
        await context.route(/fonts\.g|cdnjs|bgm/, route => route.abort());
        await context.addInitScript(() => { try { sessionStorage.setItem('insiderPromoSeen', '1'); } catch (error) { /* หน้าว่าง */ } });
        const { playerId } = await (await context.request.post(site.base + '/api/identity/start', { data: {} })).json();
        ok((await (await context.request.post(site.base + '/profile/updateName', { data: { name } })).json()).success, 'ตั้งชื่อ ' + name);
        const tab = async route => {
            const page = await context.newPage();
            page.on('pageerror', error => errors.push(error.message));
            page.on('dialog', dialog => { prompts.push(dialog.type()); dialog.accept(); });
            page.shot = async label => {
                await page.waitForTimeout(400); // กล่องข้อความค่อยๆ ขึ้น
                ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), `${label} ไม่ล้นจอ ${size.width}`);
                await page.screenshot({ path: path.join(SHOTS, `${label}-${size.width}.png`) });
            };
            page.popup = async text => {
                const shown = () => page.evaluate(() => document.querySelector('.swal2-popup')?.textContent.replace(/\s+/g, ' ') || '');
                await page.waitForFunction(text => document.querySelector('.swal2-popup')?.textContent.includes(text), text)
                    .catch(async () => { throw new Error(`${name} ${size.width}: รอ "${text}" ที่ ${page.url()} แต่เห็น "${await shown()}"`); });
                return shown();
            };
            await page.goto(site.base + route);
            await page.waitForFunction(() => window.appSocket?.connected);
            return page;
        };
        return { context, playerId, name, tab };
    }

    try {
        const admin = await site.admin();
        await admin.ask('admin_authenticate', { token: /const adminToken = "([^"]+)"/.exec((await admin.request('/admin')).text)[1] });

        await Promise.all([{ width: 390, height: 844 }, { width: 1280, height: 860 }].map(async size => {
            const host = await person(size, 'หัวห้อง' + size.width), guest = await person(size, 'แขกประจำ' + size.width);
            const { roomId } = await (await host.context.request.post(site.base + '/api/rooms', { data: { gameMode: 'drawguess', name: 'บ้านเรา', locked: true, password: '7391', drawguessCustomWords: 'หมาบ้านเรา,ครูสมศรี' } })).json();
            const room = '/room/' + roomId;
            const lobby = await host.tab(room);
            await lobby.waitForSelector('.lobby-player-item');

            // ---------- รหัสห้องและคำของห้อง ----------
            same(/\b7391\b/.test(await lobby.content()), false, 'หน้าห้องไม่มีรหัสพิมพ์ติดมา');
            await lobby.click('#btnEditRoom');
            await lobby.waitForSelector('#editPassword');
            same(await lobby.inputValue('#editPassword'), '7391', 'แก้ห้องแล้วเห็นรหัสเดิม');
            await lobby.click('.swal2-cancel');
            const words = lobby.locator('#dgLobbyCustom');
            await words.evaluate(button => { for (let box = button.parentElement; box; box = box.parentElement) if (box.tagName === 'DETAILS') box.open = true; });
            ok((await words.textContent()).includes('2 คำ'), 'เห็นจำนวนคำของห้อง');
            await words.click();
            await lobby.waitForSelector('.swal2-textarea', { state: 'visible' });
            same(await lobby.inputValue('.swal2-textarea'), 'หมาบ้านเรา, ครูสมศรี', 'หัวห้องแก้คำเดิมต่อได้');
            await lobby.click('.swal2-cancel');
            await lobby.click('#lobbySettings > summary'); // จอเล็ก: ตั้งค่าใช้ที่เดียวกับรายชื่อ ปิดแล้วเห็นคนในห้อง

            // ---------- เข้าห้องล็อค ----------
            const list = await guest.tab('/rooms');
            const enter = async code => {
                await list.click(`[data-room-id="${roomId}"]`);
                if (code) { await list.fill('.swal2-input', code); await list.click('.swal2-confirm'); }
            };
            await enter('1111');
            ok((await list.popup('รหัสห้องไม่ถูก')).includes('เข้าห้องไม่สำเร็จ'), 'รหัสผิดบอกเป็นภาษาไทย');
            await list.click('.swal2-confirm');
            await enter('7391');
            await list.waitForURL(url => url.pathname === room);
            const second = await guest.tab(room);
            await lobby.waitForSelector(`.kick-btn[data-player-id="${guest.playerId}"]`);

            // ---------- เตะ แล้วให้กลับ ----------
            await lobby.click(`.kick-btn[data-player-id="${guest.playerId}"]`);
            ok((await lobby.popup(guest.name)).includes('ให้กลับ'), 'ก่อนเตะบอกว่ากลับเข้าเองไม่ได้');
            await lobby.shot('kick');
            await lobby.click('.swal2-confirm');
            for (const page of [list, second]) ok((await page.popup('หัวห้องเตะคุณ')).includes('กด "ให้กลับ"'), 'ทุกแท็บบอกเหตุผล');
            await list.shot('kicked');
            await list.click('.swal2-confirm');
            await list.waitForURL(url => url.pathname === '/rooms');
            const row = lobby.locator('.lobby-player-item.is-kicked');
            await row.waitFor();
            ok((await row.textContent()).includes(guest.name), 'หัวห้องเห็นชื่อคนที่เตะไว้');
            await lobby.waitForSelector('.swal2-container', { state: 'detached' });
            await row.scrollIntoViewIfNeeded();
            await lobby.shot('kicked-row');
            await second.goto(site.base + room);
            ok((await second.popup('กลับเข้าห้องนี้ไม่ได้')).includes('หัวห้อง'), 'เปิดลิงก์ห้องก็บอกว่าต้องให้หัวห้องกดให้กลับ');
            same(await second.textContent('.swal2-confirm'), 'ตกลง', 'ปุ่มเป็นภาษาไทย');
            await second.shot('refused');
            await second.waitForTimeout(4500);
            ok(await second.isVisible('.swal2-popup'), 'เหตุผลที่เข้าไม่ได้ไม่หายไปเองก่อนอ่านจบ');
            const box = await row.locator('button').boundingBox();
            ok(box.height >= 32 && box.width >= 44, 'ปุ่มให้กลับกดง่าย');
            await row.locator('button').click();
            await row.waitFor({ state: 'detached' });
            await list.reload();
            await list.waitForFunction(() => window.appSocket?.connected);
            await enter('7391');
            await list.waitForURL(url => url.pathname === room);
            checks++;

            // ---------- ออกจากอีกแท็บ ----------
            await second.goto(site.base + room);
            await second.waitForSelector('.lobby-player-item');
            await second.mouse.click(5, 5);
            await list.evaluate(() => new Promise(done => window.appSocket.emit('leaveRoom', {}, done)));
            await second.waitForURL(url => url.pathname === '/rooms');
            ok((await second.popup('ออกจากห้องแล้ว')).length, 'อีกแท็บกลับหน้ารวมห้องเอง');

            // ---------- รับคำชวนไปห้องใหม่ ทั้งที่หน้าห้องเก่ายังเปิดค้างอีกแท็บ ----------
            const inviter = await site.person('คนชวน' + size.width), invited = '/room/' + (await inviter.createRoom({ name: 'ห้องที่ชวนไป' })).roomId;
            const sit = page => page.evaluate(([roomId, password]) => new Promise(done => window.appSocket.emit('joinRoom', { roomId, password }, done)), [roomId, '7391']);
            await sit(second);
            await second.goto(site.base + room);
            await second.waitForSelector('.lobby-player-item');
            await second.mouse.click(5, 5);
            const card = await guest.tab(`/rooms?join=${invited.split('/').pop()}`);
            await card.waitForURL(url => url.pathname === invited);
            await second.waitForURL(url => url.pathname === '/rooms');
            await second.popup('ออกจากห้องแล้ว');
            await card.waitForTimeout(1200);
            same(new URL(card.url()).pathname, invited, 'แท็บเก่าพากันหลุดจากห้องใหม่ไม่ได้');
            ok(inviter.got('roomUpdate').at(-1).players.some(player => player.playerId === guest.playerId), 'ยังนั่งอยู่ในห้องที่ชวนไป');
            await card.close();

            // ---------- แบน: ทุกหน้าไปหน้าแจ้งการแบน ไม่ถามซ้ำ ----------
            await second.goto(site.base + '/rooms');
            await second.waitForFunction(() => window.appSocket?.connected);
            await sit(second);
            await second.goto(site.base + room);
            await second.waitForSelector('.lobby-player-item');
            await second.mouse.click(5, 5);
            const home = await guest.tab('/');
            await admin.ask('admin_banPlayer', { playerId: guest.playerId, reason: 'ก่อกวน', durationHours: 1 });
            for (const page of [second, home]) await page.waitForURL(url => url.pathname === '/banned');
            ok((await home.textContent('body')).includes('ก่อกวน'), 'หน้าแจ้งการแบนบอกเหตุผล');
            await home.evaluate(() => { window.sameLoad = true; });
            await home.waitForTimeout(900);
            ok(await home.evaluate(() => window.sameLoad && location.pathname === '/banned'), 'หน้าแจ้งการแบนไม่โหลดวน');
            await lobby.waitForFunction(id => !document.querySelector(`[data-player-id="${id}"]`), guest.playerId);
            checks++;

            // ---------- หัวห้องคนใหม่: ปุ่มของหัวห้องกดได้ทันที ไม่ต้องโหลดหน้าใหม่ ----------
            const wide = await person(size, 'W'.repeat(18) + String(size.width).slice(0, 2)), friend = await person(size, 'เพื่อนใหม่' + size.width);
            const party = (await (await wide.context.request.post(site.base + '/api/rooms', { data: { gameMode: 'undercover', name: 'ห้องสอง' } })).json()).roomId;
            const first = await wide.tab('/room/' + party), next = await friend.tab('/room/' + party);
            const button = (page, kind, id) => page.locator(`.${kind}-btn[data-player-id${id === 'bot_' ? '^' : ''}="${id}"]`).first();
            const closed = page => page.waitForSelector('.swal2-container', { state: 'detached' });
            await button(first, 'crown', friend.playerId).click();
            await first.popup(friend.name);
            await first.click('.swal2-confirm');
            await next.popup('ได้รับสิทธิ์');
            await closed(next);
            for (const kind of ['crown', 'kick']) {
                const place = await button(next, kind, wide.playerId).boundingBox();
                ok(place.x >= 0 && place.x + place.width <= size.width, `ชื่อกว้างแค่ไหนก็ยังเห็นปุ่ม ${kind}: ${JSON.stringify(place)}`);
            }
            await next.evaluate(() => {
                const { emit } = window.appSocket;
                window.appSocket.emit = function(event, data, answer) {
                    if (event !== 'getRoomSecrets') return emit.apply(this, arguments);
                    delete window.appSocket.emit; // ไม่ได้คำตอบครั้งเดียว ครั้งต่อไปใช้ได้
                    this.flags = {};
                    answer(null, { success: false, error: 'เร็วเกินไป รอสักครู่แล้วลองใหม่' });
                };
            });
            await next.click('#btnEditRoom');
            await next.popup('เร็วเกินไป');
            await closed(next);
            await next.click('#btnEditRoom');
            await next.waitForSelector('#editPassword', { state: 'attached' });
            await next.click('.swal2-cancel');
            await closed(next);
            for (let bots = 1; bots <= 3; bots++) {
                await next.click('#btnGroupAddBots');
                await next.waitForFunction(count => document.querySelectorAll('.kick-btn[data-player-id^="bot_"]').length === count, bots);
            }
            same(await next.locator('.crown-btn[data-player-id^="bot_"]').count(), 0, 'ไม่มีปุ่มให้บอทเป็นหัวห้อง');
            await button(next, 'kick', 'bot_').click();
            const aboutBot = await next.popup('ออกจากห้องไหม');
            ok(!aboutBot.includes('ให้กลับ') && !aboutBot.includes('เข้ามาใหม่'), 'เอาบอทออก ไม่พูดเรื่องกลับเข้าห้อง: ' + aboutBot);
            await next.shot('kick-bot');
            await next.click('.swal2-confirm');
            await next.waitForFunction(() => document.querySelectorAll('.kick-btn[data-player-id^="bot_"]').length === 2);
            same(await next.locator('.lobby-player-item.is-kicked').count(), 0, 'บอทไม่ไปอยู่ในรายชื่อคนที่เตะไว้');

            // ---------- แชทถี่ไป: บอกเหตุผล และข้อความไม่หาย ----------
            await next.click('#toggleChat');
            const lines = await next.evaluate(() => {
                const input = document.getElementById('chatInput'), send = document.getElementById('sendChat');
                for (let line = 1; line <= 21; line++) { input.value = 'ประโยคที่ ' + line; send.click(); }
                return input.value;
            });
            same(lines, '', 'ส่งแล้วช่องว่าง');
            await next.locator('.chat-refusal', { hasText: 'เร็วเกินไป' }).waitFor();
            same(await next.inputValue('#chatInput'), 'ประโยคที่ 21', 'ข้อความที่ไม่ผ่านกลับมาอยู่ในช่อง');
            await next.shot('chat-too-fast');
            await next.click('#closeChat');

            // ---------- คนที่หลุดอยู่: เอาออกแล้วยังกลับเข้ามาเองได้ ----------
            await first.close();
            await next.waitForFunction(id => [...document.querySelectorAll('.lobby-player-item')].some(row => row.querySelector(`.kick-btn[data-player-id="${id}"]`) && row.textContent.includes('offline')), wide.playerId);
            await button(next, 'kick', wide.playerId).click();
            const aboutAway = await next.popup('ออกจากห้องไหม');
            ok(aboutAway.includes(wide.name) && aboutAway.includes('กลับเข้ามาใหม่ได้'), 'คนที่หลุดอยู่กลับเข้ามาเองได้: ' + aboutAway);
            same(await next.textContent('.swal2-confirm'), 'เอาออก', 'ปุ่มพูดตรงกับคำถาม');
            await next.shot('kick-away');
            await next.click('.swal2-cancel');
            await closed(next);

            await next.click('#btnStartGameLobby');
            await next.waitForFunction(() => !document.getElementById('btnStartGameLobby') && document.getElementById('toggleChat'));
            ok(true, 'หัวห้องคนใหม่เริ่มเกมได้');
            await Promise.all([wide, friend].map(someone => someone.context.close()));
            await Promise.all([host, guest].map(someone => someone.context.close()));
        }));
    } finally {
        await browser.close();
        await site.stop();
    }
    same(prompts, [], 'ไม่มีกล่องถามซ้อนตอนถูกพาออก');
    same(errors, [], 'ไม่มี error ในหน้าเว็บ');
    console.log('artifacts:', SHOTS);
    console.log(`Room doors in the browser: OK (${checks} checks)`);
})().catch(error => { console.error(error); console.log('artifacts:', SHOTS); process.exitCode = 1; });

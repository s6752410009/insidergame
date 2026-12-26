#!/usr/bin/env node
/**
 * หน้าคั่นตัวตน (views/identity.ejs) และปุ่มบัญชี บนมือถือกับคอม ด้วยเบราว์เซอร์จริง
 *   node scripts/browser-accounts.js        (ภาพหน้าจอ: ดูบรรทัด artifacts)
 */
const { DATA_DIR } = require('./isolateTestData');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { randomUUID } = require('node:crypto');
const { chromium } = require('playwright');
const { startSite } = require('./liveSite');
const { createKit } = require('./googleAuthTestKit');

const TIMEOUT = Number(process.env.SMOKE_TIMEOUT_MS || 15000);
const SHOTS = fs.mkdtempSync(path.join(os.tmpdir(), 'accounts-'));
let checks = 0;
const ok = (value, label) => { assert.ok(value, label); checks++; };
const same = (actual, expected, label) => { assert.deepEqual(actual, expected, label); checks++; };

// บัญชีเก่าที่เคยเล่น แต่เครื่องไม่มีคุกกี้และไม่มีรหัส (จอละบัญชี จะได้ทดสอบพร้อมกันได้)
const SIZES = [{ width: 390, height: 844 }, { width: 1280, height: 860 }];
const oldIds = SIZES.map(() => randomUUID()), seen = '2026-08-01T00:00:00.000Z';
const perAccount = make => Object.fromEntries(oldIds.map(id => [id, make(id)]));
const save = (name, data) => fs.writeFileSync(path.join(DATA_DIR, name), JSON.stringify(data));
save('players.json', perAccount(playerId => ({ playerId, playerName: 'พี่<b>เก่า</b>', color: '#3498db', avatar: '🐼', avatarFrame: 'none', createdAt: seen, lastSeen: seen })));
save('playerStats.json', perAccount(playerId => ({ playerId, playerName: 'พี่เก่า', totalGames: 12, wins: 5, losses: 7 })));

(async () => {
    const google = createKit();
    const site = await startSite(google.serverEnv());
    const browser = await chromium.launch(require('./browserOptions')());
    const errors = [];
    /** เบราว์เซอร์หนึ่งเครื่อง · remembered = สิ่งที่เหลืออยู่ในเครื่องจากคราวก่อน */
    async function phone(size, { remembered = {}, noCookies = false } = {}) {
        const context = await browser.newContext({ viewport: size, locale: 'th-TH', isMobile: size.width < 700, hasTouch: size.width < 700 });
        context.setDefaultTimeout(TIMEOUT);
        await context.route(/fonts\.g|cdnjs|bgm/, route => route.abort());
        // ปุ่มของ Google ตัวจำลอง: หน้าเว็บวาดปุ่มเองไม่ได้ แค่จำว่าต้องเรียกใครตอนล็อกอินสำเร็จ
        await context.route('https://accounts.google.com/gsi/client', route => route.fulfill({ contentType: 'text/javascript', body:
            'window.google={accounts:{id:{initialize:function(o){window.googleSignedIn=o.callback},renderButton:function(slot){slot.textContent="Google"},disableAutoSelect:function(){}}}}' }));
        await context.addInitScript(({ remembered, noCookies }) => {
            try {
                sessionStorage.setItem('insiderPromoSeen', '1');
                if (!localStorage.getItem('testSeeded')) {
                    localStorage.setItem('testSeeded', '1');
                    Object.entries(remembered).forEach(([key, value]) => localStorage.setItem(key, value));
                }
            } catch (error) { /* หน้าว่าง */ }
            if (noCookies) Object.defineProperty(document, 'cookie', { get: () => '', set: () => {} });
        }, { remembered, noCookies });
        const page = await context.newPage();
        page.on('pageerror', error => errors.push(error.message));
        page.memory = () => page.evaluate(() => [localStorage.getItem('insiderGamePlayerId'), localStorage.getItem('insiderGameRecoveryCode')]);
        page.me = async () => (await page.request.get(site.base + '/api/identity/me')).json();
        page.shot = async name => {
            const fit = await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1);
            ok(fit, `${name} ไม่ล้นจอ ${size.width}`);
            await page.screenshot({ path: path.join(SHOTS, `${name}-${size.width}.png`) });
        };
        return page;
    }
    const openedAs = async page => { await page.waitForSelector('meta[name="insider-player-id"]', { state: 'attached' }); return page.getAttribute('meta[name="insider-player-id"]', 'content'); };

    try {
        const admin = await site.admin();
        await admin.ask('admin_authenticate', { token: /const adminToken = "([^"]+)"/.exec((await admin.request('/admin')).text)[1] });

        await Promise.all(SIZES.map(async (size, index) => {
            const oldId = oldIds[index];
            // ---------- คนมาใหม่ ----------
            const newcomer = await phone(size);
            let loads = 0;
            newcomer.on('request', request => { if (request.isNavigationRequest() && request.frame() === newcomer.mainFrame()) loads++; });
            await newcomer.goto(site.base + '/?from=friend');
            const newId = await openedAs(newcomer);
            same([loads, new URL(newcomer.url()).search], [2, '?from=friend'], 'คนใหม่เข้าเว็บได้ในการโหลดสองครั้ง และลิงก์ที่เปิดไม่เปลี่ยน');
            same((await newcomer.memory())[0], newId, 'เครื่องจำบัญชีที่เซิร์ฟเวอร์ออกให้');

            // ---------- ปิดคุกกี้ ----------
            const closed = await phone(size, { noCookies: true });
            await closed.goto(site.base + '/rooms');
            await closed.waitForSelector('#problem:not([hidden])');
            ok((await closed.textContent('#problemTitle')).includes('คุกกี้'), 'ปิดคุกกี้ไว้ ก็บอกตรงๆ ไม่วนโหลด');
            await closed.shot('no-cookies');

            // ---------- บัญชีเก่าที่ยังไม่มีรหัส ----------
            const veteran = await phone(size, { remembered: { insiderGamePlayerId: oldId } });
            await veteran.goto(site.base + '/leaderboard');
            await veteran.waitForSelector('#check:not([hidden])');
            same(await veteran.textContent('#checkName'), 'พี่‹b›เก่า‹/b›', 'บอกชื่อบัญชีเดิมเป็นข้อความ');
            await veteran.shot('check');
            await veteran.fill('#code', 'aaaa-bbbb-cccc');
            await veteran.click('#restore');
            await veteran.waitForFunction(() => document.getElementById('err').textContent.includes('ไม่ถูกต้อง'));
            await veteran.click('#help');
            await veteran.waitForFunction(() => document.getElementById('support-message-input')?.value);
            const draft = await veteran.inputValue('#support-message-input');
            ok(draft.includes('พี่‹b›เก่า‹/b›') && draft.includes(oldId), 'ข้อความถึงแอดมินกรอกไว้ให้แล้ว');
            await veteran.shot('support-draft');
            const tempId = (await veteran.memory())[0];
            ok(tempId && tempId !== oldId, 'ระหว่างรอ เล่นด้วยบัญชีใหม่ได้');
            await veteran.click('#support-send');
            await veteran.waitForSelector('.support-message.is-user');
            // แอดมินตอบด้วยลิงก์ — บัญชีชั่วคราวไม่มีอะไรจะเสีย จึงไม่ต้องถาม
            const { recoveryCode } = await admin.ask('admin_getRecoveryCode', { playerId: oldId });
            await veteran.goto(site.base + '/restore?code=' + recoveryCode);
            await veteran.waitForURL('**/rooms*');
            same([await openedAs(veteran), ...(await veteran.memory())], [oldId, oldId, recoveryCode], 'กลับบัญชีเดิม และเครื่องจำรหัสไว้แล้ว');

            // ---------- คุกกี้หายแต่เครื่องจำรหัสไว้ ----------
            await veteran.context().clearCookies();
            await veteran.goto(site.base + '/leaderboard#top');
            same(await openedAs(veteran), oldId, 'คุกกี้หาย ก็กลับบัญชีเดิมเองด้วยรหัสในเครื่อง');
            same([new URL(veteran.url()).pathname, new URL(veteran.url()).hash], ['/leaderboard', '#top'], 'และอยู่หน้าเดิมที่เปิด');

            // ---------- ลิงก์กู้บัญชีของคนอื่น ----------
            const friend = await site.person('เพื่อน' + size.width);
            await veteran.goto(site.base + '/restore?code=' + friend.code);
            await veteran.waitForSelector('#switch:not([hidden])');
            await veteran.shot('switch');
            ok((await veteran.textContent('#switch')).includes(recoveryCode), 'ให้จดรหัสของบัญชีที่กำลังจะออก');
            await veteran.click('#stay');
            await veteran.waitForSelector('meta[name="insider-player-id"]', { state: 'attached' });
            same(await openedAs(veteran), oldId, 'เลือกอยู่บัญชีเดิม ก็ยังเป็นบัญชีเดิม');
            await veteran.goto(site.base + '/restore?code=' + friend.code);
            await veteran.click('#go');
            await veteran.waitForURL('**/rooms*');
            same([await openedAs(veteran), (await veteran.memory())[1]], [friend.id, friend.code], 'กดเปลี่ยนแล้วเป็นบัญชีจากลิงก์');
            await veteran.goto(site.base + '/restore?code=NOPE-NOPE-NOPE');
            await veteran.waitForSelector('#problem:not([hidden])');
            await veteran.shot('bad-link');
            await veteran.click('#retry');
            await veteran.waitForSelector('meta[name="insider-player-id"]', { state: 'attached' });
            same(await openedAs(veteran), friend.id, 'ลิงก์เสียไม่แตะบัญชีบนเครื่อง');

            // ---------- Google ของอีกบัญชี ----------
            await veteran.goto(site.base + '/restore?code=' + recoveryCode);
            await veteran.waitForURL('**/rooms*');
            const linked = await site.person('กูเกิล' + size.width);
            const credential = google.signIdToken({ sub: 'g-' + size.width, email: 'g@example.com' });
            await linked.request('/api/auth/google', { method: 'POST', body: { credential } });
            await veteran.goto(site.base + '/profile');
            await veteran.waitForFunction(() => window.googleSignedIn && window.Swal);
            await veteran.evaluate(credential => window.googleSignedIn({ credential }), credential);
            await veteran.waitForSelector('.js-switch-account');
            const asked = await veteran.textContent('.js-switch-account');
            ok(asked.includes(recoveryCode) && asked.includes('กูเกิล' + size.width) && asked.includes('พี่‹b›เก่า‹/b›'), 'ถามก่อนเปลี่ยนบัญชี พร้อมรหัสของบัญชีเดิม');
            await veteran.waitForTimeout(400);
            await veteran.shot('google-switch');
            await veteran.click('.swal2-cancel');
            await veteran.waitForSelector('.js-switch-account', { state: 'detached' });
            same((await veteran.me()).playerId, oldId, 'เลือกอยู่บัญชีเดิม');
            await veteran.evaluate(credential => window.googleSignedIn({ credential }), credential);
            await veteran.click('.js-switch-account .swal2-confirm');
            await veteran.waitForFunction(id => localStorage.getItem('insiderGamePlayerId') === id, linked.id);
            same((await veteran.me()).playerId, linked.id, 'ยืนยันแล้วจึงเปลี่ยน');

            // ---------- รหัสใหม่ + เครื่องอื่นออก ----------
            const owner = await phone(size), other = await phone(size);
            for (const page of [owner, other]) {
                await page.goto(site.base + '/restore?code=' + recoveryCode);
                await page.waitForURL('**/rooms*');
            }
            await openedAs(other);
            await other.waitForFunction(() => window.appSocket && window.appSocket.connected);
            await owner.goto(site.base + '/profile#account');
            await owner.click('#tab-account');
            await owner.click('summary:has-text("รหัสหลุด")');
            await owner.locator('#recoveryRenew').scrollIntoViewIfNeeded();
            await owner.shot('profile-new-code');
            await owner.click('#recoveryRenew');
            await owner.click('.swal2-confirm');
            await owner.waitForFunction(() => /^[A-Z0-9]{4}-[A-Z0-9]{4}-[A-Z0-9]{4}$/.test(document.querySelector('.swal2-html-container')?.textContent || ''));
            const newCode = await owner.textContent('.swal2-html-container');
            ok(newCode !== recoveryCode, 'ได้รหัสใหม่');
            await owner.waitForTimeout(400);
            await owner.shot('profile-code-ready');
            await owner.click('.swal2-confirm');
            await owner.waitForLoadState('load');
            same([(await owner.me()).recoveryCode, (await owner.memory())[1]], [newCode, newCode], 'เครื่องที่กดยังอยู่ และจำรหัสใหม่');
            await other.waitForSelector('#check:not([hidden])');
            ok(true, 'เครื่องอื่นที่เปิดหน้าเว็บค้างไว้ไปหน้ายืนยันตัวเอง');
            await other.fill('#code', newCode.toLowerCase());
            await other.press('#code', 'Enter');
            same(await openedAs(other), oldId, 'ใส่รหัสใหม่แล้วกลับเข้าได้');
            for (const page of [newcomer, closed, veteran, owner, other]) await page.context().close();
        }));

        // ---------- หลังบ้าน: ออกรหัสใหม่จากปุ่มกู้บัญชี ----------
        const desk = await phone({ width: 1280, height: 860 });
        await desk.goto(site.base + '/admin/login');
        await desk.fill('input[name="password"]', site.adminPassword);
        await desk.press('input[name="password"]', 'Enter');
        await desk.waitForFunction(() => window.copySiteAdminLink && window.appSocket?.connected);
        const [oldId] = oldIds;
        const { recoveryCode: before } = await admin.ask('admin_getRecoveryCode', { playerId: oldId });
        await desk.waitForTimeout(800); // ยืนยันสิทธิ์แอดมินผ่าน socket
        await desk.evaluate(id => { window.copySiteAdminLink(id); }, oldId);
        await desk.click('.swal2-deny');
        await desk.waitForFunction(() => document.querySelector('.swal2-title')?.textContent.includes('ออกรหัสกู้บัญชีใหม่'));
        await desk.click('.swal2-confirm');
        await desk.waitForFunction(old => /code=/.test(document.querySelector('.swal2-html-container')?.textContent || '') && !document.querySelector('.swal2-html-container').textContent.includes(old), before);
        const { recoveryCode: after } = await admin.ask('admin_getRecoveryCode', { playerId: oldId });
        ok(after !== before && (await desk.textContent('.swal2-html-container')).includes(after), 'หลังบ้าน: ออกรหัสใหม่แล้วได้ลิงก์ใหม่ทันที');
        await desk.context().close();
    } finally {
        await browser.close();
        await site.stop();
    }
    same(errors, [], 'ไม่มี error ในหน้าเว็บ');
    console.log('artifacts:', SHOTS);
    console.log(`Accounts in the browser: OK (${checks} checks)`);
})().catch(error => { console.error(error); console.log('artifacts:', SHOTS); process.exitCode = 1; });

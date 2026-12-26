#!/usr/bin/env node
/**
 * หน้าเว็บโหลดของจากที่อื่นได้เฉพาะเจ้าที่ใช้จริง เว็บอื่นเอาหน้าเราไปซ้อนในกรอบไม่ได้
 * และเปิดทุกหน้า ทุกเกมแล้วไม่มีอะไรของเราถูกกั้นไปด้วย
 *   node scripts/browser-headers.js
 */
const assert = require('node:assert/strict');
const { startSite } = require('./liveSite');
const { getAvailableGameModes } = require('../games/engineRegistry');
const { listSoloGames } = require('../games/solo');
const { chromium } = require('playwright');

let checks = 0;
const ok = (value, label) => { assert.ok(value, label); checks++; };
const same = (actual, expected, label) => { assert.deepEqual(actual, expected, label); checks++; };

(async () => {
    const site = await startSite();
    const browser = await chromium.launch(require('./browserOptions')());
    try {
        // ---------- หัวของคำตอบ ----------
        const visitor = await site.person('คนเปิดเว็บ');
        for (const route of ['/', '/rooms', '/games/insider', '/privacy', '/admin/login', '/ไม่มีหน้านี้']) {
            const { headers } = await visitor.request(encodeURI(route));
            same(['x-content-type-options', 'x-frame-options', 'referrer-policy'].map(name => headers.get(name)), ['nosniff', 'SAMEORIGIN', 'strict-origin-when-cross-origin'], route);
            for (const rule of ["default-src 'self'", "frame-ancestors 'self'", "object-src 'none'", "base-uri 'self'", "form-action 'self'"]) ok(headers.get('content-security-policy')?.split('; ').includes(rule), route + ': ' + rule);
            ok(!/fonts\.(googleapis|gstatic)/.test(headers.get('content-security-policy')), route + ': ฟอนต์เป็นไฟล์ของเราเอง ไม่ต้องอนุญาตที่อื่น');
            same(headers.get('strict-transport-security'), null, route + ': เปิดแบบ http (เครื่องตัวเอง) ไม่บังคับ https');
        }
        const secure = await visitor.request('/', { headers: { 'x-forwarded-proto': 'https' } });
        same(secure.headers.get('strict-transport-security'), 'max-age=15552000', 'เปิดแบบ https แล้วครั้งต่อไปใช้ https เลย');
        same((await visitor.request('/static/css/style.css')).headers.get('x-content-type-options'), 'nosniff', 'ไฟล์ของเว็บ');
        const popupScript = /<script[^>]*sweetalert2[^>]*>/.exec(secure.text)[0];
        ok(/sweetalert2@\d+\.\d+\.\d+\//.test(popupScript) && /integrity="sha256-[^"]+" crossorigin="anonymous"/.test(popupScript), 'ตัวกล่องข้อความล็อกเวอร์ชันและตรวจไฟล์ก่อนใช้');

        // ---------- เปิดทุกหน้าจริง ----------
        const context = await browser.newContext({ viewport: { width: 390, height: 844 }, locale: 'th-TH' });
        await context.route(/bgm/, route => route.abort());
        await context.addInitScript(() => document.addEventListener('securitypolicyviolation', event => console.warn('[ถูกกั้น]', event.violatedDirective, event.blockedURI)));
        await context.addCookies([...visitor.cookies].map(([name, value]) => ({ name, value, url: site.base })));
        const login = await context.request.post(site.base + '/admin/login', { form: { password: site.adminPassword } });
        ok(login.ok(), 'ล็อกอินหน้าแอดมิน');

        const routes = ['/', '/rooms', '/solo', '/profile', '/settings', '/support', '/how-to-play', '/setthi/shop', '/privacy', '/terms', '/banned', '/games/insider', '/admin', '/admin/insights']
            .concat(listSoloGames().map(game => '/solo/' + game.id));
        const blocked = [];
        let opened = 0;
        const visit = async route => {
            const page = await context.newPage();
            page.on('console', message => { if (message.text().startsWith('[ถูกกั้น]')) blocked.push(route + ' ' + message.text()); });
            page.on('dialog', dialog => dialog.accept());
            const response = await page.goto(site.base + route, { waitUntil: 'load' });
            same(response.status(), 200, route);
            await page.waitForTimeout(500);
            opened++;
            return page;
        };
        const queue = routes.slice();
        await Promise.all(Array.from({ length: 4 }, async () => { for (let route; (route = queue.shift());) await (await visit(route)).close(); }));

        // หน้าห้องและหน้าเกม (อยู่ได้ทีละห้อง จึงเปิดทีละเกม)
        for (const { id: gameMode } of getAvailableGameModes()) {
            const { roomId } = await (await context.request.post(site.base + '/api/rooms', { data: { gameMode, maxPlayers: 8 } })).json();
            const pages = await Promise.all(['/room/' + roomId, '/game/' + roomId].map(visit));
            same(await pages[0].evaluate(() => typeof window.Swal), 'function', gameMode + ': กล่องข้อความใช้ได้');
            await Promise.all(pages.map(page => page.close()));
        }
        same([...new Set(blocked)], [], `เปิด ${opened} หน้าแล้วไม่มีของเราถูกกั้น`);
    } finally {
        await browser.close();
        await site.stop();
    }
    console.log(`Page headers: OK (${checks} checks)`);
})().catch(error => { console.error(error); process.exitCode = 1; });

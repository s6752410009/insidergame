#!/usr/bin/env node
/**
 * บัญชีผู้เล่น: ใครได้บัญชีไหน เมื่อไหร่ต้องถามก่อน และออกจากระบบแล้วออกจริง
 *
 *   node scripts/smoke-accounts.js
 */
const { DATA_DIR } = require('./isolateTestData');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { randomUUID } = require('node:crypto');
const { startSite, until, delay } = require('./liveSite');
const { createKit } = require('./googleAuthTestKit');

let checks = 0;
const ok = (value, label) => { assert.ok(value, label); checks++; };
const same = (actual, expected, label) => { assert.deepEqual(actual, expected, label); checks++; };
const save = (name, data) => fs.writeFileSync(path.join(DATA_DIR, name), JSON.stringify(data));
const read = name => JSON.parse(fs.readFileSync(path.join(DATA_DIR, name), 'utf8'));

// บัญชีจากก่อนมีรหัสกู้บัญชี (ไม่มี recoveryCode)
const old = {
    unused: randomUUID(), named: randomUUID(), played: randomUUID(), solo: randomUUID(),
    chips: randomUUID(), google: randomUUID(), staff: randomUUID(), help: randomUUID()
};
const seen = '2026-08-01T00:00:00.000Z';
const people = {};
const person = (id, playerName, extra = {}) => {
    people[id] = { playerId: id, playerName, color: '#3498db', avatar: '👤', avatarFrame: 'none', createdAt: seen, lastSeen: seen, ...extra };
};
person(old.unused, 'guest111111');
person(old.named, 'ชื่อเก่า');
person(old.played, 'เล่นมานาน');
person(old.solo, 'guest222222');
person(old.chips, 'guest333333');
person(old.google, 'guest444444', { googleSub: 'google-old', googleEmail: 'old@example.com' });
person(old.staff, 'ทีมเก่า', { isSiteAdmin: true });
person(old.help, 'คุณครู');
save('players.json', people);
save('playerStats.json', {
    [old.played]: { playerId: old.played, playerName: 'เล่นมานาน', totalGames: 3, wins: 1, losses: 2 },
    [old.help]: { playerId: old.help, playerName: 'คุณครู', totalGames: 8, wins: 4, losses: 4 }
});
save('soloStats.json', { ['wordle:' + old.solo]: { playerId: old.solo, gameId: 'wordle', data: { played: 3 } } });
save('wallets.json', { [old.chips]: { balance: 1400, ledger: [{ delta: 400, reason: 'x' }] } });

const start = (device, body = {}) => device.request('/api/identity/start', { method: 'POST', body }).then(answer => answer.json);
const pageOwner = async (device, route = '/rooms') => /name="insider-player-id" content="([^"]*)"/.exec((await device.request(route)).text)?.[1] || null;
const pageState = answer => JSON.parse(/var state = (\{.*\});/.exec(answer.text)[1]);
const restore = (device, code, extra = {}) => device.request('/api/identity/restore', { method: 'POST', body: { code, ...extra } });

(async () => {
    const google = createKit();
    const site = await startSite(google.serverEnv());
    const signIn = (device, sub, extra = {}) => device.request('/api/auth/google', {
        method: 'POST', body: { credential: google.signIdToken({ sub, email: sub + '@example.com' }), ...extra }
    }).then(answer => answer.json);
    /** ให้บัญชีนี้มีอะไรจะเสีย: เล่นเกมเดี่ยวจบหนึ่งเกม */
    const playSomething = async device => {
        const answer = await device.request('/api/solo/pokdengsolo/start', { method: 'POST', body: {} });
        assert.equal(answer.status, 200, 'เริ่มเกมเดี่ยวได้: ' + answer.text.slice(0, 200));
    };
    try {
        // ---------- เครื่องใหม่: เซิร์ฟเวอร์เป็นคนออก id ----------
        const fresh = site.device();
        same(await pageOwner(fresh), null, 'เครื่องใหม่ยังไม่เป็นใคร');
        const wished = randomUUID();
        const given = await start(fresh, { playerId: wished });
        ok(given.success && /^[0-9a-f-]{36}$/.test(given.playerId), 'เครื่องใหม่ได้บัญชี');
        ok(given.playerId !== wished, 'id มาจากเซิร์ฟเวอร์ ไม่ใช่ id ที่เครื่องคิดเอง');
        same(await pageOwner(fresh), given.playerId, 'เปิดหน้าเว็บเป็นบัญชีนั้น');
        same((await start(fresh, { playerId: randomUUID() })).playerId, given.playerId, 'เรียกซ้ำก็ยังเป็นบัญชีเดิม');

        const link = '/rooms?playerId=' + randomUUID();
        const first = site.device(), second = site.device();
        same([await pageOwner(first, link), await pageOwner(second, link)], [null, null], 'ลิงก์ที่มี id ไม่ได้ทำให้ใครเป็นบัญชีนั้น');
        ok((await start(first)).playerId !== (await start(second)).playerId, 'สองเครื่องที่เปิดลิงก์เดียวกันได้คนละบัญชี');

        // ---------- บัญชีเก่าที่ยังไม่มีรหัส ----------
        for (const name of ['unused', 'named']) {
            const device = site.device();
            const answer = await start(device, { playerId: old[name] });
            same([answer.success, answer.playerId], [true, old[name]], `บัญชีเก่าที่ยังไม่เคยเล่น (${name}) กลับมาเองได้`);
            ok(/^[A-Z0-9]{4}-[A-Z0-9]{4}-[A-Z0-9]{4}$/.test(answer.recoveryCode || ''), 'และได้รหัสกู้บัญชีทันที');
            same((await start(site.device(), { playerId: old[name] })).needsCheck, true, 'พอมีเจ้าของแล้ว เครื่องอื่นใช้ id อย่างเดียวไม่ได้');
        }
        for (const name of ['played', 'solo', 'chips', 'google', 'staff']) {
            const device = site.device();
            const answer = await start(device, { playerId: old[name] });
            same([answer.success, answer.needsCheck, answer.playerId, answer.recoveryCode], [false, true, undefined, undefined], `บัญชีเก่าที่มีของ (${name}) ต้องยืนยันก่อน`);
            same(await pageOwner(device), null, 'ระหว่างนั้นเครื่องยังไม่เป็นใคร');
            same(await pageOwner(device, '/rooms?playerId=' + old[name]), null, 'ใส่ id ในลิงก์ก็ไม่ได้');
        }
        same((await start(site.device(), { playerId: old.played, code: 'AAAA-BBBB-CCCC' })).needsCheck, true, 'รหัสผิดก็ยังต้องยืนยัน');
        ok((await start(site.device(), { playerId: old.played, fresh: true })).playerId !== old.played, 'เลือกเริ่มบัญชีใหม่ได้');
        const byGoogle = site.device();
        same((await signIn(byGoogle, 'google-old', { existingOnly: true })).playerId, old.google, 'เข้าบัญชีเก่าด้วย Google ที่ผูกไว้');
        const wrongGoogle = site.device();
        const notLinked = await signIn(wrongGoogle, 'google-nobody', { existingOnly: true });
        ok(!notLinked.success && notLinked.error.includes('ยังไม่เคยผูก'), 'หน้ากลับเข้าบัญชีเดิม: Google ที่ไม่เคยผูกกับบัญชีไหน บอกตรงๆ');
        same([notLinked.playerId, await pageOwner(wrongGoogle)], [undefined, null], 'และไม่ได้บัญชีว่างใหม่มาแทนบัญชีเดิม');

        // แอดมินช่วยเจ้าของบัญชีเก่า: ออกลิงก์จากหลังบ้าน
        const admin = await site.admin();
        const adminPage = await admin.request('/admin');
        await admin.ask('admin_authenticate', { token: /const adminToken = "([^"]+)"/.exec(adminPage.text)[1] });
        const helped = await admin.ask('admin_getRecoveryCode', { playerId: old.help });
        const helpedDevice = site.device();
        await helpedDevice.request('/restore?code=' + encodeURIComponent(helped.recoveryCode));
        same(await pageOwner(helpedDevice), old.help, 'ลิงก์จากแอดมินพากลับบัญชีเก่า');

        // ---------- ลิงก์กู้บัญชีบนเครื่องที่มีบัญชีอยู่แล้ว ----------
        const giver = await site.person('คนให้ลิงก์');
        const restoreLink = '/restore?code=' + encodeURIComponent(giver.code);
        const light = await site.person('ยังไม่เล่น');
        await light.request(restoreLink);
        same(await pageOwner(light), giver.id, 'เครื่องที่ยังไม่มีอะไรจะเสีย สลับได้เลย');

        const holder = await site.person('มีของแล้ว');
        await playSomething(holder);
        const asked = await holder.request(restoreLink);
        same(await pageOwner(holder), holder.id, 'เครื่องที่มีของ เปิดลิงก์แล้วยังเป็นบัญชีเดิม');
        const question1 = pageState(asked);
        same([question1.mode, question1.current.playerName, question1.next.playerName, question1.current.recoveryCode], ['switch', 'มีของแล้ว', 'คนให้ลิงก์', holder.code], 'หน้านั้นบอกว่าจะสลับจากใครไปใคร และให้จดรหัสเดิม');
        const typed = (await restore(holder, giver.code)).json;
        same([typed.success, typed.needsConfirm, typed.current, typed.next], [false, true, question1.current, question1.next], 'พิมพ์รหัสของบัญชีอื่นเองก็ถูกถามแบบเดียวกัน');
        same(await pageOwner(holder), holder.id, 'ระหว่างถามยังเป็นบัญชีเดิม');
        ok((await restore(holder, holder.code)).json.success, 'รหัสของบัญชีที่ใช้อยู่ไม่ต้องถาม');
        ok((await restore(holder, giver.code, { confirmSwitch: true })).json.success, 'กดยืนยันแล้วจึงสลับ');
        same(await pageOwner(holder), giver.id, 'ได้บัญชีใหม่หลังยืนยัน');
        same(pageState(await holder.request(restoreLink)).mode, 'done', 'ลิงก์ของบัญชีเดียวกันไม่ต้องถาม');
        const dead = await holder.request('/restore?code=DEAD-DEAD-DEAD');
        same([dead.status, pageState(dead).mode, await pageOwner(holder)], [400, 'badlink', giver.id], 'ลิงก์ที่ใช้ไม่ได้แล้วบอกเหตุผล และไม่แตะบัญชีบนเครื่อง');

        // ---------- Google บนเครื่องที่มีบัญชีอยู่แล้ว ----------
        const main = await site.person('บัญชีหลัก');
        same((await signIn(main, 'google-main')).action, 'linked', 'ผูก Google กับบัญชีที่เล่นอยู่');
        const guest = await site.person('บัญชีมือถือ');
        await playSomething(guest);
        const question = await signIn(guest, 'google-main');
        same([question.success, question.needsConfirm], [false, true], 'บัญชีบนเครื่องมีของ ต้องถามก่อนสลับ');
        same([question.current.playerName, question.current.recoveryCode, question.next.playerName], ['บัญชีมือถือ', guest.code, 'บัญชีหลัก'], 'บอกชื่อทั้งสองบัญชีและรหัสของบัญชีที่กำลังจะออก');
        same(await pageOwner(guest), guest.id, 'ยังไม่สลับระหว่างถาม');
        const switched = await signIn(guest, 'google-main', { confirmSwitch: true });
        same([switched.success, switched.playerId], [true, main.id], 'ยืนยันแล้วเข้าบัญชีของ Google นั้น');
        const empty = await site.person('เพิ่งเข้ามา');
        same((await signIn(empty, 'google-main')).playerId, main.id, 'เครื่องที่ยังไม่มีอะไรจะเสีย เข้าได้เลย');
        same((await signIn(main, 'google-main')).success, true, 'เข้าซ้ำบัญชีเดิมไม่ต้องถาม');

        // ---------- รหัสใหม่ + ออกจากระบบทุกเครื่อง ----------
        const owner = await site.person('เจ้าของ');
        const tablet = site.device();
        same((await restore(tablet, owner.code)).json.playerId, owner.id, 'ใช้บัญชีเดียวกันสองเครื่อง');
        tablet.id = owner.id;
        await tablet.connect();
        await tablet.request('/support');
        const renewed = (await owner.request('/api/identity/new-code', { method: 'POST', body: {} })).json;
        ok(renewed.success && renewed.recoveryCode !== owner.code, 'ได้รหัสใหม่');
        same((await owner.whoAmI()).recoveryCode, renewed.recoveryCode, 'เครื่องที่กดยังอยู่ในบัญชี');
        same((await tablet.whoAmI()).success, false, 'เครื่องอื่นหลุดออก');
        same(await pageOwner(tablet), null, 'เปิดหน้าเว็บก็ไม่ใช่บัญชีนั้นแล้ว');
        await until(() => !tablet.socket.connected, 'การเชื่อมต่อของเครื่องอื่นถูกปิด');
        ok(tablet.got('signedOut').length === 1, 'หน้าที่เปิดค้างอยู่รู้ว่าถูกออกจากระบบ');
        same((await tablet.request('/api/admin-messages/thread?playerId=' + owner.id)).status, 403, 'กล่องข้อความถึงแอดมินก็เปิดต่อไม่ได้');
        same((await restore(site.device(), owner.code)).status, 400, 'รหัสเก่าใช้ไม่ได้แล้ว');
        const mustCheck = await start(tablet, { playerId: owner.id, code: owner.code });
        same([mustCheck.needsCheck, mustCheck.signedOut, mustCheck.account], [true, true, { playerId: owner.id, playerName: 'เจ้าของ' }], 'เครื่องที่จำรหัสเก่าไว้ต้องยืนยันใหม่ และรู้ว่าเพราะบัญชีนี้ออกรหัสใหม่');
        same((await start(tablet)).account, mustCheck.account, 'เบราว์เซอร์ล้างที่จำไว้แล้วแต่คุกกี้ยังอยู่ ก็ยังถามถึงบัญชีเดิม ไม่แจกบัญชีว่าง');
        same((await start(site.device(), { playerId: owner.id })).signedOut, false, 'เครื่องที่ไม่เคยเป็นบัญชีนี้ไม่ได้ข้อความนั้น');
        same((await restore(tablet, renewed.recoveryCode)).json.playerId, owner.id, 'รหัสใหม่ใช้ได้');
        same((await site.device().request('/api/identity/new-code', { method: 'POST', body: {} })).status, 403, 'เครื่องที่ไม่มีบัญชีขอรหัสไม่ได้');

        const byAdmin = await admin.ask('admin_newRecoveryCode', { playerId: owner.id });
        ok(byAdmin.success && byAdmin.recoveryCode !== renewed.recoveryCode, 'แอดมินออกรหัสใหม่ให้ได้');
        same([(await owner.whoAmI()).success, (await tablet.whoAmI()).success], [false, false], 'ทุกเครื่องหลุดออก');
        const outsider = await site.person('คนนอก');
        same((await outsider.ask('admin_newRecoveryCode', { playerId: main.id })).success, false, 'คนที่ไม่ใช่แอดมินสั่งไม่ได้');

        // ---------- ออกจากระบบ ----------
        const shared = await site.person('คนก่อนหน้า');
        await shared.request('/support');
        const written = await shared.request('/api/admin-messages', { method: 'POST', body: { message: 'ข้อความส่วนตัว' } });
        same(written.status, 201, 'ส่งข้อความถึงแอดมินได้');
        await shared.request('/api/auth/logout', { method: 'POST', body: {} });
        same((await shared.request('/api/admin-messages/thread')).status, 403, 'ออกจากระบบแล้วไม่เห็นข้อความของคนก่อน');
        await start(shared);
        ok(!(await shared.request('/api/admin-messages/thread')).text.includes('ข้อความส่วนตัว'), 'คนถัดไปบนเครื่องเดียวกันก็ไม่เห็น');

        // ---------- หน้าแจ้งการแบน ----------
        const banned = await site.person('ถูกแบน');
        await admin.ask('admin_banPlayer', { playerId: banned.id, reason: 'เหตุผลเฉพาะเจ้าตัว', durationHours: 1 });
        ok((await banned.request('/banned')).text.includes('เหตุผลเฉพาะเจ้าตัว'), 'เจ้าตัวเห็นเหตุผล');
        const curious = await outsider.request('/banned?playerId=' + banned.id);
        ok(!curious.text.includes('เหตุผลเฉพาะเจ้าตัว') && curious.status === 302, 'คนอื่นไม่เห็น');

        // ---------- นับเฉพาะครั้งที่ใส่รหัสผิด ----------
        for (let friend = 1; friend <= 14; friend++) {
            same((await restore(site.device(), giver.code)).status, 200, `คนที่ ${friend} บน Wi-Fi เดียวกันใส่รหัสถูก เข้าได้`);
        }
        const from = async (address, route, code) => (await site.device().request(route, { method: 'POST', body: { code }, headers: { 'x-forwarded-for': address } })).status;
        for (const [address, route] of [['10.0.0.1', '/api/identity/restore'], ['10.0.0.2', '/api/identity/start']]) {
            for (let turn = 0; turn < 10; turn++) await from(address, route, 'WRNG-WRNG-WRNG');
            same(await from(address, '/api/identity/restore', giver.code), 429, 'ใส่ผิด 10 ครั้งต้องพัก แม้ครั้งต่อไปจะถูก: ' + route);
        }
        same(await from('10.0.0.3', '/api/identity/restore', giver.code), 200, 'ที่อยู่อื่นไม่โดนพักไปด้วย');

        // ---------- ฟอร์มจากเว็บอื่น ----------
        // เบราว์เซอร์ไม่แนบคุกกี้ของเรามากับฟอร์มข้ามเว็บ แต่รับคุกกี้ที่ตอบกลับไป → ต้องไม่ออกคุกกี้ให้
        for (const route of ['/api/identity/start', '/api/identity/restore', '/api/auth/logout']) {
            const answer = await site.device().request(route, { method: 'POST', form: { code: giver.code, fresh: '1' } });
            same([answer.status, answer.headers.getSetCookie().filter(line => line.startsWith('insider_pid'))], [415, []], route + ' ไม่รับฟอร์มจากเว็บอื่น');
        }

        // ---------- เปิดเซิร์ฟเวอร์ใหม่ ----------
        const last = await site.person('อยู่ต่อ');
        const again = (await last.request('/api/identity/new-code', { method: 'POST', body: {} })).json;
        await site.halt();
        const stored = read('players.json')[last.id];
        same([stored.recoveryCode, stored.loginVersion], [again.recoveryCode, 1], 'รหัสใหม่ถูกบันทึก');
        await site.boot();
        same((await last.whoAmI()).recoveryCode, again.recoveryCode, 'เปิดเซิร์ฟเวอร์ใหม่แล้วยังอยู่ในบัญชี');
        same((await owner.whoAmI()).success, false, 'เครื่องที่ถูกออกจากระบบไปแล้วไม่กลับเข้ามาเอง');
    } finally {
        await site.stop();
    }
    console.log(`Accounts: OK (${checks} checks)`);
    await delay(0);
})().catch(error => { console.error(error); process.exitCode = 1; });

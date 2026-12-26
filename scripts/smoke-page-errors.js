/**
 * หน้าหรือปุ่มที่ทำไม่สำเร็จกลางทางต้องได้คำตอบเสมอ ไม่หมุนค้าง:
 * หน้าเว็บขึ้นข้อความกับปุ่มลองใหม่ · ปุ่มในหน้าได้เหตุผล · แอดมินเห็นในบันทึก · คนอื่นเล่นต่อได้
 *   node scripts/smoke-page-errors.js
 */
'use strict';

const kit = require('./dataSafetyKit');
const { until, pid } = kit;
const check = kit.createChecks('page errors');
const SECRET = 'mongodb://ชื่อ:รหัส@ที่อยู่ลับ';

(async () => {
    const server = await kit.startServer();
    await server.ready();
    const html = { headers: { accept: 'text/html' }, timeout: 4000 };
    const ask = (path, options) => server.get(path, options).catch(error => ({ status: error.name, text: '', headers: new Headers() }));

    // ผู้เล่นสองคน: คนแรกเจ้าของลิงก์กู้บัญชี คนที่สองเปิดเว็บอยู่และมีของในบัญชี (เว็บต้องหยิบรหัสของเขามาให้ก่อนถามว่าจะสลับไหม)
    const code = await server.run(async (use, ids) => {
        const players = use('managers/playerManager');
        for (const id of ids) await players.createOrGetPlayer(id);
        const both = ids.map((playerId, i) => ({ playerId, name: `ผู้เล่น ${i + 1}` }));
        use('managers/statsManager').recordGameEnd('ROOM1', { mode: 'coup', winner: both[1], players: both, roomName: 'ห้องทดสอบ' });
        return players.ensureRecoveryCode(ids[0]);
    }, [pid(1), pid(2)]);
    const first = await server.get('/rooms?playerId=' + pid(2), html);
    const cookie = first.headers.getSetCookie().map(value => value.split(';')[0]).join('; ');
    const mine = { ...html, headers: { ...html.headers, cookie } };
    check.equal((await ask('/restore?code=' + encodeURIComponent(code), mine)).status, 200, 'ลิงก์กู้บัญชีเปิดได้ตามปกติ');

    await server.run((use, secret) => {
        const players = use('managers/playerManager');
        players.kept = { ...players };
        for (const name of ['updateLastSeen', 'ensureRecoveryCode', 'unlinkGoogleAccount']) players[name] = async () => { throw new Error(secret); };
    }, SECRET);

    for (const path of ['/', '/rooms', '/profile', '/restore?code=' + encodeURIComponent(code)]) {
        const page = await ask(path, mine);
        check.equal([path, page.status], [path, 500], 'หน้าที่เปิดไม่สำเร็จต้องตอบ ไม่ใช่หมุนค้าง');
        check.ok(/เปิดหน้านี้ไม่ได้ชั่วคราว/.test(page.text) && />\s*ลองใหม่\s*</.test(page.text) && /href="\/"/.test(page.text), path + ': บอกว่าเกิดอะไร มีปุ่มลองใหม่ และทางกลับหน้าแรก');
        check.ok(!page.text.includes('ที่อยู่ลับ') && !/at .*\.js:\d+/.test(page.text), path + ': ไม่โชว์ข้อความภายในของเซิร์ฟเวอร์');
        check.ok(!/id="countdown"/.test(page.text), path + ': ไม่พาออกจากหน้าเอง ลิงก์เดิมยังใช้ต่อได้');
    }
    const button = await ask('/api/auth/google/unlink', { method: 'POST', headers: { cookie, 'content-type': 'application/json' }, body: '{}', timeout: 4000 });
    check.equal([button.status, JSON.parse(button.text || '{}')], [500, { success: false, error: 'ระบบขัดข้องชั่วคราว ลองใหม่อีกครั้ง' }], 'ปุ่มในหน้าได้เหตุผลที่คนอ่านรู้เรื่อง');

    const logged = await until(() => server.run(async use => {
        const { logs } = await use('managers/serverLogManager').query({ category: 'error', limit: 50 });
        const found = logs.filter(entry => entry.meta && entry.meta.event === 'page_error').map(entry => entry.message);
        return found.length >= 5 && found;
    }), 3000, 'แอดมินเห็นในบันทึก');
    check.ok(logged.some(message => /\/api\/auth\/google\/unlink/.test(message)) && logged.every(message => !message.includes(code)), 'บันทึกบอกว่าหน้าไหน ไม่มีรหัสของใคร');
    check.ok(!/\[FATAL\]/.test(server.logs()), 'ไม่มี error ที่หลุดออกมาโดยไม่มีใครรับ');

    // คำขอที่ผิดเอง ตอบว่าผิด และไม่นับเป็นเรื่องของเว็บ
    const broken = await ask('/api/identity/start', { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{พัง', timeout: 4000 });
    check.equal(broken.status, 400, 'คำขอที่อ่านไม่ออก');

    await server.run(use => { Object.assign(use('managers/playerManager'), use('managers/playerManager').kept); });
    check.equal([(await ask('/rooms', mine)).status, await server.ping()], [200, 200], 'พอหายสะดุดก็เปิดได้เหมือนเดิม');
    await kit.stopAll();
    check.done();
    process.exit(0);
})().catch(async error => {
    console.error(error.message);
    await kit.stopAll();
    process.exit(1);
});

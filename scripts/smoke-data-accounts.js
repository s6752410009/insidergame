/**
 * บัญชีผู้เล่นกับ MongoDB จริงที่สะดุด: เปิดเครื่องใหม่แล้วใครเข้าได้ยังเหมือนเดิม
 * ออกรหัสใหม่ไม่สำเร็จ = รหัสเดิมใช้ได้ต่อ · ลบบัญชีแล้วไม่มีอะไรโผล่กลับมา
 *
 * รัน: DATA_TEST_MONGO_URL=mongodb://127.0.0.1:<port> node scripts/smoke-data-accounts.js [ชื่อเคส]
 */
'use strict';

const { randomUUID } = require('node:crypto');
const { io } = require('socket.io-client');
const kit = require('./dataSafetyKit');
const { delay, until, pid } = kit;
const url = kit.testMongoUrl('smoke-data-accounts');
const check = kit.createChecks('data accounts');
const { DELETED_NAME } = require('../managers/deletedPlayers');

const SMALL = { players: 12, stats: 12, bans: 0, rooms: 0, wallets: 12, solo: 5, gold: 12, memory: 3 };
const PASSWORD = `test-${randomUUID()}`;
const start = (proxy, database) => kit.startServer({ mongoUrl: proxy.url(database.name), env: { ADMIN_PASSWORD: PASSWORD } });

/** แอดมินที่เข้าหลังบ้านแล้ว: admin(ชื่อคำสั่ง, ข้อมูล) → คำตอบ */
async function signIn(server) {
    const login = await fetch(`${server.base}/admin/login`, { method: 'POST', redirect: 'manual', body: new URLSearchParams({ password: PASSWORD }) });
    const cookie = login.headers.getSetCookie().map(value => value.split(';')[0]).join('; ');
    const { text } = await server.get('/admin', { headers: { cookie } });
    const socket = io(server.base, { transports: ['websocket'], reconnection: false });
    const ask = (event, data) => new Promise((resolve, reject) => socket.timeout(12000).emit(event, data, (error, answer) => (error ? reject(new Error(`ไม่ได้คำตอบ: ${event}`)) : resolve(answer))));
    const answer = await ask('admin_authenticate', { token: /const adminToken = "([^"]+)"/.exec(text)[1] });
    check.ok(answer.success, 'เข้าหลังบ้านได้');
    return ask;
}

/** คอลเลกชันที่ยังมีรหัสของคนนี้ */
async function traces(database, playerId) {
    const names = (await database.db.listCollections().toArray()).map(item => item.name).sort();
    const texts = await Promise.all(names.map(async name => JSON.stringify(await database.rows(name).find().toArray())));
    return names.filter((name, i) => texts[i].includes(playerId));
}
const openJobs = database => database.rows('deletedplayers').countDocuments({ job: { $ne: null } });

const cases = {
    // รหัสกู้บัญชี รุ่นของการล็อกอิน การอนุมัติ และชื่อที่แสดง
    async restart({ server, proxy, database }) {
        await database.rows('players').updateOne({ playerId: pid(4) }, { $set: { playerName: 'ชื่อ<b>หนา</b>' } });
        const code = await server.run(async (use, ids) => {
            const players = use('managers/playerManager');
            await players.setPlayerApproved(ids.waiting, false);
            const fresh = await players.renewLogin(ids.renewed);
            await players.updatePlayerAvatar(ids.renewed, '🐯');
            return fresh;
        }, { waiting: pid(2), renewed: pid(3) });
        await server.stop();
        const next = await start(proxy, database);
        await next.ready();
        const back = await next.run((use, ids) => {
            const players = use('managers/playerManager');
            return {
                code: players.getRecoveryCode(ids.renewed), version: players.getLoginVersion(ids.renewed), avatar: players.getPlayer(ids.renewed).avatar,
                others: players.getLoginVersion(ids.other), approved: [ids.waiting, ids.other].map(id => players.getPlayer(id).approved), name: players.getPlayer(ids.odd).playerName
            };
        }, { waiting: pid(2), renewed: pid(3), odd: pid(4), other: pid(5) });
        check.equal([back.code, back.version, back.avatar], [code, 1, '🐯'], 'รหัสใหม่และการออกจากระบบทุกเครื่องยังมีผล');
        check.equal(back.others, 0, 'คนอื่นไม่โดนไปด้วย');
        check.equal(back.approved, [false, true], 'คนที่ยังไม่อนุมัติยังรออยู่ คนเก่าไม่ต้องรอ');
        check.equal(back.name, 'ชื่อ‹b›หนา‹/b›', 'ชื่อเก่าในฐานข้อมูลผ่านกฎชื่อเดียวกับชื่อใหม่');
    },

    // คำสั่งไปถึงฐานข้อมูลแต่ไม่ได้คำตอบสักครั้ง: บอกว่าไม่สำเร็จ และรหัสที่คนนั้นจดไว้ยังเป็นรหัสจริง
    async renew({ server, proxy, database }) {
        const look = () => server.run((use, id) => [use('managers/playerManager').getRecoveryCode(id), use('managers/playerManager').getLoginVersion(id)], pid(2));
        const before = await look();
        proxy.cutOn('update', 'players', Infinity, 0, true);
        const failed = await server.run((use, id) => use('managers/playerManager').renewLogin(id).then(() => null, error => error.message), pid(2));
        check.ok(/รหัสเดิมยังใช้ได้/.test(failed), `บอกว่าไม่สำเร็จและต้องทำอะไรต่อ: ${failed}`);
        check.equal(await look(), before, 'รหัสเดิมยังใช้ได้');
        proxy.clear();
        await until(async () => { const row = await database.rows('players').findOne({ playerId: pid(2) }); return row.recoveryCode === before[0] && !row.loginVersion; }, 15000, 'ฐานข้อมูลกลับไปเป็นรหัสเดิมเอง');
        const twice = await server.run((use, id) => { const { renewLogin } = use('managers/playerManager'); return Promise.all([renewLogin(id), renewLogin(id)]); }, pid(2));
        check.equal([twice[0], await look()], [twice[1], [twice[0], 1]], 'กดสองครั้งติดกันได้รหัสเดียว');
        check.equal((await database.rows('players').findOne({ playerId: pid(2) })).recoveryCode, twice[0], 'ได้รหัสแล้ว = ลงฐานข้อมูลแล้ว');
    },

    // การเขียนที่ค้างอยู่ตอนกดลบ ไปถึงฐานข้อมูลหลังลบแถวแล้ว
    async late({ server, proxy, database }) {
        const admin = await signIn(server);
        const held = proxy.slowOn('update', 'contentmemories', 4000);
        await server.run((use, id) => { use('managers/contentMemory').remember('insider', 'คำใหม่', [id]); }, pid(1));
        await until(() => held.hits === 1, 5000, 'การเขียนค้างอยู่');
        const landsAt = Date.now() + 4000;
        const answer = await admin('admin_deletePlayer', { playerId: pid(1) });
        check.ok(answer.success, `ลบได้: ${answer.error}`);
        await delay(Math.max(0, landsAt - Date.now()) + 500);
        await until(async () => await openJobs(database) === 0, 30000, 'เก็บกวาดเสร็จ');
        check.equal(await traces(database, pid(1)), [], 'ไม่มีแถวไหนโผล่กลับมา');
    },

    // ตารางซีซันเก่ากับรายการแบนเขียนไม่ลง: หน้าเว็บไม่มีชื่อแล้ว แต่ยังไม่ถือว่าลบเสร็จจนกว่าจะลงฐานข้อมูล
    async names({ server, proxy, database }) {
        const admin = await signIn(server);
        await server.run((use, id) => use('managers/playerManager').banPlayer(id, null, 'ทดสอบ').then(() => null), pid(1));
        await until(() => database.rows('bannedplayers').findOne({ playerId: pid(1) }), 5000, 'การแบนถูกบันทึก');
        ['bannedplayers', 'seasonarchives'].forEach(name => proxy.refuse('update', name));
        const answer = await admin('admin_deletePlayer', { playerId: pid(1) });
        check.ok(answer.success, `ลบได้: ${answer.error}`);
        const shown = () => server.run((use, id) => {
            const { playerId, playerName, wins } = use('managers/seasonManager').getArchivedSeason(2).entries[0];
            return [playerId, playerName, wins, use('managers/playerManager').getBanInfo(id).playerName];
        }, pid(1));
        check.equal(await shown(), [null, DELETED_NAME, 8, DELETED_NAME], 'หน้าเว็บไม่มีชื่อแล้ว อันดับอยู่ครบ');
        await delay(12000);
        check.equal(await openJobs(database), 1, 'ยังลงไม่ครบ = งานยังไม่ปิด');
        proxy.clear();
        const season = await until(async () => { const { payload } = await database.rows('seasonarchives').findOne({ key: 'seasons' }); return payload.archived[0].entries[0].playerName === DELETED_NAME && payload; }, 15000, 'ตารางซีซันเก่าถูกบันทึกเองเมื่อฐานข้อมูลกลับมา');
        check.equal([season.current.number, season.archived[0].entries[0].playerId, season.archived[0].entries[0].wins], [3, null, 8], 'ส่วนอื่นของซีซันเท่าเดิม');
        await until(async () => (await database.rows('bannedplayers').findOne({ playerId: pid(1) })).playerName === DELETED_NAME, 15000, 'รายการแบนถูกบันทึกเองเมื่อฐานข้อมูลกลับมา');
        check.equal(await shown(), [null, DELETED_NAME, 8, DELETED_NAME], 'หน้าเว็บเหมือนเดิม');
    }
};

(async () => {
    const wanted = process.argv[2] ? [process.argv[2]] : Object.keys(cases);
    for (const name of wanted) {
        const database = await kit.openDatabase(url, 'accounts');
        const proxy = kit.createMongoProxy(url);
        try {
            await kit.seed(database, SMALL);
            await proxy.up();
            const server = await start(proxy, database);
            await server.ready();
            await cases[name]({ proxy, database, server });
        } finally {
            await kit.stopAll();
            await proxy.down();
            await database.drop();
        }
    }
    check.done();
    process.exit(0);
})().catch(async error => {
    console.error(error.message);
    await kit.stopAll();
    process.exit(1);
});

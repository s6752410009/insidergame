/**
 * ลบบัญชีตอนฐานข้อมูลสะดุด
 * - ตอบแอดมินว่าลบไม่ได้ = ไม่มีใครหาย ไม่ว่าหลังจากนั้นจะเปิดเครื่องใหม่กี่รอบ
 * - คนที่กลับมาก่อนลบจริงไม่ถูกล้าง · ลบแล้วเก็บกวาดจนจบเอง
 *
 * รัน: DATA_TEST_MONGO_URL=mongodb://127.0.0.1:<port> node scripts/smoke-data-delete.js [ชื่อเคส]
 */
'use strict';

const kit = require('./dataSafetyKit');
const { delay, until, pid } = kit;
const url = kit.testMongoUrl('smoke-data-delete');
const { hashOf } = require('../managers/deletedPlayers');
const check = kit.createChecks('data delete');

const HOUR = 3600000;
const ago = ms => new Date(Date.now() - ms);
const LIMIT = 1500; // รอฐานข้อมูลสั้นลง เทสจะได้ไม่นาน

/** ในเซิร์ฟเวอร์: ใครยังมีบัญชีที่ใช้ได้ · ชื่อ เกม ชิป */
const ACCOUNTS = (use, ids) => ids.map(id => {
    const player = use('managers/playerManager').getPlayer(id);
    if (!player || use('managers/deletedPlayers').isDeleted(id)) return null;
    return [player.playerName, use('managers/statsManager').getStats(id)?.totalGames || 0, use('managers/walletManager').publicWallet(id).balance];
});
const account = n => [`ผู้เล่น ${n}`, 10 + n, 2000 + n];

const cases = {
    // จดลงฐานข้อมูลไปแล้วแต่ไม่ได้คำตอบ แล้วฐานข้อมูลยังมีปัญหาต่อ: ลบไม่ได้ = ทุกคนอยู่ครบ
    async unsure({ start, proxy, marks }) {
        const server = await start();
        const admin = await server.admin();
        const lost = proxy.loseAnswer('update', 'deletedplayers');
        proxy.refuse('update', 'deletedplayers');
        const answer = await admin.ask('admin_deletePlayer', { playerId: pid(4) });
        check.equal([lost.hits, answer.success, /ลบ/.test(answer.error)], [1, false, true], `จดไม่ได้ = บอกแอดมินว่ายังไม่ได้ลบ (${answer.error})`);
        check.equal(await marks.countDocuments(), 1, 'ที่จดไปแล้วยังค้างอยู่ในฐานข้อมูล');
        check.equal(await server.run(ACCOUNTS, [pid(4)]), [account(4)], 'บัญชียังใช้ได้เหมือนเดิม');
        proxy.clear();
        await until(async () => await marks.countDocuments() === 0, 15000, 'ฐานข้อมูลกลับมาแล้ว ที่จดค้างไว้ถูกเอาออก');
        await server.stop();
        const next = await start();
        await delay(LIMIT + 1500); // งานลบที่ค้างอยู่ (ถ้ามี) เริ่มหลังเปิดเว็บสักพัก
        check.equal(await next.run(ACCOUNTS, [pid(4), pid(5)]), [account(4), account(5)], 'เปิดเครื่องใหม่ ทุกคนยังอยู่');
    },

    // เครื่องดับก่อนเอาที่จดค้างไว้ออก แล้วเจ้าของบัญชีกลับมาเล่นหลังจากนั้น: ต้องไม่ถูกลบตอนเปิดเครื่อง
    async back({ start, database, marks }) {
        const seen = (n, lastSeen) => database.rows('players').updateOne({ playerId: pid(n) }, { $set: { lastSeen } });
        await seen(4, ago(5 * 60000)); // กลับมาเล่นหลังจากนั้น
        await seen(5, ago(HOUR - LIMIT / 2)); // ออนไลน์อยู่ตอนถูกลบ
        await seen(6, ago(2 * HOUR));
        await marks.insertMany([4, 5, 6].map(n => ({ _id: hashOf(pid(n)), deletedAt: ago(HOUR), job: { playerId: pid(n), names: [`ผู้เล่น ${n}`] } })));
        const server = await start();
        await until(async () => await marks.countDocuments({ job: null }) === 2, 20000, 'การลบที่ค้างอยู่ทำต่อจนจบ');
        check.equal(await server.run(ACCOUNTS, [4, 5, 6].map(pid)), [account(4), null, null], 'คนที่กลับมาอยู่ครบ คนที่ถูกลบจริงหายไป');
        await until(async () => await marks.countDocuments() === 2, 8000, 'ที่จดค้างไว้ของคนที่กลับมาถูกเอาออก');
        check.equal((await marks.find().toArray()).map(row => Object.keys(row).sort()), [['_id', 'deletedAt', 'job'], ['_id', 'deletedAt', 'job']], 'แถวของคนที่ลบเหลือแค่ลายนิ้วมือกับวันที่');
        check.equal(await Promise.all(['players', 'wallets', 'playerstats'].map(name => database.rows(name).countDocuments({ playerId: { $in: [pid(4), pid(5), pid(6)] } }))), [1, 1, 1], 'ในฐานข้อมูลก็เหมือนกัน');
    },

    // จดช้า ระหว่างนั้นหนึ่งใน guest ที่กำลังถูกล้างกลับมาเปิดเว็บ
    async returning({ start, proxy, database, marks }) {
        await Promise.all(['playerstats', 'wallets', 'solostats', 'setthigolds', 'contentmemories', 'adminmessagethreads'].map(name => database.rows(name).deleteMany({})));
        await Promise.all([4, 5, 6, 7].map(n => database.rows('players').updateOne({ playerId: pid(n) }, { $set: { playerName: `guest20000${n}`, color: '#3498db', avatar: '👤', lastSeen: ago(100 * HOUR) } })));
        const server = await start();
        const admin = await server.admin();
        const held = proxy.slowOn('update', 'deletedplayers', LIMIT * 0.8);
        const cleaning = admin.ask('admin_cleanupGhostPlayers', { minAgeHours: 24 });
        cleaning.catch(() => {}); // เทสล้มก่อนได้คำตอบ
        await until(() => held.hits === 1, 5000, 'กำลังจดว่าจะลบใคร');
        const page = await server.get(`/rooms?playerId=${pid(5)}`);
        check.equal([page.status, page.text.includes('guest200005')], [200, true], 'ระหว่างนั้นยังเข้าเว็บด้วยบัญชีเดิมได้');
        const done = await cleaning;
        check.equal([done.success, done.deletedCount, done.candidates.map(player => player.playerName).sort()], [true, 3, ['guest200004', 'guest200006', 'guest200007']], 'คนที่กลับมาไม่ถูกล้าง');
        await until(async () => await marks.countDocuments({ job: null }) === 3 && await marks.countDocuments() === 3, 20000, 'เก็บกวาดจบ เหลือที่จดไว้แค่คนที่ลบจริง');
        await server.stop();
        const next = await start();
        check.equal((await next.run(ACCOUNTS, [4, 5, 6, 7].map(pid))).map(Boolean), [false, true, false, false], 'เปิดเครื่องใหม่ก็ยังอยู่');
    },

    // ลบเสร็จแล้วแต่จดว่า "จบ" ไม่ลง: ลองใหม่เอง ไม่ต้องรอเปิดเครื่องใหม่ และหน้าแอดมินเห็นว่ายังมีของค้าง
    async finish({ start, proxy, marks }) {
        const server = await start({ HEALTH_CHECK_MS: '300' });
        const admin = await server.admin();
        const answer = await admin.ask('admin_deletePlayer', { playerId: pid(4) });
        check.equal(answer.success, true, `ลบได้ (${answer.error || ''})`);
        const refused = proxy.refuse('update', 'deletedplayers');
        await until(() => refused.hits > 0, 20000, 'จดว่าจบแล้วไม่ลง');
        await until(async () => { const { problems } = await (await admin.get('/admin/api/health')).json(); return problems.some(problem => problem.id === 'saves' && problem.detail.includes('บัญชีที่ลบ')); }, 8000, 'หน้าแอดมินบอกว่ายังมีของค้าง');
        check.ok((await marks.findOne()).job, 'ยังไม่จบในฐานข้อมูล');
        proxy.clear();
        await until(async () => (await marks.findOne()).job === null, 15000, 'ฐานข้อมูลกลับมาแล้วจดว่าจบเอง');
        check.ok(true, 'ไม่เหลือชื่อกับรหัสของคนที่ลบ');
    }
};

(async () => {
    const wanted = process.argv[2] ? [process.argv[2]] : Object.keys(cases);
    for (const name of wanted) {
        const database = await kit.openDatabase(url, 'delete');
        const proxy = kit.createMongoProxy(url);
        try {
            await kit.seed(database, { players: 12, stats: 12, bans: 0, rooms: 0, wallets: 12, solo: 5, gold: 5, memory: 3 });
            await proxy.up();
            const start = async env => {
                const server = await kit.startServer({ mongoUrl: proxy.url(database.name), env: { SAVE_LIMIT_MS: String(LIMIT), ...env } });
                await server.ready();
                return server;
            };
            await cases[name]({ start, proxy, database, marks: database.rows('deletedplayers') });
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

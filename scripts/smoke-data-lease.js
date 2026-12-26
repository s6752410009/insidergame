/**
 * เซิร์ฟเวอร์หลักมีได้ตัวเดียว แม้ตอนไฟดับ ฐานข้อมูลหาย หรือเครื่องค้าง (สองโปรเซสจริง + MongoDB จริง)
 * ตัวที่เสียหน้าที่ไปแล้วต้องไม่เขียนทับของตัวใหม่
 *
 * รัน: DATA_TEST_MONGO_URL=mongodb://127.0.0.1:<port> node scripts/smoke-data-lease.js [ชื่อเคส]
 */
'use strict';

const kit = require('./dataSafetyKit');
const { delay, until, pid } = kit;
const url = kit.testMongoUrl('smoke-data-lease');
const check = kit.createChecks('data lease');
const SMALL = { players: 12, stats: 12, bans: 0, rooms: 2, wallets: 12, solo: 5, gold: 12, memory: 0 };
const FAST = { SAVE_LIMIT_MS: '2000' }; // หน้าที่หมดอายุใน 4 วินาที (ค่าจริง 12)

const PAY = (use, id, amount) => { use('managers/walletManager').credit(id, amount, 'test'); };
const CAN_WRITE = use => use('managers/serverLease').canWrite();
const CHIPS = (use, id) => use('managers/walletManager').publicWallet(id).balance;

const cases = {
    // ทุก model ทุกวิธีเขียน: ไม่ได้ถือหน้าที่ = เขียนไม่ได้
    async guard({ database }) {
        const lease = require('../managers/serverLease');
        const models = require('../managers/models');
        const mongoose = require('mongoose');
        lease.begin({ build: 'test' });
        await mongoose.connect(`mongodb://127.0.0.1:${url.port}/${database.name}?directConnection=true`);
        const writes = {
            updateOne: Model => Model.updateOne({}, { $set: { x: 1 } }, { strict: false }),
            updateMany: Model => Model.updateMany({}, { $set: { x: 1 } }, { strict: false }),
            replaceOne: Model => Model.replaceOne({}, {}),
            findOneAndUpdate: Model => Model.findOneAndUpdate({}, { $set: { x: 1 } }, { strict: false }),
            findOneAndDelete: Model => Model.findOneAndDelete({}),
            deleteOne: Model => Model.deleteOne({}),
            deleteMany: Model => Model.deleteMany({}),
            insertMany: Model => Model.insertMany([{}]),
            bulkWrite: Model => Model.bulkWrite([{ deleteMany: { filter: {} } }], { ordered: false }),
            save: Model => new Model({}).save({ validateBeforeSave: false })
        };
        const tryAll = async () => {
            const through = [];
            let refused = 0;
            for (const [name, Model] of Object.entries(models).filter(([, value]) => value && value.modelName)) {
                for (const [how, write] of Object.entries(writes)) {
                    const error = await Promise.resolve().then(() => write(Model)).then(() => null, reason => reason);
                    if (error && /ไม่ใช่เซิร์ฟเวอร์หลัก/.test(error.message)) refused += 1;
                    else through.push(`${name}.${how}`);
                }
            }
            return { refused, through };
        };
        const before = await tryAll();
        check.ok(before.refused >= 140, `ลองครบทุก model (${before.refused} แบบ)`);
        check.equal(before.through, [], 'ยังไม่ได้รับหน้าที่ เขียนไม่ได้สักทาง');
        check.equal(await lease.take(), true, 'รับหน้าที่ได้เมื่อไม่มีใครถือ');
        await models.Wallet.updateOne({ playerId: pid(1) }, { $set: { balance: 1 } });
        check.equal((await database.rows('wallets').findOne({ playerId: pid(1) })).balance, 1, 'ได้หน้าที่แล้วเขียนได้');
        check.equal(await lease.release(), true, 'ส่งต่อหน้าที่');
        check.equal((await tryAll()).through, [], 'ส่งต่อแล้วเขียนไม่ได้อีก');
        check.equal(await database.rows('wallets').countDocuments(), 12, 'ข้อมูลอยู่ครบ');
        await mongoose.disconnect();
    },

    // ตัวเก่าตายกะทันหัน: ตัวที่รออยู่รับช่วงเอง แต่ไม่ใช่ทันที (ต้องแน่ใจว่าตายจริง)
    async killed({ start }) {
        const { server: old } = await start('old', FAST);
        await old.ready();
        const { server: next } = await start('next', FAST);
        await next.standby();
        await delay(2200);
        await old.run(PAY, pid(1), 50);
        await delay(700);
        const at = Date.now();
        await old.stop('SIGKILL');
        await delay(1500);
        check.equal(await next.phase(), 'standby', 'ยังไม่รีบรับช่วง');
        await next.ready(9000);
        check.ok(Date.now() - at < 9000, `รับช่วงเองใน ${Date.now() - at} ms`);
        check.equal(await next.run(CHIPS, pid(1)), 2051, 'มีของที่ตัวเก่าเซฟไว้ครบ');
        check.ok(/เงียบไปโดยไม่ได้ส่งต่อ/.test(next.logs()), 'บันทึกบอกว่าตัวเก่าหายไป');
    },

    // ฐานข้อมูลไม่ตอบตอนปิด: ปิดทันเวลา และไม่บอกว่าเซฟครบ ตัวใหม่จึงรอให้แน่ใจก่อนรับช่วง
    async unsaved({ start, database }) {
        await database.rows('roomsnapshots').deleteMany({}); // ไม่มีอย่างอื่นค้าง มีแค่เกมเล่นคนเดียว
        const { server: old, proxy } = await start('old');
        await old.ready();
        const { server: next } = await start('next');
        await next.standby();
        proxy.silent(true);
        await old.run((use, id) => { use('managers/soloStatsManager').setData(id, 'wordle', { played: 77 }); }, pid(1));
        const stopped = await old.stop();
        check.ok(stopped.code === 0 && stopped.ms < 8000, `ปิดทันเวลา (${JSON.stringify(stopped)})`);
        check.ok(/เซฟไม่ครบก่อนปิด \(ค้าง 1 แถว\)/.test(old.logs()), 'บันทึกบอกว่าเซฟไม่ครบ');
        await next.ready(14000);
        check.ok(/เงียบไปโดยไม่ได้ส่งต่อ/.test(next.logs()), 'ตัวใหม่รู้ว่าไม่ได้รับของครบ');
    },

    // container เดิมล้มแล้วเปิดใหม่: ไม่ต้องรอเต็มเวลา · แต่ถ้าตัวแรกยังอยู่ (ชื่อเครื่องซ้ำกัน) ห้ามแย่ง
    async sameHost({ start }) {
        const { server: first } = await start('box');
        await first.ready();
        const { server: twin } = await start('box');
        await twin.standby();
        await delay(5500);
        check.equal([await twin.phase(), await first.phase()], ['standby', 'active'], 'ชื่อเครื่องซ้ำกันก็ไม่แย่งหน้าที่ตัวที่ยังทำงานอยู่');
        await twin.stop();
        await first.run(PAY, pid(1), 50);
        await delay(700);
        await first.stop('SIGKILL');
        const at = Date.now();
        const { server: again } = await start('box');
        await again.ready(11000);
        check.ok(Date.now() - at < 9000, `เปิดใหม่ใน container เดิมไม่ต้องรอ 12 วินาที (${Date.now() - at} ms)`);
        check.equal(await again.run(CHIPS, pid(1)), 2051, 'ของที่เซฟไว้อยู่ครบ');
    },

    // ฐานข้อมูลหายไประหว่างรอ: ไม่ใช่ "ไม่มีใครถือหน้าที่" · กลับมาแล้วตัวเก่าได้ต่อหน้าที่ก่อน ของที่ค้างอยู่ลงครบ
    async databaseGone({ start }) {
        const env = { SAVE_LIMIT_MS: '3000' }; // หน้าที่หมดอายุใน 6 วินาที
        const { server: old, proxy: oldLine } = await start('old', env);
        await old.ready();
        const { server: next, proxy: nextLine } = await start('next', env);
        await next.standby();
        await delay(3200);
        await Promise.all([oldLine.down(), nextLine.down()]);
        await old.run(PAY, pid(1), 50);
        await delay(7500); // นานกว่าอายุหน้าที่
        check.equal([await next.phase(), await next.ping(), await old.phase()], ['standby', 200, 'active'], 'ฐานข้อมูลดับ: ตัวใหม่ยังรอ ตัวเก่ายังเปิดอยู่');
        check.equal((await old.get(`/rooms?playerId=${pid(3)}`)).status, 200, 'ตัวเก่ายังให้เล่นได้');
        // ตัวใหม่ต่อฐานข้อมูลติดก่อน เห็นหน้าที่หมดอายุไปแล้ว แต่ต้องให้โอกาสตัวเก่าต่ออายุก่อน
        await nextLine.up();
        await delay(1500);
        await oldLine.up();
        await until(async () => (await rowsOf(old, 'wallets').findOne({ playerId: pid(1) })).balance === 2051, 14000, 'ชิปที่ได้ตอนฐานข้อมูลดับถูกบันทึกเมื่อกลับมา');
        await delay(2500);
        check.equal([await next.phase(), await old.phase()], ['standby', 'active'], 'ตัวเก่ายังเป็นตัวหลัก');
        const [stopped] = await Promise.all([old.stop(), next.ready(9000)]);
        check.equal([stopped.code, await next.run(CHIPS, pid(1))], [0, 2051], 'แล้วส่งต่อได้ตามปกติ');
    },

    // เครื่องของคนทำเว็บต่อฐานข้อมูลของเว็บจริง: เปิดไม่ได้ ไม่งั้นอาจได้หน้าที่ไปแทนตอน deploy แล้วเว็บจริงหาย
    async laptop({ start, database }) {
        const LIVE = { ...FAST, NODE_ENV: 'production' };
        const row = () => database.rows('serverleases').findOne({ _id: 'main' });
        const { server: site } = await start('site', LIVE);
        await site.ready();
        const { ownerId } = await row();
        const { server: laptop, proxy } = await start('laptop', FAST);
        check.equal(await Promise.race([laptop.exited, delay(6000).then(() => 'ยังเปิดอยู่')]), { code: 1, signal: null }, 'เครื่องอื่นเปิดกับฐานข้อมูลของเว็บจริงไม่ได้');
        check.ok(/ฐานข้อมูลนี้เป็นของเว็บจริง/.test(laptop.logs()), 'บอกเหตุผลและวิธีแก้');
        await site.stop();
        const { server: again } = await start('laptop', FAST);
        check.equal(await Promise.race([again.exited, delay(6000).then(() => 'ยังเปิดอยู่')]), { code: 1, signal: null }, 'เว็บจริงปิดอยู่ก็ยังเปิดไม่ได้');
        check.equal([proxy.written(), (await row()).ownerId === ownerId], [[], true], 'ไม่ได้แตะอะไรเลย');
        const { server: next } = await start('next', LIVE);
        await next.ready(5000);
        check.equal(await next.phase(), 'active', 'เว็บจริงเปิดต่อได้ทันที');
    },

    // เครื่องของตัวเก่าค้างไปนาน แล้วกลับมา: ต้องไม่เขียนของเก่าทับ และปิดตัวเอง
    async asleep({ start }) {
        const { server: old, proxy } = await start('old', FAST);
        await old.ready();
        const { server: next } = await start('next', FAST);
        await next.standby();
        await delay(2200);
        await old.run(PAY, pid(1), 50); // ยังไม่ถึงรอบเขียนตอนที่ค้าง
        old.child.kill('SIGSTOP');
        await next.ready(9000);
        await next.run(PAY, pid(1), 500);
        await until(async () => (await rowsOf(next, 'wallets').findOne({ playerId: pid(1) })).balance >= 2500, 4000, 'ตัวใหม่บันทึกแล้ว');
        const written = proxy.seen('update', 'wallets');
        old.child.kill('SIGCONT');
        const gone = await Promise.race([old.exited, delay(5000).then(() => 'ไม่ยอมปิด')]);
        check.equal(gone, { code: 1, signal: null }, 'ตัวเก่ารู้ตัวแล้วปิดเอง');
        check.ok(/เซิร์ฟเวอร์อื่นรับช่วงไปแล้ว/.test(old.logs()), 'บันทึกบอกเหตุผล');
        check.equal(proxy.seen('update', 'wallets'), written, 'ตัวเก่าไม่ส่งคำสั่งเขียนอีกเลย');
        await delay(500);
        const { balance } = await rowsOf(next, 'wallets').findOne({ playerId: pid(1) });
        check.ok(balance === 2501 || balance === 2551, `ของตัวใหม่ไม่ถูกทับ (${balance})`);
        const { server: back } = await start('old', FAST);
        check.equal(await back.standby(), 'standby', 'เปิดใหม่แล้วเป็นตัวสำรอง');
    },

    // เฉพาะตัวเก่าที่ต่อฐานข้อมูลไม่ได้: ตัวใหม่รับช่วง ตัวเก่ากลับมาแล้วไม่เขียนของที่ค้างทับ
    async cutOff({ start }) {
        const { server: old, proxy } = await start('old', FAST);
        await old.ready();
        const { server: next } = await start('next', FAST);
        await next.standby();
        await delay(2200);
        await proxy.down();
        await old.run(PAY, pid(1), 50);
        await next.ready(9000);
        await next.run(PAY, pid(1), 500);
        await until(async () => (await rowsOf(next, 'wallets').findOne({ playerId: pid(1) })).balance === 2501, 4000, 'ตัวใหม่บันทึกแล้ว');
        await proxy.up();
        const gone = await Promise.race([old.exited, delay(8000).then(() => 'ไม่ยอมปิด')]);
        check.equal(gone, { code: 1, signal: null }, 'ตัวเก่ารู้ตัวแล้วปิดเอง');
        check.equal((await rowsOf(next, 'wallets').findOne({ playerId: pid(1) })).balance, 2501, 'ของตัวใหม่ไม่ถูกทับ');
        check.equal(await next.phase(), 'active', 'ตัวใหม่ทำงานต่อ');
    },

    // ฐานข้อมูลช้ามากแต่ยังตอบทัน: ยังเป็นตัวหลัก และยังบันทึกได้
    async slow({ start, database }) {
        const { server, proxy } = await start('slow', FAST); // เขียนหนึ่งครั้งใช้ได้ไม่เกิน 2 วินาที
        await server.ready();
        proxy.far({ lag: 600 }); // ไป-กลับ 1.2 วินาที
        await delay(2500);
        const seen = [];
        for (const end = Date.now() + 5000; Date.now() < end; await delay(150)) seen.push(await server.run(CAN_WRITE));
        check.equal(seen.filter(Boolean).length, seen.length, 'เขียนได้ตลอดแม้ฐานข้อมูลตอบช้า');
        await server.run(PAY, pid(1), 50);
        await until(async () => (await database.rows('wallets').findOne({ playerId: pid(1) })).balance === 2051, 7000, 'ชิปถูกบันทึก');
        proxy.far();
        check.equal(await server.phase(), 'active', 'ยังเป็นตัวหลัก');
    },

    // พื้นที่ฐานข้อมูลเต็ม (อ่านกับลบได้ เพิ่มหรือแก้ไม่ได้): เว็บต้องเปิดให้เล่นได้ มีที่ว่างเมื่อไรบันทึกต่อเอง
    async full({ start, database }) {
        const noRoom = proxy => proxy.full(true);
        const balance = async id => (await database.rows('wallets').findOne({ playerId: id })).balance;
        const { server: old, proxy: oldLine } = await start('old', FAST);
        await old.ready();
        const { server: next, proxy } = await start('next', { ...FAST, HEALTH_CHECK_MS: '400' }, noRoom);
        await next.standby();
        await delay(5500); // นานกว่าอายุหน้าที่
        check.equal([await next.phase(), await old.phase()], ['standby', 'active'], 'ตัวเก่ายังอยู่ ตัวใหม่รอเหมือนเดิม');
        oldLine.full(true);
        await old.run(PAY, pid(1), 50);
        await next.ready(9000);
        await next.run(PAY, pid(2), 500);
        await delay(1500);
        check.equal([await next.run(CAN_WRITE), await old.run(CAN_WRITE), (await next.get(`/rooms?playerId=${pid(3)}`)).status], [false, false, 200], 'เปิดให้เล่นได้ แต่ไม่มีตัวไหนถือว่าเขียนได้');
        const { problems } = await (await next.admin()).get('/admin/api/health').then(answer => answer.json());
        check.ok(problems.some(problem => /พื้นที่ฐานข้อมูลเต็ม/.test(problem.title)), 'หน้าแอดมินบอกว่าพื้นที่เต็ม');
        // มีที่ว่างแล้ว ตัวเก่าต่ออายุได้ก่อน: ตัวใหม่ที่ยังไม่เคยได้หน้าที่ต้องถอย
        oldLine.full(false);
        await until(() => old.run(CAN_WRITE), 3000, 'ตัวเก่ากลับมาเขียนได้');
        proxy.full(false);
        check.equal(await Promise.race([next.exited, delay(5000).then(() => 'ไม่ยอมปิด')]), { code: 1, signal: null }, 'ตัวใหม่รู้ว่าไม่ใช่หน้าที่ของตัวเอง');
        await until(async () => await balance(pid(1)) === 2051, 5000, 'ของที่ตัวเก่าค้างไว้ถูกบันทึก');
        check.equal(await balance(pid(2)), 2002, 'ตัวใหม่ไม่ได้เขียนอะไร');
        // ไม่มีตัวเก่าแล้ว: เปิดได้ และได้หน้าที่เมื่อมีที่ว่าง
        await old.stop('SIGKILL');
        const { server: again, proxy: line } = await start('again', FAST, noRoom);
        await again.ready(12000);
        await again.run(PAY, pid(2), 500);
        await delay(1000);
        line.full(false);
        await until(async () => await balance(pid(2)) === 2502, 6000, 'มีที่ว่างแล้วบันทึกต่อเอง');
        const row = await database.rows('serverleases').findOne({ _id: 'main' });
        check.equal([row.host, row.releasedAt, await again.run(CAN_WRITE)], ['again', null, true], 'และได้หน้าที่จริง');
    },

    // เปิดตอนพื้นที่เต็ม แล้วตัวเก่าได้ที่ว่างก่อน เซฟครบและส่งต่อ: ของที่ตัวใหม่อ่านไว้เก่าไปแล้ว ห้ามเขียนทับ
    async fullThenSaved({ start, database }) {
        const balance = async () => (await database.rows('wallets').findOne({ playerId: pid(1) })).balance;
        const { server: old, proxy: oldLine } = await start('old', FAST);
        await old.ready();
        oldLine.full(true);
        await old.run(PAY, pid(1), 50);
        const { server: next, proxy } = await start('next', FAST, line => line.full(true));
        await next.ready(12000);
        await next.run(PAY, pid(1), 10);
        oldLine.full(false);
        await until(() => old.run(CAN_WRITE), 3000, 'ตัวเก่ากลับมาเขียนได้');
        await old.stop();
        check.equal([await balance(), Boolean((await database.rows('serverleases').findOne({ _id: 'main' })).releasedAt)], [2051, true], 'ตัวเก่าเซฟครบแล้วส่งต่อ');
        proxy.full(false);
        check.equal(await Promise.race([next.exited, delay(6000).then(() => 'ไม่ยอมปิด')]), { code: 1, signal: null }, 'ตัวใหม่ปิดตัวเพื่อเปิดใหม่และอ่านของล่าสุด');
        check.equal(await balance(), 2051, 'ของที่ตัวเก่าเซฟไว้ไม่ถูกทับ');
        const { server: again } = await start('next', FAST);
        await again.ready(9000);
        await again.run(PAY, pid(1), 10);
        await until(async () => await balance() === 2061, 6000, 'เล่นต่อจากยอดล่าสุด');
    }
};

const databases = new Map();
const rowsOf = (server, collection) => databases.get(server).rows(collection);

async function runCases(names) {
    for (const name of names) {
        const database = await kit.openDatabase(url, 'lease');
        const proxies = [];
        const servers = [];
        const start = async (host, env, before = () => {}) => {
            const proxy = kit.createMongoProxy(url);
            proxies.push(proxy);
            await proxy.up();
            before(proxy);
            const server = await kit.startServer({ mongoUrl: proxy.url(database.name), host, env });
            servers.push(server);
            databases.set(server, database);
            return { server, proxy };
        };
        try {
            await kit.seed(database, SMALL);
            await cases[name]({ start, database });
        } finally {
            await Promise.all(servers.map(server => server.stop('SIGKILL')));
            await Promise.all(proxies.map(proxy => proxy.down()));
            await database.drop();
        }
    }
}

(async () => {
    // เกือบทั้งหมดคือการรอ จึงเดินคู่กันสองแถว
    if (process.argv[2]) await runCases([process.argv[2]]);
    else await Promise.all([runCases(['guard', 'killed', 'asleep', 'cutOff', 'unsaved']), runCases(['databaseGone', 'sameHost', 'laptop']), runCases(['slow', 'full']), runCases(['fullThenSaved'])]);
    check.done();
    process.exit(0);
})().catch(async error => {
    console.error(error.message);
    await kit.stopAll();
    process.exit(1);
});

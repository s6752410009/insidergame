/**
 * ปิด season กับ MongoDB จริงที่สะดุด: ตารางอันดับต้องลงฐานข้อมูลก่อน ถึงจะล้างสถิติใครได้
 *
 * รัน: DATA_TEST_MONGO_URL=mongodb://127.0.0.1:<port> node scripts/smoke-data-season.js [ชื่อเคส]
 */
'use strict';

const path = require('node:path');
const { execFile } = require('node:child_process');
const kit = require('./dataSafetyKit');
const { delay, until, pid } = kit;
const url = kit.testMongoUrl('smoke-data-season');
const check = kit.createChecks('data season');
const SMALL = { players: 12, stats: 12, bans: 0, rooms: 0, wallets: 0, solo: 0, gold: 0, memory: 0 };

/** กดปิด season แบบเดียวกับปุ่มในหน้าแอดมิน */
const RESET = async use => {
    const started = Date.now();
    try {
        const result = await use('managers/seasonManager').runSeasonReset();
        return { archived: result.archived.name, people: result.archived.entries.length, current: result.current.name, resetCount: result.resetCount, ms: Date.now() - started };
    } catch (error) {
        return { error: error.message, ms: Date.now() - started };
    }
};
/** ที่เซิร์ฟเวอร์ถืออยู่ */
const LOOK = use => {
    const seasons = use('managers/seasonManager');
    const stats = use('managers/statsManager');
    const last = seasons.listArchivedSeasons()[0];
    return {
        current: seasons.getCurrentSeason().number,
        closed: seasons.listArchivedSeasons().map(season => season.number),
        champion: seasons.getArchivedSeason(last.number).entries[0].wins,
        games: stats.getAllStats().reduce((sum, stat) => sum + stat.totalGames, 0)
    };
};
/** จบหนึ่งเกม คนแรกชนะ */
const PLAY = (use, ids) => {
    const players = ids.map((playerId, i) => ({ playerId, name: `ผู้เล่น ${i + 1}` }));
    use('managers/statsManager').recordGameEnd('ROOM1', { mode: 'coup', winner: players[0], players, roomName: 'ห้องทดสอบ' });
};
// ผู้เล่น 12 คน เล่นไป 10–21 เกม ชนะ 5–16 เกม · ปิดไปแล้วหนึ่ง season คือ Season 2 (แชมป์ชนะ 8)
const BEFORE = { current: 3, closed: [2], champion: 8, games: 186 };
const AFTER = { current: 4, closed: [3, 2], champion: 16, games: 0 };

async function restart(server, proxy, database, signal) {
    await server.stop(signal);
    const next = await kit.startServer({ mongoUrl: proxy.url(database.name) });
    await next.ready();
    return next;
}

const cases = {
    // เก็บตารางอันดับไม่ลง: ไม่มีอะไรถูกล้าง แอดมินเห็นเหตุผล กดใหม่ได้
    async refused({ server, proxy, database }) {
        proxy.refuse('update', 'seasonarchives');
        const failed = await server.run(RESET);
        check.ok(/ฐานข้อมูล/.test(failed.error) && /ไม่มีสถิติใครถูกล้าง/.test(failed.error), `บอกเหตุผลเป็นภาษาไทย: ${JSON.stringify(failed)}`);
        check.ok(failed.ms < 12000, `ไม่ค้างนาน (${failed.ms} ms)`);
        check.equal(await server.run(LOOK), BEFORE, 'ไม่มีอะไรเปลี่ยนในเซิร์ฟเวอร์');
        proxy.clear();
        const next = await restart(server, proxy, database);
        check.equal(await next.run(LOOK), BEFORE, 'เปิดใหม่ก็ยังเป็น season เดิม สถิติครบ');
        proxy.refuse('update', 'seasonarchives');
        check.ok((await next.run(RESET)).error, 'ล้มเหลวอีกครั้ง');
        proxy.clear();
        const { ms, ...done } = await next.run(RESET);
        check.equal(done, { archived: 'Season 3', people: 12, current: 'Season 4', resetCount: 12 }, 'กดใหม่หลังฐานข้อมูลกลับมาแล้วสำเร็จ');
        check.equal(await next.run(LOOK), AFTER, 'เริ่ม season ใหม่');
        check.equal(await (await restart(next, proxy, database, 'SIGKILL')).run(LOOK), AFTER, 'ไฟดับทันทีหลังสำเร็จ ก็ยังเป็น season ใหม่ครบ');
    },

    // ตารางใหม่ลงฐานข้อมูลไปแล้วแต่สายหลุดก่อนรู้ผล: แอดมินเห็นว่าไม่สำเร็จ ฐานข้อมูลต้องกลับเป็นของเดิมด้วย
    async unsure({ server, proxy, database }) {
        const season = async () => (await database.rows('seasonarchives').findOne({ key: 'seasons' })).payload;
        const lost = proxy.loseAnswer('update', 'seasonarchives');
        const failed = await server.run(RESET);
        check.ok(lost.hits === 1 && /ไม่มีสถิติใครถูกล้าง/.test(failed.error), `บอกว่าไม่สำเร็จ: ${JSON.stringify(failed)}`);
        check.equal((await season()).current.number, 4, 'คำสั่งแรกลงฐานข้อมูลไปแล้วจริง');
        check.equal(await server.run(LOOK), BEFORE, 'ในเซิร์ฟเวอร์ยังเป็นของเดิม');
        await until(async () => (await season()).current.number === 3 && !(await season()).resetPending, 8000, 'ฐานข้อมูลกลับเป็นของเดิม');
        check.equal(await (await restart(server, proxy, database, 'SIGKILL')).run(LOOK), BEFORE, 'เปิดใหม่ก็ยังเป็นของเดิม');
    },

    // ตารางลงแล้วแต่ล้างสถิติไม่ลง แล้วไฟดับ: เปิดใหม่ล้างต่อให้จบ คนที่เล่นใน season ใหม่แล้วไม่ถูกแตะ
    async killed({ server, proxy, database }) {
        proxy.refuse('update', 'playerstats');
        const done = await server.run(RESET);
        check.equal([done.current, done.ms < 14000], ['Season 4', true], `ตารางลงแล้วถือว่าปิดสำเร็จ: ${JSON.stringify(done)}`);
        proxy.clear();
        const stats = database.rows('playerstats');
        await server.stop('SIGKILL');
        check.ok(await stats.countDocuments({ totalGames: { $gt: 0 } }) >= 11, 'ในฐานข้อมูลยังเป็นสถิติเก่าอยู่');
        // คนหนึ่งเล่นใน season ใหม่และแถวของเขาลงไปแล้วก่อนไฟดับ
        await stats.updateOne({ playerId: pid(3) }, { $set: { totalGames: 1, wins: 1, losses: 0, modeStats: { coup: { games: 1, wins: 1, losses: 0 } }, gameHistory: [], lastPlayedAt: new Date(Date.now() + 1000).toISOString() } });
        const next = await kit.startServer({ mongoUrl: proxy.url(database.name) });
        await next.ready();
        check.equal(await next.run(LOOK), { ...AFTER, games: 1 }, 'เปิดใหม่ล้างต่อจนครบ เว้นเกมของ season ใหม่');
        await until(async () => await stats.countDocuments({ totalGames: { $gt: 0 } }) === 1, 8000, 'ฐานข้อมูลก็ถูกล้างครบ');
        await until(async () => !(await database.rows('seasonarchives').findOne({ key: 'seasons' })).payload.resetPending, 8000, 'ล้างครบแล้วเอาป้ายออก');
        // เปิดใหม่อีกครั้งต้องไม่ล้างซ้ำ
        await next.run(PLAY, [pid(5), pid(6)]);
        check.equal(await (await restart(next, proxy, database)).run(LOOK), { ...AFTER, games: 3 }, 'เปิดครั้งต่อไปไม่ล้างซ้ำ');
    },

    // สั่งปิด season จากบรรทัดคำสั่ง: เซิร์ฟเวอร์เปิดอยู่ = ไม่ทำ (เซิร์ฟเวอร์จะเขียนของเก่าทับ) · ดูอย่างเดียว = ไม่แตะข้อมูล
    async script({ server, proxy, database }) {
        const run = (...args) => new Promise(resolve => {
            execFile(process.execPath, [path.join(__dirname, 'reset-season.js'), ...args], {
                cwd: kit.ROOT, env: { ...process.env, MONGO_URL: proxy.url(database.name), GAME_DATA_DIR: kit.DATA_DIR, SERVER_LEASE_HOST: 'script' }
            }, (error, stdout, stderr) => resolve({ code: error ? error.code : 0, output: stdout + stderr }));
        });
        const refused = await run('--confirm');
        check.ok(refused.code === 1 && /เซิร์ฟเวอร์เปิดอยู่/.test(refused.output), `เซิร์ฟเวอร์เปิดอยู่ ไม่ทำ: ${refused.output}`);
        check.equal(await server.run(LOOK), BEFORE, 'ไม่มีอะไรเปลี่ยน');
        await server.stop();
        const dry = await run();
        check.ok(dry.code === 0 && /dry run/.test(dry.output), `ดูอย่างเดียวได้: ${dry.output}`);
        check.equal(await database.rows('playerstats').countDocuments({ totalGames: { $gt: 0 } }), 12, 'ดูอย่างเดียวไม่แตะข้อมูล');
        const done = await run('--confirm');
        check.ok(done.code === 0 && /เริ่ม Season 4 แล้ว/.test(done.output), `ปิดเซิร์ฟเวอร์แล้วทำได้: ${done.output}`);
        const next = await kit.startServer({ mongoUrl: proxy.url(database.name) });
        await next.ready();
        check.equal(await next.run(LOOK), AFTER, 'เปิดเซิร์ฟเวอร์แล้วเป็น season ใหม่');
    },

    // มีเกมจบระหว่างรอฐานข้อมูล: เกมนั้นอยู่ในตารางของ season ที่ปิด ไม่หายไป
    async meanwhile({ server, proxy }) {
        const held = proxy.slowOn('update', 'seasonarchives', 1200);
        const resetting = server.run(RESET);
        await until(() => held.hits === 1, 4000, 'กำลังเก็บตารางอันดับ');
        const second = await server.run(RESET);
        check.ok(/กำลังปิด season อยู่/.test(second.error), `กดซ้อนไม่ได้: ${JSON.stringify(second)}`);
        await server.run(PLAY, [pid(11), pid(0)]);
        check.equal((await resetting).current, 'Season 4', 'ปิดสำเร็จ');
        check.equal(await server.run(LOOK), { ...AFTER, champion: 17 }, 'เกมที่จบระหว่างนั้นอยู่ในตารางที่ปิด');
        check.equal(await server.run(use => use('managers/seasonManager').listArchivedSeasons()[0].totalGames), 188, 'จำนวนเกมรวมด้วย');
    }
};

(async () => {
    const wanted = process.argv[2] ? [process.argv[2]] : Object.keys(cases);
    for (const name of wanted) {
        const database = await kit.openDatabase(url, 'season');
        const proxy = kit.createMongoProxy(url);
        try {
            await kit.seed(database, SMALL);
            await proxy.up();
            const server = await kit.startServer({ mongoUrl: proxy.url(database.name) });
            await server.ready();
            check.equal(await server.run(LOOK), BEFORE, 'ข้อมูลตั้งต้น');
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

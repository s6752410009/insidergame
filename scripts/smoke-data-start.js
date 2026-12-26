/**
 * เปิดเซิร์ฟเวอร์กับ MongoDB จริงที่สะดุด: เว็บต้องเปิดก็ต่อเมื่ออ่านข้อมูลครบแล้วเท่านั้น
 *
 * รัน: DATA_TEST_MONGO_URL=mongodb://127.0.0.1:<port> node scripts/smoke-data-start.js [ชื่อเคส]
 */
'use strict';

const kit = require('./dataSafetyKit');
const { delay, until, pid } = kit;
const url = kit.testMongoUrl('smoke-data-start');
const check = kit.createChecks('data start');

const EXPECTED = { players: 240, bans: 130, stats: 230, rooms: 120, season: 3, archived: 1, walletSum: [2000, 2001, 2150, 2219], solo: 210, gold: [100, 250, 299] };

const cases = {
    // ฐานข้อมูลยังไม่ตอบตอนเปิดเครื่อง
    async unreachable({ proxy, database }) {
        await proxy.reserve();
        const server = await kit.startServer({ mongoUrl: proxy.url(database.name) });
        await until(async () => await server.ping() === 503, 6000, '/ping ตอบ 503 ระหว่างยังไม่มีข้อมูล');
        const ping = await server.get('/ping');
        check.equal(Object.keys(JSON.parse(ping.text)).sort(), ['status', 'timestamp', 'uptime'], '/ping หน้าตาเดิม ไม่มีอะไรเพิ่ม');
        for (const path of ['/', '/rooms', '/static/manifest.json', '/games/insider']) {
            const page = await server.get(path);
            check.equal(page.status, 503, `${path} ยังไม่เปิดให้ใช้ก่อนข้อมูลครบ`);
        }
        const api = await server.get('/api/online');
        check.equal(api.status, 503, 'API ยังไม่เปิด');
        check.equal(JSON.parse(api.text).success, false, 'API ตอบเป็น JSON');
        await delay(1500);
        check.ok(!server.logs().includes('Server started on port'), 'ยังไม่ประกาศว่าเปิดแล้ว');
        await proxy.up();
        await server.ready();
        check.equal(await server.run(kit.COUNT_IN_SERVER), EXPECTED, 'ต่อฐานข้อมูลได้แล้วข้อมูลครบทุกชุด');
        const home = await server.get(`/?playerId=${pid(3)}`);
        check.equal(home.status, 200, 'เปิดหน้าเว็บได้');
        await server.stop();
    },

    // สายหลุดระหว่างอ่านชุดถัดไปของแต่ละรายการ
    async cutMidway({ proxy, database }) {
        await proxy.up();
        const cuts = ['players', 'bannedplayers', 'playerstats', 'roomsnapshots', 'wallets', 'solostats', 'setthigolds']
            .map(collection => [collection, proxy.cutOn('getMore', collection)]);
        cuts.push(['seasonarchives', proxy.cutOn('find', 'seasonarchives')]);
        const server = await kit.startServer({ mongoUrl: proxy.url(database.name) });
        await server.ready();
        cuts.forEach(([collection, rule]) => check.equal(rule.hits, 1, `สายหลุดระหว่างอ่าน ${collection} จริง`));
        check.equal(await server.run(kit.COUNT_IN_SERVER), EXPECTED, 'ทุกรายการถูกอ่านใหม่จนครบก่อนเปิดเว็บ');
        await server.stop();
        const rows = await Promise.all(['players', 'bannedplayers', 'playerstats', 'roomsnapshots', 'wallets', 'solostats', 'setthigolds'].map(name => database.rows(name).countDocuments()));
        check.equal(rows, [240, 130, 230, 120, 220, 210, 200], 'ของในฐานข้อมูลไม่หายและไม่มีแถวแปลกเพิ่ม');
        check.equal((await database.rows('seasonarchives').findOne({ key: 'seasons' })).payload.current.number, 3, 'season เดิมไม่ถูกทับ');
    },

    // ส่วนที่ไม่จำเป็นอ่านไม่ได้: เปิดเว็บได้ แต่ห้ามเขียนของว่างทับ แล้วกลับมาอ่านใหม่เอง
    async niceToHave({ proxy, database }) {
        await proxy.up();
        ['adminmessagethreads', 'worldchatstates', 'contentmemories', 'mysterycases'].forEach(name => proxy.refuse('find', name));
        const server = await kit.startServer({ mongoUrl: proxy.url(database.name), env: { STARTUP_LATER_RETRY_MS: '1500' } });
        await server.ready();
        ['support inbox', 'world chat', 'content memory', 'mystery cases'].forEach(name => {
            check.ok(server.logs().split(`[startup] ${name}: `).length > 4, `ลองอ่าน ${name} สามครั้งก่อนเปิดเว็บ`);
        });
        check.equal(await server.run(kit.COUNT_IN_SERVER), EXPECTED, 'ข้อมูลหลักครบแม้ส่วนเสริมอ่านไม่ได้');
        const sent = await server.run(async (use, id) => {
            const inbox = use('managers/adminMessageManager');
            try { await inbox.appendMessage(id, 'ผู้เล่น 1', 'user', 'ข้อความใหม่'); return 'sent'; } catch (error) { return error.message; }
        }, pid(1));
        await server.run(use => { use('managers/worldChatManager').addMessage({ kind: 'text', playerId: 'x', playerName: 'x', text: 'ใหม่' }); });
        await delay(900);
        const thread = await database.rows('adminmessagethreads').findOne({ playerId: pid(1) });
        check.ok(thread.messages.some(message => message.messageId === 'm1'), 'ข้อความเก่าในกล่องข้อความยังอยู่');
        check.ok(sent === 'sent' ? thread.messages.length === 2 : /[ก-๙]/.test(sent), `ส่งข้อความ: เก็บจริงหรือบอกเป็นภาษาไทยว่ายังส่งไม่ได้ (${sent})`);
        const chat = (await database.rows('worldchatstates').findOne({ key: 'main' })).payload;
        check.ok(chat.messages.length >= 5 && chat.config.extraWords.length === 1, 'แชทโลกและรายการคำเดิมไม่ถูกทับ');
        proxy.clear();
        await until(() => server.run(use => use('managers/adminMessageManager').listThreads().length === 3
            && use('managers/worldChatManager').isReady()), 12000, 'ส่วนเสริมกลับมาเองเมื่ออ่านได้');
        const later = await server.run(async (use, id) => {
            await use('managers/adminMessageManager').appendMessage(id, 'ผู้เล่น 1', 'user', 'ข้อความหลังกลับมา');
            return use('managers/adminMessageManager').getThread(id).messages.map(message => message.body);
        }, pid(1));
        check.ok(later.includes('คำถามที่ 1') && later.includes('ข้อความหลังกลับมา'), 'ข้อความเก่าและใหม่อยู่ในกล่องเดียวกัน');
        const words = await server.run(use => use('managers/worldChatManager').getConfig().extraWords);
        check.equal(words, ['คำต้องห้ามทดสอบ'], 'รายการคำของแชทโลกกลับมาครบ');
        await server.stop();
    },

    // สั่งปิดระหว่างยังโหลดไม่เสร็จ: ปิดทันที ไม่เขียนอะไรเลย
    async stopWhileLoading({ proxy, database }) {
        await proxy.up();
        proxy.refuse('find', 'wallets');
        const server = await kit.startServer({ mongoUrl: proxy.url(database.name) });
        await until(() => /wallets/.test(server.logs()), 10000, 'กำลังลองอ่านกระเป๋าชิปซ้ำ');
        const before = await Promise.all(['players', 'playerstats', 'roomsnapshots', 'wallets', 'seasonarchives'].map(name => proxy.seen('update', name)));
        const result = await server.stop();
        check.ok(result.code === 0 && result.ms < 3000, `ปิดเรียบร้อยใน ${result.ms} ms`);
        const after = await Promise.all(['players', 'playerstats', 'roomsnapshots', 'wallets', 'seasonarchives'].map(name => proxy.seen('update', name)));
        check.equal(after, before, 'ไม่เขียนอะไรจากข้อมูลที่ยังโหลดไม่ครบ');
    },

    // แถวที่ไม่ครบหรือหน้าตาแปลก ต้องไม่ทำให้ทั้งเว็บเปิดไม่ได้
    async oddRows({ proxy, database }) {
        await proxy.up();
        const odd = {
            players: [{ playerId: pid(900) }, { playerId: pid(901), googleSub: 'x', googlePicture: 5, lastSeen: 'เมื่อวาน' }],
            bannedplayers: [{ playerId: pid(902) }, { playerId: pid(903), expiresAt: 'พรุ่งนี้' }],
            playerstats: [{ playerId: pid(904) }, { playerId: pid(905), roleStats: null, winByRole: null, modeStats: { coup: null }, gameHistory: [null, 'x', {}], totalGames: 'สาม' }],
            roomsnapshots: [{ roomId: 'X1' }, { roomId: 'X2', payload: { roomId: 'X2' } }, { roomId: 'X3', payload: { roomId: 'X3', settings: { gameMode: 'coup' }, gameState: {}, rejoinableGamePlayers: [1] } }],
            wallets: [{ playerId: pid(906) }, { playerId: pid(907), balance: 'x', ledger: 'x', pokerEscrow: null }],
            solostats: [{ playerId: pid(908), gameId: 'wordle' }, { playerId: pid(909), gameId: 'เกมที่ไม่มีแล้ว', data: 'x' }],
            setthigolds: [{ playerId: pid(910) }, { playerId: pid(911), gold: 'x', skills: null, loadout: 'x', history: {}, awarded: null }],
            contentmemories: [{ playerId: pid(912) }, { playerId: pid(913), seen: { insider: 'x' } }],
            adminmessagethreads: [{ playerId: pid(914) }]
        };
        for (const [collection, rows] of Object.entries(odd)) await database.rows(collection).insertMany(rows);
        const server = await kit.startServer({ mongoUrl: proxy.url(database.name) });
        await server.ready();
        const count = await server.run(kit.COUNT_IN_SERVER);
        check.equal({ ...count, players: count.players - 2, bans: 130, stats: count.stats - 2, solo: 210 }, EXPECTED, 'แถวปกติอยู่ครบ');
        check.ok(['X2', 'X3'].every(id => server.logs().includes(id)), 'บอกว่าข้ามห้องไหน');
        check.equal((await server.get('/rooms')).status, 200, 'หน้ารวมห้องเปิดได้');
        await server.stop();
        check.equal(await database.rows('roomsnapshots').countDocuments(), 123, 'ห้องที่ข้ามไปยังอยู่ในฐานข้อมูล');
    },

    // โหมดพัฒนา: พอร์ตเปิดทันที หน้าเว็บรอจนโหลดเสร็จ (ไม่ตอบ 503)
    async devFast({ proxy, database }) {
        await proxy.reserve();
        const server = await kit.startServer({ mongoUrl: proxy.url(database.name), env: { INSIDER_DEV_FAST: '1' } });
        await until(() => server.logs().includes('HTTP ready on port'), 8000, 'พอร์ตเปิดก่อนโหลดเสร็จ');
        const early = [server.get('/ping'), server.get(`/?playerId=${pid(3)}`)];
        await delay(700);
        check.ok(!server.logs().includes('Server started on port'), 'ยังโหลดไม่เสร็จ');
        await proxy.up();
        const answers = await Promise.all(early);
        check.equal(answers.map(answer => answer.status), [200, 200], 'คำขอที่มาก่อนได้คำตอบหลังโหลดเสร็จ');
        check.equal(await server.run(kit.COUNT_IN_SERVER), EXPECTED, 'ข้อมูลครบ');
        await server.stop();
    }
};

(async () => {
    const wanted = process.argv[2] ? [process.argv[2]] : Object.keys(cases);
    for (const name of wanted) {
        const database = await kit.openDatabase(url, 'start');
        const proxy = kit.createMongoProxy(url);
        try {
            await kit.seed(database);
            await cases[name]({ proxy, database });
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

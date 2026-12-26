/**
 * ช่วง deploy มีเซิร์ฟเวอร์สองตัวซ้อนกัน (สองโปรเซสจริง + MongoDB จริง):
 * ตัวใหม่รอจนตัวเก่าเซฟครบแล้วค่อยรับช่วง ทุกอย่างที่เพิ่งเกิดบนตัวเก่าอยู่ครบ และหน้าที่เปิดค้างอยู่กลับเข้าเกมเอง
 *
 * รัน: DATA_TEST_MONGO_URL=mongodb://127.0.0.1:<port> node scripts/smoke-data-handover.js [ชื่อเคส]
 */
'use strict';

const kit = require('./dataSafetyKit');
const { io } = require('socket.io-client');
const { randomUUID } = require('node:crypto');
const W = require('../public/js/solo/wordle-logic');
const { answerFor, ANSWERS } = require('../games/solo/wordle')._internal;
const { delay, until, pid } = kit;
const url = kit.testMongoUrl('smoke-data-handover');
const check = kit.createChecks('data handover');
const SMALL = { players: 12, stats: 12, bans: 3, rooms: 3, wallets: 12, solo: 5, gold: 12, memory: 3 };

/** ต่อ socket แล้วบอกว่าได้ต่อหรือถูกปฏิเสธ */
const knock = base => new Promise(resolve => {
    const socket = io(base, { transports: ['websocket'], forceNew: true, reconnection: false, timeout: 3000 });
    socket.once('connect', () => { socket.close(); resolve('ต่อได้'); });
    socket.once('connect_error', () => { socket.close(); resolve('ยังไม่รับ'); });
});

/** เปิดหน้าแรกครั้งแรก แล้วทายคำประจำวันหนึ่งครั้ง เหมือนคนเปิดเว็บจริง */
async function newPlayerGuesses(server) {
    const id = randomUUID();
    const first = await server.get(`/?playerId=${id}`);
    const cookie = first.headers.getSetCookie().map(line => line.split(';')[0]).join('; ');
    const puzzle = W.puzzleNumber(Date.now());
    const guess = ANSWERS.find(word => word !== answerFor(puzzle));
    const reply = await server.get('/api/solo/wordle/guess', { method: 'POST', headers: { cookie, 'content-type': 'application/json' }, body: JSON.stringify({ guess, puzzle }) });
    check.equal([reply.status, JSON.parse(reply.text).success], [200, true], 'ทายคำบนตัวเก่าได้');
    return id;
}

/** ที่เซิร์ฟเวอร์ถืออยู่ เฉพาะเรื่องที่เทสนี้แตะ */
const LOOK = (use, ids) => {
    const room = use('managers/roomManager').getRoom('T1001');
    const stat = use('managers/statsManager').getStats(ids.winner);
    const fresh = use('managers/playerManager').getPlayer(ids.fresh);
    const solo = use('managers/soloStatsManager').getData(ids.guesser, 'wordle');
    return {
        chips: use('managers/walletManager').publicWallet(ids.winner).balance,
        gold: use('managers/setthiGoldManager').publicProfile(ids.winner).gold,
        wins: stat.wins,
        lastGame: stat.gameHistory[0].roomName,
        turn: room.gameState.turnNumber || 0,
        chat: room.chatHistory.map(entry => entry.message),
        fresh: fresh ? fresh.playerName : null,
        guesses: solo && solo.today ? solo.today.guesses.length : 0,
        banned: use('managers/playerManager').isPlayerBanned(ids.banned),
        settings: use('managers/gameSettingsManager').getSettings().security.profanityFilterEnabled,
        newWord: use('managers/gameSettingsManager').getInsiderWordPool().includes('คำที่แอดมินเพิ่งเพิ่ม')
    };
};

const cases = {
    async handover({ start }) {
        const { server: old } = await start('old');
        await old.ready();
        const { server: next, proxy } = await start('next');
        check.equal(await next.standby(), 'standby', 'ตัวใหม่ผ่านการตรวจสุขภาพแล้วแต่ยังไม่รับช่วง');

        // ตัวใหม่ยังไม่รับแขก: ไฟล์ส่งได้ หน้าเว็บรอครู่หนึ่งแล้วบอกว่ากำลังอัปเดต
        const started = Date.now();
        const [page, api, file, seo, socket] = await Promise.all([
            next.get(`/rooms?playerId=${pid(3)}`, { headers: { accept: 'text/html' } }), next.get('/api/online'), next.get('/static/robots.txt'), next.get('/robots.txt'), knock(next.base)
        ]);
        const waited = Date.now() - started;
        check.equal([page.status, page.headers.get('retry-after'), /กำลังอัปเดตเกม/.test(page.text), /http-equiv="refresh"/.test(page.text)], [503, '3', true, true], 'หน้าเว็บบอกว่ากำลังอัปเดตและโหลดใหม่เอง');
        check.equal([api.status, JSON.parse(api.text).retry], [503, true], 'API บอกให้ลองใหม่');
        check.ok(waited > 2500 && waited < 7000, `รอการสลับตัวครู่หนึ่งก่อนตอบ (${waited} ms)`);
        check.equal([file.status, seo.status, socket], [200, 200, 'ยังไม่รับ'], 'ไฟล์ส่งได้ แต่ยังไม่รับสายเกม');

        // คนยังเล่นบนตัวเก่า
        const ids = { winner: pid(1), second: pid(2), fresh: randomUUID(), banned: pid(9) };
        ids.guesser = await newPlayerGuesses(old);
        await old.run(async (use, who) => {
            const players = [who.winner, who.second].map((playerId, i) => ({ playerId, name: `ผู้เล่น ${i + 1}` }));
            use('managers/statsManager').recordGameEnd('T1001', { mode: 'coup', winner: players[0], players, roomName: 'เกมก่อนสลับ' });
            use('managers/walletManager').credit(who.winner, 50, 'test-win');
            use('managers/setthiGoldManager').debugGrant(who.winner, 25, 'test');
            const accounts = use('managers/playerManager');
            await accounts.createOrGetPlayer(who.fresh);
            await accounts.updatePlayerName(who.fresh, 'มาตอนสลับ');
            await accounts.banPlayer(who.banned, 'ผู้เล่น 9', 'ทดสอบ', 'Admin');
            const settings = use('managers/gameSettingsManager');
            settings.updateSettings({ security: { profanityFilterEnabled: true } });
            settings.addWordsToFile(settings.getSettings().insider?.wordFile || 'famille', ['คำที่แอดมินเพิ่งเพิ่ม']);
            settings.reloadInsiderWords();
            // เกมแก้ห้องตรงๆ ไม่ได้สั่งเซฟ
            const room = use('managers/roomManager').getRoom('T1001');
            room.gameState.turnNumber = 7;
            room.chatHistory.push({ playerName: 'ผู้เล่น 1', message: 'ตาที่เจ็ด' });
        }, ids);
        const before = await old.run(LOOK, ids);
        check.equal(before, { chips: 2051, gold: 126, wins: 7, lastGame: 'เกมก่อนสลับ', turn: 7, chat: ['ตาที่เจ็ด'], fresh: 'มาตอนสลับ', guesses: 1, banned: true, settings: true, newWord: true }, 'ของใหม่อยู่บนตัวเก่า');
        check.equal(await next.phase(), 'standby', 'ตัวใหม่ยังรออยู่');
        check.equal(proxy.written(), [], 'ตัวสำรองไม่เขียนอะไรลงฐานข้อมูลเลย');

        // หนึ่งวินาทีสุดท้ายก่อนปิดก็ยังมีชิปเข้า
        await old.run((use, id) => { use('managers/walletManager').credit(id, 5, 'last-second'); }, ids.winner);
        const [stopped] = await Promise.all([old.stop(), next.ready(12000)]);
        check.ok(stopped.code === 0 && stopped.ms < 8000, `ตัวเก่าเซฟแล้วปิดเอง (${JSON.stringify(stopped)})`);
        check.equal(await next.run(LOOK, ids), { ...before, chips: 2056 }, 'ตัวใหม่มีทุกอย่างที่เพิ่งเกิดบนตัวเก่า');
        check.equal([(await next.get(`/rooms?playerId=${pid(3)}`)).status, await knock(next.base)], [200, 'ต่อได้'], 'ตัวใหม่รับผู้เล่นแล้ว');
        await next.run((use, id) => { use('managers/walletManager').credit(id, 100, 'after'); }, ids.winner);
        await until(async () => (await rowsOf(next, 'wallets').findOne({ playerId: ids.winner })).balance === 2156, 4000, 'ตัวใหม่บันทึกได้ตามปกติ');
        check.ok(!/\[FATAL\]/.test(old.logs() + next.logs()), 'ไม่มี error หลุดออกมาระหว่างสลับ');
    },

    // คนที่เล่นค้างอยู่: หลุดแป๊บเดียวแล้วกลับเข้าเกมเดิมเอง · คนที่เข้ามาใหม่ระหว่างนั้นก็เข้าได้
    async clients({ start, door }) {
        const { server: old } = await start('old');
        await old.ready();
        await door.add(old);
        const ids = [pid(1), pid(2)];
        const roomId = await old.run(async (use, people) => {
            const rooms = use('managers/roomManager');
            const room = rooms.createRoom({ name: 'เล่นค้าง', gameMode: 'coup', maxPlayers: 6 }, people[0]);
            rooms.joinRoom(room.roomId, people[1], null);
            use('games/coupEngine').startGame(room);
            room.gameState.phaseEndsAt = Date.now() + 300000;
            return room.roomId;
        }, ids);
        const seats = ids.map(playerId => {
            const seat = { states: [], drops: [] };
            seat.socket = io(door.base, { transports: ['websocket', 'polling'], forceNew: true, reconnection: true, reconnectionAttempts: Infinity });
            // เหมือนที่กระดานจริงทำทุกครั้งที่ต่อติด
            seat.socket.on('connect', () => {
                seat.socket.emit('initPlayer', playerId);
                seat.socket.emit('setRoom', { roomId, playerId });
                seat.socket.emit('coup_requestState', { roomId, playerId });
            });
            seat.socket.on('disconnect', reason => seat.drops.push({ reason, at: Date.now() }));
            seat.socket.on('coupState', state => seat.states.push({ turn: state.turnNumber, at: Date.now() }));
            return seat;
        });
        await until(() => seats.every(seat => seat.states.length), 5000, 'ทั้งสองคนเห็นกระดาน');
        const online = server => server.run((use, id) => use('managers/roomManager').getRoom(id).players.map(player => Boolean(player.socketId)), roomId);
        check.equal(await online(old), [true, true], 'ออนไลน์ทั้งสองคน');

        const { server: next } = await start('next');
        await next.standby();
        await door.add(next);
        await delay(600);
        check.equal(seats.map(seat => seat.drops.length), [0, 0], 'ตัวใหม่พร้อมแล้วคนที่เล่นอยู่ไม่หลุด');
        const late = io(door.base, { transports: ['websocket'], forceNew: true, reconnection: true, reconnectionDelay: 200 });
        await until(() => late.connected, 8000, 'คนที่เข้ามาใหม่ระหว่างรอสลับก็ต่อได้');
        late.close();

        await old.run((use, id) => { use('managers/roomManager').getRoom(id).gameState.turnNumber = 9; }, roomId);
        const cutAt = Date.now();
        const [stopped] = await Promise.all([old.stop(), next.ready(12000)]);
        const openAt = Date.now();
        check.ok(stopped.code === 0 && stopped.ms < 8000, `ตัวเก่าปิดเรียบร้อย (${JSON.stringify(stopped)})`);
        const back = await until(() => { const list = seats.map(seat => seat.states.find(state => state.at > cutAt + 200)); return list.every(Boolean) && list; }, 15000, 'ทั้งสองคนกลับเข้าเกมเอง');
        check.equal(back.map(state => state.turn), [9, 9], 'กลับมาที่ตาเดิม');
        check.equal(await online(next), [true, true], 'ห้องบนตัวใหม่เห็นว่าออนไลน์ทั้งสองคน');
        check.ok(seats.every(seat => seat.drops.length === 1), `หลุดครั้งเดียว: ${JSON.stringify(seats.map(seat => seat.drops))}`);
        console.log(`  เว็บสลับตัวใน ${openAt - cutAt} ms · ผู้เล่นกลับเข้าเกมใน ${Math.max(...back.map(state => state.at)) - cutAt} ms`);
        seats.forEach(seat => seat.socket.close());
    },

    // การซ้อมอ่านซ่อมโหมดของห้องหนึ่ง จึงมีของรอบันทึกทั้งที่ยังไม่ใช่ตัวหลัก: ต้องไม่ไปทับของที่ตัวเก่าเซฟทีหลัง
    async rehearsal({ start, database }) {
        const { server: old } = await start('old');
        await old.ready();
        await database.rows('roomsnapshots').updateOne({ roomId: 'T1002' }, { $set: { 'payload.name': 'คืนล่าหมาป่า', 'payload.settings.gameMode': 'insider' } });
        const { server: next, proxy } = await start('next');
        await next.standby();
        await delay(600);
        await old.run(use => { use('managers/roomManager').getRoom('T1001').gameState.turnNumber = 7; });
        proxy.slowOn('find', 'players', 6500); // อ่านรอบจริงช้า ของที่ค้างจากการซ้อมมีเวลาออกไปก่อน
        await Promise.all([old.stop(), next.ready(15000)]);
        const { payload } = await database.rows('roomsnapshots').findOne({ roomId: 'T1001' });
        check.equal([payload.gameState.turnNumber, await next.run(use => use('managers/roomManager').getRoom('T1001').gameState.turnNumber)], [7, 7], 'ตาล่าสุดบนตัวเก่าอยู่ครบ');
    },

    // ยกเลิก deploy กลางทาง: ตัวใหม่ถูกปิดตอนรอ ตัวเก่าทำงานต่อเหมือนไม่มีอะไรเกิดขึ้น แล้ว deploy ใหม่ได้
    async cancelled({ start, database }) {
        const { server: old } = await start('old');
        await old.ready();
        const { server: next, proxy } = await start('next');
        await next.standby();
        const stopped = await next.stop();
        check.ok(stopped.code === 0 && stopped.ms < 2500, `ตัวสำรองปิดได้ทันที (${JSON.stringify(stopped)})`);
        check.equal(proxy.written(), [], 'ตัวสำรองที่ถูกปิดไม่ได้เขียนอะไร');
        await delay(3500); // ผ่านรอบต่ออายุไปอย่างน้อยหนึ่งรอบ
        await old.run((use, id) => { use('managers/walletManager').credit(id, 50, 'test'); }, pid(1));
        await until(async () => (await rowsOf(old, 'wallets').findOne({ playerId: pid(1) })).balance === 2051, 4000, 'ตัวเก่ายังบันทึกได้');
        check.equal([await old.phase(), (await old.get(`/rooms?playerId=${pid(3)}`)).status], ['active', 200], 'ตัวเก่ายังรับผู้เล่น');
        const { server: again } = await start('again', { STANDBY_PING_MS: '1500' });
        check.equal(await again.standby(), 'standby', 'ลองใหม่ได้');
        // ไม่มีใครปิดตัวเก่าสักที: ตัวสำรองบอกว่าไม่พร้อม ผู้เล่นจะได้ไปหาตัวหลักทุกคน แต่ยังรอรับช่วงอยู่
        await until(async () => await again.ping() === 503, 4000, 'เป็นตัวสำรองนานเกินไป /ping ต้องบอกว่าไม่พร้อม');
        await until(() => /รอมานานแล้ว.*old/.test(again.logs()), 4000, 'บันทึกบอกว่าตัวไหนถือหน้าที่อยู่');
        check.equal(await again.phase(), 'standby', 'ยังรอเป็นตัวสำรองต่อ');
        // ลบไปหมดระหว่างที่รอ: ของที่อ่านไว้ตอนซ้อมต้องไม่กลับมา
        await Promise.all(['setthigolds', 'solostats'].map(name => database.rows(name).deleteMany({})));
        await Promise.all([old.stop(), again.ready(12000)]);
        check.equal(await again.run((use, id) => use('managers/walletManager').publicWallet(id).balance, pid(1)), 2051, 'รอบใหม่รับช่วงต่อได้ครบ');
        await delay(500);
        check.equal(await Promise.all(['setthigolds', 'solostats'].map(name => database.rows(name).countDocuments())), [0, 0], 'ของที่ถูกลบไม่กลับมา');
    }
};

const databases = new Map();
const rowsOf = (server, collection) => databases.get(server).rows(collection);

(async () => {
    const wanted = process.argv[2] ? [process.argv[2]] : Object.keys(cases);
    for (const name of wanted) {
        const database = await kit.openDatabase(url, 'handover');
        const door = await kit.createFrontDoor();
        const proxies = [];
        // แต่ละตัวมีสายไปฐานข้อมูลของตัวเอง
        const start = async (host, env) => {
            const proxy = kit.createMongoProxy(url);
            proxies.push(proxy);
            await proxy.up();
            const server = await kit.startServer({ mongoUrl: proxy.url(database.name), host, env });
            databases.set(server, database);
            return { server, proxy };
        };
        try {
            await kit.seed(database, SMALL);
            await cases[name]({ start, database, door });
        } finally {
            await kit.stopAll();
            door.close();
            await Promise.all(proxies.map(proxy => proxy.down()));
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

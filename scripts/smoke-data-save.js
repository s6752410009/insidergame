/**
 * บันทึกข้อมูลเมื่อ MongoDB จริงสะดุด: หน้าเว็บไม่รอการบันทึก และทุกอย่างลงฐานข้อมูลครบเมื่อฐานข้อมูลกลับมา
 *
 * รัน: DATA_TEST_MONGO_URL=mongodb://127.0.0.1:<port> node scripts/smoke-data-save.js [ชื่อเคส]
 */
'use strict';

const { randomUUID } = require('node:crypto');
const kit = require('./dataSafetyKit');
const { delay, until, pid } = kit;
const url = kit.testMongoUrl('smoke-data-save');
const check = kit.createChecks('data save');

const PAGES = ['/', '/rooms', '/profile', '/settings', '/solo', '/support', '/api/online'];
const PASSWORD = `test-${randomUUID()}`;
const SMALL = { players: 12, stats: 12, bans: 3, rooms: 0, wallets: 12, solo: 5, gold: 12, memory: 3 };

/** เปิดทุกหน้าในฐานะผู้เล่นคนหนึ่ง คืนหน้าที่ช้าที่สุด */
async function openPages(server, playerId) {
    let slowest = { ms: 0 };
    for (const path of PAGES) {
        const started = performance.now();
        const status = await server.get(`${path}?playerId=${playerId}`, { timeout: 3000 }).then(page => page.status, error => error.name);
        const ms = performance.now() - started;
        check.equal([path, status], [path, 200], 'หน้าเว็บเปิดได้แม้บันทึกไม่ได้');
        if (ms > slowest.ms) slowest = { path, ms };
    }
    return slowest;
}

/** การ์ดสุขภาพในหน้าแอดมิน: บรรทัด "บันทึกข้อมูล" กับคำเตือนเรื่องเดียวกัน (ถ้ามี) */
async function healthCard(server) {
    const login = await fetch(`${server.base}/admin/login`, { method: 'POST', redirect: 'manual', body: new URLSearchParams({ password: PASSWORD }) });
    const cookie = login.headers.getSetCookie().map(value => value.split(';')[0]).join('; ');
    return async () => {
        const card = JSON.parse((await server.get('/admin/api/health', { headers: { cookie } })).text);
        return { saves: card.facts.find(fact => fact.id === 'saves').value, problem: card.problems.find(problem => problem.id === 'saves')?.detail };
    };
}

/** ในเซิร์ฟเวอร์: จบหนึ่งเกม คนแรกชนะ ได้ชิป 50 กับเหรียญทอง 25 */
const PLAY = (use, ids) => {
    const players = ids.map((playerId, i) => ({ playerId, name: `ผู้เล่น ${i + 1}` }));
    use('managers/statsManager').recordGameEnd('ROOM1', { mode: 'coup', winner: players[0], players, roomName: 'ห้องทดสอบ' });
    use('managers/walletManager').credit(ids[0], 50, 'test-win');
    use('managers/setthiGoldManager').debugGrant(ids[0], 25, 'test');
};

const cases = {
    // ฐานข้อมูลหายไปหลังเปิดเว็บแล้ว: คนเดิมยังเปิดได้ทุกหน้าเร็วเท่าเดิม
    async pages({ server, proxy }) {
        await openPages(server, pid(3));
        await proxy.down();
        const refused = await openPages(server, pid(3));
        check.ok(refused.ms < 1000, `ฐานข้อมูลดับ ทุกหน้าต้องไม่รอการบันทึก (ช้าสุด ${refused.path} ${Math.round(refused.ms)} ms)`);
        await proxy.up();
        await until(() => server.run(use => use('managers/database').isDBConnected()), 15000, 'ต่อฐานข้อมูลกลับมา');
        proxy.silent(true);
        const silent = await openPages(server, pid(4));
        check.ok(silent.ms < 1000, `ฐานข้อมูลเงียบ ทุกหน้าต้องไม่รอการบันทึก (ช้าสุด ${silent.path} ${Math.round(silent.ms)} ms)`);
        proxy.silent(false);
        check.ok(!/Unhandled Promise Rejection/.test(server.logs()), 'บันทึกไม่ลงแล้วไม่มี error หลุดออกมา');
    },

    // คนเดียวเปิดหลายหน้าติดกัน ไม่เขียน "เข้าล่าสุด" ทุกหน้า แต่ค่าล่าสุดลงฐานข้อมูลตอนปิดเครื่อง
    async lastSeen({ server, proxy, database }) {
        const before = proxy.seen('update', 'players');
        for (let i = 0; i < 6; i += 1) await openPages(server, pid(5));
        const seenAt = Date.now();
        await delay(600);
        check.ok(proxy.seen('update', 'players') - before <= 1, `เปิด ${6 * PAGES.length} หน้า เขียนไม่เกินหนึ่งครั้ง (เขียน ${proxy.seen('update', 'players') - before})`);
        await server.stop();
        const row = await database.rows('players').findOne({ playerId: pid(5) });
        check.ok(Math.abs(row.lastSeen - seenAt) < 5000, 'ปิดเครื่องแล้วเวลาเข้าล่าสุดถูกบันทึก');
    },

    // บัญชีใหม่ เปลี่ยนชื่อ แบน ลบ ระหว่างฐานข้อมูลดับ → ลงครบเองเมื่อกลับมา
    async accounts({ server, proxy, database }) {
        await proxy.down();
        const made = await server.run(async (use, ids) => {
            const players = use('managers/playerManager');
            const started = Date.now();
            const fresh = await players.createOrGetPlayer(ids.fresh);
            await players.updatePlayerName(ids.fresh, 'คนใหม่ตอนดับ');
            await players.updatePlayerAvatar(ids.known, '🐯');
            await players.linkGoogleAccount(ids.known, 'sub-known', 'known@example.test', 'https://lh3.googleusercontent.com/a/known=s96-c');
            await players.unlinkGoogleAccount(ids.google);
            await players.setSiteAdmin(ids.known, true);
            await players.deletePlayer(ids.gone);
            await players.createOrGetPlayer(ids.brief);
            await players.deletePlayer(ids.brief);
            await players.banPlayer(ids.known, 'คนเดิม', 'ทดสอบแบน', 'Admin', 2);
            await players.unbanPlayer(ids.unban);
            return { ms: Date.now() - started, code: players.getRecoveryCode(ids.fresh), createdAt: fresh.createdAt, pending: use('managers/database').isDBConnected() };
        }, { fresh: pid(900), known: pid(6), google: pid(1), gone: pid(7), brief: pid(901), unban: pid(5001) }).catch(error => ({ error: error.message }));
        check.equal(made.error, undefined, 'ฐานข้อมูลดับแล้วยังสร้าง/แก้บัญชีได้');
        check.ok(made.ms < 500, `ไม่รอฐานข้อมูล (${made.ms} ms)`);
        await delay(2500);
        await proxy.up();
        const players = database.rows('players');
        const fresh = await until(() => players.findOne({ playerId: pid(900) }), 15000, 'บัญชีที่สร้างตอนฐานข้อมูลดับถูกบันทึกเองเมื่อกลับมา');
        check.equal([fresh.playerName, fresh.recoveryCode, fresh.createdAt.toISOString()], ['คนใหม่ตอนดับ', made.code, made.createdAt], 'บันทึกทั้งแถว: ชื่อ รหัสกู้บัญชี วันที่สร้าง');
        check.ok(fresh.color && fresh.avatar && fresh.lastSeen, 'ช่องอื่นมาด้วย');
        const known = await until(async () => { const row = await players.findOne({ playerId: pid(6) }); return row.avatar === '🐯' && row; }, 5000, 'การแก้โปรไฟล์ถูกบันทึก');
        check.equal([known.isSiteAdmin, known.googleSub, known.googleEmail, known.playerName], [true, 'sub-known', 'known@example.test', 'ผู้เล่น 6'], 'ช่องที่แก้และช่องเดิมอยู่ครบ');
        const google = await players.findOne({ playerId: pid(1) });
        check.equal([google.googleSub, google.googleEmail, google.googlePicture, google.useGooglePhoto], [undefined, undefined, undefined, false], 'ยกเลิกการผูก Google แล้วไม่มีร่องรอยเหลือ');
        check.ok(/^ABCD-EFGH-/.test(google.recoveryCode), 'รหัสกู้บัญชีเดิมยังอยู่');
        check.equal(await players.countDocuments({ playerId: { $in: [pid(7), pid(901)] } }), 0, 'บัญชีที่ลบไม่กลับมา');
        const bans = database.rows('bannedplayers');
        const ban = await until(() => bans.findOne({ playerId: pid(6) }), 5000, 'การแบนถูกบันทึก');
        check.equal([ban.reason, ban.durationHours, ban.isPermanent, ban.expiresAt - ban.bannedAt], ['ทดสอบแบน', 2, false, 7200000], 'รายละเอียดการแบนครบ');
        check.equal(await bans.countDocuments({ playerId: pid(5001) }), 0, 'การปลดแบนถูกบันทึก');
        check.equal(await players.countDocuments(), 12, 'จำนวนบัญชีตรง (12 เดิม + 1 ใหม่ − 1 ลบ)');
    },

    // กล่องข้อความ: เปิดอ่านไม่รอการบันทึก · ส่งไม่ลงต้องบอกว่าไม่สำเร็จ และส่งใหม่แล้วได้ข้อความเดียว
    async support({ server, proxy, database }) {
        const send = body => server.run(async (use, id, text) => {
            const started = Date.now();
            const result = await use('managers/adminMessageManager').appendMessage(id, 'ผู้เล่น 1', 'user', text).then(() => 'sent', () => 'failed');
            return { result, ms: Date.now() - started };
        }, pid(1), body);
        await server.run((use, id) => use('managers/adminMessageManager').appendMessage(id, 'ผู้เล่น 1', 'admin', 'ตอบแล้ว').then(() => null), pid(1));
        await proxy.down();
        const read = await server.run(async (use, id) => {
            const started = Date.now();
            const thread = await use('managers/adminMessageManager').markRead(id, 'user').catch(error => ({ error: error.message }));
            return { ms: Date.now() - started, bodies: (thread.messages || []).map(message => message.body), unread: thread.unreadForUser };
        }, pid(1));
        check.equal([read.bodies, read.unread], [['คำถามที่ 1', 'ตอบแล้ว'], 0], 'เปิดอ่านได้ครบแม้ฐานข้อมูลดับ');
        check.ok(read.ms < 500, `ไม่รอการบันทึกว่าอ่านแล้ว (${read.ms} ms)`);
        const failed = await send('ยังไม่ถึง');
        check.ok(failed.result === 'failed' && failed.ms < 7000, `เก็บไม่ได้ = บอกว่าส่งไม่สำเร็จ ไม่ปล่อยให้รอนาน (${failed.result} ${failed.ms} ms)`);
        await proxy.up();
        await until(async () => (await send('ถึงแล้ว')).result === 'sent', 15000, 'ฐานข้อมูลกลับมาแล้วส่งได้');
        const stored = await until(async () => { const row = await database.rows('adminmessagethreads').findOne({ playerId: pid(1) }); return row.messages.length >= 3 && row; }, 5000, 'ข้อความถูกบันทึก');
        check.equal(stored.messages.map(message => message.body), ['คำถามที่ 1', 'ตอบแล้ว', 'ถึงแล้ว'], 'ไม่มีข้อความซ้ำหรือข้อความที่เคยบอกว่าส่งไม่สำเร็จ');
        check.ok(stored.messages[1].readAt, 'สถานะอ่านแล้วตามมาบันทึกทีหลัง');
    },

    // แถวหายไปจากฐานข้อมูล / มีแถวที่บันทึกไม่ได้หนึ่งแถว / ปิดเครื่องทันทีที่ฐานข้อมูลกลับมา
    async stubborn({ server, proxy, database }) {
        const players = database.rows('players');
        await players.deleteOne({ playerId: pid(8) });
        await server.run(async (use, ids) => {
            const manager = use('managers/playerManager');
            manager.getPlayer(ids.broken).createdAt = 'ไม่ใช่วันที่';
            await Promise.all([manager.updatePlayerName(ids.broken, 'แถวเสีย'), manager.updatePlayerName(ids.missing, 'กลับมาทั้งแถว'), manager.updatePlayerName(ids.fine, 'แถวดี')]);
        }, { broken: pid(2), missing: pid(8), fine: pid(9) });
        const back = await until(() => players.findOne({ playerId: pid(8) }), 5000, 'แถวที่หายไปถูกเขียนกลับทั้งแถว');
        check.equal([back.playerName, back.color, back.recoveryCode.slice(0, 10)], ['กลับมาทั้งแถว', '#2ecc71', 'ABCD-EFGH-'], 'ครบทุกช่อง');
        check.equal((await until(async () => { const row = await players.findOne({ playerId: pid(9) }); return row.playerName === 'แถวดี' && row; }, 5000, 'แถวอื่นไม่ติดไปด้วย')).playerName, 'แถวดี', 'แถวที่บันทึกไม่ได้ไม่กั้นแถวอื่น');
        await proxy.down();
        await server.run((use, id) => use('managers/playerManager').createOrGetPlayer(id).then(() => null), pid(950)).catch(() => {});
        await delay(1200);
        await proxy.up();
        await server.stop();
        check.ok(await players.findOne({ playerId: pid(950) }), 'สั่งปิดก่อนถึงรอบลองใหม่ บัญชีใหม่ก็ยังถูกบันทึก');
    },

    // แถวที่แปลงไม่ได้อยู่ชุดเดียวกับแถวดี ตอนฐานข้อมูลดับ: แถวดียังไม่ลง ต้องไม่ถูกนับว่าลงแล้ว
    async mixed({ server, proxy, database }) {
        await proxy.down();
        await server.run(async (use, ids) => {
            const manager = use('managers/playerManager');
            manager.getPlayer(ids.broken).createdAt = 'ไม่ใช่วันที่';
            await Promise.all([manager.updatePlayerName(ids.broken, 'แถวเสีย'), manager.updatePlayerName(ids.fine, 'แถวดี')]);
        }, { broken: pid(2), fine: pid(9) });
        await until(() => server.logs().includes('[save] players:'), 9000, 'ลองเขียนแล้วไม่ลง');
        check.ok(await server.run(use => use('managers/saveQueue').unsavedRows()) >= 1, 'แถวดียังนับว่าค้างอยู่ (0 = ปิดเครื่องได้ทั้งที่ยังไม่ลง)');
        await proxy.up();
        const row = await until(async () => { const found = await database.rows('players').findOne({ playerId: pid(9) }); return found.playerName === 'แถวดี' && found; }, 15000, 'แถวดีลงเองเมื่อฐานข้อมูลกลับมา');
        check.equal(row.playerName, 'แถวดี', 'แถวดีลงครบ');
    },

    // เกมจบ ชิป เหรียญ และของอื่นๆ ที่เขียนไม่ลง → ลงเองเมื่อฐานข้อมูลกลับมา โดยไม่ต้องมีอะไรเปลี่ยนอีก
    async numbers({ server, proxy, database }) {
        ['playerstats', 'wallets', 'setthigolds', 'contentmemories', 'solostats'].forEach(name => proxy.refuse('update', name));
        proxy.refuse('findAndModify', 'worldchatstates');
        const health = await healthCard(server);
        check.equal((await health()).saves, 'ผ่านหมด', 'ยังไม่มีอะไรค้าง');
        await server.run(PLAY, [pid(1), pid(2), pid(3)]);
        await server.run((use, id) => {
            use('managers/soloStatsManager').setData(id, 'wordle', { played: 77 });
            use('managers/contentMemory').remember('insider', 'คำใหม่', [id]);
            use('managers/worldChatManager').addMessage({ kind: 'text', playerId: id, playerName: 'ผู้เล่น 1', text: 'พูดตอนดับ' });
        }, pid(1));
        await delay(2000);
        const before = await Promise.all(['playerstats', 'wallets', 'setthigolds'].map(name => database.rows(name).findOne({ playerId: pid(1) })));
        check.equal([before[0].totalGames, before[1].balance, before[2].gold], [11, 2001, 101], 'การเขียนรอบแรกไม่ลงจริง');
        const waiting = await until(async () => { const card = await health(); return card.problem && card; }, 5000, 'หน้าแอดมินเตือนว่ามีของที่ยังไม่ลง');
        check.equal([waiting.saves, waiting.problem.match(/ยังไม่ได้เก็บ: ([^·]+) ·/)[1].split(', ').sort()],
            ['ยังไม่ผ่าน 6 อย่าง', ['ชิป', 'สถิติ', 'เกมเล่นคนเดียว', 'เหรียญเศรษฐี', 'แชทโลก', 'โจทย์ที่เคยเจอ'].sort()], 'การ์ดสุขภาพบอกว่าอะไรยังไม่ลง');
        proxy.clear();
        const stats = await until(async () => { const row = await database.rows('playerstats').findOne({ playerId: pid(1) }); return row.totalGames === 12 && row; }, 14000, 'ผลเกมถูกบันทึกเองเมื่อฐานข้อมูลกลับมา');
        check.equal([stats.wins, stats.modeStats.coup.wins, stats.gameHistory.length, stats.gameHistory[0].roomId], [7, 1, 4, 'ROOM1'], 'สถิติครบทั้งแถว');
        const wallet = await until(async () => { const row = await database.rows('wallets').findOne({ playerId: pid(1) }); return row.balance === 2051 && row; }, 14000, 'ชิปถูกบันทึกเองเมื่อฐานข้อมูลกลับมา');
        check.equal(wallet.ledger[0].reason, 'test-win', 'รายการเดินชิปมาด้วย');
        await until(async () => (await database.rows('setthigolds').findOne({ playerId: pid(1) })).gold === 126, 14000, 'เหรียญทองถูกบันทึกเองเมื่อฐานข้อมูลกลับมา');
        await until(async () => (await database.rows('worldchatstates').findOne({ key: 'main' })).payload.messages.some(message => message.text === 'พูดตอนดับ'), 14000, 'แชทโลกถูกบันทึกเองเมื่อฐานข้อมูลกลับมา');
        await until(async () => ((await database.rows('contentmemories').findOne({ playerId: pid(1) })).seen.insider || []).length === 2, 14000, 'โจทย์ที่เคยเจอถูกบันทึกเองเมื่อฐานข้อมูลกลับมา');
        await until(async () => (await database.rows('solostats').findOne({ playerId: pid(1), gameId: 'wordle' })).data.played === 77, 14000, 'เกมเล่นคนเดียวถูกบันทึกเองเมื่อฐานข้อมูลกลับมา');
        await until(async () => { const card = await health(); return card.saves === 'ผ่านหมด' && !card.problem; }, 5000, 'ลงครบแล้ว คำเตือนหายเอง');
        check.ok(true, 'ครบทุกอย่าง');
    },

    // การเขียนรอบแรกค้างกลางทาง ระหว่างนั้นค่าเปลี่ยนอีก: ค่าสุดท้ายในฐานข้อมูลต้องเป็นค่าล่าสุด
    async order({ server, proxy, database }) {
        const held = ['wallets', 'playerstats', 'setthigolds'].map(name => proxy.slowOn('update', name, 1500));
        await server.run(PLAY, [pid(1), pid(2), pid(3)]);
        await until(() => held.every(rule => rule.hits === 1), 5000, 'การเขียนรอบแรกค้างอยู่');
        await server.run(PLAY, [pid(1), pid(2), pid(3)]);
        await delay(2600);
        const rows = await Promise.all(['playerstats', 'wallets', 'setthigolds'].map(name => database.rows(name).findOne({ playerId: pid(1) })));
        check.equal([rows[0].totalGames, rows[1].balance, rows[2].gold], [13, 2101, 151], 'ค่าเก่าไม่ลงทับค่าใหม่');
    },

    // เกมจบตอนฐานข้อมูลดับ แล้วสั่งปิดเครื่องทันทีที่กลับมา
    async stop({ server, proxy, database }) {
        await proxy.down();
        await server.run(PLAY, [pid(1), pid(2), pid(3)]);
        await delay(1000);
        await proxy.up();
        // เกมเล่นคนเดียวที่เพิ่งขยับ ยังไม่ถึงรอบเขียน
        await server.run((use, id) => { use('managers/soloStatsManager').setData(id, 'wordle', { played: 77 }); }, pid(1));
        const result = await server.stop();
        const rows = await Promise.all(['playerstats', 'wallets', 'setthigolds', 'solostats'].map(name => database.rows(name).findOne({ playerId: pid(1) })));
        check.equal([rows[0].totalGames, rows[1].balance, rows[2].gold, rows[3].data.played], [12, 2051, 126, 77], `ปิดเครื่องแล้วผลเกม ชิป เหรียญ เกมเล่นคนเดียว อยู่ครบ (ปิดใน ${result.ms} ms)`);
    },

    // ห้องหนึ่งใหญ่เกิน อีกห้องแปลงไม่ได้ อีกห้องมีชื่อช่องที่ฐานข้อมูลไม่รับ: ห้องอื่นยังถูกเก็บ ลบห้องได้ ปิดแล้วเปิดใหม่ห้องกลับมา
    async rooms({ server, proxy, database }) {
        const room = id => database.rows('roomsnapshots').findOne({ roomId: id });
        const ids = await server.run((use, people) => people.map((id, i) => use('managers/roomManager').createRoom({ name: `ห้อง ${i}`, gameMode: 'drawguess', maxPlayers: 6 }, id).roomId), [1, 2, 3, 4, 5].map(pid));
        await until(async () => await database.rows('roomsnapshots').countDocuments() === 5, 5000, 'ห้องใหม่ถูกเก็บ');
        const [big, loop, key, fine, closed] = ids;
        await server.run((use, list) => {
            const rooms = use('managers/roomManager');
            const [bigRoom, loopRoom, keyRoom, fineRoom] = list.map(id => rooms.getRoom(id));
            bigRoom.gameState.note = 'ก'.repeat(6 * 1024 * 1024);
            loopRoom.gameState.self = loopRoom.gameState;
            keyRoom.gameState.votes = { 'a\0b': 1 };
            fineRoom.drawguessUsedWords = ['แมว', 'บ้าน'];
            rooms.forceCloseRoom(list[4]);
        }, ids);
        await until(async () => ((await room(fine)).payload.drawguessUsedWords || []).length === 2, 4000, 'ห้องปกติถูกเก็บแม้มีห้องที่เก็บไม่ได้');
        check.equal(await room(closed), null, 'ห้องที่ปิดถูกลบ');
        check.equal((await Promise.all([big, loop, key].map(room))).map(row => row.payload.gameState.note || row.payload.gameState.votes || 'ของรอบก่อน'), ['ของรอบก่อน', 'ของรอบก่อน', 'ของรอบก่อน'], 'ห้องที่เก็บไม่ได้ยังมีของรอบก่อน');
        await delay(4000);
        const lines = id => server.logs().split('\n').filter(line => line.includes(`ห้อง ${id} (`)).length;
        check.equal([big, loop, key].map(lines), [1, 1, 1], `บอกในบันทึกห้องละครั้ง: ${server.logs().slice(-1500)}`);
        check.ok(server.logs().includes(`ห้อง ${big} (18.9 MB)`), 'บอกขนาดห้องที่ใหญ่เกิน');
        // ฐานข้อมูลสะดุดหนึ่งรอบระหว่างห้องขยับ แล้วไม่มีอะไรขยับอีก
        proxy.cutOn('update', 'roomsnapshots');
        await server.run((use, id) => { const rooms = use('managers/roomManager'); rooms.getRoom(id).gameState.note = 'ขยับตอนสะดุด'; rooms.schedulePersistRooms(); }, fine);
        await until(async () => (await room(fine)).payload.gameState.note === 'ขยับตอนสะดุด', 6000, 'เก็บห้องไม่ลงแล้วลองใหม่เอง');
        await server.run((use, id) => { use('managers/roomManager').getRoom(id).gameState.note = 'ก่อนปิดเครื่อง'; }, fine);
        const result = await server.stop();
        check.ok(result.ms < 8000, `ปิดเครื่องไม่ติดเพราะห้องที่เก็บไม่ได้ (${result.ms} ms)`);
        const next = await kit.startServer({ mongoUrl: proxy.url(database.name) });
        await next.ready();
        const back = await next.run((use, id) => { const found = use('managers/roomManager').getRoom(id); return [use('managers/roomManager').getRoomCount(), found.gameState.note, found.drawguessUsedWords]; }, fine);
        check.equal(back, [4, 'ก่อนปิดเครื่อง', ['แมว', 'บ้าน']], 'เปิดใหม่แล้วห้องกลับมาครบ รวมคำที่ใช้ไปแล้ว');
    }
};

(async () => {
    const wanted = process.argv[2] ? [process.argv[2]] : Object.keys(cases);
    for (const name of wanted) {
        const database = await kit.openDatabase(url, 'save');
        const proxy = kit.createMongoProxy(url);
        try {
            await kit.seed(database, SMALL);
            await proxy.up();
            const server = await kit.startServer({ mongoUrl: proxy.url(database.name), env: { ADMIN_PASSWORD: PASSWORD, HEALTH_CHECK_MS: '300' } });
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

/**
 * ห้องที่โค้ดเกมพังทุกครั้งที่แตะ ต้องไม่หยุดงานประจำของห้องอื่น:
 * เดินเกมที่หมดเวลาต่อ · เอาคนที่หลุดนานออก · รายชื่อห้อง · เก็บห้องร้าง (โหมดไฟล์ ไม่ต้องมี MongoDB)
 */
'use strict';

const fs = require('node:fs');
const path = require('node:path');
const kit = require('./dataSafetyKit');
const { io } = require('socket.io-client');
const { delay, until, pid } = kit;
const check = kit.createChecks('broken room');

(async () => {
    const server = await kit.startServer({ env: { ROOM_SWEEP_INTERVAL_MS: '700', SMOKE_FAST_CLEANUP: '1', IN_GAME_OFFLINE_HOLD_MS: '600000' } });
    await server.ready();
    const sockets = await Promise.all([0, 1, 2, 3].map(() => new Promise(resolve => {
        const socket = io(server.base, { transports: ['websocket'], forceNew: true });
        socket.once('connect', () => resolve(socket));
    })));
    const lists = [];
    sockets[3].on('roomListUpdate', list => lists.push(list.map(room => room.name)));

    const ids = await server.run(async (use, people, socketIds) => {
        const players = use('managers/playerManager');
        const rooms = use('managers/roomManager');
        const coup = use('games/coupEngine');
        for (const id of people) await players.createOrGetPlayer(id);
        const open = (name, host, guest, online = [true, false]) => {
            const room = rooms.createRoom({ name, gameMode: 'coup', maxPlayers: 6 }, people[host]);
            rooms.joinRoom(room.roomId, people[guest], null);
            [host, guest].forEach((who, i) => { if (online[i]) rooms.updatePlayerSocketId(room.roomId, people[who], socketIds[who]); });
            return room;
        };
        const broken = (state, field) => Object.defineProperty(state, field, { get() { throw new Error(`ห้องนี้พังที่ ${field}`); } });
        // ห้องที่พังถูกสร้างก่อน = งานประจำเจอก่อนเสมอ
        const statusRoom = open('พังทั้งห้อง', 0, 4);
        broken(statusRoom.gameState, 'status');
        const clockRoom = open('พังตอนเดินเกม', 1, 5);
        coup.startGame(clockRoom);
        broken(clockRoom.gameState, 'phaseEndsAt');
        const fine = open('เล่นอยู่', 2, 6);
        coup.startGame(fine);
        fine.gameState.phaseEndsAt = Date.now() - 1000;
        const waiting = open('รอเริ่ม', 3, 7);
        return { status: statusRoom.roomId, clock: clockRoom.roomId, fine: fine.roomId, waiting: waiting.roomId, turn: fine.gameState.turnNumber };
    }, Array.from({ length: 8 }, (_, i) => pid(i + 1)), sockets.map(socket => socket.id));

    await until(() => server.run((use, { fine, turn }) => use('managers/roomManager').getRoom(fine).gameState.turnNumber > turn, ids), 5000, 'ห้องอื่นที่หมดเวลาตาเดินต่อ');
    check.ok(true, 'เดินเกมของห้องอื่นต่อ');
    await until(() => server.run((use, { waiting }) => use('managers/roomManager').getRoom(waiting).players.length === 1, ids), 8000, 'คนที่หลุดนานออกจากห้องอื่น');
    await until(() => lists.length && lists[lists.length - 1], 3000, 'ส่งรายชื่อห้องใหม่ให้หน้ารวมห้อง');
    check.equal(lists[lists.length - 1], ['พังตอนเดินเกม', 'เล่นอยู่', 'รอเริ่ม'], 'รายชื่อห้องยังมา ขาดแค่ห้องที่อ่านไม่ได้');
    check.equal((await server.get('/rooms')).status, 200, 'หน้ารวมห้องเปิดได้');

    // คนสุดท้ายของห้องอื่นหลุดไป → ห้องร้างยังถูกเก็บ
    sockets[3].disconnect();
    await until(() => server.run((use, { waiting }) => !use('managers/roomManager').getRoom(waiting), ids), 9000, 'เก็บห้องร้าง');
    check.ok(true, 'เก็บห้องร้างได้');

    // พังซ้ำทุกนาที: บอกครั้งเดียว ไม่ใช่ทุกรอบ (เลื่อนนาฬิกาไปอีก 40 วินาทีให้พ้นช่วงกันซ้ำของ error ทั่วไป)
    await server.run(() => { const real = Date.now; Date.now = () => real() + 40000; });
    await delay(2200);
    const told = server.logs().split('\n').filter(line => line.includes('ห้องนี้พังที่') && /^\[(ห้อง|recover|sweep)\]/.test(line));
    check.equal(told.length, new Set(told).size, `บอกจุดละครั้ง ไม่ใช่ทุกรอบ:\n${told.join('\n')}`);
    check.equal(told.filter(line => line.includes(ids.clock)).length, 1, 'ห้องที่พังตอนเดินเกมบอกครั้งเดียว');
    check.ok(!/\[FATAL\]/.test(server.logs()), 'ไม่มี error หลุดออกนอกห้อง');
    sockets.forEach(socket => socket.close());
    const stopped = await server.stop();
    check.ok(stopped.ms < 8000, `ปิดเครื่องได้ตามปกติ (${stopped.ms} ms)`);
    const adminLog = fs.readFileSync(path.join(kit.DATA_DIR, 'serverLogs.ndjson'), 'utf8').split('\n').filter(line => line.includes(ids.clock) && line.includes('game_error'));
    check.equal(adminLog.length, 1, 'แท็บ Logs ของแอดมินก็มีครั้งเดียว');
    check.done();
    process.exit(0);
})().catch(async error => {
    console.error(error.message);
    await kit.stopAll();
    process.exit(1);
});

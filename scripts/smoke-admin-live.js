'use strict';
// แถบ "ตอนนี้" และ "ทีละรอบ" กับห้องที่เล่นจริง: เปิดห้อง → เริ่มเกม → หัวห้องสั่งจบ · เกมเดี่ยวนับจากหน้าที่เปิดอยู่
// เกมที่ใช้ /m เปลี่ยนเกม (ทดสอบ) มีแถวให้ดูแต่ไม่เข้ายอด
//   node scripts/smoke-admin-live.js   (เซิร์ฟเวอร์ชั่วคราว ข้อมูลชั่วคราว ไม่แตะของจริง)
require('./isolateTestData');
const assert = require('node:assert/strict');
const net = require('node:net');
const path = require('node:path');
const { spawn } = require('node:child_process');
const { randomUUID } = require('node:crypto');
const { io } = require('socket.io-client');

const PASS = 'live-' + randomUUID();
let server, base, logs = '', checks = 0;
const sockets = [];
const same = (actual, expected, label) => { assert.deepEqual(actual, expected, label); checks++; };
const ok = (value, label) => { assert.ok(value, label); checks++; };
const delay = ms => new Promise(resolve => setTimeout(resolve, ms));
async function until(read, label, ms = 12000) {
    const end = Date.now() + ms;
    while (Date.now() < end) { const value = await read(); if (value) return value; await delay(60); }
    throw new Error('timeout: ' + label + '\n' + logs.slice(-1200));
}
const ack = (socket, event, data = {}) => new Promise((resolve, reject) =>
    socket.timeout(8000).emit(event, data, (error, answer) => (error ? reject(new Error('no answer: ' + event)) : resolve(answer))));
async function client(query) {
    const socket = io(base, { transports: ['websocket'], forceNew: true, reconnection: false, query });
    sockets.push(socket);
    await new Promise(resolve => socket.once('connect', resolve));
    const id = randomUUID();
    socket.emit('initPlayer', id);
    await delay(60);
    return { id, socket };
}
(async () => {
    const port = await new Promise(resolve => { const probe = net.createServer(); probe.listen(0, '127.0.0.1', () => { const free = probe.address().port; probe.close(() => resolve(free)); }); });
    base = 'http://127.0.0.1:' + port;
    server = spawn(process.execPath, ['app.js'], { cwd: path.join(__dirname, '..'), stdio: ['ignore', 'pipe', 'pipe'],
        env: { ...process.env, PORT: String(port), NODE_ENV: 'test', MONGO_URL: '', MONGODB_URI: '', ADMIN_PASSWORD: PASS, ALLOW_LEGACY_SOCKET_IDENTITY: '1', INSIDER_DEV_FAST: '0' } });
    server.stdout.on('data', chunk => { logs += chunk; });
    server.stderr.on('data', chunk => { logs += chunk; });
    await until(() => logs.includes('[activity archive] ready ('), 'server and history', 30000);
    const login = await fetch(base + '/admin/login', { method: 'POST', redirect: 'manual', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ password: PASS }) });
    const cookie = login.headers.getSetCookie().map(value => value.split(';')[0]).join('; ');
    const ask = async (route, query = '') => {
        const response = await fetch(`${base}/admin/api/plays${route}?${query}`, { headers: { cookie } });
        assert.deepEqual([response.status, response.headers.get('cache-control')], [200, 'no-store'], `plays${route} answers`);
        return response.json();
    };

    const empty = await ask('/live');
    same([empty.playing, empty.rooms], [0, []], 'nobody is playing on an empty server');

    // ห้องรอ: เห็นว่ามีคน แต่ยังไม่นับว่ากำลังเล่น
    const host = await client(), friend = await client();
    const { roomId } = await ack(host.socket, 'createRoom', { playerId: host.id, name: 'ห้องทดสอบสด', gameMode: 'liardice', maxPlayers: 4 });
    ok(roomId, 'room created');
    ok((await ack(friend.socket, 'joinRoom', { roomId, playerId: friend.id })).success, 'a friend joins');
    for (const person of [host, friend]) person.socket.emit('setRoom', { roomId, playerId: person.id });
    const waiting = await until(async () => { const live = await ask('/live'); return live.rooms[0]?.people.length === 2 && live; }, 'both people are seen in the room');
    same([waiting.playing, waiting.rooms.length, waiting.rooms[0].room, waiting.rooms[0].status === 'playing'], [0, 1, 'ห้องทดสอบสด', false], 'a waiting room is shown but nobody is playing yet');
    same((await ask('', 'period=range')).totals.rounds, 0, 'opening a room is not a round');

    // เริ่มเล่น
    const started = await ack(host.socket, 'startGameFromLobby', { roomId });
    ok(started.success, 'the game starts: ' + started.error);
    for (const person of [host, friend]) person.socket.emit('setRoom', { roomId, playerId: person.id });
    const live = await until(async () => { const now = await ask('/live'); return now.playing === 2 && now; }, 'two people are playing');
    same([live.rooms[0].mode, live.rooms[0].status, live.rooms[0].people.map(person => person.playerId).sort()], ['liardice', 'playing', [host.id, friend.id].sort()], 'the strip says which game and who');
    ok(live.rooms[0].people.every(person => person.playerName) && live.rooms[0].icon && live.rooms[0].name, 'with names, a picture and the name of the game');
    ok(!/recovery|socketId|google/i.test(JSON.stringify(live)), 'nothing private is sent');
    const today = await until(async () => { const plays = await ask('', 'period=range&fresh=1'); return plays.totals.rounds === 1 && plays; }, 'the new round is counted at once');
    same([today.totals.people, today.games[0].mode], [2, 'liardice'], 'today counts two people in one round');
    const running = (await ask('/rounds', 'period=range&fresh=1')).rounds;
    same(running.map(round => [round.mode, round.state, round.room, round.players.length]), [['liardice', 'playing', 'ห้องทดสอบสด', 2]], 'the round is marked as being played');

    // เกมเดี่ยวไม่มีห้อง: นับจากหน้าที่เปิดอยู่
    const alone = await client({ solo: 'wordle' });
    const solo = await until(async () => { const now = await ask('/live'); return now.rooms.find(room => room.mode === 'solo_wordle') && now; }, 'a solo player is seen');
    const card = solo.rooms.find(room => room.mode === 'solo_wordle');
    same([solo.playing, solo.online, card.roomId, card.people.map(person => person.playerId)], [3, 3, null, [alone.id]], 'solo players count as playing');
    await client({ solo: 'no-such-game' });
    same((await ask('/live')).playing, 3, 'an unknown solo game is ignored');
    alone.socket.disconnect();
    await until(async () => (await ask('/live')).playing === 2, 'closing the page ends the visit');

    // หัวห้องสั่งจบกลางเกม
    const ended = await ack(host.socket, 'endTableSession', { roomId, playerId: host.id });
    ok(ended.success, 'the host ends the game: ' + ended.error);
    const stopped = await until(async () => { const list = (await ask('/rounds', 'period=range&fresh=1')).rounds; return list[0]?.state === 'stopped' && list; }, 'the round is marked unfinished');
    same([stopped.length, stopped[0].result], [1, 'หัวห้องสั่งจบเกม'], 'still one line, now with the reason');

    // เกมทดสอบในห้องเดียวกันสองเกมติด: เกมแรกเล่นจนจบ เกมที่สองหัวห้องสั่งจบ
    const tester = await client(), mate = await client();
    const lab = (await ack(tester.socket, 'createRoom', { playerId: tester.id, name: 'ห้องลองของ', gameMode: 'setthi', maxPlayers: 4 })).roomId;
    ok((await ack(mate.socket, 'joinRoom', { roomId: lab, playerId: mate.id })).success, 'a second room for trying things out');
    const sit = () => { for (const person of [tester, mate]) person.socket.emit('setRoom', { roomId: lab, playerId: person.id }); };
    const playing = async () => (await ask('/live')).rooms.some(room => room.roomId === lab && room.status === 'playing');
    const lines = async () => (await ask('/rounds', 'period=range&fresh=1')).rounds.filter(round => round.roomId === lab);
    const before = (await ask('', 'period=range&fresh=1')).totals;
    const games = [
        ['startGameFromLobby', () => ack(tester.socket, 'setthi_end', {}), 'done'],
        ['endgame_rematch', () => ack(tester.socket, 'endTableSession', { roomId: lab, playerId: tester.id }), 'stopped'],
    ];
    for (const [index, [begin, finish, state]] of games.entries()) {
        sit();
        ok((await ack(tester.socket, begin, { roomId: lab })).success, `test game ${index + 1} starts`);
        sit();
        await until(playing, `test game ${index + 1} is running`);
        ok((await ack(tester.socket, 'setthi_debug_mint', { amount: 1000 })).success, 'the host uses /m to change the game');
        ok((await finish()).success, `test game ${index + 1} ends`);
        const shown = await until(async () => { const list = await lines(); return list.length === index + 1 && list[0].state === state && list; }, `test game ${index + 1} has its line`);
        ok(shown.every(round => round.test), 'its line is marked as a test');
        same((await ask('', 'period=range&fresh=1')).totals, before, `test game ${index + 1} (${state}) adds nobody and no round`);
    }
    console.log(`Admin live strip: ${checks} checks passed`);
})().catch(error => { console.error(error); process.exitCode = 1; }).finally(async () => {
    sockets.forEach(socket => socket.disconnect());
    if (server && server.exitCode === null) await new Promise(resolve => {
        const timer = setTimeout(() => { server.kill('SIGKILL'); resolve(); }, 6000);
        server.once('exit', () => { clearTimeout(timer); resolve(); });
        server.kill('SIGTERM');
    });
});

/**
 * เปลี่ยนเกมในห้องเดิม (changeRoomGame)
 *   1. ห้อง/คน/รหัสผ่านเดิม · ชื่อที่ระบบตั้งเปลี่ยนตามเกม ชื่อที่ตั้งเองไม่แตะ · ไม่เด้งกลับเกมเดิม
 *   2. คนที่ไม่ใช่หัวห้อง / เกมกำลังเล่น / เกมที่ไม่มี / คนเกินที่นั่ง = ปฏิเสธพร้อมเหตุผล
 *   3. เปลี่ยนไปได้ทุกเกม แล้วเริ่มเกมนั้นได้จริงโดยบอทเดิมยังนั่งอยู่
 * รัน: ALLOW_LEGACY_SOCKET_IDENTITY=1 node scripts/smoke-change-game.js
 */
require('./isolateTestData');
const path = require('path');
const { spawn } = require('child_process');
const { randomUUID } = require('crypto');
const { io } = require('socket.io-client');
const { getAvailableGameModes } = require('../games/engineRegistry');

const delay = ms => new Promise(r => setTimeout(r, ms));
let checks = 0;
function assert(cond, msg) { checks += 1; if (!cond) throw new Error(msg); }
const freePort = () => new Promise(resolve => {
    const srv = require('net').createServer();
    srv.listen(0, '127.0.0.1', () => { const { port } = srv.address(); srv.close(() => resolve(port)); });
});
function boot(port) {
    const child = spawn(process.execPath, [path.join(__dirname, '..', 'app.js')], {
        cwd: path.join(__dirname, '..'), env: { ...process.env, PORT: String(port) }, stdio: ['ignore', 'pipe', 'pipe']
    });
    let logs = '';
    return new Promise((resolve, reject) => {
        const timer = setTimeout(() => { child.kill('SIGKILL'); reject(new Error('server timeout\n' + logs.slice(-600))); }, 30000);
        child.stdout.on('data', c => { logs += c; if (logs.includes(`Server started on port ${port}`)) { clearTimeout(timer); resolve(child); } });
        child.stderr.on('data', c => { logs += c; });
    });
}
async function join(base, roomId, password) {
    const s = io(base, { transports: ['websocket'], forceNew: true, reconnection: false });
    await new Promise((resolve, reject) => { s.once('connect', resolve); s.once('connect_error', reject); });
    s.pid = randomUUID();
    s.on('roomUpdate', payload => { s.room = payload; });
    s.ask = (event, payload) => s.timeout(15000).emitWithAck(event, payload);
    s.emit('initPlayer', s.pid);
    await delay(150);
    if (roomId) {
        const res = await s.ask('joinRoom', { roomId, playerId: s.pid, password });
        assert(res?.success, 'join failed: ' + res?.error);
        s.emit('setRoom', { roomId, playerId: s.pid });
        await delay(150);
    }
    return s;
}
async function createRoom(s, options) {
    const res = await s.ask('createRoom', { playerId: s.pid, maxPlayers: 8, ...options });
    assert(res?.success, 'create failed: ' + res?.error);
    const roomId = res.roomId || res.room?.roomId;
    s.emit('setRoom', { roomId, playerId: s.pid });
    await delay(200);
    return roomId;
}

async function main() {
    const port = await freePort();
    const server = await boot(port);
    const base = `http://127.0.0.1:${port}`;
    const sockets = [];
    const open = async (...args) => { const s = await join(base, ...args); sockets.push(s); return s; };
    const lobby = (roomId, pid) => fetch(`${base}/room/${roomId}?playerId=${pid}`, { redirect: 'manual' });
    try {
        const host = await open();
        const roomId = await createRoom(host, { name: 'คืนล่าหมาป่า', gameMode: 'werewolf', locked: true, password: '1234' });
        const friend = await open(roomId, '1234');

        const denied = await friend.ask('changeRoomGame', { gameMode: 'insider' });
        assert(!denied.success && /หัวห้อง/.test(denied.error), 'non-host must be refused');
        for (const gameMode of ['nope', '__proto__', null, { a: 1 }]) assert(!(await host.ask('changeRoomGame', { gameMode })).success, 'unknown game must be refused');
        assert(!(await host.ask('changeRoomGame')).success, 'missing payload must be refused');

        assert((await host.ask('changeRoomGame', { gameMode: 'insider' })).success, 'host can change');
        await delay(200);
        for (const s of [host, friend]) {
            assert(s.room.roomId === roomId && s.room.gameMode === 'insider', 'everyone is told about the new game in the same room');
            assert(s.room.players.length === 2 && s.room.admin === host.pid, 'players and host stay');
            assert(s.room.locked && !('password' in s.room.settings), 'lock stays, and the password is not sent around');
            assert(s.room.roomName === 'เกมจับคนแอบรู้คำ', 'automatic room name follows the game: ' + s.room.roomName);
        }
        assert((await host.ask('getRoomSecrets')).password === '1234', 'the password stays the same');
        await host.timeout(15000).emitWithAck('getRoomList'); // เดิมจุดนี้ "ซ่อม" โหมดตามชื่อห้อง
        host.emit('requestRoomUpdate', { roomId });
        await delay(200);
        assert(host.room.gameMode === 'insider', 'must not flip back to the old game');
        const html = await (await lobby(roomId, friend.pid)).text();
        assert(/data-game-mode="insider"/.test(html), 'lobby page renders the new game');

        await host.ask('updateRoom', { name: 'แก๊งวันศุกร์' });
        assert((await host.ask('changeRoomGame', { gameMode: 'pokdeng' })).success, 'change again');
        await delay(150);
        assert(host.room.roomName === 'แก๊งวันศุกร์', 'custom room name is kept');
        console.log('ok - same room, people, lock; names; permissions');

        const crowd = await open();
        const crowdRoom = await createRoom(crowd, { gameMode: 'insider', name: 'คนเยอะ' });
        for (let i = 0; i < 4; i += 1) await open(crowdRoom);
        const full = await crowd.ask('changeRoomGame', { gameMode: 'slave' });
        assert(!full.success && /ไม่เกิน 4 คน/.test(full.error), 'too many people must be refused: ' + JSON.stringify(full));
        assert((await crowd.ask('undercover_addBots', { roomId: crowdRoom, count: 1 })).success === false, 'refused change leaves the old game in place');
        console.log('ok - refuses a game that is too small');

        // ทุกเกม: เริ่มจากเกมอื่น + บอท → เปลี่ยน → เริ่มได้จริง
        const modes = getAvailableGameModes();
        const failures = [];
        const tryMode = async mode => {
            const s = await open();
            const from = mode.id === 'undercover' ? 'insider' : 'undercover';
            const id = await createRoom(s, { gameMode: from });
            const bots = await s.ask(from + '_addBots', { roomId: id, count: 5 });
            assert(bots?.success, mode.id + ': add bots failed ' + bots?.error);
            const res = await s.ask('changeRoomGame', { gameMode: mode.id });
            assert(res.success, mode.id + ': change failed ' + res.error);
            await delay(200);
            assert(s.room.gameMode === mode.id, mode.id + ': payload');
            assert(s.room.players.length === Math.min(6, mode.maxPlayers), mode.id + ': bots stay up to the seat limit, got ' + s.room.players.length);
            assert(s.room.players.some(p => p.playerId === s.pid), mode.id + ': host keeps the seat');
            assert((await lobby(id, s.pid)).status === 200, mode.id + ': lobby page opens');
            if (mode.id === 'codenames') {
                await s.ask('codenames_shuffleTeams', { roomId: id }).catch(() => {});
            }
            const started = new Promise(resolve => { s.once('gameStarting', () => resolve(true)); setTimeout(() => resolve(false), 12000); });
            const start = await s.ask('startGameFromLobby', { roomId: id });
            assert(start.success, mode.id + ': start refused ' + start.error);
            const during = await s.ask('changeRoomGame', { gameMode: from });
            assert(!during.success, mode.id + ': must refuse during the countdown');
            assert(await started, mode.id + ': game did not start');
            await delay(300);
            const playing = await s.ask('changeRoomGame', { gameMode: from });
            assert(!playing.success && /กำลังเล่น/.test(playing.error), mode.id + ': must refuse while playing');
        };
        for (let i = 0; i < modes.length; i += 6) {
            await Promise.all(modes.slice(i, i + 6).map(mode => tryMode(mode).catch(error => failures.push(error.message))));
        }
        assert(!failures.length, failures.join('\n'));
        console.log(`ok - changed into and started ${modes.length} games`);
        console.log(`✅ change game: ${checks} checks`);
    } finally {
        sockets.forEach(s => s.close());
        server.kill('SIGKILL');
    }
}
main().then(() => process.exit(0)).catch(error => { console.error('❌', error.message); process.exit(1); });

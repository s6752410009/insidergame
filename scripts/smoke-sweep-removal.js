/**
 * ระบบเก็บกวาดห้อง (runRoomCleanupSweep) ลบคนที่ offline นาน → ต้องแจ้ง engine ให้รู้ว่าคนนั้นออกแล้ว
 *
 * จำลองเหตุบน production (ห้องสลาฟค้าง): เล่นสลาฟ 2 คน + บอท 2 ตัว คนหนึ่งปิดจอไป
 * แล้วเซิร์ฟเวอร์รีสตาร์ต (timer ตัดคนหลุดหาย เหลือ sweep เป็นทางเดียวที่ลบคน)
 * ต้องได้: sweep ลบคนนั้น, engine ทำเครื่องหมายออก, เกมจบแบบ "มีคนออก" (ไม่นับสถิติ),
 * คนที่ยังอยู่ได้ state ใหม่, และไม่มี error ใน log เซิร์ฟเวอร์ทุกรอบ sweep
 *
 * รัน: npm run smoke:sweep:removal
 */
require('./isolateTestData');
const path = require('path');
const { spawn } = require('child_process');
const { randomUUID } = require('crypto');
const { io } = require('socket.io-client');

const delay = ms => new Promise(r => setTimeout(r, ms));
let checks = 0;
function assert(c, m) { if (!c) throw new Error(m); checks += 1; }

const HOLD_MS = 4000;
const SWEEP_MS = 1500;

async function getPort() {
    return new Promise(res => {
        const s = require('net').createServer();
        s.listen(0, '127.0.0.1', () => { const { port } = s.address(); s.close(() => res(port)); });
    });
}
function bootServer(port, extraEnv) {
    const child = spawn(process.execPath, [path.join(__dirname, '..', 'app.js')], {
        cwd: path.join(__dirname, '..'),
        env: { ...process.env, PORT: String(port), ALLOW_LEGACY_SOCKET_IDENTITY: '1', ...extraEnv },
        stdio: ['ignore', 'pipe', 'pipe']
    });
    let logs = '';
    child.getLogs = () => logs;
    return new Promise((res, rej) => {
        const t = setTimeout(() => { child.kill('SIGKILL'); rej(new Error('server timeout\n' + logs.slice(-800))); }, 60000);
        child.stdout.on('data', c => { logs += c; if (String(c).includes(`Server started on port ${port}`)) { clearTimeout(t); res(child); } });
        child.stderr.on('data', c => { logs += c; });
    });
}
function stopServer(child) {
    return new Promise(res => { child.once('exit', res); child.kill('SIGTERM'); });
}
function ack(s, e, p) {
    return new Promise(r => { const t = setTimeout(() => r({ __timeout: true }), 15000); s.emit(e, p, x => { clearTimeout(t); r(x); }); });
}
function conn(base) {
    return new Promise(r => { const s = io(base, { transports: ['websocket'], forceNew: true, reconnection: false }); s.once('connect', () => r(s)); });
}
async function waitFor(fn, ms, label) {
    const end = Date.now() + ms;
    while (Date.now() < end) { if (fn()) return; await delay(100); }
    throw new Error('timeout: ' + label);
}

async function main() {
    const port = await getPort();
    const base = `http://127.0.0.1:${port}`;
    // รอบแรก: กันที่นั่งยาว (ไม่มีใครถูกลบระหว่างตั้งโต๊ะ)
    let server = await bootServer(port, { IN_GAME_OFFLINE_HOLD_MS: '600000', ROOM_SWEEP_INTERVAL_MS: '600000' });
    const hostId = randomUUID();
    const goneId = randomUUID();
    let roomId;
    try {
        const host = await conn(base); host.emit('initPlayer', hostId);
        const gone = await conn(base); gone.emit('initPlayer', goneId);
        await delay(300);
        const created = await ack(host, 'createRoom', { playerId: hostId, name: 'sweep-removal', gameMode: 'slave', maxPlayers: 4 });
        assert(created?.success, 'สร้างห้องสลาฟไม่ได้ ' + JSON.stringify(created));
        roomId = created.roomId;
        host.emit('setRoom', { roomId, playerId: hostId });
        assert((await ack(gone, 'joinRoom', { roomId, playerId: goneId }))?.success, 'คนที่สอง join ไม่ได้');
        gone.emit('setRoom', { roomId, playerId: goneId });
        await delay(400);
        assert((await ack(host, 'slave_addBots', { roomId, count: 2 }))?.added === 2, 'เติมบอท 2 ตัวไม่ได้');
        assert((await ack(host, 'startGameFromLobby', { roomId }))?.success, 'เริ่มเกมสลาฟไม่ได้');
        let started = null;
        host.on('slaveState', s => { started = s; });
        host.emit('slave_requestState', { roomId });
        await waitFor(() => started && started.status === 'playing', 10000, 'เกมสลาฟเริ่มจริง');
        assert(started.seats.length === 4 && started.seats.some(s => s.playerId === goneId), 'มี 4 ที่นั่ง รวมคนที่จะหายไป');

        // คนที่สองปิดจอ แล้วหายไปนานเกินที่กันที่นั่งไว้
        gone.disconnect();
        await delay(HOLD_MS + 2000);
        host.disconnect();
    } finally {
        await stopServer(server);
    }

    // รีสตาร์ต: timer ตัดคนหลุดหายไปแล้ว เหลือ sweep เป็นทางเดียวที่ลบคน
    server = await bootServer(port, { SMOKE_FAST_CLEANUP: '1', IN_GAME_OFFLINE_HOLD_MS: String(HOLD_MS), ROOM_SWEEP_INTERVAL_MS: String(SWEEP_MS) });
    try {
        const host = await conn(base);
        const states = [];
        host.on('slaveState', s => states.push(s));
        host.emit('initPlayer', hostId);
        host.emit('setRoom', { roomId, playerId: hostId });
        host.emit('slave_requestState', { roomId });
        await waitFor(() => /ลบ .* ออกจากห้องเพราะ offline นานเกินกำหนด|\[Cleanup\]/.test(server.getLogs()) || states.some(s => s.status === 'slave_finished'),
            20000, 'sweep ลบคนที่หายไป');
        await waitFor(() => states.some(s => s.status === 'slave_finished'), 10000, 'เกมจบหลัง sweep ลบคน (ได้ ' + (states.at(-1)?.status) + ')');
        const last = states.filter(s => s.status === 'slave_finished').at(-1);
        assert(last.phase === 'finished', 'เกมไปที่ phase finished');
        assert(last.resultRecorded === false && last.ranked === false, 'เกมที่จบเพราะมีคนออกไม่นับสถิติ/อันดับ');
        assert((last.history || []).some(line => line.includes('ออกจากห้อง')), 'ประวัติบอกว่ามีคนออกจากห้อง');

        // ให้ sweep วิ่งต่ออีกหลายรอบ ต้องไม่มี error (เดิม throw ทุกรอบ)
        await delay(SWEEP_MS * 4);
        const logs = server.getLogs();
        assert(!/uncaughtException|คุณไม่ได้อยู่ในห้องนี้/.test(logs), 'log เซิร์ฟเวอร์มี error หลัง sweep:\n' + logs.split('\n').filter(l => /uncaught|FATAL|ไม่ได้อยู่ในห้อง/.test(l)).slice(0, 5).join('\n'));
        assert(!/force-resolve failed/.test(logs), 'sweep ต้องไม่ล้มที่ force-resolve');
        host.disconnect();
        console.log(`SWEEP_REMOVAL OK (${checks} checks) · restart → sweep ลบคน offline → engine รู้ → เกมจบสะอาด ไม่มี error`);
    } catch (error) {
        console.error('❌', error.message);
        console.error(server.getLogs().split('\n').slice(-40).join('\n'));
        process.exitCode = 1;
    } finally {
        server.kill('SIGKILL');
    }
}
main().catch(e => { console.error('❌', e.message); process.exit(1); });

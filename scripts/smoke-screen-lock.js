/**
 * จำลอง "ดูคำแล้วปิดจอ" ทั้งวง: ทุกคนหลุด socket พร้อมกันกลางเกม แล้วกลับมาเปิดจอ
 * ต้องได้: ยังอยู่ในห้องเดิม เกมยังเดินต่อ (ไม่โดนเตะ ไม่โดนรีเซ็ตกลับห้องรอ)
 *
 * ใช้ SMOKE_FAST_CLEANUP=1 (ย่อ grace ทุกตัวเหลือ ≤2.5 วิ) + ROOM_SWEEP_INTERVAL_MS สั้น
 * เพื่อจำลองการปิดจอนานกว่า grace ของจริงในเวลาไม่กี่วินาที
 *
 * รัน: npm run smoke:screenlock
 */
require('./isolateTestData');
const path = require('path');
const { spawn } = require('child_process');
const { randomUUID } = require('crypto');
const { io } = require('socket.io-client');

const delay = ms => new Promise(r => setTimeout(r, ms));
let checks = 0;
function assert(c, m) { if (!c) throw new Error(m); checks += 1; }

const LOCK_MS = Number(process.env.SCREENLOCK_MS) || 16000;

async function getPort() {
    return new Promise(res => {
        const s = require('net').createServer();
        s.listen(0, '127.0.0.1', () => { const { port } = s.address(); s.close(() => res(port)); });
    });
}
function bootServer(port) {
    const child = spawn(process.execPath, [path.join(__dirname, '..', 'app.js')], {
        cwd: path.join(__dirname, '..'),
        env: {
            ...process.env,
            PORT: String(port),
            SMOKE_FAST_CLEANUP: '1',
            ALLOW_LEGACY_SOCKET_IDENTITY: '1',
            ROOM_SWEEP_INTERVAL_MS: '2000',
            UNDERCOVER_REVEAL_MS: '600000',
            UNDERCOVER_CLUE_MS: '600000',
            SPYFALL_REVEAL_PHASE_MS: '600000'
        },
        stdio: ['ignore', 'pipe', 'pipe']
    });
    let logs = '';
    return new Promise((res, rej) => {
        const t = setTimeout(() => { child.kill('SIGKILL'); rej(new Error('server timeout\n' + logs.slice(-800))); }, 60000);
        child.stdout.on('data', c => { logs += c; if (String(c).includes(`Server started on port ${port}`)) { clearTimeout(t); res(child); } });
        child.stderr.on('data', c => { logs += c; });
        child.getLogs = () => logs;
    });
}
function ack(s, e, p) {
    return new Promise(r => { const t = setTimeout(() => r({ __timeout: true }), 15000); s.emit(e, p, x => { clearTimeout(t); r(x); }); });
}
function conn(base) {
    return new Promise(r => { const s = io(base, { transports: ['websocket'], forceNew: true, reconnection: false }); s.once('connect', () => r(s)); });
}

async function runMode(base, mode, stateEvent, requestEvent) {
    const players = [];
    for (let i = 0; i < 4; i += 1) {
        const socket = await conn(base);
        const id = randomUUID();
        socket.emit('initPlayer', id);
        players.push({ socket, id });
    }
    const created = await ack(players[0].socket, 'createRoom', { playerId: players[0].id, name: 'lock-' + mode, gameMode: mode, maxPlayers: 10 });
    assert(created?.success, mode + ': สร้างห้องไม่ได้ ' + JSON.stringify(created));
    const roomId = created.roomId;
    players[0].socket.emit('setRoom', { roomId, playerId: players[0].id });
    for (const p of players.slice(1)) {
        assert((await ack(p.socket, 'joinRoom', { roomId, playerId: p.id }))?.success, mode + ': join ไม่ได้');
        p.socket.emit('setRoom', { roomId, playerId: p.id });
    }
    await delay(600);
    const started = await ack(players[0].socket, 'startGameFromLobby', { roomId });
    assert(started?.success, mode + ': เริ่มเกมไม่ได้ ' + JSON.stringify(started));
    // หน้ากระดานเปิดแล้วขอ state เหมือนของจริง — รอจนทุกคนอยู่ในเกมจริงก่อนปิดจอ
    const live = players.map(() => null);
    let lastStep = -1;
    players.forEach((p, i) => {
        p.socket.on(stateEvent, s => { live[i] = s && s.phase; if (s && typeof s.step === 'number') lastStep = Math.max(lastStep, s.step); });
        p.socket.emit('setRoom', { roomId, playerId: p.id });
        p.socket.emit(requestEvent, { roomId, playerId: p.id });
    });
    const until = Date.now() + 15000;
    while (Date.now() < until && !live.every(ph => ph && !['lobby', 'waiting', 'finished'].includes(ph))) {
        await delay(200);
        players.forEach(p => p.socket.emit(requestEvent, { roomId, playerId: p.id }));
    }
    assert(live.every(ph => ph && !['lobby', 'waiting', 'finished'].includes(ph)), mode + ': เกมไม่เริ่มจริง ' + JSON.stringify(live));
    const stepBefore = lastStep;

    // ปิดจอทั้งวง
    players.forEach(p => p.socket.disconnect());
    await delay(LOCK_MS);

    // เปิดจอกลับมา
    const back = [];
    for (const p of players) {
        const socket = await conn(base);
        const seen = { state: null, kicked: false, lobby: false };
        socket.on(stateEvent, s => { seen.state = s; });
        socket.on('kickedFromRoom', () => { seen.kicked = true; });
        socket.on('redirectToLobby', () => { seen.lobby = true; });
        socket.emit('initPlayer', p.id);
        socket.emit('setRoom', { roomId, playerId: p.id });
        socket.emit(requestEvent, { roomId, playerId: p.id });
        back.push({ socket, seen, id: p.id });
    }
    await delay(1500);
    back.forEach((b, i) => {
        assert(!b.seen.kicked, `${mode}: คน ${i + 1} โดนเตะหลังเปิดจอ`);
        assert(!b.seen.lobby, `${mode}: คน ${i + 1} โดนส่งกลับห้องรอ (เกมถูกรีเซ็ต)`);
        assert(b.seen.state && b.seen.state.phase && !['lobby', 'waiting', 'finished'].includes(b.seen.state.phase),
            `${mode}: คน ${i + 1} ไม่ได้ state เกมที่ยังเล่นอยู่ (ได้ ${b.seen.state && b.seen.state.phase})`);
    });
    // เฟสเดิมหรือเดินหน้าไปแล้ว (step ไม่ถอยหลัง = ไม่ถูกรีเซ็ต)
    if (stepBefore >= 0) back.forEach((b, i) => assert(typeof b.seen.state.step === 'number' && b.seen.state.step >= stepBefore, `${mode}: คน ${i + 1} step ถอยหลัง ${b.seen.state.step} < ${stepBefore}`));
    const seats = (back[0].seen.state.players || []).length;
    assert(seats === 4, `${mode}: ผู้เล่นในเกมเหลือ ${seats}/4`);
    back.forEach(b => b.socket.disconnect());
    console.log(`  ✓ ${mode}: ปิดจอ ${Math.round(LOCK_MS / 1000)} วิทั้งวง แล้วกลับมาเล่นต่อได้`);
}

async function main() {
    const port = await getPort();
    const server = await bootServer(port);
    const base = `http://127.0.0.1:${port}`;
    try {
        await runMode(base, 'undercover', 'undercoverState', 'undercover_requestState');
        await runMode(base, 'spyfall', 'spyfallState', 'spyfall_requestState');
        await runMode(base, 'mystery', 'mystery_state', 'mystery_requestState');
        await runMode(base, 'hilo', 'dice_state', 'dice_requestState');
        await runMode(base, 'fishprawncrab', 'dice_state', 'dice_requestState');
        await runMode(base, 'dummy', 'dummy_state', 'dummy_requestState');
        await runMode(base, 'liardice', 'liardice_state', 'liardice_requestState');
        console.log(`SCREEN_LOCK OK (${checks} checks)`);
    } catch (error) {
        console.error('❌', error.message);
        console.error(server.getLogs().split('\n').slice(-60).join('\n'));
        process.exitCode = 1;
    } finally {
        server.kill('SIGKILL');
    }
}
main();

// ระดับ engine: เล่นต่อหน้า คนพูดที่จอดับต้องไม่ถูกข้ามตา · เล่นออนไลน์ยังข้ามเหมือนเดิม
(function engineSpeakerCheck() {
    const engine = require('../games/undercoverEngine');
    for (const tableMode of ['inPerson', 'remote']) {
        const old = new Date(Date.now() - 60000).toISOString();
        const room = {
            roomId: 't', settings: { tableMode, undercoverMrWhite: false },
            players: ['a', 'b', 'c', 'd'].map(id => ({ playerId: id, playerName: id, socketId: 's' + id }))
        };
        room.gameState = engine.createInitialState();
        engine.startGame(room);
        const st = room.gameState;
        st.startOffset = 0;
        st.players.forEach(p => { p.role = 'civilian'; });
        Object.assign(room.players[0], { socketId: null, disconnectedAt: old }); // a ดูคำแล้วปิดจอ
        engine.autoResolvePhase(room, Date.now() + 10 * 60 * 1000); // หมดเวลาดูคำ → เริ่มใบ้
        const speaker = st.speakerOrder[st.speakerIndex];
        const expectA = tableMode === 'inPerson';
        if ((speaker === 'a') !== expectA) {
            console.error(`❌ engine ${tableMode}: คนพูดคนแรกคือ ${speaker} (คนจอดับคือ a)`);
            process.exitCode = 1;
        } else {
            console.log(`  ✓ engine ${tableMode}: ${expectA ? 'ไม่ข้าม' : 'ข้าม'}คนที่จอดับ`);
        }
    }
})();

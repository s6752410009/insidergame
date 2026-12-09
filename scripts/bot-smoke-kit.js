/**
 * ชุดช่วย smoke "คนจริง 1 คน + บอท" ของเกมวง: บูตเซิร์ฟเวอร์พอร์ตสุ่ม (data ชั่วคราว) ต่อ socket สร้างห้อง เติมบอท
 * ใช้ใน scripts/smoke-*-bots.js
 */
require('./isolateTestData');
const fs = require('fs');
const path = require('path');
const net = require('net');
const { spawn } = require('child_process');
const { randomUUID } = require('crypto');
const { io } = require('socket.io-client');

const delay = ms => new Promise(r => setTimeout(r, ms));

function createChecker(label) {
    let checks = 0;
    return {
        assert(c, m) { if (!c) throw new Error(m); checks += 1; },
        get count() { return checks; },
        label
    };
}

async function getPort() {
    return new Promise(res => {
        const s = net.createServer();
        s.listen(0, '127.0.0.1', () => { const { port } = s.address(); s.close(() => res(port)); });
    });
}

function bootServer(port, extraEnv = {}) {
    const env = { ...process.env, PORT: String(port), ALLOW_LEGACY_SOCKET_IDENTITY: '1', PARTY_BOT_MS: '120', ...extraEnv };
    delete env.GROQ_API_KEY;
    delete env.MONGODB_URI;
    delete env.MONGO_URL;
    const child = spawn(process.execPath, [path.join(__dirname, '..', 'app.js')], {
        cwd: path.join(__dirname, '..'), env, stdio: ['ignore', 'pipe', 'pipe']
    });
    let logs = '';
    child.logs = () => logs;
    return new Promise((res, rej) => {
        const t = setTimeout(() => { child.kill('SIGKILL'); rej(new Error('server timeout\n' + logs.slice(-800))); }, 60000);
        child.stdout.on('data', c => { logs += c; if (String(c).includes(`Server started on port ${port}`)) { clearTimeout(t); res(child); } });
        child.stderr.on('data', c => { logs += c; });
        child.once('exit', code => { clearTimeout(t); rej(new Error('server exited ' + code + '\n' + logs.slice(-800))); });
    });
}

function stopServer(child) {
    if (!child || child.exitCode !== null) return Promise.resolve();
    return new Promise(res => {
        const t = setTimeout(() => { try { child.kill('SIGKILL'); } catch (_) {} }, 5000);
        child.once('exit', () => { clearTimeout(t); res(); });
        child.kill('SIGTERM');
    });
}

function ack(s, e, p, ms = 15000) {
    return new Promise(r => {
        const t = setTimeout(() => r({ success: false, error: '__timeout ' + e }), ms);
        s.emit(e, p, x => { clearTimeout(t); r(x || {}); });
    });
}

function conn(base) {
    return new Promise((r, j) => {
        const s = io(base, { transports: ['websocket'], forceNew: true, reconnection: false });
        const t = setTimeout(() => j(new Error('connect timeout')), 15000);
        s.once('connect', () => { clearTimeout(t); r(s); });
    });
}

async function waitFor(pred, ms = 15000, label = 'condition') {
    const until = Date.now() + ms;
    while (Date.now() < until) {
        if (await pred()) return true;
        await delay(40);
    }
    throw new Error('timeout waiting for ' + label);
}

async function makeClient(base, stateEvents = [], id = randomUUID()) {
    const socket = await conn(base);
    socket.emit('initPlayer', id);
    const client = { socket, id, state: null, events: {} };
    stateEvents.forEach(name => socket.on(name, payload => { client.state = payload; client.events[name] = payload; }));
    socket.onAny((name, payload) => { client.events[name] = payload; });
    return client;
}

/** สร้างห้อง โหมด mode แล้วหัวห้องเติมบอท count ตัว (ทีละตัว ผ่าน event เดียวกับปุ่มในล็อบบี้) */
async function roomWithBots(check, host, guest, { mode, event, count, settings = {} }) {
    const created = await ack(host.socket, 'createRoom', { playerId: host.id, name: mode + '-bots', gameMode: mode, maxPlayers: Math.max(4, count + 1), ...settings });
    check.assert(created?.success, 'สร้างห้องไม่ได้ ' + JSON.stringify(created));
    const roomId = created.roomId;
    host.socket.emit('setRoom', { roomId, playerId: host.id });
    if (guest) {
        check.assert((await ack(guest.socket, 'joinRoom', { roomId, playerId: guest.id }))?.success, 'guest เข้าห้องไม่ได้');
        guest.socket.emit('setRoom', { roomId, playerId: guest.id });
        await delay(250);
        const denied = await ack(guest.socket, event, { roomId, count: 1 });
        check.assert(denied.success === false && denied.error && !String(denied.error).startsWith('__timeout'), 'คนที่ไม่ใช่หัวห้องต้องเพิ่มบอทไม่ได้ ' + JSON.stringify(denied));
        check.assert((await ack(guest.socket, 'leaveRoom', { roomId, playerId: guest.id }))?.success, 'guest ออกจากห้อง');
        guest.socket.disconnect();
    }
    await delay(250);
    let added = 0;
    for (let i = 0; i < count; i += 1) {
        const res = await ack(host.socket, event, { roomId, count: 1 });
        check.assert(res.success && res.added === 1, `เพิ่มบอทตัวที่ ${i + 1} ไม่ได้ ` + JSON.stringify(res));
        added += res.added;
    }
    check.assert(added === count, 'บอทครบ ' + count);
    return roomId;
}

function readStats() {
    const file = path.join(process.env.GAME_DATA_DIR, 'playerStats.json');
    if (!fs.existsSync(file)) return [];
    try {
        const raw = JSON.parse(fs.readFileSync(file, 'utf8'));
        return Array.isArray(raw) ? raw : Object.values(raw);
    } catch (_) { return []; }
}

/** เกมที่มีบอท = ไม่นับสถิติของใคร (คนจริงก็ไม่ได้ games/ประวัติ) */
function assertUnranked(check, humanId, mode) {
    const rows = readStats();
    const row = rows.find(r => r.playerId === humanId);
    check.assert(!row || !(row.totalGames > 0), `${mode}: เกมที่มีบอทต้องไม่นับเกมให้คนจริง ` + JSON.stringify(row && { totalGames: row.totalGames }));
    check.assert(!row || !(row.gameHistory || []).length, `${mode}: ไม่มีประวัติเกม`);
    check.assert(!rows.some(r => String(r.playerId).startsWith('bot_')), `${mode}: บอทไม่มีสถิติ`);
}

/** รัน main แบบมีเซิร์ฟเวอร์ แล้วปิดทุกอย่างเสมอ · จบโปรเซสด้วย exit code ที่ถูก */
function runSmoke(name, extraEnv, body) {
    return runSmokeInner(name, extraEnv, body)
        .then(() => process.exit(0))
        .catch(error => { console.error(name + ' FAILED:', error && error.stack || error); process.exit(1); });
}
async function runSmokeInner(name, extraEnv, body) {
    const check = createChecker(name);
    const port = await getPort();
    const base = `http://127.0.0.1:${port}`;
    let server = await bootServer(port, extraEnv);
    let pastLogs = '';
    const clients = [];
    const client = async (events, id) => { const c = await makeClient(base, events, id); clients.push(c); return c; };
    /**
     * รีสตาร์ตเซิร์ฟเวอร์กลางเกม (เหมือน deploy): ห้องถูกบันทึกลงไฟล์ตอนปิด แล้วโหลดกลับตอนบูต
     * คืน client ใหม่ของ id เดิม ที่ setRoom กลับเข้าห้องแล้ว
     */
    const restart = async (old, roomId, events) => {
        clients.forEach(c => { try { c.socket.disconnect(); } catch (_) {} });
        pastLogs += server.logs();
        await stopServer(server);
        server = await bootServer(port, extraEnv);
        const back = await client(events, old.id);
        await delay(200);
        back.socket.emit('setRoom', { roomId, playerId: old.id });
        await delay(300);
        return back;
    };
    try {
        await body({ check, base, get server() { return server; }, client, restart });
        const failures = ((pastLogs + server.logs()).match(/bot action failed[^\n]*/g) || []);
        check.assert(!failures.length, `${name}: บอททำงานพลาดใน log: ` + failures.slice(0, 3).join(' | '));
        console.log(`${name} OK (${check.count} checks)`);
    } finally {
        clients.forEach(c => { try { c.socket.disconnect(); } catch (_) {} });
        await stopServer(server);
    }
}

module.exports = { delay, ack, waitFor, roomWithBots, assertUnranked, runSmoke, readStats, makeClient };

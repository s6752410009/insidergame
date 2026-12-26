'use strict';
// เปิดเซิร์ฟเวอร์จริงบนพอร์ตว่างกับข้อมูลชั่วคราว ให้เทสต์ที่ต้องเห็นทั้งหน้าเว็บ หลังบ้าน และ socket
// ผู้เรียกต้อง require('./isolateTestData') ก่อนเสมอ
const net = require('node:net');
const path = require('node:path');
const { spawn } = require('node:child_process');
const { randomUUID } = require('node:crypto');
const { io } = require('socket.io-client');

const wait = ms => new Promise(resolve => setTimeout(resolve, ms));
const freePort = () => new Promise(resolve => {
    const probe = net.createServer();
    probe.listen(0, '127.0.0.1', () => { const { port } = probe.address(); probe.close(() => resolve(port)); });
});

/** เข้าหลังบ้านแบบแอดมินจริง: cookie สำหรับหน้าเว็บ + socket ที่ยืนยันตัวแล้ว */
async function signInAdmin(base, password, connect) {
    const login = await fetch(base + '/admin/login', { method: 'POST', redirect: 'manual', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ password }) });
    const cookie = login.headers.getSetCookie().map(value => value.split(';')[0]).join('; ');
    const get = route => fetch(base + route, { headers: { cookie } });
    const page = await (await get('/admin')).text();
    const socket = await connect();
    const answer = await socket.ask('admin_authenticate', { token: /const adminToken = ["']([^"']+)["']/.exec(page)[1] });
    if (!answer.success) throw new Error('admin sign-in failed');
    return { cookie, get, page, socket, ask: socket.ask };
}

async function openSocket(base, options = {}) {
    const socket = io(base, { transports: ['websocket'], forceNew: true, reconnection: false, ...options });
    await new Promise((resolve, reject) => { socket.once('connect', resolve); socket.once('connect_error', reject); });
    socket.ask = (event, data = {}) => new Promise((resolve, reject) =>
        socket.timeout(10000).emit(event, data, (error, answer) => (error ? reject(new Error('no answer: ' + event)) : resolve(answer))));
    return socket;
}

module.exports = async function startApp(env = {}) {
    if (!process.env.GAME_DATA_DIR && !env.GAME_DATA_DIR) throw new Error('a temporary GAME_DATA_DIR is required');
    const port = await freePort(), base = `http://127.0.0.1:${port}`, password = 'test-' + randomUUID();
    const child = spawn(process.execPath, ['app.js'], {
        cwd: path.join(__dirname, '..'), stdio: ['ignore', 'pipe', 'pipe'],
        env: { ...process.env, NODE_ENV: 'test', MONGO_URL: '', MONGODB_URI: '', GROQ_API_KEY: '', ALLOW_LEGACY_SOCKET_IDENTITY: '', INSIDER_DEV_FAST: '0', ADMIN_PASSWORD: password, SESSION_SECRET: 'test-secret', ...env, PORT: String(port) }
    });
    let logs = '';
    const sockets = [];
    child.stdout.on('data', chunk => { logs += chunk; });
    child.stderr.on('data', chunk => { logs += chunk; });

    async function until(read, label, ms = 15000) {
        const end = Date.now() + ms;
        while (Date.now() < end) {
            const value = await read();
            if (value) return value;
            if (child.exitCode !== null) break;
            await wait(50);
        }
        throw new Error(`timeout: ${label}\n${logs.slice(-1500)}`);
    }

    async function connect(options = {}) {
        const socket = await openSocket(base, options);
        sockets.push(socket);
        return socket;
    }
    const admin = () => signInAdmin(base, password, connect);

    async function stop() {
        sockets.forEach(socket => socket.disconnect());
        if (child.exitCode !== null || child.signalCode) return;
        await new Promise(resolve => {
            const timer = setTimeout(() => child.kill('SIGKILL'), 8000);
            child.once('exit', () => { clearTimeout(timer); resolve(); });
            child.kill('SIGTERM');
        });
    }

    try {
        await until(() => logs.includes('Server started on port'), 'server start', 30000);
    } catch (error) {
        await stop();
        throw error;
    }
    return { base, child, logs: () => logs, until, connect, admin, stop };
};
Object.assign(module.exports, { signInAdmin, openSocket });

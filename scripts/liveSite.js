/**
 * ตัวช่วยของเทสที่เปิดเซิร์ฟเวอร์จริง 1 ตัว แล้วให้ "เครื่องของคนเล่น" หลายเครื่องเข้ามาแบบเบราว์เซอร์
 * (ใช้คุกกี้ที่เซิร์ฟเวอร์เซ็นให้ ไม่ใช่ id ที่ส่งมาเอง — จึงเปิดโหมด ALLOW_LEGACY_SOCKET_IDENTITY ไม่ได้)
 *
 *   const site = await startSite({ ADMIN_PASSWORD: 'x' });
 *   const mark = await site.person('มาร์ค');        // เปิดเว็บ + ตั้งชื่อ + ต่อ socket
 *   const answer = await mark.ask('createRoom', { name: 'ห้อง' });
 *   await site.stop();
 */
const { DATA_DIR } = require('./isolateTestData');
const net = require('node:net');
const path = require('node:path');
const { spawn } = require('node:child_process');
const { randomUUID } = require('node:crypto');
const { io } = require('socket.io-client');

const delay = ms => new Promise(resolve => setTimeout(resolve, ms));
const freePort = () => new Promise(resolve => {
    const probe = net.createServer();
    probe.listen(0, '127.0.0.1', () => { const { port } = probe.address(); probe.close(() => resolve(port)); });
});

/** รอจน read() ได้ค่าที่ไม่ว่าง */
async function until(read, label, ms = 8000) {
    const end = Date.now() + ms;
    for (;;) {
        const value = await read();
        if (value) return value;
        if (Date.now() > end) throw new Error('รอนานเกินไป: ' + label);
        await delay(30);
    }
}

/** เบราว์เซอร์หนึ่งเครื่อง: เก็บคุกกี้เอง เปิดหน้า/ยิง API/ต่อ socket ด้วยคุกกี้ชุดนั้น */
class Device {
    constructor(site) {
        this.site = site;
        this.cookies = new Map();
        this.sockets = [];
        this.id = null;
    }

    cookieHeader() {
        return [...this.cookies].map(([name, value]) => name + '=' + value).join('; ');
    }

    async request(route, { method = 'GET', body, form, headers = {} } = {}) {
        const response = await fetch(this.site.base + route, {
            method,
            redirect: 'manual',
            headers: {
                cookie: this.cookieHeader(),
                ...(body !== undefined ? { 'content-type': 'application/json' } : {}),
                ...headers
            },
            body: form ? new URLSearchParams(form) : (body !== undefined ? JSON.stringify(body) : undefined)
        });
        for (const line of response.headers.getSetCookie()) {
            const [, name, value] = /^([^=]+)=([^;]*)/.exec(line);
            if (!value || /expires=Thu, 01 Jan 1970/i.test(line)) this.cookies.delete(name);
            else this.cookies.set(name, value);
        }
        const text = await response.text();
        let json = null;
        try { json = JSON.parse(text); } catch (error) { /* หน้าเว็บ */ }
        return { status: response.status, location: response.headers.get('location'), headers: response.headers, text, json };
    }

    /** เปิดเว็บครั้งแรก = ได้บัญชีใหม่ของเครื่องนี้ (หน้าคั่น views/identity.ejs ทำแบบเดียวกัน) */
    async open() {
        this.id = (await this.request('/api/identity/start', { method: 'POST', body: {} })).json.playerId;
        return this;
    }

    async whoAmI() {
        return (await this.request('/api/identity/me')).json;
    }

    rename(name) {
        return this.request('/profile/updateName', { method: 'POST', body: { name } }).then(answer => answer.json);
    }

    /** ต่อ socket หนึ่งเส้น (= เปิดหนึ่งแท็บ) · events = ทุกอย่างที่เซิร์ฟเวอร์ส่งมา */
    async connect() {
        const socket = io(this.site.base, {
            transports: ['websocket'], forceNew: true, reconnection: false,
            extraHeaders: { cookie: this.cookieHeader() }
        });
        socket.events = [];
        socket.onAny((name, data) => socket.events.push({ name, data }));
        socket.ask = (event, data) => socket.timeout(8000).emitWithAck(event, data);
        socket.got = name => socket.events.filter(event => event.name === name).map(event => event.data);
        await new Promise((resolve, reject) => { socket.once('connect', resolve); socket.once('connect_error', reject); });
        this.sockets.push(socket);
        this.socket = socket;
        socket.emit('initPlayer', this.id);
        await delay(40);
        return socket;
    }

    ask(event, data) { return this.socket.ask(event, data); }
    emit(event, data) { this.socket.emit(event, data); }
    got(name) { return this.socket.got(name); }

    async createRoom(options = {}) {
        const answer = await this.ask('createRoom', { playerId: this.id, gameMode: 'insider', maxPlayers: 8, ...options });
        if (!answer?.success) return answer;
        this.emit('setRoom', { roomId: answer.roomId || answer.room?.roomId, playerId: this.id });
        await delay(60);
        return { ...answer, roomId: answer.roomId || answer.room?.roomId };
    }

    async joinRoom(roomId, password) {
        const answer = await this.ask('joinRoom', { roomId, playerId: this.id, password });
        if (answer?.success) {
            this.emit('setRoom', { roomId, playerId: this.id });
            await delay(60);
        }
        return answer;
    }
}

async function startSite(env = {}) {
    const port = await freePort();
    const site = { port, base: 'http://127.0.0.1:' + port, dataDir: DATA_DIR, logs: '', devices: [], adminPassword: 'test-' + randomUUID() };
    const inherited = { ...process.env };
    delete inherited.ALLOW_LEGACY_SOCKET_IDENTITY;

    site.boot = async () => {
        site.logs = '';
        site.server = spawn(process.execPath, ['app.js'], {
            cwd: path.join(__dirname, '..'), stdio: ['ignore', 'pipe', 'pipe'],
            env: { ...inherited, NODE_ENV: 'test', MONGO_URL: '', MONGODB_URI: '', ADMIN_PASSWORD: site.adminPassword, SESSION_SECRET: 'test-session-secret', INSIDER_DEV_FAST: '0', ...env, PORT: String(port) }
        });
        site.server.stdout.on('data', chunk => { site.logs += chunk; });
        site.server.stderr.on('data', chunk => { site.logs += chunk; });
        let exited = null;
        site.server.once('exit', code => { exited = code ?? 'signal'; });
        await until(() => {
            if (exited !== null) throw new Error('เซิร์ฟเวอร์หยุดเอง (' + exited + ')\n' + site.logs.slice(-1500));
            return site.logs.includes('Server started on port ' + port);
        }, 'เซิร์ฟเวอร์เปิด\n' + site.logs.slice(-1500), 30000);
    };
    site.halt = async () => {
        if (!site.server || site.server.exitCode !== null || site.server.signalCode) return;
        const closed = new Promise(resolve => site.server.once('exit', resolve));
        site.server.kill('SIGTERM');
        await Promise.race([closed, delay(12000)]);
        if (site.server.exitCode === null && !site.server.signalCode) site.server.kill('SIGKILL');
    };
    site.device = () => { const device = new Device(site); site.devices.push(device); return device; };
    /** คนใหม่พร้อมเล่น: เปิดเว็บ → ตั้งชื่อ → ต่อ socket */
    site.person = async name => {
        const device = await site.device().open();
        if (name) {
            const renamed = await device.rename(name);
            if (!renamed?.success) throw new Error('ตั้งชื่อ ' + name + ' ไม่ได้: ' + renamed?.error);
            device.name = name;
            device.code = (await device.whoAmI()).recoveryCode;
        }
        await device.connect();
        return device;
    };
    /** เครื่องที่ล็อกอินหน้าแอดมินแล้ว + socket ที่สั่งงานแอดมินได้ */
    site.admin = async () => {
        const device = await site.device().open();
        await device.request('/admin/login', { method: 'POST', form: { password: site.adminPassword } });
        await device.connect();
        return device;
    };
    site.stop = async () => {
        site.devices.forEach(device => device.sockets.forEach(socket => socket.disconnect()));
        await site.halt();
    };
    await site.boot();
    return site;
}

module.exports = { startSite, until, delay };

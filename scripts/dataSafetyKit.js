/**
 * ตัวช่วยของเทส smoke-data-*: MongoDB จริง + ตัวกลางที่ทำให้เน็ตหลุดตรงจุดที่ต้องการ + เซิร์ฟเวอร์จริง
 *
 * ต้องตั้ง DATA_TEST_MONGO_URL (เครื่องนี้เท่านั้น) เช่น mongodb://127.0.0.1:37917 — ไม่ตั้ง = ข้าม
 * แต่ละเทสใช้ฐานข้อมูลของตัวเอง ลบทิ้งตอนจบ · DATA_TEST_LOGS=1 = พิมพ์บันทึกของเซิร์ฟเวอร์ทุกตัวตอนจบ
 */
'use strict';

const { DATA_DIR } = require('./isolateTestData');
const net = require('node:net');
const path = require('node:path');
const { spawn } = require('node:child_process');
const { randomUUID } = require('node:crypto');
const { signInAdmin, openSocket } = require('./appTestServer');

const ROOT = path.join(__dirname, '..');
const delay = ms => new Promise(resolve => setTimeout(resolve, ms));

/** ที่อยู่ MongoDB ของเทส · ไม่ได้ตั้ง = พิมพ์บอกแล้วจบแบบผ่าน */
function testMongoUrl(name) {
    const raw = process.env.DATA_TEST_MONGO_URL;
    if (!raw) {
        console.log(`SKIP ${name}: ตั้ง DATA_TEST_MONGO_URL=mongodb://127.0.0.1:<port> เพื่อรันกับ MongoDB จริง`);
        process.exit(0);
    }
    const url = new URL(raw);
    if (!['127.0.0.1', 'localhost'].includes(url.hostname)) throw new Error('DATA_TEST_MONGO_URL ต้องเป็นเครื่องนี้เท่านั้น');
    return url;
}

function createChecks(name) {
    let passed = 0;
    return {
        ok(condition, message) {
            if (!condition) throw new Error(`FAIL: ${message}`);
            passed += 1;
        },
        equal(actual, expected, message) {
            if (JSON.stringify(actual) !== JSON.stringify(expected)) {
                throw new Error(`FAIL: ${message}\n  ได้    ${JSON.stringify(actual)}\n  ควรเป็น ${JSON.stringify(expected)}`);
            }
            passed += 1;
        },
        done() { console.log(`${name}: ${passed} checks passed`); }
    };
}

async function until(check, ms, label) {
    const end = Date.now() + ms;
    let last;
    for (;;) {
        try { last = await check(); } catch (error) { last = error; }
        if (last && !(last instanceof Error)) return last;
        if (Date.now() > end) throw new Error(`รอไม่ทัน ${ms} ms: ${label}${last instanceof Error ? ` (${last.message})` : ''}`);
        await delay(60);
    }
}

function freePort() {
    return new Promise((resolve, reject) => {
        const server = net.createServer();
        server.once('error', reject);
        server.listen(0, '127.0.0.1', () => { const { port } = server.address(); server.close(() => resolve(port)); });
    });
}

/**
 * ตัวกลางหน้า MongoDB
 *   down()/up()                 ฐานข้อมูลหายไป/กลับมา (พอร์ตเดิม)
 *   silent(true)                ต่อสายได้แต่ไม่ตอบอะไรเลย · silent(false) = กลับมาปกติ
 *   slowOn('update', 'x', 900)  คำสั่งนั้นค้างกลางทางก่อนถึงฐานข้อมูล (หนึ่งครั้ง)
 *   cutOn('getMore', 'players') ตัดสายตอนมีคำสั่งนั้นกับคอลเลกชันนั้น (ค่าเริ่มหนึ่งครั้ง)
 *   loseAnswer('update', 'x')   คำสั่งไปถึงฐานข้อมูลและทำแล้ว แต่สายหลุดก่อนได้คำตอบ (หนึ่งครั้ง)
 *   refuse('find', 'x')         ตัดทุกครั้งจนกว่าจะสั่ง clear()
 *   seen('update', 'players')   จำนวนครั้งที่เห็นคำสั่งนั้น
 *   written()                   คำสั่งเขียนทั้งหมดที่ผ่านไป เช่น ['update players'] (ไม่นับแถวบอกว่าใครเป็นเซิร์ฟเวอร์หลัก)
 *   cutAfter('find', 'x', 3)    ปล่อยสามครั้งแรก แล้วตัดสายครั้งที่สี่
 *   far({ rate, each, lag })    ฐานข้อมูลอยู่ไกล: ไบต์ต่อวินาทีรวมทุกสาย / ต่อหนึ่งสาย + มิลลิวินาทีต่อเที่ยว
 */
/** คำตอบของ Atlas เมื่อพื้นที่เต็ม (OP_MSG) */
function noRoomAnswer(requestId) {
    const body = require('mongodb').BSON.serialize({ ok: 0, errmsg: 'you are over your space quota, using 513 MB of 512 MB', code: 8000, codeName: 'AtlasError' });
    const head = Buffer.alloc(21);
    [21 + body.length, 0, requestId, 2013].forEach((value, i) => head.writeInt32LE(value, i * 4));
    return Buffer.concat([head, body]);
}

function createMongoProxy(target) {
    const sockets = new Set();
    const cuts = [];
    const counts = new Map();
    let rate = 0;
    let each = 0;
    let lag = 0;
    let mute = false;
    let noRoom = false;
    let server = null;
    let port = 0;
    let pipeFreeAt = 0;

    const read = text => {
        // OP_MSG: { <คำสั่ง>: '<คอลเลกชัน>' } หรือ { getMore: <เลข>, collection: '<คอลเลกชัน>' }
        const more = /\x12getMore\0[\s\S]{8}\x02collection\0[\s\S]{4}([^\0]+)\0/.exec(text);
        if (more) return { command: 'getMore', collection: more[1] };
        const plain = /\x02(find|update|insert|delete|aggregate|findAndModify|count|distinct)\0[\s\S]{4}([^\0]+)\0/.exec(text);
        return plain ? { command: plain[1], collection: plain[2] } : null;
    };

    function onClient(client) {
        const upstream = net.connect(Number(target.port) || 27017, target.hostname);
        let laneFreeAt = 0;
        let refusing = 0; // ไบต์ที่เหลือของคำสั่งที่ปฏิเสธไปแล้ว
        const drop = () => { client.destroy(); upstream.destroy(); };
        [client, upstream].forEach(socket => {
            sockets.add(socket);
            socket.setNoDelay(true);
            socket.on('error', drop);
            socket.on('close', () => { sockets.delete(socket); drop(); });
        });
        client.on('data', chunk => {
            if (mute) return;
            if (refusing) { refusing -= chunk.length; return; }
            const found = read(chunk.toString('latin1'));
            if (found && noRoom && /^(insert|update|findAndModify)$/.test(found.command)) {
                refusing = chunk.readInt32LE(0) - chunk.length;
                setTimeout(() => { if (!client.destroyed) client.write(noRoomAnswer(chunk.readInt32LE(4))); }, 2 * lag);
                return;
            }
            if (found) {
                const key = `${found.command} ${found.collection}`;
                counts.set(key, (counts.get(key) || 0) + 1);
                const cut = cuts.find(rule => rule.key === key && rule.left > 0 && --rule.skip < 0);
                if (cut) {
                    cut.left -= 1;
                    cut.hits += 1;
                    if (cut.deaf) { upstream.removeAllListeners('data'); upstream.write(chunk); setTimeout(drop, 150); return; }
                    if (!cut.wait) { drop(); return; }
                    client.pause();
                    setTimeout(() => { if (!upstream.destroyed) upstream.write(chunk); client.resume(); }, cut.wait);
                    return;
                }
            }
            if (lag) setTimeout(() => { if (!upstream.destroyed) upstream.write(chunk); }, lag);
            else upstream.write(chunk);
        });
        upstream.on('data', chunk => {
            if (mute) return;
            if (!rate && !each && !lag) { client.write(chunk); return; }
            // ก้อนนี้ส่งได้เมื่อก้อนก่อนหน้าส่งหมดแล้ว ทั้งของท่อรวมและของสายนี้เอง
            const now = performance.now();
            pipeFreeAt = Math.max(pipeFreeAt, now) + (rate ? chunk.length / rate * 1000 : 0);
            laneFreeAt = Math.max(laneFreeAt, now) + (each ? chunk.length / each * 1000 : 0);
            const wait = Math.max(pipeFreeAt, laneFreeAt) - now;
            upstream.pause();
            setTimeout(() => upstream.resume(), wait);
            setTimeout(() => { if (!client.destroyed) client.write(chunk); }, wait + lag);
        });
    }

    async function up() {
        if (server) return;
        server = net.createServer(onClient);
        await new Promise((resolve, reject) => { server.once('error', reject); server.listen(port, '127.0.0.1', resolve); });
        port = server.address().port;
    }

    async function down() {
        if (!server) return;
        const closing = server;
        server = null;
        const closed = new Promise(resolve => closing.close(resolve));
        sockets.forEach(socket => socket.destroy());
        await closed;
    }

    const cutOn = (command, collection, times = 1, wait = 0, deaf = false) => {
        const rule = { key: `${command} ${collection}`, left: times, hits: 0, skip: 0, wait, deaf };
        cuts.push(rule);
        return rule;
    };
    return {
        up,
        down,
        cutOn,
        cutAfter: (command, collection, skip) => Object.assign(cutOn(command, collection), { skip }),
        refuse: (command, collection) => cutOn(command, collection, Infinity),
        slowOn: (command, collection, ms) => cutOn(command, collection, 1, ms),
        loseAnswer: (command, collection) => cutOn(command, collection, 1, 0, true),
        silent(on) {
            mute = on;
            // กลับมาแล้ว สายเก่าที่ค้างอยู่ใช้ต่อไม่ได้
            if (!on) sockets.forEach(socket => socket.destroy());
        },
        clear: () => { cuts.length = 0; },
        // พื้นที่เต็ม: อ่านกับลบได้ แต่เพิ่มหรือแก้อะไรไม่ได้
        full(on) { noRoom = on; },
        seen: (command, collection) => counts.get(`${command} ${collection}`) || 0,
        written: () => Array.from(counts.keys()).filter(key => /^(update|insert|delete|findAndModify) /.test(key) && !key.endsWith(' serverleases')),
        far: (options = {}) => { rate = options.rate || 0; each = options.each || 0; lag = options.lag || 0; },
        async reserve() { if (!port) { await up(); await down(); } return port; },
        // ไม่บีบอัด: ตัวกลางต้องอ่านชื่อคำสั่งได้ และฐานข้อมูลจริงก็ไม่รับการบีบอัด
        url: database => `mongodb://127.0.0.1:${port}/${database}?directConnection=true&compressors=none`
    };
}

/** เปิด app.js จริงพร้อมช่องสั่งงาน managers ในโปรเซสนั้น · host = ชื่อ container สมมติ (คนละชื่อ = คนละเครื่อง) */
async function startServer({ mongoUrl = '', env = {}, port = 0, dataDir, host } = {}) {
    const listen = port || await freePort();
    const password = env.ADMIN_PASSWORD || `test-${randomUUID()}`;
    const child = spawn(process.execPath, ['-r', path.join(__dirname, 'dataSafetyHooks.js'), 'app.js'], {
        cwd: ROOT,
        env: {
            ...process.env,
            NODE_ENV: 'test',
            PORT: String(listen),
            MONGO_URL: mongoUrl,
            MONGODB_URI: '',
            GAME_DATA_DIR: dataDir || DATA_DIR,
            SESSION_SECRET: 'data-safety-test',
            ALLOW_LEGACY_SOCKET_IDENTITY: '1',
            GROQ_API_KEY: '',
            ADMIN_PASSWORD: password,
            ...(host ? { SERVER_LEASE_HOST: host } : {}),
            ...env
        },
        stdio: ['ignore', 'pipe', 'pipe', 'ipc']
    });
    let output = '';
    child.stdout.on('data', chunk => { output += chunk; });
    child.stderr.on('data', chunk => { output += chunk; });
    const waiting = new Map();
    child.on('message', reply => {
        const job = waiting.get(reply.id);
        if (!job) return;
        waiting.delete(reply.id);
        if (reply.error) job.reject(new Error(reply.error));
        else job.resolve(reply.value);
    });
    const exited = new Promise(resolve => child.once('exit', (code, signal) => {
        resolve({ code, signal });
        waiting.forEach(job => job.reject(new Error('เซิร์ฟเวอร์ปิดไปแล้ว')));
        waiting.clear();
    }));
    const base = `http://127.0.0.1:${listen}`;
    const running = {
        child,
        base,
        port: listen,
        exited,
        logs: () => output,
        /** run(use => use('managers/walletManager').publicWallet(id).balance) — ฟังก์ชันรันในเซิร์ฟเวอร์ ใช้ตัวแปรข้างนอกไม่ได้ ส่งทาง args */
        run: (fn, ...args) => new Promise((resolve, reject) => {
            const id = randomUUID();
            waiting.set(id, { resolve, reject });
            child.send({ id, source: fn.toString(), args }, error => { if (error) { waiting.delete(id); reject(error); } });
        }),
        async get(target, options = {}) {
            const response = await fetch(base + target, { redirect: 'manual', signal: AbortSignal.timeout(options.timeout || 15000), ...options });
            return { status: response.status, headers: response.headers, text: await response.text() };
        },
        async ping() {
            try { return (await running.get('/ping', { timeout: 2000 })).status; } catch (error) { return 0; }
        },
        phase: () => running.run(use => use('managers/startup').getPhase()),
        /** แอดมินที่เข้าหลังบ้านแล้ว: admin.ask('admin_…', ข้อมูล) */
        admin: () => signInAdmin(base, password, () => openSocket(base)),
        /** ตัวสำรอง: ผ่านการตรวจสุขภาพแล้ว แต่ยังไม่รับผู้เล่น */
        standby: (ms = 15000) => until(async () => {
            if (child.exitCode !== null || child.signalCode) throw new Error('เซิร์ฟเวอร์ปิดไปก่อน');
            return await running.ping() === 200 && await running.phase();
        }, ms, 'ตัวสำรองพร้อม'),
        ready: (ms = 25000) => until(async () => {
            if (child.exitCode !== null || child.signalCode) throw new Error('เซิร์ฟเวอร์ปิดไปก่อน');
            return output.includes(`Server started on port ${listen}`) && await running.ping() === 200;
        }, ms, 'เซิร์ฟเวอร์พร้อม'),
        async stop(signal = 'SIGTERM', ms = 12000) {
            if (child.exitCode !== null || child.signalCode) return exited;
            const started = Date.now();
            child.kill(signal);
            const timer = setTimeout(() => child.kill('SIGKILL'), ms);
            const result = await exited;
            clearTimeout(timer);
            return { ...result, ms: Date.now() - started };
        }
    };
    children.add(running);
    started.push(running);
    exited.then(() => children.delete(running));
    return running;
}

/**
 * ประตูหน้าแบบเดียวกับของจริง: สลับส่งทีละสายไปเซิร์ฟเวอร์ที่ /ping ตอบ 200 (ช่วง deploy มีสองตัว)
 */
async function createFrontDoor() {
    const servers = new Set();
    const sockets = new Set();
    let healthy = [];
    let turn = 0;
    const door = net.createServer(client => {
        const target = healthy[turn++ % (healthy.length || 1)];
        if (!target) { client.destroy(); return; }
        const upstream = net.connect(target.port, '127.0.0.1');
        [client, upstream].forEach(socket => {
            sockets.add(socket);
            socket.on('error', () => {});
            socket.on('close', () => { sockets.delete(socket); client.destroy(); upstream.destroy(); });
        });
        client.pipe(upstream);
        upstream.pipe(client);
    });
    await new Promise(resolve => door.listen(0, '127.0.0.1', resolve));
    const check = async () => {
        const list = Array.from(servers);
        const pings = await Promise.all(list.map(server => server.ping()));
        healthy = list.filter((_, i) => pings[i] === 200);
    };
    const timer = setInterval(() => { void check(); }, 250);
    return {
        base: `http://127.0.0.1:${door.address().port}`,
        async add(server) { servers.add(server); await check(); },
        close() { clearInterval(timer); sockets.forEach(socket => socket.destroy()); door.close(); }
    };
}

const children = new Set();
const started = [];
/** ปิดทุกตัวที่เทสนี้เปิดไว้ */
async function stopAll() {
    if (process.env.DATA_TEST_LOGS) started.forEach((server, i) => console.log(`--- เซิร์ฟเวอร์ ${i + 1}\n${server.logs()}`));
    started.length = 0;
    await Promise.all(Array.from(children, server => server.stop('SIGKILL')));
}

async function openDatabase(url, name) {
    const { MongoClient } = require('mongodb');
    const client = new MongoClient(url.href, { serverSelectionTimeoutMS: 5000 });
    await client.connect();
    const database = `insider_data_${name}_${randomUUID().slice(0, 8)}`;
    const db = client.db(database);
    return {
        name: database,
        db,
        rows: collection => db.collection(collection),
        async drop() { await db.dropDatabase().catch(() => {}); await client.close(); }
    };
}

const pid = n => `10000000-0000-4000-8000-${String(n).padStart(12, '0')}`;

/** ข้อมูลหน้าตาเหมือนของจริงทุกคอลเลกชัน · จำนวนเกิน 101 แถว = ต้องอ่านหลายรอบ */
async function seed(database, count = {}) {
    const n = { players: 240, stats: 230, bans: 130, rooms: 120, wallets: 220, solo: 210, gold: 200, memory: 125, history: 3, ...count };
    const at = i => new Date(Date.UTC(2026, 10, 1) + i * 60000);
    const many = async (collection, size, make) => { if (size) await database.rows(collection).insertMany(Array.from({ length: size }, (_, i) => make(i)), { ordered: false }); };
    const name = i => `ผู้เล่น ${i}`;
    await many('players', n.players, i => ({
        playerId: pid(i), playerName: name(i), color: '#2ecc71', avatar: '🦊', avatarFrame: 'none', isSiteAdmin: i === 0,
        recoveryCode: `ABCD-EFGH-${String(i).padStart(4, '0').replace(/[01]/g, d => (d === '0' ? 'X' : 'Y'))}`,
        ...(i === 1 ? { googleSub: 'sub-1', googleEmail: 'one@example.test', googlePicture: 'https://lh3.googleusercontent.com/a/one=s96-c' } : {}),
        useGooglePhoto: i === 1, createdAt: at(i), lastSeen: at(i), updatedAt: at(i)
    }));
    await many('bannedplayers', n.bans, i => ({ playerId: pid(5000 + i), playerName: name(5000 + i), reason: 'ทดสอบ', bannedAt: at(i), bannedBy: 'Admin', isPermanent: true, expiresAt: null }));
    await many('playerstats', n.stats, i => ({
        playerId: pid(i), playerName: name(i), totalGames: 10 + i, wins: 5 + i, losses: 5,
        roleStats: { gameMasterCount: 1, traitorCount: 2, citizenCount: 3 }, winByRole: { winAsTraitor: 1, winAsCitizen: 2 },
        modeStats: { insider: { games: 10 + i, wins: 5 + i, losses: 5 } }, lastPlayedAt: at(i),
        gameHistory: Array.from({ length: n.history }, (_, g) => ({
            gameId: `g${i}-${g}`, roomId: `R${g}`, roomName: `ห้องทดสอบ ${g}`, mode: 'insider', date: at(i + g).toISOString(),
            role: 'พลเมือง', result: g % 2 ? 'win' : 'loss', playerCount: 6, players: Array.from({ length: 6 }, (__, p) => ({ playerId: pid(i + p), playerName: name(i + p), role: 'พลเมือง' }))
        })),
        createdAt: at(i), updatedAt: at(i)
    }));
    await many('roomsnapshots', n.rooms, i => ({ roomId: `T${1000 + i}`, updatedAt: at(i), payload: {
        roomId: `T${1000 + i}`, name: `ห้อง ${i}`, admin: pid(i), settings: { gameMode: 'coup', maxPlayers: 6 },
        players: [{ playerId: pid(i), playerName: name(i), color: '#2ecc71', permission: 'admin', socketId: null, disconnectedAt: new Date().toISOString() }],
        gameState: { status: '', players: [] }, chatHistory: [], rejoinableGamePlayers: [], createdAt: at(i).toISOString(), zeroOnlineSince: new Date().toISOString()
    } }));
    await many('wallets', n.wallets, i => ({ playerId: pid(i), balance: 2000 + i, lastDailyClaim: '2026-11-01', ledger: [{ at: at(i).toISOString(), delta: 5, reason: 'test' }], pokerEscrow: {} }));
    await many('solostats', n.solo, i => ({ playerId: pid(i), gameId: 'wordle', data: { played: i, streak: 1 }, createdAt: at(i), updatedAt: at(i) }));
    await many('setthigolds', n.gold, i => ({ playerId: pid(i), gold: 100 + i, skills: {}, loadout: [], dayKey: null, earnedToday: 0, botEarnedToday: 0, history: [], awarded: [] }));
    await many('contentmemories', n.memory, i => ({ playerId: pid(i), seen: { insider: [[`w${i}`, 1700000000000 + i]] } }));
    await database.rows('seasonarchives').insertOne({ key: 'seasons', payload: {
        current: { number: 3, name: 'Season 3', startedAt: at(0).toISOString() },
        archived: [{ number: 2, name: 'Season 2', entries: [{ rank: 1, playerId: pid(1), playerName: name(1), totalGames: 9, wins: 8, losses: 1 }], totalPlayers: 1, totalGames: 9 }]
    } });
    await many('adminmessagethreads', 3, i => ({ playerId: pid(i), playerName: name(i), messages: [{ messageId: `m${i}`, sender: 'user', body: `คำถามที่ ${i}`, createdAt: at(i), readAt: null }], lastMessageAt: at(i), createdAt: at(i), updatedAt: at(i) }));
    await database.rows('worldchatstates').insertOne({ key: 'main', payload: {
        version: 1, config: { extraWords: ['คำต้องห้ามทดสอบ'], reportThreshold: 4 }, mutes: [],
        messages: Array.from({ length: 5 }, (_, i) => ({ id: `wc${i}`, kind: 'text', playerId: pid(i), playerName: name(i), text: `สวัสดี ${i}`, createdAt: at(i).toISOString(), reports: [] }))
    } });
    return n;
}

/** จำนวนที่เซิร์ฟเวอร์ถืออยู่จริงในหน่วยความจำ */
const COUNT_IN_SERVER = use => ({
    players: use('managers/playerManager').getAllPlayers().length,
    bans: use('managers/playerManager').getAllBannedPlayers().length,
    stats: use('managers/statsManager').getAllStats().length,
    rooms: use('managers/roomManager').getRoomCount(),
    season: use('managers/seasonManager').getCurrentSeason().number,
    archived: use('managers/seasonManager').listArchivedSeasons().length,
    walletSum: [0, 1, 150, 219].map(i => use('managers/walletManager').publicWallet(`10000000-0000-4000-8000-${String(i).padStart(12, '0')}`).balance),
    solo: use('managers/soloStatsManager').listGame('wordle').length,
    gold: [0, 150, 199].map(i => use('managers/setthiGoldManager').publicProfile(`10000000-0000-4000-8000-${String(i).padStart(12, '0')}`).gold)
});

module.exports = { ROOT, DATA_DIR, delay, until, freePort, testMongoUrl, createChecks, createMongoProxy, createFrontDoor, startServer, stopAll, openDatabase, pid, seed, COUNT_IN_SERVER };

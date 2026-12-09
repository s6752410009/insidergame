/**
 * /m (แอดมินเว็บดูข้อมูลลับ) ของ 6 โหมด (+ โป๊กเกอร์: หัวห้องธรรมดาโดนปฏิเสธ แอดมินเว็บผ่าน): mystery spyfall codenames wavelength party blackmarket
 * spawn เซิร์ฟเวอร์เอง ใช้ data ชั่วคราว · แอดมินเว็บ = ใส่ isSiteAdmin ใน players.json ก่อนบูต
 *
 * ทุกโหมด:
 *  - ผู้เล่นธรรมดาส่ง /m → ได้ <mode>_admin_reveal_denied และไม่ได้ payload ลับ
 *  - แอดมินเว็บส่ง /m → ได้ payload ที่ตรงกับ gameState จริง (อ่านจาก rooms.json ที่เซิร์ฟเวอร์บันทึก)
 *  - socket อื่นในห้องไม่ได้รับ payload นั้นเลย
 * mystery: แอดมินที่นั่งเล่นใช้ /m แล้วเกมกลายเป็นเกมทดสอบ (testGame) · codenames: ห้องรอตอบ "ยังไม่มีข้อมูลลับ"
 *
 * รัน: npm run smoke:admin:reveal
 */
require('./isolateTestData');
const fs = require('fs');
const net = require('net');
const path = require('path');
const { spawn } = require('child_process');
const { randomUUID } = require('crypto');
const { io } = require('socket.io-client');

const DATA_DIR = process.env.GAME_DATA_DIR;
const delay = ms => new Promise(resolve => setTimeout(resolve, ms));
let checks = 0;
function assert(condition, message) { if (!condition) throw new Error(message); checks += 1; }

function getPort() {
    return new Promise(resolve => {
        const server = net.createServer();
        server.listen(0, '127.0.0.1', () => { const { port } = server.address(); server.close(() => resolve(port)); });
    });
}

function seedSiteAdmin(playerId) {
    fs.mkdirSync(DATA_DIR, { recursive: true });
    const file = path.join(DATA_DIR, 'players.json');
    let players = {};
    try { players = JSON.parse(fs.readFileSync(file, 'utf8')); } catch (error) { players = {}; }
    const now = new Date().toISOString();
    players[playerId] = {
        playerId, playerName: 'RevealAdmin', color: '#e74c3c', avatar: '👤', avatarFrame: 'none',
        isSiteAdmin: true, createdAt: now, lastSeen: now
    };
    fs.writeFileSync(file, JSON.stringify(players, null, 2));
}

function bootServer(port) {
    const env = { ...process.env, PORT: String(port), ALLOW_LEGACY_SOCKET_IDENTITY: '1', SPYFALL_REVEAL_PHASE_MS: '1000' };
    delete env.GROQ_API_KEY;
    delete env.MYSTERY_AI_REFILL;
    delete env.MONGODB_URI;
    const child = spawn(process.execPath, [path.join(__dirname, '..', 'app.js')], {
        cwd: path.join(__dirname, '..'), env, stdio: ['ignore', 'pipe', 'pipe']
    });
    let logs = '';
    child.logs = () => logs;
    return new Promise((resolve, reject) => {
        const timer = setTimeout(() => { child.kill('SIGKILL'); reject(new Error('server startup timeout\n' + logs.slice(-800))); }, 60000);
        child.stdout.on('data', chunk => { logs += chunk; if (String(chunk).includes(`Server started on port ${port}`)) { clearTimeout(timer); resolve(child); } });
        child.stderr.on('data', chunk => { logs += chunk; });
        child.once('exit', code => { clearTimeout(timer); reject(new Error('server exited ' + code + '\n' + logs.slice(-1500))); });
    });
}

function ack(socket, event, payload) {
    return new Promise(resolve => {
        const timer = setTimeout(() => resolve({ success: false, error: '__timeout ' + event }), 15000);
        socket.emit(event, payload, response => { clearTimeout(timer); resolve(response || {}); });
    });
}

async function makeClient(base, playerId = randomUUID()) {
    const socket = io(base, { transports: ['websocket'], forceNew: true, reconnection: false });
    await new Promise((resolve, reject) => {
        const timer = setTimeout(() => reject(new Error('connect timeout')), 15000);
        socket.once('connect', () => { clearTimeout(timer); resolve(); });
    });
    const events = [];
    socket.onAny((eventName, payload) => events.push({ eventName, payload, at: Date.now() }));
    socket.emit('initPlayer', playerId);
    return { socket, playerId, events };
}

async function waitEvent(client, eventName, predicate = null, timeoutMs = 10000, since = 0) {
    const deadline = Date.now() + timeoutMs;
    while (Date.now() < deadline) {
        const hit = client.events.find(e => e.at >= since && e.eventName === eventName && (!predicate || predicate(e.payload)));
        if (hit) return hit.payload;
        await delay(50);
    }
    throw new Error(`timeout waiting for ${eventName}`);
}

/** gameState ที่เซิร์ฟเวอร์บันทึกลง rooms.json (ความจริงฝั่ง engine) */
async function roomState(roomId, predicate, label) {
    const file = path.join(DATA_DIR, 'rooms.json');
    const deadline = Date.now() + 15000;
    while (Date.now() < deadline) {
        try {
            const rows = JSON.parse(fs.readFileSync(file, 'utf8'));
            const list = Array.isArray(rows) ? rows : Object.values(rows);
            const room = list.find(r => r && r.roomId === roomId);
            if (room && room.gameState && predicate(room.gameState)) return room.gameState;
        } catch (error) { /* ไฟล์กำลังเขียน */ }
        await delay(100);
    }
    let dump = 'missing';
    try { dump = JSON.stringify(JSON.parse(fs.readFileSync(file, 'utf8')).map(r => ({ id: r.roomId, mode: r.settings && r.settings.gameMode, status: r.gameState && r.gameState.status, phase: r.gameState && r.gameState.phase }))); } catch (error) { dump = error.message; }
    throw new Error('timeout waiting for rooms.json: ' + label + ' ' + dump);
}

async function setupRoom(host, others, gameMode, extra = {}) {
    await delay(200);
    const created = await ack(host.socket, 'createRoom', { playerId: host.playerId, name: 'reveal-' + gameMode, gameMode, maxPlayers: 8, ...extra });
    assert(created && created.success, `${gameMode}: createRoom failed ${JSON.stringify(created)}`);
    const roomId = created.roomId;
    host.socket.emit('setRoom', { roomId, playerId: host.playerId });
    for (const c of others) {
        const joined = await ack(c.socket, 'joinRoom', { roomId, playerId: c.playerId });
        assert(joined && joined.success, `${gameMode}: join failed ${JSON.stringify(joined)}`);
        c.socket.emit('setRoom', { roomId, playerId: c.playerId });
    }
    await delay(500);
    return roomId;
}

async function start(host, roomId, gameMode) {
    const started = await ack(host.socket, 'startGameFromLobby', { roomId });
    assert(started && started.success, `${gameMode}: start failed ${JSON.stringify(started)}`);
}

/** ผู้เล่นธรรมดาโดนปฏิเสธ · แอดมินได้ payload · คนอื่นไม่ได้อะไร */
async function checkReveal(mode, admin, regular, everyone) {
    const event = `${mode}_admin_reveal`;
    const since = Date.now();
    regular.socket.emit(event);
    await waitEvent(regular, `${event}_denied`, null, 8000, since);
    admin.socket.emit(event);
    const reveal = await waitEvent(admin, event, null, 8000, since);
    await delay(500);
    for (const c of everyone) {
        if (c === admin) continue;
        assert(!c.events.some(e => e.at >= since && e.eventName === event), `${mode}: ${c.playerId} must not receive the reveal`);
    }
    assert(!admin.events.some(e => e.at >= since && e.eventName === `${event}_denied`), `${mode}: admin must not be denied`);
    return reveal;
}

async function closeAll(clients) {
    for (const c of clients) {
        try { await ack(c.socket, 'leaveRoom', { playerId: c.playerId }); } catch (error) { /* ignore */ }
        c.socket.disconnect();
    }
    await delay(300);
}

/** ขอ state ของตัวเองแล้วรอจนเข้าเงื่อนไข (ความจริงฝั่งเซิร์ฟเวอร์ที่ผู้เล่นคนนั้นเห็นได้) */
async function ownState(client, requestEvent, stateEvent, roomId, predicate, label) {
    const deadline = Date.now() + 15000;
    while (Date.now() < deadline) {
        const since = Date.now();
        client.socket.emit(requestEvent, { roomId, playerId: client.playerId });
        try { return await waitEvent(client, stateEvent, s => s && predicate(s), 1500, since); } catch (error) { /* ลองใหม่ */ }
    }
    throw new Error('timeout waiting for state: ' + label);
}

async function testMystery(base, adminId) {
    const host = await makeClient(base);
    const admin = await makeClient(base, adminId);
    const p3 = await makeClient(base);
    const p4 = await makeClient(base);
    const all = [host, admin, p3, p4];
    try {
        // คนจริงล้วน (ไม่มีบอท) — ไม่งั้นเกมเป็นเกมทดสอบอยู่แล้ว ตรวจธงจาก /m ไม่ได้
        const roomId = await setupRoom(host, [admin, p3, p4], 'mystery');
        await start(host, roomId, 'mystery');
        const states = [];
        for (const c of all) states.push(await ownState(c, 'mystery_requestState', 'mystery_state', roomId, s => s.status === 'playing' && s.me, 'mystery card'));
        assert(states[1].testGame === false, 'mystery: human-only game starts as a real game');
        const killerIndex = states.findIndex(s => s.me.kind === 'killer');
        assert(killerIndex >= 0, 'mystery: one human holds the killer card');

        const since = Date.now();
        const reveal = await checkReveal('mystery', admin, host, all);
        assert(reveal.killerId === states[killerIndex].me.characterId, 'mystery: killerId matches the killer card the engine dealt');
        assert(reveal.killer && reveal.killer.seat && reveal.killer.seat.playerId === all[killerIndex].playerId, 'mystery: killer seat matches');
        assert(reveal.characters.length === 5 && reveal.characters.every(c => c.secret && c.alibi && c.motive), 'mystery: every character secret/alibi/motive');
        assert(reveal.witnesses.length === 3, 'mystery: witnesses listed');
        assert(reveal.chapters.length === 3 && reveal.chapters.every(ch => ch.privateClues.length >= 3), 'mystery: private clues for every chapter');
        assert(reveal.solution && reveal.solution.explanation && reveal.solution.killerId === reveal.killerId, 'mystery: solution explanation');
        assert(reveal.testGame === true, 'mystery: reveal says test game');
        const after = await waitEvent(admin, 'mystery_state', s => s && s.testGame === true, 8000, since);
        assert(after.testReason === 'admin-reveal', 'mystery: test reason is admin-reveal');
        const others = await ownState(host, 'mystery_requestState', 'mystery_state', roomId, s => s.status === 'playing', 'host state after /m');
        assert(others.testGame === true, 'mystery: whole game is now a test game');
        const gs = await roomState(roomId, s => s.adminPeeked === true, 'mystery adminPeeked persisted');
        assert(gs.case.solution.killerId === reveal.killerId, 'mystery: persisted engine state agrees on the killer');
        console.log('  ✓ mystery');
    } finally { await closeAll(all); }
}

async function testSpyfall(base, adminId) {
    const host = await makeClient(base);
    const admin = await makeClient(base, adminId);
    const p3 = await makeClient(base);
    const p4 = await makeClient(base);
    const all = [host, admin, p3, p4];
    try {
        const roomId = await setupRoom(host, [admin, p3, p4], 'spyfall');
        await start(host, roomId, 'spyfall');
        const states = [];
        for (const c of all) states.push(await ownState(c, 'spyfall_requestState', 'spyfallState', roomId, s => s.self && s.self.role, 'spyfall role'));
        const spyIndex = states.findIndex(s => s.self.isSpy);
        const citizen = states.find(s => !s.self.isSpy);
        const reveal = await checkReveal('spyfall', admin, host, all);
        assert(reveal.spyId === all[spyIndex].playerId, 'spyfall: spy id matches');
        assert(reveal.location && reveal.location.id === citizen.location.id, 'spyfall: location matches');
        assert(reveal.players.length === 4 && reveal.players.filter(p => p.isSpy).length === 1, 'spyfall: 4 roles, 1 spy');
        assert(states.every((s, i) => s.self.isSpy || reveal.players.find(p => p.playerId === all[i].playerId).locationRoleTitle === s.self.locationRoleTitle), 'spyfall: role titles match');
        assert(/\[Admin\]/.test(reveal.players.find(p => p.playerId === adminId).name), 'spyfall: display names used');
        console.log('  ✓ spyfall');
    } finally { await closeAll(all); }
}

async function testCodenames(base, adminId) {
    const host = await makeClient(base);
    const admin = await makeClient(base, adminId);
    const all = [host, admin];
    try {
        const roomId = await setupRoom(host, [admin], 'codenames');
        // ห้องรอ: ยังไม่มีกระดาน → ตอบว่ายังไม่มีข้อมูลลับ ไม่ throw
        const since = Date.now();
        admin.socket.emit('codenames_admin_reveal');
        const empty = await waitEvent(admin, 'codenames_admin_reveal_empty', null, 8000, since);
        assert(empty && /ยังไม่มีข้อมูลลับ/.test(empty.message), 'codenames: lobby reveal says no secret yet');
        const shuffled = await ack(host.socket, 'codenames_shuffleTeams', { roomId });
        assert(shuffled.success, 'codenames: shuffle teams ' + JSON.stringify(shuffled));
        await start(host, roomId, 'codenames');
        const states = [];
        for (const c of all) states.push(await ownState(c, 'codenames_requestState', 'codenamesState', roomId, s => s.status === 'playing' && (s.board || []).length === 25, 'codenames board'));
        // หัวหน้าทีมเห็นกุญแจ — ใช้เป็นความจริงเทียบ
        const master = states.find(s => s.board.every(card => card.color));
        assert(master, 'codenames: spymaster sees the key');
        const reveal = await checkReveal('codenames', admin, host, all);
        assert(reveal.key.length === 25, 'codenames: key has 25 entries');
        assert(reveal.key.every((card, i) => card.word === master.board[i].word && card.color === master.board[i].color), 'codenames: key matches board');
        assert(reveal.key.filter(card => card.color === 'assassin').length === 1, 'codenames: one assassin');
        console.log('  ✓ codenames');
    } finally { await closeAll(all); }
}

async function testWavelength(base, adminId) {
    const host = await makeClient(base);
    const admin = await makeClient(base, adminId);
    const p3 = await makeClient(base);
    const all = [host, admin, p3];
    try {
        const roomId = await setupRoom(host, [admin, p3], 'wavelength');
        await start(host, roomId, 'wavelength');
        const states = [];
        for (const c of all) states.push(await ownState(c, 'wavelength_requestState', 'wavelengthState', roomId, s => s.status === 'playing' && s.giverId, 'wavelength round'));
        const giverState = states.find(s => s.self && s.self.isGiver);
        assert(giverState && giverState.target != null, 'wavelength: giver sees the target');
        assert(states.filter(s => s.target != null).length === 1, 'wavelength: only the giver sees the target');
        const reveal = await checkReveal('wavelength', admin, host, all);
        assert(reveal.target === giverState.target, 'wavelength: target matches');
        assert(reveal.giverId === giverState.giverId, 'wavelength: giver matches');
        assert(reveal.phase === 'clue' && reveal.options.length === 2, 'wavelength: clue phase shows the giver card options');
        console.log('  ✓ wavelength');
    } finally { await closeAll(all); }
}

async function testParty(base, adminId) {
    const host = await makeClient(base);
    const admin = await makeClient(base, adminId);
    const p3 = await makeClient(base);
    const all = [host, admin, p3];
    try {
        const roomId = await setupRoom(host, [admin, p3], 'party');
        await start(host, roomId, 'party');
        const s3 = await ownState(p3, 'party_requestState', 'partyState', roomId, s => s.status === 'playing' && s.phase === 'question', 'party question');
        const voted = await ack(p3.socket, 'party_vote', { value: host.playerId, step: s3.step });
        assert(voted.success, 'party: p3 votes ' + JSON.stringify(voted));
        const reveal = await checkReveal('party', admin, host, all);
        assert(reveal.question && reveal.question.text === s3.question.text, 'party: question matches');
        const vote = reveal.votes.find(v => v.playerId === p3.playerId);
        assert(vote && vote.value === host.playerId && vote.targetId === host.playerId, 'party: hidden vote revealed');
        assert(reveal.tally.length === 1 && reveal.tally[0].count === 1, 'party: tally counts the vote');
        assert(reveal.waiting.length === 2, 'party: two players still to vote');
        console.log('  ✓ party');
    } finally { await closeAll(all); }
}

async function testBlackMarket(base, adminId) {
    const host = await makeClient(base);
    const admin = await makeClient(base, adminId);
    const all = [host, admin];
    try {
        const roomId = await setupRoom(host, [admin], 'blackmarket');
        const bots = await ack(host.socket, 'blackmarket_addBots', { roomId });
        assert(bots.success, 'blackmarket: add bots ' + JSON.stringify(bots));
        await delay(300);
        await start(host, roomId, 'blackmarket');
        const states = [];
        for (const c of all) states.push(await ownState(c, 'blackmarket_requestState', 'blackmarketState', roomId, s => s.playerRole && s.playerRole.id, 'blackmarket role'));
        const reveal = await checkReveal('blackmarket', admin, host, all);
        assert(reveal.players.length === states[0].players.length && reveal.players.length >= 4, 'blackmarket: every seat listed');
        all.forEach((c, i) => {
            const row = reveal.players.find(p => p.playerId === c.playerId);
            assert(row && row.role === states[i].playerRole.id && row.cash === states[i].self.cash, 'blackmarket: role and cash match for ' + c.playerId);
        });
        assert(reveal.players.every(p => p.role && p.roleTitle && Array.isArray(p.inventory) && !('socketId' in p)), 'blackmarket: every role, inventory, no socket ids');
        console.log('  ✓ blackmarket');
    } finally { await closeAll(all); }
}

async function testPoker(base, adminId) {
    const host = await makeClient(base);
    const admin = await makeClient(base, adminId);
    const all = [host, admin];
    try {
        // โต๊ะเล่นสนุก: หัวห้องธรรมดาต้องใช้ /m ไม่ได้ · แอดมินเว็บใช้ได้
        const roomId = await setupRoom(host, [admin], 'poker5', { pokerAnte: 500, pokerTableType: 'fun' });
        await start(host, roomId, 'poker5');
        const since = Date.now();
        host.socket.emit('poker_requestState', { roomId });
        admin.socket.emit('poker_requestState', { roomId });
        const hostState = await waitEvent(host, 'pokerState', s => s && s.self, 8000, since);
        const adminState = await waitEvent(admin, 'pokerState', s => s && s.self, 8000, since);
        assert(hostState.canDebug === false, 'poker: fun-table host is not offered /m');
        assert(adminState.canDebug === true, 'poker: site admin is offered /m');
        const deniedPeek = await ack(host.socket, 'poker_debug_peek', { enabled: true });
        assert(!deniedPeek.success && /แอดมินเว็บ/.test(deniedPeek.error || ''), 'poker: host peek denied ' + JSON.stringify(deniedPeek));
        const deniedCredit = await ack(host.socket, 'poker_debug_credit', { amount: 1000 });
        assert(!deniedCredit.success && /แอดมินเว็บ/.test(deniedCredit.error || ''), 'poker: host credit denied ' + JSON.stringify(deniedCredit));
        const okPeek = await ack(admin.socket, 'poker_debug_peek', { enabled: true });
        assert(okPeek.success, 'poker: admin peek allowed ' + JSON.stringify(okPeek));
        const okCredit = await ack(admin.socket, 'poker_debug_credit', { amount: 1000 });
        assert(okCredit.success, 'poker: admin credit allowed ' + JSON.stringify(okCredit));
        console.log('  ✓ poker');
    } finally { await closeAll(all); }
}

async function main() {
    const adminId = randomUUID();
    seedSiteAdmin(adminId);
    const port = await getPort();
    const base = `http://127.0.0.1:${port}`;
    const server = await bootServer(port);
    try {
        await testMystery(base, adminId);
        await testSpyfall(base, adminId);
        await testCodenames(base, adminId);
        await testWavelength(base, adminId);
        await testParty(base, adminId);
        await testBlackMarket(base, adminId);
        await testPoker(base, adminId);
        // บันทึก admin log ทุกครั้งที่แอดมินใช้ /m (ผู้เล่นที่โดนปฏิเสธไม่มี log)
        const logFile = path.join(DATA_DIR, 'serverLogs.ndjson');
        const wanted = ['mystery', 'spyfall', 'codenames', 'wavelength', 'party', 'blackmarket'].map(m => m + '_admin_reveal');
        const deadline = Date.now() + 8000;
        let text = '';
        while (Date.now() < deadline) {
            try { text = fs.readFileSync(logFile, 'utf8'); } catch (error) { text = ''; }
            if (wanted.every(event => text.includes('"' + event + '"'))) break;
            await delay(200);
        }
        assert(wanted.every(event => text.includes('"' + event + '"')), 'admin log written for every mode');
        const logs = server.logs();
        assert(!/TypeError|ReferenceError/.test(logs), 'server logged no runtime errors\n' + logs.slice(-1500));
        console.log(`✅ smoke-admin-reveal passed (${checks} checks)`);
    } catch (error) {
        console.error(server.logs().slice(-2000));
        throw error;
    } finally {
        await new Promise(resolve => { server.once('exit', resolve); server.kill('SIGTERM'); setTimeout(resolve, 5000); });
    }
}

main().then(() => process.exit(0)).catch(error => { console.error('❌', error.message); process.exit(1); });

/**
 * ปริศนาฆาตกรรม + บอททดสอบ: คนเดียว + บอท 3 ตัว เล่นจนจบผ่าน socket จริง
 *  - คนที่ไม่ใช่หัวห้องเติมบอทไม่ได้ · หัวห้องเติมได้ถึง 4 ที่นั่ง
 *  - บอทกดพร้อม · บอทผู้เล่าอ่านจบเอง · บอทไม่ข้ามช่วงคุยเอง แต่ตามคนจริงที่กดพร้อมไปต่อ · บอทโหวต
 *  - รีสตาร์ตเซิร์ฟเวอร์กลางเกม บอทยังเล่นต่อ ไม่ค้าง
 *  - เกมที่มีบอท: ไม่บันทึกสถิติ ไม่นับรอบเล่นของคดี รายงานคดีไม่ได้ · หน้าจบบอกว่าเป็นเกมทดสอบ
 *
 * รัน: npm run smoke:mystery:bots
 */
require('./isolateTestData');
const fs = require('fs');
const path = require('path');
const net = require('net');
const { spawn } = require('child_process');
const { randomUUID } = require('crypto');
const { io } = require('socket.io-client');

const delay = ms => new Promise(r => setTimeout(r, ms));
let checks = 0;
function assert(c, m) { if (!c) throw new Error(m); checks += 1; }

const BOT_ENV = { MYSTERY_BOT_MS: '150', MYSTERY_BOT_NARRATE_MS: '500' };

async function getPort() {
    return new Promise(res => {
        const s = net.createServer();
        s.listen(0, '127.0.0.1', () => { const { port } = s.address(); s.close(() => res(port)); });
    });
}
function bootServer(port) {
    const env = { ...process.env, PORT: String(port), ALLOW_LEGACY_SOCKET_IDENTITY: '1', ...BOT_ENV };
    delete env.GROQ_API_KEY;
    delete env.MYSTERY_AI_REFILL;
    delete env.MONGODB_URI;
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
    return new Promise(res => { child.once('exit', res); child.kill('SIGTERM'); });
}
function ack(s, e, p) {
    return new Promise(r => {
        const t = setTimeout(() => r({ success: false, error: '__timeout ' + e }), 15000);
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
        if (pred()) return true;
        await delay(30);
    }
    throw new Error('timeout waiting for ' + label);
}
function readJson(name) {
    const file = path.join(process.env.GAME_DATA_DIR, name);
    if (!fs.existsSync(file)) return null;
    try { return JSON.parse(fs.readFileSync(file, 'utf8')); } catch (error) { return null; }
}
function statsRows() {
    const raw = readJson('playerStats.json');
    if (!raw) return [];
    return Array.isArray(raw) ? raw : Object.values(raw);
}
function casePlays() {
    const rows = readJson('mysteryCases.json') || [];
    const map = {};
    rows.forEach(r => { map[r.caseId] = { plays: r.plays || 0, reporters: (r.reporters || []).length }; });
    return map;
}

async function makeClient(base, id = randomUUID()) {
    const socket = await conn(base);
    socket.emit('initPlayer', id);
    const client = { socket, id, state: null, phases: [] };
    socket.on('mystery_state', s => {
        client.state = s;
        const last = client.phases[client.phases.length - 1];
        if (!last || last.step !== s.step) client.phases.push({ step: s.step, phase: s.phase, players: s.players });
    });
    return client;
}

async function main() {
    const port = await getPort();
    const base = `http://127.0.0.1:${port}`;
    let server = await bootServer(port);
    let human;
    try {
        human = await makeClient(base);
        const guest = await makeClient(base);
        await delay(300);
        const created = await ack(human.socket, 'createRoom', { playerId: human.id, name: 'mystery-bots', gameMode: 'mystery', maxPlayers: 8 });
        assert(created?.success, 'สร้างห้องไม่ได้ ' + JSON.stringify(created));
        const roomId = created.roomId;
        human.socket.emit('setRoom', { roomId, playerId: human.id });
        assert((await ack(guest.socket, 'joinRoom', { roomId, playerId: guest.id }))?.success, 'guest เข้าห้องไม่ได้');
        guest.socket.emit('setRoom', { roomId, playerId: guest.id });
        await delay(300);

        const denied = await ack(guest.socket, 'mystery_addBots', { roomId, count: 3 });
        assert(denied.success === false && denied.error && !denied.error.startsWith('__timeout'), 'คนที่ไม่ใช่หัวห้องต้องเติมบอทไม่ได้ ' + JSON.stringify(denied));
        assert((await ack(guest.socket, 'leaveRoom', { roomId, playerId: guest.id }))?.success, 'guest ออกจากห้อง');
        guest.socket.disconnect();
        await delay(200);

        const added = await ack(human.socket, 'mystery_addBots', { roomId, count: 3 });
        assert(added.success && added.added === 3, 'หัวห้องเติมบอท 3 ตัว ' + JSON.stringify(added));
        const more = await ack(human.socket, 'mystery_addBots', { roomId, count: 10 });
        assert(more.success && more.added === 4, 'เติมได้ไม่เกิน 8 ที่นั่ง ' + JSON.stringify(more));
        const full = await ack(human.socket, 'mystery_addBots', { roomId, count: 1 });
        assert(full.success === false, 'ห้อง 8 คนเติมบอทอีกไม่ได้');
        // เอาบอทส่วนเกินออก: รีเซ็ตด้วยห้องใหม่ง่ายกว่า — สร้างห้องที่ 2 สำหรับเกมจริง
        assert((await ack(human.socket, 'leaveRoom', { roomId, playerId: human.id }))?.success, 'ออกจากห้องทดลองเติมบอท');
        await delay(300);

        const created2 = await ack(human.socket, 'createRoom', { playerId: human.id, name: 'mystery-bots-2', gameMode: 'mystery', maxPlayers: 8, mysteryDiscussMinutes: 3 });
        assert(created2?.success, 'สร้างห้องที่ 2 ไม่ได้');
        const room2 = created2.roomId;
        human.socket.emit('setRoom', { roomId: room2, playerId: human.id });
        await delay(300);
        const filled = await ack(human.socket, 'mystery_addBots', { roomId: room2, count: 3 });
        assert(filled.success && filled.added === 3, 'เติมบอทครบ 4 คน ' + JSON.stringify(filled));
        const before = casePlays();

        const started = await ack(human.socket, 'startGameFromLobby', { roomId: room2 });
        assert(started?.success, 'เริ่มเกม 1 คน + 3 บอทได้ ' + JSON.stringify(started));
        await waitFor(() => { human.socket.emit('mystery_requestState', { roomId: room2 }); return human.state && human.state.status === 'playing'; }, 15000, 'เกมเริ่ม');
        let s = human.state;
        assert(s.players.length === 4, 'ที่นั่ง 4');
        assert(s.players.filter(p => p.isBot).length === 3, 'บอท 3 ที่นั่งมีเครื่องหมาย isBot');
        assert(s.players.filter(p => p.isBot).every(p => p.online), 'บอทแสดงว่าออนไลน์');
        assert(s.testGame === true, 'state บอกว่าเป็นเกมทดสอบ');
        assert(s.me && s.me.characterId, 'คนจริงได้การ์ดตัวละคร');
        const caseId = s.case.id;

        // reveal: บอทพร้อมเอง (คนจริงยังไม่กด)
        await waitFor(() => human.state.phase === 'reveal' && human.state.players.filter(p => p.isBot && p.ready).length === 3, 8000, 'บอทกดพร้อมเอง');
        assert(human.state.phase === 'reveal', 'ยังรอคนจริงพร้อม');
        assert((await ack(human.socket, 'mystery_ready', { step: human.state.step })).success, 'คนจริงกดพร้อม');
        await waitFor(() => human.state.phase === 'narrate', 5000, 'เข้าบทที่ 1');

        let botNarrations = 0;
        let restarted = false;
        for (let chapter = 1; chapter <= 3; chapter += 1) {
            s = human.state;
            assert(s.phase === 'narrate' && s.chapter === chapter, `บท ${chapter} ช่วงเล่า ได้ ${s.phase}/${s.chapter}`);
            const narrator = s.players.find(p => p.playerId === s.narratorId);
            if (narrator.isBot) {
                botNarrations += 1;
                if (!restarted) {
                    // รีสตาร์ตกลางเกมตอนบอทเป็นผู้เล่า: ต้องเล่นต่อได้ ไม่ค้าง
                    restarted = true;
                    human.socket.disconnect();
                    await stopServer(server);
                    server = await bootServer(port);
                    const back = await makeClient(base, human.id);
                    await delay(200);
                    back.socket.emit('setRoom', { roomId: room2, playerId: human.id });
                    human = back;
                    await waitFor(() => { human.socket.emit('mystery_requestState', { roomId: room2 }); return !!human.state; }, 10000, 'state หลังรีสตาร์ต');
                    assert(human.state.players.filter(p => p.isBot).length === 3, 'บอทยังอยู่หลังรีสตาร์ต');
                } else {
                    // คนจริงต้องมีเวลาอ่านก่อนบอทกดอ่านจบ
                    await delay(150);
                    assert(human.state.phase === 'narrate', 'บอทผู้เล่าไม่กดทันที');
                }
                await waitFor(() => human.state.phase !== 'narrate' || human.state.chapter !== chapter, 10000, `บอทผู้เล่าอ่านบท ${chapter} จบ`);
            } else {
                assert((await ack(human.socket, 'mystery_narrated', { step: s.step })).success, 'คนจริงอ่านจบ');
            }
            // discuss: บอทไม่ข้ามเอง (ให้คนอ่านเบาะแส) — คนจริงกด "พร้อมไปต่อ" แล้วบอทตาม = 4/4 ไปต่อทันที
            await waitFor(() => human.state.phase === 'discuss' && human.state.chapter === chapter, 5000, 'เข้าช่วงคุย');
            await delay(900); // นานกว่า MYSTERY_BOT_MS หลายเท่า
            assert(human.state.phase === 'discuss' && human.state.chapter === chapter, `บท ${chapter}: บอทไม่ข้ามช่วงคุยเอง`);
            assert(!human.state.players.some(p => p.isBot && p.skip), `บท ${chapter}: บอทยังไม่กดพร้อมไปต่อก่อนคนจริง`);
            const skipAt = Date.now();
            assert((await ack(human.socket, 'mystery_skip', { step: human.state.step })).success, 'คนจริงกดพร้อมไปต่อ');
            await waitFor(() => human.state.phase !== 'discuss' && (human.state.chapter > chapter || human.state.phase === 'vote'), 3000, `บอทตามแล้วไปต่อ บท ${chapter}`);
            assert(Date.now() - skipAt < 2000, `บท ${chapter}: ไปต่อทันทีหลังคนจริงกด (${Date.now() - skipAt}ms)`);
        }
        assert(botNarrations >= 2, 'บอทเป็นผู้เล่าอย่างน้อย 2 บท ได้ ' + botNarrations);
        assert(restarted, 'ได้ทดสอบรีสตาร์ตกลางเกม');

        // vote: บอทโหวตเอง แล้วรอคนจริง
        assert(human.state.phase === 'vote', 'เข้าช่วงโหวต');
        await waitFor(() => human.state.players.filter(p => p.isBot && p.voted).length === 3, 8000, 'บอทโหวตครบ');
        assert(human.state.status === 'playing', 'ยังรอคนจริงโหวต');
        const option = human.state.voteOptions[0];
        assert((await ack(human.socket, 'mystery_vote', { step: human.state.step, characterId: option.id })).success, 'คนจริงโหวต');
        await waitFor(() => human.state.status === 'finished', 8000, 'เกมจบ');
        const end = human.state;
        assert(end.result.reason === 'vote', 'จบด้วยการโหวต');
        assert(Object.values(end.result.tally).reduce((a, b) => a + b, 0) === 4, 'นับ 4 เสียง');
        assert(end.testGame === true, 'หน้าจบรู้ว่าเป็นเกมทดสอบ');
        assert(end.case.id === caseId, 'คดีเดิม');

        const rep = await ack(human.socket, 'mystery_report', {});
        assert(rep.success === false, 'เกมทดสอบรายงานคดีไม่ได้ ' + JSON.stringify(rep));

        await delay(1200);
        const row = statsRows().find(r => r.playerId === human.id);
        assert(!row || !(row.modeStats?.mystery?.games > 0), 'ไม่บันทึกสถิติ mystery ของเกมที่มีบอท');
        assert(!row || !(row.gameHistory || []).some(h => h.mode === 'mystery'), 'ไม่มีประวัติเกม mystery');
        assert(!statsRows().some(r => String(r.playerId).startsWith('bot_')), 'บอทไม่มีสถิติ');
        const after = casePlays();
        const playsBefore = before[caseId] ? before[caseId].plays : 0;
        const playsAfter = after[caseId] ? after[caseId].plays : 0;
        assert(playsAfter === playsBefore, `ไม่นับรอบเล่นของคดีในเกมทดสอบ (${playsBefore} → ${playsAfter})`);
        assert(!(after[caseId] && after[caseId].reporters > (before[caseId] ? before[caseId].reporters : 0)), 'ไม่มีผู้รายงานเพิ่ม');
        assert(!/\[mystery\][^\n]*failed/.test(server.logs()), 'ไม่มี error mystery ใน log');

        // โต๊ะผสม 2 คน + 2 บอท: คนแรกกดพร้อมไปต่อ บอทต้องไม่โหวตทับคนที่ยังอ่านอยู่ — รอคนจริงครบทุกคนก่อน
        {
            const a = await makeClient(base);
            const b = await makeClient(base);
            await delay(300);
            const mixed = await ack(a.socket, 'createRoom', { playerId: a.id, name: 'mystery-mixed', gameMode: 'mystery', maxPlayers: 8, mysteryDiscussMinutes: 3 });
            assert(mixed?.success, 'สร้างห้องโต๊ะผสมไม่ได้');
            const rid = mixed.roomId;
            a.socket.emit('setRoom', { roomId: rid, playerId: a.id });
            assert((await ack(b.socket, 'joinRoom', { roomId: rid, playerId: b.id }))?.success, 'คนที่ 2 เข้าห้องไม่ได้');
            b.socket.emit('setRoom', { roomId: rid, playerId: b.id });
            await delay(300);
            assert((await ack(a.socket, 'mystery_addBots', { roomId: rid, count: 2 }))?.added === 2, 'เติมบอท 2 ตัว');
            assert((await ack(a.socket, 'startGameFromLobby', { roomId: rid }))?.success, 'เริ่มโต๊ะผสม');
            const both = [a, b];
            await waitFor(() => { both.forEach(c => c.socket.emit('mystery_requestState', { roomId: rid })); return both.every(c => c.state && c.state.phase === 'reveal'); }, 15000, 'โต๊ะผสมเริ่ม');
            for (const c of both) assert((await ack(c.socket, 'mystery_ready', { step: c.state.step })).success, 'คนจริงพร้อม');
            await waitFor(() => a.state.phase === 'narrate', 8000, 'โต๊ะผสมเข้าบท 1');
            const narr = both.find(c => c.id === a.state.narratorId);
            if (narr) assert((await ack(narr.socket, 'mystery_narrated', { step: narr.state.step })).success, 'คนจริงอ่านจบ');
            await waitFor(() => a.state.phase === 'discuss', 15000, 'โต๊ะผสมเข้าช่วงคุย');
            assert((await ack(a.socket, 'mystery_skip', { step: a.state.step })).success, 'คนแรกกดพร้อมไปต่อ');
            await delay(1200);
            assert(a.state.phase === 'discuss', 'คนเดียวกด + บอท 2 ต้องไม่ข้ามช่วงคุยของคนที่ยังอ่านอยู่');
            assert(!a.state.players.some(p => p.isBot && p.skip), 'บอทยังไม่ตามจนคนจริงกดครบ');
            assert((await ack(b.socket, 'mystery_skip', { step: b.state.step })).success, 'คนที่สองกดพร้อมไปต่อ');
            await waitFor(() => a.state.phase !== 'discuss', 3000, 'คนจริงครบแล้วไปต่อ');
            both.forEach(c => c.socket.disconnect());
        }

        human.socket.disconnect();
        console.log(`MYSTERY_BOTS OK (${checks} checks) · บอทพร้อม/เล่า/ข้าม/โหวต · รีสตาร์ตไม่ค้าง · ไม่นับสถิติ/คดี`);
    } finally {
        try { if (human) human.socket.disconnect(); } catch (e) { /* ignore */ }
        await stopServer(server).catch(() => {});
    }
}

main().then(() => process.exit(0)).catch(error => { console.error('MYSTERY_BOTS FAILED:', error.message); process.exit(1); });

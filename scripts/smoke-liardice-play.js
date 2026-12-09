/**
 * เต๋าโกหก: เล่นจริงผ่าน socket กับเซิร์ฟเวอร์ที่ spawn เอง (data ชั่วคราว)
 *  A) คน 1 + บอท 5 เล่นจนจบ · step เก่า/ไม่ส่ง step/หน้า 1/โกหกตาแรก/กดเบิ้ล ถูกปฏิเสธ · เต๋าคนอื่นไม่หลุด · ไม่นับสถิติ
 *  B) คน 2 ไม่มีบอท: คนหนึ่งหลุด/รีเฟรชแล้วต่อกลับ = เกมไม่ล้ม · สั่งพร้อมกันผ่านเฉพาะเจ้าของตา
 *     · เล่นจนจบ บันทึกสถิติครั้งเดียว (อันดับ · resultId)
 *  C) คนออกจริง: 3 คน คนที่ถึงตาออก = เต๋าเขาออกจากโต๊ะ เกมเดินต่อ · ออกจนเหลือคนเดียว = ชนะปกติ นับสถิติ
 *     · 2 คน คนหนึ่งออก = จบ "มีคนออก" ไม่นับสถิติ
 *  D) /m: คนธรรมดา (หัวห้องด้วย) โดนปฏิเสธ · แอดมินเว็บเห็นเต๋าทุกคน (ส่งเฉพาะคนขอ) · ตั้งเต๋า · เอา/ให้เต๋า
 *     · ข้ามเวลา · บอทเล่นแทน · จบรอบ · ห้องไม่ได้ยินอะไร · คำสั่งทดสอบไม่นับสถิติ · แค่เปิดดูเต๋ายังนับสถิติ
 *  E) หมดเวลา: ไม่มีใครกด = เล่นแทน (ทายเปิด → โกหก/ทายต่อ) เกมเดินเองไม่ค้าง
 *  F) รีสตาร์ต (SIGTERM) กลางตา และระหว่างเปิดถ้วย: บูตใหม่แล้วตา/เต๋า/step เดิม · รอบที่เปิดถ้วยปิดครั้งเดียว (เต๋าไม่ถูกหักซ้ำ)
 *  G) ในโปรเซส: ปิดช่วงเปิดถ้วยซ้ำไม่มีผล · นาฬิกา/บอทค้างจากตาเก่าไม่เล่นแทนตาใหม่ · เดินหน้าพลาดถอยห่าง · สถิติกันนับซ้ำ
 *
 * รัน: npm run smoke:liardice:play
 */
require('./isolateTestData');
// บอทในโปรเซส (ส่วน G) ต้องเร็ว — ตั้งก่อน require runtime · เซิร์ฟเวอร์ที่ spawn ใช้ FAST_ENV ทับอีกที
process.env.LIARDICE_BOT_DELAY_MS = '150';
process.env.LIARDICE_BOT_JITTER_MS = '1';
const fs = require('fs');
const path = require('path');
const net = require('net');
const { spawn } = require('child_process');
const { randomUUID } = require('crypto');
const { io } = require('socket.io-client');
const engine = require('../games/liarDiceEngine');

const DATA_DIR = process.env.GAME_DATA_DIR;
const delay = ms => new Promise(r => setTimeout(r, ms));
let checks = 0;
function assert(c, m) { if (!c) throw new Error(m); checks += 1; }

const FAST_ENV = { LIARDICE_REVEAL_MS: '300', LIARDICE_BOT_DELAY_MS: '40', LIARDICE_BOT_JITTER_MS: '20' };
const MODE = 'liardice';
const OK_RACE = /จังหวะ|ยังไม่ถึงตา|จบแล้ว|เปิดถ้วย|ทายไม่ได้|ไม่ได้อยู่ในโต๊ะ/;

async function getPort() {
    return new Promise(res => {
        const s = net.createServer();
        s.listen(0, '127.0.0.1', () => { const { port } = s.address(); s.close(() => res(port)); });
    });
}
function bootServer(port, extraEnv = {}) {
    const env = { ...process.env, PORT: String(port), ALLOW_LEGACY_SOCKET_IDENTITY: '1', ...FAST_ENV, ...extraEnv };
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
function stopServer(child, signal = 'SIGTERM') {
    return new Promise(res => {
        if (!child || child.exitCode !== null) return res();
        const t = setTimeout(() => { try { child.kill('SIGKILL'); } catch (e) { /* ปิดแล้ว */ } }, 15000);
        child.once('exit', () => { clearTimeout(t); res(); });
        child.kill(signal);
    });
}
function ack(s, e, p) {
    return new Promise(r => {
        const t = setTimeout(() => r({ success: false, error: '__timeout ' + e }), 15000);
        s.emit(e, p, x => { clearTimeout(t); r(x || {}); });
    });
}
async function waitFor(pred, ms = 20000, label = 'condition') {
    const until = Date.now() + ms;
    while (Date.now() < until) {
        if (pred()) return true;
        await delay(30);
    }
    throw new Error('timeout waiting for ' + label);
}
async function waitEvent(client, eventName, since, ms = 8000) {
    const until = Date.now() + ms;
    while (Date.now() < until) {
        const hit = client.events.find(e => e.at >= since && e.eventName === eventName);
        if (hit) return hit;
        await delay(30);
    }
    throw new Error('timeout waiting for ' + eventName);
}
function readJson(name) {
    const file = path.join(DATA_DIR, name);
    if (!fs.existsSync(file)) return null;
    try { return JSON.parse(fs.readFileSync(file, 'utf8')); } catch (error) { return null; }
}
function statsOf(playerId) {
    const raw = readJson('playerStats.json');
    if (!raw) return null;
    const rows = Array.isArray(raw) ? raw : Object.values(raw);
    return rows.find(r => r && r.playerId === playerId) || null;
}
const ldGames = id => ((statsOf(id) || {}).modeStats || {}).liardice?.games || 0;
function seedSiteAdmin(playerId) {
    fs.mkdirSync(DATA_DIR, { recursive: true });
    const file = path.join(DATA_DIR, 'players.json');
    let players = {};
    try { players = JSON.parse(fs.readFileSync(file, 'utf8')); } catch (error) { players = {}; }
    const now = new Date().toISOString();
    players[playerId] = { playerId, playerName: 'DiceBoss', color: '#e74c3c', avatar: '👤', avatarFrame: 'none', isSiteAdmin: true, createdAt: now, lastSeen: now };
    fs.writeFileSync(file, JSON.stringify(players, null, 2));
}

async function makeClient(base, id = randomUUID()) {
    const socket = io(base, { transports: ['websocket'], forceNew: true, reconnection: false });
    await new Promise((r, j) => {
        const t = setTimeout(() => j(new Error('connect timeout')), 15000);
        socket.once('connect', () => { clearTimeout(t); r(); });
    });
    const client = { socket, id, state: null, states: [], events: [] };
    socket.onAny((eventName, payload) => {
        client.events.push({ eventName, payload, at: Date.now() });
        // ทุก event อื่นนอกจาก state ของตัวเอง/reveal ของแอดมิน ต้องไม่มีหน้าเต๋าเลย (roomUpdate, แชท, log ฯลฯ)
        if (eventName !== 'liardice_state' && eventName !== 'liardice_admin_reveal' && payload !== undefined) {
            assert(!/"dice"\s*:\s*\[/.test(JSON.stringify(payload) || ''), `event ${eventName} มีหน้าเต๋าหลุด`);
        }
    });
    socket.on('liardice_state', s => {
        if (!s) return;
        assertNoDiceLeak(s, 'state ของ ' + id.slice(0, 6));
        client.state = s;
        client.states.push(s);
    });
    socket.emit('initPlayer', id);
    await delay(150);
    return client;
}
async function setupRoom(base, players, name) {
    const host = players[0];
    const created = await ack(host.socket, 'createRoom', { playerId: host.id, name: name || 'liardice-smoke', gameMode: MODE, maxPlayers: 6 });
    assert(created && created.success, `สร้างห้องไม่ได้ ${JSON.stringify(created)}`);
    const roomId = created.roomId;
    host.socket.emit('setRoom', { roomId, playerId: host.id });
    for (const p of players.slice(1)) {
        const joined = await ack(p.socket, 'joinRoom', { roomId, playerId: p.id });
        assert(joined && joined.success, `join ไม่ได้ ${JSON.stringify(joined)}`);
        p.socket.emit('setRoom', { roomId, playerId: p.id });
    }
    await delay(400);
    return roomId;
}
async function startGame(roomId, host, players) {
    const started = await ack(host.socket, 'startGameFromLobby', { roomId });
    assert(started && started.success, `เริ่มเกมไม่ได้ ${JSON.stringify(started)}`);
    await waitFor(() => {
        players.forEach(p => p.socket.emit('liardice_requestState', { roomId }));
        return players.every(p => p.state && p.state.status === 'playing' && p.state.round >= 1);
    }, 15000, 'ทุกคนได้ state เกมที่เริ่มแล้ว');
}

/**
 * เต๋าคนอื่นต้องไม่อยู่ใน state ก่อนเปิดถ้วย: ที่นั่งมีแค่ diceCount · reveal มีเฉพาะช่วงเปิดถ้วย
 * · ประวัติรอบมีเฉพาะรอบที่เปิดถ้วยแล้ว · ไม่มีร่องรอย /m
 */
function assertNoDiceLeak(s, label) {
    if (s.mode !== MODE) return;
    assert((s.players || []).every(p => !('dice' in p)), `${label}: ที่นั่งมีหน้าเต๋า`);
    if (s.phase === 'bidding') {
        assert(s.reveal === null, `${label}: ช่วงทายมี reveal`);
        assert((s.rounds || []).every(r => r.round < s.round), `${label}: ประวัติรอบที่ยังไม่เปิดถ้วยหลุด`);
    }
    const json = JSON.stringify(s);
    assert(!/debugUsed|"ranked"|"resultId"|"eliminated"/.test(json), `${label}: state มีข้อมูลหลังบ้าน`);
}

/** ตัดสินใจแบบง่าย (เหมือนบอท): ที่ทาย > คาดการณ์ = โกหก · ไม่งั้นทายต่ำสุด */
function chooseMove(s) {
    const a = s.availableActions;
    if (a.canCall && s.bid) {
        const own = s.self.dice;
        const unknown = s.totalDice - own.length;
        const expected = own.filter(d => d === s.bid.face || d === 1).length + unknown / 3;
        if (!a.canBid || s.bid.quantity > expected) return { event: 'liardice_call', payload: {} };
    }
    if (a.canBid) return { event: 'liardice_bid', payload: { quantity: a.minBid.quantity, face: a.minBid.face } };
    return null;
}

async function drive(client, label, { until = 180000, onTick } = {}) {
    const acted = new Set();
    const seen = { bids: 0, calls: 0 };
    const deadline = Date.now() + until;
    while (Date.now() < deadline) {
        const s = client.state;
        if (onTick) await onTick(s);
        if (s && s.status === 'finished') break;
        if (s && s.phase === 'bidding' && s.self && s.self.isTurn && !acted.has(s.step)) {
            acted.add(s.step);
            const move = chooseMove(s);
            if (move) {
                const r = await ack(client.socket, move.event, { ...move.payload, step: s.step });
                if (r.success) seen[move.event === 'liardice_call' ? 'calls' : 'bids'] += 1;
                else assert(OK_RACE.test(r.error || ''), `${label}: คำสั่งล้ม ${JSON.stringify(r)}`);
            }
        }
        await delay(20);
    }
    assert(client.state && client.state.status === 'finished', `${label}: เกมไม่จบ phase=${client.state && client.state.phase} round=${client.state && client.state.round}`);
    return seen;
}

function assertFinished(fin, n, label) {
    assert(fin.phase === 'finished' && fin.winner && !fin.abandoned, `${label}: จบมีผู้ชนะ`);
    assert(fin.standings.length === n && fin.standings.map(r => r.rank).join() === Array.from({ length: n }, (_, i) => i + 1).join(), `${label}: อันดับครบ 1..${n}`);
    assert(fin.standings[0].playerId === fin.winner.playerId && fin.standings[0].dice > 0 && fin.standings.slice(1).every(r => r.dice === 0), `${label}: อันดับ 1 = คนสุดท้ายที่มีเต๋า`);
    assert(fin.rounds.length >= 1 && fin.rounds.every(r => r.dice.length >= 2 && r.loserId && typeof r.count === 'number'), `${label}: ประวัติรอบครบ`);
    fin.rounds.forEach(r => {
        const count = r.dice.reduce((n, d) => n + d.dice.filter(x => x === r.bid.face || x === 1).length, 0);
        assert(count === r.count, `${label}: นับเต๋ารอบ ${r.round} ตรง`);
        const truth = count >= r.bid.quantity;
        assert(r.outcome === (truth ? 'truth' : 'lie') && r.loserId === (truth ? r.callerId : r.bidderId), `${label}: ผู้แพ้รอบ ${r.round} ถูกกติกา (เท่ากับที่ทาย = คนโกหกแพ้)`);
    });
}

async function scenarioBots(base) {
    const human = await makeClient(base);
    const roomId = await setupRoom(base, [human], 'liardice-bots');
    const outsider = await makeClient(base);
    const denied = await ack(outsider.socket, 'liardice_addBots', { roomId, count: 1 });
    assert(denied.success === false, 'คนนอกห้อง/ไม่ใช่หัวห้องเพิ่มบอทไม่ได้');
    outsider.socket.close();
    const added = await ack(human.socket, 'liardice_addBots', { roomId, count: 9 });
    assert(added.success && added.added === 5, `หัวห้องเพิ่มบอทได้ถึง 6 ที่นั่ง ${JSON.stringify(added)}`);
    const page = await fetch(`${base}/game/${roomId}?playerId=${encodeURIComponent(human.id)}`, { redirect: 'manual' });
    assert(page.status === 302 || page.status === 200, `หน้าเกมก่อนเริ่มไม่ 500 (${page.status})`);
    await startGame(roomId, human, [human]);
    const late = await ack(human.socket, 'liardice_addBots', { roomId, count: 1 });
    assert(late.success === false, 'เริ่มเกมแล้วเพิ่มบอทไม่ได้');
    const s0 = human.state;
    assert(s0.mode === MODE && s0.players.length === 6 && s0.players.filter(p => p.isBot).length === 5 && s0.hasBots === true, 'คน 1 บอท 5');
    assert(s0.self.dice.length === 5 && s0.self.dice.every(d => d >= 1 && d <= 6) && s0.totalDice === 30, 'คนละ 5 ลูก รวม 30');
    assert(s0.players.every(p => p.diceCount === 5), 'ทุกที่นั่งเห็นแค่จำนวนเต๋า');
    const html = await (await fetch(`${base}/game/${roomId}?playerId=${encodeURIComponent(human.id)}`)).text();
    assert(html.includes('id="liardice-board"') && html.includes('liardice_requestState'), 'หน้าเกม render กระดานเต๋าโกหก (ชั่วคราว)');
    assert(!/debugUsed|"eliminated"/.test(html), 'หน้าเกมไม่ฝังข้อมูลหลังบ้าน');

    // ถึงตาคนจริงเมื่อไร ลองคำสั่งผิดก่อน (state ไม่ขยับ)
    await waitFor(() => human.state.self.isTurn || human.state.status === 'finished', 30000, 'ถึงตาคนจริง');
    if (human.state.self.isTurn) {
        const s = human.state;
        const step = s.step;
        let r = await ack(human.socket, 'liardice_bid', { quantity: 30, face: 6, step: step - 1 });
        assert(r.success === false && /จังหวะ/.test(r.error), 'step เก่าถูกปฏิเสธ ' + JSON.stringify(r));
        r = await ack(human.socket, 'liardice_bid', { quantity: 30, face: 6 });
        assert(r.success === false && /จังหวะ/.test(r.error), 'ไม่ส่ง step ถูกปฏิเสธ');
        r = await ack(human.socket, 'liardice_bid', { quantity: 29, face: 1, step });
        assert(r.success === false && /2–6/.test(r.error), 'ทายหน้า 1 ไม่ได้ ' + JSON.stringify(r));
        for (const bad of [{ quantity: 'x', face: 3 }, { quantity: 31, face: 3 }, { quantity: { a: 1 }, face: 3 }, { quantity: 3, face: true }]) {
            r = await ack(human.socket, 'liardice_bid', { ...bad, step });
            assert(r.success === false && r.step === step, 'จำนวน/หน้าแปลกถูกปฏิเสธ ' + JSON.stringify([bad, r]));
        }
        if (!s.bid) {
            r = await ack(human.socket, 'liardice_call', { step });
            assert(r.success === false && /ตาแรก/.test(r.error), 'ตาแรกของรอบโกหกไม่ได้ ' + JSON.stringify(r));
        }
        const min = s.availableActions.minBid;
        const [a, b] = await Promise.all([
            ack(human.socket, 'liardice_bid', { quantity: min.quantity, face: min.face, step }),
            ack(human.socket, 'liardice_bid', { quantity: min.quantity, face: min.face, step })
        ]);
        assert([a, b].filter(x => x.success).length === 1, 'กดทายเบิ้ลผ่านครั้งเดียว ' + JSON.stringify([a, b]));
        await waitFor(() => human.state.step > step && human.state.bids.some(x => x.playerId === human.id), 5000, 'เห็นที่ทายของตัวเองในแถว');
    }

    const seen = await drive(human, 'bots');
    const fin = human.state;
    assertFinished(fin, 6, 'bots');
    assert(fin.rounds.length === 30 - fin.standings[0].dice, `รอบละเสียเต๋า 1 ลูก: 30 ลูก − เต๋าผู้ชนะ = จำนวนรอบ (${fin.rounds.length})`);
    await delay(800);
    assert(ldGames(human.id) === 0, 'เกมที่มีบอทไม่บันทึกสถิติ');
    human.socket.close();
    console.log(`  ✓ คน 1 + บอท 5 จบ ${fin.rounds.length} รอบ (คนทาย ${seen.bids} · โกหก ${seen.calls}) ไม่นับสถิติ`);
}

async function scenarioHumans(base) {
    let p1 = await makeClient(base);
    let p2 = await makeClient(base);
    const roomId = await setupRoom(base, [p1, p2], 'liardice-humans');
    await startGame(roomId, p1, [p1, p2]);
    assert(p1.state.hasBots === false && p1.state.totalDice === 10, '2 คน คนละ 5 ลูก');
    const turnOwner = p1.state.turn.playerId === p1.id ? p1 : p2;
    const other = turnOwner === p1 ? p2 : p1;
    let r = await ack(other.socket, 'liardice_bid', { quantity: 1, face: 2, step: other.state.step });
    assert(r.success === false && /ยังไม่ถึงตา/.test(r.error), 'ไม่ใช่ตาทายไม่ได้ ' + JSON.stringify(r));
    const step = turnOwner.state.step;
    const [x, y] = await Promise.all([
        ack(turnOwner.socket, 'liardice_bid', { quantity: 1, face: 3, step }),
        ack(other.socket, 'liardice_bid', { quantity: 1, face: 4, step })
    ]);
    assert(x.success && !y.success, 'สั่งพร้อมกัน ผ่านเฉพาะเจ้าของตา');

    // p2 หลุด/รีเฟรช: ปิด socket แล้วต่อกลับ — ที่นั่งไม่ถูกตีว่าออก เกมไม่ล้ม เต๋าเดิม
    const p2Id = p2.id;
    const p2Dice = p2.state.self.dice.join();
    p2.socket.close();
    await delay(1500);
    p1.socket.emit('liardice_requestState', { roomId });
    await delay(300);
    assert(p1.state.status === 'playing' && !p1.state.abandoned, 'อีกคนหลุด เกมยังเล่นต่อ');
    assert(p1.state.players.find(p => p.playerId === p2Id).left === false, 'คนหลุดไม่ถูกตีว่าออกจากโต๊ะ');
    const refreshed = await fetch(`${base}/game/${roomId}?playerId=${encodeURIComponent(p2Id)}`);
    assert(refreshed.status === 200, 'รีเฟรชหน้าเกมได้ ' + refreshed.status);
    p2 = await makeClient(base, p2Id);
    p2.socket.emit('setRoom', { roomId, playerId: p2Id });
    await waitFor(() => {
        p2.socket.emit('liardice_requestState', { roomId });
        return p2.state && p2.state.self && p2.state.self.dice.length === 5;
    }, 8000, 'ต่อกลับแล้วได้เต๋าเดิม');
    assert(p2.state.status === 'playing' && p2.state.self.left === false && !p2.state.abandoned, 'ต่อกลับ: ยังเป็นผู้เล่น เกมไม่ล้ม');
    if (p2.state.round === 1) assert(p2.state.self.dice.join() === p2Dice, 'ต่อกลับ: เต๋าใต้ถ้วยเดิม');

    await Promise.all([drive(p1, 'humans/p1'), drive(p2, 'humans/p2')]);
    const fin = p1.state;
    assertFinished(fin, 2, 'humans');
    assert(fin.rounds.length === 10 - fin.standings[0].dice, `2 คน 10 ลูก − เต๋าผู้ชนะ = จำนวนรอบ (${fin.rounds.length})`);
    const winnerId = fin.winner.playerId;
    const loserId = winnerId === p1.id ? p2.id : p1.id;
    await waitFor(() => ldGames(winnerId) === 1 && ldGames(loserId) === 1, 8000, 'บันทึกสถิติคนจริง 2 คน');
    await delay(1500);
    const w = statsOf(winnerId);
    const l = statsOf(loserId);
    assert(w.modeStats.liardice.games === 1 && w.modeStats.liardice.wins === 1 && w.modeStats.liardice.losses === 0, 'ผู้ชนะได้ 1 ชนะ (ครั้งเดียว) ' + JSON.stringify(w.modeStats.liardice));
    assert(l.modeStats.liardice.games === 1 && l.modeStats.liardice.wins === 0 && l.modeStats.liardice.losses === 1, 'ผู้แพ้ได้ 1 แพ้ (ครั้งเดียว)');
    const hist = (w.gameHistory || []).filter(e => e.mode === MODE);
    assert(hist.length === 1 && hist[0].won === true && hist[0].rank === 1 && /^liardice:/.test(hist[0].resultId || '') && /เต๋าโกหก/.test(hist[0].resultText || ''), 'ประวัติเกมเดียว พร้อม resultId ' + JSON.stringify(hist));
    const lh = (l.gameHistory || []).filter(e => e.mode === MODE);
    assert(lh.length === 1 && lh[0].rank === 2 && lh[0].resultId === hist[0].resultId, 'ผู้แพ้อันดับ 2 resultId เดียวกัน');
    p1.socket.close(); p2.socket.close();
    console.log('  ✓ คน 2 คน: หลุด/รีเฟรชแล้วต่อกลับเกมไม่ล้ม · จบแล้วบันทึกสถิติครั้งเดียว (อันดับ + resultId)');
}

/** 3 คน: คนที่ถึงตาออกจริง = เต๋าเขาออก รอบเป็นโมฆะ เกมเดินต่อ · ออกจนเหลือคนเดียว = ชนะปกติ · 2 คน = จบ "มีคนออก" */
async function scenarioLeavers(base) {
    const ps = [await makeClient(base), await makeClient(base), await makeClient(base)];
    const roomId = await setupRoom(base, ps, 'liardice-leave3');
    await startGame(roomId, ps[0], ps);
    const s = ps[0].state;
    const leaver = ps.find(p => p.id === s.turn.playerId);
    const stay = ps.filter(p => p !== leaver);
    const roundBefore = s.round;
    const left = await ack(leaver.socket, 'leaveRoom', { roomId });
    assert(left.success !== false, 'คนที่ถึงตาออกจากห้อง');
    await waitFor(() => (stay[0].state.players.find(p => p.playerId === leaver.id) || {}).left === true, 8000, 'ที่นั่งคนออกเป็นออกแล้ว');
    const after = stay[0].state;
    const seat = after.players.find(p => p.playerId === leaver.id);
    assert(after.status === 'playing' && !after.abandoned && seat.diceCount === 0 && seat.out, '3 คน คนถึงตาออก: เต๋าเขาออกจากโต๊ะ เกมเดินต่อ');
    assert(after.totalDice === 10 && after.round === roundBefore + 1 && after.bids.length === 0, 'รอบเป็นโมฆะ ทอยใหม่ ไม่มีใครเสียเต๋า');
    assert(stay.some(p => p.id === after.turn.playerId), 'ตาไปคนที่ยังอยู่');
    // อีกคนออก → เหลือผู้มีเต๋าคนเดียว = ชนะปกติ (คนจริงล้วน ไม่ใช้ /m) นับสถิติ
    const second = stay[1];
    assert((await ack(second.socket, 'leaveRoom', { roomId })).success !== false, 'คนที่สองออก');
    await waitFor(() => stay[0].state.status === 'finished', 8000, 'เหลือคนเดียว = จบ');
    const fin = stay[0].state;
    assert(!fin.abandoned && fin.winner && fin.winner.playerId === stay[0].id, 'คนสุดท้ายที่อยู่ชนะ ' + JSON.stringify(fin.winner));
    assert(fin.standings[1].playerId === second.id && fin.standings[2].playerId === leaver.id, 'อันดับตามลำดับออก (ออกทีหลัง = อันดับดีกว่า)');
    await waitFor(() => ldGames(stay[0].id) === 1, 8000, 'ชนะเพราะคนออกหมด นับสถิติ');
    ps.forEach(p => p.socket.close());

    // 2 คน: ออกจริง = จบ "มีคนออก" ไม่นับสถิติ
    const p1 = await makeClient(base);
    const p2 = await makeClient(base);
    const roomId2 = await setupRoom(base, [p1, p2], 'liardice-leave2');
    await startGame(roomId2, p1, [p1, p2]);
    assert((await ack(p2.socket, 'leaveRoom', { roomId: roomId2 })).success !== false, 'p2 ออกจากห้อง');
    await waitFor(() => p1.state.status === 'finished', 8000, 'เกม 2 คนมีคนออก = จบ');
    assert(p1.state.abandoned === true && /ออก/.test(p1.state.finishReason || '') && !p1.state.winner, 'จบแบบ "มีคนออก" ' + p1.state.finishReason);
    await delay(800);
    assert(ldGames(p1.id) === 0 && ldGames(p2.id) === 0, 'มีคนออก (2 คน) ไม่นับสถิติ');
    p1.socket.close(); p2.socket.close();
    console.log('  ✓ คนออก: 3 คน เต๋าคนออกถูกเอาออก เกมเดินต่อ · เหลือคนเดียว = ชนะ · 2 คน = จบ "มีคนออก" ไม่นับสถิติ');
}

async function adminReveal(admin) {
    const since = Date.now();
    admin.socket.emit('liardice_admin_reveal');
    return (await waitEvent(admin, 'liardice_admin_reveal', since)).payload;
}

async function scenarioAdmin(base, adminId) {
    const regular = await makeClient(base);
    const admin = await makeClient(base, adminId);
    const third = await makeClient(base);
    const all = [regular, admin, third];
    const roomId = await setupRoom(base, all, 'liardice-admin');
    const sinceWait = Date.now();
    admin.socket.emit('liardice_admin_reveal');
    await waitEvent(admin, 'liardice_admin_reveal_empty', sinceWait);
    await startGame(roomId, regular, all);

    // ผู้เล่นธรรมดา (หัวห้องด้วย) ใช้ /m ไม่ได้
    const since = Date.now();
    regular.socket.emit('liardice_admin_reveal');
    await waitEvent(regular, 'liardice_admin_reveal_denied', since);
    for (const [who, ev, payload] of [[regular, 'liardice_debug_skipTimer', {}], [regular, 'liardice_debug', { action: 'endRound' }], [third, 'liardice_debug_setDice', { target: third.id, dice: [6, 6, 6, 6, 6] }], [third, 'liardice_debug_takeDie', { target: regular.id }]]) {
        const r = await ack(who.socket, ev, payload);
        assert(r.success === false && /แอดมิน/.test(r.error), `คนธรรมดา ${ev} ถูกปฏิเสธ ` + JSON.stringify(r));
    }
    const stepNow = regular.state.step;
    await delay(200);
    assert(regular.state.round === 1 && regular.state.bids.length === 0 && regular.state.step === stepNow, 'คำสั่งที่ถูกปฏิเสธไม่แตะเกม');

    // แอดมิน: เห็นเต๋าทุกคน (เฉพาะ socket ที่ขอ) ตรงกับเต๋าจริง
    const reveal = await adminReveal(admin);
    assert(reveal && reveal.mode === MODE && reveal.players.length === 3 && reveal.debugUsed === false && reveal.ranked === true, 'reveal เห็นทุกคน · แค่ดูไม่ตีตรา (ยังนับสถิติ)');
    let rr = await ack(admin.socket, 'liardice_debug', { action: 'revealAll' });
    assert(rr.success === false && /ไม่รู้จัก/.test(rr.error), 'revealAll ไม่ใช่คำสั่งทดสอบ (ดูผ่าน liardice_admin_reveal) ' + JSON.stringify(rr));
    for (const c of all) assert(reveal.players.find(p => p.playerId === c.id).dice.join() === c.state.self.dice.join(), 'reveal ตรงกับเต๋าใต้ถ้วยจริง');

    // ตั้งเต๋าเป้าหมาย
    let r = await ack(admin.socket, 'liardice_debug_setDice', { target: third.id, dice: [1, 1, 6, 6, 6] });
    assert(r.success && r.note, 'ตั้งเต๋าได้ ' + JSON.stringify(r));
    await waitFor(() => third.state.self.dice.join() === '1,1,6,6,6', 3000, 'third เห็นเต๋าที่ตั้ง');
    const marked = await adminReveal(admin);
    assert(marked.debugUsed === true && marked.ranked === false, 'คำสั่งทดสอบที่แก้เกม = ตีตรา ไม่นับสถิติ');
    r = await ack(admin.socket, 'liardice_debug_setDice', { target: third.id, dice: [7, 1, 1, 1, 1] });
    assert(r.success === false, 'เต๋าหน้า 7 ถูกปฏิเสธ');
    r = await ack(admin.socket, 'liardice_debug_setDice', { target: third.id, dice: [2, 2] });
    assert(r.success === false, 'จำนวนลูกไม่ตรงถูกปฏิเสธ');

    // เอา/ให้เต๋า
    r = await ack(admin.socket, 'liardice_debug_takeDie', { target: regular.id });
    assert(r.success, 'เอาเต๋าได้ ' + JSON.stringify(r));
    await waitFor(() => regular.state.self.dice.length === 4 && regular.state.totalDice === 14, 3000, 'regular เหลือ 4 ลูก');
    r = await ack(admin.socket, 'liardice_debug_giveDie', { target: regular.id });
    assert(r.success, 'ให้เต๋าได้ ' + JSON.stringify(r));
    await waitFor(() => regular.state.self.dice.length === 5 && regular.state.totalDice === 15, 3000, 'regular กลับเป็น 5 ลูก');
    r = await ack(admin.socket, 'liardice_debug_giveDie', { target: regular.id });
    assert(r.success === false && /ครบ/.test(r.error), 'ให้เกิน 5 ลูกไม่ได้');

    // ข้ามเวลา: นาฬิกาเล่นแทนคนที่ถึงตาทันที
    const turnBefore = admin.state.turn.no;
    const stepBefore = admin.state.step;
    r = await ack(admin.socket, 'liardice_debug_skipTimer', {});
    assert(r.success, 'skipTimer ได้');
    await waitFor(() => admin.state.step > stepBefore + 1 && (admin.state.phase === 'reveal' || (admin.state.turn && admin.state.turn.no > turnBefore)), 5000, 'หมดเวลาแล้วเล่นแทนตานั้น');
    await waitFor(() => admin.state.phase === 'bidding', 5000, 'กลับช่วงทาย');

    // บอทเล่นแทนตานี้
    const turnNo = admin.state.turn.no;
    r = await ack(admin.socket, 'liardice_debug_botTurn', {});
    assert(r.success, 'botTurn ได้ ' + JSON.stringify(r));
    await waitFor(() => admin.state.phase === 'reveal' || (admin.state.turn && admin.state.turn.no > turnNo), 5000, 'บอทเล่นแทนแล้วส่งตาต่อ');
    await waitFor(() => admin.state.phase === 'bidding', 5000, 'กลับช่วงทาย');

    // จบรอบ: รอบใหม่ ไม่มีใครเสียเต๋า
    const roundBefore = admin.state.round;
    const diceBefore = admin.state.totalDice;
    r = await ack(admin.socket, 'liardice_debug', { action: 'endRound' });
    assert(r.success, 'จบรอบได้ ' + JSON.stringify(r));
    await waitFor(() => regular.state.round === roundBefore + 1 && regular.state.phase === 'bidding', 3000, 'เข้ารอบใหม่');
    assert(regular.state.totalDice === diceBefore && regular.state.bids.length === 0, 'จบรอบไม่เสียเต๋า');
    r = await ack(admin.socket, 'liardice_debug', { action: 'boom' });
    assert(r.success === false, 'คำสั่งแปลกถูกปฏิเสธ');

    // จบเกมเร็ว: เอาเต๋าคนอื่นจนเหลือแอดมินคนเดียว
    for (const target of [regular, third]) {
        for (let i = 0; i < 6 && target.state.status === 'playing'; i += 1) {
            const seat = (admin.state.players || []).find(p => p.playerId === target.id);
            if (!seat || seat.diceCount === 0) break;
            await ack(admin.socket, 'liardice_debug_endRound', {});
            await waitFor(() => admin.state.phase === 'bidding' || admin.state.status === 'finished', 3000, 'ช่วงทาย');
            r = await ack(admin.socket, 'liardice_debug_takeDie', { target: target.id });
            assert(r.success || /ตกรอบ|ไม่มีเต๋า/.test(r.error || ''), 'takeDie ' + JSON.stringify(r));
            await delay(60);
        }
    }
    await waitFor(() => regular.state.status === 'finished', 5000, 'จบเกม');
    assert(regular.state.winner && regular.state.winner.playerId === admin.id, 'เหลือแอดมินคนเดียว = ชนะ');

    await delay(800);
    for (const c of [regular, third]) {
        assert(!c.events.some(e => /^liardice_admin_reveal$/.test(e.eventName)), 'คนอื่นไม่ได้รับ reveal');
        const blob = JSON.stringify(c.events.map(e => e.payload || null));
        assert(!/debugUsed|\(\/m |ใช้ \/m/.test(blob), 'ห้องไม่ได้ยิน/เห็นร่องรอย /m');
    }
    for (const id of [regular.id, admin.id, third.id]) assert(ldGames(id) === 0, 'ใช้ /m แล้วไม่นับสถิติ');
    all.forEach(c => c.socket.close());

    // แค่เปิดดูเต๋า (ไม่สั่งอะไรอื่น) = ยังนับสถิติตามปกติ (เจ้าของตัดสิน 2026-12-09)
    const a2 = await makeClient(base, adminId);
    const h2 = await makeClient(base);
    const roomId2 = await setupRoom(base, [h2, a2], 'liardice-peek');
    await startGame(roomId2, h2, [h2, a2]);
    const peek = await adminReveal(a2);
    assert(peek.players.find(p => p.playerId === h2.id).dice.join() === h2.state.self.dice.join(), 'แอดมินเห็นเต๋าคู่แข่ง');
    await Promise.all([drive(h2, 'peek/h'), drive(a2, 'peek/a')]);
    assertFinished(h2.state, 2, 'peek');
    await delay(1200);
    await waitFor(() => ldGames(h2.id) === 1 && ldGames(adminId) === 1, 8000, 'แค่ดูเต๋าด้วย /m เกมยังนับสถิติ');
    await delay(800);
    assert(ldGames(h2.id) === 1 && ldGames(adminId) === 1, 'นับครั้งเดียว');
    assert(!h2.events.some(e => /^liardice_admin_reveal/.test(e.eventName)), 'คนธรรมดาไม่ได้รับ reveal');
    a2.socket.close(); h2.socket.close();
    console.log('  ✓ /m: ปฏิเสธคนธรรมดา · reveal เฉพาะแอดมิน · ตั้งเต๋า/เอา/ให้/ข้ามเวลา/บอทเล่นแทน/จบรอบ · ไม่มีร่องรอย · คำสั่งทดสอบไม่นับสถิติ · แค่ดูยังนับ');
}

/** หมดเวลา: ไม่มีใครกดอะไรเลย = เล่นแทนจนเกมเดินหลายรอบเอง */
async function scenarioTimeout() {
    const port = await getPort();
    const base = `http://127.0.0.1:${port}`;
    const server = await bootServer(port, { LIARDICE_TURN_MS: '700' });
    try {
        const p1 = await makeClient(base);
        const p2 = await makeClient(base);
        const roomId = await setupRoom(base, [p1, p2], 'liardice-timeout');
        await startGame(roomId, p1, [p1, p2]);
        const first = p1.state.turn.playerId;
        await waitFor(() => p1.state.bids.length >= 1 || p1.state.phase !== 'bidding' || p1.state.round > 1, 5000, 'หมดเวลาแล้วทายเปิดแทน');
        const firstBid = p1.states.find(s => s.bids.length >= 1).bids[0];
        assert(firstBid.playerId === first && firstBid.face >= 2 && firstBid.face <= 6 && firstBid.quantity === 1, 'ทายเปิดแทน = 1 × หน้าที่ถือมากสุด ' + JSON.stringify(firstBid));
        await waitFor(() => p1.state.round >= 3 || p1.state.status === 'finished', 30000, 'เล่นแทนจนผ่านหลายรอบ');
        assert(p1.states.some(s => s.phase === 'reveal'), 'เล่นแทนเรียกโกหกได้ (มีเปิดถ้วย)');
        assert(p1.state.rounds.every(r => r.callerId && r.bids.length >= 1), 'ทุกรอบมีคนทายแล้วโกหก');
        p1.socket.close(); p2.socket.close();
        console.log('  ✓ หมดเวลา: ทายเปิดแทน → ทายต่อ/โกหกแทน เกมเดินเองไม่ค้าง');
    } catch (error) {
        console.error(server.logs().slice(-2000));
        throw error;
    } finally {
        await stopServer(server, 'SIGKILL');
    }
}

/** SIGTERM กลางตา แล้วบูตใหม่ · SIGTERM ระหว่างเปิดถ้วย แล้วบูตใหม่: รอบนั้นปิดครั้งเดียว */
async function scenarioRestart() {
    const port = await getPort();
    const base = `http://127.0.0.1:${port}`;
    const ENV = { LIARDICE_TURN_MS: '600000', LIARDICE_REVEAL_MS: '4000' };
    let server = await bootServer(port, ENV);
    let p1;
    let p2;
    const reconnect = async (roomId, ids, pred, label) => {
        const cs = [];
        for (const id of ids) {
            const c = await makeClient(base, id);
            c.socket.emit('setRoom', { roomId, playerId: id });
            cs.push(c);
        }
        await waitFor(() => {
            cs.forEach(c => c.socket.emit('liardice_requestState', { roomId }));
            return cs.every(c => c.state && pred(c.state));
        }, 15000, label);
        return cs;
    };
    try {
        p1 = await makeClient(base);
        p2 = await makeClient(base);
        const roomId = await setupRoom(base, [p1, p2], 'liardice-restart');
        await startGame(roomId, p1, [p1, p2]);
        const byId = id => (p1.id === id ? p1 : p2);
        // ตาแรกทาย แล้วดับเครื่องกลางตาของอีกคน
        const opener = byId(p1.state.turn.playerId);
        assert((await ack(opener.socket, 'liardice_bid', { quantity: 1, face: 2, step: opener.state.step })).success, 'ทายเปิด');
        const responder = opener === p1 ? p2 : p1;
        await waitFor(() => responder.state.self.isTurn, 5000, 'ตาอีกคน');
        const before = responder.state;
        const openerDice = opener.state.self.dice.join();
        p1.socket.close(); p2.socket.close();
        await stopServer(server, 'SIGTERM');
        let saved = (Object.values(readJson('rooms.json') || {}).flat()).find(r => r && r.roomId === roomId);
        assert(saved && saved.gameState && saved.gameState.phase === 'bidding' && saved.gameState.turn.playerId === responder.id, 'SIGTERM เซฟห้องกลางตา');

        server = await bootServer(port, ENV);
        [p1, p2] = await reconnect(roomId, [opener.id, responder.id], s => s.phase === 'bidding' && s.round === before.round, 'บูตใหม่แล้วได้ตาเดิม');
        const [op, rs] = [p1, p2];
        assert(rs.state.self.isTurn && rs.state.step === before.step && rs.state.bid.quantity === 1 && rs.state.bid.face === 2, 'ตาเดิม step เดิม ที่ทายเดิม');
        assert(rs.state.self.dice.join() === before.self.dice.join() && op.state.self.dice.join() === openerDice, 'เต๋าใต้ถ้วยเดิมทั้งสองคน');

        // โกหก! → ช่วงเปิดถ้วย → ดับเครื่องทันที
        const r = await ack(rs.socket, 'liardice_call', { step: rs.state.step });
        assert(r.success, 'หลังกู้โกหกต่อได้ ' + JSON.stringify(r));
        await waitFor(() => rs.state.phase === 'reveal', 3000, 'เข้าช่วงเปิดถ้วย');
        const rev = rs.state.reveal;
        const countsAfterCall = Object.fromEntries(rs.state.players.map(p => [p.playerId, p.diceCount]));
        assert(countsAfterCall[rev.loserId] === 4 && rs.state.totalDice === 9, 'โกหกแล้วหักเต๋าผู้แพ้ 1 ลูกทันที');
        p1.socket.close(); p2.socket.close();
        await stopServer(server, 'SIGTERM');
        saved = (Object.values(readJson('rooms.json') || {}).flat()).find(x => x && x.roomId === roomId);
        assert(saved && saved.gameState.phase === 'reveal' && saved.gameState.reveal.round === rev.round, 'SIGTERM เซฟห้องระหว่างเปิดถ้วย');

        server = await bootServer(port, ENV);
        [p1, p2] = await reconnect(roomId, [opener.id, responder.id], s => s.phase === 'bidding' && s.round === rev.round + 1, 'บูตใหม่แล้วปิดช่วงเปิดถ้วย เข้ารอบใหม่');
        const s2 = p1.state;
        assert(s2.totalDice === 9 && s2.players.find(p => p.playerId === rev.loserId).diceCount === 4, 'เต๋าถูกหักครั้งเดียว (รวม 9 · ผู้แพ้ 4)');
        assert(s2.turn.playerId === rev.loserId, 'ผู้แพ้รอบเริ่มรอบใหม่');
        assert(s2.rounds.length === 1 && s2.rounds[0].round === rev.round, 'ประวัติรอบมีรอบเดียว');
        await delay(1500);
        assert(p1.state.round === rev.round + 1 && p1.state.totalDice === 9, 'ไม่มีการปิดรอบซ้ำภายหลัง');
        p1.socket.close(); p2.socket.close();
        console.log('  ✓ รีสตาร์ตกลางตา: ตา/เต๋า/step เดิม · รีสตาร์ตระหว่างเปิดถ้วย: ปิดรอบครั้งเดียว เต๋าไม่ถูกหักซ้ำ');
    } catch (error) {
        console.error(server.logs().slice(-2000));
        throw error;
    } finally {
        if (p1) p1.socket.close();
        if (p2) p2.socket.close();
        await stopServer(server, 'SIGKILL');
    }
}

function makeRuntime(room, statsManager = null, extra = {}) {
    const createRuntime = require('../games/liarDiceRuntime');
    const fakeIo = { to: () => ({ emit: () => {} }) };
    return createRuntime(() => ({ io: fakeIo, roomManager: { getRoom: () => room, schedulePersistRooms() {} }, statsManager, ...extra }));
}
function twoSeatRoom(prefix, ids = ['p0', 'p1']) {
    return { roomId: prefix + '-' + Date.now(), name: prefix, settings: { gameMode: MODE }, players: ids.map((id, i) => ({ playerId: id, playerName: 'P' + i })) };
}

/** ปิดช่วงเปิดถ้วยซ้ำ (กู้ซ้ำ / resolveReveal รอบเก่า) ไม่มีผล */
async function scenarioRevealOnce() {
    const room = twoSeatRoom('reveal-once', ['p0', 'p1', 'p2']);
    const runtime = makeRuntime(room);
    engine.createGame(room);
    const s = room.gameState;
    engine.bid(room, s.turn.playerId, { quantity: 1, face: 2, step: s.step });
    engine.call(room, s.turn.playerId, { step: s.step });
    const round = s.reveal.round;
    const total = s.players.reduce((n, p) => n + p.dice.length, 0);
    assert(s.phase === 'reveal' && total === 14, 'เข้าช่วงเปิดถ้วย หักแล้ว 1 ลูก');
    s.phaseEndsAt = Date.now() - 10; // เหมือนบูตใหม่หลังเวลาเปิดถ้วยหมด
    runtime.recover(room);
    assert(s.phase === 'bidding' && s.round === round + 1, 'กู้แล้วปิดช่วงเปิดถ้วย เข้ารอบใหม่');
    const snap = JSON.stringify(s.players.map(p => p.dice.length));
    assert(engine.resolveReveal(room, { round }) === false, 'resolveReveal รอบเก่าซ้ำ = ไม่ทำอะไร');
    runtime.recover(room);
    assert(s.round === round + 1 && JSON.stringify(s.players.map(p => p.dice.length)) === snap, 'กู้ซ้ำไม่เริ่มรอบซ้ำ ไม่หักเต๋าซ้ำ');
    runtime.clearTimers(room.roomId);

    // นาฬิกาช่วงเปิดถ้วยที่ตั้งไว้ แล้วมีคนปิดรอบไปก่อน (เช่น sweep) → นาฬิกาดังต้องไม่ทำซ้ำ
    const room2 = twoSeatRoom('reveal-timer', ['q0', 'q1', 'q2']);
    const runtime2 = makeRuntime(room2);
    engine.createGame(room2);
    const t = room2.gameState;
    engine.bid(room2, t.turn.playerId, { quantity: 1, face: 2, step: t.step });
    engine.call(room2, t.turn.playerId, { step: t.step });
    t.phaseEndsAt = Date.now() + 150;
    runtime2.syncPhaseTimer(room2);
    engine.resolveReveal(room2, { round: t.reveal.round });
    const after = JSON.stringify({ r: t.round, d: t.players.map(p => p.dice.join()) });
    t.phaseEndsAt = Date.now() + 600000; // ตาใหม่ยาว — ให้เห็นว่านาฬิกาเก่าไม่เล่นแทน
    await delay(400);
    assert(JSON.stringify({ r: t.round, d: t.players.map(p => p.dice.join()) }) === after && t.bids.length === 0, 'นาฬิกาเปิดถ้วยเก่าไม่ปิดรอบซ้ำ/ไม่เล่นแทนตาใหม่');
    runtime2.clearTimers(room2.roomId);
    console.log('  ✓ ปิดช่วงเปิดถ้วยครั้งเดียว: กู้ซ้ำ/นาฬิกาเก่า ไม่หักเต๋าซ้ำ');
}

/** นาฬิกา/บอทค้างจากตาเก่า ต้องไม่ไปเล่นตาใหม่ของคนเดิม */
async function scenarioStaleTimers() {
    const room = twoSeatRoom('stale');
    const runtime = makeRuntime(room);
    engine.createGame(room);
    const s = room.gameState;
    s.phaseEndsAt = Date.now() + 200;
    runtime.syncPhaseTimer(room);
    const first = s.turn.playerId;
    const oldTurn = s.turn.no;
    engine.bid(room, first, { quantity: 1, face: 2, step: s.step });
    engine.bid(room, s.turn.playerId, { quantity: 1, face: 3, step: s.step });
    assert(s.turn.playerId === first && s.turn.no === oldTurn + 2, 'กลับมาตาคนเดิม (ตาใหม่)');
    s.phaseEndsAt = Date.now() + 600000;
    const snap = JSON.stringify(s);
    await delay(450);
    assert(JSON.stringify(s) === snap, 'นาฬิกาเก่าดังแล้วไม่เล่นแทนตาใหม่');
    s.phaseEndsAt = Date.now() + 150;
    runtime.syncPhaseTimer(room);
    await delay(450);
    assert(s.step > JSON.parse(snap).step && (s.phase === 'reveal' || s.turn.no === oldTurn + 3), 'นาฬิกาตาปัจจุบันหมด = เล่นแทนครั้งเดียว');
    runtime.clearTimers(room.roomId);

    const room2 = twoSeatRoom('stale-bot', ['h0', 'bot_x1']);
    const runtime2 = makeRuntime(room2);
    engine.createGame(room2, { rng: (min, max) => (max === 2 ? 0 : min + Math.floor(Math.random() * (max - min))) });
    const s2 = room2.gameState;
    assert(s2.turn.playerId === 'h0', 'คนเริ่มก่อน');
    engine.bid(room2, 'h0', { quantity: 1, face: 2, step: s2.step });
    assert(s2.turn.playerId === 'bot_x1', 'ถึงตาบอท');
    s2.phaseEndsAt = Date.now() + 600000;
    runtime2.scheduleBots(room2);
    engine.bid(room2, 'bot_x1', { quantity: 1, face: 3, step: s2.step });
    engine.bid(room2, 'h0', { quantity: 1, face: 4, step: s2.step });
    assert(s2.turn.playerId === 'bot_x1', 'ตาใหม่ของบอทตัวเดิม');
    const snap2 = JSON.stringify(s2);
    await delay(400);
    assert(JSON.stringify(s2) === snap2, 'timer บอทเก่าไม่เล่นตาใหม่ของบอทตัวเดิม');
    runtime2.clearTimers(room2.roomId);
    console.log('  ✓ นาฬิกา/บอทค้างจากตาเก่าไม่เล่นแทนตาใหม่ · หมดเวลาจริงเล่นแทนครั้งเดียว');
}

/** engine โยน error ตอนนาฬิกาหมด: ต้องถอยห่าง และรายงานครั้งเดียว · หายแล้วเดินต่อปกติ */
async function scenarioRetryBackoff() {
    const room = twoSeatRoom('backoff');
    const reports = [];
    const runtime = makeRuntime(room, null, { reportGameError: (r, label) => reports.push(label) });
    engine.createGame(room);
    const real = engine.autoPlayTurn;
    let calls = 0;
    engine.autoPlayTurn = () => { calls += 1; throw new Error('boom (smoke)'); };
    const origError = console.error;
    console.error = () => {};
    try {
        room.gameState.phaseEndsAt = Date.now();
        runtime.emitRoomState(room);
        await delay(1600);
        assert(calls >= 2 && calls <= 5, `นาฬิกาพลาดแล้วถอยห่าง (เรียก ${calls} ครั้งใน 1.6 วิ)`);
        assert(reports.length === 1, `รายงาน error ครั้งเดียว (${reports.length})`);
        assert(runtime.failureCount(room.roomId) === calls, 'นับครั้งที่พลาดต่อ step');
        engine.autoPlayTurn = real;
        const turnNo = room.gameState.turn.no;
        await waitFor(() => room.gameState.turn && room.gameState.turn.no > turnNo, 5000, 'หาย error แล้วเล่นแทนต่อได้');
        assert(runtime.failureCount(room.roomId) === 0, 'สำเร็จแล้วล้างตัวนับ');
    } finally {
        engine.autoPlayTurn = real;
        console.error = origError;
        runtime.clearTimers(room.roomId);
    }
    console.log('  ✓ นาฬิกาเดินหน้าพลาด: ถอยห่าง + รายงานครั้งเดียว · หายแล้วเดินต่อ');
}

/** ล่มแรงหลังบันทึกสถิติ แต่ snapshot ห้องยังไม่มี statsRecordedAt → กู้แล้วต้องไม่นับซ้ำ */
async function scenarioStatsDedupe() {
    const statsManager = require('../managers/statsManager');
    const a = randomUUID();
    const b = randomUUID();
    const room = twoSeatRoom('dedupe', [a, b]);
    const runtime = makeRuntime(room, statsManager);
    engine.createGame(room);
    room.gameState.players[1].dice = [];
    room.gameState.eliminated.push(b);
    engine.finishGame(room, 'เหลือผู้ชนะคนเดียว');
    const snapshot = JSON.parse(JSON.stringify(room.gameState));
    runtime.finalizeIfNeeded(room);
    const games = id => ((statsManager.getStats(id) || {}).modeStats || {}).liardice?.games || 0;
    const wins = id => ((statsManager.getStats(id) || {}).modeStats || {}).liardice?.wins || 0;
    assert(games(a) === 1 && games(b) === 1 && wins(a) === 1 && wins(b) === 0, 'บันทึกครั้งแรก: a ชนะ b แพ้');
    runtime.finalizeIfNeeded(room);
    assert(games(a) === 1, 'finalize ซ้ำไม่นับซ้ำ');
    room.gameState = snapshot;
    runtime.recover(room);
    assert(room.gameState.statsRecordedAt, 'กู้แล้วตีตราบันทึกแล้ว');
    assert(games(a) === 1 && games(b) === 1, `กู้จาก snapshot เก่าไม่นับซ้ำ (${games(a)}/${games(b)})`);
    const hist = (statsManager.getStats(a).gameHistory || []).filter(e => e.mode === MODE);
    assert(hist.length === 1 && hist[0].resultId === engine.resultIdOf(room) && hist[0].won === true && hist[0].rank === 1, 'ประวัติมีผลเกมเดียว พร้อม resultId');
    // เกมมีบอท / ใช้ /m = ไม่ส่งสถิติเลย
    const room2 = twoSeatRoom('dedupe-bot', [a, 'bot_zz']);
    const runtime2 = makeRuntime(room2, statsManager);
    engine.createGame(room2);
    engine.finishGame(room2, 'จบ');
    runtime2.finalizeIfNeeded(room2);
    assert(games(a) === 1 && room2.gameState.ranked === false, 'เกมมีบอทไม่นับ');
    room.gameState = null;
    await delay(5);
    engine.createGame(room);
    engine.finishGame(room, 'จบ');
    runtime.finalizeIfNeeded(room);
    assert(games(a) === 2, 'เกมถัดไปในห้องเดิมนับเพิ่มตามปกติ');
    runtime.clearTimers(room.roomId);
    runtime2.clearTimers(room2.roomId);
    console.log('  ✓ ล่มแรงหลังบันทึกสถิติ แล้วกู้จาก snapshot เก่า: ไม่นับซ้ำ (resultId) · เกมมีบอทไม่นับ');
}

async function main() {
    const adminId = randomUUID();
    seedSiteAdmin(adminId);
    const port = await getPort();
    const base = `http://127.0.0.1:${port}`;
    const server = await bootServer(port);
    try {
        await scenarioBots(base);
        await scenarioHumans(base);
        await scenarioLeavers(base);
        await scenarioAdmin(base, adminId);
    } catch (error) {
        console.error(server.logs().slice(-2500));
        throw error;
    } finally {
        await stopServer(server, 'SIGKILL');
    }
    await scenarioTimeout();
    await scenarioRestart();
    await scenarioRevealOnce();
    await scenarioStaleTimers();
    await scenarioRetryBackoff();
    await scenarioStatsDedupe();
    console.log(`smoke-liardice-play: ผ่าน ${checks} ข้อ`);
    process.exit(0);
}

main().catch(error => { console.error(error); process.exit(1); });

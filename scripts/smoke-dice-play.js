/**
 * โต๊ะเต๋า (ไฮโล + น้ำเต้าปูปลา): เล่นจริงผ่าน socket กับเซิร์ฟเวอร์ที่ spawn เอง (data ชั่วคราว)
 *  A) แต่ละแบบ: คน 1 + บอท 3 เล่นจนจบ 10 รอบ · ระหว่างเขย่าไม่เห็นเต๋า · step เก่า/ช่องผิดแบบ/เกินเพดานถูกปฏิเสธ
 *     · ชิปไม่ติดลบ ไม่นับซ้ำ · เกมที่มีบอทไม่บันทึกสถิติ
 *  B) คน 2 ไม่มีบอท: จบแล้วบันทึกสถิติ (อันดับ 1 ชนะ คนที่ 2 แพ้) · dice_rebuy step เก่า/ไม่ส่ง step ถูกปฏิเสธ
 *  C) /m: ผู้เล่นธรรมดาโดนปฏิเสธ (reveal + debug) · แอดมินเว็บดูโต๊ะ/บังคับเต๋า/เพิ่มชิปได้ · คนอื่นไม่ได้รับอะไร
 *     · เป้าที่ออกจากโต๊ะแล้วถูกปฏิเสธ · ใช้ /m แล้วไม่นับสถิติ
 *  D) รีสตาร์ตกลางรอบ (SIGTERM ระหว่างเขย่า) แล้วบูตใหม่: จ่ายรอบนั้นครั้งเดียว แล้วเล่นต่อ
 *
 * รัน: npm run smoke:dice:play
 */
require('./isolateTestData');
const fs = require('fs');
const path = require('path');
const net = require('net');
const { spawn } = require('child_process');
const { randomUUID } = require('crypto');
const { io } = require('socket.io-client');
const engine = require('../games/diceTableEngine');

const DATA_DIR = process.env.GAME_DATA_DIR;
const delay = ms => new Promise(r => setTimeout(r, ms));
let checks = 0;
function assert(c, m) { if (!c) throw new Error(m); checks += 1; }

const FAST_ENV = { DICE_BET_MS: '8000', DICE_ROLL_MS: '300', DICE_PAYOUT_MS: '300', DICE_BOT_DELAY_MS: '80' };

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
function seedSiteAdmin(playerId) {
    fs.mkdirSync(DATA_DIR, { recursive: true });
    const file = path.join(DATA_DIR, 'players.json');
    let players = {};
    try { players = JSON.parse(fs.readFileSync(file, 'utf8')); } catch (error) { players = {}; }
    const now = new Date().toISOString();
    players[playerId] = { playerId, playerName: 'DiceAdmin', color: '#e74c3c', avatar: '👤', avatarFrame: 'none', isSiteAdmin: true, createdAt: now, lastSeen: now };
    fs.writeFileSync(file, JSON.stringify(players, null, 2));
}

async function makeClient(base, id = randomUUID()) {
    const socket = io(base, { transports: ['websocket'], forceNew: true, reconnection: false });
    await new Promise((r, j) => {
        const t = setTimeout(() => j(new Error('connect timeout')), 15000);
        socket.once('connect', () => { clearTimeout(t); r(); });
    });
    const client = { socket, id, state: null, states: [], events: [] };
    socket.onAny((eventName, payload) => client.events.push({ eventName, payload, at: Date.now() }));
    socket.on('dice_state', s => { if (s) { client.state = s; client.states.push(s); } });
    socket.emit('initPlayer', id);
    await delay(150);
    return client;
}
async function setupRoom(base, players, gameMode, name) {
    const host = players[0];
    const created = await ack(host.socket, 'createRoom', { playerId: host.id, name: name || ('dice-' + gameMode), gameMode, maxPlayers: 10 });
    assert(created && created.success, `${gameMode}: สร้างห้องไม่ได้ ${JSON.stringify(created)}`);
    const roomId = created.roomId;
    host.socket.emit('setRoom', { roomId, playerId: host.id });
    for (const p of players.slice(1)) {
        const joined = await ack(p.socket, 'joinRoom', { roomId, playerId: p.id });
        assert(joined && joined.success, `${gameMode}: join ไม่ได้ ${JSON.stringify(joined)}`);
        p.socket.emit('setRoom', { roomId, playerId: p.id });
    }
    await delay(400);
    return roomId;
}
async function startGame(roomId, host, players, mode) {
    const started = await ack(host.socket, 'startGameFromLobby', { roomId });
    assert(started && started.success, `${mode}: เริ่มเกมไม่ได้ ${JSON.stringify(started)}`);
    await waitFor(() => {
        players.forEach(p => p.socket.emit('dice_requestState', { roomId }));
        return players.every(p => p.state && p.state.status === 'playing' && p.state.phase === 'bet');
    }, 15000, mode + ': ทุกคนได้ state เกมที่เริ่มแล้ว');
}
const totalChips = s => s.players.reduce((sum, p) => sum + p.chips + p.betTotal, 0);

/** ขับคนจริงหนึ่งคน: ทุกช่วงลงชิปใหม่ ลงหนึ่งช่องแล้วกด ✔ — จนจบเกม (เช็คกฎระหว่างทาง) */
async function drive(client, { spots, label, onBet } = {}) {
    const acted = new Set();
    const seen = { roll: 0, payout: 0, rollDiceHidden: true, payoutDice: true };
    const until = Date.now() + 120000;
    while (Date.now() < until) {
        const s = client.state;
        if (s && s.status === 'finished') break;
        if (s && s.phase === 'roll') { seen.roll += 1; if (s.dice !== null || s.total !== null || s.faces !== null) seen.rollDiceHidden = false; }
        if (s && s.phase === 'payout') { seen.payout += 1; if (!Array.isArray(s.dice) || s.dice.length !== 3 || !s.lastResult) seen.payoutDice = false; }
        if (s && s.phase === 'bet' && !acted.has(s.step) && s.self && !s.self.left) {
            acted.add(s.step);
            const step = s.step;
            if (onBet) await onBet(s);
            if (s.self.chips >= 10) {
                const spot = spots[s.round % spots.length];
                const r = await ack(client.socket, 'dice_placeBet', { spot, amount: 10, step });
                assert(r.success, `${label}: ลงชิปไม่ได้ ${JSON.stringify(r)}`);
            }
            const ready = await ack(client.socket, 'dice_ready', { step });
            assert(ready.success || /จังหวะ|ช่วง/.test(ready.error || ''), `${label}: กดพร้อมไม่ได้ ${JSON.stringify(ready)}`);
        }
        await delay(25);
    }
    assert(client.state && client.state.status === 'finished', `${label}: เกมไม่จบ phase=${client.state && client.state.phase} round=${client.state && client.state.round}`);
    return seen;
}

async function scenarioBots(base, mode) {
    const human = await makeClient(base);
    const roomId = await setupRoom(base, [human], mode);
    const notHost = await makeClient(base);
    const denied = await ack(notHost.socket, 'dice_addBots', { roomId, count: 1 });
    assert(denied.success === false, `${mode}: คนนอกห้อง/ไม่ใช่หัวห้องเพิ่มบอทไม่ได้`);
    notHost.socket.close();
    const added = await ack(human.socket, 'dice_addBots', { roomId, count: 3 });
    assert(added.success && added.added === 3, `${mode}: หัวห้องเพิ่มบอท 3 ตัว ${JSON.stringify(added)}`);
    const page = await fetch(`${base}/game/${roomId}?playerId=${encodeURIComponent(human.id)}`, { redirect: 'manual' });
    assert(page.status === 302 || page.status === 200, `${mode}: หน้าเกมก่อนเริ่มไม่ 500 (${page.status})`);
    await startGame(roomId, human, [human], mode);
    const s0 = human.state;
    assert(s0.mode === mode && s0.variant === mode && s0.round === 1 && s0.totalRounds === 10, `${mode}: เริ่มรอบ 1/10`);
    assert(s0.players.length === 4 && s0.players.filter(p => p.isBot).length === 3, `${mode}: ที่นั่ง คน 1 บอท 3`);
    assert(s0.self.chips === 1000 && s0.hasBots === true, `${mode}: เริ่ม 1,000 ชิป`);
    const json = JSON.stringify(s0);
    assert(!json.includes('debugNextRoll') && !json.includes('debugUsed'), `${mode}: state ไม่มีข้อมูล /m`);
    const html = await (await fetch(`${base}/game/${roomId}?playerId=${encodeURIComponent(human.id)}`)).text();
    assert(html.includes('id="dice-board"') && html.includes('/js/diceTableBoard.js'), `${mode}: หน้าเกม render กระดานเต๋า`);

    // ปฏิเสธคำสั่งผิด
    const step = s0.step;
    const otherSpot = mode === 'hilo' ? 'crab' : 'low';
    const ownSpot = mode === 'hilo' ? 'single3' : 'fish';
    let r = await ack(human.socket, 'dice_placeBet', { spot: otherSpot, amount: 10, step });
    assert(r.success === false && /ช่อง/.test(r.error), `${mode}: ช่องของอีกแบบถูกปฏิเสธ ${JSON.stringify(r)}`);
    r = await ack(human.socket, 'dice_placeBet', { spot: '__proto__', amount: 10, step });
    assert(r.success === false, `${mode}: ช่องแปลกถูกปฏิเสธ`);
    r = await ack(human.socket, 'dice_placeBet', { spot: ownSpot, amount: 1000, step });
    assert(r.success === false, `${mode}: ชิป 1000 ไม่ใช่ค่าที่อนุญาต`);
    r = await ack(human.socket, 'dice_placeBet', { spot: ownSpot, amount: 10, step: step - 1 });
    assert(r.success === false && /จังหวะ/.test(r.error), `${mode}: step เก่าถูกปฏิเสธ ${JSON.stringify(r)}`);
    r = await ack(human.socket, 'dice_placeBet', { spot: ownSpot, amount: 10 });
    assert(r.success === false && /จังหวะ/.test(r.error), `${mode}: ไม่ส่ง step ถูกปฏิเสธ`);
    // กดเบิ้ล (สองคำสั่งพร้อมกัน step เดียวกัน) = สองเดิมพันจริง ชิปลดตรงตามนั้น ไม่นับซ้ำ/ไม่ติดลบ
    const before = totalChips(human.state);
    const [a, b] = await Promise.all([
        ack(human.socket, 'dice_placeBet', { spot: ownSpot, amount: 500, step }),
        ack(human.socket, 'dice_placeBet', { spot: ownSpot, amount: 500, step })
    ]);
    assert([a, b].filter(x => x.success).length === 1, `${mode}: ช่องละ 500 — กดเบิ้ล 500 ผ่านแค่ครั้งเดียว ${JSON.stringify([a, b])}`);
    await waitFor(() => human.state.self.bets[ownSpot] === 500, 5000, mode + ': เห็นชิป 500 บนช่อง');
    assert(human.state.self.chips === 500 && totalChips(human.state) === before, `${mode}: ชิปไม่หาย ไม่งอก`);
    r = await ack(human.socket, 'dice_clearBets', { step });
    assert(r.success, `${mode}: ล้างได้`);
    await waitFor(() => human.state.self.chips === 1000 && human.state.self.betTotal === 0, 5000, mode + ': ล้างแล้วคืนครบ');

    const seen = await drive(human, { spots: mode === 'hilo' ? ['low', 'high', 'eleven', 'single6', 'anyTriple'] : ['gourd', 'crab', 'fish', 'chicken', 'prawn', 'tiger'], label: mode });
    assert(seen.roll > 0 && seen.rollDiceHidden, `${mode}: ระหว่างเขย่าไม่เห็นเต๋า`);
    assert(seen.payout > 0 && seen.payoutDice, `${mode}: ช่วงจ่ายเห็นเต๋า 3 ลูก + ผล`);
    const fin = human.state;
    assert(fin.round === 10 && fin.standings && fin.standings.length === 4 && fin.winner, `${mode}: จบ 10 รอบ มีอันดับ/ผู้ชนะ`);
    assert(fin.players.every(p => p.chips >= 0), `${mode}: ชิปไม่ติดลบ`);
    if (mode === 'fishprawncrab') assert(Array.isArray(fin.faces) && fin.faces.every(f => typeof f === 'string'), 'น้ำเต้าปูปลา: มีหน้าสัญลักษณ์');
    await delay(800);
    const stat = statsOf(human.id);
    assert(!stat || !stat.modeStats || !stat.modeStats[mode] || stat.modeStats[mode].games === 0, `${mode}: เกมที่มีบอทไม่บันทึกสถิติ ${JSON.stringify(stat && stat.modeStats && stat.modeStats[mode])}`);
    human.socket.close();
    console.log(`  ✓ ${mode}: คน 1 + บอท 3 จบ 10 รอบ (ไม่นับสถิติ)`);
}

async function scenarioHumans(base) {
    const mode = 'fishprawncrab';
    const p1 = await makeClient(base);
    const p2 = await makeClient(base);
    const roomId = await setupRoom(base, [p1, p2], mode);
    await startGame(roomId, p1, [p1, p2], mode);
    assert(p1.state.hasBots === false, 'ไม่มีบอท');
    const step = p1.state.step;
    // กดชิปรัว 8 ครั้ง: คนกดเห็นกองชิปตัวเองทุกครั้ง · อีกคนได้ state รวมแค่ไม่กี่ครั้ง (ไม่ท่วมห้อง)
    const p2Before = p2.states.length;
    const p1Before = p1.states.length;
    const burst = await Promise.all(Array.from({ length: 8 }, () => ack(p1.socket, 'dice_placeBet', { spot: 'gourd', amount: 10, step })));
    assert(burst.every(x => x.success), 'กดชิปรัว 8 ครั้งผ่านทุกครั้ง ' + JSON.stringify(burst.filter(x => !x.success)));
    await waitFor(() => p1.state.self.bets.gourd === 80, 3000, 'คนกดเห็นชิป 80 บนน้ำเต้า');
    assert(p1.states.length - p1Before >= 8, `คนกดได้ state ของตัวเองทุกครั้ง (${p1.states.length - p1Before})`);
    await waitFor(() => (p2.state.players.find(p => p.playerId === p1.id) || {}).betTotal === 80, 3000, 'อีกคนเห็นชิป 80 ของ p1');
    await delay(400);
    const p2Got = p2.states.length - p2Before;
    assert(p2Got >= 1 && p2Got <= 3, `อีกคนได้ state รวม 1–3 ครั้ง ไม่ใช่ 8 (${p2Got})`);
    assert((await ack(p1.socket, 'dice_clearBets', { step })).success, 'ล้างชิปหลังกดรัว');
    await waitFor(() => p1.state.self.betTotal === 0 && p1.state.self.chips === 1000, 3000, 'ล้างแล้วคืนครบ');
    let r = await ack(p1.socket, 'dice_rebuy', { step: step - 1 });
    assert(r.success === false && /จังหวะ/.test(r.error), 'rebuy step เก่าถูกปฏิเสธ ' + JSON.stringify(r));
    r = await ack(p1.socket, 'dice_rebuy', {});
    assert(r.success === false && /จังหวะ/.test(r.error), 'rebuy ไม่ส่ง step ถูกปฏิเสธ');
    r = await ack(p1.socket, 'dice_rebuy', { step });
    assert(r.success === false && /ยังมีชิป/.test(r.error), 'rebuy step ถูกแต่ยังมีชิป = ไม่ได้');
    // อีกคนกด ✔ ก่อน ยังไม่ทอยจนกว่าครบ
    const ready2 = await ack(p2.socket, 'dice_ready', { step });
    assert(ready2.success, 'p2 พร้อม');
    await delay(300);
    assert(p1.state.phase === 'bet' && p1.state.step === step, 'ยังไม่ครบทุกคน ยังไม่ทอย');
    await Promise.all([
        drive(p1, { spots: ['gourd', 'tiger'], label: 'humans/p1' }),
        drive(p2, { spots: ['crab', 'fish', 'prawn'], label: 'humans/p2' })
    ]);
    const fin = p1.state;
    assert(fin.standings.length === 2 && fin.winner, 'คน 2 คนจบมีผู้ชนะ');
    const winnerId = fin.winner.playerId;
    const loserId = winnerId === p1.id ? p2.id : p1.id;
    await waitFor(() => {
        const w = statsOf(winnerId);
        const l = statsOf(loserId);
        return w && l && w.modeStats && w.modeStats[mode] && w.modeStats[mode].games === 1 && l.modeStats[mode].games === 1;
    }, 8000, 'บันทึกสถิติคนจริง 2 คน');
    const w = statsOf(winnerId);
    const l = statsOf(loserId);
    assert(w.modeStats[mode].wins === 1 && w.modeStats[mode].losses === 0, 'ผู้ชนะได้ 1 ชนะ ' + JSON.stringify(w.modeStats[mode]));
    assert(l.modeStats[mode].wins === 0 && l.modeStats[mode].losses === 1, 'คนที่ 2 แพ้ 1');
    const hist = (w.gameHistory || [])[0];
    assert(hist && hist.mode === mode && hist.won === true && /น้ำเต้าปูปลา/.test(hist.resultText || ''), 'ประวัติเกมของผู้ชนะ ' + JSON.stringify(hist));
    p1.socket.close(); p2.socket.close();
    console.log('  ✓ คน 2 คน ไม่มีบอท: บันทึกสถิติผู้ชนะ/ผู้แพ้');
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

async function scenarioAdmin(base, adminId) {
    const mode = 'hilo';
    const admin = await makeClient(base, adminId);
    const regular = await makeClient(base);
    const third = await makeClient(base);
    const roomId = await setupRoom(base, [regular, admin, third], mode);
    // ห้องรอ: reveal ยังไม่มีข้อมูล
    const sinceWait = Date.now();
    admin.socket.emit('dice_admin_reveal');
    await waitEvent(admin, 'dice_admin_reveal_empty', sinceWait);
    await startGame(roomId, regular, [regular, admin, third], mode);

    // ผู้เล่นธรรมดา (หัวห้องด้วย) ใช้ /m ไม่ได้
    const since = Date.now();
    regular.socket.emit('dice_admin_reveal');
    await waitEvent(regular, 'dice_admin_reveal_denied', since);
    let r = await ack(regular.socket, 'dice_debug_nextRoll', { dice: [6, 6, 6] });
    assert(r.success === false && /แอดมิน/.test(r.error), 'คนธรรมดา debug nextRoll ถูกปฏิเสธ ' + JSON.stringify(r));
    r = await ack(regular.socket, 'dice_debug', { action: 'finish' });
    assert(r.success === false, 'คนธรรมดา debug finish ถูกปฏิเสธ');
    assert(!regular.events.some(e => e.eventName === 'dice_admin_reveal'), 'คนธรรมดาไม่ได้ payload ลับ');

    // แอดมินเว็บ: บังคับเต๋าตอง 6 แล้วดูโต๊ะ
    r = await ack(admin.socket, 'dice_debug_nextRoll', { dice: [6, 6, 6] });
    assert(r.success && /6-6-6/.test(r.note || ''), 'แอดมินบังคับเต๋าได้ ' + JSON.stringify(r));
    const since2 = Date.now();
    admin.socket.emit('dice_admin_reveal');
    const reveal = (await waitEvent(admin, 'dice_admin_reveal', since2)).payload;
    assert(reveal && reveal.variant === 'hilo' && JSON.stringify(reveal.debugNextRoll) === '[6,6,6]' && reveal.debugUsed === true && reveal.ranked === false, 'reveal เห็นเต๋าถัดไป ' + JSON.stringify(reveal));
    assert(reveal.players.length === 3 && reveal.players.every(p => typeof p.chips === 'number'), 'reveal เห็นชิปทุกคน');
    await delay(400);
    for (const c of [regular, third]) {
        assert(!c.events.some(e => e.eventName === 'dice_admin_reveal'), 'คนอื่นไม่ได้รับ reveal');
        assert(!JSON.stringify(c.states.slice(-3)).includes('debugNextRoll'), 'state คนอื่นไม่มีเต๋าบังคับ');
        assert(!c.events.some(e => /\/m|เต๋าถัดไป|6-6-6/.test(JSON.stringify(e.payload || ''))), 'ห้องไม่ได้ยินประกาศ /m');
    }
    // แอดมินเพิ่มชิปให้คนอื่น (ack เฉพาะคนกด)
    r = await ack(admin.socket, 'dice_debug_addChips', { target: third.id, amount: 500 });
    assert(r.success, 'addChips ได้ ' + JSON.stringify(r));
    await waitFor(() => third.state.self.chips === 1500, 5000, 'third ได้ชิป +500');

    // เต๋าที่บังคับออกจริง: ทุกคนลง ต่ำ แล้วพร้อม → ตอง 6 ต่ำแพ้, ตองชนะ x24
    const step = regular.state.step;
    assert((await ack(regular.socket, 'dice_placeBet', { spot: 'anyTriple', amount: 10, step })).success, 'regular ลงตอง');
    for (const c of [regular, admin, third]) assert((await ack(c.socket, 'dice_ready', { step })).success, 'พร้อม');
    await waitFor(() => regular.state.phase === 'payout' && regular.state.round === 1, 8000, 'ถึงช่วงจ่ายรอบ 1');
    assert(JSON.stringify(regular.state.dice) === '[6,6,6]' && regular.state.lastResult.banner === 'triple', 'เต๋าบังคับออก 6-6-6 + ป้ายตอง');
    const row = regular.state.lastResult.rows.find(x => x.playerId === regular.id);
    assert(row && row.delta === 240 && regular.state.self.chips === 1240, 'ตอง x24 จ่ายถูก ' + JSON.stringify(row));

    // คนที่ออกจากโต๊ะแล้วเป็นเป้า /m ไม่ได้
    const left = await ack(third.socket, 'leaveRoom', { roomId });
    assert(left.success !== false, 'third ออกจากห้อง ' + JSON.stringify(left));
    await waitFor(() => (admin.state.players.find(p => p.playerId === third.id) || {}).left === true, 8000, 'ที่นั่ง third เป็นออกแล้ว');
    r = await ack(admin.socket, 'dice_debug_setChips', { target: third.id, amount: 5 });
    assert(r.success === false && /ออกจากโต๊ะ/.test(r.error), 'เป้าที่ออกแล้วถูกปฏิเสธ ' + JSON.stringify(r));
    r = await ack(admin.socket, 'dice_debug', { action: 'boom' });
    assert(r.success === false, 'คำสั่งแปลกถูกปฏิเสธ');
    // ข้ามเวลา: ช่วงต่อไปเดินทันที
    await waitFor(() => admin.state.phase === 'bet' && admin.state.round === 2, 8000, 'เข้ารอบ 2');
    const roundTwoStep = admin.state.step;
    r = await ack(admin.socket, 'dice_debug_skipTimer', {});
    assert(r.success, 'skipTimer ได้');
    await waitFor(() => admin.state.step > roundTwoStep, 3000, 'skipTimer แล้วช่วงลงชิปจบทันที (ตั้งนาฬิกาใหม่)');
    r = await ack(admin.socket, 'dice_debug_finish', {});
    assert(r.success, 'แอดมินจบเกม');
    await waitFor(() => regular.state.status === 'finished', 5000, 'จบเกม');
    await delay(800);
    for (const id of [regular.id, admin.id]) {
        const stat = statsOf(id);
        assert(!stat || !stat.modeStats || !stat.modeStats.hilo || stat.modeStats.hilo.games === 0, 'ใช้ /m แล้วไม่นับสถิติ');
    }
    regular.socket.close(); admin.socket.close(); third.socket.close();
    console.log('  ✓ /m: ปฏิเสธคนธรรมดา · แอดมินดู/บังคับเต๋า/เพิ่มชิป · เป้าที่ออกแล้วถูกปฏิเสธ · ไม่นับสถิติ');
}

/** SIGTERM ระหว่างเขย่า แล้วบูตใหม่: จ่ายรอบนั้นครั้งเดียวแล้วเล่นต่อ */
async function scenarioRestart() {
    const mode = 'hilo';
    const port = await getPort();
    const base = `http://127.0.0.1:${port}`;
    // นาฬิกาเขย่ายาวมาก — ให้แน่ใจว่าดับเครื่องตอนเต๋าออกแล้วแต่ยังไม่จ่าย
    let server = await bootServer(port, { DICE_ROLL_MS: '600000' });
    let human;
    try {
        human = await makeClient(base);
        const roomId = await setupRoom(base, [human], mode, 'dice-restart');
        assert((await ack(human.socket, 'dice_addBots', { roomId, count: 2 })).success, 'เพิ่มบอท');
        await startGame(roomId, human, [human], mode);
        const step = human.state.step;
        assert((await ack(human.socket, 'dice_placeBet', { spot: 'low', amount: 100, step })).success, 'ลงต่ำ 100');
        assert((await ack(human.socket, 'dice_placeBet', { spot: 'high', amount: 50, step })).success, 'ลงสูง 50');
        assert((await ack(human.socket, 'dice_ready', { step })).success, 'พร้อม');
        await waitFor(() => human.state.phase === 'roll', 10000, 'เข้าช่วงเขย่า');
        const atRoll = human.state;
        assert(atRoll.dice === null && atRoll.self.chips === 850 && atRoll.self.betTotal === 150, 'ช่วงเขย่า ชิปบนโต๊ะ 150');
        human.socket.close();
        await stopServer(server, 'SIGTERM');
        const rawRooms = readJson('rooms.json') || [];
        const saved = (Array.isArray(rawRooms) ? rawRooms : Object.values(rawRooms)).find(r => r && r.roomId === roomId);
        assert(saved && saved.gameState && saved.gameState.phase === 'roll' && Array.isArray(saved.gameState.dice), 'SIGTERM เซฟห้องช่วงเขย่า (เต๋าออกแล้ว)');
        const dice = saved.gameState.dice;
        // เงินคืนที่ควรได้ของทุกที่นั่ง คิดจากเต๋าชุดที่ออกแล้วกับชิปบนโต๊ะตอนดับเครื่อง
        const expected = {};
        saved.gameState.players.forEach(p => {
            const returned = Object.entries(p.bets || {}).reduce((sum, [spot, amt]) => {
                const mult = engine.spotMultiplier(engine.spotOf(mode, spot), dice);
                return sum + (mult > 0 ? amt + amt * mult : 0);
            }, 0);
            expected[p.playerId] = p.chips + returned;
        });
        assert(expected[human.id] !== undefined && saved.gameState.players.find(p => p.playerId === human.id).chips === 850, 'ที่เซฟ: ชิปคนจริง 850 + บนโต๊ะ 150');

        server = await bootServer(port);
        human = await makeClient(base, human.id);
        human.socket.emit('setRoom', { roomId, playerId: human.id });
        await waitFor(() => {
            human.socket.emit('dice_requestState', { roomId });
            return human.state && human.state.round === 2 && human.state.phase === 'bet';
        }, 15000, 'บูตใหม่แล้วจ่ายรอบ 1 และเปิดรอบ 2');
        const resumed = human.state;
        assert(resumed.status === 'playing' && resumed.step > atRoll.step, 'step เดินหน้า ไม่ถอยหลัง');
        // จ่ายครั้งเดียว: ชิป (+ชิปที่บอทลงรอบ 2 แล้ว) = ชิปตอนดับ + เงินคืนจากเต๋าชุดเดิม
        resumed.players.forEach(p => {
            assert(p.chips + p.betTotal === expected[p.playerId], `จ่ายครั้งเดียว ${p.name}: ${p.chips}+${p.betTotal} = ${expected[p.playerId]}`);
        });
        assert(resumed.self.chips === expected[human.id], 'ชิปคนจริงหลังกู้ถูกต้อง');
        assert(totalChips(resumed) === Object.values(expected).reduce((a, b) => a + b, 0), 'ชิปทั้งโต๊ะตรงกับที่ควร');
        assert(human.state.round === 2 && human.state.phase === 'bet', 'รอบ 2 เปิดรับชิปตามปกติ');
        const step2 = human.state.step;
        assert((await ack(human.socket, 'dice_placeBet', { spot: 'eleven', amount: 10, step: step2 })).success, 'หลังกู้ลงชิปต่อได้');
        human.socket.close();
        console.log('  ✓ รีสตาร์ตระหว่างเขย่า: จ่ายครั้งเดียวด้วยเต๋าเดิม แล้วเล่นต่อรอบ 2');
    } catch (error) {
        console.error(server.logs().slice(-2000));
        throw error;
    } finally {
        if (human) human.socket.close();
        await stopServer(server, 'SIGKILL');
    }
}

/**
 * E) เซิร์ฟเวอร์ล่มแรง (ไม่ใช่ SIGTERM) หลังบันทึกสถิติ แต่ snapshot ห้องยังเป็นของก่อนบันทึก (statsRecordedAt ว่าง)
 *    บูตใหม่ → recover → finalizeIfNeeded ส่งผลเกมเดิมอีกครั้ง → statsManager ต้องไม่นับซ้ำ (resultId เดิม)
 */
async function scenarioStatsDedupe() {
    const statsManager = require('../managers/statsManager');
    const createRuntime = require('../games/diceTableRuntime');
    const a = randomUUID();
    const b = randomUUID();
    const room = { roomId: 'dedupe-' + Date.now(), name: 'dedupe', settings: { gameMode: 'hilo' }, players: [{ playerId: a, playerName: 'A' }, { playerId: b, playerName: 'B' }] };
    const fakeIo = { to: () => ({ emit: () => {} }) };
    const runtime = createRuntime(() => ({ io: fakeIo, roomManager: { getRoom: () => room, schedulePersistRooms() {} }, statsManager }));
    runtime.engine.createGame(room, { variant: 'hilo' });
    room.gameState.players[0].chips = 1300;
    runtime.engine.finishGame(room, 'ครบ 10 รอบ');
    const snapshot = JSON.parse(JSON.stringify(room.gameState)); // snapshot ที่เซฟไว้ก่อนบันทึกสถิติ
    runtime.finalizeIfNeeded(room);
    const games = id => ((statsManager.getStats(id) || {}).modeStats || {}).hilo?.games || 0;
    assert(games(a) === 1 && games(b) === 1, 'บันทึกครั้งแรกนับ 1 เกม');
    room.gameState = snapshot; // บูตใหม่จาก snapshot เก่า
    assert(!room.gameState.statsRecordedAt, 'snapshot เก่ายังไม่มี statsRecordedAt');
    runtime.recover(room);
    assert(room.gameState.statsRecordedAt, 'กู้แล้วตีตราบันทึกแล้ว');
    assert(games(a) === 1 && games(b) === 1, `กู้จาก snapshot เก่าไม่นับซ้ำ (${games(a)}/${games(b)})`);
    const hist = (statsManager.getStats(a).gameHistory || []).filter(e => e.mode === 'hilo');
    assert(hist.length === 1 && hist[0].resultId === runtime.resultIdOf(room), 'ประวัติมีผลเกมเดียว พร้อม resultId');
    // เกมใหม่ในห้องเดิม (เวลาเปิดโต๊ะต่างกัน) ยังนับตามปกติ
    room.gameState = null;
    runtime.engine.createGame(room, { variant: 'hilo' });
    room.gameState.startedAt = new Date(Date.now() + 1000).toISOString();
    runtime.engine.finishGame(room, 'ครบ 10 รอบ');
    runtime.finalizeIfNeeded(room);
    assert(games(a) === 2, 'เกมถัดไปในห้องเดิมนับเพิ่มตามปกติ');
    runtime.clearTimers(room.roomId);
    console.log('  ✓ ล่มแรงหลังบันทึกสถิติ แล้วกู้จาก snapshot เก่า: ไม่นับซ้ำ (resultId)');
}

/** F) engine โยน error ตอนนาฬิกาหมด: ถอยห่าง (ไม่ใช่ทุก 150ms ตลอดไป) รายงานครั้งเดียว · หายแล้วเดินต่อ */
async function scenarioRetryBackoff() {
    const createRuntime = require('../games/diceTableRuntime');
    const room = { roomId: 'backoff-' + Date.now(), name: 'backoff', settings: { gameMode: 'hilo' }, players: [{ playerId: 'p0', playerName: 'A' }, { playerId: 'p1', playerName: 'B' }] };
    const reports = [];
    const fakeIo = { to: () => ({ emit: () => {} }) };
    const runtime = createRuntime(() => ({ io: fakeIo, roomManager: { getRoom: () => room, schedulePersistRooms() {} }, reportGameError: (r, label) => reports.push(label) }));
    runtime.engine.createGame(room, { variant: 'hilo' });
    const real = runtime.engine.roll;
    let calls = 0;
    runtime.engine.roll = () => { calls += 1; throw new Error('boom (smoke)'); };
    const origError = console.error;
    console.error = () => {};
    try {
        room.gameState.phaseEndsAt = Date.now();
        runtime.syncPhaseTimer(room);
        await delay(1600);
        assert(calls >= 2 && calls <= 5, `นาฬิกาพลาดแล้วถอยห่าง (เรียก ${calls} ครั้งใน ~1.6 วิ)`);
        assert(reports.length === 1, `รายงาน error ครั้งเดียว (${reports.length})`);
        assert(runtime.failureCount(room.roomId) === calls, 'นับครั้งที่พลาดต่อ step');
        runtime.engine.roll = real;
        await waitFor(() => room.gameState.phase === 'roll', 6000, 'หาย error แล้วทอยต่อได้');
        assert(runtime.failureCount(room.roomId) === 0, 'สำเร็จแล้วล้างตัวนับ');
    } finally {
        runtime.engine.roll = real;
        console.error = origError;
        runtime.clearTimers(room.roomId);
    }
    console.log('  ✓ นาฬิกาเดินหน้าพลาด: ถอยห่าง + รายงานครั้งเดียว · หายแล้วเดินต่อ');
}

async function main() {
    const adminId = randomUUID();
    seedSiteAdmin(adminId);
    const port = await getPort();
    const base = `http://127.0.0.1:${port}`;
    const server = await bootServer(port);
    try {
        await scenarioBots(base, 'hilo');
        await scenarioBots(base, 'fishprawncrab');
        await scenarioHumans(base);
        await scenarioAdmin(base, adminId);
    } catch (error) {
        console.error(server.logs().slice(-2500));
        throw error;
    } finally {
        await stopServer(server, 'SIGKILL');
    }
    await scenarioRestart();
    await scenarioStatsDedupe();
    await scenarioRetryBackoff();
    console.log(`smoke-dice-play: ผ่าน ${checks} ข้อ`);
    process.exit(0);
}

main().catch(error => { console.error(error); process.exit(1); });

/**
 * ดัมมี่: เล่นจริงผ่าน socket กับเซิร์ฟเวอร์ที่ spawn เอง (data ชั่วคราว)
 *  A) คน 1 + บอท 3 เล่นจนจบ 3 มือ · step เก่า/ไม่ส่ง step/ไม่ใช่ตาถูกปฏิเสธ · มือคนอื่น/กองจั่วไม่หลุด · ไม่นับสถิติ
 *  B) คน 2 ไม่มีบอท: คนหนึ่งหลุด/รีเฟรชกลางเกมแล้วต่อกลับ = เกมไม่ล้ม (ที่นั่งไม่ถูกตีว่าออก)
 *     · เล่นจนจบ บันทึกสถิติครั้งเดียว (ผู้ชนะ/ผู้แพ้ · resultId) · กดออกจริงในเกม 2 คน = จบ "มีคนออก" ไม่นับสถิติ
 *  C) /m: ผู้เล่นธรรมดา (หัวห้องด้วย) โดนปฏิเสธ · แอดมินเว็บดูทุกมือ/กองจั่ว (ส่งเฉพาะคนขอ) · ตั้งใบถัดไป · ให้ไพ่
 *     · ข้ามเวลา (step ขยับ) · มือพร้อมน็อก · ให้บอทเล่นแทน · จบมือ (ผู้เล่นเห็นเป็นกองหมด) · ห้องไม่ได้ยินอะไร
 *     · 3 คน คนหนึ่งออก เกมเดินต่อ · ใช้ /m แล้วไม่นับสถิติ
 *  D) รีสตาร์ตกลางตา (SIGTERM หลังจั่ว) แล้วบูตใหม่: ตาเดิม มือเดิม step เดิม เล่นต่อได้ บอทเดินต่อ
 *  E) นาฬิกา/บอทค้างจากตาเก่า (ในโปรเซส): ไม่เล่นแทนตาใหม่ของคนเดิม
 *  F) ล่มแรงหลังบันทึกสถิติ แล้วกู้จาก snapshot เก่า: ไม่นับซ้ำ (resultId)
 *
 * รัน: npm run smoke:dummy:play
 */
require('./isolateTestData');
const fs = require('fs');
const path = require('path');
const net = require('net');
const { spawn } = require('child_process');
const { randomUUID } = require('crypto');
const { io } = require('socket.io-client');
const engine = require('../games/dummyEngine');

const DATA_DIR = process.env.GAME_DATA_DIR;
const delay = ms => new Promise(r => setTimeout(r, ms));
let checks = 0;
function assert(c, m) { if (!c) throw new Error(m); checks += 1; }

const FAST_ENV = { DUMMY_HAND_END_MS: '400', DUMMY_BOT_DELAY_MS: '40', DUMMY_BOT_JITTER_MS: '20' };
const MODE = 'dummy';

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
const dummyGames = id => ((statsOf(id) || {}).modeStats || {}).dummy?.games || 0;
function seedSiteAdmin(playerId) {
    fs.mkdirSync(DATA_DIR, { recursive: true });
    const file = path.join(DATA_DIR, 'players.json');
    let players = {};
    try { players = JSON.parse(fs.readFileSync(file, 'utf8')); } catch (error) { players = {}; }
    const now = new Date().toISOString();
    players[playerId] = { playerId, playerName: 'DummyBoss', color: '#e74c3c', avatar: '👤', avatarFrame: 'none', isSiteAdmin: true, createdAt: now, lastSeen: now };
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
    socket.on('dummy_state', s => { if (s) { client.state = s; client.states.push(s); } });
    socket.emit('initPlayer', id);
    await delay(150);
    return client;
}
async function setupRoom(base, players, name) {
    const host = players[0];
    const created = await ack(host.socket, 'createRoom', { playerId: host.id, name: name || 'dummy-smoke', gameMode: MODE, maxPlayers: 4 });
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
        players.forEach(p => p.socket.emit('dummy_requestState', { roomId }));
        return players.every(p => p.state && p.state.status === 'playing' && p.state.hand === 1);
    }, 15000, 'ทุกคนได้ state เกมที่เริ่มแล้ว');
}
const ids = s => (s.self ? s.self.hand.map(c => c.id) : []);

/** มือคนอื่นต้องไม่อยู่ใน state ของ viewer ระหว่างเล่น (เทียบ "id":"XX" ตรง ๆ) */
function assertNoHandLeak(owner, viewer, label) {
    const s = viewer.state;
    if (!s || !['draw', 'play'].includes(s.phase) || !owner.state || owner.state.step !== s.step) return;
    const json = JSON.stringify(s);
    ids(owner.state).forEach(id => assert(!json.includes(`"id":"${id}"`), `${label}: ไพ่ ${id} ในมือคนอื่นหลุดไปที่ state ของอีกคน`));
}

/**
 * ขับคนจริงหนึ่งคนจนจบเกม: ถึงตา → จั่ว → เกิดตอง/เรียงถ้ามี → ทิ้งใบท้ายมือ
 * คำสั่งที่ชนนาฬิกา/อีกคน (step เปลี่ยน) ยอมรับว่าแพ้ได้ แต่ต้องตอบเป็นข้อความ "จังหวะ…"
 */
async function drive(client, label, { until = 180000, onTick } = {}) {
    const acted = new Set();
    const seen = { draws: 0, melds: 0, discards: 0, handEnds: new Set() };
    const deadline = Date.now() + until;
    while (Date.now() < deadline) {
        const s = client.state;
        if (onTick) await onTick(s);
        if (s && s.status === 'finished') break;
        if (s && s.phase === 'handEnd') seen.handEnds.add(s.hand);
        if (s && s.self && s.self.isTurn && !acted.has(s.step)) {
            acted.add(s.step);
            const step = s.step;
            const hand = ids(s);
            let r;
            if (s.phase === 'draw') {
                r = await ack(client.socket, 'dummy_draw', { step });
                if (r.success) seen.draws += 1;
            } else if (s.phase === 'play') {
                let meld = null;
                if (s.availableActions.canMeld && hand.length >= 4) {
                    for (const c of hand) {
                        const t = engine.triplesWith(hand, c)[0];
                        if (t) { meld = t; break; }
                    }
                }
                if (meld) {
                    r = await ack(client.socket, 'dummy_meld', { cardIds: meld, step });
                    if (r.success) seen.melds += 1;
                } else if (s.availableActions.canDiscard) {
                    r = await ack(client.socket, 'dummy_discard', { cardId: hand[hand.length - 1], step });
                    if (r.success) seen.discards += 1;
                }
            }
            if (r) assert(r.success || /จังหวะ|ยังไม่ถึงตา|จบแล้ว/.test(r.error || ''), `${label}: คำสั่งล้ม ${JSON.stringify(r)}`);
        }
        await delay(20);
    }
    assert(client.state && client.state.status === 'finished', `${label}: เกมไม่จบ phase=${client.state && client.state.phase} hand=${client.state && client.state.hand}`);
    return seen;
}

async function scenarioBots(base) {
    const human = await makeClient(base);
    const roomId = await setupRoom(base, [human], 'dummy-bots');
    const outsider = await makeClient(base);
    const denied = await ack(outsider.socket, 'dummy_addBots', { roomId, count: 1 });
    assert(denied.success === false, 'คนนอกห้อง/ไม่ใช่หัวห้องเพิ่มบอทไม่ได้');
    outsider.socket.close();
    const added = await ack(human.socket, 'dummy_addBots', { roomId, count: 5 });
    assert(added.success && added.added === 3, `หัวห้องเพิ่มบอทได้ถึง 4 ที่นั่ง ${JSON.stringify(added)}`);
    const page = await fetch(`${base}/game/${roomId}?playerId=${encodeURIComponent(human.id)}`, { redirect: 'manual' });
    assert(page.status === 302 || page.status === 200, `หน้าเกมก่อนเริ่มไม่ 500 (${page.status})`);
    await startGame(roomId, human, [human]);
    const late = await ack(human.socket, 'dummy_addBots', { roomId, count: 1 });
    assert(late.success === false, 'เริ่มเกมแล้วเพิ่มบอทไม่ได้');
    const s0 = human.state;
    assert(s0.mode === MODE && s0.totalHands === 3 && s0.players.length === 4 && s0.players.filter(p => p.isBot).length === 3, 'คน 1 บอท 3 · 3 มือ');
    assert(s0.self.hand.length === 7 && s0.stockCount === 52 - 28 - 1 && s0.discard.length === 1 && s0.headCard, '4 คนได้คนละ 7 ใบ + หัว 1 ใบ');
    assert(s0.hasBots === true && s0.turn.playerId === human.id && s0.phase === 'draw', 'มือ 1 เริ่มที่ที่นั่งแรก (หัวห้อง)');
    const json = JSON.stringify(s0);
    assert(!/"stock"|debugUsed|"_auto"|foolCheck|"ranked"/.test(json), 'state ไม่มีกองจั่ว/ข้อมูล /m');
    assert(s0.players.filter(p => !p.isSelf).every(p => p.hand === undefined && p.handCount === 7), 'คนอื่นเห็นแค่จำนวนไพ่');
    const html = await (await fetch(`${base}/game/${roomId}?playerId=${encodeURIComponent(human.id)}`)).text();
    assert(html.includes('id="dummy-board"') && html.includes('/js/dummyBoard.js'), 'หน้าเกม render กระดานดัมมี่');
    assert(!html.includes('"stock"'), 'หน้าเกมไม่ฝังกองจั่ว');

    // คำสั่งผิดถูกปฏิเสธ (state ไม่ขยับ)
    const step = s0.step;
    let r = await ack(human.socket, 'dummy_draw', { step: step - 1 });
    assert(r.success === false && /จังหวะ/.test(r.error), 'step เก่าถูกปฏิเสธ ' + JSON.stringify(r));
    r = await ack(human.socket, 'dummy_draw', {});
    assert(r.success === false && /จังหวะ/.test(r.error), 'ไม่ส่ง step ถูกปฏิเสธ');
    r = await ack(human.socket, 'dummy_discard', { cardId: ids(s0)[0], step });
    assert(r.success === false && /จั่ว/.test(r.error), 'ยังไม่จั่วทิ้งไม่ได้ ' + JSON.stringify(r));
    r = await ack(human.socket, 'dummy_take', { index: 0, step, cardIds: ['ZZ', '__proto__'] });
    assert(r.success === false, 'ไพ่แปลกถูกปฏิเสธ');
    for (const bad of ['7S', { 0: '7S' }, 5, true]) {
        r = await ack(human.socket, 'dummy_take', { index: 0, step, cardIds: bad });
        assert(r.success === false && r.step === step, 'cardIds ที่ไม่ใช่ array ถูกปฏิเสธ (ไม่กลายเป็นเก็บเฉย ๆ) ' + JSON.stringify([bad, r]));
    }
    // กดเบิ้ล: จั่วสองครั้ง step เดียวกัน ผ่านครั้งเดียว
    const [a, b] = await Promise.all([ack(human.socket, 'dummy_draw', { step }), ack(human.socket, 'dummy_draw', { step })]);
    assert([a, b].filter(x => x.success).length === 1, 'กดจั่วเบิ้ลผ่านครั้งเดียว ' + JSON.stringify([a, b]));
    await waitFor(() => human.state.phase === 'play' && human.state.self.hand.length === 8, 5000, 'จั่วแล้วมี 8 ใบ');
    assert(human.state.stockCount === s0.stockCount - 1, 'กองจั่วลด 1 ใบ');

    const seen = await drive(human, 'bots');
    const fin = human.state;
    assert(fin.phase === 'finished' && fin.hand === 3 && fin.handResults.length === 3, 'จบครบ 3 มือ');
    assert(fin.standings && fin.standings.length === 4 && fin.winner && fin.lastHand && fin.lastHand.rows.length === 4, 'มีอันดับ/ผู้ชนะ/สรุปมือสุดท้าย');
    fin.players.forEach(p => {
        const sum = fin.handResults.reduce((acc, h) => acc + (h.rows.find(x => x.playerId === p.playerId) || { net: 0 }).net, 0);
        assert(sum === p.total, `แต้มรวม ${p.name} = ผลรวม 3 มือ`);
    });
    // แผ่น "ประวัติ": มีรายการหลังเล่น · ไพ่ในรายการเป็นรหัสไพ่ล้วน (ไม่มีกองจั่ว/มือ) · ผลมือก่อนครบ 3 มือ
    assert(fin.history.length > 3 && fin.history.some(h => h.by && h.cards && h.cards.length), 'ประวัติมีการเล่นพร้อมไพ่');
    assert(fin.history.every(h => ['icon', 'text', 'kind', 'by', 'cards', 'at'].every(k => k in h) && h.kind !== 'draw'), 'ประวัติไม่บันทึกการจั่ว โครงสร้างครบ');
    assert(fin.history.every(h => h.cards.every(c => /^(A|[2-9]|10|J|Q|K)[SHDC]$/.test(c))), 'ไพ่ในประวัติเป็นรหัสไพ่');
    assert(fin.handResults.every(h => h.rows.length === 4 && h.rows.every(r => typeof r.net === 'number' && !('handCards' in r))), 'ผลมือก่อนมีแต่ net');
    assert(seen.draws > 3 && seen.discards > 3, 'คนจริงได้เล่นหลายตา ' + JSON.stringify({ ...seen, handEnds: [...seen.handEnds] }));
    await delay(800);
    assert(dummyGames(human.id) === 0, 'เกมที่มีบอทไม่บันทึกสถิติ');
    human.socket.close();
    console.log(`  ✓ คน 1 + บอท 3 จบ 3 มือ (เกิด ${seen.melds} · ทิ้ง ${seen.discards}) ไม่นับสถิติ`);
}

async function scenarioHumans(base) {
    let p1 = await makeClient(base);
    let p2 = await makeClient(base);
    const roomId = await setupRoom(base, [p1, p2], 'dummy-humans');
    await startGame(roomId, p1, [p1, p2]);
    assert(p1.state.hasBots === false && p1.state.self.hand.length === 11 && p2.state.self.hand.length === 11, '2 คน คนละ 11 ใบ');
    assertNoHandLeak(p1, p2, 'เริ่มเกม');
    assertNoHandLeak(p2, p1, 'เริ่มเกม');
    // ไม่ใช่ตา
    let r = await ack(p2.socket, 'dummy_draw', { step: p2.state.step });
    assert(r.success === false && /ยังไม่ถึงตา/.test(r.error), 'ไม่ใช่ตาจั่วไม่ได้ ' + JSON.stringify(r));
    // สองคนสั่งพร้อมกัน step เดียวกัน: เฉพาะเจ้าของตาผ่าน
    const step = p1.state.step;
    const [x, y] = await Promise.all([ack(p1.socket, 'dummy_draw', { step }), ack(p2.socket, 'dummy_draw', { step })]);
    assert(x.success && !y.success, 'สั่งพร้อมกัน ผ่านเฉพาะเจ้าของตา');

    // p2 หลุด/รีเฟรช: ปิด socket แล้วต่อกลับ — ที่นั่งไม่ถูกตีว่าออก เกมไม่ล้ม
    const p2Id = p2.id;
    p2.socket.close();
    await delay(1500);
    p1.socket.emit('dummy_requestState', { roomId });
    await delay(300);
    assert(p1.state.status === 'playing' && !p1.state.abandoned, 'อีกคนหลุด เกมยังเล่นต่อ');
    assert(p1.state.players.find(p => p.playerId === p2Id).left === false, 'คนหลุดไม่ถูกตีว่าออกจากโต๊ะ');
    const refreshed = await fetch(`${base}/game/${roomId}?playerId=${encodeURIComponent(p2Id)}`);
    assert(refreshed.status === 200, 'รีเฟรชหน้าเกมได้ ' + refreshed.status);
    p2 = await makeClient(base, p2Id);
    p2.socket.emit('setRoom', { roomId, playerId: p2Id });
    await waitFor(() => {
        p2.socket.emit('dummy_requestState', { roomId });
        return p2.state && p2.state.self && p2.state.self.hand.length === 11;
    }, 8000, 'ต่อกลับแล้วได้มือเดิม');
    assert(p2.state.status === 'playing' && p2.state.self.left === false && !p2.state.abandoned, 'ต่อกลับ: ยังเป็นผู้เล่น เกมไม่ล้ม');

    await Promise.all([drive(p1, 'humans/p1'), drive(p2, 'humans/p2', {
        onTick: () => assertNoHandLeak(p1, p2, 'ระหว่างเล่น')
    })]);
    const fin = p1.state;
    assert(fin.standings.length === 2 && fin.winner && !fin.abandoned && fin.hand === 3, 'คน 2 คนจบ 3 มือมีผู้ชนะ');
    const winnerId = fin.winner.playerId;
    const loserId = winnerId === p1.id ? p2.id : p1.id;
    await waitFor(() => dummyGames(winnerId) === 1 && dummyGames(loserId) === 1, 8000, 'บันทึกสถิติคนจริง 2 คน');
    await delay(1500);
    const w = statsOf(winnerId);
    const l = statsOf(loserId);
    assert(w.modeStats.dummy.games === 1 && w.modeStats.dummy.wins === 1 && w.modeStats.dummy.losses === 0, 'ผู้ชนะได้ 1 ชนะ (ครั้งเดียว) ' + JSON.stringify(w.modeStats.dummy));
    assert(l.modeStats.dummy.games === 1 && l.modeStats.dummy.wins === 0 && l.modeStats.dummy.losses === 1, 'ผู้แพ้ได้ 1 แพ้ (ครั้งเดียว)');
    const hist = (w.gameHistory || []).filter(e => e.mode === MODE);
    assert(hist.length === 1 && hist[0].won === true && /^dummy:/.test(hist[0].resultId || '') && /ดัมมี่/.test(hist[0].resultText || ''), 'ประวัติเกมเดียว พร้อม resultId ' + JSON.stringify(hist));
    assert(hist[0].total === fin.winner.total, 'ประวัติเก็บแต้มรวม');
    p1.socket.close(); p2.socket.close();
    console.log('  ✓ คน 2 คน: หลุด/รีเฟรชแล้วต่อกลับเกมไม่ล้ม · จบแล้วบันทึกสถิติครั้งเดียว');
}

/** เกม 2 คน คนหนึ่งกดออกจริง = จบ "มีคนออก" ไม่นับสถิติ ไม่ค้าง */
async function scenarioRealLeave(base) {
    const p1 = await makeClient(base);
    const p2 = await makeClient(base);
    const roomId = await setupRoom(base, [p1, p2], 'dummy-leave');
    await startGame(roomId, p1, [p1, p2]);
    const left = await ack(p2.socket, 'leaveRoom', { roomId });
    assert(left.success !== false, 'p2 ออกจากห้อง');
    await waitFor(() => p1.state.status === 'finished', 8000, 'เกม 2 คนมีคนออก = จบ');
    assert(p1.state.abandoned === true && /ออก/.test(p1.state.finishReason || ''), 'จบแบบ "มีคนออก" ' + p1.state.finishReason);
    await delay(800);
    assert(dummyGames(p1.id) === 0 && dummyGames(p2.id) === 0, 'มีคนออกไม่นับสถิติ');
    p1.socket.close(); p2.socket.close();
    console.log('  ✓ เกม 2 คน กดออกจริง: จบ "มีคนออก" ไม่นับสถิติ');
}

async function scenarioAdmin(base, adminId) {
    const regular = await makeClient(base);
    const admin = await makeClient(base, adminId);
    const third = await makeClient(base);
    const roomId = await setupRoom(base, [regular, admin, third], 'dummy-admin');
    const sinceWait = Date.now();
    admin.socket.emit('dummy_admin_reveal');
    await waitEvent(admin, 'dummy_admin_reveal_empty', sinceWait);
    await startGame(roomId, regular, [regular, admin, third]);
    const all = [regular, admin, third];

    // ผู้เล่นธรรมดา (หัวห้องด้วย) ใช้ /m ไม่ได้
    const since = Date.now();
    regular.socket.emit('dummy_admin_reveal');
    await waitEvent(regular, 'dummy_admin_reveal_denied', since);
    let r = await ack(regular.socket, 'dummy_debug_skipTimer', {});
    assert(r.success === false && /แอดมิน/.test(r.error), 'คนธรรมดา skipTimer ถูกปฏิเสธ ' + JSON.stringify(r));
    r = await ack(regular.socket, 'dummy_debug', { action: 'endHand' });
    assert(r.success === false && /แอดมิน/.test(r.error), 'คนธรรมดา endHand ถูกปฏิเสธ');
    r = await ack(third.socket, 'dummy_debug_giveCard', { target: third.id, card: 'AS' });
    assert(r.success === false, 'คนธรรมดา giveCard ถูกปฏิเสธ');
    assert(regular.state.hand === 1 && regular.state.phase === 'draw', 'คำสั่งที่ถูกปฏิเสธไม่แตะเกม');

    // แอดมิน: ดูทุกมือ + ลำดับกองจั่ว (เฉพาะ socket ที่ขอ)
    const since2 = Date.now();
    admin.socket.emit('dummy_admin_reveal');
    const reveal = (await waitEvent(admin, 'dummy_admin_reveal', since2)).payload;
    assert(reveal && reveal.mode === MODE && Array.isArray(reveal.stock) && reveal.stock.length === regular.state.stockCount, 'reveal เห็นกองจั่วทั้งกอง');
    assert(reveal.players.length === 3 && reveal.players.every(p => Array.isArray(p.hand) && p.hand.length === 9), 'reveal เห็นมือทุกคน');
    assert(reveal.players.find(p => p.playerId === regular.id).hand.join() === ids(regular.state).join(), 'reveal ตรงกับมือจริง');

    // ตั้งใบถัดไปในกองจั่ว แล้วคนที่ถึงตาจั่วได้ใบนั้น
    const nextCard = reveal.stock[5];
    r = await ack(admin.socket, 'dummy_debug_setNextStock', { card: nextCard });
    assert(r.success && r.note, 'ตั้งใบถัดไปได้ ' + JSON.stringify(r));
    await waitFor(() => regular.state.step > reveal.step, 3000, 'state ขยับหลัง setNextStock');
    r = await ack(regular.socket, 'dummy_draw', { step: regular.state.step });
    assert(r.success, 'regular จั่ว ' + JSON.stringify(r));
    await waitFor(() => ids(regular.state).includes(nextCard), 3000, 'จั่วได้ใบที่ตั้งไว้');

    // ให้ไพ่จากกองจั่ว
    const since3 = Date.now();
    admin.socket.emit('dummy_admin_reveal');
    const reveal2 = (await waitEvent(admin, 'dummy_admin_reveal', since3)).payload;
    const gift = reveal2.stock[0];
    r = await ack(admin.socket, 'dummy_debug_giveCard', { target: third.id, card: gift });
    assert(r.success, 'ให้ไพ่ได้ ' + JSON.stringify(r));
    await waitFor(() => ids(third.state).includes(gift) && third.state.self.hand.length === 9, 3000, 'third ได้ไพ่ที่ให้ (จำนวนเท่าเดิม)');

    // ข้ามเวลา: step ขยับทันที แล้วนาฬิกาเล่นแทนตา regular
    const beforeSkip = admin.state.step;
    r = await ack(admin.socket, 'dummy_debug_skipTimer', {});
    assert(r.success, 'skipTimer ได้');
    await waitFor(() => admin.state.step > beforeSkip, 3000, 'skipTimer แล้ว step ขยับ');
    await waitFor(() => admin.state.turn && admin.state.turn.playerId === admin.id && admin.state.phase === 'draw', 5000, 'หมดเวลาแล้วเล่นแทน regular → ตา admin');
    assert(regular.state.self.hand.length <= 9 && regular.state.discard.length >= 2, 'regular ถูกเล่นแทน (จั่ว · เกิดถ้าได้ · ทิ้ง)');

    // มือพร้อมน็อก: จั่ว → เกิด 3 ใบเดิม → ทิ้งใบสุดท้าย = น็อก (มืด เพราะยังไม่เคยเกิด)
    r = await ack(admin.socket, 'dummy_debug_knockReady', { target: admin.id });
    assert(r.success, 'knockReady ได้ ' + JSON.stringify(r));
    await waitFor(() => admin.state.self.hand.length === 3, 3000, 'มือพร้อมน็อก 3 ใบ');
    const triple = ids(admin.state);
    assert(engine.isValidMeld(triple), 'มือพร้อมน็อกเป็นชุดเกิด');
    assert((await ack(admin.socket, 'dummy_draw', { step: admin.state.step })).success, 'admin จั่ว');
    await waitFor(() => admin.state.phase === 'play' && admin.state.self.hand.length === 4, 3000, 'admin มี 4 ใบ');
    r = await ack(admin.socket, 'dummy_meld', { cardIds: triple, step: admin.state.step });
    assert(r.success, 'admin เกิด ' + JSON.stringify(r));
    await waitFor(() => admin.state.self.hand.length === 1, 3000, 'เหลือ 1 ใบ');
    r = await ack(admin.socket, 'dummy_discard', { cardId: ids(admin.state)[0], step: admin.state.step });
    assert(r.success, 'admin ทิ้งใบสุดท้าย ' + JSON.stringify(r));
    await waitFor(() => regular.state.handResults.length === 1, 5000, 'มือ 1 จบ');
    assert(regular.state.handResults[0].reason === 'knock' && regular.state.handResults[0].knockerId === admin.id, 'admin น็อกมือ 1');

    // มือ 2 (เริ่มที่ admin): ให้บอทเล่นแทนตานี้
    await waitFor(() => regular.state.hand === 2 && ['draw', 'play'].includes(regular.state.phase), 5000, 'เข้ามือ 2');
    assert(regular.state.turn.playerId === admin.id, 'มือ 2 เริ่มที่ที่นั่งถัดไป');
    r = await ack(admin.socket, 'dummy_debug_botTurn', {});
    assert(r.success, 'botTurn ได้ ' + JSON.stringify(r));
    await waitFor(() => regular.state.turn && regular.state.turn.playerId === third.id, 5000, 'บอทเล่นตา admin แล้วส่งตาต่อ');

    // คนหนึ่งออกจริง (3 คน) ตอนถึงตาเขา — เกมเดินต่อ ตาของคนออกถูกเล่นแทน
    const leftAck = await ack(third.socket, 'leaveRoom', { roomId });
    assert(leftAck.success !== false, 'third ออก');
    await waitFor(() => (regular.state.players.find(p => p.playerId === third.id) || {}).left === true, 8000, 'ที่นั่ง third เป็นออกแล้ว');
    assert(regular.state.status === 'playing' && !regular.state.abandoned, '3 คน คนหนึ่งออก เกมเดินต่อ');
    await waitFor(() => regular.state.turn && regular.state.turn.playerId === regular.id, 5000, 'ตาของคนออกถูกเล่นแทนทันที');
    r = await ack(admin.socket, 'dummy_debug_knockReady', { target: third.id });
    assert(r.success === false && /ออกจากโต๊ะ/.test(r.error), 'เป้าที่ออกแล้วถูกปฏิเสธ ' + JSON.stringify(r));
    r = await ack(admin.socket, 'dummy_debug', { action: 'boom' });
    assert(r.success === false, 'คำสั่งแปลกถูกปฏิเสธ');

    // จบมือ: ผู้เล่นเห็นเหมือนกองหมด ไม่รู้ว่ามี /m
    r = await ack(admin.socket, 'dummy_debug_endHand', {});
    assert(r.success, 'จบมือได้ ' + JSON.stringify(r));
    await waitFor(() => regular.state.handResults.length === 2, 5000, 'มือ 2 จบ');
    assert(regular.state.handResults[1].reason === 'stock', 'ผู้เล่นเห็นเหตุจบมือ = กองหมด');
    await waitFor(() => regular.state.hand === 3 && ['draw', 'play'].includes(regular.state.phase), 5000, 'เข้ามือ 3');
    r = await ack(admin.socket, 'dummy_debug', { action: 'endHand' });
    assert(r.success, 'จบมือ 3 (จบเกม)');
    await waitFor(() => regular.state.status === 'finished', 5000, 'จบเกม');
    assert(regular.state.lastHand.reason === 'stock', 'สรุปมือสุดท้ายไม่บอก /m');

    await delay(800);
    for (const c of [regular, third]) {
        assert(!c.events.some(e => /^dummy_admin_reveal$/.test(e.eventName)), 'คนอื่นไม่ได้รับ reveal');
        const blob = JSON.stringify(c.events.map(e => e.payload || null));
        assert(!/"reason":"admin"|debugUsed|"stock":\[|\(\/m |ใช้ \/m/.test(blob), 'ห้องไม่ได้ยิน/เห็นร่องรอย /m');
    }
    for (const id of [regular.id, admin.id, third.id]) assert(dummyGames(id) === 0, 'ใช้ /m แล้วไม่นับสถิติ');
    all.forEach(c => c.socket.close());
    console.log('  ✓ /m: ปฏิเสธคนธรรมดา · reveal เฉพาะแอดมิน · ใบถัดไป/ให้ไพ่/ข้ามเวลา/พร้อมน็อก/บอทเล่นแทน/จบมือ · ไม่มีร่องรอย · ไม่นับสถิติ');
}

/** SIGTERM กลางตา (จั่วแล้ว ยังไม่ทิ้ง) แล้วบูตใหม่: ตาเดิม มือเดิม เล่นต่อได้ บอทเดินต่อ */
async function scenarioRestart() {
    const port = await getPort();
    const base = `http://127.0.0.1:${port}`;
    // นาฬิกาต่อตายาวมาก — ให้แน่ใจว่าตาค้างอยู่ตอนดับเครื่อง (ไม่ถูกเล่นแทนก่อน)
    let server = await bootServer(port, { DUMMY_TURN_MS: '600000' });
    let human;
    try {
        human = await makeClient(base);
        const roomId = await setupRoom(base, [human], 'dummy-restart');
        assert((await ack(human.socket, 'dummy_addBots', { roomId, count: 1 })).success, 'เพิ่มบอท');
        await startGame(roomId, human, [human]);
        assert((await ack(human.socket, 'dummy_draw', { step: human.state.step })).success, 'จั่ว');
        await waitFor(() => human.state.phase === 'play', 5000, 'เข้าช่วงเล่น');
        const before = human.state;
        human.socket.close();
        await stopServer(server, 'SIGTERM');
        const rawRooms = readJson('rooms.json') || [];
        const saved = (Array.isArray(rawRooms) ? rawRooms : Object.values(rawRooms)).find(r => r && r.roomId === roomId);
        assert(saved && saved.gameState && saved.gameState.phase === 'play' && saved.gameState.turn.playerId === human.id, 'SIGTERM เซฟห้องกลางตา');
        assert(!('_auto' in saved.gameState), 'ไม่มีธงเล่นแทนค้างใน snapshot');

        server = await bootServer(port, { DUMMY_TURN_MS: '600000' });
        human = await makeClient(base, human.id);
        human.socket.emit('setRoom', { roomId, playerId: human.id });
        await waitFor(() => {
            human.socket.emit('dummy_requestState', { roomId });
            return human.state && human.state.phase === 'play';
        }, 15000, 'บูตใหม่แล้วได้ตาเดิม');
        const resumed = human.state;
        assert(resumed.status === 'playing' && resumed.self.isTurn && resumed.step === before.step, 'ตาเดิม step เดิม');
        assert(ids(resumed).join() === ids(before).join() && resumed.stockCount === before.stockCount, 'มือเดิม กองจั่วเดิม');
        const r = await ack(human.socket, 'dummy_discard', { cardId: ids(resumed)[0], step: resumed.step });
        assert(r.success, 'หลังกู้ทิ้งไพ่ต่อได้ ' + JSON.stringify(r));
        await waitFor(() => human.state.self.isTurn && human.state.phase === 'draw' && human.state.step > resumed.step + 1, 10000, 'บอทเล่นตาของมันแล้วกลับมาตาคน');
        human.socket.close();
        console.log('  ✓ รีสตาร์ตกลางตา: ตา/มือ/step เดิม เล่นต่อได้ บอทเดินต่อ');
    } catch (error) {
        console.error(server.logs().slice(-2000));
        throw error;
    } finally {
        if (human) human.socket.close();
        await stopServer(server, 'SIGKILL');
    }
}

function makeRuntime(room, statsManager = null, extra = {}) {
    const createRuntime = require('../games/dummyRuntime');
    const fakeIo = { to: () => ({ emit: () => {} }) };
    return createRuntime(() => ({ io: fakeIo, roomManager: { getRoom: () => room, schedulePersistRooms() {} }, statsManager, ...extra }));
}

/** engine โยน error ตอนนาฬิกาหมด: ต้องถอยห่าง (ไม่ใช่ทุก 150ms ตลอดไป) และรายงานครั้งเดียว · หายแล้วเดินต่อปกติ */
async function scenarioRetryBackoff() {
    const room = { roomId: 'backoff-' + Date.now(), name: 'backoff', settings: { gameMode: MODE }, players: [{ playerId: 'p0', playerName: 'A' }, { playerId: 'p1', playerName: 'B' }] };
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
        // 150 → 300 → 600 → 1200 … = ไม่เกิน ~5 ครั้งใน 1.6 วิ (แบบเดิม 150ms ตลอด = 10+)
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

/** นาฬิกา/บอทที่ตั้งไว้ตอนตาเก่า ต้องไม่ไปเล่นตาใหม่ของคนเดิม (ในโปรเซส · ไม่ผ่าน emitRoomState ให้ตั้งใหม่) */
async function scenarioStaleTimers() {
    process.env.DUMMY_BOT_DELAY_MS = '150';
    process.env.DUMMY_BOT_JITTER_MS = '1';
    // นาฬิกาต่อตา: p0 ตาแรก → ตั้งนาฬิกา 200ms → เล่นสองตา (p0, p1) กลับมาตา p0 ใหม่ → นาฬิกาเก่าดังต้องไม่เล่นแทน
    const room = { roomId: 'stale-' + Date.now(), name: 'stale', settings: { gameMode: MODE }, players: [{ playerId: 'p0', playerName: 'A' }, { playerId: 'p1', playerName: 'B' }] };
    const runtime = makeRuntime(room);
    engine.createGame(room);
    const s = room.gameState;
    s.phaseEndsAt = Date.now() + 200;
    runtime.syncPhaseTimer(room);
    const oldTurn = s.turn.no;
    for (const pid of ['p0', 'p1']) {
        engine.drawStock(room, pid, { step: s.step });
        engine.discard(room, pid, { cardId: room.gameState.players.find(p => p.playerId === pid).hand[0], step: s.step });
    }
    assert(s.turn.playerId === 'p0' && s.turn.no === oldTurn + 2 && s.phase === 'draw', 'กลับมาตา p0 ใหม่');
    const snap = JSON.stringify(s);
    await delay(450);
    assert(JSON.stringify(s) === snap, 'นาฬิกาเก่าดังแล้วไม่เล่นแทนตาใหม่ของ p0');
    // นาฬิกาตั้งใหม่ตาม state ปัจจุบันแทน แล้วหมดเวลาจริงจึงเล่นแทนครั้งเดียว
    s.phaseEndsAt = Date.now() + 150;
    runtime.syncPhaseTimer(room);
    await delay(450);
    assert(s.turn.playerId === 'p1' && s.turn.no === oldTurn + 3, 'นาฬิกาตาปัจจุบันหมด = เล่นแทนครั้งเดียว (ไม่เบิ้ล)');
    runtime.clearTimers(room.roomId);

    // บอท: ตั้งตาบอทแล้ว (แอดมิน/อะไรก็ตาม) เล่นตานั้นไปก่อน → timer บอทเก่าต้องไม่เล่นตาถัดไป
    const room2 = { roomId: 'stale-bot-' + Date.now(), name: 'stale-bot', settings: { gameMode: MODE }, players: [{ playerId: 'h0', playerName: 'H' }, { playerId: 'bot_x1', playerName: 'Bot' }] };
    const runtime2 = makeRuntime(room2);
    engine.createGame(room2);
    const s2 = room2.gameState;
    engine.drawStock(room2, 'h0', { step: s2.step });
    engine.discard(room2, 'h0', { cardId: s2.players[0].hand[0], step: s2.step });
    assert(s2.turn.playerId === 'bot_x1', 'ถึงตาบอท');
    runtime2.scheduleBots(room2);
    engine.playBotTurn(room2, 'bot_x1');
    if (s2.phase === 'draw' && s2.turn.playerId === 'h0') {
        engine.drawStock(room2, 'h0', { step: s2.step });
        engine.discard(room2, 'h0', { cardId: s2.players[0].hand[0], step: s2.step });
    }
    if (s2.status === 'playing' && s2.turn && s2.turn.playerId === 'bot_x1') {
        const snap2 = JSON.stringify(s2);
        await delay(400);
        assert(JSON.stringify(s2) === snap2, 'timer บอทเก่าไม่เล่นตาใหม่ของบอทตัวเดิม');
    } else {
        assert(false, 'ตั้งฉากบอทไม่สำเร็จ phase=' + s2.phase);
    }
    runtime2.clearTimers(room2.roomId);
    console.log('  ✓ นาฬิกา/บอทค้างจากตาเก่าไม่เล่นแทนตาใหม่ · หมดเวลาจริงเล่นแทนครั้งเดียว');
}

/** ล่มแรงหลังบันทึกสถิติ แต่ snapshot ห้องยังไม่มี statsRecordedAt → กู้แล้วต้องไม่นับซ้ำ */
async function scenarioStatsDedupe() {
    const statsManager = require('../managers/statsManager');
    const a = randomUUID();
    const b = randomUUID();
    const room = { roomId: 'dedupe-' + Date.now(), name: 'dedupe', settings: { gameMode: MODE }, players: [{ playerId: a, playerName: 'A' }, { playerId: b, playerName: 'B' }] };
    const runtime = makeRuntime(room, statsManager);
    engine.createGame(room);
    room.gameState.players[0].total = 120;
    engine.finishGame(room, 'ครบ 3 มือ');
    const snapshot = JSON.parse(JSON.stringify(room.gameState));
    runtime.finalizeIfNeeded(room);
    const games = id => ((statsManager.getStats(id) || {}).modeStats || {}).dummy?.games || 0;
    assert(games(a) === 1 && games(b) === 1, 'บันทึกครั้งแรกนับ 1 เกม');
    runtime.finalizeIfNeeded(room);
    assert(games(a) === 1, 'finalize ซ้ำไม่นับซ้ำ');
    room.gameState = snapshot;
    runtime.recover(room);
    assert(room.gameState.statsRecordedAt, 'กู้แล้วตีตราบันทึกแล้ว');
    assert(games(a) === 1 && games(b) === 1, `กู้จาก snapshot เก่าไม่นับซ้ำ (${games(a)}/${games(b)})`);
    const hist = (statsManager.getStats(a).gameHistory || []).filter(e => e.mode === MODE);
    assert(hist.length === 1 && hist[0].resultId === engine.resultIdOf(room) && hist[0].won === true, 'ประวัติมีผลเกมเดียว พร้อม resultId');
    room.gameState = null;
    await delay(5);
    engine.createGame(room);
    engine.finishGame(room, 'ครบ 3 มือ');
    runtime.finalizeIfNeeded(room);
    assert(games(a) === 2, 'เกมถัดไปในห้องเดิมนับเพิ่มตามปกติ');
    runtime.clearTimers(room.roomId);
    console.log('  ✓ ล่มแรงหลังบันทึกสถิติ แล้วกู้จาก snapshot เก่า: ไม่นับซ้ำ (resultId)');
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
        await scenarioRealLeave(base);
        await scenarioAdmin(base, adminId);
    } catch (error) {
        console.error(server.logs().slice(-2500));
        throw error;
    } finally {
        await stopServer(server, 'SIGKILL');
    }
    await scenarioRestart();
    await scenarioStaleTimers();
    await scenarioRetryBackoff();
    await scenarioStatsDedupe();
    console.log(`smoke-dummy-play: ผ่าน ${checks} ข้อ`);
    process.exit(0);
}

main().catch(error => { console.error(error); process.exit(1); });

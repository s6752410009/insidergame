/**
 * ปริศนาฆาตกรรม: เล่นจริงผ่าน socket จนจบเกม (ไม่มี GROQ_API_KEY = ใช้คดี seed)
 *  A) 4 คน: ตั้งเวลาคุยก่อนเริ่ม · ได้บทของตัวเอง (ฆาตกร 1 + ผู้ต้องสงสัย 3) · พร้อม → เล่า → คุย ×3 → โหวต
 *     เปิดเบาะแสส่วนตัวให้ทุกคน · stale step โดนปฏิเสธ · จับฆาตกรได้ · รายงานคดี · สถิติ
 *  B) 8 คน: ตัวละคร 5 + พยาน 3 · โหวตผิดคน → ฆาตกรรอด · สถิติฝั่งฆาตกรชนะ
 *
 * รัน: npm run smoke:mystery:play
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

async function getPort() {
    return new Promise(res => {
        const s = net.createServer();
        s.listen(0, '127.0.0.1', () => { const { port } = s.address(); s.close(() => res(port)); });
    });
}
function bootServer(port, extraEnv = {}) {
    const env = { ...process.env, PORT: String(port), ALLOW_LEGACY_SOCKET_IDENTITY: '1', ...extraEnv };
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
        await delay(40);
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

async function makeClient(base) {
    const socket = await conn(base);
    const id = randomUUID();
    socket.emit('initPlayer', id);
    const client = { socket, id, state: null, states: 0 };
    socket.on('mystery_state', s => { client.state = s; client.states += 1; });
    return client;
}

async function setupRoom(base, count, roomData = {}) {
    const players = [];
    for (let i = 0; i < count; i += 1) players.push(await makeClient(base));
    await delay(300);
    const host = players[0];
    const created = await ack(host.socket, 'createRoom', { playerId: host.id, name: 'mystery-' + count, gameMode: 'mystery', maxPlayers: 8, ...roomData });
    assert(created?.success, 'สร้างห้อง mystery ไม่ได้ ' + JSON.stringify(created));
    const roomId = created.roomId;
    host.socket.emit('setRoom', { roomId, playerId: host.id });
    for (const p of players.slice(1)) {
        const joined = await ack(p.socket, 'joinRoom', { roomId, playerId: p.id });
        assert(joined?.success, 'join ไม่ได้ ' + JSON.stringify(joined));
        p.socket.emit('setRoom', { roomId, playerId: p.id });
    }
    await delay(500);
    return { roomId, host, players };
}

function requestAll(players, roomId) {
    players.forEach(p => p.socket.emit('mystery_requestState', { roomId }));
}
async function startGame(roomId, host, players) {
    const started = await ack(host.socket, 'startGameFromLobby', { roomId });
    assert(started?.success, 'เริ่มเกมไม่ได้ ' + JSON.stringify(started));
    await waitFor(() => {
        requestAll(players, roomId);
        return players.every(p => p.state && p.state.status === 'playing');
    }, 15000, 'ทุกคนได้ state เกมที่เริ่มแล้ว');
}
async function waitStep(players, prevStep, label) {
    await waitFor(() => players.every(p => p.state && p.state.step > prevStep), 8000, label);
}
const cur = players => players[0].state;

/** เล่นตั้งแต่ reveal จนถึง vote — คืนจำนวนเบาะแสที่เปิดให้ทุกคน */
async function playToVote(players) {
    // reveal: ทุกคนกดพร้อม
    assert(cur(players).phase === 'reveal', 'เริ่มที่ช่วงดูการ์ด ได้ ' + cur(players).phase);
    let step = cur(players).step;
    for (const p of players) {
        const r = await ack(p.socket, 'mystery_ready', { step });
        assert(r.success, 'กดพร้อมไม่ได้ ' + JSON.stringify(r));
    }
    await waitStep(players, step, 'reveal → narrate');
    let shared = 0;
    for (let chapter = 1; chapter <= 3; chapter += 1) {
        const s = cur(players);
        assert(s.phase === 'narrate' && s.chapter === chapter, `บท ${chapter}: ต้องเป็นช่วงเล่า ได้ ${s.phase}/${s.chapter}`);
        const narrator = players.find(p => p.id === s.narratorId);
        assert(narrator, 'มีผู้เล่า');
        assert(s.chapterText && s.chapterText.index === chapter && s.chapterText.narration, 'มีเนื้อเรื่องบทนี้');
        step = s.step;
        const done = await ack(narrator.socket, 'mystery_narrated', { step });
        assert(done.success, 'ผู้เล่ากดอ่านจบไม่ได้ ' + JSON.stringify(done));
        await waitStep(players, step, `narrate ${chapter} → discuss`);
        assert(cur(players).phase === 'discuss', 'เข้าช่วงคุยกัน');
        // แชร์เบาะแสส่วนตัว (ถ้ามี) ให้ทุกคนเห็น
        const sharer = players.find(p => p.state.me && p.state.me.privateClues.some(c => c.chapter === chapter));
        if (sharer) {
            const clue = sharer.state.me.privateClues.find(c => c.chapter === chapter);
            const before = sharer.states;
            const r = await ack(sharer.socket, 'mystery_share', { step: sharer.state.step, clueId: clue.id });
            assert(r.success, 'เปิดเบาะแสไม่ได้ ' + JSON.stringify(r));
            await waitFor(() => players.every(p => p.state.sharedClues.some(c => c.id === clue.id)), 5000, 'ทุกคนเห็นเบาะแสที่เปิด');
            assert(sharer.states > before, 'ผู้แชร์ได้ state ใหม่');
            const again = await ack(sharer.socket, 'mystery_share', { step: sharer.state.step, clueId: clue.id });
            assert(again.success === false, 'เปิดเบาะแสเดิมซ้ำต้องไม่ได้');
            shared += 1;
        }
        // เสียงข้างมากกดพร้อมไปต่อ
        step = cur(players).step;
        const need = Math.floor(players.length / 2) + 1;
        for (const p of players.slice(0, need)) {
            const r = await ack(p.socket, 'mystery_skip', { step });
            assert(r.success, 'กดพร้อมไปต่อไม่ได้ ' + JSON.stringify(r));
        }
        await waitStep(players, step, `discuss ${chapter} → next`);
    }
    assert(cur(players).phase === 'vote', 'หลังบท 3 เข้าช่วงโหวต ได้ ' + cur(players).phase);
    return shared;
}

async function scenarioFour(base) {
    const { roomId, host, players } = await setupRoom(base, 4, { mysteryDiscussMinutes: 4 });
    requestAll(players, roomId);
    await waitFor(() => players.every(p => p.state), 5000, 'state ห้องรอ');
    assert(host.state.status === 'waiting' && host.state.discussMinutes === 4, 'ตั้งเวลาคุยตอนสร้างห้อง = 4 ได้ ' + host.state.discussMinutes);
    const notHost = await ack(players[1].socket, 'mystery_configure', { discussMinutes: 6 });
    assert(notHost.success === false, 'คนที่ไม่ใช่หัวห้องตั้งเวลาไม่ได้');
    const conf = await ack(host.socket, 'mystery_configure', { discussMinutes: 99 });
    assert(conf.success, 'หัวห้องตั้งเวลาได้ ' + JSON.stringify(conf));
    await waitFor(() => host.state.discussMinutes === 8, 5000, 'เวลาคุยถูกจำกัดที่ 8');
    assert((await ack(host.socket, 'mystery_configure', { discussMinutes: 3 })).success, 'ตั้ง 3 นาที');
    await waitFor(() => players.every(p => p.state.discussMinutes === 3), 5000, 'ทุกคนเห็น 3 นาที');
    const early = await ack(host.socket, 'mystery_report', {});
    assert(early.success === false, 'รายงานคดีก่อนจบเกมไม่ได้');

    await startGame(roomId, host, players);
    const s0 = host.state;
    assert(s0.phase === 'reveal' && s0.discussMinutes === 3, 'เริ่มที่ reveal และใช้เวลาคุย 3 นาที');
    assert(s0.case && s0.case.title && /[฀-๿]/.test(s0.case.title), 'ได้คดีภาษาไทย');
    const kinds = players.map(p => p.state.me && p.state.me.kind);
    assert(kinds.filter(k => k === 'killer').length === 1, 'ฆาตกร 1 คน ' + kinds);
    assert(kinds.filter(k => k === 'suspect').length === 3, 'ผู้ต้องสงสัย 3 คน ' + kinds);
    assert(new Set(players.map(p => p.state.me.characterId)).size === 4, 'ตัวละครไม่ซ้ำกัน');
    players.forEach(p => {
        const json = JSON.stringify(p.state);
        assert(!json.includes('"solution"'), 'ไม่มีเฉลยใน state');
        assert(p.state.me.isKiller === (p.state.me.kind === 'killer'), 'บทของตัวเองตรงกับ isKiller');
        if (p.state.me.kind !== 'killer') assert(p.state.me.motive === undefined, 'ผู้บริสุทธิ์ไม่เห็นแรงจูงใจ');
        assert(p.state.players.length === 4, 'ที่นั่ง 4');
    });
    const page = await fetch(`${base}/game/${roomId}?playerId=${encodeURIComponent(host.id)}`, { redirect: 'manual' });
    const html = await page.text();
    assert(page.status === 200 && html.includes('mystery-board'), 'หน้าเกม mystery render ได้ ' + page.status);
    const busy = await ack(host.socket, 'mystery_configure', { discussMinutes: 5 });
    assert(busy.success === false, 'ตั้งเวลาคุยระหว่างเกมไม่ได้');
    const midReport = await ack(players[1].socket, 'mystery_report', {});
    assert(midReport.success === false, 'รายงานระหว่างเกมไม่ได้');
    const wrongPhase = await ack(players[1].socket, 'mystery_vote', { step: s0.step, characterId: 'x' });
    assert(wrongPhase.success === false, 'โหวตตอน reveal ไม่ได้');

    const shared = await playToVote(players);
    assert(shared >= 1, 'มีการเปิดเบาะแสส่วนตัวอย่างน้อย 1 ครั้ง');

    const killer = players.find(p => p.state.me.kind === 'killer');
    const killerChar = killer.state.me.characterId;
    const voteStep = host.state.step;
    players.forEach(p => {
        assert(p.state.voteOptions.length === 4 && !p.state.voteOptions.some(o => o.id === p.state.me.characterId), 'ตัวเลือกโหวต = 5 ตัวละคร ลบตัวเอง');
    });
    const stale = await ack(players[1].socket, 'mystery_vote', { step: voteStep - 1, characterId: killerChar === players[1].state.me.characterId ? players[1].state.voteOptions[0].id : killerChar });
    assert(stale.success === false, 'โหวตด้วย step เก่าต้องโดนปฏิเสธ');
    assert(players[1].state.myVote === null, 'stale vote ไม่ถูกบันทึก');
    const selfVote = await ack(killer.socket, 'mystery_vote', { step: voteStep, characterId: killerChar });
    assert(selfVote.success === false, 'โหวตตัวเองไม่ได้');
    for (const p of players) {
        const target = p === killer ? p.state.voteOptions[0].id : killerChar;
        const r = await ack(p.socket, 'mystery_vote', { step: voteStep, characterId: target });
        assert(r.success, 'โหวตไม่ได้ ' + JSON.stringify(r));
    }
    await waitFor(() => players.every(p => p.state.status === 'finished'), 8000, 'เกมจบหลังโหวตครบ');
    const end = host.state;
    assert(end.result && end.result.caught === true && end.result.killerId === killerChar && end.result.reason === 'vote', 'จับฆาตกรได้ ' + JSON.stringify(end.result));
    assert(end.reveal && end.reveal.killerId === killerChar && end.reveal.explanation, 'มีเฉลย');
    assert(end.result.tally[killerChar] === 3, 'ฆาตกรได้ 3 เสียง');

    // รายงานคดี: เฉพาะคนที่นั่งในเกม
    const caseId = end.result.caseId;
    const rep = await ack(players[2].socket, 'mystery_report', {});
    assert(rep.success, 'รายงานคดีหลังจบได้ ' + JSON.stringify(rep));
    await waitFor(() => {
        const rows = readJson('mysteryCases.json') || [];
        const row = rows.find(r => r.caseId === caseId);
        return row && row.reporters.includes(players[2].id);
    }, 5000, 'บันทึกผู้รายงานคดี');

    const late = await makeClient(base);
    await delay(200);
    // คนที่เข้าห้องหลังเกมจบ (อยู่ในห้องแต่ไม่ได้นั่งเล่น) รายงานไม่ได้
    const lateJoin = await ack(late.socket, 'joinRoom', { roomId, playerId: late.id });
    assert(lateJoin?.success, 'เข้าห้องหลังเกมจบได้ ' + JSON.stringify(lateJoin));
    late.socket.emit('setRoom', { roomId, playerId: late.id });
    await delay(400);
    const lateRep = await ack(late.socket, 'mystery_report', {});
    assert(lateRep.success === false && /ไม่ได้เล่นคดีนี้/.test(lateRep.error || ''), 'คนเข้าห้องหลังจบเกมรายงานคดีไม่ได้ ' + JSON.stringify(lateRep));
    // หลังจบ ตั้งเวลาคุยได้อีก
    assert((await ack(host.socket, 'mystery_configure', { discussMinutes: 5 })).success, 'หลังจบตั้งเวลาคุยได้');

    // สถิติ
    await waitFor(() => {
        const rows = statsRows();
        return players.every(p => rows.some(r => r.playerId === p.id && r.modeStats?.mystery?.games === 1));
    }, 8000, 'สถิติ mystery ของทั้ง 4 คน');
    const rows = statsRows();
    players.forEach(p => {
        const row = rows.find(r => r.playerId === p.id);
        const won = p !== killer;
        assert(row.modeStats.mystery.wins === (won ? 1 : 0) && row.modeStats.mystery.losses === (won ? 0 : 1), 'ชนะ/แพ้ถูกฝั่ง');
        const h = row.gameHistory[0];
        assert(h && h.mode === 'mystery' && h.won === won, 'ประวัติเกม mystery');
        if (p === killer) assert(h.caughtAsKiller === true, 'บันทึกว่าฆาตกรโดนจับ');
        else assert(h.votedKiller === true, 'บันทึกว่าโหวตถูก');
        // บทบาท Insider (จอมบงการ/พลเมือง) ต้องไม่ถูกนับจากเกมปริศนาฆาตกรรม
        const rs = row.roleStats || {};
        const wr = row.winByRole || {};
        assert(!rs.traitorCount && !rs.citizenCount && !rs.gameMasterCount, 'mystery ไม่แตะ roleStats ของ Insider ' + JSON.stringify(rs));
        assert(!wr.winAsTraitor && !wr.winAsCitizen, 'mystery ไม่แตะ winByRole ของ Insider ' + JSON.stringify(wr));
        assert(row.totalGames === 1 && row.wins === (won ? 1 : 0), 'นับรวมเกม/ชนะทั้งหมดเหมือนโหมดใหม่อื่น');
    });
    // กลับห้องรอหลังจบเกม → สมาชิกเปิด /room ได้ (ไม่โดนเด้ง game_state_error) → เล่นเกมที่ 2 ได้คดีใหม่
    assert((await ack(late.socket, 'leaveRoom', { roomId, playerId: late.id })).success, 'คนมาทีหลังออกจากห้อง');
    const firstCaseId = end.result.caseId;
    const back = await ack(host.socket, 'returnFinishedToLobby', { roomId });
    assert(back.success, 'หัวห้องพากลับห้องรอได้ ' + JSON.stringify(back));
    await waitFor(() => { requestAll(players, roomId); return players.every(p => p.state.status === 'waiting'); }, 8000, 'ทุกคนกลับห้องรอ');
    for (const p of players) {
        const lobby = await fetch(`${base}/room/${roomId}?playerId=${encodeURIComponent(p.id)}`, { redirect: 'manual' });
        assert(lobby.status === 200, `สมาชิกเปิดห้องรอได้ (ได้ ${lobby.status} ${lobby.headers.get('location') || ''})`);
    }
    assert(host.state.discussMinutes === 5, 'เวลาคุยที่ตั้งไว้ยังอยู่หลังกลับห้องรอ');
    await startGame(roomId, host, players);
    assert(host.state.phase === 'reveal' && host.state.players.length === 4, 'เกมที่ 2 เริ่มด้วย 4 คนเดิม');
    assert(host.state.case.id !== firstCaseId, `เกมที่ 2 ได้คดีใหม่ (${firstCaseId} → ${host.state.case.id})`);
    assert((await ack(host.socket, 'mystery_end', {})).success, 'หัวห้องจบเกมที่ 2 ได้');
    await waitFor(() => players.every(p => p.state.status === 'finished'), 8000, 'เกมที่ 2 จบ');
    [...players, late].forEach(p => p.socket.disconnect());
    console.log('  ✓ 4 คน: เล่นครบ 3 บท จับฆาตกรได้ รายงานคดี สถิติถูก');
}

async function scenarioEight(base) {
    const { roomId, host, players } = await setupRoom(base, 8);
    await startGame(roomId, host, players);
    const kinds = players.map(p => p.state.me.kind);
    assert(kinds.filter(k => k === 'killer').length === 1, '8 คน: ฆาตกร 1');
    assert(kinds.filter(k => k === 'suspect').length === 4, '8 คน: ผู้ต้องสงสัย 4');
    assert(kinds.filter(k => k === 'witness').length === 3, '8 คน: พยาน 3');
    const outsider = await makeClient(base);
    await delay(200);
    await playToVote(players);
    const killer = players.find(p => p.state.me.kind === 'killer');
    const killerChar = killer.state.me.characterId;
    const witness = players.find(p => p.state.me.kind === 'witness');
    assert(witness.state.voteOptions.length === 5, 'พยานโหวตได้ 5 ตัวละคร');
    const scapegoat = host.state.characters.find(c => c.id !== killerChar && c.seated).id;
    const voteStep = host.state.step;
    for (const p of players) {
        const target = p.state.me.characterId === scapegoat ? killerChar : scapegoat;
        const r = await ack(p.socket, 'mystery_vote', { step: voteStep, characterId: target });
        assert(r.success, '8 คน: โหวตไม่ได้ ' + JSON.stringify(r));
    }
    await waitFor(() => players.every(p => p.state.status === 'finished'), 8000, '8 คน: เกมจบ');
    assert(host.state.result.caught === false, 'โหวตผิดคน = ฆาตกรรอด');
    // คนนอกเกมรายงานไม่ได้
    const outRep = await ack(outsider.socket, 'mystery_report', {});
    assert(outRep.success === false, 'คนนอกห้องรายงานคดีไม่ได้');
    await waitFor(() => {
        const rows = statsRows();
        return players.every(p => rows.some(r => r.playerId === p.id && r.modeStats?.mystery?.games === 1));
    }, 8000, 'สถิติ 8 คน');
    const rows = statsRows();
    players.forEach(p => {
        const row = rows.find(r => r.playerId === p.id);
        const won = p === killer;
        assert(row.modeStats.mystery.wins === (won ? 1 : 0), '8 คน: ฆาตกรชนะ คนอื่นแพ้');
    });
    [...players, outsider].forEach(p => p.socket.disconnect());
    console.log('  ✓ 8 คน: พยาน 3 คน โหวตผิดคน ฆาตกรรอด สถิติถูก');
}

async function readyAndNarrate(players) {
    const step = cur(players).step;
    for (const p of players) assert((await ack(p.socket, 'mystery_ready', { step })).success, 'กดพร้อมไม่ได้');
    await waitStep(players, step, 'reveal → narrate');
    assert(cur(players).phase === 'narrate', 'อยู่ช่วงเล่าบท 1');
}
function statsOf(id) { return statsRows().find(r => r.playerId === id); }

/** ฆาตกรกดออกจากห้องกลางเกม → ฝ่ายผู้บริสุทธิ์ชนะ (killer-left) + บันทึกสถิติรวมคนที่ออก */
async function scenarioKillerLeaves(base) {
    const { roomId, host, players } = await setupRoom(base, 4);
    await startGame(roomId, host, players);
    await readyAndNarrate(players);
    const killer = players.find(p => p.state.me.kind === 'killer');
    const rest = players.filter(p => p !== killer);
    const left = await ack(killer.socket, 'leaveRoom', { roomId, playerId: killer.id });
    assert(left.success, 'ออกจากห้องไม่ได้');
    await waitFor(() => rest.every(p => p.state.status === 'finished'), 8000, 'เกมจบเมื่อฆาตกรออก');
    const r = rest[0].state.result;
    assert(r.reason === 'killer-left' && r.caught === true, 'ฆาตกรออก = killer-left ฝ่ายถูกชนะ ' + JSON.stringify(r));
    assert(rest[0].state.reveal.characters.some(c => c.isKiller && c.playerId === killer.id), 'เฉลยยังผูกฆาตกรกับคนที่ออก');
    await waitFor(() => players.every(p => statsOf(p.id)?.modeStats?.mystery?.games === 1), 8000, 'สถิติ killer-left');
    assert(statsOf(killer.id).modeStats.mystery.losses === 1, 'ฆาตกรที่ออกได้แพ้');
    rest.forEach(p => assert(statsOf(p.id).modeStats.mystery.wins === 1, 'ผู้บริสุทธิ์ชนะ'));
    // คนที่ออกกลางเกมกลับเข้าห้องตอนจบเกม → รายงานคดีไม่ได้ (ที่นั่งเดิม left)
    const back = await ack(killer.socket, 'joinRoom', { roomId, playerId: killer.id });
    assert(back.success, 'คนที่ออกกลับเข้าห้องหลังจบเกมได้ ' + JSON.stringify(back));
    killer.socket.emit('setRoom', { roomId, playerId: killer.id });
    await delay(300);
    const leftRep = await ack(killer.socket, 'mystery_report', {});
    assert(leftRep.success === false && /ไม่ได้เล่นคดีนี้/.test(leftRep.error || ''), 'คนที่ออกกลางเกมรายงานคดีไม่ได้ ' + JSON.stringify(leftRep));
    players.forEach(p => p.socket.disconnect());
    console.log('  ✓ ฆาตกรกดออกกลางเกม: killer-left สถิติถูก');
}

/** สมาชิกที่จอดับตอนหัวห้องกดเริ่ม: ได้ดูอย่างเดียว · /room กับ /game ไม่เด้งวนกัน */
async function scenarioOfflineAtStart(base) {
    const { roomId, host, players } = await setupRoom(base, 5);
    const sleeper = players[4];
    const seated = players.slice(0, 4);
    sleeper.socket.disconnect();
    await delay(500);
    await startGame(roomId, host, seated);
    assert(host.state.players.length === 4 && !host.state.players.some(p => p.playerId === sleeper.id), 'เริ่มด้วย 4 ที่นั่งออนไลน์ คนจอดับไม่ได้ที่นั่ง');
    const game = await fetch(`${base}/game/${roomId}?playerId=${encodeURIComponent(sleeper.id)}`, { redirect: 'manual' });
    const html = await game.text();
    assert(game.status === 200 && html.includes('mystery-board'), `คนจอดับตอนเริ่มเปิดหน้าเกมได้ (ได้ ${game.status} ${game.headers.get('location') || ''})`);
    const lobby = await fetch(`${base}/room/${roomId}?playerId=${encodeURIComponent(sleeper.id)}`, { redirect: 'manual' });
    assert(lobby.status === 302 && /\/game\//.test(lobby.headers.get('location') || ''), 'หน้า /room ส่งไป /game (ไม่วน) ' + lobby.status);
    seated.forEach(p => p.socket.disconnect());
    console.log('  ✓ จอดับตอนเริ่ม: ได้ดูอย่างเดียว ไม่เด้งวน');
}

/** ผู้บริสุทธิ์ 3 คนออกทีละคน → ที่นั่งยังอยู่ (ออกแล้ว) · เหลือ 1 คน = abandoned ไม่บันทึกสถิติ */
async function scenarioAbandoned(base) {
    const { roomId, host, players } = await setupRoom(base, 4);
    await startGame(roomId, host, players);
    await readyAndNarrate(players);
    const killer = players.find(p => p.state.me.kind === 'killer');
    const leavers = players.filter(p => p !== killer);
    for (let i = 0; i < leavers.length; i += 1) {
        const p = leavers[i];
        assert((await ack(p.socket, 'leaveRoom', { roomId, playerId: p.id })).success, 'ออกไม่ได้');
        if (i === 0) {
            await waitFor(() => killer.state.players.some(x => x.playerId === p.id && x.present === false), 8000, 'คนออกยังอยู่ในรายชื่อแบบออกแล้ว');
            assert(killer.state.status === 'playing', 'ออก 1 คน เกมยังเดินต่อ');
            const back = await ack(p.socket, 'joinRoom', { roomId, playerId: p.id });
            assert(back.success === false, 'คนที่ออกแล้วกลับเข้าเกมเดิมกลางคันไม่ได้ ' + JSON.stringify(back));
        }
    }
    await waitFor(() => killer.state.status === 'finished', 8000, 'เกมจบเมื่อเหลือคนเดียว');
    assert(killer.state.result.reason === 'abandoned', 'เหลือ 1 คน = abandoned ได้ ' + killer.state.result.reason);
    await delay(600);
    players.forEach(p => assert(!(statsOf(p.id)?.modeStats?.mystery?.games), 'abandoned ไม่นับสถิติ'));
    players.forEach(p => p.socket.disconnect());
    console.log('  ✓ ออก 3 ใน 4: abandoned ไม่นับสถิติ');
}

/** ฆาตกรจอดับเกินเวลากันที่นั่ง → เซิร์ฟเวอร์ลบออก → engine.handlePlayerLeft เจอที่นั่ง → killer-left */
async function scenarioHoldExpiry() {
    const port = await getPort();
    const server = await bootServer(port, { IN_GAME_OFFLINE_HOLD_MS: '3000', SMOKE_FAST_CLEANUP: '1' });
    const base = `http://127.0.0.1:${port}`;
    try {
        const { roomId, host, players } = await setupRoom(base, 4);
        await startGame(roomId, host, players);
        await readyAndNarrate(players);
        const killer = players.find(p => p.state.me.kind === 'killer');
        const rest = players.filter(p => p !== killer);
        killer.socket.disconnect();
        await delay(1000);
        assert(rest[0].state.status === 'playing', 'จอดับสั้น ๆ เกมยังเล่นต่อ');
        await waitFor(() => rest.every(p => p.state.status === 'finished'), 25000, 'หมดเวลากันที่นั่ง → เกมจบ');
        assert(rest[0].state.result.reason === 'killer-left', 'หมดเวลากันที่นั่งของฆาตกร = killer-left ได้ ' + rest[0].state.result.reason);
        rest.forEach(p => p.socket.disconnect());
        console.log('  ✓ ฆาตกรจอดับเกินเวลากันที่นั่ง: killer-left');
    } catch (error) {
        console.error(server.logs().split('\n').slice(-40).join('\n'));
        throw error;
    } finally {
        server.kill('SIGKILL');
    }
}

(async () => {
    const port = await getPort();
    const server = await bootServer(port);
    const base = `http://127.0.0.1:${port}`;
    try {
        await scenarioFour(base);
        await scenarioEight(base);
        await scenarioKillerLeaves(base);
        await scenarioOfflineAtStart(base);
        await scenarioAbandoned(base);
        await scenarioHoldExpiry();
        console.log(`MYSTERY_PLAY OK (${checks} checks)`);
    } catch (error) {
        console.error('❌', error.message);
        console.error(server.logs().split('\n').slice(-60).join('\n'));
        process.exitCode = 1;
    } finally {
        server.kill('SIGKILL');
    }
})();

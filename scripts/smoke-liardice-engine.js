/**
 * เทสตรรกะเต๋าโกหก (ไม่ต้องมีเซิร์ฟเวอร์)
 * รัน: node scripts/smoke-liardice-engine.js
 */

const engine = require('../games/liarDiceEngine');

let passed = 0;
function assert(cond, msg) {
    if (!cond) throw new Error('FAIL: ' + msg);
    passed += 1;
}
function eq(a, b, msg) {
    assert(a === b, `${msg} — ได้ ${JSON.stringify(a)} ต้องเป็น ${JSON.stringify(b)}`);
}
function throws(fn, pattern, msg) {
    let error = null;
    try { fn(); } catch (e) { error = e; }
    assert(error, msg + ' (ต้อง throw)');
    if (pattern) assert(pattern.test(error.message), `${msg} — ข้อความ "${error.message}"`);
}
function rejectsUnchanged(room, fn, pattern, msg) {
    const before = JSON.stringify(room.gameState);
    throws(fn, pattern, msg);
    eq(JSON.stringify(room.gameState), before, msg + ' — state ไม่เปลี่ยน');
}

function seeded(seed) {
    let a = seed >>> 0;
    const next = () => {
        a = (a + 0x6D2B79F5) >>> 0;
        let t = a;
        t = Math.imul(t ^ (t >>> 15), t | 1);
        t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
    return (min, max) => min + Math.floor(next() * (max - min));
}

function mkRoom(n = 3, { bots = false, rng = seeded(1) } = {}) {
    const players = [];
    for (let i = 0; i < n; i += 1) players.push({ playerId: bots && i > 0 ? `bot_${i}` : `p${i}`, playerName: `P${i}` });
    const room = { roomId: 'R1', admin: 'p0', players };
    engine.createGame(room, { rng });
    return room;
}
const gs = room => room.gameState;
const cur = room => gs(room).turn.playerId;
const idOf = (room, seat) => gs(room).players[seat].playerId;
const player = (room, id) => gs(room).players.find(p => p.playerId === id);

/** กำหนดเต๋า + ให้ seat เป็นคนเริ่ม (ทอยใหม่แบบกำหนด) */
function setup(room, dice, startSeat = 0) {
    const s = gs(room);
    s.players.forEach((p, i) => { p.dice = dice[i].slice(); });
    s.round = Math.max(0, s.round);
    s.bid = null;
    s.bids = [];
    s.phase = 'bidding';
    s.reveal = null;
    s.turn = { playerId: s.players[startSeat].playerId, no: (s.turnNo += 1) };
    s.startSeat = startSeat;
    s.step += 1;
}
function bidAs(room, id, quantity, face) {
    return engine.bid(room, id, { quantity, face, step: gs(room).step });
}
function callAs(room, id) {
    return engine.call(room, id, { step: gs(room).step });
}

/** ผลต่างต้องเป็น 0: สลับเต๋าคนอื่นแล้ว client state ของผู้ชมต้องเหมือนเดิมทุกไบต์ */
function assertNoLeak(room, label) {
    const s = gs(room);
    if (s.phase === 'reveal' || s.phase === 'finished') return;
    s.players.forEach(viewer => {
        const before = JSON.stringify(engine.buildClientState(room, viewer.playerId));
        const saved = s.players.map(p => p.dice.slice());
        s.players.forEach(p => { if (p.playerId !== viewer.playerId) p.dice = p.dice.map(d => (d % 6) + 1); });
        const after = JSON.stringify(engine.buildClientState(room, viewer.playerId));
        s.players.forEach((p, i) => { p.dice = saved[i]; });
        eq(after, before, `${label}: ${viewer.playerId} ไม่เห็นเต๋าคนอื่น`);
    });
    // ผู้ชมนอกโต๊ะ (คนดู) ต้องไม่เห็นเต๋าใครเลย
    const spec = JSON.stringify(engine.buildClientState(room, 'nobody'));
    const saved = s.players.map(p => p.dice.slice());
    s.players.forEach(p => { p.dice = p.dice.map(d => (d % 6) + 1); });
    const spec2 = JSON.stringify(engine.buildClientState(room, 'nobody'));
    s.players.forEach((p, i) => { p.dice = saved[i]; });
    eq(spec2, spec, `${label}: คนนอกไม่เห็นเต๋า`);
    assert(!JSON.stringify(engine.buildClientState(room, 'p0')).includes('"_'), `${label}: ไม่มีธงภายใน`);
}

// ---------- เปิดเกม ----------
(function () {
    const room = mkRoom(4);
    const s = gs(room);
    eq(s.status, 'playing', 'เริ่มเกม');
    eq(s.phase, 'bidding', 'เฟสทาย');
    eq(s.round, 1, 'รอบ 1');
    assert(s.players.every(p => p.dice.length === 5 && p.dice.every(d => d >= 1 && d <= 6)), 'ทุกคน 5 ลูก หน้า 1–6');
    throws(() => engine.createGame({ players: [{ playerId: 'a' }] }), /2–6/, 'คนเดียวเล่นไม่ได้');
    throws(() => engine.createGame({ players: Array.from({ length: 7 }, (_, i) => ({ playerId: 'x' + i })) }), /2–6/, '7 คนเล่นไม่ได้');
    // ทอยคงที่ตาม rng
    const a = mkRoom(3, { rng: seeded(9) });
    const b = mkRoom(3, { rng: seeded(9) });
    eq(JSON.stringify(gs(a).players.map(p => p.dice)), JSON.stringify(gs(b).players.map(p => p.dice)), 'rng เดียวกัน เต๋าเหมือนกัน');
    eq(engine.TURN_MS, 20000, 'TURN_MS 20000');
    assert(engine.REVEAL_MS > 0, 'REVEAL_MS');
    eq(engine.buildClientState({ gameState: null }, 'p0'), null, 'ไม่มีเกม = null');
    assertNoLeak(room, 'เริ่มเกม');
})();

// ---------- ความถูกต้องของการทาย ----------
(function () {
    const room = mkRoom(3);
    setup(room, [[2, 3, 4, 5, 6], [2, 2, 3, 3, 4], [5, 5, 6, 6, 1]], 0);
    const st = () => gs(room).step;
    rejectsUnchanged(room, () => callAs(room, 'p0'), /ตาแรก/, 'ตาแรกของรอบโกหกไม่ได้');
    rejectsUnchanged(room, () => bidAs(room, 'p0', 2, 1), /2–6/, 'ห้ามทายหน้า 1');
    rejectsUnchanged(room, () => bidAs(room, 'p0', 2, 7), /2–6/, 'หน้า 7 ไม่ได้');
    rejectsUnchanged(room, () => bidAs(room, 'p0', 2, 2.5), /2–6/, 'หน้าไม่ใช่จำนวนเต็ม');
    rejectsUnchanged(room, () => bidAs(room, 'p0', 0, 3), /จำนวน/, 'จำนวน 0 ไม่ได้');
    rejectsUnchanged(room, () => bidAs(room, 'p0', -1, 3), /จำนวน/, 'จำนวนติดลบไม่ได้');
    rejectsUnchanged(room, () => bidAs(room, 'p0', 16, 3), /เกินเต๋า/, 'ทายเกินเต๋าบนโต๊ะไม่ได้');
    rejectsUnchanged(room, () => bidAs(room, 'p0', 1.5, 3), /จำนวน/, 'จำนวนทศนิยมไม่ได้');
    const trailBefore = st();
    bidAs(room, 'p0', 3, 4);
    assert(st() > trailBefore, 'ทายแล้ว step เพิ่ม');
    eq(cur(room), 'p1', 'ตาถัดไป');
    rejectsUnchanged(room, () => bidAs(room, 'p1', 3, 4), /สูงกว่า/, 'เท่าเดิมไม่ได้');
    rejectsUnchanged(room, () => bidAs(room, 'p1', 3, 3), /สูงกว่า/, 'จำนวนเท่า หน้าต่ำลงไม่ได้');
    rejectsUnchanged(room, () => bidAs(room, 'p1', 2, 6), /สูงกว่า/, 'จำนวนน้อยลงไม่ได้');
    bidAs(room, 'p1', 3, 5); // จำนวนเท่า หน้าสูงขึ้น
    bidAs(room, 'p2', 4, 2); // จำนวนมากขึ้น หน้าอะไรก็ได้ (ต่ำลงก็ได้)
    eq(gs(room).bids.length, 3, 'ทายสามครั้งอยู่ใน trail');
    eq(JSON.stringify(gs(room).bids.map(b => [b.playerId, b.quantity, b.face])), JSON.stringify([['p0', 3, 4], ['p1', 3, 5], ['p2', 4, 2]]), 'trail เรียงตามลำดับ');
    eq(engine.isLegalBid(gs(room), 4, 3), true, 'isLegalBid สูงขึ้น');
    eq(engine.isLegalBid(gs(room), 4, 2), false, 'isLegalBid เท่าเดิม');
    eq(engine.isLegalBid(gs(room), 5, 1), false, 'isLegalBid หน้า 1');
    eq(JSON.stringify(engine.minBid(gs(room))), JSON.stringify({ quantity: 4, face: 3 }), 'minBid');
    // หน้า 6 → ต้องเพิ่มจำนวน
    setup(room, [[2, 3, 4, 5, 6], [2, 2, 3, 3, 4], [5, 5, 6, 6, 1]], 0);
    bidAs(room, 'p0', 2, 6);
    eq(JSON.stringify(engine.minBid(gs(room))), JSON.stringify({ quantity: 3, face: 2 }), 'minBid หลังหน้า 6');
    // ทายสุดเพดาน → ไม่มีทางทายต่อ
    setup(room, [[2, 3, 4, 5, 6], [2, 2, 3, 3, 4], [5, 5, 6, 6, 1]], 0);
    bidAs(room, 'p0', 15, 6);
    eq(engine.minBid(gs(room)), null, 'เพดานสุด minBid = null');
    eq(engine.buildClientState(room, 'p1').availableActions.canBid, false, 'ทายต่อไม่ได้');
    eq(engine.buildClientState(room, 'p1').availableActions.canCall, true, 'แต่โกหกได้');
})();

// ---------- ตา / step / ผู้เล่น ----------
(function () {
    const room = mkRoom(3);
    setup(room, [[2, 3, 4, 5, 6], [2, 2, 3, 3, 4], [5, 5, 6, 6, 1]], 0);
    rejectsUnchanged(room, () => bidAs(room, 'p1', 1, 2), /ยังไม่ถึงตา/, 'ผิดตาปฏิเสธ');
    rejectsUnchanged(room, () => engine.bid(room, 'p0', { quantity: 1, face: 2, step: gs(room).step - 1 }), /จังหวะ/, 'step เก่าปฏิเสธ');
    rejectsUnchanged(room, () => engine.bid(room, 'p0', { quantity: 1, face: 2 }), /จังหวะ/, 'ไม่แนบ step ปฏิเสธ');
    rejectsUnchanged(room, () => engine.bid(room, 'ghost', { quantity: 1, face: 2, step: gs(room).step }), /ไม่ได้อยู่ในโต๊ะ/, 'คนนอกปฏิเสธ');
    const old = gs(room).step;
    bidAs(room, 'p0', 1, 2);
    rejectsUnchanged(room, () => engine.bid(room, 'p0', { quantity: 2, face: 2, step: old }), /จังหวะ/, 'กดซ้ำด้วย step เก่า');
    rejectsUnchanged(room, () => engine.call(room, 'p1', { step: old }), /จังหวะ/, 'โกหกด้วย step เก่า');
    // สองคนกดพร้อมกัน: คนที่สองใช้ step เดิม → ปฏิเสธ
    const step = gs(room).step;
    engine.bid(room, 'p1', { quantity: 2, face: 2, step });
    rejectsUnchanged(room, () => engine.call(room, 'p2', { step }), /จังหวะ/, 'พร้อมกัน: คนที่สองปฏิเสธ');
    throws(() => engine.call({ gameState: null }, 'p0', { step: 0 }), /ยังไม่ได้เปิดเกม/, 'ไม่มีเกม');
})();

// ---------- นับเต๋า 1 ไวลด์ + ผลเปิดถ้วย ----------
(function () {
    // โต๊ะมี 4 หน้า "5" + 2 เต๋า 1 = 6
    const dice = [[5, 5, 1, 2, 3], [5, 1, 4, 4, 2], [5, 2, 2, 3, 3]];
    const a = mkRoom(3);
    setup(a, dice, 0);
    eq(engine.countMatching([5, 1, 1, 2, 6], 5), 3, 'countMatching รวม 1');
    bidAs(a, 'p0', 6, 5);
    callAs(a, 'p1');
    eq(gs(a).reveal.count, 6, 'นับ 5 + 1 = 6');
    eq(gs(a).reveal.outcome, 'truth', 'ทายจริง (6 >= 6 เท่ากับที่ทาย)');
    eq(gs(a).reveal.loserId, 'p1', 'นับเท่ากับที่ทาย → คนโกหกเสีย');
    eq(player(a, 'p1').dice.length, 4, 'p1 เหลือ 4 ลูก');
    eq(player(a, 'p0').dice.length, 5, 'p0 ยังครบ');
    eq(gs(a).phase, 'reveal', 'เข้าเฟสเปิดถ้วย');

    // นับมากกว่าที่ทาย → คนโกหกเสีย
    const b = mkRoom(3);
    setup(b, dice, 0);
    bidAs(b, 'p0', 5, 5);
    callAs(b, 'p1');
    eq(gs(b).reveal.loserId, 'p1', 'นับ 6 > 5 → ผู้โกหกเสีย');

    // นับน้อยกว่าที่ทาย → คนทายเสีย
    const c = mkRoom(3);
    setup(c, dice, 0);
    bidAs(c, 'p0', 7, 5);
    callAs(c, 'p1');
    eq(gs(c).reveal.outcome, 'lie', 'ทายเกิน = โกหก');
    eq(gs(c).reveal.loserId, 'p0', 'นับ 6 < 7 → คนทายเสีย');
    eq(player(c, 'p0').dice.length, 4, 'p0 เสียเต๋า');
    eq(player(c, 'p1').dice.length, 5, 'p1 ไม่เสีย');

    // คนโกหกไม่ใช่คนถัดไปจากคนทาย: ตา 3 คน
    const d = mkRoom(3);
    setup(d, dice, 0);
    bidAs(d, 'p0', 3, 3);
    bidAs(d, 'p1', 7, 4);
    callAs(d, 'p2');
    eq(gs(d).reveal.bidderId, 'p1', 'คนทายคือ p1');
    eq(gs(d).reveal.callerId, 'p2', 'คนโกหกคือ p2');
    eq(gs(d).reveal.loserId, 'p1', 'คนทายล่าสุดเสีย');
    // หน้า 1 ไม่ถูกนับซ้ำ: ทาย 2 ที่โต๊ะมี 2 เต๋าหน้า 2 พิเศษ
    const e = mkRoom(2);
    setup(e, [[1, 1, 1, 1, 1], [3, 3, 3, 3, 3]], 0);
    bidAs(e, 'p0', 5, 6);
    callAs(e, 'p1');
    eq(gs(e).reveal.count, 5, 'ห้าเต๋า 1 นับเป็นหน้า 6 ได้ห้า');
    eq(gs(e).reveal.loserId, 'p1', 'ไวลด์ทำให้ทายจริง');
})();

// ---------- เฟสเปิดถ้วย + resolve ครั้งเดียว + ผู้แพ้เริ่มรอบถัดไป ----------
(function () {
    const room = mkRoom(3);
    setup(room, [[2, 2, 2, 2, 2], [3, 3, 3, 3, 3], [4, 4, 4, 4, 4]], 0);
    bidAs(room, 'p0', 6, 2); // จริง 5 → ไม่ถึง 6 = โกหก → p0 เสีย
    bidAs(room, 'p1', 6, 3);
    callAs(room, 'p2');
    // โต๊ะ 3: นับ 3 = 5 < 6 → p1 เสีย
    eq(gs(room).reveal.loserId, 'p1', 'p1 เสีย');
    rejectsUnchanged(room, () => bidAs(room, 'p0', 9, 3), /เปิดถ้วย/, 'ทายระหว่างเปิดถ้วยไม่ได้');
    rejectsUnchanged(room, () => callAs(room, 'p0'), /เปิดถ้วย/, 'โกหกระหว่างเปิดถ้วยไม่ได้');
    throws(() => engine.autoPlayTurn(room, 'p2'), /ไม่ถึงตา/, 'เล่นแทนระหว่างเปิดถ้วยไม่ได้');
    // guard ผิดรอบ = ไม่ทำอะไร
    eq(engine.resolveReveal(room, { round: 99 }), false, 'resolve ผิดรอบ = ไม่ทำ');
        eq(gs(room).phase, 'reveal', 'ยังอยู่ในเปิดถ้วย');
    // client เห็นเต๋าทุกคนตอนเปิดถ้วย
    const cs = engine.buildClientState(room, 'p0');
    eq(cs.reveal.dice.length, 3, 'reveal มีเต๋าทุกคน');
    eq(cs.reveal.count, 5, 'reveal count');
    eq(cs.self.dice.length, 5, 'เต๋าตัวเองตอนเปิดถ้วยคือที่เปิด (ก่อนหักลูก)');
    eq(cs.players.find(p => p.playerId === 'p1').diceCount, 4, 'จำนวนเต๋าหลังหักแล้ว');
    eq(engine.resolveReveal(room, { round: 1, rng: seeded(3) }), true, 'resolve ครั้งแรกสำเร็จ');
    const snap = JSON.stringify(gs(room));
    eq(engine.resolveReveal(room, { round: 1, rng: seeded(4) }), false, 'resolve ซ้ำไม่ทำ');
    eq(engine.resolveReveal(room), false, 'resolve ซ้ำ (ไม่มี guard) ไม่ทำ');
    eq(JSON.stringify(gs(room)), snap, 'resolve ซ้ำ state ไม่เปลี่ยน');
    eq(gs(room).round, 2, 'รอบ 2');
    eq(cur(room), 'p1', 'ผู้แพ้ (p1) เริ่มรอบถัดไป');
    eq(gs(room).bid, null, 'bid ล้าง');
    eq(gs(room).bids.length, 0, 'trail ล้าง');
    eq(player(room, 'p1').dice.length, 4, 'p1 4 ลูก ไม่หักซ้ำ');
    eq(gs(room).players.reduce((n, p) => n + p.dice.length, 0), 14, 'รวม 14 ลูก');
    assertNoLeak(room, 'รอบ 2');
    // ผู้แพ้เป็นผู้โกหก (ทายจริง) เริ่มรอบถัดไป
    const r2 = mkRoom(3);
    setup(r2, [[2, 2, 2, 2, 2], [3, 3, 3, 3, 3], [4, 4, 4, 4, 4]], 0);
    bidAs(r2, 'p0', 5, 2);
    callAs(r2, 'p1');
    engine.resolveReveal(r2, { rng: seeded(5) });
    eq(cur(r2), 'p1', 'ผู้โกหกที่แพ้เริ่มรอบถัดไป');
})();

// ---------- ตกรอบ ข้ามที่นั่งว่าง ผู้ชนะ อันดับ ----------
(function () {
    const room = mkRoom(4);
    const s = gs(room);
    // p1 เหลือ 1 ลูก
    setup(room, [[2, 2, 2, 2, 2], [3], [4, 4, 4, 4, 4], [5, 5, 5, 5, 5]], 0);
    bidAs(room, 'p0', 2, 3); // p1 มี 3 หนึ่งลูก → count 1 < 2 → p0 เสีย ... ให้ p1 ทาย
    callAs(room, 'p1');
    eq(gs(room).reveal.loserId, 'p0', 'p0 ทายเกิน');
    // ตั้งใหม่: p1 ทายผิดแล้วตกรอบ
    setup(room, [[2, 2, 2, 2, 2], [3], [4, 4, 4, 4, 4], [5, 5, 5, 5, 5]], 1);
    bidAs(room, 'p1', 3, 3); // จริง 1
    callAs(room, 'p2');
    eq(gs(room).reveal.loserId, 'p1', 'p1 แพ้');
    eq(gs(room).reveal.loserOut, true, 'p1 ตกรอบ');
    eq(player(room, 'p1').dice.length, 0, 'p1 ไม่มีเต๋า');
    eq(JSON.stringify(gs(room).eliminated), JSON.stringify(['p1']), 'ลำดับตกรอบ');
    engine.resolveReveal(room, { rng: seeded(2) });
    eq(cur(room), 'p2', 'ผู้แพ้ตกรอบ → ที่นั่งถัดไปที่มีเต๋าเริ่ม');
    eq(engine.buildClientState(room, 'p1').self.dice.length, 0, 'คนตกรอบไม่มีเต๋า');
    eq(engine.buildClientState(room, 'p1').self.out, true, 'self.out');
    eq(engine.buildClientState(room, 'p1').availableActions.canBid, false, 'คนตกรอบทายไม่ได้');
    // ข้ามที่นั่งว่างระหว่างทาย: p0 → p2 (ข้าม p1)
    setup(room, [[2, 2, 2, 2, 2], [], [4, 4, 4, 4, 4], [5, 5, 5, 5, 5]], 0);
    bidAs(room, 'p0', 1, 2);
    eq(cur(room), 'p2', 'ข้าม p1 ที่ไม่มีเต๋า');
    bidAs(room, 'p2', 1, 3);
    bidAs(room, 'p3', 1, 4);
    eq(cur(room), 'p0', 'วนกลับ p0');
    rejectsUnchanged(room, () => engine.bid(room, 'p1', { quantity: 9, face: 6, step: gs(room).step }), /ยังไม่ถึงตา/, 'คนตกรอบทายไม่ได้');
})();

(function () {
    // จบเกม: 3 คน p2 ตกก่อน แล้ว p1 ตก → p0 ชนะ  อันดับ = p0, p1, p2
    const room = mkRoom(3);
    setup(room, [[2, 2, 2, 2, 2], [3], [4]], 0);
    bidAs(room, 'p0', 2, 6); // จริง 0 → p0 เสีย  (ตั้งให้ p2 ตก)
    callAs(room, 'p1');
    engine.resolveReveal(room, { rng: seeded(1) });
    // p0 ลง 4 ลูก เริ่มรอบถัดไป
    setup(room, [[2, 2, 2, 2], [3], [4]], 2);
    bidAs(room, 'p2', 2, 4); // จริง 1 (เต๋า p2 หนึ่งลูก) → p2 ทายเกิน → p2 ตก
    callAs(room, 'p0');
    eq(gs(room).reveal.loserId, 'p2', 'p2 ตกรอบ');
    eq(gs(room).phase, 'reveal', 'ยังเปิดถ้วยก่อนจบเกม');
    engine.resolveReveal(room, { rng: seeded(1) });
    eq(gs(room).phase, 'bidding', 'เหลือ 2 คน เล่นต่อ');
    setup(room, [[2, 2, 2, 2], [3], []], 1);
    bidAs(room, 'p1', 2, 3); // จริง 1 → p1 ตก
    callAs(room, 'p0');
    eq(gs(room).reveal.loserId, 'p1', 'p1 ตกรอบ');
    eq(gs(room).phase, 'reveal', 'ตกรอบคนสุดท้ายยังแสดงเปิดถ้วยก่อน');
    eq(engine.resolveReveal(room, { rng: seeded(1) }), true, 'resolve จบเกม');
    eq(gs(room).phase, 'finished', 'จบเกม');
    eq(gs(room).status, 'finished', 'status');
    eq(gs(room).winner.playerId, 'p0', 'p0 ชนะ');
    eq(JSON.stringify(gs(room).standings.map(r => r.playerId)), JSON.stringify(['p0', 'p1', 'p2']), 'อันดับ = กลับลำดับตกรอบ');
    eq(JSON.stringify(gs(room).standings.map(r => r.rank)), JSON.stringify([1, 2, 3]), 'rank 1..3');
    eq(engine.isRanked(gs(room)), true, 'เล่นคนจริงล้วน = นับสถิติ');
    eq(engine.resolveReveal(room), false, 'จบแล้ว resolve ไม่ทำ');
    throws(() => bidAs(room, 'p0', 1, 2), /เกมจบ/, 'จบแล้วทายไม่ได้');
    const cs = engine.buildClientState(room, 'p0');
    eq(cs.winner.playerId, 'p0', 'client เห็นผู้ชนะ');
    eq(cs.standings.length, 3, 'client เห็นอันดับ');
    assert(typeof gs(room).resultId === 'string' && engine.resultIdOf(room) === gs(room).resultId, 'resultId');
})();

// ---------- หมดเวลา เล่นแทน ----------
(function () {
    // เปิดรอบ: ทาย 1 บนหน้าที่ถือมากสุด
    const room = mkRoom(3);
    setup(room, [[3, 3, 4, 1, 6], [2, 2, 2, 2, 2], [4, 4, 4, 4, 4]], 0);
    engine.autoPlayTurn(room, 'p0');
    eq(JSON.stringify(gs(room).bid && [gs(room).bid.quantity, gs(room).bid.face]), JSON.stringify([1, 3]), 'เปิดรอบ: 1 × หน้าที่ถือมากสุด (3 มี 3+1 wild = 3 vs 4 มี 2)');
    // มี bid: ที่ทายสูงเกินคาด → โกหก
    // คาดสำหรับหน้า 3 ของ p1: ตัวเอง 0 + unknown 10/3 = 3.33 ; ที่ทาย 5 > 3.33 → โกหก
    setup(room, [[3, 3, 4, 1, 6], [2, 2, 2, 2, 2], [4, 4, 4, 4, 4]], 0);
    bidAs(room, 'p0', 5, 3);
    engine.autoPlayTurn(room, 'p1');
    eq(gs(room).phase, 'reveal', 'ทายเกินคาด → โกหก');
    eq(gs(room).reveal.callerId, 'p1', 'p1 โกหก');
    // ที่ทายไม่เกินคาด → ทายต่ำสุดบนหน้าที่ถือมากสุด
    setup(room, [[3, 3, 4, 1, 6], [2, 2, 2, 2, 2], [4, 4, 4, 4, 4]], 0);
    bidAs(room, 'p0', 3, 3);
    engine.autoPlayTurn(room, 'p1'); // คาดหน้า 3 = 0 + 10/3 = 3.33 ≥ 3 → ไม่โกหก ถือหน้า 2 ห้าลูก → ทาย 2 หน้าต่ำกว่า 3 → ต้อง 4 × 2
    eq(gs(room).phase, 'bidding', 'ยังเล่นต่อ');
    eq(JSON.stringify([gs(room).bid.quantity, gs(room).bid.face]), JSON.stringify([4, 2]), 'ทายต่ำสุดบนหน้า 2 (ต้องเพิ่มจำนวน)');
    eq(gs(room).bid.by, 'p1', 'ทายโดย p1');
    // หน้าที่ถือสูงกว่า bid → จำนวนเท่าเดิม
    setup(room, [[3, 3, 4, 1, 6], [6, 6, 6, 6, 6], [4, 4, 4, 4, 4]], 0);
    bidAs(room, 'p0', 3, 3);
    engine.autoPlayTurn(room, 'p1');
    eq(JSON.stringify([gs(room).bid.quantity, gs(room).bid.face]), JSON.stringify([3, 6]), 'หน้า 6 > 3 → 3 × 6');
    // guard turn/step
    setup(room, [[3, 3, 4, 1, 6], [6, 6, 6, 6, 6], [4, 4, 4, 4, 4]], 0);
    const guard = { turnNo: gs(room).turn.no, step: gs(room).step };
    bidAs(room, 'p0', 1, 2);
    rejectsUnchanged(room, () => engine.autoPlayTurn(room, 'p0', guard), /ไม่ถึงตา/, 'timer ค้างของตาเก่าถูกปฏิเสธ');
    rejectsUnchanged(room, () => engine.autoPlayTurn(room, 'p1', guard), /ผ่านไปแล้ว|จังหวะ/, 'timer ค้างไปเล่นตาคนอื่นไม่ได้');
    rejectsUnchanged(room, () => engine.autoPlayTurn(room, 'p2'), /ไม่ถึงตา/, 'ไม่ใช่ตาเขา');
    // ทายไปสุดเพดาน → ต้องโกหก ไม่ค้าง
    setup(room, [[3, 3, 4, 1, 6], [6, 6, 6, 6, 6], [4, 4, 4, 4, 4]], 0);
    bidAs(room, 'p0', 15, 6);
    engine.autoPlayTurn(room, 'p1');
    eq(gs(room).phase, 'reveal', 'ทายต่อไม่ได้ → โกหก ไม่ค้าง');
    throws(() => engine.autoPlayTurn(room, 'p2'), /ไม่ถึงตา/, 'เปิดถ้วยแล้วเล่นแทนไม่ได้');
})();

// ---------- บอท ----------
(function () {
    const dice = [[3, 3, 4, 1, 6], [6, 6, 6, 6, 6], [4, 4, 4, 4, 4]];
    // rng บลัฟ (0 < 15) ทายต่อแทนโกหก
    const room = mkRoom(3, { bots: true });
    setup(room, dice, 0);
    bidAs(room, 'p0', 5, 3);
    const bluffRng = (min, max) => (min === 0 && max === 100 ? 0 : min);
    engine.playBotTurn(room, 'bot_1', { rng: bluffRng });
    eq(gs(room).phase, 'bidding', 'บอทบลัฟ = ทายต่อ');
    eq(gs(room).bid.by, 'bot_1', 'บอททาย');
    assert(gs(room).bid.quantity > 5 || (gs(room).bid.quantity === 5 && gs(room).bid.face > 3), 'บลัฟต้องสูงขึ้น');
    // rng ไม่บลัฟ → โกหก
    setup(room, dice, 0);
    bidAs(room, 'p0', 5, 3);
    engine.playBotTurn(room, 'bot_1', { rng: (min, max) => (min === 0 && max === 100 ? 99 : min) });
    eq(gs(room).phase, 'reveal', 'บอทไม่บลัฟ ทายเกินคาด = โกหก');
    // ไม่ใช่ตาบอท / guard
    setup(room, dice, 0);
    throws(() => engine.playBotTurn(room, 'bot_1'), /ไม่ถึงตา/, 'ไม่ใช่ตาบอท');
    const guard = { turnNo: gs(room).turn.no, step: gs(room).step };
    bidAs(room, 'p0', 1, 2);
    rejectsUnchanged(room, () => engine.playBotTurn(room, 'bot_1', { ...guard, turnNo: guard.turnNo }), /ผ่านไปแล้ว|จังหวะ/, 'guard เก่า');
    eq(engine.isRanked(gs(room)), false, 'มีบอท = ไม่นับสถิติ');
})();

// ---------- คนออก ----------
(function () {
    // 2 คน → จบ มีคนออก ไม่นับสถิติ
    const two = mkRoom(2);
    engine.handlePlayerLeft(two, 'p1');
    eq(gs(two).phase, 'finished', '2 คน: จบ');
    eq(gs(two).abandoned, true, 'abandoned');
    eq(gs(two).finishReason, 'มีคนออก', 'เหตุผล');
    eq(engine.isRanked(gs(two)), false, 'ไม่นับสถิติ');
    eq(gs(two).winner, null, 'ไม่มีผู้ชนะ');
    // 3 คน ออกตอนไม่ใช่ตาเขา → ทอยใหม่ ไม่เสียเต๋า ตาเดิมเริ่มต่อ
    const room = mkRoom(3);
    setup(room, [[2, 2, 2, 2, 2], [3, 3, 3, 3, 3], [4, 4, 4, 4, 4]], 0);
    bidAs(room, 'p0', 1, 2);
    const roundBefore = gs(room).round;
    engine.handlePlayerLeft(room, 'p2', { rng: seeded(8) });
    eq(gs(room).phase, 'bidding', 'เล่นต่อ');
    eq(gs(room).round, roundBefore + 1, 'รอบโมฆะ ทอยใหม่');
    eq(player(room, 'p2').dice.length, 0, 'เต๋าคนออกถูกเอาออก');
    eq(player(room, 'p0').dice.length, 5, 'ไม่มีใครเสียเต๋า');
    eq(player(room, 'p1').dice.length, 5, 'ไม่มีใครเสียเต๋า');
    eq(cur(room), 'p1', 'ตา p1 อยู่ → ยังเป็นตา p1');
    eq(gs(room).bid, null, 'bid ล้าง');
    assertNoLeak(room, 'หลังคนออก');
    // ออกตอนเป็นตาเขา
    const r2 = mkRoom(3);
    setup(r2, [[2, 2, 2, 2, 2], [3, 3, 3, 3, 3], [4, 4, 4, 4, 4]], 0);
    bidAs(r2, 'p0', 1, 2);
    engine.handlePlayerLeft(r2, 'p1', { rng: seeded(8) });
    eq(cur(r2), 'p2', 'ออกตอนเป็นตาเขา → ตาไปคนถัดไป');
    rejectsUnchanged(r2, () => engine.bid(r2, 'p1', { quantity: 1, face: 2, step: gs(r2).step }), /ไม่ได้อยู่ในโต๊ะ/, 'คนออกทายไม่ได้');
    // ออกคนสุดท้ายเหลือ 2 → เล่นต่อ 2 คน แล้ว ... ออกอีก → ผู้ชนะปกติ
    engine.handlePlayerLeft(r2, 'p2', { rng: seeded(8) });
    eq(gs(r2).phase, 'finished', 'เหลือคนเดียว = จบ');
    eq(gs(r2).abandoned, false, 'เหลือผู้มีเต๋าคนเดียวเพราะคนออก = ชนะปกติ');
    eq(gs(r2).winner.playerId, 'p0', 'p0 ชนะ');
    // คนที่ตกรอบแล้วยังนั่งดูอยู่ + ผู้เล่นที่มีเต๋าออก → เหลือคนมีเต๋าคนเดียว = ชนะปกติ
    const r5 = mkRoom(3);
    setup(r5, [[2, 2, 2, 2, 2], [3, 3, 3, 3, 3], []], 0);
    gs(r5).eliminated.push('p2');
    engine.handlePlayerLeft(r5, 'p1', { rng: seeded(8) });
    eq(gs(r5).phase, 'finished', 'เหลือผู้มีเต๋าคนเดียว = จบ');
    eq(gs(r5).abandoned, false, 'ไม่ abandoned');
    eq(gs(r5).winner.playerId, 'p0', 'p0 ชนะ');
    eq(JSON.stringify(gs(r5).standings.map(r => r.playerId)), JSON.stringify(['p0', 'p1', 'p2']), 'อันดับ: ผู้ออกเหนือคนที่ตกก่อน');
    // คนออกตอนเป็นคนทายที่ถูกโกหก (ช่วงเปิดถ้วย): ผลคงเดิม, ไม่หักซ้ำ, รอบถัดไปเริ่มจากที่นั่งถัดไป
    const r3 = mkRoom(4);
    setup(r3, [[2, 2, 2, 2, 2], [3, 3, 3, 3, 3], [4, 4, 4, 4, 4], [5, 5, 5, 5, 5]], 0);
    bidAs(r3, 'p0', 6, 2);
    callAs(r3, 'p1');
    eq(gs(r3).reveal.loserId, 'p0', 'p0 แพ้');
    engine.handlePlayerLeft(r3, 'p0', { rng: seeded(8) });
    eq(gs(r3).phase, 'reveal', 'ยังอยู่เปิดถ้วย');
    eq(gs(r3).rounds.length, 1, 'ประวัติคงเดิม');
    eq(gs(r3).eliminated.filter(x => x === 'p0').length, 1, 'ลงบัญชีตกรอบครั้งเดียว');
    eq(engine.resolveReveal(r3, { rng: seeded(2) }), true, 'resolve');
    eq(cur(r3), 'p1', 'ที่นั่งถัดไปที่ยังเล่นเริ่ม');
    // ไม่มีคนจริงเหลือ
    const r4 = mkRoom(3, { bots: true });
    engine.handlePlayerLeft(r4, 'p0');
    eq(gs(r4).phase, 'finished', 'คนจริงออกหมด = จบ');
    eq(gs(r4).abandoned, true, 'abandoned');
    // เรียกซ้ำ ไม่มีผล
    const before = JSON.stringify(gs(r4));
    engine.handlePlayerLeft(r4, 'p0');
    eq(JSON.stringify(gs(r4)), before, 'ออกซ้ำไม่มีผล');
})();

// ---------- ประวัติรอบ + ไม่หลุดเต๋าก่อนเปิดถ้วย ----------
(function () {
    const room = mkRoom(3);
    setup(room, [[2, 2, 5, 1, 6], [3, 3, 3, 4, 4], [5, 5, 5, 6, 1]], 0);
    assertNoLeak(room, 'ก่อนทาย');
    eq(engine.buildClientState(room, 'p0').rounds.length, 0, 'ยังไม่มีประวัติรอบ');
    bidAs(room, 'p0', 2, 5);
    assertNoLeak(room, 'หลังทาย');
    bidAs(room, 'p1', 6, 5);
    assertNoLeak(room, 'ทายสอง');
    // trail เห็นทุกคน และไม่มีเต๋า
    const trail = engine.buildClientState(room, 'p2').bids;
    eq(trail.length, 2, 'trail เห็นทุกคน');
    assert(trail.every(b => !('dice' in b)), 'trail ไม่มีเต๋า');
    // ก่อนเปิดถ้วย ไม่มีประวัติรอบนี้
    const midJson = JSON.stringify(engine.buildClientState(room, 'p2'));
    assert(!midJson.includes('"count"') && !midJson.includes('"reveal":{'), 'ก่อนเปิดไม่มี count/reveal');
    callAs(room, 'p2');
    // นับหน้า 5 + wild: p0 (5,1)=2, p1 0, p2 (5,5,5,1)=4 → 6 ≥ 6 → ผู้โกหกเสีย
    const cs = engine.buildClientState(room, 'p1');
    eq(cs.rounds.length, 1, 'มีประวัติ 1 รอบหลังเปิด');
    const r = cs.rounds[0];
    eq(r.round, 1, 'round');
    eq(JSON.stringify(r.bid), JSON.stringify({ quantity: 6, face: 5 }), 'final bid');
    eq(r.bidderId, 'p1', 'ผู้ทาย');
    eq(r.callerId, 'p2', 'ผู้โกหก');
    eq(r.count, 6, 'นับจริง');
    eq(r.outcome, 'truth', 'จริง');
    eq(r.loserId, 'p2', 'ผู้เสียเต๋า');
    eq(r.dice.length, 3, 'เต๋าทุกคน');
    eq(JSON.stringify(r.dice.find(d => d.playerId === 'p0').dice), JSON.stringify([2, 2, 5, 1, 6]), 'เต๋า p0 ตรงที่เปิด');
    eq(r.bids.length, 2, 'trail ในประวัติ');
    // ประวัติรอบ ต้องคงเดิมเมื่อ resolve และไม่ถูกเต๋ารอบใหม่ทับ
    engine.resolveReveal(room, { rng: seeded(11) });
    const cs2 = engine.buildClientState(room, 'p0');
    eq(JSON.stringify(cs2.rounds[0].dice.find(d => d.playerId === 'p1').dice), JSON.stringify([3, 3, 3, 4, 4]), 'ประวัติเก็บเต๋าเก่า');
    assertNoLeak(room, 'รอบ 2');
    // ประวัติเก่าไม่ใช่เต๋าปัจจุบันของใคร → ไม่มีทางอนุมานเต๋ารอบ 2 จากมัน (สุ่มใหม่)
    // ผู้ชมที่ไม่ใช่เจ้าของ: JSON ไม่มีคีย์ dice ของคนอื่นนอกประวัติ/รีวีล
    const noRounds = { ...cs2, rounds: [] };
    const others = noRounds.players.filter(p => !p.isSelf);
    assert(others.every(p => !('dice' in p) && !('hand' in p)), 'ที่นั่งคนอื่นไม่มีเต๋า');
    // ยังเหลือหลุดไหม: ใช้เต๋ารอบ 2 ของ p1 เป็นลายเซ็น
    const sig = JSON.stringify(player(room, 'p1').dice);
    const flat = JSON.stringify({ ...cs2, rounds: [], history: [] });
    assert(!flat.includes(`"dice":${sig}`) || JSON.stringify(cs2.self.dice) === sig, 'ไม่มีเต๋า p1 รอบ 2 ใน state ของ p0');
    // ระหว่างเปิดถ้วย: ผู้ชมทุกคนเห็นเต๋าทุกคน (นั่นคือจุดประสงค์)
    const room2 = mkRoom(2);
    setup(room2, [[2, 2, 2, 2, 2], [3, 3, 3, 3, 3]], 0);
    bidAs(room2, 'p0', 1, 2);
    callAs(room2, 'p1');
    const rv = engine.buildClientState(room2, 'p1');
    eq(JSON.stringify(rv.reveal.dice.find(d => d.playerId === 'p0').dice), JSON.stringify([2, 2, 2, 2, 2]), 'เปิดถ้วย เห็นเต๋าคู่แข่ง');
})();

// ---------- /m ----------
(function () {
    const room = mkRoom(3);
    setup(room, [[2, 2, 2, 2, 2], [3, 3, 3, 3, 3], [4, 4, 4, 4, 4]], 0);
    eq(gs(room).debugUsed, false, 'debugUsed เริ่ม false');
    const rv = engine.buildAdminReveal(room);
    eq(JSON.stringify(rv.players.find(p => p.playerId === 'p1').dice), JSON.stringify([3, 3, 3, 3, 3]), 'admin เห็นเต๋าทุกคน');
    eq(engine.buildAdminReveal({ gameState: null }), null, 'ไม่มีเกม = null');
    assert(!JSON.stringify(engine.buildClientState(room, 'p0')).includes('debugUsed'), 'client ไม่รู้ debugUsed');
    engine.debugAction(room, 'p0', 'revealAll');
    eq(gs(room).debugUsed, false, 'revealAll แค่ดู ไม่ตีตรา (ยังนับสถิติ)');
    eq(engine.isRanked(gs(room)), true, 'แค่ดูแล้วยังนับสถิติ');

    // setDice
    const r = mkRoom(3);
    setup(r, [[2, 2, 2, 2, 2], [3, 3, 3, 3, 3], [4, 4, 4, 4, 4]], 0);
    engine.debugAction(r, 'p0', 'setDice', { target: 'p1', dice: [6, 6, 6, 1, 1] });
    eq(JSON.stringify(player(r, 'p1').dice), JSON.stringify([6, 6, 6, 1, 1]), 'ตั้งเต๋า');
    eq(gs(r).debugUsed, true, 'คำสั่งที่แก้เกมตีตรา debugUsed');
    eq(engine.isRanked(gs(r)), false, 'คำสั่งทดสอบที่แก้เกม = ไม่นับสถิติ');
    throws(() => engine.debugAction(r, 'p0', 'setDice', { target: 'p1', dice: [6, 6] }), /5 ลูก/, 'จำนวนลูกไม่ตรง');
    throws(() => engine.debugAction(r, 'p0', 'setDice', { target: 'p1', dice: [6, 6, 6, 1, 7] }), /1–6/, 'หน้าเกิน');
    throws(() => engine.debugAction(r, 'p0', 'setDice', { target: 'ghost', dice: [1, 1, 1, 1, 1] }), /ไม่พบ/, 'ไม่มีเป้าหมาย');
    // เลขเต๋าตั้งแล้ว ผลเปิดถ้วยตามนั้น และ client คนอื่นยังไม่เห็น
    assertNoLeak(r, 'หลัง /m setDice');
    // take / give
    const before = player(r, 'p2').dice.length;
    engine.debugAction(r, 'p0', 'takeDie', { target: 'p2' });
    eq(player(r, 'p2').dice.length, before - 1, 'เอาเต๋า');
    engine.debugAction(r, 'p0', 'giveDie', { target: 'p2', rng: seeded(1) });
    eq(player(r, 'p2').dice.length, before, 'ให้เต๋า');
    throws(() => engine.debugAction(r, 'p0', 'giveDie', { target: 'p2' }), /ครบ/, 'เกิน 5 ไม่ได้');
    assertNoLeak(r, 'หลัง /m give');
    // เอาจนตกรอบ + ตาเขา
    const t = mkRoom(3);
    setup(t, [[2], [3, 3, 3, 3, 3], [4, 4, 4, 4, 4]], 0);
    engine.debugAction(t, 'p0', 'takeDie', { target: 'p0' });
    eq(player(t, 'p0').dice.length, 0, 'ตกรอบ');
    eq(cur(t), 'p1', 'ตาของคนที่ถูกเอาเต๋าจนตกรอบเลื่อนไป');
    eq(JSON.stringify(gs(t).eliminated), JSON.stringify(['p0']), 'ลงลำดับตกรอบ');
    engine.debugAction(t, 'p0', 'takeDie', { target: 'p1' });
    for (let i = 0; i < 4; i += 1) engine.debugAction(t, 'p0', 'takeDie', { target: 'p1' });
    eq(gs(t).phase, 'finished', 'เหลือคนเดียวจบเกม');
    eq(gs(t).winner.playerId, 'p2', 'p2 ชนะ');
    // skipTimer
    const k = mkRoom(2);
    const stepK = gs(k).step;
    engine.debugAction(k, 'p0', 'skipTimer');
    assert(gs(k).phaseEndsAt <= Date.now(), 'skipTimer ตั้งหมดเวลา');
    assert(gs(k).step > stepK, 'skipTimer step เพิ่ม');
    // endRound: ไม่เสียเต๋า
    const e = mkRoom(3);
    setup(e, [[2, 2, 2, 2, 2], [3, 3, 3, 3, 3], [4, 4, 4, 4, 4]], 1);
    bidAs(e, 'p1', 1, 2);
    const rd = gs(e).round;
    engine.debugAction(e, 'p0', 'endRound', { rng: seeded(6) });
    eq(gs(e).round, rd + 1, 'รอบใหม่');
    eq(gs(e).players.reduce((n, p) => n + p.dice.length, 0), 15, 'ไม่เสียเต๋า');
    eq(gs(e).bid, null, 'bid ล้าง');
    eq(gs(e).rounds.length, 0, 'ไม่มีประวัติรอบที่โมฆะ');
    eq(cur(e), 'p1', 'คนเริ่มรอบเดิมเริ่มต่อ');
    // botTurn
    const b = mkRoom(3);
    setup(b, [[2, 2, 2, 2, 2], [3, 3, 3, 3, 3], [4, 4, 4, 4, 4]], 0);
    engine.debugAction(b, 'p0', 'botTurn', { rng: seeded(2) });
    eq(gs(b).bid.by, 'p0', 'บอทเล่นตาเขา (เปิดรอบ)');
    throws(() => engine.debugAction(b, 'p0', 'nope'), /ไม่รู้จัก/, 'คำสั่งแปลก');
    // ใน reveal ใช้ endRound/take ไม่ได้
    callAs(b, 'p1');
    throws(() => engine.debugAction(b, 'p0', 'endRound'), /ระหว่างรอบทาย/, 'ช่วงเปิดถ้วย endRound ไม่ได้');
    throws(() => engine.debugAction(b, 'p0', 'takeDie', { target: 'p1' }), /ระหว่างรอบทาย/, 'ช่วงเปิดถ้วย takeDie ไม่ได้');
})();

// ---------- regression: คนออก (รีวิวรอบ 1) ----------
(function () {
    // 1) คนที่ตกรอบแล้วออก ต้องไม่ล้มรอบที่เล่นอยู่
    const room = mkRoom(3);
    setup(room, [[2, 2, 2, 2, 2], [3, 3, 3, 3, 3], []], 0);
    gs(room).eliminated.push('p2');
    bidAs(room, 'p0', 3, 4);
    const diceBefore = JSON.stringify(gs(room).players.map(p => p.dice));
    const round = gs(room).round;
    engine.handlePlayerLeft(room, 'p2', { rng: seeded(5) });
    eq(gs(room).round, round, 'ตกรอบแล้วออก: รอบเดิม');
    eq(gs(room).bid.quantity, 3, 'bid ยังอยู่');
    eq(JSON.stringify(gs(room).players.map(p => p.dice)), diceBefore, 'เต๋าไม่ถูกทอยใหม่');
    eq(cur(room), 'p1', 'ตาเดิม');
    eq(player(room, 'p2').left, true, 'ทำเครื่องหมายว่าออก');
    eq(gs(room).eliminated.filter(x => x === 'p2').length, 1, 'ไม่ลงบัญชีซ้ำ');
    callAs(room, 'p1'); // เล่นต่อได้ตามปกติ
    eq(gs(room).phase, 'reveal', 'เล่นต่อได้');

    // 2) 2 คน: ผู้แพ้ที่ตกรอบออกระหว่างเปิดถ้วยสุดท้าย ผู้ชนะยังชนะ ไม่ abandoned
    const two = mkRoom(2);
    setup(two, [[2, 2, 2], [3]], 0);
    bidAs(two, 'p0', 3, 2);
    callAs(two, 'p1'); // p0 มี 2,2,2 = 3 ≥ 3 → ผู้โกหก p1 แพ้ ตกรอบ
    eq(gs(two).reveal.loserId, 'p1', 'p1 แพ้');
    eq(gs(two).reveal.loserOut, true, 'p1 ตกรอบ');
    engine.handlePlayerLeft(two, 'p1');
    eq(gs(two).phase, 'reveal', 'ยังเปิดถ้วย');
    eq(gs(two).abandoned, false, 'ไม่ abandoned');
    eq(engine.resolveReveal(two, { round: 1 }), true, 'resolve');
    eq(gs(two).phase, 'finished', 'จบเกม');
    eq(gs(two).winner.playerId, 'p0', 'ผู้ชนะยังชนะ');
    eq(gs(two).abandoned, false, 'ยังไม่ abandoned');
    eq(engine.isRanked(gs(two)), true, 'ยังนับสถิติ');
    eq(JSON.stringify(gs(two).standings.map(r => r.playerId)), JSON.stringify(['p0', 'p1']), 'อันดับถูก');
    // ออกก่อนผลตัดสิน (2 คน ระหว่างทาย) ยัง abandoned
    const two2 = mkRoom(2);
    engine.handlePlayerLeft(two2, 'p1');
    eq(gs(two2).abandoned, true, 'ออกก่อนผลตัดสิน = abandoned');
    // คนทายที่ตกรอบออกระหว่างเปิดถ้วยสุดท้าย
    const two3 = mkRoom(2);
    setup(two3, [[3, 3, 3, 3, 3], [2]], 1);
    bidAs(two3, 'p1', 2, 6); // จริง 0 → p1 แพ้ ตกรอบ
    callAs(two3, 'p0');
    engine.handlePlayerLeft(two3, 'p1');
    engine.resolveReveal(two3, { round: 1 });
    eq(gs(two3).winner.playerId, 'p0', 'คนทายที่ตกรอบออก ผู้ชนะยังชนะ');
    eq(engine.isRanked(gs(two3)), true, 'ยังนับสถิติ');
    // /m takeDie ลูกสุดท้ายของคนที่ทายอยู่ถูกปฏิเสธ
    const t = mkRoom(3);
    setup(t, [[2], [3, 3, 3, 3, 3], [4, 4, 4, 4, 4]], 0);
    bidAs(t, 'p0', 1, 2);
    throws(() => engine.debugAction(t, 'p0', 'takeDie', { target: 'p0' }), /จบรอบก่อน/, 'takeDie คนทายลูกสุดท้ายไม่ได้');
    // ผู้เล่นออกจนเหลือคนเดียวที่ยังมีเต๋า (ออกทีละคน) = ชนะปกติ ไม่ขึ้นกับว่าออกหรือตกรอบ
    const l = mkRoom(3);
    setup(l, [[2, 2, 2, 2, 2], [3, 3, 3, 3, 3], [4, 4, 4, 4, 4]], 0);
    engine.handlePlayerLeft(l, 'p1', { rng: seeded(3) });
    engine.handlePlayerLeft(l, 'p2', { rng: seeded(3) });
    eq(gs(l).phase, 'finished', 'ออกจนเหลือคนเดียว');
    eq(gs(l).winner.playerId, 'p0', 'คนสุดท้ายชนะเหมือนตกรอบ');
    eq(gs(l).abandoned, false, 'ไม่ abandoned');
})();

// ---------- รูปร่าง client ----------
(function () {
    const room = mkRoom(3);
    setup(room, [[2, 2, 2, 2, 2], [3, 3, 3, 3, 3], [4, 4, 4, 4, 4]], 0);
    const cs = engine.buildClientState(room, 'p0');
    eq(cs.mode, 'liardice', 'mode');
    eq(cs.self.dice.length, 5, 'เห็นเต๋าตัวเอง');
    eq(cs.totalDice, 15, 'totalDice');
    assert(cs.players.every(p => typeof p.diceCount === 'number'), 'คนอื่นเห็นแค่จำนวน');
    eq(cs.availableActions.canBid, true, 'ตัวเองทายได้');
    eq(cs.availableActions.canCall, false, 'ตาแรกโกหกไม่ได้');
    eq(JSON.stringify(cs.availableActions.minBid), JSON.stringify({ quantity: 1, face: 2 }), 'minBid เริ่มต้น');
    eq(engine.buildClientState(room, 'p1').availableActions.canBid, false, 'ไม่ใช่ตาทายไม่ได้');
    eq(engine.buildClientState(room, 'p1').availableActions.minBid, null, 'ไม่ใช่ตา ไม่มี minBid');
    eq(cs.players.find(p => p.playerId === 'p0').isTurn, true, 'isTurn');
    eq(engine.buildClientState(room, 'nobody').self, null, 'คนนอก self = null');
    const lobby = engine.resetRoomGame({ players: [{ playerId: 'a', playerName: 'A' }] });
    eq(lobby.phase, 'lobby', 'resetRoomGame lobby');
    eq(engine.createInitialState().players.length, 0, 'createInitialState');
    // ห้องรอ (ยังไม่เริ่มเกม): runtime ส่ง state ตอนเพิ่มบอท/เปิดหน้า — ต้องไม่ล้ม
    const lobbyRoom = { roomId: 'lobby', players: [{ playerId: 'a', playerName: 'A' }, { playerId: 'bot_1', playerName: 'B' }] };
    lobbyRoom.gameState = engine.resetRoomGame(lobbyRoom);
    const lcs = engine.buildClientState(lobbyRoom, 'a');
    eq(lcs.phase, 'lobby', 'ห้องรอ buildClientState ได้');
    eq(lcs.rounds.length + lcs.bids.length, 0, 'ห้องรอไม่มีประวัติ/ที่ทาย');
    eq(lcs.reveal, null, 'ห้องรอไม่มี reveal');
    eq(lcs.availableActions.canBid, false, 'ห้องรอทายไม่ได้');
    const oldLobby = { ...engine.createInitialState(), rounds: undefined, bids: undefined };
    eq(engine.buildClientState({ roomId: 'x', players: [], gameState: oldLobby }, 'a').rounds.length, 0, 'state เก่าไม่มี rounds/bids ก็ไม่ล้ม');
})();

// ---------- บอทต่อบอท 30 เกม ----------
(function () {
    let games = 0;
    let moves = 0;
    for (let g = 0; g < 30; g += 1) {
        const rng = seeded(1000 + g);
        const n = 2 + (g % 5);
        const room = mkRoom(n, { bots: false, rng });
        // เปลี่ยนทุกคนเป็นบอท (id)
        gs(room).players.forEach((p, i) => { p.playerId = `bot_${i}`; });
        gs(room).turn.playerId = gs(room).players[gs(room).startSeat].playerId;
        let guardN = 0;
        while (gs(room).phase !== 'finished') {
            guardN += 1;
            assert(guardN < 5000, `เกม ${g} ไม่จบ`);
            const s = gs(room);
            if (s.phase === 'reveal') {
                assert(engine.resolveReveal(room, { round: s.reveal.round, rng }), 'resolve');
                continue;
            }
            const id = s.turn.playerId;
            const p = player(room, id);
            assert(p.dice.length > 0 && !p.left, 'ตาเป็นของคนที่ยังมีเต๋า');
            const total = s.players.reduce((x, q) => x + q.dice.length, 0);
            const prevBid = s.bid && { ...s.bid };
            const botGuard = { turnNo: s.turn.no, step: s.step, rng };
            if (guardN % 2) engine.playBotTurn(room, id, botGuard); else engine.autoPlayTurn(room, id, botGuard);
            moves += 1;
            const after = gs(room);
            if (after.phase === 'bidding' && after.round === s.round) {
                const b = after.bid;
                assert(b.by === id && b.face >= 2 && b.face <= 6 && b.quantity >= 1 && b.quantity <= total, 'ทายถูกกติกา');
                assert(!prevBid || b.quantity > prevBid.quantity || (b.quantity === prevBid.quantity && b.face > prevBid.face), 'ทายสูงขึ้น');
            } else {
                assert(after.phase === 'reveal' && prevBid, 'โกหกได้เมื่อมีคนทายแล้วเท่านั้น');
                assert(after.reveal.callerId === id, 'ผู้โกหกคือคนที่ถึงตา');
                const lost = after.players.reduce((x, q) => x + q.dice.length, 0);
                assert(lost === total - 1, 'เสียเต๋าพอดี 1 ลูกต่อรอบ');
            }
            if (after.phase === 'bidding') assertNoLeak(room, `บอทเกม ${g}`);
        }
        const s = gs(room);
        const winners = s.players.filter(p => p.dice.length > 0);
        eq(winners.length, 1, `เกม ${g}: ผู้ชนะเดียว`);
        eq(s.winner.playerId, winners[0].playerId, `เกม ${g}: winner ตรง`);
        eq(s.standings.length, n, `เกม ${g}: อันดับครบ`);
        eq(JSON.stringify(s.standings.map(r => r.rank)), JSON.stringify(s.standings.map((_, i) => i + 1)), `เกม ${g}: rank 1..n`);
        eq(s.standings[0].playerId, winners[0].playerId, `เกม ${g}: อันดับ 1 = ผู้ชนะ`);
        eq(s.eliminated.length, n - 1, `เกม ${g}: ตกรอบ n-1 คน`);
        eq(engine.isRanked(s), false, 'บอท = ไม่นับสถิติ');
        games += 1;
    }
    eq(games, 30, 'ครบ 30 เกม');
    assert(moves > 100, 'มีการเล่นจริง');
})();

console.log(`smoke-liardice-engine: ผ่าน ${passed} ข้อ`);

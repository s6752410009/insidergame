/**
 * เทสตรรกะโต๊ะเต๋า ไฮโล + น้ำเต้าปูปลา (ไม่ต้องมีเซิร์ฟเวอร์)
 * รัน: node scripts/smoke-dice-engine.js
 */

const engine = require('../games/diceTableEngine');

let passed = 0;
function assert(cond, msg) {
    if (!cond) throw new Error('FAIL: ' + msg);
    passed += 1;
}
function throws(fn, pattern, msg) {
    let error = null;
    try { fn(); } catch (e) { error = e; }
    assert(error, msg + ' (ต้อง throw)');
    if (pattern) assert(pattern.test(error.message), `${msg} — ข้อความ "${error.message}"`);
}

function makeRoom(variant, n = 2, opts = {}) {
    const players = Array.from({ length: n }, (_, i) => ({
        playerId: (opts.bots && i > 0 ? 'bot_' : 'p') + i,
        playerName: 'ผู้เล่น' + i,
        color: '#fff',
        avatar: '👤',
        socketId: 's' + i
    }));
    const room = { roomId: 'dice-test', admin: players[0].playerId, players, settings: { gameMode: variant } };
    engine.createGame(room, { variant });
    return room;
}
const gs = room => room.gameState;
const P = (room, id) => gs(room).players.find(p => p.playerId === id);
const bet = (room, id, spot, amount) => engine.placeBet(room, id, { spot, amount, step: gs(room).step });

/** ลงเดิมพันหนึ่งช่อง ทอยเต๋าที่บังคับ แล้วคืนส่วนต่างชิปของรอบนั้น */
function deltaFor(variant, spot, amount, dice) {
    const room = makeRoom(variant, 1);
    const before = P(room, 'p0').chips;
    let rest = amount;
    while (rest > 0) {
        const chip = [500, 100, 50, 10].find(c => c <= rest);
        bet(room, 'p0', spot, chip);
        rest -= chip;
    }
    gs(room).debugNextRoll = dice.slice();
    engine.roll(room);
    assert(gs(room).dice.join(',') === dice.join(','), `ทอยบังคับ ${dice}`);
    engine.settle(room);
    const after = P(room, 'p0').chips;
    const row = gs(room).lastResult.rows.find(r => r.playerId === 'p0');
    assert(row.delta === after - before, `row.delta ตรงกับชิปจริง (${spot} ${dice})`);
    return after - before;
}

// ================= 1) ตารางช่อง =================
{
    const hilo = engine.SPOTS.hilo;
    const ids = hilo.map(s => s.id);
    assert(ids.includes('low') && ids.includes('high') && ids.includes('eleven') && ids.includes('anyTriple'), 'ไฮโลมี ต่ำ/สูง/ไฮ/ตองใดก็ได้');
    assert(hilo.filter(s => s.kind === 'single').length === 6, 'ไฮโลมีเต็ง 6 ช่อง');
    assert(hilo.filter(s => s.kind === 'pair').length === 15, 'ไฮโลมีโต๊ด 15 คู่');
    assert(hilo.length === 25, 'ไฮโลรวม 25 ช่อง');
    const fpc = engine.SPOTS.fishprawncrab;
    assert(fpc.length === 6 && fpc.every(s => s.kind === 'symbol' && s.pays === 1), 'น้ำเต้าปูปลา 6 สัญลักษณ์ จ่าย 1 ต่อลูก');
    assert(fpc.map(s => s.id).join(',') === 'gourd,crab,fish,chicken,prawn,tiger', 'ลำดับสัญลักษณ์');
    assert(hilo.every(s => typeof s.pays === 'number'), 'ทุกช่องมี pays');
}

// ================= 2) จ่ายเงินไฮโล ทุกแถว (ชิปเปลี่ยนตรงเป๊ะ) =================
{
    // ต่ำ 4–10 ไม่ใช่ตอง 1:1
    assert(deltaFor('hilo', 'low', 100, [1, 2, 1]) === 100, 'ต่ำ 4 ชนะ +100');
    assert(deltaFor('hilo', 'low', 100, [2, 3, 5]) === 100, 'ต่ำ 10 ชนะ +100');
    assert(deltaFor('hilo', 'low', 100, [5, 3, 3]) === -100, 'ต่ำ แพ้ที่ 11');
    assert(deltaFor('hilo', 'low', 100, [2, 2, 2]) === -100, 'ต่ำ แพ้ตอง 2 (รวม 6)');
    assert(deltaFor('hilo', 'low', 100, [1, 1, 1]) === -100, 'ต่ำ แพ้ตอง 1 (รวม 3)');
    // สูง 12–17 ไม่ใช่ตอง 1:1
    assert(deltaFor('hilo', 'high', 100, [6, 4, 2]) === 100, 'สูง 12 ชนะ +100');
    assert(deltaFor('hilo', 'high', 100, [6, 6, 5]) === 100, 'สูง 17 ชนะ +100');
    assert(deltaFor('hilo', 'high', 100, [4, 4, 4]) === -100, 'สูง แพ้ตอง 4 (รวม 12)');
    assert(deltaFor('hilo', 'high', 100, [5, 5, 5]) === -100, 'สูง แพ้ตอง 5 (รวม 15)');
    assert(deltaFor('hilo', 'high', 100, [6, 6, 6]) === -100, 'สูง แพ้ตอง 6 (รวม 18)');
    assert(deltaFor('hilo', 'high', 100, [5, 4, 2]) === -100, 'สูง แพ้ที่ 11');
    // ไฮ 11 5:1
    assert(deltaFor('hilo', 'eleven', 100, [5, 4, 2]) === 500, 'ไฮ 11 ชนะ +500');
    assert(deltaFor('hilo', 'eleven', 100, [6, 4, 2]) === -100, 'ไฮ แพ้ที่ 12');
    // เต็ง 1:1 ต่อลูก
    assert(deltaFor('hilo', 'single3', 100, [3, 1, 2]) === 100, 'เต็ง 3 หนึ่งลูก +100');
    assert(deltaFor('hilo', 'single3', 100, [3, 3, 2]) === 200, 'เต็ง 3 สองลูก +200');
    assert(deltaFor('hilo', 'single3', 100, [3, 3, 3]) === 300, 'เต็ง 3 สามลูก +300');
    assert(deltaFor('hilo', 'single3', 100, [4, 1, 2]) === -100, 'เต็ง 3 ไม่ออก -100');
    for (let f = 1; f <= 6; f += 1) {
        assert(deltaFor('hilo', 'single' + f, 50, [f, f === 6 ? 1 : 6, f === 6 ? 2 : 6]) === 50, `เต็ง ${f} ออก 1 ลูก +50`);
    }
    // โต๊ด 15 คู่ 5:1
    for (let a = 1; a <= 6; a += 1) {
        for (let b = a + 1; b <= 6; b += 1) {
            const other = [1, 2, 3, 4, 5, 6].find(x => x !== a && x !== b);
            assert(deltaFor('hilo', `pair${a}${b}`, 10, [a, other, b]) === 50, `โต๊ด ${a}-${b} ชนะ +50`);
        }
    }
    assert(deltaFor('hilo', 'pair12', 100, [1, 1, 3]) === -100, 'โต๊ด 1-2 ออกแค่ 1 แพ้');
    assert(deltaFor('hilo', 'pair12', 100, [2, 1, 2]) === 500, 'โต๊ด 1-2 ออกซ้ำก็จ่าย 5:1 ครั้งเดียว');
    // ตองใดก็ได้ 24:1
    assert(deltaFor('hilo', 'anyTriple', 10, [4, 4, 4]) === 240, 'ตอง 4 ชนะ +240');
    assert(deltaFor('hilo', 'anyTriple', 100, [1, 1, 1]) === 2400, 'ตอง 1 ชนะ +2400');
    assert(deltaFor('hilo', 'anyTriple', 100, [4, 4, 3]) === -100, 'ไม่ใช่ตอง แพ้');
    // หลายช่องในรอบเดียว
    const room = makeRoom('hilo', 1);
    bet(room, 'p0', 'high', 100);
    bet(room, 'p0', 'single6', 50);
    bet(room, 'p0', 'eleven', 10);
    assert(P(room, 'p0').chips === 840, 'ลงแล้วหักชิปทันที');
    gs(room).debugNextRoll = [6, 6, 1];
    engine.roll(room);
    engine.settle(room);
    // สูง 13 +100 คืน 200 · เต็ง 6 สองลูก +100 คืน 150 · ไฮ แพ้
    assert(P(room, 'p0').chips === 840 + 200 + 150, 'หลายช่อง: 1000 +100 +100 -10 = 1190');
    assert(gs(room).lastResult.winningSpots.includes('high') && gs(room).lastResult.winningSpots.includes('single6'), 'winningSpots');
    assert(!gs(room).lastResult.winningSpots.includes('low'), 'ต่ำไม่ใช่ช่องชนะ');
}

// ================= 3) จ่ายเงินน้ำเต้าปูปลา =================
{
    const sym = engine.FISH_SYMBOLS; // หน้าเต๋า 1..6 → สัญลักษณ์
    assert(sym.length === 6 && sym[0] === 'gourd' && sym[5] === 'tiger', 'หน้าเต๋า 1=น้ำเต้า 6=เสือ');
    sym.forEach((id, i) => {
        const face = i + 1;
        const other = face === 1 ? 2 : 1;
        assert(deltaFor('fishprawncrab', id, 100, [face, other, other]) === 100, `${id} หนึ่งลูก +100`);
        assert(deltaFor('fishprawncrab', id, 100, [face, face, other]) === 200, `${id} สองลูก +200`);
        assert(deltaFor('fishprawncrab', id, 100, [face, face, face]) === 300, `${id} สามลูก +300`);
        assert(deltaFor('fishprawncrab', id, 100, [other, other, other]) === -100, `${id} ไม่ออก -100`);
    });
    const room = makeRoom('fishprawncrab', 1);
    bet(room, 'p0', 'crab', 100);
    bet(room, 'p0', 'fish', 100);
    gs(room).debugNextRoll = [2, 2, 5];
    engine.roll(room);
    engine.settle(room);
    assert(P(room, 'p0').chips === 1000 + 200 - 100, 'ปู 2 ลูก +200 · ปลาแพ้ -100');
    const cs = engine.buildClientState(room, 'p0');
    assert(cs.faces.join(',') === 'crab,crab,prawn', 'client เห็นสัญลักษณ์ตอนจ่าย');
}

// ================= 4) ปฏิเสธคำสั่งผิด =================
{
    const room = makeRoom('hilo', 2);
    throws(() => bet(room, 'p0', 'low', 1000), /ชิป/, 'ชิปมูลค่าแปลกถูกปฏิเสธ');
    throws(() => bet(room, 'p0', 'low', 20), /ชิป/, 'ชิป 20 ไม่มี');
    throws(() => bet(room, 'p0', 'low', -10), /ชิป/, 'ติดลบ');
    throws(() => bet(room, 'p0', 'low', '10abc'), /ชิป/, 'ไม่ใช่ตัวเลข');
    bet(room, 'p0', 'low', 500);
    throws(() => bet(room, 'p0', 'low', 10), /สูงสุด/, 'เกิน 500 ต่อช่อง');
    assert(P(room, 'p0').bets.low === 500 && P(room, 'p0').chips === 500, 'ยอดคงเดิมหลังโดนปฏิเสธ');
    throws(() => bet(room, 'p0', 'nope', 10), /ช่อง/, 'ช่องที่ไม่มีอยู่');
    throws(() => bet(room, 'p0', 'crab', 10), /ช่อง/, 'ช่องของน้ำเต้าปูปลาในไฮโล');
    throws(() => bet(room, 'p0', '__proto__', 10), /ช่อง/, 'ช่อง __proto__');
    throws(() => engine.placeBet(room, 'p0', { spot: 'high', amount: 10, step: gs(room).step - 1 }), /จังหวะ/, 'step เก่า');
    throws(() => engine.placeBet(room, 'p0', { spot: 'high', amount: 10 }), /จังหวะ/, 'ไม่มี step');
    throws(() => engine.clearBets(room, 'p0', gs(room).step + 1), /จังหวะ/, 'ล้าง step ผิด');
    throws(() => engine.setReady(room, 'p0', 999), /จังหวะ/, 'พร้อม step ผิด');
    throws(() => bet(room, 'ghost', 'high', 10), /ไม่ได้อยู่/, 'คนนอกโต๊ะ');
    // ชิปไม่พอ
    bet(room, 'p0', 'high', 500);
    assert(P(room, 'p0').chips === 0, 'ชิปหมดพอดี');
    throws(() => bet(room, 'p0', 'eleven', 10), /ชิปไม่พอ/, 'ชิปไม่พอ');
    // ล้าง = คืนทั้งหมด
    engine.clearBets(room, 'p0', gs(room).step);
    assert(P(room, 'p0').chips === 1000 && Object.keys(P(room, 'p0').bets).length === 0, 'ล้างคืนชิปครบ');

    const fpc = makeRoom('fishprawncrab', 1);
    throws(() => bet(fpc, 'p0', 'high', 10), /ช่อง/, 'ช่องไฮโลในน้ำเต้าปูปลา');
    throws(() => bet(fpc, 'p0', 'single1', 10), /ช่อง/, 'เต็งในน้ำเต้าปูปลา');

    // หลังทอยแล้วลงไม่ได้ + step เก่าจากก่อนทอยถูกปฏิเสธ
    const r2 = makeRoom('hilo', 1);
    const oldStep = gs(r2).step;
    engine.roll(r2);
    throws(() => engine.placeBet(r2, 'p0', { spot: 'low', amount: 10, step: oldStep }), /จังหวะ/, 'ลงตอนทอยด้วย step เก่า');
    throws(() => engine.placeBet(r2, 'p0', { spot: 'low', amount: 10, step: gs(r2).step }), /ลงชิป/, 'ลงตอนทอยด้วย step ปัจจุบัน');
    throws(() => engine.roll(r2), /ทอย/, 'ทอยซ้ำไม่ได้');
    engine.settle(r2);
    const chipsAfter = P(r2, 'p0').chips;
    throws(() => engine.settle(r2), /จ่าย/, 'จ่ายซ้ำไม่ได้');
    assert(P(r2, 'p0').chips === chipsAfter, 'จ่ายซ้ำไม่เปลี่ยนชิป');

    throws(() => engine.createGame({ players: [{ playerId: 'p0' }] }, { variant: 'poker' }), /โหมด/, 'variant แปลก');
    const many = Array.from({ length: 11 }, (_, i) => ({ playerId: 'p' + i, socketId: 's' }));
    throws(() => engine.createGame({ players: many }, { variant: 'hilo' }), /1–10/, 'เกิน 10 คน');
}

// ================= 5) พร้อม / ล้าง =================
{
    const room = makeRoom('hilo', 3, { bots: true });
    assert(!engine.allReady(room), 'ยังไม่พร้อมครบ');
    engine.setReady(room, 'p0', gs(room).step);
    engine.setReady(room, 'bot_1', gs(room).step);
    assert(!engine.allReady(room), 'ยังขาด 1');
    engine.handlePlayerLeft(room, 'bot_2');
    assert(engine.allReady(room), 'คนที่ออกไม่นับ — พร้อมครบ');
    bet(room, 'p0', 'low', 10);
    assert(!P(room, 'p0').ready, 'ลงเพิ่มแล้วยกเลิกพร้อม');
}

// ================= 6) rebuy สูงสุด 2 ครั้ง =================
{
    const room = makeRoom('hilo', 1);
    const p = P(room, 'p0');
    throws(() => engine.rebuy(room, 'p0'), /ยังมีชิป/, 'ยังมีชิปขอไม่ได้');
    p.chips = 0;
    engine.rebuy(room, 'p0');
    assert(p.chips === 1000 && p.rebuys === 1 && p.buyIn === 2000, 'rebuy ครั้งแรก');
    p.chips = 5;
    engine.rebuy(room, 'p0');
    assert(p.chips === 1005 && p.rebuys === 2, 'rebuy ครั้งที่สอง');
    p.chips = 0;
    throws(() => engine.rebuy(room, 'p0'), /2 ครั้ง/, 'ครั้งที่สามไม่ได้');
    assert(p.chips === 0, 'ชิปไม่เปลี่ยน');
    // มีชิปค้างบนโต๊ะ ขอไม่ได้
    const r2 = makeRoom('hilo', 1);
    bet(r2, 'p0', 'low', 500);
    bet(r2, 'p0', 'high', 500);
    throws(() => engine.rebuy(r2, 'p0'), /บนโต๊ะ/, 'มีชิปบนโต๊ะขอไม่ได้');
    // step token (socket ส่งเสมอ): step เก่า / null ถูกปฏิเสธ · step ปัจจุบันผ่าน · ไม่ส่ง = บอท/ภายใน
    const r3 = makeRoom('hilo', 1);
    const q = P(r3, 'p0');
    q.chips = 0;
    const stale = gs(r3).step;
    gs(r3).step += 1;
    throws(() => engine.rebuy(r3, 'p0', stale), /จังหวะ/, 'rebuy step เก่าถูกปฏิเสธ');
    throws(() => engine.rebuy(r3, 'p0', null), /จังหวะ/, 'rebuy step null ถูกปฏิเสธ');
    assert(q.chips === 0 && q.rebuys === 0, 'rebuy ที่ถูกปฏิเสธไม่เพิ่มชิป');
    engine.rebuy(r3, 'p0', gs(r3).step);
    assert(q.chips === 1000 && q.rebuys === 1, 'rebuy step ปัจจุบันผ่าน');
    q.chips = 0;
    throws(() => engine.rebuy(r3, 'p0', String(gs(r3).step + 5)), /จังหวะ/, 'rebuy step อนาคตถูกปฏิเสธ');
    engine.debugAction(r3, 'p0', 'finish');
    throws(() => engine.rebuy(r3, 'p0', gs(r3).step), /จบแล้ว/, 'จบเกมแล้ว rebuy ไม่ได้');
}

// ================= 7) 10 รอบแล้วจบ เรียงตามชิป =================
{
    const room = makeRoom('hilo', 3, { bots: true });
    const seen = [];
    for (let i = 0; i < 10; i += 1) {
        assert(gs(room).phase === 'bet' && gs(room).round === i + 1, `รอบ ${i + 1} เริ่มที่ bet`);
        seen.push(gs(room).round);
        if (i === 0) {
            bet(room, 'bot_1', 'anyTriple', 100);
            gs(room).debugNextRoll = [3, 3, 3];
        } else if (i === 1) {
            bet(room, 'p0', 'high', 100);
            gs(room).debugNextRoll = [1, 2, 3];
        }
        engine.roll(room);
        assert(gs(room).phase === 'roll', 'roll');
        engine.settle(room);
        assert(gs(room).phase === 'payout', 'payout');
        engine.nextRound(room);
    }
    assert(gs(room).phase === 'finished' && gs(room).status === 'finished', 'ครบ 10 รอบ = finished');
    throws(() => engine.nextRound(room), /จบ/, 'จบแล้วไปต่อไม่ได้');
    const st = gs(room).standings;
    assert(st.length === 3 && st[0].playerId === 'bot_1' && st[0].chips === 3400, 'อันดับ 1 = bot_1 3,400 (net +2,400)');
    assert(st[1].playerId === 'bot_2' && st[1].chips === 1000, 'อันดับ 2 = bot_2 (net 0)');
    assert(st[2].playerId === 'p0' && st[2].chips === 900, 'อันดับ 3 = p0 (net −100)');
    assert(st.every((r, i) => r.rank === i + 1), 'มี rank');
    assert(gs(room).winner.playerId === 'bot_1', 'winner');
    assert(!engine.isRanked(gs(room)), 'มีบอท = ไม่นับสถิติ');
    const cs = engine.buildClientState(room, 'p0');
    assert(cs.standings && cs.standings[0].playerId === 'bot_1', 'client เห็นตารางอันดับ');
    throws(() => bet(room, 'p0', 'low', 10), /เกม/, 'ลงหลังจบไม่ได้');
}

// ================= 7b) อันดับตามกำไรสุทธิ ไม่ใช่ชิปดิบ =================
{
    const room = makeRoom('hilo', 3);
    const a = P(room, 'p0');
    // p0 ชิปหมดแล้วขอใหม่ 2 ครั้ง (ทุนรวม 3,000) จบที่ 2,500 = ชิปมากสุดแต่ขาดทุน 500
    a.chips = 0; engine.rebuy(room, 'p0');
    a.chips = 0; engine.rebuy(room, 'p0');
    assert(a.buyIn === 3000 && a.rebuys === 2, 'p0 ทุนรวม 3,000');
    a.chips = 2500;
    P(room, 'p1').chips = 1200; // +200
    P(room, 'p2').chips = 1200; // +200 เท่ากัน ชิปเท่ากัน → ตามที่นั่ง
    engine.debugAction(room, 'p0', 'finish');
    const st = gs(room).standings;
    assert(st.map(r => r.playerId).join(',') === 'p1,p2,p0', `อันดับตาม net แล้วที่นั่ง (${st.map(r => r.playerId)})`);
    assert(st[2].net === -500 && st[2].chips === 2500, 'p0 ชิปมากสุดแต่ net −500 อยู่ท้าย');
    assert(gs(room).winner.playerId === 'p1', 'คนขอชิปใหม่ 2 ครั้งไม่ชนะ');
    // net เท่ากัน ชิปมากกว่าชนะ
    const r2 = makeRoom('hilo', 2);
    P(r2, 'p0').chips = 0; engine.rebuy(r2, 'p0'); // ทุนรวม 2,000
    P(r2, 'p0').chips = 2100; // net +100 ชิป 2,100
    P(r2, 'p1').chips = 1100; // net +100 ชิป 1,100
    engine.debugAction(r2, 'p0', 'finish');
    assert(gs(r2).standings[0].playerId === 'p0' && gs(r2).standings[0].net === gs(r2).standings[1].net, 'net เท่ากัน → ชิปมากกว่าขึ้นก่อน');
}

// ================= 8) นับสถิติ: คนล้วนนับ · มีบอท/ใช้ /m ไม่นับ =================
{
    const humans = makeRoom('fishprawncrab', 2);
    assert(engine.isRanked(gs(humans)), 'คนล้วน ไม่ใช้ /m = นับ');
    const withBots = makeRoom('fishprawncrab', 2, { bots: true });
    assert(!engine.isRanked(gs(withBots)), 'มีบอท = ไม่นับ');
    const dbg = makeRoom('fishprawncrab', 2);
    engine.debugAction(dbg, 'p0', 'skipTimer');
    assert(gs(dbg).debugUsed && !engine.isRanked(gs(dbg)), '/m = ไม่นับ');
}

// ================= 9) /m เมนูทดสอบ =================
{
    const room = makeRoom('hilo', 2);
    const stepBefore = gs(room).step;
    engine.debugAction(room, 'p0', 'nextRoll', { dice: [6, 5, 4] });
    assert(gs(room).debugUsed === true, 'nextRoll ตั้ง debugUsed');
    assert(gs(room).step === stepBefore, 'ตั้งเต๋าล่วงหน้าไม่ทำให้คำสั่งของผู้เล่นกลายเป็นของเก่า');
    for (const viewer of ['p0', 'p1', null]) {
        const json = JSON.stringify(engine.buildClientState(room, viewer));
        assert(!/debugNextRoll|debugUsed/.test(json), `client state (${viewer}) ไม่มี debugNextRoll/debugUsed`);
        assert(!json.includes('[6,5,4]'), `client state (${viewer}) ไม่มีเต๋าที่บังคับ`);
    }
    const reveal = engine.buildAdminReveal(room);
    assert(reveal.debugNextRoll.join(',') === '6,5,4', 'admin reveal เห็นเต๋าถัดไป');
    engine.roll(room, () => { throw new Error('ห้ามสุ่มเมื่อมีเต๋าบังคับ'); });
    assert(gs(room).dice.join(',') === '6,5,4', 'ทอยออกตามที่บังคับเป๊ะ');
    assert(gs(room).debugNextRoll === null, 'ใช้เต๋าบังคับแล้วล้าง');
    const rollJson = JSON.stringify(engine.buildClientState(room, 'p1'));
    assert(engine.buildClientState(room, 'p1').dice === null && !rollJson.includes('[6,5,4]'), 'ระหว่างเขย่า client ยังไม่เห็นเต๋า');
    engine.settle(room);
    assert(engine.buildClientState(room, 'p1').dice.join(',') === '6,5,4' && engine.buildClientState(room, 'p1').total === 15, 'จ่ายแล้วเห็นเต๋า');
    engine.nextRound(room);
    const calls = [];
    engine.roll(room, (min, max) => { calls.push([min, max]); return 2; });
    assert(gs(room).dice.join(',') === '2,2,2', 'rng ที่ฉีดเข้าไปถูกใช้');
    assert(calls.length === 3 && calls.every(c => c[0] === 1 && c[1] === 7), 'rng เรียกแบบ crypto.randomInt(1, 7)');

    throws(() => engine.debugAction(room, 'p0', 'nextRoll', { dice: [0, 1, 2] }), /1–6/, 'หน้าเต๋าผิด');
    throws(() => engine.debugAction(room, 'p0', 'nextRoll', { dice: [1, 2] }), /1–6/, 'เต๋าไม่ครบ 3');
    throws(() => engine.debugAction(room, 'p0', 'boom'), /ไม่รู้จัก/, 'คำสั่งแปลก');

    const r2 = makeRoom('hilo', 2);
    engine.debugAction(r2, 'p0', 'addChips', { target: 'p1', amount: 500 });
    assert(P(r2, 'p1').chips === 1500 && gs(r2).debugUsed, 'addChips');
    engine.debugAction(r2, 'p0', 'setChips', { target: 'p1', amount: 42 });
    assert(P(r2, 'p1').chips === 42, 'setChips');
    engine.debugAction(r2, 'p0', 'setChips', { amount: 7 });
    assert(P(r2, 'p0').chips === 7, 'setChips ไม่ระบุเป้า = ตัวเอง');
    throws(() => engine.debugAction(r2, 'p0', 'setChips', { target: 'p1', amount: -1 }), /จำนวน/, 'setChips ติดลบ');
    throws(() => engine.debugAction(r2, 'p0', 'addChips', { target: 'nobody', amount: 5 }), /ผู้เล่น/, 'เป้าไม่มีอยู่');
    throws(() => engine.debugAction(r2, 'p0', 'addChips', { target: 'p1', amount: 1000000 }), /เกิน/, 'ชิปรวมเกินเพดาน');
    // เป้าที่ออกจากโต๊ะแล้ว ถูกปฏิเสธทุกคำสั่งชิป
    const rl = makeRoom('hilo', 3);
    engine.handlePlayerLeft(rl, 'p2');
    const leftChips = P(rl, 'p2').chips;
    throws(() => engine.debugAction(rl, 'p0', 'addChips', { target: 'p2', amount: 5 }), /ออกจากโต๊ะ/, 'addChips เป้าที่ออกแล้ว');
    throws(() => engine.debugAction(rl, 'p0', 'setChips', { target: 'p2', amount: 5 }), /ออกจากโต๊ะ/, 'setChips เป้าที่ออกแล้ว');
    assert(P(rl, 'p2').chips === leftChips && !gs(rl).debugUsed, 'เป้าที่ออกแล้ว ชิปไม่เปลี่ยน ไม่ตีตรา');
    // บอทลงชิปผ่าน /m
    const rb = makeRoom('fishprawncrab', 3, { bots: true });
    engine.debugAction(rb, 'p0', 'botBets');
    assert(gs(rb).debugUsed && P(rb, 'bot_1').ready && P(rb, 'bot_2').ready, 'botBets: บอทลงแล้วพร้อม');
    assert(engine.SPOTS.fishprawncrab.some(s => P(rb, 'bot_1').bets[s.id] > 0), 'botBets: บอทมีชิปบนโต๊ะ');
    throws(() => engine.debugAction(rb, 'p0', 'botBets'), /ไม่มีบอท/, 'botBets ซ้ำ = ไม่มีบอทเหลือ');
    const r3 = makeRoom('hilo', 2);
    engine.debugAction(r3, 'p0', 'skipTimer');
    assert(gs(r3).debugUsed && gs(r3).phaseEndsAt <= Date.now(), 'skipTimer ตั้งหมดเวลาทันที');
    bet(r3, 'p1', 'low', 100);
    engine.debugAction(r3, 'p0', 'finish');
    assert(gs(r3).phase === 'finished' && gs(r3).debugUsed, 'finish');
    assert(P(r3, 'p1').chips === 1000, 'finish ระหว่างลง = คืนชิป');
}

// ================= 10) ออกกลางรอบ =================
{
    const room = makeRoom('hilo', 3);
    bet(room, 'p1', 'low', 100);
    engine.handlePlayerLeft(room, 'p1');
    assert(P(room, 'p1').left && P(room, 'p1').chips === 1000 && !Object.keys(P(room, 'p1').bets).length, 'ออกตอนลง = คืนชิป');
    throws(() => bet(room, 'p1', 'low', 10), /ไม่ได้อยู่/, 'คนออกแล้วลงไม่ได้');
    bet(room, 'p2', 'high', 100);
    gs(room).debugNextRoll = [6, 6, 1];
    engine.roll(room);
    engine.handlePlayerLeft(room, 'p2');
    engine.settle(room);
    assert(P(room, 'p2').chips === 1100, 'ออกตอนทอย = จ่ายตามผล');
    engine.handlePlayerLeft(room, 'p0');
    assert(gs(room).phase === 'finished', 'คนจริงออกหมด = จบ');

    const bots = makeRoom('hilo', 3, { bots: true });
    engine.handlePlayerLeft(bots, 'p0');
    assert(gs(bots).phase === 'finished', 'เหลือแต่บอท = จบ');
}

// ================= 11) บอทลง 1–3 ช่องที่ถูกกติกา =================
{
    for (const variant of ['hilo', 'fishprawncrab']) {
        for (let t = 0; t < 30; t += 1) {
            const room = makeRoom(variant, 3, { bots: true });
            engine.playBotBets(room);
            ['bot_1', 'bot_2'].forEach(id => {
                const p = P(room, id);
                const n = Object.keys(p.bets).length;
                const total = Object.values(p.bets).reduce((a, b) => a + b, 0);
                assert(n >= 1 && n <= 3 && p.ready, `${variant}: บอทลง 1–3 ช่องแล้วพร้อม`);
                assert(p.chips + total === 1000 && Object.values(p.bets).every(v => v <= 500), `${variant}: บอทชิปตรง`);
            });
            assert(!Object.keys(P(room, 'p0').bets).length, 'บอทไม่ลงแทนคน');
        }
    }
}

// ================= 12) ชิปทั้งโต๊ะสมดุล (สุ่มยาว) =================
{
    for (const variant of ['hilo', 'fishprawncrab']) {
        const room = makeRoom(variant, 4, { bots: true });
        while (gs(room).phase !== 'finished') {
            engine.playBotBets(room);
            engine.roll(room);
            const staked = gs(room).players.reduce((s, p) => s + Object.values(p.bets).reduce((a, b) => a + b, 0), 0);
            const before = gs(room).players.reduce((s, p) => s + p.chips, 0) + staked;
            engine.settle(room);
            const after = gs(room).players.reduce((s, p) => s + p.chips, 0);
            const rows = gs(room).lastResult.rows.reduce((s, r) => s + r.delta, 0);
            assert(after - before === rows, `${variant}: ผลรวม delta ตรงชิปจริง`);
            assert(gs(room).players.every(p => p.chips >= 0), 'ชิปไม่ติดลบ');
            engine.nextRound(room);
        }
        assert(gs(room).standings.length === 4, `${variant}: จบครบ`);
    }
}

// ================= 13) engine ต่อโหมด + state ห้องรอ =================
{
    const hilo = engine.forVariant('hilo');
    const fish = engine.forVariant('fishprawncrab');
    assert(hilo.id === 'hilo' && fish.id === 'fishprawncrab' && hilo.label === 'ไฮโล' && fish.label === 'น้ำเต้าปูปลา', 'id/label ต่อโหมด');
    assert(hilo.minPlayers === 1 && hilo.maxPlayers === 10 && hilo.keepSeatOnLeave === true, 'ขีดผู้เล่น/เก็บที่นั่ง');
    const w = fish.createInitialState();
    assert(w.status === 'waiting' && w.variant === 'fishprawncrab' && w.phase === 'lobby' && Array.isArray(w.players), 'state ห้องรอ');
    const room = { roomId: 'w', admin: 'p0', players: [{ playerId: 'p0', playerName: 'ก' }], settings: { gameMode: 'hilo' } };
    room.gameState = engine.resetRoomGame(room);
    assert(room.gameState.variant === 'hilo' && room.gameState.players.length === 1, 'resetRoomGame ใช้คนในห้อง');
    const cs = engine.buildClientState(room, 'p0');
    assert(cs && cs.status === 'waiting' && !cs.availableActions.canBet, 'client state ห้องรอ ไม่ให้ลงชิป');
    throws(() => engine.forVariant('poker'), /ไม่รู้จัก/, 'โหมดแปลก');
}

// ================= 14) ประวัติผลทอย: ข้ามรอบ rematch · เพดาน 60 · seq · ไม่รั่วเต๋าที่ยังไม่เปิด =================
{
    const playRound = room => { engine.roll(room); engine.settle(room); if (gs(room).round < gs(room).totalRounds) engine.nextRound(room); };
    const room = makeRoom('hilo', 1);
    gs(room).debugNextRoll = [6, 6, 6];
    engine.roll(room);
    const mid = engine.buildClientState(room, 'p0');
    assert(mid.phase === 'roll' && mid.rolls.length === 0 && !JSON.stringify(mid.rolls).includes('6'), 'ช่วงเขย่า: rolls ไม่มีเต๋าที่ยังไม่เปิด');
    engine.settle(room);
    engine.nextRound(room);
    for (let i = 0; i < 3; i += 1) playRound(room);
    const first = engine.buildClientState(room, 'p0').rolls;
    assert(first.length === 4 && first.every((r, i) => r.seq === i + 1), 'seq เพิ่มทีละ 1');
    engine.finishGame(room, 'test');
    // เล่นอีก (โหมดเดิม): ผลเก่าอยู่ · seq ต่อ · round เริ่ม 1 ใหม่
    engine.createGame(room, { variant: 'hilo' });
    assert(gs(room).rolls.length === 4 && gs(room).round === 1, 'rematch โหมดเดิม: ผลย้อนหลังยังอยู่');
    playRound(room);
    const after = engine.buildClientState(room, 'p0').rolls;
    assert(after.length === 5 && after[4].seq === 5 && after[4].round === 1, 'seq ต่อเนื่องข้ามเกม');
    // กลับห้องรอ: เก็บผลไว้
    const lobby = engine.resetRoomGame(room);
    assert(lobby.rolls.length === 5 && lobby.rollSeq === 5, 'resetRoomGame เก็บผลย้อนหลัง');
    room.gameState = lobby;
    engine.createGame(room, { variant: 'hilo' });
    assert(gs(room).rolls.length === 5, 'เริ่มจากห้องรอ ผลยังอยู่');
    // ต่างโหมด: เริ่มใหม่
    room.settings.gameMode = 'fishprawncrab';
    engine.createGame(room, { variant: 'fishprawncrab' });
    assert(gs(room).rolls.length === 0 && gs(room).rollSeq === 0, 'เปลี่ยนโหมด: ล้างผลย้อนหลัง');
    // เพดาน 60
    const big = makeRoom('fishprawncrab', 1);
    for (let g = 0; g < 8; g += 1) {
        for (let i = 0; i < 10; i += 1) playRound(big);
        if (g < 7) { engine.finishGame(big, 't'); engine.createGame(big, { variant: 'fishprawncrab' }); }
    }
    const capped = engine.buildClientState(big, 'p0').rolls;
    assert(capped.length === 60 && capped[59].seq === 80 && capped[0].seq === 21, 'เก็บสูงสุด 60 ผลล่าสุด');
    assert(capped.every((r, i) => i === 0 || r.seq === capped[i - 1].seq + 1), 'seq ต่อเนื่องในเพดาน');
}

console.log(`smoke-dice-engine: ผ่าน ${passed} ข้อ`);

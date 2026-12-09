/**
 * เทสตรรกะดัมมี่ (ไม่ต้องมีเซิร์ฟเวอร์)
 * รัน: node scripts/smoke-dummy-engine.js
 */

const engine = require('../games/dummyEngine');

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
/** ถูกปฏิเสธแล้ว state ต้องเหมือนเดิมทุกไบต์ */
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

function makeRoom(n = 2, opts = {}) {
    const players = Array.from({ length: n }, (_, i) => ({
        playerId: (opts.bots === 'all' || (opts.bots && i > 0) ? 'bot_' : 'p') + i,
        playerName: 'ผู้เล่น' + i,
        avatar: '👤',
        socketId: 's' + i
    }));
    const room = { roomId: 'dummy-test', admin: players[0].playerId, players, settings: { gameMode: 'dummy' } };
    engine.createGame(room, { rng: seeded(opts.seed || 1) });
    return room;
}
const gs = room => room.gameState;
const P = (room, id) => gs(room).players.find(p => p.playerId === id);
const step = room => gs(room).step;

function allCards(room) {
    const s = gs(room);
    return [
        ...s.players.flatMap(p => p.hand),
        ...s.stock,
        ...s.discard.map(e => e.card),
        ...s.melds.flatMap(m => m.cards.map(c => c.card))
    ];
}
function assertConserved(room, msg) {
    const cards = allCards(room);
    if (cards.length !== 52 || new Set(cards).size !== 52 || !cards.every(engine.isCardId)) {
        throw new Error(`FAIL: ไพ่ไม่ครบ 52 ใบ (${msg}) — ${cards.length} ใบ ไม่ซ้ำ ${new Set(cards).size}`);
    }
    passed += 1;
}

/**
 * จัดโต๊ะเอง: มือแต่ละคน กองทิ้ง (ล่าง→บน) กองเกิด กองจั่วหน้า (ที่เหลือต่อท้ายกองจั่ว เว้นแต่ emptyStock)
 * แล้วตั้งตาของ turn ในช่วง phase
 */
function rig(room, o) {
    const s = gs(room);
    const melds = o.melds || [];
    const listed = [...Object.values(o.hands).flat(), ...(o.discard || []), ...(o.stock || []), ...melds.flatMap(m => m.cards)];
    if (new Set(listed).size !== listed.length) throw new Error('rig: ไพ่ซ้ำ');
    const rest = engine.buildDeck().filter(c => !listed.includes(c));
    s.players.forEach(p => {
        p.hand = (o.hands[p.playerId] || []).slice();
        p.melded = !!(o.melded && o.melded[p.playerId]);
        p.headBonus = 0;
        p.foolPenalty = 0;
    });
    s.headCard = o.head || (o.discard || [])[0] || null;
    s.discard = (o.discard || []).map(card => ({ card, by: o.discardBy?.[card] || null, head: card === s.headCard, speto: engine.isSpeto(card), fool: false }));
    s.stock = (o.stock || []).concat(o.emptyStock ? [] : rest);
    s.melds = melds.map((m, i) => ({ id: 'm' + (i + 1), owner: m.owner, kind: engine.meldKind(m.cards), cards: m.cards.map(card => ({ card, by: m.owner })) }));
    s.meldSeq = melds.length;
    const pid = s.players[o.turn || 0].playerId;
    s.turnNo += 1;
    s.turn = { playerId: pid, no: s.turnNo, drew: o.phase === 'play' ? 'stock' : null, mustCard: null, taken: [], foolCheck: null,
        meldedAtStart: o.meldedAtStart !== undefined ? o.meldedAtStart : !!(o.melded && o.melded[pid]) };
    s.phase = o.phase || 'draw';
    s.step += 1;
    return room;
}
const rowOf = (room, id) => gs(room).lastHand.rows.find(r => r.playerId === id);

/** ไอดีไพ่ทุกตัวที่โผล่ในข้อมูล (ค่า string ตรงตัวเท่านั้น) */
const LABEL_TO_ID = new Map(engine.buildDeck().map(id => [engine.describeCard(id).label, id]));
function cardIdsIn(value, out = new Set()) {
    if (typeof value === 'string') {
        if (engine.isCardId(value)) out.add(value);
        // ชื่อไพ่ในข้อความ (เช่น ประวัติ) ก็นับ: "7♥" "10♠"
        for (const m of value.matchAll(/(A|[2-9]|10|J|Q|K)[♠♥♦♣]/g)) if (LABEL_TO_ID.has(m[0])) out.add(LABEL_TO_ID.get(m[0]));
    }
    else if (Array.isArray(value)) value.forEach(v => cardIdsIn(v, out));
    else if (value && typeof value === 'object') Object.values(value).forEach(v => cardIdsIn(v, out));
    return out;
}
/** ไม่มีไพ่ในมือคนอื่น / กองจั่ว หลุดไปใน client state ของใคร */
/** ไพ่ที่เคยเปิดให้ทุกคนเห็นบนโต๊ะในมือนี้ (กองทิ้ง/กองเกิด/ใบหัว) — ประวัติอ้างถึงได้ แม้ตอนนี้ย้ายไปอยู่ในมือคนเก็บแล้ว */
function publicSoFar(room) {
    const s = gs(room);
    if (!room.__pub || room.__pub.hand !== s.hand) room.__pub = { hand: s.hand, ids: new Set() };
    (s.discard || []).forEach(e => room.__pub.ids.add(e.card));
    (s.melds || []).forEach(m => m.cards.forEach(c => room.__pub.ids.add(c.card)));
    if (s.headCard) room.__pub.ids.add(s.headCard);
    return room.__pub.ids;
}
function assertNoLeak(room, msg) {
    const s = gs(room);
    const live = s.phase === 'draw' || s.phase === 'play';
    const pub = publicSoFar(room);
    s.players.forEach(viewer => {
        // history[].cards อ้างไพ่ที่เคยเปิดบนโต๊ะได้ (ตรวจแยกใน historyPublicOnly) — ทุกฟิลด์อื่นห้ามมีไพ่ลับเลย
        const seen = cardIdsIn({ ...engine.buildClientState(room, viewer.playerId), history: [] });
        const secret = new Set(s.stock);
        if (live) s.players.filter(p => p.playerId !== viewer.playerId).forEach(p => p.hand.forEach(c => secret.add(c)));
        const leaked = [...seen].filter(c => secret.has(c));
        if (leaked.length) throw new Error(`FAIL: ไพ่ลับหลุดถึง ${viewer.playerId} (${msg}): ${leaked.join(' ')}`);
        const own = engine.buildClientState(room, viewer.playerId).self.hand.map(c => c.id).sort().join();
        if (own !== viewer.hand.slice().sort().join()) throw new Error('FAIL: มือตัวเองใน client state ไม่ตรง');
    });
    const spectator = cardIdsIn({ ...engine.buildClientState(room, 'nobody'), history: [] });
    const secretAll = new Set([...s.stock, ...(live ? s.players.flatMap(p => p.hand) : [])]);
    if ([...spectator].some(c => secretAll.has(c))) throw new Error('FAIL: ไพ่ลับหลุดถึงคนดู');
    passed += 1;
}

// ---------- 1) ไพ่ แต้ม ตอง/เรียง ----------
(function cards() {
    eq(engine.buildDeck().length, 52, 'สำรับ 52 ใบ');
    eq(engine.cardPoints('AS'), 15, 'A = 15');
    eq(engine.cardPoints('2D'), 5, '2 = 5');
    eq(engine.cardPoints('9H'), 5, '9 = 5');
    eq(engine.cardPoints('10C'), 10, '10 = 10');
    eq(engine.cardPoints('JD'), 10, 'J = 10');
    eq(engine.cardPoints('QH'), 10, 'Q = 10');
    eq(engine.cardPoints('KS'), 10, 'K = 10');
    eq(engine.cardPoints('2C'), 50, 'สเปโต 2♣ = 50');
    eq(engine.cardPoints('QS'), 50, 'สเปโต Q♠ = 50');
    eq(engine.describeCard('10H').image, '/assets/games/poker/10h.svg', 'รูปไพ่ใช้ชุด poker');
    eq(engine.describeCard('QS').speto, true, 'describeCard บอกสเปโต');
    eq(engine.describeCard('1S'), null, 'ไพ่มั่วไม่รู้จัก');

    eq(engine.meldKind(['7S', '7H', '7D']), 'set', 'ตอง 3');
    eq(engine.meldKind(['7S', '7H', '7D', '7C']), 'set', 'ตอง 4');
    eq(engine.meldKind(['7S', '7H']), null, '2 ใบไม่ใช่ชุด');
    eq(engine.meldKind(['AS', '2S', '3S']), 'run', 'A-2-3 เรียงได้ (A ต่ำ)');
    eq(engine.meldKind(['3S', 'AS', '2S']), 'run', 'เรียงไม่ต้องเรียงลำดับมา');
    eq(engine.meldKind(['QS', 'KS', 'AS']), null, 'Q-K-A ไม่ได้ (A ต่ำเท่านั้น)');
    eq(engine.meldKind(['KS', 'AS', '2S']), null, 'K-A-2 ไม่วน');
    eq(engine.meldKind(['9H', '10H', 'JH', 'QH', 'KH']), 'run', 'เรียงยาว 5');
    eq(engine.meldKind(['4H', '5H', '6D']), null, 'เรียงต้องดอกเดียว');
    eq(engine.meldKind(['4H', '5H', '7H']), null, 'เรียงต้องติดกัน');
    eq(engine.meldKind(['4H', '4H', '4D']), null, 'ไพ่ซ้ำไม่ได้');
    const run = { kind: 'run', cards: ['2S', '3S', '4S'].map(card => ({ card })) };
    assert(engine.canLayOffOn(run, 'AS'), 'ฝาก A ต่อหน้า 2-3-4');
    assert(engine.canLayOffOn(run, '5S'), 'ฝาก 5 ต่อท้าย');
    assert(!engine.canLayOffOn(run, '6S'), 'ฝากไม่ติดไม่ได้');
    const high = { kind: 'run', cards: ['JS', 'QS', 'KS'].map(card => ({ card })) };
    assert(!engine.canLayOffOn(high, 'AS'), 'ฝาก A ต่อ K ไม่ได้ (ไม่วน)');
    const set = { kind: 'set', cards: ['8S', '8H', '8D'].map(card => ({ card })) };
    assert(engine.canLayOffOn(set, '8C'), 'ฝากตองใบที่ 4');
    assert(!engine.canLayOffOn(set, '9S'), 'ฝากแต้มอื่นลงตองไม่ได้');
})();

// ---------- 2) แจกไพ่ ----------
(function deal() {
    [[2, 11], [3, 9], [4, 7]].forEach(([n, size]) => {
        const room = makeRoom(n, { seed: n });
        const s = gs(room);
        assert(s.players.every(p => p.hand.length === size), `${n} คน แจกคนละ ${size}`);
        eq(s.discard.length, 1, 'หัว 1 ใบบนกองทิ้ง');
        eq(s.discard[0].head, true, 'ใบแรกเป็นหัว');
        eq(s.headCard, s.discard[0].card, 'headCard = ใบแรก');
        eq(s.stock.length, 52 - n * size - 1, 'ที่เหลือเป็นกองจั่ว');
        eq(s.phase, 'draw', 'เริ่มที่ช่วงจั่ว');
        eq(s.turn.playerId, s.players[0].playerId, 'มือ 1 คนแรกเริ่ม');
        assertConserved(room, 'หลังแจก');
        assertNoLeak(room, 'หลังแจก');
    });
    throws(() => makeRoom(1), /2–4/, '1 คนเล่นไม่ได้');
    throws(() => makeRoom(5), /2–4/, '5 คนเล่นไม่ได้');
    const a = makeRoom(3, { seed: 42 });
    const b = makeRoom(3, { seed: 42 });
    eq(JSON.stringify(gs(a).stock), JSON.stringify(gs(b).stock), 'rng เดียวกัน = สำรับเดียวกัน');
})();

// ---------- 3) step / นอกตา / ช่วง ----------
(function guards() {
    const room = makeRoom(2);
    const st = step(room);
    rejectsUnchanged(room, () => engine.drawStock(room, 'p0', { step: st - 1 }), /จังหวะเปลี่ยน/, 'step เก่าถูกปฏิเสธ');
    rejectsUnchanged(room, () => engine.drawStock(room, 'p0', {}), /จังหวะเปลี่ยน/, 'ไม่มี step ถูกปฏิเสธ');
    rejectsUnchanged(room, () => engine.drawStock(room, 'p1', { step: st }), /ยังไม่ถึงตาคุณ/, 'จั่วนอกตา');
    rejectsUnchanged(room, () => engine.takeDiscard(room, 'p1', { index: 0, step: st }), /ยังไม่ถึงตาคุณ/, 'เก็บนอกตา');
    rejectsUnchanged(room, () => engine.discard(room, 'p0', { cardId: P(room, 'p0').hand[0], step: st }), /ต้องจั่ว/, 'ทิ้งก่อนจั่ว');
    rejectsUnchanged(room, () => engine.drawStock(room, 'ghost', { step: st }), /ไม่ได้อยู่ในโต๊ะ/, 'คนนอกโต๊ะ');
    engine.drawStock(room, 'p0', { step: st });
    eq(P(room, 'p0').hand.length, 12, 'จั่วแล้ว 12 ใบ');
    rejectsUnchanged(room, () => engine.drawStock(room, 'p0', { step: st }), /จังหวะเปลี่ยน/, 'กดจั่วซ้ำ (step เดิม) ถูกปฏิเสธ');
    rejectsUnchanged(room, () => engine.drawStock(room, 'p0', { step: step(room) }), /จั่วไปแล้ว/, 'จั่วสองครั้งในตาเดียว');
    const card = P(room, 'p0').hand[0];
    const st2 = step(room);
    engine.discard(room, 'p0', { cardId: card, step: st2 });
    rejectsUnchanged(room, () => engine.discard(room, 'p0', { cardId: P(room, 'p0').hand[0], step: st2 }), /จังหวะเปลี่ยน/, 'กดทิ้งซ้ำถูกปฏิเสธ');
    eq(gs(room).turn.playerId, 'p1', 'ทิ้งแล้วเปลี่ยนตา');
    rejectsUnchanged(room, () => engine.discard(room, 'p1', { cardId: 'XX', step: step(room) }), /ต้องจั่ว/, 'p1 ยังไม่จั่ว');
    // สองคนสั่งพร้อมกันด้วย step เดียวกัน: คนแรกผ่าน คนที่สองช้ากว่า
    const s3 = step(room);
    engine.drawStock(room, 'p1', { step: s3 });
    throws(() => engine.drawStock(room, 'p0', { step: s3 }), /จังหวะเปลี่ยน/, 'คำสั่งที่สองที่ step เดียวกันถูกปฏิเสธ');
    assertConserved(room, 'guards');
})();

// ---------- 4) เก็บกองทิ้ง: ต้องเกิดใบล่างสุดที่เก็บ ----------
(function takeRule() {
    const room = makeRoom(2);
    rig(room, {
        hands: { p0: ['7S', '7D', '2H', '2S', 'KD', '9C', '4C'], p1: ['AH', 'AD', '5S'] },
        discard: ['7H', '2D', 'KS'],
        stock: ['3H']
    });
    const st = step(room);
    rejectsUnchanged(room, () => engine.takeDiscard(room, 'p0', { index: 2, step: st }), /เก็บไม่ได้/, 'KS เกิดไม่ได้ → ปฏิเสธ');
    rejectsUnchanged(room, () => engine.takeDiscard(room, 'p0', { index: 5, step: st }), /ไม่มีไพ่ใบนี้/, 'index เกินกอง');
    rejectsUnchanged(room, () => engine.takeDiscard(room, 'p0', { index: -1, step: st }), /ไม่มีไพ่ใบนี้/, 'index ติดลบ');
    rejectsUnchanged(room, () => engine.takeDiscard(room, 'p0', { index: 0, step: st, cardIds: ['2D', '2H', '2S'] }), /ต้องเกิด/, 'เก็บ+เกิดชุดที่ไม่มีใบล่างสุด → ปฏิเสธทั้งคำสั่ง');
    rejectsUnchanged(room, () => engine.takeDiscard(room, 'p0', { index: 0, step: st, cardIds: ['7H', '7S', 'KD'] }), /ตอง|เรียง/, 'เก็บ+เกิดชุดผิด → ปฏิเสธทั้งคำสั่ง');
    assert(engine.buildClientState(room, 'p0').availableActions.takeableIndexes.join() === '0,1', 'client เห็นว่าเก็บได้ที่ index 0 กับ 1');
    eq(engine.buildClientState(room, 'p1').availableActions.takeableIndexes.length, 0, 'คนที่ไม่ใช่ตาไม่เห็นตัวเลือกเก็บ');

    engine.takeDiscard(room, 'p0', { index: 0, step: st });
    const s = gs(room);
    eq(s.discard.length, 0, 'เก็บจาก index 0 = เก็บทั้งกอง');
    eq(s.turn.mustCard, '7H', 'ต้องเกิด 7H');
    eq(P(room, 'p0').hand.length, 10, 'มือ 7 + เก็บ 3');
    rejectsUnchanged(room, () => engine.discard(room, 'p0', { cardId: 'KS', step: step(room) }), /ต้องเกิด/, 'ยังไม่เกิดใบที่เก็บ ทิ้งไม่ได้');
    rejectsUnchanged(room, () => engine.meld(room, 'p0', { cardIds: ['2D', '2H', '2S'], step: step(room) }), /ต้องเกิด 7/, 'เกิดชุดอื่นก่อนใบที่เก็บไม่ได้');
    engine.meld(room, 'p0', { cardIds: ['7H', '7S', '7D'], step: step(room) });
    eq(s.turn.mustCard, null, 'เกิดแล้วหมดภาระ');
    eq(P(room, 'p0').headBonus, 50, 'เกิดหัว +50');
    engine.meld(room, 'p0', { cardIds: ['2D', '2H', '2S'], step: step(room) });
    engine.discard(room, 'p0', { cardId: 'KS', step: step(room) });
    eq(s.turn.playerId, 'p1', 'จบตา');
    assertConserved(room, 'take rule');

    // เก็บ+เกิดในคำสั่งเดียว
    const r2 = makeRoom(2);
    rig(r2, { hands: { p0: ['5H', '6H', 'KD', '9C'], p1: ['AH'] }, discard: ['JC', '4H'], stock: [] , emptyStock: false });
    engine.takeDiscard(r2, 'p0', { index: 1, step: step(r2), cardIds: ['4H', '5H', '6H'] });
    eq(gs(r2).melds.length, 1, 'เก็บ+เกิดสำเร็จ');
    eq(gs(r2).turn.mustCard, null, 'ไม่มีภาระค้าง');
    eq(P(r2, 'p0').headBonus, 0, 'ไม่ได้เกิดหัว (หัวคือ JC)');
    // เก็บเพื่อฝาก (เคยเกิดแล้ว)
    const r3 = makeRoom(2);
    rig(r3, { hands: { p0: ['KD', '9C'], p1: ['AH', '3D'] }, discard: ['JC', '4H'], melds: [{ owner: 'p1', cards: ['5H', '6H', '7H'] }], melded: { p0: true } });
    engine.takeDiscard(r3, 'p0', { index: 1, step: step(r3) });
    rejectsUnchanged(r3, () => engine.layOff(r3, 'p0', { cardId: 'KD', targetMeldId: 'm1', step: step(r3) }), /ต้องใช้ 4/, 'ฝากใบอื่นก่อนใบที่เก็บไม่ได้');
    engine.layOff(r3, 'p0', { cardId: '4H', targetMeldId: 'm1', step: step(r3) });
    eq(gs(r3).melds[0].cards.map(c => c.card).join(), '4H,5H,6H,7H', 'ฝากลงเรียงของคนอื่นได้');
    // ยังไม่เคยเกิด เก็บมาฝากไม่ได้
    const r4 = makeRoom(2);
    rig(r4, { hands: { p0: ['KD', '9C'], p1: ['AH', '3D'] }, discard: ['JC', '4H'], melds: [{ owner: 'p1', cards: ['5H', '6H', '7H'] }] });
    rejectsUnchanged(r4, () => engine.takeDiscard(r4, 'p0', { index: 1, step: step(r4) }), /เก็บไม่ได้/, 'ยังไม่เกิด เก็บมาฝากไม่ได้');
    // ต้องเหลือไพ่ไว้ทิ้ง
    const r5 = makeRoom(2);
    rig(r5, { hands: { p0: ['5H', '6H'], p1: ['AH', '3D'] }, discard: ['JC', '4H'] });
    rejectsUnchanged(r5, () => engine.takeDiscard(r5, 'p0', { index: 1, step: step(r5) }), /เก็บไม่ได้/, 'เกิดแล้วไม่เหลือไพ่ทิ้ง = เก็บไม่ได้');
})();

// ---------- 5) ฝากได้หลังเกิดครั้งแรก ----------
(function layoffAfterMeld() {
    const room = makeRoom(2);
    rig(room, {
        hands: { p0: ['8H', '9S', '9D', '9C', 'KD'], p1: ['AH', '3D'] },
        discard: ['JC'],
        melds: [{ owner: 'p1', cards: ['5H', '6H', '7H'] }],
        phase: 'play'
    });
    rejectsUnchanged(room, () => engine.layOff(room, 'p0', { cardId: '8H', targetMeldId: 'm1', step: step(room) }), /ต้องเกิดก่อน/, 'ยังไม่เกิด ฝากไม่ได้');
    engine.meld(room, 'p0', { cardIds: ['9S', '9D', '9C'], step: step(room) });
    rejectsUnchanged(room, () => engine.layOff(room, 'p0', { cardId: 'KD', targetMeldId: 'm1', step: step(room) }), /ฝากใบนี้/, 'ฝากใบไม่เข้า');
    rejectsUnchanged(room, () => engine.layOff(room, 'p0', { cardId: '8H', targetMeldId: 'm9', step: step(room) }), /ไม่มีกองเกิด/, 'กองไม่มีจริง');
    engine.layOff(room, 'p0', { cardId: '8H', targetMeldId: 'm1', step: step(room) });
    eq(gs(room).melds[0].cards.find(c => c.card === '8H').by, 'p0', 'ใบที่ฝากเป็นแต้มของคนฝาก');
    rejectsUnchanged(room, () => engine.layOff(room, 'p0', { cardId: 'KD', targetMeldId: 'm1', step: step(room) }), /ฝากใบนี้|ต้องเหลือ/, 'ใบสุดท้ายฝากไม่ได้');
    rejectsUnchanged(room, () => engine.meld(room, 'p0', { cardIds: ['KD'], step: step(room) }), /ตอง|เรียง/, 'เกิด 1 ใบไม่ได้');
    assertConserved(room, 'layoff');
})();

// ---------- 6) คิดแต้มทุกแถว ----------
(function scoringDarkKnock() {
    // น็อกมืด + หัว + สเปโตเกิด / คู่แข่งไม่เกิด ×2 (มีสเปโตค้างมือ)
    const room = makeRoom(2);
    rig(room, { hands: { p0: ['5H', '6H', 'QS', 'QH', 'QD', '8C'], p1: ['AS', '2C', 'KD', '4D'] }, discard: ['7H'] });
    engine.takeDiscard(room, 'p0', { index: 0, step: step(room), cardIds: ['5H', '6H', '7H'] });
    engine.meld(room, 'p0', { cardIds: ['QS', 'QH', 'QD'], step: step(room) });
    assert(gs(room).fx.some(f => f.kind === 'speto'), 'fx สเปโต');
    assert(gs(room).fx.some(f => f.kind === 'head'), 'fx หัว');
    engine.discard(room, 'p0', { cardId: '8C', step: step(room) });
    const s = gs(room);
    eq(s.phase, 'handEnd', 'น็อกแล้วจบมือ');
    eq(s.lastHand.reason, 'knock', 'เหตุ = น็อก');
    eq(s.lastHand.darkKnock, true, 'น็อกมืด');
    assert(s.fx.some(f => f.kind === 'darkKnock'), 'fx น็อกมืด');
    const a = rowOf(room, 'p0');
    eq(a.meldPoints, 85, 'p0 เกิด 5H6H7H (15) + QS QH QD (70)');
    eq(a.headBonus, 50, 'หัว +50');
    eq(a.knockBonus, 100, 'น็อกมืด +100');
    eq(a.handPenalty, 0, 'มือว่าง');
    eq(a.net, 235, 'p0 = 85 + 50 + 100');
    const b = rowOf(room, 'p1');
    eq(b.handPoints, 80, 'p1 ค้างมือ A15 + 2♣50 + K10 + 4 5');
    eq(b.notMelded, true, 'p1 ไม่เกิด');
    eq(b.handPenalty, 160, 'ไม่เกิด ×2');
    eq(b.net, -160, 'p1 = −160');
    eq(P(room, 'p0').total, 235, 'รวมแต้ม p0');
    eq(P(room, 'p1').total, -160, 'รวมแต้ม p1');
    assertConserved(room, 'dark knock');
})();

(function scoringKnockHeadInHand() {
    // น็อกธรรมดา + หัวค้างมือคนอื่น (หักเต็ม = แต้ม + 50)
    const room = makeRoom(2);
    rig(room, {
        hands: { p0: ['2C', '3C', '8H'], p1: ['KS', 'AD', 'JH'] },
        head: 'JH',
        discard: ['10D'],
        stock: ['4C'],
        melds: [{ owner: 'p0', cards: ['9S', '9D', '9C'] }, { owner: 'p1', cards: ['4H', '5H', '6H'] }],
        melded: { p0: true, p1: true }
    });
    engine.drawStock(room, 'p0', { step: step(room) });
    engine.meld(room, 'p0', { cardIds: ['2C', '3C', '4C'], step: step(room) });
    engine.discard(room, 'p0', { cardId: '8H', step: step(room) });
    const a = rowOf(room, 'p0');
    eq(a.meldPoints, 75, 'p0 9 ตอง 15 + 2♣3♣4♣ 60');
    eq(a.knockBonus, 50, 'น็อก +50');
    eq(a.darkKnock, false, 'ไม่ใช่น็อกมืด (เคยเกิดก่อนตานี้)');
    eq(a.net, 125, 'p0 = 75 + 50');
    const b = rowOf(room, 'p1');
    eq(b.headInHand, true, 'หัวค้างมือ p1');
    eq(b.handPoints, 85, 'K10 + A15 + J10 + หัว 50');
    eq(b.handPenalty, 85, 'เกิดแล้ว ไม่คูณ');
    eq(b.net, -70, 'p1 = 15 − 85');
    eq(gs(room).lastHand.darkKnock, false, 'lastHand ไม่มืด');
})();

(function scoringFoolLayoff() {
    // โง่: ทิ้งใบที่ตัวเองฝากได้ คนถัดไปเก็บไปฝาก → −50
    const room = makeRoom(2);
    rig(room, {
        hands: { p0: ['7H', 'KD', '3S', '10C'], p1: ['AH', '5C', 'JS'] },
        discard: ['QC'],
        melds: [{ owner: 'p0', cards: ['4H', '5H', '6H'] }, { owner: 'p1', cards: ['9S', '9D', '9C'] }],
        melded: { p0: true, p1: true },
        phase: 'play'
    });
    engine.discard(room, 'p0', { cardId: '7H', step: step(room) });
    eq(gs(room).discard[gs(room).discard.length - 1].fool, true, 'ทิ้งใบที่ฝากได้ = ติดธงโง่');
    engine.takeDiscard(room, 'p1', { index: gs(room).discard.length - 1, step: step(room) });
    eq(P(room, 'p0').foolPenalty, 0, 'แค่เก็บยังไม่โดน');
    engine.layOff(room, 'p1', { cardId: '7H', targetMeldId: 'm1', step: step(room) });
    eq(P(room, 'p0').foolPenalty, 50, 'ฝากใบนั้นแล้ว p0 โดนโง่');
    assert(gs(room).fx.some(f => f.kind === 'fool' && f.playerId === 'p0'), 'fx โง่');
    engine.discard(room, 'p1', { cardId: 'JS', step: step(room) });
    engine.debugAction(room, 'p0', 'endHand');
    const a = rowOf(room, 'p0');
    eq(a.foolPenalty, 50, 'แถวโง่ 50');
    eq(a.net, 15 - 25 - 50, 'p0 = เกิด 15 − ค้าง (K10 3 5 10 10 = 25) − โง่ 50');
    const b = rowOf(room, 'p1');
    eq(b.meldPoints, 20, 'p1 ตอง 9 15 + ฝาก 7H 5');
    eq(b.net, 20 - 20, 'p1 = 20 − (A15 + 5♣5)');
})();

(function foolNotTriggered() {
    // ใบที่ฝากได้ แต่คนถัดไปเอาไปเกิดชุดใหม่ (ไม่ได้ฝาก) = ไม่โง่ · ทิ้งตอนยังไม่เกิด = ไม่ติดธง
    const room = makeRoom(2);
    rig(room, {
        hands: { p0: ['7H', 'KD', '3S'], p1: ['7S', '7D', 'JS', '2D'] },
        discard: ['QC'],
        melds: [{ owner: 'p0', cards: ['4H', '5H', '6H'] }],
        melded: { p0: true },
        phase: 'play'
    });
    engine.discard(room, 'p0', { cardId: '7H', step: step(room) });
    engine.takeDiscard(room, 'p1', { index: 1, step: step(room), cardIds: ['7H', '7S', '7D'] });
    eq(P(room, 'p0').foolPenalty, 0, 'เอาไปเกิดชุดใหม่ ไม่นับโง่');
    const r2 = makeRoom(2);
    rig(r2, { hands: { p0: ['7H', 'KD', '3S'], p1: ['AS'] }, discard: ['QC'], melds: [{ owner: 'p1', cards: ['4H', '5H', '6H'] }], phase: 'play' });
    engine.discard(r2, 'p0', { cardId: '7H', step: step(r2) });
    eq(gs(r2).discard[1].fool, false, 'ยังไม่เกิด ฝากไม่ได้ ไม่ติดธงโง่');
})();

(function foolSpeto() {
    // ทิ้งสเปโตแล้วคนถัดไปเก็บไปเกิด → −50
    const room = makeRoom(2);
    rig(room, { hands: { p0: ['2C', 'KD', '3S'], p1: ['3C', '4C', 'JS'] }, discard: ['QC'], phase: 'play' });
    engine.discard(room, 'p0', { cardId: '2C', step: step(room) });
    engine.takeDiscard(room, 'p1', { index: 1, step: step(room), cardIds: ['2C', '3C', '4C'] });
    eq(P(room, 'p0').foolPenalty, 50, 'ทิ้งสเปโตให้เกิด = โง่ −50');
    engine.discard(room, 'p1', { cardId: 'JS', step: step(room) });
    eq(gs(room).phase, 'handEnd', 'p1 น็อก');
    const b = rowOf(room, 'p1');
    eq(b.meldPoints, 60, 'p1 เกิด 2♣3♣4♣ = 60');
    eq(b.knockBonus, 100, 'p1 น็อกมืด');
    eq(b.net, 160, 'p1 = 60 + 100');
    const a = rowOf(room, 'p0');
    eq(a.net, -(15 * 2) - 50, 'p0 = ไม่เกิด (K10 + 3 5)×2 − โง่ 50');
    // สเปโตที่คนถัดไปไม่เก็บ = ไม่โดน
    const r2 = makeRoom(2);
    rig(r2, { hands: { p0: ['QS', 'KD', '3S'], p1: ['3C', '4C', 'JS'] }, discard: ['QC'], phase: 'play' });
    engine.discard(r2, 'p0', { cardId: 'QS', step: step(r2) });
    engine.drawStock(r2, 'p1', { step: step(r2) });
    eq(P(r2, 'p0').foolPenalty, 0, 'สเปโตไม่ถูกเก็บ ไม่โง่');
})();

// ---------- 7) กองจั่วหมด ----------
(function stockOut() {
    const room = makeRoom(2);
    rig(room, { hands: { p0: ['KD', '9C'], p1: ['AH', '3D'] }, discard: ['JC'], emptyStock: true });
    engine.drawStock(room, 'p0', { step: step(room) });
    eq(gs(room).phase, 'handEnd', 'ต้องจั่วแต่กองหมด = จบมือ');
    eq(gs(room).lastHand.reason, 'stock', 'เหตุ = กองจั่วหมด');
    eq(engine.buildClientState(room, 'p0').stockCount, null, 'หน้าสรุปมือไม่ส่งจำนวนกองจั่ว');
    eq(rowOf(room, 'p0').knockBonus, 0, 'ไม่มีโบนัสน็อก');
    eq(rowOf(room, 'p0').net, -(10 + 5) * 2, 'p0 ไม่เกิด ×2');

    // กองหมดระหว่างตาที่เก็บกองทิ้ง: ตานั้นจบปกติ คนถัดไปต้องจั่ว = จบมือ (ไม่ค้าง)
    const r2 = makeRoom(3);
    rig(r2, { hands: { p0: ['5H', '6H', 'KD', '9C'], p1: ['AH', '3D'], p2: ['2S', '8D'] }, discard: ['JC', '4H'], emptyStock: true });
    engine.takeDiscard(r2, 'p0', { index: 1, step: step(r2), cardIds: ['4H', '5H', '6H'] });
    engine.discard(r2, 'p0', { cardId: 'KD', step: step(r2) });
    eq(gs(r2).turn.playerId, 'p1', 'ตาต่อไป');
    engine.drawStock(r2, 'p1', { step: step(r2) });
    eq(gs(r2).phase, 'handEnd', 'คนถัดไปจั่วไม่ได้ = จบมือ');
    // หมดเวลาตอนกองหมด = จบมือ
    const r3 = makeRoom(2);
    rig(r3, { hands: { p0: ['KD', '9C'], p1: ['AH', '3D'] }, discard: ['JC'], emptyStock: true });
    engine.autoPlayTurn(r3, 'p0');
    eq(gs(r3).phase, 'handEnd', 'เล่นแทนตอนกองหมด = จบมือ');
    // จั่วใบสุดท้ายได้ตามปกติ
    const r4 = makeRoom(2);
    rig(r4, { hands: { p0: ['KD', '9C'], p1: ['AH', '3D'] }, discard: ['JC'], stock: ['5S'], emptyStock: true });
    engine.drawStock(r4, 'p0', { step: step(r4) });
    eq(gs(r4).phase, 'play', 'จั่วใบสุดท้ายได้');
    eq(gs(r4).stock.length, 0, 'กองหมดแล้ว');
    // บอทกองหมด: เก็บกองทิ้งถ้าเกิดได้ ไม่งั้นจบมือ
    const r5 = makeRoom(2, { bots: true });
    rig(r5, { hands: { p0: ['AH', '3D'], bot_1: ['KD', '9C'] }, discard: ['JC'], emptyStock: true, turn: 1 });
    engine.playBotTurn(r5, 'bot_1');
    eq(gs(r5).phase, 'handEnd', 'บอทกองหมด = จบมือ');
})();

// ---------- 8) เล่นแทน (หมดเวลา) ----------
(function autoPlay() {
    const room = makeRoom(2);
    rig(room, { hands: { p0: ['5S', '6S', 'QS', 'AD', '9C'], p1: ['AH', '3D'] }, discard: ['JC'], stock: ['7S'] });
    engine.autoPlayTurn(room, 'p0');
    const s = gs(room);
    eq(s.melds.length, 1, 'หมดเวลา: จั่วแล้วเกิด 5-6-7♠');
    eq(s.discard[s.discard.length - 1].card, 'AD', 'ทิ้งใบแต้มสูงสุดที่ไม่ใช่สเปโต (A15)');
    assert(P(room, 'p0').hand.includes('QS'), 'เก็บสเปโตไว้');
    eq(s.turn.playerId, 'p1', 'เปลี่ยนตา');
    throws(() => engine.autoPlayTurn(room, 'p0'), /ยังไม่ถึงตา/, 'เล่นแทนคนที่ไม่ใช่ตา');
    // นาฬิกาค้าง: จำ turnNo/step ของตาเก่าไว้ → ตาใหม่ของคนเดิมห้ามถูกเล่นแทน
    const staleTurn = s.turn.no - 1;
    const snap = JSON.stringify(s);
    throws(() => engine.autoPlayTurn(room, 'p1', { turnNo: staleTurn }), /ผ่านไปแล้ว/, 'turnNo เก่าเล่นแทนไม่ได้');
    throws(() => engine.playBotTurn(room, 'p1', { step: s.step - 1 }), /จังหวะ/, 'step เก่าให้บอทเล่นไม่ได้');
    eq(JSON.stringify(s), snap, 'ปฏิเสธแล้ว state ไม่เปลี่ยน');
    // หมดเวลาหลังเก็บกองทิ้ง: ใช้ใบที่เก็บมาให้ก่อน
    const r2 = makeRoom(2);
    rig(r2, { hands: { p0: ['5H', '6H', 'KD', '9C'], p1: ['AH'] }, discard: ['JC', '4H'] });
    engine.takeDiscard(r2, 'p0', { index: 1, step: step(r2) });
    engine.autoPlayTurn(r2, 'p0');
    eq(gs(r2).turn.playerId, 'p1', 'เล่นแทนจบตาได้');
    assert(gs(r2).melds.some(m => m.cards.some(c => c.card === '4H')), 'เกิดใบที่เก็บมาให้');
    assertConserved(r2, 'auto after take');
})();

// ---------- 9) 3 มือ รวมแต้ม ----------
(function threeHands() {
    const room = makeRoom(3, { bots: 'all', seed: 7 });
    const rng = seeded(99);
    let guard = 0;
    const seenHands = new Set();
    while (gs(room).phase !== 'finished' && guard++ < 2000) {
        const s = gs(room);
        if (s.phase === 'handEnd') {
            throws(() => engine.drawStock(room, s.players[0].playerId, { step: s.step }), /มือนี้จบแล้ว/, 'ช่วงสรุปมือสั่งเล่นไม่ได้');
            engine.nextHand(room, { rng });
            continue;
        }
        seenHands.add(s.hand);
        engine.playBotTurn(room, s.turn.playerId);
    }
    const s = gs(room);
    eq(s.phase, 'finished', 'จบเกม');
    eq(s.handResults.length, 3, 'เล่นครบ 3 มือ');
    eq(seenHands.size, 3, 'เห็นมือ 1–3');
    s.players.forEach(p => {
        eq(p.handScores.length, 3, 'แต้ม 3 มือ');
        eq(p.total, p.handScores.reduce((a, b) => a + b, 0), 'รวม = ผลบวก 3 มือ');
        eq(p.total, s.handResults.reduce((a, h) => a + h.rows.find(r => r.playerId === p.playerId).net, 0), 'ตารางคะแนนตรงกับรวม');
    });
    const st = engine.computeStandings(s);
    assert(st.every((r, i) => i === 0 || st[i - 1].total >= r.total), 'อันดับเรียงตามแต้มรวม');
    eq(JSON.stringify(engine.computeStandings(room)), JSON.stringify(st), 'computeStandings รับ room หรือ state');
    eq(s.winner.playerId, st[0].playerId, 'ผู้ชนะ = อันดับ 1');
    eq(engine.isRanked(s), false, 'มีบอท = ไม่นับสถิติ');
    assert(/^dummy:dummy-test:/.test(s.resultId), 'resultId คงที่');
    eq(engine.resultIdOf(room), s.resultId, 'resultIdOf');
    throws(() => engine.nextHand(room), /จบแล้ว/, 'จบเกมแล้ว nextHand ไม่ได้');
    const cs = engine.buildClientState(room, s.players[0].playerId);
    assert(cs.standings && cs.lastHand && cs.lastHand.rows.length === 3, 'client เห็นอันดับและสรุปมือสุดท้าย');
    // มือ 2 เริ่มที่ที่นั่งถัดไป
    const r2 = makeRoom(2, { seed: 3 });
    engine.debugAction(r2, 'p0', 'endHand');
    engine.nextHand(r2, { rng: seeded(4) });
    eq(gs(r2).turn.playerId, 'p1', 'มือ 2 คนที่สองเริ่ม');
    eq(gs(r2).hand, 2, 'มือ 2');
    assert(gs(r2).players.every(p => p.hand.length === 11 && !p.melded), 'แจกใหม่ ล้างสถานะเกิด');
    assertConserved(r2, 'มือ 2');
})();

// ---------- 10) คนออก ----------
(function leavers() {
    const two = makeRoom(2);
    engine.handlePlayerLeft(two, 'p1');
    eq(gs(two).phase, 'finished', '2 คน คนออก = จบเกม');
    eq(gs(two).finishReason, 'มีคนออก', 'เหตุ มีคนออก');
    eq(gs(two).abandoned, true, 'abandoned');
    eq(engine.isRanked(gs(two)), false, 'ไม่นับสถิติ');
    eq(engine.handlePlayerLeft(two, 'p0'), gs(two), 'จบแล้วออกซ้ำไม่พัง');

    // 3 คน: คนที่ถึงตาออก → เล่นแทนทันที มือเดินต่อ
    const three = makeRoom(3, { seed: 11 });
    engine.handlePlayerLeft(three, 'p0');
    const s = gs(three);
    eq(s.status, 'playing', '3 คน คนออก เกมเดินต่อ');
    assert(s.phase === 'handEnd' || s.turn.playerId === 'p1', 'ตาของคนออกถูกเล่นแทนแล้ว');
    assertConserved(three, 'leaver auto');
    // เล่นต่อจนจบ: ไม่เคยค้างที่ตาของคนออก
    const rng = seeded(5);
    let guard = 0;
    while (gs(three).phase !== 'finished' && guard++ < 2000) {
        const st = gs(three);
        if (st.phase === 'handEnd') { engine.nextHand(three, { rng }); continue; }
        assert(st.turn.playerId !== 'p0', 'ไม่ค้างที่ตาคนออก');
        engine.playBotTurn(three, st.turn.playerId);
        assertConserved(three, 'leaver game');
    }
    eq(gs(three).phase, 'finished', '3 คนมีคนออก เล่นจนจบได้');
    eq(gs(three).standings[2].playerId, 'p0', 'คนออกอยู่ท้ายตาราง');
    eq(engine.isRanked(gs(three)), true, '3 คนจริงมีคนออก ยังนับสถิติ (ไม่ใช่ abandoned)');
    // คนออกที่ไม่ใช่ตาตัวเอง: พอถึงตาก็เล่นแทน
    const four = makeRoom(4, { seed: 12 });
    engine.handlePlayerLeft(four, 'p1');
    engine.drawStock(four, 'p0', { step: step(four) });
    engine.discard(four, 'p0', { cardId: P(four, 'p0').hand[0], step: step(four) });
    assert(gs(four).phase === 'handEnd' || gs(four).turn.playerId === 'p2', 'ข้ามตาคนออกด้วยการเล่นแทน');
    throws(() => engine.drawStock(four, 'p1', { step: step(four) }), /ไม่ได้อยู่ในโต๊ะ/, 'คนออกสั่งเองไม่ได้');
    // เหลือคนเดียว = จบ · คนจริงออกหมด = จบ
    engine.handlePlayerLeft(four, 'p2');
    engine.handlePlayerLeft(four, 'p3');
    eq(gs(four).phase, 'finished', 'เหลือคนเดียว จบเกม');
    eq(gs(four).abandoned, true, 'เหลือคนเดียว = abandoned');
    const bots = makeRoom(3, { bots: true, seed: 13 });
    engine.handlePlayerLeft(bots, 'p0');
    eq(gs(bots).phase, 'finished', 'คนจริงออกหมด จบเกม');
})();

// ---------- 11) /m ----------
(function debug() {
    const room = makeRoom(2, { seed: 21 });
    const s = gs(room);
    eq(engine.isRanked(s), true, 'คนจริง 2 คน นับสถิติ');
    const want = s.stock[10];
    engine.debugAction(room, 'p0', 'setNextStock', { card: want });
    eq(s.stock[0], want, 'ตั้งใบถัดไปในกองจั่ว');
    eq(s.debugUsed, true, '/m ตีตรา debugUsed');
    eq(engine.isRanked(s), false, 'ใช้ /m แล้วไม่นับสถิติ');
    assertConserved(room, 'setNextStock');
    const give = s.stock[5];
    engine.debugAction(room, 'p0', 'giveCard', { target: 'p1', card: give });
    assert(P(room, 'p1').hand.includes(give), 'ให้ไพ่จากกองจั่ว');
    eq(P(room, 'p1').hand.length, 11, 'จำนวนไพ่ในมือเท่าเดิม');
    assertConserved(room, 'giveCard');
    throws(() => engine.debugAction(room, 'p0', 'giveCard', { target: 'p1', card: P(room, 'p0').hand[0] }), /ไม่อยู่ในกองจั่ว/, 'ให้ไพ่ที่ไม่อยู่ในกองจั่วไม่ได้');
    throws(() => engine.debugAction(room, 'p0', 'nope'), /ไม่รู้จัก/, 'คำสั่งแปลก');
    engine.debugAction(room, 'p0', 'knockReady', {});
    eq(P(room, 'p0').hand.length, 3, 'มือพร้อมน็อก (ช่วงจั่ว) = ชุดเกิด 3 ใบ');
    assert(engine.isValidMeld(P(room, 'p0').hand), 'มือเป็นชุดเกิด');
    assertConserved(room, 'knockReady');
    engine.debugAction(room, 'p0', 'botTurn');
    eq(s.phase, 'handEnd', 'บอทเล่นแทนแล้วน็อก');
    eq(s.lastHand.knockerId, 'p0', 'p0 น็อก');
    const before = s.phaseEndsAt;
    const stepBeforeSkip = s.step;
    engine.debugAction(room, 'p0', 'skipTimer');
    assert(s.phaseEndsAt <= Date.now() && s.phaseEndsAt !== before, 'ข้ามเวลา');
    eq(s.step, stepBeforeSkip + 1, 'ข้ามเวลาแล้ว step ขยับ (client เห็นนาฬิกาใหม่)');
    throws(() => engine.debugAction(room, 'p0', 'endHand'), /ระหว่างเล่นมือ/, 'จบมือซ้ำไม่ได้');
    engine.nextHand(room, { rng: seeded(2) });
    engine.drawStock(room, 'p1', { step: step(room) });
    engine.debugAction(room, 'p0', 'knockReady', { target: 'p1' });
    eq(P(room, 'p1').hand.length, 4, 'มือพร้อมน็อก (ช่วงเล่น) = ชุดเกิด + 1');
    assertConserved(room, 'knockReady play');
    const rev = engine.buildAdminReveal(room);
    eq(rev.stock.length, s.stock.length, '/m เห็นลำดับกองจั่ว');
    eq(rev.players.find(p => p.playerId === 'p0').hand.join(), P(room, 'p0').hand.join(), '/m เห็นมือทุกคน');
    assertNoLeak(room, 'หลังใช้ /m');
    engine.debugAction(room, 'p0', 'endHand');
    eq(s.lastHand.reason, 'admin', 'แอดมินจบมือ');
    // ผู้เล่นไม่รู้ว่ามี /m: เหตุจบมือฝั่ง client = กองหมด (lastHand · handResults · fx · ประวัติ)
    const pub = engine.buildClientState(room, 'p1');
    eq(pub.lastHand.reason, 'stock', 'client เห็นจบมือแบบกองหมด');
    assert(!JSON.stringify(pub).includes('admin'), 'client state ไม่มีคำว่า admin');
})();

// ---------- 12) fuzz: บอทล้วนเล่นจนจบ ทุกตาถูกกติกา ไพ่ครบ 52 ไม่หลุด ----------
(function fuzz() {
    let games = 0;
    let turns = 0;
    let knocks = 0;
    let stockOuts = 0;
    let takes = 0;
    let lays = 0;
    let fools = 0;
    for (let seed = 1; seed <= 150; seed += 1) {
        const n = 2 + (seed % 3);
        const room = makeRoom(n, { bots: 'all', seed: seed * 7919 });
        const rng = seeded(seed);
        const pick = seeded(seed + 1000);
        let guard = 0;
        while (gs(room).phase !== 'finished') {
            if (guard++ > 3000) throw new Error('FAIL: เกมค้าง seed ' + seed);
            const s = gs(room);
            if (s.phase === 'handEnd') {
                if (s.lastHand.reason === 'knock') knocks += 1; else stockOuts += 1;
                engine.nextHand(room, { rng });
                assertConserved(room, 'deal seed ' + seed);
                continue;
            }
            const pid = s.turn.playerId;
            const seqBefore = s.fxSeq;
            if (pick(0, 10) === 0) engine.autoPlayTurn(room, pid); else engine.playBotTurn(room, pid);
            turns += 1;
            takes += s.fx.filter(f => f.seq > seqBefore && f.kind === 'take').length;
            fools += s.fx.filter(f => f.seq > seqBefore && f.kind === 'fool').length;
            assertConserved(room, 'fuzz seed ' + seed);
            assertNoLeak(room, 'fuzz seed ' + seed);
            if (pick(0, 400) === 0 && n >= 3 && s.status === 'playing') {
                const victim = s.players.find(p => !p.left && p.playerId !== pid);
                if (victim) engine.handlePlayerLeft(room, victim.playerId);
            }
        }
        const s = gs(room);
        if (s.lastHand && !s.abandoned) { if (s.lastHand.reason === 'knock') knocks += 1; else stockOuts += 1; }
        lays += s.melds.reduce((a, m) => a + m.cards.filter(c => c.by !== m.owner).length, 0);
        assertConserved(room, 'end seed ' + seed);
        assert(s.players.every(p => p.total === p.handScores.reduce((a, b) => a + b, 0)), 'รวมแต้มตรง seed ' + seed);
        games += 1;
    }
    assert(knocks > 0, 'fuzz มีน็อก');
    assert(stockOuts > 0, 'fuzz มีกองจั่วหมด');
    assert(takes > 0, 'fuzz บอทเก็บกองทิ้ง');
    assert(lays > 0, 'fuzz บอทฝากลงกองคนอื่น');
    console.log(`  fuzz: ${games} เกม · ${turns} ตา · น็อก ${knocks} · กองหมด ${stockOuts} · ฝากข้ามกอง ${lays} · เก็บกองทิ้ง ${takes} · โง่ ${fools}`);
})();

// ---------- 13) client state ----------
(function clientShape() {
    const room = makeRoom(3, { seed: 31 });
    const cs = engine.buildClientState(room, 'p0');
    eq(cs.mode, 'dummy', 'mode');
    eq(cs.self.hand.length, 9, 'เห็นมือตัวเอง');
    assert(cs.players.every(p => typeof p.handCount === 'number' && !p.hand), 'คนอื่นเห็นแค่จำนวนไพ่');
    eq(cs.stockCount, gs(room).stock.length, 'เห็นแค่จำนวนกองจั่ว');
    assert(!('stock' in cs), 'ไม่มีลำดับกองจั่ว');
    eq(cs.availableActions.canDraw, true, 'ตาตัวเองจั่วได้');
    eq(engine.buildClientState(room, 'p1').availableActions.canDraw, false, 'ไม่ใช่ตาจั่วไม่ได้');
    eq(cs.discard[0].head, true, 'กองทิ้งบอกหัว');
    assert(cs.cardBack.includes('/assets/games/poker/back'), 'หลังไพ่ชุด poker');
    assert(!JSON.stringify(cs).includes('"_auto"'), 'ไม่มีธงภายใน');
    assertNoLeak(room, 'client shape');
    eq(engine.buildClientState({ gameState: null }, 'p0'), null, 'ไม่มีเกม = null');
})();

// ---------- 14) ประวัติ (แผ่น "ประวัติ"): มีข้อมูลหลังเล่น + ไม่มีข้อมูลที่ผู้เล่นมองไม่เห็นบนโต๊ะ ----------
(function historyPublicOnly() {
    const room = makeRoom(3, { bots: 'all', seed: 11 });
    const rng = seeded(5);
    const seen = new Set();   // ไพ่ที่เคยอยู่บนโต๊ะแบบทุกคนเห็น (กองเกิด/กองทิ้ง)
    let sawHistory = 0;
    let withCards = 0;
    let guard = 0;
    const note = () => {
        const cs = engine.buildClientState(room, 'p0');
        cs.discard.forEach(c => seen.add(c.id));
        cs.melds.forEach(m => m.cards.forEach(c => seen.add(c.id)));
        return cs;
    };
    note();
    while (gs(room).phase !== 'finished' && guard++ < 2000) {
        const s = gs(room);
        if (s.phase === 'handEnd') { engine.nextHand(room, { rng }); seen.clear(); note(); continue; }
        engine.playBotTurn(room, s.turn.playerId);
        const cs = note();
        // ไพ่ที่ยังอยู่ในมือใครสักคนและไม่เคยเปิดเผย ห้ามโผล่ในประวัติ
        const hidden = new Set(gs(room).players.flatMap(p => p.hand).concat(gs(room).stock).filter(id => !seen.has(id)));
        cs.history.forEach(h => {
            assert(['icon', 'text', 'kind', 'by', 'cards', 'at'].every(k => k in h) && Object.keys(h).length === 6, 'history entry shape');
            assert(h.kind !== 'draw', 'ประวัติไม่บันทึกการจั่ว');
            (h.cards || []).forEach(id => {
                assert(seen.has(id), 'ไพ่ในประวัติต้องเคยเปิดบนโต๊ะ ' + id);
                assert(!hidden.has(id), 'ไพ่ในประวัติห้ามเป็นไพ่ลับ ' + id);
            });
            if ((h.cards || []).length) withCards += 1;
        });
        const raw = JSON.stringify(cs.history);
        assert(!/"stock"|"hand"/.test(raw), 'ประวัติไม่มีฟิลด์ stock/hand');
        if (cs.history.length) sawHistory += 1;
    }
    assert(sawHistory > 10, 'ประวัติมีข้อมูลหลังเล่น');
    assert(withCards > 10, 'ประวัติมีไพ่จิ๋ว (เกิด/ฝาก/ทิ้ง/เก็บ)');
    const fin = engine.buildClientState(room, 'p0');
    eq(fin.handResults.length, 3, 'ผลมือก่อนครบสำหรับแผ่นประวัติ');
    assert(fin.handResults.every(h => h.rows.every(r => typeof r.net === 'number' && !('handCards' in r))), 'ผลมือก่อนมีแต่ net');
})();

console.log(`smoke-dummy-engine: ผ่าน ${passed} ข้อ`);

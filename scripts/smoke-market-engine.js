#!/usr/bin/env node
/** ตลาดนัดไม่มีวันหลับ — เครื่องยนต์ เนื้อหา ความแม่นของเวลา การโกง และจังหวะเกม (ไม่เปิดเซิร์ฟเวอร์) */
const assert = require('assert/strict');
const C = require('../public/js/solo/market-core');
const D = require('../public/js/solo/market-defs');
const E = require('../public/js/solo/market-events');
const N = require('../public/js/solo/market-num');
const L = require('../public/js/solo/market-layout');
const R = require('../public/js/solo/market-race');
const A = require('./market-autoplayer');

const MIN = 60000, HOUR = 60 * MIN, DAY = 24 * HOUR, T0 = A.START;
const clone = x => JSON.parse(JSON.stringify(x));
let checks = 0;
const only = process.argv[2];
const test = (name, fn) => { if (only && !name.includes(only)) return; const t = Date.now(); fn(); checks++; console.log(`ok ${name} (${Date.now() - t} ms)`); };
const near = (a, b, tol) => Math.abs(N.log10(a) - N.log10(b)) < tol;
/** ตลาดกลางเกม: แผง n แผง เลเวล lv พนักงานครบ */
function market(opts) {
    const o = Object.assign({ n: 24, lv: 60, grid: 4, loc: 'fair', seed: 'm', staff: true }, opts || {});
    const S = C.create(T0, { seed: o.seed, look: 7 });
    S.locAt = T0 - DAY; S.grid = o.grid; S.loc = o.loc; S.moves = 5; S.fame.lv = 20;
    D.STALL_IDS.slice(0, o.n).forEach(id => { S.stalls[id] = { lv: o.lv, cell: C.freeCell(S), spec: 0 }; });
    if (o.staff) Object.keys(D.STAFF).forEach((id, i) => { S.staff[id] = { xp: 20, mood: 80, at: i < o.n ? D.STALL_IDS[i] : null }; });
    S.cash = N.pow10(40); S.evNext = T0 + 5 * MIN; S.news = [];
    return S;
}

test('content is complete and every reference exists', () => {
    const count = o => Object.keys(o).length;
    assert.equal(count(D.STALLS), 24); assert.equal(count(D.CATS), 5); assert.equal(count(D.STAFF), 24);
    assert.ok(D.RULES.length >= 30); assert.ok(E.EVENT_IDS.length >= 30); assert.ok(count(E.ACHIEVEMENTS) >= 40); assert.equal(D.LOC_IDS.length, 6);
    assert.ok(count(D.CUSTOMERS) >= 24); assert.ok(D.CARD_IDS.length >= 15); assert.ok(count(E.FESTIVALS) >= 8);
    const thai = (s, where) => { assert.ok(typeof s === 'string' && /[ก-๙]/.test(s) && s.trim() === s, where); };
    const sel = s => s === '*' || (s[0] === '#' ? D.STALLS[s.slice(1)] : s[0] === '@' ? D.CATS[s.slice(1)] : D.TAGS[s]);
    const need = (n, where) => {
        if (!n) return;
        if (n.stall) assert.ok(D.STALLS[n.stall], where); if (n.cat) assert.ok(D.CATS[n.cat], where); if (n.tag) assert.ok(D.TAGS[n.tag], where);
        if (n.staff) assert.ok(D.STAFF[n.staff], where); if (n.loc) assert.ok(D.LOCS[n.loc], where); if (n.event) assert.ok(E.EVENTS[n.event], where);
    };
    const names = new Set();
    Object.values(D.STALLS).forEach(s => { thai(s.name, s.id); assert.ok(!names.has(s.name)); names.add(s.name); assert.equal(s.specs.length, 2); s.tags.forEach(t => assert.ok(D.TAGS[t], t)); s.specs.forEach(x => { thai(x.name, s.id); thai(x.text, s.id); if (x.eff.add) assert.ok(D.TAGS[x.eff.add]); if (x.eff.drop) assert.ok(s.tags.includes(x.eff.drop)); }); });
    Object.values(D.STAFF).forEach(s => { thai(s.name, s.id); thai(s.text, s.id); thai(s.needText, s.id); need(s.need, s.id); });
    assert.equal(new Set(Object.values(D.STAFF).map(s => JSON.stringify([s.cat, s.tag, s.self, s.aura, s.all, s.flag]))).size, 24, 'staff abilities are distinct');
    Object.values(D.CUSTOMERS).forEach(s => { thai(s.name, s.id); thai(s.text, s.id); need(s.when, s.id); s.likes.forEach(c => assert.ok(D.CATS[c])); });
    D.RULES.forEach(r => { assert.ok(sel(r.a), r.id); if (r.b) assert.ok(sel(r.b), r.id); thai(r.text, r.id); assert.ok(r.icon); });
    assert.equal(new Set(D.RULES.map(r => r.id)).size, D.RULES.length);
    const keys = ['all', 'flow', 'price', 'cap'].concat(Object.keys(D.CATS));
    const goals = new Set(Object.values(D.STAFF).filter(s => s.need.event).map(s => s.need.event));
    Object.values(E.EVENTS).forEach(e => {
        thai(e.title, e.id); thai(e.text, e.id); need(e.need, e.id); if (e.loc) assert.ok(D.LOCS[e.loc]); if (e.cust) assert.ok(D.CUSTOMERS[e.cust]);
        assert.ok(e.choices.length >= 2 && e.choices.length <= 3, e.id);
        assert.ok(e.choices.some(c => !c.cost && !c.need && !c.once), e.id + ' always has a free choice');
        e.choices.forEach(c => { thai(c.t, e.id); thai(c.say, e.id); need(c.need, e.id); if (c.p) { thai(c.sayAlt, e.id); assert.ok(c.alt.length); } if (c.once) { assert.ok(D.STAFF[c.once], e.id); goals.delete(e.id); } c.fx.concat(c.alt || []).forEach(f => { if (f.buff) assert.ok(keys.includes(f.buff[0]) || D.TAGS[f.buff[0].replace('tag.', '')], e.id); }); });
    });
    assert.equal(goals.size, 0, 'every event-recruited person can be recruited');
    Object.values(E.ACHIEVEMENTS).forEach(a => { thai(a.name, a.stat); thai(a.text, a.stat); });
});

test('big numbers stay finite and read naturally', () => {
    assert.equal(N.format(N.of(0)), '0'); assert.equal(N.format(N.of(12345)), '12,345'); assert.equal(N.format(N.of(1.5e5)), '1.5 แสน'); assert.equal(N.format(N.of(2.34e6)), '2.34 ล้าน');
    assert.equal(N.format(N.of(5e12)), '5 ล้าน²'); assert.equal(N.format(N.of(9.9e11)), '990 พันล้าน'); assert.equal(N.format([1, 15]), '1 พันล้าน²'); assert.equal(N.format([1.23, 19]), '12.3 ล้าน³'); assert.equal(N.format([5, 72]), '5 ล้าน¹²'); assert.equal(N.unitWords(3), 'ล้านล้านล้าน'); assert.match(N.format(N.pow10(3000)), /^1/);
    assert.deepEqual(N.sub(N.of(5), N.of(7)), [0, 0]); assert.equal(N.cmp(N.pow10(400), N.pow10(399)) > 0, true);
    let x = N.pow10(8999.5); for (let i = 0; i < 50; i++) x = N.mul(x, x); assert.ok(N.valid(x)); assert.ok(x[1] <= N.MAX_E);
    for (const bad of [NaN, Infinity, -5, undefined]) assert.ok(N.valid(N.of(bad)), String(bad));
    assert.ok(N.valid(N.add(N.pow10(N.MAX_E), N.pow10(N.MAX_E))));
    for (const v of [1, 9.999999, 1e15, 123456]) assert.ok(Math.abs(N.toNumber(N.of(v)) / v - 1) < 1e-12);
});

test('12 h in one call equals thousands of small steps (relative tolerance 1e-9)', () => {
    for (const loc of D.LOC_IDS) for (const awake of [false, true]) {
        const a = market({ loc, seed: loc }), b = clone(a);
        for (const S of [a, b]) { S.seen = awake ? T0 + 11 * HOUR : T0; S.buffs = [{ k: 'all', m: 2, until: T0 + 47 * MIN + 13, src: 'x' }, { k: 'tag.smoky', m: 1.5, until: T0 + 5 * HOUR + 1, src: 'y' }]; }
        C.advance(a, T0 + 12 * HOUR);
        let t = T0, i = 0; while (t < T0 + 12 * HOUR) { t = Math.min(T0 + 12 * HOUR, t + 1 + ((i++ * 7919) % 41000)); C.advance(b, t); }
        for (const k of ['cash', 'till', 'life', 'total']) assert.ok(a[k][0] === 0 ? b[k][0] === 0 : near(a[k], b[k], 1e-9), loc + ' ' + k);
        assert.ok(Math.abs(a.st.served / b.st.served - 1) < 1e-9); assert.deepEqual(a.staff, b.staff); assert.deepEqual(a.ev, b.ev); assert.deepEqual(a.ach, b.ach); assert.deepEqual(a.cust, b.cust); assert.equal(a.tillMs, b.tillMs); assert.deepEqual(a.orders, b.orders); assert.deepEqual(a.fame, b.fame);
    }
});

test('12 h away costs well under 20 ms, a year away stays bounded', () => {
    const S = market(), raw = JSON.stringify(S), runs = [];
    for (let i = 0; i < 40; i++) { const x = JSON.parse(raw), t = process.hrtime.bigint(); C.advance(x, T0 + 12 * HOUR); runs.push(Number(process.hrtime.bigint() - t) / 1e6); }
    runs.sort((a, b) => a - b); console.log(`   median ${runs[20].toFixed(2)} ms, worst ${runs[39].toFixed(2)} ms, save ${raw.length} bytes`);
    assert.ok(runs[20] < 20); assert.ok(raw.length < 12000);
    const y = JSON.parse(raw), t = Date.now(); C.advance(y, T0 + 400 * DAY); const took = Date.now() - t; console.log(`   400 days away: ${took} ms`); assert.ok(took < 60); assert.equal(y.t, T0 + 400 * DAY); assert.ok(N.valid(y.till));
});

test('time only moves forward and the same inputs give the same market', () => {
    const S = market(); C.advance(S, T0 + HOUR); const before = JSON.stringify(S); C.advance(S, T0); C.advance(S, NaN); C.advance(S, undefined); assert.equal(JSON.stringify(S), before);
    const play = () => { const r = A.simulate({ who: 'casual', days: 2 }); delete r.S._choices; return JSON.stringify(r.S); }; assert.equal(play(), play());
});

test('being away never takes anything: storage caps, nothing is lost', () => {
    const S = market({ n: 12, grid: 0 }); S.fame.lv = 1; S.skills = {}; const lv = clone(S.stalls), cash = S.cash.slice();
    C.advance(S, T0 + 10 * DAY); assert.deepEqual(S.stalls, lv); assert.ok(N.gte(S.cash, cash)); assert.ok(S.till[0] > 0); assert.equal(S.tillMs, C.tillCap(S)); assert.ok(C.tillCap(S) <= 12 * HOUR);
    const list = C.returnChoices(S); assert.equal(list.length, 3); assert.ok(list.includes('cash'));
    const got = clone(S), till = S.till.slice(), r = C.apply(got, { a: 'collect', c: 'cash' }); assert.ok(r.ok); assert.ok(N.gte(got.cash, N.add(S.cash, till))); assert.equal(got.away, null); assert.equal(C.apply(got, { a: 'collect', c: 'cash' }).code, 'none');
    for (const c of list) { const x = clone(S); assert.ok(C.apply(x, { a: 'collect', c }).ok); if (c === 'crowd') assert.ok(C.rates(x, x.t, 'on').total > C.rates(S, S.t, 'on').total * 1.9); }
    const z = clone(S); C.touch(z, z.t); C.advance(z, z.t + MIN); assert.ok(N.gte(z.till, till), 'till waits while playing');
    const base = market(); base.fame.lv = 1; assert.equal(C.tillCap(base), 2 * HOUR + D.STAFF.pim.all.offcap * MIN * ((.55 + .065 * 4) * (.65 + .45 * .8)) );
});

test('every layout rule can fire, helps or hurts, and free rearranging matters', () => {
    const seen = new Set();
    D.RULES.forEach(r => {
        const hits = [];
        const ids = r.kind === 'pair' ? D.STALL_IDS.filter(x => L.matches(L.variant(x, 0), r.a)).flatMap(x => D.STALL_IDS.filter(y => y !== x && L.matches(L.variant(y, 0), r.b)).map(y => [x, y])) : [];
        ids.slice(0, 3).forEach(([x, y]) => { const e = L.evaluate([{ id: x, spec: 0, cell: 6 }, { id: y, spec: 0, cell: 7 }], D.GRID[4]); hits.push(...e.at[x].hits); });
        if (r.kind === 'zone') { const S = market({ staff: false }); for (let i = 0; i < 24; i++) { const o = Object.values(S.stalls); o.forEach((s, j) => { s.cell = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 25, 26, 27, 28][(j * 5 + i) % 24]; }); Object.values(C.layoutOf(S, C.bag(S)).at).forEach(a => hits.push(...a.hits)); } }
        if (hits.some(h => h.rule === r.id)) seen.add(r.id);
    });
    assert.deepEqual(D.RULES.map(r => r.id).filter(id => !seen.has(id)), []);
    const bad = D.RULES.filter(r => L.isBad(r.to)).length; assert.ok(bad >= 10 && bad <= D.RULES.length - 15, 'nuisances and bonuses: ' + bad);
    const S = market({ n: 16, staff: false }); const before = C.rates(S, S.t, 'base').total; A.improveLayout(S); const ratio = C.rates(S, S.t, 'base').total / before; console.log('   best layout / shop order = x' + ratio.toFixed(2)); assert.ok(ratio > 1.4);
});

test('every specialisation, person, skill, card and location changes the market', () => {
    D.STALL_IDS.forEach(id => [1, 2].forEach(k => { const S = market(), a = C.rates(S, S.t, 'base').stalls[id].inc; assert.ok(C.apply(S, { a: 'spec', s: id, k }).ok); assert.ok(C.rates(S, S.t, 'base').stalls[id].inc > a * 1.05, id + k); }));
    Object.keys(D.STAFF).forEach(id => {
        const S = market({ staff: false }); S.staff[id] = { xp: 20, mood: 80, at: null };
        const snap = x => JSON.stringify([C.rates(x, x.t, 'base').total, C.bag(x), D.STAFF[id].flag === 'mentor' || D.STAFF[id].flag === 'shelter' ? x.staff[id].at : 0]); const a = snap(S);
        assert.ok(C.apply(S, { a: 'staff', st: id, s: 'massage' }).ok); assert.notEqual(snap(S), a, id);
    });
    const rail = market({ loc: 'rail', staff: false }); const onTrack = C.placedIds(rail).find(id => rail.stalls[id].cell === 6); const train = Math.ceil(T0 / (30 * MIN)) * 30 * MIN + MIN;
    assert.equal(C.rates(rail, train, 'base').stalls[onTrack].inc, 0); rail.staff.chod = { xp: 20, mood: 80, at: onTrack }; assert.ok(C.rates(rail, train, 'base').stalls[onTrack].inc > 0, 'shelter keeps the stall open');
    Object.keys(D.SKILLS).forEach(id => { const S = market(); S.fame.lv = 60; const a = JSON.stringify(C.bag(S)); S.skills[id] = 1; assert.notEqual(JSON.stringify(C.bag(S)), a, id); });
    D.CARD_IDS.forEach(id => { const S = market(); const a = JSON.stringify([C.bag(S), C.costOf(S, 'meatball', 1, 1)]); S.cards[id] = 1; S.deck = [id]; assert.notEqual(JSON.stringify([C.bag(S), C.costOf(S, 'meatball', 1, 1)]), a, id); });
    const marks = D.LOC_IDS.map(loc => { const S = market({ loc }), v = []; for (let h = 0; h < 24; h++) v.push(Math.round(Math.log(C.rates(S, T0 + h * HOUR + 7 * MIN, 'base').total) * 1000)); return v.join(); }); assert.equal(new Set(marks).size, 6);
    for (const loc of ['rail', 'float', 'roof', 'beach', 'air']) { const S = market({ loc, staff: false }), states = new Set(); for (let t = T0; t < T0 + DAY; t += 2 * MIN) states.add(C.scene(S, t).state); assert.ok(states.size >= 2, loc); }
});

test('events: every choice does something and none is always the wrong one', () => {
    const snaps = []; for (const skills of ['active', 'premium', 'offline']) A.simulate({ who: 'casual', days: 5, seed: skills, policy: { skills }, onVisit(S) { if (Object.keys(S.stalls).length >= 6) snaps.push(clone(S)); } });
    const use = snaps.filter((x, i) => i % 2 === 0), never = []; assert.ok(use.length >= 20);
    E.EVENT_IDS.forEach(id => {
        const ev = E.EVENTS[id], win = ev.choices.map(() => 0);
        use.forEach(S => { S.buffs = []; [true, false].forEach(on => Object.values(A.LENSES).forEach(lens => { const v = ev.choices.map((ch, c) => [ch, c]).filter(([ch]) => !ch.once && C.choiceNeed(S, ch.need)).map(([ch, c]) => [A.choiceValue(S, ch, on, lens), c]).sort((a, b) => b[0] - a[0]); win[v[0][1]]++; })); });
        ev.choices.forEach((ch, c) => { if (!ch.once && !win[c]) never.push(id + ':' + c); });
        ev.choices.forEach((ch, c) => {
            const S = market({ seed: id + c }); S.ev = { id, at: T0, until: T0 + HOUR, n: 3 }; if (ch.once) delete S.staff[ch.once]; const before = clone(S), r = C.apply(S, { a: 'event', n: 3, c });
            assert.ok(r.ok, `${id}:${c} ${r.code}`); assert.ok(r.got.length && r.say, id); assert.equal(S.ev, null);
            const ch2 = ['cash', 'tix', 'buffs', 'staff', 'stalls', 'fame', 'proj'].filter(k => JSON.stringify(S[k]) !== JSON.stringify(before[k])); assert.ok(ch2.length >= 2, `${id}:${c} changes ${ch2}`);
        });
    });
    console.log('   choices that never win in any sampled market: ' + (never.join(', ') || 'none')); assert.ok(never.length <= 3, never.join());
    const S = market(); S.ev = { id: 'rain', at: T0, until: T0 + HOUR, n: 1 }; const cash = S.cash.slice(); C.advance(S, T0 + 2 * HOUR); assert.ok(N.gte(S.cash, cash)); // ไม่ตอบก็ไม่เสียอะไร
    const trick = market(); C.advance(trick, T0 + 20 * MIN); const fair = C.priceOf(trick, 8, trick.t); C.placedIds(trick).forEach(id => C.apply(trick, { a: 'place', s: id, cell: -1 })); assert.ok(N.ratio(C.priceOf(trick, 8, trick.t), fair) > .9, 'stashing stalls does not make choices cheaper');
    const client = market(); client.seed = null; client.evNext = null; C.advance(client, T0 + 5 * HOUR); assert.equal(client.ev, null, 'a client without the seed never invents events');
});

test('orders, project, weekly reset and festivals follow the Thai calendar', () => {
    assert.equal(C.weekOf(Date.UTC(2027, 0, 17, 16, 59)), '2027-01-11'); assert.equal(C.weekOf(Date.UTC(2027, 0, 17, 17, 0)), '2027-01-18');
    assert.equal(E.festivalOn('2027-04-13').id, 'songkran'); assert.equal(E.festivalOn('2027-11-13').id, 'loykrathong'); assert.equal(E.festivalOn('2028-01-01').id, 'newyear'); assert.equal(E.festivalOn('2027-12-30').id, 'newyear'); assert.equal(E.festivalOn('2027-04-02').id, 'holiday'); assert.equal(E.festivalOn('2027-07-07'), null);
    const day = market({ staff: false }); assert.ok(C.rates(day, Date.UTC(2027, 3, 13, 12), 'base').stalls.thaitea.inc > C.rates(day, Date.UTC(2027, 5, 15, 12), 'base').stalls.thaitea.inc * 1.2);
    const S = market(); C.dealOrders(S); assert.equal(S.orders.length, 3); assert.equal(new Set(S.orders.map(o => o.id)).size, 3); assert.equal(C.apply(S, { a: 'order', i: 0 }).code, S.orders[0].done ? undefined : 'need');
    S.orders.forEach(o => { o.done = 1; }); const tix = S.tix, r = C.apply(S, { a: 'order', i: 0 }); assert.ok(r.ok); assert.equal(r.tix, 2); assert.ok(S.tix >= tix + 2); assert.equal(C.apply(S, { a: 'order', i: 0 }).code, 'done');
    C.advance(S, T0 + DAY); assert.ok(S.st.orders >= 3, 'finished orders pay themselves at midnight'); assert.equal(S.orders.filter(o => o.got).length, 0);
    C.addProject(S, 200); assert.equal(S.proj.got, 3); assert.equal(S.plaques, 1); C.advance(S, T0 + 7 * DAY); assert.equal(S.proj.pts, 0); assert.equal(S.plaques, 1);
});

test('moving keeps what should be kept and the goal moves with you', () => {
    const S = market({ n: 10 }); S.moves = 0; S.loc = 'fair'; const offer = C.cardOffer(S); assert.equal(offer.length, 3);
    assert.equal(C.apply(S, { a: 'move', loc: 'rail', card: offer[0] }).code, 'life'); S.life = N.pow10(C.moveNeed(S) + .1);
    assert.equal(C.apply(S, { a: 'move', loc: 'air', card: offer[0] }).code, 'bad'); assert.equal(C.apply(S, { a: 'move', loc: 'rail', card: 'nope' }).code, 'bad');
    const fame = S.fame.lv, staff = Object.keys(S.staff).length, need = C.moveNeed(S); assert.ok(C.apply(S, { a: 'move', loc: 'rail', card: offer[1] }).ok);
    assert.deepEqual(S.stalls, {}); assert.equal(S.loc, 'rail'); assert.ok(S.rep > 4); assert.ok(S.fame.lv >= fame); assert.equal(Object.keys(S.staff).length, staff); assert.deepEqual(S.deck, [offer[1]]); assert.ok(C.moveNeed(S) > need); assert.ok(C.apply(S, { a: 'buy', s: 'meatball', n: 1 }).ok, 'never stuck after a move');
});

test('forged, hostile and extreme input never breaks the save', () => {
    const evil = [null, undefined, 5, 'x', [], {}, { a: '__proto__' }, { a: 'constructor' }, { a: 'toString' }, { a: 'buy' }, { a: 'buy', s: '__proto__', n: 1 }, { a: 'buy', s: 'constructor' }, { a: 'buy', s: 'meatball', n: -5 }, { a: 'buy', s: 'meatball', n: 1.5 }, { a: 'buy', s: 'meatball', n: 1e9 }, { a: 'buy', s: 'meatball', n: NaN }, { a: 'buy', s: 'meatball', n: '10' }, { a: 'place', s: 'meatball', cell: 999 }, { a: 'place', s: 'meatball', cell: '1' }, { a: 'place', s: 'meatball', cell: -2 }, { a: 'layout', map: { meatball: 1, thaitea: 1 } }, { a: 'layout', map: { __proto__: 1 } }, { a: 'layout', map: [] }, { a: 'layout', map: { meatball: {} } }, { a: 'staff', st: '__proto__', s: 'meatball' }, { a: 'staff', st: 'jaew', s: 'zzz' }, { a: 'staff', st: 'jaew' }, { a: 'spec', s: 'meatball', k: 3 }, { a: 'skill', id: 'hasOwnProperty' }, { a: 'event', n: 0, c: 9 }, { a: 'event', n: '0', c: 0 }, { a: 'collect', c: 'all' }, { a: 'tap', n: 1e6 }, { a: 'tap', n: -1 }, { a: 'order', i: -1 }, { a: 'order', i: 7 }, { a: 'use', k: 'constructor' }, { a: 'move', loc: '__proto__', card: 'lights' }, { a: 'deck', ids: ['lights', 'lights'] }, { a: 'deck', ids: 'lights' }, { a: 'deck', ids: [{}] }, { a: 'read', n: 1e9 }, { a: 'flag', k: '__proto__' }, { a: 'flag', k: 'x'.repeat(99) }, { a: 'race', op: 'buy', s: '__proto__' }, { a: 'race', op: 'open', cash: 1e9 }, { a: 'race', op: 'place', s: 'x', cell: {} }, { a: 'race', op: 'staff', st: 'constructor', s: null }, { a: 'cash', n: 1e9 }, { a: 'treat', st: {} }, { a: 'buy', s: { toString: null } }];
    const S = market({ n: 5, grid: 0, staff: false }); S.staff.jaew = { xp: 0, mood: 80, at: null }; S.ev = null; S.evNext = Infinity;
    const before = JSON.stringify(S); evil.forEach(a => { const r = C.apply(S, a); assert.equal(r.ok, false, JSON.stringify(a)); assert.match(r.error, /[ก-๙]/); }); assert.equal(JSON.stringify(S), before, 'refused actions change nothing'); assert.equal({}.lv, undefined);
    const rng = (() => { let x = 1; return () => (x = (x * 48271) % 2147483647) / 2147483647; })(), any = [0, 1, 2, -1, 5, 1e308, NaN, null, 'max', 'meatball', 'thaitea', 'jaew', 'shout', 'cash', 'energy', 'event', 'rail', 'buy', 'open', [], {}, true];
    const F = market({ n: 8, grid: 1 }); for (let i = 0; i < 6000; i++) { const a = { a: C.ACTION_NAMES[Math.floor(rng() * C.ACTION_NAMES.length)] }; for (const k of ['s', 'n', 'cell', 'st', 'k', 'id', 'c', 'i', 'op', 'loc', 'card']) if (rng() < .6) a[k] = any[Math.floor(rng() * any.length)]; C.apply(F, a, F.t + Math.floor(rng() * 60000)); }
    for (const k of ['cash', 'life', 'total', 'till']) assert.ok(N.valid(F[k]), k); assert.ok(!/null|NaN|Infinity/.test(JSON.stringify([F.cash, F.st, F.fame, F.tix, F.stalls, F.energy]))); assert.ok(F.tix >= 0); assert.ok(!C.load(clone(F), F.t).error); assert.ok(JSON.stringify(F).length < 14000);
    const B = market(); B.cash = N.pow10(8999); assert.ok(C.apply(B, { a: 'buy', s: 'meatball', n: 'max' }).ok); assert.equal(B.stalls.meatball.lv, D.MAX_LEVEL); assert.equal(C.apply(B, { a: 'buy', s: 'meatball', n: 1 }).code, 'max'); D.STALL_IDS.forEach(id => C.apply(B, { a: 'buy', s: id, n: 'max' })); B.rep = 1e200; C.advance(B, T0 + 12 * HOUR); assert.ok(Number.isFinite(C.rates(B, B.t, 'on').total)); assert.ok(N.valid(B.till) && N.valid(B.cash));
    const P = market({ n: 1, lv: 1 }); for (const [lv, n] of [[0, 1], [1, 10], [99, 1000]]) { let sum = N.of(0); for (let i = 0; i < n; i++) sum = N.add(sum, C.costOf(P, 'padthai', lv + i, 1)); assert.ok(near(sum, C.costOf(P, 'padthai', lv, n), 1e-9)); }
    P.cash = C.costOf(P, 'meatball', 1, 7); assert.ok([6, 7].includes(C.maxBuy(P, 'meatball')));
});

test('taps are limited by energy, not by how fast a client claims to tap', () => {
    const S = market(), G = C.bag(S); S.energy = { v: C.energyMax(G), at: S.t }; let n = 0; for (let i = 0; i < 50; i++) { const r = C.apply(S, { a: 'tap', n: 100 }); if (r.ok) n += r.n; } assert.ok(n <= C.energyMax(G)); assert.equal(C.apply(S, { a: 'tap', n: 1 }).code, 'energy');
    assert.ok(S.hype === C.HYPE_FULL); assert.ok(C.apply(S, { a: 'golden' }).ok); assert.equal(C.apply(S, { a: 'golden' }).code, 'hype');
});

test('saves load, migrate and refuse what they do not understand', () => {
    const S = market(); const a = C.load(clone(S), T0); assert.ok(!a.error); assert.deepEqual(a.S, clone(S));
    const old = clone(S); delete old.plaques; delete old.flags; delete old.race; old.stalls.ghost = { lv: 9, cell: 0, spec: 0 }; old.staff.ghost = { xp: 1 }; old.stalls.meatball.cell = 77; const b = C.load(old, T0).S; assert.equal(b.plaques, 0); assert.ok(b.race.week); assert.ok(!b.stalls.ghost && !b.staff.ghost); assert.equal(b.stalls.meatball.cell, -1);
    const up = C.load(clone(S), T0, { version: 3, migrations: { 1: s => { s.coins2 = s.cash; return s; }, 2: s => { s.tix += 5; return s; } } }); assert.equal(up.S.v, 3); assert.equal(up.S.tix, S.tix + 5); assert.ok(up.S.coins2);
    assert.equal(C.load(Object.assign(clone(S), { v: 99 }), T0).error, 'newer'); assert.equal(C.load(Object.assign(clone(S), { cash: 'lots' }), T0).error, 'broken'); assert.equal(C.load(null, T0).error, 'broken'); assert.equal(C.view(S).seed, null);
});

function raceRun(week, smart) {
    const set = R.setup(week), race = R.fresh(week);
    if (smart) race.staff = {};
    for (let night = 0; night < R.NIGHTS; night++) {
        for (let guard = 0; guard < 200; guard++) {
            const opts = set.stalls.map(id => ({ id, c: R.cost(set, id, race.stalls[id] ? race.stalls[id].lv : 0) })).filter(x => x.c <= race.cash && (!race.stalls[x.id] || race.stalls[x.id].lv < R.MAX_LV));
            if (!opts.length) break;
            let pick = opts.sort((a, b) => a.c - b.c)[0];
            if (smart) {
                const left = R.NIGHTS - night, now = R.income(race, set, night).total, gain = opts.map(x => { const q = clone(race); R.apply(q, { op: 'buy', s: x.id, n: 1 }, 6); let v = 0; for (let k = night; k < Math.min(R.NIGHTS, night + 3); k++) v += R.income(q, set, k).total - R.income(race, set, k).total; return { x, v: v / Math.min(3, left) * left - x.c, r: (v / Math.min(3, left) * left) / x.c }; }).filter(g => g.v > 0 || !now).sort((a, b) => b.r - a.r);
                if (!gain.length) break; pick = gain[0].x;
            }
            assert.ok(R.apply(race, { op: 'buy', s: pick.id, n: 1 }, 6).ok);
        }
        if (smart) {
            const val = () => R.income(race, set, night).total; let best = val();
            for (const id of Object.keys(race.stalls)) for (let r = 0; r < 4; r++) for (let c = 0; c < 3; c++) { const from = race.stalls[id].cell, cell = r * 5 + c; if (from === cell) continue; R.apply(race, { op: 'place', s: id, cell }, 6); const v = val(); if (v > best) best = v; else R.apply(race, { op: 'place', s: id, cell: from }, 6); }
            for (const st of set.staff) { let top = null; for (const id of Object.keys(race.stalls)) { const q = clone(race); R.apply(q, { op: 'staff', st, s: id }, 6); const v = R.income(q, set, night).total; if (!top || v > top[0]) top = [v, id]; } if (top) R.apply(race, { op: 'staff', st, s: top[1] }, 6); }
        }
        assert.ok(R.apply(race, { op: 'open' }, 6).ok);
    }
    return race;
}
test('weekly race: same start for everyone, no waiting advantage, skill decides', () => {
    const week = '2027-01-18', ratios = []; assert.deepEqual(R.setup(week), clone(R.setup(week))); assert.equal(R.openNights(0), 2); assert.equal(R.openNights(6), 14);
    const poor = market(), rich = market({ n: 3, grid: 0 }); poor.race = R.fresh(C.weekOf(T0)); rich.race = R.fresh(C.weekOf(T0)); rich.cash = N.pow10(300); const s = R.setup(rich.race.week).stalls[0];
    for (const S of [poor, rich]) { assert.ok(C.apply(S, { a: 'race', op: 'buy', s, n: 2 }).ok); assert.ok(C.apply(S, { a: 'race', op: 'open' }).ok); C.apply(S, { a: 'race', op: 'open' }); assert.equal(C.apply(S, { a: 'race', op: 'open' }).code, 'race_wait'); } assert.equal(poor.race.value, rich.race.value, 'main progress does not help');
    for (let i = 0; i < 12; i++) { const w = new Date(T0 + i * 7 * DAY).toISOString().slice(0, 10), a = raceRun(w, true), b = raceRun(w, false); ratios.push(a.value / b.value); assert.ok(Number.isSafeInteger(a.value)); }
    console.log('   thoughtful / mindless per week: ' + ratios.map(x => x.toFixed(2)).join(' ')); assert.ok(ratios.every(x => x > 1.15));
    C.advance(poor, T0 + 7 * DAY); assert.equal(poor.race.night, 0); assert.equal(poor.raceLast.night, 2);
});

test('fix: a client built from the wire save never invents events or outcomes', () => {
    const S = market(); S.ev = null; S.evNext = T0 + 5 * MIN; const wire = clone(Object.assign(C.view(S), { evNext: null })); assert.ok('seed' in wire && wire.seed === null, 'the wire says the seed is hidden');
    for (const make of [x => x, x => C.load(x, T0).S, x => { delete x.seed; return x; }]) {
        const c = make(clone(wire)); C.advance(c, T0 + 1000); C.apply(c, { a: 'tap', n: 1 }); C.advance(c, T0 + 13 * HOUR); C.apply(c, { a: 'use', k: 'event' }); C.advance(c, c.t + HOUR); assert.equal(c.ev, null);
        c.ev = { id: 'gamble', at: c.t, until: c.t + HOUR, n: 4 }; const before = JSON.stringify([c.tix, c.buffs]), r = C.apply(c, { a: 'event', n: 4, c: 0 }); assert.ok(r.ok && r.pending, 'a risky choice waits for the server'); assert.equal(JSON.stringify([c.tix, c.buffs]), before);
    }
});

test('fix: buffs do not stack past the strongest, short breaks and tickets cannot be farmed', () => {
    const S = market(), base = C.rates(S, S.t, 'on').total; [2, 1.5, 1.9, 3].forEach((m, i) => S.buffs.push({ k: 'all', m, until: T0 + HOUR, src: 'e' + i })); assert.ok(Math.abs(C.rates(S, S.t, 'on').total / base - 3) < 1e-9, 'strongest bonus only');
    S.buffs.push({ k: 'all', m: .5, until: T0 + HOUR, src: 'x' }, { k: 'all', m: .8, until: T0 + HOUR, src: 'y' }); assert.ok(Math.abs(C.rates(S, S.t, 'on').total / base - 1.5) < 1e-9, 'and the strongest penalty');
    for (const [min, tix] of [[7, false], [29, false], [33, true]]) { let any = false; for (let i = 0; i < 12; i++) { const x = market(); x.st.collects = i; x.seen = T0; C.advance(x, T0 + min * MIN + C.ONLINE_MS); any = any || C.returnChoices(x).includes('tix'); } assert.equal(any, tix, min + ' min'); }
    const u = market(); u.tix = 50; u.ev = null; u.evNext = T0 + 9 * HOUR; assert.ok(C.apply(u, { a: 'use', k: 'event' }).ok); assert.ok(u.ev); C.apply(u, { a: 'event', n: u.ev.n, c: 0 }); u.ev = null; u.evNext = T0 + 9 * HOUR; assert.equal(C.apply(u, { a: 'use', k: 'event' }).code, 'wait'); C.advance(u, u.t + 31 * MIN); u.ev = null; u.evNext = T0 + 9 * HOUR; assert.ok(C.apply(u, { a: 'use', k: 'event' }).ok);
});

test('fix: stored stalls, full grids and refusal words', () => {
    const S = market({ n: 6, staff: false }); S.staff.moo = { xp: 20, mood: 80, at: 'tee' }; C.settle(S, S.t); C.settle(S, S.t); const flow = C.bag(S).flow; C.apply(S, { a: 'place', s: 'tee', cell: -1 }); assert.ok(C.bag(S).flow < flow, 'nobody works in storage'); assert.equal(C.measure(S, 'working'), 0);
    const F = market({ n: 12, grid: 0, staff: false }), cash = F.cash.slice(); assert.equal(C.apply(F, { a: 'buy', s: D.STALL_IDS[12], n: 1 }).code, 'full'); assert.deepEqual(F.cash, cash); assert.ok(!F.stalls[D.STALL_IDS[12]]);
    const g = market(); g.hype = 0; assert.match(C.apply(g, { a: 'golden' }).error, /เสียงเชียร์ยังไม่เต็ม/); C.dealOrders(g); g.orders.forEach(o => { o.done = 0; o.n = 1e9; }); assert.ok(C.apply(g, { a: 'reroll', i: 0 }).ok); assert.match(C.apply(g, { a: 'reroll', i: 1 }).error, /วันนี้เปลี่ยนใบไปแล้ว/); assert.ok(C.apply(g, { a: 'donate' }).ok); assert.match(C.apply(g, { a: 'donate' }).error, /วันนี้ช่วยไปแล้ว/);
});

test('weekly taste, twist, afterglow, duos, location stars and returning friends', () => {
    // รสนิยม: ถูก x1.5 ผิด x0.7 เปลี่ยนทุกสัปดาห์
    const S = market({ staff: false }), id = 'meatball', bare = k => { S.stalls[id].spec = k; const x = C.rates(S, S.t, 'base').stalls[id]; return x.p; }, right = C.rightSpec(S, id);
    const eff = k => 1 + (D.STALLS[id].specs[k - 1].eff.p || 0); assert.ok(Math.abs((bare(right) / eff(right)) / (bare(3 - right) / eff(3 - right)) - D.TASTE_RIGHT / D.TASTE_WRONG) < .01);
    D.STALL_IDS.forEach(x => assert.deepEqual(D.STALLS[x].specs.map(q => q.kind).sort(), ['premium', 'quick'])); const weeks = new Set(); for (let w = 0; w < 10; w++) weeks.add(JSON.stringify(C.taste('fair', T0 + w * 7 * DAY))); assert.ok(weeks.size > 6); assert.deepEqual(C.taste('fair', T0), C.taste('fair', T0 + 6 * DAY));
    const twists = new Set(); for (let w = 0; w < 40; w++) twists.add(C.twist(S, T0 + w * 7 * DAY).id); assert.ok(twists.size >= 8); const young = market(); young.fame.lv = 1; assert.equal(C.twist(young, T0), null);
    const marks = new Set(); for (let w = 0; w < 40; w++) { const x = market({ staff: false }); x.t = T0 + w * 7 * DAY; x.fame.lv = 20; const a = C.rates(x, x.t, 'base').total, c = C.costOf(x, 'tee', 5, 1); x.fame.lv = 1; if (a !== C.rates(x, x.t, 'base').total || N.cmp(c, C.costOf(x, 'tee', 5, 1))) marks.add(C.twist(Object.assign(x, { fame: { lv: 20 } }), x.t).id); } assert.equal(marks.size, twists.size, 'every twist changes the market');
    // นาทีทองทิ้งความคึกคักไว้ แม้ปิดเกม
    const g = market(); g.hype = C.HYPE_FULL; C.apply(g, { a: 'golden' }); assert.ok(Math.abs(C.rates(g, T0 + 2 * MIN, 'off').total / C.rates(Object.assign({}, g, { buffs: [] }), T0 + 2 * MIN, 'off').total - C.GLOW) < 1e-6); C.advance(g, T0 + C.GLOW_MS + MIN); assert.ok(!C.buffsNow(g, g.t).glow);
    // คู่หู: ติดกันเท่านั้น ทุกคู่มีผลที่เห็นได้ ทุกคนมีคู่เดียว
    assert.equal(D.DUO_IDS.length, 12); assert.equal(new Set(D.DUO_IDS.flatMap(x => D.DUOS[x].who)).size, 24);
    D.DUO_IDS.forEach(x => {
        const d = D.DUOS[x], M = market({ staff: false, loc: 'rail' }); assert.ok(/[ก-๙]/.test(d.name + d.text) && d.icon); d.who.forEach((p, i) => { M.staff[p] = { xp: 20, mood: 80, at: C.placedIds(M).find(q => M.stalls[q].cell === (i ? 14 : 6)) }; }); assert.deepEqual(C.duosOn(M), []);
        const snap = () => { const G = C.bag(M), r = C.rates(M, M.t, 'base'); return JSON.stringify([G.tap, G.event, G.off, G.offcap, G.xp, G.flow, G.price, G.bad, Object.values(r.stalls).map(q => [q.d, q.k, q.p].map(z => z.toFixed(6)))]); };
        M.staff[d.who[1]].at = C.placedIds(M).find(q => M.stalls[q].cell === 7); assert.deepEqual(C.duosOn(M), [x]); const on = snap(), keep = D.DUOS[x]; D.DUO_IDS.splice(D.DUO_IDS.indexOf(x), 1); const without = snap(); D.DUO_IDS.splice(keep.index, 0, x); if (d.flag !== 'cover') assert.notEqual(on, without, x);
        if (d.flag === 'cover') { const train = Math.ceil(T0 / (30 * MIN)) * 30 * MIN + MIN; assert.ok(C.rates(M, train, 'base').stalls[M.staff.nat.at].inc > 0, 'both stalls stay open for the train'); }
        C.settle(M, M.t); assert.ok(M.duos.includes(x)); assert.ok(M.news.some(n => n.k === 'duo' && n.id === x));
    });
    const P = market({ staff: false }); P.staff.jaew = { xp: 0, mood: 80, at: 'padthai' }; P.staff.mint = { xp: 0, mood: 80, at: null }; const spot = C.duoSpot(P, 'mint'); assert.ok(spot); P.staff.mint.at = spot; assert.deepEqual(C.duosOn(P), ['lunch']);
    // ดาวทำเล 18 ดวง ทุกดวงทำได้ และรางวัลติดตัวถาวร
    assert.equal(D.LOC_IDS.reduce((n, l) => n + D.LOCS[l].stars.length, 0), 18);
    D.LOC_IDS.forEach(loc => { const M = market({ loc }); M.here = {}; M.st.events = 5; M.st.golds = 5; D.STALL_IDS.forEach(x => { M.stalls[x].spec = C.rightSpec(M, x); }); A.improveLayout(M); A.smartStaff(M); M.staff.jaew.at = null; M.staff.mint.at = null; const a = 'meatball', b = C.placedIds(M).find(q => q !== a && L.neighbours(M.stalls[a].cell, C.grid(M)).includes(M.stalls[q].cell)); C.apply(M, { a: 'staff', st: 'jaew', s: a }); C.apply(M, { a: 'staff', st: 'mint', s: b }); const left = C.starsHere(M).filter(x => !x.got && x.now < x.n); assert.deepEqual(left, [], loc); assert.equal(M.stars[loc].length, 3); });
    const before = market(), r0 = C.rates(before, T0, 'base').total; before.stars = { fair: [0, 1, 2] }; assert.ok(Math.abs(C.rates(before, T0, 'base').total / r0 - 1 - 3 * D.STAR_PERK) < 1e-9);
    // ลูกค้าสนิทขึ้นเมื่อกลับมา ไม่ใช่เมื่อกดรัวๆ
    const V = market(); V.cust = Object.keys(D.CUSTOMERS); C.advance(V, T0 + HOUR); C.touch(V, V.t); const met = Object.values(V.pals).reduce((a, b) => a + b, 0); assert.equal(met, 5); C.advance(V, V.t + MIN); C.touch(V, V.t); assert.equal(Object.values(V.pals).reduce((a, b) => a + b, 0), 5); Object.values(D.CUSTOMERS).forEach(c => assert.match(c.story, /[ก-๙]/));
});

test('follow-up stories come back because of an earlier choice', () => {
    const chains = E.EVENT_IDS.filter(id => E.EVENTS[id].chain), from = {}; E.EVENT_IDS.forEach(id => E.EVENTS[id].choices.forEach((ch, c) => { if (ch.next) { assert.ok(E.EVENTS[ch.next.id].chain); (from[ch.next.id] = from[ch.next.id] || []).push([id, c]); } }));
    assert.ok(chains.length >= 6); assert.deepEqual(chains.filter(id => !from[id]), []);
    const S = market(); S.ev = { id: 'wallet', at: T0, until: T0 + HOUR, n: 1 }; assert.equal(C.apply(S, { a: 'event', n: 1, c: 0 }).more, true); assert.equal(S.next[0].id, 'walletback'); let t = T0; const seen = [];
    for (let i = 0; i < 80 && !seen.includes('walletback'); i++) { t += HOUR / 2; C.advance(S, t); C.touch(S, t); if (S.ev) { seen.push(S.ev.id); if (S.ev.id === 'walletback') assert.ok(t - T0 >= 8 * HOUR); S.ev = null; S.evNext = t + MIN; } } assert.ok(seen.includes('walletback')); assert.ok(!S.next.length);
    const other = market(); other.ev = { id: 'wallet', at: T0, until: T0 + HOUR, n: 1 }; C.apply(other, { a: 'event', n: 1, c: 1 }); assert.equal(other.next[0].id, 'tourdeal', 'a different choice leads elsewhere');
});

test('helpers for the screen agree with the engine', () => {
    for (const loc of D.LOC_IDS) for (let h = 0; h < 12; h++) { const S = market({ loc, staff: false }), t = T0 + h * 37 * MIN; const list = C.cellEffects(S, t); assert.equal(list.length, 30); assert.ok(D.LOCS[loc].states[C.scene(S, t).state], loc + C.scene(S, t).state); list.forEach(c => { assert.ok(['stop', 'good', 'bad', 'plain'].includes(c.mood)); assert.equal(c.mood === 'stop', c.d === 0); }); }
    const S = market({ n: 8, staff: false }), id = 'meatball'; C.apply(S, { a: 'place', s: id, cell: 18 }); C.apply(S, { a: 'place', s: id, cell: 0 }); const m = C.compareLayout(S, { [id]: 18 }); C.apply(S, { a: 'place', s: id, cell: 18 }); assert.ok(Math.abs(C.rates(S, S.t, 'base').total / m.total[1] - 1) < 1e-9); assert.equal(Object.keys(m.stalls).length, 8);
    C.placedIds(S).forEach(x => C.hitsOf(S, x).forEach(h => { assert.ok(h.icon && h.text && h.eff); assert.equal(h.good, !L.isBad(h.eff)); }));
    S.energy = { v: 10, at: S.t }; C.apply(S, { a: 'tap', n: 10 }); const c = C.comboNow(S, S.t); assert.equal(c.n, 10); assert.ok(c.mul > 1 && c.mul < c.max); assert.equal(C.comboNow(S, S.t + C.COMBO_GAP).mul, 1); const e = C.energyInfo(S, S.t + 60000); assert.ok(Math.abs(e.now - 60 / e.sec) < 1e-6);
    S.ev = { id: 'rain', at: S.t, until: S.t + HOUR, n: 9 }; S.cash = N.mul(C.eventChoices(S)[0].cost, 3); const ch = C.eventChoices(S), cash = S.cash; assert.ok(ch[0].cost && ch[0].afford); C.apply(S, { a: 'event', n: 9, c: 0 }); assert.ok(near(N.sub(cash, S.cash), ch[0].cost, 1e-3));
    const set = R.setup(S.race.week), s = set.stalls[0]; C.apply(S, { a: 'race', op: 'buy', s, n: 3 }); const p = R.preview(S.race, 0); assert.equal(p.kind.id, set.nights[0]); const open = C.apply(S, { a: 'race', op: 'open' }); assert.equal(open.got, p.total); assert.ok(open.cash >= 0 && open.value === S.race.value);
});

test('the holiday table is real and has at least a year left', () => {
    const on = d => (E.festivalOn(d) || {}).id; assert.equal(on('2027-04-02'), 'holiday'); assert.equal(on('2027-04-01'), undefined); assert.equal(on('2027-05-15'), 'holiday'); assert.equal(on('2027-05-16'), undefined); assert.equal(on('2027-10-11'), undefined); assert.equal(on('2027-10-12'), 'holiday'); assert.equal(on('2027-11-01'), undefined);
    const soon = new Date(Date.now() + 365 * DAY).toISOString().slice(0, 10);
    for (const id of ['kidsday', 'chinesenewyear', 'vegfest', 'loykrathong']) { const last = E.CALENDAR.filter(r => r[0] === id).map(r => r[2]).sort().pop(); assert.ok(last >= soon, `ต่อปฏิทิน ${id} ใน market-events.js (มีถึง ${last})`); }
});

test('fix: cover from rain, wind and trains only takes the harm away', () => {
    for (const [loc, state, who] of [['roof', 'rain', 'duo'], ['roof', 'wind', 'duo'], ['rail', 'train', 'duo'], ['roof', 'rain', 'umbrella'], ['roof', 'wind', 'umbrella']]) {
        const S = market({ loc, staff: false }); let t = T0; while (C.scene(S, t).state !== state) t += MIN;
        const rail = loc === 'rail'; let better = 0;
        C.placedIds(S).forEach(id => {
            const near = C.placedIds(S).find(o => o !== id && L.neighbours(S.stalls[id].cell, C.grid(S)).includes(S.stalls[o].cell)); if (!near) return;
            S.staff.nat = { xp: 0, mood: 80, at: id }; S.staff.chod = { xp: 0, mood: 80, at: null }; const ratio = at => { const d = C.rates(S, at, 'base').stalls[id].d; S.staff.nat.at = null; const raw = C.rates(S, at, 'base').stalls[id].d; S.staff.nat.at = id; return [d, raw]; };
            if (who === 'umbrella') { S.staff.nat.at = null; S.staff.chod.at = id; } const before = C.rates(S, t, 'base').stalls[id].d; // คนเดียวกันยืนที่เดิม ต่างแค่มีที่กำบังหรือไม่
            if (who === 'umbrella') { const flag = D.STAFF.chod.flag; D.STAFF.chod.flag = null; const bare = C.rates(S, t, 'base').stalls[id].d; D.STAFF.chod.flag = flag; assert.ok(before >= bare - 1e-9, `${loc} ${state} ${id}: ${bare} -> ${before}`); if (before > bare + 1e-9) better++; S.staff.chod.at = null; return; }
            const flag = D.STAFF.chod.flag; D.STAFF.chod.flag = null; S.staff.chod.at = near; assert.deepEqual(C.duosOn(S), ['rider']); const keep = D.DUOS.rider.flag, on = C.rates(S, t, 'base').stalls[id].d; D.DUOS.rider.flag = null; const off = C.rates(S, t, 'base').stalls[id].d; D.DUOS.rider.flag = keep; D.STAFF.chod.flag = flag;
            assert.ok(on >= off - 1e-9, `${loc} ${state} ${id}: ${off} -> ${on}`); if (on > off + 1e-9) better++; S.staff.chod.at = null;
        });
        assert.ok(better > 0, `${who} helps somebody in ${state}`); if (rail) assert.ok(better <= C.grid(S).rows);
    }
});

test('fix: the clip duo says exactly which stalls it helps', () => {
    const S = market({ staff: false, loc: 'rail' }), at = c => C.placedIds(S).find(q => S.stalls[q].cell === c); S.staff.fah = { xp: 0, mood: 80, at: at(6) }; S.staff.tle = { xp: 0, mood: 80, at: at(7) }; assert.deepEqual(C.duosOn(S), ['clip']);
    const on = C.rates(S, T0 + 10 * MIN, 'base').stalls, ring = D.DUOS.clip.ring; D.DUOS.clip.ring = null; const off = C.rates(S, T0 + 10 * MIN, 'base').stalls; D.DUOS.clip.ring = ring; const won = C.placedIds(S).filter(q => on[q].d > off[q].d * 1.3).map(q => S.stalls[q].cell);
    assert.ok(won.includes(6) && won.includes(7) && won.includes(1)); assert.match(D.DUOS.clip.text, /สองแผงนี้และแผงรอบๆ/);
});

test('knowing the customers pays off: hearts', () => {
    const S = market(), ids = Object.keys(S.stalls); ids.forEach(id => { S.stalls[id].lv = 60; S.stalls[id].spec = C.rightSpec(S, id); });
    let h = C.heartsToday(S); assert.deepEqual([h.got, h.right, h.of], [3, ids.length, ids.length]);
    const wrongN = n => { ids.forEach((id, i) => { S.stalls[id].spec = i < n ? 3 - C.rightSpec(S, id) : C.rightSpec(S, id); }); return C.heartsToday(S).got; };
    assert.equal(wrongN(1), 2); assert.equal(wrongN(Math.floor(ids.length / 2)), 1); assert.equal(wrongN(ids.length), 0); wrongN(1); const bad = ids[0]; C.apply(S, { a: 'place', s: bad, cell: -1 }); assert.equal(C.heartsToday(S).got, 2, 'hiding a stall in storage does not help');
    { // ถือแผงไว้ที่เลเวล 49 ไม่ช่วย: ครบ 3 ดวงต้องมีแผงถูกใจอย่างน้อยครึ่งตลาด
        const H = market({ n: 8 }), own = Object.keys(H.stalls); own.forEach((id, i) => { H.stalls[id].lv = i < 3 ? 60 : 49; H.stalls[id].spec = i < 3 ? C.rightSpec(H, id) : 0; }); assert.deepEqual([C.heartsToday(H).got, C.heartsToday(H).half], [2, 4]);
        H.stalls[own[3]].lv = 60; H.stalls[own[3]].spec = C.rightSpec(H, own[3]); assert.equal(C.heartsToday(H).got, 3);
    }
    ids.slice(2).forEach(id => { S.stalls[id].lv = 49; }); assert.equal(C.heartsToday(S).got, 0, 'needs three grown stalls');
    // ปิดวันตอนเที่ยงคืน ครั้งเดียว เฉพาะวันที่เปิดเกม รวมเที่ยงคืนวันอาทิตย์ที่รสนิยมเปลี่ยน
    const W = market(), end = T0 + 6 * DAY; W.t = end; W.seen = end; W.day = C.dateOf(end); W.week = C.weekOf(end); Object.keys(W.stalls).forEach(id => { W.stalls[id].lv = 60; W.stalls[id].spec = C.rightSpec(W, id); });
    const r0 = C.rates(W, end, 'base').total; C.advance(W, end + 8 * HOUR); assert.equal(W.hearts, 3); assert.equal(W.heartDay.got, 3); assert.ok(Math.abs(C.bag(W).perm / C.bag(Object.assign({}, W, { hearts: 0 })).perm - Math.pow(D.HEART_PERK, 3)) < 1e-9); assert.ok(r0 > 0);
    C.advance(W, end + 60 * HOUR); assert.equal(W.hearts, 3, 'days without a visit add nothing'); C.advance(W, end + 30 * DAY); assert.equal(W.hearts, 3);
    // ย้ายทำเลวันนั้นไม่เสียหัวใจ · หัวใจอยู่ต่อ
    const M = market(); Object.keys(M.stalls).forEach(id => { M.stalls[id].lv = 60; M.stalls[id].spec = C.rightSpec(M, id); }); M.hearts = 5; M.life = N.pow10(40); const loc = C.locsOpen(M).find(l => l !== M.loc); assert.ok(C.apply(M, { a: 'move', loc, card: C.cardOffer(M)[0] }).ok); assert.equal(M.hearts, 5); C.advance(M, M.t + DAY); assert.equal(M.hearts, 8);
    const p = C.specPreview(S, ids[1]); assert.equal(p.filter(x => x.right).length, 1); assert.ok(p.find(x => x.right).inc > p.find(x => !x.right).inc * 1.2);
    assert.equal(C.load(Object.assign(JSON.parse(JSON.stringify(M)), { hearts: 1e9, kept: -1 }), M.t).S.hearts, 0); const old = JSON.parse(JSON.stringify(M)); delete old.hearts; delete old.kept; assert.equal(C.load(old, M.t).S.hearts, 0);
});

test('choosing the right way pays off over a month and choosing badly is no wall', () => {
    const avg = a => a.reduce((x, y) => x + y, 0) / a.length, run = spec => { const l = []; for (let seed = 1; seed <= 6; seed++) l.push(A.human({ seed, days: 30, spec })); return { money: avg(l.map(x => x.days[29].total)), moves: avg(l.map(x => x.moves.length)), places: Math.min(...l.map(x => x.locs.size)), first: avg(l.map(x => x.moves[0])), wait: Math.max(...l.map(x => Math.max(...x.moves.map((m, i) => m - (x.moves[i - 1] || 0))))) }; };
    const right = run('right'), first = run('first'), random = run('random'), wrong = run('wrong'); console.log('   month, moves / 10^money: ' + Object.entries({ right, first, random, wrong }).map(([k, v]) => `${k} ${v.moves.toFixed(1)} / ${v.money.toFixed(1)}`).join(', '));
    assert.ok(right.moves >= first.moves + .5 && right.moves >= random.moves + .5); assert.ok(right.money >= first.money + 1 && right.money >= random.money + 1); assert.ok(wrong.moves >= 7 && wrong.places >= 5 && wrong.first <= 2 && wrong.wait < 12);
});

test('pacing for simulated people: first minutes, moves, places, something new', () => {
    const avg = a => a.reduce((x, y) => x + y, 0) / a.length;
    for (const [who, gap] of [['normal', 2.5], ['slow', 3]]) {
        const list = []; for (let seed = 1; seed <= 12; seed++) list.push(A.human({ who, seed, days: 1 })); const worst = Math.max(...list.map(x => x.gap));
        console.log(`   ${who}: longest wait for something new in 20 min ${worst.toFixed(2)} min (12 people)`); assert.ok(worst <= gap + .01, who + ' ' + worst);
    }
    const month = []; for (let seed = 1; seed <= 6; seed++) month.push(A.human({ who: 'normal', seed, days: 30 })); const first = month.map(x => x.moves[0]), places = month.map(x => x.locs.size), empty = avg(month.map(x => x.empty(3)));
    console.log(`   normal, 30 days: first move day ${first.map(x => x.toFixed(1)).join(' ')}, places ${places.join(' ')}, moves ${month.map(x => x.moves.length).join(' ')}, empty visits in week 4 ${(empty * 100).toFixed(0)}%`);
    assert.ok(avg(first) >= .9 && Math.max(...first) <= 2); assert.ok(Math.min(...places) >= 5); assert.ok(empty < .2);
});

test('pacing for optimal play: thoughtful beats mindless, styles stay close', () => {
    const days = 8, smart = A.simulate({ who: 'casual', days }), dull = A.simulate({ who: 'casual', days, policy: A.MINDLESS });
    assert.ok(smart.firstWeekDry <= 1, 'dry visits ' + smart.firstWeekDry); assert.ok(smart.moves.length >= dull.moves.length + 3); assert.ok(smart.days[days - 1].total > dull.days[days - 1].total + 3);
    console.log(`   day ${days}: thoughtful 10^${smart.days[days - 1].total.toFixed(1)} (${smart.moves.length} moves), mindless 10^${dull.days[days - 1].total.toFixed(1)} (${dull.moves.length} moves)`);
    const ends = ['active', 'premium', 'offline'].map(skills => (skills === 'premium' ? smart : A.simulate({ who: 'casual', days, policy: { skills } })).days[days - 1].total); console.log('   styles at day 8: ' + ends.map(x => x.toFixed(1)).join(' / ')); assert.ok(Math.max(...ends) - Math.min(...ends) < 1.5);
});
console.log(`\nmarket engine: ${checks} groups passed`);

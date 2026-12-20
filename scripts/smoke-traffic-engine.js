#!/usr/bin/env node
/**
 * สี่แยกวุ่นวาย — กติกา ด่าน การเล่นซ้ำ และการบันทึกผล (ไม่เปิดเซิร์ฟเวอร์)
 *   node scripts/smoke-traffic-engine.js          (~ไม่กี่วินาที)
 *   node scripts/smoke-traffic-engine.js --full   (ลองตัวกดตามเวลาครบทุกช่วง + พิมพ์ตาราง 40 ด่าน)
 */
const assert = require('assert/strict');
const fs = require('fs');
const path = require('path');
const D = require('../public/js/solo/traffic-defs');
const M = require('../public/js/solo/traffic-map');
const L = require('../public/js/solo/traffic-levels');
const C = require('../public/js/solo/traffic-core');
const P = require('../public/js/solo/traffic-progress');
const G = require('../games/solo/traffic');
const A = require('./traffic-autoplayer');

const FULL = process.argv.includes('--full'), ONLY = (process.argv.find(a => a.startsWith('--only=')) || '').slice(7);
let passed = 0;
const tests = [];
const test = (name, fn) => tests.push([name, fn]);

// ---------- แล็บ: ด่านทดลองที่ไม่มีรถสุ่ม ----------
const CROSS = { nodes: { A: { x: 180, y: 260 } }, edges: ['A.N', 'A.E', 'A.S', 'A.W'] };
function lab(map, extra, cfg) {
    const id = 'lab-' + lab.n++;
    L.LEVELS.push(Object.assign({ id, name: 'lab', map: map || CROSS, time: 400, rates: {}, mix: { car: 1 }, turn: 0, bold: 0, goal: { type: 'survive' }, stars: [], index: 999, district: 1 }, extra || {}));
    const g = C.createGame(Object.assign({ mode: 'campaign', levelId: id, seed: 'lab' }, cfg || {}));
    L.LEVELS.pop();
    g.seen = [];
    return g;
}
lab.n = 0;
function run(g, ticks, each) {
    for (let i = 0; i < ticks && !g.over; i++) { C.step(g); g.seen.push(...g.events); if (each && each(g) === false) break; }
    return g;
}
function spawn(g, type, portal, to) {
    const p = g.map.portalById[portal];
    const route = p.routes.find(r => !to || g.portals[r.dest].id === to);
    p.pending.push({ type, route, at: g.tick });
    run(g, 1, null);
    for (let i = 0; i < 400 && p.pending.length; i++) run(g, 1);
    return g.vehicles[g.vehicles.length - 1];
}
const queue = (g, type, portal, to) => { const p = g.map.portalById[portal]; p.pending.push({ type, route: p.routes.find(x => g.portals[x.dest].id === to), at: g.tick }); };
const saw = (g, t) => g.seen.filter(e => e.t === t);
const node = (g, id) => g.map.byId[id];
const ev = (g, type, o) => C.schedule(g, type, g.tick + D.EVENTS[type].lead * 30 + 1, o || {});
const until = (g, max, fn) => { for (let i = 0; i < max; i++) { if (fn()) return true; if (g.over) return fn(); run(g, 1); } return false; };
const atLine = (g, v) => v.v === 0 && g.segs[v.route[v.ri]].len - v.s < 12;

// ---------- กติกาหลัก ----------
test('core has no clock, randomness or trig', () => {
    for (const f of ['traffic-core', 'traffic-map', 'traffic-levels', 'traffic-defs']) {
        const src = fs.readFileSync(path.join(__dirname, '../public/js/solo/' + f + '.js'), 'utf8').replace(/\/\*[\s\S]*?\*\/|\/\/.*$/gm, '');
        assert.ok(!/Math\.(random|sin|cos|tan|atan2?|pow|exp|log|hypot|cbrt)\b|\bDate\b|performance/.test(src), f);
    }
});
test('drives on the left; pose is a smooth path between ticks', () => {
    const g = lab(); const v = spawn(g, 'car', 'A.S', 'A.N');
    run(g, 40);
    const a = C.pose(g, v, 0, {}), b = C.pose(g, v, 1, {}), mid = C.pose(g, v, 0.5, {});
    assert.ok(b.x < 180 && b.dy === -1, 'northbound car must be left of the centre line');
    assert.ok(a.y > mid.y && mid.y > b.y);
    const w = spawn(g, 'car', 'A.W', 'A.E'); run(g, 20);
    assert.ok(C.pose(g, w, 1, {}).y < 260 && C.pose(g, w, 1, {}).dx === 1);
});
test('tap: 0.8 s amber, 0.4 s all red, then the other direction', () => {
    const g = lab(), n = node(g, 'A');
    assert.equal(C.armLight(g, n, 0), 'green'); assert.equal(C.armLight(g, n, 1), 'red');
    assert.ok(C.act(g, 'tap', n.i));
    let amber = 0, red = 0;
    while (n.sig !== C.GREEN) { if (n.sig === C.AMBER) amber++; else red++; run(g, 1); }
    assert.equal(amber, 24); assert.ok(red >= 12 && red <= 14, 'all red ' + red);
    assert.equal(n.phase, 1); assert.equal(C.armLight(g, n, 1), 'green');
});
test('hold keeps all red until tapped', () => {
    const g = lab(), n = node(g, 'A');
    assert.ok(C.act(g, 'hold', n.i)); run(g, 200);
    assert.equal(n.sig, C.HELD); for (let a = 0; a < 4; a++) assert.equal(C.armLight(g, n, a), 'red');
    C.act(g, 'tap', n.i); run(g, 6); assert.equal(n.sig, C.GREEN); assert.equal(n.phase, 1);
});
test('vehicles stop for red, go on green and clear with points', () => {
    const g = lab(), v = spawn(g, 'car', 'A.W', 'A.E');
    assert.ok(until(g, 300, () => atLine(g, v))); run(g, 60); assert.ok(atLine(g, v) && v.stopped);
    C.act(g, 'tap', 0); assert.ok(until(g, 400, () => v.gone));
    assert.equal(g.score, 10); assert.equal(g.stats.cleared, 1);
});
test('a vehicle too close to brake runs the amber', () => {
    const g = lab(), v = spawn(g, 'car', 'A.N', 'A.S');
    until(g, 300, () => g.segs[v.route[v.ri]].len - v.s < 14);
    C.act(g, 'tap', 0); run(g, 12); assert.equal(g.segs[v.route[v.ri]].kind, 'conn');
});
test('patience fills while waiting, then costs one heart; three lose the game', () => {
    const g = lab();
    for (let i = 0; i < 3; i++) spawn(g, 'car', 'A.W', 'A.E');
    run(g, 35 * 30); assert.ok(saw(g, 'horn').length > 0); assert.equal(g.hearts, 2); assert.equal(saw(g, 'angry').length, 1);
    run(g, 20 * 30); assert.equal(g.over, 'lose'); assert.equal(g.overReason, 'patience'); assert.equal(g.hearts, 0);
});
test('combo: smooth cars multiply points, a lost heart resets it', () => {
    const g = lab();
    for (let i = 0; i < 6; i++) { spawn(g, 'car', 'A.N', 'A.S'); run(g, 40); }
    run(g, 300); assert.equal(g.combo, 6); assert.ok(saw(g, 'clear').pop().points > 10);
    spawn(g, 'car', 'A.W', 'A.E'); run(g, 37 * 30); assert.equal(g.combo, 0);
});
test('green wave needs 3 junctions without stopping', () => {
    const three = { nodes: { A: { x: 180, y: 110 }, B: { x: 180, y: 260 }, C: { x: 180, y: 410 } }, links: ['A-B', 'B-C'], edges: ['A.N', 'C.S', 'A.W', 'B.W', 'C.W'] };
    const g = lab(three); spawn(g, 'car', 'A.N', 'C.S'); run(g, 500);
    assert.equal(g.stats.waves, 1); assert.equal(saw(g, 'wave')[0].junctions, 3);
});
test('spillback: a full exit road blocks the junction behind it', () => {
    const two = { nodes: { A: { x: 100, y: 260 }, B: { x: 260, y: 260 } }, links: ['A-B'], edges: ['A.W', 'A.N', 'A.S', 'B.E', 'B.N', 'B.S'] };
    const g = lab(two);
    g.nodes.forEach(n => { n.def = Object.assign({}, n.def); });
    C.act(g, 'tap', 0); run(g, 40); // A ให้แนวนอนไป, B แดงแนวนอน
    for (let i = 0; i < 9; i++) spawn(g, 'car', 'A.W', 'B.E');
    run(g, 300);
    const a = node(g, 'A');
    assert.ok(a.box.some(b => b.v.v === 0), 'a car must be stuck inside junction A');
    const cross = spawn(g, 'car', 'A.N', 'A.S'); run(g, 60); C.act(g, 'tap', 0); run(g, 150);
    assert.ok(!cross.gone && cross.ri === 0, 'cross traffic is blocked although its light is green');
    assert.equal(C.armLight(g, a, 0), 'green');
});
test('switching carelessly crashes; the wreck blocks until towed (3 s)', () => {
    let hit = null;
    for (let off = 0; off < 60 && !hit; off++) {
        const g = lab(null, { bold: 1 });
        for (let i = 0; i < 5; i++) { queue(g, 'truck', 'A.N', 'A.S'); queue(g, 'car', 'A.W', 'A.E'); }
        run(g, 90 + off);
        for (let k = 0; k < 8 && !g.crashes.length && !g.over; k++) { C.act(g, 'tap', 0); until(g, 70 + off, () => g.crashes.length); }
        if (g.crashes.length) hit = g;
    }
    assert.ok(hit, 'no crash in 60 careless attempts');
    const g = hit, n = node(g, 'A');
    assert.equal(g.hearts, 2); assert.ok(n.crash); assert.equal(saw(g, 'crash').length, 1);
    const late = spawn(g, 'car', 'A.N', 'A.S'); run(g, 250); assert.equal(late.ri, 0, 'nobody enters a blocked junction');
    assert.ok(C.act(g, 'tow', g.crashes[0].ids[0])); run(g, 88); assert.ok(n.crash); run(g, 4); assert.equal(n.crash, null);
});
test('opposing right turns yield to oncoming traffic', () => {
    const g = lab(null, { turn: 1 }); const r = spawn(g, 'car', 'A.S', 'A.E');
    assert.equal(g.segs[r.route[1]].turn, 1);
    for (let i = 0; i < 5; i++) spawn(g, 'car', 'A.N', 'A.S');
    let yielded = false; run(g, 400, () => { if (r.yielding) yielded = true; });
    assert.ok(yielded && r.gone); assert.equal(g.stats.crashes, 0);
});

// ---------- รถแต่ละแบบ ----------
test('motorbike filters to the front of a queue', () => {
    const g = lab(), cars = [0, 1, 2].map(() => spawn(g, 'car', 'A.W', 'A.E')); run(g, 200);
    const m = spawn(g, 'moto', 'A.W', 'A.E'); run(g, 300);
    assert.ok(m.s > cars[0].s); assert.ok(m.v === 0);
});
test('tuk-tuk pulls over and lets others pass; songthaew blocks its lane', () => {
    const go = type => {
        const g = lab(), t = spawn(g, type, 'A.N', 'A.S'); t.kerbRi = 0; t.kerbS = 120; const c = spawn(g, 'car', 'A.N', 'A.S');
        let order = []; run(g, 700, () => { if (t.gone && !order.includes('t')) order.push('t'); if (c.gone && !order.includes('c')) order.push('c'); });
        assert.equal(saw(g, 'kerb').length, 1); return order.join('');
    };
    assert.equal(go('tuktuk'), 'ct'); assert.equal(go('songthaew'), 'tc');
});
test('bus: long, 5x a car, patient', () => {
    const g = lab(); const b = spawn(g, 'bus', 'A.N', 'A.S'); assert.ok(b.T.len > 2 * D.VEHICLES.car.len && b.T.pat > 1.5 * D.VEHICLES.car.pat);
    run(g, 600); const c = lab(); spawn(c, 'car', 'A.N', 'A.S'); run(c, 600); assert.equal(g.score, 5 * c.score);
});
test('truck: slow start and long braking', () => {
    const start = type => { const g = lab(), v = spawn(g, type, 'A.W', 'A.E'); until(g, 400, () => atLine(g, v)); C.act(g, 'tap', 0); const t = g.tick; until(g, 600, () => v.ri > 0 && v.s > 20); return g.tick - t; };
    assert.ok(start('truck') > start('car') + 15);
    assert.ok(D.VEHICLES.truck.brk * 2 < D.VEHICLES.car.brk);
});
test('ambulance: saved in time scores; a red light makes it late and costs a heart', () => {
    let g = lab(); ev(g, 'ambulance', { on: 'A.N' }); run(g, 900); assert.equal(g.stats.ambulances, 1); assert.equal(g.hearts, 3);
    g = lab(); ev(g, 'ambulance', { on: 'A.W' }); run(g, 1200); assert.equal(saw(g, 'late').length, 1); assert.equal(g.hearts, 2); assert.equal(g.overReason, null);
});
test('police chase ignores red lights; clear road = caught', () => {
    let g = lab(); ev(g, 'chase', { on: 'A.W' }); run(g, 600); assert.equal(g.stats.chases, 1); assert.equal(g.hearts, 3);
    let crashed = 0;
    for (let off = 0; off < 40; off += 2) { g = lab(null, { bold: 1, hearts: 9 }); ev(g, 'chase', { on: 'A.W' }); run(g, off); for (let i = 0; i < 8; i++) queue(g, 'bus', 'A.N', 'A.S'); run(g, 400); crashed += g.stats.crashes; }
    assert.ok(crashed > 0, 'cross traffic on green must be able to hit the chase');
});
test('delivery rider: very impatient, double points', () => {
    const g = lab(); const d = spawn(g, 'delivery', 'A.W', 'A.E'); assert.ok(d.pat < D.VEHICLES.car.pat * 30 / 2);
    run(g, 18 * 30); assert.equal(g.hearts, 2);
    const h = lab(); spawn(h, 'delivery', 'A.N', 'A.S'); run(h, 400); const c = lab(); spawn(c, 'car', 'A.N', 'A.S'); run(c, 400); assert.equal(h.score, 2 * c.score);
});
test('ice-cream van is slow and calms nearby drivers', () => {
    const wait = van => { const g = lab(), v = spawn(g, 'car', 'A.W', 'A.E'); run(g, 400); if (van) queue(g, 'icecream', 'A.N', 'A.S'); run(g, 330); return v.wait; };
    assert.ok(wait(true) < wait(false) - 100); assert.ok(D.VEHICLES.icecream.vmax < D.VEHICLES.car.vmax / 2 + 1);
});
test('parade: whole = bonus, split by a red light = heart', () => {
    let g = lab(); ev(g, 'parade', { on: 'A.N', to: 'A.S', n: 4 }); run(g, 1100); assert.equal(g.stats.parades, 1); assert.equal(g.hearts, 3);
    g = lab(); ev(g, 'parade', { on: 'A.N', to: 'A.S', n: 5 });
    until(g, 900, () => node(g, 'A').box.length > 0); run(g, 10); C.act(g, 'tap', 0); run(g, 200);
    assert.equal(saw(g, 'paradeSplit').length, 1); assert.equal(g.hearts, 2); run(g, 600); assert.equal(g.stats.parades, 0); assert.equal(g.hearts, 2);
});
test('learner hesitates on green', () => {
    const delay = type => { const g = lab(), v = spawn(g, type, 'A.W', 'A.E'); run(g, 400); C.act(g, 'tap', 0); let t = 0; until(g, 300, () => { t++; return v.v > 0.5; }); return t; };
    assert.ok(delay('learner') >= delay('car') + 8);
});

// ---------- ทางแยกและถนน ----------
test('T-junction and bend route correctly', () => {
    const g = lab({ nodes: { A: { x: 180, y: 260 }, K: { x: 80, y: 260, t: 'c' } }, links: ['A-K'], edges: ['A.N', 'A.S', 'K.N'] }, { turn: 1 });
    const v = spawn(g, 'car', 'K.N', 'A.S'); C.act(g, 'tap', 0); assert.ok(until(g, 900, () => v.gone));
    assert.equal(C.armLight(g, node(g, 'K'), 0), 'none');
});
test('3-phase junction has its own right-turn pocket and phase', () => {
    const g = lab({ nodes: { A: { x: 180, y: 260, t: 't3', main: 'NS' } }, edges: CROSS.edges }, { turn: 1 }), n = node(g, 'A');
    const r = spawn(g, 'car', 'A.S', 'A.E'), s = spawn(g, 'car', 'A.S', 'A.N');
    run(g, 400); assert.ok(s.gone && !r.gone, 'straight passes while the right turn waits in its pocket'); assert.ok(g.segs[r.route[r.ri]].pocket);
    assert.equal(C.armLight(g, n, 2, 1), 'red'); C.act(g, 'tap', 0); run(g, 200); assert.ok(r.gone || r.ri > 1);
    C.act(g, 'tap', 0); run(g, 40); assert.equal(n.phase, 2); C.act(g, 'tap', 0); run(g, 40); assert.equal(n.phase, 0);
});
test('roundabout flows without lights; gates meter it', () => {
    const g = lab({ nodes: { R: { x: 180, y: 260, t: 'r' }, G1: { x: 60, y: 260, t: 'g' } }, links: ['R-G1'], edges: ['R.N', 'R.E', 'R.S', 'G1.W'] }, { rates: { '*': 14 }, hearts: 9 });
    assert.equal(C.act(g, 'tap', node(g, 'R').i), false);
    run(g, 2400); assert.ok(g.stats.cleared > 40); assert.equal(g.stats.crashes, 0);
    C.act(g, 'tap', node(g, 'G1').i); run(g, 60); const v = spawn(g, 'car', 'G1.W'); run(g, 250); assert.equal(v.ri, 0);
});
const PED = { nodes: { P: { x: 180, y: 260, t: 'p' } }, edges: ['P.N', 'P.S'] };
test('pedestrian crossing: crowd grows, walks on their phase, cars wait, anger costs a heart', () => {
    let g = lab(PED, { peds: 60 }), n = node(g, 'P'); run(g, 300); assert.ok(n.crowd >= 9);
    C.act(g, 'tap', 0); run(g, 80); assert.ok(n.walkers.length > 3); const c = spawn(g, 'car', 'P.N', 'P.S');
    C.act(g, 'tap', 0); run(g, 45); assert.ok(n.walkers.length > 0); run(g, 10); assert.equal(c.ri, 0, 'cars never enter while people are crossing');
    run(g, 300); assert.ok(g.stats.peds > 5);
    g = lab(PED, { peds: 20 }); run(g, 37 * 30); assert.equal(saw(g, 'crowdAngry').length, 1); assert.equal(g.hearts, 2);
});
test('scramble junction: people cross only while held', () => {
    const g = lab({ nodes: { A: { x: 180, y: 260, scramble: true } }, edges: CROSS.edges }, { peds: 40 });
    run(g, 300); C.act(g, 'tap', 0); run(g, 60); assert.equal(g.stats.peds, 0); C.act(g, 'hold', 0); run(g, 200); assert.ok(g.stats.peds > 3);
});
const RAIL = { nodes: { X: { x: 180, y: 260, t: 'l' } }, edges: ['X.N', 'X.S'], rails: [{ y: 260, nodes: ['X'] }] };
test('railway: barrier down = safe; up = one heart; barrier stays shut while the train passes', () => {
    let g = lab(RAIL); ev(g, 'train', { on: 'X' }); run(g, 150); C.act(g, 'tap', 0); run(g, 400); assert.equal(g.stats.trains, 1); assert.equal(g.hearts, 3);
    g = lab(RAIL); ev(g, 'train', { on: 'X' }); run(g, 400); assert.equal(saw(g, 'train')[0].ok, false); assert.equal(g.hearts, 2);
    g = lab(RAIL); ev(g, 'train', { on: 'X' }); run(g, 150); C.act(g, 'tap', 0); until(g, 400, () => node(g, 'X').trainIn); C.act(g, 'tap', 0); run(g, 45);
    assert.equal(node(g, 'X').phase, 1); assert.ok(until(g, 300, () => node(g, 'X').phase === 0 && node(g, 'X').sig === C.GREEN));
});
const BRIDGE = { nodes: { X: { x: 180, y: 260, t: 'b' } }, edges: ['X.N', 'X.S'], rivers: [{ y: 260, nodes: ['X'] }] };
test('drawbridge: waits for the deck, boats pass, angry boats cost a heart', () => {
    let g = lab(BRIDGE), n = node(g, 'X'); ev(g, 'boat', { on: 'X' }); spawn(g, 'bus', 'X.N', 'X.S'); until(g, 400, () => n.box.length); C.act(g, 'tap', 0);
    run(g, 30); while (n.box.length) { assert.ok(n.sig !== C.GREEN || n.phase === 0); run(g, 1); }
    until(g, 400, () => n.boat); assert.equal(n.phase, 1); C.act(g, 'tap', 0); run(g, 40); assert.notEqual(n.sig, C.GREEN); run(g, 200); assert.equal(g.stats.boats, 1); assert.equal(n.phase, 0);
    g = lab(BRIDGE); ev(g, 'boat', { on: 'X' }); run(g, 40 * 30); assert.equal(saw(g, 'boatAngry').length, 1); assert.equal(g.hearts, 2);
});
test('one-lane bridge alternates; swapping too early is a head-on crash', () => {
    const map = { nodes: { O: { x: 180, y: 260, t: 'o' } }, edges: ['O.N', 'O.S'] };
    let g = lab(map); const a = spawn(g, 'car', 'O.N', 'O.S'), b = spawn(g, 'car', 'O.S', 'O.N'); run(g, 400);
    assert.ok(a.gone !== b.gone, 'only one direction at a time');
    let crashes = 0;
    for (let off = 0; off < 30 && !crashes; off++) { g = lab(map, { hearts: 9 }); for (let i = 0; i < 4; i++) { spawn(g, 'truck', 'O.N', 'O.S'); spawn(g, 'car', 'O.S', 'O.N'); } run(g, off * 3); C.act(g, 'tap', 0); run(g, 150); crashes = g.stats.crashes; }
    assert.ok(crashes);
});
test('bus lane lets a bus pass the queue', () => {
    const g = lab({ nodes: { A: { x: 180, y: 260 } }, edges: [{ e: 'A.N', bus: true }, { e: 'A.S', bus: true }, 'A.E', 'A.W'] });
    C.act(g, 'tap', 0); run(g, 40); for (let i = 0; i < 4; i++) spawn(g, 'car', 'A.N', 'A.S');
    const p = g.map.portalById['A.N']; p.pending.push({ type: 'bus', route: p.busRoute, at: 0 }); run(g, 300);
    const bus = g.vehicles.find(v => v.type === 'bus'); assert.ok(g.segs[bus.route[0]].bus && atLine(g, bus));
});

// ---------- เหตุการณ์ ----------
test('every event is telegraphed at least 3 s ahead', () => {
    Object.values(D.EVENTS).forEach(e => assert.ok(e.lead >= 3, e.id));
    L.LEVELS.forEach(l => (l.events || []).forEach(e => assert.ok(e.at >= D.EVENTS[e.t].lead, l.id + ' ' + e.t)));
    const g = lab(); ev(g, 'rain'); assert.equal(C.forecast(g).length, 0); assert.equal(C.forecast(g, true).length, 1); run(g, 3);
    assert.equal(C.forecast(g)[0].state, 'warned'); assert.ok(C.forecast(g)[0].inTicks >= 90); assert.equal(g.fx.rain, 0);
});
test('rain lengthens braking; fog blinds and slows; night and weather end', () => {
    const g = lab(); const dry = g.m.brakeNow; ev(g, 'rain'); ev(g, 'fog'); ev(g, 'night'); run(g, 130);
    const fog = lab(); ev(fog, 'fog'); run(fog, 130); assert.ok(fog.m.speedNow < 1);
    assert.ok(g.m.brakeNow < dry * 0.6); assert.ok(g.m.blind && g.m.sleepy > 0 && g.fx.night); run(g, 1100); assert.equal(g.m.brakeNow, dry); assert.ok(!g.m.blind && !g.fx.night);
});
test('power cut darkens a junction; five quick taps restart it', () => {
    const g = lab(), n = node(g, 'A'); ev(g, 'powercut', { on: 'A' }); run(g, 95); assert.ok(n.dark); assert.equal(C.armLight(g, n, 0), 'dark');
    for (let i = 0; i < 4; i++) C.act(g, 'tap', 0); assert.ok(n.dark); C.act(g, 'tap', 0); assert.ok(!n.dark); run(g, 12); assert.equal(n.sig, C.GREEN);
});
test('power cut on a held junction restores the waiting direction', () => {
    for (const restart of [true, false]) {
        const g = lab(), n = node(g, 'A'); C.act(g, 'hold', 0); ev(g, 'powercut', { on: 'A', dur: 6 }); run(g, 100); assert.ok(n.dark);
        if (restart) for (let i = 0; i < 5; i++) C.act(g, 'tap', 0);
        run(g, 220); assert.equal(n.sig, C.GREEN); assert.equal(n.phase, 1); assert.equal(C.armLight(g, n, 1), 'green');
    }
});
test('platoon: whole group without a stop scores once; a red light cuts it and annoys the rest', () => {
    let g = lab(); ev(g, 'platoon', { on: 'A.N', n: 5 }); run(g, 600); assert.equal(g.stats.platoons, 1); assert.equal(C.goalValue(g, 'platoons'), 1); assert.equal(g.stats.byType.car, 5);
    g = lab(); C.act(g, 'tap', 0); const cut = []; ev(g, 'platoon', { on: 'A.N', n: 5 }); for (let i = 0; i < 500; i++) { run(g, 1); g.events.forEach(e => { if (e.t === 'platoonCut') cut.push(g.vehicles.filter(v => v.platoon).map(v => v.wait / v.pat)); }); }
    assert.equal(cut.length, 1); assert.ok(cut[0].every(w => w >= 0.19)); C.act(g, 'tap', 0); run(g, 400); assert.equal(g.stats.platoons, 0);
});
test('needless switch: braking a moving road for an empty one costs patience and combo, a wanted one does not', () => {
    const go = other => { const g = lab(null, { hearts: 9 }); for (let i = 0; i < 3; i++) queue(g, 'car', 'A.N', 'A.S'); if (other) queue(g, 'car', 'A.E', 'A.W'); g.combo = 10; run(g, 110); C.act(g, 'tap', 0); return g; };
    const a = go(false), b = go(true); assert.equal(a.stats.needless, 1); assert.ok(a.combo <= 6 && a.vehicles.some(v => v.wait > 0.25 * v.pat)); assert.equal(b.stats.needless, 0); assert.equal(b.combo, 10);
});
test('tide swings demand between roads; event times move with the seed', () => {
    const l = L.getLevel('1-6'), seen = new Set(), g = C.createGame({ mode: 'campaign', levelId: '1-6', seed: 's1' });
    for (let i = 0; i < 1500 && !g.over; i++) { C.step(g); g.events.forEach(e => { if (e.t === 'tide') seen.add(e.portals.join()); }); g.portals.forEach(p => assert.equal(p.tide, g.tide.hot.includes(p.i) ? l.tide.hi : l.tide.lo)); }
    assert.ok(seen.size >= 2); const at = s => C.createGame({ mode: 'campaign', levelId: '1-8', seed: s }).schedule.map(e => e.at + ':' + e.portal).join();
    assert.notEqual(at('s1'), at('s2')); assert.equal(at('s1'), at('s1'));
});
test('a chase whose police car gets stuck does not count', () => {
    const g = lab(null, { hearts: 9 }); for (let i = 0; i < 5; i++) queue(g, 'car', 'A.N', 'A.S'); C.act(g, 'tap', 0); run(g, 150); ev(g, 'chase', { on: 'A.N' }); let lost = 0;
    for (let i = 0; i < 400; i++) { run(g, 1); g.events.forEach(e => { if (e.t === 'escaped') lost++; }); } C.act(g, 'tap', 0); run(g, 500); assert.equal(lost, 1); assert.equal(g.stats.chases, 0);
});
test('insurance keeps the combo; towing a wreck is not a tap', () => {
    const g = lab(CROSS, { hearts: 3 }); g.combo = 9; g.insurance = 1; const [a, b] = [spawn(g, 'car', 'A.N', 'A.S'), spawn(g, 'car', 'A.E', 'A.W')];
    g.nodes[0].crash = null; a.wreck = b.wreck = 0; const c = { id: 900, node: 0, x: 0, y: 0, ids: [a.id], tow: 0 }; a.wreck = 900; g.crashes.push(c); g.nodes[0].crash = c;
    C.act(g, 'tap', 0); assert.equal(g.stats.taps, 0); assert.ok(c.tow > 0); assert.equal(g.combo, 9);
});
test('flood slows a lane, roadworks release cars in batches', () => {
    const time = type => { const g = lab(); if (type) ev(g, type, { on: 'A.N', dur: 60 }); run(g, 130); const v = spawn(g, 'car', 'A.N', 'A.S'), t = g.tick; until(g, 1500, () => v.gone); return g.tick - t; };
    const base = time(null); assert.ok(time('flood') > base * 1.7);
    const g = lab(); ev(g, 'roadworks', { on: 'A.N', dur: 60 }); run(g, 130); const seg = g.segs[node(g, 'A').arms[0].in]; let open = 0, shut = 0; run(g, 600, () => { seg.works.open ? open++ : shut++; }); assert.ok(open > 150 && shut > 150);
});
test('breakdown: the car stops, blocks, and is towed by tapping it', () => {
    const g = lab(); for (let i = 0; i < 2; i++) spawn(g, 'car', 'A.W', 'A.E'); run(g, 25); const e = C.schedule(g, 'breakdown', g.tick + 1); run(g, 1);
    assert.ok(e.vehicle, 'a victim is chosen at the warning'); const v = g.vehicles.find(x => x.id === e.vehicle); assert.ok(v.smoking || v.breaking); run(g, 90); assert.ok(v.broken);
    assert.ok(C.act(g, 'tow', v.id)); assert.equal(C.act(g, 'tow', v.id), false); run(g, 92); assert.ok(v.gone); assert.equal(g.stats.towed, 1);
});
test('surge, market and school change the traffic', () => {
    const count = type => { const g = lab(null, { rates: { '*': 12 }, hearts: 99 }); if (type) ev(g, type, { on: 'A.N', dur: 30 }); run(g, 900); return g; };
    const base = count(null), surge = count('surge'); assert.ok(surge.vehicles.length + surge.stats.cleared > base.vehicles.length + base.stats.cleared);
    const m = lab(null, { rates: { '*': 14 }, hearts: 99 }); ev(m, 'market', { on: 'A.E', dur: 60 }); const from = {};
    run(m, 900, () => m.events.forEach(() => {})); m.vehicles.forEach(v => { if (v.type === 'tuktuk' || v.type === 'songthaew') from[m.portals[v.portal].id] = 1; });
    assert.deepEqual(Object.keys(from), ['A.E'], 'market traffic comes from the road its icon points at');
    const crowd = school => { const s = lab(PED, { peds: 20, hearts: 9 }); if (school) ev(s, 'school', { dur: 60 }); run(s, 700); return node(s, 'P').crowd; }; assert.ok(crowd(true) > crowd(false) * 1.8);
    const c = lab(PED, { peds: 0 }); ev(c, 'crowd', { on: 'P', n: 14 }); run(c, 120); assert.equal(node(c, 'P').crowd, 14);
});

// ---------- เครื่องมือ ----------
test('tools: effect, cooldown, upgrade level', () => {
    const mk = (tools, lv) => lab(null, { hearts: 9 }, { tools, toolLevels: lv });
    let g = mk(['officer', 'freeze', 'calm']); const v = spawn(g, 'car', 'A.W', 'A.E'); run(g, 300);
    assert.ok(v.wait > 90); assert.ok(C.act(g, 'calm')); assert.equal(v.wait, 0); assert.equal(C.act(g, 'calm'), false);
    assert.ok(C.act(g, 'officer', 0)); run(g, 120); assert.ok(v.ri > 0 || v.gone, 'the officer lets the queue go');
    const w = spawn(g, 'car', 'A.N', 'A.S'); run(g, 20); C.act(g, 'freeze'); const s = w.s; run(g, 110); assert.equal(w.s, s); run(g, 60); assert.ok(w.s > s || w.gone || w.ri > 0);
    g = mk(['wave', 'tow']); assert.equal(C.act(g, 'towAll'), false); assert.ok(C.act(g, 'wave', 1)); run(g, 60); assert.equal(node(g, 'A').phase, 1);
    assert.ok(mk(['tow'], { tow: 3 }).tools[0].cdMax < mk(['tow'], {}).tools[0].cdMax);
    assert.equal(C.act(mk([]), 'freeze'), false); assert.equal(mk(['officer', 'freeze', 'calm', 'tow']).tools.length, 3);
});

// ---------- โหมดไม่รู้จบ / รายวัน ----------
test('22 perks, each one changes the game', () => {
    assert.ok(D.PERK_IDS.length >= 16); assert.ok(D.PERK_IDS.filter(id => D.PERKS[id].bad).length >= 5);
    D.PERK_IDS.forEach(id => {
        const g = C.createGame({ mode: 'endless', seed: 'perk' }); while (!g.offer) { g.hearts = 9; C.step(g); }
        const snap = () => JSON.stringify([g.m, g.mixCum, g.hearts, g.insurance, g.nodes.map(n => n.robot), g.tools]);
        g.offer = [id]; const before = snap(); assert.ok(C.act(g, 'perk', 0)); assert.notEqual(snap(), before, id);
    });
});
test('endless: city grows 1 to 6 junctions, a perk choice every 45 s pauses the game', () => {
    ['river', 'rail', 'ring', 'walk'].forEach((kind, k) => {
        let seed = 'a'; while (L.endlessLevel(seed, C.hashString(seed)).kind !== kind) seed += 'a';
        const g = C.createGame({ mode: 'endless', seed }); const grow = [];
        const junctions = () => g.nodes.filter(n => ['x', 'r'].includes(n.type) && (n.type === 'r' ? n.arms.filter(a => a && a.stage <= g.stage).length > 2 : !n.passive)).length;
        grow.push(junctions());
        while (g.stage < 5) { g.hearts = 99; if (g.offer) { assert.equal(g.offer.length, 3); assert.equal(C.step(g), false); assert.equal(C.act(g, 'tap', 0), false); C.act(g, 'perk', 0); grow.push(junctions()); } else C.step(g); }
        assert.equal(grow[0], 1, kind); grow.push(junctions()); assert.equal(Math.max(...grow), 6, kind + grow); for (let i = 1; i < grow.length; i++) assert.ok(grow[i] >= grow[i - 1]);
    });
});
test('daily: same modifiers for a seed, permanent upgrades ignored', () => {
    const seed = G._internal.dailySeed('2026-12-19'); const g = C.createGame({ mode: 'daily', seed, tools: ['tow'], toolLevels: { tow: 3 } });
    assert.deepEqual(g.modifiers, C.dailyModifiers(seed)); assert.equal(new Set(g.modifiers).size, 2); assert.equal(g.tools[0].level, 0);
    assert.notEqual(G._internal.dailySeed('2026-12-20').slice(17), seed.slice(17));
});

// ---------- แผนที่และด่าน ----------
test('40 levels in 5 districts, bosses at 8, unique names and lessons, valid event targets, no junctionless crossings', () => {
    assert.equal(L.LEVELS.length, 40); assert.equal(new Set(L.LEVELS.map(l => l.name)).size, 40); assert.equal(new Set(L.LEVELS.map(l => l.teach)).size, 40);
    L.LEVELS.forEach((l, i) => {
        assert.equal(l.id, `${(i >> 3) + 1}-${i % 8 + 1}`); assert.equal(l.boss, i % 8 === 7); assert.equal(l.stars.length, 2);
        const m = M.compile(l.map);
        (l.events || []).forEach(e => {
            for (const on of [].concat(e.on || [])) {
                const [n, a] = on.split('.'); assert.ok(m.byId[n], l.id + on); if (a) assert.ok(m.byId[n].arms[M.ARM[a]], l.id + ' ' + on);
                if (['ambulance', 'chase', 'parade', 'surge', 'icecream', 'market', 'platoon'].includes(e.t)) assert.ok(m.portalById[on], l.id + ' portal ' + on);
            }
            if (e.to) assert.ok(m.portalById[e.to], l.id + e.to); if (e.of) assert.ok(D.VEHICLES[e.of], l.id + e.of);
        });
        const times = t => (l.events || []).filter(e => e.t === t).length;
        for (const goal of [l.goal, ...l.stars]) { const t = { platoons: 'platoon', chases: 'chase', parades: 'parade', ambulances: 'ambulance', trains: 'train', boats: 'boat' }[goal.type]; if (t) assert.ok(goal.n <= times(t), l.id + ' asks for more ' + goal.type + ' than it sends'); }
        if (l.tide) l.tide.sets.forEach(set => set.forEach(id => assert.ok(m.portalById[id], l.id + ' tide ' + id)));
        m.nodes.forEach(n => assert.ok(n.x >= 44 && n.x <= 316 && n.y >= 44 && n.y <= 476, l.id));
        for (const a of m.roads) for (const b of m.roads) {
            if (a === b || [a.from, a.to].some(x => x >= 0 && (x === b.from || x === b.to))) continue;
            const box = r => [Math.min(r.x1, r.x2) - 14, Math.max(r.x1, r.x2) + 14, Math.min(r.y1, r.y2) - 14, Math.max(r.y1, r.y2) + 14], p = box(a), q = box(b);
            assert.ok(!(p[0] < q[1] && q[0] < p[1] && p[2] < q[3] && q[2] < p[3]), l.id + ' roads cross without a junction');
        }
    });
});
test('main goals vary: at most 12 platoon levels, never 3 of one goal in a row', () => {
    assert.ok(L.LEVELS.filter(l => l.goal.type === 'platoons').length <= 12);
    L.LEVELS.forEach((l, i, all) => assert.ok(i < 2 || all[i - 1].goal.type !== l.goal.type || all[i - 2].goal.type !== l.goal.type, l.id + ' repeats ' + l.goal.type));
});
test('every level: winnable, 3 stars reachable, idle loses; difficulty rises', () => {
    const seeds = 16, byDistrict = [], rows = [];
    L.LEVELS.forEach(l => {
        const a = A.assess(l.id, seeds);
        assert.equal(a.idleWins, 0, l.id + ' is won by doing nothing');
        assert.ok(a.expertWins >= seeds * 0.8, `${l.id} expert ${a.expertWins}/${seeds}`);
        // กดตามเวลาโดยไม่ดูถนน: ย่าน 1 ยังพอผ่าน ย่านต่อไปต้องอ่านรถ
        const t = a.timer = A.assessTimer(l.id, seeds, FULL ? null : [4, 6, 9, 10, 20]), cap = l.district === 1 ? (l.boss ? 0.35 : 0.75) : (l.boss ? 0.1 : 0.35);
        assert.ok(t.wins <= seeds * cap, `${l.id} falls to a ${t.sec} s timer: ${t.wins}/${seeds}`);
        if (l.district > 1) assert.equal(t.star3, 0, l.id + ' gives a timer 3 stars');
        assert.ok(a.stars.filter(s => s === 3).length >= seeds * 0.3, `${l.id} expert gets 3 stars ${a.stars.filter(s => s === 3).length}/${seeds}`);
        // มือใหม่ที่อ่านรถต้องชนะคนกดตามเวลาชัดเจน และไม่มีด่านไหนยากเกินไป
        assert.ok(a.clumsyWins >= t.wins + (l.boss ? 0 : seeds * 0.15), `${l.id} clumsy ${a.clumsyWins} vs timer ${t.wins}`);
        if (!l.boss) assert.ok(a.clumsyWins >= seeds * 0.35, `${l.id} clumsy ${a.clumsyWins}/${seeds}`);
        const d = byDistrict[l.district] = byDistrict[l.district] || { n: 0, c: 0, b: 0, t: 0 };
        if (l.boss) d.b = a.clumsyWins / seeds; else { d.n++; d.c += a.clumsyWins / seeds; d.t += a.timer.wins / seeds; }
        rows.push([l.id, l.name, l.teach, a]);
    });
    const rate = i => byDistrict[i].c / byDistrict[i].n;
    if (FULL) {
        rows.forEach(([id, name, teach, a]) => console.log(`| ${id} | ${name} | ${teach} | ${Math.round(100 * a.expertWins / seeds)}% | ${Math.round(100 * a.stars.filter(s => s === 3).length / seeds)}% | ${Math.round(100 * a.clumsyWins / seeds)}% | ${Math.round(100 * a.timer.wins / seeds)}% (${a.timer.sec} s) | ${(a.clumsyStars / seeds).toFixed(1)} |`));
    }
    console.log('    clumsy win rate by district:', [1, 2, 3, 4, 5].map(i => `${Math.round(rate(i) * 100)}% (boss ${Math.round(byDistrict[i].b * 100)}%, timer ${Math.round(byDistrict[i].t / byDistrict[i].n * 100)}%)`).join(' · '));
    [0.8, 0.65, 0.6, 0.55, 0.45].forEach((min, i) => assert.ok(rate(i + 1) >= min, `district ${i + 1} clumsy ${rate(i + 1)}`)); assert.ok(rate(5) < rate(1) - 0.2 && rate(5) < rate(3));
    for (let i = 1; i <= 5; i++) assert.ok(rate(i) > byDistrict[i].t / byDistrict[i].n + 0.1, 'a clumsy reader must beat a timer in district ' + i), assert.ok(byDistrict[i].b <= rate(i) + 0.01, 'boss ' + i + ' easier than its district');
});

// ---------- ความเท่ากันและการเล่นซ้ำ ----------
const key = x => JSON.stringify(x);
function longest() {
    let best = null;
    for (let i = 1; i <= 24; i++) { const r = A.playRun({ mode: 'endless', seed: 'e' + i, tools: [] }, 'expert'); if (!best || r.game.tick > best.game.tick) best = r; if (best.game.tick >= 18000) break; }
    return best;
}
let LONG = null;
test('same seed + log = same state, tick for tick', () => {
    for (const cfg of [{ mode: 'campaign', levelId: '5-8', seed: 's3' }, { mode: 'endless', seed: 'e3', tools: [] }]) {
        const a = A.playRun(cfg, 'expert').game, b = A.playRun(cfg, 'expert').game;
        assert.equal(C.digest(a), C.digest(b)); assert.equal(key(a.log), key(b.log));
        const wire = JSON.parse(key(C.exportRun(a, 'run-123456'))), r = C.replay(wire);
        assert.ok(r.ok, r.reason); assert.equal(C.digest(r.game), C.digest(a)); assert.equal(key(r.result), key(C.result(a)));
        const odd = C.createReplay(wire); while (!odd.run(7)); assert.equal(C.digest(odd.game), C.digest(a));
    }
});
test('a 10-minute endless run replays in under 1.5 s and fits the request limit', () => {
    LONG = longest(); const g = LONG.game, t = process.hrtime.bigint(), r = C.replay(C.exportRun(g, 'run-123456')); const ms = Number(process.hrtime.bigint() - t) / 1e6;
    const per10 = ms * 18000 / g.tick;
    console.log(`    ${(g.tick / 1800).toFixed(1)} min run, max ${g.stats.maxVehicles} vehicles, ${g.log.length} actions: ${ms.toFixed(0)} ms (${per10.toFixed(0)} ms per 10 min), ${(key(C.exportRun(g, 'x')).length / 1024).toFixed(0)} kB`);
    assert.ok(r.ok); assert.ok(g.tick > 9000); assert.ok(per10 < 1500); assert.ok(key(C.exportRun(g, 'run-123456')).length < 100000);
});
test('limits: 12 actions a second, 6000 a run, 20 minutes', () => {
    const g = lab(); let ok = 0; for (let i = 0; i < 40; i++) if (C.act(g, 'tap', 0)) ok++; assert.equal(ok, 12);
    assert.ok(C.ENDLESS_MAX_TICKS === 36000 && C.MAX_ACTIONS * 15 < 100000);
});

// ---------- server ----------
const now = new Date('2026-12-19T05:00:00Z');
const ctx = { playerId: 'p1', now };
const win = (levelId, n, seed) => { for (let i = 1; i < 40; i++) { const r = A.playRun({ mode: 'campaign', levelId, seed: (seed || 's') + i }, 'expert'); if (r.result.win && r.result.stars >= (n || 1)) return r; } throw new Error('no win'); };
const post = (r, runId, o) => Object.assign(JSON.parse(key(C.exportRun(r.game, runId))), o || {});
test('result is computed by the server; client totals are ignored', () => {
    const r = win('1-1', 3), data = G.recordResult(null, post(r, 'run-aaaaaa', { score: 999999, stars: 3, coins: 5000 }), ctx);
    assert.equal(data.levels['1-1'].stars, r.result.stars); assert.equal(data.levels['1-1'].best, r.result.score); assert.equal(data.lastResult.score, r.result.score);
    assert.ok(data.coins < 200 && data.coins === data.lastResult.coins); assert.ok(data.achievements.first);
    const again = G.recordResult(data, post(r, 'run-aaaaaa'), ctx); assert.equal(again.plays, 1); assert.equal(again.coins, data.coins);
    const rec = data.recent.find(x => x.runId === 'run-aaaaaa'); assert.deepEqual([rec.score, rec.ticks, rec.ranked], [data.lastResult.score, data.lastResult.ticks, false], 'the record says which play was counted');
    assert.throws(() => G.recordResult(data, post(r, 'run-bbbbbb'), ctx), /ส่งผลไปแล้ว/);
    assert.ok(G.summary(data).includes('★ 3/120'));
});
test('forged, oversized and unfinished payloads are rejected', () => {
    const good = post(win('1-1'), 'run-cccccc');
    const bad = [null, [], {}, { ...good, runId: 'x' }, { ...good, mode: 'god' }, { ...good, levelId: '9-9' }, { ...good, levelId: '__proto__' }, { ...good, seed: 'A B' }, { ...good, seed: 5 },
        { ...good, log: 'x' }, { ...good, log: Array(6001).fill([0, 0, 0]) }, { ...good, log: [[1, 0]] }, { ...good, log: [[1e9, 0, 0]] }, { ...good, log: [[50, 0, 0], [40, 0, 0]] }, { ...good, log: [[1.5, 0, 0]] }, { ...good, log: [[5, 0, -1]] },
        { ...good, log: [[5, 0, 99]] }, { ...good, log: [[5, 77, 0]] }, { ...good, log: Array(20).fill([5, 0, 0]) }, { ...good, log: good.log.concat([[2400, 0, 0]]) }, { ...good, tools: ['officer'] }, { ...good, tools: ['__proto__'] }, { ...good, tools: ['tow', 'tow'] },
        { ...good, log: [[5, 11, 0]] }, { ...good, levelId: '1-2' }, { ...good, levelId: '3-1' }, { ...good, mode: 'endless', log: good.log.slice(0, 3).concat([[1349, 0, 1]]) }, { ...good, mode: 'daily' }, { ...good, mode: 'daily', seed: 'daily-2026-12-19-000000' }, { ...good, mode: 'endless', seed: 'daily-2026-12-19-000000' }];
    bad.forEach((b, i) => assert.throws(() => G.recordResult(null, b, ctx), Error, 'payload ' + i + ' ' + key(b).slice(0, 80)));
});
test('tool levels: only what the player owns', () => {
    const data = P.normalize({ levels: Object.fromEntries(L.LEVELS.slice(0, 9).map(l => [l.id, { stars: 3, wins: 1 }])), tools: { tow: 1 } });
    const g = C.createGame({ mode: 'campaign', levelId: '1-1', seed: 'lv', tools: ['tow'], toolLevels: { tow: 1 } }); while (!g.over) C.step(g);
    const body = post({ game: g }, 'run-dddddd'); assert.equal(G.recordResult(data, body, ctx).lastResult.win, false);
    assert.throws(() => G.recordResult(data, { ...body, toolLevels: { tow: 2 } }, ctx), /เลเวล/);
});
test('debug runs are never recorded; debug actions work', () => {
    const g = C.createGame({ mode: 'campaign', levelId: '1-1', seed: 'dbg' }); run(Object.assign(g, { seen: [] }), 20);
    assert.ok(C.act(g, 'dbgSpawn', C.debugSpawnTarget('bus', 0))); run(g, 60); assert.ok(g.vehicles.some(v => v.type === 'bus'));
    assert.ok(C.act(g, 'dbgEvent', C.debugEventTarget('rain'))); run(g, 130); assert.ok(g.fx.rain); C.act(g, 'dbgHeart'); assert.equal(g.hearts, 4);
    const t = g.tick; C.act(g, 'dbgSkip', 5); assert.equal(g.tick, t + 150); assert.ok(C.act(g, 'dbgWin')); assert.equal(g.over, 'win'); assert.ok(C.result(g).debug);
    assert.throws(() => G.recordResult(null, post({ game: g }, 'run-eeeeee'), ctx), /แอดมิน/);
});
test('shop: price, level order, funds, locks', () => {
    const rich = P.normalize({ coins: 300, levels: Object.fromEntries(L.LEVELS.slice(0, 9).map(l => [l.id, { stars: 1, wins: 1 }])) });
    let r = P.buy(rich, 'tool', 'officer', 1); assert.ok(r.ok); assert.equal(r.data.coins, 220); assert.equal(r.data.tools.officer, 1);
    assert.ok(!P.buy(r.data, 'tool', 'officer', 1).ok, 'double click'); assert.ok(!P.buy(rich, 'tool', 'officer', 3).ok); assert.ok(P.buy(r.data, 'tool', 'officer', 2).ok);
    assert.ok(!P.buy(rich, 'tool', 'wave', 1).ok, 'locked'); assert.ok(!P.buy(rich, 'tool', '__proto__', 1).ok); assert.ok(!P.buy({ coins: 10 }, 'skin', 'neon').ok); assert.ok(!P.buy({ coins: -5, tools: { officer: 99 } }, 'x', 'y').ok);
    r = P.buy(rich, 'skin', 'neon'); assert.ok(r.ok && r.data.skin === 'neon'); assert.ok(!P.buy(r.data, 'skin', 'neon').ok);
    assert.ok(P.equip(rich, { tools: ['officer', 'tow'] }).ok); assert.ok(!P.equip(rich, { tools: ['wave'] }).ok); assert.ok(!P.equip(rich, { skin: 'future' }).ok);
});
test('achievements: at least 20, ids unique, all checkable', () => {
    assert.ok(P.ACHIEVEMENTS.length >= 20); assert.equal(new Set(P.ACHIEVEMENTS.map(a => a.id)).size, P.ACHIEVEMENTS.length);
    const r = win('1-1').result; P.ACHIEVEMENTS.forEach(a => assert.equal(typeof a.check(P.normalize(null), r), 'boolean', a.id));
});
test('levels: action starts early where review 2 asked, 4-2 cannot be met by waiting', () => {
    ['1-5', '3-1', '3-6'].forEach(id => assert.equal(L.getLevel(id).events.find(e => e.t === 'platoon').at, 6, id));
    assert.deepEqual(L.getLevel('4-2').goal, { type: 'combo', n: 12 });
});
test('daily: first started run is ranked, real time required, practice never ranks', () => {
    const seed = G._internal.dailySeed('2026-12-19'), g = A.playRun({ mode: 'daily', seed, tools: [] }, 'clumsy').game, ms = g.tick / 30 * 1000;
    const open = { daily: { open: { date: '2026-12-19', runId: 'run-ranked', at: now.getTime() - ms - 500 } } };
    const d = G.recordResult(open, post({ game: g }, 'run-ranked'), ctx); assert.equal(d.daily.last.score, C.result(g).score); assert.ok(d.lastResult.ranked); assert.equal(d.daily.streak, 1);
    assert.equal(G._internal.dailyEntry('2026-12-19')(d).score, d.daily.last.score); assert.equal(G._internal.dailyEntry('2026-12-20')(d), null);
    assert.throws(() => G.recordResult(null, post({ game: g }, 'run-nostart'), ctx), /ยังไม่ได้เริ่ม/);
    assert.throws(() => G.recordResult(open, post({ game: g }, 'run-other1'), ctx), /จัดอันดับให้จบ/);
    const slow = JSON.parse(key(open)); slow.daily.open.at = now.getTime() - 79 * 60000; assert.equal(G.recordResult(slow, post({ game: g }, 'run-ranked'), ctx).lastResult.ranked, true, 'the same deadline for every run');
    slow.daily.open.at -= 2 * 60000; const late = G.recordResult(slow, post({ game: g }, 'run-ranked'), ctx);
    assert.equal(late.lastResult.ranked, false); assert.ok(late.daily.last.abandoned); assert.equal(late.daily.last.late, true); assert.equal(G._internal.dailyEntry('2026-12-19')(late), null);
    const p = G.recordResult(d, post({ game: g }, 'run-practice'), ctx); assert.equal(p.lastResult.ranked, false); assert.equal(p.lastResult.coins - p.lastResult.achievements.length * 20, 0);
    assert.throws(() => G.recordResult({ daily: { open: { date: '2026-12-19', runId: 'run-ranked', at: now.getTime() - 5000 } } }, post({ game: g }, 'run-ranked'), ctx), /เร็วเกิน/);
    assert.throws(() => G.recordResult(null, post({ game: g }, 'run-oldday'), { playerId: 'p', now: new Date('2026-12-25T05:00:00Z') }), /หมดเวลา/);
});
test('replay is chunked: the event loop keeps running', async () => {
    const body = C.exportRun(LONG.game, 'run-longone'); let worst = 0, last = performance.now(), beats = 0;
    const timer = setInterval(() => { const t = performance.now(); worst = Math.max(worst, t - last); last = t; beats++; }, 1);
    const [a, b] = await Promise.allSettled([G.verifyResult(null, body, ctx), G.verifyResult(null, { ...body, runId: 'run-second1' }, ctx)]); clearInterval(timer);
    console.log(`    longest pause ${worst.toFixed(0)} ms over ${beats} beats`);
    assert.equal(a.status, 'fulfilled'); assert.equal(b.status, 'rejected', 'one replay per player at a time'); assert.equal(b.reason.retry, true); assert.equal(b.reason.status, 429); assert.ok(worst < 120);
    const data = G.recordResult(null, body, { ...ctx, verified: a.value }); assert.equal(data.endless.best, C.result(LONG.game).score); assert.equal(G.leaderboardEntry(data).score, data.endless.best);
    assert.equal(await G.verifyResult(data, body, ctx), null, 'duplicate skips the replay');
});

// ---------- รอบจัดอันดับ: เส้นตาย จุดเก็บที่ตรวจแล้ว และคิวตรวจ (เรียก route ตรงๆ ไม่เปิดเซิร์ฟเวอร์) ----------
const RealDate = Date, MIN = 60000, SVC = require.resolve('../games/solo/traffic');
/** บริการหนึ่งชุด · boot() ซ้ำ = server เริ่มใหม่ (โค้ดใหม่ ข้อมูลเดิม) · at(ms) = เวลาปัจจุบัน */
function service(start) {
    const rows = new Map(), logs = [], s = { rows, logs, ticks: 0 };
    let off = 0, api, routes;
    global.Date = class extends RealDate { constructor(...a) { if (a.length) super(...a); else super(RealDate.now() + off); } static now() { return RealDate.now() + off; } };
    s.now = () => RealDate.now() + off;
    s.at = ms => { off = ms - RealDate.now(); };
    const store = { getData: id => (rows.has(id) ? rows.get(id).data : null), setData: (id, g, d) => { rows.set(id, { playerId: id, data: JSON.parse(JSON.stringify(d)) }); }, listGame: () => [...rows.values()] };
    s.boot = secret => {
        const old = process.env.TRAFFIC_DAILY_SECRET; if (secret) process.env.TRAFFIC_DAILY_SECRET = secret;
        const cached = require.cache[SVC]; delete require.cache[SVC]; api = require(SVC); require.cache[SVC] = cached;
        if (secret) { if (old === undefined) delete process.env.TRAFFIC_DAILY_SECRET; else process.env.TRAFFIC_DAILY_SECRET = old; }
        routes = {}; api.registerRoutes({ use() {}, get: (p, h) => { routes['GET ' + p] = h; }, post: (p, h) => { routes['POST ' + p] = h; } }, { getPlayerId: r => r.pid, soloStats: store, rateLimit: () => true, ensurePersistedPlayer: async () => {}, log: (p, m, t, x) => logs.push(x), adminLog() {}, isSiteAdmin: () => false, leaderboard: f => [...rows.values()].map(r => ({ id: r.playerId, ...f(r.data) })).filter(x => x.score !== undefined) });
    };
    s.call = (m, p, pid, body) => new Promise((ok, no) => { const res = { code: 200, set() {}, status(c) { this.code = c; return this; }, json(j) { ok(Object.assign(JSON.parse(JSON.stringify(j)), { code: this.code })); } }; Promise.resolve(routes[m + ' ' + p]({ pid, body, is: () => true }, res)).catch(no); });
    s.send = async (pid, body) => { const when = new Date(), verified = await api.verifyResult(store.getData(pid), body, { playerId: pid, now: when }), d = api.recordResult(store.getData(pid), body, { playerId: pid, now: when, verified }); store.setData(pid, 'traffic', d); return d; };
    s.data = id => rows.get(id).data;
    s.close = () => { global.Date = RealDate; };
    s.lives = () => api._internal.lives; s.boot(); s.at(start); return s;
}
const svcTest = (name, start, fn) => test(name, async () => { const s = service(new RealDate(start).getTime()); s.t0 = new RealDate(start).getTime(); try { await fn(s); } finally { s.close(); } });
const rest = () => new Promise(r => setTimeout(r, 40));
/** เริ่มรอบจัดอันดับ แล้วคืนรอบเต็มที่บอทเล่น */
async function begin(s, pid, runId) { const x = await s.call('POST', '/daily/start', pid, { runId }); assert.equal(x.ranked, true); return A.playRun({ mode: 'daily', seed: x.seed, tools: ['calm'] }, 'clumsy').game; }
const cpAt = (g, runId, tick, from = 0) => ({ runId, tools: ['calm'], tick, from, log: g.log.filter(e => e[0] < tick).slice(from) });
const pointScore = (g, tick) => C.replay({ mode: 'daily', seed: g.seed, tools: ['calm'], toolLevels: {}, log: g.log.filter(e => e[0] < tick).concat([[tick, 6, 0]]) });
const savePoint = async (s, pid, g, runId, tick, from) => { s.at(s.t0 + tick / 30 * 1000 + 500); const r = await s.call('POST', '/daily/checkpoint', pid, cpAt(g, runId, tick, from)); assert.equal(r.code, 200); const done = () => { const cp = (s.data(pid).daily.open || {}).cp; return !tick || !cp || (cp.ok && cp.ok.tick >= tick); }; for (let i = 0; i < 25 && !done(); i++) await rest(); return r; }; // รอจน server ตรวจจุดนี้เสร็จ (หรือ 1 วิ ถ้าตรวจไม่ผ่าน)

svcTest('daily I1: the server never closes before the deadline the player was shown', '2026-12-19T05:00:00Z', async s => {
    const g = await begin(s, 'p', 'run-dl-1'), full = C.result(g).score, shown = s.t0 + g.tick / 30 * 1000 + 60 * MIN; // หน้าเว็บรุ่นก่อนบอกเวลานี้
    await savePoint(s, 'p', g, 'run-dl-1', 1200);
    s.at(shown - 5000); await s.call('GET', '/daily/leaderboard', 'other'); await rest();
    assert.equal((await s.send('p', C.exportRun(g, 'run-dl-1'))).daily.last.score, full, 'in time means the whole run counts');
    const s0 = s.t0 + 30 * MIN; s.at(s0); const x = await s.call('POST', '/daily/start', 'q', { runId: 'run-dl-2' }), end = s0 + x.windowSec * 1000;
    assert.equal(x.windowSec, (20 + 60) * 60, 'one deadline: longest run + an hour'); await s.call('POST', '/daily/checkpoint', 'q', { runId: 'run-dl-2', tools: [], tick: 0, from: 0, log: [] });
    s.at(end - 3000); const st = await s.call('GET', '/state', 'q'); assert.ok(Math.abs(st.daily.closesInMs - 3000) < 1000, 'the hub shows the same moment'); await rest(); assert.equal(s.data('q').daily.last, null);
    s.at(end + 1000); await s.call('GET', '/daily/leaderboard', 'other'); await rest(); assert.equal(s.data('q').daily.last.score, 0);
});
/** เปลี่ยนความยาวรถทีละแบบจนรอบเดิมเล่นซ้ำแล้วผิด (kind 'error') หรือได้คะแนนอื่นเงียบๆ (kind 'other') */
function breakEngine(g, tick, kind) {
    const good = pointScore(g, tick).result.score;
    for (const id of Object.keys(D.VEHICLES)) for (const k of [1.05, 1.1, 1.2, 1.4, 0.9, 0.8, 0.6]) {
        const v = D.VEHICLES[id], len = v.len; v.len = len * k; const undo = () => { v.len = len; }, r = pointScore(g, tick);
        if (kind === 'error' ? !r.ok : r.ok && r.result.score !== good) return undo;
        undo();
    }
    throw new Error('no engine change breaks this run');
}
for (const kind of ['error', 'other']) svcTest(`daily I2: an engine change (${kind}) keeps the score the server already verified`, '2026-12-19T05:00:00Z', async s => {
    const a = await begin(s, 'a', 'run-eng-1'), b = await begin(s, 'b', 'run-eng-2'), T = 6000, want = pointScore(a, T).result.score; assert.ok(want > 0);
    await savePoint(s, 'a', a, 'run-eng-1', T); await savePoint(s, 'b', b, 'run-eng-2', T);
    const undo = breakEngine(a, T, kind);
    try {
        s.boot(); s.at(s.t0 + a.tick / 30 * 1000 + 1000);
        const r = await s.call('POST', '/daily/close', 'a', {}); assert.equal(r.daily.result.score, want); assert.equal(r.daily.result.cut, true);
        const d = await s.send('b', C.exportRun(b, 'run-eng-2')); assert.equal(d.daily.last.score, want, 'the full run is not refused'); assert.equal(d.recent[0].cut, true);
    } finally { undo(); }
});
svcTest('daily I2: later points sent after an engine change never lower or lose the verified score', '2026-12-19T05:00:00Z', async s => {
    const g = await begin(s, 'a', 'run-eng-3'), want = pointScore(g, 6000).result.score; await savePoint(s, 'a', g, 'run-eng-3', 6000);
    const undo = breakEngine(g, 6000, 'error');
    try { s.boot(); await savePoint(s, 'a', g, 'run-eng-3', 7000, g.log.filter(e => e[0] < 6000).length); assert.equal((await s.call('POST', '/daily/close', 'a', {})).daily.result.score, want); } finally { undo(); }
});
svcTest('daily I2: a new daily secret does not touch runs already started', '2026-12-19T05:00:00Z', async s => {
    const g = await begin(s, 'a', 'run-sec-1'); await savePoint(s, 'a', g, 'run-sec-1', 1500); s.boot('another-secret'); s.at(s.t0 + g.tick / 30 * 1000 + 1000);
    const st = await s.call('GET', '/state', 'a'); assert.equal(st.daily.seed, null); assert.ok(!JSON.stringify(st).includes(g.seed), 'the seed stays hidden while the run is open');
    assert.equal((await s.send('a', C.exportRun(g, 'run-sec-1'))).daily.last.score, C.result(g).score);
});
svcTest('daily I2: verifying as the run goes costs one replay in total', '2026-12-19T05:00:00Z', async s => {
    const real = C.createReplay; let ticks = 0;
    C.createReplay = (...a) => { const r = real(...a), run = r.run; r.run = n => { const t = r.game ? r.game.tick : 0, out = run(n); ticks += r.game ? r.game.tick - t : 0; return out; }; return r; };
    try {
        const g = await begin(s, 'a', 'run-cost-1'); let from = 0, last = 0;
        for (let t = 450; t < g.tick; t += 450) { from = (await savePoint(s, 'a', g, 'run-cost-1', t, from)).have; last = t; }
        assert.ok(last >= 1800); assert.equal((await s.call('POST', '/daily/close', 'a', {})).daily.result.score, pointScore(g, last).result.score);
        assert.ok(ticks <= last + 500, `${ticks} ticks replayed for a run of ${last}`); console.log(`    ${last / 450} points, ${ticks} ticks replayed for a run of ${last}`);
    } finally { C.createReplay = real; }
});
svcTest('daily I3: back the next day, the first load already has what yesterday counted', '2026-12-19T16:30:00Z', async s => { // 23:30 น.
    const g = await begin(s, 'a', 'run-day-1'), T = 1200; await savePoint(s, 'a', g, 'run-day-1', T);
    s.at(s.t0 + 40 * MIN); let st = await s.call('GET', '/state', 'a'); assert.equal(st.daily.date, '2026-12-20'); assert.equal(st.daily.previous.savedTicks, T, 'still open: say so'); assert.equal(st.daily.started, false);
    s.at(s.t0 + 9 * 60 * MIN); st = await s.call('GET', '/state', 'a');
    assert.equal(st.data.daily.last.date, '2026-12-19'); assert.equal(st.data.daily.last.score, pointScore(g, T).result.score); assert.equal(st.data.daily.last.ticks, T); assert.ok(!st.data.daily.last.told); assert.equal(st.daily.previous, null);
    assert.equal((await s.call('POST', '/daily/seen', 'a', { date: '2026-12-19' })).data.daily.last.told, true); assert.equal((await s.call('GET', '/state', 'a')).data.daily.last.told, true, 'told once, on any device');
});
test('daily M1: ending the run is never refused by the tap limits', () => {
    const g = C.createGame({ mode: 'daily', seed: 'daily-2026-12-19-abcdef12', tools: [] }); for (let i = 0; i < 60; i++) C.step(g);
    let n = 0; for (let i = 0; i < 40; i++) if (C.act(g, 'tap', g.nodes.findIndex(x => x.open && !x.passive))) n++;
    assert.equal(n, C.BURST); assert.equal(C.act(g, 'end'), true); assert.ok(C.replay(C.exportRun(g, 'run-burst1')).ok);
    const h = C.createGame({ mode: 'daily', seed: 'daily-2026-12-19-abcdef12', tools: [] }); h.log = Array.from({ length: C.MAX_ACTIONS }, () => [0, 0, 0]); h.tick = 5000; assert.equal(C.act(h, 'tap', 0), false); assert.equal(C.act(h, 'end'), true);
    const run = { mode: 'daily', seed: 'x', tools: [], log: h.log }; assert.equal(C.checkRun(run), null); run.log = run.log.concat([[5000, 6, 0]]); assert.equal(C.checkRun(run), 'bad-log');
});
svcTest('daily M1: twelve taps right before a save still count', '2026-12-19T05:00:00Z', async s => {
    const x = await s.call('POST', '/daily/start', 'a', { runId: 'run-burst-2' }), g = C.createGame({ mode: 'daily', seed: x.seed, tools: ['calm'] }); while (g.score < 50) C.step(g);
    for (let i = 0; i < 20; i++) C.act(g, 'tap', g.nodes.findIndex(n => n.open && !n.passive)); assert.ok(g.log.length >= C.BURST);
    s.at(s.t0 + g.tick / 30 * 1000 + 500); await s.call('POST', '/daily/checkpoint', 'a', { runId: 'run-burst-2', tools: ['calm'], tick: g.tick, from: 0, log: g.log }); await rest();
    assert.equal((await s.call('POST', '/daily/close', 'a', {})).daily.result.score, g.score);
});
svcTest('daily M2: a live run is never closed by another device without asking', '2026-12-19T05:00:00Z', async s => {
    const g = await begin(s, 'a', 'run-two-1'); await savePoint(s, 'a', g, 'run-two-1', 900);
    const r = await s.call('POST', '/daily/start', 'a', { runId: 'run-two-2' }); assert.equal(r.code, 409); assert.equal(r.confirm, true); assert.equal(r.daily.savedTicks, 900); assert.equal(s.data('a').daily.last, null);
    assert.equal((await s.call('POST', '/daily/start', 'a', { runId: 'run-two-2', drop: true })).daily.result.score, pointScore(g, 900).result.score);
    await s.call('POST', '/daily/start', 'b', { runId: 'run-two-3' }); assert.equal((await s.call('POST', '/daily/start', 'b', { runId: 'run-two-4' })).code, 409, 'nothing saved yet, still ask'); assert.equal((await s.call('POST', '/daily/start', 'b', { runId: 'run-two-4', drop: true })).ranked, true);
});
svcTest('daily practice: the flag never starts a ranked run, a page without it keeps working', '2026-12-19T16:50:00Z', async s => { // 23:50 น.
    const start = (pid, runId, x) => s.call('POST', '/daily/start', pid, { runId, ...x }), g = await begin(s, 'a', 'run-prac-1'); await savePoint(s, 'a', g, 'run-prac-1', 900);
    let r = await start('a', 'run-prac-2', { practice: true }); assert.equal(r.code, 409); assert.equal(r.confirm, true, 'a live run still asks first');
    r = await start('a', 'run-prac-2', { practice: true, drop: true }); assert.equal(r.ranked, false); assert.equal(r.daily.result.score, pointScore(g, 900).result.score);
    r = await start('a', 'run-prac-3', { practice: true }); assert.equal(r.ranked, false); assert.ok(r.seed); assert.ok(r.daily.dayEndsInMs > 0 && r.daily.dayEndsInMs <= 10 * MIN);
    await begin(s, 'b', 'run-prac-4'); r = await start('b', 'run-prac-5', { practice: true, drop: true }); assert.equal(r.code, 409, 'nothing arrived yet: a restart is ranked, so it is not practice'); assert.equal(s.data('b').daily.open.runId, 'run-prac-4');
    s.at(s.t0 + 11 * MIN); // 00:01 น. วันใหม่
    for (const drop of [false, true]) { r = await start('a', 'run-prac-6', { practice: true, drop }); assert.equal(r.code, 409); assert.equal(r.newDay, true); assert.equal(r.daily.date, '2026-12-20'); assert.equal(r.daily.started, false); assert.ok(!r.seed && !r.daily.seed, 'the new city stays secret'); }
    assert.notEqual(s.data('a').daily.open && s.data('a').daily.open.date, '2026-12-20'); assert.equal(s.data('a').daily.last.date, '2026-12-19');
    assert.equal((await start('a', 'run-prac-7')).ranked, true, 'old pages send no flag');
});
/** เล่นจบและส่งผลปกติ โดยมีจุดเก็บที่ตรวจแล้วก่อนจบ */
async function finish(s, pid, runId, x = {}) {
    const r = await s.call('POST', '/daily/start', pid, { runId, ...x }); assert.equal(r.ranked, true); const g = A.playRun({ mode: 'daily', seed: r.seed, tools: ['calm'] }, 'clumsy').game, t0 = s.t0;
    s.t0 = s.now(); await savePoint(s, pid, g, runId, g.tick - 3); s.at(s.t0 + g.tick / 30 * 1000 + 1000); const d = await s.send(pid, C.exportRun(g, runId)); s.t0 = t0; assert.equal(d.daily.last.score, C.result(g).score); return d.daily.last.score;
}
const ended = async (s, pid, runId, how) => { // จบวันแรกแต่ละทาง โดยรอบในหน่วยความจำยังอยู่ก่อนจบ
    if (how === 'result') return finish(s, pid, runId);
    const g = await begin(s, pid, runId); await savePoint(s, pid, g, runId, 3000); const score = pointScore(g, 3000).result.score;
    if (how === 'close') await s.call('POST', '/daily/close', pid, {}); else if (how === 'drop') await s.call('POST', '/daily/start', pid, { runId: 'run-other-1', drop: true });
    else { s.at(s.t0 + 81 * MIN); await s.call('GET', how === 'sweep' ? '/daily/leaderboard' : '/state', how === 'sweep' ? 'zz' : pid); await rest(); await rest(); }
    assert.equal(s.data(pid).daily.last.score, score, how); return score;
};
for (const how of ['result', 'close', 'drop', 'sweep', 'state']) svcTest(`daily N1: yesterday's runId (${how}) is refused today and brings no score`, '2026-12-19T05:00:00Z', async s => {
    const score = await ended(s, 'a', 'run-reuse-1', how); assert.ok(score > 300); assert.equal(s.lives().size, 0, 'nothing stays in memory'); s.at(s.t0 + 1440 * MIN);
    const r = await s.call('POST', '/daily/start', 'a', { runId: 'run-reuse-1' }); assert.equal(r.code, 409); assert.equal(r.used, true); assert.ok(!r.seed);
    s.at(s.t0 + 1440 * MIN + 1000); assert.equal((await s.call('POST', '/daily/checkpoint', 'a', { runId: 'run-reuse-1', tools: [], tick: 30, from: 0, log: [] })).open, false);
    await rest(); await s.call('POST', '/daily/close', 'a', {}); assert.equal(s.data('a').daily.last.date, '2026-12-19', 'nothing counted today');
    assert.equal((await s.call('POST', '/daily/start', 'a', { runId: 'run-reuse-2' })).ranked, true, 'a new id starts normally');
});
svcTest('daily N1: even if the used id is forgotten, the game in memory belongs to one start', '2026-12-19T05:00:00Z', async s => {
    await finish(s, 'a', 'run-forget-1'); s.at(s.t0 + 1440 * MIN); const row = s.data('a'); row.recent = []; delete row.daily.open; // ตกจากรายการ 60 รอบล่าสุด
    assert.equal((await s.call('POST', '/daily/start', 'a', { runId: 'run-forget-1' })).ranked, true);
    s.at(s.t0 + 1440 * MIN + 1000); await s.call('POST', '/daily/checkpoint', 'a', { runId: 'run-forget-1', tools: [], tick: 30, from: 0, log: [] }); for (let i = 0; i < 25 && !s.data('a').daily.open.cp.ok; i++) await rest();
    assert.equal(s.data('a').daily.open.cp.ok.result.ticks, 30); const r = await s.call('POST', '/daily/close', 'a', {}); assert.equal(r.daily.result.ticks, 30); assert.equal(r.daily.result.score, 0);
});
svcTest('daily N1: an unanswered start from yesterday still works today', '2026-12-19T05:00:00Z', async s => { // คำตอบหาย ยังไม่เคยเล่น: หน้าเก่าส่ง runId เดิมเสมอ
    await s.call('POST', '/daily/start', 'a', { runId: 'run-lost-1' }); s.at(s.t0 + 1440 * MIN); const r = await s.call('POST', '/daily/start', 'a', { runId: 'run-lost-1' }); assert.equal(r.ranked, true); assert.equal(r.daily.date, '2026-12-20');
});
svcTest('daily N1: two players with the same runId keep their own runs', '2026-12-19T05:00:00Z', async s => {
    const a = await begin(s, 'a', 'run-same-1'), b = await begin(s, 'b', 'run-same-1'); await savePoint(s, 'a', a, 'run-same-1', 6000); await savePoint(s, 'b', b, 'run-same-1', 900);
    assert.equal((await s.call('POST', '/daily/close', 'b', {})).daily.result.score, pointScore(b, 900).result.score); await savePoint(s, 'a', a, 'run-same-1', 6300, a.log.filter(e => e[0] < 6000).length);
    assert.equal(s.data('a').daily.open.cp.ok.tick, 6300); assert.equal((await s.call('POST', '/daily/close', 'a', {})).daily.result.score, pointScore(a, 6300).result.score);
});
svcTest('daily N2: results go ahead of forty checkpoint checks after a restart', '2026-12-19T05:00:00Z', async s => {
    const ids = Array.from({ length: 40 }, (_, i) => 'p' + i); let g; for (const id of ids) { const x = await s.call('POST', '/daily/start', id, { runId: 'run-many-' + id }); if (!g) g = A.playRun({ mode: 'daily', seed: x.seed, tools: ['calm'] }, 'clumsy').game; }
    const T = g.tick - 30, vs = Array.from({ length: 10 }, (_, i) => C.exportRun(A.playRun({ mode: 'campaign', levelId: '1-1', seed: 'v' + i, tools: [] }, 'expert').game, 'run-victim-' + i));
    s.boot(); s.at(s.t0 + T / 30 * 1000 + 500); await Promise.all(ids.map(id => s.call('POST', '/daily/checkpoint', id, cpAt(g, 'run-many-' + id, T))));
    const left = () => ids.filter(id => !s.data(id).daily.open.cp.ok).length; await Promise.all(vs.map((v, i) => s.send('victim' + i, v))); // ต้องไม่มีใครได้ 503
    assert.ok(left() >= 30, `${left()} checks were still waiting when the results were in`); for (let i = 0; i < 400 && left(); i++) await rest(); assert.equal(left(), 0, 'every check is still done');
});
svcTest('daily N3: an outdated page is told to reload', '2026-12-19T05:00:00Z', async s => {
    const g = await begin(s, 'a', 'run-old-1'); await savePoint(s, 'a', g, 'run-old-1', 900); assert.match((await s.call('POST', '/daily/start', 'a', { runId: 'run-old-2' })).error, /โหลดหน้าใหม่/);
});
svcTest('daily M3: a day that ends at 0 says that nothing was saved', '2026-12-19T05:00:00Z', async s => {
    const g = await begin(s, 'a', 'run-zero-1'); await savePoint(s, 'a', g, 'run-zero-1', 0); const r = await s.call('POST', '/daily/start', 'a', { runId: 'run-zero-2', drop: true });
    assert.equal(r.daily.result.score, 0); assert.equal(r.daily.result.empty, true);
});
svcTest('daily M5: thirty reloads on an expired run check it once and block nobody', '2026-12-19T05:00:00Z', async s => {
    const g = await begin(s, 'a', 'run-many-1'), h = await begin(s, 'b', 'run-many-2'); await savePoint(s, 'a', g, 'run-many-1', 3000);
    const row = s.data('a'); delete row.daily.open.cp.ok; s.boot(); // ยังไม่ได้ตรวจ: ต้องเล่นซ้ำตอนปิด
    const real = C.createReplay; let n = 0; C.createReplay = (...a) => { n++; return real(...a); };
    try {
        s.at(s.t0 + 79 * MIN); const body = C.exportRun(h, 'run-many-2'); s.at(s.t0 + 79.9 * MIN); s.data('a').daily.open.at -= MIN;
        const all = Array.from({ length: 30 }, () => s.call('GET', '/state', 'a')); const d = await s.send('b', body); await Promise.all(all); await rest();
        assert.equal(d.daily.last.score, C.result(h).score); assert.equal(s.data('a').plays, 1); assert.equal(n, 2, 'one check per player');
    } finally { C.createReplay = real; }
});

(async () => {
    const t = Date.now();
    for (const [name, fn] of tests.filter(x => !ONLY || x[0].includes(ONLY))) {
        try { await fn(); passed++; console.log('  ok ' + name); } catch (error) { console.error('  FAIL ' + name + '\n', error.stack || error); process.exitCode = 1; }
    }
    console.log(`traffic engine: ${passed}/${tests.length} in ${((Date.now() - t) / 1000).toFixed(1)} s`);
})();

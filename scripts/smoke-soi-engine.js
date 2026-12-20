#!/usr/bin/env node
/**
 * ศึกปากซอย — เครื่องเกมล้วน (ไม่เปิดเซิร์ฟเวอร์): ข้อมูลครบ, กำหนดแน่นอน, replay ตรง, ของปลอมโดนปฏิเสธ, กติการายวัน, ความยากมีจริง
 *   SOI_FULL=1  เพิ่มการวัดยาว (ราว 15 นาที): ทุกโปรไฟล์ทุกด่าน + ปิดของทีละอย่างแล้วต้องเห็นผล
 */
const assert = require('assert/strict');
const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');
const D = require('../public/js/solo/soi-defs');
const S = require('../public/js/solo/soi-stages');
const C = require('../public/js/solo/soi-core');
const P = require('../public/js/solo/soi-progress');
const A = require('./soi-autoplayer');
const soi = require('../games/solo/soi');

const FULL = process.env.SOI_FULL === '1', t0 = Date.now();
const step = name => console.log(`  ${name} (${((Date.now() - t0) / 1000).toFixed(1)}s)`);
const rejects = (fn, why) => { let e = null; try { fn(); } catch (x) { e = x; } assert.ok(e, why); assert.ok(!e.retry, why + ' must be final'); assert.match(e.message, /[ก-๙]/, why); };

// ---------- ข้อมูลครบและไม่พึ่งของที่ไม่แน่นอน ----------
for (const f of ['defs', 'stages', 'core', 'auto']) {
    const src = fs.readFileSync(path.join(__dirname, `../public/js/solo/soi-${f}.js`), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*$/gm, '');
    assert.ok(!/Math\.(random|sin|cos|tan|atan2?|pow|exp|log)\b|new Date|Date\.now|performance\.|[\w)] *\*\* *[\w(]/.test(src), `soi-${f}.js must stay deterministic`);
}
assert.equal(D.UNIT_IDS.length, 24); assert.equal(D.ENEMY_IDS.length, 18); assert.equal(D.BOSS_IDS.length, 6); assert.equal(S.STAGES.length, 50);
assert.ok(D.RELIC_IDS.length >= 30); assert.ok(P.ACHIEVEMENTS.length >= 25);
const skillIds = [];
D.UNIT_IDS.forEach(id => { const u = D.UNITS[id]; assert.equal(new Set(u.names).size, 4); D.SLOTS.forEach(s => { assert.ok(u[s].title && u[s].desc, id + s); skillIds.push(u[s].id); }); });
assert.equal(new Set(skillIds).size, 96, 'every unit ability is its own');
D.BOSS_IDS.forEach(id => assert.ok(D.BOSSES[id].phases.length >= 2, id));
S.STAGES.forEach((s, i) => { assert.equal(s.goals.length, 3, s.id); if (i && !s.boss) assert.ok(Object.keys(s.tw).length, s.id + ' needs a twist'); Object.keys(s.tw).forEach(t => assert.ok(D.TWISTS[t], t)); s.goals.slice(1).forEach(g => assert.ok(g.n > 0 || g.t === 'rage' || g.t === 'stolen', s.id + ' trivial goal ' + g.t)); assert.ok(S.getStage(s.id, true).k > s.k * 0.9, s.id + ' hard'); });
assert.equal(S.getStage('__proto__'), null);
step('data');

// ---------- กำหนดแน่นอน + replay ----------
const daily = seed => Object.assign({ mode: 'daily', seed }, S.dailySetup(seed, C.hashString(seed)));
const samples = [A.loadout(S.getStage('2-6')), A.loadout(S.getStage('5-10')), A.loadout(S.getStage('4-4', true)), A.ranked('tower', 'tower-smoke', 1), daily('daily-smoke')];
samples.forEach((cfg, n) => {
    const seed = cfg.seed || 'det' + n, a = A.play(cfg, 'expert', seed), b = A.play(cfg, 'expert', seed);
    assert.equal(C.snapshot(a.game), C.snapshot(b.game), 'same seed, same battle');
    const run = JSON.parse(JSON.stringify(C.exportRun(a.game, 'smoke-run'))); assert.equal(C.checkRun(run), null); assert.ok(JSON.stringify(run).length < 95000, 'fits the JSON body limit');
    for (const size of [1e6, 37]) { const r = C.createReplay(run); while (!r.run(size)); assert.equal(r.error, null); assert.equal(C.snapshot(r.game), C.snapshot(a.game), 'replay equals the battle'); assert.deepEqual(C.result(r.game), a.result); }
    const moved = JSON.parse(JSON.stringify(run)), i = moved.log.findIndex(x => x[1] === 0); moved.log[i][2] = moved.log[i][2] ? 0 : 1; moved.log[i][0] = Math.max(0, moved.log[i][0] - 1);
    const r = C.createReplay(moved); while (!r.run(5000)); assert.ok(r.error || C.snapshot(r.game) !== C.snapshot(a.game), 'an edited log never gives the same result');
});
{ // คิดราคาเล่นซ้ำ: รอบยาวสุดต้องไม่แพงเกิน
    const g = C.createGame(A.ranked('tower', 'tower-cost', 0)), t = process.hrtime.bigint(); let n = 0; while (!g.over && n < 20000) { if (g.offer) C.act(g, 'relic', 0); C.step(g); n++; }
    assert.ok(Number(process.hrtime.bigint() - t) / n < 400000, 'a tick stays cheap');
}
step('determinism and replay');

{ // เลเวลรถเข็น + เวลาที่เหลือ
    const g = C.createGame({ mode: 'campaign', stageId: '2-1', seed: 'cart', deck: ['dog', 'cat'], dish: 'chilli', ability: 'airhorn', units: {}, parts: {} });
    let last = C.cartInfo(g), rl = C.shotReload(g); assert.equal(last.level, 1); g.money = 0; assert.equal(C.act(g, 'upgrade', 0), false, 'no money, no upgrade');
    while (last.next) {
        g.money = last.price; assert.ok(C.cartInfo(g).can); assert.ok(C.act(g, 'upgrade', 0)); C.step(g); const now = C.cartInfo(g);
        assert.equal(now.level, last.level + 1); assert.equal(now.now.title, last.next.title); assert.equal(g.cartMax, last.next.cartMax); assert.ok(now.now.income > last.now.income); assert.ok(C.shotReload(g) <= rl);
        last = now; rl = C.shotReload(g);
    }
    assert.equal(last.price, null); assert.equal(last.now.gun, 2); assert.equal(g.shotMax, D.SHOT.max + 1);
    const cd = C.cooldowns(g); assert.ok(cd.shot.left > 0 && cd.shot.frac >= 0 && cd.shot.frac <= 1 && cd.cards.length === 2);
}
step('cart levels');

{ // สองจาน: สลับไม่แตะกระสุน/เวลาเติม, ลูกที่ลอยอยู่ยังเป็นจานเดิม, เล่นซ้ำตรง, เซฟเก่ายังโหลด, ของปลอมไม่ผ่าน
    const cfg = { mode: 'campaign', stageId: '2-1', seed: 'swap', deck: ['dog', 'cat'], dish: 'chilli', dish2: 'ice', dishLv: 1, dishLv2: 2, ability: 'airhorn', units: {}, parts: {} }, g = C.createGame(cfg), hits = [];
    const tick = n => { while (n--) { C.step(g); g.events.forEach(e => { if (e.t === 'splat') hits.push(e.dish); }); } };
    tick(30); const aim = C.solveAim(g, 0, 600); assert.ok(C.act(g, 'fire', C.encodeFire(aim.angle, aim.power)));
    tick(3); const was = [g.shots, g.shotT]; assert.ok(C.act(g, 'swap')); assert.deepEqual([g.shots, g.shotT], was, 'a swap keeps the reload'); assert.equal(g.dish.id, 'ice'); assert.equal(g.dishLv, 2);
    tick(150); assert.equal(hits[0], 'chilli', 'a flying shell keeps its dish'); assert.ok(C.act(g, 'fire', C.encodeFire(aim.angle, aim.power))); tick(100); assert.equal(hits[1], 'ice');
    const one = C.createGame(Object.assign({}, cfg, { dish2: undefined })); assert.equal(C.act(one, 'swap'), false); const early = C.createGame(Object.assign({}, cfg, { stageId: '1-2' })); assert.equal(early.dishes.length, 1, 'the second dish opens at 1-5');
    assert.equal(C.checkRun(Object.assign({ runId: 'x', log: [[5, 7, 0]] }, cfg)), null); assert.equal(C.checkRun(Object.assign({ log: [] }, cfg, { dish2: 'chilli' })), 'kit'); assert.equal(C.checkRun(Object.assign({ log: [] }, cfg, { dish2: '__proto__' })), 'kit');
    const old = P.normalize({ plays: 3, dish: 'chilli' }); assert.equal(old.dish2, null, 'nothing else unlocked yet'); const stages = {}; S.STAGES.slice(0, 8).forEach(s => { stages[s.id] = { wins: 1, stars: 1, goals: [1, 0, 0] }; });
    const vet = P.normalize({ plays: 9, stages, dish: 'ice' }); assert.equal(vet.dish, 'ice'); assert.equal(vet.dish2, 'chilli', 'an old save gets a second dish'); const sw = P.equip(vet, { dish: 'chilli' }).data; assert.deepEqual([sw.dish, sw.dish2], ['chilli', 'ice'], 'choosing the other dish trades places');
    const req = { mode: 'campaign', stageId: '2-1', seed: 'q', deck: vet.deck, dish: 'ice', ability: 'airhorn' }; assert.equal(P.buildRun(vet, Object.assign({ dish2: 'chilli' }, req)).run.dish2, 'chilli'); assert.ok(P.buildRun(vet, Object.assign({ dish2: 'durian' }, req)).error); assert.ok(P.buildRun(vet, Object.assign({ dish2: 'chilli', dishLv2: 5 }, req)).error); assert.equal(P.buildRun(vet, req).run.dish2, undefined);
}
step('two dishes');

{ // ของขลังกลางศึก: สนามค้างระหว่างเลือก, สู้ต่อในศึกเดิม, เข้ากับสำรับ, เล่นซ้ำตรง, ไม่เลือก = ผลไม่ครบ
    const cfg = A.loadout(S.getStage('2-3')), run = () => { const g = C.createGame(Object.assign({}, cfg, { seed: 'pick' })), bot = A.PROFILES.expert('pick'); while (!g.offer && !g.over) { bot.tick(g); C.step(g); } return { g, bot }; };
    const { g, bot } = run(), twin = run().g; assert.ok(g.offer, 'an offer comes'); assert.deepEqual(g.offer, twin.offer, 'seeded'); assert.equal(g.offer.length, 3); g.offer.forEach(id => assert.ok(C.relicFit(g, id) > 0, id));
    const cut = C.createReplay(JSON.parse(JSON.stringify(C.exportRun(g, 'pick-run-1')))); while (!cut.run(5000)); assert.equal(cut.error, 'unfinished');
    const units = g.units.length, cart = g.cart, at = g.tick; assert.equal(C.step(g), false); assert.equal(g.tick, at, 'the field waits'); assert.equal(C.act(g, 'deploy', 0), false); assert.equal(C.act(g, 'swap'), false);
    for (let i = g.log.length; i < 40; i++) g.log.push([g.tick, 99, 0]); const real = g.log.filter(x => x[1] !== 99); assert.ok(C.act(g, 'relic', 1), 'tapping fast never blocks the choice'); g.log = real.concat([g.log[g.log.length - 1]]);
    assert.equal(g.units.length, units, 'the same battle goes on'); assert.equal(g.relics.length, 1); assert.equal(g.floor, 1); assert.ok(g.cart >= cart);
    while (!g.over) { bot.tick(g); C.step(g); } assert.ok(g.picks <= 2); const r = C.createReplay(JSON.parse(JSON.stringify(C.exportRun(g, 'pick-run-2')))); while (!r.run(5000)); assert.equal(r.error, null); assert.equal(C.snapshot(r.game), C.snapshot(g));
    const first = A.play(A.loadout(S.getStage('1-1')), 'expert', 'p').game; assert.equal(first.picks, 0, '1-1 has no choice yet'); S.STAGES.filter(s => s.index && !s.kit).forEach(s => assert.ok(A.play(A.loadout(s), 'expert', 'p').game.picks > 0, s.id + ' offers a choice'));
}
step('relic choice in a battle');

{ // ท่าจากการ์ด: 24 ท่าไม่ซ้ำ เห็นผลทุกท่า หลอดมาจากการสู้ ใช้ได้เมื่อเต็มและมีตัวอยู่ เล่นซ้ำตรง
    assert.deepEqual(Object.keys(D.CASTS).sort(), D.UNIT_IDS.slice().sort()); assert.equal(new Set(D.UNIT_IDS.map(u => D.CASTS[u].id)).size, 24);
    const field = (u, off, setup) => { // สนามเดียวกัน ต่างแค่ท่ามีผลหรือไม่
        const deck = [u, u === 'dog' ? 'cat' : 'dog', u === 'turtle' ? 'goat' : 'turtle'], g = C.createGame({ mode: 'campaign', stageId: '2-1', seed: 'cast', deck, dish: 'chilli', ability: 'airhorn', units: {}, parts: {}, off }), bot = A.PROFILES.nocast('c');
        for (let i = 0; i < 700 && !g.over; i++) { bot.tick(g); C.step(g); } let t = 0; while (!g.over && !C.castInfo(g, 0).alive && t++ < 600) { g.money = 500; C.act(g, 'deploy', 0); if (g.offer) C.act(g, 'relic', 3); C.step(g); }
        if (setup) setup(g); g.deck[0].charge = 100; return g;
    };
    D.UNIT_IDS.forEach(u => { const a = field(u, ['pick']), b = field(u, ['pick', 'cast:' + u]); assert.ok(C.castInfo(a, 0).ready, u + ' can cast'); [a, b].forEach(g => { const me = g.A.find(w => w.id === C.castInfo(g, 0).caster); g.B.forEach(w => { if (!w.fort) { w.lane = w.toLane = me.lane; w.x = me.x + 50; } }); g.A.forEach(w => { w.hp = Math.min(w.hp, w.maxHp * 0.4); }); g.money = 10; assert.ok(C.act(g, 'cast', 0), u); assert.ok(g.deck[0].charge < 100); g.deck[0].charge = 0; for (let i = 0; i < 60; i++) C.step(g); g.deck.forEach(c => { c.charge = 0; }); }); assert.notEqual(C.snapshot(a), C.snapshot(b), u + ' skill changes the battle'); });
    const still = C.createGame(Object.assign(A.loadout(S.getStage('2-1')), { seed: 'still', off: ['pick'] })); for (let i = 0; i < 200; i++) C.step(still); assert.ok(still.deck.every(c => c.charge === 0), 'time alone never charges'); still.deck[0].charge = 100; assert.equal(C.act(still, 'cast', 0), false, 'nobody on the field');
    const { game } = A.play(A.loadout(S.getStage('2-6')), 'expert', 'casts'); assert.ok(game.stats.casts > 0); const run = JSON.parse(JSON.stringify(C.exportRun(game, 'cast-run-1'))), r = C.createReplay(run); while (!r.run(5000)); assert.equal(r.error, null); assert.equal(C.snapshot(r.game), C.snapshot(game));
    const forged = JSON.parse(JSON.stringify(run)); forged.log.unshift([0, 8, 0]); const f = C.createReplay(forged); while (!f.run(5000)); assert.equal(f.error, 'rejected', 'an empty bar cannot cast'); assert.equal(C.checkRun(Object.assign({}, run, { log: [[0, 9, 0]] })), 'log');
    assert.equal(A.play(A.loadout(S.getStage('1-2')), 'expert', 'p').game.stats.casts, 0, 'skills open at 1-3');
}
{ const g = C.createGame(Object.assign(A.loadout(S.getStage('2-1')), { seed: 'dbg' })); assert.ok(C.act(g, 'dbgCharge')); assert.ok(g.debug && g.deck.every(c => c.charge === 100)); }
step('card skills');

// ---------- เปลี่ยนเฟสบอส: ข้ามไม่ได้ ท่าเปิดเฟสขึ้นเตือนเสมอ และขัดได้ ----------
D.BOSS_IDS.forEach(id => D.BOSSES[id].phases.slice(1).forEach(p => { assert.ok(p.moves.some(m => m.id === p.open), id + ' opens with its own move'); assert.ok(['cut', 'lane', 'tank', 'ice', 'hold'].includes(p.answer) && p.hint, id); }));
{
    /** เรียกบอสมากลางสนาม ตีแรงเกินจริงทุก tick */
    const duel = (id, mode) => {
        const g = C.createGame(Object.assign(A.loadout(S.getStage('5-2')), { seed: 'boss' + id, off: ['pick'] })), out = [];
        C.act(g, 'dbgSpawn', D.ENEMY_IDS.length + D.BOSS_IDS.indexOf(id)); const b = g.B.find(u => u.boss); b.x = b.homeX = 520;
        for (let i = 0; i < 4000 && !b.dead && !g.over; i++) {
            g.money = 600; g.cart = g.cartMax; if (i % 20 === 0) { C.act(g, 'deploy', (i / 20) % g.deck.length); C.act(g, 'dbgKill'); } if (i < 260) { C.step(g); out.push(...g.events); continue; }
            b.hp = Math.min(b.hp, (D.BOSSES[id].phases[b.phase + 1] || { at: 0 }).at * b.maxHp + 1); if (mode === 'cut' && b.guard > 0 && g.teles.some(t => t.open)) { g.abilityT = 0; g.ability = D.ABILITIES.airhorn; C.act(g, 'ability', 0); } C.step(g); out.push(...g.events);
        }
        return { g, b, out };
    };
    D.BOSS_IDS.forEach(id => {
        const { out } = duel(id), n = D.BOSSES[id].phases.length, ph = out.filter(e => e.t === 'phase'), end = out.filter(e => e.t === 'guardEnd' && e.n > 1);
        assert.deepEqual(ph.map(e => e.n), Array.from({ length: n - 1 }, (_, i) => i + 2), id + ': no phase is skipped, however hard the hit'); assert.equal(end.length, n - 1, id); end.forEach(e => assert.notEqual(e.how, 'time', id + ': the opening move always comes'));
        ph.forEach(e => assert.ok(out.some(t => t.t === 'tele' && t.open && t.kind === e.move && t.ticks >= D.GUARD.tele), id + ' shows ' + e.move));
    });
    const cut = duel('cable', 'cut'); assert.ok(cut.out.some(e => e.t === 'guardEnd' && e.how === 'break') && cut.g.stats.breaks > 0 && !cut.out.some(e => e.t === 'overload'), 'one horn during the warning cancels the attack');
}
step('boss phases');

// ---------- ลม ไฟดับ สายไฟ: มีทางแก้ที่เห็นผล ----------
{
    const run = (id, off, until, act) => { const g = C.createGame(Object.assign(A.loadout(S.getStage(id)), { seed: 'tw', off: ['pick'].concat(off) })), ev = []; while (g.tick < until && !g.over) { g.money = 600; g.cart = g.cartMax; if (g.tick % 25 === 0) for (let i = 0; i < 6; i++) C.act(g, 'deploy', i + 10 * (i % 2)); if (act) act(g); C.step(g); ev.push(...g.events); } return { g, ev }; };
    const loose = run('2-4', [], 1500), tight = run('2-4', [], 1500, g => { if (g.fx.windIn && g.fx.windNext < 0 && g.order !== 2) C.act(g, 'order', 2); });
    assert.ok(loose.g.stats.blownOurs > 0 && tight.g.stats.blownOurs < loose.g.stats.blownOurs / 2, 'holding braces against the gust'); assert.ok(tight.ev.some(e => e.t === 'brace'));
    const warns = loose.ev.filter(e => e.t === 'warn' && e.kind === 'wind'), gusts = loose.ev.filter(e => e.t === 'wind').slice(1); assert.ok(gusts.length); gusts.forEach((e, i) => assert.equal(e.v, warns[i].v, 'the forecast is true'));
    const shoot = g => { if (g.shots && g.wires && !g.wires.cool && g.B.some(u => u.lane === 1 && u.x > g.wires.x0 && u.x < g.wires.x1)) { const a = C.solveAim(g, 1, (g.wires.x0 + g.wires.x1) / 2); if (a) C.act(g, 'fire', C.encodeFire(a.angle, a.power)); } };
    const w = run('3-1', [], 1500, shoot); assert.ok(w.g.stats.zaps > 0 && w.ev.some(e => e.t === 'zap' && e.shot) && w.ev.some(e => e.t === 'wireReady'), 'shooting the wires sets them off, then they recharge');
}
{ // ไอน้ำ: ม่านบังตา ผีในม่านเห็นแค่ประชิด
    let fog = false, blind = 0, far = 0; const st = S.getStage('3-4'), g = C.createGame(Object.assign(A.loadout(st), { seed: 'fog', dish: 'chilli', dish2: 'ice' })), bot = A.PROFILES.expert('fog');
    while (!g.over) { bot.tick(g); C.step(g); g.zones.forEach(z => { if (z.kind === 'steam') fog = true; }); g.B.forEach(u => { if (u.blind > 1 && u.range > 90) { blind++; const v = u.tgt && g.A.find(w => w.id === u.tgt); if (v && u.wind === 1 && Math.abs(v.x - u.x) > 200) far++; } }); }
    assert.ok(fog && g.stats.steams > 0, 'chill on fire leaves a steam cloud'); assert.equal(far, 0, 'nobody shoots far from inside it');
}
step('wind, wires, steam');

// ---------- หอคอย: รอบหนึ่งจบใน 10-15 นาที และพักแล้วเล่นต่อได้ทุกชั้น ----------
{
    const mins = [], mid = l => l.slice().sort((a, b) => a - b)[l.length >> 1]; let g0 = null;
    for (let i = 0; i < 16; i++) { const g = A.play(A.ranked('tower', 'tower-' + i, i), 'expert', 'tower-' + i).game; mins.push(g.tick / C.HZ / 60); if (!g0 && g.floorsWon >= 5) g0 = g; }
    assert.ok(mid(mins) >= 7 && mid(mins) <= 15, 'tower median ' + mid(mins).toFixed(1) + ' min');
    const full = JSON.parse(JSON.stringify(C.exportRun(g0, 'tower-rest-1'))), end = C.result(g0); let floors = 0; // พักที่ทุกชั้น: สร้างใหม่จาก log ถึงตรงนั้น แล้วเล่นต่อ ต้องจบเหมือนเดิม
    for (const k of full.log.filter(a => a[1] === C.ACTIONS.relic).map(a => a[0])) {
        const g = C.createGame(full); let i = 0; const go = until => { while (!g.over && (g.tick < until || g.offer)) { while (i < full.log.length && full.log[i][0] === g.tick && (g.tick < until || full.log[i][1] === C.ACTIONS.relic)) { assert.ok(C.act(g, full.log[i][1], full.log[i][2])); i++; } if (!g.offer) C.step(g); else if (g.tick >= until) return; } };
        go(k); const saved = JSON.parse(JSON.stringify(C.exportRun(g, 'tower-rest-1'))), h = C.createGame(saved); let j = 0;
        while (h.tick < g.tick || j < saved.log.length) { while (j < saved.log.length && saved.log[j][0] === h.tick) { assert.ok(C.act(h, saved.log[j][1], saved.log[j][2])); j++; } if (h.tick < g.tick) C.step(h); }
        assert.equal(C.snapshot(h), C.snapshot(g)); for (; !h.over;) { while (i < full.log.length && full.log[i][0] === h.tick) { assert.ok(C.act(h, full.log[i][1], full.log[i][2])); i++; } if (!h.over) C.step(h); }
        assert.deepEqual(C.result(h), end); floors++;
    }
    assert.ok(floors >= 5);
}
step('tower length and resting');

// ---------- ของปลอม ----------
const day = new Date('2026-12-20T05:00:00Z'), ctx = { now: day };
const fresh = P.normalize(null), campaign = (data, stageId, seed, bot) => A.play(P.buildRun(data, { mode: 'campaign', stageId, seed, deck: data.deck, dish: 'chilli', ability: 'airhorn' }).run, bot || 'expert', seed);
let first = null; for (let i = 0; !first; i++) { const r = campaign(fresh, '1-1', 'w' + i); if (r.result.win) first = r; }
const good = C.exportRun(first.game, 'run-000001'), send = (data, patch, c) => soi.recordResult(data, Object.assign({}, good, patch), c || ctx);
const after = send(fresh, { score: 1e9, stars: 3 });
assert.equal(after.lastResult.score, first.result.score); assert.equal(after.plays, 1);
assert.equal(send(after, {}).coins, after.coins, 'a resent run is not counted again'); assert.ok(soi.isRepeat(after, good));
rejects(() => send(after, { runId: 'run-000002' }), 'same seed, new runId');
rejects(() => send(fresh, { units: { dog: { lv: 10, evo: 2, branch: 'A' } }, log: good.log, deck: ['dog'] }), 'claimed levels');
[{ deck: ['elephant'] }, { deck: ['dog', 'dog'] }, { deck: [] }, { deck: ['__proto__'] }, { stageId: '5-1' }, { stageId: 'constructor' }, { mode: 'hard' }, { mode: 'x' }, { seed: 'daily-2026-12-20-aaaaaaaaaa' }, { seed: 'tower-1' }, { seed: '../x' }, { log: null }, { log: [[1, 2]] }, { log: [[5, 0, 0], [4, 0, 0]] }, { log: [[1, 97, 0]] }, { log: [[1e9, 0, 0]] }, { runId: 'x' }, { runId: { a: 1 } }, { dish: 'durian' }, { dish: 'toString' }]
    .forEach((p, i) => rejects(() => send(fresh, Object.assign({ seed: 'forged-' + i }, p)), JSON.stringify(p)));
[null, 1, 'x', [], {}].forEach(b => rejects(() => soi.recordResult(fresh, b, ctx), 'body ' + JSON.stringify(b)));
step('forged results');

// ---------- ส่งพร้อมกัน / คิวตรวจ ----------
const concurrency = (async () => {
    const payload = Object.assign({}, good), v = await Promise.allSettled([soi.verifyResult(fresh, payload, { now: day, playerId: 'p1' }), soi.verifyResult(fresh, payload, { now: day, playerId: 'p1' })]);
    assert.equal(v.filter(x => x.status === 'fulfilled').length, 1); const no = v.find(x => x.status === 'rejected').reason; assert.equal(no.status, 429); assert.equal(no.retry, true);
    const crowd = await Promise.allSettled(Array.from({ length: 40 }, (_, i) => soi.verifyResult(fresh, payload, { now: day, playerId: 'q' + i }))); const refused = crowd.filter(x => x.status === 'rejected');
    assert.ok(refused.length && refused.every(x => x.reason.status === 503 && x.reason.retry)); assert.ok(crowd.some(x => x.status === 'fulfilled'));
    let late = 0, last = Date.now(); const beat = setInterval(() => { late = Math.max(late, Date.now() - last - 5); last = Date.now(); }, 5);
    const big = daily(soi._internal.dailySeed('2026-12-20')), run = C.exportRun(A.play(big, 'expert', big.seed).game, 'run-big001'); last = Date.now(); late = 0;
    const open = P.normalize(Object.assign({}, fresh, { daily: { open: { date: '2026-12-20', runId: 'run-big001', at: day.getTime(), seed: big.seed } } }));
    await soi.verifyResult(open, run, { now: new Date(day.getTime() + 3600000), playerId: 'big' }); clearInterval(beat); assert.ok(late < 80, 'checking a long run leaves the server responsive, worst gap ' + late + ' ms');

    // ---------- รายวัน ----------
    const seed = soi._internal.dailySeed('2026-12-20'), idle = C.exportRun(A.play(daily(seed), 'idle', seed).game, 'run-daily1'), at = ms => ({ now: new Date(day.getTime() + ms) });
    const withOpen = (date, when) => P.normalize(Object.assign({}, fresh, { daily: { open: { date, runId: 'run-daily1', at: when, seed: soi._internal.dailySeed(date) } } }));
    rejects(() => soi.recordResult(fresh, idle, at(0)), 'a run needs a start'); rejects(() => soi.recordResult(withOpen('2026-12-20', day.getTime()), idle, at(1000)), 'too fast');
    rejects(() => soi.recordResult(withOpen('2026-12-20', day.getTime()), Object.assign({}, idle, { runId: 'run-daily9' }), at(600000)), 'practice waits for the ranked run');
    const done = soi.recordResult(withOpen('2026-12-20', day.getTime()), idle, at(600000)); assert.equal(done.lastResult.ranked, true); assert.equal(done.daily.streak, 1);
    assert.equal(soi.recordResult(withOpen('2026-12-20', day.getTime()), idle, at(77 * 60000)).daily.last.late, true);
    // เริ่ม 23:55 จบ 00:05 เวลาไทย: ยังนับเป็นของวันที่เริ่ม · วันก่อนหน้านั้นหมดเวลา
    const eve = Date.parse('2026-12-20T16:55:00Z'); assert.equal(P.bangkokDate(new Date(eve)), '2026-12-20'); assert.equal(P.bangkokDate(new Date(eve + 600000)), '2026-12-21');
    const over = soi.recordResult(withOpen('2026-12-20', eve), idle, { now: new Date(eve + 600000) }); assert.equal(over.lastResult.ranked, true); assert.equal(over.daily.lastDate, '2026-12-20');
    rejects(() => soi.recordResult(withOpen('2026-12-20', eve), idle, { now: new Date(eve + 30 * 3600000) }), 'the day is over');
    assert.notEqual(soi._internal.dailySeed('2026-12-21'), seed);
    step('verification queue and daily rules');

    // ---------- ร้าน ----------
    const rich = P.normalize(Object.assign({}, fresh, { coins: 1e6 })), u = rich.deck[0], b1 = P.buy(rich, 'level', u, 2); assert.ok(b1.ok); assert.ok(!P.buy(b1.data, 'level', u, 2).ok, 'a repeated purchase is stale');
    assert.ok(!P.buy(fresh, 'level', u, 2).ok); assert.ok(!P.buy(rich, 'evolve', u, 1).ok); assert.ok(!P.buy(rich, 'unit', 'constructor').ok);

    // ---------- ความยากมีจริง ----------
    const N = FULL ? 10 : 5, M = FULL ? 10 : 3, show = [], byDistrict = {}, lanes = {};
    const bad = [], must = (ok, why) => { if (!ok) bad.push(why); }; // เก็บทุกด่านที่พลาดแล้วบอกทีเดียว
    for (const st of S.STAGES) {
        const cfg = A.loadout(st), x = A.trial(cfg, 'expert', N), need = N === 5 ? 4 : 8;
        const x2 = x.wins >= need ? null : A.trial(cfg, 'expert', 20); must(!x2 || x2.wins >= 16, `${st.id}: expert wins ${x2 && x2.wins}/20`);
        let three = x.three, i = 0; const rec = (A.DECKS[st.id] || {}).three; while (!three && i < 24) { three += A.play(A.loadout(st, rec), 'expert', 'three' + i++).result.stars === 3 ? 1 : 0; }
        must(three, st.id + ': three stars are reachable');
        must(!A.play(cfg, 'idle', 's0').result.win, st.id + ': doing nothing loses');
        const c = A.trial(cfg, 'clumsy', N), d = byDistrict[st.district] || (byDistrict[st.district] = { c: 0, n: 0, bc: 0, bn: 0 }); d.c += c.wins; d.n += N; if (st.boss) { d.bc += c.wins; d.bn += N; }
        if (st.district > 1) A.MINDLESS.forEach(p => {
            let m = A.trial(cfg, p, M), n = M; if (m.wins > 1 && M < 20) { n = 20; m = A.trial(cfg, p, n); } // 3 รอบบังเอิญได้ ต้องวัดซ้ำให้แน่
            const cap = st.boss ? n * 0.1 : n * 0.35; lanes[p] = (lanes[p] || 0) + m.wins;
            must(m.wins <= Math.max(1, cap), `${st.id}: ${p} wins ${m.wins}/${n}`); must(m.three === 0, `${st.id}: ${p} must not earn three stars`);
        });
    }
    assert.deepEqual(bad, []);
    Object.keys(byDistrict).forEach(k => show.push(`${k}:${Math.round(100 * byDistrict[k].c / byDistrict[k].n)}%`));
    const rate = Object.values(byDistrict).map(d => d.c / d.n); assert.ok(rate[0] > rate[2] && rate[2] > rate[4] - 0.05 && rate[4] < 0.75 && rate[4] > 0.2, 'difficulty rises: ' + show);
    Object.keys(lanes).forEach(p => assert.ok(lanes[p] / (40 * M) <= 0.1, `${p} overall ${lanes[p]}/${40 * M}`));
    step('difficulty, clumsy player by district ' + show.join(' '));

    const sweep = (kind, n, filter) => { const out = execFileSync(process.execPath, [path.join(__dirname, 'soi-autoplayer.js'), 'ablate', kind, String(n || 0), filter || ''], { encoding: 'utf8' }); return /(\d+) tested, (\d+) without effect: ?(.*)/.exec(out); };
    if (FULL) ['combos', 'clans', 'rules', 'relics', 'skills', 'twists', 'bosses', 'dishes', 'abilities', 'modifiers'].forEach(k => { const m = sweep(k); console.log(`  ${k}: ${m[1]} tested, without effect: ${m[3] || 'none'}`); assert.equal(m[2], '0', k + ': ' + m[3]); });
    else { assert.equal(sweep('combos', 100, 'freeze,flambe,shatter')[2], '0', 'dish combos matter'); assert.equal(sweep('combos', 200, 'steam')[2], '0', 'steam matters'); assert.equal(sweep('placebo', 40, 'placebo 3')[2], '1', 'the test rejects a placebo'); }
    step('ablation');
    console.log('soi engine: ok');
})();
concurrency.catch(e => { console.error(e); process.exit(1); });

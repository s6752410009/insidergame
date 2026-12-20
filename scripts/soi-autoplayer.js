#!/usr/bin/env node
/**
 * ศึกปากซอย — ผู้เล่นจำลอง + เครื่องมือจูน/พิสูจน์ความลึก
 *
 *   node scripts/soi-autoplayer.js stage 2-4 [expert|clumsy|idle|...] [seeds]
 *   node scripts/soi-autoplayer.js sweep <district 1-5> [seeds]      ตารางผลทุกโปรไฟล์
 *   node scripts/soi-autoplayer.js tune <district> [seeds]           หา K ของย่าน แล้วเขียนกลับลง soi-stages.js
 *   node scripts/soi-autoplayer.js decks <district> [rounds]         หาสำรับที่ชนะดีสุดต่อด่าน → scripts/soi-decks.json
 *   node scripts/soi-autoplayer.js balance | ablate | tower | daily | hard
 * รันทีละคำสั่ง ใช้ nice -n 15
 */
const fs = require('fs');
const path = require('path');
const D = require('../public/js/solo/soi-defs');
const S = require('../public/js/solo/soi-stages');
const C = require('../public/js/solo/soi-core');
const P = require('../public/js/solo/soi-progress');
const A = require('../public/js/solo/soi-auto');

const DECK_FILE = path.join(__dirname, 'soi-decks.json');
let DECKS = {};
try { DECKS = JSON.parse(fs.readFileSync(DECK_FILE, 'utf8')); } catch (e) { /* ยังไม่ได้หา */ }

// ---------- สำรับ ----------
const foesOf = st => { const n = {}; st.spawns.concat(st.loop ? st.loop.spawns.concat(st.loop.spawns) : []).forEach(s => { n[s.type] = (n[s.type] || 0) + 1; }); return n; };
/** สำรับตามหลักที่คนเล่นเป็นใช้: ตัวชน 1-2, ยิงไกล 1-2, หนุน 1, แก้ทางศัตรูของด่าน */
function guessDeck(st, units) {
    const foes = foesOf(st), types = Object.keys(foes), T = id => D.ENEMIES[id] || D.BOSSES[id];
    let air = 0, armour = 0, tot = 0; const el = {};
    types.forEach(id => { const t = T(id), w = foes[id] * Math.sqrt(t.hp); tot += w; if (t.air) air += w; if (t.armour > 5) armour += w; const e = st.el && !t.boss ? st.el : t.el; el[e] = (el[e] || 0) + w; });
    const val = id => { const u = D.UNITS[id]; let v = A.cardPower(u, 1) / Math.pow(u.cost, 0.75); let e = 0; Object.keys(el).forEach(k => { e += el[k] / tot * C.elemMult(u.el, k); }); v *= e; if (!u.aa) v *= 1 - air / tot * 0.7; if (st.tw.tide && u.clan === 'canal') v *= 1.3; if (u.lanes === 's' && st.lanes > 1) v *= 0.85; return v; };
    const groups = [['tank', 'melee'], ['ranged', 'splash'], ['tank', 'melee', 'siege'], ['healer', 'support'], ['ranged', 'splash', 'assassin'], null];
    const deck = [];
    groups.forEach(g => { const c = units.filter(id => deck.indexOf(id) < 0 && (!g || g.includes(D.UNITS[id].role))).sort((a, b) => val(b) - val(a)); if (c.length) deck.push(c[0]); });
    units.slice().sort((a, b) => val(b) - val(a)).forEach(id => { if (deck.length < 6 && deck.indexOf(id) < 0) deck.push(id); });
    return deck;
}
function bestDish(st, list) { const want = { fishsauce: ['pot', 'loco'], chilli: ['slime', 'brute', 'splitter'], ice: ['runner', 'slime', 'lantern'], sticky: ['trolley', 'runner', 'thief'], lime: ['lantern', 'kite', 'brute'], durian: ['brute', 'pot'] }, f = foesOf(st); let b = list[0], s = -1; list.forEach(d => { let v = 0.5; (want[d] || []).forEach(x => { v += f[x] || 0; }); if (v > s) { s = v; b = d; } }); return b; }
/** cfg ที่ผู้เล่นมีได้จริงตอนถึงด่านนี้ */
function loadout(st, over) {
    const hard = st.hard, e = P.expected(hard ? 50 : st.index), o = Object.assign({}, over), key = (hard ? 'h' : '') + st.id, rec = DECKS[key] || DECKS[st.id] || {};
    const cfg = { mode: hard ? 'hard' : 'campaign', stageId: st.id };
    if (st.kit) { const b = P.buildRun(P.normalize(null), { mode: cfg.mode, stageId: st.id, seed: 'x', deck: [] }); return Object.assign(cfg, b.run, o); }
    const deck = o.deck || (rec.deck && rec.deck.length ? rec.deck : guessDeck(st, e.units));
    const units = {};
    deck.forEach((id, i) => { units[id] = { lv: hard ? 10 : e.lv, evo: hard ? 2 : e.evo, branch: (hard ? 2 : e.evo) >= 2 ? (o.branches && o.branches[id]) || (rec.branches && rec.branches[id]) || 'A' : null }; });
    const parts = {}; D.PART_IDS.forEach(id => { parts[id] = hard ? 3 : e.part; });
    const dish = o.dish || rec.dish || bestDish(st, e.dishes), mate = D.DISH_MATES[dish].concat(e.dishes).filter(d => d !== dish && e.dishes.includes(d))[0];
    return { mode: cfg.mode, stageId: st.id, deck, units, parts, dish, dish2: o.dish2 || rec.dish2 || mate, dishLv2: hard ? 5 : e.dishLv, ability: o.ability || rec.ability || 'airhorn', dishLv: hard ? 5 : e.dishLv, off: o.off };
}

/** สำรับหอคอย (ของผู้เล่นปลายเกม) / รายวัน (แจกให้ทุกคนเหมือนกัน) */
const TOWER_DECKS = [['goat', 'otter', 'macaque', 'cat', 'turtle', 'cobra'], ['dog', 'gecko', 'bat', 'crow', 'buffalo', 'mongoose'], ['monitor', 'frog', 'hornbill', 'rooster', 'squirrel', 'betta'], ['elephant', 'pigeon', 'civet', 'mynah', 'pangolin', 'goat']];
function ranked(mode, seed, i) {
    if (mode === 'daily') { const d = S.dailySetup(seed, C.hashString(seed)); return Object.assign({ mode, seed }, d); }
    const deck = TOWER_DECKS[(i || 0) % TOWER_DECKS.length], units = {}; deck.forEach((id, k) => { units[id] = { lv: 5, evo: 2, branch: (k + (i || 0)) % 2 ? 'A' : 'B' }; });
    return { mode, seed, deck, units, dish: D.DISH_IDS[(i || 0) % 6], dish2: D.DISH_MATES[D.DISH_IDS[(i || 0) % 6]][0], dishLv2: 3, ability: D.ABILITY_IDS[(i || 0) % 6], dishLv: 3, parts: {} };
}

// ---------- โปรไฟล์ ----------
const CLUMSY = { heed: false, every: 24, jitter: 26, delay: 12, slip: 0.35, aim: 9, notice: 0.4, counter: false, w: { upNeed: 40, saveNeed: -20 } };
const PROFILES = {
    expert: seed => A.createBot({ seed }),
    /** คนทั่วไป: ช้า เลือกผิดบ้าง เล็งเพี้ยน ไม่ทันท่าบอสเกินครึ่ง และจัดสำรับไม่ตรงทาง (ดู clumsyDeck) */
    clumsy: seed => A.createBot(Object.assign({ seed }, CLUMSY)),
    idle: () => ({ tick(g) { if (g.offer) C.act(g, 'relic', 0); } }),
    /** ไม่ใช้เลน คำสั่ง ปืนใหญ่ ท่า แต่ส่งตัวเก่งเท่าผู้เล่นเก่ง */
    plain: seed => A.createBot({ seed, lanes: false, orders: false, cannon: false, cast: false }),
    nolanes: seed => A.createBot({ seed, lanes: false }), noorders: seed => A.createBot({ seed, orders: false }), nocannon: seed => A.createBot({ seed, cannon: false }),
    /** เลือกของมั่ว / ไม่เอาของเลย (ซ่อมรถเข็น) */
    firstpick: seed => A.createBot({ seed, pickRelic: () => 0 }), nopick: seed => A.createBot({ seed, pickRelic: () => 3 }),
    /** ไม่ใช้เครื่องมือใหม่เลยสักอย่าง */
    notools: seed => A.createBot({ seed, cast: false, swap: false, upgrade: false, pickRelic: () => 3 }), nocast: seed => A.createBot({ seed, cast: false }), mash: seed => A.createBot({ seed, mash: true }),
    noswap: seed => A.createBot({ seed, swap: false }), noup: seed => A.createBot({ seed, upgrade: false }), greedup: seed => A.createBot({ seed, greedUp: true }),
    x1: seed => A.createBot({ seed, fore: false }), x2: seed => A.createBot({ seed, smart: false }), x3: seed => A.createBot({ seed, counter: false }), x4: seed => A.createBot({ seed, every: 18, jitter: 16 }),
    /** รัวใบถูกสุด / รัวทุกใบที่ซื้อไหว / ตัวเดียวล้วน — สลับเลนไปเรื่อย ยิงปืนมั่ว */
    cheapest: () => spam(g => [g.deck.map((c, i) => i).sort((a, b) => C.cost(g, a) - C.cost(g, b) || a - b)[0]]),
    cheapUp: () => spam(g => [g.deck.map((c, i) => i).sort((a, b) => C.cost(g, a) - C.cost(g, b) || a - b)[0]], true),
    affordable: () => spam(g => g.deck.map((c, i) => i).sort((a, b) => C.cost(g, b) - C.cost(g, a) || a - b)),
    affordUp: () => spam(g => g.deck.map((c, i) => i).sort((a, b) => C.cost(g, b) - C.cost(g, a) || a - b), true),
    single: () => spam(() => [0], true)
};
const MINDLESS = ['cheapest', 'cheapUp', 'affordable', 'affordUp', 'plain'];
function spam(pick, up) {
    let lane = 0, next = 5;
    return { tick(g) {
        if (g.offer) { C.act(g, 'relic', 0); return; }
        if (g.over || g.tick < next) return;
        next = g.tick + 5;
        if (up && g.wallet < 3 && g.A.length >= 3) { if (C.act(g, 'upgrade', 0)) return; }
        const L = pick(g);
        for (const i of L) { const l = g.lanes > 1 ? (g.tw.twoside ? lane % 3 : lane % 2) : g.tw.twoside ? (lane % 2) * 2 : 0; if (C.act(g, 'deploy', i + 10 * l) || C.act(g, 'deploy', i)) { lane++; return; } }
    } };
}

// ---------- เล่น ----------
function play(cfg, profile, seed) {
    const g = C.createGame(Object.assign({}, cfg, { seed: String(seed) })), bot = typeof profile === 'string' ? PROFILES[profile](String(seed)) : profile;
    if (cfg.give) { g.relics.push(...cfg.give); C.recalcMods(g); g.money += g.m.floorMoney; }
    let guard = 0;
    while (!g.over && guard++ < 60000) { bot.tick(g); C.step(g); }
    return { game: g, result: C.result(g) };
}
const trialBot = (cfg, make, n, tag) => { let wins = 0, m = 0; for (let i = 0; i < n; i++) { const r = play(cfg, make('b' + i), (tag || 's') + i); if (r.result.win) wins++; m += margin(r.game); } return { wins, n, margin: m / n }; };
/** margin: ชนะ = 1 + เลือดรถเข็น + ความไว, แพ้ = ความคืบหน้า (ละเอียดกว่าอัตราชนะ ใช้เทียบผล) */
function margin(g) { return g.over === 'win' ? 1 + Math.max(0, g.cart) / g.cartMax + Math.max(0, 1 - g.tick / (g.stage.time * C.HZ)) : C.progress(g) * 0.9; }
/** สำรับของคนทั่วไป: ตัวที่ชอบ 4 ตัว + อีก 2 ตัวหยิบมั่ว จานก็หยิบมั่ว */
function clumsyKit(cfg, i) {
    const st = S.getStage(cfg.stageId, cfg.mode === 'hard'); if (!st || st.kit) return cfg;
    const pool = (st.hard ? D.UNIT_IDS : P.unitsBefore(st.index)).filter(u => !cfg.deck.includes(u)), h = C.hashString('ck' + st.id + i), deck = cfg.deck.slice(), any = deck[0], units = Object.assign({}, cfg.units), dishes = P.expected(st.hard ? 50 : st.index).dishes;
    for (let n = 0; n < 2 && pool.length; n++) { const u = pool.splice((h >>> (n * 5)) % pool.length, 1)[0]; if (deck.length < 6) deck.push(u); else deck[(h >>> (n * 3 + 2)) % 6] = u; units[u] = Object.assign({}, cfg.units[any]); }
    return Object.assign({}, cfg, { deck: deck.filter((u, k) => deck.indexOf(u) === k), units, dish: dishes[(h >>> 9) % dishes.length], dish2: undefined });
}
/** สำรับที่คนทั่วไปน่าจะมีตอนถึงด่านนี้ (จัดตามหลัก ไม่ใช่สำรับที่ค้นหามา) · i = null คือสำรับแรง */
const typical = (st, i) => i === null ? loadout(st) : clumsyKit(loadout(st, st.kit ? null : { deck: guessDeck(st, P.expected(st.index).units) }), i);
function trial(cfg, profile, seeds, tag) {
    const o = { wins: 0, n: seeds, stars: 0, three: 0, goals: [0, 0, 0], margin: 0, sec: 0, cart: 0 };
    for (let i = 0; i < seeds; i++) { const r = play(profile === 'clumsy' ? clumsyKit(cfg, i) : cfg, profile, (tag || 's') + i), x = r.result; if (x.win) { o.wins++; o.sec += x.ticks / C.HZ; o.cart += x.cartPct; } o.stars += x.stars; if (x.stars === 3) o.three++; x.goals.forEach((g, k) => { if (g.met) o.goals[k]++; }); o.margin += margin(r.game); }
    o.margin /= seeds; o.sec = o.wins ? Math.round(o.sec / o.wins) : 0; o.cart = o.wins ? Math.round(o.cart / o.wins) : 0;
    return o;
}
const stagesOf = d => S.STAGES.filter(s => s.district === Number(d));
const pct = (a, n) => String(Math.round(100 * a / n)).padStart(3);

module.exports = { ranked, TOWER_DECKS, clumsyKit, PROFILES, MINDLESS, loadout, guessDeck, play, trial, margin, DECKS, stagesOf };

const BAL = {};

// ---------- คำสั่ง ----------
if (require.main === module) {
    const [cmd, a1, a2, a3] = process.argv.slice(2), t0 = Date.now();
    const cmds = {
        stage() { const st = S.getStage(a1, a3 === 'hard'), n = Number(process.argv[5]) || 8, pr = a2 || 'expert'; const o = trial(loadout(st), pr, n); console.log(a1, pr, loadout(st).deck.join(','), loadout(st).dish, JSON.stringify(o)); },
        sweep() {
            const n = Number(a2) || 8, cols = ['expert', 'clumsy', 'idle'].concat(MINDLESS);
            console.log('stage   K     ' + cols.map(c => c.slice(0, 7).padStart(8)).join('') + '  3star sec cart goals');
            stagesOf(a1).forEach(st => { const cfg = loadout(st), r = cols.map(c => trial(cfg, c, c === 'idle' ? 1 : n)); console.log(st.id.padEnd(5), String(st.k).padEnd(6), r.map(x => (pct(x.wins, x.n) + (x.three && x !== r[0] && x !== r[1] ? '*' : ' ')).padStart(8)).join(''), ' ', pct(r[0].three, n), r[0].sec, r[0].cart, JSON.stringify(r[0].goals), cfg.deck.join(','), cfg.dish); });
        }
    };
    const STAGE_FILE = path.join(__dirname, '..', 'public/js/solo/soi-stages.js');
    const saveK = () => { const t = fs.readFileSync(STAGE_FILE, 'utf8'), rows = []; for (let i = 0; i < 50; i += 10) rows.push('        ' + S.STAGES.slice(i, i + 10).map(s => Math.round(s.k * 100) / 100).join(', ')); fs.writeFileSync(STAGE_FILE, t.replace(/const K = \[[\s\S]*?\n    \];/, 'const K = [\n' + rows.join(',\n') + '\n    ];')); };
    const saveDecks = () => fs.writeFileSync(DECK_FILE, '{\n' + Object.keys(DECKS).sort((x, y) => x.localeCompare(y, 'en', { numeric: true })).map(k => JSON.stringify(k) + ': ' + JSON.stringify(DECKS[k])).join(',\n') + '\n}\n');
    // อัตราชนะที่อยากได้ของคนทั่วไป: ค่อยๆ ลดจากย่าน 1 ไป 5 บอสยากกว่าเพื่อน
    const target = st => (st.boss ? [0.6, 0.45, 0.4, 0.3, 0.25] : [0.92, 0.8, 0.7, 0.6, 0.5])[st.district - 1];
    cmds.probe = () => { // probe 2-3:2.2,2-4 [โปรไฟล์,...] : เทียบโปรไฟล์ (กำหนด K เองได้)
        const ps = a2 ? a2.split(',') : ['expert', 'noorders', 'nocannon', 'nolanes', 'clumsy'];
        console.log('stage K'.padEnd(13) + ps.map(p => p.padStart(14)).join(''));
        a1.split(',').forEach(x => { const [id, k] = x.split(':'), st = S.getStage(id); if (k) st.k = Number(k); const cfg = loadout(st); console.log((id + ' ' + st.k).padEnd(13) + ps.map(p => { const t = trial(cfg, p, Number(a3) || 10); return `${t.wins}/${t.n} ${t.margin.toFixed(2)}`.padStart(14); }).join('')); });
    };
    /** เทียบเครื่องมือ: tools <โปรไฟล์,...> [seeds] [ตัวคูณ K] : เฉลี่ยทุกด่านย่าน 2-5 ที่ไม่ใช่ปริศนา */
    /** ขยับ K ทีละน้อยจนผ่านเกณฑ์: fit <ย่าน> [seeds] [ด่าน,...] (บอทไร้สมองชนะ <= 1/3, บอส <= 10%, คนทั่วไปไม่ต่ำกว่าเป้า - 0.25) */
    cmds.fit = () => { const n = Number(a2) || 9, only = a3 ? a3.split(',') : null;
        stagesOf(a1).filter(s => !only || only.includes(s.id)).forEach(st => { const k0 = st.k, seen = []; let ok = false, f = 1;
            for (let i = 0; i < 9; i++) { st.k = Math.round(k0 * f * 100) / 100; const cfg = loadout(st), e = trial(cfg, 'expert', n), c = trial(cfg, 'clumsy', n), b = st.district > 1 ? MINDLESS.map(p => trial(cfg, p, n)) : [], top = Math.max(0, ...b.map(x => x.wins)) / n, three = b.some(x => x.three); seen.push(`${st.k}:${e.wins}/${c.wins}/${Math.round(top * n)}${three ? '*' : ''}`);
                if (e.wins / n < 0.88) { if (f > 1 && !ok) break; f *= 0.94; continue; } if (top > (st.boss ? 0.1 : 0.34) || three) { f *= 1.07; continue; } if (c.wins / n < target(st) - 0.25 && !seen.some((x, j) => j < seen.length - 1 && parseFloat(x) < st.k)) { f *= 0.94; ok = true; continue; } ok = 'yes'; break; }
            console.log(st.id, ok === 'yes' ? 'K=' + st.k : 'CHECK ' + st.k, seen.join(' ')); });
        saveK(); };
    cmds.tools = () => { const ps = a1.split(','), n = Number(a2) || 4, f = Number(a3) || 1.5, sum = ps.map(() => [0, 0, 0]); S.STAGES.filter(s => s.index > 9 && !s.kit).forEach(st => { const k = st.k; st.k = k * f; const cfg = loadout(st); const v = ps.map(p => trial(cfg, p, n)); st.k = k; const top = Math.max(...v.map(t => t.margin)); v.forEach((t, i) => { sum[i][0] += t.wins; sum[i][1] += t.margin; if (t.margin === top) sum[i][2]++; }); }); const c = S.STAGES.filter(s => s.index > 9 && !s.kit).length; ps.forEach((p, i) => console.log(p.padEnd(12), 'wins', pct(sum[i][0], c * n) + '%', 'margin', (sum[i][1] / c).toFixed(2), 'best on', sum[i][2], 'of', c)); };
    cmds.balance = () => { // balance <จำนวนรอบ> <ตัวคูณ K> : สำรับสุ่ม วัดค่าของแต่ละตัว/สาย
        const N = Number(a1) || 2000, f = Number(a2) || 1.5, list = S.STAGES.filter(s => s.district > 1 && !s.kit && !s.tw.noincome), acc = {}, add = (k, m) => { const a = acc[k] || (acc[k] = [0, 0]); a[0]++; a[1] += m; };
        const r = { a: C.hashString('bal' + (a3 || '')) }, rnd = () => { r.a = Math.imul(r.a ^ (r.a >>> 15), 2246822519) + 0x9E3779B9 >>> 0; return r.a / 4294967296; };
        let wins = 0; const by = {};
        for (let i = 0; i < N; i++) {
            const st = list[i % list.length], pool = D.UNIT_IDS.slice(), deck = [], units = {};
            st.k = C.statMult(7, 2) * f * (st.boss ? 0.8 : 1) * (BAL[st.id] || 1);
            while (deck.length < 6) { const id = pool.splice(Math.floor(rnd() * pool.length), 1)[0]; deck.push(id); units[id] = { lv: 7, evo: 2, branch: rnd() < 0.5 ? 'A' : 'B' }; }
            const dish = D.DISH_IDS[Math.floor(rnd() * 6)], ab = D.ABILITY_IDS[Math.floor(rnd() * 6)];
            const x = play({ mode: 'campaign', stageId: st.id, deck, units, dish, ability: ab, dishLv: 3 }, 'expert', 'b' + i), m = margin(x.game) + (x.result.win ? 1 : 0);
            if (x.result.win) wins++; const b = by[st.id] || (by[st.id] = [0, 0, []]); b[0]++; if (x.result.win) b[1]++;
            b[2].push([deck.slice(), units, dish, ab, m]);
        }
        Object.values(by).forEach(b => { const avg = b[2].reduce((s, x) => s + x[4], 0) / b[2].length; b[2].forEach(([deck, u, dish, ab, m]) => { const d = m - avg; deck.forEach(id => { add(id, d); add(id + ':' + u[id].branch, d); }); add('dish ' + dish, d); add('ab ' + ab, d); Object.entries(deck.reduce((o, id) => { const c = D.UNITS[id].clan; o[c] = (o[c] || 0) + 1; return o; }, {})).forEach(([c, n]) => { if (n >= 2) add('clan ' + c + (n >= 4 ? 4 : 2), d); }); }); });
        const v = k => acc[k] ? acc[k][1] / acc[k][0] : 0, fmt = x => (x >= 0 ? '+' : '') + x.toFixed(2);
        console.log('wins', pct(wins, N) + '%', 'se ~', (1.3 / Math.sqrt(N / 4)).toFixed(2));
        console.log(D.UNIT_IDS.slice().sort((a, b) => v(b) - v(a)).map(id => `${id} ${fmt(v(id))} (A ${fmt(v(id + ':A'))} B ${fmt(v(id + ':B'))})`).join('\n'));
        console.log(Object.keys(acc).filter(k => k.includes(' ')).sort().map(k => `${k} ${fmt(v(k))} n${acc[k][0]}`).join('  '));
        console.log(Object.entries(by).map(([id, b]) => `${id}:${pct(b[1], b[0]).trim()}`).join(' '));
    };
    /** ไต่หาสำรับของด่านด้วยของที่มีได้ตอนนั้น: decks <ย่าน> <จำนวนครั้งลอง> [ด่าน,...] */
    cmds.decks = () => {
        const tries = Number(a2) || 40, only = a3 ? a3.split(',') : null;
        stagesOf(a1).filter(s => !s.kit && (!only || only.includes(s.id))).forEach(st => {
            const e = P.expected(st.index), r = { a: C.hashString('deck' + st.id) }, rnd = () => { r.a = Math.imul(r.a ^ (r.a >>> 15), 2246822519) + 0x9E3779B9 >>> 0; return r.a / 4294967296; }, any = l => l[Math.floor(rnd() * l.length)];
            const sc = c => { const t = trial(loadout(st, c), 'expert', 5, 'd'); return t.margin + t.wins / t.n; }, k = st.k;
            const start = DECKS[st.id] || { deck: guessDeck(st, e.units), dish: bestDish(st, e.dishes), ability: 'airhorn', branches: {} };
            st.k = k * 1.15; // หาที่ความยากสูงกว่าจริงเล็กน้อย ให้เห็นความต่าง
            let best = start, top = sc(best);
            for (let i = 0; i < tries; i++) {
                const c = { deck: best.deck.slice(), dish: best.dish, ability: best.ability, branches: Object.assign({}, best.branches) }, roll = rnd();
                if (roll < 0.62) { const free = e.units.filter(u => !c.deck.includes(u)); for (let n = rnd() < 0.3 ? 2 : 1; n > 0 && free.length; n--) { const u = free.splice(Math.floor(rnd() * free.length), 1)[0]; if (c.deck.length < 6 && rnd() < 0.9) c.deck.push(u); else c.deck[Math.floor(rnd() * c.deck.length)] = u; } }
                else if (roll < 0.78) c.dish = any(e.dishes); else if (roll < 0.9 || e.evo < 2) c.ability = any(e.abilities); else c.branches[any(c.deck)] = rnd() < 0.5 ? 'A' : 'B';
                const s = sc(c); if (s > top + 0.02) { top = s; best = c; }
            }
            st.k = k; best.branches = Object.fromEntries(Object.entries(best.branches || {}).filter(([u]) => best.deck.includes(u)));
            DECKS[st.id] = best; console.log(st.id, top.toFixed(2), best.deck.join(','), best.dish, best.ability, JSON.stringify(best.branches)); saveDecks();
        });
    };
    /** ตั้งเกณฑ์เป้าหมายจากผลของผู้เล่นเก่งจริง: goals <ย่าน> [ด่าน] */
    cmds.goals = () => {
        const up = { cart: 1, combo: 1, kinds: 1, shells: 1, escort: 1, train: 1, stagger: 1 }, only = a2 ? a2.split(',') : null; let text = fs.readFileSync(STAGE_FILE, 'utf8');
        stagesOf(a1).filter(s => !only || only.includes(s.id)).forEach(st => {
            const cfg = loadout(st), runs = []; for (let i = 0; i < 20; i++) { const r = play(cfg, 'expert', 'g' + i); if (r.result.win) runs.push(r.result.goals); }
            const set = st.goals.slice(1).map((g, k) => { const v = runs.map(r => r[k + 1].value).sort((a, b) => up[g.t] ? b - a : a - b); let n = v[Math.floor(v.length * 0.55)]; if (g.t === 'cart' || g.t === 'escort') n = Math.max(30, Math.min(90, Math.floor(n / 5) * 5)); if (g.t === 'time') n = Math.ceil(n / 5) * 5; if (g.t === 'spend') n = Math.ceil(n / 50) * 50; if (g.t === 'stolen') n = Math.ceil(n / 10) * 10; return `G('${g.t}', ${n})`; });
            text = text.replace(new RegExp(`(\\{ id: '${st.id}',.*goals: \\[)[^\\]]*(\\])`), `$1${set.join(', ')}$2`); console.log(st.id, set.join(' '), 'was', st.goals.slice(1).map(g => g.t + g.n).join(' '));
        });
        fs.writeFileSync(STAGE_FILE, text);
    };
    /** ด่านที่สำรับปกติเก็บ 3 ดาวยาก: หาสำรับที่เก็บดาวได้ → three ในไฟล์สำรับ : stars <ย่าน> [ลองกี่ครั้ง] */
    cmds.stars = () => stagesOf(a1).forEach(st => {
        const e = P.expected(st.index), base = trial(loadout(st), 'expert', 12), r = { a: C.hashString('star' + st.id) }, rnd = () => { r.a = Math.imul(r.a ^ (r.a >>> 15), 2246822519) + 0x9E3779B9 >>> 0; return r.a / 4294967296; }, any = l => l[Math.floor(rnd() * l.length)];
        const rec = DECKS[st.id] || {}; delete rec.three;
        if (base.three >= 3 || st.kit) { console.log(st.id, '3star', base.three + '/12', JSON.stringify(base.goals), base.three ? '' : '<<<'); saveDecks(); return; }
        const sc = c => { const t = trial(loadout(st, c), 'expert', 6, 'z'); return t.three * 2 + t.stars / 6 + t.wins / 6; };
        let best = { deck: rec.deck, dish: rec.dish, ability: rec.ability, branches: rec.branches }, top = sc(best);
        for (let i = 0; i < 24 && top < 4; i++) { const pool = e.units.slice(), c = { deck: [], dish: any(e.dishes), ability: any(e.abilities), branches: rec.branches }; while (c.deck.length < 6) c.deck.push(pool.splice(Math.floor(rnd() * pool.length), 1)[0]); const s = sc(c); if (s > top) { top = s; best = c; } }
        for (let i = 0; i < (Number(a2) || 60) && top < 10; i++) { const c = { deck: best.deck.slice(), dish: best.dish, ability: best.ability, branches: best.branches }, roll = rnd(); if (roll < 0.55) { const f = e.units.filter(u => !c.deck.includes(u)); if (f.length) c.deck[Math.floor(rnd() * c.deck.length)] = any(f); } else if (roll < 0.85) c.dish = any(e.dishes); else c.ability = any(e.abilities); const s = sc(c); if (s >= top) { top = s; best = c; } }
        DECKS[st.id] = Object.assign(rec, { three: best }); saveDecks(); const t = trial(loadout(st, best), 'expert', 12); console.log(st.id, '3star', base.three, '->', t.three + '/12', JSON.stringify(t.goals), best.deck.join(), best.dish, best.ability, t.three ? '' : '<<<');
    });
    /** ตัวเดียวล้วนทุกตัว: single <ย่าน> [seeds] — สแปมตัวเดียวสลับเลน อัปกระเป๋าก่อน */
    cmds.single = () => {
        const n = Number(a2) || 6, sum = {}; let runs = 0, won = 0;
        stagesOf(a1).filter(s => !s.kit).forEach(st => {
            const e = P.expected(st.index), rows = e.units.map(u => { const t = trial(loadout(st, { deck: [u] }), 'single', n); runs += n; won += t.wins; sum[u] = (sum[u] || 0) + t.wins; return [u, t.wins, t.three]; }).filter(x => x[1]).sort((x, y) => y[1] - x[1]);
            console.log(st.id, pct(rows.reduce((s, x) => s + x[1], 0), n * e.units.length) + '%', rows.map(x => `${x[0]} ${x[1]}/${n}${x[2] ? '*' : ''}`).join(' '));
        });
        console.log('all', pct(won, runs) + '%', Object.entries(sum).sort((x, y) => y[1] - x[1]).slice(0, 5).join(' '));
    };
    /** หอคอย / รายวัน: tower|daily <โปรไฟล์,...> <seeds> : จำนวนชั้นที่ผ่านและคะแนน */
    const ladder = mode => {
        const n = Number(a2) || 12;
        (a1 || 'expert,clumsy,plain,affordUp,idle').split(',').forEach(p => {
            const f = [], sc = [], sec = []; for (let i = 0; i < n; i++) { const r = play(ranked(mode, mode + '-' + i, i), p, mode + '-' + i); f.push(r.game.floorsWon); sc.push(r.result.score); sec.push(r.result.ticks / C.HZ); }
            const q = (l, x) => l.slice().sort((x1, y1) => x1 - y1)[Math.floor((l.length - 1) * x)];
            console.log(p.padEnd(10), 'floors', [0, 0.25, 0.5, 0.75, 1].map(x => q(f, x)).join('/'), 'score', [0, 0.5, 1].map(x => q(sc, x)).join('/'), 'min', Math.round(q(sec, 0.5) / 6) / 10, 'max', Math.round(q(sec, 1) / 6) / 10);
        });
    };
    cmds.tower = () => ladder('tower');
    cmds.daily = () => ladder('daily');
    cmds.hard = () => { // hard <ย่าน> <seeds> [ตัวคูณ K]
        const n = Number(a2) || 6;
        stagesOf(a1).forEach(s => { const st = S.getStage(s.id, true); st.k *= Number(a3) || 1; const cfg = loadout(st), r = ['expert', 'clumsy', 'plain', 'affordUp'].map(p => trial(cfg, p, n)); console.log(st.id, st.k.toFixed(2), Object.keys(st.tw).join(), r.map(x => pct(x.wins, n)).join(''), '3star', r[0].three, JSON.stringify(r[0].goals)); });
    };
    /** หาตัวคูณโหมดยาก: ผู้เล่นเก่งชนะครบ คนทั่วไปลดลงตามย่าน แล้วเขียน HARD_K กลับ : tunehard <ย่าน> [seeds] */
    cmds.tunehard = () => {
        const n = Number(a2) || 6, want = [0.75, 0.65, 0.55, 0.45, 0.35][Number(a1) - 1], text = fs.readFileSync(STAGE_FILE, 'utf8'), block = /const HARD_K = \[[\s\S]*?\n    \];/, all = text.match(block)[0].match(/\d+(\.\d+)?/g).map(Number);
        stagesOf(a1).forEach(s => {
            const st = S.getStage(s.id, true), cfg = loadout(st), goal = st.boss ? want - 0.2 : want; let pick = 0, line = '';
            for (let f = 1; f < 6; f *= 1.12) { st.k = s.k * f; const x = trial(cfg, 'expert', 5), c = x.wins < 5 ? { wins: 0 } : trial(cfg, 'clumsy', n); line += ` ${f.toFixed(2)}:${x.wins}/${c.wins}`; if (x.wins === 5 && c.wins / n >= goal - 0.06) pick = f; else if (x.wins < 4 || c.wins / n < goal - 0.3) break; }
            all[s.index] = Math.round((pick || 0.9) * 100) / 100; console.log(s.id, pick ? '' : 'NO K', all[s.index], line);
        });
        const rows = []; for (let i = 0; i < 50; i += 10) rows.push('        ' + all.slice(i, i + 10).join(', '));
        fs.writeFileSync(STAGE_FILE, text.replace(block, 'const HARD_K = [\n' + rows.join(',\n') + '\n    ];'));
    };
    /**
     * ablate <placebo|twists|bosses|combos|skills|foes|clans|dishes|abilities|relics|modifiers> [seeds] [กรองชื่อ]
     * เล่นคู่ seed เดียวกัน เปิด/ปิดของหนึ่งอย่าง ในความยากที่ก้ำกึ่ง (แพ้ชนะราวครึ่ง)
     * เกมนี้แกว่งง่าย แค่ "ผลไม่เหมือนเดิม" ไม่พิสูจน์อะไร จึงดูว่าค่าเฉลี่ยของผลต่างห่างจากศูนย์กี่เท่าของความคลาดเคลื่อน (t)
     * ผ่านเมื่อ |t| >= 2.8 ในตัววัดใดตัววัดหนึ่ง: m = ผลการรบ (margin) · k = ล้มศัตรูลบเสียพวก · placebo ต้องไม่ผ่าน
     */
    const ablate = (kind, n, filter) => {
        const weak = [], rows = [], T0 = 2.8, K7 = C.statMult(7, 2) * 2.4;
        const stat2 = l => { const m = l.reduce((s, x) => s + x, 0) / l.length, v = l.reduce((s, x) => s + (x - m) * (x - m), 0) / Math.max(1, l.length - 1); return { m, t: v ? m / Math.sqrt(v / l.length) : 0 }; };
        const run = (cfg, seed, bot) => { const st = S.getStage(cfg.stageId, cfg.mode === 'hard'), k = st && st.k; if (cfg.k) st.k = cfg.k; const sp = st && st.spawns, lp = st && st.loop, put = l => l.map((x, i) => i % 3 === 2 || D.BOSSES[x.type] ? x : Object.assign({}, x, { type: cfg.only })); if (cfg.only) { st.spawns = put(sp); if (lp) st.loop = Object.assign({}, lp, { spawns: put(lp.spawns) }); } const r = play(Object.assign({}, cfg, { off: (cfg.off || []).concat(cfg.keep ? [] : ['pick', 'cast']) }), A.createBot(Object.assign({ seed }, bot)), seed); /* ของสุ่มกลางศึกกับท่าจากการ์ดทำให้ค่าแกว่ง ปิดตอนวัดของอย่างอื่น */ if (st) { st.k = k; st.spawns = sp; st.loop = lp; } return r; };
        const pair = (name, runs, o) => { // runs = [[cfgเปิด, cfgปิด, seed, optsของบอท]]
            if (filter && !filter.split(',').some(f => name.includes(f))) return;
            o = o || {}; const m = [], k = []; let same = 0;
            runs.forEach(([a, b, seed, bot, bot2]) => { const x = run(a, seed, bot), y = run(b, seed, bot2 || bot), s1 = x.game.stats, s2 = y.game.stats, v = o.v || (r => margin(r.game)); if (x.game.tick === y.game.tick && s1.killed === s2.killed && x.game.cart === y.game.cart) same++; m.push(v(x) - v(y)); k.push((s1.killed - s1.lost - s2.killed + s2.lost) / 10); });
            const A1 = stat2(m), B1 = stat2(k), ok = Math.abs(A1.t) >= T0 || Math.abs(B1.t) >= T0, f = x => (x >= 0 ? '+' : '') + x.toFixed(2);
            if (rows.indexOf(name) < 0) rows.push(name); if (!ok) weak.push(name); console.log(name.padEnd(24), `same ${same}/${m.length}`.padEnd(12), 'm', f(A1.m), 't' + A1.t.toFixed(1), ' k', f(B1.m), 't' + B1.t.toFixed(1), ok ? '' : '<<<');
        };
        const seeds = k => Array.from({ length: k }, (_, i) => 'ab' + i), off = (cfg, ...k) => Object.assign({}, cfg, { off: k });
        const r = { a: C.hashString('ablate') }, rnd = () => { r.a = Math.imul(r.a ^ (r.a >>> 15), 2246822519) + 0x9E3779B9 >>> 0; return r.a / 4294967296; }, pool = S.STAGES.filter(s => s.district > 1 && !s.kit && !s.tw.noincome && !s.boss);
        /** สำรับสุ่มที่มีของที่อยากวัด ในด่านที่ก้ำกึ่ง */
        const rig = (must, branch, i, extra) => { const deck = must.slice(); while (deck.length < 6) { const u = D.UNIT_IDS[Math.floor(rnd() * 24)]; if (!deck.includes(u)) deck.push(u); } const units = {}; deck.forEach(u => { units[u] = { lv: 7, evo: 2, branch: (must.includes(u) && (typeof branch === 'object' && branch ? branch[u] : branch)) || (rnd() < 0.5 ? 'A' : 'B') }; }); const st = pool[i % pool.length]; return Object.assign({ mode: 'campaign', stageId: st.id, k: K7, deck, units, parts: {}, dish: D.DISH_IDS[i % 6], ability: D.ABILITY_IDS[(i >> 1) % 6], dishLv: 3 }, extra); };
        const tight = (st, f) => Object.assign(loadout(st), { k: st.k * (f || 1.5) });
        const FOE_K = { brute: 0.5, trolley: 0.6, pot: 0.7, umbrella: 0.7, moth: 2.2, shade: 1.6, slime: 0.8 };
        const VERSUS = { shell: 'weaver', grab: 'weaver', cleanse: 'lantern', spiky: 'runner', reflect: 'runner', anchor: 'bomber', scales: 'runner', swampy: 'runner', sweep: 'shade', stomp: 'shade', glue: 'shade', droppings: 'brute', acid: 'umbrella', neuro: 'brute', heckle: 'brute', horns: 'shade', plow: 'runner', curl: 'runner', roll: 'shade', barricade: 'runner', pickpocket: 'shade', backstab: 'medic', trumpet: 'runner' };
        /** คู่สถานะที่ทำให้คอมโบเกิดบ่อย */
        const COMBO_RIG = { steam: ['chilli', ['dog', 'monitor'], { monitor: 'B' }], flambe: ['chilli', ['crow']], toxic: ['chilli', ['cobra']], crisp: ['chilli', ['gecko'], { gecko: 'A' }], freeze: ['ice', ['frog', 'otter', 'monitor'], { otter: 'B', monitor: 'B' }], shatter: ['ice', ['rooster', 'dog', 'frog'], { frog: 'B' }], shock: ['lime', ['rooster', 'frog'], { frog: 'B' }], panic: ['durian', ['gecko', 'crow'], { gecko: 'B' }] };
        const comboCfg = (id, i, extra) => { const q = COMBO_RIG[id]; return rig(q[1], q[2], i, Object.assign({ dish: q[0], ability: id === 'shock' || id === 'shatter' ? 'neon' : 'airhorn' }, extra)); };
        const COMBO_RELIC = { thunderJar: 1, comboBook: 1, chilliOil: 1, iceBucket: 1 }, TOWER_RELIC = { repairKit: 1, nightPass: 1 };
        /**
         * สนามซ้อม: ทีมเดิม ศัตรูกลุ่มเดิม ไม่มีเงิน ปืนใหญ่ หรือบอทมากวน → วัดความสามารถทีละอันได้ชัด
         * ห้ามเดินเลย 620 ไม่งั้นทีมที่ฆ่าเร็วจะไปโดนรุมหน้าฐานศัตรู แล้วความสามารถที่ดีจะดูเหมือนแย่
         * คะแนน = เลือดศัตรูที่ล้มได้ − พวกเราที่เสีย (สัดส่วน) ตอนครบ 35 วินาที
         */
        const GROUPS = ['1:shade*4@s/0.4 4:runner*3@s/0.5 8:brute@s 15:shade*4@s/0.4 18:splitter@s', '1:shade*3@s/0.4 3:weaver*2@s 6:lantern*2@s 14:shade*4@s/0.4 16:weaver@s 18:lantern@s', '1:umbrella@s 2:shade*3@s/0.4 4:medic@s 7:pot@s 14:bomber*2@s/1 17:drummer@s 18:runner*3@s/0.5'];
        const skirmish = (cfg, seed, group, k) => {
            const st = S.getStage('2-1'), keep = Object.assign({}, st); Object.assign(st, { tw: {}, spawns: S.parse(group), loop: null, surges: [], roar: false, rage: false, k, base: 400, money: 5000, cap: 5000 });
            const g = C.createGame(Object.assign({}, cfg, { mode: 'campaign', stageId: '2-1', seed })); Object.assign(st, keep);
            const foes = {}, ours = {}; g.base = g.baseMax = 1e7; g.cart = g.cartMax = 1e7; g.shots = 0; g.shotMax = 0;
            while (g.tick < 700) {
                const t = g.tick; if (t % 12 === 4 && (t < 80 || t >= 260 && t < 336)) { const i = Math.floor((t % 260) / 12); if (i < g.deck.length) { g.deck[i].cd = 0; g.money = 5000; C.act(g, 'deploy', i); } }
                C.step(g); g.units.forEach(u => { if (u.fort || u.still) return; if (!u.side && u.x > 620) u.x = 620; (u.side ? foes : ours)[u.id] = [u.maxHp, u.dead ? 0 : Math.max(0, u.hp)]; });
                g.events.forEach(e => { if (e.t === 'die') { const o = e.side ? foes : ours; if (o[e.id]) o[e.id][1] = 0; } });
            }
            const share = o => { let a = 0, b = 0; Object.values(o).forEach(x => { a += x[0]; b += x[1]; }); return a ? b / a : 0; };
            return share(ours) - share(foes) + (1e7 - g.base - 1e7 + g.cart) / 1e7 * 20;
        };
        const squad = (u, br, i) => { const mates = ['dog', 'goat', 'gecko', 'macaque', 'cobra', 'bat'].filter(x => x !== u), deck = [u, mates[i % 6 % mates.length], mates[(i + 2) % mates.length], mates[(i + 3) % mates.length]]; if (u === 'mynah') deck.reverse(); const units = {}; deck.forEach(x => { units[x] = { lv: 7, evo: 2, branch: x === u ? br : 'A' }; }); return { deck, units, parts: {}, dish: 'chilli', ability: 'airhorn', dishLv: 1 }; };
        const arena = (name, id, u, br, placebo) => {
            if (filter && !filter.split(',').some(f => name.includes(f))) return;
            const d = [], vs = VERSUS[id], groups = GROUPS.concat(vs ? [`1:${vs}*3@s/1 6:shade*2@s 14:${vs}*3@s/1`] : []), N = n || 14, by = groups.map(() => []);
            groups.forEach((gr, q) => [0.57, 1, 1.63].forEach((f, z) => { for (let i = 0; i < N; i++) { const c = squad(u, br, i + z), k = K7 * f * (q === 3 ? FOE_K[vs] || 1 : 1), v = skirmish(c, 'a' + i, gr, k) - skirmish(placebo ? c : off(c, id), placebo ? 'p' + i : 'a' + i, gr, k); d.push(v); by[q].push(v); } }));
            const A1 = stat2(d), B1 = by.map(stat2), top = B1.reduce((a, b) => Math.abs(b.t) > Math.abs(a.t) && Math.abs(b.m) >= 0.04 ? b : a, A1), ok = Math.abs(A1.t) >= T0 && Math.abs(A1.m) >= 0.03 || Math.abs(top.t) >= 3.8 && Math.abs(top.m) >= 0.04;
            rows.push(name); if (!ok) weak.push(name); console.log(name.padEnd(26), 'mean', A1.m.toFixed(3).padStart(6), 't' + A1.t.toFixed(1), ' per group', B1.map(x => x.m.toFixed(2)).join(' '), ok ? '' : '<<<', A1.m < -0.02 ? 'HURTS' : '');
        };
        const kinds = {
            arena: () => { D.UNIT_IDS.forEach(u => [['base', 'A'], ['evo', 'A'], ['A', 'A'], ['B', 'B']].forEach(([slot, br]) => arena(`${u}.${slot} ${D.UNITS[u][slot].id}`, D.UNITS[u][slot].id, u, br))); },
            arenaplacebo: () => { D.UNIT_IDS.forEach(u => arena('placebo ' + u, 'nothing', u, 'A', true)); },
            placebo: () => { for (let q = 0; q < 12; q++) pair('placebo ' + q, seeds(n || 60).map((s, i) => { const c = rig([], null, i); return [c, c, s, {}, { seed: s + 'p' + q }]; })); },
            twists: () => S.STAGES.forEach(st => Object.keys(st.tw).forEach(t => { if (t === 'puzzle' || t === 'bossrush') return; pair(st.id + ' ' + t, seeds(n || 30).map((s, i) => { const c = tight(st, (st.kit ? [0.95, 1.2] : [1.15, 1.6])[i % 2]); return [c, off(c, t), s]; })); })),
            bosses: () => S.STAGES.forEach(st => { const b = [...new Set(st.spawns.map(s => s.type).filter(t => D.BOSSES[t]))]; b.forEach(id => D.BOSSES[id].phases.forEach((p, k) => { const c = Object.assign(tight(st, 1.15), { keep: true }); pair(`${st.id} ${id}:${k + 1}`, seeds(n || 30).map(s => [c, off(c, id + ':' + (k + 1)), s])); })); }),
            /** เหมือน bosses แต่สำรับกับฝีมือของคนทั่วไป ผ่อนความยากลงให้ได้เห็นทุกเฟส */
            typical: () => S.STAGES.filter(s => s.boss).forEach(st => { [...new Set(st.spawns.map(s => s.type).filter(t => D.BOSSES[t]))].forEach(id => D.BOSSES[id].phases.forEach((p, k) => pair(`${st.id} ${id}:${k + 1}`, seeds(n || 40).map((s, i) => { const c = Object.assign(typical(st, i), { k: st.k * 0.75, keep: true }); return [c, off(c, id + ':' + (k + 1)), s, CLUMSY]; })))); }),
            /** ทางแก้ของลูกเล่นคุ้มไหม: ตั้งรับตอนลมสวน · ยิงรถเข็นส่องไฟ · ยิงสายไฟ เทียบกับโลกที่ทางแก้นั้นไม่ได้ผล */
            answers: () => [['wind', 'brace'], ['dark', 'flare'], ['wires', 'wireshot']].forEach(([t, key]) => S.STAGES.filter(s => s.tw[t] && !s.kit).forEach(st => [['typical', 1], ['strong', 1.9]].forEach(([who, f]) => pair(`${st.id} ${key} ${who}`, seeds(n || 60).map((s, i) => { const c = Object.assign(typical(st, who === 'typical' ? i : null), { k: st.k * f, keep: true }); return [c, off(c, key), s, Object.assign({}, who === 'typical' ? CLUMSY : {}, { heed: true })]; }))))),
            combos: () => Object.keys(D.COMBOS).forEach(id => pair('combo ' + id, seeds(n || 80).map((s, i) => { const c = comboCfg(id, i); return [c, off(c, id), s, { love: COMBO_RIG[id][1][0] }]; }))),
            // สนามซ้อมก่อน ตัวที่ไม่เห็นผล (เรื่องเงิน กระสุน คูลดาวน์) วัดในศึกเต็มอีกที
            skills: () => {
                kinds.arena(); const again = weak.splice(0); console.log('-- whole battles for ' + again.length); const want = again.map(x => x.split(' ')[0]);
                D.UNIT_IDS.forEach(u => { const T = D.UNITS[u]; [['base', 'A'], ['evo', 'A'], ['A', 'A'], ['B', 'B']].filter(([slot]) => want.includes(`${u}.${slot}`)).forEach(([slot, br]) => pair(`${u}.${slot} ${T[slot].id}`, seeds(n ? n * 7 : 100).map((s, i) => {
                    const c = rig([u], br, i, u === 'elephant' || u === 'oxcart' ? { k: K7 * 0.8 } : null);
                    return [c, off(c, T[slot].id), s, { love: u, most: u !== 'mynah' && ['tank', 'healer', 'support', 'summoner', 'siege'].includes(T.role) ? 2 : 0, w: { waitMax: 40, waitCost: 0.01 } }];
                }))); });
            },
            foes: () => D.ENEMY_IDS.forEach(e => D.ENEMIES[e].skills.forEach(a => pair(`${e} ${a.id}`, seeds(n || 60).map((s, i) => { const c = rig(e === 'moth' ? ['turtle', 'dog'] : [], null, i, { only: e, k: K7 * (FOE_K[e] || 1) }); return [c, off(c, a.id), s]; })))),
            clans: () => Object.keys(D.CLANS).forEach(k => [2, 4].forEach(m => { const own = D.UNIT_IDS.filter(u => D.UNITS[u].clan === k); pair(`${k}${m}`, seeds(n || 80).map((s, i) => { const c = rig(own.map(u => [rnd(), u]).sort((x, y) => x[0] - y[0]).map(x => x[1]).slice(0, m), null, i); return [c, off(c, k + m), s]; })); })),
            rules: () => ['rage', 'roar', 'gloat', 'poise'].forEach(k => pair('rule ' + k, seeds(n || 60).map((s, i) => { const c = k === 'gloat' || k === 'poise' ? tight(S.STAGES[[19, 29, 39, 49][i % 4]], 1.4) : rig([], null, i); return [c, off(c, k), s]; }))),
            // ได้ของชิ้นนั้นตอนเลือกครั้งแรกของด่านจริง เทียบกับได้ของเปล่า (ชื่อเดียวกันแต่ปิดผล) เฉพาะด่าน/สำรับที่เกมยอมเสนอ
            relics: () => D.RELIC_IDS.forEach(id => { const l = [], list = S.STAGES.filter(s => s.district > 1 && !s.kit); for (let i = 0; l.length < (n || 60) && i < 600; i++) { const st = list[(i * 7) % list.length], c = tight(st, 1.8), g = C.createGame(Object.assign({}, c, { seed: 'f' })); g.cart *= 0.7; if (!C.relicFit(g, id)) continue; c.keep = true; l.push([c, off(c, id), 'rl' + i, { pickRelic: g => { if (g.picks > 1 || g.relics.length) return 3; g.offer[0] = id; return 0; } }]); } pair('relic ' + id, l); }),
            modifiers: () => D.MODIFIER_IDS.forEach(id => { const l = []; for (let i = 0; l.length < (n || 60) && i < 900; i++) { const c = ranked('daily', 'm' + i, i); if (c.modifiers.includes(id)) l.push([c, off(c, id), 'm' + i]); } pair('modifier ' + id, l, { v: x => x.result.score / 1000 }); }),
            dishes: () => table('dish', D.DISH_IDS), abilities: () => table('ability', D.ABILITY_IDS)
        };
        /** ของที่เลือกได้ใบเดียว: ทุกอันต้องเป็นตัวเลือกที่ดีสุดของบางด่าน และห้ามอันเดียวชนะเกินครึ่ง */
        const table = (key, ids) => {
            const top = {}, sum = {}, list = S.STAGES.filter(s => s.district > 1 && !s.kit); ids.forEach(k => { top[k] = []; sum[k] = 0; });
            list.forEach(st => { const k = st.k; st.k = k * 1.45; const v = ids.map(id => { const t = trial(loadout(st, { [key]: id }), 'expert', n || 6, 'x'); return t.margin + t.wins / t.n; }); st.k = k; const m = Math.max(...v), avg = v.reduce((s, x) => s + x, 0) / v.length; v.forEach((x, j) => { sum[ids[j]] += x - avg; if (x === m && m > avg) top[ids[j]].push(st.id); }); });
            ids.forEach(k => { rows.push(k); const bad = !top[k].length || top[k].length > list.length / 2; if (bad) weak.push(k); console.log(key, k.padEnd(10), 'avg', (sum[k] / list.length).toFixed(3), 'best on', top[k].length, top[k].join(' '), bad ? '<<<' : ''); });
        };
        kinds[kind](); console.log(`${rows.length} tested, ${weak.length} without effect: ${weak.join(', ')}`);
        return { tested: rows.length, weak };
    };
    /**
     * phases <typical|strong|ignored> [seeds] [ด่าน]: เฟสนั้นทำอะไรกับผู้เล่นใน 15 วินาทีแรก
     * เล่นคู่ seed เดียวกัน เปิด/ปิดท่าของเฟสนั้น (การ์ดยังอยู่) → สองเกมเหมือนกันทุกอย่างจนถึงต้นเฟส แล้ววัดผลต่างตรงๆ
     * typical = สำรับกับฝีมือคนทั่วไป · strong = สำรับที่ค้นหามา เล่นเก่ง · ignored = เหมือน strong แต่บอสขัดไม่ได้ (ท่าทำอะไรถ้าไม่แก้)
     * squad = มูลค่าทีมที่เหลือ (บาท) · cart = เลือดรถเข็น (%) · foes = ลูกน้องบนสนาม · boss = เลือดบอส (%) · ผ่านเมื่อ |t| >= 3 อย่างน้อยหนึ่งช่อง
     */
    const phases = (who, n, only) => {
        const weak = [], T = 15 * C.HZ;
        S.STAGES.filter(s => s.boss && (!only || s.id === only)).forEach(st => [...new Set(st.spawns.map(s => s.type).filter(t => D.BOSSES[t]))].forEach(type => D.BOSSES[type].phases.forEach((p, q) => {
            const d = [[], [], [], []], how = { hit: 0, break: 0, time: 0 };
            for (let i = 0; i < n; i++) {
                const base = typical(st, who === 'typical' ? i : null), see = off0 => {
                    const g = C.createGame(Object.assign({}, base, { seed: 'ph' + i, off: off0.concat(who === 'ignored' ? ['poise'] : []) })), bot = PROFILES[who === 'typical' ? 'clumsy' : 'expert']('ph' + i); let at = 0, end = null;
                    while (!g.over && g.tick < (at ? at + T : 1e9)) { bot.tick(g); C.step(g); if (!at && !q) { const b = g.B.find(u => u.type === type); if (b && g.A.some(u => !u.still && !u.escort && !u.ride && Math.abs(u.x - b.x) <= D.GUARD.meet)) at = g.tick; } g.events.forEach(e => { const u = e.id && g.units.find(x => x.id === e.id); if (!at && u && u.type === type && q && e.t === 'phase' && e.n === q + 1) at = g.tick; if (at && e.t === 'guardEnd' && e.n === q + 1 && !end) end = e.how; }); }
                    const b = g.B.find(u => u.type === type);
                    return at && { end, v: [g.A.reduce((s, u) => s + (u.dead || u.escort ? 0 : (u.T.cost || 0) * u.hp / u.maxHp), 0), 100 * Math.max(0, g.cart) / g.cartMax, g.B.filter(u => !u.dead && !u.boss && !u.fort).length, b ? 100 * b.hp / b.maxHp : 0] };
                };
                const a = see([]), b = a && see([type + ':' + (q + 1)]); if (!a || !b) continue;
                if (a.end) how[a.end]++; a.v.forEach((x, k) => d[k].push(x - b.v[k]));
            }
            const r = d.map(l => { const m = l.reduce((s, x) => s + x, 0) / (l.length || 1), v = l.reduce((s, x) => s + (x - m) * (x - m), 0) / Math.max(1, l.length - 1); return { m, t: v ? m / Math.sqrt(v / l.length) : 0 }; }), ok = r.some(x => Math.abs(x.t) >= 3), name = `${st.id} ${type}:${q + 1}`;
            if (!ok) weak.push(name);
            console.log(name.padEnd(16), `seen ${d[0].length}/${n}`.padEnd(13), q ? `hit ${how.hit} broken ${how.break} timeout ${how.time}`.padEnd(32) : ''.padEnd(32), ['squad', 'cart', 'foes', 'boss'].map((k, x) => `${k} ${r[x].m.toFixed(1)} t${r[x].t.toFixed(1)}`.padEnd(19)).join(''), ok ? '' : '<<<');
        })));
        console.log(`${weak.length} without effect: ${weak.join(', ')}`); return weak;
    };
    /** heed [seeds] [กรอง] [คูณ K] [typical]: เล่นตามลูกเล่นของด่าน (อ่านลม ส่องไฟ ยิงสายไฟ) เทียบกับเล่นเหมือนด่านธรรมดา คู่ seed เดียวกัน */
    cmds.heed = () => { const n = Number(a1) || 40; let sum = {}; S.STAGES.forEach(s => ['wind', 'dark', 'wires'].filter(t => s.tw[t] && (!a2 || t === a2) && !s.kit).forEach(t => { const st = S.getStage(s.id), k0 = st.k, d = []; let w1 = 0, w2 = 0; st.k = k0 * (Number(a3) || 1.9); const cfg = loadout(st); for (let i = 0; i < n; i++) { const who = process.argv[6] === 'typical' ? CLUMSY : {}, c2 = who === CLUMSY ? typical(st, i) : cfg, x = play(c2, A.createBot(Object.assign({ seed: 'h' + i }, who, { heed: process.argv[7] || true })), 'h' + i), y = play(c2, A.createBot(Object.assign({ seed: 'h' + i }, who, { heed: false })), 'h' + i); if (x.result.win) w1++; if (y.result.win) w2++; d.push(margin(x.game) - margin(y.game)); } st.k = k0; const m = d.reduce((a, b) => a + b, 0) / n, sd = Math.sqrt(d.reduce((a, b) => a + (b - m) * (b - m), 0) / (n - 1)); sum[t] = (sum[t] || []).concat(d); console.log(s.id, t.padEnd(6), `heed ${w1}/${n} ignore ${w2}/${n}`, 'm', m.toFixed(2), 't' + (m / (sd / Math.sqrt(n))).toFixed(1)); })); Object.keys(sum).forEach(t => { const d = sum[t], m = d.reduce((a, b) => a + b, 0) / d.length, sd = Math.sqrt(d.reduce((a, b) => a + (b - m) * (b - m), 0) / d.length); console.log('all', t, m.toFixed(2), 't' + (m / (sd / Math.sqrt(d.length))).toFixed(1)); }); };
    cmds.phases = () => phases(a1 || 'typical', Number(a2) || 40, a3);
    cmds.ablate = () => ablate(a1, Number(a2), a3);
    cmds.learn = () => { // ไต่หาน้ำหนักของบอท: learn <รอบ> <seeds>
        const list = (process.argv[5] || '1-3,1-6,1-10,2-1,2-3,2-5,2-9,2-10,3-1,3-4,3-7,3-10,4-1,4-5,4-7,4-10,5-1,5-3,5-5,5-10').split(','), n = Number(a2) || 3;
        const set = list.map(id => { const st = S.getStage(id), e = P.expected(st.index); st.k = C.statMult(e.lv, e.evo) * (st.boss ? 1.35 : 1.65); return loadout(st); });
        const score = w => set.reduce((s, c) => { const t = trialBot(c, seed => A.createBot({ seed, w }), n); return s + t.margin + t.wins / n; }, 0) / set.length;
        let best = Object.assign({}, A.W), top = score(best); console.log('start', top.toFixed(3));
        const until = Date.now() + 1000 * Number(a1 || 120), keys = Object.keys(best); let i = 0, stale = 0;
        while (Date.now() < until && stale < keys.length * 1.5) {
            const k = keys[(i++ * 7) % keys.length]; let hit = false;
            for (const f of [0.6, 1.6]) { const w = Object.assign({}, best, { [k]: best[k] ? Math.round(best[k] * f * 1000) / 1000 : 0.2 }); if (k === 'rnd' && w[k] > 0.5 || (k === 'aa' || k === 'smart') && w[k] > 1) continue; const s = score(w); if (s > top + 0.01) { top = s; best = w; hit = true; console.log(k, w[k], top.toFixed(3)); break; } }
            stale = hit ? 0 : stale + 1;
        }
        console.log(JSON.stringify(best));
    };
    cmds.tune = () => {
        const n = Number(a2) || 10, only = a3 ? a3.split(',') : null;
        stagesOf(a1).filter(s => !only || only.includes(s.id)).forEach(st => {
            const e = P.expected(st.index), p = st.kit ? C.statMult(st.kit.lv, st.kit.evo) : C.statMult(e.lv, e.evo), cfg = loadout(st);
            let pick = null, line = '';
            for (let f = 0.62; f < [1, 1.15, 1.25][st.index] || st.index > 2 && f < 6; f *= 1.1) {
                st.k = Math.round(p * f * 100) / 100;
                const x = trial(cfg, 'expert', 6), c = x.wins < 6 ? { wins: 0 } : trial(cfg, 'clumsy', n);
                if (f > 0.85) line += ` ${st.k}:${x.wins}/${c.wins}`;
                if (x.wins >= 6 && c.wins / n >= target(st) - 0.06) pick = st.k; else if (x.wins < 4 || c.wins / n < target(st) - 0.3) break;
            }
            st.k = pick || Math.round(p * 0.62 * 100) / 100;
            console.log(st.id, pick ? 'K=' + pick : 'NO K', (st.k / p).toFixed(2), line);
        });
        saveK();
    };
    if (!cmds[cmd]) { console.log('commands: ' + Object.keys(cmds).join(' ')); process.exit(1); }
    cmds[cmd](); console.log(`${Math.round((Date.now() - t0) / 100) / 10}s`);
}

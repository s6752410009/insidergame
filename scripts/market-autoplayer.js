#!/usr/bin/env node
/**
 * ผู้เล่นจำลองของ "ตลาดนัดไม่มีวันหลับ" — พิสูจน์จังหวะเกมและสมดุล (ไม่แตะเซิร์ฟเวอร์หรือข้อมูลจริง)
 *
 *   node scripts/market-autoplayer.js                 ตารางสรุปทุกแบบ 30 วัน
 *   node scripts/market-autoplayer.js first           20 นาทีแรกแบบละเอียด
 *   node scripts/market-autoplayer.js all 30 casual       เฉพาะผู้เล่นแบบเดียว (casual engaged neglect mindless-casual mindless-engaged first-choice)
 *   node scripts/market-autoplayer.js humans 30 4 [normal|slow]   คนจริงจำลอง (ช้า ไม่คำนวณ กดมั่วบ้าง) — จังหวะเกมปรับจากตารางนี้
 *   node scripts/market-autoplayer.js styles 30 casual    สามสายทักษะ
 *   node scripts/market-autoplayer.js ablate 14           ตัดทีละอย่างว่าหายไปเท่าไร
 */
const C = require('../public/js/solo/market-core');
const D = require('../public/js/solo/market-defs');
const E = require('../public/js/solo/market-events');
const N = require('../public/js/solo/market-num');
const L = require('../public/js/solo/market-layout');
const R = require('../public/js/solo/market-race');

const MIN = 60000, HOUR = 60 * MIN, DAY = 24 * HOUR;
const START = Date.UTC(2027, 0, 18, 11, 0); // จันทร์ 18:00 ไทย ไม่ใช่ช่วงเทศกาล

// ---------- ลำดับลงทักษะแต่ละสาย ----------
const BUILDS = {
    active: ['shout', 'shout', 'lungs', 'water', 'shout', 'shout', 'combo', 'water', 'host', 'host', 'host', 'host', 'golden', 'longgold', 'capActive', 'golden', 'longgold', 'lungs', 'water', 'golden', 'combo', 'longgold', 'combo', 'lungs'],
    premium: ['sign', 'sign', 'curate', 'sign', 'sign', 'member', 'craft', 'member', 'private', 'brand', 'private', 'brand', 'private', 'brand', 'capPremium', 'brand', 'curate', 'craft', 'member', 'polite', 'curate', 'craft', 'polite', 'polite'],
    offline: ['list', 'list', 'box', 'list', 'list', 'auto', 'welcome', 'box', 'night', 'night', 'night', 'word', 'word', 'auto', 'capOffline', 'word', 'word', 'auto', 'welcome', 'box', 'rest', 'welcome', 'rest', 'rest']
};
const NEXT = { active: ['premium', 'offline'], premium: ['offline', 'active'], offline: ['premium', 'active'] };
const buildOf = style => BUILDS[style].concat(...NEXT[style].map(b => BUILDS[b].filter(id => D.SKILLS[id].at < 14)));

const POLICY = { buy: 'smart', layout: true, staff: 'smart', events: 'smart', spec: 'smart', skills: 'premium', tap: true, orders: true, treat: true, collect: 'smart', cards: 'smart', expand: true };
const MINDLESS = { buy: 'cheapest', layout: false, staff: 'first', events: 'ignore', spec: 'first', skills: 'first', tap: false, orders: false, treat: false, collect: 'first', cards: 'first', expand: true };

const act = (S, a, t) => C.apply(S, a, t);
const base = S => C.rates(S, S.t, 'base').total;
/** รายได้เฉลี่ยข้ามช่วงเวลาข้างหน้า (ผังที่ดีต้องดีตอนไม่อยู่ด้วย) */
const score = S => C.rates(S, S.t, 'base').total * 2 + C.rates(S, S.t + 70 * MIN, 'base').total;

function improveLayout(S) {
    const g = C.grid(S), cells = [];
    for (let r = 0; r < g.rows; r++) for (let c = 0; c < g.cols; c++) cells.push(r * D.COLS + c);
    let best = score(S), tries = 0, changed = false;
    for (let pass = 0; pass < 2; pass++) {
        let moved = false;
        for (const id of C.placedIds(S)) for (const cell of cells) {
            const from = S.stalls[id].cell;
            if (cell === from) continue;
            const other = C.placedIds(S).find(o => S.stalls[o].cell === cell);
            S.stalls[id].cell = cell; if (other) S.stalls[other].cell = from;
            const now = score(S); tries++;
            if (now > best * 1.002) { best = now; moved = changed = true; }
            else { S.stalls[id].cell = from; if (other) S.stalls[other].cell = cell; }
        }
        if (!moved) break;
    }
    if (changed) { const map = {}; C.placedIds(S).forEach(id => { map[id] = S.stalls[id].cell; }); act(S, { a: 'layout', map }); S.st.moved = (S.st.moved || 0) + 1; }
}
function smartStaff(S) {
    Object.keys(S.staff).forEach(id => { S.staff[id].at = null; });
    const people = Object.keys(S.staff), stalls = C.placedIds(S);
    const r = C.rates(S, S.t, 'base'), order = stalls.slice().sort((a, b) => r.stalls[b].inc - r.stalls[a].inc);
    const free = new Set(people);
    for (const s of order) { // แผงรายได้สูงเลือกคนก่อน
        let best = null, bestV = -1;
        for (const p of free) { S.staff[p].at = s; const v = score(S); S.staff[p].at = null; if (v > bestV) { bestV = v; best = p; } }
        if (!best) break;
        act(S, { a: 'staff', st: best, s }); free.delete(best);
    }
}
function fxValue(S, fx, online, lens) {
    const z = lens || {}, m = k => z[k] || 1;
    const w = online ? .9 : .6;
    return (fx || []).reduce((v, f) => {
        if (f.cash) v += f.cash * E.SCALE;
        if (f.buff) { S.buffs.push({ k: f.buff[0], m: f.buff[1], until: S.t + 1e9, src: 'x' }); const on = C.rates(S, S.t, 'on').total; S.buffs.pop(); v += (on / C.rates(S, S.t, 'on').total - 1) * f.buff[2] * E.SCALE * w; }
        if (f.tix) v += f.tix * 9 * m('tix'); if (f.fame) v += f.fame * 1 * m('fame'); if (f.mood) v += f.mood * .9 * m('mood'); if (f.xp) v += f.xp * 5 * m('xp');
        if (f.lvl) v += f.lvl * 6 * m('lvl'); if (f.proj) v += f.proj * 2.6 * m('proj'); if (f.staff) v += 500;
        return v;
    }, 0);
}
function choiceValue(S, ch, online, lens) { return (ch.p ? ch.p * fxValue(S, ch.fx, online, lens) + (1 - ch.p) * fxValue(S, ch.alt, online, lens) : fxValue(S, ch.fx, online, lens)) - (ch.cost || 0) * E.SCALE; }
function decide(S, policy, online) {
    if (!S.ev || policy.events === 'ignore') return;
    const list = E.EVENTS[S.ev.id].choices.map((ch, c) => ({ c, ch })).filter(x => C.choiceOpen(S, x.ch) && C.choiceNeed(S, x.ch.need));
    if (policy.events === 'smart') list.sort((a, b) => choiceValue(S, b.ch, online) - choiceValue(S, a.ch, online));
    for (const x of list) { const r = act(S, { a: 'event', n: S.ev.n, c: x.c }); if (r.ok) { S._choices = S._choices || {}; const k = r.id + ':' + x.c; S._choices[k] = (S._choices[k] || 0) + 1; return; } }
}
function shop(S, policy) {
    for (let guard = 0; guard < 60; guard++) {
        const ex = C.gridCost(S), room = C.freeCell(S) >= 0;
        if (policy.expand && ex && !room && N.gte(S.cash, ex)) { act(S, { a: 'expand' }); continue; }
        let ids = D.STALL_IDS.filter(id => C.stallOpen(S, id) && (S.stalls[id] || room));
        if (policy.buy === 'cheapest') {
            ids.sort((a, b) => N.cmp(C.costOf(S, a, S.stalls[a] ? S.stalls[a].lv : 0, 1), C.costOf(S, b, S.stalls[b] ? S.stalls[b].lv : 0, 1)));
            if (!act(S, { a: 'buy', s: ids[0], n: 1 }).ok) return; // ปุ่มถูกสุดไปเรื่อยๆ
            for (let i = 0; i < 400; i++) { // เร่งเครื่อง: ซื้อถูกสุดต่อเนื่อง
                ids = D.STALL_IDS.filter(id => C.stallOpen(S, id) && (S.stalls[id] || C.freeCell(S) >= 0));
                let m = null, mc = null;
                ids.forEach(id => { const c = C.costOf(S, id, S.stalls[id] ? S.stalls[id].lv : 0, 1); if (!mc || N.cmp(c, mc) < 0) { mc = c; m = id; } });
                if (!act(S, { a: 'buy', s: m, n: 1 }).ok) return;
            }
            continue;
        }
        const r = C.rates(S, S.t, 'base');
        ids = ids.map(id => ({ id, v: C.bestValue(S, id, r) })).sort((a, b) => b.v - a.v);
        const top = ids[0];
        if (!top) return;
        const s = S.stalls[top.id], far = s ? C.nextMilestone(s.lv) - s.lv : 1;
        if (act(S, { a: 'buy', s: top.id, n: far <= 12 ? far : Math.min(5, far) }).ok) continue;
        // ของที่คุ้มที่สุดยังไม่พอ: ซื้อของที่ถูกกว่ามากๆ ไปก่อน
        const small = ids.find(x => x.id !== top.id && C.maxBuy(S, x.id, 1) && N.ratio(C.costOf(S, x.id, S.stalls[x.id] ? S.stalls[x.id].lv : 0, 1), C.costOf(S, top.id, s ? s.lv : 0, 1)) < .15);
        if (!small || !act(S, { a: 'buy', s: small.id, n: 1 }).ok) return;
    }
}
function doSkills(S, policy) {
    if (!C.has(S, 'skills') || policy.skills === 'none') return;
    const order = policy.skills === 'first' ? Object.keys(D.SKILLS) : buildOf(policy.skills);
    for (let guard = 0; guard < 60 && C.spent(S) < C.skillPoints(S); guard++) {
        if (policy.skills === 'first') { if (!order.some(id => act(S, { a: 'skill', id }).ok)) return; continue; }
        const want = {}; let done = false;
        for (const id of order) { want[id] = (want[id] || 0) + 1; if ((S.skills[id] || 0) < want[id] && act(S, { a: 'skill', id }).ok) { done = true; break; } }
        if (!done) return;
    }
}
const CARD_RANK = { active: ['mega', 'gong', 'map', 'menu', 'lights', 'uniform'], premium: ['menu', 'map', 'uniform', 'fan', 'lights', 'tables'], offline: ['cctv', 'safe', 'tables', 'lights', 'menu', 'map'] };
function tryMove(S, policy) {
    if (N.log10(S.life) < C.moveNeed(S)) return false;
    const open = C.locsOpen(S).filter(x => x !== S.loc), offer = C.cardOffer(S);
    const loc = policy.locs ? policy.locs(S, open) : open[open.length - 1];
    const rank = CARD_RANK[policy.skills] || [];
    const card = policy.cards === 'first' ? offer[0] : offer.slice().sort((a, b) => ((rank.indexOf(a) + 99) % 99) - ((rank.indexOf(b) + 99) % 99))[0];
    return act(S, { a: 'move', loc, card }).ok;
}
/** หนึ่งจังหวะบนหน้าจอ */
function tick(S, policy, mem, leaving) {
    if (S.away && S.away.ms >= C.AWAY_MIN) {
        const list = C.returnChoices(S);
        act(S, { a: 'collect', c: policy.collect === 'first' ? 'cash' : S.tillMs < 40 * MIN && list.includes('tix') ? 'tix' : 'cash' });
    }
    decide(S, policy, !leaving);
    if (policy.orders) { S.orders.forEach((o, i) => { if (o.done && !o.got) act(S, { a: 'order', i }); }); if (C.has(S, 'project') && S.proj.gave !== S.day) act(S, { a: 'donate' }); }
    shop(S, policy);
    doSkills(S, policy);
    C.placedIds(S).forEach(id => {
        const s = S.stalls[id];
        if (s.lv < D.SPEC_LEVEL) return;
        let k = 1 + (policy.spec === 'random' ? Math.floor(C.hash('sp|' + id + S.moves) * 2) : 0);
        const right = C.rightSpec(S, id);
        if (s.spec) { if (policy.spec === 'smart' && s.spec !== right && S.tix >= 3) act(S, { a: 'spec', s: id, k: right }); return; } // รสนิยมเปลี่ยนสัปดาห์ใหม่
        if (policy.spec === 'wrong') k = 3 - right;
        if (policy.spec === 'smart') { const v = [1, 2].map(x => { s.spec = x; const y = score(S); s.spec = 0; return y; }); k = v[1] > v[0] ? 2 : 1; mem.specs[id] = mem.specs[id] || [0, 0]; mem.specs[id][k - 1]++; }
        act(S, { a: 'spec', s: id, k });
    });
    const sig = C.placedIds(S).length + '|' + S.grid + '|' + Object.keys(S.staff).length + '|' + S.loc + '|' + C.placedIds(S).filter(id => S.stalls[id].spec).length;
    const age = S.t - (mem.at || 0);
    if ((sig !== mem.sig && age >= 50000) || age > 100 * MIN) { // จัดใหม่เมื่อมีของใหม่ หรือกลับมาอีกรอบ
        mem.sig = sig; mem.at = S.t;
        if (policy.layout) improveLayout(S);
        if (policy.staff === 'smart' && C.has(S, 'staff')) smartStaff(S);
        if (policy.staff === 'first') Object.keys(S.staff).forEach(st => { if (!S.staff[st].at) { const f = C.placedIds(S).find(id => !Object.keys(S.staff).some(p => S.staff[p].at === id)); if (f) act(S, { a: 'staff', st, s: f }); } });
    }
    if (policy.treat && S.tix >= 12) { const p = Object.keys(S.staff).filter(id => S.staff[id].at && C.staffLv(S.staff[id]) < 10).sort((a, b) => S.staff[b].xp - S.staff[a].xp)[0]; if (p) act(S, { a: 'treat', st: p }); else if (!S.ev && policy.events === 'smart') act(S, { a: 'use', k: 'event' }); }
    if (policy.tap) {
        const e = Math.floor(C.energyNow(S, S.t, C.bag(S)));
        if (S.hype >= C.HYPE_FULL) act(S, { a: 'golden' });
        if (e >= 8) act(S, { a: 'tap', n: Math.min(e, 60) });
    }
}

// ---------- ตารางเวลาเข้าเล่น [นาทีของวันนับจากเริ่ม 18:00, ความยาวนาที] ----------
const VISITS = {
    casual: [[0, 4], [240, 3], [820, 3], [1080, 3]],
    engaged: [[0, 12], [90, 8], [180, 10], [280, 8], [780, 8], [880, 6], [980, 8], [1080, 8], [1180, 8], [1300, 8], [1380, 6]],
    neglect: [[0, 3]]
};
const FIRST = { casual: 20, engaged: 30, neglect: 10 }; // ครั้งแรกเล่นนานกว่าปกติ

function simulate(opts) {
    const policy = Object.assign({}, POLICY, opts.policy || {}), days = opts.days || 30, who = opts.who || 'casual', step = opts.step || 30000;
    const S = C.create(START, { seed: opts.seed || 'sim', look: opts.look || 11 });
    const out = { S, log: [], days: [], moves: [], mem: { specs: {}, sig: '' }, visits: [] };
    const seen = new Set();
    let played = 0, t = START;
    const drain = (visit, at) => {
        let fresh = 0;
        S.news.forEach(n => {
            const key = n.k + ':' + n.id + (n.lv ? ':' + n.lv : '');
            if (n.k === 'order' || n.k === 'orderauto') return;
            if (!seen.has(key) || n.k === 'loc') { seen.add(key); fresh++; out.log.push({ t: at - START, played, k: n.k, id: n.id, lv: n.lv }); }
        });
        S.news = [];
        Object.keys(S.evSeen).concat(S.ev ? [S.ev.id] : []).forEach(id => { if (!seen.has('ev:' + id)) { seen.add('ev:' + id); fresh++; out.log.push({ t: at - START, played, k: 'event', id }); } });
        return fresh;
    };
    for (let day = 0; day < days; day++) {
        for (const [at, len0] of VISITS[who]) {
            const len = day === 0 && at === 0 ? FIRST[who] : len0, from = START + day * DAY + at * MIN;
            if (from < t) continue;
            t = from; C.advance(S, t); C.touch(S, t);
            let fresh = 0;
            for (let x = 0; x <= len * MIN; x += step) {
                t = from + x; C.advance(S, t); C.touch(S, t);
                tick(S, policy, out.mem, x + step > len * MIN);
                fresh += drain(out.visits.length, t);
                played += step;
            }
            if (opts.onVisit) opts.onVisit(S);
            if (tryMove(S, policy)) { out.moves.push((t - START) / DAY); drain(0, t); shop(S, policy); C.touch(S, t); }
            out.visits.push({ day, fresh });
        }
        C.advance(S, START + (day + 1) * DAY - 1);
        t = S.t;
        { // แผงที่ทำเงินสูงสุด 3 อันดับของวัน (ดูว่ามีแผงไหนครองตลาดหรือไม่เคยเด่น)
            const r = C.rates(S, S.t, 'base'), top = C.placedIds(S).sort((a, b) => r.stalls[b].inc - r.stalls[a].inc);
            top.forEach((id, i) => { const x = out.mem.share = out.mem.share || {}; x[id] = x[id] || { days: 0, top3: 0, first: 0, sum: 0 }; x[id].days++; if (i < 3) x[id].top3++; if (!i) x[id].first++; x[id].sum += r.stalls[id].inc / r.total; });
        }
        out.days.push({ day: day + 1, total: N.log10(S.total), rate: Math.log10(base(S) + 1), power: Math.log10(S.rep), moves: S.moves, fame: S.fame.lv, stalls: Object.keys(S.stalls).length, staff: Object.keys(S.staff).length, cust: S.cust.length, ach: S.ach.length });
    }
    let gap = 0, worst = 0, worstAt = 0;
    out.visits.forEach((v, i) => { if (v.fresh) gap = 0; else if (++gap > worst) { worst = gap; worstAt = v.day; } });
    out.dry = worst; out.dryDay = worstAt; out.firstWeekDry = out.visits.filter(v => v.day < 7 && !v.fresh).length;
    return out;
}
const pad = (x, n) => String(x).padEnd(n);
function firstMinutes(who) {
    const r = simulate({ who: who || 'casual', days: 1, step: 5000, policy: { layout: true } }), log = r.log.filter(x => x.t <= 20 * MIN && x.k !== 'ach');
    let last = 0, gap = 0; log.forEach(x => { gap = Math.max(gap, x.t - last); last = x.t; });
    return { log, gap: Math.max(gap, 20 * MIN - last) / MIN, run: r };
}

// ---------- คนจริง (แบบจำลอง ไม่ใช่ข้อมูลผู้เล่น) ----------
// ทำหนึ่งอย่างทุก 4 วินาที (normal) หรือ 8 วินาที (slow) · ตามปุ่มเรืองแสงครึ่งหนึ่ง · เหตุการณ์ ทักษะ ทางพิเศษ การ์ด และทำเลเลือกมั่ว
// แทบไม่จัดผัง · พลาดการเข้าเล่น 15% · ใช้ปุ่ม x10/สูงสุดหลัง 20 นาทีแรก
const HUMANS = { normal: { gap: 4000 }, slow: { gap: 8000 }, 'slow-2': { gap: 8000, visits: [[0, 4], [820, 3]] } };
function human(o) {
    let x = o.seed * 7919 + 13; const r = () => (x = (x * 48271) % 2147483647) / 2147483647, pick = a => a[Math.floor(r() * a.length)];
    const who = HUMANS[o.who || 'normal'], S = C.create(START, { seed: 'h' + o.seed, look: o.seed }), seen = new Set(), out = { S, log: [], days: [], moves: [], visits: [], locs: new Set(['fair']) };
    let t = START;
    const A = a => C.apply(S, a, t);
    const drain = () => {
        let fresh = 0; const add = (k, id, lv) => { const key = k + id + (lv || ''); if (!seen.has(key)) { seen.add(key); fresh++; out.log.push({ t: t - START, k, id, lv }); } };
        S.news.forEach(n => { if (!['order', 'orderauto', 'ach'].includes(n.k)) add(n.k, n.id, n.lv); }); S.news = [];
        if (S.lastEv) add('event', S.lastEv); // รวมเรื่องที่โผล่แล้วตอบในจังหวะเดียวกัน
        return fresh;
    };
    const amount = () => pick(S.t - START < 20 * MIN ? [1, 1, 10] : [1, 10, 10, 'max']);
    function one() {
        if (S.away && S.away.ms >= C.AWAY_MIN) return A({ a: 'collect', c: pick(C.returnChoices(S)) });
        if (S.ev && r() < .5) return A({ a: 'event', n: S.ev.n, c: pick(C.eventChoices(S).filter(c => c.open && c.met)).c });
        const oi = S.orders.findIndex(q => q.done && !q.got); if (oi >= 0 && r() < .5) return A({ a: 'order', i: oi });
        const ids = C.placedIds(S), sp = ids.find(id => S.stalls[id].lv >= D.SPEC_LEVEL && !S.stalls[id].spec); if (sp && r() < .3) { const any = 1 + Math.floor(r() * 2), ok = C.rightSpec(S, sp); return A({ a: 'spec', s: sp, k: o.spec === 'right' ? ok : o.spec === 'wrong' ? 3 - ok : o.spec === 'first' ? 1 : any }); }
        if (o.spec === 'right' && S.tix >= 3 && r() < .3) { const id = ids.find(q => S.stalls[q].spec && S.stalls[q].spec !== C.rightSpec(S, q)); if (id) return A({ a: 'spec', s: id, k: C.rightSpec(S, id) }); }
        if (C.has(S, 'skills') && C.spent(S) < C.skillPoints(S) && r() < .3) return A({ a: 'skill', id: pick(Object.keys(D.SKILLS)) });
        const idle = Object.keys(S.staff).filter(id => !S.staff[id].at), free = ids.filter(id => !Object.values(S.staff).some(p => p.at === id));
        if (idle.length && free.length && r() < .3) { const st = pick(idle), d = D.STAFF[st], ok = free.filter(id => d.cat === '*' || D.STALLS[id].cat === d.cat || D.STALLS[id].tags.includes(d.tag)); return A({ a: 'staff', st, s: ok.length && r() < .6 ? pick(ok) : pick(free) }); }
        if (ids.length > 2 && r() < .06) { // ลากแผง: เห็นตัวเลขตอนลาก แย่ลงก็ย้ายกลับเกือบทุกครั้ง
            const id = pick(ids), g = C.grid(S), cell = Math.floor(r() * g.rows) * D.COLS + Math.floor(r() * g.cols), from = S.stalls[id].cell, b = base(S); A({ a: 'place', s: id, cell }); if (base(S) < b && r() < .8) A({ a: 'place', s: id, cell: from }); return;
        }
        if (S.hype >= C.HYPE_FULL) return A({ a: 'golden' });
        if (r() < .15) { const e = C.energyNow(S, t, C.bag(S)); if (e >= 5) return A({ a: 'tap', n: Math.min(10, Math.floor(e)) }); }
        const ex = C.gridCost(S); if (ex && N.gte(S.cash, ex) && r() < .5) return A({ a: 'expand' });
        if (r() < .5) { const n = C.nextStep(S); if (n && n.a === 'buy') return n.ready ? A({ a: 'buy', s: n.s, n: amount() }) : null; }
        const list = D.STALL_IDS.filter(id => C.stallOpen(S, id) && (S.stalls[id] || C.freeCell(S) >= 0) && C.maxBuy(S, id, 1)); if (list.length) A({ a: 'buy', s: pick(list), n: amount() });
    }
    for (let day = 0; day < o.days; day++) {
        for (const [at, len0] of who.visits || VISITS.casual) {
            const first = day + at === 0; if (!first && r() < .15) continue;
            const from = START + day * DAY + (at + (first ? 0 : r() * 60)) * MIN; if (from < t) continue;
            t = from; C.advance(S, t); C.touch(S, t); let fresh = 0;
            for (let q = 0; q <= (first ? 20 : len0) * MIN; q += who.gap) { t = from + q; C.advance(S, t); C.touch(S, t); one(); fresh += drain(); }
            if (N.log10(S.life) >= C.moveNeed(S) && r() < .7) { const loc = pick(C.locsOpen(S).filter(l => l !== S.loc)); if (A({ a: 'move', loc, card: pick(C.cardOffer(S)) }).ok) { out.moves.push((t - START) / DAY); out.locs.add(loc); fresh += drain(); } }
            out.visits.push({ day, fresh });
        }
        out.days.push({ total: N.log10(S.total), moves: S.moves, fame: S.fame.lv, stalls: Object.keys(S.stalls).length, staff: Object.keys(S.staff).length, locs: out.locs.size, duos: S.duos.length, stars: C.measure(S, 'starsN') });
    }
    let last = 0; out.gap = 0; out.gapAt = 0; out.log.filter(l => l.t <= 20 * MIN).concat({ t: 20 * MIN }).forEach(l => { if (l.t - last > out.gap) { out.gap = l.t - last; out.gapAt = last / MIN; } last = l.t; }); out.gap /= MIN;
    out.empty = week => { const v = out.visits.filter(q => q.day >= week * 7 && q.day < week * 7 + 7); return v.length ? v.filter(q => !q.fresh).length / v.length : 0; };
    out.at = id => { const l = out.log.find(q => q.k === 'feature' && q.id === id); return l ? l.t : Infinity; };
    return out;
}
const median = a => a.slice().sort((p, q) => p - q)[Math.floor(a.length / 2)];
function humanTable(who, days, runs) {
    const list = []; for (let seed = 1; seed <= runs; seed++) list.push(human({ who, seed, days }));
    const f = (a, n) => `${Math.min(...a).toFixed(n)}-${Math.max(...a).toFixed(n)}`, col = (name, fn) => f(list.map(fn), name);
    console.log(`${who}: ${runs} คน ${days} วัน`);
    for (const d of [1, 7, 14, 30].filter(i => i <= days)) console.log(`  วัน ${d}: เงินรวม 10^${col(1, q => q.days[d - 1].total)} ย้าย ${col(0, q => q.days[d - 1].moves)} ทำเล ${col(0, q => q.days[d - 1].locs)} Lv ${col(0, q => q.days[d - 1].fame)} แผง ${col(0, q => q.days[d - 1].stalls)} พนักงาน ${col(0, q => q.days[d - 1].staff)} คู่หู ${col(0, q => q.days[d - 1].duos)} ดาว ${col(0, q => q.days[d - 1].stars)}`);
    console.log(`  20 นาทีแรก: ห่างสุด ${list.map(q => q.gap.toFixed(1) + '@' + q.gapAt.toFixed(0)).join(' ')} นาที · ปลดล็อก (นาที) ${Object.keys(D.FEATURES).map(k => { const m = median(list.map(q => q.at(k))); return k + ' ' + (m < 3 * HOUR ? (m / MIN).toFixed(1) : m < Infinity ? (m / DAY).toFixed(1) + 'วัน' : '-'); }).join(', ')}`);
    if (days >= 7) { console.log(`  วันที่ย้าย: ${list.map(q => q.moves.map(m => m.toFixed(1)).join(',')).join(' | ')}`); console.log(`  เข้าเล่นแล้วไม่มีของใหม่: ${[0, 1, 2, 3].filter(k => k * 7 < days).map(k => 'สัปดาห์ ' + (k + 1) + ' ' + list.map(q => Math.round(q.empty(k) * 100) + '%').join('/')).join(' · ')}`); }
    return list;
}

/** เลนส์ของผู้เล่นแต่ละแบบ: เงินตอนนี้ / ชื่อเสียงกับของสะสม / ดูแลทีม */
const LENSES = { cash: {}, climb: { fame: 3, tix: 3, proj: 3 }, team: { mood: 3, xp: 2.5, lvl: 1.6 } };
module.exports = { HUMANS, human, humanTable, LENSES, simulate, firstMinutes, improveLayout, smartStaff, choiceValue, fxValue, shop, POLICY, MINDLESS, BUILDS, buildOf, START, VISITS, score };

if (require.main === module) {
    const mode = process.argv[2] || 'all', t0 = Date.now();
    const row = (name, r) => { const d = i => r.days[Math.min(r.days.length, i) - 1]; console.log(pad(name, 22), [1, 7, 14, 30].filter(i => i <= r.days.length).map(i => `d${i}: 10^${d(i).total.toFixed(1)} ย้าย${d(i).moves} Lv${d(i).fame} แผง${d(i).stalls} คน${d(i).staff}`).join(' | '), '| ย้ายวันที่', r.moves.map(x => x.toFixed(1)).join(','), '| แห้งสุด', r.dry, 'ครั้ง วัน', r.dryDay, 'สัปดาห์แรก', r.firstWeekDry); };
    const days = Number(process.argv[3]) || 30;
    if (mode === 'first') { const f = firstMinutes(); f.log.forEach(x => console.log((x.t / MIN).toFixed(2), x.k, x.id, x.lv || '')); console.log('ช่วงห่างสุด (นาที)', f.gap.toFixed(2)); }
    const only = process.argv[4];
    const PLAYERS = { casual: ['casual'], engaged: ['engaged'], neglect: ['neglect'], 'mindless-casual': ['casual', MINDLESS], 'mindless-engaged': ['engaged', MINDLESS], 'first-choice': ['casual', Object.assign({}, MINDLESS, { events: 'first', orders: true, tap: true })] };
    if (mode === 'all') Object.keys(PLAYERS).filter(k => !only || k === only).forEach(k => row(k, simulate({ who: PLAYERS[k][0], policy: PLAYERS[k][1], days })));
    if (mode === 'humans') for (const who of only || process.argv[5] ? [process.argv[5] || 'normal'] : ['normal', 'slow']) humanTable(who, days, Number(process.argv[4]) || 4);
    if (mode === 'taste') { // เลือกทางพิเศษถูกใจย่านคุ้มแค่ไหนในหนึ่งเดือน: taste <days> <runs>
        const runs = Number(process.argv[4]) || 8, avg = a => a.reduce((p, q) => p + q, 0) / a.length;
        for (const spec of ['right', 'random', 'first', 'wrong']) { const l = []; for (let seed = 1; seed <= runs; seed++) l.push(human({ seed, days, spec })); console.log(pad('คน ' + spec, 12), `หัวใจ ${avg(l.map(q => q.S.hearts)).toFixed(0)} เงินรวม 10^${avg(l.map(q => q.days[days - 1].total)).toFixed(1)} ย้าย ${avg(l.map(q => q.moves.length)).toFixed(1)} ครั้งที่ 5/7/8/9 วันที่ ${[4, 6, 7, 8].map(i => { const m = l.filter(q => q.moves.length > i).map(q => q.moves[i]); return m.length ? avg(m).toFixed(1) + (m.length < runs ? `(${m.length})` : '') : '-'; }).join(' / ')} ว่างสัปดาห์ 4 ${(avg(l.map(q => q.empty(3))) * 100).toFixed(0)}%`); }
        if (process.argv[5] === 'bots') for (const [name, spec] of [['right', 'smart'], ['random', 'random'], ['first', 'first'], ['wrong', 'wrong']]) { const q = simulate({ who: 'casual', days, policy: { spec } }); console.log(pad('บอท ' + name, 12), `หัวใจ ${q.S.hearts} เงินรวม 10^${q.days[days - 1].total.toFixed(1)} ย้าย ${q.moves.length}: ${q.moves.map(m => m.toFixed(1)).join(',')}`); }
    }
    if (mode === 'styles') for (const who of only ? [only] : ['casual', 'engaged']) for (const skills of ['active', 'premium', 'offline']) row(who + ' ' + skills, simulate({ who, days, policy: { skills } }));
    if (mode === 'ablate') for (const [n, p] of Object.entries({ full: {}, 'ไม่จัดผัง': { layout: false }, 'พนักงานมั่ว': { staff: 'first' }, 'ไม่มีพนักงาน': { staff: 'none' }, 'ไม่สนเหตุการณ์': { events: 'ignore' }, 'ไม่แตะ': { tap: false }, 'ซื้อถูกสุด': { buy: 'cheapest' }, 'spec แรกเสมอ': { spec: 'first' } })) row(n, simulate({ who: 'casual', days, policy: p }));
    console.log('เวลา', Date.now() - t0, 'ms');
}

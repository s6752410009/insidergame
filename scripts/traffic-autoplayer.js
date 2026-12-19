#!/usr/bin/env node
/**
 * ผู้เล่นอัตโนมัติของ "สี่แยกวุ่นวาย" — เล่นผ่าน API สาธารณะเท่านั้น (TrafficCore.act) ด้วยข้อจำกัดแบบคน
 *   expert : ตอบสนอง 250 ms, ไม่เกิน ~4 ครั้ง/วินาที
 *   clumsy : ตอบสนอง 730 ms, ไม่ถึง 1 ครั้ง/วินาที, กะความหนาแน่นผิด, พลาด/ลืมเหตุการณ์พิเศษบ่อย
 *   idle   : ไม่ทำอะไรเลย
 *   timer  : กดทุกจุดพร้อมกันทุก N วินาทีโดยไม่ดูถนนเลย (ลองหลาย N แล้วเอา N ที่ดีที่สุดของด่านนั้น) — ต้องแพ้คนที่อ่านรถ
 *
 *   node scripts/traffic-autoplayer.js --levels 1 --seeds 4            ทั้งย่าน 1
 *   node scripts/traffic-autoplayer.js --levels 1-3,2-8 --seeds 4
 *   node scripts/traffic-autoplayer.js --endless --seeds 4
 */
const C = require('../public/js/solo/traffic-core');
const L = require('../public/js/solo/traffic-levels');

const PROFILES = {
    expert: { react: 8, every: 8, miss: 0, forget: 0, bias: 1.2, min: 45, careful: true, noise: 0 },
    clumsy: { react: 22, every: 36, miss: 0.25, forget: 0.45, bias: 1.5, min: 75, careful: false, noise: 0.7 }
};

class Bot {
    constructor(g, profile, seed) {
        this.g = g; this.p = profile; this.queue = []; this.next = 10;
        this.r = { a: C.hashString('bot|' + seed) };
        this.blind = new Set(); this.seen = new Set();
    }
    tick() {
        const g = this.g;
        if (g.offer) { C.act(g, 'perk', this.choosePerk()); return; }
        while (this.queue.length && this.queue[0].at <= g.tick) { const q = this.queue.shift(); C.act(g, q.a, q.t); }
        if (g.tick < this.next) return;
        const best = this.decide();
        if (!best) { this.next = g.tick + 3; return; }
        this.next = g.tick + this.p.every;
        if (C.rnd(this.r) < this.p.miss) {
            if (C.rnd(this.r) < 0.3) this.queue.push({ at: g.tick + this.p.react, a: 'tap', t: Math.floor(C.rnd(this.r) * g.nodes.length) });
            return;
        }
        this.queue.push({ at: g.tick + this.p.react, a: best.a, t: best.t, n: best.n });
    }
    choosePerk() {
        const order = ['heart', 'careful', 'zen', 'insurance', 'robot', 'flex', 'news', 'radio', 'shelter', 'sensor', 'tyres', 'garage', 'keeper', 'skywalk', 'rhythm', 'surfer', 'sweets', 'busline', 'lunch', 'express', 'turbo', 'gamble'];
        let best = 0;
        this.g.offer.forEach((id, i) => { if (order.indexOf(id) < order.indexOf(this.g.offer[best])) best = i; });
        return best;
    }
    /** เหตุการณ์พิเศษที่ผู้เล่นมือใหม่มองไม่เห็น */
    notices(key, weight) {
        if (!this.seen.has(key)) { this.seen.add(key); if (C.rnd(this.r) < this.p.forget * (weight || 1)) this.blind.add(key); }
        return !this.blind.has(key);
    }
    /** รถไฟขบวนที่กำลังจะมา (ไอคอนเดียว = สังเกตเห็นหรือไม่เห็นครั้งเดียว ไม่ใช่สุ่มใหม่ทุกไม้กั้น) */
    trainKey() {
        const e = this.g.schedule.find(x => x.type === 'train' && x.state === 'warned');
        if (e) return (this.lastTrain = e.id);
        return this.lastTrain || 0;
    }
    /** แรงกดดันที่ "รู้สึก" — มือใหม่กะผิดได้มาก */
    feel(n, phase) { const p = C.pressure(this.g, n, phase); return this.p.noise ? p * (1 + (C.rnd(this.r) * 2 - 1) * this.p.noise) : p; }
    pending(n) { return this.queue.some(q => q.n === n.i); }
    decide() {
        const g = this.g;
        let best = null;
        const offer = (u, a, t, n) => { if (!best || u > best.u) best = { u, a, t, n }; };
        g.vehicles.forEach(v => { if (v.broken && !v.towing && !this.queue.some(q => q.a === 'tow' && q.t === v.id)) offer(60, 'tow', v.id, -1); });
        for (const n of g.nodes) {
            if (n.passive || this.pending(n)) continue;
            if (n.crash && !n.crash.tow) { offer(100, 'tap', n.i, n.i); continue; }
            if (n.dark) { if (!this.queue.some(q => q.t === n.i)) offer(120, 'tap', n.i, undefined); continue; }
            if (n.officer > 0 || n.robot || n.crash) continue;
            const idle = n.sig === C.GREEN;
            if (n.type === 'l') {
                const soon = C.trainSoon(g, n, this.p.careful ? 115 : 90) || n.trainIn;
                const want = soon ? 1 : 0;
                if (idle && want !== n.phase && (!soon || this.notices('train' + this.trainKey(), 0.3))) offer(soon ? 110 : 40, 'tap', n.i, n.i);
                continue;
            }
            const group = (n.type === 'b' || n.type === 'p') && this.groupNear(n);
            if (group && idle && n.phase === 1 && n.since > 20) { offer(62, 'tap', n.i, n.i); continue; }
            if (n.type === 'b') {
                if (!idle || (group && !(n.boats.length && n.boats[0].wait > 600))) continue;
                if (n.phase === 0 && n.boats.length && (n.boats[0].wait > 60 || C.pressure(g, n, 0) < 1)) offer(30 + n.boats[0].wait / 15, 'tap', n.i, n.i);
                if (n.phase === 1 && !n.boats.length && !n.boat) offer(50, 'tap', n.i, n.i);
                continue;
            }
            if (n.type === 'p') {
                if (!idle || (group && n.crowdWait < 800)) continue;
                const cars = C.pressure(g, n, 0);
                if (n.phase === 0 && n.crowd > 0 && n.since > 60 && (n.crowdWait > 420 || n.crowd * 1.2 > cars + 3)) offer(8 + n.crowdWait / 40, 'tap', n.i, n.i);
                if (n.phase === 1 && (n.crowd === 0 || n.since > 110)) offer(25, 'tap', n.i, n.i);
                continue;
            }
            if (n.type === 'g') { this.gate(n, offer); continue; }
            this.junction(n, offer);
        }
        return best;
    }
    /** มีชุดรถที่ยังไม่เสียกำลังจะมาถึงทางม้าลาย/สะพาน/ไฟปล่อยรถนี้ */
    groupNear(n) {
        const g = this.g;
        if (n.phase === 0 && g.schedule.some(e => e.type === 'platoon' && e.state === 'warned' && this.notices('platoon' + e.id))) return true; // ไอคอนเตือนแล้ว อย่าเพิ่งปิดถนน
        return g.vehicles.some(v => { if (!v.platoon || v.platoon.cut || !this.notices('platoon' + v.platoon.event)) return false; const to = this.distTo(v, n); return to && to.d < 190; });
    }
    gate(n, offer) {
        const g = this.g;
        if (this.groupNear(n)) { if (n.sig === C.GREEN && n.phase === 1) offer(62, 'tap', n.i, n.i); return; }
        const ringLink = n.arms.map(a => a && a.road.a.type === 'r' ? a.road.a : (a && a.road.b && a.road.b.type === 'r' ? a.road.b : null)).find(Boolean);
        if (n.sig !== C.GREEN || n.since < 25) return;
        // วงเวียนแน่น = ปิดทางที่ยังรอไหว เหลือเปิดเฉพาะทางที่ใกล้หมดความอดทน
        const ring = ringLink ? ringLink.ringCount : 0;
        let worst = 0, near = 0;
        g.vehicles.forEach(v => { const to = this.distTo(v, n); if (to && to.d < 130) { near++; worst = Math.max(worst, v.wait / v.pat); } });
        if (n.phase === 1 && near && (ring <= 2 || worst > 0.45)) offer(14 + worst * 60, 'tap', n.i, n.i);
        else if (n.phase === 0 && ring >= 4 && worst < 0.2 && n.since > 45 && !this.noGates) offer(16, 'tap', n.i, n.i);
    }
    /** ระยะถึงเส้นหยุดของแยก n (Infinity = ไม่ได้มุ่งมา) */
    distTo(v, n) {
        const g = this.g;
        let d = -v.s;
        for (let k = v.ri; k < v.route.length && k < v.ri + 6; k++) {
            const s = g.segs[v.route[k]];
            if (s.kind === 'conn' && s.node === n.i) return { d, seg: s };
            d += s.len;
        }
        return null;
    }
    junction(n, offer) {
        const g = this.g, P = this.p, phases = n.def.phases;
        if (n.sig === C.HELD) {
            const chasing = g.vehicles.some(v => v.T.runsRed && (this.distTo(v, n) || { d: 999 }).d < 150 || (v.T.runsRed && n.box.some(b => b.v === v)));
            const walking = n.scramble && (n.crowd > 0 && n.since < 130 || n.walkers.length);
            const clearing = n.type === 'o' && n.box.length > 0;
            if (!chasing && !walking && !clearing) offer(45, 'tap', n.i, n.i);
            return;
        }
        if (n.sig !== C.GREEN) return;
        let locked = false, force = -1, urgent = 0;
        for (const v of g.vehicles) {
            if (v.wreck || (!v.T.special || v.type === 'icecream')) continue;
            const inBox = n.box.some(b => b.v === v);
            const to = this.distTo(v, n);
            if (v.type === 'parade') {
                if (v.convoy.split || !this.notices('parade' + v.convoy.id)) continue;
                const started = v.convoy.members.some(m => m && (m.gone || n.box.some(b => b.v === m) || !this.distTo(m, n)));
                if (inBox || (to && started)) locked = true;
                if (to && to.d < 130 && !started) { const ph = this.phaseOf(n, to.seg); if (ph !== n.phase && urgent < 60) { force = ph; urgent = 60; } else if (ph === n.phase) locked = true; }
                // สมาชิกที่ยังไม่ออกมา
                if (inBox && v.convoy.members.length) locked = true;
            } else if (v.T.runsRed && to && to.d < 150 && this.notices('chase' + v.chase.id)) {
                const ph = this.phaseOf(n, to.seg);
                if (ph === n.phase) locked = true; else if (urgent < 80) { force = ph; urgent = 80; }
            } else if (v.T.runsRed && inBox) locked = true;
            else if (v.type === 'ambulance' && to && to.d < 240 && !v.late) {
                const ph = this.phaseOf(n, to.seg);
                if (ph === n.phase) { if (to.d < 120) locked = true; } else if (urgent < 70) { force = ph; urgent = 70; }
            }
        }
        // ชุดรถที่ต้องผ่านโดยไม่หยุด: เปิดทางรอตั้งแต่ยังไม่เข้าแผนที่ แล้วค้างไว้จนหมดชุด
        for (const c of g.platoons || []) {
            if (c.cut || !this.notices('platoon' + c.event)) continue;
            for (const v of g.vehicles) {
                if (v.platoon !== c) continue;
                const to = this.distTo(v, n);
                if (n.box.some(b => b.v === v)) { if (g.vehicles.some(o => o.platoon === c && this.distTo(o, n))) locked = true; continue; }
                if (!to || to.d > 200) continue;
                const ph = this.phaseOf(n, to.seg);
                if (ph === n.phase) locked = true; else if (urgent < 65) { force = ph; urgent = 65; }
            }
        }
        for (const e of g.schedule) {
            if (e.type !== 'platoon' || e.state !== 'warned' || e.at - g.tick > (P.careful ? 75 : 30) || !this.notices('platoon' + e.id)) continue;
            const from = g.portals[e.portal];
            if (from.node !== n.i || urgent) continue;
            const ways = n.conns.map(id => g.segs[id]).filter(c => c.arm === from.arm);
            if (!ways.length) continue;
            const ph = this.phaseOf(n, ways.find(c => c.turn === 0) || ways[0]);
            if (ph === n.phase) locked = true; else { force = ph; urgent = 40; }
        }
        // ขบวนที่ยังออกไม่ครบ
        for (const c of g.convoys) if (!c.split && c.cleared < c.n && n.box.some(b => b.v.convoy === c)) locked = true;
        if (locked) return;
        if (force >= 0) { offer(urgent, 'tap', n.i, n.i); return; }
        if (n.scramble && n.crowd > 0 && (n.crowdWait > 420 || n.crowd > 11) && n.since > 45) { offer(35 + n.crowdWait / 30, 'hold', n.i, n.i); return; }
        if (n.since < P.min) return;
        const cur = this.feel(n, n.phase);
        let top = 0, want = -1;
        for (let p = 0; p < phases; p++) if (p !== n.phase) { const q = this.feel(n, p); if (q > top) { top = q; want = p; } }
        if (want < 0 || top < cur * P.bias + 0.5) return;
        if (P.careful && this.longComing(n) && cur > 0 && top < cur * 3 + 6) return;
        if (n.type === 'o' && n.box.length && P.careful) { offer(5 + top, 'hold', n.i, n.i); return; }
        offer(5 + top, 'tap', n.i, n.i);
    }
    phaseOf(n, conn) { for (let p = 0; p < n.def.phases; p++) if ((conn.mask >> p) & 1) return p; return 0; }
    /** มีรถยาว/รถเร็วกำลังจะเข้าแยกพอดี — คนเล่นเก่งจะรอให้ผ่านก่อน */
    longComing(n) {
        const g = this.g;
        return g.vehicles.some(v => {
            if (v.v < 15) return false;
            const to = this.distTo(v, n);
            return to && to.d > 0 && to.d < (v.T.len > 25 ? 60 : 14) && ((to.seg.mask >> n.phase) & 1);
        });
    }
}

function playRun(cfg, profileName) {
    const g = C.createGame(cfg);
    const bot = profileName === 'idle' ? null : new Bot(g, PROFILES[profileName], cfg.seed);
    const max = cfg.maxTicks || 1e9;
    while (!g.over && g.tick < max) { if (bot) bot.tick(); if (!g.over && !g.offer) C.step(g); else if (!bot) C.act(g, 'perk', 0); }
    return { game: g, result: C.result(g) };
}

const TIMER_SECONDS = [3, 4, 5, 6, 7, 8, 9, 10, 12, 15, 20];
/** กดทุกแยก ทางม้าลาย ไม้กั้น สะพาน และไฟปล่อยรถพร้อมกันทุก sec วินาที · เปิดไฟที่ดับและเรียกรถลากให้ด้วย */
function playTimer(cfg, sec) {
    const g = C.createGame(cfg), per = Math.round(sec * C.HZ);
    while (!g.over) {
        if (g.offer) { C.act(g, 'perk', 0); continue; }
        if (g.tick && g.tick % per === 0) for (const n of g.nodes) if (!n.passive && !n.dark && !n.crash) C.act(g, 'tap', n.i);
        if (g.tick % 15 === 7) {
            for (const n of g.nodes) if (n.dark || (n.crash && !n.crash.tow)) C.act(g, 'tap', n.i);
            for (const v of g.vehicles.slice()) if (v.broken && !v.towing) C.act(g, 'tow', v.id);
        }
        C.step(g);
    }
    return { game: g, result: C.result(g) };
}
/** N ที่ดีที่สุดของด่าน: ชนะมากสุด แล้วค่อยดู 3 ดาว · star3 = จำนวนครั้งที่ได้ 3 ดาวรวมทุก N */
function assessTimer(levelId, seeds, seconds) {
    const best = { sec: 0, wins: -1, three: 0 };
    let star3 = 0;
    for (const sec of seconds || TIMER_SECONDS) {
        let wins = 0, three = 0;
        for (let i = 1; i <= seeds; i++) { const r = playTimer({ mode: 'campaign', levelId, seed: 's' + i }, sec).result; if (r.win) wins++; if (r.stars === 3) three++; }
        star3 += three;
        if (wins > best.wins || (wins === best.wins && three > best.three)) Object.assign(best, { sec, wins, three });
    }
    return Object.assign(best, { star3 });
}

/** สรุปด่านเดียวหลาย seed */
function assess(levelId, seeds) {
    const out = { id: levelId, expertWins: 0, stars: [], clumsyWins: 0, clumsyStars: 0, idleWins: 0, starSeeds: [0, 0, 0], detail: [] };
    for (let i = 0; i < seeds; i++) {
        const seed = 's' + (i + 1);
        const e = playRun({ mode: 'campaign', levelId, seed }, 'expert').result;
        const c = playRun({ mode: 'campaign', levelId, seed }, 'clumsy').result;
        const z = playRun({ mode: 'campaign', levelId, seed }, 'idle').result;
        if (e.win) out.expertWins++;
        if (c.win) out.clumsyWins++;
        if (z.win) out.idleWins++;
        out.clumsyStars += c.stars;
        out.stars.push(e.stars);
        e.goals.forEach((x, k) => { if (x.met) out.starSeeds[k]++; });
        out.detail.push({ e, c, z });
    }
    return out;
}

module.exports = { playRun, playTimer, assess, assessTimer, Bot, PROFILES, TIMER_SECONDS };

if (require.main === module) {
    const arg = name => { const i = process.argv.indexOf('--' + name); return i < 0 ? null : (process.argv[i + 1] || ''); };
    const seeds = Number(arg('seeds')) || 3;
    if (process.argv.includes('--endless')) {
        for (let i = 1; i <= seeds; i++) for (const p of ['expert', 'clumsy', 'idle']) {
            const t = Date.now(), r = playRun({ mode: 'endless', seed: 'e' + i, tools: [] }, p).result;
            console.log('endless e' + i, p.padEnd(7), 't=' + (r.ticks / 30 | 0) + 's', 'score', r.score, 'stage', r.stage, 'cleared', r.stats.cleared, 'crash', r.stats.crashes, r.reason, (Date.now() - t) + 'ms');
        }
    } else {
        const want = (arg('levels') || '1,2,3,4,5').split(',');
        for (const l of L.LEVELS.filter(x => want.includes(x.id) || want.includes(String(x.district)))) {
            const a = assess(l.id, seeds);
            const why = (list) => list.map(r => r.win ? '*' + r.stars : r.reason.slice(0, 4) + '@' + (r.ticks / 30 | 0)).join(' ');
            console.log(l.id, l.name.padEnd(24), `expert ${a.expertWins}/${seeds} [${a.starSeeds}]`, why(a.detail.map(d => d.e)),
                '| goals', a.detail[0].e.goals.map((x, k) => x.type + ' ' + a.detail.map(d => d.e.goals[k].value).join('/') + '>' + x.n).join(', '),
                `| clumsy ${a.clumsyWins}/${seeds}`, why(a.detail.map(d => d.c)), `| idle ${a.idleWins}`, why(a.detail.map(d => d.z)));
            if (process.argv.includes('--why')) a.detail.forEach((d, i) => console.log('   s' + (i + 1), 'E crashes', d.e.stats.crashes, 'angry', d.e.stats.angry, 'failed', d.e.stats.failed, '| C crashes', d.c.stats.crashes, 'angry', d.c.stats.angry, 'failed', d.c.stats.failed));
        }
    }
}

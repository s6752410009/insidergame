/**
 * ศึกปากซอย — ผู้เล่นอัตโนมัติ (ไม่มี DOM) ใช้กับปุ่มสู้ออโต้ในด่านที่ได้ 3 ดาวแล้ว และเป็นฐานของ scripts/soi-autoplayer.js
 * อ่านแค่สิ่งที่คนมองเห็นบนสนาม · ตัดสินใจไม่เกิน ~3 ครั้งต่อวินาที และช้ากว่าที่เห็น 250 ms
 *   const bot = SoiAuto.createBot(); ... ก่อน step ทุกครั้ง: bot.tick(g);
 */
(function (root, factory) {
    const node = typeof module === 'object' && module.exports;
    const api = node ? factory(require('./soi-defs'), require('./soi-core'), require('./soi-stages')) : factory(root.SoiDefs, root.SoiCore, root.SoiStages);
    if (node) module.exports = api;
    else root.SoiAuto = api;
})(typeof self !== 'undefined' ? self : this, function (D, C, S) {
    'use strict';
    const HZ = C.HZ, abs = Math.abs, max = Math.max, min = Math.min;
    const EXPERT = { every: 6, jitter: 3, delay: 5, slip: 0, aim: 0, notice: 1, lanes: true, orders: true, cannon: true, ability: true, upgrade: true, counter: true, swap: true, cast: true, heed: true };

    // น้ำหนักการตัดสินใจ · หาจาก scripts/soi-autoplayer.js learn
    const W = { fore: 0.11, el: 0.576, aa: 0.48, lack: 0.9, bare: 0.6, splash: 0.08, costExp: 0.25, dangerExp: 0.15, waitMax: 16, waitCost: 0.03, rnd: 0.2, upNeed: 180, saveNeed: 7, dangerR: 1.1, dangerX: 151, charge: 1.5, retreat: 0.55, hold: 0.51, hurt: 0.5, shot0: 0.9, shot1: 1.4, shot2: 5, needK: 1.15, ordGap: 30, smart: 0, div: 1, castWait: 12 };
    /** ยกกำลังเศษส่วนด้วย sqrt เท่านั้น (ผลเท่ากันทุก browser) */
    function root(x, e) { const a = Math.sqrt(x), b = Math.sqrt(a), c = Math.sqrt(b); let n = Math.round(e * 8), v = 1; while (n >= 4) { v *= a; n -= 4; } if (n >= 2) { v *= b; n -= 2; } return n ? v * c : v; }
    const FRONT = { tank: 1, melee: 0.75, siege: 0.9, summoner: 0.6, assassin: 0.35, support: 0.15, ranged: 0, splash: 0, healer: 0 };
    const UTIL = { howl: 0.25, crow: 0.7, fish: 1.1, coffee: 0.6, raincall: 0.5, shell: 0.25, sticky: 0.5, venom: 0.8, sweep: 0.3, stampede: 0.35, stomp: 0.4, backstab: 0.45, duel: 0.35, snatch: 0.35, carry: 0.1, reflect: 0.35, drain: 0.3, headbutt: 0.25, dig: 0.25, seeds: 0.2, coconut: 0.5, droppings: 0.4, pickpocket: 0.15, mimic: 0.1 };
    /** ค่าประมาณพลังของตัวหนึ่ง (√ เลือด x แรงตี) */
    function cardPower(T, mult) { const dps = T.atk / T.cd * HZ * (T.splash ? 1.7 : 1) * (T.range > 90 ? 1.35 : 1); return Math.sqrt(T.hp * max(6, dps)) * mult * (1 + (UTIL[T.base && T.base.id] || 0)); }
    function bodyPower(u) { const dps = u.atk / u.cd * HZ * (u.splash ? 1.7 : 1) * (u.range > 90 ? 1.35 : 1); return Math.sqrt(max(1, u.hp + u.shield) * max(4, dps)) * (u.boss ? 1.25 : 1); }

    function createBot(opts) {
        const o = Object.assign({}, EXPERT, opts || {});
        const r = { a: C.hashString('bot' + (o.seed || '')) };
        const rand = function () { r.a = (r.a + 0x6D2B79F5) >>> 0; let t = r.a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
        const queue = [], seen = {}, w = Object.assign({}, W, o.w || {});
        let next = 10, saving = false, lastOrder = -99, dodging = false;

        const H = function (k) { return o.heed === true || o.heed === k; };
        function field(g) { // ภาพรวมสนามต่อเลน (2 = ข้างหลังตอนโดนล้อม)
            const L = [0, 1, 2].map(function () { return { us: 0, foe: 0, front: g.cartX, foeFront: C.FIELD, n: 0, m: 0, air: 0, armour: 0, tank: 0, back: 0, el: { spicy: 0, sweet: 0, sour: 0 }, shot: 0, under: 0, heal: 0 }; });
            g.A.forEach(function (u) { if (u.still || u.escort || u.ride) return; const l = L[u.rear ? 2 : u.lane], p = bodyPower(u); l.us += p; l.n++; if (!u.rear && u.x > l.front) l.front = u.x; l.tank += u.hp * (FRONT[u.T.role] || 0); if (u.range > 90) l.back++; if (u.T.role === 'healer') l.heal++; });
            g.B.forEach(function (u) { if (u.fort) { L[u.lane].fort = true; return; } const l = L[u.rear ? 2 : u.lane], p = bodyPower(u) * (u.rear ? 1 : 1 + (C.FIELD - u.x + g.cartX) / 1400); l.foe += p; l.m++; if (u.x < l.foeFront) l.foeFront = u.x; if (u.air) l.air += p; l.armour += u.armour; l.el[u.el] += p; if (u.range > 90) l.shot += p; if (u.T.skills && u.T.skills[0] && u.T.skills[0].id === 'burrow') l.under += p; });
            if (o.counter && o.fore !== false) C.forecast(g, 5 * HZ).forEach(function (q) { const T = D.ENEMIES[q.type] || D.BOSSES[q.type]; const p = Math.sqrt(T.hp * g.kHp * T.atk * g.kAtk / T.cd * HZ) * w.fore, i = q.lane === 'b' ? 2 : q.lane === 'r' && g.lanes > 1 || q.lane === 1 ? 1 : 0; L[i].foe += p; L[i].el[g.stage.el || T.el] += p; if (T.air) L[i].air += p; });
            return L;
        }
        function say(g, name, arg) { queue.push({ at: g.tick + o.delay, name: name, arg: arg }); return true; }

        // ---------- ท่าบอส: ลองคิดว่าแต่ละคำสั่งพาใครหลุดวงได้บ้าง ----------
        function dodge(g) {
            const tl = g.teles.filter(function (t) { return !t.minor && t.n - t.t >= o.delay; })[0];
            if (!tl) return -1;
            if (seen[tl.id] === undefined) seen[tl.id] = rand() < o.notice;
            if (!seen[tl.id]) return -1;
            const m = tl.p, kind = tl.kind;
            if (!m.mult && kind !== 'abyss' && kind !== 'swallow') return kind === 'overload' ? 1 : -1;
            if (kind === 'express') return 2;
            const boss = g.B.filter(function (b) { return b.id === tl.src; })[0] || (kind === 'roar' ? { x: C.FIELD, atk: tl.dmg } : null); if (!boss) return -1;
            let best = -1, score = 1e12;
            [0, 1, 2, 3].forEach(function (ord) {
                let s = ord === 0 ? 0 : ord === g.order ? 0 : 1;
                g.A.forEach(function (u) {
                    if (u.still || u.rear || u.escort || tl.lane !== 2 && u.lane !== tl.lane) return;
                    let v = u.speed * g.m.speed * (u.chill > 0 ? 0.5 : 1), x = u.x;
                    if (ord === 3) x -= v * 1.7 * max(0, tl.t - 3); else if (ord !== 2 && !u.tgt) x += v * (ord === 1 ? 1.4 : 1) * tl.t;
                    if (kind === 'abyss') x = min(boss.x - 30, x + m.pull * tl.t * (ord === 2 ? 0.1 : u.kbRes >= 1 ? 0 : 1));
                    if (kind === 'swallow') { if (u.id === tl.tgt && u.kbRes < 0.8 && boss.x - x < 250) s += u.maxHp * 2; return; }
                    if (x >= tl.x0 && x <= tl.x1) s += min(u.hp + u.shield, boss.atk * m.mult * (ord === 2 ? 0.7 : ord === 3 ? 0.85 : ord === 1 ? 1.3 : 1)) * (u.hp <= boss.atk * m.mult ? 1.5 : 1);
                    else if (ord === 3) s += u.atk * 0.4;
                });
                if (s < score - 0.01) { score = s; best = ord; }
            });
            return best;
        }
        function wantOrder(g, L) {
            const d = dodge(g); dodging = d >= 0; if (dodging) return d;
            let us = 0, foe = 0, hurt = 0, n = 0, near = 0;
            g.A.forEach(function (u) { if (u.still || u.rear || u.ride || u.escort) return; us += bodyPower(u); n++; if (u.hp < u.maxHp * 0.35) hurt++; });
            const front = max(L[0].front, L[1].front);
            g.B.forEach(function (u) { if (!u.rear && !u.fort && u.x < front + 320) { foe += bodyPower(u); near++; } });
            if (!n) return 0;
            const t = g.train;
            if (t && t.warn > 0 && t.warn < 60) { let a = 0; g.A.forEach(function (u) { if (u.lane === 0 && !u.air && !u.rear && u.x > t.x0 - 60 && u.x < t.x1 + 20) a++; }); if (a) return g.A.some(function (u) { return u.lane === 0 && u.x > t.x0; }) ? 3 : 2; }
            if (H('hold') && g.fx.windIn > 0 && g.fx.windIn < o.delay + o.every + 20 && g.fx.windNext < 0 && g.A.filter(function (u) { return !u.still && u.kbRes < 0.8; }).length >= 2) return 2; // เกาะให้แน่นก่อนลมพัดสวน
            if (g.tw.survive) return us > foe * 1.6 ? 0 : 2;
            if (foe > 0 && us < foe * w.retreat && front > g.cartX + 330) return 3;
            if (g.order === 3 && us < foe * 0.95 && front > g.cartX + 130) return 3;
            if (hurt >= 3 && hurt > n * w.hurt && front > g.cartX + 260 && us < foe * 1.2) return 3;
            if (us > foe * w.charge + 60) return 1;
            if (us < foe * w.hold) return 2;
            return 0;
        }

        // ---------- ปืนใหญ่ ----------
        function shot(g) {
            const boss = g.B.filter(function (b) { return b.boss; })[0]; let pick = g.dishI;
            if (boss && boss.T.id === 'cable' && boss.phase >= 1 && g.shots < 2 && !g.teles.some(function (t) { return t.kind === 'overload'; })) return false;
            let best = null, score = g.shots >= g.shotMax ? w.shot0 : g.shots >= 2 ? w.shot1 : w.shot2;
            const spots = g.B.filter(function (u) { return !u.under && !u.fort; });
            const pair = o.swap && g.dishes.length > 1 && D.DISH_MATES[g.dishes[0].dish.id].indexOf(g.dishes[1].dish.id) >= 0;
            for (let d = 0; d < (o.swap ? g.dishes.length : 1); d++) for (let i = 0; i < spots.length; i++) {
                const k = o.swap ? d : g.dishI, dish = g.dishes[k].dish, R = dish.radius * g.m.shellRadius, c = spots[i]; let s = 0;
                for (let j = 0; j < spots.length; j++) {
                    const u = spots[j]; if (u.lane !== c.lane || abs(u.x - c.x) > R) continue;
                    let v = min(1.6, 0.55 + u.maxHp / (260 * g.kHp)) * C.elemMult(dish.el, u.el);
                    if (dish.status === 'burn' && (u.chill > 0 || u.sauce > 0 || u.poisonN > 2 || u.root > 0)) v *= 1.7;
                    if (dish.status === 'chill' && (u.wet > 0 || u.burn > 0)) v *= 1.8;
                    if (dish.status === 'wet' && u.chill > 0) v *= 1.8;
                    if (dish.status === 'fear' && u.root > 0 || dish.status === 'root' && u.fear > 0) v *= 1.6;
                    if (dish.status === 'sauce' && u.armour > 5) v *= 1.6;
                    if ((dish.status === 'sauce' || dish.status === 'root') && u.burn > 0) v *= 1.7;
                    if (pair && g.shots > 1 && u.maxHp > 90 * g.kHp) v *= 1.25; // มีนัดต่อให้คอมโบ
                    if (u.type === 'bomber' && g.A.every(function (a) { return a.lane !== u.lane || abs(a.x - u.x) > 90; })) v += 0.7;
                    if (u.x < g.cartX + 260) v *= 1.35;
                    if (u.boss) v += g.teles.some(function (t) { return t.src === u.id; }) ? 1 : 0.5;
                    s += v;
                }
                if (H('wire') && g.wires && !g.wires.cool && c.lane === 1 && c.x >= g.wires.x0 && c.x <= g.wires.x1) g.units.forEach(function (u) { if (!u.dead && u.lane === 1 && !u.still && u.x >= g.wires.x0 && u.x <= g.wires.x1) s += u.side ? 0.9 : -0.6; });
                if (k !== g.dishI) s *= 0.97;
                if (s > score) { score = s; best = c; pick = k; }
            }
            const ro = g.teles.filter(function (t) { return t.kind === 'roar' && !t.cut && t.t > 24 && t.n - t.t >= o.delay; })[0];
            if (ro && g.A.filter(function (u) { return u.x > ro.x0; }).length >= 2) { const b = C.solveAim(g, 0, C.FIELD - 20) || C.solveAim(g, 0, C.FIELD - 70); if (b && b.n + o.delay < ro.t) return say(g, 'fire', C.encodeFire(b.angle, b.power)); }
            if (!best) return false;
            const back = best.rear, lead = best.tgt || best.stun > 0 || best.root > 0 ? 0 : best.speed * best.dir;
            let a = C.solveAim(g, back ? 0 : best.lane, best.x + lead * (o.delay + 18), back);
            if (!a) return false;
            if (lead) a = C.solveAim(g, back ? 0 : best.lane, best.x + lead * (o.delay + a.n), back) || a;
            let p = a.power; if (o.aim) p = max(20, min(100, p + Math.round((rand() * 2 - 1) * o.aim)));
            if (pick !== g.dishI) say(g, 'swap', 0);
            return say(g, 'fire', C.encodeFire(a.angle, p, back));
        }

        // ---------- เลือกเลน + การ์ด ----------
        function cardScore(g, i, lane, L) {
            const c = g.deck[i], T = c.T, l = L[lane], id = T.base.id;
            if (lane === 1 && T.lanes === 's') return -1;
            let p = cardPower(T, c.mult);
            if (id === 'mimic') { const b = g.lastDeployed; p = b ? cardPower(b.T, b.mult) * (c.tr.echo ? 1.2 : 0.8) : 40; if (lane === 1 && b && b.T.lanes === 's') return -1; }
            if (!o.counter || o.smart === false) return p * (0.6 + rand() * 0.8);
            const p0 = p;
            let e = 0, t = 0; D.ELEMENT_IDS.forEach(function (k) { t += l.el[k]; e += l.el[k] * C.elemMult(T.el, k); });
            if (t) p *= 1 + (e / t - 1) * w.el;
            const airShare = l.foe ? min(1, l.air / l.foe) : 0;
            if (!T.aa) p *= 1 - airShare * w.aa;
            const fr = FRONT[T.role] || 0, lack = max(0, 1 - l.tank / (550 * g.pow));
            p *= 1 + fr * lack * w.lack;
            if (fr < 0.3 && l.tank < 200 * g.pow && !T.air) p *= w.bare;
            if (T.splash || id === 'sweep' || id === 'stomp') p *= 1 + min(0.5, l.m * w.splash);
            if (id === 'fish') p *= l.n >= 2 ? (l.heal ? 0.5 : 1.25) : 0.25;
            if (id === 'crow' || id === 'coffee' || id === 'raincall') p *= l.n >= 2 ? (g.A.some(function (u) { return u.type === T.id; }) ? 0.5 : 1.2) : 0.4;
            if (id === 'dig') p *= 1 + min(0.8, l.under / (l.foe + 1));
            if (id === 'shell' && l.shot) p *= 1 + min(0.8, l.shot / (l.foe + 1));
            if ((id === 'snatch' || id === 'venom') && l.armour > 8) p *= 1.3;
            if (g.fx.dark && T.range > 90) p *= 0.75;
            if (g.fx.flood > 20 && lane === 0 && T.clan !== 'canal' && !T.air) p *= 0.4;
            if (id === 'stampede' && l.m < 2) p *= 0.7;
            if (T.role === 'siege') p *= g.baseOpen && l.foe < l.us ? 1.35 : 0.9;
            if (w.smart !== 1) p = p0 + (p - p0) * w.smart;
            const sale = C.cost(g, i) / T.cost;
            return p / sale * (1 - w.rnd + rand() * 2 * w.rnd);
        }
        function spendPlan(g, L) {
            const lanes = !o.lanes ? [0] : g.tw.twoside ? (g.lanes > 1 ? [0, 1, 2] : [0, 2]) : g.lanes > 1 ? [0, 1] : [0];
            let lane = 0, need = -1e9, danger = false;
            lanes.forEach(function (l) {
                const f = L[l]; let n = f.foe * w.needK - f.us;
                if (f.foeFront < g.cartX + 330 && l < 2 || l === 2 && f.m) n += 60 + f.foe * 0.4;
                if (f.foe > 0 && f.us === 0) n += 50;
                if (g.lock && g.lock.lane === l) n -= 1e6;
                if (l === 2 && !f.foe) n -= 200;
                if (g.shrine && l === g.shrine.lane && g.shrine.owner !== 1) n += 35;
                if (g.tw.escort && l === 0) n += 60;
                if (f.fort) n += 25;
                if (n > need) { need = n; lane = l; }
                if (f.foe > f.us * w.dangerR && f.foeFront < g.cartX + w.dangerX) danger = true;
            });
            // ลงทุนตอนไม่โดนกดดัน
            const price = D.WALLET.price[g.wallet];
            if (o.greedUp && price !== undefined) { if (g.money >= price) return say(g, 'upgrade', 0); if (g.A.length) return false; } // เทสต์: ลงทุนอย่างเดียว
            if (o.upgrade && price !== undefined && !g.tw.noincome && !danger && need < w.upNeed * g.pow + g.stageTick / 60 && g.stage.time * HZ - g.stageTick > 50 * HZ && g.base > g.baseMax * 0.3) {
                if (g.money >= price) { saving = false; return say(g, 'upgrade', 0); }
                if (need < w.saveNeed && g.A.length >= 1 + g.wallet) { saving = true; return false; }
            }
            saving = false;
            if (g.tw.noincome && need < -60 && g.money < 400) return false;
            if (g.stage.goals.some(function (x) { return x.t === 'deploy' || x.t === 'spend'; }) && need < -80) return false;
            let best = -1, score = 0;
            for (let i = 0; i < g.deck.length; i++) {
                if (g.deck[i].cd > 26) continue;
                const p = C.cost(g, i); if (p > g.cap) continue;
                let s = cardScore(g, i, lane, L); if (s < 0) continue;
                if (g.money < p) { const wait = (p - g.money) / max(1, g.income); if (danger && wait > 1.5) continue; if (wait > w.waitMax) continue; s *= max(0.1, 1 - wait * w.waitCost); }
                if (w.div) { let k = 0; for (let j = 0; j < g.A.length; j++) if (g.A[j].card === g.deck[i].id) k++; if (o.most && o.love === g.deck[i].id && k >= o.most) continue; s /= 1 + k * w.div; }
                if (o.love === g.deck[i].id) s *= 4;
                s /= root(p, w.costExp + (danger ? w.dangerExp : 0));
                if (s > score) { score = s; best = i; }
            }
            if (best < 0) return false;
            if (o.slip && rand() < o.slip) { best = Math.floor(rand() * g.deck.length); if (lanes.length > 1 && rand() < 0.5) lane = lanes[Math.floor(rand() * lanes.length)]; }
            if (!C.canDeploy(g, best, lane)) return false;
            return say(g, 'deploy', best + 10 * lane);
        }
        function useAbility(g, L) {
            const a = g.ability.id, boss = g.B.filter(function (b) { return b.boss; })[0];
            const close = g.B.filter(function (u) { return !u.fort && u.x < g.cartX + 260 && u.x > g.cartX - 260; });
            let threat = 0; close.forEach(function (u) { threat += bodyPower(u); });
            let us = 0, low = 0, n = 0; g.A.forEach(function (u) { if (u.still || u.escort) return; n++; us += bodyPower(u); if (u.hp < u.maxHp * 0.55) low++; });
            if (boss && (a === 'airhorn' || a === 'neon')) { if (g.teles.some(function (t) { return t.kind === 'overload' || t.open && boss.guard > 0 && boss.poise + g.ability.poise * D.GUARD.gain >= boss.T.poise; })) return say(g, 'ability', 0); if (boss.poise > boss.T.poise * 0.55) return say(g, 'ability', 0); }
            if (a === 'airhorn' || a === 'neon') return (threat > us * 0.7 && threat > 60 * g.pow || g.B.length >= 8) && say(g, 'ability', 0);
            if (a === 'feast') return low >= 3 && say(g, 'ability', 0);
            if (a === 'rush') return g.deck.filter(function (c) { return c.cd > 30; }).length >= 3 && g.money < g.cap * 0.6 && say(g, 'ability', 0);
            if (a === 'thread') return (low >= 3 || g.teles.some(function (t) { return !t.minor && t.p.mult && t.t < 16; }) && n >= 4) && say(g, 'ability', 0);
            if (a === 'decoy') return (threat > us * 0.5 && threat > 50 * g.pow || low >= 4) && say(g, 'ability', 0);
            return false;
        }
        // ---------- ท่าจากการ์ด: รอจังหวะที่คุ้ม ----------
        const full = [];
        function useCast(g) {
            const foes = g.B.filter(function (u) { return !u.fort && !u.under; }), boss = foes.filter(function (u) { return u.boss; })[0], open = g.teles.some(function (t) { return !t.minor && !t.cut; });
            for (let i = 0; i < g.deck.length; i++) {
                if (!(g.deck[i].charge >= 100)) continue;
                const q = C.castInfo(g, i); if (!q.ready) continue;
                if (o.mash) return say(g, 'cast', i); // เทสต์: กดทันทีที่เต็ม
                const u = g.A.filter(function (w) { return w.id === q.caster; })[0], S1 = D.CASTS[g.deck[i].id];
                let n = 0, pow = 0, hurt = 0, m = 0;
                foes.forEach(function (w) { if ((S1.both || w.lane === u.lane) && abs(w.x - u.x) <= S1.r) { n++; pow += bodyPower(w); } });
                g.A.forEach(function (w) { if (w.still || w.escort || !(S1.both || w.lane === u.lane) || abs(w.x - u.x) > S1.r) return; m++; hurt += 1 - w.hp / w.maxHp; });
                const near = boss && abs(boss.x - u.x) <= S1.r && (S1.both || boss.lane === u.lane), hot = pow > 110 * g.pow, dying = u.hp < u.maxHp * 0.35;
                let ok = q.gold; // จังหวะทองกดเลย ไม่งั้นรอให้คุ้มก่อน
                if (full[i] === undefined) full[i] = g.tick;
                const late = g.tick - full[i] > w.castWait * HZ || dying && n;
                if (ok) { full[i] = undefined; return say(g, 'cast', i); }
                if (!late) continue;
                if (S1.use === 'econ') ok = g.money < g.cap * 0.7;
                else if (S1.use === 'cut') ok = near && open || !boss && (n >= 4 || hot) || n && dying;
                else if (S1.use === 'save') ok = (S1.pal && S1.pal.heal || S1.recall ? hurt >= 1.3 : hurt >= 0.6 && n >= 2) || dying && n > 0 || near && open && m >= 3;
                else if (S1.use === 'move') ok = n >= 3 || hot || near && open || n && u.x < g.cartX + 220;
                else ok = n >= 3 || hot || near || n && dying;
                if (ok) { full[i] = undefined; return say(g, 'cast', i); }
            }
            return false;
        }
        function think(g) {
            const L = field(g);
            if (o.cast && g.tools.cast && useCast(g)) return;
            if (o.cannon && g.shots > 0 && g.teles.some(function (t) { return t.kind === 'roar' && !t.cut; }) && shot(g)) return;
            if (o.orders && g.orderT === 0) { const want = wantOrder(g, L); if (want !== g.order && (dodging || g.tick - lastOrder >= w.ordGap)) { lastOrder = g.tick; say(g, 'order', want); return; } }
            if (o.ability && g.abilityT === 0 && useAbility(g, L)) return;
            if (o.cannon && g.shots > 0 && g.shells.length < 2 && shot(g)) return;
            spendPlan(g, L);
        }
        const bot = {
            opts: o,
            /** เรียกก่อน step ทุก tick */
            tick: function (g) {
                if (g.over) return;
                if (g.offer) { queue.length = 0; C.act(g, 'relic', o.pickRelic ? o.pickRelic(g) : pickRelic(g)); next = g.tick + 8; return; }
                while (queue.length && queue[0].at <= g.tick) { const q = queue.shift(); C.act(g, q.name, q.arg); }
                if (g.tick < next || queue.length) return;
                next = g.tick + o.every + (o.jitter ? Math.floor(rand() * o.jitter) : 0);
                think(g);
            }
        };
        return bot;
    }
    const RELIC_VALUE = { rapidWok: 10, bigMenu: 10, bloodMoon: 9, comboBook: 9, cursedCoin: 9, luckyPaw: 8, brokenScale: 8, nightPass: 8, featherFan: 8, holyThread: 8, manhole: 8, oldShoe: 7, lonelyBowl: 6, fishBone: 6, spicyPaste: 6, goldTooth: 7, calmDoll: 6, megaPan: 6, glassLadle: 6, thickShell: 5, firecracker: 5, crowdDrum: 5, vampireFang: 5, raincoat: 5, spareWheel: 5, twinGong: 5 };
    function pickRelic(g) { let b = 0, s = -1; g.offer.forEach(function (id, i) { let v = RELIC_VALUE[id] || 4; if (id === 'spicyPaste' || id === 'palmSugar' || id === 'limeCrate') { const el = { spicyPaste: 'spicy', palmSugar: 'sweet', limeCrate: 'sour' }[id]; v = 2 + 2 * g.deck.filter(function (c) { return c.T.el === el; }).length; } if (v > s) { s = v; b = i; } }); if (g.cart < g.cartMax * 0.35 && s < 8) return 3; return b; }
    return { createBot, EXPERT, W, cardPower, bodyPower };
});

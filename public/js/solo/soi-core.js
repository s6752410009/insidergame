/**
 * ศึกปากซอย — เครื่องจำลองการรบ (ไม่มี DOM) ใช้ร่วมกันทั้ง browser และ server
 *
 * 20 tick ต่อวินาที, สุ่มจาก seed, ไม่ใช้ Date / Math.random / ตรีโกณ → server เล่นซ้ำจาก log ได้ผลเท่ากันเป๊ะ
 * ไม่รู้จักขนาดจอหรือแนวจอ: สนามยาว 1000 หน่วยเสมอ ฝั่งเราซ้าย (x น้อย) ฝั่งผีขวา
 *   const g = SoiCore.createGame(cfg);
 *   SoiCore.act(g, 'deploy', 0 + 10 * lane);  SoiCore.step(g);  // g.events = เหตุการณ์ของ tick นี้
 *   SoiCore.pose(g, unit, alpha, out);                            // ตำแหน่งระหว่าง tick สำหรับวาด
 */
(function (root, factory) {
    const node = typeof module === 'object' && module.exports;
    const api = node ? factory(require('./soi-defs'), require('./soi-stages')) : factory(root.SoiDefs, root.SoiStages);
    if (node) module.exports = api;
    else root.SoiCore = api;
})(typeof self !== 'undefined' ? self : this, function (D, S) {
    'use strict';

    const HZ = D.HZ, FIELD = D.FIELD, ROOF_Y = D.ROOF_Y, AIM = D.AIM;
    const FOE_X = FIELD - 36, ROOF_X0 = 70, ROOF_X1 = 960;
    const MAX_OURS = 18, MAX_FOES = 34, MAX_ACTIONS = 5500, BURST = 12;
    const MAX_TICKS = { campaign: 6 * 60 * HZ, hard: 6 * 60 * HZ, daily: 16 * 60 * HZ, tower: 45 * 60 * HZ };
    const ACTIONS = { deploy: 0, upgrade: 1, fire: 2, order: 3, ability: 4, relic: 5, end: 6, swap: 7, cast: 8, dbgMoney: 90, dbgKill: 91, dbgSpawn: 92, dbgSkip: 93, dbgFreeze: 94, dbgBoss: 95, dbgRelic: 96, dbgWin: 97, dbgCharge: 98 };
    const LAST_ACTION = 8; // คำสั่งของผู้เล่น 0..นี้ · 90 ขึ้นไป = แอดมินทดสอบ
    const REAR = 2; // เลนพิเศษตอนโดนล้อม: ลงถนนแล้วหันหลัง
    const BACKFIRE = 1000000;
    const BAD = { burn: 1, chill: 1, root: 1, stun: 1, fear: 1, sauce: 1, wet: 1, poison: 1 };
    const CLIMB = 12;
    const ROAR = { id: 'roar', every: 150, tele: 44, span: 240, dmg: 95, mult: 1 };

    // ---------- สุ่มจาก seed ----------
    function hashString(text) {
        let h = 2166136261 >>> 0;
        for (let i = 0; i < text.length; i++) { h ^= text.charCodeAt(i); h = Math.imul(h, 16777619) >>> 0; }
        return h >>> 0;
    }
    function rnd(r) {
        r.a = (r.a + 0x6D2B79F5) >>> 0;
        let t = r.a;
        t = Math.imul(t ^ (t >>> 15), t | 1);
        t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    }
    const abs = Math.abs, floor = Math.floor, min = Math.min, max = Math.max;

    // ---------- ตัวคูณจากของขลัง/กติกา ----------
    const ADD = { refund: 1, bounty: 1, twin: 1, boom: 1, startShield: 1, noRepair: 1, envproof: 1, resist: 1, comboBolt: 1, kbDmg: 1, holdHeal: 1, floorMoney: 1, lonely: 1, crowd: 1, repair: 1, foeArmour: 1, shots: 1, revive: 1, lifesteal: 1 };
    const MULT_KEYS = ['burn', 'chillDur', 'vsChill', 'income', 'hp', 'cost', 'cool', 'orderCd', 'charge', 'speed', 'haste', 'rage', 'shellRadius', 'reload', 'shell', 'atk', 'combo', 'kb', 'holdCut', 'roofAtk', 'streetAtk', 'streetTaken', 'roofTaken', 'spicyAtk', 'sweetHp', 'sourHaste', 'foeAtk', 'foeHp', 'foeSpeed', 'avenger', 'abilityCd'];
    function recalcMods(g) {
        const m = {};
        MULT_KEYS.forEach(function (k) { m[k] = 1; });
        Object.keys(ADD).forEach(function (k) { m[k] = 0; });
        const put = function (fx) { Object.keys(fx).forEach(function (k) { if (ADD[k]) m[k] += fx[k]; else m[k] *= fx[k]; }); };
        g.relics.forEach(function (id) { if (!g.off[id]) put(D.RELICS[id].fx); });
        g.modifiers.forEach(function (id) { if (!g.off[id]) put(D.MODIFIERS[id].fx); });
        if (g.stage && g.stage.fx) put(g.stage.fx);
        if (g.syn.market >= 2) m.income *= 1.15;
        if (g.syn.market >= 4) m.cost *= 0.88;
        if (g.syn.temple >= 2) m.startShield += 0.7;
        if (g.syn.night >= 2) m.lifesteal += 0.3;
        g.m = m;
        g.shotMax = (m.shots || D.SHOT.max) + (g.cartLv ? g.cartLv.shots : 0);
        if (g.shots > g.shotMax) g.shots = g.shotMax;
    }

    // ---------- สร้างเกม ----------
    /**
     * cfg = { mode, stageId, seed, deck[6], dish, ability, units: {id: {lv, evo, branch}}, parts: {id: lv}, dishLv, off? }
     * off = รายชื่อสิ่งที่ปิดไว้ (ใช้วัดผลในเทสต์เท่านั้น server ไม่รับ)
     */
    function createGame(cfg) {
        const seed = String(cfg.seed || 'x'), mode = cfg.mode;
        const h = hashString(mode + '|' + (cfg.stageId || '') + '|' + seed);
        const g = {
            v: 1, mode: mode, stageId: cfg.stageId || null, seed: seed, tick: 0, stageTick: 0, over: null, overReason: null, offer: null, picks: 0, off: {}, debug: false, frozen: false,
            stage: null, floor: 0, floorsWon: 0, roundScore: 0, relics: [], modifiers: [], m: null, syn: {}, pow: 1,
            units: [], A: [], B: [], shots_: null, shells: [], projectiles: [], zones: [], teles: [], stalls: [], nextId: 1,
            money: 0, wallet: 0, cart: 0, cartMax: 0, cartX: 0, base: 0, baseMax: 0, baseOpen: true, deck: [], dish: null, dishLv: 1, ability: null,
            shots: 0, shotT: 0, shotMax: D.SHOT.max, abilityT: 0, abilityMax: 0, order: 0, orderT: 0, rally: [0, 0], rage: 0, lastDeployed: null, twinN: 0, reviveT: 0, revived: false, threadT: 0,
            fx: { rain: 0, dark: 0, heat: 0, wind: 0, flood: 0, floodWarn: 0 }, tw: null, train: null, shrine: null, sale: null, surge: null, lock: null, outposts: 0, escort: null,
            spawnI: 0, loopN: 0, baseStage: 0, bossesLeft: 0, waiting: [], altLane: 0,
            events: [], queued: [], inStep: false, log: [], rs: { a: h }, rb: { a: (h ^ 0x9E3779B9) >>> 0 },
            stats: {
                deployed: 0, lost: 0, killed: 0, combos: 0, kinds: {}, shots: 0, shellHits: 0, stolen: 0, recovered: 0, orders: 0, trainKills: 0, avengers: 0, maxField: 0, spent: 0, upgrades: 0, swaps: 0, casts: 0, golden: 0, castBy: {},
                cartHits: 0, staggers: 0, dodged: 0, abilities: 0, byUnit: {}, byFoe: {}, bosses: {}, families: {}, healed: 0, climbs: 0, interrupts: 0, breaks: 0, zaps: 0, blownOurs: 0, blownFoes: 0, steams: 0
            }
        };
        if (cfg.off) [].concat(cfg.off).forEach(function (k) { g.off[k] = 1; });
        if (mode === 'daily') g.modifiers = S.dailySetup(seed, hashString(seed)).modifiers;
        const units = cfg.units || {}, parts = cfg.parts || {};
        g.parts = {};
        D.PART_IDS.forEach(function (id) { g.parts[id] = parts[id] | 0; });
        let sum = 0;
        (cfg.deck || []).forEach(function (id, i) {
            const o = units[id] || {}, T = D.UNITS[id], lv = max(1, o.lv | 0), evo = o.evo | 0;
            const c = { i: i, id: id, T: T, lv: lv, evo: evo, branch: evo >= 2 ? (o.branch === 'B' ? 'B' : 'A') : null, mult: statMult(lv, evo), cd: 0, cdMax: 0, used: 0, tr: null };
            c.tr = cardTraits(g, c);
            g.deck.push(c); sum += c.mult;
        });
        g.pow = g.deck.length ? sum / g.deck.length : 1;
        const clans = {};
        g.deck.forEach(function (c) { if (!g.off['clan']) clans[c.T.clan] = (clans[c.T.clan] || 0) + 1; });
        Object.keys(D.CLANS).forEach(function (k) { const n = clans[k] || 0; g.syn[k] = n >= 4 && !g.off[k + '4'] ? 4 : n >= 2 && !g.off[k + '2'] ? 2 : 0; });
        g.tools = S.toolsOf(mode === 'campaign' ? S.getStage(cfg.stageId) : null);
        g.dishes = [{ dish: D.DISHES[cfg.dish] || D.DISHES.chilli, lv: max(1, cfg.dishLv | 0) }];
        if (g.tools.swap && !g.off.swap && own(D.DISHES, cfg.dish2) && cfg.dish2 !== g.dishes[0].dish.id) g.dishes.push({ dish: D.DISHES[cfg.dish2], lv: max(1, cfg.dishLv2 | 0) });
        useDish(g, 0);
        g.ability = D.ABILITIES[cfg.ability] || D.ABILITIES.airhorn;
        recalcMods(g);
        g.cartMax = Math.round(1000 * g.pow * (1 + g.parts.wheel * D.PARTS.wheel.step));
        g.cart = g.cartBase = g.cartMax;
        const first = mode === 'tower' ? S.towerFloor(seed, 1, hashString) : mode === 'daily' ? S.dailyRound(seed, 1, hashString) : S.getStage(cfg.stageId, mode === 'hard');
        if (!first) throw new Error('unknown stage');
        startStage(g, first);
        return g;
    }
    /** จานที่ถืออยู่: g.dish / g.dishLv / g.dishI · สลับแล้วกระสุนและเวลาเติมไม่เปลี่ยน */
    function useDish(g, i) { g.dishI = i; g.dish = g.dishes[i].dish; g.dishLv = g.dishes[i].lv; }
    function swapDish(g) {
        if (g.dishes.length < 2) return false;
        useDish(g, 1 - g.dishI); g.stats.swaps++; emit(g, { t: 'swap', dish: g.dish.id, index: g.dishI });
        return true;
    }
    // ---------- เลเวลรถเข็นในศึก ----------
    /** g.wallet = เลเวล - 1 · เลือด/เติมกระสุน/ปืนข้าง มาจาก D.CART */
    function setCart(g, n, fresh) {
        const was = g.cartMax, L = D.CART[g.off.cart ? 0 : n];
        g.wallet = n; g.cartLv = L; g.cartMax = Math.round(g.cartBase * (1 + L.hp)); g.gunT = 0;
        if (fresh) g.cart = g.cart * g.cartMax / was; // ชั้นใหม่เริ่มเลเวล 1 แต่เลือดเหลือสัดส่วนเดิม
        else g.cart = min(g.cartMax, g.cart + max(0, g.cartMax - was) + (g.m.noRepair ? 0 : g.cartMax * D.CART_FIX));
    }
    /** ให้ UI แสดง: เลเวลตอนนี้ ราคา และสิ่งที่จะได้จากเลเวลถัดไป */
    function cartInfo(g) {
        const of = function (n) { const L = D.CART[n]; return { level: n + 1, title: L.title, desc: L.desc, income: D.WALLET.income[n], cap: g.stage.cap || D.WALLET.cap[n], cartMax: Math.round(g.cartBase * (1 + L.hp)), reload: L.reload, gun: L.gun, shotMax: (g.m.shots || D.SHOT.max) + L.shots }; };
        const n = g.wallet, price = D.WALLET.price[n];
        return { level: n + 1, max: D.CART.length, price: price === undefined ? null : price, can: price !== undefined && g.money >= price, now: of(n), next: price === undefined ? null : of(n + 1) };
    }
    function stepGun(g) { // ปืนข้างรถเข็น: ยิงตัวใกล้สุดเอง ทั้งสองเลน
        const L = g.cartLv; if (!L.gun || ++g.gunT < L.gunEvery) return;
        let w = null;
        near(g, 1, -1, g.cartX, D.CART_GUN.range, function (v) { if (!v.fort && v.hide <= 0 && (!w || abs(v.x - g.cartX) < abs(w.x - g.cartX))) w = v; });
        if (!w) { g.gunT = L.gunEvery; return; }
        g.gunT = 0; emit(g, { t: 'gun', id: w.id, x: w.x, lane: w.lane, n: L.gun });
        for (let i = 0; i < L.gun && !w.dead; i++) hurt(g, w, D.CART_GUN.dmg * g.pow, { id: 0, atk: 0, side: 0, dead: false, tr: {}, x: g.cartX, card: null }, 'shot');
    }
    function statMult(lv, evo) { return (1 + D.LEVEL_STEP * (lv - 1)) * (evo >= 2 ? D.EVO_STAT * D.EVO_STAT : evo >= 1 ? D.EVO_STAT : 1); }
    function cardTraits(g, c) {
        const tr = {}, put = function (a) { if (a && !g.off[a.id]) tr[a.id] = a.p; };
        put(c.T.base);
        if (c.evo >= 1) put(c.T.evo);
        if (c.evo >= 2) put(c.T[c.branch]);
        return tr;
    }

    function startStage(g, stage) {
        g.stage = stage; g.stageTick = 0; g.floor++;
        g.units = []; g.A = []; g.B = []; g.shells = []; g.projectiles = []; g.zones = []; g.teles = []; g.stalls = []; g.waiting = [];
        g.spawnI = 0; g.loopN = 0; g.baseStage = 0; g.rage = 0; g.order = 0; g.orderT = 0; g.lastDeployed = null; g.roarT = 0; g.reviveT = 0; g.threadT = 0;
        g.train = g.shrine = g.sale = g.surge = g.lock = g.escort = null;
        g.wires = null; g.fx.rain = g.fx.dark = g.fx.heat = g.fx.windNext = g.fx.windIn = g.fx.wind = g.fx.flood = g.fx.foul = g.fx.floodWarn = 0;
        setCart(g, 0, true);
        recalcMods(g);
        const tw = {};
        Object.keys(stage.tw || {}).forEach(function (k) { if (!g.off[k]) tw[k] = stage.tw[k]; });
        g.tw = tw;
        g.lanes = stage.lanes; g.cartX = tw.twoside ? tw.twoside.x : 0;
        g.money = (stage.money === undefined ? D.WALLET.start : stage.money) + g.parts.gas * D.PARTS.gas.step + g.m.floorMoney;
        g.cap = capOf(g);
        g.kHp = stage.k * g.m.foeHp; g.kAtk = (1 + (stage.k - 1) * 0.8) * g.m.foeAtk;
        g.baseMax = g.base = Math.round(stage.base * stage.k);
        // คลื่นมาไม่ตรงเวลาเป๊ะทุกรอบ (±0.7 วินาที) เล่นซ้ำแล้วไม่ท่องจำ
        g.spawns = stage.spawns.map(function (s, i) { return { at: max(20, s.at + floor(rnd(g.rs) * 28) - 14), type: s.type, lane: s.lane, i: i }; }).sort(function (a, b) { return a.at - b.at || a.i - b.i; });
        g.altLane = rnd(g.rs) < 0.5 ? 0 : 1;
        g.bossesLeft = 0;
        stage.spawns.forEach(function (s) { if (D.BOSSES[s.type]) g.bossesLeft++; });
        g.baseOpen = !g.bossesLeft && !tw.survive;
        g.shots = min(g.shotMax, D.SHOT.start); g.shotT = 0;
        g.abilityMax = Math.round(g.ability.cd * HZ * g.m.abilityCd * (1 - g.parts.bell * D.PARTS.bell.step));
        g.abilityT = floor(g.abilityMax * 0.35);
        g.deck.forEach(function (c) { c.cd = 0; c.cdMax = 1; if (g.floor === 1) c.charge = 0; }); // หอคอย: หลอดท่าข้ามชั้นได้
        g.rally[0] = g.rally[1] = g.cartX + 220;
        if (tw.rain) g.fx.rain = 1;
        if (tw.dark) g.fx.dark = 1;
        if (tw.heat) g.fx.heat = 1;
        if (tw.shrine) g.shrine = { x: tw.shrine.x, r: 70, lane: tw.shrine.lane || 0, owner: 0, v: 0 };
        if (tw.stalls) for (let i = 0; i < tw.stalls.n; i++) g.stalls.push({ x: 300 + i * 170, dir: i % 2 ? -1 : 1, px: 300 + i * 170, lane: 0, x0: 240 + i * 170, x1: 440 + i * 170 });
        if (tw.outpost) tw.outpost.at.forEach(function (o) {
            const w = spawn(g, { T: D.MINIONS.wall, type: 'fort', side: 1, lane: o.lane, x: o.x, hp: o.hp * g.kHp, atk: 0, el: 'sour', tr: {} });
            w.fort = true; w.spawnT = 0;
        });
        if (tw.escort) { g.escort = spawn(g, { T: D.MINIONS.snack, type: 'snack', side: 0, lane: 0, x: g.cartX + 70, hp: tw.escort.hp * g.pow, atk: 0, tr: {} }); g.escort.escort = true; }
        emit(g, { t: 'stage', floor: g.floor, id: stage.id });
    }

    function emit(g, e) { (g.inStep ? g.events : g.queued).push(e); }
    /** เติมหลอดท่าของการ์ด (จากการสู้เท่านั้น) */
    function charge(g, id, n) {
        if (!id || g.casting || !g.tools.cast) return;
        for (let i = 0; i < g.deck.length; i++) { const c = g.deck[i]; if (c.id !== id) continue; if (c.charge >= 100) return; c.charge = min(100, c.charge + min(D.CAST_RATE.cap, n) * max(0.9, c.T.cost / 110)); /* ตัวแพงมีน้อย หลอดจึงเต็มไวกว่า */ if (c.charge >= 100) emit(g, { t: 'ready', what: 'cast', card: i }); return; }
    }
    function stat(g, u, k, n) { const o = g.stats.byUnit; if (!u || !u.card) return; if (k !== 'n' && u.atk > 0) charge(g, u.card, n / u.atk * u.cd / HZ * D.CAST_RATE.hit); const s = o[u.card] || (o[u.card] = { n: 0, dmg: 0, heal: 0 }); s[k] += n; }

    // ---------- ตัวละครในสนาม ----------
    function spawn(g, o) {
        const T = o.T, side = o.side;
        const u = {
            id: g.nextId++, type: o.type || T.id, T: T, side: side, card: o.card || null, boss: Boolean(T.boss), lane: o.lane, toLane: o.lane, climb: 0, x: o.x, px: o.x, dir: o.dir || (side ? -1 : 1), face: o.dir || (side ? -1 : 1), rear: Boolean(o.rear),
            hp: o.hp, maxHp: o.hp, shield: 0, atk: o.atk, cd: T.cd, range: o.range || T.range, speed: T.speed / HZ, armour: (T.armour || 0) * (o.arm || 1), arm: o.arm || 1, cover: 0, kbRes: T.kb || 0, el: o.el || T.el, air: Boolean(T.air), aa: Boolean(T.aa), both: Boolean(T.both), splash: T.splash || 0, proj: o.proj === undefined ? T.proj : o.proj,
            tr: o.tr || {}, dead: false, hide: 0, under: false, ride: 0, atkT: 4, wind: 0, tgt: 0, n: 0, anim: 'spawn', animT: 0, animN: 8, hurtT: 0, born: g.stageTick, life: T.life || 0, still: Boolean(T.still), elite: Boolean(o.elite), fort: false, escort: false,
            burn: 0, burnD: 0, chill: 0, root: 0, stun: 0, fear: 0, sauce: 0, wet: 0, poison: 0, poisonN: 0, poisonD: 0, panic: 0, mark: 0, immune: 0, ground: 0,
            atkB: 0, atkBT: 0, hasteB: 0, hasteT: 0, speedB: 0, tauntT: 0, curlT: 0, kbLeft: 0, dash: 0, dashV: 0, dashHit: null, dashMult: 0, dashKb: 0, home: 0, c3: 0,
            t1: 0, t2: 0, t3: 0, c1: 0, c2: 0, flag1: false, flag2: false, last: 0, stack: 0, first: 1, duel: 0, lit: 0, money: 0, cargo: null, fuse: 0, ramW: 0, anchor: 0,
            poise: 0, gloat: 0, phase: 0, moveI: 0, moveT: 60, cast: 0, cloak: false, vent: 0, ventR: 0, ventM: 0, tideR: 0, stagger: 0, veil: 0, blind: 0, guard: 0, opened: false, turn: false, homeX: 0, returning: false, spawnT: 0, bounty: T.bounty || 0
        };
        if (u.boss) { u.homeX = o.x; u.moveT = 90; }
        g.units.push(u); (side ? g.B : g.A).push(u);
        return u;
    }
    function foe(g, type, lane, o) {
        o = o || {};
        const T = D.ENEMIES[type] || D.BOSSES[type];
        if (g.lanes < 2) lane = 0;
        if (T.lanes === 's') lane = 0;
        const tr = {};
        T.skills.forEach(function (a) { if (!g.off[a.id]) tr[a.id] = a.p; });
        const k = (o.k || 1), hp = T.hp * g.kHp * k * (T.boss ? g.stage.bossK || 1 : 1), rear = Boolean(o.rear && g.tw.twoside);
        const u = spawn(g, { T: T, side: 1, lane: rear ? 0 : lane, x: o.x !== undefined ? o.x : rear ? 6 : FOE_X, hp: hp, atk: T.atk * g.kAtk * (o.ka || 1), el: g.stage.el && !T.boss ? g.stage.el : T.el, tr: tr, elite: o.elite, arm: g.kAtk, dir: rear ? 1 : -1, rear: rear });
        u.armour += g.m.foeArmour; u.speed *= g.m.foeSpeed; u.hit0 = hp;
        if (u.boss) emit(g, { t: 'boss', id: u.id, type: type });
        return u;
    }
    function pickLane(g, code) {
        if (g.lanes < 2) return 0;
        if (code === 's') return 0;
        if (code === 'r') return 1;
        if (code === 'a') { g.altLane ^= 1; return g.altLane; }
        if (code === 'w') { // เลนที่เราคนน้อยกว่า
            let a = 0, b = 0;
            g.A.forEach(function (u) { if (!u.dead && !u.still) { if (u.lane) b += u.hp; else a += u.hp; } });
            if (a === b) return rnd(g.rs) < 0.5 ? 0 : 1;
            return b < a ? 1 : 0;
        }
        return 0;
    }
    function place(g, c, lane, rear, mult, atX) {
        // ร่างที่ลงสนามจากการ์ด (รวมนกขุนทองที่เลียนแบบ)
        const T = c.T, m = g.m, hp = T.hp * c.mult * m.hp * (T.el === 'sweet' ? m.sweetHp : 1) * mult;
        if (T.lanes === 's') lane = 0;
        const u = spawn(g, {
            T: T, type: T.id, card: c.id, side: 0, lane: lane, x: atX !== undefined ? atX : g.cartX + (rear ? -26 : 26), dir: rear ? -1 : 1, rear: rear, hp: hp, atk: T.atk * c.mult * mult, tr: c.tr, arm: c.mult,
            range: c.tr.nuts ? c.tr.nuts.range : T.range, proj: c.tr.nuts ? 'nut' : T.proj
        });
        if (c.tr.nuts) u.aa = true;
        u.evo = c.evo; u.branch = c.branch;
        if (m.startShield) u.shield = hp * m.startShield;
        if (g.syn.night >= 4 && T.clan === 'night') u.hide = 60;
        if (c.T.base.id === 'coconut' && !c.tr.coconut) u.splash = 0;
        if (c.tr.crow) u.t1 = 60;
        if (c.tr.raincall) u.t1 = 20;
        return u;
    }
    function trumpet(g, u) { setAnim(u, 'skill', 16); emit(g, { t: 'trumpet', id: u.id, x: u.x, lane: u.lane }); near(g, 1 - u.side, u.lane, u.x, u.tr.trumpet.range, function (w) { apply(g, w, 'stun', u.tr.trumpet.stun, 0, u); }); near(g, u.side, -1, u.x, u.tr.trumpet.range, function (w) { w.atkB = max(w.atkBT > 0 ? w.atkB : 0, u.tr.trumpet.atk); w.atkBT = u.tr.trumpet.dur; }); }
    function startDash(u, dist, speed, mult, kb) { u.dash = dist; u.dashV = u.speed * speed; u.dashMult = mult * (u.tr.horns ? u.tr.horns.mult : 1); u.dashKb = kb; u.dashHit = {}; setAnim(u, 'dash', 10); }
    function setAnim(u, a, n) { u.anim = a; u.animT = 0; u.animN = n; }

    // ---------- สถานะ + คอมโบ ----------
    function apply(g, v, kind, dur, power, src) {
        if (v.dead || v.fort || v.escort && kind !== 'chill') return;
        if (v.side === 0) {
            if (v.immune > 0) return;
            if (v.tr.eatAll && BAD[kind]) { heal(g, v, v.maxHp * v.tr.eatAll.heal, null); v.immune = 20; emit(g, { t: 'eat', id: v.id }); return; }
            if (v.anchor > 0 && (kind === 'stun' || kind === 'fear')) return;
            if (g.m.resist && rnd(g.rb) < g.m.resist) return;
        }
        if (v.curlT > 0) return;
        const boss = v.boss, scale = src && src.atk ? src.atk : power || 20;
        if (boss && (kind === 'stun' || kind === 'root' || kind === 'fear')) { addPoise(g, v, kind === 'stun' ? 16 : kind === 'root' ? 13 : 11); }
        if (kind === 'burn') {
            if (v.chill > 0 && combo(g, v, 'steam', src)) { v.chill = 0; steam(g, v, scale * 20 * cm(g, v), src); return; }
            if (v.poisonN > 0 && combo(g, v, 'toxic', src)) { const n = v.poisonN, d = v.poisonD; v.poisonN = 0; v.poison = 0; blast(g, 1 - v.side, v.lane, v.x, 95, n * d * 21 * cm(g, v), src, 'combo'); }
            if (v.root > 0 && combo(g, v, 'crisp', src)) { v.root = 0; apply(g, v, 'stun', 26, 0, src); hurt(g, v, scale * 10 * cm(g, v), src, 'combo'); }
            if (g.fx.rain) dur *= 0.5; if (g.fx.heat) dur *= 1.8;
            if (v.wet > 0) { v.wet = 0; dur *= 0.5; }
            const p = power * (v.side ? g.m.burn : 1) / HZ;
            const spread = v.sauce > 0 && combo(g, v, 'flambe', src);
            if (v.burn <= 0 || p > v.burnD) v.burnD = p;
            v.burn = max(v.burn, dur);
            if (spread) blast(g, 1 - v.side, v.lane, v.x, 95, scale * 4 * cm(g, v), src, 'combo');
            if (spread) near(g, v.side, v.lane, v.x, 95, function (w) { if (w !== v && !w.fort) { w.burn = max(w.burn, dur); w.burnD = max(w.burnD, p * 2 * cm(g, v)); } });
            return;
        }
        if (kind === 'chill') {
            if (v.burn > 0 && combo(g, v, 'steam', src)) { v.burn = 0; steam(g, v, scale * 20 * cm(g, v), src); return; }
            if (v.wet > 0 && combo(g, v, 'freeze', src)) { v.wet = 0; v.chill = 40; if (boss) addPoise(g, v, 24); else v.stun = max(v.stun, floor(56 * (v.side ? (1 + (g.m.combo - 1) * 0.3) : 1))); hurt(g, v, scale * 4 * cm(g, v), src, 'combo'); return; }
            v.chill = max(v.chill, floor(dur * (v.side ? g.m.chillDur : 1) * (boss ? 0.6 : 1)));
            return;
        }
        if (kind === 'stun') {
            if (v.chill > 0 && combo(g, v, 'shatter', src)) { v.chill = 0; hurt(g, v, min(v.maxHp * 0.5, scale * 18) * cm(g, v), src, 'combo'); if (v.dead) return; }
            if (v.wet > 0 && combo(g, v, 'shock', src)) {
                v.wet = 0;
                near(g, v.side, -1, v.x, 170, function (w) { if (w !== v && w.wet > 0) { w.wet = 0; if (w.boss) addPoise(g, w, 18); else w.stun = max(w.stun, 22); hurt(g, w, scale * 3 * cm(g, v), src, 'combo'); } });
                hurt(g, v, scale * 3 * cm(g, v), src, 'combo'); if (v.dead) return;
            }
            if (!boss) v.stun = max(v.stun, dur);
            return;
        }
        if (kind === 'root') { if (v.burn > 0 && combo(g, v, 'crisp', src)) { v.burn = 0; apply(g, v, 'stun', 26, 0, src); hurt(g, v, scale * 10 * cm(g, v), src, 'combo'); if (v.dead) return; } if (v.fear > 0 && combo(g, v, 'panic', src)) { v.panic = 120; hurt(g, v, scale * 8 * cm(g, v), src, 'combo'); if (v.dead) return; } if (!boss) v.root = max(v.root, dur); return; }
        if (kind === 'fear') { if (v.root > 0 && combo(g, v, 'panic', src)) { v.panic = 120; hurt(g, v, scale * 8 * cm(g, v), src, 'combo'); if (v.dead) return; } if (!boss && v.kbRes < 1) v.fear = max(v.fear, dur); return; }
        if (kind === 'wet') { if (v.chill > 0 && combo(g, v, 'freeze', src)) { v.chill = 40; if (boss) addPoise(g, v, 24); else v.stun = max(v.stun, floor(56 * (v.side ? (1 + (g.m.combo - 1) * 0.3) : 1))); hurt(g, v, scale * 4 * cm(g, v), src, 'combo'); return; } if (v.burn > 0) v.burn = 0; v.wet = max(v.wet, dur); return; }
        if (kind === 'sauce') { if (v.burn > 0 && v.sauce <= 0 && combo(g, v, 'flambe', src)) { const p = v.burnD * 2 * cm(g, v), t = v.burn; near(g, v.side, v.lane, v.x, 95, function (w) { if (w !== v && !w.fort) { w.burn = max(w.burn, t); w.burnD = max(w.burnD, p); } }); blast(g, 1 - v.side, v.lane, v.x, 95, scale * 4 * cm(g, v), src, 'combo'); if (v.dead) return; } v.sauce = max(v.sauce, dur); return; }
        if (kind === 'mark') v.mark = max(v.mark, dur);
    }
    function cm(g, v) { return v.side ? g.m.combo : 1; }
    function combo(g, v, id, src) {
        if (g.off[id]) return false;
        if (v.side) {
            g.stats.combos++; g.stats.kinds[id] = (g.stats.kinds[id] || 0) + 1;
            if (v.boss) addPoise(g, v, 14);
            if (g.m.comboBolt) { // ฟ้าผ่าตัวเลือดเยอะสุด
                let best = null;
                for (let i = 0; i < g.B.length; i++) { const w = g.B[i]; if (!w.dead && !w.under && !w.fort && (!best || w.hp > best.hp)) best = w; }
                if (best) { emit(g, { t: 'bolt', id: best.id, x: best.x, lane: best.lane }); hurt(g, best, 130 * g.pow, null, 'combo'); }
            }
        }
        emit(g, { t: 'combo', kind: id, x: v.x, lane: v.lane, id: v.id, side: v.side });
        return true;
    }
    /** ไอน้ำระเบิด: ระเบิดแล้วทิ้งม่านไอน้ำ · ในม่าน ศัตรูมองเห็นแค่ประชิดและตีช้า ส่วนพวกเราที่หลบอยู่ตัวยิงไกลเล็งไม่เห็น */
    const STEAM = { r: 150, time: 160, sight: 70, slow: 0.35 };
    function steam(g, v, dmg, src) {
        if (!g.off.steamfog) { addZone(g, 'steam', 1 - v.side, v.lane, v.x, STEAM.r, STEAM.time, 0); g.stats.steams++; }
        blast(g, 1 - v.side, v.lane, v.x, 100, dmg, src, 'combo');
    }
    function stepSteam(g) {
        for (let i = 0; i < g.zones.length; i++) { const z = g.zones[i]; if (z.kind !== 'steam') continue; for (let j = 0; j < g.units.length; j++) { const u = g.units[j]; if (u.dead || u.fort || u.boss && u.side === z.side || u.lane !== z.lane || abs(u.x - z.x) > z.r) continue; if (u.side === z.side) u.veil = 2; else u.blind = 2; } }
    }
    function addPoise(g, b, n) {
        if (!b.boss || b.stagger > 0 || b.dead || g.off.poise) return;
        if (b.guard > 0) { // เปลี่ยนเฟส: ขัดง่ายขึ้น แต่ต้องรอให้ท่าขึ้นเตือนก่อน
            n *= D.GUARD.gain;
            if (!g.teles.some(function (t) { return t.src === b.id && t.open; })) { b.poise = min(b.T.poise - 1, b.poise + n); return; }
        }
        b.poise += n;
        if (b.poise < b.T.poise) return;
        b.poise = 0; b.gloat = 0; b.stagger = 70; b.dash = 0; b.vent = 0; if (b.tideR) { b.tideR = b.hasteT = b.speedB = 0; if (g.fx.foul) g.fx.foul = g.fx.flood = min(g.fx.flood, 1); } // เสียหลัก = น้ำลดทันที
        if (b.under) b.under = false;
        let cut = false;
        g.teles = g.teles.filter(function (t) { if (t.src !== b.id) return true; cut = true; return false; });
        if (cut) g.stats.interrupts++;
        g.stats.staggers++;
        openDone(g, b, 'break');
        setAnim(b, 'stun', 70);
        emit(g, { t: 'stagger', id: b.id, x: b.x, lane: b.lane, interrupted: cut });
    }
    function knock(g, v, dist, src) {
        if (v.dead || v.fort || v.still || v.escort || v.ride) return;
        if (v.side === 0 && v.anchor > 0) return;
        if (v.boss) { addPoise(g, v, dist / 9); return; }
        if (v.curlT > 0) return;
        let d = dist * (1 - v.kbRes) * (v.side ? g.m.kb : 1);
        if (v.order === 2) d *= 0.6;
        if (d < 4) return;
        if (v.ramW > 0 || v.dash > 0) { v.ramW = 0; v.dash = 0; }
        v.kbLeft = -v.dir * d;
        v.wind = 0;
        if (v.side && g.m.kbDmg) hurt(g, v, d * g.m.kbDmg * g.pow, src, 'env');
    }
    function heal(g, v, n, src) {
        if (v.dead || v.escort && !src) return 0;
        const before = v.hp;
        v.hp = min(v.maxHp, v.hp + n);
        const got = v.hp - before;
        if (v.side === 0) { g.stats.healed += got; if (src) stat(g, src, 'heal', got); }
        return got;
    }
    /** เรียก fn กับทุกตัวของฝั่ง side ในระยะ (lane -1 = ทุกเลน) */
    function near(g, side, lane, x, r, fn) {
        const L = side ? g.B : g.A;
        for (let i = 0, n = L.length; i < n; i++) { const v = L[i]; if (!v.dead && !v.ride && !v.under && (lane < 0 || v.lane === lane) && abs(v.x - x) <= r) fn(v); }
    }
    function blast(g, bySide, lane, x, r, dmg, src, kind, el, skip) {
        near(g, 1 - bySide, lane, x, r, function (v) { if (v !== skip) hurt(g, v, dmg, src, kind, el); });
    }

    // ---------- ความเสียหาย ----------
    function elemMult(a, b) { return !a || !b || a === b ? 1 : D.ELEMENTS[a].beats === b ? 1.5 : 0.75; }
    const DARK = { unlit: 0.35, lit: 1.5, r: 150, time: 170 }; // ไฟดับ: มืดแทบไม่เข้า สว่างโดนแรง · ตัวที่ไหม้อยู่ก็สว่าง
    function hurt(g, v, dmg, src, kind, el) {
        if (v.dead || dmg <= 0 || v.ride) return 0;
        if (v.under && kind !== 'dot') return 0;
        if (v.hide > 0 && kind !== 'dot' && kind !== 'env' && kind !== 'slam') return 0;
        const direct = kind === 'melee' || kind === 'shot', t = v.tr;
        let d = dmg;
        if (v.curlT > 0) { if (direct && src && !src.dead && kind === 'melee') hurt(g, src, dmg * 1.6, v, 'reflect'); return 0; }
        if (direct) {
            const ch = t.scatter ? t.scatter.chance : t.heist ? t.heist.dodge : t.dig && kind === 'melee' ? t.dig.chance : 0;
            if (ch && rnd(g.rb) < ch) {
                g.stats.dodged++; emit(g, { t: 'dodge', id: v.id, x: v.x, lane: v.lane });
                if (t.riposte && src && !src.dead && src.side !== v.side) { setAnim(v, 'skill', 8); hurt(g, src, v.atk * atkMult(g, v) * t.riposte.mult, v, 'melee', v.el); }
                return 0;
            }
        }
        if (el) {
            const e = elemMult(el, v.el);
            d *= e;
            if (v.cloak && e < 1.5) d *= 0.5;
        }
        const sauced = v.sauce > 0;
        if (kind !== 'dot' && kind !== 'env') {
            if (t.lid && !sauced && direct && src && (src.x - v.x) * v.dir > 0) d *= t.lid.front;
            if ((kind === 'shot' || kind === 'shell') && v.side) { const c = canopy(g, v); if (c) d *= 1 - c.tr.canopy.cut; }
            let a = sauced ? 0 : v.armour;
            if (t.scales) a += t.scales.armour * v.arm * (1 - v.hp / v.maxHp);
            if (a > 0) d = max(d * 0.15, d - a);
            if (t.huddle) { let n = 0; near(g, v.side, v.lane, v.x, t.huddle.range, function (w) { if (w !== v && w.type === v.type) n++; }); d *= 1 - t.huddle.per * min(n, t.huddle.max); }
        }
        if (sauced) d *= 1.35;
        if (v.mark > 0) d *= 1.25;
        if (v.panic > 0) d *= 2;
        if (v.stagger > 0) d *= 1.6;
        if (v.side) { if (g.fx.dark && !v.boss && !v.fort) d *= v.lit > 0 ? DARK.lit : DARK.unlit; if (v.chill > 0) d *= g.m.vsChill; if (v.wet > 0 && g.syn.canal >= 2 && src && src.side === 0) d *= 1.55; }
        else {
            const o = g.order;
            if (t.guard && o !== 2) d *= t.guard.always;
            if (kind !== 'dot') {
                if (o === 1) d *= D.ORDER.charge.taken;
                else if (o === 2) { d *= D.ORDER.hold.taken * g.m.holdCut; if (t.guard) d *= t.guard.cut; }
                else if (o === 3) d *= D.ORDER.retreat.taken;
            }
            d *= v.lane ? g.m.roofTaken : g.m.streetTaken; if (v.lane && g.syn.rooftop >= 2) d *= 0.75; if (v.anchor > 0) d *= 1 - v.anchorCut; if (v.cover > 0 && !t.shell) d *= 0.6;
            if (g.m.lonely && g.fieldN <= 4) d *= 0.75;
            if (v.duel && src && src.id !== v.duel && t.duel) d *= t.duel.cut;
            if (v.cargo && t.carry) d *= 1 - t.carry.cut * min(1, v.cargo.length / 2);
        }
        if (v.shield > 0) {
            if (src && src.tr.gnaw && direct) { d *= src.tr.gnaw.mult; heal(g, src, src.maxHp * 0.2, null); }
            const s = min(v.shield, d); v.shield -= s; d -= s;
            if (v.shield <= 0) emit(g, { t: 'shieldBreak', id: v.id, x: v.x, lane: v.lane });
        }
        if (v.boss && v.T.phases) d = bossCap(g, v, d);
        if (d <= 0) return 0;
        v.hp -= d; v.hurtT = 4;
        if (src && src.side === 0) stat(g, src, 'dmg', d);
        if (v.card) charge(g, v.card, d / v.maxHp * D.CAST_RATE.taken);
        if (kind !== 'dot') emit(g, { t: 'hit', id: v.id, src: src ? src.id : 0, n: Math.round(d), kind: kind, strong: el ? elemMult(el, v.el) > 1 : false, x: v.x, lane: v.lane, side: v.side });
        if (src && !src.dead && src.side !== v.side) {
            if (direct || kind === 'splash') {
                let ls = src.side === 0 ? g.m.lifesteal : 0;
                if (src.tr.drain) ls += src.tr.drain.pct;
                if (ls) {
                    const want = d * ls, got = heal(g, src, want, src);
                    if (src.tr.gorge && want > got) { let w = null; near(g, 0, -1, src.x, 260, function (z) { if (z !== src && !z.still && (!w || z.hp / z.maxHp < w.hp / w.maxHp)) w = z; }); if (w) w.shield = min(w.maxHp * src.tr.gorge.cap, w.shield + (want - got) * src.tr.gorge.rate); }
                }
            }
            if (kind === 'melee') {
                if (t.reflect) hurt(g, src, dmg * t.reflect.pct + 4 * (v.atk / 17), v, 'reflect');
                if (t.spiky) hurt(g, src, max(dmg * t.spiky.pct, t.spiky.min * v.atk / 11), v, 'reflect');
            }
        }
        if (t.thorns && direct) { if (++v.c2 >= t.thorns.hits) { v.c2 = 0; emit(g, { t: 'thorns', id: v.id, x: v.x, lane: v.lane, r: t.thorns.radius }); blast(g, v.side, -1, v.x, t.thorns.radius, v.atk * t.thorns.mult, v, 'splash', v.el); } }
        if (t.tail && !v.flag1 && v.hp > 0 && v.hp < v.maxHp * t.tail.at) {
            v.flag1 = true;
            const s = spawn(g, { T: D.MINIONS.tail, type: 'tail', side: v.side, lane: v.lane, x: v.x + 12 * v.dir, hp: v.maxHp * t.tail.hp, atk: 0, tr: {} });
            s.tauntT = 140; v.x = max(g.cartX + 20, v.x - t.tail.back * v.dir); v.hide = 10; emit(g, { t: 'tail', id: v.id, x: v.x, lane: v.lane });
        }
        if (t.trumpet && !v.flag1 && v.hp < v.maxHp * 0.5) { v.flag1 = true; trumpet(g, v); }
        if (t.curl && !v.flag1 && v.hp > 0 && v.hp < v.maxHp * t.curl.at) { v.flag1 = true; v.curlT = t.curl.dur; v.tauntT = t.curl.dur; setAnim(v, 'curl', t.curl.dur); emit(g, { t: 'curl', id: v.id, x: v.x, lane: v.lane }); }
        if (v.hp <= 0) kill(g, v, src, kind);
        return d;
    }
    function canopy(g, v) {
        for (let i = 0; i < g.B.length; i++) { const c = g.B[i]; if (!c.dead && c.tr.canopy && c.lane === v.lane && c !== v && c.stun <= 0 && (v.x - c.x) * -c.dir >= -8 && abs(v.x - c.x) <= c.tr.canopy.behind) return c; }
        return null;
    }
    function capOf(g) { return g.stage.cap || D.WALLET.cap[g.wallet]; }
    function bounty(g, n, v) { g.money = max(g.money, min(g.cap, g.money + n)); if (n >= 1) emit(g, { t: 'money', n: Math.round(n), x: v.x, lane: v.lane }); }

    function kill(g, v, src, kind) {
        if (v.dead) return;
        const t = v.tr;
        if (v.side === 0 && !v.still && !v.escort) {
            if (g.threadT > 0) { v.hp = 1; return; }
            if (t.nineLives && !v.flag2) { v.flag2 = true; v.hp = v.maxHp * t.nineLives.hp; v.hide = 14; v.stun = v.root = v.fear = v.burn = v.poisonN = 0; v.x = max(g.cartX + 20, v.x - t.nineLives.back * v.dir); v.first = 1; emit(g, { t: 'revive', id: v.id, x: v.x, lane: v.lane }); return; }
            for (let i = 0; i < g.A.length; i++) {
                const h = g.A[i];
                if (!h.dead && h !== v && h.tr.guardian && h.t3 <= 0 && abs(h.x - v.x) <= h.tr.guardian.range) { h.t3 = h.tr.guardian.every; v.hp = v.maxHp * 0.12; v.shield = v.maxHp * h.tr.guardian.shield; setAnim(h, 'skill', 10); emit(g, { t: 'guardian', id: h.id, to: v.id, x: v.x, lane: v.lane }); return; }
            }
            if (g.syn.temple >= 4 && g.stageTick >= g.reviveT) { g.reviveT = g.stageTick + 240; v.hp = v.maxHp * 0.7; v.hide = 12; emit(g, { t: 'revive', id: v.id, x: v.x, lane: v.lane, clan: true }); return; }
        }
        v.dead = true; v.hp = 0;
        emit(g, { t: 'die', id: v.id, type: v.type, card: v.card, side: v.side, x: v.x, lane: v.lane, air: v.air, boss: v.boss, elite: v.elite, kind: kind });
        if (v.cargo) unload(g, v);
        if (v.poisonN > 0 && v.side) {
            let sp = null;
            for (let i = 0; i < g.A.length; i++) if (g.A[i].tr.spread && !g.A[i].dead) { sp = g.A[i].tr.spread; break; }
            if (sp) { let w = null; near(g, 1, -1, v.x, sp.radius, function (z) { if (z !== v && !z.fort && (!w || abs(z.x - v.x) < abs(w.x - v.x))) w = z; }); if (w) { w.poisonN = min(8, w.poisonN + v.poisonN); w.poisonD = max(w.poisonD, v.poisonD); w.poison = 100; emit(g, { t: 'spread', x: v.x, lane: v.lane, to: w.id }); } }
        }
        if (v.side) {
            g.stats.killed++; g.stats.byFoe[v.type] = (g.stats.byFoe[v.type] || 0) + 1;
            const fam = v.T.family; if (fam) g.stats.families[fam] = (g.stats.families[fam] || 0) + 1;
            if (kind === 'train') g.stats.trainKills++;
            bounty(g, v.bounty * (v.elite ? 2 : 1) * (g.stage.bounty || 1) + g.m.bounty, v);
            if (v.money > 0) { bounty(g, v.money * 2, v); g.stats.recovered += v.money; g.stats.stolen -= v.money; }
            if (src && src.card) charge(g, src.card, D.CAST_RATE.kill);
            if (src && src.tr.pickpocket) bounty(g, src.tr.pickpocket.money, v);
            if (src && !src.dead) onKill(g, src, v);
            if (t.split && kind !== 'combo' && kind !== 'shell' && kind !== 'dot' && !v.mini) for (let i = 0; i < t.split.n; i++) {
                const s = spawn(g, { T: v.T, type: v.type, side: 1, lane: v.lane, x: v.x + (i ? 18 : -14), hp: v.maxHp * t.split.hp, atk: v.atk * 0.6, el: v.el, tr: {}, dir: v.dir, rear: v.rear }); s.mini = true; s.bounty = 3; s.speed *= 1.35;
            }
            if (v.boss) { g.bossesLeft--; g.stats.bosses[v.type] = 1; g.teles = g.teles.filter(function (x) { return x.src !== v.id; }); }
        } else if (!v.still && !v.escort) {
            g.stats.lost++;
            for (let i = 0; i < g.B.length; i++) if (g.B[i].boss && !g.B[i].dead && !g.off.gloat) { g.B[i].gloat = min(12, g.B[i].gloat + 1); emit(g, { t: 'gloat', id: g.B[i].id, n: g.B[i].gloat }); }
            const cost = v.T.cost || 60;
            if (g.stage.rage !== false) { g.rage += cost * 0.2 * g.m.rage; }
            if (g.m.refund && v.card) bounty(g, cost * g.m.refund, v);
            if (g.m.boom) { emit(g, { t: 'boom', x: v.x, lane: v.lane, r: 80 }); blast(g, 0, v.lane, v.x, 80, v.maxHp * g.m.boom * 0.5, null, 'splash'); }
            if (t.kid) { const k = spawn(g, { T: D.MINIONS.kidgoat, type: 'kidgoat', card: v.card, side: 0, lane: v.lane, x: v.x, hp: v.maxHp * t.kid.hp, atk: v.atk * t.kid.atk, tr: {}, dir: v.dir, rear: v.rear }); k.mini = true; }
            if (t.burstBag) { emit(g, { t: 'splash', x: v.x, lane: v.lane, r: t.burstBag.radius }); near(g, 1, v.lane, v.x, t.burstBag.radius, function (w) { apply(g, w, 'wet', t.burstBag.wet, 0, v); knock(g, w, t.burstBag.kb, v); hurt(g, w, v.atk * t.burstBag.mult, v, 'splash', v.el); }); }
            if (t.barricade) wall(g, v, v.x, t.barricade.hp);
        }
        if (t.fuse) explode(g, v);
        if (v.duel) { const o = byId(g, v.duel); if (o) { o.duel = 0; if (o.tr.champion && !o.dead) { heal(g, o, o.maxHp * o.tr.champion.heal, o); if (o.stack < o.tr.champion.max) { o.stack++; o.atk *= 1 + o.tr.champion.atk; } emit(g, { t: 'champion', id: o.id, x: o.x, lane: o.lane }); } } }
    }
    function explode(g, v) {
        const p = v.tr.fuse;
        emit(g, { t: 'explode', x: v.x, lane: v.lane, r: p.radius });
        const d = p.dmg * g.kAtk;
        near(g, 0, v.lane, v.x, p.radius, function (w) { hurt(g, w, d, null, 'blast', v.el); });
        near(g, 1, v.lane, v.x, p.radius, function (w) { if (w !== v) hurt(g, w, d * 1.3, null, 'blast'); });
        if (v.side && abs(v.x - g.cartX) < p.radius) hitCart(g, d * 0.6);
    }
    function onKill(g, s, v) {
        const t = s.tr;
        if (g.syn.night >= 4 && s.side === 0 && s.T && s.T.clan === 'night') { s.first = 1; s.hide = max(s.hide, 20); }
        if (t.eatAll) heal(g, s, s.maxHp * t.eatAll.heal, s);
        if (t.shadow) { s.hide = t.shadow.hide; s.first = 1; }
        if (t.relentless) { s.hp = min(s.maxHp, s.hp + s.maxHp * t.relentless.heal); let w = null; near(g, 1 - s.side, s.lane, s.x, t.relentless.dash, function (z) { if (z !== v && !z.fort && !z.air && (!w || abs(z.x - s.x) < abs(w.x - s.x))) w = z; }); if (w) { s.x = w.x - 26 * s.dir; s.atkT = 0; emit(g, { t: 'dashTo', id: s.id, x: s.x, lane: s.lane }); } }
    }
    function byId(g, id) { for (let i = 0; i < g.units.length; i++) if (g.units[i].id === id) return g.units[i]; return null; }
    function hitCart(g, d) {
        g.cart -= d; g.stats.cartHits++;
        emit(g, { t: 'cart', n: Math.round(d), left: max(0, g.cart) });
        if (g.cart <= 0 && g.m.revive && !g.revived) { g.revived = true; g.cart = g.cartMax * g.m.revive; near(g, 1, -1, g.cartX, 400, function (v) { knock(g, v, 260, null); }); emit(g, { t: 'cartRevive' }); }
    }

    // ---------- ตีเป้า ----------
    function atkMult(g, u) {
        let m = u.atkBT > 0 ? 1 + u.atkB : 1;
        if (u.gloat) m *= 1 + u.gloat * 0.2;
        if (u.side) return m * (g.shrine && g.shrine.owner === -1 ? 1.3 : 1);
        m *= g.m.atk;
        if (g.order === 1) m *= D.ORDER.charge.atk * g.m.charge;
        m *= u.lane ? g.m.roofAtk : g.m.streetAtk;
        if (u.lane && g.syn.rooftop >= 2) m *= 1.4;
        if (u.el === 'spicy') m *= g.m.spicyAtk;
        if (g.m.lonely && g.fieldN <= 4) m *= 1 + g.m.lonely;
        if (g.m.crowd) m *= 1 + g.m.crowd * g.fieldN;
        if (u.tr.murder) { const p = u.tr.murder; m *= 1 + p.solo + p.per * min(p.max, g.fliers - 1); }
        if (g.shrine && g.shrine.owner === 1) m *= 1.35;
        return m;
    }
    function hasteOf(g, u) {
        let h = u.hasteT > 0 ? 1 + u.hasteB : 1;
        if (u.chill > 0) h *= 0.65;
        if (u.blind > 0) h *= STEAM.slow;
        if (u.side && g.tw.dawnrush) h *= 1 + min(0.6, g.stageTick / 2500);
        if (u.side === 0) { h *= g.m.haste; if (u.el === 'sour') h *= g.m.sourHaste; }
        if (u.tr.frenzy) h *= 1 + u.tr.frenzy.step * min(u.tr.frenzy.max, u.stack);
        return h;
    }
    /** การตีหนึ่งครั้งโดนเป้า */
    function strike(g, u, v, mult, kind) {
        const t = u.tr;
        let m = mult * atkMult(g, u);
        if (v.dead) return;
        if (u.side === 0) {
            if (u.first) {
                u.first = 0;
                if (t.backstab) m *= t.backstab.mult;
                if (t.lunge) { m *= t.lunge.mult; apply(g, v, 'chill', t.lunge.chill, 0, u); apply(g, v, 'stun', t.lunge.stun, 0, u); if (v.dead) return; }
                if (g.syn.night >= 4 && u.T.clan === 'night') { m *= 5; knock(g, v, 40, u); }
            }
            if (g.syn.canal >= 2 && u.T.clan === 'canal' && v.wet <= 0) { apply(g, v, 'wet', 100, 0, u); if (v.dead) return; }
            if (u.last !== v.id) { if (g.syn.rooftop >= 4 && u.T.clan === 'rooftop') { apply(g, v, 'stun', 14, 0, u); if (v.dead) return; } u.last = v.id; u.stack = t.champion || t.frenzy ? u.stack : 0; u.c1 = t.bleed ? floor(u.c1 / 2) + 1 : 0; if (t.swoop) apply(g, v, 'fear', t.swoop.fear, 0, u); } else u.c1++;
            if (t.bleed) m *= 1 + t.bleed.step * min(t.bleed.max, u.c1);
            if (t.scales) m *= 1 + t.scales.atk * (1 - u.hp / u.maxHp);
            if (t.frenzy) u.stack = min(t.frenzy.max, u.stack + 1);
            if (t.duel && u.duel === v.id) m *= 1 + t.duel.step * min(t.duel.max, u.c1);
            if (t.dig && (v.type === 'mole' || v.type === 'mirror' || v.T.family === 'drain')) m *= t.dig.mult;
            if (u.c2 > 0 && t.spur) { u.c2--; m *= t.spur.mult; knock(g, v, t.spur.kb, u); }
            if (t.ram && (v.fort || v.shield > 0 || v.armour > 8 || v.boss || v.T.hp >= 220)) m *= t.ram.mult;
            if (t.devour && !v.boss && !v.fort && v.hp < v.maxHp * t.devour.pct) { m *= 6; heal(g, u, u.maxHp * t.devour.heal, u); if (u.c2 < 6) { u.c2++; u.atk *= 1 + t.devour.grow; } emit(g, { t: 'devour', id: u.id, x: v.x, lane: v.lane }); }
        }
        const dmg = u.atk * m;
        hurt(g, v, dmg, u, kind, u.el);
        if (u.side === 0 && u.lane === 1 && g.syn.rooftop >= 4) { let w = null; near(g, 1, 0, v.x, 60, function (z) { if (!w) w = z; }); if (w) hurt(g, w, dmg, null, 'splash'); }
        if (v.dead) return;
        if (t.coffee) apply(g, v, 'burn', t.coffee.burn, u.atk * 0.5, u);
        if (t.snatch) { v.shield = 0; v.atkBT = 0; apply(g, v, 'sauce', t.snatch.sauce, 0, u); }
        if (t.omen) near(g, v.side, v.lane, v.x, t.omen.radius, function (w) { apply(g, w, 'mark', t.omen.mark, 0, u); });
        if (t.droppings) { apply(g, v, 'sauce', t.droppings.sauce, 0, u); apply(g, v, 'chill', t.droppings.chill, 0, u); }
        if (t.venom && !v.fort) {
            v.poisonN = min(t.venom.max, v.poisonN + 1); v.poisonD = max(v.poisonD, t.venom.dps * (t.acid ? t.acid.dps : 1) * u.atk / 13); v.poison = t.venom.dur;
            if (t.neuro && v.poisonN > 0 && v.poisonN % t.neuro.at === 0) { apply(g, v, 'stun', t.neuro.stun, 0, u); }
            if (t.acid) { v.armour *= t.acid.strip; v.shield *= t.acid.strip; apply(g, v, 'sauce', t.acid.sauce, 0, u); }
        }
        if (t.sticky && u.n % t.sticky.every === 0) { apply(g, v, 'root', t.sticky.root, 0, u); if (t.glue) near(g, v.side, v.lane, v.x, t.glue.radius, function (w) { if (w !== v) apply(g, w, 'root', t.sticky.root, 0, u); }); }
        if (t.slap) knock(g, v, t.slap.kb, u);
        if (t.ember) apply(g, v, 'burn', t.ember.burn, u.atk * 0.5, u);
        if (t.web && u.n % t.web.every === 0) apply(g, v, 'root', t.web.root, 0, u);
        if (t.juggle && u.n % t.juggle.every === 0) apply(g, v, 'stun', t.juggle.stun, 0, u);
        if (t.slipfish && kind === 'shot') { apply(g, v, 'wet', t.slipfish.wet, 0, u); apply(g, v, 'stun', t.slipfish.stun, 0, u); }
    }
    /** ครบจังหวะง้าง → ปล่อยการตี */
    function release(g, u, v) {
        const t = u.tr; u.n++;
        if (t.sweep && u.n % t.sweep.every === 0) { setAnim(u, 'skill', 10); emit(g, { t: 'sweep', id: u.id, x: u.x, lane: u.lane, r: t.sweep.radius }); near(g, 1 - u.side, u.lane, u.x + 20 * u.dir, t.sweep.radius, function (w) { if (!w.air) { strike(g, u, w, t.sweep.mult, 'melee'); knock(g, w, t.sweep.kb, u); } }); return; }
        if (t.stomp) { emit(g, { t: 'stomp', id: u.id, x: u.x, lane: u.lane, r: t.stomp.radius }); near(g, 1 - u.side, u.lane, u.x + 25 * u.dir, t.stomp.radius, function (w) { if (!w.air) strike(g, u, w, 1, 'melee'); }); return; }
        if (t.headbutt && u.n % t.headbutt.every === 0) {
            setAnim(u, 'skill', 10); strike(g, u, v, t.headbutt.mult, 'melee');
            if (!v.dead) {
                knock(g, v, t.headbutt.kb, u);
                if (t.ramp && !v.boss && !v.fort && !v.air) { if (v.lane === 1 && g.lanes > 1) { v.toLane = 0; v.climb = CLIMB; } apply(g, v, 'stun', t.ramp.stun, 0, u); hurt(g, v, u.atk * t.ramp.dmg, u, 'env'); emit(g, { t: 'fall', id: v.id, x: v.x, lane: v.lane }); }
            }
            return;
        }
        if (u.proj) { shoot(g, u, v); return; }
        if (u.splash && u.boss) { near(g, 1 - u.side, v.lane, v.x, u.splash, function (w) { if (w !== v) strike(g, u, w, 0.6, 'melee'); }); }
        strike(g, u, v, 1, 'melee');
    }
    function shoot(g, u, v, o) {
        o = o || {};
        const big = u.tr.bigNut && u.n % u.tr.bigNut.every === 0 ? u.tr.bigNut : null;
        const d = abs(v.x - u.x), n = max(3, Math.round(d / 22) + (u.splash ? 4 : 0));
        g.projectiles.push({ id: g.nextId++, kind: big ? 'bigcoconut' : u.proj, side: u.side, src: u, tgt: v.id, lane: u.lane, toLane: v.lane, x0: u.x, x: u.x, px: u.x, tx: v.x, t: 0, n: n, mult: (o.mult || 1) * (big ? big.mult : 1), r: big ? big.radius : u.splash, lob: Boolean(u.splash), heal: o.heal || 0, air0: u.air, air1: v.air, bounce: o.bounce || 0, stun: o.stun || 0 });
        if (u.tr.flock && !o.second) { // ลูกที่สองลงอีกเลน ถ้าอีกเลนว่างก็ซ้ำที่เดิม
            let w = null; near(g, 1 - u.side, 1 - v.lane, u.x, u.range + 40, function (z) { if (!z.fort && (!w || abs(z.x - u.x) < abs(w.x - u.x))) w = z; });
            shoot(g, u, w || v, { second: true, mult: u.tr.flock.mult, stun: w ? 0 : u.tr.flock.stun });
        }
        if (u.tr.messenger && !o.second && ++u.c2 >= u.tr.messenger.every) { u.c2 = 0; if (g.shots < g.shotMax) { g.shots++; emit(g, { t: 'ammo', id: u.id, x: u.x }); } }
    }
    function stepProjectiles(g) {
        const P = g.projectiles; let k = 0;
        for (let i = 0; i < P.length; i++) {
            const p = P[i]; p.px = p.x; p.t++;
            let v = p.tgt ? byId(g, p.tgt) : null;
            if (v && !v.dead) { p.tx = v.x; p.toLane = v.lane; }
            p.x = p.x0 + (p.tx - p.x0) * p.t / p.n;
            if (g.stalls.length && !p.lob && !p.heal && p.lane === 0 && p.toLane === 0) { let hit = false; for (let j = 0; j < g.stalls.length; j++) if ((g.stalls[j].x - p.px) * (g.stalls[j].x - p.x) <= 0 && p.t > 1) hit = true; if (hit) { emit(g, { t: 'blocked', x: p.x, lane: 0 }); continue; } }
            if (p.t < p.n) { P[k++] = p; continue; }
            land(g, p, v);
        }
        // ของที่ยิงเพิ่มระหว่างวน (เช่น ขว้างคืน) อยู่ท้ายลิสต์แล้ว
        P.length = k;
        if (g.newProj.length) { for (let i = 0; i < g.newProj.length; i++) P.push(g.newProj[i]); g.newProj.length = 0; }
    }
    function land(g, p, v) {
        const u = p.src;
        if (p.heal) {
            if (!v || v.dead) return;
            const t = u.tr;
            heal(g, v, p.heal, u); emit(g, { t: 'heal', id: v.id, x: v.x, lane: v.lane, n: Math.round(p.heal) });
            if (t.cleanse) { v.burn = v.chill = v.root = v.stun = v.fear = v.sauce = v.wet = v.poisonN = v.poison = 0; v.immune = t.cleanse.immune; v.shield = max(v.shield, v.maxHp * t.cleanse.shield); }
            if (t.feast) near(g, v.side, v.lane, v.x, t.feast.radius, function (w) { if (w !== v) heal(g, w, p.heal * t.feast.mult, u); w.atkB = max(w.atkBT > 0 ? w.atkB : 0, t.feast.atk); w.atkBT = t.feast.dur; });
            return;
        }
        if (p.side === 1 && v && !v.dead && !p.r) { // เต่ารับกระสุนแทน / ลิงรับลูก
            for (let i = 0; i < g.A.length; i++) { const c = g.A[i]; if (!c.dead && !c.ride && c.tr.shell && c !== v && c.lane === v.lane && c.x >= v.x - 4 && c.x - v.x <= c.tr.shell.behind) { emit(g, { t: 'block', id: c.id, x: c.x, lane: c.lane }); hurt(g, c, u.atk * atkMult(g, u) * p.mult * (1 - c.tr.shell.cut), u, 'shot', u.el); return; } }
            let c = v.tr.grab && v.t3 <= 0 ? v : null;
            if (!c) for (let i = 0; i < g.A.length; i++) { const w = g.A[i]; if (!w.dead && !w.ride && w.tr.grab && w.t3 <= 0 && abs(w.x - v.x) < 90) { c = w; break; } }
            if (c && !u.dead) { c.t3 = c.tr.grab.cd; setAnim(c, 'skill', 8); emit(g, { t: 'grab', id: c.id, x: c.x, lane: c.lane }); g.newProj.push({ id: g.nextId++, kind: p.kind, side: 0, src: c, tgt: u.id, lane: c.lane, toLane: u.lane, x0: c.x, x: c.x, px: c.x, tx: u.x, t: 0, n: 8, mult: c.tr.grab.mult, r: 0, lob: false, heal: 0, air0: false, air1: u.air, bounce: 0 }); return; }
        }
        if (p.r) {
            emit(g, { t: 'burst', kind: p.kind, x: p.tx, lane: p.toLane, r: p.r });
            let n = 0;
            near(g, 1 - p.side, p.toLane, p.tx, p.r, function (w) { if (!w.air || u.aa) { n++; strike(g, u, w, p.mult * (n > 1 ? 0.75 : 1), 'shot'); if (p.stun && !w.dead) apply(g, w, 'stun', p.stun, 0, u); } });
            return;
        }
        if (!v || v.dead) return;
        strike(g, u, v, p.mult, 'shot');
        const t = u.tr;
        if (t.pierce) near(g, v.side, v.lane, v.x + t.pierce.len / 2 * u.dir, t.pierce.len / 2, function (w) { if (w !== v) strike(g, u, w, t.pierce.mult, 'shot'); });
        if (t.seeds && u.n % t.seeds.every === 0) addZone(g, 'fruit', u.side, v.lane, max(g.cartX + 30, v.x - 60 * u.dir), 24, 260, t.seeds.heal * u.atk / 36);
        if (t.nuts && !p.bounce) { let w = null; near(g, v.side, v.lane, v.x, 130, function (z) { if (z !== v && !w) w = z; }); if (w) { const q = Object.assign({}, p, { id: g.nextId++, tgt: w.id, x0: v.x, x: v.x, px: v.x, tx: w.x, t: 0, n: 5, mult: p.mult * t.nuts.bounce, bounce: 1 }); g.newProj.push(q); } }
    }
    function addZone(g, kind, side, lane, x, r, t, power) {
        if (g.zones.length > 60) g.zones.shift();
        g.zones.push({ id: g.nextId++, kind: kind, side: side, lane: lane, x: x, r: r, t: t, n: t, power: power || 0 });
    }

    // ---------- หาเป้า ----------
    function findTarget(g, u) {
        const L = u.side ? g.A : g.B;
        let range = u.range;
        if (u.side === 0 && g.order === 2 && range > 60) range *= D.ORDER.hold.range;
        if (g.fx.wind && range > 90 && !u.boss) range *= 1 + g.fx.wind * u.dir * WIND.range;
        if (u.blind > 0) range = min(range, STEAM.sight);
        const dim = g.fx.dark && range > 60 && !u.tr.sonar && !u.boss;
        let best = null, score = -1e9;
        for (let i = 0, n = L.length; i < n; i++) {
            const v = L[i];
            if (v.dead || v.hide > 0 || v.under || v.ride || v.climb > 0) continue;
            if (v.lane !== u.lane && !u.both) continue;
            if (v.air && !u.aa && v.ground <= 0) continue;
            const d = abs(v.x - u.x);
            if (d > range + (v.boss ? 24 : 0)) continue;
            if (v.veil > 0 && d > STEAM.sight) continue;
            if (dim && d > range * 0.45 && v.lit <= 0 && d > 60) continue;
            if (u.duel && !u.boss && v.id === u.duel) return v;
            let s = -d;
            if (v.tauntT > 0) s += 400;
            if (u.tr.snatch) s += v.armour * 6 + (v.shield > 0 ? 80 : 0);
            else if (u.tr.backstab || u.tr.web && u.n % 2 === 1) s += (v.T.cost || v.bounty * 8) * 0.3;
            if (v.escort && u.side) s += 60;
            if (s > score) { score = s; best = v; }
        }
        return best;
    }

    // ---------- ความสามารถตามเวลา ----------
    function traits(g, u) {
        const t = u.tr, foes = 1 - u.side;
        if (u.t1 > 0) u.t1--; if (u.t2 > 0) u.t2--; if (u.t3 > 0) u.t3--;
        if (u.stun > 0 || u.fear > 0 || u.climb > 0) return;
        if (u.side) return enemyTraits(g, u, t);
        if (t.howl && u.t1 <= 0 && u.tgt) { u.t1 = t.howl.every; setAnim(u, 'skill', 12); emit(g, { t: 'howl', id: u.id, x: u.x, lane: u.lane, r: t.howl.range }); near(g, 0, -1, u.x, t.howl.range, function (w) { w.atkB = max(w.atkBT > 0 ? w.atkB : 0, t.howl.atk); w.atkBT = t.howl.dur; if (t.packShield) w.shield = max(w.shield, w.maxHp * t.packShield.pct); }); }
        if (t.guard && g.order === 2) u.tauntT = 10;
        if (t.crow && u.t1 <= 0) {
            let any = false; near(g, foes, t.chorus ? -1 : u.lane, u.x, t.crow.range, function (w) { if (!w.fort) any = true; });
            if (any) {
                u.t1 = t.crow.every; setAnim(u, 'skill', 14); u.c2 = t.spur ? t.spur.hits : 0; emit(g, { t: 'crow', id: u.id, x: u.x, lane: u.lane, both: Boolean(t.chorus), r: t.crow.range });
                near(g, foes, t.chorus ? -1 : u.lane, u.x, t.crow.range, function (w) { if (w.fort) return; if (t.dawn) { w.shield = 0; w.atkBT = 0; w.hasteT = 0; w.lit = 100; hurt(g, w, u.atk * t.dawn.dmg, u, 'splash', u.el); } if (!w.dead) apply(g, w, 'stun', t.crow.stun + (t.chorus ? t.chorus.extra : 0), 0, u); });
            }
        }
        // ควาย: เจอศัตรูใกล้ๆ ค่อยพุ่ง ชนทะลุแล้ววนกลับมาที่เดิม ไม่ทิ้งเพื่อน
        if (t.stampede && (!u.flag1 || t.bullrush && u.t2 <= 0) && u.dash <= 0 && u.kbLeft === 0 && u.root <= 0) {
            let any = false; near(g, foes, u.lane, u.x, 150, function (w) { if (!w.air && (w.x - u.x) * u.dir > -10) any = true; });
            if (any) { const q = u.flag1 ? t.bullrush : t.stampede; u.flag1 = true; u.t2 = t.bullrush ? t.bullrush.every * (t.plow ? t.plow.again : 1) : 0; u.home = u.x; startDash(u, q.dist, q.speed, q.mult, q.kb); return; }
        }
        if (t.scales && g.stageTick % 10 === 0 && u.hp < u.maxHp * t.scales.below) heal(g, u, u.maxHp * t.scales.regen / 2, u);
        if (t.swampy && g.stageTick % 10 === 0) near(g, foes, u.lane, u.x, t.swampy.range, function (w) { if (w.air) return; apply(g, w, 'chill', t.swampy.chill, 0, u); if (w.chill > 0 && w.wet <= 0) w.wet = t.swampy.wet; hurt(g, w, u.atk * t.swampy.dmg, u, 'splash', u.el); });
        if (t.trumpet && !u.flag2 && u.tgt) { u.flag2 = true; trumpet(g, u); }
        if ((t.lunge && !u.first || t.shadow && !u.first) && u.t2 <= 0 && u.wind <= 0) { const q = t.lunge || t.shadow; if (u.c3++ > 0) { u.first = 1; if (t.shadow) u.hide = q.hide; } u.t2 = q.every; }
        if (t.bathe && u.t2 <= 0) { u.t2 = t.bathe.every; setAnim(u, 'skill', 14); emit(g, { t: 'bathe', id: u.id, x: u.x, lane: u.lane, r: t.bathe.range }); near(g, 0, -1, u.x, t.bathe.range, function (w) { heal(g, w, w.maxHp * t.bathe.heal, u); w.burn = 0; }); near(g, 1, -1, u.x, t.bathe.range, function (w) { apply(g, w, 'wet', t.bathe.wet, 0, u); }); }
        if (t.tokay && u.t2 <= 0) { let n = 0; for (let l = 0; l < g.lanes; l++) { let w = null; near(g, 1, l, u.x, 240, function (z) { if (!z.fort && (!w || z.x < w.x)) w = z; }); if (w) { n++; apply(g, w, 'fear', t.tokay.fear, 0, u); hurt(g, w, u.atk * 1.5, u, 'splash', u.el); } } if (n) { u.t2 = t.tokay.every; setAnim(u, 'skill', 12); emit(g, { t: 'tokay', id: u.id, x: u.x, lane: u.lane }); } }
        if (t.stash && u.t2 <= 0) { u.t2 = t.stash.every; if (u.born < g.stageTick) bounty(g, t.stash.money, u); }
        if (t.bubble && u.t2 <= 0) { u.t2 = t.bubble.every; let n = 0; setAnim(u, 'skill', 10); near(g, 0, u.lane, u.x, t.bubble.range, function (w) { if (w !== u && n < t.bubble.n && !w.still) { n++; w.shield = max(w.shield, w.maxHp * t.bubble.pct); emit(g, { t: 'shield', id: w.id }); } }); }
        if (t.shell && g.stageTick % 5 === 0) near(g, 0, u.lane, u.x - 130 * u.dir, 130, function (w) { w.cover = 8; });
        if (t.anchor && g.stageTick % 5 === 0) near(g, 0, u.lane, u.x, t.anchor.range, function (w) { w.anchor = 8; w.anchorCut = t.anchor.cut; w.stun = w.fear = 0; });
        if (t.coffee && g.stageTick % 10 === 0) { const h = t.coffee.haste + (t.overdose ? t.overdose.haste - t.coffee.haste : 0); near(g, 0, -1, u.x, t.coffee.range, function (w) { if (w === u || w.still) return; w.hasteB = max(w.hasteT > 0 ? w.hasteB : 0, h); w.hasteT = 14; if (t.overdose) { w.speedB = t.overdose.speed; w.atkB = max(w.atkBT > 0 ? w.atkB : 0, t.overdose.atk); w.atkBT = 14; if (w.hp > w.maxHp * 0.4) w.hp -= w.maxHp * t.overdose.cost * 0.5; } }); }
        if (t.gale && u.t2 <= 0) { let n = 0; near(g, 1, -1, u.x, t.gale.range, function (w) { if (w.air || w.lane === u.lane) n++; }); if (n) { u.t2 = t.gale.every; setAnim(u, 'skill', 12); emit(g, { t: 'gale', id: u.id, x: u.x, lane: u.lane, r: t.gale.range }); near(g, 1, -1, u.x, t.gale.range, function (w) { if (w.air) { w.ground = t.gale.ground; apply(g, w, 'stun', 20, 0, u); knock(g, w, t.gale.kb, u); } else if (w.lane === u.lane) knock(g, w, t.gale.kb * 0.7, u); }); } }
        if (t.raincall) {
            if (u.t1 <= 0) { u.t1 = t.raincall.every; u.c2 = t.raincall.dur; setAnim(u, 'skill', 14); emit(g, { t: 'raincall', id: u.id, x: u.x }); }
            if (u.c2 > 0) {
                u.c2--; g.frogRain = 3;
                if (u.c2 % 10 === 0) { near(g, 1, -1, u.x, 340, function (w) { if (w.burn <= 0) apply(g, w, 'wet', 40, 0, u); }); near(g, 0, -1, u.x, 340, function (w) { if (w.T.clan === 'canal') { w.hasteB = max(w.hasteT > 0 ? w.hasteB : 0, t.raincall.haste); w.hasteT = 14; } if (t.holyRain) heal(g, w, w.maxHp * t.holyRain.heal, u); }); }
                if (t.thunder && u.c2 % t.thunder.every === 0) { let w = null; near(g, 1, -1, u.x, 340, function (z) { if (z.wet > 0 && (!w || z.hp > w.hp)) w = z; }); if (w) { emit(g, { t: 'bolt', id: w.id, x: w.x, lane: w.lane }); hurt(g, w, u.atk * t.thunder.mult, u, 'splash', u.el); if (!w.dead) apply(g, w, 'stun', t.thunder.stun, 0, u); } }
            }
        }
        if (t.tongue && u.t2 <= 0) { let w = null; near(g, 1, u.lane, u.x, t.tongue.range, function (z) { if (!z.boss && !z.fort && z.kbRes < 0.7 && (z.air || z.range > 90) && (z.x - u.x) > 50 && (!w || z.x > w.x)) w = z; }); if (w) { u.t2 = t.tongue.every; setAnim(u, 'skill', 10); emit(g, { t: 'tongue', id: u.id, to: w.id, x: u.x, lane: u.lane }); w.x = u.x + 40; w.px = w.x; if (w.air) w.ground = 100; apply(g, w, 'stun', 12, 0, u); } }
        if (t.dig && g.stageTick % 5 === 0) for (let i = 0; i < g.B.length; i++) { const w = g.B[i]; if (!w.dead && w.under && !w.boss && abs(w.x - u.x) < t.dig.range) { w.under = false; w.flag2 = true; apply(g, w, 'stun', 24, 0, u); emit(g, { t: 'dig', id: u.id, to: w.id, x: w.x, lane: w.lane }); } }
        if (t.dive && u.t2 <= 0) { let w = null; near(g, 1, u.lane, u.x, t.dive.range, function (z) { if (!z.fort && (!w || z.x > w.x)) w = z; }); if (w) { u.t2 = t.dive.every; setAnim(u, 'skill', 14); emit(g, { t: 'dive', id: u.id, to: w.id, x: w.x, lane: w.lane }); strike(g, u, w, t.dive.mult, 'splash'); if (!w.dead) apply(g, w, 'stun', t.dive.stun, 0, u); } }
        if (t.sonar && g.stageTick % 10 === 0) for (let i = 0; i < g.B.length; i++) { const w = g.B[i]; if (!w.dead && abs(w.x - u.x) < t.sonar.range) { w.lit = 14; w.mark = max(w.mark, 14); if (w.under && !w.boss) { w.under = false; w.flag2 = true; } } }
        if (t.duel && !u.duel) { let w = null; near(g, 1, u.lane, u.x, t.duel.range, function (z) { if (!z.duel && !z.fort && !z.air && (!w || z.hp > w.hp)) w = z; }); if (w) { u.duel = w.id; if (!w.boss) w.duel = u.id; emit(g, { t: 'duel', id: u.id, to: w.id, x: u.x, lane: u.lane }); if (t.flare) { u.shield = max(u.shield, u.maxHp * t.flare.shield); u.tauntT = t.flare.taunt; } } }
        if (t.snackCart && u.t2 <= 0) { let w = null; near(g, 1, -1, u.x, t.snackCart.range, function (z) { if (!z.fort && (!w || z.hp > w.hp)) w = z; }); if (w) { u.t2 = t.snackCart.every; setAnim(u, 'skill', 12); splat(g, w.lane, w.x, t.snackCart.pow); } }
        if (t.fish && u.t2 <= 0) { // หมอ: หาเพื่อนเจ็บก่อน
            let w = null, low = 0.93; near(g, 0, -1, u.x, u.range, function (z) { const p = z.hp / z.maxHp; if (z !== u && !z.still && !z.escort && p < low) { low = p; w = z; } });
            if (w) { u.t2 = u.cd; u.atkT = max(u.atkT, 10); setAnim(u, 'attack', 10); shoot(g, u, w, { heal: u.atk * t.fish.mult }); }
        }
        if (t.curl && u.flag1 && !u.flag2 && u.curlT <= 0) { u.flag2 = true; if (t.roll) { startDash(u, t.roll.dist, 5, t.roll.mult, 60); heal(g, u, u.maxHp * t.roll.heal, u); if (!u.c2) { u.c2 = 1; u.flag1 = u.flag2 = false; } } }
    }
    function enemyTraits(g, u, t) {
        if (t.ooze && !u.boss) { if (u.t1 <= 0) { u.t1 = t.ooze.every; addZone(g, 'ooze', 1, u.lane, u.x, 34, t.ooze.dur, t.ooze.heal); } }
        if (t.drum && g.stageTick % 10 === 0) near(g, 1, u.lane, u.x, t.drum.range, function (w) { if (w === u) return; w.atkB = max(w.atkBT > 0 ? w.atkB : 0, t.drum.atk); w.atkBT = 14; w.hasteB = max(w.hasteT > 0 ? w.hasteB : 0, t.drum.haste); w.hasteT = 14; w.speedB = t.drum.haste; });
        if (t.mend && u.t2 <= 0) { let w = null, low = 0.95; near(g, 1, -1, u.x, u.range, function (z) { const p = z.hp / z.maxHp; if (z !== u && !z.fort && p < low) { low = p; w = z; } }); if (w) { u.t2 = u.cd; u.atkT = max(u.atkT, 10); setAnim(u, 'attack', 10); shoot(g, u, w, { heal: u.atk * t.mend.mult * (w.boss ? 0.5 : 1) }); } }
        if (t.lift && u.t1 <= 0) {
            let w = null; near(g, 0, u.lane, u.x, 70, function (z) { if (!z.still && !z.escort && z.kbRes < 0.85 && !z.air && z.anchor <= 0 && (!w || z.x > w.x)) w = z; });
            if (w) { u.t1 = t.lift.every; setAnim(u, 'skill', 12); emit(g, { t: 'lift', id: u.id, to: w.id, x: w.x, lane: w.lane }); w.stun = t.lift.stun; w.wind = 0; if (g.lanes > 1 && w.T.lanes !== 's' && u.c1++ % 2 === 0) { w.toLane = 1 - w.lane; w.climb = CLIMB; } else w.kbLeft = -w.dir * t.lift.back; }
        }
        if (t.copycat && !u.flag1 && u.x < 720) {
            let w = null; near(g, 0, -1, u.x, 2000, function (z) { if (z.T.cost && (!w || z.T.cost > w.T.cost)) w = z; });
            if (w) {
                u.flag1 = true; const T = w.T, r = t.copycat.pct, hpP = u.hp / u.maxHp;
                u.T = T; u.copy = T.id; u.maxHp = max(u.maxHp, w.maxHp * r); u.hp = u.maxHp * hpP; u.atk = w.atk * r; u.cd = T.cd; u.range = T.range; u.speed = T.speed / HZ; u.armour = w.armour * r; u.kbRes = T.kb || 0; u.air = Boolean(T.air); u.aa = true; u.both = Boolean(T.both); u.splash = T.splash || 0; u.proj = T.proj; u.el = T.el; u.n = 0; u.tr = {};
                emit(g, { t: 'copy', id: u.id, as: T.id, x: u.x, lane: u.lane });
            }
        }
        if (t.ramrun) {
            if (u.ramW > 0) { if (u.root > 0) { u.ramW = 0; return; } if (--u.ramW === 0) startDash(u, t.ramrun.dist, 7, t.ramrun.mult, t.ramrun.kb); return; }
            if (u.t1 <= 0 && u.dash <= 0) { let any = false; near(g, 0, u.lane, u.x, t.ramrun.range, function (z) { if (!z.air) any = true; }); if (any) { u.t1 = t.ramrun.every; u.ramW = t.ramrun.wind; setAnim(u, 'windup', t.ramrun.wind); g.teles.push({ id: g.nextId++, kind: 'ramrun', src: u.id, lane: u.lane, x0: u.x - t.ramrun.dist, x1: u.x, t: t.ramrun.wind, n: t.ramrun.wind, p: null, minor: true }); } }
        }
        if (t.fuse && u.fuse > 0) { if (--u.fuse === 0) { kill(g, u, null, 'fuse'); } }
    }

    // ---------- บอส ----------
    function crowdLane(g) { if (g.lanes < 2) return 0; let a = 0, b = 0; for (let i = 0; i < g.A.length; i++) { const u = g.A[i]; if (!u.dead && !u.still) { if (u.lane) b += u.hp; else a += u.hp; } } return b > a ? 1 : 0; }
    function crowdX(g, lane, span) { // จุดที่พวกเราแน่นสุด
        let best = 0, bx = 0;
        for (let i = 0; i < g.A.length; i++) { const u = g.A[i]; if (u.dead || u.lane !== lane) continue; let n = 0; near(g, 0, lane, u.x, span / 2, function (w) { n += w.hp; }); if (n > best) { best = n; bx = u.x; } }
        return bx;
    }
    /**
     * เปลี่ยนเฟส: เลือดหยุดที่ขอบเฟสเสมอ (ข้ามเฟสไม่ได้) แล้วบอสตั้งการ์ด รับดาเมจนิดเดียวจนท่าเปิดเฟสออกหรือถูกขัด
     * b.guard = เวลาที่เหลือของการ์ด · b.opened = ท่าเปิดเฟสจบแล้ว
     */
    function bossCap(g, b, d) {
        if (g.frozen) return d; // /m หยุดผีไว้
        const next = b.T.phases[b.phase + 1];
        if (b.guard > 0) d *= D.GUARD.taken;
        const low = next ? next.at * b.maxHp : b.opened ? -1 : 1;
        if (b.hp - d > low) return d;
        if (low < 0) return d;
        b.turn = true;
        return max(0, b.hp - low);
    }
    function openDone(g, b, how) {
        if (b.opened) return;
        const on = b.guard > 0; b.opened = true; b.guard = 0;
        if (!on) return;
        if (how === 'break') g.stats.breaks++;
        emit(g, { t: 'guardEnd', id: b.id, n: b.phase + 1, how: how, x: b.x, lane: b.lane });
    }
    function bossTick(g, b) {
        const ph = b.T.phases;
        if (b.guard > 0 && --b.guard === 0) { b.guard = 1; openDone(g, b, 'time'); }
        if (b.turn && !b.opened && !b.guard) { b.guard = D.GUARD.max; b.stagger = 0; b.moveT = min(b.moveT, 1); emit(g, { t: 'guard', id: b.id, n: b.phase + 1, ticks: b.guard, x: b.x, lane: b.lane }); }
        if (b.phase + 1 < ph.length && b.opened && (b.turn || b.hp / b.maxHp <= ph[b.phase + 1].at)) {
            const p = ph[++b.phase];
            b.turn = b.opened = b.under = false; b.stagger = b.vent = b.cast = 0; b.guard = D.GUARD.max; b.poise = D.GUARD.poise; b.moveI = p.moves.findIndex(function (m) { return m.id === p.open; }); b.moveT = D.GUARD.wait; setAnim(b, 'skill', 30);
            g.teles = g.teles.filter(function (t) { return t.src !== b.id; });
            emit(g, { t: 'phase', id: b.id, n: b.phase + 1, title: p.title, move: p.open, answer: p.answer, hint: p.hint, ticks: b.guard, x: b.x, lane: b.lane });
            near(g, 0, -1, b.x, 180, function (w) { knock(g, w, 90, b); });
        }
        if (b.stagger > 0) { b.stagger--; return; }
        if (b.poise > 0 && g.stageTick % 10 === 0) b.poise = max(0, b.poise - 1);
        if (b.vent > 0) { b.vent--; if (b.chill > 0) { b.vent = 0; addPoise(g, b, 40); emit(g, { t: 'ventStop', id: b.id }); } else if (b.vent % 8 === 0) near(g, 0, -1, b.x, b.ventR, function (w) { hurt(g, w, b.atk * b.ventM, b, 'slam', b.el); apply(g, w, 'burn', 30, b.atk * 0.2, b); }); }
        if (b.returning) { b.x = min(b.homeX, b.x + 26); if (b.x >= b.homeX) b.returning = false; return; }
        if (b.dash > 0 || b.cast > 0 || b.under) return;
        if (b.hasteT > 0 && b.tideR && g.stageTick % 10 === 0) b.hp = min(b.phase + 1 < ph.length ? b.maxHp : ph[b.phase].at * b.maxHp, b.hp + b.maxHp * b.tideR);
        if (b.phase === 0 && !b.opened && !b.guard && b.moveT <= 14) { // ท่าแรกรอจนทีมเราเข้าวง จะได้ไม่ปล่อยทิ้งกลางถนนเปล่า
            let n = 0; near(g, 0, -1, b.x, D.GUARD.meet, function (w) { if (!w.still && !w.escort) n++; });
            if (!n) return;
        }
        if (--b.moveT > 0) return;
        const moves = ph[b.phase].moves.filter(function (m) { return !g.off['move:' + m.id] && !g.off[b.type + ':' + (b.phase + 1)]; });
        if (!moves.length) { b.moveT = 100; if (!b.opened) { if (b.guard > 0) b.guard = min(b.guard, D.GUARD.tele); else b.opened = true; } return; }
        const m = moves[b.moveI++ % moves.length];
        b.moveT = Math.round(m.every / max(1, moves.length * 0.62));
        if (!castMove(g, b, m) && !b.opened) { b.moveI--; b.moveT = 8; }
    }
    function castMove(g, b, m) {
        const tl = { id: g.nextId++, kind: m.id, src: b.id, lane: b.lane, x0: 0, x1: 0, t: m.tele, n: m.tele, p: m, tgt: 0 };
        const front = b.x - 20;
        if (m.id === 'weigh') { tl.lane = crowdLane(g); const far = b.c1++ % 2 === 1; tl.x1 = far ? front - m.span : front + 30; tl.x0 = tl.x1 - m.span; tl.far = far; }
        else if (m.id === 'dive') { tl.lane = 0; const x = crowdX(g, 0, m.span); tl.x0 = max(g.cartX + 80, (x || b.x - 200) - m.span / 2); tl.x1 = tl.x0 + m.span; b.under = true; }
        else if (m.id === 'tidecall') { tl.lane = 0; tl.x0 = g.cartX; tl.x1 = FIELD; }
        else if (m.id === 'swallow') { let w = null; near(g, 0, b.lane, b.x, 230, function (z) { if (!z.still && !z.escort && (!w || z.x > w.x)) w = z; }); if (!w) return false; tl.tgt = w.id; tl.x0 = w.x - 20; tl.x1 = w.x + 20; }
        else if (m.id === 'live') { tl.lane = g.lanes > 1 ? b.c1++ % 2 : 0; tl.x0 = front - m.span; tl.x1 = b.x + 40; }
        else if (m.id === 'nightfall' || m.id === 'abyss') { tl.lane = REAR; tl.x0 = front - m.span; tl.x1 = b.x + 30; }
        else if (m.id === 'express') { tl.lane = crowdLane(g); tl.x0 = g.cartX; tl.x1 = b.x; }
        else if (m.id === 'steamvent') { tl.lane = REAR; tl.x0 = b.x - m.span; tl.x1 = b.x + m.span; }
        else if (m.id === 'escalate') { tl.lane = REAR; tl.x0 = front - m.span; tl.x1 = b.x + 20; if (g.lanes < 2) return false; }
        else if (m.id === 'lockdown') { tl.lane = crowdLane(g); tl.x0 = front - m.span; tl.x1 = b.x + 10; }
        else { tl.x0 = b.x - 40; tl.x1 = b.x + 40; }
        if (!b.opened) { tl.open = true; if (b.guard > 0) { tl.t = tl.n = max(m.tele, D.GUARD.tele); b.guard = max(b.guard, tl.n + 4); } }
        b.cast = tl.n; setAnim(b, 'cast', tl.n);
        g.teles.push(tl);
        emit(g, { t: 'tele', id: tl.id, kind: m.id, boss: b.id, lane: tl.lane, x0: tl.x0, x1: tl.x1, ticks: tl.n, open: Boolean(tl.open) });
        return true;
    }
    function slam(g, tl, b, m, fn) {
        for (let i = 0; i < g.A.length; i++) {
            const w = g.A[i];
            if (w.dead || w.ride || w.climb > 0 || tl.lane !== REAR && w.lane !== tl.lane || w.x < tl.x0 || w.x > tl.x1) continue;
            hurt(g, w, b.atk * m.mult * (1 + b.gloat * 0.2), b, 'slam', b.el);
            if (!w.dead && fn) fn(w);
        }
        emit(g, { t: 'slam', kind: m.id, lane: tl.lane, x0: tl.x0, x1: tl.x1 });
    }
    function stepTeles(g) {
        const L = g.teles; let k = 0;
        for (let i = 0; i < L.length; i++) {
            const tl = L[i];
            if (tl.kind === 'roar') { if (tl.cut) continue; if (--tl.t > 0) { L[k++] = tl; continue; } roar(g, tl); continue; }
            const b = byId(g, tl.src);
            if (!b || b.dead) continue;
            if (tl.minor) { if (--tl.t > 0 && b.ramW > 0) L[k++] = tl; continue; }
            if (tl.kind === 'abyss' && !g.off.abyssPull) for (let j = 0; j < g.A.length; j++) { const w = g.A[j]; if (!w.dead && !w.still && !w.escort && w.kbRes < 1 && w.anchor <= 0 && b.x - w.x < 520) w.x = min(b.x - 30, w.x + tl.p.pull * (g.order === 2 ? 0.1 : 1)); }
            if (tl.kind === 'swallow') { const w = byId(g, tl.tgt); if (w && !w.dead) { tl.x0 = w.x - 20; tl.x1 = w.x + 20; } }
            if (--tl.t > 0) { L[k++] = tl; continue; }
            b.cast = 0; resolve(g, tl, b); if (tl.open) openDone(g, b, 'hit');
        }
        L.length = k;
    }
    /** ฐานผีคำราม: กวาดทุกตัวหน้าฐานทั้งสองเลน · ยิงกระสุนใส่ฐานระหว่างง้าง = เงียบ */
    function stepRoar(g) {
        if (!g.stage.roar || !g.baseOpen || g.off.roar) return;
        if (g.roarT > 0) { g.roarT--; return; }
        let near0 = false;
        for (let i = 0; i < g.A.length; i++) { const u = g.A[i]; if (!u.dead && !u.still && !u.ride && u.x > FIELD - ROAR.span) { near0 = true; break; } }
        if (!near0) return;
        g.roarT = ROAR.every;
        const tl = { id: g.nextId++, kind: 'roar', src: 0, lane: REAR, x0: FIELD - ROAR.span, x1: FIELD, t: ROAR.tele, n: ROAR.tele, p: ROAR, dmg: ROAR.dmg * g.kAtk, tgt: 0 };
        g.teles.push(tl);
        emit(g, { t: 'tele', id: tl.id, kind: 'roar', boss: 0, lane: REAR, x0: tl.x0, x1: tl.x1, ticks: ROAR.tele });
    }
    function roar(g, tl) {
        emit(g, { t: 'roar', x0: tl.x0, x1: tl.x1 });
        for (let i = 0; i < g.A.length; i++) { const w = g.A[i]; if (w.dead || w.ride || w.escort || w.x < tl.x0) continue; hurt(g, w, tl.dmg, null, 'slam'); if (!w.dead) { knock(g, w, 150, null); apply(g, w, 'stun', 16, 0, null); } }
    }
    function hushRoar(g) { for (let i = 0; i < g.teles.length; i++) if (g.teles[i].kind === 'roar' && !g.teles[i].cut) { g.teles[i].cut = true; g.stats.interrupts++; emit(g, { t: 'roarStop' }); } }
    function resolve(g, tl, b) {
        const m = tl.p;
        setAnim(b, 'skill', 12);
        if (m.id === 'weigh') slam(g, tl, b, m, function (w) { apply(g, w, 'stun', 14, 0, b); });
        else if (m.id === 'nightfall') slam(g, tl, b, m, function (w) { apply(g, w, 'stun', 22, 0, b); });
        else if (m.id === 'abyss') slam(g, tl, b, m, null);
        else if (m.id === 'live') slam(g, tl, b, m, function (w) { apply(g, w, 'stun', m.stun, 0, b); });
        else if (m.id === 'lockdown') { slam(g, tl, b, m, function (w) { apply(g, w, 'stun', m.stun, 0, b); }); g.lock = { lane: tl.lane, until: g.stageTick + m.dur }; }
        else if (m.id === 'dive') { b.under = false; b.x = max(b.x - 240, (tl.x0 + tl.x1) / 2 + 40); b.px = b.x; slam(g, tl, b, m, function (w) { knock(g, w, 80, b); }); }
        else if (m.id === 'tidecall') { if (!g.off.tidecall) { g.fx.flood = max(g.fx.flood, m.dur); g.fx.foul = g.fx.flood; b.hasteT = m.dur; b.hasteB = m.haste; b.speedB = m.haste; b.tideR = m.regen; } emit(g, { t: 'flood', on: true }); }
        else if (m.id === 'swallow') {
            const w = byId(g, tl.tgt);
            if (w && !w.dead && b.x - w.x < 250 && w.hide <= 0) {
                if (w.kbRes >= 0.8) { addPoise(g, b, 60); emit(g, { t: 'choke', id: b.id, to: w.id }); }
                else { w.shield = 0; hurt(g, w, w.maxHp * 4, b, 'slam'); b.hp = min(b.maxHp, b.hp + b.maxHp * m.heal); b.gloat = min(12, b.gloat + 1); emit(g, { t: 'swallow', id: b.id, to: w.id, x: w.x, lane: w.lane }); }
            }
        }
        else if (m.id === 'overload') { emit(g, { t: 'overload', id: b.id }); hitCart(g, g.cartMax * m.cart); near(g, 0, -1, b.x, 400, function (w) { apply(g, w, 'stun', 30, 0, b); }); }
        else if (m.id === 'express') { b.lane = b.toLane = tl.lane; b.homeX = b.x; b.mass = 0; startDash(b, b.x - g.cartX - 30, 1, m.mult * (1 + b.gloat * 0.2), 110); b.dashV = 24; b.express = m; emit(g, { t: 'express', id: b.id, lane: b.lane }); }
        else if (m.id === 'steamvent') { b.vent = m.dur; b.ventR = m.span; b.ventM = m.mult; emit(g, { t: 'vent', id: b.id, r: m.span }); }
        else if (m.id === 'escalate') for (let i = 0; i < g.A.length; i++) { const w = g.A[i]; if (w.dead || w.ride || w.x < tl.x0 || w.x > tl.x1) continue; if (w.T.lanes !== 's' && !w.still && w.anchor <= 0) { w.toLane = 1 - w.lane; w.climb = CLIMB; } hurt(g, w, b.atk * m.mult, b, 'slam', b.el); if (!w.dead) apply(g, w, 'stun', m.stun, 0, b); }
        else if (m.id === 'surge') { let c = null; g.deck.forEach(function (x) { if (!c || x.used > c.used) c = x; }); if (c) { g.surge = { card: c.i, until: g.stageTick + m.dur, mult: m.mult }; emit(g, { t: 'surge', card: c.i }); } }
        else if (m.id === 'cloak') { const ids = D.ELEMENT_IDS; b.el = ids[(ids.indexOf(b.el) + 1 + (rnd(g.rs) < 0.5 ? 1 : 0)) % 3]; b.cloak = true; emit(g, { t: 'cloak', id: b.id, el: b.el }); }
        else if (m.id === 'army') { for (let i = 0; i < m.n; i++) { const c = g.deck[floor(rnd(g.rs) * g.deck.length)], T = c.T, lane = T.lanes === 's' ? 0 : pickLane(g, 'a'); const u = spawn(g, { T: T, type: T.id, side: 1, lane: lane, x: b.x + 20 + i * 14, hp: T.hp * c.mult * m.pct, atk: T.atk * c.mult * m.pct, tr: {}, el: T.el }); u.copy = T.id; u.mirror = true; u.bounty = 4; } emit(g, { t: 'army', id: b.id }); }
        if (m.summon) { m.summon.forEach(function (s) { for (let i = 0; i < s[1]; i++) g.waiting.push({ at: g.stageTick + 4 + i * 9, type: s[0], lane: pickLane(g, 'a'), x: max(b.x, g.cartX + 320), k: 1, pay: 0.3 }); }); emit(g, { t: 'summon', id: b.id, kind: m.id }); }
    }

    // ---------- เดินหนึ่งตัว ----------
    function moveSpeed(g, u) {
        let s = u.speed;
        if (u.chill > 0) s *= 0.5;
        if (u.hasteT > 0 && u.speedB) s *= 1 + u.speedB;
        if (u.side === 0) {
            s *= g.m.speed;
            if (g.order === 1) s *= D.ORDER.charge.speed; else if (g.order === 3) s *= D.ORDER.retreat.speed;
            if ((g.fx.rain || g.frogRain > 0 && u.T.clan === 'canal') && !u.air && u.lane === 0) s *= u.T.clan === 'canal' ? 1.15 : g.m.envproof || !g.fx.rain ? 1 : 0.72;
        }
        if (u.side && g.tw.dawnrush) s *= 1 + min(0.6, g.stageTick / 2500);
        if (g.fx.wind && (u.air || u.lane)) s *= 1 + g.fx.wind * u.dir * WIND.speed;
        for (let i = 0; i < g.zones.length; i++) { const z = g.zones[i]; if ((z.kind === 'ooze' || z.kind === 'mud') && z.side !== u.side && z.lane === u.lane && !u.air && abs(z.x - u.x) < z.r) { s *= 0.55; break; } }
        return s;
    }
    function goal(g, u) { // ปลายทางเดิน
        if (u.side) return u.dir > 0 ? g.cartX - 28 : g.cartX + 28;
        return u.dir > 0 ? FIELD - 30 : 24;
    }
    function tickUnit(g, u) {
        u.animT++;
        if (u.hurtT > 0) u.hurtT--;
        if (u.ride) return;
        if (u.life && --u.life <= 0) { u.dead = true; emit(g, { t: 'die', id: u.id, type: u.type, side: u.side, x: u.x, lane: u.lane, kind: 'fade' }); return; }
        // สถานะ
        if (u.burn > 0) { u.burn--; if (g.stageTick % 5 === 0) hurt(g, u, u.burnD * 5 * (u.side === 0 && u.lane === 1 && g.fx.heat ? 1.3 : 1), null, 'dot'); }
        if (u.poison > 0) { u.poison--; if (g.stageTick % 5 === 0) hurt(g, u, u.poisonN * u.poisonD / 4, null, 'dot'); if (u.poison === 0) u.poisonN = 0; }
        if (u.dead) return;
        if (u.chill > 0) u.chill--; if (u.root > 0) u.root--; if (u.sauce > 0) u.sauce--; if (u.wet > 0) u.wet--; if (u.panic > 0) u.panic--; if (u.mark > 0) u.mark--;
        if (u.immune > 0) u.immune--; if (u.atkBT > 0) u.atkBT--; if (u.hasteT > 0) { u.hasteT--; if (!u.hasteT) u.speedB = 0; } if (u.tauntT > 0) u.tauntT--; if (u.curlT > 0) u.curlT--; if (u.lit > 0) u.lit--; if (u.veil > 0) u.veil--; if (u.blind > 0) u.blind--; if (u.anchor > 0) u.anchor--; if (u.cover > 0) u.cover--; if (u.hide > 0) u.hide--; if (u.ground > 0) u.ground--;
        if (u.fort) return;
        if (u.escort) return tickEscort(g, u);
        if (u.climb > 0) { if (--u.climb === CLIMB / 2) u.lane = u.toLane; if (u.climb === 0) u.lane = u.toLane; setIf(u, 'climb'); return; }
        if (u.kbLeft !== 0) { const s = u.kbLeft > 0 ? min(14, u.kbLeft) : max(-14, u.kbLeft); u.x += s; u.kbLeft -= s; if (abs(u.kbLeft) < 0.5) u.kbLeft = 0; clampX(g, u); setIf(u, 'hit'); return; }
        if (u.boss) { bossTick(g, u); if (u.stagger > 0) return; }
        if (u.stun > 0) { u.stun--; u.wind = 0; if (u.ramW) u.ramW = 0; setIf(u, 'stun'); return; }
        if (u.curlT > 0) return;
        if (u.still) return;
        if (u.fear > 0) { u.fear--; u.wind = 0; u.ramW = 0; if (u.root <= 0) { u.x -= u.dir * moveSpeed(g, u) * 1.3; clampX(g, u); } u.face = -u.dir; setIf(u, 'fear'); return; }
        if (u.dash > 0) return tickDash(g, u);
        if (u.home) { u.x -= u.dir * u.speed * 7; u.face = -u.dir; setIf(u, 'dash'); if ((u.x - u.home) * u.dir <= 0) { u.x = u.home; u.home = 0; } return; }
        traits(g, u);
        if (u.dead || u.climb > 0 || u.dash > 0 || u.ramW > 0 || u.kbLeft !== 0) return;
        if (u.boss && (u.cast > 0 || u.under || u.returning || u.vent > 0)) return;
        if (u.fuse > 0) { setIf(u, 'windup'); return; }
        if (u.tr.steal) return tickThief(g, u);
        if (u.tr.burrow && tickBurrow(g, u)) return;
        // ง้าง → ปล่อย
        if (u.wind > 0) {
            if (--u.wind > 0) return;
            const v = u.tgt === -1 ? null : byId(g, u.tgt);
            if (u.tgt === -1) hitBase(g, u);
            else if (v && !v.dead) release(g, u, v);
            return;
        }
        if (u.atkT > 0) u.atkT -= hasteOf(g, u);
        const retreat = u.side === 0 && g.order === 3 && !u.rear;
        if (retreat && u.x > g.cartX + 95) { u.tgt = 0; u.face = -1; walk(g, u, -1); return; }
        const v = u.tr.heist && u.side === 0 && u.x < 900 ? null : findTarget(g, u);
        if (v) {
            u.tgt = v.id; u.face = v.x >= u.x ? 1 : -1;
            if (u.tr.backstab && u.first && !v.boss && v.x > u.x) leap(g, u, v);
            else if (u.tr.lunge && u.first && abs(v.x - u.x) > 20) { u.x = v.x - 24 * u.dir; emit(g, { t: 'dashTo', id: u.id, x: u.x, lane: u.lane }); }
            if (u.tr.hurdle && !u.flag1 && !v.still) { u.flag1 = true; u.x += u.tr.hurdle.dist * u.dir; clampX(g, u); setAnim(u, 'skill', 8); emit(g, { t: 'hurdle', id: u.id, x: u.x, lane: u.lane }); return; }
            if (u.tr.fuse) { u.fuse = u.tr.fuse.delay; emit(g, { t: 'fuse', id: u.id, x: u.x, lane: u.lane, r: u.tr.fuse.radius, ticks: u.fuse }); return; }
            if (u.cargo) unload(g, u);
            if (u.atkT <= 0 && u.atk > 0) { u.wind = u.T.wind || 6; u.atkT = u.cd; setAnim(u, 'attack', u.wind + 6); } else if (u.animT >= u.animN) setIf(u, 'idle');
            return;
        }
        u.tgt = 0;
        // ฐาน
        const gx = goal(g, u), reach = u.range + 26;
        if (u.side === 0 && u.dir > 0 && FIELD - u.x <= reach) {
            if (u.cargo) unload(g, u);
            if (g.baseOpen && u.atkT <= 0) { u.tgt = -1; u.wind = u.T.wind || 6; u.atkT = u.cd; setAnim(u, 'attack', u.wind + 6); return; }
            if (g.baseOpen || FIELD - u.x < 60) { if (u.animT >= u.animN) setIf(u, 'idle'); return; }
        }
        if (u.side === 1 && abs(u.x - g.cartX) <= reach) {
            if (u.tr.fuse) { u.fuse = u.tr.fuse.delay; emit(g, { t: 'fuse', id: u.id, x: u.x, lane: u.lane, r: u.tr.fuse.radius, ticks: u.fuse }); return; }
            if (u.atkT <= 0) { u.tgt = -1; u.wind = u.T.wind || 6; u.atkT = u.cd; setAnim(u, 'attack', u.wind + 6); }
            return;
        }
        if (u.side === 0 && g.order === 2 && !u.rear && u.x >= g.rally[u.lane]) { if (u.animT >= u.animN) setIf(u, 'idle'); return; }
        if (retreat) { if (u.animT >= u.animN) setIf(u, 'idle'); return; }
        if ((gx - u.x) * u.dir <= 0) { setIf(u, 'idle'); return; }
        u.face = u.dir; walk(g, u, u.dir);
    }
    function setIf(u, a) { if (u.anim !== a) setAnim(u, a, 0); }
    function walk(g, u, dir) {
        if (u.root > 0) { setIf(u, 'idle'); return; }
        u.x += dir * moveSpeed(g, u); clampX(g, u);
        if (u.animT >= u.animN) setIf(u, 'walk');
    }
    function clampX(g, u) { const lo = u.side ? (u.dir > 0 ? 0 : g.cartX + 20) : (u.rear ? 10 : g.cartX + 16), hi = u.side ? (u.dir > 0 ? g.cartX - 20 : FOE_X) : (u.rear ? g.cartX - 14 : FIELD - 24); if (u.x < lo) u.x = lo; if (u.x > hi) u.x = hi; }
    function leap(g, u, front) { // แมว: ข้ามแนวหน้าไปหลังตัวที่มีค่าสุดในระยะกระโดด
        let w = null, s = -1;
        near(g, 1 - u.side, u.lane, u.x, u.tr.backstab.leap, function (z) { if (z.fort || z.hide > 0 || z.boss) return; const v = (z.bounty || 10) + (z.x - u.x) * 0.05; if (v > s) { s = v; w = z; } });
        w = w || front;
        if (w.fort) { return; }
        u.x = w.x + 24 * u.dir; clampX(g, u); u.tgt = w.id; u.face = -u.dir; u.hide = 6; u.atkT = 0; emit(g, { t: 'leap', id: u.id, x: u.x, lane: u.lane });
    }
    function tickDash(g, u) {
        const s = min(u.dash, u.dashV || u.speed * 3), x0 = u.x;
        u.x += s * u.dir; u.dash -= s; setIf(u, 'dash');
        const lo = min(x0, u.x) - 22, hi = max(x0, u.x) + 22, L = u.side ? g.A : g.B;
        for (let i = 0, n = L.length; i < n; i++) {
            const w = L[i];
            if (w.dead || w.ride || w.under || w.lane !== u.lane || w.x < lo || w.x > hi || u.dashHit[w.id]) continue;
            if (w.air && !u.boss) continue;
            u.dashHit[w.id] = 1;
            const mass = w.hp * (w.kbRes >= 0.5 ? 1.6 : 0.5) * (g.order === 2 && w.side === 0 ? 1.4 : 1);
            hurt(g, w, u.atk * u.dashMult * (u.side ? 1 : atkMult(g, u)), u, u.boss ? 'slam' : 'splash', u.el);
            if (!w.dead) { knock(g, w, u.dashKb, u); if (u.home) apply(g, w, 'stun', 30, 0, u); if (u.tr.horns) apply(g, w, 'stun', u.tr.horns.stun, 0, u); if (u.tr.plow) { apply(g, w, 'root', u.tr.plow.root, 0, u); apply(g, w, 'sauce', u.tr.plow.sauce, 0, u); } }
            if (w.fort || w.boss && !u.boss) { u.dash = 0; break; }
            if (u.boss && u.express) { u.mass += mass; if (u.mass > u.express.stop * g.pow) { u.dash = 0; addPoise(g, u, 80); emit(g, { t: 'trainStop', id: u.id, x: u.x, lane: u.lane }); } }
            else if (w.kbRes >= 0.8 && !w.boss) { u.dash = 0; break; }
        }
        if (u.tr.plow && g.stageTick % 4 === 0) addZone(g, 'mud', u.side, u.lane, u.x, 30, u.tr.plow.dur, 0);
        clampX(g, u);
        if (u.dash <= 0.01 || u.side === 0 && u.x >= FIELD - 40) {
            u.dash = 0; u.dashHit = null;
            if (u.boss && u.express) { if (u.x < g.cartX + 80) hitCart(g, g.cartMax * 0.1); u.express = null; u.returning = true; }
            if (u.side === 1 && !u.boss && u.x < g.cartX + 60) hitCart(g, u.atk * 2);
        }
    }
    function tickThief(g, u) {
        const p = u.tr.steal;
        if (u.atkT > 0) u.atkT--;
        if (!u.flag1) {
            if (u.x <= g.cartX + 34) {
                u.flag1 = true; const n = min(g.money, p.money); g.money -= n; u.money = n; g.stats.stolen += n; u.dir = 1; u.face = 1; u.speed *= 1.1;
                hitCart(g, u.atk); emit(g, { t: 'steal', id: u.id, n: Math.round(n), x: u.x, lane: u.lane }); return;
            }
            u.face = -1; walk(g, u, -1); return;
        }
        if (u.x >= FOE_X - 4) { u.dead = true; emit(g, { t: 'escape', id: u.id, n: Math.round(u.money), x: u.x, lane: u.lane }); return; }
        u.x += moveSpeed(g, u) * (u.root > 0 ? 0 : 1); setIf(u, 'walk');
    }
    function tickBurrow(g, u) {
        if (u.flag2) return false;
        if (!u.under) {
            let w = null; near(g, 0, u.lane, u.x, 80, function (z) { if (!z.air) w = z; });
            if (!w) return false;
            u.under = true; u.c1 = 0; setAnim(u, 'burrow', 0); emit(g, { t: 'burrow', id: u.id, x: u.x, lane: u.lane });
            return true;
        }
        u.x -= moveSpeed(g, u) * 1.2; u.c1++;
        let back = 1e9; for (let i = 0; i < g.A.length; i++) { const z = g.A[i]; if (!z.dead && !z.ride && z.lane === u.lane && !z.still && z.x < back) back = z.x; }
        if (u.x <= max(g.cartX + 40, back - 6) || u.c1 > 140) { u.under = false; u.flag2 = true; setAnim(u, 'skill', 8); emit(g, { t: 'emerge', id: u.id, x: u.x, lane: u.lane }); near(g, 0, u.lane, u.x, 55, function (z) { strike(g, u, z, 1.5, 'melee'); }); }
        return true;
    }
    function tickEscort(g, u) {
        let foeNear = false, pal = false;
        near(g, 1, 0, u.x, 130, function (z) { if (z.x > u.x - 20) foeNear = true; });
        near(g, 0, -1, u.x, 190, function (z) { if (z !== u && !z.still) pal = true; });
        u.moving = pal && !foeNear && u.stun <= 0;
        if (u.stun > 0) u.stun--;
        if (u.moving) { u.x += u.speed * (g.order === 1 ? 1.3 : 1); setIf(u, 'walk'); } else setIf(u, 'idle');
        if (u.x >= FIELD - 90) finish(g, 'win', 'escort');
    }
    function wall(g, c, x, pct) { const w = spawn(g, { T: D.MINIONS.wall, type: 'wall', side: 0, lane: c.lane, x: x, hp: c.maxHp * pct, atk: 0, tr: {} }); w.life = c.tr.barricade.dur; }
    function unload(g, c) {
        const L = c.cargo; c.cargo = null; if (!L) return;
        if (c.tr.barricade && !c.dead) wall(g, c, c.x + 30 * c.dir, 0.5);
        L.forEach(function (id, i) {
            const w = byId(g, id); if (!w || w.dead) return;
            w.ride = 0; w.x = c.x - 8 - i * 12; w.px = w.x; w.lane = w.toLane = c.lane; w.stun = 0;
            const p = c.tr.cargo; if (p) { w.shield = max(w.shield, w.maxHp * p.shield); w.atkB = max(w.atkBT > 0 ? w.atkB : 0, p.atk); w.atkBT = p.dur; }
        });
        emit(g, { t: 'unload', id: c.id, x: c.x, lane: c.lane, n: L.length });
    }
    function hitBase(g, u) {
        if (u.side) {
            hitCart(g, u.atk * atkMult(g, u) * u.T.siege);
            return;
        }
        u.n++;
        if (!g.baseOpen) return;
        let d = u.atk * atkMult(g, u) * (u.T.siege || 1);
        if (u.tr.ram) d *= u.tr.ram.mult;
        if (u.tr.heist) bounty(g, u.tr.heist.money, u);
        damageBase(g, d, u);
    }
    function damageBase(g, d, u) {
        g.base -= d; stat(g, u, 'dmg', d);
        emit(g, { t: 'base', n: Math.round(d), left: max(0, g.base), id: u ? u.id : 0 });
        const th = g.stage.surges || [];
        while (g.baseStage < th.length && g.base <= g.baseMax * th[g.baseStage].at) {
            const s = th[g.baseStage++];
            emit(g, { t: 'surgeWave', n: g.baseStage });
            near(g, 0, -1, FIELD, 260, function (w) { knock(g, w, 170, null); });
            s.spawns.forEach(function (x) { g.waiting.push({ at: g.stageTick + x.at, type: x.type, lane: x.lane, k: 1, code: true }); });
        }
    }

    // ---------- กระสุนรถเข็น ----------
    function decodeFire(arg) { const back = arg >= BACKFIRE; if (back) arg -= BACKFIRE; return { angle: floor(arg / 1000), power: arg % 1000, back: back }; }
    function encodeFire(angle, power, back) { return angle * 1000 + power + (back ? BACKFIRE : 0); }
    /** เดินกระสุนทีละ tick จนตก → { x, lane, n, pts? } (ใช้ทั้งเส้นเล็งใน UI และ AI) */
    function trace(g, angle, power, back, pts) {
        const s = { x: g.cartX + AIM.muzzleX * (back ? -1 : 1), y: AIM.muzzleY, vx: 0, vy: 0 };
        launch(s, angle, power, back);
        for (let n = 1; n < 200; n++) { const px = s.x; const lane = flyShell(g, s); if (pts) pts.push({ x: s.x, y: max(0, s.y) }); if (lane >= 0 || lane === -2) return { x: s.x, lane: lane, n: n, px: px }; }
        return { x: s.x, lane: -2, n: 200 };
    }
    function launch(s, angle, power, back) { const i = (angle - AIM.min) / AIM.step, v = power * AIM.speed; s.vx = v * AIM.cos[i] / 10000 * (back ? -1 : 1); s.vy = v * AIM.sin[i] / 10000; }
    function flyShell(g, s) { // -1 ยังบิน, 0/1 ตกเลนไหน, -2 ออกนอกสนาม
        const y0 = s.y;
        s.vy -= AIM.gravity; s.vx += g.fx.wind * 0.22; s.x += s.vx; s.y += s.vy;
        if (g.lanes > 1 && y0 > ROOF_Y && s.y <= ROOF_Y && s.x >= ROOF_X0 && s.x <= ROOF_X1) { s.y = ROOF_Y; return 1; }
        if (s.y <= 0) { s.y = 0; return s.x >= -20 && s.x <= FIELD + 40 ? 0 : -2; }
        return s.x < -60 || s.x > FIELD + 120 ? -2 : -1;
    }
    /** หามุม/แรงที่ยิงลงจุด x ของเลน (null = ยิงไม่ถึง) */
    function solveAim(g, lane, x, back) {
        const list = lane === 1 ? [46, 52, 58, 64, 70, 76] : g.lanes > 1 ? [14, 18, 22, 26, 10, 30, 34] : [24, 36, 16, 46];
        let best = null;
        for (let i = 0; i < list.length; i++) {
            let lo = AIM.powMin, hi = AIM.powMax;
            for (let k = 0; k < 7 && lo < hi; k++) { const mid = (lo + hi) >> 1, r = trace(g, list[i], mid, back, null); const short = back ? r.x > x : r.x < x; if (lane === 1 && r.lane === 0 && !back && r.x < x + 200) lo = mid + 1; else if (short) lo = mid + 1; else hi = mid; }
            for (let p = max(AIM.powMin, lo - 1); p <= min(AIM.powMax, lo); p++) { const r = trace(g, list[i], p, back, null); const err = abs(r.x - x); if (r.lane === lane && err < 26 && (!best || err < best.err - 6)) best = { angle: list[i], power: p, err: err, n: r.n, x: r.x }; }
            if (best && best.err < 12) break;
        }
        return best;
    }
    function stepShells(g) {
        const L = g.shells; let k = 0;
        for (let i = 0; i < L.length; i++) {
            const s = L[i]; s.px = s.x; s.py = s.y;
            let lane = flyShell(g, s);
            for (let j = 0; j < g.stalls.length; j++) if (s.y < 70 && s.vy < 0 && abs(s.x - g.stalls[j].x) < 34) { emit(g, { t: 'blocked', x: s.x, lane: 0 }); lane = -2; }
            if (lane === -1) { L[k++] = s; continue; }
            if (lane >= 0) splat(g, lane, s.x, 1, true, g.dishes[s.slot]);
        }
        L.length = k;
    }
    function splat(g, lane, x, pow, cannon, from) { // from = จานที่ยิงออกไป (สลับจานกลางอากาศไม่เปลี่ยนลูกที่ลอยอยู่)
        const d = from ? from.dish : g.dish, rank = (from ? from.lv : g.dishLv) - 1, lv = 1 + rank * 0.12, r = d.radius * (cannon ? g.m.shellRadius : 0.8) * (1 + rank * 0.04);
        const dmg = d.dmg * g.pow * lv * pow * (cannon ? g.m.shell * (1 + g.parts.pan * D.PARTS.pan.step) : 1);
        const src = { id: 0, atk: d.dmg * g.pow * lv * pow, side: 0, dead: false, tr: {}, x: x, card: null };
        let n = 0;
        emit(g, { t: 'splat', dish: d.id, x: x, lane: lane, r: r, cannon: Boolean(cannon) });
        near(g, 1, lane, x, r, function (v) {
            n++; hurt(g, v, dmg * (n > 4 ? 0.6 : 1), src, 'shell', d.el); v.lit = 80;
            if (v.dead) return;
            if (v.boss) addPoise(g, v, (v.guard > 0 && cannon ? D.GUARD.shell : 7) * pow);
            if (d.kb) knock(g, v, d.kb * pow, src);
            if (cannon && g.syn.canal >= 4 && d.status !== 'burn') apply(g, v, 'wet', 120, 0, src);
            apply(g, v, d.status, Math.round(d.dur * lv * (pow < 1 ? 0.6 : 1)), d.status === 'burn' ? dmg * 0.27 : 0, src);
        });
        if (cannon) { g.stats.shellHits += n; if (x > FIELD - 150) hushRoar(g); if (g.tw.dark && !g.off.flare) addZone(g, 'flare', 0, lane, x, DARK.r, DARK.time, 0); if (g.wires && !g.wires.cool && lane === 1 && x >= g.wires.x0 - 20 && x <= g.wires.x1 + 20 && !g.off.wireshot) zap(g, true); }
    }

    // ---------- ลูกเล่นของด่าน ----------
    function stepTwists(g) {
        const tw = g.tw, T = g.stageTick, proof = g.m.envproof;
        if (tw.rain && T % 20 === 0) { for (let i = 0; i < g.units.length; i++) { const u = g.units[i]; if (!u.dead && !u.boss && !u.fort && u.burn <= 0 && (u.side || !proof)) { if (u.chill > 0) apply(g, u, 'wet', 30, 0, null); else u.wet = max(u.wet, 30); } } }
        if (tw.tide) {
            const c = tw.tide.every * HZ, p = (T + floor(c * 0.35)) % c;
            g.fx.floodWarn = p >= c - 60 ? c - p : 0;
            if (p === c - 60) emit(g, { t: 'warn', kind: 'tide', ticks: 60 });
            if (p === 0 && T > 10) { g.fx.flood = tw.tide.dur * HZ; emit(g, { t: 'flood', on: true }); }
        }
        if (g.fx.flood > 0) {
            g.fx.flood--; const foul = g.fx.foul > 0; if (foul) g.fx.foul--; // น้ำของพญาเลน: ทำร้ายแต่ฝั่งเรา และดูดเข้าหาตัวมัน
            for (let i = 0; i < g.units.length; i++) { const u = g.units[i]; if (u.dead || u.ride || u.lane || u.air || u.fort || u.escort || u.boss || u.climb || u.T.clan === 'canal' || u.T.family === 'drain' || u.side === 0 && proof || u.side && foul) continue; if (u.kbRes < 1) { if (!foul) u.x -= u.dir * 3.4; else { const b = g.B.find(function (w) { return w.boss && w.type === 'mud' && !w.dead; }); if (b && u.x < b.x - 30) u.x = min(b.x - 30, u.x + (g.order === 2 ? 0.4 : 2.6)); } clampX(g, u); } if (T % 10 === 0) { u.wet = max(u.wet, 30); hurt(g, u, u.maxHp * (foul ? 0.05 : 0.03), null, 'env'); } }
            if (!g.fx.flood) emit(g, { t: 'flood', on: false });
        }
        if (tw.train) {
            const c = tw.train.every * HZ, p = (T + floor(c * 0.4)) % c, warn = 70;
            g.train = { x0: tw.train.x - 46, x1: tw.train.x + 46, warn: p >= c - warn ? c - p : 0, pass: p < 24 && T > c * 0.5 ? 24 - p : 0 };
            if (p === c - warn) emit(g, { t: 'warn', kind: 'train', ticks: warn });
            if (p < 24 && T > c * 0.5) {
                if (p === 0) emit(g, { t: 'train', x: tw.train.x });
                for (let i = 0; i < g.units.length; i++) { const u = g.units[i]; if (u.dead || u.ride || u.lane || u.air && u.ground <= 0 || u.fort || u.climb || u.under || u.x < g.train.x0 || u.x > g.train.x1 || u.trainT === c * floor(T / c)) continue; if (u.side === 0 && proof) continue; u.trainT = c * floor(T / c); hurt(g, u, u.boss ? u.maxHp * 0.06 : u.maxHp * 0.75, null, 'train'); if (!u.dead) knock(g, u, 120, null); }
            }
        }
        if (tw.outpost && T % (5 * HZ) === 0) for (let i = 0; i < g.B.length; i++) { const f = g.B[i]; if (f.fort && !f.dead) { emit(g, { t: 'fortShield', id: f.id, x: f.x, lane: f.lane, r: 260 }); near(g, 1, -1, f.x, 260, function (w) { if (!w.fort && !w.boss) w.shield = max(w.shield, w.maxHp * 0.35); }); } }
        if (tw.wires) {
            const w = tw.wires, W = g.wires || (g.wires = { x0: w.x0, x1: w.x1, cool: 0, max: WIRE.cool }), c = w.every * HZ, p = c - T % c;
            if (W.cool > 0 && --W.cool === 0) emit(g, { t: 'wireReady', x0: w.x0, x1: w.x1 });
            g.wire = p <= WIRE.warn && !W.cool ? { x0: w.x0, x1: w.x1, warn: p } : null;
            if (g.wire && p === WIRE.warn) emit(g, { t: 'warn', kind: 'wires', ticks: p });
            if (g.wire && p === 1) zap(g, false);
        }
        if (tw.heat && T % 20 === 0) for (let i = 0; i < g.units.length; i++) { const u = g.units[i]; if (!u.dead && !u.ride && u.lane === 1 && u.side === 0 && !u.still && u.wet <= 0 && !proof) hurt(g, u, u.maxHp * 0.022, null, 'env'); }
        if (tw.wind) {
            const c = WIND.every, p = T % c, n = floor(T / c);
            if (p === c - WIND.warn) { g.fx.windNext = windOf(g, n + 1); emit(g, { t: 'warn', kind: 'wind', ticks: WIND.warn, v: g.fx.windNext }); }
            g.fx.windIn = p >= c - WIND.warn ? c - p : 0;
            if (p === 1) {
                g.fx.wind = windOf(g, n); g.fx.windNext = 0;
                if (T > 1) for (let i = 0; i < g.units.length; i++) gust(g, g.units[i]);
                emit(g, { t: 'wind', v: g.fx.wind });
            }
        }
        for (let i = 0; i < g.stalls.length; i++) { const s = g.stalls[i]; s.px = s.x; s.x += s.dir * 1.6; if (s.x > s.x1) s.dir = -1; if (s.x < s.x0) s.dir = 1; }
        if (g.shrine) {
            const s = g.shrine; let a = 0, b = 0;
            near(g, 0, s.lane, s.x, s.r, function (u) { if (!u.still) a++; }); near(g, 1, s.lane, s.x, s.r, function () { b++; });
            if (a && !b) s.v = min(40, s.v + 1); else if (b && !a) s.v = max(-40, s.v - 1);
            const o = s.v >= 40 ? 1 : s.v <= -40 ? -1 : s.owner * s.v > 0 ? s.owner : 0;
            if (o !== s.owner) { s.owner = o; emit(g, { t: 'shrine', owner: o }); }
            if (s.owner === -1 && T % 20 === 0) near(g, 1, -1, FIELD / 2, FIELD, function (u) { if (!u.fort) heal(g, u, u.maxHp * 0.025, null); });
        }
        if (tw.escalator) {
            const c = tw.escalator.every * HZ, p = T % c; g.esc = { x: tw.escalator.x, r: 75, warn: p >= c - 30 ? c - p : 0 };
            if (p === 0 && T) { emit(g, { t: 'escalator', x: tw.escalator.x }); for (let i = 0; i < g.units.length; i++) { const u = g.units[i]; if (!u.dead && !u.ride && !u.fort && !u.still && !u.boss && !u.escort && !u.climb && abs(u.x - tw.escalator.x) < 75 && !(u.side === 0 && u.T.lanes === 's')) { u.toLane = 1 - u.lane; u.climb = CLIMB; g.stats.climbs++; } } }
        }
        if (tw.sale && T % (9 * HZ) === 0) { const n = g.deck.length, r = { a: hashString(g.seed + 's' + g.floor + T) }, a = floor(rnd(r) * n); let b = floor(rnd(r) * (n - 1)); if (b >= a) b++; g.sale = { cheap: a, dear: b }; emit(g, { t: 'sale', cheap: a, dear: b }); }
        if (tw.dawnrush && T % 20 === 0 && g.base > 0) g.base = min(g.baseMax, g.base + g.baseMax * 0.006);
    }
    const WIND = { every: 11 * HZ, warn: 60, push: 160, hurt: 0.3, stun: 36, speed: 0.4, range: 0.3 }, WIRE = { warn: 44, cool: 6 * HZ, foe: 0.7, all: 0.32 };
    function windOf(g, n) { const r = { a: hashString(g.seed + 'w' + g.floor + n) }; return (rnd(r) < 0.6 ? -1 : 1) * (0.5 + 0.25 * floor(rnd(r) * 3)) * (g.tw.wind.k || 1); }
    /**
     * ลมกระโชก: ฝั่งที่เดินสวนลมโดน (ลมลบ = เรา, ลมบวก = ผี) · บนหลังคาปลิวตกถนน เจ็บและมึน · ตัวบินกับตัวบนถนนเซถอย เจ็บน้อยกว่า
     * ตัวหนักไม่ปลิว · ฝั่งเราสั่งตั้งรับไว้ = เกาะแน่นทั้งทีม
     */
    function gust(g, u) {
        const f = abs(g.fx.wind) * (u.lane || u.air ? 1 : 0.6);
        if (u.dead || u.ride || u.fort || u.still || u.boss || u.escort || u.climb || u.under || u.kbRes >= 0.8 || g.fx.wind * u.dir > 0) return;
        if (u.side === 0 && (g.m.envproof || g.order === 2 && !g.off.brace)) { emit(g, { t: 'brace', id: u.id, x: u.x, lane: u.lane }); return; }
        const fall = u.lane === 1 && !u.air;
        emit(g, { t: 'blown', id: u.id, x: u.x, lane: u.lane, side: u.side, fall: fall });
        g.stats[u.side ? 'blownFoes' : 'blownOurs']++;
        if (fall) { u.toLane = 0; u.climb = CLIMB; } else u.kbLeft = -u.dir * f * WIND.push;
        u.ramW = u.dash = u.wind = 0;
        hurt(g, u, u.maxHp * WIND.hurt * f, null, 'env'); if (!u.dead) u.stun = max(u.stun, WIND.stun);
    }
    /** สายไฟช็อตหลังคาช่วงนั้น · ยิงรถเข็นใส่ = ช็อตทันที ผีโดนหนักกว่า แล้วสายดับไปพักหนึ่ง */
    function zap(g, shot) {
        const w = g.tw.wires, proof = g.m.envproof;
        emit(g, { t: 'zap', x0: w.x0, x1: w.x1, shot: shot }); if (shot) { g.wires.cool = WIRE.cool; g.wire = null; g.stats.zaps++; }
        for (let i = 0; i < g.units.length; i++) { const u = g.units[i]; if (u.dead || u.ride || u.lane !== 1 || u.x < w.x0 || u.x > w.x1 || u.side === 0 && proof) continue; hurt(g, u, u.maxHp * (u.boss ? shot ? 0.04 : 0.02 : u.wet > 0 ? 0.6 : shot && u.side ? WIRE.foe : WIRE.all), null, 'env'); if (!u.dead) apply(g, u, 'stun', 30, 0, { atk: 20 * g.pow, tr: {}, side: 0, id: 0 }); }
    }
    function lightAt(g, x, lane) { if (x < g.cartX + 180) return true; for (let i = 0; i < g.zones.length; i++) { const z = g.zones[i]; if (z.kind === 'flare' && z.lane === lane && abs(z.x - x) < z.r) return true; } return false; }

    function stepWaves(g) {
        const st = g.stage, T = g.stageTick;
        while (g.spawnI < g.spawns.length && g.spawns[g.spawnI].at <= T) { const s = g.spawns[g.spawnI++]; g.waiting.push({ at: T, type: s.type, lane: s.lane, k: 1, code: true }); }
        const lp = st.loop;
        if (lp && T >= lp.from && (T - lp.from) % lp.every === 0) { const n = g.loopN++; lp.spawns.forEach(function (s) { g.waiting.push({ at: T + s.at, type: s.type, lane: s.lane, k: 1 + n * (lp.grow === undefined ? 0.07 : lp.grow), code: true }); }); }
        if (g.waiting.length && !g.frozen) {
            const W = g.waiting; let k = 0, room = MAX_FOES - g.B.length;
            for (let i = 0; i < W.length; i++) {
                const w = W[i], boss = D.BOSSES[w.type];
                if (w.at > T || room <= 0 && !boss) { W[k++] = w; continue; }
                room--;
                let lane = w.lane, rear = false;
                if (w.code) { if (lane === 'b') { rear = true; lane = 0; } else lane = pickLane(g, lane); }
                if (g.fx.flood > 0 && !rear && lane === 0 && g.lanes > 1 && D.ENEMIES[w.type] && D.ENEMIES[w.type].family !== 'drain') lane = 1;
                let x = w.x;
                if (x === undefined && !rear && lane === 0 && !boss) for (let j = 0; j < g.B.length; j++) if (g.B[j].fort && !g.B[j].dead && g.B[j].lane === 0) x = x === undefined ? g.B[j].x + 10 : min(x, g.B[j].x + 10);
                const u = foe(g, w.type, lane, { x: x, rear: rear, k: w.k, ka: 1 + ((w.k || 1) - 1) * 0.5, elite: w.elite });
                if (w.pay) u.bounty *= w.pay; // ลูกน้องที่บอสเรียก ไม่ใช่แหล่งเงิน
            }
            W.length = k;
        }
        if (g.rage >= D.RAGE_MAX && !g.off.rage) {
            g.rage -= D.RAGE_MAX; g.stats.avengers++;
            const u = foe(g, 'brute', pickLane(g, 'w'), { elite: true, k: 2.3 * g.m.avenger, ka: 1.6 }); u.speed *= 1.6; u.shield = u.maxHp * 0.25;
            emit(g, { t: 'avenger', id: u.id, lane: u.lane });
        }
    }

    // ---------- หนึ่ง tick ----------
    function step(g) {
        if (g.over || g.offer) return false;
        g.inStep = true; g.events = g.queued; g.queued = [];
        g.tick++; g.stageTick++;
        if (!g.newProj) g.newProj = [];
        const m = g.m, w = D.WALLET;
        let n = 0, fl = 0, inc = 0;
        for (let i = 0; i < g.A.length; i++) { const u = g.A[i]; if (!u.still && !u.escort) n++; if (u.air) fl++; if (u.tr.barista && !u.dead && !u.ride) inc += u.tr.barista.income; }
        g.fieldN = n; g.fliers = fl; if (n > g.stats.maxField) g.stats.maxField = n;
        if (g.frogRain > 0) g.frogRain--;
        g.cap = capOf(g);
        g.income = g.tw.noincome ? 0 : (w.income[g.wallet] * (1 + g.parts.sign * D.PARTS.sign.step) * (g.stage.incomeK || 1) + inc) * m.income + (g.shrine && g.shrine.owner === 1 ? 9 : 0);
        if (g.money < g.cap) g.money = min(g.cap, g.money + g.income / HZ);
        if (g.shots < g.shotMax) { if (++g.shotT >= shotReload(g)) { g.shotT = 0; g.shots++; emit(g, { t: 'ready', what: 'shot' }); } }
        stepGun(g);
        if (g.abilityT > 0 && --g.abilityT === 0) emit(g, { t: 'ready', what: 'ability' });
        if (g.orderT > 0) g.orderT--;
        if (g.threadT > 0) g.threadT--;
        for (let i = 0; i < g.deck.length; i++) if (g.deck[i].cd > 0) g.deck[i].cd--;
        if (g.tools.cast) for (let i = 0; i < g.deck.length; i++) { const c = g.deck[i]; if (c.charge < 100 && g.A.some(function (u) { return u.card === c.id && !u.dead && u.tgt; })) charge(g, c.id, D.CAST_RATE.fight); }
        if (g.surge && g.stageTick >= g.surge.until) g.surge = null;
        if (g.lock && g.stageTick >= g.lock.until) g.lock = null;
        for (let i = 0; i < g.units.length; i++) g.units[i].px = g.units[i].x;
        stepTwists(g);
        stepWaves(g);
        stepRoar(g);
        if (g.order === 3 || g.order === 2 && m.holdHeal || g.syn.canal >= 4) for (let i = 0; i < g.A.length; i++) { const u = g.A[i]; if (u.dead || u.still || u.escort) continue; if (g.order === 3 && u.x < g.cartX + 160) heal(g, u, u.maxHp * D.ORDER.retreat.heal, null); if (g.order === 2 && m.holdHeal) heal(g, u, u.maxHp * m.holdHeal, null); if (g.syn.canal >= 4 && u.T.clan === 'canal') heal(g, u, u.maxHp * 0.0009, null); }
        if (g.fx.dark && g.stageTick % 4 === 0) for (let i = 0; i < g.B.length; i++) if (g.B[i].burn > 0 || lightAt(g, g.B[i].x, g.B[i].lane)) g.B[i].lit = max(g.B[i].lit, 5);
        stepSteam(g);
        if (g.frozen) { for (let i = 0; i < g.A.length; i++) tickUnit(g, g.A[i]); }
        else for (let i = 0; i < g.units.length; i++) { const u = g.units[i]; if (!u.dead) tickUnit(g, u); }
        stepTeles(g);
        stepProjectiles(g);
        stepShells(g);
        stepZones(g);
        sweepDead(g);
        g.inStep = false;
        if (g.stats.stolen < 0) g.stats.stolen = 0;
        if (!g.over) check(g);
        midOffer(g);
        return true;
    }
    function stepZones(g) {
        const Z = g.zones; let k = 0;
        for (let i = 0; i < Z.length; i++) {
            const z = Z[i]; let gone = --z.t <= 0;
            if (z.kind === 'fruit') near(g, z.side, z.lane, z.x, 26, function (u) { if (!gone && !u.still && u.hp < u.maxHp * 0.92) { gone = true; heal(g, u, z.power, null); emit(g, { t: 'pickup', id: u.id, x: z.x, lane: z.lane }); } });
            else if (z.kind === 'ooze' && g.stageTick % 10 === 0) near(g, 1, z.lane, z.x, z.r, function (u) { heal(g, u, u.maxHp * z.power, null); });
            if (!gone) Z[k++] = z;
        }
        Z.length = k;
    }
    function sweepDead(g) {
        for (let i = 0; i < g.A.length; i++) { const c = g.A[i]; if (c.cargo && !c.dead) for (let j = 0; j < c.cargo.length; j++) { const w = byId(g, c.cargo[j]); if (w) { w.x = c.x - 6 - j * 8; w.lane = w.toLane = c.lane; } } }
        const alive = function (u) { return !u.dead; };
        let dead = false;
        for (let i = 0; i < g.units.length; i++) if (g.units[i].dead) { dead = true; break; }
        if (!dead) return;
        g.units = g.units.filter(alive); g.A = g.A.filter(alive); g.B = g.B.filter(alive);
    }
    function check(g) {
        const st = g.stage;
        if (g.cart <= 0) return finish(g, 'lose', 'cart');
        if (g.tw.escort && g.escort && g.escort.dead) return finish(g, 'lose', 'escort');
        const bossStage = st.spawns.some(function (s) { return D.BOSSES[s.type]; });
        if (bossStage ? g.bossesLeft <= 0 : g.baseOpen && g.base <= 0) return finish(g, 'win', bossStage ? 'boss' : 'base');
        if (g.stageTick >= st.time * HZ) return finish(g, g.tw.survive ? 'win' : 'lose', g.tw.survive ? 'dawn' : 'time');
        if (g.tick >= MAX_TICKS[g.mode]) return finish(g, 'lose', 'limit', true);
    }
    function finish(g, result, reason, force) {
        if (g.over || g.offer) return;
        if (!force && result === 'win' && g.mode === 'tower') {
            g.floorsWon = g.floor; emit(g, { t: 'floor', n: g.floor });
            if (g.floor < S.TOWER_MAX) { g.offer = rollRelics(g); return; }
        }
        if (!force && g.mode === 'daily' && result === 'win') {
            g.floorsWon = g.floor; g.roundScore += roundPoints(g, true);
            if (g.floor < S.DAILY_ROUNDS) { emit(g, { t: 'floor', n: g.floor }); g.cart = min(g.cartMax, g.cart + g.cartMax * 0.2); startStage(g, S.dailyRound(g.seed, g.floor + 1, hashString)); return; }
        } else if (g.mode === 'daily') g.roundScore += roundPoints(g, false);
        g.over = result; g.overReason = reason;
        emit(g, { t: 'over', result: result, reason: reason });
    }
    function progress(g) { // คืบหน้าของด่าน 0..1
        if (g.tw.survive) return min(1, g.stageTick / (g.stage.time * HZ));
        if (g.tw.escort && g.escort) return min(1, max(0, g.escort.x / (FIELD - 90)));
        let total = 0, left = 0;
        g.stage.spawns.forEach(function (s) { if (D.BOSSES[s.type]) total++; });
        if (total) { left = g.bossesLeft; g.B.forEach(function (u) { if (u.boss) left -= 1 - u.hp / u.maxHp; }); return 1 - left / total; }
        return 1 - max(0, g.base) / g.baseMax;
    }
    function roundPoints(g, win) {
        const sec = g.stageTick / HZ;
        return win ? Math.round(1000 * g.floor + 500 * max(0, g.cart) / g.cartMax + max(0, 900 - sec * 4) + min(300, g.stats.combos * 2)) : Math.round(600 * g.floor * progress(g));
    }
    /** ของขลังกลางศึก: คืบหน้าครบ 1/3 และ 2/3 ของด่าน (ประตู = เลือดประตู, บอส = เลือดบอสรวม, อยู่รอด = เวลา, พาข้าม = ระยะทาง) */
    function midOffer(g) {
        if (g.picks >= 2 || !g.tools.pick || g.over || g.offer || g.off.pick || g.stage.kit || g.mode !== 'campaign' && g.mode !== 'hard') return;
        if (progress(g) < (g.picks + 1) / 3 && g.stageTick < D.PICK_LATEST[g.picks] * HZ) return;
        g.picks++; g.offer = rollRelics(g); emit(g, { t: 'offer', n: g.picks });
    }
    /** สถานะที่สำรับนี้ทำได้ (ตัวละคร + จาน) */
    function deckStatuses(g) {
        const out = {}; g.dishes.forEach(function (d) { out[d.dish.status] = 1; if (d.dish.kb) out.kb = 1; });
        Object.keys(D.STATUS_FROM).forEach(function (k) { if (g.deck.some(function (c) { return D.STATUS_FROM[k].indexOf(c.id) >= 0; })) out[k] = 1; });
        return out;
    }
    /** 0 = ไม่มีประโยชน์กับสำรับ/ด่านนี้, 1 = ใช้ได้, 2 = เข้ากับสำรับเป็นพิเศษ */
    function relicFit(g, id) {
        const has = deckStatuses(g), fx = D.RELICS[id].fx, tw = g.tw, el = fx.spicyAtk ? 'spicy' : fx.sweetHp ? 'sweet' : fx.sourHaste ? 'sour' : null;
        if (el) { const n = g.deck.filter(function (c) { return c.T.el === el; }).length; return n < 2 ? 0 : n > 2 ? 2 : 1; }
        if (fx.burn) return has.burn ? 2 : 0;
        if (fx.vsChill) return has.chill ? 2 : 0;
        if (fx.kbDmg) return has.kb ? 2 : 0;
        if (fx.combo || fx.comboBolt) return Object.keys(D.COMBOS).some(function (k) { const x = D.COMBOS[k].mix; return has[x[0]] && has[x[1]]; }) ? 2 : 0;
        if (fx.roofAtk || fx.streetTaken) return g.lanes > 1 ? 1 : 0;
        if (fx.envproof) return tw.rain || tw.tide || tw.train || tw.wires || tw.heat ? 2 : 0;
        if (fx.income && tw.noincome) return 0;
        if (fx.repair && (g.cart > g.cartMax * 0.7 || g.m.noRepair)) return 0;
        return 1;
    }
    /** ผลที่ปกติคิดตอนลงสนาม/เริ่มด่าน ให้กับของที่อยู่ในศึกแล้ว */
    function applyNow(g, id) {
        if (g.off[id]) return;
        const fx = D.RELICS[id].fx;
        g.kAtk = (1 + (g.stage.k - 1) * 0.8) * g.m.foeAtk;
        if (fx.floorMoney) g.money += fx.floorMoney;
        if (fx.repair && !g.m.noRepair) g.cart = min(g.cartMax, g.cart + g.cartMax * fx.repair);
        if (fx.abilityCd) { g.abilityMax = Math.round(g.abilityMax * fx.abilityCd); g.abilityT = floor(g.abilityT * fx.abilityCd); }
        g.A.forEach(function (u) {
            if (u.dead || !u.card) return;
            const k = (fx.hp || 1) * (fx.sweetHp && u.T.el === 'sweet' ? fx.sweetHp : 1);
            u.maxHp *= k; u.hp *= k;
            if (fx.startShield) u.shield = max(u.shield, u.maxHp * fx.startShield);
        });
    }
    function rollRelics(g) {
        const mid = g.mode === 'campaign' || g.mode === 'hard', pool = D.RELIC_IDS.filter(function (id) { return g.relics.indexOf(id) < 0 && (!mid || relicFit(g, id) > 0); }), out = [];
        if (mid) { // ใบแรกเข้ากับสำรับเสมอ ถ้ามี
            const best = pool.filter(function (id) { return relicFit(g, id) === 2; });
            if (best.length) { const id = best[floor(rnd(g.rb) * best.length)]; out.push(id); pool.splice(pool.indexOf(id), 1); }
        }
        while (out.length < 3 && pool.length) { const i = floor(rnd(g.rb) * pool.length), id = pool[i]; if (D.RELICS[id].tier === 2 && g.floor < 4 && rnd(g.rb) < 0.6) continue; out.push(id); pool.splice(i, 1); }
        return out;
    }

    // ---------- การกระทำของผู้เล่น ----------
    /** tick ต่อกระสุน 1 นัด รวมอะไหล่กับของขลังแล้ว (UI ใช้ตัวนี้บอกเวลาที่เหลือ) */
    function shotReload(g) { return D.SHOT.reload * g.cartLv.reload * g.m.reload * (1 - g.parts.barrel * D.PARTS.barrel.step); }
    /** เวลาที่เหลือของทุกปุ่ม · left = วินาที (ที่ความเร็ว x1), frac = พร้อมแล้วกี่ส่วน 0..1, ready = กดได้ */
    function cooldowns(g) {
        const of = function (ticks, total) { const t = max(0, ticks); return { left: t / HZ, frac: total > 0 ? min(1, max(0, 1 - t / total)) : 1, ready: t <= 0 }; };
        const rl = shotReload(g), full = g.shots >= g.shotMax, shot = of(full ? 0 : Math.ceil(rl - g.shotT), rl);
        shot.count = g.shots; shot.max = g.shotMax; shot.full = full; shot.ready = g.shots > 0; // left/frac = นัดถัดไป
        return { shot: shot, ability: of(g.abilityT, g.abilityMax), order: of(g.orderT, D.ORDER_CD * g.m.orderCd), cards: g.deck.map(function (c, i) { const o = of(c.cd, c.cdMax); o.cast = castInfo(g, i); return o; }) };
    }
    function cost(g, i) {
        const c = g.deck[i]; let p = c.T.cost * g.m.cost * (g.stage.costK || 1);
        if (g.sale) { if (g.sale.cheap === i) p *= 0.5; else if (g.sale.dear === i) p *= 1.5; }
        if (g.surge && g.surge.card === i) p *= g.surge.mult;
        return Math.round(p);
    }
    function canDeploy(g, i, lane) {
        const c = g.deck[i];
        if (!c || c.cd > 0 || g.money < cost(g, i)) return false;
        if (lane === REAR ? !g.tw.twoside : lane !== 0 && !(lane === 1 && g.lanes > 1)) return false;
        if (lane === 1 && c.T.lanes === 's') return false;
        if (g.lock && g.lock.lane === (lane === REAR ? 0 : lane)) return false;
        let n = 0; for (let k = 0; k < g.A.length; k++) if (!g.A[k].still && !g.A[k].escort) n++;
        return n < MAX_OURS;
    }
    function deploy(g, i, lane) {
        if (!canDeploy(g, i, lane)) return false;
        const c = g.deck[i], price = cost(g, i), rear = lane === REAR, ln = rear ? 0 : lane;
        g.money -= price; g.stats.spent += price; g.stats.deployed++; c.used++;
        c.cdMax = c.cd = Math.round(c.T.cool * HZ * g.m.cool);
        const s = g.stats.byUnit[c.id] || (g.stats.byUnit[c.id] = { n: 0, dmg: 0, heal: 0 }); s.n++;
        const made = [];
        if (c.tr.mimic) {
            const t = c.tr; let base = g.lastDeployed && g.lastDeployed.T.id !== 'mynah' ? g.lastDeployed : null, strong = null;
            if (t.parrot) for (let k = 0; k < g.B.length; k++) { const e = g.B[k]; if (!e.dead && !e.boss && !e.fort && D.ENEMIES[e.type] && !e.copy && ['thief', 'bomber', 'mirror', 'moth', 'runner', 'shade'].indexOf(e.type) < 0 && (!strong || e.maxHp > strong.maxHp)) strong = e; }
            if (strong && (!base || strong.maxHp * t.parrot.pct > base.T.hp * base.mult * t.mimic.pct)) {
                const e = strong, u = spawn(g, { T: e.T, type: e.type, card: c.id, side: 0, lane: ln, x: g.cartX + (rear ? -26 : 26), dir: rear ? -1 : 1, rear: rear, hp: e.maxHp * t.parrot.pct, atk: e.atk * t.parrot.pct, el: e.el, tr: {} }); u.copy = e.type; u.mimic = true; made.push(u);
            } else {
                const n = t.echo ? 2 : 1, pct = t.echo ? t.echo.pct : t.mimic.pct;
                for (let k = 0; k < n; k++) {
                    const from = base || c, cc = { id: c.id, T: from.T, tr: base ? base.tr : {}, mult: c.mult, evo: from.evo, branch: from.branch };
                    const u = place(g, cc, ln, rear, base ? pct : 1); u.x -= k * 14 * u.dir; clampX(g, u); u.mimic = Boolean(base); made.push(u);
                }
            }
            if (t.heckle) { emit(g, { t: 'heckle', x: g.cartX }); near(g, 1, -1, g.cartX, t.heckle.range, function (w) { if (!w.fort) { apply(g, w, 'mark', t.heckle.mark, 0, null); apply(g, w, 'chill', t.heckle.chill, 0, null); } }); }
        } else { made.push(place(g, c, ln, rear, 1)); g.lastDeployed = c; }
        if (c.tr.doubleShot) g.money = min(g.cap, g.money + c.tr.doubleShot.money);
        if (c.tr.doubleShot) g.deck.forEach(function (o) { if (o !== c) o.cd = max(0, o.cd - c.tr.doubleShot.ticks); });
        if (g.m.twin && ++g.twinN % g.m.twin === 0) { const u = place(g, c.tr.mimic ? (g.lastDeployed || c) : c, ln, rear, 1); u.x -= 16 * u.dir; clampX(g, u); made.push(u); emit(g, { t: 'twin', id: u.id }); }
        if (g.tw.reflect && g.stats.deployed % 4 === 0) { const T = made[0].T, u = spawn(g, { T: T, type: T.id, side: 1, lane: ln, x: FOE_X, hp: made[0].maxHp * g.tw.reflect.pct, atk: made[0].atk * g.tw.reflect.pct, el: T.el, tr: {} }); u.copy = T.id; u.mirror = true; u.bounty = 12; emit(g, { t: 'mirrorSpawn', id: u.id, lane: ln }); }
        if (c.tr.carry && made.length) { // เกวียนมาพร้อมหมาซอยหนึ่งตัว
            const o = made[0], u = place(g, { id: c.id, T: D.UNITS.dog, tr: {}, mult: c.mult, evo: c.evo, branch: c.branch }, ln, rear, 1);
            u.ride = o.id; u.x = u.px = o.x; o.cargo = [u.id]; made.push(u);
        }
        for (let k = 0; k < g.A.length; k++) { // ขึ้นเกวียน
            const o = g.A[k]; if (o.dead || !o.tr.carry || o.rear !== rear || o.lane !== ln || made.indexOf(o) >= 0 || o.flag1 || o.tgt || o.x - g.cartX > 520) continue;
            made.forEach(function (u) { if (u === o || u.tr.carry || u.T.hp > 700 || u.air) return; o.cargo = o.cargo || []; if (o.cargo.length >= o.tr.carry.seats) return; o.cargo.push(u.id); u.ride = o.id; u.dash = 0; u.x = u.px = o.x; emit(g, { t: 'board', id: u.id, to: o.id }); });
            break;
        }
        made.forEach(function (u) { emit(g, { t: 'deploy', id: u.id, card: i, type: u.type, lane: u.lane, x: u.x }); });
        return true;
    }
    function fire(g, arg) {
        const f = decodeFire(arg);
        if (g.shots < 1 || f.angle < AIM.min || f.angle > AIM.max || (f.angle - AIM.min) % AIM.step || f.power < AIM.powMin || f.power > AIM.powMax || f.back && !g.tw.twoside) return false;
        g.shots--; g.stats.shots++;
        const s = { id: g.nextId++, x: g.cartX + AIM.muzzleX * (f.back ? -1 : 1), y: AIM.muzzleY, px: g.cartX, py: AIM.muzzleY, vx: 0, vy: 0, dish: g.dish.id, slot: g.dishI };
        launch(s, f.angle, f.power, f.back); g.shells.push(s);
        emit(g, { t: 'fire', dish: g.dish.id, angle: f.angle, power: f.power });
        return true;
    }
    function setOrder(g, o) {
        if (!(o >= 0 && o < 4) || o === g.order || g.orderT > 0) return false;
        g.order = o; g.orderT = Math.round(D.ORDER_CD * g.m.orderCd); g.stats.orders++;
        if (o === 2) for (let l = 0; l < 2; l++) { let x = g.cartX + 160; for (let i = 0; i < g.A.length; i++) { const u = g.A[i]; if (!u.dead && u.lane === l && !u.rear && !u.still && !u.escort && u.x > x) x = u.x; } g.rally[l] = x; }
        emit(g, { t: 'order', order: D.ORDERS[o] });
        return true;
    }
    function ability(g) {
        if (g.abilityT > 0) return false;
        const a = g.ability;
        if (g.off.ability) return false;
        g.abilityT = g.abilityMax; g.stats.abilities++;
        emit(g, { t: 'ability', id: a.id });
        if (a.id === 'airhorn' || a.id === 'neon') hushRoar(g);
        if (a.id === 'airhorn') near(g, 1, -1, FIELD / 2, FIELD, function (v) { if (v.boss) addPoise(g, v, a.poise); else { knock(g, v, a.kb, null); v.stun = max(v.stun, 8); } });
        else if (a.id === 'feast') near(g, 0, -1, FIELD / 2, FIELD, function (v) { heal(g, v, v.maxHp * a.heal, g.deck[0]); v.burn = v.chill = v.root = v.stun = v.fear = v.sauce = v.poisonN = 0; });
        else if (a.id === 'neon') near(g, 1, -1, FIELD / 2, FIELD, function (v) { if (v.fort) return; if (v.boss) addPoise(g, v, a.poise); else apply(g, v, 'stun', a.stun, 0, { atk: 24 * g.pow, tr: {}, side: 0, id: 0 }); });
        else if (a.id === 'rush') { g.deck.forEach(function (c) { c.cd = 0; }); g.money = max(g.money, min(g.cap + 60, g.money + a.money)); }
        else if (a.id === 'thread') g.threadT = a.dur;
        else if (a.id === 'decoy') for (let l = 0; l < g.lanes; l++) { let x = g.cartX + 160; for (let i = 0; i < g.A.length; i++) if (!g.A[i].dead && g.A[i].lane === l && !g.A[i].rear && g.A[i].x > x) x = g.A[i].x; const w = spawn(g, { T: D.MINIONS.wall, type: 'decoy', side: 0, lane: l, x: min(x + 30, FIELD - 120), hp: a.hp * g.pow, atk: 0, tr: {} }); w.tauntT = 400; w.life = 400; }
        return true;
    }
    // ---------- ท่าที่กดเองจากการ์ด ----------
    /** ตัวที่จะใช้ท่า: ตัวหน้าสุดของการ์ดนั้น */
    function caster(g, c) {
        let u = null;
        for (let i = 0; i < g.A.length; i++) { const w = g.A[i]; if (w.card !== c.id || w.dead || w.ride || w.still || w.escort || w.mini || w.temp) continue; if (!u || w.x > u.x) u = w; }
        return u;
    }
    /** ให้ UI: charge 0..1, full = หลอดเต็ม, alive = มีตัวในสนาม, ready = แตะใช้ได้เลย, open = ด่านนี้เปิดใช้หรือยัง */
    function castInfo(g, i) {
        const c = g.deck[i], q = D.CASTS[c.id], u = caster(g, c), open = g.tools.cast && !g.off.cast, full = c.charge >= 100;
        return { open: open, charge: c.charge / 100, full: full, alive: Boolean(u), ready: Boolean(open && full && u), gold: Boolean(open && full && u && golden(g, u, q)), id: q.id, title: q.title, desc: q.desc, use: q.use, caster: u ? u.id : 0 };
    }
    /** จังหวะทอง: ใช้ถูกเวลาแล้วแรงขึ้น นานขึ้น และได้หลอดคืน (เงื่อนไขตาม use ดู D.CAST_GOLD) */
    function golden(g, u, q) {
        const lane = q.both ? -1 : u.lane; let n = 0;
        if (q.use === 'cut') { if (q.hush && g.teles.some(function (t) { return t.kind === 'roar' && !t.cut; })) return true; near(g, 1, lane, u.x, q.r, function (w) { if (w.boss && w.stagger <= 0 && g.teles.some(function (t) { return t.src === w.id && !t.cut && !t.minor; })) n++; }); return n > 0; }
        if (q.use === 'save') { near(g, 0, lane, u.x, q.r, function (w) { if (!w.still && !w.escort && w.hp < w.maxHp * 0.5) n++; }); return n >= 2; }
        if (q.use === 'move') { near(g, 1, lane, u.x, q.r, function (w) { if (!w.fort) n++; }); return n >= 4; }
        if (q.use === 'econ') return g.money < g.cap * 0.3;
        near(g, 1, lane, u.x, q.r, function (w) { if (w.fort) return; if (w.boss && w.stagger > 0) n += 3; else if (w.chill > 0 || w.wet > 0 || w.burn > 0 || w.root > 0 || w.sauce > 0 || w.mark > 0 || w.poisonN > 0 || w.stun > 0) n++; });
        return n >= 3;
    }
    function cast(g, i) {
        const c = g.deck[i]; if (!c || !g.tools.cast || g.off.cast || c.charge < 100) return false;
        const u = caster(g, c); if (!u) return false;
        const q = D.CASTS[c.id], lane = q.both ? -1 : u.lane, gold = !g.off.gold && golden(g, u, q); let n = 0;
        g.A.forEach(function (w) { if (w.card === c.id && !w.dead && !w.mini && !w.temp) n++; });
        const pow = c.mult * (1 + 0.25 * min(3, n - 1)) * atkMult(g, u) * (gold ? D.CAST_GOLD.pow : D.CAST_GOLD.plain), T = function (t) { return Math.round(t * (gold ? D.CAST_GOLD.time : D.CAST_GOLD.plain)); }, K = gold ? D.CAST_GOLD.pal : D.CAST_GOLD.plain;
        c.charge = gold ? D.CAST_GOLD.refund : 0; g.stats.casts++; if (gold) g.stats.golden++; g.stats.castBy[c.id] = (g.stats.castBy[c.id] || 0) + 1;
        emit(g, { t: 'skillCast', card: i, unit: c.id, skill: q.id, title: q.title, use: q.use, id: u.id, x: u.x, lane: u.lane, r: q.r, both: Boolean(q.both), gold: gold });
        if (g.off['cast:' + c.id]) return true;
        g.casting = true;
        u.stun = u.root = u.fear = 0; u.hide = max(u.hide, 4); setAnim(u, 'skill', 18);
        const best = function (list, score) { let b = null, s = -1; list.forEach(function (w) { const v = score(w); if (v > s) { s = v; b = w; } }); return b; };
        const around = function (r) { const L = []; near(g, 1, lane, u.x, r, function (w) { if (!w.fort) L.push(w); }); return L; };
        const smite = function (w, dmg) { if (!w.dead) hurt(g, w, dmg * pow, u, 'splash', u.el); };
        if (q.hush) hushRoar(g);
        if (q.foe) {
            const f = q.foe;
            near(g, 1, lane, u.x, q.r, function (w) {
                if (f.strip && !w.fort) w.shield = 0;
                if (w.boss && f.poise) addPoise(g, w, f.poise * K);
                if (f.poison && !w.fort) { w.poisonN = max(w.poisonN, min(8, w.poisonN + f.poison)); w.poisonD = max(w.poisonD, 5.2 * u.atk / 13); w.poison = 120; }
                ['mark', 'sauce', 'wet', 'chill', 'root', 'fear', 'stun'].forEach(function (s) { if (f[s] && !w.dead) apply(g, w, s, T(f[s]), 0, u); });
                if (f.dmg) smite(w, f.dmg * (w.fort ? 0.5 : 1));
                if (f.kb && !w.dead) knock(g, w, f.kb * K, u);
            });
        }
        if (q.pal) {
            const p = q.pal;
            near(g, 0, lane, u.x, q.r, function (w) {
                if (w.still) return;
                if (p.clean) w.burn = w.chill = w.root = w.stun = w.fear = w.sauce = w.poisonN = 0;
                if (p.heal) heal(g, w, w.maxHp * p.heal * K, u);
                if (p.shield) w.shield = max(w.shield, w.maxHp * p.shield * K);
                if (p.immune) { w.immune = max(w.immune, T(p.immune)); w.stun = w.root = w.fear = 0; }
                if (p.dur) { w.atkB = max(w.atkBT > 0 ? w.atkB : 0, p.atk); w.atkBT = max(w.atkBT, T(p.dur)); w.hasteB = max(w.hasteT > 0 ? w.hasteB : 0, p.haste); w.hasteT = max(w.hasteT, T(p.dur)); }
            });
        }
        if (q.self) heal(g, u, u.maxHp * q.self, u);
        if (q.cart && !g.m.noRepair) g.cart = min(g.cartMax, g.cart + g.cartMax * q.cart);
        if (q.money) { bounty(g, Math.round(q.money * K), u); g.deck.forEach(function (o) { o.cd = max(0, o.cd - q.cool); }); }
        if (q.pups) for (let j = 0; j < q.pups.n; j++) { const w = place(g, c, g.lanes > 1 && j % 2 ? 1 - u.lane : u.lane, u.rear, q.pups.hp, u.x - u.dir * (10 + j * 14)); w.life = T(q.pups.life); w.temp = true; }
        if (q.encore) { const o = best(g.deck.filter(function (o) { return o !== c && !(u.lane === 1 && o.T.lanes === 's'); }), function (o) { return o.T.cost; }); if (o) place(g, o, u.lane, u.rear, q.encore * K, u.x - 10 * u.dir).temp = true; }
        if (q.pounce) { const w = best(around(q.r), function (w) { return w.atk * (w.boss ? 4 : 1) * (w.range > 90 ? 1.5 : 1) + w.hp * 0.1; }); if (w) { u.lane = u.toLane = w.lane; u.climb = 0; u.x = u.px = min(FIELD - 40, max(g.cartX + 20, w.x + 18 * u.dir)); u.hide = q.pounce.hide; emit(g, { t: 'pounce', id: u.id, to: w.id, x: w.x, lane: w.lane }); if (w.boss) addPoise(g, w, q.pounce.poise); smite(w, q.pounce.dmg); } }
        if (q.gulp) { const w = best(around(q.r), function (w) { return w.hp; }); if (w) { emit(g, { t: 'gulp', id: u.id, to: w.id, x: w.x, lane: w.lane }); if (!w.boss && w.hp <= q.gulp.hp * pow) kill(g, w, u, 'melee'); else smite(w, q.gulp.dmg); } heal(g, u, u.maxHp * q.gulp.heal, u); }
        if (q.dash) { u.home = 0; startDash(u, q.dash.dist, 6, q.dash.mult * K, q.dash.kb); }
        if (q.bolts) around(q.r).sort(function (a, b) { return b.hp - a.hp || a.id - b.id; }).slice(0, q.bolts.n).forEach(function (w) { emit(g, { t: 'bolt', id: w.id, x: w.x, lane: w.lane }); apply(g, w, 'stun', q.bolts.stun, 0, u); smite(w, q.bolts.dmg); });
        if (q.chain) { let last = null; around(q.r).sort(function (a, b) { return abs(a.x - u.x) - abs(b.x - u.x) || a.id - b.id; }).slice(0, q.chain.n).forEach(function (w) { last = w; emit(g, { t: 'slash', id: u.id, to: w.id, x: w.x, lane: w.lane }); smite(w, q.chain.dmg); }); u.hide = 30; if (last) u.x = u.px = min(FIELD - 40, last.x - 12 * u.dir); }
        if (q.recall) near(g, 0, -1, u.x, q.r, function (w) { if (w.still || w.escort || w.hp > w.maxHp * q.recall.below) return; w.x = w.px = g.cartX + 40 * w.dir; w.kbLeft = w.dash = w.tgt = w.stun = w.root = w.fear = 0; heal(g, w, w.maxHp * q.recall.heal * K, u); w.shield = max(w.shield, w.maxHp * q.recall.shield * K); emit(g, { t: 'recall', id: w.id, x: w.x, lane: w.lane }); });
        if (q.rain) { const L = around(q.r), w = best(L, function (w) { return L.filter(function (z) { return z.lane === w.lane && abs(z.x - w.x) <= q.rain.radius; }).length * 1000 + w.hp * 0.01; }); if (w) for (let j = 0; j < q.rain.n; j++) { const x = w.x + (j % 2 ? 1 : -1) * j * 10; emit(g, { t: 'boom', x: x, lane: w.lane, r: q.rain.radius }); near(g, 1, w.lane, x, q.rain.radius, function (z) { smite(z, q.rain.dmg); if (!z.dead) apply(g, z, 'stun', q.rain.stun, 0, u); }); } }
        if (q.ball) { u.curlT = u.tauntT = T(q.ball); u.hide = 0; setAnim(u, 'curl', q.ball); near(g, 1, u.lane, u.x, q.r, function (w) { if (!w.fort) w.tgt = u.id; }); }
        if (q.block) { const w = spawn(g, { T: D.MINIONS.wall, type: 'wall', side: 0, lane: u.lane, x: min(FIELD - 60, u.x + 34 * u.dir), hp: u.maxHp * q.block.hp * K, atk: 0, tr: {} }); w.life = w.tauntT = q.block.dur; }
        g.casting = false;
        return true;
    }
    /** คืน true ถ้ารับคำสั่ง (และจดลง log) · เรียกระหว่าง step เท่านั้น */
    function act(g, name, arg) {
        const code = typeof name === 'number' ? name : ACTIONS[name];
        arg = arg === undefined || arg === null ? 0 : arg;
        if (code === undefined || !Number.isInteger(arg) || arg < 0 || arg > 2e6 || g.over || g.inStep) return false;
        const L = g.log;
        // จบรอบกับเลือกของขลังไม่ติดเพดาน (ติดแล้วจอค้าง คะแนนหาย)
        if (code !== ACTIONS.relic && code !== ACTIONS.end && (L.length >= MAX_ACTIONS || L.length >= BURST && L[L.length - BURST][0] > g.tick - HZ)) return false;
        if (g.offer && code !== ACTIONS.relic && code !== ACTIONS.end && code !== ACTIONS.dbgRelic) return false;
        let ok = false;
        if (code === 0) ok = deploy(g, arg % 10, floor(arg / 10));
        else if (code === 1) { const p = D.WALLET.price[g.wallet]; if (p !== undefined && g.money >= p) { g.money -= p; setCart(g, g.wallet + 1, false); recalcMods(g); g.stats.upgrades++; g.cap = capOf(g); ok = true; emit(g, { t: 'upgrade', level: g.wallet, title: g.cartLv.title }); } }
        else if (code === 2) ok = fire(g, arg);
        else if (code === 3) ok = setOrder(g, arg);
        else if (code === 4) ok = ability(g);
        else if (code === 5) ok = chooseRelic(g, arg);
        else if (code === 6) { if (g.mode === 'tower' || g.mode === 'daily') { g.offer = null; finish(g, 'lose', 'quit', true); ok = true; } }
        else if (code === 7) ok = swapDish(g);
        else if (code === 8) ok = cast(g, arg);
        else if (code >= 90) ok = debugAct(g, code, arg);
        if (ok) L.push([g.tick, code, arg]);
        return ok;
    }
    function chooseRelic(g, i) {
        if (!g.offer || i > 3 || i < 3 && !g.offer[i]) return false;
        if (i < 3) { g.relics.push(g.offer[i]); emit(g, { t: 'relic', id: g.offer[i] }); }
        else if (!g.relics.some(function (r) { return D.RELICS[r].fx.noRepair; })) g.cart = min(g.cartMax, g.cart + g.cartMax * 0.3); // ไม่เอาของ ซ่อมรถเข็นแทน
        const id = i < 3 ? g.offer[i] : null;
        g.offer = null; recalcMods(g);
        if (g.mode === 'campaign' || g.mode === 'hard') { if (id) applyNow(g, id); return true; } // สู้ต่อในศึกเดิม
        if (g.m.repair && !g.m.noRepair) g.cart = min(g.cartMax, g.cart + g.cartMax * g.m.repair);
        startStage(g, S.towerFloor(g.seed, g.floor + 1, hashString));
        return true;
    }
    /** เฉพาะแอดมิน: UI ต้องได้ success จาก POST /debug ก่อน · รอบนี้ server ปฏิเสธเสมอ */
    function debugAct(g, code, arg) {
        const A = ACTIONS; g.debug = true;
        if (code === A.dbgMoney) g.money = 700;
        else if (code === A.dbgKill) g.B.forEach(function (u) { if (!u.boss) { u.dead = true; emit(g, { t: 'die', id: u.id, type: u.type, side: 1, x: u.x, lane: u.lane, kind: 'debug' }); } });
        else if (code === A.dbgSpawn) { const ids = D.ENEMY_IDS.concat(D.BOSS_IDS), id = ids[arg % 100]; if (!id) return false; if (D.BOSSES[id]) g.bossesLeft++; foe(g, id, floor(arg / 100) % 2, {}); }
        else if (code === A.dbgSkip) { for (let i = 0; i < min(arg, 120) * HZ && !g.over && !g.offer; i++) step(g); }
        else if (code === A.dbgCharge) g.deck.forEach(function (c) { c.charge = 100; c.cd = 0; });
        else if (code === A.dbgFreeze) g.frozen = !g.frozen;
        else if (code === A.dbgBoss) g.B.forEach(function (u) { if (u.boss) u.hp = max(1, u.maxHp * min(100, arg) / 100); });
        else if (code === A.dbgRelic) { const id = D.RELIC_IDS[arg]; if (!id || g.relics.indexOf(id) >= 0) return false; g.relics.push(id); recalcMods(g); if (g.mode === 'campaign' || g.mode === 'hard') applyNow(g, id); }
        else if (code === A.dbgWin) finish(g, 'win', 'debug');
        else return false;
        return true;
    }

    // ---------- ผลลัพธ์ ----------
    function goalValue(g, goal) {
        const s = g.stats, sec = g.tick / HZ;
        switch (goal.t) {
            case 'win': return { value: g.over === 'win' ? 1 : 0, met: g.over === 'win' };
            case 'cart': { const v = floor(100 * max(0, g.cart) / g.cartMax); return { value: v, met: v >= goal.n }; }
            case 'time': return { value: Math.ceil(sec), met: sec <= goal.n };
            case 'lost': return { value: s.lost, met: s.lost <= goal.n };
            case 'deploy': return { value: s.deployed, met: s.deployed <= goal.n };
            case 'combo': return { value: s.combos, met: s.combos >= goal.n };
            case 'kinds': { const v = Object.keys(s.kinds).length; return { value: v, met: v >= goal.n }; }
            case 'shells': return { value: s.shellHits, met: s.shellHits >= goal.n };
            case 'stolen': return { value: Math.round(s.stolen), met: s.stolen <= goal.n };
            case 'rage': return { value: s.avengers, met: s.avengers <= goal.n };
            case 'escort': { const v = g.escort ? floor(100 * max(0, g.escort.hp) / g.escort.maxHp) : 0; return { value: v, met: v >= goal.n }; }
            case 'train': return { value: s.trainKills, met: s.trainKills >= goal.n };
            case 'stagger': return { value: s.staggers, met: s.staggers >= goal.n };
            case 'spend': return { value: s.spent, met: s.spent <= goal.n };
            default: return { value: 0, met: false };
        }
    }
    function result(g) {
        const st = g.stage, win = g.over === 'win', goals = (g.mode === 'campaign' || g.mode === 'hard' ? st.goals : []).map(function (x) { const v = goalValue(g, x); return { t: x.t, n: x.n || 0, value: v.value, met: win && v.met }; });
        let score = 0;
        if (g.mode === 'tower') score = g.floorsWon * 1000 + Math.round(win ? 1000 : 900 * progress(g));
        else if (g.mode === 'daily') score = g.roundScore;
        else if (win) score = Math.round(1000 + 1000 * max(0, g.cart) / g.cartMax + max(0, 1200 - g.tick / HZ * 5) + g.stats.combos * 10);
        return { mode: g.mode, stageId: g.stageId, seed: g.seed, win: win, reason: g.overReason, stars: goals.filter(function (x) { return x.met; }).length, goals: goals, score: score, ticks: g.tick, floors: g.floorsWon, relics: g.relics.slice(), deck: g.deck.map(function (c) { return c.id; }), dish: g.dishes[0].dish.id, dishes: g.dishes.map(function (d) { return d.dish.id; }), ability: g.ability.id, cartPct: floor(100 * max(0, g.cart) / g.cartMax), stats: g.stats, debug: g.debug };
    }

    // ---------- เล่นซ้ำ / ตรวจ ----------
    const SEED_RE = /^[a-z0-9-]{1,40}$/;
    const own = function (o, k) { return typeof k === 'string' && Object.prototype.hasOwnProperty.call(o, k); };
    /** ตรวจรูปร่างของ run (ไม่ดูว่าเป็นเจ้าของไหม) → null = ผ่าน, 'debug', หรือเหตุผล */
    function checkRun(run) {
        if (!run || typeof run !== 'object') return 'shape';
        if (['campaign', 'hard', 'tower', 'daily'].indexOf(run.mode) < 0) return 'mode';
        if (typeof run.seed !== 'string' || !SEED_RE.test(run.seed)) return 'seed';
        if (run.mode === 'campaign' || run.mode === 'hard') { if (typeof run.stageId !== 'string' || !S.getStage(run.stageId)) return 'stage'; } else if (run.stageId !== undefined && run.stageId !== null) return 'stage';
        if (!Array.isArray(run.deck) || run.deck.length < 1 || run.deck.length > D.DECK_SIZE || run.deck.some(function (id, i) { return !own(D.UNITS, id) || run.deck.indexOf(id) !== i; })) return 'deck';
        if (!own(D.DISHES, run.dish) || !own(D.ABILITIES, run.ability)) return 'kit';
        if (run.dish2 !== undefined && run.dish2 !== null && (!own(D.DISHES, run.dish2) || run.dish2 === run.dish)) return 'kit';
        if (!Array.isArray(run.log) || run.log.length > MAX_ACTIONS + S.TOWER_MAX + 1) return 'log'; // เผื่อเลือกของขลังทุกชั้น + จบรอบ
        let last = 0, debug = false;
        for (let i = 0; i < run.log.length; i++) {
            const a = run.log[i];
            if (!Array.isArray(a) || a.length !== 3 || !Number.isInteger(a[0]) || !Number.isInteger(a[1]) || !Number.isInteger(a[2]) || a[0] < last || a[0] > MAX_TICKS[run.mode] || a[2] < 0 || a[2] > 2e6) return 'log';
            last = a[0];
            if (a[1] >= 90) debug = true; else if (a[1] < 0 || a[1] > LAST_ACTION) return 'log';
        }
        return debug ? 'debug' : null;
    }
    /** ผลถ้าจบรอบตรงนี้ (ไม่แตะเกม) = ผลของคำสั่ง end ที่ tick นี้ */
    function quitResult(g) {
        if (g.over) return result(g);
        const r = result(g); r.win = false; r.reason = 'quit';
        if (g.mode === 'daily') r.score += roundPoints(g, false);
        return r;
    }
    function digest(g) { return hashString(snapshot(g)); }
    /**
     * เล่นซ้ำทีละช่วง: run(n) เดินไม่เกิน n tick, คืน true เมื่อเสร็จ · error = เหตุผลที่ log ไม่ตรง
     * mark = { tick, n, digest } จุดที่เคยตรวจแล้ว: ถึงจุดนั้นแล้วไม่เหมือนเดิม → 'diverged'
     * r.until = พักที่ tick นี้ (คืน true แต่ r.done ยัง false) ต่อท้าย run.log แล้วเดินต่อได้
     */
    function createReplay(run, mark) {
        const g = createGame({ mode: run.mode, stageId: run.stageId, seed: run.seed, deck: run.deck, dish: run.dish, ability: run.ability, units: run.units, parts: run.parts, dishLv: run.dishLv, dish2: run.dish2, dishLv2: run.dishLv2 });
        const r = { game: g, i: 0, error: null, done: false, until: undefined }, stop = function (e) { r.error = e; r.done = true; return true; };
        r.run = function (n) {
            while (n-- > 0 && !r.done) {
                for (;;) {
                    if (mark && r.i === mark.n && g.tick === mark.tick) { if (digest(g) !== mark.digest) return stop('diverged'); mark = null; }
                    if (r.i >= run.log.length || run.log[r.i][0] !== g.tick) break;
                    const a = run.log[r.i++];
                    if (!act(g, a[1], a[2])) return stop('rejected');
                }
                if (mark && (g.over || g.tick >= mark.tick)) return stop('diverged');
                if (g.over) return stop(r.i < run.log.length ? 'trailing' : null);
                if (r.until !== undefined && g.tick >= r.until) return true;
                if (g.offer || r.i < run.log.length && run.log[r.i][0] < g.tick) return stop('unfinished');
                step(g);
            }
            return r.done;
        };
        return r;
    }
    function exportRun(g, runId) {
        const units = {}; g.deck.forEach(function (c) { units[c.id] = { lv: c.lv, evo: c.evo, branch: c.branch }; });
        return { runId: runId, mode: g.mode, stageId: g.stageId || undefined, seed: g.seed, deck: g.deck.map(function (c) { return c.id; }), dish: g.dishes[0].dish.id, dishLv: g.dishes[0].lv, dish2: g.dishes[1] ? g.dishes[1].dish.id : undefined, dishLv2: g.dishes[1] ? g.dishes[1].lv : undefined, ability: g.ability.id, units: units, parts: g.parts, log: g.log };
    }

    // ---------- ตัวช่วยวาด ----------
    function pose(g, u, alpha, out) {
        out = out || {};
        out.x = u.px + (u.x - u.px) * alpha;
        let y = u.lane ? ROOF_Y : 0;
        if (u.climb > 0) { const p = min(1, max(0, (CLIMB - u.climb + alpha) / CLIMB)), from = u.climb > CLIMB / 2 ? u.lane : 1 - u.toLane, y0 = from ? ROOF_Y : 0, y1 = u.toLane ? ROOF_Y : 0; y = y0 + (y1 - y0) * p; }
        out.y = y + (u.air && u.ground <= 0 ? D.AIR_Y : 0); out.face = u.face;
        out.anim = u.anim; out.phase = u.animN ? min(1, (u.animT + alpha) / u.animN) : 0;
        return out;
    }
    function posePro(p, alpha, out) {
        out = out || {}; const t = min(1, (p.t + alpha) / p.n), y0 = (p.lane ? ROOF_Y : 0) + (p.air0 ? D.AIR_Y : 0) + 24, y1 = (p.toLane ? ROOF_Y : 0) + (p.air1 ? D.AIR_Y : 0) + 20;
        out.x = p.px + (p.x - p.px) * alpha; out.y = y0 + (y1 - y0) * t + (p.lob ? 4 * 60 * t * (1 - t) : 0);
        return out;
    }
    /** คลื่นที่กำลังมา (ให้ UI ขึ้นรูปเตือนล่วงหน้า) */
    function forecast(g, ahead) {
        const until = g.stageTick + (ahead || 6 * HZ), out = [];
        for (let i = g.spawnI; i < g.spawns.length && g.spawns[i].at <= until; i++) out.push({ type: g.spawns[i].type, lane: g.spawns[i].lane, inTicks: g.spawns[i].at - g.stageTick });
        g.waiting.forEach(function (w) { if (w.at <= until) out.push({ type: w.type, lane: w.lane, inTicks: max(0, w.at - g.stageTick) }); });
        return out;
    }
    function snapshot(g) { // ลายนิ้วมือสถานะ (เทสต์ replay)
        return JSON.stringify([g.tick, g.money, g.cart, g.cartMax, g.base, g.rage, g.dishI, g.deck.map(function (c) { return c.charge; }), g.rs.a, g.rb.a, g.units.map(function (u) { return [u.id, u.type, u.lane, u.x, u.hp, u.shield, u.stun, u.burn, u.wind]; }), g.projectiles.length, g.zones.length, g.stats]);
    }

    return {
        HZ, FIELD, ROOF_Y, REAR, ACTIONS, MAX_TICKS, MAX_ACTIONS, BURST, MAX_OURS, hashString, createGame, startStage, step, act, cost, shotReload, cooldowns, castInfo, cartInfo, canDeploy, trace, solveAim, encodeFire, decodeFire, statMult, elemMult, progress, relicFit, result, goalValue, checkRun, createReplay, exportRun, pose, posePro, forecast, snapshot, digest, quitResult, recalcMods
    };
});

/**
 * ศึกปากซอย — ความคืบหน้า เหรียญ ร้าน วิวัฒนาการ ภารกิจ ความสำเร็จ (ไม่มี DOM) ใช้ร่วมกันทั้ง browser และ server
 * server เป็นคนตัดสินเสมอ · client ใช้แสดงผลล่วงหน้าเท่านั้น
 */
(function (root, factory) {
    const node = typeof module === 'object' && module.exports;
    const api = node ? factory(require('./soi-defs'), require('./soi-stages')) : factory(root.SoiDefs, root.SoiStages);
    if (node) module.exports = api;
    else root.SoiProgress = api;
})(typeof self !== 'undefined' ? self : this, function (D, S) {
    'use strict';

    const RECENT_KEEP = 80, SWAP_GRACE_MS = 3 * 24 * 60 * 60 * 1000;
    const COINS = { star: 75, hardStar: 90, replay: 8, hardReplay: 14, towerFloor: 12, towerCap: 130, dailyRanked: 70, dailyCap: 70, mission: 40, missionAll: 60, achievement: 25, dayCap: 320 };
    const TOTAL_KEYS = ['deployed', 'lost', 'killed', 'combos', 'shots', 'shellHits', 'recovered', 'trainKills', 'staggers', 'healed', 'dodged', 'interrupts'];
    const START_UNITS = ['dog', 'cat', 'macaque', 'turtle'];
    /** [ตัว, ได้เมื่อผ่านด่าน, ราคา] · ราคา 0 = ได้ฟรีทันทีที่ผ่าน */
    const UNLOCKS = [
        ['squirrel', '1-1', 0], ['goat', '1-2', 0], ['otter', '1-3', 0], ['rooster', '1-4', 80], ['cobra', '1-5', 0], ['gecko', '1-6', 0], ['buffalo', '1-7', 120], ['mynah', '1-8', 0], ['frog', '1-9', 0], ['bat', '1-10', 0],
        ['monitor', '2-1', 150], ['pigeon', '2-2', 0], ['mongoose', '2-4', 0], ['betta', '2-6', 0], ['crow', '2-8', 150], ['pangolin', '2-10', 0], ['civet', '3-2', 180], ['hornbill', '3-5', 220], ['oxcart', '3-8', 220], ['elephant', '3-10', 300]
    ];
    const UNLOCK = {};
    UNLOCKS.forEach(function (u) { UNLOCK[u[0]] = { stage: u[1], price: u[2] }; });

    // ---------- วันที่เวลาไทย ----------
    function bangkokDate(now) { return new Date((now instanceof Date ? now.getTime() : Number(now)) + 7 * 3600 * 1000).toISOString().slice(0, 10); }
    function shiftDate(date, days) { const d = new Date(date + 'T00:00:00Z'); d.setUTCDate(d.getUTCDate() + days); return d.toISOString().slice(0, 10); }
    function dateFromDailySeed(seed) { const m = /^daily-(\d{4}-\d{2}-\d{2})-[a-z0-9]{6,16}$/.exec(String(seed || '')); return m ? m[1] : null; }
    function hash(text) { let h = 2166136261 >>> 0; for (let i = 0; i < text.length; i++) { h ^= text.charCodeAt(i); h = Math.imul(h, 16777619) >>> 0; } return h >>> 0; }

    const own = function (o, k) { return typeof k === 'string' && Object.prototype.hasOwnProperty.call(o, k); };
    const int = function (x) { return Number.isFinite(Number(x)) ? Math.max(0, Math.floor(Number(x))) : 0; };
    const obj = function (x) { return x && typeof x === 'object' && !Array.isArray(x) ? x : {}; };
    const bits = function (m) { return (m & 1) + (m >> 1 & 1) + (m >> 2 & 1); };

    function normalize(prev) {
        const d = obj(prev) === prev ? JSON.parse(JSON.stringify(prev)) : {};
        const out = {
            v: 1, plays: int(d.plays), coins: int(d.coins), coinsEarned: int(d.coinsEarned), coinDay: obj(d.coinDay),
            stages: {}, hard: {}, totalStars: 0, hardStars: 0, stagesWon: 0, hardWon: 0, units: {}, parts: {}, dishes: {},
            deck: [], dish: own(D.DISHES, d.dish) ? d.dish : 'chilli', dish2: own(D.DISHES, d.dish2) ? d.dish2 : null, ability: own(D.ABILITIES, d.ability) ? d.ability : 'airhorn',
            tower: Object.assign({ best: 0, bestFloor: 0, plays: 0 }, obj(d.tower)),
            daily: Object.assign({ lastDate: null, streak: 0, bestStreak: 0, open: null, last: null, best: 0 }, obj(d.daily)),
            missions: obj(d.missions), missionsDone: int(d.missionsDone), totals: {}, kinds: obj(d.kinds), foes: obj(d.foes), bosses: obj(d.bosses), relics: obj(d.relics), used: obj(d.used), abilityUsed: obj(d.abilityUsed), dishUsed: obj(d.dishUsed),
            achievements: obj(d.achievements), recent: Array.isArray(d.recent) ? d.recent.slice(-RECENT_KEEP) : [], lastResult: d.lastResult || null, debugUnlock: Boolean(d.debugUnlock), pace: int(d.pace) // pace = เวลาจริงที่ผลด่านใช้ไปแล้ว (server)
        };
        out.tower.opens = Array.isArray(out.tower.opens) ? out.tower.opens : []; delete out.tower.open;
        [['stages', 'totalStars', 'stagesWon'], ['hard', 'hardStars', 'hardWon']].forEach(function (k) {
            const src = obj(d[k[0]]);
            S.STAGES.forEach(function (s) {
                const c = src[s.id]; if (!c) return;
                const r = out[k[0]][s.id] = { goals: int(c.goals) & 7, stars: 0, best: int(c.best), plays: int(c.plays), wins: int(c.wins) };
                r.stars = bits(r.goals); out[k[1]] += r.stars; if (r.wins) out[k[2]]++;
            });
        });
        const units = obj(d.units);
        D.UNIT_IDS.forEach(function (id) {
            const c = obj(units[id]), free = START_UNITS.indexOf(id) >= 0 || UNLOCK[id].price === 0 && won(out, UNLOCK[id].stage);
            if (!free && !c.own) return;
            const u = { own: true, lv: Math.min(D.LEVEL_MAX, Math.max(1, int(c.lv))), evo: Math.min(2, int(c.evo)), branch: c.branch === 'A' || c.branch === 'B' ? c.branch : null };
            if (u.evo === 2 && !u.branch) u.branch = 'A';
            if (c.swapAt) u.swapAt = int(c.swapAt); // เปลี่ยนสายล่าสุดเมื่อไร: รอบที่เล่นก่อนเปลี่ยนยังส่งได้
            out.units[id] = u;
        });
        D.PART_IDS.forEach(function (id) { out.parts[id] = Math.min(D.PART_PRICES.length, int(obj(d.parts)[id])); });
        D.DISH_IDS.forEach(function (id) { out.dishes[id] = Math.min(D.DISH_LEVEL_MAX, Math.max(1, int(obj(d.dishes)[id]))); });
        TOTAL_KEYS.forEach(function (k) { out.totals[k] = int(obj(d.totals)[k]); });
        out.deck = Array.isArray(d.deck) ? d.deck.filter(function (id, i) { return own(out.units, id) && d.deck.indexOf(id) === i; }).slice(0, D.DECK_SIZE) : [];
        if (!out.deck.length) out.deck = START_UNITS.slice();
        if (!dishUnlocked(out, out.dish)) out.dish = 'chilli';
        if (!dishUnlocked(out, out.dish2) || out.dish2 === out.dish) out.dish2 = secondDish(out);
        if (!abilityUnlocked(out, out.ability)) out.ability = 'airhorn';
        return out;
    }
    function won(d, id) { return Boolean(d.stages[id] && d.stages[id].wins); }

    // ---------- ปลดล็อก ----------
    // data.openAll = มุมมองทดสอบของแอดมิน (/m) สร้างใน soi-store เท่านั้น · normalize() ตัดทิ้ง จึงไม่มีผลฝั่ง server และไม่ถูกเซฟ
    function isUnlocked(data, id, hard) {
        const st = S.getStage(id); if (!st) return false; if (data.openAll) return true;
        const dist = S.DISTRICTS[st.district - 1], prev = S.STAGES[st.index - 1], first = st.index % D.STAGES_PER_DISTRICT === 0;
        if (hard) return won(data, st.district + '-10') && (first || Boolean(data.hard[prev.id] && data.hard[prev.id].wins));
        return data.totalStars >= dist.need && (!prev || won(data, prev.id));
    }
    function dishUnlocked(data, id) { return own(D.DISHES, id) && (data.openAll || data.stagesWon >= D.DISHES[id].unlock); }
    /** เซฟเก่ามีจานเดียว: จานที่สอง = จานที่ปลดล็อกแล้วซึ่งต่างจากจานแรก (เลือกอันที่คอมโบกันได้ก่อน) */
    function secondDish(data) { const open = D.DISH_IDS.filter(function (id) { return id !== data.dish && dishUnlocked(data, id); }), mate = D.DISH_MATES[data.dish]; return mate.filter(function (id) { return open.indexOf(id) >= 0; })[0] || open[0] || null; }
    function abilityUnlocked(data, id) { return own(D.ABILITIES, id) && (data.openAll || data.stagesWon >= D.ABILITIES[id].unlock); }
    /** 'owned' | 'buy' (ซื้อได้) | 'locked' */
    function unitState(data, id) { return data.units[id] ? 'owned' : UNLOCK[id] && UNLOCK[id].price && won(data, UNLOCK[id].stage) ? 'buy' : 'locked'; }

    // ---------- ร้าน ----------
    /** คืน { ok, error?, data, price? } · level = ค่าที่ผู้เล่นเห็นว่าจะได้ (กันกดซ้ำซื้อสองครั้ง) */
    function buy(prev, kind, id, level, branch, now) {
        const data = normalize(prev);
        const no = function (error) { return { ok: false, error: error, data: data }; };
        const stale = 'ข้อมูลร้านเก่าแล้ว ลองอีกครั้ง', poor = 'เหรียญไม่พอ';
        const pay = function (price) { if (data.coins < price) return false; data.coins -= price; return true; };
        let price = 0;
        if (kind === 'unit') {
            if (!own(D.UNITS, id)) return no('ไม่รู้จักตัวนี้');
            const s = unitState(data, id);
            if (s === 'owned') return no('มีตัวนี้แล้ว');
            if (s !== 'buy') return no('ยังไม่ปลดล็อกตัวนี้');
            price = UNLOCK[id].price; if (!pay(price)) return no(poor);
            data.units[id] = { own: true, lv: 1, evo: 0, branch: null };
        } else if (kind === 'level') {
            const u = own(data.units, id) && data.units[id]; if (!u) return no('ยังไม่มีตัวนี้');
            if (u.lv >= D.LEVEL_MAX) return no('เลเวลเต็มแล้ว');
            if (level !== u.lv + 1) return no(stale);
            if (u.evo < 1 && u.lv >= D.EVO1_LEVEL + 2 || u.evo < 2 && u.lv >= D.EVO2_LEVEL + 1) return no('ต้องวิวัฒนาการก่อน');
            price = D.LEVEL_PRICES[u.lv - 1]; if (!pay(price)) return no(poor);
            u.lv++;
        } else if (kind === 'evolve') {
            const u = own(data.units, id) && data.units[id]; if (!u) return no('ยังไม่มีตัวนี้');
            if (u.evo >= 2) return no('วิวัฒนาการเต็มแล้ว');
            if (level !== u.evo + 1) return no(stale);
            if (u.lv < (u.evo ? D.EVO2_LEVEL : D.EVO1_LEVEL)) return no('เลเวลยังไม่ถึง');
            if (u.evo === 1 && branch !== 'A' && branch !== 'B') return no('เลือกสายก่อน');
            price = u.evo ? D.EVO2_PRICE : D.EVO1_PRICE; if (!pay(price)) return no(poor);
            u.evo++; if (u.evo === 2) u.branch = branch;
        } else if (kind === 'branch') {
            const u = own(data.units, id) && data.units[id]; if (!u || u.evo < 2) return no('ยังเปลี่ยนสายไม่ได้');
            if (branch !== 'A' && branch !== 'B' || branch === u.branch) return no(stale);
            price = D.BRANCH_SWAP_PRICE; if (!pay(price)) return no(poor);
            u.branch = branch; u.swapAt = now || 0;
        } else if (kind === 'part') {
            if (!own(D.PARTS, id)) return no('ไม่รู้จักอะไหล่นี้');
            const lv = data.parts[id]; if (lv >= D.PART_PRICES.length) return no('อัปเกรดเต็มแล้ว');
            if (level !== lv + 1) return no(stale);
            price = D.PART_PRICES[lv]; if (!pay(price)) return no(poor);
            data.parts[id]++;
        } else if (kind === 'dish') {
            if (!dishUnlocked(data, id)) return no('ยังไม่ปลดล็อกจานนี้');
            const lv = data.dishes[id]; if (lv >= D.DISH_LEVEL_MAX) return no('สูตรเต็มแล้ว');
            if (level !== lv + 1) return no(stale);
            price = D.DISH_PRICES[lv - 1]; if (!pay(price)) return no(poor);
            data.dishes[id]++;
        } else return no('ไม่รู้จักสินค้านี้');
        return { ok: true, data: normalize(data), price: price };
    }
    function deckError(data, deck) {
        return !Array.isArray(deck) || deck.length < 1 || deck.length > D.DECK_SIZE || deck.some(function (id, i) { return !own(data.units, id) || deck.indexOf(id) !== i; });
    }
    function equip(prev, body) {
        const data = normalize(prev), no = function (e) { return { ok: false, error: e, data: data }; };
        if (body.deck !== undefined) { if (deckError(data, body.deck)) return no('จัดสำรับไม่ถูกต้อง'); data.deck = body.deck.slice(); }
        if (body.dish !== undefined) { if (!dishUnlocked(data, body.dish)) return no('ยังไม่ปลดล็อกจานนี้'); if (body.dish === data.dish2) data.dish2 = data.dish; data.dish = body.dish; }
        if (body.dish2 !== undefined) { if (!dishUnlocked(data, body.dish2)) return no('ยังไม่ปลดล็อกจานนี้'); if (body.dish2 === data.dish) { if (!data.dish2) return no('ต้องเป็นคนละจานกัน'); data.dish = data.dish2; } data.dish2 = body.dish2; }
        if (!data.dish2 || data.dish2 === data.dish) data.dish2 = secondDish(data);
        if (body.ability !== undefined) { if (!abilityUnlocked(data, body.ability)) return no('ยังไม่ปลดล็อกท่านี้'); data.ability = body.ability; }
        return { ok: true, data: data };
    }
    /**
     * ประกอบ cfg ของรอบเล่นจากข้อมูลผู้เล่น (ใช้ทั้งหน้าเว็บและ server)
     * req = { mode, stageId, seed, deck, dish, dish2?, ability, branches?, units?, parts?, dishLv?, dishLv2? } · ค่าเลเวลที่ส่งมาต้องไม่เกินที่มีจริง (อัปเกรดระหว่างส่งผลได้)
     * now = เวลา server (ms): รับสายเดิมของตัวที่เพิ่งเปลี่ยนสายได้อีกพักหนึ่ง
     * คืน { run } หรือ { error }
     */
    function buildRun(data, req, dailySetup, now) {
        const run = { mode: req.mode, stageId: req.stageId, seed: req.seed, deck: req.deck, dish: req.dish, ability: req.ability, units: {}, parts: {}, dishLv: 1 }, two = req.dish2 !== undefined && req.dish2 !== null;
        const bad = function (e) { return { error: e }; };
        if (req.mode === 'daily') { Object.assign(run, { deck: dailySetup.deck, dish: dailySetup.dish, ability: dailySetup.ability, units: dailySetup.units, dishLv: dailySetup.dishLv, dish2: dailySetup.dish2, dishLv2: dailySetup.dishLv2, stageId: undefined }); return { run: run }; }
        if (!Array.isArray(run.deck)) return bad('จัดสำรับไม่ถูกต้อง');
        if (req.mode === 'tower') {
            const br = obj(req.branches), cl = obj(req.units);
            if (run.deck.length !== D.DECK_SIZE || run.deck.some(function (id, i) { return !own(D.UNITS, id) || run.deck.indexOf(id) !== i; }) || !own(D.DISHES, run.dish) || !own(D.ABILITIES, run.ability)) return bad('จัดสำรับไม่ถูกต้อง');
            run.deck.forEach(function (id) { const b = own(br, id) ? br[id] : own(cl, id) && cl[id] ? cl[id].branch : 'A'; run.units[id] = { lv: S.RANKED.lv, evo: S.RANKED.evo, branch: b === 'B' ? 'B' : 'A' }; });
            if (two) { if (!own(D.DISHES, req.dish2) || req.dish2 === run.dish) return bad('จานที่สองไม่ถูกต้อง'); run.dish2 = req.dish2; run.dishLv2 = S.RANKED.dishLv; }
            run.dishLv = S.RANKED.dishLv; run.stageId = undefined;
            return { run: run };
        }
        const st = S.getStage(req.stageId, req.mode === 'hard'); if (!st) return bad('ไม่รู้จักด่านนี้');
        if (st.kit) { // สำรับปริศนา: ใช้ของด่านเสมอ
            run.deck = st.kit.deck.slice(); run.dish = st.kit.dish; run.ability = st.kit.ability; run.dishLv = st.kit.dishLv || 1 + Math.floor(st.kit.lv / 2);
            const lift = req.mode === 'hard' ? 10 : st.kit.lv, evo = req.mode === 'hard' ? 2 : st.kit.evo;
            run.deck.forEach(function (id) { run.units[id] = { lv: lift, evo: evo, branch: evo >= 2 ? (st.kit.branch && st.kit.branch[id]) || 'A' : null }; });
            return { run: run };
        }
        if (deckError(data, run.deck)) return bad('จัดสำรับไม่ถูกต้อง');
        if (!dishUnlocked(data, run.dish)) return bad('ยังไม่ปลดล็อกจานนี้');
        if (!abilityUnlocked(data, run.ability)) return bad('ยังไม่ปลดล็อกท่านี้');
        const cu = obj(req.units), cp = obj(req.parts);
        for (let i = 0; i < run.deck.length; i++) {
            const id = run.deck[i], mine = data.units[id], c = own(cu, id) ? obj(cu[id]) : mine;
            const lv = c.lv, evo = int(c.evo);
            if (!Number.isInteger(lv) || lv < 1 || lv > mine.lv || evo > mine.evo || c.evo !== undefined && c.evo !== evo) return bad('เลเวลไม่ถูกต้อง');
            run.units[id] = { lv: lv, evo: evo, branch: evo >= 2 ? (c.branch === undefined ? mine.branch : c.branch) : null };
            const b = run.units[id].branch;
            if (evo >= 2 && b !== mine.branch && !((b === 'A' || b === 'B') && mine.swapAt && now - mine.swapAt < SWAP_GRACE_MS)) return bad('ยังไม่มีสายนี้');
        }
        for (let i = 0; i < D.PART_IDS.length; i++) { const id = D.PART_IDS[i], v = own(cp, id) ? cp[id] : req.parts ? 0 : data.parts[id]; if (!Number.isInteger(v) || v < 0 || v > data.parts[id]) return bad('อะไหล่ไม่ถูกต้อง'); run.parts[id] = v; }
        const dl = req.dishLv === undefined ? data.dishes[run.dish] : req.dishLv;
        if (!Number.isInteger(dl) || dl < 1 || dl > data.dishes[run.dish]) return bad('สูตรจานไม่ถูกต้อง');
        run.dishLv = dl;
        if (two && S.toolsOf(st).swap) { // ด่านที่ยังไม่เปิดให้สลับ = ไม่สนจานที่สอง
            if (!dishUnlocked(data, req.dish2) || req.dish2 === run.dish) return bad('จานที่สองไม่ถูกต้อง');
            const d2 = req.dishLv2 === undefined ? data.dishes[req.dish2] : req.dishLv2;
            if (!Number.isInteger(d2) || d2 < 1 || d2 > data.dishes[req.dish2]) return bad('สูตรจานไม่ถูกต้อง');
            run.dish2 = req.dish2; run.dishLv2 = d2;
        }
        return { run: run };
    }

    // ---------- ของที่ควรมีเมื่อถึงด่านหนึ่งๆ (ใช้จูนความยาก + พิสูจน์ในเทสต์) ----------
    function coinsBefore(index) { return index * (COINS.star * 2 + COINS.replay) + Math.floor(index / 4) * COINS.achievement; }
    function unitsBefore(index) { return D.UNIT_IDS.filter(function (id) { return START_UNITS.indexOf(id) >= 0 || S.getStage(UNLOCK[id].stage).index < index; }); }
    function expected(index) {
        const coins = coinsBefore(index);
        let left = coins * 0.6 / 6, lv = 1, evo = 0;
        for (;;) {
            if (evo === 0 && lv >= D.EVO1_LEVEL) { if (left < D.EVO1_PRICE) break; left -= D.EVO1_PRICE; evo = 1; continue; }
            if (evo === 1 && lv >= D.EVO2_LEVEL) { if (left < D.EVO2_PRICE) break; left -= D.EVO2_PRICE; evo = 2; continue; }
            if (lv >= D.LEVEL_MAX || left < D.LEVEL_PRICES[lv - 1]) break;
            left -= D.LEVEL_PRICES[lv - 1]; lv++;
        }
        const stock = function (cash, prices) { let n = 0; while (n < prices.length && cash >= prices[n]) { cash -= prices[n]; n++; } return n; };
        return { index: index, coins: coins, lv: lv, evo: evo, part: stock(coins * 0.2 / 6, D.PART_PRICES), dishLv: 1 + stock(coins * 0.08, D.DISH_PRICES), units: unitsBefore(index), dishes: D.DISH_IDS.filter(function (id) { return D.DISHES[id].unlock <= index; }), abilities: D.ABILITY_IDS.filter(function (id) { return D.ABILITIES[id].unlock <= index; }) };
    }

    // ---------- ภารกิจประจำวัน ----------
    const MISSIONS = {
        kill: { title: 'ปราบผี', icon: 'skull', n: 60, add: function (r) { return r.stats.killed; } },
        combo: { title: 'ทำคอมโบ', icon: 'combo', n: 12, add: function (r) { return r.stats.combos; } },
        shell: { title: 'ยิงโดนด้วยรถเข็น', icon: 'cannon', n: 25, add: function (r) { return r.stats.shellHits; } },
        win2: { title: 'ชนะ 2 ด่าน', icon: 'flag', n: 2, add: function (r) { return r.win ? 1 : 0; } },
        stars3: { title: 'ได้ 3 ดาวในรอบเดียว', icon: 'star', n: 1, add: function (r) { return r.stars === 3 ? 1 : 0; } },
        floors: { title: 'ขึ้นหอคอย 5 ชั้น', icon: 'tower', n: 5, add: function (r) { return r.mode === 'tower' ? r.floors : 0; } },
        stagger: { title: 'ทำบอสเสียหลัก', icon: 'stagger', n: 2, add: function (r) { return r.stats.staggers; } },
        heal: { title: 'ฟื้นเลือดให้เพื่อน', icon: 'heal', n: 2500, add: function (r) { return Math.round(r.stats.healed); } },
        clan: { title: 'ชนะด้วยสำรับ 4 ตัวแก๊งเดียวกัน', icon: 'clan', n: 1, add: function (r) { const c = {}; let ok = false; r.deck.forEach(function (id) { const k = D.UNITS[id].clan; c[k] = (c[k] || 0) + 1; if (c[k] >= 4) ok = true; }); return (r.win || r.floors >= 5) && ok ? 1 : 0; } },
        daily: { title: 'เล่นศึกประจำวัน', icon: 'calendar', n: 1, add: function (r) { return r.mode === 'daily' ? 1 : 0; } },
        boss: { title: 'ล้มบอส', icon: 'boss', n: 1, add: function (r) { return Object.keys(r.stats.bosses).length; } },
        safe: { title: 'ชนะโดยรถเข็นเหลือ 80%', icon: 'shield', n: 1, add: function (r) { return r.win && r.cartPct >= 80 ? 1 : 0; } }
    };
    const MISSION_IDS = Object.keys(MISSIONS);
    function missionsFor(date) { const ids = MISSION_IDS.slice(), out = []; let h = hash('mission|' + date); while (out.length < 3) { out.push(ids.splice(h % ids.length, 1)[0]); h = hash(h + date); } return out; }
    /** รายการภารกิจของวันพร้อมความคืบหน้า */
    function missionList(data, date) { const m = data.missions.date === date ? data.missions : { prog: {} }; return missionsFor(date).map(function (id) { const v = Math.min(MISSIONS[id].n, int(obj(m.prog)[id])); return { id: id, title: MISSIONS[id].title, icon: MISSIONS[id].icon, n: MISSIONS[id].n, value: v, done: v >= MISSIONS[id].n }; }); }

    // ---------- ความสำเร็จ ----------
    const count = function (o) { return Object.keys(o).length; };
    const ach = function (id, title, desc, check) { return { id: id, title: title, desc: desc, check: check }; };
    const stageWin = function (id) { return function (d) { return won(d, id); }; };
    const total = function (k, n) { return function (d) { return d.totals[k] >= n; }; };
    const ACHIEVEMENTS = [
        ach('first', 'ก้าวแรกปากซอย', 'ผ่านด่านแรก', function (d) { return d.stagesWon >= 1; }),
        ach('d1', 'เจ้าถิ่นตลาด', 'ล้มเจ๊ตาชั่งหลอน', stageWin('1-10')), ach('d2', 'ขาใหญ่ริมคลอง', 'ล้มพญาเลนคลอง', stageWin('2-10')), ach('d3', 'ราชาหลังคา', 'ล้มเจ้าแม่สายไฟ', stageWin('3-10')),
        ach('d4', 'นายสถานี', 'ล้มหัวรถจักรวิญญาณ', stageWin('4-10')), ach('d5', 'รุ่งเช้าของซอย', 'ล้มเจ้ากรมราตรี', stageWin('5-10')),
        ach('stars75', 'เก็บดาวครึ่งฟ้า', 'สะสม 75 ดาว', function (d) { return d.totalStars >= 75; }), ach('stars150', 'ดาวเต็มซอย', 'ครบ 150 ดาว', function (d) { return d.totalStars >= 150; }),
        ach('hard10', 'ไม่กลัวดึก', 'ผ่านโหมดยาก 10 ด่าน', function (d) { return d.hardWon >= 10; }), ach('hard50', 'ตำนานกะดึก', 'ผ่านโหมดยากครบ', function (d) { return d.hardWon >= 50; }),
        ach('kill500', 'มือปราบผี', 'ปราบผี 500 ตัว', total('killed', 500)), ach('kill5000', 'ผีเห็นแล้วหนี', 'ปราบผี 5,000 ตัว', total('killed', 5000)),
        ach('combo20', 'ครัวระเบิด', 'คอมโบ 20 ครั้งในรอบเดียว', function (d, r) { return r.stats.combos >= 20; }), ach('comboAll', 'สูตรครบเล่ม', 'ทำคอมโบครบ 8 แบบ', function (d) { return count(d.kinds) >= 8; }),
        ach('gunner', 'มือปืนรถเข็น', 'ยิงโดน 300 ตัว', total('shellHits', 300)), ach('train10', 'รอรถไฟ', 'ให้รถไฟทับผี 25 ตัว', total('trainKills', 25)),
        ach('police', 'ตำรวจซอย', 'ทวงเงินคืนจากโจร 500', total('recovered', 500)), ach('poise', 'ผลักเสาไฟ', 'ทำบอสเสียหลัก 20 ครั้ง', total('staggers', 20)), ach('cut', 'ขัดจังหวะ', 'ตัดท่าบอส 10 ครั้ง', total('interrupts', 10)),
        ach('tower5', 'ชั้นลอย', 'ขึ้นหอคอย 5 ชั้น', function (d) { return d.tower.bestFloor >= 5; }), ach('tower15', 'กลางหมอก', 'ขึ้นหอคอย 10 ชั้น', function (d) { return d.tower.bestFloor >= 10; }), ach('tower25', 'ยอดหอคอย', 'ขึ้นหอคอย 15 ชั้น', function (d) { return d.tower.bestFloor >= 15; }),
        ach('relics', 'นักสะสมของขลัง', 'เคยใช้ของขลัง 20 ชิ้น', function (d) { return count(d.relics) >= 20; }), ach('bestiary', 'สมุดภาพผี', 'ปราบครบทั้ง 18 ชนิด', function (d) { return D.ENEMY_IDS.every(function (id) { return d.foes[id]; }); }),
        ach('bosses', 'ไม่มีบอสเหลือ', 'ล้มบอสครบ 6', function (d) { return count(d.bosses) >= 6; }), ach('family', 'ครอบครัวใหญ่', 'มีครบ 24 ตัว', function (d) { return count(d.units) >= 24; }),
        ach('evolve', 'โตเต็มวัย', 'วิวัฒนาการครั้งที่สอง', function (d) { return D.UNIT_IDS.some(function (id) { return d.units[id] && d.units[id].evo >= 2; }); }), ach('max', 'สุดยอดพี่ใหญ่', 'ตัวหนึ่งเลเวลเต็ม', function (d) { return D.UNIT_IDS.some(function (id) { return d.units[id] && d.units[id].lv >= D.LEVEL_MAX; }); }),
        ach('variety', 'ให้โอกาสทุกตัว', 'เคยส่งลงสนาม 20 ชนิด', function (d) { return count(d.used) >= 20; }), ach('menu', 'เชฟหกจาน', 'เคยใช้ครบทุกจาน', function (d) { return count(d.dishUsed) >= D.DISH_IDS.length; }),
        ach('clean', 'ไม่มีใครเจ็บ', 'ชนะโดยไม่เสียใครเลย', function (d, r) { return r.win && r.stats.lost === 0 && r.stats.deployed >= 4; }), ach('clutch', 'เส้นยาแดง', 'ชนะโดยรถเข็นเหลือไม่ถึง 10%', function (d, r) { return r.win && r.cartPct < 10; }),
        ach('small', 'น้อยแต่ครบ', 'ชนะบอสด้วยตัวไม่เกิน 4 ชนิด', function (d, r) { return r.win && count(r.stats.bosses) > 0 && r.deck.length <= 4 && r.mode !== 'tower'; }),
        ach('streak7', 'ขาประจำปากซอย', 'เล่นรายวันติดกัน 7 วัน', function (d) { return d.daily.bestStreak >= 7; }), ach('errands', 'ขยันทุกวัน', 'ทำภารกิจครบ 30 ข้อ', function (d) { return d.missionsDone >= 30; })
    ];

    // ---------- รวมผลรอบเล่น ----------
    /** run = { runId, result (จาก SoiCore.result ที่ server เล่นซ้ำเอง), ranked, date, cut (นับถึงจุดที่เก็บไว้เท่านั้น), print (ลายนิ้วมือของ log) } */
    function mergeRun(prev, run, nowIso) {
        const data = normalize(prev), r = run.result, s = r.stats, day = bangkokDate(new Date(nowIso));
        const before = count(data.units);
        const out = { runId: run.runId, mode: r.mode, stageId: r.stageId, win: r.win, reason: r.reason, score: r.score, stars: r.stars, goals: r.goals, ticks: r.ticks, floors: r.floors, cartPct: r.cartPct, relics: r.relics, stats: s, ranked: false, cut: Boolean(run.cut), isBest: false, newStars: 0, coins: 0, achievements: [], missions: [], unlocked: [], at: nowIso };
        data.plays++;
        TOTAL_KEYS.forEach(function (k) { data.totals[k] += int(s[k]); });
        Object.keys(s.kinds).forEach(function (k) { data.kinds[k] = 1; });
        Object.keys(s.byFoe).forEach(function (k) { if (own(D.ENEMIES, k)) data.foes[k] = int(data.foes[k]) + s.byFoe[k]; });
        Object.keys(s.bosses).forEach(function (k) { if (own(D.BOSSES, k)) data.bosses[k] = int(data.bosses[k]) + 1; });
        Object.keys(s.byUnit).forEach(function (k) { if (own(D.UNITS, k)) data.used[k] = int(data.used[k]) + s.byUnit[k].n; });
        r.relics.forEach(function (id) { data.relics[id] = 1; });
        data.dishUsed[r.dish] = 1; if (s.swaps) r.dishes.forEach(function (id) { data.dishUsed[id] = 1; }); if (s.abilities) data.abilityUsed[r.ability] = 1;
        const unlockedBefore = data.units;
        let first = 0, repeat = 0;
        if (r.mode === 'campaign' || r.mode === 'hard') {
            const hard = r.mode === 'hard', table = hard ? data.hard : data.stages, cur = table[r.stageId] || { goals: 0, stars: 0, best: 0, plays: 0, wins: 0 };
            cur.plays++;
            if (r.win) {
                cur.wins++; out.isBest = r.score > cur.best; cur.best = Math.max(cur.best, r.score);
                let mask = cur.goals; r.goals.forEach(function (g, i) { if (g.met) mask |= 1 << i; });
                out.newStars = bits(mask) - bits(cur.goals); cur.goals = mask; cur.stars = bits(mask);
                first = out.newStars * (hard ? COINS.hardStar : COINS.star); repeat = hard ? COINS.hardReplay : COINS.replay;
            }
            table[r.stageId] = cur;
        } else if (r.mode === 'tower') {
            data.tower.plays++; out.isBest = r.score > data.tower.best;
            data.tower.best = Math.max(data.tower.best, r.score); data.tower.bestFloor = Math.max(data.tower.bestFloor, r.floors);
            repeat = Math.min(COINS.towerCap, r.floors * COINS.towerFloor);
        } else if (run.ranked) {
            const d = data.daily;
            d.streak = d.lastDate === shiftDate(run.date, -1) ? d.streak + 1 : 1; d.bestStreak = Math.max(d.bestStreak, d.streak); d.lastDate = run.date;
            d.last = { date: run.date, score: r.score, ticks: r.ticks, floors: r.floors }; if (run.cut) d.last.cut = true; d.best = Math.max(d.best, r.score);
            out.ranked = true; first = COINS.dailyRanked; repeat = Math.min(COINS.dailyCap, Math.floor(r.score / 120));
        }
        // ภารกิจ
        if (data.missions.date !== day) data.missions = { date: day, prog: {}, all: false };
        let done = 0;
        missionsFor(day).forEach(function (id) {
            const m = MISSIONS[id], was = int(data.missions.prog[id]);
            if (was < m.n) { data.missions.prog[id] = Math.min(m.n, was + int(m.add(r))); if (data.missions.prog[id] >= m.n) { out.missions.push(id); data.missionsDone++; first += COINS.mission; } }
            if (data.missions.prog[id] >= m.n) done++;
        });
        if (done === 3 && !data.missions.all) { data.missions.all = true; first += COINS.missionAll; out.missionsAll = true; }
        if (data.coinDay.date !== day) data.coinDay = { date: day, n: 0 };
        repeat = Math.min(repeat, Math.max(0, COINS.dayCap - int(data.coinDay.n)));
        data.coinDay.n = int(data.coinDay.n) + repeat;
        const next = normalize(data);
        next.deck.slice(); Object.keys(next.units).forEach(function (id) { if (!unlockedBefore[id]) out.unlocked.push(id); });
        if (count(next.units) > before && next.deck.length < D.DECK_SIZE) out.unlocked.forEach(function (id) { if (next.deck.length < D.DECK_SIZE && next.deck.indexOf(id) < 0) next.deck.push(id); });
        ACHIEVEMENTS.forEach(function (a) { if (next.achievements[a.id] || !a.check(next, r)) return; next.achievements[a.id] = nowIso; out.achievements.push(a.id); first += COINS.achievement; });
        out.coins = first + repeat; next.coins += out.coins; next.coinsEarned += out.coins;
        next.recent.push({ runId: run.runId, seed: r.seed, mode: r.mode, score: r.score, ticks: r.ticks, ranked: out.ranked, cut: out.cut || undefined, print: run.print }); next.recent = next.recent.slice(-RECENT_KEEP);
        next.lastResult = out;
        return next;
    }
    function liveStreak(data, today) { const d = data && data.daily; return d && (d.lastDate === today || d.lastDate === shiftDate(today, -1)) ? d.streak : 0; }

    return { COINS, UNLOCKS, UNLOCK, START_UNITS, ACHIEVEMENTS, MISSIONS, missionsFor, missionList, bangkokDate, shiftDate, dateFromDailySeed, normalize, isUnlocked, dishUnlocked, secondDish, abilityUnlocked, unitState, buy, equip, buildRun, expected, coinsBefore, unitsBefore, mergeRun, liveStreak, hash };
});

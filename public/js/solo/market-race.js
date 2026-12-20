/**
 * ตลาดจิ๋วประจำสัปดาห์ — ทุกคนเริ่มเท่ากันทุกวันจันทร์ (เวลาไทย) แผง พนักงาน และพยากรณ์ 14 คืนเหมือนกันหมด
 * ไม่มีการรอเวลา: วางแผน ลงทุน แล้วกดเปิดตลาดทีละคืน · เปิดได้เพิ่มวันละ 2 คืน คืนที่ยังไม่เล่นไม่หายไปไหนจนจบสัปดาห์
 * คะแนน = ยอดขายรวม 14 คืน ไม่ขึ้นกับความก้าวหน้าในตลาดหลัก
 */
(function (root, factory) {
    const node = typeof module === 'object' && module.exports;
    const api = node ? factory(require('./market-defs'), require('./market-layout')) : factory(root.MarketDefs, root.MarketLayout);
    if (node) module.exports = api;
    else root.MarketRace = api;
})(typeof self !== 'undefined' ? self : this, function (D, L) {
    'use strict';

    const NIGHTS = 14, PER_DAY = 2, GRID = { cols: 3, rows: 4 }, START = 100, GROWTH = 1.2, MAX_LV = 60;
    const MODS = [
        { id: 'plain', name: 'คืนสบายๆ', text: 'ไม่มีอะไรพิเศษ วัดกันที่ฝีมือจัดวาง', good: 1.3 },
        { id: 'food', name: 'สัปดาห์นักกิน', text: 'ของกินคนซื้อเพิ่มครึ่งหนึ่ง', cat: { food: 1.5 } },
        { id: 'thirst', name: 'ร้อนจัดทั้งสัปดาห์', text: 'เครื่องดื่มคนซื้อเพิ่มครึ่งหนึ่ง', cat: { drink: 1.5 } },
        { id: 'style', name: 'แฟชั่นวีกจิ๋ว', text: 'แฟชั่นคนซื้อเพิ่มครึ่งหนึ่ง', cat: { fashion: 1.5 } },
        { id: 'play', name: 'สัปดาห์ของเล่น', text: 'เกมคนซื้อเพิ่มครึ่งหนึ่ง', cat: { games: 1.5 } },
        { id: 'calm', name: 'ขอพักหน่อย', text: 'บริการคนซื้อเพิ่มครึ่งหนึ่ง', cat: { service: 1.5 } },
        { id: 'rich', name: 'ลูกค้ากระเป๋าหนัก', text: 'คนน้อยลง ราคาสูงขึ้นมาก', flow: .7, price: 1.6 },
        { id: 'flood', name: 'คนทะลัก', text: 'คนเยอะเป็นพิเศษ ทำให้ทันก็แล้วกัน', flow: 2 },
        { id: 'fussy', name: 'เพื่อนบ้านขี้บ่น', text: 'ผลเสียจากการจัดวางแรงสองเท่า', bad: 2, good: 1.2 },
        { id: 'cheap', name: 'ช่างใจดี', text: 'อัปเกรดถูกลงหนึ่งในสี่', cheap: .75 }
    ];
    const NIGHT_KINDS = [
        { id: 'food', name: 'คืนของกิน', cat: 'food' }, { id: 'drink', name: 'คืนแก้วเย็น', cat: 'drink' }, { id: 'fashion', name: 'คืนแต่งตัว', cat: 'fashion' },
        { id: 'games', name: 'คืนเล่นสนุก', cat: 'games' }, { id: 'service', name: 'คืนพักผ่อน', cat: 'service' }, { id: 'busy', name: 'คืนคนแน่น', flow: 1.5 }, { id: 'rain', name: 'คืนฝนพรำ', flow: .65 }
    ];

    function rng(text) {
        let h = 2166136261;
        for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 16777619);
        return () => {
            h = (h + 0x6D2B79F5) | 0;
            let t = Math.imul(h ^ (h >>> 15), 1 | h);
            t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
            return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
        };
    }
    const setups = new Map();
    /** โจทย์ของสัปดาห์ (week = วันจันทร์ 'YYYY-MM-DD') */
    function setup(week) {
        if (setups.has(week)) return setups.get(week);
        const r = rng('market-race|' + week), take = list => list.splice(Math.floor(r() * list.length), 1)[0];
        const pool = Object.keys(D.CATS).map(cat => take(D.STALL_IDS.filter(id => D.STALLS[id].cat === cat)));
        const rest = D.STALL_IDS.filter(id => pool.indexOf(id) < 0);
        while (pool.length < 9) pool.push(take(rest));
        pool.sort((a, b) => D.STALLS[a].index - D.STALLS[b].index);
        const people = Object.keys(D.STAFF).filter(id => { const s = D.STAFF[id]; return !s.all && s.flag !== 'shelter' && s.flag !== 'mentor'; });
        const staff = [take(people), take(people), take(people)];
        const nights = [];
        for (let i = 0; i < NIGHTS; i++) nights.push(NIGHT_KINDS[Math.floor(r() * NIGHT_KINDS.length)].id);
        const out = { week, mod: MODS[Math.floor(r() * MODS.length)], stalls: pool, staff, nights, grid: GRID };
        if (setups.size > 20) setups.clear();
        setups.set(week, out);
        return out;
    }
    const fresh = week => ({ week, night: 0, cash: START, value: 0, stalls: {}, staff: {} });
    /** เปิดได้ถึงคืนที่เท่าไรแล้ว (dayIndex: จันทร์ = 0) */
    const openNights = dayIndex => Math.min(NIGHTS, PER_DAY * (Math.max(0, dayIndex) + 1));

    function cost(set, id, lv) {
        const i = set.stalls.indexOf(id);
        return Math.ceil(30 * Math.pow(1.75, i) * Math.pow(GROWTH, lv) * (set.mod.cheap || 1));
    }
    function base(set, id, lv) {
        const i = set.stalls.indexOf(id), st = D.STALLS[id], boost = [5, 10, 20, 30, 40].filter(x => lv >= x).length;
        return 30 * Math.pow(1.75, i) / (1.9 * Math.pow(1.09, i)) * lv * Math.pow(1.5, boost) / L.served(st.d, st.k);
    }
    /** รายได้คืนนี้ ถ้าเปิดด้วยผังปัจจุบัน */
    function income(race, set, night) {
        const n = NIGHT_KINDS.find(x => x.id === set.nights[Math.min(NIGHTS - 1, night === undefined ? race.night : night)]), mod = set.mod;
        const who = {};
        Object.keys(race.staff).forEach(id => { who[race.staff[id]] = D.STAFF[id]; });
        const items = Object.keys(race.stalls).map(id => ({ id, spec: 0, cell: race.stalls[id].cell, flag: who[id] && who[id].flag }));
        const lay = L.evaluate(items, GRID, { good: mod.good, bad: mod.bad });
        const per = {};
        let total = 0;
        items.forEach(it => {
            const st = D.STALLS[it.id], a = lay.at[it.id], v = L.variant(it.id, 0), s = who[it.id];
            let d = st.d * (1 + a.d) * ((mod.cat && mod.cat[st.cat]) || 1) * (mod.flow || 1) * (n.cat === st.cat ? 1.6 : 1) * (n.flow || 1);
            let k = st.k * (1 + a.k), p = (1 + a.p) * (mod.price || 1);
            if (s) {
                const f = s.cat === '*' || s.cat === st.cat || (s.tag && v.tags.indexOf(s.tag) >= 0) ? 1 : .5;
                d *= 1 + (s.self.d || 0) * f; k *= 1 + (s.self.k || 0) * f; p *= 1 + (s.self.p || 0) * f;
            }
            a.near.forEach(o => { const au = who[o] && who[o].aura; if (au) { d *= 1 + (au.d || 0); k *= 1 + (au.k || 0); p *= 1 + (au.p || 0); } });
            let sold = L.served(d, k);
            if (s && s.flag === 'spill') sold += .45 * Math.max(0, d - sold);
            per[it.id] = base(set, it.id, race.stalls[it.id].lv) * sold * p;
            total += per[it.id];
        });
        return { total: Math.floor(total), per, layout: lay };
    }

    /** พยากรณ์คืนที่ night ด้วยผังตอนนี้: { night, kind, total, per: { stallId: บาท }, layout } */
    function preview(race, night) {
        const set = setup(race.week), n = Math.min(NIGHTS - 1, night === undefined ? race.night : night);
        return Object.assign({ night: n, kind: NIGHT_KINDS.find(x => x.id === set.nights[n]) }, income(race, set, n));
    }

    const own = (o, key) => Object.prototype.hasOwnProperty.call(o, key);
    /** act: { op: 'buy', s, n } | { op: 'place', s, cell } | { op: 'staff', st, s|null } | { op: 'open' } */
    function apply(race, act, dayIndex) {
        const set = setup(race.week), bad = code => ({ ok: false, code });
        if (race.night >= NIGHTS) return bad('race_done');
        const known = typeof act.s === 'string' && set.stalls.indexOf(act.s) >= 0;
        if (act.op === 'buy') {
            const n = act.n === undefined ? 1 : act.n;
            if (!known || !Number.isInteger(n) || n < 1 || n > MAX_LV) return bad('bad');
            const have = own(race.stalls, act.s);
            let lv = have ? race.stalls[act.s].lv : 0, done = 0, cell = have ? race.stalls[act.s].cell : -1;
            if (!have) {
                const used = Object.keys(race.stalls).map(id => race.stalls[id].cell);
                cell = act.cell !== undefined && L.inGrid(act.cell, GRID) && used.indexOf(act.cell) < 0 ? act.cell : -1;
                for (let r = 0; r < GRID.rows && cell < 0; r++) for (let c = 0; c < GRID.cols && cell < 0; c++) if (used.indexOf(r * D.COLS + c) < 0) cell = r * D.COLS + c;
            }
            while (done < n && lv < MAX_LV && race.cash >= cost(set, act.s, lv)) { race.cash -= cost(set, act.s, lv); lv++; done++; }
            if (!done) return bad(lv >= MAX_LV ? 'max' : 'cash');
            race.stalls[act.s] = { lv, cell };
            return { ok: true, n: done };
        }
        if (act.op === 'place') {
            if (!known || !own(race.stalls, act.s) || !L.inGrid(act.cell, GRID)) return bad('bad');
            const other = Object.keys(race.stalls).find(id => id !== act.s && race.stalls[id].cell === act.cell);
            if (other) race.stalls[other].cell = race.stalls[act.s].cell;
            race.stalls[act.s].cell = act.cell;
            return { ok: true };
        }
        if (act.op === 'staff') {
            if (set.staff.indexOf(act.st) < 0) return bad('bad');
            if (act.s === null) { delete race.staff[act.st]; return { ok: true }; }
            if (!known || !own(race.stalls, act.s)) return bad('bad');
            Object.keys(race.staff).forEach(id => { if (race.staff[id] === act.s) delete race.staff[id]; });
            race.staff[act.st] = act.s;
            return { ok: true };
        }
        if (act.op === 'open') {
            if (race.night >= openNights(dayIndex)) return bad('race_wait');
            if (!Object.keys(race.stalls).length) return bad('race_empty');
            const got = income(race, set).total;
            race.cash += got; race.value += got; race.night++;
            return { ok: true, got, cash: race.cash, value: race.value, night: race.night, done: race.night >= NIGHTS };
        }
        return bad('bad');
    }

    return { NIGHTS, PER_DAY, GRID, MODS, NIGHT_KINDS, MAX_LV, setup, fresh, openNights, cost, income, preview, apply };
});

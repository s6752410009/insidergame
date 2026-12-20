/**
 * ตลาดนัดไม่มีวันหลับ — คิดผลการจัดวาง (ใช้ร่วมกันทั้งตลาดหลักและตลาดจิ๋วประจำสัปดาห์)
 */
(function (root, factory) {
    const node = typeof module === 'object' && module.exports;
    const api = factory(node ? require('./market-defs') : root.MarketDefs);
    if (node) module.exports = api;
    else root.MarketLayout = api;
})(typeof self !== 'undefined' ? self : this, function (D) {
    'use strict';

    const PAIRS = D.RULES.filter(r => r.kind === 'pair'), ZONES = D.RULES.filter(r => r.kind === 'zone');
    const isBad = eff => (eff.d || 0) + (eff.k || 0) + (eff.p || 0) < 0;
    const variants = new Map(), pairCache = new Map();

    /** แท็กจริงของแผงหลังเลือกทางพิเศษ */
    function variant(id, spec) {
        const key = id + '/' + (spec || 0);
        let v = variants.get(key);
        if (!v) {
            const st = D.STALLS[id], eff = spec ? st.specs[spec - 1].eff : {};
            const tags = st.tags.filter(t => t !== eff.drop);
            if (eff.add && tags.indexOf(eff.add) < 0) tags.push(eff.add);
            v = { key, id, cat: st.cat, tags, aura: eff.aura || null };
            variants.set(key, v);
        }
        return v;
    }
    function matches(v, sel) {
        return sel === '*' || (sel[0] === '#' ? v.id === sel.slice(1) : sel[0] === '@' ? v.cat === sel.slice(1) : v.tags.indexOf(sel) >= 0);
    }
    /** กฎที่ a ได้รับเพราะ b อยู่ติดกัน */
    function pairEffects(a, b) {
        const key = a.key + '>' + b.key;
        let list = pairCache.get(key);
        if (!list) {
            list = [];
            PAIRS.forEach(r => {
                if (matches(a, r.a) && matches(b, r.b)) list.push({ rule: r, eff: r.to, bad: isBad(r.to) });
                if (r.back && matches(a, r.b) && matches(b, r.a)) list.push({ rule: r, eff: r.back, bad: isBad(r.back) });
            });
            pairCache.set(key, list);
        }
        return list;
    }
    function inGrid(cell, grid) {
        return Number.isInteger(cell) && cell >= 0 && cell % D.COLS < grid.cols && Math.floor(cell / D.COLS) < grid.rows;
    }
    function neighbours(cell, grid) {
        const c = cell % D.COLS, r = Math.floor(cell / D.COLS), out = [];
        if (r > 0) out.push(cell - D.COLS);
        if (c > 0) out.push(cell - 1);
        if (c < grid.cols - 1) out.push(cell + 1);
        if (r < grid.rows - 1) out.push(cell + D.COLS);
        return out;
    }

    /**
     * items: [{ id, spec, cell, flag }] · opt: { good, bad } ตัวคูณผลดี/ผลเสีย
     * คืน { at: { [stallId]: { d, k, p, hits, near } }, pairs, bad }  hits = [{ rule, from, good, eff }]  eff = ผลก่อนคูณโบนัส
     */
    function evaluate(items, grid, opt) {
        const good = (opt && opt.good) || 1, badMul = opt && opt.bad !== undefined ? opt.bad : 1;
        const map = new Map(), at = {};
        let pairs = 0, badCount = 0;
        items.forEach(it => map.set(it.cell, { it, v: variant(it.id, it.spec) }));
        // กลุ่มหมวดเดียวกันที่ต่อกัน
        const group = new Map();
        map.forEach((me, cell) => {
            if (group.has(cell)) return;
            const set = [cell];
            group.set(cell, set);
            for (let i = 0; i < set.length; i++) neighbours(set[i], grid).forEach(n => {
                const o = map.get(n);
                if (o && o.v.cat === me.v.cat && !group.has(n)) { group.set(n, set); set.push(n); }
            });
        });
        map.forEach((me, cell) => {
            const out = { d: 0, k: 0, p: 0, hits: [], near: [] };
            const add = (rule, eff, bad, from) => {
                if (bad && me.it.flag === 'noNuisance') return;
                const m = bad ? badMul : good;
                out.d += (eff.d || 0) * ((eff.d || 0) < 0 ? badMul : m);
                out.k += (eff.k || 0) * ((eff.k || 0) < 0 ? badMul : m);
                out.p += (eff.p || 0) * ((eff.p || 0) < 0 ? badMul : m);
                out.hits.push({ rule: rule.id, from, good: !bad, eff });
                if (bad) badCount++;
            };
            const cells = neighbours(cell, grid), count = {}, cats = new Set();
            let filled = 0, distinct = true;
            cells.forEach(n => {
                const o = map.get(n);
                if (!o) return;
                filled++;
                if (o.v.cat === me.v.cat || cats.has(o.v.cat)) distinct = false;
                cats.add(o.v.cat);
                out.near.push(o.it.id);
                if (o.v.aura) { out.d += o.v.aura.d || 0; out.k += o.v.aura.k || 0; out.p += o.v.aura.p || 0; }
                pairEffects(me.v, o.v).forEach(h => {
                    count[h.rule.id] = (count[h.rule.id] || 0) + 1;
                    if (count[h.rule.id] > h.rule.max) return;
                    add(h.rule, h.eff, h.bad, o.it.id);
                    if (!h.bad) pairs++;
                });
            });
            const c = cell % D.COLS, r = Math.floor(cell / D.COLS);
            const zone = {
                front: r === 0, back: r === grid.rows - 1,
                corner: (c === 0 || c === grid.cols - 1) && (r === 0 || r === grid.rows - 1),
                space: filled < cells.length, crowded: filled === cells.length && filled >= 3,
                trio: group.get(cell).length >= 3, variety: filled >= 3 && distinct
            };
            ZONES.forEach(z => { if (zone[z.zone] && matches(me.v, z.a)) add(z, z.to, isBad(z.to), null); });
            out.d = Math.max(-.7, out.d); out.k = Math.max(-.6, out.k); out.p = Math.max(-.6, out.p);
            at[me.it.id] = out;
        });
        return { at, pairs, bad: badCount };
    }

    /** คนที่ซื้อได้จริง: d = คนอยากซื้อ, k = ทำทัน */
    const served = (d, k) => (k > 0 ? k * (1 - Math.exp(-d / k)) : 0);

    return { variant, matches, inGrid, neighbours, evaluate, served, pairEffects, isBad };
});

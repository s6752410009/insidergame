/**
 * ตลาดนัดไม่มีวันหลับ — เครื่องยนต์ (browser + node) ไม่มี DOM ไม่มี Date.now/Math.random
 *
 *   const S = C.create(now, { seed, look })
 *   C.advance(S, now)                     เดินเวลา (ครั้งเดียว 12 ชม. = ซอยทีละนิดก็ได้เท่ากัน)
 *   C.apply(S, { a: 'buy', s: 'meatball', n: 10 }, now, news)  →  { ok, ... } หรือ { ok: false, code, error }
 *
 * เวลาเป็น ms ที่ผู้เรียกส่งเข้ามา (server ใช้นาฬิกาของตัวเอง)
 * seed = ความลับของ server (เหตุการณ์ถัดไป/ผลเสี่ยงดวง) ไม่ส่งให้ client · look = สุ่มที่เปิดเผยได้ (อากาศ ลูกค้าที่เดินอยู่)
 * ถ้าไม่มี seed (client) เครื่องยนต์ยังเดินเงินได้ครบ แต่ไม่สุ่มเหตุการณ์เอง รอ server บอก
 */
(function (root, factory) {
    const node = typeof module === 'object' && module.exports;
    const api = node
        ? factory(require('./market-num'), require('./market-defs'), require('./market-events'), require('./market-layout'), require('./market-race'))
        : factory(root.MarketNum, root.MarketDefs, root.MarketEvents, root.MarketLayout, root.MarketRace);
    if (node) module.exports = api;
    else root.MarketCore = api;
})(typeof self !== 'undefined' ? self : this, function (N, D, E, L, Race) {
    'use strict';

    const VERSION = 1;
    const MIN = 60000, HOUR = 60 * MIN, DAY = 24 * HOUR, TZ = 7 * HOUR;
    const BLOCK = 10 * MIN;             // งานเบ็ดเตล็ด (อารมณ์ ประสบการณ์ เช็กรางวัล) ทำทุกขอบ 10 นาที
    const ONLINE_MS = 90 * 1000;        // ได้ยินจาก client ล่าสุดไม่เกินนี้ = อยู่หน้าจอ
    const AWAY_MIN = 5 * MIN;           // หายไปเกินนี้ถึงมีหน้าจอ "ยินดีต้อนรับกลับ" แบบมีตัวเลือก
    const TAP_SEC = 4, HYPE_FULL = 50, GOLD_SEC = 60, COMBO_GAP = 12 * 1000, ENERGY_MS = 18 * 1000;
    const GLOW = 1.35, GLOW_MS = 3 * HOUR;         // นาทีทองจบแล้วตลาดยังคึกคักต่อ (นับตอนไม่อยู่ด้วย)
    const TIX_AWAY = 30 * MIN, CALL_WAIT = 30 * MIN; // หายไปนานเท่านี้ถึงเลือกตั๋วได้ · เรียกเหตุการณ์ด้วยตั๋วได้ทุกเท่านี้
    const LONG_MS = 3 * DAY; // นานกว่านี้ข้ามช่วงกลาง
    const START_CASH = 15, RESPEC_WAIT = 6 * HOUR, MAX_NEWS = 40, MAX_BUFFS = 24;
    const own = (o, k) => Object.prototype.hasOwnProperty.call(o, k);
    const clamp = (x, a, b) => Math.max(a, Math.min(b, x));

    // ---------- สุ่มแบบไม่มีสถานะ ----------
    function hash(text) {
        let h = 2166136261;
        for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 16777619);
        h ^= h >>> 15; h = Math.imul(h, 2246822519); h ^= h >>> 13; h = Math.imul(h, 3266489917); h ^= h >>> 16;
        return (h >>> 0) / 4294967296;
    }

    // ---------- วันเวลาไทย ----------
    const dateOf = t => new Date(t + TZ).toISOString().slice(0, 10);
    const dayIndex = t => (Math.floor((t + TZ) / DAY) + 3) % 7; // จันทร์ = 0
    const weekOf = t => dateOf(t - dayIndex(t) * DAY);
    const hourOf = t => Math.floor((t + TZ) / HOUR) % 24;
    const phaseAt = t => D.PHASES[Math.floor(t / (30 * MIN)) % D.PHASES.length];
    const dateCache = new Map();
    function festivalAt(t) {
        const d = Math.floor((t + TZ) / DAY);
        if (!dateCache.has(d)) { if (dateCache.size > 800) dateCache.clear(); dateCache.set(d, E.festivalOn(dateOf(t))); }
        return dateCache.get(d);
    }

    // ---------- ของที่เปลี่ยนทุกสัปดาห์ ----------
    const weekNo = t => Math.floor(((t + TZ) / DAY + 3) / 7); // เปลี่ยนเที่ยงคืนวันจันทร์ไทย
    const tasteCache = new Map();
    /** รสนิยมย่านสัปดาห์นี้: 'premium' | 'quick' ของแต่ละหมวดในทำเลนั้น */
    function taste(loc, t) {
        const key = loc + weekNo(t);
        if (!tasteCache.has(key)) {
            if (tasteCache.size > 200) tasteCache.clear();
            const out = {};
            Object.keys(D.CATS).forEach(c => { out[c] = hash('taste|' + weekNo(t) + '|' + loc + '|' + c) < .5 ? 'premium' : 'quick'; });
            tasteCache.set(key, out);
        }
        return tasteCache.get(key);
    }
    /** ธีมตลาดประจำสัปดาห์ (ชุดเดียวกับโจทย์ตลาดจิ๋ว แต่คนละอันกัน) · ยังไม่ปลดล็อก = null */
    function twist(S, t) {
        if (!has(S, 'twist')) return null;
        const w = weekNo(t === undefined ? S.t : t);
        return Race.MODS[Math.floor(hash('twist|' + w) * Race.MODS.length)];
    }

    // ---------- สร้าง ----------
    function create(now, opts) {
        const o = opts || {};
        const S = {
            v: VERSION, seed: o.seed === undefined || o.seed === null ? null : String(o.seed), look: o.look === undefined ? 1 : o.look, t: now, born: now, skew: 0,
            loc: 'fair', locAt: now, moves: 0, rep: 1, cash: N.of(START_CASH), life: N.of(0), total: N.of(0), grid: 0, ref: 0, stalls: {}, staff: {},
            fame: { lv: 1, xp: 0 }, skills: {}, skillAt: 0, cards: {}, deck: [], tix: 0,
            seen: now, till: N.of(0), tillMs: 0, away: null, buffs: [], ev: null, evNext: now + 2 * MIN, evN: 0, evBank: 0, evSeen: {},
            energy: { v: 30, at: now }, combo: { n: 0, at: 0 }, hype: 0,
            day: dateOf(now), orders: [], reroll: 1, week: weekOf(now), proj: { pts: 0, got: 0, gave: '' }, plaques: 0,
            cust: [], ach: [], fests: [], st: {}, news: [], flags: {}, locs: ['fair'], next: [], duos: [], pals: {}, stars: {}, here: {}, callAt: 0, hearts: 0, kept: 0, heartDay: null, race: Race.fresh(weekOf(now)), raceLast: null, debug: 0
        };
        return S;
    }
    const stat = (S, k) => S.st[k] || 0;
    const bump = (S, k, n) => { S.st[k] = stat(S, k) + (n === undefined ? 1 : n); };
    const grid = S => D.GRID[S.grid];
    const at = (S, p) => (p.at && S.stalls[p.at] && S.stalls[p.at].cell >= 0 ? p.at : null); // แผงในคลัง = ไม่มีใครยืน
    const placedIds = S => Object.keys(S.stalls).filter(id => S.stalls[id].cell >= 0);
    function staffLv(p) { let lv = 1; while (lv < D.STAFF_MAX_LV && p.xp >= D.STAFF_XP[lv + 1]) lv++; return lv; }
    const has = (S, feature) => S.fame.lv >= D.FEATURES[feature];
    function news(S, k, id, extra) {
        S.news.push(Object.assign({ k, id }, extra || {}));
        if (S.news.length > MAX_NEWS) S.news.shift();
    }

    // ---------- ถุงผลรวมทั้งตลาด ----------
    const staffPower = (S, p, G) => (.55 + .065 * staffLv(p)) * (.65 + .45 * p.mood / 100) * (1 + (G.staff || 0));
    const touching = (a, b) => Math.abs(a % D.COLS - b % D.COLS) + Math.abs(Math.floor(a / D.COLS) - Math.floor(b / D.COLS)) === 1;
    /** คู่หูที่ยืนติดกันอยู่ตอนนี้ */
    function duosOn(S) {
        const cell = id => { const p = S.staff[id], s = p && at(S, p); return s ? S.stalls[s].cell : -1; };
        return D.DUO_IDS.filter(id => { const a = cell(D.DUOS[id].who[0]), b = cell(D.DUOS[id].who[1]); return a >= 0 && b >= 0 && touching(a, b); });
    }
    const starCount = S => Object.keys(S.stars).reduce((n, loc) => n + S.stars[loc].length, 0);
    const palLv = n => D.PAL_STEPS.filter(x => n >= x).length;
    const palCount = S => Object.keys(S.pals).reduce((n, id) => n + palLv(S.pals[id]), 0);
    function bag(S) {
        const G = { flow: 0, price: 0, cap: 0, on: 0, off: 0, offcap: 0, tap: 0, emax: 0, regen: 0, combo: 0, gold: 0, goldlen: 0, mood: 0, xp: 0, event: 0, order: 0, ret: 0, good: 0, bad: 0, staff: 0, calm: 0, encore: 0, cheap: 0 };
        const put = (eff, m) => Object.keys(eff).forEach(k => { G[k] = (G[k] || 0) + eff[k] * m; });
        Object.keys(S.skills).forEach(id => put(D.SKILLS[id].eff, S.skills[id]));
        S.deck.forEach(id => put(D.CARDS[id].eff, 1 + .35 * ((S.cards[id] || 1) - 1)));
        Object.keys(S.staff).forEach(id => { const p = S.staff[id], all = D.STAFF[id].all; if (all && at(S, p)) put(all, staffPower(S, p, G)); });
        G.duos = duosOn(S);
        G.duos.forEach(id => { if (D.DUOS[id].all) put(D.DUOS[id].all, 1); });
        G.twist = twist(S);
        if (G.twist) { G.good = (1 + G.good) * (G.twist.good || 1) - 1; G.bad = (1 + Math.max(-1, G.bad)) * (G.twist.bad || 1) - 1; }
        G.flow += palCount(S) * D.PAL_FLOW + S.cust.length * .012 + S.plaques * .02;
        G.perm = S.rep * (1 + S.ach.length * .01) * (1 + starCount(S) * D.STAR_PERK) * heartMul(S);
        return G;
    }
    const tillCap = (S, G) => Math.round(Math.min(12 * HOUR, 2 * HOUR + Math.min(5 * HOUR, (S.fame.lv - 1) * 12 * MIN) + (G || bag(S)).offcap * MIN));
    const offEff = G => Math.min(1.15, .5 + G.off);

    // ---------- ทำเล: ผลต่อช่องและเวลา ----------
    function weatherAt(S, t) {
        const x = hash('w|' + S.look + '|' + Math.floor(t / (30 * MIN)));
        return x < .25 ? 'rain' : x < .45 ? 'wind' : 'clear';
    }
    const trainPassing = t => t % (30 * MIN) < 4 * MIN;
    const tideHigh = t => Math.floor(t / (3 * HOUR)) % 2 === 0;
    const planeLanding = t => t % (30 * MIN) < 10 * MIN;
    const isDay = t => { const h = hourOf(t); return h >= 6 && h < 18; };
    /** สภาพทำเลตอนนี้ (ให้ UI วาดฉากและไอคอน) */
    function scene(S, t) {
        const out = { loc: S.loc, phase: phaseAt(t).id, festival: (festivalAt(t) || {}).id || null, next: (Math.floor(t / (30 * MIN)) + 1) * 30 * MIN };
        if (S.loc === 'rail') out.state = trainPassing(t) ? 'train' : 'clear';
        else if (S.loc === 'float') out.state = tideHigh(t) ? 'high' : 'low';
        else if (S.loc === 'roof') { out.state = weatherAt(S, t); out.forecast = [1, 2, 3, 4].map(i => weatherAt(S, t + i * 30 * MIN)); }
        else if (S.loc === 'beach') out.state = isDay(t) ? 'day' : 'night';
        else if (S.loc === 'air') out.state = planeLanding(t) ? 'landing' : 'calm';
        else out.state = 'fair';
        return out;
    }
    function locMul(loc, env, cell, v, shelter) {
        const c = cell % D.COLS, r = Math.floor(cell / D.COLS), tag = x => v.tags.indexOf(x) >= 0;
        let d = 1, k = 1, p = 1;
        if (loc === 'fair') { if (D.STAGE_CELLS.indexOf(cell) >= 0) { d = 1.6; p = .88; } }
        else if (loc === 'rail') { if (c === 1) { d = 1.75; k = 1.15; if (env.state === 'train' && !shelter) d = 0; } else if (env.state === 'train') d = 1.35; }
        else if (loc === 'float') { if (env.state === 'high' ? r >= 2 : r < 2) { d = 1.55; k = 1.1; } }
        else if (loc === 'roof') {
            // มีที่กำบัง = หายเฉพาะข้อเสีย ข้อดีของฝนกับลมยังอยู่
            if (env.state === 'rain') { d = c === 0 ? 1.35 : shelter ? 1 : .6; if (tag('hot') || v.cat === 'service') d *= 1.3; }
            else if (env.state === 'wind') { if (tag('fabric') && !shelter) d = .65; if (v.cat === 'games') d = 1.25; }
        } else if (loc === 'beach') {
            if (env.state === 'day') { if (tag('cold')) d = 1.7; else if (tag('hot')) d = .7; if (r === 0) d *= 1.2; }
            else { if (tag('smoky') || tag('loud')) d = 1.5; else if (tag('cold')) d = .85; if (r >= 3) d *= 1.15; }
        } else if (loc === 'air') {
            d = env.state === 'landing' ? 1.1 : .55; p = 1.85;
            if (tag('smoky') || tag('smelly')) p *= .6;
        }
        return { d, k, p };
    }

    /** ช่องพิเศษประจำทำเล (ชื่ออยู่ที่ D.LOCS[loc].mark) */
    function markCell(loc, cell) {
        const c = cell % D.COLS, r = Math.floor(cell / D.COLS);
        return loc === 'fair' ? D.STAGE_CELLS.indexOf(cell) >= 0 : loc === 'rail' ? c === 1 : loc === 'roof' ? c === 0 : loc === 'beach' ? r === 0 : false;
    }
    const PLAIN = { tags: [], cat: '' };
    /**
     * ผลของทำเลต่อทุกช่องในตารางตอนนี้ (ยังไม่นับว่าแผงไหนยืน ดู stallAt)
     * [{ cell, mark: ชื่อช่องพิเศษ|null, d, k, p, mood: 'stop' | 'good' | 'bad' | 'plain' }]
     */
    function cellEffects(S, t) {
        const env = scene(S, t), g = grid(S), out = [];
        for (let r = 0; r < g.rows; r++) for (let c = 0; c < g.cols; c++) {
            const cell = r * D.COLS + c, m = locMul(S.loc, env, cell, PLAIN, false), v = m.d * m.k * m.p;
            const name = S.loc === 'float' ? (m.d > 1 ? D.LOCS.float.mark : null) : markCell(S.loc, cell) ? D.LOCS[S.loc].mark : null;
            out.push({ cell, mark: name, d: m.d, k: m.k, p: m.p, mood: !m.d ? 'stop' : S.loc === 'air' ? 'plain' : v > 1.01 ? 'good' : v < .99 ? 'bad' : 'plain' });
        }
        return out;
    }
    /** ผลของทำเลถ้าแผงนี้อยู่ช่องนี้ (ไม่นับคนกันฝน) → { d, k, p } ตัวคูณ */
    const stallAt = (S, id, cell, t) => locMul(S.loc, scene(S, t), cell, L.variant(id, S.stalls[id] ? S.stalls[id].spec : 0), false);

    // ---------- รายได้ ----------
    const tierOf = lv => { let n = 0; while (n < D.TIERS.length - 1 && lv >= D.TIERS[n + 1]) n++; return n; };
    function milestoneMul(lv) {
        let n = 0;
        while (n < D.MILESTONES.length && lv >= D.MILESTONES[n]) n++;
        if (lv >= 350) n += Math.floor((lv - 300) / 50);
        return Math.pow(2, n);
    }
    function nextMilestone(lv) {
        const m = D.MILESTONES.find(x => x > lv);
        return m || (Math.floor((lv - 300) / 50) + 1) * 50 + 300;
    }
    /** มูลค่าของแผงก่อนคิดคน/ราคา (หารค่าตั้งต้นของแผงออกแล้ว) */
    const rawOf = (id, lv) => D.STALLS[id].inc * lv * milestoneMul(lv);
    const bundle = lv => .006 + .013 * tierOf(lv);
    /** ความสามารถของพนักงานใช้กับแผงนี้ได้ไหม */
    const fits = (x, st, v) => x.cat === '*' || x.cat === st.cat || Boolean(x.tag && v.tags.indexOf(x.tag) >= 0);
    const layoutCache = new Map();
    function layoutOf(S, G) {
        const who = {}, items = [];
        Object.keys(S.staff).forEach(id => { const p = S.staff[id]; if (p.at) who[p.at] = D.STAFF[id].flag; });
        let sig = S.grid + '|' + G.good.toFixed(3) + '|' + G.bad.toFixed(3);
        D.STALL_IDS.forEach(id => {
            const s = S.stalls[id];
            if (!s || s.cell < 0) return;
            items.push({ id, spec: s.spec, cell: s.cell, flag: who[id] });
            sig += '|' + id + s.cell + '.' + s.spec + (who[id] === 'noNuisance' ? 'n' : '');
        });
        let lay = layoutCache.get(sig);
        if (!lay) {
            if (layoutCache.size > 400) layoutCache.clear();
            lay = L.evaluate(items, grid(S), { good: 1 + G.good, bad: Math.max(0, 1 + G.bad) });
            lay.items = items;
            layoutCache.set(sig, lay);
        }
        return lay;
    }
    /** ลูกค้าที่เดินอยู่ช่วงนี้ (เปลี่ยนทุกครึ่งชั่วโมง) */
    function crowd(S, t) {
        const slot = Math.floor(t / (30 * MIN));
        return S.cust.map(id => [hash('c|' + S.look + '|' + slot + '|' + id), id]).sort((a, b) => a[0] - b[0]).slice(0, 5).map(x => x[1]);
    }

    /**
     * รายได้ต่อวินาที ณ เวลา t · mode: 'on' อยู่หน้าจอ, 'off' ไม่อยู่, 'base' ปกติ (ไม่นับบัฟ ใช้ตีราคาเหตุการณ์และรางวัล)
     * คืน { total, people, stalls: { id: { inc, d, k, p, queue } } }
     */
    /** บัฟที่มีผลจริง ณ เวลา t: คีย์เดียวกันนับเฉพาะผลดีที่แรงสุดกับผลเสียที่แรงสุด → { คีย์: ตัวคูณ } */
    function buffsNow(S, t) {
        const up = {}, dn = {}, out = {};
        S.buffs.forEach(b => {
            if (b.until <= t) return;
            if (b.m >= 1) up[b.k] = Math.max(up[b.k] || 1, b.m); else dn[b.k] = Math.min(dn[b.k] || 1, b.m);
        });
        Object.keys(up).concat(Object.keys(dn)).forEach(k => { out[k] = (up[k] || 1) * (dn[k] || 1); });
        return out;
    }
    function rates(S, t, mode, bagIn) {
        const G = bagIn || bag(S), lay = layoutOf(S, G), ph = phaseAt(t), env = scene(S, t), loc = D.LOCS[S.loc], fest = festivalAt(t);
        let flow = (1 + G.flow) * (1 + .012 * lay.items.length), price = 1 + G.price, cap = 1 + G.cap, all = G.perm;
        const cat = {}, tag = {};
        Object.keys(D.CATS).forEach(c => { cat[c] = (ph.cat[c] || 1) * (loc.cat[c] || 1) * (1 + (G['cat.' + c] || 0)); });
        crowd(S, t).forEach(id => D.CUSTOMERS[id].likes.forEach(c => { cat[c] *= 1.05; }));
        if (fest) {
            flow *= (fest.flow || 1) * (fest.loc === S.loc ? 1.2 : 1); price *= fest.price || 1;
            Object.keys(fest.cat || {}).forEach(c => { cat[c] *= fest.cat[c]; });
        }
        const week = G.twist, likes = taste(S.loc, t);
        if (week) { flow *= week.flow || 1; price *= week.price || 1; Object.keys(week.cat || {}).forEach(c => { cat[c] *= week.cat[c]; }); }
        if (mode !== 'base') {
            const on = buffsNow(S, t);
            Object.keys(on).forEach(k => {
                if (k === 'all' || k === 'glow') all *= on[k]; else if (k === 'flow') flow *= on[k]; else if (k === 'price') price *= on[k]; else if (k === 'cap') cap *= on[k];
                else if (k === 'gold') { if (mode === 'on') all *= on[k]; }
                else if (k.slice(0, 4) === 'tag.') tag[k.slice(4)] = on[k];
                else tag['@' + k] = on[k]; // เหตุการณ์ของหมวด: คนมาจ่ายหนักขึ้น ไม่ติดเพดานความเร็ว
            });
        }
        if (mode === 'on') flow *= 1 + G.on;
        if (mode === 'off') all *= offEff(G);
        flow = Math.max(.2, flow); price = Math.max(.2, price);

        const who = {}, stalls = {};
        Object.keys(S.staff).forEach(id => { const p = S.staff[id]; if (p.at) who[p.at] = { def: D.STAFF[id], pow: staffPower(S, p, G), duo: G.duos.indexOf(D.STAFF[id].duo) >= 0 ? D.DUOS[D.STAFF[id].duo] : null }; });
        let total = 0, people = 0, worth = 0;
        lay.items.forEach(it => {
            const st = D.STALLS[it.id], s = S.stalls[it.id], a = lay.at[it.id], v = L.variant(it.id, it.spec), w = who[it.id];
            const sp = it.spec ? st.specs[it.spec - 1].eff : null;
            const cover = w && w.duo && w.duo.flag === 'cover';
            let shelter = cover || (w && w.def.flag === 'shelter'), d = st.d * flow * cat[st.cat] * (1 + a.d), k = st.k * cap * (1 + a.k) * (1 + .14 * tierOf(s.lv)), p = price * (1 + a.p);
            if (sp) { d *= 1 + (sp.d || 0); k *= 1 + (sp.k || 0); p *= 1 + (sp.p || 0); }
            if (w) {
                const x = w.def, f = w.pow, both = w.duo && w.duo.both;
                if (fits(x, st, v)) { d *= 1 + (x.self.d || 0) * f; k *= 1 + (x.self.k || 0) * f; p *= 1 + (x.self.p || 0) * f; }
                if (both) { d *= 1 + (both.d || 0); k *= 1 + (both.k || 0); p *= 1 + (both.p || 0); }
            }
            let ring = null;
            a.near.forEach(o => {
                const y = who[o];
                if (!y) return;
                if (y.duo && y.duo.ring) ring = y.duo.ring; // อยู่ข้างทั้งสองคนก็นับครั้งเดียว
                if (y.def.flag === 'shelter') shelter = true;
                if (y.def.aura) { d *= 1 + (y.def.aura.d || 0) * y.pow; k *= 1 + (y.def.aura.k || 0) * y.pow; p *= 1 + (y.def.aura.p || 0) * y.pow; }
            });
            if (ring) d *= 1 + (ring.d || 0);
            let td = 0;
            v.tags.forEach(x => { td += (ph.tag[x] || 0) + (fest && fest.tag && fest.tag[x] || 0); if (tag[x]) p *= tag[x]; });
            if (tag['@' + st.cat]) p *= tag['@' + st.cat];
            d *= Math.max(.3, 1 + td);
            const lm = locMul(S.loc, env, it.cell, v, shelter);
            d *= lm.d; k *= lm.k; p *= lm.p;
            if (it.spec) p *= st.specs[it.spec - 1].kind === likes[st.cat] ? D.TASTE_RIGHT : D.TASTE_WRONG;
            if (G.calm && d < k * 1.5) p *= 1 + G.calm;
            let sold = L.served(d, k);
            if (w && (cover || w.def.flag === 'spill')) sold += .45 * clamp(w.pow, 0, 1.4) * Math.max(0, d - sold);
            stalls[it.id] = { inc: 0, d, k, p, queue: k > 0 ? d / k : 0, sold };
            people += sold;
            worth += rawOf(it.id, s.lv);
        });
        // ซื้อพ่วง: คนที่มาเพราะแผงดังเดินแวะแผงอื่นด้วย แผงเล็กที่แต่งร้านดี (tier สูง) จึงมีความหมายตลอดเกม
        lay.items.forEach(it => {
            const x = stalls[it.id], lv = S.stalls[it.id].lv;
            x.inc = (rawOf(it.id, lv) + worth * bundle(lv)) * x.sold * x.p * all;
            total += x.inc;
        });
        return { total, people, stalls, pairs: lay.pairs, bad: lay.bad };
    }
    /** เงินเท่ารายได้ปกติ n นาที (ช่วงแรกของทำเลใหม่ย่อลงตามเวลาที่เล่น ไม่ให้เหตุการณ์แรกข้ามทั้งเกม) */
    function minutesWorth(S, n, t, floor) {
        const ramp = clamp((t - S.locAt) / (2 * HOUR), .12, 1);
        return N.of(Math.max(5, n * 60 * ramp * Math.max(floor || 0, rates(S, t, 'base').total)));
    }
    /** ราคาที่ต้องจ่าย: อิงรายได้สูงสุดช่วงหลัง (S.ref) เก็บแผงเข้าคลังก่อนจ่ายก็ไม่ถูกลง */
    const priceOf = (S, n, t) => minutesWorth(S, n, t, S.ref);

    // ---------- ราคา ----------
    const cheap = S => ((twist(S) || {}).cheap || 1) * (1 - cardCheap(S));
    const cardCheap = S => Math.min(.3, S.deck.reduce((x, id) => x + (D.CARDS[id].eff.cheap || 0) * (1 + .35 * ((S.cards[id] || 1) - 1)), 0));
    /** ราคาซื้อ n เลเวลต่อจากเลเวล lv */
    function costOf(S, id, lv, n) {
        const st = D.STALLS[id], l = Math.log10(st.g);
        const total = N.pow10(Math.log10(st.cost * cheap(S)) + lv * l);
        if (n === 1) return total;
        return N.mul(total, N.mul(N.sub(N.pow10(n * l), [1, 0]), 1 / (st.g - 1)));
    }
    function maxBuy(S, id, limit) {
        const lv = S.stalls[id] ? S.stalls[id].lv : 0, st = D.STALLS[id], top = Math.min(limit || D.MAX_LEVEL, D.MAX_LEVEL - lv);
        if (top <= 0 || !N.gte(S.cash, costOf(S, id, lv, 1))) return 0;
        const x = N.add(N.mul(N.mul(S.cash, st.g - 1), N.pow10(-N.log10(costOf(S, id, lv, 1)))), [1, 0]);
        let n = clamp(Math.floor(N.log10(x) / Math.log10(st.g) + 1e-6), 1, top);
        while (n > 1 && !N.gte(S.cash, costOf(S, id, lv, n))) n--;
        return n;
    }
    const gridCost = S => (S.grid + 1 < D.GRID.length ? N.mul(N.of(D.GRID[S.grid + 1].cost), cheap(S)) : null);
    /** เปิดแผงใหม่ได้ล่วงหน้าไม่เกินสองแผงจากที่มี */
    const stallOpen = (S, id) => own(S.stalls, id) || D.STALLS[id].index <= Object.keys(S.stalls).length + 1;
    function freeCell(S) {
        const used = {}, g = grid(S);
        placedIds(S).forEach(id => { used[S.stalls[id].cell] = 1; });
        for (let r = 0; r < g.rows; r++) for (let c = 0; c < g.cols; c++) if (!used[r * D.COLS + c]) return r * D.COLS + c;
        return -1;
    }

    // ---------- เลเวลตลาด ----------
    function addFame(S, xp) {
        if (S.fame.lv >= D.MAX_FAME) return;
        S.fame.xp += xp;
        while (S.fame.lv < D.MAX_FAME && S.fame.xp >= D.fameNeed(S.fame.lv)) {
            S.fame.xp -= D.fameNeed(S.fame.lv);
            S.fame.lv++;
            news(S, 'fame', S.fame.lv);
            Object.keys(D.FEATURES).forEach(f => { if (D.FEATURES[f] === S.fame.lv) { news(S, 'feature', f); if (f === 'events') S.evNext = Math.max(S.evNext, S.t + 30 * 1000); } });
            if (has(S, 'orders') && !S.orders.length) dealOrders(S);
        }
        if (S.fame.lv >= D.MAX_FAME) S.fame.xp = 0;
    }
    const skillPoints = S => Math.max(0, S.fame.lv - D.FEATURES.skills + 1);
    const spent = (S, branch) => Object.keys(S.skills).reduce((n, id) => n + (!branch || D.SKILLS[id].branch === branch ? S.skills[id] : 0), 0);

    // ---------- เงื่อนไขและรางวัล ----------
    function measure(S, key) {
        switch (key) {
            case 'maxLv': return Math.max(stat(S, 'maxLv'), 0);
            case 'stallsN': return stat(S, 'stallsN');
            case 'grid': return stat(S, 'grid');
            case 'staffN': return Object.keys(S.staff).length;
            case 'staffLv': return Object.keys(S.staff).reduce((m, id) => Math.max(m, staffLv(S.staff[id])), 0);
            case 'working': return Object.keys(S.staff).filter(id => at(S, S.staff[id])).length;
            case 'duosN': return S.duos.length;
            case 'starsN': return starCount(S);
            case 'custN': return S.cust.length;
            case 'pairs': return layoutOf(S, bag(S)).pairs;
            case 'tidy': { const l = layoutOf(S, bag(S)); return l.bad ? 0 : l.items.length; }
            case 'evKinds': return Object.keys(S.evSeen).length;
            case 'moves': return S.moves;
            case 'cardsN': return Object.keys(S.cards).length;
            case 'fests': return S.fests.length;
            case 'offH': return Math.floor(stat(S, 'offMs') / HOUR);
            default: return stat(S, key);
        }
    }
    function needMet(S, need, t) {
        if (need.fame) return S.fame.lv >= need.fame;
        if (need.stall) return Boolean(S.stalls[need.stall] && S.stalls[need.stall].lv >= (need.lv || 1));
        if (need.loc) return S.loc === need.loc;
        if (need.stat) return measure(S, need.stat) >= need.n;
        if (need.cat) return placedIds(S).filter(id => D.STALLS[id].cat === need.cat).length >= need.n;
        if (need.tag) return placedIds(S).filter(id => L.variant(id, S.stalls[id].spec).tags.indexOf(need.tag) >= 0).length >= need.n;
        if (need.phase) return phaseAt(t).id === need.phase && t - S.seen < ONLINE_MS && S.fame.lv >= 3;
        if (need.festival) return Boolean(festivalAt(t));
        if (need.placed) return placedIds(S).length >= need.placed;
        if (need.skill) return spent(S, need.skill) >= need.n;
        if (need.custN) return S.cust.length >= need.custN;
        return false; // need.event มาจากเหตุการณ์เท่านั้น
    }
    function hire(S, id) {
        if (S.staff[id]) return false;
        S.staff[id] = { xp: 0, at: null, mood: 80 };
        news(S, 'staff', id);
        return true;
    }
    function meet(S, id) {
        if (S.cust.indexOf(id) >= 0) return false;
        S.cust.push(id);
        news(S, 'cust', id);
        return true;
    }
    /** ความคืบหน้าของเป้าดาว { now, n } (D.LOCS[loc].stars[i].need) */
    function starProgress(S, need, t) {
        const ids = placedIds(S), n = x => ({ now: x, n: need.n || need.cells || need.pairs || need.right || need.stalls || need.duos });
        if (need.cells) return n(ids.filter(id => markCell(S.loc, S.stalls[id].cell)).length);
        if (need.cat) return n(ids.filter(id => D.STALLS[id].cat === need.cat).length);
        if (need.tag) return n(ids.filter(id => L.variant(id, S.stalls[id].spec).tags.indexOf(need.tag) >= 0).length);
        if (need.pairs) return n(measure(S, 'pairs'));
        if (need.stalls) return n(ids.length);
        if (need.duos) return n(duosOn(S).length);
        if (need.here) return n(stat(S, need.here) - (S.here[need.here] || 0));
        const likes = taste(S.loc, t);
        return n(ids.filter(id => { const s = S.stalls[id], st = D.STALLS[id]; return s.spec && st.specs[s.spec - 1].kind === likes[st.cat]; }).length);
    }
    /** ตรวจของที่ปลดล็อกได้ — เรียกหลังทุกการกระทำและทุกขอบ 10 นาที */
    function settle(S, t) {
        S.st.stallsN = Math.max(stat(S, 'stallsN'), Object.keys(S.stalls).length);
        S.st.grid = Math.max(stat(S, 'grid'), S.grid);
        const fest = festivalAt(t);
        if (fest && t - S.seen < ONLINE_MS && S.fests.indexOf(fest.id) < 0) S.fests.push(fest.id);
        if (has(S, 'staff')) Object.keys(D.STAFF).forEach(id => { if (!S.staff[id] && needMet(S, D.STAFF[id].need, t)) hire(S, id); });
        Object.keys(D.CUSTOMERS).forEach(id => { if (S.cust.indexOf(id) < 0 && needMet(S, D.CUSTOMERS[id].when, t)) { meet(S, id); addFame(S, 10); } });
        Object.keys(E.ACHIEVEMENTS).forEach(id => {
            const a = E.ACHIEVEMENTS[id];
            if (S.ach.indexOf(id) >= 0 || measure(S, a.stat) < a.n) return;
            S.ach.push(id);
            S.tix += E.ACH_REWARD.tix;
            news(S, 'ach', id);
            addFame(S, E.ACH_REWARD.fame);
        });
        duosOn(S).forEach(id => { if (S.duos.indexOf(id) < 0) { S.duos.push(id); news(S, 'duo', id); addFame(S, 20); } });
        D.LOCS[S.loc].stars.forEach((x, i) => {
            const got = S.stars[S.loc] || (S.stars[S.loc] = []);
            if (got.indexOf(i) >= 0) return;
            const v = starProgress(S, x.need, t);
            if (v.now < v.n) return;
            got.push(i);
            S.tix += D.STAR_REWARD.tix;
            news(S, 'star', S.loc, { lv: i + 1 });
            addFame(S, D.STAR_REWARD.fame);
        });
        S.orders.forEach(o => { if (!o.done && orderProgress(S, o) >= o.n) { o.done = 1; news(S, 'order', o.id); } });
    }

    // ---------- ออร์เดอร์ / โปรเจกต์ ----------
    function orderProgress(S, o) {
        const def = E.ORDERS[o.id];
        return Math.max(0, Math.min(o.n, def.state ? measure(S, def.state) : stat(S, def.stat) - o.from));
    }
    function makeOrder(S, salt, taken) {
        const ids = Object.keys(E.ORDERS).filter(id => taken.indexOf(id) < 0 && (id !== 'golds' || has(S, 'golden')) && (id !== 'team' || Object.keys(S.staff).length >= 3));
        const id = ids[Math.floor(hash('o|' + S.look + '|' + salt) * ids.length)], def = E.ORDERS[id];
        let n = def.n(S.fame.lv);
        if (def.state === 'working') n = Math.min(n, Object.keys(S.staff).length, 12);
        return { id, n, from: def.stat ? stat(S, def.stat) : 0, done: 0, got: 0 };
    }
    function dealOrders(S) {
        S.orders = [];
        for (let i = 0; i < 3; i++) S.orders.push(makeOrder(S, S.day + '|' + i, S.orders.map(o => o.id)));
        S.reroll = 1;
    }
    function payOrder(S, o, t) {
        const G = bag(S), m = 1 + G.order, R = E.ORDER_REWARD;
        o.got = 1;
        const cash = N.mul(minutesWorth(S, R.cash, t), m);
        earn(S, cash);
        S.tix += R.tix;
        bump(S, 'orders');
        addFame(S, Math.round(R.fame * m));
        addProject(S, R.proj);
        return { cash, tix: R.tix };
    }
    function addProject(S, n) {
        if (!has(S, 'project')) return;
        S.proj.pts += n;
        while (S.proj.got < E.PROJECT_STAGES.length && S.proj.pts >= E.PROJECT_STAGES[S.proj.got].at) {
            const r = E.PROJECT_STAGES[S.proj.got++];
            S.tix += r.tix;
            if (r.plaque) { S.plaques = Math.min(20, S.plaques + 1); bump(S, 'projects'); }
            news(S, 'project', S.proj.got);
            addFame(S, r.fame);
        }
    }
    /**
     * รู้ใจลูกค้า: ปิดวันด้วยแผงเลเวล 50+ ที่เลือกทางถูกใจย่าน ครบทุกแผงและไม่น้อยกว่าครึ่งของแผงที่มี 3 ดวง, 3 ใน 4 = 2, ครึ่งหนึ่ง = 1 (ต้องมีอย่างน้อย 3 แผง)
     * แผงในคลังนับด้วย เก็บแผงที่เลือกผิดไปซ่อนไม่ได้ · หัวใจติดตัวถาวร ไม่มีวันลด
     */
    function heartsToday(S, t) {
        const ids = Object.keys(S.stalls).filter(id => S.stalls[id].lv >= D.SPEC_LEVEL), like = taste(S.loc, t === undefined ? S.t : t);
        const right = ids.filter(id => S.stalls[id].spec && D.STALLS[id].specs[S.stalls[id].spec - 1].kind === like[D.STALLS[id].cat]).length, part = ids.length ? right / ids.length : 0, half = Math.ceil(Object.keys(S.stalls).length / 2);
        const now = ids.length < D.HEART_MIN ? 0 : part === 1 && right >= half ? 3 : part >= .75 ? 2 : part >= .5 ? 1 : 0;
        return { got: Math.max(now, S.kept), right, of: ids.length, need: D.HEART_MIN, half, total: S.hearts, mul: heartMul(S) };
    }
    const heartMul = S => Math.pow(D.HEART_PERK, S.hearts);
    function rollDay(S, t) {
        const day = dateOf(t);
        if (day !== S.day) {
            if (dateOf(S.seen) === S.day) { // เฉพาะวันที่เปิดตลาด · รสนิยมของวันที่เพิ่งจบ (เที่ยงคืนวันอาทิตย์ยังเป็นสัปดาห์เก่า)
                const h = heartsToday(S, Date.parse(S.day + 'T00:00:00Z') - TZ);
                S.hearts = Math.min(D.HEART_CAP, S.hearts + h.got);
                S.heartDay = { day: S.day, got: h.got, right: h.right, of: h.of };
            }
            S.kept = 0;
            S.orders.forEach(o => { if (o.done && !o.got) { payOrder(S, o, t); news(S, 'orderauto', o.id); } }); // ลืมกดรับก็ไม่หาย
            S.day = day;
            if (has(S, 'orders')) dealOrders(S);
        }
        const week = weekOf(t);
        if (week !== S.week) { S.week = week; S.proj = { pts: 0, got: 0, gave: '' }; if (has(S, 'twist')) news(S, 'week', week); }
        if (S.race.week !== week) {
            if (S.race.night > 0) S.raceLast = { week: S.race.week, value: S.race.value, night: S.race.night, debug: S.race.debug || 0 };
            S.race = Race.fresh(week);
        }
    }
    const projectOf = S => E.PROJECTS[Math.floor(hash('p|' + S.week) * E.PROJECTS.length)];

    // ---------- เหตุการณ์ ----------
    function choiceOpen(S, ch) {
        if (ch.once && S.staff[ch.once]) return false;
        if (ch.needFame && S.fame.lv < ch.needFame) return false;
        return true;
    }
    function choiceNeed(S, need) {
        if (!need) return true;
        if (need.staff) return Boolean(S.staff[need.staff]);
        if (need.staffN) return Object.keys(S.staff).length >= need.staffN;
        if (need.stall) return Boolean(S.stalls[need.stall] && S.stalls[need.stall].cell >= 0);
        return needMet(S, need, S.t);
    }
    function pickEvent(S, salt, t) {
        let list = E.EVENT_IDS.filter(id => {
            const e = E.EVENTS[id];
            return !e.chain && S.fame.lv >= (e.fame || 0) && (!e.loc || e.loc === S.loc) && (!e.need || choiceNeed(S, e.need)) && S.lastEv !== id;
        });
        if (t - S.born < 30 * MIN) { const unseen = list.filter(id => !S.evSeen[id]); if (unseen.length) list = unseen; } // ครึ่งชั่วโมงแรกไม่เล่าเรื่องซ้ำ
        const weight = id => E.EVENTS[id].w * (S.evSeen[id] ? 1 / (1 + .15 * Math.min(12, S.evSeen[id])) : 3);
        let x = hash('e|' + S.seed + '|' + salt) * list.reduce((n, id) => n + weight(id), 0);
        for (const id of list) { x -= weight(id); if (x < 0) return id; }
        return list[list.length - 1];
    }
    function spawn(S, t, id) {
        S.ev = { id, at: t, until: t + 12 * HOUR, n: S.evN++ };
        S.lastEv = id;
    }
    function maybeSpawn(S, t) {
        if (S.seed == null || S.ev || !has(S, 'events') || t < S.evNext || !placedIds(S).length) return;
        const i = S.next.findIndex(x => x.at <= t); // เรื่องที่เคยเลือกไว้มาก่อนเรื่องใหม่
        spawn(S, t, i >= 0 ? S.next.splice(i, 1)[0].id : pickEvent(S, S.evN, t));
    }
    function scheduleEvent(S, t) {
        // ครึ่งชั่วโมงแรกของผู้เล่นใหม่: เรื่องใหม่ทุกราว 2 นาที แล้วค่อยๆ ห่างเป็นครึ่งชั่วโมง
        const early = t - S.born < 30 * MIN ? .06 : Math.min(1, .1 + stat(S, 'events') * .025);
        S.evNext = t + (S.evBank > 0 ? 5000 : Math.round((24 + 16 * hash('g|' + S.seed + '|' + S.evN)) * early * MIN));
        if (S.evBank > 0) S.evBank--;
    }
    function grant(S, fx, t) {
        const G = bag(S), got = [];
        fx.forEach(f => {
            if (f.cash) { const c = N.mul(minutesWorth(S, f.cash * E.SCALE, t), 1 + G.event); earn(S, c); got.push({ cash: c }); }
            if (f.buff) {
                const m = f.buff[1], boost = m > 1 ? 1 + (m - 1) * (1 + G.event) : m;
                addBuff(S, f.buff[0], boost, t + f.buff[2] * E.SCALE * MIN, 'ev');
                got.push({ buff: [f.buff[0], boost, f.buff[2] * E.SCALE] });
            }
            if (f.tix) { S.tix += f.tix; got.push({ tix: f.tix }); }
            if (f.fame) { const x = Math.round(f.fame * (1 + G.event)); addFame(S, x); got.push({ fame: x }); }
            if (f.mood) Object.keys(S.staff).forEach(id => { S.staff[id].mood = clamp(S.staff[id].mood + f.mood, 10, 100); });
            if (f.mood) got.push({ mood: f.mood });
            if (f.xp) { Object.keys(S.staff).forEach(id => gainXp(S, id, f.xp)); got.push({ xp: f.xp }); }
            if (f.lvl) {
                const id = placedIds(S).sort((a, b) => S.stalls[a].lv - S.stalls[b].lv || D.STALLS[b].index - D.STALLS[a].index)[0];
                if (id) { levelUp(S, id, f.lvl); got.push({ lvl: f.lvl, s: id }); }
            }
            if (f.proj) { if (has(S, 'project')) addProject(S, f.proj); else addFame(S, f.proj); got.push({ proj: f.proj }); }
            if (f.staff) { hire(S, f.staff); got.push({ staff: f.staff }); }
        });
        return got;
    }
    function addBuff(S, k, m, until, src) {
        const weaker = (a, b) => a.k === b.k && (a.m >= 1) === (b.m >= 1) && (a.m >= 1 ? a.m <= b.m : a.m >= b.m) && a.until <= b.until;
        const me = { k, m, until, src };
        if (S.buffs.some(b => weaker(me, b))) return;
        S.buffs = S.buffs.filter(b => !weaker(b, me));
        const same = S.buffs.find(b => b.k === k && b.src === src);
        if (same && Math.abs(same.m - m) < 1e-9) { same.until = Math.max(same.until, until); return; }
        S.buffs.push(me);
        if (S.buffs.length > MAX_BUFFS) S.buffs.shift();
    }

    // ---------- เงิน / แผง / พนักงาน ----------
    function earn(S, x) { S.cash = N.add(S.cash, x); S.life = N.add(S.life, x); S.total = N.add(S.total, x); }
    function levelUp(S, id, n) {
        const s = S.stalls[id], from = s.lv;
        s.lv = Math.min(D.MAX_LEVEL, s.lv + n);
        S.st.maxLv = Math.max(stat(S, 'maxLv'), s.lv);
        D.MILESTONES.forEach(m => { if (from < m && s.lv >= m) { news(S, 'milestone', id, { lv: m }); addFame(S, 4 + Math.round(Math.sqrt(m) * 2)); } });
        for (let m = 350; m <= s.lv; m += 50) if (from < m) { news(S, 'milestone', id, { lv: m }); addFame(S, 40); }
    }
    function gainXp(S, id, hours) {
        const p = S.staff[id], before = staffLv(p);
        p.xp = Math.min(D.STAFF_XP[D.STAFF_MAX_LV], Math.round((p.xp + hours) * 1e6) / 1e6);
        if (staffLv(p) > before) news(S, 'staffup', id, { lv: staffLv(p) });
    }
    function moodTarget(S, id, G, lay) {
        const p = S.staff[id], x = D.STAFF[id];
        if (!p.at) return 100;
        const st = D.STALLS[p.at], v = L.variant(p.at, S.stalls[p.at].spec);
        const right = fits(x, st, v);
        const bad = lay.at[p.at] ? lay.at[p.at].hits.filter(h => !h.good).length : 0;
        return clamp((right ? 72 : 48) - bad * 8 + G.mood, 15, 100);
    }
    function onBlock(S, t) {
        rollDay(S, t);
        const G = bag(S), lay = layoutOf(S, G), mentors = [];
        Object.keys(S.staff).forEach(id => { if (S.staff[id].at && D.STAFF[id].flag === 'mentor') mentors.push(S.staff[id].at); });
        Object.keys(S.staff).forEach(id => {
            const p = S.staff[id];
            p.mood = Math.round((p.mood + (moodTarget(S, id, G, lay) - p.mood) * .07) * 1e4) / 1e4;
            if (p.at && lay.at[p.at]) gainXp(S, id, (1 + G.xp) / 6 * (lay.at[p.at].near.some(n => mentors.indexOf(n) >= 0) ? 2 : 1));
        });
        if (S.ev && S.ev.until <= t) { S.ev = null; if (S.seed != null) scheduleEvent(S, t); else S.evNext = null; }
        S.buffs = S.buffs.filter(b => b.until > t);
        settle(S, t);
        S.ref = Math.max((S.ref || 0) * .97, rates(S, t, 'base').total);
    }

    // ---------- เดินเวลา ----------
    const online = (S, t) => t < S.seen + ONLINE_MS;
    /** หายไปหลายวัน: กล่องเงินเต็มไปนานแล้ว ข้ามช่วงกลาง แต่ประสบการณ์พนักงานยังได้ครบ (จำกัดงานต่อคำขอ) */
    function leap(S, to) {
        const ms = to - S.t, G = bag(S);
        Object.keys(S.staff).forEach(id => { if (at(S, S.staff[id])) gainXp(S, id, ms / HOUR * (1 + G.xp)); });
        if (S.away) S.away.ms += ms;
        bump(S, 'offMs', ms);
        S.t = to;
        rollDay(S, to);
    }
    /** เดินเวลาถึง now · คืน S */
    function advance(S, now) {
        if (!(now > S.t)) return S;
        if (now - S.t > LONG_MS) { advance(S, S.t + DAY); leap(S, Math.floor((now - DAY) / BLOCK) * BLOCK); }
        let G = null, on = null, key = '', rate = null;
        while (S.t < now) {
            const t = S.t;
            G = G || bag(S);
            const isOn = online(S, t), cap = tillCap(S, G);
            let next = Math.min(now, (Math.floor(t / BLOCK) + 1) * BLOCK);
            const cut = x => { if (x > t && x < next) next = x; };
            if (isOn) cut(S.seen + ONLINE_MS);
            S.buffs.forEach(b => cut(b.until));
            if (!S.ev && S.evNext) cut(S.evNext);
            if (S.loc === 'rail') cut(Math.floor(t / (30 * MIN)) * 30 * MIN + 4 * MIN);
            const dt = next - t, paid = isOn ? dt : Math.min(dt, Math.max(0, cap - S.tillMs)); // กล่องเต็มกลางช่วง = คิดถึงแค่ตอนเต็ม
            if (paid > 0) {
                const k = isOn + '|' + Math.floor(t / BLOCK) + '|' + (S.loc === 'rail' && trainPassing(t)) + '|' + S.buffs.filter(b => b.until > t).length;
                if (!rate || k !== key) { rate = rates(S, t, isOn ? 'on' : 'off', G); key = k; }
                const got = N.of(rate.total * paid / 1000);
                if (isOn) earn(S, got);
                else {
                    S.till = N.add(S.till, got);
                    S.tillMs += paid;
                }
                bump(S, 'served', rate.people * paid / 10000);
            }
            if (!isOn) {
                if (!S.away) S.away = { from: t, ms: 0 };
                S.away.ms += dt;
                bump(S, 'offMs', dt);
            }
            S.t = next;
            if (next % BLOCK === 0) { onBlock(S, next); G = null; rate = null; }
            if (!S.ev && S.evNext && next >= S.evNext) maybeSpawn(S, next);
        }
        return S;
    }
    /** ได้ยินจาก client (เรียกหลัง advance) */
    function touch(S, now) {
        if (S.away && S.away.ms < AWAY_MIN) { // หลุดแป๊บเดียว: เก็บให้เลย ไม่ต้องมีหน้าจอต้อนรับ
            earn(S, S.till);
            S.till = N.of(0); S.tillMs = 0; S.away = null;
        }
        else if (S.away && now - S.seen > ONLINE_MS) S.evBank = Math.min(2, Math.max(S.evBank, Math.floor(S.away.ms / (2 * HOUR)))); // เรื่องที่เกิดตอนไม่อยู่ รอให้ตัดสินใจต่อกัน
        if (now - S.seen > TIX_AWAY) crowd(S, now).forEach(id => { // กลับมาเปิดตลาด: คนที่เดินอยู่สนิทขึ้น
            const lv = palLv(S.pals[id] || 0);
            S.pals[id] = Math.min(999, (S.pals[id] || 0) + 1);
            if (palLv(S.pals[id]) > lv) { news(S, 'pal', id, { lv: lv + 1 }); S.tix += D.PAL_REWARD.tix; addFame(S, D.PAL_REWARD.fame); }
        });
        S.seen = now;
    }
    /** ตัวเลือกตอนกลับมา: เงินสดเสมอ + อีกสองแบบหมุนเวียน */
    function returnChoices(S) {
        if (!S.away || S.away.ms < AWAY_MIN) return [];
        const all = ['crowd', 'team', 'tix'], skip = Math.floor(hash('r|' + S.look + '|' + stat(S, 'collects')) * 3);
        return ['cash'].concat(all.filter((x, i) => i !== skip && (x !== 'tix' || S.away.ms >= TIX_AWAY)));
    }
    function returnPreview(S) {
        const G = bag(S), ms = S.tillMs, h = ms / HOUR;
        return { cash: .3 + G.ret, crowdMin: Math.round(clamp(ms / MIN / 3.2, 3, 60) * (1 + G.ret)), mood: 30, xp: Math.round((1 + h / 2) * (1 + G.ret) * 10) / 10, tix: Math.max(1, Math.round((h / 3) * (1 + G.ret))) };
    }

    // ---------- พลังเสียง ----------
    const energyMax = G => 60 + G.emax;
    function energyNow(S, t, G) { return Math.min(energyMax(G), S.energy.v + (t - S.energy.at) / ENERGY_MS * (1 + G.regen)); }

    // ---------- ย้ายทำเล ----------
    const moveNeed = S => (S.moves < D.MOVE_LOG.length ? D.MOVE_LOG[S.moves] : D.MOVE_LOG[D.MOVE_LOG.length - 1] + (S.moves - D.MOVE_LOG.length + 1) * D.MOVE_LOG_STEP);
    /** ย้ายไปไหนได้: ทำเลที่ยังไม่เคยไปสองแห่งถัดไปก่อน ไปครบแล้วค่อยเลือกได้ทุกแห่ง (รวมที่ยืนอยู่ไว้ในรายการด้วย) */
    function locsOpen(S) {
        const fresh = D.LOC_IDS.filter(id => S.locs.indexOf(id) < 0);
        return fresh.length >= 2 ? [S.loc].concat(fresh.slice(0, 2)) : D.LOC_IDS.slice();
    }
    const moveGain = S => 4.5 + 1.5 * clamp(N.log10(S.life) - moveNeed(S), 0, 2);
    function cardOffer(S) {
        return D.CARD_IDS.filter(id => (S.cards[id] || 0) < D.CARD_MAX).map(id => [hash('k|' + S.look + '|' + S.moves + '|' + id), id]).sort((a, b) => a[0] - b[0]).slice(0, 3).map(x => x[1]);
    }

    // ---------- การกระทำ ----------
    const ERRORS = {
        bad: 'คำสั่งนี้ไม่ถูกต้อง', cash: 'เงินยังไม่พอ', tix: 'ตั๋วตลาดยังไม่พอ', locked: 'ยังไม่ปลดล็อก', max: 'เต็มที่แล้ว', full: 'ช่องเต็มแล้ว',
        none: 'ตอนนี้ยังไม่มีให้ทำ', need: 'ยังไม่ครบเงื่อนไขของตัวเลือกนี้', wait: 'รออีกสักพักแล้วลองใหม่', done: 'รับไปแล้ว', points: 'แต้มทักษะยังไม่พอ',
        energy: 'พักเสียงแป๊บหนึ่ง', hype: 'เสียงเชียร์ยังไม่เต็ม', rerolled: 'วันนี้เปลี่ยนใบไปแล้ว', gave: 'วันนี้ช่วยไปแล้ว', life: 'ยอดขายยังไม่ถึงเป้าย้าย', race_done: 'สัปดาห์นี้เล่นครบ 14 คืนแล้ว', race_wait: 'พรุ่งนี้เปิดได้อีก 2 คืน', race_empty: 'วางแผงก่อนเปิดตลาด'
    };
    const int = (x, a, b) => Number.isInteger(x) && x >= a && x <= b;
    const isStall = x => typeof x === 'string' && own(D.STALLS, x);
    const ok = extra => Object.assign({ ok: true }, extra || {});
    const no = code => ({ ok: false, code });

    const ACTIONS = {
        /** { s, n: 1-1000 | 'max', cell? } ซื้อเลเวล (แผงใหม่ = เลเวลแรก) เงินไม่พอครบ n ก็ซื้อเท่าที่ได้ */
        buy(S, x) {
            if (!isStall(x.s) || !(x.n === 'max' || x.n === undefined || int(x.n, 1, 1000))) return no('bad');
            if (!stallOpen(S, x.s)) return no('locked');
            const fresh = !S.stalls[x.s], lv = fresh ? 0 : S.stalls[x.s].lv;
            if (lv >= D.MAX_LEVEL) return no('max');
            if (fresh && freeCell(S) < 0) return no('full');
            const n = maxBuy(S, x.s, x.n === 'max' ? D.MAX_LEVEL : x.n || 1);
            if (!n) return no('cash');
            S.cash = N.sub(S.cash, costOf(S, x.s, lv, n));
            if (fresh) {
                const taken = placedIds(S).some(id => S.stalls[id].cell === x.cell);
                S.stalls[x.s] = { lv: 0, cell: x.cell !== undefined && L.inGrid(x.cell, grid(S)) && !taken ? x.cell : freeCell(S), spec: 0 };
                news(S, 'stall', x.s);
                addFame(S, 12 + D.STALLS[x.s].index * 2);
            }
            levelUp(S, x.s, n);
            bump(S, 'levels', n);
            bump(S, 'lv_' + D.STALLS[x.s].cat, n);
            return ok({ n, lv: S.stalls[x.s].lv, cell: S.stalls[x.s].cell });
        },
        /** { s, cell } ย้าย/สลับ · cell -1 = เก็บเข้าคลัง */
        place(S, x) {
            if (!isStall(x.s) || !S.stalls[x.s] || !(x.cell === -1 || L.inGrid(x.cell, grid(S)))) return no('bad');
            const me = S.stalls[x.s];
            if (me.cell === x.cell) return ok({ same: true });
            const other = x.cell < 0 ? null : placedIds(S).find(id => S.stalls[id].cell === x.cell);
            if (other) S.stalls[other].cell = me.cell;
            me.cell = x.cell;
            bump(S, 'moved');
            return ok();
        },
        /** { map: { stallId: cell } } จัดทั้งตลาดทีเดียว (แผงที่ไม่อยู่ใน map เข้าคลัง) */
        layout(S, x) {
            if (!x.map || typeof x.map !== 'object' || Array.isArray(x.map)) return no('bad');
            const ids = Object.keys(x.map), used = {};
            if (!ids.length || ids.length > D.STALL_IDS.length) return no('bad');
            for (const id of ids) {
                if (!isStall(id) || !S.stalls[id] || !L.inGrid(x.map[id], grid(S)) || used[x.map[id]]) return no('bad');
                used[x.map[id]] = 1;
            }
            let changed = 0;
            Object.keys(S.stalls).forEach(id => { const c = own(x.map, id) ? x.map[id] : -1; if (S.stalls[id].cell !== c) { S.stalls[id].cell = c; changed++; } });
            if (changed) bump(S, 'moved', Math.min(changed, 6));
            return ok({ changed });
        },
        expand(S) {
            const c = gridCost(S);
            if (!c) return no('max');
            if (!N.gte(S.cash, c)) return no('cash');
            S.cash = N.sub(S.cash, c);
            S.grid++;
            news(S, 'grid', S.grid);
            addFame(S, 40 * S.grid);
            Object.keys(S.stalls).forEach(id => { if (S.stalls[id].cell < 0) S.stalls[id].cell = freeCell(S); });
            return ok();
        },
        /** { st, s: stallId | null } */
        staff(S, x) {
            if (typeof x.st !== 'string' || !own(D.STAFF, x.st) || !S.staff[x.st] || !(x.s === null || (isStall(x.s) && S.stalls[x.s]))) return no('bad');
            if (x.s) Object.keys(S.staff).forEach(id => { if (S.staff[id].at === x.s) S.staff[id].at = null; });
            S.staff[x.st].at = x.s;
            return ok();
        },
        /** { st } เลี้ยงข้าวพนักงาน: อารมณ์เต็ม + ประสบการณ์ 3 ชั่วโมง (3 ตั๋ว) */
        treat(S, x) {
            if (typeof x.st !== 'string' || !own(D.STAFF, x.st) || !S.staff[x.st]) return no('bad');
            if (S.tix < 3) return no('tix');
            S.tix -= 3;
            S.staff[x.st].mood = 100;
            gainXp(S, x.st, 3);
            return ok();
        },
        /** { s, k: 1 | 2 } ครั้งแรกฟรี เปลี่ยนใจ 3 ตั๋ว */
        spec(S, x) {
            if (!isStall(x.s) || !S.stalls[x.s] || !int(x.k, 1, 2)) return no('bad');
            const me = S.stalls[x.s];
            if (me.lv < D.SPEC_LEVEL) return no('locked');
            if (me.spec === x.k) return ok({ same: true });
            if (me.spec) { if (S.tix < 3) return no('tix'); S.tix -= 3; } else bump(S, 'specs');
            me.spec = x.k;
            return ok();
        },
        /** { id } ลงทักษะ 1 แต้ม */
        skill(S, x) {
            if (typeof x.id !== 'string' || !own(D.SKILLS, x.id)) return no('bad');
            const def = D.SKILLS[x.id], rank = S.skills[x.id] || 0;
            if (!has(S, 'skills')) return no('locked');
            if (rank >= def.max) return no('max');
            if (spent(S) >= skillPoints(S)) return no('points');
            if (spent(S, def.branch) < def.at) return no('locked');
            if (def.at === 14 && Object.keys(S.skills).some(id => D.SKILLS[id].at === 14)) return no('max');
            S.energy = { v: energyNow(S, S.t, bag(S)), at: S.t };
            S.skills[x.id] = rank + 1;
            return ok();
        },
        respec(S) {
            if (!spent(S)) return no('none');
            if (S.skillAt && S.t < S.skillAt + RESPEC_WAIT) return no('wait');
            S.energy = { v: energyNow(S, S.t, bag(S)), at: S.t };
            S.skills = {};
            S.skillAt = S.t;
            return ok();
        },
        /** { n, c } n = เลขลำดับเหตุการณ์ที่เห็น (กันตอบผิดใบ), c = ทางเลือก */
        event(S, x) {
            if (!S.ev) return no('none');
            if (x.n !== S.ev.n || !int(x.c, 0, 2)) return no('bad');
            const def = E.EVENTS[S.ev.id], ch = def.choices[x.c];
            if (!ch || !choiceOpen(S, ch)) return no('bad');
            if (!choiceNeed(S, ch.need)) return no('need');
            const t = S.t;
            if (ch.cost) {
                const c = priceOf(S, ch.cost * E.SCALE, t);
                if (!N.gte(S.cash, c)) return no('cash');
                S.cash = N.sub(S.cash, c);
            }
            if (ch.p && S.seed == null) { S.ev = null; S.evNext = null; return ok({ pending: true }); } // client: ผลเสี่ยงดวงรอ server บอก
            const win = !ch.p || hash('x|' + S.seed + '|' + S.ev.n + '|' + x.c) < ch.p;
            const id = S.ev.id, got = grant(S, win ? ch.fx : ch.alt, t);
            S.evSeen[id] = (S.evSeen[id] || 0) + 1;
            S.ev = null;
            if (ch.next && win && !S.next.some(q => q.id === ch.next.id)) { S.next.push({ id: ch.next.id, at: t + ch.next.h * HOUR }); if (S.next.length > 12) S.next.shift(); }
            bump(S, 'events');
            if (def.cust && meet(S, def.cust)) addFame(S, 10);
            addFame(S, 8);
            addProject(S, 4);
            if (S.seed != null) scheduleEvent(S, t); else S.evNext = null;
            return ok({ id, win, more: Boolean(ch.next && win), say: win ? ch.say : ch.sayAlt, got });
        },
        /** { c: 'cash' | 'crowd' | 'team' | 'tix' } เปิดกล่องเงินตอนกลับมา */
        collect(S, x) {
            if (!S.away) return no('none');
            const list = returnChoices(S), v = returnPreview(S), c = x.c;
            if (list.indexOf(c) < 0) return no('bad');
            const till = S.till;
            earn(S, till);
            let bonus = null;
            if (c === 'cash') { bonus = N.mul(till, v.cash); earn(S, bonus); }
            if (c === 'crowd') addBuff(S, 'all', 2, S.t + v.crowdMin * MIN, 'ret');
            if (c === 'team') Object.keys(S.staff).forEach(id => { S.staff[id].mood = Math.min(100, S.staff[id].mood + v.mood); gainXp(S, id, v.xp); });
            if (c === 'tix') S.tix += v.tix;
            S.till = N.of(0); S.tillMs = 0; S.away = null;
            bump(S, 'collects');
            return ok({ cash: till, bonus });
        },
        /** { n: 1-100 } แตะเรียกลูกค้า n ครั้ง (รวมเป็นก้อนมาได้) */
        tap(S, x) {
            if (!int(x.n, 1, 100)) return no('bad');
            const G = bag(S), t = S.t, e = energyNow(S, t, G), n = Math.min(x.n, Math.floor(e + 1e-9));
            if (!n) return no('energy');
            S.energy = { v: e - n, at: t };
            if (t - S.combo.at > COMBO_GAP) S.combo.n = 0;
            const mul = i => 1 + Math.min(1, i / 60) * (.5 + G.combo);
            const avg = (mul(S.combo.n) + mul(S.combo.n + n)) / 2;
            S.combo = { n: S.combo.n + n, at: t };
            let r = rates(S, t, 'on', G).total;
            if (!G.encore) r /= buffsNow(S, t).gold || 1;
            const cash = N.of(Math.max(n, n * TAP_SEC * (1 + G.tap) * avg * r));
            earn(S, cash);
            if (has(S, 'golden')) S.hype = Math.min(HYPE_FULL, S.hype + n);
            bump(S, 'taps', n);
            return ok({ n, cash });
        },
        golden(S) {
            if (!has(S, 'golden')) return no('locked');
            if (S.hype < HYPE_FULL) return no('hype');
            const G = bag(S), t = S.t;
            S.hype = 0;
            addBuff(S, 'gold', 3 + G.gold, t + (GOLD_SEC + G.goldlen) * 1000, 'gold');
            addBuff(S, 'glow', GLOW, t + GLOW_MS, 'gold');
            if (G.encore) S.energy = { v: Math.min(energyMax(G), energyNow(S, t, G) + 40), at: t };
            bump(S, 'golds');
            return ok();
        },
        /** { i } รับรางวัลออร์เดอร์ */
        order(S, x) {
            if (!int(x.i, 0, 2) || !S.orders[x.i]) return no('bad');
            const o = S.orders[x.i];
            if (o.got) return no('done');
            if (!o.done) return no('need');
            return ok(payOrder(S, o, S.t));
        },
        reroll(S, x) {
            if (!int(x.i, 0, 2) || !S.orders[x.i] || S.orders[x.i].done) return no('bad');
            if (!S.reroll) return no('rerolled');
            S.reroll = 0;
            S.orders[x.i] = makeOrder(S, S.day + '|r', S.orders.map(o => o.id));
            return ok();
        },
        /** ลงแรงช่วยโปรเจกต์วันละครั้ง (จ่ายเท่ารายได้ 15 นาที ได้ 12 แต้ม) */
        donate(S) {
            if (!has(S, 'project')) return no('locked');
            if (S.proj.gave === S.day) return no('gave');
            const c = priceOf(S, 15, S.t);
            if (!N.gte(S.cash, c)) return no('cash');
            S.cash = N.sub(S.cash, c);
            S.proj.gave = S.day;
            addProject(S, 12);
            return ok();
        },
        /** ใช้ตั๋ว: { k: 'energy' } เติมแรงเชียร์ 3 ตั๋ว · { k: 'event' } เรียกเหตุการณ์ใหม่ 2 ตั๋ว */
        use(S, x) {
            const price = x.k === 'energy' ? 3 : x.k === 'event' ? 2 : 0;
            if (!price) return no('bad');
            if (x.k === 'event' && (S.ev || !has(S, 'events'))) return no('none');
            if (x.k === 'event' && S.t < S.callAt) return no('wait');
            if (S.tix < price) return no('tix');
            S.tix -= price;
            if (x.k === 'energy') S.energy = { v: energyMax(bag(S)), at: S.t };
            else { S.callAt = S.t + CALL_WAIT; S.evNext = S.seed == null ? null : S.t; }
            return ok();
        },
        /** { loc, card } ย้ายทำเล (prestige): แผง เงิน ตารางเริ่มใหม่ · ชื่อเสียง พนักงาน ทักษะ การ์ด สมุดสะสมอยู่ครบ */
        move(S, x) {
            if (typeof x.loc !== 'string' || locsOpen(S).indexOf(x.loc) < 0 || x.loc === S.loc) return no('bad');
            if (N.log10(S.life) < moveNeed(S)) return no('life');
            const offer = cardOffer(S);
            if (offer.length && offer.indexOf(x.card) < 0) return no('bad');
            S.kept = heartsToday(S).got; // วันที่ย้ายทำเล หัวใจของตลาดเดิมไม่หาย
            S.rep = Math.min(1e200, S.rep * moveGain(S));
            if (offer.length) {
                S.cards[x.card] = (S.cards[x.card] || 0) + 1;
                news(S, 'card', x.card, { lv: S.cards[x.card] });
                if (S.deck.indexOf(x.card) < 0 && S.deck.length < D.cardSlots(S.moves + 1)) S.deck.push(x.card);
            }
            S.moves++;
            S.loc = x.loc; S.locAt = S.t;
            if (S.locs.indexOf(x.loc) < 0) S.locs.push(x.loc);
            S.cash = N.of(START_CASH); S.life = N.of(0); S.grid = 0; S.ref = 0; S.stalls = {};
            S.till = N.of(0); S.tillMs = 0; S.away = null; S.buffs = []; S.ev = null; S.hype = 0;
            Object.keys(S.staff).forEach(id => { S.staff[id].at = null; });
            S.here = { events: stat(S, 'events'), golds: stat(S, 'golds') };
            S.evNext = S.seed == null ? null : S.t + 3 * MIN;
            news(S, 'loc', x.loc);
            addFame(S, 250 + 40 * S.moves);
            return ok();
        },
        /** { ids: [cardId, ...] } เลือกการ์ดที่ใช้งาน */
        deck(S, x) {
            if (!Array.isArray(x.ids) || x.ids.length > D.cardSlots(S.moves)) return no('bad');
            if (x.ids.some((id, i) => typeof id !== 'string' || !own(S.cards, id) || x.ids.indexOf(id) !== i)) return no('bad');
            S.deck = x.ids.slice();
            return ok();
        },
        /** อ่านข่าวแล้ว { n: จำนวนที่อ่าน } */
        read(S, x) {
            if (!int(x.n, 0, MAX_NEWS)) return no('bad');
            S.news.splice(0, x.n);
            return ok();
        },
        /** { k } จำว่าเคยเห็นคำแนะนำนี้แล้ว */
        flag(S, x) {
            if (typeof x.k !== 'string' || !/^[a-z0-9-]{1,20}$/.test(x.k)) return no('bad');
            if (!own(S.flags, x.k) && Object.keys(S.flags).length >= 40) return no('full');
            S.flags[x.k] = 1;
            return ok();
        },
        /** ตลาดจิ๋ว: { op: 'buy'|'place'|'staff'|'open', ... } ดู market-race.js */
        race(S, x) {
            if (!has(S, 'race')) return no('locked');
            const r = Race.apply(S.race, x, dayIndex(S.t));
            if (r.ok && x.op === 'open') {
                S.tix += 1;
                addFame(S, 6);
                bump(S, 'raceNights');
                S.st.raceBest = Math.max(stat(S, 'raceBest'), S.race.value);
                if (r.done) bump(S, 'raceFull');
            }
            return r;
        }
    };
    /** ทำหนึ่งคำสั่ง ณ เวลา now · ไม่ throw กับ input แปลกๆ */
    function apply(S, action, now) {
        if (now !== undefined) advance(S, now);
        const x = action && typeof action === 'object' && !Array.isArray(action) ? action : {};
        const fn = typeof x.a === 'string' && own(ACTIONS, x.a) ? ACTIONS[x.a] : null;
        const r = fn ? fn(S, x) : no('bad');
        if (!r.ok) { if (!r.error) r.error = ERRORS[r.code] || ERRORS.bad; return r; }
        settle(S, S.t);
        maybeSpawn(S, S.t);
        return r;
    }

    // ---------- ผู้ช่วยของ UI และบอท ----------
    /** ทางเลือก (1|2) ที่ถูกใจย่านนี้สัปดาห์นี้ */
    const rightSpec = (S, id) => (D.STALLS[id].specs[0].kind === taste(S.loc, S.t)[D.STALLS[id].cat] ? 1 : 2);
    /** เทียบสองทางก่อนเลือก: [{ k, kind, right, inc: บาท/วินาทีของแผงนี้, total: ทั้งตลาด, cost: ตั๋ว }] */
    function specPreview(S, id) {
        return [1, 2].map(k => {
            const me = S.stalls[id], r = rates(Object.assign({}, S, { stalls: Object.assign({}, S.stalls, { [id]: Object.assign({}, me, { spec: k }) }) }), S.t, 'base');
            return { k, kind: D.STALLS[id].specs[k - 1].kind, right: rightSpec(S, id) === k, inc: r.stalls[id] ? r.stalls[id].inc : 0, total: r.total, cost: me.spec && me.spec !== k ? 3 : 0 };
        });
    }
    /** แผงว่างที่ติดกับคู่หูของคนนี้ หรือ null */
    function duoSpot(S, st) {
        const mate = S.staff[D.STAFF[st].mate], home = mate && at(S, mate);
        if (!home) return null;
        return placedIds(S).find(id => touching(S.stalls[id].cell, S.stalls[home].cell) && !Object.keys(S.staff).some(p => S.staff[p].at === id)) || null;
    }
    /** ตัวคูณคอมโบตอนนี้ { n, mul, left: ms ก่อนคอมโบหาย, max } */
    function comboNow(S, t) {
        const left = Math.max(0, S.combo.at + COMBO_GAP - t), n = left ? S.combo.n : 0, top = .5 + bag(S).combo;
        return { n, mul: 1 + Math.min(1, n / 60) * top, left, max: 1 + top };
    }
    /** แรงเชียร์ { now, max, sec: วินาทีต่อแต้ม } */
    function energyInfo(S, t) { const G = bag(S); return { now: energyNow(S, t, G), max: energyMax(G), sec: ENERGY_MS / 1000 / (1 + G.regen) }; }
    /** ปุ่มของเหตุการณ์ที่รออยู่: [{ c, text, open, need, cost: เงิน|null, afford, chance, next }] */
    function eventChoices(S) {
        if (!S.ev) return [];
        return E.EVENTS[S.ev.id].choices.map((ch, c) => {
            const cost = ch.cost ? priceOf(S, ch.cost * E.SCALE, S.t) : null;
            return { c, text: ch.t, open: choiceOpen(S, ch), need: ch.need || null, met: choiceNeed(S, ch.need), cost, afford: !cost || N.gte(S.cash, cost), chance: ch.p || 1, next: Boolean(ch.next) };
        });
    }
    /** กฎที่แผงนี้โดนอยู่ พร้อมไอคอนและข้อความ: [{ rule, icon, text, good, from, eff: { d, k, p } }] */
    function hitsOf(S, id) {
        const a = layoutOf(S, bag(S)).at[id];
        return a ? a.hits.map(h => { const r = RULE[h.rule]; return { rule: h.rule, icon: r.icon, text: r.text, good: h.good, from: h.from, eff: h.eff }; }) : [];
    }
    const RULE = {};
    D.RULES.forEach(r => { RULE[r.id] = r; });
    /** ลากแผง: เทียบก่อน/หลัง { total: [ก่อน, หลัง], stalls: { id: [ก่อน, หลัง] } } บาทต่อวินาที */
    function compareLayout(S, map, t) {
        const a = rates(S, t === undefined ? S.t : t, 'base'), b = previewLayout(S, map, t), stalls = {};
        Object.keys(S.stalls).forEach(id => { stalls[id] = [a.stalls[id] ? a.stalls[id].inc : 0, b.stalls[id] ? b.stalls[id].inc : 0]; });
        return { total: [a.total, b.total], stalls };
    }
    /** ดาวของทำเลนี้ [{ text, got, now, n }] */
    const starsHere = S => D.LOCS[S.loc].stars.map((x, i) => { const v = starProgress(S, x.need, S.t); return { text: x.text, got: (S.stars[S.loc] || []).indexOf(i) >= 0, now: Math.min(v.now, v.n), n: v.n }; });
    /** รายได้ถ้าจัดผังแบบนี้ (ไม่แก้ S) · map = { stallId: cell } */
    function previewLayout(S, map, t) {
        const stalls = {};
        Object.keys(S.stalls).forEach(id => { stalls[id] = Object.assign({}, S.stalls[id], { cell: own(map, id) ? map[id] : S.stalls[id].cell }); });
        return rates(Object.assign({}, S, { stalls }), t === undefined ? S.t : t, 'base');
    }
    /** ก้าวต่อไปที่ดีที่สุด ให้ UI ทำปุ่มเรืองแสงอันเดียว */
    function nextStep(S) {
        if (S.away && S.away.ms >= AWAY_MIN) return { a: 'collect' };
        if (S.ev) return { a: 'event' };
        const i = S.orders.findIndex(o => o.done && !o.got);
        if (i >= 0) return { a: 'order', i };
        const spec = placedIds(S).find(id => S.stalls[id].lv >= D.SPEC_LEVEL && !S.stalls[id].spec);
        if (spec) return { a: 'spec', s: spec, k: rightSpec(S, spec) };
        if (N.log10(S.life) >= moveNeed(S)) return { a: 'move' };
        const ex = gridCost(S);
        if (ex && N.gte(S.cash, ex)) return { a: 'expand' };
        if (has(S, 'staff')) {
            const st = Object.keys(S.staff).find(id => !S.staff[id].at), free = placedIds(S).find(id => !Object.keys(S.staff).some(p => S.staff[p].at === id));
            if (st && free) return { a: 'staff', st, s: duoSpot(S, st) || free };
        }
        if (has(S, 'skills') && spent(S) < skillPoints(S)) return { a: 'skill' };
        if (has(S, 'golden') && S.hype >= HYPE_FULL) return { a: 'golden' };
        const wrong = S.tix >= 3 && placedIds(S).find(id => S.stalls[id].spec && S.stalls[id].spec !== rightSpec(S, id));
        if (wrong) return { a: 'spec', s: wrong, k: rightSpec(S, wrong), change: true };
        const buy = D.STALL_IDS.filter(id => stallOpen(S, id) && (S.stalls[id] || freeCell(S) >= 0)).map(id => ({ id, v: bestValue(S, id) })).sort((p, q) => q.v - p.v)[0];
        return buy ? { a: 'buy', s: buy.id, ready: maxBuy(S, buy.id, 1) > 0 } : null;
    }
    const served1 = st => L.served(st.d, st.k);
    /** ความคุ้มของเลเวลถัดไป (รวมแรงส่งของ milestone ที่ใกล้ถึง) */
    function bestValue(S, id, r) {
        const s = S.stalls[id], st = D.STALLS[id], lv = s ? s.lv : 0, next = nextMilestone(lv), far = next - lv;
        const worth = placedIds(S).reduce((x, o) => x + rawOf(o, S.stalls[o].lv), 0);
        const tier = D.TIERS.find(x => x > lv) || Infinity, n = far <= 12 ? far : tier - lv <= 12 ? tier - lv : 1;
        const sold = r && r.stalls[id] ? r.stalls[id].inc / (rawOf(id, lv) + worth * bundle(lv)) : S.rep * 1.2 * served1(st);
        const gain = sold * (rawOf(id, lv + n) - rawOf(id, lv) + worth * (bundle(lv + n) - (s ? bundle(lv) : 0)));
        return Math.log10(gain) - N.log10(costOf(S, id, lv, n));
    }

    // ---------- เซฟ ----------
    /** ตัดสิ่งที่ client ไม่ควรรู้ออก + แนบค่าที่คิดแล้ว */
    function view(S) {
        const out = JSON.parse(JSON.stringify(S));
        out.seed = null;
        return out;
    }
    const MIGRATIONS = {}; // { 1: save => save เวอร์ชัน 2, ... }
    /**
     * โหลดเซฟ: ย้ายเวอร์ชัน เติมช่องที่ขาด ตัดของที่ไม่รู้จัก
     * คืน { S } หรือ { error: 'newer' | 'broken' } (ห้ามเขียนทับทั้งสองกรณี)
     */
    function load(raw, now, opts) {
        const steps = (opts && opts.migrations) || MIGRATIONS, target = (opts && opts.version) || VERSION;
        if (!raw || typeof raw !== 'object' || !Number.isInteger(raw.v)) return { error: 'broken' };
        if (raw.v > target) return { error: 'newer' };
        let S = JSON.parse(JSON.stringify(raw));
        while (S.v < target) { if (!steps[S.v]) return { error: 'broken' }; const v = S.v; S = steps[v](S); S.v = v + 1; }
        // ของสำคัญหายหรือผิดรูป = ไม่เดา ไม่เขียนทับ (ช่องอื่นที่เพิ่มทีหลังเติมค่าเริ่มต้นให้)
        for (const k of ['cash', 'life', 'total', 'till']) if (!N.valid(S[k])) return { error: 'broken' };
        for (const k of ['stalls', 'staff', 'skills', 'cards', 'fame']) if (!S[k] || typeof S[k] !== 'object' || Array.isArray(S[k])) return { error: 'broken' };
        const base = create(Number.isFinite(S.t) ? S.t : now, { seed: S.seed, look: S.look });
        Object.keys(base).forEach(k => {
            const a = base[k], b = S[k];
            if (b === undefined || (b === null && a !== null && k !== 'seed' && k !== 'evNext') || (a !== null && b !== null && typeof a !== typeof b) || Array.isArray(a) !== Array.isArray(b)) S[k] = a;
        });
        const keep = (o, defs) => Object.keys(o).forEach(id => { if (!own(defs, id) || !o[id]) delete o[id]; });
        keep(S.stalls, D.STALLS); keep(S.staff, D.STAFF); keep(S.skills, D.SKILLS); keep(S.cards, D.CARDS); keep(S.evSeen, E.EVENTS); keep(S.pals, D.CUSTOMERS);
        S.deck = S.deck.filter(id => own(S.cards, id)); S.cust = S.cust.filter(id => own(D.CUSTOMERS, id)); S.ach = S.ach.filter(id => own(E.ACHIEVEMENTS, id));
        S.duos = S.duos.filter(id => own(D.DUOS, id)); S.next = S.next.filter(x => x && own(E.EVENTS, x.id)); keep(S.stars, D.LOCS);
        S.orders = S.orders.filter(o => o && own(E.ORDERS, o.id));
        S.hearts = int(S.hearts, 0, D.HEART_CAP) ? S.hearts : 0; S.kept = int(S.kept, 0, 3) ? S.kept : 0;
        S.grid = clamp(S.grid | 0, 0, D.GRID.length - 1);
        if (!own(D.LOCS, S.loc)) S.loc = 'fair';
        S.locs = S.locs.filter(id => own(D.LOCS, id)); if (S.locs.indexOf(S.loc) < 0) S.locs.push(S.loc);
        if (S.ev && !own(E.EVENTS, S.ev.id)) S.ev = null;
        const used = {};
        Object.keys(S.stalls).forEach(id => {
            const s = S.stalls[id];
            s.lv = clamp(Math.floor(s.lv) || 1, 1, D.MAX_LEVEL); s.spec = int(s.spec, 0, 2) ? s.spec : 0;
            if (!L.inGrid(s.cell, grid(S)) || used[s.cell]) s.cell = -1; else used[s.cell] = 1;
        });
        Object.keys(S.staff).forEach(id => { const p = S.staff[id]; if (!p.at || !S.stalls[p.at]) p.at = null; if (!(p.mood >= 0 && p.mood <= 100)) p.mood = 70; if (!(p.xp >= 0)) p.xp = 0; });
        return { S };
    }

    return {
        VERSION, BLOCK, ONLINE_MS, AWAY_MIN, HYPE_FULL, ERRORS, ACTION_NAMES: Object.keys(ACTIONS), MIGRATIONS,
        create, load, view, advance, touch, apply, hash, dateOf, weekOf, dayIndex, phaseAt, festivalAt, scene, crowd, online,
        bag, rates, layoutOf, tillCap, offEff, minutesWorth, costOf, maxBuy, gridCost, stallOpen, freeCell, grid, placedIds, tierOf, milestoneMul, nextMilestone, bestValue,
        staffLv, skillPoints, spent, has, measure, needMet, hire, meet, addFame, addProject, earn, levelUp, settle, spawn, scheduleEvent, dealOrders, orderProgress, projectOf,
        choiceOpen, choiceNeed, priceOf, returnChoices, returnPreview, energyNow, energyMax, moveNeed, moveGain, locsOpen, cardOffer, previewLayout, nextStep,
        palLv, taste, twist, duosOn, duoSpot, rightSpec, specPreview, heartsToday, buffsNow, cellEffects, stallAt, markCell, starProgress, starsHere, comboNow, energyInfo, eventChoices, hitsOf, compareLayout,
        GLOW, GLOW_MS, COMBO_GAP, TIX_AWAY, CALL_WAIT, GOLD_SEC, TAP_SEC, RESPEC_WAIT
    };
});

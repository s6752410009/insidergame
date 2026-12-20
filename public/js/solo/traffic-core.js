/**
 * สี่แยกวุ่นวาย — เครื่องจำลองจราจร (ไม่มี DOM) ใช้ร่วมกันทั้ง browser และ server
 *
 * 30 tick ต่อวินาที, สุ่มจาก seed, ไม่ใช้ Date / Math.random / ตรีโกณ → server เล่นซ้ำจาก log ได้ผลเท่ากันเป๊ะ
 *   const g = TrafficCore.createGame({ mode, levelId, seed, tools, toolLevels });
 *   TrafficCore.act(g, 'tap', nodeIndex);  TrafficCore.step(g);  // g.events = เหตุการณ์ของ tick นี้ (เสียง/เอฟเฟกต์)
 *   TrafficCore.pose(g, vehicle, alpha, out);                    // ตำแหน่งสำหรับวาด ระหว่าง tick
 */
(function (root, factory) {
    const node = typeof module === 'object' && module.exports;
    const api = node
        ? factory(require('./traffic-defs'), require('./traffic-map'), require('./traffic-levels'))
        : factory(root.TrafficDefs, root.TrafficMap, root.TrafficLevels);
    if (node) module.exports = api;
    else root.TrafficCore = api;
})(typeof self !== 'undefined' ? self : this, function (D, M, L) {
    'use strict';

    const HZ = D.TICK_RATE, DT = 1 / HZ;
    const GREEN = 0, AMBER = 1, ALLRED = 2, HELD = 3, DARK = 4;
    const SIGNALS = ['green', 'amber', 'allred', 'held', 'dark'];
    const AMBER_TICKS = 24, ALLRED_TICKS = 12;
    const WALK_TICKS = 70, TOW_TICKS = 90, CROWD_PATIENCE = 32 * HZ, BOAT_PATIENCE = 30 * HZ, BOAT_TICKS = 80;
    const EVENT_SWAY = 3; // เวลาเหตุการณ์ในด่านขยับได้ ± กี่วินาที
    const CUT_TICKS = 20; // ชุดรถ/ตำรวจจอดนิ่งเกินนี้ = โดนตัด/โจรหนี (ชะลอแวบเดียวไม่นับ)
    const CUT_COST = 0.2, NEEDLESS_COST = 0.3; // สัดส่วนความอดทนที่เสียเมื่อชุดรถโดนหยุด / โดนเบรกฟรี
    const TRAIN_LEN = 230, TRAIN_SPEED = 150;
    const ENDLESS_STAGE_TICKS = 45 * HZ, ENDLESS_MAX_TICKS = 20 * 60 * HZ;
    const MAX_ACTIONS = 6000, BURST = 12; // ไม่เกิน 12 การกระทำต่อวินาที (คนแตะเร็วกว่านี้ไม่ได้)
    const ACTIONS = { tap: 0, hold: 1, tow: 3, perk: 5, end: 6, officer: 10, freeze: 11, towAll: 12, wave: 13, calm: 14, dbgSpawn: 90, dbgEvent: 91, dbgHeart: 92, dbgSkip: 93, dbgWin: 94 };
    const TOOL_ACTION = { officer: 10, freeze: 11, tow: 12, wave: 13, calm: 14 };
    const ACTION_TOOL = { 10: 'officer', 11: 'freeze', 12: 'tow', 13: 'wave', 14: 'calm' };
    const EVENT_IDS = Object.keys(D.EVENTS);
    const pA = { x: 0, y: 0 }, pB = { x: 0, y: 0 };

    // ---------- สุ่มจาก seed ----------
    function hashString(text) {
        let h = 2166136261 >>> 0;
        for (let i = 0; i < text.length; i++) { h ^= text.charCodeAt(i); h = Math.imul(h, 16777619) >>> 0; }
        return h >>> 0;
    }
    function rnd(r) { // r = { a } — เก็บสถานะเป็นตัวเลขเดียว
        r.a = (r.a + 0x6D2B79F5) >>> 0;
        let t = r.a;
        t = Math.imul(t ^ (t >>> 15), t | 1);
        t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    }
    function pick(r, list) { return list[Math.floor(rnd(r) * list.length)]; }

    function emit(g, e) { (g.inStep ? g.events : g.queued).push(e); }

    // ---------- สร้างเกม ----------
    function createGame(cfg) {
        const mode = cfg.mode;
        const seed = String(cfg.seed || 'x');
        const level = mode === 'campaign' ? L.getLevel(cfg.levelId) : L.endlessLevel(seed, hashString(seed));
        if (!level) throw new Error('unknown level');
        const map = M.compile(level.map);
        const h = hashString(mode + '|' + level.id + '|' + seed);
        const g = {
            v: 1, mode: mode, levelId: level.id, level: level, seed: seed, tick: 0, over: null, overReason: null,
            map: map, nodes: map.nodes, segs: map.segs, portals: map.portals,
            vehicles: [], nextId: 1, crashes: [], trains: [], convoys: [], platoons: [], chases: [], tide: null,
            hearts: level.hearts || 3, maxHearts: level.hearts || 3, score: 0, combo: 0, insurance: 0, graceUntil: 0, freeze: 0,
            waveTool: 0, waveAxis: 0, stage: 0, offer: null, perks: [], modifiers: [], schedule: [], nextEventAt: 0,
            fx: { rain: 0, night: 0, fog: 0, school: 0, market: 0 },
            tools: [], events: [], queued: [], inStep: false, log: [], debug: false,
            rs: { a: h }, rb: { a: (h ^ 0x9E3779B9) >>> 0 }, re: { a: (h ^ 0x51ED270B) >>> 0 },
            m: null, mixIds: [], mixCum: [], mixTotal: 0, vans: 0,
            timeLimit: mode === 'campaign' ? level.time * HZ : ENDLESS_MAX_TICKS,
            stats: {
                spawned: 0, cleared: 0, byType: {}, crashes: 0, waves: 0, bestCombo: 0, peds: 0, boats: 0, trains: 0, ambulances: 0,
                chases: 0, parades: 0, heartsLost: 0, taps: 0, holds: 0, toolsUsed: 0, angry: 0, platoons: 0, needless: 0, healed: 0, towed: 0, restarts: 0, maxVehicles: 0, failed: 0
            }
        };
        if (mode === 'daily') g.modifiers = dailyModifiers(seed);
        const tl = cfg.toolLevels || {};
        (cfg.tools || []).slice(0, D.MAX_EQUIPPED).forEach(function (id) {
            if (!D.TOOLS[id] || g.tools.some(function (t) { return t.id === id; })) return;
            const lv = mode === 'campaign' ? Math.max(0, Math.min(3, tl[id] | 0)) : 0; // จัดอันดับต้องยุติธรรม
            g.tools.push({ id: id, level: lv, cd: 0, cdMax: Math.round(D.TOOLS[id].cd[lv] * HZ) });
        });
        (level.always || []).forEach(function (k) { g.fx[k] = 1e9; });
        g.modifiers.forEach(function (id) { const a = D.MODIFIERS[id].always; if (a) g.fx[a] = 1e9; });
        map.nodes.forEach(function (n) { initNode(g, n, level); });
        map.portals.forEach(function (p, i) {
            p.rate = level.rates[p.id] !== undefined ? level.rates[p.id] : (level.rates['*'] || 0);
            p.pending = []; p.surge = 0; p.market = 0; p.tide = 1;
            p.nextAt = Math.round((0.15 + 0.5 * rnd(g.rs)) * 1800 / Math.max(1, p.rate));
        });
        M.computeRoutes(map, 0, level.turn === undefined ? 0.4 : level.turn, level.bias);
        recalcMods(g);
        refreshNodes(g);
        // เวลาเหตุการณ์ขยับตาม seed: จำจังหวะเดิมมากดไม่ได้ ต้องดูไอคอนเตือน
        (level.events || []).forEach(function (e) {
            const own = { a: hashString(g.seed + '|' + e.t + '|' + e.at + '|' + g.levelId) }; // สุ่มแยกของใครของมัน: เพิ่ม/ลบเหตุการณ์หนึ่งไม่ขยับตัวอื่น
            const sway = (e.sway === undefined ? EVENT_SWAY : e.sway) * HZ;
            schedule(g, e.t, Math.max(D.EVENTS[e.t].lead * HZ + 1, Math.round(e.at * HZ + (rnd(own) * 2 - 1) * sway)), e, own);
        });
        if (level.tide) { g.tide = { set: Math.floor(rnd(g.re) * level.tide.sets.length) - 1, until: 0, hot: [] }; }
        if (mode !== 'campaign') g.nextEventAt = 22 * HZ;
        return g;
    }

    function initNode(g, n, level) {
        n.phase = n.startPhase; n.target = n.startPhase; n.sig = GREEN; n.t = 0; n.since = 0; n.dark = false; n.restart = 0; n.fuse = 0;
        n.box = []; n.crash = null; n.officer = 0; n.robot = false; n.passive = false; n.trainIn = false; n.boats = []; n.boat = null;
        n.crowd = 0; n.crowdWait = 0; n.crowdAcc = 0; n.walkers = []; n.walkAcc = 0; n.ringCount = 0;
        n.peds = n.type === 'p' || n.scramble;
        n.pedRate = n.peds ? (level.peds === undefined ? 14 : level.peds) : 0; // คนต่อนาที
        n.signal = n.type !== 'r' && n.type !== 'c';
    }

    function refreshNodes(g) {
        g.nodes.forEach(function (n) {
            let open = 0, ns = 0, ew = 0;
            n.arms.forEach(function (a, i) { if (a && a.stage <= g.stage) { open++; if (i % 2) ew++; else ns++; } });
            n.open = open > 0;
            const was = n.passive;
            if (!n.signal) n.passive = true;
            else if (n.type === 'x' || n.type === 't3') n.passive = n.stage > g.stage || !(ns && ew);
            else n.passive = n.stage > g.stage || open < 2;
            if (was && !n.passive) {
                n.sig = GREEN; n.phase = n.target = 0; n.since = 0;
                if (n.type === 't3') n.phase = n.target = 0;
                emit(g, { t: 'build', node: n.i });
            }
        });
    }

    /** กติกาพิเศษ 2 ข้อของวัน (หรือ seed) นั้น */
    function dailyModifiers(seed) {
        const r = { a: hashString('mods|' + seed) };
        const a = Math.floor(rnd(r) * D.MODIFIER_IDS.length);
        const b = (a + 1 + Math.floor(rnd(r) * (D.MODIFIER_IDS.length - 1))) % D.MODIFIER_IDS.length;
        return [D.MODIFIER_IDS[a], D.MODIFIER_IDS[b]];
    }

    function recalcMods(g) {
        const m = { rate: 1, points: 1, patience: 1, amber: 1, brake: 1, speed: 1, busPoints: 1, deliveryPoints: 1, comboKeep: 1, wavePoints: 1, waveNeed: 3, tow: 1, cooldown: 1, weather: 1, eventGap: 1, lead: 1, look: 0, rhythm: 0, peds: 1 };
        const mix = Object.assign({}, g.level.mix);
        function apply(def) {
            const s = def.mods || {};
            Object.keys(s).forEach(function (k) {
                if (k === 'waveNeed' || k === 'look' || k === 'rhythm') m[k] += s[k];
                else m[k] *= s[k];
            });
            if (def.mix) Object.keys(def.mix).forEach(function (k) { mix[k] = (mix[k] || 0) + def.mix[k]; });
        }
        g.perks.forEach(function (id) { apply(D.PERKS[id]); });
        g.modifiers.forEach(function (id) { apply(D.MODIFIERS[id]); });
        if (g.mode !== 'campaign') m.rate *= endlessRate(g);
        if (g.level.patience) m.patience *= g.level.patience;
        const wet = g.fx.rain && m.weather, foggy = g.fx.fog && m.weather;
        m.brakeNow = m.brake * (wet ? 0.55 : 1) * (g.fx.night ? 0.85 : 1);
        m.accNow = wet ? 0.8 : 1;
        m.speedNow = m.speed * (foggy ? 0.85 : 1) * (g.fx.night ? 1.1 : 1);
        m.sleepy = g.fx.night ? 0.4 : 0; // กลางคืนคนขับง่วง ออกตัวช้า → สลับไฟบ่อยยิ่งเสีย
        m.blind = Boolean(foggy);
        g.m = m;
        g.mixIds = Object.keys(mix).filter(function (k) { return D.VEHICLES[k] && mix[k] > 0; });
        let sum = 0;
        g.mixCum = g.mixIds.map(function (k) { sum += mix[k]; return sum; });
        g.mixTotal = sum;
        g.tools.forEach(function (t) { t.cdMax = Math.round(D.TOOLS[t.id].cd[t.level] * HZ * m.cooldown); });
        g.segs.forEach(function (s) {
            s.speed = s.flooded && m.weather ? 0.2 : 1;
            if (g.fx.school && s.kind === 'lane' && s.node >= 0 && g.nodes[s.node].peds) s.speed *= 0.7;
        });
    }
    function endlessRate(g) {
        const t = g.tick / HZ;
        return (0.66 + t / 420 + (t > 420 ? (t - 420) / 260 : 0)) / (1 + 0.11 * g.stage);
    }

    // ---------- เหตุการณ์ ----------
    function schedule(g, type, at, o, own) {
        const r = own || g.re;
        const def = D.EVENTS[type];
        if (!def) throw new Error('unknown event ' + type);
        const lead = Math.round(def.lead * HZ * g.m.lead);
        const e = {
            id: g.nextId++, type: type, at: at, warnAt: at - lead, end: 0, dur: Math.round((o && o.dur !== undefined ? o.dur : def.dur) * HZ),
            state: 'hidden', on: (o && (Array.isArray(o.on) ? pick(r, o.on) : o.on)) || null, to: (o && o.to) || null, n: (o && o.n) || 0, due: (o && o.due) || 0, of: (o && o.of) || 'car',
            node: -1, portal: -1, seg: -1, vehicle: 0, dir: 1
        };
        resolveTarget(g, e, r);
        g.schedule.push(e);
        return e;
    }
    /** หาเป้าของเหตุการณ์ให้รู้ตั้งแต่ตอนเตือน */
    function resolveTarget(g, e, r) {
        const nodeTypes = { powercut: ['x', 't3', 'o'], boat: ['b'], crowd: ['p'], train: ['l'] };
        if (nodeTypes[e.type]) {
            const list = g.nodes.filter(function (n) {
                if (n.passive || !n.signal || n.stage > g.stage) return false;
                return nodeTypes[e.type].indexOf(n.type) >= 0 || (e.type === 'crowd' && n.scramble);
            });
            const named = e.on && g.map.byId[e.on];
            e.node = named ? named.i : (list.length ? pick(r, list).i : -1);
            if (e.type === 'train') e.dir = rnd(r) < 0.5 ? 1 : -1;
            return;
        }
        if (e.type === 'flood' || e.type === 'roadworks') {
            // on = 'A.W' เลนขาเข้าแยก A จากทิศตก
            const lanes = g.segs.filter(function (s) { return s.kind === 'lane' && !s.bus && !s.pocket && s.stage <= g.stage && s.node >= 0 && s.len > 60 && !s.flooded && !s.works; });
            if (e.on) {
                const p = e.on.split('.');
                const arm = g.map.byId[p[0]].arms[M.ARM[p[1]]];
                e.seg = arm.in;
            } else if (lanes.length) e.seg = pick(r, lanes).id;
            return;
        }
        if (['surge', 'market', 'ambulance', 'chase', 'parade', 'icecream', 'platoon'].indexOf(e.type) >= 0) {
            const open = g.portals.filter(function (p) { return p.stage <= g.stage && p.routes.length; });
            e.portal = e.on && g.map.portalById[e.on] ? g.map.portalById[e.on].i : pick(r, open).i;
        }
    }

    function stepSchedule(g) {
        const list = g.schedule;
        let dirty = false;
        for (let i = 0; i < list.length; i++) {
            const e = list[i];
            if (e.state === 'hidden' && g.tick >= e.warnAt) {
                e.state = 'warned';
                emit(g, { t: 'warn', event: e.type, id: e.id, node: e.node, portal: e.portal, seg: e.seg, inTicks: e.at - g.tick });
                if (e.type === 'breakdown') chooseBreakdown(g, e);
                if (e.type === 'powercut' && e.node >= 0) g.nodes[e.node].fuse = e.at - g.tick;
            }
            if (e.state === 'warned' && g.tick >= e.at) { startEvent(g, e); dirty = true; }
            if (e.state === 'active' && g.tick >= e.end) { endEvent(g, e); dirty = true; }
        }
        if (dirty) {
            g.schedule = list.filter(function (e) { return e.state !== 'done'; });
            recalcMods(g);
        }
    }
    function chooseBreakdown(g, e) {
        const list = g.vehicles.filter(function (v) {
            const s = g.segs[v.route[v.ri]];
            return (v.type === 'car' || v.type === 'songthaew' || v.type === 'truck') && !v.smoking && !v.side && s.kind === 'lane' && v.s > v.T.len + 24 && s.len - v.s > 55;
        });
        if (!list.length) return;
        const v = pick(g.re, list);
        v.smoking = true; e.vehicle = v.id;
    }
    function startEvent(g, e) {
        e.state = 'active'; e.end = g.tick + e.dur;
        emit(g, { t: 'event', event: e.type, id: e.id, node: e.node, portal: e.portal, seg: e.seg });
        switch (e.type) {
        case 'rain': case 'night': case 'fog': case 'school': case 'market':
            g.fx[e.type]++;
            if (e.type === 'market') g.portals[e.portal].market++;
            break;
        case 'powercut': {
            const n = g.nodes[e.node];
            if (n && !n.officer && !n.robot) { n.dark = true; n.sig = DARK; n.restart = 0; n.t = 0; n.fuse = 0; } else e.end = g.tick;
            break;
        }
        case 'flood': if (e.seg >= 0) { g.segs[e.seg].flooded++; tripleLane(g, e.seg, 1); } break;
        case 'roadworks': if (e.seg >= 0) g.segs[e.seg].works = { s: g.segs[e.seg].len * 0.55, t: 0, open: true, ev: e.id }; break;
        case 'breakdown': {
            const v = find(g.vehicles, e.vehicle);
            if (v && !v.wreck) v.breaking = true;
            break;
        }
        case 'surge': g.portals[e.portal].surge++; g.portals[e.portal].nextAt = g.tick; break;
        case 'ambulance': queueSpecial(g, e.portal, 'ambulance', e); break;
        case 'icecream': queueSpecial(g, e.portal, 'icecream', e); break;
        case 'chase': {
            const c = { id: g.nextId++, cleared: 0, failed: false };
            g.chases.push(c);
            const r = routeFor(g, e.portal, 'robber', e.to);
            g.portals[e.portal].pending.unshift({ type: 'robber', route: r, at: g.tick, chase: c }, { type: 'police', route: r, at: g.tick + 24, chase: c });
            break;
        }
        case 'parade': {
            const n = e.n || 5;
            const c = { id: g.nextId++, n: n, cleared: 0, split: false, members: [] };
            g.convoys.push(c);
            const r = routeFor(g, e.portal, 'parade', e.to);
            for (let i = 0; i < n; i++) g.portals[e.portal].pending.splice(i, 0, { type: 'parade', route: r, at: g.tick, convoy: c, ci: i });
            break;
        }
        case 'platoon': {
            const n = e.n || 5, r = routeFor(g, e.portal, 'platoon', e.to);
            const c = { id: g.nextId++, event: e.id, portal: e.portal, n: n, cleared: 0, cut: false };
            g.platoons.push(c);
            for (let i = 0; i < n; i++) g.portals[e.portal].pending.splice(i, 0, { type: e.of, route: r, at: g.tick, platoon: c });
            break;
        }
        case 'train': {
            const line = g.map.rails.filter(function (r) { return r.nodes.indexOf(e.node) >= 0; })[0] || g.map.rails[0];
            if (line) g.trains.push({ id: g.nextId++, line: g.map.rails.indexOf(line), horizontal: line.horizontal, at: line.horizontal ? line.y : line.x, dir: e.dir, pos: e.dir > 0 ? 0 : (line.horizontal ? g.map.w : g.map.h), len: TRAIN_LEN, speed: TRAIN_SPEED, hit: {}, failed: false });
            break;
        }
        case 'boat': if (e.node >= 0) g.nodes[e.node].boats.push({ id: e.id, wait: 0 }); break;
        case 'crowd': if (e.node >= 0) g.nodes[e.node].crowd += e.n || 12; break;
        }
    }
    function tripleLane(g, segId) { // เลนที่แตกเป็นช่องเลี้ยวก็ท่วมด้วย
        const s = g.segs[segId];
        if (s.splitNode !== undefined) s.next.forEach(function (id) { g.segs[id].flooded = s.flooded; });
    }
    function endEvent(g, e) {
        e.state = 'done';
        switch (e.type) {
        case 'rain': case 'night': case 'fog': case 'school': case 'market': g.fx[e.type]--; if (e.type === 'market') g.portals[e.portal].market--; break;
        case 'flood': if (e.seg >= 0) { g.segs[e.seg].flooded--; tripleLane(g, e.seg); } break;
        case 'roadworks': if (e.seg >= 0) g.segs[e.seg].works = null; break;
        case 'surge': g.portals[e.portal].surge--; break;
        case 'powercut': { const n = g.nodes[e.node]; if (n && n.dark) powerOn(g, n); break; }
        }
        if (e.dur) emit(g, { t: 'eventEnd', event: e.type, id: e.id });
    }
    function powerOn(g, n) {
        n.dark = false; n.sig = ALLRED; n.t = 10; n.restart = 0;
        if (n.target < 0) n.target = n.resume; // ไฟดับตอนกดค้างไว้: กลับมาทิศที่รออยู่
        emit(g, { t: 'powerOn', node: n.i });
    }
    function queueSpecial(g, portal, type, e) {
        g.portals[portal].pending.unshift({ type: type, route: routeFor(g, portal, type, e.to), at: g.tick, due: e.due });
    }

    /** เลือกเส้นทางแบบสุ่มถ่วงน้ำหนัก · รถพิเศษชอบเส้นที่ผ่านหลายแยก */
    function routeFor(g, portal, type, to) {
        const p = g.portals[portal];
        if (p.busRoute && (type === 'bus' || type === 'ambulance') && !to) return p.busRoute;
        const T = D.VEHICLES[type] || D.VEHICLES.car, whole = type === 'parade' || type === 'platoon';
        let total = 0;
        const list = p.routes;
        const w = [];
        for (let i = 0; i < list.length; i++) {
            let k = list[i].w;
            if (to && g.portals[list[i].dest].id !== to) k = 0;
            else if (T.special || type === 'bus' || whole) k *= list[i].nodes * list[i].nodes * (list[i].turns && whole ? 0.05 : 1);
            w.push(k); total += k;
        }
        let x = rnd(type === 'car' ? g.rs : g.rs) * total;
        for (let i = 0; i < list.length; i++) { x -= w[i]; if (x < 0 && w[i] > 0) return list[i]; }
        return list[list.length - 1];
    }

    function endlessEvents(g) {
        if (g.tick < g.nextEventAt) return;
        const t = g.tick / HZ;
        const pool = L.ENDLESS_EVENTS.filter(function (e) {
            if (g.stage < e.stage) return false;
            if (e.needs && !g.nodes.some(function (n) { return !n.passive && (n.type === e.needs || (e.needs === 'p' && n.scramble)); })) return false;
            if ((e.type === 'rain' || e.type === 'night' || e.type === 'fog') && g.fx[e.type]) return false;
            return !g.schedule.some(function (s) { return s.type === e.type && s.state !== 'done'; });
        });
        if (pool.length) {
            let sum = 0;
            pool.forEach(function (e) { sum += e.w; });
            let x = rnd(g.re) * sum, chosen = pool[0];
            for (let i = 0; i < pool.length; i++) { x -= pool[i].w; if (x < 0) { chosen = pool[i]; break; } }
            const lead = Math.round(D.EVENTS[chosen.type].lead * HZ * g.m.lead);
            schedule(g, chosen.type, g.tick + lead + 1, { n: chosen.type === 'parade' ? 4 + Math.floor(t / 150) : 0 });
        }
        const gap = Math.max(7, 17 - t / 45) * g.m.eventGap;
        g.nextEventAt = g.tick + Math.round(gap * HZ * (0.75 + 0.5 * rnd(g.re)));
    }

    // ---------- ปล่อยรถ ----------
    function waveMult(g) {
        const w = g.level.wave;
        if (!w) return 1;
        const t = g.tick / HZ;
        let k = 1;
        for (let i = 0; i < w.length; i++) if (t >= w[i][0]) k = w[i][1];
        return k;
    }
    function pickType(g) {
        const x = rnd(g.rs) * g.mixTotal;
        for (let i = 0; i < g.mixCum.length; i++) if (x < g.mixCum[i]) return g.mixIds[i];
        return g.mixIds[g.mixIds.length - 1];
    }
    function rearOf(g, seg) { // ระยะจากต้นเลนถึงท้ายรถคันสุดท้าย
        let r = 1e9;
        const l = seg.list;
        for (let i = l.length - 1; i >= 0 && i >= l.length - 3; i--) { const t = l[i].s - l[i].T.len; if (t < r) r = t; }
        if (seg.lastOut) { const t = seg.len + tailPast(g, seg.lastOut, seg); if (t < r && t < seg.len) r = t; }
        return r;
    }
    /** กระแสรถ: ผลัดกันหนาแน่นทีละฝั่ง ความยาวแต่ละรอบไม่เท่ากัน → ต้องให้เขียวตามรถ ไม่ใช่ตามเวลา */
    function stepTide(g) {
        const d = g.level.tide, t = g.tide;
        if (g.tick < t.until) return;
        t.set = (t.set + 1) % d.sets.length;
        t.until = g.tick + Math.round(d.every * HZ * (0.65 + 0.7 * rnd(g.re)));
        t.hot = d.sets[t.set].map(function (id) { return g.map.portalById[id].i; });
        g.portals.forEach(function (p) { p.tide = t.hot.indexOf(p.i) >= 0 ? d.hi : d.lo; });
        t.hot.forEach(function (i) { g.portals[i].nextAt = Math.min(g.portals[i].nextAt, g.tick + 10); });
        emit(g, { t: 'tide', portals: t.hot.slice(), ticks: t.until - g.tick });
    }
    function tailSpeed(seg) { const v = seg.list.length ? seg.list[seg.list.length - 1] : seg.lastOut; return v ? v.v : 99; }
    function stepSpawn(g) {
        if (g.tide) stepTide(g);
        const mult = waveMult(g) * g.m.rate * (g.level.load || 1);
        for (let i = 0; i < g.portals.length; i++) {
            const p = g.portals[i];
            if (p.stage > g.stage || !p.routes.length) continue;
            const rate = p.rate * mult * p.tide * (p.surge ? 3.2 : 1) * (p.market ? 2.6 : 1);
            if (rate > 0 && g.tick >= p.nextAt) {
                let type = p.surge && rnd(g.rs) < 0.35 ? 'songthaew' : pickType(g);
                if (p.market && rnd(g.rs) < 0.7) type = rnd(g.rs) < 0.65 ? 'tuktuk' : 'songthaew'; // มาจากถนนที่ไอคอนชี้เท่านั้น
                const r = routeFor(g, i, type, null);
                const jitter = 0.55 + 0.9 * rnd(g.rs);
                if (p.pending.length < 8) p.pending.push({ type: type, route: r, at: g.tick });
                p.nextAt = g.tick + Math.max(8, Math.round(1800 / rate * jitter));
            }
            if (p.pending.length) {
                const q = p.pending[0];
                if (q.at <= g.tick) {
                    const seg = g.segs[q.route.segs[0]];
                    if (rearOf(g, seg) > 6) { p.pending.shift(); addVehicle(g, q, i); }
                }
            }
        }
    }
    function addVehicle(g, q, portal) {
        const T = D.VEHICLES[q.type];
        const route = q.route.segs, seg = g.segs[route[0]];
        const v = {
            id: g.nextId++, type: q.type, T: T, route: route, ri: 0, s: 2, v: 0, nv: 0, ds: 0, lat: 0, plat: 0, latTo: 0,
            portal: portal, dest: q.route.dest, wait: 0, pat: Math.round(Math.max(8, T.pat * g.m.patience) * HZ), worst: 0, still: 0, stopped: false, passes: 0, angry: false,
            hold: 0, dwell: 0, side: false, kerbRi: -1, kerbS: 0, braking: false, indicator: 0, yielding: false, boxWait: false,
            wreck: 0, broken: false, smoking: false, breaking: false, towing: 0, siren: Boolean(T.siren), due: 0, dueMax: 0, late: false,
            convoy: q.convoy || null, platoon: q.platoon || null, ci: q.ci || 0, chase: q.chase || null, honk: 0, bold: false, ranAmber: false, born: g.tick, gone: false, odo: 0, waited: 0
        };
        v.v = v.nv = Math.min(T.vmax, 42) * 0.8;
        v.bold = Boolean(T.reckless) || (!T.special && rnd(g.rb) < (g.level.bold === undefined ? 0.35 : g.level.bold)); // ไม่มองทางก่อนออกตัว
        if (T.dueSec) { v.due = v.dueMax = Math.round((q.due || T.dueSec + q.route.nodes * 3) * HZ); }
        if (T.kerb && !v.platoon) {
            const ok = [];
            for (let i = 0; i < route.length; i++) {
                const s = g.segs[route[i]];
                const from = i === 0 ? 50 : 24;
                if (s.kind === 'lane' && s.len - from > 45) ok.push([i, from + (s.len - from - 40) * rnd(g.rb)]);
            }
            if (ok.length) { const c = pick(g.rb, ok); v.kerbRi = c[0]; v.kerbS = c[1]; }
        }
        seg.list.push(v);
        g.vehicles.push(v);
        g.stats.spawned++;
        if (g.vehicles.length > g.stats.maxVehicles) g.stats.maxVehicles = g.vehicles.length;
        if (T.aura) g.vans++;
        if (v.convoy) v.convoy.members[v.ci] = v;
        if (T.special) emit(g, { t: 'special', id: v.id, type: v.type });
        return v;
    }

    function find(list, id) { for (let i = 0; i < list.length; i++) if (list[i].id === id) return list[i]; return null; }

    /** ท้ายรถเลยปลาย seg ไปเท่าไร (ลบ = ยังคาอยู่) */
    function tailPast(g, v, seg) {
        let d = v.s - v.T.len;
        for (let k = v.ri - 1; k >= 0 && k >= v.ri - 4; k--) {
            if (v.route[k] === seg.id) return d;
            d += g.segs[v.route[k]].len;
        }
        return v.route[v.ri] === seg.id ? -1 : 999;
    }

    // ---------- สิทธิ์เข้าแยก: 0 ไปได้ · 1 ติดไฟ (เบรกไม่ทันก็ฝ่า) · 2 มีสิ่งกีดขวางจริง ----------
    function permit(g, v, conn, dist) {
        const n = g.nodes[conn.node];
        if (n.type === 'r') return ringPermit(g, v, n, conn, dist);
        if (n.passive) return 0;
        if (n.crash) return 2;
        if (n.walkers.length) return 2;
        if (v.T.runsRed) return n.trainIn ? 2 : 0;
        const go = n.dark || (n.sig === GREEN && (conn.mask >> n.phase) & 1);
        if (!go) return 1;
        if (n.def.clear) {
            const out = g.segs[conn.out], need = Math.min(v.T.len + 5, out.len - 8);
            if (rearOf(g, out) < need && tailSpeed(out) < (n.type === 'l' ? 26 : 14)) return 2; // รถหน้ายังไหลอยู่ก็ตามไปได้ (บนรางต้องไหลเร็วกว่า)
        }
        const box = n.box;
        if (box.length) {
            const looks = g.m.look || (n.def.look && !g.m.blind && !v.bold && v.v < 9);
            for (let i = 0; i < box.length; i++) {
                const b = box[i];
                if (b.seg.arm === conn.arm || !conn.conflicts[b.seg.local] || b.v.yielding) continue;
                if (looks || b.v.v < 2) return 2;
            }
        }
        return 0;
    }
    function ringPermit(g, v, n, conn, dist) {
        if (dist > 26) return 0;
        const e = n.entryArcs[conn.arm];
        const shortArc = g.segs[e.short], before = g.segs[e.before], after = g.segs[e.after];
        if (shortArc.list.length || (shortArc.lastOut && tailPast(g, shortArc.lastOut, shortArc) < 0)) return 2;
        for (let i = 0; i < before.list.length; i++) {
            const o = before.list[i];
            if (before.len - o.s < 15 && o.route[o.ri + 1] === e.short) return 2;
        }
        if (rearOf(g, after) < 4) return 2;
        return 0;
    }
    function gapClear(g, conn) { // เลี้ยวขวา: รถสวนทางว่างไหม
        const n = g.nodes[conn.node];
        for (let k = 0; k < conn.yieldTo.length; k++) {
            const c = g.segs[conn.yieldTo[k]];
            if (c.list.length) return false;
        }
        const arm = n.arms[(conn.arm + 2) % 4];
        if (!arm) return true;
        const lanes = [arm.through, arm.busIn];
        for (let q = 0; q < 2; q++) {
            if (lanes[q] < 0) continue;
            const l = g.segs[lanes[q]];
            for (let i = 0; i < l.list.length && i < 2; i++) {
                const o = l.list[i], d = l.len - o.s;
                if (d > 62 || o.side || o.broken) continue;
                const nc = o.route[o.ri + 1];
                if (conn.yieldTo.indexOf(nc) < 0) continue;
                const c = g.segs[nc];
                if (o.T.runsRed || n.dark || (n.sig === GREEN && (c.mask >> n.phase) & 1)) return false;
                if (o.v * o.v > 2 * o.T.brk * g.m.brakeNow * 1.6 * d && o.v > 8) return false;
            }
        }
        return true;
    }

    function filters(v, seg) { return (v.T.two || v.T.weave) && !seg.flooded; }

    // ---------- วางแผนความเร็ว ----------
    function plan(g, seg, v, idx) {
        const T = v.T, m = g.m;
        v.yielding = false; v.boxWait = false; v.indicator = 0;
        if (g.freeze > 0 || v.wreck || v.broken || v.side || v.dwell > 0) { v.nv = 0; return; }
        let cap = T.vmax * m.speedNow;
        if (seg.limit < cap) cap = seg.limit;
        cap *= seg.speed;
        const b = T.brk * m.brakeNow;
        const list = seg.list, filt = filters(v, seg);
        let gap = 1e9, lv = 0, found = false;
        v.latTo = 0;
        for (let j = idx - 1; j >= 0; j--) {
            const o = list[j];
            if (o.side) continue;
            const gp = o.s - o.T.len - v.s - 3;
            const small = o.T.two || o.T.weave;
            if (filt && !small) { if (gp < 14) v.latTo = 1; continue; }
            if (!T.two && o.T.two) { if (gp >= -1 && gp < gap) { gap = gp; lv = o.v; } continue; } // สองล้ออาจมุดอยู่ข้างรถใหญ่: ต้องดูคันถัดไปด้วย
            if (gp < gap) { gap = gp; lv = o.v; }
            found = true;
            break;
        }
        if (filt && v.latTo === 0 && idx + 1 < list.length) { // ยังเลยรถที่แซงไม่พ้น
            const o = list[idx + 1];
            if (!o.T.two && !o.side && o.s > v.s - T.len - 2) v.latTo = 1;
        }
        if (v.latTo && filt) cap = Math.min(cap, T.two ? 40 : 66);
        const dist = seg.len - v.s;
        const route = v.route;
        const nextId = v.ri + 1 < route.length ? route[v.ri + 1] : -1;
        if (seg.works && v.s <= seg.works.s && !seg.works.open) {
            const gp = seg.works.s - v.s - 2;
            if (gp < gap) { gap = gp; lv = 0; }
        }
        if (seg.kind === 'lane' && seg.node >= 0 && nextId >= 0) {
            const conn = g.segs[nextId];
            if (dist < 85) {
                if (conn.turn) v.indicator = conn.turn;
                const p = permit(g, v, conn, dist);
                if (p) {
                    const stop = dist - (T.two ? 1 : 8);
                    const run = p === 1 && v.v > 8 && v.v * v.v > 2 * b * 1.25 * Math.max(0, dist);
                    if (!run) {
                        if (stop < gap) { gap = stop; lv = 0; }
                        if (v.convoy && p === 1 && dist < 16 && v.v < 4) checkSplit(g, v, conn.node);
                    } else if (!v.ranAmber) { v.ranAmber = true; }
                }
                if (conn.limit < cap && dist < 50) { const c = Math.sqrt(conn.limit * conn.limit + 2 * b * dist); if (c < cap) cap = c; }
                if (g.nodes[conn.node].dark && dist < 30) cap = Math.min(cap, 28);
            }
        } else if (seg.kind === 'conn') {
            if (seg.turn) v.indicator = seg.turn;
            if (seg.yieldTo && v.s < seg.yieldAt + 1 && !gapClear(g, seg)) {
                const gp = seg.yieldAt - v.s;
                if (gp < gap) { gap = gp; lv = 0; }
                if (v.v < 12) v.yielding = true;
            }
            const box = g.nodes[seg.node].box;
            if (box.length > 1 && boxBlocked(g, v, seg, box)) { gap = 0; v.boxWait = true; }
        }
        if (!found && nextId >= 0) {
            const lo = seg.lastOut;
            if (lo && (!filt || lo.T.two || lo.T.weave)) {
                const tp = tailPast(g, lo, seg);
                if (tp < 0) { const gp = dist + tp - 3; if (gp > -T.len && gp < gap && !(lo.T.two && !T.two && gp < -1)) { gap = gp; lv = lo.v; } }
            }
            let ahead = dist;
            for (let k = 1; k <= 3 && ahead < 70; k++) {
                if (v.ri + k >= route.length) break;
                const ns = g.segs[route[v.ri + k]], l = ns.list;
                let hit = false;
                for (let i = l.length - 1; i >= 0; i--) {
                    const o = l[i];
                    if (o.side || (filt && !o.T.two && !o.T.weave)) continue;
                    const gp = ahead + o.s - o.T.len - 3;
                    if (gp < gap) { gap = gp; lv = o.v; }
                    hit = true;
                    break;
                }
                if (!hit && ns.lastOut && (!filt || ns.lastOut.T.two)) {
                    const tp = tailPast(g, ns.lastOut, ns);
                    if (tp < 0) { const gp = ahead + ns.len + tp - 3; if (gp < gap) { gap = gp; lv = ns.lastOut.v; } hit = true; }
                }
                if (hit) break;
                ahead += ns.len;
            }
        }
        if (gap < 200) {
            const safe = gap <= 0 ? 0 : Math.sqrt(lv * lv * 0.8 + 2 * b * gap);
            if (safe < cap) cap = safe;
        }
        if (v.breaking && seg.kind === 'lane' && dist > 12) { cap = 0; if (v.v < 1) { v.broken = true; v.breaking = false; v.smoking = false; emit(g, { t: 'broken', id: v.id }); } }
        if (v.v < 0.5) {
            if (cap < 3) { v.nv = 0; v.hold = T.hesitate ? Math.round((0.5 + rnd(g.rb) * T.hesitate) * HZ)  : Math.round((T.delay + (T.special ? 0 : m.sleepy)) * HZ); v.braking = true; return; }
            if (v.hold > 0) { v.hold--; v.nv = 0; return; }
        }
        let nv = v.v + T.acc * m.accNow * DT;
        if (nv > cap) nv = cap;
        const floor = v.v - b * 2.2 * DT;
        if (nv < floor && gap > 1.5) nv = floor;
        v.braking = nv < v.v - 0.4 || nv < 1;
        v.nv = nv < 0 ? 0 : nv;
    }

    function bodyPoint(g, v, back, out) {
        let k = v.ri, s = v.s - back;
        while (s < 0 && k > 0) { k--; s += g.segs[v.route[k]].len; }
        return M.pointAt(g.segs[v.route[k]], s, out);
    }
    /** รถที่จอดคาแยกมาก่อน ขวางเส้นทางเราไหม */
    function boxBlocked(g, v, seg, box) {
        let mine = -1;
        for (let i = 0; i < box.length; i++) if (box[i].v === v) mine = i;
        if (mine < 1) return false;
        for (let i = 0; i < mine; i++) {
            const o = box[i];
            if (o.v.v > 3 || o.seg.arm === seg.arm || !seg.conflicts[o.seg.local]) continue;
            for (let a = 5; a <= 13; a += 8) {
                let s = v.s + a, sg = seg;
                if (s > seg.len) { s -= seg.len; sg = g.segs[seg.out]; }
                M.pointAt(sg, s, pA);
                for (let c = 4; c < o.v.T.len; c += 8) {
                    bodyPoint(g, o.v, c, pB);
                    const dx = pA.x - pB.x, dy = pA.y - pB.y;
                    if (dx * dx + dy * dy < 64) return true;
                }
            }
        }
        return false;
    }

    function checkSplit(g, v, nodeIndex) {
        const c = v.convoy;
        if (c.split || v.ci === 0) return;
        const prev = c.members[v.ci - 1];
        if (prev && !prev.wreck && (prev.gone || prev.ri > v.ri)) {
            c.split = true;
            g.stats.failed++;
            emit(g, { t: 'paradeSplit', node: nodeIndex, id: v.id });
            loseHeart(g, 'parade', { node: nodeIndex, id: v.id });
        }
    }

    // ---------- เคลื่อนที่ ----------
    function leaveSeg(seg, v) {
        const l = seg.list;
        const i = l.indexOf(v);
        if (i >= 0) l.splice(i, 1);
    }
    function move(g, v) {
        v.plat = v.lat;
        if (v.lat < v.latTo) v.lat = Math.min(v.latTo, v.lat + 0.12);
        else if (v.lat > v.latTo) v.lat = Math.max(v.latTo, v.lat - 0.08);
        v.v = v.nv;
        v.ds = v.v * DT;
        if (g.freeze > 0) return;
        let seg = g.segs[v.route[v.ri]];
        if (v.dwell > 0) {
            if (--v.dwell === 0 && v.side && !canRejoin(seg, v)) v.dwell = 1;
            else if (v.dwell === 0) { v.side = false; emit(g, { t: 'pickup', id: v.id }); }
            return;
        }
        if (v.wreck || v.broken) return;
        v.s += v.ds; v.odo += v.ds;
        if (v.ri === v.kerbRi && v.s >= v.kerbS) {
            v.kerbRi = -1;
            v.dwell = Math.round(v.T.kerbSec * HZ * (0.8 + 0.4 * rnd(g.rb)));
            if (v.T.kerb === 'side') v.side = true;
            emit(g, { t: 'kerb', id: v.id });
        }
        while (v.s >= seg.len) {
            leaveSeg(seg, v);
            seg.lastOut = v;
            if (v.ri + 1 >= v.route.length) { clearVehicle(g, v); return; }
            v.s -= seg.len;
            v.ri++;
            seg = g.segs[v.route[v.ri]];
            let at = seg.list.length;
            while (at > 0 && seg.list[at - 1].s < v.s) at--;
            seg.list.splice(at, 0, v);
            if (seg.kind === 'conn' && !seg.ringExit) {
                const n = g.nodes[seg.node];
                v.ranAmber = false;
                if (n.signal && !n.passive) { n.box.push({ v: v, seg: seg, ri: v.ri }); if (!v.stopped) v.passes++; }
                else if (n.type === 'r' && !v.stopped) v.passes++;
                if (n.type === 'r') n.ringCount++;
            } else if (seg.ringExit) g.nodes[seg.node].ringCount--;
        }
        // ความอดทน
        if (v.v < 3 && !v.towing) {
            v.still++;
            if (v.still === 10) v.stopped = true;
            if (v.still === CUT_TICKS) { if (v.platoon && !v.platoon.cut) cutPlatoon(g, v); }
            if (v.still === 8 && v.chase && v.type === 'police' && !v.chase.failed) { v.chase.failed = true; emit(g, { t: 'escaped', id: v.id }); }
            if (g.tick >= g.graceUntil) v.wait++;
            v.waited++;
        } else {
            v.still = 0;
            if (v.wait > 0) v.wait -= 0.35;
        }
        const ratio = v.wait / v.pat;
        if (ratio > v.worst) v.worst = ratio;
        if (ratio > 0.55 && g.tick >= v.honk) { v.honk = g.tick + (ratio > 0.8 ? 45 : 100); emit(g, { t: 'horn', id: v.id, level: ratio > 0.8 ? 2 : 1 }); }
        if (ratio >= 1 && !v.angry && !v.T.special) {
            v.angry = true; v.wait = 0; v.pat = 1e9; // หมดความอดทนแล้วครั้งเดียวพอ
            g.graceUntil = g.tick + 75;
            g.stats.angry++;
            emit(g, { t: 'angry', id: v.id });
            loseHeart(g, 'patience', { id: v.id });
        }
        if (v.due > 0) v.due = Math.max(0, v.due - (v.still > 15 ? 2 : 1)); // จอดนิ่ง = เวลาหมดเร็วเป็นสองเท่า
        if (v.dueMax > 0 && v.due === 0 && !v.late) {
            v.late = true; v.siren = false;
            g.stats.failed++;
            emit(g, { t: 'late', id: v.id });
            loseHeart(g, 'ambulance', { id: v.id });
        }
    }
    /** ชุดรถโดนหยุด: หมดสิทธิ์โบนัส และทุกคันในชุดหงุดหงิดทันที */
    function cutPlatoon(g, v) {
        const c = v.platoon;
        c.cut = true;
        for (let i = 0; i < g.vehicles.length; i++) { const o = g.vehicles[i]; if (o.platoon === c) o.wait += o.pat * CUT_COST; }
        emit(g, { t: 'platoonCut', id: v.id, platoon: c.id });
    }
    /** สลับไฟให้ทางที่ไม่มีใครรอ ทั้งที่อีกทางกำลังไหล: คนที่โดนเบรกหงุดหงิด คอมโบหล่น */
    function needless(g, n, target) {
        if (n.type === 'p' && target === 1 ? n.crowd > 0 : n.type === 'b' && target === 1 ? n.boats.length || nearEvent(g, n, 'boat') : n.type === 'l' && target === 1 ? n.trainIn || trainSoon(g, n, 270) : pressure(g, n, target) > 0) return;
        let hit = 0;
        for (let i = 0; i < n.conns.length; i++) {
            const c = g.segs[n.conns[i]];
            if (!((c.mask >> n.phase) & 1) || ((c.mask >> target) & 1)) continue;
            const arm = n.arms[c.arm], ids = [arm.in, arm.through, arm.pocket, arm.busIn];
            for (let q = 0; q < 4; q++) {
                if (ids[q] === undefined || ids[q] < 0 || ids.indexOf(ids[q]) !== q) continue;
                const s = g.segs[ids[q]];
                for (let j = 0; j < s.list.length; j++) {
                    const v = s.list[j], d = s.len - v.s;
                    if (v.route[v.ri + 1] !== c.id || v.v < 20 || d < 18 || d > 90 || v.T.runsRed) continue;
                    v.wait += v.pat * NEEDLESS_COST; hit++;
                }
            }
        }
        if (!hit) return;
        g.stats.needless++;
        g.combo = Math.floor(g.combo * 0.6);
        emit(g, { t: 'needless', node: n.i, cars: hit });
    }
    function nearEvent(g, n, type) { return g.schedule.some(function (e) { return e.type === type && e.node === n.i && e.state === 'warned'; }); }
    function canRejoin(seg, v) {
        for (let i = 0; i < seg.list.length; i++) {
            const o = seg.list[i];
            if (o === v || o.side) continue;
            if (o.s > v.s - v.T.len - 4 && o.s - o.T.len < v.s + 4) return false;
            if (o.s <= v.s - v.T.len && o.v > 12 && v.s - v.T.len - o.s < 22) return false;
        }
        return true;
    }

    function removeVehicle(g, v) {
        v.gone = true;
        const seg = g.segs[v.route[v.ri]];
        leaveSeg(seg, v);
        if (v.T.aura) g.vans--;
        for (let k = v.ri; k >= 0 && k > v.ri - 4; k--) { const s = g.segs[v.route[k]]; if (s.lastOut === v) s.lastOut = null; }
        g.nodes.forEach(function (n) { if (n.box.length) n.box = n.box.filter(function (b) { return b.v !== v; }); });
        const i = g.vehicles.indexOf(v);
        if (i >= 0) g.vehicles.splice(i, 1);
    }

    function addScore(g, base) {
        const pts = Math.floor(base * g.m.points * (10 + Math.min(50, g.combo)) / 10);
        g.score += pts;
        return pts;
    }
    function clearVehicle(g, v) {
        const T = v.T;
        v.s = g.segs[v.route[v.ri]].len;
        g.stats.cleared++;
        g.stats.byType[v.type] = (g.stats.byType[v.type] || 0) + 1;
        bodyPoint(g, v, 0, pA);
        if (!v.stopped) {
            g.combo++;
            if (g.combo > g.stats.bestCombo) g.stats.bestCombo = g.combo;
            if (g.combo % 10 === 0) {
                emit(g, { t: 'combo', combo: g.combo });
                if (g.m.rhythm) g.tools.forEach(function (t) { t.cd = Math.max(0, t.cd - g.m.rhythm * HZ); });
            }
        } else if (v.worst >= 0.6) {
            const keep = g.m.comboKeep > 1 ? 0.85 : 0.5;
            if (g.combo > 3) emit(g, { t: 'comboDrop', from: g.combo });
            g.combo = Math.floor(g.combo * keep);
        }
        let base = T.pts;
        if (v.type === 'bus') base *= g.m.busPoints;
        if (v.type === 'delivery') base *= g.m.deliveryPoints;
        if (v.angry || v.late) base = Math.floor(base / 4);
        const pts = addScore(g, base);
        emit(g, { t: 'clear', id: v.id, type: v.type, x: pA.x, y: pA.y, points: pts, combo: g.combo, smooth: !v.stopped });
        if (!v.stopped && v.passes >= Math.max(2, g.m.waveNeed)) {
            g.stats.waves++;
            const w = addScore(g, 15 * v.passes * g.m.wavePoints);
            emit(g, { t: 'wave', id: v.id, junctions: v.passes, points: w, x: pA.x, y: pA.y });
        }
        if (v.type === 'ambulance' && !v.late) { g.stats.ambulances++; emit(g, { t: 'saved', id: v.id, left: v.due }); }
        if (v.convoy) {
            const c = v.convoy;
            if (++c.cleared === c.n && !c.split) { g.stats.parades++; emit(g, { t: 'paradeDone', points: addScore(g, 40 * c.n) }); }
        }
        if (v.platoon) {
            const c = v.platoon;
            if (++c.cleared === c.n && !c.cut) { g.stats.platoons++; emit(g, { t: 'platoonDone', platoon: c.id, points: addScore(g, 20 * c.n), x: pA.x, y: pA.y }); }
        }
        if (v.chase && ++v.chase.cleared === 2 && !v.chase.failed) { g.stats.chases++; emit(g, { t: 'caught', points: addScore(g, 150) }); }
        removeVehicle(g, v);
    }

    function loseHeart(g, why, info) {
        if (g.over) return;
        if (why === 'crash' && g.insurance > 0) { g.insurance--; emit(g, { t: 'insured' }); return; }
        g.combo = 0;
        g.hearts--;
        g.stats.heartsLost++;
        emit(g, Object.assign({ t: 'heart', why: why, left: g.hearts }, info || {}));
        if (g.hearts <= 0) finish(g, 'lose', why);
    }
    function finish(g, over, reason) {
        if (g.over) return;
        g.over = over; g.overReason = reason;
        if (over === 'win') g.score += g.hearts * 100;
        emit(g, { t: 'over', result: over, reason: reason });
    }

    // ---------- ชน ----------
    function stepBoxes(g) {
        for (let k = 0; k < g.nodes.length; k++) {
            const n = g.nodes[k], box = n.box;
            if (!box.length) continue;
            let w = 0;
            for (let i = 0; i < box.length; i++) {
                const b = box[i], v = b.v;
                if (!v.gone && (v.ri === b.ri || tailPast(g, v, b.seg) < 0)) box[w++] = b;
            }
            box.length = w;
            if (w < 2) continue;
            for (let i = 0; i < w; i++) for (let j = i + 1; j < w; j++) {
                const a = box[i], b = box[j];
                if (a.seg.arm === b.seg.arm || !a.seg.conflicts[b.seg.local]) continue;
                const va = a.v, vb = b.v;
                if (va.wreck && vb.wreck) continue;
                if ((a.seg.mask & b.seg.mask) && !n.dark && !va.T.runsRed && !vb.T.runsRed) continue; // จังหวะเดียวกัน คนขับให้ทางกันเอง
                if (va.boxWait || vb.boxWait || va.yielding || vb.yielding || (va.v < 10 && vb.v < 10)) continue;
                if (overlap(g, va, vb)) crash(g, n, va, vb);
            }
        }
    }
    function overlap(g, a, b) {
        const r = (a.T.wid + b.T.wid) / 2 * 0.9, r2 = r * r;
        const ra = a.T.wid / 2, rb = b.T.wid / 2;
        for (let i = ra; i < a.T.len; i += 8) {
            bodyPoint(g, a, i, pA);
            for (let j = rb; j < b.T.len; j += 8) {
                bodyPoint(g, b, j, pB);
                const dx = pA.x - pB.x, dy = pA.y - pB.y;
                if (dx * dx + dy * dy < r2) return true;
            }
        }
        return false;
    }
    function crash(g, n, a, b) {
        bodyPoint(g, a, a.T.wid / 2, pA); bodyPoint(g, b || a, (b || a).T.wid / 2, pB);
        const fresh = !n.crash;
        const c = n.crash || { id: g.nextId++, node: n.i, x: (pA.x + pB.x) / 2, y: (pA.y + pB.y) / 2, ids: [], at: g.tick, tow: 0 };
        [a, b].forEach(function (v) {
            if (!v || v.wreck) return;
            v.wreck = c.id; v.v = v.nv = 0; v.dwell = 0; v.side = false; c.ids.push(v.id);
            if (v.due > 0 && !v.late) { v.due = 0; v.late = true; v.siren = false; }
        });
        if (!fresh) return;
        n.crash = c;
        g.crashes.push(c);
        g.stats.crashes++;
        emit(g, { t: 'crash', id: c.id, node: n.i, x: c.x, y: c.y, types: [a.type].concat(b ? [b.type] : []), ids: c.ids.slice() });
        if (!n.trainHit) loseHeart(g, 'crash', { node: n.i, x: c.x, y: c.y });
    }
    function stepTows(g) {
        for (let i = g.crashes.length - 1; i >= 0; i--) {
            const c = g.crashes[i];
            if (c.tow > 0 && --c.tow === 0) clearCrash(g, c);
        }
        for (let i = g.vehicles.length - 1; i >= 0; i--) {
            const v = g.vehicles[i];
            if (v && v.towing > 0 && --v.towing === 0) { g.stats.towed++; emit(g, { t: 'towed', id: v.id }); removeVehicle(g, v); }
        }
    }
    function clearCrash(g, c) {
        const n = g.nodes[c.node];
        n.crash = null; n.trainHit = false;
        c.ids.forEach(function (id) { const v = find(g.vehicles, id); if (v) removeVehicle(g, v); });
        g.crashes.splice(g.crashes.indexOf(c), 1);
        g.stats.towed++;
        emit(g, { t: 'towed', crash: c.id, node: n.i });
    }

    // ---------- ทางแยก ----------
    function startSwitch(g, n, target) {
        n.target = target;
        if (n.sig === GREEN) { n.sig = AMBER; n.t = Math.max(6, Math.round(AMBER_TICKS * g.m.amber)); }
    }
    function nodeReady(g, n) {
        if (n.type === 'b') return n.target === 1 ? !n.box.length : !n.boat;
        if (n.type === 'l') return n.target === 1 || !n.trainIn;
        return true;
    }
    function stepNodes(g) {
        for (let k = 0; k < g.nodes.length; k++) {
            const n = g.nodes[k];
            if (n.passive) continue;
            n.since++;
            if (n.fuse > 0) n.fuse--;
            if (n.officer > 0) { n.officer--; if (n.officer === 0) emit(g, { t: 'toolEnd', tool: 'officer', node: n.i }); }
            if (n.sig === AMBER) { if (--n.t <= 0) { n.sig = n.target < 0 ? HELD : ALLRED; n.since = 0; n.t = n.type === 'b' ? 34 : Math.max(4, Math.round(ALLRED_TICKS * g.m.amber)); } }
            else if (n.sig === ALLRED) {
                if (n.t > 0) n.t--;
                if (n.t <= 0 && nodeReady(g, n)) { n.sig = GREEN; n.phase = n.target; n.since = 0; emit(g, { t: 'green', node: n.i, phase: n.phase }); }
            }
            if (n.peds) stepCrowd(g, n);
            if (n.type === 'b') stepBoats(g, n);
            if ((n.officer > 0 || n.robot) && g.tick % 10 === 0) autoNode(g, n);
        }
        if (g.waveTool > 0) {
            g.waveTool--;
            g.nodes.forEach(function (n) {
                if (n.passive || n.dark || (n.type !== 'x' && n.type !== 't3')) return;
                const want = wavePhase(n, g.waveAxis);
                if (n.sig === HELD) { n.sig = ALLRED; n.t = 2; n.target = want; }
                else if (n.sig === GREEN ? n.phase !== want : n.target !== want) startSwitch(g, n, want);
            });
            if (g.waveTool === 0) emit(g, { t: 'toolEnd', tool: 'wave' });
        }
    }
    function wavePhase(n, axis) { return n.type === 't3' ? (n.main === axis ? 0 : 2) : axis; }
    function stepCrowd(g, n) {
        n.crowdAcc += n.pedRate * g.m.peds * (g.fx.school ? 3 : 1) / 1800;
        if (n.crowdAcc >= 1) { n.crowdAcc -= 1; if (n.crowd < 40) n.crowd++; }
        const walk = n.scramble && n.type !== 'p' ? n.sig === HELD : (n.sig === GREEN && n.phase === 1);
        if (walk && n.crowd > 0 && (!n.box.length || n.since > 20)) {
            if (++n.walkAcc >= 3) { n.walkAcc = 0; n.crowd--; n.walkers.push({ id: g.nextId++, t: 0, side: n.crowd % 2 }); }
            n.crowdWait = Math.max(0, n.crowdWait - 40);
        } else if (n.crowd > 0 && !walk && g.tick >= g.graceUntil) {
            if (++n.crowdWait >= CROWD_PATIENCE) {
                n.crowdWait = 0;
                g.graceUntil = g.tick + 75;
                g.stats.failed++;
                emit(g, { t: 'crowdAngry', node: n.i });
                for (let i = 0; i < Math.min(6, n.crowd); i++) n.walkers.push({ id: g.nextId++, t: -i * 4, side: i % 2 }); // เดินฝ่าไฟเลย
                n.crowd = Math.max(0, n.crowd - 6);
                loseHeart(g, 'crowd', { node: n.i });
            }
        }
        if (n.walkers.length) {
            let w = 0;
            for (let i = 0; i < n.walkers.length; i++) {
                const p = n.walkers[i];
                if (++p.t < WALK_TICKS) n.walkers[w++] = p;
                else { g.stats.peds++; g.score += 2; }
            }
            n.walkers.length = w;
            if (!w) emit(g, { t: 'crossed', node: n.i });
        }
    }
    function stepBoats(g, n) {
        if (n.boat) { if (++n.boat.t >= BOAT_TICKS) { n.boat = null; g.stats.boats++; emit(g, { t: 'boatDone', node: n.i, points: addScore(g, 40) }); } }
        else if (n.sig === GREEN && n.phase === 1 && n.boats.length) { n.boat = { id: n.boats.shift().id, t: 0 }; emit(g, { t: 'boat', node: n.i }); }
        for (let i = 0; i < n.boats.length; i++) {
            if (++n.boats[i].wait >= BOAT_PATIENCE) {
                n.boats.splice(i, 1);
                g.stats.failed++;
                emit(g, { t: 'boatAngry', node: n.i });
                loseHeart(g, 'boat', { node: n.i });
                break;
            }
        }
    }
    function stepTrains(g) {
        for (let i = g.trains.length - 1; i >= 0; i--) {
            const t = g.trains[i];
            t.pos += t.speed * DT * t.dir;
            const tail = t.pos - t.len * t.dir;
            g.map.rails[t.line].nodes.forEach(function (ni) {
                const n = g.nodes[ni];
                if (n.stage > g.stage) return;
                const at = t.horizontal ? n.x : n.y;
                const inside = t.dir > 0 ? (t.pos > at - 15 && tail < at + 15) : (t.pos < at + 15 && tail > at - 15);
                if (inside && !t.hit[ni]) {
                    t.hit[ni] = 1;
                    n.trainIn = true;
                    const closed = n.phase === 1 && n.sig === GREEN;
                    const on = n.box.filter(function (b) { return !b.v.wreck; });
                    emit(g, { t: 'train', node: ni, ok: closed && !on.length });
                    if (!closed) { n.sig = GREEN; n.phase = n.target = 1; n.since = 0; }
                    if (!closed || on.length) {
                        const first = !t.failed; // รถไฟขบวนเดียวเสียหัวใจได้ดวงเดียว
                        t.failed = true;
                        g.stats.failed++;
                        n.trainHit = true;
                        if (on.length) crash(g, n, on[0].v, on[1] ? on[1].v : null);
                        else n.trainHit = false;
                        if (first) loseHeart(g, 'train', { node: ni });
                    } else emit(g, { t: 'trainSafe', node: ni, points: addScore(g, 30) });
                } else if (!inside && t.hit[ni] === 1) { t.hit[ni] = 2; n.trainIn = false; }
            });
            const max = t.horizontal ? g.map.w : g.map.h;
            if (t.dir > 0 ? tail > max + 10 : tail < -10) { if (!t.failed) g.stats.trains++; g.trains.splice(i, 1); }
        }
    }

    /** แรงกดดันของรถที่รอใช้จังหวะนี้ (ใช้โดยจราจร/หุ่นยนต์ และเปิดให้ UI ใช้ทำคำใบ้ได้) */
    function pressure(g, n, phase) {
        let p = 0;
        for (let a = 0; a < 4; a++) {
            const arm = n.arms[a];
            if (!arm || arm.stage > g.stage) continue;
            const ids = arm.pocket >= 0 ? [arm.in, arm.through, arm.pocket] : [arm.through, arm.busIn];
            for (let q = 0; q < ids.length; q++) {
                if (ids[q] < 0) continue;
                const seg = g.segs[ids[q]];
                for (let i = 0; i < seg.list.length; i++) {
                    const v = seg.list[i];
                    if (v.side || v.broken || (seg.len - v.s > 130 && !v.T.siren)) continue;
                    let c = g.segs[v.route[v.ri + 1]];
                    if (c.kind !== 'conn') c = g.segs[v.route[v.ri + 2]];
                    if (!((c.mask >> phase) & 1)) continue;
                    const out = g.segs[c.out];
                    if (rearOf(g, out) < 14 && out.len < 1e6) { p += 0.2; continue; }
                    const r = v.wait / v.pat;
                    p += 1 + 8 * r * r + (v.type === 'ambulance' || v.type === 'parade' ? 8 : 0) + (v.type === 'bus' ? 0.6 : 0);
                }
            }
        }
        return p;
    }
    function trainSoon(g, n, ticks) {
        const pos = function (e) { return (e.dir > 0 ? 1 : 0); };
        for (let i = 0; i < g.trains.length; i++) {
            const t = g.trains[i];
            if (g.map.rails[t.line].nodes.indexOf(n.i) < 0 || t.hit[n.i] === 2) continue;
            const at = t.horizontal ? n.x : n.y;
            if ((at - t.pos) * t.dir / t.speed * HZ < ticks) return true;
        }
        for (let i = 0; i < g.schedule.length; i++) {
            const e = g.schedule[i];
            if (e.type !== 'train' || e.state !== 'warned') continue;
            const line = g.map.rails.filter(function (r) { return r.nodes.indexOf(e.node) >= 0; })[0];
            if (!line || line.nodes.indexOf(n.i) < 0) continue;
            const at = line.horizontal ? n.x : n.y, span = pos(e) ? at : (line.horizontal ? g.map.w : g.map.h) - at;
            if (e.at - g.tick + span / TRAIN_SPEED * HZ < ticks) return true;
        }
        return false;
    }
    function autoNode(g, n) {
        if (n.dark) { powerOn(g, n); return; }
        if (n.sig === HELD) { if (!n.walkers.length && (!n.crowd || n.since > 60)) { n.sig = ALLRED; n.t = 2; n.target = n.resume || 0; } return; }
        if (n.sig !== GREEN || n.crash) return;
        if (n.type === 'l') { const want = trainSoon(g, n, 80) || n.trainIn ? 1 : 0; if (want !== n.phase) startSwitch(g, n, want); return; }
        if (n.type === 'b') { const want = n.boats.length || n.boat ? 1 : 0; if (want !== n.phase && n.since > 60) startSwitch(g, n, want); return; }
        if (n.type === 'p') { const want = n.phase ? (n.crowd > 1 && n.since < 120 ? 1 : 0) : (n.crowd > 6 || n.crowdWait > 450 ? 1 : 0); if (want !== n.phase && n.since > 50) startSwitch(g, n, want); return; }
        if (n.type === 'g') { const busy = n.phase === 0 ? false : true; if (busy && n.since > 60) startSwitch(g, n, 0); return; }
        if (n.scramble && n.crowdWait > 500 && n.since > 45) { n.resume = (n.phase + 1) % n.def.phases; startSwitch(g, n, -1); return; }
        if (n.since < 60) return;
        if (n.box.some(function (b) { return b.v.convoy && !b.v.convoy.split; })) return;
        let best = n.phase, top = pressure(g, n, n.phase) * 1.25 + 0.8;
        for (let p = 0; p < n.def.phases; p++) { const q = pressure(g, n, p); if (p !== n.phase && q > top) { best = p; top = q; } }
        if (best !== n.phase) startSwitch(g, n, best);
    }

    function stepVans(g) {
        for (let i = 0; i < g.vehicles.length; i++) {
            const van = g.vehicles[i];
            if (!van.T.aura || van.wreck) continue;
            bodyPoint(g, van, 9, pA);
            const r2 = van.T.aura * van.T.aura;
            for (let j = 0; j < g.vehicles.length; j++) {
                const v = g.vehicles[j];
                if (v === van || v.wait < 30) continue;
                bodyPoint(g, v, v.T.len / 2, pB);
                const dx = pA.x - pB.x, dy = pA.y - pB.y;
                if (dx * dx + dy * dy < r2) { v.wait = Math.max(0, v.wait - v.pat * 0.07); g.stats.healed++; }
            }
        }
    }

    function sortList(l) {
        for (let i = 1; i < l.length; i++) {
            const v = l[i];
            let j = i - 1;
            while (j >= 0 && l[j].s < v.s) { l[j + 1] = l[j]; j--; }
            l[j + 1] = v;
        }
    }

    // ---------- เดินเกม 1 tick ----------
    function step(g) {
        if (g.over || g.offer) return false;
        g.events = g.queued; g.queued = []; g.inStep = true;
        stepSchedule(g);
        if (g.mode !== 'campaign') {
            endlessEvents(g);
            if (g.tick % 150 === 0) recalcMods(g);
        }
        if (g.freeze > 0 && --g.freeze === 0) emit(g, { t: 'toolEnd', tool: 'freeze' });
        for (let i = 0; i < g.tools.length; i++) if (g.tools[i].cd > 0) g.tools[i].cd--;
        stepSpawn(g);
        stepNodes(g);
        if (!g.freeze) stepTrains(g);
        const segs = g.segs;
        for (let i = 0; i < segs.length; i++) {
            const seg = segs[i], l = seg.list;
            if (seg.works) { if (++seg.works.t >= (seg.works.open ? 120 : 130)) { seg.works.t = 0; seg.works.open = !seg.works.open; } }
            for (let j = 0; j < l.length; j++) plan(g, seg, l[j], j);
        }
        const vs = g.vehicles;
        for (let i = vs.length - 1; i >= 0; i--) if (vs[i]) move(g, vs[i]);
        for (let i = 0; i < segs.length; i++) {
            const seg = segs[i];
            if (seg.list.length > 1) sortList(seg.list);
            if (seg.lastOut && (seg.lastOut.gone || tailPast(g, seg.lastOut, seg) >= 0)) seg.lastOut = null;
        }
        stepBoxes(g);
        stepTows(g);
        if (g.vans > 0 && g.tick % 10 === 0) stepVans(g);
        g.tick++;
        if (!g.over) checkEnd(g);
        g.inStep = false;
        return true;
    }

    function goalValue(g, type) {
        const s = g.stats;
        switch (type) {
        case 'clear': return s.cleared;
        case 'survive': return Math.floor(g.tick / HZ);
        case 'ambulances': return s.ambulances;
        case 'parades': return s.parades;
        case 'chases': return s.chases;
        case 'trains': return s.trains;
        case 'boats': return s.boats;
        case 'peds': return s.peds;
        case 'waves': return s.waves;
        case 'platoons': return s.platoons;
        case 'score': return g.score;
        case 'combo': return s.bestCombo;
        case 'hearts': return g.hearts;
        case 'buses': return s.byType.bus || 0;
        case 'delivery': return s.byType.delivery || 0;
        case 'nocrash': return s.crashes ? 0 : 1;
        case 'notools': return s.toolsUsed ? 0 : 1;
        case 'calm': return s.angry ? 0 : 1;
        case 'taps': return s.taps;
        case 'time': return Math.ceil(g.tick / HZ);
        default: return 0;
        }
    }
    /** taps/time = ยิ่งน้อยยิ่งดี */
    function goalMet(g, goal) {
        const x = goalValue(g, goal.type);
        return goal.type === 'taps' || goal.type === 'time' ? x <= goal.n : x >= (goal.n || 1);
    }
    function checkEnd(g) {
        if (g.mode === 'campaign') {
            const goal = g.level.goal;
            const full = goal.type === 'survive' || g.level.full; // full = เล่นจนหมดเวลาแล้วค่อยนับ
            if (full ? g.tick >= g.timeLimit && (goal.type === 'survive' || goalMet(g, goal)) : goalMet(g, goal)) { finish(g, 'win', 'goal'); return; }
            if (g.tick >= g.timeLimit) finish(g, 'lose', 'time');
            return;
        }
        if (g.tick >= ENDLESS_MAX_TICKS) { finish(g, 'win', 'limit'); return; }
        if (g.tick % ENDLESS_STAGE_TICKS === 0) {
            if (g.stage < g.map.maxStage) {
                g.stage++;
                M.computeRoutes(g.map, g.stage, g.level.turn);
                refreshNodes(g);
                g.portals.forEach(function (p) { if (p.stage === g.stage) p.nextAt = g.tick + 90; });
                emit(g, { t: 'grow', stage: g.stage });
            }
            g.offer = drawPerks(g);
            emit(g, { t: 'offer', perks: g.offer.slice() });
        }
    }
    function drawPerks(g) {
        const pool = D.PERK_IDS.filter(function (id) {
            const p = D.PERKS[id];
            if (g.perks.filter(function (x) { return x === id; }).length >= p.max) return false;
            if (id === 'gamble' && g.hearts < 2) return false;
            if (id === 'heart' && g.hearts >= 6) return false;
            if (id === 'robot' && !g.nodes.some(function (n) { return !n.passive && !n.robot && (n.type === 'x' || n.type === 't3'); })) return false;
            if (p.needs && !g.nodes.some(function (n) { return n.peds && n.stage <= g.stage; })) return false;
            return true;
        });
        const out = [];
        while (out.length < 3 && pool.length) out.push(pool.splice(Math.floor(rnd(g.re) * pool.length), 1)[0]);
        return out;
    }
    function takePerk(g, i) {
        const id = g.offer[i];
        g.offer = null;
        g.perks.push(id);
        const once = D.PERKS[id].once;
        if (once === 'heart') { g.hearts++; g.maxHearts = Math.max(g.maxHearts, g.hearts); }
        if (once === 'gamble') g.hearts--;
        if (once === 'insurance') g.insurance++;
        if (once === 'robot') {
            const list = g.nodes.filter(function (n) { return !n.passive && !n.robot && (n.type === 'x' || n.type === 't3'); });
            if (list.length) pick(g.re, list).robot = true;
        }
        recalcMods(g);
        emit(g, { t: 'perk', perk: id });
    }

    // ---------- การกระทำของผู้เล่น ----------
    /**
     * act(g, ชื่อหรือรหัส, เป้า) → true ถ้ารับ (และจดลง g.log แล้ว)
     * tap(node) hold(node) tow(vehicleId) perk(0-2) end · officer(node) freeze towAll wave(0 เหนือใต้ | 1 ออกตก) calm
     */
    function act(g, name, target) {
        const code = typeof name === 'number' ? name : ACTIONS[name];
        const t = target === undefined || target === null ? 0 : target;
        if (code === undefined || !Number.isInteger(t) || t < 0 || g.over) return false;
        if (code !== 6 && g.log.length >= MAX_ACTIONS) return false; // จบรอบได้เสมอ ไม่ติดเพดานการแตะ
        if (code !== 6 && g.log.length >= BURST && g.log[g.log.length - BURST][0] > g.tick - HZ) return false;
        if (g.offer && code !== 5 && code !== 6) return false;
        if (!perform(g, code, t)) return false;
        g.log.push([g.tick, code, t]);
        return true;
    }
    function perform(g, code, t) {
        const n = g.nodes[t];
        switch (code) {
        case 0:
            if (!n || n.passive) return false;
            if (n.crash && !n.crash.tow) return startTow(g, n.crash); // เรียกรถลากไม่นับเป็นการสลับไฟ
            g.stats.taps++;
            if (n.dark) {
                n.restart++;
                emit(g, { t: 'spark', node: n.i, count: n.restart });
                if (n.restart >= 5) { g.stats.restarts++; powerOn(g, n); }
                return true;
            }
            if (n.sig === HELD) { n.target = n.resume; n.sig = ALLRED; n.t = 3; }
            else if (n.sig === GREEN) { needless(g, n, (n.phase + 1) % n.def.phases); startSwitch(g, n, (n.phase + 1) % n.def.phases); }
            else n.target = ((n.target < 0 ? n.phase : n.target) + 1) % n.def.phases;
            emit(g, { t: 'switch', node: n.i, to: n.target });
            return true;
        case 1:
            if (!n || n.passive || n.dark || n.sig === HELD || (n.type !== 'x' && n.type !== 't3' && n.type !== 'o')) return false;
            g.stats.holds++;
            n.resume = ((n.sig === GREEN || n.target < 0 ? n.phase + 1 : n.target)) % n.def.phases;
            n.target = -1;
            if (n.sig === GREEN) startSwitch(g, n, -1);
            else if (n.sig === ALLRED) { n.sig = HELD; n.since = 0; }
            emit(g, { t: 'hold', node: n.i });
            return true;
        case 3: {
            const v = find(g.vehicles, t);
            if (!v) return false;
            if (v.wreck) { const c = find(g.crashes, v.wreck); return c && !c.tow ? startTow(g, c) : false; }
            if (!v.broken || v.towing) return false;
            v.towing = Math.max(1, Math.round(TOW_TICKS * g.m.tow));
            emit(g, { t: 'tow', id: v.id });
            return true;
        }
        case 5:
            if (!g.offer || t >= g.offer.length) return false;
            takePerk(g, t);
            if (g.hearts <= 0) finish(g, 'lose', 'gamble');
            return true;
        case 6:
            if (g.mode === 'campaign') return false;
            g.offer = null;
            finish(g, 'lose', 'quit');
            return true;
        }
        if (ACTION_TOOL[code]) return useTool(g, ACTION_TOOL[code], t);
        if (code >= 90) return debugAct(g, code, t);
        return false;
    }
    function startTow(g, c) {
        c.tow = Math.max(1, Math.round(TOW_TICKS * g.m.tow));
        emit(g, { t: 'tow', crash: c.id, node: c.node });
        return true;
    }
    function useTool(g, id, t) {
        const tool = g.tools.filter(function (x) { return x.id === id; })[0];
        if (!tool || tool.cd > 0) return false;
        const dur = Math.round(D.TOOLS[id].dur[tool.level] * HZ);
        if (id === 'officer') {
            const n = g.nodes[t];
            if (!n || n.passive) return false;
            n.officer = dur;
            if (n.dark) powerOn(g, n);
        } else if (id === 'freeze') g.freeze = dur;
        else if (id === 'tow') {
            const broken = g.vehicles.filter(function (v) { return v.broken; });
            if (!g.crashes.length && !broken.length) return false;
            g.crashes.slice().forEach(function (c) { clearCrash(g, c); });
            broken.forEach(function (v) { g.stats.towed++; emit(g, { t: 'towed', id: v.id }); removeVehicle(g, v); });
        } else if (id === 'wave') {
            if (t > 1) return false;
            g.waveTool = dur; g.waveAxis = t;
        } else {
            g.vehicles.forEach(function (v) { v.wait = 0; });
            g.nodes.forEach(function (n) { n.crowdWait = 0; });
        }
        tool.cd = tool.cdMax;
        g.stats.toolsUsed++;
        emit(g, { t: 'tool', tool: id, target: t });
        return true;
    }
    /** ของแอดมิน (/m) — ใช้แล้ว g.debug = true และ server ไม่บันทึกรอบนี้ */
    function debugAct(g, code, t) {
        if (code === 90) { // ชนิดรถ * 32 + ทางเข้า (31 = สุ่ม)
            const type = D.VEHICLE_IDS[t >> 5];
            const open = g.portals.filter(function (p) { return p.stage <= g.stage && p.routes.length; });
            const p = g.portals[t & 31] || pick(g.re, open);
            if (!type || !p.routes.length) return false;
            p.pending.unshift({ type: type, route: routeFor(g, p.i, type, null), at: g.tick });
        } else if (code === 91) { // ลำดับเหตุการณ์ใน EVENT_IDS
            if (!EVENT_IDS[t]) return false;
            schedule(g, EVENT_IDS[t], g.tick + Math.round(D.EVENTS[EVENT_IDS[t]].lead * HZ), {});
        } else if (code === 92) { g.hearts++; g.maxHearts = Math.max(g.maxHearts, g.hearts); }
        else if (code === 93) {
            const until = g.tick + Math.min(120, Math.max(1, t)) * HZ, keep = g.hearts;
            g.debug = true;
            while (g.tick < until && !g.over && !g.offer) { g.hearts = 99; step(g); }
            g.hearts = keep;
        } else if (code === 94) finish(g, 'win', 'debug');
        else return false;
        g.debug = true;
        emit(g, { t: 'debug', code: code });
        return true;
    }
    function debugSpawnTarget(type, portal) { return D.VEHICLE_IDS.indexOf(type) * 32 + (portal === undefined || portal === null ? 31 : portal); }
    function debugEventTarget(type) { return EVENT_IDS.indexOf(type); }

    // ---------- สรุปผล / เล่นซ้ำ ----------
    function result(g) {
        const win = g.over === 'win';
        const goals = g.mode === 'campaign' ? [g.level.goal].concat(g.level.stars).map(function (goal) {
            return { type: goal.type, n: goal.n || 1, value: goalValue(g, goal.type), met: win && (goal.type === 'survive' || goalMet(g, goal)) };
        }) : [];
        return {
            mode: g.mode, levelId: g.levelId, seed: g.seed, over: g.over, reason: g.overReason, win: win, debug: g.debug,
            score: g.score, hearts: Math.max(0, g.hearts), ticks: g.tick, stage: g.stage, perks: g.perks.slice(), modifiers: g.modifiers.slice(),
            goals: goals, stars: goals.filter(function (x) { return x.met; }).length, stats: g.stats
        };
    }

    const SEED_RE = /^[a-z0-9-]{1,40}$/;
    /** ตรวจรูปแบบข้อมูลก่อนเล่นซ้ำ → ข้อความบอกสาเหตุ หรือ null ถ้าใช้ได้ */
    function checkRun(run) {
        if (!run || typeof run !== 'object') return 'bad-run';
        if (['campaign', 'endless', 'daily'].indexOf(run.mode) < 0) return 'bad-mode';
        if (run.mode === 'campaign' && !L.getLevel(run.levelId)) return 'bad-level';
        if (typeof run.seed !== 'string' || !SEED_RE.test(run.seed)) return 'bad-seed';
        const tools = run.tools || [];
        if (!Array.isArray(tools) || tools.length > D.MAX_EQUIPPED || tools.some(function (t, i) { return typeof t !== 'string' || !Object.prototype.hasOwnProperty.call(D.TOOLS, t) || tools.indexOf(t) !== i; })) return 'bad-tools';
        const log = run.log;
        if (!Array.isArray(log)) return 'bad-log';
        const tail = log[log.length - 1], ends = Array.isArray(tail) && tail[1] === 6 ? 1 : 0;
        if (log.length > MAX_ACTIONS + ends) return 'bad-log';
        const max = run.mode === 'campaign' ? L.getLevel(run.levelId).time * HZ : ENDLESS_MAX_TICKS;
        let prev = 0;
        for (let i = 0; i < log.length; i++) {
            const e = log[i];
            if (!Array.isArray(e) || e.length !== 3 || !Number.isInteger(e[0]) || !Number.isInteger(e[1]) || !Number.isInteger(e[2])) return 'bad-entry';
            if (e[0] < prev || e[0] > max || e[2] < 0) return 'bad-entry';
            if (e[1] >= 90) return 'debug';
            prev = e[0];
        }
        return null;
    }
    /**
     * ตัวเล่นซ้ำแบบแบ่งช่วง: r.run(จำนวน tick) คืน true เมื่อจบ → r.error หรือ r.game
     * mark = { tick, n, digest } จุดที่เคยตรวจแล้ว (หลังการแตะ n ครั้ง) ถ้ามาถึงแล้วสถานะไม่ตรง = เครื่องเกมเปลี่ยนไป → 'diverged'
     * r.until = หยุดรอที่ tick นี้ (run คืน true แต่ done ยังเป็น false) ต่อการแตะลงใน run.log แล้วเลื่อน until ไปต่อได้
     */
    function createReplay(run, mark) {
        const bad = checkRun(run);
        if (bad) return { error: bad, done: true, game: null, run: function () { return true; } };
        const g = createGame(run);
        const log = run.log;
        let i = 0;
        const r = {
            error: null, done: false, game: g, until: undefined,
            run: function (ticks) {
                let left = ticks;
                while (!r.done) {
                    for (;;) {
                        if (mark && i === mark.n && g.tick === mark.tick) { if (digest(g) !== mark.digest) break; mark = null; }
                        if (i >= log.length || log[i][0] !== g.tick || g.over) break;
                        if (!act(g, log[i][1], log[i][2])) { r.error = 'rejected-action'; r.done = true; return true; }
                        i++;
                    }
                    if (mark && (g.over || g.tick >= mark.tick)) { r.error = 'diverged'; r.done = true; return true; }
                    if (g.over) { if (i < log.length) r.error = 'after-over'; r.done = true; return true; }
                    if (r.until !== undefined && g.tick >= r.until) return true;
                    if (g.offer) { r.error = 'unfinished'; r.done = true; return true; }
                    if (left-- <= 0) return false;
                    step(g);
                }
                return true;
            }
        };
        return r;
    }
    function replay(run) {
        const r = createReplay(run);
        while (!r.run(5000)) { /* เล่นจนจบ */ }
        return { ok: !r.error, reason: r.error, result: r.error ? null : result(r.game), game: r.game };
    }
    /** ข้อมูลที่ client ต้องส่งให้ server */
    function exportRun(g, runId) {
        const lv = {};
        g.tools.forEach(function (t) { lv[t.id] = t.level; });
        return { runId: runId, mode: g.mode, levelId: g.mode === 'campaign' ? g.levelId : undefined, seed: g.seed, tools: g.tools.map(function (t) { return t.id; }), toolLevels: lv, log: g.log };
    }

    // ---------- ตัวช่วยวาด ----------
    /**
     * ตำแหน่งรถสำหรับวาด · alpha 0..1 ระหว่าง tick ก่อนหน้ากับ tick ปัจจุบัน (ไล่ตามเส้นทางจริง ไม่ตัดโค้ง)
     * out = { x, y, dx, dy, lat } จุดกลางตัวรถ + เวกเตอร์ทิศ (หน่วย 1) + การเบี่ยงข้าง (+ = ไปทางกลางถนน, รวมใน x,y แล้ว)
     */
    function pose(g, v, alpha, out) {
        const back = (1 - (alpha === undefined ? 1 : alpha)) * (g.freeze ? 0 : v.ds);
        bodyPoint(g, v, back, pA);
        bodyPoint(g, v, back + v.T.len, pB);
        let dx = pA.x - pB.x, dy = pA.y - pB.y;
        const d = Math.sqrt(dx * dx + dy * dy) || 1;
        dx /= d; dy /= d;
        const lat = v.plat + (v.lat - v.plat) * (alpha === undefined ? 1 : alpha);
        const off = v.side ? -8 : lat * (v.T.two ? 6.5 : 10);
        out.x = (pA.x + pB.x) / 2 - dy * off;
        out.y = (pA.y + pB.y) / 2 + dx * off;
        out.dx = dx; out.dy = dy; out.lat = off;
        return out;
    }
    /** สถานะไฟของแขนหนึ่ง: 'green' | 'amber' | 'red' | 'dark' | 'none' (turn: ใช้กับแยก 3 จังหวะ) */
    function armLight(g, n, arm, turn) {
        if (n.passive || !n.arms[arm]) return 'none';
        if (n.dark) return 'dark';
        let on = false;
        for (let i = 0; i < n.conns.length; i++) {
            const c = g.segs[n.conns[i]];
            if (c.arm === arm && (turn === undefined || c.turn === turn) && (c.mask >> n.phase) & 1) on = true;
        }
        if (!on || n.sig === ALLRED || n.sig === HELD) return 'red';
        return n.sig === GREEN ? 'green' : 'amber';
    }
    /** ไอคอนเตือนเหตุการณ์ · all = true เห็นทั้งหมดรวมที่ยังไม่เตือน (ใช้กับ /m) */
    function forecast(g, all) {
        return g.schedule.filter(function (e) { return e.state !== 'done' && (all || e.state !== 'hidden'); }).map(function (e) {
            return { id: e.id, type: e.type, icon: D.EVENTS[e.type].icon, title: D.EVENTS[e.type].title, state: e.state, node: e.node, portal: e.portal, seg: e.seg, vehicle: e.vehicle, inTicks: Math.max(0, e.at - g.tick), leftTicks: e.state === 'active' ? Math.max(0, e.end - g.tick) : 0 };
        });
    }
    /** ลายนิ้วมือของสถานะ (ใช้ทดสอบความเท่ากัน) */
    function digest(g) {
        const parts = [g.tick, g.score, g.hearts, g.combo, g.rs.a, g.rb.a, g.re.a, g.vehicles.length];
        g.vehicles.forEach(function (v) { parts.push(v.id, v.ri, v.s, v.v, v.wait); });
        g.nodes.forEach(function (n) { parts.push(n.phase, n.sig, n.t, n.crowd); });
        return hashString(parts.join('|'));
    }

    return {
        HZ, ACTIONS, TOOL_ACTION, SIGNALS, GREEN, AMBER, ALLRED, HELD, DARK, EVENT_IDS, MAX_ACTIONS, BURST, ENDLESS_MAX_TICKS,
        WALK_TICKS, CROWD_PATIENCE, BOAT_PATIENCE, BOAT_TICKS, TRAIN_SPEED,
        hashString, rnd, createGame, step, act, result, checkRun, createReplay, replay, exportRun, dailyModifiers,
        pose, bodyPoint, armLight, forecast, pressure, trainSoon, goalValue, goalMet, digest, debugSpawnTarget, debugEventTarget, schedule
    };
});

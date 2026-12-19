/**
 * สี่แยกวุ่นวาย — ตัวแปลงแผนที่: คำอธิบายสั้นๆ → ช่องทางวิ่ง (segment) + ทางแยก + เส้นทาง
 *
 * ขับชิดซ้าย · ทิศ 0=เหนือ 1=ออก 2=ใต้ 3=ตก (แกน y ชี้ลง)
 * คำอธิบายแผนที่:
 *   nodes: { A: { x, y, t: 'x', stage?, scramble?, main?: 'NS'|'EW' } }
 *   links: ['A-B', { l: 'A-B', bus: true, stage: 2 }]          ถนนระหว่างทางแยก (ต้องอยู่แนวเดียวกัน)
 *   edges: ['A.N', { e: 'A.W', bus: true, stage: 1 }]           ถนนออกนอกแผนที่
 *   rails: [{ y: 180, nodes: ['L1','L2'] }]  rivers: [{ y: 260, w: 40, nodes: ['B1'] }]
 * ใช้เฉพาะ + - * / และ Math.sqrt (ผลเท่ากันทุกเครื่อง)
 */
(function (root, factory) {
    const defs = typeof module === 'object' && module.exports ? require('./traffic-defs') : root.TrafficDefs;
    const api = factory(defs);
    if (typeof module === 'object' && module.exports) module.exports = api;
    else root.TrafficMap = api;
})(typeof self !== 'undefined' ? self : this, function (D) {
    'use strict';

    const DX = [0, 1, 0, -1], DY = [-1, 0, 1, 0];
    const ARM = { N: 0, E: 1, S: 2, W: 3 };
    const ARM_NAMES = ['N', 'E', 'S', 'W'];
    const LANE = 7.5;          // ระยะเลนจากกลางถนน
    const BUS_EXTRA = 14;      // เลนรถเมล์อยู่ซ้ายสุด ห่างจากเลนปกติ
    const POCKET = 52;         // ความยาวช่องรอเลี้ยวขวาของแยก 3 จังหวะ
    const EDGE_OUT = 26, EXIT_OUT = 48;

    function dist2(ax, ay, bx, by) { const x = ax - bx, y = ay - by; return x * x + y * y; }

    function makeSeg(map, kind, pts, extra) {
        const n = pts.length / 2;
        const cum = [0];
        for (let i = 1; i < n; i++) cum.push(cum[i - 1] + Math.sqrt(dist2(pts[i * 2], pts[i * 2 + 1], pts[i * 2 - 2], pts[i * 2 - 1])));
        const seg = {
            id: map.segs.length, kind: kind, pts: pts, cum: cum, len: cum[n - 1], next: [],
            node: -1, arm: -1, out: -1, outArm: -1, turn: 0, mask: 0, local: -1, stage: 0, bus: false, pocket: false, limit: 999,
            conflicts: null, yieldAt: 0, yieldTo: null, portalIn: -1, portalOut: -1, fromNode: -1,
            // ส่วนที่เปลี่ยนระหว่างเล่น
            list: [], lastOut: null, speed: 1, works: null, flooded: 0
        };
        if (extra) Object.keys(extra).forEach(function (k) { seg[k] = extra[k]; });
        map.segs.push(seg);
        return seg;
    }

    /** ตำแหน่งบน segment ที่ระยะ s (นอกช่วงจะต่อเส้นตรงออกไป) → out.x/out.y */
    function pointAt(seg, s, out) {
        const cum = seg.cum, pts = seg.pts;
        let i = 1;
        while (i < cum.length - 1 && s > cum[i]) i++;
        const t = (s - cum[i - 1]) / (cum[i] - cum[i - 1]);
        const j = i * 2;
        out.x = pts[j - 2] + (pts[j] - pts[j - 2]) * t;
        out.y = pts[j - 1] + (pts[j + 1] - pts[j - 1]) * t;
        return out;
    }

    function cubic(x0, y0, hx, hy, x3, y3, gx, gy, k, steps) {
        const x1 = x0 + hx * k, y1 = y0 + hy * k, x2 = x3 - gx * k, y2 = y3 - gy * k;
        const out = [];
        for (let i = 0; i <= steps; i++) {
            const t = i / steps, u = 1 - t;
            const a = u * u * u, b = 3 * u * u * t, c = 3 * u * t * t, d = t * t * t;
            out.push(a * x0 + b * x1 + c * x2 + d * x3, a * y0 + b * y1 + c * y2 + d * y3);
        }
        return out;
    }

    // จุดบนวงเวียน (ทิศใต้เป็นหลัก แล้วหมุนทีละ 90 องศา) — เข้า/ออกของแต่ละแขน
    const RING = { ex: 9, ey: 20, r: 22 };
    function rot(x, y, arm) { // แขนใต้ = ไม่หมุน, ตก = หมุนตามเข็ม 90 (บนจอ)
        if (arm === 2) return [x, y];
        if (arm === 3) return [-y, x];
        if (arm === 0) return [-x, -y];
        return [y, -x];
    }

    function compile(def) {
        const map = { w: D.WORLD.w, h: D.WORLD.h, nodes: [], segs: [], portals: [], roads: [], rails: [], rivers: [], byId: {}, portalById: {} };
        Object.keys(def.nodes).forEach(function (id) {
            const n = def.nodes[id];
            const type = D.NODES[n.t || 'x'];
            const node = {
                i: map.nodes.length, id: id, type: type.id, x: n.x, y: n.y, half: [type.half, type.half, type.half, type.half],
                def: type, main: n.main === 'EW' ? 1 : 0, scramble: Boolean(n.scramble), stage: n.stage || 0, startPhase: n.phase || 0,
                arms: [null, null, null, null], conns: [], entryArcs: null, name: n.name || null
            };
            map.nodes.push(node);
            map.byId[id] = node;
        });

        // ถนน: รวบรวมก่อน เพื่อรู้ว่าแขนไหนกว้าง
        const roads = [];
        (def.links || []).forEach(function (raw) {
            const o = typeof raw === 'string' ? { l: raw } : raw;
            const ab = o.l.split('-');
            const a = map.byId[ab[0]], b = map.byId[ab[1]];
            if (!a || !b) throw new Error('bad link ' + o.l);
            const arm = a.x === b.x ? (b.y < a.y ? 0 : 2) : (a.y === b.y ? (b.x > a.x ? 1 : 3) : -1);
            if (arm < 0) throw new Error('link not straight ' + o.l);
            roads.push({ a: a, armA: arm, b: b, armB: (arm + 2) % 4, bus: Boolean(o.bus), stage: o.stage || 0 });
        });
        (def.edges || []).forEach(function (raw) {
            const o = typeof raw === 'string' ? { e: raw } : raw;
            const p = o.e.split('.');
            const a = map.byId[p[0]];
            if (!a) throw new Error('bad edge ' + o.e);
            roads.push({ a: a, armA: ARM[p[1]], b: null, armB: -1, bus: Boolean(o.bus), stage: o.stage || 0, name: o.e });
        });
        roads.forEach(function (r) {
            if (r.a.arms[r.armA] || (r.b && r.b.arms[r.armB])) throw new Error('arm used twice near ' + r.a.id);
            r.a.arms[r.armA] = { road: r, in: -1, through: -1, pocket: -1, busIn: -1, out: -1, busOut: -1, stage: r.stage };
            if (r.b) r.b.arms[r.armB] = { road: r, in: -1, through: -1, pocket: -1, busIn: -1, out: -1, busOut: -1, stage: r.stage };
        });
        map.nodes.forEach(function (node) {
            if (node.type !== 'x' && node.type !== 't3') return;
            for (let axis = 0; axis < 2; axis++) {
                const wide = [axis, axis + 2].some(function (k) { return node.arms[k] && node.arms[k].road.bus; });
                const cross = (axis + 1) % 2;
                if (wide) { node.half[cross] += BUS_EXTRA; node.half[cross + 2] += BUS_EXTRA; }
                if (node.type === 't3' && node.main === axis) { node.half[cross] += 4; node.half[cross + 2] += 4; }
            }
        });

        // เลนวิ่งทางเดียวจาก (จุดเริ่ม) ไปตามทิศ h
        function buildLane(fromNode, fromArm, toNode, toArm, road) {
            const h = fromNode ? fromArm : (toArm + 2) % 4;
            const hx = DX[h], hy = DY[h], lx = hy, ly = -hx; // ซ้ายของทิศวิ่ง
            let sx, sy, ex, ey;
            if (fromNode) { sx = fromNode.x + hx * fromNode.half[fromArm]; sy = fromNode.y + hy * fromNode.half[fromArm]; }
            else {
                sx = hx > 0 ? -EDGE_OUT : (hx < 0 ? map.w + EDGE_OUT : toNode.x);
                sy = hy > 0 ? -EDGE_OUT : (hy < 0 ? map.h + EDGE_OUT : toNode.y);
            }
            if (toNode) { ex = toNode.x - hx * toNode.half[toArm]; ey = toNode.y - hy * toNode.half[toArm]; }
            else {
                ex = hx > 0 ? map.w + EXIT_OUT : (hx < 0 ? -EXIT_OUT : fromNode.x);
                ey = hy > 0 ? map.h + EXIT_OUT : (hy < 0 ? -EXIT_OUT : fromNode.y);
            }
            const extra = { stage: road.stage, node: toNode ? toNode.i : -1, arm: toNode ? toArm : -1, fromNode: fromNode ? fromNode.i : -1, dir: h };
            function at(x, y, off) { return [x + lx * off, y + ly * off]; }
            if (road.bus) {
                const b = makeSeg(map, 'lane', at(sx, sy, LANE + BUS_EXTRA).concat(at(ex, ey, LANE + BUS_EXTRA)), Object.assign({ bus: true }, extra));
                if (toNode) toNode.arms[toArm].busIn = b.id;
                if (fromNode) fromNode.arms[fromArm].busOut = b.id;
            }
            const pocketed = toNode && toNode.type === 't3' && toNode.main === toArm % 2;
            let lane;
            if (pocketed) {
                const px = ex - hx * POCKET, py = ey - hy * POCKET, qx = ex - hx * (POCKET - 18), qy = ey - hy * (POCKET - 18);
                lane = makeSeg(map, 'lane', at(sx, sy, LANE).concat(at(px, py, LANE)), Object.assign({}, extra, { node: -1, splitNode: toNode.i }));
                if (lane.len < 20) throw new Error('road too short for pocket at ' + toNode.id);
                const t = makeSeg(map, 'lane', at(px, py, LANE).concat(at(qx, qy, 15), at(ex, ey, 15)), extra);
                const p = makeSeg(map, 'lane', at(px, py, LANE).concat(at(qx, qy, 3), at(ex, ey, 3)), Object.assign({}, extra, { pocket: true }));
                lane.next = [t.id, p.id];
                const arm = toNode.arms[toArm];
                arm.in = lane.id; arm.through = t.id; arm.pocket = p.id;
            } else {
                lane = makeSeg(map, 'lane', at(sx, sy, LANE).concat(at(ex, ey, LANE)), extra);
                if (lane.len < 18) throw new Error('road too short: ' + (fromNode ? fromNode.id : 'edge') + '>' + (toNode ? toNode.id : 'edge') + ' ' + lane.len);
                if (toNode) { toNode.arms[toArm].in = lane.id; toNode.arms[toArm].through = lane.id; }
            }
            if (fromNode) fromNode.arms[fromArm].out = lane.id;
            return lane;
        }
        roads.forEach(function (r) {
            const a = r.a, hx = DX[r.armA], hy = DY[r.armA];
            const bx = r.b ? r.b.x : (hx > 0 ? map.w : (hx < 0 ? 0 : a.x));
            const by = r.b ? r.b.y : (hy > 0 ? map.h : (hy < 0 ? 0 : a.y));
            map.roads.push({ x1: a.x, y1: a.y, x2: bx, y2: by, from: a.i, to: r.b ? r.b.i : -1, width: r.bus ? 58 : 30, bus: r.bus, stage: r.stage });
            const out = buildLane(a, r.armA, r.b, r.armB, r);
            const inn = buildLane(r.b, r.armB, a, r.armA, r);
            if (!r.b) {
                const portal = {
                    i: map.portals.length, id: r.name, node: a.i, arm: r.armA, x: bx, y: by, stage: r.stage,
                    in: inn.id, busIn: a.arms[r.armA].busIn, out: out.id, routes: [], total: 0
                };
                inn.portalIn = portal.i; out.portalOut = portal.i;
                if (portal.busIn >= 0) { map.segs[portal.busIn].portalIn = portal.i; map.segs[a.arms[r.armA].busOut].portalOut = portal.i; }
                map.portals.push(portal);
                map.portalById[r.name] = portal;
            }
        });

        map.nodes.forEach(function (node) { node.type === 'r' ? buildRing(map, node) : buildConns(map, node); });
        (def.rails || []).forEach(function (r) {
            map.rails.push({ x: r.x || 0, y: r.y || 0, horizontal: r.y !== undefined, nodes: r.nodes.map(function (id) { return map.byId[id].i; }) });
        });
        (def.rivers || []).forEach(function (r) {
            map.rivers.push({ x: r.x || 0, y: r.y || 0, horizontal: r.y !== undefined, w: r.w || 40, nodes: (r.nodes || []).map(function (id) { return map.byId[id].i; }) });
        });
        map.maxStage = roads.reduce(function (m, r) { return Math.max(m, r.stage); }, 0);
        map.nodes.forEach(function (n) { map.maxStage = Math.max(map.maxStage, n.stage); });
        return map;
    }

    /** เส้นเชื่อมในกล่องทางแยก + ตารางว่าเส้นไหนตัดกัน */
    function buildConns(map, node) {
        const conns = [];
        for (let a = 0; a < 4; a++) {
            const arm = node.arms[a];
            if (!arm) continue;
            const h = (a + 2) % 4;
            for (let b = 0; b < 4; b++) {
                const to = node.arms[b];
                if (b === a || !to) continue;
                const turn = b === h ? 0 : (b === (h + 3) % 4 ? -1 : 1);
                let phase = node.type === 'x' ? a % 2 : 0;
                if (node.type === 't3') phase = a % 2 !== node.main ? 2 : (turn === 1 ? 1 : 0);
                if (node.type === 'o') phase = a < b ? 0 : 1;
                let mask = 1 << phase;
                if (node.type === 'c') mask = 15;
                const fromIds = [];
                if (turn === 1 && arm.pocket >= 0) fromIds.push([arm.pocket, to.out]);
                else if (!(turn === -1 && arm.busIn >= 0)) fromIds.push([arm.through, to.out]);
                if (turn === 0 && arm.busIn >= 0) fromIds.push([arm.busIn, to.busOut >= 0 ? to.busOut : to.out]);
                fromIds.forEach(function (pair) {
                    const inSeg = map.segs[pair[0]], outSeg = map.segs[pair[1]];
                    const n = inSeg.pts.length;
                    const x0 = inSeg.pts[n - 2], y0 = inSeg.pts[n - 1], x3 = outSeg.pts[0], y3 = outSeg.pts[1];
                    let pts;
                    if (node.type === 'o') {
                        const hx = DX[h], hy = DY[h], hl = node.def.half - 15;
                        pts = [x0, y0, node.x - hx * hl, node.y - hy * hl, node.x + hx * hl, node.y + hy * hl, x3, y3];
                    } else if (turn === 0) pts = [x0, y0, x3, y3];
                    else {
                        const span = Math.abs(x3 - x0) + Math.abs(y3 - y0);
                        pts = cubic(x0, y0, DX[h], DY[h], x3, y3, DX[b], DY[b], span * (turn === 1 ? 0.1 : 0.28), 7);
                    }
                    const seg = makeSeg(map, 'conn', pts, {
                        node: node.i, arm: a, out: pair[1], outArm: b, turn: turn, mask: mask,
                        stage: Math.max(arm.stage, to.stage), limit: turn === 0 ? 999 : (turn === 1 ? 36 : 30), bus: inSeg.bus
                    });
                    seg.next = [pair[1]];
                    seg.local = conns.length;
                    inSeg.next.push(seg.id);
                    conns.push(seg);
                });
            }
        }
        const samples = conns.map(function (c) {
            const list = [], p = { x: 0, y: 0 };
            const steps = Math.ceil(c.len / 2.5);
            for (let i = 0; i <= steps; i++) { pointAt(c, c.len * i / steps, p); list.push([p.x, p.y, c.len * i / steps]); }
            return list;
        });
        conns.forEach(function (c, i) {
            c.conflicts = conns.map(function (o, j) {
                if (o.arm === c.arm) return false;
                for (let a = 0; a < samples[i].length; a++) for (let b = 0; b < samples[j].length; b++) {
                    if (dist2(samples[i][a][0], samples[i][a][1], samples[j][b][0], samples[j][b][1]) < 81) return true;
                }
                return false;
            });
        });
        conns.forEach(function (c, i) { // เลี้ยวขวาต้องรอรถสวนทาง
            if (c.turn !== 1 || node.type === 'o') return;
            const to = conns.filter(function (o) { return o.arm === (c.arm + 2) % 4 && o.turn !== 1 && c.conflicts[o.local] && (o.mask & c.mask); });
            if (!to.length) return;
            let at = c.len;
            to.forEach(function (o) {
                samples[i].forEach(function (p) {
                    if (p[2] < at && samples[o.local].some(function (q) { return dist2(p[0], p[1], q[0], q[1]) < 110; })) at = p[2];
                });
            });
            c.yieldAt = Math.max(3, at);
            c.yieldTo = to.map(function (o) { return o.id; });
        });
        node.conns = conns.map(function (c) { return c.id; });
    }

    /** วงเวียนวนตามเข็ม: แต่ละแขนมีจุดออกก่อนแล้วจุดเข้า */
    function buildRing(map, node) {
        const order = [2, 3, 0, 1];
        const isle = node.i;
        function P(x, y, arm) { const p = rot(x, y, arm); return [node.x + p[0], node.y + p[1]]; }
        const shortArc = [], longArc = [];
        order.forEach(function (arm) {
            shortArc[arm] = makeSeg(map, 'ring', P(RING.ex, RING.ey, arm).concat(P(0, RING.r, arm), P(-RING.ex, RING.ey, arm)), { node: isle, arm: arm, limit: 34 });
        });
        order.forEach(function (arm, i) {
            const nx = order[(i + 1) % 4];
            const mid = rot(-15.6, 15.6, arm);
            longArc[arm] = makeSeg(map, 'ring', P(-RING.ex, RING.ey, arm).concat([node.x + mid[0], node.y + mid[1]], P(RING.ex, RING.ey, nx)), { node: isle, arm: arm, limit: 34 });
            shortArc[arm].next = [longArc[arm].id];
        });
        order.forEach(function (arm, i) {
            const nx = order[(i + 1) % 4];
            longArc[arm].next = [shortArc[nx].id];
            longArc[arm].ringNext = nx;
        });
        node.entryArcs = [];
        order.forEach(function (arm, i) {
            const a = node.arms[arm];
            if (!a) return;
            const inSeg = map.segs[a.in], outSeg = map.segs[a.out], prev = order[(i + 3) % 4];
            const ent = makeSeg(map, 'conn', inSeg.pts.slice(-2).concat(P(-RING.ex, RING.ey, arm)), { node: isle, arm: arm, limit: 30, mask: 15, ringEntry: true, stage: a.stage });
            ent.next = [longArc[arm].id];
            inSeg.next.push(ent.id);
            const ex = makeSeg(map, 'conn', P(RING.ex, RING.ey, arm).concat(outSeg.pts.slice(0, 2)), { node: isle, arm: arm, limit: 34, mask: 15, stage: a.stage, ringExit: true });
            ex.next = [a.out];
            longArc[prev].next.push(ex.id);
            node.entryArcs[arm] = { short: shortArc[arm].id, before: longArc[prev].id, after: longArc[arm].id };
        });
    }

    // ---------- เส้นทาง ----------
    function shortest(map, start, stage, penalty) {
        const segs = map.segs, n = segs.length;
        const best = new Array(n).fill(Infinity), prev = new Array(n).fill(-1), done = new Array(n).fill(false);
        best[start] = segs[start].len;
        for (;;) {
            let cur = -1;
            for (let i = 0; i < n; i++) if (!done[i] && best[i] < Infinity && (cur < 0 || best[i] < best[cur])) cur = i;
            if (cur < 0) break;
            done[cur] = true;
            segs[cur].next.forEach(function (id) {
                const s = segs[id];
                if (s.stage > stage) return;
                const cost = best[cur] + s.len * (penalty && penalty[id] ? 1.7 : 1) + (s.turn ? 12 : 0);
                if (cost < best[id]) { best[id] = cost; prev[id] = cur; }
            });
        }
        return { best: best, prev: prev };
    }
    function trace(prev, end) { const out = []; for (let i = end; i >= 0; i = prev[i]) out.push(i); return out.reverse(); }

    /** คำนวณเส้นทางของทุกทางเข้าใหม่ (เรียกตอนเริ่มและตอนเมืองขยาย) */
    function computeRoutes(map, stage, turnWeight, bias) { // bias = { 'A.S': 3 } ปลายทางยอดนิยม
        const segs = map.segs;
        map.portals.forEach(function (p) {
            p.routes = []; p.total = 0; p.busRoute = null;
            if (p.stage > stage) return;
            function add(path, share) {
                let turns = 0, nodes = 0;
                path.forEach(function (id) {
                    const s = segs[id];
                    if (s.kind === 'conn') { if (s.turn) turns++; if (!s.ringExit) nodes++; }
                });
                const dest = segs[path[path.length - 1]].portalOut;
                let w = share * ((bias && bias[map.portals[dest].id]) || 1);
                for (let i = 0; i < turns; i++) w *= turnWeight;
                p.routes.push({ segs: path, turns: turns, nodes: nodes, dest: dest, w: w });
                p.total += w;
            }
            const first = shortest(map, p.in, stage, null);
            map.portals.forEach(function (q) {
                if (q === p || q.stage > stage || first.best[q.out] === Infinity) return;
                const path = trace(first.prev, q.out);
                const used = {};
                path.forEach(function (id) { if (segs[id].kind === 'lane' && id !== p.in && id !== q.out) used[id] = true; });
                let alt = null;
                if (Object.keys(used).length) {
                    const second = shortest(map, p.in, stage, used);
                    const other = trace(second.prev, q.out);
                    if (other.join() !== path.join()) alt = other;
                }
                add(path, alt ? 0.7 : 1);
                if (alt) add(alt, 0.3);
            });
            if (p.busIn >= 0) {
                const bus = shortest(map, p.busIn, stage, null);
                map.portals.forEach(function (q) {
                    if (q === p || q.stage > stage) return;
                    segs.forEach(function (s) {
                        if (s.bus && s.kind === 'lane' && s.portalOut === q.i && bus.best[s.id] < Infinity) p.busRoute = { segs: trace(bus.prev, s.id), turns: 0, nodes: 0, dest: q.i, w: 0 };
                    });
                });
            }
        });
    }

    return { compile, computeRoutes, pointAt, DX, DY, ARM, ARM_NAMES, LANE };
});

/**
 * สี่แยกวุ่นวาย — ภาพเมืองนิ่ง: ถนน แม่น้ำ ราง ตึก ต้นไม้ (วาดครั้งเดียวลง canvas ชั้นล่าง)
 * ทุกอย่างวาดในหน่วยแผนที่ · ถนนที่ยังไม่เปิด (โหมดไม่รู้จบ) เป็นลานก่อสร้าง
 */
(function () {
    'use strict';
    const A = window.TrafficArt, M = window.TrafficMap;
    const U = A.U_PER_M, TILE = 8 * U;
    const LOT = 42, UB = 6.2; // ที่ดินต่อตึก / ขนาดตึก
    const EDGE = 150; // วาดเลยขอบแผนที่ออกไป

    /** สกิน = สีพื้นเมือง + ชนิดต้นไม้ (แต่งหน้าตาอย่างเดียว) */
    const SKIN = {
        city: { tint: null, kerb: '#f4f6fb', kerbDark: '#66728f', road: null, line: '#ffc928', trees: ['tree_a', 'tree_b', 'tree_a', 'palm'] },
        neon: { tint: 'rgba(70,48,190,0.50)', kerb: '#ff4fd8', kerbDark: '#2a1a6e', road: 'rgba(24,14,70,0.55)', line: '#3fd9ff', trees: ['tree_purple', 'palm'], night: true },
        winter: { tint: 'rgba(255,255,255,0.62)', kerb: '#ffffff', kerbDark: '#93a9cf', road: 'rgba(190,210,240,0.20)', line: '#ffc928', trees: ['tree_b'], snow: true },
        blossom: { tint: 'rgba(255,150,200,0.22)', kerb: '#ffffff', kerbDark: '#9a6f97', road: null, line: '#ffd84a', trees: ['tree_pink', 'tree_pink', 'tree_purple', 'tree_yellow'] },
        future: { tint: 'rgba(86,120,255,0.36)', kerb: '#b9d2ff', kerbDark: '#2947a8', road: 'rgba(10,24,80,0.45)', line: '#7fe3ff', trees: ['tree_purple', 'tree_b'] }
    };
    const GROUND = { 1: 'rgba(64,112,226,0.20)', 2: 'rgba(92,60,214,0.26)', 3: 'rgba(40,132,240,0.20)', 4: 'rgba(224,70,160,0.15)', 5: 'rgba(44,72,210,0.26)' }; // สีพื้นประจำย่าน
    const BUILD = {
        1: ['d1_shophouse_a', 'd1_flat', 'd1_shophouse_b', 'd1_house', 'd1_flat', 'd1_shophouse_a'],
        2: ['d2_glass', 'd2_club', 'd2_tower_a', 'd1_shophouse_b', 'd2_glass'],
        3: ['d3_warehouse_a', 'd3_house', 'd3_market', 'd3_warehouse_b', 'd3_house'],
        4: ['d4_shophouse', 'd4_hotel', 'd1_shophouse_b', 'd4_shophouse', 'd3_market'],
        5: ['d5_tower_a', 'd5_tower_b', 'd5_tower_c', 'd2_glass', 'd2_tower_a']
    };
    const LANDMARK = {
        1: ['d3_market', 'park_fountain'], 2: ['park_fountain'], 3: ['d3_market', 'park_fountain'], 4: ['d4_temple', 'park_fountain'], 5: ['hospital', 'park_fountain'],
        '2-8': ['stadium'], '1-8': ['station', 'hospital'], '5-8': ['mall', 'station', 'hospital'], '4-3': ['school'], '5-6': ['mall', 'school'], '1-7': ['hospital'], '3-7': ['hospital'], '4-8': ['d4_temple', 'd4_temple'], '5-2': ['mall'], '5-5': ['station'], '5-4': ['mall'], '5-7': ['hospital'], '4-6': ['hospital', 'd4_temple']
    };
    const SIZE = { stadium: [91, 91], mall: [91, 42], station: [91, 36], park_fountain: [47, 47] };

    function rng(seed) { let a = seed >>> 0; return () => { a = (a + 0x6D2B79F5) >>> 0; let t = Math.imul(a ^ (a >>> 15), a | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }

    function tile(ctx, name, x, y, size, angle) { A.draw(ctx, name, x, y, size / 8, angle || 0); }
    function rect(ctx, x, y, w, h) { ctx.fillRect(x, y, w, h); }
    const armOn = (n, i, stage) => n.arms[i] && n.arms[i].stage <= stage;
    const armW = (n, i) => n.arms[i].road.bus ? 58 : 30;

    /** ปลายถนนแบบรวมส่วนที่เลยขอบแผนที่ */
    function roadEnds(map, r) {
        let x2 = r.x2, y2 = r.y2;
        if (r.to < 0) { if (r.x1 === r.x2) y2 += r.y2 > r.y1 ? EDGE : -EDGE; else x2 += r.x2 > r.x1 ? EDGE : -EDGE; }
        return [r.x1, r.y1, x2, y2];
    }
    function fillRoads(ctx, map, stage, grow, color) {
        ctx.fillStyle = color;
        map.roads.forEach(r => {
            if (r.stage > stage) return;
            const e = roadEnds(map, r), w = r.width / 2 + grow, vertical = r.x1 === r.x2;
            const one = [r.from, r.to].find(i => i >= 0 && map.nodes[i].type === 'o');
            if (one !== undefined) { // คอคอดเข้าสะพานเลนเดียว
                const n = map.nodes[one], far = r.from === one ? [e[2], e[3]] : [e[0], e[1]];
                const dir = vertical ? Math.sign(far[1] - n.y) : Math.sign(far[0] - n.x);
                const p = vertical ? (a, b) => [n.x + a, n.y + dir * b] : (a, b) => [n.x + dir * b, n.y + a];
                const L = vertical ? Math.abs(far[1] - n.y) : Math.abs(far[0] - n.x), nw = 9.5 + grow;
                ctx.beginPath();
                [p(-nw, -1), p(-nw, 24), p(-w, 40), p(-w, L), p(w, L), p(w, 40), p(nw, 24), p(nw, -1)].forEach((q, i) => i ? ctx.lineTo(q[0], q[1]) : ctx.moveTo(q[0], q[1]));
                ctx.fill();
                return;
            }
            if (vertical) rect(ctx, r.x1 - w, Math.min(e[1], e[3]), w * 2, Math.abs(e[3] - e[1]));
            else rect(ctx, Math.min(e[0], e[2]), r.y1 - w, Math.abs(e[2] - e[0]), w * 2);
        });
        map.nodes.forEach(n => {
            if (n.type === 'r') { if (n.arms.some((a, i) => armOn(n, i, stage))) { ctx.beginPath(); ctx.arc(n.x, n.y, 34 + grow, 0, 7); ctx.fill(); } return; }
            if (n.type === 'c') { ctx.beginPath(); ctx.arc(n.x, n.y, 15 + grow, 0, 7); ctx.fill(); }
            for (let a = 0; a < 4; a++) {
                const b = (a + 1) % 4;
                if (n.type === 't3' && a % 2 === n.main && armOn(n, a, stage)) pocket(ctx, n, a, grow);
                if (!armOn(n, a, stage) || !armOn(n, b, stage)) continue;
                const v = a % 2 ? b : a, h = a % 2 ? a : b;
                const sx = h === 1 ? 1 : -1, sy = v === 0 ? -1 : 1, rr = Math.max(0.5, (n.type === 'c' ? 9 : 6) - grow);
                const x0 = n.x + sx * (armW(n, v) / 2 + grow), y0 = n.y + sy * (armW(n, h) / 2 + grow);
                ctx.beginPath(); ctx.moveTo(x0 - sx, y0 - sy); ctx.lineTo(x0 + sx * rr, y0 - sy); ctx.lineTo(x0 + sx * rr, y0); ctx.quadraticCurveTo(x0, y0, x0, y0 + sy * rr); ctx.lineTo(x0 - sx, y0 + sy * rr); ctx.fill();
            }
        });
    }
    function pocket(ctx, n, arm, grow) { // ช่องรอเลี้ยวขวา: ถนนบานออกทางซ้ายของทิศที่วิ่งเข้า
        const h = (arm + 2) % 4, hx = M.DX[h], hy = M.DY[h], lx = hy, ly = -hx;
        const at = (back, off) => [n.x - hx * back + lx * off, n.y - hy * back + ly * off];
        ctx.beginPath();
        [at(0, 14), at(0, 21.5 + grow), at(n.half[arm] + 33, 21.5 + grow), at(n.half[arm] + 54, 15 + grow), at(n.half[arm] + 54, 14)].forEach((q, i) => i ? ctx.lineTo(q[0], q[1]) : ctx.moveTo(q[0], q[1]));
        ctx.fill();
    }

    function markings(ctx, map, stage, skin) {
        ctx.lineCap = 'butt';
        map.roads.forEach(r => {
            if (r.stage > stage) return;
            const e = roadEnds(map, r), vertical = r.x1 === r.x2;
            const A0 = map.nodes[r.from], B0 = r.to >= 0 ? map.nodes[r.to] : null;
            const dir = vertical ? Math.sign(e[3] - e[1]) : Math.sign(e[2] - e[0]);
            const arm = vertical ? (dir < 0 ? 0 : 2) : (dir > 0 ? 1 : 3);
            let s = (vertical ? e[1] : e[0]) + dir * A0.half[arm], t = vertical ? e[3] : e[2];
            if (B0) t -= dir * B0.half[(arm + 2) % 4];
            const c = vertical ? r.x1 : r.y1;
            const line = (off, from, to) => { ctx.beginPath(); if (vertical) { ctx.moveTo(c + off, from); ctx.lineTo(c + off, to); } else { ctx.moveTo(from, c + off); ctx.lineTo(to, c + off); } ctx.stroke(); };
            if (r.bus) {
                ctx.fillStyle = '#b3364f';
                [-1, 1].forEach(k => { const o = k > 0 ? 15 : -28; if (vertical) rect(ctx, c + o, Math.min(s, t), 13, Math.abs(t - s)); else rect(ctx, Math.min(s, t), c + o, Math.abs(t - s), 13); });
                ctx.strokeStyle = '#fff'; ctx.lineWidth = 0.9; ctx.setLineDash([6, 5]); line(14.5, s, t); line(-14.5, s, t); ctx.setLineDash([]);
                ctx.strokeStyle = skin.line; ctx.lineWidth = 0.9; line(-1.1, s, t); line(1.1, s, t);
                const mid = (s + t) / 2; // ป้าย BUS บนเลน
                [1, -1].forEach(k => { const h = k > 0 ? (vertical ? 2 : 1) : (vertical ? 0 : 3), lx = M.DY[h], ly = -M.DX[h]; tile2(ctx, 'mark_bus', vertical ? c + lx * 21.5 : mid, vertical ? mid : c + ly * 21.5, 5, Math.atan2(M.DX[h], -M.DY[h])); });
            } else {
                ctx.strokeStyle = skin.line; ctx.lineWidth = 1; ctx.setLineDash([7, 6]);
                const pk = n => n && n.type === 't3' && n.main === (vertical ? 0 : 1);
                const s2 = pk(A0) ? s + dir * 54 : s, t2 = pk(B0) ? t - dir * 54 : t;
                line(0, s2, t2); ctx.setLineDash([]);
                ctx.lineWidth = 1.1;
                if (pk(A0)) line(-dir * 0 + pocketLine(vertical, arm), s, s + dir * 52);
                if (pk(B0)) line(pocketLine(vertical, (arm + 2) % 4), t, t - dir * 52);
            }
        });
        map.nodes.forEach(n => {
            if (n.type === 'c' || n.type === 'r' || n.type === 'l') return;
            n.arms.forEach((a, i) => {
                if (!a || a.stage > stage) return;
                if (n.stage > stage && n.type !== 'x') return;
                if (n.type === 'x' && !crosses(n, stage)) return;
                const h = (i + 2) % 4, hx = M.DX[h], hy = M.DY[h], lx = hy, ly = -hx;
                const from = 1.2, to = a.road.bus ? 28 : (n.type === 't3' && i % 2 === n.main ? 20.5 : 14);
                const bx = n.x - hx * (n.half[i] + 1.2), by = n.y - hy * (n.half[i] + 1.2), start = n.type === 't3' && i % 2 === n.main ? -2 : from;
                ctx.strokeStyle = '#fff'; ctx.lineWidth = 2.2; ctx.beginPath(); ctx.moveTo(bx + lx * start, by + ly * start); ctx.lineTo(bx + lx * to, by + ly * to); ctx.stroke();
                if (n.type === 't3' && i % 2 === n.main) {
                    const ang = Math.atan2(hx, -hy), bk = n.half[i] + 14;
                    tile2(ctx, 'mark_right', n.x - hx * bk + lx * 3, n.y - hy * bk + ly * 3, 4, ang); tile2(ctx, 'mark_straight_left', n.x - hx * bk + lx * 15, n.y - hy * bk + ly * 15, 4, ang);
                    ctx.strokeStyle = '#fff'; ctx.lineWidth = 0.8; ctx.beginPath(); ctx.moveTo(n.x - hx * n.half[i] + lx * 9, n.y - hy * n.half[i] + ly * 9); ctx.lineTo(n.x - hx * (n.half[i] + 34) + lx * 9, n.y - hy * (n.half[i] + 34) + ly * 9); ctx.stroke();
                }
            });
            if (n.type === 'p' && n.stage <= stage) zebra(ctx, n, n.arms[0] ? 0 : 1);
            if (n.scramble && crosses(n, stage)) { // ทางม้าลายกากบาท: ทุกทิศพร้อมกันตอนไฟแดงหมด
                ctx.save(); ctx.translate(n.x, n.y); ctx.fillStyle = 'rgba(255,255,255,0.92)';
                [45, -45].forEach(deg => { ctx.save(); ctx.rotate(deg * Math.PI / 180); for (let k = -22; k <= 20; k += 5) rect(ctx, k, -4, 2.6, 8); ctx.restore(); });
                ctx.restore();
            }
        });
    }
    function pocketLine(vertical, arm) { const h = (arm + 2) % 4; return (vertical ? M.DY[h] : -M.DX[h]) * -3.4; }
    function tile2(ctx, name, x, y, perMeter, angle) { A.draw(ctx, name, x, y, perMeter, angle); }
    function zebra(ctx, n, axis) {
        ctx.fillStyle = '#fff';
        for (let k = -13; k <= 11; k += 5) { if (axis === 0) rect(ctx, n.x + k, n.y - 7, 2.8, 14); else rect(ctx, n.x - 7, n.y + k, 14, 2.8); }
    }
    function crosses(n, stage) { const ns = armOn(n, 0, stage) || armOn(n, 2, stage), ew = armOn(n, 1, stage) || armOn(n, 3, stage); return ns && ew; }

    function build(opt) {
        const { map, stage, level, seed } = opt, skin = SKIN[opt.skin] || SKIN.city;
        const ctx = opt.ctx, r = rng(seed);
        const x0 = -EDGE, y0 = -EDGE, x1 = map.w + EDGE, y1 = map.h + EDGE;
        const district = level.district || (1 + (seed % 5));
        // พื้น
        for (let x = x0; x < x1; x += TILE - 0.2) for (let y = y0; y < y1; y += TILE - 0.2) tile(ctx, 'ground_pavement', x + TILE / 2, y + TILE / 2, TILE);
        ctx.fillStyle = GROUND[district]; rect(ctx, x0, y0, x1 - x0, y1 - y0);
        if (skin.tint) { ctx.fillStyle = skin.tint; rect(ctx, x0, y0, x1 - x0, y1 - y0); }

        // ช่องว่างสำหรับตึก (นับถนนที่ยังไม่เปิดด้วย ตึกจะได้ไม่หายตอนเมืองโต)
        const cell = 4, W = Math.ceil((x1 - x0) / cell), H = Math.ceil((y1 - y0) / cell), used = new Uint8Array(W * H);
        const block = (ax, ay, bx, by) => { for (let j = Math.max(0, Math.floor((ay - y0) / cell)); j < Math.min(H, Math.ceil((by - y0) / cell)); j++) for (let i = Math.max(0, Math.floor((ax - x0) / cell)); i < Math.min(W, Math.ceil((bx - x0) / cell)); i++) used[j * W + i] = 1; };
        const isFree = (ax, ay, bx, by) => { const i0 = Math.floor((ax - x0) / cell), j0 = Math.floor((ay - y0) / cell), i1 = Math.ceil((bx - x0) / cell), j1 = Math.ceil((by - y0) / cell); if (i0 < 0 || j0 < 0 || i1 > W || j1 > H) return false; for (let j = j0; j < j1; j++) for (let i = i0; i < i1; i++) if (used[j * W + i]) return false; return true; };
        map.roads.forEach(rd => { const e = roadEnds(map, rd), w = rd.width / 2 + 5; if (rd.x1 === rd.x2) block(rd.x1 - w, Math.min(e[1], e[3]), rd.x1 + w, Math.max(e[1], e[3])); else block(Math.min(e[0], e[2]), rd.y1 - w, Math.max(e[0], e[2]), rd.y1 + w); });
        map.nodes.forEach(n => {
            if (n.type === 'r') block(n.x - 40, n.y - 40, n.x + 40, n.y + 40);
            else if (n.type === 't3') { const a = n.main === 0; block(n.x - (a ? 28 : 86), n.y - (a ? 86 : 28), n.x + (a ? 28 : 86), n.y + (a ? 86 : 28)); }
            else if (n.type !== 'c') block(n.x - 27, n.y - 27, n.x + 27, n.y + 27); // เว้นที่ให้ไฟ คนรอ และป้าย
            if (n.type === 'p') block(n.x - 34, n.y - 14, n.x + 34, n.y + 14);
        });
        map.rivers.forEach(v => block(x0, v.y - v.w / 2 - 5, x1, v.y + v.w / 2 + 5));
        map.rails.forEach(v => block(x0, v.y - 17, x1, v.y + 17));

        // ตึกเด่น → ตึกทั่วไป → สวน/ต้นไม้
        const place = (name, w, h) => {
            const spots = [];
            for (let y = y0 + 6; y + h < y1; y += 8) for (let x = x0 + 6; x + w < x1; x += 8) if (isFree(x, y, x + w, y + h)) { const cx = x + w / 2, cy = y + h / 2; if (cx > 8 && cx < map.w - 8 && cy > 30 && cy < map.h - 30) spots.push([x, y, Math.abs(cx - map.w / 2) + Math.abs(cy - map.h / 2) * 0.6 + r() * 60]); }
            if (!spots.length) return false;
            spots.sort((a, b) => a[2] - b[2]);
            const s = spots[0];
            A.draw(ctx, name, s[0] + w / 2, s[1] + h / 2, UB);
            block(s[0], s[1], s[0] + w, s[1] + h);
            return true;
        };
        (LANDMARK[level.id] || []).concat(LANDMARK[district]).forEach(name => { const s = SIZE[name] || [LOT, LOT]; place(name, s[0], s[1]); });
        const pool = BUILD[district];
        let pick = Math.floor(r() * pool.length);
        for (let y = y0; y + LOT < y1; y += 4) for (let x = x0; x + LOT < x1; x += 4) {
            if (!isFree(x, y, x + LOT, y + LOT)) continue;
            const roll = r();
            if (roll < 0.12) { tile(ctx, 'ground_park', x + LOT / 2, y + LOT / 2, LOT); A.draw(ctx, skin.trees[Math.floor(r() * skin.trees.length)], x + 28, y + 11, 4.6); }
            else if (roll < 0.17) { tile(ctx, 'ground_plaza', x + LOT / 2, y + LOT / 2, LOT); ['umbrella_red', 'umbrella_blue', 'umbrella_yellow'].forEach((u, i) => A.draw(ctx, u, x + 9 + i * 10, y + 12 + (i % 2) * 13, 6)); }
            else A.draw(ctx, pool[pick++ % pool.length], x + LOT / 2, y + LOT / 2, UB);
            block(x, y, x + LOT, y + LOT);
        }
        for (let y = y0; y + 14 < y1; y += 4) for (let x = x0; x + 14 < x1; x += 4) {
            if (r() > 0.22 || !isFree(x, y, x + 13, y + 13)) continue;
            A.draw(ctx, r() < 0.75 ? skin.trees[Math.floor(r() * skin.trees.length)] : 'bush', x + 6.5, y + 6.5, 4.8);
            block(x, y, x + 15, y + 15);
        }
        if (skin.snow) { ctx.fillStyle = 'rgba(255,255,255,0.75)'; for (let i = 0; i < 260; i++) { const x = x0 + r() * (x1 - x0), y = y0 + r() * (y1 - y0); if (isFree(x - 2, y - 2, x + 2, y + 2)) { ctx.beginPath(); ctx.arc(x, y, 1 + r() * 3, 0, 7); ctx.fill(); } } }
        // ม่านสีเย็นบางๆ: เมืองเป็นฉากหลัง รถกับไฟต้องเด่นกว่า
        if (skin.night) { ctx.fillStyle = 'rgba(40,24,120,0.22)'; rect(ctx, x0, y0, x1 - x0, y1 - y0); }

        // ถนนในอนาคต = ลานก่อสร้าง
        if (stage < map.maxStage) {
            map.roads.forEach(rd => {
                if (rd.stage <= stage) return;
                const e = roadEnds(map, rd), vertical = rd.x1 === rd.x2;
                ctx.fillStyle = 'rgba(88,102,138,0.28)';
                if (vertical) rect(ctx, rd.x1 - 13, Math.min(e[1], e[3]), 26, Math.abs(e[3] - e[1])); else rect(ctx, Math.min(e[0], e[2]), rd.y1 - 13, Math.abs(e[2] - e[0]), 26);
                const L = vertical ? e[3] - e[1] : e[2] - e[0], step = Math.sign(L) * 22;
                for (let q = step * 1.6; Math.abs(q) < Math.abs(L); q += step) tile2(ctx, 'cone', rd.x1 + (vertical ? (Math.round(q / step) % 2 ? 8 : -8) : q), rd.y1 + (vertical ? q : (Math.round(q / step) % 2 ? 8 : -8)), 9, 0);
            });
        }
        // แม่น้ำ + ราง
        map.rivers.forEach(v => {
            const h = v.w;
            ctx.fillStyle = skin.kerbDark; rect(ctx, x0, v.y - h / 2 - 4, x1 - x0, h + 8);
            ctx.fillStyle = skin.kerb; rect(ctx, x0, v.y - h / 2 - 3, x1 - x0, h + 6);
            ctx.save(); ctx.beginPath(); ctx.rect(x0, v.y - h / 2, x1 - x0, h); ctx.clip();
            for (let x = x0; x < x1; x += TILE - 0.2) for (let y = v.y - h / 2; y < v.y + h / 2; y += TILE - 0.2) tile(ctx, 'ground_water', x + TILE / 2, y + TILE / 2, TILE);
            ctx.fillStyle = 'rgba(12,42,120,0.35)'; rect(ctx, x0, v.y - h / 2, x1 - x0, 4);
            ctx.restore();
        });
        const rail = v => { const s = A.sprite('rail_straight'), k = TILE / s.w, hh = 128 / 256 * TILE; for (let x = x0; x < x1; x += TILE - 0.2) ctx.drawImage(A.imageOf(s), s.x, s.y + 64, s.w, 128, x, v.y - hh / 2, s.w * k, hh); };
        map.rails.forEach(rail);

        // ถนน
        const stripes = document.createElement('canvas'); stripes.width = stripes.height = 96;
        { const j = A.sprite('junction_t'), c = stripes.getContext('2d'); c.drawImage(A.imageOf(j), j.x + 80, j.y + 60, 96, 96, 0, 0, 96, 96); if (skin.road) { c.fillStyle = skin.road; c.fillRect(0, 0, 96, 96); } }
        const asphalt = ctx.createPattern(stripes, 'repeat');
        asphalt.setTransform(new DOMMatrix().scale(1 / 5.87));
        fillRoads(ctx, map, stage, 3.2, skin.kerbDark);
        fillRoads(ctx, map, stage, 2.4, skin.kerb);
        fillRoads(ctx, map, stage, 0, asphalt);
        // วงเวียน: ใช้ไทล์ทั้งชิ้น
        map.nodes.forEach(n => { if (n.type === 'r' && n.arms.some((a, i) => armOn(n, i, stage))) roundabout(ctx, n, skin); });
        map.rails.forEach(v => { // รางทับถนน
            map.nodes.forEach(n => {
                if (n.type !== 'l' || n.y !== v.y || n.stage > stage) return;
                const s = A.sprite('rail_crossing'), k = TILE / 256;
                ctx.drawImage(A.imageOf(s), s.x + 36, s.y + 64, 184, 128, n.x - 92 * k, n.y - 64 * k, 184 * k, 128 * k);
                ctx.strokeStyle = '#fff'; ctx.lineWidth = 2.2; ctx.beginPath(); ctx.moveTo(n.x + 1.2, n.y - 14.5); ctx.lineTo(n.x + 14, n.y - 14.5); ctx.moveTo(n.x - 1.2, n.y + 14.5); ctx.lineTo(n.x - 14, n.y + 14.5); ctx.stroke();
            });
        });
        markings(ctx, map, stage, skin);
        // สะพาน
        map.nodes.forEach(n => {
            if (n.stage > stage) return;
            const rv = map.rivers.find(v => v.nodes.indexOf(n.i) >= 0);
            if (n.type === 'o') railing(ctx, n.x, n.y, 10.5, (rv ? rv.w : 40) / 2 + 3);
            if (n.type === 'b') {
                ctx.save(); ctx.beginPath(); ctx.rect(n.x - 22, n.y - rv.w / 2, 44, rv.w); ctx.clip(); tile(ctx, 'ground_water', n.x, n.y, TILE); ctx.restore();
                ctx.fillStyle = '#e0263c'; [[-1, -1], [1, -1], [-1, 1], [1, 1]].forEach(q => { ctx.fillStyle = '#fff'; rect(ctx, n.x + q[0] * 18 - 4, n.y + q[1] * (rv.w / 2 + 1) - 4, 8, 8); ctx.fillStyle = '#e0263c'; rect(ctx, n.x + q[0] * 18 - 2.6, n.y + q[1] * (rv.w / 2 + 1) - 2.6, 5.2, 5.2); });
            }
        });

    }
    function railing(ctx, x, y, w, h) {
        [-1, 1].forEach(k => {
            ctx.fillStyle = '#fff'; rect(ctx, x + k * w - 1.2, y - h, 2.4, h * 2);
            ctx.fillStyle = '#e0263c'; for (let q = -h; q < h; q += 6) rect(ctx, x + k * w - 1.2, y + q, 2.4, Math.min(3, h - q));
        });
    }
    function roundabout(ctx, n, skin) {
        ctx.save(); ctx.translate(n.x, n.y);
        ctx.strokeStyle = 'rgba(255,255,255,0.9)'; ctx.lineWidth = 1.2; ctx.setLineDash([4, 3.4]);
        n.arms.forEach((a, i) => { if (a) { const c = (i - 1) * Math.PI / 2; ctx.beginPath(); ctx.arc(0, 0, 31, c - 0.02, c + 0.52); ctx.stroke(); } });
        ctx.setLineDash([]);
        ctx.restore();
        const s = A.sprite('roundabout'), img = A.imageOf(s), R = 98, rr = 14.5; // ตัดเกาะกลางจากไทล์
        ctx.save(); ctx.beginPath(); ctx.arc(n.x, n.y, rr, 0, 7); ctx.clip();
        ctx.drawImage(img, s.x + 256 - R, s.y + 256 - R, R * 2, R * 2, n.x - rr, n.y - rr, rr * 2, rr * 2);
        ctx.restore();
        ctx.fillStyle = '#fff';
        for (let i = 0; i < 4; i++) { ctx.save(); ctx.translate(n.x, n.y); ctx.rotate(i * Math.PI / 2 + Math.PI / 4); ctx.beginPath(); ctx.moveTo(-3, -24.4); ctx.lineTo(1.5, -24.4); ctx.lineTo(1.5, -26.5); ctx.lineTo(5, -23.4); ctx.lineTo(1.5, -20.4); ctx.lineTo(1.5, -22.4); ctx.lineTo(-3, -22.4); ctx.fill(); ctx.restore(); }
    }

    /** กล้อง: S พิกเซลจริงต่อหน่วย · rot = วางเมืองตะแคง (จอแนวนอน) */
    function applyCam(ctx, cam) {
        if (cam.rot) ctx.setTransform(0, -cam.S, cam.S, 0, -cam.vy * cam.S, cam.vx2 * cam.S);
        else ctx.setTransform(cam.S, 0, 0, cam.S, -cam.vx * cam.S, -cam.vy * cam.S);
    }
    function render(canvas, cam, opt) {
        canvas.width = cam.pw; canvas.height = cam.ph;
        const ctx = canvas.getContext('2d', { alpha: false });
        ctx.imageSmoothingQuality = 'high';
        applyCam(ctx, cam);
        build(Object.assign({ ctx }, opt));
        ctx.setTransform(1, 0, 0, 1, 0, 0);
        return canvas;
    }
    /** ภาพย่อของแผนที่ (ใบด่าน / โหมดไม่รู้จบ) */
    function thumb(canvas, level, skin, stage, zoom) {
        const map = M.compile(level.map), w = canvas.width, h = canvas.height;
        const xs = map.nodes.map(n => n.x), ys = map.nodes.map(n => n.y);
        const cx = (Math.min(...xs) + Math.max(...xs)) / 2, cy = (Math.min(...ys) + Math.max(...ys)) / 2;
        const vw = Math.max(...xs) - Math.min(...xs) + 130, vh = Math.max(...ys) - Math.min(...ys) + 100;
        const S = (zoom || 1) * Math.max(w / (map.w + 60), Math.min(w / vw, h / vh));
        const cam = { S, vx: cx - w / S / 2, vy: cy - h / S / 2, pw: w, ph: h };
        render(canvas, cam, { map, stage: stage === undefined ? map.maxStage : stage, level, seed: window.TrafficCore.hashString(level.id), skin });
        const ctx = canvas.getContext('2d');
        if ((level.always || []).indexOf('night') >= 0) { ctx.fillStyle = 'rgba(16,18,62,0.5)'; ctx.fillRect(0, 0, w, h); }
        return canvas;
    }

    window.TrafficCity = { render, thumb, applyCam, SKIN, EDGE };
})();

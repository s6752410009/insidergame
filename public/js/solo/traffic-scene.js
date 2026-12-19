/**
 * สี่แยกวุ่นวาย — วาดฉากที่เคลื่อนไหว (canvas ชั้นบน; เมืองนิ่งอยู่ canvas ชั้นล่าง)
 *
 * อ่านสถานะจาก TrafficCore อย่างเดียว ไม่แก้ค่าในเกม · ไม่สร้าง object ใหม่ระหว่างเฟรม (ใช้ pool)
 * ไฟจราจรบอกสถานะด้วย "รูปร่าง" ด้วยเสมอ: เขียว = วงกลมลูกศร + ลูกศรวิ่งบนพื้น, แดง = แปดเหลี่ยมขีดขวาง + แถบทึบ, เหลือง = ข้าวหลามตัด + แถบขาด
 * กลางคืน: ถนนมืดจริง เห็นรถจากไฟหน้า สว่างแค่รอบทางแยก (ไฟจราจรกับป้ายวาดทับความมืดเสมอ)
 */
(function () {
    'use strict';
    const C = window.TrafficCore, M = window.TrafficMap, A = window.TrafficArt, City = window.TrafficCity;
    const COL = { green: '#16c45b', red: '#ea2436', amber: '#ffb300', ink: '#172033', blue: '#2f6bff', white: '#ffffff' };
    const FONT = '"Chakra Petch","Bai Jamjuree",sans-serif';
    const GLOBAL = { rain: 1, night: 1, fog: 1, school: 1 };
    const reduce = window.matchMedia ? window.matchMedia('(prefers-reduced-motion: reduce)') : { matches: false };
    const P = { x: 0, y: 0, dx: 0, dy: 0, lat: 0 }, Q = { x: 0, y: 0 }, pt = { x: 0, y: 0 };
    const TAU = Math.PI * 2, MASK = 4; // ความมืดวาดบน canvas เล็กกว่าจอ 4 เท่า

    function create(root) {
        const bg = root.querySelector('[data-layer="bg"]'), fx = root.querySelector('[data-layer="fx"]'), wrap = root.querySelector('[data-layer="wrap"]');
        const ctx = fx.getContext('2d');
        const mask = document.createElement('canvas'), mctx = mask.getContext('2d');
        let g = null, skin = 'city', cam = null, sheet = null, S = 1, dpr = 1, css = 1, cw = 0, ch = 0, rot = false, sheetKey = '';
        let time = 0, quality = 1, emitAt = 0;
        const look = { night: 0, rain: 0, fog: 0 };
        const parts = []; for (let i = 0; i < 70; i++) parts.push({ on: false, k: '', x: 0, y: 0, vx: 0, vy: 0, t: 0, life: 1, s: 1 });
        const floats = []; for (let i = 0; i < 16; i++) floats.push({ on: false, kind: '', points: 0, text: '', x: 0, y: 0, ax: 0, ay: 0, half: 0, t: 0, life: 1, color: '', size: 14 });
        const skids = []; for (let i = 0; i < 10; i++) skids.push({ on: false, x: 0, y: 0, dx: 0, dy: 1, t: 0 });
        const gate = [], phaseArms = [], ghosts = [], rippleAt = [];
        const press = { node: -1, t: 0, canHold: false };
        let targeting = null, fogTile = null, glowTile = null, coneTile = null, reveal = false, pinN = 0, worst = null, worstR = 0;

        // ---------- กล้อง ----------
        function wantedView() {
            let x0 = 1e9, y0 = 1e9, x1 = -1e9, y1 = -1e9, live = 0;
            g.nodes.forEach(n => { if (n.type === 'c' || n.stage > g.stage || (g.mode !== 'campaign' && n.passive && n.type !== 'r')) return; live++; x0 = Math.min(x0, n.x); x1 = Math.max(x1, n.x); y0 = Math.min(y0, n.y); y1 = Math.max(y1, n.y); });
            if (!live) { x0 = x1 = 180; y0 = y1 = 260; }
            const m = live < 3 ? 112 : 90;
            return [x0 - m, y0 - m, x1 + m, y1 + m];
        }
        /** วัดพื้นที่จอแล้วเตรียมภาพใหม่ · คืน true ถ้ามีการวาดเมืองใหม่ */
        function layout(force) {
            if (!g) return false;
            const w = root.clientWidth, h = root.clientHeight;
            if (w < 20 || h < 20) return false;
            const nextDpr = Math.min(window.devicePixelRatio || 1, quality < 1 ? 1.5 : 2.25);
            if (!force && w === cw && h === ch && nextDpr === dpr) return false;
            cw = w; ch = h; dpr = nextDpr;
            rot = w > h * 1.15;
            const v = wantedView(), vw = v[2] - v[0], vh = v[3] - v[1];
            css = Math.min(rot ? w / vh : w / vw, rot ? h / vw : h / vh, Math.max(1.8, Math.min(w, h) / 230));
            S = css * dpr;
            const uw = (rot ? h : w) / css, uh = (rot ? w : h) / css, lim = 58;
            let cx = (v[0] + v[2]) / 2, cy = (v[1] + v[3]) / 2;
            cx = uw > 360 + lim * 2 ? 180 : Math.max(-lim + uw / 2, Math.min(360 + lim - uw / 2, cx));
            cy = uh > 520 + lim * 2 ? 260 : Math.max(-lim + uh / 2, Math.min(520 + lim - uh / 2, cy));
            cam = { S, rot, vx: cx - uw / 2, vx2: cx + uw / 2, vy: cy - uh / 2, vy2: cy + uh / 2, pw: Math.round(w * dpr), ph: Math.round(h * dpr) };
            fx.width = cam.pw; fx.height = cam.ph;
            mask.width = Math.ceil(cam.pw / MASK); mask.height = Math.ceil(cam.ph / MASK);
            const key = S.toFixed(3) + '|' + dpr;
            if (key !== sheetKey) { sheet = A.buildSheet(S, Math.round(30 * dpr)); sheetKey = key; }
            City.render(bg, cam, { map: g.map, stage: g.stage, level: g.level, seed: C.hashString(g.mode === 'campaign' ? g.levelId : g.seed), skin });
            return true;
        }
        function setGame(game, opts) {
            g = game; skin = (opts && opts.skin) || 'city'; reveal = false; targeting = null; press.node = -1;
            parts.forEach(p => { p.on = false; }); floats.forEach(p => { p.on = false; }); skids.forEach(p => { p.on = false; }); ghosts.length = 0;
            look.night = g.fx.night ? 1 : 0; look.rain = g.fx.rain ? 1 : 0; look.fog = g.fx.fog ? 1 : 0;
            gate.length = 0; phaseArms.length = 0; rippleAt.length = 0;
            g.nodes.forEach(n => {
                gate.push(n.phase === 1 ? 1 : 0); rippleAt.push(-9);
                const table = [];
                for (let p = 0; p < 3; p++) { let bits = 0; n.conns.forEach(id => { const c = g.segs[id]; if ((c.mask >> p) & 1) bits |= 1 << c.arm; }); table.push(bits); }
                phaseArms.push(table);
            });
            layout(true);
        }
        /** เมืองขยาย: วาดใหม่แล้วค่อยๆ ซูมออกจากกรอบเดิม */
        function grow() {
            const old = cam;
            layout(true);
            if (!old || reduce.matches || !wrap.animate || old.rot !== cam.rot) return;
            const k = old.S / cam.S;
            const ox = ((old.vx + old.vx2) / 2 - (cam.vx + cam.vx2) / 2) * css, oy = ((old.vy + old.vy2) / 2 - (cam.vy + cam.vy2) / 2) * css;
            wrap.animate([{ transform: `translate(${-(rot ? oy : ox) * k}px,${-(rot ? -ox : oy) * k}px) scale(${k})` }, { transform: 'none' }], { duration: 900, easing: 'cubic-bezier(.2,.8,.2,1)' });
        }

        const X = (x, y) => rot ? (y - cam.vy) * S : (x - cam.vx) * S;
        const Y = (x, y) => rot ? (cam.vx2 - x) * S : (y - cam.vy) * S;
        function toCss(x, y, out) { out.x = X(x, y) / dpr; out.y = Y(x, y) / dpr; return out; }
        /** วาด sprite จากแผ่น: หันตามเวกเตอร์ (dx,dy) ของแผนที่ */
        function put(s, px, py, dx, dy) {
            const a = rot ? dy : dx, b = rot ? -dx : dy;
            ctx.setTransform(-b, a, -a, -b, px, py);
            ctx.drawImage(sheet.canvas, s.x, s.y, s.w, s.h, -s.ox, -s.oy, s.w, s.h);
        }
        function putFlat(s, px, py, k) {
            ctx.setTransform(k, 0, 0, k, px, py);
            ctx.drawImage(sheet.canvas, s.x, s.y, s.w, s.h, -s.ox, -s.oy, s.w, s.h);
        }
        const flat = () => ctx.setTransform(1, 0, 0, 1, 0, 0);
        const inView = (px, py, m) => px > -m && py > -m && px < cam.pw + m && py < cam.ph + m;

        // ---------- เอฟเฟกต์ ----------
        function spawn(k, x, y, vx, vy, life, s) { for (let i = 0; i < parts.length; i++) { const p = parts[i]; if (p.on) continue; p.on = true; p.k = k; p.x = x; p.y = y; p.vx = vx; p.vy = vy; p.t = 0; p.life = life; p.s = s || 1; return; } }
        // ---------- ตัวเลขลอย: ไม่ทับโคมไฟ ไม่ทับกัน ----------
        const lampPts = [], RISE = 12, FLOAT_MAX = 5, GAP = 3; // lampPts = จุดโคม/ป้ายบนจอของเฟรมล่าสุด (css px)
        let lampN = 0;
        function lampAt(px, py, r) { const l = lampPts[lampN] || (lampPts[lampN] = { x: 0, y: 0, r: 0 }); l.x = px / dpr; l.y = py / dpr; l.r = r; lampN++; }
        /** พื้นที่ที่ข้อความกินที่จุดนี้ ตลอดช่วงที่ลอยขึ้น ไปโดนอะไรเท่าไร (0 = ว่าง) */
        function blocked(p, x, y) {
            const x0 = x - p.half, x1 = x + p.half, y0 = y - p.size * 0.72 - RISE, y1 = y + p.size * 0.72;
            let bad = 0;
            for (let i = 0; i < lampN; i++) { const l = lampPts[i]; if (Math.hypot(Math.max(x0 - l.x, l.x - x1, 0), Math.max(y0 - l.y, l.y - y1, 0)) < l.r + GAP) bad += 3; }
            for (let i = 0; i < floats.length; i++) { const q = floats[i]; if (q === p || !q.on) continue; if (x0 < q.x + q.half && x1 > q.x - q.half && y0 < q.y + q.size * 0.72 && y1 > q.y - q.size * 0.72 - RISE) bad += 2; }
            return bad;
        }
        /** หาที่ว่างใกล้จุดเกิดที่สุด · ไม่มีที่ว่าง: ข้อความสำคัญไปที่ชนน้อยสุด ที่เหลือไม่ต้องขึ้น (คะแนนรวมอยู่ด้านบนแล้ว) */
        function place(p) {
            ctx.font = '700 ' + Math.round(p.size * 1.08 * dpr) + 'px ' + FONT; p.half = ctx.measureText(p.text).width / dpr / 2 + 3;
            const lx = Math.max(p.half + 4, 0), hx = Math.max(lx, cw - lx), ly = p.size + RISE + 2, hy = ch - p.size;
            let best = 1e9, bx = 0, by = 0, bad = 0;
            for (let iy = 0; iy < 11; iy++) for (let ix = 0; ix < 9; ix++) {
                const dy = (iy & 1 ? -1 : 1) * ((iy + 1) >> 1) * 14, dx = (ix & 1 ? -1 : 1) * ((ix + 1) >> 1) * 24;
                const x = Math.max(lx, Math.min(hx, p.ax + dx)), y = Math.max(ly, Math.min(hy, p.ay + dy)), away = Math.hypot(x - p.ax, y - p.ay);
                if (away >= best) continue;
                const b = blocked(p, x, y), cost = away + b * 1000;
                if (cost < best) { best = cost; bx = x; by = y; bad = b; }
            }
            p.x = bx; p.y = by;
            return !bad;
        }
        /** kind: 'clear' | 'wave' รวมยอดกับตัวที่ยังลอยอยู่ใกล้ๆ · อื่นๆ = ข้อความสำคัญ */
        function float(text, x, y, color, size, life, kind, points) {
            if (!cam) return;
            toCss(x, y, pt); const ax = pt.x, ay = pt.y;
            let slot = null, live = 0;
            for (let i = 0; i < floats.length; i++) {
                const q = floats[i];
                if (!q.on) { slot = slot || q; continue; }
                live++;
                const near = Math.hypot(q.ax - ax, q.ay - ay);
                if (kind === 'wave' && q.kind === 'clear' && q.t === 0 && near < 1) { points += q.points; q.on = false; slot = slot || q; live--; continue; } // คันเดียวกัน ขึ้นบรรทัดเดียวพอ
                if (kind && q.kind === kind && near < (kind === 'wave' ? 130 : 60)) { q.points += points; q.text = (kind === 'wave' ? 'คลื่นเขียว  +' : '+') + q.points; q.t = Math.min(q.t, q.life * 0.3); if (!place(q)) q.on = false; return; }
            }
            if (!slot || (kind && live >= FLOAT_MAX)) return;
            const p = slot; p.on = true; p.kind = kind || ''; p.points = points || 0; p.text = text; p.color = color; p.size = size || 15; p.t = 0; p.life = life || 0.9; p.ax = ax; p.ay = ay;
            if (kind === 'wave') p.text = text + p.points;
            if (!place(p) && kind) p.on = false;
        }
        function shake(k) {
            if (reduce.matches || !wrap.animate) return;
            wrap.animate([{ transform: 'none' }, { transform: `translate(${-5 * k}px,${3 * k}px)` }, { transform: `translate(${4 * k}px,${-4 * k}px)` }, { transform: `translate(${-3 * k}px,${-2 * k}px)` }, { transform: 'none' }], { duration: 300, easing: 'ease-out' });
        }
        function onEvent(e) {
            const n = e.node >= 0 ? g.nodes[e.node] : null;
            switch (e.t) {
            case 'clear': float('+' + e.points, e.x, e.y, e.smooth ? COL.white : '#c9d3e8', e.points >= 40 ? 19 : 15, 0.9, 'clear', e.points); break;
            case 'wave': float('คลื่นเขียว ×' + e.junctions + '  +', e.x, e.y, '#7dffb0', 18, 1.4, 'wave', e.points); break;
            case 'crash':
                spawn('crash', e.x, e.y, 0, 0, 0.5, 1.5);
                for (let i = 0; i < 6; i++) spawn('smoke', e.x, e.y, (i % 3 - 1) * 14, (i % 2 ? 12 : -14), 1.1, 1);
                for (let i = 0; i < 2; i++) { const k = skids.find(q => !q.on) || skids[i]; k.on = true; k.t = 0; k.x = e.x + (i ? 4 : -4); k.y = e.y; k.dx = i ? 1 : 0.2; k.dy = i ? 0.15 : 1; }
                shake(1.2); break;
            case 'towed': if (n) spawn('spark', n.x, n.y, 0, 0, 0.5, 1.4); break;
            case 'green': rippleAt[e.node] = time; break;
            case 'powerOn': spawn('spark', n.x, n.y, 0, 0, 0.6, 2); break;
            case 'spark': spawn('spark', n.x, n.y, 0, 0, 0.25, 0.9); break;
            case 'boatDone': ghosts.push({ x: n.x, y: n.y, dir: n.x > 180 ? -1 : 1, t: 0 }); float('+' + e.points, n.x, n.y, COL.white, 17); break;
            case 'trainSafe': float('+' + e.points, n.x, n.y - 16, COL.white, 17); break;
            case 'train': if (!e.ok) shake(1.6); break;
            case 'platoonDone': float('ครบชุด! +' + e.points, e.x, e.y, '#8fd0ff', 18, 1.4); break;
            case 'platoonCut': { const v = g.vehicles.find(q => q.id === e.id); if (v) { C.pose(g, v, 1, P); float('ชุดขาด', P.x, P.y - 10, '#ff9a92', 17, 1.2); } break; }
            case 'needless': if (n) float('เบรกเก้อ ' + e.cars + ' คัน', n.x, n.y - 14, '#ff9a92', 16, 1.2); break;
            case 'build': spawn('spark', n.x, n.y, 0, 0, 0.8, 2.4); break;
            }
        }

        // ---------- ชิ้นส่วนย่อย ----------
        function ring(px, py, r, frac, color, w) {
            ctx.lineWidth = w; ctx.strokeStyle = 'rgba(16,22,44,0.55)'; ctx.beginPath(); ctx.arc(px, py, r, 0, TAU); ctx.stroke();
            ctx.strokeStyle = color; ctx.beginPath(); ctx.arc(px, py, r, -Math.PI / 2, -Math.PI / 2 + TAU * Math.max(0.02, Math.min(1, frac))); ctx.stroke();
        }
        function label(text, px, py, size, color, outline) {
            ctx.font = '700 ' + Math.round(size * dpr) + 'px ' + FONT; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
            if (outline) { ctx.lineWidth = 3.4 * dpr; ctx.lineJoin = 'round'; ctx.strokeStyle = 'rgba(14,20,44,0.78)'; ctx.strokeText(text, px, py); }
            ctx.fillStyle = color; ctx.fillText(text, px, py);
        }
        /** ป้ายไอคอน + วงนับเวลา · frac<0 = ไม่มีวง */
        function pin(icon, px, py, frac, color, secs, pulse) {
            const r = 17 * dpr, k = pulse && !reduce.matches ? 1 + 0.09 * Math.sin(time * 11) : 1;
            px = Math.max(r * 1.25, Math.min(cam.pw - r * 1.25, px)); py = Math.max(r * 1.25, Math.min(cam.ph - r * 1.35, py));
            flat();
            if (pulse) { ctx.globalAlpha = 0.35 + 0.25 * Math.sin(time * 11); ctx.fillStyle = COL.red; ctx.beginPath(); ctx.arc(px, py, r * 1.5, 0, TAU); ctx.fill(); ctx.globalAlpha = 1; }
            ctx.fillStyle = COL.white; ctx.beginPath(); ctx.arc(px, py, r * 1.12 * k, 0, TAU); ctx.fill();
            const s = sheet.map[icon];
            if (s) putFlat(s, px, py, 0.86 * k);
            flat();
            if (frac >= 0) ring(px, py, r * 1.12 * k, frac, color, 3.4 * dpr);
            if (secs > 0) {
                const bx = px + r * 0.95, by = py + r * 0.95;
                ctx.fillStyle = color; ctx.beginPath(); ctx.arc(bx, by, 8.5 * dpr, 0, TAU); ctx.fill();
                label(String(secs), bx, by + 0.5 * dpr, 11, color === COL.amber ? COL.ink : COL.white);
            }
        }
        function arrowPath(r) { // ลูกศรชี้ขึ้นในกรอบรัศมี r
            ctx.beginPath(); ctx.moveTo(0, -r * 0.66); ctx.lineTo(r * 0.56, 0); ctx.lineTo(r * 0.2, 0); ctx.lineTo(r * 0.2, r * 0.6); ctx.lineTo(-r * 0.2, r * 0.6); ctx.lineTo(-r * 0.2, 0); ctx.lineTo(-r * 0.56, 0); ctx.closePath();
        }
        function lamp(px, py, state, hx, hy, next, turn) {
            if (state === 'none') return;
            const r = Math.max(8.6, Math.min(12.5, 8.8 * css)) * dpr, a = rot ? hy : hx, b = rot ? -hx : hy;
            flat();
            if (look.night > 0.3 && state !== 'dark') { ctx.globalAlpha = 0.8; putFlat(sheet.map['glow_' + state], px, py, 1.25); ctx.globalAlpha = 1; flat(); }
            ctx.fillStyle = COL.ink; ctx.beginPath(); ctx.arc(px, py, r * 1.24, 0, TAU); ctx.fill();
            if (state === 'green') {
                ctx.fillStyle = COL.green; ctx.beginPath(); ctx.arc(px, py, r, 0, TAU); ctx.fill();
                ctx.setTransform(-b, a, -a, -b, px, py); if (turn) ctx.rotate(Math.PI / 2); ctx.fillStyle = COL.white; arrowPath(r); ctx.fill();
            } else if (state === 'amber') {
                ctx.fillStyle = COL.amber; ctx.setTransform(0.7071, 0.7071, -0.7071, 0.7071, px, py); ctx.fillRect(-r * 0.72, -r * 0.72, r * 1.44, r * 1.44);
            } else if (state === 'dark') {
                ctx.strokeStyle = '#9aa6c0'; ctx.lineWidth = 2.6 * dpr; const q = r * 0.5; ctx.beginPath(); ctx.moveTo(px - q, py - q); ctx.lineTo(px + q, py + q); ctx.moveTo(px + q, py - q); ctx.lineTo(px - q, py + q); ctx.stroke();
            } else {
                ctx.fillStyle = COL.red; ctx.beginPath(); for (let i = 0; i < 8; i++) { const t = (i + 0.5) * Math.PI / 4; ctx.lineTo(px + Math.cos(t) * r, py + Math.sin(t) * r); } ctx.fill();
                ctx.fillStyle = COL.white;
                if (turn) { ctx.setTransform(-b, a, -a, -b, px, py); ctx.rotate(Math.PI / 2); arrowPath(r * 0.9); ctx.fill(); } else ctx.fillRect(px - r * 0.56, py - r * 0.19, r * 1.12, r * 0.38);
            }
            flat();
            if (next >= 0) { ctx.lineWidth = 3.2 * dpr; ctx.strokeStyle = '#4dff95'; ctx.beginPath(); ctx.arc(px, py, r * 1.36, -Math.PI / 2, -Math.PI / 2 + TAU * next); ctx.stroke(); }
        }
        /** พื้นเส้นหยุด: แดงทึบ / เหลืองขาด / เขียวเป็นลูกศรวิ่งเข้าแยก */
        function stopBar(n, arm, state, from, to) {
            if (state === 'dark' || state === 'none') return;
            const h = (arm + 2) % 4, hx = M.DX[h], hy = M.DY[h], lx = hy, ly = -hx, half = n.half[arm];
            if (state === 'green') {
                const mid = (from + to) / 2, w = Math.min(4.6, (to - from) / 2 - 0.6), run = reduce.matches ? 0.5 : (time * 1.5) % 1;
                ctx.lineWidth = 2.1 * S; ctx.strokeStyle = 'rgba(80,255,150,0.95)'; ctx.lineJoin = 'miter';
                for (let k = 0; k < 2; k++) {
                    const d = half + 2 - (k + run) * 6.5, tx = n.x - hx * (d - 3.4) + lx * mid, ty = n.y - hy * (d - 3.4) + ly * mid, bx = n.x - hx * d, by = n.y - hy * d;
                    const ax = bx + lx * (mid - w), ay = by + ly * (mid - w), ex = bx + lx * (mid + w), ey = by + ly * (mid + w);
                    ctx.globalAlpha = Math.max(0, 0.95 * Math.min(1, 1.6 - Math.abs(k + run - 1) * 1.3));
                    ctx.beginPath(); ctx.moveTo(X(ax, ay), Y(ax, ay)); ctx.lineTo(X(tx, ty), Y(tx, ty)); ctx.lineTo(X(ex, ey), Y(ex, ey)); ctx.stroke();
                }
                ctx.globalAlpha = 1;
                return;
            }
            const bx = n.x - hx * (half + 1.4), by = n.y - hy * (half + 1.4), parts = state === 'amber' ? 5 : 1, w = (to - from) / parts;
            ctx.lineWidth = 3.4 * S; ctx.strokeStyle = state === 'amber' ? COL.amber : COL.red;
            for (let k = 0; k < parts; k += 2) { const p = from + w * k, q = p + w; ctx.beginPath(); ctx.moveTo(X(bx + lx * p, by + ly * p), Y(bx + lx * p, by + ly * p)); ctx.lineTo(X(bx + lx * q, by + ly * q), Y(bx + lx * q, by + ly * q)); ctx.stroke(); }
        }
        const badged = n => n.type === 'p' || n.type === 'l' || n.type === 'b' || n.type === 'g';
        function nodeBadge(n, out) { // จุดป้ายของทางม้าลาย/รถไฟ/สะพาน/ประตู
            const d = n.type === 'p' || n.type === 'g' ? 47 : 33; // ทางม้าลายและประตูวงเวียนมีโคมไฟข้างถนน ป้ายต้องอยู่นอกโคม
            if (n.arms[0] || n.arms[2]) { out.x = n.x + d; out.y = n.y; } else { out.x = n.x; out.y = n.y - d; }
            return out;
        }

        // ---------- พื้น: น้ำท่วม ซ่อมถนน แถบไฟ ----------
        const dashWave = [10, 14], noDash = [];
        function drawGround() {
            for (let i = 0; i < g.segs.length; i++) {
                const s = g.segs[i];
                if (s.kind !== 'lane') continue;
                if (s.flooded) {
                    const p = s.pts;
                    ctx.lineCap = 'round'; ctx.lineWidth = 15.5 * S; ctx.strokeStyle = 'rgba(38,132,240,0.82)'; ctx.beginPath(); ctx.moveTo(X(p[0], p[1]), Y(p[0], p[1])); for (let k = 2; k < p.length; k += 2) ctx.lineTo(X(p[k], p[k + 1]), Y(p[k], p[k + 1])); ctx.stroke();
                    ctx.lineCap = 'butt'; ctx.lineWidth = 1.2 * S; ctx.strokeStyle = 'rgba(255,255,255,0.75)'; ctx.setLineDash(dashWave); ctx.lineDashOffset = -time * 14 * S; ctx.stroke(); ctx.setLineDash(noDash);
                }
                if (s.works) {
                    M.pointAt(s, Math.max(2, s.works.s - 4), Q);
                    const hx = M.DX[s.dir], hy = M.DY[s.dir], lx = hy, ly = -hx;
                    for (let k = 0; k < 5; k++) { const d = k * 7 + 6, x = Q.x + hx * d + lx * 5.5, y = Q.y + hy * d + ly * 5.5; put(sheet.map.cone, X(x, y), Y(x, y), rot ? 1 : 0, rot ? 0 : -1); }
                    flat();
                }
            }
            ctx.lineCap = 'butt';
        }
        function drawStops() {
            for (let i = 0; i < g.nodes.length; i++) {
                const n = g.nodes[i];
                if (n.passive || !n.open || n.type === 'b' || n.type === 'l') continue;
                for (let a = 0; a < 4; a++) {
                    const arm = n.arms[a];
                    if (!arm || arm.stage > g.stage) continue;
                    if (arm.pocket >= 0) { stopBar(n, a, C.armLight(g, n, a, 1), -1.5, 8.2); stopBar(n, a, C.armLight(g, n, a, 0), 9.6, 20.5); }
                    else stopBar(n, a, C.armLight(g, n, a), 1.2, arm.road.bus ? 27.5 : 14);
                }
            }
        }
        function drawLamps() {
            const pad = Math.max(8.6, Math.min(12.5, 8.8 * css)) / css + 2.5, amberLen = Math.max(6, Math.round(24 * g.m.amber)), redLen = Math.max(4, Math.round(12 * g.m.amber));
            const lampR = pad * css + 1; lampN = 0;
            for (let i = 0; i < g.nodes.length; i++) {
                const n = g.nodes[i];
                if (!n.passive && n.open && badged(n)) { nodeBadge(n, Q); lampAt(X(Q.x, Q.y), Y(Q.x, Q.y), 20); }
                if (n.passive || !n.open || n.type === 'l' || n.type === 'b') continue;
                let prog = -1;
                if (n.sig === C.AMBER && n.target >= 0) prog = (1 - n.t / amberLen) * 0.66; else if (n.sig === C.ALLRED) prog = 0.66 + 0.34 * (1 - Math.max(0, n.t) / redLen);
                for (let a = 0; a < 4; a++) {
                    const arm = n.arms[a];
                    if (!arm || arm.stage > g.stage) continue;
                    const h = (a + 2) % 4, hx = M.DX[h], hy = M.DY[h], lx = hy, ly = -hx, pocket = arm.pocket >= 0;
                    const wide = arm.road.bus ? 29 : (pocket ? 21.5 : (n.type === 'o' ? 12 : 15)), back = n.half[a] + (n.type === 'o' ? -6 : 3), off = wide + pad;
                    const x = n.x - hx * back + lx * off, y = n.y - hy * back + ly * off;
                    const will = prog >= 0 && (phaseArms[i][n.target] >> a) & 1 ? prog : -1;
                    lampAt(X(x, y), Y(x, y), lampR);
                    if (!pocket) { lamp(X(x, y), Y(x, y), C.armLight(g, n, a), hx, hy, will, false); continue; }
                    lamp(X(x, y), Y(x, y), C.armLight(g, n, a, 0), hx, hy, n.target === 1 ? -1 : will, false);
                    const x2 = x - hx * 2.3 * pad, y2 = y - hy * 2.3 * pad;
                    lampAt(X(x2, y2), Y(x2, y2), lampR);
                    lamp(X(x2, y2), Y(x2, y2), C.armLight(g, n, a, 1), hx, hy, n.target === 1 ? will : -1, true);
                }
            }
        }

        // ---------- แม่น้ำ รถไฟ คน ----------
        const boatDir = n => n.x > 180 ? -1 : 1;
        function boatAt(n, x, id) { put(sheet.map[id % 2 ? 'boat_longtail' : 'boat_barge'], X(x, n.y), Y(x, n.y), boatDir(n), 0); }
        function drawWater(dt) {
            for (let i = 0; i < g.nodes.length; i++) {
                const n = g.nodes[i];
                if (n.type !== 'b' || n.stage > g.stage) continue;
                const dir = boatDir(n), base = n.x - dir * 50;
                for (let k = 0; k < n.boats.length; k++) boatAt(n, base - dir * k * 54 + (reduce.matches ? 0 : Math.sin(time * 2 + k) * 0.8), n.boats[k].id);
                if (n.boat) boatAt(n, base + dir * (n.boat.t / C.BOAT_TICKS) * 108, n.boat.id);
            }
            for (let i = 0; i < g.schedule.length; i++) { // เรือกำลังแล่นเข้ามา (ช่วงเตือน)
                const e = g.schedule[i];
                if (e.type !== 'boat' || e.state !== 'warned' || e.node < 0) continue;
                const n = g.nodes[e.node];
                boatAt(n, n.x - boatDir(n) * (50 + n.boats.length * 54 + Math.max(0, e.at - g.tick)), e.id);
            }
            for (let i = ghosts.length - 1; i >= 0; i--) { const b = ghosts[i]; b.t += dt; if (b.t > 1.6) { ghosts.splice(i, 1); continue; } ctx.globalAlpha = Math.max(0, 1 - b.t / 1.6); const x = b.x + b.dir * (58 + b.t * 42); put(sheet.map.boat_barge, X(x, b.y), Y(x, b.y), b.dir, 0); ctx.globalAlpha = 1; }
            for (let i = 0; i < g.nodes.length; i++) { // ใบสะพาน
                const n = g.nodes[i];
                if (n.type !== 'b' || n.stage > g.stage) continue;
                const want = n.sig === C.GREEN ? (n.phase === 1 ? 1 : 0) : (n.sig === C.ALLRED ? (n.target === 1 ? 1 : 0) : gate[i]);
                gate[i] += Math.max(-dt * 1.5, Math.min(dt * 1.5, want - gate[i]));
                leaf(sheet.map.bridge_leaf_top, n.x, n.y - 21.8, 1 - gate[i] * 0.86, true); leaf(sheet.map.bridge_leaf_bottom, n.x, n.y + 21.8, 1 - gate[i] * 0.86, false);
            }
        }
        function leaf(s, x, y, k, up) { // ใบสะพานยกขึ้น = เห็นสั้นลงจากมุมบน
            const px = X(x, y), py = Y(x, y);
            if (rot) ctx.setTransform(0, -1, k, 0, px, py); else ctx.setTransform(1, 0, 0, k, px, py);
            ctx.drawImage(sheet.canvas, s.x, s.y, s.w, s.h, -s.w / 2, up ? 0 : -s.h, s.w, s.h);
            if (k < 0.98) { ctx.fillStyle = 'rgba(10,20,60,0.3)'; ctx.fillRect(-s.w / 2, up ? 0 : -s.h, s.w, s.h); }
            flat();
        }
        function barrier(n, i, dt) {
            const want = n.sig === C.GREEN ? (n.phase === 1 ? 1 : 0) : (n.target === 1 ? 1 : 0);
            gate[i] += Math.max(-dt * 3, Math.min(dt * 3, want - gate[i]));
            const k = gate[i], blink = (time * 3 | 0) % 2, L = 8 + 24 * k;
            for (let q = -1; q <= 1; q += 2) {
                const y = n.y + q * 17.5, x0 = n.x - q * 18, dir = q; // เสาอยู่ฝั่งซ้ายของทิศที่รถวิ่งเข้า
                ctx.lineWidth = 3 * S;
                for (let s = 0; s < 6; s++) { ctx.strokeStyle = s % 2 ? '#fff' : '#e0263c'; const a = x0 + dir * L * s / 6, b = x0 + dir * L * (s + 1) / 6; ctx.beginPath(); ctx.moveTo(X(a, y), Y(a, y)); ctx.lineTo(X(b, y), Y(b, y)); ctx.stroke(); }
                ctx.fillStyle = COL.ink; ctx.beginPath(); ctx.arc(X(x0, y), Y(x0, y), 4.4 * S, 0, TAU); ctx.fill();
                ctx.fillStyle = k > 0.5 ? (blink ? '#ff5566' : '#8c1020') : '#5b6784'; ctx.beginPath(); ctx.arc(X(x0, y), Y(x0, y), 2.6 * S, 0, TAU); ctx.fill();
            }
        }
        function drawTrains(alpha) {
            for (let i = 0; i < g.trains.length; i++) {
                const t = g.trains[i], pos = t.pos - (g.freeze ? 0 : (1 - alpha) * t.speed / 30 * t.dir), L = t.len / 4, dx = t.horizontal ? t.dir : 0, dy = t.horizontal ? 0 : t.dir;
                for (let k = 0; k < 4; k++) {
                    const c = pos - t.dir * L * (k + 0.5), x = t.horizontal ? c : t.at, y = t.horizontal ? t.at : c, px = X(x, y), py = Y(x, y);
                    put(sheet.map.shadow_train, px + 3 * S, py + 4 * S, dx, dy);
                    put(k === 0 ? sheet.map.train_loco : (k === 3 ? sheet.map.train_tail : sheet.map.train_coach), px, py, dx, dy);
                }
            }
        }
        function ped(id, x, y, dx, dy, walking) {
            const px = X(x, y), py = Y(x, y);
            put(sheet.map.shadow_ped, px + 1.4 * S, py + 1.8 * S, dx, dy); put(sheet.peds[id % 5][walking && (time * 6 + id) % 2 < 1 ? 1 : 0], px, py, dx, dy);
        }
        const CORNER = [-1, -1, 1, -1, 1, 1, -1, 1];
        function drawPeople() {
            for (let i = 0; i < g.nodes.length; i++) {
                const n = g.nodes[i];
                if (!n.peds || n.stage > g.stage || n.passive) continue;
                const show = Math.min(12, n.crowd), scr = n.scramble && n.type !== 'p', ns = Boolean(n.arms[0] || n.arms[2]);
                for (let k = 0; k < show; k++) {
                    const hop = n.crowdWait > C.CROWD_PATIENCE * 0.6 && !reduce.matches ? Math.abs(Math.sin(time * 8 + k)) * 1.6 : 0;
                    if (scr) { const c = k % 4, cx = CORNER[c * 2], cy = CORNER[c * 2 + 1], r = 21 + (k >> 2) * 7; ped(k * 3 + i, n.x + cx * r + (k % 2) * 3, n.y + cy * r - hop, -cx * 0.707, -cy * 0.707, false); continue; }
                    const side = k % 2 ? 1 : -1, row = k >> 1, a = (row % 3 - 1) * 6.4, b = 20 + Math.floor(row / 3) * 6.5;
                    if (ns) ped(k * 3 + i, n.x + side * b, n.y + a - hop, -side, 0, false); else ped(k * 3 + i, n.x + a, n.y + side * b - hop, 0, -side, false);
                }
                for (let k = 0; k < n.walkers.length; k++) {
                    const w = n.walkers[k];
                    if (w.t < 0) continue;
                    const f = w.t / C.WALK_TICKS, jig = ((w.id * 5) % 7 - 3) * 1.6;
                    if (scr) { const c = w.id % 4, cx = CORNER[c * 2], cy = CORNER[c * 2 + 1], r = 22 - 44 * f; ped(w.id, n.x + cx * r - cy * jig * 0.7, n.y + cy * r + cx * jig * 0.7, -cx * 0.707, -cy * 0.707, true); continue; }
                    const dir = w.side ? -1 : 1, at = dir * (-21 + 42 * f);
                    if (ns) ped(w.id, n.x + at, n.y + jig, dir, 0, true); else ped(w.id, n.x + jig, n.y + at, 0, dir, true);
                }
            }
        }

        // ---------- รถ ----------
        function variant(v) { const c = sheet.cars[v.type]; return v.type === 'parade' ? c.list[v.ci % c.list.length] : c.list[(v.id * 7 + 3) % c.list.length]; }
        function drawVehicles(alpha) {
            const vs = g.vehicles, n = vs.length, blink = (time * 4 | 0) % 2;
            for (let i = 0; i < n; i++) {
                const v = vs[i];
                C.pose(g, v, alpha, P);
                const px = X(P.x, P.y), py = Y(P.x, P.y);
                v._x = px; v._y = py; v._dx = P.dx; v._dy = P.dy; v._in = inView(px, py, 30 * S);
                v._fade = Math.max(0, Math.min(1, 1.15 - Math.max(-P.x, P.x - 360, -P.y, P.y - 520) / 24)); // เข้า-ออกขอบเมืองแบบค่อยๆ ชัด ไม่โผล่กะทันหัน
                if (v._fade < 0.05) v._in = false;
                ctx.globalAlpha = v._fade;
                if (v._in && v.platoon && !v.platoon.cut) { // รถที่มาเป็นชุด: แผ่นแสงสีฟ้าใต้ท้องรถ เห็นว่าคันไหนไปด้วยกัน
                    ctx.setTransform(-P.dy, P.dx, -P.dx, -P.dy, px, py); ctx.fillStyle = 'rgba(70,160,255,0.75)'; ctx.beginPath(); ctx.roundRect(-(v.T.wid / 2 + 2.6) * S, -(v.T.len / 2 + 3) * S, (v.T.wid + 5.2) * S, (v.T.len + 6) * S, 4 * S); ctx.fill();
                }
                if (v._in && !v.wreck) put(sheet.cars[v.type].shadow, px + 1.6 * S, py + 2.4 * S, P.dx, P.dy);
            }
            for (let i = 0; i < n; i++) {
                const v = vs[i];
                if (!v._in) continue;
                ctx.globalAlpha = v._fade;
                if (v.wreck) { const tilt = ((v.id * 37) % 60 - 30) / 60, c = Math.cos(tilt), s = Math.sin(tilt); put(sheet.cars[v.type].wreck, v._x, v._y, v._dx * c - v._dy * s, v._dx * s + v._dy * c); continue; }
                put(variant(v), v._x, v._y, v._dx, v._dy);
                const L = v.T.len / 2 * S, W = v.T.wid / 2 * S;
                if (v.braking && !v.T.two) { ctx.fillStyle = '#ff2b3d'; ctx.fillRect(-W * 1.05, L - 1.2 * S, W * 0.6, 2 * S); ctx.fillRect(W * 0.45, L - 1.2 * S, W * 0.6, 2 * S); }
                if (v.indicator && blink && !v.side) { ctx.fillStyle = '#ffb300'; const sx = v.indicator > 0 ? W * 0.75 : -W * 1.2; ctx.fillRect(sx, -L * 0.95, 2.2 * S, 2.6 * S); ctx.fillRect(sx, L * 0.72, 2.2 * S, 2.6 * S); }
                if (v.siren) { ctx.fillStyle = blink ? '#ff2b3d' : '#2f6bff'; ctx.fillRect(-W * 0.6, -1.5 * S, W * 0.6, 2.6 * S); ctx.fillStyle = blink ? '#2f6bff' : '#ff2b3d'; ctx.fillRect(0, -1.5 * S, W * 0.6, 2.6 * S); }
            }
            ctx.globalAlpha = 1; flat();
        }

        // ---------- แสงและอากาศ ----------
        function makeLightTiles() {
            glowTile = document.createElement('canvas'); glowTile.width = glowTile.height = 64; let x = glowTile.getContext('2d'), q = x.createRadialGradient(32, 32, 0, 32, 32, 32);
            q.addColorStop(0, 'rgba(0,0,0,1)'); q.addColorStop(0.55, 'rgba(0,0,0,0.75)'); q.addColorStop(1, 'rgba(0,0,0,0)'); x.fillStyle = q; x.fillRect(0, 0, 64, 64);
            coneTile = document.createElement('canvas'); coneTile.width = 48; coneTile.height = 64; x = coneTile.getContext('2d'); q = x.createRadialGradient(24, 62, 2, 24, 62, 62);
            q.addColorStop(0, 'rgba(0,0,0,1)'); q.addColorStop(0.5, 'rgba(0,0,0,0.7)'); q.addColorStop(1, 'rgba(0,0,0,0)'); x.fillStyle = q; x.beginPath(); x.moveTo(17, 64); x.lineTo(2, 6); x.quadraticCurveTo(24, -6, 46, 6); x.lineTo(31, 64); x.fill();
        }
        function drawNight() {
            if (!glowTile) makeLightTiles();
            const k = 1 / MASK;
            mctx.setTransform(1, 0, 0, 1, 0, 0); mctx.globalCompositeOperation = 'copy'; mctx.fillStyle = 'rgba(7,10,38,' + (0.87 * look.night).toFixed(3) + ')'; mctx.fillRect(0, 0, mask.width, mask.height);
            mctx.globalCompositeOperation = 'destination-out';
            for (let i = 0; i < g.nodes.length; i++) { // เสาไฟรอบแยก (ไฟดับ = มืดสนิท)
                const n = g.nodes[i];
                if (n.passive || !n.open || n.dark) continue;
                const r = (Math.max(n.half[0], n.half[1]) + 34) * S * k; mctx.globalAlpha = 0.72; mctx.drawImage(glowTile, X(n.x, n.y) * k - r, Y(n.x, n.y) * k - r, r * 2, r * 2);
            }
            for (let i = 0; i < g.trains.length; i++) { const t = g.trains[i], r = 60 * S * k, x = t.horizontal ? t.pos : t.at, y = t.horizontal ? t.at : t.pos; mctx.globalAlpha = 0.9; mctx.drawImage(glowTile, X(x, y) * k - r, Y(x, y) * k - r, r * 2, r * 2); }
            for (let i = 0; i < g.vehicles.length; i++) {
                const v = g.vehicles[i];
                if (!v._in || v.wreck || v.broken) continue;
                const dx = rot ? v._dy : v._dx, dy = rot ? -v._dx : v._dy, f = v.T.len / 2 * S, w = (v.T.two ? 24 : 38) * S * k, h = (v.T.two ? 34 : 52) * S * k;
                mctx.globalAlpha = 0.85; mctx.setTransform(-dy, dx, -dx, -dy, (v._x + dx * f * 0.6) * k, (v._y + dy * f * 0.6) * k); mctx.drawImage(coneTile, -w / 2, -h, w, h);
                if (v.siren) { mctx.setTransform(1, 0, 0, 1, v._x * k, v._y * k); const r = 30 * S * k; mctx.drawImage(glowTile, -r, -r, r * 2, r * 2); }
            }
            mctx.globalAlpha = 1; mctx.setTransform(1, 0, 0, 1, 0, 0);
            flat(); ctx.drawImage(mask, 0, 0, mask.width * MASK, mask.height * MASK);
        }
        function drawLights() {
            const a = Math.max(look.night, look.fog * 0.55);
            if (a < 0.05) return;
            ctx.globalCompositeOperation = 'lighter';
            const hl = sheet.map.headlights, red = sheet.map.glow_red, blue = sheet.map.glow_blue, blink = (time * 4 | 0) % 2;
            for (let i = 0; i < g.vehicles.length; i++) {
                const v = g.vehicles[i];
                if (!v._in || v.wreck || v.broken) continue;
                const f = (v.T.len / 2 - 1) * S, dx = rot ? v._dy : v._dx, dy = rot ? -v._dx : v._dy;
                ctx.globalAlpha = 0.5 * a; put(hl, v._x + dx * f, v._y + dy * f, v._dx, v._dy);
                ctx.globalAlpha = (v.braking ? 0.75 : 0.3) * a; putFlat(red, v._x - dx * f, v._y - dy * f, v.braking ? 0.6 : 0.36);
                if (v.siren) { ctx.globalAlpha = 0.9 * a; putFlat(blink ? red : blue, v._x, v._y, 1.5); }
            }
            ctx.globalAlpha = 1; ctx.globalCompositeOperation = 'source-over'; flat();
        }
        function makeFog() {
            const c = document.createElement('canvas'); c.width = c.height = 256; const x = c.getContext('2d');
            for (let i = 0; i < 26; i++) { const px = (i * 97) % 256, py = (i * 61 + 30) % 256, r = 40 + (i * 13) % 46; for (let ax = -256; ax <= 256; ax += 256) for (let ay = -256; ay <= 256; ay += 256) { const q = x.createRadialGradient(px + ax, py + ay, 0, px + ax, py + ay, r); q.addColorStop(0, 'rgba(232,239,250,0.42)'); q.addColorStop(1, 'rgba(232,239,250,0)'); x.fillStyle = q; x.fillRect(0, 0, 256, 256); } }
            return c;
        }
        function ease(k, on, dt) { const d = (on ? 1 : 0) - look[k]; look[k] += Math.max(-dt * 0.8, Math.min(dt * 0.8, d)); }
        function drawWeather(dt) {
            ease('night', g.fx.night, dt); ease('rain', g.fx.rain, dt); ease('fog', g.fx.fog, dt);
            flat();
            if (look.night > 0.01) drawNight();
            if (look.fog > 0.01) {
                if (!fogTile) fogTile = makeFog();
                ctx.globalAlpha = (look.night > 0.5 ? 0.35 : 0.8) * look.fog; ctx.fillStyle = 'rgba(222,231,246,0.34)'; ctx.fillRect(0, 0, cam.pw, cam.ph);
                const size = 420 * dpr, sh = reduce.matches ? 0 : (time * 9 * dpr) % size;
                for (let x = -sh; x < cam.pw; x += size) for (let y = 0; y < cam.ph; y += size) ctx.drawImage(fogTile, x, y, size + 1, size + 1);
                ctx.globalAlpha = 1;
            }
            if (look.rain > 0.01) {
                ctx.fillStyle = 'rgba(30,60,130,' + (0.16 * look.rain).toFixed(3) + ')'; ctx.fillRect(0, 0, cam.pw, cam.ph);
                const n = reduce.matches ? 18 : 56, len = 13 * dpr, t = reduce.matches ? 0 : time;
                ctx.strokeStyle = 'rgba(226,238,255,0.62)'; ctx.lineWidth = 1.2 * dpr; ctx.globalAlpha = look.rain; ctx.beginPath();
                for (let i = 0; i < n; i++) { const sp = 620 + (i * 53) % 260, y = ((i * 137 + t * sp) % (ch + 40) - 20) * dpr, x = ((i * 211 + 1e5 - t * 60 % 1e5) % (cw + 30)) * dpr; ctx.moveTo(x, y); ctx.lineTo(x - len * 0.22, y + len); }
                ctx.stroke();
                if (!reduce.matches) { ctx.beginPath(); for (let i = 0; i < 16; i++) { const q = time * 1.7 + i * 0.37, f = q % 1, seed = Math.floor(q) * 31 + i * 71, x = (seed * 97 % cw) * dpr, y = (seed * 57 % ch) * dpr, r = (1 + f * 4) * dpr; ctx.moveTo(x + r, y); ctx.ellipse(x, y, r, r * 0.6, 0, 0, TAU); } ctx.globalAlpha = 0.5 * look.rain; ctx.stroke(); }
                ctx.globalAlpha = 1;
            }
        }

        // ---------- อนุภาค ----------
        function drawSkids(dt) {
            for (let i = 0; i < skids.length; i++) { const k = skids[i]; if (!k.on) continue; k.t += dt; if (k.t > 14) { k.on = false; continue; } const x = k.x - k.dx * 14, y = k.y - k.dy * 14; ctx.globalAlpha = 0.35 * (1 - k.t / 14); ctx.strokeStyle = '#0c1020'; ctx.lineWidth = 1.6 * S; ctx.beginPath(); ctx.moveTo(X(x, y), Y(x, y)); ctx.lineTo(X(k.x, k.y), Y(k.x, k.y)); ctx.stroke(); }
            ctx.globalAlpha = 1;
        }
        function drawParts(dt) {
            for (let i = 0; i < parts.length; i++) {
                const p = parts[i];
                if (!p.on) continue;
                p.t += dt; const f = p.t / p.life;
                if (f >= 1) { p.on = false; continue; }
                const x = p.x + p.vx * p.t, y = p.y + p.vy * p.t, px = X(x, y), py = Y(x, y);
                if (p.k === 'crash') { ctx.globalAlpha = f < 0.6 ? 1 : 1 - (f - 0.6) / 0.4; putFlat(sheet.map.fx_crash, px, py, p.s * (0.5 + 0.75 * Math.sqrt(f))); }
                else if (p.k === 'smoke') { ctx.globalAlpha = 0.75 * (1 - f); putFlat(i % 2 ? sheet.map.fx_smoke_1 : sheet.map.fx_smoke_2, px, py, p.s * (0.5 + f)); }
                else if (p.k === 'splash') { ctx.globalAlpha = 0.8 * (1 - f); putFlat(sheet.map.fx_splash, px, py, p.s * (0.3 + 0.5 * f)); }
                else { flat(); ctx.globalAlpha = 1 - f; ctx.strokeStyle = '#fff6c2'; ctx.lineWidth = 3 * dpr * (1 - f) + 1; ctx.beginPath(); for (let k = 0; k < 8; k++) { const a = k * Math.PI / 4, r0 = (6 + 14 * f) * p.s * S * 0.8, r1 = (9 + 22 * f) * p.s * S * 0.8; ctx.moveTo(px + Math.cos(a) * r0, py + Math.sin(a) * r0); ctx.lineTo(px + Math.cos(a) * r1, py + Math.sin(a) * r1); } ctx.stroke(); }
                ctx.globalAlpha = 1;
            }
            flat();
        }
        function ambient() { // ควันซาก น้ำกระเซ็น
            if (time < emitAt || reduce.matches) return;
            emitAt = time + 0.16;
            for (let i = 0; i < g.vehicles.length; i++) {
                const v = g.vehicles[i];
                if (!v._in) continue;
                if ((v.wreck || v.smoking || v.broken) && (i + (time * 6 | 0)) % 2) { C.pose(g, v, 1, P); spawn('smoke', P.x, P.y, 5, -13, 1.2, 0.8); }
                else if (v.v > 9 && g.segs[v.route[v.ri]].flooded) { C.pose(g, v, 1, P); spawn('splash', P.x - P.dy * 5, P.y + P.dx * 5, -P.dx * 10, -P.dy * 10, 0.4, 0.9); spawn('splash', P.x + P.dy * 5, P.y - P.dx * 5, -P.dx * 10, -P.dy * 10, 0.4, 0.9); }
            }
        }

        // ---------- ชั้นข้อมูล: อารมณ์รถ ป้ายเตือน ----------
        function drawMood() {
            worst = null; worstR = 0.42;
            for (let i = 0; i < g.vehicles.length; i++) {
                const v = g.vehicles[i];
                if (!v._in || v.wreck || v.angry) continue;
                if (v.broken) { if (v.towing) ring(v._x, v._y, 11 * dpr, 1 - v.towing / 90, COL.blue, 4 * dpr); else pin('tool_tow', v._x, v._y - 16 * dpr, -1, COL.red, 0, true); continue; }
                if (v.due > 0) { const f = v.due / v.dueMax; pin('event_ambulance', v._x, v._y - 20 * dpr, f, f < 0.35 ? COL.red : COL.blue, Math.ceil(v.due / 30), f < 0.35); continue; }
                if (v.type === 'robber') { pin('event_police', v._x, v._y - 20 * dpr, -1, COL.blue, 0, false); continue; }
                const r = v.wait / v.pat;
                if (r < 0.3 || (v.T.special && v.type !== 'icecream')) continue;
                if (r > worstR) { worstR = r; worst = v; }
                const hot = r > 0.66;
                ring(v._x, v._y, (hot ? 7.5 : 6) * dpr, r, hot ? '#ff3347' : '#ffc21a', (hot ? 4 : 3) * dpr);
            }
            if (!worst || worstR <= 0.5) return;
            // คิวที่แย่ที่สุด: ป้ายใหญ่กว่าทุกอัน
            const hot = worstR > 0.75, k = reduce.matches ? 1 : 1 + (hot ? 0.14 : 0.06) * Math.sin(time * (hot ? 13 : 7)), r = 13 * dpr * k, px = worst._x, py = Math.max(r * 1.2, worst._y - 20 * dpr);
            ctx.fillStyle = hot ? COL.red : '#ff8a00'; ctx.beginPath(); ctx.arc(px, py, r, 0, TAU); ctx.moveTo(px - r * 0.45, py + r * 0.8); ctx.lineTo(px, py + r * 1.55); ctx.lineTo(px + r * 0.45, py + r * 0.8); ctx.fill();
            ring(px, py, r, worstR, COL.white, 2.8 * dpr);
            ctx.strokeStyle = COL.white; ctx.lineWidth = 2 * dpr; ctx.lineCap = 'round'; ctx.beginPath(); // หน้าบึ้ง
            ctx.moveTo(px - r * 0.5, py - r * 0.36); ctx.lineTo(px - r * 0.16, py - r * 0.16); ctx.moveTo(px + r * 0.5, py - r * 0.36); ctx.lineTo(px + r * 0.16, py - r * 0.16); ctx.moveTo(px + r * 0.36, py + r * 0.46); ctx.arc(px, py + r * 0.5, r * 0.36, -0.1, Math.PI + 0.1, true); ctx.stroke(); ctx.lineCap = 'butt';
        }
        function count(n, x, y) { ctx.fillStyle = COL.ink; ctx.beginPath(); ctx.arc(x, y, 9 * dpr, 0, TAU); ctx.fill(); label(String(n), x, y + dpr * 0.5, 11, COL.white); }
        function drawNodeInfo(dt) {
            const r = 16 * dpr;
            for (let i = 0; i < g.nodes.length; i++) {
                const n = g.nodes[i];
                if (n.passive || !n.open) continue;
                const cx = X(n.x, n.y), cy = Y(n.x, n.y), since = time - rippleAt[i];
                if (since < 0.45) { ctx.globalAlpha = 0.8 * (1 - since / 0.45); ctx.strokeStyle = '#8dffbb'; ctx.lineWidth = 3 * dpr; ctx.beginPath(); ctx.arc(cx, cy, (14 + since * 46) * S * 0.8, 0, TAU); ctx.stroke(); ctx.globalAlpha = 1; }
                if (n.officer > 0 || n.robot) { const t = reduce.matches ? 0 : Math.sin(time * 2.4) * 0.5, l = Math.sqrt(1 + t * t); put(sheet.map.officer, cx, cy, t / l, -1 / l); flat(); ring(cx, cy, 12 * S, n.robot ? 1 : n.officer / 600, COL.blue, 3 * dpr); }
                if (n.sig === C.HELD && !n.crash) { ctx.fillStyle = COL.ink; ctx.globalAlpha = 0.9; ctx.beginPath(); ctx.arc(cx, cy, 11 * dpr, 0, TAU); ctx.fill(); ctx.globalAlpha = 1; ctx.fillStyle = COL.white; ctx.fillRect(cx - 5 * dpr, cy - 5 * dpr, 3.4 * dpr, 10 * dpr); ctx.fillRect(cx + 1.6 * dpr, cy - 5 * dpr, 3.4 * dpr, 10 * dpr); }
                if (n.dark) { pin('event_powercut', cx, cy, n.restart / 5, COL.amber, 0, true); label('แตะรัว ' + (5 - n.restart), cx, cy + 31 * dpr, 14, COL.white, true); continue; }
                if (n.fuse > 0) pin('event_powercut', cx, cy, n.fuse / 90, COL.amber, Math.ceil(n.fuse / 30), false);
                if (n.crash) {
                    const qx = X(n.crash.x, n.crash.y), qy = Y(n.crash.x, n.crash.y);
                    if (n.crash.tow) { const f = 1 - n.crash.tow / 90; put(sheet.map.tow, qx + 14 * S, qy - (26 - 14 * Math.min(1, f * 2)) * S, rot ? -1 : 0, rot ? 0 : 1); flat(); ring(qx, qy, 16 * dpr, f, '#5c9dff', 5 * dpr); }
                    else pin('tool_tow', qx, qy - (reduce.matches ? 0 : Math.abs(Math.sin(time * 5)) * 6 * dpr), -1, COL.red, 0, true);
                }
                if (badged(n)) {
                    nodeBadge(n, Q);
                    const bx = X(Q.x, Q.y), by = Y(Q.x, Q.y), icon = n.type === 'p' ? 'event_pedestrians' : n.type === 'l' ? 'event_train' : n.type === 'b' ? 'event_boat' : 'ui_signal', on = n.phase === 1 && n.sig === C.GREEN;
                    let frac = -1, secs = 0, hot = false;
                    if (n.type === 'p') { if (n.crowdWait > 0) { frac = n.crowdWait / C.CROWD_PATIENCE; hot = frac > 0.7 && !on; } }
                    else if (n.type === 'b') { if (n.boats.length) { frac = n.boats[0].wait / C.BOAT_PATIENCE; hot = frac > 0.6 && !on; } }
                    else if (n.type === 'l') { const eta = trainEta(n); if (eta >= 0) { secs = Math.ceil(eta / 30); frac = Math.max(0.02, Math.min(1, eta / 210)); hot = !on && eta < 120; } }
                    if (on) { ctx.fillStyle = COL.blue; ctx.beginPath(); ctx.arc(bx, by, r * 1.5, 0, TAU); ctx.fill(); } // กรอบน้ำเงิน = ปิดถนนให้สิ่งนี้ผ่านอยู่
                    pin(icon, bx, by, frac, hot ? COL.red : COL.amber, secs, hot);
                    if (n.peds && n.crowd > 3) count(n.crowd, bx + r, by - r * 0.9);
                } else if (n.scramble && n.sig !== C.HELD && (n.crowd > 2 || n.crowdWait > C.CROWD_PATIENCE / 4)) {
                    const f = n.crowdWait / C.CROWD_PATIENCE, bx = X(n.x + 56, n.y - 52), by = Y(n.x + 56, n.y - 52), hot = f > 0.65;
                    pin('event_pedestrians', bx, by, f, hot ? COL.red : COL.amber, 0, hot); count(n.crowd, bx + r, by - r * 0.9);
                }
            }
            if (press.node >= 0) {
                const n = g.nodes[press.node], cx = X(n.x, n.y), cy = Y(n.x, n.y), R = Math.max(26 * dpr, (n.half[0] + 2) * S);
                press.t += dt;
                ctx.globalAlpha = 0.28; ctx.fillStyle = COL.white; ctx.beginPath(); ctx.arc(cx, cy, R, 0, TAU); ctx.fill(); ctx.globalAlpha = 1;
                ctx.strokeStyle = COL.white; ctx.lineWidth = 3 * dpr; ctx.beginPath(); ctx.arc(cx, cy, R, 0, TAU); ctx.stroke();
                if (press.canHold && press.t > 0.12) { ctx.strokeStyle = COL.red; ctx.lineWidth = 6 * dpr; ctx.beginPath(); ctx.arc(cx, cy, R, -Math.PI / 2, -Math.PI / 2 + TAU * Math.min(1, (press.t - 0.12) / 0.26)); ctx.stroke(); }
            }
            if (targeting === 'officer') for (let i = 0; i < g.nodes.length; i++) { const n = g.nodes[i]; if (n.passive || !n.open) continue; ctx.strokeStyle = '#7fb0ff'; ctx.lineWidth = 4 * dpr; ctx.beginPath(); ctx.arc(X(n.x, n.y), Y(n.x, n.y), Math.max(24 * dpr, 24 * S) * (1 + 0.08 * Math.sin(time * 7)), 0, TAU); ctx.stroke(); }
        }
        function trainEta(n) { // tick ก่อนรถไฟถึงแยกนี้ (-1 = ยังไม่มี)
            let best = -1;
            for (let i = 0; i < g.trains.length; i++) { const t = g.trains[i]; if (t.hit[n.i] === 2 || g.map.rails[t.line].nodes.indexOf(n.i) < 0) continue; const d = Math.max(0, ((t.horizontal ? n.x : n.y) - 15 * t.dir - t.pos) * t.dir / t.speed * 30); if (best < 0 || d < best) best = d; }
            for (let i = 0; i < g.schedule.length; i++) {
                const e = g.schedule[i];
                if (e.type !== 'train' || (e.state !== 'warned' && !(reveal && e.state === 'hidden'))) continue;
                for (let k = 0; k < g.map.rails.length; k++) { const l = g.map.rails[k]; if (l.nodes.indexOf(e.node) < 0 || l.nodes.indexOf(n.i) < 0) continue; const at = l.horizontal ? n.x : n.y, span = e.dir > 0 ? at : (l.horizontal ? g.map.w : g.map.h) - at, q = e.at - g.tick + (span - 15) / C.TRAIN_SPEED * 30; if (best < 0 || q < best) best = q; }
            }
            return best;
        }
        function trackArrow(x, y, dir) {
            const dx = rot ? 0 : dir, dy = rot ? -dir : 0;
            ctx.globalAlpha = reduce.matches ? 1 : 0.5 + 0.5 * Math.sin(time * 9); ctx.setTransform(-dy, dx, -dx, -dy, X(x, y), Y(x, y)); ctx.fillStyle = COL.red; arrowPath(20 * dpr); ctx.fill(); ctx.strokeStyle = COL.white; ctx.lineWidth = 2 * dpr; ctx.stroke(); flat(); ctx.globalAlpha = 1;
        }
        function drawForecast() {
            pinN = 0;
            for (let i = 0; i < g.schedule.length; i++) {
                const e = g.schedule[i], type = e.type, live = e.state === 'active';
                if (e.state === 'done' || (e.state === 'hidden' && !reveal)) continue;
                const left = e.at - g.tick, secs = live ? 0 : Math.ceil(left / 30), frac = live ? (e.dur ? (e.end - g.tick) / e.dur : -1) : Math.min(1, left / Math.max(1, e.at - e.warnAt)), icon = A.EVENT_ICON[type], soft = live ? COL.blue : COL.amber;
                if (GLOBAL[type]) { pin(icon, (26 + pinN * 46) * dpr, 26 * dpr, frac, soft, secs, false); pinN++; continue; }
                if (type === 'train') { if (live) continue; for (let k = 0; k < g.map.rails.length; k++) { const l = g.map.rails[k]; if (l.nodes.indexOf(e.node) >= 0) trackArrow(e.dir > 0 ? cam.vx + 16 : cam.vx2 - 16, l.y, e.dir); } continue; }
                if (type === 'boat' || type === 'powercut' || type === 'crowd') { if (e.node < 0 || live || (type !== 'crowd' && e.state !== 'hidden')) continue; const n = g.nodes[e.node]; pin(icon, X(n.x - 36, n.y - 36), Y(n.x - 36, n.y - 36), frac, soft, secs, false); continue; }
                if (type === 'breakdown') { if (!live) for (let k = 0; k < g.vehicles.length; k++) { const v = g.vehicles[k]; if (v.id === e.vehicle && v._in) pin(icon, v._x, v._y - 18 * dpr, frac, soft, secs, false); } continue; }
                if (e.seg >= 0) {
                    const s = g.segs[e.seg], lx = M.DY[s.dir], ly = -M.DX[s.dir]; M.pointAt(s, s.works ? s.works.s : s.len / 2, Q);
                    const off = s.works && live ? 15 : 17, x = Q.x + lx * off, y = Q.y + ly * off;
                    if (s.works && live) lamp(X(x, y), Y(x, y), s.works.open ? 'green' : 'red', M.DX[s.dir], M.DY[s.dir], -1, false); else pin(icon, X(x, y), Y(x, y), frac, soft, secs, false);
                    continue;
                }
                if (e.portal >= 0) {
                    if (live && type !== 'surge' && type !== 'market') continue;
                    const p = g.portals[e.portal], ax = M.DX[p.arm], ay = M.DY[p.arm];
                    const x = Math.max(cam.vx + 20, Math.min(cam.vx2 - 20, p.x)) + ay * 24, y = Math.max(cam.vy + 20, Math.min(cam.vy2 - 20, p.y)) - ax * 24;
                    pin(icon, X(x, y), Y(x, y), frac, soft, secs, !live && left < 60);
                }
            }
        }
        function drawTide() { // ฝั่งที่รถกำลังมาเยอะ: ลูกศรวิ่งเข้าจากขอบเมือง
            if (!g.tide) return;
            const hot = g.tide.hot;
            for (let i = 0; i < hot.length; i++) {
                const p = g.portals[hot[i]], h = (p.arm + 2) % 4, dx = M.DX[h], dy = M.DY[h], bx = Math.max(cam.vx + 8, Math.min(cam.vx2 - 8, p.x)) + M.DY[p.arm] * 24, by = Math.max(cam.vy + 8, Math.min(cam.vy2 - 8, p.y)) - M.DX[p.arm] * 24;
                for (let k = 0; k < 3; k++) {
                    const x = bx + dx * k * 8, y = by + dy * k * 8;
                    ctx.globalAlpha = reduce.matches ? 0.9 : 0.35 + 0.65 * Math.max(0, Math.sin(time * 6 - k * 0.9));
                    const a = X(x, y), b = Y(x, y), vx = (X(x + dx, y + dy) - a) * 4.2, vy = (Y(x + dx, y + dy) - b) * 4.2;
                    for (let q = 0; q < 2; q++) { ctx.lineCap = 'round'; ctx.lineWidth = (q ? 3 : 6) * dpr; ctx.strokeStyle = q ? '#ffc928' : COL.ink; ctx.beginPath(); ctx.moveTo(a - vx - vy, b - vy + vx); ctx.lineTo(a, b); ctx.lineTo(a - vx + vy, b - vy - vx); ctx.stroke(); }
                }
            }
            ctx.lineCap = 'butt'; ctx.globalAlpha = 1;
        }
        function drawOffscreen() { // คิวที่ล้นออกนอกจอ
            for (let i = 0; i < g.portals.length; i++) {
                const p = g.portals[i];
                if (p.stage > g.stage) continue;
                let c = 0, w = 0;
                for (let q = 0; q < 2; q++) { const id = q ? p.busIn : p.in; if (id < 0) continue; const l = g.segs[id].list; for (let k = 0; k < l.length; k++) { const v = l[k]; if (v.v < 4 && v._x !== undefined && !inView(v._x, v._y, 2 * dpr)) { c++; w = Math.max(w, v.wait / v.pat); } } }
                if (!c) continue;
                const h = (p.arm + 2) % 4, off = p.busIn >= 0 ? 15 : M.LANE, x = p.x + M.DY[h] * off, y = p.y - M.DX[h] * off;
                const px = Math.max(16 * dpr, Math.min(cam.pw - 16 * dpr, X(x, y))), py = Math.max(13 * dpr, Math.min(cam.ph - 13 * dpr, Y(x, y)));
                ctx.fillStyle = w > 0.66 ? COL.red : w > 0.35 ? '#d96a00' : COL.ink; ctx.beginPath(); ctx.roundRect(px - 14 * dpr, py - 10 * dpr, 28 * dpr, 20 * dpr, 10 * dpr); ctx.fill();
                label('+' + c, px, py + dpr * 0.5, 13, COL.white);
            }
        }
        function drawFloats(dt) {
            for (let i = 0; i < floats.length; i++) {
                const p = floats[i];
                if (!p.on) continue;
                p.t += dt; const f = p.t / p.life;
                if (f >= 1) { p.on = false; continue; }
                ctx.globalAlpha = f < 0.7 ? 1 : (1 - f) / 0.3;
                label(p.text, p.x * dpr, (p.y - RISE * Math.min(1, f * 4)) * dpr, p.size * (f < 0.15 ? 0.7 + f * 2.6 : 1.08), p.color, true);
            }
            ctx.globalAlpha = 1;
        }

        /** วาดหนึ่งเฟรม · alpha = ตำแหน่งระหว่าง tick, dt = วินาทีจริง */
        function frame(alpha, dt) {
            if (!g || !cam) return;
            time += dt;
            flat(); ctx.clearRect(0, 0, cam.pw, cam.ph);
            drawGround(); drawStops(); drawWater(dt); drawSkids(dt);
            drawVehicles(alpha); drawPeople(); flat();
            for (let i = 0; i < g.nodes.length; i++) { const n = g.nodes[i]; if (n.type === 'l' && n.stage <= g.stage) barrier(n, i, dt); }
            drawTrains(alpha); flat();
            ambient(); drawWeather(dt); drawLights();
            if (look.night > 0.2) { ctx.globalAlpha = look.night; drawStops(); ctx.globalAlpha = 1; } // แถบไฟต้องเห็นแม้มืด
            drawParts(dt);
            if (g.freeze > 0) { ctx.fillStyle = 'rgba(120,190,255,0.20)'; ctx.fillRect(0, 0, cam.pw, cam.ph); ctx.strokeStyle = 'rgba(190,226,255,0.95)'; ctx.lineWidth = 8 * dpr; ctx.strokeRect(0, 0, cam.pw, cam.ph); }
            drawLamps(); drawForecast(); flat(); drawTide(); drawMood(); drawNodeInfo(dt); drawOffscreen(); drawFloats(dt); flat();
        }

        /** จุดบนจอ (css px ใน root) → { node } | { tow } | null */
        function hit(x, y) {
            if (!g || !cam) return null;
            let best = null, bd = 1e9;
            for (let i = 0; i < g.vehicles.length; i++) { const v = g.vehicles[i]; if (!v.broken || v.towing || !v._in) continue; const d = Math.hypot(v._x / dpr - x, v._y / dpr - 8 - y); if (d < 32 && d * 0.7 < bd) { bd = d * 0.7; best = { tow: v.id }; } }
            for (let i = 0; i < g.nodes.length; i++) {
                const n = g.nodes[i];
                if (n.passive || !n.open) continue;
                toCss(n.x, n.y, pt);
                let d = Math.hypot(pt.x - x, pt.y - y);
                if (badged(n)) { nodeBadge(n, Q); toCss(Q.x, Q.y, pt); d = Math.min(d, Math.hypot(pt.x - x, pt.y - y)); }
                if (d < Math.max(36, (Math.max(n.half[0], n.half[1]) + 16) * css) && d < bd) { bd = d; best = { node: n.i }; }
            }
            return best;
        }
        return {
            setGame, layout, grow, frame, hit, onEvent, shake, float, toCss, nodeBadge, trainEta,
            press(node, canHold) { press.node = node; press.t = 0; press.canHold = canHold; },
            release() { press.node = -1; },
            setTargeting(t) { targeting = t; }, setReveal(v) { reveal = v; },
            setQuality(q) { if (q !== quality) { quality = q; layout(true); } },
            get cam() { return cam; }, get css() { return css; }, get worst() { return worst; }, get worstRatio() { return worst ? worstR : 0; },
            /** ให้เทสตรวจว่าข้อความลอยไม่ทับโคมไฟ */
            floatBoxes: () => floats.filter(p => p.on).map(p => { const y = p.y - RISE * Math.min(1, p.t / p.life * 4); return { text: p.text, x0: p.x - p.half, x1: p.x + p.half, y0: y - p.size * 0.6, y1: y + p.size * 0.6 }; }),
            lampSpots: () => lampPts.slice(0, lampN).map(l => ({ x: l.x, y: l.y, r: l.r - 2 })),
            bg, fx, wrap
        };
    }
    window.TrafficScene = { create, COL, reduce };
})();

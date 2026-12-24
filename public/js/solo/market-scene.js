/**
 * ตลาดนัดไม่มีวันหลับ — ฉากตลาดบน canvas (ภาพล้วนๆ ไม่แก้เซฟ)
 * สามชั้น: bg = พื้น ฉากหลัง แท่น (วาดใหม่เมื่อเปลี่ยน) · mid = แผงกับคน (30 เฟรม) · top = ไฟราว
 * พิกัดโลกเป็นของ manifest: กลางช่อง = (คอลัมน์*116, -แถว*130)
 */
(function () {
    'use strict';
    const C = window.MarketCore, D = window.MarketDefs, N = window.MarketNum, A = window.MarketArt, L = window.MarketLayout;
    const STAGES = window.MarketEvents.PROJECT_STAGES.length;
    const CW = 116, CH = 130, TAP = 47, QUALITY = [{ dpr: 2, people: 42 }, { dpr: 1.5, people: 30 }, { dpr: 1, people: 18 }];
    const FONT = "'Mitr', 'Kanit', system-ui, sans-serif", rnd = (a, b) => a + Math.random() * (b - a), clamp = (x, a, b) => Math.max(a, Math.min(b, x));
    const cx = cell => (cell % D.COLS) * CW, cy = cell => -Math.floor(cell / D.COLS) * CH;

    /** คุณภาพภาพตามเวลาวาดเฉลี่ยต่อ 45 เฟรม: ช้า = ลด · ลื่นต่อเนื่องราว 30 วินาที = คืนหนึ่งขั้น (เคยคืนแล้วช้าอีก = รอนานขึ้นเท่าตัว) */
    function tuner() {
        let q = 0, calm = 0, wait = 20, raised = false;
        return ms => {
            if (ms > 13) { calm = 0; if (q < 2) { q++; if (raised) { wait = Math.min(160, wait * 2); raised = false; } } } else if (ms < 6 && q) { if (++calm >= wait) { calm = 0; q--; raised = true; } } else calm = 0;
            return q;
        };
    }
    function create(root, hooks) {
        const [bg, mid, top] = ['bg', 'mid', 'top'].map(n => root.querySelector(`[data-layer="${n}"]`)), g0 = bg.getContext('2d'), g1 = mid.getContext('2d'), g2 = top.getContext('2d');
        let W = 0, H = 0, dpr = 1, z = 1, ox = 0, oy = 0, inset = { t: 0, r: 0, b: 0, l: 0 }, quality = 0;
        let S = null, rates = null, grid = { cols: 3, rows: 4 }, dirty = true, running = false, raf = 0, lastFrame = 0, fps = 30, t0 = performance.now(), frames = 0, cost = 0, slow = 0, drawn = 0;
        let selected = null, pickCell = -1, arrange = null, offer = null, gold = false, phase = 'peak', marks = [], state = '', fest = null, proj = null, stateAt = 0;
        const agents = [], pops = [], bits = [], looks = {}, queues = {}, sellAt = {}, smoothed = {};
        let zoom = 1, panX = 0, panY = 0, fitZ = 1, baseZ = 1, selAt = 0, marksOn = {}; // ซูมและเลื่อนของผู้เล่น
        const tune = tuner(), tucked = cell => state === 'train' && !arrange && cell % D.COLS === 1; // แผงที่พับหลบรถไฟ: ไม่มีป้ายลอยเหนือราง
        let walkers = 0, keepStamp = '', wantPeople = [], idleTimer = 0;

        // ---------- ขนาดและกล้อง ----------
        function resize() {
            W = root.clientWidth; H = root.clientHeight; dpr = Math.min(window.devicePixelRatio || 1, QUALITY[quality].dpr);
            [bg, mid, top].forEach(c => { c.width = Math.round(W * dpr); c.height = Math.round(H * dpr); });
            camera();
        }
        function camera() {
            const pl = A.m && A.place(S ? S.loc : 'fair'), gr = pl && pl.grids.find(x => x.cols === grid.cols && x.rows === grid.rows), vw = gr ? gr.view.w : (grid.cols - 1) * CW + 158;
            const up = (grid.rows - 1) * CH + 112, down = 92, aw = W - inset.l - inset.r, ah = H - inset.t - inset.b;
            fitZ = Math.min(aw / (vw - 14), ah / (up + down), 1.35); baseZ = Math.max(fitZ, TAP / CW); // ช่องไม่เล็กกว่าเป้านิ้ว: ล้นจอก็เลื่อนดูเอา
            zoom = clamp(zoom, 1, Math.max(1, 1.35 / baseZ)); z = baseZ * zoom;
            const fw = (vw - 14) * z, fh = (up + down) * z, mx = Math.max(0, (fw - aw) / 2), spare = ah - fh; // เลื่อนได้แค่ขอบตลาด
            panX = clamp(panX, -mx, mx); panY = clamp(panY, -(proj ? 262 : fest ? 130 : 60) * z, Math.max(0, -spare)); // ลากขึ้นดูทางเข้าตลาดได้เสมอ
            ox = inset.l + aw / 2 - (grid.cols - 1) * CW / 2 * z + panX;
            oy = H - inset.b - down * z - Math.max(spare * .25, Math.min(Math.max(0, spare), (proj ? 262 : fest ? 124 : 34) * z)) + panY;
            dirty = true;
        }
        /** เลื่อนด้วยนิ้ว · คืน true ถ้าขยับจริง */
        function pan(dx, dy) { const a = panX, b = panY; panX += dx; panY += dy; camera(); return a !== panX || b !== panY; }
        /** ซูมโดยให้จุด (px, py) บนจออยู่กับที่ */
        function zoomAt(k, px, py) { const wx = (px - ox) / z, wy = (py - oy) / z; zoom *= k; camera(); panX += px - (ox + wx * z); panY += py - (oy + wy * z); camera(); }
        const sx = x => ox + x * z, sy = y => oy + y * z;
        const world = (c, k) => c.setTransform(dpr * z * (k || 1), 0, 0, dpr * z * (k || 1), dpr * ox, dpr * oy);
        const screen = c => c.setTransform(dpr, 0, 0, dpr, 0, 0);
        function cellAt(px, py) {
            const x = (px - ox) / z, y = (py - oy) / z, a = A.m.tap;
            for (let r = 0; r < grid.rows; r++) for (let c = 0; c < grid.cols; c++) if (x >= c * CW + a.x && x < c * CW + a.x + a.w && y >= -r * CH + a.y && y < -r * CH + a.y + a.h) return r * D.COLS + c;
            return -1;
        }
        const where = cell => ({ x: sx(cx(cell)), y: sy(cy(cell)), z });

        // ---------- ชั้นพื้น ----------
        const sheet = () => A.image(A.m.props.file), pf = n => A.m.props.frames[n];
        function drawStatic() {
            const pl = A.place(S.loc), floor = A.image(state === 'low' && pl.floorLow ? pl.floorLow.file : pl.floor.file), track = pl.track && A.image(pl.track.file), back = A.image(pl.back.file), props = sheet();
            dirty = !(floor.ok && back.ok && props.ok && (!track || track.ok) && (!fest || A.image(fest.file).ok));
            screen(g0); g0.globalAlpha = 1; g0.globalCompositeOperation = 'source-over'; g0.fillStyle = '#5a5cf0'; g0.fillRect(0, 0, W, H);
            screen(g2); g2.clearRect(0, 0, W, H);
            if (floor.ok) {
                const p = g0.createPattern(floor.img, 'repeat'), s = z / A.m.scale * dpr;
                if (p && p.setTransform && window.DOMMatrix) { p.setTransform(new DOMMatrix([s, 0, 0, s, dpr * (ox - CW / 2 * z), dpr * (oy - CH / 2 * z)])); g0.setTransform(1, 0, 0, 1, 0, 0); g0.fillStyle = p; g0.fillRect(0, 0, bg.width, bg.height); }
            }
            const gr = pl.grids.find(x => x.cols === grid.cols && x.rows === grid.rows) || pl.grids[0];
            world(g0);
            if (track && track.ok) for (let r = Math.floor((oy - H) / z / CH) - 1; r * CH < oy / z + CH; r++) g0.drawImage(track.img, CW * .5, -r * CH - CH / 2, CW, CH);
            if (back.ok) gr.items.forEach(i => { if (i.img === 'back') A.draw(g0, back.img, pl.back.frame, i.x, i.y); });
            const tint = (pl.stateTint && pl.stateTint[state]) || (pl.tint && pl.tint[phase]), boats = pl.fx && pl.fx.frames['boat-0'];
            if (tint) { screen(g0); g0.globalAlpha = tint.a; g0.globalCompositeOperation = tint.b; g0.fillStyle = tint.c; g0.fillRect(0, 0, W, H); g0.globalAlpha = 1; g0.globalCompositeOperation = 'source-over'; world(g0); }
            // กลางคืน: หรี่พื้นให้นิ่ง แล้วเปิดไฟอุ่นใต้แผงที่ขายอยู่ แผงกับคนจึงเด่นกว่าพื้น
            screen(g0); g0.globalCompositeOperation = 'multiply'; g0.fillStyle = arrange ? '#a9a6f0' : '#7f7bd6'; g0.fillRect(0, 0, W, H); g0.globalCompositeOperation = 'source-over'; world(g0);
            if (!props.ok) return;
            const used = {}; C.placedIds(S).forEach(id => { used[cellOf(id)] = id; });
            if (!arrange) { g0.globalCompositeOperation = 'screen'; Object.keys(used).forEach(k => { const x = cx(Number(k)), y = cy(Number(k)) + 14, gl = g0.createRadialGradient(x, y, 8, x, y, 98); gl.addColorStop(0, 'rgba(255,170,90,.75)'); gl.addColorStop(.5, 'rgba(255,90,150,.3)'); gl.addColorStop(1, 'rgba(255,60,160,0)'); g0.fillStyle = gl; g0.fillRect(x - 98, y - 98, 196, 196); }); g0.globalCompositeOperation = 'source-over'; }
            for (let r = 0; r < grid.rows; r++) for (let c = 0; c < grid.cols; c++) {
                const cell = r * D.COLS + c, m = marks.find(x => x.cell === cell), x = c * CW, y = -r * CH;
                let pad = m && m.mood === 'stop' ? 'pad-bad' : m && m.mark ? 'pad-mark' : 'pad-plain';
                if (arrange) { const d = arrange.delta[cell]; if (arrange.over === cell) pad = 'pad-select'; else if (d !== undefined && arrange.id) pad = d > .002 ? 'pad-good' : d < -.002 ? 'pad-bad' : 'pad-plain'; else if (arrange.focus && used[cell] === arrange.focus) pad = 'pad-select'; }
                else if ((selected && used[cell] === selected) || pickCell === cell) pad = 'pad-select';
                if (state === 'train' && c === 1 && !arrange) continue; // รถไฟผ่าน: เห็นรางกับแผงที่พับหลบ
                if (boats && (pad === 'pad-plain' || pad === 'pad-mark')) continue; // ตลาดน้ำ: เรือแทนแท่น
                g0.globalAlpha = pad !== 'pad-plain' ? 1 : arrange ? .8 : .26;
                A.draw(g0, props.img, pf(pad), x, y);
                g0.globalAlpha = 1;
            }
            screen(g2); const sky = g2.createLinearGradient(0, 0, 0, inset.t + 40); sky.addColorStop(0, 'rgba(20,17,80,.72)'); sky.addColorStop(1, 'rgba(20,17,80,0)'); g2.fillStyle = sky; g2.fillRect(0, 0, W, inset.t + 40);
            world(g2);
            gr.items.forEach(i => { if (i.img.indexOf('swag') !== 0) return; const f = i.img === 'swag' && fest && fest.frames.swag && A.image(fest.file); if (f) { if (f.ok) A.draw(g2, f.img, fest.frames.swag, i.x, i.y); } else A.draw(g2, props.img, pf(i.img), i.x, i.y); });
        }
        const cellOf = id => (arrange && arrange.map[id] !== undefined ? arrange.map[id] : S.stalls[id].cell);

        // ---------- แผง ----------
        function lookOf(id) {
            const lv = S.stalls[id].lv, tier = C.tierOf(lv), has = A.has('stalls', id), base = has ? id : standIn(id);
            let o = looks[id];
            if (!o) o = looks[id] = { tier, pop: -9, shown: -1 };
            const art = A.stall(base, tier), im = art && A.image(art.file);
            if (im && im.ok && o.shown !== tier) { if (o.shown >= 0 && tier > o.shown) celebrate(id, tier); o.shown = tier; o.art = art; o.img = im.img; }
            else if (im && im.ok) { o.art = art; o.img = im.img; }
            o.soon = !has;
            return o;
        }
        const STAND = { food: 'roti', drink: 'smoothie', fashion: 'bag', games: 'claw', service: 'photobooth' };
        const standIn = id => STAND[D.STALLS[id].cat];
        function celebrate(id) {
            const o = looks[id]; o.pop = clock();
            const cell = cellOf(id); if (cell < 0) return;
            burst(cx(cell), cy(cell) - 50, 'smoke', 5); burst(cx(cell), cy(cell) - 70, 'confetti', 18); burst(cx(cell), cy(cell) - 60, 'star', 4);
            if (hooks.onTier) hooks.onTier(id);
        }
        const clock = () => (performance.now() - t0) / 1000;
        function burst(x, y, kind, n) { for (let i = 0; i < n && bits.length < 90; i++) bits.push({ kind, x: x + rnd(-24, 24), y: y + rnd(-14, 14), vx: rnd(-70, 70), vy: rnd(-150, -40), f: Math.floor(rnd(0, 6)), at: clock(), life: kind === 'smoke' ? .7 : rnd(.9, 1.5), r: rnd(-3, 3) }); }
        function bump(id) { if (looks[id]) looks[id].pop = clock(); const c = S && S.stalls[id] ? cellOf(id) : -1; if (c >= 0) burst(cx(c), cy(c) - 60, 'spark', 2); }

        // ---------- คน ----------
        const sideStall = cell => { const id = C.placedIds(S).find(x => cellOf(x) === cell); return Boolean(id && A.m.stalls[id] && A.m.stalls[id].side && A.m.customers.queueSide); };
        const slotsOf = cell => (sideStall(cell) ? A.m.customers.queueSide : cell < D.COLS ? A.m.customers.queueRow0 : A.m.customers.queue), laneOf = cell => cy(cell) + (cell < D.COLS ? A.m.customers.laneRow0 : A.m.customers.lane);
        const sideX = left => (left ? A.m.customers.side.left : (grid.cols - 1) * CW + A.m.customers.side.right);
        function types() {
            const list = wantPeople.filter(id => A.image(A.customer(id).file).ok);
            return list.length ? list : [];
        }
        function newAgent(x, y) {
            const list = types(); if (!list.length) return null;
            const id = list[Math.floor(Math.random() * list.length)], def = A.customer(id);
            const a = { def, m: def.members[Math.floor(Math.random() * def.members.length)], x, y, path: [], anim: 'side', flip: false, born: clock(), seed: Math.random() * 9, v: rnd(.9, 1.25) * A.m.customers.speed * 1.25, alpha: 1, stall: null, state: 'walk' };
            agents.push(a); return a;
        }
        function slotPos(id, i) { const cell = cellOf(id), s = slotsOf(cell)[i] || [0, 50]; return [cx(cell) + s[0], cy(cell) + s[1]]; }
        function join(id, instant) {
            const q = queues[id] = queues[id] || [], slots = slotsOf(cellOf(id)); if (q.length >= slots.length) return;
            const left = Math.random() < .5, lane = laneOf(cellOf(id)), fromGate = Math.random() < .45, x0 = sideX(left) + (left ? -6 : 6), a = newAgent(x0, fromGate ? 100 : lane); if (!a) return;
            a.stall = id; q.push(a);
            const p = slotPos(id, q.length - 1);
            if (instant) { a.x = p[0]; a.y = p[1]; a.born = -9; a.state = 'wait'; a.anim = 'wait'; a.path = []; return; }
            a.path = (fromGate ? [[x0, lane]] : []).concat([[p[0], lane], p]);
        }
        function target(id) {
            const r = rates && rates.stalls[id]; if (!r || (state === 'train' && cellOf(id) % D.COLS === 1)) return 0;
            const slots = slotsOf(cellOf(id)).length, crowd = QUALITY[quality].people / Math.max(8, C.placedIds(S).length * 3.2);
            return clamp(Math.round((.9 + r.queue * 1.9 + (gold ? 2 : 0)) * Math.min(1.15, crowd)), r.d > 0 ? 1 : 0, slots);
        }
        function leave(a) {
            a.stall = null; a.state = 'walk'; a.anim = 'side';
            const go = Math.random() < .3 ? C.placedIds(S).filter(id => (queues[id] || []).length < target(id)) : [];
            if (go.length) { const id = go[Math.floor(Math.random() * go.length)]; queues[id] = queues[id] || []; a.stall = id; queues[id].push(a); const p = slotPos(id, queues[id].length - 1), lane = laneOf(cellOf(id)), side = sideX(a.x < (grid.cols - 1) * CW / 2); a.path = Math.abs(lane - a.y) < 30 ? [[p[0], lane], p] : [[a.x, a.y + 10], [side, a.y + 10], [side, lane], [p[0], lane], p]; return; }
            const left = a.x < (grid.cols - 1) * CW / 2; a.path = [[a.x, a.y + 8], [sideX(left) + (left ? -20 : 20), a.y + 8]]; a.out = true;
        }
        function refill(now) {
            const ids = C.placedIds(S);
            ids.forEach(id => {
                if (cellOf(id) < 0) return;
                const q = queues[id] = queues[id] || [], want = target(id);
                if (q.length < want && agents.length < QUALITY[quality].people && (q.nextJoin || 0) < now) { join(id, now < 1.2); q.nextJoin = now + rnd(.35, 1.7) / (1 + want * .2); }
                // ขาย: คนหน้าสุดที่ยืนรออยู่จ่ายเงิน จำนวนเงินเท่ารายได้จริงของแผงตั้งแต่ครั้งก่อน
                const r = rates && rates.stalls[id], gap = clamp(4.6 / Math.sqrt(1 + (r ? r.sold : 1)), 1.5, 5) * (gold ? .55 : 1);
                if (!sellAt[id]) sellAt[id] = { last: now, from: now, next: now + rnd(.6, gap) };
                const s = sellAt[id];
                if (now >= s.next) {
                    s.from = now; s.next = now + gap * rnd(.75, 1.25);
                    const a = q.find(x => x.state === 'wait');
                    if (a && r && r.inc > 0) {
                        q.splice(q.indexOf(a), 1); a.state = 'happy'; a.anim = 'happy'; a.until = now + .9; a.path = [];
                        if (roomFor(a.x, a.y - 62)) { pop(a.x, a.y - 62, r.inc * Math.min(40, now - s.last), 'sale'); s.last = now; if (hooks.sold && !arrange) hooks.sold(sx(a.x), sy(a.y - 40)); }
                        q.forEach((b, i) => { if (b.state === 'wait') { b.path = [slotPos(id, i)]; b.state = 'walk'; } else if (b.path.length) { const p = slotPos(id, i); b.path[b.path.length - 1] = p; if (b.path.length > 1) b.path[b.path.length - 2][0] = p[0]; } });
                    } else if (s.last < now - 45) s.last = now - 30;
                }
            });
            if (walkers < Math.min(4, ids.length ? 2 : 4) && Math.random() < .03) { const row = Math.floor(rnd(0, grid.rows)), left = Math.random() < .5, a = newAgent(sideX(left) + (left ? -20 : 20), -row * CH + (row ? 48 : 76)); if (a) { a.walker = true; a.out = true; a.path = [[sideX(!left) + (left ? 20 : -20), a.y]]; walkers++; } }
        }
        function moveAgents(dt, now) {
            for (let i = agents.length - 1; i >= 0; i--) {
                const a = agents[i];
                if (a.state === 'happy') { if (now > a.until) leave(a); continue; }
                const p = a.path[0];
                if (p) {
                    const dx = p[0] - a.x, dy = p[1] - a.y, d = Math.hypot(dx, dy), step = a.v * dt * (a.rush ? 3 : 1);
                    if (d <= step) { a.x = p[0]; a.y = p[1]; a.path.shift(); } else { a.x += dx / d * step; a.y += dy / d * step; }
                    if (d > 3) { const flat = Math.abs(dx) >= Math.abs(dy); a.anim = flat ? 'side' : dy < 0 ? 'up' : 'down'; if (flat) a.flip = dx < 0; }
                } else if (a.out) { a.alpha -= dt * 2; if (a.alpha <= 0) { if (a.walker) walkers--; agents.splice(i, 1); } } else if (a.stall && a.state !== 'wait') { a.state = 'wait'; a.anim = 'wait'; a.flip = false; a.rush = false; }
                if (a.out && a.path.length === 1 && Math.abs(a.x - a.path[0][0]) < 22) a.alpha = Math.min(a.alpha, Math.abs(a.x - a.path[0][0]) / 22 + .05);
            }
        }
        /** แผงย้ายช่อง: คนต่อคิวเดินตาม · แผงหาย: คนแยกย้าย */
        function regroup() {
            Object.keys(queues).forEach(id => {
                const q = queues[id];
                if (!S.stalls[id] || S.stalls[id].cell < 0) { q.forEach(leave); delete queues[id]; delete sellAt[id]; return; }
                if (state === 'train' && cellOf(id) % D.COLS === 1) { q.forEach(leave); queues[id] = []; return; }
                q.forEach((a, i) => { a.path = [slotPos(id, i)]; a.state = 'walk'; a.rush = true; });
            });
        }

        // ---------- เงินเด้ง ----------
        /** มีที่ว่างให้เงินเด้งไหม: ไม่เกินสามก้อนพร้อมกันและไม่ทับกัน ก้อนที่รอจะรวมยอดไปเด้งรอบหน้า */
        function roomFor(x, y) { const n = clock(), live = pops.filter(p => p.kind === 'sale' && n - p.at < 1.15); return live.length < 3 && pops.every(p => Math.abs(p.x - x) * z > 92 || Math.abs(p.y - y) * z > 46); }
        function pop(x, y, amount, kind, text) {
            if (pops.length > 5) pops.shift();
            pops.push({ x, y, at: clock(), kind, text: text || '+' + N.format(N.of(Math.max(1, amount))) });
        }
        /** เรียกแขก: เหรียญเด้งจากแผงที่มีคิว */
        function shout(cash) {
            const ids = C.placedIds(S); if (!ids.length) return;
            const id = ids[Math.floor(Math.random() * ids.length)], c = cellOf(id), x = cx(c) + rnd(-22, 22), y = cy(c) + 10;
            pop(x, y - 50, 0, 'tap', '+' + N.format(cash)); for (let i = 0; i < 3 && bits.length < 90; i++) bits.push({ kind: 'coin', x, y: y - 20, vx: rnd(-60, 60), vy: rnd(-210, -130), f: i * 2, at: clock(), life: .8, r: 0 });
            (queues[id] || []).forEach(a => { if (a.state === 'wait') a.hop = clock() + Math.random() * .15; });
        }
        function rain(cash) { C.placedIds(S).forEach(id => { const c = cellOf(id); burst(cx(c), cy(c) - 30, 'coin', 4); }); void cash; }

        // ---------- วาดหนึ่งเฟรม ----------
        function pill(c, x, y, text, o) {
            c.font = `600 ${o.size || 13}px ${FONT}`; const w = c.measureText(text).width + (o.pad || 8) * 2 + (o.icon ? o.size + 8 : 0), h = (o.size || 13) + 9, l = x - w / 2, t = y - h / 2;
            c.save(); c.shadowColor = 'rgba(20,24,90,.35)'; c.shadowBlur = 6 * dpr; c.shadowOffsetY = 2 * dpr; c.fillStyle = o.bg || '#fff'; round(c, l, t, w, h, h / 2); c.fill(); c.restore();
            if (o.part !== undefined) { c.save(); round(c, l, t, w, h, h / 2); c.clip(); c.fillStyle = o.fill; c.fillRect(l, t, w * clamp(o.part, 0, 1), h); c.restore(); }
            let tx = l + (o.pad || 8);
            if (o.icon && A.image(A.m.icons.file).ok) { const f = A.m.icons.frames[o.icon], s = (o.size + 5) / Math.max(f[2], f[3]); c.drawImage(A.image(A.m.icons.file).img, f[0], f[1], f[2], f[3], tx - 2, y - f[3] * s / 2, f[2] * s, f[3] * s); tx += o.size + 6; }
            c.fillStyle = o.color || '#1b2150'; c.textBaseline = 'middle'; c.textAlign = 'left'; c.fillText(text, tx, y + 1); return w;
        }
        function round(c, x, y, w, h, r) { c.beginPath(); c.moveTo(x + r, y); c.arcTo(x + w, y, x + w, y + h, r); c.arcTo(x + w, y + h, x, y + h, r); c.arcTo(x, y + h, x, y, r); c.arcTo(x, y, x + w, y, r); c.closePath(); }
        const frameOf = (anim, list, now, seed) => { const a = A.m.anims[anim]; return list[Math.floor((now + seed) * a.fps) % list.length]; };
        function draw(now) {
            const props = sheet(); screen(g1); g1.clearRect(0, 0, W, H); world(g1); drawn = 0;
            const list = [], who = {}, pl = A.place(S.loc), gr = pl.grids.find(x => x.cols === grid.cols && x.rows === grid.rows) || pl.grids[0];
            Object.keys(S.staff).forEach(id => { if (S.staff[id].at) who[S.staff[id].at] = id; });
            if (props.ok) gr.items.forEach(i => { if (i.img !== 'back' && i.img.indexOf('swag') !== 0) list.push({ z: i.z === undefined ? i.y : i.z, f: () => A.draw(g1, props.img, pf(i.img), i.x, i.y) }); });
            placeParts(list, pl, gr, now);
            C.placedIds(S).forEach(id => {
                const cell = cellOf(id), o = lookOf(id); if (cell < 0) return;
                if (state === 'train' && cell % D.COLS === 1 && folded(list, pl, id, cell)) return;
                const held = arrange && arrange.id === id, x = held ? (arrange.px - ox) / z : cx(cell), y = held ? (arrange.py - oy) / z + 40 : cy(cell) + bob(pl, cell, now);
                const t = now - o.pop, s = t < .45 ? 1 + Math.sin(t / .45 * Math.PI) * .09 : 1, sq = s === 1 ? 0 : s, zed = held ? 8000 : y;
                if (o.img) {
                    list.push({ z: zed + 20, f: () => A.draw(g1, o.img, o.art.back, x, y, false, sq, sq) });
                    if (o.art.front) list.push({ z: zed + 22, f: () => A.draw(g1, o.img, o.art.front, x, y, false, sq, sq) });
                } else if (A.image(A.m.stallIcons.file).ok) { const f = A.m.stallIcons.frames[id] || A.m.stallIcons.frames[standIn(id)], q = 62 / Math.max(f[2], f[3]); list.push({ z: zed + 20, f: () => g1.drawImage(A.image(A.m.stallIcons.file).img, f[0], f[1], f[2], f[3], x - f[2] * q / 2, y - 40 - f[3] * q / 2, f[2] * q, f[3] * q) }); }
                const def = A.worker(who[id], D.STALLS[id].cat), im = A.image(def.file), m = def.members[0];
                const busy = (queues[id] || []).some(a => a.state === 'wait'), anim = t < 1.2 || gold ? 'happy' : busy ? 'work' : 'idle', p = o.art ? o.art.person : [4, -11];
                if (im.ok && (who[id] || !o.art || o.art.front)) list.push({ z: zed + (p[1] > 0 ? p[1] : 21), f: () => { if (p[1] > 0) shade(x + p[0], y + p[1]); A.draw(g1, im.img, frameOf(anim, m[anim], now, cell), x + p[0], y + p[1]); } });
            });
            agents.forEach(a => {
                const im = A.image(a.def.file); if (!im.ok) return;
                const hop = a.hop && now - a.hop < .4 && now > a.hop ? Math.sin((now - a.hop) / .4 * Math.PI) * 9 : 0, al = Math.min(a.alpha, (now - a.born) * 3);
                list.push({ z: a.y, f: () => { if (al < 1) g1.globalAlpha = Math.max(0, al); shade(a.x, a.y); A.draw(g1, im.img, frameOf(a.anim, a.m[a.anim], now, a.seed), a.x, a.y - hop, a.anim === 'side' && a.flip); g1.globalAlpha = 1; } });
            });
            list.sort((a, b) => a.z - b.z); for (let i = 0; i < list.length; i++) list[i].f(); drawn = list.length;
            effects(now); overlay(now);
        }
        // ---------- ของเฉพาะทำเล เทศกาล โปรเจกต์ (ตามกฎใน manifest.places[].rules) ----------
        const bob = (pl, cell, now) => (pl.fx && pl.fx.frames['boat-0'] ? Math.sin(now / 3.2 * 6.283 + cell) * 1.5 : 0);
        function folded(list, pl, id, cell) { const f = pl.fx && pl.fx.frames['folded-' + D.STALLS[id].cat], im = f && A.image(pl.fx.file); if (!im || !im.ok) return false; list.push({ z: cy(cell) + 20, f: () => A.draw(g1, im.img, f, cx(cell), cy(cell)) }); return true; }
        function placeParts(list, pl, gr, now) {
            const mid = (grid.cols - 1) * CW / 2, topY = -(grid.rows - 1) * CH, put = (im, f, x, y, zed, flip) => list.push({ z: zed, f: () => A.draw(g1, im.img, f, x, y, flip) });
            if (fest) { const im = A.image(fest.file), f = fest.frames; if (im.ok) { if (f.arch) put(im, f.arch, mid, 184, 184); if (f.side) { put(im, f.side, -30, 158, 158); put(im, f.side, (grid.cols - 1) * CW + 30, 158, 158); } } }
            if (proj && A.m.projects) { const im = A.image(A.m.projects.file), f = A.m.projects.frames[proj.id]; if (im.ok && f) list.push({ z: 322, f: () => { g1.globalAlpha = proj.done ? 1 : .5; A.draw(g1, im.img, f, mid, 322); g1.globalAlpha = 1; } }); }
            if (!pl.fx) return; const im = A.image(pl.fx.file), F = pl.fx.frames; if (!im.ok) return;
            const step = (n, fps) => (Array.isArray(F[n][0]) ? F[n][Math.floor(now * fps) % F[n].length] : F[n]);
            (gr.extra || []).forEach(i => { if (i.img === 'campfire' && state === 'day') { put(im, F.campfire[0], i.x, i.y, i.z); return; } put(im, step(i.img, 8), i.x + (i.img.indexOf('rowboat') === 0 ? Math.sin(now * .35 + i.x) * 12 : 0), i.y, i.z); });
            if (F['boat-0']) for (let r = 0; r < grid.rows; r++) for (let c = 0; c < grid.cols; c++) { const cell = r * D.COLS + c; put(im, F['boat-' + c % 4], c * CW, -r * CH + bob(pl, cell, now), -4990 + r * -.01); }
            if (F.wave) for (let c = -2; c <= grid.cols + 1; c++) put(im, step('wave', 2), c * CW, topY - 148, -9998);
            if (F['signal-clear']) put(im, F[state === 'train' ? 'signal-train' : 'signal-clear'], 166, 72, 72);
            if (state === 'train' && F['train-nose']) { const span = -topY + 900, y = topY - 420 + ((now - stateAt) * 420) % (span + 1400); ['train-nose', 'train-mid', 'train-mid'].forEach((n, i) => { const ty = y - i * 182; if (ty < span) put(im, F[n], CW, ty, ty + 60); }); }
            if (state === 'landing' && F.plane) { const x = ((now - stateAt) * 200) % ((grid.cols - 1) * CW + 2400) - 500; put(im, F.plane, x, topY - 300, -9997); }
        }
        /** เม็ดฝน: แผ่นเดียวเลื่อนด้วย CSS ไม่วาดทับทั้งจอทุกเฟรม (มือถือรุ่นเล็ก) */
        let rainEl = null;
        function rainfall(im, f) {
            const on = state === 'rain' && f; if (!on) { if (rainEl) { rainEl.remove(); rainEl = null; } return; } if (rainEl) return;
            const tw = CW * .7, th = CH * .7, c = document.createElement('canvas'), g = c.getContext('2d'); c.width = Math.round(tw * 2); c.height = Math.round(th * 2); g.scale(1.4, 1.4); g.translate(CW / 2, CH / 2);
            [-CH, 0, CH].forEach(dy => A.draw(g, im, f, 0, dy)); rainEl = document.createElement('div'); rainEl.className = 'mk-rain'; rainEl.style.cssText = `--th:${th}px;background-size:${tw}px ${th}px;background-image:url(${c.toDataURL()})`; root.appendChild(rainEl);
        }
        /** ฝนกับลมของดาดฟ้า */
        function weather(now) {
            const pl = A.place(S.loc), im = pl.fx && A.image(pl.fx.file); if (rainEl && state !== 'rain') rainfall(); if ((state !== 'rain' && state !== 'wind') || !im || !im.ok) return; const F = pl.fx.frames; if (state === 'rain') rainfall(im.img, F.rain && F.rain[0]); world(g1);
            if (state === 'rain') for (let i = 0; i < 6; i++) { const k = Math.floor(now * 4 + i * .7), q = Math.sin(k * 91.7 + i * 37) * .5 + .5, w = Math.sin(k * 53.3 + i * 11) * .5 + .5; A.draw(g1, im.img, F.splash, q * grid.cols * CW - CW / 2, -w * grid.rows * CH + CH / 2); }
            if (state === 'wind' && F.gust) for (let i = 0; i < 3; i++) { const span = grid.cols * CW + 500; A.draw(g1, im.img, F.gust, (now * 260 + i * span / 3) % span - 250, -((i * 2 + 1) % grid.rows) * CH - 40); }
        }
        function shade(x, y) { const s = A.m.shadow; g1.fillStyle = s.color; g1.beginPath(); g1.ellipse(x, y, s.rx, s.ry, 0, 0, 6.3); g1.fill(); }
        function effects(now) {
            const fx = A.image(A.m.fx.file);
            for (let i = bits.length - 1; i >= 0; i--) {
                const b = bits[i], t = now - b.at; if (t > b.life) { bits.splice(i, 1); continue; } if (!fx.ok) continue;
                const fs = A.m.fx.frames[b.kind], grav = b.kind === 'smoke' ? -30 : 420, x = b.x + b.vx * t * (b.kind === 'smoke' ? .5 : 1), y = b.y + b.vy * t * (b.kind === 'smoke' ? .3 : 1) + grav * t * t / 2;
                g1.globalAlpha = clamp((b.life - t) * 4, 0, 1); A.draw(g1, fx.img, fs[b.kind === 'coin' ? Math.floor(now * 14 + b.f) % fs.length : b.f % fs.length], x, y, false, b.kind === 'coin' ? .5 : b.kind === 'star' ? .55 : 1);
            }
            g1.globalAlpha = 1; screen(g1); g1.textBaseline = 'middle'; g1.lineJoin = 'round';
            for (let i = pops.length - 1; i >= 0; i--) {
                const p = pops[i], t = now - p.at, life = 1.15; if (t > life) { pops.splice(i, 1); continue; }
                const big = p.kind !== 'sale', size = Math.round((big ? 19 : 15) * clamp(.75 + z * .3, .9, 1.15)), w = t < .12 ? .6 + t / .12 * .5 : 1, x = clamp(sx(p.x), 40, W - 40), y = sy(p.y) - t * 26;
                g1.globalAlpha = clamp((life - t) * 4, 0, 1); g1.font = `600 ${Math.round(size * w)}px ${FONT}`; g1.textAlign = 'left';
                const tw = g1.measureText(p.text).width, l = x - tw / 2 + 9; if (fx.ok) { const f = A.m.fx.frames.coin[0], q = size * 1.25 / f[2]; g1.drawImage(fx.img, f[0], f[1], f[2], f[3], l - size * 1.4, y - size * .65, f[2] * q, f[3] * q); }
                g1.lineWidth = 4; g1.strokeStyle = '#b01243'; g1.strokeText(p.text, l, y); g1.fillStyle = '#ffe14a'; g1.fillText(p.text, l, y);
            }
            g1.globalAlpha = 1;
        }
        /** จุดของลูกศรอัปเกรด: มุมบนซ้ายของแผง ไม่ทับกลางช่องที่ใช้เลือกแผง */
        const upSpot = c => ({ x: sx(cx(c)) - Math.max(26, 40 * z), y: sy(cy(c)) - Math.max(20, 30 * z) });
        const upAt = (px, py) => { if (arrange) return null; let hit = null, near = 23; Object.keys(marksOn).forEach(id => { if (marksOn[id] !== 'up' || !S.stalls[id] || cellOf(id) < 0 || tucked(cellOf(id))) return; const p = upSpot(cellOf(id)), d = Math.hypot(px - p.x, py - p.y); if (d < near) { near = d; hit = id; } }); return hit; };
        function overlay(now) {
            weather(now); screen(g1);
            if (gold) { const gr = g1.createLinearGradient(0, 0, 0, H); gr.addColorStop(0, 'rgba(255,196,0,.34)'); gr.addColorStop(.35, 'rgba(255,196,0,0)'); gr.addColorStop(1, 'rgba(255,196,0,.2)'); g1.fillStyle = gr; g1.fillRect(0, 0, W, H); if (Math.random() < .3) { const ids = C.placedIds(S); if (ids.length) { const c = cellOf(ids[Math.floor(Math.random() * ids.length)]); burst(cx(c), cy(c) - 50, 'coin', 1); } } }
            const used = {}; C.placedIds(S).forEach(id => { used[cellOf(id)] = id; });
            if (!arrange && offer && offer.cell >= 0 && !used[offer.cell]) { // แผงต่อไปที่เปิดได้: เห็นบนพื้นจริง พร้อมราคา
                const x = sx(cx(offer.cell)), y = sy(cy(offer.cell)), b = Math.sin(now * 3) * 3, im = A.image(A.m.stallIcons.file), f = A.m.stallIcons.frames[offer.id] || A.m.stallIcons.frames[standIn(offer.id)], s = 54 * Math.max(.75, z) / Math.max(f[2], f[3]);
                if (im.ok) { g1.globalAlpha = offer.ready ? 1 : .62; g1.drawImage(im.img, f[0], f[1], f[2], f[3], x - f[2] * s / 2, y - 22 * z - f[3] * s / 2 + (offer.ready ? b : 0) - 8, f[2] * s, f[3] * s); g1.globalAlpha = 1; }
                pill(g1, x, y + 24 * z, offer.price, { size: 13, icon: 'coin', bg: offer.ready ? '#ef2b45' : '#fff', color: offer.ready ? '#fff' : '#1b2150', part: offer.ready ? undefined : offer.part, fill: '#ffd98a' });
            }
            if (!arrange) C.placedIds(S).forEach(id => { // ทุกแผง: เลเวล + หลอดขายที่วิ่งจนเหรียญเด้ง · ลูกศร = เงินพอไปถึงโฉมใหม่ แตะซื้อได้เลย
                const c = cellOf(id); if (c < 0 || tucked(c)) return;
                const k = clamp(z, .6, 1.1), x = sx(cx(c)), y = sy(cy(c) + 27), on = id === selected, q = sellAt[id], r = rates && rates.stalls[id], part = q && r && r.inc > 0 ? clamp((now - q.from) / Math.max(.2, q.next - q.from), 0, 1) : 0;
                const w = 66 * k, h = 9 * k, l = x - w / 2 + 6 * k, lv = String(S.stalls[id].lv);
                g1.fillStyle = 'rgba(24,20,84,.88)'; round(g1, l - 2, y - h / 2 - 2, w + 4, h + 4, h / 2 + 2); g1.fill();
                if (part > .06) { g1.fillStyle = gold ? '#fff08a' : '#ffc928'; round(g1, l, y - h / 2, Math.max(h, w * part), h, h / 2); g1.fill(); g1.fillStyle = 'rgba(255,255,255,.5)'; g1.fillRect(l + h / 2, y - h / 2 + 1.5 * k, Math.max(0, w * part - h), 1.8 * k); }
                g1.font = `600 ${Math.round(12 * k)}px ${FONT}`; const bw = Math.max(23 * k, g1.measureText(lv).width + 11 * k), bh = 21 * k, bx = l - bw * .55;
                g1.fillStyle = '#fff'; round(g1, bx - 1.5, y - bh / 2 - 1.5, bw + 3, bh + 3, bh / 2 + 1.5); g1.fill(); g1.fillStyle = on ? '#ef2b45' : '#4a45c4'; round(g1, bx, y - bh / 2, bw, bh, bh / 2); g1.fill();
                g1.fillStyle = '#fff'; g1.textAlign = 'center'; g1.textBaseline = 'middle'; g1.fillText(lv, bx + bw / 2, y + 1);
                if (looks[id] && looks[id].soon && z > .55) pill(g1, x, y + 20 * k, D.STALLS[id].name, { size: 11, pad: 6 });
                if (marksOn[id] === 'up') { const p = upSpot(c), by = p.y - Math.abs(Math.sin(now * 3.2)) * 5, R = 15; g1.fillStyle = 'rgba(255,205,50,.35)'; g1.beginPath(); g1.arc(p.x, by, R + 5 + Math.sin(now * 5) * 2, 0, 6.3); g1.fill(); g1.fillStyle = '#fff'; g1.beginPath(); g1.arc(p.x, by, R, 0, 6.3); g1.fill(); g1.fillStyle = '#ef2b45'; g1.beginPath(); g1.arc(p.x, by, R - 2, 0, 6.3); g1.fill(); g1.fillStyle = '#fff'; g1.beginPath(); g1.moveTo(p.x, by - 8); g1.lineTo(p.x + 7.5, by + 1); g1.lineTo(p.x - 7.5, by + 1); g1.closePath(); g1.fill(); g1.fillRect(p.x - 2.7, by, 5.4, 7); }
            });
            if (arrange) links(now, used);
            else if (selected && S.stalls[selected] && cellOf(selected) >= 0 && now - selAt < 5) { g1.globalAlpha = clamp((5 - (now - selAt)) * 2, 0, 1); links(now, used, selected); g1.globalAlpha = 1; } // โชว์เพื่อนบ้านตอนเพิ่งแตะ แล้วจางไป
            if (arrange && arrange.id) Object.keys(arrange.delta).forEach(k => { const c = Number(k), d = arrange.delta[k]; if (c === arrange.from) return; pill(g1, sx(cx(c)), sy(cy(c) + 34), Math.abs(d) < .002 ? '0%' : (d > 0 ? '+' : '−') + Math.round(Math.abs(d) * 1000) / 10 + '%', { size: 12, bg: d > .002 ? '#1769ff' : d < -.002 ? '#d3203a' : '#fff', color: Math.abs(d) < .002 ? '#1b2150' : '#fff' }); });
        }
        /** ป้ายเล็กบนทางเดิน: วงฟ้าเครื่องหมายบวก = ช่วยกัน วงแดงเครื่องหมายลบ = รบกวนกัน */
        function dot(x, y, bad) { g1.fillStyle = '#fff'; g1.beginPath(); g1.arc(x, y, 10, 0, 6.3); g1.fill(); g1.fillStyle = bad ? '#d3203a' : '#1769ff'; g1.beginPath(); g1.arc(x, y, 8.5, 0, 6.3); g1.fill(); g1.fillStyle = '#fff'; g1.fillRect(x - 4.5, y - 1.25, 9, 2.5); if (!bad) g1.fillRect(x - 1.25, y - 4.5, 2.5, 9); }
        /** เพื่อนบ้านที่ส่งผลกัน: เส้นฟ้า = ดี แดง = รบกวน พร้อมไอคอนของกฎ */
        function links(now, used, only) {
            const seen = {};
            Object.keys(S.stalls).forEach(id => {
                if (cellOf(id) < 0 || (arrange && arrange.id === id)) return;
                hitsOf(id).forEach(h => {
                    if (!h.from || (only && id !== only && h.from !== only)) return;
                    const a = cellOf(id), b = cellOf(h.from), key = Math.min(a, b) + '-' + Math.max(a, b); if (b < 0) return;
                    const o = seen[key] = seen[key] || { a, b, good: 0, bad: 0, icon: h.icon }; if (h.good) o.good++; else { o.bad++; o.icon = h.icon; }
                });
            });
            Object.keys(seen).forEach(k => {
                const o = seen[k]; if (tucked(o.a) || tucked(o.b)) return; const x = (sx(cx(o.a)) + sx(cx(o.b))) / 2, side = Math.floor(o.a / D.COLS) === Math.floor(o.b / D.COLS), y = side ? sy(cy(o.a) + 40) : (sy(cy(o.a)) + sy(cy(o.b))) / 2 + 2 * z, bad = o.bad > 0;
                dot(x, y, bad);
            });
            // คู่หูที่ยืนติดกัน: ตราวาดเอง วางกลางทางเดินระหว่างสองแผง
            const ds = A.m.duos, im = ds && A.image(ds.file), at = {}; Object.keys(S.staff).forEach(p => { if (S.staff[p].at) at[p] = S.staff[p].at; });
            if (im && im.ok) C.duosOn(S).forEach(d => { const w = D.DUOS[d].who.map(p => at[p]), f = ds.frames[d]; if (!f || !w[0] || !w[1] || (only && !w.includes(only))) return; const a = cellOf(w[0]), b = cellOf(w[1]); if (a < 0 || b < 0 || tucked(a) || tucked(b)) return; const side = Math.floor(a / D.COLS) === Math.floor(b / D.COLS), q = 34 / Math.max(f[2], f[3]), x = (sx(cx(a)) + sx(cx(b))) / 2, y = side ? sy(cy(a) - 8) : (sy(cy(a)) + sy(cy(b))) / 2; g1.drawImage(im.img, f[0], f[1], f[2], f[3], x - f[2] * q / 2, y - f[3] * q / 2, f[2] * q, f[3] * q); });
            void now; void used;
        }
        let hitKey = '', hitMemo = {};
        function hitsOf(id) {
            const key = Object.keys(S.stalls).map(x => x + cellOf(x) + '.' + S.stalls[x].spec).join('|') + JSON.stringify(Object.keys(S.staff).map(x => S.staff[x].at)) + S.fame.lv;
            if (key !== hitKey) { hitKey = key; hitMemo = {}; }
            if (!hitMemo[id]) { const V = arrange ? Object.assign({}, S, { stalls: Object.keys(S.stalls).reduce((o, x) => { o[x] = Object.assign({}, S.stalls[x], { cell: cellOf(x) }); return o; }, {}) }) : S; hitMemo[id] = C.hitsOf(V, id); }
            return hitMemo[id];
        }

        // ---------- ลูป ----------
        function tick(ts) {
            raf = requestAnimationFrame(tick);
            if (ts - lastFrame < 1000 / fps - 3) return;
            const dt = Math.min(.12, (ts - lastFrame) / 1000 || .03), a = performance.now(), now = clock(); lastFrame = ts;
            if (!S || !A.m) return;
            refill(now); moveAgents(dt, now); if (dirty) drawStatic(); draw(now);
            frames++; cost += performance.now() - a;
            if (frames % 45 === 0) { slow = cost / 45; cost = 0; const q = tune(slow); if (q !== quality) { quality = q; resize(); } }
        }
        function start() { if (running || document.hidden) return; running = true; lastFrame = performance.now(); raf = requestAnimationFrame(tick); }
        function stop() { running = false; cancelAnimationFrame(raf); clearTimeout(idleTimer); idleTimer = 0; }
        document.addEventListener('visibilitychange', () => { if (document.hidden) stop(); else { agents.forEach(a => { a.born -= 1; }); Object.keys(sellAt).forEach(id => { sellAt[id].last = clock(); }); start(); warm(); } });

        // ---------- ภาพที่ต้องใช้ ----------
        function files() {
            const pl = A.place(S.loc), out = [pl.floor.file, pl.back.file]; ['fx', 'track', 'floorLow'].forEach(k => { if (pl[k] && (k !== 'floorLow' || state === 'low')) out.push(pl[k].file); }); if (fest) out.push(fest.file); if (proj) out.push(A.m.projects.file);
            C.placedIds(S).forEach(id => { const base = A.has('stalls', id) ? id : standIn(id), t = C.tierOf(S.stalls[id].lv); out.push(A.stall(base, t).file); if (looks[id] && looks[id].art && looks[id].shown !== t) out.push(looks[id].art.file); const w = Object.keys(S.staff).find(p => S.staff[p].at === id); out.push(A.worker(w, D.STALLS[id].cat).file); });
            return out;
        }
        /** โหลดของที่ฉากใช้ · คืน promise ของชุดแรก */
        function warm() {
            if (!S || !A.m) return Promise.resolve();
            const need = files(), seen = S.cust.length ? S.cust : ['auntie'], crowd = C.crowd(S, S.t), early = ['auntie', 'student', 'couple', 'office', 'fashionista', 'grandpa'];
            const order = [...new Set(crowd.concat(seen, early))], cap = quality > 0 ? 6 : 12; wantPeople = order.slice(0, 6);
            const first = A.m.load.always.concat(need, wantPeople.map(id => A.customer(id).file)).map(f => A.image(f).done);
            const stamp = need.join() + order.slice(0, cap).join();
            if (stamp !== keepStamp) {
                keepStamp = stamp; const rest = order.slice(6, cap);
                clearTimeout(idleTimer); const more = () => { const id = rest.shift(); if (!id) { tidy(); return; } A.image(A.customer(id).file).done.then(() => { wantPeople.push(id); idleTimer = setTimeout(more, 500); }); };
                Promise.all(first).then(() => { idleTimer = setTimeout(more, 1200); });
            }
            return Promise.all(first);
        }
        /** คืนหน่วยความจำของแผงรุ่นเก่า ทำเลเก่า และลูกค้าที่ไม่อยู่ในคืนนี้ */
        function tidy() { const keep = files().concat(wantPeople.map(id => A.customer(id).file), agents.map(a => a.def.file)); if (hooks.keep) keep.push(...hooks.keep()); A.release(keep); }

        // ---------- สภาพจากเกม ----------
        let cellStamp = '', stillStamp = '';
        function set(next, r, t) {
            S = next; rates = r;
            const g = C.grid(S); if (g.cols !== grid.cols || g.rows !== grid.rows) { grid = { cols: g.cols, rows: g.rows }; camera(); }
            const env = C.scene(S, t); phase = env.phase; marks = C.cellEffects(S, t); if (env.state !== state) { state = env.state; stateAt = clock(); stillStamp = ''; hitKey = ''; if (S.loc === 'rail') regroup(); }
            const f2 = (A.m.festivals && A.m.festivals.sets && A.m.festivals.sets[env.festival]) || null, p2 = S.proj.got > 0 && A.has('projects', C.projectOf(S).id) ? { id: C.projectOf(S).id, done: S.proj.got >= STAGES } : null; if (f2 !== fest || Boolean(p2) !== Boolean(proj)) { fest = f2; proj = p2; stillStamp = ''; camera(); warm(); } else proj = p2;
            gold = S.buffs.some(b => b.k === 'gold' && b.until > t);
            const stamp = S.loc + Object.keys(S.stalls).map(id => id + S.stalls[id].cell).join(); if (stamp !== cellStamp) { const first = !cellStamp; cellStamp = stamp; dirty = true; if (!first) regroup(); }
            const still = phase + S.loc + marks.map(m => m.mood[0]).join(''); if (still !== stillStamp) { stillStamp = still; dirty = true; }
        }
        return {
            resize, start, stop, warm, set, where, cellAt, upAt, bump, shout, rain, burst: (cell, k, n) => burst(cx(cell), cy(cell) - 40, k, n), hitsOf,
            inset(v) { inset = v; camera(); }, marks(v) { marksOn = v; }, pan, entrance() { panY = -1e4; camera(); }, zoomAt, get view() { return { z, zoom, over: z > fitZ + .001, maxZoom: Math.max(1, 1.35 / baseZ) }; }, resetView() { zoom = 1; panX = panY = 0; camera(); },
            select(id, cell) { if (id !== selected) selAt = clock(); if (selected === id && pickCell === (cell === undefined ? -1 : cell)) return; selected = id; pickCell = cell === undefined ? -1 : cell; dirty = true; },
            offer(v) { offer = v; }, arrange(v) { arrange = v; hitKey = ''; dirty = true; }, redraw() { dirty = true; }, pace(n) { fps = n; },
            get stats() { return { fps, quality, ms: slow, agents: agents.length, drawn, dpr, z, running }; }, get grid() { return grid; }, get agents() { return agents; }
        };
    }
    void L;
    window.MarketScene = { create, tuner, CW, CH };
})();

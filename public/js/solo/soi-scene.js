/**
 * ศึกปากซอย — วาดสนามรบ: ฉากนิ่ง 1 ครั้ง + ตัวละคร/กระสุน/เอฟเฟกต์ทุกเฟรม
 *
 * พิกัดแบบร่าง (design): ภาพกว้าง 844 · โลก 0..1000 → X0 + x * KX · ถนนอยู่ y 0 หลังคาสูงขึ้นไป ROOF
 * ฉากไม่เปลี่ยนสถานะเกม อ่านอย่างเดียว · จำนวนอนุภาคมีเพดาน · ไม่วาดเมื่อไม่ถูกเรียก frame()
 */
(function () {
    'use strict';
    const C = window.SoiCore, D = window.SoiDefs, A = window.SoiArt;
    const DW = 844, X0 = 48, KX = 0.748, ROOF = 127, KY = ROOF / C.ROOF_Y, SIZE = 0.86, APART = 12; // APART: ดันสองฝ่ายออกจากกันเวลาชนกัน (ภาพเท่านั้น)
    const reduced = window.matchMedia ? window.matchMedia('(prefers-reduced-motion: reduce)') : { matches: false };
    const TAU = Math.PI * 2, clamp = (v, a, b) => v < a ? a : v > b ? b : v;
    const STATUS = { burn: '#ff6a2b', chill: '#7fe0ff', root: '#ffffff', stun: '#ffe14a', fear: '#c58bff', sauce: '#ff9d2e', wet: '#4aa8ff', poison: '#c44dff', mark: '#ff3f6e' };
    const SHOT_COLOR = { coconut: '#37b65a', bigcoconut: '#37b65a', fish: '#37c8ff', bubble: '#7fd8ff', fruit: '#ff3f5a', nut: '#ffb03a', dropping: '#ffffff', venom: '#d04dff', bean: '#a3542e', ember: '#ff8a2b', wisp: '#7fe8ff', beat: '#ffe14a', web: '#e6ecff', spark: '#ffe14a', receipt: '#ffffff', void: '#8a4dff' };

    function blob(color, r, hard) {
        const c = document.createElement('canvas'); c.width = c.height = r * 2; const g = c.getContext('2d'), q = g.createRadialGradient(r, r, 0, r, r, r);
        q.addColorStop(0, color); q.addColorStop(hard || 0.25, color); q.addColorStop(1, color + '00'); g.fillStyle = q; g.fillRect(0, 0, r * 2, r * 2); return c;
    }
    const glowCache = {};
    const glow = color => glowCache[color] || (glowCache[color] = blob(color, 48, 0.1));

    function create(root) {
        const bg = root.querySelector('[data-layer="bg"]'), fx = root.querySelector('[data-layer="fx"]'), front = root.querySelector('[data-layer="front"]'), wrap = root.querySelector('[data-layer="wrap"]');
        const c = fx.getContext('2d'), b = bg.getContext('2d'), fr = front.getContext('2d');
        const shadow = blob('#0a0a30', 32, 0.2);
        let laneMark = -1, laneHot = false, W = 0, H = 0, dpr = 1, q = 1, k = 1, top = 0, g = null, now = 0, real = 0, shakeT = 0, shakeP = 0, flashT = 0, aimShot = null, hidden = false, size = SIZE;
        let views = new Map(), parts = [], nums = [], corpses = [], rings = [], fireT = -9, cartHit = -9, gateHit = -9, gateRoar = -9, trainT = -9, zapT = -9, trainX = 0, teleLast = {};
        const p = {}, list = [];

        // ---------- ขนาดและฉาก ----------
        const px = x => (X0 + x * KX) * k, ly = lane => H - (DW_GROUND() + (lane ? ROOF : 0)) * k, sy = y => H - (DW_GROUND() + y * KY) * k;
        let groundPad = 34; function DW_GROUND() { return groundPad; }
        function resize(w, h) {
            W = w || root.clientWidth; H = h || root.clientHeight; if (!W || !H) return;
            dpr = Math.min(window.devicePixelRatio || 1, 2) * q; k = W / DW;
            const dh = H / k; groundPad = dh > 420 ? 60 : dh > 330 ? 42 : 30; size = k < 0.6 ? SIZE * 1.22 : SIZE;
            top = A.scenes.street / A.scenes.w * DW - (dh - groundPad);
            [bg, fx, front].forEach(el => { const cw = Math.round(W * dpr), ch = Math.round(H * dpr); if (el.width !== cw) el.width = cw; if (el.height !== ch) el.height = ch; });
            paint();
        }
        let sceneKey = '';
        function paint() {
            if (!W || !g) return;
            const items = A.scenes.items, set = items[g.stage.bg] || items.market || {}, key = g.stage.bg; sceneKey = key;
            const f = DW / A.scenes.w;
            b.setTransform(dpr, 0, 0, dpr, 0, 0); fr.setTransform(dpr, 0, 0, dpr, 0, 0); fr.clearRect(0, 0, W, H);
            const sky = b.createLinearGradient(0, 0, 0, H * 0.8), S = { market: ['#141a66', '#7a3fb4'], canal: ['#0f1d5e', '#2f78b8'], rooftops: ['#1b1462', '#a03f9c'], railway: ['#0e1850', '#4a5cb8'], mall: ['#191858', '#3d3aa0'] }[key] || ['#141a66', '#7a3fb4'];
            sky.addColorStop(0, S[0]); sky.addColorStop(1, S[1]); b.fillStyle = sky; b.fillRect(0, 0, W, H);
            b.fillStyle = '#4650b4'; const low = (A.scenes.h * f - top) * k; if (low < H) b.fillRect(0, low - 1, W, H - low + 1);
            b.imageSmoothingQuality = fr.imageSmoothingQuality = 'high';
            const order = A.scenes.order.filter(l => set[l]), waits = [];
            order.forEach(l => {
                const im = A.image(set[l].file), r = set[l].rect;
                if (!im.ok) { if (!im.dead) waits.push(im.done); return; }
                (l === 'front' ? fr : b).drawImage(im.img, r[0] * f * k, (r[1] * f - top) * k, r[2] * f * k, r[3] * f * k);
            });
            // ให้ตัวละครเด่นกว่าฉาก: กดฉากหลังลงเล็กน้อย
            b.fillStyle = 'rgba(16,14,64,.05)'; b.fillRect(0, 0, W, H);
            if (waits.length) Promise.all(waits).then(() => { if (g && sceneKey === key) paint(); });
        }
        const IDLE = { units: 'base' };
        function need(game) {
            const out = [['cart', 's0'], ['cannon', 'base'], ['gate', 's0'], ['dishes', 'base'], ['shots', 'base'], ['wall', 'base']];
            game.deck.forEach(d => { out.push([d.id, A.lookOf(d.evo, d.branch)]); if (d.id === 'goat') out.push(['kidgoat', 'base']); if (d.id === 'gecko') out.push(['tail', 'base']); if (d.id === 'oxcart') out.push(['dog', A.lookOf(d.evo, d.branch)]); });
            game.stage.spawns.concat(game.stage.loop ? game.stage.loop.spawns : []).forEach(s => out.push([s.type, D.BOSSES[s.type] ? 'p1' : 'base']));
            if (game.stage.rage !== false) out.push(['brute', 'base']);
            if (game.tw.escort || game.tw.stalls) out.push(['snack', 'base']);
            const seen = {}; return out.filter(x => { const key = x.join(); if (seen[key]) return false; seen[key] = 1; return true; });
        }
        /** โหลดภาพที่ต้องใช้ของด่านนี้ · tell(เสร็จแล้ว, ทั้งหมด) */
        function preload(game, tell) {
            const set = A.scenes.items[game.stage.bg] || A.scenes.items.market || {}, jobs = need(game).map(x => A.load(x[0], x[1])).concat(Object.keys(set).map(l => A.image(set[l].file).done));
            let n = 0; if (tell) tell(0, jobs.length);
            return Promise.all(jobs.map(j => j.then(() => { n++; if (tell) tell(n, jobs.length); })));
        }
        /** ไฟล์ภาพที่ด่านนี้ใช้ (ที่เหลือคืนหน่วยความจำได้) · บอสเก็บทุกช่วง */
        function files(game) {
            const set = A.scenes.items[game.stage.bg] || A.scenes.items.market || {}, out = Object.keys(set).map(l => set[l].file), add = (t, l) => { const e = A.entry(t, l); if (e && e.atlas) out.push(e.atlas); };
            need(game).forEach(x => { if (D.BOSSES[x[0]]) Object.keys(A.sets.bosses[x[0]] || {}).forEach(l => add(x[0], l)); else { add(x[0], x[1]); if (D.UNITS[x[0]] && A.image(A.entry(x[0], x[1]).atlas).dead) add(x[0], 'base'); } });
            ['s1', 's2'].forEach(l => { add('cart', l); add('gate', l); }); return out;
        }
        function close() { g = null; sceneKey = ''; }
        function setGame(game) { g = game; views = new Map(); parts = []; nums = []; corpses = []; rings = []; fireT = cartHit = gateHit = gateRoar = trainT = zapT = -9; aimShot = null; now = 0; teleLast = {}; sceneKey = ''; resize(); }

        // ---------- ตัวละคร ----------
        function view(u) {
            let v = views.get(u.id);
            if (!v) {
                const side = u.side, look = u.boss ? 'p1' : u.side === 0 || u.mirror ? A.lookOf(u.evo || 0, u.branch) : 'base';
                v = { id: u.id, type: u.type, look, off: -(u.dir) * APART, dy: ((u.id * 7) % 5 - 2) * 3.2, born: now, flash: 0, num: null, move: null, moveT: 0, phaseT: -9, left: !D.UNITS[u.type] && A.setOf(u.type) !== 'props', k: 1, x: 0, y: 0, h: 80 };
                if (u.boss) v.dy = -5; if (u.elite) v.k = 1.3; if (u.T.hp && u.side === 0 && u.mimic) v.k = 0.92; if (u.fort) { v.k = 0.52; v.left = true; v.dy = -6; }
                views.set(u.id, v);
            }
            return v;
        }
        const typeOf = u => u.fort ? 'gate' : u.type === 'decoy' ? 'wall' : u.type;
        const loop = (n, rate, shift) => Math.floor(now * rate + (shift || 0)) % n;
        function frame4(u, v, e, alpha) {
            const an = e.anims, idle = an.idle || an[Object.keys(an)[0]], s = u.id * 0.37;
            const at = u.animN ? clamp((u.animT + alpha) / u.animN, 0, 0.999) : 0;
            if (u.boss) {
                if (now - v.phaseT < 1 && an.phase) return an.phase[Math.min(an.phase.length - 1, Math.floor((now - v.phaseT) * an.phase.length))];
                if (u.stagger > 0) { const t = an.stun || an.hit; if (t) return t[loop(t.length, 6)]; }
                if (v.move && an[v.move]) { const m = an[v.move], tl = v.tele; if (tl && g.teles.indexOf(tl) >= 0) return m[Math.min(2, Math.floor((1 - tl.t / tl.n) * 6))]; if (now - v.moveT < 0.45) return m[Math.min(m.length - 1, 3 + Math.floor((now - v.moveT) / 0.2))]; }
            }
            switch (u.anim) {
            case 'walk': case 'dash': case 'fear': case 'climb': { const w = an.walk; if (!w) return idle[loop(idle.length, A.fps.idle, s)]; return w[loop(w.length, u.anim === 'walk' ? clamp(u.speed * 4.4, 7, 15) : 16, s * 2)]; }
            case 'attack': { const w = an.attack; if (!w) break; const wind = u.T.wind || 6, hit = u.proj ? 2 : 3, t = u.animT + alpha; return w[t < wind ? Math.min(hit - 1, Math.floor(t / wind * hit)) : Math.min(w.length - 1, hit + Math.floor((t - wind) / 6 * (w.length - hit)))]; }
            case 'skill': case 'cast': case 'windup': { const w = an.skill || an.attack; if (!w) break; return u.anim === 'windup' ? w[loop(Math.min(2, w.length), 8)] : w[Math.floor(at * w.length)]; }
            case 'curl': { const w = an.curl || an.skill; if (!w) break; return w[w.length - 1]; }
            case 'hit': { const w = an.hit; if (!w) break; return w[loop(w.length, 10)]; }
            case 'stun': { const w = an.stun || an.hit; if (!w) break; return w[Math.min(w.length - 1, 1)]; }
            }
            return idle[loop(idle.length, A.fps.idle, s)];
        }
        function drawUnit(u, alpha) {
            if (u.ride && !u.side) return;
            C.pose(g, u, alpha, p);
            const v = view(u), type = typeOf(u), look = u.boss ? 'p' + (u.phase + 1) : u.type === 'decoy' ? 'base' : v.look, e = A.sprite(type, look) || (u.boss ? A.sprite(type, 'p1') : null);
            const born = clamp((now - v.born) / 0.28, 0, 1), x = px(p.x) + v.off * k, base = sy(0) + v.dy * k, lift = u.air && u.ground <= 0 ? 20 + Math.sin(now * 3.2 + u.id) * 3 : 0;
            const y = sy(p.y - (u.air && u.ground <= 0 ? D.AIR_Y : 0)) + v.dy * k, K = k * size * v.k * (u.boss ? 1.02 : 1) * (born < 1 ? 0.7 + 0.3 * (1 - Math.pow(1 - born, 3)) : 1);
            v.x = x; v.y = y - lift * k; v.h = e && e.anims.idle ? -e.anims.idle[0][5] / e.scale * K : 70 * K; v.w = e && e.anims.idle ? e.anims.idle[0][2] / e.scale * K : 40; v.seen = now;
            if (u.under) { mound(x, y); return; }
            const ghost = u.hide > 0 || (u.side && g.fx.dark && !u.boss && u.lit <= 0);
            if (u.side && g.fx.dark && u.lit > 0 && !u.boss) { c.globalAlpha = 0.42; const r = v.h * 0.8; c.drawImage(glow('#ffb84a'), x - r, y - v.h / 2 - r, r * 2, r * 2); c.globalAlpha = 1; }
            const sw = v.w * 0.92; c.globalAlpha = ghost ? 0.25 : 0.75; c.drawImage(shadow, x - sw / 2, y - sw * 0.11, sw, sw * 0.22); c.globalAlpha = 1;
            if (u.elite) { c.globalAlpha = 0.75; const r = v.h * 0.75; c.drawImage(glow('#ff1f3d'), x - r, y - v.h / 2 - r, r * 2, r * 2); c.globalAlpha = 1; }
            if (u.boss && u.stagger > 0) { c.globalAlpha = 0.5; const r = v.h * 0.7; c.drawImage(glow('#ffe14a'), x - r, y - v.h / 2 - r, r * 2, r * 2); c.globalAlpha = 1; }
            if (!e) { c.fillStyle = u.side ? '#8a4dff' : '#ff8a1f'; c.beginPath(); c.arc(x, y - 18 * K, 16 * K, 0, TAU); c.fill(); bar(u, v); return; }
            const r = frame4(u, v, e, alpha), flip = v.left ? p.face > 0 : p.face < 0, kick = u.hurtT > 0 && !u.boss && !reduced.matches ? -p.face * 1.6 * k : 0, sq = u.anim === 'curl' ? 0.9 : 1;
            const src = u.copy && (u.mirror || u.side) ? A.tinted(e, '#8a1fff') : u.mimic ? A.tinted(e, '#ff3fa0') : e;
            if (ghost) c.globalAlpha = u.side ? 0.34 : 0.45;
            A.draw(c, src, r, x + kick, y - lift * k, K, flip, 1, sq);
            if (u.hurtT > 0 && !ghost) { c.globalCompositeOperation = 'lighter'; c.globalAlpha = 0.5 * u.hurtT / 4; A.draw(c, src, r, x + kick, y - lift * k, K, flip, 1, sq); c.globalCompositeOperation = 'source-over'; }
            c.globalAlpha = 1;
            if (ghost && u.side && g.fx.dark && u.hide <= 0) { const ey = y - lift * k - v.h * 0.64, ex = x + p.face * v.w * 0.12, er = 2.6 * k; c.fillStyle = '#ffe14a'; c.beginPath(); c.arc(ex - 5 * k, ey, er, 0, TAU); c.arc(ex + 5 * k, ey, er, 0, TAU); c.fill(); }
            if (u.boss && u.guard > 0) shield(x, y - v.h * 0.5, Math.max(v.w, v.h) * 0.62, u.guard);
            if (u.fuse > 0 && Math.floor(now * 12) % 2) { c.globalCompositeOperation = 'lighter'; c.globalAlpha = 0.6; A.draw(c, e, r, x, y - lift * k, K, flip); c.globalCompositeOperation = 'source-over'; c.globalAlpha = 1; }
            bar(u, v); status(u, v);
        }
        function mound(x, y) { c.fillStyle = '#2a2470'; c.beginPath(); c.ellipse(x, y - 2 * k, 24 * k, 9 * k, 0, 0, TAU); c.fill(); c.fillStyle = '#5a4fc0'; for (let i = 0; i < 5; i++) { c.beginPath(); c.arc(x + (i - 2) * 9 * k, y - (5 + 4 * Math.abs(Math.sin(now * 9 + i))) * k, 5 * k, 0, TAU); c.fill(); } }
        /** โล่บอสตอนเปลี่ยนช่วง: โดมหกเหลี่ยมใส กะพริบถี่ขึ้นก่อนหมด */
        function shield(x, y, r, left) {
            const a = left < 40 && Math.floor(now * 8) % 2 ? 0.45 : 1; c.globalAlpha = 0.16 * a; c.fillStyle = '#7fb4ff'; c.strokeStyle = '#d6e6ff'; c.lineWidth = 3 * k; c.lineJoin = 'round';
            c.beginPath(); for (let i = 0; i < 6; i++) { const t = i / 6 * TAU + Math.PI / 6; c[i ? 'lineTo' : 'moveTo'](x + Math.cos(t) * r, y + Math.sin(t) * r * 1.06); } c.closePath(); c.fill(); c.globalAlpha = 0.9 * a; c.stroke(); c.globalAlpha = 1;
        }
        function bar(u, v) {
            if (u.boss || u.fort && u.hp >= u.maxHp) return;
            const f = clamp(u.hp / u.maxHp, 0, 1), sh = u.shield > 0 ? clamp(u.shield / u.maxHp, 0.08, 1) : 0;
            if (f >= 0.999 && !sh && !u.escort) return;
            const w = (u.maxHp > 900 ? 44 : 32) * Math.max(k, 0.62), h = 4.5 * Math.max(k, 0.8), x = v.x - w / 2, y = v.y - v.h - 8 * k;
            c.fillStyle = 'rgba(9,12,40,.82)'; c.beginPath(); c.roundRect(x - 1.2, y - 1.2, w + 2.4, h + 2.4, h); c.fill();
            c.fillStyle = u.side ? '#ff3f7a' : '#35c8ff'; if (f > 0.02) { c.beginPath(); c.roundRect(x, y, w * f, h, h / 2); c.fill(); }
            if (sh) { c.fillStyle = '#ffffff'; c.beginPath(); c.roundRect(x, y - h * 0.75, w * Math.min(1, sh), h * 0.6, h / 2); c.fill(); }
        }
        /** หมอกไอน้ำ: ทับตัวละครแบบโปร่ง จางในวินาทีสุดท้าย */
        function clouds() {
            for (let i = 0; i < g.zones.length; i++) {
                const z = g.zones[i]; if (z.kind !== 'steam') continue; const r = z.r * KX * k, y = ly(z.lane) - 26 * k, f = Math.min(1, z.t / 20); c.globalAlpha = 0.34 * f;
                for (let j = 0; j < 5; j++) { const s = r * (0.62 + 0.1 * Math.sin(now * 1.3 + j * 2)), x = px(z.x) + (j - 2) * r * 0.36 + Math.sin(now * 0.8 + j) * 5 * k; c.drawImage(glow('#ffffff'), x - s, y - s * 0.72 - (j % 2) * 10 * k, s * 2, s * 1.3); }
            }
            c.globalAlpha = 1;
        }
        function status(u, v) {
            if (u.blind > 0) { c.globalAlpha = 1; c.fillStyle = '#ffffff'; c.font = `700 ${17 * k}px "Chakra Petch",sans-serif`; c.textAlign = 'center'; c.fillText('?', v.x + Math.sin(now * 4 + u.id) * 4 * k, v.y - v.h - 10 * k); }
            if (u.veil > 0) { c.globalAlpha = 0.65; c.strokeStyle = '#ffffff'; c.lineWidth = 2 * k; c.setLineDash([6 * k, 5 * k]); c.beginPath(); c.ellipse(v.x, v.y - v.h * 0.5, v.w * 0.58, v.h * 0.58, 0, 0, TAU); c.stroke(); c.setLineDash([]); }
            const mid = v.y - v.h * 0.5;
            if (u.burn > 0) for (let i = 0; i < 3; i++) { const t = (now * 2.4 + i * 0.33 + u.id * 0.1) % 1; c.globalAlpha = 1 - t; c.fillStyle = i % 2 ? '#ffd23a' : '#ff6a2b'; c.beginPath(); c.arc(v.x + (i - 1) * v.w * 0.22, v.y - v.h * (0.2 + t * 0.6), (5 - 3.5 * t) * k, 0, TAU); c.fill(); }
            if (u.chill > 0) { c.globalAlpha = 0.85; c.strokeStyle = STATUS.chill; c.lineWidth = 1.8 * k; for (let i = 0; i < 2; i++) { const a = now + i * 2, sx = v.x + (i ? 1 : -1) * v.w * 0.26, s = 5 * k; c.beginPath(); for (let j = 0; j < 3; j++) { const q2 = a + j * TAU / 6; c.moveTo(sx - Math.cos(q2) * s, mid - Math.sin(q2) * s); c.lineTo(sx + Math.cos(q2) * s, mid + Math.sin(q2) * s); } c.stroke(); } }
            if (u.root > 0) { c.globalAlpha = 0.95; c.fillStyle = '#ffffff'; for (let i = -1; i < 2; i++) { c.beginPath(); c.ellipse(v.x + i * v.w * 0.22, v.y - 2 * k, 8 * k, 5 * k, 0, 0, TAU); c.fill(); } }
            if (u.wet > 0 && !g.fx.rain) { c.globalAlpha = 0.9; c.fillStyle = STATUS.wet; for (let i = 0; i < 2; i++) { const t = (now * 1.8 + i * 0.5) % 1; c.beginPath(); c.ellipse(v.x + (i ? 1 : -1) * v.w * 0.24, v.y - v.h * (0.7 - t * 0.6), 2 * k, 3.6 * k, 0, 0, TAU); c.fill(); } }
            if (u.poisonN > 0) { c.globalAlpha = 0.9; c.fillStyle = STATUS.poison; for (let i = 0; i < Math.min(4, u.poisonN); i++) { const t = (now * 1.2 + i * 0.27) % 1; c.beginPath(); c.arc(v.x + (i - 1.5) * v.w * 0.16, v.y - v.h * (0.3 + t * 0.6), (3.6 - 2 * t) * k, 0, TAU); c.fill(); } }
            if (u.stun > 0 || u.stagger > 0) { c.globalAlpha = 1; c.fillStyle = STATUS.stun; for (let i = 0; i < 3; i++) { const a = now * 5 + i * TAU / 3; star(v.x + Math.cos(a) * v.w * 0.3, v.y - v.h * 0.98 + Math.sin(a) * 4 * k, 5 * k); } }
            if (u.fear > 0) { c.globalAlpha = 1; c.fillStyle = STATUS.fear; c.font = `700 ${16 * k}px "Chakra Petch",sans-serif`; c.textAlign = 'center'; c.fillText('!!', v.x, v.y - v.h - 10 * k); }
            if (u.sauce > 0) { c.globalAlpha = 0.9; c.fillStyle = STATUS.sauce; c.beginPath(); c.ellipse(v.x, v.y - v.h * 0.82, v.w * 0.2, 3.5 * k, 0, 0, TAU); c.fill(); }
            if (u.mark > 0) { c.globalAlpha = 1; c.strokeStyle = STATUS.mark; c.lineWidth = 2 * k; c.beginPath(); c.arc(v.x, v.y - v.h - 12 * k, 5 * k, 0, TAU); c.stroke(); }
            if (u.curlT > 0 || (u.side === 0 && g.threadT > 0)) { c.globalAlpha = 0.5; c.strokeStyle = '#ffe9a0'; c.lineWidth = 2.5 * k; c.beginPath(); c.ellipse(v.x, mid, v.w * 0.62, v.h * 0.62, 0, 0, TAU); c.stroke(); }
            c.globalAlpha = 1;
        }
        function star(x, y, r) { c.beginPath(); for (let i = 0; i < 10; i++) { const a = -Math.PI / 2 + i * Math.PI / 5, q2 = i % 2 ? r * 0.45 : r; c.lineTo(x + Math.cos(a) * q2, y + Math.sin(a) * q2); } c.fill(); }

        // ---------- รถเข็น ฐานผี ----------
        function animProp(type, look, name, t) { const e = A.sprite(type, look); if (!e) return null; const l = e.anims[name] || e.anims.idle; return { e, r: l[Math.min(l.length - 1, name === 'idle' ? loop(l.length, 5) : Math.floor(t))] }; }
        function muzzle(angle) { const m = A.cart.mount.s0, a = (angle === undefined ? lastAngle : angle) * Math.PI / 180, K = k * CART_K, X = px(g.cartX), Y = sy(0); return { x: X + (m[0] + Math.cos(a) * A.cart.muzzle) * K, y: Y + (m[1] - Math.sin(a) * A.cart.muzzle) * K }; }
        const CART_K = 0.86, GUN = [60, -42]; let upT = -9, gunT = -9, gunA = 0; let lastAngle = 32;
        function cartDraw() {
            const f = g.cart / g.cartMax, look = f > 0.6 ? 's0' : f > 0.3 ? (A.entry('cart', 's1') && A.sets.props.cart.s1 ? 's1' : 's0') : 's2', X = px(g.cartX), Y = sy(0) - 2 * k, lv = g.wallet || 0, pop = now - upT < 0.45 ? Math.sin((now - upT) / 0.45 * Math.PI) * 0.1 : 0, K = k * CART_K * (1 + lv * 0.014 + pop), shake = now - cartHit < 0.25 && !reduced.matches ? Math.sin(now * 80) * 2 * k : 0;
            const o = animProp('cart', look, now - cartHit < 0.2 ? 'hit' : 'idle', (now - cartHit) * 10); if (!o) return;
            if (lv > 1) { const R = (74 + lv * 8) * K; c.globalAlpha = 0.1 + lv * 0.05; c.drawImage(glow(lv >= 5 ? '#ffc21a' : '#ff4f9a'), X - R, Y - 62 * K - R, R * 2, R * 2); c.globalAlpha = 1; }
            c.globalAlpha = 0.6; c.drawImage(shadow, X - 78 * K, Y - 12 * K, 156 * K, 28 * K); c.globalAlpha = 1;
            A.draw(c, o.e, o.r, X + shake, Y, K, false);
            const m = A.cart.mount[look] || A.cart.mount.s0, a = (aimShot ? aimShot.angle : lastAngle) * Math.PI / 180, back = aimShot && aimShot.back, gun = animProp('cannon', 'base', now - fireT < 0.3 ? 'fire' : 'idle', (now - fireT) * 10);
            if (gun) { const kick = now - fireT < 0.18 ? -7 * K * (1 - (now - fireT) / 0.18) : 0; c.save(); c.translate(X + m[0] * K * (back ? -1 : 1) + shake, Y + m[1] * K); if (back) c.scale(-1, 1); c.rotate(-a); A.draw(c, gun.e, gun.r, kick, 0, K, false); c.restore(); }
            const side = D.CART[lv] ? D.CART[lv].gun : 0, mini = side && A.entry('cannon', 'base'); // ปืนข้างรถ (ตั้งแต่เลเวล 4)
            if (mini) { const list2 = mini.anims.idle, t = now - gunT, kick = t < 0.12 ? -8 * K * (1 - t / 0.12) : 0; c.save(); c.translate(X + GUN[0] * K + shake, Y + GUN[1] * K); c.rotate(gunA); A.draw(c, mini, list2[0], kick, 0, K * (side > 1 ? 0.72 : 0.6), false); c.restore(); }
            if (lv) { const w = 38 * k, bx = X - 14 * K, by = Y - 7 * k; c.fillStyle = lv >= 5 ? '#ffc21a' : '#e11d33'; c.beginPath(); c.roundRect(bx, by, w, 17 * k, 8 * k); c.fill(); c.fillStyle = lv >= 5 ? '#2a1650' : '#ffffff'; c.font = `700 ${12 * k}px 'Chakra Petch', sans-serif`; c.textAlign = 'center'; c.textBaseline = 'middle'; c.fillText('Lv ' + (lv + 1), bx + w / 2, by + 9 * k); }
            if (f < 0.35) for (let i = 0; i < 3; i++) { const t = (now * 0.7 + i / 3) % 1; c.globalAlpha = 0.5 * (1 - t); c.fillStyle = '#aab2e8'; c.beginPath(); c.arc(X - (20 - i * 18) * K, Y - (110 + t * 46) * K, (7 + t * 9) * K, 0, TAU); c.fill(); } c.globalAlpha = 1;
        }
        function gateDraw() {
            if (g.tw.escort) { goalFlag(); return; }
            const f = g.baseMax ? g.base / g.baseMax : 1, look = f > 0.6 ? 's0' : f > 0.3 ? (A.sets.props.gate && A.sets.props.gate.s1 ? 's1' : 's0') : 's2', X = px(C.FIELD) + 8 * k, Y = sy(0) - 6 * k, K = k * 0.8, shake = now - gateHit < 0.2 && !reduced.matches ? Math.sin(now * 90) * 2.4 * k : 0;
            const o = animProp('gate', look, now - gateRoar < 0.5 ? 'roar' : now - gateHit < 0.2 ? 'hit' : !g.baseOpen && A.entry('gate', 's0') && A.entry('gate', 's0').anims.closed ? 'closed' : 'idle', (now - Math.max(gateRoar, gateHit)) * 8); if (!o) return;
            const pulse = 1 + Math.sin(now * 2.4) * 0.06, R = 74 * k * pulse; c.globalAlpha = 0.4; c.drawImage(glow('#c026ff'), X - R, Y - 78 * k - R, R * 2, R * 2); c.globalAlpha = 1;
            A.draw(c, o.e, o.r, X + shake, Y, K, false);
            if (now - gateHit < 0.12) { c.globalCompositeOperation = 'lighter'; c.globalAlpha = 0.4; A.draw(c, o.e, o.r, X + shake, Y, K, false); c.globalAlpha = 1; c.globalCompositeOperation = 'source-over'; }
            if (!g.baseOpen && !g.tw.survive) { c.globalAlpha = 0.9; c.fillStyle = '#1a1660'; c.beginPath(); c.arc(X, Y - 70 * k, 15 * k, 0, TAU); c.fill(); c.fillStyle = '#ffc21a'; c.fillRect(X - 6 * k, Y - 72 * k, 12 * k, 9 * k); c.strokeStyle = '#ffc21a'; c.lineWidth = 2.4 * k; c.beginPath(); c.arc(X, Y - 72 * k, 4.2 * k, Math.PI, 0); c.stroke(); c.globalAlpha = 1; }
        }
        function goalFlag() { const X = px(C.FIELD - 90), Y = sy(0); c.fillStyle = '#e8ecff'; c.fillRect(X, Y - 92 * k, 4 * k, 92 * k); c.fillStyle = '#e11d33'; c.beginPath(); c.moveTo(X + 4 * k, Y - 92 * k); for (let i = 0; i <= 6; i++) c.lineTo(X + (4 + i * 7) * k, Y - (92 - Math.sin(now * 4 + i) * 3) * k); for (let i = 6; i >= 0; i--) c.lineTo(X + (4 + i * 7) * k, Y - (64 - Math.sin(now * 4 + i) * 3) * k); c.fill(); }

        // ---------- กระสุน ----------
        function shotDraw(kind, x, y, rot, s) {
            const e = A.sprite('shots', 'base'), l = e && e.anims[kind];
            if (l) { c.save(); c.translate(x, y); c.rotate(rot || 0); const r = l[0], K = k * size * s / e.scale; c.drawImage(e.img, r[0], r[1], r[2], r[3], -r[2] * K / 2, -r[3] * K / 2, r[2] * K, r[3] * K); c.restore(); return; }
            const col = SHOT_COLOR[kind] || '#fff', r = (kind === 'bigcoconut' ? 13 : kind === 'coconut' ? 8 : 6) * k * s;
            c.globalAlpha = 0.5; c.drawImage(glow(col), x - r * 2, y - r * 2, r * 4, r * 4); c.globalAlpha = 1;
            c.fillStyle = col;
            if (kind === 'fish') { c.save(); c.translate(x, y); c.rotate(rot || 0); c.beginPath(); c.ellipse(0, 0, r * 1.5, r * 0.8, 0, 0, TAU); c.fill(); c.beginPath(); c.moveTo(-r * 1.2, 0); c.lineTo(-r * 2.3, -r); c.lineTo(-r * 2.3, r); c.fill(); c.restore(); } else { c.beginPath(); c.arc(x, y, r, 0, TAU); c.fill(); }
            c.fillStyle = 'rgba(255,255,255,.75)'; c.beginPath(); c.arc(x - r * 0.35, y - r * 0.35, r * 0.28, 0, TAU); c.fill();
        }
        function projectiles(alpha) {
            for (let i = 0; i < g.projectiles.length; i++) {
                const o = g.projectiles[i]; C.posePro(o, alpha, p); const v = views.get(o.src.id), t = clamp((o.t + alpha) / o.n, 0, 1);
                let x = px(p.x) + (o.src.dir || 1) * -APART * k * (1 - 2 * t), y = sy(p.y);
                if (o.kind === 'tongue') { if (v) { c.strokeStyle = '#ff4f8a'; c.lineWidth = 4 * k; c.lineCap = 'round'; c.beginPath(); c.moveTo(v.x + v.w * 0.3 * (o.side ? -1 : 1), v.y - v.h * 0.62); c.lineTo(x, y); c.stroke(); c.fillStyle = '#ff7fb0'; c.beginPath(); c.arc(x, y, 5 * k, 0, TAU); c.fill(); } continue; }
                const s = o.side ? -1 : 1, spin = o.kind === 'coconut' || o.kind === 'nut' || o.kind === 'bigcoconut' ? now * 9 : 0;
                c.save(); if (s < 0 && !spin) { c.translate(x, y); c.scale(-1, 1); shotDraw(o.kind, 0, 0, 0, 1); } else shotDraw(o.kind, x, y, spin, 1); c.restore();
            }
            for (let i = 0; i < g.shells.length; i++) {
                const s = g.shells[i], x0 = s.px + (s.x - s.px) * alpha, y0 = (s.py === undefined ? s.y : s.py + (s.y - s.py) * alpha), m = s.from || (s.from = muzzle()), far = clamp(Math.abs(x0 - g.cartX) / 190, 0, 1), x = m.x + (px(x0) - m.x) * (far < 1 ? far * (2 - far) : 1), y = far < 1 ? m.y + (sy(y0) - m.y) * far : sy(y0);
                const e = A.sprite('dishes', 'base'), l = e && e.anims[s.dish], col = A.DISH_COLOR[s.dish];
                c.globalAlpha = 0.6; c.drawImage(glow(col), x - 22 * k, y - 22 * k, 44 * k, 44 * k); c.globalAlpha = 1;
                if (parts.length < 150 && !hidden) add(x, y, 0, 0, 0.3, 4, col, 0);
                if (l) { const r = l[0], K = k * 0.72 / e.scale; c.save(); c.translate(x, y); c.rotate(now * 8); c.drawImage(e.img, r[0], r[1], r[2], r[3], -r[2] * K / 2, -r[3] * K / 2, r[2] * K, r[3] * K); c.restore(); } else { c.fillStyle = col; c.beginPath(); c.arc(x, y, 8 * k, 0, TAU); c.fill(); }
            }
        }

        // ---------- พื้น: โซน เตือนท่า ลูกเล่นด่าน ----------
        function strip(x0, x1, lane, f, col, icon) {
            const lanes = lane === 2 ? (g.lanes > 1 ? [0, 1] : [0]) : [lane];
            lanes.forEach(l => {
                const a = px(Math.max(-20, x0)), z = px(Math.min(1020, x1)), y = ly(l), h = 13 * k, blink = 0.55 + 0.25 * Math.sin(now * 14);
                c.fillStyle = col; c.globalAlpha = 0.24 + 0.1 * blink; c.beginPath(); c.roundRect(a, y - h, z - a, h * 2, h); c.fill();
                c.globalAlpha = 0.7; c.save(); c.beginPath(); c.roundRect(a, y - h, z - a, h * 2, h); c.clip(); const mid = (a + z) / 2, w = (z - a) / 2 * f; c.fillRect(mid - w, y - h, w * 2, h * 2); c.restore();
                c.globalAlpha = 1; c.strokeStyle = '#fff'; c.lineWidth = 1.6 * k; c.beginPath(); c.roundRect(a, y - h, z - a, h * 2, h); c.stroke();
                if (icon) { const s = (13 + 2 * Math.sin(now * 14)) * k, cy = y - 46 * k; c.fillStyle = '#e11d33'; c.beginPath(); c.arc(mid, cy, s, 0, TAU); c.fill(); c.fillStyle = '#fff'; c.font = `700 ${19 * k}px "Chakra Petch",sans-serif`; c.textAlign = 'center'; c.textBaseline = 'middle'; c.fillText('!', mid, cy + k); c.textBaseline = 'alphabetic'; }
            });
            c.globalAlpha = 1;
        }
        function ground() {
            for (let i = 0; i < g.zones.length; i++) {
                const z = g.zones[i], x = px(z.x), y = ly(z.lane), r = z.r * KX * k, f = Math.min(1, z.t / 20);
                if (z.kind === 'flare') { c.globalAlpha = 0.34 * f; c.drawImage(glow('#ffd98a'), x - r, y - r * 0.9, r * 2, r * 1.5); }
                else if (z.kind === 'steam') continue; // วาดทับตัวละครใน clouds()
                else if (z.kind === 'fruit') { c.globalAlpha = 1; shotDraw('fruit', x, y - (9 + Math.abs(Math.sin(now * 3)) * 4) * k, 0, 1); }
                else { c.globalAlpha = 0.72 * f; c.fillStyle = z.kind === 'mud' ? '#4a2f8a' : '#1fc3e8'; c.beginPath(); c.ellipse(x, y + 2 * k, Math.max(14 * k, r), 7 * k, 0, 0, TAU); c.fill(); }
            }
            c.globalAlpha = 1;
            if (g.shrine) shrineDraw();
            if (g.train) railDraw();
            if (g.esc) { const x = px(g.esc.x), w = g.esc.r * KX * k, warn = g.esc.warn > 0; c.globalAlpha = warn ? 0.75 : 0.35; c.fillStyle = warn ? '#ffc21a' : '#7f8cff'; for (let l = 0; l < g.lanes; l++) { const y = ly(l); for (let i = -2; i <= 2; i++) { const o = ((now * (warn ? 2 : 0.8) + i * 0.2) % 1) * 12 * k; c.beginPath(); c.moveTo(x + i * w * 0.4 - 8 * k, y + (l ? -6 : 6) * k + (l ? o : -o)); c.lineTo(x + i * w * 0.4, y + (l ? 4 : -4) * k + (l ? o : -o)); c.lineTo(x + i * w * 0.4 + 8 * k, y + (l ? -6 : 6) * k + (l ? o : -o)); c.fill(); } } c.globalAlpha = 1; }
            if (g.wire) strip(g.wire.x0, g.wire.x1, 1, 1 - g.wire.warn / 44, '#ffe14a', true);
            if (g.lock) { const y = ly(g.lock.lane); c.globalAlpha = 0.5; c.fillStyle = '#e11d33'; for (let x = 0; x < W; x += 26 * k) { c.beginPath(); c.moveTo(x, y + 8 * k); c.lineTo(x + 10 * k, y - 10 * k); c.lineTo(x + 18 * k, y - 10 * k); c.lineTo(x + 8 * k, y + 8 * k); c.fill(); } c.globalAlpha = 1; }
            for (let i = 0; i < g.teles.length; i++) { const t = g.teles[i]; if (t.cut) continue; if (t.kind === 'cloak' || t.kind === 'spawn' || t.kind === 'shortchange' || t.kind === 'passengers' || t.kind === 'mannequin' || t.kind === 'army' || t.kind === 'surge') continue; strip(t.x0, t.x1, t.lane, 1 - t.t / t.n, t.kind === 'tidecall' ? '#2f8cff' : '#ff2340', true); }
            for (let i = 0; i < g.B.length; i++) { const u = g.B[i]; if (u.fuse > 0) { const x = px(u.x), r = 105 * KX * k; c.globalAlpha = 0.3; c.fillStyle = '#ff2340'; c.beginPath(); c.ellipse(x, ly(u.lane), r, r * 0.2, 0, 0, TAU); c.fill(); c.globalAlpha = 1; } }
        }
        function shrineDraw() {
            const s = g.shrine, x = px(s.x), y = ly(s.lane), r = s.r * KX * k, col = s.owner === 1 ? '#35c8ff' : s.owner === -1 ? '#ff3f7a' : '#ffffff', f = s.v / 40;
            c.globalAlpha = 0.28; c.fillStyle = col; c.beginPath(); c.ellipse(x, y, r, r * 0.22, 0, 0, TAU); c.fill(); c.globalAlpha = 1; c.strokeStyle = col; c.lineWidth = 2 * k; c.beginPath(); c.ellipse(x, y, r, r * 0.22, 0, 0, TAU); c.stroke();
            if (f) { c.strokeStyle = f > 0 ? '#35c8ff' : '#ff3f7a'; c.lineWidth = 5 * k; c.beginPath(); c.ellipse(x, y, r, r * 0.22, 0, -Math.PI / 2, -Math.PI / 2 + TAU * Math.abs(f)); c.stroke(); }
            const by = y - 10 * k, post = '#e11d33'; c.globalAlpha = 0.6; c.drawImage(glow(col), x - 44 * k, by - 84 * k, 88 * k, 88 * k); c.globalAlpha = 1;
            c.fillStyle = post; c.fillRect(x - 22 * k, by - 42 * k, 5 * k, 42 * k); c.fillRect(x + 17 * k, by - 42 * k, 5 * k, 42 * k); c.fillStyle = '#ffc21a'; c.beginPath(); c.moveTo(x - 34 * k, by - 40 * k); c.lineTo(x, by - 64 * k); c.lineTo(x + 34 * k, by - 40 * k); c.fill(); c.fillStyle = post; c.beginPath(); c.moveTo(x - 24 * k, by - 42 * k); c.lineTo(x, by - 57 * k); c.lineTo(x + 24 * k, by - 42 * k); c.fill();
            c.fillStyle = '#fff3c4'; c.beginPath(); c.arc(x, by - 22 * k, 7 * k, 0, TAU); c.fill();
        }
        function railDraw() {
            const t = g.train, a = px(t.x0), z = px(t.x1), y = ly(0), warn = t.warn > 0;
            c.fillStyle = '#2a2f70'; c.beginPath(); c.moveTo(a + 10 * k, y - 18 * k); c.lineTo(z - 10 * k, y - 18 * k); c.lineTo(z + 6 * k, y + 34 * k); c.lineTo(a - 6 * k, y + 34 * k); c.fill();
            c.strokeStyle = '#a8b8f8'; c.lineWidth = 3 * k; [0.28, 0.72].forEach(f => { c.beginPath(); c.moveTo(a + 10 * k + (z - a - 20 * k) * f, y - 18 * k); c.lineTo(a - 6 * k + (z - a + 12 * k) * f, y + 34 * k); c.stroke(); });
            if (warn) { strip(t.x0, t.x1, 0, 1 - t.warn / 70, '#ff2340', true); }
            [a - 10 * k, z + 10 * k].forEach((x, i) => { c.fillStyle = '#e8ecff'; c.fillRect(x - 1.5 * k, y - 56 * k, 3 * k, 46 * k); c.fillStyle = warn && Math.floor(now * 6 + i) % 2 ? '#ff2340' : '#5a1f4a'; c.beginPath(); c.arc(x, y - 58 * k, 6 * k, 0, TAU); c.fill(); });
        }
        function trainPass() {
            const t = (now - trainT) / 0.95; if (t < 0 || t > 1) return;
            const x = px(trainX), y = ly(0), z = 1.1 + t * 0.5, oy = (-90 + t * 230) * k; // วิ่งจากหลังฉากมาหน้าจอ
            c.globalAlpha = t > 0.8 ? (1 - t) * 5 : 1; const w = 92 * k * z, h = 112 * k * z, by = y + oy;
            c.fillStyle = '#5a2fd0'; c.beginPath(); c.roundRect(x - w / 2, by - h, w, h, 14 * k); c.fill(); c.fillStyle = '#ff2f9a'; c.fillRect(x - w / 2, by - h * 0.36, w, 8 * k); c.fillStyle = '#12123f'; c.beginPath(); c.roundRect(x - w * 0.38, by - h * 0.86, w * 0.76, h * 0.36, 6 * k); c.fill();
            c.drawImage(glow('#fff07a'), x - w * 0.6, by - h * 0.44, w * 0.6, w * 0.6); c.drawImage(glow('#fff07a'), x, by - h * 0.44, w * 0.6, w * 0.6); c.globalAlpha = 1;
        }
        function stalls(alpha) { const e = A.sprite('snack', 'base'); for (let i = 0; i < g.stalls.length; i++) { const s = g.stalls[i], x = px(s.px + (s.x - s.px) * alpha), y = ly(0) - 8 * k; if (e) { c.drawImage(shadow, x - 34 * k, y - 6 * k, 68 * k, 14 * k); const l = e.anims.walk || e.anims.idle; A.draw(c, e, l[loop(l.length, 8)], x, y, k * 0.8, s.dir < 0); } } }
        function weather() {
            const f = g.fx;
            if (f.flood > 0 || f.floodWarn > 0) { const a = f.flood > 0 ? 1 : 0.35, y = ly(0) - (f.flood > 0 ? 22 : 4) * k; c.globalAlpha = 0.5 * a + 0.1; c.fillStyle = f.foul > 0 ? '#7a2fd6' : '#2a7cf0'; c.beginPath(); c.moveTo(0, H); for (let x = 0; x <= W + 12; x += 12) c.lineTo(x, y + Math.sin(x / (26 * k) + now * 3) * 3 * k); c.lineTo(W, H); c.fill(); c.globalAlpha = 0.8 * a; c.strokeStyle = '#bfe6ff'; c.lineWidth = 2 * k; c.beginPath(); for (let x = 0; x <= W + 12; x += 12) c.lineTo(x, y + Math.sin(x / (26 * k) + now * 3) * 3 * k); c.stroke(); c.globalAlpha = 1; }
            if (f.foul > 0) { // น้ำของพญาเลน: ดูดเข้าหาตัวมัน
                const bo = g.B.find(u => u.boss && !u.dead), bx = px(bo ? bo.x : 980), y = ly(0) - 8 * k; c.strokeStyle = '#e3c8ff'; c.lineWidth = 3 * k; c.lineCap = c.lineJoin = 'round';
                for (let i = 0; i < 8; i++) { const t = (now * 0.45 + i / 8) % 1, x = t * bx; c.globalAlpha = 0.75 * Math.sin(t * Math.PI); c.beginPath(); c.moveTo(x - 6 * k, y - 6 * k); c.lineTo(x, y); c.lineTo(x - 6 * k, y + 6 * k); c.stroke(); } c.globalAlpha = 1;
            }
            if (g.wires) cable(g.wires);
            if (f.dark) darkness();
            if (f.rain || g.frogRain > 0) { c.strokeStyle = 'rgba(170,205,255,.5)'; c.lineWidth = 1.3 * k; c.beginPath(); const n = reduced.matches ? 14 : 46; for (let i = 0; i < n; i++) { const x = ((i * 97.3 + now * 60) % (W + 60)) - 20, y = ((i * 53.7 + now * 620 * k) % (H + 30)) - 20; c.moveTo(x, y); c.lineTo(x - 4 * k, y + 15 * k); } c.stroke(); }
            const windV = f.wind || 0; if (windV) { c.strokeStyle = 'rgba(220,230,255,.42)'; c.lineWidth = 2 * k; c.lineCap = 'round'; c.beginPath(); for (let i = 0; i < 7; i++) { const t = ((now * (0.35 + Math.abs(windV) * 0.3) + i / 7) % 1), x = (windV > 0 ? t : 1 - t) * (W + 160) - 80, y = H * (0.18 + (i * 0.37 % 0.5)); c.moveTo(x, y); c.quadraticCurveTo(x + 30 * k, y - 6 * k, x + 58 * k, y); } c.stroke(); }
            if (f.heat && g.lanes > 1) { const y = ly(1), gr = c.createLinearGradient(0, y - 50 * k, 0, y); gr.addColorStop(0, 'rgba(255,90,40,0)'); gr.addColorStop(1, `rgba(255,90,40,${0.3 + 0.1 * Math.sin(now * 3)})`); c.fillStyle = gr; c.fillRect(0, y - 50 * k, W, 54 * k); }
        }
        /** สายไฟบนหลังคา: มีไฟ = เหลืองมีประกาย, หมดไฟ = เทา + แถบชาร์จกลับ · เล็งใส่แล้วสว่าง */
        function cable(w) {
            const a = px(w.x0), z = px(w.x1), y = ly(1) - 62 * k, live = !w.cool, hot = live && aimShot && aimShot.lane === 1 && aimShot.x >= w.x0 - 20 && aimShot.x <= w.x1 + 20, sag = t => y + Math.sin(t * Math.PI) * 12 * k;
            c.lineCap = 'round'; c.strokeStyle = '#2a2f55'; c.lineWidth = 5 * k; c.beginPath(); [a, z].forEach(x => { c.moveTo(x, ly(1)); c.lineTo(x, y - 8 * k); }); c.stroke();
            const line = (t1, col, lw) => { c.strokeStyle = col; c.lineWidth = lw * k; c.beginPath(); for (let i = 0; i <= 16; i++) { const t = i / 16 * t1; c[i ? 'lineTo' : 'moveTo'](a + (z - a) * t, sag(t)); } c.stroke(); };
            if (hot) { c.globalAlpha = 0.3; c.fillStyle = '#ffe14a'; c.fillRect(a, y, z - a, ly(1) - y); c.globalAlpha = 1; line(1, '#ffffff', 7); }
            line(1, live ? '#ffd23a' : '#9aa1c4', 3.5); if (!live) line(1 - w.cool / w.max, '#c9a23a', 3.5);
            else { const t = (now * 0.7) % 1, x = a + (z - a) * t, yy = sag(t), r = 12 * k; c.drawImage(glow('#ffe14a'), x - r, yy - r, r * 2, r * 2); }
        }
        let mask = null, mc = null;
        function darkness() { // แผ่นมืดความละเอียดต่ำ เจาะรูตรงที่มีไฟ
            const s = 0.25, w = Math.ceil(W * s), h = Math.ceil(H * s); if (!mask) { mask = document.createElement('canvas'); mc = mask.getContext('2d'); } if (mask.width !== w || mask.height !== h) { mask.width = w; mask.height = h; }
            mc.globalCompositeOperation = 'source-over'; mc.clearRect(0, 0, w, h); mc.fillStyle = 'rgba(6,5,34,.62)'; mc.fillRect(0, 0, w, h); mc.globalCompositeOperation = 'destination-out';
            const hole = (x, y, r) => mc.drawImage(glow('#ffffff'), (x - r) * s, (y - r) * s, r * 2 * s, r * 2 * s);
            hole(px(g.cartX + 70), ly(0) - 40 * k, 190 * k); if (g.lanes > 1) hole(px(g.cartX + 70), ly(1) - 30 * k, 150 * k); hole(px(1000), ly(0) - 60 * k, 100 * k);
            g.zones.forEach(z => { if (z.kind === 'flare') hole(px(z.x), ly(z.lane) - 30 * k, z.r * 1.3 * k); }); g.units.forEach(u => { if (!u.dead && u.burn > 0) { const v = views.get(u.id); if (v) hole(v.x, v.y - v.h * 0.5, 70 * k); } }); g.shells.forEach(o => hole(px(o.x), sy(o.y), 60 * k));
            c.drawImage(mask, 0, 0, W, H);
        }

        // ---------- เลนที่เลือก ----------
        function laneDraw() {
            if (laneMark < 0 || g.over) return;
            const rear = laneMark === 2, y = ly(rear ? 0 : laneMark) + 3 * k, n = laneHot ? 9 : 3, from = px(g.cartX) + (rear ? -1 : 1) * 72 * k;
            c.lineCap = c.lineJoin = 'round'; c.strokeStyle = '#fff'; c.lineWidth = 3.6 * k;
            for (let i = 0; i < n; i++) { const t = ((now * 1.6 - i / 3) % 1 + 1) % 1, x = from + (rear ? -1 : 1) * i * 17 * k, d = (rear ? -1 : 1) * 5 * k; c.globalAlpha = (laneHot ? 0.5 : 0.28) + 0.5 * (1 - t); c.beginPath(); c.moveTo(x - d, y - 5 * k); c.lineTo(x + d, y); c.lineTo(x - d, y + 5 * k); c.stroke(); }
            c.globalAlpha = 1;
        }

        // ---------- เล็ง ----------
        function aimDraw() {
            if (!aimShot) return;
            const pts = aimShot.pts, r = aimShot.r * KX * k, m = muzzle(aimShot.angle), dir = aimShot.back ? -1 : 1; if (aimShot.back) m.x = px(g.cartX) * 2 - m.x;
            c.fillStyle = '#fff'; const n = pts.length; let last = { x: m.x, y: m.y }, gap = 0;
            for (let i = 0; i < n; i++) { const far = clamp(Math.abs(pts[i].x - g.cartX) / 190, 0, 1), x = m.x + (px(pts[i].x) - m.x) * (far < 1 ? far * (2 - far) : 1), y = far < 1 ? m.y + (sy(pts[i].y) - m.y) * far : sy(pts[i].y); gap += Math.hypot(x - last.x, y - last.y); last = { x, y }; if (gap > 13 * k) { gap = 0; c.globalAlpha = 0.55 + 0.4 * i / n; c.beginPath(); c.arc(x, y, 2.6 * k, 0, TAU); c.fill(); } }
            c.globalAlpha = 1; if (aimShot.lane < 0) return;
            const x = px(aimShot.x), y = ly(aimShot.lane), col = A.DISH_COLOR[g.dish.id];
            c.globalAlpha = 0.35; c.fillStyle = col; c.beginPath(); c.ellipse(x, y, r, r * 0.26, 0, 0, TAU); c.fill(); c.globalAlpha = 1; c.strokeStyle = '#fff'; c.lineWidth = 2.5 * k; c.setLineDash([8 * k, 5 * k]); c.lineDashOffset = -now * 30; c.beginPath(); c.ellipse(x, y, r, r * 0.26, 0, 0, TAU); c.stroke(); c.setLineDash([]);
            void dir;
        }

        // ---------- อนุภาค ตัวเลข ศพ ----------
        function add(x, y, vx, vy, life, r, col, grav) { if (parts.length > 170) parts.shift(); parts.push({ x, y, vx, vy, t: 0, life, r, col, grav: grav === undefined ? 260 : grav }); }
        function burst(x, y, n, col, speed, r) { if (reduced.matches) n = Math.ceil(n / 3); for (let i = 0; i < n; i++) { const a = TAU * i / n + (i * 0.7 % 1), s = speed * (0.55 + (i * 0.37 % 0.5)); add(x, y, Math.cos(a) * s * k, (Math.sin(a) * s - 40) * k, 0.32 + (i % 3) * 0.08, r || 3.5, Array.isArray(col) ? col[i % col.length] : col); } }
        function ring(x, y, r, col, flat, life) { if (rings.length > 24) rings.shift(); rings.push({ x, y, r, col, flat: flat ? 0.28 : 1, t: 0, life: life || 0.4 }); }
        function number(v, n, col, big) {
            const o = v && v.num;
            if (o && o.t < 0.28 && o.col === col) { o.n += n; o.t = Math.min(o.t, 0.12); o.big = o.big || big; return; }
            if (nums.length > 16) nums.shift();
            const e = { x: v.x + ((v.id * 13) % 17 - 8) * k, y: v.y - v.h - 6 * k, n, t: 0, col, big, text: null }; nums.push(e); v.num = e;
        }
        function word(x, y, text, col, big) { if (nums.length > 16) nums.shift(); nums.push({ x, y, n: 0, t: 0, col, big, text, slow: true }); }
        function effects(dt) {
            for (let i = corpses.length - 1; i >= 0; i--) {
                const o = corpses[i]; o.t += dt; const e = A.sprite(o.type, o.look); if (!e || o.t > 0.95) { corpses.splice(i, 1); continue; }
                const l = e.anims.death || e.anims.hit || e.anims.idle, r = l[Math.min(l.length - 1, Math.floor(o.t / 0.12))]; c.globalAlpha = clamp((0.95 - o.t) / 0.4, 0, 1); A.draw(c, o.tint ? A.tinted(e, o.tint) : e, r, o.x, o.y, o.K, o.flip, 1, e.anims.death ? 1 : 1 - o.t * 0.6); c.globalAlpha = 1;
            }
            for (let i = rings.length - 1; i >= 0; i--) { const o = rings[i]; o.t += dt; const f = o.t / o.life; if (f >= 1) { rings.splice(i, 1); continue; } c.globalAlpha = 1 - f; c.strokeStyle = o.col; c.lineWidth = (6 - 4 * f) * k; const r = o.r * (0.3 + 0.7 * (1 - (1 - f) * (1 - f))); c.beginPath(); c.ellipse(o.x, o.y, r, r * o.flat, 0, 0, TAU); c.stroke(); }
            for (let i = parts.length - 1; i >= 0; i--) { const o = parts[i]; o.t += dt; if (o.t >= o.life) { parts.splice(i, 1); continue; } o.vy += o.grav * k * dt; o.x += o.vx * dt; o.y += o.vy * dt; const f = 1 - o.t / o.life; c.globalAlpha = Math.min(1, f * 1.6); c.fillStyle = o.col; c.beginPath(); c.arc(o.x, o.y, o.r * k * (0.4 + 0.6 * f), 0, TAU); c.fill(); }
            c.globalAlpha = 1; c.textAlign = 'center';
            for (let i = nums.length - 1; i >= 0; i--) {
                const o = nums[i]; o.t += dt; const life = o.slow ? 1.1 : 0.75; if (o.t >= life) { nums.splice(i, 1); continue; }
                const f = o.t / life, pop = o.t < 0.1 ? 0.6 + o.t * 5 : 1.1 - Math.min(0.1, (o.t - 0.1)), s = Math.max(o.text ? 15 : o.big ? 22 : 15, 0) * Math.max(k, 0.72) * pop; c.globalAlpha = clamp((1 - f) * 2.4, 0, 1);
                c.font = `700 ${s.toFixed(1)}px "Chakra Petch",sans-serif`; const y = o.y - (o.slow ? 22 : 30) * k * (1 - (1 - f) * (1 - f)), text = o.text || String(Math.round(o.n));
                const hw = c.measureText(text).width / 2 + 4, x = clamp(o.x, hw, W - hw); c.shadowColor = 'rgba(5,6,30,.95)'; c.shadowBlur = 5 * k * dpr; c.shadowOffsetY = 1.5 * dpr; c.fillStyle = o.col; c.fillText(text, x, y); c.shadowBlur = 0; c.shadowOffsetY = 0; c.shadowColor = 'transparent';
            }
            c.globalAlpha = 1;
        }
        function at(e) { const v = views.get(e.id); if (v && now - (v.seen || -9) < 0.4) return v; return { x: px(e.x === undefined ? 500 : e.x), y: ly(e.lane === 1 ? 1 : 0), h: 56 * k, w: 40 * k, id: e.id || 0 }; }

        // ---------- เหตุการณ์จาก engine ----------
        const COMBO_COL = { steam: '#ffffff', flambe: '#ff8a2b', toxic: '#d04dff', crisp: '#ffc21a', freeze: '#7fe0ff', shatter: '#bff0ff', shock: '#ffe14a', panic: '#ff7fd0' };
        function onEvent(e) {
            const v = at(e);
            switch (e.t) {
            case 'hit': {
                if (e.n < 1) break; const ours = e.side === 0, strong = e.strong || e.kind === 'shell' || e.kind === 'slam'; number(v, e.n, ours ? '#ff8aa8' : strong ? '#ffd23a' : '#ffffff', strong && !ours);
                if (e.kind === 'melee' || e.kind === 'shot' || e.kind === 'slam') { const x = v.x + (ours ? 1 : -1) * v.w * 0.26, y = v.y - v.h * 0.5; add(x, y, 0, 0, 0.13, strong ? 17 : 11, '#ffffff', 0); burst(x, y, strong ? 6 : 4, strong ? ['#ffe14a', '#ff8a2b'] : ['#ffffff', '#ffe14a'], 110, 2.8); }
                break; }
            case 'die': {
                const w = views.get(e.id); if (w && w.seen !== undefined && e.kind !== 'fade') { const K = k * size * w.k * (e.boss ? 1.02 : 1); if (corpses.length > 14) corpses.shift(); corpses.push({ type: e.type === 'fort' ? 'gate' : e.type === 'decoy' ? 'wall' : e.type, look: w.look, x: w.x, y: w.y, K, t: 0, flip: w.left ? e.side === 0 : e.side === 1, tint: null }); }
                burst(v.x, v.y - v.h * 0.4, e.boss ? 26 : 7, e.side ? ['#b06bff', '#ff5fd0', '#ffffff'] : ['#ffffff', '#9fd0ff'], e.boss ? 240 : 110, e.boss ? 7 : 4.5); if (e.boss) { shake(0.6, 8); ring(v.x, v.y - v.h / 2, 190 * k, '#ffffff', false, 0.7); }
                views.delete(e.id); break; }
            case 'deploy': { const u = g.units.find(q2 => q2.id === e.id); if (u) { view(u); ring(px(u.x), ly(u.lane), 34 * k, '#ffffff', true, 0.35); burst(px(u.x), ly(u.lane) - 4 * k, 5, '#c9d4ff', 60, 4); } break; }
            case 'money': if (e.n >= 3 && e.x !== undefined) { const w = { x: px(e.x), y: ly(e.lane) - 60 * k }; word(w.x, w.y, '+' + e.n, '#ffd23a', false); } break;
            case 'heal': case 'pickup': number(v, e.n || 0, '#7fe8ff', false); for (let i = 0; i < 4; i++) add(v.x + (i - 1.5) * 9 * k, v.y - v.h * 0.4, 0, -60 * k, 0.5, 3, '#7fe8ff', 0); if (!e.n) v.num && (v.num.t = 9); break;
            case 'combo': word(v.x, v.y - v.h - 14 * k, D.COMBOS[e.kind].title, COMBO_COL[e.kind], true); ring(v.x, v.y - v.h * 0.4, 52 * k, COMBO_COL[e.kind]); burst(v.x, v.y - v.h * 0.5, 9, [COMBO_COL[e.kind], '#ffffff'], 150, 4); break;
            case 'splat': { const x = px(e.x), y = ly(e.lane), r = e.r * KX * k, col = A.DISH_COLOR[e.dish]; ring(x, y, r, col, true, 0.5); ring(x, y - 10 * k, r * 0.7, '#ffffff', false, 0.28); burst(x, y - 10 * k, 14, [col, '#ffffff'], 190, 5); splats.push({ dish: e.dish, x, y, t: 0, K: k * 0.95 * r / (64 * k) }); if (splats.length > 5) splats.shift(); if (e.cannon) shake(0.16, 3); break; }
            case 'burst': ring(px(e.x), ly(e.lane) - 8 * k, e.r * KX * k, SHOT_COLOR[e.kind] || '#fff', false, 0.3); burst(px(e.x), ly(e.lane) - 10 * k, 7, [SHOT_COLOR[e.kind] || '#fff', '#ffffff'], 120, 4); break;
            case 'explode': case 'boom': case 'splash': ring(px(e.x), ly(e.lane) - 10 * k, e.r * KX * k, e.t === 'splash' ? '#4ab0ff' : '#ff8a2b', false, 0.45); burst(px(e.x), ly(e.lane) - 14 * k, 16, e.t === 'splash' ? ['#7fd0ff', '#ffffff'] : ['#ffe14a', '#ff5a1f', '#ffffff'], 230, 7); shake(0.22, 4); break;
            case 'howl': case 'crow': case 'tokay': case 'trumpet': case 'gale': case 'sweep': case 'stomp': case 'bathe': case 'thorns': { const col = { howl: '#ff8a2b', crow: '#ffe14a', tokay: '#c8ff4a', trumpet: '#8fb0ff', gale: '#e6ecff', sweep: '#4a8dff', stomp: '#c9d4ff', bathe: '#4ab0ff', thorns: '#ffc21a' }[e.t]; ring(v.x, v.y - v.h * 0.4, Math.min(200, (e.r || 130)) * KX * k, col, e.t === 'stomp' || e.t === 'sweep', 0.5); if (e.t === 'stomp') shake(0.14, 3); break; }
            case 'shieldBreak': burst(v.x, v.y - v.h * 0.5, 7, ['#ffffff', '#bfe0ff'], 130, 4); break;
            case 'dodge': word(v.x, v.y - v.h, 'หลบ!', '#ffffff'); break;
            case 'block': word(v.x, v.y - v.h, 'กัน!', '#9fd0ff'); break;
            case 'revive': case 'guardian': ring(v.x, v.y - v.h * 0.4, 46 * k, '#ffe14a'); word(v.x, v.y - v.h, e.t === 'revive' ? 'ลุก!' : 'ช่วยไว้!', '#ffe14a', true); break;
            case 'steal': word(v.x, v.y - v.h, '-' + e.n, '#ff5a7a', true); break;
            case 'fire': fireT = now; lastAngle = e.angle; { const m = muzzle(e.angle); burst(m.x, m.y, 6, ['#ffe14a', '#ffffff'], 110, 4); } shake(0.08, 2); break;
            case 'cart': cartHit = now; number({ id: 0, x: px(g.cartX) + 20 * k, y: ly(0), h: 120 * k }, e.n, '#ff6a8a', true); break;
            case 'base': gateHit = now; number(gateNum, e.n, '#ffd23a', false); gateNum.x = px(972); gateNum.y = ly(0); gateNum.h = 96 * k; burst(px(962), ly(0) - 40 * k, 3, ['#c58bff', '#ffffff'], 100, 3); break;
            case 'roar': gateRoar = now; shake(0.4, 7); for (let i = 0; i < 3; i++) ring(px(980), ly(0) - 70 * k, (120 + i * 60) * k, '#ff2f9a', false, 0.5 + i * 0.12); break;
            case 'roarStop': word(px(930), ly(0) - 110 * k, 'หยุดได้!', '#ffe14a', true); break;
            case 'tele': { const w = views.get(e.boss); if (w) { w.move = e.kind; w.tele = g.teles.find(t => t.id === e.id) || null; } break; }
            case 'slam': { const w = g.B.find(u => u.boss), vv = w && views.get(w.id); if (vv) vv.moveT = now; const L = e.lane === 2 ? (g.lanes > 1 ? [0, 1] : [0]) : [e.lane]; L.forEach(l => { for (let i = 0; i < 4; i++) { const x = px(e.x0 + (e.x1 - e.x0) * (i + 0.5) / 4); burst(x, ly(l) - 6 * k, 5, e.kind === 'live' ? ['#ffe14a', '#ffffff'] : ['#b06bff', '#ffffff'], 170, 5); ring(x, ly(l), 46 * k, e.kind === 'live' ? '#ffe14a' : '#ff3f7a', true, 0.4); } }); shake(0.4, 7); break; }
            case 'phase': { const w = views.get(e.id); if (w) { w.phaseT = now; w.look = 'p' + e.n; A.load(w.type, w.look); } ring(v.x, v.y - v.h / 2, 160 * k, '#ff3f7a', false, 0.7); shake(0.5, 7); break; }
            case 'stagger': { word(v.x, v.y - v.h - 12 * k, 'เสียหลัก!', '#ffe14a', true); burst(v.x, v.y - v.h * 0.6, 14, ['#ffe14a', '#ffffff'], 200, 6); shake(0.3, 5); break; }
            case 'train': trainT = now; trainX = e.x; shake(0.8, 4); break;
            case 'blown': if (e.fall) word(v.x, v.y - v.h, 'ตก!', '#d6e6ff', true); burst(v.x, v.y - v.h * 0.4, 5, ['#d6e6ff', '#ffffff'], 130, 3); break;
            case 'brace': ring(v.x, v.y - v.h * 0.45, 26 * k, '#9fd0ff', false, 0.3); break;
            case 'guardEnd': if (e.how === 'break') { word(v.x, v.y - v.h - 14 * k, 'โล่แตก!', '#ffe14a', true); burst(v.x, v.y - v.h * 0.5, 24, ['#d6e6ff', '#7fb4ff', '#ffffff'], 260, 7); ring(v.x, v.y - v.h * 0.5, 120 * k, '#d6e6ff', false, 0.5); shake(0.4, 7); } break;
            case 'wireReady': burst(px((e.x0 + e.x1) / 2), ly(1) - 56 * k, 8, ['#ffe14a', '#ffffff'], 120, 4); break;
            case 'zap': zapT = now; if (e.shot) { flashT = 0.18; shake(0.3, 6); } for (let i = 0; i < 6; i++) burst(px(e.x0 + (e.x1 - e.x0) * (i + 0.5) / 6), ly(1) - 12 * k, 4, ['#ffe14a', '#ffffff'], 130, 4); break;
            case 'swap': burst(px(g.cartX) + 30 * k, ly(0) - 110 * k, 8, [A.DISH_COLOR[e.dish], '#ffffff'], 110, 4); break;
            case 'upgrade': upT = now; word(px(g.cartX) + 10 * k, ly(0) - 150 * k, e.title, '#ffd23a', true); for (let i = 0; i < 2; i++) ring(px(g.cartX), ly(0) - 50 * k, (90 + i * 60) * k, '#ffd23a', false, 0.5 + i * 0.12); burst(px(g.cartX), ly(0) - 70 * k, 16, ['#ffe14a', '#ffffff', '#ff5fb0'], 190, 5); break;
            case 'gun': { const K = k * CART_K, x0 = px(g.cartX) + GUN[0] * K, y0 = sy(0) + GUN[1] * K, x1 = v.x || px(e.x), y1 = v.id ? v.y - v.h * 0.45 : ly(e.lane) - 26 * k; gunT = now; gunA = Math.atan2(y1 - y0, x1 - x0); for (let i = 0; i < (e.n || 1); i++) shots2.push({ x0: x0 + Math.cos(gunA) * 34 * K, y0: y0 + Math.sin(gunA) * 34 * K, x1, y1: y1 + (i ? 9 * k : 0), t: -i * 0.06 }); break; }
            case 'bolt': { const x = v.x; bolts.push({ x, y: v.y, t: 0 }); burst(x, v.y - v.h * 0.3, 6, ['#ffe14a', '#ffffff'], 140, 4); break; }
            case 'ability': if (e.id === 'airhorn' || e.id === 'neon') { for (let i = 0; i < 3; i++) ring(px(g.cartX) + 60 * k, ly(0) - 70 * k, (240 + i * 190) * k, e.id === 'neon' ? '#ff5fd0' : '#ffffff', false, 0.7 + i * 0.12); shake(0.35, 5); if (e.id === 'neon') flashT = 0.25; } else g.A.forEach(u => { const w = views.get(u.id); if (w) ring(w.x, w.y - w.h * 0.4, 40 * k, e.id === 'feast' ? '#7fe8ff' : '#ffe14a'); }); break;
            case 'skillCast': { const col = e.gold ? '#ffd23a' : '#e0ccff', y = v.y - v.h * 0.45; word(v.x, v.y - v.h - 16 * k, e.title, col, true); ring(v.x, v.y, Math.min(e.r, 420) * KX * k, col, true, 0.5); ring(v.x, y, 60 * k, '#ffffff', false, 0.35); burst(v.x, y, e.gold ? 22 : 12, [col, '#ffffff'], e.gold ? 240 : 170, 5); if (e.gold) shake(0.3, 5); break; }
            case 'recall': ring(v.x, v.y - v.h * 0.4, 46 * k, '#7fe8ff'); burst(v.x, v.y - v.h * 0.4, 8, ['#7fe8ff', '#ffffff'], 140, 4); break;
            case 'pounce': case 'slash': case 'gulp': burst(v.x, v.y - v.h * 0.5, 8, ['#ffffff', '#ffe14a'], 190, 4); ring(v.x, v.y - v.h * 0.5, 34 * k, '#ffffff', false, 0.25); break;
            case 'surgeWave': shake(0.35, 6); for (let i = 0; i < 2; i++) ring(px(980), ly(0) - 70 * k, (200 + i * 80) * k, '#ff3f7a', false, 0.6); break;
            case 'stage': views.clear(); corpses = []; if (sceneKey !== g.stage.bg) paint(); break;
            }
        }
        const gateNum = { id: 3, x: 0, y: 0, h: 0, num: null }; let splats = [], bolts = [], shots2 = [];
        function splatDraw(dt) { const e = A.sprite('dishes', 'base'); for (let i = splats.length - 1; i >= 0; i--) { const o = splats[i]; o.t += dt; const l = e && e.anims[o.dish + '-hit'], f = o.t / 0.5; if (f >= 1 || !l) { splats.splice(i, 1); continue; } c.globalAlpha = f > 0.6 ? (1 - f) / 0.4 : 1; A.draw(c, e, l[Math.min(l.length - 1, Math.floor(f * l.length))], o.x, o.y, o.K, false); c.globalAlpha = 1; }
            for (let i = shots2.length - 1; i >= 0; i--) { const o = shots2[i]; o.t += dt; const f = clamp(o.t / 0.16, 0, 1), b = Math.max(0, f - 0.25); if (o.t > 0.18) { shots2.splice(i, 1); burst(o.x1, o.y1, 3, ['#ffe14a', '#ffffff'], 90, 3); continue; } if (o.t < 0) continue; c.strokeStyle = '#ffe14a'; c.lineWidth = 4 * k; c.lineCap = 'round'; c.beginPath(); c.moveTo(o.x0 + (o.x1 - o.x0) * b, o.y0 + (o.y1 - o.y0) * b); c.lineTo(o.x0 + (o.x1 - o.x0) * f, o.y0 + (o.y1 - o.y0) * f); c.stroke(); }
            for (let i = bolts.length - 1; i >= 0; i--) { const o = bolts[i]; o.t += dt; if (o.t > 0.22) { bolts.splice(i, 1); continue; } c.strokeStyle = '#fff7b0'; c.lineWidth = 4 * k; c.beginPath(); c.moveTo(o.x + 14 * k, 0); for (let j = 1; j < 6; j++) c.lineTo(o.x + (j % 2 ? -9 : 9) * k, o.y * j / 6); c.lineTo(o.x, o.y); c.stroke(); } }
        function shake(t, p2) { if (reduced.matches) return; if (p2 >= shakeP || shakeT <= 0) { shakeT = t; shakeP = p2; } }

        /** dt = เวลาภาพ (เร่งตามความเร็วเกม แต่ไม่เกินที่ตาอ่านได้) */
        function frame(alpha, dt, rdt) {
            if (!g || !W) return;
            now += dt; real += rdt;
            c.setTransform(dpr, 0, 0, dpr, 0, 0); c.clearRect(0, 0, W, H); c.imageSmoothingQuality = 'medium';
            ground(); laneDraw(); stalls(alpha);
            list.length = 0; for (let i = 0; i < g.units.length; i++) if (!g.units[i].dead) list.push(g.units[i]);
            list.sort((a, z) => (z.lane - a.lane) || ((a.boss ? -9 : view(a).dy) - (z.boss ? -9 : view(z).dy)) || a.id - z.id);
            let i = 0; for (; i < list.length && list[i].lane === 1; i++) drawUnit(list[i], alpha);
            gateDraw(); cartDraw();
            for (; i < list.length; i++) drawUnit(list[i], alpha);
            clouds(); trainPass(); projectiles(alpha); splatDraw(dt); weather(); effects(dt); aimDraw();
            if (now - zapT < 0.35 && g.tw.wires) { c.strokeStyle = '#fff7b0'; c.lineWidth = 2.5 * k; c.beginPath(); const a = px(g.tw.wires.x0), z = px(g.tw.wires.x1), y = ly(1) - 16 * k; for (let x = a; x < z; x += 12 * k) c.lineTo(x, y + (Math.random() - 0.5) * 24 * k); c.stroke(); }
            if (flashT > 0) { flashT -= rdt; c.globalAlpha = clamp(flashT * 2, 0, 0.5); c.fillStyle = '#ff9ae0'; c.fillRect(0, 0, W, H); c.globalAlpha = 1; }
            if (shakeT > 0) { shakeT -= rdt; const a = shakeP * k * Math.max(0, Math.min(1, shakeT * 4)); wrap.style.transform = shakeT > 0 ? `translate3d(${(Math.sin(real * 71) * a).toFixed(1)}px,${(Math.cos(real * 83) * a * 0.6).toFixed(1)}px,0)` : ''; }
        }
        /** จุดบนฉาก (css px) → ตำแหน่งโลก + เลนที่ใกล้สุด */
        function toWorld(x, y) { const wx = (x / k - X0) / KX, mid = (ly(0) + ly(1)) / 2 - 12 * k; return { x: wx, lane: g && g.lanes > 1 && y < mid ? 1 : 0 }; }
        return { resize, setGame, close, files, preload, frame, onEvent, toWorld, setAim: o => { aimShot = o; if (o) lastAngle = o.angle; }, setLane: (n, hot) => { laneMark = n; laneHot = Boolean(hot); }, setQuality: n => { q = n; resize(); }, px, ly, shake, views: () => views, get k() { return k; }, get count() { return { parts: parts.length, nums: nums.length, views: views.size }; } };
    }
    window.SoiScene = { create };
})();

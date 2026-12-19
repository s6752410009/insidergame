#!/usr/bin/env node
/**
 * Solo "traffic" art, step 2 of 2: draws road tiles, decals, effects and icons, then packs everything into WebP atlases
 * plus atlas.json. Step 1 (build-solo-traffic-art.py) renders vehicles, people, buildings and props with Blender.
 *
 *   nice -n 15 node scripts/build-solo-traffic-art.js --raw DIR --symbols DIR [--preview DIR]
 *
 * --raw      PNG folder written by step 1
 * --symbols  `package/rounded` of @material-symbols/svg-500 (Apache-2.0)
 * --preview  also writes a 390x844 mock scene and labelled contact sheets (built from the packed atlas, so it checks it)
 * Needs playwright (dev dependency) and cwebp on PATH.
 */
const fs = require('node:fs');
const path = require('node:path');
const { execFileSync } = require('node:child_process');
const { chromium } = require('playwright');

const arg = name => { const i = process.argv.indexOf(name); return i > 0 ? process.argv[i + 1] : ''; };
const RAW = arg('--raw');
const SYMBOLS = arg('--symbols');
const PREVIEW = arg('--preview');
const OUT = path.join(__dirname, '..', 'public/assets/games/solo/traffic');

const ICONS = {
    tool: [['#3d9bff', '#1250e0'], { officer: 'front_hand', freeze: 'ac_unit', tow: 'auto_towing', greenwave: 'double_arrow', calm: 'self_improvement' }],
    event: [['#ff8a3d', '#e8271f'], {
        rain: 'rainy', storm: 'thunderstorm', night: 'bedtime', powercut: 'power_off', flood: 'flood', roadworks: 'construction', breakdown: 'car_repair', crowd: 'sports_soccer',
        school: 'school', market: 'storefront', fog: 'foggy', train: 'train', boat: 'directions_boat', parade: 'celebration', ambulance: 'medical_services', police: 'siren', rushhour: 'traffic_jam', pedestrians: 'directions_walk'
    }],
    perk: [['#a768ff', '#5a24d6'], {
        extra_heart: 'heart_plus', shield: 'security', slow_time: 'hourglass_top', fast_cars: 'speed', coins: 'paid', combo: 'local_fire_department', savings: 'savings', patience: 'sentiment_satisfied',
        wide_road: 'add_road', turbo: 'rocket_launch', luck: 'casino', double: 'exposure_plus_2', foresight: 'visibility', quick_light: 'bolt', long_green: 'timer', repair: 'handyman',
        bus_bonus: 'directions_bus', moto_bonus: 'two_wheeler', taxi_bonus: 'local_taxi', music: 'music_note', detour: 'alt_route', trade: 'swap_horiz', risk: 'warning', champion: 'crown', good_tyres: 'tire_repair', safe_junction: 'no_crash'
    }],
    ui: [['#ff5a6e', '#d90f2c'], { heart: 'favorite', star: 'star', clock: 'schedule', lock: 'lock', trophy: 'trophy', signal: 'traffic' }]
};

/* ---------- runs inside Chromium ---------- */
function inPage() {
    const T = 256;
    const C = { pave: '#c2cddf', paveLine: '#aebbd2', kerb: '#eef3fb', road: '#475268', white: '#f4f7fd', yellow: '#ffc928', water: '#2b8cf2', red: '#f0203c' };
    const rng = seed => () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296; };
    const make = (w, h) => { const c = document.createElement('canvas'); c.width = w; c.height = h; return [c, c.getContext('2d')]; };
    // every texture has a 256 px period and is drawn in tile coordinates, so neighbouring tiles always join
    const texture = (seed, count, light, dark, size) => {
        const [c, g] = make(T, T); const r = rng(seed);
        for (let i = 0; i < count; i += 1) {
            const x = r() * T; const y = r() * T; const s = size * (0.5 + r());
            g.fillStyle = r() > 0.5 ? light : dark;
            for (const dx of [-T, 0, T]) for (const dy of [-T, 0, T]) { g.beginPath(); g.arc(x + dx, y + dy, s, 0, 7); g.fill(); }
        }
        return c;
    };
    const asphaltTex = texture(7, 900, 'rgba(255,255,255,.055)', 'rgba(10,18,40,.10)', 1.3);
    const ballastTex = texture(3, 1500, 'rgba(255,255,255,.30)', 'rgba(20,30,60,.28)', 2.6);
    const texFill = (g, tex) => { g.fillStyle = g.createPattern(tex, 'repeat'); g.fill(); };
    const rect = (g, x, y, w, h, col) => { g.fillStyle = col; g.fillRect(x, y, w, h); };
    const line = (g, x1, y1, x2, y2, w, col, dash, off = 0) => { g.save(); g.lineWidth = w; g.strokeStyle = col; g.setLineDash(dash || []); g.lineDashOffset = off; g.beginPath(); g.moveTo(x1, y1); g.lineTo(x2, y2); g.stroke(); g.restore(); };

    const pavement = (g, w, h) => {
        rect(g, 0, 0, w, h, C.pave);
        for (let x = 0; x < w; x += 32) for (let y = 0; y < h; y += 32) if (((x + y) / 32) % 2) rect(g, x, y, 32, 32, 'rgba(255,255,255,.10)');
        for (let x = 0; x <= w; x += 32) rect(g, x - 0.75, 0, 1.5, h, C.paveLine);
        for (let y = 0; y <= h; y += 32) rect(g, 0, y - 0.75, w, 1.5, C.paveLine);
    };
    /** kerb + asphalt for a path; the path must run past the tile edge so no kerb is drawn across a joint */
    const asphalt = (g, shape, col = C.road) => {
        const p0 = new Path2D(); const p = shape(p0) || p0;
        g.save(); g.lineJoin = 'round'; g.strokeStyle = 'rgba(30,44,80,.22)'; g.lineWidth = 20; g.stroke(p); g.strokeStyle = C.kerb; g.lineWidth = 12; g.stroke(p);
        g.fillStyle = col; g.fill(p); g.clip(p); g.beginPath(); g.rect(0, 0, 4096, 4096); texFill(g, asphaltTex);
        g.strokeStyle = 'rgba(16,26,54,.32)'; g.lineWidth = 7; g.stroke(p); g.restore(); // soft gutter shade
    };
    const dashY = (g, x, y1, y2) => line(g, x, y1, x, y2, 5, C.yellow, [32, 32], y1 % 64 ? 16 + (y1 % 64) : 16);
    const dashX = (g, y, x1, x2) => line(g, x1, y, x2, y, 5, C.yellow, [32, 32], x1 % 64 ? 16 + (x1 % 64) : 16);
    const edge = 10;
    const tiles = {};
    const tile = (name, w, h, draw, note) => { const [c, g] = make(w, h); draw(g, w, h); tiles[name] = { c, note }; };

    const ARMS = { s: 0, w: 1, n: 2, e: 3 };
    /** junction of any arms. W = tile size, R = road width. Marks are drawn per arm in a rotated frame where the arm is at the bottom */
    const junction = (arms, W, R, opts = {}) => g => {
        const a = (W - R) / 2; const b = W - a; const f = 30;
        pavement(g, W, W);
        asphalt(g, p => { // one closed outline: rounded kerb where two arms meet, straight kerb where an arm is missing
            const has = k => arms.includes(k); const far = W + 60; let started = false;
            const pts = [['w', 'n', [-60, a], [a, a], [a, -60], -1, -1], ['n', 'e', [b, -60], [b, a], [far, a], 1, -1], ['e', 's', [far, b], [b, b], [b, far], 1, 1], ['s', 'w', [a, far], [a, b], [-60, b], -1, 1]];
            pts.forEach(([k1, k2, from, c, to]) => {
                const go = (x, y) => { if (started) p.lineTo(x, y); else p.moveTo(x, y); started = true; }; if (has(k1)) go(...from); if (has(k1) && has(k2)) { const s1 = Math.sign(from[0] - c[0]); const s2 = Math.sign(from[1] - c[1]); go(c[0] + s1 * f, c[1] + s2 * f); p.quadraticCurveTo(c[0], c[1], c[0] + Math.sign(to[0] - c[0]) * f, c[1] + Math.sign(to[1] - c[1]) * f); } else go(...c); if (has(k2)) go(...to);
            }); p.closePath();
        });
        for (const k of arms) {
            g.save(); g.translate(W / 2, W / 2); g.rotate(ARMS[k] * Math.PI / 2); g.translate(-W / 2, -W / 2);
            const lanes = R / 88; // Thailand drives on the left: traffic entering from the bottom uses the LEFT half
            rect(g, a + edge, W - 26, R / 2 - edge - 2, 10, C.white);
            if (lanes > 2) { line(g, W / 2 - 4, W - 26, W / 2 - 4, W, 4, C.yellow); line(g, W / 2 + 4, W - 26, W / 2 + 4, W, 4, C.yellow); line(g, W / 2 - 88, W - 16, W / 2 - 88, W, 4, C.white); line(g, W / 2 + 88, W - 16, W / 2 + 88, W, 4, C.white); } else line(g, W / 2, W - 26, W / 2, W, 5, C.yellow);
            g.restore();
        }
        if (opts.box) { // yellow keep-clear box
            g.save(); g.beginPath(); g.rect(a + 14, a + 14, R - 28, R - 28); g.clip(); g.globalAlpha = 0.85;
            for (let i = -R; i < R * 2; i += 30) { line(g, a + i, a, a + i + R, b, 3.5, C.yellow); line(g, a + i + R, a, a + i, b, 3.5, C.yellow); }
            g.restore(); g.strokeStyle = C.yellow; g.lineWidth = 5; g.strokeRect(a + 14, a + 14, R - 28, R - 28);
        }
        if (opts.turn) for (const k of arms) { // guide lines for the right-turn phase
            g.save(); g.translate(W / 2, W / 2); g.rotate(ARMS[k] * Math.PI / 2); g.translate(-W / 2, -W / 2); g.strokeStyle = C.white; g.globalAlpha = 0.8; g.lineWidth = 4; g.setLineDash([10, 9]);
            g.beginPath(); g.arc(b, b, W / 2 + 2 - a + 0, Math.PI, Math.PI * 1.5); g.stroke(); g.restore();
        }
    };
    const straight = (g, R = 176, centre = true, col) => {
        const a = (T - R) / 2; pavement(g, T, T); asphalt(g, p => void p.rect(a, -40, R, T + 80), col);
        line(g, a + edge, 0, a + edge, T, 3, 'rgba(244,247,253,.75)'); line(g, T - a - edge, 0, T - a - edge, T, 3, 'rgba(244,247,253,.75)');
        if (centre) dashY(g, T / 2, 0, T);
    };
    const zebra = (g, x, y, w, h) => { const n = Math.round(w / 22); const s = w / n; for (let i = 0; i < n; i += 1) rect(g, x + i * s + s * 0.2, y, s * 0.6, h, C.white); };
    const arrowHead = (g, x, y, r, s) => { g.save(); g.translate(x, y); g.rotate(r); g.beginPath(); g.moveTo(0, -s); g.lineTo(s * 0.82, s * 0.5); g.lineTo(-s * 0.82, s * 0.5); g.closePath(); g.fill(); g.restore(); };
    const arrow = kinds => g => { // 64 x 112, pointing up
        g.fillStyle = C.white; g.strokeStyle = C.white; g.lineWidth = 10; const only = kinds.length === 1;
        for (const k of kinds) {
            if (k === 's') { rect(g, 27, 26, 10, 82, C.white); arrowHead(g, 32, 22, 0, 20); } else { const d = k === 'r' ? 1 : -1; const y = only ? 40 : 60; g.beginPath(); g.moveTo(32, 108); g.lineTo(32, y + 14); g.quadraticCurveTo(32, y, 32 + d * 12, y); g.stroke(); arrowHead(g, 32 + d * 17, y, d * Math.PI / 2, 15); }
        }
    };
    const label = (g, s, x, y, size, sy = 1.5) => { g.save(); g.translate(x, y); g.scale(1, sy); g.fillStyle = C.white; g.font = `800 ${size}px 'Sukhumvit Set','Thonburi',sans-serif`; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(s, 0, 0); g.restore(); };
    const water = (g, w, h, y0 = 0) => {
        const gr = g.createLinearGradient(0, 0, 0, 1); gr.addColorStop(0, C.water); g.fillStyle = C.water; g.fillRect(0, y0, w, h);
        const r = rng(11); g.lineCap = 'round';
        for (let i = 0; i < 22; i += 1) { const x = r() * T; const y = y0 + 12 + (i / 22) * (h - 20); const l = 16 + r() * 34; g.strokeStyle = i % 3 ? 'rgba(255,255,255,.26)' : 'rgba(10,60,170,.28)'; g.lineWidth = 3.5; for (let k = -1; k <= w / T; k += 1) { g.beginPath(); g.moveTo(x + k * T, y); g.quadraticCurveTo(x + k * T + l / 2, y - 6, x + k * T + l, y); g.stroke(); } }
    };
    const river = g => {
        water(g, T, T); rect(g, 0, 0, T, 22, C.pave); rect(g, 0, 234, T, 22, C.pave); rect(g, 0, 18, T, 7, C.kerb); rect(g, 0, 231, T, 7, C.kerb); rect(g, 0, 25, T, 12, 'rgba(8,30,100,.32)');
        for (let x = 0; x <= T; x += 32) { rect(g, x - 0.75, 0, 1.5, 18, C.paveLine); rect(g, x - 0.75, 238, 1.5, 18, C.paveLine); }
    };
    const deck = (g, x, y, w, h, joint) => {
        g.save(); g.shadowColor = 'rgba(8,24,80,.45)'; g.shadowBlur = 10; g.shadowOffsetX = 5; g.shadowOffsetY = 6; rect(g, x - 12, y, w + 24, h, '#dfe7f3'); g.restore();
        g.save(); g.beginPath(); g.rect(x, y, w, h); g.fillStyle = '#54607a'; g.fill(); texFill(g, asphaltTex); g.restore();
        for (const s of [x - 12, x + w + 4]) { rect(g, s, y, 8, h, C.red); for (let k = y + 6; k < y + h - 4; k += 26) rect(g, s, k, 8, 6, '#fff'); }
        if (joint !== undefined) for (let k = x; k < x + w; k += 22) { rect(g, k, joint ? y + h - 9 : y, 11, 9, C.yellow); rect(g, k + 11, joint ? y + h - 9 : y, 11, 9, '#242c3e'); }
    };
    const rails = (g, x1, x2) => { for (const y of [100, 156]) { rect(g, x1, y - 5, x2 - x1, 11, 'rgba(16,26,54,.4)'); rect(g, x1, y - 4, x2 - x1, 8, '#8796b0'); rect(g, x1, y - 3, x2 - x1, 3, '#f1f5fc'); } };
    const ballast = g => { rect(g, 0, 0, T, T, C.pave); pavement(g, T, T); rect(g, 0, 58, T, 140, C.kerb); g.beginPath(); g.rect(0, 64, T, 128); g.fillStyle = '#7482a0'; g.fill(); texFill(g, ballastTex); for (let x = 8; x < T; x += 32) { rect(g, x + 2, 80, 16, 98, 'rgba(16,26,54,.35)'); rect(g, x, 78, 16, 98, '#ccd6e6'); } rails(g, 0, T); };

    /* narrow set: 8 m tile, 2 lanes */
    tile('road_straight', T, T, g => straight(g));
    tile('road_straight_solid', T, T, g => { straight(g, 176, false); line(g, 128, 0, 128, T, 5, C.yellow); });
    tile('road_curve', T, T, g => {
        pavement(g, T, T); asphalt(g, p => { p.moveTo(40, T + 40); p.lineTo(40, T); p.arc(T, T, 216, Math.PI, Math.PI * 1.5); p.lineTo(T + 40, 40); p.lineTo(T + 40, 216); p.lineTo(T, 216); p.arc(T, T, 40, Math.PI * 1.5, Math.PI, true); p.lineTo(216, T + 40); p.closePath(); });
        g.lineWidth = 3; g.strokeStyle = 'rgba(244,247,253,.75)'; for (const r of [206, 50]) { g.beginPath(); g.arc(T, T, r, Math.PI, Math.PI * 1.5); g.stroke(); }
        const q = 128 * Math.PI / 2 / 6; g.lineWidth = 5; g.strokeStyle = C.yellow; g.setLineDash([q, q]); g.lineDashOffset = q / 2; g.beginPath(); g.arc(T, T, 128, Math.PI, Math.PI * 1.5); g.stroke(); g.setLineDash([]);
    }, 'joins bottom and right');
    tile('road_end', T, T, g => { pavement(g, T, T); asphalt(g, p => { p.moveTo(40, T + 40); p.lineTo(40, 128); p.arc(128, 128, 88, Math.PI, 0); p.lineTo(216, T + 40); p.closePath(); }); dashY(g, 128, 128, T); }, 'dead end, opens at bottom');
    tile('junction_4way', T, T, junction(['n', 'e', 's', 'w'], T, 176));
    tile('junction_4way_box', T, T, junction(['n', 'e', 's', 'w'], T, 176, { box: true }));
    tile('junction_turn', T, T, junction(['n', 'e', 's', 'w'], T, 176, { turn: true }), 'right-turn phase junction');
    tile('junction_t', T, T, junction(['w', 'e', 's'], T, 176), 'arms left, right and bottom');
    tile('road_crosswalk', T, T, g => { straight(g, 176, false); zebra(g, 50, 98, 156, 60); rect(g, 50, 178, 76, 10, C.white); rect(g, 130, 68, 76, 10, C.white); line(g, 128, 178, 128, T, 5, C.yellow); line(g, 128, 0, 128, 78, 5, C.yellow); for (const x of [4, 222]) { rect(g, x, 98, 30, 60, '#8fb6ff'); for (let k = 0; k < 5; k += 1) for (let j = 0; j < 3; j += 1) { g.fillStyle = '#e9f1ff'; g.beginPath(); g.arc(x + 5 + j * 10, 104 + k * 12, 2.6, 0, 7); g.fill(); } } });
    tile('road_buslane', T, T, g => { straight(g, 176, false); g.globalAlpha = 0.62; rect(g, 48, 0, 76, T, '#e02445'); g.globalAlpha = 1; line(g, 128, 0, 128, T, 5, C.yellow); line(g, 50, 0, 50, T, 3, C.white); label(g, 'BUS', 86, 128, 34, 1.7); }, 'bus lane = left lane going up');
    tile('road_kerbstop', T, T, g => {
        pavement(g, T, T); asphalt(g, p => { p.moveTo(40, -40); p.lineTo(40, 20); p.lineTo(10, 48); p.lineTo(10, 208); p.lineTo(40, 236); p.lineTo(40, T + 40); p.lineTo(216, T + 40); p.lineTo(216, -40); p.closePath(); });
        line(g, 206, 0, 206, T, 3, 'rgba(244,247,253,.75)'); dashY(g, 128, 0, T); line(g, 44, 46, 44, 210, 4, C.white, [14, 10]); g.strokeStyle = C.yellow; g.lineWidth = 4; g.beginPath(); g.moveTo(18, 56); for (let i = 1; i <= 8; i += 1) g.lineTo(i % 2 ? 38 : 18, 56 + i * 18); g.stroke();
    }, 'lay-by on the left lane going up');
    tile('road_roadworks', T, T, g => straight(g));
    tile('road_flooded', T, T, g => straight(g));
    /* soi */
    const soi = g => { straight(g, 104, false); };
    tile('soi_straight', T, T, soi, 'one lane, alternating');
    tile('soi_taper', T, T, g => { pavement(g, T, T); asphalt(g, p => { p.moveTo(40, T + 40); p.lineTo(40, 206); p.bezierCurveTo(40, 130, 76, 150, 76, 70); p.lineTo(76, -40); p.lineTo(180, -40); p.lineTo(180, 70); p.bezierCurveTo(180, 150, 216, 130, 216, 206); p.lineTo(216, T + 40); p.closePath(); }); line(g, 128, 206, 128, T, 5, C.yellow); g.fillStyle = C.white; for (let i = 0; i < 4; i += 1) arrowHead(g, 60 + i * 18, 200, 0, 8); }, 'two lanes at bottom, one at top');
    /* rail, river, bridges */
    tile('rail_straight', T, T, ballast, 'track runs left to right');
    tile('rail_crossing', T, T, g => { ballast(g); g.save(); g.beginPath(); g.rect(40, 0, 176, T); g.clip(); asphalt(g, p => void p.rect(40, -40, 176, T + 80)); g.restore(); for (const x of [34, 216]) { rect(g, x, 0, 6, 58, C.kerb); rect(g, x, 198, 6, 58, C.kerb); } g.beginPath(); g.rect(40, 76, 176, 104); g.fillStyle = '#5d6a86'; g.fill(); texFill(g, asphaltTex); for (let x = 40; x < 216; x += 44) rect(g, x, 76, 2, 104, 'rgba(16,26,54,.4)'); rails(g, 40, 216); rect(g, 50, 222, 76, 10, C.white); rect(g, 130, 24, 76, 10, C.white); line(g, 128, 222, 128, T, 5, C.yellow); line(g, 128, 0, 128, 34, 5, C.yellow); });
    tile('river_straight', T, T, river, 'river runs left to right');
    const bridgeBase = g => { river(g); for (const y of [-40, 232]) { g.save(); g.beginPath(); g.rect(40, y, 176, 64); g.fillStyle = C.road; g.fill(); texFill(g, asphaltTex); g.restore(); } rect(g, 34, 0, 6, 24, C.kerb); rect(g, 216, 0, 6, 24, C.kerb); rect(g, 34, 232, 6, 24, C.kerb); rect(g, 216, 232, 6, 24, C.kerb); for (const x of [10, 218]) for (const y of [10, 218]) { rect(g, x, y, 28, 28, '#eef3fb'); rect(g, x + 4, y + 4, 20, 20, C.red); } };
    tile('bridge_base', T, T, bridgeBase, 'bridge open; draw the two leaves on top and slide or shorten them to open');
    const leaf = up => g => { deck(g, 12, 0, 176, 104, up ? 1 : 0); line(g, 100, 0, 100, 104, 5, C.yellow); };
    tile('bridge_leaf_top', 200, 104, leaf(true)); tile('bridge_leaf_bottom', 200, 104, leaf(false));
    tile('bridge_closed', T, T, g => { bridgeBase(g); g.drawImage(tiles.bridge_leaf_top.c, 28, 24); g.drawImage(tiles.bridge_leaf_bottom.c, 28, 128); });
    tile('soi_bridge', T, T, g => { river(g); for (const y of [-40, 232]) { g.beginPath(); g.rect(76, y, 104, 64); g.fillStyle = C.road; g.fill(); } deck(g, 76, 0, 104, T); });
    /* wide set: 16 m tile, 4 lanes */
    const wide = (g, bus) => {
        pavement(g, 512, T); asphalt(g, p => void p.rect(80, -40, 352, T + 80)); for (const x of [90, 422]) line(g, x, 0, x, T, 3, 'rgba(244,247,253,.75)');
        if (bus) { g.globalAlpha = 0.62; rect(g, 92, 0, 72, T, '#e02445'); rect(g, 348, 0, 72, T, '#e02445'); g.globalAlpha = 1; line(g, 168, 0, 168, T, 4, C.white); line(g, 344, 0, 344, T, 4, C.white); label(g, 'BUS', 128, 128, 32, 1.7); g.save(); g.translate(384, 128); g.rotate(Math.PI); label(g, 'BUS', 0, 0, 32, 1.7); g.restore(); } else for (const x of [168, 344]) line(g, x, 0, x, T, 4, C.white, [32, 32], 16);
        line(g, 252, 0, 252, T, 4, C.yellow); line(g, 260, 0, 260, T, 4, C.yellow);
    };
    tile('wide_straight', 512, T, g => wide(g, false)); tile('wide_buslane', 512, T, g => wide(g, true), 'bus lanes = outer lanes');
    tile('wide_4way', 512, 512, junction(['n', 'e', 's', 'w'], 512, 352));
    /* roundabout: 16 m, arms centred, corners transparent */
    tile('roundabout', 512, 512, g => {
        g.save(); g.beginPath(); g.arc(256, 256, 250, 0, 7); g.rect(128, 0, 256, 512); g.rect(0, 128, 512, 256); g.clip(); pavement(g, 512, 512); g.restore();
        const h = Math.asin(88 / 206); asphalt(g, p => { for (let k = 0; k < 4; k += 1) { const c = k * Math.PI / 2; const [ux, uy] = [Math.cos(c), Math.sin(c)]; p.lineTo(256 + 320 * ux + 88 * uy, 256 + 320 * uy - 88 * ux); p.lineTo(256 + 320 * ux - 88 * uy, 256 + 320 * uy + 88 * ux); p.arc(256, 256, 206, c + h, c + Math.PI / 2 - h); } p.closePath(); });
        for (let k = 0; k < 4; k += 1) {
            g.save(); g.translate(256, 256); g.rotate(k * Math.PI / 2); g.translate(-256, -256);
            line(g, 256, 470, 256, 512, 5, C.yellow); g.strokeStyle = C.white; g.lineWidth = 8; g.setLineDash([14, 9]); g.beginPath(); g.arc(256, 256, 204, Math.PI * 0.5 + 0.03, Math.PI * 0.5 + 0.42); g.stroke(); g.setLineDash([]);
            // clockwise arrows (left-hand traffic)
            g.translate(256, 256); g.rotate(Math.PI / 4); g.fillStyle = C.white; g.strokeStyle = C.white; g.lineWidth = 9; g.beginPath(); g.arc(0, 0, 152, -Math.PI / 2 - 0.17, -Math.PI / 2 + 0.1); g.stroke(); arrowHead(g, 152 * Math.sin(0.17), -152 * Math.cos(0.17), Math.PI / 2 + 0.17, 17); g.restore();
        }
        g.save(); g.shadowColor = 'rgba(10,20,50,.45)'; g.shadowBlur = 14; g.shadowOffsetX = 5; g.shadowOffsetY = 7; g.fillStyle = C.kerb; g.beginPath(); g.arc(256, 256, 92, 0, 7); g.fill(); g.restore();
        g.lineWidth = 13; for (let i = 0; i < 24; i += 1) { g.strokeStyle = i % 2 ? C.red : '#fff'; g.beginPath(); g.arc(256, 256, 85, i * Math.PI / 12, (i + 1) * Math.PI / 12 + 0.01); g.stroke(); }
        g.fillStyle = '#b9c8e0'; g.beginPath(); g.arc(256, 256, 78, 0, 7); g.fill(); g.fillStyle = '#34bd78'; g.beginPath(); g.arc(256, 256, 64, 0, 7); g.fill();
        for (let i = 0; i < 20; i += 1) { const a = i * Math.PI / 10; g.fillStyle = ['#ff5db1', '#ffc928', '#fff', C.red][i % 4]; g.beginPath(); g.arc(256 + 54 * Math.cos(a), 256 + 54 * Math.sin(a), 6.5, 0, 7); g.fill(); }
        g.fillStyle = '#eef3fb'; g.beginPath(); g.arc(256, 256, 40, 0, 7); g.fill(); g.fillStyle = '#39b6ff'; g.beginPath(); g.arc(256, 256, 32, 0, 7); g.fill(); g.fillStyle = '#bfe9ff'; g.beginPath(); g.arc(252, 250, 14, 0, 7); g.fill(); g.fillStyle = '#fff'; g.beginPath(); g.arc(252, 250, 7, 0, 7); g.fill();
    }, '16 m; corners transparent; no light');
    /* ground */
    tile('ground_pavement', T, T, g => pavement(g, T, T));
    tile('ground_plaza', T, T, g => { rect(g, 0, 0, T, T, '#d3dcec'); for (let x = 0; x < 4; x += 1) for (let y = 0; y < 4; y += 1) { g.fillStyle = (x + y) % 2 ? '#c0cde4' : '#e6ecf7'; g.beginPath(); g.moveTo(x * 64 + 32, y * 64); g.lineTo(x * 64 + 64, y * 64 + 32); g.lineTo(x * 64 + 32, y * 64 + 64); g.lineTo(x * 64, y * 64 + 32); g.closePath(); g.fill(); } });
    tile('ground_water', T, T, g => water(g, T, T));
    tile('ground_parking', T, T, g => { g.beginPath(); g.rect(0, 0, T, T); g.fillStyle = '#5a667f'; g.fill(); texFill(g, asphaltTex); for (let x = 0; x <= T; x += 64) { line(g, x, 0, x, 100, 4, C.white); line(g, x, 156, x, T, 4, C.white); } });
    tile('ground_park', T, T, g => { pavement(g, T, T); g.fillStyle = C.kerb; g.beginPath(); g.roundRect(18, 18, 220, 220, 40); g.fill(); g.fillStyle = '#36bb79'; g.beginPath(); g.roundRect(26, 26, 204, 204, 34); g.fill(); g.save(); g.clip(); for (let i = 0; i < 9; i += 2) rect(g, 26 + i * 24, 0, 24, T, 'rgba(255,255,255,.08)'); g.strokeStyle = '#dbe5f5'; g.lineWidth = 26; g.beginPath(); g.moveTo(0, 190); g.bezierCurveTo(90, 190, 120, 70, 260, 64); g.stroke(); g.restore(); g.fillStyle = '#eef3fb'; g.beginPath(); g.ellipse(176, 172, 42, 30, 0, 0, 7); g.fill(); g.fillStyle = '#39b6ff'; g.beginPath(); g.ellipse(176, 172, 35, 24, 0, 0, 7); g.fill(); });

    /* decals and overlays: transparent, pointing up */
    const decals = {};
    const decal = (name, w, h, draw, to = decals) => { const [c, g] = make(w, h); draw(g, w, h); to[name] = { c }; return c; };
    decal('mark_straight', 64, 112, arrow(['s'])); decal('mark_left', 64, 112, arrow(['l'])); decal('mark_right', 64, 112, arrow(['r'])); decal('mark_straight_left', 64, 112, arrow(['s', 'l'])); decal('mark_straight_right', 64, 112, arrow(['s', 'r']));
    decal('mark_stopline', 80, 10, (g, w, h) => rect(g, 0, 0, w, h, C.white)); decal('mark_zebra', 156, 48, (g, w, h) => zebra(g, 0, 0, w, h));
    decal('mark_bus', 76, 64, g => label(g, 'BUS', 38, 33, 34, 1.6)); decal('mark_slow', 84, 72, g => label(g, 'ช้าๆ', 42, 42, 34, 1.4)); decal('mark_school', 84, 64, g => label(g, 'โรงเรียน', 42, 36, 20, 1.9));
    decal('mark_keepclear', 148, 148, (g, w) => { g.save(); g.beginPath(); g.rect(0, 0, w, w); g.clip(); for (let i = -w; i < 2 * w; i += 30) { line(g, i, 0, i + w, w, 3.5, C.yellow); line(g, i + w, 0, i, w, 3.5, C.yellow); } g.restore(); g.strokeStyle = C.yellow; g.lineWidth = 5; g.strokeRect(2.5, 2.5, w - 5, w - 5); });
    const floodDraw = g => { // runs top to bottom, joins itself vertically
        const side = (x0, d, ph) => { const pts = []; for (let y = 0; y <= T; y += 8) pts.push([x0 + d * (9 * Math.sin(y / T * Math.PI * 4 + ph) + 5 * Math.sin(y / T * Math.PI * 6 + ph * 2)), y]); return pts; };
        const L = side(50, 1, 0.4); const R = side(206, 1, 1.9); g.beginPath(); L.forEach(([x, y], i) => (i ? g.lineTo(x, y) : g.moveTo(x, y))); R.reverse().forEach(([x, y]) => g.lineTo(x, y)); g.closePath(); g.fillStyle = 'rgba(38,134,240,.80)'; g.fill(); g.save(); g.clip();
        const r = rng(5); g.lineCap = 'round'; for (let i = 0; i < 18; i += 1) { const x = 56 + r() * 120; const y = r() * T; const l = 18 + r() * 24; g.strokeStyle = 'rgba(255,255,255,.5)'; g.lineWidth = 3; for (const k of [-T, 0, T]) { g.beginPath(); g.moveTo(x, y + k); g.quadraticCurveTo(x + l / 2, y + k - 6, x + l, y + k); g.stroke(); } } g.restore();
        for (const s of [L, R.reverse()]) { g.strokeStyle = 'rgba(215,238,255,.9)'; g.lineWidth = 3.5; g.beginPath(); s.forEach(([x, y], i) => (i ? g.lineTo(x, y) : g.moveTo(x, y))); g.stroke(); }
    };
    tile('ov_flood', T, T, floodDraw, 'overlay for a straight road');
    tile('ov_flood_pool', T, T, g => { // same water with rounded ends, for a single flooded spot
        const [m, q] = make(T, T); q.beginPath(); for (let i = 0; i <= 60; i += 1) { const t = i * Math.PI / 30; const k = 1 + 0.05 * Math.sin(t * 5) + 0.03 * Math.sin(t * 3 + 1); const e = v => Math.sign(v) * Math.abs(v) ** 0.62; q.lineTo(128 + 80 * k * e(Math.cos(t)), 128 + 116 * k * e(Math.sin(t))); } q.closePath(); q.fill(); q.globalCompositeOperation = 'source-in'; q.drawImage(tiles.ov_flood.c, -128, 0, 512, T); g.drawImage(m, 0, 0);
        q.globalCompositeOperation = 'source-over'; g.save(); g.globalCompositeOperation = 'destination-over'; g.filter = 'drop-shadow(0 0 3px rgba(225,242,255,1))'; g.globalAlpha = 0.9; g.drawImage(m, 0, 0); g.restore();
    }, 'overlay: one flooded spot');
    const coneAt = (g, x, y) => { g.save(); g.shadowColor = 'rgba(10,18,40,.5)'; g.shadowBlur = 5; g.shadowOffsetX = 4; g.shadowOffsetY = 5; g.fillStyle = '#ff5a1f'; g.beginPath(); g.roundRect(x - 9, y - 9, 18, 18, 4); g.fill(); g.restore(); for (const [r, c] of [[7, '#ff7a3a'], [5.4, '#fff'], [3, '#ff5a1f']]) { g.fillStyle = c; g.beginPath(); g.arc(x, y, r, 0, 7); g.fill(); } };
    tile('ov_roadworks', T, T, g => {
        g.fillStyle = '#27304a'; g.beginPath(); g.roundRect(54, 66, 64, 128, 12); g.fill(); g.fillStyle = '#6f7ea0'; g.beginPath(); g.roundRect(60, 74, 52, 114, 10); g.fill(); g.save(); g.clip(); g.fillStyle = g.createPattern(ballastTex, 'repeat'); g.fillRect(0, 0, T, T); g.fillStyle = '#39b6ff'; g.fillRect(78, 60, 14, 140); g.fillStyle = '#a9ddff'; g.fillRect(81, 60, 4, 140); g.restore();
        for (const y of [36, 214]) { g.save(); g.shadowColor = 'rgba(10,18,40,.5)'; g.shadowBlur = 6; g.shadowOffsetX = 4; g.shadowOffsetY = 5; rect(g, 48, y, 76, 13, '#fff'); g.restore(); g.save(); g.beginPath(); g.rect(48, y, 76, 13); g.clip(); g.fillStyle = C.red; for (let x = 40; x < 130; x += 22) { g.beginPath(); g.moveTo(x, y + 13); g.lineTo(x + 9, y); g.lineTo(x + 20, y); g.lineTo(x + 11, y + 13); g.fill(); } g.restore(); for (const x of [53, 119]) { g.fillStyle = '#ffb31a'; g.beginPath(); g.arc(x, y + 6, 6, 0, 7); g.fill(); g.fillStyle = '#fff0b8'; g.beginPath(); g.arc(x - 1, y + 5, 2.6, 0, 7); g.fill(); } }
        for (let y = 72; y < 200; y += 40) coneAt(g, 126, y);
    }, 'blocks the left lane going up');
    ['road_roadworks', 'road_flooded'].forEach(n => { const g = tiles[n].c.getContext('2d'); g.drawImage(tiles[n === 'road_flooded' ? 'ov_flood' : 'ov_roadworks'].c, 0, 0); });

    /* effects and signals */
    const fx = {};
    const glow = (name, size, rgb, core = 1) => decal(name, size, size, (g, w) => { const r = g.createRadialGradient(w / 2, w / 2, 0, w / 2, w / 2, w / 2); r.addColorStop(0, `rgba(255,255,255,${core})`); r.addColorStop(0.16, `rgba(${rgb},.95)`); r.addColorStop(0.45, `rgba(${rgb},.32)`); r.addColorStop(1, `rgba(${rgb},0)`); g.fillStyle = r; g.fillRect(0, 0, w, w); }, fx);
    glow('fx_glow_red', 96, '255,40,60'); glow('fx_glow_amber', 96, '255,180,20'); glow('fx_glow_green', 96, '40,235,120'); glow('fx_glow_blue', 96, '40,130,255'); glow('fx_glow_white', 96, '255,244,200');
    decal('fx_headlights', 120, 200, (g, w, h) => { const [c, q] = make(w, h); for (const s of [-1, 1]) { q.save(); q.beginPath(); q.moveTo(60 + s * 16, h); q.lineTo(60 + s * 16 - 34, 0); q.lineTo(60 + s * 16 + 34, 0); q.closePath(); q.clip(); const r = q.createRadialGradient(60 + s * 16, h, 0, 60 + s * 16, h, h); r.addColorStop(0, 'rgba(255,246,205,.75)'); r.addColorStop(0.4, 'rgba(255,240,180,.34)'); r.addColorStop(1, 'rgba(255,236,170,0)'); q.fillStyle = r; q.fillRect(0, 0, w, h); q.restore(); } g.filter = 'blur(5px)'; g.drawImage(c, 0, 0); }, fx);
    const puff = (name, seed, col) => decal(name, 88, 88, g => { const r = rng(seed); g.filter = 'blur(3px)'; for (let i = 0; i < 9; i += 1) { const a = i * 0.7; const d = i ? 17 : 0; g.fillStyle = col(r()); g.beginPath(); g.arc(44 + Math.cos(a) * d, 44 + Math.sin(a) * d, 12 + r() * 9, 0, 7); g.fill(); } }, fx);
    puff('fx_smoke_1', 1, v => `rgba(${70 + v * 40 | 0},${80 + v * 40 | 0},${104 + v * 44 | 0},.55)`); puff('fx_smoke_2', 9, v => `rgba(${185 + v * 40 | 0},${196 + v * 40 | 0},${218 + v * 34 | 0},.5)`); puff('fx_splash', 4, v => `rgba(${150 + v * 60 | 0},${212 + v * 30 | 0},255,.5)`);
    decal('fx_crash', 120, 120, g => { const burst = (n, R, k, col, o) => { g.fillStyle = col; g.beginPath(); for (let i = 0; i < n * 2; i += 1) { const a = i * Math.PI / n + o; const r = i % 2 ? R * k : R * (i % 4 ? 0.86 : 1); g.lineTo(60 + r * Math.cos(a), 60 + r * Math.sin(a)); } g.closePath(); g.fill(); }; burst(11, 58, 0.62, '#ff4a1c', 0.1); burst(10, 43, 0.62, '#ffc928', 0.3); burst(9, 27, 0.65, '#fff', 0.2); }, fx);
    decal('fx_skid', 48, 160, (g, w, h) => { g.filter = 'blur(1px)'; for (const x of [6, 33]) { const r = g.createLinearGradient(0, 0, 0, h); r.addColorStop(0, 'rgba(18,22,34,.6)'); r.addColorStop(1, 'rgba(18,22,34,0)'); g.fillStyle = r; g.fillRect(x, 0, 9, h); } }, fx);
    decal('fx_puddle', 120, 80, g => { g.fillStyle = 'rgba(90,170,255,.5)'; g.beginPath(); g.ellipse(56, 42, 48, 28, 0.1, 0, 7); g.ellipse(86, 34, 28, 18, -0.2, 0, 7); g.fill(); g.strokeStyle = 'rgba(255,255,255,.6)'; g.lineWidth = 3; g.lineCap = 'round'; g.beginPath(); g.moveTo(30, 34); g.quadraticCurveTo(46, 22, 66, 26); g.stroke(); }, fx);
    const LAMPS = { red: '#ff2640', amber: '#ffb91f', green: '#1fe07a' };
    const bulb = (g, x, y, r, col, on) => { if (on) { g.save(); g.shadowColor = col; g.shadowBlur = 14; g.fillStyle = col; g.beginPath(); g.arc(x, y, r, 0, 7); g.fill(); g.restore(); const q = g.createRadialGradient(x - r * 0.3, y - r * 0.35, 0, x, y, r); q.addColorStop(0, 'rgba(255,255,255,.9)'); q.addColorStop(0.5, 'rgba(255,255,255,0)'); g.fillStyle = q; } else g.fillStyle = '#48546e'; g.beginPath(); g.arc(x, y, r, 0, 7); g.fill(); };
    const head = on => g => { g.save(); g.shadowColor = 'rgba(10,18,40,.45)'; g.shadowBlur = 6; g.shadowOffsetX = 3; g.shadowOffsetY = 4; const q = g.createLinearGradient(0, 0, 48, 0); q.addColorStop(0, '#36425e'); q.addColorStop(1, '#1e263a'); g.fillStyle = q; g.beginPath(); g.roundRect(8, 6, 40, 104, 14); g.fill(); g.restore(); ['red', 'amber', 'green'].forEach((c, i) => bulb(g, 28, 26 + i * 32, 12.5, LAMPS[c], on === c)); };
    for (const c of ['red', 'amber', 'green', 'off']) decal('signal_' + c, 58, 120, head(c), fx);
    decal('signal_turn_green', 58, 58, g => { g.fillStyle = '#27314a'; g.beginPath(); g.roundRect(7, 7, 44, 44, 13); g.fill(); g.save(); g.shadowColor = LAMPS.green; g.shadowBlur = 10; g.fillStyle = LAMPS.green; g.strokeStyle = LAMPS.green; g.lineWidth = 6; g.beginPath(); g.moveTo(17, 29); g.lineTo(32, 29); g.stroke(); arrowHead(g, 35, 29, Math.PI / 2, 11); g.restore(); }, fx);
    decal('signal_rail', 76, 48, g => { g.fillStyle = '#27314a'; g.beginPath(); g.roundRect(6, 8, 64, 32, 15); g.fill(); bulb(g, 23, 24, 10, LAMPS.red, true); bulb(g, 53, 24, 10, LAMPS.red, false); }, fx);

    /* Blender renders: tint + lighten the cast shadow, drop the faint ambient halo, trim, keep the pivot */
    const load = src => new Promise((ok, no) => { const i = new Image(); i.onload = () => ok(i); i.onerror = no; i.src = src; });
    const trim = (c, px, py) => {
        const g = c.getContext('2d'); const d = g.getImageData(0, 0, c.width, c.height).data; let x0 = c.width; let y0 = c.height; let x1 = -1; let y1 = -1;
        for (let y = 0; y < c.height; y += 1) for (let x = 0; x < c.width; x += 1) if (d[(y * c.width + x) * 4 + 3] > 5) { if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
        const [o, q] = make(x1 - x0 + 3, y1 - y0 + 3); q.drawImage(c, 1 - x0, 1 - y0); return { c: o, px: px - x0 + 1, py: py - y0 + 1 };
    };
    const raw = async (src, city, name) => {
        const i = await load(src); const [c, g] = make(i.width, i.height); g.drawImage(i, 0, 0); const im = g.getImageData(0, 0, c.width, c.height); const d = im.data;
        for (let k = 0; k < d.length; k += 4) {
            const m = Math.max(d[k], d[k + 1], d[k + 2]);
            if (city && d[k + 3] < 250 && m < 40) { d[k + 3] = Math.max(0, d[k + 3] - 30) / 225 * 150; d[k] = 18; d[k + 1] = 28; d[k + 2] = 64; }
            if (name === 'park_fountain' && d[k + 3] > 250) { d[k] = Math.min(255, d[k] * 1.28); d[k + 1] = Math.min(255, d[k + 1] * 1.42); d[k + 2] = Math.min(255, d[k + 2] * 1.5); }
        }
        g.putImageData(im, 0, 0); return trim(c, c.width / 2, c.height / 2);
    };
    const shadowOf = s => { const [c, g] = make(s.c.width + 24, s.c.height + 24); g.filter = 'blur(5px)'; g.drawImage(s.c, 12, 12); g.filter = 'none'; g.globalCompositeOperation = 'source-in'; g.fillStyle = 'rgba(14,22,50,.5)'; g.fillRect(0, 0, c.width, c.height); return { c, px: s.px + 12, py: s.py + 12 }; };
    const icon = async (svg, [c1, c2]) => {
        const S = 120; const [c, g] = make(S, S); const i = await load('data:image/svg+xml;base64,' + btoa(svg.replace('<svg ', '<svg fill="#fff" ').replace(/width="\d+"/, 'width="160"').replace(/height="\d+"/, 'height="160"')));
        g.save(); g.shadowColor = 'rgba(20,28,60,.35)'; g.shadowBlur = 5; g.shadowOffsetY = 3; const q = g.createLinearGradient(0, 6, 0, 112); q.addColorStop(0, c1); q.addColorStop(1, c2); g.fillStyle = q; g.beginPath(); g.roundRect(6, 4, 108, 108, 32); g.fill(); g.restore();
        const s = g.createLinearGradient(0, 4, 0, 60); s.addColorStop(0, 'rgba(255,255,255,.30)'); s.addColorStop(1, 'rgba(255,255,255,0)'); g.fillStyle = s; g.beginPath(); g.roundRect(9, 7, 102, 56, [29, 29, 14, 14]); g.fill();
        g.save(); g.shadowColor = 'rgba(20,20,60,.35)'; g.shadowBlur = 4; g.shadowOffsetY = 2; g.drawImage(i, 21, 19, 78, 78); g.restore(); return { c, px: 60, py: 60 };
    };
    /** shelf packer; extrude repeats the border 2 px outwards so scaled tiles show no seam */
    const pack = (list, W, extrude) => {
        const pad = extrude ? 3 : 2; const s = [...list].sort((a, b) => b.c.height - a.c.height || b.c.width - a.c.width); let x = 0; let y = 0; let rowH = 0;
        for (const i of s) { const w = i.c.width + pad * 2; const h = i.c.height + pad * 2; if (x + w > W) { x = 0; y += rowH; rowH = 0; } i.x = x + pad; i.y = y + pad; x += w; rowH = Math.max(rowH, h); }
        const H = Math.ceil((y + rowH) / 4) * 4; const [c, g] = make(W, H);
        for (const i of s) { if (extrude && i.solid) { const { width: w, height: h } = i.c; for (let k = 2; k > 0; k -= 1) { g.drawImage(i.c, 0, 0, 1, h, i.x - k, i.y, 1, h); g.drawImage(i.c, w - 1, 0, 1, h, i.x + w - 1 + k, i.y, 1, h); g.drawImage(i.c, 0, 0, w, 1, i.x, i.y - k, w, 1); g.drawImage(i.c, 0, h - 1, w, 1, i.x, i.y + h - 1 + k, w, 1); } } g.drawImage(i.c, i.x, i.y); }
        return c;
    };
    window.buildAll = async ({ raws, icons, sizes, shadows }) => {
        const A = { vehicles: [], city: [], tiles: [], icons: [] }; const byName = {};
        for (const { name, kind, src } of raws) { const s = await raw(src, kind === 'c', name); const z = sizes[kind + '/' + name]; const it = { name, ...s, wid: z[0], len: z[1] }; byName[name] = it; A[kind === 'c' ? 'city' : 'vehicles'].push(it); }
        for (const [k, from] of Object.entries(shadows)) A.vehicles.push({ name: 'shadow_' + k, ...shadowOf(byName[from]), wid: byName[from].wid, len: byName[from].len });
        for (const [n, { c }] of Object.entries(fx)) A.vehicles.push({ name: n, c, px: c.width / 2, py: n === 'fx_headlights' ? c.height : c.height / 2 });
        for (const [n, { c, note }] of Object.entries(tiles)) A.tiles.push({ name: n, c, px: c.width / 2, py: c.height / 2, note, solid: !/^(ov_|bridge_leaf|roundabout)/.test(n) });
        for (const [n, { c }] of Object.entries(decals)) A.tiles.push({ name: n, c, px: c.width / 2, py: c.height / 2 });
        for (const i of icons) A.icons.push({ name: i.name, ...(await icon(i.svg, i.colors)) });
        const out = { atlases: {}, sprites: [] }; const widths = { vehicles: 1536, city: 2048, tiles: 2048, icons: 1240 };
        for (const [a, list] of Object.entries(A)) {
            const c = pack(list, widths[a], a === 'tiles'); out.atlases[a] = { w: c.width, h: c.height, png: c.toDataURL('image/png') };
            for (const i of list) out.sprites.push({ name: i.name, a, x: i.x, y: i.y, w: i.c.width, h: i.c.height, px: i.px, py: i.py, len: i.len || (a === 'icons' ? undefined : i.c.height / 32), wid: i.wid || (a === 'icons' ? undefined : i.c.width / 32), note: i.note });
        }
        return out;
    };
}

const uri = (file, type) => `data:${type};base64,${fs.readFileSync(file).toString('base64')}`;
async function main() {
    fs.mkdirSync(OUT, { recursive: true });
    const sizes = JSON.parse(fs.readFileSync(path.join(RAW, 'sizes.json'), 'utf8'));
    const raws = fs.readdirSync(RAW).filter(f => /^[vpc]~.*\.png$/.test(f) && sizes[f.slice(0, -4).replace('~', '/')]).sort().map(f => ({ kind: f[0], name: f.slice(2, -4), src: uri(path.join(RAW, f), 'image/png') }));
    const icons = Object.entries(ICONS).flatMap(([group, [colors, map]]) => Object.entries(map).map(([n, sym]) => ({ name: `${group}_${n}`, colors, svg: fs.readFileSync(path.join(SYMBOLS, `${sym}-fill.svg`), 'utf8') })));
    const shadows = { car: 'car_red', moto: 'moto_red', tuktuk: 'tuktuk_red', songthaew: 'songthaew_red', bus: 'bus_red', truck: 'truck_blue', van: 'ambulance', delivery: 'delivery_purple', tow: 'tow', float: 'parade_lead', elephant: 'parade_elephant', train: 'train_coach', boat: 'boat_barge', longtail: 'boat_longtail', ped: 'ped_a_1' };
    const browser = await chromium.launch();
    try {
        const page = await browser.newPage(); page.on('pageerror', e => console.error(e)); await page.setContent('<body></body>'); await page.addScriptTag({ content: `(${inPage})()` });
        const res = await page.evaluate(a => window.buildAll(a), { raws, icons, sizes, shadows });
        const round = v => (v === undefined ? undefined : Math.round(v * 100) / 100);
        const tmp = fs.mkdtempSync(path.join(require('node:os').tmpdir(), 'traffic-'));
        const manifest = { version: 1, pxPerMeter: 32, tile: { px: 256, meters: 8, roadPx: 176, laneCenterPx: 44, pavementPx: 40 }, wideTile: { px: 512, meters: 16, roadPx: 352, laneCenterPx: [44, 132], pavementPx: 80 }, atlases: {}, groups: {}, sprites: {} };
        const quality = { vehicles: 88, city: 82, tiles: 84, icons: 86 };
        for (const [n, a] of Object.entries(res.atlases)) {
            const png = path.join(tmp, n + '.png'); fs.writeFileSync(png, Buffer.from(a.png.split(',')[1], 'base64'));
            execFileSync('cwebp', ['-quiet', '-q', String(quality[n]), '-alpha_q', '90', '-m', '6', '-sharp_yuv', png, '-o', path.join(OUT, n + '.webp')]);
            manifest.atlases[n] = { file: n + '.webp', w: a.w, h: a.h };
        }
        fs.rmSync(tmp, { recursive: true });
        for (const s of res.sprites) { const { name, ...r } = s; r.len = round(r.len); r.wid = round(r.wid); manifest.sprites[name] = r; }
        const names = Object.keys(manifest.sprites); const pick = re => names.filter(n => re.test(n)).sort();
        manifest.groups = { car: pick(/^car_(?!broken)/).concat(pick(/^taxi_/)), moto: pick(/^moto_/), tuktuk: pick(/^tuktuk_/), songthaew: pick(/^songthaew_/), bus: pick(/^bus_(red|blue)/), truck: pick(/^truck_/), delivery: pick(/^delivery_/), parade: ['parade_lead', 'parade_marchers', 'parade_swan', 'parade_elephant', 'parade_crown'], train: ['train_loco', 'train_coach', 'train_tail'], boat: pick(/^boat_/), wreck: pick(/^wreck_/), ped: [...new Set(pick(/^ped_/).map(n => n.slice(0, -2)))], tree: pick(/^(tree_|palm)/), d1: pick(/^d1_/), d2: pick(/^d2_/).concat('stadium'), d3: pick(/^d3_/), d4: pick(/^d4_/), d5: pick(/^d5_/).concat('mall', 'hospital') };
        const { sprites, ...top } = manifest;
        fs.writeFileSync(path.join(OUT, 'atlas.json'), JSON.stringify(top).slice(0, -1) + ',"sprites":{\n' + names.map(n => `${JSON.stringify(n)}:${JSON.stringify(sprites[n])}`).join(',\n') + '\n}}\n');
        if (PREVIEW) await require('./build-solo-traffic-preview.js')(browser, manifest, OUT, PREVIEW);
    } finally { await browser.close(); }
    for (const f of fs.readdirSync(OUT)) console.log(f, fs.statSync(path.join(OUT, f)).size);
}
main().catch(e => { console.error(e); process.exit(1); });

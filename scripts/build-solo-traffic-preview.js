/** Mock phone scene and labelled contact sheets for the traffic art, drawn only from the packed atlases (see build-solo-traffic-art.js --preview). */
const fs = require('node:fs');
const path = require('node:path');

module.exports = async (browser, manifest, dir, out) => {
    fs.mkdirSync(out, { recursive: true });
    const src = Object.fromEntries(Object.entries(manifest.atlases).map(([k, a]) => [k, `data:image/webp;base64,${fs.readFileSync(path.join(dir, a.file)).toString('base64')}`]));
    const page = await browser.newPage({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 3 });
    await page.setContent('<body style="margin:0"><canvas id="c" width="1170" height="2532" style="width:390px;height:844px;display:block"></canvas></body>');
    const scene = ({ M, src, night }) => (async () => {
        const img = {}; for (const k in src) { img[k] = new Image(); img[k].src = src[k]; await img[k].decode(); }
        const g = document.getElementById('c').getContext('2d'); g.imageSmoothingQuality = 'high'; const K = 24 / 32; // 8 css px per metre, 3x
        const put = (n, x, y, deg = 0, s = 1, alpha = 1) => { const q = M.sprites[n]; if (!q) throw new Error('missing ' + n); g.save(); g.globalAlpha = alpha; g.translate(x * 3, y * 3); g.rotate(deg * Math.PI / 180); g.scale(K * s, K * s); g.drawImage(img[q.a], q.x, q.y, q.w, q.h, -q.px, -q.py, q.w, q.h); g.restore(); };
        const at = (n, c, r, d = 0) => put(n, 3 + c * 64 + 32, r * 64 + 32 + 6, d);
        const V = (n, x, y, d, sh) => { const q = M.sprites[n]; const kind = sh || n.split('_')[0]; const s = 'shadow_' + (M.sprites['shadow_' + kind] ? kind : 'car'); if (q) put(s, x + 1.6, y + 2.4, d); put(n, x, y, d); };
        for (let r = -1; r < 14; r += 1) for (let c = -1; c < 7; c += 1) at('ground_pavement', c, r);
        // streets: columns 1 and 4, rows 2, 6 and 10; rail row 8; river row 12
        for (let r = -1; r < 14; r += 1) for (const c of [1, 4]) at('road_straight', c, r);
        for (let c = -1; c < 7; c += 1) { for (const r of [2, 6, 10]) at('road_straight', c, r, 90); at('rail_straight', c, 8); at('river_straight', c, 12); }
        at('junction_4way', 1, 2); at('junction_4way_box', 4, 2); at('junction_t', 1, 6, 90); for (const c of [2, 3]) at('road_straight', c, 6, 90); at('junction_turn', 4, 10); at('junction_4way', 1, 10); at('rail_crossing', 1, 8); at('rail_crossing', 4, 8); at('bridge_closed', 1, 12); at('bridge_base', 4, 12); at('road_crosswalk', 1, 4); at('road_buslane', 4, 4); at('road_kerbstop', 1, 0); at('road_roadworks', 4, 0); at('road_flooded', 4, 11); at('road_crosswalk', 2.5, 10, 90); at('soi_straight', 0, 6, 90);
        at('ground_pavement', 0, 6); put('roundabout', 3 + 4 * 64 + 32, 6 * 64 + 38);
        const B = [['d1_shophouse_a', 0, 0], ['d1_house', 2, 0], ['d2_club', 3, 0], ['d2_tower_a', 5, 0], ['d3_market', 0, 1], ['d1_flat', 2, 1], ['d5_tower_a', 3, 1], ['d3_warehouse_a', 5, 1], ['d4_temple', 0, 3], ['school', 2, 3], ['d5_tower_c', 3, 3], ['d5_tower_b', 5, 3], ['d4_shophouse', 0, 4], ['park_fountain', 2, 4], ['d3_warehouse_b', 5, 4], ['d4_hotel', 2, 5], ['d1_shophouse_b', 0, 5], ['d3_house', 0, 7], ['hospital', 2, 7], ['d2_glass', 5.1, 7.02], ['d5_tower_a', 0, 9], ['d1_flat', 5, 9], ['d1_shophouse_a', 0, 11], ['d5_tower_c', 5, 11]];
        at('ground_park', 3, 7); at('ground_plaza', 3, 4); at('ground_parking', 3, 11); at('ground_park', 2, 11); for (const [n, c, r] of B) at(n, c, r); put('mall', 3 + 3 * 64, 9 * 64 + 38, 0, 0.86);
        for (const [t, x, y] of [['tree_pink', 212, 288], ['tree_a', 240, 312], ['tree_purple', 178, 246], ['palm', 208, 498], ['tree_yellow', 236, 474], ['tree_a', 150, 760], ['tree_b', 190, 728], ['tree_pink', 248, 520], ['umbrella_red', 214, 318], ['palm', 16, 412], ['tree_a', 20, 436]]) put(t, x, y);
        const X = c => 3 + c * 64 + 32; const Y = r => r * 64 + 38; const L = 11;
        for (const [n, x, y, d] of [['signal_red', X(1) - 34, Y(2) + 38], ['signal_green', X(1) + 34, Y(2) - 40], ['signal_green', X(4) + 34, Y(2) - 40], ['signal_red', X(4) - 34, Y(2) + 38], ['signal_amber', X(4) + 34, Y(10) - 40]]) put(n, x, y, d || 0, 0.7);
        V('car_red', X(1) - L, Y(2) + 46, 0); V('tuktuk_blue', X(1) - L, Y(2) + 84, 0); V('moto_yellow', X(1) - L - 5, Y(4) + 34, 0); V('delivery_purple', X(1) - L + 6, Y(4) + 42, 0); V('songthaew_red', X(1) - L, Y(5) + 22, 0);
        V('car_blue', X(1) + L, Y(1) - 2, 180); V('taxi_pink', X(1) + L, Y(0) - 18, 180); V('bus_red', X(2.1), Y(2) - L, 90); V('car_yellow', X(3.1), Y(2) - L, 90); V('truck_orange', X(2.7), Y(2) + L, -90); V('ambulance', X(5.2), Y(2) + L, -90, 'van'); V('police', X(5.2), Y(2) - L, 90); V('getaway', X(4) + 14, Y(2) + 8, 100);
        V('bus_blue', X(4) - L, Y(3) + 46, 0); V('icecream', X(4) + L, Y(3) + 42, 180, 'van'); V('tuktuk_purple', X(4) + L, Y(1), 180); V('learner', X(0) + 10, Y(2) + L, -90); V('car_white', X(2.6), Y(6) + L, -90); V('moto_red', X(2.1), Y(6) + L, -90); V('taxi_blue', X(4) - 30, Y(6) - 24, 40); V('tuktuk_red', X(4) + 34, Y(6) + 18, 205); V('car_purple', X(2.2), Y(6) - L, 90);
        V('wreck_car', X(1) + 5, Y(10) - 6, 35, 'car'); V('wreck_tuktuk', X(1) - 13, Y(10) + 8, -60, 'tuktuk'); put('fx_smoke_1', X(1) + 10, Y(10) - 20); put('fx_smoke_2', X(1) + 14, Y(10) - 30, 0, .8); V('tow', X(1) + L, Y(9) - 10, 180);
        V('train_loco', 320, Y(8), 90, 'train'); V('train_coach', 242, Y(8), 90, 'train'); V('train_coach', 164, Y(8), 90, 'train'); V('train_tail', 86, Y(8), 90, 'train');
        put('rail_barrier', X(1) - 4, Y(8) + 27); put('rail_barrier', X(4) + 4, Y(8) - 27, 180); V('car_orange', X(4) - L, Y(9) + 4, 0); V('car_cyan', X(4) + L, Y(7) + 14, 180); V('truck_blue', X(4) - L, Y(10) + 62, 0); V('parade_lead', X(2.35), Y(10) - L, 90, 'float'); V('parade_elephant', X(3.2), Y(10) - L, 90, 'elephant'); V('boat_longtail', X(4) - 4, Y(12), 90, 'longtail'); V('boat_barge', X(2.5), Y(12) + 2, 90, 'boat'); V('car_red', X(1) - L, Y(12) - 6, 0);
        const P = ['ped_a_1', 'ped_b_2', 'ped_c_1', 'ped_d_2', 'ped_e_1', 'ped_fan_1']; P.forEach((p, i) => put(p, X(1) - 16 + i * 8, Y(4) - 5 + (i % 2) * 9, i % 2 ? 90 : -90)); put('officer', X(4), Y(10)); P.forEach((p, i) => put(p, 210 + i * 8, 296 + (i * 7) % 18, i * 60));
        put('cone', X(4) - 26, Y(9) + 26); put('bus_shelter', X(1) - 34, Y(0), 0, 0.7);
        if (night) { g.save(); g.fillStyle = 'rgba(8,14,44,.62)'; g.fillRect(0, 0, 1170, 2532); g.globalCompositeOperation = 'lighter'; for (const [x, y, d] of [[X(1) - L, Y(2) + 30, 0], [X(1) + L, Y(1) + 14, 180], [X(2.1) + 34, Y(2) - L, 90], [X(3.1) + 16, Y(2) - L, 90]]) put('fx_headlights', x, y, d); g.restore(); }
    })();
    const args = { M: manifest, src };
    await page.evaluate(scene, args); await page.screenshot({ path: path.join(out, 'mock-390x844.png') });
    await page.evaluate(scene, { ...args, night: true }); await page.screenshot({ path: path.join(out, 'mock-night.png') });
    await page.close();
    const sheet = await browser.newPage({ viewport: { width: 1600, height: 900 } });
    for (const a of Object.keys(manifest.atlases)) {
        const A = manifest.atlases[a]; const z = { tiles: 0.6, city: 0.7, icons: 0.8, vehicles: 1 }[a];
        await sheet.setContent(`<body style="margin:14px;background:${a === 'icons' ? '#eef1f7' : '#6b7890'};color:${a === 'icons' ? '#222' : '#fff'};font:11px sans-serif;display:flex;flex-wrap:wrap;gap:10px;align-items:end">` + Object.entries(manifest.sprites).filter(([, s]) => s.a === a).sort().map(([n, s]) => `<div style="text-align:center"><div style="zoom:${z};margin:auto;width:${s.w}px;height:${s.h}px;background:url(${src[a]}) -${s.x}px -${s.y}px"></div>${n}</div>`).join(''));
        await sheet.waitForTimeout(300); await sheet.screenshot({ path: path.join(out, `contact-${a}.png`), fullPage: true }); void A;
    }
    await sheet.close();
};

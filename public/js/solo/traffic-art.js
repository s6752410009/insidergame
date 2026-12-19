/**
 * สี่แยกวุ่นวาย — ภาพ: โหลด atlas, ย่อ sprite ตามขนาดจอไว้ล่วงหน้า (วาด 1:1 ทุกเฟรม), ไอคอน HTML
 * atlas = 32 px ต่อเมตร, sprite หันหน้าขึ้น, หมุนรอบ pivot (px, py)
 */
(function () {
    'use strict';
    const BASE = '/assets/games/solo/traffic/';
    const D = window.TrafficDefs;
    const U_PER_M = 5.45;                 // หน่วยแผนที่ต่อเมตร (ถนน 5.5 ม. = 30 หน่วย)
    const PX = 32;
    let atlas = null;
    const images = {};
    let ready = null;

    function loadImage(src) {
        return new Promise((resolve, reject) => {
            const img = new Image();
            img.decoding = 'async';
            img.onload = () => resolve(img);
            img.onerror = () => reject(new Error('image ' + src));
            img.src = src;
        });
    }
    function load() {
        if (ready) return ready;
        const v = window.TRAFFIC_BOOT && window.TRAFFIC_BOOT.build ? '?v=' + encodeURIComponent(window.TRAFFIC_BOOT.build) : '';
        ready = fetch(BASE + 'atlas.json' + v).then(r => { if (!r.ok) throw new Error('atlas'); return r.json(); }).then(json => {
            atlas = json;
            return Promise.all(Object.keys(json.atlases).map(k => loadImage(BASE + json.atlases[k].file + v).then(img => { images[k] = img; })));
        }).catch(error => { ready = null; throw error; });
        return ready;
    }
    const sprite = name => atlas.sprites[name];
    const imageOf = s => images[s.a];

    /** วาด sprite ตรงๆ จาก atlas (งานภาพนิ่ง) · หน่วยปลายทาง = หน่วยของ ctx ปัจจุบัน */
    function draw(ctx, name, x, y, perMeter, angle, perMeterY) {
        const s = sprite(name);
        if (!s) return;
        const kx = perMeter / PX, ky = (perMeterY || perMeter) / PX;
        ctx.save();
        ctx.translate(x, y);
        if (angle) ctx.rotate(angle);
        ctx.drawImage(imageOf(s), s.x, s.y, s.w, s.h, -s.px * kx, -s.py * ky, s.w * kx, s.h * ky);
        ctx.restore();
    }

    // ---------- แผ่น sprite ขนาดจริงบนจอ ----------
    const GROUP = {
        car: ['car_blue', 'car_cyan', 'car_orange', 'car_purple', 'car_red', 'car_white', 'car_yellow', 'taxi_blue', 'taxi_pink', 'car_white', 'car_red'],
        moto: ['moto_blue', 'moto_purple', 'moto_red', 'moto_yellow'], tuktuk: ['tuktuk_blue', 'tuktuk_purple', 'tuktuk_red', 'tuktuk_yellow'],
        songthaew: ['songthaew_blue', 'songthaew_red'], bus: ['bus_blue', 'bus_red'], truck: ['truck_blue', 'truck_orange'], ambulance: ['ambulance'],
        robber: ['getaway'], police: ['police'], delivery: ['delivery_cyan', 'delivery_purple'], icecream: ['icecream'], learner: ['learner'],
        parade: ['parade_lead', 'parade_swan', 'parade_elephant', 'parade_crown', 'parade_marchers']
    };
    const SHADOW = { car: 'shadow_car', moto: 'shadow_moto', tuktuk: 'shadow_tuktuk', songthaew: 'shadow_songthaew', bus: 'shadow_bus', truck: 'shadow_truck', ambulance: 'shadow_van', robber: 'shadow_car', police: 'shadow_car', delivery: 'shadow_delivery', icecream: 'shadow_van', learner: 'shadow_car', parade: 'shadow_float' };
    const WRECK = { car: 'wreck_car', moto: 'wreck_moto', tuktuk: 'wreck_tuktuk', songthaew: 'wreck_songthaew', bus: 'wreck_bus', truck: 'wreck_truck', ambulance: 'wreck_ambulance', robber: 'wreck_getaway', police: 'wreck_police', delivery: 'wreck_delivery', icecream: 'wreck_icecream', learner: 'wreck_learner', parade: 'wreck_parade' };
    const EVENT_ICON = { platoon: 'perk_fast_cars', rain: 'event_rain', night: 'event_night', fog: 'event_fog', powercut: 'event_powercut', flood: 'event_flood', roadworks: 'event_roadworks', breakdown: 'event_breakdown', surge: 'event_crowd', school: 'event_school', market: 'event_market', ambulance: 'event_ambulance', chase: 'event_police', parade: 'event_parade', icecream: 'event_market', train: 'event_train', boat: 'event_boat', crowd: 'event_pedestrians' };
    const TOOL_ICON = { officer: 'tool_officer', freeze: 'tool_freeze', tow: 'tool_tow', wave: 'tool_greenwave', calm: 'tool_calm' };
    const PERK_ICON = { flex: 'perk_detour', zen: 'perk_patience', heart: 'perk_extra_heart', sensor: 'perk_quick_light', tyres: 'perk_good_tyres', turbo: 'perk_turbo', busline: 'perk_bus_bonus', keeper: 'perk_combo', surfer: 'perk_champion', garage: 'perk_repair', radio: 'perk_long_green', robot: 'perk_taxi_bonus', lunch: 'perk_moto_bonus', insurance: 'perk_shield', sweets: 'perk_savings', shelter: 'perk_slow_time', news: 'perk_foresight', express: 'perk_fast_cars', gamble: 'perk_luck', careful: 'perk_safe_junction', rhythm: 'perk_music', skywalk: 'perk_wide_road' };

    /** ตัวคูณขนาดรถ: ยาวตามเครื่องจำลอง กว้างเกินจริงนิดหน่อยให้อ่านออกบนจอเล็ก */
    function vehicleScale(type, name) {
        const T = D.VEHICLES[type], s = sprite(name);
        const small = T.two;
        const len = (T.len + (small ? 3.4 : 1.4)) / s.len;
        const wid = small ? 7 : Math.min(6, (T.wid + 2.4) / s.wid);
        return { kx: wid, ky: len };
    }

    /** px = พิกเซลจริงต่อหน่วยแผนที่ · icon = ขนาดไอคอน (พิกเซลจริง) */
    function buildSheet(px, icon) {
        const items = [];
        const add = (key, name, kx, ky) => {
            const s = sprite(name);
            items.push({ key, s, w: Math.max(1, Math.ceil(s.w / PX * kx * px)), h: Math.max(1, Math.ceil(s.h / PX * ky * px)), ox: s.px / PX * kx * px, oy: s.py / PX * ky * px });
        };
        Object.keys(GROUP).forEach(type => {
            Array.from(new Set(GROUP[type])).forEach(name => { const k = vehicleScale(type, name); add(type + ':' + name, name, k.kx, k.ky); });
            const k = vehicleScale(type, GROUP[type][0]);
            add('shadow:' + type, SHADOW[type], k.kx, k.ky);
            add('wreck:' + type, WRECK[type], k.kx, k.ky);
        });
        ['a', 'b', 'c', 'd', 'e', 'fan'].forEach(p => [1, 2].forEach(f => add('ped_' + p + '_' + f, 'ped_' + p + '_' + f, 8.6, 8.6)));
        add('shadow_ped', 'shadow_ped', 8.6, 8.6);
        add('officer', 'officer', 14, 14);
        add('tow', 'tow', 5.2, 4.6);
        ['train_loco', 'train_coach', 'train_tail'].forEach(n => add(n, n, 6.6, 57.5 / 9.6));
        add('shadow_train', 'shadow_train', 6.6, 57.5 / 9.6);
        ['boat_barge', 'boat_longtail'].forEach(n => add(n, n, 5.4, 4.9));
        ['red', 'amber', 'green', 'blue', 'white'].forEach(c => add('glow_' + c, 'fx_glow_' + c, 9, 9));
        add('headlights', 'fx_headlights', 6, 6.4);
        ['fx_smoke_1', 'fx_smoke_2', 'fx_splash', 'fx_crash'].forEach(n => add(n, n, 9, 9));
        add('rail_barrier', 'rail_barrier', U_PER_M, U_PER_M * 1.5);
        ['bridge_leaf_top', 'bridge_leaf_bottom'].forEach(n => add(n, n, U_PER_M, U_PER_M * 1.06));
        ['cone', 'barricade'].forEach(n => add(n, n, U_PER_M * 1.5, U_PER_M * 1.5));
        add('ov_roadworks', 'ov_roadworks', U_PER_M, U_PER_M);
        Object.keys(atlas.sprites).forEach(n => {
            if (!/^(event_|tool_|ui_)/.test(n) && n !== EVENT_ICON.platoon) return;
            const s = sprite(n), h = icon, w = Math.round(icon * s.w / s.h);
            items.push({ key: n, s, w, h, ox: w / 2, oy: h / 2 });
        });
        items.sort((a, b) => b.h - a.h);
        const W = 2048;
        let x = 1, y = 1, row = 0;
        items.forEach(it => {
            if (x + it.w + 2 > W) { x = 1; y += row + 2; row = 0; }
            it.x = x; it.y = y; x += it.w + 2; row = Math.max(row, it.h);
        });
        const canvas = document.createElement('canvas');
        canvas.width = W; canvas.height = y + row + 2;
        const c = canvas.getContext('2d');
        c.imageSmoothingEnabled = true; c.imageSmoothingQuality = 'high';
        const map = {};
        items.forEach(it => {
            c.drawImage(imageOf(it.s), it.s.x, it.s.y, it.s.w, it.s.h, it.x, it.y, it.w, it.h);
            map[it.key] = { x: it.x, y: it.y, w: it.w, h: it.h, ox: it.ox, oy: it.oy };
        });
        // ตารางตรงไปหา sprite ของรถ (ไม่ต่อ string ระหว่างเฟรม)
        const cars = {};
        Object.keys(GROUP).forEach(type => {
            cars[type] = { list: GROUP[type].map(n => map[type + ':' + n]), shadow: map['shadow:' + type], wreck: map['wreck:' + type] };
        });
        const peds = [];
        ['a', 'b', 'c', 'd', 'e'].forEach(p => peds.push([map['ped_' + p + '_1'], map['ped_' + p + '_2']]));
        return { canvas, map, cars, peds, px };
    }

    // ---------- ไอคอน / ภาพใน HTML ----------
    /** <span> ตัดภาพจาก atlas · size = ด้านยาวสุดเป็น px */
    function icon(name, size, cls) {
        const s = atlas && sprite(name);
        if (!s) return '<span class="tf-ico"></span>';
        const a = atlas.atlases[s.a], k = size / Math.max(s.w, s.h);
        const url = images[s.a].src;
        return `<span class="tf-ico${cls ? ' ' + cls : ''}" aria-hidden="true" style="width:${(s.w * k).toFixed(1)}px;height:${(s.h * k).toFixed(1)}px;background-image:url('${url}');background-size:${(a.w * k).toFixed(1)}px ${(a.h * k).toFixed(1)}px;background-position:${(-s.x * k).toFixed(1)}px ${(-s.y * k).toFixed(1)}px"></span>`;
    }

    return (window.TrafficArt = { U_PER_M, load, sprite, draw, buildSheet, icon, GROUP, EVENT_ICON, TOOL_ICON, PERK_ICON, imageOf, isReady: () => Boolean(atlas && images.icons) });
})();

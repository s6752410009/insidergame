/**
 * ศึกปากซอย — ภาพทั้งหมดของเกม: manifest เดียว, atlas โหลดเมื่อใช้, ไอคอน SVG
 *
 */
(function () {
    'use strict';
    const D = window.SoiDefs, ROOT = '/assets/games/solo/soi/', V = '?v=' + encodeURIComponent((window.SOI_BOOT || {}).build || '');
    const SOURCES = ['manifest.json'];
    const sets = { units: {}, enemies: {}, bosses: {}, props: {} }, fps = { idle: 6, walk: 10, attack: 10, skill: 8, hit: 10, death: 8 };
    const scenes = { items: {}, w: 1688, h: 960, street: 600, roof: 346, order: ['sky', 'skyline', 'shops', 'roof', 'street', 'front'] };
    let cart = { mount: { s0: [41, -69], s1: [43, -68], s2: [47, -65] }, muzzle: 40 };

    function take(m, dir) {
        Object.assign(fps, m.fps || {});
        const list = m.sets || (m.units ? { units: { scale: m.scale, items: m.units } } : {});
        Object.keys(list).forEach(k => {
            const s = list[k], own = m.sets ? '' : k + '/';
            if (s.cart) cart = s.cart;
            Object.keys(s.items || {}).forEach(id => Object.keys(s.items[id]).forEach(look => {
                const e = s.items[id][look], at = sets[k][id] = sets[k][id] || {}, old = at[look] || {};
                at[look] = { atlas: e.atlas ? dir + own + e.atlas : old.atlas, anims: e.anims || old.anims, size: e.size || old.size, scale: e.anims ? s.scale || 2 : old.scale, card: e.card ? dir + own + e.card : old.card };
            }));
        });
        if (m.scenes) Object.keys(m.scenes).forEach(k => { if (k !== 'items') scenes[k] = m.scenes[k]; else Object.keys(m.scenes.items).forEach(n => { const o = {}; Object.keys(m.scenes.items[n]).forEach(l => { const e = m.scenes.items[n][l]; if (e && e.file) o[l] = { file: dir + e.file, rect: e.rect }; }); scenes.items[n] = o; }); });
    }
    const WAITS = [700, 2200]; // ลองใหม่ 2 ครั้ง ห่างขึ้นเรื่อยๆ รวมขอไม่เกิน 3 ครั้งต่อไฟล์
    const sleep = ms => new Promise(ok => setTimeout(ok, ms));
    async function readManifest(f) {
        for (let n = 0; ; n++) {
            try { const r = await fetch(ROOT + f + V, { credentials: 'same-origin' }); if (r.ok) return await r.json(); } catch (e) { /* ลองใหม่ด้านล่าง */ }
            if (n >= WAITS.length) return null; await sleep(WAITS[n]);
        }
    }
    /** true = พร้อมเล่น · false = โหลดรายการภาพไม่ได้ (หน้าเกมโชว์ปุ่มโหลดใหม่) */
    const ready = Promise.all(SOURCES.map(readManifest)).then(all => { all.forEach(m => { if (m) take(m, ''); }); return all.every(Boolean); });

    // ---------- atlas ----------
    // o = { img, ok, dead, done } · dead = ขอครบแล้วไม่ได้ ไม่ขออีกจนกว่าจะ revive() · done จบเสมอ (true/false)
    const cache = new Map();
    function image(file) {
        let o = cache.get(file);
        if (!o) {
            let finish; o = { img: new Image(), ok: false, dead: false, timer: 0, done: new Promise(ok => { finish = ok; }) }; o.finish = finish; cache.set(file, o); let n = 0;
            o.img.decoding = 'async'; const ask = () => { o.timer = 0; o.img.src = ROOT + file + V + (n ? '&r=' + n : ''); };
            o.img.onload = () => { (o.img.decode ? o.img.decode().catch(() => {}) : Promise.resolve()).then(() => { if (o.gone) return; o.ok = true; finish(true); }); };
            o.img.onerror = () => { if (o.gone) return; if (n >= WAITS.length) { o.dead = true; finish(false); return; } o.timer = setTimeout(ask, WAITS[n++]); };
            ask();
        }
        return o;
    }
    function drop(file, o) { o.gone = true; clearTimeout(o.timer); o.img.onload = o.img.onerror = null; cache.delete(file); o.finish(false); }
    /** ออกจากศึก: เลิกรอไฟล์ที่กำลังลองใหม่ */
    function cancel() { [...cache].forEach(([f, o]) => { if (o.timer) drop(f, o); }); }
    /** ผู้เล่นเริ่มศึกใหม่หรือเน็ตกลับมา: ให้ไฟล์ที่เคยเสียลองได้อีกรอบ */
    function revive() { [...cache].forEach(([f, o]) => { if (o.dead) drop(f, o); }); }
    /** คืนหน่วยความจำ: เก็บเฉพาะไฟล์ในรายการ ที่เหลือโหลดใหม่จากแคชของเบราว์เซอร์เมื่อต้องใช้ */
    function release(keep) {
        const stay = new Set(keep); [...cache].forEach(([f, o]) => { if (!stay.has(f)) drop(f, o); });
        Object.keys(sets).forEach(k => Object.keys(sets[k]).forEach(id => Object.keys(sets[k][id]).forEach(l => { const e = sets[k][id][l]; if (e.img && !stay.has(e.atlas)) delete e.img; })));
        [...tints].forEach(([key, t]) => { if (!stay.has(t.atlas)) tints.delete(key); });
    }
    const loaded = () => [...cache].filter(x => x[1].ok).map(x => x[0]);
    const lookOf = (evo, branch) => evo >= 2 ? branch || 'A' : evo >= 1 ? 'evo' : 'base';
    function setOf(type) { return D.UNITS[type] ? 'units' : D.ENEMIES[type] ? 'enemies' : D.BOSSES[type] ? 'bosses' : 'props'; }
    function entry(type, look) { const t = sets[setOf(type)][type]; return t ? t[look] || t.base || t.p1 || t.s0 || t[Object.keys(t)[0]] : null; }
    /** { img, anims, scale } หรือ null ถ้ายังโหลดไม่เสร็จ (เริ่มโหลดให้) */
    function sprite(type, look) {
        const e = entry(type, look);
        if (!e || !e.atlas) return null;
        const o = image(e.atlas);
        if (o.dead) { const b = sets[setOf(type)][type].base; return b && b !== e ? sprite(type, 'base') : null; } // ร่างวิวัฒนาการโหลดไม่ได้ ใช้ร่างพื้นฐานแทน
        if (!o.ok) return null;
        e.img = o.img; return e;
    }
    function load(type, look) { const e = entry(type, look); return e && e.atlas ? image(e.atlas).done : Promise.resolve(false); }
    function cardUrl(type, look) { const e = entry(type, look); return e && e.card ? ROOT + e.card + V : ''; }
    /** วาดเฟรม r ที่จุดยืน (x, y) · k = px จอต่อ CSS px ของภาพ */
    function draw(c, e, r, x, y, k, flip, sx, sy) {
        const q = k / e.scale, w = r[2] * q * (sx || 1), h = r[3] * q * (sy || 1);
        if (!flip) { c.drawImage(e.img, r[0], r[1], r[2], r[3], x + r[4] * q * (sx || 1), y + r[5] * q * (sy || 1), w, h); return; }
        c.save(); c.translate(x, y); c.scale(-1, 1); c.drawImage(e.img, r[0], r[1], r[2], r[3], r[4] * q * (sx || 1), r[5] * q * (sy || 1), w, h); c.restore();
    }
    /** ย้อมสีทั้ง atlas (ตัวสะท้อน) เก็บไว้ใช้ซ้ำ */
    const tints = new Map();
    function tinted(e, color) {
        const key = e.atlas + color; let t = tints.get(key);
        if (!t) {
            const c = document.createElement('canvas'); c.width = e.img.naturalWidth; c.height = e.img.naturalHeight;
            const g = c.getContext('2d'); g.drawImage(e.img, 0, 0); g.globalCompositeOperation = 'source-atop'; g.globalAlpha = 0.5; g.fillStyle = color; g.fillRect(0, 0, c.width, c.height);
            t = Object.assign({}, e, { img: c }); tints.set(key, t);
            if (tints.size > 14) tints.delete(tints.keys().next().value);
        }
        return t;
    }

    // ---------- ไอคอน (24x24, วาดเอง) ----------
    const P = {
        spicy: '<path d="M19.500 2.500c-2 0-3 1.200-3 3.200C11 5.200 5.600 9 3.200 18.800 12 20.600 19.200 14.600 18.700 7.600c1.100-.7 1.700-1.700 1.700-2.900z"/>',
        sweet: '<path d="M12 6.800a5.200 5.200 0 1 1 0 10.400 5.200 5.200 0 0 1 0-10.400zM6 10.300 1.800 6.800v10.400L6 13.700zm12 0 4.200-3.500v10.400L18 13.700z"/>',
        sour: '<path fill-rule="evenodd" d="M12 2.500a9.500 9.500 0 1 1 0 19 9.500 9.500 0 0 1 0-19zm-.9 3.200a6.400 6.400 0 0 0-4.300 2.500l3.500 2zm1.800 0 .8 4.500 3.500-2a6.400 6.400 0 0 0-4.300-2.500zM5.900 9.800a6.400 6.400 0 0 0 0 4.400l3.600-2.200zm12.200 0-3.600 2.200 3.600 2.200a6.400 6.400 0 0 0 0-4.400zm-7.800 4-3.500 2a6.400 6.400 0 0 0 4.300 2.500zm3.400 0-.8 4.500a6.400 6.400 0 0 0 4.300-2.500z"/>',
        march: '<path d="m8 4 9 8-9 8z"/>', charge: '<path d="M3.500 4.500 11 12l-7.500 7.500zm9 0L20 12l-7.500 7.500z"/>', hold: '<path d="M12 2l8 3v7c0 5-4 8-8 10-4-2-8-5-8-10V5z"/>', retreat: '<path d="M20.500 4.500 13 12l7.500 7.500zm-9 0L4 12l7.500 7.500z"/>',
        heart: '<path d="M12 21 3 12a5.500 5.500 0 0 1 9-6.600A5.500 5.500 0 0 1 21 12z"/>', foe: '<path fill-rule="evenodd" d="M4 2.500 8 6.400h8l4-3.900V13a8 8 0 0 1-16 0zM8.600 10a1.700 1.700 0 1 0 0 3.400 1.700 1.700 0 0 0 0-3.400zm6.800 0a1.700 1.700 0 1 0 0 3.400 1.700 1.700 0 0 0 0-3.400z"/>',
        pause: '<path d="M6 5h4v14H6zm8 0h4v14h-4z"/>', play: '<path d="M7 4.500v15l12.500-7.500z"/>', back: '<path d="M20 11H7.800l5.600-5.600L12 4l-8 8 8 8 1.400-1.400L7.800 13H20z"/>', close: '<path d="m6.400 5 5.600 5.600L17.600 5 19 6.400 13.400 12l5.600 5.600-1.400 1.400-5.600-5.600L6.400 19 5 17.600l5.600-5.600L5 6.400z"/>',
        clock: '<path fill-rule="evenodd" d="M12 2.500a9.500 9.500 0 1 1 0 19 9.500 9.500 0 0 1 0-19zM11 6v6.600l4.600 2.800 1-1.700L13 11.500V6z"/>', skull: '<path fill-rule="evenodd" d="M12 2a9 9 0 0 1 5.500 16.100V21H15v-2h-2v2h-2v-2H9v2H6.500v-2.900A9 9 0 0 1 12 2zM8.500 9a2.200 2.200 0 1 0 0 4.400 2.200 2.200 0 0 0 0-4.400zm7 0a2.200 2.200 0 1 0 0 4.400 2.200 2.200 0 0 0 0-4.400z"/>',
        combo: '<path d="m12 1.500 2.600 6.200 6.600-1.400-3.700 5.700 3.700 5.700-6.600-1.400L12 22.500l-2.600-6.200-6.600 1.400L6.500 12 2.800 6.300l6.600 1.400z"/>', cannon: '<path d="M3 13.500 15 5l4.200 6-9.600 6.700A4.500 4.500 0 1 1 3 13.500zM17.300 3l1.800-1.200 4 5.800-1.700 1.200z"/>', star: '<path d="m12 2 3 6.600 7.200.8-5.400 4.800 1.500 7.100L12 17.700l-6.300 3.600 1.500-7.100L1.800 9.400 9 8.600z"/>',
        coin: '<path fill-rule="evenodd" d="M12 2.500a9.500 9.500 0 1 1 0 19 9.500 9.500 0 0 1 0-19zm0 2.800a6.700 6.700 0 1 0 0 13.400 6.700 6.700 0 0 0 0-13.400zM10.600 8h2.800v8h-2.800z"/>', lock: '<path fill-rule="evenodd" d="M7 10V7.500a5 5 0 0 1 10 0V10h1.500v11h-13V10zm2.500 0h5V7.500a2.500 2.500 0 0 0-5 0z"/>', up: '<path d="M12 4 3.500 17h17z"/>', cart: '<path d="M2 4h20l-1.200 5H3.200zM4 10h2v3h12v-3h2v7h-1.200a2.600 2.600 0 0 1-5.100 0h-3.400a2.600 2.600 0 0 1-5.100 0H4z"/>',
        airhorn: '<path d="M2.500 9.500h5L16 4v16l-8.500-5.500h-5zM18 8.500c1.300 1 2 2.200 2 3.500s-.7 2.500-2 3.500zM8 16l2.400 1.600V21H8z"/>', feast: '<path d="M2 12h20a10 10 0 0 1-6 8v1.500H8V20a10 10 0 0 1-6-8zM7 3c1.600 1.700-1.400 3.300 0 6H5.200C3.800 6.300 6.800 4.700 5.400 3zm5 0c1.600 1.700-1.400 3.300 0 6h-1.800c-1.400-2.700 1.600-4.300.2-6zm5 0c1.600 1.700-1.400 3.300 0 6h-1.800c-1.400-2.700 1.600-4.300.2-6z"/>',
        neon: '<path d="M13.500 1.500 4 13.500h6.500L9 22.500 20 9.500h-7z"/>', rush: '<path d="M9 5h6.500l2 5H21v7h-2a2.800 2.800 0 0 1-5.600 0H10a2.800 2.800 0 0 1-5.500 0H3v-5h6zM1.500 6H7v1.800H1.500zM.5 9H6v1.800H.5z"/>', thread: '<path fill-rule="evenodd" d="M12 3a9 9 0 1 1 0 18 9 9 0 0 1 0-18zm0 3.200a5.800 5.800 0 1 0 0 11.600 5.800 5.800 0 0 0 0-11.600zM11 16h2v6h-2z"/>', decoy: '<path d="M12 1.500a4 4 0 0 1 2.800 6.900L15 10h6.500v2.600H15L17 22h-3l-1.200-5h-1.600L10 22H7l2-9.400H2.500V10H9l.2-1.600A4 4 0 0 1 12 1.500z"/>',
        chilli: '<path d="M19.500 2.500c-2 0-3 1.200-3 3.200C11 5.200 5.600 9 3.200 18.800 12 20.600 19.200 14.600 18.700 7.600c1.100-.7 1.700-1.700 1.700-2.900z"/>', ice: '<path d="M11 2h2v3.800l2.700-1.900 1.100 1.600L13 8.300v2l1.800-1 .3-4.600 2 .1-.2 3.300 3.300-1.900 1 1.700-3.300 1.900 3 1.400-.9 1.800-4.200-2-1.800 1 1.800 1 4.200-2 .9 1.800-3 1.400 3.300 1.900-1 1.700-3.300-1.900.2 3.300-2 .1-.3-4.600-1.800-1v2l3.800 2.800-1.100 1.600-2.700-1.900V22h-2v-3.800l-2.700 1.900-1.100-1.600 3.800-2.800v-2l-1.800 1-.3 4.600-2-.1.2-3.300-3.300 1.900-1-1.700 3.300-1.900-3-1.400.9-1.800 4.200 2 1.800-1-1.800-1-4.200 2-.9-1.800 3-1.400-3.300-1.900 1-1.700 3.300 1.900-.2-3.300 2-.1.3 4.600 1.800 1v-2L7.200 5.500l1.100-1.600L11 5.800z"/>',
        sticky: '<path d="M5 9h14l2 10a3 3 0 0 1-3 2.500H6A3 3 0 0 1 3 19zM7 3h10l1 4.500H6z"/>', fishsauce: '<path d="M10 1.500h4V6l3 4v9.500a2.500 2.500 0 0 1-2.500 2.500h-5A2.500 2.500 0 0 1 7 19.500V10l3-4z"/>', lime: '<path fill-rule="evenodd" d="M12 2.500a9.500 9.500 0 1 1 0 19 9.500 9.500 0 0 1 0-19zm-.9 3.200a6.400 6.400 0 0 0-4.300 2.500l3.500 2zm1.800 0 .8 4.500 3.500-2a6.400 6.400 0 0 0-4.300-2.500zM5.900 9.800a6.400 6.400 0 0 0 0 4.400l3.600-2.200zm12.200 0-3.600 2.200 3.600 2.200a6.400 6.400 0 0 0 0-4.400zm-7.800 4-3.500 2a6.400 6.400 0 0 0 4.300 2.500zm3.400 0-.8 4.500a6.400 6.400 0 0 0 4.300-2.500z"/>', durian: '<path d="m12 1 1.500 3.200L17 2.800l.2 3.500 3.600.3-1.200 3.300 3 2.100-3 2.100 1.200 3.300-3.600.3-.2 3.500-3.500-1.400L12 23l-1.500-3.500L7 20.900l-.2-3.500-3.600-.3 1.200-3.300-3-2.100 3-2.100-1.200-3.300 3.600-.3L7 2.500l3.500 1.700z"/>',
        roof: '<path d="M12 3 1.500 12H5v8h14v-8h3.500z"/>', street: '<path fill-rule="evenodd" d="M7.500 3h9L22 21H2zM11 5v3h2V5zm-.2 5v4h2.400v-4zm-.3 6v4h3v-4z"/>', rear: '<path d="M10 4v5h11v6H10v5l-8-8z"/>',
        market: '<path d="M2 4h20l-1.200 5H3.200zM4 10h2v3h12v-3h2v10H4z"/>', temple: '<path d="M12 1.500 15 7h5l-2 4h2l-1.500 4H17v6H7v-6H5.500L4 11h2L4 7h5z"/>', canal: '<path d="M2 8c3.300-3 5 0 7.500 0S13 5 16 5s3.500 2 6 2v3c-3 0-4-2-6-2s-3.800 3-6.500 3S5 8.800 2 11zm0 7c3.300-3 5 0 7.500 0s3.500-3 6.500-3 3.500 2 6 2v3c-3 0-4-2-6-2s-3.800 3-6.500 3S5 15.800 2 18z"/>', rooftop: '<path d="M12 3 1.500 12H5v8h14v-8h3.500z"/>', night: '<path d="M14.500 2a10 10 0 1 0 7 14.800A9 9 0 0 1 14.500 2z"/>',
        flag: '<path d="M5 2h2v20H5zm3.500 1.500H21l-3.500 4.500L21 12.500H8.500z"/>', tower: '<path d="M6 2h3v2h2V2h2v2h2V2h3v6l-2 2v9h2v3H4v-3h2v-9L4 8V2zM10 14v5h4v-5a2 2 0 0 0-4 0z"/>', calendar: '<path fill-rule="evenodd" d="M6 2h2.500v2h7V2H18v2h3v17H3V4h3zm-.5 7v9.500h13V9z"/>', bag: '<path fill-rule="evenodd" d="M7.500 7V6a4.500 4.500 0 0 1 9 0v1H21l-1 14.500H4L3 7zM10 7h4V6a2 2 0 0 0-4 0z"/>', paw: '<path d="M12 11c3.500 0 6.500 4 6.500 7 0 2-1.500 3-3.200 3-1.300 0-2-.6-3.300-.6s-2 .6-3.300.6c-1.700 0-3.200-1-3.200-3 0-3 3-7 6.500-7zM4.500 8.500a2 2.700 0 1 1 0 5.400 2 2.700 0 0 1 0-5.400zm15 0a2 2.700 0 1 1 0 5.400 2 2.700 0 0 1 0-5.400zM9 3a2.200 3 0 1 1 0 6 2.200 3 0 0 1 0-6zm6 0a2.200 3 0 1 1 0 6 2.200 3 0 0 1 0-6z"/>', trophy: '<path d="M6 2h12v2h4v4a5 5 0 0 1-5 5 6 6 0 0 1-3.500 2.800V18H17v4H7v-4h3.500v-2.200A6 6 0 0 1 7 13a5 5 0 0 1-5-5V4h4zM4.500 6.500V8A2.500 2.500 0 0 0 6 10.300V6.500zm15 0H18v3.800A2.500 2.500 0 0 0 19.500 8z"/>',
        stagger: '<path d="m13 1.500-1.500 7L17 7l-3 5.500 7 1-6.500 2.500 3 6-6-3.500L8 22.500l.5-6L2 17l4.500-4.500L2.500 8l6 1z"/>', heal: '<path d="M9 3h6v6h6v6h-6v6H9v-6H3V9h6z"/>', clan: '<path d="M8 4a3.500 3.500 0 1 1 0 7 3.500 3.500 0 0 1 0-7zm8.500 1a3 3 0 1 1 0 6 3 3 0 0 1 0-6zM1.500 19.500c0-4 3-6.500 6.500-6.500s6.500 2.500 6.500 6.500zm14.500 0c0-2.600-.8-4.600-2.200-6 .8-.4 1.700-.6 2.700-.6 3.300 0 6 2.300 6 6.600z"/>', boss: '<path fill-rule="evenodd" d="M2 4l5 3 5-5 5 5 5-3-1.500 11A9 9 0 0 1 12 22a9 9 0 0 1-8.500-7zm6.500 7.500a1.800 1.800 0 1 0 0 3.600 1.800 1.800 0 0 0 0-3.600zm7 0a1.800 1.800 0 1 0 0 3.600 1.800 1.800 0 0 0 0-3.600z"/>', shield: '<path d="M12 2l8 3v7c0 5-4 8-8 10-4-2-8-5-8-10V5z"/>', rage: '<path d="M12 1.500c1 3.500 6.500 5.600 6.500 12A6.600 6.600 0 0 1 12 22a6.600 6.600 0 0 1-6.500-7.300c0-2.400 1-4 2.300-5.400.3 1.700 1 2.600 2 3.100C9.300 8.500 9.800 4.500 12 1.500z"/>',
        rain: '<path d="M7 13a5 5 0 1 1 1.200-9.900A6 6 0 0 1 19.500 6 3.700 3.700 0 0 1 19 13zm0 2.500h2L7.500 20h-2zm5 0h2L12.500 21h-2zm5 0h2L17.500 20h-2z"/>', dark: '<path d="M14.500 2a10 10 0 1 0 7 14.800A9 9 0 0 1 14.500 2z"/>', train: '<path fill-rule="evenodd" d="M6 2h12a2 2 0 0 1 2 2v12a3 3 0 0 1-3 3l2 3h-3l-1.700-2.500H9.700L8 22H5l2-3a3 3 0 0 1-3-3V4a2 2 0 0 1 2-2zm1 3v5h10V5zm1.500 8a1.500 1.500 0 1 0 0 3 1.500 1.500 0 0 0 0-3zm7 0a1.500 1.500 0 1 0 0 3 1.500 1.500 0 0 0 0-3z"/>', wind: '<path d="M2 7h11a2 2 0 1 0-2-2H8.500A4.500 4.500 0 1 1 13 9.500H2zm0 4.500h16a2 2 0 1 0-2-2h-2.500A4.500 4.500 0 1 1 18 14H2zM2 16h9a3 3 0 1 1-3 3h2.200a.8.800 0 1 0 .8-.8H2z"/>', heat: '<path d="M12 7a5 5 0 1 1 0 10 5 5 0 0 1 0-10zM11 1h2v4h-2zm0 18h2v4h-2zM1 11h4v2H1zm18 0h4v2h-4zM3.500 5 5 3.500l2.800 2.800-1.500 1.500zm12.700 12.700 1.500-1.500L20.500 19 19 20.500zM19 3.500 20.500 5l-2.800 2.800-1.500-1.500zM6.300 16.200l1.500 1.500L5 20.500 3.500 19z"/>',
        shrine: '<path d="M1.500 4h21v3H19v15h-3V12H8v10H5V7H1.500z"/>', sale: '<path fill-rule="evenodd" d="M12 2h9.500v9.500L11.500 22 2 12.500zm5 2.800a2 2 0 1 0 0 4 2 2 0 0 0 0-4z"/>', help: '<path fill-rule="evenodd" d="M12 2a10 10 0 1 1 0 20 10 10 0 0 1 0-20zm0 4c-2.300 0-4 1.500-4.100 3.700h2.400c.1-1 .7-1.600 1.700-1.600s1.600.6 1.600 1.400c0 .7-.4 1.100-1.200 1.700-1.100.8-1.600 1.500-1.600 2.900v.6h2.400v-.4c0-.8.3-1.200 1.200-1.800 1.100-.8 1.700-1.700 1.700-3C16.100 7.400 14.400 6 12 6zm-.1 10a1.400 1.400 0 1 0 0 2.800 1.400 1.400 0 0 0 0-2.800z"/>', rotate: '<path d="M12 4V1l5 4.500L12 10V7a5 5 0 1 0 5 5h3a8 8 0 1 1-8-8z"/>'
    };
    Object.assign(P, { // อะไหล่รถเข็น + พลังตี
        music: '<path d="M20 2v14.500a3.500 3.500 0 1 1-2-3.200V7.300L10 9v9.500a3.500 3.500 0 1 1-2-3.200V5z"/>', musicOff: '<path d="M20 2v12.500L9.600 4.600zM3.400 2 22 20.600 20.600 22l-2.500-2.500a3.500 3.500 0 0 1-4.600-4.600L10 11.400v7.100a3.500 3.500 0 1 1-2-3.200V9.400L2 3.400z"/>',
        sword: '<path d="M20.500 2 21 8 11.800 16.200 7.800 12.200 16 3zM6.500 11.500l6 6-1.800 1.800-2.200-2.200L5 20.600 3.400 19l3.500-3.500-2.200-2.200z"/>',
        wheel: '<path fill-rule="evenodd" d="M12 2a10 10 0 1 1 0 20 10 10 0 0 1 0-20zm0 3a7 7 0 1 0 0 14 7 7 0 0 0 0-14zm-1.200 1.700h2.400v3l2.600-1.500 1.200 2L14.400 12l2.600 1.500-1.200 2-2.600-1.500v3h-2.400v-3l-2.600 1.500-1.200-2L9.600 12 7 10.500l1.200-2 2.600 1.500z"/>',
        gas: '<path fill-rule="evenodd" d="M8 2h8v3h-2v1.500A6 6 0 0 1 19 12v7a3 3 0 0 1-3 3H8a3 3 0 0 1-3-3v-7a6 6 0 0 1 5-5.500V5H8zm4 7.500c-.5 2-3 3-3 5.500a3 3 0 0 0 6 0c0-2.500-2.500-3.500-3-5.500z"/>',
        sign: '<path fill-rule="evenodd" d="M2 4h20v11H2zm5 2.500L6 9H3.800l1.700 1.600-.6 2.300L7 11.600l2.100 1.300-.6-2.300L10.200 9H8zM12 7v1.800h7.500V7zm0 3.700v1.800h5v-1.800zM6 16h2.500v5H6zm9.500 0H18v5h-2.500z"/>',
        pan: '<path d="M1.500 9h14.800l5.200-3.400 1.300 2-5.300 3.500A7.200 7.200 0 0 1 10.500 18h-3A6.500 6.500 0 0 1 1.500 11zM5 2.500c1.500 1.600-1 2.700.2 4.500H3.500C2.300 5.200 4.600 4.200 3.500 2.500zm4.500 0C11 4.100 8.500 5.200 9.700 7H8C6.800 5.200 9.100 4.200 8 2.500z"/>',
        bell: '<path d="M12 2a2 2 0 0 1 2 2v.6A7 7 0 0 1 19 11v5l2 2.500H3L5 16v-5a7 7 0 0 1 5-6.400V4a2 2 0 0 1 2-2zM9.500 20h5a2.500 2.500 0 0 1-5 0z"/>'
    });
    P.barrel = P.cannon; P.portrait = P.rotate; P.cannonball = P.cannon;
    const icon = (name, size, cls) => `<svg class="so-i${cls ? ' ' + cls : ''}" viewBox="0 0 24 24" width="${size || 24}" height="${size || 24}" fill="currentColor" aria-hidden="true">${P[name] || P.star}</svg>`;
    const EL_COLOR = { spicy: '#ff4b2b', sweet: '#ff5fb0', sour: '#ffc21a' };
    const DISH_COLOR = { chilli: '#ff4b2b', ice: '#58d3ff', sticky: '#ffffff', fishsauce: '#ff9d2e', lime: '#b8f23c', durian: '#ffd633' };

    window.SoiArt = { ready, sets, scenes, fps, get cart() { return cart; }, image, cancel, revive, release, loaded, sprite, load, entry, draw, tinted, lookOf, setOf, cardUrl, icon, EL_COLOR, DISH_COLOR, ROOT, V };
})();

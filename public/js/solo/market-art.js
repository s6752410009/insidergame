/**
 * ตลาดนัดไม่มีวันหลับ — ภาพทั้งหมดของเกม: manifest เดียว โหลดเมื่อใช้ คืนหน่วยความจำเมื่อเลิกใช้
 * ไฟล์ที่ยังไม่มี (ยังวาดไม่เสร็จ) ใช้ของแทนตาม manifest.fallback ไม่ขอไฟล์ที่ไม่อยู่ใน ready
 */
(function () {
    'use strict';
    const D = window.MarketDefs, ROOT = '/assets/games/solo/market/', V = '?v=' + encodeURIComponent((window.MARKET_BOOT || {}).build || '');
    const WAITS = [700, 2200, 6000]; // ลองใหม่ห่างขึ้นเรื่อยๆ รวมขอไม่เกิน 4 ครั้งต่อไฟล์
    const sleep = ms => new Promise(ok => setTimeout(ok, ms));
    let M = null, k = 2;
    async function readManifest() {
        for (let n = 0; ; n++) {
            try { const r = await fetch(ROOT + 'manifest.json' + V, { credentials: 'same-origin' }); if (r.ok) { M = await r.json(); k = M.scale || 2; return true; } } catch (e) { /* ลองใหม่ด้านล่าง */ }
            if (n >= 2) return false;
            await sleep(WAITS[n]);
        }
    }
    /** true = พร้อม · false = โหลดรายการภาพไม่ได้ (หน้าเกมโชว์ปุ่มโหลดใหม่) */
    const ready = readManifest();

    // ---------- โหลดไฟล์ ----------
    // o = { img, ok, dead, done } · dead = ขอครบแล้วไม่ได้ ไม่ขออีกจนกว่าจะ revive()
    const cache = new Map(), good = new Map(); // good: ไฟล์ที่ต้องขอซ้ำกว่าจะได้ -> ที่อยู่ที่โหลดได้จริง
    const url = file => good.get(file) || ROOT + file + V;
    /** ภาพในหน้าเว็บที่ขอครั้งแรกไม่ได้: เปลี่ยนไปใช้ที่อยู่ที่โหลดได้ */
    function swap(file, src) { good.set(file, src); document.querySelectorAll('#mk .mk-pic i').forEach(i => { if (i.style.backgroundImage.includes(ROOT + file)) i.style.backgroundImage = `url('${src}')`; }); }
    let again = 0;
    let asked = 0;
    function image(file) {
        let o = cache.get(file);
        if (o) return o;
        let finish, n = 0, src = '';
        o = { img: new Image(), ok: false, dead: false, timer: 0, gone: false, done: new Promise(ok => { finish = ok; }) };
        o.finish = finish; o.img.decoding = 'async';
        const ask = () => { o.timer = 0; asked++; src = ROOT + file + V + (n || again ? `&r=${again}.${n}` : ''); o.img.src = src; };
        o.img.onload = () => { (o.img.decode ? o.img.decode().catch(() => {}) : Promise.resolve()).then(() => { if (!o.gone) { o.ok = true; if (src.includes('&r=')) swap(file, src); finish(true); } }); };
        o.img.onerror = () => { if (o.gone) return; if (n >= WAITS.length) { o.dead = true; finish(false); return; } o.timer = setTimeout(ask, WAITS[n++]); };
        cache.set(file, o); ask();
        return o;
    }
    function drop(file, o) { o.gone = true; clearTimeout(o.timer); o.img.onload = o.img.onerror = null; o.img.removeAttribute('src'); cache.delete(file); o.finish(false); }
    /** เก็บเฉพาะไฟล์ที่ฉากตอนนี้ใช้ (ไฟล์กลางอยู่เสมอ) */
    function release(keep) { const stay = new Set(keep.concat(M.load.always)); [...cache].forEach(([f, o]) => { if (!stay.has(f)) drop(f, o); }); }
    /** เน็ตกลับมา: ขอไฟล์ที่เลิกลองไปแล้วใหม่ · คืนจำนวนไฟล์ */
    function revive() { const dead = [...cache].filter(x => x[1].dead); if (dead.length) again++; dead.forEach(([f, o]) => { drop(f, o); image(f); }); return dead.length; }
    const loaded = () => [...cache].filter(x => x[1].ok).map(x => x[0]);

    // ---------- หยิบภาพ ----------
    const has = (kind, id) => Boolean(M && M.ready[kind] && M.ready[kind].indexOf(id) >= 0);
    const placeId = id => (has('places', id) ? id : M.fallback.place);
    const place = id => M.places[placeId(id)];
    function stall(id, tier) { const s = M.stalls[id]; return has('stalls', id) && s ? { file: s.tiers[tier].file, back: s.tiers[tier].back, front: s.tiers[tier].front, person: s.person } : null; }
    const customer = id => M.people.customer[has('customers', id) ? id : M.ready.customers[hash(id) % M.ready.customers.length]];
    const worker = (staffId, cat) => (staffId && has('staff', staffId) && M.people.staff[staffId]) || M.people.keeper[cat];
    function hash(t) { let h = 7; for (let i = 0; i < t.length; i++) h = (h * 31 + t.charCodeAt(i)) >>> 0; return h; }
    /** วาดเฟรม f = [x, y, w, h, dx, dy] ที่จุดยืน (x, y) ของโลก */
    function draw(c, img, f, x, y, flip, sx, sy) {
        const w = f[2] / k, h = f[3] / k, dx = f[4] / k, dy = f[5] / k;
        if (!flip && !sx) { c.drawImage(img, f[0], f[1], f[2], f[3], x + dx, y + dy, w, h); return; }
        c.save(); c.translate(x, y); c.scale((flip ? -1 : 1) * (sx || 1), sy || sx || 1);
        c.drawImage(img, f[0], f[1], f[2], f[3], dx, dy, w, h); c.restore();
    }

    // ---------- ภาพในหน้าเว็บ (ตัดจากแผ่นเดียวกัน) ----------
    function cut(sheet, f, size, crop) {
        if (!sheet || !f) return `<span class="mk-pic" style="width:${size}px;height:${size}px"></span>`;
        if (!cache.has(sheet.file)) image(sheet.file); // ให้ระบบลองซ้ำดูแลแผ่นที่ใช้เป็นพื้นหลังด้วย
        const z = crop ? size / f[2] : size / Math.max(f[2], f[3]), w = crop ? size : f[2] * z, h = crop ? Math.min(size, f[3] * z) : f[3] * z;
        return `<span class="mk-pic" style="width:${size}px;height:${size}px"><i style="width:${w.toFixed(1)}px;height:${h.toFixed(1)}px;background-image:url('${url(sheet.file)}');background-size:${(sheet.size[0] * z).toFixed(1)}px ${(sheet.size[1] * z).toFixed(1)}px;background-position:${(-f[0] * z).toFixed(1)}px ${(-f[1] * z).toFixed(1)}px"></i></span>`;
    }
    const icon = (name, size) => cut(M.icons, M.icons.frames[name], size || 24);
    const CAT_ICON = { food: 'meatball', drink: 'thaitea', fashion: 'bag', games: 'balloon', service: 'photobooth' };
    /** รูปของแผง · ยังไม่มีรูป = รูปของหมวด พร้อมตัวอักษรแรกของชื่อ กันสับสน */
    function stallPic(id, size) {
        const f = M.stallIcons.frames[id];
        if (f) return cut(M.stallIcons, f, size);
        return `<span class="mk-pic mk-pic--soon" style="width:${size}px;height:${size}px">${cut(M.stallIcons, M.stallIcons.frames[CAT_ICON[D.STALLS[id].cat]], size)}<b style="font-size:${Math.max(10, Math.round(size / 4.6))}px">${D.STALLS[id].name.replace(/^[เแโใไ]/, '').slice(0, 1)}</b></span>`;
    }
    const staffFace = (id, size) => cut(M.facesStaff, M.facesStaff.frames[id], size, true);
    const staffFull = (id, size) => cut(M.facesStaff, M.facesStaff.frames[id], size);
    const custFace = (id, size) => cut(M.facesCustomer, M.facesCustomer.frames[id], size, true);
    /** รูปแผงจริงตามหน้าตา (tier) ประกอบหลัง + หน้า */
    function stallLook(id, tier, size) {
        const s = stall(id, tier);
        if (!s) return stallPic(id, size);
        if (!cache.has(s.file)) image(s.file);
        const t = M.stalls[id].tiers[tier], b = t.back, f = t.front, x0 = Math.min(b[4], f ? f[4] : 1e9), y0 = Math.min(b[5], f ? f[5] : 1e9);
        const x1 = Math.max(b[4] + b[2], f ? f[4] + f[2] : -1e9), y1 = Math.max(b[5] + b[3], f ? f[5] + f[3] : -1e9), z = size / Math.max(x1 - x0, y1 - y0);
        const part = q => `<i style="position:absolute;left:${((q[4] - x0) * z).toFixed(1)}px;top:${((q[5] - y0) * z).toFixed(1)}px;width:${(q[2] * z).toFixed(1)}px;height:${(q[3] * z).toFixed(1)}px;background-image:url('${url(t.file)}');background-size:${(t.size[0] * z).toFixed(1)}px ${(t.size[1] * z).toFixed(1)}px;background-position:${(-q[0] * z).toFixed(1)}px ${(-q[1] * z).toFixed(1)}px"></i>`;
        return `<span class="mk-pic" style="width:${size}px;height:${size}px"><span style="position:relative;display:block;width:${((x1 - x0) * z).toFixed(1)}px;height:${((y1 - y0) * z).toFixed(1)}px">${part(b)}${f ? part(f) : ''}</span></span>`;
    }
    /** แผ่นที่มาทีหลัง (events, cards, duos, stickers, projects ...) · ยังไม่มี = null ให้ผู้เรียกใช้ไอคอนแทน */
    function later(kind, id, size) { const s = M[kind], f = s && s.frames && s.frames[id]; return f ? cut(s, f, size) : null; }

    /** ซุ้มเทศกาล */
    function festPic(id, size) { const s = M.festivals && M.festivals.sets && M.festivals.sets[id]; return s && s.frames.arch ? cut(s, s.frames.arch, size) : null; }

    window.MarketArt = { festPic, ready, ROOT, V, image, release, revive, loaded, has, place, placeId, stall, customer, worker, draw, icon, stallPic, stallLook, staffFace, staffFull, custFace, later, cut, get m() { return M; }, get asked() { return asked; } };
})();

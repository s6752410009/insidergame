/** ตัวโหลดภาพของศึกปากซอย: ไฟล์เสียต้องลองใหม่แบบจำกัด, หยุดเมื่อออกจากศึก, manifest ลองใหม่, คืนหน่วยความจำภาพที่ไม่ใช้ */
const assert = require('assert'), fs = require('fs'), path = require('path'), vm = require('vm');
const root = path.join(__dirname, '..', 'public'), code = fs.readFileSync(path.join(root, 'js/solo/soi-art.js'), 'utf8');
const manifest = JSON.parse(fs.readFileSync(path.join(root, 'assets/games/solo/soi/manifest.json'), 'utf8')), D = require('../public/js/solo/soi-defs');

function world({ broken = () => false, manifestFails = 0 } = {}) {
    let now = 0, seq = 0; const timers = new Map(), asked = {}; let manifests = 0;
    const setTimeout = (fn, ms) => { timers.set(++seq, { at: now + (ms || 0), fn }); return seq; };
    class Image { constructor() { this.naturalWidth = this.naturalHeight = 10; } set src(v) { this.url = v; if (!v) return; const f = v.split('/soi/')[1].split('?')[0]; asked[f] = (asked[f] || 0) + 1; setTimeout(() => { if (broken(f)) this.onerror && this.onerror(); else this.onload && this.onload(); }, 10); } get src() { return this.url; } }
    const window = { SoiDefs: D, SOI_BOOT: { build: 't' }, addEventListener() {} };
    vm.runInNewContext(code, { window, Image, setTimeout, clearTimeout: id => timers.delete(id), encodeURIComponent, document: { createElement: () => ({ getContext: () => ({ drawImage() {}, fillRect() {} }) }) }, fetch: async () => { manifests++; if (manifests <= manifestFails) throw new Error('net'); return { ok: true, json: async () => manifest }; } });
    const settle = async () => { for (let i = 0; i < 12; i++) await Promise.resolve(); };
    const run = async ms => { const end = now + ms; await settle(); for (;;) { const next = [...timers].filter(x => x[1].at <= end).sort((a, b) => a[1].at - b[1].at)[0]; if (!next) break; now = next[1].at; timers.delete(next[0]); next[1].fn(); await settle(); } now = end; };
    return { A: window.SoiArt, asked, run, manifests: () => manifests };
}
(async () => {
    const sky = manifest.scenes.items.market.sky.file, dog = manifest.sets.units.items.dog.base.atlas;
    // ไฟล์เดียวเสีย: ขอรวมไม่เกิน 3 ครั้ง ต่อให้ถูกเรียกทุกเฟรม และรอนานขึ้นทุกครั้ง
    let w = world({ broken: f => f === sky || f === dog }); await w.run(100); let done = null; w.A.image(sky).done.then(v => { done = v; });
    await w.run(400); assert.equal(w.asked[sky], 1, 'ต้องเว้นช่วงก่อนลองใหม่');
    for (let i = 0; i < 600; i++) { w.A.image(sky); w.A.sprite('dog', 'base'); await w.run(16); }
    assert.equal(w.asked[sky], 3, 'ฉากที่เสียต้องขอไม่เกิน 3 ครั้ง ได้ ' + w.asked[sky]); assert.equal(w.asked[dog], 3, 'ตัวละครที่เสียต้องขอไม่เกิน 3 ครั้ง ได้ ' + w.asked[dog]); assert.equal(done, false); assert.equal(w.A.image(sky).dead, true);
    // ออกจากศึกระหว่างรอ: ไม่ขอต่อ
    w = world({ broken: f => f === sky }); await w.run(100); w.A.image(sky); await w.run(50); w.A.cancel(); await w.run(20000); assert.equal(w.asked[sky], 1, 'ออกแล้วต้องหยุดลองใหม่');
    // เริ่มศึกใหม่ = ให้โอกาสไฟล์ที่เคยเสียอีกรอบ
    let bad = true; w = world({ broken: f => bad && f === sky }); await w.run(100); w.A.image(sky); await w.run(20000); bad = false; w.A.revive(); w.A.image(sky); await w.run(100); assert.equal(w.A.image(sky).ok, true, 'เน็ตกลับมาแล้วต้องโหลดได้');
    // ร่างวิวัฒนาการเสีย: ใช้ร่างพื้นฐานแทน
    const evo = manifest.sets.units.items.dog.A.atlas; w = world({ broken: f => f === evo }); await w.run(100); w.A.load('dog', 'A'); await w.run(20000); w.A.sprite('dog', 'A'); await w.run(100); assert.equal(w.A.sprite('dog', 'A').atlas, dog, 'ร่างเสียต้องถอยไปร่างพื้นฐาน');
    // manifest: ลองใหม่แล้วได้ / เสียตลอดต้องบอกว่าไม่สำเร็จ
    w = world({ manifestFails: 2 }); let ok = null; w.A.ready.then(v => { ok = v; }); await w.run(20000); assert.equal(ok, true); assert.ok(w.A.cardUrl('dog', 'base'));
    w = world({ manifestFails: 99 }); ok = null; w.A.ready.then(v => { ok = v; }); await w.run(60000); assert.equal(ok, false, 'manifest เสียต้องรู้ผล'); assert.equal(w.manifests(), 3);
    // คืนหน่วยความจำ: เหลือเฉพาะภาพที่ด่านนี้ใช้
    w = world(); await w.run(100); for (const id of ['dog', 'cat', 'goat']) w.A.load(id, 'base'); w.A.image(sky); await w.run(100); const cat = w.A.sprite('cat', 'base'); w.A.tinted(cat, '#f00');
    w.A.release([dog, sky]); assert.deepEqual(w.A.loaded().sort(), [dog, sky].sort()); assert.equal(cat.img, undefined, 'ต้องไม่เหลือตัวชี้ไปที่ภาพเก่า'); await w.run(100); assert.equal(w.A.sprite('cat', 'base'), null); await w.run(100); assert.ok(w.A.sprite('cat', 'base'), 'ต้องใช้อีกเมื่อไรก็โหลดใหม่ได้');
    console.log('soi art: ok');
})().catch(e => { console.error('soi art ไม่ผ่าน:', e.message); process.exit(1); });

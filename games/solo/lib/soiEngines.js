/**
 * ศึกปากซอย — เครื่องเกมหลายรุ่น
 *
 * แก้เลือด/ความเร็ว/ราคานิดเดียว รอบที่เล่นด้วยเลขเดิมก็เล่นซ้ำไม่ตรงแล้ว · รุ่น = แฮชของไฟล์ด้านล่าง (ไม่ต้องตั้งเลขเอง)
 * ไฟล์รุ่นก่อนๆ ที่เคยเปิดให้เล่นอยู่ใน public/js/solo/soi-engines/<รุ่น>/ : server ใช้ตรวจผลที่ค้างส่ง หน้าเว็บใช้เล่นศึกที่ค้างต่อ
 * เก็บรุ่นปัจจุบันก่อน deploy: npm run soi:keep-engine (scripts/smoke-soi-save.js เตือนถ้าลืม)
 */
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const NAMES = ['defs', 'stages', 'core', 'progress'], FILES = NAMES.map(n => `soi-${n}.js`);
const HOME = path.join(__dirname, '..', '..', '..', 'public', 'js', 'solo');
const ARCHIVE = process.env.SOI_ENGINE_ARCHIVE || path.join(HOME, 'soi-engines');

function versionOf(dir) {
    const h = crypto.createHash('sha256');
    FILES.forEach(f => h.update(fs.readFileSync(path.join(dir, f))));
    return h.digest('hex').slice(0, 12);
}
function open(dir, ver) {
    const [D, S, C, P] = FILES.map(f => require(path.join(dir, f)));
    return { ver, D, S, C, P };
}
const current = open(HOME, versionOf(HOME));
const loaded = new Map([[current.ver, current]]);
/** รุ่นก่อนๆ ที่ยังมีไฟล์ */
function older() { try { return fs.readdirSync(ARCHIVE).filter(n => /^[0-9a-f]{12}$/.test(n) && n !== current.ver); } catch (e) { return []; } }
const kept = older();
/** เครื่องรุ่นนี้ หรือ null ถ้าไม่มีแล้ว · โหลดเมื่อใช้ครั้งแรก */
function get(ver) {
    if (!loaded.has(ver)) {
        if (typeof ver !== 'string' || !kept.includes(ver)) return null;
        try { loaded.set(ver, open(path.join(ARCHIVE, ver), ver)); } catch (error) { console.error(`[solo] soi engine ${ver}:`, error.message); return null; }
    }
    return loaded.get(ver);
}
module.exports = { current, older: kept, get, versionOf, FILES, HOME, ARCHIVE };

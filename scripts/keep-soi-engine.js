#!/usr/bin/env node
/**
 * เก็บเครื่องเกมศึกปากซอยรุ่นปัจจุบันไว้ใน public/js/solo/soi-engines/<รุ่น>/ ก่อน deploy
 * เหลือไว้: รุ่นปัจจุบัน + รุ่นล่าสุดที่ขึ้น origin/main แล้ว (รวมไม่เกิน KEEP) · รุ่นที่เก็บระหว่างจูนแต่ไม่เคยขึ้นจริงถูกลบ
 */
const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');
const { current, FILES, HOME } = require('../games/solo/lib/soiEngines');

const KEEP = 4, DIR = path.join(HOME, 'soi-engines'), LIST = path.join(DIR, 'versions.json');
const git = (...args) => execFileSync('git', args, { cwd: HOME, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
/** หยุดก่อนแตะไฟล์ใดๆ: ไม่รู้แน่ว่าปล่อยรุ่นไหนไปแล้ว = ห้ามลบ */
function stop(why) { console.error(`soi:keep-engine หยุด ยังไม่ได้แก้อะไร: ${why}`); process.exit(1); }

/** รุ่นที่ขึ้น origin/main แล้ว (ดึงของล่าสุดมาก่อนเสมอ) · ยังไม่เคยเก็บเลย = [] */
function releasedVersions() {
    const file = 'public/js/solo/soi-engines/versions.json';
    try { git('fetch', '--quiet', 'origin', '+refs/heads/main:refs/remotes/origin/main'); } catch (e) { return stop(`ดึง origin/main ไม่ได้ (${String(e.stderr || e.message).trim().split('\n')[0]})`); }
    let list;
    try {
        if (!git('ls-tree', '--full-tree', '--name-only', 'refs/remotes/origin/main', '--', file).trim()) return [];
        list = JSON.parse(git('show', `refs/remotes/origin/main:${file}`));
    } catch (e) { return stop(`อ่านรายชื่อรุ่นใน origin/main ไม่ได้ (${file})`); }
    return Array.isArray(list) && list.length && list.every(v => /^[0-9a-f]{12}$/.test(v)) ? list : stop(`รายชื่อรุ่นใน origin/main ผิดรูปแบบ (${file})`);
}
const keep = releasedVersions().filter(v => v !== current.ver).slice(1 - KEEP), gone = keep.filter(v => !FILES.every(f => fs.existsSync(path.join(DIR, v, f))));
if (gone.length) stop(`ไม่มีไฟล์ของรุ่นที่ปล่อยไปแล้ว ${gone.join(', ')} ให้ merge origin/main ก่อน`);
keep.push(current.ver);
fs.mkdirSync(path.join(DIR, current.ver), { recursive: true });
FILES.forEach(f => fs.copyFileSync(path.join(HOME, f), path.join(DIR, current.ver, f)));
fs.readdirSync(DIR).filter(n => /^[0-9a-f]{12}$/.test(n) && !keep.includes(n)).forEach(n => fs.rmSync(path.join(DIR, n), { recursive: true }));
fs.writeFileSync(LIST, JSON.stringify(keep) + '\n');
console.log('soi engines:', keep.join(', '));

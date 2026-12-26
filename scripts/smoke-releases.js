/**
 * เลขเวอร์ชันมีที่มาเดียว: config/releases.js ตรงกับ package.json และ CHANGELOG.md
 * และหน้าแรก หน้าตั้งค่า หน้าแอดมิน แสดงเวอร์ชันล่าสุดจากรายการนั้น
 * รัน: node scripts/smoke-releases.js
 */
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { releases, thaiDate } = require('../config/releases');

const read = file => fs.readFileSync(path.join(__dirname, '..', file), 'utf8');
const number = version => version.split('.').reduce((sum, part) => sum * 1000 + Number(part), 0);

const [latest] = releases;
assert.equal(latest.version, JSON.parse(read('package.json')).version, 'package.json ต้องตรงกับเวอร์ชันบนสุด');
assert.equal(latest.version, JSON.parse(read('package-lock.json')).version, 'package-lock.json ต้องตรงกัน');
const heading = read('CHANGELOG.md').match(/^## (\S+) — (\S+)/m);
assert.deepEqual([heading[1], heading[2]], [latest.version, latest.date], 'CHANGELOG.md หัวข้อบนสุดต้องตรงกัน');

for (const [index, release] of releases.entries()) {
    assert.match(release.version, /^\d+\.\d+\.\d+$/);
    assert(release.title, release.version + ' ต้องมีชื่อ');
    assert(!release.date || /^\d{4}-\d\d-\d\d$/.test(release.date), release.version + ' วันที่');
    const older = releases[index + 1];
    if (!older) continue;
    assert(number(release.version) > number(older.version), `${release.version} ต้องใหม่กว่า ${older.version}`);
    if (release.date && older.date) assert(release.date >= older.date, `${release.version} วันที่ย้อนกลับ`);
}
for (const release of releases.slice(0, 3)) assert(release.items?.length, release.version + ' ต้องบอกว่าเปลี่ยนอะไร');
assert.equal(thaiDate('2026-12-09'), '9 ธ.ค. 2569');
assert.equal(thaiDate(), '');

for (const view of ['lobby', 'settings', 'admin']) {
    const source = read(`views/${view}.ejs`);
    assert(source.includes('releases'), `views/${view}.ejs ต้องใช้รายการร่วม`);
    assert(!/>v?\d+\.\d+\.\d+(?: ·|<)/.test(source), `views/${view}.ejs มีเลขเวอร์ชันเขียนมือ`);
}
console.log(`Releases: OK (${releases.length} versions, latest ${latest.version})`);

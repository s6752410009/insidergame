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
let released = [];
try { released = JSON.parse(execFileSync('git', ['show', 'origin/main:public/js/solo/soi-engines/versions.json'], { cwd: HOME, stdio: ['ignore', 'pipe', 'ignore'] })); } catch (e) { /* ยังไม่เคยเก็บ */ }
const keep = released.filter(v => v !== current.ver && fs.existsSync(path.join(DIR, v))).slice(1 - KEEP).concat(current.ver);
fs.mkdirSync(path.join(DIR, current.ver), { recursive: true });
FILES.forEach(f => fs.copyFileSync(path.join(HOME, f), path.join(DIR, current.ver, f)));
fs.readdirSync(DIR).filter(n => /^[0-9a-f]{12}$/.test(n) && !keep.includes(n)).forEach(n => fs.rmSync(path.join(DIR, n), { recursive: true }));
fs.writeFileSync(LIST, JSON.stringify(keep) + '\n');
console.log('soi engines:', keep.join(', '));

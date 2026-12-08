#!/usr/bin/env node
'use strict';
// ตัวแบ่งเรื่องเป็นการ์ด/บับเบิล (public/js/mysteryText.js) — ใช้ทั้งเบราว์เซอร์และ Node
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const { nameCores, splitStory } = require('../public/js/mysteryText');

const norm = t => String(t).trim().split(/\s+/).filter(Boolean).join(' ');
const hasQuote = t => /["“”]/.test(t);
let checks = 0;

assert.deepStrictEqual(nameCores('ป้าบุญ'), ['บุญ']); checks += 1;
assert.deepStrictEqual(nameCores('คุณ'), []); checks += 1;
assert.deepStrictEqual(nameCores('ป้า'), []); checks += 1;
assert.deepStrictEqual(nameCores('ภัทร ศรีธาราวงศ์'), ['ภัทร']); checks += 1;
assert.deepStrictEqual(nameCores('นายแพทย์กิตติ วรเวช'), ['กิตติ']); checks += 1;
assert.deepStrictEqual(nameCores(''), []); checks += 1;
assert.deepStrictEqual(nameCores('ก'), []); checks += 1;
assert.deepStrictEqual(nameCores('อาจารย์ปกรณ์'), ['ปกรณ์']); checks += 1;
assert.deepStrictEqual(nameCores('คุณนายแพรวา'), ['แพรวา']); checks += 1;
// ชื่อพยางค์เดียว "ลี่" ซ่อนอยู่ในคำทั่วไป ("เปลี่ยน") → ไม่ใช้จับคู่
assert.deepStrictEqual(nameCores('เจ๊ลี่'), []); checks += 1;
assert(splitStory('เธอเปลี่ยนใจกลางคัน', [{ id: 'li', name: 'เจ๊ลี่' }]).every(x => x.personId === null), 'one-letter core never matches'); checks += 1;

function checkSplit(text, people, label) {
  const chunks = splitStory(text, people);
  assert(Array.isArray(chunks) && chunks.length >= 1, `${label}: at least one chunk`);
  assert.strictEqual(chunks.map(c => c.text).join(' '), norm(text), `${label}: chunks rejoin to the normalized text`);
  for (const c of chunks) {
    assert(c.text.trim().length > 0, `${label}: empty chunk`);
    assert(c.text.length <= 160 || hasQuote(c.text), `${label}: chunk of ${c.text.length} chars without a quote: ${c.text.slice(0, 40)}`);
    assert(c.personId === null || people.some(p => p.id === c.personId), `${label}: personId is a known person`);
  }
  // ห้ามตัดกลางเครื่องหมายคำพูด: ทุกชิ้นมี " เป็นจำนวนคู่
  if (((text.match(/"/g) || []).length % 2) === 0) {
    for (const c of chunks) assert(((c.text.match(/"/g) || []).length % 2) === 0, `${label}: chunk cuts inside a quote: ${c.text.slice(0, 60)}`);
  }
  checks += 2 + chunks.length;
  return chunks;
}

const seedDir = path.join(__dirname, '..', 'data', 'mystery', 'seed');
let seeds = 0;
let matched = 0;
for (const file of fs.readdirSync(seedDir).filter(f => f.endsWith('.json'))) {
  const c = JSON.parse(fs.readFileSync(path.join(seedDir, file), 'utf8'));
  const people = c.characters.concat(c.witnesses).map(p => ({ id: p.id, name: p.name }));
  const texts = [['intro', c.intro]].concat(c.chapters.map((ch, i) => ['chapter' + (i + 1), ch.narration]), [['solution', c.solution.explanation]]);
  for (const [k, t] of texts) {
    const chunks = checkSplit(t, people, `${file}/${k}`);
    if (k === 'intro') assert(chunks.length >= 3, `${file}/intro: becomes several story cards (${chunks.length})`);
    matched += chunks.filter(x => x.personId).length;
  }
  seeds += 1;
}
assert(seeds >= 7, 'all seed cases checked');
assert(matched > 10, `seed chunks match people (${matched})`);

const phat = splitStory('เช้าวันนั้น ภัทร เดินเข้าห้องหนังสือ แล้วพบว่าประตูกระจกเปิดค้างอยู่', [{ id: 'mint', name: 'มิ้นท์' }, { id: 'phat', name: 'ภัทร ศรีธาราวงศ์' }]);
assert.strictEqual(phat[0].personId, 'phat'); checks += 1;
// หน้าของชิ้น = คนที่ถูกพูดถึงก่อนในข้อความ ไม่ใช่คนแรกในรายชื่อ
const order = splitStory('ดาวนั่งกอดเข่าร้องไห้อยู่หน้าประตู ส่วนก้องจ้องปล่องควันไม่วางตา', [{ id: 'kong', name: 'ก้อง' }, { id: 'dao', name: 'ดาว' }]);
assert.strictEqual(order[0].personId, 'dao'); checks += 1;
const boon = splitStory('ทุกคนรู้ดีว่าเธอติดบุญคุณเจ้าของบ้านมานานหลายปี', [{ id: 'aunt', name: 'ป้า' }]);
assert(boon.every(x => x.personId === null), 'prefix-only name never matches'); checks += 1;
// คำพูดยาวไม่ถูกตัดกลาง
const quote = 'ก่อนหน้านั้น ' + '"' + Array.from({ length: 30 }, (_, i) => 'คำพูด' + i).join(' ') + '"' + ' จบ';
const q = checkSplit(quote, [], 'long-quote');
assert(q.some(x => x.text.length > 160 && x.text.includes('"คำพูด0') && x.text.includes('คำพูด29"')), 'a long quote stays in one chunk');
assert.deepStrictEqual(splitStory('   ', []), []); checks += 1;

console.log(`mystery text ok (${seeds} seeds, ${checks} checks)`);

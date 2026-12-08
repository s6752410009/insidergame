#!/usr/bin/env node
/** ปริศนาฆาตกรรม: โครงคดี ตัวตรวจคดี คดีตั้งต้นทุกคดี และมุมมองสาธารณะที่ไม่หลุดความลับ */
const assert = require('node:assert/strict');
const S = require('../games/mystery/caseSchema');

let checks = 0;
const ok = (c, m) => { assert.ok(c, m); checks += 1; };
const clone = obj => JSON.parse(JSON.stringify(obj));

// ค่าคงที่
ok(S.CHARACTER_COUNT === 5 && S.WITNESS_COUNT === 3 && S.CHAPTER_COUNT === 3, 'count constants');
ok(S.NARRATION_MAX === 700 && S.CLUE_MAX === 220, 'length constants');

// คดีตั้งต้น
const seeds = S.loadSeedCases();
ok(Array.isArray(seeds) && seeds.length >= 7, `at least 7 seed cases load (got ${seeds.length})`);
for (const seed of seeds) {
    const result = S.validateCase(seed);
    ok(result.ok === true, `seed ${seed.id} is valid: ${result.errors.join(' | ')}`);
    ok(['classic', 'comedy', 'ghost'].includes(seed.tone), `seed ${seed.id} tone`);
}
ok(new Set(seeds.map(s => s.id)).size === seeds.length, 'seed ids unique');
for (const tone of S.TONES) ok(seeds.some(s => s.tone === tone), `at least one ${tone} seed`);

const manor = seeds.find(s => s.id === 'seed-manor');
ok(manor, 'manor seed present');

// คดีเสียต้องโดนจับพร้อมบอกปัญหา
function expectError(label, mutate, prefix) {
    const broken = clone(manor);
    mutate(broken);
    const result = S.validateCase(broken);
    ok(result.ok === false, `${label}: rejected`);
    ok(result.errors.some(e => e.startsWith(prefix)), `${label}: error starts with "${prefix}" (got: ${result.errors.join(' | ')})`);
}
expectError('two killers', c => {
    c.characters.find(ch => !ch.isKiller).isKiller = true;
}, 'killer: expected exactly 1 ');
expectError('four characters', c => {
    const idx = c.characters.findIndex(ch => !ch.isKiller);
    c.characters.splice(idx, 1);
}, 'characters: expected 5, got 4');
expectError('two chapters', c => { c.chapters.pop(); }, 'chapters: expected 3, got 2');
expectError('keyClue points to a private clue', c => {
    const priv = Object.values(c.chapters[0].privateClues)[0];
    c.solution.keyClueIds = [priv.id];
}, 'solution.keyClueIds: keyClue "manor-1-');
expectError('privateClues key is nobody', c => {
    c.chapters[1].privateClues.nobody = { id: 'zz-nobody', text: 'มีคนแปลกหน้าเดินผ่าน' };
}, 'chapters[1].privateClues: "nobody" is not a character or witness id');
expectError('narration 701 chars', c => { c.chapters[2].narration = 'ก'.repeat(701); }, 'chapters[2].narration: longer than 700');
expectError('title with no Thai', c => { c.title = 'The Manor Dinner'; }, 'thai: title has no Thai script');
expectError('clue over 220 chars', c => { c.chapters[0].publicClues[0].text = 'ข'.repeat(221); }, 'chapters[0].publicClues[0]: clue longer than 220');
expectError('duplicate clue id', c => { c.chapters[1].publicClues[0].id = c.chapters[0].publicClues[0].id; }, 'chapters[1].publicClues[0]: duplicate clue id "manor-1a"');
expectError('killerId mismatch', c => {
    c.solution.killerId = c.characters.find(ch => !ch.isKiller).id;
}, 'solution.killerId: does not match the killer');
expectError('duplicate keyClueIds', c => {
    c.solution.keyClueIds.push(c.solution.keyClueIds[0]);
}, 'solution.keyClueIds: duplicate keyClue "manor-1a"');
ok(S.validateCase(null).ok === false, 'null is rejected');
ok(S.validateCase('nope').ok === false, 'string is rejected');

// มุมมองสาธารณะ
const view = S.publicView(manor);
const text = JSON.stringify(view);
for (const word of ['isKiller', 'motive', 'secret', 'solution', 'privateClues', 'explanation']) {
    ok(!text.includes(word), `publicView has no "${word}"`);
}
for (const ch of manor.characters) {
    ok(!text.includes(ch.secret) && !text.includes(ch.motive), `publicView hides ${ch.id} secret and motive`);
}
const privateTexts = manor.chapters.flatMap(ch => Object.values(ch.privateClues).map(c => c.text));
ok(privateTexts.every(t => !text.includes(t)), 'publicView hides private clue text');
ok(view.intro === manor.intro, 'publicView keeps intro');
ok(view.characters.length === 5 && view.characters.every(c => Object.keys(c).sort().join() === 'alibi,id,name,publicBio,role'), 'character fields');
ok(view.witnesses.length === 3 && view.witnesses.every(w => Object.keys(w).sort().join() === 'id,name,publicBio,role'), 'witness fields');
const allPublic = manor.chapters.flatMap((ch, i) => ch.publicClues.map(c => ({ chapter: i + 1, id: c.id, text: c.text })));
assert.deepEqual(view.clues, allPublic); checks += 1;
ok(S.publicView(manor, { upToChapter: 1 }).clues.every(c => c.chapter === 1), 'upToChapter 1 keeps chapter 1 only');
ok(S.publicView(manor, { upToChapter: 1 }).clues.length === manor.chapters[0].publicClues.length, 'upToChapter 1 count');

// ทุกคดี: กุญแจไขคดีอยู่ในเบาะแสสาธารณะ และบทที่ 1 ยังไม่มีครบทุกกุญแจ
for (const seed of seeds) {
    const pub = new Set(S.publicView(seed).clues.map(c => c.id));
    ok(seed.solution.keyClueIds.every(id => pub.has(id)), `${seed.id} key clues are public`);
    const ch1 = new Set(S.publicView(seed, { upToChapter: 1 }).clues.map(c => c.id));
    ok(!seed.solution.keyClueIds.every(id => ch1.has(id)), `${seed.id} chapter 1 public clues do not contain every key clue`);
    ok(seed.chapters.slice(1).some(ch => ch.publicClues.some(c => seed.solution.keyClueIds.includes(c.id))), `${seed.id} later chapters hold key clues`);
}

console.log(`MYSTERY_CASES OK (${checks} checks)`);

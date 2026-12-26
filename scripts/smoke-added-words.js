'use strict';
// คำที่แอดมินเพิ่ม: อยู่ในโฟลเดอร์ข้อมูล รอดการ deploy รวมกับชุดคำในโปรแกรมโดยไม่ซ้ำ และไม่มีใครเขียนลงโฟลเดอร์โปรแกรม
//   node scripts/smoke-added-words.js
require('./isolateTestData');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { execFileSync } = require('node:child_process');

const ROOT = path.join(__dirname, '..'), FILE = path.join(process.env.GAME_DATA_DIR, 'addedWords.json');
let checks = 0;
const ok = (value, label) => { assert.ok(value, label); checks++; };
const same = (actual, expected, label) => { assert.deepEqual(actual, expected, label); checks++; };
const files = ['data/gameSettings.json', ...fs.readdirSync(path.join(ROOT, 'words')).filter(name => name.endsWith('.csv')).map(name => 'words/' + name)];
const program = () => Object.fromEntries(files.map(name => [name, fs.readFileSync(path.join(ROOT, name), 'utf8')]));
const before = program(), folder = fs.readdirSync(path.join(ROOT, 'words')).sort();
const twice = words => words.filter((word, index) => words.indexOf(word) !== index);

async function main() {
    const start = () => require('./appTestServer')({ GAME_DATA_DIR: process.env.GAME_DATA_DIR });
    let app = await start();
    try {
        let admin = await app.admin();
        const words = async list => (await admin.ask('admin_getWords', { wordFile: list })).words;
        const builtIn = await words('famille');
        ok(builtIn.length > 100, 'the built-in list is there');
        const added = await admin.ask('admin_addWords', { wordFile: 'famille', words: ['คำทดสอบหนึ่ง', '  คำทดสอบสอง ', builtIn[0], 'คำทดสอบหนึ่ง', '', 'คำทดสอบสาม', 'คำทดสอบสี่'] });
        same([added.success, added.addedCount, added.total], [true, 4, builtIn.length + 4], 'only new words count: ' + added.error);
        same((await admin.ask('admin_addWords', { wordFile: 'famille', words: ['คำทดสอบสอง'] })).addedCount, 0, 'adding a word twice does nothing');
        same(await words('famille'), [...builtIn, 'คำทดสอบหนึ่ง', 'คำทดสอบสอง', 'คำทดสอบสาม', 'คำทดสอบสี่'], 'they join the built-in list');
        same((await admin.ask('admin_getGameSettings', {})).insiderWordCount, builtIn.length + 4, 'and the count on the page');
        ok((await admin.ask('admin_saveSettings', { insider: { wordFile: 'famille' } })).success, 'the other settings can be saved');
        same(files.filter(name => program()[name] !== before[name]), [], 'nothing in the program folder is written');
        same((await admin.ask('admin_addWords', { wordFile: 'no-such-list', words: ['x'] })).success, false, 'an unknown list is refused');

        // deploy = โฟลเดอร์โปรแกรมใหม่ เหลือแค่โฟลเดอร์ข้อมูล · ระหว่างนั้นคำหนึ่งอาจถูกใส่ในชุดคำของโปรแกรมแล้ว
        await app.stop();
        const saved = JSON.parse(fs.readFileSync(FILE, 'utf8'));
        saved.famille.push(builtIn[5]);
        fs.writeFileSync(FILE, JSON.stringify(saved));
        app = await start();
        admin = await app.admin();
        const later = await words('famille');
        same([later.length, twice(later)], [builtIn.length + 4, []], 'after a restart they are still there, each one once');

        // ไฟล์เสีย: เกมยังมีคำเล่น และของเดิมยังอยู่ให้คนดู
        fs.writeFileSync(FILE, '{"famille": ["คำ');
        same((await words('famille')).length, builtIn.length, 'an unreadable file leaves the built-in words');
        ok((await admin.ask('admin_addWords', { wordFile: 'famille', words: ['คำใหม่'] })).success && fs.readFileSync(FILE + '.broken', 'utf8').includes('คำ'), 'and is put aside, not overwritten');
        same((await words('famille')).length, builtIn.length + 1, 'new words can be added again');
        same((await admin.ask('admin_addWords', { wordFile: 'famille', words: ['บรรทัดหนึ่ง\nบรรทัดสอง'] })).addedCount, 2, 'a pasted list with one word per line works too');
    } finally { await app.stop(); }

    // โฟลเดอร์ข้อมูลเขียนไม่ได้: เว็บเปิดได้ แอดมินเห็นว่าบันทึกไม่ลง ไม่แอบเขียนลงโฟลเดอร์โปรแกรม
    const locked = path.join(process.env.GAME_DATA_DIR, 'locked');
    fs.mkdirSync(locked, { mode: 0o500 });
    const told = execFileSync(process.execPath, ['-e', `
        const manager = require('./managers/gameSettingsManager'), tell = work => { try { work(); return 'saved'; } catch (error) { return 'refused'; } };
        console.log(JSON.stringify([manager.getSettings().modes.insider.defaultMaxPlayers > 0, tell(() => manager.updateSettings({ insider: { wordFile: 'famille' } })), tell(() => manager.addWordsToFile('famille', ['คำทดสอบ']))]));
    `], { cwd: ROOT, env: { ...process.env, GAME_DATA_DIR: locked }, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] });
    same(JSON.parse(told.trim().split('\n').at(-1)), [true, 'refused', 'refused'], 'a data folder that cannot be written is reported');
    same([program(), fs.readdirSync(path.join(ROOT, 'words')).sort()], [before, folder], 'and the program folder is still untouched');
    console.log(`Added words: ${checks} checks passed`);
}

main().catch(error => { console.error(error); process.exitCode = 1; }).finally(() => {
    // เทสต์ที่ตกต้องไม่ทิ้งคำทดสอบไว้ในโปรแกรม
    const now = program();
    files.filter(name => now[name] !== before[name]).forEach(name => fs.writeFileSync(path.join(ROOT, name), before[name]));
    fs.readdirSync(path.join(ROOT, 'words')).filter(name => !folder.includes(name)).forEach(name => fs.rmSync(path.join(ROOT, 'words', name)));
});

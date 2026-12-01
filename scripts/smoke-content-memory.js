#!/usr/bin/env node
/** โจทย์ไม่ซ้ำในวงเดิมแม้เปลี่ยนห้อง · จำข้ามรีสตาร์ต · Spyfall ไม่เหลือตัวเลือกน้อยจนเดาได้ */
require('./isolateTestData');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const { spawnSync } = require('node:child_process');
const { dataFile } = require('../managers/dataPaths');
const memory = require('../managers/contentMemory');
const settings = require('../managers/gameSettingsManager');
const undercover = require('../games/undercoverEngine');
const spyfall = require('../games/spyfallEngine');

const people = ids => ids.map(id => ({ playerId: id, name: id, socketId: 'socket-' + id }));
const newRoom = (gameMode, ids) => ({ roomId: 'r' + Math.random(), settings: { gameMode, spyfallRounds: 5 }, players: people(ids), gameState: { players: people(ids) } });

(async () => {
    await memory.init();
    const group = ['a1', 'a2', 'a3', 'a4', 'a5'];

    // Insider: คลังไม่มีคำซ้ำ และวนครบก่อนซ้ำ
    const pool = settings.getInsiderWordPool();
    assert.ok(pool.length > 1200, 'word pool ' + pool.length);
    assert.equal(new Set(pool).size, pool.length, 'Insider word pool has no duplicates');
    const seen = new Set();
    for (let i = 0; i < pool.length; i += 1) {
        const word = memory.pick('insider', pool, group);
        assert.ok(!seen.has(word), 'Insider word repeated early: ' + word);
        seen.add(word);
        memory.remember('insider', word, group);
    }
    assert.ok(memory.pick('insider', pool, group), 'exhausted pool still returns a word');
    assert.notEqual(memory.pick('insider', ['x', 'y'], group, { exclude: ['x'] }), 'x');
    assert.equal(memory.pick('insider', ['x'], group, { exclude: ['x'] }), 'x', 'exclude never empties the pool');

    // คำใครไม่เหมือน: ห้องใหม่ทุกเกม คู่คำไม่ซ้ำจนครบ
    assert.ok(undercover.WORD_PAIRS.length >= 500);
    const unordered = new Set(undercover.WORD_PAIRS.map(p => [p.a, p.b].sort().join('|')));
    assert.equal(unordered.size, undercover.WORD_PAIRS.length, 'pairs stay unique when swapped');
    const pairs = new Set();
    for (let i = 0; i < undercover.WORD_PAIRS.length; i += 1) {
        const room = newRoom('undercover', group);
        undercover.startGame(room);
        assert.ok(!pairs.has(room.gameState.pair.id), 'pair repeated in a new room');
        pairs.add(room.gameState.pair.id);
    }

    // Spyfall: 20 รอบติดไม่ซ้ำ ข้ามห้อง และยังเหลือตัวเลือกครึ่งหนึ่ง
    assert.equal(spyfall.LOCATIONS.length, 40);
    spyfall.LOCATIONS.forEach(location => {
        assert.equal(new Set(spyfall.getLocationRolePool(location)).size, 8, location.id + ' needs 8 different roles');
        assert.ok(fs.existsSync(require('node:path').join(__dirname, '..', 'public', location.image)), location.id + ' art exists');
    });
    const order = [];
    for (let i = 0; i < 400; i += 1) {
        const room = newRoom('spyfall', group);
        spyfall.startGame(room);
        order.push(room.gameState.locationId);
        assert.ok(!order.slice(-20, -1).includes(order[i]), 'location repeated within 20 rounds');
    }
    const choices = new Set();
    for (let i = 0; i < 2000; i += 1) choices.add(memory.pick('spyfall', spyfall.LOCATIONS, group, { idOf: l => l.id, minChoices: 20 }).id);
    assert.equal(choices.size, 20, 'spy always faces at least 20 possible locations');
    assert.equal(new Set(order).size, 40, 'every location comes up');

    // คนใหม่เข้าวง: เลี่ยงของที่คนเก่าเจอก่อน · บอทไม่ถูกจำ · ลบบัญชีแล้วลืม
    memory.remember('mix', 'old', ['b1']);
    for (let i = 0; i < 50; i += 1) assert.equal(memory.pick('mix', ['old', 'new'], ['b1', 'b2']), 'new');
    memory.remember('mix', 'new', ['bot_1']);
    memory.remember('mix', 'old', ['gone']);
    memory.forget('gone');
    await memory.persistNow();

    // รีสตาร์ต: โปรเซสใหม่ต้องจำได้จากไฟล์
    const saved = JSON.parse(fs.readFileSync(dataFile('contentMemory.json'), 'utf8'));
    assert.ok(!saved.bot_1 && !saved.gone, 'bots and deleted players are not stored');
    const child = spawnSync(process.execPath, ['-e', `const m=require(${JSON.stringify(require.resolve('../managers/contentMemory'))});m.init().then(()=>{for(let i=0;i<50;i++)if(m.pick('mix',['old','new'],['b1'])!=='new')process.exit(3)})`], { env: process.env });
    assert.equal(child.status, 0, 'history survives a restart: ' + child.stderr);
    console.log('PASS content memory');
    process.exit(0);
})().catch(error => { console.error(error); process.exit(1); });

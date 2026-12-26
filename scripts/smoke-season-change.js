/**
 * ปิด season ในโหมดไฟล์ (ไม่ต้องมี MongoDB): เก็บตารางอันดับไม่ได้ = ไม่ล้างสถิติใคร
 */
'use strict';

const { DATA_DIR } = require('./isolateTestData');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const stats = require('../managers/statsManager');
const seasons = require('../managers/seasonManager');

const realError = console.error;
let checks = 0;
const equal = (actual, expected, message) => { assert.deepEqual(actual, expected, message); checks += 1; };
const games = () => stats.getAllStats().reduce((sum, stat) => sum + stat.totalGames, 0);
const play = () => {
    const players = ['a', 'b', 'c'].map(id => ({ playerId: `20000000-0000-4000-8000-00000000000${id}`, name: `ผู้เล่น ${id}` }));
    stats.recordGameEnd('ROOM1', { mode: 'coup', winner: players[0], players, roomName: 'ห้องทดสอบ' });
};

(async () => {
    await stats.initStatsManager();
    await seasons.initSeasonManager();
    await assert.rejects(seasons.runSeasonReset(), /ยังไม่มีใครติดอันดับ/);
    play();
    play();
    const file = path.join(DATA_DIR, 'seasons.json');
    fs.rmSync(file, { force: true });
    fs.mkdirSync(file); // เขียนไฟล์นี้ไม่ได้
    console.error = () => {};
    await assert.rejects(seasons.runSeasonReset(), /ไม่มีสถิติใครถูกล้าง/);
    await assert.rejects(seasons.importArchivedSeason({ number: 7, entries: [{ playerName: 'ก', wins: 1, totalGames: 2 }] }), /เก็บข้อมูล season ไม่ได้/);
    console.error = realError;
    equal([seasons.getCurrentSeason().number, seasons.listArchivedSeasons().length, games()], [1, 0, 6], 'เก็บไม่ได้ = ไม่มีอะไรเปลี่ยน');
    fs.rmdirSync(file);

    const done = await seasons.runSeasonReset();
    equal([done.archived.name, done.archived.entries.length, done.current.name, done.resetCount, games()], ['Season 1', 3, 'Season 2', 3, 0], 'ทำใหม่แล้วสำเร็จ');
    play();
    const imported = await seasons.importArchivedSeason({ number: 7, entries: [{ playerName: 'ก', wins: 1, totalGames: 2 }] });
    equal(imported.archived.name, 'Season 7', 'นำเข้า season ย้อนหลังได้');

    // เปิดใหม่: อ่านกลับมาครบ ไม่ล้างซ้ำ
    seasons.loadSeasons();
    await stats.initStatsManager();
    seasons.resumeSeasonReset();
    equal([seasons.getCurrentSeason().number, seasons.listArchivedSeasons().map(season => season.number), games()], [2, [7, 1], 3], 'เปิดใหม่แล้วอยู่ครบ');
    console.log(`season change: ${checks + 3} checks passed`);
    process.exit(0);
})().catch(error => {
    realError(`FAIL: ${error.message}`);
    process.exit(1);
});

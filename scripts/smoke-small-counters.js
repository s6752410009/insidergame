'use strict';
// ตัวนับเล็กๆ ในสถิติ
//  - ชื่อคนหรือชื่อห้องที่ขึ้นต้นด้วย bot_ ไม่เกี่ยวกับว่าเกมนับไหม ดูจากรหัสผู้เล่นหรือป้ายบอทเท่านั้น
//  - หมาป่า: ทุกบทที่แจกได้นับแยกตามบท ทั้งในสถิติ ค่าเริ่มต้น และตารางของแอดมิน
//  - อันดับ: ตัวเลขเท่ากันได้อันดับเดียวกัน (1, 1, 3) และลำดับไม่สลับไปมา
//   node scripts/smoke-small-counters.js
require('./isolateTestData');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { randomUUID } = require('node:crypto');

let checks = 0;
const ok = (value, label) => { assert.ok(value, label); checks++; };
const same = (actual, expected, label) => { assert.deepEqual(actual, expected, label); checks++; };
const save = (name, data) => fs.writeFileSync(path.join(process.env.GAME_DATA_DIR, name), JSON.stringify(data));

const stats = require('../managers/statsManager');
const { ROLE_DEFINITIONS } = require('../games/werewolfEngine');

function names() {
    const people = Array.from({ length: 4 }, (_, i) => ({ playerId: randomUUID(), name: 'bot_' + i, playerName: 'bot_' + i }));
    const bot = { playerId: `bot_${randomUUID()}`, name: 'บอทสมชาย', playerName: 'บอทสมชาย' }, roomName = 'bot_ห้องเพื่อน';
    const seats = { ...people[0] };
    // รูปแบบผลที่เกมต่างๆ ส่งมา: รายชื่อ · ตารางอันดับ · ผู้ชนะเป็นรหัส · คะแนนที่ใช้รหัสเป็นชื่อช่อง · ป้ายบอท
    const shapes = {
        players: who => ({ mode: 'coup', roomName, winner: who[0], players: who }),
        standings: who => ({ mode: 'liardice', roomName, winner: { name: who[0].name, playerId: who[0].playerId }, standings: who.map((row, i) => ({ ...row, rank: i + 1 })) }),
        ids: who => ({ mode: 'drawguess', roomName, winnerIds: who.map(row => row.playerId), standings: [] }),
        keys: who => ({ mode: 'mystery', roomName, votes: Object.fromEntries(who.map(row => [row.playerId, 1])) }),
        nested: who => ({ mode: 'blackmarket', roomName, players: [seats], winner: { name: 'bot_x', playerIds: who.map(row => row.playerId) } }),
        names: who => ({ mode: 'insider', roomName, players: who, word: 'bot_', resultVote2: { hasWon: true, finalTraitorName: 'bot_1', voteDetail: who.map(row => ({ name: row.name, nbVote2: 1 })) } })
    };
    for (const [shape, build] of Object.entries(shapes)) {
        same([stats.gameResultHasBot(build(people)), stats.gameResultHasBot(build([...people, bot]))], [false, true], `${shape}: a name is not a bot, a bot is`);
    }
    same([stats.gameResultHasBot({ players: [{ playerId: 'x', isBot: true }] }), stats.gameResultHasBot(null)], [true, false], 'the bot flag counts too');
    stats.recordGameEnd('r1', shapes.players(people));
    same(people.map(row => stats.getStats(row.playerId)?.totalGames), [1, 1, 1, 1], 'their game counts for everybody at the table');
    stats.recordGameEnd('r2', shapes.players([...people, bot]));
    same(people.map(row => stats.getStats(row.playerId).totalGames), [1, 1, 1, 1], 'a game with a real bot still does not');
    ok(!stats.getStats(bot.playerId), 'and a bot has no statistics');
}

function roles() {
    const roleIds = Object.keys(ROLE_DEFINITIONS);
    ok(['oracle', 'tracker', 'vigilante', 'hunter', 'cleric'].every(role => roleIds.includes(role)), 'the game deals these roles');
    const playerId = randomUUID(), friend = randomUUID();
    const play = role => stats.recordGameEnd('w-' + role, { mode: 'werewolf', roomName: 'x', winner: ROLE_DEFINITIONS[role].team, dayNumber: 1, players: [
        { playerId, playerName: 'คนเล่นทุกบท', role, roleInfo: ROLE_DEFINITIONS[role] }, { playerId: friend, playerName: 'เพื่อน', role: 'villager', roleInfo: ROLE_DEFINITIONS.villager }] });
    roleIds.forEach(play);
    roleIds.forEach(play);
    // เริ่มเกมถัดไปหรือเปิดเครื่องใหม่ = จัดรูปสถิติใหม่จากที่เก็บไว้
    stats.initializeStats(playerId, 'คนเล่นทุกบท');
    const mine = stats.getStats(playerId), all = Object.fromEntries(roleIds.map(role => [role, 2]));
    same({ ...mine.roleStats.werewolf }, all, 'every role is counted by itself');
    same({ ...mine.winByRole.werewolf }, all, 'and so are the wins');
    same(mine.totalGames, roleIds.length * 2, 'the total is their sum');
    const { PlayerStats } = require('../managers/models'), fresh = new PlayerStats({ playerId, playerName: 'x' }).toObject();
    same([Object.keys(fresh.roleStats.werewolf).sort(), Object.keys(fresh.winByRole.werewolf).sort()], [roleIds.slice().sort(), roleIds.slice().sort()], 'a new row in the database starts with every role');
    return roleIds;
}

/** ฟอร์มแก้สถิติในหน้าแอดมิน: ค่าที่ไม่ใช่ตัวเลขไม่ทำให้แถวนั้นเก็บลงฐานข้อมูลไม่ได้ */
async function form() {
    const playerId = randomUUID();
    stats.initializeStats(playerId, 'ชื่อเดิม');
    const edited = await stats.editPlayerStats(playerId, { playerName: { not: 'text' }, totalGames: 'เจ็ด', wins: -3, losses: '4', roleStats: { gameMasterCount: NaN, traitorCount: null, citizenCount: '2' } });
    same([edited.playerName, edited.totalGames, edited.wins, edited.losses, edited.roleStats.gameMasterCount, edited.roleStats.traitorCount, edited.roleStats.citizenCount], ['ชื่อเดิม', 0, 0, 4, 0, 0, 2], 'the admin form only stores numbers and a readable name');
    same((await stats.editPlayerStats(playerId, { playerName: ' <b>ใหม่</b> ', wins: 5 })).playerName, '‹b›ใหม่‹/b›', 'a name follows the same rule as everywhere');
}

const person = (playerName, wins, totalGames, playerId = randomUUID()) => ({ playerId, playerName, wins, totalGames, losses: totalGames - wins });
const record = row => ({ ...row, modeStats: { coup: { games: row.totalGames, wins: row.wins, losses: row.losses } }, gameHistory: [] });

async function ranks(roleIds) {
    const rows = [person('แอน', 5, 10), person('บี', 5, 10), person('ซี', 5, 8), person('ดี', 2, 6), person('อี', 1, 3), person('เอฟ', 0, 4), person('จี', 0, 4), person('บอท', 9, 9, `bot_${randomUUID()}`)];
    const real = rows.slice(0, 7), expected = { 'ซี': 1, 'แอน': 2, 'บี': 2, 'ดี': 4, 'อี': 5, 'เอฟ': 6, 'จี': 6 };
    const at = new Date().toISOString();
    save('players.json', Object.fromEntries(real.map(row => [row.playerId, { playerId: row.playerId, playerName: row.playerName, color: '#3498db', avatar: '🐼', avatarFrame: 'none', approved: true, createdAt: at, lastSeen: at }])));
    save('seasons.json', { current: { number: 2, name: 'Season 2', startedAt: at }, archived: [{ number: 1, name: 'Season 1', startedAt: at, endedAt: at, totalPlayers: 8, totalGames: 9,
        entries: [rows[7], ...real].map((row, i) => ({ rank: i + 1, ...row })) }] }); // เก็บมาไม่ได้เรียงตามอัตราชนะ
    const peaks = [900, 700, 700, 500, 500, 500, 100]; // เกมเล่นคนเดียว
    save('soloStats.json', Object.fromEntries(real.map((row, i) => ['pokdengsolo:' + row.playerId, { playerId: row.playerId, gameId: 'pokdengsolo', data: { handsPlayed: 3, bestPeak: peaks[i] } }])));
    const orders = [];
    for (const list of [rows, rows.slice().reverse()]) {
        save('playerStats.json', Object.fromEntries(list.map(row => [row.playerId, record(row)])));
        const app = await require('./appTestServer')({ GAME_DATA_DIR: process.env.GAME_DATA_DIR });
        try {
            const board = async route => (await fetch(app.base + route)).json(), ranked = list => Object.fromEntries(list.map(row => [row.playerName, row.rank]));
            const all = await board('/api/leaderboard');
            same(ranked(all), expected, 'the same numbers share a rank and the next one is skipped');
            same(ranked(await board('/api/leaderboard?mode=coup')), expected, 'for one game too');
            same((await board('/api/leaderboard?limit=2')).map(row => row.rank), [1, 2], 'a short list keeps the ranks');
            same(ranked((await board('/api/seasons/1/leaderboard')).entries), expected, 'and for a closed season');
            same((await board('/api/solo/pokdengsolo/leaderboard')).entries.map(row => [row.score, row.rank]), [[900, 1], [700, 2], [700, 2], [500, 4], [500, 4], [500, 4], [100, 7]], 'and in a solo game');
            orders.push(all.map(row => row.playerName));
            const home = await (await fetch(app.base + '/', { headers: { cookie: 'insider_pid=' + encodeURIComponent('s:' + require('cookie-signature').sign(real[0].playerId, 'test-secret')) } })).text();
            same([...home.matchAll(/<li>(🥇|🥈|🥉) <strong>([^<]+)/gu)].map(match => match[1] + match[2]), ['🥇ซี', '🥈แอน', '🥈บี'], 'the champions on the home page wear the medal of their rank');
            if (orders.length === 2) {
                const page = await (await app.admin()).get('/admin').then(response => response.text());
                const meta = /const WEREWOLF_ROLE_META = (\[[\s\S]*?\]);/.exec(page)?.[1] || '';
                same(roleIds.filter(role => !new RegExp(`["']?id["']?: *["']${role}["']`).test(meta)), [], 'the admin page knows every role');
                const { archived } = await require('../managers/seasonManager').importArchivedSeason({ number: 1, entries: real });
                same(ranked(archived.entries), expected, 'and an old season typed in by hand shares ranks');
            }
        } finally { await app.stop(); }
    }
    same(orders[0], orders[1], 'people with the same numbers always come in the same order');
}

(async () => {
    names();
    await form();
    await ranks(roles());
    console.log(`Small counters: ${checks} checks passed`);
})().catch(error => { console.error(error); process.exitCode = 1; });

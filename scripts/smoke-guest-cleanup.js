'use strict';
// ล้าง guest ที่ไม่ได้ใช้งาน: เก็บทุกคนที่มีอะไรจะเสีย · พรีวิวกับตอนลบจริงได้คนชุดเดียวกัน
//   node scripts/smoke-guest-cleanup.js
require('./isolateTestData');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { randomUUID } = require('node:crypto');

let checks = 0;
const ok = (value, label) => { assert.ok(value, label); checks++; };
const same = (actual, expected, label) => { assert.deepEqual(actual, expected, label); checks++; };
const save = (name, data) => fs.writeFileSync(path.join(process.env.GAME_DATA_DIR, name), JSON.stringify(data));
const HOURS = 3600000;

const people = {}, id = {};
let serial = 100000;
function guest(name, extra = {}) {
    id[name] = randomUUID();
    const seen = new Date(Date.now() - 200 * HOURS).toISOString();
    people[id[name]] = { playerId: id[name], playerName: 'guest' + ++serial, color: '#3498db', avatar: '👤', avatarFrame: 'none', recoveryCode: null, createdAt: seen, lastSeen: seen, ...extra };
}
// ไม่มีใครเสียดาย
guest('untouched');
guest('untouchedWallet');
// ทุกคนข้างล่างนี้ต้องอยู่ครบ
guest('google', { googleSub: 'sub-1', googleEmail: 'someone@example.com' });
guest('solo');
guest('claimedChips');
guest('movedChips');
guest('chipsOnTable');
guest('gold');
guest('support');
guest('siteAdmin', { isSiteAdmin: true });
guest('named', { playerName: 'มีชื่อ' });
guest('picture', { avatar: '🐼' });
guest('played');
guest('playedWithBots');
guest('oldSeason');
guest('banned');
guest('today', { lastSeen: new Date(Date.now() - 2 * HOURS).toISOString() });
guest('online');

save('players.json', people);
save('wallets.json', {
    [id.untouchedWallet]: { balance: 1000, ledger: [] },
    [id.claimedChips]: { balance: 1000, lastDailyClaim: '2026-10-01' },
    [id.movedChips]: { balance: 1000, ledger: [{ delta: 50 }, { delta: -50 }] },
    [id.chipsOnTable]: { balance: 900, ledger: [] }
});
save('soloStats.json', { ['wordle:' + id.solo]: { playerId: id.solo, gameId: 'wordle', data: { played: 3 } } });
save('setthiGold.json', { [id.gold]: { gold: 20, history: [{ delta: 20, reason: 'game' }] } });
save('adminMessages.json', { [id.support]: { playerId: id.support, messages: [{ messageId: 'm', sender: 'user', body: 'ช่วยด้วย' }] } });
save('playerStats.json', {
    [id.oldSeason]: { playerId: id.oldSeason, playerName: 'x', totalGames: 0, wins: 0, losses: 0 }, // เล่นแต่เกมกับบอท แล้วซีซันถูกปิดด้วยเวอร์ชันก่อนมี hasPlayed
    [id.played]: { playerId: id.played, playerName: 'x', totalGames: 1, wins: 1, losses: 0 },
    [id.playedWithBots]: { playerId: id.playedWithBots, playerName: 'x', totalGames: 0, gameHistory: [{ mode: 'coup', timestamp: '2026-10-01T00:00:00.000Z', unranked: true }] }
});
save('bannedPlayers.json', { [id.banned]: { playerId: id.banned, isPermanent: true } });

const nameOf = playerId => Object.keys(id).find(name => id[name] === playerId);
const names = list => list.map(player => nameOf(player.playerId)).sort();

(async () => {
    const app = await require('./appTestServer')({ ALLOW_LEGACY_SOCKET_IDENTITY: '1' });
    try {
        const admin = await app.admin();
        // เปิดหน้าเว็บค้างไว้ในอีกแท็บ
        const open = async playerId => { (await app.connect()).emit('initPlayer', playerId); await new Promise(resolve => setTimeout(resolve, 300)); };
        await open(id.online);

        const everyone = async () => (await admin.ask('admin_getPlayers', { pageSize: 200 })).rows;
        const marked = (await everyone()).filter(row => row.isCleanupCandidate);
        same(names(marked), ['today', 'untouched', 'untouchedWallet'], 'the list marks only guests nobody would miss');

        const preview = await admin.ask('admin_cleanupGhostPlayers', { minAgeHours: 0, dryRun: true });
        same(names(preview.candidates), ['today', 'untouched', 'untouchedWallet'], 'the preview follows the same rule');
        const older = await admin.ask('admin_cleanupGhostPlayers', { minAgeHours: 24, dryRun: true });
        same(names(older.candidates), ['untouched', 'untouchedWallet'], 'and the chosen age');
        ok(!/example\.com|sub-1/.test(JSON.stringify(preview)), 'and sends no sign-in details');
        same((await everyone()).length, Object.keys(id).length, 'looking deletes nobody');

        const done = await admin.ask('admin_cleanupGhostPlayers', { minAgeHours: 24, dryRun: false });
        same([done.deletedCount, names(done.candidates)], [2, names(older.candidates)], 'exactly the previewed guests are removed');
        same(names(await everyone()), Object.keys(id).filter(name => !name.startsWith('untouched')).sort(), 'everybody else is still there');
        same((await admin.ask('admin_cleanupGhostPlayers', { minAgeHours: 24, dryRun: true })).candidates, [], 'and nothing is left to clean');

        // คนที่กลับมาระหว่างที่แอดมินดูพรีวิวอยู่ ต้องไม่ถูกลบ
        await open(id.today);
        same((await admin.ask('admin_cleanupGhostPlayers', { minAgeHours: 0, dryRun: false })).deletedCount, 0, 'somebody who came back is kept');

        // ปิดซีซัน: สถิติของทุกคนกลับเป็นศูนย์ แต่คนที่อยู่ในตารางซีซันเก่ายังไม่ใช่ guest ที่ไม่มีใครใช้
        const { season } = await admin.socket.timeout(10000).emitWithAck('admin_seasonPreview');
        const closed = await admin.ask('admin_resetSeason', { confirmName: season.name });
        ok(closed.success, 'the season is closed: ' + closed.error);
        const now = await everyone();
        same(now.find(row => row.playerId === id.played).totalGames, 0, 'everybody starts from zero');
        same(names(now.filter(row => row.isCleanupCandidate)), [], 'somebody who played last season is not an unused guest, whether ranked or only with bots');
        // ตารางที่แอดมินพิมพ์เองไม่มีรหัส มีแต่ชื่อ
        const typed = now.find(row => row.playerId === id.playedWithBots);
        const seasons = require('../managers/seasonManager');
        seasons.loadSeasons();
        await seasons.importArchivedSeason({ number: 1, entries: [{ playerName: typed.playerName, wins: 1, totalGames: 2 }] });
        const { keepReason } = require('../managers/guestCleanup')(Object.fromEntries(Object.entries({ playerManager: 'playerManager', walletManager: 'walletManager', soloStats: 'soloStatsManager', setthiGold: 'setthiGoldManager', adminMessageManager: 'adminMessageManager', seasonManager: 'seasonManager' }).map(([name, file]) => [name, require('../managers/' + file)])));
        const unused = { stat: null, inRoom: false, banned: false, online: false };
        same([keepReason(typed, unused), keepReason({ ...typed, playerId: randomUUID(), playerName: 'guest999999' }, unused)], ['season', null], 'unless their name is in a season typed in by hand');

        const rule = /id="cleanupRuleText">([^<]+)</.exec(admin.page)?.[1] || '';
        ok(['Google', 'ซีซันก่อน', 'เกมเดี่ยว', 'ชิป', 'เหรียญ', 'แอดมิน', 'ออนไลน์'].every(word => rule.includes(word)), 'the admin page explains the rule: ' + rule);
        const scripts = [...admin.page.matchAll(/<script>([\s\S]*?)<\/script>/g)].map(match => match[1]);
        ok(scripts.length > 0 && scripts.every(code => new (require('node:vm').Script)(code)), 'and its scripts are valid');
    } finally {
        await app.stop();
    }
    console.log(`Guest clean-up: ${checks} checks passed`);
})().catch(error => { console.error(error); process.exitCode = 1; });

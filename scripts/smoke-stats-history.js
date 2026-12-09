/**
 * ประวัติเกมแบบไม่นับอันดับ + โหลดทีละหน้า (managers/statsManager.js)
 *  - ใครน่าจะ… (party): ลงประวัติทุกคน ไม่แตะชนะ/แพ้รวม · resultId ซ้ำไม่นับซ้ำ · มีบอท = ไม่บันทึก
 *  - สายลับคำใบ้ร่วมมือ: ผลทีมเดียวกันทุกคน · ไม่นับอันดับ · ซ้ำไม่นับ
 *  - คลื่นความคิดร่วมมือ: แถวบอกว่าร่วมมือ · ซ้ำไม่นับ
 *  - getGameHistoryPage: offset/limit/mode
 * รัน: node scripts/smoke-stats-history.js (ใช้โฟลเดอร์ข้อมูลชั่วคราว ไม่แตะ data/)
 */
require('./isolateTestData');
delete process.env.MONGO_URL;
delete process.env.MONGODB_URI;
const stats = require('../managers/statsManager');

let count = 0;
function assert(cond, msg) {
    count++;
    if (!cond) { console.error('❌ ' + msg); process.exit(1); }
}

const A = 'p_hist_a', B = 'p_hist_b', C = 'p_hist_c';
const party = (resultId, extra = []) => ({
    mode: 'party', resultId, rounds: 4, roomName: 'วงทดสอบ',
    standings: [
        { playerId: A, name: 'เอ', hits: 3, rank: 1, title: '👑 ตัวตึงของวง' },
        { playerId: B, name: 'บี', hits: 1, rank: 2, title: '' },
        { playerId: C, name: 'ซี', hits: 0, rank: 3, title: '😇 ใสซื่อสุด' },
        ...extra
    ]
});

// ---- party
stats.recordGameEnd('r1', party('party:r1:1'));
let a = stats.getStats(A);
assert(a && a.gameHistory.length === 1, 'party: ลงประวัติ 1 แถว');
const row = a.gameHistory[0];
assert(row.mode === 'party' && row.unranked === true && row.won === false, 'party: แถวไม่นับอันดับ ' + JSON.stringify(row));
assert(row.hits === 3 && row.rank === 1 && /ตัวตึง/.test(row.role) && /โดนเลือก 3 ครั้ง · 4 ข้อ/.test(row.resultText), 'party: โดนเลือก/ฉายา/จำนวนข้อ');
assert((a.totalGames || 0) === 0 && (a.wins || 0) === 0 && (a.losses || 0) === 0, 'party: ไม่แตะเกม/ชนะ/แพ้รวม');
assert(a.modeStats.party.games === 0 && a.modeStats.party.unranked === 1, 'party: นับแค่ unranked (ไม่มีเกม/ชนะ/แพ้ของโหมด)');
assert(stats.getLeaderboard(10, 'party').length === 0 || (stats.getLeaderboard(10, 'party').players || []).length === 0, 'party: ไม่อยู่ในลีดเดอร์บอร์ดรายโหมด');
assert(stats.getStats(C).gameHistory[0].hits === 0, 'party: คนโดนเลือก 0 ครั้งก็มีประวัติ');
stats.recordGameEnd('r1', party('party:r1:1'));
assert(stats.getStats(A).gameHistory.length === 1, 'party: resultId ซ้ำไม่นับซ้ำ');
stats.recordGameEnd('r2', party('party:r2:1', [{ playerId: 'bot_x', name: 'บอท', hits: 0, rank: 4 }]));
assert(stats.getStats(A).gameHistory.length === 1, 'party: มีบอทร่วม = ไม่บันทึก');

// ---- codenames coop
const cn = id => ({
    mode: 'codenames', coop: true, coopTeam: 'red', winner: 'red', coopScore: 7, resultId: id, roomName: 'สายลับ',
    players: [
        { playerId: A, name: 'เอ', team: 'red', role: 'spymaster' },
        { playerId: B, name: 'บี', team: 'red', role: 'operative' }
    ]
});
stats.recordGameEnd('r3', cn('codenames:r3:1'));
a = stats.getStats(A);
const cnRow = a.gameHistory[0];
assert(cnRow.mode === 'codenames' && cnRow.coop === true && cnRow.unranked === true && cnRow.won === true, 'codenames ร่วมมือ: แถวทีมชนะ ไม่นับอันดับ');
assert(stats.getStats(B).gameHistory[0].won === true && stats.getStats(B).gameHistory[0].role === 'ลูกทีม', 'codenames ร่วมมือ: ลูกทีมได้ผลเดียวกัน');
assert((a.totalGames || 0) === 0, 'codenames ร่วมมือ: ไม่แตะเกมรวม');
assert(a.modeStats.codenames.games === 0 && a.modeStats.codenames.unranked === 1, 'codenames ร่วมมือ: นับ unranked แบบเดียวกับ party');
stats.recordGameEnd('r3', cn('codenames:r3:1'));
assert(stats.getStats(A).gameHistory.length === 2, 'codenames ร่วมมือ: ซ้ำไม่นับ');
const lost = { ...cn('codenames:r3:2'), winner: 'blue' };
stats.recordGameEnd('r3', lost);
assert(stats.getStats(B).gameHistory[0].won === false && /แพ้/.test(stats.getStats(B).gameHistory[0].resultText), 'codenames ร่วมมือ: แพ้ทั้งทีม');

// ---- wavelength coop
const wl = id => ({
    mode: 'wavelength', variant: 'coop', coopRank: 'คลื่นตรงกัน', rounds: 7, resultId: id, roomName: 'คลื่น',
    standings: [
        { playerId: A, name: 'เอ', score: 18, rank: 1, won: true },
        { playerId: C, name: 'ซี', score: 18, rank: 1, won: true }
    ]
});
stats.recordGameEnd('r4', wl('wavelength:r4:1'));
const wlRow = stats.getStats(C).gameHistory[0];
assert(wlRow.mode === 'wavelength' && wlRow.coop === true && /🤝 ร่วมมือ 18 แต้ม · คลื่นตรงกัน · 7 การ์ด/.test(wlRow.resultText), 'wavelength ร่วมมือ: แถวบอกผลทีม ' + JSON.stringify(wlRow));
const cStat = stats.getStats(C);
assert(wlRow.unranked === true && wlRow.won === true, 'wavelength ร่วมมือ: แถวไม่นับอันดับ แต่บอกผลทีม');
assert((cStat.totalGames || 0) === 0 && (cStat.wins || 0) === 0 && cStat.modeStats.wavelength.games === 0 && cStat.modeStats.wavelength.wins === 0 && cStat.modeStats.wavelength.unranked === 1, 'wavelength ร่วมมือ: ไม่ได้ชนะรวม/ชนะโหมด');
const before = stats.getStats(C).gameHistory.length;
stats.recordGameEnd('r4', wl('wavelength:r4:1'));
assert(stats.getStats(C).gameHistory.length === before, 'wavelength ร่วมมือ: ซ้ำไม่นับ');

// ---- paging
for (let i = 0; i < 30; i++) stats.recordGameEnd('rp' + i, party('party:page:' + i));
const total = stats.getStats(A).gameHistory.length;
const p1 = stats.getGameHistoryPage(A, { offset: 0, limit: 20 });
assert(p1.rows.length === 20 && p1.total === total && p1.hasMore === true, 'หน้าแรก 20 แถว มีต่อ');
const p2 = stats.getGameHistoryPage(A, { offset: 20, limit: 20 });
assert(p2.rows.length === total - 20 && p2.hasMore === false, 'หน้าสองที่เหลือ');
assert(p1.rows[19].date >= p2.rows[0].date, 'เรียงใหม่ไปเก่าต่อกัน');
const cnOnly = stats.getGameHistoryPage(A, { mode: 'codenames' });
assert(cnOnly.total === 2 && cnOnly.rows.every(r => r.mode === 'codenames'), 'กรองโหมด codenames');
assert(p1.modes.includes('party') && p1.modes.includes('codenames') && p1.modes.includes('wavelength'), 'รายชื่อโหมดที่เคยเล่น');
const bad = stats.getGameHistoryPage(A, { offset: -5, limit: 999, mode: 'nope' });
assert(bad.offset === 0 && bad.limit === 50 && bad.mode === null, 'ค่าผิด: offset≥0 limit≤50 โหมดไม่รู้จัก = ทั้งหมด');
for (let i = 0; i < stats.MAX_GAME_HISTORY + 10; i++) stats.recordGameEnd('rc' + i, party('party:cap:' + i));
assert(stats.getStats(A).gameHistory.length === stats.MAX_GAME_HISTORY, 'ประวัติเก็บสูงสุด ' + stats.MAX_GAME_HISTORY);

console.log(`STATS_HISTORY OK (${count} checks)`);
process.exit(0);

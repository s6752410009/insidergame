/**
 * โหลดข้อมูลตอนเปิดเซิร์ฟเวอร์: ได้ค่าครบเหมือนที่เก็บไว้ และไม่ช้าเมื่อฐานข้อมูลอยู่ไกล
 * (ของจริงสายส่งได้ราว 0.9 MB ต่อวินาที สถิติ 13.8 MB จึงเคยใช้ 15 วินาที)
 *
 * รัน: DATA_TEST_MONGO_URL=mongodb://127.0.0.1:<port> node scripts/smoke-data-load.js
 */
'use strict';

const kit = require('./dataSafetyKit');
const { pid } = kit;
const url = kit.testMongoUrl('smoke-data-load');
const check = kit.createChecks('data load');

// สถิติขนาดเท่าของจริง: 3,600 คน คนละราว 4 KB
function realisticStats(count) {
    const modes = ['insider', 'werewolf', 'coup', 'spyfall', 'avalon', 'liar', 'poker4', 'pokdeng', 'undercover', 'codenames', 'wavelength', 'party', 'mystery', 'drawguess', 'colorcards', 'slave', 'setthi', 'blackmarket'];
    return Array.from({ length: count }, (_, i) => ({
        playerId: pid(i), playerName: `ผู้เล่น ${i}`, totalGames: 9, wins: 4, losses: 5,
        roleStats: { gameMasterCount: 1, traitorCount: 2, citizenCount: 6 }, winByRole: { winAsTraitor: 1, winAsCitizen: 3 },
        modeStats: Object.fromEntries(modes.map(mode => [mode, { games: 1, wins: 0, losses: 1 }])),
        lastPlayedAt: new Date(Date.UTC(2026, 11, 1, 0, 0, i)),
        gameHistory: Array.from({ length: 9 }, (__, g) => ({
            gameId: `${i.toString(36)}-${(i * 7919 + g * 104729).toString(36)}-${g}`, mode: modes[(i + g) % modes.length], date: new Date(Date.UTC(2026, 11, 1, g, i % 60)).toISOString(),
            roomId: String(100000 + (i * 31 + g) % 899999), roomName: `ห้องของคนที่ ${i % 977}`, role: g % 3 ? 'พลเมือง' : 'จอมบงการ', won: g % 2 === 0, playerCount: 4 + (g % 6), winnerName: `ผู้เล่น ${(i * 13) % count}`
        })),
        createdAt: new Date(), updatedAt: new Date(), __v: 0
    }));
}

(async () => {
    const database = await kit.openDatabase(url, 'load');
    const proxy = kit.createMongoProxy(url);
    try {
        await kit.seed(database, { stats: 0, history: 0 });
        const stats = realisticStats(3600);
        await database.rows('playerstats').insertMany(stats, { ordered: false });
        await proxy.up();
        proxy.far({ rate: 0.9e6, lag: 20 });
        const started = performance.now();
        const server = await kit.startServer({ mongoUrl: proxy.url(database.name, { asInProduction: true }) });
        await server.ready(40000);
        const took = performance.now() - started;
        console.log(`  เปิดเว็บใน ${(took / 1000).toFixed(1)} วินาที`);
        check.ok(took < 8000, `สถิติ 3,600 คนผ่านสาย 0.9 MB/วินาที ต้องเปิดได้ใน 8 วินาที (ใช้ ${(took / 1000).toFixed(1)})`);

        // ค่าที่อ่านมาต้องเหมือนที่เก็บไว้ทุกช่องที่เว็บใช้
        const loaded = await server.run((use, id) => {
            const players = use('managers/playerManager'), statsManager = use('managers/statsManager');
            const stat = statsManager.getAllStats().find(row => row.playerId === id);
            return { player: players.getPlayer(id), code: players.getRecoveryCode(id), google: players.getGoogleLink(id), stat, ban: players.getBanInfo('10000000-0000-4000-8000-000000005003') };
        }, pid(1));
        const at = new Date(Date.UTC(2026, 10, 1) + 60000).toISOString();
        check.equal(loaded.player, {
            playerId: pid(1), playerName: 'ผู้เล่น 1', color: '#2ecc71', avatar: '🦊', avatarFrame: 'none', useGooglePhoto: true,
            isSiteAdmin: false, approved: true, createdAt: at, lastSeen: at, avatarImage: 'https://lh3.googleusercontent.com/a/one=s96-c'
        }, 'ผู้เล่นได้ค่าครบทุกช่อง');
        check.ok(/^ABCD-EFGH-/.test(loaded.code), 'รหัสกู้บัญชีมาด้วย');
        check.equal(loaded.google.sub, 'sub-1', 'บัญชี Google ที่ผูกไว้มาด้วย');
        check.equal([loaded.stat.totalGames, loaded.stat.wins, loaded.stat.modeStats.coup.games, loaded.stat.roleStats.traitorCount, loaded.stat.winByRole.winAsCitizen], [9, 4, 1, 2, 3], 'ตัวเลขสถิติครบ');
        check.equal(loaded.stat.gameHistory[2], stats[1].gameHistory[2], 'ประวัติเกมครบทุกช่อง');
        check.equal(new Date(loaded.stat.lastPlayedAt).toISOString(), stats[1].lastPlayedAt.toISOString(), 'เวลาเล่นล่าสุดตรง');
        check.equal(loaded.ban.reason, 'ทดสอบ', 'เหตุผลการแบนมาด้วย');
        check.equal(await server.run(use => use('managers/statsManager').getAllStats().length), 3600, 'สถิติครบทุกคน');
        // แถวที่บันทึกกลับต้องไม่มีช่องหลังบ้านของฐานข้อมูลปนมา
        const extra = await server.run((use, id) => Object.keys(use('managers/statsManager').getAllStats().find(row => row.playerId === id)).filter(key => /^_|createdAt|updatedAt/.test(key)), pid(1));
        check.equal(extra, [], 'ไม่มีช่องที่ไม่ใช้ติดมาในหน่วยความจำ');
        await server.stop();
    } finally {
        await kit.stopAll();
        await proxy.down();
        await database.drop();
    }
    check.done();
    process.exit(0);
})().catch(async error => {
    console.error(error.message);
    await kit.stopAll();
    process.exit(1);
});

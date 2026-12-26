#!/usr/bin/env node
/**
 * ปิด season ปัจจุบัน → เก็บอันดับเป็นประวัติ → รีเซ็ตสถิติทุกคนเพื่อเริ่ม season ใหม่
 *
 *   node scripts/reset-season.js            # dry run (ดูอย่างเดียว ไม่แก้ข้อมูล)
 *   node scripts/reset-season.js --confirm  # ทำจริง
 *
 * ทำงานอย่างเดียวกับปุ่ม "ปิดซีซัน / เริ่มอันดับใหม่" ในหน้า admin
 * (ทั้งคู่เรียก seasonManager.runSeasonReset)
 *
 * มี MONGO_URL = ทำกับฐานข้อมูลนั้น · ไม่มี = ทำกับไฟล์ใน data/ ของเครื่องที่รัน
 * ใช้ตอนปิดเซิร์ฟเวอร์อยู่เท่านั้น: เซิร์ฟเวอร์ที่เปิดอยู่ถือสถิติไว้ในหน่วยความจำ จะเขียนของเก่าทับกลับ
 * (กับฐานข้อมูล สคริปต์นี้เช็กให้: เซิร์ฟเวอร์เปิดอยู่ = ไม่ทำ · ระหว่างทำ เซิร์ฟเวอร์ที่เพิ่งเปิดจะรอ)
 */

const { connectDB } = require('../managers/database');
const { within } = require('../managers/saveQueue');
const serverLease = require('../managers/serverLease');
const statsManager = require('../managers/statsManager');
const seasonManager = require('../managers/seasonManager');

const confirmed = process.argv.includes('--confirm');

async function main() {
    if (process.env.MONGO_URL) {
        serverLease.begin({ build: 'reset-season', script: true }); // dry run = เขียนฐานข้อมูลไม่ได้เลย
        if (!(await connectDB())) throw new Error('ต่อฐานข้อมูลไม่ได้');
        if (confirmed && !(await within(serverLease.waitForTurn(), 15000))) {
            throw new Error('เซิร์ฟเวอร์เปิดอยู่ — กดปิด season ในหน้าแอดมินแทน หรือปิดเซิร์ฟเวอร์ก่อน');
        }
    }
    await statsManager.initStatsManager();
    await seasonManager.initSeasonManager();
    if (confirmed) seasonManager.resumeSeasonReset();

    const preview = seasonManager.getSeasonResetPreview();
    const entries = statsManager.getLeaderboard();

    console.log(`\n🏆 ${preview.season.name} (season #${preview.season.number})`);
    console.log(`   ผู้เล่นที่มีสถิติ : ${preview.totalPlayers} คน`);
    console.log(`   ติดอันดับ        : ${preview.rankedCount} คน (เล่นอย่างน้อย 1 เกม)`);
    console.log(`   เกมสะสมรวม       : ${preview.totalGames}`);

    if (entries.length === 0) {
        console.log('\n⚠️  ยังไม่มีใครติดอันดับ — ไม่มีอะไรให้เก็บเป็นประวัติ');
        return;
    }

    console.log('\n   Top 10:');
    entries.slice(0, 10).forEach(entry => {
        console.log(
            `   ${String(entry.rank).padStart(3)}. ${entry.playerName.padEnd(20)} ` +
            `${String(entry.wins).padStart(4)} ชนะ · ${entry.totalGames} เกม · ${entry.winRate}%`
        );
    });

    if (!confirmed) {
        console.log('\n👀 dry run — ยังไม่ได้แก้อะไร');
        console.log('   สั่ง `npm run season:reset -- --confirm` เพื่อทำจริง\n');
        return;
    }

    const result = await seasonManager.runSeasonReset({
        // --force = ยอมรีเซ็ตแม้เขียนไฟล์สำรองไม่ได้
        allowWithoutBackup: process.argv.includes('--force'),
        waitMs: Infinity
    });
    await seasonManager.persistNow();

    if (result.backupFile) {
        console.log(`\n💾 สำรองสถิติดิบไว้ที่ ${result.backupFile}`);
    } else {
        console.log('\n⚠️  ไม่ได้สำรองไฟล์ดิบ (ข้ามด้วย --force) — roleStats/gameHistory กู้ไม่ได้');
    }

    console.log(`📚 เก็บอันดับ ${result.archived.entries.length} คนไว้เป็น "${result.archived.name}"`);
    console.log(`🔄 รีเซ็ตสถิติ ${result.resetCount} คน`);
    console.log(`\n✅ เริ่ม ${result.current.name} แล้ว (เริ่ม ${result.current.startedAt})\n`);
}

main()
    .then(() => 0, error => {
        console.error('❌ reset-season ล้มเหลว:', error.message);
        return 1;
    })
    .then(async code => {
        await serverLease.release();
        process.exit(code);
    });

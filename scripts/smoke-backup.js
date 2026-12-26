'use strict';
// สำรองข้อมูลทุกวัน + กู้คืน: ไฟล์ครบ อ่านกลับได้ ไม่ทิ้งชุดดีชุดสุดท้าย · สำรอง → ทำพัง → กู้ กับ MongoDB จริง
//   node scripts/smoke-backup.js
//   DATA_TEST_MONGO_URL=mongodb://127.0.0.1:27099 node scripts/smoke-backup.js   (เฉพาะ MongoDB ในเครื่อง)
require('./isolateTestData');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const zlib = require('node:zlib');
const { Readable } = require('node:stream');
const { execFile } = require('node:child_process');
const { randomUUID } = require('node:crypto');

const DATA_DIR = process.env.GAME_DATA_DIR;
const HOUR = 3600000, DAY = 24 * HOUR;
let checks = 0;
const ok = (value, label) => { assert.ok(value, label); checks++; };
const same = (actual, expected, label) => { assert.deepEqual(actual, expected, label); checks++; };
const thai = text => Date.parse(text.replace(' ', 'T') + '+07:00');
const mode = file => (fs.statSync(file).mode & 0o777).toString(8);
const save = (name, data) => fs.writeFileSync(path.join(DATA_DIR, name), JSON.stringify(data));

const backups = require('../managers/backupManager');

async function fileMode() {
    const dir = path.join(DATA_DIR, 'backups');
    let clock = thai('2026-11-02 06:00:00'); // วันจันทร์
    const nothing = path.join(DATA_DIR, 'nothing');
    same([(await backups.createBackupManager({ dir: nothing, now: () => clock, useDatabase: () => false }).run()).ok, fs.readdirSync(nothing)], [false, []], 'an empty data folder is not a backup');

    const people = Object.fromEntries(Array.from({ length: 30 }, (_, i) => ['p' + i, { playerId: 'p' + i, playerName: 'ชื่อ\u2028' + i }]));
    save('players.json', people);
    save('wallets.json', { p1: { balance: 1200 } });
    save('gameSettings.json', { insider: { seconds: 60 } });
    save('rooms.json', { r1: {} });
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, 'playerStats-season-1.json'), '{}');

    const results = [];
    const manager = backups.createBackupManager({ now: () => clock, pauseMs: 0, useDatabase: () => false, onResult: error => results.push(error) });
    ok(manager.isDue(), 'the first backup is due at once');
    const [first, second] = await Promise.all([manager.run(), manager.run()]);
    ok(first.ok, 'a backup of the data files succeeds: ' + first.error);
    ok(first === second, 'asked twice at the same time it is still one backup');
    const folder = path.join(dir, '2026-11-02');
    const manifest = JSON.parse(fs.readFileSync(path.join(folder, 'manifest.json'), 'utf8'));
    same(manifest.parts.map(part => part.name).sort(), ['gameSettings.json', 'players.json', 'wallets.json'], 'it holds the data files, not the open rooms');
    same(manifest.parts.find(part => part.name === 'players.json').rows, 30, 'and counts what is inside');
    ok(manifest.parts.every(part => part.bytes > 0 && /^[a-f0-9]{64}$/.test(part.sha256)), 'every file has a size and a checksum');
    same([mode(folder), ...fs.readdirSync(folder).map(name => mode(path.join(folder, name)))], ['700', '600', '600', '600', '600'], 'only the site itself may read the files');
    same(JSON.parse(await backups.readFile(folder, 'players.json')), people, 'the copy is identical');
    ok((await backups.verifyBackup(folder)).ok, 'the check of a good backup passes');
    const summary = path.join(folder, 'manifest.json'), written = fs.readFileSync(summary, 'utf8');
    fs.writeFileSync(summary, JSON.stringify({ ...manifest, parts: manifest.parts.map(part => (part.name === 'players.json' ? { ...part, rows: 31 } : part)) }));
    same((await backups.verifyBackup(folder)).problems, ['players.json: ได้ 30 จาก 31 แถว'], 'and tells when rows are missing');
    fs.writeFileSync(summary, written);
    same([manager.isDue(), manager.status().newest.day, results], [false, '2026-11-02', [null]], 'nothing more to do until tomorrow');

    // เอาไฟล์ตั้งค่ากลับมา: ลองดูก่อน แล้วค่อยเขียน ของเดิมยังเก็บไว้ข้างๆ
    const target = path.join(DATA_DIR, 'gameSettings.json'), settings = fs.readFileSync(target, 'utf8'), edited = '{"insider":{"seconds":5}}';
    const file = (...args) => cli(['--from', dir, '--date', '2026-11-02', '--file', ...args], {});
    fs.writeFileSync(target, edited);
    const look = await file('gameSettings.json');
    ok(look.code === 0 && /ต่างกัน/.test(look.out) && fs.readFileSync(target, 'utf8') === edited, 'a settings file can be looked at first: ' + look.out);
    ok((await file('gameSettings.json', '--write')).code === 0, 'and put back');
    same([fs.readFileSync(target, 'utf8'), fs.readFileSync(target + '.before-restore', 'utf8'), mode(target)], [settings, edited, '600'], 'as it was, with the replaced one next to it');
    for (const name of ['addedWords.json', '../players.json', 'manifest.json']) {
        const refused = await file(name, '--write');
        ok(refused.code === 1 && refused.out.includes(`ไม่มีไฟล์ ${name} ในชุดนี้`) && refused.out.includes('gameSettings.json, players.json, wallets.json'), 'a file that is not in the backup is refused, with the names of those that are: ' + refused.out);
    }

    clock = thai('2026-11-03 04:59:00');
    ok(!manager.isDue(), 'not before five in the morning');
    clock = thai('2026-11-03 05:00:00');
    ok(manager.isDue(), 'at five in the morning Thai time the next one is due');

    // ไฟล์ข้อมูลอ่านไม่ออก = ไม่นับว่าเป็นชุดดี ไม่ทิ้งชุดเดิม และไม่ลองรัวๆ
    fs.writeFileSync(path.join(DATA_DIR, 'wallets.json'), '{"p1":');
    const broken = await manager.run();
    ok(!broken.ok && results.at(-1) instanceof Error, 'an unreadable data file is reported');
    same(fs.readdirSync(dir).sort(), ['2026-11-02', 'playerStats-season-1.json'], 'and leaves the old backup and nothing half made');
    ok(!manager.isDue(), 'it waits before trying again');
    clock += 2 * HOUR;
    ok(manager.isDue(), 'and tries again later the same day');
    save('wallets.json', { p1: { balance: 1200 } });

    // ดิสก์คืนข้อมูลไม่ตรงกับที่เขียน: รู้ตั้งแต่ตอนอ่านกลับ ไม่ใช่ตอนจะกู้
    const { createReadStream } = fs;
    fs.createReadStream = (file, ...rest) => {
        if (/\.tmp-.*wallets/.test(file)) fs.writeFileSync(file, zlib.gzipSync('{"p1":{"balance":1}}'));
        return createReadStream(file, ...rest);
    };
    const changed = await manager.run();
    fs.createReadStream = createReadStream;
    same([changed.ok, fs.readdirSync(dir).length], [false, 2], 'a file that reads back differently is not a good backup');

    // แถวหายระหว่างทางไปดิสก์: จำนวนที่อ่านกลับต้องเท่ากับที่อ่านจากฐานข้อมูล · ระหว่างชุดเล็กๆ เว้นจังหวะให้เว็บ
    const rows = (count, options) => backups.createBackupManager({ dir: path.join(DATA_DIR, 'rows'), now: () => clock, pauseMs: 0, useDatabase: () => true, openCursor: name => (name === 'players' ? Array.from({ length: count }, (_, i) => ({ _id: i })) : []), ...options }).run();
    const { from } = Readable;
    Readable.from = source => from((async function* () { let line = 0; for await (const row of source) if (++line !== 3) yield row; })());
    const short = await rows(5);
    Readable.from = from;
    same([short.ok, short.error], [false, 'อ่าน players กลับได้ 4 จาก 5 แถว'], 'a row lost on the way to the disk is noticed');
    const began = performance.now();
    ok((await rows(400, { batchSize: 100, pauseMs: 30 })).ok && performance.now() - began > 110, 'it rests after every small batch');

    // เดินวันไปสองเดือน: 7 วันล่าสุด + อาทิตย์ละชุดย้อนหลัง 4 อาทิตย์ ไม่เกิน 5 สัปดาห์
    for (let day = 0; day < 60; day++) {
        clock = thai('2026-11-03 05:01:00') + day * DAY;
        ok((await manager.run()).ok, 'daily backup ' + day);
    }
    const kept = fs.readdirSync(dir).filter(name => /^\d/.test(name)).sort();
    const newest = kept.slice(-7), weekly = kept.slice(0, -7);
    same(newest.map(day => Date.parse(day) / DAY).map((day, i, all) => day - all[0]), [0, 1, 2, 3, 4, 5, 6], 'the last seven days are all there');
    same(weekly.length, 4, 'and four older weekly ones');
    ok(weekly.every(day => new Date(day).getUTCDay() === 0), 'one for each week');
    ok(clock - thai(kept[0] + ' 05:00:00') <= 35 * DAY, 'nothing is kept longer than five weeks');
    ok(fs.existsSync(path.join(dir, 'playerStats-season-1.json')), 'other files in the folder are left alone');
    same(manager.status().count, 11, 'the status shows how many there are');

    // ทั้งชุดหายเกลี้ยง: ยังไม่ทิ้งชุดเก่า และบอกให้รู้
    const full = manager.status().newest.day;
    save('players.json', {});
    save('wallets.json', {});
    for (let day = 0; day < 9; day++) { clock += DAY; await manager.run(); }
    same(manager.status().emptied, ['players.json'], 'data that suddenly disappeared is noticed, one row less is not');
    same(backups.listBackups(dir).find(item => item.day === full)?.parts.find(part => part.name === 'players.json').rows, 30, 'and the last backup that still has it is kept');
    save('players.json', people);
    save('wallets.json', { p1: { balance: 1200 } });

    // ไฟล์สำรองเสียในดิสก์ = ไม่นับเป็นชุดดี
    clock += DAY;
    await manager.run();
    const last = path.join(dir, manager.status().newest.day);
    fs.truncateSync(path.join(last, 'players.json.gz'), 5);
    ok(!(await backups.verifyBackup(last)).ok, 'a damaged backup is recognised');
    ok(backups.listBackups(dir).find(item => item.folder === last).good === false && manager.isDue(), 'does not count as good, so a new one is made');

    // โฟลเดอร์ชั่วคราวที่ค้างจากเซิร์ฟเวอร์ที่ถูกปิดกลางคัน
    const stale = path.join(dir, '.tmp-stale'), busy = path.join(dir, '.tmp-other-server');
    fs.mkdirSync(stale);
    fs.mkdirSync(busy);
    fs.utimesSync(stale, new Date(Date.now() - DAY), new Date(Date.now() - DAY));
    clock += DAY;
    await manager.run();
    same([fs.existsSync(stale), fs.existsSync(busy)], [false, true], 'left-over temporary folders are cleaned up, not those of a server that is writing right now');

    // ชุดที่เสียไม่แย่งที่ของชุดดี เก็บไว้ดูอีกอาทิตย์แล้วลบ
    const days = good => backups.listBackups(dir).filter(item => item.good === good).map(item => item.day), next = async () => { clock += DAY; await manager.run(); return manager.status().newest.day; };
    for (const day of days(true).slice(0, 3)) fs.truncateSync(path.join(dir, day, 'players.json.gz'), 5);
    const left = days(true), today = await next();
    same(days(true), [today, ...left], 'damaged backups do not take the place of good ones');
    same(days(false).length, 4, 'they stay for a while');
    for (let day = 0; day < 7; day++) await next();
    same(days(false), [], 'and are gone after a week');

    // สำรองไม่ผ่านเป็นเดือน: ชุดดีที่มีอยู่ไม่ถูกลบเพราะเก่า จนกว่าจะมีชุดใหม่
    const safe = days(true), { error: print } = console;
    fs.writeFileSync(path.join(DATA_DIR, 'wallets.json'), '{"p1":');
    console.error = () => {};
    for (let day = 0; day < 50; day++) await next();
    console.error = print;
    same(days(true), safe, 'backups that fail for weeks never cost a good one');
    save('wallets.json', { p1: { balance: 1200 } });
    const made = await next();
    same(days(true), [made], 'after the next good one nothing older than five weeks is left');

    // ตั้ง MongoDB ไว้แต่ต่อไม่ได้: ห้ามสำรองไฟล์เก่าแล้วบอกว่าเรียบร้อย
    const real = backups.createBackupManager({ dir: path.join(DATA_DIR, 'other'), now: () => clock, pauseMs: 0 }), { MONGO_URL } = process.env;
    process.env.MONGO_URL = 'mongodb://127.0.0.1:1/none';
    same([(await real.run()).ok, real.status().newest, real.status().lastError], [false, null, 'ต่อฐานข้อมูลไม่ได้'], 'no database means no backup, not a backup of old files');
    delete process.env.MONGO_URL;
    ok((await real.run()).ok && real.status().newest, 'without MongoDB the files are the data');
    if (MONGO_URL) process.env.MONGO_URL = MONGO_URL;

    // ทุกที่เก็บข้อมูลต้องตัดสินใจแล้วว่าสำรองหรือไม่ (เพิ่ม model ใหม่แล้วลืม = เทสต์นี้ฟ้อง)
    const names = Object.values(require('../managers/models')).filter(model => model.collection).map(model => model.collection.collectionName);
    same(names.sort(), [...backups.COLLECTIONS.map(item => item.name), ...backups.NOT_BACKED_UP].sort(), 'every collection is either backed up or left out on purpose');
}

const cli = (args, env) => new Promise(resolve => execFile(process.execPath, [path.join(__dirname, 'restore-backup.js'), ...args],
    { env: { ...process.env, ...env } }, (error, stdout, stderr) => resolve({ code: error ? error.code : 0, out: stdout + stderr })));

async function mongoMode(url) {
    const { hostname } = new URL(url);
    if (!['127.0.0.1', 'localhost'].includes(hostname)) throw new Error('DATA_TEST_MONGO_URL must be a local test database');
    const name = 'insider_backup_test_' + randomUUID().replaceAll('-', '');
    const target = new URL(url);
    target.pathname = '/' + name;
    const mongoose = require('mongoose');
    await mongoose.connect(target.href, { serverSelectionTimeoutMS: 10000 });
    try {
        const models = require('../managers/models');
        await Promise.all(Object.values(models).filter(model => model.init).map(model => model.init()));
        const when = new Date('2026-12-01T03:04:05.678Z');
        const ids = Array.from({ length: 1200 }, () => randomUUID());
        await models.Player.insertMany(ids.map((playerId, i) => ({ playerId, playerName: 'ผู้เล่น\u2028"' + i, googleSub: i < 3 ? 'sub-' + i : undefined, googleEmail: i < 3 ? `mail${i}@example.com` : undefined, recoveryCode: 'CODE-' + i, createdAt: when, lastSeen: when })));
        await models.PlayerStats.insertMany(ids.slice(0, 50).map((playerId, i) => ({ playerId, totalGames: i, gameHistory: [{ at: when, note: 'x'.repeat(2000) }] })));
        await models.Wallet.insertMany(ids.slice(0, 600).map((playerId, i) => ({ playerId, balance: 1000 + i, ledger: [{ amount: i, at: when.toISOString() }] })));
        await models.SoloStat.insertMany(ids.slice(0, 20).flatMap(playerId => ['wordle', 'memory'].map(gameId => ({ playerId, gameId, data: { best: 7, nested: { list: [1, 2.5, null] } } }))));
        await models.SetthiGold.create({ playerId: ids[0], gold: 55, skills: { rent: 2 } });
        await models.SeasonArchive.create({ key: 'seasons', payload: { currentSeason: 3, archived: [{ season: 2, entries: [{ rank: 1, playerId: ids[0] }] }] } });
        await models.BannedPlayer.create({ playerId: ids[9], playerName: 'x', bannedAt: when });
        await models.AdminMessageThread.create({ playerId: ids[0], messages: [{ messageId: 'm1', sender: 'user', body: 'สวัสดี', createdAt: when }] });
        await models.ContentMemory.create({ playerId: ids[0], seen: { insider: ['ก'] } });
        await models.WorldChatState.create({ key: 'main', payload: { messages: [{ id: 'a', text: 'หวัดดี' }] } });
        await models.ActivityDaily.create({ _id: '["2026-12-01","coup"]', version: 1, day: '2026-12-01', mode: 'coup', data: { total: 4 }, checkpointIds: [] });
        await models.ActivityArchive.create({ _id: 'log:1', at: when, entry: { id: '1', timestamp: when.toISOString() }, dailyVersion: 1 });
        await models.MysteryCase.create({ caseId: 'c1', case: { title: 'คดี' }, plays: 2 });
        await models.ServerLog.create({ logId: 'l1', timestamp: when, category: 'system', bucket: 'system' });
        const collection = key => mongoose.connection.collection(key);
        await collection('activitydailies').insertOne({ _id: 'thinned', data: { completeFrom: '2026-10-01' } });
        const dump = async () => Object.fromEntries(await Promise.all(backups.COLLECTIONS.map(async item => [item.name, await collection(item.name).find({}).sort({ _id: 1 }).toArray()])));

        const dir = path.join(DATA_DIR, 'mongo-backups');
        const manager = backups.createBackupManager({ dir, pauseMs: 0, batchSize: 100, useDatabase: () => true });
        const fromFiles = await backups.createBackupManager({ dir, now: () => Date.now() - 2 * DAY, useDatabase: () => false }).run(); // ก่อนย้ายมา MongoDB
        const before = await dump();
        const made = await manager.run();
        ok(made.ok, 'a backup of the database succeeds: ' + made.error);
        const folder = path.join(dir, made.day);
        const manifest = JSON.parse(fs.readFileSync(path.join(folder, 'manifest.json'), 'utf8'));
        same(Object.fromEntries(manifest.parts.filter(part => part.kind === 'collection').map(part => [part.name, part.rows])), Object.fromEntries(Object.entries(before).map(([key, rows]) => [key, rows.length])), 'every collection is there with all its rows');
        ok(!manifest.parts.some(part => backups.NOT_BACKED_UP.includes(part.name)), 'logs and open rooms are left out');
        same([fromFiles.ok, manager.status().count, manager.status().emptied], [true, 2, []], 'moving from files to MongoDB is not data that disappeared');

        const env = { MONGO_URL: target.href, GAME_DATA_DIR: DATA_DIR };
        const restore = (...args) => cli(['--from', dir, ...args], env);
        const list = await restore();
        ok(list.code === 0 && list.out.includes(made.day) && /1,200/.test(list.out), 'the script lists the backups');
        ok(/ครบ/.test((await restore('--date', 'latest', '--check')).out), 'and can check one');

        // ผู้เล่นหนึ่งคนถูกลบพลาด: ดูของเดิม → กู้
        const lost = ids[0], playerRows = ['players', 'playerstats', 'wallets', 'solostats', 'setthigolds', 'adminmessagethreads', 'contentmemories'];
        for (const key of playerRows) await collection(key).deleteMany({ playerId: lost });
        const damaged = await dump();
        const typo = await restore('--date', made.day, '--player', lost, '--wirte');
        ok(typo.code === 1 && /ไม่รู้จักคำสั่ง --wirte/.test(typo.out), 'a mistyped command does nothing: ' + typo.out);
        const nowhere = await cli(['--from', dir, '--date', made.day, '--player', lost, '--write'], { MONGO_URL: '' });
        ok(nowhere.code === 1 && /ยังไม่ได้ตั้ง MONGO_URL/.test(nowhere.out), 'without a database it says what is missing: ' + nowhere.out);
        const look = await restore('--date', made.day, '--player', lost);
        ok(look.code === 0 && /"balance":1000/.test(look.out) && /ลองดูเฉยๆ/.test(look.out), 'one player can be looked at');
        ok(!/CODE-0|sub-0|mail0/.test(look.out), 'without showing sign-in details');
        same(await dump(), damaged, 'looking changes nothing');
        // รู้แต่ชื่อ: บอกรหัสของคนที่ชื่อตรงให้เลือก ยังไม่เขียนอะไร
        const named = await restore('--date', made.day, '--player', '"119', '--write');
        ok(named.code === 1 && [119, 1190, 1199].every(i => named.out.includes(ids[i])) && !named.out.includes(ids[118]) && /11 คน/.test(named.out), 'a name finds the ids of everybody it fits: ' + named.out);
        ok(/ไม่พบผู้เล่นคนนี้/.test((await restore('--date', made.day, '--player', 'ไม่มีใครชื่อนี้')).out), 'or says that there is nobody');
        same(await dump(), damaged, 'and nothing is written');
        const back = await restore('--date', made.day, '--player', lost, '--write');
        ok(back.code === 0, 'one player can be put back: ' + back.out);
        same(await dump(), before, 'with every row exactly as it was');

        // ทั้งกระเป๋าหาย บางแถวใหม่กว่า: เติมเฉพาะที่หาย / ทับทั้งหมด
        await collection('wallets').deleteMany({ playerId: { $in: ids.slice(0, 400) } });
        await collection('wallets').updateOne({ playerId: ids[500] }, { $set: { balance: 9 } });
        const extra = randomUUID();
        await collection('wallets').insertOne({ playerId: extra, balance: 1 });
        await collection('wallets').insertOne({ playerId: ids[5], balance: 2 }); // เว็บสร้างแถวใหม่ให้แล้ว (_id ไม่ตรงกับของเดิม)
        const plan = await restore('--date', made.day, '--collection', 'wallets');
        ok(/เพิ่มที่หายไป\s+399\n/.test(plan.out) && /ทับของที่ต่างจากตอนนี้\s+2\n/.test(plan.out) && /เหมือนเดิมอยู่แล้ว\s+199\n/.test(plan.out) && /ไม่มีในชุดสำรอง \(ไม่แตะ\)\s+1\n/.test(plan.out), 'the plan says what would change: ' + plan.out);
        same(await collection('wallets').countDocuments(), 202, 'and nothing is written yet');
        ok((await restore('--date', made.day, '--collection', 'wallets', '--missing-only', '--write')).code === 0, 'missing rows alone can be put back');
        same([await collection('wallets').countDocuments(), (await collection('wallets').findOne({ playerId: ids[500] })).balance, (await collection('wallets').findOne({ playerId: ids[5] })).balance], [601, 9, 2], 'newer rows stay as they are');
        ok((await restore('--date', made.day, '--collection', 'wallets', '--write')).code === 0, 'or the whole collection');
        same([await collection('wallets').countDocuments(), (await collection('wallets').findOne({ playerId: ids[500] })).balance, (await collection('wallets').findOne({ playerId: ids[5] })).balance, (await collection('wallets').findOne({ playerId: extra })).balance], [601, 1500, 1005, 1], 'rows from after the backup are never removed');

        // บัญชีที่ลบไปแล้วแต่ยังอยู่ในชุดสำรอง: กู้ทั้งชุดไม่พากลับมา กู้รายคนคือตั้งใจให้กลับมา
        const { hashOf } = require('../managers/deletedPlayers'), erased = ids[2];
        for (const key of playerRows) await collection(key).deleteMany({ playerId: erased });
        await collection('deletedplayers').insertOne({ _id: hashOf(erased), deletedAt: when, job: null });
        const waiting = await dump();
        ok((await restore('--date', made.day, '--collection', 'all')).code === 0, 'all of it can be looked at');
        same(await dump(), waiting, 'and nothing is written, no clean-up asked for');
        const skipping = await restore('--date', made.day, '--collection', 'players', '--write');
        ok(skipping.code === 0 && /ของบัญชีที่ลบไปแล้ว \(ไม่กู้\)\s+1/.test(skipping.out), 'a deleted player is not brought back with the rest: ' + skipping.out);
        same([await collection('players').findOne({ playerId: erased }), (await collection('deletedplayers').findOne({ _id: hashOf(erased) })).job], [null, { playerId: erased, names: ['ผู้เล่น\u2028"2'] }], 'and the site is asked to clean up once more');
        ok(/ถูกลบไปเมื่อ/.test((await restore('--date', made.day, '--player', erased)).out) && await collection('deletedplayers').countDocuments() === 1, 'looking at a deleted player says so');
        // เว็บที่เปิดอยู่จะลบต่อจนจบ กู้ตอนนี้ก็หายอีก
        await collection('serverleases').replaceOne({ _id: 'main' }, { ownerId: 'x', heartbeatAt: new Date(), releasedAt: null }, { upsert: true });
        const early = await restore('--date', made.day, '--player', erased, '--write');
        ok(early.code === 1 && /ยังลบบัญชีนี้ไม่เสร็จ/.test(early.out) && !(await collection('players').findOne({ playerId: erased })), 'not while the open site is still deleting them: ' + early.out);
        await collection('serverleases').deleteMany({});
        ok((await restore('--date', made.day, '--player', erased, '--write')).code === 0, 'one deleted player can be brought back on purpose');
        same([(await collection('players').findOne({ playerId: erased })).recoveryCode, await collection('deletedplayers').countDocuments()], ['CODE-2', 0], 'and may sign in again');

        // บัญชี Google ย้ายไปอยู่กับบัญชีใหม่แล้ว: กู้ข้อมูลกลับแต่ไม่แย่งการล็อกอิน
        await collection('players').deleteOne({ playerId: ids[1] });
        const fresh = randomUUID();
        await collection('players').insertOne({ playerId: fresh, playerName: 'ใหม่', googleSub: 'sub-1' });
        const linked = await restore('--date', made.day, '--player', ids[1], '--write');
        const returned = await collection('players').findOne({ playerId: ids[1] });
        ok(linked.code === 0 && returned && !returned.googleSub && !returned.googleEmail && returned.recoveryCode === 'CODE-1' && /Google/.test(linked.out), 'a Google sign-in that now belongs to another account is not taken over');

        // แถวที่ฐานข้อมูลไม่รับ: บอกจำนวน และที่เหลือยังกู้ได้
        const [taken, fine] = [ids[7], ids[8]], { _id } = await collection('wallets').findOne({ playerId: taken });
        await collection('wallets').deleteMany({ playerId: { $in: [taken, fine] } });
        await collection('wallets').insertOne({ _id, playerId: randomUUID(), balance: 3 });
        const partly = await restore('--date', made.day, '--collection', 'wallets', '--write');
        ok(partly.code === 1 && /เขียนไม่ผ่าน\s+1$/m.test(partly.out), 'a row that cannot be written is told: ' + partly.out);
        same([await collection('wallets').countDocuments({ playerId: taken }), await collection('wallets').countDocuments({ playerId: fine })], [0, 1], 'and does not stop the others');

        // ยอดรายวัน: วันแรกที่แถวดิบยังครบ ถอยหลังไม่ได้ (หลังสำรองไว้ เว็บลบรายการย่อยเก่าไปอีก)
        const completeFrom = async () => (await collection('activitydailies').findOne({ _id: 'thinned' }))?.data.completeFrom;
        await collection('activitydailies').updateOne({ _id: 'thinned' }, { $set: { data: { completeFrom: '2026-11-15' } } });
        await collection('activitydailies').updateOne({ day: '2026-12-01' }, { $set: { data: { total: 0 } } });
        ok((await restore('--date', made.day, '--collection', 'activitydailies', '--write')).code === 0, 'daily totals can be put back');
        same([(await collection('activitydailies').findOne({ day: '2026-12-01' })).data.total, await completeFrom()], [4, '2026-11-15'], 'without forgetting which days have no small rows any more');

        // ทั้งฐานข้อมูลว่าง (ย้ายเครื่องใหม่): กู้ทีละชุดจนเหมือนเดิม
        for (const name of [...backups.COLLECTIONS.map(item => item.name), 'activityarchives']) await collection(name).deleteMany({});
        const dry = await restore('--date', made.day, '--collection', 'all');
        same([dry.code, await collection('activitydailies').countDocuments()], [0, 0], 'a dry run writes nothing into an empty database');
        ok((await restore('--date', made.day, '--collection', 'all', '--write')).code === 0, 'everything can be put back into an empty database');
        same(await completeFrom(), made.day, 'and the daily totals are marked as all that is left');
        await collection('activitydailies').updateOne({ _id: 'thinned' }, { $set: { data: { completeFrom: '2026-10-01' } } });
        same(await dump(), before, 'and is exactly the same as before');
        await dailyTotals(collection, cli, env);

        // ชุดที่เสียต้องไม่ถูกเขียนลงฐานข้อมูล
        const file = path.join(folder, 'wallets.ndjson.gz');
        fs.truncateSync(file, Math.floor(fs.statSync(file).size * 0.8));
        await collection('wallets').deleteMany({});
        const refused = await restore('--date', made.day, '--collection', 'wallets', '--write');
        same([refused.code === 0, await collection('wallets').countDocuments()], [false, 0], 'a damaged backup is refused before anything is written');
        const newestGood = await restore('--date', 'latest', '--check');
        ok(newestGood.code === 0 && newestGood.out.includes(fromFiles.day), 'and "latest" is the latest good one: ' + newestGood.out);

        // ฐานข้อมูลล่มระหว่างสำรอง: ไม่มีชุดครึ่งๆ กลางๆ
        const failing = backups.createBackupManager({ dir: path.join(DATA_DIR, 'failing'), pauseMs: 0, batchSize: 100, useDatabase: () => true,
            openCursor: key => key === 'wallets' ? (async function* () { yield { _id: 1 }; throw new Error('connection lost'); })() : [] });
        const cut = await failing.run();
        same([cut.ok, fs.readdirSync(path.join(DATA_DIR, 'failing'))], [false, []], 'a lost connection leaves no half backup');
        await wholeSite(target.href);
    } finally {
        await mongoose.connection.dropDatabase();
        await mongoose.disconnect();
    }
}

/**
 * ตัวเลขในหน้าแอดมินหลังกู้ยอดรายวัน (บันทึกดิบไม่ได้สำรองไว้)
 * บันทึกดิบยังอยู่ = ครบทุกวัน แม้ชุดสำรองทำตอนตีห้า · หายไปด้วย = เท่าที่สำรองไว้ แล้วนับต่อจากนั้น
 */
async function dailyTotals(collection, cli, env) {
    const { createActivityArchive } = require('../managers/activityArchive');
    const dir = path.join(DATA_DIR, 'totals'), player = randomUUID(), at = text => Date.parse(`2026-12-${text}:00+07:00`);
    let clock = at('25T05:00');
    const open = async () => { const archive = createActivityArchive({ useDatabase: true, now: () => clock, dailyRefreshMs: 0 }); await archive.init(); return archive; };
    const line = (archive, text, event, meta, step = 0) => archive.add({ id: `${text}-${event}`, timestamp: new Date(at(text) + step * 1000).toISOString(), category: event === 'join' ? 'join' : 'game', type: 'info', roomId: 'R' + text, gameMode: 'coup', gameModeLabel: 'coup', message: event, meta: { event, gameId: 'g' + text, ...meta } });
    const play = (archive, ...times) => times.forEach(text => { line(archive, text, 'join', { playerId: player }); line(archive, text, 'game_start', { participantIds: [player] }, 1); line(archive, text, 'game_end', { participantIds: [player] }, 2); });
    const shown = async archive => {
        const { summary, daily } = await archive.getReport({ period: 'month', month: '2026-12', fresh: '1' });
        // เว็บจริงมีแถวมากกว่านี้ รายชื่อ "แถวที่เพิ่งบวก" จึงไม่ครอบทั้งวัน
        await collection('activitydailies').updateMany({ day: { $exists: true } }, { $set: { checkpointIds: [] } });
        return `${summary.joins} joins, ${daily.filter(day => day.starts).map(day => `${day.date.slice(8)}: ${day.starts}`).join(', ')}`;
    };
    const restore = async (...more) => {
        const { code, out } = await cli(['--from', dir, '--date', '2026-12-25', '--collection', 'activitydailies', '--write', ...more], env);
        ok(code === 0, 'the totals are put back: ' + out);
        return open();
    };
    const empty = async () => { for (const name of ['activitydailies', 'activityarchives']) await collection(name).deleteMany({}); };
    await empty();
    let archive = await open();
    play(archive, '22T12:00', '23T12:00', '24T12:00', '25T01:00');
    same(await shown(archive), '4 joins, 22: 1, 23: 1, 24: 1, 25: 1', 'four games before the backup');
    ok((await backups.createBackupManager({ dir, pauseMs: 0, now: () => clock, useDatabase: () => true }).run()).ok, 'a backup at five in the morning');
    clock = at('26T12:00');
    play(archive, '25T20:00', '26T10:00');
    const right = '6 joins, 22: 1, 23: 1, 24: 1, 25: 2, 26: 1';
    same(await shown(archive), right, 'and two games after it');

    same(await shown(await restore()), right, 'the day of the backup and the days after it are counted again from the log');
    await collection('activitydailies').deleteMany({});
    same(await shown(await restore()), right, 'also when every total was lost');
    // บันทึกดิบมีแค่ช่วงหลัง (อ่านบันทึกเซิร์ฟเวอร์ 7 วันกลับเข้ามา)
    await collection('activitydailies').deleteMany({});
    await collection('activityarchives').deleteMany({ at: { $lt: new Date(at('24T06:00')) } });
    archive = await restore();
    same([await shown(archive), archive.completeFrom()], [right, '2026-12-25'], 'also when the log begins later than the totals');

    // ฐานข้อมูลใหม่ที่เว็บเปิดใช้ไปแล้วสองวันก่อนกู้: ยอดในชุดสำรอง + เกมที่เล่นบนฐานข้อมูลใหม่
    for (const [more, sum] of [[[], '7 joins, 22: 1, 23: 1, 24: 1, 25: 2, 26: 2'], [['--missing-only'], '6 joins, 22: 1, 23: 1, 24: 1, 25: 1, 26: 2']]) {
        await empty();
        archive = await open();
        play(archive, '25T10:00', '26T10:00');
        await shown(archive);
        archive = await restore(...more);
        play(archive, '26T11:00');
        same([await shown(archive), archive.completeFrom()], [sum, '2026-12-25'], 'a new log goes on from the totals of the backup ' + more);
        same(await shown(await open()), sum, 'also after a restart');
    }
}

// เซิร์ฟเวอร์จริงสำรองเองไม่นานหลังเปิด และตัวกู้คืนอยู่ในเครื่องจริงด้วย
async function wholeSite(url = '') {
    const directory = path.join(DATA_DIR, url ? 'site-mongo' : 'site');
    fs.mkdirSync(directory);
    fs.writeFileSync(path.join(directory, 'players.json'), '{}');
    const app = await require('./appTestServer')({ GAME_DATA_DIR: directory, BACKUP_START_DELAY_MS: '100', MONGO_URL: url });
    try {
        const [made] = await app.until(() => { const list = backups.listBackups(path.join(directory, 'backups')); return list.length && list; }, 'the running site makes its first backup');
        ok(made.good && made.parts.some(part => part.name === 'gameSettings.json'), 'the running site makes its own backup');
        same([made.source, made.parts.find(part => /^players/.test(part.name)).name], url ? ['mongo', 'players'] : ['files', 'players.json'], 'of the data it really uses');
    } finally {
        await app.stop();
    }
    const ignored = fs.readFileSync(path.join(__dirname, '../.dockerignore'), 'utf8').split('\n');
    ok(ignored.includes('scripts/*') && ignored.includes('!scripts/restore-backup.js') && !ignored.includes('scripts/'), 'the restore script is part of the server image');
}

const timer = setTimeout(() => { console.error('Backup test did not finish'); process.exit(1); }, 55000);
(async () => {
    await fileMode();
    await wholeSite();
    if (process.env.DATA_TEST_MONGO_URL) await mongoMode(process.env.DATA_TEST_MONGO_URL);
    else console.log('Backup with MongoDB skipped: DATA_TEST_MONGO_URL is not set');
    console.log(`Backup and restore: ${checks} checks passed`);
})().catch(error => { console.error(error); process.exitCode = 1; }).finally(() => clearTimeout(timer));

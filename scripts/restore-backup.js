#!/usr/bin/env node
'use strict';
/**
 * กู้ข้อมูลจากชุดสำรอง (managers/backupManager.js) ลงฐานข้อมูลใน MONGO_URL
 *
 *   node scripts/restore-backup.js                                         ดูว่ามีชุดไหนบ้าง
 *   node scripts/restore-backup.js --date latest --check                   ตรวจว่าชุดนั้นอ่านได้ครบ
 *   node scripts/restore-backup.js --date 2026-12-25 --player <id>         ดูข้อมูลของผู้เล่นหนึ่งคน (ใส่ชื่อ = บอกรหัสให้)
 *   node scripts/restore-backup.js --date 2026-12-25 --collection wallets  ดูว่าถ้ากู้จะเปลี่ยนอะไร (all = ทุกชุด)
 *   node scripts/restore-backup.js --date 2026-12-25 --file gameSettings.json
 *   … ใส่ --write เพื่อเขียนจริง · --missing-only เติมเฉพาะแถวที่หาย · --from <โฟลเดอร์> ใช้ชุดสำรองจากที่อื่น
 *
 * ไม่ใส่ --write = ลองดูเฉยๆ ไม่เขียนอะไร · ไม่มีคำสั่งไหนลบแถว
 * เซิร์ฟเวอร์เกมเก็บข้อมูลไว้ในหน่วยความจำ: เขียนตอนไม่มีคนเล่น แล้วรีสตาร์ตเว็บทันที
 *
 * บัญชีที่ลบไปแล้วแต่ยังอยู่ในชุดสำรอง: กู้ทั้งชุดไม่พากลับมา · --player คือตั้งใจให้คนนั้นกลับมา
 */
const fs = require('node:fs');
const path = require('node:path');
const { isDeepStrictEqual } = require('node:util');
const { listBackups, verifyBackup, readRows, readFile, COLLECTIONS } = require('../managers/backupManager');
const paths = require('../managers/dataPaths');
const { hashOf } = require('../managers/deletedPlayers');
const { THINNED } = require('../managers/activityDaily');
const { DAY, dayOf, startOfDay } = require('../managers/activityPlays');

const PRIVATE = ['recoveryCode', 'googleSub', 'googleEmail', 'googlePicture'];
const BATCH = 200;
const number = value => Number(value).toLocaleString('en-US');

function options(argv) {
    const flags = { write: false, check: false, 'missing-only': false }, values = {};
    for (let i = 0; i < argv.length; i++) {
        const name = argv[i].replace(/^--/, '');
        if (name in flags) flags[name] = true;
        else if (['date', 'player', 'collection', 'file', 'from'].includes(name) && argv[i + 1]) values[name] = argv[++i];
        else throw new Error(`ไม่รู้จักคำสั่ง ${argv[i]} — ดูวิธีใช้ที่หัวไฟล์ scripts/restore-backup.js`);
    }
    return { ...values, ...flags, missingOnly: flags['missing-only'] };
}

// เทียบเนื้อแถวโดยไม่สน _id และเวลาที่ฐานข้อมูลใส่ให้เอง
function plain(row) {
    const { _id, __v, createdAt, updatedAt, ...rest } = row;
    return JSON.parse(JSON.stringify(rest));
}

const keyOf = (collection, row) => JSON.stringify(collection.key.map(field => String(row[field])));

async function connect() {
    if (!process.env.MONGO_URL) throw new Error('ยังไม่ได้ตั้ง MONGO_URL (ฐานข้อมูลที่จะกู้ลง)');
    const mongoose = require('mongoose');
    await mongoose.connect(process.env.MONGO_URL, { serverSelectionTimeoutMS: 10000 });
    console.log(`ฐานข้อมูล: ${mongoose.connection.host} / ${mongoose.connection.name}`);
    return mongoose.connection;
}

/** วางแถวของคอลเลกชันหนึ่งกลับ ทีละชุดเล็กๆ — แถวเดียวกันดูจาก key ไม่ใช่ _id (เว็บอาจสร้างแถวใหม่ให้แล้ว) */
async function restoreRows(db, collection, rows, { write, missingOnly }) {
    const target = db.collection(collection.name);
    const count = { backup: 0, added: 0, changed: 0, same: 0, failed: 0 };
    const flush = async batch => {
        const found = await target.find({ $or: batch.map(row => Object.fromEntries(collection.key.map(field => [field, row[field]]))) }).toArray();
        const current = new Map(found.map(row => [keyOf(collection, row), row]));
        const operations = [];
        for (const row of batch) {
            count.backup += 1;
            const now = current.get(keyOf(collection, row));
            if (!now) {
                count.added += 1;
                operations.push({ insertOne: { document: row } });
            } else if (isDeepStrictEqual(plain(now), plain(row))) {
                count.same += 1;
            } else {
                count.changed += 1;
                if (!missingOnly) operations.push({ replaceOne: { filter: { _id: now._id }, replacement: { ...row, _id: now._id } } });
            }
        }
        if (!write || !operations.length) return;
        try {
            await target.bulkWrite(operations, { ordered: false });
        } catch (error) {
            count.failed += error.writeErrors?.length || operations.length;
            console.error(`  เขียนไม่ผ่านบางแถว: ${error.message}`);
        }
    };
    let batch = [];
    for await (const row of rows) {
        batch.push(row);
        if (batch.length === BATCH) { await flush(batch); batch = []; }
    }
    if (batch.length) await flush(batch);
    return count;
}

async function* only(rows, wanted) {
    for await (const row of rows) if (wanted(row)) yield row;
}

/** บัญชีที่ลบไปแล้ว: has(id) · people = คนที่ยังมีข้อมูลอยู่ในชุดสำรองนี้ (สำรองไว้ก่อนลบ) */
async function findDeleted(db, backup) {
    const inBackup = name => backup.parts.some(part => part.name === name) ? readRows(backup.folder, name) : [];
    const hashes = new Set((await db.collection('deletedplayers').find({}, { projection: { _id: 1 } }).toArray()).map(row => row._id));
    for await (const row of inBackup('deletedplayers')) hashes.add(row._id);
    const has = playerId => hashes.has(hashOf(playerId)), people = [];
    if (hashes.size) for await (const row of only(inBackup('players'), row => has(row.playerId))) people.push({ playerId: row.playerId, names: [row.playerName] });
    return { has, people };
}

function show(row) {
    const hidden = Object.fromEntries(PRIVATE.filter(field => row[field]).map(field => [field, '(มี)']));
    const text = JSON.stringify({ ...row, ...hidden });
    return text.length > 600 ? text.slice(0, 600) + ` … (${number(text.length)} ตัวอักษร)` : text;
}

const thaiTime = date => (date ? new Date(date).toLocaleString('th-TH', { timeZone: 'Asia/Bangkok' }) : 'ไม่ทราบ');

/** รู้แต่ชื่อ: บอกรหัสของคนที่ชื่อมีคำนี้ ให้เลือกเอง */
async function findByName(backup, text) {
    const found = [], wanted = text.toLowerCase();
    for await (const row of only(readRows(backup.folder, 'players'), row => String(row.playerName).toLowerCase().includes(wanted))) found.push(`  ${row.playerId}  ${row.playerName}  (เข้าล่าสุด ${thaiTime(row.lastSeen)})`);
    if (!found.length) return 'ไม่พบผู้เล่นคนนี้ในชุดสำรอง';
    return [`ชื่อที่มีคำว่า "${text}" ในชุดนี้มี ${number(found.length)} คน ใส่รหัสของคนที่ต้องการหลัง --player`, ...found.slice(0, 50)].join('\n');
}

/** เว็บเปิดอยู่ไหม (managers/serverLease.js) */
async function siteIsOpen(db) {
    const row = await db.collection('serverleases').findOne({ _id: 'main' });
    return Boolean(row && !row.releasedAt && Date.now() - new Date(row.heartbeatAt || 0) < 60000);
}

async function restorePlayer(db, backup, playerId, options) {
    const mark = { _id: hashOf(playerId) }, gone = await db.collection('deletedplayers').findOne(mark);
    if (options.write && gone?.job && await siteIsOpen(db)) throw new Error('เว็บยังลบบัญชีนี้ไม่เสร็จ กู้ตอนนี้จะถูกลบอีก · รอสักครู่แล้วลองใหม่ ถ้ายังขึ้นแบบนี้ให้รีสตาร์ตเว็บก่อน');
    let total = 0;
    for (const collection of COLLECTIONS.filter(item => item.person && backup.parts.some(part => part.name === item.name))) {
        const rows = [];
        for await (const row of only(readRows(backup.folder, collection.name), row => row.playerId === playerId)) rows.push(row);
        if (!rows.length) continue;
        console.log(`\n${collection.label} (${collection.name})`);
        for (const row of rows) {
            // บัญชี Google เดิมย้ายไปผูกกับบัญชีใหม่แล้ว: คืนข้อมูลแต่ไม่แย่งการล็อกอิน (ใช้รหัสกู้บัญชีแทน)
            if (row.googleSub && await db.collection(collection.name).findOne({ googleSub: row.googleSub, playerId: { $ne: playerId } })) {
                for (const field of ['googleSub', 'googleEmail', 'googlePicture', 'useGooglePhoto']) delete row[field];
                console.log('  บัญชี Google นี้ผูกกับผู้เล่นอื่นอยู่แล้ว จึงไม่คืนการล็อกอินด้วย Google (เข้าด้วยรหัสกู้บัญชีได้)');
            }
            console.log('  ' + show(row));
        }
        const count = await restoreRows(db, collection, rows, options);
        console.log(`  ตอนนี้ในฐานข้อมูล: หายไป ${count.added} · ต่างจากนี้ ${count.changed} · เหมือนเดิม ${count.same}`);
        if (count.failed) process.exitCode = 1;
        total += rows.length;
    }
    if (!total) throw new Error(await findByName(backup, playerId));
    console.log('\nรายการแบน ประวัติซีซัน และแชทโลก ไม่ได้รวมในการกู้รายคน');
    if (!gone) return;
    console.log(`บัญชีนี้ถูกลบไปเมื่อ ${thaiTime(gone.deletedAt)} · เขียนจริงแล้วจะกลับมาใช้ได้อีก แต่ชื่อในประวัติเก่าไม่กลับมา`);
    if (options.write) await db.collection('deletedplayers').deleteOne(mark);
}

const latest = (...days) => days.sort().at(-1);

/**
 * ยอดรายวันนับจากบันทึกดิบ ซึ่งไม่ได้สำรองไว้ (managers/activityDaily.js)
 * - วันที่บันทึกดิบไม่ครบแล้ว ยอดที่เก็บไว้คือชุดเดียวที่มี: จดไว้ไม่ให้เว็บคิดใหม่ วันที่จดเลื่อนไปข้างหน้าได้อย่างเดียว
 * - ชุดสำรองทำตอนตีห้า ยอดของวันนั้นยังไม่ครบวัน: มีบันทึกดิบทั้งวัน = เว็บนับวันนั้นเป็นต้นไปใหม่ · บันทึกเพิ่งเริ่ม = บวกต่อจากยอดที่กู้
 */
async function settleTotals(db, backup, { write, missingOnly }) {
    const totals = db.collection('activitydailies'), log = db.collection('activityarchives');
    let first = '', inBackup = '';
    for await (const row of readRows(backup.folder, 'activitydailies')) {
        if (row._id === THINNED) inBackup = row.data.completeFrom;
        else if (!first || row.day < first) first = row.day;
    }
    const oldest = await log.findOne({}, { sort: { at: 1 }, projection: { at: 1 } });
    const logFrom = oldest ? dayOf(oldest.at.getTime()) : '', wholeDay = logFrom !== '' && logFrom < backup.day;
    let lost = '';
    if (first && !wholeDay) lost = backup.day;
    else if (first && logFrom > first) lost = dayOf(startOfDay(logFrom) + DAY); // วันแรกของบันทึกอาจไม่ครบวัน

    const now = (await totals.findOne({ _id: THINNED }))?.data.completeFrom || '', completeFrom = latest(inBackup, lost);
    if (completeFrom > now) {
        console.log(`  ก่อน ${completeFrom} ไม่มีบันทึกดิบครบแล้ว ใช้ยอดที่กู้มา`);
        if (write) await totals.replaceOne({ _id: THINNED }, { data: { completeFrom } }, { upsert: true });
    }
    if (!write || (!wholeDay && missingOnly)) return;
    const at = { $gte: new Date(startOfDay(latest(backup.day, now, inBackup))) };
    if (!wholeDay) at.$lt = new Date(startOfDay(backup.day) + DAY);
    await log.updateMany({ at }, { $set: { dailyVersion: 0, dailyRebuild: wholeDay } });
}

async function restoreCollection(db, backup, collection, deleted, options) {
    let skipped = 0;
    const isWanted = row => {
        if (row._id === THINNED) return false; // settleTotals
        const gone = collection.person && deleted.has(row.playerId);
        if (gone) skipped += 1;
        return !gone;
    };
    const count = await restoreRows(db, collection, only(readRows(backup.folder, collection.name), isWanted), options);
    const now = await db.collection(collection.name).countDocuments({});
    const extra = now - count.same - count.changed - (options.write ? count.added - count.failed : 0);
    console.log([
        `\n${collection.label} (${collection.name})`,
        `  ในชุดสำรอง                      ${number(count.backup)}`,
        `  เพิ่มที่หายไป                     ${number(count.added)}`,
        `  ทับของที่ต่างจากตอนนี้              ${number(count.changed)}${options.missingOnly ? ' (ข้าม)' : ''}`,
        `  เหมือนเดิมอยู่แล้ว                  ${number(count.same)}`,
        `  ไม่มีในชุดสำรอง (ไม่แตะ)            ${number(Math.max(0, extra))}`,
        ...(skipped ? [`  ของบัญชีที่ลบไปแล้ว (ไม่กู้)          ${number(skipped)}`] : []),
        ...(count.failed ? [`  เขียนไม่ผ่าน                      ${number(count.failed)}`] : [])
    ].join('\n'));
    if (collection.name === 'activitydailies') await settleTotals(db, backup, options);
    if (count.failed) process.exitCode = 1;
}

async function restoreFile(backup, name, { write }) {
    const names = backup.parts.filter(part => part.kind === 'file').map(part => part.name).sort();
    if (!names.includes(name)) throw new Error(`ไม่มีไฟล์ ${name} ในชุดนี้ · ที่มี: ${names.join(', ') || 'ไม่มีเลย'}`);
    const text = await readFile(backup.folder, name), target = paths.dataFile(name);
    const now = fs.existsSync(target) ? fs.readFileSync(target, 'utf8') : null;
    console.log(`${name}: ชุดสำรอง ${number(Buffer.byteLength(text))} ไบต์ · ตอนนี้ ${now === null ? 'ไม่มีไฟล์' : now === text ? 'เหมือนกัน' : number(Buffer.byteLength(now)) + ' ไบต์ (ต่างกัน)'}`);
    if (!write || now === text) return;
    if (now !== null) fs.copyFileSync(target, `${target}.before-restore`);
    fs.writeFileSync(`${target}.tmp`, text, { mode: 0o600 });
    fs.renameSync(`${target}.tmp`, target);
}

async function main() {
    const chosen = options(process.argv.slice(2));
    const dir = path.resolve(chosen.from || paths.BACKUP_DIR), backups = listBackups(dir);
    if (!backups.length) throw new Error(`ไม่มีชุดสำรองใน ${dir}`);
    if (!chosen.date) {
        console.log(`ชุดสำรองใน ${dir}`);
        backups.forEach(item => console.log(`  ${item.day}  ${item.good ? 'ใช้ได้' : 'ไม่สมบูรณ์'}  ${number(item.rows)} แถว  ${(item.bytes / 1048576).toFixed(1)} MB  (${item.source === 'files' ? 'จากไฟล์' : 'จากฐานข้อมูล'})`));
        console.log('  ในชุดล่าสุด: ' + backups[0].parts.map(part => `${part.name} ${number(part.rows)}`).join(' · '));
        return;
    }
    const backup = chosen.date === 'latest' ? backups.find(item => item.good) : backups.find(item => item.day === chosen.date);
    if (!backup) throw new Error('ไม่มีชุดสำรองของวันที่นี้');
    // ตรวจทั้งชุดก่อนเสมอ — ชุดที่เสียต้องไม่ถูกเขียนลงฐานข้อมูล
    const checked = await verifyBackup(backup.folder);
    if (!checked.ok) throw new Error(`ชุดของวันที่ ${backup.day} ใช้ไม่ได้: ${checked.problems.join(' · ')}`);
    console.log(`ชุดของวันที่ ${backup.day}: อ่านได้ครบ ${number(backup.rows)} แถว`);
    if (chosen.file) await restoreFile(backup, chosen.file, chosen);
    else if (chosen.player || chosen.collection) {
        const wanted = COLLECTIONS.filter(item => backup.parts.some(part => part.name === item.name) && (chosen.player || chosen.collection === 'all' || chosen.collection === item.name));
        if (!wanted.length) throw new Error(backup.source === 'files' ? 'ชุดนี้สำรองจากไฟล์ ใช้ --file <ชื่อไฟล์>' : `ไม่มี ${chosen.collection} ในชุดนี้`);
        const db = await connect();
        if (chosen.player) await restorePlayer(db, backup, chosen.player, chosen);
        else {
            const deleted = await findDeleted(db, backup);
            for (const collection of wanted) await restoreCollection(db, backup, collection, deleted, chosen);
            // แถวที่รวมหลายคน (ซีซัน แชทโลก ยอดรายวัน ประวัติของเพื่อน) ยังมีชื่อเดิม: ฝากงานไว้ให้เว็บลบซ้ำตอนเปิด (managers/playerErasure.js)
            if (deleted.people.length) console.log(`\nบัญชีที่ลบไปแล้ว ${number(deleted.people.length)} คนยังอยู่ในชุดนี้ · เว็บจะลบออกให้อีกครั้งหลังรีสตาร์ต`);
            if (deleted.people.length && chosen.write) await db.collection('deletedplayers').bulkWrite(deleted.people.map(person => ({ updateOne: { filter: { _id: hashOf(person.playerId) }, update: { $set: { job: person }, $setOnInsert: { deletedAt: new Date() } }, upsert: true } })));
        }
    } else if (chosen.check) return;
    else throw new Error('บอกด้วยว่าจะกู้อะไร: --player, --collection, --file หรือ --check');
    console.log(chosen.write ? '\nเขียนแล้ว — รีสตาร์ตเว็บทันที เพื่อให้เซิร์ฟเวอร์โหลดข้อมูลชุดนี้' : '\nลองดูเฉยๆ ยังไม่ได้เขียนอะไร (ใส่ --write เพื่อเขียนจริง)');
}

main()
    .catch(error => { console.error(error.message); process.exitCode = 1; })
    .finally(() => require('mongoose').disconnect().catch(() => {}));

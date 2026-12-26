'use strict';
// บันทึกกิจกรรมต้องไม่ทำให้ฐานข้อมูลเต็ม: ลบเฉพาะรายการย่อยที่เก่าที่สุดเมื่อพื้นที่ใกล้หมด และตัวเลขทุกหน้าต้องเท่าเดิม
//   node scripts/smoke-activity-trim.js
//   DATA_TEST_MONGO_URL=mongodb://127.0.0.1:27099 node scripts/smoke-activity-trim.js   (เพิ่มรอบ MongoDB ในเครื่องเท่านั้น)
require('./isolateTestData');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { randomUUID } = require('node:crypto');
const createTestModel = require('./testActivityModel');
const { createActivityArchive } = require('../managers/activityArchive');
const { createActivityTrim } = require('../managers/activityTrim');
const { PLAY_EVENTS, dayOf, startOfDay, DAY } = require('../managers/activityPlays');

let checks = 0;
const ok = (value, label) => { assert.ok(value, label); checks++; };
const same = (actual, expected, label) => { assert.deepEqual(actual, expected, label); checks++; };
const MB = 1024 * 1024, ROW_BYTES = 1000, DAYS = 122, HOUR = 3600000;
const NOW = Date.parse('2027-06-30T12:00:00+07:00'); // 90 วันก่อนหน้า = 1 เม.ย.
const LIMIT = '2027-04-01';
const [ANN, BEN, OLD, SOLO] = Array.from({ length: 4 }, () => randomUUID());
const NAMES = new Map([[ANN, 'แอน'], [BEN, 'เบน'], [OLD, 'โอลด์'], [SOLO, 'โซโล']]);
const context = { players: [...NAMES].map(([playerId, playerName]) => ({ playerId, playerName, avatar: '🐼' })) };
const isPlay = row => PLAY_EVENTS.includes(row.entry.meta?.event);
const isRecent = (row, limit) => dayOf(Date.parse(row.entry.timestamp)) >= limit;

/** ประวัติหลายเดือนที่มีทุกแบบ: โต๊ะข้ามเที่ยงคืน โต๊ะหลายตา เกมเดี่ยว เกมทดสอบ รอบเก่าที่มีแต่ชื่อ และรายการย่อย */
function history(now = NOW, days = DAYS) {
    const rows = [], today = startOfDay(dayOf(now));
    for (let i = 0; i < days; i++) {
        const day = today - (days - 1 - i) * DAY;
        let step = 0;
        const add = (minutes, category, message, meta, room = 'R' + i, mode = 'coup', type = 'info') => {
            const at = day + minutes * 60000 + ++step;
            if (at < now) rows.push({ id: `d${i}-${step}`, timestamp: new Date(at).toISOString(), category, type, roomId: room, roomName: room ? 'ห้อง ' + room : 'ระบบ', gameMode: mode, gameModeLabel: mode && '🎯 ' + mode, message, meta });
        };
        const both = { participantIds: [ANN, BEN], humans: 2, bots: 0 }, turns = i < days - 90 ? 14 : 4;
        add(600, 'join', 'แอน เข้าห้อง', { event: 'join', playerId: ANN });
        add(601, 'join', 'เบน เข้าห้อง', { event: 'join', playerId: BEN });
        add(605, 'game', 'เริ่มเกม', { event: 'game_start', gameId: 'g' + i, ...both });
        for (let turn = 0; turn < turns; turn++) add(606 + turn, 'game', `ตาที่ ${turn}`, { event: 'coup_history', playerId: turn % 2 ? ANN : BEN, gameId: 'g' + i });
        add(640, 'game', '🎯 coup จบ — แอน ชนะ', { event: 'game_end', gameId: 'g' + i, resultId: 'g' + i, ...both }, undefined, undefined, 'success');
        add(641, 'leave', 'เบน ออกจากห้อง', { event: 'leave', playerId: BEN });
        add(700, 'error', 'ส่งไพ่ไม่ได้', { event: 'game_error' }, null, null, 'error');
        add(710, 'chat', '💬 แอน: สวัสดี', { event: 'world_chat_message', playerId: ANN }, null, null);
        add(800, 'game', 'เล่นเดี่ยว', { event: 'game_end', playerId: SOLO }, null, 'solo_wordle');
        if (i % 4 === 0) add(850, 'game', 'เปิดร้าน', { event: 'solo_market_open', playerId: SOLO }, null, 'solo_market'); // เกมที่ไม่มีเริ่ม/จบ
        if (i % 3 === 0) { // โต๊ะไพ่: เริ่มครั้งเดียว จบหลายตา
            add(900, 'join', 'แอน เข้าห้อง', { event: 'join', playerId: ANN }, 'S' + i, 'slave');
            add(901, 'game', 'เริ่ม', { event: 'game_start', gameId: 's' + i, ...both }, 'S' + i, 'slave');
            for (let hand = 1; hand < 4; hand++) add(901 + hand * 5, 'game', 'จบรอบ', { event: 'round_end', gameId: 's' + i, resultId: `s${i}:${hand}`, ...both }, 'S' + i, 'slave');
            add(930, 'game', 'ปิดโต๊ะ', { event: 'table_end' }, 'S' + i, 'slave');
        }
        if (i % 5 === 1) { // เริ่มก่อนเที่ยงคืน มาจบวันถัดไป
            add(1430, 'game', 'เริ่มเกม', { event: 'game_start', gameId: 'n' + i, ...both }, 'N' + i);
            add(1460, 'game', '🎯 coup จบ — เบน ชนะ', { event: 'game_end', gameId: 'n' + i, resultId: 'n' + i, ...both }, 'N' + i);
        }
        if (i % 7 === 2) { // เกมทดสอบ: แถวเริ่ม/จบไม่มีป้าย มีแค่รายการย่อยที่บอกว่าเป็นเกมทดสอบ
            add(1000, 'game', 'เริ่มเกม', { event: 'game_start', gameId: 't' + i, ...both }, 'T' + i);
            add(1001, 'game', 'แอดมินเปิดไพ่', { event: 'coup_history', gameId: 't' + i, debugUsed: true }, 'T' + i);
            add(1002, 'game', '🎯 coup จบ — แอน ชนะ', { event: 'game_end', gameId: 't' + i, resultId: 't' + i, ...both }, 'T' + i);
        }
        if (i < 3) { // รอบเก่ามาก: มีแต่ชื่อ ไม่มีรหัส
            add(1100, 'join', 'โอลด์ เข้าห้อง', { event: 'join', playerId: OLD, playerName: 'โอลด์' }, 'P' + i, 'liar');
            add(1101, 'game', 'เริ่มเกม', { event: 'game_start', players: 'โอลด์, ใครสักคน' }, 'P' + i, 'liar');
            for (let turn = 0; turn < 6; turn++) add(1102 + turn, 'game', '🃏 ลงไพ่', { event: 'liar_history' }, 'P' + i, 'liar');
            add(1110, 'game', '🃏 liar จบ — โอลด์ ชนะ', { event: 'game_end' }, 'P' + i, 'liar');
        }
    }
    return rows;
}

/** ที่เก็บหนึ่งแบบ (จำลองในหน่วยความจำ หรือ MongoDB จริง) */
function storeOf(name, root, daily, seed) {
    let clock = NOW;
    const store = {
        name, root, daily,
        get now() { return clock; },
        set now(value) { clock = value; },
        rows: async () => (await root.find({}).lean()).sort((a, b) => a.at - b.at || (a._id < b._id ? -1 : 1)),
        async open() {
            const archive = createActivityArchive({ useDatabase: true, model: root, dailyModel: daily, now: () => clock, dailyRefreshMs: 0, resolvePlayer: id => context.players.find(player => player.playerId === id) });
            await archive.init();
            return archive;
        },
        async fresh(rows = history()) {
            clock = NOW;
            await Promise.all([root.deleteMany({}), daily.deleteMany({})]);
            await seed(rows.map(entry => ({ _id: 'log:' + entry.id, at: new Date(entry.timestamp), entry })));
            const archive = await store.open();
            await archive.getReport({ period: 'all', fresh: '1' }, context);
            // เว็บจริงบวกยอดทีละไม่กี่แถว รายชื่อ "แถวที่เพิ่งบวก" จึงไม่ครอบทั้งวันแบบเติมรวดเดียว
            await daily.updateMany({}, { $set: { checkpointIds: [] } });
            return archive;
        }
    };
    /** ตัวลบที่คิดว่าหนึ่งแถว = 1000 ไบต์ · share = ตอนเริ่มใช้พื้นที่ไปเท่าไร */
    store.trimmer = async (archive, share, options = {}) => {
        const size = async () => (await root.countDocuments({})) * ROW_BYTES, quotaMb = await size() / MB / share;
        const seen = { results: [], pauses: 0, share: async () => await size() / MB / quotaMb };
        const trim = createActivityTrim({ archive, size, quotaMb, now: () => clock, pause: async () => { seen.pauses++; }, onResult: error => seen.results.push(error ? error.message : null), ...options });
        return Object.assign(seen, { trim, run: () => trim.run() });
    };
    return store;
}

const RANGES = [{ period: 'all' }, { period: 'all', mode: 'coup' }, { period: 'month', month: '2027-03' }, { period: 'range', from: '2027-03-05', to: '2027-03-05' },
    { period: 'range', from: '2027-03-20', to: '2027-04-10' }, { days: 7 }];
/** ทุกตัวเลขที่หลังบ้านโชว์ ยกเว้นรายการบันทึกดิบ */
async function numbers(archive) {
    const out = [];
    for (const raw of RANGES) {
        const { activity, coverage, ...report } = await archive.getReport(raw, context);
        out.push(report, coverage.oldestEventAt, await archive.getPlays(raw, context), await archive.getPlayers(raw, context), await archive.getPlays({ ...raw, playerId: BEN }, context));
    }
    for (const playerId of ['', ANN, SOLO]) for (let before = ''; before !== null;) {
        const page = await archive.getRounds({ period: 'all', playerId, before }, context);
        out.push(page.rounds, page.people);
        before = page.next;
    }
    return JSON.parse(JSON.stringify(out));
}
const thinned = rows => rows.filter(row => !isPlay(row));

async function room(store) {
    const archive = await store.fresh(), before = (await store.rows()).length;
    const half = await store.trimmer(archive, 0.69);
    same([await half.run(), (await store.rows()).length, archive.completeFrom()], [0, before, ''], 'nothing is deleted while there is room');
    const full = await store.trimmer(archive, 0.71, { size: async () => { throw new Error('unreachable'); } });
    same([await full.run(), (await store.rows()).length], [0, before], 'nor when the size is not known');
    same(full.results, ['unreachable'], 'and that is reported, so the admin hears when it stays that way');
}

async function almostFull(store) {
    const archive = await store.fresh(), before = await store.rows(), shown = await numbers(archive);
    const { run, share, results, ...seen } = await store.trimmer(archive, 0.71);
    const removed = await run(), after = await store.rows(), from = archive.completeFrom(), left = new Set(after.map(row => row._id)), gone = before.filter(row => !left.has(row._id));
    ok(removed === gone.length && removed > 300 && await share() < 0.6 && await share() > 0.58, 'above 70 % rows go until less than 60 % is used, and no more');
    same(results, [null], 'and it says that it worked');
    ok(gone.every(row => !isPlay(row) && !isRecent(row, from)) && from < LIMIT, 'only small rows, the oldest days first');
    ok(before.filter(row => isPlay(row) || isRecent(row, from)).every(row => left.has(row._id)), 'every start and end stays, and every younger day is complete');
    ok(before.filter(row => row.debug && row.gameKey).every(row => left.has(row._id)), 'also the rows that say which game was a test');
    const kept = thinned(after.filter(row => !isRecent(row, from)));
    same([...new Set(kept.map(row => row.entry.meta.event + ' ' + row.entry.gameMode))].sort(), ['coup_history coup', 'join liar'], 'and who was in the rooms whose oldest rounds have only names');
    same(await numbers(archive), shown, 'every number and every round is the same as before');
    const again = await store.open();
    same(await numbers(again), shown, 'also after a restart');
    // รายการบันทึกดิบ: จำนวนหน้าต้องตรงกับแถวที่ยังอยู่
    for (const raw of [{ period: 'all' }, { period: 'month', month: '2027-03' }, { period: 'range', from: '2027-03-02', to: '2027-03-02' }, { period: 'all', mode: 'slave' }, { period: 'month', month: '2027-03', kind: 'start' }]) {
        const { activity, coverage } = await again.getReport({ ...raw, page: 9999 }, context), first = await again.getReport(raw, context);
        const wanted = after.filter(row => (!raw.month || row.entry.timestamp >= '2027-02-28T17' && row.entry.timestamp < '2027-03-31T17') && (!raw.from || dayOf(row.at.getTime()) === raw.from) && (!raw.mode || row.entry.gameMode === raw.mode) && (!raw.kind || row.entry.meta.event === 'game_start'));
        ok(activity.total === wanted.length && activity.rows.length === (wanted.length % 50 || 50) && first.activity.rows.length === Math.min(50, wanted.length), 'the list of rows counts what is there ' + JSON.stringify(raw));
        same(coverage.completeFrom, from, 'and says from which day it is complete');
    }
    const young = await again.getReport({ days: 7 }, context);
    ok(young.coverage.completeFrom === undefined && young.activity.total === before.filter(row => isRecent(row, '2027-06-24')).length, 'a complete week needs no remark');
    same([await run(), (await store.rows()).length], [0, after.length], 'and then it waits until 70 % is reached again');
    return seen;
}

async function limits(store) {
    const archive = await store.fresh(), before = await store.rows(), { run, share } = await store.trimmer(archive, 0.99);
    await run();
    const after = await store.rows();
    ok(await share() > 0.6 && archive.completeFrom() === LIMIT, 'the last 90 days stay, even when that is not enough');
    ok(before.filter(row => isRecent(row, LIMIT)).length === after.filter(row => isRecent(row, LIMIT)).length, 'all of them');
    const { results, run: next } = await store.trimmer(archive, 0.99);
    same([await next(), results], [0, [null]], 'and it ends when nothing is left to delete');
    store.now += DAY;
    ok(await (await store.trimmer(archive, 0.99)).run() > 0 && archive.completeFrom() === '2027-04-02', 'a day later one more day may go');
}

async function gently(store) {
    // วันแรกคึกคักมาก: รายการย่อยเกินหนึ่งชุด
    const busy = Array.from({ length: 450 }, (_, i) => ({ id: 'busy-' + i, timestamp: new Date(startOfDay('2027-03-01') + 15 * HOUR + i).toISOString(), category: 'game', type: 'info', roomId: 'R0', gameMode: 'coup', gameModeLabel: '🎯 coup', message: 'ตา', meta: { event: 'coup_history', playerId: ANN } }));
    const archive = await store.fresh(history().concat(busy)), sizes = [], { deleteMany } = store.root;
    store.root.deleteMany = function (filter) { sizes.push(filter._id.$in.length); return deleteMany.apply(this, arguments); };
    try {
        const work = await store.trimmer(archive, 0.71), removed = work.run();
        ok(work.run() === removed || await work.run() === await removed, 'two calls are one job');
        await removed;
        ok(sizes[0] === 200 && Math.max(...sizes) === 200 && work.pauses >= sizes.length, 'small batches with a pause after each');
    } finally { store.root.deleteMany = deleteMany; }
}

async function interrupted(store) {
    const archive = await store.fresh(), shown = await numbers(archive), { deleteMany } = store.root;
    let calls = 0; // วันละหนึ่งชุด: วันที่สามล้มหลังลบไปห้าแถว
    store.root.deleteMany = async function (filter) {
        if (++calls === 3) { await deleteMany.call(this, { _id: { $in: filter._id.$in.slice(0, 5) } }); throw new Error('lost connection'); }
        return deleteMany.apply(this, arguments);
    };
    const first = await store.trimmer(archive, 0.71);
    try { same([await first.run(), first.results], [0, ['lost connection']], 'a failure is told, not thrown'); } finally { store.root.deleteMany = deleteMany; }
    const from = archive.completeFrom(), rows = await store.rows();
    ok(from === '2027-03-04' && thinned(rows).some(row => dayOf(row.at.getTime()) === '2027-03-03' && row.entry.meta.event === 'join'), 'the day is marked before its first row goes');
    same(await numbers(archive), shown, 'the numbers do not notice');
    const again = await store.open();
    // รอบทดสอบที่เพิ่งรู้ทีหลังทำให้ต้องคิดยอดใหม่: วันที่ลบไปครึ่งเดียวต้องไม่ถูกคิดใหม่
    again.add(debugRow(store, 'd2', 'R2', 'g2'));
    await again.getReport({ days: 1, fresh: '1' }, context);
    same((await numbers(again)).slice(10, 15), shown.slice(10, 15), 'nor after a restart, also when a game of that day turns out to be a test');
    await (await store.trimmer(again, 0.71)).run();
    const end = await store.rows();
    ok(again.completeFrom() > from && !thinned(end).some(row => !isRecent(row, again.completeFrom()) && !(row.debug && row.gameKey) && row.entry.gameMode !== 'liar'), 'the next run finishes that day and goes on');
}

function debugRow(store, id, roomId, gameId) {
    return { id: 'debug-' + id, timestamp: new Date(store.now - 1000).toISOString(), category: 'game', type: 'info', roomId, roomName: 'ห้อง ' + roomId, gameMode: 'coup', gameModeLabel: '🎯 coup', message: 'แอดมินเปิดไพ่', meta: { event: 'coup_history', gameId, debugUsed: true } };
}
const MARCH = { period: 'month', month: '2027-03' };

async function lateNews(store) {
    let archive = await store.fresh();
    await (await store.trimmer(archive, 0.71)).run();
    const march = async () => { const report = await archive.getReport({ ...MARCH, fresh: '1' }, context); return { report: JSON.parse(JSON.stringify({ ...report, activity: null })), total: report.activity.total }; };
    const before = await march(), at = minutes => new Date(startOfDay('2027-03-06') + minutes * 60000).toISOString();
    const row = (id, minutes, category, meta) => ({ id, timestamp: at(minutes), category, type: 'info', roomId: 'LATE', roomName: 'ห้อง LATE', gameMode: 'coup', gameModeLabel: '🎯 coup', message: id, meta });
    archive.add(row('late-join', 660, 'join', { event: 'join', playerId: ANN }));
    same(await march(), before, 'a small row of a day whose small rows are gone was counted long ago');
    archive.add(row('late-start', 661, 'game', { event: 'game_start', gameId: 'late', participantIds: [ANN, BEN] }));
    const one = await march();
    same([one.report.summary.starts, one.report.summary.joins, one.report.summary.ends, one.total], [before.report.summary.starts + 1, before.report.summary.joins, before.report.summary.ends, before.total + 1], 'a round that was missing is added to what is stored');
    same(one.report.people.find(person => person.playerId === ANN).events, before.report.people.find(person => person.playerId === ANN).events + 1, 'nothing of that day is counted again');
    archive.add(debugRow(store, 'late', 'LATE', 'late'));
    archive.add(debugRow(store, 'old', 'R3', 'g3'));
    same(await march(), one, 'a game that turns out to be a test later changes no closed day');
    archive = await store.open();
    same(await march(), one, 'also after a restart');
    // แถวเริ่มเกมที่มาช้าของเกมที่รู้อยู่แล้วว่าเป็นเกมทดสอบ (วันที่ยังครบจะคิดยอดใหม่ทั้งวัน)
    archive.add({ ...row('late-test', 1003, 'game', { event: 'game_end', gameId: 't2', participantIds: [ANN, BEN] }), roomId: 'T2', timestamp: new Date(startOfDay('2027-03-03') + 1003 * 60000).toISOString() });
    const two = await march();
    same([two.total, two.report.summary], [one.total + 1, one.report.summary], 'a late row of a test game leaves the day as it is stored');
    // วันที่แถวยังครบแก้ย้อนหลังได้เหมือนเดิม
    const april = async () => (await archive.getReport({ period: 'month', month: '2027-04', fresh: '1' }, context)).summary, was = await april();
    archive.add(debugRow(store, 'young', 'R40', 'g40'));
    const now = await april();
    same([now.starts, now.ends, now.testStarts, now.joins], [was.starts - 1, was.ends - 1, was.testStarts + 1, was.joins], 'a complete day is still corrected');
}

async function newVersion(store) {
    const archive = await store.fresh();
    await (await store.trimmer(archive, 0.71)).run();
    const shown = await numbers(archive), from = archive.completeFrom();
    // เหมือนเพิ่งขึ้น VERSION ใหม่: ของที่เก็บไว้ทั้งหมดเป็นของรุ่นก่อน และยอดของวันที่ยังครบคิดแบบเก่า (ผิด)
    const docs = (await store.daily.find({}).lean()).filter(doc => doc.mode !== undefined);
    for (const doc of docs)
        await store.daily.replaceOne({ _id: doc._id }, { ...doc, version: 0, data: doc.day < from ? doc.data : { ...doc.data, total: 1, counts: { ...doc.data.counts, starts: 999 } } });
    await store.root.updateMany({}, { $set: { dailyVersion: -1 } });
    const sizes = [], { updateMany } = store.root;
    store.root.updateMany = function (filter) { sizes.push(filter._id ? filter._id.$in.length : Infinity); return updateMany.apply(this, arguments); };
    let next;
    try { next = await store.open(); } finally { store.root.updateMany = updateMany; }
    ok(sizes.length > 2 && Math.max(...sizes) <= 1000, 'a new way of counting starts with short writes, however long the history is');
    await next.getReport({ period: 'all', fresh: '1' }, context);
    same(await numbers(next), shown, 'a new way of counting counts complete days again and keeps the stored totals of the others');
    ok((await store.rows()).every(row => row.dailyVersion === 1), 'and is finished afterwards');
    next.add({ ...debugRow(store, 'later', 'R1', 'g-later'), timestamp: new Date(startOfDay('2027-03-02') + HOUR).toISOString(), meta: { event: 'game_start', gameId: 'g-later', participantIds: [ANN] } });
    const { summary } = await next.getReport({ ...MARCH, fresh: '1' }, context), old = shown[10].summary;
    same([summary.starts, summary.joins], [old.starts + 1, old.joins], 'stored totals of an older version can still be added to');
}

async function incomplete(store) {
    let archive = await store.fresh();
    const shown = await numbers(archive), id = JSON.stringify(['2027-03-05', 'coup']), spare = JSON.stringify(['2027-03-06', 'coup']);
    // ยอดที่เก็บไว้ขาดไปบางแถว (เคยมีสองเซิร์ฟเวอร์บวกพร้อมกัน) · อีกวันหายไปทั้งก้อน
    const doc = await store.daily.findById(id).lean();
    await store.daily.replaceOne({ _id: id }, { ...doc, data: { ...doc.data, total: doc.data.total - 3, counts: { ...doc.data.counts, joins: 0 } } });
    await store.daily.deleteMany({ _id: spare });
    archive = await store.open();
    assert.notDeepEqual(await numbers(archive), shown);
    await (await store.trimmer(archive, 0.71)).run();
    same(await numbers(await store.open()), shown, 'totals that miss rows are counted again while everything is still there');
    // แถวที่ยังไม่ถูกนับเข้ายอด ต้องถูกนับก่อน
    archive = await store.fresh();
    archive.add({ id: 'waiting', timestamp: new Date(startOfDay('2027-03-01') + 11 * HOUR).toISOString(), category: 'join', type: 'info', roomId: 'R0', gameMode: 'coup', gameModeLabel: '🎯 coup', message: 'แอน เข้าห้อง', meta: { event: 'join', playerId: ANN } });
    await archive.flush();
    // เพิ่งรู้ว่าเกมของวันแรกๆ เป็นเกมทดสอบ: ต้องแก้ยอดให้เสร็จก่อนปิดวัน
    archive.add(debugRow(store, 'waiting', 'R1', 'g1'));
    await archive.flush();
    // แถวที่โผล่มาระหว่างกำลังลบวันเดียวกัน
    const { deleteMany } = store.root, late = { id: 'sneaky', timestamp: new Date(startOfDay('2027-03-01') + 12 * HOUR).toISOString(), category: 'join', type: 'info', roomId: 'R0', gameMode: 'coup', gameModeLabel: '🎯 coup', message: 'เบน เข้าห้อง', meta: { event: 'join', playerId: BEN } };
    let done = false;
    store.root.deleteMany = async function () {
        if (!done) await store.root.bulkWrite([{ updateOne: { filter: { _id: 'log:sneaky' }, update: { $setOnInsert: { at: new Date(late.timestamp), entry: late, dailyVersion: 0, dailyRebuild: false, debug: false, gameKey: null } }, upsert: true } }]);
        done = true;
        return deleteMany.apply(this, arguments);
    };
    try { await (await store.trimmer(archive, 0.71)).run(); } finally { store.root.deleteMany = deleteMany; }
    const { summary } = await archive.getReport({ ...MARCH, fresh: '1' }, context), old = shown[10].summary;
    same([summary.joins, summary.starts, summary.testStarts], [old.joins + 2, old.starts - 1, old.testStarts + 1], 'a row that was not counted yet is counted before it goes, and a correction is finished before the day is closed');
}

/** ลบบัญชีทีหลัง: ชื่อในรอบเก่าที่ไม่มีรหัสยังต้องหาเจอ */
async function deletedLater(store) {
    const { createAnonymiser } = require('../managers/anonymise');
    const archive = await store.fresh();
    await (await store.trimmer(archive, 0.71)).run();
    const tool = createAnonymiser([{ playerId: OLD, names: [...archive.namesOf([OLD]).get(OLD)] }], ['แอน', 'เบน']);
    await archive.anonymise(tool, { pause: async () => {}, learnt: async () => {} });
    // ตัวจำลองค้นในรายชื่อของยอดรายวันไม่ได้ ดูส่วนนั้นเฉพาะ MongoDB จริง
    const text = JSON.stringify([await store.rows(), store.name === 'MongoDB' ? await store.daily.find({}).lean() : []]);
    ok(!text.includes(OLD) && !text.includes('โอลด์') && text.includes('ใครสักคน'), 'deleting a player later still finds the name in rounds that have only names');
}

async function files() {
    const file = path.join(process.env.GAME_DATA_DIR, 'files.ndjson'), rows = history(NOW, 100);
    fs.writeFileSync(file, rows.map(entry => JSON.stringify({ key: 'log:' + entry.id, entry })).join('\n') + '\n');
    const archive = createActivityArchive({ useDatabase: false, file, now: () => NOW, dailyRefreshMs: 0 });
    const trim = createActivityTrim({ archive, size: async () => 99 * MB, quotaMb: 100, now: () => NOW });
    same(await trim.run(), 0, 'nothing happens before the history is loaded');
    await archive.init();
    same([await trim.run(), fs.readFileSync(file, 'utf8').trim().split('\n').length], [0, rows.length], 'files are never shortened');
}

const CASES = [room, almostFull, limits, gently, interrupted, lateNews, newVersion, incomplete, deletedLater];

async function mongoMode(url) {
    const target = new URL(url);
    if (!['127.0.0.1', 'localhost'].includes(target.hostname)) throw new Error('DATA_TEST_MONGO_URL must be a local test database');
    target.pathname = '/trim_test_' + randomUUID().replaceAll('-', '');
    const mongoose = require('mongoose'), { ActivityArchive: root, ActivityDaily: daily } = require('../managers/models');
    await mongoose.connect(target.href, { serverSelectionTimeoutMS: 10000 });
    let app;
    try {
        await Promise.all([root.init(), daily.init()]);
        const store = storeOf('MongoDB', root, daily, async rows => rows.length && root.collection.insertMany(rows));
        for (const run of CASES) await run(store);
        // เว็บจริงกับขนาดจริงของฐานข้อมูล
        const { databaseSize } = require('../managers/healthWatch'), now = Date.now();
        await store.fresh([]);
        await root.collection.insertMany(history(now, 240).map(entry => ({ _id: 'log:' + entry.id, at: new Date(entry.timestamp), entry: { ...entry, message: entry.message.padEnd(2000, '.') } })));
        const full = await databaseSize(), count = await root.countDocuments({}), quota = full / 0.72;
        ok(full > count * 2000, 'the size of the database is what the rows and their indexes take');
        app = await require('./appTestServer')({ MONGO_URL: target.href, DB_QUOTA_MB: String(quota / MB), ACTIVITY_TRIM_CHECK_MS: '300', HEALTH_CHECK_MS: '200' });
        const boss = await app.admin(), fact = async () => (await (await boss.get('/admin/api/health')).json()).facts.find(item => item.id === 'activity');
        const shown = await app.until(async () => { const { value } = await fact(); return /^เก็บครบตั้งแต่ \d+ .+ \d{4}$/.test(value) && value; }, 'the clean-up', 40000);
        await app.until(async () => await databaseSize() < quota * 0.6, 'the room', 30000);
        ok(shown && await root.countDocuments({}) < count, 'the running site keeps the database below the line and tells the admin');
        ok(!/trim failed/.test(app.logs()), 'without errors');
    } finally {
        await app?.stop();
        await mongoose.connection.dropDatabase();
        await mongoose.disconnect();
    }
}

(async () => {
    const root = createTestModel(), daily = createTestModel();
    const store = storeOf('memory', root, daily, async rows => rows.forEach(row => root.data.set(row._id, structuredClone(row))));
    for (const run of CASES) await run(store);
    await files();
    console.log(`Activity log size: ${checks} checks passed`);
    if (!process.env.DATA_TEST_MONGO_URL) return console.log('Activity log size with MongoDB skipped: DATA_TEST_MONGO_URL is not set');
    checks = 0;
    await mongoMode(process.env.DATA_TEST_MONGO_URL);
    console.log(`Activity log size with MongoDB: ${checks} checks passed`);
})().catch(error => { console.error(error); process.exitCode = 1; });

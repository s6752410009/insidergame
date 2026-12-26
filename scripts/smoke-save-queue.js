/**
 * คิวบันทึกลงฐานข้อมูล (managers/saveQueue.js) กับฐานข้อมูลจำลองและนาฬิกาจำลอง — ไม่ต้องมี MongoDB
 */
'use strict';

const assert = require('node:assert/strict');
const { mock } = require('node:test');

let now = 0;
performance.now = () => now;
mock.timers.enable({ apis: ['setTimeout'] });
const errors = [];
console.error = (...parts) => errors.push(parts.join(' '));
console.log = () => {};
const { createSaveQueue, isNoRoom, onSaveResult } = require('../managers/saveQueue');

const breathe = async () => { for (let i = 0; i < 30; i += 1) await Promise.resolve(); };
/** เลื่อนเวลาไปข้างหน้าทีละนิด ให้งานที่ค้างได้ทำต่อ */
async function pass(ms) {
    for (let left = ms; left > 0; left -= 10) {
        now += Math.min(10, left);
        mock.timers.tick(Math.min(10, left));
        await breathe();
    }
}

function network(message = 'connection closed') {
    return Object.assign(new Error(message), { name: 'MongoNetworkError' });
}

/** ฐานข้อมูลจำลอง: answer(ops) กำหนดว่าจะตอบอย่างไร */
function setup(options = {}) {
    const rows = new Map();
    const writes = [];
    const world = { rows, writes, answer: async () => ({}) };
    world.queue = createSaveQueue({
        name: 'test',
        model: () => ({
            bulkWrite(ops, settings) {
                writes.push({ at: now, ops: JSON.parse(JSON.stringify(ops)), timeoutMS: settings.timeoutMS });
                return world.answer(ops);
            }
        }),
        row: id => rows.get(id) || null,
        ...options
    });
    world.ids = index => writes[index].ops.map(op => (op.updateOne || op.deleteOne).filter.playerId);
    world.values = index => writes[index].ops.map(op => op.updateOne && op.updateOne.update.$set.n);
    return world;
}

const cases = {
    async 'หลายการแก้รวมเป็นครั้งเดียว ทั้งแถว ค่าล่าสุด'() {
        const w = setup();
        w.rows.set('a', { n: 1, google: undefined, createdAt: '2026-01-01T00:00:00.000Z' });
        w.queue.mark('a');
        w.rows.get('a').n = 2;
        w.queue.mark('a');
        w.queue.mark('gone');
        assert.equal(w.writes.length, 0, 'ยังไม่เขียนทันที');
        await pass(60);
        assert.equal(w.writes.length, 1);
        const [first, second] = w.writes[0].ops;
        assert.equal(first.updateOne.update.$set.n, 2);
        assert.equal(first.updateOne.update.$set.createdAt, '2026-01-01T00:00:00.000Z', 'วันที่สร้างไม่เปลี่ยน');
        assert.deepEqual(first.updateOne.update.$unset, { google: 1 }, 'ช่องที่ไม่มีค่าถูกเอาออก');
        assert.equal(first.updateOne.upsert, true, 'แถวที่ยังไม่มีถูกสร้าง');
        assert.deepEqual(second, { deleteOne: { filter: { playerId: 'gone' } } }, 'แถวที่ไม่มีในหน่วยความจำแล้ว = ลบ');
        assert.equal(w.queue.unsaved(), 0);
        await pass(120000);
        assert.equal(w.writes.length, 1, 'ลงแล้วไม่เขียนซ้ำ');
    },

    async 'ไม่มีการเขียนซ้อนกัน'() {
        const w = setup();
        let finish;
        w.answer = () => new Promise(resolve => { finish = resolve; });
        w.rows.set('a', { n: 1 });
        w.queue.mark('a');
        await pass(60);
        w.rows.set('a', { n: 2 });
        w.queue.mark('a');
        w.queue.flush();
        await pass(500);
        assert.equal(w.writes.length, 1, 'รอการเขียนก่อนหน้าให้จบ');
        finish({});
        await pass(60);
        assert.deepEqual([w.writes.length, w.values(1)], [2, [2]], 'แล้วเขียนค่าล่าสุด');
        finish({});
        await breathe();
        assert.equal(w.queue.unsaved(), 0);
    },

    async 'ฐานข้อมูลไม่ตอบ ลองใหม่เองห่างขึ้นเรื่อยๆ แล้วลงครบ'() {
        const w = setup();
        const results = [];
        const stop = onSaveResult((name, error) => results.push(`${name}:${error ? error.message : 'ok'}`));
        errors.length = 0;
        w.answer = async () => { throw network(); };
        w.rows.set('a', { n: 1 });
        w.queue.mark('a');
        await pass(60);
        w.rows.set('b', { n: 5 });
        w.queue.mark('b');
        await pass(30000);
        const gaps = w.writes.slice(1).map((write, i) => Math.round((write.at - w.writes[i].at) / 1000));
        assert.deepEqual(gaps, [3, 6, 10, 10], 'เว้นช่วง');
        assert.deepEqual(w.ids(1).sort(), ['a', 'b'], 'แถวที่เปลี่ยนระหว่างนั้นไปด้วยกัน');
        assert.equal(errors.filter(line => line.includes('[save] test')).length, 1, 'บอกในบันทึกไม่เกินนาทีละครั้ง');
        w.answer = async () => ({});
        await pass(10000);
        assert.equal(w.queue.unsaved(), 0);
        assert.deepEqual([results[0], results[results.length - 1]], ['test:connection closed', 'test:ok'], 'บอกผลให้คนที่ฟังอยู่');
        stop();
        const before = w.writes.length;
        await pass(70000);
        assert.equal(w.writes.length, before + 1, 'คำสั่งที่ไม่รู้ผลอาจไปถึงทีหลัง จึงเขียนค่าล่าสุดซ้ำอีกครั้งเดียว');
        await pass(120000);
        assert.equal(w.writes.length, before + 1);
    },

    async 'มีคนรอผลอยู่ ลองเขียนเลย ไม่รอถึงรอบลองใหม่'() {
        const w = setup();
        w.answer = async () => { throw network(); };
        w.rows.set('a', { n: 1 });
        w.queue.mark('a');
        await pass(20000); // เว้นช่วงห่างขึ้นถึง 10 วินาทีแล้ว
        w.answer = async () => ({});
        w.rows.set('b', { n: 2 });
        w.queue.mark('b');
        let saved;
        w.queue.saved('b', 5000).then(result => { saved = result; });
        await pass(100);
        assert.equal(saved, true);
    },

    async 'แถวที่ฐานข้อมูลไม่รับไม่กั้นแถวอื่น'() {
        for (const style of ['server', 'cast', 'batch']) {
            const w = setup();
            const isBad = op => op.updateOne.filter.playerId === 'bad' && op.updateOne.update.$set.n < 0;
            w.answer = async ops => {
                const index = ops.findIndex(isBad);
                if (index === -1) return {};
                if (style === 'server') throw Object.assign(new Error('refused'), { name: 'MongoBulkWriteError', writeErrors: [{ err: { index, errmsg: 'refused' } }] });
                if (style === 'cast') return { mongoose: { results: ops.map(op => (isBad(op) ? new Error('cast') : null)) } };
                throw Object.assign(new Error('Document is larger than the maximum size'), { name: 'MongoInvalidArgumentError' });
            };
            ['a', 'b', 'bad', 'c', 'd'].forEach(id => { w.rows.set(id, { n: id === 'bad' ? -1 : 1 }); w.queue.mark(id); });
            await pass(60);
            assert.equal(w.queue.unsaved(), 1, `${style}: เหลือแค่แถวที่มีปัญหา`);
            assert.equal(await w.queue.flush(100), true, `${style}: ที่เหลือลงครบแล้ว`);
            const before = w.writes.length;
            await pass(20000);
            assert.ok(w.writes.length > before, `${style}: ลองแถวนั้นใหม่ภายหลัง`);
            assert.ok(w.writes.slice(before).every(write => write.ops.length === 1), `${style}: ไม่เขียนแถวอื่นซ้ำ`);
            w.rows.set('bad', { n: 7 });
            w.queue.mark('bad');
            await pass(3100);
            assert.equal(w.queue.unsaved(), 0, `${style}: แก้ค่าแล้วลงได้`);
        }
    },

    async 'พื้นที่ฐานข้อมูลเต็ม: ไม่ใช่ความผิดของแถวไหน ทุกแถวยังค้างอยู่'() {
        const full = { code: 8000, errmsg: 'you are over your space quota, using 513 MB of 512 MB' };
        for (const [style, error] of Object.entries({
            whole: Object.assign(new Error(full.errmsg), { name: 'MongoServerError', code: 8000 }),
            row: Object.assign(new Error(full.errmsg), { name: 'MongoBulkWriteError', writeErrors: [{ index: 0, ...full }] })
        })) {
            const w = setup();
            const told = [];
            const quiet = onSaveResult((name, problem) => told.push(Boolean(problem && isNoRoom(problem))));
            w.answer = async () => { throw error; };
            ['a', 'b'].forEach(id => { w.rows.set(id, { n: 1 }); w.queue.mark(id); });
            await pass(60);
            assert.deepEqual([w.queue.unsaved(), await w.queue.flush(0), told], [2, false, [true]], `${style}: ยังไม่ลงทั้งคู่ และบอกสาเหตุ`);
            w.answer = async () => ({});
            await pass(20000);
            assert.deepEqual([w.queue.unsaved(), told.at(-1)], [0, false], `${style}: มีที่ว่างแล้วลงเอง`);
            quiet();
        }
        assert.equal(isNoRoom(Object.assign(new Error('bad auth'), { code: 8000 })), false, 'รหัสเดียวกันแต่คนละเรื่อง');
    },

    async 'เขียนให้หมดก่อนปิดเครื่อง และรอเฉพาะแถว'() {
        const w = setup();
        w.answer = () => new Promise(() => {});
        w.rows.set('a', { n: 1 });
        w.queue.mark('a');
        const flushed = w.queue.flush(400);
        const saved = w.queue.saved('a', 300);
        await pass(500);
        assert.deepEqual([await flushed, await saved], [false, false], 'ไม่ตอบ = บอกว่ายังไม่ลง ไม่ค้างรอตลอดไป');
        assert.ok(w.writes[0].timeoutMS <= 400, 'คำสั่งเขียนอยู่ไม่เกินเวลาที่เหลือ');
        const other = setup();
        for (let i = 0; i < 450; i += 1) { other.rows.set(`p${i}`, { n: i }); other.queue.mark(`p${i}`, 60000); }
        const one = other.queue.saved('p3', 1000);
        assert.equal(await other.queue.flush(), true, 'แถวที่ยังไม่ถึงเวลาก็เขียนด้วย');
        assert.equal(await one, true, 'บอกเมื่อแถวนั้นลงแล้ว');
        assert.deepEqual(other.writes.map(write => write.ops.length), [200, 200, 50], 'แบ่งเป็นชุดเล็ก');
        assert.equal(await other.queue.saved('p3', 1000), true, 'ไม่มีอะไรค้าง = ตอบทันที');
        other.queue.mark('p3');
        other.queue.reset();
        await pass(1000);
        assert.equal(other.writes.length, 3, 'โหลดใหม่แล้วของเก่าในคิวไม่ถูกเขียน');
    }
};

let current = '';
// นาฬิกาจำลอง: ถ้ามีอะไรค้างรอ โปรเซสจะจบเงียบๆ → ต้องนับว่าตก
process.on('exit', code => { if (current && !code) { process.stderr.write(`FAIL: ${current} (ค้าง)\n`); process.exitCode = 1; } });
(async () => {
    for (const [name, run] of Object.entries(cases)) {
        current = name;
        await run().catch(error => { process.stderr.write(`FAIL: ${name}\n${error.message}\n`); process.exit(1); });
    }
    current = '';
    process.stdout.write(`save queue: ${Object.keys(cases).length} cases passed\n`);
    process.exit(0);
})();

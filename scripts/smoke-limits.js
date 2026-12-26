#!/usr/bin/env node
/**
 * คนเดียวหรือเครื่องเดียวที่ยิงรัวๆ ต้องไม่ทำให้คนอื่นช้า และไม่ทำให้ที่เก็บข้อมูลเต็ม
 * ส่วนคนเล่นปกติต้องไม่ชนโควตาเลย
 *   node scripts/smoke-limits.js
 */
const assert = require('node:assert/strict');
const { startSite, until, delay } = require('./liveSite');

let checks = 0;
const ok = (value, label) => { assert.ok(value, label); checks++; };
const same = (actual, expected, label) => { assert.deepEqual(actual, expected, label); checks++; };
const times = count => Array.from({ length: count }, (_, index) => index);
const from = address => ({ 'x-forwarded-for': address });

/** ตัวนับ: ครบช่วงเวลาแล้วเริ่มใหม่ และแต่ละคนนับแยกกัน */
function countsPerWindow() {
    const rateLimit = require('../managers/rateLimit');
    same(times(4).map(() => rateLimit.allow('a', 3, 1000, 0)), [true, true, true, false], 'ครบโควตาแล้วไม่ให้ต่อ');
    same(rateLimit.allow('b', 3, 1000, 0), true, 'คนอื่นนับแยก');
    same([rateLimit.allow('a', 3, 1000, 999), rateLimit.allow('a', 3, 1000, 1000)], [false, true], 'หมดช่วงเวลาแล้วเริ่มนับใหม่');
    same([rateLimit.used('c', 0), rateLimit.hit('c', 1000, 0), rateLimit.used('c', 0), rateLimit.used('c', 1000)], [0, 1, 1, 0], 'ดูยอดได้โดยไม่นับเพิ่ม');
}

(async () => {
    countsPerWindow();
    const site = await startSite();
    try {
        const host = await site.person('หัวห้อง'), guest = await site.person('แขก'), visitor = await site.person('คนดูรายชื่อห้อง');

        // ---------- บัญชีใหม่จากที่เดียวกัน ----------
        const start = address => site.device().request('/api/identity/start', { method: 'POST', body: {}, headers: from(address) });
        const crowd = [];
        for (const batch of times(25)) crowd.push(...await Promise.all(times(20).map(() => start('10.0.9.1')))); // ทั้งโรงเรียนเข้าพร้อมกัน
        same(crowd.filter(answer => answer.json.success).length, 500, 'เข้าใหม่ 500 คนใน 1 ชั่วโมงจากเน็ตเส้นเดียวได้');
        const extra = await start('10.0.9.1');
        same([extra.status, extra.json.success], [429, false], 'มากกว่านั้นต้องรอ');
        ok(extra.json.error.includes('รอ'), 'บอกว่าต้องทำอะไร');
        same((await start('10.0.9.2')).json.success, true, 'เน็ตเส้นอื่นเข้าได้ตามปกติ');
        const known = site.device();
        const back = await known.request('/api/identity/start', { method: 'POST', body: { code: host.code }, headers: from('10.0.9.1') });
        same([back.json.success, back.json.playerId], [true, host.id], 'บัญชีเดิมกลับเข้าได้แม้เน็ตเส้นนี้เต็มโควตาคนใหม่');

        // ---------- รายชื่อห้องส่งให้ทุกคนไม่เกินวินาทีละครั้ง ----------
        const { roomId } = await host.createRoom({ name: 'ห้องแรก' });
        await guest.joinRoom(roomId);
        await delay(2200); // ให้รอบส่งของตอนเข้าห้องจบก่อน
        visitor.socket.events.length = 0;
        for (const turn of times(40)) host.emit('updateRoom', { roomId, name: 'ชื่อที่ ' + turn, maxPlayers: 8 });
        await delay(300);
        same(visitor.got('roomListUpdate').length, 1, 'แก้ 40 ครั้งรวด คนอื่นได้รายชื่อทันทีครั้งเดียว');
        await until(() => visitor.got('roomListUpdate').at(-1).some(room => room.name === 'ชื่อที่ 39'), 'รอบถัดไปเป็นชื่อล่าสุด', 2000);
        same(visitor.got('roomListUpdate').length, 2, 'รวมแล้วสองครั้ง');

        // ---------- แชทรัว ----------
        for (const turn of times(60)) host.emit('sendMessage', { message: 'รัว' + turn });
        await until(() => host.got('chatError').length, 'คนรัวรู้ว่าเร็วไป');
        await delay(200);
        same(guest.got('newMessage').filter(message => message.message.startsWith('รัว')).length, 20, 'คนในห้องเห็นแค่ 20 ข้อความต่อ 10 วินาที');
        guest.emit('sendMessage', { message: 'เรายังคุยได้' });
        await until(() => host.got('newMessage').some(message => message.message === 'เรายังคุยได้'), 'คนอื่นในห้องไม่โดนไปด้วย');

        // ---------- สร้างห้องรัว ----------
        const made = [];
        for (const turn of times(31)) made.push(turn % 2
            ? (await visitor.request('/api/rooms', { method: 'POST', body: { gameMode: 'insider', maxPlayers: 8 } })).json
            : await visitor.ask('createRoom', { playerId: visitor.id, gameMode: 'insider', maxPlayers: 8 }));
        same([made.filter(answer => answer.success).length, made.at(-1).success], [30, false], 'คนหนึ่งสร้างได้ 30 ห้องต่อนาที นับรวมทุกทาง');
        ok(made.at(-1).error.includes('รอ'), 'บอกว่าต้องรอ');
        const place = from('10.0.9.3'), doors = [];
        const builders = await Promise.all(times(11).map(() => site.device().open()));
        for (const batch of times(28)) doors.push(...await Promise.all(builders.map(builder => builder.request('/api/rooms', { method: 'POST', body: { gameMode: 'insider', maxPlayers: 8 }, headers: place }))));
        same(doors.filter(answer => answer.json.success).length, 300, 'เปลี่ยนบัญชีไปเรื่อยๆ จากเน็ตเส้นเดียวก็ได้ 300 ห้องต่อ 10 นาที');

        // ---------- เน็ตค้างตอนวาดรูป: เส้นที่ค้างอยู่มาถึงพร้อมกันหมด ----------
        const fast = answers => answers.filter(answer => /เร็วเกินไป/.test(answer.error)).length;
        const strokes = count => Promise.all(times(count).map(() => guest.ask('drawguess_stroke', {})));
        same(fast(await strokes(1500)), 0, 'วาดค้างไว้หนึ่งนาที ส่งถึงครบ');
        same((await guest.socket.timeout(8000).emitWithAck('getRoomList')).success, true, 'และแท็บนั้นยังกลับเข้าห้องหรือกดอย่างอื่นได้');
        ok(fast(await strokes(1600)) > 0, 'แต่ก็มีเพดาน');

        // ---------- แท็บเดียวยิงทุกอย่างรัวๆ ----------
        const flood = await Promise.all(times(500).map(() => new Promise(done => visitor.socket.emit('getRoomList', done))));
        same([flood.filter(answer => answer.success).length <= 400, flood.at(-1).success], [true, false], 'แท็บหนึ่งสั่งได้ 400 ครั้งต่อ 10 วินาที ที่เกินได้คำตอบว่าต้องรอ');
        same((await guest.socket.timeout(8000).emitWithAck('getRoomList')).success, true, 'แท็บของคนอื่นใช้ได้ตามปกติ');

        // ---------- ข้อความก้อนใหญ่ ----------
        const big = await guest.connect(), closed = new Promise(done => big.once('disconnect', () => done(true)));
        big.emit('sendMessage', { message: 'ก'.repeat(300 * 1024) });
        same(await Promise.race([closed, delay(4000).then(() => false)]), true, 'ส่งก้อนใหญ่เกินไป แท็บนั้นหลุดไปเอง');
        const words = times(200).map(index => 'คำของห้องเรายาวๆ' + index);
        const wordy = await host.createRoom({ gameMode: 'drawguess', drawguessCustomWords: words.join(', ') });
        same((await host.ask('getRoomSecrets', {})).drawguessCustomWords.length, 200, 'คำของห้อง 200 คำยังส่งได้ในครั้งเดียว');
        ok(wordy.success, 'สร้างห้องพร้อมคำของห้อง');
    } finally {
        await site.stop();
    }
    console.log(`Limits: OK (${checks} checks)`);
})().catch(error => { console.error(error); process.exitCode = 1; });

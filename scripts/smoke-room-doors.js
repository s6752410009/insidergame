#!/usr/bin/env node
/**
 * ใครเข้าห้องได้ ใครคุยในห้องได้ และหน้าเว็บรู้อะไรเกี่ยวกับห้องบ้าง
 *   node scripts/smoke-room-doors.js
 */
const assert = require('node:assert/strict');
const { startSite, until, delay } = require('./liveSite');
const { getAvailableGameModes } = require('../games/engineRegistry');

let checks = 0;
const ok = (value, label) => { assert.ok(value, label); checks++; };
const same = (actual, expected, label) => { assert.deepEqual(actual, expected, label); checks++; };

const PASSWORD = 'บ้านเราเข้าได้';
const lastUpdate = device => device.got('roomUpdate').at(-1);
const seats = device => lastUpdate(device).players.map(player => player.playerId);
const heard = (socket, text) => socket.got('newMessage').some(message => message.message === text);
/** ส่งแชทจากแท็บหนึ่ง แล้วดูว่าอีกคนได้ยินไหม */
async function says(socket, listener, text) {
    socket.emit('sendMessage', { message: text });
    await delay(120);
    return heard(listener.socket, text);
}

(async () => {
    const site = await startSite();
    try {
        const admin = await site.admin();
        await admin.ask('admin_authenticate', { token: /const adminToken = "([^"]+)"/.exec((await admin.request('/admin')).text)[1] });
        const host = await site.person('หัวห้อง'), guest = await site.person('แขก'), other = await site.person('อีกคน');
        const { roomId } = await host.createRoom();

        // ---------- แชทได้เฉพาะคนที่นั่งอยู่ (หลายแท็บ) ----------
        await guest.joinRoom(roomId);
        const firstTab = guest.socket, secondTab = await guest.connect();
        secondTab.emit('setRoom', { roomId, playerId: guest.id });
        await delay(60);
        ok(await says(secondTab, host, 'สวัสดีจากแท็บสอง'), 'นั่งอยู่ คุยได้ทุกแท็บ');
        await firstTab.ask('leaveRoom', { playerId: guest.id, roomId });
        same(await says(secondTab, host, 'ออกแล้วยังคุย'), false, 'ออกจากห้องแล้ว อีกแท็บก็คุยต่อไม่ได้');
        host.emit('sendMessage', { message: 'คุยกันในห้อง' });
        await delay(120);
        same(heard(secondTab, 'คุยกันในห้อง'), false, 'และไม่ได้ยินห้องแล้ว');

        // ---------- เตะ ----------
        const back = await secondTab.ask('joinRoom', { roomId, playerId: guest.id });
        same(back.success, true, 'ออกเอง กลับเข้าเองได้');
        for (const tab of [firstTab, secondTab]) tab.emit('setRoom', { roomId, playerId: guest.id });
        await delay(60);
        same((await host.ask('kickPlayer', { targetPlayerId: guest.id })).success, true, 'หัวห้องเตะได้');
        await until(() => firstTab.got('kickedFromRoom').length && secondTab.got('kickedFromRoom').length, 'ทุกแท็บรู้ว่าถูกเตะ');
        for (const tab of [firstTab, secondTab]) same(await says(tab, host, 'ถูกเตะแล้วยังคุย'), false, 'ถูกเตะแล้วคุยไม่ได้สักแท็บ');
        same(lastUpdate(host).kicked, [{ playerId: guest.id, playerName: 'แขก' }], 'หัวห้องเห็นว่าเตะใครไว้');
        const refused = await secondTab.ask('joinRoom', { roomId, playerId: guest.id });
        ok(!refused.success && refused.error.includes('หัวห้อง'), 'กลับเข้าเองไม่ได้ และรู้ว่าต้องให้หัวห้องอนุญาต');
        same((await guest.request('/room/' + roomId)).location, '/rooms?msg=kicked', 'เปิดลิงก์ห้องก็ไม่ได้');
        same((await guest.request('/game/' + roomId)).location, '/room/' + roomId + '?playerId=' + guest.id, 'หน้าเกมก็ส่งไปหน้าห้อง (ซึ่งไม่ให้เข้า)');

        await site.halt();
        await site.boot();
        for (const device of [host, guest, other]) await device.connect();
        host.emit('setRoom', { roomId, playerId: host.id });
        await delay(100);
        same((await guest.joinRoom(roomId)).success, false, 'เปิดเซิร์ฟเวอร์ใหม่ก็ยังจำ');
        await other.joinRoom(roomId);
        same((await other.ask('allowKickedPlayer', { playerId: guest.id })).success, false, 'คนอื่นในห้องอนุญาตแทนไม่ได้');
        same((await host.ask('allowKickedPlayer', { playerId: guest.id })).success, true, 'หัวห้องให้กลับได้');
        same(lastUpdate(host).kicked, [], 'แล้วชื่อหายจากรายการ');
        same((await guest.joinRoom(roomId)).success, true, 'กลับเข้าได้');

        guest.socket.disconnect();
        await until(() => lastUpdate(host).players.find(player => player.playerId === guest.id)?.online === false, 'หัวห้องเห็นว่าแขกหลุด');
        await host.ask('kickPlayer', { targetPlayerId: guest.id });
        await guest.connect();
        same((await guest.joinRoom(roomId)).success, true, 'เก็บที่นั่งของคนที่หลุด ไม่ใช่การไล่ กลับมาได้');

        const adminAgain = await site.admin();
        await adminAgain.ask('admin_authenticate', { token: /const adminToken = "([^"]+)"/.exec((await adminAgain.request('/admin')).text)[1] });
        await adminAgain.ask('admin_kickPlayerFromRoom', { roomId, playerId: guest.id });
        same([guest.got('kickedFromRoom').length > 0, await says(guest.socket, host, 'ยังอยู่ไหม'), (await guest.joinRoom(roomId)).success], [true, false, false], 'แอดมินเว็บเตะก็เหมือนกัน');
        await host.ask('allowKickedPlayer', { playerId: guest.id });

        // ---------- แบน ----------
        await guest.joinRoom(roomId);
        const banTab = await guest.connect();
        host.socket.events.length = 0;
        await adminAgain.ask('admin_banPlayer', { playerId: guest.id, reason: 'ทดสอบ', durationHours: 1 });
        await until(() => !banTab.connected && !guest.sockets.at(-2).connected, 'ทุกแท็บของคนถูกแบนหลุด');
        same(banTab.got('banned').length, 1, 'และรู้ว่าถูกแบน');
        await until(() => lastUpdate(host) && !seats(host).includes(guest.id), 'คนในห้องเห็นว่าออกไปแล้ว');
        checks += 2;
        await guest.connect();
        const doors = [await guest.ask('joinRoom', { roomId, playerId: guest.id }), await guest.createRoom(), (await guest.request('/api/rooms', { method: 'POST', body: { gameMode: 'insider' } })).json];
        same(doors.map(answer => answer.error), Array(3).fill('บัญชีนี้ถูกแบนอยู่'), 'ต่อใหม่ก็เข้าห้อง สร้างห้องไม่ได้');
        same((await guest.request('/room/' + roomId)).location, '/banned', 'เปิดหน้าไหนก็ไปหน้าแจ้งการแบน');
        await adminAgain.ask('admin_unbanPlayer', { playerId: guest.id });
        same((await guest.joinRoom(roomId)).success, true, 'ปลดแบนแล้วเล่นต่อได้');

        // ---------- รออนุมัติ ----------
        await adminAgain.ask('admin_saveSettings', { security: { requireNewPlayerApproval: true } });
        await adminAgain.ask('admin_setPlayerApproval', { playerId: other.id, approved: false });
        await other.ask('leaveRoom', { playerId: other.id, roomId });
        const fresh = await host.createRoom();
        await other.request('/room/' + fresh.roomId);
        await delay(60);
        ok(!seats(host).includes(other.id), 'รออนุมัติอยู่ เปิดลิงก์ห้องก็ยังไม่ได้นั่ง');
        await adminAgain.ask('admin_saveSettings', { security: { requireNewPlayerApproval: false } });

        // ---------- รหัสห้อง ----------
        const locked = await host.createRoom({ locked: true, password: PASSWORD });
        for (let turn = 0; turn < 5; turn++) await guest.joinRoom(locked.roomId, '0000');
        const paused = await guest.joinRoom(locked.roomId, PASSWORD);
        ok(!paused.success && paused.error.includes('รอ'), 'ใส่รหัสผิด 5 ครั้งต้องพัก');
        same((await other.joinRoom(locked.roomId, PASSWORD)).success, true, 'คนอื่นที่รู้รหัสเข้าได้ตามปกติ');
        const strangers = [];
        for (let turn = 0; turn < 7; turn++) strangers.push(await (await site.person('คนแปลก' + turn)).joinRoom(locked.roomId, '1111'));
        ok(strangers.at(-1).error.includes('รอ') && !strangers[0].error.includes('รอ'), 'เปลี่ยนบัญชีไปเรื่อยๆ จากที่เดิมก็ต้องพัก');

        // ---------- รหัสและคำของห้องเป็นของหัวห้อง ----------
        same(await other.ask('getRoomSecrets', {}), { success: false }, 'คนในห้องขอดูรหัสไม่ได้');
        same((await host.ask('getRoomSecrets', {})).password, PASSWORD, 'หัวห้องดูรหัสที่ตั้งไว้ได้');
        const words = Array.from({ length: 12 }, (_, index) => 'คำลับเฉพาะห้อง' + index);
        for (const { id: gameMode } of getAvailableGameModes()) {
            const made = await host.createRoom({ gameMode, locked: true, password: PASSWORD, drawguessCustomWords: words.join(',') });
            ok(made.success, 'สร้างห้อง ' + gameMode);
            other.socket.events.length = 0;
            same((await other.joinRoom(made.roomId, PASSWORD)).success, true, 'เข้าห้อง ' + gameMode);
            const pages = [await other.request('/room/' + made.roomId), await other.request('/game/' + made.roomId)];
            same(pages.map(page => page.status), [200, 200], 'เปิดหน้าห้องและหน้าเกม ' + gameMode);
            const seen = pages.map(page => page.text).join() + JSON.stringify(other.socket.events) + JSON.stringify(host.socket.events);
            same([seen.includes(PASSWORD), seen.includes(words[0])], [false, false], gameMode + ': ไม่ส่งรหัสและคำของห้องให้ใคร');
            if (gameMode === 'drawguess') {
                same([lastUpdate(other).settings.drawguessCustomCount, (await host.ask('getRoomSecrets', {})).drawguessCustomWords], [12, words], 'คนในห้องเห็นแค่จำนวน หัวห้องแก้คำได้');
            }
        }
    } finally {
        await site.stop();
    }
    console.log(`Room doors: OK (${checks} checks)`);
})().catch(error => { console.error(error); process.exitCode = 1; });

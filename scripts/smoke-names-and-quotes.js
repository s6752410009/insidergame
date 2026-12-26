'use strict';
// ชื่อคน ชื่อห้อง และข้อความที่ถูกตอบกลับ บนเซิร์ฟเวอร์จริง (ข้อมูลชั่วคราว)
// ทุกทางที่ตั้งชื่อได้ใช้กฎเดียวกัน · ตอบกลับในแชทได้เฉพาะข้อความที่มีคนพูดจริง
//   node scripts/smoke-names-and-quotes.js
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { startSite, until, delay } = require('./liveSite');
let checks = 0;
const same = (actual, expected, label) => { assert.deepEqual(actual, expected, label); checks++; };
const ok = (value, label) => { assert.ok(value, label); checks++; };

(async () => {
    const site = await startSite();
    try {
        const mark = await site.person('มาร์ค');
        const kee = await site.person('กี้');
        const { roomId } = await mark.createRoom({ name: 'ห้องคุย' });
        ok(roomId, 'สร้างห้องได้');
        same((await kee.joinRoom(roomId)).success, true, 'เพื่อนเข้าห้องได้');

        // ---------- ตอบกลับ ----------
        const say = async (person, message, replyTo) => {
            const seen = kee.got('newMessage').length;
            person.emit('sendMessage', { message, playerName: person.name, replyTo });
            return until(() => kee.got('newMessage').slice(seen).find(entry => entry.playerId === person.id), 'ข้อความ ' + message);
        };
        const first = await say(mark, 'A & B <3');
        const reply = await say(kee, 'ใช่เลย', { id: first.messageId, name: 'คนอื่น', content: 'ไม่ได้พูด', color: 'red;x', extra: 'ก'.repeat(5000) });
        same(reply.replyTo, { id: first.messageId, name: 'มาร์ค', content: 'A & B <3', color: first.color }, 'ข้อความที่ถูกอ้าง = ข้อความจริงในประวัติ');
        for (const fake of [{ name: 'มาร์ค', content: 'ลอยๆ' }, { id: 'msg-x-1', name: 'มาร์ค', content: 'ลอยๆ' }, 'ข้อความ', 5, { id: ['msg'] }]) {
            same((await say(kee, 'ต่อ', fake)).replyTo, null, 'อ้างข้อความที่ไม่มีจริงไม่ได้: ' + JSON.stringify(fake));
        }
        ok(JSON.stringify(reply).length < 1500, 'ข้อความหนึ่งข้อความมีขนาดเล็กเสมอ');
        const source = fs.readFileSync(path.join(__dirname, '..', 'app.js'), 'utf8');
        same(source.split('\n').filter(line => /data\.replyTo/.test(line) && !/quoteFromRoom\(room, '(public|werewolf|ghost)', data\.replyTo\)/.test(line)), [], 'ทุกช่องแชทหาข้อความเดิมจากประวัติของตัวเอง');

        // ---------- ชื่อคน ----------
        same(await mark.rename(`  <b>"มาร์ค"</b>\\  `), { success: true, name: '‹b›”มาร์ค”‹/b›' }, 'เครื่องหมายพิเศษกลายเป็นตัวหน้าตาเหมือนกัน');
        same((await mark.request(`/api/player/${mark.id}/profile`)).json.playerName, '‹b›”มาร์ค”‹/b›', 'ทุกที่เห็นชื่อเดียวกัน');
        same((await mark.rename('มา\u200bร์ค')).name, 'มาร์ค', 'ตัวที่มองไม่เห็นถูกตัดออก');
        for (const [name, reason] of [['System', /สงวน/], ['ระบบ', /สงวน/], ['Аdmin', /สงวน/], ['Mark [Admin]', /สงวน/], ['ก', /อย่างน้อย 2/], ['\u200b\u200b\u200b', /./], ['ก'.repeat(21), /ไม่เกิน 20/], ['กี้', /ถูกใช้แล้ว/], [12345, /./], [{ a: 1 }, /./], [['มาร์ค'], /./], [null, /./]]) {
            const answer = await mark.rename(name);
            same(answer.success, false, 'ตั้งชื่อนี้ไม่ได้: ' + JSON.stringify(name));
            assert.match(answer.error, reason);
            assert.ok(/[ก-๙]/.test(answer.error) && !/is not a function|undefined|Invalid/i.test(answer.error), 'บอกเหตุผลเป็นภาษาไทย: ' + answer.error);
        }
        same((await mark.rename('😀'.repeat(20))).success, true, 'อีโมจิ 20 ตัวนับเป็น 20 ตัวอักษร');
        same((await mark.rename('มาร์ค')).success, true, 'กลับมาใช้ชื่อเดิมได้');

        // ---------- ชื่อที่แอดมินตั้ง ----------
        const admin = await site.admin();
        const token = /adminToken\s*=\s*"([^"]+)"/.exec((await admin.request('/admin')).text)?.[1];
        ok(token, 'หน้าแอดมินมีบัตรผ่านของ socket');
        same((await admin.ask('admin_authenticate', { token })).success, true, 'socket ของแอดมินผ่าน');
        same((await admin.ask('admin_editPlayerName', { playerId: kee.id, newName: ' <i>กี้</i> ' })).success, true, 'แอดมินเปลี่ยนชื่อให้ได้');
        same((await kee.request(`/api/player/${kee.id}/profile`)).json.playerName, '‹i›กี้‹/i›', 'ใช้กฎเดียวกัน');
        for (const newName of ['', '   ', 5, null, 'ก'.repeat(21), 'แอดมินใหญ่']) {
            same((await admin.ask('admin_editPlayerName', { playerId: kee.id, newName })).success, false, 'แอดมินตั้งชื่อนี้ให้คนทั่วไปไม่ได้: ' + JSON.stringify(newName));
        }
        const boss = await admin.ask('admin_createSiteAdmin', { playerName: 'แอดมินมาร์ค' });
        same([boss.success, boss.player?.playerName], [true, 'แอดมินมาร์ค'], 'บัญชีแอดมินเว็บใช้ชื่อแอดมินได้');
        same((await admin.ask('admin_editPlayerName', { playerId: boss.player.playerId, newName: 'Admin 2' })).success, true, 'และเปลี่ยนเป็นชื่อแอดมินอื่นได้');
        same((await admin.ask('admin_createSiteAdmin', { playerName: { toString: 'x' } })).success, false, 'ชื่อต้องเป็นข้อความ');

        // ---------- ชื่อห้อง ----------
        const listed = async id => (await mark.socket.timeout(8000).emitWithAck('getRoomList')).rooms.find(room => String(room.roomId) === String(id));
        for (const [name, expected] of [[12345, null], [['ก'], null], [{ a: 1 }, null], [true, null], ['  ', null], ['ก'.repeat(5000), 'ก'.repeat(40)], [`<img src=x>'"\\`, '‹img src=x›’”'], ['ห้อง\u202eลับ', 'ห้องลับ']]) {
            const made = await mark.createRoom({ name });
            same(made.success, true, 'สร้างห้องได้: ' + JSON.stringify(name).slice(0, 30));
            const room = await listed(made.roomId);
            same(room.name, expected || 'ห้อง ' + made.roomId, 'ชื่อห้องเป็นข้อความเสมอ');
        }
        const http = await mark.request('/api/rooms', { method: 'POST', body: { name: { a: 1 }, gameMode: 'insider', locked: 'yes', dualTraitorMode: 'x', password: { a: 1 } } });
        const viaHttp = await listed(http.json.roomId);
        same([typeof viaHttp.name, viaHttp.locked], ['string', false], 'ทางหน้าเว็บก็ใช้กฎเดียวกัน');

        const mine = await mark.createRoom({ name: 'ห้องของมาร์ค' });
        for (const [updates, expected] of [
            [{ name: 5 }, 'ห้องของมาร์ค'], [{ name: null }, 'ห้องของมาร์ค'], [{ name: '   ' }, 'ห้องของมาร์ค'], [{ name: ['ก'] }, 'ห้องของมาร์ค'],
            [{ name: '<b>ใหม่</b>' }, '‹b›ใหม่‹/b›'], [{ name: 'ข'.repeat(900) }, 'ข'.repeat(40)]
        ]) {
            const answer = await mark.ask('updateRoom', updates);
            same([answer.success, (await listed(mine.roomId)).name], [true, expected], 'แก้ชื่อห้อง ' + JSON.stringify(updates).slice(0, 40));
        }
        const settings = (await mark.ask('updateRoom', { dualTraitorMode: { x: 1 }, locked: 'x', password: ['a'] })).room.settings;
        same([settings.dualTraitorMode, settings.locked, settings.password || null], [false, false, null], 'ค่าเปิด/ปิดเป็นจริงหรือเท็จเท่านั้น');
        same((await mark.ask('updateRoom', { locked: true, password: ' 1234 ' })).room.settings.locked, true, 'ล็อกห้องด้วยรหัสได้');
        same((await listed(mine.roomId)).locked, true, 'รายชื่อห้องบอกว่าล็อก');
        same((await mark.ask('updateRoom', { locked: true, password: '' })).success, true, 'ล็อกโดยไม่มีรหัส');
        same((await listed(mine.roomId)).locked, false, 'ไม่มีรหัส = ไม่ได้ล็อก');
        await delay(10);
        console.log('smoke-names-and-quotes: OK (' + checks + ' checks)');
    } catch (error) {
        console.error(error);
        console.error(site.logs.slice(-1500));
        process.exitCode = 1;
    } finally {
        await site.stop();
    }
    process.exit();
})();

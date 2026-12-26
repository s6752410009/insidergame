/**
 * สิ่งที่ห้องต้องจำข้ามการรีสตาร์ต/อัปเดตเว็บ (โหมดไฟล์ ไม่ต้องมี MongoDB)
 */
'use strict';

const { DATA_DIR } = require('./isolateTestData');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { randomUUID } = require('node:crypto');
const roomManager = require('../managers/roomManager');
const playerManager = require('../managers/playerManager');

const realError = console.error;
let checks = 0;
const equal = (actual, expected, message) => { assert.deepEqual(actual, expected, message); checks += 1; };

(async () => {
    await playerManager.initPlayerManager();
    await roomManager.initRoomManager();
    const guest = randomUUID();
    const open = async (name, gameMode) => roomManager.createRoom({ name, gameMode, maxPlayers: 6 }, (await playerManager.createOrGetPlayer(randomUUID(), `หัวห้อง${name}`)).playerId);

    // หมาป่า: แชททีมหมาป่า แชทผี และบทที่แต่ละคนเพิ่งได้ (ใช้กันได้บทเดิมซ้ำ)
    const boot = 1700000000000;
    const chat = (n, message, at = boot) => ({ messageId: `msg-${at.toString(36)}-${n}`, message });
    const wolf = await open('หมาป่า', 'werewolf');
    const host = wolf.admin;
    wolf.chatHistory = [chat(1, 'สวัสดี'), chat(5, 'เช้าแล้ว')];
    wolf.werewolfChatHistory = [chat(2, 'กินใครดี'), chat(4, 'ตามนั้น')];
    wolf.werewolfGhostChatHistory = [chat(3, 'ตายซะแล้ว')];
    wolf.lastWerewolfRolesByPlayerId = { [host]: 'seer', [guest]: 'werewolf' };
    wolf.lastWerewolfPlanRoleIds = ['werewolf', 'seer', 'villager'];
    const draw = await open('วาด', 'drawguess');
    draw.drawguessUsedWords = ['แมว', 'หมา', 'บ้าน'];
    const coup = await open('คูป', 'coup');
    coup.coupLastWinnerId = guest;
    const kept = {
        [wolf.roomId]: ['chatHistory', 'werewolfChatHistory', 'werewolfGhostChatHistory', 'lastWerewolfRolesByPlayerId', 'lastWerewolfPlanRoleIds'],
        [draw.roomId]: ['drawguessUsedWords'],
        [coup.roomId]: ['coupLastWinnerId']
    };
    const before = Object.fromEntries(Object.entries(kept).map(([id, fields]) => [id, fields.map(field => structuredClone(roomManager.getRoom(id)[field]))]));

    // ห้องที่แปลงเป็นข้อความไม่ได้ ต้องไม่ทำให้ทั้งไฟล์เก็บไม่ได้
    const broken = await open('พัง', 'coup');
    broken.gameState.self = broken.gameState;
    const errors = [];
    console.error = (...parts) => errors.push(parts.join(' '));
    await roomManager.flushPersistRooms();
    await roomManager.flushPersistRooms();
    console.error = realError;
    equal(JSON.parse(fs.readFileSync(path.join(DATA_DIR, 'rooms.json'), 'utf8')).length, 3, 'ห้องปกติถูกเก็บครบแม้มีห้องที่เก็บไม่ได้');
    equal(errors.filter(line => line.includes(broken.roomId)).length, 1, 'ห้องที่เก็บไม่ได้บอกในบันทึกครั้งเดียว');

    // เปิดเซิร์ฟเวอร์ใหม่
    await roomManager.initRoomManager();
    equal(roomManager.getRoomCount(), 3, 'ห้องกลับมาครบ');
    Object.entries(kept).forEach(([id, fields]) => {
        fields.forEach((field, i) => equal(roomManager.getRoom(id)[field], before[id][i], `${field} ยังอยู่`));
    });

    // แชทหลายช่องเรียงตามลำดับที่ส่ง รวมข้อความที่ส่งหลังเปิดเซิร์ฟเวอร์ใหม่ (เลขเริ่มนับ 1 ใหม่)
    const back = roomManager.getRoom(wolf.roomId);
    back.werewolfChatHistory.push(chat(1, 'หลังเปิดใหม่ 1', boot + 12345678));
    back.chatHistory.push(chat(2, 'หลังเปิดใหม่ 2', boot + 12345678));
    equal(roomManager.mergeChats(back.chatHistory, back.werewolfChatHistory, back.werewolfGhostChatHistory).map(entry => entry.message),
        ['สวัสดี', 'กินใครดี', 'ตายซะแล้ว', 'ตามนั้น', 'เช้าแล้ว', 'หลังเปิดใหม่ 1', 'หลังเปิดใหม่ 2'], 'แชทเรียงตามลำดับที่ส่ง');

    // คนที่ลบบัญชี: ข้อความของเขาหายจากแชททุกช่องของห้อง และไม่เหลือในข้อความที่คนอื่นตอบกลับ
    const channels = ['chatHistory', 'werewolfChatHistory', 'werewolfGhostChatHistory'];
    const talk = roomManager.getRoom(coup.roomId);
    channels.forEach(channel => {
        talk[channel] = [{ messageId: 'a', playerId: guest, playerName: 'น้องเมย์', message: 'ฉันเอง' }, { messageId: 'b', playerId: host, playerName: 'เพื่อน', message: 'ตอบ', replyTo: { messageId: 'a', name: 'น้องเมย์', content: 'ฉันเอง' } }];
    });
    roomManager.forgetPlayers([{ playerId: guest, names: ['น้องเมย์'] }], 'ผู้เล่นที่ลบบัญชี');
    equal(channels.map(channel => talk[channel].map(entry => [entry.message, entry.replyTo.name])), channels.map(() => [['ตอบ', 'ผู้เล่นที่ลบบัญชี']]), 'เหลือแค่ข้อความของคนอื่น');
    equal(/น้องเมย์|ฉันเอง/.test(JSON.stringify(channels.map(channel => talk[channel]))), false, 'ไม่มีชื่อและข้อความของเขาแล้ว');

    // ห้องที่เก็บไว้เสียหนึ่งห้อง: ข้ามห้องนั้น ห้องอื่นเปิดได้ตามปกติ
    await roomManager.flushPersistRooms();
    const file = path.join(DATA_DIR, 'rooms.json');
    const [first, ...rest] = JSON.parse(fs.readFileSync(file, 'utf8'));
    fs.writeFileSync(file, JSON.stringify([first, { roomId: '999999', name: 'ไม่มีการตั้งค่า' }, null, { ...first, roomId: '888888', rejoinableGamePlayers: [1] }, ...rest]));
    console.error = (...parts) => errors.push(parts.join(' '));
    await roomManager.initRoomManager();
    console.error = realError;
    equal(roomManager.getAllRooms().map(room => room.name), ['หมาป่า', 'วาด', 'คูป'], 'ห้องอื่นเปิดได้');
    equal(['999999', '888888'].map(id => errors.filter(line => line.includes(id)).length), [1, 1], 'บอกว่าข้ามห้องไหน');
    console.log(`room memory: ${checks} checks passed`);
    process.exit(0);
})().catch(error => {
    realError(`FAIL: ${error.message}`);
    process.exit(1);
});

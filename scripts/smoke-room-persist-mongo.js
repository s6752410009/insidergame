/**
 * ทดสอบ path MongoDB ของ roomManager โดยไม่ต้องมี Mongo จริง
 *
 * บัคที่กันไว้: persistRooms เดิมลบห้องด้วย
 *     deleteMany({ roomId: { $nin: keepIds } })   // ห้องที่ instance นี้ไม่รู้จัก
 *     deleteMany({})                              // ตอน memory ว่าง
 * ถ้า loadPersistedRooms พัง (Mongo สะดุดตอน boot) app.js จะ catch แล้วรันต่อ
 * โดยที่ rooms ว่าง → persist รอบถัดไปลบห้องทั้งคอลเลกชันทิ้งถาวร
 * และถ้ามีหลาย instance ต่างฝ่ายก็ลบห้องของกันและกัน
 *
 * รัน: node scripts/smoke-room-persist-mongo.js
 */

require('./isolateTestData');
const Module = require('module');
const { randomUUID } = require('crypto');

function assert(condition, message) {
    if (!condition) throw new Error(message);
}

const calls = { bulkWrite: [], deleteMany: [], find: 0 };
let findShouldThrow = false;
let answerWrite = () => ({ ok: 1 });

const RoomSnapshot = {
    async bulkWrite(ops) { calls.bulkWrite.push(ops); return answerWrite(ops); },
    async deleteMany(filter) { calls.deleteMany.push(filter); return { deletedCount: 0 }; },
    find() {
        calls.find += 1;
        return {
            async lean() {
                if (findShouldThrow) throw new Error('simulated mongo outage');
                return [];
            }
        };
    }
};

// ยัด stub เข้า require cache ก่อน roomManager จะ require ของจริง
function stubModule(relativePath, exports) {
    const resolved = require.resolve(relativePath);
    const stub = new Module(resolved, null);
    stub.filename = resolved;
    stub.loaded = true;
    stub.exports = exports;
    require.cache[resolved] = stub;
}

stubModule('../managers/models', { RoomSnapshot });
stubModule('../managers/readAll', { readAll: Model => Model.find({}).lean() }); // อ่านทีละก้อนจริงๆ: smoke-data-load
stubModule('../managers/database', { isDBConnected: () => true, connectDB: async () => {} });

const roomManager = require('../managers/roomManager');
const playerManager = require('../managers/playerManager');

const realError = console.error;
const delay = ms => new Promise(resolve => setTimeout(resolve, ms));
const PERSIST_SETTLE_MS = 500;

function destructiveDeletes() {
    return calls.deleteMany.filter(filter => {
        if (!filter || Object.keys(filter).length === 0) return true;         // deleteMany({})
        const clause = filter.roomId;
        return clause && Object.prototype.hasOwnProperty.call(clause, '$nin'); // $nin
    });
}

async function main() {
    // ---- 1. boot ปกติ ต้องไม่ลบอะไรทิ้ง ----
    await roomManager.initRoomManager();
    roomManager.schedulePersistRooms();
    await delay(PERSIST_SETTLE_MS);
    assert(destructiveDeletes().length === 0,
        'boot ปกติแล้วยังยิงคำสั่งลบแบบกวาด: ' + JSON.stringify(calls.deleteMany));
    console.log('1. boot ปกติ ไม่มีคำสั่งลบแบบกวาด ✓');

    // ---- 2. สร้างห้องจริง ต้อง upsert ไม่ใช่ลบ ----
    await playerManager.initPlayerManager();
    const creator = await playerManager.createOrGetPlayer(randomUUID(), 'PersistOwner');
    const creatorId = creator.playerId;
    const room = roomManager.createRoom({ name: 'PersistCase', gameMode: 'insider', maxPlayers: 8 }, creatorId);
    await delay(PERSIST_SETTLE_MS);

    const upserted = calls.bulkWrite.flat().some(op => op.updateOne?.filter?.roomId === room.roomId);
    assert(upserted, 'สร้างห้องแล้วไม่ได้ upsert ลง Mongo');
    assert(destructiveDeletes().length === 0, 'สร้างห้องแล้วยิงคำสั่งลบแบบกวาด');
    console.log('2. สร้างห้อง → upsert อย่างเดียว ✓ (roomId', room.roomId + ')');

    // ---- 3. ลบห้อง ต้องลบเจาะจงด้วย $in ----
    calls.deleteMany.length = 0;
    calls.bulkWrite.length = 0;
    roomManager.clearAllRooms();
    await delay(PERSIST_SETTLE_MS);

    const deleted = calls.bulkWrite.flat().filter(op => op.deleteOne).map(op => op.deleteOne.filter.roomId)
        .concat(calls.deleteMany.flatMap(filter => filter?.roomId?.$in || []));
    assert(deleted.length === 1 && deleted[0] === room.roomId, 'ลบห้องแล้วคำสั่งลบไม่ได้ระบุห้องที่ลบจริง: ' + JSON.stringify(deleted));
    assert(destructiveDeletes().length === 0, 'ยังมีคำสั่งลบแบบกวาดปนมา');
    console.log('3. ลบห้อง → ลบเจาะจงทีละห้อง ✓');

    // ---- 4. สถานการณ์อันตราย: Mongo ล่มตอน boot ----
    // app.js catch error แล้วรันต่อโดย rooms ว่าง — ห้ามลบห้องใน Mongo เด็ดขาด
    calls.deleteMany.length = 0;
    findShouldThrow = true;
    await roomManager.initRoomManager().catch(() => {});
    findShouldThrow = false;

    roomManager.schedulePersistRooms();
    await delay(PERSIST_SETTLE_MS);

    assert(calls.deleteMany.length === 0,
        'Mongo ล่มตอน boot แล้วยังสั่งลบห้อง! ' + JSON.stringify(calls.deleteMany));
    console.log('4. Mongo ล่มตอน boot → ไม่ลบห้องใน DB เลย ✓');

    // ---- 5. ห้องหนึ่งเก็บไม่ได้ ห้องอื่นต้องถูกเก็บ และลบห้องได้ตามปกติ ----
    const logged = [];
    console.error = (...parts) => logged.push(parts.join(' '));
    const stored = new Map();
    answerWrite = ops => {
        // เหมือนไดรเวอร์จริง: มีห้องที่ใหญ่เกินหนึ่งห้อง = ไม่ส่งอะไรเลยทั้งชุด
        if (ops.some(op => op.updateOne && JSON.stringify(op).length > 100000)) {
            throw Object.assign(new Error('Document is larger than the maximum size 16777216'), { name: 'MongoInvalidArgumentError' });
        }
        ops.forEach(op => {
            if (op.deleteOne) stored.delete(op.deleteOne.filter.roomId);
            else stored.set(op.updateOne.filter.roomId, JSON.parse(JSON.stringify(op.updateOne.update.$set.payload)));
        });
        return { ok: 1 };
    };
    const [big, broken, fine, closed] = ['ใหญ่', 'พัง', 'ปกติ', 'ปิด'].map(name => roomManager.createRoom({ name, gameMode: 'coup', maxPlayers: 6 }, creatorId));
    await delay(PERSIST_SETTLE_MS);
    assert(stored.size === 4, 'ห้องปกติถูกเก็บครบ 4 ห้อง (ได้ ' + stored.size + ')');
    big.gameState.note = 'ก'.repeat(200000);
    broken.gameState.self = broken.gameState;
    fine.gameState.note = 'เปลี่ยนแล้ว';
    roomManager.forceCloseRoom(closed.roomId);
    await delay(PERSIST_SETTLE_MS);
    assert(stored.get(fine.roomId).gameState.note === 'เปลี่ยนแล้ว', 'ห้องปกติถูกเก็บแม้มีห้องที่เก็บไม่ได้');
    assert(!stored.has(closed.roomId), 'ห้องที่ปิดถูกลบแม้มีห้องที่เก็บไม่ได้');
    assert(stored.has(big.roomId) && stored.has(broken.roomId), 'ห้องที่เก็บไม่ได้ยังมีของรอบก่อนอยู่');
    for (let i = 0; i < 4; i += 1) {
        big.gameState.turn = i;
        fine.gameState.turn = i;
        roomManager.schedulePersistRooms();
        await delay(300);
    }
    assert(stored.get(fine.roomId).gameState.turn === 3, 'ห้องปกติยังถูกเก็บต่อเนื่อง');
    [big, broken].forEach(room => {
        const lines = logged.filter(line => line.includes(room.roomId));
        assert(lines.length === 1, `ห้องที่เก็บไม่ได้บอกในบันทึกครั้งเดียว (${lines.length}): ${logged.join(' | ')}`);
    });
    assert(/0\.6 MB/.test(logged.find(line => line.includes(big.roomId))), 'บอกขนาดของห้องด้วย: ' + logged.join(' | '));
    delete broken.gameState.self;
    roomManager.schedulePersistRooms();
    await delay(PERSIST_SETTLE_MS);
    assert(stored.get(broken.roomId).gameState.status === broken.gameState.status, 'หายพังแล้วเก็บได้ต่อ');
    console.log('5. ห้องที่เก็บไม่ได้ไม่กั้นห้องอื่น บอกครั้งเดียวพร้อมขนาด ✓');

    // ---- 6. เขียนไม่ลงครั้งหนึ่ง → ลองใหม่เอง ไม่ต้องรอให้ห้องขยับอีก ----
    roomManager.forceCloseRoom(big.roomId);
    await delay(PERSIST_SETTLE_MS);
    const works = answerWrite;
    answerWrite = () => { answerWrite = works; throw Object.assign(new Error('connection closed'), { name: 'MongoNetworkError' }); };
    fine.gameState.note = 'รอบที่หลุด';
    roomManager.schedulePersistRooms();
    await delay(PERSIST_SETTLE_MS);
    assert(stored.get(fine.roomId).gameState.note !== 'รอบที่หลุด', 'รอบแรกเขียนไม่ลงจริง');
    await delay(3500);
    assert(stored.get(fine.roomId).gameState.note === 'รอบที่หลุด', 'เขียนไม่ลงแล้วลองใหม่เอง');
    console.error = realError;
    console.log('6. เขียนไม่ลง → ลองใหม่เอง ✓');

    console.log('\n✅ MONGO PERSIST CHECKS PASSED');
    process.exit(0);
}

main().catch(error => {
    realError('❌', error.message);
    process.exit(1);
});

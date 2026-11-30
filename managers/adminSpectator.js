/**
 * ผู้ดูกระดานจริงแบบอ่านอย่างเดียว (Ghost Admin)
 * - socket ของผู้ดูไม่ลงทะเบียน handler ใดๆ → สั่งแทนผู้เล่น/แย่ง socketId ไม่ได้
 * - ส่งต่อเฉพาะ event เกมที่อยู่ใน allowlist ที่ผู้เล่นเป้าหมายได้รับ (ไม่ส่งข้อมูลบัญชี/กระเป๋า/แชทโลก)
 * - สลาฟ: ใช้มุมมองที่ไม่มีไพ่ในมือเสมอ (ดูไพ่ต้องใช้ /m ซึ่งตัดสถิติ)
 */
const crypto = require('crypto');

const SLAVE_OBSERVER_ID = '__admin_observer__';
const TOKEN_TTL_MS = 6 * 60 * 60 * 1000;
const RECHECK_MS = 2000;
const PRIVATE_EVENTS = new Set(['newRole', 'revealWord', 'newMessage', 'chatHistory', 'gameStarting', 'gameStartingCountdown',
    'countdownUpdate', 'insiderDiscussion', 'displayVote1', 'displayVote2', 'vote2Ended', 'drawguess_canvas']);
const isStateEvent = event => /^[a-z]+State$/.test(event);

module.exports = function createAdminSpectator({ io, roomManager, isAuthorized, syncState }) {
    const grants = new Map();
    const spectators = new Map();

    function issue(grant) {
        const now = Date.now();
        for (const [key, item] of grants) if (item.expiresAt < now) grants.delete(key);
        const token = crypto.randomBytes(24).toString('hex');
        grants.set(token, { ...grant, expiresAt: now + TOKEN_TTL_MS });
        return token;
    }

    async function valid(grant) {
        if (!grant || grant.expiresAt < Date.now()) return false;
        const room = roomManager.getRoom(grant.roomId);
        if (!room || !room.players.some(p => p.playerId === grant.targetId)) return false;
        if (grant.adminPlayerId && room.players.some(p => p.playerId === grant.adminPlayerId)) return false;
        return !!(await isAuthorized(grant));
    }

    function sync(entry) {
        const room = roomManager.getRoom(entry.grant.roomId);
        if (!room) return;
        syncState(room, entry.socket.id, room.settings.gameMode === 'slave' ? SLAVE_OBSERVER_ID : entry.grant.targetId);
    }

    function scheduleSync(entry) {
        if (entry.timer) return;
        entry.timer = setTimeout(() => { entry.timer = null; if (entry.socket.connected) sync(entry); }, 60);
    }

    function end(entry, reason) {
        spectators.delete(entry.socket.id);
        clearTimeout(entry.timer);
        entry.socket.emit('spectatorEnded', { reason });
        entry.socket.disconnect(true);
    }

    async function attach(socket, token) {
        const grant = grants.get(String(token));
        if (!await valid(grant)) { socket.emit('spectatorEnded', { reason: 'ไม่มีสิทธิ์ดูกระดานนี้แล้ว' }); socket.disconnect(true); return; }
        if (!socket.connected) return;
        const entry = { socket, grant, timer: null };
        spectators.set(socket.id, entry);
        socket.on('disconnect', () => { clearTimeout(entry.timer); spectators.delete(socket.id); });
        socket.join(grant.roomId);
        sync(entry);
    }

    // ทุก io.to(...).emit ผ่าน adapter.broadcast — ดูว่าผู้เล่นเป้าหมายเพิ่งได้อะไร แล้วส่งให้ผู้ดูด้วย
    const adapter = io.of('/').adapter;
    const original = adapter.broadcast.bind(adapter);
    adapter.broadcast = function(packet, opts) {
        // socket.io ใส่ namespace ลง packet ตอน broadcast จึงเก็บข้อมูลก่อน
        const args = spectators.size && Array.isArray(packet?.data) ? packet.data.slice() : null;
        original(packet, opts);
        if (!args || !opts?.rooms?.size) return;
        const event = args[0];
        const state = isStateEvent(event);
        if (!state && !PRIVATE_EVENTS.has(event)) return;
        for (const entry of [...spectators.values()]) {
            if (opts.rooms.has(entry.socket.id) || opts.rooms.has(entry.grant.roomId)) continue;
            const room = roomManager.getRoom(entry.grant.roomId);
            if (!room) continue;
            const target = room.players.find(p => p.playerId === entry.grant.targetId);
            if (room.settings.gameMode === 'slave' && state) {
                if (room.players.some(p => p.socketId && opts.rooms.has(p.socketId))) scheduleSync(entry);
            } else if (target?.socketId && opts.rooms.has(target.socketId)) {
                entry.socket.emit(...args);
            } else if (state && !target?.socketId && room.players.some(p => p.socketId && opts.rooms.has(p.socketId))) {
                scheduleSync(entry); // เป้าหมายออฟไลน์/บอท ไม่มี emit ของตัวเอง
            }
        }
    };

    setInterval(async () => {
        for (const entry of [...spectators.values()]) {
            try {
                if (!await valid(entry.grant)) end(entry, 'หยุดดูแล้ว: ห้องปิด ผู้เล่นออก หรือสิทธิ์ถูกถอน');
            } catch (error) { end(entry, 'ตรวจสิทธิ์ไม่สำเร็จ'); }
        }
    }, RECHECK_MS).unref();

    return { issue, attach, valid, SLAVE_OBSERVER_ID };
};

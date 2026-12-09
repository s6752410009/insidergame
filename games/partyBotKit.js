/**
 * ชุดเครื่องมือบอทสำหรับเกมวง (party / insider / spyfall / undercover / avalon / codenames / wavelength / drawguess)
 *
 * แต่ละโหมดเขียนแค่ plan(room) → { key, delay, run(room) } หรือ null
 *  - key บอกว่า "ตอนนี้บอทรออะไรอยู่" (เช่น phase+step) — key เดิมไม่ตั้งเวลาซ้ำ
 *  - ก่อนลงมือคิด plan ใหม่ ถ้า key เปลี่ยนแล้ว (คนจริงทำไปก่อน) ก็ทิ้งแผนเก่า
 *  - key เดิมยิงซ้ำได้ไม่เกิน MAX_REPEAT ครั้ง กันบอทวนลูปถ้า action โดนปฏิเสธ
 * บอทใช้ฟังก์ชัน engine/handler ตัวเดียวกับคนจริงเสมอ (ไม่มีทางลัด) และเห็นเฉพาะข้อมูลที่ที่นั่งนั้นควรเห็น
 */
const isBotId = id => String(id || '').startsWith('bot_');
const MAX_REPEAT = 3;

/** เวลาคิดของบอท — เทสตั้ง PARTY_BOT_MS ให้สั้น */
function thinkMs(min = 1500, max = 3500) {
    const fixed = Number(process.env.PARTY_BOT_MS);
    if (Number.isFinite(fixed) && fixed > 0) return fixed;
    return Math.round(min + Math.random() * Math.max(0, max - min));
}

const pick = list => (list && list.length ? list[Math.floor(Math.random() * list.length)] : null);
const shuffle = list => {
    const copy = [...(list || [])];
    for (let i = copy.length - 1; i > 0; i -= 1) {
        const j = Math.floor(Math.random() * (i + 1));
        [copy[i], copy[j]] = [copy[j], copy[i]];
    }
    return copy;
};

function hasBots(room) {
    return (room?.players || []).some(p => isBotId(p.playerId));
}

function createBotScheduler({ label, getRoom, isRoom, plan, report }) {
    const timers = new Map();
    const repeats = new Map();
    const addInFlight = new Set();

    function clear(roomId) {
        const timer = timers.get(roomId);
        if (timer) { clearTimeout(timer.id); timers.delete(roomId); }
    }

    function fail(room, error) {
        try { if (typeof report === 'function') report(room, error); } catch (_) { /* ignore */ }
        console.error(`[${label}] bot action failed:`, error && error.message);
    }

    function schedule(room) {
        if (!room || !isRoom(room) || !hasBots(room)) { if (room) clear(room.roomId); return; }
        let next;
        try { next = plan(room); } catch (error) { fail(room, error); next = null; }
        if (!next) { clear(room.roomId); return; }
        const existing = timers.get(room.roomId);
        if (existing && existing.key === next.key) return;
        const seen = repeats.get(room.roomId);
        const count = seen && seen.key === next.key ? seen.count : 0;
        if (count >= MAX_REPEAT) { clear(room.roomId); return; }
        clear(room.roomId);
        const roomId = room.roomId;
        const id = setTimeout(() => {
            timers.delete(roomId);
            const current = getRoom(roomId);
            if (!current || !isRoom(current)) return;
            let fresh;
            try { fresh = plan(current); } catch (error) { fail(current, error); return; }
            if (!fresh) return;
            if (fresh.key !== next.key) { schedule(current); return; }
            repeats.set(roomId, { key: fresh.key, count: count + 1 });
            try { fresh.run(current); } catch (error) { fail(current, error); }
            // run มัก emit state เอง (ซึ่งเรียก schedule อีกที) — เรียกซ้ำเผื่อไม่ได้ emit
            const after = getRoom(roomId);
            if (after) schedule(after);
        }, Math.max(50, Number(next.delay) || 0));
        timers.set(roomId, { id, key: next.key });
    }

    return { schedule, clear, addInFlight, timers };
}

module.exports = { isBotId, hasBots, thinkMs, pick, shuffle, createBotScheduler };

/**
 * จบเกม: "เล่นอีก" (หัวห้อง) / "กลับห้อง" (ทุกคน) — กติกาชุดเดียวกันทุกโหมด
 * app.js ใช้ผ่าน socket `endgame_rematch` / `endgame_backToRoom` · ฝั่งจอใช้ public/js/endGame.js
 *
 * - เล่นอีก: เฉพาะหัวห้อง · เฉพาะตอนเกมจบแล้ว · คนเดิม (รวมบอท) ตั้งค่าเดิม — ส่งต่อให้ทางเริ่มเกมปกติของโหมด
 * - กลับห้อง: หัวห้อง/แอดมินเว็บ = พาทั้งวงกลับ · คนอื่น = กลับคนเดียว (ที่เหลือดูผลต่อได้)
 * - กลับห้องอัตโนมัติ (finishedReturnMs ของแต่ละโหมด) ยังทำงานเหมือนเดิม ไม่แตะ
 */

/** เกมของห้องนี้จบแล้วหรือยัง (ทุกโหมด: status *_finished/end, phase finished หรือมีผู้ชนะ) */
function isGameOver(room, isRoomGameFinished, { isMatchOver } = {}) {
    const gs = room && room.gameState;
    if (!gs) return false;
    // โหมดหลายรอบ (สายลับระหว่างรอบ / สลาฟที่มีแมตช์ต่อ) — จบรอบแต่แมตช์ยังไม่จบ ≠ จบเกม
    if (typeof isMatchOver === 'function' && isMatchOver(room) === false) return false;
    if (gs.phase === 'finished') return true;
    return typeof isRoomGameFinished === 'function' ? !!isRoomGameFinished(room) : false;
}

/** เหตุผลที่ยังเล่นอีกไม่ได้ (null = ได้) */
function rematchBlockReason(room, { isHost, gameOver, starting } = {}) {
    if (!room) return 'ไม่พบห้อง';
    if (!isHost) return 'เฉพาะหัวห้องที่กดเล่นอีกได้';
    if (starting) return 'กำลังเริ่มเกมใหม่';
    if (!gameOver) return 'เกมยังไม่จบ';
    return null;
}

/** กดกลับห้องแล้วเกิดอะไร: 'all' = พาทั้งวง · 'self' = กลับคนเดียว · หรือข้อความ error */
function backAction(room, { canReturnAll, gameOver, starting } = {}) {
    if (!room) return { error: 'ไม่พบห้อง' };
    if (starting) return { error: 'กำลังเริ่มเกมใหม่' };
    // เกมยังไม่จบ: ให้กลับคนเดียวไม่ได้ (เท่ากับหนีกลางเกม) — ใช้ปุ่ม 🚪 ออก แทน
    if (!gameOver) return { error: 'เกมยังไม่จบ' };
    return { action: canReturnAll ? 'all' : 'self' };
}

module.exports = { isGameOver, rematchBlockReason, backAction };

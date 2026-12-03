#!/usr/bin/env node
/** ปัญหาจาก audit 2026-12-02: ลำดับใบ้ตอนเสมอเผย Mr. White · คนออกตอน Mr. White ทาย · จำคู่คำให้คนที่ไม่ได้เล่น
 *  · ํา แยกตัวหลบการกันคำ · คำสั้นปัดคำใบ้ปกติ · คะแนน/คู่ที่ใช้แล้วหายตอนรีสตาร์ต */
require('./isolateTestData');
const assert = require('node:assert/strict');
const e = require('../games/undercoverEngine');
const memory = require('../managers/contentMemory');
const roomManager = require('../managers/roomManager');
const ctx = room => ({ step: room.gameState.step });
function mkRoom(n) {
    const players = Array.from({ length: n }, (_, i) => ({ playerId: 'p' + i, playerName: 'P' + i, socketId: 's' + i }));
    const room = { roomId: 'r', admin: 'p0', players, settings: { undercoverMrWhite: true } };
    room.gameState = e.resetRoomGame(room);
    return room;
}
function toVote(room) {
    const s = room.gameState;
    if (s.phase === 'reveal') s.players.forEach(p => e.submitReady(room, p.playerId, ctx(room)));
    while (room.gameState.phase === 'clue') e.submitClueDone(room, s.speakerOrder[s.speakerIndex], { ...ctx(room), text: 'x' });
}
function tieBetween(room, a, b) {
    let flip = 0;
    room.gameState.players.forEach(p => {
        if (room.gameState.phase !== 'vote') return;
        let target = flip++ % 2 ? a : b;
        if (target === p.playerId) target = target === a ? b : a;
        try { e.submitVote(room, p.playerId, target, ctx(room)); } catch (_) {}
    });
}

// 1) ลำดับใบ้ตอนเสมอ: สลับจากลำดับรอบได้ทั้งคู่ที่มีและไม่มี Mr. White (การสลับไม่บอกตัว)
for (const withMrWhite of [true, false]) {
    let swapped = 0, total = 0;
    for (let k = 0; k < 1500; k += 1) {
        const room = mkRoom(6);
        e.startGame(room);
        const s = room.gameState;
        toVote(room);
        const order = [...s.speakerOrder];
        const mw = s.players.find(p => p.role === 'mrwhite').playerId;
        const pair = withMrWhite ? [mw, order[order.indexOf(mw) + 1]] : order.filter(id => id !== mw).slice(0, 2);
        if (!pair[1]) continue;
        tieBetween(room, pair[0], pair[1]);
        if (!s.tieBreak) continue;
        total += 1;
        assert.notEqual(s.speakerOrder[0], mw, 'Mr. White still never speaks first');
        if (s.speakerOrder[0] !== pair[0]) swapped += 1;
    }
    const rate = swapped / total;
    console.log(`tie-break ${withMrWhite ? 'with' : 'without'} Mr. White: order changed ${swapped}/${total}`);
    if (withMrWhite) assert.equal(rate, 1, 'Mr. White preceding pair always ends up second');
    else assert.ok(rate > 0.4 && rate < 0.6, 'pairs without Mr. White are reordered about half the time too');
}

// 2) คนอื่นออกระหว่าง Mr. White ทาย: ยังทายได้ และทายถูกชนะ
{
    let checked = 0;
    for (let k = 0; k < 400 && checked < 30; k += 1) {
        const room = mkRoom(5);
        e.startGame(room);
        const s = room.gameState;
        const mw = s.players.find(p => p.role === 'mrwhite');
        const uc = s.players.find(p => p.role === 'undercover');
        toVote(room);
        const others = s.players.filter(p => p.playerId !== uc.playerId);
        s.players.forEach(p => { try { e.submitVote(room, p.playerId, p.playerId === uc.playerId ? others[0].playerId : uc.playerId, ctx(room)); } catch (_) {} });
        if (s.phase !== 'elimination') continue;
        e.continueAfterResult(room, 'p0', ctx(room));
        toVote(room);
        const s2 = room.gameState;
        s2.players.filter(p => p.alive).forEach(p => { try { e.submitVote(room, p.playerId, p.playerId === mw.playerId ? s2.players.find(q => q.alive && q.playerId !== mw.playerId).playerId : mw.playerId, ctx(room)); } catch (_) {} });
        if (room.gameState.phase !== 'mrwhite') continue;
        checked += 1;
        e.handlePlayerLeft(room, room.gameState.players.find(p => p.alive && p.role === 'civilian').playerId);
        assert.equal(room.gameState.phase, 'mrwhite', 'game waits for the pending guess');
        e.submitMrWhiteGuess(room, mw.playerId, room.gameState.pair.civilian, ctx(room));
        assert.equal(room.gameState.phase, 'finished');
        assert.equal(room.gameState.winner.team, 'mrwhite', 'correct guess still wins');
    }
    assert.ok(checked >= 10, 'reached the Mr. White guess ' + checked + ' times');
    console.log('leave during Mr. White guess: ' + checked + ' games keep the guess');
}

// 3) จำคู่คำเฉพาะคนที่ได้คำ
{
    const room = mkRoom(4);
    room.gameState = e.resetRoomGame({ ...room, players: room.players.map(p => ({ ...p })) });
    room.players[3].socketId = null; // ออฟไลน์ตอนเริ่ม แต่ยังอยู่ใน state ล็อบบี้
    e.startGame(room);
    const dealt = room.gameState.players.map(p => p.playerId);
    assert.ok(!dealt.includes('p3'));
    const played = e.WORD_PAIRS.find(p => p.id === room.gameState.pair.id);
    const other = e.WORD_PAIRS.find(p => p.id !== played.id);
    memory.remember('undercover', other.id, ['p3']);
    for (let i = 0; i < 40; i += 1) assert.equal(memory.pick('undercover', [played, other], ['p3'], { idOf: x => x.id }).id, played.id, 'offline player has not seen the pair');
    for (let i = 0; i < 40; i += 1) assert.equal(memory.pick('undercover', [played, other], [dealt[0]], { idOf: x => x.id }).id, other.id, 'dealt player has seen it');
    console.log('pair memory: only dealt players');
}

// 4) กันพิมพ์คำตัวเอง
{
    const r = e.clueRevealsWord;
    assert.ok(r('ต้มยํา', 'ต้มยำ') && r('น้ําตก', 'น้ำตก') && r('ต้มยำกุ้ง', 'ต้มยำ') && r('หมากัด', 'หมา') && r('ดื่มชาร้อน', 'ชา'), 'own word is blocked however it is typed');
    for (const [clue, word] of [['หมากฝรั่ง', 'หมา'], ['บะหมี่', 'หมี'], ['ลิงก์', 'ลิง'], ['ดาวน์โหลด', 'ดาว'], ['ครัวเรือน', 'เรือ'], ['เวลา', 'ลา'], ['ชาวนา', 'ชา']]) {
        assert.ok(!r(clue, word), `"${clue}" is a normal clue for ${word}`);
    }
    assert.equal(e.normalizeWord('ต้มยํา'), e.normalizeWord('ต้มยำ'), 'Mr. White guess typed with ํ + า counts');
    console.log('clue guard: decomposed ำ and short words');
}

// 5) คะแนนในห้องและคู่ที่ใช้แล้วรอดการบันทึกห้อง (ไฟล์ rooms.json)
(async () => {
    const fs = require('node:fs');
    const { ROOMS_FILE } = require('../managers/dataPaths');
    await require('../managers/playerManager').createOrGetPlayer('11111111-1111-4111-8111-111111111111');
    const room = roomManager.createRoom({ name: 'uc', gameMode: 'undercover', maxPlayers: 6 }, '11111111-1111-4111-8111-111111111111');
    room.undercoverScores = { host: 12 };
    room.undercoverUsedPairs = ['a|b'];
    await roomManager.flushPersistRooms({ force: true });
    const saved = JSON.parse(fs.readFileSync(ROOMS_FILE, 'utf8'));
    const list = Array.isArray(saved) ? saved : (saved.rooms || Object.values(saved));
    const row = list.find(x => x && x.roomId === room.roomId);
    assert.deepEqual(row.undercoverScores, { host: 12 }, 'scores are persisted');
    assert.deepEqual(row.undercoverUsedPairs, ['a|b'], 'used pairs are persisted');
    console.log('PASS undercover audit fixes');
    process.exit(0);
})().catch(error => { console.error(error); process.exit(1); });

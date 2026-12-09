#!/usr/bin/env node
/** ใครน่าจะ… engine: โหวตลับ เปิดผล เสมอ ไม่เคย ไพ่ คนเข้า/ออก/หลุด และไม่หลุดว่าใครโหวตใคร */
require('./isolateTestData');
const assert = require('node:assert/strict');
const e = require('../games/partyEngine');
const Q = require('../games/partyQuestions');
let checks = 0;
const ok = (c, m) => { assert.ok(c, m); checks += 1; };
function mkRoom(n, settings = {}) {
    const players = Array.from({ length: n }, (_, i) => ({ playerId: 'p' + i, playerName: 'P' + i, socketId: 's' + i }));
    const room = { roomId: 'r', admin: 'p0', players, settings: { gameMode: 'party', ...settings } };
    room.gameState = e.resetRoomGame(room);
    return room;
}
const ctx = room => ({ step: room.gameState.step });

// คลังคำถาม: ไม่ซ้ำ ไม่ว่าง ระดับซ้อนกัน
for (const kind of ['mostlikely', 'never']) {
    const all = e.bank(kind, 'adult').map(q => q.text);
    ok(new Set(all).size === all.length, kind + ' questions are unique');
    ok(e.bank(kind, 'normal').every(q => q.level === 'normal'), kind + ' normal excludes spicy/adult');
    ok(e.bank(kind, 'spicy').some(q => q.level === 'spicy') && !e.bank(kind, 'spicy').some(q => q.level === 'adult'), kind + ' spicy excludes adult');
}
ok(e.bank('never', 'adult').every(q => q.text.startsWith('ไม่เคย')), 'never questions read as "ไม่เคย…"');
ok(Object.keys(Q.CARD_RULES).length === 13, 'a rule for every rank');

// ใครน่าจะ: โหวตลับ เปิดผลเมื่อครบ เสมอโดนทั้งคู่
{
    const room = mkRoom(4);
    e.startGame(room);
    const s = room.gameState;
    ok(s.phase === 'question' && s.question.kind === 'mostlikely' && s.question.level === 'normal', 'starts with a normal question');
    assert.throws(() => e.submitVote(room, 'p0', 'p0', ctx(room)), /ตัวเอง/);
    e.submitVote(room, 'p0', 'p1', ctx(room));
    e.submitVote(room, 'p1', 'p0', ctx(room));
    e.submitVote(room, 'p2', 'p1', ctx(room));
    const view = e.buildClientState(room, 'p3');
    ok(view.myVote === null && !JSON.stringify(view).includes('"votes"'), 'other votes never leave the server');
    ok(view.players.filter(p => p.voted).length === 3, 'only who has voted is shown');
    ok(Array.isArray(view.rounds) && view.rounds.length === 0, '🕘 rounds: the round being voted is not logged yet');
    e.submitVote(room, 'p3', 'p0', ctx(room));
    ok(s.phase === 'reveal', 'reveals when everyone online voted');
    ok(s.result.hitIds.sort().join() === 'p0,p1' && s.tally.p0 === 1 && s.tally.p1 === 1, 'tie: both get hit');
    const after = JSON.stringify(e.buildClientState(room, 'p2'));
    ok(!/"p2":"p1"|"votes"/.test(after), 'reveal shows counts only, not who voted whom');
    ok(s.result.penalty === 'ดื่ม 1 จิบ', 'drink penalty by default');
    const log = e.buildClientState(room, 'p3').rounds;
    ok(log.length === 1 && log[0].round === 1 && log[0].kind === 'mostlikely' && log[0].text === s.question.text, '🕘 rounds: revealed round logged with its question');
    ok(log[0].hits.map(h => h.playerId).sort().join() === 'p0,p1' && log[0].counts.find(c => c.playerId === 'p0').n === 2 && log[0].voters === 4, '🕘 rounds: hits + per-target counts (public on the reveal screen)');
    ok(!JSON.stringify(log).includes('votes') && Object.keys(log[0]).every(k => ['round', 'at', 'kind', 'text', 'hits', 'counts', 'voters', 'penalty'].includes(k)), '🕘 rounds: no voter→target mapping');
    assert.throws(() => e.nextRound(room, 'p1', { step: s.step - 1 }), /อัปเดต/);
    e.nextRound(room, 'p2', ctx(room));
    ok(s.phase === 'question' && s.round === 2, 'any player can move on');
    ok(e.buildClientState(room, 'p0').rounds.length === 1, '🕘 rounds: the next question is not logged until it is revealed');
}

// ไม่เคย + บทลงโทษแบบภารกิจ + หมดเวลา
{
    const room = mkRoom(3, { partyKind: 'never', partyPenalty: 'dare' });
    e.startGame(room);
    const s = room.gameState;
    ok(s.question.kind === 'never', 'never mode');
    assert.throws(() => e.submitVote(room, 'p0', 'p1', ctx(room)), /เคย/);
    e.submitVote(room, 'p0', 'yes', ctx(room));
    e.autoResolvePhase(room, { now: s.phaseEndsAt + 1 });
    ok(s.phase === 'reveal' && s.result.yesIds.join() === 'p0', 'timeout reveals partial answers');
    ok(s.result.penalty && !s.result.penalty.startsWith('ดื่ม'), 'dare penalty never says drink');
}

// ไพ่: คิววน 10/K มีคำถาม สำรับวนใหม่
{
    const room = mkRoom(3, { partyKind: 'cards' });
    e.startGame(room);
    const s = room.gameState;
    const turns = [];
    for (let i = 0; i < 60; i += 1) {
        ok(s.phase === 'card' && s.card.rank && s.card.title, 'card shown');
        if (s.card.rank === '10') ok(s.question && s.question.kind === 'never', '10 brings a never question');
        if (s.card.rank === 'K') ok(s.question && s.question.kind === 'mostlikely', 'K brings a most-likely question');
        turns.push(s.turnId);
        e.nextRound(room, 'p1', ctx(room));
    }
    ok(turns.slice(0, 6).join() === 'p0,p1,p2,p0,p1,p2'.split(',').map((_, i) => turns[i % 3]).join() && new Set(turns.slice(0, 3)).size === 3, 'turn rotates through everyone');
}

// เปลี่ยนแบบ/ระดับ: หัวห้องเท่านั้น มีผลรอบหน้า
{
    const room = mkRoom(3);
    e.startGame(room);
    assert.throws(() => e.configure(room, 'p1', { level: 'adult' }), /หัวห้อง/);
    e.configure(room, 'p0', { kind: 'never', level: 'adult' });
    room.gameState.players.forEach(p => e.submitVote(room, p.playerId, p.playerId === 'p0' ? 'p1' : 'p0', ctx(room)));
    e.nextRound(room, 'p0', ctx(room));
    ok(room.gameState.question.kind === 'never', 'kind change applies next round');
    const seen = new Set();
    for (let i = 0; i < 80; i += 1) {
        room.gameState.players.forEach(p => { if (room.gameState.phase === 'question') e.submitVote(room, p.playerId, 'no', ctx(room)); });
        seen.add(room.gameState.question.level);
        e.nextRound(room, 'p0', ctx(room));
    }
    ok(seen.has('adult'), 'adult questions appear once enabled');
}

// คนหลุด/ออก/มาใหม่
{
    const room = mkRoom(4);
    e.startGame(room);
    room.players[3].socketId = null;
    ['p0', 'p1', 'p2'].forEach(id => e.submitVote(room, id, id === 'p0' ? 'p1' : 'p0', ctx(room)));
    ok(room.gameState.phase === 'reveal', 'offline player does not block the reveal');
    e.nextRound(room, 'p0', ctx(room));
    room.players.push({ playerId: 'p9', playerName: 'P9', socketId: 's9' });
    room.gameState.players.push(e.createPlayerState(room.players.at(-1)));
    assert.throws(() => e.submitVote(room, 'p9', 'p0', ctx(room)), /รอบถัดไป/);
    e.submitVote(room, 'p0', 'p1', ctx(room));
    room.players = room.players.filter(p => p.playerId !== 'p1');
    e.handlePlayerLeft(room, 'p1');
    ok(room.gameState.votes.p0 === undefined, 'votes for a leaver are dropped');
    room.gameState.phase === 'question' && ['p0', 'p2'].forEach(id => e.submitVote(room, id, id === 'p0' ? 'p2' : 'p0', ctx(room)));
    e.nextRound(room, 'p0', ctx(room));
    ok(room.gameState.players.find(p => p.playerId === 'p9').active, 'late joiner plays next round');
    room.players = room.players.filter(p => p.playerId === 'p0');
    e.handlePlayerLeft(room, 'p2');
    ok(room.gameState.status === 'party_finished', 'fewer than two players ends the game');
}

// ไม่ซ้ำคำถามในห้องจนครบคลัง
{
    const room = mkRoom(3);
    e.startGame(room);
    const total = e.bank('mostlikely', 'normal').length;
    const seen = new Set();
    for (let i = 0; i < total; i += 1) {
        ok(!seen.has(room.gameState.question.text), 'no repeat before the bank is exhausted');
        seen.add(room.gameState.question.text);
        e.revealRound(room);
        e.nextRound(room, 'p0', ctx(room));
    }
}
assert.throws(() => e.startGame(mkRoom(2)), /อย่างน้อย 3/);
console.log(`PASS party engine: ${checks} checks`);

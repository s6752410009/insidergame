#!/usr/bin/env node
/** ปริศนาฆาตกรรม engine: บทบาท ลำดับบท ผู้เล่า โหวต ชนะ/แพ้ ความลับไม่หลุด */
require('./isolateTestData');
const assert = require('node:assert/strict');
const e = require('../games/mysteryEngine');
const { loadSeedCases } = require('../games/mystery/caseSchema');
let checks = 0;
const ok = (c, m) => { assert.ok(c, m); checks += 1; };
const manor = loadSeedCases().find(c => c.id === 'seed-manor');

function mkRoom(n, settings = {}) {
    const players = Array.from({ length: n }, (_, i) => ({ playerId: 'p' + i, playerName: 'P' + i, socketId: 's' + i }));
    const room = { roomId: 'r', admin: 'p0', players, settings: { gameMode: 'mystery', ...settings } };
    room.gameState = e.resetRoomGame(room);
    return room;
}
const ctx = room => ({ step: room.gameState.step });
const T0 = 1_000_000;
const seatOf = (room, id) => room.gameState.players.find(p => p.playerId === id);
const killerPlayer = room => room.gameState.players.find(p => p.kind === 'killer');
const suspects = room => room.gameState.players.filter(p => p.kind === 'suspect');
const everyone = room => room.gameState.players.map(p => p.playerId);
const phase = room => room.gameState.phase + (room.gameState.phase === 'narrate' || room.gameState.phase === 'discuss' ? room.gameState.chapter : '');

function start(n, opts = {}) {
    const room = mkRoom(n, opts.settings);
    e.startGame(room, manor, { now: T0, random: opts.random });
    return room;
}
const here = room => everyone(room).filter(id => room.players.some(p => p.playerId === id));
function allReady(room, now = T0) { here(room).forEach(id => e.markReady(room, id, ctx(room), { now })); }
function narrateDone(room, now = T0) { const s = room.gameState; e.finishNarration(room, s.narratorId, ctx(room), { now }); }
function skipAll(room, now = T0) { here(room).forEach(id => { if (room.gameState.phase === 'discuss') e.voteSkip(room, id, ctx(room), { now }); }); }
function toVote(room, now = T0) {
    allReady(room, now);
    for (let i = 0; i < 3; i += 1) { narrateDone(room, now); skipAll(room, now); }
}
const has = (str, text) => str.includes(JSON.stringify(text).slice(1, -1));
// seeded rng
function seeded(seed) { let s = seed; return () => { s = (s * 1664525 + 1013904223) % 4294967296; return s / 4294967296; }; }

// metadata
ok(e.id === 'mystery' && e.minPlayers === 4 && e.maxPlayers === 8 && e.allowsLateJoin === false, 'engine metadata');

// roles by count
for (const [n, chars, wit] of [[4, 4, 0], [5, 5, 0], [6, 5, 1], [7, 5, 2], [8, 5, 3]]) {
    for (let seed = 1; seed <= 5; seed += 1) {
        const room = start(n, { random: seeded(seed) });
        const ps = room.gameState.players;
        ok(ps.length === n, `${n} players seated`);
        ok(ps.filter(p => p.kind === 'killer').length === 1, `${n}p: exactly one killer`);
        ok(ps.filter(p => p.kind === 'suspect').length === chars - 1, `${n}p: suspects`);
        ok(ps.filter(p => p.kind === 'witness').length === wit, `${n}p: witnesses`);
        ok(new Set(ps.map(p => p.characterId)).size === n, `${n}p: unique characters`);
        const killerChar = manor.characters.find(c => c.isKiller).id;
        ok(killerPlayer(room).characterId === killerChar, `${n}p: killer is seated with killer character`);
    }
}
ok(e.buildClientState(start(4), 'p0').characters.filter(c => c.seated).length === 4, '4 players leave one character unseated');
assert.throws(() => start(3), /ผู้เล่น/); checks += 1;
assert.throws(() => start(9), /ผู้เล่น/); checks += 1;

// flow
{
    const room = start(5);
    const steps = [room.gameState.step];
    const seen = [phase(room)];
    const adv = () => { steps.push(room.gameState.step); seen.push(phase(room)); };
    allReady(room); adv();
    for (let c = 1; c <= 3; c += 1) { narrateDone(room); adv(); skipAll(room); adv(); }
    const ids = everyone(room);
    const opts = id => e.buildClientState(room, id).voteOptions.map(o => o.id);
    ids.forEach(id => e.submitVote(room, id, opts(id)[0], ctx(room), { now: T0 }));
    adv();
    ok(seen.join(',') === 'reveal,narrate1,discuss1,narrate2,discuss2,narrate3,discuss3,vote,finished', 'phases advance in order: ' + seen.join(','));
    ok(steps.every((s, i) => i === 0 || s > steps[i - 1]), 'step increases on every phase change');
    ok(room.gameState.status === 'finished', 'status finished');
}

// narrator rotation
for (let seed = 1; seed <= 10; seed += 1) {
    const room = start(4, { random: seeded(seed) });
    const narrators = [];
    allReady(room);
    for (let c = 1; c <= 3; c += 1) { narrators.push(room.gameState.narratorId); narrateDone(room); skipAll(room); }
    const rid = room.gameState.players.map(p => p.playerId);
    rid.forEach(id => e.submitVote(room, id, e.buildClientState(room, id).voteOptions[0].id, ctx(room), { now: T0 }));
    narrators.push(room.gameState.revealNarratorId);
    ok(new Set(narrators).size === 4 && narrators.every(Boolean), 'four distinct narrators (seed ' + seed + '): ' + narrators.join());
}

// narrator offline handoff
{
    const room = start(4);
    allReady(room);
    const narrator = room.gameState.narratorId;
    room.players.find(p => p.playerId === narrator).socketId = null;
    const other = everyone(room).find(id => id !== narrator);
    e.finishNarration(room, other, ctx(room), { now: T0 });
    ok(room.gameState.phase === 'discuss' && room.gameState.chapter === 1, 'another player can read in for an offline narrator');
    const room2 = start(4);
    allReady(room2);
    const before = room2.gameState.step;
    e.autoResolvePhase(room2, { now: T0 + 59000 });
    ok(room2.gameState.phase === 'narrate' && room2.gameState.step === before, 'no auto-advance before 60s');
    e.autoResolvePhase(room2, { now: T0 + 60000 });
    ok(room2.gameState.phase === 'discuss', 'auto-advance after 60s');
    ok(e.nextDeadline(room2) === T0 + 60000 + 5 * 60000, 'discuss deadline = 5 minutes');
}
// reveal deadline
{
    const room = start(4);
    ok(e.nextDeadline(room) === T0 + 90000, 'reveal deadline 90s');
    e.autoResolvePhase(room, { now: T0 + 90000 });
    ok(room.gameState.phase === 'narrate' && e.nextDeadline(room) === T0 + 90000 + 60000, 'reveal auto-advances; narrate deadline 60s');
}

// skip
{
    const room = start(4);
    allReady(room); narrateDone(room);
    const [a, b, c] = everyone(room);
    e.voteSkip(room, a, ctx(room), { now: T0 }); e.voteSkip(room, b, ctx(room), { now: T0 });
    ok(room.gameState.phase === 'discuss', '2 of 4 does not end discussion');
    e.voteSkip(room, c, ctx(room), { now: T0 });
    ok(room.gameState.phase === 'narrate' && room.gameState.chapter === 2, '3 of 4 ends discussion');
    // offline players do not count in the denominator
    const room2 = start(4);
    allReady(room2); narrateDone(room2);
    room2.players[3].socketId = null;
    e.voteSkip(room2, 'p0', ctx(room2), { now: T0 }); e.voteSkip(room2, 'p1', ctx(room2), { now: T0 });
    ok(room2.gameState.phase === 'narrate', '2 of 3 connected ends discussion');
}

// discuss timer expiry
{
    const room = start(4);
    allReady(room); narrateDone(room);
    e.autoResolvePhase(room, { now: T0 + 5 * 60000 - 1 });
    ok(room.gameState.phase === 'discuss', 'discussion lasts the full time');
    e.autoResolvePhase(room, { now: T0 + 5 * 60000 });
    ok(room.gameState.phase === 'narrate', 'discussion ends at deadline');
}

// win rules
function playVotes(n, pick) {
    const room = start(n, { random: seeded(7) });
    toVote(room);
    const k = killerPlayer(room);
    const sus = suspects(room);
    const votes = pick(room, k, sus);
    Object.entries(votes).forEach(([id, ch]) => e.submitVote(room, id, ch, ctx(room), { now: T0 }));
    return room;
}
{
    // everyone (except killer) votes killer
    const room = playVotes(4, (r, k, sus) => Object.fromEntries(everyone(r).map(id => [id, id === k.playerId ? sus[0].characterId : k.characterId])));
    ok(room.gameState.status === 'finished' && room.gameState.result.caught === true, 'majority on killer: caught');
    ok(room.gameState.result.killerId === manor.characters.find(c => c.isKiller).id && room.gameState.result.caseId === 'seed-manor', 'result carries killer + case');
    ok(room.gameState.result.tally[killerPlayer(room).characterId] === 3, 'tally counted');
    const room2 = playVotes(4, (r, k, sus) => Object.fromEntries(everyone(r).map(id => [id, id === sus[0].playerId ? sus[1].characterId : sus[0].characterId])));
    ok(room2.gameState.result.caught === false, 'majority on a suspect: not caught');
    // 2-2 tie including killer
    const room3 = playVotes(4, (r, k, sus) => {
        const [s0, s1, s2] = sus;
        return { [k.playerId]: s0.characterId, [s0.playerId]: k.characterId, [s1.playerId]: k.characterId, [s2.playerId]: s0.characterId };
    });
    ok(room3.gameState.result.tally[killerPlayer(room3).characterId] === 2 && room3.gameState.result.caught === false, '2-2 tie including killer: not caught');
    // voting timer: 90s then auto-tally, partial votes
    const room4 = start(4); toVote(room4);
    const k = killerPlayer(room4);
    ok(e.nextDeadline(room4) === T0 + 90000, 'vote deadline 90s');
    suspects(room4).forEach(s => e.submitVote(room4, s.playerId, k.characterId, ctx(room4), { now: T0 }));
    ok(room4.gameState.phase === 'vote', 'waiting for the last voter');
    e.autoResolvePhase(room4, { now: T0 + 90000 });
    ok(room4.gameState.status === 'finished' && room4.gameState.result.caught === true, 'auto-tally at 90s');
    ok(e.nextDeadline(room4) === null, 'no deadline when finished');
}

// secrets hidden
{
    const room = start(6, { random: seeded(3) });
    const sus = suspects(room)[0];
    const kp = killerPlayer(room);
    const wit = room.gameState.players.find(p => p.kind === 'witness');
    toVote(room);
    const view = e.buildClientState(room, sus.playerId);
    const str = JSON.stringify(view);
    const chr = id => manor.characters.find(c => c.id === id);
    ok(has(str, chr(sus.characterId).secret), 'own secret present');
    ok(view.me.characterId === sus.characterId && view.me.isKiller === false, 'own card present');
    manor.characters.filter(c => c.id !== sus.characterId).forEach(c => {
        ok(!has(str, c.secret), 'other secret hidden: ' + c.id);
        ok(!has(str, c.motive), 'other motive hidden: ' + c.id);
    });
    ok(!str.includes('"isKiller":true'), 'no killer flag for a suspect');
    ok(!has(str, manor.solution.explanation), 'no solution before finish');
    ok(!str.includes('"solution"') && !str.includes('keyClueIds'), 'no solution keys');
    manor.chapters.forEach(ch => Object.entries(ch.privateClues).forEach(([who, clue]) => {
        const mine = who === sus.characterId;
        ok(has(str, clue.text) === mine, 'private clue visibility for ' + who + (mine ? ' (own)' : ''));
    }));
    const kview = JSON.stringify(e.buildClientState(room, kp.playerId));
    ok(kview.includes('"isKiller":true') && has(kview, chr(kp.characterId).motive), 'killer sees own flag and motive');
    const wview = e.buildClientState(room, wit.playerId);
    ok(wview.me.kind === 'witness' && has(JSON.stringify(wview), manor.chapters[0].privateClues[wit.characterId].text), 'witness sees own clue');
    ok(!JSON.stringify(wview).includes('"isKiller":true'), 'witness sees no killer flag');
    // other players' votes never leak
    const ids = everyone(room);
    e.submitVote(room, ids[0], e.buildClientState(room, ids[0]).voteOptions[0].id, ctx(room), { now: T0 });
    ok(JSON.stringify(e.buildClientState(room, ids[1])).includes('"votes"') === false && e.buildClientState(room, ids[1]).myVote === null, 'votes not leaked');
    // finish
    ids.forEach(id => { if (id !== ids[0]) e.submitVote(room, id, e.buildClientState(room, id).voteOptions[0].id, ctx(room), { now: T0 }); });
    ok(room.gameState.status === 'finished', 'finished');
    const fin = JSON.stringify(e.buildClientState(room, sus.playerId));
    ok(has(fin, manor.solution.explanation) && fin.includes(manor.solution.killerId), 'solution visible to everyone when finished');
    ok(e.buildClientState(room, sus.playerId).reveal.killerId === manor.solution.killerId, 'reveal.killerId');
}

// stale step
{
    const room = start(4);
    toVote(room);
    const stale = room.gameState.step - 1;
    const k = killerPlayer(room);
    const voter = suspects(room)[0];
    assert.throws(() => e.submitVote(room, voter.playerId, k.characterId, { step: stale }, { now: T0 }), /อัปเดต/); checks += 1;
    ok(Object.keys(room.gameState.votes).length === 0, 'tally unchanged after stale vote');
    assert.throws(() => e.markReady(room, voter.playerId, { step: stale }, { now: T0 }), /อัปเดต|ยังไม่/); checks += 1;
    assert.throws(() => e.voteSkip(room, voter.playerId, { step: stale }, { now: T0 }), /อัปเดต|ยังไม่/); checks += 1;
}

// player leaves mid game
{
    const room = start(5, { random: seeded(11) });
    allReady(room); narrateDone(room); skipAll(room); narrateDone(room);
    ok(phase(room) === 'discuss2', 'at discuss 2');
    const gone = suspects(room)[0];
    room.players = room.players.filter(p => p.playerId !== gone.playerId);
    e.handlePlayerLeft(room, gone.playerId, { now: T0 });
    ok(room.gameState.status === 'playing', 'game continues when a suspect leaves');
    skipAll(room); // remaining players
    narrateDone(room); skipAll(room);
    ok(room.gameState.phase === 'vote', 'reaches vote after a suspect left');
    const other = everyone(room).find(id => id !== gone.playerId && id !== killerPlayer(room).playerId);
    const opts = e.buildClientState(room, other).voteOptions.map(o => o.id);
    ok(opts.includes(gone.characterId), 'left player character still votable');
    const k = killerPlayer(room);
    everyone(room).filter(id => id !== gone.playerId).forEach(id => e.submitVote(room, id, id === k.playerId ? gone.characterId : k.characterId, ctx(room), { now: T0 }));
    ok(room.gameState.status === 'finished' && room.gameState.result.caught === true, 'everyone remaining voted -> tally');
}
{
    const room = start(5);
    allReady(room); narrateDone(room); skipAll(room); narrateDone(room);
    const gone = suspects(room)[0];
    room.players = room.players.filter(p => p.playerId !== gone.playerId);
    e.handlePlayerLeft(room, gone.playerId, { now: T0 });
    for (let i = 0; i < 5 && room.gameState.status === 'playing'; i += 1) {
        if (room.gameState.phase === 'discuss') skipAll(room);
        else if (room.gameState.phase === 'narrate') narrateDone(room);
    }
    ok(room.gameState.phase === 'vote' || room.gameState.status === 'finished', 'progress continues');
    const room2 = start(5);
    allReady(room2); narrateDone(room2); skipAll(room2); narrateDone(room2);
    const kp = killerPlayer(room2);
    room2.players = room2.players.filter(p => p.playerId !== kp.playerId);
    e.handlePlayerLeft(room2, kp.playerId, { now: T0 });
    ok(room2.gameState.status === 'finished' && room2.gameState.phase === 'finished', 'killer leaving finishes the game');
    ok(room2.gameState.result.caught === true && room2.gameState.result.reason === 'killer-left', 'killer left: innocents win');
    ok(e.buildClientState(room2, 'p0').reveal.killerId === manor.solution.killerId, 'killer revealed');
}
// abandoned
{
    const room = start(4);
    allReady(room); narrateDone(room);
    ['p1', 'p2', 'p3'].forEach(id => { room.players.find(p => p.playerId === id).socketId = null; });
    ok(e.refreshPresence(room, { now: T0 }) === true, 'refreshPresence reports change');
    ok(room.gameState.status === 'finished' && room.gameState.result.reason === 'abandoned' && room.gameState.result.caught === false, 'fewer than 2 connected: abandoned');
    ok(e.buildClientState(room, 'p0').reveal.killerId === manor.solution.killerId, 'abandoned game reveals killer');
}

// vote options
{
    const room = start(6, { random: seeded(5) });
    toVote(room);
    const me = suspects(room)[0];
    const view = e.buildClientState(room, me.playerId);
    ok(view.voteOptions.length === 4 && !view.voteOptions.some(o => o.id === me.characterId), 'suspect: 4 options without own character');
    assert.throws(() => e.submitVote(room, me.playerId, me.characterId, ctx(room), { now: T0 }), /โหวต/); checks += 1;
    const wit = room.gameState.players.find(p => p.kind === 'witness');
    assert.throws(() => e.submitVote(room, me.playerId, wit.characterId, ctx(room), { now: T0 }), /โหวต/); checks += 1;
    assert.throws(() => e.submitVote(room, me.playerId, 'nobody', ctx(room), { now: T0 }), /โหวต/); checks += 1;
    ok(e.buildClientState(room, wit.playerId).voteOptions.length === 5, 'witness can vote for all 5 characters');
    const room4 = start(4); toVote(room4);
    const unseated = manor.characters.find(c => !room4.gameState.players.some(p => p.characterId === c.id));
    ok(e.buildClientState(room4, 'p0').voteOptions.some(o => o.id === unseated.id), 'unseated character is a vote option');
}

// share clue
{
    const room = start(6, { random: seeded(9) });
    allReady(room);
    const a = suspects(room)[0];
    const clue = manor.chapters[0].privateClues[a.characterId];
    assert.throws(() => e.shareClue(room, a.playerId, clue.id, ctx(room)), /ยัง/); checks += 1; // chapter not open yet
    narrateDone(room);
    const b = suspects(room)[1];
    assert.throws(() => e.shareClue(room, b.playerId, clue.id, ctx(room)), /ของคุณ|เบาะแส/); checks += 1;
    e.shareClue(room, a.playerId, clue.id, ctx(room));
    for (const id of everyone(room)) {
        const v = e.buildClientState(room, id);
        ok(v.sharedClues.some(s => s.id === clue.id && s.text === clue.text && s.byPlayerId === a.playerId && s.byName === seatOf(room, a.playerId).name && s.chapter === 1), 'shared clue visible to ' + id);
    }
    assert.throws(() => e.shareClue(room, a.playerId, clue.id, ctx(room)), /แล้ว/); checks += 1;
    assert.throws(() => e.shareClue(room, a.playerId, 'zzz', ctx(room)), /เบาะแส/); checks += 1;
}

// discuss timer config
{
    const room = mkRoom(4);
    e.configure(room, 'p0', { discussMinutes: 9 });
    ok(room.gameState.discussMinutes === 8, 'clamp to 8');
    e.configure(room, 'p0', { discussMinutes: 2 });
    ok(room.gameState.discussMinutes === 3, 'clamp to 3');
    assert.throws(() => e.configure(room, 'p1', { discussMinutes: 5 }), /หัวห้อง/); checks += 1;
    e.configure(room, 'p0', { discussMinutes: 4 });
    e.startGame(room, manor, { now: T0 });
    allReady(room); narrateDone(room);
    ok(e.nextDeadline(room) === T0 + 4 * 60000, 'configured discuss minutes used');
    assert.throws(() => e.configure(room, 'p0', { discussMinutes: 6 }), /ระหว่าง|เริ่ม/); checks += 1;
    const room2 = mkRoom(4);
    e.startGame(room2, manor, { now: T0 });
    ok(room2.gameState.discussMinutes === 5, 'default 5 minutes');
}

// endGame by host
{
    const room = start(4);
    assert.throws(() => e.endGame(room, 'p1'), /หัวห้อง/); checks += 1;
    e.endGame(room, 'p0');
    ok(room.gameState.status === 'finished' && e.buildClientState(room, 'p1').reveal, 'host can end the game');
}

console.log(`MYSTERY_ENGINE OK (${checks} checks)`);

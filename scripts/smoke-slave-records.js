require('./isolateTestData');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const engine = require('../games/slaveEngine');
const createRuntime = require('../games/slaveRuntime');
let stats = require('../managers/statsManager');
let checks = 0;
function ok(value, message) { assert.ok(value, message); checks += 1; }
const rooms = new Map(), logs = [], ends = [], states = [], starts = [];
let persistCount = 0;
const runtime = createRuntime(() => ({
    io:{ to:id => ({ emit:(event, data) => states.push({ id, event, data }) }) },
    roomManager:{ getRoom:id => rooms.get(id), schedulePersistRooms:() => { persistCount += 1; } },
    buildRoomUpdatePayload:room => ({ roomId:room.roomId, phase:room.gameState.phase }),
    statsManager:stats,
    logGameStartFromRoom:room => starts.push({roomId:room.roomId,gameId:room.gameState.gameId}),
    addServerLog:(io, category, roomId, message, type, options) => logs.push({ category, roomId, message, type, ...options }),
    notifyGameEndAfterRecord:(room, options) => ends.push({ roomId:room.roomId, options, ...runtime.gameEndNotification(room) }),
    reportGameError:(room, message, error) => { throw error; }
}));
function createRoom(id, prefix = id, bot = false, playMode = 'two-rounds') {
    const players = Array.from({ length:4 }, (_, index) => ({ playerId:bot && index === 3 ? 'bot_' + prefix : prefix + '-' + index, playerName:'ผู้เล่น ' + index, socketId:prefix + '-socket-' + index }));
    const room = { roomId:id, name:'โต๊ะทดสอบ ' + id, players, admin:players[0].playerId, settings:{ gameMode:'slave', slavePlayMode:playMode } };
    rooms.set(id, room);
    runtime.startGame(room);
    runtime.emitRoomState(room);
    return room;
}
function finishRound(room) {
    for (let n = 0; n < 1000 && ['turn', 'exchange'].includes(room.gameState.phase); n += 1) {
        room.gameState.phaseEndsAt = Date.now() - 1;
        ok(engine.autoResolvePhase(room), 'human legal-action simulation advances the round');
        runtime.emitRoomState(room);
    }
    runtime.clearTimers(room.roomId);
    ok(['round-end','finished'].includes(room.gameState.phase), 'round completes with four standings');
}
function counters(room) { return room.players.map(player => stats.getStats(player.playerId)); }
async function main() {
    ok(stats.GAME_MODES.includes('slave'), 'Slave is a normalized supported game mode');
    const room = createRoom('human');
    ok(room.gameState.gameId && room.gameState.startedAt && room.gameState.roundStartedAt, 'server creates game identity and round start timestamps');
    finishRound(room);
    ok(ends.length === 0 && counters(room).every(stat => !stat || stat.totalGames === 0), 'first round does not record a game or result notification');
    const firstRound = structuredClone(room.gameState);
    runtime.recover(room); runtime.emitRoomState(room); runtime.clearTimers(room.roomId);
    ok(ends.length === 0, 'resync between rounds still does not record a partial match');
    engine.nextRound(room, room.admin); runtime.emitRoomState(room);
    ok(room.gameState.phase === 'exchange', 'second round exchanges according to round-one placements');
    finishRound(room);
    const first = structuredClone(room.gameState);
    const firstIds = first.matchStandings.map(row => row.playerId);
    ok(first.matchComplete && first.round === 2 && first.phase === 'finished', 'second round finishes the game');
    ok(ends.length === 1 && ends[0].options.chat === false, 'one completed-match admin summary, without chat spam');
    ok(ends[0].meta.ranked && ends[0].meta.standings.length === 4, 'human match result is ranked with all four places');
    first.matchStandings.forEach(row => {
        const stat = stats.getStats(row.playerId), history = stat.gameHistory[0];
        ok(stat.totalGames === 1 && stat.modeStats.slave.games === 1, 'both rounds count as exactly one game');
        ok(stat.modeStats.slave.wins === (row.place === 1 ? 1 : 0), 'highest total score wins, including ties');
        ok(history.totalRounds === 2 && history.score === row.score && history.roundScores.length === 2, 'history preserves both round scores and total');
        ok(history.resultId === first.gameId + ':2' && history.startedAt && history.endedAt, 'stable match identity and timestamps');
        ok(!Object.hasOwn(history,'hand') && !Object.hasOwn(history,'cards'), 'no private cards in history');
    });
    for (let n=0; n<3; n++) { runtime.emitRoomState(room); runtime.recover(room); }
    runtime.clearTimers(room.roomId);
    ok(ends.length === 1 && counters(room).every(stat => stat.totalGames === 1), 'resync and recovery cannot duplicate match results');
    ok(logs.some(item => item.meta.kind === 'play') && logs.every(item => !Object.hasOwn(item.meta || {},'hands')), 'public action audit remains private-card free');
    await stats.saveStats();
    const statsPath = require.resolve('../managers/statsManager');
    delete require.cache[statsPath]; stats = require('../managers/statsManager');
    ok(stats.getStats(firstIds[0]).modeStats.slave.games === 1, 'one-game total survives JSON reload');
    const oldSnapshot = structuredClone(room); delete oldSnapshot.gameState.statsRecordedGameId;
    runtime.finalizeRoundIfNeeded(oldSnapshot);
    ok(counters(room).every(stat => stat.totalGames === 1), 'stale room snapshot cannot record an already persisted match');
    ok(stats.getLeaderboard(undefined,'slave').length === 4, 'ranked match appears in Slave leaderboard');
    const bots = createRoom('bots','bots',true);
    finishRound(bots); engine.nextRound(bots,bots.admin); finishRound(bots);
    ok(bots.players.filter(p => !engine.isBotId(p.playerId)).every(p => stats.getStats(p.playerId)?.totalGames === 0 && stats.getStats(p.playerId).gameHistory.length === 1 && stats.getStats(p.playerId).gameHistory[0].ranked === false), 'two bot rounds save one unranked human history entry');
    ok(!stats.getLeaderboard(undefined,'slave').some(row => row.playerId.startsWith('bots-')), 'bot games never enter leaderboard');
    const debug = createRoom('debug'); debug.gameState.debugUsed = true;
    finishRound(debug); engine.nextRound(debug,debug.admin); finishRound(debug);
    ok(debug.players.every(p => !stats.getStats(p.playerId)), 'debug match adds no statistics');
    const cancelled = createRoom('cancelled'); finishRound(cancelled);
    runtime.handleLeft(cancelled,cancelled.players[1].playerId); runtime.emitRoomState(cancelled); runtime.recover(cancelled);
    ok(logs.filter(log => log.roomId === cancelled.roomId && log.meta.event === 'game_abort').length === 1, 'leaving between rounds aborts one incomplete match');
    ok(cancelled.players.every(p => !stats.getStats(p.playerId)), 'incomplete match gives no win/loss/history');
    const savedDeadline = room.gameState.returnLobbyAt;
    runtime.handleLeft(room,room.players[1].playerId);
    ok(!room.gameState.abandoned && room.gameState.returnLobbyAt === savedDeadline, 'leaving after completion does not cancel everyone else return');
    // Ties are genuine shared wins, without a hidden round-two tie-breaker.
    const tie = createRoom('tie');
    const ranking = ids => ids.map((playerId,index) => ({playerId,name:playerId,place:index+1,title:['คิง','ควีน','รองสลาฟ','สลาฟ'][index]}));
    const ids = tie.players.map(p => p.playerId);
    Object.assign(tie.gameState,{round:2,phase:'finished',status:'slave_finished',matchComplete:true,roundEndedAt:new Date().toISOString(),roundResults:[{round:1,standings:ranking(ids)},{round:2,standings:ranking([ids[1],ids[0],ids[2],ids[3]])}]});
    tie.gameState.matchStandings = engine.scoreRounds(tie.gameState); runtime.emitRoomState(tie);
    ok(ids.slice(0,2).every(id => stats.getStats(id).wins === 1) && stats.getStats(ids[2]).losses === 1, 'equal highest totals share the win');
    const nonLastKing = {...tie.gameState,roundResults:[{round:1,standings:ranking(ids)},{round:2,standings:ranking([ids[3],ids[0],ids[1],ids[2]])}]};
    ok(engine.scoreRounds(nonLastKing)[0].playerId === ids[0], 'winner is the total-score leader even when somebody else wins round two');
    const forged = {mode:'slave',matchFormat:'two-rounds',gameId:'forged',resultId:'forged:2',round:2,endedAt:new Date().toISOString(),roundResults:first.roundResults,standings:first.matchStandings.map(row=>({...row,score:row.score+1}))};
    ok(stats.recordGameEnd('forged',forged) === false, 'stats rejects a forged aggregate score');
    forged.roundResults = [{round:1,standings:[null,null,null,null]},{round:2,standings:first.standings}];
    ok(stats.recordGameEnd('forged',forged) === false, 'malformed round standings are rejected without throwing');
    const automatic = createRoom('automatic'); finishRound(automatic);
    automatic.gameState.roundAdvanceAt = Date.now()-1; runtime.emitRoomState(automatic);
    await new Promise(resolve => setTimeout(resolve,50)); runtime.clearTimers(automatic.roomId);
    ok(automatic.gameState.round === 2 && automatic.gameState.phase === 'exchange', 'server automatically advances into second-round exchange');
    finishRound(automatic); automatic.gameState.returnLobbyAt = Date.now()-1; runtime.recover(automatic);
    await new Promise(resolve => setTimeout(resolve,50));
    ok(automatic.gameState.phase === 'lobby' && states.some(row => row.event === 'redirectToLobby' && row.id === automatic.roomId), 'server resets game and returns the whole room to the lobby');
    ok(automatic.players.length === 4, 'automatic lobby return retains all four room members');
    const legacy = createRoom('legacy');
    finishRound(legacy);
    delete legacy.gameState.maxRounds; delete legacy.gameState.matchComplete;
    legacy.gameState.statsRecordedRound = 1;
    const summariesBeforeLegacy = ends.length;
    runtime.recover(legacy); runtime.clearTimers(legacy.roomId);
    ok(legacy.gameState.matchComplete && legacy.gameState.legacyRound && ends.length === summariesBeforeLegacy, 'legacy completed snapshots return safely without recounting recorded rounds');
    const initialCount = stats.getLeaderboard(undefined, 'slave').reduce((sum, row) => sum + row.totalGames, 0);
    stats.recordGameEnd('invalid', { mode:'slave', resultId:'invalid', round:1, standings:first.standings.slice(0, 3) });
    stats.recordGameEnd('debug-direct', { mode:'slave', resultId:'debug-direct', round:1, standings:first.standings, debugUsed:true });
    ok(stats.getLeaderboard(undefined, 'slave').reduce((sum, row) => sum + row.totalGames, 0) === initialCount, 'incomplete and debug result payloads are rejected at stats boundary');
    ok(persistCount > 1 && states.some(item => item.event === 'slaveState'), 'normal state fanout and snapshot persistence remain active');
    const data = JSON.parse(fs.readFileSync(path.join(process.env.GAME_DATA_DIR, 'playerStats.json'), 'utf8'));
    ok(Object.values(data).every(stat => !stat.playerId.startsWith('bot_')), 'persisted stats contain no bots');

    const ledgerStandings = first.standings.map((row, index) => ({ ...row, playerId:'ledger-' + index }));
    const ledgerStart = Date.now() + 10000;
    const ledgerResult = (gameId, round, endedAt) => ({ mode:'slave', gameId, resultId:gameId + ':' + round,
        round, standings:ledgerStandings, endedAt:new Date(endedAt).toISOString() });
    const LEDGER_ROUNDS = (stats.MAX_GAME_HISTORY || 20) + 12;
    for (let round = 1; round <= LEDGER_ROUNDS; round += 1) stats.recordGameEnd('ledger-table', ledgerResult('ledger-game-a', round, ledgerStart + round));
    ok(stats.getStats('ledger-0').gameHistory.length === (stats.MAX_GAME_HISTORY || 20), 'public history remains bounded after ' + LEDGER_ROUNDS + ' rounds');
    ok(!stats.getStats('ledger-0').gameHistory.some(entry => entry.resultId === 'ledger-game-a:1'), 'oldest result really fell out of public history');
    stats.recordGameEnd('ledger-table', ledgerResult('ledger-game-a', 1, ledgerStart + 1));
    ok(stats.getStats('ledger-0').modeStats.slave.games === LEDGER_ROUNDS, 'high-water mark blocks evicted same-table result replay');
    stats.recordGameEnd('new-table', ledgerResult('ledger-game-b', 1, ledgerStart + LEDGER_ROUNDS + 100));
    stats.recordGameEnd('old-table', ledgerResult('ledger-game-a', 1, ledgerStart + 1));
    ok(stats.getStats('ledger-0').modeStats.slave.games === LEDGER_ROUNDS + 1, 'newer completed table blocks older-table result replay');
    stats.recordGameEnd('same-time-table', ledgerResult('ledger-game-c', 1, ledgerStart + LEDGER_ROUNDS + 100));
    ok(stats.getStats('ledger-0').modeStats.slave.games === LEDGER_ROUNDS + 2, 'distinct game result with equal timestamp is valid');
    const markerBeforeAdminEdit = structuredClone(stats.getStats('ledger-0').slaveLatestResult);
    await stats.editPlayerStats('ledger-0', { slaveLatestResult:null });
    ok(JSON.stringify(stats.getStats('ledger-0').slaveLatestResult) === JSON.stringify(markerBeforeAdminEdit), 'ordinary admin stat edits cannot overwrite internal replay protection');
    await stats.saveStats();
    delete require.cache[statsPath];
    stats = require('../managers/statsManager');
    stats.recordGameEnd('old-table', ledgerResult('ledger-game-a', 1, ledgerStart + 1));
    ok(stats.getStats('ledger-0').modeStats.slave.games === LEDGER_ROUNDS + 2, 'high-water guard survives JSON restart with evicted history');
    const loop=createRoom('continuous','continuous',false,'continuous');
    const loopId=loop.gameState.gameId;let previousStep=loop.gameState.step;
    for(let round=1;round<=6;round++) {
        finishRound(loop);
        ok(loop.gameState.round===round && !loop.gameState.matchComplete && loop.gameState.phase==='round-end','continuous round ends without ending the session');
        ok(loop.gameState.gameId===loopId && !loop.gameState.nextMatchAt && !loop.gameState.returnLobbyAt,'continuous session identity never resets every two rounds');
        ok(counters(loop).every(stat=>stat.totalGames===round),'continuous round records one result immediately');
        ok(loop.gameState.matchStandings===null && loop.gameState.roundResults.length<=1,'continuous mode keeps no aggregate-score winner or growing round array');
        const order=loop.gameState.standings.map(row=>row.playerId);
        const saved=structuredClone(loop);saved.gameState.statsRecordedRound=round-1;
        const endCount=ends.length;runtime.finalizeRoundIfNeeded(saved);
        ok(ends.length===endCount && counters(loop).every(stat=>stat.totalGames===round),'stale continuous snapshot cannot replay a round');
        engine.nextRound(loop,loop.admin);runtime.emitRoomState(loop);runtime.clearTimers(loop.roomId);
        ok(loop.gameState.exchanges[0].from===order[3] && loop.gameState.exchanges[0].to===order[0],'next exchange uses the preceding round king and slave');
        ok(loop.gameState.seats.find(p=>p.playerId===order[0]).title==='คิง' && loop.gameState.seats.find(p=>p.playerId===order[1]).title==='ควีน','king and queen titles remain during the next deal');
        ok(loop.gameState.step>previousStep && engine.buildClientState(loop,loop.admin).sessionRound===round+1,'session round and step stay monotonic');previousStep=loop.gameState.step;
    }
    ok(!starts.some(row=>row.roomId===loop.roomId),'continuous play never starts another two-round game');
    const completedStateForMigration=room=>({...structuredClone(room.gameState),standings:room.gameState.seats.map((p,i)=>({playerId:p.playerId,name:p.name,place:i+1,title:['คิง','ควีน','รองสลาฟ','สลาฟ'][i]}))});
    const migrating=structuredClone(loop);migrating.roomId='migrating';migrating.gameState={...structuredClone(completedStateForMigration(loop)),continuous:true,continuousVersion:undefined,gameNumber:3,round:2,matchComplete:true,matchEndedAt:'2026-01-01T00:00:00Z',phase:'finished',status:'slave_finished',statsRecordedGameId:loopId,gameId:loopId};
    rooms.set(migrating.roomId,migrating);runtime.recover(migrating);runtime.clearTimers(migrating.roomId);
    ok(migrating.gameState.round===6 && migrating.gameState.phase==='round-end' && !migrating.gameState.matchComplete,'deployed two-round looping snapshots migrate to an endless round break');
    ok(migrating.gameState.statsRecordedRound===6 && !migrating.gameState.matchEndedAt,'migration does not replay an already recorded two-round result or retain its end time');
    const staleLoop=structuredClone(room);staleLoop.gameState.continuous=true;staleLoop.gameState.continuousVersion=undefined;staleLoop.gameState.gameNumber=3;delete staleLoop.gameState.statsRecordedGameId;
    runtime.recover(staleLoop);runtime.clearTimers(staleLoop.roomId);
    ok(staleLoop.gameState.round===6 && staleLoop.gameState.statsRecordedRound===6 && counters(room).every(stat=>stat.totalGames===1),'old loop snapshot with stale checkpoint reuses its original result ID rather than adding round six');
    const loopBots=createRoom('continuous-bots','continuous-bots',true,'continuous');
    for(let n=0;n<4;n++){finishRound(loopBots);engine.nextRound(loopBots,loopBots.admin);runtime.clearTimers(loopBots.roomId);}
    ok(loopBots.players.filter(p=>!engine.isBotId(p.playerId)).every(p=>stats.getStats(p.playerId).gameHistory.length===4 && stats.getStats(p.playerId).totalGames===0),'continuous bot rounds keep history without leaderboard totals');
    const loopDebug=createRoom('continuous-debug','continuous-debug',false,'continuous');loopDebug.gameState.debugUsed=true;
    for(let n=0;n<3;n++){finishRound(loopDebug);engine.nextRound(loopDebug,loopDebug.admin);runtime.clearTimers(loopDebug.roomId);}
    ok(loopDebug.gameState.debugUsed && loopDebug.players.every(p=>!stats.getStats(p.playerId)),'endless rounds cannot clear debug exclusion');
    console.log(JSON.stringify({ ok:true, checks, rounds:10, humans:4, logs:logs.length, isolatedData:true }));
}
main().catch(error => { console.error(error.stack); process.exitCode = 1; }).finally(() => {
    for (const room of rooms.values()) runtime.clearTimers(room.roomId);
});

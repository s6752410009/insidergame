/**
 * สปายฟอล + บอท: คนจริง 1 + บอท 3 เล่นจบแมตช์ 1 รอบ ทั้งแบบเอกฉันท์ (ไล่กล่าวหา) และเสียงข้างมาก (โหวตลับ)
 *  - บอทถาม/ตอบในแชท ส่งตาถาม กดพร้อมโหวต โหวต/กล่าวหา · ไม่หลุดชื่อสถานที่ในแชท · ไม่นับสถิติ
 * รัน: node scripts/smoke-spyfall-bots.js
 */
const { delay, ack, waitFor, roomWithBots, runSmoke, assertUnranked } = require('./bot-smoke-kit');

const ENV = { SPYFALL_REVEAL_PHASE_MS: '1000', SPYFALL_ACCUSE_VOTE_MS: '600000', SPYFALL_FINAL_PICK_MS: '600000' };

async function playMatch(check, human, voteMode, withGuest) {
    const chat = [];
    human.socket.on('newMessage', msg => chat.push(msg));
    const roomId = await roomWithBots(check, human, withGuest, {
        mode: 'spyfall', event: 'spyfall_addBots', count: 3,
        settings: { maxPlayers: 4, spyfallRounds: 1, spyfallVoteMode: voteMode, spyfallVoteSeconds: 600 }
    });
    human.state = null;
    const started = await ack(human.socket, 'startGameFromLobby', { roomId });
    check.assert(started?.success, `เริ่มสปายฟอล (${voteMode}) 1 คน + 3 บอท ` + JSON.stringify(started));
    await waitFor(() => { human.socket.emit('spyfall_requestState', { roomId }); return human.state && human.state.roomId === roomId && human.state.phase && human.state.phase !== 'lobby'; }, 15000, 'เกมเริ่ม');
    const deadline = Date.now() + 90000;
    let botPasses = 0;
    let lastKey = '';
    let location = null;
    while (!(human.state.phase === 'finished' && human.state.match && human.state.match.over !== false)) {
        check.assert(Date.now() < deadline, `เกมค้าง (${voteMode}) phase=` + human.state.phase + ' ' + JSON.stringify({ turn: human.state.turn, ready: human.state.readyVote, acc: human.state.accusation, ft: human.state.finalTurn }));
        const s = human.state;
        if (s.location) location = s.location.name;
        const key = [s.phase, s.phaseEndsAt, s.turn?.askerId, s.turn?.questionCount, s.accusation?.suspectId, s.finalTurn?.position].join('|');
        if (key !== lastKey) {
            lastKey = key;
            if (s.phase === 'discussion' && s.turn) {
                if (s.turn.lastAskerId && s.turn.lastAskerId.startsWith('bot_')) botPasses += 1;
                if (s.turn.isMyTurn) {
                    const target = s.players.find(p => !p.isSelf && p.playerId !== s.turn.lastAskerId);
                    await ack(human.socket, 'spyfall_passQuestion', { targetPlayerId: target.playerId });
                }
            } else if (s.accusation && s.accusation.canVote) {
                await ack(human.socket, 'spyfall_accuseVote', { agree: true });
            } else if (s.finalTurn && s.finalTurn.isMyTurn) {
                const target = s.players.find(p => !p.isSelf);
                await ack(human.socket, 'spyfall_finalAccuse', { targetPlayerId: target.playerId });
            } else if (s.phase === 'vote' && !s.self.hasVoted) {
                const target = s.players.find(p => !p.isSelf);
                await ack(human.socket, 'spyfall_vote', { targetPlayerId: target.playerId });
            }
        }
        if (s.phase === 'finished') break;
        await delay(60);
    }
    check.assert(human.state.phase === 'finished' && human.state.winner, `จบรอบมีผู้ชนะ (${voteMode})`);
    check.assert(botPasses >= 2 || human.state.winner?.reason === 'spy_guess_right' || human.state.winner?.reason === 'spy_guess_wrong', `บอทส่งตาถามเอง (${voteMode}) ได้ ${botPasses}`);
    const botLines = chat.filter(m => m && m.playerId && String(m.playerId).startsWith('bot_') || (m && /^บอท/.test(String(m.playerName || ''))));
    check.assert(botLines.length >= 2, `บอทพูดในแชท (${voteMode}) ได้ ${botLines.length}`);
    if (location) {
        const leaked = botLines.filter(m => String(m.message || '').includes(location) && !/ขอทายเลย/.test(String(m.message || '')));
        check.assert(!leaked.length, 'บอทไม่หลุดชื่อสถานที่ในแชท');
    }
    human.socket.off('newMessage');
    await ack(human.socket, 'leaveRoom', { roomId, playerId: human.id });
    await delay(300);
}

runSmoke('SPYFALL_BOTS', ENV, async ({ check, client }) => {
    const human = await client(['spyfallState']);
    const guest = await client(['spyfallState']);
    await delay(300);
    await playMatch(check, human, 'unanimous', guest);
    await playMatch(check, human, 'majority', null);
    await delay(1200);
    assertUnranked(check, human.id, 'spyfall');
});

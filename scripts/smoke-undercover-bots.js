/**
 * คำใครไม่เหมือน + บอท: คนจริง 1 + บอท 4 (โหมดออนไลน์ ต้องพิมพ์คำใบ้) เล่นจนจบ ไม่พึ่งเวลาหมด
 *  - บอทพร้อม/พิมพ์คำใบ้ (ไม่มีคำตัวเอง)/โหวต/Mr. White ทาย · ไม่นับสถิติ
 * รัน: node scripts/smoke-undercover-bots.js
 */
const { delay, ack, waitFor, roomWithBots, runSmoke, assertUnranked } = require('./bot-smoke-kit');

const LONG = { UNDERCOVER_REVEAL_MS: '600000', UNDERCOVER_CLUE_MS: '600000', UNDERCOVER_VOTE_MS: '600000', UNDERCOVER_MRWHITE_MS: '600000', UNDERCOVER_RESULT_MS: '600000' };

runSmoke('UNDERCOVER_BOTS', LONG, async ({ check, client }) => {
    const human = await client(['undercoverState']);
    const guest = await client(['undercoverState']);
    await delay(300);
    const roomId = await roomWithBots(check, human, guest, { mode: 'undercover', event: 'undercover_addBots', count: 4, settings: { maxPlayers: 5, tableMode: 'remote' } });
    const started = await ack(human.socket, 'startGameFromLobby', { roomId });
    check.assert(started?.success, 'เริ่มเกม 1 คน + 4 บอท ' + JSON.stringify(started));
    await waitFor(() => { human.socket.emit('undercover_requestState', { roomId }); return human.state && human.state.phase && human.state.phase !== 'lobby'; }, 15000, 'เกมเริ่ม');

    const deadline = Date.now() + 120000;
    let lastStep = -1;
    let botClues = 0;
    let botVotes = 0;
    while (human.state.phase !== 'finished') {
        check.assert(Date.now() < deadline, 'เกมค้าง phase=' + human.state.phase);
        const s = human.state;
        const me = s.self;
        if (s.step !== lastStep) {
            lastStep = s.step;
            if (s.phase === 'reveal' && me.alive && !me.ready) await ack(human.socket, 'undercover_ready', { step: s.step });
            else if (s.phase === 'clue' && me.isSpeaker) {
                const res = await ack(human.socket, 'undercover_clueDone', { step: s.step, text: 'นึกออกไหมนะ' });
                check.assert(res.success, 'คนจริงใบ้ ' + JSON.stringify(res));
            } else if (s.phase === 'vote' && me.canVote && !me.hasVoted) await ack(human.socket, 'undercover_vote', { step: s.step, targetPlayerId: me.voteTargets[0] });
            else if (s.phase === 'mrwhite' && me.canGuess) await ack(human.socket, 'undercover_mrWhiteGuess', { step: s.step, guess: 'กาแฟ' });
            else if (s.phase === 'elimination') {
                const tally = s.lastElimination;
                if (tally && tally.votes) botVotes += Object.keys(tally.votes).filter(id => id.startsWith('bot_')).length;
                await delay(150);
                await ack(human.socket, 'undercover_continue', { step: s.step });
            }
        }
        await delay(60);
    }
    const end = human.state;
    botClues = (end.clues || []).filter(c => String(c.playerId).startsWith('bot_') && c.text).length;
    check.assert(botClues >= 2, 'บอทพิมพ์คำใบ้เอง ได้ ' + botClues);
    check.assert((end.clues || []).filter(c => String(c.playerId).startsWith('bot_')).every(c => c.text && c.text.length <= 40), 'คำใบ้บอทสั้นและไม่ว่าง');
    check.assert(end.winner, 'เกมจบแบบมีผู้ชนะ');
    check.assert(botVotes > 0, 'บอทโหวตเอง ได้ ' + botVotes);
    await delay(1200);
    assertUnranked(check, human.id, 'undercover');
});

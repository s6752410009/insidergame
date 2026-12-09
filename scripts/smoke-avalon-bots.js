/**
 * อวาลอน + บอท: คนจริง 1 + บอท 4 เล่นจนจบผ่าน socket จริง (ไม่พึ่งเวลาหมด — บอทต้องลงมือเอง)
 *  - คนที่ไม่ใช่หัวห้องเพิ่มบอทไม่ได้ · บอทพร้อม/เลือกทีม/โหวต/ลงการ์ด/แทง · เกมจบ · ไม่นับสถิติ
 * รัน: node scripts/smoke-avalon-bots.js
 */
const { delay, ack, waitFor, roomWithBots, runSmoke, assertUnranked } = require('./bot-smoke-kit');

const LONG = { AVALON_NIGHT_MS: '600000', AVALON_TEAM_MS: '600000', AVALON_VOTE_MS: '600000', AVALON_QUEST_MS: '600000', AVALON_ASSASSIN_MS: '600000', AVALON_LADY_MS: '600000' };

runSmoke('AVALON_BOTS', LONG, async ({ check, client }) => {
    const human = await client(['avalonState']);
    const guest = await client(['avalonState']);
    await delay(300);
    const roomId = await roomWithBots(check, human, guest, { mode: 'avalon', event: 'avalon_addBots', count: 4, settings: { maxPlayers: 5 } });
    const started = await ack(human.socket, 'startGameFromLobby', { roomId });
    check.assert(started?.success, 'เริ่มอวาลอน 1 คน + 4 บอท ' + JSON.stringify(started));
    await waitFor(() => { human.socket.emit('avalon_requestState', { roomId }); return human.state && human.state.phase && human.state.phase !== 'lobby'; }, 15000, 'เกมเริ่ม');

    const seen = { botLeader: false, phases: new Set() };
    const deadline = Date.now() + 90000;
    let lastStep = -1;
    while (!human.state.isFinished) {
        check.assert(Date.now() < deadline, 'เกมค้าง phase=' + human.state.phase);
        const s = human.state;
        const me = s.self;
        seen.phases.add(s.phase);
        if (s.phase === 'team' && s.leaderId !== me.playerId) seen.botLeader = true;
        if (s.step !== lastStep) {
            lastStep = s.step;
            if (s.phase === 'night' && !me.ready) await ack(human.socket, 'avalon_ready', { step: s.step });
            else if (me.canPickTeam) {
                const others = s.players.filter(p => p.playerId !== me.playerId).map(p => p.playerId);
                await ack(human.socket, 'avalon_team', { step: s.step, teamIds: [me.playerId, ...others].slice(0, s.currentQuest.size) });
            } else if (me.canVote) await ack(human.socket, 'avalon_vote', { step: s.step, vote: 'approve' });
            else if (me.canPlayQuest) await ack(human.socket, 'avalon_quest', { step: s.step, card: me.team === 'evil' ? 'fail' : 'success' });
            else if (me.canAssassinate) await ack(human.socket, 'avalon_assassinate', { step: s.step, targetId: s.assassinTargets[0] });
        }
        await delay(60);
    }
    const end = human.state;
    check.assert(end.phase === 'finished' && !end.winner?.abandoned, 'เกมจบแบบมีผู้ชนะ ' + JSON.stringify(end.winner));
    check.assert(seen.botLeader, 'บอทได้เป็นหัวหน้าและเลือกทีมเอง');
    check.assert(seen.phases.has('vote') && seen.phases.has('quest'), 'ผ่านช่วงโหวตและภารกิจ');
    check.assert(end.quests.filter(q => q.result).length >= 3 || end.winner.reason === 'rejects', 'เล่นภารกิจอย่างน้อย 3 ครั้ง');
    await delay(1200);
    assertUnranked(check, human.id, 'avalon');
});

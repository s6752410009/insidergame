/**
 * สายลับคำใบ้ + บอท: คนจริง 1 (ลูกทีมแดง) + บอท 3 (หัวหน้าแดง, หัวหน้า/ลูกทีมน้ำเงิน) เล่นจนจบ
 *  - บอทลงทีมให้เองตอนเติม · หัวหน้าบอทใบ้คำเดียวที่ผ่านกติกา · ลูกทีมบอทเปิดการ์ด/จบเทิร์น · ไม่นับสถิติ
 * รัน: node scripts/smoke-codenames-bots.js
 */
const { delay, ack, waitFor, roomWithBots, runSmoke, assertUnranked } = require('./bot-smoke-kit');

runSmoke('CODENAMES_BOTS', { CODENAMES_FINISHED_RETURN_MS: '60000' }, async ({ check, client }) => {
    const human = await client(['codenamesState']);
    const guest = await client(['codenamesState']);
    await delay(300);
    // หัวห้องเลือกเป็นลูกทีมแดงก่อน แล้วค่อยเติมบอท
    const created = await ack(human.socket, 'createRoom', { playerId: human.id, name: 'cn-bots', gameMode: 'codenames', maxPlayers: 4 });
    check.assert(created?.success, 'สร้างห้อง');
    const roomId = created.roomId;
    human.socket.emit('setRoom', { roomId, playerId: human.id });
    await delay(300);
    check.assert((await ack(human.socket, 'codenames_pickTeam', { team: 'red', role: 'operative' })).success, 'หัวห้องเลือกลูกทีมแดง');
    check.assert((await ack(guest.socket, 'joinRoom', { roomId, playerId: guest.id }))?.success, 'guest เข้าห้อง');
    guest.socket.emit('setRoom', { roomId, playerId: guest.id });
    await delay(250);
    const denied = await ack(guest.socket, 'codenames_addBots', { roomId, count: 1 });
    check.assert(denied.success === false, 'คนที่ไม่ใช่หัวห้องเพิ่มบอทไม่ได้');
    await ack(guest.socket, 'leaveRoom', { roomId, playerId: guest.id });
    guest.socket.disconnect();
    await delay(250);
    for (let i = 0; i < 3; i += 1) {
        const res = await ack(human.socket, 'codenames_addBots', { roomId, count: 1 });
        check.assert(res.success && res.added === 1, 'เติมบอท ' + JSON.stringify(res));
    }
    const started = await ack(human.socket, 'startGameFromLobby', { roomId });
    check.assert(started?.success, 'เริ่มเกม 1 คน + 3 บอท (บอทลงทีมเอง) ' + JSON.stringify(started));
    await waitFor(() => { human.socket.emit('codenames_requestState', { roomId }); return human.state && human.state.status === 'playing'; }, 15000, 'เกมเริ่ม');
    const s0 = human.state;
    check.assert(s0.self.team === 'red' && s0.self.role === 'operative', 'คนจริงเป็นลูกทีมแดง');
    check.assert(s0.teams.red.spymaster && s0.teams.red.spymaster.playerId.startsWith('bot_'), 'หัวหน้าแดงเป็นบอท');
    check.assert(s0.teams.blue.spymaster && s0.teams.blue.spymaster.playerId.startsWith('bot_'), 'หัวหน้าน้ำเงินเป็นบอท');
    check.assert(s0.board.filter(c => !c.revealed).every(c => c.color === null), 'ลูกทีมไม่เห็นกุญแจ');

    const deadline = Date.now() + 120000;
    let lastStep = -1;
    const clues = new Set();
    while (human.state.status === 'playing') {
        check.assert(Date.now() < deadline, 'เกมค้าง phase=' + human.state.phase);
        const s = human.state;
        if (s.clue) clues.add(`${s.clue.team}:${s.clue.word}:${s.clue.number}`);
        if (s.step !== lastStep && s.phase === 'guess' && s.currentTeam === 'red') {
            lastStep = s.step;
            if ((s.clue.guessesMade || 0) >= 1) {
                await ack(human.socket, 'codenames_endTurn', { step: s.step });
            } else {
                const card = s.board.findIndex(c => !c.revealed);
                await ack(human.socket, 'codenames_propose', { step: s.step, index: card });
                await ack(human.socket, 'codenames_reveal', { step: s.step, index: card });
            }
        }
        await delay(60);
    }
    const end = human.state;
    check.assert(end.phase === 'finished' && end.winner, 'เกมจบมีทีมชนะ ' + end.winner);
    check.assert([...clues].some(c => c.startsWith('red:')) && [...clues].some(c => c.startsWith('blue:')), 'หัวหน้าบอททั้งสองทีมใบ้เอง ' + [...clues].join(' | '));
    check.assert(end.clueLog.every(c => !/\s/.test(c.word)), 'คำใบ้เป็นคำเดียว');
    check.assert(end.clueLog.some(c => c.team === 'blue' && (c.picks || []).length > 0), 'ลูกทีมบอทเปิดการ์ดเอง');
    await delay(1200);
    assertUnranked(check, human.id, 'codenames');
});

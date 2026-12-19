/**
 * สายลับคำใบ้ + บอท: คนจริง 1 (ลูกทีมแดง) + บอท 6 (แดง: หัวหน้า + ลูกทีม 2 · น้ำเงิน: หัวหน้า + ลูกทีม 2) เล่นจนจบ
 *  - บอทลงทีมให้เองตอนเติม · หัวหน้าบอทใบ้คำเดียวที่ผ่านกติกา · ลูกทีมบอทเปิดการ์ด/จบเทิร์น · ไม่นับสถิติ
 *  - ลูกทีมบอทในทีมที่มีคนจริง ไม่รวมเสียงข้างมากเปิดการ์ดเอง: รอคนจริงเลือก แล้วโหวตตาม
 *  - รีสตาร์ตเซิร์ฟเวอร์กลางตาน้ำเงิน (บอทล้วน) แล้วเกมยังเดินจนจบ
 * รัน: node scripts/smoke-codenames-bots.js
 */
const { delay, ack, waitFor, roomWithBots, runSmoke, assertUnranked } = require('./bot-smoke-kit');

runSmoke('CODENAMES_BOTS', { CODENAMES_FINISHED_RETURN_MS: '60000' }, async ({ check, client, restart }) => {
    let human = await client(['codenamesState']);
    const guest = await client(['codenamesState']);
    await delay(300);
    // หัวห้องเลือกเป็นลูกทีมแดงก่อน แล้วค่อยเติมบอท
    const created = await ack(human.socket, 'createRoom', { playerId: human.id, name: 'cn-bots', gameMode: 'codenames', maxPlayers: 7 });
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
    for (let i = 0; i < 6; i += 1) {
        const res = await ack(human.socket, 'codenames_addBots', { roomId, count: 1 });
        check.assert(res.success && res.added === 1, 'เติมบอท ' + JSON.stringify(res));
    }
    const started = await ack(human.socket, 'startGameFromLobby', { roomId });
    check.assert(started?.success, 'เริ่มเกม 1 คน + 6 บอท (บอทลงทีมเอง) ' + JSON.stringify(started));
    await waitFor(() => { human.socket.emit('codenames_requestState', { roomId }); return human.state && human.state.status === 'playing'; }, 15000, 'เกมเริ่ม');
    const s0 = human.state;
    check.assert(s0.self.team === 'red' && s0.self.role === 'operative', 'คนจริงเป็นลูกทีมแดง');
    check.assert(s0.teams.red.spymaster && s0.teams.red.spymaster.playerId.startsWith('bot_'), 'หัวหน้าแดงเป็นบอท');
    check.assert(s0.teams.blue.spymaster && s0.teams.blue.spymaster.playerId.startsWith('bot_'), 'หัวหน้าน้ำเงินเป็นบอท');
    check.assert(s0.board.filter(c => !c.revealed).every(c => c.color === null), 'ลูกทีมไม่เห็นกุญแจ');
    check.assert(s0.teams.red.members.filter(m => m.role === 'operative' && m.playerId.startsWith('bot_')).length === 2, 'ทีมแดงมีลูกทีมบอท 2 ตัว (บอทรวมกันได้เสียงข้างมาก)');

    const deadline = Date.now() + 150000;
    let lastStep = -1;
    let restarted = false;
    let waitedChecks = 0;
    const clues = new Set();
    const revealedCount = st => st.board.filter(c => c.revealed).length;
    while (human.state.status === 'playing') {
        check.assert(Date.now() < deadline, 'เกมค้าง phase=' + human.state.phase + ' team=' + human.state.currentTeam);
        const s = human.state;
        if (s.clue) clues.add(`${s.clue.team}:${s.clue.word}:${s.clue.number}`);
        if (!restarted && s.phase === 'guess' && s.currentTeam === 'blue') {
            // deploy กลางตาที่บอทล้วนต้องทาย: บอทต้องกลับมาออนไลน์และทายต่อเอง
            restarted = true;
            human = await restart(human, roomId, ['codenamesState']);
            await waitFor(() => { human.socket.emit('codenames_requestState', { roomId }); return human.state && human.state.status; }, 10000, 'state หลังรีสตาร์ต');
            continue;
        }
        if (s.step !== lastStep && s.phase === 'guess' && s.currentTeam === 'red') {
            lastStep = s.step;
            if ((s.guessesMade || 0) >= 1) {
                await ack(human.socket, 'codenames_endTurn', { step: s.step });
            } else {
                const before = revealedCount(s);
                await delay(1000); // นานกว่า PARTY_BOT_MS หลายเท่า
                check.assert(human.state.step === s.step && revealedCount(human.state) === before && !Object.keys(human.state.votes || {}).length,
                    'ลูกทีมบอทไม่เสนอ/เปิดการ์ดเองตอนคนจริงยังไม่เลือก');
                waitedChecks += 1;
                const card = s.board.findIndex(c => !c.revealed);
                check.assert((await ack(human.socket, 'codenames_propose', { step: s.step, index: card })).success, 'คนจริงเลือกการ์ด');
                await waitFor(() => human.state.step !== s.step || human.state.status !== 'playing', 8000, 'บอทโหวตตามคนจริงจนเปิดการ์ด');
                check.assert(human.state.board[card].revealed, 'ใบที่เปิดคือใบที่คนจริงเลือก');
            }
        }
        await delay(60);
    }
    // ใบต้องห้ามอาจโดนเปิดก่อนที่ทั้งสองทีมจะได้เล่นครบ: เกมจบเร็วตามกติกา แต่ยังไม่ได้ทดสอบครบ — เล่นใหม่ทั้งเกม
    const tries = Number(process.env.CODENAMES_BOTS_TRY) || 1;
    const played = team => [...clues].some(c => c.startsWith(team + ':'));
    if ((!restarted || waitedChecks < 1 || !played('red') || !played('blue')) && human.state.phase === 'finished' && tries < 4) {
        console.log('เกมจบก่อนสองทีมได้เล่นครบ เล่นใหม่ รอบที่ ' + (tries + 1));
        const again = require('child_process').spawnSync(process.execPath, [__filename], { stdio: 'inherit', env: { ...process.env, CODENAMES_BOTS_TRY: String(tries + 1) } });
        check.assert(again.status === 0, 'รอบเล่นใหม่ต้องผ่าน');
        return;
    }
    check.assert(restarted, 'ได้ทดสอบรีสตาร์ตกลางเกม');
    check.assert(waitedChecks >= 1, 'ได้ทดสอบว่าบอทรอคนจริง');
    const end = human.state;
    check.assert(end.phase === 'finished' && end.winner, 'เกมจบมีทีมชนะ ' + end.winner);
    check.assert([...clues].some(c => c.startsWith('red:')) && [...clues].some(c => c.startsWith('blue:')), 'หัวหน้าบอททั้งสองทีมใบ้เอง ' + [...clues].join(' | '));
    check.assert(end.clueLog.every(c => !/\s/.test(c.word)), 'คำใบ้เป็นคำเดียว');
    check.assert(end.clueLog.some(c => c.team === 'blue' && (c.picks || []).length > 0), 'ลูกทีมบอทเปิดการ์ดเอง');
    await delay(1200);
    assertUnranked(check, human.id, 'codenames');
});

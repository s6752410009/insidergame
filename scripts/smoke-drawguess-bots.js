/**
 * วาดแล้วทาย + บอท: คนจริง 1 + บอท 2 เล่นครบ 2 รอบ (ทุกคนได้วาด) จนจบ
 *  - คนวาดบอทเลือกคำ ส่งเส้นจริงให้ทุกคนเห็น แล้วกดวาดเสร็จ · คนทายบอทเดาจากคลังคำที่ความยาวตรงกับช่อง
 *  - คำตอบไม่หลุดให้คนทาย · ไม่นับสถิติ
 * รัน: node scripts/smoke-drawguess-bots.js
 */
const { delay, ack, waitFor, roomWithBots, runSmoke, assertUnranked } = require('./bot-smoke-kit');

const ENV = { DRAWGUESS_DRAW_MS: '6000', DRAWGUESS_CHOOSE_MS: '600000', DRAWGUESS_REVEAL_MS: '800', DRAWGUESS_DONE_MS: '2500', DRAWGUESS_GRACE_MS: '600000' };

runSmoke('DRAWGUESS_BOTS', ENV, async ({ check, client }) => {
    const human = await client(['drawguessState']);
    const guest = await client(['drawguessState']);
    const strokes = [];
    human.socket.on('drawguess_draw', payload => strokes.push(payload));
    await delay(300);
    const roomId = await roomWithBots(check, human, guest, { mode: 'drawguess', event: 'drawguess_addBots', count: 2, settings: { maxPlayers: 3, drawguessRounds: 2 } });
    const started = await ack(human.socket, 'startGameFromLobby', { roomId });
    check.assert(started?.success, 'เริ่มเกม 1 คน + 2 บอท ' + JSON.stringify(started));
    await waitFor(() => { human.socket.emit('drawguess_requestState', { roomId }); return human.state && human.state.status === 'playing'; }, 15000, 'เกมเริ่ม');

    const deadline = Date.now() + 150000;
    let lastKey = '';
    let botDrawTurns = 0;
    let botGuessLines = 0;
    while (human.state.status === 'playing') {
        check.assert(Date.now() < deadline, 'เกมค้าง phase=' + human.state.phase);
        const s = human.state;
        const key = `${s.turnNo}:${s.phase}`;
        if (key !== lastKey) {
            lastKey = key;
            const mine = s.drawerId === human.id;
            if (s.phase === 'choose' && mine) {
                await ack(human.socket, 'drawguess_choose', { turnNo: s.turnNo, index: 0 });
            } else if (s.phase === 'draw' && mine) {
                await ack(human.socket, 'drawguess_stroke', { turnNo: s.turnNo, ops: [{ t: 's', id: 1, c: 0, w: 1, e: 0, p: [0.1, 0.1, 0.5, 0.5] }] });
                await ack(human.socket, 'drawguess_done', { turnNo: s.turnNo });
            } else if (s.phase === 'draw' && !mine) {
                if (s.drawerId && s.drawerId.startsWith('bot_')) {
                    botDrawTurns += 1;
                    check.assert(Array.isArray(s.mask) && s.mask.some(cell => cell && !cell.sp && !cell.ch), 'คนทายไม่เห็นคำเต็ม');
                }
                await ack(human.socket, 'drawguess_guess', { text: 'ไม่รู้เลย' });
            }
        }
        await delay(60);
    }
    const end = human.state;
    check.assert(end.phase === 'finished', 'เกมจบ');
    check.assert(botDrawTurns >= 2, 'บอทได้วาด 2 ตา (ครบ 2 รอบ) ได้ ' + botDrawTurns);
    check.assert(strokes.length >= 4, 'เส้นของคนวาดบอทส่งถึงคนจริง ได้ ' + strokes.length);
    check.assert(strokes.every(batch => batch.ops.every(op => op.t === 's' && op.p.length >= 4)), 'เส้นบอทถูกรูปแบบ');
    botGuessLines = (end.feed || []).filter(entry => String(entry.playerId || '').startsWith('bot_') && (entry.kind === 'guess' || entry.kind === 'correct' || entry.kind === 'chat')).length;
    check.assert(botGuessLines >= 1 || (end.standings || []).some(row => String(row.playerId).startsWith('bot_') && row.score > 0), 'บอททายเอง');
    await delay(1200);
    assertUnranked(check, human.id, 'drawguess');
});

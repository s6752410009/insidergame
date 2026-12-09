/**
 * คลื่นความคิด + บอท: คนจริง 1 + บอท 3 แข่งทีมจนจบ และ คนจริง 1 + บอท 2 (ร่วมมือ) จนจบ
 *  - ผู้ใบ้บอทใบ้คำสำเร็จรูป (ไม่มีคำบนการ์ด) · คนทายบอทหมุน/ตกลงเข็ม · ทีมโน้นทาย ⬅️/➡️ · กดพร้อมรอบถัดไป · ไม่นับสถิติ
 * รัน: node scripts/smoke-wavelength-bots.js
 */
const { delay, ack, waitFor, roomWithBots, runSmoke, assertUnranked } = require('./bot-smoke-kit');

const ENV = { WAVELENGTH_CLUE_MS: '600000', WAVELENGTH_GUESS_MS: '600000', WAVELENGTH_TEAM_GUESS_MS: '600000', WAVELENGTH_LR_MS: '600000', WAVELENGTH_REVEAL_MS: '600000' };

async function play(check, human, guest, { mode, bots, label }) {
    human.state = null;
    const roomId = await roomWithBots(check, human, guest, { mode: 'wavelength', event: 'wavelength_addBots', count: bots, settings: { maxPlayers: bots + 1, wavelengthMode: mode } });
    const started = await ack(human.socket, 'startGameFromLobby', { roomId });
    check.assert(started?.success, `เริ่ม (${label}) ` + JSON.stringify(started));
    await waitFor(() => { human.socket.emit('wavelength_requestState', { roomId }); return human.state && human.state.status === 'playing'; }, 15000, 'เกมเริ่ม');
    check.assert(human.state.variant === mode, `โหมด ${mode} ได้ ${human.state.variant}`);
    const deadline = Date.now() + 150000;
    let lastStep = -1;
    const botClues = [];
    while (human.state.status === 'playing') {
        check.assert(Date.now() < deadline, `เกมค้าง (${label}) phase=` + human.state.phase);
        const s = human.state;
        const me = s.players.find(p => p.isSelf);
        const ctx = { round: s.round, phase: s.phase };
        if (s.step !== lastStep) {
            lastStep = s.step;
            if (s.phase === 'clue' && s.giverId === me.playerId) {
                if (!s.card) await ack(human.socket, 'wavelength_pickCard', { ...ctx, index: 0 });
                await ack(human.socket, 'wavelength_clue', { ...ctx, text: 'ลองดูนะ' });
            } else if (s.phase === 'guess' && me.isGuesser && !me.locked) {
                await ack(human.socket, 'wavelength_lock', { ...ctx, value: 50 });
            } else if (s.phase === 'leftright' && me.isOpponent && !me.vote) {
                await ack(human.socket, 'wavelength_vote', { ...ctx, side: 'left' });
            } else if (s.phase === 'reveal') {
                if (s.lastRound && s.lastRound.giverId && s.lastRound.giverId.startsWith('bot_') && s.lastRound.clue) botClues.push(s.lastRound.clue);
                await delay(80);
                await ack(human.socket, 'wavelength_next', ctx);
            }
        }
        await delay(50);
    }
    check.assert(human.state.phase === 'finished', `จบเกม (${label})`);
    check.assert(botClues.length >= 1, `ผู้ใบ้บอทใบ้เอง (${label}) ได้ ${botClues.length}`);
    check.assert(botClues.every(c => !/[0-9๐-๙]/.test(c)), 'คำใบ้บอทไม่มีตัวเลข');
    await ack(human.socket, 'leaveRoom', { roomId, playerId: human.id });
    await delay(300);
}

runSmoke('WAVELENGTH_BOTS', ENV, async ({ check, client }) => {
    const human = await client(['wavelengthState']);
    const guest = await client(['wavelengthState']);
    await delay(300);
    await play(check, human, guest, { mode: 'teams', bots: 3, label: 'แข่งทีม 1+3' });
    await play(check, human, null, { mode: 'coop', bots: 2, label: 'ร่วมมือ 1+2' });
    await delay(1200);
    assertUnranked(check, human.id, 'wavelength');
});

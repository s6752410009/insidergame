/**
 * ใครน่าจะ… + บอท: คนจริง 1 + บอท 2 เล่นหลายรอบผ่าน socket จริง
 *  - คนที่ไม่ใช่หัวห้องเพิ่มบอทไม่ได้ · บอทโหวตลับเอง (ไม่โหวตตัวเอง) · ไม่กดรอบถัดไปแทนคน · จบเกมได้ ไม่ค้าง
 * รัน: node scripts/smoke-party-bots.js
 */
const { delay, ack, waitFor, roomWithBots, runSmoke } = require('./bot-smoke-kit');

runSmoke('PARTY_BOTS', {}, async ({ check, client }) => {
    const human = await client(['partyState']);
    const guest = await client(['partyState']);
    await delay(300);
    const roomId = await roomWithBots(check, human, guest, { mode: 'party', event: 'party_addBots', count: 2 });
    const started = await ack(human.socket, 'startGameFromLobby', { roomId });
    check.assert(started?.success, 'เริ่มวง 1 คน + 2 บอท ' + JSON.stringify(started));
    const req = () => human.socket.emit('party_requestState', { roomId });
    await waitFor(() => { req(); return human.state && human.state.status === 'playing'; }, 15000, 'วงเริ่ม');

    for (const kind of ['mostlikely', 'never']) {
        if (human.state.kind !== kind) {
            check.assert((await ack(human.socket, 'party_configure', { kind })).success, 'เปลี่ยนแบบเกมเป็น ' + kind);
            if (human.state.phase === 'question') {
                const other = human.state.players.find(p => !p.isSelf);
                await ack(human.socket, 'party_vote', { step: human.state.step, value: kind === 'never' ? 'no' : other.playerId });
                await waitFor(() => human.state.phase === 'reveal', 8000, 'เปิดผลรอบก่อนเปลี่ยนแบบ');
            }
            check.assert((await ack(human.socket, 'party_next', { step: human.state.step })).success, 'รอบถัดไป');
        }
        await waitFor(() => human.state.phase === 'question' && human.state.question?.kind === kind, 8000, 'รอบคำถาม ' + kind);
        await waitFor(() => human.state.players.filter(p => !p.isSelf && p.voted).length === 2, 8000, 'บอทโหวตครบ (' + kind + ')');
        check.assert(human.state.phase === 'question', 'ยังรอคนจริงโหวต');
        const target = human.state.players.find(p => !p.isSelf);
        const value = kind === 'never' ? 'yes' : target.playerId;
        check.assert((await ack(human.socket, 'party_vote', { step: human.state.step, value })).success, 'คนจริงโหวต');
        await waitFor(() => human.state.phase === 'reveal', 5000, 'เปิดผลหลังโหวตครบ');
        check.assert(human.state.result.voters === 3, 'นับ 3 เสียง ได้ ' + human.state.result.voters);
        if (kind === 'mostlikely') {
            const total = Object.values(human.state.result.counts).reduce((a, b) => a + b, 0);
            check.assert(total === 3, 'ใครน่าจะ: นับ 3 โหวต');
        }
        await delay(600);
        check.assert(human.state.phase === 'reveal', 'บอทไม่กดรอบถัดไปแทนคน');
    }
    check.assert((await ack(human.socket, 'party_end', {})).success, 'หัวห้องจบเกม');
    await waitFor(() => human.state.phase === 'finished', 5000, 'จบวง');
});

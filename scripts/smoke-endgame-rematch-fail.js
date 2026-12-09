/**
 * "เล่นอีก" ที่ไม่สำเร็จต้องไม่ทำให้วงค้างหน้าจบ (review-5 I-1)
 *  A. คนไม่พอตั้งแต่กด → ตอบ error · ตัวนับกลับห้องเดิมยังเดิน → ทั้งวงได้ redirectToLobby
 *  B. คนหลุดช่วงนับถอยหลัง 3 วิ → gameStartCancelled + returnToLobby ใหม่ (endsAt ใหม่) → กลับห้องเอง
 * รัน: node scripts/smoke-endgame-rematch-fail.js
 */
const { delay, ack, waitFor, runSmoke } = require('./bot-smoke-kit');

async function finishedParty(check, client, label) {
    const host = await client(['partyState']);
    const guest = await client(['partyState']);
    const extra = await client(['partyState']);
    await delay(200);
    const created = await ack(host.socket, 'createRoom', { playerId: host.id, name: 'fail-' + label, gameMode: 'party', maxPlayers: 6 });
    check.assert(created?.success, label + ': สร้างห้อง');
    const roomId = created.roomId;
    host.socket.emit('setRoom', { roomId, playerId: host.id });
    for (const c of [guest, extra]) {
        check.assert((await ack(c.socket, 'joinRoom', { roomId, playerId: c.id }))?.success, label + ': เข้าห้อง');
        c.socket.emit('setRoom', { roomId, playerId: c.id });
    }
    await delay(300);
    check.assert((await ack(host.socket, 'startGameFromLobby', { roomId }))?.success, label + ': เริ่มวง');
    const req = () => host.socket.emit('party_requestState', { roomId });
    await waitFor(() => { req(); return host.state && host.state.status === 'playing'; }, 15000, label + ' playing');
    check.assert((await ack(host.socket, 'party_end', {})).success, label + ': จบวง');
    await waitFor(() => { req(); return host.state && host.state.phase === 'finished'; }, 8000, label + ' finished');
    await waitFor(() => !!host.events.returnToLobby, 3000, label + ' returnToLobby');
    return { host, guest, extra, roomId, req };
}

runSmoke('ENDGAME_REMATCH_FAIL', { FINISHED_RETURN_MS: '6000' }, async ({ check, client }) => {
    // A: กดตอนคนไม่พอ
    {
        const { host, guest, extra, roomId } = await finishedParty(check, client, 'A');
        const firstEnds = host.events.returnToLobby.endsAt;
        guest.socket.disconnect();
        await delay(500);
        host.events.redirectToLobby = null;
        const res = await ack(host.socket, 'endgame_rematch', { roomId });
        check.assert(res && res.success === false && /อย่างน้อย/.test(res.error || ''), 'A: คนไม่พอ = ตอบ error ' + JSON.stringify(res));
        await waitFor(() => !!host.events.redirectToLobby && !!extra.events.redirectToLobby, Math.max(2000, firstEnds - Date.now() + 3000), 'A: ตัวนับเดิมยังพากลับห้อง');
        check.assert(true, 'A: กลับห้องเองตามเวลาเดิม');
        host.socket.disconnect(); extra.socket.disconnect();
    }
    // B: คนหลุดช่วงนับถอยหลัง
    {
        const { host, guest, extra, roomId, req } = await finishedParty(check, client, 'B');
        const firstEnds = host.events.returnToLobby.endsAt;
        host.events.gameStartCancelled = null;
        host.events.redirectToLobby = null;
        const res = await ack(host.socket, 'endgame_rematch', { roomId });
        check.assert(res && res.success, 'B: เริ่มนับถอยหลัง ' + JSON.stringify(res));
        guest.socket.disconnect();
        await waitFor(() => !!host.events.gameStartCancelled, 6000, 'B: gameStartCancelled');
        check.assert(/ไม่ครบ/.test(host.events.gameStartCancelled.error || ''), 'B: แจ้งเหตุที่ยกเลิก');
        await waitFor(() => host.events.returnToLobby && host.events.returnToLobby.endsAt > firstEnds, 3000, 'B: returnToLobby ใหม่');
        req(); await delay(300);
        check.assert(host.state.phase === 'finished' && host.state.returnLobbyEndsAt > Date.now(), 'B: ยังเป็นหน้าจบ + มีเวลากลับห้องใหม่');
        await waitFor(() => !!host.events.redirectToLobby && !!extra.events.redirectToLobby, 10000, 'B: กลับห้องเองหลังยกเลิก');
        check.assert(true, 'B: ทั้งวงกลับห้อง');
    }
});

/**
 * จบเกม "เล่นอีก" / "กลับห้อง" ชุดเดียวกันทุกโหมด (endgame_rematch / endgame_backToRoom · games/endgame.js)
 *  - คนที่ไม่ใช่หัวห้องกดเล่นอีกไม่ได้ · เกมยังไม่จบกดไม่ได้ · เล่นอีกแล้วคนเดิม + บอทเดิมครบ
 *  - กลับห้อง: คนอื่น = กลับคนเดียว (self) · หัวห้อง = พาทั้งวง (redirectToLobby)
 * รัน: node scripts/smoke-endgame-rematch.js
 */
const endgame = require('../games/endgame');
const { delay, ack, waitFor, runSmoke, readStats } = require('./bot-smoke-kit');

function unitChecks(check) {
    const over = { gameState: { phase: 'finished' } };
    const playing = { gameState: { status: 'playing', phase: 'question' } };
    check.assert(endgame.isGameOver(over) === true, 'phase finished = จบแล้ว');
    check.assert(endgame.isGameOver(playing, () => false) === false, 'กำลังเล่น = ยังไม่จบ');
    check.assert(endgame.isGameOver({ gameState: { status: 'end' } }, room => room.gameState.status === 'end'), 'Insider status end = จบแล้ว');
    check.assert(endgame.rematchBlockReason(over, { isHost: false, gameOver: true }) !== null, 'ไม่ใช่หัวห้อง = เล่นอีกไม่ได้');
    check.assert(endgame.rematchBlockReason(over, { isHost: true, gameOver: false }) === 'เกมยังไม่จบ', 'ยังไม่จบ = เล่นอีกไม่ได้');
    check.assert(endgame.rematchBlockReason(over, { isHost: true, gameOver: true, starting: true }) !== null, 'กำลังเริ่ม = กดซ้ำไม่ได้');
    check.assert(endgame.rematchBlockReason(over, { isHost: true, gameOver: true }) === null, 'หัวห้อง + จบแล้ว = เล่นอีกได้');
    check.assert(endgame.backAction(over, { canReturnAll: false, gameOver: true }).action === 'self', 'คนอื่นกลับคนเดียว');
    check.assert(endgame.backAction(over, { canReturnAll: true, gameOver: true }).action === 'all', 'หัวห้องพาทั้งวง');
    check.assert(!!endgame.backAction(playing, { canReturnAll: true, gameOver: false }).error, 'กลางเกมใช้กลับห้องไม่ได้');
    const betweenRounds = { gameState: { phase: 'finished', status: 'spyfall_finished', match: { over: false } } };
    check.assert(endgame.isGameOver(betweenRounds, () => true, { isMatchOver: r => !!r.gameState.match.over }) === false, 'จบรอบแต่แมตช์ยังไม่จบ (สายลับระหว่างรอบ) ≠ จบเกม');
    betweenRounds.gameState.match.over = true;
    check.assert(endgame.isGameOver(betweenRounds, () => true, { isMatchOver: r => !!r.gameState.match.over }) === true, 'แมตช์จบแล้ว = จบเกม');
    check.assert(endgame.isGameOver(over, null, { isMatchOver: () => null }) === true, 'โหมดไม่มีแมตช์หลายรอบ ไม่กระทบ');
}

// สถานะหน้าจบ (โพเดียม) ของ Insider / Coup — ข้อมูลที่บอร์ดใช้วาด
function endScreenChecks(check) {
    const coup = require('../games/coupEngine');
    const state = { winner: { playerId: 'c' }, players: [
        { playerId: 'a', alive: false, outAt: 100 },
        { playerId: 'b', alive: false, outAt: 300 },
        { playerId: 'c', alive: true },
        { playerId: 'd', alive: false, outAt: 200 }
    ] };
    const place = coup.placements(state);
    check.assert(place.c === 1 && place.b === 2 && place.d === 3 && place.a === 4, 'Coup อันดับ: ชนะ=1 แล้วตกทีหลัง=อันดับดีกว่า ' + JSON.stringify(place));

    const insider = require('../games/insiderEngine');
    const row = insider.rosterRow({ playerId: 'p1', name: 'A', role: 'x', avatar: '🦊', avatarImage: '/img/a.png' });
    check.assert(row.playerId === 'p1' && row.role === 'x' && row.avatar === '🦊' && row.avatarImage === '/img/a.png', 'Insider เฉลยบท: มีไอดี บท หน้าตา');
    const botRow = insider.rosterRow({ playerId: 'bot_1', name: 'B', role: 'y', avatarImage: '/img/b.png' });
    check.assert(!botRow.avatarImage && botRow.avatar === '👤', 'Insider เฉลยบท: บอทไม่ส่งรูป');
}

async function joinRoom(check, host, guest, mode, extra = {}) {
    const created = await ack(host.socket, 'createRoom', { playerId: host.id, name: mode + '-endgame', gameMode: mode, maxPlayers: 6, ...extra });
    check.assert(created?.success, 'สร้างห้อง ' + mode + ' ' + JSON.stringify(created));
    const roomId = created.roomId;
    host.socket.emit('setRoom', { roomId, playerId: host.id });
    check.assert((await ack(guest.socket, 'joinRoom', { roomId, playerId: guest.id }))?.success, 'guest เข้าห้อง');
    guest.socket.emit('setRoom', { roomId, playerId: guest.id });
    await delay(300);
    return roomId;
}

async function partyFlow(check, client) {
    const host = await client(['partyState']);
    const guest = await client(['partyState']);
    await delay(200);
    const roomId = await joinRoom(check, host, guest, 'party');
    const bot = await ack(host.socket, 'party_addBots', { roomId, count: 1 });
    check.assert(bot.success && bot.added === 1, 'เติมบอท 1 ตัว ' + JSON.stringify(bot));

    const early = await ack(host.socket, 'endgame_rematch', { roomId });
    check.assert(early.success === false, 'ยังไม่เริ่ม/ไม่จบ = เล่นอีกไม่ได้');
    check.assert((await ack(host.socket, 'startGameFromLobby', { roomId }))?.success, 'เริ่มวง');
    const req = c => c.socket.emit('party_requestState', { roomId });
    await waitFor(() => { req(host); return host.state && host.state.status === 'playing'; }, 15000, 'วงเริ่ม');
    const ids = host.state.players.map(p => p.playerId).sort();
    check.assert(ids.length === 3 && ids.some(id => id.startsWith('bot_')), 'วงแรก: คน 2 + บอท 1');

    const mid = await ack(host.socket, 'endgame_rematch', { roomId });
    check.assert(mid.success === false && /ยังไม่จบ/.test(mid.error), 'กลางเกม = เล่นอีกไม่ได้ ' + JSON.stringify(mid));
    const midBack = await ack(guest.socket, 'endgame_backToRoom', { roomId });
    check.assert(midBack.success === false, 'กลางเกม = กลับห้องผ่านปุ่มจบเกมไม่ได้');

    check.assert((await ack(host.socket, 'party_end', {})).success, 'หัวห้องจบวง');
    await waitFor(() => { req(host); return host.state && host.state.phase === 'finished'; }, 8000, 'จบวง');

    const guestAgain = await ack(guest.socket, 'endgame_rematch', { roomId });
    check.assert(guestAgain.success === false, 'คนที่ไม่ใช่หัวห้องกดเล่นอีกไม่ได้');
    const guestBack = await ack(guest.socket, 'endgame_backToRoom', { roomId });
    check.assert(guestBack.success && guestBack.self === true, 'คนอื่นกด "กลับห้อง" = กลับคนเดียว ' + JSON.stringify(guestBack));

    const again = await ack(host.socket, 'endgame_rematch', { roomId });
    check.assert(again.success && again.rematch, 'หัวห้องกดเล่นอีก ' + JSON.stringify(again));
    const double = await ack(host.socket, 'endgame_rematch', { roomId });
    check.assert(double.success === false, 'กดเล่นอีกซ้ำระหว่างนับถอยหลังไม่ได้');
    await waitFor(() => { req(host); return host.state && host.state.status === 'playing' && host.state.round <= 1; }, 15000, 'วงใหม่เริ่ม');
    const ids2 = host.state.players.map(p => p.playerId).sort();
    check.assert(JSON.stringify(ids2) === JSON.stringify(ids), 'เล่นอีก: คนเดิม + บอทเดิมครบ');

    check.assert((await ack(host.socket, 'party_end', {})).success, 'จบวงรอบสอง');
    await waitFor(() => { req(host); return host.state && host.state.phase === 'finished'; }, 8000, 'จบวงรอบสอง');
    guest.events.redirectToLobby = null;
    const unconfirmed = await ack(host.socket, 'endgame_backToRoom', { roomId });
    check.assert(unconfirmed.success === false && unconfirmed.needConfirm === true, 'หัวห้องกดครั้งแรก = ขอยืนยันก่อน ' + JSON.stringify(unconfirmed));
    await delay(300);
    check.assert(!guest.events.redirectToLobby, 'ยังไม่ยืนยัน = ไม่มีใครถูกพากลับ');
    const hostBack = await ack(host.socket, 'endgame_backToRoom', { roomId, confirm: true });
    check.assert(hostBack.success && hostBack.all, 'หัวห้องยืนยัน = พาทั้งวง ' + JSON.stringify(hostBack));
    await waitFor(() => !!guest.events.redirectToLobby, 5000, 'ทั้งวงได้ redirectToLobby');
    return roomId;
}

// วงคนล้วน 3 คน: จบวงแล้วมีโพเดียม (standings) + ลงประวัติทุกคนแบบไม่นับอันดับ
async function partyStatsFlow(check, client) {
    const host = await client(['partyState']);
    const g1 = await client(['partyState']);
    const g2 = await client(['partyState']);
    await delay(200);
    const roomId = await joinRoom(check, host, g1, 'party');
    check.assert((await ack(g2.socket, 'joinRoom', { roomId, playerId: g2.id }))?.success, 'คนที่สามเข้าห้อง');
    g2.socket.emit('setRoom', { roomId, playerId: g2.id });
    await delay(300);
    check.assert((await ack(host.socket, 'startGameFromLobby', { roomId }))?.success, 'เริ่มวงคนล้วน');
    const req = c => c.socket.emit('party_requestState', { roomId });
    await waitFor(() => { req(host); return host.state && host.state.phase === 'question'; }, 15000, 'ข้อแรก');
    const humans = [host, g1, g2];
    const st = host.state;
    for (const c of humans) {
        const other = humans.find(x => x !== c);
        const value = st.question && st.question.kind === 'mostlikely' ? (c === host ? g1.id : host.id) : 'yes';
        const res = await ack(c.socket, 'party_vote', { value, step: st.step });
        check.assert(res && res.success !== false, 'โหวต ' + JSON.stringify(res) + ' ' + !!other);
    }
    await waitFor(() => { req(host); return host.state && host.state.revealedRounds === 1; }, 8000, 'เปิดผลข้อแรก');
    check.assert((await ack(host.socket, 'party_end', {})).success, 'จบวงคนล้วน');
    await waitFor(() => { req(host); return host.state && host.state.phase === 'finished'; }, 8000, 'จบวงคนล้วน');
    const standings = host.state.standings || [];
    check.assert(standings.length === 3 && standings[0].rank === 1 && /ตัวตึง/.test(standings[0].title || ''), 'โพเดียมวง: อันดับ + ฉายา ' + JSON.stringify(standings));
    await waitFor(() => humans.every(c => {
        const row = readStats().find(r => r.playerId === c.id);
        return row && (row.gameHistory || []).some(h => h.mode === 'party');
    }), 15000, 'ทุกคนมีประวัติวง');
    for (const c of humans) {
        const row = readStats().find(r => r.playerId === c.id);
        const hist = row.gameHistory.filter(h => h.mode === 'party');
        check.assert(hist.length === 1 && hist[0].unranked === true && hist[0].resultId, 'ประวัติวง 1 แถว ไม่นับอันดับ มี resultId');
        check.assert(!(row.totalGames > 0) && !(row.wins > 0), 'วงไม่แตะชนะ/แพ้รวม');
    }
}

runSmoke('ENDGAME_REMATCH', {}, async ({ check, client }) => {
    unitChecks(check);
    endScreenChecks(check);
    const botParty = await partyFlow(check, client);
    check.assert(!!botParty, 'วงมีบอทจบแล้ว');
    await partyStatsFlow(check, client);
    // วงที่มีบอท (partyFlow) ต้องไม่ลงประวัติใคร — เหลือแค่ 3 คนจากวงคนล้วน
    const partyRows = readStats().filter(r => (r.gameHistory || []).some(h => h.mode === 'party'));
    check.assert(partyRows.length === 3, 'วงมีบอทไม่บันทึกประวัติ: ' + partyRows.length);
});

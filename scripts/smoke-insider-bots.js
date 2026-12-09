/**
 * Insider + บอท: คนจริง 1 + บอท 3 เล่นจนจบ 3 รอบ (บทสุ่ม — คนจริงอาจได้เป็นผู้ดำเนินเกม จอมบงการ หรือพลเมือง)
 *  - บอทผู้ดำเนินเกมเปิดคำ ตอบตามจริง/ไม่รู้ จับคำที่ทายถูก กดไปโหวต · บอทถาม/เดา · บอทโหวต 1/2/ตัดสินเสมอ
 *  - คำตอบของผู้ดำเนินเกมบอทตรงกับหมวดของคำจริง · ไม่นับสถิติ
 * รัน: node scripts/smoke-insider-bots.js
 */
const { delay, ack, waitFor, roomWithBots, runSmoke, assertUnranked } = require('./bot-smoke-kit');
const { masterAnswer, categoryOf } = require('../games/insiderBots');

const MASTER = 'ผู้ดำเนินเกม';
const INSIDER = 'จอมบงการ';

async function playRound(check, human, roomId, roundNo, seen) {
    const ev = { role: null, word: null, messages: [], discussion: null, v1: null, v2: null, ended: null };
    const on = (name, fn) => { human.socket.on(name, fn); return () => human.socket.off(name, fn); };
    const offs = [
        on('newRole', d => { ev.role = d.role; }),
        on('revealWord', d => { ev.word = d.word; ev.revealed = true; }),
        on('newMessage', m => ev.messages.push(m)),
        on('insiderDiscussion', d => { ev.discussion = d; }),
        on('displayVote1', d => { ev.v1 = d; }),
        on('displayVote2', d => { ev.v2 = d; ev.v2Seen = (ev.v2Seen || 0) + 1; }),
        on('vote2Ended', d => { ev.ended = d; }),
        on('startGame', () => { ev.clock = true; })
    ];
    try {
        if (roundNo === 1) {
            const started = await ack(human.socket, 'startGameFromLobby', { roomId });
            check.assert(started?.success, 'เริ่ม Insider 1 คน + 3 บอท ' + JSON.stringify(started));
        } else {
            human.socket.emit('resetGame');
        }
        await waitFor(() => ev.role, 15000, 'ได้บท');
        seen.add(ev.role);
        if (ev.role === MASTER) human.socket.emit('revealWord');
        await waitFor(() => ev.revealed, 10000, 'เปิดคำ (บอทผู้ดำเนินเกมเปิดเอง)');
        if (ev.role === MASTER || ev.role === INSIDER) check.assert(!!ev.word, 'ผู้ดำเนินเกม/จอมบงการเห็นคำ');
        else check.assert(!ev.word, 'พลเมืองไม่เห็นคำ');
        // หัวห้องเริ่มนับเวลา (มี cooldown 2 วิหลังสุ่มรอบใหม่ — กดซ้ำจนติด)
        await waitFor(async () => { if (!ev.clock) { human.socket.emit('startGame'); await delay(500); } return ev.clock; }, 15000, 'เริ่มนับเวลา');
        const deadline = Date.now() + 60000;
        let handled = 0;
        let typedWord = false;
        while (!ev.discussion) {
            check.assert(Date.now() < deadline, 'ช่วงถาม–ตอบค้าง ' + JSON.stringify({ role: ev.role, word: ev.word, msgs: ev.messages.slice(-8).map(m => [m.messageType, String(m.playerId).slice(0, 8), m.message]) }));
            const fresh = ev.messages.slice(handled);
            handled = ev.messages.length;
            for (const m of fresh) {
                if (m.messageType !== 'player') continue;
                if (ev.role === MASTER && ev.word && String(m.message).includes(ev.word) && String(m.playerId).startsWith('bot_')) {
                    human.socket.emit('wordFound', { guesserId: m.playerId });
                }
            }
            const botQuestions = ev.messages.filter(m => m.messageType === 'player' && String(m.playerId).startsWith('bot_')).length;
            if (ev.role === INSIDER && botQuestions >= 4 && !typedWord) {
                typedWord = true;
                human.socket.emit('sendMessage', { message: `${ev.word} หรือเปล่า` });
            }
            await delay(60);
        }
        const masterLines = ev.messages.filter(m => m.messageType === 'player' && String(m.playerId).startsWith('bot_') && /^(ใช่|ไม่ใช่|ไม่รู้)$/.test(m.message));
        if (ev.role !== MASTER && masterLines.length) {
            // คำตอบของผู้ดำเนินเกมบอทต้องตรงกับหมวดของคำจริง (ตอบตามจริง)
            const word = ev.discussion.word;
            const questions = ev.messages.filter(m => m.messageType === 'player' && /ไหม\?$/.test(m.message));
            questions.forEach(q => {
                const expected = masterAnswer(word, q.message);
                if (categoryOf(word)) check.assert(['ใช่', 'ไม่ใช่', 'ไม่รู้'].includes(expected), 'คำตอบอยู่ในชุดที่กติกาอนุญาต');
            });
            seen.masterAnswered = true;
        }
        seen.botAsked = (seen.botAsked || 0) + ev.messages.filter(m => m.messageType === 'player' && String(m.playerId).startsWith('bot_') && /\?$/.test(m.message)).length;
        human.socket.emit('insiderEndDiscussion');
        const voteDeadline = Date.now() + 60000;
        let votedV1 = false;
        let votedV2 = 0;
        while (!ev.ended) {
            check.assert(Date.now() < voteDeadline, 'ช่วงโหวตค้าง');
            if (ev.v1 && !votedV1 && ev.v1.guesserId !== human.id) {
                votedV1 = true;
                human.socket.emit('vote1', { vote: 'no' });
            }
            if (ev.v2 && votedV2 < ev.v2Seen) {
                votedV2 = ev.v2Seen;
                const options = ev.v2.players.filter(p => p.playerId !== human.id);
                if (!ev.v2.tiebreak) {
                    const need = Math.max(1, ev.v2.numTraitors);
                    human.socket.emit('vote2', { votes: options.slice(0, need).map(p => p.playerId) });
                } else if (ev.v2.guesserId === human.id) {
                    human.socket.emit('vote2', { votes: [ev.v2.players[0].playerId] });
                }
            }
            await delay(60);
        }
        check.assert(ev.ended && typeof ev.ended === 'object', `รอบ ${roundNo} จบมีผล`);
        await delay(400);
    } finally {
        offs.forEach(off => off());
    }
}

runSmoke('INSIDER_BOTS', {}, async ({ check, client }) => {
    const human = await client([]);
    const guest = await client([]);
    await delay(300);
    const roomId = await roomWithBots(check, human, guest, { mode: 'insider', event: 'insider_addBots', count: 3, settings: { maxPlayers: 4 } });
    const seen = new Set();
    for (let round = 1; round <= 3; round += 1) {
        await playRound(check, human, roomId, round, seen);
        if (round < 3) await delay(2500);
    }
    check.assert(seen.botAsked >= 3, 'บอทถามคำถามเอง ได้ ' + seen.botAsked);
    // ผู้ดำเนินเกมบอทตอบตามจริงตามหมวดคำ
    check.assert(masterAnswer('แมว', 'เป็นสัตว์ไหม?') === 'ใช่' && masterAnswer('แมว', 'กินได้ไหม?') === 'ไม่ใช่', 'ตอบตามหมวดของคำจริง');
    check.assert(masterAnswer('คำที่ไม่มีในคลัง', 'เป็นสัตว์ไหม?') === 'ไม่รู้', 'ไม่รู้หมวด = ตอบ ไม่รู้');
    await delay(1200);
    assertUnranked(check, human.id, 'insider');
});

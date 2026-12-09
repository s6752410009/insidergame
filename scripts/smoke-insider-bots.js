/**
 * Insider + บอท: คนจริง 1 + บอท 3 เล่นจนจบ 3 รอบ (บทสุ่ม — คนจริงอาจได้เป็นผู้ดำเนินเกม จอมบงการ หรือพลเมือง)
 *  - บอทผู้ดำเนินเกมเปิดคำ ตอบตามจริง/ไม่แน่ใจ จับคำที่ทายถูกตรงตัว กดไปโหวต · บอทถาม/เดา · บอทโหวต 1/2/ตัดสินเสมอ
 *  - คำตอบของผู้ดำเนินเกมบอทตรงกับข้อเท็จจริงของหมวดคำ · บอทไม่ถามคำถามซ้ำในรอบ · ไม่นับสถิติ
 *  - รีสตาร์ตเซิร์ฟเวอร์กลางช่วงถาม–ตอบ (รอบที่คนจริงไม่ได้เป็นผู้ดำเนินเกม) แล้วรอบนั้นยังจบได้
 * รัน: node scripts/smoke-insider-bots.js
 */
const { delay, ack, waitFor, roomWithBots, runSmoke, assertUnranked } = require('./bot-smoke-kit');
const { masterAnswer, isExactGuess, CATEGORY_QUESTIONS } = require('../games/insiderBots');
const BANK = new Set(CATEGORY_QUESTIONS.map(e => e.q + '?'));

const MASTER = 'ผู้ดำเนินเกม';
const INSIDER = 'จอมบงการ';

async function playRound(check, box, roomId, roundNo, seen, restart) {
    let human = box.human;
    const ev = { role: null, word: null, messages: [], discussion: null, v1: null, v2: null, ended: null };
    const handlers = {
        newRole: d => { ev.role = d.role; },
        revealWord: d => { ev.word = d.word; ev.revealed = true; },
        newMessage: m => ev.messages.push(m),
        insiderDiscussion: d => { ev.discussion = d; },
        displayVote1: d => { ev.v1 = d; },
        displayVote2: d => { ev.v2 = d; ev.v2Seen = (ev.v2Seen || 0) + 1; },
        vote2Ended: d => { ev.ended = d; },
        startGame: () => { ev.clock = true; }
    };
    const bind = () => { Object.entries(handlers).forEach(([name, fn]) => human.socket.on(name, fn)); return () => Object.entries(handlers).forEach(([name, fn]) => human.socket.off(name, fn)); };
    let offs = [bind()];
    try {
        if (roundNo === 1) {
            const started = await ack(human.socket, 'startGameFromLobby', { roomId });
            check.assert(started?.success, 'เริ่ม Insider 1 คน + 3 บอท ' + JSON.stringify(started));
        } else {
            // ปุ่ม "เล่นอีก" ของหน้าจบ (ชุดเดียวกับทุกโหมด) — คนเดิม + บอทเดิม สุ่มบทใหม่บนหน้าเดิม
            const again = await ack(human.socket, 'endgame_rematch', { roomId });
            check.assert(again?.success, `รอบ ${roundNo}: หัวห้องกดเล่นอีก ` + JSON.stringify(again));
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
        const answered = new Set();
        while (!ev.discussion) {
            check.assert(Date.now() < deadline, 'ช่วงถาม–ตอบค้าง ' + JSON.stringify({ role: ev.role, word: ev.word, typedWord, restarted: !!seen.restarted, mine: ev.messages.filter(m => m.playerId === human.id).map(m => m.message), msgs: ev.messages.slice(-8).map(m => [m.messageType, String(m.playerId).slice(0, 8), m.message]) }));
            if (restart && !seen.restarted && ev.role !== MASTER && ev.messages.some(m => m.messageType === 'player' && String(m.playerId).startsWith('bot_'))) {
                // deploy กลางช่วงถาม–ตอบ: บอท (รวมผู้ดำเนินเกมบอท) ต้องกลับมาถาม/ตอบต่อเอง
                seen.restarted = true;
                offs.forEach(off => off());
                human = box.human = await restart(human, roomId, []);
                offs = [bind()];
                continue;
            }
            const fresh = ev.messages.slice(handled);
            handled = ev.messages.length;
            for (const m of fresh) {
                if (m.messageType !== 'player' || !String(m.playerId).startsWith('bot_')) continue;
                if (ev.role === MASTER && ev.word && isExactGuess(m.message, ev.word)) {
                    human.socket.emit('wordFound', { guesserId: m.playerId });
                } else if (ev.role === MASTER && /\?$/.test(m.message) && !answered.has(m)) {
                    // คนจริงเป็นผู้ดำเนินเกม: ตอบ "ใช่" ให้บอทมีเบาะแส (จอมบงการบอทเดาหลังเห็น "ใช่")
                    answered.add(m);
                    human.socket.emit('sendMessage', { message: 'ใช่' });
                }
            }
            const botQuestions = ev.messages.filter(m => m.messageType === 'player' && String(m.playerId).startsWith('bot_')).length;
            if (ev.role === INSIDER && botQuestions >= 4 && !typedWord) {
                typedWord = true;
                human.socket.emit('sendMessage', { message: `${ev.word} หรือเปล่า` });
            }
            await delay(60);
        }
        const word = ev.discussion.word;
        const players = ev.messages.filter(m => m.messageType === 'player');
        const botBank = players.filter(m => String(m.playerId).startsWith('bot_') && BANK.has(m.message)).map(m => m.message);
        check.assert(new Set(botBank).size === botBank.length, `รอบ ${roundNo}: บอทไม่ถามคำถามซ้ำ ` + botBank.join(' | '));
        if (ev.role !== MASTER) {
            // คำตอบของผู้ดำเนินเกมบอท = ข้อเท็จจริงของหมวดคำ (คำถามในคลังที่ถามก่อนหน้า)
            const masterReplies = players.filter(m => String(m.playerId).startsWith('bot_') && /^(ใช่|ไม่ใช่|ไม่แน่ใจ)$/.test(m.message));
            masterReplies.forEach(reply => {
                const index = players.indexOf(reply);
                const question = players.slice(0, index).reverse().find(m => m.playerId !== reply.playerId && /\?$/.test(m.message));
                if (question && BANK.has(question.message)) {
                    check.assert(masterAnswer(word, question.message) === reply.message, `ตอบตามจริง: ${word} / ${question.message} → ${reply.message}`);
                }
            });
            const found = players.find(m => m.message === 'ใช่! ถูกต้อง 🎯');
            if (found) {
                const index = players.indexOf(found);
                check.assert(players.slice(0, index).some(m => isExactGuess(m.message, word)), 'ยืนยันทายถูกเฉพาะเมื่อมีคนทายตรงตัว');
            }
            if (masterReplies.length) seen.masterAnswered = true;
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

runSmoke('INSIDER_BOTS', {}, async ({ check, client, restart }) => {
    const box = { human: await client([]) };
    const guest = await client([]);
    await delay(300);
    const roomId = await roomWithBots(check, box.human, guest, { mode: 'insider', event: 'insider_addBots', count: 3, settings: { maxPlayers: 4 } });
    const seen = new Set();
    for (let round = 1; round <= 4; round += 1) {
        await playRound(check, box, roomId, round, seen, restart);
        if (round >= 3 && seen.restarted) break;
        await delay(2500);
    }
    check.assert(seen.restarted, 'ได้ทดสอบรีสตาร์ตกลางช่วงถาม–ตอบ');
    check.assert(seen.botAsked >= 3, 'บอทถามคำถามเอง ได้ ' + seen.botAsked);
    check.assert(masterAnswer('แมว', 'เป็นสัตว์ไหม?') === 'ใช่' && masterAnswer('ช้าง', 'ใหญ่กว่ารถไหม') === 'ไม่แน่ใจ', 'ตอบเฉพาะที่รู้จริง');
    check.assert(masterAnswer('คำที่ไม่มีในคลัง', 'เป็นสัตว์ไหม?') === 'ไม่แน่ใจ', 'ไม่รู้หมวด = ไม่แน่ใจ');
    check.assert(!isExactGuess('อยู่ในน้ำไหม?', 'น้ำ') && !isExactGuess('เป็นสัตว์ไหม?', 'สัตว์') && isExactGuess('น้ำหรือเปล่า?', 'น้ำ'), 'ทายถูกต้องตรงตัว');
    await delay(1200);
    assertUnranked(check, box.human.id, 'insider');
});

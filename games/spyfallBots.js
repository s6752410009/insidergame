/**
 * บอทสปายฟอล — รู้แค่บทของที่นั่งตัวเอง (สายลับรู้ว่าตัวเองเป็นสายลับ ไม่รู้สถานที่)
 *  - ถึงตาถาม: ตอบสั้น ๆ (ถ้าเพิ่งถูกถาม) แล้วถามคนอื่นในแชท + ส่งตาถาม (ไม่ถามกลับคนที่เพิ่งถาม)
 *    · พลเมืองบอทตอบด้วยคำกว้าง ๆ 1 คำจาก hint ของสถานที่ (ไม่ใช่ชื่อสถานที่) — สายลับฟังแล้วเดาได้ จับคนตอบลอย ๆ ได้
 *    · สายลับบอทตอบกลาง ๆ
 *  - สายลับ: ทายสถานที่เฉพาะเมื่อคำตอบในแชทชี้ไปที่ที่เดียวชัด ๆ (หรือช่วง 20% สุดท้ายของเวลาแล้วมีตัวเต็งเดียว) ไม่งั้นรอ
 *  - กดพร้อมโหวต: เฉพาะเมื่อคนจริงกดพร้อมแล้ว หรือเวลาคุยผ่านไป 60% — บอทล้วนรวมเสียงข้างมากตัดช่วงคุยของคนจริงไม่ได้
 *  - โหวต/กล่าวหา/โหวตคำกล่าวหา ตามที่กติกาอนุญาต
 */
const { isBotId, thinkMs, pick } = require('./partyBotKit');
const clues = require('./partyBotClues');

const HINT_LINES = [t => `แถวนี้มี${t}เยอะ`, t => `ที่นี่เห็น${t}บ่อย`, t => `นึกถึง${t}นะ`, t => `มี${t}ด้วยแหละ`];
const hintTokens = location => String((location && location.hint) || '').split(/\s+/).map(x => x.trim()).filter(x => x.length >= 2);

function createSpyfallBotPlan(engine, { emit, say }) {
    const memo = new Map(); // roomId → { round, old:Set<messageId> } ข้อความก่อนรอบนี้ไม่นับเป็นเบาะแส

    function roundMessages(room) {
        const state = room.gameState;
        const round = `${state.match?.round || 0}:${state.match?.id || ''}:${state.spyPlayerId || ''}`;
        let entry = memo.get(room.roomId);
        if (!entry || entry.round !== round) {
            entry = { round, old: new Set((room.chatHistory || []).map(m => m.messageId)) };
            memo.set(room.roomId, entry);
        }
        return (room.chatHistory || []).filter(m => m.messageType === 'player' && !entry.old.has(m.messageId));
    }

    /** สายลับให้คะแนนสถานที่จากคำใน hint ที่โผล่ในคำตอบของคนอื่น → [{ location, score }] เรียงมากไปน้อย */
    function spyScores(room, spyId) {
        const lines = roundMessages(room).filter(m => m.playerId !== spyId).map(m => String(m.message || ''));
        return engine.getAllLocations()
            .map(location => ({ location, score: hintTokens(location).filter(token => lines.some(line => line.includes(token))).length }))
            .filter(x => x.score > 0)
            .sort((a, b) => b.score - a.score);
    }

    return function plan(room) {
        const state = room.gameState;
        if (!state || room.settings?.gameMode !== 'spyfall') return null;
        const players = (state.players || []).filter(p => p.playerId);
        const bots = players.filter(p => isBotId(p.playerId));
        if (!bots.length) { memo.delete(room.roomId); return null; }
        const others = id => players.filter(p => p.playerId !== id);
        const base = `${state.phase}:${state.phaseEndsAt || 0}:${state.match?.round || 0}`;
        const task = (key, delay, run) => ({ key: `${base}:${key}`, delay, run(current) { run(current); emit(current); } });

        if (state.phase === 'discussion') {
            const total = engine.getDiscussionMs ? engine.getDiscussionMs(room) : 480000;
            const left = Math.max(0, (Number(state.phaseEndsAt) || Date.now()) - Date.now());
            const elapsed = total - left;
            const ready = state.readyToVote || {};
            const humanReady = players.some(p => !isBotId(p.playerId) && ready[p.playerId]);
            const notReady = bots.filter(p => !ready[p.playerId]);
            const asked = (state.questionCount || 0) >= players.length;
            // บอทกดพร้อมได้เมื่อคนจริงกดแล้ว หรือคุยไปแล้ว 60% ของเวลา (ไม่ให้บอทล้วนตัดช่วงคุย)
            if (notReady.length && asked && (humanReady || elapsed >= total * 0.6)) {
                return task(`ready:${humanReady ? 'h' : 't'}`, thinkMs(2000, 4000), current => {
                    for (const bot of notReady) {
                        if (current.gameState.phase !== 'discussion') break;
                        if (!(current.gameState.readyToVote || {})[bot.playerId]) engine.toggleReadyToVote(current, bot.playerId);
                    }
                });
            }
            const spyBot = bots.find(p => p.playerId === state.spyPlayerId);
            if (spyBot && !state.spyGuess) {
                const scores = spyScores(room, spyBot.playerId);
                const top = scores[0];
                const unique = top && (!scores[1] || scores[1].score < top.score);
                const sure = unique && top.score >= 2;
                const late = elapsed >= total * 0.8 && unique;
                if (sure || late) {
                    return task(`spyguess:${top.location.id}`, thinkMs(3000, 6000), current => {
                        if (current.gameState.phase !== 'discussion' || current.gameState.spyGuess) return;
                        say(current, spyBot.playerId, `ขอทายเลยนะ… ${top.location.name}!`);
                        engine.guessLocation(current, spyBot.playerId, top.location.id);
                    });
                }
            }
            const asker = bots.find(p => p.playerId === state.askerId);
            if (asker) {
                return task(`ask:${state.questionCount || 0}:${asker.playerId}`, thinkMs(3000, 6000), current => {
                    const s = current.gameState;
                    if (s.phase !== 'discussion' || s.askerId !== asker.playerId) return;
                    if (s.lastAskerId) {
                        const location = asker.playerId !== s.spyPlayerId ? engine.getAllLocations().find(l => l.id === s.locationId) : null;
                        const token = pick(hintTokens(location));
                        say(current, asker.playerId, token ? pick(HINT_LINES)(token) : pick(clues.SPYFALL_ANSWERS));
                    }
                    const targets = others(asker.playerId).filter(p => players.length <= 2 || p.playerId !== s.lastAskerId);
                    const target = pick(targets);
                    if (!target) return;
                    say(current, asker.playerId, `${target.name} — ${pick(clues.SPYFALL_QUESTIONS)}?`);
                    engine.passQuestion(current, asker.playerId, target.playerId);
                });
            }
            // ยังไม่ถึงเวลากดพร้อม และไม่ใช่ตาบอทถาม → ตื่นมาเช็กอีกทีตอนครบ 60%
            if (notReady.length && asked && !humanReady && elapsed < total * 0.6) {
                return { key: `${base}:wake60`, delay: Math.max(1000, total * 0.6 - elapsed + 200), run() {} };
            }
            return null;
        }

        const accusation = state.accusation;
        if ((state.phase === 'accuse' || state.phase === 'final') && accusation) {
            const voters = bots.filter(p => p.playerId !== accusation.suspectId && accusation.votes[p.playerId] === undefined);
            if (!voters.length) return null;
            return task(`acc:${accusation.suspectId}:${voters.map(p => p.playerId).join(',')}`, thinkMs(1500, 3500), current => {
                for (const bot of voters) {
                    const s = current.gameState;
                    if (!s.accusation || s.accusation.suspectId !== accusation.suspectId) break;
                    // ไม่แน่ใจก็เห็นด้วยบ้าง — สายลับใช้โอกาสเท่าพลเมือง (โหวตต่างกัน = หลุดบท)
                    const agree = Math.random() < 0.6;
                    engine.voteAccusation(current, bot.playerId, agree);
                }
            });
        }
        if (state.phase === 'final' && state.finalRound && !state.finalRound.done) {
            const turnId = state.finalRound.order[state.finalRound.index];
            const bot = bots.find(p => p.playerId === turnId);
            if (!bot) return null;
            return task(`final:${state.finalRound.index}`, thinkMs(2500, 5000), current => {
                const target = pick(others(bot.playerId));
                if (target) engine.finalAccuse(current, bot.playerId, target.playerId);
            });
        }
        if (state.phase === 'vote') {
            const voters = bots.filter(p => !(state.votes || {})[p.playerId]);
            if (!voters.length) return null;
            return task(`vote:${voters.map(p => p.playerId).join(',')}`, thinkMs(2000, 5000), current => {
                for (const bot of voters) {
                    if (current.gameState.phase !== 'vote') break;
                    const target = pick(others(bot.playerId));
                    if (target) engine.submitVote(current, bot.playerId, target.playerId);
                }
            });
        }
        return null;
    };
}

module.exports = { createSpyfallBotPlan };

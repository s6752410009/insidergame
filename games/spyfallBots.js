/**
 * บอทสปายฟอล — รู้แค่บทของที่นั่งตัวเอง (สายลับรู้ว่าตัวเองเป็นสายลับ ไม่รู้สถานที่)
 *  - ถึงตาถาม: ตอบสั้น ๆ (ถ้าเพิ่งถูกถาม) แล้วถามคนอื่นในแชท + ส่งตาถาม (ไม่ถามกลับคนที่เพิ่งถาม)
 *  - สายลับ: บางครั้งทายสถานที่ (สุ่มจากรายชื่อสถานที่สาธารณะ — ถูกได้แค่บังเอิญ)
 *  - ถามกันครบพอแล้ว: กดพร้อมโหวต · โหวต/กล่าวหา/โหวตคำกล่าวหา ตามที่กติกาอนุญาต
 * ประโยคเป็นแบบกว้าง ๆ ไม่มีชื่อสถานที่ (กันบอทพลเมืองหลุดสถานที่ให้สายลับ)
 */
const { isBotId, thinkMs, pick } = require('./partyBotKit');
const clues = require('./partyBotClues');

function createSpyfallBotPlan(engine, { emit, say }) {
    return function plan(room) {
        const state = room.gameState;
        if (!state || room.settings?.gameMode !== 'spyfall') return null;
        const players = (state.players || []).filter(p => p.playerId);
        const bots = players.filter(p => isBotId(p.playerId));
        if (!bots.length) return null;
        const others = id => players.filter(p => p.playerId !== id);
        const base = `${state.phase}:${state.phaseEndsAt || 0}:${state.match?.round || 0}`;
        const task = (key, delay, run) => ({ key: `${base}:${key}`, delay, run(current) { run(current); emit(current); } });

        if (state.phase === 'discussion') {
            // ถามกันครบพอแล้ว (คนละ ~2 คำถาม) → บอทกดพร้อมโหวตก่อน แล้วค่อยถามต่อระหว่างรอคนจริง
            const enough = (state.questionCount || 0) >= players.length * 2;
            const notReady = bots.filter(p => !(state.readyToVote || {})[p.playerId]);
            if (enough && notReady.length) {
                return task(`ready:${state.questionCount}`, thinkMs(2000, 4000), current => {
                    for (const bot of notReady) {
                        if (current.gameState.phase !== 'discussion') break;
                        if (!(current.gameState.readyToVote || {})[bot.playerId]) engine.toggleReadyToVote(current, bot.playerId);
                    }
                });
            }
            const asker = bots.find(p => p.playerId === state.askerId);
            if (asker) {
                return task(`ask:${state.questionCount || 0}:${asker.playerId}`, thinkMs(3000, 6000), current => {
                    const s = current.gameState;
                    if (s.phase !== 'discussion' || s.askerId !== asker.playerId) return;
                    const me = (s.players || []).find(p => p.playerId === asker.playerId);
                    // สายลับทายสถานที่บ้าง เมื่อถามกันไปพอสมควรแล้ว
                    if (me && me.role === 'spy' && !s.spyGuess && (s.questionCount || 0) >= 4 && Math.random() < 0.15) {
                        const location = pick(engine.getAllLocations());
                        if (location) {
                            say(current, asker.playerId, `ขอทายเลยนะ… ${location.name}!`);
                            engine.guessLocation(current, asker.playerId, location.id);
                            return;
                        }
                    }
                    if (s.lastAskerId) say(current, asker.playerId, pick(clues.SPYFALL_ANSWERS));
                    const targets = others(asker.playerId).filter(p => players.length <= 2 || p.playerId !== s.lastAskerId);
                    const target = pick(targets);
                    if (!target) return;
                    say(current, asker.playerId, `${target.name} — ${pick(clues.SPYFALL_QUESTIONS)}?`);
                    engine.passQuestion(current, asker.playerId, target.playerId);
                });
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
                    // สายลับเห็นด้วยกับการจับคนอื่นเสมอ · พลเมืองไม่แน่ใจก็เห็นด้วยบ้าง
                    const agree = bot.role === 'spy' ? true : Math.random() < 0.6;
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

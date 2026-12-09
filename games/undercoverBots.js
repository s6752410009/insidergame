/**
 * บอทคำใครไม่เหมือน — ตัดสินใจจาก buildClientState(room, botId) เท่านั้น (เห็นเท่าที่ที่นั่งนั้นเห็น)
 *  - ดูคำ: กดพร้อม · ถึงตาใบ้: พิมพ์คำใบ้กว้าง ๆ ตามหมวดของคำตัวเอง (Mr. White ใบ้กลาง ๆ)
 *  - โหวต: สุ่มจากเป้าที่กติกาอนุญาต · Mr. White โดนโหวตออก: เดาคำจากคลังคำ (แทบไม่ถูก)
 * หน้าเฉลยหลังโหวต ให้หัวห้อง (คนจริง) หรือเวลาเป็นคนพาไปต่อ
 */
const { isBotId, thinkMs, pick, shuffle } = require('./partyBotKit');
const clues = require('./partyBotClues');

function categoryOfWord(engine, word) {
    const pair = (engine.WORD_PAIRS || []).find(entry => entry.a === word || entry.b === word);
    return pair ? pair.category : null;
}

function createUndercoverBotPlan(engine, emit) {
    return function plan(room) {
        const state = room.gameState;
        if (!state || state.mode !== 'undercover' || ['lobby', 'finished', 'elimination'].includes(state.phase)) return null;
        const step = state.step;
        const views = (state.players || [])
            .filter(p => p.alive && isBotId(p.playerId))
            .map(p => ({ id: p.playerId, view: engine.buildClientState(room, p.playerId) }));
        let ids = [];
        let delay = thinkMs(1500, 3500);
        let act = null;
        if (state.phase === 'reveal') {
            ids = views.filter(v => !v.view.self.ready).map(v => v.id);
            act = (r, id, ctx) => engine.submitReady(r, id, ctx);
        } else if (state.phase === 'clue') {
            ids = views.filter(v => v.view.self.isSpeaker).map(v => v.id);
            delay = thinkMs(2500, 5000);
            act = (r, id, ctx) => {
                const self = engine.buildClientState(r, id).self;
                const pool = self.word ? clues.undercoverClues(categoryOfWord(engine, self.word)) : clues.GENERIC;
                const said = new Set((r.gameState.clues || []).filter(c => c.playerId === id).map(c => c.text));
                const options = [...shuffle(pool.filter(text => !said.has(text))), ...shuffle(pool)];
                for (const text of options) {
                    try { engine.submitClueDone(r, id, { ...ctx, text }); return; } catch (error) {
                        if (!/ห้ามพิมพ์คำของตัวเอง/.test(error.message)) throw error;
                    }
                }
            };
        } else if (state.phase === 'vote') {
            ids = views.filter(v => v.view.self.canVote && !v.view.self.hasVoted).map(v => v.id);
            delay = thinkMs(2000, 5000);
            act = (r, id, ctx) => {
                const target = pick(engine.buildClientState(r, id).self.voteTargets);
                if (target) engine.submitVote(r, id, target, ctx);
            };
        } else if (state.phase === 'mrwhite') {
            ids = (state.players || []).filter(p => isBotId(p.playerId) && engine.buildClientState(room, p.playerId).self?.canGuess).map(p => p.playerId);
            delay = thinkMs(3000, 6000);
            act = (r, id, ctx) => {
                // ทายจากคลังคำทั้งหมด (ไม่รู้คู่คำจริง) — ถูกได้แค่บังเอิญ
                const pair = pick(engine.WORD_PAIRS);
                engine.submitMrWhiteGuess(r, id, pair ? pick([pair.a, pair.b]) : 'ไม่รู้', ctx);
            };
        }
        if (!ids.length || !act) return null;
        return {
            key: `${state.phase}:${step}:${ids.join(',')}`,
            delay,
            run(current) {
                for (const id of ids) {
                    if (!current.gameState || current.gameState.step !== step) break;
                    act(current, id, { step });
                }
                emit(current);
            }
        };
    };
}

module.exports = { createUndercoverBotPlan };

/**
 * บอทสายลับคำใบ้ — ใช้หมวดคำของคลัง (games/codenamesWords.js CATEGORIES) เป็นตารางคำที่เกี่ยวข้อง
 *  - หัวหน้าบอท (เห็นกุญแจตามบท): เลือกหมวดที่มีคำของทีมตัวเองมากสุด → ใบ้ชื่อหมวด + จำนวนคำในหมวดนั้น (ไม่เกิน 3)
 *    ใบ้หมวดไม่ได้ (คำใบ้ชนกระดาน) → ใบ้ชื่อหมวดของคำเดียว จำนวน 1 · โหมดร่วมมือ: ตาปิดคำ เลือกปิดสายลับฝ่ายตรงข้าม 1 ใบ
 *  - ลูกทีมบอท (ไม่เห็นสี): ถ้าคำใบ้เป็นชื่อหมวด เดาคำบนกระดานในหมวดนั้น ไม่งั้นสุ่ม · ทายครบจำนวนแล้วจบเทิร์น
 */
const { isBotId, thinkMs, pick, shuffle } = require('./partyBotKit');
const { CATEGORIES } = require('./codenamesWords');

const CATEGORY_CLUES = {
    animals: 'สัตว์', food: 'อาหาร', produce: 'พืชผัก', things: 'ของใช้', vehicles: 'พาหนะ',
    places: 'สถานที่', nature: 'ธรรมชาติ', people: 'อาชีพ', body: 'ร่างกาย', activities: 'กิจกรรม'
};
const CATEGORY_OF = new Map();
Object.entries(CATEGORIES).forEach(([key, words]) => words.forEach(word => { if (!CATEGORY_OF.has(word)) CATEGORY_OF.set(word, key); }));
const CATEGORY_BY_CLUE = new Map(Object.entries(CATEGORY_CLUES).map(([key, clue]) => [clue, key]));

/** คำใบ้ของหัวหน้า: [{ word, number }] เรียงจากดีสุด */
function clueOptions(board, team) {
    const own = board.filter(card => !card.revealed && card.color === team);
    const groups = {};
    own.forEach(card => {
        const key = CATEGORY_OF.get(card.word);
        if (key && CATEGORY_CLUES[key]) (groups[key] = groups[key] || []).push(card);
    });
    const options = Object.entries(groups)
        .sort((a, b) => b[1].length - a[1].length)
        .map(([key, cards]) => ({ word: CATEGORY_CLUES[key], number: Math.min(3, cards.length) }));
    // ใบ้ไม่ได้สักหมวด: ใช้หมวดอื่น ๆ จำนวน 1 แล้วค่อยคำกลาง ๆ
    Object.values(CATEGORY_CLUES).forEach(word => { if (!options.some(o => o.word === word)) options.push({ word, number: 1 }); });
    options.push({ word: 'ลองเดา', number: 1 }, { word: 'สุ่ม', number: 1 });
    return options;
}

function onlineOps(room, team) {
    const online = new Set((room.players || []).filter(p => p.socketId).map(p => p.playerId));
    return (room.gameState.roster || []).filter(p => !p.left && p.team === team && p.role === 'operative' && online.has(p.playerId)).map(p => p.playerId);
}

function createCodenamesBotPlan(engine, emit) {
    return function plan(room) {
        const state = room.gameState;
        if (!state || state.status !== 'playing') return null;
        const roster = (state.roster || []).filter(p => !p.left && p.team && isBotId(p.playerId));
        if (!roster.length) return null;
        const key = suffix => `${state.step}:${state.phase}:${state.currentTeam}:${suffix}`;
        const wrap = (k, delay, run) => ({ key: key(k), delay, run(current) { run(current); emit(current); } });

        if (state.phase === 'clue') {
            const master = roster.find(p => p.role === 'spymaster' && p.team === state.currentTeam);
            if (!master) return null;
            return wrap(`clue:${master.playerId}`, thinkMs(3000, 6000), current => {
                for (const option of clueOptions(current.gameState.board, master.team)) {
                    if (engine.validateClueWord(current.gameState, option.word)) continue;
                    engine.submitClue(current, master.playerId, option, { step: current.gameState.step });
                    return;
                }
            });
        }
        if (state.phase === 'cover' && state.coop) {
            const master = roster.find(p => p.role === 'spymaster' && p.team === state.coop.team);
            if (!master) return null;
            return wrap(`cover:${master.playerId}`, thinkMs(2000, 4000), current => {
                const enemy = current.gameState.coop.team === 'red' ? 'blue' : 'red';
                const options = current.gameState.board.map((card, index) => ({ card, index })).filter(x => !x.card.revealed && x.card.color === enemy);
                const choice = pick(options);
                if (choice) engine.coverCard(current, master.playerId, choice.index, { step: current.gameState.step });
            });
        }
        if (state.phase === 'guess' && state.clue) {
            const ops = roster.filter(p => p.role === 'operative' && p.team === state.currentTeam && (room.players || []).some(r => r.playerId === p.playerId && r.socketId));
            if (!ops.length) return null;
            const op = ops[0];
            return wrap(`guess:${op.playerId}:${state.guessesMade || 0}`, thinkMs(2500, 5000), current => {
                const s = current.gameState;
                const clue = s.clue;
                const number = clue.number === 'inf' ? 9 : Number(clue.number) || 0;
                // บอทเห็นแค่คำบนกระดาน + การ์ดที่เปิดแล้ว (ไม่ดูสีของใบที่ยังไม่เปิด)
                const open = s.board.map((card, index) => ({ word: card.word, index, revealed: card.revealed })).filter(x => !x.revealed);
                const category = CATEGORY_BY_CLUE.get(clue.word);
                const related = category ? open.filter(x => CATEGORY_OF.get(x.word) === category) : [];
                const made = Number(s.guessesMade) || 0;
                // มีลูกทีมคนจริงอยู่ด้วย: บอทแค่ช่วยโหวต ให้คนจริงเป็นคนกดเปิด/จบเทิร์น
                const allBots = onlineOps(current, s.currentTeam).every(id => isBotId(id));
                if (made > 0 && allBots && (made >= Math.max(1, number) || !related.length)) {
                    engine.endTurn(current, op.playerId, { step: s.step });
                    return;
                }
                const target = related.length ? related[0] : pick(shuffle(open));
                if (!target) return;
                ops.forEach(bot => {
                    if (current.gameState.phase !== 'guess' || current.gameState.step !== s.step) return;
                    if ((current.gameState.votes || {})[bot.playerId] !== target.index) engine.proposeCard(current, bot.playerId, target.index, { step: s.step });
                });
                // ยังไม่เปิดด้วยเสียงข้างมาก (ลูกทีมคนเดียว/คนจริงยังไม่เลือก) → บอทกดเปิดใบที่ตัวเองเลือกไว้
                const after = current.gameState;
                if (allBots && after.phase === 'guess' && after.step === s.step && (after.votes || {})[op.playerId] === target.index) {
                    engine.confirmReveal(current, op.playerId, target.index, { step: s.step });
                }
            });
        }
        return null;
    };
}

module.exports = { createCodenamesBotPlan, clueOptions, CATEGORY_CLUES };

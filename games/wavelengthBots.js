/**
 * บอทคลื่นความคิด
 *  - ผู้ใบ้บอท (เห็นเป้าตามบท): เลือกการ์ด แล้วใบ้แบบสำเร็จรูปตามตำแหน่งเป้า (ไม่มีคำบนการ์ด ไม่มีตัวเลข)
 *  - คนทายบอท: แปลคำใบ้สำเร็จรูปเป็นตำแหน่ง (คำใบ้ของคนจริง = เดาแถวกลาง) + สุ่มคลาดเคลื่อนเล็กน้อย
 *    เข็มร่วม (ทีม/ร่วมมือ): มีคนจริงในทีม = บอทแค่กดตกลงตามเข็มที่คนจริงหมุน · ทีมโน้น: ทาย ⬅️/➡️ จากที่ตัวเองคิด
 *  - หน้าเปิดเป้า: กดพร้อมรอบถัดไป (ให้คนจริงอ่านผลก่อนสักพัก)
 */
const { isBotId, thinkMs, pick } = require('./partyBotKit');

/** [จุดกึ่งกลาง, ประโยค...] — ซ้าย 0 ↔ ขวา 100 */
const CANNED = [
    { upTo: 12, center: 6, lines: ['สุดขั้วฝั่งแรกเลย', 'ชิดขอบฝั่งแรกสุด ๆ'] },
    { upTo: 30, center: 21, lines: ['ค่อนไปทางฝั่งแรก', 'เอียงไปฝั่งแรกชัด ๆ'] },
    { upTo: 45, center: 38, lines: ['กลาง ๆ แต่เอียงฝั่งแรกนิดนึง', 'เกือบกลาง ค่อนฝั่งแรก'] },
    { upTo: 55, center: 50, lines: ['ตรงกลางพอดี', 'กลาง ๆ เลย'] },
    { upTo: 70, center: 62, lines: ['กลาง ๆ แต่เอียงฝั่งหลังนิดนึง', 'เกือบกลาง ค่อนฝั่งหลัง'] },
    { upTo: 88, center: 79, lines: ['ค่อนไปทางฝั่งหลัง', 'เอียงไปฝั่งหลังชัด ๆ'] },
    { upTo: 101, center: 94, lines: ['สุดขั้วฝั่งหลังเลย', 'ชิดขอบฝั่งหลังสุด ๆ'] }
];
const CENTER_BY_LINE = new Map();
CANNED.forEach(band => band.lines.forEach(line => CENTER_BY_LINE.set(line, band.center)));

const clamp = n => Math.max(0, Math.min(100, Math.round(n * 10) / 10));
const noise = spread => (Math.random() * 2 - 1) * spread;

function clueFor(target) {
    const band = CANNED.find(entry => target < entry.upTo) || CANNED[CANNED.length - 1];
    return [...band.lines].sort(() => Math.random() - 0.5);
}

function estimate(clue) {
    const center = CENTER_BY_LINE.get(String(clue || '').trim());
    return clamp(center == null ? 50 + noise(25) : center + noise(7));
}

function createWavelengthBotPlan(engine, emit) {
    return function plan(room) {
        const state = room.gameState;
        if (!state || state.status !== 'playing') return null;
        const online = new Set((room.players || []).filter(p => p.socketId).map(p => p.playerId));
        const isHumanOnline = id => online.has(id) && !isBotId(id);
        const ctx = { round: state.round, phase: state.phase };
        const task = (who, delay, run) => ({
            key: `${state.round}:${state.phase}:${state.step}:${who}`,
            delay,
            run(current) { run(current); emit(current); }
        });

        if (state.phase === 'clue') {
            if (!isBotId(state.giverId)) return null;
            const giverId = state.giverId;
            return task(giverId, thinkMs(3000, 6000), current => {
                const s = current.gameState;
                if (!s.card) engine.pickCard(current, giverId, Math.floor(Math.random() * (s.options || []).length), ctx);
                const card = current.gameState.card;
                for (const line of clueFor(current.gameState.target)) {
                    if (!engine.validateClue(line, card).ok) continue;
                    engine.submitClue(current, giverId, line, ctx);
                    return;
                }
                engine.submitClue(current, giverId, 'ตามความรู้สึกเลย', ctx);
            });
        }
        if (state.phase === 'guess') {
            const guessers = (state.guesserIds || []).filter(id => isBotId(id) && online.has(id));
            if (!guessers.length) return null;
            const shared = state.variant === 'teams' || state.variant === 'coop';
            if (shared) {
                const humans = (state.guesserIds || []).filter(isHumanOnline);
                const pending = guessers.filter(id => !(state.agreeIds || []).includes(id));
                if (!pending.length) return null;
                // มีคนจริงในทีม: รอคนจริงหมุนเข็มก่อน แล้วค่อยตกลงตาม
                if (humans.length && !humans.includes(state.dialBy) && !humans.some(id => (state.agreeIds || []).includes(id))) return null;
                return task(pending.join(','), thinkMs(2000, 4500), current => {
                    pending.forEach((id, index) => {
                        const s = current.gameState;
                        if (s.phase !== 'guess' || s.round !== ctx.round) return;
                        const value = !humans.length && index === 0 && !(s.agreeIds || []).length && s.dialBy == null ? estimate(s.clue) : null;
                        engine.lockPin(current, id, value, ctx);
                    });
                });
            }
            const pending = guessers.filter(id => {
                const p = (state.players || []).find(x => x.playerId === id);
                return p && !p.locked;
            });
            if (!pending.length) return null;
            return task(pending.join(','), thinkMs(2500, 5000), current => {
                pending.forEach(id => {
                    if (current.gameState.phase !== 'guess' || current.gameState.round !== ctx.round) return;
                    engine.lockPin(current, id, estimate(current.gameState.clue), ctx);
                });
            });
        }
        if (state.phase === 'leftright') {
            const voted = new Set((state.lrVotes || []).map(v => v.playerId));
            const voters = (state.opponentIds || []).filter(id => isBotId(id) && online.has(id) && !voted.has(id));
            if (!voters.length) return null;
            return task(voters.join(','), thinkMs(2000, 4000), current => {
                voters.forEach(id => {
                    const s = current.gameState;
                    if (s.phase !== 'leftright' || s.round !== ctx.round) return;
                    const guess = estimate(s.clue);
                    engine.voteSide(current, id, guess < s.dial ? 'left' : (guess > s.dial ? 'right' : pick(['left', 'right'])), ctx);
                });
            });
        }
        if (state.phase === 'reveal') {
            const ready = new Set(state.readyIds || []);
            const bots = (state.players || []).filter(p => p.active && isBotId(p.playerId) && online.has(p.playerId) && !ready.has(p.playerId)).map(p => p.playerId);
            if (!bots.length) return null;
            return task(`ready:${bots.join(',')}`, thinkMs(4000, 7000), current => {
                bots.forEach(id => {
                    if (current.gameState.phase !== 'reveal' || current.gameState.round !== ctx.round) return;
                    engine.nextRound(current, id, ctx);
                });
            });
        }
        return null;
    };
}

module.exports = { createWavelengthBotPlan, clueFor, estimate };

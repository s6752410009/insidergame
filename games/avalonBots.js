/**
 * บอทอวาลอน — ง่ายแต่เล่นถูกกติกา และรู้เฉพาะที่บทตัวเองรู้ (ที่นั่งตัวเอง + getKnowledge + ผลนางแห่งทะเลสาบที่ตัวเองส่อง)
 *  - กลางคืน: กดพร้อม
 *  - หัวหน้า: ใส่ตัวเอง + คนที่ไม่สงสัย (ฝ่ายดีเลี่ยงคนที่รู้ว่าเป็นร้าย / ฝ่ายร้ายเลือกคนดีปน)
 *  - โหวต: ฝ่ายดีค้านทีมที่มีคนที่รู้ว่าร้าย, ฝ่ายร้ายชอบทีมที่มีพวกตัวเอง · โหวตครั้งที่ 5 ฝ่ายดีเห็นด้วยเสมอ
 *  - ภารกิจ: ฝ่ายดีลงสำเร็จ (กติกาบังคับ) · ฝ่ายร้ายลงล้มเหลวส่วนใหญ่
 *  - นางแห่งทะเลสาบ / มือสังหาร: เลือกจากเป้าที่ถูกกติกา โดยใช้ข้อมูลที่ตัวเองรู้
 */
const { isBotId, thinkMs, pick, shuffle } = require('./partyBotKit');

function seatOf(state, playerId) {
    return (state.seats || []).find(seat => seat.playerId === playerId) || null;
}

/** ฝ่ายร้ายที่บอทตัวนี้ "รู้" (จากบทกลางคืน หรือผลที่ตัวเองส่องด้วยนางแห่งทะเลสาบ) */
function knownEvil(engine, state, seat) {
    const ids = new Set();
    engine.getKnowledge(state, seat).forEach(entry => { if (entry.tag === 'evil') ids.add(entry.playerId); });
    ((state.lady && state.lady.checks) || []).forEach(check => {
        if (check.holderId === seat.playerId && check.team === 'evil') ids.add(check.targetId);
    });
    return ids;
}

function knownGood(state, seat) {
    const ids = new Set();
    ((state.lady && state.lady.checks) || []).forEach(check => {
        if (check.holderId === seat.playerId && check.team === 'good') ids.add(check.targetId);
    });
    return ids;
}

function chooseTeam(engine, state, seat, size) {
    const others = shuffle((state.seats || []).filter(s => !s.left && s.playerId !== seat.playerId).map(s => s.playerId));
    const evil = knownEvil(engine, state, seat);
    const team = [seat.playerId];
    if (seat.team === 'evil') {
        // ฝ่ายร้าย: ตัวเอง + คนที่ไม่ใช่พวกตัวเอง (ไม่ให้ทีมดูน่าสงสัย)
        const clean = others.filter(id => !evil.has(id));
        team.push(...clean.slice(0, size - 1));
    } else {
        const good = knownGood(state, seat);
        // เมอร์ลินบางทีก็ไม่เลี่ยงคนร้าย (ไม่งั้นทีมของเมอร์ลินสะอาดเกินจนนักฆ่าเดาออก)
        if (seat.role === 'merlin' && Math.random() < 0.3) evil.clear();
        const ordered = [...others.filter(id => good.has(id)), ...others.filter(id => !good.has(id) && !evil.has(id)), ...others.filter(id => evil.has(id))];
        team.push(...ordered.slice(0, size - 1));
    }
    return team.slice(0, size);
}

function chooseVote(engine, state, seat) {
    const teamIds = (state.proposal && state.proposal.teamIds) || [];
    const evil = knownEvil(engine, state, seat);
    const lastChance = Number(state.rejectCount) >= 4;
    if (seat.team === 'evil') {
        const friendly = teamIds.includes(seat.playerId) || teamIds.some(id => evil.has(id));
        if (lastChance) return friendly || Math.random() < 0.3 ? 'approve' : 'reject';
        return friendly ? 'approve' : (Math.random() < 0.35 ? 'approve' : 'reject');
    }
    if (lastChance) return 'approve';
    // เมอร์ลินเห็นฝ่ายร้ายทั้งหมด: ถ้าค้านทุกทีมที่มีคนร้ายจะโดนนักฆ่าจับได้ง่าย → ทีมที่มีคนร้ายคนเดียวยอมผ่านบ้าง
    const evilOnTeam = teamIds.filter(id => evil.has(id)).length;
    if (seat.role === 'merlin' && evilOnTeam === 1 && Math.random() < 0.3) return 'approve';
    if (evilOnTeam) return 'reject';
    if (teamIds.includes(seat.playerId)) return 'approve';
    return Math.random() < 0.7 ? 'approve' : 'reject';
}

function createAvalonBotPlan(engine, emit) {
    return function plan(room) {
        const state = room.gameState;
        if (!state || state.mode !== 'avalon' || state.phase === 'lobby' || state.phase === 'finished') return null;
        const bots = (state.seats || []).filter(seat => !seat.left && isBotId(seat.playerId));
        if (!bots.length) return null;
        const step = state.step;
        const act = (ids, delay, fn) => (ids.length ? {
            key: `${state.phase}:${step}:${ids.join(',')}`,
            delay,
            run(current) {
                for (const id of ids) {
                    const s = current.gameState;
                    if (!s || s.step !== step) break;
                    const seat = seatOf(s, id);
                    if (!seat || seat.left) continue;
                    fn(current, seat, { step });
                }
                emit(current);
            }
        } : null);

        switch (state.phase) {
            case 'night':
                return act(bots.filter(seat => !seat.ready).map(seat => seat.playerId), thinkMs(1500, 3000),
                    (r, seat, ctx) => engine.submitReady(r, seat.playerId, ctx));
            case 'team': {
                const leader = bots.find(seat => seat.playerId === state.leaderId);
                if (!leader) return null;
                return act([leader.playerId], thinkMs(3000, 6000), (r, seat, ctx) => {
                    const quest = r.gameState.quests[r.gameState.questIndex];
                    engine.submitTeam(r, seat.playerId, chooseTeam(engine, r.gameState, seat, quest.size), ctx);
                });
            }
            case 'vote':
                return act(bots.filter(seat => !state.votes[seat.playerId]).map(seat => seat.playerId), thinkMs(2000, 5000),
                    (r, seat, ctx) => engine.submitVote(r, seat.playerId, chooseVote(engine, r.gameState, seat), ctx));
            case 'quest': {
                const teamIds = (state.proposal && state.proposal.teamIds) || [];
                const ids = bots.filter(seat => teamIds.includes(seat.playerId) && !state.questCards[seat.playerId]).map(seat => seat.playerId);
                return act(ids, thinkMs(2000, 4000), (r, seat, ctx) => {
                    const card = seat.team === 'evil' && Math.random() < 0.8 ? 'fail' : 'success';
                    engine.submitQuestCard(r, seat.playerId, card, ctx);
                });
            }
            case 'lady': {
                const holder = bots.find(seat => state.lady && seat.playerId === state.lady.holderId);
                if (!holder) return null;
                return act([holder.playerId], thinkMs(2500, 5000), (r, seat, ctx) => {
                    const s = r.gameState;
                    const past = new Set(s.lady.pastHolderIds || []);
                    const targets = (s.seats || []).filter(t => !t.left && t.playerId !== seat.playerId && !past.has(t.playerId)).map(t => t.playerId);
                    const target = pick(targets);
                    if (target) engine.submitLady(r, seat.playerId, target, ctx);
                });
            }
            case 'assassin': {
                const assassin = bots.find(seat => seat.playerId === state.assassinId);
                if (!assassin) return null;
                return act([assassin.playerId], thinkMs(4000, 8000), (r, seat, ctx) => {
                    const s = r.gameState;
                    // ช่วงนี้ฝ่ายร้ายเปิดตัวกัน → ตัดพวกเดียวกันออก แล้วเดาเมอร์ลินแบบสุ่ม (ไม่ดูบทจริงของใคร)
                    const evil = knownEvil(engine, s, seat);
                    const targets = (s.seats || []).filter(t => t.playerId !== seat.playerId && !evil.has(t.playerId)).map(t => t.playerId);
                    const target = pick(targets);
                    if (target) engine.submitAssassination(r, seat.playerId, target, ctx);
                });
            }
            default:
                return null;
        }
    };
}

module.exports = { createAvalonBotPlan, chooseTeam, chooseVote, knownEvil };

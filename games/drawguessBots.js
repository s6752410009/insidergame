/**
 * บอทวาดแล้วทาย
 *  - คนวาดบอท: เลือกคำ (สุ่ม 1 ใน 3) แล้ววาดรูปทรงง่าย ๆ เป็นเส้นจริง (ไม่เขียนตัวหนังสือ) ทยอยส่งทีละเส้น แล้วกด "วาดเสร็จแล้ว"
 *    รูปไม่ได้สื่อคำจริง — บอทวาดไม่เป็น แต่ตาเดินต่อได้ ไม่ค้าง
 *  - คนทายบอท: เห็นแค่ที่คนทายเห็น (จำนวนช่อง + ตัวที่เปิดใบ้แล้ว + หมวดของห้อง) → เดาจากคลังคำที่ความยาว/ตัวใบ้ตรงกัน
 *    ทายเป็นระยะ ไม่ซ้ำคำเดิมในตาเดียวกัน
 */
const { isBotId, thinkMs, pick, shuffle } = require('./partyBotKit');

/** เส้นรูปทรงง่าย ๆ (พิกัด 0–1) — วงกลม, สามเหลี่ยม, คลื่น, กล่อง */
function shapes(seed) {
    const r = (a, b) => a + ((Math.sin(seed * 9301 + a * 49297) + 1) / 2) * (b - a);
    const cx = r(0.35, 0.65);
    const cy = r(0.35, 0.6);
    const rad = r(0.15, 0.25);
    const circle = [];
    for (let i = 0; i <= 24; i += 1) {
        const t = (i / 24) * Math.PI * 2;
        circle.push(cx + Math.cos(t) * rad, cy + Math.sin(t) * rad);
    }
    const wave = [];
    for (let i = 0; i <= 16; i += 1) wave.push(0.1 + i * 0.05, 0.85 + Math.sin(i / 2) * 0.04);
    const triangle = [cx - rad, cy - rad * 1.2, cx, cy - rad * 2, cx + rad, cy - rad * 1.2, cx - rad, cy - rad * 1.2];
    const box = [0.12, 0.12, 0.3, 0.12, 0.3, 0.28, 0.12, 0.28, 0.12, 0.12];
    return [circle, triangle, wave, box].map(points => points.map(v => Math.max(0, Math.min(1, Math.round(v * 10000) / 10000))));
}

function hashOf(text) {
    let h = 0;
    for (const ch of String(text || '')) h = (h * 31 + ch.codePointAt(0)) % 100003;
    return h || 7;
}

function createDrawGuessBotPlan(engine, { emit, broadcastStrokes }) {
    const tried = new Map(); // roomId → { turnNo, byBot: Map<botId, Set<word>> }

    function triedFor(room, botId) {
        const state = room.gameState;
        let entry = tried.get(room.roomId);
        if (!entry || entry.turnNo !== state.turnNo) {
            entry = { turnNo: state.turnNo, byBot: new Map() };
            tried.set(room.roomId, entry);
        }
        if (!entry.byBot.has(botId)) entry.byBot.set(botId, new Set());
        return entry.byBot.get(botId);
    }

    function candidates(room, botId) {
        const view = engine.buildClientState(room, botId);
        const mask = view.mask || [];
        const length = mask.length;
        const known = mask.map(cell => (cell && cell.ch) || null);
        const pool = engine.wordPool(room.gameState.settings || {});
        const seen = triedFor(room, botId);
        const fits = pool.filter(entry => {
            const g = engine.graphemes(entry.word);
            if (g.length !== length) return false;
            return known.every((ch, i) => !ch || g[i] === ch);
        }).map(entry => entry.word).filter(word => !seen.has(word));
        return fits.length ? fits : pool.map(entry => entry.word).filter(word => !seen.has(word));
    }

    return function plan(room) {
        const state = room.gameState;
        if (!state || state.status !== 'playing') return null;
        const online = new Set((room.players || []).filter(p => p.socketId).map(p => p.playerId));
        const turnNo = state.turnNo;
        const ctx = { turnNo };
        const drawerBot = isBotId(state.drawerId) && online.has(state.drawerId) ? state.drawerId : null;
        const wrap = (key, delay, run) => ({ key: `${turnNo}:${state.phase}:${key}`, delay, run(current) { run(current); emit(current); } });

        if (state.phase === 'choose' && drawerBot) {
            return wrap('choose', thinkMs(1500, 3000), current => {
                engine.chooseWord(current, drawerBot, Math.floor(Math.random() * (current.gameState.choices || []).length), ctx);
            });
        }
        if (state.phase !== 'draw') return null;
        if (drawerBot) {
            const strokes = state.canvas && state.canvas.turnNo === turnNo ? (state.canvas.strokes || []).length : 0;
            const plan = shapes(hashOf(state.word) + turnNo);
            if (strokes < plan.length) {
                return wrap(`stroke:${strokes}`, thinkMs(1200, 2500), current => {
                    const op = { t: 's', id: 900000 + turnNo * 10 + strokes, c: (strokes * 3) % engine.COLOR_COUNT, w: 1, e: 0, p: plan[strokes] };
                    const applied = engine.applyStrokes(current, drawerBot, { turnNo, ops: [op] });
                    if (applied.length) broadcastStrokes(current, applied);
                });
            }
            if (!state.drawDoneAt) {
                return wrap('done', thinkMs(4000, 8000), current => engine.finishDrawing(current, drawerBot, ctx));
            }
        }
        const guessers = (state.players || [])
            .map(p => p.playerId)
            .filter(id => isBotId(id) && online.has(id) && id !== state.drawerId && !(state.guessed || {})[id]
                && state.roster && state.roster[id] && !(state.departed || {})[id] && (state.roster[id].joinedTurn || 0) < turnNo);
        if (!guessers.length) return null;
        // คนที่ทายน้อยสุดได้ทายก่อน · คนละไม่เกิน 6 ครั้งต่อตา
        const next = guessers
            .filter(id => triedFor(room, id).size < 6)
            .sort((a, b) => triedFor(room, a).size - triedFor(room, b).size)[0];
        if (!next) return null;
        // ห้ามเร็วกว่าคูลดาวน์การทายของเอนจิน (350ms) แม้ตั้ง PARTY_BOT_MS ให้เร็ว
        const lastAt = (state.roster[next] && state.roster[next].lastGuessAt) || 0;
        const wait = Math.max(thinkMs(3500, 7000), lastAt ? lastAt + 450 - Date.now() : 0, 450);
        return wrap(`guess:${next}:${triedFor(room, next).size}`, wait, current => {
            const word = pick(shuffle(candidates(current, next)));
            if (!word) return;
            triedFor(current, next).add(word);
            engine.submitGuess(current, next, word, {});
        });
    };
}

module.exports = { createDrawGuessBotPlan, shapes };

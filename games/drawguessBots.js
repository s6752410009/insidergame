/**
 * บอทวาดแล้วทาย
 *  - คนวาดบอท: เลือกคำ (สุ่ม 1 ใน 3) แล้ววาดไอคอนเส้นง่าย ๆ ของหมวดคำ (ไม่เขียนตัวหนังสือ) ทยอยส่งทีละเส้น
 *    ไม่กด "วาดเสร็จ" — ตาเดินครบเวลาปกติ ตัวใบ้เปิดตามรอบเหมือนคนวาด
 *  - คนทายบอท: เห็นแค่ที่คนทายเห็น (จำนวนช่อง + ตัวที่เปิดใบ้แล้ว + หมวดของห้อง) → เดาจากคลังคำที่ความยาว/ตัวใบ้ตรงกัน
 *    ทายเป็นระยะ ไม่ซ้ำคำเดิมในตาเดียวกัน
 */
const { isBotId, thinkMs, pick, shuffle } = require('./partyBotKit');

const clamp = v => Math.max(0, Math.min(1, Math.round(v * 10000) / 10000));
const ring = (cx, cy, rx, ry = rx, from = 0, to = Math.PI * 2, n = 22) => {
    const points = [];
    for (let i = 0; i <= n; i += 1) {
        const t = from + ((to - from) * i) / n;
        points.push(cx + Math.cos(t) * rx, cy + Math.sin(t) * ry);
    }
    return points;
};
const line = (...xy) => xy;

/**
 * ไอคอนเส้นง่าย ๆ ต่อหมวดคำ (พิกัด 0–1) — บอทวาดภาพของคำจริงไม่ได้ วาดสัญลักษณ์ของหมวดแทน
 * หมวดก็ขึ้นบนจอคนทายอยู่แล้ว (wordCategory) · ตัวใบ้ทยอยเปิดตามเวลาปกติ
 */
const ICONS = {
    animals: () => [ // หน้าแมว: หัว หู ตา จมูก หนวด
        ring(0.5, 0.55, 0.22),
        line(0.32, 0.42, 0.34, 0.22, 0.45, 0.35),
        line(0.55, 0.35, 0.66, 0.22, 0.68, 0.42),
        ring(0.42, 0.52, 0.03, 0.03, 0, Math.PI * 2, 8), ring(0.58, 0.52, 0.03, 0.03, 0, Math.PI * 2, 8),
        line(0.47, 0.62, 0.5, 0.65, 0.53, 0.62),
        line(0.2, 0.6, 0.4, 0.62), line(0.6, 0.62, 0.8, 0.6)
    ],
    food: () => [ // ชามก๋วยเตี๋ยว + ตะเกียบ + ไอร้อน
        line(0.2, 0.55, 0.8, 0.55),
        ring(0.5, 0.55, 0.3, 0.2, 0, Math.PI, 16),
        line(0.6, 0.25, 0.85, 0.6), line(0.66, 0.22, 0.9, 0.57),
        line(0.38, 0.45, 0.35, 0.38, 0.39, 0.31, 0.36, 0.24), line(0.5, 0.45, 0.47, 0.38, 0.51, 0.31, 0.48, 0.24)
    ],
    objects: () => [ // กระเป๋า: ตัวกล่อง + หูหิ้ว + ฝา
        line(0.25, 0.4, 0.75, 0.4, 0.75, 0.8, 0.25, 0.8, 0.25, 0.4),
        ring(0.5, 0.4, 0.12, 0.12, Math.PI, Math.PI * 2, 12),
        line(0.25, 0.55, 0.75, 0.55), line(0.47, 0.52, 0.53, 0.52, 0.53, 0.6, 0.47, 0.6, 0.47, 0.52)
    ],
    places: () => [ // บ้าน: ตัวบ้าน หลังคา ประตู หน้าต่าง
        line(0.28, 0.5, 0.72, 0.5, 0.72, 0.85, 0.28, 0.85, 0.28, 0.5),
        line(0.22, 0.52, 0.5, 0.22, 0.78, 0.52),
        line(0.45, 0.85, 0.45, 0.68, 0.56, 0.68, 0.56, 0.85),
        line(0.33, 0.58, 0.41, 0.58, 0.41, 0.66, 0.33, 0.66, 0.33, 0.58)
    ],
    jobs: () => [ // คน: หัว ตัว แขน ขา + หมวก
        ring(0.5, 0.28, 0.08),
        line(0.5, 0.36, 0.5, 0.62), line(0.32, 0.46, 0.68, 0.46),
        line(0.36, 0.85, 0.5, 0.62, 0.64, 0.85),
        line(0.4, 0.2, 0.6, 0.2, 0.56, 0.12, 0.44, 0.12, 0.4, 0.2)
    ],
    activities: () => [ // คนวิ่งเตะลูกบอล
        ring(0.35, 0.25, 0.07),
        line(0.35, 0.32, 0.4, 0.55), line(0.25, 0.4, 0.38, 0.42, 0.5, 0.36),
        line(0.4, 0.55, 0.3, 0.8), line(0.4, 0.55, 0.55, 0.7),
        ring(0.66, 0.74, 0.07)
    ],
    nature: () => [ // พระอาทิตย์ + ภูเขา
        ring(0.3, 0.3, 0.1),
        line(0.3, 0.12, 0.3, 0.06), line(0.12, 0.3, 0.06, 0.3), line(0.43, 0.17, 0.47, 0.13), line(0.17, 0.17, 0.13, 0.13),
        line(0.1, 0.85, 0.42, 0.42, 0.6, 0.65, 0.72, 0.5, 0.92, 0.85, 0.1, 0.85)
    ],
    vehicles: () => [ // รถ: ตัวรถ หลังคา ล้อ 2 ล้อ
        line(0.15, 0.6, 0.85, 0.6, 0.85, 0.72, 0.15, 0.72, 0.15, 0.6),
        line(0.3, 0.6, 0.38, 0.45, 0.62, 0.45, 0.7, 0.6),
        ring(0.32, 0.75, 0.07), ring(0.68, 0.75, 0.07)
    ]
};

/** เส้นที่บอทจะวาด: ไอคอนของหมวด (ไม่มีหมวด = รูปทรงง่าย ๆ) */
function shapes(seed, category) {
    if (ICONS[category]) return ICONS[category]().map(points => points.map(clamp));
    const r = (a, b) => a + ((Math.sin(seed * 9301 + a * 49297) + 1) / 2) * (b - a);
    const cx = r(0.35, 0.65);
    const cy = r(0.35, 0.6);
    const rad = r(0.15, 0.25);
    const wave = [];
    for (let i = 0; i <= 16; i += 1) wave.push(0.1 + i * 0.05, 0.85 + Math.sin(i / 2) * 0.04);
    const triangle = [cx - rad, cy - rad * 1.2, cx, cy - rad * 2, cx + rad, cy - rad * 1.2, cx - rad, cy - rad * 1.2];
    const box = [0.12, 0.12, 0.3, 0.12, 0.3, 0.28, 0.12, 0.28, 0.12, 0.12];
    return [ring(cx, cy, rad), triangle, wave, box].map(points => points.map(clamp));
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
        if (!state || state.status !== 'playing') { tried.delete(room.roomId); return null; }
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
            const plan = shapes(hashOf(state.word) + turnNo, state.wordCategory);
            if (strokes < plan.length) {
                return wrap(`stroke:${strokes}`, thinkMs(1200, 2500), current => {
                    const op = { t: 's', id: 900000 + turnNo * 10 + strokes, c: (strokes * 3) % engine.COLOR_COUNT, w: 1, e: 0, p: plan[strokes] };
                    const applied = engine.applyStrokes(current, drawerBot, { turnNo, ops: [op] });
                    if (applied.length) broadcastStrokes(current, applied);
                });
            }
            // ไม่กด "วาดเสร็จ" — ปล่อยตาเดินครบเวลาปกติ ให้ตัวใบ้เปิดตามรอบ (กดเสร็จ = ตัดเหลือ 15 วิ ไม่ทันเปิดใบ้)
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

module.exports = { createDrawGuessBotPlan, shapes, ICONS };

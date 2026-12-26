'use strict';
/**
 * โต๊ะไพ่ทิ้งสีจำลองสำหรับเทสหน้าจอ: กติกาจริงจาก colorcardsEngine รันใน Node แล้วป้อน state ให้หน้ากระดานจริง
 * ใช้ตอนต้องคุมไพ่ในมือ/จังหวะ state เอง (มือ 20 ใบ, คู่, เหลือใบเดียว, state มากลางการแตะ)
 * หน้าเว็บยังเปิดจากเซิร์ฟเวอร์จริง — แค่ดักคำสั่ง colorcards_* หลังเรียก attach()
 */
const engine = require('../games/colorcardsEngine');

const KINDS = { s: 'skip', v: 'rev', d: 'd2', w: 'wild', f: 'd4' };

/** 'r7' = แดง 7 · 'bs' = น้ำเงินข้าม · 'gv' = เขียวกลับทิศ · 'yd' = เหลือง +2 · 'w' / 'f' = เปลี่ยนสี / +4 */
function matches(card, spec) {
    if (spec === 'w' || spec === 'f') return card.kind === KINDS[spec];
    if (card.color !== spec[0]) return false;
    const v = spec[1];
    return /\d/.test(v) ? card.kind === 'num' && card.value === Number(v) : card.kind === KINDS[v];
}

class Sim {
    /** opts: { me, names[], hand[], others (ใบต่อคน), top, color, pending, stacking, multi, turn (index), target, direction } */
    constructor(opts) {
        const names = opts.names || ['ฉัน', 'บอทมะลิ', 'บอทข้าวหอม'];
        this.me = opts.me;
        this.room = {
            roomId: 'sim', admin: opts.host === false ? 'bot-x' : opts.me,
            settings: { gameMode: 'colorcards', colorcardsStacking: !!opts.stacking, colorcardsMulti: opts.multi !== false, colorcardsTarget: opts.target || 0, colorcardsTurnSeconds: 30 },
            players: names.map((playerName, i) => ({ playerId: i ? 'sim-p' + i : opts.me, playerName, socketId: 'x' + i, online: true, color: '#f5c86b' }))
        };
        engine.startGame(this.room, () => 0.37);
        const st = this.state = this.room.gameState;
        const used = new Set();
        const take = spec => {
            const card = engine.CATALOG.find(c => !used.has(c.id) && matches(c, spec));
            if (!card) throw new Error('ไพ่หมดกอง: ' + spec);
            used.add(card.id);
            return card.id;
        };
        const top = take(opts.top || 'r5');
        st.seats[0].hand = opts.hand.map(take);
        const free = engine.CATALOG.filter(c => !used.has(c.id)).map(c => c.id);
        st.seats.slice(1).forEach((s, i) => { s.hand = free.splice(i * 3 % 7, Array.isArray(opts.others) ? opts.others[i] : (opts.others || 5)); });
        st.drawPile = (opts.draw || []).map(take).concat([]);
        const gone = new Set([top, ...st.seats.flatMap(s => s.hand), ...st.drawPile]);
        st.drawPile = engine.CATALOG.filter(c => !gone.has(c.id)).map(c => c.id).concat(st.drawPile.reverse());
        st.discard = [top];
        st.currentColor = opts.color === undefined ? engine.getCard(top).color : opts.color;
        st.direction = opts.direction || 1;
        st.pendingDraw = opts.pending || 0;
        st.pendingKind = opts.pending ? (opts.pendingKind || 'd2') : null;
        st.fx = [];
        st.fxSeq = Sim.seq = (Sim.seq || 0) + 1000; // หน้าเว็บจำ seq ล่าสุด — โต๊ะใหม่ต้องเริ่มสูงกว่าเดิม
        this.setTurn(opts.turn || 0);
        this.sent = [];
        this.latency = 0;
    }
    setTurn(index) {
        const st = this.state;
        st.turnSeq = (st.turnSeq || 0) + 1;
        st.turn = { playerId: st.seats[index].playerId, drawnCardId: null, startedAt: Date.now(), seq: st.turnSeq };
        st.phaseEndsAt = Date.now() + 30000;
        st.step = (st.step || 0) + 1;
    }
    get hand() { return this.state.seats[0].hand; }
    view() { return JSON.parse(JSON.stringify(engine.buildClientState(this.room, this.me))); }
    run(ev, p, playerId) {
        const id = playerId || this.me;
        const ctx = { turnSeq: p && p.turnSeq };
        if (ev === 'colorcards_play') engine.playCard(this.room, id, p, ctx);
        else if (ev === 'colorcards_draw') engine.drawCard(this.room, id, ctx);
        else if (ev === 'colorcards_pass') engine.passTurn(this.room, id, ctx);
        else if (ev === 'colorcards_call') engine.callLast(this.room, id);
        else if (ev === 'colorcards_catch') engine.catchPlayer(this.room, id, p && p.targetId);
        else if (ev === 'colorcards_nextRound') engine.nextRound(this.room, id);
        else if (ev === 'colorcards_ready') engine.readyNextRound(this.room, id);
        else if (ev === 'colorcards_end') engine.endGame(this.room, id);
    }
}

/** ต้องเรียกก่อน goto: ดัก io() เพื่อคุม state ที่หน้าเว็บได้รับ */
async function install(page) {
    page.__sim = null;
    await page.exposeFunction('__simCmd', async (ev, payload) => {
        const sim = page.__sim;
        if (!sim) return { success: false, error: 'no sim' };
        if (ev !== 'colorcards_requestState') sim.sent.push({ ev, payload });
        if (sim.latency) await new Promise(r => setTimeout(r, sim.latency));
        try {
            if (ev !== 'colorcards_requestState') sim.run(ev, payload);
            await push(page);
            return { success: true };
        } catch (e) { return { success: false, error: e.message }; }
    });
    await page.addInitScript(() => {
        let real;
        Object.defineProperty(window, 'io', {
            configurable: true,
            get() { return real; },
            set(orig) {
                if (real) { real = orig; return; } // layout.ejs ห่อ io() อีกชั้น: ตัวดักของเราอยู่ข้างในแล้ว
                real = Object.assign(function(...a) {
                    const s = orig(...a);
                    window.__sock = s;
                    const emit = s.emit.bind(s);
                    const on = s.on.bind(s);
                    s.emit = function(ev, ...args) {
                        if (window.__simOn && /^colorcards_/.test(ev) && !/admin/.test(ev)) {
                            const cb = typeof args[args.length - 1] === 'function' ? args.pop() : null;
                            window.__simCmd(ev, args[0] || {}).then(r => { if (cb) cb(r); });
                            return s;
                        }
                        return emit(ev, ...args);
                    };
                    s.on = function(ev, fn) {
                        if (ev === 'colorcardsState') { window.__render = fn; return on(ev, st => { if (!window.__simOn) fn(st); }); }
                        if (/^(gameStarting|redirectToLobby|returnToLobby|restartGame)$/.test(ev)) return on(ev, d => { if (!window.__simOn) fn(d); });
                        return on(ev, fn);
                    };
                    return s;
                }, orig);
            }
        });
    });
}
async function push(page) {
    const view = page.__sim.view();
    await page.evaluate(st => { window.__simOn = true; window.__render(st); }, view);
}
async function attach(page, opts) {
    page.__sim = new Sim({ ...opts, turn: 1, pending: 0 }); // ล้างไพ่ที่เลือกค้างจากโต๊ะก่อน
    await push(page);
    page.__sim = new Sim(opts);
    await push(page);
    return page.__sim;
}
module.exports = { Sim, install, attach, push, engine };

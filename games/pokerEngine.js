/**
 * ห้าใบเก / สี่ใบเก — กติกาเก้าเก (กองกลาง ไม่มีเจ้ามือ ทุกคนวางค่าต๋งก่อนแจก)
 * ห้าใบ: แจก 5 ทิ้ง 2 ("บางวงแจก 5 เอาออก 2") → ลงชิปรอบเดียว → วัด 3 ใบ
 * สี่ใบ: แจก 4 ทิ้ง 2 → ลงชิปรอบแรก (2 ใบ) → แจกใบที่ 3 → ลงชิปอีกรอบ → วัด
 *   แบบ "2ใบเก" ของวงไทย: แจก 2 ใบเกกันก่อน แล้วเรียกใบที่ 3 · ใบที่ 3 คว่ำ (ค่าเริ่มต้น) หรือหงาย ตามตั้งค่าห้อง
 */

const walletManager = require('../managers/walletManager');
const { avatarImageField } = require('../public/js/playerAvatar');
const {
    CARD_BACK,
    CATEGORY,
    describeCard,
    buildDeck,
    shuffle,
    parseCardId,
    evaluateHand,
    bestThreeFrom,
    rankGuideForClient
} = require('./pokerHands');

const SELECT_MS = Number(process.env.POKER_SELECT_MS) || 30000;
const CASH_BET_MS = Number(process.env.POKER_BET_MS) || 20000;
const FUN_BET_MS = Number(process.env.POKER_FUN_BET_MS) || 20000;
const DEAL3_MS = Number(process.env.POKER_DEAL3_MS) || 2800;
const REVEAL_MS = Number(process.env.POKER_REVEAL_MS) || 7500;
const BETWEEN_MS = Number(process.env.POKER_BETWEEN_MS) || 8000;
const OFFLINE_GRACE_MS = Number.isFinite(Number(process.env.POKER_OFFLINE_GRACE_MS))
    ? Number(process.env.POKER_OFFLINE_GRACE_MS)
    : 10000;
const FUN_STACK = 10000;
const DEFAULT_ANTE = 500;

const VARIANT_META = {
    poker5: {
        id: 'poker5',
        kind: 'three',
        label: 'ไพ่ 5 ใบ',
        description: 'ได้ 5 ทิ้ง 2 ลงชิปรอบเดียว แล้วเปิด 3 ใบเทียบ — 2–10 คน',
        dealCount: 5,
        selectCount: 2,
        selectMode: 'discard',
        keepCount: 3,
        hasThird: false,
        minPlayers: 2,
        maxPlayers: 10
    },
    poker4: {
        id: 'poker4',
        kind: 'three',
        label: 'สี่ใบเก',
        description: 'ได้ 4 ทิ้ง 2 ลงชิป แล้วได้ใบที่ 3 ลงชิปอีกรอบ ค่อยเปิดเทียบ — 2–10 คน',
        dealCount: 4,
        selectCount: 2,
        selectMode: 'discard',
        keepCount: 2,
        hasThird: true,
        minPlayers: 2,
        maxPlayers: 10
    }
};

// ใบที่ 3 ของสี่ใบเก: 'down' คว่ำ เห็นเองคนเดียว (วงจริง) · 'up' หงายให้ทั้งโต๊ะเห็น
function thirdCardMode(room) {
    // เริ่มโต๊ะแล้วใช้ค่าที่จดไว้ตอนเริ่ม (แก้ห้องกลางเกมไม่เปลี่ยนกติกามือที่เล่นอยู่) · ยังไม่เริ่มใช้ค่าห้อง
    const started = Number(room?.gameState?.handNumber) > 0;
    const value = started ? room.gameState.thirdCard : room?.settings?.pokerThirdCard;
    return value === 'up' ? 'up' : 'down';
}

function variantOf(room) {
    const mode = room?.settings?.gameMode || room?.gameState?.mode;
    return VARIANT_META[mode] || VARIANT_META.poker5;
}

function createInitialState(variantId = 'poker5') {
    const meta = VARIANT_META[variantId] || VARIANT_META.poker5;
    return {
        mode: meta.id,
        status: 'waiting',
        phase: 'lobby',
        tableType: 'fun',
        ante: DEFAULT_ANTE,
        players: [],
        deck: [],
        board: [],
        pot: 0,
        pots: [],
        deadMoney: [],
        pendingRefunds: {},
        currentBet: 0,
        raiseCount: 0,
        street: 0,
        thirdCard: 'down',
        toActPlayerId: null,
        dealerIndex: 0,
        handNumber: 0,
        history: [],
        handLog: [],
        sessionNet: {},
        standings: null,
        lastResult: null,
        winner: null,
        phaseEndsAt: null,
        statsRecordedAt: null,
        adminPeekIds: [],
        fxSeq: 0,
        fx: []
    };
}

const SAY_TEXT = {
    fold: 'หมอบ',
    check: 'ผ่าน',
    call: 'ตาม',
    bet: 'สู้',
    raise: 'เกทับ',
    allin: 'หมดหน้าตัก'
};

function pushSay(room, player, verb, extra) {
    const base = SAY_TEXT[verb] || verb;
    const text = extra ? `${base} ${extra}` : base;
    player.lastSay = text;
    pushFx(room, { kind: 'say', fromId: player.playerId, text });
    player.lastSaySeq = room.gameState.fxSeq || 0;
}

function pushFx(room, event) {
    const state = room.gameState;
    state.fxSeq = (state.fxSeq || 0) + 1;
    state.fx = [...(state.fx || []), { seq: state.fxSeq, ...event }].slice(-16);
}

function pushHistory(room, icon, text, kind = null) {
    room.gameState.history = [
        { icon, text, kind, at: new Date().toISOString() },
        ...(room.gameState.history || [])
    ].slice(0, 40);
}

const HAND_LOG_MAX = 30;

/** บันทึกมือที่จบแล้วให้แผ่น "ประวัติ" — เปิดไพ่เฉพาะคนที่ถึงเปิดเทียบ (show) · คนหมอบ/ไพ่ที่ไม่เคยเปิด ห้ามลงบันทึก */
function recordHandLog(room, { foldWin, winners, handName, pot, payouts, show }) {
    const state = room.gameState;
    const nets = (state.players || [])
        .map(player => ({
            playerId: player.playerId,
            name: player.name,
            net: (Number(payouts[player.playerId]) || 0) - (Number(player.committed) || 0),
            took: (Number(player.committed) || 0) > 0 || (Number(payouts[player.playerId]) || 0) > 0
        }))
        .filter(row => row.took)
        .map(({ playerId, name, net }) => ({ playerId, name, net }));
    state.sessionNet = state.sessionNet || {};
    nets.forEach(row => {
        const rec = state.sessionNet[row.playerId] || { playerId: row.playerId, name: row.name, net: 0, hands: 0, wins: 0 };
        rec.name = row.name;
        rec.net += row.net;
        rec.hands += 1;
        if (winners.some(w => w.playerId === row.playerId)) rec.wins += 1;
        state.sessionNet[row.playerId] = rec;
    });
    state.handLog = [{
        hand: state.handNumber,
        foldWin: !!foldWin,
        winners: winners.map(w => ({ playerId: w.playerId, name: w.name, amount: w.amount })),
        handName: handName || null,
        pot,
        show: foldWin ? [] : show,
        nets
    }, ...(state.handLog || [])].slice(0, HAND_LOG_MAX);
}

function betClock(room) {
    return room.gameState.tableType === 'cash' ? CASH_BET_MS : FUN_BET_MS;
}

function setPhase(room, phase, durationMs) {
    room.gameState.phase = phase;
    room.gameState.phaseEndsAt = durationMs ? Date.now() + durationMs : null;
}

function createPlayerState(player) {
    return {
        playerId: player.playerId,
        name: player.playerName,
        color: player.color,
        avatar: player.avatar || '👤',
        avatarFrame: player.avatarFrame || 'none',
        ...avatarImageField(player),
        hand: [],
        kept: [],
        ready: false,
        discarded: [],
        sittingOut: false,
        folded: false,
        allIn: false,
        acted: false,
        streetBet: 0,
        committed: 0,
        lastSay: null,
        lastSaySeq: 0,
        upCard: null,
        stack: FUN_STACK,
        bestName: null
    };
}

function getPlayer(room, playerId) {
    return room.gameState.players.find(p => p.playerId === playerId) || null;
}

function seatedPlayers(room) {
    return room.gameState.players.filter(p => !p.sittingOut);
}

function livePlayers(room) {
    return seatedPlayers(room).filter(p => !p.folded);
}

function isBotId(playerId) {
    return String(playerId || '').startsWith('bot_');
}

function liveRoomIds(room) {
    return new Set((room.players || []).map(player => player.playerId).filter(Boolean));
}

function pruneAbsentPlayers(room) {
    const state = room.gameState;
    const liveIds = liveRoomIds(room);
    const handOpen = (Number(state.pot) || 0) > 0;
    state.players = (state.players || []).filter(player => {
        if (liveIds.has(player.playerId)) return true;
        // คนออกกลางมือ: ชิปที่ลงไว้ยังอยู่ในกอง (เงินตาย)
        if (handOpen && Number(player.committed) > 0) {
            state.deadMoney = [...(state.deadMoney || []), Number(player.committed)];
        }
        return false;
    });
    if (state.players.length) {
        state.dealerIndex = ((state.dealerIndex % state.players.length) + state.players.length) % state.players.length;
    } else {
        state.dealerIndex = 0;
    }
}

// คนหลุด (ไม่มี socket และหลุดเกินช่วงผ่อนผัน) ไม่ต้องจ่ายค่าวางกอง/ไม่ได้ไพ่มือนั้น — กลับมาเล่นเองมือถัดไปเมื่อต่อใหม่
function isOfflineSeat(room, playerId) {
    if (isBotId(playerId)) return false;
    const roomPlayer = (room.players || []).find(player => player.playerId === playerId);
    if (!roomPlayer || roomPlayer.socketId || !roomPlayer.disconnectedAt) return false;
    const since = new Date(roomPlayer.disconnectedAt).getTime();
    if (!Number.isFinite(since)) return true;
    return Date.now() - since >= OFFLINE_GRACE_MS;
}

function syncSeats(room) {
    pruneAbsentPlayers(room);
    const state = room.gameState;
    const seatedIds = new Set(state.players.map(player => player.playerId));
    (room.players || []).forEach(roomPlayer => {
        if (roomPlayer.playerId && !seatedIds.has(roomPlayer.playerId)) {
            state.players.push(createPlayerState(roomPlayer));
        }
    });
}

function finishTable(room, reason) {
    const state = room.gameState;
    const leftover = livePlayers(room);
    if (state.pot && leftover.length) {
        settlePots(room, null);
    } else {
        state.pot = 0;
    }
    state.phase = 'finished';
    state.status = 'poker_finished';
    state.phaseEndsAt = null;
    state.toActPlayerId = null;
    pushHistory(room, '🏁', reason || 'จบเกม');
    state.standings = Object.values(state.sessionNet || {})
        .map(rec => {
            const seat = (state.players || []).find(player => player.playerId === rec.playerId);
            return { playerId: rec.playerId, name: rec.name, net: rec.net, hands: rec.hands, wins: rec.wins, stack: seat ? seat.stack : null };
        })
        .sort((a, b) => (b.net - a.net) || (b.wins - a.wins));
    return state;
}

function pickDealerIndex(state, rotate) {
    const bots = state.players
        .map((player, index) => ({ player, index }))
        .filter(row => isBotId(row.player.playerId) && !row.player.sittingOut);
    if (!bots.length) {
        if (!rotate) return 0;
        return (state.dealerIndex + 1) % Math.max(1, state.players.length);
    }
    if (!rotate) return bots[0].index;
    const at = bots.findIndex(row => row.index === state.dealerIndex);
    return bots[((at < 0 ? 0 : at) + 1) % bots.length].index;
}

function resetRoomGame(room) {
    const meta = variantOf(room);
    const tableType = room.settings?.pokerTableType === 'cash' ? 'cash' : 'fun';
    const ante = Math.max(10, Number(room.settings?.pokerAnte) || DEFAULT_ANTE);
    return {
        ...createInitialState(meta.id),
        tableType,
        ante,
        thirdCard: room.settings?.pokerThirdCard === 'up' ? 'up' : 'down',
        players: room.players.map(createPlayerState),
        adminPeekIds: Array.isArray(room.gameState?.adminPeekIds) ? [...room.gameState.adminPeekIds] : []
    };
}

function setDiscarded(player, discardedIds) {
    player.discarded = discardedIds.slice();
    const dump = new Set(discardedIds);
    player.kept = player.hand.filter(id => !dump.has(id));
}

// ระยะห่างเลขสองใบสำหรับลุ้นเรียง — เอซนับได้ทั้งบน (Q-K-A) และล่าง (A-2-3)
function straightGap(left, right) {
    const high = Math.abs(left.straight - right.straight);
    const lowOf = card => (card.rank === 'A' ? 0 : card.straight);
    const low = (left.rank === 'A' || right.rank === 'A') ? Math.abs(lowOf(left) - lowOf(right)) : high;
    return Math.min(high, low);
}

function twoCardKeepScore(leftId, rightId) {
    const left = parseCardId(leftId);
    const right = parseCardId(rightId);
    if (left.rank === right.rank) return 8000 + left.trips;
    const suited = left.suit === right.suit;
    const gap = straightGap(left, right);
    const faces = (left.value >= 11 ? 1 : 0) + (right.value >= 11 ? 1 : 0);
    if (suited && gap === 1) return 5000 + Math.max(left.straight, right.straight);
    if (faces === 2) return 4200 + left.value + right.value;
    if (suited && gap === 2) return 3600 + Math.max(left.straight, right.straight);
    if (suited) return 2400 + Math.max(left.value, right.value);
    if (left.rank === 'A' || right.rank === 'A') return 1800 + Math.max(left.value, right.value);
    return left.value + right.value;
}

function bestTwoKeep(hand) {
    const cards = hand || [];
    let keepIds = cards.slice(0, 2);
    let best = -1;
    for (let i = 0; i < cards.length; i += 1) {
        for (let j = i + 1; j < cards.length; j += 1) {
            const score = twoCardKeepScore(cards[i], cards[j]);
            if (score > best) {
                best = score;
                keepIds = [cards[i], cards[j]];
            }
        }
    }
    return keepIds;
}

function keepHintIds(player, meta, phase) {
    if (!player) return [];
    if (player.kept && player.kept.length) return player.kept.slice();
    const hand = player.hand || [];
    if (phase === 'select' && hand.length && meta.keepCount === 2) return bestTwoKeep(hand);
    if (phase === 'select' && hand.length >= 3 && meta.keepCount === 3) {
        return (bestThreeFrom(hand).cards || []).slice();
    }
    return hand.slice();
}

function autoPick(player, meta) {
    if (meta.keepCount === 3) {
        const best = bestThreeFrom(player.hand);
        const keep = new Set(best.cards);
        setDiscarded(player, player.hand.filter(id => !keep.has(id)));
        player.kept = best.cards;
        return;
    }
    const keepIds = bestTwoKeep(player.hand || []);
    const keep = new Set(keepIds);
    setDiscarded(player, (player.hand || []).filter(id => !keep.has(id)));
}

function botSelectCards(player, meta) {
    autoPick(player, meta);
    return player.discarded.slice();
}

function walletStack(playerId) {
    return walletManager.publicWallet(playerId).balance;
}

// โต๊ะเงิน: ทุกชิปที่หักจากกระเป๋าเข้ามือนี้ถูกจดเป็น "เงินพัก" (escrow) ในแถวกระเป๋าเดียวกับยอดเงิน
// มือจบปกติ → ล้างเงินพัก (เงินไปกองแล้ว) · มือค้าง/ถูกยกเลิก/รีสตาร์ต → คืนเงินพักให้เจ้าของครั้งเดียว
function makeHandUid() {
    return `h${Date.now().toString(36)}${Math.random().toString(36).slice(2, 10)}`;
}

function noteEscrowHolder(state, playerId) {
    const ids = Array.isArray(state.escrowIds) ? state.escrowIds : [];
    if (!ids.includes(playerId)) ids.push(playerId);
    state.escrowIds = ids;
}

function settleHandEscrow(room) {
    const state = room.gameState;
    if (state.tableType !== 'cash' || !state.handUid) return;
    (state.escrowIds || []).forEach(playerId => walletManager.settleEscrow(playerId, state.handUid));
}

function takeChips(room, player, amount) {
    const want = Math.max(0, Math.floor(Number(amount) || 0));
    if (want <= 0) return 0;
    const state = room.gameState;
    if (state.tableType === 'cash') {
        const have = walletStack(player.playerId);
        const take = Math.min(have, want);
        if (take) {
            walletManager.debit(player.playerId, take, 'poker-bet', { roomId: room.roomId, escrowKey: state.handUid });
            noteEscrowHolder(state, player.playerId);
        }
        player.stack = walletStack(player.playerId);
        return take;
    }
    const take = Math.min(player.stack, want);
    player.stack -= take;
    return take;
}

function collectAnte(room) {
    const state = room.gameState;
    seatedPlayers(room).forEach(player => {
        if (state.tableType === 'cash' && !walletManager.canAfford(player.playerId, state.ante)) {
            player.sittingOut = true;
        }
    });
    const paying = seatedPlayers(room);
    if (paying.length < 2) return false;

    if (state.tableType !== 'cash') {
        paying.forEach(player => {
            if (Number(player.stack) < state.ante) player.stack = FUN_STACK;
        });
    } else {
        paying.forEach(player => { player.stack = walletStack(player.playerId); });
    }

    state.pot = 0;
    paying.forEach(player => {
        const taken = takeChips(room, player, state.ante);
        player.committed = (Number(player.committed) || 0) + taken;
        state.pot += taken;
        if (player.stack <= 0) player.allIn = true;
    });
    return paying.length >= 2;
}

function giveChips(room, player, amount, reason) {
    const value = Math.max(0, Math.floor(Number(amount) || 0));
    if (!value || !player) return 0;
    if (room.gameState.tableType === 'cash') {
        // คืนส่วนที่ไม่มีใครตาม = ถอนออกจากเงินพักมือนี้ด้วย (ยังเป็นเงินของเจ้าของเอง)
        const release = reason === 'poker-refund';
        walletManager.credit(player.playerId, value, reason, {
            roomId: room.roomId,
            bypassCap: true,
            escrowKey: release ? room.gameState.handUid : null,
            escrowRelease: release
        });
        player.stack = walletStack(player.playerId);
    } else {
        player.stack += value;
    }
    return value;
}

// ทุกยอดที่ลงกองมือนี้ (รวมคนหมอบ/คนออกไปแล้ว) — คนหมอบยังนับเงินแต่ไม่มีสิทธิ์กินกอง
function potContributions(room) {
    const state = room.gameState;
    const rows = (state.players || [])
        .map(player => ({
            player,
            amount: Math.max(0, Number(player.committed) || 0),
            eligible: !player.folded && !player.sittingOut
        }))
        .filter(row => row.amount > 0 || row.eligible);
    (state.deadMoney || []).forEach(amount => {
        const value = Math.max(0, Number(amount) || 0);
        if (value) rows.push({ player: null, amount: value, eligible: false });
    });
    return rows;
}

// คืนส่วนที่ไม่มีใครตามได้ (ยอดของคนลงสูงสุดที่เกินคนที่สองลงสูงสุด) ให้เจ้าของก่อนวัด/ก่อนกินกองหมอบ
function returnUncalled(room) {
    const state = room.gameState;
    const rows = potContributions(room).filter(row => row.amount > 0);
    if (!rows.length) return null;
    const sorted = rows.slice().sort((a, b) => b.amount - a.amount);
    const top = sorted[0];
    const second = sorted[1] ? sorted[1].amount : 0;
    const excess = top.amount - second;
    if (excess <= 0 || !top.player || !top.eligible) return null;
    const player = top.player;
    player.committed -= excess;
    player.streetBet = Math.max(0, (Number(player.streetBet) || 0) - excess);
    state.pot = Math.max(0, (Number(state.pot) || 0) - excess);
    giveChips(room, player, excess, 'poker-refund');
    if (player.stack > 0) player.allIn = false;
    const refunds = { ...(state.pendingRefunds || {}) };
    refunds[player.playerId] = (refunds[player.playerId] || 0) + excess;
    state.pendingRefunds = refunds;
    pushHistory(room, '↩️', `คืน ${excess} ให้ ${player.name} (ไม่มีใครตาม)`);
    return { playerId: player.playerId, amount: excess };
}

// แบ่งกองหลัก/กองข้างตามยอดที่แต่ละคนลงรวมทั้งมือ
function buildPots(room) {
    const state = room.gameState;
    const rows = potContributions(room);
    const levels = [...new Set(rows.filter(row => row.eligible && row.amount > 0).map(row => row.amount))]
        .sort((a, b) => a - b);
    const pots = [];
    let prev = 0;
    levels.forEach(level => {
        const amount = rows.reduce((sum, row) => sum + Math.max(0, Math.min(row.amount, level) - prev), 0);
        const eligible = rows.filter(row => row.eligible && row.amount >= level).map(row => row.player);
        if (amount > 0) pots.push({ amount, eligible });
        prev = level;
    });
    // ยอดเกินระดับสูงสุดของคนที่ยังอยู่ (เงินตายจากคนหมอบ) + ส่วนต่างเก่า ให้เข้ากองสุดท้าย
    const counted = pots.reduce((sum, pot) => sum + pot.amount, 0);
    const diff = (Number(state.pot) || 0) - counted;
    if (diff > 0) {
        if (pots.length) {
            pots[pots.length - 1].amount += diff;
        } else {
            const eligible = rows.filter(row => row.eligible).map(row => row.player);
            if (eligible.length) pots.push({ amount: diff, eligible });
        }
    }
    return pots;
}

function seatOrderFromButton(room, players) {
    const state = room.gameState;
    const n = state.players.length || 1;
    const dealer = Number(state.dealerIndex) || 0;
    const distance = player => {
        const index = state.players.indexOf(player);
        return index < 0 ? n : ((index - dealer - 1 + n) % n);
    };
    return players.slice().sort((a, b) => distance(a) - distance(b));
}

// จ่ายทุกกอง: scoreOf(player) → คะแนน (สูงชนะ) ; เสมอแบ่งเท่า เศษให้คนแรกนับตามเข็มจากคนแจก
function settlePots(room, scoreOf) {
    const state = room.gameState;
    returnUncalled(room);
    const pots = buildPots(room);
    const payouts = {};
    const potRows = pots.map((pot, index) => {
        const scored = pot.eligible.map(player => ({ player, score: scoreOf ? scoreOf(player) : 0 }));
        const best = Math.max(...scored.map(row => row.score));
        const winners = seatOrderFromButton(room, scored.filter(row => row.score === best).map(row => row.player));
        const share = Math.floor(pot.amount / winners.length);
        const odd = pot.amount - share * winners.length;
        const shares = winners.map((player, i) => {
            const amount = share + (i < odd ? 1 : 0);
            payouts[player.playerId] = (payouts[player.playerId] || 0) + amount;
            return { playerId: player.playerId, name: player.name, amount };
        });
        return {
            kind: index === 0 ? 'main' : 'side',
            amount: pot.amount,
            eligibleIds: pot.eligible.map(player => player.playerId),
            winnerIds: winners.map(player => player.playerId),
            shares
        };
    });
    Object.keys(payouts).forEach(playerId => {
        giveChips(room, getPlayer(room, playerId), payouts[playerId], 'poker-pot');
    });
    // จ่ายกองครบแล้วในจังหวะเดียวกัน (sync) → ล้างเงินพักของทุกคนที่ลงมือนี้ รวมคนที่ออกไปแล้ว
    settleHandEscrow(room);
    const paid = potRows.reduce((sum, pot) => sum + pot.amount, 0);
    const refunds = state.pendingRefunds || {};
    state.pendingRefunds = {};
    state.pot = 0;
    state.pots = potRows;
    return { paid, pots: potRows, payouts, refunds };
}

function resetHandFlags(player) {
    player.hand = [];
    player.kept = [];
    player.discarded = [];
    player.ready = false;
    player.folded = false;
    player.allIn = false;
    player.acted = false;
    player.streetBet = 0;
    player.committed = 0;
    player.lastSay = null;
    player.lastSaySeq = 0;
    player.upCard = null;
    player.bestName = null;
}

function dealHands(room) {
    const meta = variantOf(room);
    const state = room.gameState;
    state.deck = shuffle(buildDeck());
    state.board = [];
    seatedPlayers(room).forEach(player => {
        // ค่าวางกองถูกเก็บก่อนแจก — อย่าล้างยอดที่ลงไว้/สถานะหมดหน้าตัก ไม่งั้นกองข้างคิดผิด
        const committed = Number(player.committed) || 0;
        const allIn = !!player.allIn;
        resetHandFlags(player);
        player.committed = committed;
        player.allIn = allIn;
        for (let i = 0; i < meta.dealCount; i += 1) {
            player.hand.push(state.deck.pop());
        }
    });
}

function startHand(room) {
    const meta = variantOf(room);
    const state = room.gameState;
    syncSeats(room);
    state.players.forEach(player => {
        player.sittingOut = isOfflineSeat(room, player.playerId);
        resetHandFlags(player);
    });
    state.deadMoney = [];
    state.pendingRefunds = {};
    state.pots = [];
    state.handUid = makeHandUid();
    state.escrowIds = [];
    if (state.players.length < 2 || !collectAnte(room)) {
        return finishTable(room, 'เหลือผู้เล่นหรือชิปไม่พอเริ่มรอบนี้ — จบเกม');
    }
    state.handNumber += 1;
    state.lastResult = null;
    state.winner = null;
    state.statsRecordedAt = null;
    state.board = [];
    state.currentBet = 0;
    state.raiseCount = 0;
    state.street = 0;
    state.toActPlayerId = null;
    dealHands(room);
    setPhase(room, 'select', SELECT_MS);
    pushHistory(room, '🃏', `รอบที่ ${state.handNumber} — วางกองก่อนแจก ${state.ante} รวม ${state.pot}`, 'deal');
    pushFx(room, { kind: 'deal', count: meta.dealCount });
    return state;
}

function startGame(room) {
    const meta = variantOf(room);
    const seated = (room.players || []).filter(p => p.socketId || p.playerId);
    if (seated.length < meta.minPlayers || seated.length > meta.maxPlayers) {
        throw new Error(`${meta.label}เล่นได้ ${meta.minPlayers}–${meta.maxPlayers} คน`);
    }
    const state = resetRoomGame(room);
    state.status = 'playing';
    state.dealerIndex = pickDealerIndex(state, false);
    room.gameState = state;
    startHand(room);
    return state;
}

function submitSelect(room, playerId, cardIds) {
    const meta = variantOf(room);
    const state = room.gameState;
    if (state.phase !== 'select') throw new Error('ยังไม่ถึงตาเลือกไพ่');
    const player = getPlayer(room, playerId);
    if (!player || player.sittingOut) throw new Error('คุณไม่ได้ลงรอบนี้');

    const chosen = Array.isArray(cardIds) ? cardIds.map(String) : [];
    if (chosen.length !== meta.selectCount) {
        throw new Error('เลือกไพ่ 2 ใบที่จะทิ้ง');
    }
    const hand = [...player.hand];
    chosen.forEach(cardId => {
        const index = hand.indexOf(cardId);
        if (index < 0) throw new Error('ไม่มีไพ่ใบนั้นในมือ');
        hand.splice(index, 1);
    });

    setDiscarded(player, chosen);
    player.ready = true;
    if (seatedPlayers(room).every(p => p.ready)) {
        return afterSelect(room);
    }
    return state;
}

function actorsLeft(room) {
    return livePlayers(room).filter(player => !player.allIn && player.stack > 0);
}

function streetComplete(room) {
    const live = livePlayers(room);
    if (live.length <= 1) return true;
    const actors = actorsLeft(room);
    if (!actors.length) return true;
    const currentBet = Number(room.gameState.currentBet) || 0;
    return actors.every(player => player.acted && player.streetBet === currentBet);
}

function nextActorAfter(room, fromIndex) {
    const state = room.gameState;
    const n = state.players.length;
    for (let i = 1; i <= n; i += 1) {
        const player = state.players[(fromIndex + i) % n];
        if (!player || player.sittingOut || player.folded || player.allIn || player.stack <= 0) continue;
        return player;
    }
    return null;
}

function playerIndex(room, playerId) {
    return room.gameState.players.findIndex(player => player.playerId === playerId);
}

function beginBetStreet(room) {
    const meta = variantOf(room);
    const state = room.gameState;
    state.street = (Number(state.street) || 0) + 1;
    state.currentBet = 0;
    state.raiseCount = 0;
    state.toActPlayerId = null;
    seatedPlayers(room).forEach(player => {
        player.acted = false;
        player.streetBet = 0;
        if (player.stack <= 0) player.allIn = true;
    });
    const first = nextActorAfter(room, state.dealerIndex);
    if (!first || streetComplete(room)) {
        return afterBet(room);
    }
    state.toActPlayerId = first.playerId;
    setPhase(room, 'bet', betClock(room));
    const label = !meta.hasThird
        ? 'ลงชิปรอบเดียว — สู้ ตาม เกทับ หมอบได้'
        : (state.street === 1 ? 'ลงชิปรอบแรก (2 ใบ) — สู้ ตาม เกทับ หมอบได้' : 'ลงชิปรอบสอง (ครบ 3 ใบ) — สู้ ตาม เกทับ หมอบได้');
    pushHistory(room, '🪙', label, 'bet');
    return state;
}

function afterSelect(room) {
    const meta = variantOf(room);
    seatedPlayers(room).forEach(player => {
        if (!player.ready) autoPick(player, meta);
        player.ready = true;
    });
    dumpDiscardsToBoard(room);
    pushFx(room, { kind: 'discard', fromIds: seatedPlayers(room).map(player => player.playerId) });
    pushHistory(room, '🂠', meta.hasThird ? 'ทิ้ง 2 ใบแล้ว — ลงชิปรอบแรกก่อนได้ใบที่ 3' : 'ทิ้ง 2 ใบแล้ว — ลงชิปก่อนเปิดเทียบ', 'discard');
    return beginBetStreet(room);
}

function reopenStreet(room, actor) {
    seatedPlayers(room).forEach(player => {
        player.acted = player.playerId === actor.playerId;
    });
}

function putStreetBet(room, player, amount) {
    const taken = takeChips(room, player, amount);
    player.streetBet += taken;
    player.committed = (Number(player.committed) || 0) + taken;
    room.gameState.pot += taken;
    if (taken > 0) {
        pushFx(room, { kind: 'chips', fromId: player.playerId, amount: taken });
    }
    if (player.stack <= 0) player.allIn = true;
    return taken;
}

function submitBet(room, playerId, action, amount) {
    const state = room.gameState;
    if (state.phase !== 'bet') throw new Error('ยังไม่ถึงตาเดิมพัน');
    const player = getPlayer(room, playerId);
    if (!player || player.sittingOut || player.folded) throw new Error('คุณไม่ได้ลงรอบนี้');
    if (state.toActPlayerId && state.toActPlayerId !== playerId) throw new Error('ยังไม่ถึงตาคุณ');
    if (player.allIn) throw new Error('หมดหน้าตักไปแล้ว');

    const verb = String(action || '').toLowerCase();
    const currentBet = Number(state.currentBet) || 0;
    const toCall = Math.max(0, currentBet - player.streetBet);
    const minRaiseTo = currentBet + state.ante;
    const want = Math.max(0, Math.floor(Number(amount) || 0));

    if (verb === 'fold') {
        player.folded = true;
        player.acted = true;
        pushSay(room, player, 'fold');
        pushHistory(room, '🏳️', `${player.name} หมอบ`);
    } else if (verb === 'check') {
        if (toCall > 0) throw new Error('มีคนสู้แล้ว ผ่านไม่ได้');
        player.acted = true;
        pushSay(room, player, 'check');
        pushHistory(room, '✓', `${player.name} ผ่าน`);
    } else if (verb === 'call') {
        if (toCall <= 0) {
            player.acted = true;
            pushSay(room, player, 'check');
        } else {
            const taken = putStreetBet(room, player, toCall);
            player.acted = true;
            if (taken < toCall) player.allIn = true;
            pushSay(room, player, taken < toCall ? 'allin' : 'call', taken);
            pushHistory(room, '🪙', `${player.name} ตาม ${taken}`);
        }
    } else if (verb === 'bet') {
        if (currentBet > 0) throw new Error('มีคนสู้แล้ว ใช้ตามหรือเกทับ');
        const betAmt = want || state.ante;
        if (betAmt < state.ante && betAmt < player.stack) throw new Error(`สู้ขั้นต่ำ ${state.ante}`);
        const taken = putStreetBet(room, player, betAmt);
        if (taken <= 0) throw new Error('ชิปไม่พอ');
        state.currentBet = player.streetBet;
        state.raiseCount = (Number(state.raiseCount) || 0) + 1;
        reopenStreet(room, player);
        player.acted = true;
        pushSay(room, player, player.allIn ? 'allin' : 'bet', taken);
        pushHistory(room, '🔥', `${player.name} สู้ ${taken}`);
    } else if (verb === 'raise') {
        if (currentBet <= 0) throw new Error('ยังไม่มีคนสู้ ใช้สู้ก่อน');
        const raiseTo = want || minRaiseTo;
        const need = raiseTo - player.streetBet;
        if (raiseTo < minRaiseTo && player.stack > need) throw new Error(`เกทับอย่างน้อยถึง ${minRaiseTo}`);
        if (need <= 0) throw new Error('ยอดเกทับต้องสูงกว่ายอดเดิมพันปัจจุบัน');
        const taken = putStreetBet(room, player, need);
        if (player.streetBet <= currentBet && !player.allIn) throw new Error('เกทับไม่ถึง');
        if (player.streetBet > currentBet) {
            state.currentBet = player.streetBet;
            state.raiseCount = (Number(state.raiseCount) || 0) + 1;
            reopenStreet(room, player);
        }
        player.acted = true;
        pushSay(room, player, player.allIn ? 'allin' : 'raise', player.streetBet);
        pushHistory(room, '🔥', `${player.name} เกทับเป็น ${player.streetBet}`);
        void taken;
    } else if (verb === 'allin') {
        const taken = putStreetBet(room, player, player.stack);
        player.allIn = true;
        player.acted = true;
        if (player.streetBet > currentBet) {
            state.currentBet = player.streetBet;
            state.raiseCount = (Number(state.raiseCount) || 0) + 1;
            reopenStreet(room, player);
        }
        pushSay(room, player, 'allin', taken);
        pushHistory(room, '💀', `${player.name} หมดหน้าตัก ${taken}`);
    } else {
        throw new Error('ทำรายการนี้ไม่ได้');
    }

    return continueBet(room, player);
}

function continueBet(room, lastActor) {
    const state = room.gameState;
    const live = livePlayers(room);
    if (live.length <= 1) {
        return awardFoldWin(room, live[0]);
    }
    if (streetComplete(room)) {
        return afterBet(room);
    }
    const from = lastActor ? playerIndex(room, lastActor.playerId) : state.dealerIndex;
    const next = nextActorAfter(room, from);
    if (!next) return afterBet(room);
    state.toActPlayerId = next.playerId;
    setPhase(room, 'bet', betClock(room));
    return state;
}

function awardFoldWin(room, winner) {
    const state = room.gameState;
    if (!winner) return finishTable(room, 'เหลือผู้เล่นไม่พอ — จบเกม');
    const settled = settlePots(room, null);
    const pot = settled.paid;
    winner.bestName = 'คนอื่นหมอบ';
    state.lastResult = {
        winners: [{ playerId: winner.playerId, name: winner.name, amount: settled.payouts[winner.playerId] || 0 }],
        pot,
        pots: settled.pots,
        payouts: settled.payouts,
        refunds: settled.refunds,
        handName: 'คนอื่นหมอบ',
        handTitle: 'คนอื่นหมอบ',
        show: []
    };
    state.winner = { playerId: winner.playerId, name: winner.name };
    state.toActPlayerId = null;
    recordHandLog(room, { foldWin: true, winners: state.lastResult.winners, handName: 'คนอื่นหมอบ', pot, payouts: settled.payouts, show: [] });
    pushHistory(room, '🏆', `${winner.name} กินกอง ${pot} เพราะคนอื่นหมอบ`, 'winner');
    pushFx(room, { kind: 'reveal', foldWin: true, winnerIds: [winner.playerId] });
    setPhase(room, 'reveal', REVEAL_MS);
    return state;
}

function dealThirdCard(room) {
    const state = room.gameState;
    const faceUp = thirdCardMode(room) === 'up';
    livePlayers(room).forEach(player => {
        if (player.upCard || (player.kept || []).length >= 3) return;
        const card = state.deck.length ? state.deck.pop() : null;
        if (!card) return;
        player.kept = [...(player.kept || []), card];
        player.upCard = card;
        player.hand = [...(player.kept || [])];
    });
    // ใบคว่ำ: เก็บไพ่ไว้ใน fx แต่ buildClientState ตัดให้แต่ละคนเห็นแค่ใบตัวเอง
    pushFx(room, {
        kind: 'deal3',
        faceUp,
        playerIds: livePlayers(room).map(player => player.playerId),
        ups: livePlayers(room).map(player => ({
            playerId: player.playerId,
            card: player.upCard ? describeCard(player.upCard) : null
        }))
    });
    pushHistory(room, '🂡', faceUp ? 'แจกใบที่ 3 หงาย — แล้วลงชิปอีกรอบ' : 'แจกใบที่ 3 คว่ำ (เห็นเองคนเดียว) — แล้วลงชิปอีกรอบ', 'deal');
}

function afterBet(room) {
    const meta = variantOf(room);
    const state = room.gameState;
    state.toActPlayerId = null;
    const live = livePlayers(room);
    if (live.length <= 1) {
        return awardFoldWin(room, live[0]);
    }
    // จบรอบเดิมพันแล้ว คืนส่วนที่ไม่มีใครตามก่อนแจกต่อ/เปิดไพ่
    returnUncalled(room);
    if (meta.hasThird && (Number(state.street) || 0) < 2) {
        dealThirdCard(room);
        setPhase(room, 'deal3', DEAL3_MS);
        return state;
    }
    return revealHands(room);
}

function dumpDiscardsToBoard(room) {
    const state = room.gameState;
    const dumped = new Set(state.board || []);
    seatedPlayers(room).forEach(player => {
        (player.discarded || []).forEach(cardId => {
            if (!dumped.has(cardId)) {
                state.board = [...(state.board || []), cardId];
                dumped.add(cardId);
            }
        });
    });
}

function revealHands(room) {
    const meta = variantOf(room);
    const state = room.gameState;
    dumpDiscardsToBoard(room);
    const live = livePlayers(room);
    if (live.length < 2) {
        return awardFoldWin(room, live[0]);
    }
    const results = live.map(player => {
        if (!player.kept?.length) autoPick(player, meta);
        const evaluated = evaluateHand(player.kept);
        player.bestName = evaluated.title || evaluated.categoryName;
        return { player, evaluated };
    });
    const best = Math.max(...results.map(row => row.evaluated.score));
    const scoreById = new Map(results.map(row => [row.player.playerId, row.evaluated.score]));
    const settled = settlePots(room, player => scoreById.has(player.playerId) ? scoreById.get(player.playerId) : -Infinity);
    const pot = settled.paid;
    // ผู้ชนะ = ใครก็ตามที่ได้เงินจากกองใดกองหนึ่ง (กองหลักหรือกองข้าง) เรียงตามยอดที่ได้
    const winners = results
        .map(row => row.player)
        .filter(player => (settled.payouts[player.playerId] || 0) > 0)
        .sort((a, b) => (settled.payouts[b.playerId] || 0) - (settled.payouts[a.playerId] || 0));
    if (!winners.length) {
        results.filter(row => row.evaluated.score === best).forEach(row => winners.push(row.player));
    }
    const names = winners.map(p => p.name).join(', ');
    const topWinner = winners[0];
    const top = results.find(row => row.player === topWinner) || results.find(row => row.evaluated.score === best);
    const handName = top?.evaluated.title || top?.evaluated.categoryName;
    state.lastResult = {
        winners: winners.map(p => ({ playerId: p.playerId, name: p.name, amount: settled.payouts[p.playerId] || 0 })),
        pot,
        pots: settled.pots,
        payouts: settled.payouts,
        refunds: settled.refunds,
        handName,
        handTitle: top?.evaluated.title || handName,
        show: results.map(row => ({
            playerId: row.player.playerId,
            name: row.player.name,
            hole: (row.player.hand || []).map(describeCard),
            cards: row.player.kept.map(describeCard),
            categoryName: row.evaluated.categoryName,
            title: row.evaluated.title || row.evaluated.categoryName,
            score: row.evaluated.score,
            won: (settled.payouts[row.player.playerId] || 0) > 0,
            amount: settled.payouts[row.player.playerId] || 0
        }))
    };
    state.winner = winners.length === 1
        ? { playerId: winners[0].playerId, name: winners[0].name }
        : { playerId: null, name: names };
    recordHandLog(room, {
        foldWin: false,
        winners: state.lastResult.winners,
        handName,
        pot,
        payouts: settled.payouts,
        show: results.map(row => ({
            playerId: row.player.playerId,
            name: row.player.name,
            title: row.evaluated.title || row.evaluated.categoryName,
            won: (settled.payouts[row.player.playerId] || 0) > 0,
            cards: row.player.kept.map(describeCard)
        }))
    });
    pushHistory(room, '🏆', `${names} ชนะด้วย${handName} กอง ${pot}`, 'winner');
    pushFx(room, {
        kind: 'reveal',
        winnerIds: winners.map(player => player.playerId),
        handTitle: handName
    });
    setPhase(room, 'reveal', REVEAL_MS);
    return state;
}

function finishReveal(room) {
    const state = room.gameState;
    if (state.phase !== 'reveal') return state;
    setPhase(room, 'between', BETWEEN_MS);
    return state;
}

function nextHand(room) {
    const state = room.gameState;
    if (state.phase !== 'between' && state.phase !== 'reveal') {
        throw new Error('ยังไม่จบรอบ');
    }
    state.dealerIndex = pickDealerIndex(state, true);
    return startHand(room);
}

// หมดเวลาลงชิป: ยังไม่มีใครสู้ (ผ่านได้ฟรี) = ผ่านให้ · มียอดต้องตาม = หมอบ
function autoCheckOrFold(room, player) {
    if (!player || player.folded || player.allIn) return room.gameState;
    const state = room.gameState;
    const toCall = Math.max(0, (Number(state.currentBet) || 0) - (Number(player.streetBet) || 0));
    try {
        return submitBet(room, player.playerId, toCall > 0 ? 'fold' : 'check');
    } catch (error) {
        player.folded = true;
        player.acted = true;
        pushSay(room, player, 'fold');
        return continueBet(room, player);
    }
}

function autoResolvePhase(room) {
    const state = room.gameState;
    if (!state || state.phase === 'finished' || state.phase === 'lobby') return state;
    if (state.phaseEndsAt && Date.now() < state.phaseEndsAt) return state;

    if (state.phase === 'select') return afterSelect(room);
    if (state.phase === 'bet') {
        const actor = getPlayer(room, state.toActPlayerId);
        return autoCheckOrFold(room, actor);
    }
    // สี่ใบเก: หลังแจกใบที่ 3 ลงชิปอีกรอบ (ทุกคนหมดหน้าตักแล้ว beginBetStreet จะเปิดวัดเลย)
    if (state.phase === 'deal3') return beginBetStreet(room);
    if (state.phase === 'reveal') return finishReveal(room);
    if (state.phase === 'between') return startHand(room);
    return state;
}

function botStyle(playerId) {
    let hash = 2166136261;
    const text = String(playerId || '');
    for (let i = 0; i < text.length; i += 1) {
        hash ^= text.charCodeAt(i);
        hash = Math.imul(hash, 16777619);
    }
    const n = hash >>> 0;
    return {
        tight: 0.94 + (n % 19) / 90,
        aggro: 0.78 + ((n >>> 8) % 23) / 55
    };
}

function twoCardScore(cardIds) {
    const cards = (cardIds || []).map(parseCardId);
    if (cards.length < 2) return 4;
    const left = cards[0];
    const right = cards[1];
    const suited = left.suit === right.suit;
    const pair = left.rank === right.rank;
    const gap = straightGap(left, right);
    const faces = (left.value >= 11 ? 1 : 0) + (right.value >= 11 ? 1 : 0);
    const point = (left.point + right.point) % 10;
    let score = 10 + point * 3;
    if (pair) {
        const tripsHigh = left.rank === '3' ? 14 : Math.max(left.point, 4);
        score = Math.max(score, 56 + tripsHigh);
    }
    if (faces === 2) score = Math.max(score, suited ? 58 : 46);
    if (suited && gap === 1) score = Math.max(score, 54);
    if (suited && gap === 2) score = Math.max(score, 44);
    if (suited) score = Math.max(score, 28 + Math.max(left.value, right.value) * 0.5);
    if (point >= 8) score = Math.max(score, 36 + point * 2);
    if (point === 9) score = Math.max(score, 52);
    return Math.max(4, Math.min(90, Math.round(score)));
}

function threeCardScore(ev) {
    if (!ev) return 4;
    if (ev.category === CATEGORY.TRIPS) {
        const rank = ev.parsed && ev.parsed[0] ? ev.parsed[0].rank : '';
        return rank === '3' ? 100 : 94;
    }
    if (ev.category === CATEGORY.STRAIGHT_FLUSH) return 90;
    if (ev.category === CATEGORY.SEAN) return 84;
    if (ev.category === CATEGORY.STRAIGHT) return 74;
    if (ev.category === CATEGORY.FLUSH) return 64;
    const point = Math.max(0, Math.min(9, Number(ev.point) || 0));
    return [4, 8, 12, 16, 20, 26, 34, 44, 52, 58][point];
}

function botHandScore(player) {
    const cards = (player.kept && player.kept.length) ? player.kept : (player.hand || []);
    if (cards.length >= 3) {
        const ev = cards.length === 3 ? evaluateHand(cards) : bestThreeFrom(cards);
        return threeCardScore(ev);
    }
    if (cards.length >= 2) return twoCardScore(cards.slice(0, 2));
    return 4;
}

function botEquity(score, liveCount) {
    const raw = Math.max(0.02, Math.min(0.99, Number(score) / 100));
    const others = Math.max(0, Number(liveCount) || 1) - 1;
    return Math.max(0.015, raw / (1 + others * (1 - raw) * 0.62));
}

function botRaiseTo(state, player, score) {
    const currentBet = Number(state.currentBet) || 0;
    const minRaiseTo = currentBet + state.ante;
    const cap = player.streetBet + player.stack;
    const extra = score >= 88 ? state.ante * 4 : (score >= 74 ? state.ante * 2 : state.ante);
    return Math.max(minRaiseTo, Math.min(cap, currentBet + extra));
}

function botBetAction(room, player) {
    const state = room.gameState;
    const toCall = Math.max(0, (Number(state.currentBet) || 0) - player.streetBet);
    const minBet = state.ante;
    const minRaiseTo = (Number(state.currentBet) || 0) + minBet;
    const maxRaiseTo = player.streetBet + player.stack;
    const live = livePlayers(room).length;
    const raises = Number(state.raiseCount) || 0;
    const style = botStyle(player.playerId);
    const score = botHandScore(player);
    const equity = botEquity(score, live) / style.tight;
    const pot = Math.max(1, Number(state.pot) || minBet);
    const required = toCall > 0 ? toCall / (pot + toCall) : 0;
    const multiway = Math.max(0, live - 2);
    const margin = 1.06 + multiway * 0.05 + raises * 0.16;
    const canRaise = maxRaiseTo >= minRaiseTo && player.stack > toCall + minBet;
    const monster = score >= 74;
    const premium = score >= 84;

    if (toCall <= 0) {
        const openLine = 46 + multiway * 3.2 - style.aggro * 6;
        if (score >= openLine && player.stack >= minBet) {
            const amount = score >= 74
                ? Math.min(player.stack, minBet * (premium ? 3 : 2))
                : minBet;
            return { action: 'bet', amount };
        }
        if (live <= 3 && score <= 18 && player.stack >= minBet && Math.random() < 0.07 * style.aggro) {
            return { action: 'bet', amount: minBet };
        }
        return { action: 'check' };
    }

    if (equity < required * margin) {
        return { action: 'fold' };
    }
    if (toCall >= player.stack) {
        return equity >= 0.34 || monster ? { action: 'allin' } : { action: 'fold' };
    }

    const wantRaise = (premium && raises < 3)
        || (monster && raises < 2 && live <= 6)
        || (score >= 64 && raises === 0 && live <= 4 && style.aggro > 1 && Math.random() < 0.35);
    if (wantRaise && canRaise) {
        return { action: 'raise', amount: botRaiseTo(state, player, score) };
    }
    return { action: 'call' };
}

function playBotTurns(room) {
    const state = room.gameState;
    const meta = variantOf(room);
    if (!state || state.status !== 'playing') return false;
    const bots = seatedPlayers(room).filter(player => isBotId(player.playerId));
    let acted = false;

    if (state.phase === 'select') {
        bots.filter(player => !player.ready).forEach(player => {
            try {
                submitSelect(room, player.playerId, botSelectCards(player, meta));
                acted = true;
            } catch (error) {
                // เฟสเปลี่ยนระหว่างลูปได้
            }
        });
        return acted;
    }

    if (state.phase === 'bet') {
        const actor = getPlayer(room, state.toActPlayerId);
        if (!actor || !isBotId(actor.playerId) || actor.folded || actor.allIn) return false;
        try {
            const choice = botBetAction(room, actor);
            submitBet(room, actor.playerId, choice.action, choice.amount);
            acted = true;
        } catch (error) {
            try {
                autoCheckOrFold(room, actor);
                acted = true;
            } catch (standError) {
                // เฟสจบแล้ว
            }
        }
    }

    return acted;
}

function handlePlayerLeft(room, playerId) {
    const state = room.gameState;
    const player = getPlayer(room, playerId);
    if (player) {
        player.sittingOut = true;
        player.folded = true;
        player.ready = true;
        player.acted = true;
        pushHistory(room, '🚪', `${player.name} ออกจากรอบนี้`);
    }

    const inHand = ['select', 'bet', 'deal3', 'reveal'].includes(state.phase);
    const alive = livePlayers(room);

    if (inHand && alive.length < 2) {
        if (alive[0]) awardFoldWin(room, alive[0]);
        pruneAbsentPlayers(room);
        if (state.players.length < 2) {
            return finishTable(room, 'เหลือผู้เล่นไม่พอ — จบเกม');
        }
        if (state.phase !== 'finished') setPhase(room, 'between', BETWEEN_MS);
        return state;
    }

    pruneAbsentPlayers(room);

    if (state.players.length < 2) {
        return finishTable(room, 'เหลือผู้เล่นไม่พอ — จบเกม');
    }
    if (state.phase === 'select' && seatedPlayers(room).every(p => p.ready)) return afterSelect(room);
    if (state.phase === 'bet' && (streetComplete(room) || livePlayers(room).length <= 1)) {
        return continueBet(room, player);
    }
    if (state.phase === 'bet' && state.toActPlayerId === playerId) {
        return continueBet(room, player);
    }
    return state;
}

function getAvailableActions(room, viewerPlayerId) {
    const meta = variantOf(room);
    const state = room.gameState;
    const player = getPlayer(room, viewerPlayerId);
    const currentBet = Number(state.currentBet) || 0;
    const streetBet = player ? Number(player.streetBet) || 0 : 0;
    const toCall = player ? Math.max(0, currentBet - streetBet) : 0;
    const isTurn = !!(player && state.phase === 'bet' && state.toActPlayerId === viewerPlayerId && !player.folded && !player.allIn);
    const base = {
        canSelect: false,
        canCheck: false,
        canBet: false,
        canCall: false,
        canRaise: false,
        canFold: false,
        canAllIn: false,
        canNext: false,
        selectCount: meta.selectCount || 0,
        selectMode: meta.selectMode || 'discard',
        callAmount: toCall,
        minBet: state.ante,
        maxBet: player ? player.stack : 0,
        minRaiseTo: currentBet + state.ante,
        maxRaiseTo: player ? player.streetBet + player.stack : 0,
        currentBet,
        streetBet,
        toAct: isTurn,
        kind: meta.kind
    };
    if (!player || player.sittingOut) return base;
    if (state.phase === 'between') return { ...base, canNext: true };
    if (state.phase === 'select') {
        return { ...base, canSelect: !player.ready };
    }
    if (!isTurn) return base;
    const canPay = player.stack > 0;
    const minRaiseTo = currentBet + state.ante;
    return {
        ...base,
        maxBet: player.stack,
        maxRaiseTo: player.streetBet + player.stack,
        canCheck: toCall === 0,
        canBet: toCall === 0 && player.stack >= state.ante,
        canCall: toCall > 0 && player.stack > 0,
        canRaise: currentBet > 0 && player.stack > toCall && (player.streetBet + player.stack) >= minRaiseTo,
        canFold: true,
        canAllIn: canPay
    };
}

function peekHandInfoFrom(source, folded) {
    if (folded) return { title: 'หมอบ', categoryName: 'หมอบ', rank: 'หมอบ' };
    if (!Array.isArray(source) || source.length < 2) return { title: null, categoryName: null, rank: null };
    try {
        const evaluated = evaluateHand(source);
        const categoryName = evaluated.categoryName || null;
        const title = evaluated.title || categoryName || null;
        let rank = categoryName;
        if (categoryName === 'ตอง' || categoryName === 'เรียงสี' || categoryName === 'เซียน' || categoryName === 'เรียง' || categoryName === 'สี') {
            rank = categoryName;
        } else if (categoryName === 'รอใบที่ 3' || categoryName === 'แต้ม') {
            const m = String(title || '').match(/(\d+)/);
            rank = m ? `${m[1]} แต้ม` : 'แต้ม';
        } else if (categoryName === 'หมอบ') {
            rank = 'หมอบ';
        } else {
            rank = title || categoryName;
        }
        return { title, categoryName, rank };
    } catch (err) {
        return { title: null, categoryName: null, rank: null };
    }
}

function buildClientState(room, viewerPlayerId) {
    const meta = variantOf(room);
    const state = room.gameState || createInitialState(meta.id);
    const viewer = getPlayer(room, viewerPlayerId);
    const wallet = viewerPlayerId ? walletManager.publicWallet(viewerPlayerId) : null;
    const peekEnabled = Array.isArray(state.adminPeekIds) && state.adminPeekIds.includes(viewerPlayerId);
    const hintIds = keepHintIds(viewer, meta, state.phase);
    const liveEval = hintIds.length >= 2 ? evaluateHand(hintIds) : null;
    const discardCount = (state.players || []).reduce((sum, player) => sum + (player.discarded || []).length, 0);
    const toActName = getPlayer(room, state.toActPlayerId)?.name || null;
    const showing = state.phase === 'reveal' || state.phase === 'between';
    const showRows = (state.lastResult && state.lastResult.show) || [];
    const winnerIds = new Set((state.lastResult && state.lastResult.winners || []).map(row => row.playerId));
    const thirdUp = thirdCardMode(room) === 'up';
    // fx แจกใบที่ 3 แบบคว่ำ: แต่ละคนได้รูปแค่ใบตัวเอง (กันไพ่รั่ว) — ตอนเปิดเทียบโชว์ผ่าน revealed อยู่แล้ว
    const fx = (state.fx || []).map(event => {
        if (event.kind !== 'deal3' || event.faceUp) return event;
        return {
            ...event,
            ups: (event.ups || []).map(row => (row.playerId === viewerPlayerId ? row : { playerId: row.playerId, card: null }))
        };
    });
    return {
        mode: meta.id,
        kind: meta.kind,
        label: meta.label,
        keepCount: meta.keepCount,
        dealCount: meta.dealCount,
        phase: state.phase,
        tableType: state.tableType,
        ante: state.ante,
        pot: state.pot,
        pots: state.pots || [],
        displayPot: showing && state.lastResult ? state.lastResult.pot : state.pot,
        betMs: betClock({ gameState: state }),
        currentBet: state.currentBet,
        street: Number(state.street) || 0,
        betRounds: meta.hasThird ? 2 : 1,
        thirdCard: meta.hasThird ? thirdCardMode(room) : null,
        toActPlayerId: state.toActPlayerId,
        toActName,
        handNumber: state.handNumber,
        phaseEndsAt: state.phaseEndsAt,
        lastResult: state.lastResult,
        winner: state.winner,
        history: state.history || [],
        handLog: state.handLog || [],
        standings: state.phase === 'finished' ? (state.standings || []) : null,
        cardBack: CARD_BACK,
        rankGuide: rankGuideForClient(),
        discardCount,
        board: showing ? (state.board || []).map(describeCard) : [],
        boardCount: 0,
        liveHand: liveEval ? {
            category: liveEval.guideCategory || liveEval.category,
            categoryName: liveEval.categoryName,
            title: liveEval.title || liveEval.categoryName,
            cards: hintIds.map(describeCard)
        } : null,
        wallet,
        chipDisplay: state.tableType === 'cash'
            ? (wallet ? wallet.balance : 0)
            : (viewer ? viewer.stack : 0),
        self: viewer ? {
            playerId: viewer.playerId,
            stack: viewer.stack,
            sittingOut: viewer.sittingOut,
            ready: viewer.ready,
            folded: viewer.folded,
            allIn: viewer.allIn,
            streetBet: viewer.streetBet,
            committed: Number(viewer.committed) || 0,
            hand: (viewer.hand || []).map(describeCard),
            kept: (viewer.kept || []).map(describeCard),
            upCard: viewer.upCard ? describeCard(viewer.upCard) : null
        } : null,
        players: state.players.map(player => {
            const showRow = showRows.find(row => row.playerId === player.playerId) || null;
            const afterPick = player.ready || ['bet', 'deal3', 'reveal', 'between'].includes(state.phase);
            const holeIds = afterPick && (player.kept || []).length
                ? player.kept
                : (player.hand || []);
            const shownCount = player.folded
                ? 0
                : (afterPick
                    ? Math.min(holeIds.length || meta.keepCount, state.phase === 'bet' && meta.keepCount === 2 && (Number(state.street) || 1) < 2 ? 2 : 3)
                    : (player.hand || []).length);
            const peekSource = holeIds.slice(0, shownCount || holeIds.length);
            const peekInfo = peekEnabled ? peekHandInfoFrom(peekSource, player.folded) : { title: null, categoryName: null, rank: null };
            const peekCards = peekEnabled ? peekSource.map(describeCard) : null;
            return {
            playerId: player.playerId,
            name: player.name,
            color: player.color,
            avatar: player.avatar,
            avatarFrame: player.avatarFrame,
            ...avatarImageField(player),
            stack: player.stack,
            sittingOut: player.sittingOut,
            ready: player.ready,
            folded: player.folded,
            allIn: player.allIn,
            streetBet: player.streetBet,
            committed: Number(player.committed) || 0,
            lastSay: player.lastSay || null,
            lastSaySeq: Number(player.lastSaySeq) || 0,
            isTurn: state.toActPlayerId === player.playerId,
            handCount: player.folded ? 0 : shownCount,
            isSelf: player.playerId === viewerPlayerId,
            isBot: isBotId(player.playerId),
            isDealer: state.players[state.dealerIndex]?.playerId === player.playerId,
            isWinner: winnerIds.has(player.playerId),
            bestName: player.bestName || null,
            showCategory: showRow ? showRow.categoryName : null,
            showTitle: showRow ? (showRow.title || showRow.categoryName) : (player.bestName || null),
            // ใบที่ 3 คว่ำ: คนอื่นเห็นตอนเปิดเทียบเท่านั้น · หงาย: เห็นตั้งแต่แจก
            // คนหมอบหลังได้ใบคว่ำ: ใบนั้นเป็นความลับตลอด (ไม่เปิดตอนวัด)
            upCard: player.upCard && (thirdUp || !player.folded || player.playerId === viewerPlayerId)
                && (showing || (thirdUp && (state.phase === 'deal3' || state.phase === 'bet')))
                ? describeCard(player.upCard)
                : null,
            peekHand: peekEnabled ? (player.hand || []).map(describeCard) : null,
            peekKept: peekEnabled ? (player.kept || []).map(describeCard) : null,
            peekCards,
            peekTitle: peekInfo.title,
            peekCategory: peekInfo.categoryName,
            peekRank: peekInfo.rank,
            revealed: showing && !player.folded
                ? (player.kept || []).map(describeCard)
                : null
        };
        }),
        availableActions: getAvailableActions(room, viewerPlayerId),
        fx
    };
}

function createEngine(variantId) {
    const meta = VARIANT_META[variantId];
    return {
        id: meta.id,
        label: meta.label,
        description: meta.description,
        minPlayers: meta.minPlayers,
        maxPlayers: meta.maxPlayers,
        createInitialState: () => createInitialState(variantId),
        startGame,
        startHand,
        submitSelect,
        submitBet,
        nextHand,
        autoResolvePhase,
        handlePlayerLeft,
        playBotTurns,
        buildClientState,
        createPlayerState,
        resetRoomGame,
        VARIANT_META: meta
    };
}

module.exports = {
    poker5: createEngine('poker5'),
    poker4: createEngine('poker4'),
    VARIANT_META,
    createInitialState,
    startGame,
    startHand,
    submitSelect,
    submitBet,
    nextHand,
    autoResolvePhase,
    handlePlayerLeft,
    playBotTurns,
    isBotId,
    buildClientState,
    createPlayerState,
    resetRoomGame
};

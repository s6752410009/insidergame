'use strict';
// "ใครเล่นอะไร เมื่อไหร่" สำหรับหน้าแอดมิน
//   summarizePlays  รวมยอดรายวันที่เก็บไว้ → คน / รอบ / เกม / รายวัน / รายชั่วโมง
//   buildRounds     จับคู่บรรทัดเริ่มกับจบของห้องเดียวกัน → 1 รอบ = 1 แถว
// ทั้งสองตัวไม่แตะฐานข้อมูล (ทดสอบตรงๆ ได้ใน scripts/smoke-admin-plays.js)
const { DAILY_CHART_DAYS } = require('./activityReport');
const DAY = 86400000,
    BKK = 7 * 3600000,
    HOUR = 3600000;
const dayOf = (ms) => new Date(ms + BKK).toISOString().slice(0, 10);
const startOfDay = (key) => Date.parse(key + 'T00:00:00+07:00');

// solo_market_open: เกมเปิดร้านไม่มีเริ่ม/จบ จดแค่ครั้งแรกของวันที่กลับมาเปิด = แวะมาเล่น 1 ครั้ง
const START = new Set(['game_start', 'solo_market_open']),
    END = new Set(['game_end', 'round_end']),
    STOP = new Set(['game_abort', 'table_end']);
const PLAY_EVENTS = [...START, ...END, ...STOP];
// โต๊ะเดียวเล่นหลายตา: จดเริ่มครั้งเดียวแต่จดจบทุกตา จึงนับจากตาที่จบ
const MANY_HANDS = new Set(['poker4', 'poker5', 'slave']);
const manyHands = (mode) => MANY_HANDS.has(mode);
const isSolo = (mode) => String(mode || '').startsWith('solo_');

function roundsOf(mode, { starts = 0, ends = 0, events = 0 } = {}) {
    if (MANY_HANDS.has(mode)) return Math.max(starts, ends);
    // เกมเดี่ยวบางเกมจดเฉพาะตอนจบ ส่วนเกมเปิดร้านไม่มีเริ่ม/จบเลย
    return starts || ends || (isSolo(mode) && events ? 1 : 0);
}

// ป้ายเกมในบันทึกเป็น "🎯 Insider" — แยกรูปกับชื่อ
function splitLabel(label, mode) {
    const text = String(label || mode || '').trim(),
        space = text.indexOf(' ');
    if (space > 0 && !/[\p{L}\p{N}]/u.test(text.slice(0, space)))
        return { icon: text.slice(0, space), name: text.slice(space + 1).trim() };
    return { icon: '🎮', name: text || mode };
}

const byRounds = (a, b) =>
    b.rounds - a.rounds ||
    b.lastAt.localeCompare(a.lastAt) ||
    a.playerId.localeCompare(b.playerId);

function addPerson(map, person, rounds) {
    const known = map.get(person.playerId);
    if (!known) {
        const added = {
            playerId: person.playerId,
            playerName: person.playerName,
            rounds,
            lastAt: person.lastAt,
        };
        map.set(person.playerId, added);
        return added;
    }
    known.rounds += rounds;
    if (person.lastAt > known.lastAt) {
        known.lastAt = person.lastAt;
        known.playerName = person.playerName;
    }
    return known;
}

// รอบเป็นของวันที่เริ่ม: วันที่มีแต่บรรทัด "จบ" คือหางของรอบเมื่อคืน นับไปแล้ว
const isTail = (bucket) =>
    !MANY_HANDS.has(bucket.mode) &&
    !isSolo(bucket.mode) &&
    !bucket.counts.starts;
// ใครเล่นในวันนั้นของเกมนั้น (ไม่นับคนที่แค่เข้าห้อง)
function playersIn(bucket, query) {
    if (isTail(bucket)) return [];
    return bucket.people.filter(
        (person) =>
            (person.played || isSolo(bucket.mode)) &&
            (!query.playerId || person.playerId === query.playerId),
    );
}

function bucketRounds(bucket, players, query) {
    const own = players.reduce(
        (sum, person) => sum + roundsOf(bucket.mode, person),
        0,
    );
    if (query.playerId || isTail(bucket)) return own;
    const counted = roundsOf(bucket.mode, bucket.counts);
    return isSolo(bucket.mode) ? Math.max(counted, own) : counted;
}

function summarizePlays(buckets, window) {
    const { query } = window,
        people = new Map(),
        games = new Map(),
        points = new Map(),
        modes = new Map(),
        days = new Set(),
        hours = Array.from({ length: 24 }, () => new Set());
    const lastDay = dayOf(Math.max(window.from, window.to));
    const span = Math.round((startOfDay(lastDay) - window.from) / DAY) + 1,
        monthly = span > DAILY_CHART_DAYS;
    const keyOf = (day) => (monthly ? day.slice(0, 7) : day);
    for (let at = window.from; dayOf(at) <= lastDay; at += DAY)
        if (!points.has(keyOf(dayOf(at))))
            points.set(keyOf(dayOf(at)), {
                rounds: 0,
                people: new Set(),
                games: new Map(),
            });
    for (const bucket of buckets) {
        if (!bucket.mode || window.to < window.from) continue;
        const players = playersIn(bucket, query),
            rounds = bucketRounds(bucket, players, query);
        if (!players.length && !rounds) continue;
        // ปุ่มเลือกเกมต้องเห็นทุกเกมของช่วงนั้นเสมอ แม้กำลังดูเกมเดียว
        let choice = modes.get(bucket.mode);
        if (!choice)
            modes.set(
                bucket.mode,
                (choice = { label: '', rounds: 0, people: new Set() }),
            );
        choice.label = bucket.label || choice.label;
        choice.rounds += rounds;
        for (const person of players) choice.people.add(person.playerId);
        if (query.mode !== 'all' && query.mode !== bucket.mode) continue;
        days.add(bucket.day);
        let game = games.get(bucket.mode);
        if (!game) {
            game = { mode: bucket.mode, label: '', rounds: 0, people: new Map() };
            games.set(bucket.mode, game);
        }
        game.label = bucket.label || game.label;
        game.rounds += rounds;
        const point = points.get(keyOf(bucket.day));
        let slice = null;
        if (point) {
            point.rounds += rounds;
            slice = point.games.get(bucket.mode);
            if (!slice) {
                slice = { rounds: 0, people: new Set() };
                point.games.set(bucket.mode, slice);
            }
            slice.rounds += rounds;
        }
        for (const person of players) {
            const own = roundsOf(bucket.mode, person);
            addPerson(game.people, person, own);
            const total = addPerson(people, person, own);
            total.modes = total.modes || new Map();
            total.modes.set(
                bucket.mode,
                (total.modes.get(bucket.mode) || 0) + own,
            );
            point?.people.add(person.playerId);
            slice?.people.add(person.playerId);
            for (let hour = 0; hour < 24; hour++)
                if (person.hourMask & (1 << hour))
                    hours[hour].add(person.playerId);
        }
    }
    const ranked = [...games.values()].sort(
        (a, b) =>
            b.people.size - a.people.size ||
            b.rounds - a.rounds ||
            a.mode.localeCompare(b.mode),
    );
    return {
        totals: {
            people: people.size,
            rounds: ranked.reduce((sum, game) => sum + game.rounds, 0),
            games: ranked.length,
            days: days.size,
        },
        span,
        unit: span <= 1 ? 'hour' : monthly ? 'month' : 'day',
        points: [...points].map(([key, point]) => ({
            key,
            people: point.people.size,
            rounds: point.rounds,
            games: [...point.games]
                .map(([mode, slice]) => ({
                    mode,
                    people: slice.people.size,
                    rounds: slice.rounds,
                }))
                .sort((a, b) => b.people - a.people || b.rounds - a.rounds)
                .slice(0, 3),
        })),
        hours: hours.map((set, hour) => ({ hour, people: set.size })),
        games: ranked,
        people: [...people.values()].sort(byRounds),
        modes: [...modes]
            .map(([mode, choice]) => ({
                mode,
                ...splitLabel(choice.label, mode),
                people: choice.people.size,
                rounds: choice.rounds,
            }))
            .sort(
                (a, b) =>
                    b.people - a.people ||
                    b.rounds - a.rounds ||
                    a.mode.localeCompare(b.mode),
            ),
    };
}

// วันที่มีการเล่นจริงตามตัวกรอง ใหม่ → เก่า (หน้าถัดไปกระโดดข้ามวันว่างได้เลย)
function playDays(buckets, query) {
    const days = new Map();
    for (const bucket of buckets) {
        if (!bucket.mode) continue;
        if (query.mode !== 'all' && query.mode !== bucket.mode) continue;
        const rounds = bucketRounds(bucket, playersIn(bucket, query), query);
        if (rounds) days.set(bucket.day, (days.get(bucket.day) || 0) + rounds);
    }
    return [...days]
        .map(([day, rounds]) => ({ day, rounds }))
        .sort((a, b) => b.day.localeCompare(a.day));
}

// ทำไมถึงเลิก — ข้อความในบันทึกขึ้นต้นด้วยชื่อเกม และบอกซ้ำว่าจบกลางคัน/ไม่นับสถิติ
// ซึ่งป้าย "เล่นไม่จบ" บนหน้าเว็บบอกไว้แล้ว · คำเก่าในประวัติเปลี่ยนเป็นคำที่ใช้ตอนนี้
function stopText(entry) {
    const text = resultText(entry.message),
        label = String(entry.gameModeLabel || '');
    return (label && text.startsWith(label) ? text.slice(label.length) : text)
        .replace(/\s*\((?:จบกลางคัน|ไม่นับสถิติ)\)/g, '')
        .replace(/\s*·\s*ไม่นับสถิติ/g, '')
        .replace(/หัวห้องจบโต๊ะ(?: ระหว่างเกม)?/, 'หัวห้องสั่งจบเกม')
        .replace('ผู้ดำเนินเกม', 'คนตอบ')
        .trim();
}
// "🎯 Insider จบ — คนทายชนะ! · 7 คน" → "คนทายชนะ!"
function resultText(message) {
    const text = String(message || ''),
        dash = text.indexOf(' — ');
    return (dash >= 0 ? text.slice(dash + 3) : text)
        .replace(/\s*·\s*\d+ คน\s*$/, '')
        .trim()
        .slice(0, 400);
}

const FORGET_AFTER = 6 * HOUR, // จบที่มาช้ากว่านี้ไม่ใช่ของรอบที่เปิดค้างไว้
    SOLO_GAP = 30 * 60000; // เล่นเดี่ยวติดๆ กันรวมเป็นแถวเดียว
const markedTest = (entry) =>
    entry.meta?.debugUsed === true || entry.meta?.debug === true;
// isTest: ยอดรายวันรู้จักเกมทดสอบจากทุกบรรทัดของเกมนั้น ไม่ใช่แค่บรรทัดเริ่ม/จบ (ดู getRounds)
function buildRounds(entries, isTest = markedTest) {
    const rounds = [],
        open = new Map();
    const create = (entry, at) => {
        const round = {
            id: entry.id,
            mode: entry.gameMode || '',
            label: entry.gameModeLabel || entry.gameMode || '',
            roomId: entry.roomId || null,
            roomName: entry.roomName || null,
            startAt: null,
            endAt: null,
            lastAt: at,
            starts: 0,
            hands: 0,
            stopped: false,
            continues: false, // เล่นต่อข้ามเที่ยงคืน (แถวของวันถัดไป)
            carried: false, // ต่อมาจากเมื่อคืน
            debug: false,
            humans: 0,
            bots: 0,
            people: new Map(),
            recorded: '',
            result: '',
        };
        rounds.push(round);
        return round;
    };
    const join = (round, entry) => {
        const meta = entry.meta || {},
            ids = [
                ...(Array.isArray(meta.participantIds)
                    ? meta.participantIds
                    : []),
                ...(entry.roomId ? [] : [meta.playerId, meta.actorId]),
            ];
        for (const id of ids)
            if (typeof id === 'string' && id && !/^bot_/i.test(id))
                round.people.set(
                    id,
                    meta.participantNames?.[id] ||
                        round.people.get(id) ||
                        (id === meta.playerId ? meta.playerName : '') ||
                        '',
                );
        if (typeof meta.players === 'string' && meta.players)
            round.recorded = meta.players;
        if (Number(meta.humans) > round.humans)
            round.humans = Number(meta.humans);
        if (Number(meta.bots) > round.bots) round.bots = Number(meta.bots);
        if (isTest(entry)) round.debug = true;
    };
    for (const entry of entries) {
        const event = entry.meta?.event,
            at = Date.parse(entry.timestamp);
        if (!Number.isFinite(at)) continue;
        const solo = !entry.roomId;
        const key = JSON.stringify([
            entry.roomId || entry.meta?.playerId || entry.meta?.actorId || null,
            entry.gameMode || '',
        ]);
        let round = open.get(key);
        // เกมที่เริ่มแล้วยังไม่จบรอได้หลายชั่วโมง · เกมเดี่ยวที่จบไปแล้ว เว้นนานถือว่ากลับมาใหม่
        const ending = END.has(event) && round?.starts > round?.hands;
        if (
            round &&
            at - round.lastAt > (solo && !ending ? SOLO_GAP : FORGET_AFTER)
        )
            round = null;
        if (START.has(event)) {
            if (!solo || !round) round = create(entry, at);
            round.starts++;
            if (!round.startAt) round.startAt = at;
        } else if (END.has(event)) {
            // โต๊ะที่เล่นข้ามเที่ยงคืนแยกเป็นแถวของแต่ละวัน ยอดตาของวันนั้นจึงตรงกัน
            const newDay =
                round &&
                !round.stopped &&
                MANY_HANDS.has(round.mode) &&
                dayOf(round.lastAt) !== dayOf(at);
            if (newDay) round.continues = true;
            if (!round || round.stopped || newDay) round = create(entry, at);
            if (newDay) round.carried = true;
            round.hands++;
            round.endAt = at;
            round.result = resultText(entry.message);
        } else if (STOP.has(event)) {
            // ปิดโต๊ะหลังเล่นจบไปแล้ว = จบปกติ · ไม่มีรอบเปิดอยู่ = ไม่ใช่การเล่น
            if (!round || round.stopped) continue;
            round.stopped = true;
            if (!round.hands) {
                round.endAt = at;
                round.result = stopText(entry);
            }
        } else continue;
        round.lastAt = at;
        if (entry.roomName) round.roomName = entry.roomName;
        join(round, entry);
        open.set(key, round);
    }
    // บอทเล่นกันเองไม่มีคนเลย = ไม่ใช่ "มีคนเล่น" (ยอดรายวันก็ไม่นับ)
    const played = rounds.filter(
        (round) => round.people.size || round.humans || !round.bots,
    );
    return played.map((round) => ({
        ...round,
        at: round.startAt || round.endAt,
        // นับแบบเดียวกับยอดรายวัน (roundsOf) ผลรวมของแถวจึงเท่ากับตัวเลขด้านบน
        rounds: isSolo(round.mode)
            ? Math.max(round.starts, round.hands)
            : MANY_HANDS.has(round.mode)
              ? Math.max(1, round.hands)
              : 1,
        state:
            round.hands || round.continues
                ? 'done'
                : round.stopped
                  ? 'stopped'
                  : 'open',
        latest: open.get(
            JSON.stringify([round.roomId, round.mode]),
        ) === round,
    }));
}

module.exports = {
    PLAY_EVENTS,
    STOP_EVENTS: [...STOP],
    DAY,
    HOUR,
    dayOf,
    startOfDay,
    isSolo,
    manyHands,
    roundsOf,
    splitLabel,
    summarizePlays,
    playDays,
    buildRounds,
    resultText,
    stopText,
};

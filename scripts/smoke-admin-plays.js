'use strict';
// "ใครเล่นอะไร เมื่อไหร่" — ช่วงวันที่ · คน/รอบต่อเกม · จับคู่เริ่มกับจบ · ไม่ลากทั้งประวัติออกจากฐานข้อมูล
//   node scripts/smoke-admin-plays.js
const assert = require('node:assert/strict');
const createTestModel = require('./testActivityModel');
const { createActivityArchive } = require('../managers/activityArchive');
const { period } = require('../managers/activityReport');
const { toMongo, matcher } = require('../managers/activityFilter');
const plays = require('../managers/activityPlays');

let checks = 0;
const same = (actual, expected, label) => {
    assert.deepEqual(actual, expected, label);
    checks++;
};
const ok = (value, label) => {
    assert.ok(value, label);
    checks++;
};
const bkk = (text) => new Date(text.replace(' ', 'T') + '+07:00');
const now = bkk('2026-12-26 21:30:00').getTime();

let serial = 0;
const LABEL = {
    insider: '🎯 Insider',
    undercover: '🫥 คำใครไม่เหมือน',
    poker5: '♠ ไพ่ 5 ใบ',
    setthi: '🏙️ เศรษฐี',
    solo_memory: '🧠 จับคู่การ์ดความจำ',
    solo_market: '🏪 ตลาดนัด',
    solo_wordle: '🧩 ทายคำ',
    solo_traffic: '🚦 จราจร',
};
const entry = (at, mode, event, meta = {}, extra = {}) => ({
    id: 'e' + String(++serial).padStart(5, '0'),
    timestamp: bkk(at).toISOString(),
    category: 'game',
    type: 'info',
    roomId: mode.startsWith('solo_') ? null : 'room-' + mode,
    roomName: mode.startsWith('solo_') ? 'ระบบ' : 'ห้อง ' + mode,
    gameMode: mode,
    gameModeLabel: LABEL[mode],
    message: `${LABEL[mode]} ${event}`,
    meta: { event, ...meta },
    ...extra,
});
const start = (at, mode, ids, extra = {}) =>
    entry(at, mode, 'game_start', {
        participantIds: ids,
        humans: ids.length,
        bots: 0,
        players: ids.join(', '),
        ...extra,
    });
const end = (at, mode, ids, result, extra = {}) =>
    entry(
        at,
        mode,
        'game_end',
        { participantIds: ids, humans: ids.length, bots: 0, ...extra },
        { message: `${LABEL[mode]} จบ — ${result} · ${ids.length} คน` },
    );
const joined = (at, id) =>
    entry(at, 'insider', 'player_join', { playerId: id }, { category: 'join', message: id + ' เข้าห้อง' });

const PLAYERS = ['fah', 'mark', 'oat', 'nun', 'late'].map((playerId) => ({
    playerId,
    playerName: 'ชื่อ-' + playerId,
    avatar: '🐼',
    recoveryCode: 'PRIVATE',
}));
const history = [
    // เมื่อวาน: Insider 2 รอบ (รอบสองคร่อมเที่ยงคืน) · โป๊กเกอร์ 1 โต๊ะ 3 ตา
    joined('2026-12-25 20:55:00', 'late'),
    start('2026-12-25 21:00:00', 'insider', ['fah', 'mark', 'oat']),
    end('2026-12-25 21:15:00', 'insider', ['fah', 'mark', 'oat'], 'คนทายชนะ! (คนแอบรู้คำ: oat)'),
    start('2026-12-25 22:00:00', 'poker5', ['nun', 'mark']),
    end('2026-12-25 22:05:00', 'poker5', ['nun', 'mark'], 'nun ชนะมือที่ 1', { resultId: 'h1' }),
    end('2026-12-25 22:10:00', 'poker5', ['nun', 'mark'], 'mark ชนะมือที่ 2', { resultId: 'h2' }),
    end('2026-12-25 22:15:00', 'poker5', ['nun', 'mark'], 'nun ชนะมือที่ 3', { resultId: 'h3' }),
    entry('2026-12-25 22:16:00', 'poker5', 'table_end', { winnerName: 'nun' }),
    start('2026-12-25 23:55:00', 'insider', ['fah', 'mark']),
    end('2026-12-26 00:10:00', 'insider', ['fah', 'mark'], 'หมดเวลา ทุกคนแพ้'),
    // วันนี้: คำใครไม่เหมือน เลิกกลางเกม 1 · กำลังเล่น 1 · เกมเดี่ยว
    start('2026-12-26 20:00:00', 'undercover', ['fah', 'oat', 'nun']),
    entry('2026-12-26 20:04:00', 'undercover', 'game_abort', { reason: 'host_end_table' }, { message: '🫥 คำใครไม่เหมือน หัวห้องจบโต๊ะ ระหว่างเกม (จบกลางคัน)' }),
    start('2026-12-26 21:20:00', 'undercover', ['fah', 'oat', 'nun', 'mark'], { bots: 2 }),
    entry('2026-12-26 19:00:00', 'solo_memory', 'game_end', { playerId: 'nun' }),
    entry('2026-12-26 19:05:00', 'solo_memory', 'game_end', { playerId: 'nun' }),
    entry('2026-12-26 18:00:00', 'solo_market', 'solo_market_open', { playerId: 'oat' }),
    // เดือนก่อน
    start('2026-11-10 21:00:00', 'insider', ['fah']),
    end('2026-11-10 21:10:00', 'insider', ['fah'], 'คนทายชนะ!'),
    // บอทล้วนไม่นับ · โหมดทดสอบไม่นับ
    entry('2026-12-26 12:00:00', 'insider', 'game_start', { participantIds: ['bot_a'], humans: 0, bots: 3 }),
    start('2026-12-26 13:00:00', 'insider', ['fah'], { debugUsed: true }),
    // ใช้คำสั่งทดสอบกลางเกม: บรรทัดเริ่ม/จบไม่ได้บอก แต่เกมเดียวกัน (gameId) บอกไว้
    start('2026-12-25 15:00:00', 'insider', ['mark'], { gameId: 'tested' }),
    entry('2026-12-25 15:01:00', 'insider', 'insider_debug', { gameId: 'tested', debugUsed: true }, { category: 'admin' }),
    end('2026-12-25 15:02:00', 'insider', ['mark'], 'คนทายชนะ!', { gameId: 'tested' }),
];

// รันได้ทั้งกับตัวแทนฐานข้อมูลในเครื่อง และ MongoDB จริง (smoke-activity-daily-mongo.js)
async function filterCases(name = 'database', connect = async (rows) => createTestModel(
    new Map(rows.map((row) => [row.id, { _id: row.id, at: new Date(row.timestamp), entry: row }])),
)) {
    const rows = [
        entry('2026-12-26 10:00:00', 'insider', 'game_start', { participantIds: ['a', 'b'] }),
        entry('2026-12-26 10:01:00', 'insider', 'round_end', { participantIds: ['a'] }),
        entry('2026-12-26 10:02:00', 'insider', 'table_end'),
        entry('2026-12-26 10:03:00', 'insider', 'x', { playerId: 'a' }, { category: 'join' }),
        entry('2026-12-26 10:04:00', 'insider', 'x', {}, { category: 'join', type: 'error' }),
        entry('2026-12-26 10:05:00', 'insider', 'x', {}, { category: 'error' }),
        entry('2026-12-26 10:06:00', 'insider', 'liar_history', { actorId: 'b' }, { message: 'ลง 1 ใบ (a+b)*' }),
        entry('2026-12-26 10:07:00', 'insider', 'game_end', {}, { type: 'error' }),
    ];
    const model = await connect(rows);
    const cases = {
        all: [{}, 8],
        start: [{ kind: 'start' }, 1],
        end: [{ kind: 'end' }, 2],
        abort: [{ kind: 'abort' }, 1],
        join: [{ kind: 'join' }, 1],
        error: [{ kind: 'error' }, 2],
        detail: [{ kind: 'detail' }, 1],
        'one person': [{ playerId: 'a' }, 3],
        'one room': [{ rooms: ['room-insider'], events: plays.PLAY_EVENTS }, 4],
        'no such room': [{ rooms: ['room-coup'] }, 0],
        'text is literal, never a pattern': [{ search: '(A+b)*' }, 1],
        'pattern characters match nothing': [{ search: '.*' }, 0],
        'name through known ids': [{ search: 'zzz', ids: ['b'] }, 2],
        'other game': [{ mode: 'coup' }, 0],
    };
    for (const [label, [filter, count]] of Object.entries(cases)) {
        same(rows.filter(matcher(filter)).length, count, 'file filter: ' + label);
        same((await model.find(toMongo(filter)).lean()).length, count, `${name} filter: ${label}`);
        same(await model.countDocuments(toMongo(filter)), count, `${name} count: ${label}`);
    }
}

function pureCases() {
    // ช่วงวันที่
    const range = (raw) => {
        const { query, from, to, monthly } = period({ period: 'range', ...raw }, now, '2026-11-01T00:00:00Z');
        return [query.from, query.to, Math.round((to - from) / 36e5), monthly];
    };
    same(range({}), ['2026-12-26', '2026-12-26', 22, false], 'no dates = today so far');
    same(range({ from: '2026-12-25', to: '2026-12-25' }), ['2026-12-25', '2026-12-25', 24, false], 'yesterday alone');
    same(range({ from: '2026-12-25', to: '2026-12-20' }).slice(0, 2), ['2026-12-20', '2026-12-25'], 'reversed dates give the same range');
    same(range({ from: '2026-12-25', to: '2030-01-01' }).slice(0, 2), ['2026-12-25', '2026-12-26'], 'the future is clamped to today');
    same(range({ from: '2026-02-31', to: 'x' }).slice(0, 2), ['2026-12-26', '2026-12-26'], 'impossible dates fall back to today');
    ok(range({ from: '2026-09-01' , to: '2026-12-26' })[3], 'a long range is charted by month');
    // ป้ายและผลเกม
    same(plays.splitLabel('🫥 คำใครไม่เหมือน', 'undercover'), { icon: '🫥', name: 'คำใครไม่เหมือน' }, 'label splits into picture and name');
    same(plays.splitLabel('ไพ่โกหก', 'liar'), { icon: '🎮', name: 'ไพ่โกหก' }, 'label without a picture keeps its whole name');
    same(plays.resultText('🎯 Insider จบ — คนทายชนะ! (คนแอบรู้คำ: ก — ข) · 7 คน'), 'คนทายชนะ! (คนแอบรู้คำ: ก — ข)', 'result text drops the game name and head count');
    // จำนวนรอบ
    same(plays.roundsOf('insider', { starts: 5, ends: 4 }), 5, 'a started game counts once');
    same(plays.roundsOf('poker5', { starts: 1, ends: 12 }), 12, 'one table counts every hand');
    same(plays.roundsOf('solo_memory', { ends: 3 }), 3, 'solo games without a start line count their ends');
    same(plays.roundsOf('poker5', { starts: 1 }), 0, 'a table without a finished hand has no round yet');
    same(plays.roundsOf('solo_market', { events: 9 }), 1, 'a visit to the idle game counts once a day');
    same(plays.roundsOf('solo_traffic', { events: 9 }), 0, 'shopping inside a solo game is not playing');
    same(plays.roundsOf('insider', { events: 9 }), 0, 'joining a room is not playing');
    // จับคู่เริ่ม/จบ
    const rounds = plays.buildRounds(history.slice().sort((a, b) => a.timestamp.localeCompare(b.timestamp)));
    const at = (text) => rounds.find((round) => round.at === bkk(text).getTime());
    const first = at('2026-12-25 21:00:00');
    same([first.state, first.rounds, [...first.people.keys()], first.result], ['done', 1, ['fah', 'mark', 'oat'], 'คนทายชนะ! (คนแอบรู้คำ: oat)'], 'start and end become one round');
    const table = at('2026-12-25 22:00:00');
    same([table.state, table.rounds, table.result], ['done', 3, 'nun ชนะมือที่ 3'], 'a card table is one row with its hands counted');
    same(table.endAt, bkk('2026-12-25 22:15:00').getTime(), 'closing a finished table does not stretch its time');
    same(at('2026-12-25 23:55:00').endAt, bkk('2026-12-26 00:10:00').getTime(), 'a round across midnight keeps both ends');
    same([at('2026-12-26 20:00:00').state, at('2026-12-26 20:00:00').result], ['stopped', 'หัวห้องสั่งจบเกม'], 'an abandoned game says why');
    const why = (message, gameModeLabel) => plays.stopText({ message, gameModeLabel });
    same(why('🎯 Insider ยกเลิกรอบ — คนตอบออกจากห้อง (ไม่นับสถิติ)', '🎯 Insider'), 'คนตอบออกจากห้อง', 'the reason stands alone');
    same(why('🎯 Insider ยกเลิกรอบ — ผู้ดำเนินเกมออกจากห้อง (ไม่นับสถิติ)', '🎯 Insider'), 'คนตอบออกจากห้อง', 'old records use the word players see today');
    same(why('🃏 สลาฟ ฟ้า ออกจากเกม · ไม่นับสถิติ', '🃏 สลาฟ'), 'ฟ้า ออกจากเกม', 'the note about statistics is dropped');
    same([at('2026-12-26 21:20:00').state, at('2026-12-26 21:20:00').bots], ['open', 2], 'a game without an end stays open');
    const alone = at('2026-12-26 19:00:00') || at('2026-12-26 19:05:00');
    same([alone.rounds, [...alone.people.keys()]], [2, ['nun']], 'solo games in a row are one line');
    const orphan = plays.buildRounds([entry('2026-12-26 10:00:00', 'insider', 'table_end')]);
    same(orphan.length, 0, 'closing an empty table is not a game');
    const night = plays.buildRounds([
        start('2026-12-25 23:30:00', 'poker5', ['nun', 'mark']),
        end('2026-12-25 23:40:00', 'poker5', ['nun', 'mark'], 'nun ชนะมือที่ 1', { resultId: 'n1' }),
        end('2026-12-26 00:05:00', 'poker5', ['nun', 'fah'], 'fah ชนะมือที่ 2', { resultId: 'n2' }),
        end('2026-12-26 00:15:00', 'poker5', ['nun', 'fah'], 'nun ชนะมือที่ 3', { resultId: 'n3' }),
    ]);
    same(night.map((round) => [plays.dayOf(round.at), round.rounds, [...round.people.keys()]]), [
        ['2026-12-25', 1, ['nun', 'mark']], ['2026-12-26', 2, ['nun', 'fah']],
    ], 'a table playing past midnight counts its hands on each day');
    const lateTable = plays.buildRounds([
        start('2026-12-25 23:55:00', 'poker5', ['nun', 'mark']),
        end('2026-12-26 00:05:00', 'poker5', ['nun', 'mark'], 'nun ชนะมือที่ 1', { resultId: 'm1' }),
        end('2026-12-26 00:15:00', 'poker5', ['nun', 'mark'], 'nun ชนะมือที่ 2', { resultId: 'm2' }),
    ]);
    same(lateTable.map((round) => [plays.dayOf(round.at), round.rounds, round.state, round.carried]), [
        ['2026-12-25', 0, 'done', false], ['2026-12-26', 2, 'done', true],
    ], 'a table opened just before midnight is not called unfinished');
    const puzzle = (rows) => plays.buildRounds(rows.map(([at, event]) => entry(at, 'solo_memory', event, { playerId: 'nun' }))).map((round) => [round.rounds, round.state]);
    same(puzzle([['2026-12-26 10:00:00', 'game_start'], ['2026-12-26 10:50:00', 'game_end']]), [[1, 'done']], 'a slow solo game is one round, not two');
    same(puzzle([['2026-12-26 10:00:00', 'game_end'], ['2026-12-26 10:50:00', 'game_end']]), [[1, 'done'], [1, 'done']], 'coming back to a solo game later is a new line');
    same(puzzle([['2026-12-26 08:00:00', 'game_start'], ['2026-12-26 20:00:00', 'game_end']]), [[1, 'done']], 'a word puzzle begun at breakfast and solved in the evening is one round');
    same(puzzle([['2026-12-25 22:00:00', 'game_start'], ['2026-12-26 09:00:00', 'game_end']]), [[1, 'open'], [1, 'done']], 'solved the next morning it is that day\'s own round');
    const late = (from, to) => plays.buildRounds([
        start(from, 'insider', ['fah']),
        end(to, 'insider', ['mark'], 'x'),
    ]).map((round) => round.state);
    same(late('2026-12-26 12:00:00', '2026-12-26 19:00:00'), ['done'], 'a room that takes all afternoon is one round');
    same(late('2026-12-25 23:00:00', '2026-12-26 12:00:00'), ['open', 'done'], 'an end thirteen hours later, on another day, belongs to another round');
}

async function archiveCases(name, make) {
    const { archive, scans } = await make();
    const context = { players: PLAYERS, liveRooms: new Map([['room-undercover', 'undercover']]) };
    const ask = (raw) => archive.getPlays({ period: 'range', ...raw }, context);

    const today = await ask({});
    // Insider ที่เริ่ม 23:55 เมื่อวานแล้วมาจบวันนี้ เป็นรอบของเมื่อวาน ไม่นับซ้ำ
    same(today.totals, { people: 4, rounds: 5, games: 3, days: 1 }, `${name}: today counts people, rounds and games`);
    same(today.games.map((game) => [game.name, game.people, game.rounds]), [
        ['คำใครไม่เหมือน', 4, 2], ['จับคู่การ์ดความจำ', 1, 2], ['ตลาดนัด', 1, 1],
    ], `${name}: each game says how many people came`);
    same([today.unit, today.hours[21].people, today.hours[3].people], ['hour', 4, 0], `${name}: one day is charted by hour`);

    const yesterday = await ask({ from: '2026-12-25', to: '2026-12-25' });
    same(yesterday.totals, { people: 4, rounds: 5, games: 2, days: 1 }, `${name}: yesterday alone`);
    ok(!yesterday.people.some((person) => person.playerId === 'late'), `${name}: someone who only joined a room did not play`);
    same(yesterday.people[0], { playerId: 'mark', playerName: 'ชื่อ-mark', rounds: 5, lastAt: bkk('2026-12-25 23:55:00').toISOString(), avatar: '🐼', games: ['poker5', 'insider'] }, `${name}: people carry rounds, games and their current profile`);

    const both = await ask({ from: '2026-12-25', to: '2026-12-26' });
    same([both.unit, both.points.map((point) => [point.key, point.people, point.rounds])], ['day', [['2026-12-25', 4, 5], ['2026-12-26', 4, today.totals.rounds]]], `${name}: two days are two bars`);
    same(both.points[0].games.map((game) => game.mode), ['insider', 'poker5'], `${name}: a bar knows its top games`);
    same(both.totals.people, 4, `${name}: the same person on two days is one person`);

    const long = await archive.getPlays({ period: 'all' }, context);
    same([long.unit, long.points[0].key, long.totals.days], ['day', '2026-11-10', 3], `${name}: all time starts at the first record`);
    same((await ask({ from: '2026-09-01', to: '2026-12-26' })).points.map((point) => point.key), ['2026-09', '2026-10', '2026-11', '2026-12'], `${name}: long ranges are grouped by month`);
    same((await ask({ from: '2026-10-01', to: '2026-10-02' })).totals, { people: 0, rounds: 0, games: 0, days: 0 }, `${name}: a quiet period is zero, not an error`);

    const one = await ask({ from: '2026-12-01', to: '2026-12-26', playerId: 'oat' });
    same([one.person.playerName, one.totals, one.games.map((game) => game.mode).sort()], ['ชื่อ-oat', { people: 1, rounds: 4, games: 3, days: 2 }, ['insider', 'solo_market', 'undercover']], `${name}: one person across games`);
    const single = await ask({ from: '2026-12-01', to: '2026-12-26', mode: 'poker5' });
    same(single.totals, { people: 2, rounds: 3, games: 1, days: 1 }, `${name}: one game`);
    same(single.modes.map((mode) => [mode.mode, mode.people]), [['undercover', 4], ['insider', 3], ['poker5', 2], ['solo_memory', 1], ['solo_market', 1]], `${name}: the game buttons stay complete while one game is selected`);

    const names = await archive.getPlayers({ period: 'range', from: '2026-12-25', to: '2026-12-25', mode: 'insider' }, context);
    same([names.total, names.people.map((person) => [person.playerId, person.rounds])], [3, [['mark', 2], ['fah', 2], ['oat', 1]].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))], `${name}: everyone who played one game, by rounds`);

    const rounds = await archive.getRounds({ period: 'range', from: '2026-12-25', to: '2026-12-26' }, context);
    const line = (round) => [round.day, round.name, round.state, round.rounds, round.players.length];
    same(rounds.rounds.map(line), [
        ['2026-12-26', 'คำใครไม่เหมือน', 'playing', 1, 4],
        ['2026-12-26', 'คำใครไม่เหมือน', 'stopped', 1, 3],
        ['2026-12-26', 'จับคู่การ์ดความจำ', 'done', 2, 1],
        ['2026-12-26', 'ตลาดนัด', 'open', 1, 1],
        ['2026-12-26', 'Insider', 'open', 1, 1],
        ['2026-12-25', 'Insider', 'done', 1, 2],
        ['2026-12-25', 'ไพ่ 5 ใบ', 'done', 3, 2],
        ['2026-12-25', 'Insider', 'done', 1, 3],
        ['2026-12-25', 'Insider', 'done', 1, 1],
    ], `${name}: one line per round, newest first, midnight round kept on its own day`);
    // ที่เก็บถาวรไม่ได้เก็บ meta.reason จึงต้องอ่านเหตุผลจากข้อความได้
    same(rounds.rounds[1].result, 'หัวห้องสั่งจบเกม', `${name}: an abandoned game still says why after being archived`);
    same(rounds.rounds.map((round) => round.test).filter(Boolean).length, 2, `${name}: test games are marked, even when only a line in the middle says so`);
    ok(rounds.rounds[4].test && rounds.rounds[8].test, `${name}: the right games are marked`);
    // แถวต้องบวกกันได้เท่ากับตัวเลขใหญ่ด้านบน (เกมทดสอบมีแถวแต่ไม่นับในยอด)
    for (const day of ['2026-12-25', '2026-12-26'])
        same(
            rounds.rounds.filter((round) => round.day === day && !round.test).reduce((sum, round) => sum + round.rounds, 0),
            (day === '2026-12-25' ? yesterday : today).totals.rounds,
            `${name}: the lines of ${day} add up to its total`,
        );
    same(rounds.people.fah.playerName, 'ชื่อ-fah', `${name}: names come once for the whole list`);
    const mine = await archive.getRounds({ period: 'all', playerId: 'oat' }, context);
    same(mine.rounds.map((round) => [round.day, round.mode, round.state]), [
        ['2026-12-26', 'undercover', 'playing'], ['2026-12-26', 'undercover', 'stopped'], ['2026-12-26', 'solo_market', 'open'], ['2026-12-25', 'insider', 'done'],
    ], `${name}: rounds of one person, abandoned games and shop visits included`);
    const early = await archive.getRounds({ period: 'all', before: '2026-12-01' }, context);
    same([early.rounds.length, early.rounds[0].day, early.next], [1, '2026-11-10', null], `${name}: older pages skip the empty weeks`);

    const text = JSON.stringify([today, both, one, names, rounds]);
    ok(!/PRIVATE|recoveryCode|hourMask/.test(text), `${name}: nothing private leaves the server`);

    // ตัวกรองรายการบันทึก: ฐานข้อมูลคัดให้ ไม่ลากทุกแถวมาคัดเอง
    const before = scans();
    const feed = (raw) => archive.getReport({ period: 'all', ...raw }, context);
    same((await feed({ kind: 'join' })).activity.total, 1, `${name}: feed by kind`);
    same((await feed({ search: 'จบกลางคัน' })).activity.total, 1, `${name}: feed by words`);
    same((await feed({ search: 'ชื่อ-LATE' })).activity.rows.map((row) => row.kind), ['join'], `${name}: feed by a current player name`);
    same((await feed({ search: 'ไม่มีแน่นอน', page: 9 })).activity, { rows: [], page: 1, pages: 1, total: 0, pageSize: 50 }, `${name}: feed without a match`);
    same(scans(), before, `${name}: kind and word filters open no full scan`);
    same((await feed({ playerId: 'nun' })).activity.total, 8, `${name}: feed by person`);
}

// เรื่องที่เคยทำให้ยอดกับรายการไม่ตรงกัน — เรื่องละวัน ห่างกันหลายวัน จึงถามทีละเรื่องได้
const solo = (at, mode, event, playerId) => entry(at, mode, event, { playerId });
const stop = (at, mode, message) =>
    entry(at, mode, 'game_abort', {}, { message: `${LABEL[mode]} ${message}` });
const edges = [
    solo('2026-11-01 10:00:00', 'solo_traffic', 'solo_traffic_buy', 'fah'),
    // เปิดโต๊ะไพ่แล้วเลิกก่อนจบตาแรก
    start('2026-11-03 20:00:00', 'poker5', ['nun', 'mark']),
    stop('2026-11-03 20:01:00', 'poker5', 'หัวห้องจบโต๊ะ ระหว่างเกม (จบกลางคัน)'),
    // จบหลังเที่ยงคืน แล้ววันนั้นมีคนอื่นเล่นเกมเดียวกัน
    start('2026-11-05 23:55:00', 'insider', ['fah', 'mark']),
    end('2026-11-06 00:10:00', 'insider', ['fah', 'mark'], 'หมดเวลา ทุกคนแพ้'),
    start('2026-11-06 20:00:00', 'insider', ['oat', 'nun']),
    end('2026-11-06 20:10:00', 'insider', ['oat', 'nun'], 'คนทายชนะ!'),
    // เกมเดี่ยวคร่อมเที่ยงคืน แล้ววันใหม่ไม่ได้เล่นอีก
    solo('2026-11-08 23:55:00', 'solo_wordle', 'game_start', 'fah'),
    solo('2026-11-09 00:05:00', 'solo_wordle', 'game_end', 'fah'),
    // โอ๊ตออกก่อนจบ · รอบถัดมาหัวห้องสั่งเลิก (บรรทัดนั้นไม่บอกว่าใครอยู่)
    start('2026-11-11 20:00:00', 'undercover', ['fah', 'mark', 'oat']),
    end('2026-11-11 20:20:00', 'undercover', ['fah', 'mark'], 'คนส่วนใหญ่ชนะ!'),
    start('2026-11-11 20:30:00', 'undercover', ['fah', 'mark', 'oat']),
    stop('2026-11-11 20:35:00', 'undercover', 'หัวห้องจบโต๊ะ ระหว่างเกม (จบกลางคัน)'),
    // เกมเดียวยาวห้าชั่วโมง
    start('2026-11-13 22:00:00', 'setthi', ['fah', 'mark']),
    end('2026-11-14 03:20:00', 'setthi', ['fah', 'mark'], 'fah ชนะ'),
    // ทั้งวันมีแต่เกมทดสอบ
    start('2026-11-16 20:00:00', 'insider', ['fah'], { debugUsed: true }),
    // ไม่มีบันทึกตอนจบ แล้วห้องเดิมกำลังเล่นเกมเดิมอยู่ตอนนี้
    start('2026-11-18 20:00:00', 'insider', ['fah', 'mark']),
    // มาร์คลุกหลังตาแรก · สองตาสุดท้ายเหลือแต่บอท
    start('2026-11-20 20:00:00', 'poker5', ['nun', 'mark']),
    end('2026-11-20 20:05:00', 'poker5', ['nun', 'mark'], 'nun ชนะมือที่ 1'),
    end('2026-11-20 20:10:00', 'poker5', ['nun'], 'nun ชนะมือที่ 2'),
    end('2026-11-20 20:15:00', 'poker5', [], 'บอทชนะมือที่ 3', { bots: 2 }),
    end('2026-11-20 20:20:00', 'poker5', [], 'บอทชนะมือที่ 4', { bots: 2 }),
    // เปิดร้านค้างไว้ข้ามคืน: วันใหม่มีแต่บรรทัดย้ายทำเลกับแข่งจบ
    solo('2026-11-22 23:50:00', 'solo_market', 'solo_market_open', 'oat'),
    solo('2026-11-23 00:20:00', 'solo_market', 'solo_market_move', 'oat'),
    solo('2026-11-23 09:20:00', 'solo_market', 'solo_market_race', 'oat'),
    // รอบเก่าที่จดแค่จำนวนคน ไม่มีรหัสว่าใครเล่น และเป็นรอบเดียวของวัน
    entry('2026-11-25 20:00:00', 'coup', 'game_start', { playerCount: 5 }),
    // ฟ้ากับมาร์คเล่นข้ามเที่ยงคืนสามคืนติด · คืนสุดท้ายแล้วคนอื่นมาเล่นเกมเดียวกัน
    ...['27', '28', '29'].flatMap((day, index) => [
        start(`2026-11-${day} 23:50:00`, 'avalon', ['fah', 'mark']),
        end(`2026-11-${28 + index} 00:10:00`, 'avalon', ['fah', 'mark'], 'ฝ่ายดีชนะ'),
    ]),
    start('2026-11-30 14:00:00', 'avalon', ['oat', 'nun']),
    end('2026-11-30 14:20:00', 'avalon', ['oat', 'nun'], 'ฝ่ายร้ายชนะ'),
    // ทายคำตอนเช้า คิดออกตอนเย็น
    solo('2026-12-02 08:00:00', 'solo_wordle', 'game_start', 'fah'),
    solo('2026-12-02 20:00:00', 'solo_wordle', 'game_end', 'fah'),
];
async function edgeCases(name, open) {
    const { archive, spans } = await open(edges);
    const context = { players: PLAYERS, liveRooms: new Map([['room-insider', 'insider']]) };
    const on = async (from, to = from, extra = {}) => {
        const raw = { period: 'range', from, to, ...extra },
            { totals, people } = await archive.getPlays(raw, context),
            { rounds } = await archive.getRounds(raw, context);
        return { totals: [totals.people, totals.rounds], people, rounds, lines: rounds.map((round) => [round.day.slice(5), round.state, round.rounds]) };
    };
    const day = async (...args) => { const { totals, lines } = await on(...args); return { totals, lines }; };
    same(await day('2026-11-01'), { totals: [0, 0], lines: [] }, `${name}: buying something in a solo game is not a round`);
    same(await day('2026-11-03'), { totals: [2, 0], lines: [['11-03', 'stopped', 0]] }, `${name}: a table closed before its first hand ended has no round, but still has its line`);
    same(await day('2026-11-06'), { totals: [2, 1], lines: [['11-06', 'done', 1]] }, `${name}: finishing last night's game is not playing today`);
    same(await day('2026-11-05', '2026-11-06'), { totals: [4, 2], lines: [['11-06', 'done', 1], ['11-05', 'done', 1]] }, `${name}: both days together keep everyone`);
    same(await day('2026-11-08'), { totals: [1, 1], lines: [['11-08', 'done', 1]] }, `${name}: a solo game belongs to the day it began`);
    same(await day('2026-11-09'), { totals: [0, 0], lines: [] }, `${name}: and is not counted again the next day`);
    same(await day('2026-11-13', '2026-11-14'), { totals: [2, 1], lines: [['11-13', 'done', 1]] }, `${name}: a five-hour game is one line`);
    same(await day('2026-11-14'), { totals: [0, 0], lines: [] }, `${name}: its end adds nothing to the next day`);
    const tests = await on('2026-11-16');
    same([tests.totals, tests.rounds.map((round) => round.test)], [[0, 0], [true]], `${name}: a day with nothing but a test game still shows its line`);
    same(await day('2026-11-18'), { totals: [2, 1], lines: [['11-18', 'open', 1]] }, `${name}: an old round is not "playing" because its room plays again today`);
    same(await day('2026-11-20'), { totals: [2, 2], lines: [['11-20', 'done', 2]] }, `${name}: hands played only by bots are not counted`);
    same(await day('2026-11-20', '2026-11-20', { playerId: 'mark' }), { totals: [1, 1], lines: [['11-20', 'done', 1]] }, `${name}: one person is credited with the hands they sat in`);
    same(await day('2026-11-23'), { totals: [1, 1], lines: [['11-23', 'open', 1]] }, `${name}: a shop left open overnight is one visit a day`);
    same(await day('2026-11-25'), { totals: [0, 1], lines: [['11-25', 'open', 1]] }, `${name}: a round without player ids is still a round with a line`);
    same(await day('2026-11-28'), { totals: [2, 1], lines: [['11-28', 'done', 1]] }, `${name}: playing past midnight every night is one round a night`);
    same(await day('2026-11-30'), { totals: [2, 1], lines: [['11-30', 'done', 1]] }, `${name}: after three such nights the last one still belongs to the evening it began`);
    same(await day('2026-11-30', '2026-11-30', { playerId: 'fah' }), { totals: [0, 0], lines: [] }, `${name}: also for one of them alone`);
    same(await day('2026-11-27', '2026-11-30', { playerId: 'fah' }), { totals: [1, 3], lines: [['11-29', 'done', 1], ['11-28', 'done', 1], ['11-27', 'done', 1]] }, `${name}: three nights are three rounds`);
    same(await day('2026-12-02'), { totals: [1, 1], lines: [['12-02', 'done', 1]] }, `${name}: a puzzle solved twelve hours later is one round`);
    const mine = await on('2026-11-11', '2026-11-11', { playerId: 'oat' });
    same(mine.rounds.map((round) => [round.state, round.result]), [['stopped', 'หัวห้องสั่งจบเกม'], ['done', 'คนส่วนใหญ่ชนะ!']], `${name}: someone who left early still sees how the round ended`);
    // ยอดด้านบน = ผลรวมของแถว ไม่ว่าจะดูทุกคนหรือทีละคน
    for (const playerId of ['', 'fah', 'mark', 'oat', 'nun']) {
        const all = [], people = new Set();
        let before = '';
        do {
            const page = await archive.getRounds({ period: 'all', playerId, before }, context);
            all.push(...page.rounds.filter((round) => !round.test));
            before = page.next;
        } while (before);
        all.forEach((round) => round.players.forEach((id) => people.add(id)));
        const { totals } = await archive.getPlays({ period: 'all', playerId }, context);
        same([playerId ? people.has(playerId) : people.size, all.reduce((sum, round) => sum + round.rounds, 0)], [playerId ? true : totals.people, totals.rounds], `${name}: lines and totals agree for ${playerId || 'everyone'}`);
    }
    // ถามเฉพาะวันที่มีการเล่น ไม่ลากช่วงว่างระหว่างวันออกมาด้วย
    if (spans) {
        spans.length = 0;
        await archive.getRounds({ period: 'all', playerId: 'nun' }, context);
        ok(spans.length > 2 && spans.every((hours) => hours <= 60), `${name}: distant days are read one by one (${spans})`);
    }
    // "ทั้งหมด" เริ่มที่เวลาของบันทึกแรก แต่ต้องนับเป็นวันเต็ม
    const all = await archive.getPlays({ period: 'all' }, context);
    same([all.range.days, all.points.length], [56, 56], `${name}: all time counts whole days`);
}

// ยอดที่บวกไม่สำเร็จต้องไม่ดูเหมือนยอดปัจจุบัน · เซิร์ฟเวอร์สองตัวที่ซ้อนกันตอน deploy ต้องเห็นของกันและกัน
async function neverStale() {
    const make = (root, daily) => createActivityArchive({ useDatabase: true, model: root, dailyModel: daily, now: () => now, dailyRefreshMs: 60000 });
    const root = createTestModel(), daily = createTestModel(), archive = make(root, daily);
    await importInto(archive);
    const count = async (from, raw) => (await from.getPlays({ period: 'range', ...raw }, {})).totals.rounds;
    const before = await count(archive);
    const replace = daily.replaceOne;
    daily.replaceOne = async () => { throw new Error('refused'); };
    archive.add(start('2026-12-26 21:25:00', 'insider', ['fah', 'mark']));
    await assert.rejects(count(archive, { fresh: '1' }), /refused/);
    await assert.rejects(count(archive), /refused/, 'an old total is not passed off as the current one');
    await assert.rejects(archive.getRounds({ period: 'range' }, {}), /refused/);
    checks += 3;
    daily.replaceOne = replace;
    same(await count(archive), before + 1, 'and the page recovers by itself');
    const next = make(root, daily);
    await importInto(next);
    same(await count(next), before + 1, 'the new server starts with the same total');
    archive.add(start('2026-12-26 21:26:00', 'undercover', ['oat', 'nun']));
    same([await count(archive, { fresh: '1' }), await count(next, { fresh: '1' })], [before + 2, before + 2], 'pressing refresh also picks up what the old server just counted');
}

// หน้าแอดมินต้องตอบได้ทันที แม้มีงานช้าค้างอยู่ก่อนหน้า
async function neverQueued() {
    const root = createTestModel(),
        daily = createTestModel();
    const archive = createActivityArchive({ useDatabase: true, model: root, dailyModel: daily, now: () => now, dailyRefreshMs: 60000 });
    await archive.init();
    await archive.importLogs({ async *exportEntries() { yield* history; } });
    const find = root.find;
    let release;
    const blocked = new Promise((resolve) => { release = resolve; });
    root.find = (...args) => {
        const query = find(...args), cursor = query.cursor.bind(query);
        query.cursor = () => {
            const rows = cursor();
            return { async *[Symbol.asyncIterator]() { await blocked; yield* rows; }, close: rows.close };
        };
        return query;
    };
    const slow = archive.getReport({ period: 'all', playerId: 'nun' }, {});
    const quick = await Promise.race([
        archive.getPlays({ period: 'all' }, {}).then((data) => data.totals.people),
        new Promise((resolve) => setTimeout(resolve, 1000, 'stuck')),
    ]);
    same(quick, 4, 'the overview answers while someone else runs a slow search');
    release();
    ok((await slow).activity.total > 0, 'the slow search still finishes');
    root.find = find;
    // เปิดเซิร์ฟเวอร์รอบใหม่: ของที่มีอยู่แล้วไม่ถูกเขียนซ้ำ
    let writes = 0;
    const write = root.bulkWrite;
    root.bulkWrite = async (operations) => { writes += operations.length; return write(operations); };
    const again = createActivityArchive({ useDatabase: true, model: root, dailyModel: daily, now: () => now, dailyRefreshMs: 60000 });
    await again.init();
    const extra = end('2026-12-26 21:29:00', 'undercover', ['fah'], 'จบ');
    await again.importLogs({ async *exportEntries() { yield* history; yield extra; } });
    same(writes, 1, 'a restart writes only the record that was missing');
    same((await again.getPlays({ period: 'range' }, {})).totals.people, 4, 'totals are ready right after a restart');
}

const importInto = async (archive, rows = history) => {
    await archive.init();
    await archive.importLogs({ async *exportEntries() { yield* rows; } });
};
async function runAll() {
    pureCases();
    await filterCases();
    await archiveCases('database', async () => {
        let opened = 0;
        const archive = createActivityArchive({
            useDatabase: true,
            model: createTestModel(new Map(), (event) => { if (event === 'open') opened++; }),
            dailyModel: createTestModel(),
            now: () => now,
            dailyRefreshMs: 0,
        });
        await importInto(archive);
        return { archive, scans: () => opened };
    });
    await edgeCases('database', async (rows) => {
        const model = createTestModel(), find = model.find, spans = [];
        model.find = (filter, ...rest) => {
            if (filter?.at?.$gte) spans.push((filter.at.$lte - filter.at.$gte) / 36e5);
            return find(filter, ...rest);
        };
        const archive = createActivityArchive({ useDatabase: true, model, dailyModel: createTestModel(), now: () => now, dailyRefreshMs: 0 });
        await importInto(archive, rows);
        return { archive, spans };
    });
    const fs = require('node:fs'), os = require('node:os'), path = require('node:path');
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'admin-plays-'));
    try {
        await archiveCases('file', async () => {
            const archive = createActivityArchive({ useDatabase: false, file: path.join(dir, 'archive.ndjson'), now: () => now, dailyRefreshMs: 0 });
            await importInto(archive);
            return { archive, scans: () => 0 };
        });
        await edgeCases('file', async (rows) => {
            const archive = createActivityArchive({ useDatabase: false, file: path.join(dir, 'edges.ndjson'), now: () => now, dailyRefreshMs: 0 });
            await importInto(archive, rows);
            return { archive };
        });
    } finally {
        fs.rmSync(dir, { recursive: true, force: true });
    }
    await neverQueued();
    await neverStale();
}

module.exports = { filterCases, archiveCases, edgeCases, importInto, now, checked: () => checks };
if (require.main === module)
    runAll()
        .then(() => console.log(`Admin plays: ${checks} checks passed`))
        .catch((error) => {
            console.error(error);
            process.exitCode = 1;
        });

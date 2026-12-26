'use strict';
// ลบผู้เล่น = ชื่อ รหัส และข้อมูลของคนนั้นหายจากทุกที่ แต่ยอดรวมกับแถวของคนอื่นเหมือนเดิม
// คนที่ถูกลบเปิดเว็บอีกครั้งได้บัญชีใหม่ · ปิดเครื่องกลางทางแล้วทำต่อจนจบ
//   node scripts/smoke-delete-player.js
//   DATA_TEST_MONGO_URL=mongodb://127.0.0.1:27099 node scripts/smoke-delete-player.js   (เพิ่มรอบ MongoDB ในเครื่องเท่านั้น)
require('./isolateTestData');
process.env.SAVE_LIMIT_MS ||= '1500'; // งานเก็บกวาดเริ่มหลังเวลานี้ ไม่ต้องรอนานเท่าของจริง
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { randomUUID, randomBytes } = require('node:crypto');
const { sign } = require('cookie-signature');
const { normalizeEntry } = require('../managers/serverLogManager');

let checks = 0;
const ok = (value, label) => { assert.ok(value, label); checks++; };
const same = (actual, expected, label) => { assert.deepEqual(actual, expected, label); checks++; };
const wait = ms => new Promise(resolve => setTimeout(resolve, ms));
const DAY = 86400000;
const LABEL = 'ผู้เล่นที่ลบบัญชี';
const NAMES = { may: 'น้องเมย์', oam: 'โอมเพี้ยง', may2: 'น้องเมย์2', ton: 'TonKla77', bulkA: 'Somchai Jr.', bulkB: 'guest555123', banned: 'ตัวป่วน', crash: 'Kanya88', guest: 'guest777001' };
const OLD_NAME = 'เมย์เก่า';

function seed() {
    const id = Object.fromEntries(Object.keys(NAMES).map(name => [name, randomUUID()]));
    const start = Math.floor((Date.now() + 7 * 3600000) / DAY) * DAY - 7 * 3600000; // เที่ยงคืนไทยวันนี้
    const iso = (daysAgo, minutes = 0) => new Date(start - daysAgo * DAY + 12 * 3600000 + minutes * 60000).toISOString();
    const people = Object.keys(id), full = people.filter(name => name !== 'guest');
    const rows = {
        players: people.map(name => ({ playerId: id[name], playerName: NAMES[name], color: '#3498db', avatar: name === 'guest' ? '👤' : '🐼', avatarFrame: 'none', isSiteAdmin: false, recoveryCode: 'CODE' + randomBytes(4).toString('hex').toUpperCase(), ...(name === 'guest' ? {} : { googleSub: 'sub-' + name, googleEmail: name + '@example.com' }), createdAt: iso(30), lastSeen: iso(3) })),
        playerstats: full.map(name => ({ playerId: id[name], playerName: NAMES[name], totalGames: 3, wins: 1, losses: 2, lastPlayedAt: iso(3), gameHistory: [
            { mode: 'liar', roomId: 'R1', roomName: 'ห้องหนึ่ง', winnerName: NAMES.may, resultText: `${NAMES.may} รอดเป็นคนสุดท้าย`, timestamp: iso(3) },
            { mode: 'setthi', roomId: 'R2', roomName: 'ห้องสอง', winnerName: `${NAMES.may2}, ${NAMES.may}`, resultText: `${NAMES.may2}, ${NAMES.may} ชนะร่วม · ทรัพย์สิน 5,000`, timestamp: iso(4) }] })),
        wallets: full.map(name => ({ playerId: id[name], balance: 700, lastDailyClaim: null, ledger: [{ at: iso(3), delta: -300, reason: 'pokdeng-bet' }] })),
        solostats: full.map(name => ({ playerId: id[name], gameId: 'wordle', data: { played: 3, wins: 2 } })),
        setthigolds: full.map(name => ({ playerId: id[name], gold: 50, history: [{ delta: 50, reason: 'game' }] })),
        contentmemories: full.map(name => ({ playerId: id[name], seen: { insider: [['w1', 1]] } })),
        adminmessagethreads: full.map(name => ({ playerId: id[name], playerName: NAMES[name], messages: [{ messageId: 'm-' + name, sender: 'user', body: 'ช่วยด้วย', createdAt: iso(3), readAt: null }], createdAt: iso(3), updatedAt: iso(3), lastMessageAt: iso(3) })),
        bannedplayers: [{ playerId: id.banned, playerName: NAMES.banned, reason: 'ก่อกวน', bannedAt: iso(2), bannedBy: 'Admin', expiresAt: null, isPermanent: true }],
        mysterycases: [{ caseId: 'case-1', source: 'ai', status: 'verified', case: { id: 'case-1', title: 'คดีทดสอบ' }, checks: {}, plays: 2, reporters: [id.may, id.oam], createdAt: iso(3) }]
    };
    const chat = {
        version: 1, config: {},
        messages: full.map((name, index) => ({ id: 'chat-' + name, kind: 'text', playerId: id[name], playerName: NAMES[name], text: 'ข้อความของ ' + name, createdAt: iso(1, index), reports: name === 'oam' ? [id.may, id.ton] : [], hidden: false })),
        mutes: [{ playerId: id.bulkA, playerName: NAMES.bulkA, until: new Date(Date.now() + DAY).toISOString(), by: 'Admin', reason: '' }]
    };
    const seasons = {
        current: { number: 2, name: 'Season 2', startedAt: iso(20) },
        archived: [{ number: 1, name: 'Season 1', startedAt: iso(60), endedAt: iso(20), totalPlayers: full.length, totalGames: 9, entries: full.map((name, index) => ({ rank: index + 1, playerId: id[name], playerName: NAMES[name], totalGames: 9 - index, wins: 9 - index, losses: 0, winRate: 100 })) }]
    };
    const seasonBackup = Object.fromEntries(rows.playerstats.map(row => [row.playerId, row]));

    // ประวัติกิจกรรม: เมื่อ 10 วันก่อนเธอใช้ชื่อเก่า · 3 วันก่อนใช้ชื่อปัจจุบัน
    const history = [], expected = {};
    let serial = 0;
    function row(label, daysAgo, entry, after = {}) {
        const at = iso(daysAgo, ++serial), logId = Date.parse(at).toString(36).padStart(9, '0') + serial.toString(36).padStart(4, '0') + '00';
        history.push({ label, daysAgo, entry: { id: logId, timestamp: at, type: 'info', roomId: null, roomName: '', gameMode: null, gameModeLabel: null, bot: false, meta: {}, ...entry } });
        expected[label] = after;
    }
    const game = { category: 'game', gameMode: 'liar', gameModeLabel: '🃏 ไพ่โกหก' };
    const alias = 'ALIAS'; // รหัสแทนตัว ไม่ใช่รหัสเดิม (เช็กแยกด้านล่าง)
    // ห้องที่เธออยู่ตอนใช้ชื่อเก่า
    row('old-join', 10, { category: 'join', roomId: 'R0', roomName: 'ห้องเก่า', gameMode: 'liar', gameModeLabel: '🃏 ไพ่โกหก', message: `${OLD_NAME} เข้าห้อง`, meta: { playerId: id.may, playerName: OLD_NAME } }, { message: `${LABEL} เข้าห้อง`, meta: { playerId: alias, playerName: LABEL } });
    row('old-start', 10, { ...game, roomId: 'R0', roomName: 'ห้องเก่า', message: '🃏 ไพ่โกหก เริ่มเกม (2 คน)', meta: { event: 'game_start', participantIds: [id.may, id.oam], players: `${OLD_NAME}, ${NAMES.oam}`, humans: 2, bots: 0, gameId: 'g0' } }, { meta: { participantIds: [alias, id.oam], players: `${LABEL}, ${NAMES.oam}` } });
    row('old-turn', 10, { ...game, roomId: 'R0', roomName: 'ห้องเก่า', message: `🃏 ${OLD_NAME} ลง 2 ใบ บอกว่าเป็น K` }, { message: `🃏 ${LABEL} ลง 2 ใบ บอกว่าเป็น K` });
    row('old-end', 10, { ...game, roomId: 'R0', roomName: 'ห้องเก่า', message: `🃏 ไพ่โกหก จบ — ${NAMES.oam} รอดเป็นคนสุดท้าย · 2 คน`, meta: { event: 'game_end', participantIds: [id.may, id.oam], humans: 2, bots: 0, gameId: 'g0', resultId: 'r0' } }, { meta: { participantIds: [alias, id.oam] } });
    row('old-leave', 10, { category: 'leave', roomId: 'R0', roomName: 'ห้องเก่า', message: `${OLD_NAME} ออกจากห้อง`, meta: { playerId: id.may } }, { message: `${LABEL} ออกจากห้อง`, meta: { playerId: alias } });
    // ห้องที่มีครบทุกคน
    row('join', 3, { category: 'join', roomId: 'R1', roomName: 'ห้องหนึ่ง', message: `${NAMES.may} เข้าห้อง`, meta: { playerId: id.may, playerName: NAMES.may } }, { message: `${LABEL} เข้าห้อง`, meta: { playerId: alias, playerName: LABEL } });
    row('start', 3, { ...game, roomId: 'R1', roomName: 'ห้องหนึ่ง', message: `🃏 ไพ่โกหก เริ่มเกม (${full.length} คน)`, meta: { event: 'game_start', participantIds: full.map(name => id[name]), players: full.map(name => NAMES[name]).join(', '), humans: full.length, bots: 0, gameId: 'g1' } }, { meta: { participantIds: full.map(name => name === 'may' ? alias : id[name]), players: full.map(name => name === 'may' ? LABEL : NAMES[name]).join(', ') } });
    row('turn', 3, { ...game, roomId: 'R1', roomName: 'ห้องหนึ่ง', message: `🃏 ${NAMES.may} ลง 2 ใบ บอกว่าเป็น K` }, { message: `🃏 ${LABEL} ลง 2 ใบ บอกว่าเป็น K` });
    row('turn-similar', 3, { ...game, roomId: 'R1', roomName: 'ห้องหนึ่ง', message: `🃏 ${NAMES.may2} ลง 1 ใบ บอกว่าเป็น K` });
    row('turn-both', 3, { ...game, roomId: 'R1', roomName: 'ห้องหนึ่ง', message: `🚨 ${NAMES.may2} จับได้! ${NAMES.may} โกหก` }, { message: `🚨 ${NAMES.may2} จับได้! ${LABEL} โกหก` });
    row('turn-glued', 3, { ...game, gameMode: 'codenames', gameModeLabel: '🕵️ โค้ดเนม', roomId: 'R1', roomName: 'ห้องหนึ่ง', message: `🔴 ${NAMES.may}เปิด "แมว" ถูกสี` }, { message: `🔴 ${LABEL}เปิด "แมว" ถูกสี` });
    row('end', 3, { ...game, roomId: 'R1', roomName: 'ห้องหนึ่ง', message: `🃏 ไพ่โกหก จบ — ${NAMES.may} รอดเป็นคนสุดท้าย · ${full.length} คน`, meta: { event: 'game_end', participantIds: full.map(name => id[name]), humans: full.length, bots: 0, gameId: 'g1', resultId: 'r1' } }, { message: `🃏 ไพ่โกหก จบ — ${LABEL} รอดเป็นคนสุดท้าย · ${full.length} คน`, meta: { participantIds: full.map(name => name === 'may' ? alias : id[name]) } });
    // เล่นคนเดียว
    row('solo-start', 3, { category: 'game', gameMode: 'solo_wordle', gameModeLabel: '🟩 ทายคำ', message: `🟩 ${NAMES.may} เริ่มเล่น`, meta: { event: 'game_start', playerId: id.may, playerName: NAMES.may, humans: 1 } }, { message: `🟩 ${LABEL} เริ่มเล่น`, meta: { playerId: alias, playerName: LABEL } });
    row('solo-end', 3, { category: 'game', gameMode: 'solo_wordle', gameModeLabel: '🟩 ทายคำ', message: `🟩 ${NAMES.may} เล่นจบ`, meta: { event: 'game_end', playerId: id.may, playerName: NAMES.may, humans: 1 } }, { message: `🟩 ${LABEL} เล่นจบ`, meta: { playerId: alias, playerName: LABEL } });
    // หลังบ้านกับแชทโลก: ข้อความที่เธอพิมพ์หายไป ของคนอื่นอยู่ครบ
    row('admin', 3, { category: 'admin', roomName: 'ระบบ', message: `Admin แก้ไขสถิติ ${NAMES.may}` }, { message: `Admin แก้ไขสถิติ ${LABEL}` });
    row('chat', 3, { category: 'chat', roomName: 'แชทโลก', message: `💬 ${NAMES.may}: เจอกันสองทุ่ม`, meta: { event: 'world_chat_message', playerId: id.may, playerName: NAMES.may, messageId: 'x1' } }, { message: `💬 ${LABEL}: (ลบข้อความแล้ว)`, meta: { playerId: alias, playerName: LABEL } });
    row('chat-report', 3, { category: 'chat', roomName: 'แชทโลก', message: `🚩 ${NAMES.oam} รายงานข้อความของ ${NAMES.may} (1/3)`, meta: { event: 'world_chat_report', playerId: id.oam, playerName: NAMES.oam, messageId: 'x1', author: id.may } }, { message: `🚩 ${NAMES.oam} รายงานข้อความของ ${LABEL} (1/3)`, meta: { author: alias } });
    row('chat-quote', 3, { category: 'admin', roomName: 'ระบบ', message: `Admin ลบข้อความแชทโลกของ ${NAMES.may}: "เจอกันสองทุ่ม"`, meta: { event: 'world_chat_delete', playerId: id.may, playerName: NAMES.may, messageId: 'x1' } }, { message: `Admin ลบข้อความแชทโลกของ ${LABEL}`, meta: { playerId: alias, playerName: LABEL } });
    row('chat-other', 3, { category: 'chat', roomName: 'แชทโลก', message: `💬 ${NAMES.oam}: สวัสดีทุกคน`, meta: { event: 'world_chat_message', playerId: id.oam, playerName: NAMES.oam, messageId: 'x2' } });
    // ห้องที่เธอไม่เคยอยู่: คนอื่นที่ชื่อซ้ำกันพอดี
    row('namesake', 3, { ...game, roomId: 'R9', roomName: 'ห้องอื่น', message: `🃏 ${NAMES.may} ลง 1 ใบ บอกว่าเป็น A` });
    row('namesake-start', 3, { ...game, roomId: 'R9', roomName: 'ห้องอื่น', message: '🃏 ไพ่โกหก เริ่มเกม (2 คน)', meta: { event: 'game_start', participantIds: [id.oam, id.ton], humans: 2, bots: 0, gameId: 'g9' } });
    return { id, rows, chat, seasons, seasonBackup, history, expected };
}

const byPlayer = (list, value = row => row) => Object.fromEntries(list.map(row => [row.playerId, value(row)]));
const archiveKey = entry => entry.meta.resultId ? 'result:' + require('node:crypto').createHash('sha256').update(JSON.stringify([entry.roomId, entry.gameMode, entry.meta.resultId])).digest('hex') : 'log:' + entry.id;
// บันทึกหลังบ้านเก็บแค่ 7 วัน
const recent = data => data.history.filter(item => item.daysAgo < 7).map(item => normalizeEntry(item.entry));

/** ที่เก็บแบบไฟล์: ใส่ข้อมูลตั้งต้น · อ่านทุกตัวอักษรที่เหลืออยู่ */
function fileStore(folder) {
    const file = name => path.join(folder, name), json = (name, data) => fs.writeFileSync(file(name), JSON.stringify(data));
    return {
        env: { GAME_DATA_DIR: folder },
        async fill(data) {
            const { rows } = data;
            fs.mkdirSync(file('backups'), { recursive: true });
            json('players.json', byPlayer(rows.players));
            json('playerStats.json', byPlayer(rows.playerstats));
            json('wallets.json', byPlayer(rows.wallets));
            json('soloStats.json', Object.fromEntries(rows.solostats.map(row => [`${row.gameId}:${row.playerId}`, row])));
            json('setthiGold.json', byPlayer(rows.setthigolds));
            json('contentMemory.json', byPlayer(rows.contentmemories, row => row.seen));
            json('adminMessages.json', byPlayer(rows.adminmessagethreads));
            json('bannedPlayers.json', byPlayer(rows.bannedplayers));
            json('mysteryCases.json', rows.mysterycases);
            json('worldChat.json', data.chat);
            json('seasons.json', data.seasons);
            json('backups/playerStats-season-1.json', data.seasonBackup);
            fs.writeFileSync(file('activityArchive.ndjson'), data.history.map(({ entry }) => JSON.stringify({ key: archiveKey(entry), entry })).join('\n') + '\n');
            fs.writeFileSync(file('serverLogs.ndjson'), recent(data).map(entry => JSON.stringify(entry)).join('\n') + '\n');
        },
        async dump() { return filesText(folder); },
        async archive() { return new Map(fs.readFileSync(file('activityArchive.ndjson'), 'utf8').split('\n').filter(Boolean).map(line => { const { key, entry } = JSON.parse(line); return [key, entry]; })); },
        async logs() { return new Map(fs.readFileSync(file('serverLogs.ndjson'), 'utf8').split('\n').filter(Boolean).map(line => { const entry = JSON.parse(line); return [entry.id, entry]; })); },
        async putBack(player) { json('players.json', { ...JSON.parse(fs.readFileSync(file('players.json'), 'utf8')), [player.playerId]: player }); },
        // เขียนอะไรลงโฟลเดอร์ข้อมูลไม่ได้เลย
        async readOnly(on) { fs.chmodSync(folder, on ? 0o500 : 0o700); },
        async close() {}
    };
}

/** ทุกไฟล์ในโฟลเดอร์ข้อมูล ยกเว้นสำรองรายวัน (เก็บไม่เกิน 5 สัปดาห์ แล้วลบเอง) กับห้องที่ยังเปิดอยู่ */
function filesText(folder) {
    return fs.readdirSync(folder, { recursive: true, withFileTypes: true })
        .filter(item => item.isFile() && !/backups[\\/]\d{4}-/.test(path.join(item.parentPath, item.name)) && item.name !== 'rooms.json')
        .map(item => {
            try {
                return `\n## ${item.name}\n` + fs.readFileSync(path.join(item.parentPath, item.name), 'utf8');
            } catch (error) {
                if (error.code === 'ENOENT') return ''; // ไฟล์ชั่วคราวที่เว็บเพิ่งเปลี่ยนชื่อเป็นไฟล์จริง
                throw error;
            }
        }).join('');
}

/** ที่เก็บแบบ MongoDB (ฐานข้อมูลทดสอบของรอบนี้ ลบทิ้งตอนจบ) */
async function mongoStore(url, folder) {
    const target = new URL(url);
    if (!['127.0.0.1', 'localhost'].includes(target.hostname)) throw new Error('DATA_TEST_MONGO_URL must be a local test database');
    target.pathname = '/insider_delete_' + randomBytes(5).toString('hex');
    const { MongoClient, BSON } = require('mongoose').mongo;
    const client = await new MongoClient(target.href).connect(), db = client.db();
    const dates = row => Object.fromEntries(Object.entries(row).map(([key, value]) => [key, /At$|^lastSeen$/.test(key) && value ? new Date(value) : value]));
    return {
        env: { GAME_DATA_DIR: folder, MONGO_URL: target.href },
        async fill(data) {
            fs.mkdirSync(path.join(folder, 'backups'), { recursive: true });
            for (const [name, rows] of Object.entries(data.rows)) await db.collection(name).insertMany(rows.map(dates));
            await db.collection('worldchatstates').insertOne({ key: 'main', payload: data.chat });
            await db.collection('seasonarchives').insertOne({ key: 'seasons', payload: data.seasons });
            await db.collection('activityarchives').insertMany(data.history.map(({ entry }) => ({ _id: archiveKey(entry), at: new Date(entry.timestamp), entry })));
            await db.collection('serverlogs').insertMany(recent(data).map(({ id, ...entry }) => ({ ...entry, logId: id, timestamp: new Date(entry.timestamp) })));
            // โฟลเดอร์ข้อมูลยังมีสำเนาเก่าได้ แม้ของจริงอยู่ในฐานข้อมูล
            fs.writeFileSync(path.join(folder, 'seasons.json'), JSON.stringify(data.seasons));
            fs.writeFileSync(path.join(folder, 'playerStats.json'), JSON.stringify(data.seasonBackup));
            fs.writeFileSync(path.join(folder, 'backups', 'playerStats-season-1.json'), JSON.stringify(data.seasonBackup));
        },
        async dump() {
            let text = filesText(folder);
            for (const { name } of await db.listCollections().toArray())
                if (name !== 'roomsnapshots') text += `\n## ${name}\n` + (await db.collection(name).find().toArray()).map(row => BSON.EJSON.stringify(row)).join('\n');
            return text;
        },
        async archive() { return new Map((await db.collection('activityarchives').find().toArray()).map(row => [row._id, row.entry])); },
        async logs() { return new Map((await db.collection('serverlogs').find().toArray()).map(row => [row.logId, row])); },
        async putBack(player) { await db.collection('players').insertOne(dates(player)); },
        async close() { await db.dropDatabase(); await client.close(); }
    };
}

/** เบราว์เซอร์จิ๋ว: เปิดหน้า ทำตามหน้าคั่นที่สลับไปหน้าอื่น จนได้หน้าจริง */
async function browse(base, route, { storage = {}, cookies = {} } = {}) {
    let url = new URL(route, base);
    const send = async (target, init = {}) => {
        const response = await fetch(target, { redirect: 'manual', ...init, headers: { ...init.headers, cookie: Object.entries(cookies).map(pair => pair.join('=')).join('; ') } });
        response.headers.getSetCookie().forEach(line => { const [pair] = line.split(';'), cut = pair.indexOf('='); cookies[pair.slice(0, cut)] = pair.slice(cut + 1); });
        return response;
    };
    for (let hop = 0; hop < 9; hop++) {
        const response = await send(url);
        if (response.status >= 300 && response.status < 400) { url = new URL(response.headers.get('location'), url); continue; }
        const html = await response.text(), script = /<script>([\s\S]*?)<\/script>/.exec(html)?.[1] || '';
        if (!script.includes("'/api/identity/start'")) return { url, html, status: response.status, storage, cookies };
        // หน้าคั่น views/identity.ejs: รันสคริปต์จริงของหน้านั้น จนมันพาไปต่อ หรือหยุดถามคน
        let next = null;
        const nodes = {}, node = name => nodes[name] ||= { hidden: name !== 'wait', textContent: '', value: '' };
        const location = { href: url.href, pathname: url.pathname, search: url.search, hash: url.hash, replace: value => { next = value; }, reload: () => { next = url.href; } };
        const localStorage = { getItem: key => storage[key] ?? null, setItem: (key, value) => { storage[key] = String(value); }, removeItem: key => { delete storage[key]; } };
        const document = { getElementById: node, querySelector: () => null, get cookie() { return Object.entries(cookies).map(pair => pair.join('=')).join('; '); } };
        const sandbox = { URL, console, location, document, localStorage, sessionStorage: localStorage, fetch: (target, init) => send(new URL(target, url), init) };
        sandbox.window = sandbox;
        vm.runInNewContext(script, sandbox);
        const stopped = () => nodes.check?.hidden === false || nodes.problem?.hidden === false;
        for (let i = 0; i < 80 && !next && !stopped(); i++) await wait(25);
        if (!next) return { url, html, status: response.status, storage, cookies, asked: true };
        url = new URL(next, url);
    }
    throw new Error('the page never stops reloading');
}
const cookieFor = playerId => ({ insider_pid: encodeURIComponent('s:' + sign(playerId, 'test-secret')) });
const idIn = cookies => decodeURIComponent(cookies.insider_pid || '').slice(2).split('.')[0];

async function run(label, store) {
    const data = seed(), { id, expected } = data, first = checks;
    await store.fill(data);
    let app = null;
    const ready = async () => { await app.until(() => app.logs().includes('[activity archive] ready ('), 'history is ready', 30000); };
    // ข้อความที่ตั้งใจให้เหลือ: คนอื่นที่ชื่อซ้ำในห้องที่เธอไม่เคยอยู่
    const namesake = data.history.find(item => item.label === 'namesake').entry.message;
    const traces = async (...names) => {
        const text = (await store.dump()).replaceAll(namesake, ''), found = [];
        for (const name of names) {
            if (text.includes(id[name])) found.push([name, 'id', text.lastIndexOf('## ', text.indexOf(id[name]))]);
            for (const word of [NAMES[name], ...(name === 'may' ? [OLD_NAME] : []), 'sub-' + name + '"', name + '@example.com'])
                for (let at = text.indexOf(word); at >= 0; at = text.indexOf(word, at + 1))
                    if (!(word === NAMES.may && text[at + word.length] === '2')) { found.push([name, word, text.lastIndexOf('## ', at)]); break; }
        }
        return found.map(([name, what, at]) => `${name} ${what} in ${text.slice(at + 3, text.indexOf('\n', at))}`);
    };
    const gone = async (what, ...names) => {
        let left;
        for (const end = Date.now() + 25000; Date.now() < end; await wait(300)) if (!(left = await traces(...names)).length) break;
        same(left, [], what);
    };
    try {
        app = await require('./appTestServer')(store.env);
        await ready();
        let admin = await app.admin();
        const json = async route => (await admin.get(route)).json();
        const day = at => new Date(Date.parse(at) + 7 * 3600000).toISOString().slice(0, 10);
        const past = `period=range&from=${day(data.history[0].entry.timestamp)}&to=${day(data.history.at(-1).entry.timestamp)}`;
        const plays = async () => json('/admin/api/plays?' + past);
        const before = await plays();
        same(before.totals.people, 8, 'the history knows everybody who played');

        // กำลังเล่นอยู่กับเพื่อนอีกสองคนตอนที่ถูกลบ
        const tab = async name => { const socket = await app.connect({ extraHeaders: { cookie: `insider_pid=${cookieFor(id[name]).insider_pid}` } }); socket.emit('initPlayer', id[name]); return socket; };
        const may = await tab('may'), oam = await tab('oam'), ton = await tab('ton');
        const { roomId } = await may.ask('createRoom', { playerId: id.may, name: 'ห้องสด', gameMode: 'liardice', maxPlayers: 5 });
        for (const [name, socket] of [['oam', oam], ['ton', ton]]) ok((await socket.ask('joinRoom', { roomId, playerId: id[name] })).success, name + ' joins');
        const sit = () => [['may', may], ['oam', oam], ['ton', ton]].forEach(([name, socket]) => socket.connected && socket.emit('setRoom', { roomId, playerId: id[name] }));
        sit();
        await wait(300);
        let table = null;
        oam.on('liardice_state', state => { table = state; });
        ok((await may.ask('startGameFromLobby', { roomId })).success, 'she starts a game');
        for (const end = Date.now() + 12000; Date.now() < end && !table?.totalDice; await wait(200)) { sit(); oam.emit('liardice_requestState', { roomId }); }
        ok(table?.totalDice && table.players.some(player => player.name === NAMES.may), 'and it is running');
        const told = new Promise(resolve => may.once('playerDeleted', resolve)), left = new Promise(resolve => may.once('disconnect', resolve));
        const seen = new Promise(resolve => oam.on('roomUpdate', room => { if (!room.players.some(player => player.playerId === id.may)) resolve(room); }));

        if (store.readOnly) {
            await store.readOnly(true);
            const blocked = await admin.ask('admin_deletePlayer', { playerId: id.may });
            await store.readOnly(false);
            same([blocked.success, (await fetch(`${app.base}/api/player/${id.may}/profile`)).status, may.connected], [false, 200, true], 'nobody is deleted when it cannot be written down first');
        }
        const answer = await admin.ask('admin_deletePlayer', { playerId: id.may });
        ok(answer.success, 'the admin deletes her: ' + answer.error);
        const removed = (answer.removed || []).join(' · ');
        ok(['บัญชี', 'สถิติ', 'ชิป', 'เกมเดี่ยว', 'เหรียญ', 'แชทโลก', 'แอดมิน'].every(word => removed.includes(word)) && !removed.includes(id.may), 'and sees what was removed: ' + removed);
        ok((await Promise.race([told, wait(3000)]))?.message, 'her open page is told');
        await Promise.race([left, wait(3000)]);
        ok(!may.connected, 'and disconnected');
        const room = await Promise.race([seen, wait(3000)]);
        same(room?.players.map(player => player.playerId).sort(), [id.oam, id.ton].sort(), 'the other two still sit together');
        ok(!JSON.stringify(room).includes(NAMES.may + '"'), 'and the room no longer says her name');
        table = null;
        oam.emit('liardice_requestState', { roomId });
        await wait(300);
        ok(table?.totalDice && !table.players.some(player => player.name === NAMES.may), 'nor does the game that goes on without her');

        // เห็นผลทันทีบนหน้าเว็บ
        same((await fetch(`${app.base}/api/player/${id.may}/profile`)).status, 404, 'her profile is gone');
        const season = await (await fetch(app.base + '/api/seasons/1/leaderboard')).json();
        same(season.entries.map(entry => [entry.playerName, entry.playerId, entry.wins]), data.seasons.archived[0].entries.map(entry => entry.playerId === id.may ? [LABEL, null, entry.wins] : [entry.playerName, entry.playerId, entry.wins]), 'the closed season keeps her row without a name');
        const chat = await oam.ask('worldChat:history', {});
        same(chat.messages.map(message => message.id).includes('chat-may'), false, 'her world chat messages are gone');
        same(chat.messages.length, data.chat.messages.length - 1, 'other messages stay');
        ok(!JSON.stringify(await json('/admin/api/messages')).includes(id.may), 'her support thread is gone');

        // เบื้องหลัง: ประวัติ บันทึก ไฟล์ และสำเนา
        await gone('nothing of her is left anywhere', 'may');
        // เกมที่เธอเคยนั่งเพิ่งจบ: บรรทัดใหม่ต้องไม่พารหัสเดิมกลับลงบันทึก
        ok((await ton.ask('leaveRoom', { roomId, playerId: id.ton })).success, 'the friends end the game she was in');
        const ending = async () => [...(await store.logs()).values()].find(entry => entry.roomId === roomId && entry.meta?.event === 'game_end');
        for (const end = Date.now() + 15000; Date.now() < end && !(await ending()); await wait(300));
        same((await ending())?.meta.participantIds?.length, 3, 'its end is written down with everybody who played');
        same(await traces('may'), [], 'without her');
        const archive = await store.archive(), logs = await store.logs();
        const compare = (rows, find, what) => rows.forEach(({ label: name, entry }) => {
            const now = find(entry), want = { ...entry, ...expected[name], meta: { ...entry.meta, ...expected[name].meta } }, masked = structuredClone(now);
            const mark = value => /^deleted_[0-9a-f]{12}$/.test(value) ? 'ALIAS' : value;
            ['playerId', 'actorId', 'author'].forEach(key => { if (masked.meta?.[key]) masked.meta[key] = mark(masked.meta[key]); });
            if (masked.meta?.participantIds) masked.meta.participantIds = masked.meta.participantIds.map(mark);
            for (const key of ['message', 'category', 'roomId', 'gameMode']) assert.equal(masked[key] || null, want[key] || null, `${what} ${name}: ${key}`);
            for (const key of ['event', 'playerId', 'playerName', 'participantIds', 'players', 'gameId', 'author']) if (want.meta[key] !== undefined && (what !== 'archive' || key !== 'author')) assert.deepEqual(masked.meta?.[key], want.meta[key], `${what} ${name}: meta.${key}`);
            checks++;
        });
        compare(data.history, entry => archive.get(archiveKey(entry)), 'archive');
        compare(data.history.filter(item => item.daysAgo < 7), entry => logs.get(entry.id), 'log');
        const after = await plays();
        same([after.totals, after.games.map(item => [item.mode, item.rounds, item.people])], [before.totals, before.games.map(item => [item.mode, item.rounds, item.people])], 'the totals of those days do not move');
        const names = list => list.people.map(person => person.playerName === NAMES.may ? LABEL : person.playerName).sort();
        same(names(after), names(before), 'only her name changed there');
        const rounds = (await json('/admin/api/plays/rounds?' + past)).rounds;
        ok(rounds.some(round => round.result === `${LABEL} รอดเป็นคนสุดท้าย`), 'the round list shows the replacement');
        const raw = await json('/admin/api/insights?period=all&search=' + encodeURIComponent(NAMES.may));
        ok(!raw.activity.rows.some(row => row.roomId !== 'R9' && row.message.replaceAll(NAMES.may2, '').includes(NAMES.may)), 'searching for her finds nothing');

        // เธอเปิดเว็บอีกครั้ง
        const code = data.rows.players.find(player => player.playerId === id.may).recoveryCode;
        const memory = () => ({ insiderGamePlayerId: id.may, insiderGameRecoveryCode: code });
        for (const [what, state] of Object.entries({
            'with cookie and storage': { storage: memory(), cookies: cookieFor(id.may) },
            'with storage only': { storage: memory() },
            'with cookie only': { cookies: cookieFor(id.may) }
        })) {
            const page = await browse(app.base, '/rooms', state), fresh = idIn(page.cookies);
            ok(page.status === 200 && !page.asked, `${what}: straight in, no form`);
            ok(/^[0-9a-f-]{36}$/.test(fresh) && fresh !== id.may && page.storage.insiderGamePlayerId === fresh, `${what}: she is somebody new`);
            ok(page.storage.insiderGameRecoveryCode !== code, `${what}: the old code is forgotten`);
        }
        const link = await browse(app.base, `/rooms?playerId=${id.may}`, { storage: { insiderGamePlayerId: id.oam }, cookies: cookieFor(id.oam) });
        same([idIn(link.cookies), link.storage.insiderGamePlayerId], [id.oam, id.oam], 'an old link does not change who somebody else is');
        same((await (await fetch(app.base + '/api/identity/me', { headers: { cookie: `insider_pid=${cookieFor(id.may).insider_pid}` } })).json()).success, false, 'the old cookie is nobody');
        const stale = await tab('may');
        same(Boolean((await stale.ask('createRoom', { playerId: id.may, name: 'กลับมา', gameMode: 'liardice', maxPlayers: 4 })).success), false, 'an old tab cannot act as her');
        await wait(600);
        same(await traces('may'), [], 'and none of that brought her back');

        // แบนไว้แล้วลบ: เหลือแค่รหัส และยังเข้าไม่ได้
        ok((await admin.ask('admin_deletePlayer', { playerId: id.banned })).success, 'a banned player is deleted');
        const kept = await admin.ask('admin_getBanned', {});
        ok(JSON.stringify(kept).includes(id.banned) && !JSON.stringify(kept).includes(NAMES.banned), 'the ban stays, as an id only');
        const refused = await browse(app.base, '/rooms', { cookies: cookieFor(id.banned), storage: { insiderGamePlayerId: id.banned } });
        ok(refused.status === 403 && refused.html.includes('ก่อกวน') && idIn(refused.cookies) === id.banned, 'and still counts');

        // หลายคนพร้อมกัน · หนึ่งในนั้นเพิ่งโดนหัวห้องเตะ รายชื่อคนโดนเตะที่หัวห้องเห็นต้องไม่มีเธอค้างอยู่
        const next = (await oam.ask('createRoom', { playerId: id.oam, name: 'ห้องต่อมา', gameMode: 'liardice', maxPlayers: 5 })).roomId;
        oam.emit('setRoom', { roomId: next, playerId: id.oam });
        const shownOut = async () => { const update = new Promise(resolve => oam.once('roomUpdate', resolve)); oam.emit('requestRoomUpdate', { roomId: next }); return (await Promise.race([update, wait(3000)]))?.kicked?.map(player => player.playerId); };
        ok((await (await tab('bulkA')).ask('joinRoom', { roomId: next, playerId: id.bulkA })).success, 'somebody joins the next room');
        ok((await oam.ask('kickPlayer', { targetPlayerId: id.bulkA })).success, 'and the host shows them out');
        same(await shownOut(), [id.bulkA], 'the host sees who was shown out');
        const bulk = await admin.ask('admin_bulkDeletePlayers', { playerIds: [id.bulkA, id.bulkB, id.bulkA] });
        same([bulk.success, bulk.deletedCount], [true, 2], 'two people at once');
        same(await shownOut(), [], 'a deleted account is no longer on that list');
        await gone('both are gone everywhere', 'may', 'bulkA', 'bulkB');
        const clean = await admin.ask('admin_cleanupGhostPlayers', { minAgeHours: 24, dryRun: false });
        same([clean.success, clean.deletedCount], [true, 1], 'the guest clean-up uses the same routine');
        await gone('the guest too', 'guest');

        // ดับกลางทาง: ทำต่อเองตอนเปิดเครื่อง
        ok((await admin.ask('admin_deletePlayer', { playerId: id.crash })).success, 'one more');
        app.child.kill('SIGKILL');
        await new Promise(resolve => app.child.once('exit', resolve));
        ok((await traces('crash')).length > 0, 'the server stopped before it was finished');
        await store.putBack(data.rows.players.find(player => player.playerId === id.may)); // แถวเก่าโผล่กลับมาได้ เช่นกู้ไฟล์เดิม
        app = await require('./appTestServer')(store.env);
        await ready();
        admin = await app.admin();
        await gone('the rest is done after the restart', 'crash', 'may', 'bulkA', 'bulkB', 'guest');
        const later = await browse(app.base, '/rooms', { storage: memory(), cookies: cookieFor(id.may) });
        ok(idIn(later.cookies) !== id.may, 'a restart does not forget who was deleted');

        // ทุกคนที่เหลือยังอยู่ครบ
        const profile = async name => (await fetch(`${app.base}/api/player/${id[name]}/profile`)).json();
        const friend = await profile('oam');
        const [justNow, ...older] = friend.stats.gameHistory;
        same([justNow.mode, justNow.winnerName], ['liardice', NAMES.oam], 'the game played today counts for the friend who won it');
        same([friend.playerName, friend.stats.totalGames, older.map(game => [game.winnerName, game.resultText])],
            [NAMES.oam, 4, [[LABEL, `${LABEL} รอดเป็นคนสุดท้าย`], [`${NAMES.may2}, ${LABEL}`, `${NAMES.may2}, ${LABEL} ชนะร่วม · ทรัพย์สิน 5,000`]]], 'a friend keeps the history, without her name');
        same((await profile('may2')).playerName, NAMES.may2, 'a similar name is somebody else');
        const dump = await store.dump();
        ok(dump.includes(`"balance":700`) || dump.includes('"balance": 700'), 'other wallets stay');

        // ลบทั้งหมด
        const all = await admin.ask('admin_deleteAllPlayers', {});
        ok(all.success && all.deletedCount >= 3, 'everybody at once');
        await gone('nobody is left', 'may', 'oam', 'may2', 'ton', 'bulkA', 'bulkB', 'crash', 'guest');
        same((await plays()).totals, before.totals, 'and the totals are still the same');
        same([(await store.archive()).size >= data.history.length, (await store.dump()).includes(id.banned)], [true, true], 'the history rows and the ban are still there');
    } finally {
        if (app) await app.stop();
        await store.close();
    }
    console.log(`Delete a player (${label}): ${checks - first} checks passed`);
}

/** ตัวลบบัญชีตัวจริง กับเว็บที่ว่างเปล่า · results = ผลของงานเบื้องหลังแต่ละครั้ง */
const fakeSite = (activity, results) => require('../managers/playerErasure')({
    worldChat: { listMessages: () => [], listMutes: () => [], forgetPlayers: () => ({ removed: [], changed: 0 }), isSaved: () => true, persistNow: async () => {} },
    serverLogs: { anonymise: async () => 0 }, activity, disconnect() {}, leaveRooms() {}, chatRemoved() {}, onResult: error => results.push(error)
});

/** งานเบื้องหลังพังกลางทาง: ชื่อเก่าที่เพิ่งรู้จากแถวหนึ่งต้องถูกจดไว้ก่อนแถวนั้นถูกแก้ แล้วรอบหน้าทำต่อจนจบ */
async function interrupted() {
    const first = checks, player = require('../managers/playerManager'), deleted = require('../managers/deletedPlayers');
    await deleted.init();
    await player.initPlayerManager();
    const playerId = randomUUID(), at = new Date().toISOString();
    const told = { id: '1', timestamp: at, category: 'join', roomId: 'R1', message: 'ชื่อเก่ามาก เข้าห้อง', meta: { playerId, playerName: 'ชื่อเก่ามาก' } };
    const plain = { id: '2', timestamp: at, category: 'game', roomId: 'R1', message: '🃏 ชื่อเก่ามาก ลง 2 ใบ', meta: {} };
    let rows = [told, plain], broken = true;
    const results = [];
    const activity = { isStarting: () => false, namesOf: () => new Map(), async anonymise(tool, { learnt }) {
        rows.forEach(tool.learn);
        await learnt();
        const next = rows.map(row => tool.change(row));
        rows = [next[0] || rows[0], broken ? rows[1] : next[1] || rows[1]]; // พังหลังแก้แถวที่บอกชื่อไปแล้ว
        if (broken) throw new Error('stopped half way');
        return next.filter(Boolean).length;
    } };
    const make = () => fakeSite(activity, results);
    const until = async count => { for (const end = Date.now() + 8000; results.length < count && Date.now() < end; await wait(50)); };
    await player.createOrGetPlayer(playerId);
    await player.adminUpdatePlayerName(playerId, 'ชื่อล่าสุด');
    same((await make().erase([playerId])).deletedCount, 1, 'a player is deleted');
    await until(1);
    same([results[0]?.message, deleted.jobs()[0]?.names.sort()], ['stopped half way', ['ชื่อล่าสุด', 'ชื่อเก่ามาก'].sort()], 'a background job that fails is reported, and remembers every name it found');
    broken = false;
    await deleted.init(); // เปิดเครื่องใหม่
    await make().resume();
    await until(2);
    same([results[1], rows.map(row => row.message), deleted.jobs(), deleted.isDeleted(playerId)], [null, [`${LABEL} เข้าห้อง`, `🃏 ${LABEL} ลง 2 ใบ`], [], true], 'and finishes after a restart');
    console.log(`Delete a player (stopped half way): ${checks - first} checks passed`);
}

/** ล้าง guest ทีเดียวหลายพันคน ขณะที่มีสำเนาซีซันเก่าไฟล์ใหญ่: เว็บต้องไม่หยุดนิ่งระหว่างเก็บกวาด */
async function bulky() {
    const first = checks, deleted = require('../managers/deletedPlayers'), { BACKUP_DIR } = require('../managers/dataPaths');
    const people = Array.from({ length: 3000 }, (_, i) => ({ playerId: randomUUID(), names: ['guest' + (300000 + i)] }));
    const friends = Array.from({ length: 1500 }, (_, i) => ({ playerId: randomUUID(), name: 'guest' + (600000 + i) }));
    const history = (winner, i) => Array.from({ length: 18 }, (_, g) => ({ mode: 'coup', roomId: 'R' + g, roomName: 'ห้องทดสอบ ' + g, role: 'ผู้เล่น', won: g % 2 === 0, playerCount: 6, winnerName: g ? friends[(i + g) % 1500].name : winner, resultText: `${g ? friends[(i + g) % 1500].name : winner} รอดเป็นคนสุดท้าย`, timestamp: '2026-10-01T00:00:00.000Z' }));
    const rows = Object.fromEntries([...friends.map((friend, i) => [friend, people[i].names[0]]), ...people.slice(0, 50).map(person => [{ playerId: person.playerId, name: person.names[0] }, friends[0].name])]
        .map(([{ playerId, name }, winner], i) => [playerId, { playerId, playerName: name, totalGames: 18, wins: 9, losses: 9, gameHistory: history(winner, i) }]));
    fs.mkdirSync(BACKUP_DIR, { recursive: true });
    const file = path.join(BACKUP_DIR, 'playerStats-season-7.json');
    fs.writeFileSync(file, JSON.stringify(rows, null, 2));
    await deleted.init();
    await deleted.mark(people);
    const results = [], erasure = fakeSite({ isStarting: () => false, namesOf: () => new Map(), anonymise: async () => 0 }, results);
    let worst = 0, last = performance.now();
    const beat = setInterval(() => { const now = performance.now(); worst = Math.max(worst, now - last); last = now; }, 20);
    await erasure.resume();
    for (const end = Date.now() + 60000; !results.length && Date.now() < end; await wait(50));
    clearInterval(beat);
    same([results[0], deleted.jobs()], [null, []], 'three thousand guests at once are finished');
    ok(worst < 2500, `the site keeps answering while a ${Math.round(fs.statSync(file).size / 1048576)} MB copy is cleaned (longest silence ${Math.round(worst)} ms)`);
    const after = JSON.parse(fs.readFileSync(file, 'utf8')), text = JSON.stringify(after);
    same([Object.keys(after).length, people.some(person => text.includes(person.playerId) || text.includes(person.names[0])), after[friends[1].playerId].gameHistory[0].resultText], [1500, false, `${LABEL} รอดเป็นคนสุดท้าย`], 'and nothing of them is left in it');
    console.log(`Delete a player (thousands at once): ${checks - first} checks passed`);
}

(async () => {
    const folder = name => { const target = path.join(process.env.GAME_DATA_DIR, name); fs.mkdirSync(target, { recursive: true }); return target; };
    await interrupted();
    await bulky();
    await run('files', fileStore(folder('files')));
    if (process.env.DATA_TEST_MONGO_URL) await run('MongoDB', await mongoStore(process.env.DATA_TEST_MONGO_URL, folder('mongo')));
    else console.log('Delete a player with MongoDB skipped: DATA_TEST_MONGO_URL is not set');
})().catch(error => { console.error(error); process.exitCode = 1; });

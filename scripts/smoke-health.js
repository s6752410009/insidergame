'use strict';
// สุขภาพของเว็บ (managers/healthWatch.js): การ์ดในหน้าแอดมิน · แถบเตือนของแอดมินเว็บ · ข้อความเข้า Discord/Slack
//   node scripts/smoke-health.js
require('./isolateTestData');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const http = require('node:http');
const path = require('node:path');
const { randomUUID } = require('node:crypto');
const { createHealthWatch, alertBody } = require('../managers/healthWatch');

let checks = 0;
const ok = (value, label) => { assert.ok(value, label); checks++; };
const same = (actual, expected, label) => { assert.deepEqual(actual, expected, label); checks++; };
const MB = 1024 * 1024, HOUR = 3600000, DAY = 24 * HOUR;
const root = path.join(__dirname, '..'), dir = process.env.GAME_DATA_DIR;
const thai = text => Date.parse(text + '+07:00');

/** เว็บจำลองที่ทุกอย่างปกติ ให้แต่ละข้อทำพังทีละอย่าง · tick = หนึ่งรอบตรวจ (1 นาที) */
function site(options = {}) {
    const state = {
        clock: thai('2026-12-26T14:00:00'), up: true, size: 121 * MB, memory: { used: 214 * MB, limit: 1024 * MB },
        backup: { running: false, count: 9, bytes: 200 * MB, newest: { day: '2026-12-26', createdAt: thai('2026-12-26T05:00:10'), rows: 24001, bytes: 28 * MB }, lastError: null, emptied: [] }
    };
    const watch = createHealthWatch({
        now: () => state.clock, quotaMb: 512, webhook: '', waitMs: 60, siteUrl: 'https://example.test', memory: () => state.memory, backup: () => state.backup,
        database: { expected: () => true, ping: async () => { if (!state.up) throw new Error('down'); }, size: async () => state.size },
        ...options
    });
    const tick = async (count = 1) => {
        for (let i = 0; i < count; i++) { state.clock += 60000; await watch.check(); }
        return watch.snapshot().problems.map(problem => `${problem.level}: ${problem.title}`);
    };
    return { state, watch, tick };
}
const fact = (watch, id) => watch.snapshot().facts.find(item => item.id === id);

async function database() {
    const { state, watch, tick } = site();
    same(await tick(3), [], 'nothing to say while all is well');
    same([watch.isSerious(), fact(watch, 'database').value, fact(watch, 'backup').value], [false, '121 MB จาก 512 MB (24%)', 'วันนี้ 05:00'], 'the figures are there');
    state.up = false;
    same(await tick(), [], 'one missed answer is not a problem yet');
    same(await tick(), ['serious: ต่อฐานข้อมูลไม่ได้ตั้งแต่ 14:04'], 'two in a row are, since the first one');
    ok(watch.isSerious() && watch.seriousTitle() === 'ต่อฐานข้อมูลไม่ได้ตั้งแต่ 14:04' && fact(watch, 'database').value === 'ต่อไม่ได้', 'and it is serious');
    state.up = true;
    same([(await tick()).length, (await tick()).length, watch.isSerious()], [1, 0, false], 'it goes away after two good answers');
    state.clock = thai('2026-12-26T23:58:00'); state.up = false;
    same(await tick(3), ['serious: ต่อฐานข้อมูลไม่ได้ตั้งแต่เมื่อวาน 23:59'], 'the text follows the day');

    const silent = site({ database: { expected: () => true, ping: () => new Promise(() => {}), size: async () => 1 } }), started = Date.now();
    same(await silent.tick(2), ['serious: ต่อฐานข้อมูลไม่ได้ตั้งแต่ 14:01'], 'a database that never answers counts as unreachable');
    ok(Date.now() - started < 2000, 'and nobody waits for it');
    const files = site({ database: { expected: () => false, ping: async () => { throw new Error('unused'); }, size: async () => 0 } });
    same([await files.tick(2), fact(files.watch, 'database').value], [[], 'เก็บเป็นไฟล์ในเครื่อง'], 'files instead of a database are fine');
}

async function saves() {
    const { state, watch, tick } = site(), detail = () => watch.snapshot().problems[0].detail;
    watch.report('wallets', new Error('no')); watch.report('wallets', null);
    same(await tick(3), [], 'a save that worked the second time is not a problem');
    watch.report('wallets', new Error('no'));
    same(await tick(), [], 'the next try may still work');
    watch.report('wallets', new Error('no')); watch.report('stats', new Error('no'));
    same(await tick(), ['serious: บันทึกข้อมูลไม่ผ่านตั้งแต่ 14:03'], 'saving that keeps failing is serious, since the first time');
    ok(/ชิป, สถิติ/.test(detail()), 'and says what is waiting');
    watch.report('wallets', null);
    await tick();
    ok(/สถิติ/.test(detail()) && !/ชิป/.test(detail()), 'only what is still waiting');
    watch.report('stats', Object.assign(new Error('you are over your space quota, using 513 MB of 512 MB'), { code: 8000 }));
    same(await tick(), ['serious: พื้นที่ฐานข้อมูลเต็ม บันทึกไม่ได้ตั้งแต่ 14:04'], 'a full database is named');
    ok(/สถิติ/.test(detail()) && /MongoDB Atlas/.test(detail()), 'with what to do about it');
    watch.report('stats', null);
    same([(await tick()).length, (await tick()).length], [1, 0], 'and it is over when everything is stored');

    // ทุกที่ที่บอกผลการบันทึกมีชื่อไทยบนการ์ด (เพิ่มที่เก็บใหม่แล้วต้องเพิ่มชื่อใน SAVES)
    const folder = path.join(__dirname, '../managers'), code = fs.readdirSync(folder).filter(file => file.endsWith('.js') && file !== 'saveQueue.js').map(file => fs.readFileSync(path.join(folder, file), 'utf8')).join('\n');
    const stores = [...new Set([...code.matchAll(/(?:createSaveQueue\(\{\s*name: |reportSave\()'([\w-]+)'/g)].map(match => match[1]))];
    ok(stores.length >= 14, 'every store that saves tells how it went: ' + stores);
    for (const name of stores) {
        const one = site();
        one.watch.report(name, new Error('no'));
        await one.tick(2);
        ok(!/อื่นๆ/.test(one.watch.snapshot().problems[0].detail), name + ' has a name people can read');
    }

    watch.report('erase', new Error('no'));
    same([await tick(30), await tick(35)], [[], ['warning: ลบข้อมูลของบัญชีที่ลบแล้วยังไม่ครบ']], 'a clean-up that does not finish is told after an hour');
    watch.report('erase', null); watch.report('trim', new Error('no'));
    same([await tick(30), await tick(35)], [[], ['warning: ลบบันทึกกิจกรรมเก่าไม่สำเร็จ']], 'also the one that keeps the database small');
    ok(state.up, 'the database itself was fine');
}

async function backups() {
    const { state, watch, tick } = site(), good = state.backup;
    state.backup = { ...good, lastError: 'disk' };
    same(await tick(), ['warning: สำรองข้อมูลรอบล่าสุดไม่สำเร็จ'], 'one failed backup is a warning');
    ok(/วันนี้ 05:00.*disk/.test(watch.snapshot().problems[0].detail), 'with the last good one and the reason');
    state.backup = { ...good, newest: { ...good.newest, createdAt: state.clock - 49 * HOUR } };
    same(await tick(), ['serious: สำรองข้อมูลล่าสุดเกิน 2 วัน'], 'two days without one is serious');
    state.backup = { ...good, emptied: ['wallets', 'players.json'] };
    same(await tick(), ['serious: ข้อมูลหายไปทั้งก้อน: ชิป, ผู้เล่น'], 'data that is suddenly gone is serious');
    state.backup = good;
    same(await tick(), [], 'a good backup ends it');
    const fresh = site({ backup: () => ({ running: true, count: 0, bytes: 0, newest: null, lastError: null, emptied: [] }) });
    same([await fresh.tick(100), fact(fresh.watch, 'backup').value, await fresh.tick(30)], [[], 'กำลังทำชุดแรก', ['serious: ยังไม่มีข้อมูลสำรองเลย']], 'a new server gets time for its first one');
}

async function space() {
    const { state, tick } = site(), at = async percent => { state.size = percent / 100 * 512 * MB; return tick(10); };
    same(await at(79), [], 'room enough');
    same(await at(82), ['warning: พื้นที่ฐานข้อมูลใช้ไป 82%'], 'getting full');
    same([await at(77), await at(74)], [['warning: พื้นที่ฐานข้อมูลใช้ไป 77%'], []], 'does not flicker around the line');
    same([await at(91), await at(88), await at(85)], [['serious: พื้นที่ฐานข้อมูลใช้ไป 91%'], ['serious: พื้นที่ฐานข้อมูลใช้ไป 88%'], ['warning: พื้นที่ฐานข้อมูลใช้ไป 85%']], 'almost full is serious');
    let from = '';
    const log = site({ activity: () => from }), shown = () => { const { value, note } = fact(log.watch, 'activity'); return [value, note]; };
    same(shown(), ['เก็บครบทุกรายการ', 'พื้นที่เกิน 70% จะลบรายการย่อยเก่ากว่า 90 วัน'], 'the card says what happens when room runs out');
    from = '2027-03-18';
    same(shown(), ['เก็บครบตั้งแต่ 18 มี.ค. 2570', 'ก่อนหน้านั้นลบรายการย่อยแล้ว ยอดรายวันกับเริ่ม/จบเกมยังอยู่'], 'and from which day every row is there');
    const bigger = site({ quotaMb: 2048 });
    bigger.state.size = 480 * MB;
    same([await bigger.tick(), fact(bigger.watch, 'database').value], [[], '480 MB จาก 2,048 MB (23%)'], 'the quota can be set');
}

async function errors() {
    const { state, watch, tick } = site(), fail = count => { for (let i = 0; i < count; i++) watch.countError(`[poker] แจกไพ่ไม่ได้: ห้อง ${randomUUID()} รอบ ${i}`); };
    fail(99);
    for (let i = 0; i < 5000; i++) watch.countError('ข้อความที่ ' + String.fromCharCode(97 + i % 26, 97 + (i / 26 | 0) % 26, 97 + (i / 676 | 0)));
    same(await tick(), [], 'different errors are not one repeated error');
    ok(/^5,099 ครั้ง/.test(fact(watch, 'errors').value) && watch.remembered() <= 200, 'all are counted, few are remembered');
    fail(221);
    const [title] = await tick();
    ok(/^warning: ข้อผิดพลาดซ้ำ (320|221) ครั้งใน 1 ชม\.$/.test(title), 'the same error again and again is told');
    ok(watch.snapshot().problems[0].detail.startsWith('[poker] แจกไพ่ไม่ได้: ห้อง # รอบ #'), 'without ids');
    state.clock += 50 * 60000; fail(60);
    same((await tick(12)).length, 1, 'it stays while it goes on');
    same([await tick(60), fact(watch, 'errors').value], [[], 'ไม่มี'], 'and is gone an hour later');
    fail(1000);
    same(await tick(), ['serious: ข้อผิดพลาดซ้ำ 1,000 ครั้งใน 1 ชม.'], 'a flood is serious');
}

async function memory() {
    const { state, tick } = site();
    state.memory = { used: 900 * MB, limit: 1024 * MB };
    same([await tick(4), await tick()], [[], ['warning: หน่วยความจำใช้ไป 88%']], 'high memory counts after five minutes');
    state.memory = { used: 820 * MB, limit: 1024 * MB };
    same((await tick()).length, 1, 'does not flicker');
    state.memory = { used: 300 * MB, limit: 1024 * MB };
    same(await tick(), [], 'and ends');
}

async function alerts() {
    const got = [];
    let silent = false;
    const server = http.createServer((request, response) => {
        let body = '';
        request.on('data', chunk => { body += chunk; }).on('end', () => { got.push(JSON.parse(body)); if (!silent) response.end('ok'); });
    });
    await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
    server.unref(); // ข้อไหนไม่ผ่าน เทสต์ต้องจบทันที
    const webhook = `http://127.0.0.1:${server.address().port}/hook`, told = () => got.splice(0).map(item => item.text);
    const secret = `สมชาย ${randomUUID()}`;
    const { state, watch, tick } = site({ webhook });
    await tick(5);
    same(told(), [], 'no message while all is well');
    watch.report('players', new Error(secret));
    await tick(6);
    same(told(), ['🔴 example.test: บันทึกข้อมูลไม่ผ่านตั้งแต่ 14:05\nดูที่ https://example.test/admin'], 'one message when it starts, without names or ids');
    watch.report('players', null);
    await tick(4);
    same(told(), ['✅ example.test: บันทึกข้อมูลได้ครบแล้ว'], 'one when it is over');
    for (let i = 0; i < 5; i++) {
        watch.report('players', new Error(secret)); await tick(3);
        watch.report('players', null); await tick(3);
    }
    same(told(), [], 'coming and going stays quiet');
    watch.report('players', new Error(secret)); await tick(3);
    // เปิดเว็บใหม่ระหว่างที่ยังเงียบอยู่ = ยังเงียบต่อ
    const again = site({ webhook });
    again.state.clock = state.clock; again.watch.report('players', new Error(secret)); await again.tick(5);
    same(told(), [], 'also after a restart');
    again.state.clock += 4 * HOUR; await again.tick();
    same(told().length, 1, 'a problem that is still there is told after a few hours');
    const third = site({ webhook });
    third.state.clock = again.state.clock; await third.tick(3);
    same(told(), ['✅ example.test: บันทึกข้อมูลได้ครบแล้ว'], 'a restart that solved it says so');
    third.state.up = false; third.state.memory = { used: 1000 * MB, limit: 1024 * MB }; third.state.backup = { ...third.state.backup, lastError: secret };
    await third.tick(6);
    const lines = told();
    ok(lines.length === 3 && lines.some(text => text.includes('ต่อฐานข้อมูลไม่ได้')) && !lines.join().includes('สมชาย'), 'every problem is told once');

    silent = true;
    third.state.up = true; const started = Date.now(); await third.tick(3);
    ok(Date.now() - started < 1500 && got.length === 1, 'a receiver that never answers holds nothing up and is not asked twice');
    server.closeAllConnections(); await new Promise(resolve => server.close(resolve)); told();
    const nobody = site({ webhook }), wrong = site({ webhook: 'not an address' });
    nobody.state.clock = wrong.state.clock = third.state.clock + DAY; nobody.state.up = wrong.state.up = false;
    same([(await nobody.tick(3)).length, (await wrong.tick(3)).length], [1, 1], 'no receiver is no reason to stop');
    same([alertBody('https://discord.com/api/webhooks/1/x', 'a'), alertBody('https://hooks.slack.com/services/x', 'a')], [{ content: 'a', allowed_mentions: { parse: [] } }, { text: 'a' }], 'Discord and Slack each get their own form');
    const file = path.join(dir, 'healthAlerts.json');
    ok(!/สมชาย|127\.0\.0\.1/.test(fs.readFileSync(file, 'utf8')), 'what is remembered has no names and no address');
    fs.rmSync(file); const off = site(); off.state.up = false; await off.tick(3);
    ok(!fs.existsSync(file), 'without an address nothing is sent or remembered');
}

/** เว็บจริง: ตัวเสริมข้างล่างทำให้ของพังตามที่เทสต์สั่ง (มีไฟล์ชื่อนั้นอยู่ = พัง) */
async function throughTheSite() {
    const admin = randomUUID(), player = randomUUID(), at = new Date().toISOString(), preload = path.join(dir, 'preload.js');
    const flag = name => path.join(dir, 'flag-' + name), on = name => fs.writeFileSync(flag(name), ''), off = name => fs.rmSync(flag(name));
    const row = (playerId, playerName, isSiteAdmin) => ({ playerId, playerName, isSiteAdmin, color: '#3498db', avatar: '🐼', avatarFrame: 'none', approved: true, createdAt: at, lastSeen: at });
    fs.writeFileSync(path.join(dir, 'players.json'), JSON.stringify({ [admin]: row(admin, 'แอดมินทดสอบ', true), [player]: row(player, 'ผู้เล่นทดสอบ', false) }));
    fs.writeFileSync(preload, `const fs = require('node:fs'), from = name => require.resolve(${JSON.stringify(root)} + '/' + name), on = name => fs.existsSync(${JSON.stringify(flag(''))} + name);
        const every = work => setInterval(work, 20).unref(), once = (name, work) => { let done = false; every(() => { if (on(name) && !done) { done = true; work(); } }); };
        const health = require(from('managers/healthWatch.js')), make = health.createHealthWatch;
        health.createHealthWatch = options => { const watch = make(options); every(() => watch.report('wallets', on('save') ? new Error('x') : null)); return watch; };
        const party = require(from('games/partyRuntime.js'));
        require.cache[from('games/partyRuntime.js')].exports = tools => {
            once('game', () => { for (let i = 0; i < 5; i++) tools().reportGameError('ROOM', '[party] ทดสอบ', new Error('รอบ ' + i % 2)); });
            return party(tools);
        };
        once('crash', () => { throw new Error('ทดสอบพัง'); });
        const seasons = require(from('managers/seasonManager.js')), current = seasons.getCurrentSeason;
        seasons.getCurrentSeason = () => { if (on('page')) throw new Error('ทดสอบหน้าเว็บ'); return current(); };`);
    const app = await require('./appTestServer')({ NODE_OPTIONS: `--require ${preload}`, HEALTH_CHECK_MS: '60' });
    try {
        const cookie = id => 'insider_pid=' + encodeURIComponent('s:' + require('cookie-signature').sign(id, 'test-secret'));
        const page = (route, id) => fetch(app.base + route, { headers: id ? { cookie: cookie(id) } : {}, redirect: 'manual' }).then(response => response.text());
        const denied = await fetch(app.base + '/admin/api/health');
        same([denied.status, (await denied.json()).success, (await fetch(app.base + '/admin/api/health', { headers: { cookie: cookie(admin) } })).status], [401, false, 401], 'only a signed-in admin can ask');
        const boss = await app.admin(), health = async () => (await boss.get('/admin/api/health')).json();
        const first = await boss.get('/admin/api/health'), calm = await first.json();
        same([calm.success, calm.problems, first.headers.get('cache-control')], [true, [], 'no-store'], 'the admin gets the state of the site');
        same(calm.facts.map(item => item.id), ['saves', 'backup', 'database', 'activity', 'errors', 'memory'], 'with all figures');
        ok(boss.page.indexOf('id="adminHealth"') > 0 && boss.page.indexOf('id="adminHealth"') < boss.page.indexOf('id="adminInsights"'), 'the card is at the top of the overview');
        ok(!(await page('/', admin)).includes('healthNotice'), 'no notice while all is well');

        on('save');
        const sick = await app.until(async () => { const state = await health(); return state.problems.length && state; }, 'the problem shows up');
        ok(sick.problems[0].level === 'serious' && /^บันทึกข้อมูลไม่ผ่านตั้งแต่ \d\d:\d\d$/.test(sick.problems[0].title), 'a failing save reaches the card');
        const seen = await page('/', admin);
        ok(seen.includes('id="healthNotice"') && seen.includes(sick.problems[0].title) && /href="\/admin"/.test(seen), 'a site admin gets a notice with a link');
        const seat = await app.connect({ extraHeaders: { cookie: cookie(admin) } }), { roomId } = await seat.ask('createRoom', { playerId: admin, name: 'ห้องทดสอบ', gameMode: 'coup', maxPlayers: 4 });
        const others = await Promise.all([page('/', player), page('/'), page('/games/coup'), page('/support', player), page('/profile', player), page('/room/' + roomId, admin), page('/solo/wordle', admin)]);
        same(others.map(html => html.length > 1000 && !/healthNotice|บันทึกข้อมูลไม่ผ่าน/.test(html)), Array(7).fill(true), 'nobody else, and not at a table');
        ok((await seat.ask('coup_addBots', { roomId, count: 2 })).success && (await seat.ask('startGameFromLobby', { roomId })).success, 'a game with the admin in it starts');
        const table = await page('/game/' + roomId, admin);
        same([table.includes('coup'), /healthNotice|บันทึกข้อมูลไม่ผ่าน/.test(table)], [true, false], 'nor during a game');
        ok(!(await page('/?playerId=' + admin, player)).includes('healthNotice'), 'an address in the link changes nothing');
        off('save');
        await app.until(async () => !(await health()).problems.length, 'the problem ends');
        ok(!(await page('/', admin)).includes('healthNotice'), 'and so does the notice');

        const errors = async () => (await health()).facts.find(item => item.id === 'errors'), reach = count => app.until(async () => (await errors()).value === count, count, 4000);
        same((await errors()).value, 'ไม่มี', 'no errors so far');
        on('crash'); await reach('1 ครั้ง');
        on('game'); await reach('6 ครั้ง');
        ok(/^ซ้ำที่สุด 5 ครั้ง: \[party\] ทดสอบ: รอบ #$/.test((await errors()).note), 'every repeat of a game error counts, also when the log keeps one line');
        on('page'); await page('/', player); await page('/', player); off('page');
        await reach('8 ครั้ง');
        await fetch(app.base + '/%E0%A4%A'); await fetch(app.base + '/api/leave-room', { method: 'POST', body: 'x'.repeat(200000) });
        same((await errors()).value, '8 ครั้ง', 'a broken page counts, a broken request does not');
        const log = path.join(dir, 'serverLogs.ndjson');
        ok(await app.until(() => fs.existsSync(log) && /เปิดหน้า \/ ไม่ได้: ทดสอบหน้าเว็บ/.test(fs.readFileSync(log, 'utf8')), 'the log', 10000), 'and the admin can read about it in the log');
    } finally { await app.stop(); }
}

(async () => {
    for (const part of [database, saves, backups, space, errors, memory, alerts, throughTheSite]) await part();
    console.log(`Health: ${checks} checks passed`);
})().catch(error => { console.error(error); process.exitCode = 1; });

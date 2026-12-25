#!/usr/bin/env node
/* Read-only admin insights against a local app and disposable NDJSON fixtures. */
require('./isolateTestData');
const fs = require('fs');
const http = require('http');
const net = require('net');
const os = require('os');
const path = require('path');
const { spawn } = require('child_process');
const { randomBytes } = require('crypto');
const { isDeepStrictEqual } = require('util');
const { chromium } = require('playwright');
const browserOptions = require('./browserOptions');

const ROOT = path.join(__dirname, '..');
const TIMEOUT_MS = Number(process.env.SMOKE_TIMEOUT_MS || 30000);
const API_PATH = '/admin/api/insights';
const PLAYS_PATH = '/admin/api/plays';
const HOSTILE = '<img src=x onerror="window.__hacked=1">';
const PRIVATE = 'INSIGHTS_PRIVATE_METADATA_MUST_NOT_LEAK';
const NAME = 'ชื่อเดียวกัน';
const EXPECTED = { starts: 6, ends: 2, uniqueHumans: 2, joins: 60, leaves: 0,
    errors: 1, botStarts: 1, testStarts: 0, soloEnds: 0 };
let passed = 0;
// วันแบบไทย n วันก่อน
const thaiDay = (ago) => new Date(Date.now() + 7 * 36e5 - ago * 864e5).toISOString().slice(0, 10);

function assert(condition, message) {
    if (!condition) throw new Error('FAIL: ' + message);
    passed += 1;
}
function equal(actual, expected, message) {
    assert(isDeepStrictEqual(actual, expected),
        `${message}: expected ${JSON.stringify(expected)}, got ${JSON.stringify(actual)}`);
}
function summary(data, expected, tag) {
    for (const [key, value] of Object.entries(expected)) equal(data.summary[key], value, `${tag} summary.${key}`);
}
function noSecrets(data, tag) {
    assert(!JSON.stringify(data).includes(PRIVATE), `${tag} private metadata is not exposed`);
    assert(data.activity.rows.every(row => !Object.hasOwn(row, 'meta')), `${tag} activity does not expose raw metadata`);
}

function seed(dataDir) {
    const now = Date.now();
    const rows = [];
    const add = (category, mode, message, meta, age = 1000 + rows.length) => {
        const timestamp = new Date(now - age).toISOString();
        rows.push({ id: (now - age).toString(36).padStart(9, '0') + rows.length.toString(36).padStart(6, '0'),
            timestamp, category, type: category === 'error' ? 'error' : 'info',
            roomId: mode ? `insights-${mode}` : null, roomName: mode ? `ห้องทดสอบ ${mode}` : 'ระบบ',
            gameMode: mode, gameModeLabel: mode === 'coup' ? 'Coup' : mode === 'insider' ? 'Insider' : mode === 'werewolf' ? 'Werewolf' : null,
            message, meta });
    };
    for (let index = 0; index < 60; index += 1) {
        const playerId = index < 40 ? 'p1' : 'p2';
        add('join', 'coup', `insights-page-${String(index).padStart(3, '0')} ${NAME} ${playerId}-only เข้าห้อง`,
            { event: 'player_join', playerId, playerName: NAME });
    }
    for (let index = 0; index < 3; index += 1) add('game', 'coup', `Coup เริ่มเกม fixture-${index}`,
        { event: 'game_start', participantIds: ['p1', 'p2'], playerCount: 2 });
    add('game', 'coup', 'Coup จบเกม fixture', { event: 'game_end', participantIds: ['p1', 'p2'] });
    add('game', 'insider', 'Insider เริ่มเกม fixture', { event: 'game_start', participantIds: ['p1'] });
    add('game', 'insider', 'Insider จบเกม fixture', { event: 'game_end', participantIds: ['p1'] });
    add('game', 'werewolf', 'Werewolf bot start fixture', { event: 'game_start', bot: true, humans: 0, bots: 1, participantIds: ['bot_insights_1'] });
    add('game', 'werewolf', 'Werewolf bot end fixture', { event: 'game_end', bot: true, humans: 0, bots: 1, participantIds: ['bot_insights_1'] });
    add('game', 'werewolf', 'Werewolf mixed human and bot start fixture',
        { event: 'game_start', humans: 1, bots: 1, participantIds: ['p1', 'bot_insights_1'] });
    add('admin', null, 'insights-admin-fixture บันทึกการตั้งค่า', { event: 'admin_settings',
        token: PRIVATE, password: PRIVATE, ip: PRIVATE, secretWord: PRIVATE, roles: [PRIVATE], cards: [PRIVATE] });
    add('error', 'coup', 'insights-error-fixture ข้อผิดพลาดทดสอบ', { event: 'fixture_error', playerId: 'p2', playerName: NAME, token: PRIVATE });
    // A matching display name in an older record must never establish a player's identity.
    add('game', 'insider', `legacy-noidentity ${NAME} เริ่มเกม`, { event: 'game_start' }, 2 * 86400000 + 60000);
    fs.writeFileSync(path.join(dataDir, 'serverLogs.ndjson'), rows.slice().reverse().map(row => JSON.stringify(row)).join('\n') + '\n');
    const players = Object.fromEntries(['p1', 'p2'].map(playerId => [playerId,
        { playerId, playerName: NAME, color: '#3498db', avatar: playerId === 'p1' ? '👽' : '🐼', avatarFrame:playerId === 'p1' ? 'rainbow' : 'bronze', useGooglePhoto:playerId === 'p1', googleSub:playerId+'-fixture-subject', googlePicture:'https://lh3.googleusercontent.com/a/insights-profile=s400', approved: true,
            createdAt: new Date(now).toISOString(), lastSeen: new Date(now).toISOString() }]));
    fs.writeFileSync(path.join(dataDir, 'players.json'), JSON.stringify(players));
    const old = new Date(now); old.setUTCMonth(old.getUTCMonth()-2); old.setUTCDate(3);
    const oldMonth = new Date(old.getTime()+7*3600000).toISOString().slice(0,7);
    const historical = [
        {id:'archived-start',meta:{event:'game_start',participantIds:['p1']},message:'ชื่อเดียวกัน เริ่มเล่น'},
        {id:'archived-end',meta:{event:'game_end',playerId:'p1',playerName:NAME},message:'ชื่อเดียวกัน เล่นจบ'},
        {id:'archived-join',category:'join',meta:{},message:NAME+' เข้าห้อง'},
        {id:'archived-action',meta:{event:'liar_history'},message:'🃏 🂠 '+NAME+' ลง 1 ใบ บอกว่าเป็น เอซ'}
    ].map((entry,index)=>({category:'game',type:'info',gameMode:'liar',gameModeLabel:'ไพ่โกหก',roomId:'old-room',roomName:'ห้องเก่า',timestamp:new Date(old.getTime()+index*1000).toISOString(),...entry}));
    // สองวันที่มีคนเล่นจริง (9 กับ 10 วันก่อน) เริ่มและจบเรียงเวลาถูกต้อง ใช้ตรวจช่วงวัน กราฟ และทีละรอบ
    const played = (ago, time, id, mode, label, roomName, message, meta) => historical.push({ id, category:'game', type:'info', gameMode:mode, gameModeLabel:label,
        roomId:'room-' + id.split('-')[0], roomName, timestamp:new Date(`${thaiDay(ago)}T${time}+07:00`).toISOString(), message, meta });
    const pair = { participantIds:['p1','p2'], humans:2, bots:0 };
    played(10, '20:00:00', 'a-start', 'insider', '🎯 Insider', 'ห้องเย็นวันศุกร์', '🎯 Insider เริ่มเกม (2 คน)', { event:'game_start', ...pair });
    played(10, '20:12:00', 'a-end', 'insider', '🎯 Insider', 'ห้องเย็นวันศุกร์', '🎯 Insider จบ — คนทายชนะ! · 2 คน', { event:'game_end', ...pair });
    played(10, '21:00:00', 'b-start', 'coup', '👑 Coup', 'ห้องรีบกลับ', '👑 Coup เริ่มเกม', { event:'game_start', participantIds:['p1'], humans:1, bots:1 });
    played(10, '21:03:00', 'b-stop', 'coup', '👑 Coup', 'ห้องรีบกลับ', '👑 Coup หัวห้องจบโต๊ะ ระหว่างเกม (จบกลางคัน)', { event:'game_abort' });
    const guests = Array.from({ length:14 }, (_, index) => `g${String(index + 1).padStart(2, '0')}`);
    const crowd = { participantIds:guests, humans:14, bots:0, participantNames:Object.fromEntries(guests.map((id, index) => [id, index === 13 ? HOSTILE : `แขกคนที่ ${index + 1}`])) };
    played(9, '20:00:00', 'c-start', 'undercover', '🫥 คำใครไม่เหมือน', 'ห้องใหญ่', '🫥 คำใครไม่เหมือน เริ่มเกม', { event:'game_start', ...crowd });
    played(9, '20:20:00', 'c-end', 'undercover', '🫥 คำใครไม่เหมือน', 'ห้องใหญ่', '🫥 คำใครไม่เหมือน จบ — คนส่วนใหญ่ชนะ! · 14 คน', { event:'game_end', ...crowd });
    fs.writeFileSync(path.join(dataDir,'activityArchive.ndjson'),historical.map(entry=>JSON.stringify({key:'log:'+entry.id,entry})).join('\n')+'\n');
    rows.oldMonth=oldMonth;
    return rows;
}

function freePort() {
    return new Promise((resolve, reject) => {
        const server = net.createServer();
        server.once('error', reject);
        server.listen(0, '127.0.0.1', () => {
            const port = server.address().port;
            server.close(error => error ? reject(error) : resolve(port));
        });
    });
}
async function waitForServer(base, child, spawnError) {
    const deadline = Date.now() + TIMEOUT_MS;
    while (Date.now() < deadline) {
        if (spawnError()) throw new Error('Could not spawn local app');
        if (child.exitCode !== null || child.signalCode) throw new Error('Local app exited before becoming ready');
        const ready = await new Promise(resolve => {
            const request = http.get(`${base}/ping`, response => { response.resume(); resolve(response.statusCode === 200); });
            request.setTimeout(1000, () => request.destroy());
            request.on('error', () => resolve(false));
        });
        if (ready) return;
        await new Promise(resolve => setTimeout(resolve, 100));
    }
    throw new Error('Timed out waiting for local app');
}
async function stopServer(child) {
    if (!child || !child.pid || child.exitCode !== null || child.signalCode) return;
    await new Promise(resolve => {
        const timer = setTimeout(() => child.kill('SIGKILL'), 5000);
        child.once('close', () => { clearTimeout(timer); resolve(); });
        child.kill('SIGTERM');
    });
}

function monitorPage(page, errors, base) {
    page.on('pageerror', error => errors.push(error.message));
    page.on('response', response => {
        const url = new URL(response.url());
        if (url.origin === base && ['stylesheet', 'script'].includes(response.request().resourceType()) && response.status() >= 400) {
            errors.push(`Local ${response.request().resourceType()} failed: ${response.status()} ${url.pathname}`);
        }
    });
}

async function api(context, base, query = {}) {
    const response = await context.request.get(`${base}${API_PATH}`, { params: { days: 7, ...query } });
    equal(response.status(), 200, 'authenticated insights API succeeds');
    assert(/\bno-store\b/.test(response.headers()['cache-control'] || ''), 'API response is no-store');
    const data = await response.json();
    equal(data.success, true, 'API success flag');
    noSecrets(data, 'API');
    return data;
}
async function apiChecks(context, base, fixture) {
    const all = await api(context, base);
    summary(all, EXPECTED, 'all');
    assert(Number.isFinite(Date.parse(all.generatedAt)), 'generatedAt is a timestamp');
    equal(all.live, { rooms: 0, playingRooms: 0, humansInRooms: 0 }, 'local fixture has no live rooms');
    equal(all.query.days, 7, 'default seven-day query');
    equal(all.coverage.retentionDays, null, 'archive has no diagnostic retention limit');
    equal(all.coverage.persistent, true, 'history persists independently of logs');
    assert(Number.isFinite(Date.parse(all.coverage.from)) && Number.isFinite(Date.parse(all.coverage.to)), 'coverage has a valid range');
    assert(Number.isFinite(Date.parse(all.coverage.oldestEventAt)), 'coverage includes oldest event');
    equal(all.coverage.truncated, false, 'small fixture is not truncated');
    assert(typeof all.coverage.source === 'string' && all.coverage.source.length > 0, 'coverage identifies its source');
    equal(all.daily.length, 7, 'daily series covers seven Thai dates');
    equal(all.hourly.map(hour => hour.hour), Array.from({ length: 24 }, (_, hour) => hour), 'hourly series covers every hour');
    equal(all.daily.reduce((sum, day) => sum + day.starts, 0), EXPECTED.starts, 'daily starts reconcile');
    equal(all.daily.reduce((sum, day) => sum + day.ends, 0), EXPECTED.ends, 'daily ends reconcile');
    assert(all.hourly.every(hour => hour.uniqueHumans >= 0 && hour.uniqueHumans <= 2), 'hourly humans exclude bots');
    equal(all.games[0].mode, 'coup', 'Coup leads popularity ranking');
    equal(all.games[0].starts, 3, 'ranking counts table starts rather than participants');
    for (const [mode, expected] of Object.entries({ coup: [3, 1, 2], insider: [2, 1, 1], werewolf: [1, 0, 1] })) {
        const game = all.games.find(item => item.mode === mode);
        assert(Boolean(game), `${mode} appears in ranking`);
        equal([game.starts, game.ends, game.uniqueHumans], expected, `${mode} ranking totals`);
    }
    equal(all.people.map(person => person.playerId).sort(), ['p1', 'p2'], 'people identify two distinct humans with the same name');
    for (const [id, expected] of Object.entries({ p1: [5, 2, 47], p2: [3, 1, 25] })) {
        const person = all.people.find(item => item.playerId === id);
        equal([person.starts, person.ends, person.events], expected, `${id} person totals`);
        equal(person.playerName, NAME, `${id} retains shared display name`);
        assert(Number.isFinite(Date.parse(person.lastAt)), `${id} has last activity time`);
    }
    assert(['coup', 'insider', 'werewolf'].every(mode => all.modes.some(item => item.mode === mode && item.label)), 'mode choices include all fixture modes');
    equal(all.activity.pageSize, 50, 'API page size is fifty');
    equal(all.activity.rows.length, 50, 'first API page is bounded');
    // The local app may also write its own startup system entries.
    const next = await api(context, base, { page: 2 });
    const allIds = [...all.activity.rows, ...next.activity.rows].map(row => row.id);
    equal(new Set(allIds).size, allIds.length, 'API pages do not overlap');
    assert(fixture.every(row => allIds.includes(row.id)), 'API pages retain every seeded event');

    const mode = await api(context, base, { mode: 'coup' });
    summary(mode, { starts: 3, ends: 1, uniqueHumans: 2, joins: 60, errors: 1, botStarts: 0 }, 'mode');
    assert(mode.activity.rows.every(row => row.mode === 'coup'), 'mode scopes feed and statistics');
    const today = await api(context, base, { days: 1 });
    summary(today, { starts: 5, ends: 2 }, 'one day excludes older legacy start');
    for (const [playerId, expected] of Object.entries({
        p1: { starts: 5, ends: 2, uniqueHumans: 1, joins: 40, errors: 0, botStarts: 1 },
        p2: { starts: 3, ends: 1, uniqueHumans: 1, joins: 20, errors: 1 }
    })) {
        const data = await api(context, base, { playerId });
        summary(data, expected, playerId);
        equal(data.activity.total, playerId === 'p1' ? 47 : 25, `${playerId} exact identity total`);
        assert(data.activity.rows.every(row => row.players.some(player => player.playerId === playerId)), `${playerId} uses recorded identity`);
        assert(data.activity.rows.every(row => !row.message.includes('legacy-noidentity') && !row.message.includes(`${playerId === 'p1' ? 'p2' : 'p1'}-only`)), `${playerId} excludes namesake and unidentified legacy events`);
    }
    for (const [kind, count] of Object.entries({ join: 60, admin: 1, error: 1, leave: 0 })) {
        const data = await api(context, base, { kind });
        summary(data, EXPECTED, `kind=${kind} leaves aggregate statistics unchanged`);
        equal(data.activity.total, count, `${kind} total`);
        assert(data.activity.rows.every(row => row.kind === kind), `${kind} limits only activity kind`);
    }
    const first = await api(context, base, { search: 'insights-page' });
    const second = await api(context, base, { search: 'insights-page', page: 2 });
    summary(first, EXPECTED, 'search leaves aggregates unchanged');
    equal([first.activity.total, first.activity.pages, first.activity.rows.length, second.activity.rows.length], [60, 2, 50, 10], 'search pagination is fifty plus ten');
    const messages = [...first.activity.rows, ...second.activity.rows].map(row => row.message);
    equal(new Set(messages).size, 60, 'pagination covers sixty unique search matches');
    assert(messages.every(message => message.includes('insights-page')), 'search filters server results');
}

const number = value => Number(value).toLocaleString('th-TH');
const BODY = '[data-plays="body"]';
const settled = page => page.waitForFunction(selector => {
    const body = document.querySelector(selector);
    return body && !body.hidden && body.getAttribute('aria-busy') === 'false' && !body.querySelector('.plays-skeleton');
}, BODY);
// สิ่งที่หน้าเว็บโชว์ต้องตรงกับคำตอบของเซิร์ฟเวอร์
async function matches(page, data, tag) {
    await settled(page);
    const { totals } = data, person = Boolean(data.query.playerId);
    equal(await page.locator('[data-plays="totals"] strong').allTextContents(),
        (person ? [totals.rounds, totals.games, totals.days] : [totals.people, totals.rounds, totals.games]).map(number), `${tag} big numbers match the server`);
    equal(await page.locator('[data-plays="games"] .plays-game-head').evaluateAll(items => items.map(item => item.dataset.game)),
        data.games.slice(0, 8).map(game => game.mode), `${tag} games are listed by how many people came`);
    if (!person) equal(await page.locator('[data-plays="games"] .plays-game-nums strong').allTextContents(),
        data.games.slice(0, 8).map(game => `${number(game.people)} คน`), `${tag} every game says how many people came`);
    if (totals.rounds && !(person && data.unit === 'hour')) equal(await page.locator('[data-plays="chart"] .plays-col').count(),
        data.unit === 'hour' ? 24 : data.points.length, `${tag} the chart has one bar per ${data.unit}`);
    const html = await page.locator('#adminInsights').innerHTML();
    assert(!html.includes(PRIVATE), `${tag} private metadata never reaches the page`);
    assert(!/จบ\s*(?:มือ|โต๊ะ)/.test(await page.locator('#adminInsights').innerText()), `${tag} plain game and round wording`);
    equal(await page.evaluate(() => window.__hacked), undefined, `${tag} a player name is never run as code`);
}
// กดอะไรสักอย่าง → รอคำตอบของคำขอที่ตรงกับที่กด
async function ask(page, action, query = {}, tag = '') {
    const [response] = await Promise.all([
        page.waitForResponse(response => {
            const url = new URL(response.url());
            return url.pathname === PLAYS_PATH && Object.entries(query).every(([key, value]) => (url.searchParams.get(key) || '') === String(value));
        }),
        action()
    ]);
    equal(response.status(), 200, `${tag} the page gets its answer`);
    assert(/\bno-store\b/.test(response.headers()['cache-control'] || ''), `${tag} answers are never stored`);
    const data = await response.json();
    await matches(page, data, tag);
    return data;
}
// เปลี่ยนหน้าแล้วเนื้อคำตอบของหน้าเก่าหายไปจากเบราว์เซอร์ จึงถามเซิร์ฟเวอร์ซ้ำด้วยตัวกรองที่หน้าใหม่ใช้จริง
async function open(page, url, query = {}, tag = '') {
    await page.goto(url, { waitUntil: 'domcontentloaded' });
    await settled(page);
    const params = new URLSearchParams(await page.evaluate(() => window.AdminPlays.query().toString()));
    for (const [key, value] of Object.entries(query)) equal(params.get(key) || '', String(value), `${tag} opens with the right ${key}`);
    const response = await page.context().request.get(`${new URL(url).origin}${PLAYS_PATH}?${params}`);
    equal(response.status(), 200, `${tag} the server answers`);
    const data = await response.json();
    await matches(page, data, tag);
    return data;
}
const pressed = page => page.locator('#adminInsights [data-range][aria-pressed="true"]').evaluateAll(items => items.map(item => item.dataset.range).join());
const scopeLine = page => page.locator('#adminInsights [data-plays-scope]').innerText();
// playerId ในที่อยู่เป็นของระบบจำผู้เล่นทั้งเว็บ ไม่ใช่ตัวกรองของหน้านี้
const addressOf = page => Object.fromEntries([...new URL(page.url()).searchParams].filter(([key]) => key !== 'playerId'));

async function layout(page, tag) {
    await page.evaluate(() => document.fonts.ready);
    const problems = await page.evaluate(() => {
        const issues = [];
        if (document.documentElement.scrollWidth > innerWidth + 1 || document.body.scrollWidth > innerWidth + 1) issues.push('page scrolls sideways');
        document.querySelectorAll('.insights input, .insights select, .insights button, .insights h2, .plays-totals > div, .plays-names').forEach(element => {
            const rect = element.getBoundingClientRect();
            if (!rect.width || !rect.height || element.closest('[data-plays-gamechips]')) return;
            if (rect.left < -1 || rect.right > innerWidth + 1) issues.push('cut off: ' + (element.id || element.className || element.textContent.slice(0, 30)));
        });
        document.querySelectorAll('.plays-pick button, .insights :is(.plays-dates input, .insights-button, .plays-game-head, .plays-game-chip, .plays-person, .plays-round-head), .insights .plays-link:not(.plays-totals *)').forEach(element => {
            const rect = element.getBoundingClientRect();
            if (rect.width && rect.height && rect.height < 43.5) issues.push('too small to press: ' + element.textContent.trim().slice(0, 20) + ' ' + Math.round(rect.height));
        });
        document.querySelectorAll('.plays-totals strong').forEach(element => {
            const card = element.closest('dl > div').getBoundingClientRect(), rect = element.getBoundingClientRect();
            if (rect.width && rect.right > card.right - 6) issues.push('number leaves its card: ' + element.textContent);
        });
        const bars = [...document.querySelectorAll('[data-plays="chart"] .plays-bar')].map(bar => bar.getBoundingClientRect()).filter(bar => bar.width);
        if (bars.length && !bars.some(bar => bar.height > 40)) issues.push('no visible bar');
        if (bars.some(bar => bar.width > 24.5)) issues.push('bar too thick');
        return issues;
    });
    equal(problems, [], `${tag} everything fits the screen`);
}
// เลื่อนอ่านยาวๆ แล้วยังเห็นว่าเป็นของวันไหน → [ระยะจากขอบบน, ไม่มีอะไรทับ]
async function stuckDay(page) {
    const size = page.viewportSize();
    await page.setViewportSize({ ...size, height: 420 });
    const found = await page.evaluate(async () => {
        const day = [...document.querySelectorAll('.plays-day')].find(item => item.getClientRects().length), head = day.querySelector('h3');
        window.scrollTo({ top: scrollY + day.getBoundingClientRect().top + 30, behavior: 'instant' });
        await new Promise(requestAnimationFrame);
        const box = head.getBoundingClientRect();
        return [Math.round(box.top), document.elementFromPoint(box.left + 20, box.top + box.height / 2) === head];
    });
    await page.setViewportSize(size);
    return found;
}
const shot = (page, artifacts, name, fullPage = true) => page.screenshot({ path: path.join(artifacts, `${name}.png`), fullPage, animations: 'disabled' });

// ---------- บันทึกทุกอย่าง (ของเดิม ย้ายไปอยู่ท้ายหน้าและโหลดเมื่อเปิด) ----------
async function raw(page, action, query = {}) {
    const [response] = await Promise.all([
        page.waitForResponse(response => {
            const url = new URL(response.url());
            return url.pathname === API_PATH && Object.entries(query).every(([key, value]) => (url.searchParams.get(key) || '') === String(value));
        }),
        action()
    ]);
    equal(response.status(), 200, 'raw list requests succeed');
    const data = await response.json();
    noSecrets(data, 'raw list');
    await page.waitForFunction(count => document.querySelector('#insightActivity')?.getAttribute('aria-busy') === 'false'
        && document.querySelectorAll('#insightActivity .insights-event').length === count, data.activity.rows.length);
    equal(await page.locator('#insightActivity .insights-event-message').allTextContents(), data.activity.rows.map(row => row.message), 'raw list matches the server');
    return data;
}
async function exportPage(page, expected) {
    const [download] = await Promise.all([page.waitForEvent('download'), page.locator('#insightExport').click()]);
    const text = fs.readFileSync(await download.path(), 'utf8');
    equal(text.trim().split(/\r?\n/).length, expected.activity.rows.length + 1, 'CSV contains header and current page only');
    assert(expected.activity.rows.every(row => text.includes(row.message)), 'CSV exports every visible activity');
    assert(!text.includes(PRIVATE), 'CSV omits private metadata');
    equal(download.suggestedFilename(), `insider-activity-page-${expected.activity.page}.csv`, 'CSV filename identifies current page');
}
async function rawChecks(page) {
    const first = await raw(page, () => page.locator('#insightRaw summary').click(), { period: 'range' });
    assert(first.activity.rows.length === 50 && await page.locator('#insightPrev').isDisabled(), 'the raw list opens on its first page');
    equal(await page.locator('#insightActivity .insights-event-message:visible').count(), 0, 'raw messages start hidden');
    const row = page.locator('#insightActivity .insights-event').first(), toggle = row.locator('.insights-expand');
    await toggle.click();
    equal(await toggle.getAttribute('aria-expanded'), 'true', 'expanding a raw row says so');
    equal(await page.locator('#insightActivity .insights-detail-body:visible').count(), 1, 'expanding one raw row opens only that row');
    await toggle.click();
    equal(await page.locator('#insightActivity .insights-event-message:visible').count(), 0, 'collapsing hides it again');

    const errors = await raw(page, () => page.locator('#insightKind').selectOption('error'), { kind: 'error' });
    equal(errors.activity.total, 1, 'one error in the raw list');
    await raw(page, () => page.locator('#insightClear').click(), { kind: '' });
    const found = await raw(page, () => page.locator('#insightSearch').fill('insights-page'), { search: 'insights-page', page: 1 });
    equal([found.activity.total, found.activity.rows.length], [60, 50], 'search finds sixty rows');
    await exportPage(page, found);
    const next = await raw(page, () => page.locator('#insightNext').click(), { page: 2, search: 'insights-page' });
    equal([next.activity.rows.length, new Set([...found.activity.rows, ...next.activity.rows].map(item => item.id)).size], [10, 60], 'pages do not overlap');
    assert(await page.locator('#insightNext').isDisabled() && await page.locator('#insightPrev').isEnabled(), 'last page controls');
    await exportPage(page, next);
    await raw(page, () => page.locator('#insightPrev').click(), { page: 1 });
    const joins = await raw(page, () => page.locator('#insightKind').selectOption('join'), { kind: 'join', search: 'insights-page' });
    equal(joins.activity.total, 60, 'search and kind combine');
    const none = await raw(page, () => page.locator('#insightSearch').fill('insights-no-such-event'), { search: 'insights-no-such-event' });
    equal(none.activity.total, 0, 'no match is an empty list');
    assert(await page.locator('#insightActivity .insights-empty').isVisible() && await page.locator('#insightExport').isDisabled(), 'an empty raw list says so');
    await raw(page, () => page.locator('#insightClear').click(), { search: '', kind: '' });
}

// ---------- จอคอม: ทุกอย่างที่กดได้ ----------
async function fullChecks(page, base, artifacts) {
    const calls = [];
    page.on('request', request => { const url = new URL(request.url()); if (url.pathname.startsWith('/admin/api/')) calls.push(url); });
    const D10 = thaiDay(10), D9 = thaiDay(9), today = thaiDay(0), yesterday = thaiDay(1);

    // เปิดมา = วันนี้ ทุกเกม ทุกคน · รหัสผู้เล่นของเครื่องที่เปิดดูไม่ใช่ตัวกรอง
    const first = await open(page, `${base}/admin/insights`, { period: 'range', from: today, to: today, playerId: '' }, 'first load');
    equal(first.totals, { people: 2, rounds: 5, games: 3, days: 1 }, 'today counts games people played, not the bot-only one');
    equal([await pressed(page), addressOf(page)], ['today', {}], 'the page opens on today with a clean address');
    assert((await scopeLine(page)).startsWith('วันนี้ · '), 'the chosen day is written out');
    equal(await page.locator('[data-plays-now] .plays-now-line').innerText().then(text => /ยังไม่มีใครเล่น/.test(text)), true, 'the strip says nobody is playing right now');
    const identity = await page.evaluate(() => localStorage.getItem('insiderGamePlayerId'));
    assert(Boolean(identity), 'the browser has its own player identity');
    await open(page, `${base}/admin/insights?playerId=${encodeURIComponent(identity)}`, { playerId: '' }, 'own identity in the address');
    assert(await page.locator('#adminInsights [data-plays-person]').isHidden(), 'a playerId in the address is never a filter');
    equal(await page.evaluate(() => localStorage.getItem('insiderGamePlayerId')), identity, 'opening the page keeps the browser identity');
    assert(!calls.some(url => url.pathname === API_PATH), 'the raw list is not loaded until it is opened');
    await layout(page, '[1280 today]');
    await shot(page, artifacts, 'insights-1280');

    // เมื่อวานวันเดียว: ไม่มีคนเล่น → บอกตรงๆ และมีทางไปต่อ
    const quiet = await ask(page, () => page.locator('#adminInsights [data-range="yesterday"]').click(), { from: yesterday, to: yesterday }, 'yesterday');
    equal([quiet.totals.rounds, addressOf(page)], [0, { range: 'yesterday' }], 'yesterday alone is one press');
    assert((await scopeLine(page)).startsWith('เมื่อวาน · '), 'yesterday is written out');
    assert((await page.locator('[data-plays="chart"] .plays-empty').innerText()).includes('ไม่มีใครเล่น'), 'a quiet day says so');
    await shot(page, artifacts, 'insights-1280-empty');
    const whole = await ask(page, () => page.locator('[data-plays="chart"] .plays-empty button').click(), { period: 'all' }, 'everything');
    equal([whole.totals.people, whole.totals.rounds], [16, 10], 'all time includes the archive');
    const week = await ask(page, () => page.locator('#adminInsights [data-range="7"]').click(), { from: thaiDay(6), to: today }, 'seven days');
    equal([week.totals.rounds, week.points.length], [6, 7], 'seven days is seven bars');

    // จากวันไหนถึงวันไหนก็ได้ · พิมพ์กลับหัวไม่ได้
    const dateBox = side => page.locator(`#adminInsights [data-date="${side}"]`);
    const range = await ask(page, () => dateBox('from').fill(D10).then(() => dateBox('to').fill(D9)), { from: D10, to: D9 }, 'chosen days');
    equal(range.totals, { people: 16, rounds: 3, games: 3, days: 2 }, 'the chosen days only');
    equal([await pressed(page), addressOf(page)], ['', { from: D10, to: D9 }], 'chosen days are kept in the address');
    equal(range.games.map(game => [game.name, game.people, game.rounds]), [['คำใครไม่เหมือน', 14, 1], ['Insider', 2, 1], ['Coup', 1, 1]], 'each game says who came');
    const swapped = await ask(page, () => dateBox('from').fill(today), { from: today, to: today }, 'start after end');
    equal([swapped.query.from, await dateBox('to').inputValue()], [today, today], 'a start after the end moves the end along');
    await ask(page, () => dateBox('from').fill(D10), { from: D10 }, 'back to the chosen start');
    await ask(page, () => dateBox('to').fill(D9), { from: D10, to: D9 }, 'back to the chosen end');
    const before = await ask(page, () => page.locator('#adminInsights [data-step="-1"]').click(), { from: thaiDay(12), to: thaiDay(11) }, 'step back');
    equal(before.totals.rounds, 0, 'the arrow shows the two days before');
    await ask(page, () => page.locator('#adminInsights [data-step="1"]').click(), { from: D10, to: D9 }, 'step forward');
    await open(page, page.url(), { from: D10, to: D9 }, 'reloaded address');

    // กราฟ: ชี้แล้วบอกวัน จำนวนคน จำนวนรอบ เกม
    const plot = page.locator('[data-plays="chart"] .plays-plot'), tip = plot.locator('.plays-tip'), column = index => plot.locator('.plays-col').nth(index);
    const at = async index => { await plot.scrollIntoViewIfNeeded(); const box = await column(index).boundingBox(); await page.mouse.move(box.x + box.width / 2, box.y + 12); };
    await at(1);
    const said = (await tip.innerText()).replace(/\s+/g, ' ');
    assert(/14 คน/.test(said) && /1 รอบ/.test(said) && said.includes('คำใครไม่เหมือน'), `pointing at a bar tells the numbers: ${said}`);
    equal(await tip.locator('.plays-tip-day').innerText(), new Date(`${D9}T12:00:00+07:00`).toLocaleDateString('th-TH', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric', timeZone: 'Asia/Bangkok' }), 'the tip names the day');
    await shot(page, artifacts, 'insights-1280-hover', false);
    await at(0);
    assert(/2 คน/.test(await tip.innerText()) && /2 รอบ/.test((await tip.innerText()).replace(/\s+/g, ' ')), 'moving to the next bar changes the numbers');
    const tipBox = await tip.boundingBox(), plotBox = await plot.boundingBox();
    assert(tipBox.x >= plotBox.x - 1 && tipBox.x + tipBox.width <= plotBox.x + plotBox.width + 1, 'the tip stays inside the chart');
    await page.mouse.move(5, 5);
    assert(await tip.isHidden(), 'the tip leaves with the pointer');
    await plot.locator('.plays-col[tabindex="0"]').focus();
    assert(await tip.isVisible(), 'the keyboard shows the same numbers');
    await page.keyboard.press('ArrowLeft');
    assert(/2 คน/.test(await tip.innerText()), 'arrow keys walk through the bars');
    assert(/2 คน · 2 รอบ/.test(await column(0).getAttribute('aria-label')), 'screen readers hear the numbers');
    await ask(page, () => page.locator('[data-metric="rounds"]').click().then(() => page.locator('#adminInsights [data-plays-refresh]').click()), { fresh: 1, from: D10 }, 'rounds instead of people');
    assert((await page.locator('#playsChartTitle').innerText()).includes('กี่รอบ'), 'the heading follows the switch');
    await page.locator('[data-metric="people"]').click();
    await page.locator('[data-plays-table]').click();
    equal(await page.locator('[data-plays="chart"] tbody tr').count(), 2, 'the same numbers are available as a table');
    assert(await page.locator('.plays-table').evaluate(box => parseFloat(getComputedStyle(box).maxHeight) >= box.querySelector('thead').offsetHeight + 7 * box.querySelector('tbody tr').offsetHeight), 'a week fits in the table without scrolling');
    assert((await page.locator('[data-plays="chart"] tbody tr').first().innerText()).includes('14'), 'the table starts with the newest day');
    await page.locator('[data-plays-table]').click();
    // กดแท่ง = เข้าไปดูวันนั้น แล้วกลับได้
    const day = await ask(page, () => column(1).click(), { from: D9, to: D9 }, 'press a bar');
    equal([day.unit, day.hours[20].people, addressOf(page)], ['hour', 14, { from: D9, to: D9 }], 'one day is shown by the hour');
    equal(await page.locator('#playsChartTitle').innerText(), 'คนเข้ามาเล่นช่วงกี่โมง', 'the heading says what the hours mean');
    assert(await page.locator('[data-plays-back]').isVisible(), 'there is a way back');
    await ask(page, () => page.locator('[data-plays-back]').click(), { from: D10, to: D9 }, 'back from one day');

    // เกมไหน ใครเล่นบ้าง
    const undercover = page.locator('.plays-game', { has: page.locator('[data-game="undercover"]') });
    await undercover.locator('.plays-game-head').click();
    await page.waitForFunction(() => document.querySelectorAll('#playsGame-undercover [data-player]').length === 14);
    equal(await undercover.locator('.plays-game-head').getAttribute('aria-expanded'), 'true', 'opening a game says so');
    assert((await undercover.locator('.plays-name-grid').innerText()).includes(HOSTILE), 'a hostile name is shown as plain text');
    equal(await page.locator('#adminInsights img[src="x"]').count(), 0, 'a hostile name never becomes a picture');
    const only = await ask(page, () => undercover.locator('[data-only]').click(), { mode: 'undercover' }, 'one game');
    equal([only.totals.people, addressOf(page).mode, await page.locator('#adminInsights [data-plays-mode]').inputValue()], [14, 'undercover', 'undercover'], 'one game at a time');
    await ask(page, () => page.locator('#adminInsights [data-plays-mode]').selectOption('all'), { mode: '' }, 'all games again');

    // คน: รูป กรอบ และคนชื่อซ้ำไม่ปนกัน
    await page.locator('[data-plays="people"] [data-more="people"]').click();
    await page.waitForFunction(() => document.querySelectorAll('[data-plays="people"] [data-player]').length === 16);
    assert((await page.locator('#playsPeopleTitle').innerText()).includes('16'), 'everyone is listed on request');
    const one = page.locator('[data-plays="people"] [data-player="p1"]'), two = page.locator('[data-plays="people"] [data-player="p2"]');
    equal([await one.locator('.pa-img').count(), await one.locator('.pa-img').getAttribute('referrerpolicy')], [1, 'no-referrer'], 'a profile photo does not send where it is shown');
    equal([await one.locator('.player-avatar').getAttribute('data-frame'), await two.locator('.pa-art').getAttribute('alt')], ['rainbow', '🐼'], 'frames and chosen pictures are kept');
    const mine = await ask(page, () => one.click(), { playerId: 'p1' }, 'one person');
    equal([mine.totals.rounds, mine.games.map(game => game.mode).sort(), addressOf(page).focusPlayer], [2, ['coup', 'insider'], 'p1'], 'one person, without the one who has the same name');
    assert((await page.locator('#adminInsights [data-plays-person]').innerText()).includes(NAME), 'the page says whose games these are');
    await open(page, page.url(), { playerId: 'p1', from: D10 }, 'copied address of one person');
    equal(await page.evaluate(() => localStorage.getItem('insiderGamePlayerId')), identity, 'looking at a person keeps the browser identity');
    const twin = await open(page, page.url().replace('focusPlayer=p1', 'focusPlayer=p2'), { playerId: 'p2' }, 'the other person with that name');
    equal(twin.totals.rounds, 1, 'the namesake has their own games');
    await ask(page, () => page.locator('#adminInsights [data-plays-person]').click(), { playerId: '' }, 'everyone again');

    // ทีละรอบ: เริ่มกับจบอยู่แถวเดียว
    const lines = page.locator('[data-plays-rounds] .plays-round');
    await page.waitForFunction(() => document.querySelector('[data-plays-rounds]')?.getAttribute('aria-busy') === 'false' && document.querySelectorAll('.plays-round').length === 3);
    equal(await lines.locator('.plays-round-game b').allTextContents(), ['คำใครไม่เหมือน', 'Coup', 'Insider'], 'one line per round, newest first');
    equal(await lines.locator('.plays-round-time b').allTextContents(), ['20:00–20:20', '21:00–21:03', '20:00–20:12'], 'each line says from when to when');
    equal(await lines.locator('.plays-round-time small').allTextContents(), ['20 นาที', '3 นาที', '12 นาที'], 'and how long that was');
    equal(await lines.locator('.plays-head b').allTextContents(), ['14 คน', '1 คน + บอท 1', '2 คน'], 'each line says how many people played');
    equal(await lines.locator('.plays-state').allTextContents(), ['เล่นไม่จบ'], 'only the unfinished game is marked');
    assert((await lines.nth(1).innerText()).includes('หัวห้องสั่งจบเกม') && (await lines.nth(2).innerText()).includes('คนทายชนะ!'), 'each line says how it ended');
    equal((await lines.nth(0).locator('.plays-head > span').textContent()).split(', ').length, 14, 'no name is dropped without a sign');
    equal(await stuckDay(page), [0, true], 'the date stays on top while its rounds are read');
    await lines.nth(0).locator('.plays-round-head').click();
    equal(await lines.nth(0).locator('.plays-round-body [data-player]').count(), 14, 'opening a line lists everyone in it');
    await shot(page, artifacts, 'insights-1280-days');

    // ลิงก์รุ่นก่อนยังเปิดได้
    await open(page, `${base}/admin/insights?period=month&month=${D9.slice(0, 7)}`, { from: `${D9.slice(0, 7)}-01` }, 'an old month link');
    await open(page, `${base}/admin/insights?from=${D9}&to=2099-01-01`, { from: D9, to: today }, 'a date in the future');
    equal(await dateBox('to').inputValue(), today, 'the future is brought back to today');
    await open(page, `${base}/admin/insights`, { from: today }, 'today again');
    await rawChecks(page);

    // โหลดไม่สำเร็จ: บอกตรงที่เกิด กดลองใหม่ได้ · เซิร์ฟเวอร์เพิ่งเปิด: รอแล้วลองเอง
    const broken = url => url.pathname === PLAYS_PATH;
    let answer = { success: false, starting: false, error: 'โหลดข้อมูลไม่สำเร็จ' };
    await page.route(broken, route => route.fulfill({ status: 503, contentType: 'application/json', body: JSON.stringify(answer) }));
    await page.locator('#adminInsights [data-range="7"]').click();
    const problem = page.locator('#adminInsights [data-plays-problem]');
    await problem.waitFor({ state: 'visible' });
    assert((await problem.innerText()).includes('โหลดข้อมูลไม่สำเร็จ') && await page.locator(BODY).isHidden(), 'a failure hides the old numbers and says so');
    await shot(page, artifacts, 'insights-1280-error');
    // ลองใหม่เองทุก 15 วินาทีโดยหน้าไม่กระโดด
    await page.evaluate(() => {
        window.__flashes = 0;
        new MutationObserver(() => { window.__flashes += [...document.querySelectorAll('.plays-skeleton')].filter(bar => bar.getClientRects().length).length; }).observe(document.body, { childList: true, subtree: true, attributes: true });
    });
    for (let turn = 0; turn < 2; turn++) await Promise.all([page.waitForResponse(response => new URL(response.url()).pathname === PLAYS_PATH), look(page)]);
    equal([await page.evaluate(() => window.__flashes), await problem.isVisible()], [0, true], 'retrying by itself leaves the message in place');
    await page.unroute(broken);
    const recovered = await ask(page, () => problem.locator('button').click(), { from: thaiDay(6) }, 'try again');
    assert(recovered.totals.rounds === 6 && await problem.isHidden(), 'trying again brings the page back');
    answer = { success: false, starting: true, error: 'x' };
    await page.route(broken, route => route.fulfill({ status: 503, contentType: 'application/json', body: JSON.stringify(answer) }));
    await page.locator('#adminInsights [data-range="today"]').click();
    const starting = page.locator('#adminInsights [data-plays-waiting]');
    await starting.waitFor({ state: 'visible' });
    assert(/เพิ่งเปิด/.test(await starting.innerText()) && await problem.isHidden(), 'a server that just started is not an error');
    await ask(page, () => page.unroute(broken), { from: today }, 'the page retries by itself');
    assert(await starting.isHidden(), 'the notice leaves when the numbers arrive');
    await typedDates(page, today);
    await liveStrip(page);
}

// พิมพ์วันทีละตัว: ไม่ถามเซิร์ฟเวอร์กลางคัน ไม่ลบเลขที่พิมพ์ค้าง · พิมพ์ปี พ.ศ. ก็ได้ (12/12 ใช้ได้ทั้งแบบวันก่อนและเดือนก่อน)
async function typedDates(page, today) {
    const box = page.locator('#adminInsights [data-date="from"]'), asked = [];
    const listen = request => { const url = new URL(request.url()); if (url.pathname === PLAYS_PATH) asked.push(url.searchParams.get('from')); };
    for (const year of ['2026', '2569']) {
        await ask(page, () => page.locator('#adminInsights [data-range="yesterday"]').click(), { from: thaiDay(1) }, 'before typing');
        asked.length = 0;
        page.on('request', listen);
        await ask(page, async () => { await box.focus(); await page.keyboard.type('1212' + year, { delay: 90 }); }, { from: '2026-12-12' }, `typing the year ${year}`);
        page.off('request', listen);
        equal([asked, await box.inputValue()], [['2026-12-12'], '2026-12-12'], `typing a date with the year ${year} asks once, for that day`);
        await page.locator('#playsChartTitle').click();
    }
    // กรอกสองช่องต่อกันเร็วๆ: คลิกช่องถัดไป หรือกด Tab ไป
    const other = page.locator('#adminInsights [data-date="to"]');
    for (const by of ['click', 'Tab']) for (let turn = 0; turn < 3; turn++) {
        await ask(page, () => page.locator('#adminInsights [data-range="yesterday"]').click(), { from: thaiDay(1) }, `before filling both, by ${by}`);
        await ask(page, async () => {
            await box.focus();
            await page.keyboard.type('11112569', { delay: 60 });
            if (by === 'click') await other.click({ position: { x: 14, y: 22 } });
            else while (await box.evaluate(input => document.activeElement === input)) await page.keyboard.press('Tab');
            await page.keyboard.type('12122569', { delay: 60 + 70 * turn });
        }, { from: '2026-11-11', to: '2026-12-12' }, `both dates in a row, by ${by}`);
        equal([await box.inputValue(), await other.inputValue()], ['2026-11-11', '2026-12-12'], `both typed dates are kept, by ${by}`);
        await page.locator('#playsChartTitle').click();
    }
    // พิมพ์ช้า: "1" เว้นไปพักหนึ่งแล้ว "2" คือ 12 ไม่ใช่ 02 และอีกช่องไม่ขยับ
    await ask(page, () => box.fill('2026-12-10').then(() => other.fill('2026-12-20')), { from: '2026-12-10', to: '2026-12-20' }, 'before slow typing');
    await ask(page, async () => {
        await other.focus();
        for (const key of '1212') { await page.keyboard.press(key); await page.waitForTimeout(850); }
    }, { from: '2026-12-10', to: '2026-12-12' }, 'slow typing');
    equal([await box.inputValue(), await other.inputValue(), await page.locator('#adminInsights [data-plays-date-error]').isHidden()], ['2026-12-10', '2026-12-12', true], 'a pause while typing changes nothing else');
    // ถึง ก่อน ตั้งแต่: กด Enter แล้วอีกช่องตามมาทันที
    await page.locator('#playsChartTitle').click(); // ออกจากช่องก่อน ไม่งั้นพิมพ์ต่อในช่องปี
    await ask(page, async () => { await other.focus(); await page.keyboard.type('11112026'); await page.keyboard.press('Enter'); }, { from: '2026-11-11', to: '2026-11-11' }, 'Enter settles it');
    // วันที่ไม่มีบันทึก: ใช้วันใกล้สุดที่เลือกได้ และบอกไว้จนกว่าจะเลือกใหม่
    const first = await box.getAttribute('min'), note = page.locator('#adminInsights [data-plays-date-error]');
    const fill = async (input, digits) => { await page.locator('#playsChartTitle').click(); await input.focus(); await page.keyboard.type(digits, { delay: 40 }); await page.locator('#playsChartTitle').click(); };
    for (const year of ['2026', '2569']) {
        await ask(page, () => page.locator('#adminInsights [data-range="today"]').click(), { from: today, to: today }, 'before a refused date');
        await ask(page, () => fill(box, '0101' + year), { from: first, to: today }, `a day before the first record, year ${year}`);
        equal([await box.inputValue(), await note.isVisible()], [first, true], 'the first recorded day is used, and the page says why');
        await ask(page, () => fill(other, '1212' + year), { from: first, to: '2026-12-12' }, `then the other end, year ${year}`);
        equal([await box.inputValue(), await other.inputValue(), await note.isHidden()], [first, '2026-12-12', true], 'both ends hold, and the line goes away');
    }
    await ask(page, () => fill(other, '12122099'), { from: first, to: today }, 'a day in the future');
    equal([await other.inputValue(), await note.isVisible()], [today, true], 'the future becomes today, and the page says why');
    await ask(page, () => page.locator('#adminInsights [data-range="today"]').click(), { from: today, to: today }, 'after typing');
    assert(await note.isHidden(), 'choosing again clears the line');
}
// ตอนนี้: ห้องเยอะไม่ดันปุ่มเลือกวันหนี · เชื่อมต่อไม่ได้ต้องบอก ไม่ค้างชื่อเดิม
const look = page => page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
async function liveStrip(page) {
    const strip = page.locator('#adminInsights [data-plays-now]'), url = '**/admin/api/plays/live*';
    const room = index => ({ roomId: 'r' + index, room: 'ห้อง ' + index, mode: 'insider', icon: '🎯', name: 'Insider', status: index < 4 ? 'playing' : 'waiting', bots: 0,
        people: [{ playerId: 'p' + index, playerName: index === 1 ? HOSTILE : 'คนที่ ' + index, avatar: '🐼', color: '#3498db', avatarFrame: 'none' }] });
    await page.route(url, route => route.fulfill({ contentType: 'application/json', body: JSON.stringify({ success: true, at: new Date().toISOString(), online: 9, playing: 3, rooms: [1, 2, 3, 4].map(room) }) }));
    await look(page);
    await strip.locator('.plays-now-room').first().waitFor();
    assert(/3 คน กำลังเล่น/.test((await strip.innerText()).replace(/\s+/g, ' ')) && (await strip.innerText()).includes(HOSTILE), 'the strip says how many people are playing, and who');
    equal([await strip.locator('.plays-now-room').count(), await strip.locator('button').innerText()], [3, 'ดูอีก 1 ห้อง'], 'three rooms first, the rest on request');
    await strip.locator('button').click();
    equal([await strip.locator('.plays-now-room').count(), await strip.locator('button').innerText()], [4, 'ย่อ'], 'every room on request');
    await strip.locator('button').click();
    await page.unroute(url);
    await page.route(url, route => route.abort());
    for (let miss = 0; miss < 2; miss++) await Promise.all([page.waitForEvent('requestfailed', request => request.url().includes('/plays/live')), look(page)]);
    await page.waitForFunction(() => /ดูไม่ได้/.test(document.querySelector('[data-plays-now]').textContent));
    equal(await strip.locator('.plays-now-room').count(), 0, 'nobody is shown as playing when the server cannot be asked');
    await page.unroute(url);
    await look(page);
    await page.waitForFunction(() => /ยังไม่มีใครเล่น/.test(document.querySelector('[data-plays-now]').textContent));
}
// เปิดหน้าค้างไว้ข้ามเที่ยงคืน: "วันนี้" ต้องขยับเป็นวันใหม่เอง
async function midnight(page, base) {
    const today = thaiDay(0), yesterday = thaiDay(1);
    await page.clock.setFixedTime(new Date(`${yesterday}T23:59:00+07:00`));
    await open(page, `${base}/admin/insights`, { from: yesterday, to: yesterday }, 'one minute to midnight');
    await page.clock.setFixedTime(new Date());
    await ask(page, () => look(page), { from: today, to: today }, 'after midnight');
    equal([await pressed(page), addressOf(page), (await scopeLine(page)).startsWith('วันนี้ · ')], ['today', {}, true], 'today moves on to the new day by itself');
}

// ---------- มือถือ: แตะกราฟ และทุกอย่างอยู่ในจอ ----------
async function phoneChecks(page, base, width, artifacts) {
    const tag = `[${width}]`, D10 = thaiDay(10), D9 = thaiDay(9), today = thaiDay(0);
    await open(page, `${base}/admin/insights`, { from: today, to: today }, `${tag} today`);
    await layout(page, `${tag} today`);
    await shot(page, artifacts, `insights-${width}`);
    const plays = url => url.pathname === PLAYS_PATH;
    await page.route(plays, async route => { const answer = await route.fetch(), data = await answer.json(); data.totals = { people: 12900, rounds: 118717, games: 30, days: 57 }; await route.fulfill({ response: answer, json: data }); });
    await page.goto(`${base}/admin/insights?range=30`, { waitUntil: 'domcontentloaded' });
    await settled(page);
    equal(await page.locator('[data-plays="totals"] strong').allTextContents(), ['12,900', '118,717', '30'], `${tag} large numbers`);
    await layout(page, `${tag} large numbers`);
    await page.unroute(plays);
    await open(page, `${base}/admin/insights?from=${D10}&to=${D9}`, { from: D10, to: D9 }, `${tag} chosen days`);
    await page.locator('.plays-game-head[data-game="undercover"]').click();
    await page.waitForFunction(() => document.querySelectorAll('#playsGame-undercover [data-player]').length === 14);
    await page.waitForFunction(() => document.querySelectorAll('.plays-round').length === 3);
    await page.locator('.plays-round-head').first().click();
    await layout(page, `${tag} chosen days`);
    if (width === 390) {
        // นิ้วไม่มี hover: แตะแล้วตัวเลขค้างให้อ่าน มีปุ่มไปดูวันนั้น
        const plot = page.locator('[data-plays="chart"] .plays-plot'), tip = plot.locator('.plays-tip');
        await plot.scrollIntoViewIfNeeded();
        const box = await plot.locator('.plays-col').nth(1).boundingBox();
        await page.touchscreen.tap(box.x + box.width / 2, box.y + box.height / 2);
        assert(await tip.isVisible() && /14/.test(await tip.innerText()), `${tag} a tap shows the numbers and keeps them`);
        equal(addressOf(page), { from: D10, to: D9 }, `${tag} a tap alone does not jump away`);
        const seen = await tip.boundingBox();
        assert(seen.x >= -1 && seen.x + seen.width <= width + 1, `${tag} the numbers fit the screen`);
        await shot(page, artifacts, `insights-${width}-tap`, false);
        const day = await ask(page, () => tip.locator('button').tap(), { from: D9, to: D9 }, `${tag} open that day`);
        equal(day.totals.people, 14, `${tag} the button opens the day`);
    }
    await shot(page, artifacts, `insights-${width}-days`);
}

// ---------- ในหน้าแอดมิน: ภาพรวม ↔ บันทึกกิจกรรม ใช้ตัวกรองชุดเดียวกัน ----------
async function adminOverviewChecks(page, base, width, artifacts) {
    const tag = `[admin ${width}]`, D10 = thaiDay(10), D9 = thaiDay(9);
    const data = await open(page, `${base}/admin`, { period: 'range' }, tag);
    const tab = page.locator('[data-tab="overview"]');
    equal(await tab.count(), 1, `${tag} admin navigation includes overview`);
    assert(await tab.evaluate(element => element.classList.contains('active')), `${tag} overview is the default tab`);
    equal(data.query.playerId, '', `${tag} default overview is not scoped to the browser identity`);
    await layout(page, tag);
    await shot(page, artifacts, `admin-overview-${width}`);
    await open(page, `${base}/admin?from=${D10}&to=${D9}`, { from: D10, to: D9 }, `${tag} chosen days`);
    await page.locator('#adminInsights [data-go="rounds"]').click();
    const plays = page.locator('#lgPlays');
    await plays.waitFor({ state: 'visible' });
    await page.waitForFunction(() => document.querySelectorAll('#lgPlays .plays-round').length === 3);
    equal(await plays.locator('[data-date="from"]').inputValue(), D10, `${tag} the log tab keeps the chosen days`);
    equal((await plays.locator('[data-plays-sum]').innerText()).replace(/\s+/g, ' ').trim(), '16 คนเล่น 3 รอบ 3 เกม', `${tag} the log tab sums it up`);
    equal((await plays.locator('[data-plays-gamechips] button').allInnerTexts()).map(text => text.replace(/\s+/g, ' ').trim()),
        ['ทุกเกม', '🫥 คำใครไม่เหมือน 14 คน', '🎯 Insider 2 คน', '👑 Coup 1 คน'], `${tag} each game button says how many people came`);
    await layout(page, `${tag} log tab`);
    await shot(page, artifacts, `admin-logs-${width}`);
    assert(/^อัปเดต \d{2}:\d{2} น\.$/.test((await plays.locator('[data-plays-status]').innerText()).trim()), `${tag} the log tab says how fresh it is`);
    await Promise.all([page.waitForResponse(response => /\/plays\/rounds\?.*fresh=1/.test(response.url())), plays.locator('[data-plays-refresh]').click()]);
    await page.waitForFunction(() => document.querySelector('[data-plays-rounds]').getAttribute('aria-busy') === 'false' && document.querySelectorAll('#lgPlays .plays-round').length === 3);
    equal(await stuckDay(page), [0, true], `${tag} the date stays on top while its rounds are read`);
    // โหลดไม่ได้: บอกที่เดียว และไม่เหลือตัวเลขของช่วงก่อน
    const broken = url => url.pathname.startsWith(PLAYS_PATH) && !url.pathname.endsWith('/live');
    let starting = false;
    await page.route(broken, route => route.fulfill({ status: 503, contentType: 'application/json', body: JSON.stringify({ success: false, starting, error: 'โหลดข้อมูลไม่สำเร็จ' }) }));
    await plays.locator('[data-range="7"]').click();
    await plays.locator('[data-plays-problem]').waitFor({ state: 'visible' });
    equal([await page.locator('text=โหลดข้อมูลไม่สำเร็จ').filter({ visible: true }).count(), await plays.locator('.plays-round, .plays-skeleton, .plays-game-chip').count(), await plays.locator('[data-plays-sum]').innerText(), await plays.locator('[data-plays-refresh]').isVisible()],
        [1, 0, '', false], `${tag} a failure is said once and leaves no old numbers`);
    starting = true;
    await plays.locator('[data-range="30"]').click();
    await plays.locator('[data-plays-waiting]').waitFor({ state: 'visible' });
    assert(await plays.locator('[data-plays-problem]').isHidden(), `${tag} a server that just started is explained in the log tab too`);
    await page.unroute(broken);
    await page.waitForFunction(() => document.querySelectorAll('#lgPlays .plays-round').length > 3);
    await plays.locator('[data-date="from"]').fill(D10);
    await plays.locator('[data-date="to"]').fill(D9);
    await page.waitForFunction(() => document.querySelector('[data-plays-rounds]').getAttribute('aria-busy') === 'false' && document.querySelectorAll('#lgPlays .plays-round').length === 3);
    await plays.locator('[data-only="insider"]').click();
    await page.waitForFunction(() => document.querySelectorAll('#lgPlays .plays-round').length === 1);
    equal(await plays.locator('[data-plays-gamechips] button').count(), 4, `${tag} the other games stay one press away`);
    await tab.click();
    await settled(page);
    equal(await page.locator('#adminInsights [data-plays-mode]').inputValue(), 'insider', `${tag} the overview follows the same choice`);
}

async function run() {
    // Always create our own directory, even when a caller has GAME_DATA_DIR set.
    const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'insider-insights-data-'));
    const artifactRoot = process.env.SMOKE_ARTIFACT_DIR || process.env.TEST_ARTIFACT_DIR;
    if (artifactRoot) fs.mkdirSync(path.resolve(artifactRoot), { recursive: true });
    const artifacts = fs.mkdtempSync(path.join(artifactRoot ? path.resolve(artifactRoot) : os.tmpdir(), 'insider-insights-browser-'));
    let child, browser, currentPage, adminStorageState;
    try {
        fs.mkdirSync(artifacts, { recursive: true });
        const fixture = seed(dataDir);
        const { adminPassword } = JSON.parse(fs.readFileSync(path.join(ROOT, 'settings.json'), 'utf8'));
        assert(typeof adminPassword === 'string' && adminPassword.length > 0, 'local settings provide test credentials');
        const base = `http://127.0.0.1:${await freePort()}`;
        let spawnError;
        child = spawn(process.execPath, [path.join(ROOT, 'app.js')], { cwd: ROOT,
            env: { ...process.env, PORT: new URL(base).port, GAME_DATA_DIR: dataDir, MONGO_URL: '', MONGODB_URI: '', LOG_RETENTION_DAYS: '7',
                NODE_ENV: 'test', APP_ENV: 'staging', ADMIN_PASSWORD: adminPassword,
                SESSION_SECRET: randomBytes(32).toString('hex'), PUBLIC_BASE_URL: base },
            stdio: 'ignore' });
        child.once('error', error => { spawnError = error; });
        await waitForServer(base, child, () => spawnError);
        browser = await chromium.launch(browserOptions());
        const stranger = await browser.newContext();
        try {
            const redirect = await stranger.request.get(`${base}/admin/insights`, { maxRedirects: 0 });
            equal(redirect.status(), 302, 'unauthenticated HTML redirects');
            equal(new URL(redirect.headers().location, base).pathname, '/admin/login', 'redirect targets admin login');
            const denied = await stranger.request.get(`${base}${API_PATH}`);
            assert([401, 403].includes(denied.status()), 'unauthenticated insights API is denied');
            equal((await denied.json()).success, false, 'unauthenticated API returns no insights');
            for (const path of ['', '/people', '/rounds', '/live']) {
                const refused = await stranger.request.get(`${base}${PLAYS_PATH}${path}`);
                assert([401, 403].includes(refused.status()), `unauthenticated plays${path} is denied`);
                equal((await refused.json()).success, false, `unauthenticated plays${path} returns nothing`);
            }
        } finally { await stranger.close(); }
        const viewports = [{ width: 1280, height: 900 }, { width: 390, height: 844 }, { width: 320, height: 780 }];
        // SMOKE_ONLY=page หรือ admin: แยกรันสองส่วนพร้อมกันได้
        for (const viewport of process.env.SMOKE_ONLY === 'admin' ? viewports.slice(0, 1) : viewports) {
            // วันของหน้าเว็บเป็นเวลาไทยเสมอ แม้เปิดจากเครื่องที่ตั้งเขตเวลาอื่น · 390 = จอสัมผัส
            const context = await browser.newContext({ viewport, locale: 'th-TH', acceptDownloads: true, hasTouch: viewport.width === 390,
                timezoneId: viewport.width === 320 ? 'America/Los_Angeles' : 'Asia/Bangkok' });
            await context.route('https://lh3.googleusercontent.com/**',route=>route.fulfill({contentType:'image/png',body:Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+a9X8AAAAASUVORK5CYII=','base64')}));
            context.setDefaultTimeout(TIMEOUT_MS);
            const errors = [];
            try {
                currentPage = await context.newPage();
                monitorPage(currentPage, errors, base);
                await currentPage.goto(`${base}/admin/login`, { waitUntil: 'domcontentloaded' });
                await currentPage.locator('input[name="password"]').fill(adminPassword);
                await Promise.all([currentPage.waitForURL(url => url.pathname === '/admin'),
                    currentPage.locator('input[name="password"]').press('Enter')]);
                if (!adminStorageState) adminStorageState = await context.storageState();
                if (process.env.SMOKE_ONLY === 'admin') continue;
                if (viewport.width === 1280) await apiChecks(context, base, fixture);
                if (viewport.width === 1280) { await fullChecks(currentPage, base, artifacts); await midnight(currentPage, base); }
                else await phoneChecks(currentPage, base, viewport.width, artifacts);
                equal(errors, [], `[${viewport.width}] no browser errors or failed local assets`);
                console.log(`admin-insights-browser: ${viewport.width}px passed`);
            } catch (error) {
                if (currentPage && !currentPage.isClosed()) await currentPage.screenshot({ path: path.join(artifacts, `insights-${viewport.width}-failure.png`), fullPage: true }).catch(() => {});
                throw error;
            } finally { await context.close(); currentPage = null; }
        }
        for (const viewport of process.env.SMOKE_ONLY === 'page' ? [] : viewports) {
            const context = await browser.newContext({ viewport, locale: 'th-TH', storageState: adminStorageState });
            context.setDefaultTimeout(TIMEOUT_MS);
            const errors = [];
            try {
                currentPage = await context.newPage();
                monitorPage(currentPage, errors, base);
                await adminOverviewChecks(currentPage, base, viewport.width, artifacts);
                equal(errors, [], `[admin ${viewport.width}] no browser errors or failed local assets`);
                console.log(`admin-overview-browser: ${viewport.width}px passed`);
            } catch (error) {
                if (currentPage && !currentPage.isClosed()) await currentPage.screenshot({ path: path.join(artifacts, `admin-overview-${viewport.width}-failure.png`), fullPage: true }).catch(() => {});
                throw error;
            } finally { await context.close(); currentPage = null; }
        }
        console.log(`admin-insights-browser: ${passed} assertions passed`);
    } finally {
        console.log(`admin-insights-browser artifacts: ${artifacts}`);
        try { if (browser) await browser.close(); }
        finally { await stopServer(child); fs.rmSync(dataDir, { recursive: true, force: true }); }
    }
}
run().catch(error => { console.error(error.stack); process.exitCode = 1; });

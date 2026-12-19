#!/usr/bin/env node
/** สี่แยกวุ่นวาย — API จริงบนเซิร์ฟเวอร์ชั่วคราว: ส่งผล, รายวัน, ร้าน, /m, log หลังบ้าน */
const { DATA_DIR } = require('./isolateTestData');
const assert = require('assert/strict');
const fs = require('fs');
const path = require('path');
const { spawn } = require('child_process');
const { randomUUID } = require('crypto');
const C = require('../public/js/solo/traffic-core');
const A = require('./traffic-autoplayer');

const PORT = Number(process.env.TRAFFIC_TEST_PORT) || 8497;
const BASE = `http://127.0.0.1:${PORT}`;
const admin = randomUUID(), now = new Date().toISOString();
fs.writeFileSync(path.join(DATA_DIR, 'players.json'), JSON.stringify({ [admin]: { playerId: admin, playerName: 'แอดมิน', color: '#3498db', avatar: '👤', avatarFrame: 'none', isSiteAdmin: true, approved: true, createdAt: now, lastSeen: now } }));

function client() {
    const jar = new Map();
    const call = async (method, url, body, type) => {
        let target = BASE + url;
        for (let hop = 0; hop < 6; hop++) {
            const res = await fetch(target, { method, redirect: 'manual', headers: { cookie: [...jar].map(([k, v]) => `${k}=${v}`).join('; '), ...(body ? { 'content-type': type || 'application/json' } : {}) }, body: body ? (typeof body === 'string' ? body : JSON.stringify(body)) : undefined });
            res.headers.getSetCookie().forEach(line => { const [p] = line.split(';'), i = p.indexOf('='); jar.set(p.slice(0, i), p.slice(i + 1)); });
            if (res.status >= 300 && res.status < 400) { target = new URL(res.headers.get('location'), target).toString(); method = 'GET'; body = undefined; continue; }
            const text = await res.text(); let json = null; try { json = JSON.parse(text); } catch (e) { /* html */ }
            return { status: res.status, json };
        }
        throw new Error('redirect loop');
    };
    return { call, login: id => call('GET', `/?playerId=${id}`) };
}
const api = '/api/solo/traffic';
const body = (game, runId) => C.exportRun(game, runId);
const down = on => { const f = path.join(DATA_DIR, 'test-db-down'); if (on) fs.writeFileSync(f, '1'); else fs.unlinkSync(f); };
const clock = ms => fs.writeFileSync(path.join(DATA_DIR, 'test-clock'), String(ms));
const win = levelId => { for (let i = 1; ; i++) { const r = A.playRun({ mode: 'campaign', levelId, seed: 'api' + i }, 'expert'); if (r.result.stars === 3) return r; } };

(async () => {
    const child = spawn(process.execPath, ['-r', path.join(__dirname, 'trafficTestHooks.js'), path.join(__dirname, '..', 'app.js')], { cwd: path.join(__dirname, '..'), env: { ...process.env, PORT: String(PORT), MONGO_URL: '', MONGODB_URI: '', NODE_ENV: 'test', ALLOW_LEGACY_SOCKET_IDENTITY: '1' }, stdio: ['ignore', 'pipe', 'pipe'] });
    let out = ''; child.stdout.on('data', c => { out += c; }); child.stderr.on('data', c => { out += c; });
    try {
        const limit = Date.now() + 40000;
        while (!/HTTP ready on port|Server started on port/.test(out)) { if (Date.now() > limit || child.exitCode !== null) throw new Error('boot failed\n' + out.slice(-1500)); await new Promise(r => setTimeout(r, 100)); }
        const anon = client(), a = client(), boss = client();
        assert.equal((await anon.call('POST', api + '/buy', { kind: 'tool', id: 'officer', level: 1 })).status, 403);
        await a.login(randomUUID()); await boss.login(admin);
        let r = await a.call('GET', api + '/state');
        assert.equal(r.status, 200); assert.equal(r.json.isAdmin, false); assert.equal(r.json.data.coins, 0); assert.equal(r.json.daily.modifiers.length, 2); assert.equal(r.json.daily.seed, null, 'seed is not public before the ranked run starts'); assert.equal((await boss.call('GET', api + '/state')).json.isAdmin, true);

        const w = win('1-1');
        r = await a.call('POST', api + '/result', { ...body(w.game, 'api-run-0001'), score: 9e9 });
        assert.equal(r.status, 200, JSON.stringify(r.json)); assert.equal(r.json.data.lastResult.score, w.result.score); assert.equal(r.json.data.totalStars, 3); assert.ok(r.json.summary.includes('★ 3/120'));
        const coins = r.json.data.coins; r = await a.call('POST', api + '/result', body(w.game, 'api-run-0001')); assert.equal(r.status, 200); assert.equal(r.json.data.coins, coins); assert.equal(r.json.data.plays, 1);
        assert.equal((await a.call('POST', api + '/result', { ...body(w.game, 'api-run-0002'), seed: 'other', log: [[5, 0, 42]] })).status, 400);
        assert.ok((await a.call('POST', api + '/result', JSON.stringify({ log: 'x'.repeat(300000) }))).status >= 400);

        const e = A.playRun({ mode: 'endless', seed: 'api-e', tools: ['officer', 'calm', 'tow'] }, 'expert');
        const same = { ...body(e.game, 'api-run-0003') };
        const both = await Promise.all([a.call('POST', api + '/result', same), a.call('POST', api + '/result', same)]);
        assert.ok(both.some(x => x.status === 200)); both.forEach(x => assert.ok(x.status === 200 || (x.status === 429 && x.json.retry === true))); r = await a.call('GET', api + '/stats'); assert.equal(r.json.data.plays, 2, 'concurrent duplicates count once');
        r = await a.call('GET', api + '/leaderboard'); assert.equal(r.json.entries[0].score, e.result.score);

        r = await a.call('POST', api + '/buy', { kind: 'tool', id: 'wave', level: 1 }); assert.equal(r.status, 400);
        r = await a.call('POST', api + '/buy', { kind: 'skin', id: 'future' }); assert.equal(r.status, 400);
        assert.equal((await a.call('POST', api + '/buy', 'kind=tool', 'application/x-www-form-urlencoded')).status, 415);

        r = await a.call('POST', api + '/daily/start', { runId: 'api-daily-1' }); assert.equal(r.json.ranked, true); const seed = r.json.seed; assert.ok(seed);
        assert.equal((await a.call('POST', api + '/daily/start', { runId: 'api-daily-1' })).json.ranked, true, 'lost reply can be retried');
        assert.equal((await a.call('GET', api + '/state')).json.daily.seed, null);
        const d = A.playRun({ mode: 'daily', seed, tools: [] }, 'idle').game;
        r = await a.call('POST', api + '/result', body(d, 'api-daily-1')); assert.equal(r.status, 400); assert.match(r.json.error, /เร็วเกิน/);
        r = await a.call('POST', api + '/result', body(d, 'api-daily-2')); assert.equal(r.status, 400, 'no practice while the ranked run is open'); assert.ok(!r.json.retry);
        r = await a.call('POST', api + '/daily/start', { runId: 'api-daily-2' }); assert.equal(r.json.ranked, false); assert.equal(r.json.abandoned, true); assert.equal(r.json.daily.result.score, 0);
        assert.equal((await a.call('POST', api + '/daily/start', { runId: 'api-daily-1' })).json.ranked, false);
        r = await a.call('POST', api + '/result', body(d, 'api-daily-2')); assert.equal(r.status, 200); assert.equal(r.json.data.lastResult.ranked, false);
        r = await a.call('GET', api + '/daily/leaderboard'); assert.deepEqual(r.json.entries, []);

        // ฐานข้อมูลล่มชั่วคราว: ต้องบอกให้ส่งใหม่ ไม่ใช่ปฏิเสธถาวร และไม่โชว์ข้อความของฐานข้อมูล
        const hit = client(); await hit.login(randomUUID()); await hit.call('POST', api + '/equip', { skin: 'city' });
        down(true);
        for (const [url, b] of [['/result', body(w.game, 'api-dbdown-1')], ['/daily/start', { runId: 'api-dbdown-2' }], ['/buy', { kind: 'tool', id: 'officer', level: 1 }]]) {
            r = await hit.call('POST', api + url, b);
            assert.equal(r.status, 503, url + ' while the player store is down: ' + JSON.stringify(r.json)); assert.equal(r.json.retry, true); assert.match(r.json.error, /^[ก-๙ ]+$/); assert.ok(!/Mongo|ECONN/.test(JSON.stringify(r.json)));
        }
        down(false);
        r = await hit.call('POST', api + '/result', body(w.game, 'api-dbdown-1')); assert.equal(r.status, 200); assert.equal(r.json.data.plays, 1, 'the same run is accepted after recovery');

        // คำตอบของ /daily/start หาย: runId เดิมต่อได้ราว 60 วินาที · ส่งผลช้าได้ 60 นาที
        for (const [wait, ok] of [[45, true], [75, false]]) {
            const p = client(); await p.login(randomUUID()); clock(0);
            assert.equal((await p.call('POST', api + '/daily/start', { runId: 'api-slow-1' })).json.ranked, true);
            clock(wait * 1000); r = await p.call('GET', api + '/state'); assert.ok(Math.abs(r.json.daily.openAgeMs - wait * 1000) < 5000, 'state tells how old the open run is');
            assert.equal((await p.call('POST', api + '/daily/start', { runId: 'api-slow-1' })).json.ranked, ok, `same runId after ${wait} s`);
        }
        for (const [minutes, ranked] of [[45, true], [75, false]]) {
            const p = client(); await p.login(randomUUID()); clock(0);
            r = await p.call('POST', api + '/daily/start', { runId: 'api-late-1' }); assert.equal(r.json.pauseBudgetSec, 3600);
            const run = A.playRun({ mode: 'daily', seed: r.json.seed, tools: [] }, 'idle').game;
            clock(minutes * 60000); r = await p.call('POST', api + '/result', body(run, 'api-late-1'));
            assert.equal(r.status, 200); assert.equal(r.json.data.lastResult.ranked, ranked, `ranked score sent after ${minutes} min`);
            if (!ranked) assert.equal(r.json.data.daily.last.late, true);
        }
        clock(0);

        assert.equal((await a.call('POST', api + '/debug', { action: 'unlock' })).status, 403, '/m is for site admins');
        assert.equal((await anon.call('POST', api + '/debug', { action: 'unlock' })).status, 403);
        r = await boss.call('POST', api + '/debug', { action: 'unlock', detail: 'all' }); assert.equal(r.status, 200); assert.equal(r.json.data.debugUnlock, true);
        assert.equal((await boss.call('POST', api + '/debug', { action: 'nope' })).status, 400);
        const g = C.createGame({ mode: 'campaign', levelId: '1-1', seed: 'admin' }); C.step(g); C.act(g, 'dbgWin');
        r = await boss.call('POST', api + '/result', body(g, 'api-admin-1')); assert.equal(r.status, 400); assert.equal((await boss.call('GET', api + '/stats')).json.data.plays, 0);

        await new Promise(x => setTimeout(x, 1500));
        child.kill('SIGTERM'); await new Promise(x => child.exitCode !== null ? x() : child.once('exit', x));
        const store = require('../managers/serverLogManager'); await store.init({ useDatabase: false });
        for (const view of ['admin', 'important']) {
            const q = await store.query({ view }), hit = (q.logs || q.entries || q.items || []).find(x => x.meta && x.meta.event === 'solo_traffic_admin_debug');
            assert.ok(hit, '/m must show in the ' + view + ' view'); assert.equal(hit.category, 'admin'); assert.equal(hit.meta.playerId, admin);
        }
        const ends = ((await store.query({ view: 'game', limit: 200 })).logs || []).filter(x => x.meta && x.meta.event === 'game_end' && x.gameMode === 'solo_traffic' && x.meta.levelId === '1-1');
        assert.equal(ends.length, 2, 'a resent result is logged once (one per player)');
        assert.ok(!/\[solo\] failed to load/.test(out));
        console.log('traffic api: ok');
    } catch (error) { console.error(error, out.slice(-800)); process.exitCode = 1; }
    finally { child.kill('SIGTERM'); await Promise.race([new Promise(r => child.once('exit', r)), new Promise(r => setTimeout(r, 4000))]); if (child.exitCode === null) child.kill('SIGKILL'); }
})();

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
    return { call, login: id => call('GET', `/?playerId=${id}`), cookie: () => [...jar].map(([k, v]) => `${k}=${v}`).join('; ') };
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
        assert.equal((await a.call('POST', api + '/daily/checkpoint', { runId: 'api-daily-1', tools: [], tick: 0, from: 0, log: [] })).json.open, true);
        r = await a.call('POST', api + '/daily/start', { runId: 'api-daily-2', drop: true }); assert.equal(r.json.ranked, false); assert.equal(r.json.abandoned, true); assert.equal(r.json.daily.result.score, 0);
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

        // คำตอบของ /daily/start หาย: runId เดิมต่อได้เสมอตราบที่ยังไม่มีอะไรถึง server · เส้นตาย 80 นาทีจากเวลาเริ่ม
        for (const [wait, ok] of [[45, true], [75, true]]) {
            const p = client(); await p.login(randomUUID()); clock(0);
            assert.equal((await p.call('POST', api + '/daily/start', { runId: 'api-slow-1' })).json.ranked, true);
            clock(wait * 1000); r = await p.call('GET', api + '/state'); assert.ok(Math.abs(r.json.daily.openAgeMs - wait * 1000) < 5000, 'state tells how old the open run is');
            assert.equal((await p.call('POST', api + '/daily/start', { runId: 'api-slow-1' })).json.ranked, ok, `same runId after ${wait} s`);
        }
        for (const [minutes, ranked] of [[78, true], [82, false]]) {
            const p = client(); await p.login(randomUUID()); clock(0);
            r = await p.call('POST', api + '/daily/start', { runId: 'api-late-1' }); assert.equal(r.json.windowSec, 4800);
            const run = A.playRun({ mode: 'daily', seed: r.json.seed, tools: [] }, 'idle').game;
            clock(minutes * 60000); r = await p.call('POST', api + '/result', body(run, 'api-late-1'));
            assert.equal(r.status, 200); assert.equal(r.json.data.lastResult.ranked, ranked, `ranked score sent after ${minutes} min`);
            if (!ranked) assert.equal(r.json.data.daily.last.late, true);
        }
        clock(0);

        // ---------- จุดเก็บของรอบจัดอันดับ ----------
        const player = async () => { const p = client(); p.id = randomUUID(); await p.login(p.id); clock(0); return p; };
        const begin = async (p, runId) => { const x = (await p.call('POST', api + '/daily/start', { runId })).json; assert.equal(x.ranked, true); return A.playRun({ mode: 'daily', seed: x.seed, tools: ['calm'] }, 'clumsy').game; };
        /** จุดเก็บ ณ tick นี้ จากรอบเต็ม */
        const upto = (g, tick) => g.log.filter(e => e[0] < tick);
        const point = (g, runId, tick, from = 0) => ({ runId, tools: ['calm'], tick, from, log: upto(g, tick).slice(from) });
        const scoreAt = (g, tick) => { const x = C.replay({ mode: 'daily', seed: g.seed, tools: ['calm'], toolLevels: {}, log: upto(g, tick).concat([[tick, C.ACTIONS.end, 0]]) }); assert.ok(x.ok, x.reason); return x.result.score; };
        const board = async p => (await p.call('GET', api + '/daily/leaderboard')).json.entries.find(e => e.playerId === p.id);
        {
            const p = await player(), g = await begin(p, 'cp-run-1'), T1 = 900, T2 = 1500, cp = b => p.call('POST', api + '/daily/checkpoint', b);
            r = await cp(point(g, 'cp-run-1', T1)); assert.equal(r.status, 400, 'faster than real time is refused');
            clock(T2 / 30 * 1000);
            r = await cp(point(g, 'cp-run-1', 0)); assert.equal(r.status, 200); assert.deepEqual([r.json.open, r.json.have], [true, 0]);
            const n1 = upto(g, T1).length; r = await cp(point(g, 'cp-run-1', T1)); assert.equal(r.json.have, n1);
            r = await cp(point(g, 'cp-run-1', T1)); assert.equal(r.status, 200); assert.equal(r.json.have, n1, 'sending the same point twice changes nothing');
            r = await cp(point(g, 'cp-run-1', T2, n1)); assert.equal(r.json.have, upto(g, T2).length, 'only the new actions are sent');
            r = await cp({ ...point(g, 'cp-run-1', T2), from: 5000, log: [] }); assert.equal(r.json.have, upto(g, T2).length, 'a gap tells the client where to continue');
            r = await cp({ runId: 'cp-run-1', tools: ['calm'], tick: T2, from: 0, log: [[3, 0, 0]] }); assert.equal(r.status, 409, 'history cannot be rewritten');
            r = await cp({ ...point(g, 'cp-run-1', T2), tools: ['tow'] }); assert.equal(r.status, 409);
            for (const bad of [{ log: 'x' }, { log: [[1, 90, 0]] }, { tick: -1 }, { tick: 1e9 }, { from: -1 }, { log: Array.from({ length: 1001 }, () => [5, 0, 0]) }]) assert.equal((await cp({ ...point(g, 'cp-run-1', T2), ...bad })).status, 400, JSON.stringify(bad).slice(0, 40));
            r = await cp(point(g, 'cp-other', T1)); assert.equal(r.status, 200); assert.equal(r.json.open, false);
            r = await p.call('GET', api + '/state'); assert.equal(r.json.daily.savedTicks, T2); assert.equal(r.json.daily.seed, null); assert.ok(!JSON.stringify(r.json.data).includes('"log"'), 'the log stays on the server');

            // กลับมาเริ่มใหม่ = ปิดรอบแรกด้วยคะแนนที่เก็บไว้ ไม่ใช่ 0 และไม่ได้เล่นใหม่
            const want = scoreAt(g, T2); assert.ok(want > 0);
            // ไม่มี log ของจุดเก็บหลุดไปกับคำตอบอื่น (M4)
            for (const url of ['/state', '/stats']) { r = await p.call('GET', api + url); assert.ok(r.json.data.daily.open, url); assert.deepEqual(Object.keys(r.json.data.daily.open).filter(k => k === 'cp' || k === 'seed'), [], url); }
            r = await p.call('POST', api + '/result', body(w.game, 'cp-side-1')); assert.equal(r.status, 200); assert.equal(r.json.data.daily.open.cp, undefined, '/result');
            const html = await (await fetch(BASE + '/solo/traffic', { headers: { cookie: p.cookie() } })).text(), boot = JSON.parse(html.match(/TRAFFIC_BOOT = (\{.*?\});/s)[1]); assert.equal(boot.data.daily.open.runId, 'cp-run-1'); assert.equal(boot.data.daily.open.cp, undefined, 'page');
            r = await p.call('POST', api + '/daily/start', { runId: 'cp-run-2' }); assert.equal(r.status, 409, 'asks first');
            r = await p.call('POST', api + '/daily/start', { runId: 'cp-run-2', drop: true }); assert.equal(r.json.ranked, false); assert.equal(r.json.daily.result.score, want); assert.equal(r.json.daily.result.cut, true); assert.ok(!r.json.daily.result.abandoned);
            assert.equal((await board(p)).score, want);
            r = await p.call('POST', api + '/result', { ...body(g, 'cp-run-1') }); assert.equal(r.json.data.daily.last.score, want, 'closed means closed'); assert.equal(r.json.data.plays, 2);
            r = await p.call('POST', api + '/daily/start', { runId: 'cp-run-1' }); assert.equal(r.json.ranked, false);
            assert.equal((await cp(point(g, 'cp-run-1', T2))).json.open, false);
        }
        {   // ส่งผลจบปกติ: ต้องต่อจากจุดเก็บ · แก้ประวัติหรือสั้นกว่า = ใช้จุดเก็บ
            for (const kind of ['full', 'rewritten', 'shorter']) {
                const p = await player(), g = await begin(p, 'cp-end-1'), T = 1200; clock(g.tick / 30 * 1000);
                assert.equal((await p.call('POST', api + '/daily/checkpoint', point(g, 'cp-end-1', T))).status, 200);
                const other = A.playRun({ mode: 'daily', seed: g.seed, tools: ['calm'] }, 'expert').game;
                clock(Math.max(g.tick, other.tick) / 30 * 1000);
                const send = kind === 'full' ? body(g, 'cp-end-1') : kind === 'rewritten' ? body(other, 'cp-end-1') : { ...body(g, 'cp-end-1'), log: upto(g, 600).concat([[600, C.ACTIONS.end, 0]]) };
                r = await p.call('POST', api + '/result', send); assert.equal(r.status, 200, kind + JSON.stringify(r.json));
                assert.equal(r.json.data.lastResult.ranked, true); assert.equal(r.json.data.daily.last.score, kind === 'full' ? C.result(g).score : scoreAt(g, T), kind); assert.equal(Boolean(r.json.data.daily.last.cut), kind !== 'full'); assert.ok(!(r.json.data.daily.open || {}).cp);
            }
        }
        {   // เริ่มแล้วไม่มีอะไรถึง server เลย: เริ่มใหม่ได้ (จำกัดครั้ง) · มีจุดเก็บแม้ tick 0 = เห็นเมืองแล้ว เริ่มใหม่ไม่ได้
            const p = await player(); await begin(p, 'cp-none-1'); clock(90000);
            r = await p.call('GET', api + '/state'); assert.equal(r.json.daily.savedTicks, null); assert.equal(r.json.daily.canRestart, true);
            r = await p.call('POST', api + '/daily/start', { runId: 'cp-none-1' }); assert.equal(r.json.ranked, true, 'same runId after 90 s'); assert.ok(r.json.daily.openAgeMs < 5000, 'the clock restarts with the run');
            for (const n of [2, 3]) assert.equal((await p.call('POST', api + '/daily/start', { runId: 'cp-none-' + n, drop: true })).json.ranked, true, 'restart ' + n);
            r = await p.call('POST', api + '/daily/start', { runId: 'cp-none-4', drop: true }); assert.equal(r.json.ranked, false, 'not forever'); assert.equal(r.json.daily.result.abandoned, true);
            const q = await player(), g = await begin(q, 'cp-zero-1'); assert.equal((await q.call('POST', api + '/daily/checkpoint', point(g, 'cp-zero-1', 0))).status, 200);
            r = await q.call('POST', api + '/daily/start', { runId: 'cp-zero-1' }); assert.equal(r.json.ranked, true, 'a late copy of the first request changes nothing'); assert.equal(r.json.daily.savedTicks, 0);
            r = await q.call('POST', api + '/daily/start', { runId: 'cp-zero-2', drop: true }); assert.equal(r.json.ranked, false); assert.equal(r.json.daily.result.score, 0); assert.equal(r.json.daily.result.empty, true);
        }
        {   // กดนับคะแนนเอง · ไม่กลับมาเลย ระบบนับให้หลังหมดเวลาส่ง
            const p = await player(), g = await begin(p, 'cp-close-1'), T = 1500; clock(T / 30 * 1000); await p.call('POST', api + '/daily/checkpoint', point(g, 'cp-close-1', T));
            r = await p.call('POST', api + '/daily/close', {}); assert.equal(r.status, 200); assert.equal(r.json.daily.result.score, scoreAt(g, T)); assert.equal(r.json.data.plays, 1);
            r = await p.call('POST', api + '/daily/close', {}); assert.equal(r.json.data.plays, 1, 'closing twice counts once');
            const q = await player(), h = await begin(q, 'cp-gone-1'); clock(T / 30 * 1000); await q.call('POST', api + '/daily/checkpoint', point(h, 'cp-gone-1', T));
            clock(79 * 60000); await board(q); await new Promise(x => setTimeout(x, 500)); assert.equal(await board(q), undefined, 'the player still has time to send the full run');
            if (Date.now() % 86400000 < 61200000 - 90 * 60000 || Date.now() % 86400000 > 61200000) { // ข้ามถ้าใกล้เที่ยงคืนไทย
                clock(81 * 60000); let e; for (let i = 0; i < 20 && !e; i++) { e = await board(q); await new Promise(x => setTimeout(x, 200)); }
                assert.equal(e.score, scoreAt(h, T), 'counted without the player coming back');
                r = await q.call('POST', api + '/result', body(h, 'cp-gone-1')); assert.equal(r.status, 200); assert.equal(r.json.data.daily.last.score, scoreAt(h, T)); assert.equal(r.json.data.recent.find(x => x.runId === 'cp-gone-1').cut, true);
            }
            const z = await player(); await z.call('POST', api + '/daily/start', { runId: 'cp-rate-1' }); let last; for (let i = 0; i < 25; i++) last = await z.call('POST', api + '/daily/checkpoint', { runId: 'cp-rate-1', tools: [], tick: 0, from: 0, log: [] });
            assert.equal(last.status, 429); clock(0);
        }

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
        assert.equal(ends.length, 3, 'a resent result is logged once (one per player)');
        assert.ok(!/\[solo\] failed to load/.test(out));
        console.log('traffic api: ok');
    } catch (error) { console.error(error, out.slice(-800)); process.exitCode = 1; }
    finally { child.kill('SIGTERM'); await Promise.race([new Promise(r => child.once('exit', r)), new Promise(r => setTimeout(r, 4000))]); if (child.exitCode === null) child.kill('SIGKILL'); }
})();

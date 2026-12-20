#!/usr/bin/env node
/** ศึกปากซอย — API จริงบนเซิร์ฟเวอร์ชั่วคราว: ส่งผล, ร้าน, หอคอย, รายวัน, /m, log หลังบ้าน */
const { DATA_DIR } = require('./isolateTestData');
const assert = require('assert/strict');
const fs = require('fs');
const path = require('path');
const { spawn } = require('child_process');
const { randomUUID } = require('crypto');
const C = require('../public/js/solo/soi-core');
const P = require('../public/js/solo/soi-progress');
const A = require('./soi-autoplayer');

const PORT = Number(process.env.SOI_TEST_PORT) || 8498;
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
const api = '/api/solo/soi';
const body = (game, runId) => C.exportRun(game, runId);
const down = on => { const f = path.join(DATA_DIR, 'test-db-down'); if (on) fs.writeFileSync(f, '1'); else fs.unlinkSync(f); };
const clock = ms => fs.writeFileSync(path.join(DATA_DIR, 'test-clock'), String(ms));
/** เล่นด้วยของที่บัญชีนี้มีจริง */
const run = (data, req, bot) => { const b = P.buildRun(data, req); assert.ok(!b.error, b.error); return A.play(b.run, bot || 'expert', req.seed); };
const win = (data, stageId, tag) => { for (let i = 1; i < 40; i++) { const r = run(data, { mode: 'campaign', stageId, seed: tag + i, deck: data.deck, dish: 'chilli', ability: 'airhorn' }); if (r.result.win) return r; } throw new Error('no win on ' + stageId); };

(async () => {
    const child = spawn(process.execPath, ['-r', path.join(__dirname, 'soiTestHooks.js'), path.join(__dirname, '..', 'app.js')], { cwd: path.join(__dirname, '..'), env: { ...process.env, PORT: String(PORT), MONGO_URL: '', MONGODB_URI: '', NODE_ENV: 'test', ALLOW_LEGACY_SOCKET_IDENTITY: '1' }, stdio: ['ignore', 'pipe', 'pipe'] });
    let out = ''; child.stdout.on('data', c => { out += c; }); child.stderr.on('data', c => { out += c; });
    try {
        const limit = Date.now() + 60000;
        while (!/HTTP ready on port|Server started on port/.test(out)) { if (Date.now() > limit || child.exitCode !== null) throw new Error('boot failed\n' + out.slice(-1500)); await new Promise(r => setTimeout(r, 100)); }
        const anon = client(), a = client(), boss = client();
        assert.equal((await anon.call('POST', api + '/buy', { kind: 'unit', id: 'goat' })).status, 403);
        await a.login(randomUUID()); await boss.login(admin);
        let r = await a.call('GET', api + '/state');
        assert.equal(r.status, 200); assert.equal(r.json.isAdmin, false); assert.equal(r.json.data.coins, 0); assert.equal(r.json.daily.seed, null, 'seed is not public before the ranked run starts');
        assert.equal(r.json.daily.deck.length, 6); assert.equal(r.json.missions.length, 3); assert.equal((await boss.call('GET', api + '/state')).json.isAdmin, true);

        // ส่งผล: server คิดเอง, ส่งซ้ำไม่นับเพิ่ม, ของปลอมโดนปฏิเสธถาวร
        const data0 = r.json.data, w = win(data0, '1-1', 'api');
        r = await a.call('POST', api + '/result', { ...body(w.game, 'api-run-0001'), score: 9e9, stars: 3, coins: 9e9 });
        assert.equal(r.status, 200, JSON.stringify(r.json)); assert.equal(r.json.data.lastResult.score, w.result.score); assert.equal(r.json.data.lastResult.stars, w.result.stars); assert.ok(r.json.summary.includes(`★ ${w.result.stars}/150`));
        const coins = r.json.data.coins; assert.ok(coins >= 75 && coins < 2000);
        r = await a.call('POST', api + '/result', body(w.game, 'api-run-0001')); assert.equal(r.status, 200); assert.equal(r.json.data.coins, coins); assert.equal(r.json.data.plays, 1);
        const bad = async (patch, why) => { const x = await a.call('POST', api + '/result', { ...body(w.game, 'api-bad-00' + why.length), ...patch }); assert.equal(x.status, 400, why + ' ' + JSON.stringify(x.json)); assert.ok(!x.json.retry, why); };
        await bad({}, 'same seed under a new runId');
        await bad({ seed: 'other', log: [[5, 0, 0], [6, 0, 0]] }, 'a move the battle refuses');
        await bad({ seed: 'other2', units: Object.fromEntries(data0.deck.map(u => [u, { lv: 10, evo: 2, branch: 'A' }])) }, 'claimed levels');
        await bad({ seed: 'other3', deck: ['elephant'] }, 'unit not owned');
        await bad({ seed: 'other4', stageId: '3-1' }, 'locked stage');
        await bad({ seed: 'other5', mode: 'hard' }, 'locked hard mode');
        await bad({ seed: 'other6', log: 'x' }, 'log is not a list'); await bad({ seed: 'other7', log: [[5, 96, 0]] }, 'debug code in the log');
        assert.ok((await a.call('POST', api + '/result', JSON.stringify({ log: 'x'.repeat(300000) }))).status >= 400);

        // ยิงผลเดียวกันสองครั้งพร้อมกัน นับครั้งเดียว
        let st = (await a.call('GET', api + '/state')).json.data;
        const w2 = body(win(st, '1-2', 'twice').game, 'api-run-0003');
        const both = await Promise.all([a.call('POST', api + '/result', w2), a.call('POST', api + '/result', w2)]);
        assert.ok(both.some(x => x.status === 200), JSON.stringify(both)); both.forEach(x => assert.ok(x.status === 200 || (x.status === 429 && x.json.retry === true)));
        r = await a.call('GET', api + '/stats'); assert.equal(r.json.data.plays, 2, 'concurrent duplicates count once');

        // ร้าน: แย่งซื้อพร้อมกันจ่ายครั้งเดียว
        st = (await a.call('GET', api + '/state')).json.data; const unit = st.deck[0], have = st.coins;
        const buys = await Promise.all([1, 2, 3].map(() => a.call('POST', api + '/buy', { kind: 'level', id: unit, level: 2 })));
        assert.equal(buys.filter(x => x.status === 200).length, 1, 'one of three identical purchases goes through');
        const price = buys.find(x => x.status === 200).json.price; st = (await a.call('GET', api + '/state')).json.data; assert.equal(st.coins, have - price); assert.equal(st.units[unit].lv, 2);
        for (const b of [{ kind: 'unit', id: 'elephant' }, { kind: 'unit', id: '__proto__' }, { kind: 'part', id: 'wheel', level: 5 }, { kind: 'coins', id: 'x' }, {}]) assert.equal((await a.call('POST', api + '/buy', b)).status, 400, JSON.stringify(b));
        assert.equal((await a.call('POST', api + '/buy', 'kind=unit', 'application/x-www-form-urlencoded')).status, 415);
        assert.equal((await a.call('POST', api + '/equip', { deck: ['elephant'] })).status, 400); assert.equal((await a.call('POST', api + '/equip', { dish2: 'durian' })).status, 400, 'a locked second dish'); await bad({ seed: 'other8', log: [[0, 8, 0]] }, 'a skill with an empty bar'); assert.equal((await a.call('POST', api + '/equip', { deck: st.deck.slice().reverse() })).status, 200);

        // หอคอย: seed จาก server, ต้องเริ่มก่อน, ต้องใช้เวลาจริง
        const tower = (seed, runId) => body(run(st, { mode: 'tower', seed, deck: st.deck, dish: 'chilli', ability: 'airhorn' }, 'cheapUp').game, runId);
        assert.equal((await a.call('POST', api + '/result', tower('tower-0000000000000000', 'api-tower-1'))).status, 400, 'own tower seed');
        r = await a.call('POST', api + '/tower/start', { runId: 'api-tower-1' }); assert.equal(r.status, 200, JSON.stringify(r.json)); const tb = tower(r.json.seed, 'api-tower-1');
        assert.equal((await a.call('POST', api + '/tower/start', { runId: 'api-tower-1' })).json.seed, r.json.seed, 'lost reply can be retried');
        r = await a.call('POST', api + '/result', tb); assert.equal(r.status, 400); assert.match(r.json.error, /เร็วเกิน/);
        clock(30 * 60000); r = await a.call('POST', api + '/result', tb); assert.equal(r.status, 200, JSON.stringify(r.json)); assert.equal(r.json.data.tower.plays, 1);
        r = await a.call('GET', api + '/leaderboard'); assert.equal(r.json.entries[0].score, r.json.entries.length && (await a.call('GET', api + '/state')).json.data.tower.best);
        clock(0);

        // รายวัน
        const dailyRun = (seed, runId) => { const S = require('../public/js/solo/soi-stages'); return body(A.play(Object.assign({ mode: 'daily', seed }, S.dailySetup(seed, C.hashString(seed))), 'idle', seed).game, runId); };
        r = await a.call('POST', api + '/daily/start', { runId: 'api-daily-1' }); assert.equal(r.json.ranked, true); const seed = r.json.seed; assert.ok(seed);
        assert.equal((await a.call('POST', api + '/daily/start', { runId: 'api-daily-1' })).json.ranked, true, 'lost reply can be retried');
        assert.equal((await a.call('GET', api + '/state')).json.daily.seed, null);
        r = await a.call('POST', api + '/result', dailyRun(seed, 'api-daily-1')); assert.equal(r.status, 400); assert.match(r.json.error, /เร็วเกิน/);
        r = await a.call('POST', api + '/result', dailyRun(seed, 'api-daily-2')); assert.equal(r.status, 400, 'no practice while the ranked run is open'); assert.ok(!r.json.retry);
        // อีกเครื่องกดเริ่ม: ถามก่อน · ยืนยันแล้วปิดด้วยคะแนนที่เก็บไว้ · ซ้อมต่อได้
        const dr = dailyRun(seed, 'api-daily-1'), { log, ...kit } = dr; clock(60000); r = await a.call('POST', api + '/checkpoint', { ...kit, tick: 600, from: 0, log: log.filter(e => e[0] < 600) }); assert.equal(r.status, 200, JSON.stringify(r.json)); assert.equal(r.json.open, true);
        r = await a.call('POST', api + '/daily/start', { runId: 'api-daily-2' }); assert.equal(r.status, 409); assert.equal(r.json.confirm, true); assert.equal(r.json.daily.savedTicks, 600);
        for (const url of ['/solo/soi', api + '/state', api + '/stats']) { const x = JSON.stringify((await a.call('GET', url)).json || ''); assert.ok(!x.includes('"cp"') && !x.includes(seed), url + ' keeps the saved run private'); }
        r = await a.call('POST', api + '/daily/start', { runId: 'api-daily-2', practice: true, drop: true }); assert.equal(r.json.ranked, false); assert.equal(r.json.daily.result.cut, true); const kept = r.json.daily.result.score;
        assert.equal((await a.call('POST', api + '/daily/start', { runId: 'api-daily-1' })).json.ranked, false); clock(10 * 60000);
        r = await a.call('POST', api + '/result', dailyRun(seed, 'api-daily-2')); assert.equal(r.status, 200, JSON.stringify(r.json)); assert.equal(r.json.data.lastResult.ranked, false); assert.equal(r.json.data.daily.last.score, kept);
        r = await a.call('GET', api + '/daily/leaderboard'); assert.deepEqual(r.json.entries.map(e => e.score), [kept]);
        // ข้ามวัน: ได้ seed ใหม่และเริ่มรอบจัดอันดับใหม่ได้
        clock(24 * 3600000); r = await a.call('POST', api + '/daily/start', { runId: 'api-daily-3' }); assert.equal(r.json.ranked, true); assert.notEqual(r.json.seed, seed); clock(0);

        // ฐานข้อมูลล่มชั่วคราว: ให้ส่งใหม่ ไม่ใช่ปฏิเสธถาวร
        const hit = client(); await hit.login(randomUUID()); const hs = (await hit.call('GET', api + '/state')).json.data; await hit.call('POST', api + '/equip', { deck: hs.deck });
        const hw = body(win(hs, '1-1', 'db').game, 'api-dbdown-1');
        down(true);
        for (const [url, b] of [['/result', hw], ['/daily/start', { runId: 'api-dbdown-2' }], ['/tower/start', { runId: 'api-dbdown-3' }], ['/buy', { kind: 'unit', id: 'goat' }]]) {
            r = await hit.call('POST', api + url, b);
            assert.equal(r.status, 503, url + ' while the player store is down: ' + JSON.stringify(r.json)); assert.equal(r.json.retry, true); assert.match(r.json.error, /^[ก-๙ ]+$/);
        }
        down(false);
        r = await hit.call('POST', api + '/result', hw); assert.equal(r.status, 200); assert.equal(r.json.data.plays, 1, 'the same run is accepted after recovery');

        // เริ่มแล้วไม่มีอะไรถึง server = เริ่มใหม่ได้ไม่เกิน 4 ครั้ง · ส่งผลได้ถึงเส้นตายเดียว (76 นาที)
        for (const [times, ok] of [[4, true], [5, false]]) {
            const p = client(); await p.login(randomUUID());
            for (let i = 1; i <= times; i++) { clock(i * 75000); r = await p.call('POST', api + '/daily/start', { runId: 'api-slow-1' }); } assert.equal(r.json.ranked, ok, `start number ${times}`); clock(0);
        }
        for (const [minutes, ranked] of [[74, true], [78, false]]) {
            const p = client(); await p.login(randomUUID()); clock(0);
            r = await p.call('POST', api + '/daily/start', { runId: 'api-late-1' }); const late = dailyRun(r.json.seed, 'api-late-1');
            clock(minutes * 60000); r = await p.call('POST', api + '/result', late);
            assert.equal(r.status, 200, JSON.stringify(r.json)); assert.equal(r.json.data.lastResult.ranked, ranked, `ranked score sent after ${minutes} min`);
            if (!ranked) assert.equal(r.json.data.daily.last.late, true);
        }
        clock(0);

        // /m
        assert.equal((await a.call('POST', api + '/debug', { action: 'unlock' })).status, 403, '/m is for site admins'); assert.equal((await anon.call('POST', api + '/debug', { action: 'unlock' })).status, 403);
        r = await boss.call('POST', api + '/debug', { action: 'unlock', detail: 'all' }); assert.equal(r.status, 200); assert.equal(r.json.data.debugUnlock, true);
        assert.equal((await boss.call('POST', api + '/debug', { action: 'nope' })).status, 400); assert.equal((await boss.call('POST', api + '/debug', { action: 'charge' })).status, 200);
        const bd = r.json.data, g = C.createGame(P.buildRun(bd, { mode: 'campaign', stageId: '1-1', seed: 'admin', deck: bd.deck, dish: 'chilli', ability: 'airhorn' }).run); C.step(g); assert.ok(C.act(g, 'dbgWin', 0)); while (!g.over) C.step(g);
        r = await boss.call('POST', api + '/result', body(g, 'api-admin-1')); assert.equal(r.status, 400); assert.equal((await boss.call('GET', api + '/stats')).json.data.plays, 0);

        await new Promise(x => setTimeout(x, 1500));
        child.kill('SIGTERM'); await new Promise(x => child.exitCode !== null ? x() : child.once('exit', x));
        const store = require('../managers/serverLogManager'); await store.init({ useDatabase: false });
        for (const view of ['admin', 'important']) {
            const q = await store.query({ view }), row = (q.logs || q.entries || q.items || []).find(x => x.meta && x.meta.event === 'solo_soi_admin_debug');
            assert.ok(row, '/m must show in the ' + view + ' view'); assert.equal(row.category, 'admin'); assert.equal(row.meta.playerId, admin);
        }
        const ends = ((await store.query({ view: 'game', limit: 200 })).logs || []).filter(x => x.meta && x.meta.event === 'game_end' && x.gameMode === 'solo_soi' && x.meta.stageId === '1-1');
        assert.equal(ends.length, 2, 'a resent result is logged once (one per player)');
        assert.ok(!/\[solo\] failed to load/.test(out));
        console.log('soi api: ok');
    } catch (error) { console.error(error, out.slice(-800)); process.exitCode = 1; }
    finally { child.kill('SIGTERM'); await Promise.race([new Promise(r => child.once('exit', r)), new Promise(r => setTimeout(r, 4000))]); if (child.exitCode === null) child.kill('SIGKILL'); }
})();

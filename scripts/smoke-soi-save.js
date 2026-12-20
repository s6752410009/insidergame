#!/usr/bin/env node
/**
 * ศึกปากซอย — รอบที่เล่นแล้วต้องไม่หาย: จุดเก็บรายวัน/หอคอย, เครื่องเกมเปลี่ยนรุ่น, หอคอยหลายเครื่อง, กันนับซ้ำ
 * เรียก route ตรงๆ ไม่เปิดเซิร์ฟเวอร์ · รันครบทุกข้อแล้วค่อยสรุป · เลือกข้อ: node scripts/smoke-soi-save.js I2
 */
require('./isolateTestData');
const assert = require('assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const ARCHIVE = fs.mkdtempSync(path.join(os.tmpdir(), 'soi-engines-'));
process.env.SOI_ENGINE_ARCHIVE = ARCHIVE;
process.on('exit', () => fs.rmSync(ARCHIVE, { recursive: true, force: true }));

const C = require('../public/js/solo/soi-core');
const S = require('../public/js/solo/soi-stages');
const D = require('../public/js/solo/soi-defs');
const P = require('../public/js/solo/soi-progress');
const A = require('./soi-autoplayer');
const RealDate = Date, SEC = 1000, MIN = 60 * SEC, HOUR = 60 * MIN, DAY = 24 * HOUR, NOON = '2026-12-19T05:00:00Z', SVC = require.resolve('../games/solo/soi');
const tests = [], test = (name, fn) => tests.push([name, fn]);

/** บริการหนึ่งชุด · boot() ซ้ำ = server เริ่มใหม่ (ข้อมูลเดิม) · at(ms) = เวลาปัจจุบัน */
function service(start) {
    const rows = new Map(), logs = [], s = { rows, logs }; let off = 0, api, routes;
    global.Date = class extends RealDate { constructor(...a) { if (a.length) super(...a); else super(RealDate.now() + off); } static now() { return RealDate.now() + off; } };
    s.at = ms => { off = ms - RealDate.now(); }; s.pass = ms => { off += ms; };
    const store = { getData: id => (rows.has(id) ? rows.get(id).data : null), setData: (id, g, d) => { rows.set(id, { playerId: id, data: JSON.parse(JSON.stringify(d)) }); }, listGame: () => [...rows.values()] };
    s.boot = () => {
        delete require.cache[SVC]; delete require.cache[require.resolve('../games/solo/lib/soiEngines')]; api = require(SVC); routes = {};
        api.registerRoutes({ use() {}, get: (p, h) => { routes['GET ' + p] = h; }, post: (p, h) => { routes['POST ' + p] = h; } }, { getPlayerId: r => r.pid, soloStats: store, rateLimit: () => true, ensurePersistedPlayer: async () => {}, log: (p, m, t, x) => logs.push(x), adminLog() {}, isSiteAdmin: () => false, leaderboard: f => [...rows.values()].map(r => ({ id: r.playerId, ...f(r.data) })).filter(x => x.score !== undefined) });
    };
    s.call = (m, p, pid, body) => new Promise((ok, no) => { const h = routes[m + ' ' + p]; if (!h) { no(new Error('no route ' + p)); return; } const res = { code: 200, set() {}, status(c) { this.code = c; return this; }, json(j) { ok(Object.assign(JSON.parse(JSON.stringify(j)), { code: this.code })); } }; Promise.resolve(h({ pid, body, is: () => true }, res)).catch(no); });
    s.send = async (pid, body) => { const now = new Date(), b = JSON.parse(JSON.stringify(body)), verified = await api.verifyResult(store.getData(pid), b, { playerId: pid, now }), d = api.recordResult(store.getData(pid), b, { playerId: pid, now, verified }); store.setData(pid, 'soi', d); return d; };
    s.data = id => rows.get(id).data; s.set = (id, d) => store.setData(id, 'soi', P.normalize(d)); s.api = () => api;
    s.close = () => { global.Date = RealDate; };
    s.boot(); s.at(start); return s;
}
const svc = (name, start, fn) => test(name, async () => { const s = service(new RealDate(start).getTime()); s.t0 = new RealDate(start).getTime(); try { await fn(s); } finally { s.close(); } });
const rest = (ms = 20) => new Promise(r => setTimeout(r, ms));
const until = async (fn, what) => { for (let i = 0; i < 400; i++) { if (fn()) return; await rest(); } throw new Error('never happened: ' + what); };

// ---------- รอบตัวอย่าง ----------
const played = new Map();
const play = (cfg, bot, seed, E) => { const key = JSON.stringify([cfg, bot, seed, E && E.ver]); if (!played.has(key)) played.set(key, E ? E.play(cfg, bot, seed) : A.play(cfg, bot, cfg.seed || seed).game); return played.get(key); };
const dailyCfg = seed => Object.assign({ mode: 'daily', seed }, S.dailySetup(seed, C.hashString(seed)));
const TEAM = A.ranked('tower', 'tower-x', 0), towerCfg = seed => Object.assign({}, TEAM, { seed });
const now = s => new Date().getTime() - s.t0;
async function daily(s, pid, runId, bot = 'expert', E) { const x = await s.call('POST', '/daily/start', pid, { runId, ...(E ? { engine: E.ver } : {}) }); assert.equal(x.ranked, true, JSON.stringify(x)); return play(dailyCfg(x.seed), bot, 'd', E); }
async function tower(s, pid, runId, bot = 'cheapUp') { const x = await s.call('POST', '/tower/start', pid, { runId }); assert.equal(x.code, 200, JSON.stringify(x)); return play(towerCfg(x.seed), bot, 't'); }
const full = (g, runId, ver) => ({ ...C.exportRun(g, runId), ...(ver ? { ver } : {}) });
const openOf = (s, pid, runId) => { const d = s.data(pid), o = d.daily.open; return o && o.runId === runId ? o : (d.tower.opens || []).find(x => x.runId === runId); };
/** ส่งจุดเก็บที่ tick นี้ (เวลา server เดินตามที่เล่น x1) แล้วรอจนตรวจเสร็จ */
async function point(s, pid, g, runId, tick, from = 0) {
    const log = g.log.filter(e => e[0] < tick), { log: _, ...kit } = C.exportRun(g, runId); s.at(Math.max(new Date().getTime(), s.t0 + tick / 20 * SEC + SEC));
    const r = await s.call('POST', '/checkpoint', pid, { ...kit, tick, from, log: log.slice(from) }); assert.equal(r.code, 200, JSON.stringify(r));
    await until(() => { const o = openOf(s, pid, runId); return !o || !o.cp || (o.cp.ok && o.cp.ok.tick >= o.cp.tick); }, 'point checked'); return r;
}
/** จบรอบนี้ที่ tick นี้ด้วยปุ่ม "จบและเก็บคะแนน" */
function endAt(g, tick) { const run = { ...C.exportRun(g, 'x'), log: g.log.filter(e => e[0] < tick).concat([[tick, 6, 0]]) }, r = C.createReplay(run); while (!r.run(5000)); assert.equal(r.error, null); return { run, result: C.result(r.game), game: r.game }; }

// ---------- เครื่องเกมรุ่นก่อน: ไฟล์จริงที่แก้เลือดผีตัวเล็ก ----------
function oldEngine(hp, dir = ARCHIVE) {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'soi-old-')), from = path.join(__dirname, '..', 'public', 'js', 'solo');
    ['defs', 'stages', 'core', 'progress'].forEach(n => { let t = fs.readFileSync(path.join(from, `soi-${n}.js`), 'utf8'); if (n === 'defs') { const was = t; t = t.replace(/(foe\('shade'[^\n]*?\bhp: )(\d+)/, (m, a) => a + hp); assert.notEqual(t, was, 'the test changed the engine'); } fs.writeFileSync(path.join(tmp, `soi-${n}.js`), t); });
    const ver = require('../games/solo/lib/soiEngines').versionOf(tmp), to = path.join(dir, ver); fs.rmSync(to, { recursive: true, force: true }); fs.cpSync(tmp, to, { recursive: true }); fs.rmSync(tmp, { recursive: true, force: true });
    const core = require(path.join(to, 'soi-core.js')), stages = require(path.join(to, 'soi-stages.js'));
    return { ver, C: core, S: stages, dir: to, remove: () => fs.rmSync(to, { recursive: true, force: true }), play: (cfg, bot, seed) => { const g = core.createGame(Object.assign({}, cfg, { seed: cfg.seed || seed })), b = A.PROFILES[bot](String(cfg.seed || seed)); while (!g.over) { b.tick(g); core.step(g); } return g; } };
}
const breaks = g => { const r = C.createReplay(JSON.parse(JSON.stringify(C.exportRun(g, 'x')))); while (!r.run(5000)); return Boolean(r.error); };
/** ชนะด่านนี้บนเครื่องรุ่น E ด้วยรอบที่เล่นซ้ำบนเครื่องปัจจุบันไม่ผ่าน */
function oldWin(E, data, stageId, tag) { for (let i = 0; i < 60; i++) { const b = P.buildRun(data, { mode: 'campaign', stageId, seed: tag + i, deck: data.deck, dish: 'chilli', ability: 'airhorn' }); assert.ok(!b.error, b.error); const g = E.play(b.run, 'expert', tag + i); if (g.over === 'win' && breaks(g)) return g; } throw new Error('no win that breaks on the new engine'); }
const win = (data, stageId, tag) => { for (let i = 0; i < 40; i++) { const b = P.buildRun(data, { mode: 'campaign', stageId, seed: tag + i, deck: data.deck, dish: 'chilli', ability: 'airhorn' }), g = A.play(b.run, 'expert', tag + i).game; if (g.over === 'win') return g; } throw new Error('no win'); };

// ---------- I1: จุดเก็บ ----------
test('I1: the score "as if it ended now" equals really ending there', () => {
    for (const cfg of [dailyCfg('daily-2026-12-19-abcdef0123'), towerCfg('tower-quit')]) {
        const g = C.createGame(cfg), bot = A.PROFILES.expert('q'); let seen = 0;
        while (!g.over && g.tick < 9000) { if (g.tick % 701 === 0) { const was = C.snapshot(g), q = C.quitResult(g); assert.equal(C.snapshot(g), was, 'asking changes nothing'); assert.deepEqual(JSON.parse(JSON.stringify(q)), JSON.parse(JSON.stringify(endAt(g, g.tick).result))); seen++; } bot.tick(g); C.step(g); }
        assert.ok(seen > 3);
    }
});
svc('I1: a start on another device asks first and the first run still ranks', NOON, async s => {
    const g = await daily(s, 'p', 'run-phone-1'); await point(s, 'p', g, 'run-phone-1', 600);
    const r = await s.call('POST', '/daily/start', 'p', { runId: 'run-laptop' }); assert.equal(r.code, 409); assert.equal(r.confirm, true); assert.equal(r.daily.savedTicks, 600); assert.equal(s.data('p').daily.last, null);
    s.at(s.t0 + g.tick / 20 * SEC + SEC); const d = await s.send('p', full(g, 'run-phone-1')); assert.equal(d.daily.last.score, C.result(g).score); assert.equal(d.lastResult.ranked, true);
});
svc('I1: a lost phone keeps the points, on request and after the deadline', NOON, async s => {
    const g = await daily(s, 'p', 'run-lost-1'); await s.call('POST', '/daily/start', 'q', { runId: 'run-lost-2' }); await point(s, 'p', g, 'run-lost-1', 1600); await point(s, 'q', g, 'run-lost-2', 1600);
    const want = endAt(g, 1600).result.score; assert.ok(want > 0);
    const r = await s.call('POST', '/close', 'p', { runId: 'run-lost-1' }); assert.equal(r.daily.result.score, want); assert.equal(r.daily.result.cut, true);
    const st = await s.call('GET', '/state', 'q'); s.pass(st.daily.closesInMs - 5 * SEC); await s.call('GET', '/daily/leaderboard', 'z'); await rest(100); assert.equal(s.data('q').daily.last, null, 'not before the deadline');
    s.pass(10 * SEC); await s.call('GET', '/daily/leaderboard', 'z'); await until(() => s.data('q').daily.last, 'closed after the deadline'); assert.equal(s.data('q').daily.last.score, want);
});
svc('I1: a second tab cannot rewind the ranked run', NOON, async s => {
    const g = await daily(s, 'p', 'run-rewind1'); await point(s, 'p', g, 'run-rewind1', 100); await point(s, 'p', g, 'run-rewind1', 2400);
    const other = endAt(g, 120).run; s.pass(20 * MIN); const d = await s.send('p', { ...other, runId: 'run-rewind1' });
    assert.equal(d.daily.last.score, endAt(g, 2400).result.score); assert.equal(d.daily.last.cut, true);
    const forged = JSON.parse(JSON.stringify(await s.call('POST', '/checkpoint', 'p', { runId: 'run-rewind1', mode: 'daily', tick: 5, from: 0, log: [] }))); assert.equal(forged.open, false);
});
svc('I1: points only grow, in time, and never from the future', NOON, async s => {
    const g = await daily(s, 'p', 'run-grow-1'), cp = (tick, log, from = 0) => s.call('POST', '/checkpoint', 'p', { runId: 'run-grow-1', mode: 'daily', tick, from, log });
    assert.equal((await cp(9000, g.log.filter(e => e[0] < 9000))).code, 400, 'faster than x8'); await point(s, 'p', g, 'run-grow-1', 900);
    const have = g.log.filter(e => e[0] < 900).length; assert.equal((await cp(1000, [], have + 5)).have, have, 'a gap is answered with what we have');
    s.pass(5 * MIN); assert.equal((await cp(1000, [[3, 3, 1]])).code, 409, 'another history'); assert.equal((await cp(1000, [[950, 97, 0]], have)).code, 400, '/m codes'); assert.equal((await cp(1000, 'x')).code, 400);
});
svc('I1: a used runId cannot open another day', '2026-12-19T16:30:00Z', async s => {
    const g = await daily(s, 'p', 'run-used-1'); await point(s, 'p', g, 'run-used-1', 900); s.pass(HOUR);
    const r = await s.call('POST', '/daily/start', 'p', { runId: 'run-used-1' }); assert.equal(r.code, 409); assert.equal(r.used, true);
});
svc('I1: a server restart in the middle changes nothing and memory is released', NOON, async s => {
    const g = await daily(s, 'p', 'run-boot-1'); await point(s, 'p', g, 'run-boot-1', 700); assert.equal(s.api()._internal.lives.size, 1); s.boot(); await point(s, 'p', g, 'run-boot-1', 2100);
    assert.equal(openOf(s, 'p', 'run-boot-1').cp.ok.result.score, endAt(g, 2100).result.score); s.at(s.t0 + g.tick / 20 * SEC + SEC);
    assert.equal((await s.send('p', full(g, 'run-boot-1'))).daily.last.score, C.result(g).score); assert.equal(s.api()._internal.lives.size, 0); assert.equal(s.data('p').daily.open.cp, undefined);
});
svc('I1: the browser never gets saved logs or seeds', NOON, async s => {
    const g = await daily(s, 'p', 'run-hide-1'); await tower(s, 'p', 'run-hide-t'); await point(s, 'p', g, 'run-hide-1', 700); const st = await s.call('GET', '/state', 'p');
    assert.equal(st.data.daily.open.cp, undefined); assert.equal(st.data.daily.open.seed, undefined); assert.ok(!JSON.stringify(st.data.tower).includes('tower-')); assert.equal(st.daily.seed, null);
});
svc('I1: practice never opens a ranked run', NOON, async s => {
    const r = await s.call('POST', '/daily/start', 'p', { runId: 'run-prac-1', practice: true }); assert.equal(r.code, 409); assert.equal(r.newDay, true);
    const g = await daily(s, 'p', 'run-prac-2'); await point(s, 'p', g, 'run-prac-2', 1600); assert.equal((await s.call('POST', '/daily/start', 'p', { runId: 'run-prac-3', practice: true })).confirm, true);
    const ok = await s.call('POST', '/daily/start', 'p', { runId: 'run-prac-4', practice: true, drop: true }); assert.equal(ok.ranked, false); assert.ok(ok.seed); assert.equal(s.data('p').daily.last.score, endAt(g, 1600).result.score);
});

// ---------- I2: เครื่องเกมเปลี่ยนรุ่น ----------
svc('I2: wins waiting from the engine before this one still count, in order', NOON, async s => {
    const E = oldEngine(97); s.boot(); s.set('p', null); const w1 = oldWin(E, s.data('p'), '1-1', 'q'); const d1 = await s.send('p', full(w1, 'run-old-w1', E.ver));
    assert.equal(d1.stages['1-1'].wins, 1); assert.equal(d1.lastResult.score, E.C.result(w1).score, 'judged by the engine it was played on');
    const w2 = oldWin(E, s.data('p'), '1-2', 'r'); assert.equal((await s.send('p', full(w2, 'run-old-w2', E.ver))).stages['1-2'].wins, 1);
});
svc('I2: an engine we no longer have gets its own message, and passes if it still replays', NOON, async s => {
    const E = oldEngine(97); E.remove(); s.boot(); s.set('p', null); const w = oldWin(E, s.data('p'), '1-1', 'q');
    await assert.rejects(s.send('p', full(w, 'run-gone-1', E.ver)), /อัปเดต/); const same = win(s.data('p'), '1-1', 'same'); assert.equal((await s.send('p', full(same, 'run-gone-2', 'abcdef012345'))).stages['1-1'].wins, 1);
});
svc('I2: a page from before the deploy must reload before a ranked or tower start', NOON, async s => {
    const E = oldEngine(97); s.boot(); for (const p of ['/daily/start', '/tower/start']) { const r = await s.call('POST', p, 'p', { runId: 'run-stale-1', engine: E.ver }); assert.equal(r.code, 409); assert.equal(r.reload, true); }
    const st = await s.call('GET', '/state', 'p'); assert.equal(st.daily.started, false); assert.ok(st.engine && st.engine !== E.ver); assert.deepEqual(st.engines, [E.ver]);
});
/** เริ่มบนรุ่นเก่า แล้ว server เปลี่ยนเป็นรุ่นปัจจุบัน */
function startedOn(s, pid, runId, ver) { const d = s.data(pid), o = d.daily.open && d.daily.open.runId === runId ? d.daily.open : d.tower.opens.find(x => x.runId === runId); o.engine = ver; s.set(pid, d); }
svc('I2: a ranked run started on the old engine ends on the old engine', NOON, async s => {
    const E = oldEngine(140); s.boot(); const x = await s.call('POST', '/daily/start', 'p', { runId: 'run-mid-1' }); startedOn(s, 'p', 'run-mid-1', E.ver); const g = E.play(dailyCfg(x.seed), 'expert', 'd'); assert.ok(breaks(g));
    await point(s, 'p', g, 'run-mid-1', 900); s.at(s.t0 + g.tick / 20 * SEC + SEC); const d = await s.send('p', full(g, 'run-mid-1', E.ver)); assert.equal(d.daily.last.score, E.C.result(g).score); assert.ok(!d.daily.last.cut);
});
for (const mode of ['daily', 'tower']) svc(`I2: ${mode}: verified progress counts when the old engine is gone`, NOON, async s => {
    const E = oldEngine(140); s.boot(); const x = await s.call('POST', `/${mode}/start`, 'p', { runId: 'run-lostengine' }); startedOn(s, 'p', 'run-lostengine', E.ver);
    const g = E.play(mode === 'daily' ? dailyCfg(x.seed) : towerCfg(x.seed), 'expert', 'd'); let at = 2600; await point(s, 'p', g, 'run-lostengine', at); const want = E.C.quitResult(endOn(E, g, at)).score; assert.ok(want > 0);
    E.remove(); s.boot(); s.at(s.t0 + g.tick / 20 * SEC + SEC); const d = await s.send('p', full(g, 'run-lostengine', E.ver)); assert.equal(d.lastResult.score, want); assert.equal(d.recent[d.recent.length - 1].cut, true);
    assert.equal(mode === 'daily' ? d.daily.last.score : d.tower.best, want);
});
function endOn(E, g, tick) { const r = E.C.createReplay({ ...E.C.exportRun(g, 'x'), log: g.log.filter(e => e[0] < tick) }); r.until = tick; while (!r.run(5000)); return r.game; }
test('I2: kept engines are intact and the released one is kept', () => {
    const E = require('../games/solo/lib/soiEngines'), dir = path.join(__dirname, '..', 'public', 'js', 'solo', 'soi-engines'), kept = fs.existsSync(dir) ? fs.readdirSync(dir).filter(n => fs.statSync(path.join(dir, n)).isDirectory()) : [];
    kept.forEach(v => assert.equal(E.versionOf(path.join(dir, v)), v, 'a kept engine was edited')); const was = process.env.SOLO_PREVIEW; assert.ok(!was || !was.includes('soi'), 'run without SOLO_PREVIEW');
    if (require('../games/solo').getSoloGame('soi')) assert.ok(kept.includes(E.current.ver), 'soi is open to players: run `npm run soi:keep-engine` and commit, so the next balance change can still check runs played on this engine');
});

test('N2: keep-engine deletes nothing unless it knows what origin/main has released', () => {
    const { execFileSync, spawnSync } = require('child_process'), root = path.join(__dirname, '..'), top = fs.mkdtempSync(path.join(os.tmpdir(), 'soi-keep-')), env = { ...process.env, GIT_CONFIG_GLOBAL: '/dev/null', GIT_CONFIG_NOSYSTEM: '1' };
    try {
        const git = (cwd, ...a) => execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@t.test', ...a], { cwd, env, stdio: ['ignore', 'pipe', 'pipe'] }).toString();
        const HOME = 'public/js/solo', DIR = HOME + '/soi-engines', FILES = ['defs', 'stages', 'core', 'progress'].map(n => `${HOME}/soi-${n}.js`), origin = path.join(top, 'origin.git'), mine = path.join(top, 'mine'), other = path.join(top, 'other');
        fs.mkdirSync(mine); git(top, 'init', '-q', '--bare', '-b', 'main', origin); git(mine, 'init', '-q', '-b', 'main');
        for (const f of ['scripts/keep-soi-engine.js', 'games/solo/lib/soiEngines.js', ...FILES]) { fs.mkdirSync(path.dirname(path.join(mine, f)), { recursive: true }); fs.copyFileSync(path.join(root, f), path.join(mine, f)); }
        const keep = dir => spawnSync(process.execPath, ['scripts/keep-soi-engine.js'], { cwd: dir, env, encoding: 'utf8' }), commit = dir => { git(dir, 'add', '-A'); git(dir, 'commit', '-qm', 'x'); }, list = dir => JSON.parse(fs.readFileSync(path.join(dir, DIR, 'versions.json'), 'utf8'));
        const tune = (dir, n) => fs.appendFileSync(path.join(dir, FILES[0]), `\n// ${n}\n`), folders = dir => fs.readdirSync(path.join(dir, DIR)).sort();
        const refuses = (dir, why) => { const was = folders(dir), r = keep(dir); assert.notEqual(r.status, 0, why + ' must stop: ' + r.stdout); assert.match(r.stderr, /origin\/main/, why); assert.deepEqual(folders(dir), was, why + ' must change nothing'); };
        fs.mkdirSync(path.join(mine, DIR, '0123456789ab'), { recursive: true }); refuses(mine, 'no origin'); fs.rmSync(path.join(mine, DIR), { recursive: true });
        git(mine, 'remote', 'add', 'origin', origin); commit(mine); git(mine, 'push', '-q', 'origin', 'main'); git(mine, 'update-ref', '-d', 'refs/remotes/origin/main');
        let r = keep(mine); assert.equal(r.status, 0, 'the first release has no list yet: ' + r.stderr); const [v1] = list(mine); commit(mine); git(mine, 'push', '-q', 'origin', 'main');
        git(top, 'clone', '-q', origin, other); tune(other, 2); r = keep(other); assert.equal(r.status, 0, r.stderr); const v2 = list(other)[1]; assert.deepEqual(list(other), [v1, v2]); commit(other); git(other, 'push', '-q', 'origin', 'main');
        tune(mine, 3); refuses(mine, 'a release this branch does not have'); // origin/main ในเครื่องยังเก่า: ต้องรู้เองว่ามีรุ่นใหม่กว่า
        fs.rmSync(path.join(mine, DIR, v1), { recursive: true }); git(mine, 'checkout', '-q', '--', DIR); git(mine, 'checkout', '-q', 'origin/main', '--', DIR); r = keep(mine); assert.equal(r.status, 0, r.stderr); assert.deepEqual(list(mine).slice(0, 2), [v1, v2]); assert.equal(list(mine).length, 3); assert.deepEqual(folders(mine), [...list(mine), 'versions.json'].sort());
        git(mine, 'remote', 'set-url', 'origin', path.join(top, 'gone.git')); refuses(mine, 'origin cannot be reached');
        git(mine, 'remote', 'set-url', 'origin', origin); fs.writeFileSync(path.join(other, DIR, 'versions.json'), 'oops'); commit(other); git(other, 'push', '-q', 'origin', 'main'); refuses(mine, 'an unreadable list');
    } finally { fs.rmSync(top, { recursive: true, force: true }); }
});

// ---------- I3: หอคอย ----------
svc('I3: a tower run finished days later, after starts elsewhere, still counts', NOON, async s => {
    const g = await tower(s, 'p', 'run-tow-a'); s.pass(13 * HOUR); const h = await tower(s, 'p', 'run-tow-b'); s.pass(5 * DAY);
    const d = await s.send('p', full(g, 'run-tow-a')); assert.equal(d.tower.plays, 1); assert.equal(d.tower.best, C.result(g).score); assert.equal((await s.send('p', full(h, 'run-tow-b'))).tower.plays, 2);
    assert.equal((await s.call('POST', '/tower/start', 'p', { runId: 'run-tow-a' })).used, true, 'a finished run is not handed out again');
});
svc('I3: open towers are bounded; the oldest is closed with what it had', NOON, async s => {
    const g = await tower(s, 'p', 'run-many-0', 'expert'); await point(s, 'p', g, 'run-many-0', 2600); const want = endAt(g, 2600).result;
    for (let i = 1; i <= 6; i++) { s.pass(MIN); assert.equal((await s.call('POST', '/tower/start', 'p', { runId: 'run-many-' + i })).code, 200); }
    const d = s.data('p'); assert.ok(d.tower.opens.length <= 4); assert.equal(d.tower.best, want.score); assert.equal(d.tower.plays, 1, 'starts that were never played count nothing'); assert.equal(d.tower.cut.score, want.score, 'and the player can be told');
    const late = await s.send('p', full(g, 'run-many-0')); assert.equal(late.tower.plays, 1, 'never twice'); await s.call('POST', '/seen', 'p', { tower: true }); assert.equal(s.data('p').tower.cut.told, true);
});
svc('I3: after a week the tower closes itself and the limit is shown before that', NOON, async s => {
    const g = await tower(s, 'p', 'run-week-1', 'expert'); await point(s, 'p', g, 'run-week-1', 2600); const r = await s.call('POST', '/tower/start', 'p', { runId: 'run-week-1' }); assert.ok(r.windowSec >= 7 * 86400);
    s.pass(8 * DAY); const st = await s.call('GET', '/state', 'p'); assert.equal(st.data.tower.best, endAt(g, 2600).result.score); assert.equal(st.data.tower.cut.score, st.data.tower.best);
});
svc('I3: a tower cannot be rewound either, nor sent faster than x8', NOON, async s => {
    const g = await tower(s, 'p', 'run-tback-1', 'expert'); await assert.rejects(s.send('p', full(g, 'run-tback-1')), /เร็วเกิน/); await point(s, 'p', g, 'run-tback-1', 2600); s.pass(HOUR);
    const d = await s.send('p', { ...endAt(g, 900).run, runId: 'run-tback-1' }); assert.equal(d.tower.best, endAt(g, 2600).result.score);
});

// ---------- M ----------
test('M1: ending and choosing a relic are never refused by the tap limits', () => {
    const tap = g => { for (let i = 0; i < 12; i++) g.log.push([g.tick, 99, 0]); };
    const a = C.createGame(dailyCfg('daily-2026-12-19-abcdef0123')); for (let i = 0; i < 50; i++) C.step(a); tap(a); assert.equal(C.act(a, 'order', 1), false, 'other taps still are'); assert.ok(C.act(a, 'end', 0));
    const b = C.createGame(towerCfg('tower-cap')), bot = A.PROFILES.expert('cap'); while (!b.offer) { bot.tick(b); C.step(b); } while (b.log.length < C.MAX_ACTIONS) b.log.push([b.tick, 99, 0]); assert.ok(C.act(b, 'relic', 0)); assert.ok(C.act(b, 'end', 0));
    const run = { ...C.exportRun(b, 'x'), log: b.log.map(e => (e[1] === 99 ? [e[0], 3, 0] : e)) }; assert.equal(C.checkRun(run), null, 'the server reads such a log'); assert.equal(C.checkRun({ ...run, log: Array(C.MAX_ACTIONS * 2).fill([0, 3, 0]) }), 'log');
});
svc('M2: the same practice log counts once', NOON, async s => {
    const g = await daily(s, 'p', 'run-copy-0', 'idle'); s.at(s.t0 + g.tick / 20 * SEC + SEC); await s.send('p', full(g, 'run-copy-0')); const p = play(dailyCfg(g.seed), 'expert', 'prac'); const one = await s.send('p', full(p, 'run-copy-1'));
    for (let i = 2; i < 6; i++) await assert.rejects(s.send('p', full(p, 'run-copy-' + i)), /ไม่นับซ้ำ/); await assert.rejects(s.send('p', full(g, 'run-copy-9')), /ไม่นับซ้ำ/, 'nor the ranked run as practice'); assert.equal(s.data('p').plays, one.plays); assert.equal(s.data('p').coins, one.coins);
});
svc('M3: only the branch you own, or had a moment ago', NOON, async s => {
    const base = P.normalize({ coins: 5000, units: { dog: { own: true, lv: 10, evo: 2, branch: 'A' } } }), req = b => ({ mode: 'campaign', stageId: '1-1', seed: 'br', deck: ['dog'], dish: 'chilli', ability: 'airhorn', units: { dog: { lv: 10, evo: 2, branch: b } } });
    const t = Date.now(); assert.equal(P.buildRun(base, req('A'), null, t).run.units.dog.branch, 'A'); assert.ok(P.buildRun(base, req('B'), null, t).error); assert.equal(P.buildRun(base, { ...req('A'), units: undefined }, null, t).run.units.dog.branch, 'A');
    const out = P.buy(base, 'branch', 'dog', undefined, 'B', t); assert.ok(out.ok); assert.equal(P.buildRun(out.data, req('B'), null, t).run.units.dog.branch, 'B'); assert.ok(!P.buildRun(out.data, req('A'), null, t + HOUR).error, 'a run sent late'); assert.ok(P.buildRun(out.data, req('A'), null, t + 4 * DAY).error);
    s.set('p', base); const g = C.createGame({ ...P.buildRun(base, req('A')).run, units: { dog: { lv: 10, evo: 2, branch: 'B' } } }); while (!g.over) C.step(g); await assert.rejects(s.send('p', full(g, 'run-branch')), /สาย/);
});
svc('M4: back the next day, yesterday is scored and told once', '2026-12-19T16:30:00Z', async s => {
    const g = await daily(s, 'p', 'run-yest-1'); await point(s, 'p', g, 'run-yest-1', 1600); s.pass(40 * MIN); let st = await s.call('GET', '/state', 'p'); assert.equal(st.daily.previous.savedTicks, 1600, 'still open just after midnight');
    const c = await s.call('POST', '/daily/start', 'p', { runId: 'run-yest-2' }); assert.equal(c.confirm, true); s.pass(12 * HOUR); st = await s.call('GET', '/state', 'p');
    assert.equal(st.data.daily.last.date, '2026-12-19'); assert.equal(st.data.daily.last.score, endAt(g, 1600).result.score); assert.equal(st.data.daily.last.cut, true); assert.ok(!st.data.daily.last.told);
    await s.call('POST', '/seen', 'p', { date: '2026-12-19' }); assert.equal((await s.call('GET', '/state', 'p')).data.daily.last.told, true);
});
svc('M4: yesterday sent after today was started says what happened', '2026-12-19T16:30:00Z', async s => {
    const g = await daily(s, 'p', 'run-cross-1'); await point(s, 'p', g, 'run-cross-1', 1600); s.pass(35 * MIN); const r = await s.call('POST', '/daily/start', 'p', { runId: 'run-cross-2', drop: true }); assert.equal(r.ranked, true);
    const d = await s.send('p', full(g, 'run-cross-1')), rec = d.recent.find(x => x.runId === 'run-cross-1'); assert.equal(rec.cut, true); assert.equal(rec.score, endAt(g, 1600).result.score); assert.equal(d.daily.open.runId, 'run-cross-2');
});
svc('M5: one deadline, the same in every reply', NOON, async s => {
    const r = await s.call('POST', '/daily/start', 'p', { runId: 'run-dead-1' }); assert.equal(r.windowSec, C.MAX_TICKS.daily / 20 + 3600); s.pass(10 * MIN); const st = await s.call('GET', '/state', 'p'); assert.ok(Math.abs(st.daily.closesInMs - (r.windowSec * SEC - 10 * MIN)) < SEC);
    const g = play(dailyCfg(r.seed), 'expert', 'd'); s.pass(st.daily.closesInMs - 2 * SEC); assert.equal((await s.send('p', full(g, 'run-dead-1'))).lastResult.ranked, true, 'the last second still counts');
});
svc('M9: campaign results cannot outrun the clock, and waiting ones are kept', NOON, async s => {
    s.set('p', null); const b = P.buildRun(s.data('p'), { mode: 'campaign', stageId: '1-1', seed: 'z', deck: s.data('p').deck, dish: 'chilli', ability: 'airhorn' }).run, body = i => full(play({ ...b, seed: 'pace' + i }, 'idle', 'pace'), 'run-pace-' + i);
    let n = 0, stop = null; for (; n < 400 && !stop; n++) try { await s.send('p', body(n)); } catch (e) { stop = e; }
    assert.ok(stop, 'a script is slowed down'); assert.equal(stop.retry, true, 'kept and sent again, not thrown away'); assert.ok(n > 20, 'an hour offline goes through at once: ' + n);
    s.pass(5 * MIN); await s.send('p', body(n - 1));
});

(async () => {
    const only = process.argv.slice(2), list = tests.filter(t => !only.length || only.some(o => t[0].startsWith(o))), t0 = RealDate.now(); let bad = 0;
    for (const [name, fn] of list) try { await fn(); console.log('  ok ' + name); } catch (e) { bad++; console.log('  FAIL ' + name + '\n    ' + String(e && e.stack || e).split('\n').slice(0, 4).join('\n    ')); }
    console.log(`soi save: ${list.length - bad}/${list.length} in ${((RealDate.now() - t0) / 1000).toFixed(1)} s`); process.exitCode = bad ? 1 : 0;
})();

#!/usr/bin/env node
/** ตลาดนัดไม่มีวันหลับ — API จริงบนเซิร์ฟเวอร์ชั่วคราว: เซสชัน ส่งซ้ำ สองเครื่อง โกงเวลา รีสตาร์ต /m อันดับ และการไม่เปิดเผยเกมก่อนมี UI */
const { DATA_DIR } = require('./isolateTestData');
const assert = require('assert/strict');
const fs = require('fs');
const net = require('net');
const path = require('path');
const { spawn, spawnSync } = require('child_process');
const { randomUUID } = require('crypto');
const N = require('../public/js/solo/market-num');

const HOUR = 3600 * 1000, api = '/api/solo/market';
const admin = randomUUID(), iso = new Date().toISOString();
fs.writeFileSync(path.join(DATA_DIR, 'players.json'), JSON.stringify({ [admin]: { playerId: admin, playerName: 'แอดมิน', color: '#3498db', avatar: '👤', avatarFrame: 'none', isSiteAdmin: true, approved: true, createdAt: iso, lastSeen: iso } }));
const saveFile = path.join(DATA_DIR, 'soloStats.json');
const row = (id, game = 'market') => { const all = JSON.parse(fs.readFileSync(saveFile, 'utf8')); return (all[`${game}:${id}`] || {}).data; };
const down = on => { const f = path.join(DATA_DIR, 'test-db-down'); if (on) fs.writeFileSync(f, '1'); else fs.unlinkSync(f); };
let offset = 0;
const skip = ms => { offset += ms; fs.writeFileSync(path.join(DATA_DIR, 'test-clock'), String(offset)); };
const wait = ms => new Promise(r => setTimeout(r, ms));
let BASE, child;

const freePort = () => new Promise(resolve => { const s = net.createServer(); s.listen(0, '127.0.0.1', () => { const { port } = s.address(); s.close(() => resolve(port)); }); });
async function boot(extra) {
    const port = await freePort(); BASE = `http://127.0.0.1:${port}`; let out = '';
    const env = { ...process.env, PORT: String(port), MONGO_URL: '', MONGODB_URI: '', NODE_ENV: 'test', ALLOW_LEGACY_SOCKET_IDENTITY: '1', SOLO_PREVIEW: 'market', SOLO_STATS_FILE: saveFile, WALLETS_FILE: path.join(DATA_DIR, 'wallets.json'), ...(extra || {}) };
    child = spawn(process.execPath, ['-r', path.join(__dirname, 'marketTestHooks.js'), path.join(__dirname, '..', 'app.js')], { cwd: path.join(__dirname, '..'), env, stdio: ['ignore', 'pipe', 'pipe'] });
    child.stdout.on('data', c => { out += c; }); child.stderr.on('data', c => { out += c; }); child.logs = () => out;
    const limit = Date.now() + 40000;
    while (!out.includes('Server started on port')) { if (Date.now() > limit || child.exitCode !== null) throw new Error('boot failed\n' + out.slice(-1500)); await wait(100); }
}
const stop = signal => new Promise(resolve => { if (!child || child.exitCode !== null || child.signalCode) return resolve(); child.once('exit', resolve); child.kill(signal || 'SIGTERM'); });

function client() {
    const jar = new Map();
    const call = async (method, url, body, type) => {
        let target = BASE + url;
        for (let hop = 0; hop < 6; hop++) {
            const res = await fetch(target, { method, redirect: 'manual', headers: { cookie: [...jar].map(([k, v]) => `${k}=${v}`).join('; '), ...(body !== undefined ? { 'content-type': type || 'application/json' } : {}) }, body: body === undefined ? undefined : typeof body === 'string' ? body : JSON.stringify(body) });
            res.headers.getSetCookie().forEach(line => { const [p] = line.split(';'), i = p.indexOf('='); jar.set(p.slice(0, i), p.slice(i + 1)); });
            if (res.status >= 300 && res.status < 400) { target = new URL(res.headers.get('location'), target).toString(); method = 'GET'; body = undefined; continue; }
            const text = await res.text(); let json = null; try { json = JSON.parse(text); } catch (e) { /* html */ }
            return { status: res.status, json, text };
        }
        throw new Error('redirect loop');
    };
    const me = { call, login: id => { me.id = id; return call('GET', `/?playerId=${id}`); } };
    me.open = async extra => { const r = await call('POST', api + '/open', { openId: randomUUID(), ...(extra || {}) }); if (r.json && r.json.success) { me.sid = r.json.sid; me.seq = r.json.seq; } return r; };
    me.sync = (actions, extra) => call('POST', api + '/sync', { sid: me.sid, seq: ++me.seq, actions, ...(extra || {}) });
    return me;
}

/** soloStatsManager กับฐานข้อมูลปลอม: รวมการเขียน ลองใหม่เมื่อพลาด และอ่านของใหม่กว่าจาก instance เก่า */
function storeChecks() {
    const code = `
        const path=require('path'),root=${JSON.stringify(path.join(__dirname, '..', 'managers'))};const db=new Map();let writes=0,failNext=0;
        const fake=(f,e)=>{const p=require.resolve(path.join(root,f));require.cache[p]={id:p,filename:p,loaded:true,exports:e};};
        fake('database',{isDBConnected:()=>true});
        fake('models',{SoloStat:{find:()=>({lean:async()=>[...db.values()].map(x=>JSON.parse(JSON.stringify(x)))}),findOne:q=>({lean:async()=>db.get(q.gameId+q.playerId)||null}),bulkWrite:async ops=>{if(failNext){failNext--;throw new Error('down');}writes++;ops.forEach(o=>{const f=o.updateOne.filter;db.set(f.gameId+f.playerId,{...f,data:JSON.parse(JSON.stringify(o.updateOne.update.$set.data))});});}}});
        const s=require(path.join(root,'soloStatsManager'));const A=require('assert');const w=ms=>new Promise(r=>setTimeout(r,ms));
        (async()=>{process.env.MONGO_URL='x';A.equal(s.isReady(),false);await s.initSoloStatsManager();A.equal(s.isReady(),true);
        for(let i=1;i<=20;i++){s.setData('p','market',{rev:i},{delay:400});await w(10);}A.equal(writes,0);await w(450);A.equal(writes,1);A.equal(db.get('marketp').data.rev,20);
        s.setData('p','market',{rev:21},{delay:5000});s.setData('q','memory',{a:1});await w(400);A.equal(db.get('marketp').data.rev,21,'a faster game pulls the write forward');
        db.set('marketp',{playerId:'p',gameId:'market',data:{rev:30}});const newer=(a,b)=>a&&(!b||a.rev>b.rev);await s.refresh('p','market',newer);A.equal(s.getData('p','market').rev,30);
        db.set('marketp',{playerId:'p',gameId:'market',data:{rev:2}});await s.refresh('p','market',newer);A.equal(s.getData('p','market').rev,30,'older rows never win');
        failNext=1;s.setData('p','market',{rev:31},{delay:10});await w(100);A.equal(db.get('marketp').data.rev,2);await w(5200);A.equal(db.get('marketp').data.rev,31,'a failed write retries by itself');
        console.log('store ok');process.exit(0);})().catch(e=>{console.error(e);process.exit(1);});`;
    const r = spawnSync(process.execPath, ['-e', code], { encoding: 'utf8', env: { ...process.env, MONGO_URL: '', SOLO_STATS_FILE: path.join(DATA_DIR, 'fake.json') } }); assert.equal(r.status, 0, r.stdout + r.stderr);
}

(async () => {
    storeChecks();
    try {
        // ปิดอยู่ตามปกติ: ไม่มีในหน้า /solo ไม่มีหน้า ไม่มี API
        await boot({ SOLO_PREVIEW: '' });
        const guest = client(); await guest.login(randomUUID());
        assert.ok(!(await guest.call('GET', '/solo')).text.includes('ตลาดนัดไม่มีวันหลับ')); assert.equal((await guest.call('GET', api + '/state')).status, 404); assert.equal((await guest.call('POST', api + '/open', { openId: randomUUID() })).status, 404); assert.ok(!(await guest.call('GET', '/sitemap.xml')).text.includes('/solo/market'));
        await stop(); await boot();

        const anon = client(); assert.equal((await anon.call('POST', api + '/open', { openId: randomUUID() })).json.code, 'identity');
        const a = client(); await a.login(randomUUID());
        assert.equal((await a.call('GET', api + '/state')).json.exists, false);
        const openId = randomUUID(); let r = await a.call('POST', api + '/open', { openId }); assert.equal(r.status, 200, r.text); a.sid = r.json.sid; a.seq = 0;
        assert.equal((await a.call('POST', api + '/open', { openId })).json.sid, a.sid, 'a lost /open reply can be retried');
        assert.equal(r.json.save.seed, undefined); assert.equal(r.json.save.sess, undefined); assert.ok(!r.text.includes('"seed"')); assert.equal(r.json.isAdmin, false);

        // ซื้อ แล้วส่งชุดเดิมซ้ำ
        r = await a.sync([{ a: 'buy', s: 'meatball' }, { a: 'tap', n: 5 }, { a: 'buy', s: 'mookata' }]); assert.equal(r.status, 200, r.text); assert.deepEqual(r.json.results.map(x => x.ok), [true, true, false]); assert.equal(r.json.results[2].code, 'locked');
        const first = r.json, body = { sid: a.sid, seq: 1, actions: [{ a: 'buy', s: 'meatball' }, { a: 'tap', n: 5 }, { a: 'buy', s: 'mookata' }] };
        r = await a.call('POST', api + '/sync', body); assert.equal(r.json.dup, true); assert.deepEqual(r.json.results, first.results); assert.equal(r.json.save.stalls.meatball.lv, first.save.stalls.meatball.lv); assert.equal(r.json.save.st.taps, 5);
        r = await a.call('POST', api + '/sync', { ...body, actions: [{ a: 'tap', n: 9 }] }); assert.equal(r.status, 409); assert.equal(r.json.code, 'conflict'); assert.equal(r.json.expected, 2);
        // ส่งพร้อมกัน/สลับลำดับ
        const same = { sid: a.sid, seq: 2, actions: [{ a: 'tap', n: 3 }] }, both = await Promise.all([a.call('POST', api + '/sync', same), a.call('POST', api + '/sync', same), a.call('POST', api + '/sync', same)]); assert.ok(both.every(x => x.status === 200)); assert.equal(both.filter(x => x.json.dup).length, 2); assert.equal(both[0].json.save.st.taps, 8);
        r = await a.call('POST', api + '/sync', { sid: a.sid, seq: 4, actions: [] }); assert.equal(r.status, 409); assert.equal(r.json.code, 'gap'); assert.equal(r.json.expected, 3); assert.ok(r.json.save);
        r = await a.call('POST', api + '/sync', { sid: a.sid, seq: 1, actions: body.actions }); assert.equal(r.json.dup, true); assert.equal(r.json.save.st.taps, 8); a.seq = 2;

        // ค่าปลอมและก้อนใหญ่
        for (const bad of [{ seq: 3 }, { sid: a.sid, seq: 3 }, { sid: a.sid, seq: -1, actions: [] }, { sid: a.sid, seq: '3', actions: [] }, { sid: a.sid, seq: 1e300, actions: [] }, { sid: a.sid, seq: 3, actions: Array(41).fill({ a: 'tap', n: 1 }) }, { sid: { $ne: 1 }, seq: 3, actions: [] }, { sid: a.sid, seq: 3, actions: {} }, { sid: a.sid, seq: 3, actions: [], slot: 'x' }]) { r = await a.call('POST', api + '/sync', bad); assert.equal(r.status, 400, JSON.stringify(bad)); assert.ok(!r.json.retry); }
        r = await a.call('POST', api + '/sync', { sid: a.sid, seq: 3, actions: [{ a: 'flag', k: 'x'.repeat(20000) }] }); assert.equal(r.status, 413); r = await a.call('POST', api + '/sync', JSON.stringify({ x: 'y'.repeat(300000) })); assert.ok(r.status >= 400 && r.status < 500); assert.equal((await a.call('POST', api + '/sync', 'sid=1', 'application/x-www-form-urlencoded')).status, 415);
        r = await a.sync([{ a: 'cash', n: 1e9 }, { a: 'buy', s: 'meatball', n: -1 }, { a: '__proto__' }, null, 7, { a: 'move', loc: 'air', card: 'lights' }, { a: 'tap', n: 1e9 }, { a: 'race', op: 'open' }]); assert.ok(r.json.results.every(x => x.ok === false && /[ก-๙]/.test(x.error))); 
        r = await a.call('POST', api + '/sync', { sid: a.sid, seq: ++a.seq, actions: [], now: Date.now() + 9e9, t: 9e15, save: { cash: [9, 99] } }); assert.equal(r.status, 200); assert.ok(N.toNumber(r.json.save.cash) < 1e4, 'client clocks and client saves are ignored');
        assert.equal((await a.call('GET', api + '/stats')).status, 404); assert.equal((await a.call('POST', api + '/result', {})).status, 404); assert.equal((await a.call('GET', api + '/leaderboard')).json.entries.length, 0);

        // เวลาจริงผ่านไป → กล่องเงิน และตัวเลือกตอนกลับมา
        skip(5 * HOUR); r = await a.open(); const s = r.json.save; assert.ok(s.till[0] > 0); assert.ok(s.away.ms > 4.9 * HOUR); assert.ok(s.tillMs < 3.2 * HOUR); r = await a.sync([{ a: 'collect', c: 'cash' }]); assert.ok(r.json.results[0].ok); assert.ok(N.gte(r.json.save.cash, s.till));
        skip(-2 * HOUR); const cash = r.json.save.cash; r = await a.sync([]); assert.equal(r.status, 200); assert.ok(N.gte(r.json.save.cash, cash), 'a clock moving backwards takes nothing'); skip(2 * HOUR);

        // สองเครื่อง: เครื่องใหม่ได้สิทธิ์ ชุดที่ค้างของเครื่องเก่ายังนับหนึ่งชุด
        const b = client(); await b.login(a.id); r = await b.open(); assert.notEqual(b.sid, a.sid); const taps = r.json.save.st.taps;
        r = await a.sync([{ a: 'tap', n: 2 }]); assert.equal(r.status, 200); assert.equal(r.json.takenOver, true); assert.equal(r.json.save.st.taps, taps + 2); r = await a.call('POST', api + '/sync', { sid: a.sid, seq: a.seq, actions: [{ a: 'tap', n: 2 }] }); assert.equal(r.json.dup, true);
        r = await a.sync([{ a: 'tap', n: 2 }]); assert.equal(r.status, 409); assert.equal(r.json.code, 'taken_over'); assert.equal(r.json.save.st.taps, taps + 2); assert.match(r.json.error, /อีกเครื่อง/);
        r = await b.sync([{ a: 'tap', n: 1 }]); assert.equal(r.status, 200); assert.equal(r.json.save.st.taps, taps + 3, 'the winner sees both'); assert.equal(r.json.takenOver, false);
        skip(2 * 60 * 1000); r = await a.sync([]); assert.equal(r.json.code, 'taken_over');

        // ฐานข้อมูลผู้เล่นล่ม: ชั่วคราว ไม่ใช่ปฏิเสธ และไม่โชว์ข้อความของฐานข้อมูล
        down(true); r = await b.open(); assert.equal(r.status, 503); assert.equal(r.json.retry, true); assert.ok(!/Mongo|ECONN/.test(r.text)); down(false); r = await b.open(); assert.equal(r.status, 200);

        // เขียนแบบรวม: ภายในไม่กี่วินาทีลงดิสก์ · deploy (SIGTERM) เก็บของล่าสุด
        r = await b.sync([{ a: 'flag', k: 'before-crash' }]); await wait(3600); assert.equal(row(b.id).flags['before-crash'], 1); assert.ok(row(b.id).seed, 'the server keeps the seed'); assert.ok(JSON.stringify(row(b.id)).length < 16000);
        r = await b.sync([{ a: 'flag', k: 'before-deploy' }]); const seq = b.seq; await stop('SIGTERM'); assert.equal(row(b.id).flags['before-deploy'], 1);
        await boot(); r = await b.call('POST', api + '/sync', { sid: b.sid, seq, actions: [{ a: 'flag', k: 'before-deploy' }] }); assert.equal(r.json.dup, true, 'the same session continues after a restart'); r = await b.sync([]); assert.equal(r.status, 200);
        // เซฟจากเวอร์ชันใหม่กว่า/เสีย: ไม่เขียนทับ
        await stop(); const all = JSON.parse(fs.readFileSync(saveFile, 'utf8')); const good = all[`market:${b.id}`].data.v; all[`market:${b.id}`].data.v = 99; fs.writeFileSync(saveFile, JSON.stringify(all)); await boot(); r = await b.open(); assert.equal(r.status, 503); assert.equal(r.json.retry, true); await stop(); assert.equal(row(b.id).v, 99); all[`market:${b.id}`].data.v = good; fs.writeFileSync(saveFile, JSON.stringify(all)); await boot(); assert.equal((await b.open()).status, 200);

        // ตลาดจิ๋ว + อันดับ + /m
        const boss = client(); await boss.login(admin); r = await boss.open(); assert.equal(r.json.isAdmin, true);
        for (const c of [b, a]) for (const op of ['cash', 'skip', 'event', 'unlock', 'goals', 'reset', 'reveal', 'race']) { r = await c.call('POST', api + '/admin', { op, opId: randomUUID(), hours: 5, minutes: 5, id: 'rain', what: 'staff', confirm: true }); assert.equal(r.status, 403, op); }
        assert.equal((await b.call('POST', api + '/open', { openId: randomUUID(), slot: 'test' })).status, 403);
        const m = (x, c = boss) => c.call('POST', api + '/admin', { opId: randomUUID(), ...x });
        // เซฟทดสอบแยกจากเซฟจริง
        r = await boss.call('POST', api + '/open', { openId: randomUUID(), slot: 'test' }); assert.equal(r.status, 200); assert.equal(r.json.slot, 'test'); r = await m({ op: 'unlock', what: 'features', slot: 'test' }); assert.equal(r.json.save.fame.lv, 20); assert.equal((await boss.call('GET', api + '/state')).json.save.fame.lv, 1); assert.equal((await boss.call('GET', api + '/state')).json.save.debug, 0);
        for (const x of [{ op: 'cash', log: 30 }, { op: 'cash', minutes: 60 }, { op: 'unlock', what: 'stalls' }, { op: 'unlock', what: 'staff' }, { op: 'unlock', what: 'locs' }, { op: 'event', id: 'wallet' }, { op: 'goals' }, { op: 'skip', hours: 6 }, { op: 'race' }]) { r = await m({ ...x, slot: 'test' }); assert.equal(r.status, 200, JSON.stringify(x) + r.text); }
        assert.equal(Object.keys(r.json.save.stalls).length, 24); assert.ok(r.json.save.away.ms > 5.9 * HOUR); for (const x of [{ op: 'cash' }, { op: 'cash', log: 1e9 }, { op: 'skip', hours: 1e9 }, { op: 'event', id: '__proto__' }, { op: 'unlock', what: 'x' }, { op: 'constructor' }, { op: 'reset' }]) assert.equal((await m({ ...x, slot: 'test' })).status, 400, JSON.stringify(x));
        // เล่นตลาดจิ๋วด้วยเซฟที่ปลดล็อกแล้ว: ผู้เล่นธรรมดา (แก้ไฟล์ก่อนบูต) ติดอันดับ แอดมินที่ใช้ /m ไม่ติด
        await stop(); const file = JSON.parse(fs.readFileSync(saveFile, 'utf8')); for (const id of [b.id, admin]) file[`market:${id}`].data.fame.lv = 9; fs.writeFileSync(saveFile, JSON.stringify(file)); await boot();
        const setup = (await b.call('GET', api + '/race/leaderboard')).json.setup, play = [{ a: 'race', op: 'buy', s: setup.stalls[0], n: 2 }, { a: 'race', op: 'open' }];
        for (const c of [b, boss]) { assert.equal((await c.open()).status, 200); r = await c.sync(play); assert.ok(r.json.results.every(x => x.ok), r.text); }
        let board = (await b.call('GET', api + '/race/leaderboard')).json.entries; assert.equal(board.length, 2); assert.equal(board[0].score, board[1].score); assert.match(board[0].label, /คืน/);
        const opId = randomUUID(), before = (await boss.call('GET', api + '/state')).json.save.tix; r = await boss.call('POST', api + '/admin', { op: 'cash', log: 12, opId }); assert.equal(r.json.save.debug, 1); const again = await boss.call('POST', api + '/admin', { op: 'cash', log: 12, opId }); assert.equal(again.json.dup, true); assert.ok(N.ratio(again.json.save.life, r.json.save.life) < 1.1); assert.ok(before >= 0);
        board = (await b.call('GET', api + '/race/leaderboard')).json.entries; assert.deepEqual(board.map(x => x.playerId), [b.id], 'a touched save leaves the ranking'); assert.deepEqual((await b.call('GET', api + '/leaderboard')).json.entries.map(x => x.playerId), [b.id]);
        r = await m({ op: 'reset', confirm: true }); assert.equal(r.json.save.debug, 0); await boss.open(); await boss.sync(play); assert.equal((await b.call('GET', api + '/race/leaderboard')).json.entries.length, 1, 'a reset cannot buy a second ranked week');
        r = await m({ op: 'reveal' }); assert.ok(r.json.reveal.cardOffer.length); assert.equal(r.json.save.debug, 0);
        skip(7 * 24 * HOUR); assert.equal((await b.call('GET', api + '/race/leaderboard')).json.entries.length, 0, 'Monday starts fresh'); assert.deepEqual((await b.call('GET', api + '/race/leaderboard?week=last')).json.entries.map(x => x.playerId), [b.id]); r = await b.open(); assert.equal(r.json.save.race.night, 0);
        // การ์ดหน้า /solo และข้อมูลที่ฝังในหน้า
        assert.match((await b.call('GET', '/solo')).text, /เงินรอเก็บ|เลเวลตลาด/);
        // กระเป๋าเว็บไม่ถูกแตะ
        assert.ok(!/\brequire\([^)]*(wallet|[gG]old)/.test(fs.readFileSync(path.join(__dirname, '..', 'games', 'solo', 'market.js'), 'utf8')));
        // ยิงถี่ → 429 พร้อม retry
        const spam = []; for (let i = 0; i < 100; i++) spam.push(b.call('POST', api + '/sync', { sid: b.sid, seq: 1, actions: [] })); const codes = await Promise.all(spam); const limited = codes.filter(x => x.status === 429); assert.ok(limited.length >= 5); assert.ok(limited.every(x => x.json.retry === true));

        // log หลังบ้าน: /m อยู่หมวด admin
        await stop();
        const store = require('../managers/serverLogManager'); await store.init({ useDatabase: false });
        for (const viewName of ['admin', 'important']) { const q = await store.query({ view: viewName, limit: 200 }), list = q.logs || [], hit = list.filter(x => x.meta && x.meta.event === 'solo_market_admin'); assert.ok(hit.length, '/m must show in ' + viewName); assert.ok(hit.every(x => x.category === 'admin' && x.meta.playerId === admin)); }
        console.log('market api: all checks passed');
        process.exit(0);
    } catch (error) { if (child) console.error(child.logs().slice(-1500)); console.error(error); process.exitCode = 1; } finally { await stop('SIGKILL'); }
})();

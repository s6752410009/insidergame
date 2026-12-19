#!/usr/bin/env node
/**
 * soloStatsManager กับฐานข้อมูลปลอมที่ช้า/ล่มได้: เขียนทีละชุด ปิดเครื่องไม่หาย ไม่ถอยหลัง ลองใหม่เฉพาะแถวที่พลาด
 * แถวของเกมเดิม (ไม่มี rev) ต้องทำงานเหมือนเดิมทุกอย่าง
 */
const { DATA_DIR } = require('./isolateTestData');
const assert = require('assert/strict');
const path = require('path');
const { spawnSync } = require('child_process');

// ---------- ของปลอม: ทำตามความหมายจริงของ updateOne / $or / $lt / $exists / $setOnInsert / upsert ----------
const PRELUDE = `
const path=require('path'),A=require('assert/strict'),root=${JSON.stringify(path.join(__dirname, '..', 'managers'))};
const copy=x=>JSON.parse(JSON.stringify(x)),w=ms=>new Promise(r=>setTimeout(r,ms));
const db=new Map(),net={delay:0,down:false,bad:null,calls:0,rows:0,open:0,peak:0,log:[],hang:null};
const fake=(f,e)=>{const p=require.resolve(path.join(root,f));require.cache[p]={id:p,filename:p,loaded:true,exports:e};};
const get=(o,k)=>k.split('.').reduce((v,x)=>v==null?undefined:v[x],o);
const match=(doc,f)=>Object.entries(f).every(([k,v])=>k==='$or'?v.some(x=>match(doc,x)):v&&typeof v==='object'?Object.entries(v).every(([op,x])=>op==='$lt'?typeof get(doc,k)==='number'&&get(doc,k)<x:op==='$exists'?(get(doc,k)!==undefined)===x:A.fail('op '+op)):get(doc,k)===v);
const idOf=f=>f.gameId+':'+f.playerId;
const model={
  find:f=>({lean:async()=>{if(net.down)throw new Error('down');return copy([...db.values()].filter(d=>match(d,f||{})));}}),
  findOne:f=>({lean:async()=>{if(net.down)throw new Error('down');return copy([...db.values()].find(d=>match(d,f))||null);}}),
  bulkWrite:async ops=>{
    net.calls++;net.open++;net.peak=Math.max(net.peak,net.open);const sent=copy(ops);net.log.push(sent.map(o=>idOf(o.updateOne.filter)));
    try{
      if(net.hang)await net.hang;
      await w(typeof net.delay==='function'?net.delay(net.calls):net.delay);
      if(net.down)throw new Error('connect ECONNREFUSED');
      const r={matchedCount:0,upsertedCount:0},writeErrors=[];
      sent.forEach((o,index)=>{const u=o.updateOne,id=idOf(u.filter);
        if(net.bad&&id===net.bad){writeErrors.push({index,code:10334});return;}
        const doc=db.get(id);
        if(doc&&match(doc,u.filter)){r.matchedCount++;if(u.update.$set)Object.assign(doc,u.update.$set);net.rows++;}
        else if(u.upsert){if(doc){writeErrors.push({index,code:11000});return;}db.set(id,{playerId:u.filter.playerId,gameId:u.filter.gameId,...(u.update.$set||{}),...(u.update.$setOnInsert||{})});r.upsertedCount++;net.rows++;}
      });
      if(writeErrors.length)throw Object.assign(new Error('write error'),{writeErrors});
      return r;
    }finally{net.open--;}
  }};
fake('database',{isDBConnected:()=>true});fake('models',{SoloStat:model});
process.env.MONGO_URL='x';
const at=(g,p)=>(db.get(g+':'+p)||{}).data;
const put=(g,p,data)=>db.set(g+':'+p,{playerId:p,gameId:g,data:copy(data)});
const s=require(path.join(root,'soloStatsManager'));
`;
// ข้อมูลจริงของแต่ละเกม (รูปแบบย่อ) — ไม่มี rev
const ROWS = { memory: { plays: 3, best: { easy: 21 } }, solitaire: { plays: 9, wins: 2, bestTime: 190 }, wordle: { streak: 4, days: { '2027-01-18': 3 } }, pokdengsolo: { best: 5200, rounds: 11 }, traffic: { v: 1, coins: 40, stars: { a1: 3 }, recent: [] } };

let count = 0; const only = process.argv[2];
function test(name, body) {
    if (only && !name.includes(only)) return;
    const r = spawnSync(process.execPath, ['-e', `${PRELUDE}const ROWS=${JSON.stringify(ROWS)};(async()=>{await s.initSoloStatsManager();${body}\nprocess.exit(0);})().catch(e=>{console.error(e);process.exit(1);});`], { encoding: 'utf8', timeout: 60000, env: { ...process.env, MONGO_URL: '', SOLO_STATS_FILE: path.join(DATA_DIR, 'fake.json') } });
    if (r.status !== 0) { console.error(`not ok ${name}\n${r.stdout.slice(-400)}${r.stderr.slice(-1500)}`); process.exitCode = 1; return; }
    count++; console.log('ok', name);
}

test('games without rev save, reload and overwrite as before', `
  for(const g in ROWS)s.setData('p',g,ROWS[g]);await w(450);for(const g in ROWS)A.deepEqual(at(g,'p'),ROWS[g]);
  for(const g in ROWS)s.setData('p',g,{...ROWS[g],again:1});await s.persistNow();for(const g in ROWS)A.equal(at(g,'p').again,1);
  put('memory','old',{plays:1});await s.initSoloStatsManager();A.equal(s.getData('old','memory').plays,1);A.equal(s.listGame('memory').length,2);A.equal(net.peak,1);`);
test('shutdown during a write waits for it, then writes what came after', `
  net.delay=n=>n===1?900:5;for(const g in ROWS)s.setData('p',g,{n:1});await w(400);A.equal(net.open,1,'a write is in flight');
  s.setData('p','memory',{n:2});s.setData('p','market',{rev:1});const t=Date.now();await s.persistNow({final:true});A.ok(Date.now()-t>400,'waits for the write in flight');
  for(const g in ROWS)A.equal(at(g,'p').n,g==='memory'?2:1,g);A.equal(at('market','p').rev,1);`);
test('writes never overlap or go backwards', `
  net.delay=n=>n===1?700:5;for(const g in ROWS)s.setData('p',g,{n:1});s.setData('p','market',{rev:1});await w(400);for(const g in ROWS)s.setData('p',g,{n:2});s.setData('p','market',{rev:2});await w(1100);
  for(const g in ROWS)A.equal(at(g,'p').n,2,g);A.equal(at('market','p').rev,2);A.equal(net.peak,1);`);
test('a row with rev never replaces a newer one, and memory takes the newer one', `
  s.setData('p','market',{rev:5,x:'mine'});await s.persistNow();A.equal(at('market','p').x,'mine');
  put('market','p',{rev:9,x:'new instance'});s.setData('p','market',{rev:6,x:'old instance'});s.setData('p','memory',{n:3});await s.persistNow();
  A.equal(at('market','p').x,'new instance');A.equal(at('memory','p').n,3);A.equal(s.getData('p','market').rev,9);
  s.setData('p','market',{rev:10,x:'go on'});await s.persistNow();A.equal(at('market','p').x,'go on');
  put('market','q',{x:'before rev'});s.setData('q','market',{rev:1,x:'first rev'});await s.persistNow();A.equal(at('market','q').x,'first rev');`);
test('no retry after shutdown starts', `
  s.setData('p','memory',{best:5});net.down=true;await s.persistNow({final:true});net.down=false;put('memory','p',{best:10});await w(5600);A.equal(at('memory','p').best,10);`);
test('a failed write retries by itself', `
  net.down=true;for(const g in ROWS)s.setData('p',g,{n:1});await w(450);A.equal(db.size,0);net.down=false;await w(5200);for(const g in ROWS)A.equal(at(g,'p').n,1,g);`);
test('one bad row does not rewrite the others and backs off', `
  net.bad='memory:bad';s.setData('bad','memory',{n:1});for(const g in ROWS)s.setData('p',g,{n:1});await w(450);for(const g in ROWS)A.equal(at(g,'p').n,1,g);
  const before=net.calls;await w(16500);const later=net.log.slice(before);A.ok(later.length>=1&&later.length<=2,'retries '+later.length);later.forEach(x=>A.deepEqual(x,['memory:bad']));
  A.equal(s.isReady(),true,'one bad row does not stop everybody');`);
test('slow savers keep their own time, quick games stay quick', `
  s.setData('p','market',{rev:1},{delay:1500});s.setData('p','wordle',{n:1});await w(500);A.equal(at('wordle','p').n,1);A.equal(at('market','p'),undefined);
  for(let i=2;i<8;i++){s.setData('p','market',{rev:i},{delay:1500});await w(100);}await w(900);A.ok(at('market','p').rev>=7);A.equal(net.calls,2);
  s.setData('p','market',{rev:20},{delay:5000});s.setData('p','market',{rev:21},{delay:0});await w(60);A.equal(at('market','p').rev,21,'an urgent save goes now');`);
test('a long outage is visible and clears after recovery', `
  const real=performance.now.bind(performance);let off=0;performance.now=()=>real()+off;net.down=true;s.setData('p','market',{rev:1},{delay:0});await w(60);A.equal(s.isReady(),true,'a short blip is hidden');
  off=31000;A.equal(s.isReady(),false);net.down=false;await s.persistNow();A.equal(s.isReady(),true);A.equal(at('market','p').rev,1);
  let go;net.hang=new Promise(r=>{go=r;});s.setData('p','market',{rev:2},{delay:0});await w(60);off+=31000;A.equal(s.isReady(),false,'a write that never answers counts too');net.hang=null;go();await w(60);A.equal(s.isReady(),true);
  net.bad='market:bad';s.setData('bad','market',{rev:1},{delay:0});await w(60);off+=31000;A.equal(s.isReady('bad','market'),false);A.equal(s.isReady('p','market'),true);`);
test('refresh takes newer rows only', `
  const newer=(a,b)=>a&&(!b||a.rev>b.rev);s.setData('p','market',{rev:3});await s.persistNow();put('market','p',{rev:30});await s.refresh('p','market',newer);A.equal(s.getData('p','market').rev,30);
  put('market','p',{rev:2});await s.refresh('p','market',newer);A.equal(s.getData('p','market').rev,30);`);
console.log(`solo store: ${count} checks passed`);

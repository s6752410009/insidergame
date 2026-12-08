// Case pool smoke test (temp file, no network). Prints MYSTERY_POOL OK (<n> checks)
const fs = require('fs');
const os = require('os');
const path = require('path');
const assert = require('assert');

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mystery-pool-'));
const file = path.join(dir, 'mysteryCases.json');
process.env.MYSTERY_CASES_FILE = file;
process.env.CONTENT_MEMORY_FILE = path.join(dir, 'contentMemory.json');

const pool = require('../managers/mysteryCaseManager');
const { loadSeedCases, validateCase } = require('../games/mystery/caseSchema');

let checks = 0;
const ok = (cond, msg) => { assert(cond, msg); checks += 1; };
const eq = (a, b, msg) => { assert.deepStrictEqual(a, b, msg); checks += 1; };
const SEEDS = loadSeedCases().map(c => c.id);
const aiCase = (id) => ({ ...JSON.parse(JSON.stringify(loadSeedCases()[0])), id });

(async () => {
    try {
        await pool.init();
        eq(pool.list({ status: 'verified' }).filter(r => r.source === 'seed').length, SEEDS.length, 'seed records created');
        eq(pool.freshAiCount(), 0, 'seeds never count as fresh');

        // seeds drawable with empty pool; avoid seen; all seen
        const g = ['p1', 'p2'];
        const d1 = pool.drawCase(g), d2 = pool.drawCase(g), d3 = pool.drawCase(g);
        ok(SEEDS.includes(d1.id) && d1.id !== d2.id && d3.id !== d1.id && d3.id !== d2.id, 'draw avoids seen');
        const d4 = pool.drawCase(g);
        ok(d4 && SEEDS.includes(d4.id), 'draw when all seen');
        eq(pool.list({}).reduce((n, r) => n + r.plays, 0), 4, 'plays counted');

        // เกมทดสอบ (มีบอท): เลือกคดีได้ แต่ไม่นับรอบเล่นและไม่จำว่าเล่นแล้ว
        const fresh = ['tester-1'];
        const t1 = pool.drawCase(fresh, { record: false });
        ok(t1 && SEEDS.includes(t1.id), 'test draw returns a case');
        eq(pool.list({}).reduce((n, r) => n + r.plays, 0), 4, 'test draw does not count a play');
        const seenAfterTest = new Set();
        for (let i = 0; i < 40; i += 1) seenAfterTest.add(pool.drawCase(fresh, { record: false }).id);
        ok(seenAfterTest.has(t1.id), 'test draw is not remembered as seen');

        // deep copy
        d1.title = 'MUTATED';
        ok(pool.drawCase(['x']).title !== 'MUTATED', 'draw returns copy');

        // onDrawn listeners, errors swallowed
        let called = 0;
        let boomed = false;
        pool.onDrawn(() => { if (!boomed) { boomed = true; throw new Error('boom'); } });
        pool.onDrawn(() => { called += 1; });
        const origErr = console.error; console.error = () => {};
        pool.drawCase(['x']);
        console.error = origErr;
        eq(called, 1, 'onDrawn called, errors swallowed');

        // addCase
        const rec = pool.addCase(aiCase('ai-1'), { source: 'ai', checks: { passed: true } });
        eq([rec.status, rec.source, rec.plays], ['verified', 'ai', 0], 'verified ai added');
        eq(pool.freshAiCount(), 1, 'fresh ai counted');
        const dup = pool.addCase(aiCase('ai-1'), { source: 'ai', checks: { passed: true } });
        ok(dup.caseId !== 'ai-1' && dup.case.id === dup.caseId, 'duplicate id gets new id');
        eq(pool.freshAiCount(), 2, 'two fresh');
        const bad = { ...aiCase('ai-bad'), characters: [] };
        assert.throws(() => pool.addCase(bad, { source: 'ai', checks: { passed: true } }));
        checks += 1;
        const rej = pool.addCase(bad, { source: 'ai', checks: { passed: false, reason: 'solver' } });
        eq([rej.status, rej.checks.reason], ['rejected', 'solver'], 'rejected stored');
        eq(pool.freshAiCount(), 2, 'rejected not fresh');
        // rejected never drawn
        for (let i = 0; i < 40; i++) ok(pool.drawCase(['r' + i]).id !== 'ai-bad', 'rejected never drawn');
        ok(pool.freshAiCount() < 2, 'drawn ai no longer fresh');

        // reports
        eq(pool.report('nope', 'a'), { status: 'unknown' }, 'unknown case');
        eq(pool.report(SEEDS[1], 'a').status, 'verified', 'one report');
        eq(pool.report(SEEDS[1], 'a').status, 'verified', 'same player twice counts once');
        eq(pool.report(SEEDS[1], 'b').status, 'verified', 'two reporters');
        eq(pool.report(SEEDS[1], 'c').status, 'reported', 'three reporters');
        // seed ห้ามหลุดจากคลัง (AI refill ปิดใน production = seed คือทั้งคลัง)
        let seedSeen = false;
        for (let i = 0; i < 200; i++) if (pool.drawCase(['z' + i]).id === SEEDS[1]) seedSeen = true;
        ok(seedSeen, 'reported seed stays drawable');
        // AI case ที่โดนรายงานครบ = ออกจากคลัง
        const aiIds = pool.list({ status: 'verified' }).filter(r => r.source === 'ai').map(r => r.caseId);
        aiIds.forEach(id => ['a', 'b', 'c'].forEach(who => pool.report(id, who)));
        ok(aiIds.every(id => pool.list({ status: 'reported' }).some(r => r.caseId === id)), 'reported ai cases marked reported');
        for (let i = 0; i < 60; i++) ok(!aiIds.includes(pool.drawCase(['y' + i]).id), 'reported ai never drawn');

        // persistence
        await pool.persistNow();
        const before = pool.list({}).map(r => [r.caseId, r.status, r.plays, r.reporters.length]).sort();
        await pool.init();
        eq(pool.list({}).map(r => [r.caseId, r.status, r.plays, r.reporters.length]).sort(), before, 'survives reload');
        eq(pool.list({ status: 'reported' }).length, 3, 'reported survives');

        // every seed reported by 3 players: the game must still get a case
        SEEDS.forEach(id => ['r1', 'r2', 'r3'].forEach(who => pool.report(id, who)));
        ok(SEEDS.every(id => pool.list({}).find(r => r.caseId === id).reporters.length >= 3), 'all seeds have 3 reports');
        const drawn = new Set();
        for (let i = 0; i < 200; i++) { const c = pool.drawCase(['all' + i]); ok(c && SEEDS.includes(c.id), 'draw works with every seed reported'); drawn.add(c.id); }
        eq(drawn.size, SEEDS.length, 'every reported seed still in rotation');

        // seed refresh from repo
        const raw = JSON.parse(fs.readFileSync(file, 'utf8'));
        const arr = Array.isArray(raw) ? raw : (raw.cases || Object.values(raw));
        const s0 = arr.find(r => r.caseId === SEEDS[0]);
        s0.case.title = 'STALE';
        fs.writeFileSync(file, JSON.stringify(Array.isArray(raw) ? arr : raw));
        await pool.init();
        ok(pool.list({}).find(r => r.caseId === SEEDS[0]).case.title !== 'STALE', 'seed refreshed from repo');
        ok(validateCase(pool.list({}).find(r => r.caseId === SEEDS[0]).case).ok, 'seed valid');

        // Mongo load failure at boot: log, keep DB mode, still seed the pool
        const dbPath = require.resolve('../managers/database');
        const modelsPath = require.resolve('../managers/models');
        const saved = { db: require.cache[dbPath], models: require.cache[modelsPath] };
        const writes = [];
        const fakeModel = {
            find() { return { lean: () => Promise.reject(new Error('mongo down')) }; },
            bulkWrite: async ops => { writes.push(...ops); return {}; }
        };
        require.cache[dbPath] = { id: dbPath, filename: dbPath, loaded: true, exports: { isDBConnected: () => true } };
        require.cache[modelsPath] = { id: modelsPath, filename: modelsPath, loaded: true, exports: { MysteryCase: fakeModel } };
        const logged = [];
        const origError = console.error;
        const origLog = console.log;
        console.error = (...args) => logged.push(args.map(String).join(' '));
        console.log = () => {};
        try {
            await pool.init();
        } finally {
            console.error = origError;
            console.log = origLog;
            if (saved.db) require.cache[dbPath] = saved.db; else delete require.cache[dbPath];
            if (saved.models) require.cache[modelsPath] = saved.models; else delete require.cache[modelsPath];
        }
        eq(pool.list({ status: 'verified' }).filter(r => r.source === 'seed').length, SEEDS.length, 'db load failure: seeds still loaded');
        ok(pool.drawCase(['db-down']), 'db load failure: game can still draw a case');
        ok(logged.some(line => line.includes('mongo down')) && !logged.some(line => /\n\s+at /.test(line)), 'db load failure logged (message only)');
        pool.addCase(aiCase('ai-after-db-fail'), { source: 'ai', checks: { passed: true } });
        await pool.persistNow();
        ok(writes.some(op => op.updateOne && op.updateOne.filter.caseId === 'ai-after-db-fail'), 'db load failure: later saves still go to Mongo');
        ok(!writes.some(op => op.updateOne && SEEDS.includes(op.updateOne.filter.caseId)), 'db load failure: seeds not upserted over the real Mongo counts');

        console.log(`MYSTERY_POOL OK (${checks} checks)`);
    } finally {
        fs.rmSync(dir, { recursive: true, force: true });
    }
})().catch(e => { console.error(e); process.exit(1); });

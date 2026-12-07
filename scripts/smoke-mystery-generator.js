// Case writer / verifier / refill smoke test (fake client, fake timers, temp pool file, no network).
// Prints MYSTERY_GENERATOR OK (<n> checks)
const fs = require('fs');
const os = require('os');
const path = require('path');
const assert = require('assert');

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mystery-generator-'));
process.env.MYSTERY_CASES_FILE = path.join(dir, 'mysteryCases.json');
process.env.CONTENT_MEMORY_FILE = path.join(dir, 'contentMemory.json');

const { loadSeedCases, validateCase } = require('../games/mystery/caseSchema');
const prompts = require('../games/mystery/prompts');
const gen = require('../games/mystery/generator');
const realPool = require('../managers/mysteryCaseManager');

let checks = 0;
const ok = (cond, msg) => { assert(cond, msg); checks += 1; };
const eq = (a, b, msg) => { assert.deepStrictEqual(a, b, msg); checks += 1; };

const KEY = 'gsk_TESTSECRET_9f8e7d6c5b4a';
const SEEDS = loadSeedCases();
const MANOR = SEEDS.find(c => c.id === 'seed-manor');
const KILLER = MANOR.solution.killerId;
const WRONG = MANOR.characters.find(c => !c.isKiller).id;
const clone = v => JSON.parse(JSON.stringify(v));

let unhandled = 0;
process.on('unhandledRejection', () => { unhandled += 1; });

const flush = () => new Promise(resolve => setImmediate(resolve));

/**
 * Fake client. Writer calls return `writer` (string or function); solver calls are answered
 * from `solver` (array of answers in call order: solve1, solve2, early).
 */
function fakeClient({ writer = JSON.stringify(MANOR), solver = null, onCall = null } = {}) {
    const calls = [];
    let solverIndex = 0;
    let active = 0;
    let maxActive = 0;
    const client = {
        calls,
        get maxActive() { return maxActive; },
        async chat(req) {
            calls.push(req);
            active += 1;
            maxActive = Math.max(maxActive, active);
            try {
                await flush();
                if (onCall) {
                    const r = onCall(req, calls.length);
                    if (r !== undefined) return r;
                }
                if (req.model === gen.WRITER_MODEL) return typeof writer === 'function' ? writer(req) : writer;
                const answers = solver || [
                    { killerId: KILLER, confidence: 0.9 },
                    { killerId: KILLER, confidence: 0.9 },
                    { killerId: WRONG, confidence: 0.4 },
                ];
                const a = answers[solverIndex % answers.length];
                solverIndex += 1;
                if (a instanceof Error) throw a;
                return typeof a === 'string' ? a : JSON.stringify(a);
            } finally {
                active -= 1;
            }
        },
    };
    return client;
}

function fakeTimers(startMs) {
    let t = startMs;
    let nextId = 1;
    const timers = new Map();
    return {
        now: () => t,
        setTimer: (fn, ms) => { const id = nextId++; timers.set(id, { fn, ms, at: t + ms }); return id; },
        clearTimer: id => { timers.delete(id); },
        pending: () => Array.from(timers.values()),
        advance(ms) {
            t += ms;
            for (const [id, tm] of Array.from(timers.entries())) {
                if (tm.at <= t) { timers.delete(id); tm.fn(); }
            }
        },
        set(ms) { t = ms; },
    };
}

function fakePool({ fresh = 0, growOnVerified = true } = {}) {
    const listeners = [];
    const added = [];
    let count = fresh;
    return {
        added,
        listeners,
        freshAiCount: () => count,
        addCase(caseObj, { source, checks: c }) {
            added.push({ caseObj, source, checks: c });
            if (c && c.passed && growOnVerified) count += 1;
            return { caseId: caseObj && caseObj.id, status: c && c.passed ? 'verified' : 'rejected' };
        },
        onDrawn(fn) { listeners.push(fn); },
        setFresh(n) { count = n; },
    };
}

function captureLog() {
    const lines = [];
    const push = (...args) => lines.push(args.map(a => (a instanceof Error ? a.message : typeof a === 'string' ? a : JSON.stringify(a))).join(' '));
    return { lines, log: { log: push, info: push, warn: push, error: push } };
}

async function waitIdle(handle) {
    for (let i = 0; i < 50; i++) { await handle.idle(); await flush(); }
}

(async () => {
    try {
        // ---------- prompts ----------
        ok(prompts.SETTINGS.length >= 20, '>= 20 settings');
        ok(prompts.SETTINGS.every(s => /[฀-๿]/.test(s)), 'settings are Thai');
        eq(prompts.TONES.slice().sort(), ['classic', 'comedy', 'ghost'], '3 tones');
        const seedA = prompts.pickSeed(() => 0);
        const seedB = prompts.pickSeed(() => 0.999);
        ok(seedA.setting !== seedB.setting && seedA.tone !== seedB.tone, 'pickSeed uses rand');
        const wm = prompts.buildWriterMessages({ seed: seedA, example: MANOR });
        const wtext = wm.map(m => m.content).join('\n');
        ok(wtext.includes(seedA.setting) && wtext.includes(seedA.tone), 'writer prompt includes seed');
        ok(wtext.includes(MANOR.title), 'writer prompt includes example case');
        for (const needle of ['700', '220', 'motive', 'keyClueIds', 'privateClues', 'isKiller']) {
            ok(wtext.includes(needle), `writer prompt mentions ${needle}`);
        }
        // Groq free tier: prompt + max_completion_tokens must stay under 8000 TPM -> keep the prompt small
        const longest = Math.max(...prompts.SETTINGS.flatMap(setting => prompts.TONES.map(tone =>
            prompts.buildWriterMessages({ seed: { setting, tone }, example: MANOR }).map(m => m.content).join('').length)));
        ok(longest < 11500, `writer prompt stays small (${longest} chars)`);
        const cx = prompts.compactExample(MANOR);
        eq([cx.characters.length, cx.witnesses.length, cx.chapters.length], [2, 1, 1], 'compact example abbreviated');
        ok(cx.characters.some(c => c.isKiller) && cx.solution.killerId === KILLER, 'compact example keeps killer + solution');
        const sm = prompts.buildSolverMessages({ intro: 'x', characters: [], witnesses: [], clues: [] });
        ok(sm.map(m => m.content).join('\n').includes('killerId') && sm.map(m => m.content).join('\n').includes('confidence'), 'solver asks killerId+confidence');

        // content filter
        for (const seed of SEEDS) eq(prompts.findBanned(seed), [], `seed ${seed.id} passes content filter`);
        ok(prompts.findBanned({ a: 'ไปดูคลิปในยูทูบ' }).length > 0, 'Thai brand flagged');
        ok(prompts.findBanned({ a: 'posted on YouTube' }).length > 0, 'English brand flagged');
        ok(prompts.findBanned({ a: 'ส่งข้อความทางไลน์' }).length > 0, 'ไลน์ flagged');
        eq(prompts.findBanned({ a: 'ร้านค้าออนไลน์', b: 'the deadline is online' }), [], 'ออนไลน์/online not flagged');
        ok(prompts.findBanned({ a: ['ศพถูกชำแหละ'] }).length > 0, 'gore flagged');
        ok(prompts.findBanned({ a: 'ฉากข่มขืน' }).length > 0, 'sexual flagged');

        // ---------- extractJson ----------
        eq(gen.extractJson('```json\n{"a":1}\n```'), { a: 1 }, 'fence stripped');
        eq(gen.extractJson('<think>hmm {no}</think>\n{"killerId":"k","confidence":0.5}'), { killerId: 'k', confidence: 0.5 }, 'think stripped');
        assert.throws(() => gen.extractJson('not json at all')); checks += 1;

        // ---------- generateCase ----------
        const gc = fakeClient();
        const made = await gen.generateCase(gc, { seed: seedA });
        eq(gc.calls[0].model, 'openai/gpt-oss-120b', 'writer model');
        eq(gc.calls[0].json, true, 'writer asks for JSON');
        ok(/^ai-/.test(made.id) && made.title === MANOR.title, 'generated case parsed, id assigned');
        let jsonErr = null;
        try { await gen.generateCase(fakeClient({ writer: '{"title": "ครึ่งๆ' }), { seed: seedA }); } catch (e) { jsonErr = e; }
        ok(jsonErr && jsonErr.code === 'json', 'malformed JSON throws code json');

        // ---------- verifyCase ----------
        const good = await gen.verifyCase(fakeClient(), clone(MANOR));
        eq([good.passed, good.reasons], [true, []], 'good case passes');
        eq(good.solveRuns, [KILLER, KILLER], 'solveRuns recorded');
        eq(good.earlyGuess, { killerId: WRONG, confidence: 0.4 }, 'earlyGuess recorded');

        const vc = fakeClient();
        await gen.verifyCase(vc, clone(MANOR));
        const solverCalls = vc.calls.filter(c => c.model !== gen.WRITER_MODEL);
        eq(solverCalls.length, 3, '2 solve + 1 early call');
        ok(solverCalls.every(c => c.model === 'qwen/qwen3.8-27b'), 'solver model');
        const fullText = JSON.stringify(solverCalls[0].messages);
        const earlyText = JSON.stringify(solverCalls[2].messages);
        const ch3 = MANOR.chapters[2].publicClues[0].id;
        ok(fullText.includes(ch3) && !earlyText.includes(ch3), 'early test sees chapter 1 only');
        ok(!fullText.includes(MANOR.characters[0].secret) && !fullText.includes(MANOR.solution.explanation), 'solver sees public info only');
        ok(!fullText.includes('isKiller') && !fullText.includes('motive'), 'no isKiller/motive sent');

        const schemaBad = clone(MANOR); schemaBad.characters.pop();
        const sv = await gen.verifyCase(fakeClient(), schemaBad);
        eq(sv.passed, false, 'schema invalid fails');
        eq(sv.reasons, ['schema:' + validateCase(schemaBad).errors[0]], 'schema reason from validator');

        const wrongOnce = await gen.verifyCase(fakeClient({ solver: [{ killerId: KILLER, confidence: 0.8 }, { killerId: WRONG, confidence: 0.8 }, { killerId: WRONG, confidence: 0.2 }] }), clone(MANOR));
        eq([wrongOnce.passed, wrongOnce.reasons], [false, ['solve']], 'solver wrong once of twice -> solve');
        const wrongFirst = await gen.verifyCase(fakeClient({ solver: [{ killerId: WRONG, confidence: 0.8 }, { killerId: KILLER, confidence: 0.8 }] }), clone(MANOR));
        eq(wrongFirst.reasons, ['solve'], 'solver wrong first -> solve');
        const garbled = await gen.verifyCase(fakeClient({ solver: ['I think it is the doctor', { killerId: KILLER, confidence: 0.8 }] }), clone(MANOR));
        eq(garbled.reasons, ['solve'], 'unparseable solver answer -> solve');

        const tooEasy = await gen.verifyCase(fakeClient({ solver: [{ killerId: KILLER, confidence: 0.9 }, { killerId: KILLER, confidence: 0.9 }, { killerId: KILLER, confidence: 0.7 }] }), clone(MANOR));
        eq([tooEasy.passed, tooEasy.reasons], [false, ['too-easy']], 'early confident & correct -> too-easy');
        const unsure = await gen.verifyCase(fakeClient({ solver: [{ killerId: KILLER, confidence: 0.9 }, { killerId: KILLER, confidence: 0.9 }, { killerId: KILLER, confidence: 0.5 }] }), clone(MANOR));
        eq(unsure.passed, true, 'early correct but unsure passes');
        const wrongSure = await gen.verifyCase(fakeClient({ solver: [{ killerId: KILLER, confidence: 0.9 }, { killerId: KILLER, confidence: 0.9 }, { killerId: WRONG, confidence: 0.95 }] }), clone(MANOR));
        eq(wrongSure.passed, true, 'early confident but wrong passes');

        const banned = clone(MANOR); banned.intro = banned.intro + ' แล้วอัปคลิปลง YouTube';
        const bv = await gen.verifyCase(fakeClient(), banned);
        eq([bv.passed, bv.reasons], [false, ['content']], 'banned keyword -> content');

        const apiFail = await gen.verifyCase(fakeClient({ solver: [new Error('socket hang up')] }), clone(MANOR));
        eq([apiFail.passed, apiFail.reasons], [false, ['api']], 'solver API error -> api');

        // solver model-not-found -> retried with openai/gpt-oss-20b
        const nf = Object.assign(new Error('The model `qwen/qwen3.8-27b` does not exist'), { status: 404 });
        const fb = fakeClient({ onCall: (req) => { if (req.model === 'qwen/qwen3.8-27b') throw nf; return undefined; } });
        const fbv = await gen.verifyCase(fb, clone(MANOR));
        eq(fbv.passed, true, 'fallback solver passes');
        ok(fb.calls.some(c => c.model === 'openai/gpt-oss-20b'), 'retried with openai/gpt-oss-20b');
        const fb2 = fakeClient({ onCall: (req) => { if (req.model === 'qwen/qwen3.8-27b') throw Object.assign(new Error('not found'), { status: 404 }); return undefined; } });
        eq((await gen.verifyCase(fb2, clone(MANOR))).passed, true, 'HTTP 404 alone triggers fallback');
        const fb3 = fakeClient({ onCall: (req) => { if (req.model === 'qwen/qwen3.8-27b') throw Object.assign(new Error('rate limit'), { status: 429 }); return undefined; } });
        const fb3v = await gen.verifyCase(fb3, clone(MANOR));
        ok(!fb3.calls.some(c => c.model === 'openai/gpt-oss-20b') && fb3v.reasons[0] === 'api', '429 does not fall back');

        // ---------- createGroqClient ----------
        const fetchCalls = [];
        const okFetch = async (url, opts) => {
            fetchCalls.push({ url, opts });
            return { ok: true, status: 200, json: async () => ({ choices: [{ message: { content: '{"a":1}' } }] }), text: async () => '' };
        };
        const gq = gen.createGroqClient(KEY, { fetchImpl: okFetch });
        eq(await gq.chat({ model: 'm', messages: [{ role: 'user', content: 'hi' }], json: true }), '{"a":1}', 'client returns content');
        eq(fetchCalls[0].url, 'https://api.groq.com/openai/v1/chat/completions', 'groq url');
        const body = JSON.parse(fetchCalls[0].opts.body);
        eq([fetchCalls[0].opts.method, body.model, body.response_format], ['POST', 'm', { type: 'json_object' }], 'json body');
        eq(fetchCalls[0].opts.headers.Authorization, `Bearer ${KEY}`, 'bearer header');
        await gq.chat({ model: 'm', messages: [], json: false });
        ok(!('response_format' in JSON.parse(fetchCalls[1].opts.body)), 'no response_format when json false');

        const cutFetch = async () => ({ ok: true, status: 200, json: async () => ({ choices: [{ finish_reason: 'length', message: { content: '{"title":"ครึ่ง' } }] }), text: async () => '' });
        let ecut = null;
        try { await gen.createGroqClient(KEY, { fetchImpl: cutFetch }).chat({ model: 'm', messages: [], json: true }); } catch (e) { ecut = e; }
        ok(ecut && ecut.code === 'json' && ecut.raw.includes('ครึ่ง'), 'truncated JSON output -> code json');
        const echoFetch = async () => ({ ok: false, status: 401, json: async () => ({ error: { message: `Invalid API Key ${KEY}` } }), text: async () => JSON.stringify({ error: { message: `Invalid API Key ${KEY}` } }) });
        let e401 = null;
        try { await gen.createGroqClient(KEY, { fetchImpl: echoFetch }).chat({ model: 'm', messages: [] }); } catch (e) { e401 = e; }
        ok(e401 && e401.status === 401 && !e401.message.includes(KEY) && !String(e401.stack).includes(KEY), 'HTTP error redacts key');
        const nfFetch = async () => ({ ok: false, status: 404, json: async () => ({ error: { message: 'The model `x` does not exist' } }), text: async () => '{"error":{"message":"The model `x` does not exist"}}' });
        let e404 = null;
        try { await gen.createGroqClient(KEY, { fetchImpl: nfFetch }).chat({ model: 'x', messages: [] }); } catch (e) { e404 = e; }
        ok(e404 && e404.status === 404 && /model/.test(e404.message), '404 keeps model message');
        const hangFetch = (url, opts) => new Promise((resolve, reject) => {
            opts.signal.addEventListener('abort', () => reject(Object.assign(new Error('aborted'), { name: 'AbortError' })));
        });
        let eto = null;
        try { await gen.createGroqClient(KEY, { fetchImpl: hangFetch }).chat({ model: 'm', messages: [], timeoutMs: 20 }); } catch (e) { eto = e; }
        ok(eto && /timeout/i.test(eto.message), 'timeout rejects');

        // ---------- startRefill ----------
        const DAY = Date.UTC(2026, 11, 7, 10, 0, 0);

        // good case -> stored verified in the real pool; stops at target
        await realPool.init();
        {
            const tm = fakeTimers(DAY);
            const cap = captureLog();
            const h = gen.startRefill({ client: fakeClient(), pool: realPool, target: 2, now: tm.now, setTimer: tm.setTimer, clearTimer: tm.clearTimer, log: cap.log });
            await waitIdle(h);
            const ai = realPool.list({}).filter(r => r.source === 'ai');
            eq(ai.map(r => r.status), ['verified', 'verified'], 'good cases stored verified');
            eq(realPool.freshAiCount(), 2, 'stops at target');
            ok(ai.every(r => r.checks.passed === true && Array.isArray(r.checks.reasons)), 'checks stored');
            h.stop();
        }

        // malformed JSON / schema invalid -> stored rejected with reason
        {
            const tm = fakeTimers(DAY);
            const cap = captureLog();
            let n = 0;
            const writer = () => { n += 1; if (n === 1) return 'Sorry, here is your case: {broken'; const c = clone(MANOR); c.witnesses.pop(); return JSON.stringify(c); };
            const before = realPool.list({ status: 'rejected' }).length;
            const h = gen.startRefill({ client: fakeClient({ writer }), pool: realPool, target: 3, dailyCap: 2, now: tm.now, setTimer: tm.setTimer, clearTimer: tm.clearTimer, log: cap.log });
            await waitIdle(h);
            const rej = realPool.list({ status: 'rejected' }).slice(before);
            eq(rej.length, 2, 'two rejected stored');
            eq(rej[0].checks.reasons, ['json'], 'malformed JSON -> rejected json');
            ok(/^schema:witnesses/.test(rej[1].checks.reasons[0]), 'schema invalid -> rejected schema:');
            h.stop();
        }

        // stops at freshAiCount >= 12 (default target)
        {
            const tm = fakeTimers(DAY);
            const pool = fakePool({ fresh: 9 });
            const cap = captureLog();
            const h = gen.startRefill({ client: fakeClient(), pool, now: tm.now, setTimer: tm.setTimer, clearTimer: tm.clearTimer, log: cap.log });
            await waitIdle(h);
            eq(pool.freshAiCount(), 12, 'refill fills to 12');
            eq(pool.added.length, 3, 'exactly 3 generated');
            const pool2 = fakePool({ fresh: 12 });
            const c2 = fakeClient();
            const h2 = gen.startRefill({ client: c2, pool: pool2, now: tm.now, setTimer: tm.setTimer, clearTimer: tm.clearTimer, log: cap.log });
            await waitIdle(h2);
            eq(c2.calls.length, 0, 'full pool -> no generation');
            h.stop(); h2.stop();
        }

        // client throws / timeout -> logs, backs off, no unhandled rejection
        {
            const tm = fakeTimers(DAY);
            const pool = fakePool({ fresh: 0 });
            const cap = captureLog();
            let fail = true;
            const client = fakeClient({ onCall: (req) => { if (fail && req.model === gen.WRITER_MODEL) throw new Error('Groq timeout after 180000ms'); return undefined; } });
            const h = gen.startRefill({ client, pool, target: 1, backoffMs: 60000, now: tm.now, setTimer: tm.setTimer, clearTimer: tm.clearTimer, log: cap.log });
            await waitIdle(h);
            eq(client.calls.length, 1, 'one failed call then stop');
            eq(pool.added.length, 0, 'nothing stored on writer API failure');
            ok(cap.lines.some(l => /timeout/.test(l)), 'failure logged');
            eq(tm.pending().map(t => t.ms), [60000], 'backoff timer scheduled');
            // onDrawn during backoff does not bypass the backoff
            pool.listeners.forEach(fn => fn('x'));
            await waitIdle(h);
            eq(client.calls.length, 1, 'no call during backoff');
            tm.advance(60000);
            await waitIdle(h);
            eq(client.calls.length, 2, 'retried after backoff');
            eq(tm.pending().map(t => t.ms), [120000], 'backoff doubles');
            fail = false;
            tm.advance(120000);
            await waitIdle(h);
            eq(pool.freshAiCount(), 1, 'recovers after backoff');
            eq(tm.pending().length, 0, 'no timer when full');
            h.stop();

            // verifier API failure: case stored rejected api, refill backs off
            const pool3 = fakePool();
            const c3 = fakeClient({ solver: [new Error('503 upstream')] });
            const h3 = gen.startRefill({ client: c3, pool: pool3, target: 1, now: tm.now, setTimer: tm.setTimer, clearTimer: tm.clearTimer, log: cap.log });
            await waitIdle(h3);
            eq(pool3.added.map(a => a.checks.reasons), [['api']], 'verify api failure stored with api');
            eq(tm.pending().map(t => t.ms), [60000], 'verify api failure backs off');
            h3.stop();
            eq(tm.pending().length, 0, 'stop clears timer');
        }

        // daily cap: 40 attempts per UTC day, resumes next day
        {
            const tm = fakeTimers(Date.UTC(2026, 11, 7, 23, 0, 0));
            const pool = fakePool();
            const cap = captureLog();
            const client = fakeClient({ writer: 'garbage' });
            const h = gen.startRefill({ client, pool, now: tm.now, setTimer: tm.setTimer, clearTimer: tm.clearTimer, log: cap.log });
            await waitIdle(h);
            eq(pool.added.length, 40, '40 attempts then stop');
            eq(client.calls.length, 40, 'no 41st call');
            const p = tm.pending();
            eq(p.length, 1, 'cap timer scheduled');
            ok(p[0].at >= Date.UTC(2026, 11, 8) && p[0].at <= Date.UTC(2026, 11, 8, 0, 5), 'resumes at next UTC midnight');
            pool.listeners.forEach(fn => fn('x'));
            await waitIdle(h);
            eq(client.calls.length, 40, 'onDrawn does not bypass cap');
            tm.advance(Date.UTC(2026, 11, 8, 0, 5) - tm.now());
            await waitIdle(h);
            eq(client.calls.length, 80, 'resumes next day with fresh cap');
            h.stop();
        }

        // onDrawn triggers another run; one generation at a time
        {
            const tm = fakeTimers(DAY);
            const pool = fakePool({ fresh: 12 });
            const cap = captureLog();
            const client = fakeClient();
            const h = gen.startRefill({ client, pool, now: tm.now, setTimer: tm.setTimer, clearTimer: tm.clearTimer, log: cap.log });
            await waitIdle(h);
            eq(client.calls.length, 0, 'full pool idle');
            eq(pool.listeners.length, 1, 'refill subscribed to onDrawn');
            pool.setFresh(10);
            pool.listeners[0]('case-x');
            pool.listeners[0]('case-y');
            pool.listeners[0]('case-z');
            await waitIdle(h);
            eq(pool.freshAiCount(), 12, 'onDrawn refilled the pool');
            eq(pool.added.length, 2, 'two generations after draw');
            eq(client.maxActive, 1, 'one generation at a time');
            h.stop();
            pool.setFresh(0);
            pool.listeners[0]('after-stop');
            await waitIdle(h);
            eq(pool.added.length, 2, 'stopped refill ignores onDrawn');
        }

        // API key never in stored checks or logs (real client, fake fetch)
        {
            const tm = fakeTimers(DAY);
            const pool = fakePool();
            const cap = captureLog();
            let i = 0;
            const fetchImpl = async (url, opts) => {
                i += 1;
                const req = JSON.parse(opts.body);
                if (i === 1) return { ok: false, status: 401, json: async () => ({ error: { message: `Invalid API Key ${KEY}` } }), text: async () => `{"error":{"message":"Invalid API Key ${KEY}"}}` };
                if (i === 2) throw new Error(`connect failed for ${opts.headers.Authorization}`);
                let content;
                if (req.model === gen.WRITER_MODEL) content = JSON.stringify(MANOR);
                else content = JSON.stringify({ killerId: KILLER, confidence: 0.3 });
                return { ok: true, status: 200, json: async () => ({ choices: [{ message: { content } }] }), text: async () => '' };
            };
            const client = gen.createGroqClient(KEY, { fetchImpl });
            const h = gen.startRefill({ client, pool, target: 1, now: tm.now, setTimer: tm.setTimer, clearTimer: tm.clearTimer, log: cap.log });
            await waitIdle(h);
            tm.advance(60000); await waitIdle(h);
            tm.advance(120000); await waitIdle(h);
            eq(pool.freshAiCount(), 1, 'real client path verified');
            const stored = JSON.stringify(pool.added.map(a => a.checks)) + JSON.stringify(pool.added.map(a => a.caseObj));
            ok(!stored.includes(KEY), 'key not in stored checks');
            ok(cap.lines.length >= 2, 'errors were logged');
            ok(!cap.lines.join('\n').includes(KEY), 'key not in log lines');
            ok(!cap.lines.join('\n').includes('TESTSECRET'), 'no key fragment in log lines');
            h.stop();
        }

        await flush();
        eq(unhandled, 0, 'no unhandled rejections');
        console.log(`MYSTERY_GENERATOR OK (${checks} checks)`);
    } finally {
        fs.rmSync(dir, { recursive: true, force: true });
    }
})().catch(e => { console.error(e); process.exit(1); });

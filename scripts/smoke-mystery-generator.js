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
 * Fake client. Writer calls return `writer` (string or function). Solver calls are routed by what
 * they contain: giveaway judge, full view (chapter-3 clue present; `full` answers cycle), chapter-2
 * view, chapter-1 view. Each answer: object (JSON-encoded), string (raw) or Error (thrown).
 */
const CH2_ID = MANOR.chapters[1].publicClues[0].id;
const CH3_ID = MANOR.chapters[2].publicClues[0].id;
const DEFAULT_SOLVER = {
    full: [{ killerId: KILLER, confidence: 0.9 }],
    ch1: { killerId: WRONG, confidence: 0.4 },
    ch2: { killerId: KILLER, confidence: 0.6 },
    giveaway: { giveawayClueIds: [] },
};
const kindOf = req => {
    const text = JSON.stringify(req.messages);
    if (text.includes('giveawayClueIds')) return 'giveaway';
    if (text.includes(CH3_ID)) return 'full';
    if (text.includes(CH2_ID)) return 'ch2';
    return 'ch1';
};
function fakeClient({ writer = JSON.stringify(MANOR), solver = {}, onCall = null } = {}) {
    const calls = [];
    const answers = { ...DEFAULT_SOLVER, ...solver };
    let fullIndex = 0;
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
                const kind = kindOf(req);
                req.kind = kind;
                let a = answers[kind];
                if (kind === 'full') {
                    const list = Array.isArray(a) ? a : [a];
                    a = list[fullIndex % list.length];
                    fullIndex += 1;
                }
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
        ok(longest < 11000, `writer prompt stays small (${longest} chars)`);
        const cx = prompts.compactExample(MANOR);
        eq([cx.characters.length, cx.witnesses.length, cx.chapters.length], [1, 1, 1], 'compact example abbreviated');
        ok(cx.characters.some(c => c.isKiller) && cx.solution.killerId === KILLER, 'compact example keeps killer + solution');
        var wtext2 = () => prompts.buildWriterMessages({ seed: seedA, example: MANOR }).map(m => m.content).join('\n');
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

        // ---------- parseCaseText ----------
        eq(gen.parseCaseText(JSON.stringify(MANOR)).title, MANOR.title, 'plain case parses');
        assert.throws(() => gen.parseCaseText('{"a": "ครึ่ง')); checks += 1;
        assert.throws(() => gen.parseCaseText('[1, 2]')); checks += 1;
        let schemaErr = null;
        const rejectedBySchema = fakeClient({ onCall: req => {
            if (req.model === gen.WRITER_MODEL) throw Object.assign(new Error('Groq HTTP 400: Generated JSON does not match the expected schema'), { status: 400, code: 'json', raw: '["fragment"]' });
            return undefined;
        } });
        try { await gen.generateCase(rejectedBySchema, { seed: seedA }); } catch (e) { schemaErr = e; }
        ok(schemaErr && schemaErr.code === 'json' && schemaErr.raw === '["fragment"]', 'Groq schema rejection surfaces as code json with raw');

        // ---------- generateCase ----------
        const gc = fakeClient();
        const made = await gen.generateCase(gc, { seed: seedA });
        eq(gc.calls[0].model, 'openai/gpt-oss-120b', 'writer model');
        eq(gc.calls[0].json, true, 'writer asks for JSON');
        ok(/^ai-/.test(made.id) && made.title === MANOR.title, 'generated case parsed, id assigned');
        // strict JSON schema for the writer; privateClues travel as an array and are converted back
        const sch = gc.calls[0].jsonSchema;
        ok(sch && sch.type === 'object' && sch.additionalProperties === false, 'writer sends a strict JSON schema');
        eq([sch.properties.characters.minItems, sch.properties.characters.maxItems, sch.properties.witnesses.minItems, sch.properties.chapters.maxItems], [5, 5, 3, 3], 'schema fixes the counts');
        eq(sch.properties.tone.enum, [seedA.tone], 'schema pins the seed tone');
        eq(sch.properties.chapters.items.properties.privateClues.type, 'array', 'privateClues is an array in the writer schema');
        const asWriter = clone(MANOR);
        asWriter.chapters.forEach(ch => { ch.privateClues = Object.entries(ch.privateClues).map(([personId, c]) => ({ personId, id: c.id, text: c.text })); });
        const conv = await gen.generateCase(fakeClient({ writer: JSON.stringify(asWriter) }), { seed: seedA });
        eq(conv.chapters.map(ch => ch.privateClues), MANOR.chapters.map(ch => ch.privateClues), 'writer privateClues array -> object');
        eq(validateCase(conv).ok, true, 'converted writer output validates');
        const sorted = (o) => JSON.stringify(Object.keys(o).sort());
        const walk = (node, path) => {
            if (node.type === 'object') {
                ok(node.additionalProperties === false && sorted(node.properties) === JSON.stringify(node.required.slice().sort()), `strict object at ${path}`);
                Object.entries(node.properties).forEach(([k, v]) => walk(v, `${path}.${k}`));
            } else if (node.type === 'array') walk(node.items, `${path}[]`);
        };
        walk(sch, 'case');
        // 413 "Request too large" -> retry once with max tokens cut by the reported overshoot
        {
            const seen = [];
            const c413 = fakeClient({ onCall: req => {
                if (req.model !== gen.WRITER_MODEL) return undefined;
                seen.push(req.maxTokens);
                if (seen.length === 1) throw Object.assign(new Error('Groq HTTP 413: Request too large for model `openai/gpt-oss-120b` on tokens per minute (TPM): Limit 8000, Requested 8350, please reduce'), { status: 413 });
                return undefined;
            } });
            const r413 = await gen.generateCase(c413, { seed: seedA });
            eq(seen, [gen.WRITER_MAX_TOKENS, gen.WRITER_MAX_TOKENS - 350 - 100], '413 retried once with smaller max tokens');
            ok(r413 && r413.title === MANOR.title, '413 retry returns the case');
            let e2 = null;
            const always = fakeClient({ onCall: req => { if (req.model === gen.WRITER_MODEL) throw Object.assign(new Error('Groq HTTP 413: Limit 8000, Requested 9000'), { status: 413 }); return undefined; } });
            try { await gen.generateCase(always, { seed: seedA }); } catch (e) { e2 = e; }
            ok(e2 && e2.status === 413 && always.calls.length === 2, 'second 413 is thrown (no loop)');
            let e3 = null;
            const huge = fakeClient({ onCall: req => { if (req.model === gen.WRITER_MODEL) throw Object.assign(new Error('Groq HTTP 413: Limit 8000, Requested 12000'), { status: 413 }); return undefined; } });
            try { await gen.generateCase(huge, { seed: seedA }); } catch (e) { e3 = e; }
            ok(e3 && huge.calls.length === 1, 'no retry when the cut would leave too few tokens');
        }
        let jsonErr = null;
        try { await gen.generateCase(fakeClient({ writer: '{"title": "ครึ่งๆ' }), { seed: seedA }); } catch (e) { jsonErr = e; }
        ok(jsonErr && jsonErr.code === 'json', 'malformed JSON throws code json');

        // ---------- verifyCase ----------
        const K = (confidence) => ({ killerId: KILLER, confidence });
        const W = (confidence) => ({ killerId: WRONG, confidence });
        const good = await gen.verifyCase(fakeClient(), clone(MANOR));
        eq([good.passed, good.reasons], [true, []], 'good case passes');
        eq(good.solveRuns, [KILLER, KILLER], 'solveRuns recorded');
        eq(good.earlyGuess, { killerId: WRONG, confidence: 0.4 }, 'earlyGuess recorded (chapter 1)');

        const vc = fakeClient();
        await gen.verifyCase(vc, clone(MANOR));
        const solverCalls = vc.calls.filter(c => c.model !== gen.WRITER_MODEL);
        eq(solverCalls.map(c => c.kind), ['full', 'full', 'ch1', 'ch2', 'giveaway'], '2 solve + ch1 + ch2 + giveaway judge');
        ok(solverCalls.every(c => c.model === 'qwen/qwen3.8-27b'), 'solver model for every check');
        const fullText = JSON.stringify(solverCalls[0].messages);
        const earlyText = JSON.stringify(solverCalls[2].messages);
        const ch2Text = JSON.stringify(solverCalls[3].messages);
        ok(fullText.includes(CH3_ID) && !earlyText.includes(CH2_ID) && !earlyText.includes(CH3_ID), 'early test sees chapter 1 only');
        ok(ch2Text.includes(CH2_ID) && !ch2Text.includes(CH3_ID), 'ch2 test sees chapters 1-2 only');
        ok(!fullText.includes(MANOR.characters[0].secret) && !fullText.includes(MANOR.solution.explanation), 'solver sees public info only');
        ok(!fullText.includes('isKiller') && !fullText.includes('motive'), 'no isKiller/motive sent');
        const judgeText = JSON.stringify(solverCalls[4].messages);
        ok(judgeText.includes(KILLER) && judgeText.includes(CH3_ID) && !judgeText.includes(MANOR.solution.explanation), 'judge gets killer + public clues only');

        const schemaBad = clone(MANOR); schemaBad.characters.pop();
        const sv = await gen.verifyCase(fakeClient(), schemaBad);
        eq(sv.passed, false, 'schema invalid fails');
        eq(sv.reasons, ['schema:' + validateCase(schemaBad).errors[0]], 'schema reason from validator');

        const wrongOnce = await gen.verifyCase(fakeClient({ solver: { full: [K(0.8), W(0.8)] } }), clone(MANOR));
        eq([wrongOnce.passed, wrongOnce.reasons], [false, ['solve']], 'solver wrong once of twice -> solve');
        const wrongFirst = await gen.verifyCase(fakeClient({ solver: { full: [W(0.8), K(0.8)] } }), clone(MANOR));
        eq(wrongFirst.reasons, ['solve'], 'solver wrong first -> solve');
        const garbled = await gen.verifyCase(fakeClient({ solver: { full: ['I think it is the doctor', K(0.8)] } }), clone(MANOR));
        eq(garbled.reasons, ['solve'], 'unparseable solver answer -> solve');

        const tooEasy = await gen.verifyCase(fakeClient({ solver: { ch1: K(0.7) } }), clone(MANOR));
        eq([tooEasy.passed, tooEasy.reasons], [false, ['too-easy']], 'early confident & correct -> too-easy');
        const unsure = await gen.verifyCase(fakeClient({ solver: { ch1: K(0.5) } }), clone(MANOR));
        eq(unsure.passed, true, 'early correct but unsure passes');
        const wrongSure = await gen.verifyCase(fakeClient({ solver: { ch1: W(0.95) } }), clone(MANOR));
        eq(wrongSure.passed, true, 'early confident but wrong passes');

        // chapter-2 obviousness gate
        const ch2Easy = await gen.verifyCase(fakeClient({ solver: { ch2: K(0.85) } }), clone(MANOR));
        eq([ch2Easy.passed, ch2Easy.reasons], [false, ['too-easy-ch2']], 'ch2 confident & correct -> too-easy-ch2');
        eq((await gen.verifyCase(fakeClient({ solver: { ch2: K(0.84) } }), clone(MANOR))).passed, true, 'ch2 correct at 0.84 passes');
        eq((await gen.verifyCase(fakeClient({ solver: { ch2: W(0.95) } }), clone(MANOR))).passed, true, 'ch2 confident but wrong passes');
        const ch1Before = await gen.verifyCase(fakeClient({ solver: { ch1: K(0.9), ch2: K(0.9) } }), clone(MANOR));
        eq(ch1Before.reasons, ['too-easy'], 'ch1 gate runs before ch2 gate');

        // giveaway judge
        const give = await gen.verifyCase(fakeClient({ solver: { giveaway: { giveawayClueIds: [CH2_ID] } } }), clone(MANOR));
        eq([give.passed, give.reasons], [false, ['giveaway']], 'single-clue giveaway -> giveaway');
        eq((await gen.verifyCase(fakeClient({ solver: { giveaway: { giveawayClueIds: ['not-a-clue'] } } }), clone(MANOR))).passed, true, 'judge ids that are not public clues are ignored');
        eq((await gen.verifyCase(fakeClient({ solver: { giveaway: 'no idea' } }), clone(MANOR))).reasons, ['giveaway'], 'unparseable judge answer -> giveaway (strict)');
        eq((await gen.verifyCase(fakeClient({ solver: { giveaway: '<think>x</think>```json\n{"giveawayClueIds":[]}\n```' } }), clone(MANOR))).passed, true, 'judge answer in fences parsed');

        // names-killer (deterministic): killer's name next to a guilt word in a public clue or narration
        const named = clone(MANOR);
        named.chapters[1].publicClues[0].text = 'สมุดบัญชีของหมอกิตติเขียนว่า เติมยาพิษลงแก้วชา';
        const nv = await gen.verifyCase(fakeClient(), named);
        eq([nv.passed, nv.reasons], [false, ['names-killer']], 'killer named with guilt word in clue -> names-killer');
        const namedNarr = clone(MANOR);
        namedNarr.chapters[2].narration += ` ${KILLER} คือฆาตกร`;
        eq((await gen.verifyCase(fakeClient(), namedNarr)).reasons, ['names-killer'], 'killer id + guilt word in narration -> names-killer');
        eq(gen.findKillerNamed(clone(MANOR)), [], 'neutral mentions of the killer are fine');
        for (const seed of SEEDS) eq(gen.findKillerNamed(seed), [], `seed ${seed.id} passes names-killer`);
        const nc = fakeClient();
        await gen.verifyCase(nc, named);
        eq(nc.calls.length, 0, 'deterministic gate runs before any solver call');

        // key-clues-spread (deterministic): >= 2 chapters including chapter 3
        for (const seed of SEEDS) eq(gen.keyCluesSpread(seed), true, `seed ${seed.id} key clues spread`);
        const noCh3 = clone(MANOR);
        noCh3.solution.keyClueIds = noCh3.solution.keyClueIds.filter(id => !noCh3.chapters[2].publicClues.some(c => c.id === id));
        eq((await gen.verifyCase(fakeClient(), noCh3)).reasons, ['key-clues-spread'], 'no chapter-3 key clue -> key-clues-spread');
        const onlyCh3 = clone(MANOR);
        onlyCh3.solution.keyClueIds = onlyCh3.chapters[2].publicClues.map(c => c.id);
        eq((await gen.verifyCase(fakeClient(), onlyCh3)).reasons, ['key-clues-spread'], 'key clues from one chapter -> key-clues-spread');

        const banned = clone(MANOR); banned.intro = banned.intro + ' แล้วอัปคลิปลง YouTube';
        const bv = await gen.verifyCase(fakeClient(), banned);
        eq([bv.passed, bv.reasons], [false, ['content']], 'banned keyword -> content');

        const apiFail = await gen.verifyCase(fakeClient({ solver: { full: [new Error('socket hang up')] } }), clone(MANOR));
        eq([apiFail.passed, apiFail.reasons], [false, ['api']], 'solver API error -> api');
        const judgeFail = await gen.verifyCase(fakeClient({ solver: { giveaway: new Error('socket hang up') } }), clone(MANOR));
        eq(judgeFail.reasons, ['api'], 'judge API error -> api');
        let seenErr = null;
        await gen.verifyCase(fakeClient({ solver: { full: [Object.assign(new Error('rate'), { status: 429, retryAfterMs: 7000 })] } }), clone(MANOR), { onApiError: e => { seenErr = e; } });
        ok(seenErr && seenErr.status === 429 && seenErr.retryAfterMs === 7000, 'onApiError receives the API error');

        // short solver 429 -> wait Retry-After and retry the same call (max 2 retries); long 429 -> api
        {
            const slept = [];
            const sleep = ms => { slept.push(ms); return Promise.resolve(); };
            let left = 2;
            const c = fakeClient({ onCall: req => { if (req.model !== gen.WRITER_MODEL && left > 0) { left -= 1; throw Object.assign(new Error('Groq HTTP 429'), { status: 429, retryAfterMs: 8000 }); } return undefined; } });
            const r = await gen.verifyCase(c, clone(MANOR), { sleep });
            eq([r.passed, slept], [true, [8000, 8000]], 'short 429 waited and retried');
            const slept2 = [];
            const c2 = fakeClient({ onCall: req => { if (req.model !== gen.WRITER_MODEL) throw Object.assign(new Error('Groq HTTP 429'), { status: 429, retryAfterMs: 8000 }); return undefined; } });
            const r2 = await gen.verifyCase(c2, clone(MANOR), { sleep: ms => { slept2.push(ms); return Promise.resolve(); } });
            eq([r2.reasons, slept2.length], [['api'], 2], 'gives up after 2 retries');
            const slept3 = [];
            const r3 = await gen.verifyCase(fakeClient({ solver: { full: [Object.assign(new Error('429'), { status: 429, retryAfterMs: 45000 })] } }), clone(MANOR), { sleep: ms => { slept3.push(ms); return Promise.resolve(); } });
            eq([r3.reasons, slept3], [['api'], []], 'long Retry-After is not waited inside verify');
        }

        // prompts state the new rules
        for (const needle of ['2 different chapters', 'chapter-3', 'NO SINGLE CLUE', 'most obviously suspicious', 'motives as strong', 'provinces']) {
            ok(wtext2().includes(needle), `writer prompt states: ${needle}`);
        }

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
        await gq.chat({ model: 'm', messages: [], json: true, jsonSchema: { type: 'object', properties: {}, required: [], additionalProperties: false } });
        eq(JSON.parse(fetchCalls[2].opts.body).response_format, { type: 'json_schema', json_schema: { name: 'mystery_case', strict: true, schema: { type: 'object', properties: {}, required: [], additionalProperties: false } } }, 'jsonSchema -> strict json_schema response_format');

        const cutFetch = async () => ({ ok: true, status: 200, json: async () => ({ choices: [{ finish_reason: 'length', message: { content: '{"title":"ครึ่ง' } }] }), text: async () => '' });
        let ecut = null;
        try { await gen.createGroqClient(KEY, { fetchImpl: cutFetch }).chat({ model: 'm', messages: [], json: true }); } catch (e) { ecut = e; }
        ok(ecut && ecut.code === 'json' && ecut.raw.includes('ครึ่ง'), 'truncated JSON output -> code json');
        const hdrFetch = value => async () => ({ ok: false, status: 429, headers: { get: name => (name.toLowerCase() === 'retry-after' ? value : null) }, json: async () => ({}), text: async () => '{"error":{"message":"Rate limit reached"}}' });
        for (const [value, want] of [['12', 12000], ['1.5', 1500], [null, undefined]]) {
            let er = null;
            try { await gen.createGroqClient(KEY, { fetchImpl: hdrFetch(value) }).chat({ model: 'm', messages: [] }); } catch (e) { er = e; }
            ok(er && er.status === 429 && er.retryAfterMs === want, `retry-after ${value} -> ${want}`);
        }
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
            const h = gen.startRefill({ client: fakeClient(), pool: realPool, target: 2, now: tm.now, setTimer: tm.setTimer, clearTimer: tm.clearTimer, log: cap.log, minIntervalMs: 0 });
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
            const h = gen.startRefill({ client: fakeClient({ writer }), pool: realPool, target: 3, dailyCap: 2, now: tm.now, setTimer: tm.setTimer, clearTimer: tm.clearTimer, log: cap.log, minIntervalMs: 0 });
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
            const h = gen.startRefill({ client: fakeClient(), pool, now: tm.now, setTimer: tm.setTimer, clearTimer: tm.clearTimer, log: cap.log, minIntervalMs: 0 });
            await waitIdle(h);
            eq(pool.freshAiCount(), 12, 'refill fills to 12');
            eq(pool.added.length, 3, 'exactly 3 generated');
            const pool2 = fakePool({ fresh: 12 });
            const c2 = fakeClient();
            const h2 = gen.startRefill({ client: c2, pool: pool2, now: tm.now, setTimer: tm.setTimer, clearTimer: tm.clearTimer, log: cap.log, minIntervalMs: 0 });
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
            const h = gen.startRefill({ client, pool, target: 1, backoffMs: 60000, now: tm.now, setTimer: tm.setTimer, clearTimer: tm.clearTimer, log: cap.log, minIntervalMs: 0 });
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
            const c3 = fakeClient({ solver: { full: [new Error('503 upstream')] } });
            const h3 = gen.startRefill({ client: c3, pool: pool3, target: 1, now: tm.now, setTimer: tm.setTimer, clearTimer: tm.clearTimer, log: cap.log, minIntervalMs: 0 });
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
            const h = gen.startRefill({ client, pool, now: tm.now, setTimer: tm.setTimer, clearTimer: tm.clearTimer, log: cap.log, minIntervalMs: 0 });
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
            const h = gen.startRefill({ client, pool, now: tm.now, setTimer: tm.setTimer, clearTimer: tm.clearTimer, log: cap.log, minIntervalMs: 0 });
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

        // minIntervalMs (default 90 s) between attempts, success or failure
        {
            const tm = fakeTimers(DAY);
            const pool = fakePool();
            const cap = captureLog();
            let n = 0;
            const client = fakeClient({ writer: () => { n += 1; return n === 1 ? JSON.stringify(MANOR) : 'garbage'; } });
            const h = gen.startRefill({ client, pool, target: 5, now: tm.now, setTimer: tm.setTimer, clearTimer: tm.clearTimer, log: cap.log });
            await waitIdle(h);
            eq(pool.added.length, 1, 'one attempt, then wait');
            eq(pool.added[0].checks.passed, true, 'first attempt verified');
            eq(tm.pending().map(t => t.ms), [90000], 'default min interval 90 s after success');
            pool.listeners.forEach(fn => fn('x'));
            await waitIdle(h);
            eq(pool.added.length, 1, 'onDrawn does not skip the interval');
            tm.advance(89999); await waitIdle(h);
            eq(pool.added.length, 1, 'no attempt before 90 s');
            tm.advance(1); await waitIdle(h);
            eq(pool.added.length, 2, 'next attempt after 90 s');
            eq(pool.added[1].checks.reasons, ['json'], 'second attempt rejected');
            eq(tm.pending().map(t => t.ms), [90000], 'min interval after a failure too');
            h.stop();
        }

        // 429 -> wait Retry-After (else backoffMs); never shorter than minIntervalMs
        {
            const rate = retryAfterMs => Object.assign(new Error('Groq HTTP 429: rate limit'), { status: 429, retryAfterMs });
            const run429 = async ({ err, minIntervalMs, where = 'writer' }) => {
                const tm = fakeTimers(DAY);
                const cap = captureLog();
                const pool = fakePool();
                const client = where === 'writer'
                    ? fakeClient({ onCall: req => { if (req.model === gen.WRITER_MODEL) throw err; return undefined; } })
                    : fakeClient({ solver: { full: [err] } });
                const opts = { client, pool, target: 1, backoffMs: 60000, now: tm.now, setTimer: tm.setTimer, clearTimer: tm.clearTimer, log: cap.log };
                if (minIntervalMs !== undefined) opts.minIntervalMs = minIntervalMs;
                const h = gen.startRefill(opts);
                await waitIdle(h);
                const ms = tm.pending().map(t => t.ms);
                h.stop();
                return ms;
            };
            eq(await run429({ err: rate(30000), minIntervalMs: 0 }), [30000], '429 waits Retry-After');
            eq(await run429({ err: rate(undefined), minIntervalMs: 0 }), [60000], '429 without Retry-After waits backoffMs');
            eq(await run429({ err: rate(30000) }), [90000], 'Retry-After shorter than min interval -> min interval');
            eq(await run429({ err: rate(200000) }), [200000], 'Retry-After longer than min interval wins');
            eq(await run429({ err: rate(45000), minIntervalMs: 0, where: 'solver' }), [45000], 'solver 429 honours Retry-After too');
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
                else if (opts.body.includes('giveawayClueIds')) content = JSON.stringify({ giveawayClueIds: [] });
                else content = JSON.stringify({ killerId: KILLER, confidence: 0.3 });
                return { ok: true, status: 200, json: async () => ({ choices: [{ message: { content } }] }), text: async () => '' };
            };
            const client = gen.createGroqClient(KEY, { fetchImpl });
            const h = gen.startRefill({ client, pool, target: 1, now: tm.now, setTimer: tm.setTimer, clearTimer: tm.clearTimer, log: cap.log, minIntervalMs: 0 });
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

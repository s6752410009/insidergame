/**
 * ปริศนาฆาตกรรม: นักเขียนคดี AI (Groq), ตัวตรวจว่าคดีไขได้จริง และงานเติมคลังคดีเบื้องหลัง
 *
 * ลำดับการตรวจ: validateCase -> ตัวกรองคำต้องห้าม -> นักสืบ AI ไข 2 รอบจากข้อมูลสาธารณะ (ต้องถูกทั้งคู่)
 * -> นักสืบเห็นแค่บทที่ 1 ต้องไม่ชี้ฆาตกรถูกด้วยความมั่นใจ >= 0.7
 * คีย์ API อยู่ใน closure ของ client เท่านั้น ข้อความ error ทุกอันถูกลบคีย์ก่อนโยนออกไป
 */
const { validateCase, publicView, loadSeedCases } = require('./caseSchema');
const { pickSeed, findBanned, buildWriterMessages, buildSolverMessages } = require('./prompts');

const GROQ_URL = 'https://api.groq.com/openai/v1/chat/completions';
const WRITER_MODEL = 'openai/gpt-oss-120b';
const SOLVER_MODEL = 'qwen/qwen3.8-27b';
const SOLVER_FALLBACK_MODEL = 'openai/gpt-oss-20b';
const SOLVE_RUNS = 2;
const EARLY_CONFIDENCE = 0.7;
const WRITER_TIMEOUT_MS = 240000;
const SOLVER_TIMEOUT_MS = 120000;
const MAX_BACKOFF_FACTOR = 32;
// Groq ฟรีจำกัด 8000 token/นาที และนับ max_completion_tokens + prompt (~3,500) เป็นยอดที่ขอ
const WRITER_MAX_TOKENS = 4300;

/* ---------------- Groq client ---------------- */

function createGroqClient(apiKey, { fetchImpl = globalThis.fetch } = {}) {
    const key = String(apiKey || '');
    const redact = text => {
        let s = String(text == null ? '' : text);
        if (key) s = s.split(key).join('***');
        return s.replace(/gsk_[A-Za-z0-9_-]{6,}/g, 'gsk_***');
    };
    const fail = (message, extra = {}) => Object.assign(new Error(redact(message)), extra);

    async function chat({ model, messages, json = false, timeoutMs = 60000, temperature, maxTokens, reasoningEffort } = {}) {
        const body = { model, messages };
        if (json) body.response_format = { type: 'json_object' };
        if (typeof temperature === 'number') body.temperature = temperature;
        if (typeof maxTokens === 'number') body.max_completion_tokens = maxTokens;
        if (reasoningEffort) body.reasoning_effort = reasoningEffort;

        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), timeoutMs);
        let res;
        try {
            res = await fetchImpl(GROQ_URL, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${key}` },
                body: JSON.stringify(body),
                signal: controller.signal,
            });
            if (!res.ok) {
                let text = '';
                try { text = await res.text(); } catch (e) { text = ''; }
                let info = {};
                try { info = (JSON.parse(text) || {}).error || {}; } catch (e) { info = {}; }
                const message = `Groq HTTP ${res.status}: ${info.message || text.slice(0, 300) || 'request failed'}`;
                const extra = { status: res.status };
                if (info.code === 'json_validate_failed') {
                    extra.code = 'json';
                    extra.raw = redact(String(info.failed_generation || ''));
                }
                throw fail(message, extra);
            }
            const data = await res.json();
            const choice = data && data.choices && data.choices[0];
            const content = choice && choice.message && choice.message.content;
            if (json && choice && choice.finish_reason === 'length') {
                throw fail('Groq: output cut off at max tokens', { status: res.status, code: 'json', raw: redact(String(content || '')) });
            }
            if (typeof content !== 'string' || !content.trim()) throw fail('Groq: empty response', { status: res.status });
            return content;
        } catch (error) {
            if (error && error.name === 'AbortError') throw fail(`Groq timeout after ${timeoutMs}ms`, { code: 'timeout' });
            // ห่อใหม่ทุกครั้ง: ไม่เก็บ stack/cause เดิมที่อาจมีคีย์
            const extra = {};
            if (error && typeof error.status === 'number') extra.status = error.status;
            if (error && typeof error.code === 'string') extra.code = error.code;
            if (error && typeof error.raw === 'string') extra.raw = error.raw;
            throw fail((error && error.message) || 'Groq request failed', extra);
        } finally {
            clearTimeout(timer);
        }
    }
    return { chat };
}

/* ---------------- JSON helpers ---------------- */

/** ตัด <think>…</think>, ```json fences และข้อความรอบนอกออก แล้ว parse วัตถุ JSON ตัวแรกถึงตัวสุดท้าย */
function extractJson(text) {
    if (typeof text !== 'string') throw new Error('not text');
    const s = text.replace(/<think>[\s\S]*?<\/think>/gi, '');
    const start = s.indexOf('{');
    const end = s.lastIndexOf('}');
    if (start < 0 || end <= start) throw new Error('no JSON object found');
    return JSON.parse(s.slice(start, end + 1));
}

function newCaseId() {
    const d = new Date().toISOString().slice(0, 10).replace(/-/g, '');
    return `ai-${d}-${Math.random().toString(36).slice(2, 8)}`;
}

let manorExample = null;
function defaultExample() {
    if (!manorExample) {
        const seeds = loadSeedCases();
        manorExample = seeds.find(c => c.id === 'seed-manor') || seeds[0];
    }
    return manorExample;
}

/* ---------------- writer ---------------- */

async function generateCase(client, { seed, example, rand = Math.random } = {}) {
    const drawn = seed || pickSeed(rand);
    const messages = buildWriterMessages({ seed: drawn, example: example || defaultExample() });
    const text = await client.chat({
        model: WRITER_MODEL, messages, json: true, timeoutMs: WRITER_TIMEOUT_MS,
        temperature: 0.9, maxTokens: WRITER_MAX_TOKENS, reasoningEffort: 'low',
    });
    let obj;
    try {
        obj = extractJson(text);
    } catch (error) {
        throw Object.assign(new Error('writer returned malformed JSON'), { code: 'json', raw: String(text).slice(0, 50000) });
    }
    if (obj && typeof obj === 'object' && !Array.isArray(obj)) obj.id = newCaseId();
    return obj;
}

/* ---------------- verifier ---------------- */

function isModelNotFound(error) {
    if (!error) return false;
    if (error.status === 404) return true;
    return error.status !== 429 && /model/i.test(String(error.message || ''));
}

function makeSolver(client) {
    let model = SOLVER_MODEL;
    return async function ask(view) {
        const messages = buildSolverMessages(view);
        let text;
        try {
            text = await client.chat({ model, messages, json: false, timeoutMs: SOLVER_TIMEOUT_MS, temperature: 0.2 });
        } catch (error) {
            if (model === SOLVER_FALLBACK_MODEL || !isModelNotFound(error)) throw error;
            model = SOLVER_FALLBACK_MODEL; // ใช้ตัวสำรองตลอดการตรวจคดีนี้
            text = await client.chat({ model, messages, json: false, timeoutMs: SOLVER_TIMEOUT_MS, temperature: 0.2 });
        }
        let ans;
        try { ans = extractJson(text); } catch (error) { return null; }
        if (!ans || typeof ans.killerId !== 'string') return null;
        let confidence = Number(ans.confidence);
        if (!Number.isFinite(confidence)) confidence = 1; // ไม่บอกความมั่นใจ = ถือว่ามั่นใจ (เข้มไว้ก่อน)
        return { killerId: ans.killerId.trim(), confidence: Math.max(0, Math.min(1, confidence)) };
    };
}

/**
 * ตรวจคดีหนึ่งคดี ไม่โยน error: { passed, reasons: [code], solveRuns: [killerId|'invalid'], earlyGuess }
 * reason codes: json, schema:<error แรก>, content, solve, too-easy, api
 */
async function verifyCase(client, caseObj) {
    const result = { passed: false, reasons: [], solveRuns: [], earlyGuess: null };
    const reject = reason => { result.reasons = [reason]; return result; };
    try {
        let obj = caseObj;
        if (typeof obj === 'string') {
            try { obj = extractJson(obj); } catch (error) { return reject('json'); }
        }
        const valid = validateCase(obj);
        if (!valid.ok) return reject(`schema:${valid.errors[0]}`);
        if (findBanned(obj).length) return reject('content');

        const killerId = obj.solution.killerId;
        const ask = makeSolver(client);
        try {
            for (let i = 0; i < SOLVE_RUNS; i += 1) {
                const ans = await ask(publicView(obj));
                result.solveRuns.push(ans ? ans.killerId : 'invalid');
                if (!ans || ans.killerId !== killerId) return reject('solve');
            }
            const early = await ask(publicView(obj, { upToChapter: 1 }));
            if (!early) return reject('solve'); // นักสืบตอบไม่เป็น JSON: ถือว่ายังพิสูจน์ไม่ได้
            result.earlyGuess = early;
            if (early.killerId === killerId && early.confidence >= EARLY_CONFIDENCE) return reject('too-easy');
        } catch (error) {
            return reject('api');
        }
        result.passed = true;
        return result;
    } catch (error) {
        return reject('api');
    }
}

/* ---------------- refill job ---------------- */

/**
 * เติมคลังให้มีคดี AI ที่ผ่านการตรวจและยังไม่เคยถูกจับ (plays 0) อย่างน้อย target คดี
 * ทีละคดี, สูงสุด dailyCap ครั้งต่อวัน (วันตาม UTC), API ล้มเหลว = รอ backoffMs (เพิ่มเป็นเท่าตัว)
 * เริ่มทันทีและเริ่มใหม่ทุกครั้งที่มีการจับคดี (pool.onDrawn) ไม่โยน error และไม่มี promise ค้าง reject
 */
function startRefill({
    client, pool, target = 12, dailyCap = 40, backoffMs = 60000,
    now = Date.now, setTimer = setTimeout, clearTimer = clearTimeout, log = console,
    rand = Math.random, example,
} = {}) {
    let stopped = false;
    let running = null;
    let rerun = false;
    let timer = null;
    let day = null;
    let attempts = 0;
    let failures = 0;

    const say = (level, msg) => {
        try { (log[level] || log.log || (() => {})).call(log, msg); } catch (error) { /* ignore */ }
    };
    const dayKey = () => new Date(now()).toISOString().slice(0, 10);
    const msToNextUtcDay = () => {
        const t = now();
        const d = new Date(t);
        return Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate() + 1) - t + 1000;
    };

    function schedule(ms) {
        if (timer) clearTimer(timer);
        timer = setTimer(() => { timer = null; kick(); }, ms);
        if (timer && typeof timer.unref === 'function') timer.unref();
    }

    function store(caseObj, checks) {
        try {
            pool.addCase(caseObj, { source: 'ai', checks });
        } catch (error) {
            say('error', `[mystery] store case failed: ${error.message}`);
        }
    }

    async function attempt() {
        const seed = pickSeed(rand);
        const checkedAt = () => new Date(now()).toISOString();
        let caseObj;
        try {
            caseObj = await generateCase(client, { seed, example, rand });
        } catch (error) {
            if (error && error.code === 'json') {
                const raw = typeof error.raw === 'string' ? error.raw.slice(0, 50000) : '';
                store({ id: newCaseId(), raw }, { passed: false, reasons: ['json'], solveRuns: [], earlyGuess: null, seed, checkedAt: checkedAt() });
                say('warn', '[mystery] case rejected: json');
                return 'rejected';
            }
            say('error', `[mystery] writer failed: ${(error && error.message) || 'unknown error'}`);
            return 'api';
        }
        const verdict = await verifyCase(client, caseObj);
        const checks = { ...verdict, seed, checkedAt: checkedAt() };
        if (verdict.reasons.includes('content')) checks.banned = findBanned(caseObj);
        const storable = caseObj && typeof caseObj === 'object' && !Array.isArray(caseObj) ? caseObj : { id: newCaseId(), raw: JSON.stringify(caseObj) };
        store(storable, checks);
        if (verdict.passed) {
            say('log', `[mystery] case verified: ${storable.id}`);
            return 'verified';
        }
        say('warn', `[mystery] case rejected: ${verdict.reasons.join(',')}`);
        return verdict.reasons.includes('api') ? 'api' : 'rejected';
    }

    async function loop() {
        while (!stopped) {
            if (pool.freshAiCount() >= target) return;
            const key = dayKey();
            if (key !== day) { day = key; attempts = 0; }
            if (attempts >= dailyCap) {
                say('warn', `[mystery] daily cap of ${dailyCap} generations reached, resuming tomorrow (UTC)`);
                schedule(msToNextUtcDay());
                return;
            }
            attempts += 1;
            const outcome = await attempt();
            if (stopped) return;
            if (outcome === 'api') {
                failures += 1;
                const wait = backoffMs * Math.min(MAX_BACKOFF_FACTOR, 2 ** (failures - 1));
                say('warn', `[mystery] backing off ${Math.round(wait / 1000)}s`);
                schedule(wait);
                return;
            }
            failures = 0;
        }
    }

    function kick() {
        if (stopped) return;
        if (running) { rerun = true; return; }
        if (timer) return; // รอ backoff หรือรอวันใหม่อยู่ ห้ามลัดคิว
        running = loop()
            .catch(error => say('error', `[mystery] refill failed: ${(error && error.message) || 'unknown error'}`))
            .then(() => {
                running = null;
                if (rerun && !stopped) { rerun = false; kick(); }
            });
    }

    try {
        pool.onDrawn(() => kick());
    } catch (error) {
        say('error', `[mystery] cannot subscribe to draws: ${error.message}`);
    }
    kick();

    return {
        stop() {
            stopped = true;
            if (timer) { clearTimer(timer); timer = null; }
        },
        kick,
        idle: () => running || Promise.resolve(),
    };
}

module.exports = {
    GROQ_URL,
    WRITER_MODEL,
    SOLVER_MODEL,
    SOLVER_FALLBACK_MODEL,
    createGroqClient,
    extractJson,
    generateCase,
    verifyCase,
    startRefill,
};

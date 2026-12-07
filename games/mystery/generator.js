/**
 * ปริศนาฆาตกรรม: นักเขียนคดี AI (Groq), ตัวตรวจว่าคดีไขได้จริง และงานเติมคลังคดีเบื้องหลัง
 *
 * ลำดับการตรวจ: validateCase -> กุญแจกระจายอย่างน้อย 2 บทรวมบท 3 -> ตัวกรองคำต้องห้าม
 * -> ชื่อฆาตกรห้ามอยู่คู่คำแสดงความผิด -> นักสืบ AI ไข 2 รอบจากข้อมูลสาธารณะ (ต้องถูกทั้งคู่)
 * -> เห็นแค่บท 1 ต้องไม่ชี้ถูกด้วยความมั่นใจ >= 0.7 -> เห็นบท 1-2 ต้องไม่ชี้ถูกด้วยความมั่นใจ >= 0.85
 * -> ผู้ตัดสินต้องไม่พบเบาะแสเดี่ยวที่เฉลยฆาตกรเอง
 * คีย์ API อยู่ใน closure ของ client เท่านั้น ข้อความ error ทุกอันถูกลบคีย์ก่อนโยนออกไป
 */
const { validateCase, publicView, loadSeedCases } = require('./caseSchema');
const { pickSeed, findBanned, writerSchema, buildWriterMessages, buildSolverMessages, buildGiveawayMessages, GUILT_WORDS } = require('./prompts');

const GROQ_URL = 'https://api.groq.com/openai/v1/chat/completions';
const WRITER_MODEL = 'openai/gpt-oss-120b';
const SOLVER_MODEL = 'qwen/qwen3.8-27b';
const SOLVER_FALLBACK_MODEL = 'openai/gpt-oss-20b';
const SOLVE_RUNS = 2;
const EARLY_CONFIDENCE = 0.7;
const CH2_CONFIDENCE = 0.85;
const WRITER_TIMEOUT_MS = 240000;
const SOLVER_TIMEOUT_MS = 120000;
const MAX_BACKOFF_FACTOR = 32;
const MIN_INTERVAL_MS = 90000;
const SOLVER_429_RETRIES = 2;
const SOLVER_429_MAX_WAIT_MS = 20000;
// Groq ฟรีจำกัด 8000 token/นาที และนับ max_completion_tokens + prompt (~3,500) เป็นยอดที่ขอ
const WRITER_MAX_TOKENS = 4300;
const WRITER_MIN_TOKENS = 3000;

/* ---------------- Groq client ---------------- */

function createGroqClient(apiKey, { fetchImpl = globalThis.fetch } = {}) {
    const key = String(apiKey || '');
    const redact = text => {
        let s = String(text == null ? '' : text);
        if (key) s = s.split(key).join('***');
        return s.replace(/gsk_[A-Za-z0-9_-]{6,}/g, 'gsk_***');
    };
    const fail = (message, extra = {}) => Object.assign(new Error(redact(message)), extra);

    async function chat({ model, messages, json = false, jsonSchema = null, timeoutMs = 60000, temperature, maxTokens, reasoningEffort } = {}) {
        const body = { model, messages };
        if (jsonSchema) body.response_format = { type: 'json_schema', json_schema: { name: 'mystery_case', strict: true, schema: jsonSchema } };
        else if (json) body.response_format = { type: 'json_object' };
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
                const retryAfter = res.headers && typeof res.headers.get === 'function' ? res.headers.get('retry-after') : null;
                const seconds = retryAfter == null ? NaN : Number(retryAfter);
                if (Number.isFinite(seconds) && seconds >= 0) extra.retryAfterMs = Math.round(seconds * 1000);
                if (info.code === 'json_validate_failed') {
                    extra.code = 'json';
                    extra.raw = redact(String(info.failed_generation || ''));
                }
                throw fail(message, extra);
            }
            const data = await res.json();
            const choice = data && data.choices && data.choices[0];
            const content = choice && choice.message && choice.message.content;
            if ((json || jsonSchema) && choice && choice.finish_reason === 'length') {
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
            if (error && typeof error.retryAfterMs === 'number') extra.retryAfterMs = error.retryAfterMs;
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

/** สคีมานักเขียนส่ง privateClues เป็นอาร์เรย์ [{personId,id,text}] -> แปลงเป็น { personId: {id,text} } ตาม caseSchema */
function privateCluesToObject(chapter) {
    if (!chapter || !Array.isArray(chapter.privateClues)) return;
    const out = {};
    chapter.privateClues.forEach(entry => {
        if (entry && typeof entry.personId === 'string' && !(entry.personId in out)) {
            out[entry.personId] = { id: entry.id, text: entry.text };
        }
    });
    chapter.privateClues = out;
}

async function generateCase(client, { seed, example, rand = Math.random } = {}) {
    const drawn = seed || pickSeed(rand);
    const messages = buildWriterMessages({ seed: drawn, example: example || defaultExample() });
    const request = maxTokens => client.chat({
        model: WRITER_MODEL, messages, json: true, jsonSchema: writerSchema(drawn.tone), timeoutMs: WRITER_TIMEOUT_MS,
        temperature: 0.9, maxTokens, reasoningEffort: 'low',
    });
    let text;
    try {
        text = await request(WRITER_MAX_TOKENS);
    } catch (error) {
        // 413: prompt + max tokens เกินโควตา/นาที -> ลด max tokens ตามส่วนที่เกิน (บอกใน error) แล้วลองอีกครั้งเดียว
        const m = error && error.status === 413 && /Limit (\d+), Requested (\d+)/.exec(String(error.message || ''));
        const smaller = m ? WRITER_MAX_TOKENS - (Number(m[2]) - Number(m[1])) - 100 : 0;
        if (!m || smaller < WRITER_MIN_TOKENS) throw error;
        text = await request(smaller);
    }
    let obj;
    try {
        obj = parseCaseText(text);
    } catch (error) {
        throw Object.assign(new Error('writer returned malformed JSON'), { code: 'json', raw: String(text).slice(0, 50000) });
    }
    return finishCase(obj);
}

function finishCase(obj) {
    obj.id = newCaseId();
    if (Array.isArray(obj.chapters)) obj.chapters.forEach(privateCluesToObject);
    return obj;
}

/** แปลงข้อความของนักเขียนเป็นอ็อบเจ็กต์คดี (ต้องเป็นอ็อบเจ็กต์ JSON ไม่งั้นโยน error) */
function parseCaseText(text) {
    const obj = extractJson(String(text == null ? '' : text));
    if (!obj || typeof obj !== 'object' || Array.isArray(obj)) throw new Error('not a JSON object');
    return obj;
}

/* ---------------- verifier ---------------- */

function isModelNotFound(error) {
    if (!error) return false;
    if (error.status === 404) return true;
    return error.status !== 429 && /model/i.test(String(error.message || ''));
}

const realSleep = ms => new Promise(resolve => setTimeout(resolve, ms));

function makeSolver(client, { sleep = realSleep } = {}) {
    let model = SOLVER_MODEL;
    async function call(messages) {
        let retries = 0;
        for (;;) {
            try {
                return await client.chat({ model, messages, json: false, timeoutMs: SOLVER_TIMEOUT_MS, temperature: 0.2 });
            } catch (error) {
                if (error && error.status === 429) {
                    // โควตา token/นาที ของนักสืบหมดชั่วคราว: รอสั้นๆ แล้วถามซ้ำ (รอนานกว่านั้นให้ refill จัดการ)
                    const wait = typeof error.retryAfterMs === 'number' ? error.retryAfterMs : 10000;
                    if (retries >= SOLVER_429_RETRIES || wait > SOLVER_429_MAX_WAIT_MS) throw error;
                    retries += 1;
                    await sleep(wait);
                    continue;
                }
                if (model === SOLVER_FALLBACK_MODEL || !isModelNotFound(error)) throw error;
                model = SOLVER_FALLBACK_MODEL; // ใช้ตัวสำรองตลอดการตรวจคดีนี้
            }
        }
    }
    const parse = text => { try { return extractJson(text); } catch (error) { return null; } };

    /** นักสืบ: { killerId, confidence } หรือ null ถ้าตอบไม่เป็น JSON */
    async function ask(view) {
        const ans = parse(await call(buildSolverMessages(view)));
        if (!ans || typeof ans.killerId !== 'string') return null;
        let confidence = Number(ans.confidence);
        if (!Number.isFinite(confidence)) confidence = 1; // ไม่บอกความมั่นใจ = ถือว่ามั่นใจ (เข้มไว้ก่อน)
        return { killerId: ans.killerId.trim(), confidence: Math.max(0, Math.min(1, confidence)) };
    }

    /** ผู้ตัดสิน: id เบาะแสสาธารณะที่เฉลยฆาตกรได้ด้วยตัวเอง หรือ null ถ้าตอบไม่เป็น JSON */
    async function judge(view, killer) {
        const ans = parse(await call(buildGiveawayMessages(view, killer)));
        if (!ans || !Array.isArray(ans.giveawayClueIds)) return null;
        const publicIds = new Set(view.clues.map(c => c.id));
        return ans.giveawayClueIds.filter(id => publicIds.has(id));
    }
    return { ask, judge };
}

const HONORIFIC = /^(นายแพทย์|แพทย์หญิง|นางสาว|นาย|นาง|คุณ|ครู|หมอ|ป้า|ลุง|พี่|น้อง|เสี่ย|เจ๊|เฮีย|ตา|ยาย|น้า|อา|พระ|หลวง)/;
const escapeRe = s => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/**
 * names-killer: ชื่อฆาตกร (ชื่อเต็ม ชื่อแต่ละส่วน ชื่อที่ตัดคำนำหน้า หรือ id) อยู่ในเบาะแสสาธารณะเดียวกัน
 * หรือท่อนบรรยาย (2 วลีติดกัน) เดียวกันกับคำแสดงความผิด -> คืนรายการที่เจอ ([] = ผ่าน)
 * การเอ่ยชื่อฆาตกรแบบกลางๆ ทำได้ (คดีตั้งต้นทุกคดีทำแบบนั้น และถ้าห้ามเลย คนที่ไม่ถูกเอ่ยถึงจะกลายเป็นเฉลย)
 */
function findKillerNamed(caseObj) {
    const killer = (caseObj.characters || []).find(c => c && c.isKiller);
    if (!killer || typeof killer.name !== 'string') return [];
    const names = new Set([killer.name.trim()]);
    killer.name.trim().split(/\s+/).forEach(part => {
        names.add(part);
        const bare = part.replace(HONORIFIC, '');
        if (bare.length >= 2) names.add(bare);
    });
    const nameTests = [...names].filter(n => n.length >= 2).map(n => text => text.includes(n));
    if (typeof killer.id === 'string' && killer.id) {
        const idRe = new RegExp(`(^|[^A-Za-z0-9_-])${escapeRe(killer.id)}(?![A-Za-z0-9_-])`);
        nameTests.push(text => idRe.test(text));
    }
    const hits = [];
    (caseObj.chapters || []).forEach((chapter, i) => {
        const pieces = [
            ...narrationWindows(chapter.narration).map(text => [`chapters[${i}].narration`, text]),
            ...(chapter.publicClues || []).map(clue => [clue.id, String(clue.text || '')]),
        ];
        for (const [where, text] of pieces) {
            if (nameTests.some(t => t(text)) && GUILT_WORDS.some(w => text.toLowerCase().includes(w.toLowerCase()))) hits.push(where);
        }
    });
    return hits;
}

/** ท่อนบรรยายทีละ 2 วลีติดกัน (ภาษาไทยเว้นวรรคระหว่างวลี ชื่อกับคำกล่าวหาอาจอยู่คนละวลี) */
function narrationWindows(narration) {
    const parts = String(narration || '').split(/\s+/).filter(Boolean);
    if (parts.length <= 1) return parts;
    return parts.slice(0, -1).map((part, i) => `${part} ${parts[i + 1]}`);
}

/** key-clues-spread: กุญแจไขคดีต้องมาจากอย่างน้อย 2 บท และต้องมีบทที่ 3 */
function keyCluesSpread(caseObj) {
    const chapterOf = new Map();
    caseObj.chapters.forEach((chapter, i) => chapter.publicClues.forEach(c => chapterOf.set(c.id, i + 1)));
    const chapters = new Set(caseObj.solution.keyClueIds.map(id => chapterOf.get(id)).filter(Boolean));
    return chapters.size >= 2 && chapters.has(caseObj.chapters.length);
}

/**
 * ตรวจคดีหนึ่งคดี ไม่โยน error: { passed, reasons: [code], solveRuns: [killerId|'invalid'], earlyGuess }
 * reason codes: json, schema:<error แรก>, key-clues-spread, content, names-killer, solve, too-easy,
 * too-easy-ch2, giveaway, api. onApiError(error) ได้ error ของ API (ใช้ดู status / retryAfterMs)
 * 429 ของนักสืบที่ให้รอ <= 20 วินาที: รอ (sleep) แล้วถามซ้ำได้ 2 ครั้ง
 */
async function verifyCase(client, caseObj, { onApiError, sleep } = {}) {
    const result = { passed: false, reasons: [], solveRuns: [], earlyGuess: null };
    const reject = reason => { result.reasons = [reason]; return result; };
    try {
        let obj = caseObj;
        if (typeof obj === 'string') {
            try { obj = extractJson(obj); } catch (error) { return reject('json'); }
        }
        const valid = validateCase(obj);
        if (!valid.ok) return reject(`schema:${valid.errors[0]}`);
        if (!keyCluesSpread(obj)) return reject('key-clues-spread');
        if (findBanned(obj).length) return reject('content');
        if (findKillerNamed(obj).length) return reject('names-killer');

        const killer = obj.characters.find(c => c.isKiller);
        const killerId = killer.id;
        const { ask, judge } = makeSolver(client, sleep ? { sleep } : {});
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
            const mid = await ask(publicView(obj, { upToChapter: 2 }));
            if (!mid) return reject('solve');
            if (mid.killerId === killerId && mid.confidence >= CH2_CONFIDENCE) return reject('too-easy-ch2');
            const giveaways = await judge(publicView(obj), killer);
            if (!giveaways || giveaways.length) return reject('giveaway'); // ตอบไม่เป็น JSON = ไม่ผ่าน (เข้มไว้ก่อน)
        } catch (error) {
            if (typeof onApiError === 'function') {
                try { onApiError(error); } catch (e) { /* ignore */ }
            }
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
 * ทีละคดี เว้นอย่างน้อย minIntervalMs ระหว่างครั้ง, สูงสุด dailyCap ครั้งต่อวัน (วันตาม UTC),
 * API ล้มเหลว = รอ backoffMs (เพิ่มเป็นเท่าตัว), 429 = รอตาม Retry-After (ไม่มีก็ backoffMs)
 * เริ่มทันทีและเริ่มใหม่ทุกครั้งที่มีการจับคดี (pool.onDrawn) ไม่โยน error และไม่มี promise ค้าง reject
 */
function startRefill({
    client, pool, target = 12, dailyCap = 40, backoffMs = 60000, minIntervalMs = MIN_INTERVAL_MS,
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
                return { outcome: 'rejected' };
            }
            say('error', `[mystery] writer failed: ${(error && error.message) || 'unknown error'}`);
            return { outcome: 'api', error };
        }
        let apiError = null;
        const verdict = await verifyCase(client, caseObj, { onApiError: error => { apiError = error; }, sleep: ms => new Promise(resolve => setTimer(resolve, ms)) });
        const checks = { ...verdict, seed, checkedAt: checkedAt() };
        if (verdict.reasons.includes('content')) checks.banned = findBanned(caseObj);
        const storable = caseObj && typeof caseObj === 'object' && !Array.isArray(caseObj) ? caseObj : { id: newCaseId(), raw: JSON.stringify(caseObj) };
        store(storable, checks);
        if (verdict.passed) {
            say('log', `[mystery] case verified: ${storable.id}`);
            return { outcome: 'verified' };
        }
        if (verdict.reasons.includes('api')) {
            say('warn', `[mystery] case rejected: api${apiError && apiError.message ? ` (${apiError.message})` : ''}`);
            return { outcome: 'api', error: apiError };
        }
        say('warn', `[mystery] case rejected: ${verdict.reasons.join(',')}`);
        return { outcome: 'rejected' };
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
            const { outcome, error } = await attempt();
            if (stopped) return;
            if (outcome === 'api') {
                failures += 1;
                let wait;
                if (error && error.status === 429) {
                    // ติด rate limit: รอตาม Retry-After ของ Groq ถ้ามี ไม่งั้น backoffMs
                    wait = typeof error.retryAfterMs === 'number' ? error.retryAfterMs : backoffMs;
                } else {
                    wait = backoffMs * Math.min(MAX_BACKOFF_FACTOR, 2 ** (failures - 1));
                }
                wait = Math.max(wait, minIntervalMs);
                say('warn', `[mystery] backing off ${Math.round(wait / 1000)}s`);
                schedule(wait);
                return;
            }
            failures = 0;
            if (minIntervalMs > 0) {
                // เว้นช่วงระหว่างการสร้างทุกครั้ง (สำเร็จหรือไม่ก็ตาม) ให้อยู่ใต้โควตา token/นาที
                if (pool.freshAiCount() < target) schedule(minIntervalMs);
                return;
            }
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
    WRITER_MAX_TOKENS,
    SOLVER_MODEL,
    SOLVER_FALLBACK_MODEL,
    createGroqClient,
    extractJson,
    parseCaseText,
    findKillerNamed,
    keyCluesSpread,
    generateCase,
    verifyCase,
    startRefill,
};

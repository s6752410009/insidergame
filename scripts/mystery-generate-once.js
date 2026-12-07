#!/usr/bin/env node
// Manual, not CI: generate and verify ONE mystery case with the real Groq key.
// Key from GROQ_API_KEY or ~/.config/insidergame/groq.key. Never prints the key and never touches
// data/mysteryCases.json: the case (pass or fail) is written to a file under os.tmpdir().
const fs = require('fs');
const os = require('os');
const path = require('path');
const { createGroqClient, generateCase, verifyCase } = require('../games/mystery/generator');
const { pickSeed } = require('../games/mystery/prompts');

function readKey() {
    if (process.env.GROQ_API_KEY && process.env.GROQ_API_KEY.trim()) return process.env.GROQ_API_KEY.trim();
    try {
        return fs.readFileSync(path.join(os.homedir(), '.config', 'insidergame', 'groq.key'), 'utf8').trim();
    } catch (error) {
        return '';
    }
}

(async () => {
    const key = readKey();
    if (!key) {
        console.error('No Groq key: set GROQ_API_KEY or create ~/.config/insidergame/groq.key');
        process.exit(2);
    }
    const hide = text => String(text).split(key).join('***');
    const groq = createGroqClient(key);
    // wrapper: prints which model answered and any API error (already redacted by the client)
    const client = {
        async chat(req) {
            const t = Date.now();
            try {
                const text = await groq.chat(req);
                console.log(`  ${req.model}: ok ${Math.round((Date.now() - t) / 1000)}s, ${text.length} chars`);
                return text;
            } catch (error) {
                console.log(`  ${req.model}: ERROR ${hide(error.message)}`);
                throw error;
            }
        },
    };
    const seed = pickSeed();
    console.log(`seed: ${seed.tone} | ${seed.setting}`);
    const started = Date.now();
    const out = path.join(os.tmpdir(), `mystery-case-${new Date().toISOString().replace(/[:.]/g, '-')}.json`);

    let caseObj = null;
    let verdict;
    try {
        caseObj = await generateCase(client, { seed });
        console.log(`writer: ${Math.round((Date.now() - started) / 1000)}s`);
        verdict = await verifyCase(client, caseObj);
    } catch (error) {
        verdict = { passed: false, reasons: [error && error.code === 'json' ? 'json' : 'api'], solveRuns: [], earlyGuess: null, error: hide(error && error.message) };
        if (error && error.raw) caseObj = { raw: hide(error.raw) };
    }

    fs.writeFileSync(out, hide(JSON.stringify({ seed, verdict, case: caseObj }, null, 2)));
    const killer = caseObj && Array.isArray(caseObj.characters) ? caseObj.characters.find(c => c && c.isKiller) : null;
    console.log(`verdict: ${verdict.passed ? 'verified' : 'rejected'}`);
    console.log(`reasons: ${verdict.reasons.join(', ') || '-'}`);
    if (verdict.error) console.log(`error: ${verdict.error}`);
    console.log(`title: ${(caseObj && caseObj.title) || '-'}`);
    console.log(`killer: ${killer ? `${killer.name} (${killer.id})` : '-'}`);
    console.log(`solver answers: ${verdict.solveRuns.join(', ') || '-'}`);
    console.log(`early guess (chapter 1): ${verdict.earlyGuess ? `${verdict.earlyGuess.killerId} @ ${verdict.earlyGuess.confidence}` : '-'}`);
    console.log(`total: ${Math.round((Date.now() - started) / 1000)}s`);
    console.log(`case written to: ${out}`);
})().catch(error => {
    console.error('failed:', String(error && error.message).replace(/gsk_[A-Za-z0-9_-]+/g, 'gsk_***'));
    process.exit(1);
});

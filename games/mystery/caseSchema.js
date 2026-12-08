/**
 * ปริศนาฆาตกรรม: โครงข้อมูลคดี ตัวตรวจคดี มุมมองสาธารณะ และตัวโหลดคดีตั้งต้น
 *
 * คดีหนึ่งคดี (คดีที่ AI เขียนและคดีที่คนเขียนใช้โครงเดียวกัน):
 * { id, title, setting, era, tone, victim:{name,description,portrait?}, intro,
 *   characters:[{id,name,role,publicBio,alibi,secret,isKiller,motive,portrait?}] x5,
 *   witnesses:[{id,name,role,publicBio,portrait?}] x3,
 *   chapters:[{narration, publicClues:[{id,text}], privateClues:{<charOrWitnessId>:{id,text}}}] x3,
 *   solution:{killerId, explanation, keyClueIds:[publicClueId...]} }
 *
 * กุญแจไขคดีต้องเป็นเบาะแสสาธารณะเท่านั้น เพราะเบาะแสลับของตัวละครที่ไม่มีคนเล่นจะหายไป
 */
const fs = require('fs');
const path = require('path');
const { isPortraitKey } = require('./portraits');

const CHARACTER_COUNT = 5;
const WITNESS_COUNT = 3;
const CHAPTER_COUNT = 3;
const NARRATION_MAX = 700;
const CLUE_MAX = 220;
const TONES = ['classic', 'comedy', 'ghost'];
const THAI = /[฀-๿]/;
const SEED_DIR = path.join(__dirname, '..', '..', 'data', 'mystery', 'seed');

const isObj = v => v !== null && typeof v === 'object' && !Array.isArray(v);
const isStr = v => typeof v === 'string' && v.trim().length > 0;

function validateCase(obj) {
    const errors = [];
    const err = msg => errors.push(msg);
    if (!isObj(obj)) return { ok: false, errors: ['case: must be an object'] };

    for (const key of ['id', 'title', 'setting', 'era', 'intro']) {
        if (!isStr(obj[key])) err(`${key}: must be a non-empty string`);
    }
    if (!TONES.includes(obj.tone)) err(`tone: must be one of ${TONES.join('|')}`);
    if (!isObj(obj.victim) || !isStr(obj.victim.name) || !isStr(obj.victim.description)) {
        err('victim: needs name and description');
    }
    const checkPortrait = (person, label) => {
        if (isObj(person) && person.portrait !== undefined && !isPortraitKey(person.portrait)) {
            err(`${label}.portrait: unknown portrait "${person.portrait}"`);
        }
    };
    checkPortrait(obj.victim, 'victim');
    if (isStr(obj.intro) && obj.intro.length > NARRATION_MAX) err(`intro: longer than ${NARRATION_MAX} chars`);

    const thai = (label, value) => {
        if (isStr(value) && !THAI.test(value)) err(`thai: ${label} has no Thai script`);
    };
    thai('title', obj.title);
    thai('intro', obj.intro);

    // ตัวละครและพยาน
    const personIds = new Set();
    const characterIds = new Set();
    const addPerson = (id, label) => {
        if (!isStr(id)) return err(`${label}: id must be a non-empty string`);
        if (personIds.has(id)) err(`${label}: duplicate id "${id}"`);
        personIds.add(id);
    };
    const characters = Array.isArray(obj.characters) ? obj.characters : [];
    if (!Array.isArray(obj.characters)) err('characters: must be an array');
    else if (characters.length !== CHARACTER_COUNT) err(`characters: expected ${CHARACTER_COUNT}, got ${characters.length}`);
    characters.forEach((ch, i) => {
        const label = `characters[${i}]`;
        if (!isObj(ch)) return err(`${label}: must be an object`);
        addPerson(ch.id, label);
        checkPortrait(ch, label);
        characterIds.add(ch.id);
        for (const key of ['name', 'role', 'publicBio', 'alibi', 'secret', 'motive']) {
            if (!isStr(ch[key])) err(`${label}.${key}: must be a non-empty string`);
        }
        if (typeof ch.isKiller !== 'boolean') err(`${label}.isKiller: must be true or false`);
    });
    const killers = characters.filter(ch => isObj(ch) && ch.isKiller === true);
    if (killers.length !== 1) err(`killer: expected exactly 1 character with isKiller, got ${killers.length}`);

    const witnesses = Array.isArray(obj.witnesses) ? obj.witnesses : [];
    if (!Array.isArray(obj.witnesses)) err('witnesses: must be an array');
    else if (witnesses.length !== WITNESS_COUNT) err(`witnesses: expected ${WITNESS_COUNT}, got ${witnesses.length}`);
    witnesses.forEach((w, i) => {
        const label = `witnesses[${i}]`;
        if (!isObj(w)) return err(`${label}: must be an object`);
        addPerson(w.id, label);
        checkPortrait(w, label);
        for (const key of ['name', 'role', 'publicBio']) {
            if (!isStr(w[key])) err(`${label}.${key}: must be a non-empty string`);
        }
    });

    // บทและเบาะแส
    const clueIds = new Set();
    const publicClueIds = new Set();
    const checkClue = (clue, label) => {
        if (!isObj(clue)) return err(`${label}: clue must be an object`);
        if (!isStr(clue.id)) err(`${label}: clue id must be a non-empty string`);
        else if (clueIds.has(clue.id)) err(`${label}: duplicate clue id "${clue.id}"`);
        else clueIds.add(clue.id);
        if (!isStr(clue.text)) err(`${label}: clue text must be a non-empty string`);
        else if (clue.text.length > CLUE_MAX) err(`${label}: clue longer than ${CLUE_MAX} chars`);
        thai(label, clue.text);
    };
    const chapters = Array.isArray(obj.chapters) ? obj.chapters : [];
    if (!Array.isArray(obj.chapters)) err('chapters: must be an array');
    else if (chapters.length !== CHAPTER_COUNT) err(`chapters: expected ${CHAPTER_COUNT}, got ${chapters.length}`);
    chapters.forEach((chapter, i) => {
        const label = `chapters[${i}]`;
        if (!isObj(chapter)) return err(`${label}: must be an object`);
        if (!isStr(chapter.narration)) err(`${label}.narration: must be a non-empty string`);
        else if (chapter.narration.length > NARRATION_MAX) err(`${label}.narration: longer than ${NARRATION_MAX} chars`);
        thai(`${label}.narration`, chapter.narration);
        if (!Array.isArray(chapter.publicClues) || chapter.publicClues.length === 0) {
            err(`${label}.publicClues: needs at least one clue`);
        } else {
            chapter.publicClues.forEach((clue, j) => {
                checkClue(clue, `${label}.publicClues[${j}]`);
                if (isObj(clue) && isStr(clue.id)) publicClueIds.add(clue.id);
            });
        }
        if (!isObj(chapter.privateClues)) {
            err(`${label}.privateClues: must be an object`);
        } else {
            for (const [owner, clue] of Object.entries(chapter.privateClues)) {
                if (!personIds.has(owner)) err(`${label}.privateClues: "${owner}" is not a character or witness id`);
                checkClue(clue, `${label}.privateClues.${owner}`);
            }
            for (const w of witnesses) {
                if (isObj(w) && isStr(w.id) && !chapter.privateClues[w.id]) {
                    err(`${label}.privateClues: witness "${w.id}" needs a clue every chapter`);
                }
            }
        }
    });

    // ทางออกของคดี
    const sol = obj.solution;
    if (!isObj(sol)) {
        err('solution: must be an object');
    } else {
        if (killers.length === 1 && sol.killerId !== killers[0].id) err('solution.killerId: does not match the killer');
        else if (!characterIds.has(sol.killerId)) err('solution.killerId: not a character id');
        if (!isStr(sol.explanation)) err('solution.explanation: must be a non-empty string');
        else if (sol.explanation.length > NARRATION_MAX) err(`solution.explanation: longer than ${NARRATION_MAX} chars`);
        if (!Array.isArray(sol.keyClueIds) || sol.keyClueIds.length === 0) {
            err('solution.keyClueIds: needs at least one public clue id');
        } else {
            const seen = new Set();
            for (const id of sol.keyClueIds) {
                if (seen.has(id)) err(`solution.keyClueIds: duplicate keyClue "${id}"`);
                seen.add(id);
                if (!publicClueIds.has(id)) err(`solution.keyClueIds: keyClue "${id}" is not a public clue`);
            }
        }
    }

    return { ok: errors.length === 0, errors };
}

/** ข้อมูลที่ทุกคนเห็นได้เท่านั้น — ไม่มีความลับ แรงจูงใจ ตัวฆาตกร เบาะแสลับ หรือเฉลย */
function publicView(caseObj, { upToChapter = CHAPTER_COUNT } = {}) {
    return {
        intro: caseObj.intro,
        characters: caseObj.characters.map(({ id, name, role, publicBio, alibi, portrait }) => ({ id, name, role, publicBio, alibi, portrait })),
        witnesses: caseObj.witnesses.map(({ id, name, role, publicBio, portrait }) => ({ id, name, role, publicBio, portrait })),
        clues: caseObj.chapters.slice(0, Math.max(0, upToChapter)).flatMap((chapter, i) =>
            chapter.publicClues.map(({ id, text }) => ({ chapter: i + 1, id, text }))),
    };
}

/** อ่านคดีตั้งต้นทุกไฟล์ใน data/mystery/seed เรียงตามชื่อไฟล์ */
function loadSeedCases(dir = SEED_DIR) {
    return fs.readdirSync(dir)
        .filter(name => name.endsWith('.json'))
        .sort()
        .map(name => JSON.parse(fs.readFileSync(path.join(dir, name), 'utf8')));
}

module.exports = {
    CHARACTER_COUNT,
    WITNESS_COUNT,
    CHAPTER_COUNT,
    NARRATION_MAX,
    CLUE_MAX,
    TONES,
    validateCase,
    publicView,
    loadSeedCases,
};

/**
 * บอท Insider — ไม่ใช้ AI ใช้คลังคำถามใช่/ไม่ใช่ + หมวดคำจาก words/undercover-th.csv และ words/drawguess-th.csv
 *  - บอทผู้ดำเนินเกม: เปิดคำ · ตอบคำถามในแชทเฉพาะที่รู้จริงจากหมวดของคำ (ใช่/ไม่ใช่ · ไม่รู้แน่ = "ไม่แน่ใจ")
 *    · ทายคำลับตรงตัว = ยืนยันว่าคนนั้นทายถูก (แค่มีคำนั้นในประโยคไม่นับ) · ช่วงคุย: กดไปโหวตเมื่อเวลาผ่านไปราว 80%
 *    · ตอนบอทเป็นผู้ดำเนินเกม ระบบสุ่มเฉพาะคำที่มีหมวด (botMasterCanAnswer)
 *  - บอทพลเมือง: ถามคำถามจากคลังที่ยังไม่มีใครถาม สลับกับเดาคำสุ่มจากคลังคำ (ไม่รู้คำลับ)
 *  - บอทจอมบงการ (รู้คำ): ถามปนกันระหว่างคำถามชี้นำกับคำถามทั่วไป ไม่ถามซ้ำ · เดาคำให้หลังมีคำตอบ "ใช่" แล้ว
 *  - โหวต: ตามสิทธิ์ของแต่ละช่วง · ไม่โหวตตัวเอง
 */
const fs = require('fs');
const path = require('path');
const { isBotId, thinkMs, pick, shuffle } = require('./partyBotKit');

/**
 * ข้อเท็จจริงต่อหมวดคำ: คำถาม → หมวดที่ตอบ "ใช่" แน่ ๆ / หมวดที่ตอบ "ไม่ใช่" แน่ ๆ
 * หมวดที่ไม่อยู่ในทั้งสองฝั่ง = ไม่แน่ใจ (เช่น "กินได้ไหม" กับหมวดสัตว์ — บางตัวกินได้ บางตัวไม่)
 * หมวดมาจาก words/meta/insider-categories.csv (คำในคลัง Insider) + undercover-th.csv + drawguess-th.csv
 */
const FOODISH = ['อาหาร', 'ขนม', 'ผลไม้', 'ผัก', 'เครื่องดื่ม', 'เครื่องปรุง'];
const OBJECTS = ['ของใช้', 'สิ่งของ', 'เสื้อผ้า', 'เครื่องประดับ', 'ของเล่น', 'เครื่องใช้ไฟฟ้า', 'วัสดุ', 'อาวุธ', 'ยานพาหนะ'];
const ABSTRACT = ['ความรู้สึก', 'ความรู้', 'เวลา', 'กิจกรรม', 'เทศกาลและกิจกรรม', 'ธุรกิจและการเงิน'];
const ALL_CATEGORIES = [...new Set([...FOODISH, ...OBJECTS, ...ABSTRACT, 'สัตว์', 'พืช', 'อาชีพ', 'บุคคล', 'สถานที่', 'ธรรมชาติ', 'อวกาศ',
    'ร่างกาย', 'สุขภาพ', 'โภชนาการ', 'แอปและเทคโนโลยี', 'กีฬา', 'ศิลปะ', 'บันเทิง', 'ดนตรี', 'พลังงาน', 'สิ่งแวดล้อม'])];
const except = (...keep) => ALL_CATEGORIES.filter(c => !keep.includes(c));

const CATEGORY_QUESTIONS = [
    { q: 'เป็นสัตว์ไหม', yes: ['สัตว์'], no: except('สัตว์', 'บันเทิง') }, // บันเทิงมีตัวการ์ตูนสัตว์ (ปิกาจู มิกกี้เมาส์)
    { q: 'กินได้ไหม', alt: ['เป็นของกินไหม', 'กินได้หรือเปล่า'], yes: FOODISH,
        no: [...OBJECTS, ...ABSTRACT, 'อาชีพ', 'บุคคล', 'สถานที่', 'อวกาศ', 'แอปและเทคโนโลยี', 'กีฬา', 'ศิลปะ', 'บันเทิง', 'ดนตรี', 'พลังงาน'] },
    { q: 'เป็นสถานที่ไหม', yes: ['สถานที่'], no: except('สถานที่', 'ธรรมชาติ', 'อวกาศ') },
    { q: 'จับต้องได้ไหม', yes: ['เสื้อผ้า', 'เครื่องประดับ', 'ของเล่น', 'วัสดุ', 'อาวุธ', 'ยานพาหนะ', 'เครื่องใช้ไฟฟ้า', ...FOODISH],
        no: ['ความรู้สึก', 'ความรู้', 'เวลา', 'กิจกรรม', 'เทศกาลและกิจกรรม'] },
    { q: 'เป็นอาชีพไหม', yes: ['อาชีพ'], no: except('อาชีพ') },
    { q: 'เกี่ยวกับกีฬาไหม', yes: ['กีฬา'], no: [...FOODISH, 'สัตว์', 'ความรู้สึก', 'เวลา', 'อวกาศ', 'พืช', 'ดนตรี', 'เครื่องประดับ', 'อาวุธ', 'ธุรกิจและการเงิน', 'สิ่งแวดล้อม', 'พลังงาน', 'โภชนาการ'] },
    { q: 'เกิดขึ้นเองตามธรรมชาติไหม', yes: ['ธรรมชาติ', 'อวกาศ', 'พืช', 'ผลไม้'], // สัตว์มีมังกร/ไดโนเสาร์ → ไม่ตอบ
        no: ['ของใช้', 'สิ่งของ', 'เสื้อผ้า', 'เครื่องประดับ', 'ของเล่น', 'เครื่องใช้ไฟฟ้า', 'อาวุธ', 'ยานพาหนะ', 'แอปและเทคโนโลยี', 'บันเทิง', 'ดนตรี', 'ธุรกิจและการเงิน', 'เทศกาลและกิจกรรม', 'อาหาร', 'ขนม', 'ศิลปะ'] },
    { q: 'เป็นยานพาหนะไหม', yes: ['ยานพาหนะ'], no: except('ยานพาหนะ', 'ของเล่น') },
    { q: 'เป็นเครื่องดื่มไหม', alt: ['ดื่มได้ไหม'], yes: ['เครื่องดื่ม'], no: except('เครื่องดื่ม', 'ธรรมชาติ', 'เครื่องปรุง', 'สุขภาพ', 'อาหาร') }, // drawguess-th จัดกาแฟ/ชานมไว้หมวดอาหาร
    { q: 'เป็นผลไม้ไหม', yes: ['ผลไม้'], no: except('ผลไม้', 'พืช', 'ธรรมชาติ', 'เครื่องปรุง') },
    { q: 'เป็นผักไหม', yes: ['ผัก'], no: except('ผัก', 'พืช', 'ธรรมชาติ', 'เครื่องปรุง') },
    { q: 'ใช้ไฟฟ้าไหม', yes: ['แอปและเทคโนโลยี', 'เครื่องใช้ไฟฟ้า'],
        no: [...FOODISH, 'สัตว์', 'พืช', 'อาชีพ', 'บุคคล', 'เสื้อผ้า', 'เครื่องประดับ', 'ความรู้สึก', 'เวลา', 'อวกาศ', 'วัสดุ', 'ร่างกาย'] },
    { q: 'สวมใส่ได้ไหม', alt: ['ใส่ได้ไหม'], yes: ['เสื้อผ้า', 'เครื่องประดับ'],
        no: [...FOODISH, 'สัตว์', 'พืช', 'อาชีพ', 'บุคคล', 'สถานที่', 'ยานพาหนะ', 'ความรู้สึก', 'ความรู้', 'เวลา', 'อวกาศ', 'ธรรมชาติ', 'กิจกรรม', 'เทศกาลและกิจกรรม',
            'บันเทิง', 'ดนตรี', 'อาวุธ', 'ธุรกิจและการเงิน', 'พลังงาน', 'เครื่องใช้ไฟฟ้า', 'สิ่งแวดล้อม', 'โภชนาการ', 'กีฬา'] },
    { q: 'เป็นความรู้สึกไหม', alt: ['เป็นอารมณ์ไหม'], yes: ['ความรู้สึก'], no: except('ความรู้สึก', 'สุขภาพ') },
    { q: 'มีชีวิตไหม', yes: ['พืช', 'อาชีพ'], // สัตว์มีมังกร/ไดโนเสาร์ · บันเทิงมีตัวละคร → ไม่ตอบ
        no: [...OBJECTS, 'สถานที่', 'ความรู้สึก', 'ความรู้', 'เวลา', 'กิจกรรม', 'เทศกาลและกิจกรรม', 'ดนตรี', 'ธุรกิจและการเงิน', 'อวกาศ',
            'แอปและเทคโนโลยี', 'กีฬา', 'ศิลปะ', 'พลังงาน', 'อาหาร', 'ขนม', 'เครื่องดื่ม', 'เครื่องปรุง', 'โภชนาการ', 'สิ่งแวดล้อม'] },
    { q: 'เป็นส่วนหนึ่งของร่างกายไหม', yes: ['ร่างกาย'], no: except('ร่างกาย', 'สุขภาพ', 'โภชนาการ') },
    { q: 'เกี่ยวกับดนตรีไหม', yes: ['ดนตรี'],
        no: [...FOODISH, 'สัตว์', 'พืช', 'ยานพาหนะ', 'เวลา', 'อวกาศ', 'วัสดุ', 'ร่างกาย', 'สุขภาพ', 'กีฬา', 'ธุรกิจและการเงิน', 'อาวุธ', 'เครื่องประดับ', 'เสื้อผ้า', 'พลังงาน', 'สิ่งแวดล้อม', 'โภชนาการ'] },
    { q: 'เป็นคนไหม', yes: ['อาชีพ'], no: except('อาชีพ', 'บุคคล', 'บันเทิง') }
];

let CATEGORY_BY_WORD = null;
function categoryOf(word) {
    if (!CATEGORY_BY_WORD) {
        CATEGORY_BY_WORD = new Map();
        const read = name => { try { return fs.readFileSync(path.join(__dirname, '..', 'words', name), 'utf8').split(/\r?\n/).slice(1); } catch (_) { return []; } };
        read('meta/insider-categories.csv').forEach(line => {
            const [category, word] = line.split(',').map(cell => (cell || '').trim());
            if (category && word && !CATEGORY_BY_WORD.has(word)) CATEGORY_BY_WORD.set(word, category);
        });
        read('undercover-th.csv').forEach(line => {
            const [category, a, b] = line.split(',').map(cell => (cell || '').trim());
            if (category && a && !CATEGORY_BY_WORD.has(a)) CATEGORY_BY_WORD.set(a, category);
            if (category && b && !CATEGORY_BY_WORD.has(b)) CATEGORY_BY_WORD.set(b, category);
        });
        read('drawguess-th.csv').forEach(line => {
            const [category, word] = line.split(',').map(cell => (cell || '').trim());
            if (category && word && !CATEGORY_BY_WORD.has(word)) CATEGORY_BY_WORD.set(word, category);
        });
    }
    return CATEGORY_BY_WORD.get(String(word || '').trim()) || null;
}

const norm = text => String(text || '').normalize('NFC').replace(/[\s​-‍﻿]+/g, '').toLowerCase();
const looksLikeQuestion = text => /(ไหม|มั้ย|หรือเปล่า|รึเปล่า|หรือไม่|ป่ะ|\?)\s*$/.test(String(text || '').trim());
/** ตัดคำลงท้าย/คำถามออก: "แมวหรือเปล่าครับ?" → "แมว" · "มันคือแมวใช่ไหม" → "แมว" */
function stripQuestion(text) {
    let t = norm(text).replace(/[?？!！.。]+$/g, '');
    for (let i = 0; i < 4; i += 1) {
        t = t.replace(/(ครับ|คับ|ค่ะ|คะ|นะ|จ้า|จ้ะ)$/, '').replace(/(ใช่ไหม|ใช่มั้ย|หรือเปล่า|รึเปล่า|หรือไม่|ไหม|มั้ย|ป่ะ|หรอ|เหรอ)$/, '');
    }
    return t.replace(/^(มันคือ|คือ)/, '');
}
/** ข้อความนี้ทายคำลับตรงตัว (ทั้งคำ ไม่ใช่แค่มีคำนั้นอยู่ในประโยค) */
function isExactGuess(text, word) {
    const target = norm(word);
    if (!target || QUESTION_BY_TEXT.has(normQuestion(text))) return false; // คำถามในคลัง ("เป็นสัตว์ไหม") ไม่ใช่การทายคำ
    return stripQuestion(text) === target;
}
const normQuestion = text => norm(text).replace(/[?？]+$/g, '').replace(/มั้ย$/, 'ไหม').replace(/(หรือเปล่า|รึเปล่า|หรือไม่)$/, 'ไหม').replace(/(ครับ|ค่ะ|คะ)$/, '');
const QUESTION_BY_TEXT = new Map();
CATEGORY_QUESTIONS.forEach(entry => [entry.q, ...(entry.alt || [])].forEach(text => QUESTION_BY_TEXT.set(normQuestion(text), entry)));

/** ข้อเท็จจริงของหมวดต่อคำถาม: true / false / null (ไม่รู้แน่) */
function fact(entry, category) {
    if (!entry || !category) return null;
    if (entry.yes.includes(category)) return true;
    if (entry.no.includes(category)) return false;
    return null;
}

/**
 * คำตอบของผู้ดำเนินเกมบอท — ตอบเฉพาะสิ่งที่รู้จริง
 *  - คำถามในคลัง (ตรงตัว) → ตามข้อเท็จจริงของหมวด · "เป็น<หมวด>ไหม" ตรงหมวด → ใช่
 *  - ทายคำในคลังที่ไม่ใช่คำลับ → ไม่ใช่ · นอกนั้น → ไม่แน่ใจ
 */
function masterAnswer(word, text, pool = null) {
    const category = categoryOf(word);
    const key = normQuestion(text);
    const entry = QUESTION_BY_TEXT.get(key);
    if (entry) {
        const f = fact(entry, category);
        return f === true ? 'ใช่' : f === false ? 'ไม่ใช่' : 'ไม่แน่ใจ';
    }
    const asked = key.match(/^(?:เป็น|อยู่ในหมวด)(.+)ไหม$/);
    if (asked && category && norm(asked[1]) === norm(category)) return 'ใช่';
    const guess = stripQuestion(text);
    if (guess && Array.isArray(pool) && pool.some(w => norm(w) === guess) && guess !== norm(word)) return 'ไม่ใช่';
    return 'ไม่แน่ใจ';
}

/** คำนี้ผู้ดำเนินเกมบอทมีคำถามที่ตอบ "ใช่" ได้อย่างน้อยหนึ่งข้อ (ใช้กรองคำตอนบอทเป็นผู้ดำเนินเกม) */
function botMasterCanAnswer(word) {
    const category = categoryOf(word);
    return !!category && CATEGORY_QUESTIONS.some(entry => fact(entry, category) === true);
}

function createInsiderBotPlan({ engine, MASTER_ROLE, INSIDER_ROLE, actions, say, wordPool, candidates }) {
    const memo = new Map(); // roomId → { round, handled:Set, asks }

    function memory(room) {
        const gs = room.gameState;
        const round = `${gs.countdownEndsAt || ''}:${gs.questionSeconds || ''}:${gs.word || ''}`;
        let entry = memo.get(room.roomId);
        if (!entry || entry.round !== round) {
            entry = { round, handled: new Set((room.chatHistory || []).map(m => m.messageId)), asks: 0, asked: new Set(), yes: 0, since: Date.now() };
            memo.set(room.roomId, entry);
        }
        return entry;
    }

    return function plan(room) {
        const gs = room.gameState;
        if (!gs || room.settings?.gameMode !== 'insider') return null;
        const players = (gs.players || []).filter(p => p.playerId && !p.isGhost);
        const seated = new Set((room.players || []).filter(p => p.socketId).map(p => p.playerId));
        const bots = players.filter(p => isBotId(p.playerId) && seated.has(p.playerId));
        if (!bots.length) { memo.delete(room.roomId); return null; }
        const master = players.find(p => p.role === MASTER_ROLE);
        const masterBot = master && isBotId(master.playerId) ? master : null;
        const task = (key, delay, run) => ({ key: `${gs.status}:${key}`, delay, run });

        if (gs.status === 'role' && masterBot && gs.word) {
            return task('reveal', thinkMs(1500, 3000), current => actions.revealWord(current));
        }
        if (gs.status === 'in_progress') {
            const mem = memory(room);
            if (masterBot) {
                const pending = (room.chatHistory || []).find(m => !mem.handled.has(m.messageId) && m.messageType === 'player' && m.playerId && m.playerId !== masterBot.playerId);
                if (pending) {
                    return task(`ans:${pending.messageId}`, thinkMs(1200, 2500), current => {
                        mem.handled.add(pending.messageId);
                        const word = current.gameState.word;
                        if (word && isExactGuess(pending.message, word)) {
                            say(current, masterBot.playerId, 'ใช่! ถูกต้อง 🎯');
                            actions.wordFound(current, pending.playerId);
                            return;
                        }
                        if (looksLikeQuestion(pending.message)) say(current, masterBot.playerId, masterAnswer(word, pending.message, wordPool()));
                        // ข้อความทั่วไป (ไม่ใช่คำถาม) ไม่ต้องตอบ — แค่ทำเครื่องหมายว่าอ่านแล้ว
                    });
                }
            }
            const askers = bots.filter(p => p.role !== MASTER_ROLE);
            if (!askers.length) return null;
            // จดคำถามที่ถามไปแล้ว + คำตอบ "ใช่" ของผู้ดำเนินเกม (ใครก็ได้ที่เป็นผู้ดำเนินเกม คนจริงก็นับ) ในรอบนี้
            (room.chatHistory || []).forEach(m => {
                if (m.messageType !== 'player' || !m.messageId || mem.handled.has(`seen:${m.messageId}`)) return;
                mem.handled.add(`seen:${m.messageId}`);
                if (master && m.playerId === master.playerId) {
                    if (/^ใช่(?!.*ถูกต้อง)/.test(String(m.message).trim())) mem.yes += 1;
                } else if (looksLikeQuestion(m.message)) {
                    mem.asked.add(normQuestion(m.message));
                }
            });
            const asker = askers[mem.asks % askers.length];
            return task(`ask:${mem.round}:${mem.asks}`, thinkMs(7000, 14000), current => {
                mem.asks += 1;
                const word = current.gameState.word;
                const fresh = CATEGORY_QUESTIONS.filter(entry => !mem.asked.has(normQuestion(entry.q)));
                const ask = entry => { mem.asked.add(normQuestion(entry.q)); say(current, asker.playerId, `${entry.q}?`); };
                const guessRandom = () => say(current, asker.playerId, `${pick(wordPool()) || 'แมว'} หรือเปล่า?`);
                if (asker.role === INSIDER_ROLE && word) {
                    // จอมบงการ: ถามปนกัน (ครึ่งหนึ่งชี้นำ ครึ่งหนึ่งเหมือนพลเมือง) ไม่ถามซ้ำ
                    // เดาคำให้เมื่อมีคำตอบ "ใช่" ในแชทแล้ว 2 ครั้ง (หรือถามกันมานานแล้วยังไม่มีใครใกล้)
                    if ((mem.yes >= 2 && Math.random() < 0.5) || mem.asks >= askers.length * 4) {
                        say(current, asker.playerId, `${word} หรือเปล่า?`);
                        return;
                    }
                    const category = categoryOf(word);
                    const leading = fresh.filter(entry => fact(entry, category) === true);
                    const choice = (leading.length && Math.random() < 0.5) ? pick(leading) : pick(fresh);
                    if (choice) ask(choice); else guessRandom();
                } else if (!fresh.length || Math.random() < 0.25) {
                    guessRandom();
                } else {
                    ask(pick(fresh));
                }
            });
        }
        if (gs.status === 'discussion' && masterBot) {
            // ปล่อยให้คนจริงได้คุยก่อน: กดไปโหวตเมื่อเวลาคุยผ่านไปราว 80%
            const total = (Number(gs.discussionSeconds) || 0) * 1000;
            const left = Math.max(0, (Number(gs.discussionEndsAt) || 0) - Date.now());
            const wait = Math.max(thinkMs(10000, 20000), left - total * 0.2);
            return task(`end:${gs.discussionEndsAt}`, wait, current => actions.endDiscussion(current));
        }
        if (gs.status === 'vote1') {
            const voters = bots.filter(p => !engine.voteDenyReason(gs, p, 'vote1') && p.vote1 !== 'yes' && p.vote1 !== 'no');
            if (!voters.length) return null;
            return task(`v1:${voters.map(p => p.playerId).join(',')}`, thinkMs(2000, 4000), current => {
                for (const bot of voters) {
                    if (current.gameState.status !== 'vote1') break;
                    // จอมบงการ: คนทายถูกไม่ใช่พวกตัวเอง → ใส่ร้ายว่าใช่ · คนอื่นไม่รู้ = สุ่ม
                    const choice = bot.role === INSIDER_ROLE ? 'yes' : (Math.random() < 0.4 ? 'yes' : 'no');
                    actions.vote1(current, bot, choice);
                }
            });
        }
        if (gs.status === 'vote2') {
            const voters = bots.filter(p => !engine.voteDenyReason(gs, p, 'vote2') && (p.vote2 === null || p.vote2 === undefined || p.vote2 === ''));
            if (!voters.length) return null;
            return task(`v2:${voters.map(p => p.playerId).join(',')}`, thinkMs(2000, 4000), current => {
                const need = Math.max(1, engine.countInsiders(current.gameState));
                for (const bot of voters) {
                    if (current.gameState.status !== 'vote2') break;
                    // จอมบงการไม่รู้ว่าใครเป็นจอมบงการอีกคน (ระบบไม่บอก) → บอทก็ไม่ใช้ข้อมูลนั้น
                    const pool = candidates(current).filter(id => id !== bot.playerId);
                    const picks = shuffle(pool).slice(0, need);
                    if (picks.length === need) actions.vote2(current, bot, picks);
                }
            });
        }
        if (gs.status === 'tiebreak') {
            const guesser = bots.find(p => p.playerId === gs.guesserId);
            if (!guesser) return null;
            return task(`tb:${gs.tiebreak?.endsAt || ''}`, thinkMs(2000, 4000), current => {
                const tied = (current.gameState.tiebreak?.candidates || []).filter(id => id !== guesser.playerId);
                const choice = pick(tied) || pick(current.gameState.tiebreak?.candidates || []);
                if (choice) actions.vote2(current, guesser, [choice]);
            });
        }
        if (gs.status === 'end' || gs.status === 'waiting' || gs.status === 'lobby') memo.delete(room.roomId);
        return null;
    };
}

module.exports = { createInsiderBotPlan, masterAnswer, categoryOf, isExactGuess, botMasterCanAnswer, CATEGORY_QUESTIONS };

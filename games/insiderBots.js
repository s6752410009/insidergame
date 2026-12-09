/**
 * บอท Insider — ไม่ใช้ AI ใช้คลังคำถามใช่/ไม่ใช่ + หมวดคำจาก words/undercover-th.csv และ words/drawguess-th.csv
 *  - บอทผู้ดำเนินเกม: เปิดคำ · ตอบคำถามในแชทตามจริง (รู้หมวดของคำ = ตอบ ใช่/ไม่ใช่ · ไม่รู้ = "ไม่รู้" ซึ่งเป็นคำตอบที่กติกาอนุญาต)
 *    · มีคนพิมพ์คำลับในแชท = ยืนยันว่าคนนั้นทายถูก · ช่วงคุย: กดไปโหวตเมื่อคุยพอแล้ว
 *  - บอทพลเมือง: ถามคำถามจากคลัง สลับกับเดาคำสุ่มจากคลังคำ (ไม่รู้คำลับ)
 *  - บอทจอมบงการ (รู้คำ): ถามคำถามชี้นำที่คำตอบจริงคือ "ใช่" แล้วถึงจุดหนึ่งก็เดาคำให้
 *  - โหวต: ตามสิทธิ์ของแต่ละช่วง · จอมบงการไม่โหวตตัวเอง/พวกเดียวกัน
 */
const fs = require('fs');
const path = require('path');
const { isBotId, thinkMs, pick, shuffle } = require('./partyBotKit');

/** คำถามที่ผู้ดำเนินเกมบอทตอบได้ตามจริงจากหมวดของคำ */
const CATEGORY_QUESTIONS = [
    { q: 'เป็นสัตว์ไหม', keys: ['สัตว์'], yes: c => c === 'สัตว์' },
    { q: 'กินได้ไหม', keys: ['กินได้', 'กินได้ไหม', 'ของกิน', 'อาหาร'], yes: c => ['อาหาร', 'ขนม', 'ผลไม้', 'ผัก', 'เครื่องดื่ม'].includes(c) },
    { q: 'เป็นสถานที่ไหม', keys: ['สถานที่'], yes: c => c === 'สถานที่' },
    { q: 'เป็นของใช้ไหม', keys: ['ของใช้', 'สิ่งของ'], yes: c => c === 'ของใช้' },
    { q: 'เป็นอาชีพไหม', keys: ['อาชีพ'], yes: c => c === 'อาชีพ' },
    { q: 'เกี่ยวกับกีฬาไหม', keys: ['กีฬา'], yes: c => c === 'กีฬา' },
    { q: 'อยู่ในธรรมชาติไหม', keys: ['ธรรมชาติ'], yes: c => c === 'ธรรมชาติ' },
    { q: 'เป็นยานพาหนะไหม', keys: ['ยานพาหนะ', 'พาหนะ', 'รถ'], yes: c => c === 'ยานพาหนะ' },
    { q: 'ดื่มได้ไหม', keys: ['ดื่ม'], yes: c => c === 'เครื่องดื่ม' },
    { q: 'เป็นผลไม้ไหม', keys: ['ผลไม้'], yes: c => c === 'ผลไม้' },
    { q: 'เป็นผักไหม', keys: ['ผัก'], yes: c => c === 'ผัก' },
    { q: 'เกี่ยวกับมือถือหรือแอปไหม', keys: ['มือถือ', 'แอป', 'เทคโนโลยี'], yes: c => c === 'แอปและเทคโนโลยี' },
    { q: 'ใส่ได้ไหม', keys: ['ใส่', 'เสื้อผ้า'], yes: c => c === 'เสื้อผ้า' },
    { q: 'เป็นความรู้สึกไหม', keys: ['ความรู้สึก', 'อารมณ์'], yes: c => c === 'ความรู้สึก' }
];

let CATEGORY_BY_WORD = null;
function categoryOf(word) {
    if (!CATEGORY_BY_WORD) {
        CATEGORY_BY_WORD = new Map();
        const read = name => { try { return fs.readFileSync(path.join(__dirname, '..', 'words', name), 'utf8').split(/\r?\n/).slice(1); } catch (_) { return []; } };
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

/** คำตอบตามจริงของผู้ดำเนินเกมบอท */
function masterAnswer(word, text) {
    const category = categoryOf(word);
    const msg = String(text || '');
    if (category) {
        const rule = CATEGORY_QUESTIONS.find(entry => entry.q === msg.replace(/\?$/, '').trim() || entry.keys.some(key => msg.includes(key)));
        if (rule) return rule.yes(category) ? 'ใช่' : 'ไม่ใช่';
    }
    return 'ไม่รู้';
}

function createInsiderBotPlan({ engine, MASTER_ROLE, INSIDER_ROLE, actions, say, wordPool, candidates }) {
    const memo = new Map(); // roomId → { round, handled:Set, asks }

    function memory(room) {
        const gs = room.gameState;
        const round = `${gs.countdownEndsAt || ''}:${gs.questionSeconds || ''}:${gs.word || ''}`;
        let entry = memo.get(room.roomId);
        if (!entry || entry.round !== round) {
            entry = { round, handled: new Set((room.chatHistory || []).map(m => m.messageId)), asks: 0 };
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
                        if (word && norm(pending.message).includes(norm(word))) {
                            say(current, masterBot.playerId, 'ใช่! ถูกต้อง 🎯');
                            actions.wordFound(current, pending.playerId);
                            return;
                        }
                        if (looksLikeQuestion(pending.message)) say(current, masterBot.playerId, masterAnswer(word, pending.message));
                        // ข้อความทั่วไป (ไม่ใช่คำถาม) ไม่ต้องตอบ — แค่ทำเครื่องหมายว่าอ่านแล้ว
                    });
                }
            }
            const askers = bots.filter(p => p.role !== MASTER_ROLE);
            if (!askers.length) return null;
            const asker = askers[mem.asks % askers.length];
            return task(`ask:${mem.round}:${mem.asks}`, thinkMs(7000, 14000), current => {
                mem.asks += 1;
                const word = current.gameState.word;
                if (asker.role === INSIDER_ROLE && word) {
                    // จอมบงการ: ถามชี้นำ (คำถามที่คำตอบจริงคือ ใช่) ถามไปสักพักแล้วเดาคำให้
                    if (mem.asks >= askers.length * 2 && Math.random() < 0.5) {
                        say(current, asker.playerId, `${word} หรือเปล่า?`);
                    } else {
                        const category = categoryOf(word);
                        const leading = CATEGORY_QUESTIONS.filter(entry => category && entry.yes(category));
                        say(current, asker.playerId, `${(pick(leading) || pick(CATEGORY_QUESTIONS)).q}?`);
                    }
                } else if (Math.random() < 0.25) {
                    say(current, asker.playerId, `${pick(wordPool()) || 'แมว'} หรือเปล่า?`);
                } else {
                    say(current, asker.playerId, `${pick(CATEGORY_QUESTIONS).q}?`);
                }
            });
        }
        if (gs.status === 'discussion' && masterBot) {
            return task(`end:${gs.discussionEndsAt}`, thinkMs(10000, 20000), current => actions.endDiscussion(current));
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
                    const pool = candidates(current).filter(id => id !== bot.playerId
                        && !(bot.role === INSIDER_ROLE && (current.gameState.players.find(p => p.playerId === id) || {}).role === INSIDER_ROLE));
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

module.exports = { createInsiderBotPlan, masterAnswer, categoryOf, CATEGORY_QUESTIONS };

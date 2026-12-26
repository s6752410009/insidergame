'use strict';
/**
 * เอาชื่อกับรหัสของคนที่ลบบัญชีออกจากแถวบันทึก — แถวยังอยู่และนับยอดได้เหมือนเดิม
 * ล้วนๆ ไม่แตะที่เก็บข้อมูล (ใครเดินอ่าน/เขียนดู playerErasure.js)
 *
 * บันทึกระหว่างเล่นมีแต่ชื่อในข้อความ ไม่มีรหัส: รู้ว่าเป็นของใครจากห้องที่คนนั้นนั่งอยู่ในวันนั้น
 * คนอื่นที่ชื่อเหมือนกันในห้องอื่นจึงไม่โดนไปด้วย
 */
const { isDeepStrictEqual } = require('util');
const { DELETED_NAME, aliasOf, isDeleted } = require('./deletedPlayers');
const { recordedNames } = require('./activityIdentity');

// คำที่เว็บเขียนเองในบันทึก มีคนตั้งเป็นชื่อได้: แทนเฉพาะต้นบรรทัดที่เป็นของคนนั้นแน่ๆ
const SITE_WORDS = new Set(['admin', 'system', 'unknown', 'ghost', 'server', 'insider', 'master', 'แอดมิน', 'ระบบ', 'หัวห้อง', 'ผู้เล่น', 'ห้อง', 'เกม', 'คน', 'รอบ', 'มือ', 'ตา', 'แต้ม', 'คะแนน',
    'ทีม', 'ทีมแดง', 'ทีมน้ำเงิน', 'ทีมเรา', 'ฝ่ายตรงข้าม', 'บอท', 'ไม่ทราบ', 'ไม่มี', 'ชนะ', 'แพ้', 'เสมอ', 'จบ', 'เริ่มเกม', 'เริ่ม', 'ออก', 'หมดเวลา', 'หมาป่า', 'ชาวบ้าน', 'หมอ', 'สายลับ', 'พลเมือง']);
const NOT_NAMES = new Set(['event', 'kind', 'reason', 'phase', 'gameId', 'resultId', 'winnerRole', 'word', 'socketEvent']);
const FREE_TEXT = new Set(['text', 'words', 'settings']);
const PLAYER_ID = /[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}/gi;
const DAY = 86400000;

const dayNumber = at => Math.floor(new Date(at).getTime() / DAY);
const escapeRegex = text => text.replace(/[\\^$.*+?()[\]{}|/-]/g, '\\$&');
const isPlain = value => value !== null && typeof value === 'object' && (Array.isArray(value) || [Object.prototype, null].includes(Object.getPrototypeOf(value)));

/** เปลี่ยนทุกข้อความในก้อนข้อมูล · ชื่อช่องก็ส่งไปถามด้วย (key = null) เผื่อเป็นรหัสผู้เล่น */
function mapDeep(value, change, key = '') {
    if (typeof value === 'string') return change(value, key);
    if (!isPlain(value)) return value;
    if (Array.isArray(value)) return value.map(item => mapDeep(item, change, key));
    return Object.fromEntries(Object.entries(value).map(([name, item]) => [change(name, null), mapDeep(item, change, name)]));
}

function holds(value, test) {
    if (typeof value === 'string') return test(value);
    return isPlain(value) && (Array.isArray(value) ? value : Object.entries(value).flat()).some(item => holds(item, test));
}

/**
 * หาว่ามีชื่อไหนอยู่ในข้อความบ้าง · ลบทีละหลายพันคนได้ ไล่ถามทีละชื่อช้าเกินไป
 * → ชื่อเยอะ: ตัดข้อความเป็นท่อนยาวเท่าชื่อแล้วดูว่าท่อนไหนเป็นชื่อ · list โตขึ้นระหว่างทางได้
 */
function createFinder(list) {
    const byLength = new Map();
    let known = 0;
    return text => {
        const all = Array.isArray(list) ? list.length : list.size;
        if (all < 40) return [...list].filter(name => text.includes(name));
        if (known < all) {
            [...list].slice(known).forEach(name => { if (!byLength.has(name.length)) byLength.set(name.length, new Set()); byLength.get(name.length).add(name); });
            known = all;
        }
        const found = new Set();
        byLength.forEach((names, length) => {
            for (let at = 0; at + length <= text.length; at++) {
                const part = text.substr(at, length);
                if (names.has(part)) found.add(part);
            }
        });
        return [...found];
    };
}

/**
 * แทนชื่อเฉพาะตอนที่เป็นคำเต็ม ("เมย์" ไม่โดนใน "น้องเมย์") · บางเกมเขียน ชื่อเปิด "คำ" ติดกัน
 * ชื่อตัวเดียว ตัวเลขล้วน หรือมีแต่สัญลักษณ์ ซ้ำกับของอื่นในข้อความได้ — แทนเฉพาะที่ขึ้นต้นบรรทัด
 * othersIn(ข้อความ) = ชื่อคนอื่นในข้อความนั้น ที่มีชื่อนี้อยู่ข้างใน ("น้องเมย์ 2") ต้องเหลือไว้ทั้งชื่อ
 */
function nameReplacer(names, othersIn) {
    const AFTER = '(?:(?![\\p{L}\\p{M}\\p{N}_])|(?=เปิด "))';
    const usual = [], short = [], site = [];
    names.forEach(name => {
        const isShort = Array.from(name.replace(/\p{M}/gu, '')).length < 2 || !/\p{L}/u.test(name);
        (SITE_WORDS.has(name.toLowerCase()) ? site : isShort ? short : usual).push(name);
    });
    const longestFirst = list => list.sort((a, b) => b.length - a.length).map(escapeRegex).join('|');
    const compiled = new Map(); // ลบทีละหลายร้อยคนได้: สร้างเฉพาะชื่อที่เจอในข้อความจริง
    const usualIn = createFinder(usual);
    function anywhere(text) {
        const hit = usualIn(text);
        if (!hit.length) return text;
        const keep = othersIn(text).filter(other => !names.has(other) && hit.some(name => other.includes(name)));
        const list = hit.concat(keep), key = list.join('\n');
        if (!compiled.has(key)) compiled.set(key, new RegExp(`(?<![\\p{L}\\p{N}_]\\p{M}*)(?:${longestFirst(list)})${AFTER}`, 'gu'));
        return text.replace(compiled.get(key), found => (keep.includes(found) ? found : DELETED_NAME));
    }
    const starter = list => (list.length ? new RegExp(`^([^\\p{L}\\p{N}]*?)(?:${longestFirst(list)})${AFTER}`, 'u') : null);
    const shortStart = starter(short.slice()), ownStart = starter(short.concat(site));
    return (text, own) => {
        const first = own ? ownStart : shortStart;
        return anywhere(first ? text.replace(first, `$1${DELETED_NAME}`) : text);
    };
}

/**
 * @param {Array<{playerId: string, names: string[]}>} jobs คนที่ลบ กับชื่อที่รู้ว่าเคยใช้
 * @param {string[]} taken ชื่อที่คนอื่นใช้อยู่ตอนนี้
 */
function createAnonymiser(jobs, taken = []) {
    const alias = new Map(jobs.map(({ playerId }) => [playerId, aliasOf(playerId)]));
    const mine = new Set([...alias.keys(), ...alias.values()]);
    const names = new Set(), inUse = new Set(taken), others = new Set(taken);
    const seats = new Map(); // ห้อง -> วันที่คนเหล่านี้อยู่ในห้องนั้น
    const othersIn = createFinder(others);
    let learnt = [];         // ชื่อที่เพิ่งรู้จากแถวเก่า ต้องจดลงงานค้างก่อนเขียนทับแถวนั้น
    let inRoom = null, open = null;

    function addName(playerId, value) {
        const name = typeof value === 'string' ? value.trim() : '';
        if (!name || name === DELETED_NAME || mine.has(name) || names.has(name)) return;
        names.add(name);
        inRoom = open = null;
        if (playerId) learnt.push({ playerId, names: [name] });
    }
    jobs.forEach(job => (job.names || []).forEach(name => addName(null, name)));

    // ข้อความที่ไม่มีห้องให้เทียบ: ชื่อที่ตอนนี้เป็นของคนอื่นแล้ว บอกไม่ได้ว่าหมายถึงใคร จึงไม่แตะ
    function replaceNames(text, scope) {
        if (typeof text !== 'string' || !text || !names.size) return text;
        if (scope === 'open') return (open ||= nameReplacer(new Set([...names].filter(name => !inUse.has(name))), othersIn))(text, false);
        return (inRoom ||= nameReplacer(names, othersIn))(text, scope === 'own');
    }
    const isName = (text, scope) => names.has(text) && !(scope === 'open' && inUse.has(text));
    const replaceList = (text, scope) => text.split(', ').map(item => (isName(item, scope) ? DELETED_NAME : item)).join(', ');
    const replaceIds = text => (typeof text !== 'string' || text.length < 36 ? text : text.replace(PLAYER_ID, found => alias.get(found) || found));

    const isOwn = entry => holds(entry.meta, value => mine.has(value)) || replaceIds(entry.message) !== entry.message;
    function isNear(entry) {
        const days = seats.get(entry.roomId), day = dayNumber(entry.timestamp);
        return Boolean(days) && (days.has(day) || days.has(day - 1) || days.has(day + 1)); // เกมคร่อมเที่ยงคืนได้
    }

    /** อ่านแถวที่มีรหัสของคนเหล่านี้: อยู่ห้องไหน วันไหน ใช้ชื่ออะไร */
    function learn(entry) {
        if (!isOwn(entry)) return false;
        if (entry.roomId) {
            if (!seats.has(entry.roomId)) seats.set(entry.roomId, new Set());
            seats.get(entry.roomId).add(dayNumber(entry.timestamp));
        }
        const meta = isPlain(entry.meta) ? entry.meta : {}, note = (playerId, name) => { if (alias.has(playerId)) addName(playerId, name); };
        Object.entries(isPlain(meta.participantNames) ? meta.participantNames : {}).forEach(([playerId, name]) => {
            if (alias.has(playerId)) addName(playerId, name);
            else if (!mine.has(playerId) && typeof name === 'string') others.add(name);
        });
        note(meta.playerId, meta.playerName);
        note(meta.actorId, meta.actorName);
        if (entry.category === 'join' || entry.category === 'leave') note(meta.playerId, recordedNames(entry)[0]);
        return true;
    }

    /** ห้องที่คนเหล่านี้อยู่ในช่วงนี้ */
    function roomsBetween(from, to) {
        const first = dayNumber(from) - 1, last = dayNumber(to) + 1;
        return [...seats].filter(([, days]) => [...days].some(day => day >= first && day <= last)).map(([roomId]) => roomId);
    }

    /** แถวที่แก้แล้ว หรือ null ถ้าไม่มีอะไรต้องแก้ */
    function change(entry) {
        const event = String(entry.meta?.event || '');
        let scope = null;
        if (isOwn(entry)) scope = 'own';
        else if (entry.roomId) scope = isNear(entry) ? 'room' : null;
        // บรรทัดหลังบ้านไม่มีห้องและบางทีไม่มีรหัส · ข้อความแชทโลกของคนอื่นไม่แตะ
        else if (['admin', 'chat'].includes(entry.category) && event !== 'world_chat_message') scope = 'open';
        if (!scope) return null;

        const { participantNames, ...rest } = isPlain(entry.meta) ? entry.meta : {};
        const meta = mapDeep(rest, (value, key) => {
            const text = replaceIds(value);
            if (key === null || NOT_NAMES.has(key)) return text;
            const out = replaceList(text, scope);
            return FREE_TEXT.has(key) || (key !== 'players' && value.length > 60) ? replaceNames(out, scope) : out;
        });
        if (participantNames !== undefined) {
            // โต๊ะใหญ่: รายชื่อยาวจนถูกตัดเป็นข้อความ ชื่อท้ายสุดขาดครึ่งจนเทียบไม่ได้ → ทิ้งชื่อนั้น
            meta.participantNames = !isPlain(participantNames) ? String(replaceNames(replaceIds(participantNames), scope)).replace(scope === 'own' ? /,"[^"]*(?:":"[^"]*)?…$/ : /$^/, '…')
                : Object.fromEntries(Object.entries(participantNames).map(([playerId, name]) => (mine.has(playerId) ? [alias.get(playerId) || playerId, DELETED_NAME] : [playerId, name])));
        }
        if (mine.has(meta.playerId) && meta.playerName) meta.playerName = DELETED_NAME;
        if (mine.has(meta.actorId) && meta.actorName) meta.actorName = DELETED_NAME;
        let message = String(entry.message || '');
        // สิ่งที่คนนี้พิมพ์ในแชทโลก (report = คนอื่นรายงาน บรรทัดนั้นไม่มีข้อความ)
        if (event.startsWith('world_chat_') && event !== 'world_chat_report' && mine.has(meta.author || meta.playerId)) {
            delete meta.text;
            delete meta.words;
            message = event === 'world_chat_message' ? `💬 ${DELETED_NAME}: (ลบข้อความแล้ว)` : message.replace(/: "[\s\S]*"$/, '');
        }
        const next = { ...entry, message: replaceNames(replaceIds(message), scope), roomName: replaceNames(entry.roomName, scope === 'open' ? 'open' : 'room'), meta: isPlain(entry.meta) ? meta : entry.meta };
        return isDeepStrictEqual([next.message, next.roomName, next.meta], [entry.message, entry.roomName, entry.meta]) ? null : next;
    }

    /** ประวัติเกมในสถิติของคนอื่น: เก็บแค่ชื่อผู้ชนะ (บางเกมเก็บรหัสด้วย) */
    function changeHistory(row) {
        const next = mapDeep(row, (value, key) => {
            if (key === 'winnerName' || key === 'winnerLabel') return replaceList(value, 'open');
            return key === 'resultText' || key === 'roomName' ? replaceNames(value, 'open') : replaceIds(value);
        });
        return isDeepStrictEqual(next, row) ? null : next;
    }

    /** สำเนาเก่าเป็นไฟล์: ทิ้งแถวของคนเหล่านี้ · keepRows = แถวต้องอยู่ (รายชื่อแบน) แต่ไม่มีชื่อ */
    function scrub(value, keepRows = false) {
        if (Array.isArray(value)) return value.filter(item => keepRows || !(alias.has(item) || alias.has(item?.playerId))).map(item => scrub(item, keepRows));
        if (!isPlain(value)) return value;
        const owned = alias.has(value.playerId), out = {};
        Object.entries(value).forEach(([key, item]) => {
            if (!keepRows && alias.has(key.split(':').pop())) return;
            if (key === 'gameHistory' && Array.isArray(item)) out[key] = item.map(row => changeHistory(row) || row);
            else out[key] = owned && key === 'playerName' ? DELETED_NAME : scrub(item, keepRows);
        });
        return out;
    }

    return {
        ids: [...alias.keys()],
        known: [...mine],
        learn,
        takeLearnt: () => learnt.splice(0),
        roomsBetween,
        change,
        changeHistory,
        scrub,
        aliasOf: playerId => alias.get(playerId) || (mine.has(playerId) ? playerId : null),
        // แถวเก่าบางแถวมีแต่ชื่อ (ตารางซีซันที่พิมพ์มือ)
        isTheirs: (playerId, name) => alias.has(playerId) || (!playerId && isName(name, 'open')),
        plainText: text => replaceNames(replaceIds(text), 'open')
    };
}

/** บรรทัดใหม่ที่ยังพูดถึงบัญชีที่ลบไปแล้ว (เกมที่เล่นค้างอยู่ตอนลบ) — ไม่ให้รหัสเดิมลงบันทึกอีก */
function maskDeleted(meta) {
    if (!isPlain(meta) || !holds(meta, isDeleted)) return meta;
    const out = mapDeep(meta, value => (isDeleted(value) ? aliasOf(value) : value));
    if (isDeleted(meta.playerId) && out.playerName) out.playerName = DELETED_NAME;
    if (isDeleted(meta.actorId) && out.actorName) out.actorName = DELETED_NAME;
    return out;
}

module.exports = { createAnonymiser, maskDeleted };

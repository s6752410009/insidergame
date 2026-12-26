// กฎเดียวของข้อความที่คนเล่นตั้งเองแล้วคนอื่นเห็น — ชื่อคน ชื่อห้อง และข้อความที่ถูกตอบกลับในแชท
// ทุกทางที่ตั้งชื่อได้ต้องผ่าน cleanName() ที่นี่ หน้าเว็บจึงไม่ต้องเดาว่าชื่อจะมีอะไรปนมา

// ตัวที่มองไม่เห็นหรือสลับทิศการอ่าน (เว้นตัวเชื่อมอีโมจิ U+200D ซึ่งจัดการแยก)
const INVISIBLE = /(?!\u200d)[\p{Cc}\p{Cf}\p{Co}\p{Cs}\u034f\u115f\u1160\u17b4\u17b5\u2800\u3164\uffa0]/gu;
const LOOSE_JOINER = /(?<!\p{Extended_Pictographic}[\ufe0f\u{1f3fb}-\u{1f3ff}]{0,2})\u200d|\u200d(?!\p{Extended_Pictographic})/gu;
// เครื่องหมายที่มีความหมายในโค้ดหน้าเว็บ → ตัวที่หน้าตาเหมือนกัน
const LOOK_SAME = { '\'': '’', '`': '’', '"': '”', '<': '‹', '>': '›', '\\': '' };

/** ทำชื่อให้แสดงได้ปลอดภัยเสมอ · ค่าที่ไม่ใช่ข้อความหรือไม่เหลืออะไรให้เห็น = '' */
function cleanName(value, maxLength = 200) {
    if (typeof value !== 'string') return '';
    const text = value.slice(0, maxLength * 12 + 100)
        .normalize('NFC')
        .replace(/[\t\n\v\f\r]/g, ' ')
        .replace(INVISIBLE, '')
        .replace(LOOSE_JOINER, '')
        .replace(/['"`<>\\]/g, char => LOOK_SAME[char])
        .replace(/\$(?=\{)/g, '＄')
        .replace(/(\p{M}{3})\p{M}+/gu, '$1')
        .replace(/\p{Z}+/gu, ' ')
        .trim();
    return Array.from(text).slice(0, maxLength).join('').replace(/\u200d$/, '').trim();
}

// ตัวที่คนใช้แทนกันเพื่อให้ดูเหมือนอีกคำ (เลขแทนตัวอักษร · ซีริลลิก · กรีก)
const TWINS = {
    0: 'o', 1: 'i', 3: 'e', 4: 'a', 5: 's', 7: 't', '@': 'a', $: 's', '!': 'i', '|': 'i',
    а: 'a', е: 'e', о: 'o', р: 'p', с: 'c', х: 'x', у: 'y', і: 'i', ѕ: 's', м: 'm', н: 'h', т: 't', к: 'k', в: 'b', ԁ: 'd', п: 'n',
    α: 'a', ε: 'e', ο: 'o', ι: 'i', τ: 't', ρ: 'p', κ: 'k', μ: 'm', η: 'n', υ: 'y'
};
const plain = value => value.normalize('NFKC').toLowerCase();
const RESERVED = new Set(['system', 'server', 'admin', 'administrator', 'moderator', 'mod', 'staff', 'insiderthme', 'ระบบ', 'ทีมงาน', 'เจ้าหน้าที่'].map(plain));
const RESERVED_INSIDE = ['แอดมิน', 'ผู้ดูแลระบบ'].map(plain);

/** ชื่อที่ทำให้คนอื่นเข้าใจว่าเป็นระบบหรือทีมงาน (ตั้งได้เฉพาะแอดมินเว็บ) */
function isReservedName(value) {
    const words = plain(cleanName(value))
        .replace(/./gu, char => TWINS[char] || char)
        .split(/[^\p{L}\p{M}\p{N}]+/u)
        .filter(Boolean);
    const joined = words.join('');
    return RESERVED.has(joined)
        || words.some(word => word.startsWith('admin'))
        || RESERVED_INSIDE.some(word => joined.includes(word));
}

const ENTITIES = { amp: '&', lt: '<', gt: '>', quot: '"', '#39': '\'' };

// ช่องแชทไหนอ้างข้อความจากประวัติไหนได้ = เฉพาะที่คนรับทุกคนเห็นอยู่แล้ว (แชทหมาป่า/แชทผีห้ามหลุดไปช่องอื่น)
const QUOTABLE = {
    public: ['chatHistory'],
    werewolf: ['chatHistory', 'werewolfChatHistory'],
    ghost: ['chatHistory', 'werewolfGhostChatHistory']
};

/**
 * ข้อความที่ถูกตอบกลับ — หยิบจากประวัติแชทของเซิร์ฟเวอร์ตามเลขข้อความ
 * ไม่ใช้ชื่อ/ข้อความ/สีที่หน้าเว็บส่งมา จึงอ้างว่าใครพูดอะไรไม่ได้ถ้าไม่ได้พูดจริง
 */
function quoteFromRoom(room, channel, reply) {
    const id = reply && typeof reply === 'object' && typeof reply.id === 'string' ? reply.id : '';
    if (!id) return null;
    for (const key of QUOTABLE[channel] || []) {
        const source = Array.isArray(room[key]) && room[key].find(entry => entry && entry.messageId === id);
        if (!source) continue;
        const firstLine = String(source.message || '').split('\n')[0]
            .replace(/&(amp|lt|gt|quot|#39);/g, (_, name) => ENTITIES[name]);
        return {
            id,
            name: source.playerId ? (source.displayName || source.playerName) : 'ระบบ',
            content: Array.from(firstLine).slice(0, 120).join(''),
            color: source.color
        };
    }
    return null;
}

module.exports = { cleanName, isReservedName, quoteFromRoom };

// กฎของข้อความที่คนเล่นตั้งเองแล้วคนอื่นเห็น: ชื่อคน ชื่อห้อง และข้อความที่ถูกตอบกลับในแชท
require('./isolateTestData');
const assert = require('node:assert');
const text = require('../managers/displayText');
let checks = 0;
const same = (value, expected, message) => { checks++; assert.strictEqual(value, expected, message || JSON.stringify(value)); };

// ---------- ชื่อปกติต้องไม่ถูกแตะ ----------
for (const name of ['มาร์ค', 'กี้', 'น้ำใจ', 'Mark 99', 'guest012345', '𝓜𝓪𝓻𝓴', '⭐ดาว⭐', '👨‍👩‍👧 บ้านเรา', '❤️รักแม่', 'José', 'A & B', 'นัท (คนเดิม)', 'ไก่_ทอด-01', '#1', '100%']) {
    same(text.cleanName(name, 40), name, 'ชื่อปกติต้องเหมือนเดิม: ' + name);
}

// ---------- ตัวที่มองไม่เห็น / ตัวสลับทิศ / ช่องว่างซ้อน ----------
same(text.cleanName('  มาร์ค   เอง  '), 'มาร์ค เอง');
same(text.cleanName('มา\u200bร์ค\u2060'), 'มาร์ค');
same(text.cleanName('\u202eadmin\u202c'), 'admin');
same(text.cleanName('A\u0000B\u0007C\nD'), 'ABC D');
same(text.cleanName('ก\u00a0ข\u3000ค'), 'ก ข ค');
same(text.cleanName('\u3164\u115f\u2800'), '', 'ชื่อที่มองไม่เห็นทั้งชื่อ = ไม่มีชื่อ');
same(text.cleanName('a\u200db'), 'ab', 'ตัวเชื่อมอีโมจิอยู่กับตัวอักษรไม่ได้');
same(text.cleanName('e\u0301'), 'é', 'ตัวอักษรเดียวกันต้องเก็บแบบเดียวกัน');
same(text.cleanName('ก' + '\u0e49'.repeat(12)), 'ก' + '\u0e49'.repeat(3), 'วรรณยุกต์ซ้อนไม่เกินสามตัว');
same(text.cleanName('\ud800abc'), 'abc');

// ---------- เครื่องหมายที่มีความหมายในโค้ดหน้าเว็บ แปลงเป็นตัวหน้าตาเหมือนกัน ----------
same(text.cleanName(`O'Neil`), 'O’Neil');
same(text.cleanName('<b>"หนา"</b>'), '‹b›”หนา”‹/b›');
same(text.cleanName('a\\b`c'), 'ab’c');
same(text.cleanName('${name}'), '＄{name}');
assert.ok(!/[<>"'`\\]|\$\{/.test(text.cleanName('<img src=x onerror="a(\'1\')">`${1}`\\', 200)));
checks++;

// ---------- ชนิดผิด / ยาวเกิน ----------
for (const value of [null, undefined, 5, true, {}, [], ['a'], { toString: () => 'x' }]) same(text.cleanName(value), '');
same(text.cleanName('ก'.repeat(50), 20), 'ก'.repeat(20));
same(text.cleanName('😀'.repeat(30), 20), '😀'.repeat(20), 'อีโมจินับเป็นหนึ่งตัว');
same(text.cleanName('👨‍👩‍👧'.repeat(9), 4).endsWith('\u200d'), false, 'ตัดความยาวแล้วไม่เหลือตัวเชื่อมค้าง');
same(text.cleanName(text.cleanName(`  <a>  'x'  `)), text.cleanName(`  <a>  'x'  `), 'ทำซ้ำได้ผลเดิม');
{
    const started = Date.now();
    text.cleanName('ก้'.repeat(400000), 40);
    assert.ok(Date.now() - started < 300, 'ข้อความยาวมากต้องไม่ทำให้ช้า');
    checks++;
}

// ---------- ชื่อห้องที่ระบบตั้งให้ต้องไม่ถูกแตะ (ระบบเทียบชื่อนี้เพื่อรู้ว่าหัวห้องยังไม่ได้ตั้งเอง) ----------
for (const name of Object.values(require('../managers/roomManager').DEFAULT_ROOM_NAMES)) same(text.cleanName(name, 40), name);

// ---------- ชื่อที่สงวนไว้ให้ระบบและทีมงาน ----------
for (const name of ['System', 'system', 'SYSTEM', 'S y s t e m', 'Sуstem', 'ระบบ', ' ระบบ ', 'Admin', 'ADM1N', 'adm!n', 'аdmin', 'ａｄｍｉｎ', 'admin2', 'Mark [Admin]', '[admin]', 'Site Admin', 'แอดมิน', 'แอดมินใจดี', 'ผู้ดูแลระบบ', 'Administrator', 'ทีมงาน', 'insider-th.me', 'moderator', 'mod', 'Staff']) {
    same(text.isReservedName(name), true, 'ต้องสงวน: ' + name);
}
for (const name of ['Badminton', 'มาร์ค', 'ระบบสุริยะ', 'Systematic', 'modern', 'Modena', 'Insider', 'staffan', 'แอด', 'Nadmin', 'model', '']) {
    same(text.isReservedName(name), false, 'ใช้ได้ปกติ: ' + name);
}

// ---------- ข้อความที่ถูกตอบกลับ มาจากประวัติของเซิร์ฟเวอร์เท่านั้น ----------
const room = {
    chatHistory: [
        { messageId: 'msg-a-1', playerId: 'p1', playerName: 'มาร์ค', displayName: 'มาร์ค [Admin]', message: 'A &amp; B &lt;3\nบรรทัดสอง', color: '#e74c3c' },
        { messageId: 'msg-a-2', playerId: null, playerName: 'System', message: 'กี้ เข้าห้อง', color: '#3498db' },
        { messageId: 'msg-a-3', playerId: 'p2', playerName: 'กี้', message: 'ย'.repeat(400), color: '#2ecc71' }
    ],
    werewolfChatHistory: [{ messageId: 'msg-w-1', playerId: 'p3', playerName: 'หมาป่า', message: 'ลงที่กี้', color: '#fff' }],
    werewolfGhostChatHistory: [{ messageId: 'msg-g-1', playerId: 'p4', playerName: 'ผี', message: 'เขาเป็นหมา', color: '#fff' }]
};
const quoted = (channel, reply) => text.quoteFromRoom(room, channel, reply);
assert.deepStrictEqual(quoted('public', { id: 'msg-a-1', name: 'คนอื่น', content: 'ไม่ได้พูด', color: 'red;x' }),
    { id: 'msg-a-1', name: 'มาร์ค [Admin]', content: 'A & B <3', color: '#e74c3c' });
assert.deepStrictEqual(quoted('public', { id: 'msg-a-2' }), { id: 'msg-a-2', name: 'ระบบ', content: 'กี้ เข้าห้อง', color: '#3498db' });
checks += 2;
same(quoted('public', { id: 'msg-a-3' }).content.length, 120);
for (const reply of [null, undefined, 'x', 5, {}, { id: 5 }, { id: 'ไม่มี' }, { id: { $ne: 1 } }, { name: 'มาร์ค', content: 'ลอยๆ' }]) same(quoted('public', reply), null);
// แต่ละช่องอ้างได้เฉพาะข้อความที่คนรับทุกคนเห็นอยู่แล้ว — แชทหมาป่า/แชทผีห้ามหลุดไปช่องอื่น
for (const [channel, seen] of Object.entries({ public: ['msg-a-1'], werewolf: ['msg-a-1', 'msg-w-1'], ghost: ['msg-a-1', 'msg-g-1'] })) {
    for (const id of ['msg-a-1', 'msg-w-1', 'msg-g-1']) same(quoted(channel, { id })?.id || null, seen.includes(id) ? id : null, channel + ' ← ' + id);
}
same(text.quoteFromRoom({}, 'public', { id: 'msg-a-1' }), null);
same(quoted('ช่องที่ไม่มี', { id: 'msg-a-1' }), null);

console.log('smoke-display-text: OK (' + checks + ' checks)');

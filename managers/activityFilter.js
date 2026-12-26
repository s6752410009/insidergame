'use strict';
// ตัวกรองรายการบันทึก เขียนครั้งเดียวใช้สองที่
//   toMongo   ให้ฐานข้อมูลคัดเอง (เดิมลากทุกแถวของช่วงนั้นออกมาคัดในเซิร์ฟเวอร์เกม)
//   matcher   ใช้กับไฟล์ตอนไม่มีฐานข้อมูล — ต้องได้ผลเหมือน toMongo เสมอ
const START = ['game_start'],
    END = ['game_end', 'round_end'],
    ABORT = ['game_abort', 'table_end'];
const PLAY = [...START, ...END, ...ABORT];
const OWN = ['join', 'leave', 'admin', 'system', 'chat'];
const EVENT = 'entry.meta.event',
    CATEGORY = 'entry.category',
    TYPE = 'entry.type';
const WHO = ['entry.meta.playerId', 'entry.meta.actorId', 'entry.meta.participantIds'];
const TEXT = [
    'entry.message',
    'entry.gameMode',
    'entry.gameModeLabel',
    'entry.roomId',
    'entry.roomName',
    'entry.meta.playerName',
    'entry.meta.actorName',
    'entry.meta.players',
    ...WHO,
];

// ประเภทเดียวกับ eventKind ใน activityReport.js
function kindParts(kind) {
    if (kind === 'start') return [{ [EVENT]: { $in: START } }];
    if (kind === 'end') return [{ [EVENT]: { $in: END } }];
    if (kind === 'abort') return [{ [EVENT]: { $in: ABORT } }];
    if (kind === 'error')
        return [
            { [EVENT]: { $nin: PLAY } },
            { $or: [{ [CATEGORY]: 'error' }, { [TYPE]: 'error' }] },
        ];
    const calm = [
        { [EVENT]: { $nin: PLAY } },
        { [TYPE]: { $ne: 'error' } },
    ];
    if (OWN.includes(kind)) return [...calm, { [CATEGORY]: kind }];
    if (kind === 'detail')
        return [...calm, { [CATEGORY]: { $nin: [...OWN, 'error'] } }];
    return [];
}
const whoIs = (ids) => ({
    $or: WHO.map((field) => ({
        [field]: ids.length === 1 ? ids[0] : { $in: ids },
    })),
});
const literal = (text) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

function toMongo(filter = {}) {
    const all = [];
    if (filter.mode && filter.mode !== 'all')
        all.push({ 'entry.gameMode': filter.mode });
    if (filter.events) all.push({ [EVENT]: { $in: filter.events } });
    if (filter.rooms) all.push({ 'entry.roomId': { $in: filter.rooms } });
    all.push(...kindParts(filter.kind));
    if (filter.playerId) all.push(whoIs([filter.playerId]));
    if (filter.who) all.push(whoIs(filter.who));
    // แถวที่อาจพูดถึงคนที่ลบบัญชี: มีรหัสของเขา · ห้องที่เขาอยู่ · บรรทัดหลังบ้านกับแชทโลกที่ไม่มีห้อง
    if (filter.near)
        all.push({
            $or: [
                ...whoIs(filter.near.who).$or,
                { 'entry.roomId': { $in: filter.near.rooms } },
                {
                    'entry.roomId': null,
                    [CATEGORY]: { $in: ['admin', 'chat'] },
                },
            ],
        });
    if (filter.search) {
        const like = { $regex: literal(filter.search), $options: 'i' };
        const any = TEXT.map((field) => ({ [field]: like }));
        if (filter.ids?.length) any.push(...whoIs(filter.ids).$or);
        all.push({ $or: any });
    }
    return all.length ? { $and: all } : {};
}

const compiled = new WeakMap(); // คำค้นหนึ่งคำใช้กับหลายหมื่นแถว สร้าง RegExp ครั้งเดียว
const read = (record, path) =>
    path.split('.').reduce((part, name) => part?.[name], record);
function test(value, want) {
    if (Array.isArray(value)) {
        // $nin/$ne บนรายการ = ต้องไม่มีสักตัว · นอกนั้นมีสักตัวก็พอ (กติกาเดียวกับ MongoDB)
        if (want && typeof want === 'object' && (want.$nin || '$ne' in want))
            return value.every((item) => test(item, want));
        return value.some((item) => test(item, want));
    }
    if (!want || typeof want !== 'object') return value === want;
    if (want.$in) return want.$in.includes(value);
    if (want.$nin) return !want.$nin.includes(value);
    if ('$ne' in want) return value !== want.$ne;
    if (want.$regex) {
        if (!compiled.has(want))
            compiled.set(want, new RegExp(want.$regex, want.$options));
        return typeof value === 'string' && compiled.get(want).test(value);
    }
    return false;
}
function check(record, condition) {
    return Object.entries(condition).every(([key, want]) => {
        if (key === '$and') return want.every((part) => check(record, part));
        if (key === '$or') return want.some((part) => check(record, part));
        return test(read(record, key), want);
    });
}
// matcher(filter)(entry) → ตรงตัวกรองไหม
function matcher(filter) {
    const condition = toMongo(filter);
    return (entry) => check({ entry }, condition);
}

module.exports = { toMongo, matcher, check };

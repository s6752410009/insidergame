/**
 * อ่านทั้งคอลเลกชันตอนเปิดเซิร์ฟเวอร์: ได้ครบทุกแถว หรือ error (ผู้เรียกลองใหม่ ห้ามใช้ของที่อ่านมาครึ่งเดียว)
 *
 * ฐานข้อมูลจริงส่งให้สายหนึ่งได้ราว 0.9 MB ต่อวินาที (สถิติ 13 MB สายเดียว = 15 วินาที ที่คนเล่นต้องรอทุกครั้งที่ deploy)
 * → ขอรายชื่อแถวกับขนาดก่อน แล้วแบ่งอ่านหลายสายพร้อมกัน เหลือราว 2 วินาที
 *
 * ข้อมูลดิบ ไม่สร้างเอกสาร mongoose ทีละแถว · สายที่เงียบไปเฉยๆ ตัดด้วย socketTimeoutMS ใน database.js
 * ตัดเฉพาะช่องที่ไม่ใช้ (ไม่ใช่เลือกช่องที่ใช้) → เพิ่มช่องใหม่ใน models แล้วได้มาเองไม่ตกหล่น
 */

'use strict';

const NOT_NEEDED = { _id: 0, __v: 0, updatedAt: 0 };
const LANES = 16; // อ่านพร้อมกันกี่สาย รวมทุกคอลเลกชัน
const PIECE_BYTES = 256 * 1024;

let busy = 0;
const waiting = [];

async function inLane(read) {
    if (busy < LANES) busy += 1;
    else await new Promise(resolve => { waiting.push(resolve); });
    try {
        return await read();
    } finally {
        const next = waiting.shift(); // ส่งช่องต่อให้คนที่รออยู่
        if (next) next();
        else busy -= 1;
    }
}

async function readAll(Model, notNeeded = NOT_NEEDED) {
    const rows = await inLane(() => Model.collection.aggregate([
        { $sort: { _id: 1 } },
        { $project: { size: { $bsonSize: '$$ROOT' } } }
    ]).toArray());

    const pieces = [];
    let left = 0;
    rows.forEach(({ _id, size }) => {
        if (left <= 0) {
            pieces.push([]);
            left = PIECE_BYTES;
        }
        pieces[pieces.length - 1].push(_id);
        left -= size;
    });

    let failed = false;
    const parts = await Promise.all(pieces.map(ids => inLane(async () => {
        if (failed) return []; // รอบนี้เสียแล้ว ไม่อ่านก้อนที่เหลือ
        try {
            return await Model.collection
                .find({ _id: { $in: ids } }, { projection: notNeeded, sort: { _id: 1 }, batchSize: ids.length })
                .toArray();
        } catch (error) {
            failed = true;
            throw error;
        }
    })));
    return parts.flat();
}

module.exports = { readAll, NOT_NEEDED };

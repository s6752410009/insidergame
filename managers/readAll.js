/**
 * อ่านทั้งคอลเลกชันตอนเปิดเซิร์ฟเวอร์: ได้ครบทุกแถว หรือ error (ผู้เรียกลองใหม่ ห้ามใช้ของที่อ่านมาครึ่งเดียว)
 *
 * ข้อมูลดิบ (lean) ไม่สร้างเอกสาร mongoose ทีละแถว · สายที่เงียบไปเฉยๆ ตัดด้วย socketTimeoutMS ใน database.js
 * ตัดเฉพาะช่องที่ไม่ใช้ (ไม่ใช่เลือกช่องที่ใช้) → เพิ่มช่องใหม่ใน models แล้วได้มาเองไม่ตกหล่น
 */

'use strict';

const NOT_NEEDED = { _id: 0, __v: 0, updatedAt: 0 };

function readAll(Model, notNeeded = NOT_NEEDED) {
    return Model.find({}, notNeeded).lean();
}

module.exports = { readAll, NOT_NEEDED };

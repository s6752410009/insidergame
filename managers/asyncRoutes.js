'use strict';
/**
 * Express 4 ไม่รอ handler แบบ async: ทำไม่สำเร็จกลางทางแล้วไม่มีใครตอบ หน้าเว็บหมุนค้างจนหมดเวลา
 * ไฟล์นี้ส่ง error ของทุก route (รวม router ของเกมเล่นคนเดียว) ไปที่ตัวตอบ error ท้าย app.js
 * require ครั้งเดียวพอ · Express 5 ทำให้เองแล้ว อัปเกรดเมื่อไรลบไฟล์นี้ได้เลย
 */
const Layer = require('express/lib/router/layer');

// เหมือนของเดิมทุกบรรทัด เพิ่มแค่การรอผลของ handler
Layer.prototype.handle_request = function(req, res, next) {
    const handler = this.handle;
    if (handler.length > 3) return next(); // ตัวตอบ error
    try {
        const result = handler(req, res, next);
        if (result && typeof result.then === 'function') result.then(null, error => next(error || new Error('ทำไม่สำเร็จ')));
    } catch (error) {
        next(error);
    }
};

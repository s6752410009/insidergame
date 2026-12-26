'use strict';
/**
 * บันทึกกิจกรรมต้องไม่ทำให้ฐานข้อมูลเต็ม (เต็มแล้วเว็บบันทึกอะไรไม่ได้เลย)
 *
 * มีที่เหลือ = ไม่ลบอะไร · ใช้เกิน 70% = ลบรายการย่อยของวันที่เก่าที่สุดทีละวัน จนเหลือไม่ถึง 60%
 * รายการย่อย = เข้า/ออกห้อง ระหว่างเล่น แอดมิน ฯลฯ
 * ไม่ลบเด็ดขาด: 90 วันล่าสุด · แถวเริ่ม/จบเกม · ยอดรายวัน · แถวที่ยังไม่ได้นับเข้ายอด
 * วิธีลบหนึ่งวันโดยที่ตัวเลขทุกหน้าเท่าเดิม อยู่ที่ thinDay ใน activityArchive.js
 */
const { databaseSize, QUOTA_MB } = require('./healthWatch');
const { DAY, dayOf, startOfDay } = require('./activityPlays');

const START_AT = 0.7;
const STOP_BELOW = 0.6;
const KEEP_DAYS = 90;
const MB = 1024 * 1024;
const CHECK_EVERY = Number(process.env.ACTIVITY_TRIM_CHECK_MS) || 10 * 60000;

const breathe = () => new Promise(resolve => setTimeout(resolve, 100)); // เครื่องเล็ก มีคนเล่นอยู่
const nextDay = day => dayOf(startOfDay(day) + DAY);

/** onResult(error|null) = ผลของรอบล่าสุด */
function createActivityTrim({ archive, size = databaseSize, quotaMb = QUOTA_MB, now = () => Date.now(), pause = breathe, onResult = () => {} }) {
    let running = null, timer = null;
    const used = async () => await size() / MB / quotaMb;

    async function work() {
        let day = archive.firstDayToThin();
        // ถามขนาดไม่ได้ = ไม่ลบอะไร และนับเป็นรอบที่ไม่สำเร็จ (healthWatch เตือนเมื่อเป็นนานเกิน 1 ชม.)
        if (!day || await used() < START_AT) return 0;
        const firstKept = dayOf(now() - KEEP_DAYS * DAY), startedAt = now();
        let removed = 0;
        for (; day < firstKept; day = nextDay(day)) {
            removed += await archive.thinDay(day, pause);
            if (await used() < STOP_BELOW) break;
        }
        if (removed) console.log(`[activity] พื้นที่ใกล้เต็ม: ลบรายการย่อยก่อน ${archive.completeFrom()} ไป ${removed} แถว ใน ${Math.round((now() - startedAt) / 1000)} วินาที`);
        return removed;
    }

    /** หนึ่งรอบ · คืนจำนวนแถวที่ลบ · ไม่ throw */
    function run() {
        if (!running) {
            running = work().then(removed => { onResult(null); return removed; }, error => {
                console.error('[activity] trim failed:', error.message);
                onResult(error);
                return 0;
            }).finally(() => { running = null; });
        }
        return running;
    }

    function start() {
        if (timer) return;
        timer = setInterval(run, CHECK_EVERY);
        timer.unref();
    }

    return { run, start };
}

module.exports = { createActivityTrim };

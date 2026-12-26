/**
 * นับจำนวนครั้งต่อช่วงเวลา ใช้กันการยิงรัว/เดารหัส
 * key เป็นอะไรก็ได้ที่อยากนับแยกกัน (คน แท็บ ที่อยู่ + เรื่องที่ทำ) · ครั้งแรกเริ่มจับเวลา ครบช่วงแล้วเริ่มนับใหม่
 */
const windows = new Map(); // key → { used, endsAt }

const current = (key, now) => {
    const slot = windows.get(key);
    return slot && now < slot.endsAt ? slot : null;
};

/** ใช้ไปแล้วกี่ครั้งในช่วงนี้ */
const used = (key, now = Date.now()) => current(key, now)?.used || 0;

/** นับเพิ่มหนึ่งครั้ง → ใช้ไปกี่ครั้งแล้วในช่วงนี้ */
function hit(key, windowMs, now = Date.now()) {
    const slot = current(key, now) || { used: 0, endsAt: now + windowMs };
    slot.used += 1;
    windows.set(key, slot);
    return slot.used;
}

/** นับครั้งนี้ด้วย แล้วยังไม่เกินโควตาใช่ไหม */
const allow = (key, max, windowMs, now) => hit(key, windowMs, now) <= max;

setInterval(() => {
    const now = Date.now();
    windows.forEach((slot, key) => { if (now >= slot.endsAt) windows.delete(key); });
}, 60 * 1000).unref();

module.exports = { allow, hit, used };

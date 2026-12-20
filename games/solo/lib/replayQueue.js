/**
 * คิวเล่นซ้ำบน server: เดินทีละช่วงสั้นๆ ไม่บล็อก event loop · หนึ่งคิวต่อหนึ่งเกม
 *
 * ตัวเล่นซ้ำ r มี r.run(n) → true เมื่อจบหรือถึง r.until
 * ผลที่ผู้เล่นรออยู่ไปก่อนเสมอ · ตรวจจุดเก็บ (check) เป็นงานเบื้องหลัง: ใช้ได้ทีละหนึ่งช่อง และไม่กินที่ในแถวของผล
 * solve/solveNow รัน generator ที่ yield อาร์กิวเมนต์ของ make() แล้วรับตัวเล่นซ้ำที่เดินจบแล้วกลับไป
 */
module.exports = function replayQueue({ make, busy, steps = 120, sliceMs = 8, maxActive = 2, maxWaiting = 24, maxChecks = 100 }) {
    let active = 0, checking = 0;
    const waiting = [], checks = [];
    function pump() {
        while (active < maxActive && waiting.length) { active++; waiting.shift()(); }
        if (active < maxActive && !checking && checks.length) { active++; checking++; checks.shift()(); }
    }
    async function acquire(check) {
        const line = check ? checks : waiting;
        if (active >= maxActive && line.length >= (check ? maxChecks : maxWaiting)) busy('ระบบกำลังตรวจผลหลายคน ลองใหม่อีกครั้ง', 503);
        await new Promise(resolve => { line.push(resolve); pump(); });
    }
    function release(check) { active--; if (check) checking--; pump(); }
    /** เดินตัวเล่นซ้ำจนจบ (หรือถึง r.until) แบบแบ่งช่วง */
    function drive(r) {
        return new Promise((resolve, reject) => {
            const slice = () => {
                try {
                    const until = Date.now() + sliceMs;
                    while (!r.run(steps)) if (Date.now() >= until) { setImmediate(slice); return; }
                    resolve(r);
                } catch (error) { reject(error); }
            };
            slice();
        });
    }
    async function solve(gen) {
        let step = gen.next();
        while (!step.done) {
            await acquire();
            let replay; try { replay = await drive(make(...step.value)); } finally { release(); }
            step = gen.next(replay);
        }
        return step.value;
    }
    /** เรียกตรง ไม่ผ่านคิว (เทสต์) */
    function solveNow(gen) {
        let step = gen.next();
        while (!step.done) { const r = make(...step.value); while (!r.run(5000)) { /* เดินต่อ */ } step = gen.next(r); }
        return step.value;
    }
    return { acquire, release, drive, solve, solveNow };
};

/**
 * คิวบันทึกลงฐานข้อมูล ใช้ร่วมกันทุกตัวที่เก็บเป็นแถว (ผู้เล่น แบน สถิติ กระเป๋าชิป เหรียญทอง กล่องข้อความ ห้อง)
 *
 * - จำแค่ว่าแถวไหนเปลี่ยน ถึงคิวค่อยหยิบค่าล่าสุดจากหน่วยความจำไปเขียนทั้งแถว (ไม่มีในหน่วยความจำแล้ว = ลบ)
 * - เขียนทีละชุด ไม่ซ้อนกัน → ค่าเก่าไม่มีทางลงทับค่าใหม่
 * - เขียนไม่ลง = อยู่ในคิวต่อ ลองใหม่เองจนกว่าจะลง · แถวเดียวที่มีปัญหาไม่กั้นแถวอื่น
 * ผู้เรียกจึงไม่ต้องรอ ไม่ต้องจัดการ error (ดู docs/start-stop-and-saving.md)
 */

'use strict';

const SOON_MS = 50; // รวมการแก้ที่มาติดๆ กันเป็นการเขียนครั้งเดียว
const RETRY_MS = 3000; // ฐานข้อมูลไม่ตอบ: ลองใหม่ แล้วค่อยๆ ห่างขึ้น
const RETRY_MAX_MS = 10000;
const ROW_RETRY_MAX_MS = 5 * 60000; // แถวที่ฐานข้อมูลไม่รับ
const WRITE_LIMIT_MS = Number(process.env.SAVE_LIMIT_MS) || 6000; // ไม่เสร็จในนี้ = ถือว่าไม่ลง (serverLease นับเวลาจากค่านี้)
const CHECK_AGAIN_MS = 60000;
const TOGETHER_MS = 5000; // แถวที่ใกล้ถึงเวลาแล้ว ไปพร้อมรอบนี้เลย
const LOG_EVERY_MS = 60000;
const BATCH = 200;
const RETRY_LATER_MS = 5000; // ตัวที่มีคิวของตัวเอง (แชทโลก บันทึกหลังบ้าน ฯลฯ): เขียนไม่ลงแล้วลองใหม่เมื่อไร

const clock = () => performance.now(); // ไม่กระโดดเมื่อเครื่องปรับเวลา
const listeners = new Set();
const queues = new Set();
let rehearsing = false;

/**
 * ซ้อมอ่านข้อมูลอยู่ (เซิร์ฟเวอร์อื่นเป็นตัวหลัก): ของในหน่วยความจำไม่ใช่ของจริง ไม่มีอะไรต้องบันทึก
 * ไม่งั้นแถวที่ซ่อมตอนอ่านจะค้างในคิว แล้วลงทับของที่ตัวเก่าเซฟทีหลัง ตอนที่เราเพิ่งรับช่วง
 */
function setRehearsing(on) {
    rehearsing = on;
}
const isRehearsing = () => rehearsing;

/** ตัวเก็บข้อมูลบอกผลการบันทึก: error = ยังไม่ลง · null = ลงแล้ว */
function reportSave(name, error) {
    listeners.forEach(listener => { try { listener(name, error || null); } catch (_) { /* คนฟังพังไม่เกี่ยวกับการบันทึก */ } });
}

/** ฟังผลการบันทึกของทุกตัว (เช่นการ์ดสุขภาพในหน้าแอดมิน): onSaveResult((name, error) => …) */
function onSaveResult(listener) {
    listeners.add(listener);
    return () => listeners.delete(listener);
}

/** true = เสร็จใน ms */
function within(promise, ms) {
    if (ms === Infinity) return promise.then(() => true);
    let timer;
    return Promise.race([
        promise.then(() => true),
        new Promise(resolve => { timer = setTimeout(resolve, Math.max(0, ms), false); })
    ]).finally(() => clearTimeout(timer));
}

/** กี่แถวในทุกคิวของเซิร์ฟเวอร์นี้ที่ค่าล่าสุดยังไม่ลง (ไม่นับแถวที่ฐานข้อมูลไม่รับ) · 0 = ปิดเครื่องได้ */
function unsavedRows() {
    let count = 0;
    queues.forEach(missing => { count += missing(); });
    return count;
}

// ทั้งชุดถูกปฏิเสธก่อนส่ง เพราะมีแถวที่แปลงไม่ได้หรือใหญ่เกิน (ต่างจากฐานข้อมูลไม่ตอบ)
const isRowProblem = error => /InvalidArgument|BSON|Cast|RangeError|TypeError|Validat/.test(error && error.name);

/** พื้นที่ฐานข้อมูลเต็ม (Atlas: 8000 กับข้อความเรื่อง quota · ดิสก์เต็ม: 14031): เพิ่มหรือแก้อะไรไม่ได้เลย แต่ยังตอบและยังอ่านได้ */
function isNoRoom(error) {
    return Boolean(error) && (error.code === 14031 || (error.code === 8000 && /quota/i.test(error.errmsg || error.message)));
}

/** ปัญหาเฉพาะบางแถว: ลำดับแถว → error · null = ไม่มี */
function rowErrors(outcome) {
    const failed = new Map();
    const checked = outcome && outcome.mongoose && outcome.mongoose.results;
    if (checked) {
        checked.forEach((error, index) => { if (error) failed.set(index, error); });
    } else {
        [].concat((outcome && outcome.writeErrors) || []).forEach(error => {
            const index = error.index !== undefined ? error.index : (error.err || {}).index;
            if (index !== undefined) failed.set(index, error);
        });
    }
    return failed.size ? failed : null;
}

/**
 * @param {Object} options
 *   name   ชื่อในบันทึกของเซิร์ฟเวอร์
 *   model  () => mongoose model
 *   row    (id) => ค่าทุกช่องของแถว · ช่องที่เป็น undefined = เอาออก · null = ไม่มีแถวนี้แล้ว ให้ลบ
 *   soon   หน่วงก่อนเขียน (มิลลิวินาที)
 *   key    ช่องที่บอกว่าเป็นแถวไหน
 *   about  (id) => ข้อความแทนแถวในบันทึก ตอนฐานข้อมูลไม่รับแถวนั้น (ไม่ใส่ = ไม่บอก เพราะรหัสผู้เล่นไม่ควรอยู่ในบันทึก)
 */
function createSaveQueue({ name, model, row, soon = SOON_MS, key = 'playerId', about = () => '' }) {
    const waiting = new Map(); // id → เวลาที่จะเขียน
    const unsaved = new Set(); // ค่าล่าสุดยังไม่ลงฐานข้อมูล
    const refused = new Map(); // id → { count, at, changed, told } แถวที่ฐานข้อมูลไม่รับ
    const unsure = new Set(); // ส่งไปแล้วไม่ได้คำตอบ ไม่รู้ว่าลงหรือไม่
    const watchers = new Set();
    let running = null; // รอบที่กำลังเขียน (มีได้ครั้งละหนึ่ง)
    let timer = null;
    let timerAt = 0;
    let outages = 0; // ฐานข้อมูลไม่ตอบติดกันกี่รอบ
    let notBefore = 0;
    let saidAt = -Infinity;

    function complain(message) {
        if (clock() - saidAt < LOG_EVERY_MS) return;
        saidAt = clock();
        console.error(`[save] ${name}: ${message}`);
    }

    function operation(id) {
        const filter = { [key]: id };
        const values = row(id);
        if (!values) return { deleteOne: { filter } };
        const $set = {};
        const $unset = {};
        const now = new Date();
        Object.entries(values).forEach(([field, value]) => {
            if (value === undefined) $unset[field] = 1;
            else $set[field] = value;
        });
        $set.updatedAt = now;
        delete $unset.createdAt;
        return {
            updateOne: {
                filter,
                update: {
                    $set,
                    ...(Object.keys($unset).length ? { $unset } : {}),
                    ...($set.createdAt ? {} : { $setOnInsert: { createdAt: now } })
                },
                upsert: true,
                timestamps: false // ตั้งเวลาเองข้างบน ไม่งั้น mongoose เปลี่ยนวันที่สร้างเป็นวันที่บันทึก
            }
        };
    }

    function stored(id) {
        refused.delete(id);
        if (waiting.has(id)) return; // เปลี่ยนอีกระหว่างเขียน
        unsaved.delete(id);
        // คำสั่งเก่าที่ค้างอยู่ในสายที่ขาดอาจไปถึงทีหลังแล้วทับค่านี้ → เขียนซ้ำอีกครั้งให้ค่าล่าสุดชนะ
        if (unsure.delete(id)) waiting.set(id, clock() + CHECK_AGAIN_MS);
    }

    function rowRefused(id, error) {
        const last = refused.get(id) || { count: 0, told: false };
        const count = last.count + 1;
        refused.set(id, { count, at: clock(), changed: false, told: last.told, reason: error.message || (error.err || {}).errmsg });
        if (!waiting.has(id)) waiting.set(id, clock() + Math.min(ROW_RETRY_MAX_MS, RETRY_MS * 2 ** count));
    }

    /** บอกครั้งเดียวต่อแถว จนกว่าแถวนั้นจะลงได้ */
    function tellRefused() {
        const news = Array.from(refused).filter(([, last]) => !last.told);
        if (!news.length) return;
        news.forEach(([, last]) => { last.told = true; });
        const some = news.slice(0, 5).map(([id, last]) => `${about(id)} ${last.reason}`.trim()).join(' · ');
        console.error(`[save] ${name}: ฐานข้อมูลไม่รับ ${news.length} แถว (แถวอื่นบันทึกตามปกติ จะลองใหม่เอง): ${some}${news.length > 5 ? ' …' : ''}`);
    }

    /** true = ฐานข้อมูลตอบ (บางแถวอาจไม่รับ) · false = ไม่ตอบ ทุกแถวกลับเข้าคิว */
    async function writeBatch(ids, endsAt) {
        const owners = [];
        const operations = [];
        ids.forEach(id => {
            if (!waiting.delete(id)) return;
            try {
                operations.push(operation(id));
                owners.push(id);
            } catch (error) {
                rowRefused(id, error);
            }
        });
        if (!operations.length) return true;
        const timeoutMS = Math.max(1, Math.round(Math.min(WRITE_LIMIT_MS, endsAt - clock())));
        let failed;
        try {
            failed = rowErrors(await model().bulkWrite(operations, { ordered: false, timeoutMS }));
        } catch (error) {
            // ฐานข้อมูลบอกเองว่าไม่รับแถวไหน (writeErrors) = แถวที่เหลือลงแล้ว · ไม่ได้บอก = ถือว่าไม่ลงเลย
            // แม้ mongoose จะแนบผลรายแถวมาด้วย: นั่นคือแถวที่แปลงไม่ได้ก่อนส่ง แถวอื่นไม่ได้แปลว่าลงแล้ว
            const refusals = [].concat(error.writeErrors || []), noRoom = refusals.find(isNoRoom);
            if (noRoom) error = noRoom; // ไม่ใช่ความผิดของแถว: เต็มแล้วแถวไหนก็ไม่ลง
            failed = refusals.length && !noRoom ? rowErrors(error) : null;
            if (!failed && isRowProblem(error) && owners.length === 1) failed = new Map([[0, error]]);
            if (!failed) {
                owners.forEach(id => { if (!waiting.has(id)) waiting.set(id, 0); });
                if (isRowProblem(error)) {
                    // แบ่งครึ่งไปเรื่อยๆ จนเหลือแค่แถวที่มีปัญหา แถวที่เหลือลงครบ
                    const half = Math.ceil(owners.length / 2);
                    if (!(await writeBatch(owners.slice(0, half), endsAt))) return false;
                    return writeBatch(owners.slice(half), endsAt);
                }
                owners.forEach(id => unsure.add(id));
                outages += 1;
                notBefore = clock() + Math.min(RETRY_MAX_MS, RETRY_MS * 2 ** (outages - 1));
                complain(`บันทึกไม่ลง ${unsaved.size} แถว (จะลองใหม่เอง): ${error.errmsg || error.message}`);
                reportSave(name, error);
                return false;
            }
        }
        owners.forEach((id, index) => { if (failed && failed.has(index)) rowRefused(id, failed.get(index)); else stored(id); });
        settle();
        return true;
    }

    /** หนึ่งรอบ: แถวที่ถึงเวลา หรือทุกแถวที่ค้าง (all) */
    async function round(all, endsAt) {
        const until = all ? Infinity : clock() + TOGETHER_MS;
        const ids = Array.from(waiting).filter(([, at]) => at <= until).map(([id]) => id);
        if (!ids.length) return;
        for (let i = 0; i < ids.length; i += BATCH) {
            if (clock() >= endsAt) return;
            if (!(await writeBatch(ids.slice(i, i + BATCH), endsAt))) return;
        }
        if (outages) {
            console.log(`[save] ${name}: กลับมาบันทึกได้แล้ว`);
            saidAt = -Infinity;
        }
        outages = 0;
        notBefore = 0;
        tellRefused();
        if (!refused.size) reportSave(name, null);
        else reportSave(name, new Error(`ฐานข้อมูลไม่รับ ${refused.size} แถว`));
    }

    function start(all, endsAt) {
        clearTimeout(timer);
        timer = null;
        const job = round(all, endsAt)
            .catch(error => console.error(`[save] ${name}:`, error))
            .finally(() => {
                if (running === job) running = null;
                next();
            });
        running = job;
        return job;
    }

    function arm(at) {
        const due = Math.max(at, notBefore);
        if (running || (timer && timerAt <= due)) return; // กำลังเขียนอยู่: จบรอบแล้วตั้งเวลาเอง
        clearTimeout(timer);
        timerAt = due;
        timer = setTimeout(start, Math.max(0, due - clock()), false, Infinity);
    }

    function next() {
        let at = Infinity;
        waiting.forEach(due => { if (due < at) at = due; });
        if (at !== Infinity) arm(at);
    }

    function settle() {
        watchers.forEach(watcher => { if (!unsaved.has(watcher.id)) watcher.done(true); });
    }

    queues.add(() => Array.from(unsaved).filter(id => !refused.has(id)).length);

    return {
        /** แถวนี้เปลี่ยนแล้ว (หรือถูกลบ) · delay = รอได้นานแค่ไหนก่อนเขียน */
        mark(id, delay = soon) {
            if (rehearsing) return;
            unsaved.add(id);
            let at = clock() + delay;
            const last = refused.get(id);
            if (last) {
                // ค่าใหม่ ลองใหม่ได้เลย แต่ไม่ถี่ (ห้องที่ใหญ่เกินอาจเปลี่ยนทุกวินาที)
                last.count = 0;
                last.changed = true;
                at = Math.max(at, last.at + RETRY_MS);
            }
            if (!(waiting.get(id) <= at)) waiting.set(id, at);
            arm(at);
        },

        /** เขียนทุกแถวที่ค้างเดี๋ยวนี้ · true = ลงครบทุกแถวที่ฐานข้อมูลรับ · false = ยังเหลือ (อยู่ในคิวต่อ) · ไม่ throw */
        async flush(ms = Infinity) {
            const endsAt = clock() + ms;
            let tried = false;
            while (running || (unsaved.size && !tried)) {
                if (!running) {
                    tried = true;
                    start(true, endsAt);
                }
                if (!(await within(running, endsAt - clock()))) return false;
            }
            return Array.from(unsaved).every(id => refused.has(id) && !refused.get(id).changed);
        },

        /** รอจนค่าล่าสุดของแถวนี้ลงฐานข้อมูล · false = ยังไม่ลงใน ms (ยังอยู่ในคิว) */
        saved(id, ms) {
            if (!unsaved.has(id)) return Promise.resolve(true);
            if (!running) start(false, clock() + ms); // มีคนรออยู่ ไม่ต้องรอถึงรอบลองใหม่
            return new Promise(resolve => {
                const watcher = { id, done(result) { clearTimeout(limit); watchers.delete(watcher); resolve(result); } };
                const limit = setTimeout(watcher.done, ms, false);
                watchers.add(watcher);
            });
        },

        /** กี่แถวที่ค่าล่าสุดยังไม่ลงฐานข้อมูล */
        unsaved: () => unsaved.size,

        /** โหลดใหม่จากฐานข้อมูลแล้ว ของที่ค้างอยู่ไม่ใช่ของจริงอีกต่อไป */
        reset() {
            clearTimeout(timer);
            timer = null;
            [waiting, unsaved, refused, unsure].forEach(store => store.clear());
            settle();
        }
    };
}

module.exports = { createSaveQueue, isNoRoom, setRehearsing, isRehearsing, unsavedRows, reportSave, onSaveResult, within, RETRY_LATER_MS, WRITE_LIMIT_MS };

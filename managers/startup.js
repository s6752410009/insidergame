/**
 * เปิดเว็บเมื่อข้อมูลครบแล้วเท่านั้น
 *
 * ช่วงของเซิร์ฟเวอร์: loading (กำลังอ่านข้อมูล) → active (เปิดให้เล่น) → stopping (กำลังเซฟก่อนปิด)
 * ก่อน active: /ping ตอบ 503 → ระบบ deploy ไม่ปิดตัวเก่า และไม่มีใครเข้ามาเจอเว็บที่ข้อมูลยังไม่ครบ
 *
 * อ่านไม่สำเร็จ = ลองใหม่ (untilDone) ไม่ใช่เปิดด้วยของว่าง — เคยเปิดทั้งที่ผู้เล่น/ชิปโหลดไม่ขึ้น
 */

'use strict';

const FIRST_PAUSE_MS = 500;
const MAX_PAUSE_MS = 10000;
const FEW_TRIES = 3;
const FEW_TRIES_MS = 8000;
const LATER_MS = Number(process.env.STARTUP_LATER_RETRY_MS) || 30000;
const RELOAD_SECONDS = 3;

let phase = 'loading';
let holdRequests = false;
const waiting = new Set();

function setPhase(next) {
    phase = next;
    if (next === 'active') Array.from(waiting).forEach(done => done(true));
}

const getPhase = () => phase;
const isActive = () => phase === 'active';

/** โหมดพัฒนา (INSIDER_DEV_FAST): เปิดพอร์ตทันที แล้วให้หน้าเว็บรอจนโหลดเสร็จแทนการตอบ 503 */
function holdUntilLoaded() {
    holdRequests = true;
}

/** true = เปิดให้เล่นแล้ว · false = รอเกิน ms */
function whenActive(ms = Infinity) {
    if (isActive()) return Promise.resolve(true);
    return new Promise(resolve => {
        let timer = null;
        const done = result => {
            clearTimeout(timer);
            waiting.delete(done);
            resolve(result);
        };
        if (ms !== Infinity) timer = setTimeout(done, ms, false);
        waiting.add(done);
    });
}

// หน้าเดียวกับจอ "กำลังเข้าเกม" ของเว็บ · รีโหลดเองจนกว่าเว็บจะเปิด
const updatingPage = target => `<!DOCTYPE html>
<html lang="th" style="background:#1a1a2e">
<head><meta charset="utf-8"><title>กำลังอัปเดตเกม</title><meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex"><meta http-equiv="refresh" content="${RELOAD_SECONDS}${target ? `;url=${target}` : ''}">
<style>
    body{margin:0;min-height:100vh;display:flex;align-items:center;justify-content:center;
         background:linear-gradient(160deg,#1a1a2e,#16213e);color:#cbd5e1;
         font-family:system-ui,sans-serif;font-size:15px}
    .dot{display:inline-block;width:8px;height:8px;border-radius:50%;background:#8e7cff;
         margin-left:8px;animation:b 1s infinite alternate}
    @keyframes b{to{opacity:.25;transform:translateY(-3px)}}
</style></head>
<body><p role="status">กำลังอัปเดตเกม… แป๊บเดียว<span class="dot"></span></p></body></html>`;

function refuse(req, res) {
    res.status(503).set('Retry-After', String(RELOAD_SECONDS)).set('Cache-Control', 'no-store');
    if (String(req.headers.accept || '').includes('text/html')) {
        // ส่งฟอร์มมา (POST) → รีโหลดที่เดิมไม่ได้ พาไปหน้าแรก
        res.type('html').send(updatingPage(req.method === 'GET' || req.method === 'HEAD' ? '' : '/'));
        return;
    }
    res.json({ success: false, error: 'กำลังอัปเดตเกม ลองใหม่อีกสักครู่', retry: true });
}

/** ด่านแรกสุดของทุกคำขอ: ยังไม่พร้อม/กำลังปิด = ไม่เสิร์ฟอะไรเลย */
function frontGate(req, res, next) {
    if (isActive() || (phase === 'loading' && holdRequests)) return next();
    if (req.path === '/ping') {
        return res.status(503).json({
            status: phase === 'stopping' ? 'stopping' : 'starting',
            timestamp: new Date().toISOString(),
            uptime: process.uptime()
        });
    }
    return refuse(req, res);
}

/** ด่านก่อนหน้าที่ต้องใช้ข้อมูลผู้เล่น */
function pageGate(req, res, next) {
    if (isActive()) return next();
    return whenActive().then(() => next());
}

const pause = ms => new Promise(resolve => setTimeout(resolve, ms));

/** ทำซ้ำจนสำเร็จ พักสั้นๆ แล้วค่อยๆ นานขึ้น */
async function untilDone(name, task) {
    for (let round = 0; ; round += 1) {
        try {
            return await task();
        } catch (error) {
            const wait = Math.min(MAX_PAUSE_MS, FIRST_PAUSE_MS * 2 ** round);
            console.error(`[startup] ${name}: ${error.message} — ลองใหม่ใน ${wait / 1000} วินาที`);
            await pause(wait);
        }
    }
}

/** ส่วนที่ไม่มีก็เปิดเว็บได้: ลองไม่กี่ครั้ง แล้วปล่อยให้เว็บเปิดก่อน ค่อยกลับมาอ่านใหม่ */
async function fewTries(name, task) {
    const giveUpAt = performance.now() + FEW_TRIES_MS;
    for (let round = 1; ; round += 1) {
        try {
            await task();
            return true;
        } catch (error) {
            console.error(`[startup] ${name}: ${error.message}`);
        }
        if (round >= FEW_TRIES || performance.now() > giveUpAt) break;
        await pause(300 * round);
    }
    console.error(`[startup] ${name}: เปิดเว็บก่อน แล้วลองอ่านใหม่ทุก ${LATER_MS / 1000} วินาที`);
    tryLater(name, task);
    return false;
}

function tryLater(name, task) {
    setTimeout(() => {
        Promise.resolve().then(task).then(
            () => console.log(`[startup] ${name}: กลับมาแล้ว`),
            error => {
                console.error(`[startup] ${name}: ${error.message}`);
                tryLater(name, task);
            }
        );
    }, LATER_MS).unref();
}

module.exports = {
    setPhase,
    getPhase,
    isActive,
    whenActive,
    holdUntilLoaded,
    frontGate,
    pageGate,
    untilDone,
    fewTries
};

/**
 * ตรวจหน้าจบแบบโพเดียม (public/js/endGame.js) ในเทสต์เบราว์เซอร์:
 * ขึ้นจอ · ไม่ล้นจอที่ 390×844 และ 360×740 · ปุ่มเล่นอีก/กลับห้องอยู่ในจอ ≥44px ไม่โดนทับ
 * ภาพเก็บที่ ENDGAME_SHOTS (ค่าเริ่ม .superpowers/sdd/audit-fixes/screens/5 ของ checkout หลัก)
 */
const fs = require('fs');
const path = require('path');

const SHOTS = process.env.ENDGAME_SHOTS || path.resolve(__dirname, '..', '..', '..', '.superpowers', 'sdd', 'audit-fixes', 'screens', '5');
const SIZES = [{ width: 390, height: 844 }, { width: 360, height: 740 }];

async function checkPodium(page, label, { host = null, sizes = SIZES, shots = true } = {}) {
    await page.waitForSelector('#egEnd:not([hidden])', { state: 'visible', timeout: 15000 });
    const original = page.viewportSize();
    const problems = [];
    for (const size of sizes) {
        await page.setViewportSize(size);
        await new Promise(r => setTimeout(r, 250));
        const r = await page.evaluate(() => {
            const el = document.getElementById('egEnd');
            const out = { bad: [], again: 0, back: 0, backText: '' };
            if (!el || el.offsetParent === null && getComputedStyle(el).position !== 'fixed') { out.bad.push('ไม่มี #egEnd'); return out; }
            const panel = el.firstElementChild || el;
            if (el.scrollHeight - el.clientHeight > 1) out.bad.push('หน้าจบล้นจอ ' + (el.scrollHeight - el.clientHeight) + 'px');
            if (panel !== el && panel.scrollHeight - panel.clientHeight > 1 && getComputedStyle(panel).overflowY !== 'visible') out.bad.push('กล่องหน้าจบต้องเลื่อน ' + (panel.scrollHeight - panel.clientHeight) + 'px');
            el.querySelectorAll('[data-eg], [data-eg-close]').forEach(b => {
                const kind = b.getAttribute('data-eg') || 'close';
                if (kind === 'again') out.again++;
                if (kind === 'back') { out.back++; out.backText = b.textContent; }
                const rc = b.getBoundingClientRect();
                if (rc.top < 0 || rc.bottom > window.innerHeight + 0.5 || rc.left < 0 || rc.right > window.innerWidth + 0.5) out.bad.push(kind + ' หลุดจอ');
                if (rc.height < 43.5) out.bad.push(kind + ' เตี้ยกว่า 44px');
                const hit = document.elementFromPoint(rc.left + rc.width / 2, rc.top + rc.height / 2);
                if (!hit || !(hit === b || b.contains(hit))) out.bad.push(kind + ' โดนทับ');
            });
            return out;
        });
        if (r.back !== 1) r.bad.push('ต้องมีปุ่มกลับห้อง 1 ปุ่ม (' + r.back + ')');
        if (host === true && r.again !== 1) r.bad.push('หัวห้องต้องเห็นปุ่มเล่นอีก');
        if (host === false && r.again !== 0) r.bad.push('คนอื่นต้องไม่เห็นปุ่มเล่นอีก');
        // หัวห้อง = พาทั้งโต๊ะกลับ ต้องเขียนให้ต่างจากคนอื่น
        if (host === true && !/พาทุกคน/.test(r.backText)) r.bad.push('ปุ่มหัวห้องต้องเขียนว่าพาทุกคนกลับห้อง: ' + r.backText);
        if (host === false && /พาทุกคน/.test(r.backText)) r.bad.push('คนอื่นต้องเห็นแค่กลับห้อง: ' + r.backText);
        r.bad.forEach(b => problems.push(`${label} ${size.width}×${size.height}: ${b}`));
        if (shots) {
            fs.mkdirSync(SHOTS, { recursive: true });
            await page.screenshot({ path: path.join(SHOTS, `${label}-${size.width}.png`) });
        }
    }
    if (original) await page.setViewportSize(original);
    if (problems.length) throw new Error('หน้าจบ: ' + problems.join(' | '));
    return true;
}

/** หัวห้องแตะ "พาทุกคนกลับห้อง" ครั้งเดียว = ขอยืนยัน ไม่พาใครกลับ · ครบ 3 วิ ปุ่มกลับเป็นเหมือนเดิม */
async function checkHostBackConfirm(page, label) {
    const sel = '#egEnd [data-eg="back"]';
    const url = page.url();
    await page.click(sel);
    await page.waitForSelector(sel + '[data-eg-armed]', { timeout: 5000 });
    const armed = await page.textContent(sel);
    if (!/แตะอีกครั้ง/.test(armed)) throw new Error(label + ': แตะครั้งแรกต้องขึ้น "แตะอีกครั้ง" ได้ ' + armed);
    const fs2 = require('fs');
    fs2.mkdirSync(SHOTS, { recursive: true });
    await page.screenshot({ path: path.join(SHOTS, label + '-confirm.png') });
    await new Promise(r => setTimeout(r, 3400));
    if (page.url() !== url) throw new Error(label + ': ยังไม่ยืนยันแต่ถูกพาออกจากหน้าเกม');
    if (await page.$(sel + '[data-eg-armed]')) throw new Error(label + ': เกิน 3 วิ ปุ่มต้องกลับเป็นปกติ');
    return true;
}

/** ปิดหน้าจบ (ปุ่มดูรายละเอียด) เพื่อดูกระดานต่อ */
async function dismissPodium(page) {
    const btn = await page.$('#egEnd [data-eg-close]');
    if (btn) await btn.click();
    await page.waitForSelector('#egEnd', { state: 'hidden', timeout: 5000 }).catch(() => {});
}

module.exports = { checkPodium, dismissPodium, checkHostBackConfirm, SHOTS };

'use strict';
// ตัวช่วยร่วมของ smoke: เปิดแผ่นประวัติ 🕘 → ต้องมีแถวภาพ · ไม่มีประโยคยาว · หน้าไม่เลื่อน · ปิดด้วย Escape
// ใช้: await checkHistorySheet(page, { button:'#xHistBtn', minRows:1, forbid:[/คำที่ห้ามโผล่/], forbidSel:['[data-kind="spy"]'], require:[/…/], shot:'/path/x.png', assert })
module.exports = async function checkHistorySheet(page, opts) {
    const assert = opts.assert;
    const label = opts.label || opts.button;
    assert(await page.isVisible(opts.button), `${label}: ปุ่มประวัติต้องเห็นบนหน้าจอ`);
    await page.click(opts.button);
    await page.waitForSelector('.hs:not([hidden]) .hs-card', { timeout: 4000 });
    await page.waitForTimeout(350);
    const info = await page.evaluate(forbidSel => {
        const sheet = document.querySelector('.hs:not([hidden])');
        const rows = [...sheet.querySelectorAll('.hs-row')];
        const longText = rows.map(r => r.innerText.trim()).filter(t => t.length > 60 || t.split('\n').some(line => line.trim().length > 40)); // ชื่อ + คำบนการ์ด + ป้าย คนละช่อง ไม่ใช่ประโยค
        // ไอคอนล้วนไม่สื่อ: ทุกแถวต้องมีชื่อ/ป้าย/ตัวเลขอย่างน้อยหนึ่งอย่าง
        const bare = rows.filter(r => !/[\p{L}\p{N}]/u.test(r.innerText)).map(r => r.outerHTML.slice(0, 160));
        return {
            rows: rows.length,
            text: sheet.innerText,
            longText,
            bare,
            pageScroll: document.scrollingElement.scrollHeight - window.innerHeight,
            cardBottom: Math.round(sheet.querySelector('.hs-card').getBoundingClientRect().bottom),
            cardRight: Math.round(sheet.querySelector('.hs-card').getBoundingClientRect().right),
            vw: window.innerWidth,
            rowOverflow: rows.filter(r => r.getBoundingClientRect().right > sheet.querySelector('.hs-card').getBoundingClientRect().right + 1 || r.scrollWidth > r.clientWidth + 1).length,
            vh: window.innerHeight,
            forbidHits: forbidSel.filter(sel => sheet.querySelector(sel))
        };
    }, opts.forbidSel || []);
    assert(info.rows >= (opts.minRows == null ? 1 : opts.minRows), `${label}: แถวประวัติ ${info.rows} < ${opts.minRows}`);
    assert(!info.longText.length, `${label}: แถวมีประโยคยาว → ${info.longText[0]}`);
    assert(!info.bare.length, `${label}: แถวมีแต่ไอคอน ไม่มีชื่อ/ป้าย → ${info.bare[0]}`);
    (opts.forbid || []).forEach(re => assert(!re.test(info.text), `${label}: แผ่นประวัติเผยข้อมูลที่ยังห้ามเห็น ${re}`));
    assert(!info.forbidHits.length, `${label}: แผ่นประวัติมีแถวลับที่ยังห้ามเห็น ${info.forbidHits.join(', ')}`);
    (opts.require || []).forEach(re => assert(re.test(info.text), `${label}: แผ่นประวัติไม่มี ${re}`));
    assert(info.pageScroll <= 1, `${label}: หน้าเลื่อนได้ ${info.pageScroll}px ตอนเปิดแผ่น`);
    assert(info.cardBottom <= info.vh + 1, `${label}: แผ่นล้นจอ`);
    assert(info.cardRight <= info.vw + 1, `${label}: แผ่นล้นจอด้านข้าง (${info.cardRight} > ${info.vw})`);
    assert(!info.rowOverflow, `${label}: ${info.rowOverflow} แถวล้นขอบแผ่น`);
    if (opts.shot) await page.screenshot({ path: opts.shot });
    await page.keyboard.press('Escape');
    await page.waitForTimeout(150);
    assert(!(await page.isVisible('.hs-card')), `${label}: Escape ต้องปิดแผ่น`);
    return info;
};

// จอเดียวจบ: หน้าไม่เลื่อน (ตั้ง/นอน) · ปุ่มทุกปุ่มในแถบบนที่มองเห็น ≥44px และอยู่ในจอไม่ล้นขวา
// ใช้: await checkHistorySheet.checkFit(page, { bar: '.sf-top-meta', label: 'spyfall/360', assert })
module.exports.checkFit = async function checkFit(page, opts) {
    const assert = opts.assert;
    const label = opts.label || opts.bar;
    const info = await page.evaluate(sel => {
        const vw = window.innerWidth;
        const bar = sel ? document.querySelector(sel) : null;
        const targets = bar ? [...bar.querySelectorAll('button, a[href], [role="button"]')].filter(el => {
            const cs = getComputedStyle(el);
            const r = el.getBoundingClientRect();
            return cs.display !== 'none' && cs.visibility !== 'hidden' && r.width > 0 && r.height > 0;
        }).map(el => {
            const r = el.getBoundingClientRect();
            return { id: el.id || el.className, w: Math.round(r.width), h: Math.round(r.height), left: Math.round(r.left), right: Math.round(r.right) };
        }) : [];
        return {
            vw,
            pageScroll: document.scrollingElement.scrollHeight - window.innerHeight,
            pageScrollX: document.scrollingElement.scrollWidth - vw,
            targets
        };
    }, opts.bar || null);
    assert(info.pageScroll <= 1, `${label}: หน้าเลื่อนขึ้นลงได้ ${info.pageScroll}px`);
    assert(info.pageScrollX <= 1, `${label}: หน้าล้นด้านข้าง ${info.pageScrollX}px`);
    if (opts.bar) {
        assert(info.targets.length > 0, `${label}: ไม่เจอปุ่มในแถบบน ${opts.bar}`);
        info.targets.forEach(t => {
            assert(t.w >= 44 && t.h >= 44, `${label}: ปุ่ม ${t.id} เล็กกว่า 44px (${t.w}×${t.h})`);
            assert(t.left >= -1 && t.right <= info.vw + 1, `${label}: ปุ่ม ${t.id} ล้นจอ (${t.left}–${t.right} / ${info.vw})`);
        });
    }
    return info;
};

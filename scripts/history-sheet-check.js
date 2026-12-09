'use strict';
// ตัวช่วยร่วมของ smoke: เปิดแผ่นประวัติ 🕘 → ต้องมีแถวภาพ · ไม่มีประโยคยาว · หน้าไม่เลื่อน · ปิดด้วย Escape
// ใช้: await checkHistorySheet(page, { button:'#xHistBtn', minRows:1, forbid:[/คำที่ห้ามโผล่/], shot:'/path/x.png', assert })
module.exports = async function checkHistorySheet(page, opts) {
    const assert = opts.assert;
    const label = opts.label || opts.button;
    assert(await page.isVisible(opts.button), `${label}: ปุ่มประวัติต้องเห็นบนหน้าจอ`);
    await page.click(opts.button);
    await page.waitForSelector('.hs:not([hidden]) .hs-card', { timeout: 4000 });
    await page.waitForTimeout(350);
    const info = await page.evaluate(() => {
        const sheet = document.querySelector('.hs:not([hidden])');
        const rows = [...sheet.querySelectorAll('.hs-row')];
        const longText = rows.map(r => r.innerText.trim()).filter(t => t.length > 40);
        return {
            rows: rows.length,
            text: sheet.innerText,
            longText,
            pageScroll: document.scrollingElement.scrollHeight - window.innerHeight,
            cardBottom: Math.round(sheet.querySelector('.hs-card').getBoundingClientRect().bottom),
            vh: window.innerHeight
        };
    });
    assert(info.rows >= (opts.minRows == null ? 1 : opts.minRows), `${label}: แถวประวัติ ${info.rows} < ${opts.minRows}`);
    assert(!info.longText.length, `${label}: แถวมีประโยคยาว → ${info.longText[0]}`);
    (opts.forbid || []).forEach(re => assert(!re.test(info.text), `${label}: แผ่นประวัติเผยข้อมูลที่ยังห้ามเห็น ${re}`));
    (opts.require || []).forEach(re => assert(re.test(info.text), `${label}: แผ่นประวัติไม่มี ${re}`));
    assert(info.pageScroll <= 1, `${label}: หน้าเลื่อนได้ ${info.pageScroll}px ตอนเปิดแผ่น`);
    assert(info.cardBottom <= info.vh + 1, `${label}: แผ่นล้นจอ`);
    if (opts.shot) await page.screenshot({ path: opts.shot });
    await page.keyboard.press('Escape');
    await page.waitForTimeout(150);
    assert(!(await page.isVisible('.hs-card')), `${label}: Escape ต้องปิดแผ่น`);
    return info;
};

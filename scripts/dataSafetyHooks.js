/**
 * โหลดด้วย `node -r` ในเซิร์ฟเวอร์ชั่วคราวของ smoke-data-* เท่านั้น (ไม่มีโค้ดเทสใน app)
 * เทสส่งโค้ดสั้นๆ มาทาง IPC แล้วรันกับ managers ตัวจริงในโปรเซสนี้ (ดู dataSafetyKit.js)
 */
const path = require('path');
const root = path.join(__dirname, '..');
const use = file => require(path.join(root, file));

process.on('message', async ({ id, source, args }) => {
    try {
        const run = eval(`(${source})`);
        const value = await run(use, ...args);
        process.send({ id, value: value === undefined ? null : value });
    } catch (error) {
        process.send({ id, error: error.message });
    }
});
// ช่อง IPC ต้องไม่ค้ำโปรเซสไว้ (ตอนปิดต้องปิดได้เหมือนของจริง)
process.channel?.unref?.();

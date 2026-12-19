/**
 * โหลดด้วย `node -r` ในเซิร์ฟเวอร์ชั่วคราวของ smoke-market-api เท่านั้น (ไม่มีโค้ดเทสใน app)
 * <GAME_DATA_DIR>/test-db-down    มีไฟล์นี้ = เขียนข้อมูลผู้เล่นไม่ได้เหมือนฐานข้อมูลล่ม
 * <GAME_DATA_DIR>/test-clock      ตัวเลข ms ที่บวกเข้านาฬิกาของเซิร์ฟเวอร์
 */
const fs = require('fs');
const path = require('path');
const at = name => path.join(process.env.GAME_DATA_DIR, name);

const RealDate = Date;
const shift = () => { try { return Number(fs.readFileSync(at('test-clock'), 'utf8')) || 0; } catch (e) { return 0; } };
global.Date = class extends RealDate {
    constructor(...args) { if (args.length) super(...args); else super(RealDate.now() + shift()); }
    static now() { return RealDate.now() + shift(); }
};

const players = require('../managers/playerManager');
['updateLastSeen', 'createOrGetPlayer'].forEach(name => {
    const real = players[name];
    players[name] = async (...args) => { if (fs.existsSync(at('test-db-down'))) throw new Error('MongoServerSelectionError: connect ECONNREFUSED 10.0.0.1:27017'); return real(...args); };
});

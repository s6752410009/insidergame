/**
 * สี่แยกวุ่นวาย — ตารางค่าคงที่ (ไม่มีตรรกะ ไม่มี DOM) ใช้ร่วมกันทั้ง browser และ server
 *
 * หน่วย: ระยะ = หน่วยแผนที่ (แผนที่กว้าง 360 สูง 520 ≈ พิกเซลบนมือถือแนวตั้ง), เวลา = วินาที, ความเร็ว = หน่วย/วินาที
 */
(function (root, factory) {
    const api = factory();
    if (typeof module === 'object' && module.exports) module.exports = api;
    else root.TrafficDefs = api;
})(typeof self !== 'undefined' ? self : this, function () {
    'use strict';

    const WORLD = { w: 360, h: 520 };
    const TICK_RATE = 30;

    /**
     * ประเภทรถ
     * len/wid ขนาด · vmax ความเร็ว · acc เร่ง · brk เบรก · pat ความอดทน (วินาทีที่หยุดนิ่งได้) · pts คะแนน · delay หน่วงออกตัว (วิ)
     * two = สองล้อ มุดแถวไปหน้าสุด · weave = มุดได้แม้ไม่ใช่สองล้อ · runsRed = ไม่สนไฟแดง · reckless = ไม่มองรถขวางก่อนออกตัว
     */
    const VEHICLES = {
        car: { id: 'car', title: 'รถเก๋ง', len: 17, wid: 9, vmax: 62, acc: 46, brk: 62, pat: 30, pts: 10, delay: 0.2 },
        moto: { id: 'moto', title: 'มอเตอร์ไซค์', len: 9, wid: 5, vmax: 70, acc: 80, brk: 80, pat: 26, pts: 8, delay: 0.05, two: true },
        tuktuk: { id: 'tuktuk', title: 'ตุ๊กตุ๊ก', len: 13, wid: 8, vmax: 52, acc: 48, brk: 62, pat: 30, pts: 14, delay: 0.15, kerb: 'side', kerbSec: 2.2 },
        songthaew: { id: 'songthaew', title: 'สองแถว', len: 20, wid: 9, vmax: 52, acc: 36, brk: 55, pat: 34, pts: 18, delay: 0.25, kerb: 'block', kerbSec: 2.6 },
        bus: { id: 'bus', title: 'รถเมล์', len: 36, wid: 11, vmax: 48, acc: 26, brk: 44, pat: 50, pts: 50, delay: 0.35 },
        truck: { id: 'truck', title: 'รถบรรทุก', len: 32, wid: 11, vmax: 48, acc: 16, brk: 27, pat: 42, pts: 25, delay: 0.55 },
        ambulance: { id: 'ambulance', title: 'รถพยาบาล', len: 20, wid: 10, vmax: 76, acc: 58, brk: 66, pat: 999, pts: 80, delay: 0, siren: true, dueSec: 22, special: true },
        robber: { id: 'robber', title: 'รถโจร', len: 17, wid: 9, vmax: 84, acc: 80, brk: 80, pat: 999, pts: 30, delay: 0, weave: true, runsRed: true, reckless: true, special: true },
        police: { id: 'police', title: 'รถตำรวจ', len: 17, wid: 9, vmax: 84, acc: 80, brk: 80, pat: 999, pts: 50, delay: 0, runsRed: true, reckless: true, siren: true, special: true },
        delivery: { id: 'delivery', title: 'ไรเดอร์ส่งของ', len: 10, wid: 6, vmax: 76, acc: 84, brk: 80, pat: 12, pts: 20, delay: 0, two: true, reckless: true },
        icecream: { id: 'icecream', title: 'รถไอติม', len: 18, wid: 10, vmax: 30, acc: 24, brk: 50, pat: 45, pts: 30, delay: 0.3, aura: 80, special: true },
        parade: { id: 'parade', title: 'ขบวนแห่', len: 20, wid: 11, vmax: 36, acc: 30, brk: 52, pat: 999, pts: 25, delay: 0.05, special: true },
        learner: { id: 'learner', title: 'มือใหม่หัดขับ', len: 16, wid: 9, vmax: 42, acc: 26, brk: 48, pat: 45, pts: 16, delay: 1, hesitate: 1.6 }
    };
    const VEHICLE_IDS = Object.keys(VEHICLES);

    /**
     * ทางแยก/จุดควบคุม: half = ครึ่งหนึ่งของกล่องทางแยก · phases = จำนวนจังหวะไฟ
     * look = คนขับมองเห็นรถขวางก่อนออกตัว · clear = ไม่จอดทับถ้าทางข้างหน้าเต็ม
     */
    const NODES = {
        x: { id: 'x', title: 'สี่แยก / สามแยก', half: 20, phases: 2, look: true },
        t3: { id: 't3', title: 'แยกเลี้ยวขวารอไฟ (3 จังหวะ)', half: 24, phases: 3, look: true },
        r: { id: 'r', title: 'วงเวียน', half: 36, phases: 0 },
        g: { id: 'g', title: 'ไฟปล่อยรถ', half: 5, phases: 2 },
        p: { id: 'p', title: 'ทางม้าลาย', half: 11, phases: 2, clear: true },
        l: { id: 'l', title: 'ทางรถไฟ', half: 13, phases: 2, clear: true },
        b: { id: 'b', title: 'สะพานเปิดให้เรือ', half: 24, phases: 2, clear: true },
        o: { id: 'o', title: 'สะพานเลนเดียว', half: 38, phases: 2, clear: true },
        c: { id: 'c', title: 'โค้ง', half: 16, phases: 0 }
    };

    /** เหตุการณ์ — ทุกอย่างขึ้นไอคอนเตือนล่วงหน้าอย่างน้อย lead วินาที (ขั้นต่ำ 3) */
    const EVENTS = {
        rain: { id: 'rain', title: 'ฝนตก', icon: 'rain', lead: 4, dur: 22, desc: 'เบรกยาวขึ้นเกือบสองเท่า' },
        night: { id: 'night', title: 'กลางคืน', icon: 'night', lead: 4, dur: 30, desc: 'คนขับง่วง ออกตัวช้า วิ่งเร็ว อย่าสลับไฟบ่อย' },
        fog: { id: 'fog', title: 'หมอกลง', icon: 'fog', lead: 4, dur: 20, desc: 'คนขับมองไม่เห็นรถขวาง' },
        powercut: { id: 'powercut', title: 'ไฟดับ', icon: 'power', lead: 3, dur: 25, desc: 'แตะรัวๆ 5 ครั้งเพื่อเปิดไฟ' },
        flood: { id: 'flood', title: 'น้ำท่วมเลน', icon: 'flood', lead: 4, dur: 20, desc: 'เลนนี้วิ่งช้ามาก' },
        roadworks: { id: 'roadworks', title: 'ซ่อมถนน', icon: 'works', lead: 4, dur: 26, desc: 'คนงานปล่อยรถเป็นชุด' },
        breakdown: { id: 'breakdown', title: 'รถเสีย', icon: 'wrench', lead: 3, dur: 0, desc: 'แตะรถเพื่อเรียกรถลาก' },
        surge: { id: 'surge', title: 'บอลเลิก', icon: 'ball', lead: 4, dur: 14, desc: 'รถทะลักจากทางนี้' },
        school: { id: 'school', title: 'โรงเรียนเลิก', icon: 'school', lead: 4, dur: 22, desc: 'คนข้ามเยอะ รถชะลอ' },
        market: { id: 'market', title: 'ตลาดนัด', icon: 'market', lead: 4, dur: 22, desc: 'ตุ๊กตุ๊กกับสองแถวแห่มาจากทางนี้' },
        ambulance: { id: 'ambulance', title: 'รถพยาบาล', icon: 'ambulance', lead: 4, dur: 0, desc: 'ต้องออกจากแผนที่ให้ทันเวลา' },
        chase: { id: 'chase', title: 'ตำรวจไล่โจร', icon: 'police', lead: 4, dur: 0, desc: 'เคลียร์ทางให้ว่าง ถ้าตำรวจติด โจรหนีได้' },
        parade: { id: 'parade', title: 'ขบวนแห่', icon: 'parade', lead: 5, dur: 0, desc: 'ห้ามไฟแดงตัดขบวน' },
        icecream: { id: 'icecream', title: 'รถไอติม', icon: 'icecream', lead: 3, dur: 0, desc: 'วิ่งช้า แต่รถรอบข้างหายหงุดหงิด' },
        train: { id: 'train', title: 'รถไฟ', icon: 'train', lead: 6, dur: 0, desc: 'ต้องเอาไม้กั้นลงก่อนรถไฟถึง' },
        boat: { id: 'boat', title: 'เรือ', icon: 'boat', lead: 4, dur: 0, desc: 'เปิดสะพานให้เรือผ่าน' },
        crowd: { id: 'crowd', title: 'คนรอข้าม', icon: 'crowd', lead: 3, dur: 0, desc: 'คนกลุ่มใหญ่มารอข้าม' },
        platoon: { id: 'platoon', title: 'รถมาเป็นชุด', icon: 'wave', lead: 5, dur: 0, desc: 'ปล่อยผ่านทั้งชุดโดยไม่ให้หยุด' }
    };

    /** เครื่องมือ: ค่าตามเลเวลอัปเกรด 0–3 (เลเวล 0 = ของฟรี) · target = สิ่งที่ต้องแตะเลือก */
    const TOOLS = {
        officer: { id: 'officer', title: 'จราจรช่วย', icon: 'officer', target: 'node', dur: [12, 14, 16, 20], cd: [42, 39, 36, 32], unlock: 2, desc: 'คุมหนึ่งแยกให้อัตโนมัติ' },
        freeze: { id: 'freeze', title: 'หยุดเวลา', icon: 'freeze', target: 'none', dur: [4, 4.5, 5, 6], cd: [45, 42, 38, 34], unlock: 12, desc: 'รถทุกคันหยุดนิ่ง' },
        tow: { id: 'tow', title: 'รถยก', icon: 'tow', target: 'none', dur: [0, 0, 0, 0], cd: [40, 34, 28, 22], unlock: 8, desc: 'เก็บซากรถทันที' },
        wave: { id: 'wave', title: 'คลื่นเขียว', icon: 'wave', target: 'axis', dur: [6, 7, 8, 10], cd: [38, 35, 32, 28], unlock: 16, desc: 'เขียวทั้งแนว' },
        calm: { id: 'calm', title: 'ใจเย็น', icon: 'calm', target: 'none', dur: [0, 0, 0, 0], cd: [55, 48, 42, 36], unlock: 5, desc: 'รถทุกคันหายหงุดหงิด' }
    };
    const TOOL_IDS = ['officer', 'freeze', 'tow', 'wave', 'calm'];
    const TOOL_PRICES = [80, 200, 450];
    const MAX_EQUIPPED = 3;

    /** สกินเมือง — แต่งหน้าตาอย่างเดียว ไม่มีผลกับเกม */
    const SKINS = {
        city: { id: 'city', title: 'เมืองกรุง', price: 0 },
        neon: { id: 'neon', title: 'เมืองนีออน', price: 250 },
        winter: { id: 'winter', title: 'เมืองหิมะ', price: 350 },
        blossom: { id: 'blossom', title: 'เมืองดอกไม้', price: 450 },
        future: { id: 'future', title: 'เมืองอนาคต', price: 700 }
    };

    /**
     * เพิร์กโหมดไม่รู้จบ — mods คูณ/บวกเข้ากับตัวคูณของเกม (ดู recalcMods ใน traffic-core)
     * bad = มีข้อเสีย (UI ใส่สัญลักษณ์เตือน) · max = หยิบซ้ำได้กี่ครั้ง · needs = ต้องมีทางแยกแบบนี้บนแผนที่
     */
    const PERKS = {
        flex: { id: 'flex', title: 'เหลื่อมเวลางาน', desc: 'รถน้อยลง 15%', bad: 'คะแนน -10%', max: 2, mods: { rate: 0.85, points: 0.9 } },
        zen: { id: 'zen', title: 'เพลงเพราะในรถ', desc: 'ความอดทน +25%', max: 3, mods: { patience: 1.25 } },
        heart: { id: 'heart', title: 'หัวใจดวงใหม่', desc: 'หัวใจ +1', max: 3, once: 'heart' },
        sensor: { id: 'sensor', title: 'ไฟอัจฉริยะ', desc: 'เปลี่ยนไฟเร็วขึ้น 40%', max: 1, mods: { amber: 0.6 } },
        tyres: { id: 'tyres', title: 'ยางหนึบ', desc: 'เบรกดีขึ้น 35%', max: 2, mods: { brake: 1.35 } },
        turbo: { id: 'turbo', title: 'เหยียบมิด', desc: 'รถเร็วขึ้น 18%', bad: 'เบรกยาวขึ้น', max: 2, mods: { speed: 1.18, brake: 0.85 } },
        busline: { id: 'busline', title: 'เพิ่มสายรถเมล์', desc: 'รถเมล์ x2 คะแนน', bad: 'รถเมล์มาบ่อยขึ้น', max: 1, mods: { busPoints: 2 }, mix: { bus: 2.5 } },
        keeper: { id: 'keeper', title: 'คอมโบเหนียว', desc: 'คอมโบหล่นแค่นิดเดียว', max: 1, mods: { comboKeep: 1.7 } },
        surfer: { id: 'surfer', title: 'นักโต้คลื่น', desc: 'คลื่นเขียวแค่ 2 แยก โบนัส x2', max: 1, mods: { wavePoints: 2, waveNeed: -1 } },
        garage: { id: 'garage', title: 'อู่ข้างถนน', desc: 'ลากรถเสร็จใน 1 วิ', max: 1, mods: { tow: 0.34 } },
        radio: { id: 'radio', title: 'วิทยุสื่อสาร', desc: 'เครื่องมือพร้อมใช้ไวขึ้น 30%', max: 2, mods: { cooldown: 0.7 } },
        robot: { id: 'robot', title: 'หุ่นจราจร', desc: 'คุมให้หนึ่งแยกตลอดไป', bad: 'คะแนน -15%', max: 2, mods: { points: 0.85 }, once: 'robot' },
        lunch: { id: 'lunch', title: 'โปรส่งฟรี', desc: 'ไรเดอร์ x3 คะแนน', bad: 'ไรเดอร์ใจร้อนแห่มา', max: 1, mods: { deliveryPoints: 3 }, mix: { delivery: 2.5 } },
        insurance: { id: 'insurance', title: 'ประกันชั้นหนึ่ง', desc: 'ชนครั้งหน้าไม่เสียหัวใจ', max: 3, once: 'insurance' },
        sweets: { id: 'sweets', title: 'เทศกาลไอติม', desc: 'รถไอติมมาเรื่อยๆ', bad: 'วิ่งช้าขวางทาง', max: 1, mix: { icecream: 0.45 } },
        shelter: { id: 'shelter', title: 'ระบายน้ำเยี่ยม', desc: 'ฝน หมอก น้ำท่วม ไม่มีผล', max: 1, mods: { weather: 0 } },
        news: { id: 'news', title: 'ข่าวจราจร', desc: 'เตือนเร็วขึ้น เหตุร้ายน้อยลง 30%', max: 1, mods: { eventGap: 1.45, lead: 1.8 } },
        express: { id: 'express', title: 'เมืองเร่งรีบ', desc: 'คะแนน +35%', bad: 'ความอดทน -15%', max: 2, mods: { points: 1.35, patience: 0.85 } },
        gamble: { id: 'gamble', title: 'เดิมพันสูง', desc: 'คะแนน x1.6', bad: 'หัวใจ -1', max: 1, mods: { points: 1.6 }, once: 'gamble' },
        careful: { id: 'careful', title: 'ขับขี่ปลอดภัย', desc: 'คนขับมองก่อนเสมอ', bad: 'รถช้าลง 10%', max: 1, mods: { speed: 0.9, look: 1 } },
        rhythm: { id: 'rhythm', title: 'จังหวะเมือง', desc: 'ทุกคอมโบ 10 ลดคูลดาวน์ 4 วิ', max: 1, mods: { rhythm: 4 } },
        skywalk: { id: 'skywalk', title: 'สะพานลอย', desc: 'คนรอข้ามน้อยลง 60%', max: 1, mods: { peds: 0.4 }, needs: 'p' }
    };
    const PERK_IDS = Object.keys(PERKS);

    /** กติกาพิเศษประจำวัน — สุ่มวันละ 2 ข้อจากวันที่ */
    const MODIFIERS = {
        wet: { id: 'wet', title: 'ฝนทั้งวัน', mods: { }, always: 'rain' },
        owl: { id: 'owl', title: 'กลางคืนไม่มีเช้า', mods: { points: 1.1 }, always: 'night' },
        busday: { id: 'busday', title: 'วันรถเมล์', mods: { busPoints: 1.5 }, mix: { bus: 3 } },
        bikes: { id: 'bikes', title: 'กองทัพสองล้อ', mods: { }, mix: { moto: 8, delivery: 1.5 } },
        hurry: { id: 'hurry', title: 'ทุกคนรีบ', mods: { speed: 1.15, patience: 0.88, points: 1.2 } },
        heavy: { id: 'heavy', title: 'วันขนของ', mods: { points: 1.1 }, mix: { truck: 4 } },
        newbie: { id: 'newbie', title: 'วันสอบใบขับขี่', mods: { patience: 1.1 }, mix: { learner: 4 } },
        tuk: { id: 'tuk', title: 'เมืองตุ๊กตุ๊ก', mods: { }, mix: { tuktuk: 6, songthaew: 2 } },
        slowlight: { id: 'slowlight', title: 'ไฟเก่าเปลี่ยนช้า', mods: { amber: 1.4, points: 1.15 } },
        sunny: { id: 'sunny', title: 'วันอารมณ์ดี', mods: { patience: 1.2, rate: 1.12 } }
    };
    const MODIFIER_IDS = Object.keys(MODIFIERS);

    return {
        WORLD, TICK_RATE, VEHICLES, VEHICLE_IDS, NODES, EVENTS, TOOLS, TOOL_IDS, TOOL_PRICES, MAX_EQUIPPED,
        SKINS, PERKS, PERK_IDS, MODIFIERS, MODIFIER_IDS
    };
});

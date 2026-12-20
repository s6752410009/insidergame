/**
 * ศึกปากซอย — ข้อมูลตัวละคร ศัตรู บอส จาน ของขลัง (ไม่มี DOM ไม่มีตรรกะ) ใช้ร่วมกันทั้ง browser และ server
 *
 * เวลาเป็น tick (20 ต่อวินาที) · ระยะเป็นหน่วยโลก สนามยาว 1000 เสมอ
 * ทุกความสามารถคือ { id, title, desc, p } — soi-core.js ใช้ id หา logic, p คือค่าปรับ
 */
(function (root, factory) {
    const api = factory();
    if (typeof module === 'object' && module.exports) module.exports = api;
    else root.SoiDefs = api;
})(typeof self !== 'undefined' ? self : this, function () {
    'use strict';

    const HZ = 20, FIELD = 1000, ROOF_Y = 150, AIR_Y = 46;

    // ---------- ธาตุ: เผ็ด > หวาน > เปรี้ยว > เผ็ด ----------
    const ELEMENTS = {
        spicy: { title: 'เผ็ด', beats: 'sweet', color: '#e53935' },
        sweet: { title: 'หวาน', beats: 'sour', color: '#d81b8c' },
        sour: { title: 'เปรี้ยว', beats: 'spicy', color: '#f9a825' }
    };
    const ELEMENT_IDS = Object.keys(ELEMENTS);
    const ROLES = { tank: 'ตัวชน', melee: 'ประชิด', ranged: 'ยิงไกล', splash: 'กระจาย', healer: 'ฮีล', support: 'หนุน', assassin: 'ลอบโจมตี', summoner: 'เรียกพวก', siege: 'ทุบฐาน' };
    const STATUSES = {
        burn: 'ไหม้', chill: 'ช้า', root: 'ติดหนึบ', stun: 'มึน', fear: 'กลัว', sauce: 'เกราะลด', wet: 'เปียก', poison: 'พิษ',
        shield: 'โล่', haste: 'ไว', rally: 'ฮึกเหิม', mark: 'หมายหัว', taunt: 'ยั่ว'
    };
    /** สถานะชนกัน = คอมโบ */
    const COMBOS = {
        steam: { title: 'ไอน้ำระเบิด', mix: ['chill', 'burn'], desc: 'ระเบิดแล้วทิ้งม่านไอน้ำ 8 วินาที ผีในม่านตาบอดและตีช้า พวกเราในม่านไม่ถูกยิงไกล' },
        flambe: { title: 'ไฟลุกกระทะ', mix: ['sauce', 'burn'], desc: 'ไฟลามไปทั้งกลุ่ม' },
        toxic: { title: 'ควันพิษ', mix: ['poison', 'burn'], desc: 'พิษที่สะสมระเบิดทันที' },
        crisp: { title: 'ข้าวตังกรอบ', mix: ['root', 'burn'], desc: 'กรอบจนมึน' },
        freeze: { title: 'แช่แข็ง', mix: ['wet', 'chill'], desc: 'หยุดนิ่ง 2 วินาที' },
        shatter: { title: 'น้ำแข็งแตก', mix: ['chill', 'stun'], desc: 'เสียเลือดตามเลือดสูงสุด' },
        shock: { title: 'ไฟช็อต', mix: ['wet', 'stun'], desc: 'ช็อตต่อไปทุกตัวที่เปียก' },
        panic: { title: 'ขวัญกระเจิง', mix: ['root', 'fear'], desc: 'โดนแรงขึ้น 2 เท่า' }
    };

    // ---------- แก๊ง ----------
    const CLANS = {
        market: { title: 'แก๊งตลาด', two: 'เงินเข้าเร็วขึ้น 15%', four: 'ค่าตัวทุกใบลด 12%' },
        temple: { title: 'เด็กวัด', two: 'ทุกตัวเริ่มด้วยโล่ 70%', four: 'ทุก 12 วินาที ตัวที่ล้มลุกได้หนึ่งตัว' },
        canal: { title: 'ชาวคลอง', two: 'ชาวคลองตีแล้วทำให้เปียก ทุกคนตีตัวเปียกแรงขึ้น 55%', four: 'กระสุนรถเข็นทำให้เปียก ชาวคลองฟื้นเลือดเอง' },
        rooftop: { title: 'ขาหลังคา', two: 'อยู่บนหลังคาตีแรงขึ้น 40% เจ็บน้อยลง 25%', four: 'ตีบนหลังคาสะเทือนถึงถนนแรงเท่ากัน ขาหลังคาตีตัวใหม่ครั้งแรกทำให้มึน' },
        night: { title: 'กะดึก', two: 'ทุกตัวดูดเลือด 30%', four: 'ลงสนามแล้วล่องหน 3 วินาที ตีครั้งแรกแรง 5 เท่าและกระเด็น ล้มศัตรูแล้วล่องหนได้ใหม่' }
    };

    // ---------- ตัวละคร 24 ----------
    // lanes: s = ถนนเท่านั้น, b = ได้ทั้งสองเลน · cd/wind เป็น tick · cool เป็นวินาที
    const A = function (id, title, desc, p) { return { id: id, title: title, desc: desc, p: p || {} }; };
    const U = {};
    function unit(id, title, el, role, clan, cost, cool, s, names, base, evo, a, b) {
        U[id] = Object.assign({
            id: id, title: title, el: el, role: role, clan: clan, cost: cost, cool: cool, lanes: 'b', air: false, aa: false, both: false,
            armour: 0, kb: 0, wind: 6, splash: 0, proj: null, siege: 1
        }, s, { names: names, base: base, evo: evo, A: a, B: b });
    }
    unit('dog', 'หมาซอย', 'spicy', 'melee', 'market', 50, 2.6, { hp: 135, atk: 17, cd: 18, range: 36, speed: 70 },
        ['หมาซอย', 'หมาคุมซอย', 'จ่าฝูง', 'หมาเฝ้าบ้าน'],
        A('howl', 'หอนเรียกพวก', 'หอนทุก 7 วินาที เพื่อนใกล้ๆ ตีแรงขึ้น', { every: 140, range: 130, atk: 0.35, dur: 80 }),
        A('lunge', 'พุ่งงับ', 'พุ่งงับให้มึนและช้า ทำได้อีกทุก 6 วินาที', { dist: 90, mult: 3, chill: 60, stun: 14, every: 120 }),
        A('packShield', 'ฝูงคุ้มกัน', 'หอนแล้วเพื่อนได้โล่ด้วย', { pct: 0.26 }),
        A('guard', 'เฝ้าหน้าบ้าน', 'เจ็บน้อยลง ตอนสั่งตั้งรับยิ่งอึดและยั่วศัตรู', { cut: 0.4, taunt: 110, always: 0.6 }));
    unit('cat', 'แมวหลังคา', 'sour', 'assassin', 'rooftop', 80, 5, { hp: 125, atk: 30, cd: 22, range: 34, speed: 92, aa: true },
        ['แมวหลังคา', 'แมวเก้าชีวิต', 'แมวข่วนลึก', 'แมวเงา'],
        A('backstab', 'ย่องหลัง', 'กระโดดข้ามแนวหน้าไปตีตัวหลัง ครั้งแรกแรง 4 เท่า', { leap: 190, mult: 4 }),
        A('nineLives', 'เก้าชีวิต', 'ล้มครั้งแรกลุกขึ้นมาใหม่แล้วถอย', { hp: 0.4, back: 130 }),
        A('bleed', 'ข่วนซ้ำแผล', 'ตีตัวเดิมซ้ำแรงขึ้นเรื่อยๆ เปลี่ยนเป้ายังติดไว้ครึ่งหนึ่ง', { step: 0.6, max: 8 }),
        A('shadow', 'หายตัว', 'หายตัวทุก 6 วินาที หรือเมื่อล้มศัตรู แล้วย่องใหม่', { hide: 16, every: 120 }));
    unit('monitor', 'ตัวเงินตัวทอง', 'sour', 'tank', 'canal', 150, 10, { hp: 740, atk: 42, cd: 34, range: 42, speed: 50, armour: 3, kb: 0.6, wind: 8 },
        ['ตัวเงินตัวทอง', 'ตัวทองหนังเหนียว', 'นักกินเรียบ', 'เจ้าคลองน้ำเน่า'],
        A('sweep', 'ฟาดหาง', 'ทุกการตีครั้งที่ 2 ฟาดทั้งกลุ่มกระเด็น', { every: 2, radius: 100, kb: 40, mult: 2.2 }),
        A('scales', 'หนังหนา', 'เลือดไม่ถึงครึ่ง เกราะหนา ตีแรง และค่อยๆ ฟื้นเลือด', { armour: 40, atk: 3, below: 0.7, regen: 0.12 }),
        A('devour', 'เขมือบ', 'ตัวที่เลือดต่ำกว่า 40% กินหมด ฟื้นเลือดและแกร่งขึ้นถาวร', { pct: 0.4, heal: 0.28, grow: 0.22 }),
        A('swampy', 'น้ำเน่า', 'ศัตรูที่อยู่ใกล้เปียก ช้า และเจ็บตัวเรื่อยๆ', { range: 90, wet: 60, chill: 30, dmg: 0.35 }));
    unit('rooster', 'ไก่แจ้', 'spicy', 'support', 'temple', 110, 8, { hp: 185, atk: 18, cd: 22, range: 44, speed: 54 },
        ['ไก่แจ้', 'ไก่รุ่งสาง', 'ไก่ประสานเสียง', 'ไก่เดือยทอง'],
        A('crow', 'ขันรุ่งเช้า', 'ขันทุก 8 วินาที ศัตรูใกล้ๆ มึน', { every: 160, range: 150, stun: 24 }),
        A('dawn', 'แสงแรก', 'เสียงขันลบบัฟ ลบโล่ศัตรู และส่องสว่าง', { dmg: 3 }),
        A('chorus', 'ประสานเสียง', 'เสียงขันถึงอีกเลนด้วย และนานขึ้น', { extra: 24 }),
        A('spur', 'เดือยทอง', 'หลังขัน ตี 3 ครั้งถัดไปแรง 4 เท่าและถีบกระเด็น', { hits: 3, mult: 4, kb: 45 }));
    unit('buffalo', 'ควายเหล็ก', 'sweet', 'siege', 'market', 210, 14, { hp: 560, atk: 42, cd: 32, range: 42, speed: 54, lanes: 's', kb: 0.8, siege: 1.6, wind: 8 },
        ['ควายเหล็ก', 'ควายบ้าพลัง', 'ควายเขากาง', 'ควายไถนา'],
        A('stampede', 'วิ่งทะลุแถว', 'เจอศัตรูแล้ววิ่งชนทะลุแถวให้มึน ก่อนวนกลับมา', { dist: 190, speed: 5, mult: 4, kb: 0 }),
        A('bullrush', 'ตั้งหลักใหม่', 'ทุก 4.5 วินาที วิ่งชนได้อีก', { every: 90, dist: 150, speed: 5, mult: 4, kb: 0 }),
        A('horns', 'เขาน่ากลัว', 'ชนแรงขึ้นเท่าตัว ตัวที่โดนชนตัวแข็งนานขึ้น', { stun: 50, mult: 2 }),
        A('plow', 'ไถดิน', 'วิ่งชนถี่ขึ้นเกือบเท่าตัว ทางที่ผ่านเป็นโคลน ตัวที่โดนชนจมติดและเจ็บขึ้น', { dur: 260, root: 70, sauce: 160, again: 0.55 }));
    unit('pigeon', 'ฝูงนกพิราบ', 'sour', 'splash', 'rooftop', 115, 7, { hp: 160, atk: 25, cd: 30, range: 46, speed: 62, air: true, splash: 66, proj: 'dropping' },
        ['ฝูงนกพิราบ', 'ฝูงนกแตกรัง', 'กองทัพนก', 'นกส่งของ'],
        A('droppings', 'ระเบิดขาว', 'บินทิ้งระเบิดเป็นวง ทั้งกลุ่มเละ ช้า และเจ็บขึ้น', { sauce: 120, chill: 30 }),
        A('scatter', 'แตกฝูง', 'หลบการโจมตีได้ 6 ใน 10 ครั้ง', { chance: 0.6 }),
        A('flock', 'กองทัพนก', 'ทิ้งระเบิด 2 ลูก ลูกที่สองลงอีกเลน ถ้าว่างก็ซ้ำที่เดิมจนมึน', { mult: 1.2, stun: 12 }),
        A('messenger', 'นกส่งของ', 'ทุกระเบิด 2 ลูก รถเข็นได้กระสุนเพิ่ม', { every: 2 }));
    unit('elephant', 'ช้างงานวัด', 'sweet', 'siege', 'temple', 235, 16, { hp: 980, atk: 80, cd: 48, range: 50, speed: 40, lanes: 's', kb: 1, siege: 2, wind: 12, armour: 4 },
        ['ช้างงานวัด', 'ช้างแตร', 'ช้างพ่นน้ำ', 'ช้างพังกำแพง'],
        A('stomp', 'กระทืบ', 'ตีทีเดียวโดนทุกตัวบนพื้นใกล้ๆ ไม่มีวันกระเด็น', { radius: 125 }),
        A('trumpet', 'แปร๋น', 'เริ่มสู้แล้วร้องจนศัตรูทั้งเลนตัวแข็ง ปลุกใจเพื่อน ร้องอีกทีตอนเลือดเหลือครึ่ง', { range: 420, stun: 40, atk: 0.4, dur: 160 }),
        A('bathe', 'พ่นน้ำ', 'ทุก 6 วินาที พ่นน้ำ เพื่อนฟื้นเลือด ศัตรูเปียก', { every: 120, range: 150, heal: 0.08, wet: 100 }),
        A('ram', 'พังกำแพง', 'ทุบฐาน สิ่งกีดขวาง โล่ และตัวใหญ่ แรงขึ้นมาก', { mult: 2.8 }));
    unit('gecko', 'ตุ๊กแก', 'sour', 'ranged', 'rooftop', 100, 6, { hp: 150, atk: 17, cd: 28, range: 165, speed: 46, aa: true, both: true, proj: 'tongue' },
        ['ตุ๊กแก', 'ตุ๊กแกหางขาด', 'ตุ๊กแกกาวตรา', 'ตุ๊กแกขานชื่อ'],
        A('sticky', 'ตีนหนึบ', 'เกาะผนังยิงได้ทั้งสองเลน ทุก 3 ครั้งตรึงอยู่กับที่', { every: 3, root: 42 }),
        A('tail', 'สลัดหาง', 'เลือดต่ำจะทิ้งหางไว้ล่อ แล้วหนี', { at: 0.5, hp: 2.4, back: 130 }),
        A('glue', 'กาวตรา', 'ตัวที่ถูกตรึง คนรอบข้างติดไปด้วย', { radius: 140 }),
        A('tokay', 'ขานชื่อ', 'ทุก 7 วินาที ร้องให้ศัตรูหน้าสุดทั้งสองเลนกลัว', { every: 140, fear: 34 }));
    unit('squirrel', 'กระรอกสายไฟ', 'sweet', 'assassin', 'market', 60, 4, { hp: 100, atk: 15, cd: 13, range: 34, speed: 98 },
        ['กระรอกสายไฟ', 'กระรอกขี้เก็บ', 'กระรอกยิงถั่ว', 'กระรอกปล้นฐาน'],
        A('pickpocket', 'ล้วงกระเป๋า', 'ล้มศัตรูได้เงินเพิ่ม', { money: 24 }),
        A('stash', 'คลังถั่ว', 'ยังอยู่ในสนาม ได้เงินทุก 4 วินาที', { every: 80, money: 4 }),
        A('nuts', 'ถั่วเด้ง', 'ยิงถั่วจากระยะไกล เด้งไปตัวที่สอง', { range: 150, bounce: 0.4 }),
        A('heist', 'ปล้นฐาน', 'วิ่งผ่านศัตรูไปปล้นเงินที่ฐาน', { money: 22, dodge: 0.65 }));
    unit('turtle', 'เต่าโล่', 'sweet', 'tank', 'canal', 95, 8, { hp: 600, atk: 13, cd: 30, range: 36, speed: 54, armour: 7, kb: 0.7 },
        ['เต่าโล่', 'เต่าฟองสบู่', 'เต่าหนาม', 'เต่าสมอ'],
        A('shell', 'กำแพงกระดอง', 'รับกระสุนแทนเพื่อนที่อยู่ข้างหลัง และเพื่อนข้างหลังเจ็บน้อยลง 40%', { behind: 300, cut: 0.8 }),
        A('bubble', 'ฟองโล่', 'ทุก 6 วินาที แจกโล่ให้เพื่อน 4 ตัว', { every: 120, range: 190, n: 4, pct: 0.4 }),
        A('spiky', 'กระดองหนาม', 'โดนตีประชิด สะท้อนกลับทุกครั้ง', { pct: 4.5, min: 110 }),
        A('anchor', 'ปักสมอ', 'เพื่อนรอบๆ ไม่กระเด็น ไม่กลัว ไม่มึน และเจ็บน้อยลง 25%', { range: 190, cut: 0.25 }));
    unit('otter', 'นากส่งปลา', 'sour', 'healer', 'canal', 110, 8, { hp: 160, atk: 24, cd: 28, range: 175, speed: 48, proj: 'fish' },
        ['นากส่งปลา', 'นากหมอปลา', 'นากโต๊ะจีน', 'นากปลาลื่น'],
        A('fish', 'ปลาสด', 'โยนปลาให้เพื่อนที่เจ็บที่สุด ฟื้นเลือด', { mult: 1.5 }),
        A('cleanse', 'ล้างพิษ', 'ปลาล้างสถานะไม่ดี กันไว้ครู่หนึ่ง และให้โล่', { immune: 80, shield: 0.25 }),
        A('feast', 'โต๊ะจีน', 'ปลาตัวเดียว เพื่อนรอบๆ ฟื้นด้วย และตีแรงขึ้นครู่หนึ่ง', { radius: 170, mult: 1, atk: 0.3, dur: 70 }),
        A('slipfish', 'ปลาลื่น', 'ถ้าไม่มีใครเจ็บ ขว้างใส่ศัตรูให้เปียกและลื่นล้ม', { stun: 14, wet: 100, mult: 2 }));
    unit('cobra', 'งูเห่าหม้อดิน', 'sour', 'ranged', 'temple', 120, 7, { hp: 170, atk: 13, cd: 20, range: 120, speed: 50, aa: true, proj: 'venom' },
        ['งูเห่าหม้อดิน', 'งูพิษลาม', 'งูอัมพาต', 'งูกรดกัดเหล็ก'],
        A('venom', 'พิษสะสม', 'พิษซ้อนได้ 8 ชั้น ยิ่งหลายชั้นยิ่งแรง', { max: 8, dps: 5.2, dur: 100 }),
        A('spread', 'พิษลาม', 'ตัวติดพิษล้ม พิษกระโดดไปตัวใกล้ๆ', { radius: 110 }),
        A('neuro', 'อัมพาต', 'พิษครบทุก 3 ชั้น มึนทันที', { at: 3, stun: 70 }),
        A('acid', 'กรดกัดเหล็ก', 'พิษแรงขึ้น กัดเกราะและโล่จนโดนแรงขึ้น', { strip: 0.2, sauce: 80, dps: 1.8 }));
    unit('mynah', 'นกขุนทอง', 'spicy', 'summoner', 'rooftop', 80, 9, { hp: 120, atk: 16, cd: 22, range: 40, speed: 64, aa: true },
        ['นกขุนทอง', 'นกขุนทองปากจัด', 'นกสองเสียง', 'นกเลียนผี'],
        A('mimic', 'เลียนแบบ', 'ลงสนามเป็นร่างของตัวที่เพิ่งลงก่อนหน้า', { pct: 0.8 }),
        A('heckle', 'ปากจัด', 'ร้องด่าตอนลงสนาม ศัตรูใกล้ฐานเราหมายหัวและช้า', { range: 620, mark: 260, chill: 110 }),
        A('echo', 'สองเสียง', 'ได้ร่างเลียนแบบ 2 ตัว ตัวละเล็กลง', { pct: 0.82 }),
        A('parrot', 'เลียนผี', 'เลียนแบบศัตรูที่แกร่งที่สุดแทน ถ้าคุ้มกว่า', { pct: 1.3 }));
    unit('goat', 'แพะภูเขา', 'sour', 'melee', 'market', 80, 5, { hp: 330, atk: 26, cd: 26, range: 38, speed: 60, kb: 0.4 },
        ['แพะภูเขา', 'แพะกินทุกอย่าง', 'แม่แพะ', 'แพะถีบตก'],
        A('headbutt', 'ขวิดกระเด็น', 'ทุกการตีครั้งที่ 3 ขวิดถอยไกล', { every: 3, kb: 90, mult: 3.4 }),
        A('eatAll', 'กินได้หมด', 'โดนสถานะไม่ดีหรือล้มศัตรู กลายเป็นฟื้นเลือด', { heal: 0.24 }),
        A('kid', 'ลูกแพะ', 'ล้มแล้วลูกแพะออกมาสู้ต่อ', { hp: 1.6, atk: 1.6 }),
        A('ramp', 'ถีบตกหลังคา', 'ขวิดตัวบนหลังคาตกถนนมึน ตัวบนถนนกระเด้งมึน', { dmg: 2.2, stun: 24 }));
    unit('crow', 'อีกาตาวาว', 'spicy', 'assassin', 'night', 100, 6, { hp: 135, atk: 19, cd: 19, range: 42, speed: 76, air: true, aa: true },
        ['อีกาตาวาว', 'อีกาลางร้าย', 'อีกาฝูงใหญ่', 'อีกาปีกพายุ'],
        A('snatch', 'ฉกของวาว', 'ฉกเกราะและโล่ทุกครั้งที่ตี ชอบตัวเกราะหนา', { sauce: 110 }),
        A('omen', 'ลางร้าย', 'ตัวที่ถูกตีและพวกข้างๆ โดนหมายหัว ทุกคนตีแรงขึ้น', { mark: 140, radius: 80 }),
        A('murder', 'ฝูงกา', 'ยิ่งมีเพื่อนบินได้ในสนาม ยิ่งตีแรง ตัวเดียวก็ยังดุ', { per: 0.35, max: 5, solo: 0.35 }),
        A('gale', 'ปีกพายุ', 'ทุก 6 วินาที พัดตัวบินตกพื้นและถอย', { every: 110, range: 190, kb: 90, ground: 70 }));
    unit('frog', 'กบเรียกฝน', 'sweet', 'support', 'canal', 130, 10, { hp: 210, atk: 17, cd: 26, range: 125, speed: 46, proj: 'bubble' },
        ['กบเรียกฝน', 'กบลิ้นยาว', 'กบฝนทิพย์', 'กบฟ้าผ่า'],
        A('raincall', 'เรียกฝน', 'ฝนตก 5 วินาทีกว่า ศัตรูเปียก ชาวคลองไวขึ้น', { every: 290, dur: 110, haste: 0.2 }),
        A('tongue', 'ลิ้นยาว', 'ดึงตัวบินหรือตัวยิงไกลลงมาหน้าแนว', { every: 70, range: 300 }),
        A('holyRain', 'ฝนทิพย์', 'ฝนฟื้นเลือดเพื่อนทุกตัว', { heal: 0.034 }),
        A('thunder', 'ฟ้าผ่า', 'ฝนผ่าตัวที่เปียกทุกวินาที', { every: 26, mult: 1.8, stun: 9 }));
    unit('mongoose', 'พังพอน', 'spicy', 'assassin', 'night', 105, 6, { hp: 250, atk: 27, cd: 14, range: 34, speed: 86 },
        ['พังพอน', 'พังพอนเลือดร้อน', 'พังพอนสวนกลับ', 'พังพอนไม่หยุด'],
        A('dig', 'ไล่ล่ามุดดิน', 'ลากตัวมุดดินขึ้นมา หลบการตีประชิดได้ 35%', { range: 150, chance: 0.35, mult: 1.8 }),
        A('frenzy', 'เลือดร้อน', 'ยิ่งตีนานยิ่งเร็ว เปลี่ยนเป้าก็ไม่ลด', { step: 0.25, max: 10 }),
        A('riposte', 'สวนกลับ', 'หลบได้แล้วสวนทันที 4 เท่า', { mult: 4 }),
        A('relentless', 'ไม่หยุด', 'ล้มศัตรูแล้วพุ่งใส่ตัวถัดไปทันที', { dash: 260, heal: 0.45 }));
    unit('hornbill', 'นกเงือก', 'sweet', 'ranged', 'temple', 165, 10, { hp: 210, atk: 36, cd: 34, range: 215, speed: 44, air: true, aa: true, proj: 'fruit' },
        ['นกเงือก', 'นกเงือกปากหอก', 'นกเงือกผู้พิทักษ์', 'นกเงือกดิ่งพสุธา'],
        A('seeds', 'ผลไม้ร่วง', 'ยิงแล้วผลไม้ตก เพื่อนเดินมาเก็บฟื้นเลือด', { every: 2, heal: 80 }),
        A('pierce', 'ปากหอก', 'ผลไม้ทะลุไปโดนตัวข้างหลังด้วย', { len: 130, mult: 0.7 }),
        A('guardian', 'ผู้พิทักษ์', 'ช่วยเพื่อนที่กำลังจะล้มให้รอด 1 ครั้ง ทุก 8 วินาที', { every: 160, range: 260, shield: 0.25 }),
        A('dive', 'ดิ่งพสุธา', 'ทุก 7 วินาที ดิ่งใส่ตัวหลังสุดในระยะ', { every: 140, range: 330, mult: 3.4, stun: 14 }));
    unit('macaque', 'ลิงลพบุรีซอย', 'spicy', 'splash', 'market', 140, 7, { hp: 145, atk: 31, cd: 38, range: 225, speed: 48, aa: true, splash: 55, proj: 'coconut', wind: 9 },
        ['ลิงลพบุรีซอย', 'ลิงปามัน', 'ลิงรับลูก', 'ลิงยักษ์ปามะพร้าว'],
        A('coconut', 'ขว้างมะพร้าว', 'ข้ามแนวหน้า ระเบิดโดนเป็นกลุ่ม', { lob: 60 }),
        A('juggle', 'ปามัน', 'ลูกที่ 3 ทำให้มึน', { every: 3, stun: 28 }),
        A('grab', 'รับลูกขว้างคืน', 'รับกระสุนที่ยิงมา แล้วขว้างคืนแรง 4 เท่า', { mult: 4, cd: 14 }),
        A('bigNut', 'มะพร้าวยักษ์', 'ทุก 4 ลูก ลูกยักษ์ระเบิดกว้าง แรง 3 เท่า', { every: 4, radius: 115, mult: 3 }));
    unit('bat', 'ค้างคาวแม่ไก่', 'sour', 'melee', 'night', 90, 5, { hp: 140, atk: 18, cd: 17, range: 38, speed: 72, air: true, aa: true },
        ['ค้างคาวแม่ไก่', 'ค้างคาวคลื่นเสียง', 'ค้างคาวตะกละ', 'ค้างคาวโฉบ'],
        A('drain', 'ดูดเลือด', 'ตีแล้วฟื้นเลือด', { pct: 0.5 }),
        A('sonar', 'คลื่นเสียง', 'มองเห็นในความมืด ส่องตัวซ่อนและตัวมุดดินให้เพื่อน', { range: 260 }),
        A('gorge', 'ตะกละ', 'เลือดที่ล้นกลายเป็นโล่ของเพื่อนที่เจ็บสุด', { cap: 0.8, rate: 4 }),
        A('swoop', 'โฉบหลอน', 'ตีตัวใหม่ครั้งแรกทำให้กลัว', { fear: 28 }));
    unit('pangolin', 'ลิ่นเหล็ก', 'sweet', 'tank', 'night', 110, 8, { hp: 660, atk: 18, cd: 28, range: 36, speed: 54, armour: 5, kb: 0.5 },
        ['ลิ่นเหล็ก', 'ลิ่นขดตัว', 'ลิ่นกลิ้ง', 'ลิ่นหนามกระสุน'],
        A('reflect', 'เกล็ดสะท้อน', 'สะท้อนความเสียหายกลับ 3 เท่า', { pct: 3 }),
        A('curl', 'ขดตัว', 'เลือดเหลือครึ่ง ขดตัวไม่เจ็บ 5 วินาทีครึ่ง และยั่วศัตรู', { at: 0.5, dur: 110, range: 150 }),
        A('roll', 'กลิ้งทับ', 'คลายตัวแล้วกลิ้งทับทั้งแถว ฟื้นเลือด และขดได้อีกรอบ', { dist: 300, mult: 9, heal: 0.4 }),
        A('thorns', 'หนามกระสุน', 'โดนตี 4 ครั้ง ปล่อยเกล็ดรอบตัวทั้งบนทั้งล่าง', { hits: 4, radius: 140, mult: 5 }));
    unit('civet', 'ชะมดกาแฟ', 'spicy', 'support', 'night', 120, 10, { hp: 165, atk: 15, cd: 24, range: 110, speed: 52, proj: 'bean' },
        ['ชะมดกาแฟ', 'ชะมดดับเบิลช็อต', 'ชะมดกาแฟโบราณ', 'ชะมดบาริสต้า'],
        A('coffee', 'กลิ่นกาแฟ', 'เพื่อนใกล้ๆ ตีเร็วขึ้น กาแฟร้อนลวกศัตรูให้ไหม้', { range: 160, haste: 0.5, burn: 50 }),
        A('doubleShot', 'ดับเบิลช็อต', 'ลงสนามแล้วทุกการ์ดพร้อมเร็วขึ้น 10 วินาที ได้เงินคืนนิดหน่อย', { ticks: 200, money: 45 }),
        A('overdose', 'กาแฟโบราณ', 'ตีแรงและเร็วขึ้นมาก แต่เพื่อนค่อยๆ เสียเลือด', { haste: 1.1, atk: 0.35, cost: 0.002, speed: 0 }),
        A('barista', 'บาริสต้า', 'ยังอยู่ในสนาม เงินเข้าเร็วขึ้น', { income: 3.4 }));
    unit('betta', 'ปลากัดในถุง', 'spicy', 'melee', 'canal', 130, 8, { hp: 350, atk: 31, cd: 16, range: 38, speed: 52 },
        ['ปลากัดในถุง', 'ปลากัดถุงแตก', 'ปลากัดแชมป์', 'ปลากัดพองครีบ'],
        A('duel', 'ท้าดวล', 'จับคู่ตัวที่แกร่งสุด ตีแรงขึ้นเรื่อยๆ และไม่มีใครแทรก', { range: 120, step: 0.085, max: 12, cut: 0.4 }),
        A('burstBag', 'ถุงแตก', 'ล้มแล้วน้ำกระจาย ศัตรูรอบๆ เปียกและกระเด็น', { radius: 140, mult: 6, kb: 70, wet: 140 }),
        A('champion', 'แชมป์', 'ชนะดวล ฟื้นเลือดและแกร่งขึ้นถาวร', { heal: 0.4, atk: 0.18, max: 5 }),
        A('flare', 'พองครีบ', 'ยั่วทุกตัวรอบๆ ตอนเริ่มดวล และได้โล่', { range: 190, taunt: 80, shield: 0.8 }));
    unit('oxcart', 'เกวียนขนพวก', 'sweet', 'summoner', 'temple', 180, 12, { hp: 900, atk: 24, cd: 36, range: 42, speed: 44, lanes: 's', kb: 0.9 },
        ['เกวียนขนพวก', 'เกวียนเสบียง', 'เกวียนกำแพง', 'เกวียนขายของ'],
        A('carry', 'ขึ้นเกวียน', 'มาพร้อมหมาซอยบนเกวียน และรับเพื่อนที่ลงตามมาอีก 2 ตัว ไปปล่อยแนวหน้า', { seats: 3, cut: 0.4 }),
        A('cargo', 'เสบียง', 'ลงเกวียนแล้วได้โล่และฮึกเหิม', { shield: 0.7, atk: 0.7, dur: 160 }),
        A('barricade', 'เกวียนกำแพง', 'ส่งพวกลงแล้วตั้งกำแพง พังเองก็กลายเป็นกำแพง', { hp: 1.6, dur: 500 }),
        A('snackCart', 'เกวียนขายของ', 'ทุก 8 วินาที ปาจานของรถเข็นใส่ศัตรู', { every: 160, range: 260, pow: 0.5 }));
    const UNIT_IDS = Object.keys(U);
    const SLOTS = ['base', 'evo', 'A', 'B'];
    /**
     * ท่าที่ผู้เล่นกดเอง: แตะการ์ดตอนหลอดเต็มและมีตัวนั้นอยู่ในสนาม ตัวหน้าสุดเป็นคนใช้ (มีหลายตัว = แรงขึ้น)
     * use = ใช้ตอนไหน: cut ขัดท่า, save ช่วยเพื่อน, burst ระเบิดพลัง, move จัดตำแหน่ง, econ เงิน/จังหวะ
     * r = ระยะ, both = ทั้งสองเลน, foe = ผลต่อศัตรู (dmg คูณเลเวล, kb, poise, สถานะ = tick), pal = ผลต่อเพื่อน (สัดส่วนเลือด, tick)
     */
    const CASTS = {
        dog: { id: 'packcall', title: 'เรียกฝูงซอย', use: 'burst', desc: 'หมาซอยอีก 3 ตัววิ่งออกมาช่วยรุม', r: 260, pups: { n: 3, hp: 1, life: 240 } },
        cat: { id: 'pounce', title: 'ตะปบหลังคอ', use: 'burst', desc: 'พุ่งไปตะปบตัวอันตรายที่สุดในระยะ แรงมาก แล้วหายตัวหนี', r: 460, both: true, pounce: { dmg: 330, hide: 40, poise: 35 } },
        monitor: { id: 'gulp', title: 'กลืนทั้งตัว', use: 'burst', desc: 'กลืนตัวใหญ่ที่สุดใกล้ๆ ทันที ฟื้นเลือดเกือบเต็ม ถ้าเป็นบอสกัดแรงแทน', r: 240, gulp: { hp: 900, dmg: 700, heal: 0.7 } },
        rooster: { id: 'wakecall', title: 'ขันสะเทือนซอย', use: 'cut', desc: 'ศัตรูทั้งสองเลนมึน ขัดท่าบอสและหยุดลมคำราม', r: 420, both: true, hush: true, foe: { stun: 46, dmg: 35, poise: 60 } },
        buffalo: { id: 'plough', title: 'วิ่งทะลุซอย', use: 'burst', desc: 'วิ่งชนยาวทั้งเลน ทุกตัวที่ขวางกระเด็นและมึน', r: 420, dash: { dist: 520, mult: 12, kb: 70 } },
        pigeon: { id: 'whiteout', title: 'ฝนขาวทั้งซอย', use: 'burst', desc: 'ทิ้งระเบิดปูพรมทั้งเลน เละและเกราะหาย', r: 420, foe: { dmg: 95, sauce: 180, chill: 60 } },
        elephant: { id: 'quake', title: 'แผ่นดินไหว', use: 'cut', desc: 'กระทืบจนทั้งสองเลนกระเด็นถอยและมึน บอสเสียหลัก', r: 460, both: true, foe: { dmg: 480, kb: 150, stun: 60, poise: 70 } },
        gecko: { id: 'gluewall', title: 'กาวเต็มกำแพง', use: 'move', desc: 'ตรึงศัตรูทั้งสองเลนอยู่กับที่ และหมายหัว', r: 400, both: true, foe: { root: 80, mark: 120, dmg: 30 } },
        squirrel: { id: 'bigheist', title: 'ปล้นสายฟ้า', use: 'econ', desc: 'ได้เงินก้อนทันที และการ์ดทุกใบพร้อมเร็วขึ้น 3 วินาที', r: 400, money: 70, cool: 60 },
        turtle: { id: 'dome', title: 'โดมกระดอง', use: 'save', desc: 'เพื่อนใกล้ๆ ทั้งสองเลนได้โล่หนา ไม่มึน ไม่ติดสถานะครู่หนึ่ง', r: 300, both: true, pal: { shield: 1, immune: 100 } },
        otter: { id: 'banquet', title: 'โต๊ะปลาใหญ่', use: 'save', desc: 'เพื่อนทุกตัวฟื้นเลือดครึ่งหลอด ล้างสถานะไม่ดี ซ่อมรถเข็นเล็กน้อย', r: 1000, both: true, pal: { heal: 0.6, clean: true, shield: 0.3 }, cart: 0.06 },
        cobra: { id: 'miasma', title: 'หมอกพิษ', use: 'burst', desc: 'พ่นพิษใส่ทั้งกลุ่มทีเดียว 6 ชั้น', r: 280, both: true, foe: { poison: 6, dmg: 25 } },
        mynah: { id: 'encore', title: 'เรียกตัวแทน', use: 'burst', desc: 'เรียกร่างของตัวที่แพงที่สุดในสำรับออกมาสู้ฟรีที่แนวหน้า', r: 300, encore: 1 },
        goat: { id: 'cliffkick', title: 'ขวิดตกซอย', use: 'move', desc: 'ขวิดทุกตัวข้างหน้ากระเด็นไกลและมึน', r: 260, foe: { dmg: 110, kb: 230, stun: 30, poise: 45 } },
        crow: { id: 'blackout', title: 'ฝูงกาบังตา', use: 'burst', desc: 'ลอกเกราะและโล่ศัตรูทั้งสนาม หมายหัวให้ทุกคนรุม', r: 1000, both: true, foe: { sauce: 130, mark: 130, strip: true, dmg: 15 } },
        frog: { id: 'stormcall', title: 'เรียกพายุ', use: 'burst', desc: 'ศัตรูทั้งสนามเปียก ฟ้าผ่าตัวใหญ่ 4 ตัว', r: 1000, both: true, foe: { wet: 140 }, bolts: { n: 4, dmg: 150, stun: 16 } },
        mongoose: { id: 'bloodtrail', title: 'ไล่ล่าไม่เลี้ยง', use: 'burst', desc: 'พุ่งฟันศัตรู 6 ตัวติดกัน ระหว่างนั้นไม่มีใครตีโดน', r: 420, chain: { n: 6, dmg: 120 } },
        hornbill: { id: 'rescue', title: 'ปีกคุ้มภัย', use: 'save', desc: 'โฉบเพื่อนที่เจ็บหนักกลับไปข้างรถเข็น ฟื้นเลือดเกือบเต็ม', r: 1000, both: true, recall: { below: 0.6, heal: 0.7, shield: 0.3 } },
        macaque: { id: 'coconutrain', title: 'ฝนมะพร้าว', use: 'burst', desc: 'มะพร้าว 5 ลูกถล่มกลุ่มที่แน่นที่สุด', r: 520, both: true, rain: { n: 5, dmg: 62, radius: 125, stun: 10 } },
        bat: { id: 'nightscream', title: 'กรีดร้องกลางคืน', use: 'cut', desc: 'ศัตรูรอบๆ ทั้งสองเลนกลัวจนวิ่งหนี บอสเสียหลัก', r: 340, both: true, foe: { fear: 60, dmg: 45, poise: 55 } },
        pangolin: { id: 'ironball', title: 'ลูกเหล็กล่อเป้า', use: 'save', desc: 'ขดตัวไม่เจ็บครู่หนึ่ง ดึงศัตรูในเลนมาตีตัวเอง เพื่อนได้โล่', r: 340, both: true, ball: 80, pal: { shield: 0.6 } },
        civet: { id: 'tripleshot', title: 'ทริปเปิลช็อต', use: 'burst', desc: 'เพื่อนทุกตัวตีเร็วขึ้นเท่าตัวและแรงขึ้นมาก', r: 1000, both: true, pal: { haste: 1.2, atk: 0.8, dur: 150 } },
        betta: { id: 'bagburst', title: 'คลื่นถุงแตก', use: 'move', desc: 'คลื่นซัดทั้งเลน ศัตรูเปียกและถอย ปลากัดฟื้นเลือด', r: 300, foe: { dmg: 115, wet: 140, kb: 110, poise: 35 }, self: 0.6 },
        oxcart: { id: 'roadblock', title: 'ตั้งด่านซอย', use: 'save', desc: 'กำแพงใหญ่ขวางหน้าแนว เพื่อนในเลนได้โล่', r: 320, block: { hp: 1.3, dur: 300 }, pal: { shield: 0.35 } }
    };
    /** จังหวะทอง: cut = ตอนบอสง้างท่าหรือลมคำราม, save = เพื่อน 2 ตัวขึ้นไปเลือดต่ำกว่าครึ่ง, burst = ศัตรูติดสถานะ 3 ตัวหรือบอสเสียหลัก, move = ศัตรู 4 ตัวอยู่ในระยะ, econ = เงินใกล้หมด */
    const CAST_GOLD = { pow: 3, time: 2, pal: 2, plain: 0.4, refund: 70, hint: { cut: 'กดตอนบอสง้างท่า', save: 'กดตอนเพื่อนเลือดน้อย 2 ตัว', burst: 'กดตอนศัตรูติดสถานะ 3 ตัว', move: 'กดตอนศัตรูรวมกลุ่ม 4 ตัว', econ: 'กดตอนเงินใกล้หมด' } };
    const CAST_RATE = { hit: 2.2, taken: 60, fight: 0.06, kill: 3, cap: 7 }; // หลอด 0..100: ต่อวินาทีที่ตีเต็มแรง, ต่อเลือดที่เสียทั้งหลอด, ต่อ tick ที่มีคู่สู้, ต่อตัวที่ล้ม, เพดานต่อครั้ง
    // ตัวที่เกิดจากความสามารถ ไม่อยู่ในสำรับ
    const MINIONS = {
        kidgoat: { id: 'kidgoat', title: 'ลูกแพะ', el: 'sour', role: 'melee', hp: 100, atk: 14, cd: 20, range: 34, speed: 70, from: 'goat' },
        tail: { id: 'tail', title: 'หางตุ๊กแก', el: 'sour', role: 'tank', hp: 100, atk: 0, cd: 99, range: 0, speed: 0, kb: 1, life: 140, still: true, from: 'gecko' },
        wall: { id: 'wall', title: 'ซากเกวียน', el: 'sweet', role: 'tank', hp: 100, atk: 0, cd: 99, range: 0, speed: 0, kb: 1, still: true, from: 'oxcart' },
        snack: { id: 'snack', title: 'รถเข็นลูกน้อง', el: 'sweet', role: 'tank', hp: 900, atk: 0, cd: 99, range: 0, speed: 20, kb: 1, escort: true }
    };
    const LEVEL_MAX = 10, EVO1_LEVEL = 4, EVO2_LEVEL = 7;
    const LEVEL_STEP = 0.09, EVO_STAT = 1.1;
    const LEVEL_PRICES = [20, 30, 45, 60, 80, 105, 135, 170, 210], EVO1_PRICE = 120, EVO2_PRICE = 200, BRANCH_SWAP_PRICE = 90;

    // ---------- ศัตรู 18 (5 ตระกูล) ----------
    const FAMILIES = {
        shade: { title: 'เงาไล่หลัง', counter: 'ตัวกระจายหรือตัวชน' },
        junk: { title: 'ของเก่าผีสิง', counter: 'ลดเกราะ หรือย่องหลัง' },
        drain: { title: 'พวกท่อระบายน้ำ', counter: 'คุ้มกันตัวหลัง ไล่ล่า' },
        sky: { title: 'ของลอย', counter: 'ตัวยิงขึ้นฟ้า' },
        rite: { title: 'วงพิธีหลอน', counter: 'ลอบตีแนวหลัง' }
    };
    const E = {};
    function foe(id, title, family, el, bounty, s, skills) {
        E[id] = Object.assign({
            id: id, title: title, family: family, el: el, bounty: bounty, role: 'melee', air: false, aa: true, both: false, armour: 0, kb: 0, wind: 6,
            splash: 0, proj: null, siege: 1, lanes: 'b'
        }, s, { skills: skills });
    }
    foe('shade', 'เงาจิ๋ว', 'shade', 'sour', 5, { hp: 92, atk: 11, cd: 20, range: 34, speed: 46 }, [A('huddle', 'เบียดกัน', 'อยู่ติดกันหลายตัว เจ็บน้อยลง', { range: 45, per: 0.1, max: 4 })]);
    foe('runner', 'เงาซิ่ง', 'shade', 'spicy', 6, { hp: 76, atk: 13, cd: 15, range: 34, speed: 98 }, [A('hurdle', 'กระโดดข้าม', 'กระโดดข้ามตัวแรกที่ขวาง', { dist: 95 })]);
    foe('brute', 'เงายักษ์', 'shade', 'sweet', 20, { hp: 520, atk: 46, cd: 42, range: 44, speed: 26, kb: 0.7, wind: 12, role: 'tank' }, [A('slap', 'ฟาดกระเด็น', 'ตีแล้วกระเด็น', { kb: 55 })]);
    foe('splitter', 'เงาแฝด', 'shade', 'sour', 12, { hp: 210, atk: 18, cd: 22, range: 36, speed: 40 }, [A('split', 'แยกร่าง', 'ล้มแล้วแยกเป็นสอง ยกเว้นโดนระเบิดหรือไฟ', { hp: 0.42, n: 2 })]);
    foe('pot', 'หม้อผีสิง', 'junk', 'sweet', 14, { hp: 250, atk: 19, cd: 26, range: 36, speed: 34, armour: 11, kb: 0.5, role: 'tank' }, [A('lid', 'ฝาหม้อ', 'เกราะหนามากด้านหน้า แพ้การลดเกราะและตัวย่องหลัง', { front: 0.45 })]);
    foe('umbrella', 'ร่มผี', 'junk', 'sour', 14, { hp: 270, atk: 11, cd: 26, range: 36, speed: 36, role: 'support' }, [A('canopy', 'กางบัง', 'กันกระสุนทุกชนิดให้พวกข้างหลัง', { behind: 170, cut: 0.8 })]);
    foe('bomber', 'ถังแก๊สอาฆาต', 'junk', 'spicy', 10, { hp: 120, atk: 10, cd: 40, range: 40, speed: 56, role: 'siege' }, [A('fuse', 'ระเบิดพลีชีพ', 'ระเบิดใส่ทุกฝ่าย ยิงให้ระเบิดกลางพวกมันได้', { radius: 105, dmg: 120, delay: 22 })]);
    foe('trolley', 'รถเข็นห้างผีสิง', 'junk', 'sweet', 16, { hp: 320, atk: 28, cd: 30, range: 42, speed: 36, kb: 0.5, role: 'siege' }, [A('ramrun', 'เข็นชน', 'ถอยตั้งหลักแล้วพุ่งชนทั้งแถว ตรึงหรือมึนเพื่อหยุด', { range: 260, wind: 34, dist: 330, mult: 2.4, kb: 70, every: 190 })]);
    foe('mole', 'มือท่อ', 'drain', 'spicy', 12, { hp: 175, atk: 26, cd: 20, range: 34, speed: 60, role: 'assassin' }, [A('burrow', 'มุดท่อ', 'มุดผ่านแนวหน้าไปโผล่แนวหลัง', { past: 70 })]);
    foe('slime', 'เมือกท่อ', 'drain', 'sweet', 12, { hp: 290, atk: 13, cd: 24, range: 36, speed: 30, role: 'tank' }, [A('ooze', 'ทางเมือก', 'ทิ้งเมือกไว้ พวกเราเดินช้า พวกมันฟื้นเลือด', { every: 34, dur: 170, heal: 0.006 })]);
    foe('thief', 'ผีล้วงกระเป๋า', 'drain', 'sour', 10, { hp: 150, atk: 8, cd: 20, range: 34, speed: 92, role: 'assassin' }, [A('steal', 'ล้วงเงิน', 'วิ่งทะลุแนวมาขโมยเงินแล้วหนี ล้มได้คืนสองเท่า', { money: 60 })]);
    foe('lantern', 'โคมหลงทาง', 'sky', 'spicy', 12, { hp: 125, atk: 15, cd: 30, range: 130, speed: 44, air: true, proj: 'ember', role: 'ranged' }, [A('ember', 'สะเก็ดไฟ', 'ยิงไฟใส่ ติดไหม้', { burn: 60 })]);
    foe('moth', 'มอดไฟ', 'sky', 'sweet', 3, { hp: 48, atk: 8, cd: 14, range: 34, speed: 68, air: true }, [A('gnaw', 'แทะโล่', 'กินโล่แล้วฟื้นเลือด ตีตัวมีโล่แรง 3 เท่า', { mult: 3 })]);
    foe('kite', 'ว่าวขาด', 'sky', 'sour', 14, { hp: 165, atk: 9, cd: 26, range: 42, speed: 56, air: true, role: 'support' }, [A('lift', 'หิ้วปลิว', 'หิ้วตัวหน้าสุดของเราไปทิ้งอีกเลนหรือข้างหลัง', { every: 130, back: 190, stun: 16 })]);
    foe('medic', 'หมอเงา', 'rite', 'sweet', 16, { hp: 150, atk: 24, cd: 34, range: 170, speed: 38, role: 'healer', proj: 'wisp' }, [A('mend', 'เย็บเงา', 'ฮีลพวกที่เจ็บที่สุด', { mult: 1.5 })]);
    foe('drummer', 'มือกลองผี', 'rite', 'spicy', 16, { hp: 190, atk: 12, cd: 30, range: 110, speed: 36, role: 'support', proj: 'beat' }, [A('drum', 'รัวกลอง', 'พวกใกล้ๆ เดินไวและตีแรงขึ้น', { range: 170, atk: 0.4, haste: 0.3 })]);
    foe('mirror', 'กระจกหลอน', 'rite', 'sour', 16, { hp: 180, atk: 14, cd: 24, range: 40, speed: 44, role: 'assassin' }, [A('copycat', 'สะท้อนร่าง', 'กลายเป็นตัวที่แพงที่สุดของเราที่อยู่ในสนาม', { pct: 0.85 })]);
    foe('weaver', 'ใยราตรี', 'rite', 'sour', 14, { hp: 145, atk: 13, cd: 34, range: 200, speed: 38, role: 'ranged', proj: 'web' }, [A('web', 'ใยรัด', 'ยิงใยตรึงอยู่กับที่ ครั้งต่อไปเล็งตัวแพงสุด', { every: 2, root: 34 })]);
    const ENEMY_IDS = Object.keys(E);

    // ---------- บอส 6 ----------
    // phases[i].moves: ใช้วนตามลำดับ · at = เข้าเฟสเมื่อเลือดเหลือเท่านี้
    const B = {};
    function boss(id, title, el, s, phases) {
        B[id] = Object.assign({ id: id, title: title, el: el, family: 'boss', role: 'siege', boss: true, bounty: 120, air: false, aa: true, both: false, armour: 4, kb: 1, wind: 12, splash: 60, proj: null, siege: 1, lanes: 'b', poise: 100, skills: [] }, s, { phases: phases });
    }
    const M = function (id, title, desc, every, tele, p) { return Object.assign({ id: id, title: title, desc: desc, every: every, tele: tele }, p || {}); };
    boss('scale', 'เจ๊ตาชั่งหลอน', 'sweet', { hp: 3600, atk: 46, cd: 40, range: 62, speed: 17 }, [
        { at: 1, title: 'ชั่งน้ำหนัก', moves: [M('weigh', 'ตุ้มถ่วง', 'ตุ้มยักษ์หล่นใส่แถวหน้าหรือแถวหลัง สลับกัน', 170, 34, { mult: 3.6, span: 170 })] },
        { at: 0.6, title: 'โกงตาชั่ง', open: 'shortchange', answer: 'cut', hint: 'ขัดก่อนผีล้วงกระเป๋าโผล่', moves: [M('weigh', 'ตุ้มถ่วง', 'ตุ้มยักษ์หล่นใส่แถวหน้าหรือแถวหลัง สลับกัน', 140, 30, { mult: 3.8, span: 180 }), M('shortchange', 'ทอนขาด', 'เรียกผีล้วงกระเป๋าพร้อมเงาจิ๋ว', 320, 24, { summon: [['thief', 3], ['shade', 4]] })] }
    ]);
    boss('mud', 'พญาเลนคลอง', 'sour', { hp: 4400, atk: 50, cd: 38, range: 66, speed: 20, lanes: 's' }, [
        { at: 1, title: 'ผุดจากเลน', moves: [M('dive', 'มุดเลน', 'ดำลงไปแล้วโผล่กลางกลุ่มเรา', 210, 36, { mult: 3.2, span: 190 })] },
        { at: 0.66, title: 'น้ำขึ้น', open: 'tidecall', answer: 'lane', hint: 'ขึ้นหลังคา หรือขัดก่อนน้ำมา', moves: [M('dive', 'มุดเลน', 'ดำลงไปแล้วโผล่กลางกลุ่มเรา', 200, 34, { mult: 3.4, span: 200 }), M('tidecall', 'เรียกน้ำ', 'น้ำท่วมถนนแล้วดูดพวกเราเข้าหา พญาเลนว่องไวและฟื้นเลือดจนน้ำลง ขึ้นหลังคา ตั้งรับ หรือทำให้เสียหลักเพื่อหยุดน้ำ', 380, 40, { dur: 150, haste: 0.8, regen: 0.009 })] },
        { at: 0.33, title: 'หิวโซ', open: 'swallow', answer: 'tank', hint: 'ให้ตัวถึกยืนหน้า หรือขัดก่อนโดนกลืน', moves: [M('swallow', 'เขมือบตัวหน้า', 'กลืนตัวหน้าสุดแล้วฟื้นเลือดและตีแรงขึ้นจนกว่าจะเสียหลัก ตัวใหญ่กลืนไม่ลง', 170, 30, { heal: 0.1 }), M('dive', 'มุดเลน', 'ดำลงไปแล้วโผล่กลางกลุ่มเรา', 190, 32, { mult: 3.6, span: 200 })] }
    ]);
    boss('cable', 'เจ้าแม่สายไฟ', 'spicy', { hp: 4000, atk: 34, cd: 34, range: 190, speed: 16, proj: 'spark', both: true, splash: 45 }, [
        { at: 1, title: 'ปล่อยกระแส', moves: [M('live', 'กระแสทั้งเลน', 'ไฟวิ่งทั้งเลน สลับถนนกับหลังคา', 190, 40, { mult: 3.2, span: 460, stun: 30 })] },
        { at: 0.6, title: 'ไฟเกิน', open: 'overload', answer: 'cut', hint: 'ขัดให้ทัน ไม่งั้นรถเข็นโดนหนัก', moves: [M('overload', 'ไฟเกิน', 'ชาร์จ 4 วินาที ถ้าไม่ทำให้เสียหลัก รถเข็นโดนหนัก', 420, 84, { cart: 0.22 }), M('live', 'กระแสทั้งเลน', 'ไฟวิ่งทั้งเลน สลับถนนกับหลังคา', 170, 36, { mult: 3.3, span: 480, stun: 30 }), M('spawn', 'โคมสายไฟ', 'เรียกโคมและว่าว', 400, 24, { summon: [['lantern', 2], ['kite', 1]] })] }
    ]);
    boss('loco', 'หัวรถจักรวิญญาณ', 'spicy', { hp: 5200, atk: 60, cd: 44, range: 64, speed: 18, armour: 12 }, [
        { at: 1, title: 'ออกจากชานชาลา', moves: [M('express', 'ด่วนพิเศษ', 'พุ่งทั้งเลนแล้วถอยกลับ ตัวชนหนักๆ หยุดได้', 250, 46, { mult: 3, stop: 1500 })] },
        { at: 0.66, title: 'หม้อไอน้ำเดือด', open: 'steamvent', answer: 'ice', hint: 'ยิงน้ำแข็งดับ หรือสั่งถอย', moves: [M('steamvent', 'พ่นไอน้ำ', 'เผารอบตัวเป็นเวลานาน ใช้น้ำแข็งดับได้', 260, 26, { span: 240, dur: 120, mult: 0.8 }), M('express', 'ด่วนพิเศษ', 'พุ่งทั้งเลนแล้วถอยกลับ ตัวชนหนักๆ หยุดได้', 240, 42, { mult: 3.2, stop: 1800 })] },
        { at: 0.33, title: 'ตกราง', open: 'passengers', answer: 'cut', hint: 'ขัดก่อนผู้โดยสารลงมาทั้งสองเลน', moves: [M('passengers', 'ผู้โดยสารลง', 'ปล่อยผู้โดยสารผีทั้งสองเลน', 280, 24, { summon: [['runner', 5], ['trolley', 2]] }), M('express', 'ด่วนพิเศษ', 'พุ่งทั้งเลนแล้วถอยกลับ ตัวชนหนักๆ หยุดได้', 170, 34, { mult: 3.4, stop: 2000 })] }
    ]);
    boss('manager', 'ผู้จัดการห้างร้าง', 'sweet', { hp: 4600, atk: 42, cd: 32, range: 150, speed: 17, proj: 'receipt', aa: true }, [
        { at: 1, title: 'เปิดห้าง', moves: [M('escalate', 'สลับชั้น', 'บันไดเลื่อนสลับเลนทุกตัวของเราในวง แล้วมึน', 210, 34, { span: 380, stun: 24, mult: 2.3 }), M('surge', 'ขึ้นราคา', 'การ์ดที่ใช้บ่อยสุดแพง 2 เท่า 12 วินาที', 330, 20, { dur: 240, mult: 2 })] },
        { at: 0.6, title: 'ล้างสต็อก', open: 'lockdown', answer: 'lane', hint: 'ลงตัวอีกเลน หรือขัดก่อนชั้นปิด', moves: [M('lockdown', 'ปิดชั้น', 'ปิดเลนที่เราคนเยอะ ลงตัวเพิ่มไม่ได้และโดนของหล่นใส่', 260, 38, { dur: 130, mult: 3.4, span: 420, stun: 24 }), M('escalate', 'สลับชั้น', 'บันไดเลื่อนสลับเลนทุกตัวของเราในวง แล้วมึน', 240, 32, { span: 420, stun: 28, mult: 1.9 }), M('mannequin', 'หุ่นโชว์', 'เรียกกระจกหลอนกับหม้อผีสิง', 360, 24, { summon: [['mirror', 2], ['pot', 1]] })] }
    ]);
    boss('night', 'เจ้ากรมราตรี', 'sour', { hp: 6400, atk: 56, cd: 38, range: 130, speed: 15, proj: 'void', both: true }, [
        { at: 1, title: 'เสื้อคลุมสามรส', moves: [M('nightfall', 'ราตรีถล่ม', 'ความมืดถล่มวงกว้างทั้งสองเลน โดนแล้วมึน', 230, 38, { mult: 4, span: 360 }), M('cloak', 'เปลี่ยนรส', 'เปลี่ยนธาตุ ธาตุที่ไม่ชนะทางตีเบาลงครึ่งหนึ่ง', 260, 20, {})] },
        { at: 0.66, title: 'กองทัพสะท้อน', open: 'army', answer: 'cut', hint: 'ขัดก่อนเงาของเราโผล่', moves: [M('army', 'กองทัพสะท้อน', 'เรียกเงาของสำรับเรา', 360, 30, { n: 4, pct: 0.85 }), M('nightfall', 'ราตรีถล่ม', 'ความมืดถล่มวงกว้างทั้งสองเลน โดนแล้วมึน', 210, 34, { mult: 3.6, span: 360 }), M('cloak', 'เปลี่ยนรส', 'เปลี่ยนธาตุ ธาตุที่ไม่ชนะทางตีเบาลงครึ่งหนึ่ง', 260, 20, {})] },
        { at: 0.3, title: 'หลุมราตรี', open: 'abyss', answer: 'hold', hint: 'สั่งตั้งรับ หรือขัดก่อนหลุมระเบิด', moves: [M('abyss', 'หลุมราตรี', 'ดูดทุกตัวเข้าหา แล้วระเบิด ตั้งรับจะทนแรงดูดได้', 250, 50, { pull: 4.2, mult: 4, span: 210 }), M('cloak', 'เปลี่ยนรส', 'เปลี่ยนธาตุ ธาตุที่ไม่ชนะทางตีเบาลงครึ่งหนึ่ง', 220, 20, {}), M('nightfall', 'ราตรีถล่ม', 'ความมืดถล่มวงกว้างทั้งสองเลน โดนแล้วมึน', 190, 32, { mult: 3.6, span: 360 })] }
    ]);
    const BOSS_IDS = Object.keys(B);
    /** เปลี่ยนเฟส: รอ wait แล้วขึ้นเตือนอย่างน้อย tele ระหว่างนี้รับดาเมจแค่ taken · หลอดเสียหลักเริ่มที่ poise และขึ้นเร็ว gain เท่า · กระสุนตรงตัว +shell */
    const GUARD = { meet: 240, max: 200, wait: 24, tele: 44, taken: 0.25, poise: 40, gain: 1.5, shell: 14 };

    // ---------- ปืนใหญ่รถเข็น ----------
    // มุม 8..76 องศา ทีละ 2 · sin/cos คูณ 10000 (ตาราง ไม่ใช้ตรีโกณตอนรัน)
    const AIM = {
        min: 8, max: 76, step: 2, powMin: 20, powMax: 100, gravity: 2.25, speed: 0.6, muzzleX: 24, muzzleY: 44,
        cos: [9903, 9848, 9781, 9703, 9613, 9511, 9397, 9272, 9135, 8988, 8829, 8660, 8480, 8290, 8090, 7880, 7660, 7431, 7193, 6947, 6691, 6428, 6157, 5878, 5592, 5299, 5000, 4695, 4384, 4067, 3746, 3420, 3090, 2756, 2419],
        sin: [1392, 1736, 2079, 2419, 2756, 3090, 3420, 3746, 4067, 4384, 4695, 5000, 5299, 5592, 5878, 6157, 6428, 6691, 6947, 7193, 7431, 7660, 7880, 8090, 8290, 8480, 8660, 8829, 8988, 9135, 9272, 9397, 9511, 9613, 9703]
    };
    const DISHES = {
        chilli: { id: 'chilli', title: 'พริกเผา', el: 'spicy', status: 'burn', dur: 90, dmg: 33, radius: 70, unlock: 0, desc: 'ไหม้ต่อเนื่อง' },
        ice: { id: 'ice', title: 'น้ำแข็งไส', el: 'sweet', status: 'chill', dur: 110, dmg: 40, radius: 90, unlock: 3, desc: 'เดินช้าตีช้า' },
        sticky: { id: 'sticky', title: 'ข้าวเหนียว', el: 'sweet', status: 'root', dur: 70, dmg: 42, radius: 76, unlock: 7, desc: 'ติดหนึบอยู่กับที่' },
        fishsauce: { id: 'fishsauce', title: 'น้ำปลา', el: 'sour', status: 'sauce', dur: 140, dmg: 46, radius: 85, unlock: 12, desc: 'เกราะหาย โดนแรงขึ้น' },
        lime: { id: 'lime', title: 'มะนาวโซดา', el: 'sour', status: 'wet', dur: 160, dmg: 40, radius: 88, kb: 95, unlock: 18, desc: 'เปียกและกระเด็นถอย' },
        durian: { id: 'durian', title: 'ทุเรียน', el: 'spicy', status: 'fear', dur: 44, dmg: 47, radius: 58, unlock: 26, desc: 'กลัวจนวิ่งหนี' }
    };
    const DISH_IDS = Object.keys(DISHES);
    /** จานที่ยิงต่อกันแล้วเกิดคอมโบ เรียงจากแนะนำที่สุด */
    const DISH_MATES = { chilli: ['ice', 'fishsauce', 'sticky'], ice: ['lime', 'chilli'], sticky: ['chilli', 'durian'], fishsauce: ['chilli'], lime: ['ice'], durian: ['sticky'] };
    const DISH_LEVEL_MAX = 5, DISH_PRICES = [60, 110, 180, 280];
    const SHOT = { max: 3, start: 1, reload: 120 }; // กระสุน 1 นัดทุก 6 วินาที

    // ---------- ท่าไม้ตายรถเข็น ----------
    const ABILITIES = {
        airhorn: { id: 'airhorn', title: 'แตรลม', cd: 42, unlock: 0, desc: 'ผลักศัตรูทุกตัวถอย และทำบอสเสียจังหวะ', kb: 210, poise: 45 },
        feast: { id: 'feast', title: 'อาหารมื้อใหญ่', cd: 50, unlock: 5, desc: 'ทุกตัวฟื้นเลือด 40% และล้างสถานะ', heal: 0.4 },
        neon: { id: 'neon', title: 'ป้ายไฟช็อต', cd: 48, unlock: 10, desc: 'ศัตรูทั้งสองเลนมึน 2.5 วินาที', stun: 50, poise: 30 },
        rush: { id: 'rush', title: 'ส่งด่วน', cd: 55, unlock: 16, desc: 'ทุกการ์ดพร้อมทันที และได้เงิน', money: 90 },
        thread: { id: 'thread', title: 'สายสิญจน์', cd: 60, unlock: 24, desc: '5 วินาที ไม่มีใครล้ม', dur: 100 },
        decoy: { id: 'decoy', title: 'หุ่นล่อ', cd: 45, unlock: 32, desc: 'วางหุ่นไล่กาขวางแนวหน้าทั้งสองเลน', hp: 340 }
    };
    const ABILITY_IDS = Object.keys(ABILITIES);

    // ---------- คำสั่งทั้งกลุ่ม ----------
    const ORDERS = ['march', 'charge', 'hold', 'retreat'];
    const ORDER = {
        march: { title: 'เดินหน้า' },
        charge: { title: 'บุก', speed: 1.4, atk: 1.25, taken: 1.3 },
        hold: { title: 'ตั้งรับ', taken: 0.7, range: 1.15 },
        retreat: { title: 'ถอย', speed: 1.7, taken: 0.85, heal: 0.0035 }
    };
    const ORDER_CD = 16;

    // ---------- กระเป๋าเงิน ----------
    const WALLET = {
        income: [7, 10, 13.5, 17.5, 22, 27], cap: [170, 240, 320, 420, 540, 700], price: [90, 160, 250, 360, 490], start: 80
    };
    /** อัปเกรดรถเข็นในศึก (คู่กับ WALLET: ช่องที่ n = เลเวล n+1) · hp เทียบเลเวล 1, reload ยิ่งน้อยยิ่งไว, gun = จำนวนนัดของปืนข้างต่อครั้ง */
    const CART = [
        { title: 'รถเข็นเก่า', desc: 'เริ่มต้น', hp: 0, reload: 1, gun: 0, gunEvery: 0, shots: 0 },
        { title: 'ล้อเสริมเหล็ก', desc: 'เลือดรถเข็น +20%', hp: 0.2, reload: 1, gun: 0, gunEvery: 0, shots: 0 },
        { title: 'เตาแก๊สคู่', desc: 'กระสุนเติมไวขึ้น 20%', hp: 0.2, reload: 0.8, gun: 0, gunEvery: 0, shots: 0 },
        { title: 'ปืนข้างรถ', desc: 'มีปืนยิงเองใส่ตัวที่เข้าใกล้', hp: 0.35, reload: 0.8, gun: 1, gunEvery: 18, shots: 0 },
        { title: 'กระทะสามใบ', desc: 'เก็บกระสุนได้เพิ่ม 1 นัด และเติมไวขึ้นอีก', hp: 0.5, reload: 0.65, gun: 1, gunEvery: 18, shots: 1 },
        { title: 'ป้อมตลาดโต้รุ่ง', desc: 'ปืนข้างยิงทีละ 2 นัด เลือดรถเข็น +80%', hp: 0.8, reload: 0.65, gun: 2, gunEvery: 15, shots: 1 }
    ];
    const CART_FIX = 0.08; // ทุกครั้งที่อัปเกรด ซ่อมรถเข็น 8% ด้วย
    const CART_GUN = { dmg: 13, range: 380 };
    const RAGE_MAX = 100; // พวกเราล้ม = ศัตรูอาฆาต เต็มหลอดมีตัวล้างแค้น

    // ---------- อะไหล่รถเข็น ----------
    const PARTS = {
        wheel: { id: 'wheel', title: 'ล้อเหล็ก', desc: 'เลือดรถเข็น +10%', step: 0.1 },
        gas: { id: 'gas', title: 'ถังแก๊ส', desc: 'เงินเริ่มต้น +12', step: 12 },
        sign: { id: 'sign', title: 'ป้ายไฟ', desc: 'เงินเข้าเร็วขึ้น 4%', step: 0.04 },
        barrel: { id: 'barrel', title: 'ลำกล้อง', desc: 'กระสุนเติมเร็วขึ้น 7%', step: 0.07 },
        pan: { id: 'pan', title: 'กระทะใหญ่', desc: 'กระสุนแรงขึ้น 10%', step: 0.1 },
        bell: { id: 'bell', title: 'กระดิ่ง', desc: 'ท่าไม้ตายพร้อมเร็วขึ้น 6%', step: 0.06 }
    };
    const PART_IDS = Object.keys(PARTS), PART_PRICES = [60, 120, 200, 300, 450];

    // ---------- ของขลัง (หอคอย) ----------
    // fx: ตัวคูณ (m) หรือบวก (a) ที่ soi-core รวมเข้า g.m · ที่ไม่ใช่ตัวเลขล้วนมี flag
    const R = {};
    function relic(id, title, desc, tier, fx) { R[id] = { id: id, title: title, desc: desc, tier: tier, fx: fx }; }
    relic('chilliOil', 'น้ำมันพริก', 'ไฟแรง 4 เท่า', 1, { burn: 4 });
    relic('iceBucket', 'ถังน้ำแข็ง', 'ตัวที่ช้าโดนแรงขึ้น 2 เท่า และช้านานขึ้น 60%', 1, { vsChill: 2, chillDur: 1.6 });
    relic('goldTooth', 'ฟันทอง', 'เงินเข้า +35% แต่พวกเราเลือดน้อยลง 12%', 1, { income: 1.35, hp: 0.88 });
    relic('brokenScale', 'ตาชั่งพัง', 'ค่าตัวลด 28% แต่คูลดาวน์นานขึ้น 15%', 1, { cost: 0.72, cool: 1.15 });
    relic('drumstick', 'ไม้กลอง', 'สั่งได้ทันทีไม่ต้องรอ บุกแรงขึ้นอีก 65%', 1, { orderCd: 0, charge: 1.65 });
    relic('oldShoe', 'รองเท้าข้างเดียว', 'เดินไวขึ้น 35% ตีเร็วขึ้น 35%', 1, { speed: 1.35, haste: 1.35 });
    relic('fishBone', 'ก้างปลา', 'ล้มแล้วได้เงินคืน 50%', 1, { refund: 0.5 });
    relic('luckyPaw', 'ตีนแมวนำโชค', 'ล้มศัตรูได้เงินเพิ่ม 9', 1, { bounty: 9 });
    relic('crackedMirror', 'กระจกร้าว', 'ลงตัวที่ 3 ได้แฝดฟรี แต่อาฆาตขึ้นไว 40%', 2, { twin: 3, rage: 1.4 });
    relic('firecracker', 'ประทัด', 'พวกเราล้มแล้วระเบิดแรงใส่ศัตรู', 1, { boom: 2 });
    relic('megaPan', 'กระทะยักษ์', 'กระสุนวงกว้าง +60% และแรงขึ้น 40%', 1, { shellRadius: 1.6, shell: 1.4 });
    relic('rapidWok', 'เตาแรงสูง', 'กระสุนเติมไวขึ้น 50% แต่เบาลง 10%', 1, { reload: 0.5, shell: 0.9 });
    relic('holyThread', 'ด้ายมงคล', 'ทุกตัวได้โล่ 45%', 1, { startShield: 0.45 });
    relic('bloodMoon', 'จันทร์แดง', 'ตีแรงขึ้น 55% แต่รถเข็นซ่อมไม่ได้', 2, { atk: 1.55, noRepair: 1 });
    relic('raincoat', 'เสื้อกันฝน', 'ไม่โดนน้ำ รถไฟ สายไฟ ความร้อน และไม่ติดสถานะ 60%', 1, { envproof: 1, resist: 0.6 });
    relic('thunderJar', 'โถฟ้าร้อง', 'ทุกคอมโบมีฟ้าผ่าแถม', 2, { comboBolt: 1 });
    relic('comboBook', 'สมุดสูตรลับ', 'คอมโบแรง 3.5 เท่า', 2, { combo: 3.5 });
    relic('featherFan', 'พัดขนนก', 'กระเด็นไกลขึ้น 2 เท่า และเจ็บตามระยะ', 1, { kb: 2, kbDmg: 0.7 });
    relic('thickShell', 'กระดองเก่า', 'ตั้งรับแล้วเจ็บน้อยลงอีกครึ่งหนึ่ง และฟื้นเลือด', 1, { holdCut: 0.5, holdHeal: 0.0022 });
    relic('nightPass', 'บัตรตลาดนัด', 'รับเงิน +220 ทันที หอคอยได้ทุกชั้น', 1, { floorMoney: 220 });
    relic('lonelyBowl', 'ชามเดียวดาย', 'มีไม่เกิน 4 ตัว ตีแรง +90% เจ็บน้อยลง 25%', 2, { lonely: 0.9 });
    relic('crowdDrum', 'กลองยาว', 'ตีแรงขึ้น 6% ต่อเพื่อนหนึ่งตัวในสนาม', 2, { crowd: 0.06 });
    relic('roofTile', 'กระเบื้องหลังคา', 'บนหลังคาตีแรง +100% บนถนน -10%', 1, { roofAtk: 2, streetAtk: 0.9 });
    relic('manhole', 'ฝาท่อ', 'บนถนนเจ็บน้อยลง 40% บนหลังคาเจ็บขึ้น 10%', 1, { streetTaken: 0.6, roofTaken: 1.1 });
    relic('spicyPaste', 'น้ำพริกเผา', 'ตัวเผ็ดตีแรง +85%', 1, { spicyAtk: 1.85 });
    relic('palmSugar', 'น้ำตาลปึก', 'ตัวหวานเลือดเป็น 2.2 เท่า', 1, { sweetHp: 2.2 });
    relic('limeCrate', 'ลังมะนาว', 'ตัวเปรี้ยวตีเร็ว +55%', 1, { sourHaste: 1.55 });
    relic('repairKit', 'กล่องช่าง', 'ซ่อมรถเข็น 40% ทันที หอคอยซ่อมทุกชั้น', 1, { repair: 0.4 });
    relic('coffeePot', 'หม้อกาแฟ', 'คูลดาวน์การ์ดสั้นลงครึ่งหนึ่ง ค่าตัวลด 18%', 1, { cool: 0.5, cost: 0.82 });
    relic('cursedCoin', 'เหรียญต้องสาป', 'เงินเข้า +70% แต่ศัตรูตีแรงขึ้น 20%', 2, { income: 1.7, foeAtk: 1.2 });
    relic('calmDoll', 'ตุ๊กตาใจเย็น', 'อาฆาตขึ้นช้าลงครึ่งหนึ่ง และตัวล้างแค้นอ่อนลง', 1, { rage: 0.5, avenger: 0.6 });
    relic('glassLadle', 'ทัพพีแก้ว', 'กระสุนแรง 4 เท่า แต่เก็บได้นัดเดียว', 2, { shell: 4, shots: 1 });
    relic('spareWheel', 'ล้ออะไหล่', 'รถเข็นพังครั้งแรก ลุกมาใหม่ 80%', 2, { revive: 0.8 });
    relic('twinGong', 'ฆ้องคู่', 'ท่าไม้ตายพร้อมไวขึ้น 65%', 1, { abilityCd: 0.35 });
    relic('vampireFang', 'เขี้ยวคืนเพ็ญ', 'ทุกตัวดูดเลือด 30%', 2, { lifesteal: 0.3 });
    relic('bigMenu', 'เมนูยักษ์', 'ทุกตัวใหญ่ขึ้น เลือด +45% ตี +30% แต่แพงขึ้น 10%', 2, { hp: 1.45, atk: 1.3, cost: 1.1 });
    const RELIC_IDS = Object.keys(R);
    const PICK_LATEST = [35, 80]; // วินาที: ยังตีไม่ถึงก็ได้เลือกแล้ว คนที่กำลังแพ้ต้องมีทางพลิก
    /** ตัวละครที่ทำสถานะได้เอง (ใช้เลือกของขลังให้เข้ากับสำรับ) */
    const STATUS_FROM = { burn: ['civet'], chill: ['dog', 'pigeon', 'monitor', 'mynah'], wet: ['otter', 'frog', 'monitor', 'betta', 'elephant'], root: ['gecko', 'buffalo'], stun: ['rooster', 'macaque', 'goat', 'elephant', 'buffalo'], kb: ['goat', 'monitor', 'crow', 'buffalo'], poison: ['cobra'], fear: ['bat', 'gecko'] };

    // ---------- กติกาพิเศษ (รายวัน / โหมดยาก) ----------
    const MODIFIERS = {
        rich: { title: 'ตลาดคึกคัก', desc: 'เงินเข้าไว 1.5 เท่า ศัตรูเลือดมากขึ้น 25%', fx: { income: 1.5, foeHp: 1.25 } },
        glass: { title: 'แก้วบาง', desc: 'ทุกฝ่ายตีแรงขึ้น 50%', fx: { atk: 1.5, foeAtk: 1.5 } },
        cannon: { title: 'ศึกปืนใหญ่', desc: 'กระสุนเติมไว 2 เท่า แต่ค่าตัวแพงขึ้น 20%', fx: { reload: 0.5, cost: 1.2 } },
        rush: { title: 'คืนเร่งด่วน', desc: 'ทุกฝ่ายเดินไวขึ้น 35%', fx: { speed: 1.35, foeSpeed: 1.35 } },
        grudge: { title: 'คืนอาฆาต', desc: 'อาฆาตขึ้นไว 2 เท่า แต่พวกเราเลือด +20%', fx: { rage: 2, hp: 1.2 } },
        chain: { title: 'คืนคอมโบ', desc: 'คอมโบแรง 2.5 เท่า ตีธรรมดาเบาลง 12%', fx: { combo: 2.5, atk: 0.88 } },
        frugal: { title: 'ข้าวยากหมากแพง', desc: 'เงินเข้าช้าลง 25% แต่ล้มศัตรูได้เงินเพิ่ม 5', fx: { income: 0.75, bounty: 5 } },
        armoured: { title: 'ผีใส่เกราะ', desc: 'ศัตรูทุกตัวมีเกราะเพิ่ม 5', fx: { foeArmour: 5 } }
    };
    const MODIFIER_IDS = Object.keys(MODIFIERS);

    /** ลูกเล่นของด่าน — ค่าที่ใช้จริงอยู่ในข้อมูลด่าน */
    const TWISTS = {
        rain: { title: 'ฝนตก', desc: 'ทุกตัวเปียก ไฟดับไว ตัวที่ไม่ใช่ชาวคลองเดินช้าบนถนน' },
        tide: { title: 'น้ำขึ้น', desc: 'น้ำท่วมถนนเป็นช่วง ตัวบนถนนถูกพัด' },
        train: { title: 'รถไฟผ่าน', desc: 'รถไฟตัดถนน ทับทุกฝ่าย ล่อศัตรูไปให้ทับได้' },
        dark: { title: 'ไฟดับ', desc: 'ผีในที่มืดโดนแค่ครึ่งเดียวและตัวยิงไกลมองไม่เห็น ยิงรถเข็นส่องไฟหรือเผาให้ติดไฟ ผีที่สว่างโดนแรงขึ้น' },
        stalls: { title: 'แผงเลื่อน', desc: 'แผงขายของเลื่อนไปมา บังกระสุนทั้งสองฝ่าย' },
        escort: { title: 'คุ้มกันรถเข็น', desc: 'พารถเข็นลูกน้องไปให้ถึงฝั่งโน้น' },
        twoside: { title: 'โดนล้อม', desc: 'ศัตรูมาจากข้างหลังด้วย' },
        bossrush: { title: 'บอสมาเป็นชุด', desc: 'หลายบอสต่อกัน' },
        puzzle: { title: 'สำรับปริศนา', desc: 'ใช้สำรับที่กำหนดเท่านั้น' },
        noincome: { title: 'เงินก้อนเดียว', desc: 'ไม่มีเงินเข้า ต้องใช้ให้คุ้ม' },
        wind: { title: 'ลมแรง', desc: 'ดูธงลม: ลมสวนพัดตัวบนหลังคาและตัวบินถอย ตั้งรับไว้จะไม่ปลิว ลมส่งทำให้เดินไวและยิงไกลขึ้น' },
        wires: { title: 'สายไฟรั่ว', desc: 'หลังคาช่วงหนึ่งไฟช็อตเป็นจังหวะ ยิงรถเข็นใส่สายตอนผีอยู่ข้างใต้ ช็อตทันทีและแรงกว่า' },
        shrine: { title: 'ยึดกลางซอย', desc: 'ใครยึดจุดกลางได้เงินและพลัง' },
        escalator: { title: 'บันไดเลื่อน', desc: 'จุดกลางพาขึ้นลงสลับเลน' },
        sale: { title: 'ป้ายลดราคา', desc: 'การ์ดหนึ่งใบลดครึ่งราคา อีกใบแพงขึ้น เปลี่ยนเรื่อยๆ' },
        heat: { title: 'ร้อนระอุ', desc: 'บนหลังคาร้อนเสียเลือด ไฟไหม้นานขึ้น' },
        outpost: { title: 'ด่านหน้า', desc: 'ป้อมขวางถนนและแจกโล่ให้ศัตรูรอบๆ รีบพังก่อน' },
        survive: { title: 'ยันถึงเช้า', desc: 'ไม่ต้องตีฐาน แค่รอดถึงเช้า' },
        reflect: { title: 'เงาสะท้อน', desc: 'ลงตัวที่ 4 ฝั่งโน้นได้เงาของตัวนั้นด้วย' },
        dawnrush: { title: 'ก่อนตลาดวาย', desc: 'ยิ่งใกล้เช้า ศัตรูยิ่งเร่ง ฐานซ่อมตัวเองได้ ต้องชนะก่อนหมดเวลา' }
    };

    return {
        HZ, FIELD, ROOF_Y, AIR_Y, ELEMENTS, ELEMENT_IDS, ROLES, STATUSES, COMBOS, CLANS, UNITS: U, UNIT_IDS, SLOTS, CASTS, CAST_GOLD, CAST_RATE, MINIONS, LEVEL_MAX, EVO1_LEVEL, EVO2_LEVEL,
        LEVEL_STEP, EVO_STAT, LEVEL_PRICES, EVO1_PRICE, EVO2_PRICE, BRANCH_SWAP_PRICE, FAMILIES, ENEMIES: E, ENEMY_IDS, BOSSES: B, BOSS_IDS, GUARD, AIM, DISHES, DISH_IDS, DISH_MATES,
        DISH_LEVEL_MAX, DISH_PRICES, SHOT, ABILITIES, ABILITY_IDS, ORDERS, ORDER, ORDER_CD, WALLET, RAGE_MAX, PARTS, PART_IDS, PART_PRICES, RELICS: R, RELIC_IDS, STATUS_FROM, PICK_LATEST,
        CART, CART_FIX, CART_GUN, MODIFIERS, MODIFIER_IDS, TWISTS, DECK_SIZE: 6, STAGES_PER_DISTRICT: 10
    };
});

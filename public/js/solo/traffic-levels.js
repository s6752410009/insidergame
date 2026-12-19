/**
 * สี่แยกวุ่นวาย — ด่าน 40 ด่าน (5 ย่าน ย่านละ 8) + ผังเมืองโหมดไม่รู้จบ
 *
 * rates = คันต่อนาทีของแต่ละทางเข้า ('*' = ค่าเริ่มต้น) · mix = น้ำหนักประเภทรถ · turn = โอกาสเลี้ยว
 * bias = ปลายทางที่คนไปเยอะเป็นพิเศษ
 * wave = [[วินาทีที่เริ่ม, ตัวคูณความหนาแน่น]] · peds = คนข้ามต่อนาที · always = สภาพอากาศตลอดด่าน
 * load = ตัวคูณความหนาแน่นทั้งด่าน (ค่าจากการปรับสมดุล) · full = เล่นจนหมดเวลาแล้วค่อยนับเป้า
 * goal = เงื่อนไขผ่าน (ดาวแรก) · stars = เป้าดาวที่ 2 และ 3 · teach = สิ่งใหม่ของด่าน (UI โชว์เป็นไอคอน)
 * ตัวเลขปรับจากผลของ scripts/traffic-autoplayer.js
 */
(function (root, factory) {
    const api = factory();
    if (typeof module === 'object' && module.exports) module.exports = api;
    else root.TrafficLevels = api;
})(typeof self !== 'undefined' ? self : this, function () {
    'use strict';

    const DISTRICTS = [
        { id: 1, title: 'ย่านเมืองเก่า', need: 0 },
        { id: 2, title: 'ย่านกลางคืน', need: 12 },
        { id: 3, title: 'ย่านริมน้ำ', need: 27 },
        { id: 4, title: 'ย่านงานวัด', need: 43 },
        { id: 5, title: 'ศูนย์กลางมหานคร', need: 60 }
    ];

    const X4 = ['A.N', 'A.E', 'A.S', 'A.W'];
    const one = function (extra) { return { nodes: { A: Object.assign({ x: 180, y: 260 }, extra) }, edges: X4 }; };
    /** ตาราง 2x2 · o = ตั้งค่าเพิ่มรายแยก */
    const grid4 = function (o) {
        o = o || {};
        const at = { A: { x: 100, y: 150 }, B: { x: 260, y: 150 }, C: { x: 100, y: 370 }, D: { x: 260, y: 370 } };
        Object.keys(o).forEach(function (k) { Object.assign(at[k], o[k]); });
        return { nodes: at, links: ['A-B', 'A-C', 'B-D', 'C-D'], edges: ['A.N', 'A.W', 'B.N', 'B.E', 'C.W', 'C.S', 'D.E', 'D.S'] };
    };

    const LEVELS = [
        // ---------- ย่าน 1: เมืองเก่า ----------
        { id: '1-1', name: 'ไฟแดงดวงแรก', teach: 'tap', map: one(), time: 80, load: 1, patience: 1.2, rates: { '*': 8 }, mix: { car: 1 }, turn: 0,
            goal: { type: 'clear', n: 24 }, stars: [{ type: 'hearts', n: 3 }, { type: 'combo', n: 12 }] },
        { id: '1-2', name: 'สามแยกเลี้ยวไปไหน', teach: 'turns', map: { nodes: { A: { x: 180, y: 260 } }, edges: ['A.N', 'A.S', 'A.W'] }, time: 85, load: 1.15, patience: 1.2, rates: { 'A.N': 10, 'A.S': 10, 'A.W': 12 }, mix: { car: 1 }, turn: 1,
            goal: { type: 'clear', n: 28 }, stars: [{ type: 'hearts', n: 3 }, { type: 'combo', n: 12 }] },
        { id: '1-3', name: 'สองแยกติดกัน', teach: 'spillback', map: { nodes: { A: { x: 100, y: 260 }, B: { x: 260, y: 260 } }, links: ['A-B'], edges: ['A.N', 'A.S', 'A.W', 'B.N', 'B.S', 'B.E'] }, time: 90, load: 1.2, patience: 1.1, rates: { '*': 7, 'A.W': 9, 'B.E': 9 }, mix: { car: 1 }, turn: 0.3,
            goal: { type: 'clear', n: 42 }, stars: [{ type: 'nocrash' }, { type: 'combo', n: 16 }] },
        { id: '1-4', name: 'มอไซค์ซอกแซก', teach: 'moto', map: one(), time: 85, load: 1.5, patience: 0.85, rates: { '*': 13 }, mix: { car: 4, moto: 6 }, turn: 0.35, wave: [[0, 1], [30, 1.3], [50, 0.9]],
            goal: { type: 'survive' }, stars: [{ type: 'hearts', n: 3 }, { type: 'score', n: 2200 }] },
        { id: '1-5', name: 'ทางม้าลายหน้าตลาด', teach: 'crossing', map: { nodes: { A: { x: 180, y: 160 }, P: { x: 180, y: 350, t: 'p' } }, links: ['A-P'], edges: ['A.N', 'A.E', 'A.W', 'P.S'] }, time: 90, load: 1.5, patience: 0.85, rates: { '*': 9 }, mix: { car: 4, moto: 2 }, turn: 0.5, peds: 24,
            goal: { type: 'peds', n: 26 }, stars: [{ type: 'hearts', n: 3 }, { type: 'combo', n: 18 }] },
        { id: '1-6', name: 'ตุ๊กตุ๊กรับคนข้างทาง', teach: 'tuktuk', map: { nodes: { A: { x: 180, y: 150 }, B: { x: 180, y: 370 } }, links: ['A-B'], edges: ['A.N', 'A.E', 'A.W', 'B.W', 'B.E', 'B.S'] }, time: 90, load: 1.6, patience: 0.75, rates: { '*': 8 }, mix: { car: 4, moto: 2, tuktuk: 4 }, turn: 0.35,
            events: [{ t: 'market', at: 35, dur: 25, on: 'A.N' }], goal: { type: 'clear', n: 52 }, stars: [{ type: 'calm' }, { type: 'score', n: 1400 }] },
        { id: '1-7', name: 'รถพยาบาลมาแล้ว', teach: 'ambulance', map: { nodes: { A: { x: 100, y: 180 }, B: { x: 260, y: 180 }, C: { x: 260, y: 360 } }, links: ['A-B', 'B-C'], edges: ['A.N', 'A.W', 'A.S', 'B.N', 'B.E', 'C.E', 'C.S'] }, time: 95, load: 1.5, patience: 0.8, rates: { '*': 5.5 }, mix: { car: 5, moto: 2, tuktuk: 1 }, turn: 0.35,
            events: [{ t: 'ambulance', at: 18, on: 'A.W' }, { t: 'ambulance', at: 42, on: 'C.S' }, { t: 'ambulance', at: 66, on: 'B.E' }], goal: { type: 'ambulances', n: 3 }, stars: [{ type: 'hearts', n: 3 }, { type: 'score', n: 2300 }] },
        { id: '1-8', name: 'ขบวนรถไฟชนเวลา', teach: 'train', boss: true, map: { nodes: { A: { x: 100, y: 130 }, B: { x: 260, y: 130 }, L1: { x: 100, y: 270, t: 'l' }, L2: { x: 260, y: 270, t: 'l' }, C: { x: 100, y: 400 }, D: { x: 260, y: 400 } }, links: ['A-B', 'A-L1', 'L1-C', 'B-L2', 'L2-D', 'C-D'], edges: ['A.W', 'B.E', 'A.N', 'B.N', 'C.W', 'D.E', 'C.S', 'D.S'], rails: [{ y: 270, nodes: ['L1', 'L2'] }] },
            time: 105, load: 1.2, patience: 0.9, rates: { '*': 4.6 }, mix: { car: 5, moto: 2, tuktuk: 1, songthaew: 1 }, turn: 0.3,
            events: [{ t: 'train', at: 16, on: 'L1' }, { t: 'train', at: 36, on: 'L1' }, { t: 'train', at: 54, on: 'L1' }, { t: 'ambulance', at: 60, on: 'A.N' }, { t: 'train', at: 70, on: 'L1' }, { t: 'train', at: 84, on: 'L1' }],
            goal: { type: 'survive' }, stars: [{ type: 'trains', n: 5 }, { type: 'score', n: 4500 }] },

        // ---------- ย่าน 2: กลางคืน ----------
        { id: '2-1', name: 'ไฟหน้าในความมืด', teach: 'night', map: { nodes: { A: { x: 120, y: 160 }, B: { x: 120, y: 360 }, C: { x: 260, y: 360 } }, links: ['A-B', 'B-C'], edges: ['A.N', 'A.W', 'B.W', 'B.S', 'C.N', 'C.S', 'C.E'] }, always: ['night'], time: 90, load: 1.7, patience: 0.6, rates: { '*': 6 }, mix: { car: 5, moto: 2, songthaew: 3 }, turn: 0.35,
            goal: { type: 'clear', n: 56 }, stars: [{ type: 'hearts', n: 3 }, { type: 'combo', n: 16 }] },
        { id: '2-2', name: 'รถเมล์เที่ยวสุดท้าย', teach: 'buslane', map: { nodes: { A: { x: 180, y: 150 }, B: { x: 180, y: 370 } }, links: [{ l: 'A-B', bus: true }], edges: [{ e: 'A.N', bus: true }, { e: 'B.S', bus: true }, 'A.W', 'A.E', 'B.W', 'B.E'] }, always: ['night'], time: 95, load: 1.15, patience: 0.65, rates: { '*': 8, 'A.N': 12, 'B.S': 12 }, mix: { car: 6, bus: 3 }, turn: 0.35,
            goal: { type: 'buses', n: 12 }, stars: [{ type: 'nocrash' }, { type: 'score', n: 1500 }] },
        { id: '2-3', name: 'เลี้ยวขวารอไฟ', teach: 'turn3', map: { nodes: { A: { x: 180, y: 260, t: 't3', main: 'NS' } }, edges: X4 }, time: 95, load: 1.5, patience: 0.65, rates: { 'A.N': 13, 'A.S': 13, 'A.E': 8, 'A.W': 8 }, mix: { car: 6, moto: 2, bus: 1 }, turn: 1.1,
            goal: { type: 'clear', n: 46 }, stars: [{ type: 'calm' }, { type: 'combo', n: 9 }] },
        { id: '2-4', name: 'ไฟดับทั้งแยก', teach: 'powercut', map: { nodes: { A: { x: 180, y: 110 }, B: { x: 180, y: 260 }, C: { x: 180, y: 410 } }, links: ['A-B', 'B-C'], edges: ['A.N', 'A.W', 'A.E', 'B.W', 'B.E', 'C.W', 'C.E', 'C.S'] }, always: ['night'], time: 95, load: 1.2, patience: 0.75, rates: { '*': 6 }, mix: { car: 5, moto: 3, songthaew: 1 }, turn: 0.35,
            events: [{ t: 'powercut', at: 20, on: 'B' }, { t: 'powercut', at: 45, on: 'A' }, { t: 'powercut', at: 49, on: 'C' }, { t: 'powercut', at: 72, on: 'B' }], goal: { type: 'survive' }, stars: [{ type: 'nocrash' }, { type: 'score', n: 2600 }] },
        { id: '2-5', name: 'ไรเดอร์หิวข้าว', teach: 'delivery', map: { nodes: { A: { x: 100, y: 260 }, B: { x: 260, y: 260 }, P: { x: 260, y: 400, t: 'p' } }, links: ['A-B', 'B-P'], edges: ['A.N', 'A.S', 'A.W', 'B.N', 'B.E', 'P.S'] }, time: 90, load: 1.5, patience: 0.65, rates: { '*': 8 }, mix: { car: 4, delivery: 4, moto: 1 }, turn: 0.4, peds: 12,
            events: [{ t: 'market', at: 48, dur: 22, on: 'A.W' }], goal: { type: 'delivery', n: 28 }, stars: [{ type: 'calm' }, { type: 'score', n: 1700 }] },
        { id: '2-6', name: 'วงเวียนน้ำพุ', teach: 'roundabout', map: { nodes: { R: { x: 180, y: 220, t: 'r' }, G1: { x: 180, y: 120, t: 'g', phase: 1 }, G2: { x: 80, y: 220, t: 'g', phase: 1 }, G3: { x: 280, y: 220, t: 'g', phase: 1 }, A: { x: 180, y: 380 } }, links: ['R-G1', 'R-G2', 'R-G3', 'R-A'], edges: ['G1.N', 'G2.W', 'G3.E', 'A.W', 'A.E', 'A.S'] }, time: 90, load: 1.6, patience: 0.6, bias: { 'A.S': 5 }, rates: { 'G1.N': 16, 'G2.W': 8, 'G3.E': 8, 'A.W': 8, 'A.E': 8, 'A.S': 5 }, mix: { car: 5, moto: 2, tuktuk: 1 }, turn: 0.9,
            wave: [[0, 1], [35, 1.2], [60, 1]], goal: { type: 'clear', n: 62 }, stars: [{ type: 'hearts', n: 3 }, { type: 'combo', n: 14 }] },
        { id: '2-7', full: true, name: 'ไล่ล่ากลางดึก', teach: 'chase', map: { nodes: { A: { x: 100, y: 130 }, B: { x: 100, y: 270 }, C: { x: 260, y: 270 }, D: { x: 260, y: 410 } }, links: ['A-B', 'B-C', 'C-D'], edges: ['A.N', 'A.W', 'A.E', 'B.W', 'B.S', 'C.E', 'D.E', 'D.S'] }, always: ['night'], time: 95, load: 1.1, patience: 0.7, rates: { '*': 4.8 }, mix: { car: 5, moto: 2, bus: 1 }, turn: 0.3,
            events: [{ t: 'chase', at: 20, on: 'A.N' }, { t: 'chase', at: 46, on: 'C.E' }, { t: 'chase', at: 72, on: 'D.S' }], goal: { type: 'chases', n: 2 }, stars: [{ type: 'chases', n: 3 }, { type: 'nocrash' }] },
        { id: '2-8', name: 'คืนบอลเลิกทั้งสนาม', teach: 'stadium', boss: true, map: grid4({ B: { scramble: true } }), always: ['night'], time: 115, load: 1.3, patience: 0.65, rates: { '*': 4.8 }, mix: { car: 5, moto: 3, bus: 1, songthaew: 1 }, turn: 0.3, peds: 14,
            events: [{ t: 'surge', at: 20, on: 'B.N', dur: 12 }, { t: 'crowd', at: 34, on: 'B', n: 14 }, { t: 'surge', at: 48, on: 'C.W', dur: 12 }, { t: 'powercut', at: 64, on: 'C' }, { t: 'surge', at: 76, on: 'B.E', dur: 14 }, { t: 'crowd', at: 80, on: 'B', n: 16 }, { t: 'chase', at: 98, on: 'A.W' }],
            goal: { type: 'survive' }, stars: [{ type: 'peds', n: 52 }, { type: 'score', n: 4500 }] },

        // ---------- ย่าน 3: ริมน้ำ ----------
        { id: '3-1', name: 'รถบรรทุกกับฝนแรก', teach: 'truck+rain', map: { nodes: { A: { x: 100, y: 260 }, B: { x: 260, y: 260 } }, links: ['A-B'], edges: ['A.N', 'A.S', 'A.W', 'B.N', 'B.S', 'B.E'] }, time: 95, load: 1.3, patience: 0.7, rates: { '*': 7 }, mix: { car: 5, truck: 3, moto: 1 }, turn: 0.3,
            events: [{ t: 'rain', at: 22, dur: 28 }, { t: 'rain', at: 68, dur: 27 }], goal: { type: 'clear', n: 50 }, stars: [{ type: 'nocrash' }, { type: 'score', n: 1800 }] },
        { id: '3-2', name: 'สะพานเลนเดียว', teach: 'onelane', map: { nodes: { O: { x: 180, y: 220, t: 'o' }, A: { x: 180, y: 380 } }, links: ['O-A'], edges: ['O.N', 'A.W', 'A.E', 'A.S'], rivers: [{ y: 220, w: 52, nodes: ['O'] }] }, time: 95, load: 1.6, patience: 0.6, rates: { 'O.N': 11, 'A.S': 8, 'A.W': 7, 'A.E': 7 }, mix: { car: 5, moto: 2, songthaew: 1 }, turn: 0.6,
            goal: { type: 'clear', n: 40 }, stars: [{ type: 'nocrash' }, { type: 'taps', n: 26 }] },
        { id: '3-3', name: 'สะพานเปิดรอเรือ', teach: 'drawbridge', map: { nodes: { A: { x: 180, y: 130 }, B1: { x: 180, y: 260, t: 'b' }, C: { x: 180, y: 390 } }, links: ['A-B1', 'B1-C'], edges: ['A.N', 'A.W', 'A.E', 'C.W', 'C.E', 'C.S'], rivers: [{ y: 260, w: 40, nodes: ['B1'] }] }, time: 100, load: 1.5, patience: 0.65, rates: { '*': 6.5 }, mix: { car: 5, moto: 2, bus: 1 }, turn: 0.4,
            events: [{ t: 'boat', at: 14, on: 'B1' }, { t: 'boat', at: 36, on: 'B1' }, { t: 'boat', at: 41, on: 'B1' }, { t: 'boat', at: 62, on: 'B1' }, { t: 'boat', at: 74, on: 'B1' }], goal: { type: 'boats', n: 5 }, stars: [{ type: 'hearts', n: 3 }, { type: 'score', n: 2500 }] },
        { id: '3-4', name: 'น้ำท่วมครึ่งเมือง', teach: 'flood', map: grid4(), time: 100, load: 1.7, patience: 0.5, rates: { '*': 5.2 }, mix: { car: 5, moto: 3, tuktuk: 1 }, turn: 0.5,
            events: [{ t: 'flood', at: 15, dur: 24, on: 'B.W' }, { t: 'flood', at: 40, dur: 24, on: 'C.N' }, { t: 'flood', at: 64, dur: 26, on: 'D.W' }, { t: 'flood', at: 68, dur: 22, on: 'A.E' }], goal: { type: 'survive' }, stars: [{ type: 'calm' }, { type: 'score', n: 3000 }] },
        { id: '3-5', name: 'รถพ่วงเบรกไม่อยู่', teach: 'greenwave', map: { nodes: { A: { x: 180, y: 110 }, B: { x: 180, y: 260 }, C: { x: 180, y: 410 } }, links: ['A-B', 'B-C'], edges: ['A.N', 'A.W', 'A.E', 'B.W', 'B.E', 'C.W', 'C.E', 'C.S'] }, always: ['rain'], time: 95, load: 1.15, patience: 0.55, rates: { '*': 4.5, 'A.N': 10, 'C.S': 10 }, mix: { car: 4, truck: 4 }, turn: 0.12,
            goal: { type: 'clear', n: 46 }, stars: [{ type: 'waves', n: 5 }, { type: 'nocrash' }] },
        { id: '3-6', name: 'เรือกับรถไฟแย่งคิว', teach: 'boat+train', map: { nodes: { B1: { x: 180, y: 150, t: 'b' }, A: { x: 180, y: 270 }, L1: { x: 180, y: 390, t: 'l' } }, links: ['B1-A', 'A-L1'], edges: ['B1.N', 'A.W', 'A.E', 'L1.S'], rails: [{ y: 390, nodes: ['L1'] }], rivers: [{ y: 150, w: 40, nodes: ['B1'] }] }, time: 100, load: 1.2, patience: 0.7, rates: { '*': 9 }, mix: { car: 5, moto: 2, tuktuk: 1 }, turn: 0.45,
            events: [{ t: 'boat', at: 12, on: 'B1' }, { t: 'train', at: 25, on: 'L1' }, { t: 'boat', at: 40, on: 'B1' }, { t: 'train', at: 46, on: 'L1' }, { t: 'boat', at: 62, on: 'B1' }, { t: 'train', at: 64, on: 'L1' }, { t: 'train', at: 82, on: 'L1' }, { t: 'boat', at: 84, on: 'B1' }], goal: { type: 'survive' }, stars: [{ type: 'trains', n: 4 }, { type: 'score', n: 2700 }] },
        { id: '3-7', full: true, name: 'กู้ภัยฝ่าสะพานแคบ', teach: 'rescue', map: { nodes: { A: { x: 100, y: 130 }, O: { x: 100, y: 270, t: 'o' }, C: { x: 100, y: 410 }, B: { x: 260, y: 130 }, D: { x: 260, y: 410 } }, links: ['A-O', 'O-C', 'A-B', 'C-D'], edges: ['A.N', 'A.W', 'B.N', 'B.E', 'C.W', 'C.S', 'D.E', 'D.S'], rivers: [{ y: 270, w: 52, nodes: ['O'] }] }, time: 105, load: 1.4, patience: 0.55, rates: { '*': 3.8 }, mix: { car: 5, moto: 2, truck: 1 }, turn: 0.4,
            events: [{ t: 'ambulance', at: 16, on: 'A.N', to: 'C.S', due: 26 }, { t: 'rain', at: 34, dur: 40 }, { t: 'ambulance', at: 42, on: 'D.E', to: 'A.W', due: 34 }, { t: 'ambulance', at: 68, on: 'B.E', to: 'C.S', due: 34 }], goal: { type: 'ambulances', n: 2 }, stars: [{ type: 'ambulances', n: 3 }, { type: 'nocrash' }] },
        { id: '3-8', name: 'น้ำหลากเข้าเมือง', teach: 'floodboss', boss: true, map: { nodes: { A: { x: 100, y: 120 }, B: { x: 260, y: 120 }, B1: { x: 100, y: 260, t: 'b' }, O: { x: 260, y: 260, t: 'o' }, C: { x: 100, y: 400 }, D: { x: 260, y: 400 } }, links: ['A-B', 'A-B1', 'B1-C', 'B-O', 'O-D', 'C-D'], edges: ['A.N', 'A.W', 'B.N', 'B.E', 'C.W', 'C.S', 'D.E', 'D.S'], rivers: [{ y: 260, w: 44, nodes: ['B1', 'O'] }] }, time: 115, load: 1.5, patience: 0.55, rates: { '*': 4 }, mix: { car: 5, moto: 2, truck: 1, songthaew: 1 }, turn: 0.4,
            events: [{ t: 'boat', at: 14, on: 'B1' }, { t: 'rain', at: 26, dur: 88 }, { t: 'flood', at: 34, dur: 26, on: 'A.E' }, { t: 'boat', at: 44, on: 'B1' }, { t: 'breakdown', at: 56 }, { t: 'flood', at: 68, dur: 26, on: 'D.W' }, { t: 'ambulance', at: 76, on: 'C.W', due: 32 }, { t: 'boat', at: 88, on: 'B1' }], goal: { type: 'survive' }, stars: [{ type: 'boats', n: 3 }, { type: 'score', n: 4500 }] },

        // ---------- ย่าน 4: งานวัด ----------
        { id: '4-1', name: 'รถไอติมใจดี', teach: 'icecream', map: { nodes: { A: { x: 180, y: 150 }, B: { x: 180, y: 370 } }, links: ['A-B'], edges: ['A.N', 'A.E', 'A.W', 'B.W', 'B.E', 'B.S'] }, time: 95, load: 1.5, patience: 0.45, rates: { '*': 8.5 }, mix: { car: 5, moto: 2, delivery: 1 }, turn: 0.3,
            events: [{ t: 'icecream', at: 12, on: 'A.N', to: 'B.S' }, { t: 'icecream', at: 34, on: 'B.S', to: 'A.N' }, { t: 'icecream', at: 56, on: 'A.N', to: 'B.S' }, { t: 'icecream', at: 74, on: 'B.W' }], goal: { type: 'clear', n: 60 }, stars: [{ type: 'calm' }, { type: 'score', n: 1600 }] },
        { id: '4-2', name: 'มือใหม่หัดขับ', teach: 'learner', map: { nodes: { A: { x: 180, y: 260, t: 't3', main: 'EW' } }, edges: X4 }, time: 95, load: 1, patience: 0.9, rates: { 'A.N': 8, 'A.S': 8, 'A.E': 10, 'A.W': 10 }, mix: { car: 4, learner: 4, moto: 1 }, turn: 1,
            goal: { type: 'survive' }, stars: [{ type: 'calm' }, { type: 'score', n: 1000 }] },
        { id: '4-3', name: 'โรงเรียนเลิกแล้ว', teach: 'scramble', map: { nodes: { A: { x: 180, y: 160, scramble: true }, P: { x: 180, y: 360, t: 'p' } }, links: ['A-P'], edges: ['A.N', 'A.E', 'A.W', 'P.S'] }, time: 100, load: 1.1, patience: 0.75, rates: { '*': 9 }, mix: { car: 5, songthaew: 2, moto: 2 }, turn: 0.45, peds: 13,
            events: [{ t: 'school', at: 25, dur: 22 }, { t: 'crowd', at: 58, on: 'A', n: 14 }, { t: 'school', at: 72, dur: 22 }], goal: { type: 'peds', n: 60 }, stars: [{ type: 'hearts', n: 3 }, { type: 'score', n: 950 }] },
        { id: '4-4', name: 'ซ่อมถนนหน้าวัด', teach: 'roadworks', map: { nodes: { A: { x: 100, y: 260 }, B: { x: 260, y: 260 } }, links: ['A-B'], edges: ['A.N', 'A.S', 'A.W', 'B.N', 'B.S', 'B.E'] }, time: 95, load: 1.7, patience: 0.5, rates: { '*': 7 }, mix: { car: 5, moto: 2, truck: 1 }, turn: 0.35,
            events: [{ t: 'roadworks', at: 12, dur: 34, on: 'B.W' }, { t: 'roadworks', at: 34, dur: 28, on: 'A.N' }, { t: 'roadworks', at: 64, dur: 30, on: 'A.E' }, { t: 'roadworks', at: 66, dur: 28, on: 'B.S' }], goal: { type: 'clear', n: 50 }, stars: [{ type: 'calm' }, { type: 'taps', n: 29 }] },
        { id: '4-5', full: true, name: 'ขบวนแห่เล็ก', teach: 'parade', map: { nodes: { A: { x: 180, y: 110 }, B: { x: 180, y: 260 }, C: { x: 180, y: 410 } }, links: ['A-B', 'B-C'], edges: ['A.N', 'A.W', 'A.E', 'B.W', 'B.E', 'C.W', 'C.E', 'C.S'] }, time: 100, load: 1.5, patience: 0.55, rates: { '*': 5 }, mix: { car: 5, moto: 2, tuktuk: 2 }, turn: 0.3,
            events: [{ t: 'parade', at: 16, on: 'A.N', to: 'C.S', n: 4 }, { t: 'parade', at: 50, on: 'C.S', to: 'A.N', n: 6 }], goal: { type: 'parades', n: 1 }, stars: [{ type: 'parades', n: 2 }, { type: 'score', n: 5500 }] },
        { id: '4-6', name: 'หมอกลงหลังวัด', teach: 'fog', map: { nodes: { A: { x: 120, y: 150 }, B: { x: 260, y: 150 }, C: { x: 120, y: 350 } }, links: ['A-B', 'A-C'], edges: ['A.N', 'A.W', 'B.N', 'B.E', 'B.S', 'C.W', 'C.S'] }, always: ['fog'], time: 95, load: 1.5, patience: 0.55, rates: { '*': 5.5 }, mix: { car: 5, moto: 2, bus: 1 }, turn: 0.35,
            events: [{ t: 'ambulance', at: 30, on: 'B.E' }, { t: 'ambulance', at: 62, on: 'C.S' }], goal: { type: 'survive' }, stars: [{ type: 'ambulances', n: 2 }, { type: 'nocrash' }] },
        { id: '4-7', name: 'วงเวียนงานวัด', teach: 'ringparade', map: { nodes: { R: { x: 180, y: 250, t: 'r' }, A: { x: 180, y: 110 }, G2: { x: 90, y: 250, t: 'g' }, G3: { x: 270, y: 250, t: 'g' }, C: { x: 180, y: 400 } }, links: ['A-R', 'R-C', 'R-G2', 'R-G3'], edges: ['A.N', 'A.W', 'A.E', 'G2.W', 'G3.E', 'C.W', 'C.E', 'C.S'] }, time: 100, load: 1.5, patience: 0.55, rates: { '*': 5.5 }, mix: { car: 4, tuktuk: 3, songthaew: 1, moto: 2 }, turn: 0.5,
            events: [{ t: 'market', at: 18, dur: 22, on: 'A.N' }, { t: 'parade', at: 34, on: 'A.N', to: 'C.S', n: 4 }, { t: 'surge', at: 62, on: 'C.S', dur: 12 }], goal: { type: 'survive' }, stars: [{ type: 'parades', n: 1 }, { type: 'score', n: 4300 }] },
        { id: '4-8', name: 'วันแห่ใหญ่', teach: 'paradeboss', boss: true, map: grid4({ A: { scramble: true } }), time: 120, load: 1.6, patience: 0.5, rates: { '*': 4.2 }, mix: { car: 4, moto: 2, tuktuk: 2, songthaew: 1 }, turn: 0.35, peds: 9,
            events: [{ t: 'parade', at: 16, on: 'A.N', to: 'C.S', n: 5 }, { t: 'icecream', at: 34, on: 'D.E' }, { t: 'parade', at: 48, on: 'B.E', to: 'A.W', n: 5 }, { t: 'ambulance', at: 68, on: 'D.S', due: 32 }, { t: 'crowd', at: 74, on: 'A', n: 12 }, { t: 'parade', at: 88, on: 'D.S', to: 'B.N', n: 6 }], goal: { type: 'survive' }, stars: [{ type: 'parades', n: 3 }, { type: 'score', n: 4800 }] },

        // ---------- ย่าน 5: มหานคร ----------
        { id: '5-1', full: true, name: 'ถนนใหญ่ไม่แตะเบรก', teach: 'avenue', map: { nodes: { A: { x: 180, y: 110 }, B: { x: 180, y: 260 }, C: { x: 180, y: 410 } }, links: [{ l: 'A-B', bus: true }, { l: 'B-C', bus: true }], edges: [{ e: 'A.N', bus: true }, { e: 'C.S', bus: true }, 'A.W', 'A.E', 'B.W', 'B.E', 'C.W', 'C.E'] }, time: 95, load: 1, patience: 0.6, rates: { '*': 4.5, 'A.N': 14, 'C.S': 14 }, mix: { car: 6, bus: 3, moto: 1 }, turn: 0.15,
            goal: { type: 'waves', n: 6 }, stars: [{ type: 'hearts', n: 3 }, { type: 'waves', n: 10 }] },
        { id: '5-2', name: 'รถเสียชั่วโมงเร่งด่วน', teach: 'breakdown', map: grid4(), time: 105, load: 1.4, patience: 0.5, rates: { '*': 5.4 }, mix: { car: 6, moto: 2, songthaew: 2 }, turn: 0.4,
            events: [{ t: 'breakdown', at: 14 }, { t: 'breakdown', at: 30 }, { t: 'breakdown', at: 46 }, { t: 'breakdown', at: 50 }, { t: 'breakdown', at: 68 }, { t: 'breakdown', at: 82 }, { t: 'breakdown', at: 84 }], goal: { type: 'clear', n: 78 }, stars: [{ type: 'calm' }, { type: 'score', n: 2300 }] },
        { id: '5-3', full: true, name: 'สองสะพานหนึ่งแม่น้ำ', teach: 'twobridges', map: { nodes: { A: { x: 100, y: 120 }, B: { x: 260, y: 120 }, B1: { x: 100, y: 260, t: 'b' }, B2: { x: 260, y: 260, t: 'b' }, C: { x: 100, y: 400 }, D: { x: 260, y: 400 } }, links: ['A-B', 'A-B1', 'B1-C', 'B-B2', 'B2-D', 'C-D'], edges: ['A.N', 'A.W', 'B.N', 'B.E', 'C.W', 'C.S', 'D.E', 'D.S'], rivers: [{ y: 260, w: 40, nodes: ['B1', 'B2'] }] }, always: ['fog'], time: 110, load: 1.4, patience: 0.55, rates: { '*': 4.2 }, mix: { car: 5, moto: 2, truck: 1, bus: 1 }, turn: 0.5,
            events: [{ t: 'boat', at: 12, on: 'B1' }, { t: 'boat', at: 17, on: 'B2' }, { t: 'boat', at: 42, on: 'B2' }, { t: 'boat', at: 47, on: 'B1' }, { t: 'surge', at: 56, on: 'A.N', dur: 10 }, { t: 'boat', at: 74, on: 'B1' }, { t: 'boat', at: 76, on: 'B2' }], goal: { type: 'boats', n: 5 }, stars: [{ type: 'boats', n: 6 }, { type: 'score', n: 5000 }] },
        { id: '5-4', name: 'ไฟดับในสายหมอก', teach: 'blackoutfog', map: { nodes: { A: { x: 180, y: 160, t: 't3', main: 'EW' }, B: { x: 180, y: 360 } }, links: ['A-B'], edges: ['A.N', 'A.E', 'A.W', 'B.W', 'B.E', 'B.S'] }, always: ['night'], time: 105, load: 1, patience: 0.7, rates: { '*': 6, 'A.E': 8, 'A.W': 8 }, mix: { car: 5, moto: 2, delivery: 1, learner: 1 }, turn: 0.7,
            events: [{ t: 'fog', at: 20, dur: 34 }, { t: 'powercut', at: 30, on: 'A' }, { t: 'powercut', at: 46, on: 'B' }, { t: 'chase', at: 60, on: 'A.N' }, { t: 'fog', at: 74, dur: 31 }, { t: 'powercut', at: 82, on: 'A' }, { t: 'powercut', at: 84, on: 'B' }], goal: { type: 'survive' }, stars: [{ type: 'score', n: 1600 }, { type: 'nocrash' }] },
        { id: '5-5', full: true, name: 'ไล่ล่าข้ามทางรถไฟ', teach: 'chasetrain', map: { nodes: { A: { x: 100, y: 130 }, B: { x: 260, y: 130 }, L1: { x: 100, y: 270, t: 'l' }, L2: { x: 260, y: 270, t: 'l' }, C: { x: 100, y: 400 }, D: { x: 260, y: 400 } }, links: ['A-B', 'A-L1', 'L1-C', 'B-L2', 'L2-D', 'C-D'], edges: ['A.W', 'B.E', 'A.N', 'B.N', 'C.W', 'D.E', 'C.S', 'D.S'], rails: [{ y: 270, nodes: ['L1', 'L2'] }] }, always: ['night'], time: 110, load: 1, patience: 0.85, rates: { '*': 4.2 }, mix: { car: 5, moto: 2, delivery: 1 }, turn: 0.35,
            events: [{ t: 'train', at: 15, on: 'L1' }, { t: 'chase', at: 24, on: 'A.N', to: 'C.S' }, { t: 'train', at: 42, on: 'L1' }, { t: 'chase', at: 56, on: 'D.S', to: 'B.N' }, { t: 'train', at: 70, on: 'L1' }, { t: 'chase', at: 78, on: 'B.N', to: 'D.S' }, { t: 'train', at: 92, on: 'L1' }], goal: { type: 'chases', n: 2 }, stars: [{ type: 'chases', n: 3 }, { type: 'score', n: 6500 }] },
        { id: '5-6', name: 'ห้าแยกคนล้นเมือง', teach: 'megacross', map: { nodes: { A: { x: 100, y: 120, scramble: true }, B: { x: 260, y: 120 }, R: { x: 260, y: 270, t: 'r' }, C: { x: 100, y: 270 }, D: { x: 260, y: 420, scramble: true } }, links: ['A-B', 'A-C', 'B-R', 'C-R', 'R-D'], edges: ['A.N', 'A.W', 'B.N', 'B.E', 'C.W', 'R.E', 'D.W', 'D.E', 'D.S'] }, time: 110, load: 1.35, patience: 0.55, rates: { '*': 3.8 }, mix: { car: 4, delivery: 2, moto: 2, tuktuk: 1, bus: 1 }, turn: 0.4, peds: 8,
            events: [{ t: 'crowd', at: 24, on: 'A', n: 12 }, { t: 'school', at: 44, dur: 24 }, { t: 'crowd', at: 78, on: 'D', n: 14 }], goal: { type: 'peds', n: 55 }, stars: [{ type: 'hearts', n: 3 }, { type: 'score', n: 2700 }] },
        { id: '5-7', name: 'พายุคืนสิ้นเดือน', teach: 'storm', map: { nodes: { A: { x: 100, y: 110 }, B: { x: 260, y: 110 }, C: { x: 100, y: 260 }, D: { x: 260, y: 260 }, E: { x: 180, y: 410 }, K: { x: 100, y: 410, t: 'c' }, M: { x: 260, y: 410, t: 'c' } }, links: ['A-B', 'A-C', 'B-D', 'C-D', 'C-K', 'K-E', 'E-M', 'D-M'], edges: ['A.N', 'A.W', 'B.N', 'B.E', 'C.W', 'D.E', 'E.S'] }, always: ['night', 'rain'], time: 115, load: 1.6, patience: 0.55, rates: { '*': 4.4 }, mix: { car: 5, truck: 1, moto: 2, bus: 1 }, turn: 0.45,
            events: [{ t: 'flood', at: 18, dur: 24, on: 'B.W' }, { t: 'ambulance', at: 30, on: 'E.S', due: 34 }, { t: 'powercut', at: 44, on: 'C' }, { t: 'roadworks', at: 56, dur: 24, on: 'D.N' }, { t: 'ambulance', at: 72, on: 'A.N', due: 34 }, { t: 'flood', at: 84, dur: 26, on: 'C.E' }, { t: 'breakdown', at: 90 }], goal: { type: 'survive' }, stars: [{ type: 'ambulances', n: 2 }, { type: 'score', n: 6000 }] },
        { id: '5-8', name: 'ชั่วโมงเร่งด่วนสุดท้าย', teach: 'finale', boss: true, map: { nodes: { A: { x: 100, y: 100 }, B: { x: 260, y: 100 }, C: { x: 100, y: 250 }, D: { x: 260, y: 250 }, L1: { x: 100, y: 340, t: 'l' }, L2: { x: 260, y: 340, t: 'l' }, E: { x: 100, y: 430 }, F: { x: 260, y: 430 } }, links: ['A-B', 'A-C', 'B-D', 'C-D', 'C-L1', 'L1-E', 'D-L2', 'L2-F', 'E-F'], edges: ['A.N', 'A.W', 'B.N', 'B.E', 'C.W', 'D.E', 'E.W', 'E.S', 'F.E', 'F.S'], rails: [{ y: 340, nodes: ['L1', 'L2'] }] }, time: 130, load: 1.1, patience: 0.7, rates: { '*': 3.6 }, mix: { car: 5, moto: 2, bus: 1, truck: 1, tuktuk: 1, delivery: 1, learner: 1 }, turn: 0.35,
            events: [{ t: 'train', at: 18, on: 'L1' }, { t: 'ambulance', at: 30, on: 'A.W', due: 34 }, { t: 'rain', at: 40, dur: 26 }, { t: 'train', at: 50, on: 'L1' }, { t: 'chase', at: 64, on: 'B.N' }, { t: 'powercut', at: 74, on: 'D' }, { t: 'parade', at: 84, on: 'C.W', to: 'D.E', n: 4 }, { t: 'train', at: 102, on: 'L1' }, { t: 'surge', at: 108, on: 'F.E', dur: 12 }, { t: 'night', at: 70, dur: 60 }], goal: { type: 'survive' }, stars: [{ type: 'trains', n: 3 }, { type: 'score', n: 7000 }] }
    ];
    LEVELS.forEach(function (l, i) { l.index = i; l.district = Number(l.id.split('-')[0]); l.boss = Boolean(l.boss); });

    // ---------- ไม่รู้จบ: 6 แยก เปิดถนนเพิ่มทีละช่วง (stage 0–5) ----------
    function cityMap(kind) {
        const nodes = { A: { x: 100, y: 110 }, B: { x: 260, y: 110 }, C: { x: 100, y: 270 }, D: { x: 260, y: 270 }, E: { x: 100, y: 420 }, F: { x: 260, y: 420 } };
        let ac = ['A-C'], cd = ['C-D'], ce = ['C-E'], bd = [{ l: 'B-D', stage: 4 }], df = [{ l: 'D-F', stage: 2 }];
        const out = { nodes: nodes, rails: [], rivers: [] };
        if (kind === 'river') {
            nodes.B1 = { x: 100, y: 190, t: 'b', stage: 1 }; nodes.B2 = { x: 260, y: 190, t: 'b', stage: 4 };
            ac = ['A-B1', 'B1-C']; bd = [{ l: 'B-B2', stage: 4 }, { l: 'B2-D', stage: 4 }];
            out.rivers.push({ y: 190, w: 40, nodes: ['B1', 'B2'] });
        } else if (kind === 'rail') {
            nodes.L1 = { x: 100, y: 345, t: 'l', stage: 1 }; nodes.L2 = { x: 260, y: 345, t: 'l', stage: 2 };
            ce = ['C-L1', 'L1-E']; df = [{ l: 'D-L2', stage: 2 }, { l: 'L2-F', stage: 2 }];
            out.rails.push({ y: 345, nodes: ['L1', 'L2'] });
        } else if (kind === 'ring') nodes.D.t = 'r';
        else { nodes.P = { x: 180, y: 270, t: 'p', stage: 1 }; cd = ['C-P', 'P-D']; nodes.E.scramble = true; }
        out.links = ac.concat(cd, ce, bd, df, [{ l: 'A-B', stage: 4 }, { l: 'E-F', stage: 5 }]);
        out.edges = ['A.N', 'E.S', 'C.W', 'D.E', { e: 'A.W', stage: 1 }, { e: 'F.S', stage: 2 }, { e: 'E.W', stage: 3 }, { e: 'B.N', stage: 4 }, { e: 'B.E', stage: 4 }, { e: 'F.E', stage: 5 }];
        return out;
    }
    const CITY_KINDS = ['river', 'rail', 'ring', 'walk'];
    const CITY_TITLES = { river: 'เมืองริมคลอง', rail: 'เมืองข้างทางรถไฟ', ring: 'เมืองวงเวียน', walk: 'เมืองคนเดิน' };
    function endlessLevel(seed, hash) {
        const kind = CITY_KINDS[hash % CITY_KINDS.length];
        return {
            id: 'endless', name: CITY_TITLES[kind], kind: kind, map: cityMap(kind), hearts: 3, rates: { '*': 9 }, turn: 0.4, peds: 9, time: 0,
            mix: { car: 10, moto: 4, tuktuk: 2, songthaew: 1.2, bus: 1, truck: 1, delivery: 1, learner: 0.6 }
        };
    }
    const ENDLESS_EVENTS = [
        { type: 'rain', stage: 0, w: 2 }, { type: 'night', stage: 0, w: 2 }, { type: 'fog', stage: 2, w: 1.5 }, { type: 'powercut', stage: 1, w: 2 },
        { type: 'flood', stage: 1, w: 2 }, { type: 'roadworks', stage: 1, w: 2 }, { type: 'breakdown', stage: 0, w: 2 }, { type: 'surge', stage: 0, w: 2 },
        { type: 'school', stage: 1, w: 2, needs: 'p' }, { type: 'market', stage: 0, w: 1.5 }, { type: 'ambulance', stage: 0, w: 3 }, { type: 'chase', stage: 2, w: 2 },
        { type: 'parade', stage: 1, w: 1.5 }, { type: 'icecream', stage: 0, w: 2 }, { type: 'train', stage: 1, w: 5, needs: 'l' }, { type: 'boat', stage: 1, w: 5, needs: 'b' },
        { type: 'crowd', stage: 1, w: 2, needs: 'p' }
    ];

    function getLevel(id) { return LEVELS.find(function (l) { return l.id === id; }) || null; }
    return { DISTRICTS, LEVELS, getLevel, endlessLevel, ENDLESS_EVENTS, CITY_KINDS, CITY_TITLES };
});

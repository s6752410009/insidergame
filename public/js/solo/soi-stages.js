/**
 * ศึกปากซอย — ด่าน 50 ด่าน โหมดยาก หอคอย รายวัน (ข้อมูลล้วน ไม่มี DOM) ใช้ร่วมกันทั้ง browser และ server
 *
 * คลื่นเขียนย่อ: "วินาที:ชนิด*จำนวน@เลน/ห่างกันกี่วินาที"
 *   เลน: s ถนน · r หลังคา · a สลับ · w เลนที่เราคนน้อยกว่า · b จากข้างหลัง (ด่านโดนล้อม)
 */
(function (root, factory) {
    const node = typeof module === 'object' && module.exports;
    const api = node ? factory(require('./soi-defs')) : factory(root.SoiDefs);
    if (node) module.exports = api;
    else root.SoiStages = api;
})(typeof self !== 'undefined' ? self : this, function (D) {
    'use strict';
    const HZ = D.HZ;

    const DISTRICTS = [
        { id: 1, title: 'ตลาดเช้ามืด', bg: 'market', need: 0, hard: { title: 'ผีใส่เกราะ', desc: 'ศัตรูมีเกราะเพิ่ม ฝนตกทั้งคืน', fx: { foeArmour: 4 }, tw: { rain: {} } } },
        { id: 2, title: 'คลองหลังวัด', bg: 'canal', need: 11, hard: { title: 'ลมน้ำเชี่ยว', desc: 'เงินเข้าช้า ล้มศัตรูได้เงินเพิ่ม ลมแรง', fx: { income: 0.8, bounty: 5 }, tw: { wind: { k: 1 } } } },
        { id: 3, title: 'หลังคาเมืองเก่า', bg: 'rooftops', need: 27, hard: { title: 'ไฟดับทั้งเมือง', desc: 'มืดทั้งคืน การ์ดพร้อมไวขึ้น', fx: { cool: 0.8 }, tw: { dark: {} } } },
        { id: 4, title: 'ชานชาลาร้าง', bg: 'railway', need: 45, hard: { title: 'คืนอาฆาต', desc: 'อาฆาตขึ้นไว 2 เท่า พวกเราอึดขึ้น', fx: { rage: 2, hp: 1.15 }, tw: {} } },
        { id: 5, title: 'ห้างผีสิง', bg: 'mall', need: 65, hard: { title: 'ห้องกระจก', desc: 'ลงตัวที่ 4 ฝั่งโน้นได้เงาด้วย ผีเดินไวขึ้น', fx: { foeSpeed: 1.15 }, tw: { reflect: { pct: 0.6 } } } }
    ];

    function parse(text) {
        const out = [];
        String(text || '').split(/\s+/).filter(Boolean).forEach(function (tok) {
            const m = /^([\d.]+):([a-z]+)(?:\*(\d+))?@([srawb])(?:\/([\d.]+))?$/.exec(tok);
            if (!m || !D.ENEMIES[m[2]] && !D.BOSSES[m[2]]) throw new Error('bad wave ' + tok);
            const n = Number(m[3] || 1), gap = Number(m[5] || 0.8);
            for (let i = 0; i < n; i++) out.push({ at: Math.round((Number(m[1]) + i * gap) * HZ), type: m[2], lane: m[4] });
        });
        return out.map(function (s, i) { s.i = i; return s; }).sort(function (a, b) { return a.at - b.at || a.i - b.i; });
    }

    // K = ความแกร่งของศัตรูต่อด่าน · มาจาก scripts/soi-autoplayer.js tune
    const K = [
        0.9, 1, 0.96, 1.25, 1.1, 0.97, 1.1, 2.1, 2.05, 1.25,
        1.15, 1.15, 1.39, 1.27, 1.85, 1.77, 2.11, 2.19, 1.12, 2.08,
        2.65, 1.81, 1.95, 1.45, 2.82, 2.33, 3.1, 2.33, 1.59, 2.76,
        2.72, 2.25, 2.48, 2.72, 2.05, 2.48, 2.72, 2.25, 1.45, 3.3,
        3, 4.39, 4.39, 3.99, 6.46, 3.99, 2.48, 3.84, 3.63, 2.74
    ];

    const G = function (t, n) { return { t: t, n: n }; };
    const RAW = [
        // ---------- ย่าน 1: ตลาดเช้ามืด (เลนเดียว) ----------
        { id: '1-1', title: 'เงาแรกหน้าซอย', base: 700, tw: {}, el: null, w: '5:shade@s 13:shade*2@s 24:shade*2@s 34:runner@s', loop: [44, 15, '0:shade*2@s 5:shade@s'], goals: [G('cart', 90), G('time', 65)], rage: false, tip: 'deploy' },
        { id: '1-2', title: 'ศาลเจ้ากลางตลาด', base: 900, tw: { shrine: { x: 480 } }, w: '5:shade*2@s 14:runner*2@s 24:shade*3@s 36:runner*2@s 42:shade*2@s', loop: [54, 17, '0:shade*3@s 8:runner*2@s'], goals: [G('cart', 90), G('shells', 20)], rage: false, tip: 'fire' },
        { id: '1-3', title: 'คืนลดราคา', base: 1000, tw: { sale: {} }, w: '5:runner*2@s 14:shade*4@s/0.5 26:pot@s 34:shade*3@s 44:pot@s 48:runner*3@s', loop: [58, 18, '0:pot@s 4:shade*3@s 10:runner*2@s'], goals: [G('lost', 12), G('time', 110)], rage: false, tip: 'order' },
        { id: '1-4', title: 'ฝนแรกของคืน', base: 1050, tw: { rain: {} }, w: '5:shade*3@s 15:splitter@s 25:splitter*2@s/3 38:shade*5@s/0.5 46:pot@s', loop: [56, 19, '0:splitter*2@s/2 8:shade*3@s 12:pot@s'], goals: [G('combo', 20), G('cart', 90)] },
        { id: '1-5', title: 'เงินก้อนเดียว', base: 620, money: 560, tw: { noincome: {} }, bounty: 1.4, w: '7:shade*2@s 18:pot@s 28:runner*3@s 40:thief@s 46:shade*3@s 60:splitter*2@s', loop: [76, 22, '0:shade*3@s 8:thief@s'], goals: [G('stolen', 0), G('cart', 90)] },
        { id: '1-6', title: 'แผงเลื่อนได้', base: 1150, tw: { stalls: { n: 3 } }, w: '5:shade*3@s 14:bomber@s 22:shade*4@s/0.5 30:bomber*2@s/2 42:pot*2@s/2 50:umbrella@s', loop: [62, 20, '0:umbrella@s 2:shade*4@s/0.6 10:bomber*2@s/2'], goals: [G('shells', 18), G('lost', 6)] },
        { id: '1-7', title: 'ส่งรถเข็นน้อง', base: 9999, tw: { escort: { hp: 850 } }, w: '8:shade*3@s 20:runner*3@s 32:pot@s 36:shade*3@s 50:bomber@s 56:splitter*2@s 70:brute@s', loop: [84, 18, '0:shade*4@s/0.6 7:pot@s 12:runner*2@s'], goals: [G('escort', 90), G('time', 70)] },
        { id: '1-8', title: 'สำรับยายแก้ว', base: 1000, tw: { puzzle: {} }, kit: { deck: ['turtle', 'cobra', 'otter', 'macaque'], lv: 3, evo: 0, dish: 'chilli', ability: 'airhorn' }, w: '6:shade*3@s 16:brute@s 28:pot*2@s/2 40:medic@s 41:brute@s 56:splitter*2@s', loop: [68, 22, '0:brute@s 3:medic@s 10:shade*4@s/0.6'], goals: [G('combo', 4), G('lost', 2)] },
        { id: '1-9', title: 'ยันให้ถึงเช้า', base: 9999, tw: { survive: {} }, time: 120, w: '5:shade*3@s 13:runner*3@s 22:pot*2@s/2 30:bomber*2@s/2 38:brute@s 46:shade*6@s/0.4 56:medic@s 57:pot*2@s/2 68:thief*2@s 74:brute@s 80:splitter*3@s/1.5 90:bomber*3@s/1.5 96:brute*2@s/3 104:runner*6@s/0.5', loop: null, goals: [G('cart', 90), G('lost', 10)] },
        { id: '1-10', title: 'ตาชั่งเจ๊หลอน', base: 1600, boss: true, tw: {}, w: '6:shade*3@s 16:pot@s 22:scale@s 34:shade*3@s 48:runner*3@s', loop: [64, 19, '0:shade*3@s 8:pot@s'], goals: [G('cart', 85), G('stagger', 1)] },
        // ---------- ย่าน 2: คลองหลังวัด (สองเลน) ----------
        { id: '2-1', title: 'มีทางบนหลังคา', base: 1200, tw: { rain: {} }, w: '5:shade*2@s 10:shade*2@r 20:runner*3@r 27:pot@s 34:splitter@r 38:shade*4@s/0.5 48:lantern*2@r/2', loop: [60, 19, '0:shade*3@w 6:lantern@r 10:pot@s 13:runner*2@w'], goals: [G('cart', 90), G('time', 110)] },
        { id: '2-2', title: 'น้ำขึ้นให้รีบตัก', base: 1250, tw: { tide: { every: 22, dur: 9 } }, w: '5:shade*3@s 13:runner*2@r 22:slime@s 24:bomber*2@s/1.5 30:shade*3@r 36:mole*2@s/2 42:moth*4@s/0.5 46:slime*2@s/3 52:splitter*2@r', loop: [62, 20, '0:slime@s 4:shade*4@w/0.6 11:mole@s 15:bomber*2@s/1 17:moth*3@s/0.5'], goals: [G('lost', 2), G('cart', 90)] },
        { id: '2-3', title: 'ป้อมผักตบ', base: 1100, tw: { outpost: { at: [{ x: 520, lane: 0, hp: 1000 }] } }, w: '5:shade*3@s 14:runner*3@r 22:umbrella@s 24:weaver@s 34:pot*2@s/2 42:shade*4@r/0.6 52:weaver@r 54:bomber*2@s/2', loop: [64, 20, '0:umbrella@s 1:shade*3@s 7:shade*3@r 11:weaver@w'], goals: [G('time', 95), G('shells', 32)] },
        { id: '2-4', title: 'ว่าวขาดกลางพายุ', base: 1250, tw: { wind: { k: 1 } }, w: '5:moth*4@r/0.5 14:shade*3@s 22:kite@r 28:moth*5@s/0.4 36:lantern*2@r/2 44:kite*2@a/2 54:brute@s', loop: [64, 20, '0:moth*5@w/0.4 7:kite@w 12:shade*3@w'], goals: [G('shells', 16), G('cart', 90)] },
        { id: '2-5', title: 'โดนล้อมท่าน้ำ', base: 1150, tw: { twoside: { x: 320 } }, w: '6:shade*2@s 12:shade*2@b 22:runner*3@r 30:pot@b 36:mole*2@s/2 44:shade*4@b/0.6 54:splitter*2@w', loop: [66, 22, '0:shade*3@w 6:runner*3@b 12:pot@w'], goals: [G('cart', 90), G('rage', 0)] },
        { id: '2-6', title: 'คืนน้ำหลาก', base: 1300, tw: { tide: { every: 24, dur: 9 }, rain: {} }, w: '5:slime*2@s/2 13:lantern*2@r/2 22:mole*2@s/2 30:slime@s 31:medic@s 40:lantern*3@r/1.5 50:brute@s 56:mole*3@s/1.5', loop: [66, 21, '0:slime*2@s/2 6:lantern*2@r/2 12:mole@s'], goals: [G('combo', 25), G('lost', 4)] },
        { id: '2-7', title: 'พายเรือส่งของ', base: 9999, tw: { escort: { hp: 1000 }, tide: { every: 26, dur: 9 } }, w: '7:shade*3@s 16:runner*3@r 26:bomber*2@s/3 38:slime@s 42:lantern*2@r/2 54:pot*2@s/2 66:mole*3@s/1.5 78:brute@s', loop: [90, 18, '0:shade*3@s 5:lantern@r 9:bomber@s'], goals: [G('escort', 90), G('time', 75)] },
        { id: '2-8', title: 'สำรับลุงเรือจ้าง', base: 1100, tw: { puzzle: {}, rain: {} }, kit: { deck: ['frog', 'betta', 'otter', 'gecko', 'goat'], lv: 5, evo: 1, dish: 'ice', ability: 'neon' }, w: '6:shade*4@s/0.6 15:lantern*2@r/2 25:brute@s 34:splitter*2@r 44:medic@s 45:brute@s 56:lantern*3@r/1.5', loop: [66, 21, '0:brute@s 5:splitter*2@r 10:lantern@r'], goals: [G('kinds', 2), G('lost', 3)] },
        { id: '2-9', title: 'ก่อนตลาดน้ำวาย', base: 1500, tw: { dawnrush: {} }, time: 130, w: '5:shade*3@s 10:runner*3@r 17:thief*2@r 22:umbrella@s 24:weaver*2@s/2 32:pot*2@r/2 42:drummer@r 43:shade*5@r/0.5 50:brute@s 54:thief*2@w', loop: [64, 20, '0:drummer@w 1:shade*4@w/0.5 7:runner*3@r 9:thief@r 12:umbrella@s'], goals: [G('stolen', 60), G('time', 90)] },
        { id: '2-10', title: 'พญาเลนคลอง', base: 1800, boss: true, tw: {}, w: '6:shade*3@s 14:mole*2@s/2 22:mud@s 28:bomber*2@r/1.5 34:lantern*2@r/2 48:slime@s 56:runner*3@r', loop: [70, 21, '0:shade*3@r 8:mole@s 13:lantern@r 16:bomber*2@w/1'], goals: [G('cart', 80), G('stagger', 1)] },
        // ---------- ย่าน 3: หลังคาเมืองเก่า ----------
        { id: '3-1', title: 'สายไฟห้อย', base: 1350, tw: { wires: { x0: 380, x1: 640, every: 9 } }, w: '5:runner*3@r 12:shade*3@s 20:lantern*2@r/2 28:weaver*2@r/2 36:pot*2@s/2 44:kite@r 48:splitter*2@r 56:brute@s', loop: [66, 20, '0:weaver@r 2:runner*3@r 8:pot@s 11:lantern*2@r/2'], goals: [G('cart', 90), G('lost', 3)] },
        { id: '3-2', title: 'ไฟดับทั้งแถบ', base: 1350, tw: { dark: {} }, w: '5:shade*4@s/0.6 13:moth*5@r/0.4 22:mirror@s 30:lantern*2@r/2 38:mole*2@s/2 46:mirror@r 50:umbrella@s 52:shade*5@s/0.5', loop: [64, 20, '0:shade*4@w/0.6 6:mirror@w 10:moth*4@r/0.4'], goals: [G('shells', 46), G('cart', 80)] },
        { id: '3-3', title: 'ศาลบนดาดฟ้า', base: 1400, tw: { shrine: { x: 520, lane: 1 }, wind: { k: 0.8 } }, w: '5:runner*3@r 12:pot@s 18:kite@r 24:shade*4@r/0.6 34:drummer@r 35:splitter*2@r 46:trolley@s 52:lantern*3@r/1.5', loop: [64, 20, '0:drummer@r 1:runner*4@r/0.6 8:trolley@s 12:kite@r'], goals: [G('time', 95), G('rage', 0)] },
        { id: '3-4', title: 'หลังคาร้อนระอุ', base: 1400, tw: { heat: {} }, w: '5:lantern*2@r/2 10:shade*4@r/0.6 20:runner*5@r/0.5 26:bomber*2@s/2 34:drummer@s 35:brute*2@s/2 37:medic@s 40:splitter*2@s/1 52:lantern*4@r/1 54:bomber*2@r/1.5', loop: [64, 22, '0:drummer@s 1:brute*2@s/2 3:medic@s 5:trolley@s 12:lantern*3@r/1 14:runner*4@r/0.5'], goals: [G('combo', 3), G('cart', 90)] },
        { id: '3-5', title: 'ยันฝูงแมลงเมา', base: 9999, tw: { survive: {}, wires: { x0: 260, x1: 520, every: 7 } }, time: 125, w: '5:moth*6@r/0.4 13:runner*3@s 21:moth*6@s/0.4 29:kite*2@r/2 37:brute@s 45:lantern*3@r/1.5 54:moth*8@w/0.3 62:weaver*2@r/2 70:brute@r 78:kite*2@w/2 84:mirror*2@a/2 92:moth*10@w/0.3 100:brute*2@a/3 110:lantern*4@r/1', loop: null, goals: [G('cart', 65), G('lost', 3)] },
        { id: '3-6', title: 'กระเป๋าแห้งบนดาดฟ้า', base: 1500, money: 560, cap: 900, tw: { noincome: {} }, bounty: 1.3, w: '8:runner*2@r 18:pot@s 26:lantern*2@r/2 36:splitter*2@s/2 46:thief@r 52:weaver@r 54:shade*3@r 66:brute@s', loop: [82, 24, '0:shade*3@w 9:lantern@r 14:thief@s'], goals: [G('spend', 850), G('cart', 90)] },
        { id: '3-7', title: 'กระจกบานเกล็ด', base: 1400, tw: { reflect: { pct: 0.8 } }, w: '6:shade*3@s 16:mirror@r 26:pot*2@s/2 36:mirror*2@a/2 46:umbrella@r 48:shade*4@r/0.6 56:trolley@s', loop: [66, 21, '0:mirror@w 5:shade*3@w 11:trolley@s'], goals: [G('deploy', 13), G('time', 115)] },
        { id: '3-8', title: 'สำรับป้าแมว', base: 1200, tw: { puzzle: {} }, kit: { deck: ['cat', 'mynah', 'pigeon', 'gecko', 'turtle', 'otter'], lv: 6, evo: 1, dish: 'sticky', ability: 'feast' }, w: '6:pot@s 8:medic@s 16:shade*5@r/0.5 22:umbrella@r 24:weaver@r 32:drummer@s 33:pot*2@s/1.5 40:runner*4@r/0.5 46:medic@s 47:brute@s 52:drummer@r 53:splitter*3@r/1', loop: [64, 20, '0:medic@s 1:pot*2@s/1.5 6:drummer@r 7:shade*5@r/0.5 13:weaver@w'], goals: [G('lost', 2), G('time', 160)] },
        { id: '3-9', title: 'มืดแปดด้าน', base: 1300, tw: { dark: {}, twoside: { x: 300 } }, w: '6:shade*3@s 13:shade*3@b 23:mole*2@s/2 31:lantern*2@r/2 40:runner*4@b/0.6 48:mirror@r 54:pot@b 58:splitter*2@w', loop: [68, 21, '0:shade*3@w 6:runner*3@b 11:lantern*2@r/2'], goals: [G('cart', 90), G('shells', 14)] },
        { id: '3-10', title: 'เจ้าแม่สายไฟ', base: 2000, boss: true, tw: {}, w: '6:runner*3@s 14:lantern*2@r/2 22:cable@r 36:shade*4@s/0.6 50:kite@r 58:pot*2@s/2', loop: [72, 21, '0:shade*3@s 7:lantern@r 12:runner*3@w'], goals: [G('cart', 50), G('stagger', 1)] },
        // ---------- ย่าน 4: ชานชาลาร้าง ----------
        { id: '4-1', title: 'รถด่วนเที่ยวดึก', base: 1500, tw: { train: { x: 480, every: 14 } }, w: '5:shade*4@s/0.6 13:trolley@s 22:runner*4@r/0.6 30:brute@s 38:trolley*2@s/3 48:lantern*2@r/2 54:splitter*3@s/1', loop: [64, 20, '0:trolley@s 3:shade*4@s/0.5 9:runner*3@r 13:brute@s'], goals: [G('train', 1), G('cart', 90)] },
        { id: '4-2', title: 'พาน้องข้ามราง', base: 9999, incomeK: 0.75, tw: { escort: { hp: 1500 }, train: { x: 520, every: 12 } }, w: '7:shade*4@s/0.6 14:runner*4@r/0.5 20:lantern*2@r/2 26:bomber*2@s/2 36:trolley@s 40:pot@r 44:pot*2@s/2 50:splitter*2@r/1 54:kite@r 60:brute@s 72:splitter*3@s/1', loop: [86, 18, '0:shade*4@s/0.6 3:runner*4@r/0.5 5:trolley@s 10:lantern*2@r/2'], goals: [G('escort', 50), G('time', 80)] },
        { id: '4-3', title: 'ด่านตรวจตั๋ว', base: 1300, tw: { outpost: { at: [{ x: 480, lane: 0, hp: 560 }, { x: 700, lane: 1, hp: 560 }] }, stalls: { n: 3 } }, w: '5:shade*3@s 13:weaver*2@r/2 22:umbrella@s 23:lantern*2@s/2 34:drummer@s 35:pot*2@s/2 46:medic@r 47:splitter*2@r 56:brute@w', loop: [66, 21, '0:umbrella@s 1:weaver@s 3:shade*4@w/0.6 10:drummer@r 11:runner*3@r'], goals: [G('time', 160), G('shells', 32)] },
        { id: '4-4', title: 'เหล็กร้อนกลางราง', base: 1500, tw: { heat: {}, train: { x: 560, every: 15 } }, w: '5:bomber*2@s/2 13:lantern*2@r/2 22:trolley@s 30:bomber*3@r/1.5 38:brute@s 40:medic@s 50:trolley*2@s/2 56:lantern*3@r/1.5', loop: [66, 20, '0:bomber*2@w/1.5 5:trolley@s 9:lantern*2@r/2 13:shade*4@s/0.6'], goals: [G('combo', 2), G('lost', 10)] },
        { id: '4-5', title: 'ล้อมสถานี', base: 1400, tw: { twoside: { x: 340 }, train: { x: 660, every: 17 } }, w: '6:shade*3@s 12:trolley@b 22:runner*4@r/0.6 32:pot*2@b/2 40:brute@s 48:moth*6@r/0.4 56:bomber*2@b/2', loop: [68, 21, '0:shade*4@w/0.6 6:pot@b 9:runner*3@b 14:trolley@s'], goals: [G('cart', 80), G('rage', 0)] },
        { id: '4-6', title: 'อุโมงค์ไม่มีไฟ', base: 1500, tw: { dark: {}, train: { x: 440, every: 15 } }, w: '5:moth*6@r/0.4 13:mole*3@s/1.5 22:weaver*2@r/2 30:mirror*2@a/2 40:slime*2@s/2 48:umbrella@r 49:lantern*3@r/1.5 58:mole*3@s/1.5', loop: [68, 20, '0:mole*2@s/1.5 5:weaver@r 7:lantern*2@r/2 12:mirror@w'], goals: [G('train', 1), G('cart', 85)] },
        { id: '4-7', title: 'ศาลพักผู้โดยสาร', base: 1600, tw: { shrine: { x: 500, lane: 0 }, rain: {} }, w: '5:runner*4@s/0.6 13:kite@r 20:drummer@s 21:brute@s 32:shade*5@r/0.5 40:medic@s 41:brute@s 52:kite*2@r/2 58:drummer@r 59:splitter*3@r/1', loop: [68, 21, '0:drummer@s 1:brute@s 8:kite@r 12:shade*4@r/0.6'], goals: [G('kinds', 1), G('time', 110)] },
        { id: '4-8', title: 'สำรับนายตรวจ', base: 1300, tw: { puzzle: {}, train: { x: 520, every: 14 } }, kit: { deck: ['buffalo', 'crow', 'rooster', 'goat', 'cobra'], lv: 7, evo: 2, branch: { goat: 'A', rooster: 'B', crow: 'B', cobra: 'A', buffalo: 'B' }, dish: 'lime', ability: 'airhorn' }, w: '6:pot*2@s/1.5 16:lantern*3@r/1.5 26:trolley@s 34:kite*2@r/2 42:brute@s 43:drummer@s 54:pot*2@r/2', loop: [66, 20, '0:trolley@s 4:lantern*2@r/2 9:pot*2@s/1.5 13:kite@r'], goals: [G('train', 1), G('lost', 6)] },
        { id: '4-9', title: 'เที่ยวสุดท้าย', base: 1800, tw: { dawnrush: {}, wind: { k: 1 } }, time: 140, w: '5:runner*4@r/0.5 12:trolley@s 20:umbrella@r 21:weaver*2@r/2 30:thief*2@s/1 36:brute@s 37:medic@s 46:mirror*2@a/2 54:drummer@r 55:runner*5@r/0.5', loop: [66, 20, '0:umbrella@w 1:weaver@w 5:brute@s 9:thief*2@w/1 13:runner*4@r/0.5'], goals: [G('time', 85), G('cart', 85)] },
        { id: '4-10', title: 'หัวรถจักรวิญญาณ', base: 2200, boss: true, tw: {}, w: '6:runner*4@s/0.6 14:trolley@s 22:loco@s 34:lantern*3@r/1 40:splitter*3@r/1 50:brute@r 51:medic@r 60:runner*5@r/0.5', loop: [70, 22, '0:runner*5@r/0.5 4:lantern*2@r/1 10:trolley@s 11:pot@s 15:brute@r'], goals: [G('cart', 80), G('stagger', 2)] },
        // ---------- ย่าน 5: ห้างผีสิง ----------
        { id: '5-1', title: 'บันไดเลื่อนกลับหัว', base: 1700, tw: { escalator: { x: 500, every: 6 } }, w: '5:shade*4@s/0.6 12:trolley@s 20:mirror@r 26:runner*4@r/0.6 34:pot*2@s/1.5 42:weaver*2@r/2 50:brute@a 56:trolley*2@s/2', loop: [66, 20, '0:trolley@s 4:mirror@r 8:shade*4@w/0.6 13:weaver@w'], goals: [G('cart', 85), G('time', 100)] },
        { id: '5-2', title: 'มหกรรมลดล้างผี', base: 1700, tw: { sale: {}, escalator: { x: 600, every: 8 } }, w: '5:thief*2@s/1 12:moth*6@r/0.4 20:drummer@s 21:pot*2@s/1.5 32:thief*2@r/1 38:umbrella@s 39:lantern*3@s/1.5 50:mirror*2@a/2 58:brute@w', loop: [68, 20, '0:thief@w 3:drummer@w 4:splitter*3@w/1 11:lantern*2@r/2'], goals: [G('stolen', 10), G('lost', 3)] },
        { id: '5-3', title: 'ห้องลองเสื้อ', base: 1700, tw: { reflect: { pct: 0.85 }, dark: {} }, w: '5:mirror@s 12:shade*5@r/0.5 22:mirror*2@a/2 32:kite@r 34:pot*2@s/1.5 44:weaver*2@s/2 52:mirror*2@a/2 58:medic@r', loop: [68, 21, '0:mirror@w 4:shade*5@w/0.5 11:pot@s 14:weaver@r'], goals: [G('deploy', 15), G('cart', 90)] },
        { id: '5-4', title: 'ปิดห้างตีสาม', base: 9999, tw: { survive: {}, escalator: { x: 420, every: 7 } }, time: 130, w: '5:trolley@s 12:runner*4@r/0.5 20:brute@s 21:medic@s 30:moth*8@r/0.3 38:trolley*2@a/2 46:drummer@s 47:pot*3@s/1.5 58:kite*2@r/2 64:brute@r 66:weaver*2@r/2 76:mirror*3@a/1.5 86:bomber*4@w/1 94:brute*2@a/2 96:medic*2@a/1 106:trolley*3@a/2 114:runner*8@w/0.4', loop: null, goals: [G('cart', 70), G('rage', 0)] },
        { id: '5-5', title: 'ผู้จัดการห้างร้าง', base: 2400, boss: true, tw: {}, w: '6:shade*4@s/0.6 14:mirror@r 22:manager@s 36:trolley@s 46:lantern*3@r/1.5 56:pot*2@r/2', loop: [72, 21, '0:shade*4@w/0.6 7:mirror@w 12:lantern@r'], goals: [G('cart', 80), G('stagger', 1)] },
        { id: '5-6', title: 'บัตรกำนัลใบสุดท้าย', base: 1500, money: 850, cap: 900, tw: { noincome: {}, reflect: { pct: 0.7 } }, bounty: 1.5, w: '8:shade*3@s 18:lantern*2@r/2 28:pot*2@s/2 38:kite@r 42:splitter*2@s/2 50:bomber*2@r/1.5 54:brute@w 64:weaver@r 66:runner*4@r/0.6', loop: [84, 24, '0:shade*4@w/0.6 9:lantern*2@r/2 15:thief@s'], goals: [G('spend', 1000), G('cart', 90)] },
        { id: '5-7', title: 'ลานจอดรถชั้นใต้ดิน', base: 1600, tw: { twoside: { x: 340 }, dark: {}, rain: {} }, w: '6:mole*2@s/2 12:trolley@b 22:slime*2@s/2 28:lantern*2@r/2 36:bomber*3@b/1.5 44:brute@s 45:medic@s 54:runner*5@b/0.5 60:umbrella@r 61:weaver*2@r/2', loop: [70, 21, '0:mole*2@s/1.5 5:trolley@b 8:lantern*2@r/2 13:runner*3@b'], goals: [G('cart', 90), G('combo', 26)] },
        { id: '5-8', title: 'สำรับยามกะดึก', base: 1500, tw: { puzzle: {}, dark: {} }, kit: { deck: ['bat', 'pangolin', 'civet', 'mongoose', 'crow', 'hornbill'], lv: 8, evo: 2, branch: { bat: 'A', pangolin: 'B', civet: 'A', mongoose: 'A', crow: 'A', hornbill: 'A' }, dish: 'fishsauce', ability: 'thread' }, w: '6:mole*2@s/1.5 14:lantern*3@r/1.5 24:pot*2@s/1.5 25:umbrella@s 36:mirror*2@a/2 46:drummer@r 47:splitter*3@r/1 56:brute@s 57:medic@s', loop: [68, 21, '0:pot*2@s/1.5 5:lantern*2@r/2 9:mole*2@s/1.5 13:drummer@w'], goals: [G('lost', 4), G('time', 125)] },
        { id: '5-9', title: 'บอสมาเป็นชุด', base: 2600, boss: true, tw: { bossrush: {} }, bossK: 0.42, w: '8:scale@s 30:shade*4@r/0.6 46:mud@s 66:lantern*2@r/2 84:cable@r 104:runner*4@s/0.5 122:loco@s', loop: [140, 22, '0:shade*4@w/0.6 10:lantern*2@r/2'], goals: [G('cart', 75), G('stagger', 2)] },
        { id: '5-10', title: 'เจ้ากรมราตรี', base: 3000, boss: true, tw: {}, w: '6:shade*4@s/0.6 12:moth*6@r/0.4 22:night@s 36:drummer@r 37:runner*4@r/0.6 50:brute@s 60:lantern*3@r/1.5', loop: [74, 21, '0:shade*4@w/0.6 7:lantern*2@r/2 12:mirror@w'], goals: [G('cart', 75), G('stagger', 2)] }
    ];

    const SURGE = ['0:runner*2@w', '0:brute@w 0.5:shade*3@w'];
    function build(raw, index) {
        const district = Number(raw.id.split('-')[0]);
        const st = {
            id: raw.id, index: index, district: district, title: raw.title, boss: Boolean(raw.boss), lanes: district === 1 ? 1 : 2, k: K[index], base: raw.base, bg: DISTRICTS[district - 1].bg,
            tw: raw.tw, time: raw.time || 300, money: raw.money, cap: raw.cap, bounty: raw.bounty || 1, bossK: raw.bossK, incomeK: raw.incomeK, rage: raw.rage, tip: raw.tip || null, kit: raw.kit || null,
            spawns: parse(raw.w), loop: raw.loop ? { from: Math.round(raw.loop[0] * HZ), every: Math.round(raw.loop[1] * HZ), spawns: parse(raw.loop[2]), grow: raw.boss ? 0.16 : 0.08 } : null,
            roar: district > 1 && !raw.boss && !raw.tw.survive && !raw.tw.escort,
            surges: raw.boss || raw.tw.survive || raw.tw.escort ? [] : [{ at: 0.66, spawns: parse(SURGE[0]) }, { at: 0.33, spawns: parse(SURGE[1]) }],
            goals: [G('win')].concat(raw.goals), fx: null, el: null, hard: false
        };
        return st;
    }
    const STAGES = RAW.map(build);
    const BY_ID = {};
    STAGES.forEach(function (s) { BY_ID[s.id] = s; });

    // ---------- โหมดยาก: ด่านเดิมแต่กติกาย่านเปลี่ยน ธาตุศัตรูหมุนใหม่ ----------
    // ตัวคูณความยากโหมดยากต่อด่าน (scripts/soi-autoplayer.js tunehard)
    const HARD_K = [
        5.47, 5.47, 5.47, 5.47, 5.47, 4.89, 5.47, 4.89, 5.47, 5.47,
        3.9, 4.89, 4.36, 4.36, 1.76, 1.97, 2.21, 2.48, 2.48, 1.76,
        1.97, 3.48, 1.57, 1.97, 3.48, 1.97, 1.57, 2.48, 2.21, 1.97,
        1.97, 0.9, 2.48, 1.25, 1.76, 1.57, 1.57, 1.4, 1.97, 2.21,
        1.4, 1.57, 1.4, 1.76, 1.25, 1.4, 1.4, 1.12, 1.12, 1.25
    ];
    const HARD = {};
    STAGES.forEach(function (s) {
        const remix = DISTRICTS[s.district - 1].hard, tw = {};
        Object.keys(s.tw).forEach(function (k) { tw[k] = s.tw[k]; });
        Object.keys(remix.tw).forEach(function (k) { if (!tw[k]) tw[k] = remix.tw[k]; });
        HARD[s.id] = Object.assign({}, s, { hard: true, tw: tw, fx: remix.fx, k: Math.round(s.k * HARD_K[s.index] * 100) / 100, el: s.boss ? null : D.ELEMENT_IDS[(s.index * 2 + s.district) % 3], goals: s.goals.map(function (g) { return g.t === 'cart' || g.t === 'escort' ? G(g.t, Math.max(30, g.n - 15)) : g.t === 'time' ? G('time', g.n + 25) : g.t === 'spend' ? G('spend', g.n + 150) : g.t === 'shells' ? G('shells', Math.round(g.n * 0.75)) : g.t === 'train' ? G('train', 1) : g.t === 'lost' || g.t === 'deploy' ? G(g.t, g.n + 4) : g; }) });
    });
    function getStage(id, hard) { const t = hard ? HARD : BY_ID; return typeof id === 'string' && Object.prototype.hasOwnProperty.call(t, id) ? t[id] : null; }

    // ---------- สุ่มด่าน (หอคอย / รายวัน) ----------
    const PRICE = { shade: 1, runner: 1.2, moth: 0.6, splitter: 2, pot: 2.6, umbrella: 2.4, bomber: 1.8, trolley: 3, mole: 2.2, slime: 2.4, thief: 1.8, lantern: 2, kite: 2.4, medic: 2.4, drummer: 2.6, mirror: 2.6, weaver: 2.6, brute: 4.2 };
    const THEMES = [['shade', 'runner', 'splitter', 'brute'], ['pot', 'umbrella', 'weaver', 'shade'], ['mole', 'slime', 'thief', 'shade'], ['lantern', 'moth', 'kite', 'runner'], ['medic', 'brute', 'drummer', 'splitter'], ['mirror', 'trolley', 'bomber', 'runner'], ['weaver', 'lantern', 'umbrella', 'drummer', 'shade']];
    const RANDOM_TWISTS = [
        { rain: {} }, { tide: { every: 24, dur: 8 } }, { train: { x: 500, every: 14 } }, { dark: {} }, { stalls: { n: 2 } }, { twoside: { x: 320 } }, { wind: { k: 1 } }, { wires: { x0: 360, x1: 640, every: 9 } },
        { shrine: { x: 500, lane: 0 } }, { escalator: { x: 500, every: 7 } }, { sale: {} }, { heat: {} }, { outpost: { at: [{ x: 600, lane: 0, hp: 420 }] } }, { reflect: { pct: 0.7 } }
    ];
    function rng(h) { const r = { a: h >>> 0 }; return function () { r.a = (r.a + 0x6D2B79F5) >>> 0; let t = r.a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
    const pick = function (r, l) { return l[Math.floor(r() * l.length)]; };
    function wave(r, theme, budget, at, rear) {
        const out = []; let left = budget, guard = 0;
        const lane = pick(r, ['s', 'r', 'w', 'a']);
        while (left > 0.5 && guard++ < 30) { const t = pick(r, theme); if (PRICE[t] > left + 0.6) { if (left < 1.2) break; continue; } left -= PRICE[t]; out.push({ at: at + out.length * 14, type: t, lane: rear ? 'b' : r() < 0.25 ? 'w' : lane }); }
        return out;
    }
    function randomStage(r, o) {
        const theme = pick(r, THEMES), second = pick(r, THEMES), spawns = [], loop = [];
        const tw = o.boss ? {} : Object.assign({}, pick(r, RANDOM_TWISTS));
        let b = o.budget;
        for (let i = 0; i < o.waves; i++) { wave(r, i % 2 ? second : theme, b * (0.6 + i * 0.16), (5 + i * 9) * HZ, tw.twoside && i % 3 === 1).forEach(function (s) { spawns.push(s); }); }
        if (o.boss) spawns.push({ at: 14 * HZ, type: o.boss, lane: o.boss === 'cable' ? 'r' : 's' });
        wave(r, theme, b * 0.9, 0, false).concat(wave(r, second, b * 0.7, 9 * HZ, Boolean(tw.twoside))).forEach(function (s) { loop.push(s); });
        const order = function (l) { return l.map(function (s, i) { s.i = i; return s; }).sort(function (x, y) { return x.at - y.at || x.i - y.i; }); };
        return {
            id: o.id, index: -1, district: 0, title: o.title, boss: Boolean(o.boss), lanes: 2, k: o.k, base: o.base, bg: pick(r, DISTRICTS).bg, tw: tw, time: o.time || 240, bounty: 1, bossK: o.bossK, roar: !o.boss, money: 130, incomeK: 1.15,
            spawns: order(spawns), loop: { from: (5 + o.waves * 9) * HZ, every: 19 * HZ, spawns: order(loop), grow: 0.1 }, surges: [{ at: 0.5, spawns: parse('0:runner*2@w 1:shade*2@w') }], goals: [], fx: null, el: null, hard: false
        };
    }
    const TOWER_MAX = 50, DAILY_ROUNDS = 5;
    // ชั้นละราวนาทีเดียวและยากขึ้นเร็ว: คนเก่งจบรอบใน 10-15 นาที
    const TOWER = { k0: 1, grow: 1.36, bossK: 0.4, waves: 3, base: 380, time: 130 };
    function towerFloor(seed, n, hash) {
        const r = rng(hash(seed + '|floor|' + n)), boss = n % 5 === 0 ? D.BOSS_IDS[(hash(seed + '|boss') + n / 5) % D.BOSS_IDS.length] : null;
        let k = TOWER.k0; for (let i = 1; i < n; i++) k *= TOWER.grow;
        return randomStage(r, { id: 'floor-' + n, title: 'ชั้น ' + n, boss: boss, k: k, base: TOWER.base, budget: 2.6 + Math.min(5, n * 0.22), waves: TOWER.waves, time: TOWER.time, bossK: TOWER.bossK });
    }
    const DAILY = { k0: 1.3, grow: 1.54, bossK: 0.42 };
    function dailySetup(seed, h) {
        const r = rng(h ^ 0x2545F491), deck = [], pool = D.UNIT_IDS.slice();
        const need = [['turtle', 'monitor', 'pangolin', 'goat', 'betta'], ['dog', 'squirrel', 'cat', 'goat', 'bat'], ['macaque', 'gecko', 'hornbill', 'cobra'], ['otter', 'rooster', 'civet', 'frog'], ['crow', 'bat', 'mongoose', 'cat', 'pigeon']];
        need.forEach(function (l) { const c = l.filter(function (x) { return deck.indexOf(x) < 0; }); deck.push(pick(r, c)); });
        while (deck.length < D.DECK_SIZE) { const id = pick(r, pool); if (deck.indexOf(id) < 0) deck.push(id); }
        const mods = D.MODIFIER_IDS.slice(), a = mods.splice(Math.floor(r() * mods.length), 1)[0], b = pick(r, mods), units = {};
        deck.forEach(function (id) { units[id] = { lv: RANKED.lv, evo: RANKED.evo, branch: r() < 0.5 ? 'A' : 'B' }; });
        const dish = pick(r, D.DISH_IDS), ability = pick(r, D.ABILITY_IDS);
        return { deck: deck, units: units, dish: dish, dish2: pick(r, D.DISH_IDS.filter(function (id) { return id !== dish; })), ability: ability, modifiers: [a, b], dishLv: RANKED.dishLv, dishLv2: RANKED.dishLv, parts: {} };
    }
    /** เครื่องมือในศึกเปิดทีละอย่าง (ด่านที่เริ่มใช้ได้) · โหมดอื่นเปิดหมด · อัปเกรดรถเข็นมีตั้งแต่ 1-1 */
    const TOOL_STAGE = { pick: '1-2', cast: '1-3', swap: '1-5' };
    function toolsOf(stage) {
        const out = {}; Object.keys(TOOL_STAGE).forEach(function (k) { out[k] = !stage || stage.hard || stage.index >= STAGES.findIndex(function (s) { return s.id === TOOL_STAGE[k]; }); });
        return out;
    }
    function dailyRound(seed, n, hash) {
        const r = rng(hash(seed + '|round|' + n));
        let k = DAILY.k0; for (let i = 1; i < n; i++) k *= DAILY.grow;
        return randomStage(r, { id: 'round-' + n, title: 'ยก ' + n, boss: n === 3 || n === 5 ? D.BOSS_IDS[hash(seed + '|boss' + n) % D.BOSS_IDS.length] : null, k: k, base: 700, budget: 3 + n * 0.5, waves: 4, bossK: DAILY.bossK });
    }
    /** โหมดจัดอันดับ: ทุกคนใช้ได้ทุกตัว เลเวลเท่ากันหมด */
    const RANKED = { lv: 5, evo: 2, dishLv: 3 };

    return { DISTRICTS, STAGES, K, TOOL_STAGE, toolsOf, getStage, parse, towerFloor, dailySetup, dailyRound, TOWER, DAILY, TOWER_MAX, DAILY_ROUNDS, RANKED, PRICE };
});

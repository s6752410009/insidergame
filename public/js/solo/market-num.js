/**
 * ตลาดนัดไม่มีวันหลับ — เลขใหญ่ (mantissa/exponent)
 * ค่าหนึ่งตัว = [m, e] โดย 1 <= m < 10 หรือ [0, 0] · เก็บลง JSON ได้ตรงๆ · ไม่มีค่าติดลบ
 */
(function (root, factory) {
    const api = factory();
    if (typeof module === 'object' && module.exports) module.exports = api;
    else root.MarketNum = api;
})(typeof self !== 'undefined' ? self : this, function () {
    'use strict';

    const MAX_E = 9000; // เพดาน: เลขไม่มีวันกลายเป็น Infinity/NaN
    const ZERO = [0, 0];
    const CEILING = [9.99, MAX_E];

    function norm(m, e) {
        if (!(m > 0) || !Number.isFinite(m) || !Number.isFinite(e)) return m === Infinity || e === Infinity ? CEILING.slice() : [0, 0];
        const shift = Math.floor(Math.log10(m));
        let mm = shift === 0 ? m : m / Math.pow(10, shift), ee = e + shift;
        if (mm >= 10) { mm /= 10; ee++; } else if (mm < 1) { mm *= 10; ee--; }
        if (ee > MAX_E) return CEILING.slice();
        if (ee < -12) return [0, 0];
        return [mm, ee];
    }
    const of = x => (Array.isArray(x) ? x : norm(x, 0));
    /** 10^l (l เป็นทศนิยมได้) */
    const pow10 = l => { const e = Math.floor(l); return norm(Math.pow(10, l - e), e); };
    const log10 = a => (a[0] > 0 ? Math.log10(a[0]) + a[1] : -Infinity);
    function add(a, b) {
        if (!a[0]) return b.slice();
        if (!b[0]) return a.slice();
        const d = a[1] - b[1];
        if (d > 17) return a.slice();
        if (d < -17) return b.slice();
        return d >= 0 ? norm(a[0] + b[0] / Math.pow(10, d), a[1]) : norm(b[0] + a[0] / Math.pow(10, -d), b[1]);
    }
    /** a - b, ต่ำสุด 0 */
    function sub(a, b) {
        if (!b[0]) return a.slice();
        const d = a[1] - b[1];
        if (d > 17) return a.slice();
        if (d < 0) return [0, 0];
        return norm(a[0] - b[0] / Math.pow(10, d), a[1]);
    }
    const mul = (a, k) => (Array.isArray(k) ? norm(a[0] * k[0], a[1] + k[1]) : norm(a[0] * k, a[1]));
    const cmp = (a, b) => (!a[0] || !b[0] ? a[0] - b[0] : a[1] !== b[1] ? a[1] - b[1] : a[0] - b[0]);
    const gte = (a, b) => cmp(a, b) >= 0;
    /** a / b เป็นเลขธรรมดา (ใช้ทำหลอดความคืบหน้า) */
    const ratio = (a, b) => (b[0] ? (a[0] / b[0]) * Math.pow(10, Math.max(-300, Math.min(300, a[1] - b[1]))) : 0);
    const toNumber = a => a[0] * Math.pow(10, Math.min(a[1], 300));
    const valid = a => Array.isArray(a) && a.length === 2 && Number.isFinite(a[0]) && Number.isInteger(a[1])
        && ((a[0] === 0 && a[1] === 0) || (a[0] >= 1 && a[0] < 10 && a[1] >= -12 && a[1] <= MAX_E));

    // เลขยก = คำว่า ล้าน กี่ครั้ง: ล้าน² = ล้านล้าน, ล้าน³ = ล้านล้านล้าน (ใช้คำที่คนรู้จัก ไม่ต้องจำตัวย่อ)
    const SUP = '⁰¹²³⁴⁵⁶⁷⁸⁹', up = n => String(n).split('').map(c => SUP[c]).join('');
    /** เลขนี้มีคำว่า ล้าน กี่ครั้ง */
    const millions = a => Math.floor(of(a)[1] / 6);
    /** ชื่อเต็มของหน่วย: ล้านล้านล้าน หรือ เลขศูนย์ 30 ตัว */
    const unitWords = n => (n <= 4 ? 'ล้าน'.repeat(n) : `เลขศูนย์ ${(n * 6).toLocaleString('en-US')} ตัว`);
    function digits(x) {
        const s = x >= 100 ? Math.floor(x).toString() : x >= 10 ? (Math.floor(x * 10 + 1e-9) / 10).toFixed(1) : (Math.floor(x * 100 + 1e-9) / 100).toFixed(2);
        return s.indexOf('.') < 0 ? s : s.replace(/\.?0+$/, '');
    }
    function format(a) {
        a = of(a);
        if (!a[0]) return '0';
        const n = toNumber(a), e = a[1];
        if (n < 10) return digits(n);
        if (e < 5) return Math.floor(n + 1e-9).toLocaleString('en-US');
        if (e < 6) return digits(n / 1e5) + ' แสน';
        if (e < 9) return digits(n / 1e6) + ' ล้าน';
        if (e < 12) return digits(n / 1e9) + ' พันล้าน';
        const g = millions(a), k = e - g * 6, unit = 'ล้าน' + up(g);
        return k < 3 ? digits(a[0] * Math.pow(10, k)) + ' ' + unit : digits(a[0] * Math.pow(10, k - 3)) + ' พัน' + unit;
    }

    return { ZERO, MAX_E, of, norm, pow10, log10, add, sub, mul, cmp, gte, ratio, toNumber, valid, format, millions, unitWords, unit: n => 'ล้าน' + up(n) };
});

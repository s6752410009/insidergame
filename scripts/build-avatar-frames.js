#!/usr/bin/env node
/** วาดกรอบอวาตาร์ทั้งหมด (งานวาดของโปรเจกต์เอง) → public/assets/frames/<id>.svg
 *  ช่องกลางรัศมี 38 จาก 50 ต้องว่าง (pa-inner กว้าง 78%) ยกเว้นเครื่องประดับที่ตั้งใจให้เกยขอบ */
const fs = require('node:fs');
const path = require('node:path');
const { FRAMES } = require('../public/js/playerAvatar');
const OUT = path.join(__dirname, '..', 'public', 'assets', 'frames');
const pt = (r, deg) => { const a = (deg - 90) * Math.PI / 180; return [+(50 + r * Math.cos(a)).toFixed(2), +(50 + r * Math.sin(a)).toFixed(2)]; };
const around = (n, fn, start = 0) => Array.from({ length: n }, (_, i) => fn(start + i * 360 / n, i)).join('');
const at = (r, deg, body, rotate = deg) => { const [x, y] = pt(r, deg); return `<g transform="translate(${x} ${y}) rotate(${rotate})">${body}</g>`; };
const grad = (id, colors, x2 = 1, y2 = 1) => `<linearGradient id="${id}" x1="0" y1="0" x2="${x2}" y2="${y2}">${colors.map((c, i) => `<stop offset="${(i / (colors.length - 1)).toFixed(2)}" stop-color="${c}"/>`).join('')}</linearGradient>`;
/** วงแหวนโลหะ: ตัววง + ขอบเข้มนอก/ใน + เงาสะท้อน */
const ring = (colors, edge, { r = 43, w = 8 } = {}) => ({
    defs: grad('g', colors),
    body: `<circle cx="50" cy="50" r="${r}" fill="none" stroke="url(#g)" stroke-width="${w}"/><circle cx="50" cy="50" r="${r + w / 2}" fill="none" stroke="${edge}" stroke-width="1.2"/><circle cx="50" cy="50" r="${r - w / 2}" fill="none" stroke="${edge}" stroke-width="1.2"/><path d="M${pt(r + 1, 285)} A${r + 1} ${r + 1} 0 0 1 ${pt(r + 1, 350)}" fill="none" stroke="#fff" stroke-opacity=".75" stroke-width="1.8" stroke-linecap="round"/><path d="M${pt(r + 1, 110)} A${r + 1} ${r + 1} 0 0 1 ${pt(r + 1, 150)}" fill="none" stroke="#fff" stroke-opacity=".35" stroke-width="1.5" stroke-linecap="round"/>`
});
const gem = (a, b, s = 1) => `<g transform="scale(${s})"><path d="M0-6 5-1 0 6-5-1Z" fill="${a}" stroke="#fff" stroke-width="1"/><path d="M0-6 5-1H-5Z" fill="${b}"/></g>`;
const star = (r, fill, stroke = 'none') => `<path d="${Array.from({ length: 10 }, (_, i) => { const q = i % 2 ? r * .45 : r, a = (i * 36 - 90) * Math.PI / 180; return (i ? 'L' : 'M') + (q * Math.cos(a)).toFixed(2) + ' ' + (q * Math.sin(a)).toFixed(2); }).join('')}Z" fill="${fill}" stroke="${stroke}" stroke-width="1" stroke-linejoin="round"/>`;
const flame = h => `<path d="M0 ${-h} C4 ${-h * .45} 5 -1 0 4 C-5 -1 -2 ${-h * .3} 0 ${-h}Z"/>`;
const heart = s => `<path transform="scale(${s})" d="M0 5C-9-1-5-7 0-3 5-7 9-1 0 5Z"/>`;
const bolt = s => `<path transform="scale(${s})" d="M2-8-5 1H0L-2 8 5-2H0Z" stroke-linejoin="round"/>`;
const petal = `<path d="M0 0C-4-3-3.5-8 0-7.4 3.5-8 4-3 0 0Z"/>`;
const flower = (a, c) => `<g fill="${a}">${[0, 72, 144, 216, 288].map(d => `<g transform="rotate(${d})">${petal}</g>`).join('')}</g><circle r="2" fill="${c}"/>`;
const leaf = `<path d="M0-6C4-2 4 3 0 6-4 3-4-2 0-6Z"/>`;
const crown = (a, b) => `<path d="M-13 7-15-6-7 0 0-10 7 0 15-6 13 7Z" fill="${a}" stroke="${b}" stroke-width="1.4" stroke-linejoin="round"/><circle cy="-10" r="2.2" fill="#ff4d6d"/><circle cx="-15" cy="-6" r="1.8" fill="#4dabff"/><circle cx="15" cy="-6" r="1.8" fill="#4dabff"/>`;
const ART = {
    bronze() { const x = ring(['#ffd0dc', '#f06f93', '#b83a66', '#ff9db5'], '#7a1f42'); x.body += around(4, d => at(43, d, '<circle r="3.4" fill="#fff0f4" stroke="#b83a66" stroke-width="1.2"/>'), 45); return x; },
    silver() { const x = ring(['#ffffff', '#aeb9cc', '#6f7d95', '#e6ecf5'], '#45516a'); x.body += around(8, d => at(43, d, '<path d="M0-3 2.4 0 0 3-2.4 0Z" fill="#fff" stroke="#5a6780" stroke-width=".8"/>')); return x; },
    gold() { const x = ring(['#fff6b0', '#ffc81f', '#f08c00', '#ffe066'], '#a65a00'); x.body += around(12, d => at(43, d, '<circle r="1.8" fill="#fffbe0"/>')) + at(43, 0, star(7, '#fff3a3', '#d98200'), 0); return x; },
    diamond() { const x = ring(['#f0fdff', '#7fdcff', '#2f8fff', '#c9f4ff'], '#155fc2'); x.body += around(4, d => at(43, d, gem('#36b3ff', '#e8fbff', d === 0 ? 1.15 : .85), d)); return x; },
    fire() { const x = ring(['#ffe14d', '#ff7a00', '#e01818', '#ffb300'], '#8f0f0f', { r: 42, w: 7 }); x.defs += grad('f', ['#ffef7a', '#ff6a00', '#e01818'], 0, 1); x.body = `<g fill="url(#f)" stroke="#b81414" stroke-width=".6">${around(18, (d, i) => at(43, d, flame(i % 2 ? 6 : 7)))}</g>` + x.body; return x; },
    rainbow() { return { defs: '', body: around(72, d => `<path d="M${pt(43, d - .5)} A43 43 0 0 1 ${pt(43, d + 5.6)}" fill="none" stroke="hsl(${d} 95% 58%)" stroke-width="8"/>`) + '<circle cx="50" cy="50" r="47" fill="none" stroke="#fff" stroke-width="1.2"/><circle cx="50" cy="50" r="39" fill="none" stroke="#fff" stroke-width="1.2"/>' }; },
    neon() { return { defs: grad('g', ['#00f0ff', '#7a5cff', '#ff2bd6']), body: '<circle cx="50" cy="50" r="43" fill="none" stroke="url(#g)" stroke-opacity=".28" stroke-width="12"/><circle cx="50" cy="50" r="45.5" fill="none" stroke="url(#g)" stroke-width="2.4" stroke-dasharray="52 8 18 8" stroke-linecap="round"/><circle cx="50" cy="50" r="40.5" fill="none" stroke="#fff" stroke-width="1.6"/>' }; },
    crown() { const x = ring(['#fff3a3', '#ffb800', '#e07b00', '#ffd84d'], '#9a5200'); x.body += around(5, d => at(43, d, '<circle r="3" fill="#ff3b5c" stroke="#fff" stroke-width="1"/>'), 60) + at(40, 0, crown('#ffd43b', '#9a5200'), 0); return x; },
    laurel() { const x = ring(['#fff0a0', '#f5b400', '#c97a00'], '#8a5000', { r: 41, w: 4 }); let l = ''; for (let d = 25; d <= 165; d += 14) l += at(44.5, d, leaf, d + 28) + at(44.5, 360 - d, leaf, -d - 28); x.body += `<g fill="#ffd43b" stroke="#a66300" stroke-width=".8">${l}</g>` + at(44, 180, gem('#ff3b5c', '#ffc2cd', .9), 0); return x; },
    ice() { const x = ring(['#ffffff', '#9be7ff', '#4aa8ff', '#e6fbff'], '#2472c8', { r: 42, w: 6 }); x.body = `<g fill="#bdf0ff" stroke="#2f8fe0" stroke-width=".8">${around(16, (d, i) => at(44, d, `<path d="M-3.2 2 0-${i % 2 ? 4 : 6} 3.2 2Z"/>`))}</g>` + x.body + at(43, 0, '<g stroke="#fff" stroke-width="1.5" stroke-linecap="round">' + [0, 60, 120].map(a => `<path transform="rotate(${a})" d="M0-6.5V6.5M-2-4.5 0-3 2-4.5M-2 4.5 0 3 2 4.5"/>`).join('') + '</g>', 0); return x; },
    sakura() { const x = ring(['#fff0f6', '#ff9ec7', '#f0609b', '#ffd1e3'], '#b8326c', { w: 6 }); x.body += [[20, 1], [55, .75], [140, .8], [200, 1], [235, .7], [320, .85]].map(([d, s]) => at(43, d, `<g transform="scale(${s * .85})">${flower('#ffc9de', '#e0457e')}</g>`)).join(''); return x; },
    galaxy() { const x = ring(['#1b1464', '#6a2cff', '#e83fff', '#2451ff'], '#0d0a3a'); x.body += around(14, (d, i) => at(40.8 + i % 3 * 2, d, `<circle r="${i % 2 ? .8 : 1.3}" fill="#fff"/>`), 7) + at(43, 40, star(5, '#fff')) + at(43, 220, '<circle r="5" fill="#ffb84d"/><ellipse rx="8" ry="2" fill="none" stroke="#fff" stroke-width="1.2" transform="rotate(-20)"/>', 0); return x; },
    lightning() { const x = ring(['#eaf2ff', '#4d7dff', '#1b2fd6', '#62b5ff'], '#0f1a80', { w: 6 }); x.body += `<g fill="#ffe94d" stroke="#1b2fd6" stroke-width="1.2">${around(4, d => at(43, d, bolt(.95), d + 10), 45)}</g>`; return x; },
    heart() { const x = ring(['#ffd6df', '#ff5c8a', '#e0194f', '#ff9db5'], '#a30f3a', { w: 6 }); x.body += `<g fill="#ff2e63" stroke="#fff" stroke-width="1">${around(8, (d, i) => at(43, d, heart(i % 2 ? .65 : 1), 0))}</g>`; return x; },
    stars() { const x = ring(['#3a1c8f', '#7b4dff', '#2a5bff'], '#ffd84d', { w: 7 }); x.body += around(8, (d, i) => at(43, d, star(i % 2 ? 4 : 6, '#ffe14d', '#b87300'))); return x; },
    wings() { const x = ring(['#ffffff', '#cfe2ff', '#8fb4ff', '#ffffff'], '#3f68b8', { r: 41, w: 5 }); const w = [0, 1, 2, 3].map(i => `<path transform="rotate(${-i * 17})" d="M0 0C6-5 14-6 17-${14 - i}C10-12 4-9-1-3Z" fill="${i % 2 ? '#e3eeff' : '#fff'}" stroke="#5c86d6" stroke-width=".8"/>`).join(''); x.body += `<g transform="translate(83 66) rotate(8)">${w}</g><g transform="translate(17 66) scale(-1 1) rotate(8)">${w}</g>` + at(42, 180, gem('#4d9bff', '#e8f3ff', .9), 0); return x; },
    ocean() { const x = ring(['#c9fbff', '#1fb6ff', '#0556c9', '#62e0ff'], '#053a8f'); x.body += `<g fill="none" stroke="#fff" stroke-width="1.7" stroke-linecap="round">${around(10, d => at(43, d, '<path d="M-7 1Q-4-4 0 0T7-1"/>'))}</g>` + [[30, 2.2], [48, 1.4], [205, 2]].map(([d, r]) => at(44, d, `<circle r="${r}" fill="#e8fdff" stroke="#0556c9" stroke-width=".6"/>`)).join(''); return x; },
    royal() { const x = ring(['#e9d1ff', '#8a35ff', '#4a0fb8', '#c78bff'], '#ffd43b'); x.body += around(6, (d, i) => at(43, d, gem(i % 2 ? '#ff4d8d' : '#ffd43b', '#fff6d6', .8))); return x; },
    cyber() { return { defs: grad('g', ['#00e5ff', '#2b6bff', '#ff2b6a']), body: '<circle cx="50" cy="50" r="43" fill="none" stroke="#0b1230" stroke-width="10"/><circle cx="50" cy="50" r="45" fill="none" stroke="url(#g)" stroke-width="3" stroke-dasharray="30 6"/><circle cx="50" cy="50" r="40" fill="none" stroke="#00e5ff" stroke-width="1.4" stroke-dasharray="3 3"/>' + around(4, d => at(43, d, '<path d="M-7-4H7L5 4H-5Z" fill="#0b1230" stroke="#00e5ff" stroke-width="1.4"/><path d="M-3 0H3" stroke="#ff2b6a" stroke-width="2"/>'), 45) }; },
    blood() { const x = ring(['#ff6b6b', '#c00020', '#4a0010', '#e0203a'], '#26000a'); x.body += `<g fill="#120308" stroke="#ff3b4f" stroke-width="1">${around(12, (d, i) => at(45, d, `<path d="M-3 3 0-${i % 2 ? 4 : 5} 3 3Z"/>`))}</g>` + at(43, 180, '<path d="M0-6C5 0 4 5 0 5S-5 0 0-6Z" fill="#ff1f3d" stroke="#fff" stroke-width=".8"/>', 0); return x; },
    candy() { return { defs: '', body: '<circle cx="50" cy="50" r="43" fill="none" stroke="#fff" stroke-width="8"/>' + around(16, d => `<path d="M${pt(39, d)} L${pt(47, d + 8)} A47 47 0 0 1 ${pt(47, d + 19)} L${pt(39, d + 11)} A39 39 0 0 0 ${pt(39, d)}Z" fill="#ff3b6b"/>`) + '<circle cx="50" cy="50" r="47" fill="none" stroke="#b8103f" stroke-width="1.2"/><circle cx="50" cy="50" r="39" fill="none" stroke="#b8103f" stroke-width="1.2"/>' }; }
};
fs.mkdirSync(OUT, { recursive: true });
for (const frame of FRAMES) {
    if (frame.id === 'none') continue;
    const art = ART[frame.id]();
    fs.writeFileSync(path.join(OUT, frame.id + '.svg'), `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100"><defs>${art.defs}</defs>${art.body}</svg>\n`);
}
console.log('frames', FRAMES.length - 1);

#!/usr/bin/env node
/**
 * วาดภาพปกเกมเล่นคนเดียวทั้ง 4 เกม (HTML → JPG ผ่าน Chromium) แบบเดียวกับปกเกมกลุ่ม (เช่น ป๊อกเด้ง)
 * ใช้ภาพที่มีในเว็บอยู่แล้ว: ไพ่ public/assets/games/poker/*.svg, ชิป pokdeng/chip-*.svg,
 * อีโมจิ 3D Fluent Emoji (MIT) ใน public/assets/avatars
 * ใช้: node scripts/build-solo-covers.js [wordle|memory|pokdengsolo|solitaire]
 */
const path = require('node:path');
const fs = require('node:fs');
const { chromium } = require('playwright');

const ROOT = path.join(__dirname, '..');
const W = 1280;
const H = 720;
const dataUri = (rel, type) => `data:${type};base64,` + fs.readFileSync(path.join(ROOT, 'public/assets', rel)).toString('base64');
const card = code => dataUri(`games/poker/${code}.svg`, 'image/svg+xml');
const chip = value => dataUri(`games/pokdeng/chip-${value}.svg`, 'image/svg+xml');
const emoji = code => dataUri(`avatars/${code}.webp`, 'image/webp');

const BASE_CSS = `
  *{box-sizing:border-box}
  html,body{margin:0;width:${W}px;height:${H}px;overflow:hidden;font-family:'Noto Sans Thai','Sukhumvit Set','Thonburi',sans-serif}
  .stage{position:absolute;inset:0;overflow:hidden}
  .abs{position:absolute}
  .card{position:absolute;width:200px;height:280px;border-radius:14px;box-shadow:0 18px 34px rgba(0,0,0,.45),0 2px 0 rgba(255,255,255,.08) inset}
  .card img{width:100%;height:100%;display:block;border-radius:14px}
  .grain{position:absolute;inset:0;opacity:.07;background-image:radial-gradient(rgba(255,255,255,.9) 1px,transparent 1px);background-size:5px 5px;mix-blend-mode:overlay}
  .vignette{position:absolute;inset:0;background:radial-gradient(120% 90% at 50% 45%,transparent 45%,rgba(0,0,0,.55) 100%)}
  .spark{position:absolute;width:26px;height:26px;background:#ffd66b;clip-path:polygon(50% 0,61% 39%,100% 50%,61% 61%,50% 100%,39% 61%,0 50%,39% 39%);filter:drop-shadow(0 0 10px rgba(255,214,107,.9))}
`;

const sparks = list => list.map(([x, y, s = 1, o = 1]) => `<div class="spark" style="left:${x}px;top:${y}px;transform:scale(${s});opacity:${o}"></div>`).join('');

/* ---------- 1) ทายคำรายวัน: กระดานตัวอักษรเอียงสามมิติ แถวสุดท้ายทายถูก ---------- */
function wordleHtml() {
    const C = { g: ['#2fae78', '#1d8a5c', '#fff'], y: ['#f1c453', '#c99a2a', '#2a2140'], x: ['#3a3f5c', '#272b44', '#c9cde6'], e: ['rgba(255,255,255,.05)', 'rgba(255,255,255,.02)', '#fff'] };
    const rows = [
        [['ก', 'x'], ['ร', 'y'], ['ะ', 'g'], ['ด', 'x']],
        [['เ', 'y'], ['ส', 'x'], ['น', 'x'], ['ห', 'x']],
        [['ล', 'y'], ['ะ', 'g'], ['ม', 'x'], ['ว', 'x']],
        [['ท', 'g'], ['ะ', 'g'], ['เ', 'g'], ['ล', 'g']],
        [['', 'e'], ['', 'e'], ['', 'e'], ['', 'e']],
        [['', 'e'], ['', 'e'], ['', 'e'], ['', 'e']]
    ];
    const tile = (ch, k, r, c) => {
        const [face, edge, ink] = C[k];
        const win = r === 3;
        return `<div style="position:absolute;left:${c * 128}px;top:${r * 128}px;width:112px;height:112px;border-radius:18px;
            background:linear-gradient(160deg,${face},${edge});box-shadow:0 10px 0 ${k === 'e' ? 'rgba(255,255,255,.03)' : edge},0 22px 30px rgba(0,0,0,.45)${win ? ',0 0 40px rgba(47,174,120,.55)' : ''};
            ${k === 'e' ? 'border:3px solid rgba(255,255,255,.12);' : ''}display:grid;place-items:center;color:${ink};font-size:68px;font-weight:800;line-height:1">${ch}</div>`;
    };
    const grid = rows.map((row, r) => row.map(([ch, k], c) => tile(ch, k, r, c)).join('')).join('');
    return `<div class="stage" style="background:radial-gradient(80% 90% at 70% 40%,#3b2f7a 0%,#1b1840 55%,#0d0c22 100%)">
      <div class="abs" style="left:-120px;top:-160px;width:620px;height:620px;border-radius:50%;background:radial-gradient(circle,rgba(241,196,83,.22),transparent 65%)"></div>
      <div class="abs" style="left:660px;top:30px;width:520px;height:900px;transform:perspective(1100px) rotateY(-24deg) rotateX(10deg) rotateZ(4deg);transform-origin:center">${grid}</div>
      <!-- ตัวอักษรหลุดลอยออกมาด้านซ้าย -->
      ${[['ท', 'g', 150, 170, -14, 1.25], ['ะ', 'y', 330, 300, 10, 1.05], ['ล', 'x', 175, 455, 6, .95], ['เ', 'g', 420, 120, -6, .8]].map(([ch, k, x, y, rot, s]) => {
        const [face, edge, ink] = C[k];
        return `<div class="abs" style="left:${x}px;top:${y}px;width:120px;height:120px;border-radius:20px;transform:rotate(${rot}deg) scale(${s});background:linear-gradient(160deg,${face},${edge});box-shadow:0 10px 0 ${edge},0 26px 40px rgba(0,0,0,.5);display:grid;place-items:center;color:${ink};font-size:74px;font-weight:800">${ch}</div>`;
    }).join('')}
      <img class="abs" src="${emoji('1f525')}" style="left:470px;top:470px;width:130px;filter:drop-shadow(0 14px 22px rgba(0,0,0,.5))">
      ${sparks([[80, 90, 1.2], [560, 70, .8], [520, 360, .7, .8], [1180, 600, 1], [90, 620, .7, .7]])}
      <div class="grain"></div><div class="vignette"></div></div>`;
}

/* ---------- 2) จับคู่การ์ดความจำ: ไพ่คว่ำเป็นแถว คู่ที่เปิดเจอเรืองแสงเชื่อมกัน ---------- */
function memoryHtml() {
    const back = card('back');
    const face = (code, glow) => `<div style="width:100%;height:100%;border-radius:14px;background:linear-gradient(165deg,#fffdf8,#eef0fb);display:grid;place-items:center;
        box-shadow:inset 0 0 0 6px #fff,inset 0 0 0 8px rgba(110,90,200,.25)${glow ? ',0 0 0 4px #ffd66b,0 0 46px rgba(255,214,107,.85)' : ''}">
        <img src="${emoji(code)}" style="width:150px;height:150px;filter:drop-shadow(0 8px 10px rgba(0,0,0,.25))"></div>`;
    // ตาราง 5×2 วางแบบเฉียง ตรงกลางมีคู่จิ้งจอกที่จับคู่ได้ + ใบกำลังพลิก
    const slots = [];
    const cols = 5;
    for (let r = 0; r < 2; r += 1) {
        for (let c = 0; c < cols; c += 1) slots.push({ x: 150 + c * 205 + (r ? 40 : 0), y: 80 + r * 300 });
    }
    const special = { 1: ['face', '1f98a', true], 7: ['face', '1f98a', true], 3: ['flip', '1f984'], 5: ['face', '1f419', false] };
    const cards = slots.map((s, i) => {
        const sp = special[i];
        const tilt = ((i * 37) % 9) - 4;
        if (!sp) return `<div class="card" style="left:${s.x}px;top:${s.y}px;transform:rotate(${tilt}deg)"><img src="${back}"></div>`;
        if (sp[0] === 'flip') return `<div class="card" style="left:${s.x}px;top:${s.y - 20}px;transform:perspective(900px) rotateY(-58deg) rotate(${tilt}deg) translateY(-10px);box-shadow:0 30px 40px rgba(0,0,0,.5)">${face(sp[1], false)}</div>`;
        return `<div class="card" style="left:${s.x}px;top:${s.y - (sp[2] ? 26 : 0)}px;transform:rotate(${tilt}deg) scale(${sp[2] ? 1.06 : 1});z-index:2">${face(sp[1], sp[2])}</div>`;
    }).join('');
    const a = slots[1];
    const b = slots[7];
    return `<div class="stage" style="background:radial-gradient(90% 80% at 50% 45%,#3d2b86 0%,#20184d 55%,#0e0b26 100%)">
      <div class="abs" style="left:50%;top:50%;width:900px;height:520px;margin:-260px 0 0 -450px;border-radius:50%;background:radial-gradient(circle,rgba(255,214,107,.16),transparent 70%)"></div>
      <svg class="abs" width="${W}" height="${H}" style="left:0;top:0;z-index:1"><path d="M ${a.x + 100} ${a.y + 250} C ${a.x + 220} ${a.y + 330}, ${b.x - 60} ${b.y - 40}, ${b.x + 100} ${b.y + 10}"
        stroke="#ffd66b" stroke-width="6" fill="none" stroke-dasharray="2 16" stroke-linecap="round" style="filter:drop-shadow(0 0 8px rgba(255,214,107,.9))"/></svg>
      ${cards}
      ${sparks([[a.x + 175, a.y - 40, 1.3], [b.x - 30, b.y + 230, 1], [60, 60, .8, .7], [1190, 90, 1], [1200, 640, .7, .7]])}
      <div class="grain"></div><div class="vignette"></div></div>`;
}

/* ---------- 3) ป๊อกเด้งท้าเจ้ามือ: โต๊ะสักหลาดแดง ป๊อก 9 ของเรา ปะทะไพ่คว่ำเจ้ามือ ---------- */
function pokdengSoloHtml() {
    const stack = (value, x, y, n) => Array.from({ length: n }, (_, i) => `<img class="abs" src="${chip(value)}" style="left:${x}px;top:${y - i * 11}px;width:120px;filter:drop-shadow(0 6px 6px rgba(0,0,0,.45))">`).join('');
    return `<div class="stage" style="background:radial-gradient(90% 90% at 45% 60%,#9b1f2a 0%,#6c121c 50%,#33070d 100%)">
      <div class="abs" style="left:-200px;top:330px;width:1700px;height:900px;border-radius:50%;border:4px solid rgba(255,214,107,.35);box-shadow:0 0 0 18px rgba(0,0,0,.12)"></div>
      <div class="abs" style="left:150px;top:390px;width:980px;height:600px;border-radius:50%;border:2px dashed rgba(255,214,107,.22)"></div>
      <!-- เจ้ามือ (มุมขวาบน): ไพ่คว่ำ 2 ใบ + หน้าเจ้ามือ -->
      <div class="card" style="left:860px;top:40px;transform:rotate(-8deg) scale(.82)"><img src="${card('back')}"></div>
      <div class="card" style="left:960px;top:52px;transform:rotate(7deg) scale(.82)"><img src="${card('back')}"></div>
      <div class="abs" style="left:1060px;top:255px;width:150px;height:150px;border-radius:50%;background:radial-gradient(circle at 35% 30%,#2b3160,#121634);box-shadow:0 0 0 6px #ffd66b,0 18px 30px rgba(0,0,0,.5);display:grid;place-items:center">
        <img src="${emoji('1f60e')}" style="width:112px"></div>
      <!-- มือเรา: 4♥ + 5♥ = ป๊อก 9 สองเด้ง -->
      <div class="abs" style="left:250px;top:150px;width:520px;height:520px;border-radius:50%;background:radial-gradient(circle,rgba(255,214,107,.35),transparent 65%)"></div>
      <div class="card" style="left:300px;top:200px;transform:rotate(-12deg) scale(1.22)"><img src="${card('4h')}"></div>
      <div class="card" style="left:460px;top:180px;transform:rotate(9deg) scale(1.22);box-shadow:0 0 0 4px #ffd66b,0 0 50px rgba(255,214,107,.6),0 24px 40px rgba(0,0,0,.5)"><img src="${card('5h')}"></div>
      <div class="abs" style="left:345px;top:560px;padding:12px 30px;border-radius:999px;background:linear-gradient(180deg,#ffe08a,#e9b43c);color:#3a1d05;font-size:44px;font-weight:800;box-shadow:0 10px 0 #a8761b,0 22px 30px rgba(0,0,0,.45)">ป๊อก 9 · x2</div>
      ${stack(100, 820, 520, 6)}${stack(500, 960, 560, 4)}${stack(50, 1080, 470, 5)}
      <img class="abs" src="${chip(10)}" style="left:740px;top:610px;width:110px;transform:rotate(18deg);filter:drop-shadow(0 6px 6px rgba(0,0,0,.45))">
      ${sparks([[250, 120, 1.2], [770, 150, .9], [700, 470, .8, .8], [90, 600, .8, .6], [1200, 40, .8, .7]])}
      <div class="grain"></div><div class="vignette"></div></div>`;
}

/* ---------- 4) ไพ่โซลิแทร์: กองไพ่เรียงลง + ช่องเก็บเอซ ไพ่กำลังบินเข้าช่อง ---------- */
function solitaireHtml() {
    const cascade = (x, y, codes, faceDown) => {
        let html = '';
        for (let i = 0; i < faceDown; i += 1) html += `<div class="card" style="left:${x}px;top:${y + i * 22}px;transform:scale(.9)"><img src="${card('back')}"></div>`;
        codes.forEach((code, i) => { html += `<div class="card" style="left:${x}px;top:${y + faceDown * 22 + i * 62}px;transform:scale(.9)"><img src="${card(code)}"></div>`; });
        return html;
    };
    const slot = x => `<div class="abs" style="left:${x}px;top:46px;width:180px;height:252px;border-radius:14px;border:3px dashed rgba(255,214,107,.45);background:rgba(255,255,255,.04)"></div>`;
    return `<div class="stage" style="background:radial-gradient(90% 90% at 55% 40%,#24407a 0%,#152a55 50%,#0a1530 100%)">
      <div class="abs" style="left:500px;top:20px;width:740px;height:330px;border-radius:24px;background:rgba(0,0,0,.18);box-shadow:inset 0 0 0 2px rgba(255,214,107,.18)"></div>
      ${[530, 700, 870, 1040].map(slot).join('')}
      <div class="card" style="left:520px;top:30px;transform:scale(.9) rotate(-2deg)"><img src="${card('as')}"></div>
      <div class="card" style="left:690px;top:30px;transform:scale(.9) rotate(1deg)"><img src="${card('ah')}"></div>
      <div class="card" style="left:860px;top:30px;transform:scale(.9) rotate(-1deg)"><img src="${card('ac')}"></div>
      <!-- เอซข้าวหลามตัดกำลังบินเข้าช่องสุดท้าย -->
      <svg class="abs" width="${W}" height="${H}" style="left:0;top:0"><path d="M 900 600 C 1010 560, 1110 470, 1120 330" stroke="#ffd66b" stroke-width="6" fill="none" stroke-dasharray="2 16" stroke-linecap="round" style="filter:drop-shadow(0 0 8px rgba(255,214,107,.9))"/></svg>
      <div class="card" style="left:990px;top:350px;transform:rotate(16deg) scale(.95);box-shadow:0 0 0 4px #ffd66b,0 0 50px rgba(255,214,107,.6),0 30px 40px rgba(0,0,0,.55)"><img src="${card('ad')}"></div>
      ${cascade(70, 40, ['ks', 'qh', 'jc', '10d', '9s'], 2)}
      ${cascade(300, 120, ['8h', '7c', '6h'], 3)}
      <img class="abs" src="${emoji('1f3c6')}" style="left:560px;top:430px;width:170px;filter:drop-shadow(0 16px 24px rgba(0,0,0,.5))">
      ${sparks([[540, 400, 1.2], [760, 360, .8], [1200, 300, 1], [1180, 660, .7, .7], [40, 660, .7, .6]])}
      <div class="grain"></div><div class="vignette"></div></div>`;
}

const COVERS = {
    wordle: wordleHtml,
    memory: memoryHtml,
    pokdengsolo: pokdengSoloHtml,
    solitaire: solitaireHtml
};

(async () => {
    const only = process.argv[2];
    const browser = await chromium.launch();
    const page = await browser.newPage({ viewport: { width: W, height: H } });
    for (const [id, build] of Object.entries(COVERS)) {
        if (only && only !== id) continue;
        await page.setContent(`<!doctype html><html><head><meta charset="utf-8"><style>${BASE_CSS}</style></head><body>${build()}</body></html>`);
        await page.evaluate(() => Promise.all(Array.from(document.images).map(img => img.decode().catch(() => {}))));
        await page.waitForTimeout(200);
        const out = path.join(ROOT, 'public/assets/games/solo', id, 'cover.jpg');
        await page.screenshot({ path: out, type: 'jpeg', quality: 84 });
        console.log('cover written', path.relative(ROOT, out));
    }
    await browser.close();
})();

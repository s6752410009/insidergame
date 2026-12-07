#!/usr/bin/env node
/**
 * วาดภาพปกเกม "ปริศนาฆาตกรรม" (HTML → JPG ผ่าน Chromium) แบบเดียวกับ scripts/build-solo-covers.js
 * กระดานสืบคดีสีกรมท่า: รูปผู้ต้องสงสัยโยงด้ายแดง + การ์ดหลักฐาน + แว่นขยายสีทองส่องคนร้าย
 * ใช้ภาพที่มีในเว็บอยู่แล้วเท่านั้น: public/assets/games/blackmarket/*.jpg (ภาพบทและไอคอนหลักฐาน)
 * ผลลัพธ์: public/assets/games/mystery/cover.jpg (1280×720)
 * ภาพแชร์ 1200×630 สร้างต่อด้วย: node scripts/build-og-images.js mystery
 * ใช้: node scripts/build-mystery-cover.js
 */
const path = require('node:path');
const fs = require('node:fs');
const { chromium } = require('playwright');

const ROOT = path.join(__dirname, '..');
const W = 1280;
const H = 720;
const OUT = path.join(ROOT, 'public/assets/games/mystery/cover.jpg');
const art = name => 'data:image/jpeg;base64,' + fs.readFileSync(path.join(ROOT, 'public/assets/games/blackmarket', name + '.jpg')).toString('base64');

// รูปผู้ต้องสงสัย: [ภาพ, x, y, กว้าง, หมุน] — ตัวที่ 2 (index 1) คือคนที่แว่นขยายส่อง
const SUSPECTS = [
    ['boss', 70, 70, 190, -7],
    ['doubleAgent', 330, 120, 220, 4],
    ['fixer', 610, 52, 186, -3],
    ['mole', 120, 382, 182, 5],
    ['broker', 430, 420, 176, -6]
];
// การ์ดหลักฐาน (ไอคอนทองบนพื้นกรมท่า)
const EVIDENCE = [
    ['betray', 668, 330, 150, 8],
    ['intel', 822, 470, 128, -10]
];

function pinOf([, x, y, w]) { return [x + w / 2, y + 2]; }

function coverHtml() {
    const pins = SUSPECTS.map(pinOf).concat(EVIDENCE.map(pinOf));
    // ด้ายแดงโยงหาผู้ต้องสงสัยตัวกลาง (วาดใต้รูป เห็นแค่ช่วงระหว่างหมุด ไม่พาดหน้าคน)
    const links = [[0, 1], [1, 2], [1, 3], [1, 4], [2, 5], [4, 5], [3, 4], [5, 6]];
    const strings = links.map(([a, b]) => {
        const [x1, y1] = pins[a];
        const [x2, y2] = pins[b];
        const mx = (x1 + x2) / 2;
        const my = (y1 + y2) / 2 + 22;
        return `<path d="M${x1} ${y1} Q${mx} ${my} ${x2} ${y2}" />`;
    }).join('');
    const photo = ([img, x, y, w, rot], i) => {
        const h = Math.round(w * 1.22);
        const target = i === 1;
        return `<div class="photo${target ? ' is-target' : ''}" style="left:${x}px;top:${y}px;width:${w}px;height:${h}px;transform:rotate(${rot}deg)">
            <img src="${art(img)}" alt="">
            <span class="tag">${['A', 'B', 'C', 'D', 'E'][i]}</span>
            ${target ? '<span class="ring"></span>' : ''}
          </div>`;
    };
    const evidence = ([img, x, y, w, rot]) => `<div class="evi" style="left:${x}px;top:${y}px;width:${w}px;height:${w}px;transform:rotate(${rot}deg)"><img src="${art(img)}" alt=""></div>`;
    const pinDots = pins.map(([x, y]) => `<span class="pin" style="left:${x - 9}px;top:${y - 9}px"></span>`).join('');
    // แว่นขยาย: เลนส์ขยายหน้าผู้ต้องสงสัยตัวกลาง
    const lensX = 830;
    const lensY = 120;
    const lensR = 170;
    return `<!DOCTYPE html><html><head><meta charset="utf-8"><style>
      *{box-sizing:border-box}
      html,body{margin:0;width:${W}px;height:${H}px;overflow:hidden}
      .stage{position:absolute;inset:0;overflow:hidden;
        background:
          radial-gradient(60% 70% at 72% 38%,rgba(198,40,40,.42) 0%,rgba(198,40,40,0) 60%),
          radial-gradient(70% 80% at 25% 50%,#1b2550 0%,#10173a 45%,#080c20 100%)}
      .grid{position:absolute;inset:0;opacity:.18;
        background-image:linear-gradient(rgba(140,160,255,.25) 1px,transparent 1px),linear-gradient(90deg,rgba(140,160,255,.25) 1px,transparent 1px);
        background-size:48px 48px;mask-image:radial-gradient(80% 80% at 40% 50%,#000 30%,transparent 85%)}
      .photo{position:absolute;padding:9px 9px 30px;border-radius:6px;
        background:linear-gradient(170deg,#2a3150,#171c33);
        box-shadow:0 0 0 1px rgba(245,200,107,.35),0 22px 40px rgba(0,0,0,.6)}
      .photo img{display:block;width:100%;height:100%;object-fit:cover;border-radius:3px;filter:saturate(.85) contrast(1.08)}
      .photo .tag{position:absolute;left:10px;bottom:5px;font:800 16px/1 'Helvetica Neue',Arial,sans-serif;letter-spacing:2px;color:#f5c86b}
      .photo.is-target{box-shadow:0 0 0 2px #f5c86b,0 0 50px rgba(229,57,53,.55),0 26px 48px rgba(0,0,0,.65)}
      .photo .ring{position:absolute;inset:-18px -22px -12px -16px;border:5px solid #e53935;border-radius:50%;transform:rotate(-8deg);
        box-shadow:0 0 18px rgba(229,57,53,.7);opacity:.92}
      .evi{position:absolute;border-radius:14px;overflow:hidden;box-shadow:0 0 0 1px rgba(245,200,107,.45),0 18px 34px rgba(0,0,0,.6)}
      .evi img{width:100%;height:100%;display:block}
      svg.strings{position:absolute;inset:0;width:${W}px;height:${H}px}
      svg.strings path{fill:none;stroke:#e53935;stroke-width:3.2;stroke-linecap:round;filter:drop-shadow(0 2px 2px rgba(0,0,0,.6))}
      .pin{position:absolute;width:18px;height:18px;border-radius:50%;
        background:radial-gradient(circle at 35% 30%,#ff8a80,#d32f2f 55%,#7f0000);box-shadow:0 4px 6px rgba(0,0,0,.6)}
      .lens{position:absolute;left:${lensX}px;top:${lensY}px;width:${lensR * 2}px;height:${lensR * 2}px;border-radius:50%;overflow:hidden;
        background:#0d1430;box-shadow:inset 0 0 40px rgba(0,0,0,.6)}
      .lens img{position:absolute;left:-120px;top:-40px;width:${lensR * 2 + 200}px;filter:saturate(.9) contrast(1.1)}
      .lens::after{content:'';position:absolute;inset:0;border-radius:50%;
        background:radial-gradient(60% 45% at 32% 22%,rgba(255,255,255,.32),rgba(255,255,255,0) 60%),radial-gradient(100% 100% at 50% 50%,rgba(0,0,0,0) 60%,rgba(8,12,32,.55) 100%)}
      svg.glass{position:absolute;left:0;top:0;width:${W}px;height:${H}px}
      .glow{position:absolute;left:${lensX - 80}px;top:${lensY - 80}px;width:${lensR * 2 + 160}px;height:${lensR * 2 + 160}px;border-radius:50%;
        background:radial-gradient(circle,rgba(245,200,107,.22),rgba(245,200,107,0) 65%)}
      .spark{position:absolute;width:24px;height:24px;background:#ffd66b;clip-path:polygon(50% 0,61% 39%,100% 50%,61% 61%,50% 100%,39% 61%,0 50%,39% 39%);filter:drop-shadow(0 0 10px rgba(255,214,107,.9))}
      .vignette{position:absolute;inset:0;background:radial-gradient(120% 95% at 50% 45%,transparent 50%,rgba(0,0,0,.6) 100%)}
    </style></head><body><div class="stage">
      <div class="grid"></div>
      <svg class="strings" viewBox="0 0 ${W} ${H}">${strings}</svg>
      ${SUSPECTS.map(photo).join('')}
      ${EVIDENCE.map(evidence).join('')}
      ${pinDots}
      <div class="glow"></div>
      <div class="lens"><img src="${art('doubleAgent')}" alt=""></div>
      <svg class="glass" viewBox="0 0 ${W} ${H}">
        <defs>
          <linearGradient id="gold" x1="0" y1="0" x2="1" y2="1">
            <stop offset="0" stop-color="#fff1c1"/><stop offset=".35" stop-color="#f5c86b"/><stop offset=".7" stop-color="#b8862b"/><stop offset="1" stop-color="#7a5414"/>
          </linearGradient>
          <linearGradient id="handle" x1="0" y1="0" x2="1" y2="0">
            <stop offset="0" stop-color="#3a0d10"/><stop offset=".45" stop-color="#b71c1c"/><stop offset=".6" stop-color="#e53935"/><stop offset="1" stop-color="#4a0f12"/>
          </linearGradient>
        </defs>
        <g transform="translate(${lensX + lensR} ${lensY + lensR})">
          <g transform="rotate(42)">
            <rect x="${lensR + 6}" y="-22" width="54" height="44" rx="8" fill="url(#gold)"/>
            <rect x="${lensR + 56}" y="-26" width="150" height="52" rx="26" fill="url(#handle)" stroke="#2a080a" stroke-width="2"/>
            <rect x="${lensR + 70}" y="-14" width="120" height="8" rx="4" fill="rgba(255,255,255,.22)"/>
          </g>
          <circle r="${lensR + 6}" fill="none" stroke="url(#gold)" stroke-width="26"/>
          <circle r="${lensR - 7}" fill="none" stroke="rgba(0,0,0,.45)" stroke-width="3"/>
          <circle r="${lensR + 19}" fill="none" stroke="rgba(255,241,193,.5)" stroke-width="2"/>
        </g>
      </svg>
      <span class="spark" style="left:1180px;top:96px"></span>
      <span class="spark" style="left:820px;top:96px;transform:scale(.7)"></span>
      <span class="spark" style="left:1150px;top:560px;transform:scale(.8);opacity:.85"></span>
      <div class="vignette"></div>
    </div></body></html>`;
}

(async () => {
    fs.mkdirSync(path.dirname(OUT), { recursive: true });
    const browser = await chromium.launch();
    try {
        const page = await browser.newPage({ viewport: { width: W, height: H } });
        await page.setContent(coverHtml());
        await page.waitForTimeout(400);
        await page.screenshot({ path: OUT, type: 'jpeg', quality: 84 });
        console.log('cover written:', path.relative(ROOT, OUT));
    } finally {
        await browser.close();
    }
})().catch(error => { console.error(error); process.exitCode = 1; });

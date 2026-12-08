/**
 * วาดปกโต๊ะเต๋า (ศิลป์ทำเอง: จานแดงทอง ฝาครอบ เต๋า 3D ชิป) → public/assets/games/<mode>/cover.jpg (1280×720)
 * น้ำเต้าปูปลาใช้รูปสัญลักษณ์ใน public/assets/games/fishprawncrab (Fluent Emoji MIT + น้ำเต้า SVG ทำเอง)
 * รัน: node scripts/build-dice-covers.js [hilo] [fishprawncrab]
 */
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const SYM_DIR = path.join(ROOT, 'public', 'assets', 'games', 'fishprawncrab');
const SYMBOLS = ['gourd', 'crab', 'fish', 'chicken', 'prawn', 'tiger'];
const sym = key => {
    const file = fs.existsSync(path.join(SYM_DIR, `${key}.webp`)) ? `${key}.webp` : `${key}.svg`;
    const mime = file.endsWith('.svg') ? 'image/svg+xml' : 'image/webp';
    return `data:${mime};base64,${fs.readFileSync(path.join(SYM_DIR, file)).toString('base64')}`;
};

// จุดเต๋าในกริด 3×3 (คอลัมน์, แถว)
const PIPS = {
    1: [[2, 2]], 2: [[1, 1], [3, 3]], 3: [[1, 1], [2, 2], [3, 3]],
    4: [[1, 1], [3, 1], [1, 3], [3, 3]], 5: [[1, 1], [3, 1], [2, 2], [1, 3], [3, 3]],
    6: [[1, 1], [3, 1], [1, 2], [3, 2], [1, 3], [3, 3]]
};

function faceHtml(mode, face) {
    if (mode === 'fishprawncrab') return `<img src="${sym(SYMBOLS[face - 1])}" alt="">`;
    const red = face === 1 || face === 4;
    return `<div class="pips${red ? ' red' : ''}">${PIPS[face].map(([c, r]) => `<i style="grid-area:${r}/${c}"></i>`).join('')}</div>`;
}

// ลูกเต๋า 3D: หน้า / บน / ขวา
function die(mode, [front, top, right], x, y, size, rx, ry, rz) {
    return `<div class="die" style="left:${x}px;top:${y}px;--s:${size}px;transform:rotateX(${rx}deg) rotateY(${ry}deg) rotateZ(${rz}deg)">
      <div class="f f-front">${faceHtml(mode, front)}</div>
      <div class="f f-top">${faceHtml(mode, top)}</div>
      <div class="f f-right">${faceHtml(mode, right)}</div>
      <div class="f f-left"></div><div class="f f-bottom"></div><div class="f f-back"></div>
    </div>`;
}

const chip = (v, x, y, rot, scale = 1) => `<div class="chip c${v}" style="left:${x}px;top:${y}px;transform:rotate(${rot}deg) scale(${scale})"><b>${v}</b></div>`;
const stack = (v, x, y, n) => Array.from({ length: n }, (_, i) => `<div class="chip flat c${v}" style="left:${x}px;top:${y - i * 9}px;z-index:${10 + i}">${i === n - 1 ? `<b>${v}</b>` : ''}</div>`).join('');

const CONFIG = {
    hilo: {
        title: 'ไฮโล',
        sub: 'ต่ำ · สูง · ไฮ 11 · ตอง',
        pill: '1–10 คน · 10 รอบ · ใส่บอทได้',
        dice: [[[5, 3, 6], 560, 400, 150, -18, 28, -6], [[6, 2, 4], 720, 430, 150, -20, -24, 8], [[4, 1, 5], 870, 380, 150, -16, 34, -10]],
        tiles: [['ต่ำ', '#2f6bd8', '#173a85'], ['ไฮ 11', '#7c4ddb', '#42228a'], ['สูง', '#e0403a', '#8e1d1a']]
    },
    fishprawncrab: {
        title: 'น้ำเต้าปูปลา',
        sub: 'ทายสัญลักษณ์ · ออกกี่ลูกได้เท่านั้น',
        pill: '1–10 คน · 10 รอบ · ใส่บอทได้',
        dice: [[[2, 3, 5], 560, 400, 150, -18, 28, -6], [[3, 1, 6], 720, 430, 150, -20, -24, 8], [[2, 4, 3], 870, 380, 150, -16, 34, -10]],
        symbols: SYMBOLS
    }
};

function html(mode) {
    const c = CONFIG[mode];
    const dice = c.dice.map(([faces, x, y, s, rx, ry, rz]) => die(mode, faces, x, y, s, rx, ry, rz)).join('');
    const strip = mode === 'hilo'
        ? c.tiles.map(([t, a, b]) => `<div class="tile" style="--a:${a};--b:${b}">${t}</div>`).join('')
        : c.symbols.map(k => `<div class="tile sym"><img src="${sym(k)}" alt=""></div>`).join('');
    const titleSize = mode === 'hilo' ? 168 : 104;
    return `<!doctype html><html><head><meta charset="utf-8">
<link href="https://fonts.googleapis.com/css2?family=Bai+Jamjuree:wght@600;700&family=Chakra+Petch:wght@700&display=swap" rel="stylesheet">
<style>
  *{box-sizing:border-box}
  html,body{margin:0;width:1280px;height:720px;overflow:hidden;background:#101830;font-family:'Bai Jamjuree',sans-serif}
  .bg{position:absolute;inset:0;background:radial-gradient(ellipse 70% 80% at 66% 60%,#2b3b5a 0%,#18223a 55%,#0c1222 100%)}
  .kanok{position:absolute;inset:0}
  .rays{position:absolute;left:740px;top:430px;width:1400px;height:1400px;margin:-700px 0 0 -700px;border-radius:50%;
    background:repeating-conic-gradient(from 0deg,rgba(245,200,107,.08) 0 6deg,transparent 6deg 18deg);
    -webkit-mask:radial-gradient(closest-side,#000 30%,transparent 100%)}
  .glow{position:absolute;left:420px;top:250px;width:660px;height:460px;border-radius:50%;background:radial-gradient(closest-side,rgba(245,200,107,.3),transparent)}
  /* จาน */
  .plate{position:absolute;left:440px;top:440px;width:640px;height:230px;border-radius:50%;
    background:radial-gradient(ellipse at 50% 40%,#22345a 0%,#152039 60%,#0d1528 100%);
    box-shadow:0 0 0 10px #c9962f,0 0 0 14px #f5d78a,0 0 0 18px #8a6216,0 40px 70px rgba(0,0,0,.6)}
  /* ฝาครอบ ยกขึ้นเอียง */
  .lid{position:absolute;left:880px;top:150px;width:330px;height:200px;transform:rotate(18deg);
    border-radius:165px 165px 40px 40px / 170px 170px 30px 30px;
    background:radial-gradient(ellipse 60% 70% at 38% 28%,#ff6b5e 0%,#d42a24 38%,#8e1512 100%);
    box-shadow:0 30px 60px rgba(0,0,0,.55),inset 0 -26px 0 -10px #f5c86b,inset 0 -32px 0 -10px #8a6216}
  .lid::before{content:'';position:absolute;left:50%;top:-30px;width:70px;height:46px;margin-left:-35px;border-radius:50%;
    background:radial-gradient(circle at 38% 30%,#fff3c4,#f5c86b 45%,#a87322);box-shadow:0 6px 10px rgba(0,0,0,.4)}
  .lid::after{content:'';position:absolute;inset:26px 40px 56px;border-radius:50%;border:3px solid rgba(255,226,138,.35)}
  /* เต๋า */
  .scene{position:absolute;inset:0;perspective:1200px}
  .die{position:absolute;width:var(--s);height:var(--s);transform-style:preserve-3d;z-index:6}
  .f{position:absolute;inset:0;border-radius:22px;background:radial-gradient(circle at 30% 25%,#ffffff,#f1f3f8 62%,#d6dbe6);
    box-shadow:inset 0 0 0 2px rgba(0,0,0,.06),inset 0 -8px 14px rgba(20,30,60,.14);display:grid;place-items:center;overflow:hidden}
  .f-front{transform:translateZ(calc(var(--s)/2))}
  .f-back{transform:rotateY(180deg) translateZ(calc(var(--s)/2))}
  .f-right{transform:rotateY(90deg) translateZ(calc(var(--s)/2));filter:brightness(.86)}
  .f-left{transform:rotateY(-90deg) translateZ(calc(var(--s)/2))}
  .f-top{transform:rotateX(90deg) translateZ(calc(var(--s)/2));filter:brightness(1.04)}
  .f-bottom{transform:rotateX(-90deg) translateZ(calc(var(--s)/2))}
  .f img{width:78%;height:78%;object-fit:contain;filter:drop-shadow(0 3px 3px rgba(0,0,0,.18))}
  .pips{width:100%;height:100%;display:grid;grid-template:repeat(3,1fr)/repeat(3,1fr);padding:18%}
  .pips i{width:72%;aspect-ratio:1;border-radius:50%;background:radial-gradient(circle at 40% 35%,#3b4d72,#16203a);place-self:center}
  .pips.red i{background:radial-gradient(circle at 40% 35%,#ff6a5e,#b3161a)}
  .shadow{position:absolute;width:150px;height:40px;border-radius:50%;background:rgba(0,0,0,.45);filter:blur(10px);z-index:5}
  /* ชิป */
  .chip{position:absolute;width:92px;height:92px;border-radius:50%;display:grid;place-items:center;z-index:8;
    background:repeating-conic-gradient(from 8deg,var(--a) 0 22deg,#fff 22deg 30deg);
    box-shadow:0 14px 22px rgba(0,0,0,.5),inset 0 0 0 5px rgba(0,0,0,.18)}
  .chip b{width:62%;height:62%;border-radius:50%;background:var(--a);border:3px dashed rgba(255,255,255,.75);display:grid;place-items:center;
    font:700 26px 'Chakra Petch';color:#fff;text-shadow:0 2px 2px rgba(0,0,0,.35)}
  .chip.flat{height:30px;border-radius:50%/50%;background:linear-gradient(180deg,var(--a),color-mix(in oklch,var(--a) 70%,#000));
    box-shadow:0 6px 10px rgba(0,0,0,.4),inset 0 0 0 2px rgba(255,255,255,.35)}
  .chip.flat b{position:absolute;inset:auto;width:60px;height:22px;border-radius:50%;font-size:14px;border-width:2px}
  .c10{--a:#2f6bd8}.c50{--a:#e0403a}.c100{--a:#2b2f3a}.c500{--a:#7c4ddb}
  /* หัวเรื่อง */
  .title{position:absolute;left:64px;top:86px;z-index:20;max-width:560px}
  .title .k{display:inline-flex;gap:10px;align-items:center;font:700 26px 'Bai Jamjuree';color:#f5c86b;letter-spacing:2px}
  .title b{display:block;font-family:'Chakra Petch';font-weight:700;font-size:${titleSize}px;line-height:1.15;color:#f5c86b;margin-top:${mode === 'hilo' ? 6 : 22}px;
    text-shadow:0 5px 0 #8a6216,0 18px 40px rgba(0,0,0,.6);white-space:nowrap}
  .title span{display:block;margin-top:14px;font-size:32px;color:#eef1f8;font-weight:600}
  .title em{display:inline-block;margin-top:22px;font-style:normal;font-size:22px;color:#101830;background:#f5c86b;border-radius:999px;padding:7px 20px;font-weight:700}
  .strip{position:absolute;left:64px;bottom:58px;display:flex;gap:12px;z-index:20}
  .tile{min-width:118px;height:74px;padding:0 18px;border-radius:18px;display:grid;place-items:center;
    font:700 30px 'Chakra Petch';color:#fff;background:linear-gradient(160deg,var(--a),var(--b));
    box-shadow:0 12px 24px rgba(0,0,0,.45),inset 0 0 0 2px rgba(255,226,138,.55)}
  .tile.sym{min-width:0;width:74px;padding:0;background:linear-gradient(160deg,#22345a,#131d36)}
  .tile.sym img{width:54px;height:54px;object-fit:contain}
</style></head><body>
<div class="bg"></div>
<svg class="kanok" width="1280" height="720"><defs><pattern id="k" width="56" height="56" patternUnits="userSpaceOnUse"><g fill="none" stroke="#f5c86b" stroke-opacity=".09" stroke-width="1.4"><path d="M28 5l8 11-8 12-8-12z"/><path d="M28 28l8 11-8 12-8-12z"/><path d="M5 28l11-8 12 8-12 8z"/><path d="M28 28l11-8 12 8-12 8z"/></g></pattern></defs><rect width="1280" height="720" fill="url(#k)"/></svg>
<div class="rays"></div><div class="glow"></div>
<div class="plate"></div>
<div class="shadow" style="left:560px;top:560px"></div><div class="shadow" style="left:722px;top:588px"></div><div class="shadow" style="left:872px;top:540px"></div>
<div class="scene">${dice}</div>
<div class="lid"></div>
${chip(500, 1130, 560, -14)}${chip(100, 1060, 610, 12, 0.9)}${stack(50, 905, 625, 4)}${chip(10, 470, 520, 20, 0.8)}
<div class="title"><div class="k">${mode === 'hilo' ? '🎲' : '🦀'} โต๊ะเต๋า</div><b>${c.title}</b><span>${c.sub}</span><em>${c.pill}</em></div>
<div class="strip">${strip}</div>
</body></html>`;
}

(async () => {
    const only = process.argv.slice(2);
    const modes = Object.keys(CONFIG).filter(m => !only.length || only.includes(m));
    const { chromium } = require('playwright');
    const browser = await chromium.launch();
    try {
        const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
        for (const mode of modes) {
            const out = path.join(ROOT, 'public', 'assets', 'games', mode);
            fs.mkdirSync(out, { recursive: true });
            await page.setContent(html(mode));
            await page.evaluate(() => document.fonts.ready);
            await page.waitForTimeout(400);
            await page.screenshot({ path: path.join(out, 'cover.jpg'), type: 'jpeg', quality: 86 });
            console.log('wrote', `${mode}/cover.jpg`);
        }
    } finally {
        await browser.close();
    }
})().catch(e => { console.error(e); process.exit(1); });

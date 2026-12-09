/**
 * วาดปกเต๋าโกหก (ศิลป์ทำเอง: โต๊ะกรมท่าลายกนก ถ้วยแดงขอบทองแบบฝาครอบโต๊ะเต๋า เต๋าขาวจุดแดง/กรมท่าแบบกระดาน)
 * → public/assets/games/liardice/cover.jpg (1280×720)
 * รัน: node scripts/build-liardice-cover.js   แล้ว node scripts/build-og-images.js liardice
 */
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const PIPS = { 1: [5], 2: [1, 9], 3: [1, 5, 9], 4: [1, 3, 7, 9], 5: [1, 3, 5, 7, 9], 6: [1, 3, 4, 6, 7, 9] };

/** หน้าเต๋าแบน (ไว้บนชิปทาย/แถว) */
function face(v, size, opts = {}) {
    const pips = PIPS[v].map(k => `<i style="grid-area:${Math.ceil(k / 3)}/${((k - 1) % 3) + 1}"></i>`).join('');
    return `<span class="face f${v}${opts.hit ? ' hit' : ''}" style="--f:${size}px">${pips}</span>`;
}
/** เต๋า 3D (หน้า/บน/ข้าง) */
function cube(top, front, side, x, y, size, rot, z = 5, hit = false) {
    const f = (v, cls) => `<div class="cf ${cls} f${v}">${PIPS[v].map(k => `<i style="grid-area:${Math.ceil(k / 3)}/${((k - 1) % 3) + 1}"></i>`).join('')}</div>`;
    return `<div class="cube${hit ? ' hit' : ''}" style="left:${x}px;top:${y}px;--s:${size}px;transform:rotate(${rot}deg);z-index:${z}">
      <div class="c3" >${f(front, 'front')}${f(top, 'top')}${f(side, 'side')}</div></div>`;
}
const cup = (x, y, w, rot, z = 8, lifted = false) => `<div class="cup${lifted ? ' lifted' : ''}" style="left:${x}px;top:${y}px;width:${w}px;transform:rotate(${rot}deg);z-index:${z}"><span class="knob"></span></div>`;

const html = `<!doctype html><html><head><meta charset="utf-8">
<link href="https://fonts.googleapis.com/css2?family=Bai+Jamjuree:wght@600;700&family=Chakra+Petch:wght@700&display=swap" rel="stylesheet">
<style>
  *{box-sizing:border-box}
  html,body{margin:0;width:1280px;height:720px;overflow:hidden;background:#101830;font-family:'Bai Jamjuree',sans-serif}
  .bg{position:absolute;inset:0;background:radial-gradient(ellipse 70% 80% at 70% 55%,#2b3b5a 0%,#18223a 55%,#0c1222 100%)}
  .kanok{position:absolute;inset:0}
  .rays{position:absolute;left:880px;top:390px;width:1400px;height:1400px;margin:-700px 0 0 -700px;border-radius:50%;
    background:repeating-conic-gradient(from 0deg,rgba(245,200,107,.08) 0 6deg,transparent 6deg 18deg);
    -webkit-mask:radial-gradient(closest-side,#000 30%,transparent 100%)}
  .felt{position:absolute;left:520px;top:300px;width:740px;height:330px;border-radius:50%;
    background:radial-gradient(ellipse at 50% 40%,#33466e,#1a2542 72%);box-shadow:inset 0 0 0 6px rgba(245,200,107,.45),inset 0 -14px 0 rgba(0,0,0,.25),0 30px 60px rgba(0,0,0,.5)}
  .face{width:var(--f);height:var(--f);display:inline-grid;grid-template:repeat(3,1fr)/repeat(3,1fr);padding:calc(var(--f)*.12);
    border-radius:22%;background:radial-gradient(circle at 30% 25%,#fff,#e6e9f2);box-shadow:0 3px 0 #6d7790,0 6px 12px rgba(0,0,0,.35);vertical-align:middle}
  .face i{width:80%;height:80%;border-radius:50%;background:#1f2a44;place-self:center}
  .face.f1 i,.face.f4 i{background:#d8312f}
  .face.hit{box-shadow:0 0 0 4px #ffe28a,0 0 26px rgba(255,214,107,.9)}
  .cube{position:absolute;width:var(--s);height:var(--s);perspective:900px}
  .c3{position:absolute;inset:0;transform-style:preserve-3d;transform:rotateX(-22deg) rotateY(-30deg)}
  .cf{position:absolute;inset:0;border-radius:18%;display:grid;grid-template:repeat(3,1fr)/repeat(3,1fr);padding:14%;
    background:radial-gradient(circle at 30% 25%,#fff,#f1f3f8 60%,#d6dbe7);box-shadow:inset 0 0 0 2px rgba(80,90,120,.25);backface-visibility:hidden}
  .cf i{width:66%;height:66%;border-radius:50%;background:#1f2a44;place-self:center;box-shadow:inset 0 2px 2px rgba(0,0,0,.4)}
  .cf.f1 i,.cf.f4 i{background:#d8312f}
  .cf.f1 i{width:82%;height:82%}
  .cf.front{transform:translateZ(calc(var(--s)/2))}
  .cf.top{transform:rotateX(90deg) translateZ(calc(var(--s)/2))}
  .cf.side{transform:rotateY(90deg) translateZ(calc(var(--s)/2))}
  .cube.hit .cf{box-shadow:inset 0 0 0 4px #ffe28a,0 0 24px rgba(255,214,107,.8)}
  .cup{position:absolute;aspect-ratio:1/0.66;border-radius:50% 50% 44% 44%/66% 66% 34% 34%;
    background:radial-gradient(ellipse 50% 30% at 34% 24%,rgba(255,255,255,.42),transparent 70%),
      linear-gradient(180deg,transparent 74%,#f5c86b 74% 82%,#9c7424 82% 86%,transparent 86%),
      radial-gradient(ellipse at 50% 30%,#d83a33,#9c241f 62%,#6e1814);
    box-shadow:0 26px 40px rgba(0,0,0,.55),inset 0 -14px 24px rgba(0,0,0,.35)}
  .cup .knob{position:absolute;left:50%;top:-9%;width:16%;aspect-ratio:1.4;transform:translateX(-50%);border-radius:50% 50% 40% 40%;
    background:radial-gradient(circle at 35% 30%,#fff6d0,#f5c86b 45%,#9c7424)}
  .cup.lifted{filter:drop-shadow(0 30px 30px rgba(0,0,0,.4))}
  .bid{position:absolute;left:640px;top:70px;z-index:30;display:flex;align-items:center;gap:18px;padding:20px 34px 20px 40px;border-radius:40px;
    background:linear-gradient(160deg,#2f4270,#1b2746);border:4px solid #f5c86b;box-shadow:0 0 0 10px rgba(245,200,107,.12),0 30px 50px rgba(0,0,0,.5)}
  .bid b{font:700 120px/1 'Chakra Petch';color:#fff;text-shadow:0 6px 0 rgba(0,0,0,.35)}
  .bid .x{font:700 70px/1 'Chakra Petch';color:#f5c86b}
  .bid .wild{position:absolute;right:-22px;bottom:-24px;display:flex;align-items:center;gap:6px;padding:6px 14px 6px 16px;border-radius:999px;background:#2a3a63;border:2px solid #f5c86b;font:700 30px 'Chakra Petch';color:#f5c86b}
  .liar{position:absolute;left:930px;top:228px;z-index:40;padding:14px 46px 18px;transform:rotate(-6deg);
    background:linear-gradient(180deg,#ef5a44,#b9241f);color:#fff;font:700 64px/1 'Chakra Petch';letter-spacing:1px;
    clip-path:polygon(0 0,100% 0,94% 50%,100% 100%,0 100%,6% 50%);box-shadow:0 20px 40px rgba(0,0,0,.5)}
  .title{position:absolute;left:64px;top:96px;z-index:40;max-width:560px}
  .title .k{display:inline-flex;gap:10px;align-items:center;font:700 26px 'Bai Jamjuree';color:#f5c86b;letter-spacing:2px}
  .title b{display:block;font-family:'Chakra Petch';font-weight:700;font-size:136px;line-height:1.2;color:#f5c86b;margin-top:6px;
    text-shadow:0 5px 0 #0a1226,0 18px 40px rgba(0,0,0,.6);white-space:nowrap}
  .title span{display:block;margin-top:8px;font-size:32px;color:#eef1f8;font-weight:600}
  .title em{display:inline-block;margin-top:22px;font-style:normal;font-size:22px;color:#101830;background:#f5c86b;border-radius:999px;padding:7px 20px;font-weight:700}
  .strip{position:absolute;left:64px;bottom:58px;display:flex;gap:12px;z-index:40}
  .tile{height:74px;padding:0 20px;border-radius:18px;display:flex;align-items:center;gap:10px;
    font:700 28px 'Chakra Petch';color:#fff;background:linear-gradient(160deg,var(--a),var(--b));
    box-shadow:0 12px 24px rgba(0,0,0,.45),inset 0 0 0 2px rgba(255,226,138,.55)}
</style></head><body>
<div class="bg"></div>
<svg class="kanok" width="1280" height="720"><defs><pattern id="k" width="56" height="56" patternUnits="userSpaceOnUse"><g fill="none" stroke="#f5c86b" stroke-opacity=".09" stroke-width="1.4"><path d="M28 5l8 11-8 12-8-12z"/><path d="M28 28l8 11-8 12-8-12z"/><path d="M5 28l11-8 12 8-12 8z"/><path d="M28 28l11-8 12 8-12 8z"/></g></pattern></defs><rect width="1280" height="720" fill="url(#k)"/></svg>
<div class="rays"></div>
<div class="felt"></div>
${cup(548, 372, 180, -6)}
${cup(1086, 380, 160, 8)}
${cup(700, 250, 170, -24, 9, true)}
${cube(2, 5, 3, 740, 430, 86, -6, 12, true)}
${cube(4, 1, 2, 846, 452, 86, 4, 12, true)}
${cube(6, 3, 5, 952, 430, 86, -3, 12)}
${cube(3, 5, 1, 800, 536, 78, 8, 13, true)}
${cube(1, 2, 4, 905, 546, 78, -10, 13)}
<div class="bid"><b>4</b><span class="x">×</span>${face(5, 112)}<span class="wild">+${face(1, 40)}</span></div>
<div class="liar">โกหก!</div>
<div class="title"><div class="k">🎲 เกมเต๋าวงเพื่อน</div><b>เต๋าโกหก</b><span>ทาย · บลัฟ · จับโกหก</span><em>2–6 คน · เต๋า 1 ไวลด์ · ใส่บอทได้</em></div>
<div class="strip">
  <div class="tile" style="--a:#2f6bd8;--b:#173a85">🗣️ ทาย</div>
  <div class="tile" style="--a:#e0403a;--b:#8e1d1a">🤥 โกหก!</div>
  <div class="tile" style="--a:#d9a93c;--b:#2a3a63">🏆 คนสุดท้าย</div>
</div>
</body></html>`;

(async () => {
    const { chromium } = require('playwright');
    const browser = await chromium.launch();
    try {
        const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
        const out = path.join(ROOT, 'public', 'assets', 'games', 'liardice');
        fs.mkdirSync(out, { recursive: true });
        await page.setContent(html);
        await page.evaluate(() => document.fonts.ready);
        await page.waitForTimeout(400);
        await page.screenshot({ path: path.join(out, 'cover.jpg'), type: 'jpeg', quality: 86 });
        console.log('wrote liardice/cover.jpg');
    } finally {
        await browser.close();
    }
})().catch(e => { console.error(e); process.exit(1); });

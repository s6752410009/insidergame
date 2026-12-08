/**
 * วาดปกดัมมี่ (ศิลป์ทำเอง: โต๊ะกรมท่าลายกนก ไพ่หน้าขาววาดด้วย HTML/CSS แบบเดียวกับกระดาน หลังไพ่ poker/back.svg)
 * → public/assets/games/dummy/cover.jpg (1280×720)
 * รัน: node scripts/build-dummy-cover.js   แล้ว node scripts/build-og-images.js dummy
 */
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const BACK = `data:image/svg+xml;base64,${fs.readFileSync(path.join(ROOT, 'public', 'assets', 'games', 'poker', 'back.svg')).toString('base64')}`;
const SUIT = { S: '♠', H: '♥', D: '♦', C: '♣' };
const RED = { H: true, D: true };

function card(id, x, y, rot, opts = {}) {
    const rank = id.slice(0, -1);
    const suit = id.slice(-1);
    const s = `${SUIT[suit]}︎`;
    const badge = opts.speto ? '<span class="b50">50</span>' : '';
    const crown = opts.head ? '<span class="crown">👑</span>' : '';
    const court = /^[JQK]$/.test(rank) ? `<span class="court"><b>${rank}</b><i>${s}</i></span>` : `<span class="pip">${s}</span>`;
    return `<div class="card${RED[suit] ? ' red' : ''}${opts.speto ? ' speto' : ''}${opts.lift ? ' lift' : ''}" style="left:${x}px;top:${y}px;transform:rotate(${rot}deg);z-index:${opts.z || 5}">
      <span class="idx"><b>${rank}</b><i>${s}</i></span>${court}${badge}${crown}</div>`;
}
const back = (x, y, rot, z = 3) => `<img class="back" src="${BACK}" style="left:${x}px;top:${y}px;transform:rotate(${rot}deg);z-index:${z}" alt="">`;

// มือพัด 7 ใบ (มุมมองผู้เล่น) + กองเกิดบนโต๊ะ + กองจั่ว
const fan = ['QS', '2C', '7H', '8H', '9H', 'KD', 'AS'];
const fanHtml = fan.map((id, i) => {
    const t = i - (fan.length - 1) / 2;
    return card(id, 650 + i * 72, 410 + Math.abs(t) * 12, t * 6, { speto: id === 'QS' || id === '2C', lift: id === '2C', z: 20 + i });
}).join('');
const meld = ['10D', 'JD', 'QD'].map((id, i) => card(id, 560 + i * 62, 150, -4, { z: 10 + i, small: true, head: id === 'JD' })).join('');
const set = ['5S', '5H', '5C'].map((id, i) => card(id, 880 + i * 62, 120, 5, { z: 10 + i })).join('');

const html = `<!doctype html><html><head><meta charset="utf-8">
<link href="https://fonts.googleapis.com/css2?family=Bai+Jamjuree:wght@600;700&family=Chakra+Petch:wght@700&display=swap" rel="stylesheet">
<style>
  *{box-sizing:border-box}
  html,body{margin:0;width:1280px;height:720px;overflow:hidden;background:#101830;font-family:'Bai Jamjuree',sans-serif}
  .bg{position:absolute;inset:0;background:radial-gradient(ellipse 70% 80% at 70% 55%,#2b3b5a 0%,#18223a 55%,#0c1222 100%)}
  .kanok{position:absolute;inset:0}
  .rays{position:absolute;left:880px;top:380px;width:1400px;height:1400px;margin:-700px 0 0 -700px;border-radius:50%;
    background:repeating-conic-gradient(from 0deg,rgba(245,200,107,.08) 0 6deg,transparent 6deg 18deg);
    -webkit-mask:radial-gradient(closest-side,#000 30%,transparent 100%)}
  .felt{position:absolute;left:500px;top:70px;width:760px;height:330px;border-radius:40px;
    background:linear-gradient(160deg,rgba(34,52,90,.85),rgba(16,24,48,.85));box-shadow:inset 0 0 0 2px rgba(245,200,107,.35),0 30px 60px rgba(0,0,0,.45)}
  .card{position:absolute;width:120px;height:168px;border-radius:14px;background:#fff;color:#16203a;
    box-shadow:0 14px 26px rgba(0,0,0,.45),inset 0 0 0 1.5px rgba(16,24,48,.14);transform-origin:50% 120%}
  .card.red{color:#d4262b}
  .card.lift{margin-top:-34px;box-shadow:0 0 0 4px #f5c86b,0 22px 40px rgba(0,0,0,.55)}
  .card.speto{box-shadow:0 0 0 3px #e0403a,0 14px 26px rgba(0,0,0,.45)}
  .card.lift.speto{box-shadow:0 0 0 4px #f5c86b,0 22px 40px rgba(0,0,0,.55)}
  .idx{position:absolute;left:10px;top:6px;display:grid;justify-items:center;line-height:1}
  .idx b{font:700 40px 'Chakra Petch'}
  .idx i{font-style:normal;font-size:30px;margin-top:2px}
  .pip{position:absolute;right:10px;bottom:4px;font-size:64px;line-height:1}
  .court{position:absolute;right:8px;bottom:8px;width:62px;height:84px;border-radius:9px;background:linear-gradient(160deg,#fff3d6,#f5d78a);
    box-shadow:inset 0 0 0 2px #c9962f;display:grid;place-items:center;align-content:center;line-height:1}
  .court b{font:700 34px 'Chakra Petch'}.court i{font-style:normal;font-size:24px}
  .b50{position:absolute;right:-12px;top:-14px;padding:3px 9px;border-radius:999px;background:#e0403a;color:#fff;font:700 22px 'Chakra Petch';
    box-shadow:0 0 0 3px #fff,0 6px 10px rgba(0,0,0,.35)}
  .crown{position:absolute;left:50%;top:-30px;margin-left:-20px;font-size:38px;filter:drop-shadow(0 3px 3px rgba(0,0,0,.4))}
  .back{position:absolute;width:120px;height:168px;border-radius:12px;box-shadow:0 12px 22px rgba(0,0,0,.5)}
  .title{position:absolute;left:64px;top:96px;z-index:40;max-width:520px}
  .title .k{display:inline-flex;gap:10px;align-items:center;font:700 26px 'Bai Jamjuree';color:#f5c86b;letter-spacing:2px}
  .title b{display:block;font-family:'Chakra Petch';font-weight:700;font-size:150px;line-height:1.2;color:#f5c86b;margin-top:6px;
    text-shadow:0 5px 0 #8a6216,0 18px 40px rgba(0,0,0,.6);white-space:nowrap}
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
${back(1110, 168, 8)}${back(1104, 160, 3)}${back(1098, 152, -2)}
${meld}${set}
${fanHtml}
<div class="title"><div class="k">🃏 เกมไพ่ไทย</div><b>ดัมมี่</b><span>จั่ว · เก็บ · เกิด · ฝาก · น็อก</span><em>2–4 คน · 3 มือ · ใส่บอทได้</em></div>
<div class="strip">
  <div class="tile" style="--a:#e0403a;--b:#8e1d1a">สเปโต +50</div>
  <div class="tile" style="--a:#c9962f;--b:#7a5512">👑 หัว +50</div>
  <div class="tile" style="--a:#2f6bd8;--b:#173a85">💥 น็อก</div>
</div>
</body></html>`;

(async () => {
    const { chromium } = require('playwright');
    const browser = await chromium.launch();
    try {
        const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
        const out = path.join(ROOT, 'public', 'assets', 'games', 'dummy');
        fs.mkdirSync(out, { recursive: true });
        await page.setContent(html);
        await page.evaluate(() => document.fonts.ready);
        await page.waitForTimeout(400);
        await page.screenshot({ path: path.join(out, 'cover.jpg'), type: 'jpeg', quality: 86 });
        console.log('wrote dummy/cover.jpg');
    } finally {
        await browser.close();
    }
})().catch(e => { console.error(e); process.exit(1); });

/**
 * ศึกปากซอย (solo "soi") character art, step 2 of 2: trims and packs the frames from build-solo-soi-art.py, and draws the previews.
 *
 *   node scripts/build-solo-soi-art.js pack  --raw DIR60 --still DIR130   -> public/assets/games/solo/soi/units/
 *   node scripts/build-solo-soi-art.js sheet --still DIR130 --out DIR     -> units-24.png, units-48px.png
 *   node scripts/build-solo-soi-art.js all   --out DIR                    -> units-24-anim.webp (from the packed atlases)
 *   node scripts/build-solo-soi-art.js strip --raw DIR --unit dog --out DIR   -> dog-strip.png, dog-anim.webp
 *
 * DIR60 = frames rendered with --ppu 60 (2x pixels), DIR130 = stills rendered with --ppu 130. Needs cwebp and img2webp.
 */
const fs = require('fs'), path = require('path'), { execFileSync } = require('child_process');
const { chromium } = require('playwright');
const Defs = require('../public/js/solo/soi-defs.js');
const argv = process.argv.slice(2), arg = (n, d) => argv.includes(n) ? argv[argv.indexOf(n) + 1] : d;
const CLAN_COLOR = { market: '#ff1f3d', temple: '#ffc400', canal: '#14d2ff', rooftop: '#ff3fb0', night: '#b06bff' };
/** --set units | enemies | bosses: which characters, where they go, how the sheet groups them */
const SETS = {
    units: { ids: Defs.UNIT_IDS, defs: Defs.UNITS, looks: Defs.SLOTS, groups: Object.keys(Defs.CLANS).map(c => ({ title: Defs.CLANS[c].title, color: CLAN_COLOR[c], ids: Defs.UNIT_IDS.filter(u => Defs.UNITS[u].clan === c) })) },
    enemies: { ids: Defs.ENEMY_IDS, defs: Defs.ENEMIES, looks: ['base'], groups: Object.keys(Defs.FAMILIES).map((c, i) => ({ title: Defs.FAMILIES[c].title, color: ['#7a45ff', '#43cfff', '#12c9f5', '#ff3fc0', '#c23dff'][i], ids: Defs.ENEMY_IDS.filter(u => Defs.ENEMIES[u].family === c) })) },
    bosses: { ids: Defs.BOSS_IDS, defs: Defs.BOSSES, looks: ['p1', 'p2', 'p3'], groups: [] },
    props: { ids: ['cart', 'cannon', 'gate', 'kidgoat', 'tail', 'wall', 'snack', 'dishes', 'shots'], defs: {}, looks: ['base', 's0', 's1', 's2'], groups: [] }
};
/** the cannon's axle on the cart and the length of its barrel, CSS px from the pivots (y down) */
const CART = { mount: { s0: [41, -69], s1: [43, -68], s2: [47, -65] }, muzzle: 40 };
const SET = arg('--set', 'units'), G = SETS[SET], ids = G.ids;
const OUT = path.join(__dirname, '../public/assets/games/solo/soi', SET);
const uri = f => 'data:image/png;base64,' + fs.readFileSync(f).toString('base64');
const save = (url, f) => fs.writeFileSync(f, Buffer.from(url.split(',')[1], 'base64'));
const ORDER = ['idle', 'walk', 'attack', 'skill', 'hit', 'death'];

/** runs in the page: load, measure the opaque box, shelf-pack */
const PAGE = `
  window.load = u => new Promise((ok, no) => { const i = new Image(); i.onload = () => ok(i); i.onerror = no; i.src = u; });
  window.trim = i => { const c = document.createElement('canvas'); c.width = i.width; c.height = i.height; const x = c.getContext('2d', { willReadFrequently: true }); x.drawImage(i, 0, 0);
    const d = x.getImageData(0, 0, c.width, c.height).data; let a = c.width, b = c.height, r = 0, e = 0;
    for (let y = 0; y < c.height; y++) for (let q = 0; q < c.width; q++) if (d[(y * c.width + q) * 4 + 3] > 8) { if (q < a) a = q; if (q > r) r = q; if (y < b) b = y; if (y > e) e = y; }
    return { x: a, y: b, w: r - a + 1, h: e - b + 1 }; };
  window.pack = async (list) => { const im = await Promise.all(list.map(f => load(f.url))); const t = im.map(trim); const area = t.reduce((s, b) => s + (b.w + 2) * (b.h + 2), 0);
    const W = Math.max(Math.ceil(Math.sqrt(area) * 1.08), ...t.map(b => b.w + 2)); const ord = t.map((b, i) => i).sort((p, q) => t[q].h - t[p].h); let x = 0, y = 0, h = 0; const at = [];
    for (const i of ord) { if (x + t[i].w + 2 > W) { x = 0; y += h; h = 0; } at[i] = { x: x + 1, y: y + 1 }; x += t[i].w + 2; h = Math.max(h, t[i].h + 2); }
    const c = document.createElement('canvas'); c.width = W; c.height = y + h; const g = c.getContext('2d'); t.forEach((b, i) => g.drawImage(im[i], b.x, b.y, b.w, b.h, at[i].x, at[i].y, b.w, b.h));
    return { url: c.toDataURL(), w: W, h: y + h, frames: t.map((b, i) => [at[i].x, at[i].y, b.w, b.h, b.x, b.y]) }; };
  window.fit = async (u, S, pad) => { const i = await load(u), b = trim(i), k = Math.min((S - 2 * pad) / b.w, (S - 2 * pad) / b.h); const c = document.createElement('canvas'); c.width = c.height = S; const g = c.getContext('2d'); g.imageSmoothingQuality = 'high';
    g.drawImage(i, b.x, b.y, b.w, b.h, (S - b.w * k) / 2, S - pad - b.h * k, b.w * k, b.h * k); return c.toDataURL(); };`;
async function page(w = 800, h = 600) { const b = await chromium.launch(); const p = await b.newPage({ viewport: { width: w, height: h } }); await p.setContent('<body></body>'); await p.addScriptTag({ content: PAGE }); return { b, p }; }
function webp(url, f, q) { const t = f + '.png'; save(url, t); execFileSync('cwebp', ['-quiet', '-q', String(q), '-alpha_q', '90', '-m', '6', '-sharp_yuv', t, '-o', f]); fs.unlinkSync(t); return fs.statSync(f).size; }

/** frames on disk for one unit look: { idle: [files], ... } */
let LIST = {};
function frames(dir, u, look) {
    const o = {}, all = LIST[dir] = LIST[dir] || fs.readdirSync(dir), re = new RegExp(`^${u}-${look}-(.+)-(\\d+)\\.png$`), hit = {};
    for (const f of all) { const m = re.exec(f); if (m && m[1] !== 'still') (hit[m[1]] = hit[m[1]] || [])[+m[2]] = path.join(dir, f); }
    for (const a of [...ORDER.filter(k => hit[k]), ...Object.keys(hit).filter(k => !ORDER.includes(k)).sort()]) o[a] = hit[a]; return o;
}
function frames(dir, u, look) { const o = {}; for (const a of ORDER) { const l = []; for (let i = 0; fs.existsSync(path.join(dir, `${u}-${look}-${a}-${i}.png`)); i++) l.push(path.join(dir, `${u}-${look}-${a}-${i}.png`)); if (l.length) o[a] = l; } return o; }

/** soi/manifest.json = every atlas of every set in one file; atlas, card and layer paths are relative to soi/ */
function merge() {
    const root = path.join(OUT, '..'), all = { about: 'rect = [x, y, w, h, dx, dy]: draw the w*h pixels of the atlas at pivot + (dx, dy); divide by the scale of the set for CSS px (1 model unit = 30 CSS px). The pivot is the ground point under the character. units, kidgoat, cart face right; enemies, bosses and the gate are drawn facing left.', fps: {}, sets: {} };
    for (const k of ['units', 'enemies', 'bosses', 'props', 'scenes']) {
        const f = path.join(root, k, k + '.json'); if (!fs.existsSync(f)) continue; const m = JSON.parse(fs.readFileSync(f)); Object.assign(all.fps, m.fps || {});
        if (k === 'scenes') { all.scenes = m; continue; }
        for (const u in m[k]) for (const l in m[k][u]) { const e = m[k][u][l]; if (e.atlas) e.atlas = k + '/' + e.atlas; if (e.card) e.card = k + '/' + e.card; }
        all.sets[k] = { scale: m.scale, items: m[k], ...(m.cart ? { cart: m.cart } : {}), ...(m.moves ? { moves: m.moves } : {}) };
    }
    fs.writeFileSync(path.join(root, 'manifest.json'), JSON.stringify(all));
}
/** district layers: trims each layer, softens what is behind the lanes, paints the sky */
async function scenes() {
    const dir = arg('--raw'), root = path.join(__dirname, '../public/assets/games/solo/soi/scenes'), { b, p } = await page(); await p.addScriptTag({ content: SKYFN }); fs.mkdirSync(root, { recursive: true });
    const M = path.join(root, 'scenes.json'), man = fs.existsSync(M) ? JSON.parse(fs.readFileSync(M)) : {}; Object.assign(man, { about: 'Layers back to front; draw characters of the roof lane after "roof", of the street lane after "street", then "front". rect = [x, y, w, h] in a 1688 x 960 picture (2x pixels). street/roof = y of the two lanes. 1000 field units = the full width.', w: 1688, h: 960, scale: 2, street: 600, roof: 346, order: ['sky', ...LAYERS] }); man.items = man.items || {};
    for (const n of arg('--only', SCENES.join(',')).split(',')) {
        const e = man.items[n] = {}; let sum = 0; const put = (url, l, rect, q) => { const f = `${n}-${l}.webp`; sum += webp(url, path.join(root, f), q); e[l] = { file: 'scenes/' + f, rect }; };
        put(await p.evaluate(([s, n]) => sky(s, 844, 480, n).toDataURL(), [SKIES[n], n]), 'sky', [0, 0, 1688, 960], 80);
        for (const l of LAYERS) { const r = await p.evaluate(async ({ u, l }) => { const i = await load(u), t = trim(i), c = document.createElement('canvas'); c.width = t.w; c.height = t.h; const g = c.getContext('2d'); g.filter = { skyline: 'blur(1.6px) brightness(.82) saturate(.9)', shops: 'blur(.5px) brightness(.86) saturate(.92)', roof: 'brightness(.92)', street: 'brightness(.95)', front: 'brightness(.72)' }[l]; g.drawImage(i, -t.x, -t.y); return { url: c.toDataURL(), t }; }, { u: uri(path.join(dir, `${n}-${l}.png`)), l }); put(r.url, l, [r.t.x, r.t.y, r.t.w, r.t.h], l === 'skyline' ? 68 : 76); }
        console.log(n, (sum / 1024).toFixed(0) + ' KB');
    }
    fs.writeFileSync(M, JSON.stringify(man)); await b.close(); merge();
}

async function pack() {
    const raw = arg('--raw'), still = arg('--still'), { b, p } = await page(); fs.mkdirSync(OUT, { recursive: true });
    const M = path.join(OUT, SET + '.json'), man = fs.existsSync(M) ? JSON.parse(fs.readFileSync(M)) : {}; let total = 0, cards = 0;
    man.about = 'rect = [x, y, w, h, dx, dy]: draw the w*h pixels of the atlas at pivot + (dx, dy); divide by scale for CSS px. The pivot is the ground point under the character.'; man[SET] = man[SET] || {}; if (SET === 'props') man.cart = CART; if (SET === 'bosses') man.moves = 'Frames 0-2 of a move are the telegraph (hold 2 until the engine releases it), 3-4 the release. stun = off balance; phase = played in the look of the new phase.';
    for (const u of ids) for (const look of G.looks) {
        const f = raw ? frames(raw, u, look) : {}, s = still && path.join(still, `${u}-${look}-still-0.png`), e = ((man[SET][u] = man[SET][u] || {})[look] = man[SET][u][look] || {});
        if (Object.keys(f).length) {
            const box = JSON.parse(fs.readFileSync(path.join(raw, 'boxes.json'))), B = box.boxes[u], px = (B[0] + box.room[0]) * box.ppu, ph = (B[3] + box.room[3]) * box.ppu;
            man.scale = box.ppu / 30; man.fps = box.fps; const list = Object.entries(f).flatMap(([a, l]) => l.map(x => ({ a, url: uri(x) }))), r = await p.evaluate(l => pack(l), list);
            const n = webp(r.url, path.join(OUT, `${u}-${look}.webp`), +arg('--q', 82)); total += n; e.atlas = `${u}-${look}.webp`; e.size = [r.w, r.h]; e.anims = {};
            for (const [i, q] of r.frames.entries()) if (q[4] <= 0 || q[5] <= 0 || q[4] + q[2] >= Math.round((B[0] + B[1] + box.room[0] + box.room[1]) * box.ppu) || q[5] + q[3] >= Math.round((B[2] + B[3] + box.room[2] + box.room[3]) * box.ppu)) console.log('CUT OFF', u, look, list[i].a);
            r.frames.forEach((q, i) => (e.anims[list[i].a] = e.anims[list[i].a] || []).push([q[0], q[1], q[2], q[3], Math.round(q[4] - px), Math.round(q[5] - ph)])); console.log(u, look, r.w + 'x' + r.h, (n / 1024).toFixed(1) + ' KB');
        }
        if (SET !== 'props' && s && fs.existsSync(s)) { cards += webp(await p.evaluate(x => fit(x, 176, 6), uri(s)), path.join(OUT, `${u}-${look}-card.webp`), 84); e.card = `${u}-${look}-card.webp`; }
        if (!Object.keys(e).length) delete man[SET][u][look];
    }
    fs.writeFileSync(M, JSON.stringify(man)); merge(); console.log('atlases', (total / 1024).toFixed(0), 'KB, cards', (cards / 1024).toFixed(0), 'KB'); await b.close();
}

const FONT = '<link href="https://fonts.googleapis.com/css2?family=Chakra+Petch:wght@600;700&display=swap" rel="stylesheet">';
const NIGHT = 'background:radial-gradient(90% 60% at 50% 0,#4b35b8 0,transparent 70%),linear-gradient(#1a2068,#141b52)';
async function shot(html, w, f) { const b = await chromium.launch(), p = await b.newPage({ viewport: { width: w, height: 400 } }); await p.setContent(html, { waitUntil: 'networkidle' }); await p.evaluate(() => document.fonts.ready); await p.screenshot({ path: f, fullPage: true }); await b.close(); console.log(f); }
async function sheet() {
    const dir = arg('--still'), out = arg('--out'), { b, p } = await page(); const im = {};
    const t = await Promise.all(ids.map(async u => { const url = uri(path.join(dir, `${u}-base-still-0.png`)); const r = await p.evaluate(async x => { const i = await load(x), q = trim(i), c = document.createElement('canvas'); c.width = q.w; c.height = q.h; c.getContext('2d').drawImage(i, -q.x, -q.y); return { url: c.toDataURL(), w: q.w, h: q.h }; }, url); im[u] = r; }));
    await b.close();
    const cell = u => { const i = im[u], k = Math.min(236 / i.w, 206 / i.h, .62); return `<figure><div class="s"></div><img src="${i.url}" style="width:${i.w * k}px"><figcaption>${G.defs[u].title}</figcaption></figure>`; };
    const rows = G.groups.map(c => `<section style="--c:${c.color}"><h2><i></i>${c.title}</h2><div class="r" style="grid-template-columns:repeat(${Math.max(...G.groups.map(q => q.ids.length))},1fr)">${c.ids.map(cell).join('')}</div></section>`).join('');
    await shot(`${FONT}<style>*{box-sizing:border-box;margin:0}body{width:1600px;padding:34px 40px 40px;color:#fff;font-family:'Chakra Petch',sans-serif;${NIGHT}}h1{font-size:46px;line-height:1.3}
      section{display:flex;align-items:center;margin-top:18px}h2{width:210px;font-size:29px;display:flex;align-items:center;gap:12px}h2 i{width:20px;height:20px;border-radius:50%;background:var(--c)}
      .r{display:grid;grid-template-columns:repeat(5,1fr);gap:14px;flex:1}figure{position:relative;height:276px;border-radius:20px;background:linear-gradient(#34459f,#232f78);display:flex;flex-direction:column;align-items:center;justify-content:flex-end}
      .s{position:absolute;bottom:50px;width:62%;height:20px;border-radius:50%;background:radial-gradient(closest-side,rgba(8,10,40,.6),transparent)}img{position:relative;margin-bottom:6px}figcaption{font-weight:700;font-size:23px;line-height:34px;padding-bottom:10px}</style><h1>${{ units: 'ศึกปากซอย', enemies: 'ฝั่งผี 18 ตัว', bosses: 'บอส 6 ตัว' }[SET]}</h1>${rows}`, 1600, path.join(out, `${SET}-${ids.length}.png`));
    const small = (h, n) => `<p>${n}</p><div class="l">${ids.map(u => { const i = im[u], k = h ? h / Math.max(i.h, i.w * .8) : 30 / 130; return `<img src="${i.url}" style="width:${i.w * k}px">`; }).join('')}</div>`;
    await shot(`<style>*{margin:0}body{width:1180px;padding:20px;font:13px sans-serif;color:#fff;${NIGHT}}.l{display:flex;flex-wrap:wrap;align-items:flex-end;gap:16px;margin:10px 0 24px}</style>${small(48, 'every unit fitted to 48 px')}${small(0, 'real size in the game')}`, 1180, path.join(out, `${SET}-48px.png`));
}

/** district skies, painted here: gradient, stars, moon, clouds (w x h in 2x pixels) */
const SKIES = { market: ['#141a66', '#3a2a9c', '#7a3fb4', '#ffd98a', .8], canal: ['#0f1d5e', '#1f3f98', '#2f78b8', '#bfe4ff', .22], rooftops: ['#1b1462', '#4a2a9c', '#a03f9c', '#ffc4ea', .76], railway: ['#0e1850', '#243a8c', '#4a5cb8', '#cfe0ff', .2], mall: ['#191858', '#2b2880', '#3d3aa0', null, 0] };
const SKYFN = `window.sky = ([a, b, c, moon, mx], W, H, name) => { const k = document.createElement('canvas'); k.width = W; k.height = H; const g = k.getContext('2d'), G = g.createLinearGradient(0, 0, 0, H * .62); G.addColorStop(0, a); G.addColorStop(.55, b); G.addColorStop(1, c); g.fillStyle = G; g.fillRect(0, 0, W, H);
    let s = 7; const r = () => (s = s * 16807 % 2147483647) / 2147483647;
    if (moon) { for (let i = 0; i < 90; i++) { g.globalAlpha = .25 + .6 * r(); g.fillStyle = '#fff'; const q = r() < .12 ? 2.6 : 1.4; g.beginPath(); g.arc(r() * W, r() * H * .42, q, 0, 7); g.fill(); } g.globalAlpha = 1;
      const x = mx * W, y = H * .16, R = name === 'rooftops' ? H * .12 : H * .062, M = g.createRadialGradient(x, y, R * .9, x, y, R * 4); M.addColorStop(0, moon + '66'); M.addColorStop(1, moon + '00'); g.fillStyle = M; g.fillRect(0, 0, W, H); g.fillStyle = moon; g.beginPath(); g.arc(x, y, R, 0, 7); g.fill(); g.globalAlpha = .14; g.fillStyle = b; [[-.3, -.2, .22], [.25, .3, .16], [.3, -.35, .1], [-.2, .4, .12]].forEach(([p, q, t]) => { g.beginPath(); g.arc(x + p * R, y + q * R, t * R, 0, 7); g.fill(); });
      for (let i = 0; i < 7; i++) { const cx = r() * W, cy = H * (.1 + .26 * r()), w = W * (.06 + .08 * r()); g.globalAlpha = .2; g.fillStyle = '#b9b4ff'; g.beginPath(); for (let j = 0; j < 5; j++) g.ellipse(cx + (j - 2) * w * .42, cy - (j % 2) * w * .1, w * .34, w * .13, 0, 0, 7); g.fill(); } g.globalAlpha = 1; }
    return k; };`;
const SCENES = ['market', 'canal', 'rooftops', 'railway', 'mall'], LAYERS = ['skyline', 'shops', 'roof', 'street', 'front'];
/** one look at a district with characters standing in both lanes. Arguments after --who: id@lane@x from the raw folders */
async function look() {
    const dir = arg('--raw'), out = arg('--out'), { b, p } = await page(); await p.addScriptTag({ content: SKYFN }); const list = arg('--only', SCENES.join(',')).split(','), who = arg('--who', '').split(',').filter(Boolean).map(t => t.split('@')); const root = path.join(__dirname, '../public/assets/games/solo/soi');
    const mans = Object.fromEntries(['units', 'enemies', 'bosses', 'props'].filter(k => fs.existsSync(path.join(root, k, k + '.json'))).map(k => [k, JSON.parse(fs.readFileSync(path.join(root, k, k + '.json')))]));
    const cast = who.map(([id, lane, x, anim = 'idle', lk]) => { for (const k in mans) if (mans[k][k][id]) { const e = mans[k][k][id], q = e[lk] || e.base || Object.values(e)[0]; return { url: 'data:image/webp;base64,' + fs.readFileSync(path.join(root, k, q.atlas)).toString('base64'), r: q.anims[anim][0], s: mans[k].scale, lane, x: +x }; } console.log('not packed', id); }).filter(Boolean);
    for (const n of list) {
        const url = await p.evaluate(async ({ n, S, L, cast }) => { const im = []; for (const u of L) im.push(u && await load(u)); const W = 1688, H = 960, c = document.createElement('canvas'); c.width = W; c.height = H; const g = c.getContext('2d'); g.imageSmoothingQuality = 'high'; g.drawImage(sky(S, W, H, n), 0, 0); im.slice(0, 4).forEach(i => i && g.drawImage(i, 0, 0, W, H));
            for (const q of [...cast].sort((a, b) => b.lane - a.lane)) { const i = await load(q.url), k = 2 / q.s, y = q.lane == 1 ? 600 - 254 : 600, [X, Y, w, h, dx, dy] = q.r; g.fillStyle = 'rgba(8,8,40,.35)'; g.beginPath(); g.ellipse(q.x * 1.688, y + 3, 44, 9, 0, 0, 7); g.fill(); g.drawImage(i, X, Y, w, h, q.x * 1.688 + dx * k, y + dy * k, w * k, h * k); }
            if (im[4]) g.drawImage(im[4], 0, 0, W, H); const o = document.createElement('canvas'); o.width = W; o.height = 780; o.getContext('2d').drawImage(c, 0, -90); return o.toDataURL('image/png'); }, { n, S: SKIES[n], L: LAYERS.map(l => { const f = path.join(dir, `${n}-${l}.png`); return fs.existsSync(f) ? uri(f) : null; }), cast });
        save(url, path.join(out, `scene-${n}.png`)); console.log(path.join(out, `scene-${n}.png`));
    }
    await b.close();
}
/** every phase of every boss at one scale, with our dog for size */
async function phases() {
    const dir = arg('--still'), out = arg('--out'), { b, p } = await page(), box = JSON.parse(fs.readFileSync(path.join(dir, 'boxes.json')));
    const cut = async (f, ppu) => { const r = await p.evaluate(async x => { const i = await load(x), q = trim(i), c = document.createElement('canvas'); c.width = q.w; c.height = q.h; c.getContext('2d').drawImage(i, -q.x, -q.y); return { url: c.toDataURL(), w: q.w, h: q.h }; }, uri(f)); return `<img src="${r.url}" style="width:${r.w * 37 / ppu}px">`; };
    const dog = await cut(path.join(arg('--units'), 'dog-base-still-0.png'), 130); let html = '';
    for (const id of ids) { const D = Defs.BOSSES[id]; html += `<section class="n${D.phases.length}"><h2>${D.title}</h2><div>`; for (let i = 0; i < D.phases.length; i++) html += `<figure>${await cut(path.join(dir, `${id}-p${i + 1}-still-0.png`), box.ppu)}<figcaption>${i + 1}. ${D.phases[i].title}</figcaption></figure>`; html += '</div></section>'; }
    await b.close();
    await shot(`${FONT}<style>*{box-sizing:border-box;margin:0}body{width:1700px;padding:34px 40px 40px;color:#fff;font-family:'Chakra Petch',sans-serif;${NIGHT}}h1{font-size:46px;line-height:1.3;display:flex;align-items:flex-end;gap:16px}h1 small{font-size:22px;font-weight:600;margin-left:auto}
      main{display:flex;flex-wrap:wrap;gap:16px;margin-top:16px}section{border-radius:20px;background:linear-gradient(#34459f,#232f78);padding:18px 20px 14px;flex:2 1 600px}section.n3{flex:3 1 880px}h2{font-size:28px}section div{display:flex;justify-content:space-around;align-items:flex-end;min-height:270px}figure{text-align:center}figcaption{font-weight:700;font-size:20px;margin-top:8px}</style><h1>บอส 6 ตัว<small>หมาซอยเทียบขนาด</small>${dog}</h1><main>${html}</main>`, 1700, path.join(out, 'bosses-6.png'));
}

async function strip() {
    const dir = arg('--raw'), u = arg('--unit', 'dog'), look = arg('--look', 'base'), out = arg('--out'), f = frames(dir, u, look), name = { idle: 'ยืน', walk: 'เดิน', attack: 'โจมตี', skill: G.defs[u].skills && G.defs[u].skills[0] ? G.defs[u].skills[0].title : G.defs[u].base ? G.defs[u].base.title : 'สกิล', hit: 'โดนตี', death: 'ล้ม' };
    const box = JSON.parse(fs.readFileSync(path.join(dir, 'boxes.json'))), B = box.boxes[u].map((v, i) => v + box.room[i]), K = 72 / box.ppu;
    await shot(`${FONT}<style>*{margin:0}html{background:#1c2163}body{width:max-content;padding:20px;color:#fff;font:600 16px 'Chakra Petch'}div{display:flex;align-items:center}b{width:110px}</style>${Object.entries(f).map(([a, l]) => `<div><b>${name[a]}</b>${l.map(x => `<img src="${uri(x)}" style="height:210px">`).join('')}</div>`).join('')}`, 400, path.join(out, `${u}-strip.png`));
    if (argv.includes('--still-only')) return;
    // looping preview: every action side by side, each at its own speed, 20 pictures a second
    const acts = Object.keys(f), W = 250, H = 330, tmp = fs.mkdtempSync(path.join(require('os').tmpdir(), 'soi-')), b = await chromium.launch(), p = await b.newPage({ viewport: { width: W * acts.length, height: H } });
    await p.setContent(`${FONT}<style>*{margin:0}</style><canvas width="${W * acts.length}" height="${H}"></canvas>`, { waitUntil: 'networkidle' }); await p.addScriptTag({ content: PAGE }); await p.evaluate(() => document.fonts.load('700 22px "Chakra Petch"', 'กขยืน'));
    await p.evaluate(async d => { window.D = d; D.im = {}; for (const a of D.acts) D.im[a] = await Promise.all(D.f[a].map(load)); }, { acts, f: Object.fromEntries(acts.map(a => [a, f[a].map(uri)])), name, W, H, K, ox: B[0] * box.ppu, oy: B[3] * box.ppu });
    // pictures per frame; the pause before an attack or skill repeats uses the idle frames
    const T = 48, plan = { idle: i => ['idle', Math.floor(i / 3) % 4], walk: i => ['walk', Math.floor(i / 2) % 6], attack: i => { const q = i % 24, s = [3, 3, 2, 3, 2]; let t = q; for (let k = 0; k < 5; k++) { if (t < s[k]) return ['attack', k]; t -= s[k]; } return ['idle', Math.floor(i / 3) % 4]; }, skill: i => { const s = [4, 4, 5, 7]; let t = i; for (let k = 0; k < 4; k++) { if (t < s[k]) return ['skill', k]; t -= s[k]; } return t < 16 ? ['skill', 2 + Math.floor(t / 4) % 2] : ['idle', Math.floor(i / 3) % 4]; }, hit: i => i % 24 < 8 ? ['hit', i % 24 >> 2] : ['idle', Math.floor(i / 3) % 4], death: i => ['death', Math.min(3, i >> 3)] }, files = [];
    for (let i = 0; i < T; i++) {
        const url = await p.evaluate(s => { const c = document.querySelector('canvas'), g = c.getContext('2d'), G = g.createLinearGradient(0, 0, 0, c.height); G.addColorStop(0, '#2b2a86'); G.addColorStop(.74, '#4a37ae'); G.addColorStop(.74, '#2a3473'); G.addColorStop(1, '#1c2458'); g.fillStyle = G; g.fillRect(0, 0, c.width, c.height);
            g.fillStyle = '#ffc928'; s.forEach(([a], k) => { if (a === 'walk') { for (let q = -1; q < 4; q++) { const x = k * D.W + q * 90 + 90 - (window.I * 9) % 90; g.save(); g.beginPath(); g.rect(k * D.W, 0, D.W, D.H); g.clip(); g.fillRect(x, D.H - 34, 44, 4); g.restore(); } } else for (let q = 0; q < 3; q++) g.fillRect(k * D.W + q * 90 + 10, D.H - 34, 44, 4); }); window.I = (window.I || 0) + 1;
            s.forEach(([a, n], k) => { const cx = k * D.W + D.W * .46, cy = D.H - 62, im = D.im[a][n]; const R = g.createRadialGradient(0, 0, 4, 0, 0, 70); R.addColorStop(0, 'rgba(8,10,40,.6)'); R.addColorStop(1, 'rgba(8,10,40,0)'); g.save(); g.translate(cx, cy + 2); g.scale(1, .2); g.fillStyle = R; g.fillRect(-80, -80, 160, 160); g.restore();
                g.imageSmoothingQuality = 'high'; g.drawImage(im, cx - D.ox * D.K, cy - D.oy * D.K, im.width * D.K, im.height * D.K); g.fillStyle = '#fff'; g.font = '700 22px "Chakra Petch"'; g.textAlign = 'center'; g.fillText(D.name[D.acts[k]], k * D.W + D.W / 2, D.H - 8); }); return c.toDataURL(); }, acts.map(a => plan[a](i)));
        const q = path.join(tmp, String(i).padStart(3, '0') + '.png'); save(url, q); files.push(q);
    }
    await b.close(); const dst = path.join(out, `${u}-anim.webp`); execFileSync('img2webp', ['-loop', '0', '-lossy', '-q', '86', '-m', '4', ...files.flatMap(x => ['-d', '50', x]), '-o', dst]); fs.rmSync(tmp, { recursive: true }); console.log(dst, (fs.statSync(dst).size / 1024).toFixed(0) + ' KB');
}
/** one loop with every unit: walk, attack, rest, skill, rest; each starts at another moment */
async function all() {
    const out = arg('--out'), look = arg('--look', 'base'), M = JSON.parse(fs.readFileSync(path.join(OUT, SET + '.json'))), K = +arg('--k', .8), W = 216, H = 226, C = 6, order = G.groups.flatMap(c => c.ids), R = Math.ceil(order.length / C);
    const hold = (a, l) => l.flatMap((n, k) => Array(n).fill([a, k])), idle = n => Array.from({ length: n }, (_, i) => ['idle', Math.floor(i / 3) % 4]);
    const line = [...Array.from({ length: 24 }, (_, i) => ['walk', Math.floor(i / 2) % 6]), ...hold('attack', [3, 3, 2, 3, 3]), ...idle(12), ...hold('skill', [4, 4, 5, 8]), ...idle(12)], T = line.length;
    const tmp = fs.mkdtempSync(path.join(require('os').tmpdir(), 'soi-')), b = await chromium.launch(), p = await b.newPage(), files = [];
    await p.setContent(`${FONT}<canvas width="${W * C}" height="${H * R}"></canvas>`, { waitUntil: 'networkidle' }); await p.addScriptTag({ content: PAGE }); await p.evaluate(() => document.fonts.load('700 16px "Chakra Petch"', 'กขยืน'));
    await p.evaluate(async d => { window.D = d; for (const u of D.list) u.im = await load(u.url); }, { W, H, C, K, list: order.map(u => ({ n: (G.defs[u].names || [G.defs[u].title])[G.looks.indexOf(look)], a: M[SET][u][look].anims, air: G.defs[u].air, url: 'data:image/webp;base64,' + fs.readFileSync(path.join(OUT, M[SET][u][look].atlas)).toString('base64') })) });
    for (let i = 0; i < T; i++) {
        const url = await p.evaluate(s => { const c = document.querySelector('canvas'), g = c.getContext('2d'), { W, H, C, K } = D, G = g.createLinearGradient(0, 0, 0, c.height); G.addColorStop(0, '#2b2a86'); G.addColorStop(1, '#1a2068'); g.fillStyle = G; g.fillRect(0, 0, c.width, c.height);
            D.list.forEach((u, k) => { const x = (k % C) * W, y = Math.floor(k / C) * H, cx = x + W * .46, cy = y + H - 44, [a, n] = s[k], q = u.a[a][n]; g.fillStyle = '#263080'; g.beginPath(); g.roundRect(x + 4, y + 4, W - 8, H - 8, 14); g.fill();
                g.save(); g.translate(cx, cy + 2); g.scale(1, .2); const S = g.createRadialGradient(0, 0, 4, 0, 0, 56); S.addColorStop(0, 'rgba(8,10,40,.6)'); S.addColorStop(1, 'rgba(8,10,40,0)'); g.fillStyle = S; g.fillRect(-60, -60, 120, 120); g.restore();
                g.imageSmoothingQuality = 'high'; g.drawImage(u.im, q[0], q[1], q[2], q[3], cx + q[4] * K, cy + q[5] * K - (u.air ? 12 : 0), q[2] * K, q[3] * K); g.fillStyle = '#fff'; g.font = '700 16px "Chakra Petch"'; g.textAlign = 'center'; g.fillText(u.n, x + W / 2, y + H - 16); }); return c.toDataURL(); }, order.map((_, k) => line[(i + k * 17) % T]));
        const q = path.join(tmp, String(i).padStart(3, '0') + '.png'); save(url, q); files.push(q);
    }
    await b.close(); const dst = path.join(out, `${SET}-${ids.length}-anim${look === 'base' ? '' : '-' + look}.webp`); execFileSync('nice', ['img2webp', '-loop', '0', '-lossy', '-q', '72', '-m', '3', ...files.flatMap(x => ['-d', '50', x]), '-o', dst]); fs.rmSync(tmp, { recursive: true }); console.log(dst, (fs.statSync(dst).size / 1024 / 1024).toFixed(1) + ' MB');
}
({ pack, scenes, merge, look, sheet, phases, strip, all }[argv[0]] || (() => { throw new Error('pack | look | sheet | phases | strip | all'); }))().catch(e => { console.error(e); process.exit(1); });

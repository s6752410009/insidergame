/**
 * ตลาดนัดไม่มีวันหลับ (solo "market") art, step 2 of 2: trims and packs the pictures of build-solo-market-art.py and writes the manifest.
 *
 *   node scripts/build-solo-market-art.js pack --raw DIR [--only stalls,people,ui,fx,props,places,faces]
 *   node scripts/build-solo-market-art.js check
 *   node scripts/build-solo-market-art.js mock --out FILE.png [--scene scene.json]     a 390x844 screen drawn only from the packed files
 *
 * Needs cwebp. The contract for the game is documented in public/assets/games/solo/market/manifest.json ("about" and "draw").
 */
const fs = require('fs'), path = require('path'), { execFileSync } = require('child_process');
const D = require('../public/js/solo/market-defs.js');
const argv = process.argv.slice(2), arg = (n, d) => argv.includes(n) ? argv[argv.indexOf(n) + 1] : d;
const ROOT = path.join(__dirname, '../public/assets/games/solo/market'), MAN = path.join(ROOT, 'manifest.json');
let chromium; try { ({ chromium } = require('playwright')); } catch { ({ chromium } = require(path.join(__dirname, '../../../node_modules/playwright'))); }
const CELL = { w: 116, h: 130 }, uri = f => `data:image/${f.endsWith('png') ? 'png' : 'webp'};base64,` + fs.readFileSync(f).toString('base64');

/** runs in the page: cut the faint haze of the shadow floor, trim, shelf-pack */
const PAGE = `
  window.load = u => new Promise((ok, no) => { const i = new Image(); i.onload = () => ok(i); i.onerror = no; i.src = u; });
  window.trim = (i, haze) => { const c = document.createElement('canvas'); c.width = i.width; c.height = i.height; const x = c.getContext('2d', { willReadFrequently: true }); x.drawImage(i, 0, 0); const im = x.getImageData(0, 0, c.width, c.height), d = im.data; let a = c.width, b = c.height, r = 0, e = 0;
    for (let y = 0; y < c.height; y++) for (let q = 0; q < c.width; q++) { const k = (y * c.width + q) * 4 + 3; if (haze && d[k] < 120) d[k] = Math.max(0, (d[k] - haze) * 120 / (120 - haze)); if (d[k] > 6) { if (q < a) a = q; if (q > r) r = q; if (y < b) b = y; if (y > e) e = y; } }
    x.putImageData(im, 0, 0); let m = 0; for (let y = 0; y < c.height; y++) for (const q of [0, c.width - 1]) m = Math.max(m, d[(y * c.width + q) * 4 + 3]); for (let q = 0; q < c.width; q++) for (const y of [0, c.height - 1]) m = Math.max(m, d[(y * c.width + q) * 4 + 3]); return { edge: m, c, x: a, y: b, w: Math.max(1, r - a + 1), h: Math.max(1, e - b + 1), cut: a === 0 || b === 0 || r === i.width - 1 || e === i.height - 1 }; };
  window.pack = async (list, haze) => { const t = (await Promise.all(list.map(load))).map(i => trim(i, haze)); const area = t.reduce((s, b) => s + (b.w + 2) * (b.h + 2), 0);
    const W = Math.max(Math.ceil(Math.sqrt(area) * 1.06), ...t.map(b => b.w + 2)), ord = t.map((b, i) => i).sort((p, q) => t[q].h - t[p].h), at = []; let x = 0, y = 0, h = 0;
    for (const i of ord) { if (x + t[i].w + 2 > W) { x = 0; y += h; h = 0; } at[i] = { x: x + 1, y: y + 1 }; x += t[i].w + 2; h = Math.max(h, t[i].h + 2); }
    const c = document.createElement('canvas'); c.width = W; c.height = y + h; const g = c.getContext('2d'); t.forEach((b, i) => g.drawImage(b.c, b.x, b.y, b.w, b.h, at[i].x, at[i].y, b.w, b.h));
    return { url: c.toDataURL(), size: [W, y + h], frames: t.map((b, i) => [at[i].x, at[i].y, b.w, b.h, b.x, b.y]), cut: t.map(b => b.edge > 10 && b.edge) }; };`;
async function page(w = 800, h = 600, k = 1) { const b = await chromium.launch(), p = await b.newPage({ viewport: { width: w, height: h }, deviceScaleFactor: k }); await p.setContent('<body style="margin:0"></body>'); await p.addScriptTag({ content: PAGE }); return { b, p }; }
function webp(url, f, q) { const t = f + '.png'; fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(t, Buffer.from(url.split(',')[1], 'base64')); execFileSync('cwebp', ['-quiet', '-q', String(q), '-alpha_q', '85', '-m', '6', '-sharp_yuv', t, '-o', f]); fs.unlinkSync(t); return fs.statSync(f).size; }

/** where everything of a place stands, for one market size. x, y in CSS px from the centre of cell 0, y down; z = sort key */
function dressing(place, cols, rows) {
    const L = -66, R = (cols - 1) * CELL.w + 66, top = -(rows - 1) * CELL.h, out = [], add = (img, x, y, z) => out.push({ img, x, y, z: z === undefined ? y : z });
    add('back', (cols - 1) * CELL.w / 2, top - 92, -9999);
    const extra = [], more = (img, x, y, z) => extra.push({ img, x, y, z: z === undefined ? y : z }), mid = (cols - 1) * CELL.w / 2;
    const view = { x: L - 13, y: top - 330, w: R - L + 26, h: 330 - top + 345 };
    if (place === 'air') { // a hall: no light poles
        add('planter', L - 2, 96); add('planter', R + 2, 96); add('bin', R + 2, 150); add('planter', L - 2, top - 40); add('planter', R + 2, top - 40);
        more('rope', mid, 152); more('trolley', L + 10, 168); more('seats', mid, 196); more('trolley', R - 14, 190); return { view, items: out, extra };
    }
    const lines = [64 + 0]; for (let r = 1; r < rows; r += 2) lines.push(-(r + .5) * CELL.h); if (lines[lines.length - 1] > top - 60) lines.push(top - 65);
    for (const y of lines) { add('pole', L, y); add('pole', R, y); }
    for (const y of lines.slice(1)) for (let c = 0; c < cols; c++) add('swag', c * CELL.w, y, 9000);
    for (let i = 0; i < lines.length - 1; i++) for (let y = lines[i]; y > lines[i + 1] + 1; y -= CELL.h) { const h = Math.min(CELL.h, y - lines[i + 1]); if (h > CELL.h * .6) { add('swagside', L, y - CELL.h / 2, 9000); add('swagside', R, y - CELL.h / 2, 9000); } }
    if (place === 'rail') { more('barrier', L + 14, 122); more('barrier', R - 50, 122); add('planter', R - 10, 150); add('bench', mid + 58, 168); add('bin', L + 8, 172); return { view, items: out, extra }; }
    if (place === 'float') { more('rowboat-0', 8, 134); more('rowboat-1', R - 34, 150); more('lotus', mid, 128); more('lotus', L + 6, 188); more('lotus', R - 6, 196); more('lotus', mid + 40, 190); return { view, items: out, extra }; }
    if (place === 'roof') { for (let q = 0; q < rows; q++) more('awning', 0, -q * CELL.h, 8900); add('table', mid, 150); add('planter', R - 16, 130); add('crates', 6, 136); add('bench', mid + 40, 196); return { view, items: out, extra }; }
    if (place === 'beach') { more('lounger-0', 4, 140); more('lounger-1', mid, 156); more('surfboard', R - 12, 128); more('palm', L + 4, 206); more('palm', R - 30, 214); more('campfire', mid + 52, 196); return { view, items: out, extra }; }
    add('crates', 0, 128); add('planter', R - 60, 124); add('planter', R - 18, 130); add('bench', (cols - 1) * CELL.w / 2, 168); add('bin', L + 8, 172); add('table', R - 20, 188);
    return { view, items: out };
}
const ABOUT = {
    about: 'Art of the solo game "market". All positions are CSS px, y down. A frame is [x, y, w, h, dx, dy]: draw the w*h pixels found at x, y of the file at anchor + (dx, dy); w, h, dx, dy are in picture px, divide them by "scale" for CSS px. Ids are the ids of market-defs.js. "ready" lists what is drawn; for anything else use the fallback given in "fallback".',
    draw: ['1. places[p].floor repeated every cell.w x cell.h, one tile centred on every cell centre, over the whole view', '2. places[p].tint of the current phase (globalAlpha = a, blend mode b) over the floor and the back picture only',
        '3. pads: props.pad-plain under every cell of the grid, pad-mark on cells with a mark, pad-select / pad-good / pad-bad while choosing or dragging, pad-next on cells of the next size',
        '4. everything else sorted by z (z = y of its anchor on the ground when not given): stall parts, people, props. A stall at cell y sorts as: back y + 20, person y + 21, front y + 22', '5. swags (z 9000), then effects, then the interface'],
    cells: 'Cell = row * 5 + column, row 0 is the entrance (bottom). Centre of a cell: x = column * 116, y = -row * 130.'
};
async function pack() {
    const raw = arg('--raw'), want = arg('--only', 'stalls,people,ui,fx,props,places,faces').split(','), meta = JSON.parse(fs.readFileSync(path.join(raw, 'meta.json'))), all = fs.readdirSync(raw).filter(f => f.endsWith('.png')).map(f => f.slice(0, -4)), { b, p } = await page();
    const M = fs.existsSync(MAN) ? JSON.parse(fs.readFileSync(MAN)) : {}, sum = {}; Object.assign(M, { version: 1, scale: 2 }, ABOUT);
    const base = n => meta[n] || meta[n.replace(/\.(back|front)$/, '')];
    async function atlas(file, names, q, haze = 0, anchored = true) {
        const r = await p.evaluate(([l, h]) => pack(l, h), [names.map(n => uri(path.join(raw, n + '.png'))), haze]); sum[file.split('/')[0]] = (sum[file.split('/')[0]] || 0) + webp(r.url, path.join(ROOT, file), q);
        r.cut.forEach((c, i) => c && !/floor|back/.test(names[i]) && console.log('CUT OFF', names[i], c)); const o = { file, size: r.size, frames: {} };
        names.forEach((n, i) => { const f = r.frames[i], a = base(n); o.frames[n] = anchored ? [...f.slice(0, 4), Math.round(f[4] - a.ax), Math.round(f[5] - a.ay)] : f.slice(0, 4); }); return o;
    }
    if (want.includes('stalls')) {
        M.stalls = M.stalls || {};
        for (const id of D.STALL_IDS) {
            const e = { tiers: [] };
            for (let t = 0; t < D.TIERS.length; t++) {
                const n = all.filter(x => x === `stall.${id}.${t}` || x.startsWith(`stall.${id}.${t}.`)); if (!n.length) break; const a = await atlas(`stalls/${id}-${t}.webp`, n, 78, 42);
                e.tiers.push({ file: a.file, size: a.size, back: a.frames[`stall.${id}.${t}.back`] || a.frames[`stall.${id}.${t}`], ...(a.frames[`stall.${id}.${t}.front`] ? { front: a.frames[`stall.${id}.${t}.front`] } : {}) });
            }
            if (e.tiers.length) M.stalls[id] = Object.assign(e, e.tiers[0].front ? { person: [4, -11] } : { person: [44, 30] }, SPOT[id] || {});
        }
    }
    if (want.includes('people')) {
        M.people = M.people || {};
        for (const [kind, ids] of Object.entries({ customer: D.CUSTOMER_IDS || Object.keys(D.CUSTOMERS), staff: D.STAFF_IDS || Object.keys(D.STAFF), keeper: ['food', 'drink', 'fashion', 'games', 'service'] })) for (const id of ids) {
            const n = all.filter(x => x.startsWith(`${kind}.${id}.`)).sort(); if (!n.length) continue; const a = await atlas(`people/${kind}-${id}.webp`, n, 76), e = { file: a.file, size: a.size, members: [] };
            for (const x of n) { const [, , j, an, i] = x.split('.'); ((e.members[j] = e.members[j] || {})[an] = e.members[j][an] || [])[i] = a.frames[x]; } (M.people[kind] = M.people[kind] || {})[id] = e;
        }
    }
    const flat = async (key, re, file, q, anchored, name, haze) => { const n = all.filter(x => re.test(x)).sort(); if (!n.length) return; const a = await atlas(file, n, q, haze, anchored), o = { file: a.file, size: a.size, frames: {} }; for (const x of n) { const [k, i] = name(x); if (i === undefined) o.frames[k] = a.frames[x]; else (o.frames[k] = o.frames[k] || [])[i] = a.frames[x]; } M[key] = o; };
    if (want.includes('ui')) { await flat('icons', /^icon\.ui\./, 'ui/icons.webp', 84, false, x => [x.split('.')[2]]); await flat('stallIcons', /^icon\.stall\./, 'ui/stalls.webp', 84, false, x => [x.split('.')[2]]); }
    if (want.includes('fx')) await flat('fx', /^fx\./, 'ui/fx.webp', 84, true, x => [x.split('.')[1], +x.split('.')[2]]);
    if (want.includes('props')) await flat('props', /^(pad|prop)\./, 'ui/props.webp', 80, true, x => [x.startsWith('pad') ? 'pad-' + x.split('.')[1] : x.split('.')[1]], 42);
    if (want.includes('faces')) for (const k of ['staff', 'customer']) await flat('faces' + k[0].toUpperCase() + k.slice(1), new RegExp(`^face\\.${k}\\.`), `ui/faces-${k}.webp`, 82, false, x => [x.split('.')[2]]);
    if (want.includes('events')) await flat('events', /^event\./, 'ui/events.webp', 80, false, x => [x.split('.')[1]]);
    if (want.includes('duos')) await flat('duos', /^duo\./, 'ui/duos.webp', 82, false, x => [x.split('.')[1]]);
    if (want.includes('cards')) await flat('cards', /^card\./, 'ui/cards.webp', 82, false, x => [x.split('.')[1]]);
    if (want.includes('stickers')) await flat('stickers', /^sticker\./, 'ui/stickers.webp', 82, false, x => [x.split('.')[1]]);
    if (want.includes('spec')) await flat('spec', /^spec\./, 'ui/spec.webp', 82, false, x => [x.split('.')[1]]);
    if (want.includes('projects')) await flat('projects', /^proj\./, 'places/projects.webp', 80, true, x => [x.split('.')[1]], 42);
    if (want.includes('festivals')) for (const id of FESTIVAL_IDS) {
        const n = all.filter(x => x.startsWith(`fest.${id}.`)).sort(); if (!n.length) continue; const a = await atlas(`places/festival-${id}.webp`, n, 80, 42);
        (M.festivals = M.festivals || { note: FEST_NOTE, sets: {} }).sets[id] = { file: a.file, size: a.size, frames: Object.fromEntries(n.map(x => [x.split('.')[2], a.frames[x]])) };
    }
    if (want.includes('places')) {
        M.places = M.places || {};
        const tile = (n, f) => { const l = path.join(raw, `place.${n}.floor.png`); if (!fs.existsSync(l)) return null; const kb = webp(uri(l), path.join(ROOT, f), 84); sum.places = (sum.places || 0) + kb; return { file: f, size: [232, 260] }; };
        for (const id of D.LOC_IDS) {
            if (!all.includes(`place.${id}.back`)) continue;
            const bk = await atlas(`places/${id}-back.webp`, [`place.${id}.back`], 78, 42), P = M.places[id] = { floor: tile(id, `places/${id}-floor.webp`), back: { file: bk.file, size: bk.size, frame: Object.values(bk.frames)[0] }, tint: TINT, grids: D.GRID.map(g => ({ cols: g.cols, rows: g.rows, ...dressing(id, g.cols, g.rows) })) };
            const n = all.filter(x => x.startsWith(`pfx.${id}.`)).sort();
            if (n.length) { const a = await atlas(`places/${id}-fx.webp`, n, 80, 42); P.fx = { file: a.file, size: a.size, frames: {} }; for (const x of n) { const k = x.split('.')[2], m = k.match(/^(rain|wave|campfire)-(\d)$/); if (m) (P.fx.frames[m[1]] = P.fx.frames[m[1]] || [])[+m[2]] = a.frames[x]; else P.fx.frames[k] = a.frames[x]; } }
            if (id === 'rail') P.track = tile('rail-track', 'places/rail-track.webp'); if (id === 'float') P.floorLow = tile('float-low', 'places/float-low.webp');
            if (RULES[id]) { P.rules = RULES[id]; P.stateTint = STATE_TINT[id]; }
        }
    }
    if (M.projects) M.projects.note = PROJECT_NOTE;
    for (const k of ['events', 'duos', 'cards', 'stickers', 'spec', 'projects']) PLAN[k].ids = PLAN[k].ids.filter(i => !((M[k] || {}).frames || {})[i]); PLAN.festivals.ids = PLAN.festivals.ids.filter(i => !((M.festivals || {}).sets || {})[i]);
    for (const k of ['stalls', 'places']) PLAN[k].ids = (k === 'stalls' ? D.STALL_IDS : D.LOC_IDS).filter(i => !(M[k] || {})[i]);
    const first = { always: ['ui/icons.webp', 'ui/stalls.webp', 'ui/fx.webp', 'ui/props.webp'], place: ['floor', 'back', 'fx', 'track (rail)', 'floorLow (float, when the tide is low)'], stalls: 'only the current tier of every stall that is placed', festival: 'places/festival-<id>.webp only while it runs', project: 'places/projects.webp once a project is finished', windows: 'ui/events, duos, cards, stickers and spec when their window opens', people: 'keepers and hired staff on stalls, then 6 customers; the rest one by one when the page is idle', later: ['ui/faces-staff.webp', 'ui/faces-customer.webp'] };
    Object.assign(M, LAYOUT, { plan: PLAN, load: first, ready: { stalls: Object.keys(M.stalls || {}), customers: Object.keys((M.people || {}).customer || {}), staff: Object.keys((M.people || {}).staff || {}), places: Object.keys(M.places || {}), ...Object.fromEntries(['events', 'duos', 'cards', 'stickers', 'spec', 'projects'].map(k => [k, Object.keys((M[k] || {}).frames || {})])), festivals: Object.keys((M.festivals || {}).sets || {}) } });
    fs.writeFileSync(MAN, JSON.stringify(M)); console.log(Object.entries(sum).map(([k, v]) => k + ' ' + (v / 1024).toFixed(0) + ' KB').join(', ')); await b.close();
}
const FEST_NOTE = 'While a festival runs: arch at x = centre of the market, y = 232 (entrance); side at both outer edges, x = -30 and last column + 30, y = 238; swag replaces props.swag at the same places and z.';
const PROJECT_NOTE = 'The finished project stands in front of the entrance: x = centre of the market, y = 322, so it never meets the festival arch. One at a time.';
const SPOT = { claw: { side: true }, carousel: { side: true }, photobooth: { side: true }, karaoke: { side: true }, massage: { side: true } };
const EVENT_IDS = 'rain powercut wind heat celeb viral critic busker lostchild wallet oldcouple student rival inspector landlord copycat tour wedding bulk supplier film contest birthday quarrel cat grandma gamble influencerask charity repair traindelay boatjam rooftopparty turtle delay walletback tourdeal kittens criticreturn weddingback graduate firstshop letter library truce'.split(' ');
const FESTIVAL_IDS = 'newyear kidsday chinesenewyear valentine songkran holiday vegfest halloween loykrathong mothersday fathersday'.split(' ');
/** colour over the floor and scenery per night phase */
const TINT = { dusk: { c: '#ff8fc0', a: .42, b: 'multiply' }, peak: null, late: { c: '#3a2fb0', a: .5, b: 'multiply' }, dawn: { c: '#ffb0d8', a: .34, b: 'screen' } };
/** how the special things of a place are used. Numbers are CSS px; names are frames of places[p].fx */
const RULES = {
    rail: { track: 'draw places.rail.track instead of the floor tile on every cell of column index 1, and above and below the market', trackCol: 1, folded: 'state train: on column 1 draw fx folded-<category> (z as back) in place of back + front, without its person and queue', train: { frames: ['train-nose', 'train-mid', 'train-mid'], step: 182, z: 'y of its anchor + 60', note: 'x = centre of column 1. The nose leads, every car follows step px behind (smaller y). It comes from the top and leaves at the bottom; speed about 420 px/s, then repeat with a pause while the state lasts' }, signal: 'fx signal-clear / signal-train beside the first row: x = -8 + 116 * 1.5, y = 72' },
    float: { low: 'state low: use places.float.floorLow as floor tile', boat: 'instead of a pad draw fx boat-<column % 4> at every cell (z -4990); pad-select, pad-good and pad-bad are drawn over it. Let boat and stall bob together: 1.5 px, 3.2 s', rowboat: 'rowboats may drift 12 px sideways' },
    roof: { awning: 'in grids[].extra: a striped eave along the outer side of column index 0, above the stalls', rain: 'state rain: tile the 4 rain frames (116 x 130) over the whole view above everything, 12 per second; fx splash on random floor spots for .25 s', wind: 'state wind: fx gust flies from left to right, 260 px/s, 3 at a time; swags may swing 3 degrees' },
    beach: { wave: 'edge of the sea: the wave frames repeated every 116 px at y = top row centre - 148, z -9998, 2 per second in the order 0 1 2 3', campfire: 'frame list at 8 per second; light it in state night' },
    air: { plane: 'state landing: fx plane crosses behind the last row from left to right, about 200 px/s, y = top row centre - 300, z -9997' }
};
/** colour over floor and scenery for the states that change the light; use it instead of the phase tint */
const STATE_TINT = { beach: { day: { c: '#ffffff', a: .16, b: 'soft-light' }, night: { c: '#2a1f9c', a: .42, b: 'multiply' } }, roof: { rain: { c: '#2b3a8f', a: .34, b: 'multiply' }, wind: { c: '#8f7bff', a: .2, b: 'soft-light' } }, rail: { train: null }, float: {}, air: {} };
const LAYOUT = {
    cell: CELL,
    tap: { x: -58, y: -100, w: 116, h: 130, note: 'tap area of a cell, from its centre; the areas touch without overlapping. Test row 0 first.' },
    customers: {
        note: 'x, y from the cell centre. queue: where people wait, in order, facing the stall with the "wait" frames. Row 0 has more room, so its queue is longer and nothing hides it. lane: people walk along it with "side" (mirror the picture to walk left), then "up" to their place; after buying play "happy" and leave with "side" or "down".',
queueRow0: [[-22, 60], [20, 62], [50, 64], [-52, 66], [0, 80], [34, 86], [-32, 88], [58, 92]], queue: [[-34, 50], [34, 51], [2, 54], [-54, 55], [55, 56]], queueSide: [[-50, 50], [50, 52], [-58, 62], [58, 62]], sideNote: 'use queueSide for stalls whose entry has side: true (machines), so the machine stays visible', laneRow0: 84, lane: 58, side: { left: -66, right: 66, note: 'vertical way between the lanes, x from the first / last column' }, speed: 26, speedNote: 'CSS px per second at the fps in anims; change both together, or the feet slide'
    },
    anims: { side: { fps: 6.5, loop: true }, up: { fps: 5, loop: true }, down: { fps: 5, loop: true }, wait: { fps: .7, loop: true }, happy: { fps: 4, loop: true }, idle: { fps: .8, loop: true }, work: { fps: 5, loop: true } },
    fallback: { stall: 'draw props.pad-plain with stallIcons or icons.lock', customer: 'draw another customer from ready.customers', staff: 'draw people.keeper[category of the stall]', place: 'fair' },
    shadow: { rx: 12, ry: 5, color: 'rgba(22,20,90,.28)', note: 'people have no shadow of their own: fill this ellipse at their anchor first' }
};
module.exports = { dressing };

/** a screen drawn only from the packed files, in the order the manifest describes. scene = { place, cols, rows, phase, selected, stalls: [[id, cell, tier, staff?]] } */
const SCENE = { place: 'fair', cols: 3, rows: 4, phase: 'peak', selected: 1, at: 1.3, stalls: [['thaitea', 0, 2, 'mint'], ['meatball', 1, 3, 'jaew'], ['icecream', 2, 2], ['tee', 5, 2, 'tong'], ['balloon', 6, 2], ['smoothie', 7, 1], ['claw', 10, 2], ['roti', 11, 1], ['karaoke', 12, 1], ['carousel', 15, 2], ['photobooth', 16, 1], ['bag', 17, 0, 'ploy']] };
async function mock() {
    const M = JSON.parse(fs.readFileSync(MAN)), sc = arg('--scene') ? JSON.parse(fs.readFileSync(arg('--scene'))) : SCENE, { b, p } = await page(...(sc.size || [390, 844]), sc.size ? 1 : 2), used = new Set(), need = f => (used.add(f), f);
    const files = {}, pl = M.places[sc.place], put = f => files[need(f)] = uri(path.join(ROOT, f)); [pl.floor.file, pl.back.file, M.props.file, M.fx.file, M.icons.file, M.stallIcons.file].forEach(put);
    const g = pl.grids.find(v => v.cols === sc.cols && v.rows === sc.rows) || dressing(sc.place, sc.cols, sc.rows), draw = [], S = M.scale, spr = (f, r, x, y, z, flip) => { put(f); draw.push({ f, r, x, y, z, flip }); }, prop = (n, x, y, z) => spr(M.props.file, M.props.frames[n], x, y, z);
    const pf = (n, x, y, z, i) => { const f = pl.fx.frames[n]; spr(pl.fx.file, i === undefined ? f : f[i], x, y, z); }, top = -(sc.rows - 1) * 130; if (pl.fx) put(pl.fx.file); const tiles = { floor: sc.state === 'low' ? pl.floorLow.file : pl.floor.file, track: pl.track && pl.track.file }; Object.values(tiles).filter(Boolean).forEach(put);
    for (let r = 0; r < sc.rows; r++) for (let c = 0; c < sc.cols; c++) { const x = c * 116, y = -r * 130, cell = r * 5 + c; if (sc.place === 'float') { pf('boat-' + c % 4, x, y, -4990); continue; } prop((sc.place === 'fair' ? D.STAGE_CELLS.includes(cell) : sc.place === 'rail' ? c === 1 : sc.place === 'roof' ? c === 0 : sc.place === 'beach' && r === 0) && sc.place !== 'rail' ? 'pad-mark' : cell === sc.selected ? 'pad-select' : 'pad-plain', x, y, -5000); }
    for (const i of g.items) if (i.img === 'back') spr(pl.back.file, pl.back.frame, i.x, i.y, i.z); else prop(i.img, i.x, i.y, i.z);
    const cx = (sc.cols - 1) * 58; if (sc.project) { put(M.projects.file); spr(M.projects.file, M.projects.frames[sc.project], cx, 322, 322); }
    if (sc.festival) { const f = M.festivals.sets[sc.festival]; spr(f.file, f.frames.arch, cx, 232, 232); spr(f.file, f.frames.side, -30, 238, 238); spr(f.file, f.frames.side, (sc.cols - 1) * 116 + 30, 238, 238); for (const d of draw) if (d.f === M.props.file && d.r === M.props.frames.swag) { d.f = f.file; d.r = f.frames.swag; } }
    for (const i of g.extra || []) pf(i.img, i.x, i.y, i.z, Array.isArray(pl.fx.frames[i.img][0]) ? 0 : undefined);
    if (sc.place === 'beach') for (let c = -1; c <= sc.cols; c++) pf('wave', c * 116, top - 148, -9998, 1);
    if (sc.state === 'train') [['train-nose', 0], ['train-mid', 1], ['train-mid', 2]].forEach(([n, k]) => pf(n, 116, -60 - k * 182, 0 - k * 182)); if (sc.place === 'rail') pf(sc.state === 'train' ? 'signal-train' : 'signal-clear', 166, 72, 72);
    if (sc.state === 'rain') for (let c = -1; c <= sc.cols; c++) for (let r = -2; r < sc.rows + 3; r++) pf('rain', c * 116, -r * 130, 9500, 0); if (sc.state === 'wind') [[60, -300], [150, -120], [20, 10]].forEach(([x, y]) => pf('gust', x, y, 9500)); if (sc.state === 'landing') pf('plane', 90, top - 300, -9997);
    const cust = Object.keys(M.people.customer); let n = 3; const rnd = () => (n = (n * 1103515245 + 12345) % 2147483648) / 2147483648, shadow = [];
    const man = (kind, id, j, an, i, x, y, z, flip) => { const e = M.people[kind][id], m = e.members[j % e.members.length]; spr(e.file, m[an][i % m[an].length], x, y, z === undefined ? y : z, flip); if (z === undefined) shadow.push([x, y]); };
    for (const [id, cell, tier, staff] of sc.stalls) {
        const x = cell % 5 * 116, r = Math.floor(cell / 5), y = -r * 130, e = M.stalls[id], t = e.tiers[tier]; if (sc.state === 'train' && cell % 5 === 1) { pf('folded-' + D.STALLS[id].cat, x, y, y + 20); continue; } spr(t.file, t.back, x, y, y + 20); if (t.front) spr(t.file, t.front, x, y, y + 22);
        if (t.front || staff) { staff ? man('staff', staff, 0, 'work', 1 + cell, x + e.person[0], y + e.person[1], y + (t.front ? 21 : 30)) : man('keeper', D.STALLS[id].cat, 0, 'idle', cell, x + e.person[0], y + e.person[1], y + 21); }
        const q = e.side ? M.customers.queueSide : r ? M.customers.queue : M.customers.queueRow0, k = cell === sc.selected ? 5 : 1 + Math.floor(rnd() * 3);
        for (let i = 0; i < Math.min(k, q.length); i++) { const u = cust[Math.floor(rnd() * cust.length)]; man('customer', u, i, rnd() < .12 ? 'happy' : 'wait', i, x + q[i][0], y + q[i][1]); }
    }
    for (let r = 0; r < sc.rows; r++) { const u = cust[Math.floor(rnd() * cust.length)], f = rnd() < .5; man('customer', u, 0, 'side', Math.floor(rnd() * 6), [58, 174, 58, 174][r], -r * 130 + (r ? M.customers.lane : M.customers.laneRow0 + 12), undefined, f); }
    const hud = arg('--bare') || sc.size ? '' : HUD(M, f => files[f] || put(f), D.LOCS[sc.place].name); const ox = sc.ox || -g.view.x, oy = sc.oy || 602, size = sc.size || [390, 844], zoom = sc.zoom || 2, px = sc.size || [780, 1688];
    await p.evaluate(async ({ files, draw, shadow, ox, oy, S, tiles, tint, g, hud, size, zoom, px, rows, cols }) => {
        const im = {}; for (const f in files) im[f] = await load(files[f]); document.body.innerHTML = `<canvas width=${px[0]} height=${px[1]} style="position:absolute;left:0;top:0;width:${size[0]}px;height:${size[1]}px"></canvas>` + hud; const c = document.querySelector('canvas').getContext('2d'); c.scale(zoom, zoom); c.imageSmoothingQuality = 'high'; c.translate(ox, oy);
        for (let r = -4; r < rows + 4; r++) for (let q = -3; q < cols + 3; q++) c.drawImage(im[tiles.track && q === 1 ? tiles.track : tiles.floor], q * 116 - 58, -r * 130 - 65, 116, 130);
        draw.sort((a, b) => a.z - b.z); let sh = 0; for (const d of draw) { if (!sh && d.z > -4000) { sh = 1; if (tint) { c.save(); c.globalAlpha = tint.a; c.globalCompositeOperation = tint.b; c.fillStyle = tint.c; c.fillRect(-ox, -oy, px[0] / zoom, px[1] / zoom); c.restore(); } c.fillStyle = 'rgba(22,20,90,.28)'; for (const [x, y] of shadow) { c.beginPath(); c.ellipse(x, y, 12, 5, 0, 0, 7); c.fill(); } }
            const [x, y, w, h, a, b] = d.r; c.save(); c.translate(d.x, d.y); if (d.flip) c.scale(-1, 1); c.drawImage(im[d.f], x, y, w, h, a / S, b / S, w / S, h / S); c.restore(); }
        await Promise.all([400, 500, 600].map(w => document.fonts.load(w + ' 16px Mitr', 'กa1'))); if (!document.fonts.check('600 16px Mitr', 'ก')) console.warn('Mitr not loaded');
    }, { files, draw, shadow, ox, oy, S, tiles, tint: (pl.stateTint || {})[sc.state] || pl.tint[sc.phase], g, hud, size, zoom, px, rows: sc.rows, cols: sc.cols });
    await p.waitForTimeout(1500); const out = arg('--out', 'mock.png'); await p.screenshot({ path: out, ...(out.endsWith('.jpg') ? { type: 'jpeg', quality: 84 } : {}) }); await b.close();
    const kb = [...used].map(f => [f, fs.statSync(path.join(ROOT, f)).size]); console.log('files', kb.length, 'total', (kb.reduce((s, v) => s + v[1], fs.statSync(MAN).size) / 1024).toFixed(0), 'KB with the manifest');
}
/** every frame inside its file and not empty, every id of the game either ready or planned, size of a first screen */
async function check() {
    const M = JSON.parse(fs.readFileSync(MAN)), { b, p } = await page(), bad = []; let n = 0; const list = {}, add = (f, size, fr, name) => (list[f] = list[f] || { size, fr: [] }).fr.push([name, ...fr]);
    for (const [id, e] of Object.entries(M.stalls)) { if (e.tiers.length !== D.TIERS.length) bad.push(id + ' tiers'); e.tiers.forEach((t, i) => ['back', 'front'].forEach(k => t[k] && add(t.file, t.size, t[k], id + i + k))); }
    for (const k in M.people) for (const [id, e] of Object.entries(M.people[k])) e.members.forEach((m, j) => { for (const a of k === 'customer' ? ['side', 'up', 'down', 'wait', 'happy'] : ['idle', 'work', 'happy']) { if (!m[a]) bad.push(`${k} ${id} ${a}`); else m[a].forEach((f, i) => add(e.file, e.size, f, `${id}${j}${a}${i}`)); } });
    for (const [id, e] of Object.entries((M.festivals || {}).sets || {})) for (const [i, f] of Object.entries(e.frames)) add(e.file, e.size, f, id + i);
    for (const k of ['icons', 'stallIcons', 'fx', 'props', 'facesStaff', 'facesCustomer', 'events', 'duos', 'cards', 'stickers', 'spec', 'projects']) if (M[k]) for (const [i, f] of Object.entries(M[k].frames)) (Array.isArray(f[0]) ? f : [f]).forEach(v => add(M[k].file, M[k].size, v, k + i));
    for (const [id, pl] of Object.entries(M.places)) { add(pl.back.file, pl.back.size, pl.back.frame, id + ' back'); if (pl.fx) for (const [i, f] of Object.entries(pl.fx.frames)) (Array.isArray(f[0]) ? f : [f]).forEach(v => add(pl.fx.file, pl.fx.size, v, id + i)); for (const g of pl.grids) { for (const i of g.items) if (i.img !== 'back' && !M.props.frames[i.img]) bad.push(id + ' item ' + i.img); for (const i of g.extra || []) if (!pl.fx.frames[i.img]) bad.push(id + ' extra ' + i.img); } }
    for (const [f, { size, fr }] of Object.entries(list)) { n += fr.length; bad.push(...await p.evaluate(async ([u, size, fr]) => { const i = await load(u), c = document.createElement('canvas'); c.width = i.width; c.height = i.height; const x = c.getContext('2d'); x.drawImage(i, 0, 0); if (i.width !== size[0] || i.height !== size[1]) return ['size ' + fr[0][0]];
        return fr.filter(([, a, b, w, h]) => a < 0 || b < 0 || a + w > i.width || b + h > i.height || !x.getImageData(a, b, w, h).data.some((v, q) => q % 4 === 3 && v > 60)).map(v => v[0]); }, [uri(path.join(ROOT, f)), size, fr])); }
    for (const i of D.STALL_IDS) if (!M.stalls[i] && !M.plan.stalls.ids.includes(i)) bad.push('stall ' + i); for (const k of ['events', 'duos', 'cards', 'stickers', 'spec', 'projects']) { const l = { events: EVENT_IDS, duos: D.DUO_IDS, cards: D.CARD_IDS, stickers: Object.keys(D.CUSTOMERS), spec: D.STALL_IDS.flatMap(i => [i + '-1', i + '-2']), projects: ['stage', 'bench', 'arch', 'playground', 'mural', 'tower'] }[k]; for (const i of l) if (!((M[k] || {}).frames || {})[i] && !M.plan[k].ids.includes(i)) bad.push(k + ' ' + i); } for (const i in D.CUSTOMERS) if (!M.people.customer[i]) bad.push('customer ' + i); for (const i in D.STAFF) if (!M.people.staff[i]) bad.push('staff ' + i);
    const kb = l => (l.reduce((s, f) => s + fs.statSync(path.join(ROOT, f)).size, 0) / 1024).toFixed(0) + ' KB', cu = Object.values(M.people.customer).map(v => v.file), ke = Object.values(M.people.keeper).map(v => v.file), base = ['manifest.json', ...M.load.always, M.places.fair.floor.file, M.places.fair.back.file];
    const big = Object.values(M.stalls).map(s => s.tiers.map(t => t.file).sort((a, c) => fs.statSync(path.join(ROOT, c)).size - fs.statSync(path.join(ROOT, a)).size)[0]);
    console.log(n, 'frames,', bad.length ? 'PROBLEMS ' + bad.join(', ') : 'no problems'); console.log('new player', kb([...base, M.stalls.meatball.tiers[0].file, ke[0], ...cu.slice(0, 6)]), '| full 3x4 with the heaviest looks, 5 keepers, 6 customers', kb([...base, ...big, ...ke, ...cu.slice(0, 6)]), '| same with all customers', kb([...base, ...big, ...ke, ...cu])); await b.close(); if (bad.length) process.exitCode = 1;
}
/** sample interface: layout after Material Design 3 (Apache-2.0), font Mitr (OFL-1.1). Words and numbers are samples, not part of the pictures */
function HUD(M, src, where) {
    const ic = (n, s, set = 'icons') => { const a = M[set], [x, y, w, h] = a.frames[n], k = s / Math.max(w, h); return `<i style="display:inline-block;flex:none;width:${s}px;height:${s}px;position:relative"><i style="position:absolute;left:${(s - w * k) / 2}px;top:${(s - h * k) / 2}px;width:${w * k}px;height:${h * k}px;background:url(${src(a.file)}) -${x * k}px -${y * k}px/${a.size[0] * k}px ${a.size[1] * k}px"></i></i>`; };
    return `<link href="https://fonts.googleapis.com/css2?family=Mitr:wght@400;500;600&display=block" rel="stylesheet"><style>*{box-sizing:border-box;margin:0}body{font-family:Mitr;color:#1b2150;overflow:hidden}.c{background:#fff;border-radius:20px;box-shadow:0 6px 18px rgba(20,24,90,.28)}.a{position:absolute}
.top{left:12px;right:12px;top:14px;display:flex;gap:8px}.cash{flex:1;display:flex;align-items:center;gap:8px;padding:6px 12px 6px 8px;height:58px}.cash b{font-size:24px;font-weight:600;line-height:26px;display:block}.cash span{font-size:13px;color:#1769ff;font-weight:500}.loc{height:58px;padding:8px 14px;background:#ef2b45;color:#fff}.loc b{font-size:16px;font-weight:600;display:block;line-height:22px}.loc span{font-size:13px}
.ev{left:12px;top:82px;display:flex;align-items:center;gap:6px;padding:4px 12px 4px 6px;border-radius:16px;font-size:13px;font-weight:500}.g{font-size:18px;font-weight:600;color:#ffe14a;text-shadow:0 2px 0 #b3142e,0 0 6px rgba(120,0,40,.6);display:flex;align-items:center;gap:2px}
.sheet{left:0;right:0;bottom:0;background:#f3f5fc;border-radius:26px 26px 0 0;box-shadow:0 -6px 24px rgba(20,24,90,.35);padding:12px 12px 0}.st{display:flex;align-items:center;gap:12px;padding:10px}.pic{width:66px;height:66px;border-radius:16px;background:#dfe7ff;display:grid;place-items:center;flex:none}.st h3{font-size:18px;font-weight:600;line-height:24px}.lv{font-size:13px;color:#5a628f;display:flex;justify-content:space-between}.bar{height:9px;border-radius:9px;background:#dfe4f6;margin-top:4px}.bar u{display:block;height:100%;width:60%;border-radius:9px;background:#ffb300}
.btn{background:#ef2b45;color:#fff;border-radius:16px;height:66px;width:104px;display:flex;flex-direction:column;align-items:center;justify-content:center;font-weight:600;font-size:17px;line-height:22px;flex:none}.btn small{font-size:14px;font-weight:500;display:flex;gap:4px;align-items:center}nav{display:flex;margin:6px -4px 0;padding-bottom:12px}nav div{flex:1;text-align:center;font-size:12px;font-weight:500;color:#5a628f}nav span{display:grid;place-items:center;width:58px;height:34px;border-radius:17px;margin:0 auto 2px}nav .on{color:#ef2b45}nav .on span{background:#ffd9df}</style>
<div class="a top"><div class="c cash">${ic('coins', 42)}<div><b>1.28 ล้าน</b><span>+4,650 ต่อวินาที</span></div></div><div class="c loc"><b>${where}</b><span>คนแน่น 04:12</span></div></div><div class="a c ev">${ic('event', 30)}วงเด็กซอยขึ้นเวที</div>
<div class="a g" style="left:222px;top:604px">${ic('coin', 18)}+240</div><div class="a g" style="left:12px;top:470px;font-size:15px">+130</div><div class="a g" style="left:326px;top:452px;font-size:15px">+95</div>
<div class="a sheet"><div class="c st"><div class="pic">${ic('meatball', 54, 'stallIcons')}</div><div style="flex:1"><h3>ลูกชิ้นปิ้ง</h3><div class="lv"><span>ระดับ 62</span><span>อีก 38 ร้านใหม่</span></div><div class="bar"><u></u></div></div><div class="btn">อัปเกรด<small>${ic('coin', 16)}34,200</small></div></div><nav>${[['storage', 'แผง', 1], ['staff', 'ลูกทีม'], ['layout', 'จัดผัง'], ['order', 'ออร์เดอร์'], ['skill', 'ความสามารถ']].map(([i, t, on]) => `<div class="${on ? 'on' : ''}"><span>${ic(i, 28)}</span>${t}</div>`).join('')}</nav></div>`;
}
/** names and sizes of everything that follows in milestone 2, so the game can be built against it. cell = size of one square frame in picture px */
const atlasPlan = (file, cell, ids) => ({ file, cell, ids });
const PLAN = {
    note: 'Not drawn yet. Files appear with exactly these names; their frames are added to this manifest in the same form as the finished ones. Until an id is in "ready" use "fallback".',
    stalls: { files: 'stalls/<stall>-<tier 0..5>.webp', ids: [], form: 'like the finished ones: back + front, or back alone for machines' },
    folded: { files: 'places/rail-fx.webp', ids: [], form: 'a folded stall per category for the railway while the train passes, drawn in place of back + front' },
    spec: atlasPlan('ui/spec.webp', 96, D.STALL_IDS.flatMap(i => [i + '-1', i + '-2'])),
    places: { files: 'places/<place>-floor.webp, places/<place>-back.webp', ids: [], extra: { rail: ['train (3 cars, moves along column 2)', 'track (tile laid over the cells of column 2)', 'signal clear / train'], float: ['water high / low (two floor tiles)', 'boat (under each stall)'], roof: ['awning (column 1)', 'rain sheet'], beach: ['wave 4 frames', 'campfire'], air: ['plane (flies over)', 'trolley'] }, files2: 'places/<place>-fx.webp' },
    events: atlasPlan('ui/events.webp', 240, EVENT_IDS), duos: atlasPlan('ui/duos.webp', 128, D.DUO_IDS), cards: atlasPlan('ui/cards.webp', 192, D.CARD_IDS),
    festivals: atlasPlan('places/festival-<id>.webp', null, FESTIVAL_IDS), projects: atlasPlan('places/projects.webp', null, ['stage', 'bench', 'arch', 'playground', 'mural', 'tower']), stickers: atlasPlan('ui/stickers.webp', 160, Object.keys(D.CUSTOMERS))
};
if (require.main === module) ({ pack, mock, check })[argv[0]]().catch(e => { console.error(e); process.exit(1); });

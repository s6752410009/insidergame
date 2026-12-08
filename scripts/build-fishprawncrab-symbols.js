// Re-runnable: downloads Fluent Emoji 3D PNGs for the น้ำเต้าปูปลา symbols, resizes to 192x192, converts to WebP.
// Source: https://raw.githubusercontent.com/microsoft/fluentui-emoji/main/assets/<Folder>/3D/<file>_3d.png (MIT)
// น้ำเต้า has no emoji: public/assets/games/fishprawncrab/gourd.svg is drawn in-house to match.
// Requires macOS `sips`, `cwebp` and `curl`. Usage: node scripts/build-fishprawncrab-symbols.js
const { execFileSync } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');

const BASE = 'https://raw.githubusercontent.com/microsoft/fluentui-emoji/main/assets';
// engine symbol id -> upstream folder name
const MAP = { crab: 'Crab', fish: 'Fish', chicken: 'Rooster', prawn: 'Shrimp', tiger: 'Tiger face' };

const out = path.join(__dirname, '..', 'public', 'assets', 'games', 'fishprawncrab');
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'fishprawncrab-'));
fs.mkdirSync(out, { recursive: true });
for (const [key, folder] of Object.entries(MAP)) {
  const file = folder.toLowerCase().replace(/ /g, '_') + '_3d.png';
  const url = `${BASE}/${encodeURIComponent(folder)}/3D/${file}`;
  const png = path.join(tmp, key + '.png');
  execFileSync('curl', ['-fsSL', '-o', png, url]);
  execFileSync('sips', ['-z', '192', '192', png], { stdio: 'ignore' });
  execFileSync('cwebp', ['-quiet', '-q', '82', '-alpha_q', '100', png, '-o', path.join(out, key + '.webp')]);
  console.log('ok', key);
}
fs.rmSync(tmp, { recursive: true, force: true });

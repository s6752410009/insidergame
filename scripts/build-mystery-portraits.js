// Re-runnable: downloads Fluent Emoji 3D PNGs (Medium-Light skin tone), resizes to 160x160, converts to WebP.
// Source: https://raw.githubusercontent.com/microsoft/fluentui-emoji/main/assets/<Folder>/Medium-Light/3D/<file>_3d_medium-light.png
// Requires macOS `sips`, `cwebp` and `curl`. Usage: node scripts/build-mystery-portraits.js
const { execFileSync } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');

const BASE = 'https://raw.githubusercontent.com/microsoft/fluentui-emoji/main/assets';
// key -> upstream folder name
const MAP = {
  'old-man': 'Old man', 'old-woman': 'Old woman', 'man': 'Man', 'woman': 'Woman',
  'young-man': 'Boy', 'young-woman': 'Girl', 'bearded-man': 'Man beard',
  'blond-man': 'Man blonde hair', 'blond-woman': 'Woman blonde hair',
  'man-cook': 'Man cook', 'woman-cook': 'Woman cook',
  'man-doctor': 'Man health worker', 'woman-doctor': 'Woman health worker',
  'policeman': 'Man police officer', 'policewoman': 'Woman police officer',
  'guard': 'Guard', 'detective': 'Detective',
  'man-farmer': 'Man farmer', 'woman-farmer': 'Woman farmer',
  'man-office': 'Man office worker', 'woman-office': 'Woman office worker',
  'man-student': 'Man student', 'woman-student': 'Woman student',
  'man-singer': 'Man singer', 'woman-singer': 'Woman singer',
  'man-artist': 'Man artist', 'woman-artist': 'Woman artist',
  'man-mechanic': 'Man mechanic', 'man-teacher': 'Man teacher', 'woman-teacher': 'Woman teacher',
  'man-technologist': 'Man technologist', 'woman-technologist': 'Woman technologist',
  'man-pilot': 'Man pilot', 'construction-worker': 'Construction worker',
  'man-tuxedo': 'Man in tuxedo', 'woman-veil': 'Woman with veil',
  'woman-headscarf': 'Woman with headscarf', 'man-turban': 'Man wearing turban',
  'man-cap': 'Person with skullcap', 'man-scientist': 'Man scientist',
  'woman-scientist': 'Woman scientist', 'man-judge': 'Man judge',
  'man-firefighter': 'Man firefighter', 'person-lotus': 'Person in lotus position',
  'prince': 'Prince', 'princess': 'Princess'
};

const out = path.join(__dirname, '..', 'public', 'assets', 'games', 'mystery', 'people');
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'mystery-portraits-'));
fs.mkdirSync(out, { recursive: true });
for (const [key, folder] of Object.entries(MAP)) {
  const file = folder.toLowerCase().replace(/ /g, '_') + '_3d_medium-light.png';
  const url = `${BASE}/${encodeURIComponent(folder).replace(/%20/g, '%20')}/Medium-Light/3D/${file}`;
  const png = path.join(tmp, key + '.png');
  execFileSync('curl', ['-fsSL', '-o', png, url]);
  execFileSync('sips', ['-z', '160', '160', png], { stdio: 'ignore' });
  execFileSync('cwebp', ['-quiet', '-q', '80', png, '-o', path.join(out, key + '.webp')]);
  console.log('ok', key);
}
fs.rmSync(tmp, { recursive: true, force: true });

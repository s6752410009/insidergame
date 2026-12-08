const assert = require('assert');
const fs = require('fs');
const path = require('path');
const { PORTRAIT_KEYS, isPortraitKey } = require('../games/mystery/portraits');

const dir = path.join(__dirname, '..', 'public', 'assets', 'games', 'mystery', 'people');
assert(PORTRAIT_KEYS.length >= 40, 'at least 40 portrait keys');
assert(Object.isFrozen(PORTRAIT_KEYS), 'PORTRAIT_KEYS is frozen');
assert.strictEqual(new Set(PORTRAIT_KEYS).size, PORTRAIT_KEYS.length, 'keys are unique');
for (const key of PORTRAIT_KEYS) {
  assert(/^[a-z]+(-[a-z]+)*$/.test(key), `kebab-case key: ${key}`);
  const file = path.join(dir, key + '.webp');
  assert(fs.existsSync(file), `missing ${key}.webp`);
  const buf = fs.readFileSync(file);
  assert(buf.length <= 20480, `${key}.webp is ${buf.length} bytes (max 20480)`);
  assert(buf.slice(0, 4).toString() === 'RIFF' && buf.slice(8, 12).toString() === 'WEBP', `${key}.webp is not WebP`);
}
const lic = path.join(dir, 'LICENSE.txt');
assert(fs.existsSync(lic), 'LICENSE.txt exists');
assert(fs.readFileSync(lic, 'utf8').includes('MIT'), 'LICENSE.txt mentions MIT');
assert.strictEqual(isPortraitKey('old-man'), true);
assert.strictEqual(isPortraitKey('nope'), false);
assert.strictEqual(isPortraitKey(undefined), false);
console.log(`mystery portraits ok (${PORTRAIT_KEYS.length} keys)`);

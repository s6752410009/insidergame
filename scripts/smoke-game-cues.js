// gameCues: เสียง/สั่นกลางของ avalon/coup/spyfall/ไพ่โกหก — ครั้งแรกเงียบ, รายการใหม่เล่นเสียงแรงสุด, ปิดเสียงแล้วไม่เล่น
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const played = [], vibrated = [];
let clock = 1000;
const store = {};
const win = {
    localStorage: { getItem: k => (k in store ? store[k] : null), setItem: (k, v) => { store[k] = v; } },
    Date: { now: () => (clock += 1000) },
    gameHaptic: p => vibrated.push(p),
    Audio: function (src) { this.src = src; this.play = () => { played.push(src); return Promise.resolve(); }; }
};
win.window = win;
vm.createContext(win);
vm.runInContext(fs.readFileSync(path.join(__dirname, '..', 'public', 'js', 'gameCues.js'), 'utf8'), win);
const cues = win.gameCues;
const map = { win: { sound: 'tada', haptic: 'big', rank: 9 }, tick: { sound: 'popup', rank: 1 } };
const h1 = [{ at: '1', text: 'a', kind: 'tick' }];
assert.equal(cues.feed('t', h1, map), null, 'first feed only seeds');
assert.equal(played.length, 0, 'no sound on first feed');
const h2 = [{ at: '3', text: 'c', kind: 'win' }, { at: '2', text: 'b', kind: 'tick' }, ...h1];
cues.feed('t', h2, map);
assert.deepEqual(played, ['/static/sound/tada.mp3'], 'strongest new entry plays');
assert.equal(vibrated.length, 1, 'haptic fired');
cues.feed('t', h2, map);
assert.equal(played.length, 1, 'same history does not replay');
cues.play('ding');
assert.equal(played.length, 2, 'play works while sound is on');
store['ig-sound-enabled'] = 'off';
cues.play('ding');
cues.feed('t', [{ at: '9', text: 'z', kind: 'win' }, ...h2], map);
assert.equal(played.length, 2, 'muted: nothing plays');
// ที่อยู่ไฟล์เสียงทุกจุดต้องมีจริงใต้ /static (= public/) — เคยชี้ /sound/ ซึ่งได้หน้าเว็บกลับมา เสียงเงียบทั้งเกม
const root = path.join(__dirname, '..');
let refs = 0;
(function scan(dir) {
    for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
        const f = path.join(dir, e.name);
        if (e.isDirectory()) { scan(f); continue; }
        if (!/\.(js|ejs)$/.test(e.name)) continue;
        for (const [, url] of fs.readFileSync(f, 'utf8').matchAll(/["'`]([^"'`\s$]*\/sound\/[\w-]+\.mp3)/g)) {
            refs += 1;
            assert(url.startsWith('/static/') && fs.existsSync(path.join(root, 'public', url.slice('/static/'.length))), path.relative(root, f) + ': sound URL is not served: ' + url);
        }
    }
    return dir;
})(path.join(root, 'views'));
for (const m of fs.readFileSync(path.join(root, 'public/js/gameCues.js'), 'utf8').matchAll(/src: '([^']+)'/g)) {
    refs += 1;
    assert(m[1].startsWith('/static/') && fs.existsSync(path.join(root, 'public', m[1].slice('/static/'.length))), 'gameCues: sound URL is not served: ' + m[1]);
}
assert(refs >= 8, 'sound references were scanned');
console.log('gameCues smoke passed, ' + refs + ' sound URLs exist');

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
assert.deepEqual(played, ['/sound/tada.mp3'], 'strongest new entry plays');
assert.equal(vibrated.length, 1, 'haptic fired');
cues.feed('t', h2, map);
assert.equal(played.length, 1, 'same history does not replay');
cues.play('ding');
assert.equal(played.length, 2, 'play works while sound is on');
store['ig-sound-enabled'] = 'off';
cues.play('ding');
cues.feed('t', [{ at: '9', text: 'z', kind: 'win' }, ...h2], map);
assert.equal(played.length, 2, 'muted: nothing plays');
console.log('gameCues smoke: 7 checks passed');

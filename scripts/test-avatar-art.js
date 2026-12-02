#!/usr/bin/env node
/** คลังรูป/กรอบ: ไฟล์ครบ ไม่ซ้ำ ของเดิมยังใช้ได้ และไม่มีช่องให้ HTML หลุด */
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
require('./isolateTestData');
const PA = require('../public/js/playerAvatar');
const { AVAILABLE_AVATARS, AVAILABLE_FRAMES } = require('../managers/playerManager');
const assets = path.join(__dirname, '..', 'public', 'assets');
const items = PA.AVATAR_GROUPS.flatMap(group => group.items);
const OLD = ['👤', '😀', '😎', '🤖', '👻', '🎭', '🦊', '🐱', '🐶', '🐼', '🦁', '🐯', '🐸', '🐵', '🦄', '🐲', '👽', '🤡', '💀', '🎃', '🧙', '🧛', '🧟', '🦸', '🦹', '👑', '🎩', '🌟', '🔥', '💎'];
assert.ok(OLD.every(emoji => AVAILABLE_AVATARS.includes(emoji)), 'every old avatar is still selectable');
assert.ok(['none', 'bronze', 'silver', 'gold', 'diamond', 'fire', 'rainbow', 'neon'].every(id => AVAILABLE_FRAMES.some(f => f.id === id)), 'every old frame is kept');
assert.equal(new Set(AVAILABLE_AVATARS).size, AVAILABLE_AVATARS.length);
assert.equal(new Set(items.map(i => i.name)).size, items.length, 'names are unique for screen readers');
items.filter(i => i.file).forEach(i => assert.ok(fs.existsSync(path.join(assets, 'avatars', i.file + '.webp')), i.name));
AVAILABLE_FRAMES.filter(f => f.id !== 'none').forEach(f => assert.ok(fs.existsSync(path.join(assets, 'frames', f.id + '.svg')), f.id));
assert.match(fs.readFileSync(path.join(assets, 'avatars', 'LICENSE.txt'), 'utf8'), /MIT License[\s\S]*Microsoft/);
assert.ok(PA.render({ avatar: '🦊', avatarFrame: 'gold' }, { size: 64 }).includes('/assets/frames/gold.svg'));
assert.ok(!PA.render({ avatar: '🦊', avatarFrame: 'gold' }, { size: 24 }).includes('.svg'), 'small avatars use the plain ring');
assert.ok(PA.render({ avatar: '👤' }).includes('👤') && !PA.render({ avatar: '👤' }).includes('<img'));
const hostile = PA.render({ avatar: '<b>', avatarFrame: 'x);background:url(//evil' }, { size: 64 });
assert.ok(!hostile.includes('<b>') && !hostile.includes('evil') && !hostile.includes('pa-frame-art'), 'unknown avatar and frame are inert');
assert.equal(PA.renderContent({ avatar: '🦊' }, { emojiHtml: '<i>ghost</i>' }), '<i>ghost</i>', 'custom content is kept');
assert.ok(PA.renderContent({ avatar: '🦊' }, { emojiHtml: '🦊' }).includes('pa-art'));
console.log('PASS avatar art: ' + items.length + ' avatars, ' + AVAILABLE_FRAMES.length + ' frames');
process.exit(0);

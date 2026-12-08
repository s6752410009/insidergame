'use strict';
// Keys of the 3D portrait images in public/assets/games/mystery/people/<key>.webp
const PORTRAIT_KEYS = Object.freeze([
  'old-man', 'old-woman', 'man', 'woman', 'young-man', 'young-woman', 'bearded-man',
  'blond-man', 'blond-woman', 'man-cook', 'woman-cook', 'man-doctor', 'woman-doctor',
  'policeman', 'policewoman', 'guard', 'detective', 'man-farmer', 'woman-farmer',
  'man-office', 'woman-office', 'man-student', 'woman-student', 'man-singer', 'woman-singer',
  'man-artist', 'woman-artist', 'man-mechanic', 'man-teacher', 'woman-teacher',
  'man-technologist', 'woman-technologist', 'man-pilot', 'construction-worker', 'man-tuxedo',
  'woman-veil', 'woman-headscarf', 'man-turban', 'man-cap', 'man-scientist', 'woman-scientist',
  'man-judge', 'man-firefighter', 'person-lotus', 'prince', 'princess'
]);
const SET = new Set(PORTRAIT_KEYS);
function isPortraitKey(key) { return typeof key === 'string' && SET.has(key); }
module.exports = { PORTRAIT_KEYS, isPortraitKey };

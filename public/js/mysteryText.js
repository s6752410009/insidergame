/*
 * ปริศนาฆาตกรรม — ตัวช่วยข้อความล้วน (เบราว์เซอร์: window.mysteryText · Node: require)
 *  nameCores(name)  → ชื่อแกนสำหรับจับคู่ เช่น "ป้าบุญ" → ["บุญ"] (ตัดคำนำหน้าแบบเดียวกับ initial() ในกระดาน)
 *                     ตัดทิ้งถ้าเหลือตัวอักษรหลัก (ไม่นับสระบน/ล่าง/วรรณยุกต์) ไม่ถึง 2 ตัว
 *  splitStory(text, people) → [{ text, personId|null }] ชิ้นละ ~50–130 ตัวอักษร ไม่ตัดกลาง "คำพูด"
 */
(function(root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.mysteryText = factory();
})(typeof self !== 'undefined' ? self : this, function() {
  'use strict';
  const PREFIX = /^(คุณปู่|คุณย่า|คุณ|นายแพทย์|แพทย์หญิง|หมอ|นางสาว|นาย|นาง|เสี่ย|ป้า|ลุง|น้า|พี่|พระ|หลวงพ่อ|ครู|อาจารย์|เจ๊|เฮีย)\s*/;
  // สระ/วรรณยุกต์ที่ซ้อนบนล่าง ไม่นับเป็นตัวอักษร: "ลี่" มีตัวเดียว (จะไปติดคำ "เปลี่ยน")
  const MARKS = /[\u0E31\u0E34-\u0E3A\u0E47-\u0E4E]/g;
  const MIN = 50;
  const MAX = 130;
  const HARD = 160;

  function nameCores(name) {
    const first = String(name || '').trim().split(/\s+/)[0] || '';
    const core = first.replace(PREFIX, '');
    return Array.from(core.replace(MARKS, '')).length >= 2 ? [core] : [];
  }

  // คำที่ติดกันเป็นหน่วยเดียว: ทุกคำตั้งแต่ " เปิด ถึง " ปิด (ถ้าจำนวน " ไม่ครบคู่ ถือว่าไม่มีคำพูด)
  function units(words) {
    const straight = words.join(' ').split('"').length - 1;
    const useStraight = straight % 2 === 0;
    const out = [];
    let cur = [];
    let open = false;
    let curly = 0;
    for (const w of words) {
      cur.push(w);
      for (const ch of w) {
        if (ch === '"' && useStraight) open = !open;
        else if (ch === '“') curly += 1;
        else if (ch === '”' && curly > 0) curly -= 1;
      }
      if (!open && curly === 0) { out.push(cur.join(' ')); cur = []; }
    }
    if (cur.length) {
      // คำพูดโค้งเปิดค้างถึงท้าย: คืนเป็นคำเดี่ยวตามเดิม
      if (curly > 0 && !open) out.push.apply(out, cur);
      else out.push(cur.join(' '));
    }
    return out;
  }

  function splitStory(text, people) {
    const words = String(text == null ? '' : text).trim().split(/\s+/).filter(Boolean);
    if (!words.length) return [];
    const chunks = [];
    let cur = '';
    for (const u of units(words)) {
      if (!cur) { cur = u; continue; }
      const next = cur.length + 1 + u.length;
      if ((cur.length >= MIN && next > MAX) || next > HARD) { chunks.push(cur); cur = u; }
      else cur += ' ' + u;
    }
    if (cur) {
      // ชิ้นท้ายสั้นมาก: รวมกับชิ้นก่อนถ้ายังไม่ยาวเกิน
      const prev = chunks[chunks.length - 1];
      if (prev && cur.length < 25 && prev.length + 1 + cur.length <= HARD) chunks[chunks.length - 1] = prev + ' ' + cur;
      else chunks.push(cur);
    }
    const list = (people || []).map(p => ({ id: p && p.id, cores: nameCores(p && p.name) })).filter(p => p.id && p.cores.length);
    return chunks.map(t => {
      const hit = list.find(p => p.cores.some(c => t.indexOf(c) !== -1));
      return { text: t, personId: hit ? hit.id : null };
    });
  }

  return { nameCores: nameCores, splitStory: splitStory };
});

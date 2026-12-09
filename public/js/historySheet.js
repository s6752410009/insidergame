/* HistorySheet — แผ่นล่าง "ประวัติ" ใช้ร่วมทุกเกม (ดัมมี่ เศรษฐี โป๊กเกอร์)
 * แบบอย่าง: Material Design 3 bottom sheet (Apache-2.0) + โทเคน --st-* ชุดเดียวกับโต๊ะเต๋า (กรมท่า/ทอง)
 * ใช้:  var hs = HistorySheet.mount({ button: '#xHistBtn', title: 'ประวัติ' });
 *       hs.render('<div class="hs-row">…</div>');   // string | Node | Array<string|Node>
 *       hs.open(); hs.close(); hs.isOpen();
 * ปุ่มว่างเปล่า = ใส่ไอคอนนาฬิกา (SVG) ให้เอง · หน้าไม่เลื่อน ตัวแผ่นเลื่อนในตัวเอง · ปิดด้วยฉากหลัง/✕/Escape */
(function(root) {
  'use strict';
  var CLOCK = '<svg class="hs-clock" viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><circle cx="12" cy="12" r="9"/><path d="M12 7v5l3.2 2"/></svg>';
  var seq = 0;

  function esc(v) {
    return String(v == null ? '' : v).replace(/[&<>"']/g, function(c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; });
  }
  // ชื่อสั้น (ตัดที่ ~8 ตัวอักษร) ใต้/ข้างอวาตาร์ — แถวประวัติต้องบอกได้ว่า "ใคร" ไม่ใช่วงกลมเปล่า
  function shortName(name, max) {
    var chars = Array.from(String(name == null ? '' : name).trim());
    max = max || 8;
    return chars.length > max ? chars.slice(0, max - 1).join('') + '…' : chars.join('');
  }
  // อวาตาร์ + ชื่อสั้น: avHtml = HTML ของรูป (ห่อ .hs-av ให้ถ้ายังไม่ได้ห่อ)
  function who(avHtml, name, opts) {
    opts = opts || {};
    var av = /class="hs-av/.test(avHtml || '') ? avHtml : '<span class="hs-av"' + (opts.color ? ' style="--c:' + esc(opts.color) + '"' : '') + '>' + (avHtml || '👤') + '</span>';
    var nm = shortName(name, opts.max);
    return '<span class="hs-who' + (opts.cls ? ' ' + opts.cls : '') + '">' + av + (nm ? '<span class="hs-name">' + esc(nm) + '</span>' : '') + '</span>';
  }
  // ป้ายสั้น (2–3 คำ) ทำให้ไอคอนมีความหมาย: tone = up | down | gold | muted
  function tag(text, tone) {
    return '<span class="hs-tag' + (tone ? ' is-' + tone : '') + '">' + esc(text) + '</span>';
  }
  function pick(x) { return typeof x === 'string' ? document.querySelector(x) : x || null; }

  function mount(opts) {
    opts = opts || {};
    var title = opts.title || 'ประวัติ';
    var id = 'hs' + (++seq);
    var button = pick(opts.button);
    if (button && !button.querySelector('svg') && !button.textContent.trim()) button.innerHTML = CLOCK;
    if (button) {
      button.setAttribute('aria-haspopup', 'dialog');
      button.setAttribute('aria-expanded', 'false');
      if (!button.getAttribute('aria-label')) button.setAttribute('aria-label', title);
      if (!button.getAttribute('title')) button.setAttribute('title', title);
    }
    var wrap = document.createElement('div');
    wrap.className = 'hs';
    wrap.hidden = true;
    wrap.setAttribute('role', 'dialog');
    wrap.setAttribute('aria-modal', 'true');
    wrap.setAttribute('aria-labelledby', id + 't');
    wrap.innerHTML = '<div class="hs-scrim" data-hs-close="1"></div>' +
      '<div class="hs-card"><div class="hs-head"><span class="hs-head-ico" aria-hidden="true">' + CLOCK + '</span>' +
      '<h3 id="' + id + 't">' + esc(title) + '</h3><span class="hs-n" hidden></span>' +
      '<button type="button" class="hs-x" data-hs-close="1" aria-label="ปิด">✕</button></div>' +
      '<div class="hs-body" tabindex="-1"></div></div>';
    document.body.appendChild(wrap);
    var body = wrap.querySelector('.hs-body');
    var count = wrap.querySelector('.hs-n');
    var closeBtn = wrap.querySelector('.hs-x');
    var lastFocus = null;
    var api = {};

    function isOpen() { return !wrap.hidden; }
    function open() {
      if (isOpen()) return api;
      lastFocus = document.activeElement;
      wrap.hidden = false;
      if (button) button.setAttribute('aria-expanded', 'true');
      body.scrollTop = 0;
      try { closeBtn.focus({ preventScroll: true }); } catch (e) { /* ignore */ }
      if (typeof opts.onOpen === 'function') opts.onOpen(api);
      return api;
    }
    function close() {
      if (!isOpen()) return api;
      wrap.hidden = true;
      if (button) button.setAttribute('aria-expanded', 'false');
      if (lastFocus && typeof lastFocus.focus === 'function') { try { lastFocus.focus({ preventScroll: true }); } catch (e) { /* ignore */ } }
      lastFocus = null;
      if (typeof opts.onClose === 'function') opts.onClose(api);
      return api;
    }
    function render(content, n) {
      var top = body.scrollTop;
      if (typeof content === 'string') body.innerHTML = content;
      else {
        body.textContent = '';
        (Array.isArray(content) ? content : [content]).forEach(function(c) {
          if (c == null) return;
          if (typeof c === 'string') body.insertAdjacentHTML('beforeend', c);
          else body.appendChild(c);
        });
      }
      body.scrollTop = top;
      if (n === true) n = body.querySelectorAll('.hs-row').length; // ตัวนับ = จำนวนแถวที่เห็น (ความหมายเดียวกันทุกเกม)
      if (n !== undefined) { count.textContent = n ? String(n) : ''; count.hidden = !n; }
      return api;
    }
    wrap.addEventListener('click', function(e) { if (e.target.closest('[data-hs-close]')) close(); });
    // capture on window: Escape closes only this (top-most) sheet and never the board's own sheet beneath; Tab stays inside
    function onKey(e) {
      if (!isOpen()) return;
      if (e.key === 'Escape') { e.preventDefault(); e.stopImmediatePropagation(); close(); return; }
      if (e.key !== 'Tab') return;
      var nodes = Array.prototype.filter.call(wrap.querySelectorAll('button:not([disabled]), [href], [tabindex]:not([tabindex="-1"])'), function(n) { return n.offsetParent !== null; });
      if (!nodes.length) { e.preventDefault(); return; }
      var first = nodes[0];
      var last = nodes[nodes.length - 1];
      if (!wrap.contains(document.activeElement)) { e.preventDefault(); first.focus(); }
      else if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
      else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
    }
    window.addEventListener('keydown', onKey, true);
    if (button) button.addEventListener('click', function() { if (isOpen()) close(); else open(); });

    api.open = open; api.close = close; api.render = render; api.isOpen = isOpen;
    api.el = wrap; api.body = body; api.button = button;
    api.destroy = function() { window.removeEventListener('keydown', onKey, true); wrap.remove(); };
    return api;
  }

  root.HistorySheet = { mount: mount, esc: esc, clockIcon: CLOCK, who: who, tag: tag, shortName: shortName };
})(window);

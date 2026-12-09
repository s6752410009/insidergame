/* โต๊ะเต๋า — ไฮโล / น้ำเต้าปูปลา (กระดานฝั่ง client)
 * สื่อด้วยภาพ: จานกับฝาครอบ เต๋า 3D ชิปบนช่อง ไม่มีย่อหน้า (ข้อความบนกระดานไม่เกิน 60 ตัวอักษร)
 * state จากเซิร์ฟเวอร์ทาง 'dice_state' · เต๋าเป็น null ระหว่างเขย่า → ฝาสั่น แล้วเปิดตอน payout
 * ทุกคำสั่งแนบ step ของ state ล่าสุด (คำสั่งจากหน้าจอเก่าเซิร์ฟเวอร์ปฏิเสธ)
 * แบบอย่างภาพ/โมชัน/แผง /m: เกมเศรษฐี (public/assets/games/setthi/setthi.js) */
(function() {
  'use strict';
  var BOOT = window.__DICE__ || {};
  var roomId = BOOT.roomId;
  var playerId = BOOT.playerId;
  var MODE = BOOT.mode === 'fishprawncrab' ? 'fishprawncrab' : 'hilo';
  var FISH = ['gourd', 'crab', 'fish', 'chicken', 'prawn', 'tiger'];
  var FISH_NAME = { gourd: 'น้ำเต้า', crab: 'ปู', fish: 'ปลา', chicken: 'ไก่', prawn: 'กุ้ง', tiger: 'เสือ' };
  var CHIP_VALUES = [10, 50, 100, 500];
  var reduceMotion = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  var root = document.documentElement;
  root.classList.add('dt-active');
  if (window.SetthiArt && window.SetthiArt.KANOK) root.style.setProperty('--st-kanok', window.SetthiArt.KANOK);

  var $ = function(sel) { return document.querySelector(sel); };
  var el = {
    board: $('#dice-board'), round: $('#dtRound'), roundTxt: $('#dtRoundTxt'), strip: $('#dtStrip'),
    now: $('#dtNow'), nowIco: $('#dtNowIco'), nowText: $('#dtNowText'), nowSec: $('#dtNowSec'), nowBar: $('#dtNowBar'),
    dish: $('#dtDish'), dice: $('#dtDice'), lid: $('#dtLid'), total: $('#dtTotal'), road: $('#dtRoad'),
    mat: $('#dtMat'), bank: $('#dtBank'), balance: $('#dtBalance'), delta: $('#dtDelta'), chips: $('#dtChips'),
    clear: $('#dtClearBtn'), ready: $('#dtReadyBtn'), fx: $('#dtFx'), sheet: $('#dtSheet'), sheetCard: $('#dtSheetCard'),
    end: $('#dtEnd'), conn: $('#dtConn')
  };

  var socket = io({ reconnection: true, reconnectionAttempts: Infinity, transports: ['websocket', 'polling'] });
  if (window.partyPlay && typeof window.partyPlay.startSession === 'function') window.partyPlay.startSession(MODE, socket);

  var S = BOOT.state && BOOT.state.variant ? BOOT.state : null;
  var skew = 0;
  var chipValue = 10;
  try { var savedChip = Number(localStorage.getItem('diceChip')); if (CHIP_VALUES.indexOf(savedChip) >= 0) chipValue = savedChip; } catch (e) { /* ignore */ }
  var soundOn = true;
  try { soundOn = localStorage.getItem('diceSound') !== 'off'; } catch (e) { /* ignore */ }
  var shownChips = null; // ยอดชิปที่โชว์อยู่ (ตามหลังเซิร์ฟเวอร์ระหว่างฉากจ่าย)
  var revealing = 0; // token ฉากเปิดฝาที่กำลังเล่น (0 = ไม่มี)
  var busy = { ready: false, clear: false, rebuy: false };
  var endShownFor = null;
  var sheetKind = null;
  var sheetKey = '';

  // ---------- เครื่องมือ ----------
  function esc(v) {
    return String(v == null ? '' : v).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  }
  function fmt(n) { return Math.round(Number(n) || 0).toLocaleString('en-US'); }
  function signed(n) { n = Math.round(Number(n) || 0); return n > 0 ? '+' + fmt(n) : n < 0 ? '−' + fmt(-n) : '±0'; }
  function tone3(n) { return n > 0 ? 'is-up' : n < 0 ? 'is-down' : 'is-even'; }
  function nowServer() { return Date.now() + skew; }
  function haptic(p) { if (typeof window.gameHaptic === 'function') window.gameHaptic(p); }
  function symSrc(id) { return '/assets/games/fishprawncrab/' + id + (id === 'gourd' ? '.svg' : '.webp'); }
  function symImg(id, cls) { return '<img class="' + (cls || '') + '" src="' + symSrc(id) + '" alt="' + esc(FISH_NAME[id] || '') + '" draggable="false">'; }
  function players() { return (S && S.players) || []; }
  function seatOf(id) { return players().find(function(p) { return p.playerId === id; }) || null; }
  function me() { return seatOf(playerId); }
  function nameOf(p) { return p ? (p.playerId === playerId ? 'คุณ' : p.name) : ''; }
  function wait(ms) { return new Promise(function(r) { setTimeout(r, reduceMotion ? Math.min(ms, 60) : ms); }); }
  function A(node, frames, opts) {
    opts = opts || {};
    if (!node || reduceMotion) return Promise.resolve();
    try {
      var a = node.animate(frames, { duration: opts.duration || 400, delay: opts.delay || 0, easing: opts.easing || 'cubic-bezier(0.22, 1, 0.36, 1)', fill: opts.fill || 'forwards' });
      return a.finished.catch(function() {});
    } catch (e) { return Promise.resolve(); }
  }
  function centerOf(node) {
    if (!node) return { x: window.innerWidth / 2, y: window.innerHeight / 2 };
    var r = node.getBoundingClientRect();
    return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
  }
  var toastTimer = null;
  function toast(msg, bad) {
    var t = $('#dtToast');
    if (!t) { t = document.createElement('div'); t.id = 'dtToast'; t.className = 'dt-toast'; t.setAttribute('role', 'status'); document.body.appendChild(t); }
    t.textContent = String(msg || '').slice(0, 56);
    t.classList.toggle('is-bad', !!bad);
    t.hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function() { t.hidden = true; }, 1800);
  }

  // ---------- เสียง (สังเคราะห์เอง แบบเศรษฐี) ----------
  var sfx = (function() {
    var ctx = null;
    function c() {
      if (!soundOn) return null;
      try {
        if (!ctx) { var Ctx = window.AudioContext || window.webkitAudioContext; if (!Ctx) return null; ctx = new Ctx(); }
        if (ctx.state === 'suspended') ctx.resume();
      } catch (e) { return null; }
      return ctx;
    }
    function tone(freq, dur, type, vol, when) {
      var a = c(); if (!a) return;
      try {
        var t0 = a.currentTime + (when || 0);
        var o = a.createOscillator(); var g = a.createGain();
        o.type = type || 'sine'; o.frequency.value = freq;
        g.gain.setValueAtTime(0.0001, t0);
        g.gain.exponentialRampToValueAtTime(vol || 0.15, t0 + 0.012);
        g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
        o.connect(g); g.connect(a.destination); o.start(t0); o.stop(t0 + dur + 0.02);
      } catch (e) { /* ignore */ }
    }
    function noise(dur, vol, freq, when) {
      var a = c(); if (!a) return;
      try {
        var len = Math.floor(a.sampleRate * dur);
        var buf = a.createBuffer(1, len, a.sampleRate); var d = buf.getChannelData(0);
        for (var i = 0; i < len; i += 1) d[i] = (Math.random() * 2 - 1) * (1 - i / len);
        var src = a.createBufferSource(); src.buffer = buf;
        var f = a.createBiquadFilter(); f.type = 'bandpass'; f.frequency.value = freq || 2000;
        var g = a.createGain(); g.gain.value = vol || 0.2;
        src.connect(f); f.connect(g); g.connect(a.destination);
        src.start(a.currentTime + (when || 0));
      } catch (e) { /* ignore */ }
    }
    return {
      chip: function() { tone(1500, 0.04, 'triangle', 0.08); noise(0.03, 0.12, 4200, 0.01); },
      rattle: function() { for (var i = 0; i < 3; i += 1) noise(0.03, 0.18, 2200 + Math.random() * 1400, i * 0.05 + Math.random() * 0.02); },
      dice: function() { for (var i = 0; i < 5; i += 1) noise(0.035, 0.22, 2600 + i * 300, i * 0.06 + Math.random() * 0.03); },
      lid: function() { noise(0.25, 0.12, 900); },
      coin: function() { tone(1320, 0.08, 'sine', 0.14); tone(1760, 0.14, 'sine', 0.11, 0.06); },
      fanfare: function() { [523, 659, 784, 1047].forEach(function(f, i) { tone(f, 0.22, 'triangle', 0.14, i * 0.09); }); },
      big: function() { [392, 523, 659, 784, 1047, 1319].forEach(function(f, i) { tone(f, 0.3, 'triangle', 0.13, i * 0.08); }); },
      bad: function() { tone(180, 0.16, 'square', 0.07); },
      sad: function() { tone(330, 0.2, 'sawtooth', 0.06); tone(247, 0.3, 'sawtooth', 0.06, 0.16); },
      tick: function() { tone(988, 0.05, 'triangle', 0.08); }
    };
  })();
  var rattleTimer = null;
  function startRattle() { stopRattle(); sfx.rattle(); rattleTimer = setInterval(sfx.rattle, 230); }
  function stopRattle() { if (rattleTimer) clearInterval(rattleTimer); rattleTimer = null; }

  // ---------- โทเคนผู้เล่น (อวาตาร์ร่วมของเว็บ) ----------
  function tokFace(p) {
    var PA = window.PlayerAvatar;
    var emoji = '<span>' + (PA ? PA.avatarArt(p.avatar || '👤') : esc(p.avatar || '👤')) + '</span>';
    return PA && p.avatarImage ? PA.renderContent(p, { size: 40, emojiHtml: emoji }) : emoji;
  }
  function tok(p, extra) {
    if (!p) return '';
    var PA = window.PlayerAvatar;
    var frame = p.avatarFrame;
    var framed = PA && frame && PA.hasFrame(frame);
    return '<span class="dt-tok ' + (extra || '') + '"' + (framed ? ' data-frame="' + esc(frame) + '"' : '') + ' style="--tk:' + esc(p.color || '#f5c86b') + (framed ? ';--pa-frame:' + esc(PA.getFrameStyle(frame)) : '') + '">' + tokFace(p) + '</span>';
  }

  // ---------- หน้าเต๋า ----------
  var PIPS = { 1: [5], 2: [1, 9], 3: [1, 5, 9], 4: [1, 3, 7, 9], 5: [1, 3, 5, 7, 9], 6: [1, 3, 4, 6, 7, 9] };
  function pipsHtml(f) {
    var h = '';
    for (var k = 1; k <= 9; k += 1) if (PIPS[f].indexOf(k) >= 0) h += '<i style="grid-area:' + Math.ceil(k / 3) + '/' + (((k - 1) % 3) + 1) + '"></i>';
    return h;
  }
  /** หน้าเต๋าแบน (บนช่อง/ตาราง) — ไฮโลเป็นแต้ม น้ำเต้าปูปลาเป็นรูป */
  function faceHtml(f) { return '<span class="dt-face f' + f + '" aria-hidden="true">' + pipsHtml(f) + '</span>'; }
  function dieHtml() {
    var faces = '';
    for (var f = 1; f <= 6; f += 1) {
      faces += MODE === 'fishprawncrab'
        ? '<div class="dt-die-face is-sym f' + f + '">' + symImg(FISH[f - 1]) + '</div>'
        : '<div class="dt-die-face f' + f + '">' + pipsHtml(f) + '</div>';
    }
    return '<div class="dt-die">' + faces + '</div>';
  }
  var DIE_ROT = { 1: [0, 0], 2: [-90, 0], 3: [0, -90], 4: [0, 90], 5: [90, 0], 6: [0, 180] };
  function dieTransform(v, ex, ey, tx, ty, tz) {
    var r = DIE_ROT[v] || [0, 0];
    return 'translate3d(' + (tx || 0) + 'px,' + (ty || 0) + 'px,' + (tz || 0) + 'px) rotateX(-16deg) rotateY(22deg) rotateX(' + (r[0] + (ex || 0)) + 'deg) rotateY(' + (r[1] + (ey || 0)) + 'deg)';
  }
  function dieNodes() { return Array.prototype.slice.call(el.dice.querySelectorAll('.dt-die')); }
  function setDice(dice) {
    var d = Array.isArray(dice) && dice.length === 3 ? dice : [1, 2, 3];
    dieNodes().forEach(function(n, k) { n.getAnimations && n.getAnimations().forEach(function(a) { a.cancel(); }); n.style.transform = dieTransform(d[k]); });
  }
  el.dice.innerHTML = dieHtml() + dieHtml() + dieHtml();

  // ---------- ช่องลงชิป ----------
  var SPOT_ART = {
    low: function() { return '<b class="dt-spot-name">ต่ำ</b><span class="dt-spot-sub">4–10</span>'; },
    high: function() { return '<b class="dt-spot-name">สูง</b><span class="dt-spot-sub">12–17</span>'; },
    eleven: function() { return '<b class="dt-spot-name">ไฮ</b><span class="dt-spot-sub">11</span>'; },
    anyTriple: function() { return '<span class="dt-faces">' + faceHtml(5) + faceHtml(5) + faceHtml(5) + '</span><b class="dt-spot-name">ตอง</b>'; },
    single: function(s) { return faceHtml(s.faces[0]); },
    pair: function(s) { return '<span class="dt-faces">' + faceHtml(s.faces[0]) + faceHtml(s.faces[1]) + '</span>'; },
    symbol: function(s) { var id = FISH[s.faces[0] - 1]; return symImg(id, 'dt-sym') + '<b class="dt-spot-name">' + esc(FISH_NAME[id]) + '</b>'; }
  };
  var spotEls = {};
  var spotDefs = {};
  function spotButton(s) {
    spotDefs[s.id] = s;
    var art = (SPOT_ART[s.kind] || function() { return esc(s.label); })(s);
    return '<button type="button" class="dt-spot" data-spot="' + esc(s.id) + '" data-kind="' + esc(s.kind) + '" aria-label="' + esc(s.label + ' จ่าย ' + s.pays + ' เท่า') + '">' +
      art + '<span class="dt-pay">x' + s.pays + '</span><span class="dt-stack" hidden><span class="dt-coin"></span><b></b></span><span class="dt-who"></span></button>';
  }
  function buildMat(spots) {
    if (!spots || !spots.length) return;
    var byKind = function(k) { return spots.filter(function(s) { return s.kind === k; }); };
    var html;
    if (MODE === 'hilo') {
      var a = byKind('low').concat(byKind('eleven'), byKind('anyTriple'), byKind('high'));
      html = '<div class="dt-row dt-row--a">' + a.map(spotButton).join('') + '</div>' +
        '<div class="dt-row dt-row--b">' + byKind('single').map(spotButton).join('') + '</div>' +
        '<div class="dt-row dt-row--c">' + byKind('pair').map(spotButton).join('') + '</div>';
    } else {
      html = spots.map(spotButton).join('');
    }
    el.mat.innerHTML = html;
    spotEls = {};
    el.mat.querySelectorAll('.dt-spot').forEach(function(b) { spotEls[b.dataset.spot] = b; });
    el.mat.dataset.built = '1';
  }

  // ---------- ชิปใน dock ----------
  el.chips.innerHTML = CHIP_VALUES.map(function(v) {
    return '<button type="button" class="dt-chip" role="radio" data-chip="' + v + '" aria-checked="false" aria-label="ชิป ' + v + '"><span class="dt-coin" data-v="' + v + '">' + v + '</span></button>';
  }).join('');

  // ---------- render ----------
  function phase() { return S ? S.phase : 'lobby'; }
  function lidState(ph) { return ph === 'roll' ? 'shake' : (ph === 'payout' || ph === 'finished') ? 'open' : 'closed'; }
  function setLid(state) { el.board.dataset.lid = state; if (state === 'shake') startRattle(); else stopRattle(); }

  function renderTop() {
    if (!S) return;
    var r = Math.max(1, S.round || 1);
    el.roundTxt.textContent = 'รอบ ' + r + '/' + (S.totalRounds || 10);
    el.round.classList.toggle('is-last', r >= (S.totalRounds || 10) && S.phase !== 'finished');
  }

  function stripTag(p) {
    var ph = phase();
    if (p.left) return '<span class="dt-pc-tag is-even">ออก</span>';
    if ((ph === 'payout' || ph === 'finished') && S.lastResult) {
      var row = (S.lastResult.rows || []).find(function(x) { return x.playerId === p.playerId; });
      if (row) return '<span class="dt-pc-tag ' + tone3(row.delta) + '">' + signed(row.delta) + '</span>';
      return '';
    }
    if (ph === 'bet' && p.ready) return '<span class="dt-pc-tag is-ready" aria-label="พร้อม">✔</span>';
    return '';
  }
  function renderStrip(opts) {
    if (!S) return;
    opts = opts || {};
    var winners = {};
    if (phase() === 'payout' && S.lastResult) (S.lastResult.rows || []).forEach(function(r) { if (r.delta > 0) winners[r.playerId] = true; });
    var list = players().slice().sort(function(a, b) { return (b.playerId === playerId) - (a.playerId === playerId); });
    el.strip.innerHTML = list.map(function(p) {
      var chips = opts.hold && opts.hold[p.playerId] !== undefined ? opts.hold[p.playerId] : p.chips;
      var cls = 'dt-pc' + (p.playerId === playerId ? ' is-self' : '') + (p.left ? ' is-out' : '') + (!opts.hold && winners[p.playerId] ? ' is-win' : '');
      return '<div class="' + cls + '" data-id="' + esc(p.playerId) + '" style="--tk:' + esc(p.color || '#f5c86b') + '">' + tok(p) +
        '<span class="dt-pc-body"><span class="dt-pc-name">' + esc(nameOf(p)) + '</span><span class="dt-pc-chips">' + fmt(chips) + '</span></span>' +
        (opts.hold ? '' : stripTag(p)) + (p.isBot ? '<span class="dt-pc-bot" aria-label="บอท">🤖</span>' : '') + '</div>';
    }).join('');
  }

  function myRow() { return S && S.lastResult ? (S.lastResult.rows || []).find(function(r) { return r.playerId === playerId; }) : null; }
  function nowInfo() {
    var m = me();
    var ph = phase();
    if (!S || S.status === 'waiting' || ph === 'lobby') return { ico: '⏳', text: 'รอเปิดโต๊ะ' };
    if (ph === 'finished') return { ico: '🏁', text: 'จบเกม' };
    if (ph === 'roll') return { ico: '🎲', text: 'เขย่า!', cls: 'is-shake' };
    if (ph === 'payout') {
      if (revealing) return { ico: '👀', text: 'เปิดฝา!' };
      var row = myRow();
      if (row && row.delta > 0) return { ico: '🎉', text: 'ได้ ' + signed(row.delta) + '!', cls: 'is-up' };
      if (row && row.delta < 0) return { ico: '💸', text: 'เสีย ' + signed(row.delta), cls: 'is-down' };
      if (row) return { ico: '🤝', text: 'เสมอตัว' };
      return { ico: '👀', text: resultWord(S.lastResult) || 'ผลออก' };
    }
    if (!m || m.left) return { ico: '👀', text: 'ดูอยู่' };
    var acts = S.availableActions || {};
    if (acts.canRebuy) return { ico: '🪙', text: 'ชิปหมด — ขอใหม่ได้' };
    if (m.chips < 10 && !m.betTotal) return { ico: '👀', text: 'ชิปหมด — ดูต่อ' };
    if (m.ready) {
      var act = players().filter(function(p) { return !p.left; });
      return { ico: '⏳', text: 'รอคนอื่น ' + act.filter(function(p) { return p.ready; }).length + '/' + act.length };
    }
    return { ico: '🪙', text: m.betTotal ? 'ลงแล้ว ' + fmt(m.betTotal) + ' · กด ✔' : 'ลงชิป แล้วกด ✔' };
  }
  function resultWord(r) {
    if (!r) return '';
    if (MODE === 'hilo') return 'ออก ' + r.total + ' · ' + tierOf(r).word;
    return 'ออก ' + r.dice.map(function(d) { return FISH_NAME[FISH[d - 1]]; }).join(' ');
  }
  function renderNow() {
    var n = nowInfo();
    el.nowIco.textContent = n.ico;
    el.nowText.textContent = n.text;
    el.now.className = 'dt-now' + (n.cls ? ' ' + n.cls : '');
    tickTimer();
  }
  function tickTimer() {
    if (!S || !S.phaseEndsAt || (S.phase !== 'bet' && S.phase !== 'payout')) {
      el.nowSec.textContent = '';
      el.nowBar.style.transform = 'scaleX(0)';
      el.now.classList.remove('is-low');
      return;
    }
    var left = Math.max(0, S.phaseEndsAt - nowServer());
    var total = (S.timers && S.timers[S.phase]) || 20000;
    var secs = Math.ceil(left / 1000);
    el.nowSec.textContent = String(secs);
    el.nowBar.style.transform = 'scaleX(' + Math.max(0, Math.min(1, left / total)).toFixed(3) + ')';
    el.now.classList.toggle('is-low', S.phase === 'bet' && secs <= 5);
  }

  function tierOf(r) {
    if (r.triple) return { word: 'ตอง!', cls: 'is-triple' };
    if (r.total === 11) return { word: 'ไฮ!', cls: 'is-eleven' };
    if (r.total <= 10) return { word: 'ต่ำ', cls: 'is-low' };
    return { word: 'สูง', cls: 'is-high' };
  }
  function renderTotal(show) {
    var r = S && S.lastResult;
    if (!show || !r || MODE !== 'hilo') { el.total.hidden = true; return; }
    var t = tierOf(r);
    el.total.innerHTML = '<b>' + r.total + '</b><span class="' + t.cls + '">' + t.word + '</span>';
    el.total.hidden = false;
  }
  var HIST_ICON = '<svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true" focusable="false"><path fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" d="M3.5 12a8.5 8.5 0 1 0 2.6-6.1M3.5 4.5v4.2h4.2M12 7.5V12l3 2"/></svg>';
  var HIST_MAX = 60;
  function histRolls() { return ((S && S.rolls) || []).slice(-HIST_MAX).reverse(); }
  function histKey() { var rs = (S && S.rolls) || []; return rs.length ? rs[rs.length - 1].seq + ':' + rs.length : '0'; }
  function miniFaces(r) { return '<span class="dt-faces">' + r.dice.map(faceHtml).join('') + '</span>'; }
  function renderRoad() {
    var rolls = histRolls().slice(0, 12);
    el.road.innerHTML = '<span class="dt-road-ico">' + HIST_ICON + '</span>' + rolls.map(function(r, i) {
      var fresh = i === 0 ? ' is-new' : '';
      if (MODE === 'hilo') {
        var t = tierOf(r);
        return '<span class="dt-road-i ' + t.cls + fresh + '" title="รอบ ' + r.round + '"><b>' + r.total + '</b>' + miniFaces(r) + '</span>';
      }
      return '<span class="dt-road-i is-sym' + fresh + '" title="รอบ ' + r.round + '">' + r.dice.map(function(d) { return symImg(FISH[d - 1]); }).join('') + '</span>';
    }).join('');
    if (sheetKind === 'hist' && sheetKey !== histKey()) openSheet('hist');
  }
  function histHtml() {
    var rolls = histRolls();
    var head = sheetHead('ประวัติ <small class="dt-hist-n">' + rolls.length + '</small>');
    if (!rolls.length) return head + '<div class="dt-hist-empty">ยังไม่มีผล</div>';
    var stats;
    var grid;
    if (MODE === 'hilo') {
      var tiers = { 'is-low': 0, 'is-eleven': 0, 'is-high': 0, 'is-triple': 0 };
      var faces = [0, 0, 0, 0, 0, 0, 0];
      rolls.forEach(function(r) { tiers[tierOf(r).cls] += 1; r.dice.forEach(function(d) { faces[d] += 1; }); });
      var maxT = Math.max(1, tiers['is-low'], tiers['is-eleven'], tiers['is-high'], tiers['is-triple']);
      var maxF = Math.max(1, faces[1], faces[2], faces[3], faces[4], faces[5], faces[6]);
      stats = '<div class="dt-hist-tiers">' + [['is-low', 'ต่ำ'], ['is-eleven', 'ไฮ'], ['is-high', 'สูง'], ['is-triple', 'ตอง']].map(function(t) {
        return '<div class="dt-hist-bar ' + t[0] + '"><span class="dt-hist-lbl">' + t[1] + '</span><span class="dt-hist-track"><i style="width:' + Math.max(4, Math.round(tiers[t[0]] / maxT * 100)) + '%"></i></span><b>' + tiers[t[0]] + '</b></div>';
      }).join('') + '</div><div class="dt-hist-sym">' + [1, 2, 3, 4, 5, 6].map(function(f) {
        return '<div class="dt-hist-cnt">' + faceHtml(f) + '<b>' + faces[f] + '</b><span class="dt-hist-mini"><i style="height:' + Math.max(6, Math.round(faces[f] / maxF * 100)) + '%"></i></span></div>';
      }).join('') + '</div>';
      grid = rolls.map(function(r, i) {
        var t = tierOf(r);
        return '<div class="dt-hist-cell ' + t.cls + (i === 0 ? ' is-new' : '') + '"><b>' + r.total + '</b>' + miniFaces(r) + '</div>';
      }).join('');
    } else {
      var cnt = {};
      FISH.forEach(function(id) { cnt[id] = 0; });
      rolls.forEach(function(r) { r.dice.forEach(function(d) { cnt[FISH[d - 1]] += 1; }); });
      var maxC = Math.max.apply(null, FISH.map(function(id) { return cnt[id]; }).concat(1));
      stats = '<div class="dt-hist-sym">' + FISH.map(function(id) {
        return '<div class="dt-hist-cnt">' + symImg(id) + '<b>' + cnt[id] + '</b><span class="dt-hist-mini"><i style="height:' + Math.max(6, Math.round(cnt[id] / maxC * 100)) + '%"></i></span></div>';
      }).join('') + '</div>';
      grid = rolls.map(function(r, i) {
        return '<div class="dt-hist-cell is-sym' + (i === 0 ? ' is-new' : '') + '">' + r.dice.map(function(d) { return symImg(FISH[d - 1]); }).join('') + '</div>';
      }).join('');
    }
    return head + stats + '<div class="dt-hist-grid dt-hist-grid--' + MODE + '">' + grid + '</div>';
  }

  function renderMat() {
    if (!S) return;
    if (!el.mat.dataset.built) buildMat(S.spots);
    var m = me();
    var acts = S.availableActions || {};
    var win = {};
    if ((S.phase === 'payout' || S.phase === 'finished') && S.lastResult) (S.lastResult.winningSpots || []).forEach(function(id) { win[id] = true; });
    var mine = (S.self && S.self.bets) || {};
    // ระหว่างจ่าย: ชิปบนช่องคือที่ลงไว้รอบนั้น (เซิร์ฟเวอร์ล้างแล้ว) — เอาจากผลรอบ
    var resultBets = {};
    var resultWho = {};
    if (S.phase === 'payout' && S.lastResult) {
      (S.lastResult.rows || []).forEach(function(row) {
        (row.bets || []).forEach(function(b) {
          if (row.playerId === playerId) resultBets[b.spot] = b.amount;
          else (resultWho[b.spot] = resultWho[b.spot] || []).push(row.playerId);
        });
      });
    }
    Object.keys(spotEls).forEach(function(id) {
      var b = spotEls[id];
      var amt = S.phase === 'payout' ? (resultBets[id] || 0) : (Number(mine[id]) || 0);
      var stack = b.querySelector('.dt-stack');
      stack.hidden = !amt;
      if (amt) stack.querySelector('b').textContent = fmt(amt);
      var who = S.phase === 'payout'
        ? (resultWho[id] || []).map(seatOf).filter(Boolean)
        : players().filter(function(p) { return p.playerId !== playerId && p.bets && Number(p.bets[id]) > 0; });
      var shown = who.slice(0, 2).map(function(p) { return tok(p); }).join('');
      b.querySelector('.dt-who').innerHTML = shown + (who.length > 2 ? '<span class="dt-who-more">+' + (who.length - 2) + '</span>' : '');
      b.classList.toggle('is-mine', !!amt);
      b.classList.toggle('is-win', !!win[id]);
      b.disabled = !(acts.canBet && S.phase === 'bet' && m && !m.left);
    });
  }

  function renderDock() {
    var m = me();
    var acts = (S && S.availableActions) || {};
    var chips = m ? m.chips : 0;
    if (shownChips === null || !revealing) shownChips = chips;
    el.balance.textContent = fmt(shownChips);
    var betting = !!S && S.phase === 'bet' && !!m && !m.left;
    // ชิปที่เลือก: ถ้ามีไม่พอ เลื่อนลงไปค่าที่ลงได้
    if (betting && chips >= 10 && chipValue > chips) {
      chipValue = CHIP_VALUES.filter(function(v) { return v <= chips; }).pop() || 10;
    }
    el.chips.querySelectorAll('.dt-chip').forEach(function(b) {
      var v = Number(b.dataset.chip);
      b.setAttribute('aria-checked', v === chipValue ? 'true' : 'false');
      b.disabled = !betting || !acts.canBet || v > chips;
    });
    el.clear.disabled = !acts.canClear || busy.clear;
    var r = el.ready;
    r.classList.remove('is-pulse', 'is-wait', 'is-rebuy');
    if (acts.canRebuy) {
      r.classList.add('is-rebuy', 'is-pulse');
      r.innerHTML = '<span aria-hidden="true">🪙</span> ขอชิป +1,000 <span class="dt-btn-sub">เหลือ ' + (acts.rebuysLeft || 0) + '</span>';
      r.dataset.act = 'rebuy';
      r.disabled = busy.rebuy;
      return;
    }
    r.dataset.act = 'ready';
    if (betting && m.ready) {
      r.classList.add('is-wait');
      var act = players().filter(function(p) { return !p.left; });
      r.innerHTML = '<span aria-hidden="true">✔</span> รอคนอื่น <span class="dt-btn-sub">' + act.filter(function(p) { return p.ready; }).length + '/' + act.length + '</span>';
      r.disabled = true;
      return;
    }
    if (betting) {
      r.innerHTML = '<span aria-hidden="true">✔</span> พร้อม' + (m.betTotal ? ' <span class="dt-btn-sub">ลง ' + fmt(m.betTotal) + '</span>' : '');
      r.disabled = !acts.canReady || busy.ready;
      if (m.betTotal) r.classList.add('is-pulse');
      return;
    }
    r.classList.add('is-wait');
    var ph = phase();
    r.innerHTML = ph === 'roll' ? '<span aria-hidden="true">🎲</span> เขย่า…' : ph === 'payout' ? '<span aria-hidden="true">⏭</span> รอบต่อไป' : ph === 'finished' ? '🏁 จบเกม' : '⏳ รอ';
    r.disabled = true;
  }

  function renderStatic() {
    if (!S) { renderDock(); return; }
    el.board.dataset.phase = S.phase;
    el.board.dataset.round = String(S.round || 0);
    renderTop();
    renderStrip();
    renderNow();
    renderMat();
    renderDock();
    renderRoad();
    var ph = S.phase;
    setLid(lidState(ph));
    if ((ph === 'payout' || ph === 'finished') && Array.isArray(S.dice)) setDice(S.dice);
    renderTotal(ph === 'payout' || ph === 'finished');
    if (ph === 'finished') showEnd(false);
    else hideEnd();
    if (sheetKind === 'rank') openSheet('rank');
    paintDebug();
  }

  // ---------- ฉาก: เปิดฝา → เต๋าตก → แต้ม → ป้าย → ชิปบิน ----------
  function fxNode(cls, html, style) {
    var n = document.createElement('div');
    n.className = cls;
    if (html) n.innerHTML = html;
    if (style) n.setAttribute('style', style);
    el.fx.appendChild(n);
    return n;
  }
  function clearFx() { el.fx.innerHTML = ''; }
  function burst(at, count, spread) {
    if (reduceMotion) return;
    var colors = ['#f5c86b', '#fff3c4', '#ef5b4c', '#7fb4ff'];
    for (var k = 0; k < (count || 18); k += 1) {
      var s = fxNode('dt-spark', '', '--c:' + colors[k % colors.length]);
      var ang = Math.random() * Math.PI * 2;
      var dist = (spread || 90) * (0.4 + Math.random() * 0.8);
      A(s, [
        { transform: 'translate(' + at.x + 'px,' + at.y + 'px) rotate(0deg)', opacity: 1 },
        { transform: 'translate(' + (at.x + Math.cos(ang) * dist) + 'px,' + (at.y + Math.sin(ang) * dist + 30) + 'px) rotate(' + (360 + Math.random() * 360) + 'deg) scale(0.4)', opacity: 0 }
      ], { duration: 700 + Math.random() * 400, easing: 'cubic-bezier(0.2, 0.7, 0.3, 1)' });
    }
  }
  function flyCoins(from, to, n, delay) {
    if (reduceMotion) return Promise.resolve();
    var ps = [];
    for (var k = 0; k < n; k += 1) {
      var coin = fxNode('dt-flycoin');
      coin.style.transform = 'translate(' + from.x + 'px,' + from.y + 'px)';
      coin.style.opacity = '0';
      var mid = { x: (from.x + to.x) / 2 + (Math.random() - 0.5) * 50, y: Math.min(from.y, to.y) - 40 - Math.random() * 40 };
      ps.push(A(coin, [
        { transform: 'translate(' + from.x + 'px,' + from.y + 'px) scale(0.6)', opacity: 0 },
        { transform: 'translate(' + from.x + 'px,' + from.y + 'px) scale(1)', opacity: 1, offset: 0.12 },
        { transform: 'translate(' + mid.x + 'px,' + mid.y + 'px) scale(1.15) rotate(180deg)', opacity: 1, offset: 0.55 },
        { transform: 'translate(' + to.x + 'px,' + to.y + 'px) scale(0.7) rotate(360deg)', opacity: 0.1 }
      ], { duration: 680, delay: (delay || 0) + k * 45, easing: 'cubic-bezier(0.45, 0, 0.25, 1)' }));
    }
    return Promise.all(ps);
  }
  function popTag(at, amount) {
    var t = fxNode('dt-pop ' + (amount >= 0 ? 'is-up' : 'is-down'), signed(amount));
    return A(t, [
      { transform: 'translate(' + at.x + 'px,' + at.y + 'px) translate(-50%, -50%) scale(0.6)', opacity: 0 },
      { transform: 'translate(' + at.x + 'px,' + (at.y - 24) + 'px) translate(-50%, -50%) scale(1.08)', opacity: 1, offset: 0.25 },
      { transform: 'translate(' + at.x + 'px,' + (at.y - 36) + 'px) translate(-50%, -50%)', opacity: 1, offset: 0.75 },
      { transform: 'translate(' + at.x + 'px,' + (at.y - 46) + 'px) translate(-50%, -50%)', opacity: 0 }
    ], { duration: 1200, easing: 'ease-out' });
  }
  function countTo(node, from, to) {
    if (reduceMotion || from === to) { node.textContent = fmt(to); return; }
    var t0 = performance.now();
    node.classList.toggle('is-up', to > from);
    node.classList.toggle('is-down', to < from);
    function step(t) {
      var k = Math.min(1, (t - t0) / 620);
      var e = 1 - Math.pow(1 - k, 3);
      node.textContent = fmt(from + (to - from) * e);
      if (k < 1) requestAnimationFrame(step);
      else setTimeout(function() { node.classList.remove('is-up', 'is-down'); }, 900);
    }
    requestAnimationFrame(step);
    A(node, [{ transform: 'scale(1.2)' }, { transform: 'scale(1)' }], { duration: 420, easing: 'cubic-bezier(0.34,1.56,0.64,1)', fill: 'none' });
  }
  function showDelta(amount) {
    var d = el.delta;
    d.textContent = signed(amount);
    d.className = 'dt-delta ' + (amount > 0 ? 'is-up' : 'is-down');
    void d.offsetWidth;
    d.classList.add('is-on');
    d.dataset.last = String(amount);
  }
  async function ribbon(html, opts) {
    opts = opts || {};
    var at = centerOf(el.dish);
    var rays = opts.rays ? fxNode('dt-rays', '', 'top:' + at.y + 'px') : null;
    var rib = fxNode('dt-ribbon', html, 'top:' + at.y + 'px');
    if (rays) A(rays, [{ opacity: 0, transform: 'rotate(0deg) scale(0.6)' }, { opacity: 1, transform: 'rotate(40deg) scale(1)' }], { duration: 1300, easing: 'linear' });
    await A(rib, [{ transform: 'translate(-50%, -50%) scaleX(0.1) rotate(-4deg)', opacity: 0 }, { transform: 'translate(-50%, -50%) scaleX(1.06) rotate(-4deg)', opacity: 1, offset: 0.7 }, { transform: 'translate(-50%, -50%) scaleX(1) rotate(-4deg)', opacity: 1 }], { duration: 320, easing: 'cubic-bezier(0.34,1.56,0.64,1)' });
    await wait(opts.hold || 950);
    await A(rib, [{ opacity: 1 }, { opacity: 0, transform: 'translate(-50%, -60%) rotate(-4deg)' }], { duration: 200 });
    if (rays) A(rays, [{ opacity: 1 }, { opacity: 0 }], { duration: 200 });
  }
  function bannerHtml(r) {
    if (r.banner === 'triple') return '<b>ตอง!</b><span>' + faceHtml(r.dice[0]) + faceHtml(r.dice[0]) + faceHtml(r.dice[0]) + '</span><em>x24</em>';
    if (r.banner === 'eleven') return '<b>ไฮ 11!</b><span>' + r.dice.map(faceHtml).join('') + '</span><em>x5</em>';
    if (r.banner === 'symbolTriple') { var id = FISH[r.dice[0] - 1]; return '<b>ตอง ' + esc(FISH_NAME[id]) + '!</b><span>' + symImg(id) + symImg(id) + symImg(id) + '</span><em>x3</em>'; }
    return '';
  }

  /** ฉากเปิดผล (เล่นเมื่อเห็นจริงว่า roll → payout) · จบแล้ว render ตาม state ล่าสุด */
  async function playReveal(prev) {
    var token = Date.now();
    revealing = token;
    var r = S.lastResult;
    var alive = function() { return revealing === token; };
    var hold = {};
    (prev ? prev.players : players()).forEach(function(p) { hold[p.playerId] = p.chips; });
    var before = prev && prev.self ? prev.self.chips : shownChips;
    shownChips = before;
    el.board.dataset.phase = 'roll';
    renderTop();
    renderStrip({ hold: hold });
    renderNow();
    renderDock();
    // 1) เปิดฝา
    setDice(r.dice);
    stopRattle();
    sfx.lid();
    el.board.dataset.lid = 'open';
    await wait(320);
    if (!alive()) return;
    // 2) เต๋าคว่ำลงจาน
    sfx.dice();
    var W = el.dish.offsetWidth;
    await Promise.all(dieNodes().map(function(d, k) {
      var v = r.dice[k];
      var sx = (k - 1) * W * 0.12;
      return A(d, [
        { transform: dieTransform(v, 540 + k * 90, 450, sx, -W * 0.22, 60) },
        { transform: dieTransform(v, 160, 120, sx * 0.3, W * 0.02, 0), offset: 0.6 },
        { transform: dieTransform(v, 20, 14, 0, -W * 0.02, 10), offset: 0.82 },
        { transform: dieTransform(v) }
      ], { duration: 640, delay: k * 70, easing: 'cubic-bezier(0.3, 0.6, 0.35, 1)', fill: 'none' });
    }));
    if (!alive()) return;
    // 3) แต้ม + ช่องที่ชนะสว่าง
    el.board.dataset.phase = 'payout';
    renderMat();
    renderTotal(true);
    renderRoad();
    sfx.tick();
    if (!el.total.hidden) A(el.total, [{ transform: 'translateX(-50%) scale(0.4)', opacity: 0 }, { transform: 'translateX(-50%) scale(1.12)', opacity: 1, offset: 0.65 }, { transform: 'translateX(-50%) scale(1)', opacity: 1 }], { duration: 300, easing: 'cubic-bezier(0.34,1.56,0.64,1)', fill: 'none' });
    // ลูกที่ตรงช่องที่ฉันลง (ไฮโลเต็ง / น้ำเต้าปูปลา) เรืองทอง
    var row = myRow();
    pendingMoney = row ? { delta: row.delta, before: before, returned: row.returned } : null;
    if (row) {
      var hitFaces = {};
      row.bets.forEach(function(b) { var def = spotDefs[b.spot]; if (b.win && def && def.faces && def.faces.length === 1) hitFaces[def.faces[0]] = true; });
      dieNodes().forEach(function(d, k) { d.classList.toggle('is-win', !!hitFaces[r.dice[k]]); });
    }
    await wait(260);
    if (!alive()) return;
    // 4) ป้ายฉลอง: ตอง / ไฮ 11 / ตองสัญลักษณ์
    if (r.banner) {
      sfx.big();
      haptic([10, 30, 10]);
      burst(centerOf(el.dish), 26, 120);
      await ribbon(bannerHtml(r), { rays: true, hold: 760 });
      if (!alive()) return;
    }
    // 5) ชิป: ฉันได้ = เหรียญจากจานเข้ากระเป๋า · เสีย = ชิปจากช่องกลับจาน · คนอื่นที่ได้ = เหรียญเข้าการ์ด
    var dishAt = centerOf(el.dice);
    (r.rows || []).forEach(function(rw) {
      if (rw.playerId === playerId) return;
      var card = el.strip.querySelector('.dt-pc[data-id="' + rw.playerId + '"]');
      if (!card || rw.delta <= 0) return;
      flyCoins(dishAt, centerOf(card), rw.bigWin ? 9 : 4, 60);
      if (rw.bigWin) setTimeout(function() { burst(centerOf(card), 16, 60); }, 650);
    });
    if (row && row.delta > 0) {
      flyCoins(dishAt, centerOf(el.bank), row.bigWin ? 10 : Math.min(8, 3 + Math.round(row.delta / 100)), 0);
      setTimeout(function() { sfx.coin(); }, 420);
    } else if (row && row.delta < 0) {
      row.bets.filter(function(b) { return !b.win; }).slice(0, 4).forEach(function(b, k) {
        var spot = spotEls[b.spot];
        if (!spot) return;
        var chip = fxNode('dt-coin dt-flychip', '', '--c:#7b8496');
        var from = centerOf(spot);
        A(chip, [
          { transform: 'translate(' + from.x + 'px,' + from.y + 'px) scale(1)', opacity: 1 },
          { transform: 'translate(' + dishAt.x + 'px,' + dishAt.y + 'px) scale(0.5)', opacity: 0 }
        ], { duration: 520, delay: k * 60, easing: 'cubic-bezier(0.5, 0, 0.3, 1)' });
      });
      sfx.sad();
    }
    await wait(520);
    settleMoney();
    if (!alive()) return;
    if (row && row.bigWin) { haptic([20, 40, 20]); sfx.fanfare(); await ribbon('<b>ปังมาก!</b><em>' + signed(row.delta) + '</em>', { hold: 600 }); }
    else if (row && row.delta > 0) haptic(14);
    if (!alive()) return;
    revealing = 0;
    renderStrip();
    renderNow();
    renderDock();
    if (S.phase === 'finished') { await wait(900); renderStatic(); }
    else if (S.phase !== 'payout') renderStatic();
  }
  /** ยอดของฉันหลังเปิดผล: ป้าย +/− เด้ง แล้วนับเลขขึ้น/ลง (ครั้งเดียวต่อรอบ แม้ฉากถูกตัด) */
  var pendingMoney = null;
  function settleMoney() {
    var pm = pendingMoney;
    pendingMoney = null;
    if (!pm) return;
    if (pm.delta !== 0) {
      showDelta(pm.delta);
      countTo(el.balance, pm.before, pm.before + pm.returned);
    }
    shownChips = pm.before + pm.returned;
  }
  function stopReveal() {
    settleMoney();
    revealing = 0;
    clearFx();
    dieNodes().forEach(function(d) { d.classList.remove('is-win'); });
  }

  // ---------- จบเกม: โพเดียม ----------
  function hideEnd() { if (!el.end.hidden) el.end.hidden = true; endShownFor = null; }
  function showEnd(celebrate) {
    if (!S || !S.standings) return;
    var key = S.step;
    var rows = S.standings.map(function(r) { return Object.assign({}, r, { seat: seatOf(r.playerId) || { playerId: r.playerId, name: r.name, avatar: '👤', color: '#6c7a93' } }); });
    var meRow = rows.find(function(r) { return r.playerId === playerId; });
    var top = rows[0];
    var won = top && top.playerId === playerId;
    var host = S.isHost === undefined ? BOOT.isHost : S.isHost;
    var pod = function(r, cls) {
      if (!r) return '<div class="dt-pod is-empty ' + cls + '"><div class="dt-pod-block"></div></div>';
      return '<div class="dt-pod ' + cls + '">' + (cls === 'r1' ? '<span class="dt-pod-crown" aria-hidden="true">👑</span>' : '') + tok(r.seat) +
        '<span class="dt-pod-name">' + esc(r.playerId === playerId ? 'คุณ' : r.name) + '</span>' +
        '<span class="dt-net ' + tone3(r.net) + '">' + signed(r.net) + '</span>' +
        '<span class="dt-pod-chips"><span class="dt-coin dt-coin--mini" aria-hidden="true"></span>' + fmt(r.chips) + '</span>' +
        '<div class="dt-pod-block">' + r.rank + '</div></div>';
    };
    var rest = rows.slice(3).map(function(r) {
      return '<div class="dt-rank' + (r.playerId === playerId ? ' is-self' : '') + '"><b>' + r.rank + '</b>' + tok(r.seat) +
        '<span class="dt-rank-name">' + esc(r.playerId === playerId ? 'คุณ' : r.name) + '<small><span class="dt-coin dt-coin--mini" aria-hidden="true"></span>' + fmt(r.chips) + (r.rebuys ? ' · ขอใหม่ ' + r.rebuys : '') + '</small></span>' +
        '<span class="dt-net ' + tone3(r.net) + '">' + signed(r.net) + '</span></div>';
    }).join('');
    var title = top && top.net > 0 ? (won ? 'คุณกำไรสูงสุด!' : esc(top.name) + ' กำไรสูงสุด!') : 'ไม่มีใครได้กำไร';
    var html = '<div class="dt-end-inner">' +
      '<div class="dt-end-kicker">' + (won ? 'คุณชนะ!' : 'จบ ' + (S.round || 10) + ' รอบ') + '</div>' +
      '<h2 class="dt-end-title">' + title + '</h2>' +
      (meRow ? '<div class="dt-end-me"><span class="dt-net ' + tone3(meRow.net) + '">' + signed(meRow.net) + '</span><small>อันดับ ' + meRow.rank + '<br><span class="dt-coin dt-coin--mini" aria-hidden="true"></span>' + fmt(meRow.chips) + '</small></div>' : '') +
      '<div class="dt-podium">' + pod(rows[1], 'r2') + pod(rows[0], 'r1') + pod(rows[2], 'r3') + '</div>' +
      (rest ? '<div class="dt-end-list">' + rest + '</div>' : '') +
      '<div class="dt-end-btns">' + (host ? '<button type="button" class="dt-btn dt-btn--primary" id="dtAgainBtn">🎲 เล่นอีก</button>' : '') +
      '<button type="button" class="dt-btn" id="dtBackBtn">🏠 กลับห้อง</button></div>' +
      '<div class="dt-end-note" id="dtEndNote">' + (host ? '' : 'รอหัวห้องกดเล่นอีก · ') + (S.hasBots ? 'มีบอท ไม่นับสถิติ · ' : '') + 'ชิปในเกม ไม่มีมูลค่าจริง</div>' +
      '</div>';
    if (endShownFor === key && !el.end.hidden) return;
    endShownFor = key;
    el.end.innerHTML = html;
    el.end.hidden = false;
    closeSheet();
    if (celebrate !== false && won) { sfx.big(); confetti(40); }
  }
  function confetti(n) {
    if (reduceMotion) return;
    var colors = ['#f5c86b', '#ef5b4c', '#7fb4ff', '#ffffff', '#b98cff'];
    for (var k = 0; k < n; k += 1) {
      var c = document.createElement('div');
      c.className = 'dt-confetti';
      c.style.setProperty('--c', colors[k % colors.length]);
      document.body.appendChild(c);
      var x = Math.random() * window.innerWidth;
      var a = c.animate([
        { transform: 'translate(' + x + 'px,-20px) rotate(0deg)' },
        { transform: 'translate(' + (x + (Math.random() - 0.5) * 120) + 'px,' + (window.innerHeight + 30) + 'px) rotate(' + (360 + Math.random() * 540) + 'deg)' }
      ], { duration: 1800 + Math.random() * 1400, delay: Math.random() * 500, easing: 'cubic-bezier(0.3, 0.4, 0.5, 1)' });
      a.finished.then(function(node) { return function() { node.remove(); }; }(c), function() {});
    }
  }

  // ---------- แผ่นล่าง: ตารางจ่าย / อันดับ ----------
  function sheetHead(title) { return '<div class="dt-sheet-head"><h3 id="dtSheetTitle">' + title + '</h3><button type="button" class="dt-sheet-x" data-close="1" aria-label="ปิด">✕</button></div>'; }
  function xs(list) { return '<span class="dt-pt-x">' + list.map(function(x) { return '<span' + (x === 'แพ้' ? ' class="is-no"' : '') + '>' + x + '</span>'; }).join('') + '</span>'; }
  function ptRow(art, pays) { return '<div class="dt-pt-row"><span class="dt-pt-art">' + art + '</span>' + xs(pays) + '</div>'; }
  function helpHtml() {
    var chipsRow = '<div class="dt-pt-row"><span class="dt-pt-art">' + CHIP_VALUES.map(function(v) { return '<span class="dt-coin" data-v="' + v + '" style="width:34px;height:34px;font-size:.72rem">' + v + '</span>'; }).join('') + '</span><span class="dt-pt-x"><span>≤500</span></span></div>';
    if (MODE === 'fishprawncrab') {
      var all = FISH.map(function(id) { return symImg(id); }).join('');
      return sheetHead('ตารางจ่าย') + '<div class="dt-pt">' +
        ptRow(symImg('crab') + '<b>ออก 1 ลูก</b>', ['x1']) +
        ptRow(symImg('crab') + symImg('crab') + '<b>ออก 2 ลูก</b>', ['x2']) +
        ptRow(symImg('crab') + symImg('crab') + symImg('crab') + '<b>ออก 3 ลูก</b>', ['x3']) +
        ptRow('<b>ไม่ออก</b>', ['แพ้']) +
        '<div class="dt-pt-row" style="grid-template-columns:1fr"><span class="dt-pt-art" style="justify-content:space-between">' + all + '</span></div>' +
        '<div class="dt-pt-sep">ชิป · ช่องละไม่เกิน</div>' + chipsRow + '</div>';
    }
    return sheetHead('ตารางจ่าย') + '<div class="dt-pt">' +
      ptRow('<b>ต่ำ</b><small>4–10</small>', ['x1']) +
      ptRow('<b>สูง</b><small>12–17</small>', ['x1']) +
      ptRow('<b>ไฮ</b><small>11</small>', ['x5']) +
      ptRow(faceHtml(3) + '<b>เต็ง</b>', ['x1', 'x2', 'x3']) +
      ptRow(faceHtml(2) + faceHtml(5) + '<b>โต๊ด</b>', ['x5']) +
      ptRow(faceHtml(4) + faceHtml(4) + faceHtml(4) + '<b>ตอง</b>', ['x24']) +
      ptRow('<b>ตอง</b><small>ต่ำ/สูง</small>', ['แพ้']) +
      '<div class="dt-pt-sep">ชิป · ช่องละไม่เกิน</div>' + chipsRow + '</div>';
  }
  function rankRows() {
    var lim = (S && S.limits) || { startChips: 1000, rebuyChips: 1000 };
    if (S && S.standings) return S.standings.map(function(r) { return Object.assign({}, r, { seat: seatOf(r.playerId) }); });
    return players().map(function(p) {
      var buyIn = (lim.startChips || 1000) + (p.rebuys || 0) * (lim.rebuyChips || 1000);
      return { playerId: p.playerId, name: p.name, chips: p.chips + (p.betTotal || 0), net: p.chips + (p.betTotal || 0) - buyIn, rebuys: p.rebuys, left: p.left, seat: p };
    }).sort(function(a, b) { return (a.left - b.left) || (b.net - a.net) || (b.chips - a.chips); }).map(function(r, i) { r.rank = i + 1; return r; });
  }
  function rankHtml() {
    return sheetHead('🏆 อันดับ · กำไร') + rankRows().map(function(r) {
      return '<div class="dt-rank' + (r.playerId === playerId ? ' is-self' : '') + '"><b>' + r.rank + '</b>' + tok(r.seat) +
        '<span class="dt-rank-name">' + esc(r.playerId === playerId ? 'คุณ' : r.name) + '<small><span class="dt-coin dt-coin--mini" aria-hidden="true"></span>' + fmt(r.chips) + (r.rebuys ? ' · ขอใหม่ ' + r.rebuys : '') + (r.left ? ' · ออกแล้ว' : '') + '</small></span>' +
        '<span class="dt-net ' + tone3(r.net) + '">' + signed(r.net) + '</span></div>';
    }).join('');
  }
  function openSheet(kind) {
    sheetKind = kind;
    sheetKey = histKey();
    var top = el.sheetCard.scrollTop;
    el.sheetCard.innerHTML = kind === 'help' ? helpHtml() : kind === 'hist' ? histHtml() : rankHtml();
    el.sheetCard.scrollTop = top;
    el.sheet.hidden = false;
  }
  function closeSheet() { sheetKind = null; el.sheet.hidden = true; }
  el.sheet.addEventListener('click', function(e) { if (e.target.closest('[data-close]')) closeSheet(); });
  document.addEventListener('keydown', function(e) { if (e.key === 'Escape' && sheetKind) closeSheet(); });
  $('#dtHelpBtn').addEventListener('click', function() { openSheet('help'); });
  $('#dtRankBtn').addEventListener('click', function() { openSheet('rank'); });
  el.road.addEventListener('click', function() { openSheet('hist'); });

  // ---------- คำสั่ง ----------
  function send(event, payload, done) {
    socket.emit(event, Object.assign({ roomId: roomId }, payload || {}), function(res) {
      if (!res || !res.success) {
        toast((res && res.error) || 'ทำรายการไม่สำเร็จ', true);
        sfx.bad();
        socket.emit('dice_requestState', { roomId: roomId });
      }
      if (done) done(res || {});
    });
  }
  function flyChip(toNode) {
    if (reduceMotion) return;
    var src = el.chips.querySelector('.dt-chip[data-chip="' + chipValue + '"] .dt-coin');
    if (!src || !toNode) return;
    var from = centerOf(src);
    var to = centerOf(toNode);
    var c = fxNode('dt-coin dt-flychip', String(chipValue));
    c.dataset.v = String(chipValue);
    A(c, [
      { transform: 'translate(' + from.x + 'px,' + from.y + 'px) scale(1)', opacity: 1 },
      { transform: 'translate(' + ((from.x + to.x) / 2) + 'px,' + (Math.min(from.y, to.y) - 30) + 'px) scale(1.1)', opacity: 1, offset: 0.5 },
      { transform: 'translate(' + to.x + 'px,' + to.y + 'px) scale(0.7)', opacity: 0 }
    ], { duration: 360, easing: 'cubic-bezier(0.3, 0.6, 0.35, 1)' }).then(function() { c.remove(); });
  }
  el.mat.addEventListener('click', function(e) {
    var b = e.target.closest('.dt-spot');
    if (!b || b.disabled || !S || S.phase !== 'bet') return;
    var m = me();
    if (!m || m.left) return;
    var id = b.dataset.spot;
    var cur = Number((S.self && S.self.bets && S.self.bets[id]) || 0);
    var max = (S.limits && S.limits.spotMax) || 500;
    if (m.chips < chipValue) { toast('ชิปไม่พอ', true); sfx.bad(); return; }
    if (cur + chipValue > max) { b.classList.remove('is-full'); void b.offsetWidth; b.classList.add('is-full'); toast('ช่องนี้เต็ม ' + max, true); sfx.bad(); return; }
    b.classList.remove('is-pop'); void b.offsetWidth; b.classList.add('is-pop');
    flyChip(b);
    sfx.chip();
    haptic(8);
    send('dice_placeBet', { spot: id, amount: chipValue, step: S.step });
  });
  el.chips.addEventListener('click', function(e) {
    var b = e.target.closest('.dt-chip');
    if (!b || b.disabled) return;
    chipValue = Number(b.dataset.chip);
    try { localStorage.setItem('diceChip', String(chipValue)); } catch (err) { /* ignore */ }
    sfx.tick();
    renderDock();
  });
  el.clear.addEventListener('click', function() {
    if (!S || busy.clear) return;
    busy.clear = true;
    renderDock();
    send('dice_clearBets', { step: S.step }, function() { busy.clear = false; renderDock(); });
  });
  el.ready.addEventListener('click', function() {
    if (!S) return;
    var act = el.ready.dataset.act;
    if (act === 'rebuy') {
      if (busy.rebuy) return;
      busy.rebuy = true;
      renderDock();
      send('dice_rebuy', { step: S.step }, function(res) { busy.rebuy = false; if (res.success) { sfx.coin(); showDelta(1000); } renderDock(); });
      return;
    }
    if (busy.ready) return;
    busy.ready = true;
    renderDock();
    haptic(12);
    send('dice_ready', { step: S.step }, function() { busy.ready = false; renderDock(); });
  });

  // ---------- รับ state ----------
  function onState(next) {
    if (!next || !next.variant) return;
    skew = (next.serverNow || Date.now()) - Date.now();
    var prev = S;
    S = next;
    var sameGame = prev && prev.status !== 'waiting';
    var rolledNow = sameGame && prev.phase === 'roll' && next.phase === 'payout' && prev.round === next.round && next.lastResult;
    var jumpedToFinish = sameGame && prev.phase === 'roll' && next.phase === 'finished' && next.lastResult && next.lastResult.round === prev.round;
    if (rolledNow || jumpedToFinish) {
      el.board.dataset.round = String(next.round || 0);
      playReveal(prev);
      return;
    }
    if (revealing) {
      // ระหว่างฉาก: เปลี่ยนแค่ที่ไม่กระทบฉาก (คนอื่นกดพร้อม ฯลฯ)
      if (next.phase === 'payout' || next.phase === 'finished') return;
      stopReveal();
    }
    if (prev && prev.phase !== next.phase) {
      if (next.phase === 'roll') { sfx.tick(); haptic(10); }
      if (next.phase === 'bet' && prev.phase !== 'bet') { clearFx(); dieNodes().forEach(function(d) { d.classList.remove('is-win'); }); }
    }
    renderStatic();
  }
  setInterval(function() {
    tickTimer();
    if (S && S.phase === 'finished') {
      var note = document.getElementById('dtEndNote');
      if (note && S.returnLobbyEndsAt) {
        var left = Math.max(0, Math.ceil((S.returnLobbyEndsAt - nowServer()) / 1000));
        note.dataset.left = String(left);
        note.textContent = (S.isHost ? '' : 'รอหัวห้องกดเล่นอีก · ') + 'กลับห้องรอใน ' + left + ' วิ';
      }
    }
  }, 250);

  // ---------- ปุ่มบน ----------
  function paintSound() { var b = $('#dtSoundBtn'); b.setAttribute('aria-pressed', soundOn ? 'true' : 'false'); }
  $('#dtSoundBtn').addEventListener('click', function() {
    soundOn = !soundOn;
    try { localStorage.setItem('diceSound', soundOn ? 'on' : 'off'); } catch (e) { /* ignore */ }
    paintSound();
    if (soundOn) sfx.coin(); else stopRattle();
  });
  paintSound();

  var allowNavigation = false;
  function exitConsequences() {
    if (!S || S.phase === 'finished' || S.status === 'waiting') return ['เกมจบแล้ว — กลับไปหน้ารวมห้อง'];
    var m = me();
    if (!m || m.left) return ['คุณออกจากโต๊ะแล้ว — ออกได้เลย'];
    var lines = [];
    if (S.phase === 'bet' && m.betTotal) lines.push('ชิปที่ลงรอบนี้คืนให้คุณ');
    if (S.phase === 'roll') lines.push('ชิปบนโต๊ะวัดผลตามเต๋ารอบนี้');
    lines.push('ที่นั่งของคุณออกจากเกม — คนอื่นเล่นต่อ');
    if (S.isHost) lines.push('คุณเป็นหัวห้อง — หัวห้องจะย้ายไปคนอื่น');
    return lines;
  }
  var exit = window.roomExit.create({
    socket: socket, roomId: roomId, playerId: playerId,
    consequences: exitConsequences,
    onLeave: function() { allowNavigation = true; },
    theme: { background: '#1d2433', color: '#fff', confirmButtonColor: '#b3262e' }
  });
  $('#dtExitBtn').addEventListener('click', exit.confirm);
  var touched = false;
  document.addEventListener('pointerdown', function() { touched = true; }, { once: true, capture: true });
  window.addEventListener('beforeunload', function(e) { var m = me(); if (touched && !allowNavigation && S && S.phase !== 'finished' && m && !m.left) e.preventDefault(); });

  el.end.addEventListener('click', function(e) {
    var b = e.target.closest('button');
    if (!b) return;
    if (b.id === 'dtAgainBtn') {
      b.disabled = true;
      socket.emit('startGameFromLobby', { roomId: roomId }, function(res) {
        if (res && !res.success) { b.disabled = false; toast(res.error || 'เริ่มใหม่ไม่สำเร็จ', true); }
      });
    }
    if (b.id === 'dtBackBtn') {
      socket.emit('returnFinishedToLobby', { roomId: roomId }, function(res) {
        if (res && (res.canReturnSelf || res.success === false)) { allowNavigation = true; window.location.href = '/room/' + roomId + '?playerId=' + playerId; }
      });
    }
  });

  // ---------- socket ----------
  socket.on('connect', function() {
    if (exit.isLeaving()) return;
    el.conn.hidden = true;
    socket.emit('initPlayer', playerId);
    socket.emit('setRoom', { roomId: roomId, playerId: playerId });
    socket.emit('dice_requestState', { roomId: roomId });
  });
  socket.on('disconnect', function() { el.conn.hidden = false; });
  socket.on('dice_state', onState);
  function goLobby() { if (exit.isLeaving()) return; allowNavigation = true; window.location.href = '/room/' + roomId + '?playerId=' + playerId; }
  socket.on('redirectToLobby', goLobby);
  socket.on('restartGame', goLobby);
  socket.on('returnToLobby', function(data) { if (S && data && data.endsAt) S.returnLobbyEndsAt = data.endsAt; });
  socket.on('gameStarting', function() { if (exit.isLeaving()) return; allowNavigation = true; window.location.href = '/game/' + roomId + '?playerId=' + playerId; });
  socket.on('kickedFromRoom', function(data) {
    if (exit.isLeaving()) return;
    allowNavigation = true;
    var go = function() { window.location.href = '/rooms?playerId=' + playerId; };
    if (window.Swal) Swal.fire({ icon: 'error', title: 'ถูกเตะออกจากห้อง', text: (data && data.reason) || '', background: '#1d2433', color: '#fff' }).then(go);
    else go();
  });

  // ---------- /m เมนูทดสอบ (แอดมินเว็บเท่านั้น · เซิร์ฟเวอร์ตรวจสิทธิ์ทุกคำสั่ง · ไม่แจ้งในห้อง) ----------
  var dbg = {
    panel: $('#dtDebug'), head: $('#dtDebugHead'), toggle: $('#dtDebugToggle'), close: $('#dtDebugClose'),
    targets: $('#dtDbgTargets'), targetName: $('#dtDbgTargetName'), headTarget: $('#dtDbgHeadTarget'),
    status: $('#dtDbgStatus'), faces: $('#dtDbgFaces'), next: $('#dtDbgNext'), amt: $('#dtDbgAmt')
  };
  var dbgTarget = null;
  var dbgDice = [6, 6, 6];
  (function buildFacePicker() {
    var rows = '';
    for (var k = 0; k < 3; k += 1) {
      var opts = '';
      for (var f = 1; f <= 6; f += 1) {
        opts += '<button type="button" class="dt-dbg-face" role="radio" data-die="' + k + '" data-face="' + f + '" aria-label="ลูก ' + (k + 1) + ' หน้า ' + f + '">' +
          (MODE === 'fishprawncrab' ? symImg(FISH[f - 1]) : faceHtml(f)) + '</button>';
      }
      rows += '<div class="dt-dbg-die" role="radiogroup" aria-label="เต๋าลูกที่ ' + (k + 1) + '">' + opts + '</div>';
    }
    dbg.faces.innerHTML = rows;
  })();
  function paintFaces() {
    dbg.faces.querySelectorAll('.dt-dbg-face').forEach(function(b) {
      b.setAttribute('aria-checked', dbgDice[Number(b.dataset.die)] === Number(b.dataset.face) ? 'true' : 'false');
    });
  }
  function dbgActiveTarget() {
    var list = players().filter(function(p) { return !p.left; });
    var cur = list.find(function(p) { return p.playerId === dbgTarget; }) || list.find(function(p) { return p.playerId === playerId; }) || list[0] || null;
    dbgTarget = cur ? cur.playerId : null;
    return cur;
  }
  function paintDebug() {
    if (!dbg.panel || dbg.panel.hidden) return;
    if (!S || S.phase === 'finished') { dbg.panel.hidden = true; return; }
    var t = dbgActiveTarget();
    dbg.targetName.textContent = t ? nameOf(t) : '—';
    dbg.headTarget.innerHTML = t ? '🎯 ' + tok(t) + '<span>' + esc(nameOf(t)) + '</span>' : '';
    dbg.targets.innerHTML = players().filter(function(p) { return !p.left; }).map(function(p) {
      var on = t && p.playerId === t.playerId;
      return '<button type="button" class="dt-dbg-tgt' + (on ? ' is-on' : '') + '" role="radio" aria-checked="' + on + '" data-tgt="' + esc(p.playerId) + '" style="--tk:' + esc(p.color || '#f5c86b') + '" aria-label="' + esc(p.name) + '">' + tok(p) + '</button>';
    }).join('');
    paintFaces();
  }
  function dbgStatus(text, bad) {
    dbg.status.textContent = String(text || '').slice(0, 58);
    dbg.status.classList.toggle('is-bad', !!bad);
    dbg.status.classList.add('is-on');
    clearTimeout(dbgStatus.t);
    dbgStatus.t = setTimeout(function() { dbg.status.classList.remove('is-on'); }, 3500);
  }
  function faceWord(d) { return MODE === 'fishprawncrab' ? FISH_NAME[FISH[d - 1]] : String(d); }
  function requestReveal() { socket.emit('dice_admin_reveal'); }
  socket.on('dice_admin_reveal', function(r) {
    if (!r) return;
    dbg.next.textContent = r.debugNextRoll ? 'ตั้งไว้: ' + r.debugNextRoll.map(faceWord).join(' · ') : 'ทอยถัดไป: สุ่มปกติ';
  });
  socket.on('dice_admin_reveal_denied', function() { dbg.next.textContent = ''; });
  function dbgSend(action, extra) {
    socket.emit('dice_debug_' + action, Object.assign({ roomId: roomId }, extra || {}), function(res) {
      if (res && res.success) { dbgStatus('✓ ' + (res.note || 'เรียบร้อย')); requestReveal(); }
      else dbgStatus('✗ ' + ((res && res.error) || 'ทำรายการไม่สำเร็จ'), true);
    });
  }
  function dbgConfirm(title, go) {
    if (!window.Swal) { if (window.confirm(title)) go(); return; }
    Swal.fire({ icon: 'warning', title: title, showCancelButton: true, confirmButtonText: 'ทำเลย', cancelButtonText: 'ยกเลิก', background: '#1d2433', color: '#fff', confirmButtonColor: '#c2410c' })
      .then(function(r) { if (r.isConfirmed) go(); });
  }
  function runDebug(kind) {
    var t = dbgActiveTarget();
    var target = t ? t.playerId : undefined;
    switch (kind) {
      case 'nextRoll': dbgSend('nextRoll', { dice: dbgDice.slice() }); break;
      case 'triple': {
        var f = 1 + Math.floor(Math.random() * 6);
        dbgDice = [f, f, f];
        paintFaces();
        dbgSend('nextRoll', { dice: dbgDice.slice() });
        break;
      }
      case 'addChips': case 'setChips': {
        var v = Math.floor(Number(dbg.amt.value));
        var min = kind === 'setChips' ? 0 : 1;
        if (!(v >= min && v <= 1000000)) { dbgStatus('ใส่จำนวน ' + min + '–1,000,000', true); return; }
        dbgSend(kind, { target: target, amount: v });
        break;
      }
      case 'botBets': dbgSend('botBets', {}); break;
      case 'skipTimer': dbgSend('skipTimer', {}); break;
      case 'finish': dbgConfirm('จบเกมเลย? (เรียงตามกำไร)', function() { dbgSend('finish', {}); }); break;
      default:
    }
  }
  function setDebugMin(min) {
    dbg.panel.classList.toggle('is-min', min);
    dbg.toggle.textContent = min ? '+' : '–';
    dbg.toggle.setAttribute('aria-label', min ? 'ขยาย' : 'ย่อ');
  }
  if (dbg.panel) {
    var drag = null;
    dbg.head.addEventListener('pointerdown', function(ev) {
      if (ev.target.closest('button')) return;
      var rect = dbg.panel.getBoundingClientRect();
      drag = { x: ev.clientX, y: ev.clientY, left: rect.left, top: rect.top, moved: false };
      dbg.head.setPointerCapture(ev.pointerId);
    });
    dbg.head.addEventListener('pointermove', function(ev) {
      if (!drag) return;
      var dx = ev.clientX - drag.x;
      var dy = ev.clientY - drag.y;
      if (!drag.moved && dx * dx + dy * dy < 36) return;
      drag.moved = true;
      dbg.panel.style.left = Math.max(0, Math.min(window.innerWidth - dbg.panel.offsetWidth, drag.left + dx)) + 'px';
      dbg.panel.style.top = Math.max(0, Math.min(window.innerHeight - 48, drag.top + dy)) + 'px';
      dbg.panel.style.right = 'auto';
    });
    dbg.head.addEventListener('pointerup', function() {
      if (drag && !drag.moved && dbg.panel.classList.contains('is-min')) setDebugMin(false);
      drag = null;
    });
    dbg.toggle.addEventListener('click', function(ev) { ev.preventDefault(); ev.stopPropagation(); setDebugMin(!dbg.panel.classList.contains('is-min')); });
    dbg.close.addEventListener('click', function(ev) { ev.preventDefault(); ev.stopPropagation(); dbg.panel.hidden = true; });
    dbg.panel.addEventListener('click', function(ev) {
      var face = ev.target.closest('[data-face]');
      if (face) { dbgDice[Number(face.dataset.die)] = Number(face.dataset.face); paintFaces(); return; }
      var tgt = ev.target.closest('[data-tgt]');
      if (tgt) { dbgTarget = tgt.dataset.tgt; paintDebug(); return; }
      var b = ev.target.closest('[data-dbg]');
      if (b) runDebug(b.dataset.dbg);
    });
  }
  function openDebug(text) {
    if (String(text || '').trim().toLowerCase() !== '/m') return false;
    if (!BOOT.isSiteAdmin) {
      if (window.Swal) Swal.fire({ icon: 'error', title: '/m ใช้ได้เฉพาะแอดมินเว็บ', background: '#1d2433', color: '#fff' });
      else toast('/m ใช้ได้เฉพาะแอดมินเว็บ', true);
      return true;
    }
    if (!S || S.phase === 'finished' || S.status !== 'playing') { toast('ยังไม่มีโต๊ะที่กำลังเล่น'); return true; }
    dbg.panel.hidden = false;
    setDebugMin(false);
    paintDebug();
    requestReveal();
    var c = $('#closeChat');
    if (c && $('#chatBox').style.display !== 'none') c.click();
    return true;
  }
  if (window.initChatPanel) window.initChatPanel({ socket: socket, playerId: playerId, playerName: BOOT.playerName, onCommand: openDebug });

  // ---------- เริ่ม ----------
  if (S && S.spots) buildMat(S.spots);
  if (S) renderStatic(); else renderDock();
  // เทส/ถ่ายภาพ: อ่าน state และส่งคำสั่งผ่าน socket ของหน้านี้ (เซิร์ฟเวอร์ตรวจสิทธิ์เหมือนเดิม)
  window.__dice = {
    state: function() { return S; },
    revealing: function() { return !!revealing; },
    chip: function() { return chipValue; },
    openDebug: function() { return openDebug('/m'); },
    emit: function(ev, payload) { return new Promise(function(resolve) { socket.emit(ev, Object.assign({ roomId: roomId }, payload || {}), function(res) { resolve(res || {}); }); }); }
  };
})();

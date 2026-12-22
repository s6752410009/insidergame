/* เต๋าโกหก (กระดานฝั่ง client)
 * สื่อด้วยภาพ: ถ้วยคู่แข่ง + จุดบอกจำนวนเต๋า · ชิปทายใหญ่ (จำนวน × เต๋า 3D) · แถวชิปทายของรอบ · เต๋า 3D ของเรา
 * ข้อความบนกระดานสั้น (ไม่เกิน 60 ตัวอักษร) · state จากเซิร์ฟเวอร์ทาง 'liardice_state'
 * เต๋าคนอื่นมาถึงหน้านี้เฉพาะตอนเปิดถ้วย (state.reveal / state.rounds) — /m ดูทาง 'liardice_admin_reveal' ส่งเฉพาะแอดมิน
 * ทุกคำสั่งแนบ step ของ state ล่าสุด (กดเบิ้ล/หน้าจอเก่า เซิร์ฟเวอร์ปฏิเสธ)
 * ระหว่างเปิดถ้วย diceCount เป็นค่าหลังเสียเต๋าแล้ว — ฉากเปิดถ้วยใช้ reveal.dice (ก่อนหัก) + reveal.loserId
 * แบบอย่างภาพ/โมชัน/แผง /m: ดัมมี่ (public/js/dummyBoard.js) + โต๊ะเต๋า (public/js/diceTableBoard.js) */
(function() {
  'use strict';
  var BOOT = window.__LIARDICE__ || {};
  var roomId = BOOT.roomId;
  var playerId = BOOT.playerId;
  var reduceMotion = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  var root = document.documentElement;
  root.classList.add('ld-active');
  if (window.SetthiArt && window.SetthiArt.KANOK) root.style.setProperty('--st-kanok', window.SetthiArt.KANOK);

  var $ = function(sel) { return document.querySelector(sel); };
  var el = {
    board: $('#liardice-board'), round: $('#ldRound'), roundTxt: $('#ldRoundTxt'), histN: $('#ldHistN'), opps: $('#ldOpps'),
    now: $('#ldNow'), nowIco: $('#ldNowIco'), nowText: $('#ldNowText'), nowSec: $('#ldNowSec'), nowBar: $('#ldNowBar'),
    table: $('#ldTable'), total: $('#ldTotal'), bid: $('#ldBid'), reveal: $('#ldReveal'), trail: $('#ldTrail'),
    mine: $('#ldMine'), faces: $('#ldFaces'), qty: $('#ldQty'), minus: $('#ldQtyMinus'), plus: $('#ldQtyPlus'),
    bidBtn: $('#ldBidBtn'), callBtn: $('#ldCallBtn'),
    fx: $('#ldFx'), sheet: $('#ldSheet'), sheetCard: $('#ldSheetCard'), end: $('#ldEnd'), conn: $('#ldConn')
  };

  var socket = io({ reconnection: true, reconnectionAttempts: Infinity, transports: ['websocket', 'polling'] });
  if (window.partyPlay && typeof window.partyPlay.startSession === 'function') window.partyPlay.startSession('liardice', socket);

  var S = BOOT.state && BOOT.state.mode === 'liardice' ? BOOT.state : null;
  var skew = 0;
  var busy = false;
  var lastFx = null;
  var pickFace = null;
  var pickQty = null;
  var soundOn = true;
  try { soundOn = localStorage.getItem('liardiceSound') !== 'off'; } catch (e) { /* ignore */ }
  var sheetKind = null;
  var revealHold = null; // ฉากเปิดถ้วยที่กำลังเล่น (ค้างไว้จนจบแม้ state ไปรอบใหม่แล้ว)
  var revealAnim = 0; // นับฉากที่กำลังเล่น
  var deferEnd = false;
  var endKey = null;
  var lossShown = true; // ฉากเปิดถ้วยถึงจังหวะเต๋ากระเด็นแล้วหรือยัง (state หักเต๋าไปก่อนแล้ว)

  // ---------- เครื่องมือ ----------
  function esc(v) {
    return String(v == null ? '' : v).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  }
  function nowServer() { return Date.now() + skew; }
  function haptic(p) { if (typeof window.gameHaptic === 'function') window.gameHaptic(p); }
  function players() { return (S && S.players) || []; }
  function seatOf(id) { return players().find(function(p) { return p.playerId === id; }) || null; }
  function me() { return seatOf(playerId); }
  function nameOf(p) { return p ? (p.playerId === playerId ? 'คุณ' : p.name) : ''; }
  function wait(ms) { return new Promise(function(r) { setTimeout(r, reduceMotion ? Math.min(ms, 60) : ms); }); }
  function A(node, frames, opts) {
    opts = opts || {};
    if (!node || reduceMotion) return Promise.resolve();
    try {
      var a = node.animate(frames, { duration: opts.duration || 400, delay: opts.delay || 0, easing: opts.easing || 'cubic-bezier(0.22, 1, 0.36, 1)', fill: opts.fill || 'none' });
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
    var t = $('#ldToast');
    if (!t) { t = document.createElement('div'); t.id = 'ldToast'; t.className = 'ld-toast'; t.setAttribute('role', 'status'); document.body.appendChild(t); }
    t.textContent = String(msg || '').slice(0, 56);
    t.classList.toggle('is-bad', !!bad);
    t.hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function() { t.hidden = true; }, 1900);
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
      tap: function() { tone(1180, 0.04, 'triangle', 0.06); },
      shake: function() { for (var i = 0; i < 7; i += 1) noise(0.035, 0.2, 2400 + i * 260, i * 0.07 + Math.random() * 0.03); },
      bid: function() { tone(660, 0.1, 'triangle', 0.1); tone(880, 0.14, 'triangle', 0.09, 0.06); },
      liar: function() { tone(220, 0.18, 'sawtooth', 0.09); tone(165, 0.26, 'sawtooth', 0.08, 0.12); },
      lift: function() { noise(0.12, 0.14, 900); },
      count: function() { tone(988, 0.05, 'triangle', 0.08); },
      truth: function() { [523, 659, 784].forEach(function(f, i) { tone(f, 0.2, 'triangle', 0.12, i * 0.08); }); },
      lose: function() { tone(330, 0.2, 'sawtooth', 0.06); tone(247, 0.3, 'sawtooth', 0.06, 0.16); },
      big: function() { [392, 523, 659, 784, 1047, 1319].forEach(function(f, i) { tone(f, 0.3, 'triangle', 0.13, i * 0.08); }); },
      bad: function() { tone(180, 0.16, 'square', 0.07); },
      tick: function() { tone(988, 0.05, 'triangle', 0.08); }
    };
  })();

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
    return '<span class="ld-tok ' + (extra || '') + '"' + (framed ? ' data-frame="' + esc(frame) + '"' : '') + ' style="--tk:' + esc(p.color || '#f5c86b') + (framed ? ';--pa-frame:' + esc(PA.getFrameStyle(frame)) : '') + '">' + tokFace(p) + '</span>';
  }
  function tokById(id, fallbackName) {
    return tok(seatOf(id) || { playerId: id, name: fallbackName || '', avatar: '👤', color: '#6c7a93' });
  }

  // ---------- หน้าเต๋า (แบบเดียวกับโต๊ะเต๋า: แบน + ลูกบาศก์ 3D) ----------
  var PIPS = { 1: [5], 2: [1, 9], 3: [1, 5, 9], 4: [1, 3, 7, 9], 5: [1, 3, 5, 7, 9], 6: [1, 3, 4, 6, 7, 9] };
  function pipsHtml(f) {
    var h = '';
    for (var k = 1; k <= 9; k += 1) if (PIPS[f] && PIPS[f].indexOf(k) >= 0) h += '<i style="grid-area:' + Math.ceil(k / 3) + '/' + (((k - 1) % 3) + 1) + '"></i>';
    return h;
  }
  function faceHtml(f, cls) { return '<span class="ld-face f' + f + (cls ? ' ' + cls : '') + '" aria-hidden="true">' + pipsHtml(f) + '</span>'; }
  var DIE_ROT = { 1: [0, 0], 2: [-90, 0], 3: [0, -90], 4: [0, 90], 5: [90, 0], 6: [0, 180] };
  function dieTransform(v, ex, ey, flat) {
    var r = DIE_ROT[v] || [0, 0];
    return (flat ? 'rotateX(-12deg) rotateY(12deg)' : 'rotateX(-16deg) rotateY(22deg)') + ' rotateX(' + (r[0] + (ex || 0)) + 'deg) rotateY(' + (r[1] + (ey || 0)) + 'deg)';
  }
  function die3d(v, cls, flat) {
    var faces = '';
    for (var f = 1; f <= 6; f += 1) faces += '<div class="ld-die-face f' + f + '">' + pipsHtml(f) + '</div>';
    return '<span class="ld-die-wrap' + (cls ? ' ' + cls : '') + '" data-v="' + v + '" aria-label="เต๋า ' + v + '"><span class="ld-die" style="transform:' + dieTransform(v, 0, 0, flat) + '">' + faces + '</span></span>';
  }
  function bidLabel(b) { return b ? b.quantity + ' × ' + b.face : ''; }
  function bidChip(b, extra) {
    return '<span class="ld-bchip' + (extra ? ' ' + extra : '') + '"><b>' + b.quantity + '</b><i>×</i>' + faceHtml(b.face) + '</span>';
  }
  function matches(d, face) { return d === face || d === 1; }

  // ---------- สถานะ ----------
  function phase() { return S ? S.phase : 'lobby'; }
  function acts() { return (S && S.availableActions) || {}; }
  function myTurn() { return !!(S && S.self && S.self.isTurn); }
  function bidding() { return phase() === 'bidding'; }
  function totalDice() { return (S && S.totalDice) || 0; }
  function minQtyFor(face) {
    var b = S && S.phase === 'bidding' ? S.bid : null;
    if (!b) return 1;
    return face > b.face ? b.quantity : b.quantity + 1;
  }
  function faceOk(face) { return minQtyFor(face) <= totalDice(); }
  function clampPick() {
    if (!S || !bidding()) return;
    var min = acts().minBid;
    if (pickFace === null || !faceOk(pickFace)) pickFace = min ? min.face : (S.bid ? S.bid.face : 2);
    var lo = minQtyFor(pickFace);
    if (pickQty === null || pickQty < lo) pickQty = lo;
    if (pickQty > totalDice()) pickQty = Math.max(lo, totalDice());
  }
  function pickLegal() {
    if (!S || !bidding() || pickFace === null || pickQty === null) return false;
    return pickQty >= minQtyFor(pickFace) && pickQty <= totalDice() && pickFace >= 2 && pickFace <= 6;
  }

  // ---------- render: แถบบน คู่แข่ง แถบสถานะ ----------
  function renderTop() {
    if (!S) return;
    el.roundTxt.textContent = 'รอบ ' + (S.round || '–');
    var n = (S.rounds || []).length;
    el.histN.hidden = !n;
    el.histN.textContent = String(n);
  }
  function timeFrac() {
    if (!S || !S.phaseEndsAt || !bidding()) return 1;
    var total = (S.rules && S.rules.turnMs) || 20000;
    var left = Math.max(0, S.phaseEndsAt - nowServer());
    return Math.max(0, Math.min(1, left / total));
  }
  function ring(p, inner) {
    var turn = bidding() && S.turn && p && S.turn.playerId === p.playerId;
    return '<span class="ld-ring' + (turn ? ' is-turn' : '') + '" data-ring="' + esc(p ? p.playerId : '') + '">' + inner + '</span>';
  }
  /** คู่แข่งเรียงตามที่นั่งถัดจากเรา (ตาเดินตามนี้) */
  function opponents() {
    var list = players();
    var i = list.findIndex(function(p) { return p.playerId === playerId; });
    if (i < 0) return list.slice();
    return list.slice(i + 1).concat(list.slice(0, i));
  }
  /** ระหว่างฉากเปิดถ้วย ยังโชว์เต๋าคนแพ้ครบจนถึงจังหวะเต๋ากระเด็น */
  function pendingLoss(id) { return !!revealHold && !lossShown && revealHold.loserId === id; }
  function shownCount(p) { return p.diceCount + (pendingLoss(p.playerId) ? 1 : 0); }
  function startDice() { return (S && S.rules && S.rules.startDice) || 5; }
  /** ถ้วย + จุดบอกจำนวนเต๋าที่เหลือ (จุดจาง = เสียไปแล้ว) */
  function cupHtml(n) {
    var dots = '';
    for (var k = 0; k < startDice(); k += 1) dots += '<i' + (k < n ? ' class="is-on"' : '') + '></i>';
    return '<span class="ld-cup" aria-label="เต๋า ' + n + ' ลูก"><span class="ld-cup-dome"></span><span class="ld-cup-dots">' + dots + '</span></span>';
  }
  function lastBidOf(id) {
    var list = (S && S.bids) || [];
    for (var i = list.length - 1; i >= 0; i -= 1) if (list[i].playerId === id) return list[i];
    return null;
  }
  function renderOpps() {
    var list = opponents();
    el.opps.style.setProperty('--n', String(Math.max(1, Math.min(3, list.length))));
    el.opps.classList.toggle('is-two-rows', list.length > 3);
    el.opps.innerHTML = list.map(function(p) {
      var turn = bidding() && S.turn && S.turn.playerId === p.playerId;
      var lb = bidding() || phase() === 'reveal' ? lastBidOf(p.playerId) : null;
      var out = p.out && !pendingLoss(p.playerId);
      var tag = p.left ? '<span class="ld-opp-tag" aria-label="ออกแล้ว">🚪</span>' : out ? '<span class="ld-opp-tag" aria-label="ตกรอบ">💀</span>' : p.isBot ? '<span class="ld-opp-tag" aria-label="บอท">🤖</span>' : '';
      return '<div class="ld-opp' + (turn ? ' is-turn' : '') + (out || p.left ? ' is-out' : '') + (S.bid && S.bid.by === p.playerId && bidding() ? ' is-bidder' : '') + '" data-id="' + esc(p.playerId) + '" style="--tk:' + esc(p.color || '#f5c86b') + '">' +
        ring(p, tok(p)) +
        '<span class="ld-opp-name">' + esc(p.name) + '</span>' +
        '<span class="ld-opp-row">' + (out || p.left ? '<span class="ld-opp-gone">' + (p.left ? '🚪' : '💀') + '</span>' : cupHtml(shownCount(p))) +
        (lb ? bidChip(lb, 'is-mini') : '') + '</span>' + tag + '</div>';
    }).join('');
  }
  function nowInfo() {
    if (!S || S.status === 'waiting' || phase() === 'lobby') return { ico: '⏳', text: 'รอเริ่มเกม' };
    if (phase() === 'finished') return { ico: '🏁', text: 'จบเกม' };
    if (phase() === 'reveal' || (revealHold && !(bidding() && myTurn()))) return { ico: '👀', text: 'เปิดถ้วย!' };
    var t = S.turn && seatOf(S.turn.playerId);
    if (!myTurn()) {
      if (!t) return { ico: '⏳', text: 'รอ' };
      return { icoHtml: tok(t), text: 'ตา ' + t.name };
    }
    if (!S.bid) return { ico: '👇', text: 'ตาคุณ · ทายว่าทั้งโต๊ะมีกี่ลูก', mine: true };
    return { ico: '🤔', text: 'ตาคุณ · เชื่อก็ทายเพิ่ม ไม่เชื่อกดโกหก!', mine: true };
  }
  function renderNow() {
    var n = nowInfo();
    if (n.icoHtml) el.nowIco.innerHTML = n.icoHtml; else el.nowIco.textContent = n.ico;
    el.nowText.textContent = n.text;
    el.now.className = 'ld-now' + (n.mine ? ' is-mine' : '');
    tickTimer();
  }
  function tickTimer() {
    var showSec = S && S.phaseEndsAt && (bidding() || phase() === 'reveal');
    if (!showSec) {
      el.nowSec.textContent = '';
      el.nowBar.style.transform = 'scaleX(0)';
      el.now.classList.remove('is-low');
    } else {
      var left = Math.max(0, S.phaseEndsAt - nowServer());
      var secs = Math.ceil(left / 1000);
      el.nowSec.textContent = bidding() ? String(secs) : '';
      var frac = bidding() ? timeFrac() : 0;
      el.nowBar.style.transform = 'scaleX(' + frac.toFixed(3) + ')';
      el.now.classList.toggle('is-low', bidding() && secs <= 6);
      if (bidding()) {
        document.querySelectorAll('.ld-ring.is-turn').forEach(function(r) { r.style.setProperty('--t', frac.toFixed(3)); r.classList.toggle('is-low', secs <= 6); });
      }
    }
    var back = document.getElementById('ldEndNote');
    if (back && S && S.phase === 'finished' && S.returnLobbyEndsAt) {
      var l = Math.max(0, Math.ceil((S.returnLobbyEndsAt - nowServer()) / 1000));
      back.dataset.left = String(l);
      back.textContent = (S.isHost ? '' : 'รอหัวห้องกดเล่นอีก · ') + 'กลับห้องรอใน ' + l + ' วิ';
    }
  }

  // ---------- render: โต๊ะ (ชิปทายใหญ่ · เปิดถ้วย · แถวชิปทาย) ----------
  function renderTable() {
    var shownTotal = totalDice() + (revealHold && !lossShown ? 1 : 0);
    el.total.innerHTML = S && S.status === 'playing' ? '🎲 <b>' + shownTotal + '</b>' : '';
    el.total.setAttribute('aria-label', 'เต๋าบนโต๊ะ ' + shownTotal + ' ลูก');
    var rv = revealHold || (S && S.phase === 'reveal' ? S.reveal : null);
    el.table.classList.toggle('is-reveal', !!rv);
    if (rv) {
      el.bid.hidden = true;
      if (el.reveal.dataset.round !== String(rv.round) || el.reveal.hidden) paintReveal(rv, !revealHold);
      el.reveal.hidden = false;
    } else {
      el.reveal.hidden = true;
      el.reveal.dataset.round = '';
      el.bid.hidden = false;
      var b = S && S.bid;
      if (b) {
        var by = seatOf(b.by);
        el.bid.innerHTML = '<div class="ld-bigbid" data-q="' + b.quantity + '" data-f="' + b.face + '">' +
          '<span class="ld-bigbid-by">' + tok(by) + '</span>' +
          '<b class="ld-bigbid-q">' + b.quantity + '</b><span class="ld-bigbid-x">×</span>' + die3d(b.face, 'is-big') +
          '<span class="ld-wild" aria-label="เต๋า 1 นับด้วย">+' + faceHtml(1) + '</span></div><div class="ld-wildnote"><span>' + esc(nameOf(by)) + ' ว่าทั้งโต๊ะมีอย่างน้อย ' + b.quantity + ' ลูก · นับ</span>' + faceHtml(1) + '<span>ด้วย</span></div>';
      } else if (S && S.status === 'playing') {
        el.bid.innerHTML = '<div class="ld-bigbid is-empty"><span class="ld-ghost-die">?</span><b class="ld-bigbid-hint">ทั้งโต๊ะ ' + shownTotal + ' ลูก<br>มีหน้าไหนกี่ลูก?</b></div><div class="ld-wildnote">' + faceHtml(1) + '<span>นับเป็นหน้าไหนก็ได้</span></div>';
      } else {
        el.bid.innerHTML = '';
      }
    }
    renderTrail();
  }
  function renderTrail() {
    var list = (S && (S.phase === 'bidding' || S.phase === 'reveal') && S.bids) || [];
    if (revealHold && revealHold.bids) list = revealHold.bids;
    if (!list.length) { el.trail.innerHTML = '<span class="ld-trail-empty" aria-hidden="true">' + faceHtml(2) + faceHtml(3) + faceHtml(4) + '</span>'; return; }
    el.trail.innerHTML = list.map(function(b, i) {
      return '<span class="ld-trail-i' + (i === list.length - 1 ? ' is-new' : '') + '" role="listitem" aria-label="' + esc((seatOf(b.playerId) || {}).name || '') + ' ' + bidLabel(b) + '">' +
        tokById(b.playerId) + bidChip(b) + '</span>';
    }).join('<span class="ld-trail-arrow" aria-hidden="true">›</span>');
    el.trail.scrollLeft = el.trail.scrollWidth;
  }
  /** แผงเปิดถ้วย: ทุกคน (เต๋าก่อนหัก) · ลูกที่นับ = หน้าที่ทาย หรือ 1 */
  function paintReveal(rv, settled) {
    var face = rv.bid.face;
    var rows = (rv.dice || []).map(function(d) {
      var p = seatOf(d.playerId) || { playerId: d.playerId, name: d.name || '', avatar: '👤', color: '#6c7a93' };
      var isLoser = d.playerId === rv.loserId;
      return '<div class="ld-rv-row' + (isLoser ? ' is-loser' : '') + (d.playerId === playerId ? ' is-self' : '') + '" data-id="' + esc(d.playerId) + '">' + tok(p) +
        '<span class="ld-rv-dice">' + d.dice.map(function(v, k) { return faceHtml(v, (matches(v, face) ? 'is-hit' : '') + ' k' + k); }).join('') + '</span>' +
        '<span class="ld-rv-cup" aria-hidden="true"></span></div>';
    }).join('');
    var truth = rv.outcome === 'truth';
    el.reveal.dataset.round = String(rv.round);
    el.reveal.innerHTML = '<div class="ld-rv-head">' + tokById(rv.bidderId) + bidChip(rv.bid, 'is-head') +
      '<span class="ld-rv-count" id="ldRvCount"><small>นับได้</small><b id="ldRvN">' + (settled ? rv.count : 0) + '</b></span>' +
      '<span class="ld-rv-verdict ' + (truth ? 'is-truth' : 'is-lie') + '" id="ldRvVerdict"' + (settled ? '' : ' hidden') + '>' + (truth ? 'จริง!' : 'โกหก!') + '</span></div>' +
      '<div class="ld-rv-rows' + ((rv.dice || []).length > 3 ? ' is-two' : '') + (settled ? ' is-open is-counted' : '') + '">' + rows + '</div>';
  }

  // ---------- render: เต๋าของฉัน + dock ----------
  function renderMine() {
    var m = me();
    if (!m || !S || S.status === 'waiting') { el.mine.innerHTML = '<span class="ld-mine-note">👀 ดูอยู่</span>'; return; }
    if (m.left) { el.mine.innerHTML = '<span class="ld-mine-note">🚪 ออกจากโต๊ะแล้ว</span>'; return; }
    var dice = (S.self && S.self.dice) || [];
    if (!dice.length && S.phase !== 'reveal') {
      el.mine.innerHTML = ring(m, tok(m)) + '<span class="ld-mine-note">💀 ตกรอบ · ดูต่อ</span>';
      return;
    }
    var face = S.phase === 'reveal' && S.reveal ? S.reveal.bid.face : (myTurn() && pickFace) || (S.bid ? S.bid.face : null);
    el.mine.innerHTML = ring(m, tok(m)) + '<span class="ld-mine-dice">' + dice.map(function(v, k) {
      return die3d(v, (face && matches(v, face) ? 'is-hit' : '') + ' k' + k, true);
    }).join('') + '</span><span class="ld-mine-n">' + cupHtml(shownCount(m)) + '</span>';
  }
  function renderDock() {
    var on = !!S && bidding() && myTurn() && !busy;
    var canBid = on && acts().canBid;
    var canCall = on && acts().canCall;
    if (S && bidding() && myTurn()) clampPick();
    var faces = '';
    for (var f = 2; f <= 6; f += 1) {
      var okf = !S || !bidding() || faceOk(f);
      faces += '<button type="button" class="ld-face-btn' + (pickFace === f ? ' is-on' : '') + '" role="radio" aria-checked="' + (pickFace === f) + '" data-face="' + f + '"' + (okf ? '' : ' disabled') + ' aria-label="หน้า ' + f + '">' + faceHtml(f) + '</button>';
    }
    el.faces.innerHTML = faces;
    el.faces.classList.toggle('is-off', !canBid);
    var q = pickQty === null ? (acts().minBid ? acts().minBid.quantity : 1) : pickQty;
    el.qty.innerHTML = '<b>' + (myTurn() ? q : '–') + '</b>';
    el.minus.disabled = !canBid || !pickFace || q <= minQtyFor(pickFace);
    el.plus.disabled = !canBid || q >= totalDice();
    if (!S || S.status !== 'playing') {
      setBid(phase() === 'finished' ? '🏁 จบเกม' : '⏳ รอ', true, true);
    } else if (phase() === 'reveal') {
      setBid('👀 เปิดถ้วย', true, true);
    } else if (!me() || (S.self && (S.self.out || S.self.left))) {
      setBid('👀 ดูอยู่', true, true);
    } else if (!myTurn()) {
      var t = S.turn && seatOf(S.turn.playerId);
      setBid((t ? tok(t) : '') + ' รอ', true, true);
    } else {
      setBid('<small>ทาย</small>' + (pickLegal() ? bidChip({ quantity: pickQty, face: pickFace }, 'is-btn') : ''), !canBid || !pickLegal(), false);
    }
    el.callBtn.disabled = !canCall;
    el.callBtn.classList.toggle('is-pulse', canCall && !!S.bid && S.bid.quantity > totalDice() / 2);
  }
  function setBid(html, disabled, waiting) {
    el.bidBtn.innerHTML = html;
    el.bidBtn.disabled = !!disabled;
    el.bidBtn.className = 'ld-btn ld-btn--primary' + (waiting ? ' is-wait' : ' is-pulse');
  }

  function renderStatic() {
    if (!S) { renderDock(); return; }
    el.board.dataset.phase = S.phase;
    el.board.dataset.myturn = myTurn() ? '1' : '0';
    renderTop();
    renderOpps();
    renderTable();
    renderMine();
    renderDock();
    renderNow();
    renderEnd();
    if (sheetKind === 'history') openSheet('history');
    paintDebug();
  }

  // ---------- ฉาก: ริบบิ้น ประกาย เต๋าบิน ----------
  function fxNode(cls, html, style) {
    var n = document.createElement('div');
    n.className = cls;
    if (html) n.innerHTML = html;
    if (style) n.setAttribute('style', style);
    el.fx.appendChild(n);
    return n;
  }
  function burst(at, count, spread) {
    if (reduceMotion) return;
    var colors = ['#f5c86b', '#fff3c4', '#ef5b4c', '#7fb4ff'];
    for (var k = 0; k < (count || 18); k += 1) {
      var s = fxNode('ld-spark', '', '--c:' + colors[k % colors.length]);
      var ang = Math.random() * Math.PI * 2;
      var dist = (spread || 90) * (0.4 + Math.random() * 0.8);
      A(s, [
        { transform: 'translate(' + at.x + 'px,' + at.y + 'px) rotate(0deg)', opacity: 1 },
        { transform: 'translate(' + (at.x + Math.cos(ang) * dist) + 'px,' + (at.y + Math.sin(ang) * dist + 30) + 'px) rotate(' + (360 + Math.random() * 360) + 'deg) scale(0.4)', opacity: 0 }
      ], { duration: 700 + Math.random() * 400, easing: 'cubic-bezier(0.2, 0.7, 0.3, 1)' }).then(function() { s.remove(); });
    }
  }
  var ribbonChain = Promise.resolve();
  var ribbonsPending = 0;
  function queueRibbon(html, opts) {
    ribbonsPending += 1;
    ribbonChain = ribbonChain.then(function() { return ribbon(html, opts); }).catch(function() {}).then(function() { ribbonsPending -= 1; });
    return ribbonChain;
  }
  async function ribbon(html, opts) {
    opts = opts || {};
    var at = centerOf(el.table);
    var rays = opts.rays && !reduceMotion ? fxNode('ld-rays', '', 'top:' + at.y + 'px') : null;
    var rib = fxNode('ld-ribbon' + (opts.bad ? ' is-bad' : '') + (opts.small ? ' is-small' : ''), html, 'top:' + at.y + 'px');
    if (rays) A(rays, [{ opacity: 0, transform: 'rotate(0deg) scale(0.6)' }, { opacity: 1, transform: 'rotate(40deg) scale(1)' }], { duration: 1300, easing: 'linear', fill: 'forwards' });
    await A(rib, [{ transform: 'translate(-50%, -50%) scaleX(0.1) rotate(-4deg)', opacity: 0 }, { transform: 'translate(-50%, -50%) scaleX(1.06) rotate(-4deg)', opacity: 1, offset: 0.7 }, { transform: 'translate(-50%, -50%) scaleX(1) rotate(-4deg)', opacity: 1 }], { duration: 300, easing: 'cubic-bezier(0.34,1.56,0.64,1)', fill: 'forwards' });
    await wait(opts.hold || 900);
    await A(rib, [{ opacity: 1 }, { opacity: 0, transform: 'translate(-50%, -60%) rotate(-4deg)' }], { duration: 200, fill: 'forwards' });
    if (rays) await A(rays, [{ opacity: 1 }, { opacity: 0 }], { duration: 200, fill: 'forwards' });
    rib.remove();
    if (rays) rays.remove();
  }
  function who(id) { var p = seatOf(id); return p ? tok(p) + '<b class="ld-rib-name">' + esc(nameOf(p)) + '</b>' : ''; }
  function seatNode(id) {
    if (id === playerId) return el.mine.querySelector('.ld-mine-dice') || el.mine;
    return el.opps.querySelector('.ld-opp[data-id="' + id + '"]') || el.table;
  }
  function pop(at, html, cls) {
    var n = fxNode('ld-pop ' + (cls || ''), html);
    n.style.transform = 'translate(' + (at.x - 30) + 'px,' + (at.y - 10) + 'px)';
    return A(n, [
      { transform: 'translate(' + (at.x - 30) + 'px,' + (at.y - 4) + 'px) scale(0.6)', opacity: 0 },
      { transform: 'translate(' + (at.x - 30) + 'px,' + (at.y - 26) + 'px) scale(1.1)', opacity: 1, offset: 0.25 },
      { transform: 'translate(' + (at.x - 30) + 'px,' + (at.y - 44) + 'px) scale(1)', opacity: 0 }
    ], { duration: 1500 }).then(function() { n.remove(); });
  }
  /** เต๋าลูกหนึ่งกระเด็นออกจากคนแพ้ */
  function dieFlyOff(id) {
    var from = centerOf(seatNode(id));
    if (reduceMotion) return Promise.resolve();
    var n = fxNode('ld-fly', faceHtml(1 + Math.floor(Math.random() * 6)));
    var dx = (from.x > window.innerWidth / 2 ? 1 : -1) * (80 + Math.random() * 40);
    return A(n, [
      { transform: 'translate(' + (from.x - 14) + 'px,' + (from.y - 14) + 'px) rotate(0deg) scale(1)', opacity: 1 },
      { transform: 'translate(' + (from.x - 14 + dx * 0.5) + 'px,' + (from.y - 90) + 'px) rotate(200deg) scale(1.2)', opacity: 1, offset: 0.45 },
      { transform: 'translate(' + (from.x - 14 + dx) + 'px,' + (from.y + 60) + 'px) rotate(420deg) scale(0.5)', opacity: 0 }
    ], { duration: 900, easing: 'cubic-bezier(0.3, 0.6, 0.4, 1)' }).then(function() { n.remove(); });
  }
  function shakeMine() {
    var dice = el.mine.querySelectorAll('.ld-die');
    dice.forEach(function(d, k) {
      var v = Number(d.parentNode.dataset.v) || 1;
      A(d, [
        { transform: dieTransform(v, 300 + k * 60, 240, true) },
        { transform: dieTransform(v, 40, 30, true), offset: 0.7 },
        { transform: dieTransform(v, 0, 0, true) }
      ], { duration: 700, delay: k * 50, easing: 'cubic-bezier(0.3, 0.7, 0.3, 1)' });
    });
    document.querySelectorAll('.ld-cup-dome').forEach(function(c) { A(c, [{ transform: 'rotate(-8deg)' }, { transform: 'rotate(7deg)' }, { transform: 'rotate(-4deg)' }, { transform: 'none' }], { duration: 520 }); });
  }
  /** ฉากเปิดถ้วย: ป้ายโกหก! → ยกถ้วย → เรืองลูกที่นับ + นับขึ้น → จริง!/โกหก! → เต๋ากระเด็นจากคนแพ้ (→ ตกรอบ) */
  async function playReveal(rv) {
    revealAnim += 1;
    revealHold = rv;
    lossShown = false;
    el.reveal.dataset.round = '';
    renderStatic();
    try {
      sfx.liar();
      haptic([20, 40, 20]);
      await queueRibbon('<b>โกหก!</b><span>' + who(rv.callerId) + '</span>', { bad: true, small: true, hold: 520 });
      var rows = el.reveal.querySelector('.ld-rv-rows');
      if (!rows) return;
      sfx.lift();
      rows.classList.add('is-open');
      await wait(420);
      var hits = Array.prototype.slice.call(el.reveal.querySelectorAll('.ld-face.is-hit'));
      var nEl = document.getElementById('ldRvN');
      var step = Math.max(60, Math.min(150, 1100 / Math.max(1, hits.length)));
      for (var i = 0; i < hits.length; i += 1) {
        hits[i].classList.add('is-lit');
        if (nEl) { nEl.textContent = String(i + 1); A(nEl, [{ transform: 'scale(1.35)' }, { transform: 'scale(1)' }], { duration: 180 }); }
        sfx.count();
        await wait(step);
      }
      if (nEl) nEl.textContent = String(rv.count);
      rows.classList.add('is-counted');
      var v = document.getElementById('ldRvVerdict');
      if (v) v.hidden = false;
      var truth = rv.outcome === 'truth';
      if (truth) sfx.truth(); else sfx.lose();
      var winnerOfRound = truth ? rv.bidderId : rv.callerId;
      var loser = seatOf(rv.loserId);
      queueRibbon((truth ? '<b>จริง!</b>' : '<b>โกหก!</b>') + '<span>' + faceHtml(rv.bid.face) + ' ' + rv.count + (truth ? ' ≥ ' : ' < ') + rv.bid.quantity + '</span><em>' + who(rv.loserId) + ' เสียเต๋า −1</em>', { bad: !truth, rays: truth, hold: 950 });
      if (winnerOfRound === playerId) burst(centerOf(el.table), 18, 90);
      await wait(reduceMotion ? 0 : 900);
      haptic(rv.loserId === playerId ? [30, 60, 30] : 10);
      dieFlyOff(rv.loserId);
      lossShown = true;
      renderOpps();
      renderMine();
      renderTable();
      var row = el.reveal.querySelector('.ld-rv-row[data-id="' + rv.loserId + '"]');
      if (row) {
        var faces = row.querySelectorAll('.ld-face');
        if (faces.length) faces[faces.length - 1].classList.add('is-gone');
      }
      pop(centerOf(seatNode(rv.loserId)), 'เสียเต๋า −1', 'is-down');
      await ribbonChain;
      if (rv.loserOut && loser) {
        sfx.lose();
        await queueRibbon('<b>ตกรอบ</b><span>💀 ' + who(rv.loserId) + '</span>', { bad: true, small: true, hold: 700 });
      }
    } finally {
      revealAnim -= 1;
      lossShown = true;
      if (!revealAnim) {
        revealHold = null;
        renderStatic();
        if (deferEnd) { deferEnd = false; showFinish(); }
      }
    }
  }
  function showFinish() {
    deferEnd = false;
    if (!S || S.phase !== 'finished') return;
    var w = S.winner && !S.abandoned ? S.winner : null;
    if (w) {
      if (w.playerId === playerId) { sfx.big(); burst(centerOf(el.table), 34, 140); } else sfx.truth();
      queueRibbon('<b>ชนะ!</b><span>🏆 ' + who(w.playerId) + '</span>', { rays: true, hold: 1100 }).then(function() { renderEnd(true); });
    } else {
      renderEnd(true);
    }
  }

  /** เล่นฉากของ fx ใหม่ (seq > lastFx) หลัง render แล้ว */
  function playFx(prev) {
    var list = (S.fx || []).filter(function(f) { return lastFx !== null && f.seq > lastFx; });
    if (S.fx && S.fx.length) lastFx = Math.max(lastFx || 0, S.fx[S.fx.length - 1].seq);
    else if (lastFx === null) lastFx = 0;
    var finishing = false;
    list.forEach(function(f) {
      switch (f.kind) {
        case 'roll':
          sfx.shake();
          shakeMine();
          break;
        case 'bid': {
          sfx.bid();
          var big = el.bid.querySelector('.ld-bigbid');
          if (big) A(big, [{ transform: 'scale(0.6)', opacity: 0.2 }, { transform: 'scale(1.08)', opacity: 1, offset: 0.7 }, { transform: 'scale(1)' }], { duration: 380, easing: 'cubic-bezier(0.34,1.56,0.64,1)' });
          var src = seatNode(f.playerId);
          if (src && src !== el.table) A(src, [{ transform: 'translateY(0)' }, { transform: 'translateY(-4px)' }, { transform: 'none' }], { duration: 300 });
          break;
        }
        case 'call': {
          // reveal อยู่ใน state ตอนนี้ (หรือ state ข้ามไปแล้ว = ใช้รอบล่าสุดจากประวัติ)
          var rv = S.reveal || (S.rounds || []).slice(-1)[0] || null;
          if (rv && (!rv.round || !prev || !prev.reveal || prev.reveal.round !== rv.round)) {
            var copy = { round: rv.round, bid: rv.bid, bidderId: rv.bidderId, callerId: rv.callerId, count: rv.count, outcome: rv.outcome, loserId: rv.loserId, loserOut: rv.loserOut, dice: rv.dice, bids: (rv.bids || (prev && prev.bids) || []).map(function(b) { return { playerId: b.playerId, quantity: b.quantity, face: b.face }; }) };
            playReveal(copy);
          }
          break;
        }
        case 'finished':
          finishing = true;
          break;
        default:
      }
    });
    if (finishing) {
      if (revealAnim) deferEnd = true;
      else showFinish();
    }
  }

  // ---------- จบเกม: โพเดียม ----------
  function podiumHtml() {
    var rows = (S.standings || []).map(function(r) { return Object.assign({}, r, { seat: seatOf(r.playerId) || { playerId: r.playerId, name: r.name, avatar: '👤', color: '#6c7a93' } }); });
    var meRow = rows.find(function(r) { return r.playerId === playerId; });
    var top = rows[0];
    var won = top && top.playerId === playerId && !S.abandoned;
    var host = S.isHost === undefined ? BOOT.isHost : S.isHost;
    var dice = function(r) { return r.dice > 0 ? '<span class="ld-pod-dice">🎲 ' + r.dice + '</span>' : '<span class="ld-pod-dice is-out">💀</span>'; };
    var pod = function(r, cls) {
      if (!r) return '<div class="ld-pod is-empty ' + cls + '"><div class="ld-pod-block"></div></div>';
      return '<div class="ld-pod ' + cls + '">' + (cls === 'r1' ? '<span class="ld-pod-crown" aria-hidden="true">👑</span>' : '') + tok(r.seat) +
        '<span class="ld-pod-name">' + esc(r.playerId === playerId ? 'คุณ' : r.name) + '</span>' + dice(r) +
        '<div class="ld-pod-block">' + r.rank + '</div></div>';
    };
    var rest = rows.slice(3).map(function(r) {
      return '<div class="ld-rank' + (r.playerId === playerId ? ' is-self' : '') + '"><b>' + r.rank + '</b>' + tok(r.seat) +
        '<span class="ld-rank-name">' + esc(r.playerId === playerId ? 'คุณ' : r.name) + '</span>' + dice(r) + '</div>';
    }).join('');
    var title = S.abandoned ? '🚪 ' + esc(S.finishReason || 'มีคนออก') : (won ? 'คุณชนะ!' : (top ? esc(top.name) + ' ชนะ!' : 'จบเกม'));
    var nr = (S.rounds || []).length;
    return '<div class="ld-end-inner">' +
      '<div class="ld-end-kicker">🎲 เต๋าโกหก · ' + nr + ' รอบ</div>' +
      '<h2 class="ld-end-title">' + title + '</h2>' +
      (meRow && !won ? '<div class="ld-next">อันดับ ' + meRow.rank + '/' + rows.length + '</div>' : '') +
      '<div class="ld-podium">' + pod(rows[1], 'r2') + pod(rows[0], 'r1') + pod(rows[2], 'r3') + '</div>' +
      (rest ? '<div class="ld-end-list">' + rest + '</div>' : '') +
      '<div class="ld-end-btns">' + (host ? '<button type="button" class="ld-btn ld-btn--primary" id="ldAgainBtn" data-eg="again">🎲 เล่นอีก</button>' : '') +
      '<button type="button" class="ld-btn" id="ldBackBtn" data-eg="back">' + (host ? '🏠 พาทุกคนกลับห้อง' : '🏠 กลับห้อง') + '</button></div>' +
      (nr ? '<button type="button" class="ld-btn ld-btn--ghost" id="ldEndHistBtn">🕘 ประวัติ ' + nr + ' รอบ</button>' : '') +
      '<div class="ld-end-note">' + (S.hasBots ? '<span class="ld-end-bots">🤖 มีบอท ไม่นับสถิติ</span>' : '') + '<span id="ldEndNote">' + (host ? '' : 'รอหัวห้องกดเล่นอีก') + '</span></div>' +
      '</div>';
  }
  function hideEnd() { if (!el.end.hidden) el.end.hidden = true; endKey = null; }
  function renderEnd(force) {
    if (!S || S.phase !== 'finished') { hideEnd(); return; }
    if (!force && (revealAnim || deferEnd || ribbonsPending) && el.end.hidden) return; // ให้ฉากเปิดถ้วย/ชนะเล่นจบก่อน
    var key = 'finished:' + (S.standings || []).map(function(r) { return r.playerId; }).join(',');
    if (endKey === key && !el.end.hidden) return;
    var first = el.end.hidden;
    endKey = key;
    el.end.innerHTML = podiumHtml();
    el.end.hidden = false;
    el.end.scrollTop = 0;
    if (sheetKind !== 'history') closeSheet();
    tickTimer();
    if (first) {
      var top = S.standings && S.standings[0];
      if (top && top.playerId === playerId && !S.abandoned) confetti(40);
    }
  }
  function confetti(n) {
    if (reduceMotion) return;
    var colors = ['#f5c86b', '#ef5b4c', '#7fb4ff', '#ffffff', '#b98cff'];
    for (var k = 0; k < n; k += 1) {
      var c = document.createElement('div');
      c.className = 'ld-confetti';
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

  // ---------- แผ่นล่าง: กติกา / ประวัติรอบ ----------
  function sheetHead(title) { return '<div class="ld-sheet-head"><h3 id="ldSheetTitle">' + title + '</h3><button type="button" class="ld-sheet-x" data-close="1" aria-label="ปิด">✕</button></div>'; }
  function ptRow(art, x, no) { return '<div class="ld-pt-row"><span class="ld-pt-art">' + art + '</span><span class="ld-pt-x' + (no ? ' is-no' : '') + '">' + x + '</span></div>'; }
  function helpHtml() {
    return sheetHead('🎲 เต๋าโกหก') +
      '<div class="ld-steps"><span><i>🎲</i>เต๋า 5 ลูกใต้ถ้วย</span><span><i>🗣️</i>ทายทั้งโต๊ะ</span><span><i>🤥</i>โกหก!</span><span><i>🏆</i>เหลือคนสุดท้าย</span></div>' +
      '<div class="ld-pt-sep">เต๋า 1 นับเป็นทุกหน้า</div><div class="ld-pt">' +
      ptRow(faceHtml(1) + '<b>=</b>' + faceHtml(2) + faceHtml(3) + faceHtml(4) + faceHtml(5) + faceHtml(6), 'นับได้ทุกหน้า') +
      '</div><div class="ld-pt-sep">ทายต่อจาก ' + bidChip({ quantity: 3, face: 4 }) + '</div><div class="ld-pt">' +
      ptRow(bidChip({ quantity: 4, face: 2 }) + '<small>จำนวนมากขึ้น</small>', '✓') +
      ptRow(bidChip({ quantity: 3, face: 5 }) + '<small>เท่าเดิม หน้าสูงขึ้น</small>', '✓') +
      ptRow(bidChip({ quantity: 3, face: 3 }) + '<small>หน้าต่ำลง</small>', '✕', true) +
      '</div><div class="ld-pt-sep">โกหก! = เปิดถ้วยทุกใบ</div><div class="ld-pt">' +
      ptRow('<b>นับได้ ≥ ที่ทาย</b><small>คนทายรอด</small>', 'คนจับ −1') +
      ptRow('<b>นับได้ &lt; ที่ทาย</b><small>จับได้!</small>', 'คนทาย −1', true) +
      '</div><div class="ld-sheet-note"><span>⏱ ตาละ ' + Math.round(((S && S.rules && S.rules.turnMs) || 20000) / 1000) + ' วิ · คนเสียเต๋าเริ่มรอบใหม่</span></div>';
  }
  function roundCardHtml(r) {
    var truth = r.outcome === 'truth';
    var lines = (r.dice || []).map(function(d) {
      return '<div class="ld-hr-dice' + (d.playerId === r.loserId ? ' is-loser' : '') + '">' + tokById(d.playerId, d.name) +
        '<span class="ld-hr-faces">' + d.dice.map(function(v) { return faceHtml(v, matches(v, r.bid.face) ? 'is-hit is-lit' : ''); }).join('') + '</span></div>';
    }).join('');
    return '<div class="ld-hr" data-round="' + r.round + '">' +
      '<div class="ld-hr-head"><span class="ld-hr-no">' + r.round + '</span>' + tokById(r.bidderId, r.bidderName) + bidChip(r.bid) +
      '<span class="ld-hr-call">' + tokById(r.callerId, r.callerName) + '<b>🤥</b></span>' +
      '<span class="ld-hr-count"><small>นับ</small><b>' + r.count + '</b></span>' +
      '<span class="ld-tag ' + (truth ? 'is-gold' : 'is-down') + '">' + (truth ? 'จริง' : 'โกหก') + '</span></div>' +
      '<div class="ld-hr-body">' + lines + '</div>' +
      '<div class="ld-hr-foot">' + tokById(r.loserId, r.loserName) + '<span class="ld-tag is-down">−1 🎲</span>' + (r.loserOut ? '<span class="ld-tag is-down">💀 ตกรอบ</span>' : '') + '</div></div>';
  }
  function historyHtml() {
    var list = ((S && S.rounds) || []).slice().reverse();
    return sheetHead('🕘 ประวัติ · ' + list.length + ' รอบ') +
      (list.length ? '<div class="ld-hist">' + list.map(roundCardHtml).join('') + '</div>' : '<div class="ld-hist-empty">👀 ยังไม่มีใครเปิดถ้วย</div>');
  }
  function openSheet(kind) {
    var html = kind === 'help' ? helpHtml() : kind === 'history' ? historyHtml() : null;
    if (!html) { closeSheet(); return; }
    var keepScroll = sheetKind === kind ? el.sheetCard.scrollTop : 0;
    sheetKind = kind;
    el.sheetCard.innerHTML = html;
    el.sheetCard.dataset.kind = kind;
    el.sheet.hidden = false;
    el.sheetCard.scrollTop = keepScroll;
  }
  function closeSheet() { sheetKind = null; el.sheet.hidden = true; }
  el.sheet.addEventListener('click', function(e) { if (e.target.closest('[data-close]')) closeSheet(); });
  document.addEventListener('keydown', function(e) { if (e.key === 'Escape' && sheetKind) closeSheet(); });
  $('#ldHelpBtn').addEventListener('click', function() { openSheet('help'); });
  $('#ldHistBtn').addEventListener('click', function() { openSheet('history'); });

  // ---------- คำสั่ง ----------
  function send(event, payload, done) {
    if (busy) return;
    busy = true;
    renderDock();
    // ack หาย (เน็ตหลุด) ต้องไม่ล็อกปุ่มทั้งเกม: ปลดเองหลัง 8 วิ / ตอน state ใหม่ / ตอนหลุด
    clearTimeout(send.t);
    send.t = setTimeout(releaseBusy, 8000);
    socket.emit(event, Object.assign({ roomId: roomId, step: S ? S.step : null }, payload || {}), function(res) {
      clearTimeout(send.t);
      busy = false;
      if (!res || !res.success) {
        toast((res && res.error) || 'ทำรายการไม่สำเร็จ', true);
        sfx.bad();
        socket.emit('liardice_requestState', { roomId: roomId });
      }
      renderDock();
      if (done) done(res || {});
    });
  }
  function releaseBusy() { clearTimeout(send.t); if (!busy) return; busy = false; renderDock(); }
  socket.on('disconnect', releaseBusy);
  el.faces.addEventListener('click', function(e) {
    var b = e.target.closest('[data-face]');
    if (!b || b.disabled || !S || !bidding()) return;
    var f = Number(b.dataset.face);
    if (pickFace !== f) {
      pickFace = f;
      // เปลี่ยนหน้า = จำนวนกลับไปต่ำสุดที่ถูกกติกาของหน้านั้น
      pickQty = minQtyFor(f);
    }
    sfx.tap();
    haptic(5);
    renderDock();
    renderMine();
  });
  el.minus.addEventListener('click', function() {
    if (!pickFace) return;
    pickQty = Math.max(minQtyFor(pickFace), (pickQty || 1) - 1);
    sfx.tap();
    renderDock();
  });
  el.plus.addEventListener('click', function() {
    if (!pickFace) clampPick();
    pickQty = Math.min(totalDice(), (pickQty || 1) + 1);
    sfx.tap();
    renderDock();
  });
  el.bidBtn.addEventListener('click', function() {
    if (!acts().canBid || !pickLegal()) return;
    haptic(10);
    send('liardice_bid', { quantity: pickQty, face: pickFace });
  });
  el.callBtn.addEventListener('click', function() {
    if (!acts().canCall) return;
    haptic([12, 30, 12]);
    send('liardice_call', {});
  });

  // ---------- รับ state ----------
  function onState(next) {
    if (!next || next.mode !== 'liardice') return; // ห้องรอส่ง null (เพิ่มบอท) — ไม่สนใจ
    skew = (next.serverNow || Date.now()) - Date.now();
    var prev = S;
    S = next;
    if (busy && (!prev || prev.step !== S.step)) { clearTimeout(send.t); busy = false; }
    var wasMine = prev && prev.self && prev.self.isTurn;
    if (myTurn() && (!wasMine || (prev && prev.round !== S.round))) {
      // ตาเราเริ่ม: ตั้งตัวเลือกที่ทายต่ำสุดที่ถูกกติกา (หน้าเดิมถ้ายังใช้ได้)
      if (pickFace !== null && faceOk(pickFace)) pickQty = minQtyFor(pickFace);
      else { pickFace = null; pickQty = null; }
      clampPick();
      sfx.tick();
      haptic([8, 40, 8]);
    }
    if (!bidding()) { pickQty = null; }
    if (prev && prev.round !== S.round) pickFace = null;
    deferEnd = deferEnd || (!!prev && lastFx !== null && (S.fx || []).some(function(f) { return f.seq > lastFx && f.kind === 'finished'; }));
    renderStatic();
    if (prev) { playFx(prev); }
    else lastFx = S.fx && S.fx.length ? S.fx[S.fx.length - 1].seq : 0;
    if (!prev || !deferEnd) renderEnd();
  }
  setInterval(tickTimer, 250);
  window.addEventListener('resize', function() { el.trail.scrollLeft = el.trail.scrollWidth; });

  // ---------- ปุ่มบน ----------
  function paintSound() { var b = $('#ldSoundBtn'); b.setAttribute('aria-pressed', soundOn ? 'true' : 'false'); }
  $('#ldSoundBtn').addEventListener('click', function() {
    soundOn = !soundOn;
    try { localStorage.setItem('liardiceSound', soundOn ? 'on' : 'off'); } catch (e) { /* ignore */ }
    paintSound();
    if (soundOn) sfx.bid();
  });
  paintSound();

  var allowNavigation = false;
  function exitConsequences() {
    if (!S || S.phase === 'finished' || S.status === 'waiting') return ['เกมจบแล้ว — กลับไปหน้ารวมห้อง'];
    var m = me();
    if (!m || m.left) return ['คุณออกจากโต๊ะแล้ว — ออกได้เลย'];
    var active = players().filter(function(p) { return !p.left; });
    var lines = [];
    if (active.length <= 2) lines.push('โต๊ะ 2 คน: เกมจบทันที ไม่นับสถิติ');
    else lines.push('เต๋าของคุณออกจากโต๊ะ — คนอื่นเล่นต่อ');
    lines.push('นับเป็นแพ้');
    if (S.isHost) lines.push('คุณเป็นหัวห้อง — หัวห้องจะย้ายไปคนอื่น');
    return lines;
  }
  var exit = window.roomExit.create({
    socket: socket, roomId: roomId, playerId: playerId,
    consequences: exitConsequences,
    onLeave: function() { allowNavigation = true; },
    theme: { background: '#1d2433', color: '#fff', confirmButtonColor: '#b3262e' }
  });
  // เล่นอีก/กลับห้อง ชุดเดียวกับทุกโหมด (public/js/endGame.js) — ปุ่ม data-eg
  var eg = window.EndGame.create({
    socket: socket, roomId: roomId, playerId: playerId,
    isLeaving: exit.isLeaving,
    onNavigate: function() { allowNavigation = true; },
    onError: function(msg) { toast(msg, true); }
  });
  $('#ldExitBtn').addEventListener('click', exit.confirm);
  var touched = false;
  document.addEventListener('pointerdown', function() { touched = true; }, { once: true, capture: true });
  window.addEventListener('beforeunload', function(e) { var m = me(); if (touched && !allowNavigation && S && S.phase !== 'finished' && m && !m.left) e.preventDefault(); });

  el.end.addEventListener('click', function(e) {
    var b = e.target.closest('button');
    if (!b) return;
    if (b.id === 'ldEndHistBtn') { openSheet('history'); return; }
  });

  // ---------- socket ----------
  socket.on('connect', function() {
    if (exit.isLeaving()) return;
    el.conn.hidden = true;
    socket.emit('initPlayer', playerId);
    socket.emit('setRoom', { roomId: roomId, playerId: playerId });
    socket.emit('liardice_requestState', { roomId: roomId });
  });
  socket.on('disconnect', function() { el.conn.hidden = false; });
  socket.on('liardice_state', onState);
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
    panel: $('#ldDebug'), head: $('#ldDebugHead'), toggle: $('#ldDebugToggle'), close: $('#ldDebugClose'),
    targets: $('#ldDbgTargets'), targetName: $('#ldDbgTargetName'), headTarget: $('#ldDbgHeadTarget'),
    status: $('#ldDbgStatus'), reveal: $('#ldDbgReveal'), set: $('#ldDbgSet')
  };
  var dbgTarget = null;
  var dbgDice = null; // { target, dice[] } ที่กำลังแก้
  var lastReveal = null;
  function dbgActiveTarget() {
    var list = players().filter(function(p) { return !p.left; });
    var cur = list.find(function(p) { return p.playerId === dbgTarget; }) || list.find(function(p) { return p.playerId === playerId; }) || list[0] || null;
    dbgTarget = cur ? cur.playerId : null;
    return cur;
  }
  function revealDiceOf(id) {
    var r = lastReveal && lastReveal.players ? lastReveal.players.find(function(p) { return p.playerId === id; }) : null;
    return r ? r.dice.slice() : null;
  }
  function paintDbgReveal() {
    var r = lastReveal;
    if (!r || !r.players) { dbg.reveal.innerHTML = ''; return; }
    var turnId = r.turn && r.turn.playerId;
    var face = r.bid ? r.bid.face : null;
    var count = 0;
    r.players.forEach(function(p) { p.dice.forEach(function(v) { if (face && matches(v, face)) count += 1; }); });
    dbg.reveal.innerHTML = r.players.filter(function(p) { return !p.left; }).map(function(p) {
      var seat = seatOf(p.playerId) || { playerId: p.playerId, name: p.name, avatar: '👤', color: '#6c7a93' };
      return '<div class="ld-dbg-who' + (p.playerId === turnId ? ' is-turn' : '') + '">' + tok(seat) + '<span class="ld-dbg-dice">' +
        (p.dice.length ? p.dice.map(function(v) { return faceHtml(v, face && matches(v, face) ? 'is-hit is-lit' : ''); }).join('') : '💀') + '</span></div>';
    }).join('') + (r.bid ? '<div class="ld-dbg-sum">' + bidChip(r.bid) + '<span>นับจริง <b>' + count + '</b></span></div>' : '');
  }
  function paintDbgSet() {
    var t = dbgActiveTarget();
    if (!t) { dbg.set.innerHTML = ''; return; }
    var real = revealDiceOf(t.playerId);
    if (!dbgDice || dbgDice.target !== t.playerId || (real && dbgDice.dice.length !== real.length)) dbgDice = real ? { target: t.playerId, dice: real } : null;
    if (!dbgDice) { dbg.set.innerHTML = ''; return; }
    dbg.set.innerHTML = dbgDice.dice.map(function(v, k) {
      return '<button type="button" class="ld-dbg-die" data-die="' + k + '" aria-label="ลูก ' + (k + 1) + ' หน้า ' + v + '">' + faceHtml(v) + '</button>';
    }).join('');
  }
  function paintDebug() {
    if (!dbg.panel || dbg.panel.hidden) return;
    if (!S || S.phase === 'finished') { dbg.panel.hidden = true; return; }
    var t = dbgActiveTarget();
    dbg.targetName.textContent = t ? nameOf(t) : '—';
    dbg.headTarget.innerHTML = t ? '🎯 ' + tok(t) + '<span>' + esc(nameOf(t)) + '</span>' : '';
    dbg.targets.innerHTML = players().filter(function(p) { return !p.left; }).map(function(p) {
      var on = t && p.playerId === t.playerId;
      return '<button type="button" class="ld-dbg-tgt' + (on ? ' is-on' : '') + '" role="radio" aria-checked="' + on + '" data-tgt="' + esc(p.playerId) + '" style="--tk:' + esc(p.color || '#f5c86b') + '" aria-label="' + esc(p.name) + '">' + tok(p) + '<b>' + p.diceCount + '</b></button>';
    }).join('');
    paintDbgSet();
    // ขอดูเต๋าใหม่เฉพาะตอนเต๋าบนโต๊ะเปลี่ยน (รอบใหม่ / เสีย-ได้เต๋า) ไม่ใช่ทุก state
    var rk = S.round + ':' + players().map(function(p) { return p.diceCount; }).join(',');
    if (rk !== paintDebug.rk) {
      paintDebug.rk = rk;
      clearTimeout(paintDebug.t);
      paintDebug.t = setTimeout(requestReveal, 120);
    }
  }
  function dbgStatus(text, bad) {
    dbg.status.textContent = String(text || '').slice(0, 58);
    dbg.status.classList.toggle('is-bad', !!bad);
    dbg.status.classList.add('is-on');
    clearTimeout(dbgStatus.t);
    dbgStatus.t = setTimeout(function() { dbg.status.classList.remove('is-on'); }, 3500);
  }
  function requestReveal() { if (dbg.panel && !dbg.panel.hidden) socket.emit('liardice_admin_reveal'); }
  socket.on('liardice_admin_reveal', function(r) { if (!dbg.panel) return; lastReveal = r || null; paintDbgReveal(); paintDbgSet(); });
  socket.on('liardice_admin_reveal_denied', function() { lastReveal = null; if (dbg.panel) paintDbgReveal(); });
  socket.on('liardice_admin_reveal_empty', function() { lastReveal = null; if (dbg.panel) paintDbgReveal(); });
  function dbgSend(action, extra) {
    socket.emit('liardice_debug_' + action, Object.assign({ roomId: roomId }, extra || {}), function(res) {
      if (res && res.success) { dbgStatus('✓ ' + (res.note || 'เรียบร้อย')); dbgDice = null; requestReveal(); }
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
      case 'setDice':
        if (!dbgDice) { dbgStatus('✗ ยังไม่เห็นเต๋าของเป้าหมาย', true); return; }
        dbgSend('setDice', { target: target, dice: dbgDice.dice.slice() });
        break;
      case 'takeDie': dbgSend('takeDie', { target: target }); break;
      case 'giveDie': dbgSend('giveDie', { target: target }); break;
      case 'botTurn': dbgSend('botTurn', {}); break;
      case 'skipTimer': dbgSend('skipTimer', {}); break;
      case 'endRound': dbgConfirm('จบรอบนี้ (ไม่มีใครเสียเต๋า)?', function() { dbgSend('endRound', {}); }); break;
      default:
    }
  }
  function setDebugMin(min) {
    dbg.panel.classList.toggle('is-min', min);
    dbg.toggle.textContent = min ? '+' : '–';
    dbg.toggle.setAttribute('aria-label', min ? 'ขยาย' : 'ย่อ');
  }
  if (dbg.panel) {
    var pdrag = null;
    dbg.head.addEventListener('pointerdown', function(ev) {
      if (ev.target.closest('button')) return;
      var rect = dbg.panel.getBoundingClientRect();
      pdrag = { x: ev.clientX, y: ev.clientY, left: rect.left, top: rect.top, moved: false };
      dbg.head.setPointerCapture(ev.pointerId);
    });
    dbg.head.addEventListener('pointermove', function(ev) {
      if (!pdrag) return;
      var dx = ev.clientX - pdrag.x;
      var dy = ev.clientY - pdrag.y;
      if (!pdrag.moved && dx * dx + dy * dy < 36) return;
      pdrag.moved = true;
      dbg.panel.style.left = Math.max(0, Math.min(window.innerWidth - dbg.panel.offsetWidth, pdrag.left + dx)) + 'px';
      dbg.panel.style.top = Math.max(0, Math.min(window.innerHeight - 48, pdrag.top + dy)) + 'px';
      dbg.panel.style.right = 'auto';
    });
    dbg.head.addEventListener('pointerup', function() {
      if (pdrag && !pdrag.moved && dbg.panel.classList.contains('is-min')) setDebugMin(false);
      pdrag = null;
    });
    dbg.toggle.addEventListener('click', function(ev) { ev.preventDefault(); ev.stopPropagation(); setDebugMin(!dbg.panel.classList.contains('is-min')); });
    dbg.close.addEventListener('click', function(ev) { ev.preventDefault(); ev.stopPropagation(); dbg.panel.hidden = true; });
    dbg.panel.addEventListener('click', function(ev) {
      var d = ev.target.closest('[data-die]');
      if (d && dbgDice) { var k = Number(d.dataset.die); dbgDice.dice[k] = (dbgDice.dice[k] % 6) + 1; paintDbgSet(); return; }
      var tgt = ev.target.closest('[data-tgt]');
      if (tgt) { dbgTarget = tgt.dataset.tgt; dbgDice = null; paintDebug(); return; }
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
    if (!dbg.panel) return true;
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
  if (S) {
    if (myTurn()) clampPick();
    renderStatic();
    lastFx = S.fx && S.fx.length ? S.fx[S.fx.length - 1].seq : 0;
  } else renderDock();
  // เทส/ถ่ายภาพ: อ่าน state และส่งคำสั่งผ่าน socket ของหน้านี้ (เซิร์ฟเวอร์ตรวจสิทธิ์เหมือนเดิม · ไม่มีข้อมูลลับเพิ่ม)
  window.__liardice = {
    state: function() { return S; },
    pick: function() { return { face: pickFace, quantity: pickQty }; },
    busy: function() { return busy || ribbonsPending > 0 || revealAnim > 0; },
    revealing: function() { return revealAnim > 0; },
    reveal: function() { return lastReveal; },
    openDebug: function() { return openDebug('/m'); },
    emit: function(ev, payload) { return new Promise(function(resolve) { socket.emit(ev, Object.assign({ roomId: roomId }, payload || {}), function(res) { resolve(res || {}); }); }); }
  };
})();

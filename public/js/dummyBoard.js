/* ดัมมี่ (กระดานฝั่ง client)
 * สื่อด้วยภาพ: ไพ่ในมือเป็นพัด กองเกิดย่อเป็นกลุ่มไพ่จิ๋ว กองทิ้งแผ่เห็นทุกใบ กองจั่วเป็นหลังไพ่ + จำนวน
 * ข้อความบนกระดานสั้น (ไม่เกิน 60 ตัวอักษร) · state จากเซิร์ฟเวอร์ทาง 'dummy_state' (มือคนอื่น/กองจั่วไม่เคยมา)
 * ทุกคำสั่งแนบ step ของ state ล่าสุด (คำสั่งจากหน้าจอเก่า/กดเบิ้ล เซิร์ฟเวอร์ปฏิเสธ)
 * ตรวจตอง/เรียงฝั่งนี้แค่ไว้ไฮไลต์ — เซิร์ฟเวอร์ตัดสินจริง
 * แบบอย่างภาพ/โมชัน/แผง /m: เกมเศรษฐี + โต๊ะเต๋า (public/js/diceTableBoard.js) */
(function() {
  'use strict';
  var BOOT = window.__DUMMY__ || {};
  var roomId = BOOT.roomId;
  var playerId = BOOT.playerId;
  var reduceMotion = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  var root = document.documentElement;
  root.classList.add('dm-active');
  if (window.SetthiArt && window.SetthiArt.KANOK) root.style.setProperty('--st-kanok', window.SetthiArt.KANOK);

  var $ = function(sel) { return document.querySelector(sel); };
  var el = {
    board: $('#dummy-board'), round: $('#dmRound'), roundTxt: $('#dmRoundTxt'), opps: $('#dmOpps'),
    now: $('#dmNow'), nowIco: $('#dmNowIco'), nowText: $('#dmNowText'), nowSec: $('#dmNowSec'), nowBar: $('#dmNowBar'),
    table: $('#dmTable'), melds: $('#dmMelds'), myLane: $('#dmMyLane'), stock: $('#dmStock'), stockN: $('#dmStockN'), discard: $('#dmDiscard'),
    hand: $('#dmHand'), me: $('#dmMe'), sort: $('#dmSortBtn'), sortIco: $('#dmSortIco'), alt: $('#dmAltBtn'), main: $('#dmMainBtn'),
    fx: $('#dmFx'), sheet: $('#dmSheet'), sheetCard: $('#dmSheetCard'), end: $('#dmEnd'), conn: $('#dmConn')
  };
  var BACK = '/assets/games/poker/back.svg';

  var socket = io({ reconnection: true, reconnectionAttempts: Infinity, transports: ['websocket', 'polling'] });
  if (window.partyPlay && typeof window.partyPlay.startSession === 'function') window.partyPlay.startSession('dummy', socket);

  var S = BOOT.state && BOOT.state.mode === 'dummy' ? BOOT.state : null;
  var skew = 0;
  var sel = []; // ไพ่ที่เลือกในมือ (id)
  var pick = null; // index กองทิ้งที่เลือกจะเก็บ (ตาเรา ช่วงจั่ว)
  var busy = false;
  var lastFx = null;
  var sortMode = 'suit';
  try { if (localStorage.getItem('dummySort') === 'rank') sortMode = 'rank'; } catch (e) { /* ignore */ }
  var soundOn = true;
  try { soundOn = localStorage.getItem('dummySound') !== 'off'; } catch (e) { /* ignore */ }
  var turnTotal = { key: '', ms: 30000 };
  var sheetKind = null;
  var sheetArg = null;
  var endView = null; // 'hand' | 'podium'
  var endKey = null;
  var liveFinish = false; // เห็นจบเกมสด (จากตาเล่น) = โชว์สรุปมือสุดท้ายก่อนโพเดียม
  var deferEnd = false; // มีป้ายจบมือกำลังเล่น — ยังไม่ขึ้นหน้าสรุป

  // ---------- เครื่องมือ ----------
  function esc(v) {
    return String(v == null ? '' : v).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  }
  function fmt(n) { return Math.round(Number(n) || 0).toLocaleString('en-US'); }
  function signed(n) { n = Math.round(Number(n) || 0); return n > 0 ? '+' + fmt(n) : n < 0 ? '−' + fmt(-n) : '0'; }
  function tone3(n) { return n > 0 ? 'is-up' : n < 0 ? 'is-down' : 'is-even'; }
  function nowServer() { return Date.now() + skew; }
  function haptic(p) { if (typeof window.gameHaptic === 'function') window.gameHaptic(p); }
  function players() { return (S && S.players) || []; }
  function seatOf(id) { return players().find(function(p) { return p.playerId === id; }) || null; }
  function me() { return seatOf(playerId); }
  function nameOf(p) { return p ? (p.playerId === playerId ? 'คุณ' : p.name) : ''; }
  function colorOf(id) { var p = seatOf(id); return p ? p.color || '#f5c86b' : 'transparent'; }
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
    var t = $('#dmToast');
    if (!t) { t = document.createElement('div'); t.id = 'dmToast'; t.className = 'dm-toast'; t.setAttribute('role', 'status'); document.body.appendChild(t); }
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
      flick: function() { noise(0.05, 0.16, 3200); },
      tap: function() { tone(1180, 0.04, 'triangle', 0.06); },
      deal: function() { for (var i = 0; i < 6; i += 1) noise(0.04, 0.13, 2800 + i * 120, i * 0.07); },
      meld: function() { [659, 784, 988].forEach(function(f, i) { tone(f, 0.18, 'triangle', 0.12, i * 0.07); }); },
      layoff: function() { tone(880, 0.12, 'triangle', 0.12); tone(1175, 0.16, 'triangle', 0.1, 0.07); },
      big: function() { [392, 523, 659, 784, 1047, 1319].forEach(function(f, i) { tone(f, 0.3, 'triangle', 0.13, i * 0.08); }); },
      fanfare: function() { [523, 659, 784, 1047].forEach(function(f, i) { tone(f, 0.22, 'triangle', 0.14, i * 0.09); }); },
      bad: function() { tone(180, 0.16, 'square', 0.07); },
      sad: function() { tone(330, 0.2, 'sawtooth', 0.06); tone(247, 0.3, 'sawtooth', 0.06, 0.16); },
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
    return '<span class="dm-tok ' + (extra || '') + '"' + (framed ? ' data-frame="' + esc(frame) + '"' : '') + ' style="--tk:' + esc(p.color || '#f5c86b') + (framed ? ';--pa-frame:' + esc(PA.getFrameStyle(frame)) : '') + '">' + tokFace(p) + '</span>';
  }

  // ---------- ไพ่ (ตรวจฝั่ง client ไว้ไฮไลต์เท่านั้น) ----------
  var RN = { A: 1, 2: 2, 3: 3, 4: 4, 5: 5, 6: 6, 7: 7, 8: 8, 9: 9, 10: 10, J: 11, Q: 12, K: 13 };
  var RANKS = ['A', '2', '3', '4', '5', '6', '7', '8', '9', '10', 'J', 'Q', 'K'];
  var SUITS = ['S', 'H', 'C', 'D']; // ดำ แดง ดำ แดง (สลับสีให้มองง่าย)
  var GLYPH = { S: '♠︎', H: '♥︎', D: '♦︎', C: '♣︎' };
  function pc(id) {
    var m = typeof id === 'string' ? /^(A|[2-9]|10|J|Q|K)([SHDC])$/.exec(id) : null;
    return m ? { id: id, rank: m[1], suit: m[2], n: RN[m[1]] } : null;
  }
  function meldKind(ids) {
    if (!ids || ids.length < 3) return null;
    var cs = ids.map(pc);
    if (cs.some(function(c) { return !c; })) return null;
    if (new Set(ids).size !== ids.length) return null;
    if (cs.length <= 4 && cs.every(function(c) { return c.rank === cs[0].rank; })) return 'set';
    if (cs.every(function(c) { return c.suit === cs[0].suit; })) {
      var ns = cs.map(function(c) { return c.n; }).sort(function(a, b) { return a - b; });
      if (ns.every(function(n, i) { return i === 0 || n === ns[i - 1] + 1; })) return 'run';
    }
    return null;
  }
  function meldIds(m) { return m.cards.map(function(c) { return c.id; }); }
  function canLayOffOn(m, id) {
    var ids = meldIds(m);
    if (ids.indexOf(id) >= 0) return false;
    return meldKind(ids.concat(id)) === m.kind;
  }
  function pts(id) {
    var c = pc(id);
    if (!c) return 0;
    if (id === '2C' || id === 'QS') return 50;
    if (c.rank === 'A') return 15;
    return c.n <= 9 ? 5 : 10;
  }
  function sumPts(ids) { return ids.reduce(function(a, id) { return a + pts(id); }, 0); }
  /** ตอง/เรียงที่ใหญ่สุดในกองที่มีใบ id (ใช้เลือกให้อัตโนมัติหลังเก็บกองทิ้ง) */
  function biggestMeldWith(pool, id) {
    var c = pc(id);
    if (!c) return [];
    var have = {};
    pool.forEach(function(x) { have[x] = true; });
    var set = pool.filter(function(x) { var p = pc(x); return p && p.rank === c.rank; }).slice(0, 4);
    var lo = c.n; var hi = c.n;
    while (lo > 1 && have[RANKS[lo - 2] + c.suit]) lo -= 1;
    while (hi < 13 && have[RANKS[hi] + c.suit]) hi += 1;
    var run = [];
    for (var n = lo; n <= hi; n += 1) run.push(RANKS[n - 1] + c.suit);
    var opts = [set, run].filter(function(o) { return o.length >= 3; });
    if (!opts.length) return [];
    return opts.sort(function(a, b) { return sumPts(b) - sumPts(a) || b.length - a.length; })[0];
  }
  function trimMeld(cards, maxLen, keep) {
    if (cards.length <= maxLen) return cards.slice();
    if (maxLen < 3) return [];
    if (meldKind(cards) === 'set') {
      var rest = cards.filter(function(c) { return c !== keep; });
      var out = (keep ? [keep] : []).concat(rest).slice(0, maxLen);
      return meldKind(out) ? out : [];
    }
    var sorted = cards.slice().sort(function(a, b) { return pc(a).n - pc(b).n; });
    var best = [];
    for (var s = 0; s + maxLen <= sorted.length; s += 1) {
      var win = sorted.slice(s, s + maxLen);
      if (keep && win.indexOf(keep) < 0) continue;
      if (!best.length || sumPts(win) > sumPts(best)) best = win;
    }
    return best;
  }
  function sortCards(list) {
    return list.slice().sort(function(x, y) {
      var a = pc(x.id); var b = pc(y.id);
      if (sortMode === 'rank') return (a.n - b.n) || (SUITS.indexOf(a.suit) - SUITS.indexOf(b.suit));
      return (SUITS.indexOf(a.suit) - SUITS.indexOf(b.suit)) || (a.n - b.n);
    });
  }
  function headId() { return S && S.headCard ? S.headCard.id : null; }
  function badges(c) {
    return (c.speto ? '<span class="dm-b50">50</span>' : '') + (c.id === headId() ? '<span class="dm-bcrown" aria-hidden="true">👑</span>' : '');
  }
  /** ไพ่จิ๋ว: แต้ม + ดอก (กองเกิด กองทิ้ง สรุปมือ) · by = แถบสีคนลง */
  function mini(c, by) {
    if (!c) return '';
    var red = c.suit === 'H' || c.suit === 'D';
    var cls = 'dm-mini' + (red ? ' is-red' : '') + (c.speto ? ' is-speto' : '') + (c.id === headId() ? ' is-head' : '');
    return '<span class="' + cls + '" data-card="' + esc(c.id) + '" aria-label="' + esc(c.rank + ' ' + c.suit) + '"><b>' + esc(c.rank) + '</b><i>' + GLYPH[c.suit] + '</i>' +
      (by ? '<span class="dm-by" style="--by:' + esc(colorOf(by)) + '"></span>' : '') + badges(c) + '</span>';
  }
  function miniId(id, by) { var c = pc(id); return c ? mini({ id: id, rank: c.rank, suit: c.suit, speto: id === '2C' || id === 'QS' }, by) : ''; }
  function cardInner(c) {
    var court = c.rank === 'J' || c.rank === 'Q' || c.rank === 'K';
    return '<span class="dm-ci"><b>' + esc(c.rank) + '</b><i>' + GLYPH[c.suit] + '</i></span>' +
      (court ? '<span class="dm-court">' + esc(c.rank) + '<i>' + GLYPH[c.suit] + '</i></span>' : '<span class="dm-cp">' + GLYPH[c.suit] + '</span>') + badges(c);
  }

  // ---------- สถานะ ----------
  function phase() { return S ? S.phase : 'lobby'; }
  function acts() { return (S && S.availableActions) || {}; }
  function myTurn() { return !!(S && S.self && S.self.isTurn); }
  function myHand() { return (S && S.self && S.self.hand) || []; }
  function myHandIds() { return myHand().map(function(c) { return c.id; }); }
  function inPlay() { return phase() === 'draw' || phase() === 'play'; }
  function mustCard() { return acts().mustCard || null; }
  function selValidMeld() {
    var a = acts();
    if (!a.canMeld || sel.length < 3) return false;
    if (myHand().length - sel.length < 1) return false;
    if (a.mustCard && sel.indexOf(a.mustCard) < 0) return false;
    return !!meldKind(sel);
  }
  /** กองที่ฝากใบ id ได้ (ตาเรา ช่วงเล่น เกิดแล้ว เหลือไพ่ไว้ทิ้ง ใบที่เก็บต้องใช้ก่อน) */
  function layoffTargets(id) {
    var a = acts();
    if (!id || !a.canLayOff) return [];
    if (a.mustCard && a.mustCard !== id) return [];
    return ((S && S.melds) || []).filter(function(m) { return canLayOffOn(m, id); }).map(function(m) { return m.id; });
  }
  function canDiscardSel() { return acts().canDiscard && sel.length === 1; }
  function pickCount() { return pick === null || !S ? 0 : S.discard.length - pick; }

  // ---------- render: แถบบน คู่แข่ง แถบสถานะ ----------
  function renderTop() {
    if (!S) return;
    var h = Math.max(1, S.hand || 1);
    el.roundTxt.textContent = 'มือ ' + h + '/' + (S.totalHands || 3);
    el.round.classList.toggle('is-last', h >= (S.totalHands || 3) && S.phase !== 'finished');
  }
  function timeFrac() {
    if (!S || !S.phaseEndsAt || !inPlay()) return 1;
    var left = Math.max(0, S.phaseEndsAt - nowServer());
    var key = S.hand + ':' + (S.turn ? S.turn.playerId : '') + ':' + S.phaseEndsAt;
    if (turnTotal.key !== key) turnTotal = { key: key, ms: Math.max(30000, left) };
    return Math.max(0, Math.min(1, left / turnTotal.ms));
  }
  function ring(p, inner) {
    var turn = inPlay() && S.turn && p && S.turn.playerId === p.playerId;
    return '<span class="dm-ring' + (turn ? ' is-turn' : '') + '" data-ring="' + esc(p ? p.playerId : '') + '">' + inner + '</span>';
  }
  /** คู่แข่งเรียงตามที่นั่งถัดจากเรา (ตาเดินตามนี้) */
  function opponents() {
    var list = players();
    var i = list.findIndex(function(p) { return p.playerId === playerId; });
    if (i < 0) return list.slice();
    return list.slice(i + 1).concat(list.slice(0, i));
  }
  function backsHtml(n) {
    var k = Math.min(3, n);
    var imgs = '';
    for (var j = 0; j < k; j += 1) imgs += '<img src="' + BACK + '" alt="" draggable="false">';
    return '<span class="dm-backs' + (n <= 2 ? ' is-low' : '') + '" aria-label="ไพ่ ' + n + ' ใบ">' + imgs + '<b>' + n + '</b></span>';
  }
  function renderOpps() {
    var list = opponents();
    el.opps.style.setProperty('--n', String(Math.max(1, list.length)));
    el.opps.innerHTML = list.map(function(p) {
      var turn = inPlay() && S.turn && S.turn.playerId === p.playerId;
      return '<div class="dm-opp' + (turn ? ' is-turn' : '') + (p.left ? ' is-out' : '') + '" data-id="' + esc(p.playerId) + '" style="--tk:' + esc(p.color || '#f5c86b') + '">' +
        ring(p, tok(p)) +
        '<span class="dm-opp-name">' + esc(p.name) + '</span>' +
        '<span class="dm-opp-row"><b class="dm-opp-score ' + tone3(p.total) + '">' + signed(p.total) + '</b>' + (inPlay() ? backsHtml(p.handCount) : '') + '</span>' +
        (p.isBot ? '<span class="dm-opp-bot" aria-label="บอท">🤖</span>' : '') + (p.left ? '<span class="dm-opp-bot" aria-label="ออกแล้ว">🚪</span>' : '') + '</div>';
    }).join('');
  }
  function nowInfo() {
    if (!S || S.status === 'waiting' || phase() === 'lobby') return { ico: '⏳', text: 'รอเริ่มเกม' };
    if (phase() === 'finished') return { ico: '🏁', text: 'จบเกม' };
    if (phase() === 'handEnd') return { ico: '🃏', text: 'จบมือ ' + S.hand + '/' + S.totalHands };
    var t = S.turn && seatOf(S.turn.playerId);
    if (!myTurn()) {
      if (!t) return { ico: '⏳', text: 'รอ' };
      return { icoHtml: tok(t), text: 'ตา ' + t.name + (S.phase === 'draw' ? ' · จั่ว' : ' · เล่น') };
    }
    var a = acts();
    if (S.phase === 'draw') {
      if (pick !== null) return { ico: '🫴', text: 'เก็บ ' + pickCount() + ' ใบ แล้วเกิดทันที', mine: true };
      return { ico: '👇', text: (a.takeableIndexes || []).length ? 'ตาคุณ · จั่ว หรือ เก็บกองทิ้ง' : 'ตาคุณ · จั่วไพ่', mine: true };
    }
    if (a.mustCard) return { ico: '🫴', text: 'เกิดใบที่เก็บมาก่อน', mine: true };
    if (selValidMeld()) return { ico: '✨', text: 'กด เกิด!', mine: true };
    if (sel.length === 1 && layoffTargets(sel[0]).length) return { ico: '📥', text: 'แตะกองที่เรือง = ฝาก · หรือทิ้ง', mine: true };
    if (sel.length === 1) return { ico: '🗑️', text: myHand().length === 1 ? 'ทิ้งใบสุดท้าย = น็อก!' : 'ทิ้งใบนี้ = จบตา', mine: true };
    if (sel.length >= 2) return { ico: '✋', text: 'ยังไม่เป็นตอง/เรียง', mine: true };
    return { ico: '✋', text: 'เกิด · ฝาก · แล้วทิ้ง 1 ใบ', mine: true };
  }
  function renderNow() {
    var n = nowInfo();
    if (n.icoHtml) el.nowIco.innerHTML = n.icoHtml; else el.nowIco.textContent = n.ico;
    el.nowText.textContent = n.text;
    el.now.className = 'dm-now' + (n.mine ? ' is-mine' : '');
    tickTimer();
  }
  function tickTimer() {
    var showSec = S && S.phaseEndsAt && (inPlay() || phase() === 'handEnd');
    if (!showSec) {
      el.nowSec.textContent = '';
      el.nowBar.style.transform = 'scaleX(0)';
      el.now.classList.remove('is-low');
    } else {
      var left = Math.max(0, S.phaseEndsAt - nowServer());
      var secs = Math.ceil(left / 1000);
      el.nowSec.textContent = String(secs);
      var frac = inPlay() ? timeFrac() : 0;
      el.nowBar.style.transform = 'scaleX(' + frac.toFixed(3) + ')';
      el.now.classList.toggle('is-low', inPlay() && secs <= 8);
      if (inPlay()) {
        document.querySelectorAll('.dm-ring.is-turn').forEach(function(r) { r.style.setProperty('--t', frac.toFixed(3)); r.classList.toggle('is-low', secs <= 8); });
      }
    }
    var note = document.getElementById('dmNextSec');
    if (note && S && S.phaseEndsAt) note.textContent = String(Math.max(0, Math.ceil((S.phaseEndsAt - nowServer()) / 1000)));
    var back = document.getElementById('dmEndNote');
    if (back && S && S.phase === 'finished' && S.returnLobbyEndsAt) {
      var l = Math.max(0, Math.ceil((S.returnLobbyEndsAt - nowServer()) / 1000));
      back.dataset.left = String(l);
      back.textContent = (S.isHost ? '' : 'รอหัวห้องกดเล่นอีก · ') + 'กลับห้องรอใน ' + l + ' วิ';
    }
  }

  // ---------- render: โต๊ะ (กองเกิด กองจั่ว กองทิ้ง) ----------
  function laneHtml(p, list, targets) {
    var turn = inPlay() && S.turn && S.turn.playerId === p.playerId;
    var inner = list.length ? list.map(function(m) {
      return '<button type="button" class="dm-meld' + (targets[m.id] ? ' is-target' : '') + '" data-meld="' + esc(m.id) + '" aria-label="' + (m.kind === 'set' ? 'ตอง' : 'เรียง') + ' ' + m.cards.length + ' ใบ">' +
        m.cards.map(function(c) { return mini(c, c.by !== m.owner ? c.by : null); }).join('') + '</button>';
    }).join('') : '<span class="dm-lane-empty" aria-label="ยังไม่เกิด"><i></i><i></i><i></i></span>';
    return '<div class="dm-lane' + (turn ? ' is-turn' : '') + (p.playerId === playerId ? ' is-self' : '') + '" data-lane="' + esc(p.playerId) + '" style="--tk:' + esc(p.color || '#f5c86b') + '">' +
      '<span class="dm-lane-who">' + tok(p) + '</span><div class="dm-lane-melds">' + inner + '</div></div>';
  }
  /** กองเกิด: คู่แข่งอยู่บน (ใกล้ที่นั่งเขา) ของเราอยู่ล่าง (ใกล้มือเรา) */
  function renderMelds() {
    var melds = (S && S.melds) || [];
    var targets = {};
    if (myTurn() && S.phase === 'play' && sel.length === 1) layoffTargets(sel[0]).forEach(function(id) { targets[id] = true; });
    var byOwner = {};
    melds.forEach(function(m) { (byOwner[m.owner] = byOwner[m.owner] || []).push(m); });
    el.melds.innerHTML = opponents().map(function(p) { return laneHtml(p, byOwner[p.playerId] || [], targets); }).join('');
    var m = me();
    el.myLane.innerHTML = m ? laneHtml(m, byOwner[m.playerId] || [], targets) : '';
  }
  /** ขนาดไพ่จิ๋วบนโต๊ะตามที่ว่าง (จอสูงได้ไพ่ใหญ่ขึ้น · จอเตี้ยย่อแต่ยังกดได้) */
  function sizeTable() {
    var H = el.table.clientHeight;
    if (!H) return;
    var lanes = Math.max(1, players().length);
    var laneH = (H - 12 - 96 - lanes * 4) / lanes;
    var lw = Math.max(24, Math.min(38, Math.floor((laneH - 12) / 1.4)));
    el.table.style.setProperty('--lw', lw + 'px');
    var pilesH = H - 12 - lanes * (Math.max(44, lw * 1.4 + 10) + 4);
    var dw = Math.max(34, Math.min(50, Math.floor((pilesH - 26) / 1.4)));
    el.table.style.setProperty('--dw', dw + 'px');
    return dw;
  }
  function renderPiles() {
    var a = acts();
    var showCount = inPlay(); // จบมือแล้วไม่โชว์จำนวนกองจั่ว (กันรู้ว่าจบมือแบบไหน)
    el.stockN.textContent = showCount && S ? String(S.stockCount) : '';
    el.stock.classList.toggle('is-go', !!a.canDraw && pick === null);
    el.stock.classList.toggle('is-low', showCount && S && S.stockCount <= 5);
    el.stock.disabled = !a.canDraw;
    el.stock.setAttribute('aria-label', showCount && S ? 'กองจั่ว ' + S.stockCount + ' ใบ' : 'กองจั่ว');
    var list = (S && S.discard) || [];
    var takeable = {};
    (a.takeableIndexes || []).forEach(function(i) { takeable[i] = true; });
    if (!list.length) { el.discard.innerHTML = '<span class="dm-discard-empty">🗑️</span>'; return; }
    var dw = sizeTable() || 34;
    var avail = Math.max(60, el.discard.clientWidth - 16);
    var n = list.length;
    var step = n > 1 ? Math.max(dw * 0.44, Math.min(dw * 0.86, (avail - dw) / (n - 1))) : 0;
    el.discard.style.setProperty('--ov', (step - dw).toFixed(1) + 'px');
    el.discard.innerHTML = list.map(function(c, i) {
      var picked = pick !== null && i >= pick;
      var cls = 'dm-dcard' + (takeable[i] ? ' is-take' : '') + (picked ? ' is-pick' : '') + (pick === i ? ' is-pickroot' : '') + (i === n - 1 ? ' is-top' : '');
      return '<button type="button" class="' + cls + '" data-i="' + i + '"' + (pick === i ? ' data-n="' + (n - i) + '"' : '') + ' style="--by:' + esc(c.by ? colorOf(c.by) : 'transparent') + '" aria-label="กองทิ้งใบที่ ' + (i + 1) + '">' + mini(c, c.by) + '</button>';
    }).join('');
    // ใบบนสุดอยู่ขวา — เลื่อนให้เห็นเสมอ
    el.discard.scrollLeft = el.discard.scrollWidth;
  }

  // ---------- render: มือ (พัด · แถวละไม่เกินที่กดได้ ≥ 44px) ----------
  var handNodes = {};
  var handGeom = { step: 0, rows: 1 };
  function layoutHand(n) {
    var W = el.hand.clientWidth || 340;
    var cw = Math.max(50, Math.min(62, Math.floor(W / 6.3)));
    var ch = Math.round(cw * 1.4);
    var minStep = 44;
    var perRow = Math.max(2, Math.floor((W - cw) / minStep) + 1);
    var rows = Math.min(3, Math.max(1, Math.ceil(n / perRow)));
    var rowGap = Math.round(ch * 0.64);
    el.hand.style.setProperty('--hh', (14 + (rows - 1) * rowGap + ch + 4) + 'px');
    var per = Math.ceil(n / rows);
    var pos = [];
    var minSeen = Infinity;
    for (var r = 0; r < rows; r += 1) {
      var k = Math.min(per, n - r * per);
      var step = k > 1 ? Math.min(cw + 6, (W - cw) / (k - 1)) : 0;
      if (k > 1) minSeen = Math.min(minSeen, step);
      var total = cw + step * (k - 1);
      var x0 = (W - total) / 2;
      for (var j = 0; j < k; j += 1) pos.push({ x: x0 + j * step, y: 14 + r * rowGap, z: r * 40 + j + 1 });
    }
    handGeom = { step: minSeen === Infinity ? cw : minSeen, rows: rows, cw: cw, rowGap: rowGap };
    return { pos: pos, cw: cw };
  }
  function renderHand() {
    var cards = sortCards(myHand());
    var ids = cards.map(function(c) { return c.id; });
    var L = layoutHand(cards.length);
    var must = mustCard();
    var a = acts();
    Object.keys(handNodes).forEach(function(id) { if (ids.indexOf(id) < 0) { handNodes[id].remove(); delete handNodes[id]; } });
    cards.forEach(function(c, i) {
      var node = handNodes[c.id];
      if (!node) {
        node = document.createElement('button');
        node.type = 'button';
        node.dataset.card = c.id;
        node.innerHTML = cardInner(c);
        handNodes[c.id] = node;
        el.hand.appendChild(node);
      }
      var red = c.suit === 'H' || c.suit === 'D';
      node.className = 'dm-card' + (red ? ' is-red' : '') + (c.speto ? ' is-speto' : '') + (c.id === headId() ? ' is-head' : '') +
        (sel.indexOf(c.id) >= 0 ? ' is-sel' : '') + (must === c.id ? ' is-must' : '');
      node.style.setProperty('--cw', L.cw + 'px');
      node.style.left = L.pos[i].x.toFixed(1) + 'px';
      node.style.top = L.pos[i].y + 'px';
      node.style.zIndex = String(L.pos[i].z);
      node.setAttribute('aria-pressed', sel.indexOf(c.id) >= 0 ? 'true' : 'false');
      node.setAttribute('aria-label', c.label + (c.speto ? ' สเปโต' : '') + (c.id === headId() ? ' หัว' : ''));
    });
    var valid = selValidMeld();
    el.hand.classList.toggle('is-valid', valid);
    el.hand.classList.toggle('is-bad', !valid && sel.length >= 3);
    el.hand.classList.toggle('is-off', !(myTurn() && S.phase === 'play'));
    el.hand.dataset.count = String(cards.length);
    void a;
  }

  // ---------- render: dock ----------
  function renderMe() {
    var m = me();
    if (!m) { el.me.innerHTML = '<span class="dm-me-score"><b>👀</b><small>ดูอยู่</small></span>'; return; }
    el.me.innerHTML = ring(m, tok(m)) + '<span class="dm-me-score"><b class="' + tone3(m.total) + '">' + signed(m.total) + '</b>' +
      (inPlay() ? (m.melded ? '<small class="is-on">✨ เกิดแล้ว</small>' : '<small>ยังไม่เกิด ×2</small>') : '<small>แต้มรวม</small>') + '</span>';
  }
  function setMain(html, opts) {
    opts = opts || {};
    el.main.innerHTML = html;
    el.main.disabled = !!opts.disabled;
    el.main.dataset.act = opts.act || '';
    el.main.className = 'dm-btn dm-btn--primary' + (opts.wait ? ' is-wait' : '') + (opts.pulse ? ' is-pulse' : '') + (opts.red ? ' is-red' : '');
  }
  function setAlt(html, act) {
    if (!html) { el.alt.hidden = true; el.alt.dataset.act = ''; return; }
    el.alt.hidden = false;
    el.alt.innerHTML = html;
    el.alt.dataset.act = act;
    el.alt.disabled = busy;
  }
  function renderDock() {
    renderMe();
    el.sortIco.innerHTML = sortMode === 'suit' ? '<i>♠︎</i><i class="is-r">♥︎</i>' : '<i>7</i><i class="is-r">7</i>';
    el.sort.setAttribute('aria-label', sortMode === 'suit' ? 'เรียงตามดอก (แตะ = เรียงตามแต้ม)' : 'เรียงตามแต้ม (แตะ = เรียงตามดอก)');
    var a = acts();
    if (!S || !inPlay()) { setMain(phase() === 'handEnd' ? '🃏 จบมือ' : phase() === 'finished' ? '🏁 จบเกม' : '⏳ รอ', { disabled: true, wait: true }); setAlt(null); return; }
    if (!me()) { setMain('👀 ดูอยู่', { disabled: true, wait: true }); setAlt(null); return; }
    if (!myTurn()) {
      var t = S.turn && seatOf(S.turn.playerId);
      setMain((t ? tok(t) : '') + ' รอ', { disabled: true, wait: true });
      setAlt(null);
      return;
    }
    if (S.phase === 'draw') {
      if (pick !== null) {
        setMain('🫴 เก็บ ' + pickCount() + ' ใบ', { act: 'take', pulse: true, disabled: busy });
        setAlt('<img class="dm-back-ico" src="' + BACK + '" alt=""> จั่ว', 'draw');
      } else {
        setMain('<img class="dm-back-ico" src="' + BACK + '" alt=""> จั่ว', { act: 'draw', pulse: true, disabled: busy });
        setAlt(null);
      }
      return;
    }
    setAlt(null);
    if (selValidMeld()) { setMain('✨ เกิด <span class="dm-btn-sub">' + sel.length + ' ใบ</span>', { act: 'meld', pulse: true, disabled: busy }); return; }
    if (a.mustCard) { setMain('🫴 เกิดใบที่เก็บ', { disabled: true, wait: true }); return; }
    if (sel.length === 1) {
      var last = myHand().length === 1;
      var c = myHand().find(function(x) { return x.id === sel[0]; });
      setMain((last ? '💥 น็อก ' : '🗑️ ทิ้ง ') + mini(c), { act: 'discard', disabled: busy || !canDiscardSel(), pulse: last, red: last });
      return;
    }
    if (sel.length >= 2) { setMain('✨ เกิด', { disabled: true, wait: true }); return; }
    setMain('👆 เลือกไพ่', { disabled: true, wait: true });
  }

  function renderStatic() {
    if (!S) { renderDock(); return; }
    el.board.dataset.phase = S.phase;
    el.board.dataset.myturn = myTurn() ? '1' : '0';
    renderTop();
    renderOpps();
    renderHand();
    renderMelds();
    renderDock();
    renderPiles();
    renderNow();
    renderEnd();
    if (sheetKind === 'score') openSheet('score');
    if (sheetKind === 'meld') openSheet('meld', sheetArg);
    paintHistory();
    paintDebug();
  }

  // ---------- ฉาก: ริบบิ้น ไพ่บิน ประกาย ----------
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
      var s = fxNode('dm-spark', '', '--c:' + colors[k % colors.length]);
      var ang = Math.random() * Math.PI * 2;
      var dist = (spread || 90) * (0.4 + Math.random() * 0.8);
      A(s, [
        { transform: 'translate(' + at.x + 'px,' + at.y + 'px) rotate(0deg)', opacity: 1 },
        { transform: 'translate(' + (at.x + Math.cos(ang) * dist) + 'px,' + (at.y + Math.sin(ang) * dist + 30) + 'px) rotate(' + (360 + Math.random() * 360) + 'deg) scale(0.4)', opacity: 0 }
      ], { duration: 700 + Math.random() * 400, easing: 'cubic-bezier(0.2, 0.7, 0.3, 1)' }).then(function() { s.remove(); });
    }
  }
  /** ไพ่บินจาก a ไป b (หลังไพ่ หรือไพ่จิ๋วถ้ารู้ใบ) */
  function fly(from, to, html, delay) {
    if (reduceMotion) return Promise.resolve();
    var n = fxNode('dm-fly', html || '<img src="' + BACK + '" alt="">');
    n.style.transform = 'translate(' + (from.x - 17) + 'px,' + (from.y - 24) + 'px)';
    n.style.opacity = '0';
    return A(n, [
      { transform: 'translate(' + (from.x - 17) + 'px,' + (from.y - 24) + 'px) scale(0.8) rotate(-8deg)', opacity: 0.2 },
      { transform: 'translate(' + ((from.x + to.x) / 2 - 17) + 'px,' + (Math.min(from.y, to.y) - 50) + 'px) scale(1.1) rotate(4deg)', opacity: 1, offset: 0.5 },
      { transform: 'translate(' + (to.x - 17) + 'px,' + (to.y - 24) + 'px) scale(0.9) rotate(0deg)', opacity: 1 }
    ], { duration: 520, delay: delay || 0, easing: 'cubic-bezier(0.45, 0, 0.25, 1)' }).then(function() { n.remove(); });
  }
  /** FLIP: โหนดที่ render แล้ว ไหลมาจากจุดเดิม */
  function flipFrom(node, from, opts) {
    if (!node || !from || reduceMotion) return;
    var to = centerOf(node);
    var dx = from.x - to.x;
    var dy = from.y - to.y;
    A(node, [{ transform: 'translate(' + dx + 'px,' + dy + 'px) scale(' + ((opts && opts.scale) || 1) + ')' }, { transform: 'translate(0,0) scale(1)' }], { duration: (opts && opts.duration) || 460, easing: 'cubic-bezier(0.3, 0.7, 0.3, 1)' });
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
    var rays = opts.rays && !reduceMotion ? fxNode('dm-rays', '', 'top:' + at.y + 'px') : null;
    var rib = fxNode('dm-ribbon' + (opts.bad ? ' is-bad' : '') + (opts.small ? ' is-small' : ''), html, 'top:' + at.y + 'px');
    if (rays) A(rays, [{ opacity: 0, transform: 'rotate(0deg) scale(0.6)' }, { opacity: 1, transform: 'rotate(40deg) scale(1)' }], { duration: 1300, easing: 'linear', fill: 'forwards' });
    await A(rib, [{ transform: 'translate(-50%, -50%) scaleX(0.1) rotate(-4deg)', opacity: 0 }, { transform: 'translate(-50%, -50%) scaleX(1.06) rotate(-4deg)', opacity: 1, offset: 0.7 }, { transform: 'translate(-50%, -50%) scaleX(1) rotate(-4deg)', opacity: 1 }], { duration: 300, easing: 'cubic-bezier(0.34,1.56,0.64,1)', fill: 'forwards' });
    await wait(opts.hold || 900);
    await A(rib, [{ opacity: 1 }, { opacity: 0, transform: 'translate(-50%, -60%) rotate(-4deg)' }], { duration: 200, fill: 'forwards' });
    if (rays) await A(rays, [{ opacity: 1 }, { opacity: 0 }], { duration: 200, fill: 'forwards' });
    rib.remove();
    if (rays) rays.remove();
  }
  function who(id) { var p = seatOf(id); return p ? tok(p) + '<b style="font-size:1rem">' + esc(nameOf(p)) + '</b>' : ''; }
  function sourceOf(id, rects, cardId) {
    if (id === playerId && cardId && rects.hand[cardId]) return rects.hand[cardId];
    if (id === playerId) return centerOf(el.hand);
    var o = el.opps.querySelector('.dm-opp[data-id="' + id + '"]');
    return o ? centerOf(o) : centerOf(el.table);
  }
  function captureRects() {
    var hand = {};
    Object.keys(handNodes).forEach(function(id) { hand[id] = centerOf(handNodes[id]); });
    var disc = {};
    el.discard.querySelectorAll('.dm-dcard').forEach(function(b) { disc[b.dataset.i] = centerOf(b); });
    return { hand: hand, discard: disc, stock: centerOf(el.stock) };
  }

  /** เล่นฉากของ fx ใหม่ (seq > lastFx) หลัง render แล้ว */
  function playFx(prev, rects) {
    var list = (S.fx || []).filter(function(f) { return lastFx !== null && f.seq > lastFx; });
    if (S.fx && S.fx.length) lastFx = Math.max(lastFx || 0, S.fx[S.fx.length - 1].seq);
    else if (lastFx === null) lastFx = 0;
    list.forEach(function(f) {
      var p = f.playerId ? seatOf(f.playerId) : null;
      switch (f.kind) {
        case 'deal': {
          sfx.deal();
          var from = centerOf(el.stock);
          Object.keys(handNodes).forEach(function(id, k) { var n = handNodes[id]; if (!reduceMotion) A(n, [{ transform: 'translate(' + (from.x - centerOf(n).x) + 'px,' + (from.y - centerOf(n).y) + 'px) scale(0.6)', opacity: 0 }, { transform: 'none', opacity: 1 }], { duration: 420, delay: k * 45, fill: 'backwards' }); });
          break;
        }
        case 'draw': {
          sfx.flick();
          if (f.playerId === playerId) {
            var prevIds = prev && prev.self ? prev.self.hand.map(function(c) { return c.id; }) : [];
            myHandIds().filter(function(id) { return prevIds.indexOf(id) < 0; }).forEach(function(id) {
              var n = handNodes[id];
              if (!n) return;
              n.classList.add('is-new');
              setTimeout(function() { n.classList.remove('is-new'); }, 1300);
              flipFrom(n, rects.stock, { scale: 0.6, duration: 520 });
            });
          } else {
            var to = el.opps.querySelector('.dm-opp[data-id="' + f.playerId + '"] .dm-backs');
            fly(rects.stock, centerOf(to || el.opps)).then(function() { if (to) { to.classList.remove('is-bump'); void to.offsetWidth; to.classList.add('is-bump'); } });
          }
          break;
        }
        case 'take': {
          sfx.flick();
          var cards = f.cards || [];
          var dst = f.playerId === playerId ? centerOf(el.hand) : sourceOf(f.playerId, rects);
          var base = prev ? prev.discard.length - cards.length : 0;
          cards.slice(0, 6).forEach(function(id, k) {
            var src = rects.discard[String(base + k)] || centerOf(el.discard);
            if (f.playerId === playerId && handNodes[id]) { flipFrom(handNodes[id], src, { duration: 520 }); handNodes[id].classList.add('is-new'); setTimeout(function() { if (handNodes[id]) handNodes[id].classList.remove('is-new'); }, 1300); }
            else fly(src, dst, miniId(id), k * 60);
          });
          break;
        }
        case 'meld': {
          sfx.meld();
          var node = el.table.querySelector('.dm-meld[data-meld="' + f.meldId + '"]');
          if (node) {
            node.classList.add('is-new');
            var src2 = sourceOf(f.playerId, rects, (f.cards || [])[0]);
            if (!reduceMotion) (f.cards || []).slice(0, 4).forEach(function(id, k) { fly(f.playerId === playerId && rects.hand[id] ? rects.hand[id] : src2, centerOf(node), miniId(id), k * 50); });
            setTimeout(function() { burst(centerOf(node), 14, 50); }, 480);
          }
          queueRibbon('<b>เกิด!</b><span>' + who(f.playerId) + '</span>', { small: true, hold: 520 });
          break;
        }
        case 'layoff': {
          sfx.layoff();
          var mnode = el.table.querySelector('.dm-meld[data-meld="' + f.meldId + '"]');
          if (mnode) {
            if (f.card) fly(sourceOf(f.playerId, rects, f.card), centerOf(mnode), miniId(f.card));
            setTimeout(function() { mnode.classList.remove('is-flash'); void mnode.offsetWidth; mnode.classList.add('is-flash'); }, 450);
          }
          queueRibbon('<b>ฝาก!</b><span>' + who(f.playerId) + (f.card ? miniId(f.card) : '') + '</span>', { small: true, hold: 480 });
          break;
        }
        case 'discard': {
          sfx.flick();
          var top = el.discard.querySelector('.dm-dcard.is-top');
          if (top && f.card && top.querySelector('[data-card="' + f.card + '"]')) flipFrom(top, sourceOf(f.playerId, rects, f.card), { duration: 480 });
          break;
        }
        case 'speto':
          sfx.big(); haptic([10, 30, 10]);
          queueRibbon('<b>สเปโต +50!</b><span>' + who(f.playerId) + (f.card ? miniId(f.card) : '') + '</span>', { rays: true, hold: 900 });
          break;
        case 'head':
          sfx.big(); haptic([10, 30, 10]);
          queueRibbon('<b>หัว +50!</b><span>👑 ' + who(f.playerId) + (f.card ? miniId(f.card) : '') + '</span>', { rays: true, hold: 900 });
          break;
        case 'fool':
          sfx.sad(); haptic(30);
          queueRibbon('<b>โง่! −50</b><span>🤦 ' + who(f.playerId) + '</span>', { bad: true, hold: 1000 });
          break;
        case 'knock':
          sfx.fanfare(); haptic([20, 40, 20]);
          burst(centerOf(el.table), 26, 120);
          queueRibbon('<b>น็อก!</b><span>💥 ' + who(f.playerId) + '</span><em>+50</em>', { rays: true, hold: 1200 });
          break;
        case 'darkKnock':
          sfx.big(); haptic([20, 40, 20, 40, 20]);
          burst(centerOf(el.table), 34, 140);
          queueRibbon('<b>น็อกมืด! x2</b><span>💥 ' + who(f.playerId) + '</span><em>+100</em>', { rays: true, hold: 1300 });
          break;
        default:
      }
      void p;
    });
    if (list.some(function(f) { return f.kind === 'handEnd' || f.kind === 'finished'; })) {
      ribbonChain.then(function() { return wait(ribbonsPending ? 0 : 700); }).then(function() { deferEnd = false; renderEnd(); });
    }
  }

  // ---------- สรุปมือ / จบเกม ----------
  function handRowsHtml(lh) {
    var rows = (lh.rows || []).slice().sort(function(a, b) { return (a.left - b.left) || (b.net - a.net); });
    var top = rows[0];
    return rows.map(function(r) {
      var p = seatOf(r.playerId) || { playerId: r.playerId, name: r.name, avatar: '👤', color: '#6c7a93' };
      var tags = '';
      if (r.knockBonus) tags += '<span class="dm-tag is-gold">💥 ' + (r.darkKnock ? 'น็อกมืด' : 'น็อก') + ' +' + r.knockBonus + '</span>';
      if (r.headBonus) tags += '<span class="dm-tag is-gold">👑 หัว +' + r.headBonus + '</span>';
      if (r.foolPenalty) tags += '<span class="dm-tag is-down">🤦 โง่ −' + r.foolPenalty + '</span>';
      if (r.notMelded && r.handPoints) tags += '<span class="dm-tag is-down">⛔ ไม่เกิด ×2</span>';
      if (r.headInHand) tags += '<span class="dm-tag is-down">👑 หัวค้าง −50</span>';
      if (r.left) tags += '<span class="dm-tag is-down">🚪 ออก</span>';
      var plus = (r.meldCards || []).map(function(c) { return mini(c); }).join('');
      var minus = (r.handCards || []).map(function(c) { return mini(c); }).join('');
      return '<div class="dm-hr' + (r.playerId === playerId ? ' is-self' : '') + (top && r === top && r.net > 0 ? ' is-win' : '') + '" data-row="' + esc(r.playerId) + '">' +
        '<div class="dm-hr-head">' + tok(p) + '<span class="dm-hr-name">' + esc(nameOf(p) || r.name) + '</span><span class="dm-hr-net ' + tone3(r.net) + '">' + signed(r.net) + '</span></div>' +
        '<div class="dm-hr-body"><div class="dm-hr-line"><span class="dm-hr-sign is-up">+</span><span class="dm-hr-cards' + (plus ? '' : ' is-none') + '">' + (plus || '–') + '</span><span class="dm-hr-pts is-up">' + (r.meldPoints ? '+' + r.meldPoints : '') + '</span></div>' +
        '<div class="dm-hr-line"><span class="dm-hr-sign is-down">−</span><span class="dm-hr-cards' + (minus ? '' : ' is-none') + '">' + (minus || '–') + '</span><span class="dm-hr-pts is-down">' + (r.handPenalty ? '−' + r.handPenalty : '') + '</span></div></div>' +
        (tags ? '<div class="dm-tags">' + tags + '</div>' : '') + '</div>';
    }).join('');
  }
  function handTitle(lh) {
    var k = lh.knockerId ? seatOf(lh.knockerId) : null;
    if (lh.reason === 'knock' && k) return tok(k) + '<span>' + esc(nameOf(k)) + ' ' + (lh.darkKnock ? 'น็อกมืด!' : 'น็อก!') + '</span>';
    return '<span>📭 กองจั่วหมด</span>';
  }
  function handEndHtml(final) {
    var lh = S.lastHand;
    if (!lh) return '';
    return '<div class="dm-end-inner">' +
      '<div class="dm-end-kicker">🃏 จบมือ ' + lh.hand + '/' + (S.totalHands || 3) + '</div>' +
      '<h2 class="dm-end-title">' + handTitle(lh) + '</h2>' +
      handRowsHtml(lh) +
      (final
        ? '<div class="dm-end-btns"><button type="button" class="dm-btn dm-btn--primary" id="dmToPodium">🏆 ผลรวม</button></div>'
        : '<div class="dm-next">🃏 มือ ' + (lh.hand + 1) + ' ใน <b id="dmNextSec"></b></div>') +
      '</div>';
  }
  function podiumHtml() {
    var rows = (S.standings || []).map(function(r) { return Object.assign({}, r, { seat: seatOf(r.playerId) || { playerId: r.playerId, name: r.name, avatar: '👤', color: '#6c7a93' } }); });
    var meRow = rows.find(function(r) { return r.playerId === playerId; });
    var top = rows[0];
    var won = top && top.playerId === playerId && !S.abandoned;
    var host = S.isHost === undefined ? BOOT.isHost : S.isHost;
    var hands = function(r) { return '<span class="dm-pod-hands">' + (r.handScores || []).map(function(v) { return '<span class="' + tone3(v) + '">' + signed(v) + '</span>'; }).join('') + '</span>'; };
    var pod = function(r, cls) {
      if (!r) return '<div class="dm-pod is-empty ' + cls + '"><div class="dm-pod-block"></div></div>';
      return '<div class="dm-pod ' + cls + '">' + (cls === 'r1' ? '<span class="dm-pod-crown" aria-hidden="true">👑</span>' : '') + tok(r.seat) +
        '<span class="dm-pod-name">' + esc(r.playerId === playerId ? 'คุณ' : r.name) + '</span>' +
        '<span class="dm-net ' + tone3(r.total) + '">' + signed(r.total) + '</span>' + hands(r) +
        '<div class="dm-pod-block">' + r.rank + '</div></div>';
    };
    var rest = rows.slice(3).map(function(r) {
      return '<div class="dm-rank' + (r.playerId === playerId ? ' is-self' : '') + '"><b>' + r.rank + '</b>' + tok(r.seat) +
        '<span class="dm-rank-name">' + esc(r.playerId === playerId ? 'คุณ' : r.name) + '</span><span class="dm-net ' + tone3(r.total) + '">' + signed(r.total) + '</span></div>';
    }).join('');
    var title = S.abandoned ? '🚪 ' + esc(S.finishReason || 'มีคนออก') : (won ? 'คุณชนะ!' : (top ? esc(top.name) + ' ชนะ!' : 'จบเกม'));
    return '<div class="dm-end-inner">' +
      '<div class="dm-end-kicker">🏆 จบ ' + (S.totalHands || 3) + ' มือ · แต้มรวม</div>' +
      '<h2 class="dm-end-title">' + title + '</h2>' +
      (meRow && !won ? '<div class="dm-next">อันดับ ' + meRow.rank + ' · <span class="dm-net ' + tone3(meRow.total) + '">' + signed(meRow.total) + '</span></div>' : '') +
      '<div class="dm-podium">' + pod(rows[1], 'r2') + pod(rows[0], 'r1') + pod(rows[2], 'r3') + '</div>' +
      (rest ? '<div class="dm-end-list">' + rest + '</div>' : '') +
      '<div class="dm-end-btns">' + (host ? '<button type="button" class="dm-btn dm-btn--primary" id="dmAgainBtn">🃏 เล่นอีก</button>' : '') +
      '<button type="button" class="dm-btn" id="dmBackBtn">🏠 กลับห้อง</button></div>' +
      (S.lastHand ? '<button type="button" class="dm-btn dm-btn--ghost" id="dmLastHandBtn">🃏 ดูมือสุดท้าย</button>' : '') +
      '<div class="dm-end-note" id="dmEndNote">' + (host ? '' : 'รอหัวห้องกดเล่นอีก · ') + (S.hasBots ? 'มีบอท ไม่นับสถิติ' : '') + '</div>' +
      '</div>';
  }
  function hideEnd() { if (!el.end.hidden) el.end.hidden = true; endKey = null; endView = null; }
  function renderEnd() {
    if (!S || (S.phase !== 'handEnd' && S.phase !== 'finished')) { hideEnd(); return; }
    if (deferEnd) return; // รอป้ายน็อก/สเปโตจบก่อน (playFx เรียกซ้ำเมื่อคิวว่าง)
    var view = S.phase === 'handEnd' ? 'hand' : (endView || (liveFinish && S.lastHand ? 'hand' : 'podium'));
    var key = S.phase + ':' + S.hand + ':' + view;
    if (endKey === key && !el.end.hidden) return;
    var first = el.end.hidden || (endView !== view);
    endKey = key;
    endView = view;
    el.end.innerHTML = view === 'hand' ? handEndHtml(S.phase === 'finished') : podiumHtml();
    el.end.dataset.view = view;
    el.end.hidden = false;
    el.end.scrollTop = 0;
    closeSheet();
    tickTimer();
    if (first && view === 'podium') {
      var top = S.standings && S.standings[0];
      if (top && top.playerId === playerId && !S.abandoned) { sfx.big(); confetti(40); }
    }
    if (view === 'hand' && S.phase === 'finished') {
      clearTimeout(renderEnd.t);
      renderEnd.t = setTimeout(function() { if (S && S.phase === 'finished' && endView === 'hand') { endView = 'podium'; liveFinish = false; renderEnd(); } }, 6000);
    }
  }
  function confetti(n) {
    if (reduceMotion) return;
    var colors = ['#f5c86b', '#ef5b4c', '#7fb4ff', '#ffffff', '#b98cff'];
    for (var k = 0; k < n; k += 1) {
      var c = document.createElement('div');
      c.className = 'dm-confetti';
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

  // ---------- แผ่นล่าง: กติกา / ตารางแต้ม / กองเกิด / กองทิ้ง ----------
  function sheetHead(title) { return '<div class="dm-sheet-head"><h3 id="dmSheetTitle">' + title + '</h3><button type="button" class="dm-sheet-x" data-close="1" aria-label="ปิด">✕</button></div>'; }
  function ptRow(art, x, no) { return '<div class="dm-pt-row"><span class="dm-pt-art">' + art + '</span><span class="dm-pt-x' + (no ? ' is-no' : '') + '">' + x + '</span></div>'; }
  function helpHtml() {
    return sheetHead('🃏 ดัมมี่') +
      '<div class="dm-steps"><span><i>👇</i>จั่ว/เก็บ</span><span><i>✨</i>เกิด</span><span><i>📥</i>ฝาก</span><span><i>🗑️</i>ทิ้ง 1</span></div>' +
      '<div class="dm-pt-sep">เกิด = ตอง หรือ เรียง</div><div class="dm-pt">' +
      ptRow(miniId('7S') + miniId('7H') + miniId('7D') + '<b>ตอง</b>', '3–4') +
      ptRow(miniId('4H') + miniId('5H') + miniId('6H') + '<b>เรียง</b>', '3+') +
      ptRow(miniId('QD') + miniId('KD') + miniId('AD') + '<b>ไม่วน</b>', '✕', true) +
      '</div><div class="dm-pt-sep">แต้มไพ่</div><div class="dm-pt">' +
      ptRow(miniId('AS') + '<b>A</b>', '15') +
      ptRow(miniId('2H') + miniId('9D') + '<b>2–9</b>', '5') +
      ptRow(miniId('10S') + miniId('KH') + '<b>10–K</b>', '10') +
      ptRow(miniId('2C') + miniId('QS') + '<b>สเปโต</b>', '50') +
      '</div><div class="dm-pt-sep">โบนัส · โทษ</div><div class="dm-pt">' +
      ptRow('<b>👑 หัว</b><small>เกิดใบหัว</small>', '+50') +
      ptRow('<b>💥 น็อก</b><small>ทิ้งใบสุดท้าย</small>', '+50') +
      ptRow('<b>💥 น็อกมืด</b><small>ยังไม่เคยเกิด</small>', '+100') +
      ptRow('<b>🤦 โง่</b><small>ทิ้งใบที่ฝากได้</small>', '−50', true) +
      ptRow('<b>⛔ ไม่เกิด</b><small>ไพ่ค้างมือ</small>', '×2', true) +
      '</div><div class="dm-sheet-note"><span>🫴 เก็บกองทิ้ง = ได้ทุกใบที่ทับอยู่ · ใบล่างสุดต้องเกิดทันที</span></div>';
  }
  function scoreHtml() {
    var total = (S && S.totalHands) || 3;
    var head = '<tr><th></th>' + Array.from({ length: total }, function(_, i) { return '<th>มือ ' + (i + 1) + '</th>'; }).join('') + '<th>รวม</th></tr>';
    var list = players().slice().sort(function(a, b) { return (a.left - b.left) || (b.total - a.total); });
    var body = list.map(function(p) {
      var cells = '';
      for (var i = 0; i < total; i += 1) {
        var v = p.handScores && p.handScores[i];
        cells += v === undefined ? '<td class="is-none">·</td>' : '<td class="' + tone3(v) + '">' + signed(v) + '</td>';
      }
      return '<tr class="' + (p.playerId === playerId ? 'is-self' : '') + '"><td><span class="dm-score-who">' + tok(p) + '<span>' + esc(nameOf(p)) + '</span></span></td>' + cells + '<td>' + signed(p.total) + '</td></tr>';
    }).join('');
    return sheetHead('🏆 ตารางแต้ม') + '<table class="dm-score">' + head + body + '</table>';
  }
  function meldSheetHtml(id) {
    var m = ((S && S.melds) || []).find(function(x) { return x.id === id; });
    if (!m) return null;
    var owner = seatOf(m.owner);
    var canHere = sel.length === 1 && layoffTargets(sel[0]).indexOf(m.id) >= 0;
    var c = canHere ? myHand().find(function(x) { return x.id === sel[0]; }) : null;
    return sheetHead((owner ? tok(owner) : '') + (m.kind === 'set' ? 'ตอง' : 'เรียง') + ' · ' + sumPts(meldIds(m)) + ' แต้ม') +
      '<div class="dm-big-cards">' + m.cards.map(function(x) { return mini(x, x.by); }).join('') + '</div>' +
      (canHere ? '<div class="dm-end-btns"><button type="button" class="dm-btn dm-btn--primary" data-layoff="' + esc(m.id) + '">📥 ฝาก ' + mini(c) + '</button></div>' : '');
  }
  function discardSheetHtml() {
    var list = (S && S.discard) || [];
    return sheetHead('🗑️ กองทิ้ง · ' + list.length + ' ใบ') + '<div class="dm-big-cards">' + list.map(function(c) { return mini(c, c.by); }).join('') + '</div>';
  }
  // ---------- ประวัติ (แผ่นล่างร่วม HistorySheet) · ใหม่สุดอยู่บน · เฉพาะสิ่งที่ทุกคนเห็นบนโต๊ะ ----------
  var HIST_KINDS = { take: 1, meld: 1, layoff: 1, discard: 1, knock: 1, head: 1, fool: 1, left: 1, deal: 1, handEnd: 1, finished: 1 };
  function histRow(h) {
    var by = h.by ? seatOf(h.by) : null;
    var cards = (h.cards || []).map(function(id) { return miniId(id, h.by); }).join('');
    var num = '';
    if (h.kind === 'head' || h.kind === 'fool') {
      var m = /([+−-]\d+)/.exec(h.text || '');
      if (m) num = '<span class="hs-num ' + (h.kind === 'head' ? 'is-up' : 'is-down') + '">' + esc(m[1]) + '</span>';
    }
    var label = '';
    if (h.kind === 'knock') label = '<small>' + (/มืด/.test(h.text || '') ? 'น็อกมืด' : 'น็อก') + '</small>';
    else if (h.kind === 'take') label = '<small>×' + (h.cards || []).length + '</small>';
    else if (h.kind === 'deal' || h.kind === 'handEnd' || h.kind === 'finished' || (h.kind === 'left' && !by)) label = '<small>' + esc(h.text) + '</small>';
    return '<div class="hs-row' + (by && by.playerId === playerId ? ' is-self' : '') + '" data-kind="' + esc(h.kind || '') + '">' +
      (by ? tok(by) : '') + '<span class="hs-ico" aria-hidden="true">' + esc(h.icon || '•') + '</span>' +
      '<span class="hs-mid">' + (cards ? '<span class="hs-cards">' + cards + '</span>' : '') + label + '</span>' + num + '</div>';
  }
  function handResultRow(r) {
    var knocker = r.knockerId ? seatOf(r.knockerId) : null;
    var chips = (r.rows || []).slice().sort(function(a, b) { return b.net - a.net; }).map(function(x) {
      var p = seatOf(x.playerId);
      return '<span class="hs-chip">' + (p ? tok(p) : '') + '<b class="hs-num ' + tone3(x.net) + '">' + signed(x.net) + '</b></span>';
    }).join('');
    return '<div class="hs-row hs-row--hand" data-hand="' + r.hand + '"><span class="hs-ico" aria-hidden="true">' + (r.reason === 'knock' || knocker ? '💥' : '📭') + '</span>' +
      '<b class="hs-hn">' + r.hand + '</b><span class="hs-mid">' + chips + '</span></div>';
  }
  function historyHtml() {
    var cur = ((S && S.history) || []).filter(function(h) { return HIST_KINDS[h.kind]; });
    var past = ((S && S.handResults) || []).slice().reverse();
    var out = '';
    if (cur.length) out += '<div class="hs-sep">🃏 มือ ' + (S.hand || 1) + '</div>' + cur.map(histRow).join('');
    if (past.length) out += '<div class="hs-sep">🏁 ผลมือก่อน</div>' + past.map(handResultRow).join('');
    return out || '<div class="hs-empty">ยังไม่มี</div>';
  }
  var hist = window.HistorySheet ? window.HistorySheet.mount({ button: '#dmHistBtn', title: 'ประวัติ', onOpen: function() { paintHistory(); } }) : null;
  function paintHistory() {
    if (hist && hist.isOpen()) hist.render(historyHtml(), ((S && S.history) || []).filter(function(h) { return HIST_KINDS[h.kind]; }).length);
  }
  function openSheet(kind, arg) {
    var html = kind === 'help' ? helpHtml() : kind === 'score' ? scoreHtml() : kind === 'meld' ? meldSheetHtml(arg) : kind === 'discard' ? discardSheetHtml() : null;
    if (!html) { closeSheet(); return; }
    sheetKind = kind;
    sheetArg = arg || null;
    el.sheetCard.innerHTML = html;
    el.sheet.hidden = false;
  }
  function closeSheet() { sheetKind = null; sheetArg = null; el.sheet.hidden = true; }
  el.sheet.addEventListener('click', function(e) {
    if (e.target.closest('[data-close]')) { closeSheet(); return; }
    var lo = e.target.closest('[data-layoff]');
    if (lo && sel.length === 1) { var id = sel[0]; closeSheet(); doLayOff(id, lo.dataset.layoff); }
  });
  document.addEventListener('keydown', function(e) { if (e.key === 'Escape' && sheetKind) closeSheet(); });
  $('#dmHelpBtn').addEventListener('click', function() { openSheet('help'); });
  $('#dmRankBtn').addEventListener('click', function() { openSheet('score'); });

  // ---------- คำสั่ง ----------
  function send(event, payload, done) {
    if (busy) return;
    busy = true;
    renderDock();
    socket.emit(event, Object.assign({ roomId: roomId, step: S ? S.step : null }, payload || {}), function(res) {
      busy = false;
      if (!res || !res.success) {
        toast((res && res.error) || 'ทำรายการไม่สำเร็จ', true);
        sfx.bad();
        socket.emit('dummy_requestState', { roomId: roomId });
      }
      renderDock();
      if (done) done(res || {});
    });
  }
  function doDraw() { if (acts().canDraw) { haptic(8); pick = null; send('dummy_draw', {}); } }
  function doTake() {
    if (pick === null || !acts().canDraw) return;
    var idx = pick;
    haptic(10);
    send('dummy_take', { index: idx }, function(res) { if (res.success) pick = null; });
  }
  function doMeld() { if (!selValidMeld()) return; var ids = sel.slice(); haptic(12); send('dummy_meld', { cardIds: ids }, function(res) { if (res.success) { sel = []; renderStatic(); } }); }
  function doLayOff(cardId, meldId) { haptic(10); send('dummy_layOff', { cardId: cardId, targetMeldId: meldId }, function(res) { if (res.success) { sel = []; renderStatic(); } }); }
  function doDiscard(cardId) {
    if (!acts().canDiscard) { toast(acts().mustCard ? 'ต้องเกิดใบที่เก็บมาก่อน' : 'ยังทิ้งไม่ได้', true); sfx.bad(); return; }
    haptic(10);
    send('dummy_discard', { cardId: cardId }, function(res) { if (res.success) { sel = []; renderStatic(); } });
  }
  el.main.addEventListener('click', function() {
    var act = el.main.dataset.act;
    if (act === 'draw') doDraw();
    else if (act === 'take') doTake();
    else if (act === 'meld') doMeld();
    else if (act === 'discard' && sel.length === 1) doDiscard(sel[0]);
  });
  el.alt.addEventListener('click', function() { if (el.alt.dataset.act === 'draw') doDraw(); });
  el.stock.addEventListener('click', function() { doDraw(); });
  el.sort.addEventListener('click', function() {
    sortMode = sortMode === 'suit' ? 'rank' : 'suit';
    try { localStorage.setItem('dummySort', sortMode); } catch (e) { /* ignore */ }
    sfx.tap();
    renderHand();
    renderDock();
  });
  el.discard.addEventListener('click', function(e) {
    var b = e.target.closest('.dm-dcard');
    if (!b || !S) return;
    var i = Number(b.dataset.i);
    if (!acts().canDraw) { openSheet('discard'); return; }
    if ((acts().takeableIndexes || []).indexOf(i) < 0) {
      b.classList.remove('is-no'); void b.offsetWidth; b.classList.add('is-no');
      toast('ใบนี้ยังเกิด/ฝากไม่ได้', true);
      sfx.bad();
      return;
    }
    pick = pick === i ? null : i;
    sfx.tap();
    haptic(6);
    renderPiles();
    renderDock();
    renderNow();
  });
  el.table.addEventListener('click', function(e) {
    var b = e.target.closest('.dm-meld');
    if (!b) return;
    var id = b.dataset.meld;
    if (myTurn() && S.phase === 'play' && sel.length === 1 && layoffTargets(sel[0]).indexOf(id) >= 0) { doLayOff(sel[0], id); return; }
    openSheet('meld', id);
  });

  // มือ: แตะ = เลือก/เลิกเลือก · ลาก = ฝาก (ปล่อยบนกองที่เรือง) / ทิ้ง (ปล่อยบนกองทิ้ง)
  var drag = null;
  function toggleSel(id) {
    var i = sel.indexOf(id);
    if (i >= 0) sel.splice(i, 1); else sel.push(id);
    sfx.tap();
    haptic(5);
    renderHand();
    renderMelds();
    renderDock();
    renderNow();
  }
  function dropTargetAt(x, y, id) {
    var hit = document.elementFromPoint(x, y);
    if (!hit) return null;
    var m = hit.closest('.dm-meld');
    if (m && layoffTargets(id).indexOf(m.dataset.meld) >= 0) return { kind: 'meld', node: m, id: m.dataset.meld };
    var d = hit.closest('#dmDiscard');
    if (d && acts().canDiscard) return { kind: 'discard', node: d };
    return null;
  }
  function clearDropMarks() {
    el.table.querySelectorAll('.dm-meld.is-drop').forEach(function(n) { n.classList.remove('is-drop'); });
    el.discard.classList.remove('is-drop', 'is-drop-ok');
  }
  el.hand.addEventListener('pointerdown', function(e) {
    var card = e.target.closest('.dm-card');
    if (!card || (e.button !== undefined && e.button !== 0)) return;
    drag = { id: card.dataset.card, node: card, x: e.clientX, y: e.clientY, moving: false, pid: e.pointerId };
    try { el.hand.setPointerCapture(e.pointerId); } catch (err) { /* ignore */ }
  });
  el.hand.addEventListener('pointermove', function(e) {
    if (!drag || e.pointerId !== drag.pid) return;
    var dx = e.clientX - drag.x;
    var dy = e.clientY - drag.y;
    if (!drag.moving) {
      if (dx * dx + dy * dy < 100) return;
      if (!(myTurn() && S.phase === 'play')) return;
      drag.moving = true;
      var r = drag.node.getBoundingClientRect();
      drag.off = { x: drag.x - r.left, y: drag.y - r.top };
      drag.ghost = drag.node.cloneNode(true);
      drag.ghost.className = drag.node.className.replace('is-sel', '') + ' dm-card-ghost';
      drag.ghost.style.width = r.width + 'px';
      drag.ghost.style.height = r.height + 'px';
      document.body.appendChild(drag.ghost);
      drag.node.classList.add('is-ghost-src');
      layoffTargets(drag.id).forEach(function(id) { var n = el.table.querySelector('.dm-meld[data-meld="' + id + '"]'); if (n) n.classList.add('is-target'); });
      if (acts().canDiscard) el.discard.classList.add('is-drop-ok');
    }
    drag.ghost.style.transform = 'translate(' + (e.clientX - drag.off.x) + 'px,' + (e.clientY - drag.off.y) + 'px) rotate(-6deg) scale(1.05)';
    clearDropMarks();
    if (acts().canDiscard) el.discard.classList.add('is-drop-ok');
    var t = dropTargetAt(e.clientX, e.clientY, drag.id);
    if (t) t.node.classList.add('is-drop');
  });
  function endDrag(e, cancel) {
    if (!drag || (e && e.pointerId !== drag.pid)) return;
    var d = drag;
    drag = null;
    if (!d.moving) { if (!cancel) onCardTap(d.id); return; }
    var t = cancel ? null : dropTargetAt(e.clientX, e.clientY, d.id);
    d.ghost.remove();
    d.node.classList.remove('is-ghost-src');
    clearDropMarks();
    if (t && t.kind === 'meld') { doLayOff(d.id, t.id); return; }
    if (t && t.kind === 'discard') { doDiscard(d.id); return; }
    renderMelds();
  }
  el.hand.addEventListener('pointerup', function(e) { endDrag(e, false); });
  el.hand.addEventListener('pointercancel', function(e) { endDrag(e, true); });
  el.hand.addEventListener('keydown', function(e) {
    var card = e.target.closest('.dm-card');
    if (card && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); onCardTap(card.dataset.card); }
  });
  function onCardTap(id) {
    if (!S || !inPlay() || !me()) return;
    if (!(myTurn() && S.phase === 'play')) {
      // ไม่ใช่ตาเรา: เลือกไว้ดูได้ (เตรียมเกิด) — ไม่ส่งอะไร
      toggleSel(id);
      return;
    }
    toggleSel(id);
  }

  // ---------- รับ state ----------
  function onState(next) {
    if (!next || next.mode !== 'dummy') return; // ห้องรอส่ง null (เพิ่มบอท) — ไม่สนใจ
    skew = (next.serverNow || Date.now()) - Date.now();
    var prev = S;
    var rects = captureRects();
    S = next;
    var ids = myHandIds();
    sel = sel.filter(function(id) { return ids.indexOf(id) >= 0; });
    // ตาเราจบ (ทิ้งแล้ว) = ล้างที่เลือก · ระหว่างรอตาเลือกเตรียมไว้ได้ ไม่ล้าง
    if (prev && prev.self && prev.self.isTurn && !myTurn()) sel = [];
    if (prev && prev.hand !== S.hand) sel = [];
    if (!myTurn() || S.phase !== 'draw' || !prev || prev.discard.length !== S.discard.length || (acts().takeableIndexes || []).indexOf(pick) < 0) pick = null;
    // เพิ่งเก็บกองทิ้ง: เลือกชุดที่เกิดได้ให้เลย (ปรับเองได้) — ปุ่ม เกิด พร้อมกด
    var must = mustCard();
    if (must && myTurn() && S.phase === 'play' && (!prev || !prev.availableActions || prev.availableActions.mustCard !== must)) {
      var best = trimMeld(biggestMeldWith(ids, must), ids.length - 1, must);
      sel = best.length >= 3 ? best : [must];
    }
    if (prev && prev.phase !== 'finished' && S.phase === 'finished' && (prev.phase === 'draw' || prev.phase === 'play' || prev.phase === 'handEnd')) liveFinish = prev.phase !== 'handEnd';
    if (prev && prev.phase !== S.phase && S.phase === 'draw' && myTurn()) { sfx.tick(); haptic(12); }
    if (prev && prev.turn && S.turn && prev.turn.playerId !== S.turn.playerId && myTurn()) { sfx.tick(); haptic([8, 40, 8]); }
    if (S.phase !== 'finished') { liveFinish = false; if (endView === 'podium' || endView === 'hand') endView = null; }
    // จบมือ/จบเกมสด: ให้ป้ายน็อก/สเปโตเล่นบนโต๊ะก่อน แล้วค่อยขึ้นหน้าสรุป
    deferEnd = !!prev && lastFx !== null && (S.fx || []).some(function(f) { return f.seq > lastFx && (f.kind === 'handEnd' || f.kind === 'finished'); });
    renderStatic();
    if (prev) playFx(prev, rects);
    else lastFx = S.fx && S.fx.length ? S.fx[S.fx.length - 1].seq : 0;
  }
  setInterval(tickTimer, 250);

  // ---------- ปุ่มบน ----------
  function paintSound() { var b = $('#dmSoundBtn'); b.setAttribute('aria-pressed', soundOn ? 'true' : 'false'); }
  $('#dmSoundBtn').addEventListener('click', function() {
    soundOn = !soundOn;
    try { localStorage.setItem('dummySound', soundOn ? 'on' : 'off'); } catch (e) { /* ignore */ }
    paintSound();
    if (soundOn) sfx.layoff();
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
    else lines.push('ระบบจะเล่นแทนตาของคุณ — คนอื่นเล่นต่อ');
    lines.push('ไพ่ที่ค้างมือคุณติดลบ');
    if (S.isHost) lines.push('คุณเป็นหัวห้อง — หัวห้องจะย้ายไปคนอื่น');
    return lines;
  }
  var exit = window.roomExit.create({
    socket: socket, roomId: roomId, playerId: playerId,
    consequences: exitConsequences,
    onLeave: function() { allowNavigation = true; },
    theme: { background: '#1d2433', color: '#fff', confirmButtonColor: '#b3262e' }
  });
  $('#dmExitBtn').addEventListener('click', exit.confirm);
  var touched = false;
  document.addEventListener('pointerdown', function() { touched = true; }, { once: true, capture: true });
  window.addEventListener('beforeunload', function(e) { var m = me(); if (touched && !allowNavigation && S && S.phase !== 'finished' && m && !m.left) e.preventDefault(); });

  el.end.addEventListener('click', function(e) {
    var b = e.target.closest('button');
    if (!b) return;
    if (b.id === 'dmToPodium') { endView = 'podium'; liveFinish = false; renderEnd(); return; }
    if (b.id === 'dmLastHandBtn') { endView = 'hand'; renderEnd(); return; }
    if (b.id === 'dmAgainBtn') {
      b.disabled = true;
      socket.emit('startGameFromLobby', { roomId: roomId }, function(res) {
        if (res && !res.success) { b.disabled = false; toast(res.error || 'เริ่มใหม่ไม่สำเร็จ', true); }
      });
    }
    if (b.id === 'dmBackBtn') {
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
    socket.emit('dummy_requestState', { roomId: roomId });
  });
  socket.on('disconnect', function() { el.conn.hidden = false; });
  socket.on('dummy_state', onState);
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
  window.addEventListener('resize', function() { if (S) { renderHand(); renderPiles(); } });

  // ---------- /m เมนูทดสอบ (แอดมินเว็บเท่านั้น · เซิร์ฟเวอร์ตรวจสิทธิ์ทุกคำสั่ง · ไม่แจ้งในห้อง) ----------
  var dbg = {
    panel: $('#dmDebug'), head: $('#dmDebugHead'), toggle: $('#dmDebugToggle'), close: $('#dmDebugClose'),
    targets: $('#dmDbgTargets'), targetName: $('#dmDbgTargetName'), headTarget: $('#dmDbgHeadTarget'),
    status: $('#dmDbgStatus'), reveal: $('#dmDbgReveal'), preview: $('#dmDbgPreview'), suits: $('#dmDbgSuits'), ranks: $('#dmDbgRanks')
  };
  var dbgTarget = null;
  var dbgCard = { rank: 'A', suit: 'S' };
  var lastReveal = null;
  dbg.suits.innerHTML = ['S', 'H', 'C', 'D'].map(function(s) { return '<button type="button" class="dm-dbg-opt' + (s === 'H' || s === 'D' ? ' is-red' : '') + '" role="radio" data-suit="' + s + '" aria-label="ดอก ' + s + '">' + GLYPH[s] + '</button>'; }).join('');
  dbg.ranks.innerHTML = RANKS.map(function(r) { return '<button type="button" class="dm-dbg-opt" role="radio" data-rank="' + r + '">' + r + '</button>'; }).join('');
  function dbgCardId() { return dbgCard.rank + dbgCard.suit; }
  function paintPicker() {
    var stock = lastReveal && lastReveal.stock ? lastReveal.stock : null;
    dbg.suits.querySelectorAll('[data-suit]').forEach(function(b) { b.setAttribute('aria-checked', b.dataset.suit === dbgCard.suit ? 'true' : 'false'); });
    dbg.ranks.querySelectorAll('[data-rank]').forEach(function(b) {
      b.setAttribute('aria-checked', b.dataset.rank === dbgCard.rank ? 'true' : 'false');
      b.disabled = !!stock && stock.indexOf(b.dataset.rank + dbgCard.suit) < 0;
    });
    var inStock = !stock || stock.indexOf(dbgCardId()) >= 0;
    dbg.preview.innerHTML = miniId(dbgCardId()) + (inStock ? '' : ' ✕');
  }
  function dbgActiveTarget() {
    var list = players().filter(function(p) { return !p.left; });
    var cur = list.find(function(p) { return p.playerId === dbgTarget; }) || list.find(function(p) { return p.playerId === playerId; }) || list[0] || null;
    dbgTarget = cur ? cur.playerId : null;
    return cur;
  }
  function paintReveal() {
    var r = lastReveal;
    if (!r || !r.players) { dbg.reveal.innerHTML = ''; return; }
    var turnId = r.turn && r.turn.playerId;
    dbg.reveal.innerHTML = r.players.map(function(p) {
      var seat = seatOf(p.playerId) || p;
      return '<div class="dm-dbg-who' + (p.playerId === turnId ? ' is-turn' : '') + '">' + tok(seat) + '<span class="dm-dbg-cards">' + p.hand.map(function(id) { return miniId(id); }).join('') + '</span></div>';
    }).join('') +
      '<div class="dm-dbg-who"><span class="dm-dbg-stock">' + (r.stock || []).length + '</span><span class="dm-dbg-cards">' + (r.stock || []).slice(0, 12).map(function(id) { return miniId(id); }).join('') + '</span></div>';
  }
  function paintDebug() {
    if (!dbg.panel || dbg.panel.hidden) return;
    if (!S || S.phase === 'finished') { dbg.panel.hidden = true; return; }
    var t = dbgActiveTarget();
    dbg.targetName.textContent = t ? nameOf(t) : '—';
    dbg.headTarget.innerHTML = t ? '🎯 ' + tok(t) + '<span>' + esc(nameOf(t)) + '</span>' : '';
    dbg.targets.innerHTML = players().filter(function(p) { return !p.left; }).map(function(p) {
      var on = t && p.playerId === t.playerId;
      return '<button type="button" class="dm-dbg-tgt' + (on ? ' is-on' : '') + '" role="radio" aria-checked="' + on + '" data-tgt="' + esc(p.playerId) + '" style="--tk:' + esc(p.color || '#f5c86b') + '" aria-label="' + esc(p.name) + '">' + tok(p) + '</button>';
    }).join('');
    paintPicker();
    clearTimeout(paintDebug.t);
    paintDebug.t = setTimeout(requestReveal, 120);
  }
  function dbgStatus(text, bad) {
    dbg.status.textContent = String(text || '').slice(0, 58);
    dbg.status.classList.toggle('is-bad', !!bad);
    dbg.status.classList.add('is-on');
    clearTimeout(dbgStatus.t);
    dbgStatus.t = setTimeout(function() { dbg.status.classList.remove('is-on'); }, 3500);
  }
  function requestReveal() { if (!dbg.panel.hidden) socket.emit('dummy_admin_reveal'); }
  socket.on('dummy_admin_reveal', function(r) { lastReveal = r || null; paintReveal(); paintPicker(); });
  socket.on('dummy_admin_reveal_denied', function() { lastReveal = null; paintReveal(); });
  socket.on('dummy_admin_reveal_empty', function() { lastReveal = null; paintReveal(); });
  function dbgSend(action, extra) {
    socket.emit('dummy_debug_' + action, Object.assign({ roomId: roomId }, extra || {}), function(res) {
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
      case 'giveCard': dbgSend('giveCard', { target: target, card: dbgCardId() }); break;
      case 'setNextStock': dbgSend('setNextStock', { card: dbgCardId() }); break;
      case 'knockReady': dbgSend('knockReady', { target: target }); break;
      case 'botTurn': dbgSend('botTurn', {}); break;
      case 'skipTimer': dbgSend('skipTimer', {}); break;
      case 'endHand': dbgConfirm('จบมือนี้เลย?', function() { dbgSend('endHand', {}); }); break;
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
      var s = ev.target.closest('[data-suit]');
      if (s) { dbgCard.suit = s.dataset.suit; paintPicker(); return; }
      var r = ev.target.closest('[data-rank]');
      if (r) { dbgCard.rank = r.dataset.rank; paintPicker(); return; }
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
  if (S) { renderStatic(); lastFx = S.fx && S.fx.length ? S.fx[S.fx.length - 1].seq : 0; } else renderDock();
  // เทส/ถ่ายภาพ: อ่าน state และส่งคำสั่งผ่าน socket ของหน้านี้ (เซิร์ฟเวอร์ตรวจสิทธิ์เหมือนเดิม · ไม่มีข้อมูลลับเพิ่ม)
  window.__dummy = {
    state: function() { return S; },
    sel: function() { return sel.slice(); },
    pick: function() { return pick; },
    geom: function() { return Object.assign({}, handGeom); },
    busy: function() { return busy || ribbonsPending > 0; },
    reveal: function() { return lastReveal; },
    openDebug: function() { return openDebug('/m'); },
    emit: function(ev, payload) { return new Promise(function(resolve) { socket.emit(ev, Object.assign({ roomId: roomId }, payload || {}), function(res) { resolve(res || {}); }); }); }
  };
})();

/*
 * ปริศนาฆาตกรรม — กระดานมือถือจอเดียว (views/mysteryBoard.ejs)
 * แถบบน (ออก · บท n/3 · 🕵️ ตัวละคร · 🔎 เบาะแส · แชท) → แถบ "ตอนนี้" + เวลา → พื้นที่เล่น (เลื่อนในกล่อง) → ปุ่มหลักติดล่าง
 * ทุกคำสั่งส่ง { roomId, step } — เซิร์ฟเวอร์ปฏิเสธคำสั่งจากจอเก่า
 */
$(function() {
  'use strict';
  const CFG = window.__MYSTERY__ || {};
  const roomId = CFG.roomId;
  const playerId = CFG.playerId;
  const ghost = !!window.ghostSpectator;
  document.documentElement.classList.add('my-active');

  const socket = io({ reconnection: true, reconnectionAttempts: Infinity, transports: ['websocket', 'polling'] });
  if (window.partyPlay) window.partyPlay.startSession('mystery', socket);

  let S = CFG.state || null;
  let clockOffset = S && S.serverNow ? S.serverNow - Date.now() : 0;
  let allowNavigation = false;
  let pending = false;
  let lastStep = S ? S.step : null;
  let lastPhase = S ? S.phase : null;
  // สถานะเฉพาะจอนี้ (ล้างเมื่อ step เปลี่ยน)
  let pickedVote = null;
  let takeover = false;
  let shareConfirmId = null;
  let endConfirm = false;
  let reportStage = 'idle';
  let peekHeld = false;
  let timer = null;

  const TOTAL_CHAPTERS = 3;

  // ---------- ตัวช่วย ----------
  function esc(t) { return String(t == null ? '' : t).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#039;' })[c]); }
  function haptic(pattern) { try { if (window.gameHaptic) window.gameHaptic(pattern); else if (navigator.vibrate) navigator.vibrate(pattern); } catch (e) { /* ignore */ } }
  function toast(msg, icon) {
    if (window.Swal) Swal.fire({ toast: true, position: 'top', icon: icon || 'error', title: msg || 'ทำรายการไม่สำเร็จ', showConfirmButton: false, timer: 2400, background: '#1d2026', color: '#fff' });
  }
  function avatar(p, size) {
    if (!p) return '';
    return window.renderPlayerAvatar
      ? window.renderPlayerAvatar({ playerId: p.playerId, avatar: p.avatar, avatarFrame: p.avatarFrame, avatarImage: p.avatarImage, color: p.color, playerName: p.name }, { size: size || 36 })
      : '<span>' + esc(p.avatar || '👤') + '</span>';
  }
  // ตัวอักษรแรกของชื่อ (สระหน้า เ แ โ ใ ไ ติดพยัญชนะถัดไป) · ข้ามคำนำหน้า "คุณ/หมอ/นาย/นาง/ป้า/ลุง/พระ"
  function initial(name) {
    let n = String(name || '?').trim().replace(/^(คุณปู่|คุณย่า|คุณ|นายแพทย์|แพทย์หญิง|หมอ|นางสาว|นาย|นาง|เสี่ย|ป้า|ลุง|น้า|พี่|พระ|หลวงพ่อ|ครู|เจ๊|เฮีย)\s*/, '') || String(name || '?');
    const chars = Array.from(n);
    return /[เแโใไ]/.test(chars[0]) && chars[1] ? chars[0] + chars[1] : chars[0];
  }
  const players = () => (S && S.players) || [];
  const byPlayer = id => players().find(p => p.playerId === id) || null;
  const seatOf = characterId => players().find(p => p.characterId === characterId) || null;
  const present = () => players().filter(p => p.present);
  const characterById = id => ((S && S.characters) || []).concat((S && S.witnesses) || []).find(c => c.id === id) || null;
  const firstName = name => String(name || '').split(/\s+/)[0];
  // ชื่อที่นั่ง + เครื่องหมายบอททดสอบ
  const BOT_MARK = ' <span class="my-bot" title="บอททดสอบ" aria-label="บอท">🤖</span>';
  const seatName = p => (p ? esc(p.name) + (p.isBot ? BOT_MARK : '') : '');
  const nameById = (id, fallback) => { const p = byPlayer(id); return p ? seatName(p) : esc(fallback || ''); };

  // ระหว่างรอเซิร์ฟเวอร์ตอบ: กันกดซ้ำด้วยคลาสที่ root (ไม่แตะ disabled ของปุ่ม — main ไม่ถูกวาดใหม่ถ้า html เท่าเดิม)
  function setPending(on) {
    pending = on;
    document.getElementById('myRoot').classList.toggle('is-pending', on);
  }
  // แต่ละคำสั่งมี token ของตัวเอง — ตัวจับเวลา 6 วิ / คำตอบช้าของคำสั่งเก่า ห้ามปลดล็อกคำสั่งใหม่
  let sendToken = 0;
  let sendTimer = null;
  function send(ev, payload, onDone) {
    if (pending || ghost || !S) return;
    const token = ++sendToken;
    setPending(true);
    clearTimeout(sendTimer);
    sendTimer = setTimeout(function() { if (token === sendToken && pending) { setPending(false); render(S); } }, 6000);
    socket.emit(ev, Object.assign({ roomId: roomId, step: S.step }, payload || {}), function(res) {
      if (token !== sendToken) return;
      clearTimeout(sendTimer);
      setPending(false);
      if (res && !res.success) { toast(res.error); socket.emit('mystery_requestState', { roomId: roomId }); }
      if (typeof onDone === 'function') onDone(res || {});
      render(S);
    });
  }

  // ---------- ชิ้นส่วน ----------
  function clueCard(clue, kind, extra, label) {
    let tag = 'บท ' + clue.chapter;
    if (kind === 'shared') tag = 'เปิดโดย ' + clue.byName;
    if (kind === 'private') tag = 'ลับ · บท ' + clue.chapter;
    if (kind === 'key') tag = 'หลักฐานสำคัญ · บท ' + clue.chapter;
    if (label) tag = label;
    return '<div class="my-clue is-' + kind + '" data-clue-id="' + esc(clue.id) + '"><div class="my-clue-meta"><span class="my-tag">' + esc(tag) + '</span></div>' +
      esc(clue.text) + (extra || '') + '</div>';
  }

  function secretHtml(me) {
    if (me.kind === 'witness') {
      return '<span class="my-kind">พยาน · บริสุทธิ์</span><span class="my-fact">คุณไม่ใช่ผู้ต้องสงสัย เบาะแสลับจะมาในแต่ละบท</span>';
    }
    let html = me.isKiller
      ? '<span class="my-kind is-killer">🔪 คุณคือฆาตกร</span>'
      : '<span class="my-kind">ผู้ต้องสงสัย · บริสุทธิ์</span>';
    if (me.isKiller && me.motive) html += '<span class="my-fact"><b>แรงจูงใจ</b> ' + esc(me.motive) + '</span>';
    if (me.alibi) html += '<span class="my-fact"><b>คำให้การ</b> ' + esc(me.alibi) + '</span>';
    if (me.secret) html += '<span class="my-fact"><b>ความลับ</b> ' + esc(me.secret) + '</span>';
    return html;
  }

  function charCard(me, peekId) {
    return '<section class="my-card my-char">' +
      '<div class="my-char-head"><span class="my-initial">' + esc(initial(me.name)) + '</span><div style="min-width:0"><div class="my-char-name">' + esc(me.name) + '</div>' +
      '<div class="my-char-role">' + esc(me.role) + '</div></div></div>' +
      (me.publicBio ? '<p class="my-char-bio">' + esc(me.publicBio) + '</p>' : '') +
      '<button type="button" class="my-peek' + (peekHeld ? ' is-peek' : '') + '" id="' + peekId + '" aria-label="กดค้างเพื่อดูความลับ">' +
      '<span class="my-peek-cover">🔒 กดค้างดูความลับ</span><span class="my-secret">' + secretHtml(me) + '</span></button></section>';
  }

  // หัวคดีแบบกระชับ (การ์ดตัวละครต้องอยู่ในจอโดยไม่ต้องเลื่อน) · รายละเอียดอยู่ในการ์ด "เรื่องย่อ"
  function caseCard() {
    const c = S.case;
    return '<section class="my-card my-case"><div class="my-eyebrow">คดีฆาตกรรม</div><h1 class="my-case-title">' + esc(c.title) + '</h1>' +
      '<div class="my-victim"><span class="my-victim-tag">ผู้ตาย</span><b>' + esc(c.victim && c.victim.name) + '</b></div></section>';
  }
  function storyCard() {
    const c = S.case;
    return '<section class="my-card"><div class="my-h">เรื่องย่อ</div>' +
      '<p class="my-case-setting">📍 ' + esc(c.setting) + (c.era ? ' · ' + esc(c.era) : '') + '</p>' +
      (c.victim && c.victim.description ? '<p class="my-case-setting" style="margin-top:4px">🕯️ ' + esc(c.victim.name) + ' — ' + esc(c.victim.description) + '</p>' : '') +
      (c.intro ? '<p class="my-prose" style="margin-top:10px">' + esc(c.intro) + '</p>' : '') + '</section>';
  }

  function shareButton(clue) {
    if (ghost || !S || S.status !== 'playing') return '';
    const confirm = shareConfirmId === clue.id;
    return '<button type="button" class="my-btn my-share-btn' + (confirm ? ' is-confirm' : '') + '" data-clue-id="' + esc(clue.id) + '">' +
      (confirm ? 'ยืนยัน เปิดให้ทุกคนเห็น' : '📢 เปิดให้ทุกคน') + '</button>';
  }

  const isShared = id => ((S && S.sharedClues) || []).some(s => s.id === id);

  // ---------- เฟส ----------
  function viewWaiting() {
    return { chip: '🔎 ปริศนาฆาตกรรม', now: 'กำลังโหลดคดี…', main: '<div class="my-empty">กำลังโหลดคดี…</div>', dock: '' };
  }

  function viewReveal() {
    const me = S.me;
    const list = present();
    const readyN = list.filter(p => p.ready).length;
    const mine = me && byPlayer(playerId) && byPlayer(playerId).ready;
    let main = caseCard();
    if (me) main += charCard(me, 'myPeek');
    main += storyCard();
    let dock = '';
    if (me && !ghost) {
      dock = '<button type="button" id="myReadyBtn" class="my-btn"' + (mine ? ' disabled' : '') + '>' +
        (mine ? 'รอคนอื่น' : '✔ พร้อม') + ' (' + readyN + '/' + list.length + ')</button>';
    }
    return {
      chip: '🔎 ดูการ์ด',
      now: !me ? 'ดูอย่างเดียว' : (mine ? 'รอคนอื่นพร้อม' : 'จำตัวละครของคุณ แล้วกดพร้อม'),
      mine: !!me && !mine,
      main: main,
      dock: dock
    };
  }

  function viewNarrate() {
    const narrator = byPlayer(S.narratorId);
    const iAmNarrator = S.narratorId === playerId;
    const reader = !!S.me && !ghost && (iAmNarrator || takeover);
    const ch = S.chapterText || { index: S.chapter, narration: '' };
    const name = narrator ? narrator.name : 'ผู้เล่า';
    let main;
    let dock = '';
    if (reader) {
      main = '<div class="my-reader-head"><span class="my-eyebrow">บทที่ ' + ch.index + ' / ' + TOTAL_CHAPTERS + ' · อ่านออกเสียง</span></div>' +
        '<div class="my-narration is-reader" tabindex="0">' + esc(ch.narration) + '</div>';
      dock = iAmNarrator
        ? '<button type="button" id="myNarratedBtn" class="my-btn">อ่านจบแล้ว ▶</button>'
        : '<div class="my-dock-row"><button type="button" id="myTakeoverCancel" class="my-btn is-ghost is-small">ยกเลิก</button>' +
          '<button type="button" id="myNarratedBtn" class="my-btn">อ่านจบแล้ว ▶</button></div>';
    } else {
      main = '<div class="my-reader-head">' + avatar(narrator, 36) + '<div style="min-width:0"><b>' + (narrator ? seatName(narrator) : esc(name)) + '</b> <span class="my-muted">กำลังอ่านบทที่ ' + ch.index + '</span>' +
        (narrator && !narrator.online ? ' <span class="my-muted">· หลุด</span>' : '') + '</div></div>' +
        '<div class="my-narration" tabindex="0">' + esc(ch.narration) + '</div>';
      if (S.me && !ghost) dock = '<button type="button" id="myTakeoverBtn" class="my-btn is-ghost">🎙️ อ่านแทน</button>';
    }
    return {
      chip: '📖 บท ' + S.chapter + '/' + TOTAL_CHAPTERS,
      now: reader ? 'ตาคุณอ่านออกเสียง' : 'ฟัง ' + firstName(name) + ' อ่าน',
      mine: reader,
      main: main,
      mainClass: 'is-reading',
      dock: dock
    };
  }

  function viewDiscuss() {
    const me = S.me;
    const self = byPlayer(playerId);
    // ตัวหารเดียวกับเซิร์ฟเวอร์: ทุกที่นั่งที่ยังไม่ออก (จอล็อกก็นับ)
    const seats = present();
    const skipN = seats.filter(p => p.skip).length;
    const skipped = !!(self && self.skip);
    const fresh = (S.clues || []).filter(c => c.chapter === S.chapter);
    const mine = me ? (me.privateClues || []).filter(c => !isShared(c.id)) : [];
    const shared = (S.sharedClues || []).slice().reverse();
    let main = '';
    if (mine.length) {
      main += '<div class="my-section-title">เบาะแสลับของคุณ</div><div class="my-list">' + mine.map(c => clueCard(c, 'private', shareButton(c))).join('') + '</div>';
    }
    main += '<div class="my-section-title">เบาะแสบทที่ ' + S.chapter + ' <span>' + fresh.length + '</span></div>' +
      '<div class="my-list">' + fresh.map((c, i) => clueCard(c, 'public', '', 'เบาะแส ' + (i + 1))).join('') + '</div>';
    if (shared.length) {
      main += '<div class="my-section-title">ผู้เล่นเปิดเผย <span>' + shared.length + '</span></div><div class="my-list">' + shared.map(c => clueCard(c, 'shared')).join('') + '</div>';
    }
    if (S.chapterText && S.chapterText.narration) {
      main += '<details class="my-reread" data-key="reread-' + S.chapter + '"><summary>อ่านบทที่ ' + S.chapter + ' อีกครั้ง</summary><p class="my-prose">' + esc(S.chapterText.narration) + '</p></details>';
    }
    let dock = '';
    if (me && !ghost) {
      dock = '<button type="button" id="mySkipBtn" class="my-btn"' + (skipped ? ' disabled' : '') + '>' +
        (skipped ? 'รอคนอื่น' : 'พร้อมไปต่อ') + ' (' + skipN + '/' + seats.length + ')</button>';
    }
    return {
      chip: '📖 บท ' + S.chapter + '/' + TOTAL_CHAPTERS,
      now: !me ? 'ดูอย่างเดียว' : (skipped ? 'รอคนอื่นพร้อมไปต่อ' : 'คุยกัน หาตัวฆาตกร'),
      main: main,
      dock: dock
    };
  }

  function viewVote() {
    const options = S.voteOptions || [];
    const list = present();
    const votedN = list.filter(p => p.voted).length;
    const picked = pickedVote || S.myVote;
    const nameOfChar = id => (characterById(id) || {}).name || '';
    let main = '<div class="my-section-title">ผู้ต้องสงสัย</div><div class="my-vote-grid">' + options.map(o => {
      const seat = seatOf(o.id);
      return '<button type="button" class="my-vote-tile' + (S.myVote === o.id ? ' is-voted' : '') + '" data-id="' + esc(o.id) + '" aria-pressed="' + (picked === o.id) + '">' +
        '<span class="my-initial">' + esc(initial(o.name)) + '</span><b>' + esc(o.name) + '</b><small>' + esc(o.role) + '</small>' +
        (seat ? '<small class="my-seat">' + (seat.isBot ? '' : '👤 ') + seatName(seat) + '</small>' : '') + '</button>';
    }).join('') + '</div>';
    main += '<div class="my-progress"><span>โหวตแล้ว ' + votedN + '/' + list.length + '</span>' +
      list.map(p => '<span class="' + (p.voted ? 'is-done' : '') + (p.isBot ? ' is-bot' : '') + '" title="' + esc(p.name) + (p.isBot ? ' (บอท)' : '') + '">' + avatar(p, 28) + '</span>').join('') + '</div>';
    if (!options.length) main = '<div class="my-empty">ดูอย่างเดียว · ทุกคนกำลังโหวต (' + votedN + '/' + list.length + ')</div>';
    let dock = '';
    if (options.length && !ghost) {
      let label = 'ยืนยันโหวต';
      let disabled = !picked;
      if (picked && picked === S.myVote) { label = 'โหวต ' + nameOfChar(picked) + ' แล้ว'; disabled = true; }
      else if (picked && S.myVote) label = 'เปลี่ยนเป็น ' + nameOfChar(picked);
      else if (picked) label = 'ยืนยันโหวต ' + nameOfChar(picked);
      dock = '<button type="button" id="myVoteBtn" class="my-btn"' + (disabled ? ' disabled' : '') + '>' + esc(label) + '</button>';
    }
    return {
      chip: '🗳️ โหวต',
      now: !options.length ? 'ดูอย่างเดียว' : (S.myVote ? 'โหวตแล้ว · เปลี่ยนใจได้จนหมดเวลา' : 'โหวตลับ: เลือกฆาตกร 1 คน'),
      mine: !!options.length && !S.myVote,
      main: main,
      dock: dock
    };
  }

  function viewFinished() {
    const r = S.result || {};
    const rv = S.reveal || {};
    const reason = r.reason || S.finishReason;
    const killer = (rv.characters || []).find(c => c.id === (rv.killerId || r.killerId)) || {};
    const innocentWin = reason === 'killer-left' || (reason === 'vote' && r.caught);
    const decided = reason === 'vote' || reason === 'killer-left';
    const title = {
      vote: r.caught ? '🎉 จับฆาตกรได้!' : '🔪 ฆาตกรลอยนวล',
      'killer-left': 'ฆาตกรหนีออกจากเกม',
      abandoned: 'ผู้เล่นเหลือไม่พอ ปิดคดี',
      'host-ended': 'หัวห้องปิดคดี'
    }[reason] || 'ปิดคดี';
    let sub = '';
    if (S.me && decided) {
      const iWin = S.me.isKiller ? !innocentWin : innocentWin;
      sub = 'คุณ<b>' + (iWin ? 'ชนะ' : 'แพ้') + '</b> · ' + (innocentWin ? 'ฝ่ายผู้บริสุทธิ์ชนะ' : 'ฆาตกรชนะ');
    } else if (decided) {
      sub = innocentWin ? 'ฝ่ายผู้บริสุทธิ์ชนะ' : 'ฆาตกรชนะ';
    }
    const reader = byPlayer(S.revealNarratorId);
    const iRead = S.revealNarratorId === playerId;
    const tally = r.tally || {};
    let main = '<section class="my-result my-pop' + (innocentWin ? '' : ' is-escaped') + '"><p class="my-result-title">' + esc(title) + '</p>' +
      (sub ? '<p class="my-result-sub">' + sub + '</p>' : '') +
      (S.testGame ? '<p class="my-test-note">🤖 เกมทดสอบ · มีบอท ไม่นับสถิติ</p>' : '') + '</section>';
    main += '<section class="my-card my-killer-card"><span class="my-initial is-red">' + esc(initial(killer.name)) + '</span><div style="min-width:0">' +
      '<div class="my-eyebrow">ฆาตกรคือ</div><div class="my-char-name">' + esc(killer.name || '-') + '</div>' +
      '<div class="my-char-role">' + esc(killer.role || '') + (killer.playerName ? ' · ' + nameById(killer.playerId, killer.playerName) : '') + '</div></div></section>';
    let panel = '';
    if (reader) panel += '<div class="my-reader-head">' + avatar(reader, 32) + '<div><b>' + (iRead ? 'คุณ' : seatName(reader)) + '</b> <span class="my-muted">อ่านเฉลย</span></div></div>';
    panel += '<p class="my-prose">' + esc(rv.explanation || '') + '</p>';
    if ((rv.keyClues || []).length) {
      panel += '<div class="my-section-title">หลักฐานที่ชี้ตัว</div><div class="my-list">' + rv.keyClues.map(c => clueCard(c, 'key')).join('') + '</div>';
    }
    if ((rv.characters || []).length) {
      panel += '<div class="my-section-title">ความลับของทุกคน</div><div class="my-roster">' + rv.characters.map(c =>
        '<div class="my-roster-row"><span class="my-initial' + (c.isKiller ? ' is-red' : '') + '">' + esc(initial(c.name)) + '</span><div style="min-width:0"><b>' + esc(c.name) + '</b>' +
        '<small>' + esc(c.role) + (c.playerName ? ' · ' + nameById(c.playerId, c.playerName) : '') + '</small>' +
        (c.secret ? '<small>ความลับ: ' + esc(c.secret) + '</small>' : '') + (c.isKiller && c.motive ? '<small>แรงจูงใจ: ' + esc(c.motive) + '</small>' : '') +
        '</div><span class="my-votes">' + (tally[c.id] || 0) + ' โหวต</span></div>').join('') + '</div>';
    }
    main += '<div class="my-solution-scroll' + (iRead ? ' is-reader' : '') + '" data-key="solution" tabindex="0">' + panel + '</div>';
    let dock = '';
    if (!ghost) {
      const host = !!S.isHost;
      dock = '<div class="my-dock-row">' +
        (host ? '<button type="button" id="myAgainBtn" class="my-btn">↻ เล่นอีก</button>' : '') +
        '<button type="button" id="myBackBtn" class="my-btn' + (host ? ' is-ghost' : '') + '">กลับห้อง</button></div>';
      if (S.me && !S.testGame) {
        const label = reportStage === 'done' ? '✓ รายงานแล้ว ขอบคุณ' : (reportStage === 'confirm' ? 'แตะอีกครั้งเพื่อยืนยันรายงาน' : '⚑ คดีนี้ไขไม่ได้');
        dock += '<div class="my-dock-row"><button type="button" id="myReportBtn" class="my-btn is-quiet"' + (reportStage === 'done' ? ' disabled' : '') + '>' + label + '</button></div>';
      }
    }
    return {
      chip: '🏁 เฉลย',
      now: iRead ? 'ตาคุณอ่านเฉลยออกเสียง' : (reader ? 'ฟัง ' + firstName(reader.name) + ' อ่านเฉลย' : 'เฉลยคดี'),
      mine: iRead,
      main: main,
      mainClass: 'is-finished',
      dock: dock
    };
  }

  // ---------- แผ่นล่าง ----------
  function renderSheets() {
    const me = S && S.me;
    let card = '';
    if (me) {
      card += charCard(me, 'myPeekSheet');
      const clues = me.privateClues || [];
      card += '<div class="my-section-title">เบาะแสลับของคุณ <span>' + clues.length + '</span></div>';
      card += clues.length
        ? '<div class="my-list">' + clues.map(c => (isShared(c.id) ? clueCard(c, 'shared', '', 'เปิดให้ทุกคนแล้ว · บท ' + c.chapter) : clueCard(c, 'private', shareButton(c)))).join('') + '</div>'
        : '<p class="my-muted" style="margin:0 2px">ยังไม่มี</p>';
    } else {
      card = '<p class="my-muted">คุณไม่ได้เล่นคดีนี้</p>';
    }
    if (S && S.isHost && S.status === 'playing' && !ghost) {
      card += '<button type="button" id="myEndBtn" class="my-btn ' + (endConfirm ? 'is-confirm' : 'is-ghost') + '">' + (endConfirm ? 'แตะอีกครั้งเพื่อปิดคดี' : '⏹ ปิดคดี (หัวห้อง)') + '</button>';
    }
    $('#myCardBody').html(card);

    let clues = '';
    if (S && S.case) {
      clues += '<section class="my-card"><div class="my-eyebrow">คดี</div><div class="my-char-name" style="margin-top:2px">' + esc(S.case.title) + '</div>' +
        '<p class="my-muted" style="margin:4px 0 0">ผู้ตาย: ' + esc(S.case.victim && S.case.victim.name) + '</p></section>';
      const opened = Math.max(0, ...(S.clues || []).map(c => c.chapter), ...(S.sharedClues || []).map(c => c.chapter));
      for (let ch = 1; ch <= opened; ch += 1) {
        const list = (S.clues || []).filter(c => c.chapter === ch).map((c, i) => clueCard(c, 'public', '', 'เบาะแส ' + (i + 1)))
          .concat((S.sharedClues || []).filter(c => c.chapter === ch).map(c => clueCard(c, 'shared')));
        if (list.length) clues += '<div class="my-section-title">บทที่ ' + ch + ' <span>' + list.length + '</span></div><div class="my-list">' + list.join('') + '</div>';
      }
      if (!opened) clues += '<p class="my-muted" style="margin:0 2px">เบาะแสจะเปิดหลังอ่านบทที่ 1</p>';
      clues += '<div class="my-section-title">ผู้ต้องสงสัย</div><div class="my-people">' + (S.characters || []).map(c => {
        const seat = seatOf(c.id);
        return '<div class="my-person"><span class="my-initial">' + esc(initial(c.name)) + '</span><div style="min-width:0"><b>' + esc(c.name) + '</b> ' +
          (seat ? '<em>' + seatName(seat) + '</em>' : '') + '<small>' + esc(c.role) + '</small>' + (c.publicBio ? '<small>' + esc(c.publicBio) + '</small>' : '') +
          (c.alibi ? '<small>อ้างว่า: ' + esc(c.alibi) + '</small>' : '') + '</div></div>';
      }).join('') + '</div>';
      const witnesses = (S.witnesses || []).filter(w => w.seated);
      if (witnesses.length) {
        clues += '<div class="my-section-title">พยาน</div><div class="my-people">' + witnesses.map(w => {
          const seat = seatOf(w.id);
          return '<div class="my-person"><span class="my-initial">' + esc(initial(w.name)) + '</span><div style="min-width:0"><b>' + esc(w.name) + '</b> ' +
            (seat ? '<em>' + seatName(seat) + '</em>' : '') + '<small>' + esc(w.role) + '</small>' + (w.publicBio ? '<small>' + esc(w.publicBio) + '</small>' : '') + '</div></div>';
        }).join('') + '</div>';
      }
    }
    $('#myCluesBody').html(clues);
    const count = ((S && S.clues) || []).length + ((S && S.sharedClues) || []).length;
    $('#myClueBadge').text(count).prop('hidden', !count);
  }

  function setSheet(id) {
    ['myCardSheet', 'myCluesSheet'].forEach(function(sheet) {
      const open = sheet === id;
      $('#' + sheet).toggleClass('is-open', open);
      $(sheet === 'myCardSheet' ? '#myCardOpen' : '#myCluesOpen').attr('aria-expanded', open ? 'true' : 'false');
    });
    $('#mySheetBackdrop').toggleClass('is-open', !!id);
    if (id && $('#chatBox').is(':visible')) $('#closeChat').trigger('click');
  }

  // ---------- วาดจอ ----------
  function keepScroll(fn) {
    const saved = {};
    ['#myMain', '.my-narration', '.my-solution-scroll', '#myCardSheet', '#myCluesSheet'].forEach(sel => { const el = document.querySelector(sel); if (el) saved[sel] = el.scrollTop; });
    const openDetails = Array.from(document.querySelectorAll('#myMain details[open]')).map(d => d.getAttribute('data-key'));
    fn();
    openDetails.forEach(key => { const d = key && document.querySelector('#myMain details[data-key="' + key + '"]'); if (d) d.open = true; });
    Object.keys(saved).forEach(sel => { const el = document.querySelector(sel); if (el) el.scrollTop = saved[sel]; });
  }

  let lastMainHtml = '';
  function render(next) {
    if (!next || next.mode !== 'mystery') return;
    S = next;
    if (S.serverNow) clockOffset = S.serverNow - Date.now();
    const stepChanged = S.step !== lastStep;
    if (stepChanged) {
      pickedVote = null; takeover = false; shareConfirmId = null; endConfirm = false; peekHeld = false;
      if (S.phase !== lastPhase && S.phase === 'narrate' && S.narratorId === playerId) haptic([20, 60, 30]);
      if (S.phase !== lastPhase && S.phase === 'finished') haptic([15, 60, 25, 60, 40]);
      if (S.phase !== lastPhase && S.phase === 'finished') reportStage = 'idle';
    }
    lastStep = S.step; lastPhase = S.phase;
    let view;
    if (!S.case) view = viewWaiting();
    else if (S.phase === 'reveal') view = viewReveal();
    else if (S.phase === 'narrate') view = viewNarrate();
    else if (S.phase === 'discuss') view = viewDiscuss();
    else if (S.phase === 'vote') view = viewVote();
    else if (S.phase === 'finished') view = viewFinished();
    else view = viewWaiting();

    const root = document.getElementById('myRoot');
    root.dataset.phase = S.case ? S.phase : 'loading';
    root.dataset.chapter = String(S.chapter || 0);
    $('#myChip').text(view.chip);
    $('#myNowText').text(view.now);
    $('#myNow').toggleClass('is-mine', !!view.mine);
    keepScroll(function() {
      if (view.main !== lastMainHtml || stepChanged) {
        $('#myMain').html(view.main);
        lastMainHtml = view.main;
        if (stepChanged) $('#myMain').scrollTop(0);
      }
      $('#myMain').attr('class', 'my-main' + (view.mainClass ? ' ' + view.mainClass : ''));
      $('#myDock').html(view.dock || '');
      renderSheets();
    });
    if (stepChanged) { const n = document.querySelector('.my-narration'); if (n) n.scrollTop = 0; const sol = document.querySelector('.my-solution-scroll'); if (sol) sol.scrollTop = 0; }
    tick();
  }

  function tick() {
    const el = document.getElementById('myTimer');
    if (!S || !S.phaseEndsAt || S.status !== 'playing') { el.textContent = ''; return; }
    const left = Math.max(0, S.phaseEndsAt - (Date.now() + clockOffset));
    const total = Math.ceil(left / 1000);
    el.textContent = Math.floor(total / 60) + ':' + String(total % 60).padStart(2, '0');
    el.classList.toggle('is-low', total <= 15);
  }
  timer = setInterval(tick, 500);

  // ---------- กดค้างดูความลับ ----------
  function setPeek(on) {
    peekHeld = on;
    $('.my-peek').toggleClass('is-peek', on);
    if (on) haptic(10);
  }
  $(document).on('pointerdown', '.my-peek', function(e) { e.preventDefault(); setPeek(true); });
  $(document).on('pointerup pointercancel pointerleave', '.my-peek', function() { if (peekHeld) setPeek(false); });
  $(document).on('contextmenu', '.my-peek', function(e) { e.preventDefault(); });
  $(document).on('keydown', '.my-peek', function(e) { if (e.key === ' ' || e.key === 'Enter') { e.preventDefault(); setPeek(true); } });
  $(document).on('keyup blur', '.my-peek', function() { if (peekHeld) setPeek(false); });

  // ---------- คำสั่ง ----------
  $(document).on('click', '#myReadyBtn', function() { haptic(15); send('mystery_ready'); });
  $(document).on('click', '#myNarratedBtn', function() { haptic(15); send('mystery_narrated'); });
  $(document).on('click', '#myTakeoverBtn', function() { takeover = true; haptic(10); render(S); });
  $(document).on('click', '#myTakeoverCancel', function() { takeover = false; render(S); });
  $(document).on('click', '#mySkipBtn', function() { haptic(15); send('mystery_skip'); });
  $(document).on('click', '.my-share-btn', function() {
    const id = String($(this).data('clue-id') || '');
    if (!id) return;
    if (shareConfirmId !== id) { shareConfirmId = id; haptic(10); render(S); return; }
    shareConfirmId = null;
    haptic(20);
    send('mystery_share', { clueId: id });
  });
  // โหวต 2 จังหวะ: แตะเลือก (เปลี่ยนใจได้) → ยืนยัน
  $(document).on('click', '.my-vote-tile', function() {
    if (pending) return;
    pickedVote = String($(this).data('id'));
    haptic(10);
    render(S);
  });
  $(document).on('click', '#myVoteBtn', function() {
    const target = pickedVote || null;
    if (!target || target === S.myVote) return;
    haptic(20);
    send('mystery_vote', { characterId: target }, function(res) { if (res.success) pickedVote = null; });
  });
  $(document).on('click', '#myEndBtn', function() {
    if (!endConfirm) { endConfirm = true; renderSheets(); return; }
    endConfirm = false;
    setSheet(null);
    send('mystery_end');
  });
  $(document).on('click', '#myReportBtn', function() {
    if (reportStage === 'idle') { reportStage = 'confirm'; render(S); return; }
    if (reportStage !== 'confirm') return;
    send('mystery_report', null, function(res) { reportStage = res.success ? 'done' : 'idle'; });
  });
  $(document).on('click', '#myAgainBtn', function() {
    this.disabled = true;
    socket.emit('startGameFromLobby', { roomId: roomId }, function(res) {
      if (res && !res.success) { toast(res.error || 'เริ่มใหม่ไม่สำเร็จ'); render(S); }
    });
  });
  const goLobby = function() { if (exit.isLeaving()) return; allowNavigation = true; window.location.href = '/room/' + roomId + '?playerId=' + playerId; };
  $(document).on('click', '#myBackBtn', function() {
    this.disabled = true;
    socket.emit('returnFinishedToLobby', { roomId: roomId }, function(res) { if (!res || !res.success) goLobby(); });
  });

  $('#myCardOpen').on('click', function() { setSheet($('#myCardSheet').hasClass('is-open') ? null : 'myCardSheet'); });
  $('#myCluesOpen').on('click', function() { setSheet($('#myCluesSheet').hasClass('is-open') ? null : 'myCluesSheet'); });
  $('#myCardClose, #myCluesClose, #mySheetBackdrop').on('click', function() { setSheet(null); });
  $(document).on('keydown', function(e) { if (e.key === 'Escape') setSheet(null); });
  $('#toggleChat').appendTo('.my-top').on('click', function() { setSheet(null); });

  const exit = window.roomExit.create({
    socket: socket, roomId: roomId, playerId: playerId,
    consequences: function() {
      const lines = [];
      if (S && S.status === 'playing' && S.me) {
        lines.push(S.me.isKiller ? 'คุณเป็นฆาตกร — ออกตอนนี้ ฝ่ายผู้บริสุทธิ์ชนะทันที' : 'คดีเล่นต่อโดยไม่มีคุณ');
      }
      if (S && S.isHost) lines.push('หัวห้องจะย้ายไปคนอื่น');
      return lines;
    },
    onLeave: function() { allowNavigation = true; },
    theme: { background: '#1d2026', color: '#fff', confirmButtonColor: '#c62828' }
  });
  $('#myExitBtn').on('click', exit.confirm);
  window.addEventListener('beforeunload', function(e) { if (!allowNavigation && !ghost && S && S.status === 'playing') e.preventDefault(); });

  // ---------- socket ----------
  socket.on('connect', function() {
    if (exit.isLeaving()) return;
    $('#myConn').hide();
    socket.emit('initPlayer', playerId);
    socket.emit('setRoom', { roomId: roomId, playerId: playerId });
    socket.emit('mystery_requestState', { roomId: roomId });
  });
  socket.on('disconnect', function() { $('#myConn').show(); });
  socket.on('mystery_state', render);
  socket.on('redirectToLobby', goLobby);
  socket.on('restartGame', goLobby);
  socket.on('gameStarting', function() { if (exit.isLeaving()) return; allowNavigation = true; window.location.href = '/game/' + roomId + '?playerId=' + playerId; });
  socket.on('kickedFromRoom', function(data) {
    if (exit.isLeaving()) return;
    allowNavigation = true;
    if (window.Swal) Swal.fire({ icon: 'error', title: 'ถูกเตะออกจากห้อง', text: (data && (data.reason || data.message)) || '', background: '#1d2026', color: '#fff' }).then(() => { window.location.href = '/rooms?playerId=' + playerId; });
    else window.location.href = '/rooms?playerId=' + playerId;
  });

  const chat = window.initChatPanel ? window.initChatPanel({ socket: socket, playerId: playerId, playerName: CFG.playerName || '' }) : null;
  (CFG.chatHistory || []).forEach(function(entry) { if (chat && chat.appendMessage) chat.appendMessage(entry, { silent: true }); });
  if (S && S.mode) render(S); else render({ mode: 'mystery', players: [] });
});

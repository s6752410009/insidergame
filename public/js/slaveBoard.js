(function (global) {
  'use strict';
  global.mountSlaveBoard = function ({ playerId, roomId, initial, canDebug = false }) {
    const $ = id => document.getElementById(id);
    const esc = t => String(t ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
    const titles = ['คิง', 'ควีน', 'รองสลาฟ', 'สลาฟ'];
    const roles = ['king', 'queen', 'commoner', 'slave'];
    // Public rank art only; rank 3 keeps the existing exchange rules.
    function roleIcon(role) {
      const art = {
        king: '<path fill="#ffda66" d="m11 24 12 9 9-17 9 17 12-9-5 27H16z"/><path fill="#fff0af" d="M29 7h6v5h5v5h-5v8h-6v-8h-5v-5h5z"/><path fill="#bd682b" d="M16 46h32v8H16z"/><path fill="#fbe7a4" d="M18 47h28v3H18z"/><path fill="#d84d47" d="m32 32 5 6-5 6-5-6z"/>',
        queen: '<path fill="#ffe9ac" d="m10 29 12 7 10-14 10 14 12-7-7 23H17z"/><circle fill="#fff8d9" cx="10" cy="26" r="4"/><circle fill="#fff8d9" cx="32" cy="17" r="5"/><circle fill="#fff8d9" cx="54" cy="26" r="4"/><path fill="#da557b" d="M32 44c-12-7-7-15 0-9 7-6 12 2 0 9"/><path stroke="#ba763b" stroke-width="4" d="M18 51h28"/>',
        commoner: '<path fill="#285857" stroke="#b0d5c3" stroke-width="2" d="M10 55c0-15 10-23 22-23s22 8 22 23z"/><path fill="#f6d0a0" d="M26 28h12v13l-6 6-6-6z"/><ellipse fill="#f6d0a0" cx="32" cy="23" rx="11" ry="14"/><path fill="#573e31" d="M21 24C15 7 38 1 44 18l-1 9-5-12c-3 7-12 7-17 9"/><path fill="#e4f0d6" d="m25 36 7 9-6 5-7-12zm14 0-7 9 6 5 7-12z"/>',
        slave: '<path fill="none" stroke="#f4d1a0" stroke-width="10" stroke-linecap="round" d="m9 15 11 12m35-12L44 27"/><g fill="#687f88" stroke="#d8e0da" stroke-width="3"><rect x="11" y="22" width="18" height="23" rx="7" transform="rotate(-25 20 33)"/><rect x="35" y="22" width="18" height="23" rx="7" transform="rotate(25 44 33)"/></g><path fill="none" stroke="#e5e3cf" stroke-width="4" stroke-linecap="round" d="m25 39 7 8 7-8"/><circle fill="#263d45" cx="19" cy="33" r="3"/><circle fill="#263d45" cx="45" cy="33" r="3"/>'
      };
      return '<svg class="sl-role-icon" viewBox="0 0 64 64" aria-hidden="true" focusable="false">' + (art[role] || art.commoner) + '</svg>';
    }
    function roleBadge(role, label) {
      return '<span class="sl-role-badge role-' + role + '" data-role="' + role + '" role="img" aria-label="' + esc(label) + '">' + roleIcon(role) + '</span>';
    }
    const socket = global.io(), guide = global.SlaveGuide;
    let state = initial, selected = new Set(), pending = false, last = null, handKey = '', pileKey = '', seatKey = '', warned = '';
    const audio = new global.SlaveAudio(soundLabel);
    let receiptKey = '', announcementTimer, exchangeTimer;
    $('slExchangeClose').onclick = () => { $('slExchangeNotice').hidden = true; };
    // มือถือ: กระดานพอดีจอเดียว — กติกา/บันทึก/ไพ่ที่แลก ย้ายจากใต้โต๊ะไปแผ่นล่าง เปิดจากปุ่ม ? บนแถบ
    // (ทุกขนาดจอ — ไม่แสดงตัวหนังสือกติกาบนกระดานถาวร)
    {
      const under = document.querySelector('.sl-under-table');
      if (under) { $('slInfoBody').appendChild(under); under.querySelector('details:not([id])')?.setAttribute('open', ''); }
    }
    $('slInfo').onclick = () => { if (!$('slInfoDialog').open) $('slInfoDialog').showModal(); };
    function roundFeedback(previous) {
      if (previous && state.matchComplete && !previous.matchComplete) {
        const winners = (state.matchStandings || []).filter(row => row.place === 1);
        const won = winners.some(row => row.playerId === playerId);
        audio.announce(won ? 'คุณชนะเกม!' : 'จบเกมแล้ว', won ? 'win' : 'end');
      } else if (previous && previous.round === state.round) {
        const placed = state.seats.filter(p => p.place && !previous.seats.find(old => old.playerId === p.playerId)?.place);
        if (placed.length) {
          const text = placed.sort((a, b) => a.place - b.place).map(p => (p.playerId === playerId ? 'คุณ' : p.name) + (p.place === 1 ? ' ชนะ เป็นคิง!' : ' ได้อันดับ ' + p.place + ' เป็น' + titles[p.place - 1] + (p.playerId === playerId ? ' รอบนี้คุณแพ้' : ''))).join(' · ');
          audio.announce(text, placed.some(p => p.place === 1) ? 'win' : 'end');
          $('slAnnouncement').textContent = text;
          $('slAnnouncement').hidden = state.phase === 'round-end';
          clearTimeout(announcementTimer);
          announcementTimer = setTimeout(() => { $('slAnnouncement').hidden = true; }, 4500);
        } else if (state.phase === 'round-end' && previous.phase !== 'round-end') audio.announce('จบรอบแล้ว ' + (state.seats.find(p => p.playerId === playerId)?.place === 1 ? 'คุณชนะ' : 'รอบนี้คุณแพ้'));
      }
      const receipt = state.self?.exchangeReceipt;
      const key = receipt ? state.round + ':' + JSON.stringify(receipt) : '';
      if (key !== receiptKey) {
        receiptKey = key;
        clearTimeout(exchangeTimer);
        $('slExchangeNotice').hidden = !receipt || ['round-end','finished'].includes(state.phase);
        $('slExchangeDetails').hidden = !receipt;
        if (receipt) {
          const partner = state.seats.find(p => p.playerId === receipt.partnerId);
          const html = '<p>แลกกับ ' + esc(partner?.name || 'ผู้เล่น') + '</p>' + [['sent', 'ส่งออก'], ['received', 'รับเข้า']].map(([kind, label]) => '<div class="sl-exchange-group ' + kind + '"><span>' + label + '</span><div class="sl-exchange-cards">' + receipt[kind].map((c, i) => card(c, false, i, receipt[kind].length)).join('') + '</div></div>').join('');
          $('slExchangeCards').innerHTML = html;
          $('slExchangeReceipt').innerHTML = html;
          exchangeTimer = setTimeout(() => { $('slExchangeNotice').hidden = true; }, 5500);
        }
      }
      if (['round-end','finished'].includes(state.phase)) { $('slExchangeNotice').hidden = true; clearTimeout(exchangeTimer); }
      if (['round-end','finished'].includes(state.phase) || (previous && state.round !== previous.round)) $('slAnnouncement').hidden = true;
    }
    function soundLabel() {
      $('slSound').textContent = '';
      $('slSound').setAttribute('aria-pressed', String(audio.enabled && audio.ready));
      $('slSound').title = audio.ready ? 'ปิดเสียงเกม' : 'เปิดเสียงเกม';
      $('slMusic').textContent = '';
      $('slMusic').setAttribute('aria-pressed', String(audio.music));
      $('slMusic').title = audio.music ? 'ปิดเพลงประกอบ' : 'เปิดเพลงประกอบ';
      $('slAudioHint').hidden = true;
    }
    // Retry on subsequent gestures as mobile browsers may interrupt a context after backgrounding.
    function gesture(e) { if (!e.target.closest('#slSound') && !audio.ready) audio.unlock(); }
    document.addEventListener('pointerdown', gesture);
    document.addEventListener('keydown', gesture);
    $('slSound').onclick = async () => {
      if (audio.ready) audio.setEnabled(false);
      else { audio.setEnabled(true); if (await audio.unlock()) audio.cue('preview'); }
      soundLabel();
    };
    $('slMusic').onclick = () => { audio.setMusic(!audio.music); if (audio.enabled) audio.unlock(); };
    soundLabel();
    let navigating = false;
    const tools = global.mountSlaveTools({ socket, playerId, roomId, getState: () => state, canDebug, audio, onLeaving: () => { navigating = true; } });
    // เล่นอีก/กลับห้อง ชุดเดียวกับทุกโหมด (public/js/endGame.js) — โชว์ตอนจบเกมที่ไม่ต่อเกมถัดไปเอง
    const endGame = global.EndGame ? global.EndGame.create({ socket, roomId, playerId, isLeaving: () => tools.isLeaving(), onNavigate: () => { navigating = true; } }) : null;
    let endActsKey = '';
    function card(c, button, index, count) {
      const tag = button ? 'button' : 'div';
      return '<' + tag + (button ? ' type="button" data-card="' + c.id + '" aria-label="' + esc(c.label) + '" aria-pressed="false"' : ' aria-label="' + esc(c.label) + '"') +
        ' class="sl-card ' + (c.red ? 'red' : '') + '" style="--i:' + index + ';--fan:' + (index - (count - 1) / 2) + '">' +
        (button ? '<span class="sl-card-guide" aria-hidden="true" hidden>↑</span>' : '') + '<span class="sl-corner">' + esc(c.rank) + '<small>' + esc(c.suit) + '</small></span><span class="sl-pip" aria-hidden="true">' + esc(c.suit) + '</span><span class="sl-corner bottom" aria-hidden="true">' + esc(c.rank) + '<small>' + esc(c.suit) + '</small></span></' + tag + '>';
    }
    function avatar(value) {
      const text = String(value || '♠');
      if (/^(https:\/\/|\/[^/])/.test(text)) return '<img src="' + esc(text) + '" alt="" referrerpolicy="no-referrer">';
      const portrait = { '👤': 'player', '👻': 'ghost', '🦊': 'fox', '🐼': 'panda' }[text];
      if (portrait) return '<span class="sl-portrait portrait-' + portrait + '"></span>';
      return global.PlayerAvatar ? global.PlayerAvatar.avatarArt(text) : esc(text);
    }
    // ---------- ประวัติ (แผ่นล่างร่วม) · ใหม่สุดอยู่บน · ภาพล้วน: อวาตาร์ + ไอคอน + ไพ่จิ๋ว ----------
    const hist = global.HistorySheet ? global.HistorySheet.mount({ button: '#slHistBtn', title: 'ประวัติ', onOpen: paintHistory }) : null;
    const PLACE_ICON = ['👑', '💎', '🪖', '⛓️'];
    function histCard(id) {
      const rank = ['3', '4', '5', '6', '7', '8', '9', '10', 'J', 'Q', 'K', 'A', '2'][Math.floor(id / 4)];
      const suit = ['♣', '♦', '♥', '♠'][id % 4];
      return '<span class="hs-card-mini' + (suit === '♦' || suit === '♥' ? ' is-red' : '') + '" aria-label="' + esc(rank + suit) + '">' + esc(rank) + '<i>' + suit + '</i></span>';
    }
    const HS = global.HistorySheet;
    function histWho(id) {
      const p = state.seats.find(x => x.playerId === id);
      return p ? HS.who('<span class="hs-av">' + avatar(p.avatar) + '</span>', p.name) : '';
    }
    function histRow(f) {
      const row = (ico, mid, end) => '<div class="hs-row' + (f.playerId === playerId ? ' is-self' : '') + '" data-kind="' + esc(f.kind) + '">' + histWho(f.playerId) +
        '<span class="hs-ico" aria-hidden="true">' + ico + '</span><span class="hs-mid">' + (mid || '') + '</span>' + (end || '') + '</div>';
      if (f.kind === 'play') return row('🃏', '<span class="hs-cards">' + f.cards.map(histCard).join('') + '</span>' + (f.cards.length > 1 ? '<small>×' + f.cards.length + '</small>' : ''));
      if (f.kind === 'pass') return row('⏭️', '', HS.tag('ผ่าน', 'muted'));
      if (f.kind === 'placed') return row(PLACE_ICON[f.place - 1] || '🏁', '', HS.tag('ที่ ' + f.place + (titles[f.place - 1] ? ' · ' + titles[f.place - 1] : ''), f.place <= 2 ? 'up' : 'down'));
      if (f.kind === 'pile-clear') return '<div class="hs-row" data-kind="pile-clear"><span class="hs-ico" aria-hidden="true">🧹</span><span class="hs-mid">' + HS.tag('ทุกคนผ่าน · เปิดกองใหม่', 'muted') + '</span></div>';
      if (f.kind === 'exchange') return (f.pairs || []).map(x => '<div class="hs-row' + (x.from === playerId || x.to === playerId ? ' is-self' : '') + '" data-kind="exchange">' + histWho(x.from) +
        '<span class="hs-ico" aria-hidden="true">⇄</span><span class="hs-mid">' + histWho(x.to) + '</span>' + HS.tag('แลก ' + x.count + ' ใบ', 'gold') + '</div>').join('') ||
        '<div class="hs-row" data-kind="exchange"><span class="hs-ico" aria-hidden="true">⇄</span><span class="hs-mid">' + HS.tag('แลกไพ่ครบ', 'gold') + '</span></div>';
      if (f.kind === 'round-start') return '<div class="hs-sep">🎴 รอบ ' + esc(f.round) + '</div>';
      if (f.kind === 'round-end') return '<div class="hs-row" data-kind="round-end"><span class="hs-ico" aria-hidden="true">🏁</span><span class="hs-mid">' + HS.tag('จบรอบ ' + f.round, 'gold') + '</span></div>';
      if (f.kind === 'left') return row('🚪', '', HS.tag('ออกจากห้อง', 'muted'));
      return '';
    }
    function paintHistory() {
      if (!hist || !hist.isOpen()) return;
      // ใหม่สุดอยู่บน · "เริ่มรอบ" ถูกเขียนก่อนแถวของรอบ → จัดกลุ่มให้หัวรอบอยู่เหนือแถวของรอบตัวเอง
      const groups = [];
      let cur = [];
      (state.feed || []).slice().reverse().forEach(f => {
        if (f.kind === 'round-start') { groups.push({ head: f, rows: cur }); cur = []; }
        else cur.push(f);
      });
      if (cur.length) groups.push({ head: null, rows: cur });
      const out = groups.map(g => (g.head ? histRow(g.head) : '') + g.rows.map(histRow).join('')).join('');
      hist.render(out || '<div class="hs-empty">ยังไม่มี</div>', true);
    }
    function seats() {
      const nextKey = JSON.stringify([state.phase, state.turnId, state.self?.exchangeCount, state.seats]);
      if (nextKey === seatKey) return;
      seatKey = nextKey;
      const selfIndex = state.seats.findIndex(p => p.playerId === playerId);
      const ordered = [...state.seats.slice(selfIndex), ...state.seats.slice(0, selfIndex)];
      const positions = ['self', 'left', 'top', 'right'];
      $('slSeats').innerHTML = ordered.map((p, i) => {
        const self = p.playerId === playerId && !global.ghostSpectator, turn = (p.playerId === state.turnId && state.phase === 'turn') || (self && Boolean(state.self?.exchangeCount));
        const label = p.place ? titles[p.place - 1] : p.passed ? 'ผ่านแล้ว' : turn ? (state.phase === 'exchange' ? 'เลือกไพ่คืน' : self ? 'ตาคุณ' : 'กำลังเล่น…') : !p.online && !p.isBot ? 'รอเชื่อมต่อ' : p.title || (p.isBot ? 'บอท' : 'พร้อมเล่น');
        const count = Math.max(0, Math.min(13, Number(p.count) || 0));
        const rank = p.place || titles.indexOf(p.title) + 1;
        const role = roles[rank - 1] || 'unranked';
        const backs = !self ? '<div class="sl-backs" data-card-count="' + count + '" style="--cards:' + count + '" aria-hidden="true">' + (count ? Array.from({ length: count }, (_, j) => '<i class="sl-back" style="--r:' + (j - (count - 1) / 2) * 2 + 'deg;--card-index:' + j + '"></i>').join('') : '<span class="sl-no-cards">หมดมือ</span>') + '</div>' : '';
        return '<div data-player-id="' + esc(p.playerId) + '" class="sl-seat seat-' + positions[i] + (turn ? ' turn' : '') + (p.passed ? ' passed' : '') + '"' + (turn ? ' aria-current="true"' : '') + '><div class="sl-avatar-wrap"><div class="sl-avatar" aria-hidden="true"><svg class="sl-avatar-timer" viewBox="0 0 100 100"><rect x="4" y="4" width="92" height="92" rx="25" pathLength="100"/></svg>' + avatar(p.avatar) + '</div>' + roleBadge(role, rank ? titles[rank - 1] : 'ยังไม่มีอันดับ') + '</div><div class="sl-seat-info"><div class="sl-name">' + esc(self ? 'คุณ · ' + p.name : p.name) + '</div><span class="sl-seat-label">' + '<span class="sl-seat-label-text">' + esc(label) + '</span>' + (self ? '' : '<span class="sl-seat-clock" role="timer" hidden></span>') + '</span>' + (self ? '' : '<span class="sl-count" aria-label="เหลือไพ่ ' + count + ' ใบ"><strong>' + count + '</strong> ใบ</span>') + '</div>' + backs + '</div>';
      }).join('');
    }
    function animate(el, name) {
      el.classList.remove(name); void el.offsetWidth; el.classList.add(name);
    }
    function render(next) {
      if (next.step < state.step) return;
      const changed = !last || next.step !== last.step || next.phase !== last.phase || next.round !== last.round;
      if (next.step !== state.step || next.phase !== state.phase) { selected.clear(); pending = false; }
      const previous = last;
      state = next;
      if (changed) {
        if (previous) {
          if (state.round !== previous.round) audio.cue('deal');
          else if (state.phase === 'round-end' && previous.phase !== 'round-end') { /* announced with placements below */ }
          else if (previous.phase === 'exchange' && state.phase === 'turn') audio.cue('exchange');
          else if (state.top && JSON.stringify(state.top) !== JSON.stringify(previous.top)) audio.cue('play');
          else if (!state.top && previous.top) audio.cue('clear');
          else if (state.seats.filter(p => p.passed).length > previous.seats.filter(p => p.passed).length) audio.cue('pass');
        }
        audio.turn(Boolean(state.canPlay || state.self?.exchangeCount), state.round + ':' + state.step);
        roundFeedback(previous);
        last = state;
      }
      $('slRound').textContent = state.continuous ? (state.sessionRound || state.round) + ' · ∞' : state.round + ' / ' + (state.maxRounds || 2);
      $('slRound').title = state.continuous ? 'เล่นวน · คงตำแหน่งเพื่อแลกไพ่รอบถัดไป' : 'จบเกมเมื่อครบ 2 รอบ';
      seats();
      const newPileKey = state.top ? state.top.playerId + ':' + state.top.cards.map(c => c.id).join(',') : '';
      if (newPileKey !== pileKey || !$('slPile').children.length) {
        $('slPile').innerHTML = state.top ? state.top.cards.map((c, i) => card(c, false, i, state.top.cards.length)).join('') : '<div class="sl-empty-pile" aria-hidden="true">♠</div>';
        const actor = state.seats.findIndex(p => p.playerId === state.top?.playerId), me = state.seats.findIndex(p => p.playerId === playerId);
        const from = (actor - me + 4) % 4;
        $('slPile').style.setProperty('--play-x', from === 1 ? '-80px' : from === 3 ? '80px' : '0px');
        $('slPile').style.setProperty('--play-y', from === 0 ? '60px' : from === 2 ? '-60px' : '0px');
        if (state.top && previous) animate($('slPile'), 'just-played');
        pileKey = newPileKey;
      }
      $('slPile').hidden = state.phase === 'exchange';
      $('slPileText').textContent = state.phase === 'exchange' ? 'เลือกคืนแล้ว ' + (state.exchangeProgress?.done || 0) + '/2 คน · แลกพร้อมกัน' : state.top ? (state.seats.find(p => p.playerId === state.top.playerId)?.name || '') + ' ลง' + guide.setName(state.top.cards) : state.openingRequired ? 'คนมี 3♣ ลงก่อน' : 'กองว่าง · ลงอะไรก็ได้';
      const hand = state.self?.hand || [], newHandKey = state.round + ':' + hand.map(c => c.id).join(',');
      if (newHandKey !== handKey) {
        $('slHand').classList.remove('dealing');
        $('slHand').innerHTML = hand.length ? hand.map((c, i) => card(c, true, i, hand.length)).join('') : '<div class="sl-hand-empty">' + (global.ghostSpectator ? 'Ghost · ไพ่ในมือถูกซ่อน' : 'หมดมือแล้ว · ลุ้นเพื่อนต่อได้เลย') + '</div>';
        if (!previous || previous.round !== state.round) animate($('slHand'), 'dealing');
        handKey = newHandKey;
      }
      const exchange = state.self?.exchangeCount || 0, actionable = Boolean(state.canPlay || exchange);
      const guiding = actionable && socket.connected && !pending;
      const advice = guide.analyze(state, selected), candidates = new Set(advice.candidates);
      const recommended = new Set(guiding ? guide.recommend(state, selected) : []);
      $('slHand').querySelectorAll('[data-card]').forEach(b => {
        const id = Number(b.dataset.card), on = selected.has(id), playable = guiding && candidates.has(id);
        b.classList.toggle('selected', on); b.setAttribute('aria-pressed', String(on));
        b.classList.toggle('just-received', Boolean(state.self?.exchangeReceipt?.received.some(c => c.id === id)));
        b.title = state.self?.exchangeReceipt?.received.some(c => c.id === id) ? 'รับเข้าจากการแลกไพ่' : '';
        b.classList.toggle('playable', Boolean(playable));
        b.classList.toggle('recommended', Boolean(playable && recommended.has(id)));
        b.dataset.recommended = String(Boolean(playable && recommended.has(id)));
        b.classList.toggle('unavailable', guiding && !playable && !on);
        b.querySelector('.sl-card-guide').hidden = !playable || on;
        b.classList.toggle('invalid-selection', on && advice.invalid);
        b.dataset.playable = String(Boolean(playable));
        b.setAttribute('aria-label', hand.find(c => c.id === id).label + (on ? ' · เลือกแล้ว แตะเพื่อยกเลิก' : guiding ? playable ? exchange ? ' · เลือกคืนได้' : recommended.has(id) ? ' · ชุดแนะนำ' : ' · เลือกต่อชุดที่ลงได้' : ' · ยังใช้กับชุดนี้ไม่ได้' : ''));
        b.setAttribute('aria-disabled', String(!guiding));
      });
      const turn = state.seats.find(p => p.playerId === state.turnId);
      const self = state.seats.find(p => p.playerId === playerId);
      const ownResult = (state.matchComplete ? state.matchStandings : state.standings)?.find(p => p.playerId === playerId);
      $('slPlayerZone').classList.toggle('is-your-turn', actionable);
      $('slStatus').textContent = state.matchComplete ? '🏁 จบเกม' : state.phase === 'finished' ? 'หยุดเล่นแล้ว' : state.phase === 'round-end' ? (state.continuous ? 'จบรอบ ' + (state.sessionRound || state.round) : 'จบรอบ 1 / 2') : state.phase === 'exchange' ? (exchange ? '↔ คืนไพ่ ' + selected.size + '/' + exchange : '↔ รอแลกไพ่') : state.canPlay ? '✦ ตาคุณ' : self?.passed ? '⏭ ผ่านแล้ว' : self?.place ? '♛ อันดับ ' + self.place : 'ตา ' + (turn?.name || 'ผู้เล่น');
      $('slHandMeta').textContent = '♣ ' + hand.length + (selected.size ? ' · ✓ ' + selected.size : '');
      $('slHandMeta').setAttribute('aria-label', 'ไพ่ ' + hand.length + ' ใบ เลือกแล้ว ' + selected.size + ' ใบ');
      const chosenCards = hand.filter(c => selected.has(c.id));
      $('slPlay').textContent = pending ? '…' : exchange ? 'แลก ' + selected.size + '/' + exchange : chosenCards.length ? 'ลง' + guide.setName(chosenCards) : 'ลงไพ่';
      const legal = advice.legal;
      $('slPlay').disabled = pending || !socket.connected || !actionable || !selected.size || !legal;
      $('slPass').disabled = pending || !socket.connected || !state.canPass;
      $('slClear').disabled = !selected.size || pending;
      $('slNext').hidden = !(state.phase === 'round-end' && state.isHost);
      $('slNext').disabled = pending || !socket.connected;
      $('slNext').textContent = '▶ เริ่มรอบ ' + (state.continuous ? (state.sessionRound || state.round) + 1 : 2);
      const ended = ['round-end', 'finished'].includes(state.phase);
      $('slActions').hidden = (state.phase === 'exchange' && !exchange) || (ended && !(state.phase === 'round-end' && state.isHost));
      if (ended) $('slHandMeta').textContent = ownResult ? 'อันดับ ' + ownResult.place : '';
      ['slPlay', 'slPass', 'slClear'].forEach(id => { $(id).hidden = ended; });
      $('slClear').hidden = ended || !selected.size;
      const mustPass = Boolean(state.canPlay && state.canPass && !state.legalMoves?.length);
      if (mustPass) $('slPlay').hidden = true;
      $('slPass').classList.toggle('primary', mustPass);
      $('slPass').textContent = 'ผ่าน';
      if (exchange) $('slPass').hidden = true;
      $('slHand').hidden = ended;
      $('slPlayArea').classList.toggle('is-round-end', ended);
      $('slActionHelp').classList.toggle('invalid', guiding && advice.invalid);
      $('slActionHelp').classList.toggle('ready', guiding && advice.legal);
      $('slActionHelp').textContent = guiding && advice.invalid ? advice.message : '';
      $('slActionHelp').hidden = !$('slActionHelp').textContent;
      $('slResults').hidden = !(state.phase === 'round-end' || state.matchComplete);
      $('slResultEmblem').innerHTML = ownResult ? roleBadge(roles[ownResult.place - 1], ownResult.title) : '';
      $('slResultTitle').textContent = state.matchComplete ? (ownResult?.place === 1 ? (state.matchStandings.filter(row => row.place === 1).length > 1 ? 'ชนะร่วม!' : 'ชนะเกม!') : 'จบเกม') : ownResult ? ownResult.title + (state.continuous ? '' : ' · +' + (5-ownResult.place)) : 'จบรอบ 1';
      $('slRecordStatus').hidden = !state.matchComplete && !(state.continuous && state.phase === 'round-end');
      $('slRecordStatus').textContent = state.debugUsed ? '/m · ไม่นับสถิติ' : state.resultRecorded ? '✓ บันทึกแล้ว' + (state.ranked ? ' · 🏆' : ' · 🤖') : 'กำลังบันทึก…';
      $('slRecordStatus').title = state.ranked ? (state.continuous ? 'บันทึกผลรอบนี้แล้ว' : 'บันทึกประวัติและอันดับหนึ่งเกมแล้ว') : 'เล่นกับบอท เก็บประวัติแต่ไม่นับอันดับ';
      $('slRanks').innerHTML = (state.continuous ? state.standings || [] : state.matchStandings || []).map(p => '<div class="sl-rank role-' + roles[p.place - 1] + (p.playerId === playerId ? ' is-self' : '') + '">' + roleBadge(roles[p.place - 1], p.title) + '<span class="sl-rank-place" aria-label="อันดับ ' + p.place + '">' + p.place + '</span><div class="sl-rank-person"><div class="sl-name">' + esc(p.name) + (p.playerId === playerId ? ' (คุณ)' : '') + '</div><small class="sl-score-breakdown">' + (state.continuous ? esc(p.title) : p.roundScores.join(' + ')) + '</small></div><strong class="sl-score" aria-label="' + (state.continuous ? p.place : p.score) + (state.continuous ? ' อันดับ' : ' คะแนน') + '">' + (state.continuous ? '' : p.score) + '</strong></div>').join('');
      const endActs = !!(endGame && state.matchComplete && !state.nextMatchAt);
      const actsKey = endActs ? (state.isHost ? 'host' : 'guest') : '';
      if (actsKey !== endActsKey) { endActsKey = actsKey; $('slEndActs').innerHTML = endActs ? endGame.buttons({ host: !!state.isHost }) : ''; }
      $('slEndActs').hidden = !endActs;
      paintHistory();
      layoutHand(); tick(); tools.onState();
    }
    $('slHand').onclick = e => {
      const b = e.target.closest('[data-card]');
      if (!b || pending || !socket.connected || (!state.canPlay && !state.self?.exchangeCount)) return;
      const id = Number(b.dataset.card);
      selected = guide.select(state, selected, id);
      audio.cue('select'); render(state);
    };
    function command(event) {
      if (pending || !socket.connected) return;
      pending = true; $('slError').textContent = ''; render(state);
      socket.timeout(8000).emit(event, { roomId, step: state.step, cardIds: [...selected] }, (err, res) => {
        pending = false;
        if (err || !res?.success) {
          $('slError').textContent = err ? 'เชื่อมต่อไม่สำเร็จ กำลังขอสถานะใหม่' : res?.error || 'ทำรายการไม่สำเร็จ';
          socket.emit('slave_requestState', { roomId });
        }
        render(state);
      });
    }
    $('slPlay').onclick = () => command(state.phase === 'exchange' ? 'slave_exchange' : 'slave_play');
    $('slPass').onclick = () => command('slave_pass');
    $('slNext').onclick = () => command('slave_nextRound');
    $('slClear').onclick = () => { selected.clear(); render(state); };
    function bind() { if (navigating || tools.isLeaving()) return; socket.emit('initPlayer', playerId); socket.emit('setRoom', { roomId, playerId }); socket.emit('slave_requestState', { roomId }); tools.requestHistory(); }
    socket.on('connect', () => { $('slConnection').textContent = ''; pending = false; bind(); render(state); });
    socket.on('disconnect', () => { $('slConnection').textContent = 'กำลังเชื่อมต่อกลับ…'; pending = false; render(state); });
    socket.on('slaveState', render);
    document.addEventListener('visibilitychange', () => { if (!document.hidden && socket.connected) bind(); });
    ['redirectToLobby', 'restartGame'].forEach(event => socket.on(event, () => { navigating = true; location.href = '/room/' + roomId + '?playerId=' + encodeURIComponent(playerId); }));
    socket.on('kickedFromRoom', data => {
      if (navigating || tools.isLeaving()) return;
      navigating = true;
      document.querySelectorAll('dialog[open]').forEach(dialog => dialog.close()); // กล่องของเกมอยู่บนสุดเสมอ จะบังเหตุผล
      global.Swal.fire({ icon: 'error', title: 'ถูกเตะออกจากห้อง', text: data?.message || '', background: '#1d2433', color: '#fff' })
        .then(() => { location.href = '/rooms'; });
    });
    function layoutHand() {
      const count = state.self?.hand?.length || 0;
      if (!count || $('slHand').hidden) return;
      const width = Math.max(160, $('slHand').clientWidth-16);
      const cardWidth = Math.min(88, Math.max(54, width/7));
      const step = count > 1 ? Math.min(cardWidth+6, (width-cardWidth)/(count-1)) : 0;
      $('slHand').style.setProperty('--hand-card-width', cardWidth+'px');
      $('slHand').style.setProperty('--hand-card-height', Math.round(cardWidth*1.42)+'px');
      $('slHand').style.setProperty('--hand-step', step+'px');
    }
    if (global.ResizeObserver) new ResizeObserver(layoutHand).observe($('slHand'));
    global.addEventListener('resize', layoutHand);
    function tick() {
      const transitionAt = state.matchComplete ? (state.nextMatchAt || state.returnLobbyAt) : state.roundAdvanceAt;
      if (transitionAt) {
        const seconds = Math.max(0, Math.ceil((transitionAt-Date.now())/1000));
        $('slResultNext').textContent = (state.nextMatchAt ? '↻ เกมถัดไป' : state.matchComplete ? '🏠 กลับห้องใน' : '▶ เริ่มรอบ ' + (state.continuous ? (state.sessionRound || state.round)+1 : 2)) + (state.matchComplete && !state.nextMatchAt ? ' ' : ' ใน ') + seconds + ' วิ';
        $('slResultNext').setAttribute('aria-label', (state.nextMatchAt ? 'เริ่มเกมถัดไปใน ' : state.matchComplete ? 'กลับห้องรอใน ' : state.continuous ? 'เริ่มรอบถัดไปใน ' : 'เริ่มรอบสองใน ') + seconds + ' วินาที');
      } else $('slResultNext').textContent = '';
      const remaining = state.phaseEndsAt ? Math.max(0, Math.ceil((state.phaseEndsAt - Date.now()) / 1000)) : 0;
      const timingPhase = ['turn', 'exchange'].includes(state.phase);
      const timed = Boolean(timingPhase && state.phaseEndsAt);
      const shown = Math.min(remaining, state.phase === 'exchange' ? 60 : 30);
      const active = Boolean(state.canPlay || state.self?.exchangeCount);
      const ownSeat = state.seats.find(p => p.playerId === playerId);
      const clockText = timed ? remaining > 0 ? (active ? 'เหลือ ' : state.phase === 'exchange' ? 'แลกไพ่ ' : 'ตานี้ ') + shown + ' วิ' : 'หมดเวลา · รอระบบ' : timingPhase ? 'ไม่จับเวลา' : '';
      $('slClock').textContent = clockText;
      $('slHandClock').textContent = clockText ? (timed && remaining === 0 ? 'รอระบบ' : clockText) : '';
      $('slClock').hidden = !timingPhase;
      const urgent = timed && remaining <= 5;
      const ownUrgent = Boolean(active && !ownSeat?.isBot && urgent);
      $('slClock').classList.toggle('urgent', ownUrgent);
      $('slStatus').closest('.sl-status-row').classList.toggle('is-urgent', ownUrgent);
      $('slTurnTrack').hidden = !active || !timed;
      $('slTurnTrack').classList.toggle('urgent', ownUrgent);
      $('slTurnTrack').style.setProperty('--remaining', Math.min(1, remaining / (state.phase === 'exchange' ? 60 : 30)));
      $('slSeats').style.setProperty('--turn-remaining', Math.min(1, remaining / (state.phase === 'exchange' ? 60 : 30)));
      $('slSeats').classList.toggle('urgent', Boolean(urgent));
      $('slSeats').querySelectorAll('.sl-seat-clock').forEach(clock => {
        const seat = clock.closest('[data-player-id]');
        const current = state.phase === 'turn' && seat.dataset.playerId === state.turnId;
        clock.hidden = !current;
        clock.textContent = !current ? '' : !timed ? 'ไม่จับเวลา' : remaining > 0 ? shown + ' วิ' : 'รอระบบ';
        clock.setAttribute('aria-label', current ? !timed ? 'ไม่จับเวลา' : remaining > 0 ? 'เหลือเวลา ' + shown + ' วินาที' : 'หมดเวลา กำลังรอระบบ' : '');
        clock.classList.toggle('urgent', Boolean(current && urgent));
      });
      const warningKey = state.round + ':' + state.step + ':' + remaining;
      if (ownUrgent && remaining > 0 && warningKey !== warned) { warned = warningKey; audio.cue('warning'); }
    }
    setInterval(tick, 250);
    render(initial);
  };
})(window);

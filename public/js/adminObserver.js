(function () {
  'use strict';
  const roomId = document.querySelector('script[data-room-id]').dataset.roomId;
  const $ = id => document.getElementById(id), socket = window.io();
  let busy = false, debugStep = null, chatKey = '', snapshot = null, ended = false, stateText = '', lastSlave = null;
  const names = new Map();

  function plain(value) { const t = document.createElement('textarea'); t.innerHTML = String(value ?? ''); return t.value; }
  function el(tag, cls, text) { const node = document.createElement(tag); if (cls) node.className = cls; if (text !== undefined) node.textContent = text; return node; }
  function clock(ts) {
    if (typeof ts === 'string' && !/^\d{4}-/.test(ts)) return ts; // แชทบางแบบเก็บเวลาเป็นข้อความ "14:05" อยู่แล้ว
    const d = new Date(ts || Date.now());
    return Number.isNaN(d.getTime()) ? '' : d.toLocaleTimeString('th-TH', { hour12:false });
  }
  function withNames(text) {
    // แทน playerId ด้วยชื่อ ให้อ่านข้อมูลดิบ/เหตุการณ์ได้ง่าย
    let out = String(text);
    names.forEach((name, id) => { if (id && id.length > 6) out = out.split(id).join(name + '‹' + id.slice(0, 4) + '›'); });
    return out;
  }
  function setLive(on) { $('observerLive').classList.toggle('is-live', on); }

  function renderPlayers(players, slave) {
    const body = $('observerPlayers');
    $('observerCount').textContent = players.length + ' คน';
    if (!players.length) {
      const tr = el('tr'), td = el('td', 'ao-empty', 'ยังไม่มีผู้เล่น'); td.colSpan = 5; tr.append(td); body.replaceChildren(tr); return;
    }
    body.replaceChildren(...players.map(p => {
      const tr = el('tr'); if (p.alive === false) tr.className = 'is-dead';
      const seat = slave?.seats?.find(s => s.playerId === p.playerId);
      const nameCell = el('td'), wrap = el('div', 'ao-name'), dot = el('span', 'ao-dot');
      if (p.color) dot.style.background = p.color;
      const label = el('span', null, plain(p.name));
      label.append(el('span', 'ao-sub', [p.isHost ? 'หัวห้อง' : '', p.online ? 'ออนไลน์' : 'ออฟไลน์', slave?.turnId === p.playerId ? 'กำลังเล่น' : ''].filter(Boolean).join(' · ')));
      wrap.append(dot, label); nameCell.append(wrap);
      const roleCell = el('td'); if (p.role) roleCell.append(el('span', 'ao-chip ao-chip-role', plain(p.role))); else roleCell.textContent = '–';
      const teamCell = el('td'); if (p.team) teamCell.append(el('span', 'ao-chip ao-chip-team', plain(p.team))); else teamCell.textContent = '–';
      const stateCell = el('td');
      if (p.alive === false) stateCell.append(el('span', 'ao-chip ao-chip-dead', 'ตายแล้ว'));
      else if (p.alive === true) stateCell.append(el('span', 'ao-chip ao-chip-alive', 'ยังอยู่'));
      if (!p.online) stateCell.append(' ', el('span', 'ao-chip ao-chip-off', 'หลุด'));
      if (!stateCell.childNodes.length) stateCell.textContent = '–';
      const detailCell = el('td'), list = el('div', 'ao-details-list');
      const details = { ...(p.details || {}) };
      if (seat) { if (seat.count !== undefined) details['ไพ่'] = seat.count; if (seat.place) details['อันดับ'] = seat.place; }
      Object.entries(details).slice(0, 14).forEach(([key, value]) => {
        if (value === null || value === '' || value === false || value === 0 || (Array.isArray(value) && !value.length)) return;
        if (p.role && String(value).toLowerCase() === String(p.role).toLowerCase()) return;
        const kv = el('span', 'ao-kv'); kv.append(el('b', null, key + ': '), withNames(Array.isArray(value) ? value.join(', ') : value));
        list.append(kv);
      });
      detailCell.append(list.childNodes.length ? list : document.createTextNode('–'));
      [[roleCell, 'บทบาท'], [teamCell, 'ฝ่าย'], [stateCell, 'สถานะ'], [detailCell, 'รายละเอียด']].forEach(([cell, text]) => { cell.dataset.label = text; });
      tr.append(nameCell, roleCell, teamCell, stateCell, detailCell);
      return tr;
    }));
  }

  function renderState() {
    const filter = $('observerStateFilter').value.trim().toLowerCase();
    if (!filter) { $('observerState').textContent = stateText; return; }
    $('observerState').textContent = stateText.split('\n').filter(line => line.toLowerCase().includes(filter)).join('\n') || 'ไม่พบ "' + filter + '"';
  }

  function tickTimer() {
    if (!snapshot?.endsAt) { $('sumTimer').textContent = '–'; return; }
    const left = Math.max(0, Math.round((snapshot.endsAt - Date.now()) / 1000));
    $('sumTimer').textContent = Math.floor(left / 60) + ':' + String(left % 60).padStart(2, '0');
  }

  function render(snap, slave) {
    snapshot = snap;
    names.clear(); snap.players.forEach(p => names.set(p.playerId, plain(p.name)));
    $('sumMode').textContent = plain(snap.gameModeLabel || snap.gameMode || '–');
    $('sumPhase').textContent = plain(snap.phase || (snap.inProgress ? 'กำลังเล่น' : 'รอผู้เล่น'));
    $('sumRound').textContent = snap.round ? String(snap.round) : '–';
    $('sumWord').textContent = snap.word ? plain(snap.word) : '–';
    tickTimer();
    renderBoard(snap);
    renderPlayers(snap.players, slave);
    $('observerSlaveNote').hidden = !snap.slaveHandsHidden;
    const historyEl = $('observerHistory'), atBottom = historyEl.scrollHeight - historyEl.scrollTop - historyEl.clientHeight < 40;
    historyEl.replaceChildren(...(snap.history.length ? snap.history : ['ยังไม่มีเหตุการณ์']).map(line => el('li', null, withNames(plain(line)))));
    if (atBottom) historyEl.scrollTop = historyEl.scrollHeight;
    stateText = withNames(JSON.stringify(snap.state, null, 2));
    if ($('observerStateBox').open) renderState();
  }

  function renderChat(rows) {
    const key = JSON.stringify(rows.slice(-100));
    if (key === chatKey) return;
    chatKey = key;
    const box = $('observerChat'), atBottom = box.scrollHeight - box.scrollTop - box.clientHeight < 60;
    box.replaceChildren(...rows.slice(-100).map(m => { const li = el('li'); li.append(el('time', null, clock(m.timestamp || m.at || m.time)), plain(m.displayName || m.playerName) + ': ' + plain(m.message)); return li; }));
    if (atBottom) box.scrollTop = box.scrollHeight;
  }

  function logEvent(event, payload) {
    const box = $('observerEvents');
    let preview = '';
    try { preview = payload === undefined ? '' : JSON.stringify(payload); } catch (_) { preview = '[ข้อมูลอ่านไม่ได้]'; }
    if (preview.length > 160) preview = preview.slice(0, 160) + '…';
    const li = el('li'); li.append(el('time', null, clock()), el('strong', null, event), ' ' + withNames(preview));
    box.prepend(li);
    while (box.childNodes.length > 80) box.lastChild.remove();
  }

  // ---------- กระดานจริง ----------
  let viewId = null, boardKey = '', viewsKey = '', expectedLoads = 0, reloadTimer = null, lastReload = 0;
  function loadBoard() {
    if (!viewId || ended) return;
    expectedLoads += 1; lastReload = Date.now();
    $('observerBoard').src = '/admin/watch/' + encodeURIComponent(roomId) + '/' + encodeURIComponent(viewId) + '?t=' + lastReload;
  }
  function reloadSoon() {
    if (reloadTimer || ended) return;
    reloadTimer = setTimeout(() => { reloadTimer = null; loadBoard(); }, Math.max(600, 2500 - (Date.now() - lastReload)));
  }
  function renderBoard(snap) {
    if (!snap.players.some(p => p.playerId === viewId)) viewId = (snap.players.find(p => p.online) || snap.players[0])?.playerId || null;
    const slave = snap.gameMode === 'slave';
    const vk = JSON.stringify([viewId, slave, snap.players.map(p => [p.playerId, p.name])]);
    if (vk !== viewsKey) {
      viewsKey = vk;
      $('observerViews').replaceChildren(...(slave ? [el('span', 'ao-views-label', 'ทั้งโต๊ะ (ซ่อนไพ่ในมือ)')] : snap.players.map(p => {
        const button = el('button', 'ao-view', plain(p.name)); button.type = 'button';
        button.setAttribute('aria-pressed', String(p.playerId === viewId));
        button.onclick = () => { viewId = p.playerId; renderBoard(snapshot); };
        return button;
      })));
    }
    const key = [snap.gameMode, snap.status, slave ? 'table' : viewId].join('|');
    if (key !== boardKey) { boardKey = key; loadBoard(); }
  }
  // กระดานพยายามเปลี่ยนหน้าเอง (ปุ่มออก/เริ่มเกมใหม่) → ดึงกลับมาที่กระดาน
  $('observerBoard').addEventListener('load', () => { if (expectedLoads > 0) expectedLoads -= 1; else reloadSoon(); });
  window.addEventListener('message', event => {
    if (event.source !== $('observerBoard').contentWindow || event.data?.source !== 'ghost-board') return;
    reloadSoon();
  });

  function refresh() {
    if (!socket.connected || busy || ended) return;
    busy = true;
    socket.timeout(5000).emit('admin_observeRoom', { roomId }, (error, result) => {
      busy = false;
      if (error || !result?.success) { setLive(false); $('observerStatus').textContent = result?.error || 'เชื่อมต่อไม่สำเร็จ กำลังลองใหม่'; return; }
      setLive(true);
      lastSlave = result.slave;
      $('observerStatus').textContent = 'กำลังดูสดแบบ Ghost · ผู้เล่น ' + result.room.totalPlayerCount + '/' + result.room.settings.maxPlayers + ' · อัปเดตอัตโนมัติเมื่อมีอะไรเปลี่ยน';
      if (result.snapshot) render(result.snapshot, result.slave);
      $('observerPile').textContent = result.slave?.top ? 'กองกลาง: ' + result.slave.top.cards.map(c => c.label).join(' ') : '';
      renderChat(result.chat || []);
      if (result.slave && debugStep !== null && debugStep !== result.slave.step) { $('observerDebug').hidden = true; debugStep = null; }
    });
  }

  socket.on('connect', refresh);
  socket.on('disconnect', () => { setLive(false); $('observerStatus').textContent = 'หลุดการเชื่อมต่อ กำลังเชื่อมต่อกลับ…'; });
  socket.on('admin_observerState', snap => {
    if (snap?.roomId !== roomId) return;
    render(snap, lastSlave);
    // กองกลาง/เทิร์นสลาฟมาจาก payload ของสลาฟ → ดึงใหม่เมื่อสถานะเปลี่ยน
    if (snap.gameMode === 'slave') refresh();
  });
  socket.on('admin_observerEnded', info => {
    ended = true; setLive(false);
    $('observerStatus').textContent = 'หยุดดูแล้ว: ' + plain(info?.reason || '');
  });
  socket.on('newMessage', refresh);
  socket.on('roomUpdate', refresh);
  socket.on('roomClosed', () => { ended = true; setLive(false); $('observerStatus').textContent = 'ห้องปิดแล้ว'; });
  socket.onAny((event, payload) => { if (event !== 'admin_observerState') logEvent(event, payload); });

  $('observerEventsClear').onclick = () => $('observerEvents').replaceChildren();
  $('observerStateFilter').oninput = renderState;
  $('observerStateBox').addEventListener('toggle', () => { if ($('observerStateBox').open) renderState(); });

  $('observerForm').onsubmit = event => {
    event.preventDefault();
    const message = $('observerInput').value.trim();
    if (!message || !socket.connected) return;
    const button = $('observerForm').querySelector('button'); button.disabled = true;
    socket.timeout(5000).emit('admin_observerMessage', { roomId, message }, (error, result) => {
      button.disabled = false;
      $('observerError').textContent = error ? 'ส่งไม่สำเร็จ ลองใหม่อีกครั้ง' : result?.success ? '' : result?.error || 'ส่งไม่สำเร็จ';
      if (!error && result?.success) {
        $('observerInput').value = '';
        if (result.debug) {
          debugStep = result.debug.step;
          $('observerDebug').hidden = false; $('observerDebug').open = true;
          $('observerHands').replaceChildren(...result.debug.hands.map(p => el('p', null, p.name + ': ' + p.cards.map(c => c.label).join(' '))));
        }
        refresh();
      }
    });
  };
  setInterval(tickTimer, 1000);
  setInterval(refresh, 15000); // สำรองเผื่อ push หลุด
})();

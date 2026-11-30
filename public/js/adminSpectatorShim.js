/* โหลดก่อนทุกสคริปต์ของกระดาน: ใช้เฉพาะหน้า Ghost ที่อยู่ใน iframe sandbox */
(function () {
  'use strict';
  var token = document.currentScript.dataset.spectatorToken;
  window.ghostSpectator = true;
  function memoryStorage() {
    var data = Object.create(null);
    return { getItem: function (k) { return k in data ? data[k] : null; }, setItem: function (k, v) { data[k] = String(v); },
      removeItem: function (k) { delete data[k]; }, clear: function () { data = Object.create(null); },
      key: function (i) { return Object.keys(data)[i] || null; }, get length() { return Object.keys(data).length; } };
  }
  ['localStorage', 'sessionStorage'].forEach(function (name) { Object.defineProperty(window, name, { configurable: true, value: memoryStorage() }); });
  try { void document.cookie; } catch (e) { Object.defineProperty(document, 'cookie', { configurable: true, get: function () { return ''; }, set: function () {} }); }
  // sandbox อ่าน serviceWorker แล้ว throw → ทำให้เหมือนเบราว์เซอร์ที่ไม่รองรับ
  try { delete Navigator.prototype.serviceWorker; } catch (e) {}
  function tell(type, extra) { parent.postMessage(Object.assign({ source: 'ghost-board', type: type }, extra || {}), '*'); }
  // event ที่ปกติพาผู้เล่นเปลี่ยนหน้า → ให้หน้า Ghost โหลดกระดานใหม่แทน
  var NAV = ['gameStarting', 'redirectToLobby', 'restartGame', 'roomClosed', 'kickedFromRoom', 'kicked', 'banned', 'playerDeleted'];
  window.installSpectatorSocket = function () {
    var real = window.io, socket = null;
    window.io = function () {
      if (socket) return socket;
      socket = real({ auth: { spectatorToken: token }, transports: ['websocket'], reconnection: true, reconnectionAttempts: Infinity });
      var on = socket.on.bind(socket);
      NAV.forEach(function (name) { on(name, function () { tell('reload', { event: name }); }); });
      on('spectatorEnded', function (info) { tell('ended', { reason: info && info.reason }); });
      var listen = function (method) {
        var base = socket[method].bind(socket);
        socket[method] = function (name, fn) { return NAV.indexOf(name) >= 0 ? socket : base(name, fn); };
      };
      ['on', 'once', 'addEventListener'].forEach(function (m) { if (socket[m]) listen(m); });
      socket.emit = function () { return socket; };      // อ่านอย่างเดียว: ไม่ส่งอะไรออก
      socket.timeout = function () { return socket; };
      socket.emitWithAck = function () { return new Promise(function () {}); };
      return socket;
    };
    window.io.connect = window.io;
  };
})();

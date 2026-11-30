(function () {
  'use strict';
  var list = document.getElementById('homeOnlineList'), count = document.getElementById('homeOnlineCount');
  if (!list || !count) return;
  function load() {
    if (document.hidden) return;
    fetch('/api/online').then(function (r) { if (!r.ok) throw new Error(r.status); return r.json(); }).then(function (data) {
      count.textContent = data.count.toLocaleString('th-TH') + ' คน';
      list.replaceChildren.apply(list, data.players.map(function (p) {
        var li = document.createElement('li'), button = document.createElement('button'), name = document.createElement('span');
        button.type = 'button';
        button.innerHTML = window.PlayerAvatar.render(p, { size: 44 });
        name.className = 'home-online-name'; name.textContent = p.playerName; button.title = p.playerName;
        button.appendChild(name);
        button.onclick = function () { window.PlayerProfile.show(p.playerId); };
        li.appendChild(button); return li;
      }));
      if (data.count > data.players.length) {
        var more = document.createElement('li'); more.className = 'home-online-more';
        more.textContent = '+' + (data.count - data.players.length); list.appendChild(more);
      }
    }).catch(function () { if (!list.children.length) count.textContent = '–'; });
  }
  load();
  setTimeout(load, 2500); // หลัง socket ต่อเสร็จ จะได้นับตัวเองด้วย
  setInterval(load, 15000);
  document.addEventListener('visibilitychange', load);
})();

/** ศึกปากซอย — /m ของแอดมินเว็บ (โหลดเฉพาะแอดมิน, server ตรวจสิทธิ์ซ้ำทุกคำสั่ง, ใช้ในเกมแล้วรอบนั้นไม่ถูกบันทึก) */
(function () {
    'use strict';
    const C = window.SoiCore, D = window.SoiDefs, S = window.SoiStages, UI = window.SoiUI, St = window.SoiStore, Play = window.SoiPlay, icon = window.SoiArt.icon;
    const foes = D.ENEMY_IDS.concat(D.BOSS_IDS), opt = list => list.map(x => `<option value="${x[0]}">${x[1]}</option>`).join(''), btn = (m, t, n) => `<button type="button" class="so-btn so-btn--tonal" data-go="adm" data-m="${m}"${n === undefined ? '' : ` data-n="${n}"`}>${t}</button>`;
    let pausedByMe = false;
    const back = () => { if (pausedByMe) { pausedByMe = false; Play.resume(); } };
    /** ผีที่จะออกต่อไปของด่าน */
    function next(g) {
        const list = (g.stage.spawns || []).filter(x => x.at >= g.stageTick).slice(0, 8);
        return list.map(x => `<li><img src="${window.SoiArt.cardUrl(x.type, D.BOSSES[x.type] ? 'p1' : 'base')}" alt=""><span>${(D.ENEMIES[x.type] || D.BOSSES[x.type]).title}</span><b>${Math.ceil((x.at - g.stageTick) / C.HZ)} วิ</b></li>`).join('') || '<li><span>ไม่มีในคิวแล้ว</span></li>';
    }
    function open() {
        const g = Play.game, live = g && !g.over && !g.offer; if (g && !live) { UI.snack('ใช้ตอนนี้ไม่ได้'); return; }
        if (live && Play.state === 'run') { Play.pause(true); pausedByMe = true; }
        const un = St.data().debugUnlock;
        UI.sheet(`<div class="so-sheethead"><h2>/m แอดมิน</h2><button type="button" class="so-iconbtn" data-go="close" aria-label="ปิด">${icon('close', 22)}</button></div>
            <p class="so-tip">ใช้คำสั่งในสนามแล้ว รอบนั้นไม่ถูกบันทึก</p>
            <div class="so-admgrid">${btn(un ? 'lock' : 'unlock', un ? 'ล็อกกลับ' : 'ปลดล็อกทุกด่าน')}${live ? btn('money', 'เงินเต็ม') + btn('charge', 'ท่าเต็มทุกใบ') + btn('killall', 'ล้างผี') + btn('freeze', g.frozen ? 'เลิกหยุดผี' : 'หยุดผี') + btn('skip', 'ข้าม 15 วิ', 15) + btn('skip', 'ข้าม 60 วิ', 60) + btn('bosshp', 'บอสเหลือ 10%', 10) + btn('win', 'ชนะเลย') : ''}</div>
            ${live ? `<div class="so-admrow"><select id="soAFoe" aria-label="ผี">${opt(foes.map((id, i) => [i, (D.ENEMIES[id] || D.BOSSES[id]).title]))}</select><select id="soALane" aria-label="เลน">${opt(g.lanes > 1 ? [[0, 'ถนน'], [1, 'หลังคา']] : [[0, 'ถนน']])}</select>${btn('spawn', 'ปล่อย')}</div>
            <div class="so-admrow"><select id="soARelic" aria-label="ของขลัง">${opt(D.RELIC_IDS.map((id, i) => [i, D.RELICS[id].title]))}</select>${btn('relic', 'รับ')}</div><h3>ผีที่กำลังมา</h3><ol class="so-admlist">${next(g)}</ol>` : '<p>เข้าเล่นด่านก่อน จะมีคำสั่งในสนามเพิ่ม</p>'}`, { onClose: back });
        if (live) St.debug('reveal', g.stageId || g.mode);
    }
    const ACT = { money: 'dbgMoney', killall: 'dbgKill', freeze: 'dbgFreeze', skip: 'dbgSkip', bosshp: 'dbgBoss', win: 'dbgWin', spawn: 'dbgSpawn', relic: 'dbgRelic', charge: 'dbgCharge' };
    UI.actions.adm = async function (b, x) {
        const val = id => Number(document.getElementById(id).value), g = Play.game;
        const arg = x.m === 'spawn' ? val('soAFoe') + 100 * val('soALane') : x.m === 'relic' ? val('soARelic') : Number(x.n) || 0, detail = x.m === 'spawn' ? foes[arg % 100] : x.m === 'relic' ? D.RELIC_IDS[arg] : String(x.n || '');
        const error = await St.debug(x.m, detail); if (error) { UI.snack(error); return; } // server อนุญาตก่อนเท่านั้น
        if (!ACT[x.m]) { UI.snack('ทำแล้ว'); open(); return; }
        if (g !== Play.game || !g || g.over) return;
        const ok = C.act(g, ACT[x.m], arg); if (!ok) { UI.snack('ใช้ตอนนี้ไม่ได้'); return; }
        document.getElementById('soDebugTag').hidden = false; St.saveRun(null); UI.closeSheet(); Play.refresh();
    };
    document.getElementById('soMBtn').addEventListener('click', open);
    const hub = document.createElement('button'); hub.type = 'button'; hub.className = 'so-iconbtn so-m'; hub.id = 'soMHub'; hub.textContent = '/m'; hub.setAttribute('aria-label', 'เครื่องมือแอดมิน'); hub.addEventListener('click', open); document.querySelector('.so-top').insertBefore(hub, document.getElementById('soSound'));
    let typed = ''; document.addEventListener('keydown', e => { if (/input|select|textarea/i.test(e.target.tagName)) return; typed = (typed + e.key).slice(-2); if (typed === '/m') { typed = ''; open(); } });
    void S;
})();

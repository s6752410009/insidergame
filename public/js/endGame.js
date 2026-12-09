/*
 * EndGame — ปุ่ม "เล่นอีก" (หัวห้อง) / "กลับห้อง" (ทุกคน) + หน้าจบเกมแบบโพเดียม ใช้ร่วมทุกโหมด
 * แบบอย่าง: โพเดียมโต๊ะเต๋า/ดัมมี่/เศรษฐี (Material Design 3, https://m3.material.io, Apache-2.0)
 * server: socket `endgame_rematch` / `endgame_backToRoom` (games/endgame.js)
 *
 *   const eg = EndGame.create({ socket, roomId, playerId,
 *     isLeaving: () => exit.isLeaving(),          // กำลังออกจากห้อง = ไม่ย้ายหน้า
 *     onNavigate: () => { allowNavigation = true; } });
 *   // ปุ่มไหนก็ได้ที่มี data-eg="again" / data-eg="back" จะทำงานเหมือนกันทุกโหมด
 *   html += eg.buttons({ host: isRoomAdmin });
 *   // หน้าจบแบบโพเดียม (insider/avalon/coup/party ...)
 *   eg.show({ key, tone: 'win'|'lose'|'neutral', kicker, title, why, mvp, podium, roster, host, note, returnEndsAt });
 */
(function attachEndGame(global) {
    'use strict';
    function esc(value) {
        return String(value == null ? '' : value)
            .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
            .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
    }
    // ปุ่มกลับห้องของหัวห้อง = พาทั้งโต๊ะกลับ (ต่างจากคนอื่นที่กลับคนเดียว) — ต้องแตะยืนยันอีกครั้ง
    var HOST_BACK_LABEL = '🏠 พาทุกคนกลับห้อง';
    function safeColor(c) { return /^#[0-9a-f]{3,8}$/i.test(String(c || '')) ? c : '#6c7a93'; }

    function ava(p, big) {
        var person = p || {};
        var inner = esc(person.avatar || '👤');
        if (global.PlayerAvatar && typeof global.PlayerAvatar.renderContent === 'function') {
            try { inner = global.PlayerAvatar.renderContent(person, { size: big ? 52 : 36 }); } catch (e) { /* emoji ล้วน */ }
        }
        return '<span class="eg-ava' + (big ? ' eg-ava--lg' : '') + '" style="--c:' + safeColor(person.color) + '" aria-hidden="true">' + inner + '</span>';
    }

    function buttonsHtml(opts) {
        var o = opts || {};
        var btn = o.btnClass ? ' ' + o.btnClass : '';
        var prim = o.primaryClass ? ' ' + o.primaryClass : '';
        return '<div class="eg-acts">' +
            (o.host ? '<button type="button" class="eg-btn eg-btn--primary' + prim + '" data-eg="again"' + (o.againId ? ' id="' + esc(o.againId) + '"' : '') + '>' + esc(o.again || '🔁 เล่นอีก') + '</button>' : '') +
            '<button type="button" class="eg-btn' + btn + '" data-eg="back"' + (o.backId ? ' id="' + esc(o.backId) + '"' : '') + '>' + esc(o.back || (o.host ? HOST_BACK_LABEL : '🏠 กลับห้อง')) + '</button>' +
            '</div>';
    }

    function seatHtml(p) {
        var cls = 'eg-seat' + (p.won === true ? ' is-won' : p.won === false ? ' is-lost' : '') + (p.isSelf ? ' is-self' : '');
        return '<div class="' + cls + '" data-eg-seat="' + esc(p.playerId || '') + '">' + ava(p) +
            '<span class="eg-seat-txt"><span class="eg-seat-name">' + esc(p.isSelf ? 'คุณ' : p.name) + '</span>' +
            (p.role ? '<span class="eg-seat-role">' + esc(p.role) + '</span>' : '') + '</span>' +
            (p.tag ? '<span class="eg-seat-tag' + (p.tagOut ? ' is-out' : '') + '">' + esc(p.tag) + '</span>' : '') + '</div>';
    }

    function podHtml(p, cls) {
        if (!p) return '<div class="eg-pod is-empty ' + cls + '"><div class="eg-pod-block"></div></div>';
        // เสมออันดับ: สี/ความสูงตามอันดับจริง (เสมอที่ 1 = ทองทุกแท่ง) ตำแหน่งยังซ้าย-กลาง-ขวาเหมือนเดิม
        var rk = Number(p.rank);
        if (rk >= 1 && rk <= 3) cls = 'r' + rk;
        return '<div class="eg-pod ' + cls + '" data-eg-pod="' + esc(p.playerId || '') + '">' +
            (cls === 'r1' ? '<span class="eg-crown" aria-hidden="true">👑</span>' : '') + ava(p, true) +
            '<span class="eg-pod-name">' + esc(p.isSelf ? 'คุณ' : p.name) + '</span>' +
            (p.value != null && p.value !== '' ? '<span class="eg-pod-val">' + esc(p.value) + '</span>' : '') +
            (p.sub ? '<span class="eg-pod-sub">' + esc(p.sub) + '</span>' : '') +
            '<div class="eg-pod-block">' + esc(p.rank || (cls === 'r1' ? 1 : cls === 'r2' ? 2 : 3)) + '</div></div>';
    }

    /** HTML ข้างใน overlay — แยกออกมาให้บอร์ดเอาไปวางในกล่องของตัวเองได้ */
    function contentHtml(m, opts) {
        var model = m || {};
        var pod = Array.isArray(model.podium) ? model.podium : [];
        var roster = Array.isArray(model.roster) ? model.roster : [];
        var mvp = model.mvp;
        return '<div class="eg-in">' +
            '<div class="eg-top">' +
                (model.kicker ? '<span class="eg-kicker">' + esc(model.kicker) + '</span>' : '') +
                '<h2 class="eg-title">' + esc(model.title || 'จบเกม') + '</h2>' +
                (model.why ? '<p class="eg-why">' + esc(model.why) + '</p>' : '') +
            '</div>' +
            (mvp ? '<div class="eg-mvp" data-eg-mvp="' + esc(mvp.playerId || '') + '">' + ava(mvp, true) + '<span><span class="eg-mvp-badge">' + esc(mvp.badge || '🏅 MVP') + '</span><span class="eg-mvp-name">' + esc(mvp.isSelf ? 'คุณ' : mvp.name) + '</span>' + (mvp.sub ? '<span class="eg-mvp-sub">' + esc(mvp.sub) + '</span>' : '') + '</span></div>' : '') +
            (pod.length ? '<div class="eg-podium' + (pod.length < 3 ? ' is-short' : '') + '">' + podHtml(pod[1], 'r2') + podHtml(pod[0], 'r1') + (pod.length >= 3 ? podHtml(pod[2], 'r3') : '') + '</div>' : '') +
            (roster.length ? '<div class="eg-roster" role="list">' + roster.map(seatHtml).join('') + '</div>' : '') +
            '<div class="eg-foot">' + buttonsHtml({ host: !!model.host, again: model.againLabel, back: model.backLabel }) +
                (model.detailLabel ? '<button type="button" class="eg-btn eg-btn--ghost" data-eg-close>' + esc(model.detailLabel) + '</button>' : '') +
                '<p class="eg-note" data-eg-note>' + esc(model.note || '') + '</p>' +
            '</div>' +
            (opts && opts.extraHtml ? opts.extraHtml : '') +
        '</div>';
    }

    function create(opts) {
        var o = opts || {};
        var socket = o.socket;
        var overlay = null;
        var shownKey = null;
        var tick = null;
        var model = null;

        function roomUrl() { return '/room/' + encodeURIComponent(o.roomId) + '?playerId=' + encodeURIComponent(o.playerId || ''); }
        function leaving() { try { return typeof o.isLeaving === 'function' && !!o.isLeaving(); } catch (e) { return false; } }
        function goRoom() {
            if (leaving()) return;
            try { if (typeof o.onNavigate === 'function') o.onNavigate(); } catch (e) { /* ไปต่อ */ }
            global.location.href = roomUrl();
        }
        function fail(msg) {
            if (typeof o.onError === 'function') { o.onError(msg); return; }
            if (global.Swal) global.Swal.fire({ icon: 'error', title: msg, background: '#1b2336', color: '#fff', confirmButtonColor: '#c9a227' });
            else global.alert(msg);
        }
        function busy(btn, on) { if (btn) btn.disabled = !!on; }

        function rematch(btn) {
            busy(btn, true);
            socket.emit('endgame_rematch', { roomId: o.roomId }, function(res) {
                if (!res || !res.success) { busy(btn, false); fail((res && res.error) || 'เริ่มใหม่ไม่สำเร็จ'); return; }
                setTimeout(function() { busy(btn, false); }, 4000);
                if (typeof o.onRematch === 'function') o.onRematch(res);
            });
        }
        // หัวห้อง "พาทุกคนกลับห้อง": แตะครั้งแรก server ขอให้ยืนยัน → ปุ่มเปลี่ยนเป็น "แตะอีกครั้ง" 3 วิ
        var CONFIRM_MS = 3000;
        function disarm(btn) {
            if (!btn || !btn.hasAttribute('data-eg-armed')) return;
            clearTimeout(btn.__egArmTimer);
            btn.removeAttribute('data-eg-armed');
            btn.classList.remove('is-armed');
            if (btn.__egLabel != null) btn.textContent = btn.__egLabel;
        }
        function arm(btn) {
            if (!btn) return;
            btn.__egLabel = btn.textContent;
            btn.setAttribute('data-eg-armed', String(Date.now() + CONFIRM_MS));
            btn.classList.add('is-armed');
            btn.textContent = '⚠️ แตะอีกครั้ง · พาทุกคนกลับ';
            btn.__egArmTimer = setTimeout(function() { disarm(btn); }, CONFIRM_MS);
        }
        function back(btn) {
            var armedUntil = btn ? Number(btn.getAttribute('data-eg-armed')) || 0 : 0;
            var confirm = armedUntil > Date.now();
            disarm(btn);
            busy(btn, true);
            var answered = false;
            // server ไม่ตอบใน 4 วิ ก็กลับคนเดียว (หน้าห้องเข้าได้เพราะเกมจบแล้ว)
            var fallback = setTimeout(function() { if (!answered) goRoom(); }, 4000);
            socket.emit('endgame_backToRoom', { roomId: o.roomId, confirm: confirm }, function(res) {
                answered = true;
                clearTimeout(fallback);
                if (res && res.self) { goRoom(); return; }
                if (res && res.needConfirm) { busy(btn, false); arm(btn); return; }
                if (!res || !res.success) { busy(btn, false); fail((res && res.error) || 'กลับห้องไม่สำเร็จ'); }
                // all: server ส่ง redirectToLobby ให้ทั้งวงเอง
            });
        }

        // จับปุ่ม data-eg ก่อนตัวจัดการเดิมของบอร์ด (capture) — ทุกโหมดกดแล้วได้ผลเหมือนกัน
        document.addEventListener('click', function(event) {
            var closer = event.target && event.target.closest ? event.target.closest('[data-eg-close]') : null;
            if (closer && overlay && overlay.contains(closer)) { event.preventDefault(); dismiss(); return; }
            var target = event.target && event.target.closest ? event.target.closest('[data-eg]') : null;
            if (!target) return;
            var kind = target.getAttribute('data-eg');
            if (kind !== 'again' && kind !== 'back') return;
            event.preventDefault();
            event.stopPropagation();
            if (target.disabled) return;
            if (kind === 'again') rematch(target); else back(target);
        }, true);

        if (o.followRedirect && socket) {
            socket.on('redirectToLobby', function() { goRoom(); });
        }
        // หัวห้องกดเล่นอีก: ทุกคนเห็นนับถอยหลังเริ่มใหม่ · ยกเลิกกลางทาง = แจ้งเหตุ แล้วตัวนับกลับห้องใหม่มาทาง returnToLobby
        var startingEndsAt = 0;
        if (socket) {
            socket.on('gameStartingCountdown', function(d) {
                startingEndsAt = Date.now() + (Number(d && d.countdown) || 3) * 1000;
                paintNote();
            });
            socket.on('gameStartCancelled', function(d) {
                if (!startingEndsAt) return;
                startingEndsAt = 0;
                paintNote();
                if (!leaving()) fail((d && d.error) || 'เริ่มเกมใหม่ไม่สำเร็จ');
            });
            socket.on('returnToLobby', function(d) {
                var ends = Number(d && d.endsAt) || 0;
                if (ends && model) { model.returnEndsAt = ends; paintNote(); }
            });
        }

        function ensureOverlay() {
            if (overlay) return overlay;
            overlay = document.createElement('div');
            overlay.className = 'eg';
            overlay.id = o.overlayId || 'egEnd';
            overlay.setAttribute('role', 'dialog');
            overlay.setAttribute('aria-modal', 'true');
            overlay.setAttribute('aria-label', 'จบเกม');
            overlay.hidden = true;
            document.body.appendChild(overlay);
            return overlay;
        }
        function noteText() {
            if (!model) return '';
            if (startingEndsAt > Date.now()) return '🔁 เริ่มเกมใหม่ใน ' + Math.ceil((startingEndsAt - Date.now()) / 1000) + ' วิ';
            var parts = [];
            if (model.note) parts.push(model.note);
            var ends = Number(model.returnEndsAt) || 0;
            if (ends) {
                var left = Math.max(0, Math.ceil((ends - Date.now()) / 1000));
                parts.push((model.host ? '' : 'รอหัวห้องกดเล่นอีก · ') + 'กลับห้องใน ' + left + ' วิ');
            } else if (!model.host) {
                parts.push('รอหัวห้องกดเล่นอีก');
            }
            return parts.join(' · ');
        }
        function paintNote() {
            if (!overlay) return;
            var note = overlay.querySelector('[data-eg-note]');
            if (note) note.textContent = noteText();
        }
        function show(m, force) {
            var key0 = m && m.key != null ? String(m.key) : null;
            if (!force && key0 && key0 === dismissedKey) { model = m; return overlay; }
            model = m || {};
            var el = ensureOverlay();
            el.className = 'eg' + (model.tone === 'win' ? ' is-win' : model.tone === 'lose' ? ' is-lose' : '');
            var key = model.key != null ? String(model.key) : null;
            if (!(key && key === shownKey && !el.hidden)) {
                el.innerHTML = contentHtml(model);
                shownKey = key;
            }
            el.hidden = false;
            paintNote();
            if (!tick) tick = setInterval(paintNote, 1000);
            return el;
        }
        function setReturnEndsAt(endsAt) { if (model) { model.returnEndsAt = Number(endsAt) || 0; paintNote(); } }
        function hide() {
            if (overlay) overlay.hidden = true;
            shownKey = null;
            if (tick) { clearInterval(tick); tick = null; }
        }
        function isShown() { return !!overlay && !overlay.hidden; }
        // ปิดดูกระดาน/รายละเอียด — คีย์เดิมจะไม่เด้งกลับมาเอง (เปิดใหม่ด้วย reopen())
        var dismissedKey = null;
        function dismiss() { dismissedKey = shownKey; if (overlay) overlay.hidden = true; if (typeof o.onDismiss === 'function') o.onDismiss(); }
        function reopen() { dismissedKey = null; if (model) show(model, true); }

        return {
            rematch: rematch,
            back: back,
            goRoom: goRoom,
            buttons: buttonsHtml,
            show: show,
            hide: hide,
            reopen: reopen,
            isShown: isShown,
            setReturnEndsAt: setReturnEndsAt
        };
    }

    global.EndGame = { create: create, buttons: buttonsHtml, contentHtml: contentHtml, avatar: ava, HOST_BACK_LABEL: HOST_BACK_LABEL };
})(window);

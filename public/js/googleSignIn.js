/* ปุ่ม "เข้าสู่ระบบด้วย Google" (ไม่บังคับ)
 *
 * ใส่ <div data-google-signin></div> ตรงไหนก็ได้ สคริปต์นี้จะวาดปุ่มของ Google ลงไปให้
 * ทำงานเฉพาะเมื่อหน้ามี <meta name="google-client-id"> (ตั้ง GOOGLE_CLIENT_ID ฝั่ง server แล้ว)
 */
(function() {
    /**
     * เครื่องนี้มีบัญชีอื่นที่มีเกม/ชิปอยู่ → ถามก่อนสลับ (ใช้กับทั้ง Google และช่องใส่รหัสในหน้าโปรไฟล์)
     * res = คำตอบ needsConfirm ของเซิร์ฟเวอร์ · คืน true = เปลี่ยน
     * กล่องนี้มีฝาแฝดใน views/identity.ejs (#switch) แก้แล้วแก้ให้เหมือนกัน
     */
    window.askSwitchAccount = function(res) {
        var warning = 'จดรหัสของ ' + res.current.playerName + ' ไว้ก่อน ไม่งั้นกลับมาบัญชีนี้ไม่ได้';
        if (!window.Swal) {
            return Promise.resolve(confirm('เปลี่ยนจาก ' + res.current.playerName + ' เป็น ' + res.next.playerName + '?\n' + warning + '\n' + res.current.recoveryCode));
        }
        function add(parent, tag, css, text) {
            var node = document.createElement(tag);
            node.style.cssText = css;
            node.textContent = text || '';
            return parent.appendChild(node);
        }
        var body = document.createElement('div');
        var swap = add(body, 'div', 'display:flex;align-items:center;justify-content:center;gap:10px;margin:0 0 16px');
        swap.className = 'swap';
        [[res.current, 'ใช้อยู่'], ['➜'], [res.next, 'จะเปลี่ยนเป็น']].forEach(function(part) {
            if (!part[1]) return add(swap, 'span', '', part[0]).setAttribute('aria-hidden', 'true');
            var card = add(swap, 'div', 'flex:1;min-width:0;background:#141425;border-radius:12px;padding:12px 8px');
            add(card, 'b', 'overflow-wrap:anywhere', part[0].playerName);
            add(card, 'small', 'display:block;margin-top:4px;color:#a3b1c6', part[1] + ' · ' + part[0].games.toLocaleString('en-US') + ' เกม');
        });
        add(body, 'p', 'margin:0 0 8px;font-size:0.95em', warning);
        add(body, 'p', 'margin:0;font:700 1.4em ui-monospace,Menlo,monospace;letter-spacing:0.06em;user-select:all', res.current.recoveryCode);
        return Swal.fire({
            titleText: '🔄 เปลี่ยนบัญชีบนเครื่องนี้?',
            html: body,
            confirmButtonText: 'อยู่บัญชีเดิม',
            confirmButtonColor: '#c0392b',
            showDenyButton: true,
            denyButtonText: 'จดแล้ว เปลี่ยนบัญชี',
            denyButtonColor: '#334155',
            background: '#1e1e2e',
            color: '#fff',
            customClass: { popup: 'js-switch-account' }
        }).then(function(result) { return result.isDenied; });
    };

    var meta = document.querySelector('meta[name="google-client-id"]');
    var clientId = meta && meta.getAttribute('content');
    if (!clientId) return;

    var WELCOME_KEY = 'insiderGoogleWelcome';

    function store(key, value) {
        try { value ? localStorage.setItem(key, value) : localStorage.removeItem(key); } catch (e) {}
    }

    function cleanUrl() {
        var url = new URL(location.href);
        url.searchParams.delete('playerId');
        return url.pathname + url.search + url.hash;
    }

    function notify(icon, title, text) {
        if (window.Swal) {
            Swal.fire({ icon: icon, title: title, text: text, background: '#1e1e2e', color: '#fff' });
        } else {
            alert(title + (text ? '\n' + text : ''));
        }
    }

    // หน้ากลับเข้าบัญชีเดิมมีบรรทัดบอกข้อผิดพลาดของตัวเอง → บอกตรงนั้น
    var errorLine = document.querySelector('[data-google-error]');
    function fail(title, text) {
        if (errorLine) errorLine.textContent = text; else notify('error', title, text);
    }

    function onCredential(response, confirmSwitch) {
        if (errorLine) errorLine.textContent = '';
        fetch('/api/auth/google', {
            method: 'POST',
            credentials: 'same-origin',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
                credential: response.credential,
                confirmSwitch: confirmSwitch === true,
                existingOnly: Boolean(document.querySelector('[data-existing-only]'))
            })
        }).then(function(r) { return r.json(); }).then(function(res) {
            if (res.needsConfirm) {
                window.askSwitchAccount(res).then(function(yes) { if (yes) onCredential(response, true); });
                return;
            }
            if (!res.success) return fail('ล็อกอินไม่สำเร็จ', res.error || 'ลองใหม่อีกครั้ง');
            store('insiderGamePlayerId', res.playerId);
            store('insiderGameRecoveryCode', res.recoveryCode);
            try { sessionStorage.removeItem('insiderRecoverySynced'); } catch (e) {}
            // มีรูป Google แต่ยังไม่ได้เปิดใช้ → หลัง reload ถามว่าจะใช้เป็นรูปโปรไฟล์ไหม
            var offerPhoto = res.hasPicture && !res.useGooglePhoto ? '1' : '';
            try { sessionStorage.setItem(WELCOME_KEY, res.action + '|' + (res.email || '') + '|' + offerPhoto); } catch (e) {}
            var next = cleanUrl();
            // ที่อยู่เดิมที่มี # ต่อท้าย (แท็บในหน้าโปรไฟล์): replace() แค่เลื่อนหน้า ไม่โหลดใหม่
            if (next === location.pathname + location.search + location.hash) location.reload();
            else location.replace(next);
        }).catch(function() {
            fail('เชื่อมต่อไม่ได้', 'เชื่อมต่อไม่ได้ ลองใหม่อีกครั้ง');
        });
    }

    /** ความกว้างของช่องวางปุ่ม แม้แท็บนั้นยังปิดอยู่ (ซ่อนอยู่วัดได้ 0 → เปิดวัดแล้วปิดคืน ไม่ทันวาดขึ้นจอ) */
    function widthOf(slot) {
        var closed = [];
        for (var box = slot.closest('[hidden]'); box; box = slot.closest('[hidden]')) { box.hidden = false; closed.push(box); }
        var width = slot.clientWidth;
        closed.forEach(function(box) { box.hidden = true; });
        return width || document.documentElement.clientWidth - 80;
    }

    function renderButtons() {
        var slots = document.querySelectorAll('[data-google-signin]');
        if (!slots.length) return;
        google.accounts.id.initialize({ client_id: clientId, callback: function(response) { onCredential(response); }, ux_mode: 'popup' });
        slots.forEach(function(slot) {
            google.accounts.id.renderButton(slot, {
                theme: 'filled_black',
                size: 'large',
                shape: 'pill',
                text: slot.getAttribute('data-google-text') || 'signin_with',
                locale: 'th',
                width: Math.min(300, widthOf(slot))
            });
        });
    }

    function enableGooglePhoto() {
        if (typeof window.insiderUseGooglePhoto === 'function') return window.insiderUseGooglePhoto();
        return fetch('/profile/useGooglePhoto', {
            method: 'POST',
            credentials: 'same-origin',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ enabled: true })
        }).then(function(r) { return r.json(); }).then(function(res) {
            if (!res.success) throw new Error(res.error || 'บันทึกไม่สำเร็จ');
            notify('success', 'ใช้รูปจาก Google แล้ว', 'ทุกคนในห้องจะเห็นรูปนี้ ปิดได้ที่หน้าโปรไฟล์');
        }).catch(function(err) {
            notify('error', 'ใช้รูปไม่สำเร็จ', err.message);
        });
    }

    // ถามครั้งเดียวหลังผูก Google (หรือหลังเข้า Google จากหน้าโปรไฟล์เพื่อดึงรูป)
    function offerGooglePhoto(title, text) {
        if (!window.Swal) return;
        Swal.fire({
            title: title,
            text: text,
            icon: 'success',
            showCancelButton: true,
            confirmButtonText: 'ใช้รูปจาก Google เป็นรูปโปรไฟล์',
            cancelButtonText: 'ไว้ก่อน',
            background: '#1e1e2e',
            color: '#fff',
            customClass: { confirmButton: 'js-use-google-photo' }
        }).then(function(result) {
            if (result && result.isConfirmed) enableGooglePhoto();
        });
    }

    // ข้อความต้อนรับหลัง reload
    function showWelcome() {
        var raw = null;
        try { raw = sessionStorage.getItem(WELCOME_KEY); sessionStorage.removeItem(WELCOME_KEY); } catch (e) {}
        if (!raw) return;
        var parts = raw.split('|');
        var email = parts[1] ? ' (' + parts[1] + ')' : '';
        var offerPhoto = parts[2] === '1';
        if (offerPhoto && parts[0] === 'linked') {
            offerGooglePhoto('ผูกบัญชีกับ Google แล้ว', 'ใช้รูปจาก Google' + email + ' เป็นรูปโปรไฟล์เลยไหม? เปลี่ยนกลับเป็น emoji ได้ทุกเมื่อที่หน้าโปรไฟล์');
            return;
        }
        if (offerPhoto && parts[0] === 'login' && location.pathname.indexOf('/profile') === 0) {
            offerGooglePhoto('ดึงรูปจาก Google แล้ว', 'ใช้รูปนี้เป็นรูปโปรไฟล์เลยไหม?');
            return;
        }
        if (parts[0] === 'login') {
            notify('success', 'ยินดีต้อนรับกลับ!', 'เข้าบัญชีเดิมด้วย Google' + email + ' แล้ว ถ้วยและสถิติอยู่ครบ');
        } else {
            notify('success', 'ผูกบัญชีกับ Google แล้ว', 'ครั้งหน้าเปลี่ยนเครื่องหรือล้างเบราว์เซอร์ กดล็อกอินด้วย Google' + email + ' ก็ได้บัญชีนี้คืน');
        }
    }

    var script = document.createElement('script');
    script.src = 'https://accounts.google.com/gsi/client';
    script.async = true;
    script.defer = true;
    script.onload = renderButtons;
    document.head.appendChild(script);

    if (document.readyState === 'complete') {
        setTimeout(showWelcome, 300);
    } else {
        window.addEventListener('load', function() { setTimeout(showWelcome, 300); });
    }
})();

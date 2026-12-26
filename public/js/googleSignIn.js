/* ปุ่ม "เข้าสู่ระบบด้วย Google" (ไม่บังคับ)
 *
 * ใส่ <div data-google-signin></div> ตรงไหนก็ได้ สคริปต์นี้จะวาดปุ่มของ Google ลงไปให้
 * ทำงานเฉพาะเมื่อหน้ามี <meta name="google-client-id"> (ตั้ง GOOGLE_CLIENT_ID ฝั่ง server แล้ว)
 */
(function() {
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

    // Google นี้เป็นของอีกบัญชี แต่บัญชีที่เล่นอยู่บนเครื่องนี้มีเกม/ชิปอยู่ → ถามก่อนสลับ
    function askSwitch(res) {
        var warning = 'จดรหัสของ ' + res.current.playerName + ' ไว้ก่อน ไม่งั้นกลับมาบัญชีนี้ไม่ได้';
        if (!window.Swal) {
            return Promise.resolve(confirm('เปลี่ยนจาก ' + res.current.playerName + ' เป็น ' + res.next.playerName + '?\n' + warning + '\n' + res.current.recoveryCode));
        }
        var body = document.createElement('div');
        [
            [res.current.playerName + ' (' + res.current.games + ' เกม)  ➜  ' + res.next.playerName + ' (' + res.next.games + ' เกม)', 'margin:0 0 14px;font-weight:700;overflow-wrap:anywhere'],
            [warning, 'margin:0 0 8px;font-size:0.95em'],
            [res.current.recoveryCode, 'margin:0;font:700 1.4em ui-monospace,Menlo,monospace;letter-spacing:0.06em;user-select:all']
        ].forEach(function(line) {
            var p = document.createElement('p');
            p.textContent = line[0];
            p.style.cssText = line[1];
            body.appendChild(p);
        });
        return Swal.fire({
            title: 'เปลี่ยนบัญชีบนเครื่องนี้?',
            html: body,
            showCancelButton: true,
            confirmButtonText: 'จดแล้ว เปลี่ยนบัญชี',
            cancelButtonText: 'อยู่บัญชีเดิม',
            focusCancel: true,
            background: '#1e1e2e',
            color: '#fff',
            customClass: { popup: 'js-switch-account' }
        }).then(function(result) { return result.isConfirmed; });
    }

    function onCredential(response, confirmSwitch) {
        fetch('/api/auth/google', {
            method: 'POST',
            credentials: 'same-origin',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ credential: response.credential, confirmSwitch: confirmSwitch === true })
        }).then(function(r) { return r.json(); }).then(function(res) {
            if (res.needsConfirm) {
                askSwitch(res).then(function(yes) { if (yes) onCredential(response, true); });
                return;
            }
            if (!res.success) {
                notify('error', 'ล็อกอินไม่สำเร็จ', res.error || 'ลองใหม่อีกครั้ง');
                return;
            }
            store('insiderGamePlayerId', res.playerId);
            store('insiderGameRecoveryCode', res.recoveryCode);
            try { sessionStorage.removeItem('insiderRecoverySynced'); } catch (e) {}
            // มีรูป Google แต่ยังไม่ได้เปิดใช้ → หลัง reload ถามว่าจะใช้เป็นรูปโปรไฟล์ไหม
            var offerPhoto = res.hasPicture && !res.useGooglePhoto ? '1' : '';
            try { sessionStorage.setItem(WELCOME_KEY, res.action + '|' + (res.email || '') + '|' + offerPhoto); } catch (e) {}
            location.replace(cleanUrl());
        }).catch(function() {
            notify('error', 'เชื่อมต่อไม่ได้', 'ลองใหม่อีกครั้ง');
        });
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
                width: Math.min(300, slot.clientWidth || 300)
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

/**
 * แก้ชื่อผู้เล่นตรงที่เห็นชื่อเลย (หน้าแรก + บัตรในหน้าโปรไฟล์)
 * <div data-name-editor><... data-name-text>ชื่อ</...></div> — บันทึกแล้วยิง event 'playerNameChanged' (detail.name)
 */
(function() {
    function setup(root) {
        const text = root.querySelector('[data-name-text]');
        const open = document.createElement('button');
        open.type = 'button';
        open.className = 'ne-open';
        root.appendChild(open);

        const form = document.createElement('form');
        form.className = 'ne-form';
        form.hidden = true;
        form.innerHTML = '<input class="ne-input" type="text" maxlength="20" autocomplete="off" enterkeyhint="done" aria-label="ชื่อใหม่" aria-describedby="neError">'
            + '<button type="submit" class="ne-save">บันทึก</button>'
            + '<button type="button" class="ne-cancel" aria-label="ยกเลิก">✕</button>'
            + '<p class="ne-error" id="neError" role="alert"></p>';
        root.appendChild(form);
        const input = form.querySelector('.ne-input');
        const save = form.querySelector('.ne-save');
        const error = form.querySelector('.ne-error');

        const isGuest = name => /^guest\d+$/i.test(name);
        function refresh() {
            const guest = isGuest(text.textContent.trim());
            open.textContent = guest ? '✏️ ตั้งชื่อของคุณ' : '✏️ เปลี่ยนชื่อ';
            open.classList.toggle('is-guest', guest);
        }
        function show(editing) {
            form.hidden = !editing;
            text.hidden = open.hidden = editing;
            error.textContent = '';
            if (!editing) { open.focus({ preventScroll: true }); return; }
            const current = text.textContent.trim();
            input.value = isGuest(current) ? '' : current;
            input.placeholder = isGuest(current) ? 'ชื่อที่เพื่อนจะเห็น' : current;
            input.focus({ preventScroll: true });
            input.select();
        }
        open.addEventListener('click', () => show(true));
        form.querySelector('.ne-cancel').addEventListener('click', () => show(false));
        input.addEventListener('keydown', event => { if (event.key === 'Escape') show(false); });
        form.addEventListener('submit', async event => {
            event.preventDefault();
            const name = input.value.trim();
            if (name.length < 2) { error.textContent = 'อย่างน้อย 2 ตัวอักษร'; input.focus({ preventScroll: true }); return; }
            if (name === text.textContent.trim()) { show(false); return; }
            save.disabled = true;
            error.textContent = '';
            try {
                const response = await fetch('/profile/updateName', {
                    method: 'POST', credentials: 'same-origin',
                    headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ name })
                });
                const result = await response.json();
                if (!result.success) throw new Error(result.error);
                document.dispatchEvent(new CustomEvent('playerNameChanged', { detail: { name: result.name || name } }));
                show(false);
            } catch (failure) {
                error.textContent = /[ก-๙]/.test(failure.message || '') ? failure.message : 'บันทึกไม่สำเร็จ ลองอีกครั้ง';
            } finally {
                save.disabled = false;
            }
        });
        document.addEventListener('playerNameChanged', event => { text.textContent = event.detail.name; refresh(); });
        refresh();
    }
    document.querySelectorAll('[data-name-editor]').forEach(setup);
})();

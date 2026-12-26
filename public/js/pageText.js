/* ข้อความที่ทุกหน้าใช้ร่วมกัน — โหลดต่อจาก SweetAlert2 ที่ layout ที่เดียว */
(function(global) {
    // เซิร์ฟเวอร์เก็บข้อความแชทแบบแปลงแล้ว (&amp; &lt; …) — ถอดกลับเป็นตัวที่พิมพ์จริงก่อนแสดง
    // (หน้าเว็บต้องแปลงเองอีกครั้งตอนใส่ลงหน้า ไม่งั้น "A & B" ขึ้นเป็น "A &amp; B")
    var ENTITIES = { amp: '&', lt: '<', gt: '>', quot: '"', '#39': "'" };
    global.decodeChatText = function(text) {
        return String(text == null ? '' : text).replace(/&(amp|lt|gt|quot|#39);/g, function(_, name) { return ENTITIES[name]; });
    };

    /**
     * แชทที่ส่งไม่ผ่าน (ส่งถี่ไป ช่วงนี้เกมห้ามพิมพ์ หรือเน็ตหลุด): บอกเหตุผลเหนือช่องพิมพ์ ข้อความยังอยู่
     *   var chatSent = watchChatRefusal(socket);      // say(ข้อความ) = หน้านั้นมีที่บอกของตัวเอง
     *   if (chatSent.offline(ช่องพิมพ์)) return;      // เน็ตหลุดอยู่ ยังไม่ส่ง
     *   chatSent(ช่องพิมพ์, ข้อความ);                 // ทุกครั้งที่กดส่ง
     */
    global.watchChatRefusal = function(socket, say) {
        var input = null, text = '';
        var tell = say || function(reason) { if (input) sayAbove(input, reason); };
        socket.on('chatError', function(data) {
            tell((data && data.message) || 'ส่งข้อความไม่ได้ ลองใหม่อีกครั้ง');
            if (input && !input.value) input.value = text; // พิมพ์ข้อความใหม่ไปแล้ว ไม่เขียนทับ
        });
        function sent(from, message) { input = from; text = message; }
        sent.offline = function(from) {
            if (socket.connected && navigator.onLine !== false) return false;
            input = from;
            tell('กำลังเชื่อมต่อใหม่ ลองส่งอีกครั้ง');
            return true;
        };
        return sent;
    };

    // ป้ายเหนือช่องพิมพ์ — คนพิมพ์มองอยู่ตรงนั้น (ขอบบนของจอโดนแป้นพิมพ์ดันหายหรือบังนาฬิกาเกม)
    var note = null, noteFor = null, noteTimer = null;
    function placeNote() {
        if (!note || note.hidden) return;
        var box = noteFor.getBoundingClientRect(), width = document.documentElement.clientWidth;
        note.style.maxWidth = Math.min(420, width - 24) + 'px';
        note.style.left = Math.max(12, Math.min(box.left, width - note.offsetWidth - 12)) + 'px';
        note.style.top = Math.max(8, box.top - note.offsetHeight - 8) + 'px';
    }
    function sayAbove(input, reason) {
        if (!note) {
            note = document.createElement('div');
            note.className = 'chat-refusal';
            note.setAttribute('role', 'alert');
            document.body.appendChild(note);
            global.addEventListener('scroll', placeNote, { passive: true, capture: true });
            global.addEventListener('resize', placeNote);
        }
        noteFor = input;
        note.hidden = false;
        note.textContent = '⚠️ ' + reason;
        placeNote();
        clearTimeout(noteTimer);
        noteTimer = setTimeout(function() { note.hidden = true; }, 4000);
    }

    // หัวข้อป๊อปอัปเป็นตัวหนังสือเสมอ: SweetAlert2 ถือว่า title เป็น HTML แต่หัวข้อของเว็บนี้
    // มีชื่อคน ชื่อห้อง และข้อความจากเซิร์ฟเวอร์ปนอยู่ · เนื้อหา (html) ยังเป็น HTML ตามเดิม
    // และปุ่มที่ไม่ได้ตั้งชื่อไว้ต้องเป็นภาษาไทย (ค่าเดิมของ SweetAlert2 คือ OK / Cancel)
    var BUTTONS = { confirmButtonText: 'ตกลง', cancelButtonText: 'ยกเลิก' };
    var Swal = global.Swal;
    if (!Swal) return;
    function plainTitle(params) {
        if (!params || typeof params.title !== 'string') return params;
        var next = Object.assign({}, params, { titleText: params.titleText || params.title });
        delete next.title;
        return next;
    }
    var fire = Swal.fire;
    var update = Swal.update;
    Swal.fire = function() { return fire.call(this, Object.assign({}, BUTTONS, plainTitle(Swal.argsToParams(Array.prototype.slice.call(arguments))))); };
    Swal.update = function(params) { return update.call(this, plainTitle(params)); };
})(window);

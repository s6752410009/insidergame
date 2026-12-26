/* ข้อความที่ทุกหน้าใช้ร่วมกัน — โหลดต่อจาก SweetAlert2 ที่ layout ที่เดียว */
(function(global) {
    // เซิร์ฟเวอร์เก็บข้อความแชทแบบแปลงแล้ว (&amp; &lt; …) — ถอดกลับเป็นตัวที่พิมพ์จริงก่อนแสดง
    // (หน้าเว็บต้องแปลงเองอีกครั้งตอนใส่ลงหน้า ไม่งั้น "A & B" ขึ้นเป็น "A &amp; B")
    var ENTITIES = { amp: '&', lt: '<', gt: '>', quot: '"', '#39': "'" };
    global.decodeChatText = function(text) {
        return String(text == null ? '' : text).replace(/&(amp|lt|gt|quot|#39);/g, function(_, name) { return ENTITIES[name]; });
    };

    /**
     * แชทที่เซิร์ฟเวอร์ไม่รับ (ส่งถี่ไป หรือช่วงนี้เกมห้ามพิมพ์): บอกเหตุผล แล้วคืนข้อความลงช่องพิมพ์
     *   var chatSent = watchChatRefusal(socket);      // say(ข้อความ) = บอกเองแทนแถบบนจอ
     *   chatSent(ช่องพิมพ์, ข้อความ);                 // ทุกครั้งที่กดส่ง
     */
    global.watchChatRefusal = function(socket, say) {
        var input = null, text = '';
        socket.on('chatError', function(data) {
            var reason = (data && data.message) || 'ส่งข้อความไม่ได้ ลองใหม่อีกครั้ง';
            if (say) say(reason);
            else global.Swal.fire({ toast: true, position: 'top', icon: 'warning', title: reason, showConfirmButton: false, timer: 3000, background: '#1e1e1e', color: '#fff' });
            if (input && !input.value) input.value = text; // พิมพ์ข้อความใหม่ไปแล้ว ไม่เขียนทับ
        });
        return function(from, message) { input = from; text = message; };
    };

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

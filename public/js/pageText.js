/* ข้อความที่ทุกหน้าใช้ร่วมกัน — โหลดต่อจาก SweetAlert2 ที่ layout ที่เดียว */
(function(global) {
    // เซิร์ฟเวอร์เก็บข้อความแชทแบบแปลงแล้ว (&amp; &lt; …) — ถอดกลับเป็นตัวที่พิมพ์จริงก่อนแสดง
    // (หน้าเว็บต้องแปลงเองอีกครั้งตอนใส่ลงหน้า ไม่งั้น "A & B" ขึ้นเป็น "A &amp; B")
    var ENTITIES = { amp: '&', lt: '<', gt: '>', quot: '"', '#39': "'" };
    global.decodeChatText = function(text) {
        return String(text == null ? '' : text).replace(/&(amp|lt|gt|quot|#39);/g, function(_, name) { return ENTITIES[name]; });
    };

    // หัวข้อป๊อปอัปเป็นตัวหนังสือเสมอ: SweetAlert2 ถือว่า title เป็น HTML แต่หัวข้อของเว็บนี้
    // มีชื่อคน ชื่อห้อง และข้อความจากเซิร์ฟเวอร์ปนอยู่ · เนื้อหา (html) ยังเป็น HTML ตามเดิม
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
    Swal.fire = function() { return fire.call(this, plainTitle(Swal.argsToParams(Array.prototype.slice.call(arguments)))); };
    Swal.update = function(params) { return update.call(this, plainTitle(params)); };
})(window);

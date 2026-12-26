/* Shared player avatar + frame renderer.
 *
 * ก่อนหน้านี้แต่ละหน้า copy ตาราง gradient ของกรอบไปคนละชุด ทำให้กรอบโผล่แค่บาง
 * หน้า (leaderboard / โมดัลโปรไฟล์) และหลุดหายในแชท รายชื่อผู้เล่น และกระดานเกม
 * ไฟล์นี้เป็นแหล่งเดียวของกรอบ + ตัว render เพื่อให้ทุกที่ที่โชว์รูปผู้เล่นเหมือนกันหมด
 *
 * ต้องตรงกับ AVAILABLE_FRAMES ใน managers/playerManager.js
 */
(function attachPlayerAvatar(global) {
    const toAvatar = row => ({ emoji: row[0], file: row[1], name: row[2] });
    // รูป 3D: Fluent Emoji (Microsoft, MIT) — ไฟล์และ LICENSE อยู่ใน public/assets/avatars
    const AVATAR_GROUPS = [
        { id: 'face', name: 'หน้า', items: [
            ['😀', '1f600', 'ยิ้ม'], ['😎', '1f60e', 'เท่'], ['🤩', '1f929', 'ตาเป็นดาว'], ['😍', '1f60d', 'ตาหัวใจ'], ['🥳', '1f973', 'ปาร์ตี้'],
            ['🤠', '1f920', 'คาวบอย'], ['🤓', '1f913', 'เด็กเรียน'], ['🤑', '1f911', 'เศรษฐี'], ['🥶', '1f976', 'หนาวจัด'], ['😴', '1f634', 'หลับ'],
            ['😈', '1f608', 'ปีศาจน้อย'], ['🤡', '1f921', 'ตัวตลก'], ['👽', '1f47d', 'เอเลียน'], ['👾', '1f47e', 'มอนสเตอร์'], ['👻', '1f47b', 'ผี'],
            ['💀', '1f480', 'หัวกะโหลก'], ['🤖', '1f916', 'หุ่นยนต์'], ['🎃', '1f383', 'ฟักทอง'], ['👹', '1f479', 'ยักษ์'], ['👤', '', 'เงา']
        ].map(toAvatar) },
        { id: 'animal', name: 'สัตว์', items: [
            ['🦊', '1f98a', 'จิ้งจอก'], ['🐱', '1f431', 'แมว'], ['🐶', '1f436', 'หมา'], ['🐼', '1f43c', 'แพนด้า'], ['🦁', '1f981', 'สิงโต'],
            ['🐯', '1f42f', 'เสือ'], ['🐺', '1f43a', 'หมาป่า'], ['🐰', '1f430', 'กระต่าย'], ['🐻', '1f43b', 'หมี'], ['🐨', '1f428', 'โคอาลา'],
            ['🐷', '1f437', 'หมู'], ['🐮', '1f42e', 'วัว'], ['🐹', '1f439', 'แฮมสเตอร์'], ['🦝', '1f99d', 'แรคคูน'], ['🐸', '1f438', 'กบ'],
            ['🐵', '1f435', 'ลิง'], ['🐧', '1f427', 'เพนกวิน'], ['🦉', '1f989', 'นกฮูก'], ['🦅', '1f985', 'อินทรี'], ['🐤', '1f424', 'ลูกเจี๊ยบ'],
            ['🦩', '1f9a9', 'ฟลามิงโก'], ['🦋', '1f98b', 'ผีเสื้อ'], ['🐝', '1f41d', 'ผึ้ง'], ['🐙', '1f419', 'หมึกยักษ์'], ['🦈', '1f988', 'ฉลาม'],
            ['🐬', '1f42c', 'โลมา'], ['🐳', '1f433', 'วาฬ'], ['🐢', '1f422', 'เต่า'], ['🦦', '1f9a6', 'นาก'], ['🦥', '1f9a5', 'สลอธ'],
            ['🦖', '1f996', 'ทีเร็กซ์'], ['🦕', '1f995', 'ไดโนเสาร์'], ['🦄', '1f984', 'ยูนิคอร์น'], ['🐲', '1f432', 'มังกร']
        ].map(toAvatar) },
        { id: 'hero', name: 'ตัวละคร', items: [
            ['🧙', '1f9d9', 'จอมเวท'], ['🧛', '1f9db', 'แวมไพร์'], ['🧟', '1f9df', 'ซอมบี้'], ['🦸', '1f9b8', 'ฮีโร่'], ['🦹', '1f9b9', 'ตัวร้าย'],
            ['🥷', '1f977', 'นินจา'], ['🧚', '1f9da', 'นางฟ้า'], ['🧜', '1f9dc', 'เงือก'], ['🧝', '1f9dd', 'เอลฟ์'], ['🧞', '1f9de', 'จินนี่'], ['🤴', '1f934', 'เจ้าชาย'],
            ['👸', '1f478', 'เจ้าหญิง'], ['👮', '1f46e', 'ตำรวจ'], ['🧑‍🚀', '1f9d1-200d-1f680', 'นักบินอวกาศ'], ['🧑‍🍳', '1f9d1-200d-1f373', 'เชฟ'], ['🧑‍🎤', '1f9d1-200d-1f3a4', 'นักร้อง'],
            ['🎅', '1f385', 'ซานต้า'], ['⛄', '26c4', 'ตุ๊กตาหิมะ'], ['🧸', '1f9f8', 'ตุ๊กตาหมี']
        ].map(toAvatar) },
        { id: 'item', name: 'ของและอาหาร', items: [
            ['👑', '1f451', 'มงกุฎ'], ['🎩', '1f3a9', 'หมวกทรงสูง'], ['🎭', '1f3ad', 'หน้ากาก'], ['🌟', '1f31f', 'ดาว'], ['🔥', '1f525', 'ไฟ'],
            ['💎', '1f48e', 'เพชร'], ['⚡', '26a1', 'สายฟ้า'], ['🌈', '1f308', 'รุ้ง'], ['🌙', '1f319', 'พระจันทร์'], ['🌸', '1f338', 'ซากุระ'],
            ['🍀', '1f340', 'ใบโคลเวอร์'], ['🍄', '1f344', 'เห็ด'], ['🚀', '1f680', 'จรวด'], ['🔮', '1f52e', 'ลูกแก้ว'], ['🏆', '1f3c6', 'ถ้วยรางวัล'],
            ['🎲', '1f3b2', 'ลูกเต๋า'], ['🎸', '1f3b8', 'กีตาร์'], ['⚽', '26bd', 'ฟุตบอล'], ['🃏', '1f0cf', 'โจ๊กเกอร์'], ['🍕', '1f355', 'พิซซ่า'],
            ['🍔', '1f354', 'เบอร์เกอร์'], ['🍩', '1f369', 'โดนัท'], ['🍉', '1f349', 'แตงโม'], ['🧋', '1f9cb', 'ชานมไข่มุก']
        ].map(toAvatar) }
    ];
    const AVATAR_FILES = new Map();
    AVATAR_GROUPS.forEach(group => group.items.forEach(item => AVATAR_FILES.set(item.emoji, item.file)));

    // style = สีย่อของกรอบ (ขนาดเล็ก + กระดานที่วาดขอบเอง) · ภาพเต็มอยู่ที่ /assets/frames/<id>.svg
    const FRAMES = [
        { id: 'none', name: 'ไม่มีกรอบ', style: 'none' },
        { id: 'bronze', name: 'โรสโกลด์', style: 'linear-gradient(135deg, #ffd0dc, #f06f93 50%, #b83a66)' },
        { id: 'silver', name: 'เงิน', style: 'linear-gradient(135deg, #ffffff, #8a97ad)' },
        { id: 'gold', name: 'ทอง', style: 'linear-gradient(135deg, #fff3a3, #f59f00)' },
        { id: 'diamond', name: 'เพชร', style: 'linear-gradient(135deg, #e6fbff, #2f8fff)' },
        { id: 'crown', name: 'มงกุฎราชา', style: 'linear-gradient(135deg, #fff3a3, #ffb800 50%, #ff3b5c)' },
        { id: 'laurel', name: 'ช่อชัยชนะ', style: 'linear-gradient(135deg, #ffe566, #d98200)' },
        { id: 'royal', name: 'รอยัล', style: 'linear-gradient(135deg, #c78bff, #6a1fe0 60%, #ffd43b)' },
        { id: 'fire', name: 'เปลวไฟ', style: 'linear-gradient(135deg, #ffe14d, #ff6a00 45%, #e01818)' },
        { id: 'ice', name: 'น้ำแข็ง', style: 'linear-gradient(135deg, #ffffff, #4aa8ff)' },
        { id: 'lightning', name: 'สายฟ้า', style: 'linear-gradient(135deg, #ffe94d, #2d4bff)' },
        { id: 'ocean', name: 'คลื่นทะเล', style: 'linear-gradient(135deg, #c9fbff, #0556c9)' },
        { id: 'sakura', name: 'ซากุระ', style: 'linear-gradient(135deg, #fff0f6, #f0609b)' },
        { id: 'heart', name: 'หัวใจ', style: 'linear-gradient(135deg, #ff9db5, #e0194f)' },
        { id: 'stars', name: 'ดวงดาว', style: 'linear-gradient(135deg, #7b4dff, #ffd84d)' },
        { id: 'wings', name: 'ปีกเทวดา', style: 'linear-gradient(135deg, #ffffff, #8fb4ff)' },
        { id: 'galaxy', name: 'กาแล็กซี', style: 'linear-gradient(135deg, #1b1464, #6a2cff 45%, #e83fff)' },
        { id: 'cyber', name: 'ไซเบอร์', style: 'linear-gradient(135deg, #00e5ff, #2b6bff 50%, #ff2b6a)' },
        { id: 'blood', name: 'แวมไพร์', style: 'linear-gradient(135deg, #ff6b6b, #c00020 50%, #4a0010)' },
        { id: 'candy', name: 'ลูกกวาด', style: 'linear-gradient(135deg, #ffffff, #ff3b6b)' },
        { id: 'rainbow', name: 'รุ้ง', style: 'linear-gradient(135deg, #ff0000, #ff7f00, #ffff00, #00ff00, #0000ff, #8b00ff)' },
        { id: 'neon', name: 'นีออน', style: 'linear-gradient(135deg, #00f0ff, #7a5cff 50%, #ff2bd6)' }
    ];
    const FRAME_STYLES = {};
    FRAMES.forEach(frame => { FRAME_STYLES[frame.id] = frame.style; });
    // เล็กกว่านี้ลายละเอียดมองไม่ออก ใช้วงแหวนสีล้วน
    const FRAME_ART_MIN_SIZE = 34;
    const SPIN_FRAMES = new Set(['rainbow', 'neon', 'galaxy', 'cyber', 'candy']);
    const GLOW_FRAMES = new Set(['fire', 'lightning', 'royal', 'crown']);

    function escapeAttr(value) {
        return String(value == null ? '' : value)
            .replace(/&/g, '&amp;')
            .replace(/"/g, '&quot;')
            .replace(/'/g, '&#39;')
            .replace(/</g, '&lt;')
            .replace(/>/g, '&gt;');
    }

    // รูปจาก Google — รับเฉพาะ https://*.googleusercontent.com แล้วบังคับขนาด =s96-c
    // ใช้ทั้งฝั่ง server (ตอนเก็บ/ส่ง payload) และฝั่ง client (ก่อนใส่ลง <img>) เป็นตัวเดียวกัน
    const AVATAR_IMAGE_SIZE_SUFFIX = '=s96-c';
    const AVATAR_IMAGE_MAX_LENGTH = 1024;
    const AVATAR_IMAGE_PATH_RE = /^\/[A-Za-z0-9\-_.~\/=]+$/;

    function normalizeAvatarImageUrl(value) {
        if (typeof value !== 'string') return null;
        const raw = value.trim();
        if (!raw || raw.length > AVATAR_IMAGE_MAX_LENGTH) return null;
        let url;
        try {
            url = new URL(raw);
        } catch (error) {
            return null;
        }
        if (url.protocol !== 'https:') return null;
        if (url.username || url.password || url.port) return null;
        const host = url.hostname.toLowerCase();
        if (!/^[a-z0-9-]+(\.[a-z0-9-]+)*\.googleusercontent\.com$/.test(host)) return null;
        let path = url.pathname;
        if (!AVATAR_IMAGE_PATH_RE.test(path) || path.indexOf('..') !== -1) return null;
        // ตัดตัวเลือกขนาดเดิม (เช่น =s96-c, =s400) ทิ้งแล้วใส่ =s96-c เสมอ
        const lastSlash = path.lastIndexOf('/');
        const eq = path.indexOf('=', lastSlash);
        if (eq !== -1) path = path.slice(0, eq);
        if (path.length <= 1 || path.endsWith('/')) return null;
        return 'https://' + host + path + AVATAR_IMAGE_SIZE_SUFFIX;
    }

    /** emoji ในคลัง → รูป 3D (โหลดไม่ได้ก็กลับเป็น emoji) · นอกคลัง → ข้อความ */
    function avatarArt(value) {
        const emoji = escapeAttr(value);
        const file = AVATAR_FILES.get(String(value));
        return file
            ? '<img class="pa-art" src="/assets/avatars/' + file + '.webp" alt="' + emoji + '" loading="lazy" decoding="async" draggable="false" onerror="this.replaceWith(this.alt)">'
            : emoji;
    }

    function getFrameStyle(frameId) {
        return FRAME_STYLES[frameId] || 'none';
    }

    function hasFrame(frameId) {
        return getFrameStyle(frameId) !== 'none';
    }

    /**
     * @param {Object} player  { avatar, avatarFrame, color, playerName }
     * @param {Object} options { size: px (default 40), className, title }
     * @returns {string} HTML
     */
    function renderPlayerAvatar(player, options) {
        const p = player || {};
        const o = options || {};
        const size = Number(o.size) || 40;
        const frameId = p.avatarFrame || 'none';
        const frameStyle = getFrameStyle(frameId);
        const color = p.color || '#94a3b8';
        const title = o.title || p.displayName || p.playerName || '';
        const emoji = avatarArt(p.avatar || '👤');
        // บอทไม่มีรูปจริงเสมอ ต่อให้ payload หลุดมา
        const isBot = p.isBot || String(p.playerId || '').indexOf('bot_') === 0;
        const imageUrl = !isBot && o.image !== false ? normalizeAvatarImageUrl(p.avatarImage) : null;

        const useArt = size >= FRAME_ART_MIN_SIZE;
        const motion = !useArt || size < 40 ? '' : SPIN_FRAMES.has(frameId) ? ' pa-frame-spin' : GLOW_FRAMES.has(frameId) ? ' pa-frame-glow' : '';
        const frameLayer = frameStyle !== 'none'
            ? '<span class="pa-frame' + (useArt ? ' pa-frame-art' + motion : '') + '" style="background:' +
              (useArt ? 'url(/assets/frames/' + escapeAttr(frameId) + '.svg) center/100% 100% no-repeat' : escapeAttr(frameStyle)) + ';"></span>'
            : '';

        // รูปโหลดไม่ขึ้น (ลิงก์หมดอายุ/ถูกบล็อก) → ลบ <img> ทิ้งแล้วโชว์ emoji เดิม
        const inner = imageUrl
            ? '<img class="pa-img" src="' + escapeAttr(imageUrl) + '" alt="" width="' + size + '" height="' + size + '"' +
              ' loading="lazy" decoding="async" referrerpolicy="no-referrer" draggable="false"' +
              ' onerror="this.parentNode.classList.remove(\'pa-has-img\');this.remove();">' +
              '<span class="pa-emoji">' + emoji + '</span>'
            : emoji;

        return '<span class="player-avatar ' + escapeAttr(o.className || '') + '"' +
            ' style="width:' + size + 'px;height:' + size + 'px;font-size:' + Math.round(size * 0.5) + 'px;"' +
            ' data-frame="' + escapeAttr(frameStyle === 'none' ? 'none' : frameId) + '"' +
            (title ? ' title="' + escapeAttr(title) + '"' : '') + '>' +
                '<span class="pa-inner' + (imageUrl ? ' pa-has-img' : '') + '" style="background:' + escapeAttr(color) + '22;border-color:' + escapeAttr(color) + ';">' +
                    inner +
                '</span>' + frameLayer +
            '</span>';
    }

    /**
     * สำหรับที่ที่มีกล่อง avatar ของตัวเองอยู่แล้ว (ไม่ใช้ .player-avatar)
     * คืน <img> + emoji สำรอง ถ้ามีรูป ไม่งั้นคืน emoji ล้วน (escape แล้ว)
     */
    function renderAvatarContent(player, options) {
        const p = player || {};
        const o = options || {};
        const size = Number(o.size) || 40;
        const plain = escapeAttr(p.avatar || '👤');
        // ผู้เรียกส่ง emoji ล้วนมา = ใช้รูป 3D แทนได้ · ส่งอย่างอื่นมา (เช่นไอคอนผี) ต้องคงไว้
        const emoji = o.emojiHtml == null || o.emojiHtml === plain ? avatarArt(p.avatar || '👤') : String(o.emojiHtml);
        const isBot = p.isBot || String(p.playerId || '').indexOf('bot_') === 0;
        const imageUrl = isBot ? null : normalizeAvatarImageUrl(p.avatarImage);
        if (!imageUrl) return emoji;
        return '<span class="pa-content pa-has-img" style="width:' + size + 'px;height:' + size + 'px;">' +
            '<img class="pa-img" src="' + escapeAttr(imageUrl) + '" alt="" width="' + size + '" height="' + size + '"' +
            ' loading="lazy" decoding="async" referrerpolicy="no-referrer" draggable="false"' +
            ' onerror="this.parentNode.classList.remove(\'pa-has-img\');this.remove();">' +
            '<span class="pa-emoji">' + emoji + '</span></span>';
    }

    /**
     * ฝั่ง server: ใส่ใน payload สาธารณะด้วย `...PlayerAvatar.avatarImageField(player)`
     * ได้ { avatarImage } เฉพาะคนที่เปิดใช้รูป Google (player.avatarImage มีค่า) และไม่ใช่บอท
     * ไม่งั้นได้ {} — payload ไม่มี key นี้เลย
     */
    function avatarImageField(player) {
        if (!player || !player.avatarImage) return {};
        const playerId = String(player.playerId || player.id || '');
        if (player.isBot || playerId.indexOf('bot_') === 0) return {};
        const url = normalizeAvatarImageUrl(player.avatarImage);
        return url ? { avatarImage: url } : {};
    }

    const api = {
        avatarImageField: avatarImageField,
        AVATAR_GROUPS: AVATAR_GROUPS,
        FRAMES: FRAMES,
        FRAME_STYLES: FRAME_STYLES,
        avatarArt: avatarArt,
        getFrameStyle: getFrameStyle,
        hasFrame: hasFrame,
        normalizeAvatarImageUrl: normalizeAvatarImageUrl,
        render: renderPlayerAvatar,
        renderContent: renderAvatarContent
    };

    // ใช้ไฟล์เดียวกันทั้งเบราว์เซอร์ (window.PlayerAvatar) และ Node (require)
    if (typeof module !== 'undefined' && module.exports) {
        module.exports = api;
    } else {
        global.PlayerAvatar = api;
        global.renderPlayerAvatar = renderPlayerAvatar;
    }
})(typeof window !== 'undefined' ? window : globalThis);

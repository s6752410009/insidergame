/* เสียง + สั่น กลางสำหรับบอร์ดที่ไม่มีระบบเสียงของตัวเอง (Avalon, Coup, Spyfall, ไพ่โกหก)
 *
 * ใช้ไฟล์เสียงเดิมใน /sound และสวิตช์ปิดเสียงกลางเดียวกับโหมดอื่น (partyPlay: localStorage 'ig-sound-enabled')
 *
 *   gameCues.play('ding')            — เล่นเสียง (เคารพการปิดเสียง) + สั่นถ้ามี
 *   gameCues.feed(state.history, map) — ดู history เทียบครั้งก่อน เล่นเสียงที่แรงสุดของรายการใหม่
 *                                      ครั้งแรกที่เรียก = แค่จำ ไม่เล่น (กันเด้งตอนรีเฟรชหน้า)
 *   gameCues.bindToggle(button)      — ผูกปุ่มเปิด/ปิดเสียงกับสวิตช์กลาง
 */
(function attachGameCues(global) {
    var SOUNDS = {
        ding: { src: '/static/sound/ding.mp3', volume: 0.34 },
        dong: { src: '/static/sound/dong.mp3', volume: 0.3 },
        go: { src: '/static/sound/go.mp3', volume: 0.22 },
        popup: { src: '/static/sound/popup.mp3', volume: 0.2 },
        tada: { src: '/static/sound/tada.mp3', volume: 0.3 }
    };
    var HAPTICS = {
        tap: 12,
        good: [15, 40, 20],
        bad: [40, 50, 40],
        big: [20, 60, 30, 60, 45]
    };
    var lastPlayedAt = 0;
    var seen = {};

    function enabled() {
        if (global.partyPlay && typeof global.partyPlay.isSoundEnabled === 'function') {
            return global.partyPlay.isSoundEnabled();
        }
        try { return global.localStorage.getItem('ig-sound-enabled') !== 'off'; } catch (error) { return true; }
    }

    function play(sound, haptic) {
        var now = Date.now();
        // กันเสียงซ้อนกันเมื่อ state หลายก้อนมาติด ๆ
        if (now - lastPlayedAt < 350) return;
        lastPlayedAt = now;
        if (haptic && typeof global.gameHaptic === 'function' && HAPTICS[haptic]) {
            global.gameHaptic(HAPTICS[haptic]);
        }
        if (!sound || !enabled() || !SOUNDS[sound]) return;
        try {
            var cue = new Audio(SOUNDS[sound].src);
            cue.volume = SOUNDS[sound].volume;
            var result = cue.play();
            if (result && typeof result.catch === 'function') result.catch(function() {});
        } catch (error) {}
    }

    function keyOf(item) { return String(item && item.at) + '|' + String(item && item.text); }

    // map: { kind: { sound, haptic, rank } } — kind อ่านจาก item.kind || item.tone
    function feed(channel, history, map) {
        var list = Array.isArray(history) ? history : [];
        var newestKey = list.length ? keyOf(list[0]) : '';
        var prevKey = seen[channel];
        seen[channel] = newestKey;
        if (prevKey === undefined) return null; // ครั้งแรก: จำไว้เฉย ๆ
        if (!newestKey || newestKey === prevKey) return null;
        var best = null;
        for (var i = 0; i < list.length; i += 1) {
            if (keyOf(list[i]) === prevKey) break;
            var def = map[list[i].kind] || map[list[i].tone];
            if (def && (!best || (def.rank || 0) > (best.rank || 0))) best = def;
        }
        if (best) play(best.sound, best.haptic);
        return best;
    }

    function bindToggle(button) {
        var node = typeof button === 'string' ? document.querySelector(button) : button;
        if (!node) return;
        function paint() {
            var on = enabled();
            node.setAttribute('aria-pressed', on ? 'true' : 'false');
            node.setAttribute('aria-label', on ? 'ปิดเสียงเกม' : 'เปิดเสียงเกม');
            node.title = on ? 'ปิดเสียงเกม' : 'เปิดเสียงเกม';
        }
        paint();
        node.addEventListener('click', function() {
            var next = !enabled();
            if (global.partyPlay && typeof global.partyPlay.setSoundEnabled === 'function') {
                global.partyPlay.setSoundEnabled(next);
            } else {
                try { global.localStorage.setItem('ig-sound-enabled', next ? 'on' : 'off'); } catch (error) {}
            }
            paint();
            if (next) play('dong', 'tap');
        });
    }

    global.gameCues = { play: play, feed: feed, bindToggle: bindToggle, isEnabled: enabled };
})(typeof window !== 'undefined' ? window : globalThis);

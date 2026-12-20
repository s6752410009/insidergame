/**
 * ศึกปากซอย — เสียง: เสียงสั้นสังเคราะห์เอง + จังหวะกลองเบาๆ ตอนสู้ · เสียงใหญ่ใช้ไฟล์ของเว็บ
 * เปิด/ปิดด้วยสวิตช์เสียงกลางของเว็บตัวเดียวกัน
 */
(function () {
    'use strict';
    let ac = null, master = null, beat = null, noiseBuf = null;
    const last = {};
    const on = () => {
        if (window.partyPlay && typeof window.partyPlay.isSoundEnabled === 'function') return window.partyPlay.isSoundEnabled();
        try { return localStorage.getItem('ig-sound-enabled') !== 'off'; } catch (e) { return true; }
    };
    function ready() {
        if (!on()) return null;
        if (!ac) {
            const Ctx = window.AudioContext || window.webkitAudioContext; if (!Ctx) return null;
            try { ac = new Ctx(); } catch (e) { return null; }
            master = ac.createGain(); master.gain.value = 0.45; const squash = ac.createDynamicsCompressor(); master.connect(squash); squash.connect(ac.destination);
        }
        if (ac.state !== 'running' && ac.state !== 'closed') ac.resume().catch(() => {});
        return ac;
    }
    function gate(name, gap) { const now = performance.now() / 1000; if (last[name] && now - last[name] < gap) return false; last[name] = now; return true; }
    function tone(freq, dur, type, vol, to, at) {
        if (!ready()) return;
        const t = ac.currentTime + (at || 0), o = ac.createOscillator(), v = ac.createGain();
        o.type = type; o.frequency.setValueAtTime(freq, t); if (to) o.frequency.exponentialRampToValueAtTime(to, t + dur);
        v.gain.setValueAtTime(0.0001, t); v.gain.exponentialRampToValueAtTime(vol, t + 0.008); v.gain.exponentialRampToValueAtTime(0.0001, t + dur);
        o.connect(v); v.connect(master); o.start(t); o.stop(t + dur + 0.02);
    }
    function noise(dur, vol, freq, at, to) {
        if (!ready()) return;
        if (!noiseBuf) { noiseBuf = ac.createBuffer(1, ac.sampleRate, ac.sampleRate); const d = noiseBuf.getChannelData(0); for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1; }
        const t = ac.currentTime + (at || 0), s = ac.createBufferSource(), f = ac.createBiquadFilter(), v = ac.createGain();
        s.buffer = noiseBuf; s.loop = true; f.type = 'lowpass'; f.frequency.setValueAtTime(freq, t); f.frequency.exponentialRampToValueAtTime(to || Math.max(80, freq / 6), t + dur);
        v.gain.setValueAtTime(vol, t); v.gain.exponentialRampToValueAtTime(0.0001, t + dur);
        s.connect(f); f.connect(v); v.connect(master); s.start(t); s.stop(t + dur);
    }
    const chord = (root, list, gap, dur, type, vol) => list.forEach((n, i) => tone(root * Math.pow(2, n / 12), dur, type, vol, 0, i * gap));
    const SFX = {
        ui() { tone(600, 0.05, 'triangle', 0.12, 800); }, no() { if (gate('no', 0.2)) tone(190, 0.12, 'square', 0.07, 140); },
        deploy() { tone(300, 0.12, 'triangle', 0.26, 760); noise(0.08, 0.12, 1800); },
        hit() { if (gate('hit', 0.075)) { noise(0.06, 0.2, 2600); tone(170, 0.07, 'triangle', 0.16, 80); } },
        strong() { if (gate('strong', 0.09)) { noise(0.09, 0.3, 3600); tone(250, 0.11, 'square', 0.09, 80); } },
        shot() { if (gate('shot', 0.1)) tone(520, 0.08, 'sine', 0.1, 1100); },
        fire() { noise(0.2, 0.5, 2200); tone(170, 0.22, 'sine', 0.4, 50); },
        splat() { noise(0.24, 0.4, 1400); tone(130, 0.2, 'sine', 0.3, 46); },
        combo() { if (gate('combo', 0.16)) chord(587, [0, 4, 7, 12], 0.045, 0.14, 'triangle', 0.15); },
        coin() { if (gate('coin', 0.12)) tone(1180, 0.08, 'triangle', 0.08, 1560); },
        up() { chord(440, [0, 5, 9, 12], 0.05, 0.16, 'triangle', 0.18); },
        foeDie() { if (gate('foeDie', 0.07)) tone(420, 0.16, 'sine', 0.13, 110); },
        ourDie() { if (gate('ourDie', 0.12)) tone(300, 0.26, 'triangle', 0.15, 110); },
        boss() { tone(80, 1.1, 'sawtooth', 0.24, 42); tone(84, 1.1, 'sawtooth', 0.2, 45); noise(0.9, 0.2, 500); },
        bossDie() { noise(0.9, 0.5, 2400); chord(262, [0, 4, 7, 12, 16], 0.09, 0.4, 'triangle', 0.2); },
        warn() { if (gate('warn', 0.35)) { tone(740, 0.09, 'square', 0.07); tone(740, 0.09, 'square', 0.07, 0, 0.14); } },
        slam() { noise(0.4, 0.5, 900); tone(90, 0.4, 'sine', 0.45, 36); },
        cart() { if (gate('cart', 0.2)) { noise(0.12, 0.35, 900); tone(140, 0.16, 'square', 0.12, 70); } },
        gate() { if (gate('gate', 0.12)) tone(120, 0.1, 'triangle', 0.14, 70); },
        stagger() { chord(392, [0, 7, 12], 0.07, 0.3, 'square', 0.09); noise(0.3, 0.3, 3000); },
        order() { chord(440, [0, 7], 0.07, 0.12, 'square', 0.07); },
        howl() { if (gate('howl', 0.5)) tone(330, 0.5, 'sine', 0.13, 620); },
        airhorn() { [311, 392, 466].forEach(f => { tone(f, 0.75, 'sawtooth', 0.12); }); },
        ability() { chord(523, [0, 4, 7, 11, 12], 0.05, 0.3, 'triangle', 0.17); },
        train() { [0, 0.34].forEach(t => { tone(311, 0.28, 'sawtooth', 0.09, 0, t); tone(415, 0.28, 'sawtooth', 0.09, 0, t); }); },
        zap() { noise(0.25, 0.35, 8000); tone(1600, 0.12, 'square', 0.08, 300); }, water() { noise(0.9, 0.3, 700, 0, 1600); },
        reload() { if (gate('reload', 0.15)) { noise(0.05, 0.25, 3000); tone(660, 0.09, 'triangle', 0.16, 990, 0.04); } },
        ready() { tone(880, 0.1, 'sine', 0.14, 1320); }, star(i) { tone(660 * Math.pow(2, i * 4 / 12), 0.3, 'triangle', 0.25); },
        lose() { [0, -3, -7].forEach((n, i) => tone(392 * Math.pow(2, n / 12), 0.3, 'triangle', 0.2, 0, i * 0.18)); }
    };
    /** จังหวะพื้น: กลอง + เบสสั้นๆ ตั้งล่วงหน้าทีละห้อง · level 0 ปกติ 1 บอส/รถเข็นใกล้พัง */
    function music(level) {
        if (!on() || !ready()) { stop(); return; }
        if (!beat) beat = { at: ac.currentTime + 0.1, n: 0 };
        const step = level ? 0.17 : 0.2, bass = [0, 0, 7, 0, 3, 3, 10, 7];
        if (beat.at < ac.currentTime) beat.at = ac.currentTime + 0.05;
        while (beat.at < ac.currentTime + 0.35) {
            const i = beat.n % 16, at = beat.at - ac.currentTime;
            if (i % 4 === 0) tone(level ? 96 : 88, 0.14, 'sine', 0.17, 42, at);
            if (i % 4 === 2) noise(0.04, 0.035, 6500, at);
            if (i % 2 === 0) tone(110 * Math.pow(2, bass[(beat.n >> 2) % 8] / 12), 0.15, 'triangle', 0.05, 0, at);
            beat.n++; beat.at += step;
        }
    }
    function stop() { beat = null; if (ac && ac.state === 'running') ac.suspend().catch(() => {}); }
    function play(name, arg) { if (SFX[name] && on()) SFX[name](arg); }
    function cue(name) { if (!on()) return; const a = new Audio('/static/sound/' + name + '.mp3'); a.volume = 0.3; const p = a.play(); if (p && p.catch) p.catch(() => {}); }
    function haptic(p) { if (typeof window.gameHaptic === 'function') window.gameHaptic(p); }
    window.SoiSound = { play, cue, haptic, music, stop, unlock: ready, enabled: on };
})();

/**
 * สี่แยกวุ่นวาย — เสียง: เหตุการณ์ใหญ่ใช้ gameCues ของเว็บ, เสียงสั้นในเกมสังเคราะห์เอง
 * เปิด/ปิดด้วยสวิตช์เสียงกลางของเว็บ (gameCues / partyPlay) ตัวเดียวกัน
 */
(function () {
    'use strict';
    let ac = null, master = null, hum = null, siren = null;
    const last = {};
    const on = () => {
        if (window.partyPlay && typeof window.partyPlay.isSoundEnabled === 'function') return window.partyPlay.isSoundEnabled();
        try { return localStorage.getItem('ig-sound-enabled') !== 'off'; } catch (e) { return true; }
    };
    function ready() {
        if (!on()) return null;
        if (!ac) {
            const Ctx = window.AudioContext || window.webkitAudioContext;
            if (!Ctx) return null;
            try { ac = new Ctx(); } catch (e) { return null; }
            master = ac.createGain(); master.gain.value = 0.5; master.connect(ac.destination);
        }
        if (ac.state === 'suspended') ac.resume().catch(() => {});
        return ac;
    }
    /** gap = ห่างจากเสียงเดิมอย่างน้อยกี่วินาที (กันเสียงถมกัน) */
    function gate(name, gap) { const now = performance.now() / 1000; if (last[name] && now - last[name] < gap) return false; last[name] = now; return true; }
    function tone(freq, dur, type, vol, to, at) {
        if (!ready()) return;
        const t = ac.currentTime + (at || 0), o = ac.createOscillator(), v = ac.createGain();
        o.type = type; o.frequency.setValueAtTime(freq, t); if (to) o.frequency.exponentialRampToValueAtTime(to, t + dur);
        v.gain.setValueAtTime(0.0001, t); v.gain.exponentialRampToValueAtTime(vol, t + 0.008); v.gain.exponentialRampToValueAtTime(0.0001, t + dur);
        o.connect(v); v.connect(master); o.start(t); o.stop(t + dur + 0.02);
    }
    let noiseBuf = null;
    function noise(dur, vol, freq, at) {
        if (!ready()) return;
        if (!noiseBuf) { noiseBuf = ac.createBuffer(1, ac.sampleRate, ac.sampleRate); const d = noiseBuf.getChannelData(0); for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1; }
        const t = ac.currentTime + (at || 0), s = ac.createBufferSource(), f = ac.createBiquadFilter(), v = ac.createGain();
        s.buffer = noiseBuf; s.loop = true; f.type = 'lowpass'; f.frequency.setValueAtTime(freq, t); f.frequency.exponentialRampToValueAtTime(Math.max(80, freq / 6), t + dur);
        v.gain.setValueAtTime(vol, t); v.gain.exponentialRampToValueAtTime(0.0001, t + dur);
        s.connect(f); f.connect(v); v.connect(master); s.start(t); s.stop(t + dur);
    }
    const SFX = {
        tap() { tone(880, 0.05, 'triangle', 0.22, 1250); },
        hold() { tone(420, 0.12, 'square', 0.07, 260); },
        green() { if (gate('green', 0.08)) tone(660, 0.07, 'sine', 0.12, 990); },
        clear(combo) { if (gate('clear', 0.07)) tone(520 + Math.min(24, combo || 0) * 22, 0.09, 'sine', 0.1, 700 + Math.min(24, combo || 0) * 26); },
        combo() { [0, 4, 7, 12].forEach((n, i) => tone(523 * Math.pow(2, n / 12), 0.12, 'triangle', 0.16, 0, i * 0.055)); },
        wave() { if (gate('wave', 0.3)) [0, 5, 9, 14].forEach((n, i) => tone(440 * Math.pow(2, n / 12), 0.18, 'sine', 0.15, 0, i * 0.06)); },
        horn(level) { if (gate('horn', level > 1 ? 0.45 : 0.9)) { const v = level > 1 ? 0.085 : 0.05, d = level > 1 ? 0.34 : 0.15; tone(392, d, 'sawtooth', v); tone(494, d, 'sawtooth', v); } },
        crash() { noise(0.55, 0.6, 3800); tone(150, 0.4, 'square', 0.22, 42); [0.05, 0.11, 0.2].forEach(t => tone(1900 + t * 4000, 0.07, 'square', 0.05, 900, t)); },
        heart() { tone(330, 0.2, 'triangle', 0.24, 190); tone(220, 0.34, 'triangle', 0.22, 110, 0.14); },
        warn() { if (gate('warn', 0.4)) { tone(740, 0.1, 'square', 0.07); tone(740, 0.1, 'square', 0.07, 0, 0.16); } },
        train() { [0, 0.34].forEach(t => { tone(311, 0.28, 'sawtooth', 0.09, 0, t); tone(415, 0.28, 'sawtooth', 0.09, 0, t); }); },
        boat() { if (gate('boat', 1)) { tone(130, 0.7, 'sawtooth', 0.12); tone(164, 0.7, 'sawtooth', 0.08); } },
        spark() { noise(0.07, 0.3, 7000); tone(1600, 0.05, 'square', 0.08, 400); },
        power() { tone(180, 0.5, 'sawtooth', 0.1, 900); },
        tool() { tone(500, 0.16, 'triangle', 0.2, 1200); tone(750, 0.2, 'triangle', 0.14, 1600, 0.06); },
        tick() { tone(700, 0.06, 'square', 0.08); }, go() { tone(1050, 0.22, 'square', 0.09); },
        star(i) { tone(660 * Math.pow(2, i * 4 / 12), 0.3, 'triangle', 0.25); tone(1320 * Math.pow(2, i * 4 / 12), 0.22, 'sine', 0.1, 0, 0.04); },
        coin() { if (gate('coin', 0.05)) tone(1180, 0.08, 'square', 0.06, 1560); },
        ui() { tone(600, 0.04, 'sine', 0.1, 760); }, lose() { [0, -3, -7].forEach((n, i) => tone(392 * Math.pow(2, n / 12), 0.28, 'triangle', 0.2, 0, i * 0.17)); }
    };
    /** เสียงพื้น: เครื่องยนต์เบาๆ ตามจำนวนรถ + ไซเรน */
    function ambience(cars, hasSiren) {
        if (!on() || !ac) { stop(); return; }
        if (!hum) { const o = ac.createOscillator(), o2 = ac.createOscillator(), f = ac.createBiquadFilter(), v = ac.createGain(); o.type = 'sawtooth'; o2.type = 'sawtooth'; o.frequency.value = 46; o2.frequency.value = 61.5; f.type = 'lowpass'; f.frequency.value = 150; v.gain.value = 0; o.connect(f); o2.connect(f); f.connect(v); v.connect(master); o.start(); o2.start(); hum = { o, o2, v }; }
        hum.v.gain.setTargetAtTime(Math.min(0.11, 0.02 + cars * 0.0022), ac.currentTime, 0.4);
        if (hasSiren && !siren) { const o = ac.createOscillator(), l = ac.createOscillator(), lg = ac.createGain(), v = ac.createGain(); o.type = 'triangle'; o.frequency.value = 760; l.type = 'sine'; l.frequency.value = 0.9; lg.gain.value = 190; v.gain.value = 0; l.connect(lg); lg.connect(o.frequency); o.connect(v); v.connect(master); o.start(); l.start(); v.gain.setTargetAtTime(0.06, ac.currentTime, 0.2); siren = { o, l, v }; }
        if (!hasSiren && siren) { const s = siren; siren = null; s.v.gain.setTargetAtTime(0, ac.currentTime, 0.15); setTimeout(() => { try { s.o.stop(); s.l.stop(); } catch (e) { /* หยุดแล้ว */ } }, 700); }
    }
    function stop() {
        if (hum) { try { hum.o.stop(); hum.o2.stop(); } catch (e) { /* หยุดแล้ว */ } hum.v.disconnect(); hum = null; }
        if (siren) { try { siren.o.stop(); siren.l.stop(); } catch (e) { /* หยุดแล้ว */ } siren.v.disconnect(); siren = null; }
        if (ac && ac.state === 'running') ac.suspend().catch(() => {});
    }
    function play(name, arg) { if (SFX[name] && on()) SFX[name](arg); }
    /** เสียงใหญ่ของเว็บ (mp3) */
    function cue(name) { if (!on()) return; const a = new Audio('/static/sound/' + name + '.mp3'); a.volume = 0.3; const p = a.play(); if (p && p.catch) p.catch(() => {}); }
    function haptic(p) { if (typeof window.gameHaptic === 'function') window.gameHaptic(p); }
    window.TrafficSound = { play, cue, haptic, ambience, stop, unlock: ready, enabled: on };
})();

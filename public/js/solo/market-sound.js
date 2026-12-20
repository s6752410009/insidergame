/**
 * ตลาดนัดไม่มีวันหลับ — เสียง: เสียงสั้นสังเคราะห์เอง + ช่องเพลง (music/music.json ยังไม่มีไฟล์)
 * เปิด/ปิดด้วยสวิตช์เสียงกลางของเว็บตัวเดียวกัน (partyPlay / ig-sound-enabled) · สั่นผ่าน gameHaptic
 */
(function () {
    'use strict';
    const KEY = 'market:feel:v1', feel = Object.assign({ music: true, haptic: true }, (() => { try { return JSON.parse(localStorage.getItem(KEY)) || {}; } catch (e) { return {}; } })());
    const keep = () => { try { localStorage.setItem(KEY, JSON.stringify(feel)); } catch (e) { /* จำไม่ได้ก็ไม่เป็นไร */ } };
    let ac = null, master = null, noiseBuf = null;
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
            master = ac.createGain(); master.gain.value = .4; const squash = ac.createDynamicsCompressor(); master.connect(squash); squash.connect(ac.destination);
        }
        if (ac.state !== 'running' && ac.state !== 'closed' && !document.hidden) ac.resume().catch(() => {});
        return ac;
    }
    function gate(name, gap) { const now = performance.now() / 1000; if (last[name] && now - last[name] < gap) return false; last[name] = now; return true; }
    function tone(freq, dur, type, vol, to, at) {
        if (!ready()) return;
        const t = ac.currentTime + (at || 0), o = ac.createOscillator(), v = ac.createGain();
        o.type = type; o.frequency.setValueAtTime(freq, t); if (to) o.frequency.exponentialRampToValueAtTime(to, t + dur);
        v.gain.setValueAtTime(.0001, t); v.gain.exponentialRampToValueAtTime(vol, t + .008); v.gain.exponentialRampToValueAtTime(.0001, t + dur);
        o.connect(v); v.connect(master); o.start(t); o.stop(t + dur + .02);
    }
    function noise(dur, vol, freq, at, to) {
        if (!ready()) return;
        if (!noiseBuf) { noiseBuf = ac.createBuffer(1, ac.sampleRate, ac.sampleRate); const d = noiseBuf.getChannelData(0); for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1; }
        const t = ac.currentTime + (at || 0), s = ac.createBufferSource(), f = ac.createBiquadFilter(), v = ac.createGain();
        s.buffer = noiseBuf; s.loop = true; f.type = 'lowpass'; f.frequency.setValueAtTime(freq, t); if (to) f.frequency.exponentialRampToValueAtTime(to, t + dur);
        v.gain.setValueAtTime(vol, t); v.gain.exponentialRampToValueAtTime(.0001, t + dur); s.connect(f); f.connect(v); v.connect(master); s.start(t); s.stop(t + dur);
    }
    const run = (root, list, gap, dur, type, vol) => list.forEach((n, i) => tone(root * Math.pow(2, n / 12), dur, type, vol, 0, i * gap));
    let step = 0;
    const SFX = {
        ui() { tone(620, .05, 'triangle', .1, 820); }, no() { if (gate('no', .2)) tone(200, .12, 'square', .06, 150); },
        buy() { if (!gate('buy', .05)) return; step = performance.now() - (SFX.t || 0) < 600 ? Math.min(12, step + 1) : 0; SFX.t = performance.now(); tone(520 * Math.pow(2, step / 12), .08, 'triangle', .18, 780 * Math.pow(2, step / 12)); tone(1560, .05, 'sine', .05, 2100, .03); },
        open() { run(392, [0, 4, 7, 12], .07, .22, 'triangle', .18); noise(.25, .14, 3200); },
        tier() { run(523, [0, 4, 7, 12, 16], .06, .28, 'triangle', .18); noise(.35, .2, 6000); },
        coin() { if (gate('coin', .06)) tone(1180 + Math.random() * 160, .07, 'triangle', .09, 1660); },
        shout(n) { if (gate('shout', .07)) { tone(330 + Math.min(260, (n || 0) * 4), .1, 'sawtooth', .05, 520 + Math.min(300, (n || 0) * 4)); tone(1240, .06, 'triangle', .08, 1700, .03); } },
        bank() { [0, .06, .12, .18, .24, .32].forEach((t, i) => tone(1100 + i * 130, .09, 'triangle', .1, 1500 + i * 130, t)); noise(.3, .1, 5000); },
        bell() { if (gate('bell', 1)) { tone(1046, .5, 'sine', .16); tone(1568, .5, 'sine', .09, 0, .12); } },
        good() { run(440, [0, 5, 9, 12], .06, .2, 'triangle', .16); }, bad() { run(330, [0, -3, -7], .12, .22, 'triangle', .12); },
        pick() { tone(300, .08, 'triangle', .14, 480); }, drop() { tone(220, .09, 'triangle', .2, 120); noise(.06, .12, 1400); },
        gold() { run(523, [0, 4, 7, 12, 16, 19], .05, .34, 'triangle', .18); noise(.5, .25, 7000); tone(130, .4, 'sine', .25, 60); },
        level() { run(392, [0, 4, 7, 11, 12], .08, .35, 'triangle', .17); }, hire() { run(587, [0, 7, 4, 12], .08, .16, 'triangle', .15); },
        star() { run(660, [0, 4, 7], .1, .3, 'triangle', .18); }, train() { [0, .34].forEach(t => { tone(311, .28, 'sawtooth', .08, 0, t); tone(415, .28, 'sawtooth', .08, 0, t); }); }
    };
    // ---------- เพลง ----------
    // ไฟล์อยู่ใน music/ และต้องมีชื่อใน music.json · ชื่อ: market (ปกติ), gold (นาทีทอง), หรือรหัสทำเล เช่น float · ไม่มีไฟล์ = เงียบ
    const MUSIC = '/assets/games/solo/market/music/', LEVEL = .28, FADE = .9, V = '?v=' + encodeURIComponent((window.MARKET_BOOT || {}).build || '');
    const tracks = {};
    let list = null, loading = false, now = null, want = [];
    async function load(name) {
        const t = list && list[name];
        if (!t || !t.file || tracks[name]) return;
        tracks[name] = { wait: true };
        try {
            const r = await fetch(MUSIC + t.file + V), data = await r.arrayBuffer();
            const buffer = await new Promise((ok, no) => { const p = ac.decodeAudioData(data, ok, no); if (p && p.catch) p.catch(no); });
            tracks[name] = { buffer, start: t.start || 0, end: t.end || buffer.duration, gain: t.gain || 1 }; follow();
        } catch (e) { tracks[name] = { dead: true }; }
    }
    function follow() {
        const name = on() && feel.music ? want.find(x => tracks[x] && tracks[x].buffer) || null : null;
        if ((now && now.name) === name || (!now && !name)) return;
        if (now) { const t = ac.currentTime; now.g.gain.cancelScheduledValues(t); now.g.gain.setValueAtTime(now.g.gain.value, t); now.g.gain.linearRampToValueAtTime(.0001, t + FADE); try { now.src.stop(t + FADE + .05); } catch (e) { /* หยุดแล้ว */ } now = null; }
        if (!name || !ready()) return;
        const t = tracks[name], src = ac.createBufferSource(), g = ac.createGain(), at = ac.currentTime;
        src.buffer = t.buffer; src.loop = true; src.loopStart = t.start; src.loopEnd = t.end; g.gain.setValueAtTime(.0001, at); g.gain.linearRampToValueAtTime(t.gain * LEVEL, at + FADE); src.connect(g); g.connect(ac.destination); src.start(at, t.start);
        now = { name, src, g };
    }
    /** ชื่อเพลงที่อยากได้ เรียงตามลำดับ (ตัวแรกที่มีไฟล์ได้เล่น) */
    async function scene(names) {
        want = names;
        if (!ac || !on() || !feel.music) { if (ac) follow(); return; }
        if (!list && !loading) { loading = true; try { const r = await fetch(MUSIC + 'music.json' + V); list = r.ok ? (await r.json()).tracks || {} : {}; } catch (e) { list = {}; } }
        if (list) want.forEach(load);
        follow();
    }
    document.addEventListener('visibilitychange', () => { if (!ac) return; if (document.hidden) { if (ac.state === 'running') ac.suspend().catch(() => {}); } else if (on()) ac.resume().catch(() => {}); });
    function play(name, arg) { if (SFX[name] && on() && !document.hidden) SFX[name](arg); }
    function haptic(p) { if (feel.haptic && typeof window.gameHaptic === 'function') window.gameHaptic(p); }
    function setSound(v) { if (window.partyPlay && typeof window.partyPlay.setSoundEnabled === 'function') window.partyPlay.setSoundEnabled(v); else { try { localStorage.setItem('ig-sound-enabled', v ? 'on' : 'off'); } catch (e) { /* จำไม่ได้ */ } } if (ac) follow(); }
    function set(k, v) { feel[k] = v; keep(); if (k === 'music') scene(want); }
    window.MarketSound = { play, haptic, scene, unlock: ready, enabled: on, setSound, set, feel, get tracks() { return list; } };
})();

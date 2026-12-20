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
        cast() { tone(392, 0.16, 'triangle', 0.22, 784); noise(0.14, 0.2, 3200); }, castGold() { chord(523, [0, 4, 7, 12, 16], 0.04, 0.22, 'triangle', 0.2); noise(0.3, 0.32, 5000); tone(120, 0.3, 'sine', 0.3, 50); },
        ready() { tone(880, 0.1, 'sine', 0.14, 1320); }, star(i) { tone(660 * Math.pow(2, i * 4 / 12), 0.3, 'triangle', 0.25); },
        lose() { [0, -3, -7].forEach((n, i) => tone(392 * Math.pow(2, n / 12), 0.3, 'triangle', 0.2, 0, i * 0.18)); }
    };
    // ---------- เพลง: hub / battle / boss ----------
    // ไฟล์อยู่ใน music/ และต้องมีชื่อใน music.json · ยังไม่มี/ยังโหลดไม่เสร็จ = ใช้จังหวะสังเคราะห์ (เฉพาะตอนสู้)
    const MUSIC = '/assets/games/solo/soi/music/', LEVEL = 0.3, FADE = 0.9, V = '?v=' + encodeURIComponent((window.SOI_BOOT || {}).build || '');
    const tracks = {}, from = {};                  // ชื่อ → { buffer, start, end, gain } · ตำแหน่งที่เล่นค้างไว้
    let bus = null, duckG = null, now = null, want = null, loading = false, bossAt = -99;
    let musicOn = true; try { musicOn = localStorage.getItem('soi:music:v1') !== 'off'; } catch (e) { /* ปิดที่เก็บไว้ */ }
    function wire() { if (bus) return; bus = ac.createGain(); bus.gain.value = LEVEL; duckG = ac.createGain(); duckG.connect(bus); bus.connect(ac.destination); }
    /** ตัดความเงียบหัวท้ายที่ตัวเข้ารหัส mp3 เติมมา ไม่งั้นวนแล้วสะดุด */
    function edges(b) {
        const chans = []; for (let i = 0; i < b.numberOfChannels; i++) chans.push(b.getChannelData(i));
        const loud = i => chans.some(d => Math.abs(d[i]) > 0.0015), max = Math.floor(b.sampleRate * 0.15); let a = 0, z = b.length - 1;
        while (a < max && !loud(a)) a++; while (b.length - 1 - z < max && !loud(z)) z--;
        return { start: a < max ? a / b.sampleRate : 0, end: b.length - 1 - z < max ? (z + 1) / b.sampleRate : b.duration };
    }
    async function loadMusic() {
        if (loading || !musicOn) return; loading = true;
        let list = null; try { const r = await fetch(MUSIC + 'music.json' + V); list = r.ok ? (await r.json()).tracks : null; } catch (e) { loading = false; return; }
        for (const name of ['battle', 'hub', 'boss']) { // ทีละไฟล์ เพลงตอนสู้มาก่อน ไม่แย่งเน็ตกับภาพ
            const t = list && list[name]; if (!t || !t.file || tracks[name]) continue;
            try {
                const r = await fetch(MUSIC + t.file + V); if (!r.ok) continue;
                const data = await r.arrayBuffer(), buffer = await new Promise((ok, no) => { const p = ac.decodeAudioData(data, ok, no); if (p && p.catch) p.catch(no); }), e = edges(buffer);
                tracks[name] = { buffer, start: t.start === undefined ? e.start : t.start, end: t.end === undefined ? e.end : t.end, gain: t.gain || 1 }; follow();
            } catch (e) { /* ไฟล์นี้ใช้ไม่ได้: เล่นจังหวะสังเคราะห์ต่อ */ }
        }
    }
    function fadeOut(p, sec) {
        const t = ac.currentTime, len = p.t.end - p.t.start; from[p.name] = p.t.start + ((p.offset - p.t.start) + (t - p.at)) % len;
        p.g.gain.cancelScheduledValues(t); p.g.gain.setValueAtTime(p.g.gain.value, t); p.g.gain.linearRampToValueAtTime(0.0001, t + sec); try { p.src.stop(t + sec + 0.05); } catch (e) { /* หยุดไปแล้ว */ }
    }
    /** ให้เพลงที่เล่นอยู่ตรงกับที่ต้องการ (เฟดสลับ) */
    function follow() {
        const name = on() && musicOn && want && (tracks[want] ? want : want === 'boss' && tracks.battle ? 'battle' : null);
        if ((now ? now.name : null) === (name || null)) return;
        if (now) { fadeOut(now, name ? FADE : 0.25); now = null; }
        if (!name || !ready()) return;
        wire(); beat = null; const t = tracks[name], src = ac.createBufferSource(), g = ac.createGain(), at = ac.currentTime, offset = name === 'boss' ? t.start : from[name] || t.start;
        src.buffer = t.buffer; src.loop = true; src.loopStart = t.start; src.loopEnd = t.end; g.gain.setValueAtTime(0.0001, at); g.gain.linearRampToValueAtTime(t.gain, at + FADE); src.connect(g); g.connect(duckG); src.start(at, offset);
        now = { name, src, g, t, at, offset };
    }
    /** 'hub' | 'battle' | 'boss' | null = หยุด · เรียกซ้ำทุกเฟรมได้ */
    function scene(name) {
        if (name === 'boss') bossAt = performance.now(); else if (name === 'battle' && want === 'boss' && performance.now() - bossAt < 4000) name = 'boss'; // ไม่สลับไปมาถี่ๆ
        if (name !== want) want = name;
        if (want && ac && on()) loadMusic();
        follow(); if (!now && musicOn && (want === 'battle' || want === 'boss')) drums(want === 'boss'); else if (!want) beat = null;
    }
    const DUCK = { castGold: [0.5, 0.45], fire: [0.55, 0.3], boss: [0.25, 1.3], bossDie: [0.25, 1.2], slam: [0.45, 0.45], airhorn: [0.4, 0.8], lose: [0.2, 1.4], tada: [0.2, 2], train: [0.45, 0.7] };
    function duck(name) { const d = DUCK[name]; if (!d || !now) return; const t = ac.currentTime, p = duckG.gain; p.cancelScheduledValues(t); p.setValueAtTime(p.value, t); p.linearRampToValueAtTime(d[0], t + 0.04); p.setValueAtTime(d[0], t + 0.04 + d[1]); p.linearRampToValueAtTime(1, t + 0.04 + d[1] + 0.35); }
    function setMusic(v) { musicOn = Boolean(v); try { localStorage.setItem('soi:music:v1', musicOn ? 'on' : 'off'); } catch (e) { /* จำไม่ได้ */ } if (musicOn && want) { ready(); scene(want); } else follow(); }
    /** จังหวะสังเคราะห์: กลอง + เบสสั้นๆ ตั้งล่วงหน้าทีละห้อง · level 1 = บอส/รถเข็นใกล้พัง */
    function drums(level) {
        if (!on() || !ready()) { beat = null; return; }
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
    function stop() { scene(null); beat = null; }
    document.addEventListener('visibilitychange', () => { if (document.hidden && ac && ac.state === 'running') ac.suspend().catch(() => {}); else if (!document.hidden && now && ac) ac.resume().catch(() => {}); });
    // สวิตช์เสียงกลางเปลี่ยนจากที่อื่น: เพลงต้องเงียบตามทันที
    setInterval(() => { if (!document.hidden && (now || want === 'hub')) { if (!on() && now) follow(); else if (on() && !now && want === 'hub' && ac) scene('hub'); } }, 400);
    function play(name, arg) { if (SFX[name] && on()) { SFX[name](arg); duck(name); } }
    function cue(name) { if (!on()) return; duck(name); const a = new Audio('/static/sound/' + name + '.mp3'); a.volume = 0.3; const p = a.play(); if (p && p.catch) p.catch(() => {}); }
    function haptic(p) { if (typeof window.gameHaptic === 'function') window.gameHaptic(p); }
    window.SoiSound = { play, cue, haptic, scene, stop, unlock: ready, enabled: on, setMusic, get music() { return musicOn; }, get playing() { return now ? now.name : null; }, tracks };
})();

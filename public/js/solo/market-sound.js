/**
 * ตลาดนัดไม่มีวันหลับ — เสียง: เสียงสั้นและเพลงคลอสังเคราะห์เอง + ช่องไฟล์เพลง (music/music.json มาแทนเพลงคลอเมื่อมีไฟล์)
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
    // ไฟล์อยู่ใน music/ และต้องมีชื่อใน music.json · ชื่อ: market (ปกติ), gold (นาทีทอง), หรือรหัสทำเล เช่น float · ไม่มีไฟล์ = เพลงคลอสังเคราะห์ (stroll)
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
    // ---------- เพลงคลอ ----------
    // ทำนองแต่งเองสำหรับเกมนี้: จังหวะสามเดินเล่นแบบงานวัดตอนค่ำ เสียงเคาะไม้นุ่มๆ เบส และฉาบเบา · นาทีทองเร็วและใสขึ้น · แต่ละทำเลคนละคีย์
    // ตัวเลข = ครึ่งเสียงจากโน้ตหลัก · null = เว้น · หนึ่งห้องมีหกเขบ็ต
    const KEYS = { fair: 0, rail: -2, float: 3, roof: 5, beach: 2, air: -4 }, _ = null;
    const CHORDS = [[0, 4, 7], [-3, 0, 4], [5, 9, 12], [-5, -1, 2], [0, 4, 7], [4, 7, 11], [5, 9, 12], [-5, -1, 2], [5, 9, 12], [4, 7, 11], [2, 5, 9], [-3, 0, 4], [5, 9, 12], [-5, -1, 2], [0, 4, 7], [0, 4, 7]];
    const TUNE = [
        [12, _, _, 7, 9, _], [4, _, 7, _, _, _], [9, _, 12, _, 14, _], [11, _, _, _, 7, _], [16, _, _, 14, 12, _], [7, _, _, _, 11, _], [9, _, 12, 9, _, 5], [7, _, _, _, _, _],
        [_, _, 17, _, 16, _], [14, _, 11, _, _, _], [_, _, 9, _, 14, _], [12, _, 9, _, 4, _], [5, _, 9, _, 12, _], [14, _, 11, _, 7, _], [12, _, _, _, 4, 7], [12, _, _, _, _, _]];
    let hum = null;
    function pluck(bus, semi, at, vol, len, bright) {
        const f = 293.66 * Math.pow(2, semi / 12); [[f, vol, len, 'triangle'], [f * 4, vol * (bright ? .3 : .16), len * .25, 'sine']].forEach(([hz, v, d, type]) => { const o = ac.createOscillator(), g = ac.createGain(); o.type = type; o.frequency.value = hz; g.gain.setValueAtTime(.0001, at); g.gain.exponentialRampToValueAtTime(v, at + .012); g.gain.exponentialRampToValueAtTime(.0001, at + d); o.connect(g); g.connect(bus); o.start(at); o.stop(at + d + .02); });
    }
    function brush(bus, at, vol) { const s = ac.createBufferSource(), f = ac.createBiquadFilter(), g = ac.createGain(); if (!noiseBuf) noise(.01, .0001, 400); s.buffer = noiseBuf; f.type = 'highpass'; f.frequency.value = 6500; g.gain.setValueAtTime(vol, at); g.gain.exponentialRampToValueAtTime(.0001, at + .05); s.connect(f); f.connect(g); g.connect(bus); s.start(at, Math.random() * .8); s.stop(at + .06); }
    function hush() { if (!hum) return; const h = hum, t = ac.currentTime; hum = null; h.bus.gain.cancelScheduledValues(t); h.bus.gain.setValueAtTime(h.bus.gain.value, t); h.bus.gain.linearRampToValueAtTime(0, t + .5); setTimeout(() => h.bus.disconnect(), 2600); }
    /** ตั้งโน้ตล่วงหน้าราวหนึ่งวินาที เรียกซ้ำทุกครึ่งวินาทีจากตัวเดินเกม */
    function stroll() {
        if (now || !on() || !feel.music || document.hidden || !ready()) { hush(); return; }
        const gold = want[0] === 'gold', key = KEYS[want[gold ? 1 : 0]] || 0;
        if (!hum) { const bus = ac.createGain(); bus.gain.value = .0001; bus.gain.linearRampToValueAtTime(.5, ac.currentTime + 1.5); bus.connect(ac.destination); hum = { bus, at: ac.currentTime + .15, n: 0, key }; }
        if (hum.at < ac.currentTime) hum.at = ac.currentTime + .05;
        while (hum.at < ac.currentTime + 1.1) {
            const bar = Math.floor(hum.n / 6), i = hum.n % 6, part = bar % 16, round = Math.floor(bar / 16) % 3, c = CHORDS[part], b = hum.bus, t = hum.at, note = TUNE[part][i];
            if (i === 0) { hum.key = key; pluck(b, c[0] - 12 + key, t, .13, .7); }
            if (i === 2 || i === 4) { pluck(b, c[1] + key, t, .035, .3); pluck(b, c[2] + key, t, .035, .3); brush(b, t, gold ? .03 : .016); }
            if (note !== _ && (gold || round !== 2 || part % 4 > 1)) pluck(b, note + hum.key + (gold ? 12 : 0), t + Math.random() * .012, gold ? .05 : .075, .55, gold); // รอบที่สามเว้นทำนองบางห้อง ไม่ให้ซ้ำจนเบื่อ
            hum.n++; hum.at += gold ? .2 : .27;
        }
    }
    /** ชื่อเพลงที่อยากได้ เรียงตามลำดับ (ตัวแรกที่มีไฟล์ได้เล่น) */
    async function scene(names) {
        want = names;
        if (!ac || !on() || !feel.music) { if (ac) { follow(); hush(); } return; }
        if (!list && !loading) { loading = true; try { const r = await fetch(MUSIC + 'music.json' + V); list = r.ok ? (await r.json()).tracks || {} : {}; } catch (e) { list = {}; } }
        if (list) want.forEach(load);
        follow(); stroll();
    }
    document.addEventListener('visibilitychange', () => { if (!ac) return; if (document.hidden) { if (ac.state === 'running') ac.suspend().catch(() => {}); } else if (on()) ac.resume().catch(() => {}); });
    function play(name, arg) { if (SFX[name] && on() && !document.hidden) SFX[name](arg); }
    function haptic(p) { if (feel.haptic && typeof window.gameHaptic === 'function') window.gameHaptic(p); }
    function setSound(v) { if (window.partyPlay && typeof window.partyPlay.setSoundEnabled === 'function') window.partyPlay.setSoundEnabled(v); else { try { localStorage.setItem('ig-sound-enabled', v ? 'on' : 'off'); } catch (e) { /* จำไม่ได้ */ } } if (ac) scene(want); }
    function set(k, v) { feel[k] = v; keep(); if (k === 'music') scene(want); }
    window.MarketSound = { play, haptic, scene, unlock: ready, enabled: on, setSound, set, feel, get tracks() { return list; }, get humming() { return Boolean(hum); } };
})();

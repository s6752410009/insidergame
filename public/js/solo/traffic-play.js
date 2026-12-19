/**
 * สี่แยกวุ่นวาย — หน้าเล่น: วงรอบเกม, การแตะ, HUD, มือชี้สอน, การ์ดของใหม่, พัก/เล่นต่อ, เลือกเพิร์ก
 * เกมเดินทีละ tick (30/วิ) ด้วย TrafficCore.step เท่านั้น · หยุด = ไม่เรียก step และหยุด requestAnimationFrame
 */
(function () {
    'use strict';
    const C = window.TrafficCore, D = window.TrafficDefs, L = window.TrafficLevels, A = window.TrafficArt, Store = window.TrafficStore, Snd = window.TrafficSound, Scene = window.TrafficScene;
    const $ = id => document.getElementById(id);
    const HOLD_MS = 380, STEP_MS = 9; // เวลาเดินเกมต่อเฟรมสูงสุด (เหลือไว้วาด)
    const TOOL_KEYS = ['KeyQ', 'KeyW', 'KeyE'], SPEED_KEYS = { 1: 1, 2: 2, 4: 4, 8: 8 };

    const GOAL = {
        clear: ['perk_safe_junction', 'ปล่อยรถ'], survive: ['ui_clock', 'รอดจนหมดเวลา'], ambulances: ['event_ambulance', 'ส่งรถพยาบาล'], parades: ['event_parade', 'ส่งขบวนแห่'],
        chases: ['event_police', 'เปิดทางให้ตำรวจ'], trains: ['event_train', 'รถไฟผ่านปลอดภัย'], boats: ['event_boat', 'เปิดทางให้เรือ'], peds: ['event_pedestrians', 'พาคนข้าม'],
        platoons: ['event_rushhour', 'ปล่อยครบชุด'], waves: ['tool_greenwave', 'คลื่นเขียว'], score: ['ui_trophy', 'คะแนน'], combo: ['perk_combo', 'คอมโบ'], hearts: ['ui_heart', 'หัวใจครบ'], buses: ['perk_bus_bonus', 'ส่งรถเมล์'],
        delivery: ['perk_moto_bonus', 'ส่งไรเดอร์'], nocrash: ['perk_shield', 'ไม่มีรถชน'], calm: ['perk_patience', 'ไม่มีใครหมดความอดทน'], taps: ['tool_officer', 'แตะไม่เกิน'], notools: ['tool_officer', 'ไม่ใช้เครื่องมือ'], time: ['ui_clock', 'เร็วกว่า']
    };
    /** การ์ดของใหม่: ภาพ + ชื่อ + บรรทัดเดียว (โชว์ครั้งแรกครั้งเดียว) */
    const CARD = {
        tap: ['signal_green', 'แตะแยก', 'สลับไฟให้อีกฝั่งไป'], turns: ['mark_left', 'รถเลี้ยว', 'ดูไฟเลี้ยวก่อนสลับ'], spillback: ['car_red', 'สองแยก', 'ถนนเต็ม รถจะค้างถึงแยกหลัง'],
        moto: ['moto_red', 'มอเตอร์ไซค์', 'มุดไปหัวแถว ออกตัวไว'], crossing: ['ped_a_1', 'ทางม้าลาย', 'แตะให้คนข้าม แตะอีกทีให้รถไป'], tuktuk: ['tuktuk_blue', 'ตุ๊กตุ๊ก', 'จอดรับคนข้างทาง'],
        ambulance: ['ambulance', 'รถพยาบาล', 'เปิดเขียวให้ทันเวลา'], train: ['train_loco', 'รถไฟ', 'แตะเอาไม้กั้นลงก่อนรถไฟถึง'], night: ['event_night', 'กลางคืน', 'คนขับง่วง ออกตัวช้า อย่าสลับบ่อย'],
        buslane: ['bus_red', 'รถเมล์', 'คันยาว คะแนนเยอะ'], turn3: ['signal_turn_green', 'ไฟเลี้ยวขวา', 'สามจังหวะ แตะวนไป'], powercut: ['event_powercut', 'ไฟดับ', 'แตะรัวๆ 5 ครั้ง'],
        delivery: ['delivery_cyan', 'ไรเดอร์', 'ใจร้อนสุดๆ คะแนนสองเท่า'], roundabout: ['roundabout', 'วงเวียน', 'ปิดประตูเมื่อวงแน่น'], chase: ['police', 'ไล่ล่า', 'ฝ่าไฟแดง! เคลียร์แยกให้ว่าง'],
        stadium: ['ped_fan_1', 'บอลเลิก', 'แตะค้าง = แดงหมด ให้คนข้าม'], truck: ['truck_orange', 'รถบรรทุก', 'ออกตัวช้า เบรกยาว'], rain: ['event_rain', 'ฝนตก', 'ถนนลื่น เบรกยาวขึ้น'],
        onelane: ['soi_bridge', 'สะพานเลนเดียว', 'ไปได้ทีละฝั่ง'], drawbridge: ['boat_longtail', 'เรือ', 'แตะเปิดสะพาน แล้วปิดให้รถไป'], flood: ['event_flood', 'น้ำท่วม', 'เลนสีฟ้าวิ่งช้ามาก'],
        greenwave: ['tool_greenwave', 'คลื่นเขียว', 'ผ่าน 3 แยกไม่หยุด ได้โบนัส'], icecream: ['icecream', 'รถไอติม', 'รถข้างๆ หายหงุดหงิด'], learner: ['learner', 'มือใหม่', 'ไฟเขียวแล้วยังลังเล'],
        scramble: ['ped_b_1', 'ห้าแยกคนข้าม', 'แตะค้าง = แดงหมด ให้คนข้าม'], roadworks: ['event_roadworks', 'ซ่อมถนน', 'คนงานปล่อยรถเป็นชุด'], parade: ['parade_swan', 'ขบวนแห่', 'อย่าให้ไฟแดงตัดขบวน'],
        fog: ['event_fog', 'หมอกลง', 'คนขับมองไม่เห็นกัน'], avenue: ['tool_greenwave', 'ถนนใหญ่', 'ไล่ไฟเขียวตามรถ'], breakdown: ['car_broken', 'รถเสีย', 'แตะรถเพื่อเรียกรถลาก'],
        platoon: ['event_rushhour', 'รถมาเป็นชุด', 'ปล่อยผ่านทั้งชุด อย่าให้หยุด'], market: ['event_market', 'ตลาดนัด', 'ตุ๊กตุ๊กแห่มาจากทางนี้'], needless: ['signal_amber', 'เบรกเก้อ', 'อย่าสลับให้ทางที่ไม่มีรถ'],
        songthaew: ['songthaew_red', 'สองแถว', 'จอดรับคนขวางเลน']
    };
    const TEACH = { 'truck+rain': ['truck', 'rain'], 'boat+train': ['drawbridge', 'train'], rescue: ['onelane', 'ambulance'], floodboss: ['flood', 'drawbridge'], ringparade: ['roundabout', 'parade'], paradeboss: ['parade', 'scramble'], twobridges: ['drawbridge', 'fog'], blackoutfog: ['powercut', 'fog'], chasetrain: ['chase', 'train'], megacross: ['scramble', 'roundabout'], storm: ['rain', 'powercut'], finale: ['train', 'chase'] };
    /** ชนิดรถ/เหตุการณ์ที่เจอระหว่างเล่น → การ์ด */
    const SPOT = { moto: 'moto', tuktuk: 'tuktuk', songthaew: 'songthaew', bus: 'buslane', truck: 'truck', delivery: 'delivery', learner: 'learner', ambulance: 'ambulance', chase: 'chase', parade: 'parade', icecream: 'icecream', train: 'train', boat: 'drawbridge', rain: 'rain', night: 'night', fog: 'fog', powercut: 'powercut', flood: 'flood', roadworks: 'roadworks', breakdown: 'breakdown', platoon: 'platoon', market: 'market', needless: 'needless' };
    const LOSE = { patience: ['ui_clock', 'รถรอนานเกินไป'], crash: ['event_breakdown', 'รถชนกัน'], ambulance: ['event_ambulance', 'รถพยาบาลไปไม่ทัน'], parade: ['event_parade', 'ขบวนแห่โดนตัด'], train: ['event_train', 'ลืมเอาไม้กั้นลง'], boat: ['event_boat', 'เรือรอนานเกินไป'], crowd: ['event_pedestrians', 'คนรอข้ามนานเกินไป'], time: ['ui_clock', 'หมดเวลา'], quit: ['ui_clock', 'จบรอบ'], gamble: ['perk_luck', 'เดิมพันพลาด'] };

    function create(ui) {
        const root = $('tfStage'), scene = Scene.create(root), hand = $('tfHand'), cardEl = $('tfCard'), countEl = $('tfCount');
        let g = null, meta = null, raf = 0, last = 0, acc = 0, drawn = 0, speed = 1, wanted = 1, ease = 0, ended = null, slow = 0, slowK = 1, state = 'idle';
        let targeting = null, cards = [], cardTimer = 0, savedAt = 0, hudAt = 0, hint = null, hinted = {}, switches = 0, offerTimer = 0, overTimer = 0, countTimer = 0, tainted = false;
        let cost = 8, slowFrames = 0;
        const shown = {}; // ค่าล่าสุดบน HUD (แตะ DOM เฉพาะตอนเปลี่ยน)
        const pointers = new Map(), perf = { n: 0, sum: 0, worst: 0 };
        const toolBtns = [];

        // ---------- เริ่ม / จบ ----------
        function start(cfg) { // cfg = { mode, levelId, seed, tools, toolLevels, ranked, date, skin, resume? }
            stopAll();
            g = cfg.resume ? cfg.resume.g : C.createGame(cfg);
            meta = cfg.resume ? cfg.resume.meta : { runId: cfg.runId || Store.id(cfg.mode), ranked: Boolean(cfg.ranked), date: cfg.date || null, sendBase: cfg.sendBase || 0, skin: cfg.skin, cfg: { mode: cfg.mode, levelId: cfg.levelId } };
            speed = meta.ranked ? 1 : wanted; slow = 0; ease = 0; ended = null; targeting = null; hint = null; hinted = {}; switches = 0; acc = 0; tainted = false; savedAt = 0;
            Object.keys(shown).forEach(k => delete shown[k]);
            $('tfPlay').hidden = false; $('tfHub').hidden = true;
            document.documentElement.classList.add('tf-playing');
            $('tfPlay').dataset.mode = g.mode;
            buildHud();
            scene.setGame(g, { skin: meta.skin });
            Snd.unlock();
            cards = cfg.resume ? [] : introCards();
            updateHud(true);
            if (cfg.resume) { state = 'paused'; scene.frame(1, 0.016); ui.pause(api); return; }
            state = 'run'; nextCard(); loopOn();
            if (meta.ranked) saveNow(true); // จุดเก็บแรก = server รู้ว่าเห็นเมืองแล้ว
        }
        function introCards() {
            if (g.mode !== 'campaign') return [];
            const t = g.level.teach, keys = (TEACH[t] || [t]).slice();
            (g.level.events || []).forEach(e => { if (e.t === 'platoon') keys.push('platoon'); });
            Object.keys(g.level.mix).forEach(k => { if (SPOT[k]) keys.push(SPOT[k]); });
            return keys.filter((k, i) => CARD[k] && !Store.seen['card:' + k] && keys.indexOf(k) === i).slice(0, 2);
        }
        function nextCard() {
            clearTimeout(cardTimer);
            const key = cards.shift();
            if (!key) { if (!cardEl.hidden) { cardEl.hidden = true; if (state === 'card') state = 'run'; } return; }
            Store.learn('card:' + key);
            state = 'card';
            paintCard(cardEl, key); cardEl.hidden = false; cardEl.classList.remove('is-toast');
            Snd.play('tool');
            cardTimer = setTimeout(nextCard, 1900);
        }
        function paintCard(el, key) {
            const c = CARD[key];
            el.innerHTML = `<div class="tf-card-in"><div class="tf-card-art">${A.icon(c[0], 84)}</div><b>${c[1]}</b><span>${c[2]}</span></div>`;
        }
        /** ของใหม่ที่โผล่ระหว่างเล่น: การ์ดเล็กด้านบน ไม่หยุดเกม */
        function spot(type) {
            const key = SPOT[type];
            if (!key || Store.seen['card:' + key] || state !== 'run') return;
            Store.learn('card:' + key);
            paintCard(cardEl, key); cardEl.classList.add('is-toast'); cardEl.classList.toggle('is-low', quietBottom()); cardEl.hidden = false;
            clearTimeout(cardTimer); cardTimer = setTimeout(() => { cardEl.hidden = true; }, 2600);
        }
        /** การ์ดเล็กไปอยู่ขอบที่ห่างแยกที่ใช้งานมากกว่า จะได้ไม่บังจุดที่ต้องแตะ */
        function quietBottom() {
            let top = 1e9, low = 1e9;
            g.nodes.forEach(n => { if (n.passive || !n.open) return; scene.toCss(n.x, n.y, pos); top = Math.min(top, pos.y); low = Math.min(low, root.clientHeight - pos.y); });
            return low > top;
        }
        function stopAll() {
            cancelAnimationFrame(raf); raf = 0; [cardTimer, offerTimer, overTimer, countTimer].forEach(clearTimeout);
            cardEl.hidden = true; countEl.hidden = true; hand.hidden = true; pointers.forEach(p => clearTimeout(p.timer)); pointers.clear(); scene.release(); Snd.stop();
        }
        function leave() { stopAll(); state = 'idle'; g = null; Store.saveRun(null); $('tfPlay').hidden = true; $('tfHub').hidden = false; document.documentElement.classList.remove('tf-playing'); }

        // ---------- วงรอบ ----------
        function loopOn() { if (!raf) { last = performance.now(); raf = requestAnimationFrame(loop); } }
        function loop(now) {
            raf = requestAnimationFrame(loop);
            const gap = now - last;
            if (gap < (Store.prefs.eco ? 30 : 14.5)) return; // จอ 120Hz ก็วาดแค่ 60 (เครื่องไม่ร้อน)
            last = now;
            const dt = Math.min(0.1, gap / 1000), t0 = performance.now();
            let k = speed;
            if (ease > 0) { ease -= dt; k = 1; }
            if (slow > 0) { slow -= dt; k = slowK; }
            if (targeting) k = 0.2;
            if (hint && hint.slow) k = 0.35;
            if (state === 'run') {
                acc += dt * C.HZ * k;
                // ×8 = หลาย tick ต่อเฟรม เดินครบทุก tick เสมอ · เครื่องไม่ทันให้เกมช้าลง ไม่ข้าม
                while (acc >= 1 && performance.now() - t0 < STEP_MS) { if (!C.step(g)) { acc = 0; break; } acc -= 1; events(); if (state !== 'run') break; }
                if (acc > 1) acc = 1;
            }
            scene.frame(state === 'run' || state === 'card' ? Math.min(1, acc) : 1, dt);
            if (now - hudAt > 100) { hudAt = now; updateHud(); think(); }
            if (state === 'run' && now - savedAt > 5000) { savedAt = now; saveNow(); Snd.ambience(g.vehicles.length, g.vehicles.some(v => v.siren)); }
            // วัดเวลาต่อเฟรม เครื่องไหวไม่ทันให้ลดความละเอียด
            const ms = performance.now() - t0;
            perf.n++; perf.sum += ms; perf.worst = Math.max(perf.worst, ms);
            cost += (Math.max(ms, gap > 40 ? 25 : 0) - cost) * 0.03;
            if (cost > 15 && ++slowFrames > 90) { scene.setQuality(0.6); cost = 8; slowFrames = 0; }
        }
        function saveNow(force) { if (!g || g.over || tainted || g.debug) return; Store.saveRun(g, meta); Store.checkpoint(g, meta, Boolean(force)); }

        function events() {
            for (let i = 0; i < g.events.length; i++) {
                const e = g.events[i];
                scene.onEvent(e);
                switch (e.t) {
                case 'clear': Snd.play('clear', e.combo); break;
                case 'wave': Snd.play('wave'); break;
                case 'combo': Snd.play('combo'); bump('tfCombo'); if (e.combo % 20 === 0) banner('คอมโบ ' + e.combo + '!'); break;
                case 'horn': Snd.play('horn', e.level); break;
                case 'heart': heartLost(e); break;
                case 'insured': banner('ประกันจ่ายให้!'); Snd.play('tool'); break;
                case 'crash': Snd.play('crash'); Snd.haptic([60, 40, 90]); slow = 0.55; slowK = 0.3; flash(); break;
                case 'warn': Snd.play(e.event === 'train' ? 'train' : e.event === 'boat' ? 'boat' : 'warn'); spot(e.event); break;
                case 'special': spot(e.type === 'robber' || e.type === 'police' ? 'chase' : e.type); break;
                case 'green': Snd.play('green'); break;
                case 'powerOn': Snd.play('power'); break;
                case 'saved': banner('ส่งถึงมือหมอแล้ว'); Snd.play('combo'); break;
                case 'caught': banner('จับโจรได้! +' + e.points); Snd.play('combo'); break;
                case 'paradeDone': banner('ขบวนผ่านครบ! +' + e.points); Snd.play('combo'); break;
                case 'platoonDone': Snd.play('combo'); break;
                case 'platoonCut': Snd.play('horn', 2); break;
                case 'needless': Snd.play('horn', 1); Snd.haptic([20, 30, 20]); spot('needless'); break;
                case 'escaped': banner('โจรหนีไปได้', true); break;
                case 'grow': scene.grow(); banner('เมืองโตขึ้น!'); Snd.play('wave'); break;
                case 'offer': offerTimer = setTimeout(offer, 1100); state = 'offer'; break;
                case 'over': over(); break;
                }
            }
            if (g.mode !== 'campaign' && g.tick % 30 === 0) for (let i = g.vehicles.length - 1; i >= 0; i--) if (!Store.seen['card:' + SPOT[g.vehicles[i].type]]) { spot(g.vehicles[i].type); break; }
        }
        function heartLost(e) {
            Snd.play('heart'); Snd.haptic([40, 50, 40]);
            bump('tfHearts'); $('tfPlay').classList.remove('is-hurt'); void $('tfPlay').offsetWidth; $('tfPlay').classList.add('is-hurt');
            const why = LOSE[e.why]; if (why) banner(A.icon(why[0], 26) + why[1], true);
            if (speed > 1) ease = 1.2; // เร่งอยู่แล้วเสียหัวใจ: กลับมา ×1 ครู่เดียวให้ทันแก้ แล้ววิ่งต่อเอง
            updateHud(true);
        }
        function flash() { const f = $('tfFlash'); f.classList.remove('is-on'); void f.offsetWidth; f.classList.add('is-on'); }
        function bump(id) { const el = $(id); el.classList.remove('is-bump'); void el.offsetWidth; el.classList.add('is-bump'); }
        let bannerTimer = 0;
        function banner(html, bad) { const el = $('tfBanner'); el.innerHTML = html; el.className = 'tf-banner is-on' + (bad ? ' is-bad' : ''); clearTimeout(bannerTimer); bannerTimer = setTimeout(() => { el.className = 'tf-banner'; }, 1700); }

        function over() {
            if (ended) return;
            state = 'over'; hand.hidden = true; setTarget(null); Snd.ambience(0, false);
            // ส่งผลทันทีที่จบ (รีเฟรชตอนนี้ก็ไม่หาย) หน้าผลค่อยตามมา
            const result = C.result(g), debug = g.debug || tainted;
            ended = { result, debug, preview: debug ? null : Store.submit(C.exportRun(g, meta.runId), result, meta) };
            Store.saveRun(null);
            const win = g.over === 'win', quit = g.overReason === 'quit';
            if (win) { Snd.cue('tada'); Snd.haptic([20, 60, 30, 60, 45]); } else if (!quit) Snd.play('lose');
            updateHud(true);
            overTimer = setTimeout(finish, quit ? 60 : win ? 1000 : 1300);
        }
        function finish() {
            cancelAnimationFrame(raf); raf = 0; Snd.stop();
            ui.result(api, Object.assign({ meta, level: g.level }, ended));
        }

        // ---------- HUD ----------
        function put(id, html) { if (shown[id] === html) return; shown[id] = html; $(id).innerHTML = html; }
        function buildHud() {
            const goals = g.mode === 'campaign' ? [g.level.goal].concat(g.level.stars) : [];
            $('tfGoals').innerHTML = goals.map((x, i) => `<div class="tf-goal${i ? '' : ' is-main'}" data-goal="${x.type}"><span class="tf-goal-star" aria-hidden="true">★</span>${A.icon(GOAL[x.type][0], 22)}<b id="tfGoal${i}"></b><i><u id="tfGoalBar${i}"></u></i></div>`).join('')
                || `<div class="tf-run"><span id="tfStageNo"></span><i class="tf-next"><u id="tfNextPerk"></u></i><span class="tf-perks" id="tfPerks"></span></div>`;
            $('tfGoals').setAttribute('aria-label', goals.map(x => GOAL[x.type][1] + (x.n ? ' ' + x.n : '')).join(', ') || 'ความคืบหน้าของเมือง');
            toolBtns.length = 0;
            $('tfTools').innerHTML = g.tools.map((t, i) => `<button type="button" class="tf-tool" data-tool="${t.id}" title="ปุ่ม ${'QWE'[i]} บนคีย์บอร์ด" aria-label="${D.TOOLS[t.id].title}: ${D.TOOLS[t.id].desc}"><span class="tf-tool-in">${A.icon(A.TOOL_ICON[t.id], 46)}</span><svg viewBox="0 0 44 44" aria-hidden="true"><circle cx="22" cy="22" r="20" pathLength="100"/></svg><em></em><small>${D.TOOLS[t.id].title}</small></button>`).join('');
            $('tfTools').querySelectorAll('.tf-tool').forEach((el, i) => toolBtns.push({ el, ring: el.querySelector('circle'), em: el.querySelector('em'), t: g.tools[i], f: -1, s: '' }));
            $('tfSpeeds').hidden = meta.ranked; paintSpeed();
            $('tfDebugTag').hidden = true; $('tfTime').classList.remove('is-hold');
            $('tfAxis').hidden = true;
        }
        function fmt(sec) { return Math.floor(sec / 60) + ':' + String(Math.floor(sec % 60)).padStart(2, '0'); }
        function short(v) { return v < 1000 ? String(v) : (Math.floor(v / 100) / 10) + 'k'; }
        function updateHud() {
            if (!g) return;
            if (shown.hearts !== g.hearts + '/' + g.maxHearts) { shown.hearts = g.hearts + '/' + g.maxHearts; $('tfHearts').innerHTML = (g.maxHearts > 4 ? `<i class="on">♥</i><b>${g.hearts}</b>` : Array.from({ length: g.maxHearts }, (_, i) => `<i class="${i < g.hearts ? 'on' : ''}">♥</i>`).join('')) ; $('tfHearts').setAttribute('aria-label', `หัวใจ ${g.hearts} ดวง`); }
            put('tfScore', g.score.toLocaleString('en-US'));
            put('tfCombo', g.combo > 1 ? '×' + g.combo : ''); $('tfCombo').classList.toggle('is-hot', g.combo >= 10);
            const left = g.mode === 'campaign' ? Math.ceil((g.timeLimit - g.tick) / C.HZ) : Math.floor(g.tick / C.HZ);
            put('tfTime', fmt(Math.max(0, left))); $('tfTime').classList.toggle('is-low', g.mode === 'campaign' && left <= 10 && g.level.goal.type !== 'survive');
            if (g.mode === 'campaign') [g.level.goal].concat(g.level.stars).forEach((x, i) => {
                const v = C.goalValue(g, x.type), n = x.type === 'survive' ? g.timeLimit / C.HZ : (x.n || 1), low = x.type === 'taps' || x.type === 'time', keep = x.type === 'hearts' || x.type === 'nocrash' || x.type === 'calm' || x.type === 'notools' || low;
                const bad = low ? v > n : keep && v < n, done = !keep && v >= n;
                put('tfGoal' + i, x.type === 'survive' ? fmt(Math.max(0, n - v)) : keep && !low ? (bad ? '✕' : '✓') : (x.n >= 1000 ? `${short(v)}/${short(n)}` : `${v}/${n}`));
                const f = keep && !low ? (bad ? 0 : 1) : Math.min(1, v / n), key = 'bar' + i, fx = f.toFixed(2);
                if (shown[key] !== fx) { shown[key] = fx; $('tfGoalBar' + i).style.transform = `scaleX(${fx})`; }
                const cls = 'tf-goal' + (i ? '' : ' is-main') + (done ? ' is-done' : '') + (bad ? ' is-bad' : '') + (keep && !bad ? ' is-keep' : ''), el = $('tfGoal' + i).parentNode;
                if (el.className !== cls) { if (done && !/is-done/.test(el.className)) { Snd.play('star', i); if (!i && !g.over && g.level.time * C.HZ - g.tick > 60) { $('tfTime').classList.add('is-hold'); banner('ครบเป้าแล้ว! ประคองจนหมดเวลา'); } } el.className = cls; }
            }); else {
                put('tfStageNo', 'เมือง ' + (g.stage + 1) + '/6');
                const f = (g.tick % (45 * C.HZ)) / (45 * C.HZ); $('tfNextPerk').style.transform = `scaleX(${f.toFixed(3)})`;
                const n = g.perks.length; if (shown.perks !== n) { shown.perks = n; $('tfPerks').innerHTML = g.perks.slice(-6).map(id => A.icon(A.PERK_ICON[id], 24)).join('') + (n > 6 ? `<b>+${n - 6}</b>` : ''); }
            }
            toolBtns.forEach(b => {
                const f = b.t.cdMax ? b.t.cd / b.t.cdMax : 0, s = b.t.cd > 0 ? String(Math.ceil(b.t.cd / C.HZ)) : '';
                if (Math.abs(b.f - f) > 0.004 || (f === 0 && b.f !== 0)) { b.f = f; b.ring.style.strokeDashoffset = String(100 * f); if (f === 0 && b.s) { b.el.classList.remove('is-pop'); void b.el.offsetWidth; b.el.classList.add('is-pop'); } }
                if (b.s !== s) { b.s = s; b.em.textContent = s; b.el.classList.toggle('is-cool', Boolean(s)); }
            });
        }

        // ---------- มือชี้สอน: โผล่เฉพาะจังหวะที่ต้องทำ และหายไปเมื่อทำเป็นแล้ว ----------
        function think() {
            let h = null;
            if (state === 'run' && !targeting) h = findHint();
            if (h && hint && h.key === hint.key && h.node === hint.node && h.tow === hint.tow) { place(hint); return; }
            hint = h;
            hand.hidden = !h;
            if (h) { hand.className = 'tf-hand is-' + h.kind; place(h); }
        }
        const pos = { x: 0, y: 0 };
        function place(h) {
            if (h.tow) { const v = g.vehicles.find(q => q.id === h.tow); if (!v) { hand.hidden = true; return; } C.pose(g, v, 1, pos); scene.toCss(pos.x, pos.y, pos); }
            else { const n = g.nodes[h.node]; if (n.type === 'x' || n.type === 't3' || n.type === 'o') { pos.x = n.x; pos.y = n.y; } else scene.nodeBadge(n, pos); scene.toCss(pos.x, pos.y, pos); }
            hand.style.transform = `translate(${pos.x.toFixed(0)}px,${pos.y.toFixed(0)}px)`;
        }
        function need(key, n) { return (Store.seen['did:' + key] || 0) < n; }
        /** แยกที่รถคันนี้กำลังจะถึง · green = ตอนนี้ได้ไฟเขียวอยู่ */
        function approach(v) {
            const s = g.segs[v.route[v.ri]], c = g.segs[v.route[v.ri + 1]];
            if (!s || !c || c.mask === undefined || c.node === undefined || c.node < 0) return null;
            const n = g.nodes[c.node];
            return n.type === 'x' || n.type === 't3' || n.type === 'o' ? { n, d: s.len - v.s, green: Boolean((c.mask >> n.phase) & 1) } : null;
        }
        function findHint() {
            for (let i = 0; i < g.nodes.length; i++) {
                const n = g.nodes[i];
                if (n.passive || !n.open) continue;
                if (n.crash && !n.crash.tow && need('tow', 2)) return { key: 'tow', node: i, kind: 'tap', slow: need('tow', 1) };
                if (n.dark && need('dark', 6)) return { key: 'dark', node: i, kind: 'fast' };
                const green = n.sig === C.GREEN;
                if (n.type === 'l') { const eta = scene.trainEta(n); if (green && n.phase === 0 && eta >= 0 && eta < 190 && need('train', 3)) return { key: 'train', node: i, kind: 'tap', slow: need('train', 1) && eta < 120 }; if (green && n.phase === 1 && eta < 0 && !n.trainIn && n.since > 30 && need('trainUp', 2)) return { key: 'trainUp', node: i, kind: 'tap' }; }
                if (n.type === 'b') { if (green && n.phase === 0 && n.boats.length && need('boat', 2)) return { key: 'boat', node: i, kind: 'tap' }; if (green && n.phase === 1 && !n.boats.length && !n.boat && n.since > 30 && need('boatUp', 2)) return { key: 'boatUp', node: i, kind: 'tap' }; }
                if (n.type === 'p') { if (green && n.phase === 0 && n.crowd >= 5 && need('ped', 2)) return { key: 'ped', node: i, kind: 'tap' }; if (green && n.phase === 1 && n.crowd < 1 && n.since > 60 && need('pedUp', 2)) return { key: 'pedUp', node: i, kind: 'tap' }; }
                if (n.scramble && n.sig !== C.HELD && n.target >= 0 && n.crowd >= 6 && need('hold', 2)) return { key: 'hold', node: i, kind: 'hold' };
                if (n.scramble && n.sig === C.HELD && n.crowd < 1 && !n.walkers.length && need('holdUp', 2)) return { key: 'holdUp', node: i, kind: 'tap' };
            }
            if (need('broken', 2)) { const v = g.vehicles.find(q => q.broken && !q.towing); if (v) return { key: 'broken', tow: v.id, kind: 'tap' }; }
            if (need('platoon', 5)) for (let i = 0; i < g.vehicles.length; i++) { // ชุดรถกำลังถึงไฟแดง: ชี้ให้เปิดเขียวรอ
                const v = g.vehicles[i], at = v.platoon && !v.platoon.cut ? approach(v) : null;
                if (at && !at.green && at.d < 130 && at.n.sig === C.GREEN && at.n.since > 20) return { key: 'platoon', node: at.n.i, kind: 'tap', slow: need('platoon', 2) };
            }
            if (g.mode === 'campaign' && g.level.index < 3 && need('switch', 14) && switches < 6) { // สอนสลับไฟ: ฝั่งแดงรอเยอะกว่าชัดเจน
                let best = null, gain = 1.6;
                for (let i = 0; i < g.nodes.length; i++) { const n = g.nodes[i]; if (n.type !== 'x' || n.passive || n.sig !== C.GREEN || n.since < 50 || n.crash || g.vehicles.some(v => { const at = v.platoon && !v.platoon.cut ? approach(v) : null; return at && at.n === n && at.green; })) continue; const d = C.pressure(g, n, 1 - n.phase) - C.pressure(g, n, n.phase) * 1.2; if (d > gain) { gain = d; best = i; } }
                if (best !== null) return { key: 'switch', node: best, kind: 'tap', slow: need('switch', 2) };
            }
            return null;
        }
        function did(node, kind) {
            if (!hint || hint.node !== node || (hint.kind === 'hold') !== (kind === 'hold')) return;
            Store.learn('did:' + hint.key); if (hint.key === 'switch') switches++;
            if (hint.kind !== 'fast') { hint = null; hand.hidden = true; }
        }

        // ---------- แตะ ----------
        function doTap(node) { if (C.act(g, 'tap', node)) { Snd.play('tap'); Snd.haptic(10); did(node, 'tap'); } }
        function doHold(node) { if (C.act(g, 'hold', node)) { Snd.play('hold'); Snd.haptic([12, 30, 12]); did(node, 'hold'); } }
        root.addEventListener('pointerdown', e => {
            if (!g || (e.pointerType === 'mouse' && e.button)) return;
            if (state === 'card') { nextCard(); return; }
            if (state !== 'run') return;
            e.preventDefault();
            const b = root.getBoundingClientRect(), x = e.clientX - b.left, y = e.clientY - b.top, h = scene.hit(x, y);
            if (targeting === 'officer') { if (h && h.node !== undefined) useTool('officer', h.node); else setTarget(null); return; }
            if (!h) return;
            if (h.tow) { if (C.act(g, 'tow', h.tow)) { Snd.play('tool'); Snd.haptic(15); if (hint && hint.tow === h.tow) { Store.learn('did:broken'); hint = null; hand.hidden = true; } } return; }
            const n = g.nodes[h.node], canHold = (n.type === 'x' || n.type === 't3' || n.type === 'o') && !n.crash && !n.dark && n.sig !== C.HELD;
            scene.press(h.node, canHold);
            const p = { node: h.node, done: !canHold, timer: 0 };
            if (!canHold) doTap(h.node); // ไม่มีท่าแตะค้าง = ตอบสนองทันทีที่นิ้วโดน
            else p.timer = setTimeout(() => { if (p.done || state !== 'run') return; p.done = true; doHold(p.node); scene.release(); }, HOLD_MS);
            pointers.set(e.pointerId, p);
        });
        function lift(e, cancel) { const p = pointers.get(e.pointerId); if (!p) return; pointers.delete(e.pointerId); clearTimeout(p.timer); if (!p.done && !cancel && state === 'run') { p.done = true; doTap(p.node); } setTimeout(() => { if (!pointers.size) scene.release(); }, 90); }
        window.addEventListener('pointerup', e => lift(e, false)); window.addEventListener('pointercancel', e => lift(e, true));
        root.addEventListener('contextmenu', e => e.preventDefault());
        cardEl.addEventListener('pointerdown', e => { if (state === 'card') { e.stopPropagation(); nextCard(); } });

        // ---------- เครื่องมือ ----------
        function setTarget(t) {
            targeting = t; scene.setTargeting(t);
            $('tfAxis').hidden = t !== 'wave';
            $('tfPlay').classList.toggle('is-target', Boolean(t));
            toolBtns.forEach(b => b.el.classList.toggle('is-armed', b.t.id === t));
            if (t === 'officer') banner('แตะแยกที่จะให้ช่วย');
        }
        function useTool(id, target) {
            const ok = C.act(g, id === 'tow' ? 'towAll' : id, target || 0);
            setTarget(null);
            if (ok) { Snd.play('tool'); Snd.haptic([15, 40, 20]); updateHud(); } else if (id === 'tow') banner('ยังไม่มีรถเสียหรือรถชน');
        }
        $('tfTools').addEventListener('click', e => {
            const b = e.target.closest('.tf-tool');
            if (!b || state !== 'run') return;
            const t = g.tools.find(x => x.id === b.dataset.tool);
            if (targeting === t.id) { setTarget(null); return; }
            if (t.cd > 0) { b.classList.remove('is-no'); void b.offsetWidth; b.classList.add('is-no'); return; }
            const kind = D.TOOLS[t.id].target;
            if (kind === 'node') setTarget('officer'); else if (kind === 'axis') setTarget('wave'); else { setTarget(null); useTool(t.id, 0); }
        });
        $('tfAxis').addEventListener('click', e => { const b = e.target.closest('[data-axis]'); if (b && targeting === 'wave') { const a = Number(b.dataset.axis); useTool('wave', scene.cam.rot ? 1 - a : a); } });
        function paintSpeed() { $('tfSpeeds').querySelectorAll('button').forEach(b => b.setAttribute('aria-pressed', String(Number(b.dataset.speed) === speed))); }
        function setSpeed(n) { if (!g || g.over || meta.ranked || speed === n) return; speed = wanted = n; ease = 0; paintSpeed(); Snd.play('ui'); }
        $('tfSpeeds').addEventListener('click', e => { const b = e.target.closest('[data-speed]'); if (b) setSpeed(Number(b.dataset.speed)); });

        // ---------- พัก / เล่นต่อ ----------
        function pause(quiet) {
            if (!g || g.over || state === 'paused') return;
            if (state === 'offer') { saveNow(true); return; } // หน้าเลือกเพิร์กหยุดเกมอยู่แล้ว
            if (state === 'card') { clearTimeout(cardTimer); cards = []; cardEl.hidden = true; }
            if (state === 'count') { clearTimeout(countTimer); countEl.hidden = true; }
            state = 'paused'; setTarget(null); hand.hidden = true; hint = null;
            pointers.forEach(p => clearTimeout(p.timer)); pointers.clear(); scene.release();
            cancelAnimationFrame(raf); raf = 0; Snd.stop(); saveNow(true);
            if (!quiet) ui.pause(api);
        }
        function resume() {
            if (!g || state !== 'paused') return;
            state = 'count'; let n = 3;
            const beat = () => {
                if (state !== 'count') return;
                if (n === 0) { countEl.hidden = true; state = 'run'; Snd.play('go'); loopOn(); return; }
                countEl.hidden = false; countEl.textContent = String(n); countEl.classList.remove('is-pop'); void countEl.offsetWidth; countEl.classList.add('is-pop'); Snd.unlock(); Snd.play('tick'); n--;
                countTimer = setTimeout(beat, 620);
            };
            beat();
        }
        function endRun() { if (g && !g.over && C.act(g, 'end')) over(); }
        function offer() { if (!g || !g.offer) return; saveNow(true); cancelAnimationFrame(raf); raf = 0; Snd.stop(); ui.perks(api, g.offer.slice()); }
        function choose(i) {
            if (!g || !g.offer || !C.act(g, 'perk', i)) return false;
            Snd.unlock(); Snd.play('tool'); Snd.haptic(20); acc = 0;
            if (g.over) { state = 'run'; loopOn(); over(); return true; }
            state = 'run'; updateHud(true); saveNow(); loopOn();
            return true;
        }

        $('tfPause').addEventListener('click', () => pause());
        document.addEventListener('visibilitychange', () => { if (!document.hidden || !g) return; if (state === 'run' || state === 'card' || state === 'count') pause(); else if (state === 'offer') saveNow(true); });
        window.addEventListener('pagehide', () => saveNow(true));
        let resizeTimer = 0;
        const onResize = () => { clearTimeout(resizeTimer); resizeTimer = setTimeout(() => { if (g && !$('tfPlay').hidden && scene.layout(false) && !raf) scene.frame(1, 0); }, 80); };
        if (window.ResizeObserver) new ResizeObserver(onResize).observe(root); else window.addEventListener('resize', onResize);
        document.addEventListener('keydown', e => {
            if (!g || $('tfPlay').hidden || e.ctrlKey || e.metaKey || e.altKey || /input|select|textarea/i.test(e.target.tagName)) return;
            if (state === 'run' && (e.key === 'Escape' || e.key === 'p')) { e.preventDefault(); if (targeting) setTarget(null); else pause(); }
            else if (SPEED_KEYS[(/^(?:Digit|Numpad)(\d)$/.exec(e.code) || [])[1]] && !e.repeat) setSpeed(Number(e.code.slice(-1)));
            else if (state === 'run' && !e.repeat && TOOL_KEYS.indexOf(e.code) >= 0 && toolBtns[TOOL_KEYS.indexOf(e.code)]) toolBtns[TOOL_KEYS.indexOf(e.code)].el.click();
        });

        const api = {
            start, pause, resume, leave, choose, endRun, scene, perf,
            get game() { return g; }, get meta() { return meta; }, get state() { return state; }, get speed() { return speed; },
            /** /m: ทำแล้วรอบนี้ไม่ถูกบันทึก */
            debug(name, target) { if (!g || g.over) return false; const was = state; const ok = name === 'reveal' ? true : C.act(g, name, target); if (!ok) return false; tainted = true; Store.saveRun(null); $('tfDebugTag').hidden = false; if (name === 'reveal') scene.setReveal(true); updateHud(true);
                if (g.over) { over(); if (!raf) loopOn(); } else if (g.offer && was !== 'offer') { scene.grow(); state = 'offer'; offer(); } return true; }
        };
        return api;
    }
    window.TrafficPlay = { create, GOAL, CARD, TEACH, LOSE };
})();

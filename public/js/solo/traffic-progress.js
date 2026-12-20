/**
 * สี่แยกวุ่นวาย — ความคืบหน้า เหรียญ ร้านอัปเกรด ความสำเร็จ (ไม่มี DOM) ใช้ร่วมกันทั้ง browser และ server
 * server เป็นคนตัดสินเสมอ · client ใช้แสดงผลล่วงหน้าเท่านั้น
 */
(function (root, factory) {
    const node = typeof module === 'object' && module.exports;
    const api = node ? factory(require('./traffic-defs'), require('./traffic-levels')) : factory(root.TrafficDefs, root.TrafficLevels);
    if (node) module.exports = api;
    else root.TrafficProgress = api;
})(typeof self !== 'undefined' ? self : this, function (D, L) {
    'use strict';

    const RECENT_KEEP = 60;
    const COINS = { star: 15, replay: 3, dailyRanked: 40, achievement: 20, dayCap: 300 };
    const TOTAL_KEYS = ['cleared', 'crashes', 'waves', 'peds', 'boats', 'trains', 'ambulances', 'chases', 'parades', 'towed', 'restarts', 'healed'];

    // ---------- วันที่เวลาไทย ----------
    function bangkokDate(now) { return new Date((now instanceof Date ? now.getTime() : Number(now)) + 7 * 3600 * 1000).toISOString().slice(0, 10); }
    function shiftDate(date, days) { const d = new Date(date + 'T00:00:00Z'); d.setUTCDate(d.getUTCDate() + days); return d.toISOString().slice(0, 10); }
    function dateFromDailySeed(seed) { const m = /^daily-(\d{4}-\d{2}-\d{2})-[a-z0-9]{6,16}$/.exec(String(seed || '')); return m ? m[1] : null; }

    const int = function (x) { return Number.isFinite(Number(x)) ? Math.max(0, Math.floor(Number(x))) : 0; };
    function normalize(prev) {
        const d = prev && typeof prev === 'object' ? JSON.parse(JSON.stringify(prev)) : {};
        const obj = function (x) { return x && typeof x === 'object' && !Array.isArray(x) ? x : {}; };
        const out = {
            v: 1, plays: int(d.plays), coins: int(d.coins), coinsEarned: int(d.coinsEarned), coinDay: obj(d.coinDay),
            levels: {}, totalStars: 0, levelsWon: 0, tools: {}, skins: Array.isArray(d.skins) ? d.skins.filter(function (id) { return own(D.SKINS, id); }) : [],
            equipped: Array.isArray(d.equipped) ? d.equipped.filter(function (id) { return own(D.TOOLS, id); }).slice(0, D.MAX_EQUIPPED) : [],
            skin: own(D.SKINS, d.skin) ? d.skin : 'city',
            endless: Object.assign({ best: 0, bestTicks: 0, bestStage: 0, plays: 0 }, obj(d.endless)),
            daily: Object.assign({ lastDate: null, streak: 0, bestStreak: 0, open: null, last: null, best: 0 }, obj(d.daily)),
            totals: {}, types: obj(d.types), perksTried: obj(d.perksTried), achievements: obj(d.achievements),
            recent: Array.isArray(d.recent) ? d.recent.slice(-RECENT_KEEP) : [], lastResult: d.lastResult || null, debugUnlock: Boolean(d.debugUnlock)
        };
        if (out.skins.indexOf('city') < 0) out.skins.unshift('city');
        const levels = obj(d.levels);
        L.LEVELS.forEach(function (l) {
            const cur = levels[l.id];
            if (!cur) return;
            out.levels[l.id] = { stars: Math.min(3, int(cur.stars)), best: int(cur.best), plays: int(cur.plays), wins: int(cur.wins) };
            out.totalStars += out.levels[l.id].stars;
            if (out.levels[l.id].wins) out.levelsWon++;
        });
        const tools = obj(d.tools);
        D.TOOL_IDS.forEach(function (id) { out.tools[id] = Math.min(D.TOOL_PRICES.length, int(tools[id])); });
        TOTAL_KEYS.forEach(function (k) { out.totals[k] = int(obj(d.totals)[k]); });
        return out;
    }
    function own(o, k) { return typeof k === 'string' && Object.prototype.hasOwnProperty.call(o, k); }

    /** ด่านเปิดเมื่อชนะด่านก่อนหน้า · ด่านแรกของย่านใช้ดาวสะสม */
    function isUnlocked(data, id) {
        const level = L.getLevel(id);
        if (!level) return false;
        const district = L.DISTRICTS[level.district - 1];
        if ((data.totalStars || 0) < district.need) return false;
        const prev = L.LEVELS[level.index - 1];
        return !prev || Boolean(data.levels[prev.id] && data.levels[prev.id].wins);
    }
    /** เครื่องมือเปิดตามจำนวนด่านที่ผ่าน (โหมดไม่รู้จบ/รายวันใช้ได้ทุกชิ้นที่เลเวล 0) */
    function toolUnlocked(data, id) { return own(D.TOOLS, id) && (data.levelsWon || 0) >= D.TOOLS[id].unlock; }

    // ---------- ร้าน ----------
    /** คืน { ok, error?, data } · level = เลเวลที่ผู้เล่นเห็นว่าจะได้ (กันกดซ้ำซื้อสองครั้ง) */
    function buy(prev, kind, id, level) {
        const data = normalize(prev);
        const no = function (error) { return { ok: false, error: error, data: data }; };
        if (kind === 'tool') {
            if (!own(D.TOOLS, id)) return no('ไม่รู้จักเครื่องมือนี้');
            if (!toolUnlocked(data, id)) return no('ยังไม่ปลดล็อกเครื่องมือนี้');
            const cur = data.tools[id];
            if (cur >= D.TOOL_PRICES.length) return no('อัปเกรดเต็มแล้ว');
            if (level !== cur + 1) return no('ข้อมูลร้านเก่าแล้ว ลองอีกครั้ง');
            const price = D.TOOL_PRICES[cur];
            if (data.coins < price) return no('เหรียญไม่พอ');
            data.coins -= price; data.tools[id] = cur + 1;
            return { ok: true, data: data, price: price };
        }
        if (kind === 'skin') {
            if (!own(D.SKINS, id)) return no('ไม่รู้จักสกินนี้');
            if (data.skins.indexOf(id) >= 0) return no('มีสกินนี้แล้ว');
            if (data.coins < D.SKINS[id].price) return no('เหรียญไม่พอ');
            data.coins -= D.SKINS[id].price; data.skins.push(id); data.skin = id;
            return { ok: true, data: data, price: D.SKINS[id].price };
        }
        return no('ไม่รู้จักสินค้านี้');
    }
    function equip(prev, body) {
        const data = normalize(prev);
        if (body.tools !== undefined) {
            const t = body.tools;
            if (!Array.isArray(t) || t.length > D.MAX_EQUIPPED || t.some(function (id, i) { return !toolUnlocked(data, id) || t.indexOf(id) !== i; })) return { ok: false, error: 'เลือกเครื่องมือไม่ถูกต้อง', data: data };
            data.equipped = t.slice();
        }
        if (body.skin !== undefined) {
            if (data.skins.indexOf(body.skin) < 0) return { ok: false, error: 'ยังไม่มีสกินนี้', data: data };
            data.skin = body.skin;
        }
        return { ok: true, data: data };
    }

    // ---------- ความสำเร็จ: check(data หลังรวมผล, r = ผลรอบนี้) ----------
    const ACHIEVEMENTS = [
        { id: 'first', title: 'ไฟเขียวดวงแรก', desc: 'ผ่านด่านแรก', check: function (d) { return d.levelsWon >= 1; } },
        { id: 'town1', title: 'เจ้าถิ่นเมืองเก่า', desc: 'ผ่านบอสย่าน 1', check: function (d) { return won(d, '1-8'); } },
        { id: 'town2', title: 'ราชาราตรี', desc: 'ผ่านบอสย่าน 2', check: function (d) { return won(d, '2-8'); } },
        { id: 'town3', title: 'ผู้พิชิตน้ำหลาก', desc: 'ผ่านบอสย่าน 3', check: function (d) { return won(d, '3-8'); } },
        { id: 'town4', title: 'เจ้าภาพงานวัด', desc: 'ผ่านบอสย่าน 4', check: function (d) { return won(d, '4-8'); } },
        { id: 'town5', title: 'ผู้ว่าจราจร', desc: 'ผ่านด่านสุดท้าย', check: function (d) { return won(d, '5-8'); } },
        { id: 'stars60', title: 'นักสะสมดาว', desc: 'สะสม 60 ดาว', check: function (d) { return d.totalStars >= 60; } },
        { id: 'stars120', title: 'ดาวเต็มฟ้า', desc: 'ครบ 120 ดาว', check: function (d) { return d.totalStars >= 120; } },
        { id: 'combo25', title: 'ไหลลื่น', desc: 'คอมโบ 25', check: function (d, r) { return r.stats.bestCombo >= 25; } },
        { id: 'combo50', title: 'สายน้ำไม่หยุด', desc: 'คอมโบ 50', check: function (d, r) { return r.stats.bestCombo >= 50; } },
        { id: 'wave10', title: 'นักโต้คลื่นเขียว', desc: 'คลื่นเขียว 10 ครั้งในรอบเดียว', check: function (d, r) { return r.stats.waves >= 10; } },
        { id: 'wave200', title: 'มหาสมุทรสีเขียว', desc: 'คลื่นเขียวสะสม 200 ครั้ง', check: function (d) { return d.totals.waves >= 200; } },
        { id: 'saver', title: 'เพื่อนกู้ภัย', desc: 'ส่งรถพยาบาล 25 คัน', check: function (d) { return d.totals.ambulances >= 25; } },
        { id: 'sheriff', title: 'จับโจรได้แล้ว', desc: 'ช่วยตำรวจจับโจร 10 ครั้ง', check: function (d) { return d.totals.chases >= 10; } },
        { id: 'festival', title: 'หัวขบวน', desc: 'ขบวนแห่ผ่านครบ 10 ขบวน', check: function (d) { return d.totals.parades >= 10; } },
        { id: 'station', title: 'นายสถานี', desc: 'รถไฟผ่านปลอดภัย 30 ขบวน', check: function (d) { return d.totals.trains >= 30; } },
        { id: 'captain', title: 'กัปตันสะพาน', desc: 'เปิดสะพานให้เรือ 30 ลำ', check: function (d) { return d.totals.boats >= 30; } },
        { id: 'walker', title: 'เพื่อนคนเดินถนน', desc: 'พาคนข้ามถนน 500 คน', check: function (d) { return d.totals.peds >= 500; } },
        { id: 'electric', title: 'ช่างไฟมือไว', desc: 'กู้ไฟดับ 15 ครั้ง', check: function (d) { return d.totals.restarts >= 15; } },
        { id: 'busfan', title: 'แฟนรถเมล์', desc: 'ส่งรถเมล์ 150 คัน', check: function (d) { return (d.types.bus || 0) >= 150; } },
        { id: 'thousand', title: 'พันคันผ่านฉลุย', desc: 'ปล่อยรถสะสม 1,000 คัน', check: function (d) { return d.totals.cleared >= 1000; } },
        { id: 'tenk', title: 'หมื่นคันในตำนาน', desc: 'ปล่อยรถสะสม 10,000 คัน', check: function (d) { return d.totals.cleared >= 10000; } },
        { id: 'survivor5', title: 'ห้านาทีไม่มีล้ม', desc: 'ไม่รู้จบ 5 นาที', check: function (d) { return d.endless.bestTicks >= 9000; } },
        { id: 'survivor10', title: 'สิบนาทีเหล็ก', desc: 'ไม่รู้จบ 10 นาที', check: function (d) { return d.endless.bestTicks >= 18000; } },
        { id: 'score30k', title: 'สามหมื่นแต้ม', desc: 'ไม่รู้จบ 30,000 คะแนน', check: function (d) { return d.endless.best >= 30000; } },
        { id: 'perks', title: 'ลองทุกอย่าง', desc: 'ลองเพิร์กครบ 15 แบบ', check: function (d) { return Object.keys(d.perksTried).length >= 15; } },
        { id: 'streak7', title: 'ขาประจำ', desc: 'เล่นรายวันติดกัน 7 วัน', check: function (d) { return d.daily.bestStreak >= 7; } },
        { id: 'pure', title: 'มือเปล่า', desc: 'ผ่านบอส 3 ดาวโดยไม่ใช้เครื่องมือ', check: function (d, r) { const l = r.mode === 'campaign' && L.getLevel(r.levelId); return Boolean(l && l.boss && r.stars === 3 && !r.stats.toolsUsed); } },
        { id: 'maxed', title: 'ช่างอัปเกรด', desc: 'อัปเครื่องมือหนึ่งชิ้นจนเต็ม', check: function (d) { return D.TOOL_IDS.some(function (id) { return d.tools[id] >= D.TOOL_PRICES.length; }); } }
    ];
    function won(d, id) { return Boolean(d.levels[id] && d.levels[id].wins); }

    // ---------- รวมผลรอบเล่น ----------
    /** run = { runId, result (จาก TrafficCore.result ที่ server เล่นซ้ำเอง), ranked, date, cut } · cut = นับจากจุดเก็บล่าสุด ไม่ใช่ผลจบรอบ */
    function mergeRun(prev, run, nowIso) {
        const data = normalize(prev), r = run.result, s = r.stats, day = bangkokDate(new Date(nowIso));
        const out = { runId: run.runId, mode: r.mode, levelId: r.levelId, win: r.win, reason: r.reason, score: r.score, stars: r.stars, goals: r.goals, ticks: r.ticks, stage: r.stage, stats: s, ranked: false, isBest: false, newStars: 0, coins: 0, achievements: [], at: nowIso };
        data.plays++;
        TOTAL_KEYS.forEach(function (k) { data.totals[k] += int(s[k]); });
        Object.keys(s.byType).forEach(function (k) { if (own(D.VEHICLES, k)) data.types[k] = int(data.types[k]) + s.byType[k]; });
        r.perks.forEach(function (id) { data.perksTried[id] = 1; });
        let first = 0, repeat = 0;
        if (r.mode === 'campaign') {
            const lv = data.levels[r.levelId] || { stars: 0, best: 0, plays: 0, wins: 0 };
            lv.plays++;
            if (r.win) {
                if (!lv.wins) data.levelsWon++;
                lv.wins++;
                out.isBest = r.score > lv.best;
                lv.best = Math.max(lv.best, r.score);
                out.newStars = Math.max(0, r.stars - lv.stars);
                lv.stars = Math.max(lv.stars, r.stars);
                data.totalStars += out.newStars;
                first = out.newStars * COINS.star; repeat = COINS.replay;
            }
            data.levels[r.levelId] = lv;
        } else if (r.mode === 'endless') {
            data.endless.plays++;
            out.isBest = r.score > data.endless.best;
            data.endless.best = Math.max(data.endless.best, r.score);
            data.endless.bestTicks = Math.max(data.endless.bestTicks, r.ticks);
            data.endless.bestStage = Math.max(data.endless.bestStage, r.stage);
            repeat = Math.min(80, Math.floor(r.score / 250));
        } else if (run.ranked) {
            const d = data.daily;
            d.streak = d.lastDate === shiftDate(run.date, -1) ? d.streak + 1 : 1;
            d.bestStreak = Math.max(d.bestStreak, d.streak);
            d.lastDate = run.date;
            d.last = { date: run.date, score: r.score, ticks: r.ticks, stage: r.stage, cleared: s.cleared };
            if (run.cut) d.last.cut = out.cut = true;
            d.best = Math.max(d.best, r.score);
            out.ranked = true;
            first = COINS.dailyRanked; repeat = Math.min(60, Math.floor(r.score / 300));
        }
        if (data.coinDay.date !== day) data.coinDay = { date: day, n: 0 };
        repeat = Math.min(repeat, Math.max(0, COINS.dayCap - int(data.coinDay.n)));
        data.coinDay.n = int(data.coinDay.n) + repeat;
        ACHIEVEMENTS.forEach(function (a) {
            if (data.achievements[a.id] || !a.check(data, r)) return;
            data.achievements[a.id] = nowIso;
            out.achievements.push(a.id);
            first += COINS.achievement;
        });
        out.coins = first + repeat;
        data.coins += out.coins; data.coinsEarned += out.coins;
        data.recent.push({ runId: run.runId, seed: r.seed, mode: r.mode, score: r.score, ticks: r.ticks, ranked: out.ranked, cut: Boolean(out.cut) }); // คะแนนที่นับจริงของ runId นี้ (ส่งซ้ำจากอีกแท็บแล้วไม่ตรงกัน client ต้องบอกผู้เล่น)
        data.recent = data.recent.slice(-RECENT_KEEP);
        data.lastResult = out;
        return data;
    }
    function liveStreak(data, today) { const d = data && data.daily; return d && (d.lastDate === today || d.lastDate === shiftDate(today, -1)) ? d.streak : 0; }

    return { COINS, ACHIEVEMENTS, bangkokDate, shiftDate, dateFromDailySeed, normalize, isUnlocked, toolUnlocked, buy, equip, mergeRun, liveStreak };
});

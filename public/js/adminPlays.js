/* "ใครเล่นอะไร เมื่อไหร่" ของหน้าแอดมิน
 * ใช้สองที่ด้วยตัวกรองชุดเดียวกัน: แท็บภาพรวม (ยอด กราฟ เกม คน) และแท็บบันทึกกิจกรรม (ทีละรอบ)
 * ชื่อผู้เล่น/ห้องใส่ด้วย textContent เสมอ — ห้ามต่อเป็น HTML
 */
(() => {
    'use strict';
    const body = document.querySelector('[data-plays="body"]');
    const filterBars = [...document.querySelectorAll('[data-plays-filters]')];
    if (!filterBars.length) return;
    const all = (selector) => [...document.querySelectorAll(selector)];
    const part = (name) => document.querySelector(`[data-plays="${name}"]`);

    // ---------- ตัวช่วย ----------
    const ZONE = 'Asia/Bangkok';
    const number = (value) => (Number(value) || 0).toLocaleString('th-TH');
    const dayFormat = (options) => (key) => new Date(`${key}T12:00:00+07:00`).toLocaleDateString('th-TH', { timeZone: ZONE, ...options });
    const shortDay = dayFormat({ day: 'numeric', month: 'short' });
    const fullDay = dayFormat({ weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
    const mediumDay = dayFormat({ day: 'numeric', month: 'short', year: 'numeric' });
    const weekDay = dayFormat({ weekday: 'short', day: 'numeric', month: 'short' });
    const scopeDay = dayFormat({ weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' });
    const month = (key) => dayFormat({ month: 'short', year: '2-digit' })(`${key}-01`);
    const fullMonth = (key) => dayFormat({ month: 'long', year: 'numeric' })(`${key}-01`);
    const clock = (value, seconds) => new Date(value).toLocaleTimeString('th-TH', { timeZone: ZONE, hour: '2-digit', minute: '2-digit', ...(seconds ? { second: '2-digit' } : {}) });
    const today = () => new Date().toLocaleDateString('sv-SE', { timeZone: ZONE });
    const shift = (key, days) => new Date(Date.parse(`${key}T00:00:00Z`) + days * 864e5).toISOString().slice(0, 10);
    const span = (from, to) => Math.round((Date.parse(to) - Date.parse(from)) / 864e5) + 1;
    const isDay = (value) => /^20\d{2}-\d{2}-\d{2}$/.test(value || '') && !Number.isNaN(Date.parse(value));
    const lasting = (from, to) => {
        const minutes = Math.max(1, Math.round((Date.parse(to) - Date.parse(from)) / 6e4));
        return minutes < 60 ? `${number(minutes)} นาที` : `${number(Math.floor(minutes / 60))} ชม.${minutes % 60 ? ` ${number(minutes % 60)} นาที` : ''}`;
    };

    /** h('button.a.b', { type:'button', data:{x:1} }, 'ข้อความ', ลูก) — ข้อความกลายเป็น text node เสมอ */
    function h(tag, props, ...children) {
        const [name, ...classes] = tag.split('.');
        const element = document.createElement(name);
        if (classes.length) element.className = classes.join(' ');
        for (const [key, value] of Object.entries(props || {})) {
            if (value === null || value === undefined || value === false) continue;
            if (key === 'data') Object.assign(element.dataset, value);
            else if (key === 'css') for (const [property, amount] of Object.entries(value)) element.style.setProperty(property, amount);
            else element.setAttribute(key, value === true ? '' : value);
        }
        element.append(...children.flat(2).filter((child) => child !== null && child !== undefined && child !== false && child !== ''));
        return element;
    }
    const PATHS = {
        open: 'm9 5 7 7-7 7', close: 'M6 6l12 12M18 6 6 18', back: 'm15 5-7 7 7 7',
    };
    function icon(name) {
        const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
        svg.setAttribute('viewBox', '0 0 24 24');
        svg.setAttribute('aria-hidden', 'true');
        const path = document.createElementNS('http://www.w3.org/2000/svg', 'path');
        path.setAttribute('d', PATHS[name]);
        svg.append(path);
        return svg;
    }
    function avatar(person, size) {
        const box = h('span.plays-avatar', { 'aria-hidden': 'true' });
        // ตัววาดรูปกลางของเว็บ escape ค่าของผู้เล่นให้แล้ว
        if (window.renderPlayerAvatar) box.innerHTML = window.renderPlayerAvatar({ ...person, playerName: '' }, { size, title: '' });
        else box.textContent = person.avatar || '👤';
        return box;
    }
    const nameOf = (person) => person.playerName || 'ไม่มีชื่อ';
    const faces = (people, count, size) => h('span.plays-faces', null, people.slice(0, count).map((person) => avatar(person, size)));
    /** "Mark., ฟ้า, นุ่น และอีก 9 คน" */
    function nameLine(people, total, count) {
        const shown = people.slice(0, count), rest = total - shown.length;
        return h('span.plays-names', null, h('span', null, shown.map(nameOf).join(', ')), rest > 0 ? h('small', null, `และอีก ${number(rest)} คน`) : null);
    }
    /** "6 คน  Mark., ฟ้า, นุ่น…" — จำนวนขึ้นก่อน ไม่ต้องบวกเอง */
    const headCount = (people, bots) => [`${number(people)} คน`, bots ? `บอท ${number(bots)}` : ''].filter(Boolean).join(' + ');
    const seen = new Map(); // playerId → คนที่เคยโชว์ (ชื่อบนป้าย "เฉพาะ …" ขึ้นทันทีที่กด)
    const personButton = (person, note) => (seen.set(person.playerId, person), h('button.plays-person', { type: 'button', data: { player: person.playerId }, title: `ดูเฉพาะ ${nameOf(person)}` },
        avatar(person, 28), h('span.plays-person-name', null, nameOf(person)), note));
    const emptyNote = (text, ...actions) => h('div.plays-empty', null, h('p', null, text), actions);

    // ---------- ตัวกรอง (ชุดเดียวใช้ทุกแท็บ) ----------
    const PRESETS = { today: 'วันนี้', yesterday: 'เมื่อวาน', 7: '7 วัน', 30: '30 วัน', all: 'ทั้งหมด' };
    const state = { range: 'today', from: today(), to: today(), mode: 'all', player: '', metric: 'people', table: false, back: null };
    let data = null, choices = [], firstDay = '2026-10-31', editing = null;
    function presetDays(range) {
        const now = today();
        if (range === 'yesterday') return [shift(now, -1), shift(now, -1)];
        if (range === '7' || range === '30') return [shift(now, 1 - Number(range)), now];
        if (range === 'all') return [firstDay, now];
        return [now, now];
    }
    // วันที่ที่เลือกเองตรงกับปุ่มไหนอยู่แล้ว ให้ปุ่มนั้นติดด้วย
    const presetOf = (from, to) => ['today', 'yesterday', '7', '30'].find((range) => presetDays(range).join() === [from, to].join()) || 'custom';
    function setRange(range, from, to) {
        state.range = range;
        [state.from, state.to] = range === 'custom' ? [from, to] : presetDays(range);
    }
    function readAddress() {
        const params = new URLSearchParams(location.search);
        const from = params.get('from'), to = params.get('to'), range = params.get('range');
        // ลิงก์รุ่นก่อน: ?days=3 · ?period=all · ?period=month&month=2026-11
        const oldMonth = /^20\d{2}-(0[1-9]|1[0-2])$/.test(params.get('month') || '') ? params.get('month') : '';
        if (isDay(from) || isDay(to)) {
            const days = [isDay(from) ? from : to, isDay(to) ? to : from].sort().map((day) => (day > today() ? today() : day));
            setRange(presetOf(...days), ...days);
        } else if (PRESETS[range]) setRange(range);
        else if (params.get('period') === 'all') setRange('all');
        else if (params.get('period') === 'month' && oldMonth) {
            const [year, number] = oldMonth.split('-').map(Number);
            const last = new Date(Date.UTC(year, number, 0)).toISOString().slice(0, 10);
            setRange('custom', `${oldMonth}-01`, last < today() ? last : today());
        } else if (['3', '7'].includes(params.get('days'))) {
            const days = [shift(today(), 1 - Number(params.get('days'))), today()];
            setRange(presetOf(...days), ...days);
        } else setRange('today');
        state.mode = (params.get('mode') || 'all').slice(0, 80);
        state.player = (params.get('focusPlayer') || '').slice(0, 80);
    }
    function writeAddress() {
        const params = new URLSearchParams(location.search);
        for (const key of ['range', 'from', 'to', 'mode', 'focusPlayer', 'days', 'period', 'month']) params.delete(key);
        if (state.range === 'custom') { params.set('from', state.from); params.set('to', state.to); }
        else if (state.range !== 'today') params.set('range', state.range);
        if (state.mode !== 'all') params.set('mode', state.mode);
        if (state.player) params.set('focusPlayer', state.player);
        history.replaceState(null, '', location.pathname + (params.size ? `?${params}` : '') + location.hash);
    }
    function query(extra) {
        const params = new URLSearchParams();
        // หน้าเปิดค้างข้ามเที่ยงคืน "วันนี้" ต้องขยับตาม
        if (state.range !== 'custom') setRange(state.range);
        if (state.range === 'all') params.set('period', 'all');
        else {
            params.set('period', 'range');
            params.set('from', state.from);
            params.set('to', state.to);
        }
        if (state.mode !== 'all') params.set('mode', state.mode);
        if (state.player) params.set('playerId', state.player);
        for (const [key, value] of Object.entries(extra || {})) if (value) params.set(key, value);
        return params;
    }
    function rangeTitle(from, to) {
        const now = today();
        if (state.range === 'all') return `ตั้งแต่เริ่มเก็บ ${mediumDay(from)} – วันนี้`;
        if (from === to) return `${from === now ? 'วันนี้ · ' : from === shift(now, -1) ? 'เมื่อวาน · ' : ''}${scopeDay(from)}`;
        return `${mediumDay(from)} – ${to === now ? 'วันนี้' : mediumDay(to)} · ${number(span(from, to))} วัน`;
    }
    function showFilters() {
        const now = today(), whole = state.range === 'all';
        const days = [data && whole ? data.range.from : state.from, whole ? now : state.to];
        for (const bar of filterBars) {
            bar.querySelectorAll('[data-range]').forEach((button) => button.setAttribute('aria-pressed', String(button.dataset.range === state.range)));
            bar.querySelectorAll('[data-date]').forEach((input) => {
                // เขียนทับแม้เป็นค่าเดิม เลขที่พิมพ์ค้างไว้ก็หาย (พิมพ์ 1 แล้ว 5 กลายเป็น 05) จึงแตะเฉพาะตอนค่าเปลี่ยน
                const set = (name, value) => { if (input[name] !== value) input[name] = value; };
                set('min', firstDay);
                set('max', now);
                if (input !== editing) set('value', days[input.dataset.date === 'from' ? 0 : 1]);
            });
            const select = bar.querySelector('[data-plays-mode]');
            if (select) {
                const modes = choices.slice().sort((a, b) => a.name.localeCompare(b.name, 'th'));
                if (state.mode !== 'all' && !modes.some((item) => item.mode === state.mode)) modes.push(gameInfo(state.mode));
                const list = [['ทุกเกม', 'all'], ...modes.map((item) => [`${item.icon} ${item.name}`, item.mode])], key = JSON.stringify(list);
                // รายการเดิมไม่ต้องสร้างใหม่ ไม่งั้นรายการที่กำลังเปิดเลือกอยู่ปิดไปเอง
                if (select.dataset.list !== key) { select.dataset.list = key; select.replaceChildren(...list.map((item) => new Option(...item))); }
                if (select.value !== state.mode) select.value = state.mode;
            }
            const chip = bar.querySelector('[data-plays-person]');
            chip.hidden = !state.player;
            if (state.player) {
                const person = data?.person?.playerId === state.player ? data.person : seen.get(state.player) || {};
                chip.replaceChildren(avatar(person, 24), h('span', null, `เฉพาะ ${person.playerName || 'ผู้เล่นคนนี้'}`), icon('close'));
                chip.setAttribute('aria-label', `เลิกดูเฉพาะ ${person.playerName || 'ผู้เล่นคนนี้'}`);
            }
        }
        all('[data-plays-scope]').forEach((line) => { line.textContent = rangeTitle(...days); });
        all('[data-step]').forEach((button) => {
            const size = span(...days) * Number(button.dataset.step);
            button.disabled = whole || (size > 0 ? days[1] >= now : days[0] <= firstDay);
        });
    }
    // โต๊ะไพ่ที่เลิกก่อนจบตาแรกมีคนแต่ 0 รอบ · รอบเก่าที่ไม่มีรหัสคนเล่นมีรอบแต่ 0 คน
    const played = () => Boolean(data.totals.people || data.totals.rounds);
    const known = new Map(); // mode → { icon, name } จากทุกคำตอบที่เคยได้
    const gameInfo = (mode) => known.get(mode) || { mode, icon: '🎮', name: mode };
    function change(update, keepBack) {
        if (!keepBack) state.back = null;
        update();
        all('[data-plays-date-error]').forEach((line) => { line.hidden = true; });
        writeAddress();
        showFilters();
        load();
        document.dispatchEvent(new CustomEvent('plays:filter'));
    }

    // ---------- โหลดข้อมูล ----------
    async function get(path, params, signal) {
        const response = await fetch(`/admin/api/plays${path}?${params}`, { credentials: 'same-origin', cache: 'no-store', signal });
        if (response.status === 401 || response.status === 403) throw new Error('หมดเวลาใช้งานแล้ว เข้าสู่ระบบแอดมินใหม่อีกครั้ง');
        const answer = await response.json();
        if (response.ok && answer.success) return answer;
        throw Object.assign(new Error(answer.error || 'โหลดข้อมูลไม่สำเร็จ'), { starting: answer.starting });
    }
    const plain = (error) => error instanceof TypeError ? 'เชื่อมต่อเซิร์ฟเวอร์ไม่ได้' : error.message;
    const setStatus = (text) => all('[data-plays-status]').forEach((line) => { line.textContent = text; });
    const show = (selector, visible) => all(selector).forEach((box) => { box.hidden = !visible; });
    const STARTING_LIMIT = 180000; // เตรียมประวัตินานกว่านี้ถือว่ามีปัญหา บอกตรงๆ แทนที่จะให้รอไปเรื่อยๆ
    let request = null, waiting = null, loadedAt = 0, loading = false, failed = false, startingSince = 0;
    // again = ลองใหม่เองระหว่างที่กล่องข้อผิดพลาดขึ้นอยู่ ไม่ต้องกะพริบแถบโหลดให้หน้ากระโดด
    async function load({ fresh = false, quiet = false, again = false } = {}) {
        if (quiet && loading) return;
        loading = true;
        clearTimeout(waiting);
        request?.abort();
        const mine = request = new AbortController();
        if (!quiet) {
            body?.setAttribute('aria-busy', 'true');
            all('[data-plays-gamechips]').forEach((box) => box.setAttribute('aria-busy', 'true'));
            if (!again) {
                if (!data) skeleton();
                failed = false;
            }
        }
        if (roundsShown()) loadRounds({ reset: true, fresh, quiet: quiet || again });
        else if (!quiet || leftAt === null) roundsStale = true;
        try {
            const answer = await get('', query({ fresh: fresh && '1' }), mine.signal);
            if (mine !== request) return;
            data = answer;
            choices = answer.modes;
            loadedAt = Date.now();
            startingSince = 0;
            failed = false;
            if (answer.range.recordedSince) firstDay = answer.range.recordedSince;
            answer.modes.forEach((item) => known.set(item.mode, item));
            show('[data-plays-problem], [data-plays-waiting]', false);
            render();
            setStatus(`อัปเดต ${clock(answer.generatedAt)} น.`);
            body?.setAttribute('aria-busy', 'false');
            loading = false;
        } catch (error) {
            if (mine !== request || error.name === 'AbortError') return;
            loading = false;
            if (quiet) return; // ยอดบนจอยังถูกตามเวลา "อัปเดต" ที่บอกไว้ รอบหน้าลองใหม่
            if (error.starting && !startingSince) startingSince = Date.now();
            if (error.starting && Date.now() - startingSince < STARTING_LIMIT) {
                setStatus('');
                show('[data-plays-problem]', false);
                show('[data-plays-waiting]', true);
                waiting = setTimeout(load, 2500);
                return;
            }
            fail(error);
        }
    }
    // โหลดไม่ได้: เอาตัวเลขเก่าออกทุกที่ ไม่ปล่อยให้ดูเหมือนเป็นของช่วงที่เพิ่งเลือก
    function fail(error) {
        failed = true;
        data = null;
        startingSince = 0;
        setStatus('');
        show('[data-plays-waiting]', false);
        show('[data-plays-problem]', true);
        all('[data-plays-problem]').forEach((box) => { box.firstElementChild.textContent = plain(error); });
        all('[data-plays-sum], [data-plays-gamechips]').forEach((box) => { box.replaceChildren(); box.setAttribute('aria-busy', 'false'); });
        body?.setAttribute('aria-busy', 'false');
        if (body) body.hidden = true;
        if (!roundsHost) return;
        roundsRequest?.abort();
        roundsStale = true;
        roundsHost.replaceChildren();
        roundsHost.setAttribute('aria-busy', 'false');
    }
    function skeleton() {
        if (!body) return;
        body.hidden = false;
        const block = (name) => h(`div.plays-skeleton.${name}`);
        part('totals').replaceChildren(...[0, 1, 2].map(() => block('is-total')));
        part('chart').replaceChildren(block('is-chart'));
        part('games').replaceChildren(...[0, 1, 2, 3].map(() => h('li', null, block('is-row'))));
        part('people').replaceChildren(...[0, 1, 2].map(() => h('li', null, block('is-row'))));
        part('hours').replaceChildren(block('is-hours'));
    }

    // ---------- ภาพรวม ----------
    const openGames = new Set(), nameLists = new Map();
    let allPeople = false, moreGames = false;
    function render() {
        nameLists.clear();
        showFilters();
        renderChips();
        if (!body) return;
        body.hidden = false;
        renderTotals();
        renderChart();
        renderGames();
        renderPeople();
        renderHours();
    }
    function renderTotals() {
        const total = data.totals;
        const cards = state.player
            ? [['รอบที่เล่น', total.rounds, 'rounds'], ['เกมที่เล่น', total.games, 'games'], ['วันที่มาเล่น', total.days, '']]
            : [['คนเล่น', total.people, 'people'], ['รอบที่เล่น', total.rounds, 'rounds'], ['เกมที่เล่น', total.games, 'games']];
        const hint = { rounds: 'ดูทีละรอบ', games: 'ดูทีละเกม', people: 'ดูรายชื่อ' };
        part('totals').replaceChildren(...cards.map(([label, value, go]) => h('div', null,
            h('dt', null, label),
            h('dd', null, h('strong', null, number(value)), go && value ? h('button.plays-link', { type: 'button', data: { go } }, h('span', null, hint[go]), icon('open')) : null))));
    }
    const points = () => (data.unit === 'hour'
        ? data.hours.map((item) => ({ key: String(item.hour), label: String(item.hour).padStart(2, '0'), title: hourTitle(item.hour), people: item.people }))
        : data.points.map((item) => ({ ...item,
            label: data.unit === 'month' ? month(item.key) : shortDay(item.key),
            title: data.unit === 'month' ? fullMonth(item.key) : fullDay(item.key) })));
    const hourTitle = (hour) => `${String(hour).padStart(2, '0')}:00–${String((hour + 1) % 24).padStart(2, '0')}:00 น.`;
    function renderChart() {
        const unit = data.unit, hourly = unit === 'hour', title = document.getElementById('playsChartTitle');
        const empty = !played();
        title.closest('section').hidden = hourly && Boolean(state.player) && !empty;
        title.textContent = state.player
            ? unit === 'month' ? 'เล่นกี่รอบในแต่ละเดือน' : 'เล่นกี่รอบในแต่ละวัน'
            : hourly ? 'คนเข้ามาเล่นช่วงกี่โมง' : `${state.metric === 'rounds' ? 'เล่นกี่รอบ' : 'มีคนเล่นกี่คน'}ในแต่ละ${unit === 'month' ? 'เดือน' : 'วัน'}`;
        const metric = hourly ? 'people' : state.player ? 'rounds' : state.metric;
        part('metric').hidden = hourly || Boolean(state.player);
        part('metric').querySelectorAll('button').forEach((button) => button.setAttribute('aria-pressed', String(button.dataset.metric === state.metric)));
        const back = document.querySelector('[data-plays-back]');
        back.hidden = !state.back;
        if (state.back) back.replaceChildren(icon('back'), `กลับไป ${state.back.label}`);
        const table = document.querySelector('[data-plays-table]');
        table.textContent = state.table ? 'กราฟ' : 'ตาราง';
        const host = part('chart'), items = points();
        table.hidden = !items.some((item) => item.people || item.rounds);
        if (state.table || table.hidden) part('metric').hidden = true;
        if (table.hidden) return host.replaceChildren(nothing());
        if (state.table) return host.replaceChildren(dataTable(items, unit));
        drawChart(host, items, { metric, unit, label: title.textContent, pick: hourly ? null : pickPoint });
    }
    function nothing() {
        const yesterday = state.range === 'today' && !state.player && state.mode === 'all';
        const filtered = state.player || state.mode !== 'all';
        const now = state.to === today() && state.from === state.to;
        const when = now ? 'วันนี้' : state.range === 'yesterday' ? 'เมื่อวาน' : state.range === 'all' ? '' : state.from === state.to ? `วันที่ ${shortDay(state.from)} ` : `${shortDay(state.from)} – ${state.to === today() ? 'วันนี้' : shortDay(state.to)} `;
        const who = state.player ? `${/ $/.test(when) || !when ? '' : ' '}${data?.person?.playerName || 'คนนี้'} ${now ? 'ยังไม่ได้เล่น' : 'ไม่ได้เล่น'}` : now ? 'ยังไม่มีใครเล่น' : 'ไม่มีใครเล่น';
        return emptyNote(`${when}${who}${state.mode === 'all' ? '' : ` ${gameInfo(state.mode).name}`}`,
            yesterday ? h('button.insights-button', { type: 'button', data: { quick: 'yesterday' } }, 'ดูเมื่อวาน') : null,
            filtered ? h('button.insights-button', { type: 'button', data: { quick: 'clear' } }, 'ดูทุกเกม ทุกคน') : null,
            !yesterday && !filtered && state.range !== 'all' ? h('button.insights-button', { type: 'button', data: { quick: 'all' } }, 'ดูทั้งหมด') : null);
    }
    function pickPoint(item) {
        const label = PRESETS[state.range] || `${shortDay(state.from)} – ${shortDay(state.to)}`;
        const from = data.unit === 'month' ? `${item.key}-01` : item.key;
        const end = data.unit === 'month' ? shift(new Date(Date.UTC(...item.key.split('-').map(Number), 1)).toISOString().slice(0, 10), -1) : item.key;
        const to = end > today() ? today() : end;
        const back = state.back || { range: state.range, from: state.from, to: state.to, label };
        change(() => { state.back = back; setRange(presetOf(from, to), from, to); }, true);
    }
    const topGames = (item) => (item.games || []).map((game) => ({ ...gameInfo(game.mode), people: game.people, rounds: game.rounds }));
    function dataTable(items, unit) {
        const alone = Boolean(state.player); // ดูคนเดียว จำนวนคนเป็น 1 เสมอ
        const heads = [[unit === 'hour' ? 'เวลา' : unit === 'month' ? 'เดือน' : 'วัน'], alone ? null : ['คน', 'is-number'], unit === 'hour' ? null : ['รอบ', 'is-number'], unit === 'hour' ? null : [alone ? 'เกมที่เล่นเยอะ' : 'เกมที่คนเล่นเยอะ', 'is-games']].filter(Boolean);
        const rows = (unit === 'hour' ? items : items.slice().reverse()).filter((item) => item.people || item.rounds);
        return h('div.plays-table', { tabindex: '0', role: 'region', 'aria-label': 'ตารางตัวเลขของกราฟ' }, h('table', null,
            h('thead', null, h('tr', null, heads.map(([head, kind]) => h('th', { scope: 'col', class: kind }, head)))),
            h('tbody', null, rows.map((item) => h('tr', null,
                h('th', { scope: 'row' }, unit === 'hour' ? item.title : h('button.plays-link', { type: 'button', data: { point: item.key } }, unit === 'month' ? item.title : weekDay(item.key))),
                alone ? null : h('td.is-number', null, number(item.people)),
                unit === 'hour' ? null : [h('td.is-number', null, number(item.rounds)), h('td.is-games', null, topGames(item).map((game) => h('span', null, `${game.icon} `, h('span', null, `${game.name} `), number(alone ? game.rounds : game.people))))])))));
    }

    // ---------- กราฟแท่ง: ชี้ แตะ หรือกดลูกศร แล้วบอกตัวเลขของแท่งนั้น ----------
    function scale(max) {
        const steps = [1, 2, 5, 10, 20, 25, 50, 100, 200, 250, 500, 1000, 2000, 2500, 5000, 10000, 20000, 50000, 100000];
        const step = steps.find((size) => max / size <= 4) || Math.ceil(max / 4);
        return { step, top: Math.max(step, Math.ceil(max / step) * step) };
    }
    const charts = new Map(); // host → วาดใหม่เมื่อความกว้างเปลี่ยน
    const resized = new ResizeObserver((entries) => entries.forEach(({ target, contentRect }) => {
        const chart = charts.get(target);
        if (chart && Math.abs(chart.width - contentRect.width) > 1 && contentRect.width) chart.labels(contentRect.width);
    }));
    function drawChart(host, items, { metric, unit, label, pick, compact }) {
        const value = (item) => Number(item[metric]) || 0;
        const { top, step } = scale(Math.max(...items.map(value)));
        const peak = items.reduce((best, item, index) => value(item) > value(items[best]) ? index : best, 0);
        const ticks = Array.from({ length: Math.round(top / step) + 1 }, (_, index) => index * step);
        const drillText = (item) => `ดู${unit === 'month' ? `เดือน ${month(item.key)}` : `วันที่ ${shortDay(item.key)}`}`;
        const count = (item, name) => `${number(item[name])} ${name === 'people' ? 'คน' : 'รอบ'}`;
        const said = (item) => [item.title, item.people === undefined || state.player ? '' : count(item, 'people'), item.rounds === undefined ? '' : count(item, 'rounds')].filter(Boolean).join(' · ');
        const columns = items.map((item, index) => h(pick ? 'button.plays-col' : 'span.plays-col', {
            type: pick ? 'button' : null, role: pick ? null : 'img', tabindex: index === peak ? '0' : '-1',
            'aria-label': said(item) + (pick ? ` · กดเพื่อ${drillText(item)}` : ''), data: { index },
        }, h('span.plays-bar', { css: { height: `${(100 * value(item)) / top}%` } }, index === peak && value(item) ? h('span.plays-peak', null, number(value(item))) : null)));
        const tip = h('div.plays-tip', { hidden: true, 'aria-hidden': 'true' });
        const plot = h('div.plays-plot', { role: 'group', 'aria-label': `${label} ใช้ลูกศรซ้ายขวาเลื่อนดูทีละแท่ง` },
            ticks.map((tick) => h('span.plays-grid', { css: { bottom: `${(100 * tick) / top}%` } })), columns, tip);
        const names = h('div.plays-labels', { 'aria-hidden': 'true' });
        host.replaceChildren(h(`div.plays-chart${compact ? '.is-compact' : ''}`, { css: { '--n': items.length } },
            h('div.plays-axis', { 'aria-hidden': 'true' }, ticks.map((tick) => h('span', { css: { bottom: `${(100 * tick) / top}%` } }, number(tick)))), plot, names));

        let shown = -1, pointer = '';
        function show(index, pinned) {
            if (!items[index]) return hide();
            if (index === shown && pinned === tip.classList.contains('is-pinned')) return;
            columns[shown]?.classList.remove('is-on');
            shown = index;
            columns[index].classList.add('is-on');
            const item = items[index], games = topGames(item);
            tip.replaceChildren(...[
                h('p.plays-tip-day', null, item.title),
                item.people !== undefined && !state.player ? h('p.plays-tip-value', null, h('strong', null, number(item.people)), 'คน') : null,
                item.rounds !== undefined ? h('p.plays-tip-value', null, h('strong', null, number(item.rounds)), 'รอบ') : null,
                games.length ? h('ul', null, games.map((game) => h('li', null, h('span', null, `${game.icon} ${game.name}`), h('span', null, state.player ? `${number(game.rounds)} รอบ` : `${number(game.people)} คน`)))) : null,
                pick && pinned && (item.people || item.rounds) ? h('button.insights-button', { type: 'button', tabindex: '-1' }, drillText(item)) : null,
                pick && !pinned && (item.people || item.rounds) ? h('p.plays-tip-hint', null, `กดเพื่อ${drillText(item)}`) : null,
            ].filter(Boolean));
            tip.classList.toggle('is-pinned', Boolean(pinned));
            tip.hidden = false;
            const width = plot.clientWidth, column = columns[index], middle = column.offsetLeft + column.offsetWidth / 2, half = Math.max(16, column.offsetWidth / 2) + 8;
            const narrow = width < 480, right = middle + half + tip.offsetWidth <= width;
            tip.classList.toggle('is-above', narrow);
            const left = narrow ? middle - tip.offsetWidth / 2 : right ? middle + half : middle - half - tip.offsetWidth;
            tip.style.left = `${Math.max(0, Math.min(width - tip.offsetWidth, left))}px`;
        }
        function hide() {
            columns[shown]?.classList.remove('is-on');
            shown = -1;
            tip.hidden = true;
            tip.classList.remove('is-pinned');
        }
        const indexAt = (event) => Math.max(0, Math.min(items.length - 1, Math.floor(((event.clientX - plot.getBoundingClientRect().left) / plot.clientWidth) * items.length)));
        plot.addEventListener('pointerdown', (event) => { pointer = event.pointerType; });
        plot.addEventListener('pointermove', (event) => { if (event.pointerType !== 'touch' && !tip.contains(event.target)) show(indexAt(event), false); });
        plot.addEventListener('pointerleave', (event) => { if (event.pointerType !== 'touch') hide(); });
        plot.addEventListener('focusin', (event) => { const column = event.target.closest('.plays-col'); if (column && pointer !== 'touch') show(Number(column.dataset.index), false); });
        plot.addEventListener('focusout', (event) => { if (!plot.contains(event.relatedTarget)) hide(); });
        plot.addEventListener('click', (event) => {
            const touch = pointer === 'touch';
            pointer = '';
            if (tip.contains(event.target)) { if (event.target.closest('button') && items[shown]) pick(items[shown]); return; }
            const index = event.detail ? indexAt(event) : Number(event.target.closest('.plays-col')?.dataset.index);
            if (!items[index]) return;
            // นิ้วบังแท่ง: แตะแล้วบอกตัวเลขก่อน มีปุ่มให้เข้าไปดู · เมาส์เห็นตัวเลขตั้งแต่ชี้แล้ว กดคือเข้าไปเลย
            if (touch) show(index, true);
            else if (pick && (items[index].people || items[index].rounds)) pick(items[index]);
        });
        plot.addEventListener('keydown', (event) => {
            const now = Number(document.activeElement?.dataset?.index);
            if (!Number.isInteger(now)) return;
            const next = { ArrowLeft: now - 1, ArrowRight: now + 1, Home: 0, End: items.length - 1 }[event.key];
            if (event.key === 'Escape') hide();
            if (next === undefined || !columns[next]) return;
            event.preventDefault();
            columns[now].tabIndex = -1;
            columns[next].tabIndex = 0;
            columns[next].focus();
        });

        const chart = { width: 0, labels(width) {
            chart.width = width;
            hide();
            const wide = names.clientWidth || width, room = unit === 'hour' ? 34 : 60;
            const every = Math.max(1, Math.ceil(items.length / Math.max(2, Math.floor(wide / room))));
            const from = unit === 'hour' ? 0 : (items.length - 1) % every;
            const labels = items.flatMap((item, index) => index % every === from ? [[h('span', null, item.label), (index + 0.5) / items.length]] : []);
            names.replaceChildren(...labels.map(([label]) => label));
            const sizes = labels.map(([label]) => label.offsetWidth);
            let free = Infinity; // ไล่จากขวา อันที่ชนตัวถัดไปไม่ต้องโชว์
            labels.forEach((_, step) => {
                const index = labels.length - 1 - step, [label, middle] = labels[index];
                const left = Math.max(0, Math.min(wide - sizes[index], wide * middle - sizes[index] / 2));
                if (left + sizes[index] + 6 > free) return label.remove();
                label.style.setProperty('transform', `translateX(${left}px)`);
                free = left;
            });
        } };
        charts.set(host, chart);
        chart.labels(host.clientWidth || 600);
        resized.observe(host);
    }
    // แตะที่อื่น = ปิดป้ายตัวเลขที่ค้างไว้
    document.addEventListener('pointerdown', (event) => {
        if (!event.target.closest?.('.plays-plot')) all('.plays-tip.is-pinned').forEach((tip) => { tip.hidden = true; tip.classList.remove('is-pinned'); });
    });

    const GAMES_SHOWN = 8;
    function renderGames() {
        const host = part('games'), one = Boolean(state.player), games = data.games;
        document.getElementById('playsGamesTitle').textContent = one ? 'เล่นเกมไหนบ้าง' : 'เกมไหน ใครเล่นบ้าง';
        document.getElementById('playsGamesTitle').nextElementSibling.hidden = one;
        host.closest('.plays-columns').hidden = !games.length; // กราฟด้านบนบอกแล้วว่าไม่มีใครเล่น
        const size = (game) => (one ? game.rounds : game.people), most = Math.max(1, ...games.map(size));
        const shown = moreGames ? games : games.slice(0, GAMES_SHOWN);
        host.replaceChildren(...shown.map((game) => {
            // มีเกมเดียวก็เปิดรายชื่อให้เลย (ไม่จำไว้ในชุดที่ผู้ใช้กดเปิดเอง)
            const open = !one && (games.length === 1 || openGames.has(game.mode)), id = `playsGame-${game.mode}`;
            const head = h('button.plays-game-head', { type: 'button', data: { game: game.mode }, 'data-chosen': openGames.has(game.mode), 'aria-expanded': one ? null : String(open), 'aria-controls': one ? null : id },
                h('span.plays-icon', { 'aria-hidden': 'true' }, game.icon),
                h('span.plays-game-main', null,
                    h('span.plays-game-line', null, h('span.plays-game-name', null, game.name),
                        h('span.plays-game-nums', null, one ? null : h('strong', null, `${number(game.people)} คน`), h('span', null, `${number(game.rounds)} รอบ`))),
                    h('span.plays-track', { 'aria-hidden': 'true' }, h('span', { css: { width: `${(100 * size(game)) / most}%` } })),
                    game.faces.length ? h('span.plays-who', null, faces(game.faces, 4, 24), nameLine(game.faces, game.people, 4)) : null),
                one ? null : icon('open'));
            const item = h('li.plays-game', null, head);
            if (!one) {
                const panel = h('div.plays-game-body', { id, hidden: !open });
                item.append(panel);
                if (open) fillNames(panel, game);
            }
            return item;
        }), ...(games.length > shown.length ? [h('li', null, h('button.insights-button.plays-more', { type: 'button', data: { more: 'games' } }, `ดูอีก ${number(games.length - shown.length)} เกม`))] : []));
    }
    /** ชื่อทุกคนของเกมหนึ่ง (mode ว่าง = ทุกเกม) ทีละหน้า */
    async function names(mode, offset) {
        const key = `${mode}|${offset}`;
        if (!nameLists.has(key)) {
            const params = query({ offset: offset ? String(offset) : '' });
            if (mode) params.set('mode', mode);
            nameLists.set(key, get('/people', params).catch((error) => { nameLists.delete(key); throw error; }));
        }
        return nameLists.get(key);
    }
    async function fillNames(panel, game) {
        const list = h('div.plays-name-grid'), tools = h('div.plays-game-tools', null,
            state.mode === game.mode ? null : h('button.plays-link', { type: 'button', data: { only: game.mode } }, 'ดูเฉพาะเกมนี้', icon('open')),
            h('button.plays-link', { type: 'button', data: { rounds: game.mode } }, 'ดูทีละรอบ', icon('open')));
        panel.replaceChildren(list, tools);
        const add = (people) => list.append(...people.map((person) => personButton(person, h('small', null, `${number(person.rounds)} รอบ`))));
        if (game.faces.length >= game.people) return add(game.faces);
        await fillPages(list, game.mode, add);
    }
    async function fillPages(list, mode, add, offset = 0) {
        const wrap = list.tagName === 'UL' ? 'li' : 'p'; // ใช้ทั้งในรายการและในตาราง
        const wait = h(`${wrap}.insights-muted`, null, 'กำลังโหลดชื่อ…');
        list.append(wait);
        try {
            const answer = await names(mode, offset), next = answer.offset + answer.people.length;
            wait.remove();
            add(answer.people);
            if (next < answer.total) {
                const more = h('button.insights-button', { type: 'button' }, `ดูอีก ${number(answer.total - next)} คน`);
                const row = h(`${wrap}.plays-more-row`, null, more);
                more.addEventListener('click', () => { row.remove(); fillPages(list, mode, add, next); });
                list.append(row);
            }
        } catch (error) {
            wait.replaceChildren(`${plain(error)} `, h('button.plays-link', { type: 'button', data: { again: '1' } }, 'ลองอีกครั้ง'));
            wait.querySelector('button').addEventListener('click', () => { wait.remove(); fillPages(list, mode, add, offset); });
        }
    }
    function renderPeople() {
        const host = part('people'), total = data.totals.people, none = Boolean(state.player) || !data.people.length;
        part('peopleSection').hidden = none;
        if (none) return host.replaceChildren(); // ไม่ทิ้งแถบ "กำลังโหลด" ไว้ในส่วนที่ซ่อน
        const row = (person) => h('li', null, personButton(person, [
            person.games ? h('span.plays-person-games', { 'aria-hidden': 'true' }, person.games.slice(0, 4).map((mode) => gameInfo(mode).icon).join(' ')) : null,
            h('small', null, `${number(person.rounds)} รอบ`)]));
        const add = (people) => host.append(...people.map(row));
        host.replaceChildren();
        document.getElementById('playsPeopleTitle').textContent = allPeople ? `คนที่เล่นทั้งหมด ${number(total)} คน` : 'คนที่เล่นเยอะ';
        host.classList.toggle('is-all', allPeople);
        if (allPeople && total > data.people.length) return void fillPages(host, state.mode === 'all' ? '' : state.mode, add);
        const shown = allPeople ? data.people : data.people.slice(0, 8);
        add(shown);
        if (total > shown.length) host.append(h('li', null, h('button.insights-button.plays-more', { type: 'button', data: { more: 'people' } }, `ดูทั้งหมด ${number(total)} คน`)));
    }
    function renderHours() {
        // ดูวันเดียว กราฟใหญ่เป็นรายชั่วโมงอยู่แล้ว
        const section = part('hoursSection'), busy = data.hours.some((item) => item.people);
        section.hidden = data.unit === 'hour' || !busy || Boolean(state.player);
        if (section.hidden) return part('hours').replaceChildren();
        const best = data.hours.reduce((top, item) => (item.people > top.people ? item : top));
        part('peak').textContent = `เยอะสุด ${hourTitle(best.hour)}`;
        drawChart(part('hours'), data.hours.map((item) => ({ key: String(item.hour), label: String(item.hour).padStart(2, '0'), title: hourTitle(item.hour), people: item.people })),
            { metric: 'people', unit: 'hour', label: 'คนเข้ามาเล่นช่วงกี่โมง', compact: true });
    }

    // ---------- ปุ่มเกมในแท็บบันทึกกิจกรรม: เกมไหนมากี่คน ----------
    function renderChips() {
        const total = data.totals, counts = data.modes;
        all('[data-plays-gamechips]').forEach((box) => {
            box.setAttribute('aria-busy', 'false');
            box.replaceChildren(...(counts.length ? [
                h('button.plays-game-chip', { type: 'button', data: { only: 'all' }, 'aria-pressed': String(state.mode === 'all') }, h('b', null, 'ทุกเกม')),
                ...counts.map((item) => h('button.plays-game-chip', { type: 'button', data: { only: item.mode }, 'aria-pressed': String(state.mode === item.mode) },
                    `${item.icon} ${item.name}`, h('b', null, state.player ? `${number(item.rounds)} รอบ` : `${number(item.people)} คน`))),
            ] : []));
        });
        all('[data-plays-sum]').forEach((line) => {
            line.replaceChildren(...(played() ? [
                state.player ? null : h('span', null, h('strong', null, number(total.people)), ' คนเล่น'),
                h('span', null, h('strong', null, number(total.rounds)), ' รอบ'),
                h('span', null, h('strong', null, number(total.games)), ' เกม'),
            ].filter(Boolean) : []));
        });
    }

    // ---------- ทีละรอบ: เริ่มกับจบอยู่แถวเดียวกัน ----------
    const roundsHost = document.querySelector('[data-plays-rounds]');
    const roundsShown = () => Boolean(roundsHost && roundsHost.offsetParent);
    let roundsStale = true, roundsRequest = null, roundsNext = null, roundsPeople = {}, roundsPages = 0;
    let leftAt = null; // ไปดูบันทึกของห้องจากตรงไหนของรายการ กลับมาแล้วต้องอยู่ที่เดิม
    // ไม่มีบันทึกตอนจบเกือบทั้งหมดคือคนออกไปก่อน สำหรับคนอ่านคือเรื่องเดียวกับเลิกกลางเกม
    const STATES = { playing: 'กำลังเล่น', stopped: 'เล่นไม่จบ', open: 'เล่นไม่จบ' };
    async function loadRounds({ reset = false, fresh = false, quiet = false } = {}) {
        if (!roundsHost) return;
        roundsRequest?.abort();
        const mine = roundsRequest = new AbortController();
        roundsStale = false;
        const list = roundsHost.querySelector('.plays-rounds');
        if (!quiet) roundsHost.setAttribute('aria-busy', 'true');
        if (reset && !list && !failed) roundsHost.replaceChildren(...[0, 1, 2, 3, 4].map(() => h('div.plays-skeleton.is-row')));
        try {
            const answer = await get('/rounds', query({ before: reset ? '' : roundsNext, fresh: fresh && '1' }), mine.signal);
            if (mine !== roundsRequest) return;
            roundsNext = answer.next;
            if (reset) { roundsPeople = {}; roundsPages = 0; }
            roundsPages++;
            Object.assign(roundsPeople, answer.people);
            answer.rounds.forEach((round) => { if (!known.has(round.mode)) known.set(round.mode, round); });
            if (reset || !list) {
                if (!answer.rounds.length && !answer.next) roundsHost.replaceChildren(nothing());
                else roundsHost.replaceChildren(h('div.plays-rounds'));
            }
            roundsHost.classList.toggle('is-one-day', state.range !== 'all' && state.from === state.to);
            appendRounds(answer.rounds);
            roundsHost.setAttribute('aria-busy', 'false');
        } catch (error) {
            if (mine !== roundsRequest || error.name === 'AbortError') return;
            roundsStale = true;
            if (quiet || error.starting || failed) return; // load() ลองใหม่หรือบอกปัญหาไว้ด้านบนให้แล้ว
            roundsHost.setAttribute('aria-busy', 'false');
            const again = h('button.insights-button', { type: 'button' }, 'ลองอีกครั้ง');
            again.addEventListener('click', () => loadRounds({ reset }));
            if (reset) roundsHost.replaceChildren(emptyNote(plain(error), again));
            else roundsHost.querySelector('.plays-more')?.replaceWith(emptyNote(plain(error), again));
        }
    }
    function appendRounds(rounds) {
        const host = roundsHost.querySelector('.plays-rounds');
        if (!host) return;
        roundsHost.querySelectorAll('.plays-more, .plays-empty').forEach((item) => item.remove());
        const now = today();
        for (const round of rounds) {
            let group = host.lastElementChild;
            if (!group || group.dataset.day !== round.day) {
                const title = `${round.day === now ? 'วันนี้ · ' : round.day === shift(now, -1) ? 'เมื่อวาน · ' : ''}${scopeDay(round.day)}`;
                group = h('section.plays-day', { data: { day: round.day } }, h('h3', null, title), h('ul'));
                host.append(group);
            }
            group.lastElementChild.append(roundRow(round));
        }
        if (roundsNext) roundsHost.append(h('button.insights-button.plays-more', { type: 'button', data: { more: 'rounds' } }, 'ดูวันก่อนหน้า'));
    }
    let serial = 0;
    function roundRow(round) {
        const people = round.players.map((id) => roundsPeople[id]).filter(Boolean);
        const from = round.startAt || round.endAt, playing = round.state === 'playing', ended = !playing && round.startAt && round.endAt;
        const until = playing ? 'ตอนนี้' : ended ? clock(round.endAt) : '';
        const alone = round.mode.startsWith('solo_'), id = `playsRound-${++serial}`;
        const who = people.length ? [faces(people, 4, 28), h('span.plays-head', null, alone ? null : h('b', null, headCount(people.length, round.bots)), h('span', null, people.map(nameOf).join(', ')))]
            : h('span.plays-names', null, h('span', null, round.names || 'ไม่ได้บันทึกชื่อ'));
        const row = h('li.plays-round', { data: { state: round.state } },
            h('button.plays-round-head', { type: 'button', 'aria-expanded': 'false', 'aria-controls': id, data: { round: '1' } },
                h('span.plays-round-time', null, h('b', null, clock(from), until && h('span', null, `–${until}`)), h('small', null, until && lasting(from, playing ? new Date().toISOString() : round.endAt))),
                h('span.plays-icon', { 'aria-hidden': 'true' }, round.icon),
                h('span.plays-round-game', null, h('b', null, round.name), h('small', null, [round.room, round.rounds > 1 ? `${number(round.rounds)} รอบ` : '', round.test ? 'ทดสอบ' : ''].filter(Boolean).join(' · '))),
                h('span.plays-round-who', null, who),
                h('span.plays-round-end', null, !STATES[round.state] || (alone && round.state !== 'playing') ? null : h('span.plays-state', { data: { state: round.state } }, STATES[round.state]), alone ? null : h('span.plays-round-result', null, round.result)),
                icon('open')),
            h('div.plays-round-body', { id, hidden: true }));
        row.round = round; // รายละเอียดสร้างตอนกดเปิด
        return row;
    }
    function fillRound(round, panel) {
        const short = panel.previousElementSibling.querySelector('.plays-round-result');
        const people = round.players.map((id) => roundsPeople[id]).filter(Boolean);
        const facts = [
            ['เวลา', [round.startAt ? `เริ่ม ${clock(round.startAt, true)}` : round.carried ? 'เล่นต่อจากเมื่อคืน' : 'ไม่มีบันทึกตอนเริ่ม',
                round.state === 'playing' ? 'กำลังเล่นอยู่' : round.endAt ? `${round.state === 'stopped' ? 'เลิก' : 'จบ'} ${clock(round.endAt, true)}` : round.state === 'open' && !round.mode.startsWith('solo_') ? 'ไม่มีบันทึกตอนจบ' : ''].filter(Boolean).join(' · ')],
            ['ผล', short && short.scrollHeight > short.clientHeight + 1 ? round.result : ''],
            ['ชื่อที่บันทึกไว้', people.length ? '' : round.names],
            ['บอท', !people.length && round.bots ? `${number(round.bots)} ตัว` : ''],
            ['หมายเหตุ', round.test ? 'เกมทดสอบ (ใช้คำสั่งแอดมิน)' : ''],
        ].filter(([, value]) => value);
        const recent = round.roomId && Date.now() - Date.parse(round.startAt || round.endAt) < 7 * 864e5 && document.getElementById('lgRaw');
        panel.replaceChildren(
            people.length ? h('div.plays-name-grid', null, people.map((person) => personButton(person))) : '',
            h('dl.plays-facts', null, facts.map(([name, value]) => h('div', null, h('dt', null, name), h('dd', null, value)))),
            recent ? h('button.plays-link', { type: 'button', data: { room: round.roomId, roomName: round.room || '' } }, 'ดูบันทึกทุกอย่างของห้องนี้', icon('open')) : '');
    }

    // ---------- ตอนนี้ ----------
    const ROOMS_SHOWN = 3; // ห้องเพิ่มขึ้นเองได้ตลอด ไม่ให้ดันปุ่มเลือกวันหนีมือ
    let liveTimer = null, liveSeen = '', liveMisses = 0, lastLive = null, allRooms = false;
    async function loadLive() {
        clearTimeout(liveTimer);
        const seen = !document.hidden && all('[data-plays-now]').some((box) => box.offsetParent);
        if (seen) {
            try {
                const live = await get('/live', '');
                liveMisses = 0;
                showLive(lastLive = live);
                const rooms = JSON.stringify(live.rooms.map((room) => [room.roomId, room.mode, room.status]));
                keepFresh(Boolean(liveSeen) && rooms !== liveSeen);
                liveSeen = rooms;
            } catch (error) {
                // พลาดครั้งเดียวปล่อยผ่าน · พลาดซ้ำต้องบอก ไม่ค้างชื่อคนที่อาจเลิกเล่นไปแล้ว
                if (++liveMisses >= 2) liveLost(plain(error));
            }
        }
        liveTimer = setTimeout(loadLive, 15000);
    }
    /** ดึงยอดใหม่เงียบๆ เมื่อมีรอบเริ่ม/จบ หรือยอดเก่าเกิน 1 นาที — ไม่กวนถ้ากำลังอ่านอะไรอยู่บนจอ */
    function keepFresh(changed) {
        if (loading) return;
        if (failed) return void load({ again: true }); // ต่อเซิร์ฟเวอร์ได้แล้ว ไม่ต้องรอให้กดลองใหม่
        if (!data) return;
        const age = Date.now() - loadedAt, due = age > 60000 || (age > 5000 && changed);
        // "วันนี้/เมื่อวาน/7 วัน" ที่เปิดค้างข้ามเที่ยงคืนต้องขยับไปวันใหม่
        const moved = state.range !== 'custom' && presetDays(state.range).join() !== [state.from, state.to].join();
        if (moved || (due && state.to === today())) if (!reading()) load({ quiet: true });
    }
    // ของที่เปิดค้างไว้ในอีกแท็บไม่นับ ไม่งั้นยอดหยุดอัปเดตโดยไม่มีใครรู้
    function reading() {
        const visible = (selector) => all(selector).some((element) => element.getClientRects().length);
        return (roundsShown() && roundsPages > 1)
            || visible('.plays-tip:not([hidden]), .plays-round-body:not([hidden]), .plays-people.is-all, .plays-game-head[data-chosen] + .plays-game-body:not([hidden]), .insights :focus-visible:not(input, select)');
    }
    function liveLost(reason) {
        all('[data-plays-now]').forEach((box) => {
            box.classList.remove('is-live');
            box.replaceChildren(h('p.plays-now-line', null, h('span.plays-now-dot.is-lost', { 'aria-hidden': 'true' }),
                h('span', null, 'ตอนนี้ดูไม่ได้ว่าใครเล่นอยู่'), h('span.insights-muted', null, `${reason} · กำลังลองใหม่`)));
        });
    }
    function showLive(live) {
        const playing = live.rooms.filter((room) => room.status === 'playing'), idle = live.rooms.filter((room) => room.status !== 'playing');
        const rooms = [...playing, ...idle], shown = allRooms ? rooms : rooms.slice(0, ROOMS_SHOWN);
        const card = (room) => h('li.plays-now-room', { data: { status: room.status === 'playing' ? 'playing' : 'waiting' } },
            h('span.plays-icon', { 'aria-hidden': 'true' }, room.icon),
            h('span.plays-now-text', null,
                h('span.plays-now-game', null, h('b', null, room.name), h('small', null, [headCount(room.people.length, room.bots), room.room, { playing: '', finished: 'เพิ่งจบรอบ' }[room.status] ?? 'ยังไม่เริ่ม'].filter(Boolean).join(' · '))),
                h('span.plays-who', null, faces(room.people, 3, 24), nameLine(room.people, room.people.length, 24))));
        all('[data-plays-now]').forEach((box) => {
            box.classList.toggle('is-live', playing.length > 0);
            box.replaceChildren(h('p.plays-now-line', null, h('span.plays-now-dot', { 'aria-hidden': 'true' }),
                h('span', null, 'ตอนนี้ ', playing.length ? [h('strong', null, `${number(live.playing)} คน`), ' กำลังเล่น'] : 'ยังไม่มีใครเล่น'),
                h('span.insights-muted', null, `เปิดเว็บอยู่ ${number(live.online)} คน`)),
            rooms.length ? h('ul.plays-now-rooms', null, shown.map(card)) : '',
            rooms.length > ROOMS_SHOWN ? h('button.plays-link', { type: 'button', data: { more: 'rooms' } }, allRooms ? 'ย่อ' : `ดูอีก ${number(rooms.length - ROOMS_SHOWN)} ห้อง`) : '');
        });
    }

    // ---------- การกด ----------
    const jumpTo = (top) => window.scrollTo({ top, behavior: 'instant' }); // เปลี่ยนหน้าในแท็บ ไม่ใช่เลื่อนอ่าน
    const goTo = (element) => element?.scrollIntoView({ block: 'start', behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
    function openRounds() {
        const tab = document.querySelector('.tab-btn[data-tab="logs"]');
        if (!tab || roundsShown()) return goTo(roundsHost?.closest('section') || roundsHost);
        tab.click();
        document.querySelector('[data-lg-view="plays"]')?.click();
        jumpTo(0);
    }
    document.addEventListener('click', (event) => {
        const on = (selector) => event.target.closest(selector);
        let hit;
        if ((hit = on('[data-plays-filters] [data-range]'))) return change(() => setRange(hit.dataset.range));
        if ((hit = on('[data-step]'))) {
            // ชนขอบแล้วยังได้จำนวนวันเท่าเดิม (ไม่หดจาก 7 วันเหลือ 3 วัน)
            const days = span(state.from, state.to), now = today();
            let from = shift(state.from, days * Number(hit.dataset.step));
            if (shift(from, days - 1) > now) from = shift(now, 1 - days);
            if (from < firstDay) from = firstDay;
            const end = shift(from, days - 1), to = end > now ? now : end;
            return change(() => setRange(presetOf(from, to), from, to));
        }
        if (on('[data-plays-person]')) return change(() => { state.player = ''; });
        if (on('[data-plays-retry]')) return load({ fresh: true });
        if (on('[data-plays-refresh]')) { loadLive(); document.dispatchEvent(new CustomEvent('plays:filter')); return load({ fresh: true }); }
        if (on('[data-plays-back]')) { const back = state.back; return change(() => setRange(back.range, back.from, back.to)); }
        if (on('[data-plays-table]')) { state.table = !state.table; return renderChart(); }
        if ((hit = on('[data-metric]'))) { state.metric = hit.dataset.metric; return renderChart(); }
        if ((hit = on('[data-point]'))) return pickPoint({ key: hit.dataset.point });
        if ((hit = on('[data-quick]'))) return change(() => {
            if (hit.dataset.quick === 'clear') { state.mode = 'all'; state.player = ''; } else setRange(hit.dataset.quick);
        });
        if ((hit = on('.insights [data-player]'))) {
            const player = hit.dataset.player;
            change(() => { state.player = player; });
            return window.scrollTo({ top: 0 });
        }
        if ((hit = on('[data-only]'))) return change(() => { state.mode = hit.dataset.only; });
        if ((hit = on('[data-rounds]'))) { if (state.mode !== hit.dataset.rounds) { const mode = hit.dataset.rounds; change(() => { state.mode = mode; }); } return openRounds(); }
        if ((hit = on('[data-go]'))) {
            if (hit.dataset.go === 'rounds') return openRounds();
            if (hit.dataset.go === 'people') { allPeople = true; renderPeople(); return goTo(part('peopleSection')); }
            return goTo(part('games').closest('section'));
        }
        if ((hit = on('[data-more]'))) {
            if (hit.dataset.more === 'games') { moreGames = true; renderGames(); }
            if (hit.dataset.more === 'people') { allPeople = true; renderPeople(); }
            if (hit.dataset.more === 'rounds') { hit.disabled = true; hit.textContent = 'กำลังโหลด…'; loadRounds(); }
            if (hit.dataset.more === 'rooms') { allRooms = !allRooms; showLive(lastLive); }
            return;
        }
        if ((hit = on('.plays-game-head'))) {
            const mode = hit.dataset.game;
            if (state.player) return change(() => { state.mode = state.mode === mode ? 'all' : mode; });
            const panel = hit.nextElementSibling, open = panel.hidden;
            openGames[open ? 'add' : 'delete'](mode);
            hit.toggleAttribute('data-chosen', open);
            hit.setAttribute('aria-expanded', String(open));
            panel.hidden = !open;
            if (open && !panel.childElementCount) fillNames(panel, data.games.find((game) => game.mode === mode));
            return;
        }
        if ((hit = on('.plays-round-head'))) {
            const panel = hit.nextElementSibling, open = panel.hidden;
            hit.setAttribute('aria-expanded', String(open));
            panel.hidden = !open;
            if (open && !panel.childElementCount) fillRound(hit.parentElement.round, panel);
            return;
        }
        if ((hit = on('.plays-round-body [data-room]'))) {
            leftAt = window.scrollY;
            document.dispatchEvent(new CustomEvent('plays:room', { detail: { roomId: hit.dataset.room, roomName: hit.dataset.roomName } }));
            jumpTo(0);
        }
    });
    let typing = null;
    for (const bar of filterBars) {
        bar.addEventListener('submit', (event) => event.preventDefault());
        bar.querySelector('[data-plays-mode]')?.addEventListener('change', (event) => { const mode = event.target.value; change(() => { state.mode = mode; }); });
        const from = bar.querySelector('[data-date="from"]'), to = bar.querySelector('[data-date="to"]'), problem = bar.querySelector('[data-plays-date-error]');
        const apply = (input, done) => {
            clearTimeout(typing);
            // พิมพ์ปี พ.ศ. ก็ได้
            const asked = input.value.replace(/^2[45]\d{2}/, (year) => year - 543), now = today();
            if (!isDay(asked)) return done ? showFilters() : undefined; // ยังพิมพ์ไม่ครบ
            // วันที่ไม่มีบันทึก → ใช้วันใกล้สุดที่เลือกได้ แล้วบอกไว้จนกว่าจะเลือกใหม่
            const day = asked < firstDay ? firstDay : asked > now ? now : asked, bad = day !== asked;
            const crossed = (input === from ? day : from.value) > (input === to ? day : to.value);
            // พิมพ์ "1" ค้างไว้ก่อนพิมพ์ "5" ยังไม่ใช่วันที่ 1 — จะเตือนหรือขยับอีกช่องต้องรอให้พิมพ์จบแน่ๆ ก่อน
            if ((bad || crossed) && input === editing && !done) { typing = setTimeout(apply, 2000, input, true); return; }
            if (day !== input.value) input.value = day;
            if (crossed) (input === from ? to : from).value = day; // อีกช่องขยับตาม ช่วงจึงไม่มีทางกลับหัว
            const days = [from.value, to.value];
            if (days.join() !== [state.from, state.to].join()) change(() => setRange(presetOf(...days), ...days));
            problem.hidden = !bad;
            if (bad) problem.textContent = `เลือกได้ตั้งแต่ ${mediumDay(firstDay)} ถึงวันนี้`;
        };
        bar.addEventListener('keydown', (event) => {
            if (!event.target.matches('[data-date]')) return;
            editing = event.target;
            if (event.key === 'Enter') apply(event.target, true);
        });
        bar.addEventListener('change', (event) => {
            const input = event.target.closest('[data-date]');
            if (!input) return;
            clearTimeout(typing);
            // พิมพ์ทีละตัวก็ยิง change — รอให้พิมพ์จบก่อน · เลือกจากปฏิทินไม่ต้องรอ
            typing = setTimeout(apply, input === editing ? 700 : 0, input);
        });
        bar.addEventListener('focusout', (event) => {
            const input = event.target.closest('[data-date]');
            editing = null;
            if (input) apply(input, true);
        });
    }
    document.addEventListener('visibilitychange', () => { if (!document.hidden) loadLive(); });

    window.AdminPlays = {
        query,
        /** หน้าแอดมินเรียกตอนเปลี่ยนแท็บ */
        shown() {
            if (roundsShown()) {
                if (roundsStale && !failed) loadRounds({ reset: true });
                else if (leftAt !== null) jumpTo(leftAt);
                leftAt = null;
            }
            loadLive();
        },
    };
    readAddress();
    showFilters();
    load();
    loadLive();
})();

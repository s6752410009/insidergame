/**
 * ปุ่มแชทบนคอม: ทุกเกม ทุกขนาดหน้าต่าง — ต้องเห็นครบ ไม่ตกขอบล่าง ไม่ทับปุ่มหรือข้อความ และเปิดแชทได้
 * ข้อความที่เซิร์ฟเวอร์ไม่รับ (ส่งถี่ไป หรือช่วงนี้เกมห้ามพิมพ์) ต้องบอกเหตุผลและไม่หายไปจากช่องพิมพ์
 * ถูกเตะกลางเกมต้องบอกเหตุผล และเมื่อเจ้าตัวออกจากห้องจากอีกแท็บ หน้าเกมที่เปิดค้างต้องพากลับหน้ารวมห้องเอง
 * รัน: node scripts/browser-chat-desktop.js   (CHAT_MODES=wavelength,coup · CHAT_PART=1/2 = ครึ่งแรก · CHAT_REPORT=1 = รายงานทั้งหมดไม่หยุด)
 */
require('./isolateTestData');
const assert = require('node:assert/strict');
const net = require('node:net');
const path = require('node:path');
const { spawn } = require('node:child_process');
const { randomUUID } = require('node:crypto');
const { chromium } = require('playwright');
const { io } = require('socket.io-client');
const { getAvailableGameModes } = require('../games/engineRegistry');
const artifacts = require('./testArtifacts')('chat-desktop');
const SIZES = [[700, 900], [861, 923], [1024, 768], [1280, 720], [1440, 900]];
const delay = ms => new Promise(r => setTimeout(r, ms));

async function boot() {
    const port = await new Promise(resolve => { const s = net.createServer(); s.listen(0, '127.0.0.1', () => { const { port } = s.address(); s.close(() => resolve(port)); }); });
    const server = spawn(process.execPath, ['app.js'], { cwd: path.join(__dirname, '..'), env: { ...process.env, PORT: String(port), MONGO_URL: '', ALLOW_LEGACY_SOCKET_IDENTITY: '1' }, stdio: ['ignore', 'pipe', 'pipe'] });
    let logs = '';
    await new Promise((resolve, reject) => {
        const timer = setTimeout(() => { server.kill('SIGKILL'); reject(new Error('Server startup: ' + logs.slice(-800))); }, 30000);
        server.stdout.on('data', d => { logs += d; if (logs.includes('Server started on port ' + port)) { clearTimeout(timer); resolve(); } });
        server.stderr.on('data', d => { logs += d; });
    });
    return { server, base: 'http://127.0.0.1:' + port };
}

/** ปุ่มแชทอยู่ไหน ทับอะไร (วัดทั้งตอนเลื่อนบนสุดและล่างสุด) */
function inspect() {
    const btn = [...document.querySelectorAll('#toggleChat, #wwChatFab, .chat-fab, .chat-toggle, [data-control-icon="chat"]')].find(e => e.offsetParent || getComputedStyle(e).position === 'fixed' && e.getClientRects().length);
    if (!btn) {
        const box = [...document.querySelectorAll('#dgFeed, #chatInput')].find(e => e.getClientRects().length);
        return { missing: !box, inline: Boolean(box) };
    }
    const q = btn.getBoundingClientRect(), out = { pos: getComputedStyle(btn).position, x: Math.round(q.left), y: Math.round(q.top), w: Math.round(q.width), h: Math.round(q.height), bad: [] };
    if (q.left < 0 || q.top < 0 || q.right > innerWidth + 1 || q.bottom > innerHeight + 1) out.bad.push('ตกขอบจอ');
    // มีพิกัดแต่โดนกรอบแม่ตัด = มองไม่เห็นและกดไม่ได้
    const front = document.elementFromPoint(q.left + q.width / 2, q.top + q.height / 2);
    if (!out.bad.length && (!front || !btn.contains(front) && !front.closest('[class*="backdrop"], [class*="overlay"], [class*="reveal"], [class*="modal"], [class*="sheet"], [class*="splash"], .role-announce-banner, .phase-transition-banner, .swal2-container, dialog'))) out.bad.push('มองไม่เห็น โดน ' + (front ? front.tagName + '.' + front.className : 'ว่าง'));
    if (out.pos === 'fixed') {
        const old = btn.style.visibility; btn.style.visibility = 'hidden';
        const seen = new Set();
        for (let i = 0; i <= 4; i++) for (let j = 0; j <= 4; j++) {
            const px = q.left + 2 + (q.width - 4) * i / 4, py = q.top + 2 + (q.height - 4) * j / 4;
            const hit = document.elementsFromPoint(px, py).find(e => e !== btn && !btn.contains(e)); if (!hit) continue;
            const act = hit.closest('button, a[href], input, select, textarea, [role="button"]');
            if (act && act.getClientRects().length) seen.add('ปุ่ม ' + (act.id || act.textContent.trim().slice(0, 24)));
            const range = document.createRange();
            [...hit.childNodes].filter(n => n.nodeType === 3 && n.data.trim()).forEach(n => { range.selectNodeContents(n); if ([...range.getClientRects()].some(r => px >= r.left && px <= r.right && py >= r.top && py <= r.bottom)) seen.add('ข้อความ ' + n.data.trim().slice(0, 24)); });
        }
        btn.style.visibility = old; seen.forEach(x => out.bad.push('ทับ' + x));
    }
    return out;
}

/** พิมพ์รัวเกินโควตาด้วยช่องพิมพ์จริงของหน้านั้น แล้วดูว่าประโยคสุดท้ายกลับมาพร้อมเหตุผลไหม */
async function refusedText() {
    const input = [...document.querySelectorAll('#chatInput, #slChatInput, .ww-chat-overlay textarea, .ww-chat-overlay input')].find(e => e.getClientRects().length);
    const said = () => document.querySelector('.chat-refusal:not([hidden]), #slChatError')?.textContent.trim();
    for (let line = 1; line <= 21; line++) {
        input.value = 'ประโยคที่ ' + line;
        input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', keyCode: 13, bubbles: true, cancelable: true }));
    }
    for (let wait = 0; wait < 40 && !(input.value && said()); wait++) await new Promise(done => setTimeout(done, 50));
    if (!said()) return 'ไม่บอกว่าทำไมส่งไม่ได้';
    return input.value === 'ประโยคที่ 21' ? '' : `ข้อความที่ไม่ผ่านหายไป (ในช่องมี "${input.value}")`;
}

(async () => {
    const { server, base } = await boot(), sockets = [], problems = [], rows = [];
    let browser;
    try {
        browser = await chromium.launch(require('./browserOptions')());
        const want = process.env.CHAT_MODES && process.env.CHAT_MODES.split(','), part = (process.env.CHAT_PART || '1/1').split('/').map(Number), queue = getAvailableGameModes().filter((m, i) => (!want || want.includes(m.id)) && i % part[1] === part[0] - 1);
        const one = async mode => {
            const join = async player => {
                const socket = io(base, { transports: ['websocket'], forceNew: true }); sockets.push(socket);
                await new Promise((ok, no) => { socket.once('connect', ok); socket.once('connect_error', no); });
                socket.emit('initPlayer', player); await delay(150);
                return socket;
            };
            const id = randomUUID(), friend = randomUUID(), s = await join(id), other = await join(friend);
            const ask = (event, data) => s.timeout(15000).emitWithAck(event, data);
            const from = mode.id === 'undercover' ? 'insider' : 'undercover', made = await ask('createRoom', { playerId: id, name: 'แชท ' + mode.id, gameMode: from, maxPlayers: 8 }), roomId = made.roomId || made.room.roomId;
            s.emit('setRoom', { roomId, playerId: id }); await delay(150);
            assert((await other.timeout(15000).emitWithAck('joinRoom', { roomId, playerId: friend })).success); other.emit('setRoom', { roomId, playerId: friend });
            await ask(from + '_addBots', { roomId, count: 4 }); const changed = await ask('changeRoomGame', { gameMode: mode.id }); assert(changed.success, mode.id + ' ' + changed.error);
            const context = await browser.newContext({ viewport: { width: 1280, height: 720 } }); await context.route('**/sound/**', r => r.abort());
            const page = await context.newPage(); await page.goto(`${base}/?playerId=${id}`, { waitUntil: 'domcontentloaded' });
            if (mode.id === 'codenames') await ask('codenames_shuffleTeams', { roomId });
            const started = await ask('startGameFromLobby', { roomId }); assert(started.success, mode.id + ' ' + started.error);
            await delay(3600); await page.goto(base + '/room/' + roomId, { waitUntil: 'domcontentloaded' }); await delay(1700);
            for (const [w, h] of SIZES) {
                await page.setViewportSize({ width: w, height: h }); await delay(350);
                // หน้าต่างแนะนำ/เปิดไพ่ที่เด้งตอนเริ่ม ไม่ใช่เรื่องที่วัด
                await page.evaluate(() => { if (window.Swal) window.Swal.close(); scrollTo(0, 0); }); await delay(250);
                const top = await page.evaluate(inspect); await page.evaluate(() => scrollTo(0, document.documentElement.scrollHeight)); await delay(120);
                const end = await page.evaluate(inspect); await delay(process.env.CHAT_SETTLE ? 1500 : 0); await page.screenshot({ path: path.join(artifacts, `${mode.id}-${w}.png`) });
                const at = x => (x.inline ? 'แชทอยู่บนหน้า' : x.missing ? 'ไม่มีปุ่ม' : `${x.pos} ${x.x},${x.y} ${x.w}x${x.h}`);
                const bad = new Set([].concat(top.missing ? ['ไม่มีปุ่มแชท'] : [], top.bad || [], (end.bad || []).map(x => 'เลื่อนลง: ' + x)));
                rows.push(`${mode.id} ${w}x${h}: ${at(top)}${bad.size ? '  ✗ ' + [...bad].join(' · ') : ''}`); if (bad.size) problems.push(rows[rows.length - 1]);
                if (w === 1280 && !top.inline && !top.missing) {
                    await page.evaluate(() => { scrollTo(0, 0); [...document.querySelectorAll('#toggleChat, #wwChatFab, .chat-fab, .chat-toggle, [data-control-icon="chat"]')].find(e => e.getClientRects().length).click(); }); await delay(300);
                    const open = await page.evaluate(() => { const i = [...document.querySelectorAll('#chatInput, #slChatInput, .ww-chat-overlay input, .ww-chat-overlay textarea, .chat-box input, .chat-box textarea')].find(e => e.getClientRects().length); if (!i) return 'ไม่เห็นช่องพิมพ์'; const r = i.getBoundingClientRect(); return r.bottom <= innerHeight + 1 && r.right <= innerWidth + 1 && r.top >= 0 ? '' : 'ช่องพิมพ์ตกจอ'; });
                    if (open) { problems.push(`${mode.id} ${w}: เปิดแชทแล้ว${open}`); rows.push(problems[problems.length - 1]); }
                    const kept = open ? '' : await page.evaluate(refusedText); await delay(process.env.CHAT_SETTLE ? 600 : 0); if (process.env.CHAT_SETTLE) await page.screenshot({ path: path.join(artifacts, `${mode.id}-refused.png`) });
                    if (kept) { problems.push(`${mode.id} ${w}: ${kept}`); rows.push(problems[problems.length - 1]); }
                    await page.evaluate(() => { const x = [...document.querySelectorAll('#closeChat, [data-sl-close="slChatDialog"], #chatOverlayClose')].find(e => e.getClientRects().length); if (x) x.click(); }); await page.keyboard.press('Escape');
                }
            }
            // คนแตะหน้านี้แล้ว เบราว์เซอร์จึงถามก่อนออกได้ — แต่คราวนี้เซิร์ฟเวอร์พาออก ต้องไม่ถาม
            const touched = async tab => { await tab.mouse.click(5, 5); tab.on('dialog', dialog => { problems.push(mode.id + ': ถามซ้อนตอนพาออก'); dialog.accept(); }); };
            const kicked = await browser.newContext({ viewport: { width: 1280, height: 720 } }), away = await kicked.newPage();
            await away.goto(`${base}/?playerId=${friend}`, { waitUntil: 'domcontentloaded' });
            await away.goto(base + '/room/' + roomId, { waitUntil: 'domcontentloaded' }); await delay(1700); await touched(away);
            assert((await ask('kickPlayer', { targetPlayerId: friend })).success);
            await away.waitForFunction(() => document.querySelector('.swal2-popup')?.textContent.includes('หัวห้องเตะคุณ'), null, { timeout: 6000 })
                .then(async () => {
                    const button = await away.textContent('.swal2-confirm'); if (!/^[ก-๙]/.test(button)) problems.push(`${mode.id}: ปุ่มในกล่องที่บอกว่าถูกเตะเขียนว่า "${button}"`);
                    await away.click('.swal2-confirm'); await away.waitForURL(url => url.pathname === '/rooms', { timeout: 6000 });
                })
                .catch(() => { problems.push(`${mode.id}: ถูกเตะแล้วหน้าเกมไม่บอกเหตุผล (อยู่ที่ ${new URL(away.url()).pathname.split('/')[1]})`); });
            await kicked.close();
            await touched(page);
            await ask('leaveRoom', { playerId: id });
            await page.waitForURL(url => url.pathname === '/rooms', { timeout: 6000 }).then(() => page.waitForSelector('.swal2-popup', { timeout: 6000 }))
                .catch(() => { problems.push(`${mode.id}: ออกจากห้องจากอีกแท็บแล้ว หน้านี้ค้างอยู่ที่ ${new URL(page.url()).pathname.split('/')[1]}`); });
            await context.close();
        };
        const worker = async () => { for (let m; (m = queue.shift());) await one(m).catch(e => { problems.push(m.id + ': ' + e.message.split('\n')[0]); }); };
        await Promise.all([worker(), worker(), worker()]);
        if (process.env.CHAT_REPORT) console.log(rows.sort().join('\n'));
        assert.deepEqual(problems, [], '\n' + problems.join('\n'));
        console.log(`PASS chat button on desktop: ${rows.length} screens · ${artifacts}`);
    } finally {
        sockets.forEach(s => s.close()); if (browser) await browser.close(); server.kill('SIGKILL');
    }
})().then(() => process.exit(0)).catch(e => { console.error('FAIL', e.message); process.exit(1); });

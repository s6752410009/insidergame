// ค่าที่เซิร์ฟเวอร์พิมพ์ลงหน้าเว็บ (ชื่อคน ชื่อห้อง ข้อความ) ต้องแสดงเป็นตัวหนังสือตรงตามที่พิมพ์เสมอ
// ตรวจจากไฟล์หน้าเว็บทั้งหมด ไม่ต้องเปิดเซิร์ฟเวอร์ — หน้าใหม่ที่เพิ่มทีหลังโดนตรวจด้วยอัตโนมัติ
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const root = path.resolve(process.env.PAGE_ROOT || path.join(__dirname, '..'));
function walk(dir, test, out = []) {
    for (const name of fs.readdirSync(dir)) {
        const file = path.join(dir, name);
        if (fs.statSync(file).isDirectory()) walk(file, test, out);
        else if (test.test(name) && !/\.min\./.test(name)) out.push(file);
    }
    return out;
}
const views = walk(path.join(root, 'views'), /\.ejs$/);
const clients = walk(path.join(root, 'public/js'), /\.js$/);
const read = file => fs.readFileSync(file, 'utf8');
const at = (file, source, index) => path.relative(root, file) + ':' + source.slice(0, index).split('\n').length;
let checks = 0;
function none(problems, message) {
    checks++;
    assert.deepStrictEqual(problems, [], message + '\n  ' + problems.join('\n  '));
}

// 1) ค่าที่พิมพ์ใน <script> ต้องผ่าน safeJson() ทุกตัว (ยกเว้นตัวเลือก 'true'/'false' ที่เขียนไว้ตายตัว)
{
    const problems = [];
    for (const file of views) {
        const source = read(file);
        for (const script of source.matchAll(/<script\b(?:<%[\s\S]*?%>|[^>])*>([\s\S]*?)<\/script>/gi)) {
            const start = script.index + script[0].length - '</script>'.length - script[1].length;
            for (const tag of script[1].matchAll(/<%([=-])([\s\S]*?)%>/g)) {
                const expression = tag[2].trim();
                if (/^include\(/.test(expression)) continue;
                if (tag[1] === '-' && /^safeJson\(/.test(expression)) continue;
                if (/\?\s*'(true|false|checked)'\s*:\s*'(true|false|)'$/.test(expression)) continue;
                problems.push(at(file, source, start + tag.index) + ' ' + expression.replace(/\s+/g, ' ').slice(0, 80));
            }
        }
    }
    none(problems, 'ค่าใน <script> ต้องพิมพ์ด้วย safeJson()');
}

// 2) โค้ดของปุ่ม (onclick="…") ห้ามมีค่าปน ใช้ data-* กับตัวรับคลิกแทน
{
    const problems = [];
    for (const file of [...views, ...clients]) {
        const source = read(file);
        for (const attr of source.matchAll(/\son[a-z]+=\\?(["'])/g)) {
            // อ่านจนเจอเครื่องหมายปิดของช่อง โดยข้าม ${…} ที่มีเครื่องหมายคำพูดข้างใน
            let i = attr.index + attr[0].length;
            const first = i;
            let depth = 0;
            for (; i < source.length && i < first + 1500; i++) {
                if (source.startsWith('${', i)) { depth++; i++; continue; }
                if (depth && source[i] === '}') { depth--; continue; }
                if (!depth && source[i] === attr[1]) break;
            }
            const code = source.slice(first, i);
            if (/<%|\$\{/.test(code) || (attr[1] === '"' && /'\s*\+|\+\s*'/.test(code.replace(/\\'/g, '')))) {
                problems.push(at(file, source, attr.index) + ' ' + code.replace(/\s+/g, ' ').slice(0, 90));
            }
        }
    }
    none(problems, 'ห้ามใส่ค่าลงในโค้ดของปุ่ม');
}

// 3) ตัวแปลงข้อความทุกตัวต้องแปลงครบทั้ง & < > " ' (ค่าถูกใส่ในเครื่องหมายคำพูดของแท็กด้วย)
{
    const problems = [];
    let found = 0;
    const names = 'escapeHtml|escapeText|escapeAttr|htmlEscape|escHtml|escAttr|esc|escape';
    for (const file of [...views, ...clients]) {
        const source = read(file);
        const starts = [
            ...source.matchAll(new RegExp('function (' + names + ')\\s*\\(', 'g')),
            ...source.matchAll(new RegExp('(?:const|let|var) (' + names + ')\\s*=\\s*(?=[a-z(]+\\s*(?:=>|\\)\\s*=>)|function)', 'g'))
        ];
        for (const start of starts) {
            const isArrow = !start[0].startsWith('function');
            const from = isArrow ? start.index + start[0].length : start.index;
            let run = null;
            // ตัดตัวฟังก์ชันออกมาทีละช่วงจนประกอบได้
            for (let end = from + 20; end < Math.min(source.length, from + 1200) && !run; end++) {
                // แบบลูกศรจบที่ ; ของคำสั่ง · แบบ function จบที่ปีกกาปิด
                if (isArrow ? source[end] !== ';' : source[end - 1] !== '}') continue;
                const text = source.slice(from, end);
                try {
                    const made = vm.runInNewContext('(' + text + ')', { String, document: undefined });
                    if (typeof made === 'function' && made('a') === 'a') run = made;
                } catch (_) { /* ยังตัดไม่ครบ หรือพึ่งหน้าเว็บ */ }
            }
            found++;
            const where = at(file, source, start.index) + ' ' + start[1];
            if (!run) { problems.push(where + ' (ต้องทำงานได้โดยไม่พึ่ง DOM)'); continue; }
            const result = run('&<>"\'');
            if (/[<>"']|&(?!(amp|lt|gt|quot|#0?39);)/.test(result)) problems.push(where + ' → ' + result);
            for (const [value, allowed] of [[0, ['0', '']], [null, ['', 'null']]]) {
                let shown;
                try { shown = run(value); } catch (error) { shown = 'พัง'; }
                if (!allowed.includes(shown)) problems.push(where + ' (' + value + ') → ' + shown);
            }
        }
    }
    none(problems, 'ตัวแปลงข้อความต้องแปลง & < > " \' ครบ');
    assert.ok(found >= 35, 'ต้องเจอตัวแปลงข้อความในหน้าเว็บ (เจอ ' + found + ')');
}

// 4) ป๊อปอัป: หัวข้อเป็นตัวหนังสือเสมอ และเนื้อหาที่มีชื่อต้องแปลงก่อน
{
    const layout = read(path.join(root, 'views/layouts/layout.ejs'));
    const swal = layout.indexOf('sweetalert2');
    const guard = layout.indexOf('/js/pageText.js');
    assert.ok(swal > 0 && guard > swal, 'หน้าเว็บต้องโหลด pageText.js ต่อจากตัวป๊อปอัป');
    const again = views.filter(file => !/layout\.ejs$/.test(file) && /<script[^>]+sweetalert2/.test(read(file))).map(file => path.relative(root, file));
    none(again, 'โหลดตัวป๊อปอัปที่ layout ที่เดียว (โหลดซ้ำจะทับตัวกันหัวข้อ)');

    const calls = [];
    class FakeSwal {
        static argsToParams(args) {
            if (typeof args[0] === 'object' && args[0]) return { ...args[0] };
            const params = {};
            ['title', 'html', 'icon'].forEach((key, index) => { if (args[index] !== undefined) params[key] = args[index]; });
            return params;
        }
        static fire(...args) { calls.push({ self: this, params: args[0] }); return 'ผลเดิม'; }
        static update(params) { calls.push({ self: this, params }); }
    }
    vm.runInNewContext(read(path.join(root, 'public/js/pageText.js')), { window: { Swal: FakeSwal }, Swal: FakeSwal });
    assert.strictEqual(FakeSwal.fire({ title: 'เตะ <b>A</b>', html: '<p>เดิม</p>' }), 'ผลเดิม', 'คืนค่าเดิมของป๊อปอัป');
    const buttons = { confirmButtonText: 'ตกลง', cancelButtonText: 'ยกเลิก' };
    assert.deepStrictEqual({ ...calls.pop().params }, { ...buttons, titleText: 'เตะ <b>A</b>', html: '<p>เดิม</p>' }, 'หัวข้อเป็นตัวหนังสือ เนื้อหาไม่เปลี่ยน ปุ่มเป็นภาษาไทย');
    FakeSwal.fire('<i>หัวข้อ</i>', 'เนื้อหา', 'success');
    assert.deepStrictEqual({ ...calls.pop().params }, { ...buttons, titleText: '<i>หัวข้อ</i>', html: 'เนื้อหา', icon: 'success' }, 'แบบเรียงช่องก็เป็นตัวหนังสือ');
    class Mixed extends FakeSwal {}
    Mixed.fire({ title: 'x' });
    assert.strictEqual(calls.pop().self, Mixed, 'แบบ mixin ยังใช้ค่าตั้งต้นของตัวเอง');
    FakeSwal.fire({ html: 'ไม่มีหัวข้อ', confirmButtonText: 'ไปเลย' });
    assert.deepStrictEqual({ ...calls.pop().params }, { ...buttons, html: 'ไม่มีหัวข้อ', confirmButtonText: 'ไปเลย' }, 'ปุ่มที่ตั้งชื่อไว้ใช้ชื่อนั้น');
    FakeSwal.update({ html: 'แก้เนื้อหา' });
    assert.deepStrictEqual({ ...calls.pop().params }, { html: 'แก้เนื้อหา' }, 'แก้กล่องที่เปิดอยู่ ไม่ไปเปลี่ยนชื่อปุ่ม');
    checks += 4;

    // หัวข้อเป็นตัวหนังสือแล้ว ห้ามแปลงซ้ำ (จะเห็น &amp; บนจอ)
    const twice = [];
    const raw = [];
    const people = /^(playerName|roomName|currentRoomName|seasonName|currentName|targetName|data\.reason|reason|n|names\b(?!\.length)[\s\S]*|playerNames\b(?![\s\S]*escapeHtml)[\s\S]*|room\.currentWord[\s\S]*|room\.gamePhase[\s\S]*|p\.role|p\.color|p\.name)$/;
    for (const file of [...views, ...clients]) {
        const source = read(file);
        if (!/Swal\.fire/.test(source)) continue;
        for (const title of source.matchAll(/\btitle:\s*(?:'[^']*'\s*\+\s*)?(?:escapeHtml|esc)\(/g)) twice.push(at(file, source, title.index));
        for (const html of source.matchAll(/\bhtml:\s*`/g)) {
            const start = html.index + html[0].length;
            let depth = 0;
            for (let i = start; i < source.length; i++) {
                if (source[i] === '\\') { i++; continue; }
                if (!depth && source[i] === '`') break;
                if (source.startsWith('${', i)) {
                    let level = 1;
                    let j = i + 2;
                    for (; level && j < source.length; j++) { if (source[j] === '{') level++; else if (source[j] === '}') level--; }
                    const expression = source.slice(i + 2, j - 1).trim();
                    if (people.test(expression) && !/^(escapeHtml|esc)\(/.test(expression) && !/escapeHtml|esc\(/.test(expression)) {
                        raw.push(at(file, source, i) + ' ' + expression.replace(/\s+/g, ' ').slice(0, 70));
                    }
                    i = j - 1;
                }
            }
        }
    }
    none(twice, 'หัวข้อป๊อปอัปเป็นตัวหนังสืออยู่แล้ว ไม่ต้องแปลงซ้ำ');
    none(raw, 'ชื่อและข้อความในเนื้อหาป๊อปอัปต้องผ่าน escapeHtml()');
}

// 5) สีของคนเล่นตั้งผ่านช่องสีเท่านั้น ไม่ต่อเข้าไปในข้อความของแท็ก
{
    const problems = [];
    for (const file of [path.join(root, 'public/js/chatPanel.js'), path.join(root, 'views/board.ejs')]) {
        const source = read(file);
        for (const style of source.matchAll(/style=\\?"[^"]*color:\s*'\s*\+/g)) problems.push(at(file, source, style.index));
    }
    none(problems, 'สีในแชทตั้งด้วย .css() ไม่ต่อเป็นข้อความ');
}

// 6) เนื้อหาต้องลงช่องที่โครงหน้ามี ไม่งั้นหน้านั้นขึ้นมาว่างๆ
{
    const slots = [...read(path.join(root, 'views/layouts/layout.ejs')).matchAll(/defineContent\('(\w+)'\)/g)].map(slot => slot[1]);
    const problems = [];
    for (const file of views) {
        const source = read(file);
        for (const part of source.matchAll(/<%-\s*contentFor\('(\w+)'\)/g)) if (!slots.includes(part[1])) problems.push(at(file, source, part.index) + ' ' + part[1]);
    }
    none(problems, 'contentFor() ต้องเป็นช่องที่ layout.ejs มี: ' + slots.join(', '));
}

// 7) หน้าในเลย์เอาต์ห้ามโหลดสคริปต์ที่เลย์เอาต์โหลดให้แล้วซ้ำ — โหลดซ้ำ = ตัวรับที่เลย์เอาต์ติดไว้ทุกการเชื่อมต่อหาย
{
    const shared = [...read(path.join(root, 'views/layouts/layout.ejs')).matchAll(/<script\b[^>]*\ssrc="([^"?]+)/g)].map(tag => tag[1]);
    const problems = [];
    for (const file of views) {
        const source = read(file);
        if (!/<%- contentFor\(/.test(source)) continue;
        for (const tag of source.matchAll(/<script\b[^>]*\ssrc="([^"?]+)/g)) if (shared.includes(tag[1])) problems.push(at(file, source, tag.index) + ' ' + tag[1]);
    }
    assert.ok(shared.length > 3, 'ต้องเจอสคริปต์ในเลย์เอาต์ (เจอ ' + shared.length + ')');
    none(problems, 'หน้านี้โหลดสคริปต์ซ้ำกับเลย์เอาต์');
}

console.log('smoke-page-values: OK (' + checks + ' กลุ่มตรวจ, ' + views.length + ' หน้า, ' + clients.length + ' ไฟล์สคริปต์)');

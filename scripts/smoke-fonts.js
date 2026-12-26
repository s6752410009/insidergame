/**
 * ฟอนต์ของเว็บเก็บไว้ที่ public/fonts — ไม่มีหน้าไหนไปขอจาก Google และชุดที่แต่ละหน้าสั่งมีไฟล์ครบ
 * รัน: node scripts/smoke-fonts.js
 */
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const ejs = require('ejs');

const root = path.join(__dirname, '..');
const read = file => fs.readFileSync(path.join(root, file), 'utf8');
const list = (dir, ext) => fs.readdirSync(path.join(root, dir), { recursive: true }).filter(f => ext.test(f)).map(f => path.join(dir, f));
const THAI = ['Bai Jamjuree', 'Chakra Petch', 'Kanit', 'Mitr'];
const INCLUDE = /include\('(?:\.\.\/)?partials\/fonts'(?:,\s*(\{.*\}))?\)/g;

(async () => {
    const views = list('views', /\.ejs$/);
    for (const file of [...views, ...list('public', /\.(css|js|html)$/)]) {
        assert(!/fonts\.(googleapis|gstatic)\.com/.test(read(file)), `${file} ยังไปขอฟอนต์จาก Google`);
    }

    const pages = views.filter(file => file !== path.join('views', 'partials', 'fonts.ejs')).flatMap(file => [...read(file).matchAll(INCLUDE)].map(m => ({ file, spec: m[1] ? vm.runInNewContext(`(${m[1]})`) : {} })));
    assert(pages.length > 0, 'ต้องมีหน้าที่ใช้ partials/fonts');
    for (const { file, spec } of pages) {
        const html = await ejs.renderFile(path.join(root, 'views/partials/fonts.ejs'), spec);
        const faces = [...html.matchAll(/@font-face\{([^}]+)\}/g)].map(([, css]) => ({
            family: css.match(/font-family:'([^']+)'/)[1], weight: Number(css.match(/font-weight:(\d+)/)[1]),
            src: css.match(/url\(\/static\/([^)]+)\)/)[1], range: css.match(/unicode-range:([^;]+)/)[1]
        }));
        for (const [family, weights] of Object.entries(spec.fonts || {})) for (const weight of weights) {
            assert(faces.some(f => f.family === family && f.weight === weight), `${file}: ไม่มี ${family} น้ำหนัก ${weight}`);
        }
        assert(faces.length > 0, `${file}: ไม่ได้ฟอนต์สักตัว`);
        for (const { family, weight, src } of faces) {
            const same = faces.filter(f => f.family === family && f.weight === weight).map(f => f.range).join();
            assert(/U\+0000-00FF/.test(same) && (!THAI.includes(family) || /U\+0E01-0E5B/.test(same)), `${file}: ${family} ${weight} ตัวอักษรไม่ครบ`);
            const font = path.join(root, 'public', src);
            assert(fs.existsSync(font), `${file}: ไม่มีไฟล์ ${src}`);
            assert.equal(fs.readFileSync(font).toString('latin1', 0, 4), 'wOF2', `${src} ไม่ใช่ไฟล์ woff2`);
            assert(/SIL Open Font License/.test(read(path.join('public', path.dirname(src), 'OFL.txt'))), `${family}: ต้องมีสัญญาอนุญาตอยู่ข้างไฟล์`);
        }
    }
    console.log(`ฟอนต์: ${pages.length} หน้าใช้ไฟล์ของเราเอง ครบทุกน้ำหนักและภาษา ✓`);
})().catch(error => { console.error(error); process.exitCode = 1; });

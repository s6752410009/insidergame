/**
 * ปริศนาฆาตกรรม: prompt ของนักเขียน (writer) และนักสืบ (solver), ชุดฉาก/โทนสุ่ม และตัวกรองคำต้องห้าม
 *
 * กติกาใน prompt นักเขียนต้องตรงกับ validateCase ใน caseSchema.js ทุกข้อ ไม่งั้นคดีจะตกตรวจ
 */
const { CHARACTER_COUNT, WITNESS_COUNT, CHAPTER_COUNT, NARRATION_MAX, CLUE_MAX, TONES } = require('./caseSchema');

/** ฉากสมมุติ (ชื่อสถานที่ให้ AI ตั้งเอง ห้ามใช้ชื่อจริง) */
const SETTINGS = [
    'ตลาดน้ำยามเช้าในอำเภอเล็กริมคลอง ช่วงเทศกาลไหว้พระประจำปี',
    'รีสอร์ตบนดอยหมอกหน้าหนาว คืนที่ดินสไลด์ปิดถนนลงเขา',
    'รถไฟนอนสายใต้ที่จอดค้างกลางทางเพราะสะพานข้างหน้าชำรุด',
    'โรงหนังสแตนด์อโลนเก่า คืนฉายรอบสุดท้ายก่อนปิดกิจการ',
    'เรือสำราญล่องแม่น้ำในคืนลอยกระทง',
    'คณะลิเกที่ตั้งเวทีเล่นในงานบวชของหมู่บ้าน',
    'สถานีวิทยุชุมชนกลางดึก คืนที่พายุเข้าและไฟดับทั้งตำบล',
    'โรงเรียนประจำต่างจังหวัด คืนก่อนวันแข่งกีฬาสี',
    'ไร่ชาบนเขา คืนที่เจ้าของไร่จัดงานเลี้ยงวันเกิดครบหกสิบ',
    'ร้านข้าวต้มโต้รุ่งในย่านเมืองเก่า ตอนตีสอง',
    'เกาะเล็กกลางทะเลที่เรือข้ามฟากหยุดวิ่งเพราะคลื่นลมแรง',
    'กองถ่ายละครพีเรียดในวังจำลองกลางทุ่ง',
    'สำนักงานหนังสือพิมพ์ท้องถิ่น คืนปิดเล่มฉบับครบรอบห้าสิบปี',
    'โรงแรมเก่าสไตล์โคโลเนียลในเมืองเหมืองแร่ดีบุกที่ซบเซาแล้ว',
    'ค่ายลูกเสือกลางป่า คืนรอบกองไฟ',
    'งานแต่งงานในสวนผลไม้ริมแม่น้ำ ช่วงฝนตกหนัก',
    'ร้านตัดผมกลางซอยที่เป็นแหล่งรวมข่าวลือของชุมชน',
    'โรงงิ้วที่มาเล่นงานศาลเจ้าประจำปีในตลาดจีนเก่า',
    'ห้องสมุดประจำจังหวัดที่ปิดซ่อมในคืนฝนตก',
    'คณะมายากลเร่ที่กางเต็นท์แสดงอยู่ชานเมือง',
    'สนามมวยต่างจังหวัด คืนชิงเข็มขัดแชมป์ประจำภาค',
    'พิพิธภัณฑ์พื้นบ้าน คืนเปิดนิทรรศการผ้าทอโบราณ',
    'ร้านถ่ายรูปเก่าในย่านการค้า ยุคกล้องฟิล์ม',
    'ปั๊มน้ำมันกลางทางหลวงเปลี่ยว คืนที่รถหลายคันเสียมาจอดรวมกัน',
    'เรือนไทยริมคลอง คืนทำบุญขึ้นบ้านใหม่',
    'โรงงานน้ำปลาเก่าแก่ของตระกูลริมทะเล วันประกาศชื่อทายาท',
];

const TONE_GUIDE = {
    classic: 'ฆาตกรรมแบบคลาสสิก ลุ้นและหักมุม บรรยากาศเข้มข้นแต่ไม่โหด',
    comedy: 'ตลกร้ายเบาๆ ตัวละครแปลกๆ บทสนทนาขำๆ แต่คดียังแฟร์และไขได้จริง',
    ghost: 'บรรยากาศผีๆ ขนลุก มีข่าวลือเรื่องวิญญาณ แต่ฆาตกรเป็นคนจริงๆ และเฉลยต้องไม่ใช่เรื่องเหนือธรรมชาติ',
};

function pickSeed(rand = Math.random) {
    const pick = list => list[Math.min(list.length - 1, Math.floor(rand() * list.length))];
    return { setting: pick(SETTINGS), tone: pick(TONES) };
}

/**
 * คำต้องห้าม: แบรนด์/แพลตฟอร์มจริง เนื้อหาทางเพศ และความรุนแรงแบบสยดสยอง
 * สตริงไทย = หาแบบ substring; สตริงอังกฤษ = ทั้งคำ ไม่สนตัวพิมพ์; RegExp ใช้ตามที่เขียน
 */
const BANNED_KEYWORDS = [
    // แบรนด์ / แพลตฟอร์ม
    'ยูทูบ', 'ยูทูป', 'YouTube', 'เฟซบุ๊ก', 'เฟสบุ๊ค', 'เฟซบุ๊ค', 'Facebook', 'ติ๊กต็อก', 'ติ๊กต๊อก', 'TikTok',
    /(?<!ออน)ไลน์(?!เนอร์)/, /\bLINE\b/, 'อินสตาแกรม', 'ไอจี', 'Instagram', 'ทวิตเตอร์', 'Twitter',
    'กูเกิล', 'Google', 'ช้อปปี้', 'Shopee', 'ลาซาด้า', 'Lazada', 'แกร็บ', 'Grab', 'เน็ตฟลิกซ์', 'Netflix',
    'ไอโฟน', 'iPhone', 'ซัมซุง', 'Samsung', 'สตาร์บัคส์', 'Starbucks', 'เซเว่นอีเลฟเว่น', '7-Eleven',
    'โคคา-โคล่า', 'Coca-Cola', 'แมคโดนัลด์', "McDonald's", 'ChatGPT', 'วอทส์แอป', 'WhatsApp',
    // ทางเพศ
    'ข่มขืน', 'ร่วมเพศ', 'มีเพศสัมพันธ์', 'เซ็กส์', 'อนาจาร', 'ลามก', 'หนังโป๊', 'ภาพโป๊', 'โสเภณี',
    'sex', 'sexual', 'rape', 'porn', 'nude', 'naked',
    // ความรุนแรงแบบสยดสยอง
    'ชำแหละ', 'หั่นศพ', 'ไส้ทะลัก', 'ไส้แตก', 'เลือดสาด', 'เลือดทะลัก', 'ควักลูกตา', 'ตัดหัว',
    'ศพเน่า', 'หนอนชอนไช', 'ถลกหนัง', 'gore', 'dismember', 'dismembered', 'decapitate', 'decapitated', 'disembowel',
];

const escapeRe = s => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const MATCHERS = BANNED_KEYWORDS.map(k => {
    if (k instanceof RegExp) return { label: k.source, re: k };
    if (/[฀-๿]/.test(k)) return { label: k, re: new RegExp(escapeRe(k)) };
    return { label: k, re: new RegExp(`(^|[^A-Za-z0-9])${escapeRe(k)}(?![A-Za-z0-9])`, 'i') };
});

function collectStrings(value, out = []) {
    if (typeof value === 'string') out.push(value);
    else if (Array.isArray(value)) value.forEach(v => collectStrings(v, out));
    else if (value && typeof value === 'object') Object.values(value).forEach(v => collectStrings(v, out));
    return out;
}

/** คืนรายการคำต้องห้ามที่เจอในทุกสตริงของ value ([] = ผ่าน) */
function findBanned(value) {
    const text = collectStrings(value).join('\n');
    return MATCHERS.filter(m => m.re.test(text)).map(m => m.label);
}

/**
 * ตัวอย่างแบบย่อ: โครงเดียวกับคดีจริงแต่ตัดเหลือฆาตกร + ผู้บริสุทธิ์ 1 คน พยาน 1 คน และบทที่ 1
 * เพราะ Groq ฟรีจำกัด 8000 token/นาที คดีเต็ม (~3,800 token) กินโควตาเกือบครึ่ง
 */
function compactExample(example) {
    if (!example || !Array.isArray(example.characters) || !Array.isArray(example.chapters)) return example || {};
    const killer = example.characters.find(c => c.isKiller) || example.characters[0];
    const innocent = example.characters.find(c => c !== killer);
    const people = [killer, innocent].filter(Boolean);
    const witness = (example.witnesses || [])[0];
    const keep = new Set([...people.map(c => c.id), witness && witness.id]);
    const ch1 = example.chapters[0] || {};
    const privateClues = {};
    Object.entries(ch1.privateClues || {}).forEach(([id, clue]) => { if (keep.has(id)) privateClues[id] = clue; });
    return {
        id: example.id, title: example.title, setting: example.setting, era: example.era, tone: example.tone,
        victim: example.victim, intro: example.intro,
        characters: people,
        witnesses: witness ? [witness] : [],
        chapters: [{ narration: ch1.narration, publicClues: ch1.publicClues, privateClues }],
        solution: example.solution,
    };
}

function buildWriterMessages({ seed, example }) {
    const tone = TONES.includes(seed && seed.tone) ? seed.tone : 'classic';
    const setting = (seed && seed.setting) || SETTINGS[0];
    const system = [
        'You are an award-winning Thai mystery novelist who writes murder-mystery cases for a party game played by 4-8 Thai friends around one table, each reading from their phone.',
        'You reply with ONE JSON object only. No markdown, no commentary.',
        'All player-facing text is natural, vivid, everyday Thai (not translated-sounding). JSON keys and ids stay in English.',
    ].join('\n');

    const rules = `
Write ONE brand-new murder-mystery case as a JSON object with exactly this shape:
{
  "id": "draft",
  "title": Thai title (short, catchy),
  "setting": Thai description of the place (fictional names only),
  "era": Thai description of the time period,
  "tone": "${tone}",
  "victim": { "name": Thai name, "description": Thai one-liner },
  "intro": Thai opening the narrator reads aloud (scene, the victim, how the body was found, why nobody can leave),
  "characters": [ exactly ${CHARACTER_COUNT} suspects:
    { "id": short lowercase ascii id like "somsak", "name": Thai name, "role": Thai role,
      "publicBio": what everyone knows, "alibi": what this person claims publicly about where they were,
      "secret": second-person text only this player reads ("คุณ..."), what they hide (the killer's secret says plainly "คุณคือฆาตกร" and how they did it),
      "isKiller": true or false, "motive": a believable motive (NON-EMPTY for every suspect, innocents too, as red herrings) }
  ],
  "witnesses": [ exactly ${WITNESS_COUNT} witnesses (cannot be the killer, not suspects):
    { "id": short lowercase ascii id, "name": Thai name, "role": Thai role, "publicBio": Thai }
  ],
  "chapters": [ exactly ${CHAPTER_COUNT} chapters:
    { "narration": Thai text the narrator reads at the start of the chapter,
      "publicClues": [ 2 to 4 clues everyone sees: { "id": "...", "text": Thai } ],
      "privateClues": { "<personId>": { "id": "...", "text": Thai }, ... } }
  ],
  "solution": { "killerId": the killer's character id, "explanation": Thai reveal read aloud at the end,
                "keyClueIds": [ the public clue ids that prove the killer ] }
}

HARD RULES (a program checks every one; one mistake and the case is thrown away):
1. Exactly ${CHARACTER_COUNT} characters, exactly 1 with "isKiller": true. Exactly ${WITNESS_COUNT} witnesses. Exactly ${CHAPTER_COUNT} chapters.
2. Every person id (characters + witnesses) is unique. The victim is NOT a character or a witness.
3. EVERY chapter's "privateClues" MUST contain an entry for ALL ${WITNESS_COUNT} witness ids, plus 1-2 character ids. Keys must be existing person ids.
4. Every clue id is unique across the WHOLE case (public and private). Use this pattern: public "p1a","p1b","p2a"...; private "s1-<personId>","s2-<personId>"...
5. Length limits in characters: "intro", every "narration" and "solution.explanation" at most ${NARRATION_MAX} (aim for 400-600). Every clue "text" at most ${CLUE_MAX} (aim for 80-180). Count Thai characters carefully; shorter is safer.
6. "solution.killerId" equals the id of the character with "isKiller": true.
7. "solution.keyClueIds": 3 to 6 ids, no duplicates, and ONLY ids of PUBLIC clues (never private clue ids). At least one key clue must come from chapter 2 or 3.
8. Thai script must appear in "title", "intro", every "narration" and every clue "text". "tone" must be exactly "${tone}".
9. Every character has non-empty "name", "role", "publicBio", "alibi", "secret", "motive".

FAIR-PLAY DESIGN (an automatic detective will test the case):
- Players see only: intro, each suspect's publicBio and alibi, witness bios, and public clues. Using ONLY that public information, careful reasoning must point to exactly one suspect: the killer. Private clues add drama and pressure but must NOT be needed to solve it.
- The solution must be a DEDUCTION that combines 2-3 public clues (e.g. a time + a habit only one person has, an object + who could have touched it, an alibi + a detail that contradicts it). No single clue may give the answer away.
- FORBIDDEN clue types (they make the game boring): a written note, diary, ledger or message that admits the crime; a camera, photo or witness that shows the act itself or the killer holding the weapon/poison; a clue that names the killer; a stain or object found on the killer's own body or stall that only the killer could own. Clues are indirect.
- The killer must not be the obvious suspect: do not make the killer the person whose job or stall matches the murder method, and give the killer a calm, reasonable-looking alibi. Make one innocent suspect look MORE suspicious than the killer in chapter 1.
- The killer's alibi must be broken by concrete public clues (a time, an object, a footprint, a smell, a sound, a habit only one person has). Each of the other 4 suspects must look suspicious at some point, and must be cleared by a concrete public clue by chapter 3.
- Chapter 1 must NOT give the answer away: its public clues should cast suspicion on 2-3 suspects. The decisive, killer-only clue appears in chapter 2 or 3.
- Do not name the killer in any public clue or narration. The explanation walks through the key clues in order and names the killer.
- Keep it simple enough for friends at a party: one murder, one clear method, timeline with a few concrete times.

WRITING QUALITY:
- Match the example's richness: intro and each narration 350-600 Thai characters, 3 public clues per chapter, vivid scene details, each suspect with a distinct personality.
- Natural spoken Thai like a good Thai novel or radio drama. Names must fit gender and age (ชาย: นาย/ลุง/พี่..., หญิง: นาง/ป้า/คุณ...). Character names must start differently so players don't mix them up.
- Invent all place names (town, market, hotel, temple, river). Never use real Thai districts, provinces, rivers or landmarks.
- Each "secret" is written to the player ("คุณ...") and gives them something juicy to hide or defend during discussion.

CONTENT RULES:
- Thai, entirely fictional people and places. No real brands, products, apps or platforms (no social media names), no real public figures, no real company names.
- No graphic gore: describe death briefly (poison, a fall, a blow) with no blood detail. No sexual content. Suitable for a mixed group of adults.
- Tone "${tone}": ${TONE_GUIDE[tone]}

THIS CASE'S SEED:
- Setting: ${setting}
- Tone: ${tone}
Invent a fresh story, names and twist for this seed. Do NOT reuse the example's names, plot, method or clues.

ABBREVIATED EXAMPLE (different setting; follow its style, length per field and quality, not its story). To save space it shows only the killer + 1 innocent of the ${CHARACTER_COUNT} characters, 1 of the ${WITNESS_COUNT} witnesses and chapter 1 of ${CHAPTER_COUNT}; its keyClueIds also point to chapters not shown. YOUR case must have the full counts:
${JSON.stringify(compactExample(example))}

Reply with the JSON object only.`;
    return [
        { role: 'system', content: system },
        { role: 'user', content: rules.trim() },
    ];
}

function buildSolverMessages(view) {
    const system = [
        'You are a sharp, careful detective solving a murder-mystery puzzle written in Thai.',
        'Use only the evidence given. Check every suspect\'s alibi against every clue and timeline detail.',
        'The killer is always one of the "characters" (never a witness).',
    ].join('\n');
    const user = `Here is everything the players know so far (JSON):
${JSON.stringify(view)}

Who is the killer? Reply with JSON only, exactly: { "killerId": "<one character id>", "confidence": <number 0..1> }
"confidence" is how strongly the evidence proves it: 0.9+ only if the clues rule out everyone else; if the evidence is not enough yet, give your best guess with a low confidence.`;
    return [
        { role: 'system', content: system },
        { role: 'user', content: user },
    ];
}

module.exports = {
    SETTINGS,
    TONES,
    TONE_GUIDE,
    BANNED_KEYWORDS,
    pickSeed,
    findBanned,
    compactExample,
    buildWriterMessages,
    buildSolverMessages,
};

/**
 * ตัวเลือกเกม (การ์ดรูปปก + หมวด) — ใช้ร่วมกัน: หน้าสร้างห้อง (roomList) และปุ่ม "เปลี่ยนเกม" ในห้องรอ (roomLobby)
 */
(function() {
    function escapeHtml(value) {
        return String(value == null ? '' : value).replace(/[&<>"']/g, function(ch) {
            return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch];
        });
    }

    function getModeSpotlightMeta(modeId) {
        const metaById = {
            insider: {
                tone: 'linear-gradient(135deg, rgba(230,126,34,0.22), rgba(192,57,43,0.12))',
                border: 'rgba(230,126,34,0.32)',
                cover: '/assets/games/insider/cover.jpg',
                badge: '🎯 ทายคำ จับคนโกง',
                title: 'Insider',
                summary: 'ทุกคนช่วยกันทายคำจากคำใบ้ แต่มี 1 คนรู้คำอยู่แล้วและแอบชี้นำ — ทายได้แล้วต้องหาให้เจอว่าใคร',
                bullets: ['3-10 คน', 'มีคนคุมเกม 1 คน', 'รอบละ 5 นาที', 'เหมาะกับมือใหม่']
            },
            blackmarket: {
                tone: 'linear-gradient(135deg, rgba(127,29,29,0.4), rgba(17,17,17,0.9))',
                border: 'rgba(245,200,107,0.34)',
                cover: '/assets/games/blackmarket/cover.jpg',
                badge: '🎩 ซื้อขาย ต่อรอง',
                title: 'Black Market',
                summary: 'ซื้อของจากตลาดมืดมาสะสมแต้ม แต่ละคนมีบทลับและเป้าหมายต่างกัน ใครแต้มสูงสุดตอนจบชนะ',
                bullets: ['4-7 คน', 'มีบทลับ', 'ซื้อขาย–ต่อรอง', 'เกมยาวสุด']
            },
            werewolf: {
                tone: 'linear-gradient(135deg, rgba(52,73,94,0.26), rgba(17,24,39,0.9))',
                border: 'rgba(143,211,255,0.22)',
                cover: '/assets/games/werewolf/cover.jpg',
                badge: '🐺 ล่าหมาป่า',
                title: 'Werewolf',
                summary: 'เกมบทบาทซ่อนตัวสไตล์ปาร์ตี้ เล่นกลางวันคุย กลางคืนใช้สกิล',
                bullets: ['3-10 คน', 'มีสกิลกลางคืน', 'ชนะตามฝั่ง']
            },
            spyfall: {
                tone: 'linear-gradient(135deg, rgba(20,184,166,0.2), rgba(7,19,24,0.92))',
                border: 'rgba(94,234,212,0.28)',
                cover: '/assets/games/spyfall/cover.jpg',
                badge: '🕶️ สายลับ สถานที่',
                title: 'Spyfall',
                summary: 'ทุกคนรู้สถานที่และบทในที่นั้นยกเว้นสายลับ — ถามตอบแล้วชี้ตัวจับ',
                bullets: ['3-8 คน', 'บทในสถานที่คนละบท', 'รอบละ 8 นาที สะสมแต้ม', 'ไม่ต้องมีคนคุมเกม']
            },
            undercover: {
                tone: 'linear-gradient(135deg, rgba(245,200,107,0.2), rgba(15,22,32,0.92))',
                border: 'rgba(245,200,107,0.34)',
                cover: '/assets/games/undercover/cover.jpg',
                badge: '🫥 ใบ้คำ จับคนคำไม่เหมือน',
                title: 'คำใครไม่เหมือน',
                summary: 'ทุกคนได้คำเดียวกัน ยกเว้นสายแฝงที่ได้คำคล้าย ๆ — ใบ้คนละคำ แล้วโหวตหาว่าใครคำไม่เหมือน',
                bullets: ['3-10 คน', 'เล่นหน้ากัน พูดใบ้', 'มี Mr. White (ไม่มีคำ)', 'ไม่ต้องมีคนคุมเกม']
            },
            coup: {
                tone: 'linear-gradient(135deg, rgba(168,85,247,0.24), rgba(18,7,26,0.92))',
                border: 'rgba(196,141,255,0.32)',
                cover: '/assets/games/coup/cover.jpg',
                badge: '👑 โกหก จับโกหก โค่น',
                title: 'Coup',
                summary: 'ประกาศพลังของการ์ดที่ไม่มีก็ได้ — ใครไม่เชื่อก็จับโกหกได้ ใครเหลือการ์ดคนสุดท้ายชนะ',
                bullets: ['2-6 คน', 'โกหกได้ จับโกหกได้', 'จบใน 15 นาที', 'เล่น 2 คนก็ได้']
            },
            avalon: {
                tone: 'linear-gradient(135deg, rgba(59,110,200,0.26), rgba(10,14,26,0.92))',
                border: 'rgba(110,163,245,0.34)',
                cover: '/assets/games/avalon/cover.jpg',
                badge: '🏰 ภารกิจ โหวต หักหลัง',
                title: 'อวาลอน',
                summary: 'ฝ่ายดีทำภารกิจให้สำเร็จ ฝ่ายร้ายแฝงตัวบ่อนทำลาย — จบแล้วมือสังหารยังล่าเมอร์ลินพลิกเกมได้',
                bullets: ['5-10 คน', 'ไม่มีใครตกรอบ', 'จบใน 20-30 นาที', 'เล่นหน้ากันสนุกสุด']
            },
            liar: {
                tone: 'linear-gradient(135deg, rgba(220,38,38,0.22), rgba(20,8,8,0.92))',
                border: 'rgba(248,113,113,0.32)',
                cover: '/assets/games/liar/cover.jpg',
                badge: '🃏 ลงไพ่ ท้า โกหก',
                title: 'ไพ่โกหก',
                summary: 'เหลือหัวใจคนสุดท้ายชนะ ไม่ใช่หมดมือ — ลงไพ่คว่ำ คนถัดไปท้าหรือลงต่อ',
                bullets: ['3-8 คน', 'รอบละ 2-4 นาที', 'โจ๊กเกอร์ใช้โกหกได้', 'เหลือคนสุดท้ายชนะ']
            },
            poker5: {
                tone: 'linear-gradient(135deg, rgba(22,101,52,0.28), rgba(8,20,12,0.92))',
                border: 'rgba(74,222,128,0.32)',
                cover: '/assets/games/poker/cover.jpg',
                badge: '♠ ทิ้ง 2 วัด 3',
                title: 'ไพ่ 5 ใบ',
                summary: 'ได้ 5 ใบ ทิ้ง 2 ลงชิปรอบเดียว แล้วเปิด 3 ใบเทียบ',
                bullets: ['2-10 คน', 'ตาละวางกอง 500', 'สู้ ตาม เกทับ หมอบ', 'ตอง 3 ใหญ่กว่าตองเอซ']
            },
            poker4: {
                tone: 'linear-gradient(135deg, rgba(153,27,27,0.28), rgba(20,8,8,0.92))',
                border: 'rgba(248,113,113,0.32)',
                cover: '/assets/games/poker4/cover.jpg',
                badge: '♦ ทิ้ง 2 ลุ้นใบ 3',
                title: 'สี่ใบเก',
                summary: 'ได้ 4 ใบ ทิ้ง 2 ลงชิปรอบแรก ได้ใบที่ 3 แล้วลงชิปอีกรอบ',
                bullets: ['2-10 คน', 'ตาละวางกอง 500', 'หมอบไม่ได้ใบที่ 3', 'ลงชิป 2 รอบ ก่อนและหลังใบ 3']
            },
            codenames: {
                tone: 'linear-gradient(135deg, rgba(59,130,246,0.22), rgba(26,35,50,0.94) 55%, rgba(220,60,50,0.22))',
                border: 'rgba(245,200,107,0.34)',
                cover: '/assets/games/codenames/cover.jpg',
                badge: '🕵️ 2 ทีม ใบ้คำเดียว',
                title: 'สายลับคำใบ้',
                summary: 'หัวหน้าเห็นว่าคำไหนเป็นสายลับทีมตัวเอง ใบ้คำเดียว + ตัวเลข ลูกทีมช่วยกันเปิด — ระวังมือสังหาร',
                bullets: ['4-12 คน แบ่ง 2 ทีม', 'กระดาน 25 คำไทย', 'เกมละ 15-25 นาที', 'สนุกสุดตอนเล่นหน้ากัน']
            },
            pokdeng: {
                tone: 'linear-gradient(135deg, rgba(179,38,46,0.3), rgba(24,8,10,0.92))',
                border: 'rgba(245,200,107,0.34)',
                cover: '/assets/games/pokdeng/cover.jpg',
                badge: '🎴 ป๊อก 8/9 · เด้ง',
                title: 'ป๊อกเด้ง',
                summary: 'แจก 2 ใบ ป๊อกเปิดเลย ไม่งั้นจั่วเพิ่มได้ 1 ใบ แล้ววัดกับเจ้ามือ — ชิปในโต๊ะ ไม่มีมูลค่าจริง',
                bullets: ['2-10 คน', 'มือละไม่ถึงนาที', 'ดอกเดียวกัน/คู่ = 2 เด้ง', 'ใส่บอทได้']
            },
            mystery: {
                tone: 'linear-gradient(135deg, rgba(198,40,40,0.3), rgba(12,16,34,0.95) 60%, rgba(245,200,107,0.14))',
                border: 'rgba(245,200,107,0.38)',
                cover: '/assets/games/mystery/cover.jpg',
                badge: '🔎 สืบคดี · จับฆาตกร',
                title: 'ปริศนาฆาตกรรม',
                summary: 'ทุกคนได้ตัวละครกับความลับ ผลัดกันอ่านคดีทีละบท เปิดเบาะแสแล้วถกกัน จบบท 3 โหวตลับว่าใครคือฆาตกร ฆาตกรก็นั่งอยู่ในวงนี้',
                bullets: ['4-8 คน', 'เกมละ 20-30 นาที', '3 บท + เฉลย', 'เล่นต่อหน้ากัน']
            },
            party: {
                tone: 'linear-gradient(135deg, rgba(239,83,80,0.26), rgba(20,16,38,0.94))',
                border: 'rgba(239,83,80,0.4)',
                cover: '/assets/games/party/cover.jpg',
                badge: '🫵 โหวตลับ · เปิดพร้อมกัน',
                title: 'ใครน่าจะ…',
                summary: 'เกมวงเพื่อนนั่งด้วยกัน ทุกคนโหวตลับบนมือถือว่าใครน่าจะทำเรื่องนั้นที่สุด แล้วเปิดผลพร้อมกัน มีโหมดไม่เคยกับไพ่วงเหล้าด้วย',
                bullets: ['3-20 คน', 'รอบละไม่ถึงนาที', 'เล่นต่อหน้ากัน', 'เข้ากลางวงได้']
            },
            wavelength: {
                tone: 'linear-gradient(135deg, rgba(45,212,191,0.24), rgba(14,22,38,0.94))',
                border: 'rgba(94,234,212,0.36)',
                cover: '/assets/games/wavelength/cover.jpg',
                badge: '📡 ใบ้คำ · หมุนเข็ม',
                title: 'คลื่นความคิด',
                summary: 'ผู้ใบ้เห็นเป้าลับบนหน้าปัด ใบ้ 1 คำ เช่น ร้อน ↔ เย็น ใบ้ว่า “ไอติม” แล้วทุกคนหมุนเข็มทาย ใกล้เป้าได้แต้มเยอะ',
                bullets: ['3-12 คน', 'รอบละ 2 นาที', 'ไม่ต้องพูด เล่นในจอ', 'เข้ากลางเกมได้']
            },
            drawguess: {
                tone: 'linear-gradient(135deg, rgba(56,189,248,0.24), rgba(14,22,36,0.92))',
                border: 'rgba(125,211,252,0.34)',
                cover: '/assets/games/drawguess/cover.jpg',
                badge: '🎨 วาด · ทาย · แข่งไว',
                title: 'วาดแล้วทาย',
                summary: 'ผลัดกันวาดคำลับบนจอ ที่เหลือแข่งกันพิมพ์ทาย ทายเร็วได้แต้มเยอะ คนวาดได้แต้มตามคนที่ทายถูก',
                bullets: ['3-12 คน', 'คำไทย 400+ คำ 8 หมวด', 'ตาละ 60-100 วิ', 'มีคำใบ้ค่อย ๆ เปิด']
            },
            slave: { tone:'oklch(.25 .04 155)',border:'oklch(.7 .08 85)',cover:'/assets/games/slave/cover.svg',badge:'♠ 4 คน · ขึ้นเป็นคิง',title:'สลาฟ',summary:'ลงไพ่ให้หมดมือก่อน ตองตัดเดี่ยว โฟร์ตัดคู่ แลกไพ่รอบหน้า',bullets:['4 คน','เติมบอทได้','30 วินาทีต่อตา','แลกไพ่ 2 / 1 ใบ'] },
            colorcards: {
                tone: 'linear-gradient(135deg, rgba(56,132,220,0.3), rgba(16,22,40,0.92))',
                border: 'rgba(245,200,107,0.34)',
                cover: '/assets/games/colorcards/cover.jpg',
                badge: '🃏 สีตรง · เลขตรง · ทิ้งให้หมด',
                title: 'ไพ่ทิ้งสี',
                summary: 'ลงไพ่ให้สีหรือเลขตรงกับกอง ใช้ข้าม กลับทิศ +2 +4 แกล้งเพื่อน ทิ้งหมดมือก่อนชนะ — เหลือใบเดียวต้องกดบอก!',
                bullets: ['2-10 คน', 'รอบละ 5–10 นาที', 'กด "จับได้!" คนลืมบอก', 'ใส่บอทได้']
            },
            setthi: {
                tone: 'linear-gradient(135deg, rgba(245,200,107,0.26), rgba(26,35,50,0.94) 60%)',
                border: 'rgba(245,200,107,0.45)',
                cover: '/assets/games/setthi/cover.jpg',
                badge: '💰 ทอย · ซื้อ · ผูกขาด',
                title: 'เศรษฐี',
                summary: 'ทอยเต๋าเดินรอบกระดานเมืองไทย ซื้อเมืองแล้วสร้างจนเป็นแลนด์มาร์ก ซื้อต่อที่ของเพื่อน 2 เท่า ผูกขาดชนะทันที — เงินในเกม ไม่มีมูลค่าจริง',
                bullets: ['2-6 คน', 'ตั้งเวลา 20–60 นาที', 'ซื้อต่อ · แลนด์มาร์ก · ผูกขาด', 'ใส่บอทได้', '🏪 ร้านสกิล']
            },
            // ปกจริงมาใน Task 3 (public/assets/games/<mode>/cover.jpg)
            hilo: {
                tone: 'linear-gradient(135deg, rgba(245,200,107,0.26), rgba(16,24,48,0.95) 60%)',
                border: 'rgba(245,200,107,0.45)',
                cover: '/assets/games/hilo/cover.jpg',
                badge: '🎲 ต่ำ · สูง · ไฮ 11',
                title: 'ไฮโล',
                summary: 'เขย่าเต๋า 3 ลูก แทงต่ำ สูง ไฮ 11 เต็ง โต๊ด หรือตอง ลงได้หลายช่อง 10 รอบ กำไรมากสุดชนะ — ชิปในโต๊ะ ไม่มีมูลค่าจริง',
                bullets: ['1-10 คน', 'รอบละไม่ถึงนาที', 'ตอง x24', 'ใส่บอทได้']
            },
            fishprawncrab: {
                tone: 'linear-gradient(135deg, rgba(229,57,53,0.26), rgba(16,24,48,0.95) 60%)',
                border: 'rgba(245,200,107,0.45)',
                cover: '/assets/games/fishprawncrab/cover.jpg',
                badge: '🦀 น้ำเต้า ปู ปลา',
                title: 'น้ำเต้าปูปลา',
                summary: 'แทงน้ำเต้า ปู ปลา ไก่ กุ้ง เสือ ออกกี่ลูกได้เท่านั้นเท่า 10 รอบ กำไรมากสุดชนะ — ชิปในโต๊ะ ไม่มีมูลค่าจริง',
                bullets: ['1-10 คน', 'รอบละไม่ถึงนาที', 'ออก 3 ลูก x3', 'ใส่บอทได้']
            },
            // ปกจริงมาใน Task 3 (public/assets/games/dummy/cover.jpg)
            dummy: {
                tone: 'linear-gradient(135deg, rgba(245,200,107,0.26), rgba(16,24,48,0.95) 60%)',
                border: 'rgba(245,200,107,0.45)',
                cover: '/assets/games/dummy/cover.jpg',
                badge: '🃏 เกิด · ฝาก · น็อก',
                title: 'ดัมมี่',
                summary: 'จั่วหรือเก็บกองทิ้ง เกิดตองหรือเรียง ฝากไพ่ แล้วทิ้งจนหมดมือ สเปโตกับหัวได้ +50 · 3 มือ รวมแต้มสูงสุดชนะ',
                bullets: ['2-4 คน', 'ตาละ 30 วิ', 'สเปโต · หัว · น็อกมืด', 'ใส่บอทได้']
            },
            // ปกจริงมาใน Task 3 (public/assets/games/liardice/cover.jpg)
            liardice: {
                tone: 'linear-gradient(135deg, rgba(229,57,53,0.26), rgba(16,24,48,0.95) 60%)',
                border: 'rgba(245,200,107,0.45)',
                cover: '/assets/games/liardice/cover.jpg',
                badge: '🎲 ทาย · บลัฟ · โกหก!',
                title: 'เต๋าโกหก',
                summary: 'ทุกคนเขย่าเต๋า 5 ลูกใต้ถ้วย ผลัดกันทายว่าทั้งโต๊ะมีหน้านั้นกี่ลูก ทายสูงขึ้นหรือจับโกหก แพ้เสียเต๋า 1 ลูก คนสุดท้ายที่มีเต๋าชนะ',
                bullets: ['2-6 คน', 'ตาละ 20 วิ', 'เต๋า 1 เป็นไวลด์', 'ใส่บอทได้']
            }
        };

        return metaById[modeId] || metaById.insider;
    }

    // หมวดของแต่ละเกมในหน้าเลือกเกม (เกมหนึ่งอยู่ได้หลายหมวด) — เกมใหม่ไม่ใส่ก็ยังโผล่ในแท็บ "ทั้งหมด"
    const MODE_CATEGORIES = [
        { id: 'all', label: 'ทั้งหมด' },
        { id: 'word', label: '🗣️ ใบ้คำ · ทายคำ' },
        { id: 'bluff', label: '🎭 หักหลัง · จับโกหก' },
        { id: 'cards', label: '🃏 ไพ่' },
        { id: 'team', label: '🤝 เล่นเป็นทีม' },
        { id: 'board', label: '🎲 เกมกระดาน' }
    ];
    const MODE_CATEGORY_OF = {
        insider: ['word', 'bluff'],
        undercover: ['word', 'bluff'],
        spyfall: ['word', 'bluff'],
        drawguess: ['word'],
        codenames: ['word', 'team'],
        wavelength: ['word'],
        party: ['word'],
        mystery: ['bluff'],
        werewolf: ['bluff', 'team'],
        avalon: ['bluff', 'team'],
        blackmarket: ['bluff'],
        coup: ['bluff', 'cards'],
        liar: ['bluff', 'cards'],
        poker5: ['cards'],
        poker4: ['cards'],
        pokdeng: ['cards'],
        slave: ['cards'],
        colorcards: ['cards'],
        setthi: ['board'],
        hilo: ['board'],
        fishprawncrab: ['board'],
        dummy: ['cards'],
        liardice: ['bluff', 'board']
    };
    const NEW_MODE_IDS = ['drawguess', 'codenames', 'wavelength', 'colorcards'];
    NEW_MODE_IDS.push('setthi', 'slave', 'party', 'mystery', 'hilo', 'fishprawncrab', 'dummy', 'liardice');

    function buildModeCategoryChipsHtml(modeItems) {
        const present = new Set();
        (modeItems || []).forEach(function(mode) { (MODE_CATEGORY_OF[mode.id] || []).forEach(function(cat) { present.add(cat); }); });
        return MODE_CATEGORIES
            .filter(function(cat) { return cat.id === 'all' || present.has(cat.id); })
            .map(function(cat, index) {
                return `<button type="button" class="gp-cat${index === 0 ? ' is-active' : ''}" data-cat="${cat.id}" aria-pressed="${index === 0}">${escapeHtml(cat.label)}</button>`;
            }).join('');
    }

    function buildModeQuickPickHtml(modeItems) {
        return (Array.isArray(modeItems) ? modeItems : []).map(function(mode, index) {
            const spotlight = getModeSpotlightMeta(mode.id);
            const cats = (MODE_CATEGORY_OF[mode.id] || []).join(' ');
            const isNew = NEW_MODE_IDS.includes(mode.id);
            return `
                <button type="button" class="mode-quick-card" data-mode-id="${escapeHtml(mode.id)}" data-cats="${escapeHtml(cats)}" aria-pressed="false" style="--i:${index}; --gp-accent:${spotlight.border};">
                    <span class="mq-art">
                        <img src="${escapeHtml(spotlight.cover || '')}" alt="" loading="lazy" decoding="async">
                        ${isNew ? '<span class="mq-new">ใหม่</span>' : ''}
                        <span class="mq-players">👥 ${Number(mode.minPlayers || 3)}–${Number(mode.maxPlayers || 10)}</span>
                    </span>
                    <span class="mq-body">
                        <strong class="mq-title">${escapeHtml(spotlight.title || mode.label)}</strong>
                        <span class="mq-tag">${escapeHtml(spotlight.badge || '')}</span>
                    </span>
                </button>
            `;
        }).join('');
    }

    function bindCategoryChips(chips, grid) {
        chips.addEventListener('click', function(event) {
            const chip = event.target.closest('.gp-cat');
            if (!chip) return;
            const cat = chip.dataset.cat;
            chips.querySelectorAll('.gp-cat').forEach(function(item) {
                const active = item === chip;
                item.classList.toggle('is-active', active);
                item.setAttribute('aria-pressed', active ? 'true' : 'false');
            });
            let index = 0;
            grid.querySelectorAll('.mode-quick-card').forEach(function(card) {
                const show = cat === 'all' || (card.dataset.cats || '').split(' ').includes(cat);
                card.hidden = !show;
                if (show) card.style.setProperty('--i', String(index++));
            });
        });
    }

    window.GamePicker = { getModeSpotlightMeta, buildModeCategoryChipsHtml, buildModeQuickPickHtml, bindCategoryChips };
})();

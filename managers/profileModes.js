/**
 * รายชื่อโหมดสำหรับหน้าโปรไฟล์ (สถิติ + ประวัติ + ชิปกรองโหมด) — ใช้ร่วมกันระหว่าง views/profile.ejs
 * และ /api/player/:playerId/history (views/partials/historyRows.ejs)
 */
const PROFILE_MODES = Object.freeze([
    { id: 'werewolf', icon: '🐺', label: 'Werewolf' },
    { id: 'insider', icon: '🎯', label: 'Insider' },
    { id: 'blackmarket', icon: '🎩', label: 'Black Market' },
    { id: 'spyfall', icon: '🕵️', label: 'Spyfall' },
    { id: 'undercover', icon: '🫥', label: 'คำใครไม่เหมือน' },
    { id: 'coup', icon: '👑', label: 'Coup' },
    { id: 'avalon', icon: '🏰', label: 'อวาลอน' },
    { id: 'liar', icon: '🃏', label: 'ไพ่โกหก' },
    { id: 'poker5', icon: '♠︎', label: 'ไพ่ 5 ใบ' },
    { id: 'poker4', icon: '♦︎', label: 'สี่ใบเก', tone: 'red' },
    { id: 'codenames', icon: '🕵️', label: 'สายลับคำใบ้' },
    { id: 'pokdeng', icon: '🎴', label: 'ป๊อกเด้ง' },
    { id: 'wavelength', icon: '📡', label: 'คลื่นความคิด' },
    { id: 'drawguess', icon: '🎨', label: 'วาดแล้วทาย' },
    { id: 'colorcards', icon: '🃏', label: 'ไพ่ทิ้งสี' },
    { id: 'setthi', icon: '💰', label: 'เศรษฐี' },
    { id: 'slave', icon: '♠', label: 'สลาฟ' },
    { id: 'mystery', icon: '🔎', label: 'ปริศนาฆาตกรรม' },
    { id: 'hilo', icon: '🎲', label: 'ไฮโล' },
    { id: 'fishprawncrab', icon: '🦀', label: 'น้ำเต้าปูปลา' },
    { id: 'dummy', icon: '🃏', label: 'ดัมมี่' },
    { id: 'liardice', icon: '🎲', label: 'เต๋าโกหก' },
    { id: 'party', icon: '🫵', label: 'ใครน่าจะ…' }
]);

const HISTORY_PAGE_SIZE = 20;

module.exports = { PROFILE_MODES, HISTORY_PAGE_SIZE };

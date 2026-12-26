/**
 * MongoDB Models
 * Schema definitions for Player, PlayerStats, BannedPlayer
 */

const mongoose = require('mongoose');
// ต้องมาก่อน model ตัวแรก: เซิร์ฟเวอร์ที่ไม่ใช่ตัวหลักเขียนอะไรไม่ได้เลย
require('./serverLease').guardWrites();

function createDefaultWerewolfRoleStats() {
    return {
        villager: 0,
        werewolf: 0,
        alphaWolf: 0,
        mayor: 0,
        bodyguard: 0,
        seer: 0,
        doctor: 0,
        witch: 0,
        fool: 0,
        revealer: 0,
        oracle: 0,
        tracker: 0,
        vigilante: 0,
        hunter: 0,
        cleric: 0,
        serialKiller: 0,
        prince: 0,
        lycan: 0,
        diseased: 0,
        apprenticeSeer: 0
    };
}

function createDefaultRoleStats() {
    return {
        gameMasterCount: 0,
        traitorCount: 0,
        citizenCount: 0,
        werewolf: createDefaultWerewolfRoleStats()
    };
}

function createDefaultWinByRole() {
    return {
        winAsTraitor: 0,
        winAsCitizen: 0,
        werewolf: createDefaultWerewolfRoleStats()
    };
}

function createDefaultModeStats() {
    return {
        insider: { games: 0, wins: 0, losses: 0 },
        werewolf: { games: 0, wins: 0, losses: 0 }
    };
}

// Player Schema
const playerSchema = new mongoose.Schema({
    playerId: { type: String, required: true, unique: true, index: true },
    playerName: { type: String, required: true },
    color: { type: String, default: '#3498db' },
    avatar: { type: String, default: '👤' },
    avatarFrame: { type: String, default: 'none' },
    isSiteAdmin: { type: Boolean, default: false },
    // รหัสกู้บัญชี — ใช้ย้ายเครื่อง/กู้คืนหลังล้างเบราว์เซอร์ ต้องไม่ส่งให้คนอื่นเห็น
    recoveryCode: { type: String, index: true, sparse: true },
    // เพิ่มทีละ 1 ทุกครั้งที่ออกจากระบบทุกเครื่อง — คุกกี้ของรุ่นก่อนใช้ไม่ได้ (ไม่มี = 0)
    loginVersion: { type: Number, default: 0 },
    // รออนุมัติ/ถูกปฏิเสธ ตอนเปิดระบบอนุมัติผู้เล่นใหม่
    approved: { type: Boolean, default: true },
    // ผูกบัญชี Google (ไม่บังคับ) — sub คือ id ถาวรของบัญชี Google
    googleSub: { type: String, index: true, sparse: true },
    googleEmail: { type: String },
    // รูปโปรไฟล์ Google (https://*.googleusercontent.com …=s96-c) — อัปเดตทุกครั้งที่ล็อกอิน Google
    googlePicture: { type: String },
    // ผู้เล่นเลือกใช้รูป Google แทน emoji (ค่าเริ่มต้นปิด)
    useGooglePhoto: { type: Boolean, default: false },
    createdAt: { type: Date, default: Date.now },
    lastSeen: { type: Date, default: Date.now }
}, { timestamps: true });

// Player Stats Schema
const playerStatsSchema = new mongoose.Schema({
    playerId: { type: String, required: true, unique: true, index: true },
    playerName: { type: String },
    totalGames: { type: Number, default: 0 },
    wins: { type: Number, default: 0 },
    losses: { type: Number, default: 0 },
    roleStats: { type: mongoose.Schema.Types.Mixed, default: createDefaultRoleStats },
    winByRole: { type: mongoose.Schema.Types.Mixed, default: createDefaultWinByRole },
    modeStats: { type: mongoose.Schema.Types.Mixed, default: createDefaultModeStats },
    // Internal Slave result high-water mark; public profiles expose only an explicit stats whitelist.
    slaveLatestResult: { type: mongoose.Schema.Types.Mixed, default: null },
    lastPlayedAt: { type: Date },
    hasPlayed: { type: Boolean, default: false }, // เคยเล่นก่อนสถิติถูกล้าง (ปิดซีซัน)
    gameHistory: { type: Array, default: [] }
}, { timestamps: true });

// Banned Player Schema
const bannedPlayerSchema = new mongoose.Schema({
    playerId: { type: String, required: true, unique: true, index: true },
    playerName: { type: String },
    reason: { type: String, default: 'ไม่ระบุเหตุผล' },
    bannedAt: { type: Date, default: Date.now },
    bannedBy: { type: String, default: 'Admin' },
    expiresAt: { type: Date },
    isPermanent: { type: Boolean, default: false },
    durationHours: { type: Number }
}, { timestamps: true });

// Persistent conversation between one player and the site-admin team.
// A single thread per player keeps reads and offline replies straightforward.
const adminMessageSchema = new mongoose.Schema({
    messageId: { type: String, required: true },
    sender: { type: String, enum: ['user', 'admin'], required: true },
    body: { type: String, required: true },
    createdAt: { type: Date, default: Date.now },
    readAt: { type: Date, default: null }
}, { _id: false });

const adminMessageThreadSchema = new mongoose.Schema({
    playerId: { type: String, required: true, unique: true, index: true },
    playerName: { type: String, default: 'Unknown' },
    messages: { type: [adminMessageSchema], default: [] },
    lastMessageAt: { type: Date, default: Date.now, index: true }
}, { timestamps: true });

// Active game rooms. Render's disk is ephemeral, so rooms must live in Mongo.
const roomSnapshotSchema = new mongoose.Schema({
    roomId: { type: String, required: true, unique: true, index: true },
    payload: { type: mongoose.Schema.Types.Mixed, required: true },
    updatedAt: { type: Date, default: Date.now, index: true }
}, { timestamps: true });

// กระเป๋าชิป — เดิมเก็บแค่ data/wallets.json ซึ่งดิสก์ Render หายทุกครั้งที่ deploy
const walletSchema = new mongoose.Schema({
    playerId: { type: String, required: true, unique: true, index: true },
    balance: { type: Number, default: 0 },
    lastDailyClaim: { type: String, default: null },
    ledger: { type: Array, default: [] },
    // เงินพักโป๊กเกอร์โต๊ะเงิน ของมือที่ยังไม่จบ (ดู walletManager)
    pokerEscrow: { type: mongoose.Schema.Types.Mixed, default: {} }
}, { timestamps: true });

// ประวัติ season. เดิมเก็บแค่ data/seasons.json ซึ่งดิสก์ Render หายทุกครั้งที่ deploy
// ทำให้ตารางอันดับ season เก่าหายเกลี้ยง ทั้งที่ผู้เล่น/สถิติอยู่ใน Mongo รอดมาตลอด
const seasonArchiveSchema = new mongoose.Schema({
    key: { type: String, required: true, unique: true, index: true },
    payload: { type: mongoose.Schema.Types.Mixed, required: true },
    updatedAt: { type: Date, default: Date.now }
}, { timestamps: true });

const Player = mongoose.model('Player', playerSchema);
const SeasonArchive = mongoose.model('SeasonArchive', seasonArchiveSchema);
const PlayerStats = mongoose.model('PlayerStats', playerStatsSchema);
const BannedPlayer = mongoose.model('BannedPlayer', bannedPlayerSchema);
const AdminMessageThread = mongoose.model('AdminMessageThread', adminMessageThreadSchema);
const RoomSnapshot = mongoose.model('RoomSnapshot', roomSnapshotSchema);
const Wallet = mongoose.model('Wallet', walletSchema);

// สถิติเกมเล่นคนเดียว — หนึ่งแถวต่อ (ผู้เล่น, เกม); data แต่ละเกมกำหนดรูปแบบเอง
const soloStatSchema = new mongoose.Schema({
    playerId: { type: String, required: true, index: true },
    gameId: { type: String, required: true, index: true },
    data: { type: mongoose.Schema.Types.Mixed, default: {} }
}, { timestamps: true });
soloStatSchema.index({ playerId: 1, gameId: 1 }, { unique: true });
const SoloStat = mongoose.model('SoloStat', soloStatSchema);

// โจทย์ที่แต่ละคนเจอแล้ว (กันเจอคำ/สถานที่ซ้ำ) — ดู managers/contentMemory.js
const contentMemorySchema = new mongoose.Schema({
    playerId: { type: String, required: true, unique: true },
    seen: { type: mongoose.Schema.Types.Mixed, default: {} }
}, { timestamps: true, minimize: false });
const ContentMemory = mongoose.model('ContentMemory', contentMemorySchema);

// เศรษฐี 🪙 เหรียญทอง + เลเวลสกิล (สกุลแยกจากชิป) · awarded = gameId ที่ให้รางวัลไปแล้ว (กันให้ซ้ำหลังรีสตาร์ต)
const setthiGoldSchema = new mongoose.Schema({
    playerId: { type: String, required: true, unique: true, index: true },
    gold: { type: Number, default: 0 },
    skills: { type: mongoose.Schema.Types.Mixed, default: {} },
    loadout: { type: [String], default: [] },
    dayKey: { type: String, default: null },
    earnedToday: { type: Number, default: 0 },
    botEarnedToday: { type: Number, default: 0 },
    history: { type: Array, default: [] },
    awarded: { type: Array, default: [] }
}, { timestamps: true, minimize: false });
const SetthiGold = mongoose.model('SetthiGold', setthiGoldSchema);

// บันทึกกิจกรรมหลังบ้าน (แท็บ Logs) — เดิมอยู่แค่ใน memory หายทุก deploy
// TTL บน timestamp ลบของเก่ากว่า LOG_RETENTION_DAYS เอง · โควตาต่อถัง/ต่อห้อง ตัดเป็นรอบใน serverLogManager
const LOG_RETENTION_SECONDS = Math.round((Number(process.env.LOG_RETENTION_DAYS) > 0 ? Number(process.env.LOG_RETENTION_DAYS) : 7) * 86400);
const serverLogSchema = new mongoose.Schema({
    logId: { type: String, required: true },
    timestamp: { type: Date, required: true },
    category: { type: String, required: true },
    type: { type: String, default: 'info' },
    bucket: { type: String, required: true },
    important: { type: Boolean, default: false },
    bot: { type: Boolean, default: false },
    roomId: { type: String, default: null },
    roomName: { type: String, default: null },
    gameMode: { type: String, default: null },
    gameModeLabel: { type: String, default: null },
    message: { type: String, default: '' },
    meta: { type: mongoose.Schema.Types.Mixed, default: null }
}, { versionKey: false, minimize: false });
// logId เรียงตามเวลาอยู่แล้ว (เวลา + ลำดับ) — ใช้เรียง/แบ่งหน้าแทน timestamp
serverLogSchema.index({ logId: -1 }, { unique: true });
serverLogSchema.index({ timestamp: 1 }, { expireAfterSeconds: LOG_RETENTION_SECONDS });
serverLogSchema.index({ important: 1, logId: -1 });
serverLogSchema.index({ bucket: 1, logId: -1 });
serverLogSchema.index({ category: 1, logId: -1 });
serverLogSchema.index({ gameMode: 1, logId: -1 });
serverLogSchema.index({ roomId: 1, bucket: 1, bot: 1, logId: -1 });
const ServerLog = mongoose.model('ServerLog', serverLogSchema);

// Independent activity history: no TTL and no diagnostic-log quota.
const activityArchiveSchema = new mongoose.Schema({
    _id:{type:String},at:{type:Date,required:true},entry:{type:mongoose.Schema.Types.Mixed,required:true},
    dailyVersion:Number,dailyRebuild:Boolean,debug:Boolean,gameKey:String
},{versionKey:false,minimize:false});
activityArchiveSchema.index({at:-1,'entry.id':-1});
activityArchiveSchema.index({dailyVersion:1,at:-1,'entry.id':-1});
activityArchiveSchema.index({'entry.gameMode':1,at:-1,'entry.id':-1});
activityArchiveSchema.index({debug:1,gameKey:1});
activityArchiveSchema.index({gameKey:1});
const ActivityArchive=mongoose.model('ActivityArchive',activityArchiveSchema);
const activityDailySchema=new mongoose.Schema({
    _id:String,version:Number,day:String,mode:String,data:mongoose.Schema.Types.Mixed,checkpointIds:[String]
},{versionKey:false,minimize:false});
activityDailySchema.index({version:1,day:1,mode:1});
const ActivityDaily=mongoose.model('ActivityDaily',activityDailySchema);


// แชทโลก — ข้อความล่าสุด 200 + รายการคำ + คนที่โดนห้ามพิมพ์ เก็บเป็นเอกสารเดียว (ดู managers/worldChatManager.js)
const worldChatStateSchema = new mongoose.Schema({
    key: { type: String, required: true, unique: true, index: true },
    payload: { type: mongoose.Schema.Types.Mixed, required: true },
    updatedAt: { type: Date, default: Date.now }
}, { timestamps: true, minimize: false });
const WorldChatState = mongoose.model('WorldChatState', worldChatStateSchema);

// คลังคดี ปริศนาฆาตกรรม (AI + seed) — ดู managers/mysteryCaseManager.js
const mysteryCaseSchema = new mongoose.Schema({
    caseId: { type: String, required: true, unique: true, index: true },
    source: { type: String, default: 'ai' },
    status: { type: String, default: 'verified', index: true },
    case: { type: mongoose.Schema.Types.Mixed, default: {} },
    checks: { type: mongoose.Schema.Types.Mixed, default: {} },
    plays: { type: Number, default: 0 },
    reporters: { type: [String], default: [] }
}, { timestamps: true, minimize: false });
const MysteryCase = mongoose.model('MysteryCase', mysteryCaseSchema);

// บัญชีที่ลบไปแล้ว: _id = ลายนิ้วมือของรหัส · job = งานเก็บกวาดที่ยังไม่จบ — ดู managers/deletedPlayers.js
const deletedPlayerSchema = new mongoose.Schema({
    _id: String,
    deletedAt: { type: Date, required: true },
    job: { type: mongoose.Schema.Types.Mixed, default: null }
}, { versionKey: false, minimize: false });
const DeletedPlayer = mongoose.model('DeletedPlayer', deletedPlayerSchema);

module.exports = {
    DeletedPlayer,
    MysteryCase,
    WorldChatState,
    ActivityArchive,
    ActivityDaily,
    ServerLog,
    Player,
    PlayerStats,
    BannedPlayer,
    AdminMessageThread,
    RoomSnapshot,
    SeasonArchive,
    Wallet,
    SoloStat,
    ContentMemory,
    SetthiGold
};

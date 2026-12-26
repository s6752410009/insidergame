/**
 * INSIDER GAME - Multi-Room Version
 * Refactored to support Lobby + Multi-Room + Player Identity + Statistics
 * Original game logic preserved and wrapped with room system
 */

const express = require('express');
require('./managers/asyncRoutes'); // หน้าแบบ async ที่ทำไม่สำเร็จ ไปถึงตัวตอบ error ท้ายไฟล์นี้
const compression = require('compression');
const app = express();
if (process.env.APP_ENV === 'staging') app.use((req,res,next) => { res.setHeader('X-Robots-Tag','noindex, nofollow'); next(); });

var server = require('http').createServer(app),
    ent = require('ent'),
    session = require('express-session'),
    cookieParser = require('cookie-parser'),
    bodyParser = require('body-parser'),
    expressLayouts = require('express-ejs-layouts');

const { Server } = require('socket.io');
// เปิดเว็บเมื่อข้อมูลครบเท่านั้น (ดู docs/start-stop-and-saving.md)
const startup = require('./managers/startup');
const io = new Server(server, {
    // ยังไม่ใช่ตัวหลัก/กำลังปิด = ยังไม่รับสาย หน้าเว็บจะต่อใหม่เอง
    allowRequest: startup.socketGate,
    pingTimeout: 60000,        // 60 seconds ping timeout (default 20s)
    pingInterval: 25000,       // 25 seconds ping interval (default 25s)
    connectTimeout: 45000,     // 45 seconds connect timeout
    upgradeTimeout: 30000,     // 30 seconds upgrade timeout
    transports: ['websocket', 'polling'],
    allowUpgrades: true,
    perMessageDeflate: false,  // Disable for better mobile performance
    maxHttpBufferSize: 256 * 1024 // ใหญ่สุดที่ส่งกันจริงคือคำของห้อง ~20 KB (ค่าเดิมของ socket.io คือ 1 MB)
});

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const uuidv4 = crypto.randomUUID;
const packageJson = JSON.parse(fs.readFileSync(path.join(__dirname, 'package.json'), 'utf8'));
const APP_VERSION = packageJson.version || '0.0.0';
const PUBLIC_BASE_URL = process.env.PUBLIC_BASE_URL || 'https://insider-th.me';
const SESSION_SECRET = process.env.SESSION_SECRET || 'session-insider-secret';
if (!process.env.SESSION_SECRET && process.env.NODE_ENV === 'production') {
    // secret นี้ใช้เซ็น cookie ยืนยันตัวตน — ถ้าเป็นค่า default ใครก็ปลอม cookie เป็นคนอื่นได้
    console.error('⚠️  SESSION_SECRET is not set — identity cookies can be forged. Set a long random SESSION_SECRET.');
}
const SEO_PREVIEW_PLAYER_ID = '00000000-0000-4000-8000-000000000001';
const CRAWLER_USER_AGENT_REGEX = /(googlebot|bingbot|duckduckbot|slurp|baiduspider|yandexbot|facebookexternalhit|twitterbot|linkedinbot|applebot|petalbot|bytespider|gptbot|chatgpt-user|claudebot|anthropic-ai|ccbot|perplexitybot|amazonbot)/i;
// Import managers
const { connectDB } = require('./managers/database');
const serverLease = require('./managers/serverLease');
const { onSaveResult, setRehearsing, unsavedRows, within } = require('./managers/saveQueue');
const playerManager = require('./managers/playerManager');
const roomManager = require('./managers/roomManager');
const statsManager = require('./managers/statsManager');
const { compareWins, withRanks } = require('./managers/ranking');
const gameSettingsManager = require('./managers/gameSettingsManager');
const seasonManager = require('./managers/seasonManager');
const adminMessageManager = require('./managers/adminMessageManager');
const { getGameEngine, getAvailableGameModes, isPokerMode } = require('./games/engineRegistry');
const insiderEngine = require('./games/insiderEngine');
const endgame = require('./games/endgame');
const profileModes = require('./managers/profileModes');
const ejs = require('ejs');
const blackMarketBots = require('./games/blackMarketBots');
const { rankGuideForClient } = require('./games/pokerHands');
const walletManager = require('./managers/walletManager');
const googleAuth = require('./managers/googleAuth');
// ตัว render รูปผู้เล่นตัวเดียวกับฝั่งเบราว์เซอร์ (public/js/playerAvatar.js) — ใช้ใน EJS + payload
const PlayerAvatar = require('./public/js/playerAvatar');
const { avatarImageField } = PlayerAvatar;
const soloStats = require('./managers/soloStatsManager');
const setthiGold = require('./managers/setthiGoldManager');
const contentMemory = require('./managers/contentMemory');
const { quoteFromRoom } = require('./managers/displayText');
const deletedPlayers = require('./managers/deletedPlayers');
// สำรองข้อมูลทุกวันตอนตีห้า ลง <GAME_DATA_DIR>/backups (กู้คืน: scripts/restore-backup.js)
const backupManager = require('./managers/backupManager').createBackupManager();
const healthWatch = require('./managers/healthWatch').createHealthWatch({ backup: () => backupManager.status(), activity: () => activityArchive.completeFrom(), siteUrl: PUBLIC_BASE_URL });
onSaveResult((name, error) => healthWatch.report(name, error)); // อะไรบันทึกไม่ลง ขึ้นที่การ์ดสุขภาพ
const soloGames = require('./games/solo');
const { registerSeoGameRoutes } = require('./games/seoPages');
const { listSeoGames, getSeoGame, CATEGORIES: SEO_GAME_CATEGORIES } = require('./games/seoContent');
const { buildSitemapXml } = require('./games/sitemap');
const { releases, thaiDate } = require('./config/releases');

// เวอร์ชันโค้ดที่รันอยู่ — หน้าเว็บที่เปิดค้างจาก deploy ก่อนจะเทียบแล้วรีโหลดเอง
// (Render ตั้ง RENDER_GIT_COMMIT · Coolify ตั้ง SOURCE_COMMIT ให้ทุก deploy; รันในเครื่องใช้เวลาเปิดเซิร์ฟเวอร์แทน)
const BUILD_ID = String(process.env.RENDER_GIT_COMMIT || process.env.SOURCE_COMMIT || Date.now()).slice(0, 12);

app.locals.appVersion = APP_VERSION;
app.locals.releases = releases;
app.locals.releaseDate = thaiDate;

// Load settings (including admin password)
const settings = JSON.parse(fs.readFileSync('./settings.json', 'utf8'));
// รหัสแอดมินจริงมาจากค่าบนเซิร์ฟเวอร์ (ADMIN_PASSWORD) เท่านั้น — repo เป็นสาธารณะ settings.json จึงเป็นแค่รหัสทดสอบในเครื่อง
// production ที่ไม่ได้ตั้ง ADMIN_PASSWORD = ปิดล็อกอินแอดมิน (ไม่ใช้รหัสจาก repo / admin123)
const ADMIN_PASSWORD = process.env.ADMIN_PASSWORD
    || (process.env.NODE_ENV === 'production' ? null : (settings.adminPassword || 'admin123'));
if (!ADMIN_PASSWORD) console.warn('⚠️ ADMIN_PASSWORD ไม่ได้ตั้ง — ปิดล็อกอินหน้าแอดมิน');
const ALLOW_LEGACY_SOCKET_IDENTITY = process.env.ALLOW_LEGACY_SOCKET_IDENTITY === '1';

// Constants from roomManager
const gameMasterRole = roomManager.gameMasterRole;
const traitorRole = roomManager.traitorRole;
const defaultRole = roomManager.defaultRole;

let nextMessageId = 1; // สำหรับสร้าง ID ข้อความที่ไม่ซ้ำกัน
// ใส่เวลาบูตนำหน้า: ตัวนับเริ่ม 1 ใหม่ทุกครั้งที่รีสตาร์ต แต่แชทเก่าถูกโหลดกลับจาก snapshot → id ห้ามชนของเก่า
const MESSAGE_ID_PREFIX = `msg-${Date.now().toString(36)}-`;

// เก็บ mapping ระหว่าง socket.id กับ roomId (สำหรับ lookup เร็ว)
const socketRoomMap = new Map(); // Key: socket.id, Value: roomId

// เก็บ countdown intervals ต่อห้อง (Key: roomId, Value: interval)
const roomCountdowns = new Map();

// เก็บ timeout สำหรับ phase อัตโนมัติของ Werewolf
const werewolfPhaseTimeouts = new Map();

// เก็บ timeout ช่วงคั่นก่อน broadcast phase ถัดไปของ Werewolf
const werewolfTransitionTimeouts = new Map();
// บอทหมาป่า (games/werewolfBots.js) — นาฬิกาตัดสินใจของบอทแยกจากนาฬิกาเฟส
const werewolfBots = require('./games/werewolfBots');
const werewolfBotTimeouts = new Map();
const werewolfBotAddInFlight = new Set();

// เก็บ timeout สำหรับ phase อัตโนมัติของ Black Market
const blackMarketPhaseTimeouts = new Map();

// เก็บ timeout สำหรับ phase อัตโนมัติของ Spyfall
const spyfallPhaseTimeouts = new Map();
const undercoverPhaseTimeouts = new Map();
const coupPhaseTimeouts = new Map();
const coupBots = require('./games/coupBots');
const coupBotTimeouts = new Map();
const coupBotAddInFlight = new Set();
const avalonPhaseTimeouts = new Map();
const liarPhaseTimeouts = new Map();
const pokerPhaseTimeouts = new Map();
const pokerBotTimeouts = new Map();
const pokerBotAddInFlight = new Set();
const pokdengRuntime = require('./games/pokdengRuntime')(() => ({ io, roomManager, statsManager, addServerLog, reportGameError, buildRoomUpdatePayload, notifyGameEndAfterRecord, scheduleFinishedGameReturnToLobby }));
const codenamesRuntime = require('./games/codenamesRuntime')(() => ({ io, roomManager, statsManager, addServerLog, reportGameError, buildRoomUpdatePayload, notifyGameEndAfterRecord, scheduleFinishedGameReturnToLobby }));
const wavelengthRuntime = require('./games/wavelengthRuntime')(() => ({ io, roomManager, statsManager, addServerLog, reportGameError, buildRoomUpdatePayload, notifyGameEndAfterRecord, scheduleFinishedGameReturnToLobby }));
const partyRuntime = require('./games/partyRuntime')(() => ({ io, roomManager, statsManager, addServerLog, reportGameError, buildRoomUpdatePayload, notifyGameEndAfterRecord, scheduleFinishedGameReturnToLobby }));
const partyBotKit = require('./games/partyBotKit');
const mysteryCaseManager = require('./managers/mysteryCaseManager');
const mysteryRuntime = require('./games/mysteryRuntime')(() => ({ io, roomManager, statsManager, addServerLog, reportGameError, buildRoomUpdatePayload, notifyGameEndAfterRecord, scheduleFinishedGameReturnToLobby, caseManager: mysteryCaseManager }));
const drawguessRuntime = require('./games/drawguessRuntime')(() => ({ io, roomManager, statsManager, addServerLog, reportGameError, buildRoomUpdatePayload, notifyGameEndAfterRecord, scheduleFinishedGameReturnToLobby, filterText: text => gameSettingsManager.filterProfanity(text) }));
const slaveDebug = require('./games/slaveDebug');
const slaveRuntime = require('./games/slaveRuntime')(() => ({ io, roomManager, statsManager, addServerLog, reportGameError, buildRoomUpdatePayload, notifyGameEndAfterRecord, logGameStartFromRoom }));
const colorcardsRuntime = require('./games/colorcardsRuntime')(() => ({ io, roomManager, statsManager, addServerLog, reportGameError, buildRoomUpdatePayload, notifyGameEndAfterRecord, scheduleFinishedGameReturnToLobby }));
const setthiRuntime = require('./games/setthiRuntime')(() => ({ io, roomManager, statsManager, addServerLog, reportGameError, buildRoomUpdatePayload, notifyGameEndAfterRecord, scheduleFinishedGameReturnToLobby, isSiteAdminPlayer, setthiGold }));
// โต๊ะเต๋า: ไฮโล (hilo) + น้ำเต้าปูปลา (fishprawncrab) ใช้ runtime เดียว
const diceRuntime = require('./games/diceTableRuntime')(() => ({ io, roomManager, statsManager, addServerLog, reportGameError, buildRoomUpdatePayload, notifyGameEndAfterRecord, scheduleFinishedGameReturnToLobby, isSiteAdminPlayer }));
// ดัมมี่ (dummy) — runtime แบบเดียวกับโต๊ะเต๋า (นาฬิกาต่อตา · บอท · กู้หลังรีสตาร์ต · สถิติกันนับซ้ำ)
const dummyRuntime = require('./games/dummyRuntime')(() => ({ io, roomManager, statsManager, addServerLog, reportGameError, buildRoomUpdatePayload, notifyGameEndAfterRecord, scheduleFinishedGameReturnToLobby, isSiteAdminPlayer }));
// เต๋าโกหก (liardice) — runtime แบบเดียวกับดัมมี่ (นาฬิกาต่อตา · ช่วงเปิดถ้วย · บอท · กู้หลังรีสตาร์ต · สถิติกันนับซ้ำ)
const liarDiceRuntime = require('./games/liarDiceRuntime')(() => ({ io, roomManager, statsManager, addServerLog, reportGameError, buildRoomUpdatePayload, notifyGameEndAfterRecord, scheduleFinishedGameReturnToLobby, isSiteAdminPlayer }));
const spyfallReturnTimeouts = new Map();
// Spyfall: เวลาให้อ่านเฉลยก่อนพากลับห้องรอ (เดิม 3 วิ อ่านไม่ทัน) + นับถอยหลังอีก 5 วิ
const SPYFALL_RETURN_DELAY_MS = Number(process.env.SPYFALL_RETURN_DELAY_MS) || 20000;
const SPYFALL_RETURN_COUNTDOWN_MS = 5000;
// พักดูเฉลย/คะแนนก่อนเริ่มรอบถัดไปของแมตช์ (หัวห้องกดเริ่มเร็วกว่านี้ได้)
const SPYFALL_NEXT_ROUND_MS = Number(process.env.SPYFALL_NEXT_ROUND_MS) || 25000;
const insiderVoteTimeouts = new Map();
const insiderReturnTimeouts = new Map();
const finishedReturnTimeouts = new Map();
const INSIDER_VOTE1_MS = 15000;
const INSIDER_VOTE2_MS = 15000;
const INSIDER_TIEBREAK_MS = 15000;
// หน้าผลมีเฉลยบท + คำลับ + เหตุผลแพ้ชนะ — 5 วิอ่านไม่ทัน (มีปุ่มกลับห้องเลย/เล่นอีกรอบให้กดก่อนได้)
const INSIDER_RETURN_MS = 15000;
const FINISHED_RETURN_MS = Math.max(1000, Number(process.env.FINISHED_RETURN_MS) || 10000); // env override is for browser tests only

// เก็บ timeout สำหรับ disconnect notification (Key: playerId, Value: timeout)
const disconnectTimeouts = new Map();

// เก็บ socket IDs ที่ authenticated เป็น admin (Key: socket.id, Value: true)
const adminSockets = new Set();

// เก็บ admin tokens ชั่วคราวสำหรับหน้า dashboard
const adminTokens = new Map();

const rateLimit = require('./managers/rateLimit');
const MINUTE_MS = 60 * 1000;

// บันทึกกิจกรรมหลังบ้าน — แยกโควตาต่อประเภท เก็บถาวร (Mongo หรือไฟล์) ดู managers/serverLogManager.js
const serverLogStore = require('./managers/serverLogManager');
const adminQueries = require('./managers/adminQueries');
const activityArchive = require('./managers/activityArchive').createActivityArchive({ resolvePlayer:id=>playerManager.getPlayer(id) });
serverLogStore.setEntrySink(entry=>activityArchive.add(entry));
const activityTrim = require('./managers/activityTrim').createActivityTrim({ archive: activityArchive, onResult: error => healthWatch.report('trim', error) });
const adminAnalytics = require('./managers/adminAnalytics').createAdminAnalytics(activityArchive);
const { profileFields } = require('./managers/activityIdentity');
// แชทโลก — ที่เก็บ + กติกา + socket (ดู managers/worldChat*.js)
const worldChatStore = require('./managers/worldChatManager');
const { createWorldChatService } = require('./managers/worldChatService');
const { createWorldChatHub } = require('./managers/worldChatSocket');

const ROOM_OFFLINE_GRACE_MS = 10 * 60 * 1000;
const ROOM_SWEEP_INTERVAL_MS = Number(process.env.ROOM_SWEEP_INTERVAL_MS) || 60 * 1000;
const WEREWOLF_PHASE_TRANSITION_DELAY_MS = 2600;
const WEREWOLF_MORNING_RECAP_BUFFER_MS = 14000;

// สร้าง admin token
function generateAdminToken() {
    const crypto = require('crypto');
    const token = crypto.randomBytes(32).toString('hex');
    adminTokens.set(token, { createdAt: Date.now() });
    // ลบ token หลัง 60 วินาที (ป้องกัน token leak)
    setTimeout(() => adminTokens.delete(token), 60000);
    return token;
}

function emitAdminInboxUpdate(payload = {}) {
    const update = {
        ...payload,
        unreadCount: adminMessageManager.getUnreadAdminCount()
    };
    adminSockets.forEach(socketId => io.to(socketId).emit('adminInboxUpdate', update));
}

function normalizeSupportBody(value) {
    return String(value || '').replace(/\r\n/g, '\n').trim();
}

function safeJsonForScript(value) {
    return JSON.stringify(value)
        .replace(/</g, '\\u003c')
        .replace(/>/g, '\\u003e')
        .replace(/&/g, '\\u0026')
        .replace(/\u2028/g, '\\u2028')
        .replace(/\u2029/g, '\\u2029');
}

function requireAdminSession(req, res, next) {
    if (!req.session?.isAdmin) {
        return res.status(401).json({ success: false, error: 'Unauthorized' });
    }
    next();
}

/** กล่องข้อความเป็นของบัญชีที่ล็อกอินอยู่เท่านั้น */
function resolveSupportPlayerId(req) {
    const requestedId = String(req.query?.playerId || req.body?.playerId || '');
    const playerId = getTrustedPlayerId(req);
    return playerId && (!requestedId || requestedId === playerId) ? playerId : null;
}

function buildCanonicalUrl(pathname = '/') {
    return new URL(pathname, PUBLIC_BASE_URL).toString();
}

function isCrawlerRequest(req) {
    const userAgent = String(req.get('user-agent') || '');
    return CRAWLER_USER_AGENT_REGEX.test(userAgent);
}

function isIndexablePublicPath(pathname = '/') {
    if (pathname === '/' || pathname === '/rooms' || pathname === '/how-to-play' || pathname === '/solo') return true;
    // เกมเล่นคนเดียว /solo/<id> ที่มีอยู่จริง (อยู่ใน sitemap) — บอทค้นหาต้องได้หน้าเกมจริง ไม่ใช่หน้า bootstrap
    const soloMatch = /^\/solo\/([a-z0-9_-]+)$/i.exec(pathname);
    return Boolean(soloMatch && soloGames.getSoloGame(soloMatch[1]));
}

function shouldUseSeoPreview(req) {
    return isCrawlerRequest(req) && isIndexablePublicPath(req.path || '/');
}

function buildStructuredData(pathname, canonicalUrl) {
    if (pathname === '/') {
        const games = listSeoGames();
        return [
            {
                '@context': 'https://schema.org',
                '@type': 'WebSite',
                name: 'Insider Game Thailand',
                alternateName: ['insider-th.me', 'เกมปาร์ตี้ออนไลน์ เล่นกับเพื่อนฟรี'],
                url: buildCanonicalUrl('/'),
                inLanguage: 'th',
                description: 'เว็บรวมเกมปาร์ตี้ออนไลน์ภาษาไทย เล่นกับเพื่อนฟรีบนมือถือและคอม ไม่ต้องติดตั้งแอป'
            },
            {
                '@context': 'https://schema.org',
                '@type': 'WebApplication',
                name: 'Insider Game Thailand',
                url: canonicalUrl,
                applicationCategory: 'GameApplication',
                operatingSystem: 'Web Browser',
                inLanguage: 'th',
                browserRequirements: 'Requires JavaScript. Works on modern mobile and desktop browsers.',
                offers: {
                    '@type': 'Offer',
                    price: '0',
                    priceCurrency: 'THB'
                },
                featureList: games.map(game => `เล่น ${game.name} ออนไลน์`),
                description: 'แพลตฟอร์มเกมปาร์ตี้บนเว็บ สร้างห้องแล้วส่งลิงก์ให้เพื่อน เล่น Werewolf, Coup, Avalon, Codenames, ป๊อกเด้ง, เศรษฐี และอีกหลายเกม'
            },
            {
                '@context': 'https://schema.org',
                '@type': 'ItemList',
                name: 'เกมทั้งหมด',
                itemListElement: games.map((game, index) => ({
                    '@type': 'ListItem',
                    position: index + 1,
                    name: game.name,
                    url: buildCanonicalUrl(game.path)
                }))
            }
        ];
    }

    if (pathname === '/rooms') {
        return [
            {
                '@context': 'https://schema.org',
                '@type': 'CollectionPage',
                name: 'ห้องเกมออนไลน์ สร้างห้องเล่นกับเพื่อน',
                url: canonicalUrl,
                isPartOf: buildCanonicalUrl('/'),
                inLanguage: 'th',
                description: 'หน้ารวมห้องเกม สร้างห้องใหม่หรือเข้าห้องเพื่อน เล่นเกมปาร์ตี้ออนไลน์ทุกเกมของเว็บ'
            }
        ];
    }

    if (pathname === '/how-to-play') {
        return [
            {
                '@context': 'https://schema.org',
                '@type': 'Article',
                headline: 'วิธีเล่นทุกเกม: Werewolf, Coup, Avalon, ป๊อกเด้ง, เศรษฐี และอีกมาก',
                description: 'คู่มือวิธีเล่นทุกเกมของ Insider Game Thailand พร้อมเงื่อนไขการชนะ ภาพการ์ด และวิธีเริ่มเกมกับเพื่อน',
                inLanguage: 'th',
                url: canonicalUrl,
                mainEntityOfPage: canonicalUrl,
                publisher: {
                    '@type': 'Organization',
                    name: 'Insider Game Thailand',
                    url: buildCanonicalUrl('/')
                }
            },
            {
                '@context': 'https://schema.org',
                '@type': 'FAQPage',
                mainEntity: [
                    {
                        '@type': 'Question',
                        name: 'Insider เล่นยังไง?',
                        acceptedAnswer: {
                            '@type': 'Answer',
                            text: 'ผู้เล่นช่วยกันถามคำถามเพื่อทายคำ โดยคนตอบบอกได้แค่ใช่ ไม่ใช่ หรือไม่รู้ หลังทายคำถูกต้องต้องโหวตจับคนแอบรู้คำให้เจอ'
                        }
                    },
                    {
                        '@type': 'Question',
                        name: 'Werewolf ชนะยังไง?',
                        acceptedAnswer: {
                            '@type': 'Answer',
                            text: 'ชาวบ้านชนะเมื่อกำจัดหมาป่าหมด ส่วนหมาป่าชนะเมื่อจำนวนหมาป่าไม่น้อยกว่าผู้เล่นฝ่ายอื่นที่ยังรอดอยู่'
                        }
                    },
                    {
                        '@type': 'Question',
                        name: 'Black Market เหมาะกับใคร?',
                        acceptedAnswer: {
                            '@type': 'Answer',
                            text: 'เหมาะกับวงที่อยากได้เกมหักเหลี่ยมต่อรองมากกว่าการโกหกตรง ๆ โดยแต่ละบทจะเน้นการแลกข้อมูล การบลัฟ และการหาผลประโยชน์ในโต๊ะเดียวกัน'
                        }
                    }
                ]
            }
        ];
    }

    return null;
}

function buildSeoMetadata(req) {
    const pathname = req.path || '/';
    const canonicalUrl = buildCanonicalUrl(pathname);
    // ภาพแชร์รวมของเว็บ 1200×630 (scripts/build-og-images.js)
    const defaultImage = buildCanonicalUrl('/static/og/home.jpg');
    const isIndexable = isIndexablePublicPath(pathname);
    const modeCount = getAvailableGameModes().length;
    const pageMap = {
        '/': {
            title: 'เกมปาร์ตี้ออนไลน์ เล่นกับเพื่อนฟรี | Werewolf Coup ป๊อกเด้ง',
            description: `รวม ${modeCount} เกมปาร์ตี้ออนไลน์ภาษาไทย เล่นกับเพื่อนฟรี Werewolf, Insider, Coup, Avalon, Codenames, ป๊อกเด้ง, เศรษฐี และเกมเล่นคนเดียว ไม่ต้องโหลดแอป`,
            keywords: 'เกมเล่นกับเพื่อนออนไลน์, เกมปาร์ตี้ออนไลน์, werewolf ออนไลน์ ภาษาไทย, coup เกมออนไลน์, avalon ออนไลน์, codenames ภาษาไทย, ป๊อกเด้งออนไลน์, เกมเศรษฐีออนไลน์, insider เกมออนไลน์, เกมวงเหล้า, เกมเล่นกับเพื่อนฟรี'
        },
        '/rooms': {
            title: `ห้องเกมออนไลน์ สร้างห้องเล่นกับเพื่อน | ${modeCount} เกมปาร์ตี้ฟรี`,
            description: `สร้างห้องหรือเข้าห้องเพื่อน เล่น ${modeCount} เกมปาร์ตี้ออนไลน์ฟรี Werewolf, Coup, Avalon, Codenames, ป๊อกเด้ง, ไพ่ทิ้งสี, เศรษฐี ส่งลิงก์ชวนเพื่อนได้ทันที`,
            keywords: 'สร้างห้องเกมออนไลน์, เกมเล่นกับเพื่อนออนไลน์, ห้อง werewolf, ห้อง coup, ห้องป๊อกเด้ง, เกมปาร์ตี้หลายคน'
        },
        '/how-to-play': {
            title: 'วิธีเล่นทุกเกม กติกา Werewolf Coup Avalon ป๊อกเด้ง เศรษฐี',
            description: 'วิธีเล่นและกติกาครบทุกเกม Insider, Werewolf, Spyfall, Avalon, Coup, ไพ่โกหก, ป๊อกเด้ง, ไพ่ทิ้งสี, Codenames, Wavelength, วาดแล้วทาย, เศรษฐี พร้อมภาพการ์ด',
            keywords: 'วิธีเล่น werewolf, กติกา coup, วิธีเล่น avalon, วิธีเล่นป๊อกเด้ง, วิธีเล่น codenames, วิธีเล่น spyfall, กติกาเกมเศรษฐี, วิธีเล่นไพ่โกหก, วิธีเล่น insider'
        }
    };

    const soloMatch = /^\/solo\/([a-z0-9_-]+)$/i.exec(pathname);
    const soloSeo = soloMatch ? getSeoGame(soloMatch[1]) : null;
    if (pathname === '/solo') {
        pageMap['/solo'] = {
            title: 'เกมเล่นคนเดียวออนไลน์ฟรี ทายคำรายวัน โซลิแทร์ ป๊อกเด้ง',
            description: 'ไม่มีเพื่อนออนไลน์ก็เล่นได้ เกมเล่นคนเดียวฟรีบนเว็บ ทายคำรายวันภาษาไทย จับคู่การ์ดความจำ ไพ่โซลิแทร์ และป๊อกเด้งท้าเจ้ามือ พร้อมตารางอันดับ',
            keywords: 'เกมเล่นคนเดียว, เกมทายคำรายวัน, โซลิแทร์ ออนไลน์, ป๊อกเด้ง เล่นคนเดียว, เกมจับคู่การ์ด'
        };
    } else if (soloSeo && soloSeo.solo && soloGames.getSoloGame(soloSeo.id)) {
        pageMap[pathname] = {
            title: `${soloSeo.name} — เล่นเลย | เกมเล่นคนเดียวฟรี`,
            description: soloSeo.description,
            keywords: soloSeo.keywords.join(', '),
            ogImage: buildCanonicalUrl(soloSeo.ogImage)
        };
    }

    const page = pageMap[pathname] || {
        title: 'Insider Game Thailand',
        description: 'เว็บเกมปาร์ตี้ออนไลน์สำหรับเล่นกับเพื่อน',
        keywords: 'insider game, werewolf online, party game'
    };

    if (!isIndexable) {
        if (pathname.startsWith('/game/')) {
            page.title = 'Game Room | Insider Game Thailand';
            page.description = 'หน้าห้องเกมแบบเรียลไทม์สำหรับผู้เล่นที่อยู่ในห้อง';
        } else if (pathname.startsWith('/room/')) {
            page.title = 'Room Lobby | Insider Game Thailand';
            page.description = 'หน้าล็อบบี้ของห้องเกมสำหรับผู้เล่นที่เข้าร่วมแล้ว';
        } else if (pathname === '/settings') {
            page.title = 'Settings | Insider Game Thailand';
            page.description = 'หน้าตั้งค่าส่วนตัวของผู้เล่น';
        } else if (pathname === '/profile') {
            page.title = 'Profile | Insider Game Thailand';
            page.description = 'หน้าโปรไฟล์และสถิติของผู้เล่น';
        }
    }

    return {
        title: page.title,
        description: page.description,
        keywords: page.keywords,
        canonical: canonicalUrl,
        robots: isIndexable ? 'index, follow, max-image-preview:large, max-snippet:-1, max-video-preview:-1' : 'noindex, nofollow',
        ogType: 'website',
        ogTitle: page.title,
        ogDescription: page.description,
        ogImage: page.ogImage || defaultImage,
        ogImageAlt: 'เกมปาร์ตี้ออนไลน์ เล่นกับเพื่อนฟรี — insider-th.me',
        ogImageWidth: 1200,
        ogImageHeight: 630,
        twitterCard: 'summary_large_image',
        twitterTitle: page.title,
        twitterDescription: page.description,
        twitterImage: page.ogImage || defaultImage,
        siteName: 'Insider Game Thailand',
        structuredData: buildStructuredData(pathname, canonicalUrl)
    };
}

// ==================== GAME LOGIC HELPER FUNCTIONS ====================
// Refactored to work with gameState instead of global game

/**
 * Reset game state for a room
 */
function resetGame(gameState) {
    gameState.players.forEach(function(player) {
        player.role = defaultRole;
        player.vote1 = null;
        player.vote2 = null;
        player.nbVote2 = 0;
        player.isGhost = false;
    });

    gameState.word = '';
    gameState.countdown = null;
    gameState.answeredQuestionIds = [];
    gameState.roundLogged = false;
    gameState.resultVote1 = null;
    gameState.resultVote2 = null;
    gameState.status = '';
    gameState.statsRecorded = false;
    gameState.rosterSnapshot = null;
    gameState.countdownEndsAt = null;
    gameState.questionSeconds = null;
    gameState.guesserId = null;
    gameState.guesserName = null;
    gameState.discussionEndsAt = null;
    gameState.discussionSeconds = null;
    gameState.vote1EndsAt = null;
    gameState.vote2EndsAt = null;
    gameState.tiebreak = null;
    gameState.tiebreakAsked = false;
    gameState.tiebreakPick = null;
}

/**
 * Shuffle array
 */
function shuffle(array) {
    let ctr = array.length;
    let temp;
    let index;

    while (ctr > 0) {
        index = Math.floor(Math.random() * ctr);
        ctr--;
        temp = array[ctr];
        array[ctr] = array[index];
        array[index] = temp;
    }

    return array;
}

/**
 * Compare players for sorting
 */
function comparePlayer(a, b) {
    if (a.isGhost) {
        return 1; 
    } else if (b.isGhost) {
        return -1;
    } else if (a.name > b.name) {
        return 1;
    } else if (a.name < b.name) {
        return -1;
    }
    return 0;
}

/**
 * Set role for a player (helper for randomRoles)
 */
function setRole(players, role) {
    players.some(function(player) {
        if(player.role === defaultRole) {
            player.role = role;
            return true;
        }
    });
}

/**
 * Add ghost player to game
 */
function addGhostPlayerToGame(players) {
    const defaultPlayers = players.filter(player => player.role === defaultRole);
    if (defaultPlayers.length > 0) {
        const ghostIndex = players.indexOf(defaultPlayers[Math.floor(Math.random() * defaultPlayers.length)]);
        players[ghostIndex].isGhost = true;
        console.log(`No Traitor in this game. ${players[ghostIndex].name} is the Ghost Player.`);
    }
    return players;
}

/**
 * Random roles for players
 */
function randomRoles(gameState, settings) {
    resetGame(gameState);
    
    let players = [...gameState.players]; // Copy array
    players = shuffle(players);

    // แจกบทสำคัญ (GM/จอมบงการ) เฉพาะคนที่ออนไลน์ — คนหลุด (grace reconnect) เป็นพลเมืองธรรมดา
    let online = players.filter(player => !!player.socketId);
    if (online.length < 2) online = players;
    
    // สุ่มผู้ดำเนินเกม
    online[Math.floor(Math.random() * online.length)].role = gameMasterRole;

    // คำนวณจำนวนจอมบงการ
    const actualPlayersCount = online.length - 1; // ลบ GM ออก
    let numTraitors = 1;

    // ใช้ setting dualTraitorMode แทนการคำนวณอัตโนมัติ
    // ต้องมีผู้เล่น 5+ คน (ไม่รวม GM = 4+) ถึงจะเปิดโหมด 2 จอมบงการได้
    if (settings.dualTraitorMode && actualPlayersCount >= 4) {
        numTraitors = 2;
    }

    let hasTraitorInThisRound = true;
    if (settings.traitorOptional && Math.random() < 0.01) {
        hasTraitorInThisRound = false;
        numTraitors = 0;
    }

    if (hasTraitorInThisRound) {
        for (let i = 0; i < numTraitors; i++) {
            setRole(online, traitorRole);
        }
    } else {
        addGhostPlayerToGame(players);
    }

    players = shuffle(players);
    players.sort(comparePlayer);
    
    // Update gameState
    gameState.players = players;
    // roster ตอนแจกบท — ใช้คิดสถิติคนที่ออกกลางเกม (จอมบงการหนี = แพ้)
    gameState.rosterSnapshot = players.map(player => ({
        playerId: player.playerId,
        name: player.name,
        role: player.role,
        isGhost: !!player.isGhost
    }));
    return players;
}

/**
 * Get random word
 */
function getWord(data) {
    if (Array.isArray(data) && data.length) {
        return data[Math.floor(Math.random() * data.length)];
    }
    return gameSettingsManager.getRandomInsiderWord();
}

/** คำ Insider ที่วงนี้ยังไม่เคยเจอ (จำข้ามห้อง) */
function pickInsiderWord(room, exclude = []) {
    let pool = getInsiderWordPool();
    if (!pool.length) return getWord(pool);
    // ผู้ดำเนินเกมเป็นบอท: สุ่มเฉพาะคำที่บอทรู้หมวด (ตอบคำถามได้จริง) — ไม่งั้นบอทได้แต่ตอบ "ไม่แน่ใจ"
    const master = (room?.gameState?.players || []).find(p => p.role === gameMasterRole);
    if (master && partyBotKit.isBotId(master.playerId)) {
        const answerable = pool.filter(word => require('./games/insiderBots').botMasterCanAnswer(word));
        if (answerable.length >= 20) pool = answerable;
    }
    return contentMemory.pick('insider', pool, contentMemory.playersIn(room), { exclude });
}

function getInsiderWordPool() {
    return gameSettingsManager.getInsiderWordPool();
}

function isPlayerBanEnforced(playerId) {
    if (!gameSettingsManager.isBanSystemEnabled()) {
        return false;
    }
    return playerManager.isPlayerBanned(playerId);
}

function isPlayerApproved(playerId) {
    if (!gameSettingsManager.isApprovalRequired()) {
        return true;
    }
    const player = playerManager.getPlayer(playerId);
    return Boolean(player && (player.isSiteAdmin || player.approved !== false));
}

/** เหตุผลที่คนนี้ยังสร้างหรือเข้าห้องไม่ได้ (null = ได้) */
function whyNoRooms(playerId) {
    if (isPlayerBanEnforced(playerId)) return 'บัญชีนี้ถูกแบนอยู่';
    if (!isPlayerApproved(playerId)) return 'บัญชีของคุณยังไม่ได้รับอนุมัติจาก Admin';
    return null;
}

/** เหตุผลที่คนนี้ยังสร้างห้องใหม่ไม่ได้ (null = ได้) */
function whyNoNewRoom(playerId, address) {
    const refusal = whyNoRooms(playerId);
    if (refusal) return refusal;
    const within = rateLimit.allow(`createRoom:${playerId}`, 30, MINUTE_MS) && allowAddress('createRoom', address, 300, 10 * MINUTE_MS);
    return within ? null : 'สร้างห้องถี่เกินไป รอสักครู่แล้วลองใหม่';
}

/**
 * ส่งรายชื่อห้องให้ทุกคนที่เปิดเว็บอยู่: ส่งทันที แล้วถ้ามีเปลี่ยนอีกภายในวินาทีนั้น รวบไปส่งทีเดียวตอนครบวินาที
 * (ห้องเปลี่ยนรัวแค่ไหน แต่ละคนก็ได้ไม่เกินวินาทีละครั้ง และครั้งสุดท้ายเป็นข้อมูลล่าสุดเสมอ)
 */
let roomListTimer = null;
let roomListChanged = false;
function broadcastRoomList() {
    if (roomListTimer) {
        roomListChanged = true;
        return;
    }
    io.emit('roomListUpdate', roomManager.getAllRooms());
    roomListTimer = setTimeout(() => {
        roomListTimer = null;
        if (!roomListChanged) return;
        roomListChanged = false;
        broadcastRoomList();
    }, 1000);
}

function emitInsiderRoleState(room, targetSocketId = null, targetPlayerId = null) {
    if (!targetSocketId) insiderBots.schedule(room);
    const numTraitors = room.gameState.players.filter(player => player.role === traitorRole).length;
    const master = getInsiderMaster(room.gameState);
    const send = (socketId, playerId) => {
        const player = room.gameState.players.find(candidate => candidate.playerId === playerId);
        if (!socketId || !player) return;
        io.to(socketId).emit('newRole', {
            role: player.role,
            isGhost: !!player.isGhost,
            status: room.gameState.status,
            dualTraitorMode: !!room.settings.dualTraitorMode,
            numTraitors,
            // R2: ผู้ดำเนินเกมเปิดเผยตัว (คนอื่นรู้ว่าต้องถามใคร) — จอมบงการยังลับ
            masterName: master ? master.name : null,
            masterId: master ? master.playerId : null
        });
    };

    if (targetSocketId && targetPlayerId) {
        send(targetSocketId, targetPlayerId);
        return;
    }
    room.players.forEach(player => send(player.socketId, player.playerId));
}

function emitInsiderWordState(room, targetSocketId = null, targetPlayerId = null) {
    if (!targetSocketId) insiderBots.schedule(room);
    const send = (socketId, playerId) => {
        const player = room.gameState.players.find(candidate => candidate.playerId === playerId);
        if (!socketId || !player) return;
        const canSeeWord = player.role === gameMasterRole || player.role === traitorRole;
        io.to(socketId).emit('revealWord', {
            role: player.role,
            word: canSeeWord ? room.gameState.word : null
        });
    };

    if (targetSocketId && targetPlayerId) {
        send(targetSocketId, targetPlayerId);
        return;
    }
    room.players.forEach(player => send(player.socketId, player.playerId));
}

/**
 * Advance an Insider game from discussion into the traitor vote (vote2).
 * Shared by the admin "stop timer" action and the discussion timeout so the
 * game never stalls if the admin is gone. Reuses the live displayVote2 flow.
 */
function clearInsiderVoteTimer(roomId) {
    const timeoutId = insiderVoteTimeouts.get(roomId);
    if (timeoutId) {
        clearTimeout(timeoutId);
        insiderVoteTimeouts.delete(roomId);
    }
}

function clearInsiderReturnTimer(roomId) {
    const timeoutId = insiderReturnTimeouts.get(roomId);
    if (timeoutId) {
        clearTimeout(timeoutId);
        insiderReturnTimeouts.delete(roomId);
    }
}

function isFinishedTableReturnMode(gameMode) {
    if (gameMode === 'pokdeng') return true;
    if (gameMode === 'codenames') return true;
    if (gameMode === 'wavelength') return true;
    if (gameMode === 'party') return true;
    if (gameMode === 'mystery') return true;
    if (diceRuntime.isMode(gameMode)) return true;
    if (dummyRuntime.isMode(gameMode)) return true;
    if (liarDiceRuntime.isMode(gameMode)) return true;
    if (gameMode === 'drawguess') return true;
    if (gameMode === 'colorcards') return true;
    if (gameMode === 'setthi') return true;
    if (gameMode === 'avalon') return true;
    return gameMode === 'liar' || gameMode === 'coup' || gameMode === 'poker5' || gameMode === 'poker4';
}

function clearFinishedReturnTimer(roomId) {
    const timeoutId = finishedReturnTimeouts.get(roomId);
    if (timeoutId) {
        clearTimeout(timeoutId);
        finishedReturnTimeouts.delete(roomId);
    }
    const room = roomManager.getRoom(roomId);
    if (room?.gameState) {
        room.gameState.returnLobbyEndsAt = null;
    }
}

function returnFinishedGameToLobby(roomId) {
    clearFinishedReturnTimer(roomId);
    const room = roomManager.getRoom(roomId);
    if (!room || !isFinishedTableReturnMode(room.settings?.gameMode)) {
        return false;
    }
    if (!roomManager.isRoomGameFinished(room) && room.gameState?.phase !== 'finished') {
        return false;
    }

    clearLiarPhaseTimer(roomId);
    clearCoupPhaseTimer(roomId);
    clearAvalonPhaseTimer(roomId);
    clearPokerPhaseTimer(roomId);
    clearPokerBotTimer(roomId);
    pokdengRuntime.clearTimers(roomId);
    codenamesRuntime.clearTimers(roomId);
    wavelengthRuntime.clearTimers(roomId);
    partyRuntime.clearTimers(roomId);
    mysteryRuntime.clearTimers(roomId);
    diceRuntime.clearTimers(roomId);
    dummyRuntime.clearTimers(roomId);
    liarDiceRuntime.clearTimers(roomId);
    drawguessRuntime.clearTimers(roomId);
    colorcardsRuntime.clearTimers(roomId);
    slaveRuntime.clearTimers(roomId);
    setthiRuntime.clearTimers(roomId);
    roomManager.resetRoomGame(roomId);
    const refreshedRoom = roomManager.getRoom(roomId);
    io.to(roomId).emit('redirectToLobby', { roomId });
    if (refreshedRoom) {
        io.to(roomId).emit('roomUpdate', buildRoomUpdatePayload(refreshedRoom));
    }
    broadcastRoomList();
    return true;
}

/**
 * หัวห้องกด "กลับห้อง" ตอนจบเกม = พาทั้งวงกลับห้องรอ — ทุกโหมดผ่านทางนี้ (endgame_backToRoom)
 * โหมดที่มีทางกลับของตัวเองอยู่แล้วใช้ของเดิม ที่เหลือ reset แล้วส่ง redirectToLobby
 */
function returnEndedTableToLobby(room) {
    if (!room?.roomId) return false;
    const roomId = room.roomId;
    const mode = room.settings?.gameMode || 'insider';
    if (isFinishedTableReturnMode(mode)) return returnFinishedGameToLobby(roomId);
    if (mode === 'undercover') return returnUndercoverGameToLobby(roomId);
    if (mode === 'insider') {
        clearInsiderVoteTimer(roomId);
        clearInsiderReturnTimer(roomId);
        resetInsiderRoomAfterGame(room);
    } else {
        if (mode === 'blackmarket') {
            finalizeBlackMarketGameIfNeeded(room);
            clearBlackMarketPhaseTimer(roomId);
        }
        if (mode === 'spyfall') {
            clearSpyfallPhaseTimer(roomId);
            clearSpyfallReturnTimer(roomId);
        }
        if (mode === 'werewolf') {
            clearWerewolfPhaseTimer(roomId);
            clearWerewolfTransitionTimer(roomId);
        }
        if (mode === 'slave') slaveRuntime.clearTimers(roomId);
        roomManager.resetRoomGame(roomId);
    }
    const refreshed = roomManager.getRoom(roomId);
    io.to(roomId).emit('redirectToLobby', { roomId });
    if (refreshed) io.to(roomId).emit('roomUpdate', buildRoomUpdatePayload(refreshed));
    broadcastRoomList();
    return true;
}

/**
 * "เล่นอีก" ล้มกลางทาง (คนหลุดช่วงนับถอยหลัง / เริ่มไม่สำเร็จ) — ถ้าโต๊ะยังเป็นหน้าจบ เปิดตัวนับกลับห้องใหม่
 * (returnLobbyEndsAt ใหม่ + returnToLobby) ไม่ให้วงค้างหน้าจบ
 */
/** แมตช์จบจริงหรือยัง (null = โหมดนี้ไม่มีแมตช์หลายรอบ) — สายลับระหว่างรอบ / สลาฟที่ตั้งแมตช์ต่อไว้ = ยังไม่จบ */
function tableMatchOver(room) {
    const mode = room?.settings?.gameMode;
    const gs = room?.gameState || {};
    if (mode === 'spyfall') return getGameEngine('spyfall').isMatchOver(room);
    if (mode === 'slave') return !!gs.matchComplete && !gs.nextMatchAt;
    return null;
}
function tableGameOver(room) {
    return endgame.isGameOver(room, roomManager.isRoomGameFinished, { isMatchOver: tableMatchOver });
}

function resumeEndedTableReturn(room) {
    if (!room || !room.gameState) return;
    try {
        if (tableGameOver(room)) scheduleFinishedGameReturnToLobby(room);
    } catch (error) {
        console.error('resume end-of-game return failed:', error.message);
    }
}

function scheduleFinishedGameReturnToLobby(room) {
    if (!room?.roomId || !isFinishedTableReturnMode(room.settings?.gameMode)) {
        return;
    }
    if (finishedReturnTimeouts.has(room.roomId)) {
        return;
    }
    const roomId = room.roomId;
    // โหมดที่อยากให้ดูหน้าจบนานกว่าปกติประกาศ finishedReturnMs ใน engine ได้ (เช่น สายลับคำใบ้ 30 วิ ไว้ดูกุญแจ)
    const returnMs = Number(getGameEngine(room.settings?.gameMode)?.finishedReturnMs) || FINISHED_RETURN_MS;
    const endsAt = Date.now() + returnMs;
    if (room.gameState) {
        room.gameState.returnLobbyEndsAt = endsAt;
    }
    io.to(roomId).emit('returnToLobby', {
        countdown: Math.round(returnMs / 1000),
        roomId,
        endsAt
    });
    const timeoutId = setTimeout(() => {
        finishedReturnTimeouts.delete(roomId);
        returnFinishedGameToLobby(roomId);
    }, returnMs);
    finishedReturnTimeouts.set(roomId, timeoutId);
}

function resetInsiderRoomAfterGame(room) {
    room.gameState = {
        players: room.gameState.players.map(p => ({
            playerId: p.playerId,
            socketId: p.socketId,
            name: p.name,
            room: p.room,
            permission: p.permission,
            color: p.color,
            avatar: p.avatar || '👤',
            avatarFrame: p.avatarFrame || 'none',
            ...avatarImageField(p),
            isGhost: !!p.isGhost,
            role: null,
            vote1: null,
            vote2: null,
            nbVote2: 0
        })),
        word: null,
        status: '',
        resultVote1: null,
        resultVote2: null,
        vote2EndsAt: null
    };
}

function scheduleInsiderReturnToLobby(room) {
    if (!room?.roomId) return;
    clearInsiderReturnTimer(room.roomId);
    const roomId = room.roomId;
    io.to(roomId).emit('returnToLobby', { countdown: Math.round(INSIDER_RETURN_MS / 1000), roomId });
    const timeoutId = setTimeout(() => {
        insiderReturnTimeouts.delete(roomId);
        const current = roomManager.getRoom(roomId);
        if (!current) return;
        // timer ค้างจากเกมก่อน ห้ามรีเซ็ตห้องที่เริ่มรอบใหม่ไปแล้ว
        if (current.gameState?.status !== 'end') return;
        resetInsiderRoomAfterGame(current);
        io.to(roomId).emit('redirectToLobby', { roomId });
        io.to(roomId).emit('roomUpdate', buildRoomUpdatePayload(current));
        broadcastRoomList();
    }, INSIDER_RETURN_MS);
    insiderReturnTimeouts.set(roomId, timeoutId);
}

function recordInsiderStatsOnce(room) {
    if (!room?.gameState || room.gameState.statsRecorded) return;
    room.gameState.statsRecorded = true;
    // มีบอทในเกม = เกมทดสอบ ไม่นับสถิติ (ไม่พึ่งว่าผลลัพธ์มี id บอทติดมา)
    if (!isBotTestRoom(room)) statsManager.recordGameEnd(room.roomId, {
        resultVote2: room.gameState.resultVote2,
        players: getInsiderScoringPlayers(room.gameState),
        word: room.gameState.word,
        roomName: room.name || room.roomId
    });
    notifyGameEndAfterRecord(room);
}

// ประวัติรอบ 🕘 ของห้อง (ฝั่งเซิร์ฟเวอร์ · รอด refresh/เปลี่ยนเครื่อง/รีสตาร์ต) — บันทึกเฉพาะตอนรอบจบ
// = คำลับ/จอมบงการเฉลยแล้ว · ระหว่างเล่นไม่มีข้อมูลรอบปัจจุบันเลย
const INSIDER_ROUND_LOG_MAX = 12;
function recordInsiderRoundLog(room) {
    const gs = room?.gameState;
    const result = gs?.resultVote2;
    if (!gs || !result || gs.roundLogged) return;
    gs.roundLogged = true;
    const byName = new Map((gs.players || []).map(p => [p.name, p]));
    const who = name => {
        const p = byName.get(name);
        return { playerId: p?.playerId || null, name: name || '' };
    };
    room.insiderRoundCount = (Number(room.insiderRoundCount) || 0) + 1;
    const entry = {
        n: room.insiderRoundCount,
        at: Date.now(),
        word: result.word || gs.word || null,
        hasWon: !!result.hasWon,
        timedOut: !!result.timedOut,
        everyoneLoses: !!result.everyoneLoses,
        decidedBy: result.decidedBy || null,
        questions: Array.isArray(gs.answeredQuestionIds) ? gs.answeredQuestionIds.length : 0,
        insiders: (result.allRoles || []).filter(r => r.role === traitorRole).map(r => who(r.name)),
        picked: result.pickedName ? who(result.pickedName) : null,
        votes: (result.voteDetail || []).filter(v => v.nbVote2 > 0).slice(0, 3).map(v => ({ ...who(v.name), n: v.nbVote2 }))
    };
    room.insiderRoundLog = [entry, ...(Array.isArray(room.insiderRoundLog) ? room.insiderRoundLog : [])].slice(0, INSIDER_ROUND_LOG_MAX);
    io.to(room.roomId).emit('insiderRoundLog', room.insiderRoundLog);
}

// หมดเวลาคุยแต่ยังไม่มีใครทายคำถูก → ทุกคนแพ้ (รวม GM และจอมบงการ)
function endInsiderGameOnTimeout(room) {
    if (!room?.gameState || room.gameState.status !== 'in_progress') return;
    const roomId = room.roomId;
    if (roomCountdowns.has(roomId)) {
        clearInterval(roomCountdowns.get(roomId));
        roomCountdowns.delete(roomId);
    }
    clearInsiderVoteTimer(roomId);
    const gameState = room.gameState;
    const traitors = getInsiderScoringPlayers(gameState).filter(p => p.role === traitorRole);
    gameState.countdownEndsAt = null;
    gameState.vote2EndsAt = null;
    gameState.status = 'end';
    gameState.resultVote2 = {
        hasWon: false,
        everyoneLoses: true,
        timedOut: true,
        voteDetail: [],
        hasTraitor: traitors.length > 0,
        numTraitors: traitors.length,
        finalTraitorName: traitors.length ? traitors.map(t => t.name).join(' และ ') : 'ไม่มีคนแอบรู้คำ',
        word: gameState.word || null,
        allRoles: getInsiderScoringPlayers(gameState).map(insiderEngine.rosterRow)
    };
    io.to(roomId).emit('vote2Ended', gameState.resultVote2);
    recordInsiderRoundLog(room);
    recordInsiderStatsOnce(room);
    scheduleInsiderReturnToLobby(room);
}

// ==================== INSIDER: เฟสหลังทายถูก (กติกาจริง rules/insider/rules.md) ====================
// in_progress (ถาม–ตอบ) → discussion (คุย = เวลาที่ใช้ถาม) → vote1 (คนทายถูกคือจอมบงการไหม)
// → vote2 (ชี้ตัว) → tiebreak (เสมอ: คนทายถูกตัดสิน) → end
// timer ทุกเฟสเก็บเวลาจบใน gameState (persist/restart ได้) ส่วน timeout จริงอยู่ใน insiderVoteTimeouts (ทีละอัน)

function getInsiderMaster(gameState) {
    return (gameState?.players || []).find(p => p.role === gameMasterRole) || null;
}

// R2: ผู้ดำเนินเกมเปิดเผยตัวต่อทุกคน (ในกล่องจริงหงายป้าย) — จอมบงการยังลับ
function announceInsiderMaster(room) {
    const master = getInsiderMaster(room?.gameState);
    if (!master) return;
    sendChatMessageToRoom(io, room.roomId, 'System',
        `🎙️ คนตอบรอบนี้: ${master.name} — รู้คำลับ ตอบได้แค่ ใช่ / ไม่ใช่ / ไม่รู้`, '#51cf66');
}

function clearInsiderQuestionCountdown(roomId) {
    if (roomCountdowns.has(roomId)) {
        clearInterval(roomCountdowns.get(roomId));
        roomCountdowns.delete(roomId);
    }
}

// นาฬิกาถาม–ตอบ: นับจาก countdownEndsAt (ไม่ใช่ตัวนับในหน่วยความจำ) — restart server แล้วตั้งต่อได้
function armInsiderQuestionCountdown(room) {
    if (!room?.roomId) return;
    insiderBots.schedule(room);
    const roomId = room.roomId;
    clearInsiderQuestionCountdown(roomId);
    const endsAt = Number(room.gameState?.countdownEndsAt) || 0;
    if (!endsAt || room.gameState.status !== 'in_progress') return;
    const interval = setInterval(function() {
        const current = roomManager.getRoom(roomId);
        if (!current || current.gameState?.status !== 'in_progress' || Number(current.gameState.countdownEndsAt) !== endsAt) {
            clearInterval(interval);
            if (roomCountdowns.get(roomId) === interval) roomCountdowns.delete(roomId);
            return;
        }
        const left = Math.max(0, Math.ceil((endsAt - Date.now()) / 1000));
        io.to(roomId).emit('countdownUpdate', left);
        if (left <= 0) {
            // R5: หมดเวลาโดยยังไม่มีใครทายถูก → ทุกคนแพ้
            endInsiderGameOnTimeout(current);
        }
    }, 1000);
    roomCountdowns.set(roomId, interval);
}

function buildInsiderDiscussionPayload(room) {
    const gs = room.gameState;
    return {
        guesserId: gs.guesserId || null,
        guesserName: gs.guesserName || null,
        word: gs.word || null,
        endsAt: gs.discussionEndsAt || null,
        seconds: gs.discussionSeconds || null,
        hasGuesserVote: room.settings.insiderGuesserVote !== false && insiderEngine.countInsiders(gs) <= 1
    };
}

function buildInsiderVote1Payload(room) {
    const gs = room.gameState;
    return {
        guesserId: gs.guesserId || null,
        guesserName: gs.guesserName || null,
        word: gs.word || null,
        vote1EndsAt: gs.vote1EndsAt || null,
        progress: insiderEngine.buildVote1Progress(gs)
    };
}

function buildInsiderVote2Payload(room) {
    const gs = room.gameState;
    const tiebreak = gs.status === 'tiebreak';
    const tiedIds = tiebreak && gs.tiebreak ? gs.tiebreak.candidates || [] : null;
    const candidates = insiderEngine.vote2Candidates(gs)
        .filter(p => !tiedIds || tiedIds.includes(p.playerId))
        .map(p => ({
            playerId: p.playerId,
            name: p.name,
            color: p.color,
            avatar: p.avatar || '👤',
            avatarFrame: p.avatarFrame || 'none',
            ...avatarImageField(p)
        }));
    return {
        players: candidates,
        numTraitors: insiderEngine.countInsiders(gs),
        progress: insiderEngine.buildVote2Progress(gs),
        vote2EndsAt: tiebreak ? (gs.tiebreak?.endsAt || null) : (gs.vote2EndsAt || null),
        guesserId: gs.guesserId || null,
        guesserName: gs.guesserName || null,
        word: gs.word || null,
        tiebreak,
        guesserVote: gs.resultVote1 || null
    };
}

// เฟสที่มี timer ตัวเดียว → ตั้ง timeout ตามเวลาจบที่เก็บใน gameState
function getInsiderPhaseDeadline(gs) {
    if (!gs) return 0;
    if (gs.status === 'discussion') return Number(gs.discussionEndsAt) || 0;
    if (gs.status === 'vote1') return Number(gs.vote1EndsAt) || 0;
    if (gs.status === 'vote2') return Number(gs.vote2EndsAt) || 0;
    if (gs.status === 'tiebreak') return Number(gs.tiebreak?.endsAt) || 0;
    return 0;
}

function resolveInsiderPhaseTimeout(room) {
    const status = room?.gameState?.status;
    if (status === 'discussion') {
        endInsiderDiscussion(room, 'timeout');
    } else if (status === 'vote1') {
        sendChatMessageToRoom(io, room.roomId, 'System', 'หมดเวลาโหวต — สรุปผลจากคนที่โหวตแล้ว', '#f39c12');
        finalizeInsiderVote1(room);
    } else if (status === 'vote2') {
        sendChatMessageToRoom(io, room.roomId, 'System', 'หมดเวลาโหวต — สรุปผลจากคนที่โหวตแล้ว', '#f39c12');
        finalizeInsiderVote2(room);
    } else if (status === 'tiebreak') {
        finalizeInsiderTiebreak(room);
    }
}

function scheduleInsiderPhaseTimer(room) {
    if (!room?.roomId) return;
    insiderBots.schedule(room);
    clearInsiderVoteTimer(room.roomId);
    const endsAt = getInsiderPhaseDeadline(room.gameState);
    if (!endsAt) return;
    const status = room.gameState.status;
    const delay = Math.max(250, endsAt - Date.now());
    const timeoutId = setTimeout(() => {
        insiderVoteTimeouts.delete(room.roomId);
        const current = roomManager.getRoom(room.roomId);
        if (!current || current.gameState?.status !== status) return;
        resolveInsiderPhaseTimeout(current);
    }, delay);
    insiderVoteTimeouts.set(room.roomId, timeoutId);
}

// restart server / ห้องร้าง: ตั้ง timer ทุกเฟสใหม่ หรือสรุปผลทันทีถ้าเลยเวลาแล้ว
function syncInsiderPhaseTimers(room, options = {}) {
    const gs = room?.gameState;
    if (!gs) return;
    if (gs.status === 'in_progress') {
        if (gs.countdownEndsAt && Number(gs.countdownEndsAt) <= Date.now()) {
            endInsiderGameOnTimeout(room);
        } else if (!options.onlyOverdue && !roomCountdowns.has(room.roomId)) {
            armInsiderQuestionCountdown(room);
        }
        return;
    }
    const deadline = getInsiderPhaseDeadline(gs);
    if (!deadline) return;
    if (deadline <= Date.now()) {
        resolveInsiderPhaseTimeout(room);
    } else if (!options.onlyOverdue) {
        scheduleInsiderPhaseTimer(room);
    }
}

/** R6 — ผู้ดำเนินเกม/หัวห้องยืนยันว่า "ใคร" ทายถูก → คำลับเปิดให้ทุกคน → คุยเท่ากับเวลาที่ใช้ถาม */
function startInsiderDiscussion(room, guesser) {
    const gs = room.gameState;
    const remaining = gs.countdownEndsAt ? Math.max(0, (Number(gs.countdownEndsAt) - Date.now()) / 1000) : 0;
    const questionSeconds = Number(gs.questionSeconds) || Number(room.settings.roundTime) || 300;
    const seconds = insiderEngine.discussionSeconds(questionSeconds, remaining);
    clearInsiderQuestionCountdown(room.roomId);
    clearInsiderVoteTimer(room.roomId);
    gs.countdownEndsAt = null;
    gs.guesserId = guesser.playerId;
    gs.guesserName = guesser.name;
    gs.status = 'discussion';
    gs.discussionSeconds = seconds;
    gs.discussionEndsAt = Date.now() + seconds * 1000;
    gs.resultVote1 = null;
    gs.tiebreak = null;
    gs.tiebreakAsked = false;
    gs.tiebreakPick = null;
    io.to(room.roomId).emit('insiderDiscussion', buildInsiderDiscussionPayload(room));
    sendChatMessageToRoom(io, room.roomId, 'System',
        `🎯 ${guesser.name} ทายถูก! คำลับคือ “${gs.word || '-'}” — คุยหาคนแอบรู้คำ ${seconds} วิ`, '#2ecc71');
    scheduleInsiderPhaseTimer(room);
}

/** จบช่วงคุย (หมดเวลา หรือผู้ดำเนินเกม/หัวห้องกด "โหวตเลย") */
function endInsiderDiscussion(room, reason = 'timeout') {
    const gs = room?.gameState;
    if (!gs || gs.status !== 'discussion') return;
    clearInsiderVoteTimer(room.roomId);
    gs.discussionEndsAt = null;
    const guesser = insiderEngine.findGuesser(gs);
    const useGuesserVote = room.settings.insiderGuesserVote !== false
        && insiderEngine.countInsiders(gs) <= 1
        && !!guesser;
    if (useGuesserVote) {
        startInsiderVote1(room);
    } else {
        startInsiderVote2(room);
    }
}

function startInsiderVote1(room) {
    const gs = room.gameState;
    gs.players.forEach(p => { p.vote1 = null; });
    gs.status = 'vote1';
    gs.vote1EndsAt = Date.now() + INSIDER_VOTE1_MS;
    io.to(room.roomId).emit('displayVote1', buildInsiderVote1Payload(room));
    scheduleInsiderPhaseTimer(room);
    // ทุกคนหลุดหมด (ไม่มีใครมีสิทธิ์) → สรุปเลย ไม่ต้องรอ
    if (insiderEngine.vote1Voters(gs).length === 0) finalizeInsiderVote1(room);
}

function finalizeInsiderVote1(room) {
    const gs = room?.gameState;
    if (!gs || gs.status !== 'vote1') return;
    clearInsiderVoteTimer(room.roomId);
    gs.vote1EndsAt = null;
    const summary = insiderEngine.resolveVote1(gs);
    gs.resultVote1 = summary;
    if (summary.majority) {
        // R7: เสียงข้างมากว่า "ใช่" → เปิดบทคนทายถูก จบเกม
        gs.resultVote2 = insiderEngine.buildVote1Result(gs);
        finishInsiderRound(room);
        return;
    }
    io.to(room.roomId).emit('vote1Ended', { ...summary, guesserName: gs.guesserName || null });
    sendChatMessageToRoom(io, room.roomId, 'System',
        `🗳️ ${gs.guesserName || 'คนทายถูก'} ใช่คนแอบรู้คำไหม: ใช่ ${summary.yes} · ไม่ใช่ ${summary.no} — ไม่เกินครึ่ง ไปชี้ตัวคนแอบรู้คำ`, '#f39c12');
    startInsiderVote2(room);
}

function startInsiderVote2(room) {
    if (!room || !room.gameState) return;
    // เปิดโหวตได้หลังทายถูกเท่านั้น — กัน replay หลังจบ (ล้างโหวต/บันทึกสถิติซ้ำ)
    if (!['discussion', 'vote1'].includes(room.gameState.status)) return;
    const gs = room.gameState;
    clearInsiderQuestionCountdown(room.roomId);
    clearInsiderVoteTimer(room.roomId);
    gs.countdownEndsAt = null;
    gs.discussionEndsAt = null;
    gs.players.forEach(p => { p.vote2 = null; p.nbVote2 = 0; });
    gs.status = 'vote2';
    gs.vote2EndsAt = Date.now() + INSIDER_VOTE2_MS;
    io.to(room.roomId).emit('displayVote2', buildInsiderVote2Payload(room));
    scheduleInsiderPhaseTimer(room);
}

function finishInsiderRound(room) {
    const gs = room.gameState;
    clearInsiderVoteTimer(room.roomId);
    clearInsiderQuestionCountdown(room.roomId);
    gs.status = 'end';
    gs.vote1EndsAt = null;
    gs.vote2EndsAt = null;
    gs.discussionEndsAt = null;
    if (gs.tiebreak) gs.tiebreak.endsAt = null;
    io.to(room.roomId).emit('vote2Ended', gs.resultVote2);
    recordInsiderRoundLog(room);
    recordInsiderStatsOnce(room);
    scheduleInsiderReturnToLobby(room);
}

function finalizeInsiderVote2(room) {
    const gs = room?.gameState;
    if (!gs || gs.status !== 'vote2') return;
    clearInsiderVoteTimer(room.roomId);
    gs.vote2EndsAt = null;
    const outcome = insiderEngine.processVote2Result(gs, { allowTiebreak: true });
    if (outcome.needsTiebreak) {
        startInsiderTiebreak(room, outcome.tied);
        return;
    }
    finishInsiderRound(room);
}

/** R8 — คะแนนเสมอ: คนทายถูกเลือกตัดสินจากคนที่เสมอ */
function startInsiderTiebreak(room, tiedIds) {
    const gs = room.gameState;
    gs.status = 'tiebreak';
    gs.tiebreakAsked = true;
    gs.tiebreakPick = null;
    gs.tiebreak = { candidates: tiedIds.slice(), endsAt: Date.now() + INSIDER_TIEBREAK_MS };
    const names = gs.players.filter(p => tiedIds.includes(p.playerId)).map(p => p.name).join(', ');
    sendChatMessageToRoom(io, room.roomId, 'System',
        `⚖️ คะแนนเสมอ (${names}) — ${gs.guesserName || 'คนทายถูก'} เป็นคนตัดสิน`, '#f39c12');
    io.to(room.roomId).emit('displayVote2', buildInsiderVote2Payload(room));
    scheduleInsiderPhaseTimer(room);
}

function finalizeInsiderTiebreak(room) {
    const gs = room?.gameState;
    if (!gs || gs.status !== 'tiebreak') return;
    clearInsiderVoteTimer(room.roomId);
    insiderEngine.processVote2Result(gs, { allowTiebreak: false });
    finishInsiderRound(room);
}

// ---- คำสั่ง Insider ที่ใช้ร่วมกันระหว่าง socket ของคนจริงกับบอท (games/insiderBots.js) ----
/** ผู้ดำเนินเกมเปิดคำ — ได้เฉพาะช่วงแจกบท และต้องมีคำแล้ว */
function insiderRevealWord(room) {
    if (!room?.gameState || (room.gameState.status !== 'role' && room.gameState.status !== 'word')) return false;
    if (!room.gameState.word) return false;
    const roomId = room.roomId;
    room.gameState.status = 'word';
    // จำเฉพาะคำในคลัง — คำที่ผู้ดำเนินเกมพิมพ์เองไม่เก็บ
    if (getInsiderWordPool().includes(room.gameState.word)) {
        contentMemory.remember('insider', room.gameState.word, contentMemory.playersIn(room));
    }
    emitInsiderWordState(room);
    sendChatMessageToRoom(io, roomId, 'System', 'คำได้ถูกเปิดเผยแล้ว', '#3498db');
    addServerLog(io, 'game', roomId, `📝 คำเปิดเผย: ${room.gameState.word}`, 'info', {
        gameMode: room.settings.gameMode,
        meta: { word: room.gameState.word, event: 'word_revealed' }
    });
    return true;
}

/** ยืนยันว่าใครทายถูก (ผู้ดำเนินเกมทายเองไม่ได้) → ไปช่วงคุย */
function insiderWordFound(room, guesserId) {
    if (room?.gameState?.status !== 'in_progress') return false;
    const guesser = room.gameState.players.find(p => p.playerId === guesserId);
    if (!insiderEngine.canBeGuesser(guesser)) return false;
    startInsiderDiscussion(room, guesser);
    return true;
}

function applyInsiderVote1(room, player, choice) {
    if (!player || room.gameState.status !== 'vote1') return;
    if (player.vote1 === 'yes' || player.vote1 === 'no') return; // ส่งแล้ว แก้ไม่ได้
    player.vote1 = choice;
    io.to(room.roomId).emit('vote1Progress', insiderEngine.buildVote1Progress(room.gameState));
    if (insiderEngine.hasEveryoneVoted(room.gameState, 'vote1')) {
        finalizeInsiderVote1(room);
    }
}

/** โหวตชี้ตัว / ตัดสินเสมอ — คืนข้อความ error (หรือ null) */
function applyInsiderVote2(room, player, rawChoices, uniqueChoices) {
    const status = room.gameState.status;
    if (status === 'tiebreak') {
        if (uniqueChoices.length !== 1 || rawChoices.length !== 1) return 'เลือก 1 คนจากคนที่คะแนนเสมอ';
        room.gameState.tiebreakPick = uniqueChoices[0];
        finalizeInsiderTiebreak(room);
        return null;
    }
    if (status !== 'vote2') return null;
    if (player.vote2 !== null && typeof player.vote2 !== 'undefined') return null; // ส่งแล้ว
    // รอบไม่มีจอมบงการ (ผี) ก็โหวต 1 คนเหมือนปกติ — ห้ามให้ UI ต่างจนรู้ตัว
    const expectedChoices = Math.max(1, insiderEngine.countInsiders(room.gameState));
    if (uniqueChoices.length !== expectedChoices || rawChoices.length !== expectedChoices) {
        return expectedChoices === 2 ? 'เลือกผู้ต้องสงสัย 2 คนและห้ามเลือกซ้ำ' : 'เลือกผู้ต้องสงสัย 1 คน';
    }
    player.vote2 = expectedChoices === 1 ? uniqueChoices[0] : uniqueChoices;
    io.to(room.roomId).emit('vote2Progress', insiderEngine.buildVote2Progress(room.gameState));
    if (insiderEngine.hasEveryoneVoted(room.gameState, 'vote2')) {
        finalizeInsiderVote2(room);
    }
    return null;
}

const getInsiderScoringPlayers = insiderEngine.getScoringPlayers;
// บอท Insider: ทุกจุดที่สถานะเปลี่ยน (แจกบท/เปิดคำ/เริ่มนับเวลา/ทุกเฟสโหวต) + ทุกข้อความแชท เรียก schedule
const insiderBots = createModeBots('insider', engine => require('./games/insiderBots').createInsiderBotPlan({
    engine: insiderEngine,
    MASTER_ROLE: gameMasterRole,
    INSIDER_ROLE: traitorRole,
    say: sayAsBot,
    wordPool: getInsiderWordPool,
    candidates: room => buildInsiderVote2Payload(room).players.map(c => c.playerId),
    actions: {
        revealWord: room => insiderRevealWord(room),
        wordFound: (room, guesserId) => insiderWordFound(room, guesserId),
        endDiscussion: room => endInsiderDiscussion(room, 'manual'),
        vote1: (room, bot, choice) => applyInsiderVote1(room, room.gameState.players.find(p => p.playerId === bot.playerId), choice),
        vote2: (room, bot, ids) => applyInsiderVote2(room, room.gameState.players.find(p => p.playerId === bot.playerId), ids, ids)
    }
}), () => {});

/**
 * Check if socket is admin of room
 */
function isAdminSocket(room, socket) {
    if (!room || !socket.playerId) return false;
    return room.admin === socket.playerId;
}

// พาทุกคนกลับห้องรอได้เฉพาะหัวห้อง (หรือแอดมินเว็บ) — เดิมใครกดก็ดึงทั้งวงออกจากหน้าผล
// คนอื่นได้ error ภาษาไทย + canReturnSelf ให้ client พากลับห้องเฉพาะตัวเอง (/room/:id เข้าได้เพราะเกมจบแล้ว)
const RETURN_ALL_DENIED = 'มีแค่หัวห้องที่พาทุกคนกลับห้องรอได้ — กำลังพาคุณกลับห้องคนเดียว';
function canReturnEveryoneToLobby(room, socket) {
    return isAdminSocket(room, socket) || isSiteAdminPlayer(socket.playerId);
}

// ==================== PLAYER IDENTITY ====================
// playerId ถูกส่งให้ทุกคนในห้องเห็น (roomUpdate) จึงใช้เป็น "กุญแจ" ไม่ได้
// ตัวยืนยันมีอย่างเดียวคือ signed cookie ที่ server ออกให้ (อายุ ~1 ปี ต่ออายุทุกครั้งที่เข้า)
// - รอด Safari ล้าง localStorage หลังไม่เข้า 7 วัน และรอด deploy (cookie อยู่ฝั่งเบราว์เซอร์)
// - ค่าในคุกกี้ = id หรือ id.รุ่น — กด "ออกจากระบบทุกเครื่อง" แล้วรุ่นเพิ่ม คุกกี้เก่าทุกใบใช้ไม่ได้
const IDENTITY_COOKIE = 'insider_pid';
const IDENTITY_COOKIE_MAX_AGE = 400 * 24 * 60 * 60 * 1000; // เพดานที่ Chrome ยอม
const identityCookieOptions = extra => ({ sameSite: 'lax', secure: process.env.NODE_ENV === 'production', ...extra });

function issueIdentityCookie(res, playerId) {
    const version = playerManager.getLoginVersion(playerId);
    res.cookie(IDENTITY_COOKIE, version ? `${playerId}.${version}` : playerId,
        identityCookieOptions({ signed: true, httpOnly: true, maxAge: IDENTITY_COOKIE_MAX_AGE }));
}

const readIdentityCookie = req => String(req?.signedCookies?.[IDENTITY_COOKIE] || '').split('.');
/** บัญชีที่เครื่องนี้เคยเป็น แม้ออกจากระบบไปแล้วเพราะบัญชีนั้นออกรหัสใหม่หรือถูกลบ */
const formerPlayerId = req => readIdentityCookie(req)[0];

/** identity ที่ server เชื่อได้ของ request นี้ หรือ null */
function getTrustedPlayerId(req) {
    const [playerId, version = '0'] = readIdentityCookie(req);
    if (!playerManager.isValidPlayerId(playerId) || playerManager.isBotPlayerId(playerId)) return null;
    return Number(version) === playerManager.getLoginVersion(playerId) ? playerId : null;
}

/** บัญชีนี้มีอะไรที่หายแล้วเอาคืนไม่ได้ไหม (เกม ชิป เหรียญ เกมเดี่ยว Google สิทธิ์แอดมิน) */
function accountHasProgress(playerId) {
    return Boolean(playerManager.getPlayer(playerId) && progressOf(playerId, statsManager.getStats(playerId)));
}

// บัญชีจากก่อนมีรหัสกู้บัญชี ไม่มีอะไรยืนยันเจ้าของได้ และใครๆ ก็เห็น id ของคนอื่น
// จึงคืนให้จาก id อย่างเดียวเฉพาะบัญชีที่ไม่มีอะไรจะเสีย นอกนั้นใช้ Google หรือให้แอดมินออกลิงก์ให้
function canReturnById(playerId) {
    return Boolean(playerManager.getPlayer(playerId)) && !playerManager.hasRecoveryCode(playerId) && !accountHasProgress(playerId);
}

/** ข้อมูลบัญชีเท่าที่หน้า "จะสลับบัญชีไหม" ต้องใช้ */
function describeAccount(playerId) {
    return {
        playerName: playerManager.getPlayer(playerId)?.playerName || '',
        games: Number(statsManager.getStats(playerId)?.totalGames) || 0
    };
}

/** เครื่องนี้มีบัญชีอื่นที่มีของอยู่ → สิ่งที่ต้องถามก่อนสลับ (พร้อมรหัสไว้กลับมา) · null = สลับได้เลย */
async function switchQuestion(req, nextPlayerId) {
    const currentId = getTrustedPlayerId(req);
    if (!currentId || currentId === nextPlayerId || !accountHasProgress(currentId)) return null;
    return {
        current: { ...describeAccount(currentId), recoveryCode: await playerManager.ensureRecoveryCode(currentId) },
        next: describeAccount(nextPlayerId)
    };
}

// กันเดารหัส (กู้บัญชี / ห้องล็อค) รัวๆ — นับเฉพาะครั้งที่ผิด เพื่อนทั้งวงบน Wi-Fi เดียวกันจะได้เข้าได้ครบ
const WRONG_TRIES_MAX = 10;
const TOO_MANY_TRIES = 'ลองบ่อยเกินไป รอ 15 นาทีแล้วลองใหม่';
const tooManyWrongTries = (key, max = WRONG_TRIES_MAX) => rateLimit.used('wrong:' + key) >= max;
const noteWrongTry = key => rateLimit.hit('wrong:' + key, 15 * MINUTE_MS);

const WRONG_ROOM_TRIES_MAX = 5;
const WRONG_ROOM_TRIES_PER_PLACE = 50; // เพื่อนทั้งวงบน Wi-Fi เดียวกันจำรหัสผิดพร้อมกันได้
/** เช็ครหัสห้องล็อคแบบนับครั้งที่ผิด ทั้งต่อคนและต่อที่อยู่ (เปลี่ยนบัญชีไปเรื่อยๆ ก็ไม่ช่วย) · หัวห้องตั้งรหัสใหม่ = เริ่มนับใหม่ */
function guardRoomPassword(room, password, playerId, address) {
    if (!room.settings.locked || !password) return;
    const door = `room:${room.roomId}:${room.settings.password}`, person = `${door}:${playerId}`, place = `${door}:${address}`;
    if (tooManyWrongTries(person, WRONG_ROOM_TRIES_MAX) || tooManyWrongTries(place, WRONG_ROOM_TRIES_PER_PLACE)) {
        throw new Error('ใส่รหัสผิดหลายครั้ง รอ 15 นาที หรือให้หัวห้องปลดล็อคห้องให้');
    }
    if (!roomManager.passwordFits(room, password)) [person, place].forEach(noteWrongTry);
}

/** ที่อยู่ของเครื่องที่ต่อ socket มา — กติกาเดียวกับ req.ip (เชื่อพร็อกซีชั้นเดียว = ตัวขวาสุด) */
function socketAddress(socket) {
    return String(socket.handshake.headers['x-forwarded-for'] || '').split(',').pop().trim() || socket.handshake.address;
}

/** ออกรหัสใหม่ และให้ทุกเครื่องของบัญชีนี้ออกจากระบบ */
async function signOutEverywhere(playerId) {
    const recoveryCode = await playerManager.renewLogin(playerId);
    disconnectPlayer(playerId, 'signedOut', {});
    return recoveryCode;
}

/** ปิดทุกการเชื่อมต่อของคนนี้ พร้อมบอกหน้าเว็บที่เปิดค้างอยู่ว่าเพราะอะไร (หน้าแอดมินที่ล็อกอินไว้ไม่เกี่ยวกับบัญชีผู้เล่น) */
function disconnectPlayer(playerId, event, data) {
    socketsOf(playerId).filter(connected => !adminSockets.has(connected.id)).forEach(connected => {
        connected.emit(event, data);
        connected.disconnect(true);
    });
}

const socketsOf = playerId => Array.from(io.sockets.sockets.values()).filter(connected => connected.playerId === playerId);

/** คนนี้ออกจากห้องแล้ว: ทุกแท็บที่เปิดห้องค้างไว้ต้องไม่ได้ยินและไม่ได้คุยในห้องอีก (ยกเว้นแท็บที่กดเอง หน้าเว็บพาไปเองแล้ว) */
function closeRoomTabs(roomId, playerId, { event = 'leftRoom', text = '', except = null } = {}) {
    socketsOf(playerId).filter(tab => tab.roomId === roomId && tab !== except).forEach(tab => {
        tab.leave(roomId);
        tab.roomId = null;
        socketRoomMap.delete(tab.id);
        tab.emit(event, { message: text, reason: text });
    });
}

/** หน้าคั่นก่อนเข้าเว็บ (ไม่มีหัว/ท้ายเว็บ): เครื่องใหม่ บัญชีที่ต้องยืนยัน หรือลิงก์กู้บัญชีที่ต้องถามก่อน */
function renderIdentityPage(res, state, status = 200) {
    res.status(status).set('Cache-Control', 'no-store');
    return res.render('identity.ejs', { layout: false, state });
}

function bindSocketPlayer(socket, requestedPlayerId = null) {
    const trustedPlayerId = getTrustedPlayerId(socket?.request);
    const requested = playerManager.isValidPlayerId(requestedPlayerId) ? requestedPlayerId : null;

    if (trustedPlayerId && requested && requested !== trustedPlayerId) {
        return null;
    }

    // ห้ามเชื่อ playerId ที่ client ส่งมาเอง — ใครก็เห็น id คนอื่นในห้องได้
    // (ยกเว้นโหมดทดสอบ smoke test ที่ไม่มี cookie)
    const playerId = trustedPlayerId || (ALLOW_LEGACY_SOCKET_IDENTITY ? requested : null);
    if (!playerId || (socket.playerId && socket.playerId !== playerId)) {
        return null;
    }

    socket.playerId = playerId;
    return playerId;
}

function getSocketRoom(socket, expectedMode = null) {
    const roomId = socket?.roomId;
    const playerId = socket?.playerId;
    if (!roomId || !playerId) return null;
    const room = roomManager.getRoom(roomId);
    if (!room || (expectedMode && room.settings.gameMode !== expectedMode)) return null;
    if (!room.players.some(player => player.playerId === playerId)) return null;
    return room;
}

// ห้องถูกปิดแล้ว — เคลียร์ timer ทุกโหมด ไม่งั้น timer ค้างยิงใส่ห้องที่ไม่มีอยู่
// ห้ามเรียกกับห้องที่ยังมีคนเล่นอยู่ (นาฬิกาของทั้งห้องจะหยุด)
function clearAllRoomTimers(roomId) {
    if (roomManager.getRoom(roomId)) return;
    clearRoomTimersNow(roomId);
}
function clearRoomTimersNow(roomId) {
    if (roomCountdowns.has(roomId)) {
        clearInterval(roomCountdowns.get(roomId));
        roomCountdowns.delete(roomId);
    }
    clearWerewolfPhaseTimer(roomId);
    clearWerewolfTransitionTimer(roomId);
    clearBlackMarketPhaseTimer(roomId);
    clearSpyfallPhaseTimer(roomId);
    clearSpyfallReturnTimer(roomId);
    clearUndercoverPhaseTimer(roomId); clearUndercoverReturnTimer(roomId);
    clearCoupPhaseTimer(roomId);
    clearAvalonPhaseTimer(roomId);
    clearLiarPhaseTimer(roomId);
    clearPokerPhaseTimer(roomId);
    clearPokerBotTimer(roomId);
    pokdengRuntime.clearTimers(roomId);
    codenamesRuntime.clearTimers(roomId);
    wavelengthRuntime.clearTimers(roomId);
    partyRuntime.clearTimers(roomId);
    mysteryRuntime.clearTimers(roomId);
    diceRuntime.clearTimers(roomId);
    dummyRuntime.clearTimers(roomId);
    liarDiceRuntime.clearTimers(roomId);
    drawguessRuntime.clearTimers(roomId);
    colorcardsRuntime.clearTimers(roomId);
    slaveRuntime.clearTimers(roomId);
    setthiRuntime.clearTimers(roomId);
    clearInsiderVoteTimer(roomId);
    clearInsiderReturnTimer(roomId);
    clearFinishedReturnTimer(roomId);
}

// คนที่กด "ออกจากห้อง" เอง — ห้ามพากลับเข้าห้องเดิมอัตโนมัติ
// (เดิม: ย้อนกลับ/รีโหลด /game/:id → /room/:id → auto-join → เด้งกลับห้องวนไป)
// ล้างเมื่อเจ้าตัวกดเข้าห้องนี้เองจากรายการห้อง (socket joinRoom)
const explicitLeaves = new Map(); // `${roomId}:${playerId}` → ms
const EXPLICIT_LEAVE_TTL_MS = 30 * 60 * 1000;
const EXPLICIT_LEAVE_AUTOJOIN_BLOCK_MS = 2 * 60 * 1000;

function markExplicitLeave(roomId, playerId) {
    if (!roomId || !playerId) return;
    explicitLeaves.set(`${roomId}:${playerId}`, Date.now());
    if (explicitLeaves.size > 5000) {
        const cutoff = Date.now() - EXPLICIT_LEAVE_TTL_MS;
        explicitLeaves.forEach((at, key) => { if (at < cutoff) explicitLeaves.delete(key); });
    }
}

function clearExplicitLeave(roomId, playerId) {
    if (roomId && playerId) explicitLeaves.delete(`${roomId}:${playerId}`);
}

/** ms ที่ผ่านไปตั้งแต่กดออกห้องนี้เอง (null = ไม่ได้กดออก/นานเกินแล้ว) */
function msSinceExplicitLeave(roomId, playerId) {
    const at = explicitLeaves.get(`${roomId}:${playerId}`);
    if (!at) return null;
    const elapsed = Date.now() - at;
    if (elapsed > EXPLICIT_LEAVE_TTL_MS) {
        explicitLeaves.delete(`${roomId}:${playerId}`);
        return null;
    }
    return elapsed;
}

function detachPlayerFromOtherRooms(socket, playerId, keepRoomId, reason = 'switch_room') {
    const snapshots = new Map(roomManager.findRoomIdsForPlayer(playerId)
        .filter(roomId => roomId !== keepRoomId)
        .map(roomId => [roomId, snapshotRoomForLog(roomId)]));
    const result = roomManager.leavePlayerFromOtherRooms(playerId, keepRoomId);
    (result.closed || []).forEach(roomId => {
        if (socket) socket.leave(roomId);
        closeRoomTabs(roomId, playerId, { except: socket });
        logPlayerRemoval(snapshots.get(roomId), null, playerId, reason);
        clearAllRoomTimers(roomId);
    });
    (result.updated || []).forEach(updatedRoom => {
        if (socket) socket.leave(updatedRoom.roomId);
        closeRoomTabs(updatedRoom.roomId, playerId, { except: socket });
        logPlayerRemoval(snapshots.get(updatedRoom.roomId), updatedRoom, playerId, reason);
        handleMidGamePlayerRemoval(updatedRoom, playerId);
        io.to(updatedRoom.roomId).emit('roomUpdate', buildRoomUpdatePayload(updatedRoom));
        broadcastGameStateForRoom(updatedRoom);
    });
    return result;
}

/** บอกหน้าเว็บว่าไม่ได้อยู่ในห้องแล้ว เพราะอะไร */
function sayNotInRoom(socket, text) {
    socket.emit('kickedFromRoom', { message: text, reason: text });
}

/** เตะออกจากห้อง (สิทธิ์ของคนสั่งเช็คมาแล้ว) แล้วบอกทุกฝ่าย → คำตอบของปุ่มที่กด */
function kickFromRoom(room, playerId, { by, reason, who }) {
    const { roomId } = room;
    const seat = room.players.find(player => player.playerId === playerId);
    if (!seat) return { success: false, error: 'ไม่พบผู้เล่นในห้อง' };
    const snapshot = snapshotRoomForLog(roomId);
    const remaining = roomManager.kickPlayer(roomId, playerId);
    logPlayerRemoval(snapshot, remaining, playerId, reason, { by });
    closeRoomTabs(roomId, playerId, { event: 'kickedFromRoom', text: `${who}เตะคุณออกจากห้องนี้ จะกลับเข้าได้เมื่อหัวห้องกด "ให้กลับ"` });
    if (remaining) {
        handleMidGamePlayerRemoval(remaining, playerId);
        io.to(roomId).emit('roomUpdate', buildRoomUpdatePayload(remaining));
        sendChatMessageToRoom(io, roomId, 'System', `${seat.playerName} ถูกเตะออกจากห้อง`, '#e74c3c');
    }
    broadcastRoomList();
    return { success: true };
}

function isSiteAdminPlayer(playerId) {
    return !!playerId && playerManager.isSiteAdmin(playerId);
}

/**
 * แอดมินเว็บที่ยังไม่ได้นั่งในห้องควรเข้าโหมด Ghost ไหม
 * - ขอดูแบบ Ghost เอง (requested) → ใช่
 * - เกมกำลังเล่นและโหมดนี้ไม่รับคนเข้ากลางเกม หรือห้องเต็ม → ใช่ (นั่งไม่ได้อยู่แล้ว)
 * - นอกนั้น → ไม่ใช่ ให้เข้าร่วมเล่นเหมือนผู้เล่นทั่วไป
 */
function shouldSiteAdminObserve(room, playerId, { requested = false } = {}) {
    if (!room || !isSiteAdminPlayer(playerId)) return false;
    if (requested) return true;
    const inProgress = roomManager.isRoomGameInProgress(room) && !getGameEngine(room.settings.gameMode).allowsLateJoin;
    const full = room.players.length >= room.settings.maxPlayers;
    return inProgress || full;
}

function buildDisplayPlayerName(playerId, fallbackName = 'Unknown') {
    const resolvedName = resolveDisplayPlayerName(playerId, fallbackName);
    if (!playerId || !isSiteAdminPlayer(playerId)) {
        return resolvedName;
    }
    return `${resolvedName} [Admin]`;
}

/**
 * Check action cooldown for room
 */
function actionAllowedCooldown(gameState, seconds) {
    const now = Date.now();
    if (!gameState.lastAction || now - gameState.lastAction > (seconds * 1000)) {
        gameState.lastAction = now;
        return true;
    }
    return false;
}

/**
 * Mirror a chat message to every logged-in admin socket so the admin dashboard
 * can watch a room's conversation live.
 * @param {Object} io - Socket.io instance
 * @param {string} roomId - Room ID the message belongs to
 * @param {Object} payload - The chat payload emitted to players
 * @param {string} channel - 'public' or 'werewolf' (hidden night chat)
 */
function broadcastChatToAdmins(io, roomId, payload, channel = 'public') {
    if (!adminSockets.size) {
        return;
    }

    const room = roomManager.getRoom(roomId);
    const entry = {
        ...payload,
        roomId,
        roomName: room ? room.name : roomId,
        gameMode: room?.settings?.gameMode || null,
        channel
    };

    adminSockets.forEach(socketId => {
        io.to(socketId).emit('adminRoomChat', entry);
    });
}

/**
 * Send chat message to room
 */
function sendChatMessageToRoom(io, roomId, playerName, message, color, replyTo = null, playerId = null, avatar = '👤', avatarFrame = 'none', avatarImage = null) {
    const messageId = `${MESSAGE_ID_PREFIX}${nextMessageId++}`;
    let messageType = 'player';
    // ข้อความของระบบ = ไม่มีเจ้าของ (ชื่อ "System" อย่างเดียวไม่พอ — คนตั้งชื่อนี้ไว้ก่อนก็ยังเป็นคน)
    const isSystem = !playerId && playerName === 'System';
    const displayName = isSystem ? playerName : buildDisplayPlayerName(playerId, playerName);
    const isSiteAdmin = !isSystem && isSiteAdminPlayer(playerId);

    if (isSystem) {
        if (/เข้าห้อง|ออกจากห้อง|หลุดการเชื่อมต่อ/i.test(message)) {
            messageType = 'presence';
        } else if (/Admin|สิทธิ์/i.test(message)) {
            messageType = 'admin';
        } else if (/คืนที่|กลางวัน|หมดคืน|หมดเวลา|โหวต|เกม Werewolf เริ่มแล้ว|เริ่มรอบใหม่|เกมจบ/i.test(message)) {
            messageType = 'phase';
        } else {
            messageType = 'system';
        }
    }

    const payload = {
        messageId: messageId,
        message: message,
        playerName: playerName,
        displayName: displayName,
        color: color,
        playerId: playerId,
        avatar: avatar,
        avatarFrame: avatarFrame || 'none',
        ...avatarImageField({ playerId, avatarImage }),
        isSiteAdmin: isSiteAdmin,
        messageType: messageType,
        timestamp: new Date().toLocaleTimeString('th-TH', { 
            hour: '2-digit', 
            minute: '2-digit', 
            second: '2-digit',
            hour12: false,
            timeZone: 'Asia/Bangkok'
        }),
        replyTo: replyTo
    };

    const room = roomManager.getRoom(roomId);
    if (room) {
        if (!Array.isArray(room.chatHistory)) {
            room.chatHistory = [];
        }
        room.chatHistory.push(payload);
        room.chatHistory = room.chatHistory.slice(-100);
    }

    io.to(roomId).emit('newMessage', payload);
    broadcastChatToAdmins(io, roomId, payload, 'public');
    // Insider: ผู้ดำเนินเกมบอทต้องอ่านแชท (ตอบคำถาม / จับคำที่ทายถูก)
    if (room && room.settings?.gameMode === 'insider' && room.gameState?.status === 'in_progress' && messageType === 'player') {
        insiderBots.schedule(room);
    }
}

/**
 * Send game log to room (no longer broadcasts to room, only stores for admin)
 * @param {Object} io - Socket.io instance
 * @param {string} roomId - Room ID
 * @param {string} message - Log message
 * @param {string} type - Log type: 'info', 'success', 'warning', 'error', 'vote', 'role', 'system'
 * @param {string} icon - Optional emoji icon
 * @param {string} haptic - Optional haptic feedback type
 */
function sendGameLog(io, roomId, message, type = 'info', icon = null, haptic = null) {
    const room = roomId ? roomManager.getRoom(roomId) : null;
    addServerLog(io, 'game', roomId, message, type, {
        gameMode: room?.settings?.gameMode || null
    });
}

const GAME_MODE_LOG_STYLES = {
    insider: { label: 'Insider', emoji: '🎯', badgeBg: 'rgba(52,152,219,0.18)', badgeColor: '#d6ebff' },
    werewolf: { label: 'Werewolf', emoji: '🐺', badgeBg: 'rgba(192,57,43,0.2)', badgeColor: '#ffd5d0' },
    blackmarket: { label: 'Black Market', emoji: '🎩', badgeBg: 'rgba(246,211,101,0.18)', badgeColor: '#fde68a' },
    spyfall: { label: 'Spyfall', emoji: '🕵️', badgeBg: 'rgba(26,188,156,0.18)', badgeColor: '#7bedd6' },
    undercover: { label: 'คำใครไม่เหมือน', emoji: '🫥', badgeBg: 'rgba(245,200,107,0.18)', badgeColor: '#fde68a' },
    coup: { label: 'Coup', emoji: '👑', badgeBg: 'rgba(124,58,237,0.2)', badgeColor: '#ddd6fe' },
    avalon: { label: 'อวาลอน', emoji: '🏰', badgeBg: 'rgba(37,99,235,0.2)', badgeColor: '#bfdbfe' },
    liar: { label: 'ไพ่โกหก', emoji: '🃏', badgeBg: 'rgba(220,38,38,0.2)', badgeColor: '#fecaca' },
    poker5: { label: 'ไพ่ 5 ใบ', emoji: '♠', badgeBg: 'rgba(22,101,52,0.25)', badgeColor: '#bbf7d0' },
    poker4: { label: 'สี่ใบเก', emoji: '♦', badgeBg: 'rgba(153,27,27,0.25)', badgeColor: '#fecaca' },
    pokdeng: { label: 'ป๊อกเด้ง', emoji: '🎴', badgeBg: 'rgba(245,200,107,0.2)', badgeColor: '#fde68a' },
    wavelength: { label: 'คลื่นความคิด', emoji: '📡', badgeBg: 'rgba(94,234,212,0.18)', badgeColor: '#99f6e4' },
    party: { label: 'ใครน่าจะ…', emoji: '🫵', badgeBg: 'rgba(239,83,80,0.2)', badgeColor: '#fecaca' },
    mystery: { label: 'ปริศนาฆาตกรรม', emoji: '🔎', badgeBg: 'rgba(239,83,80,0.2)', badgeColor: '#fecaca' },
    colorcards: { label: 'ไพ่ทิ้งสี', emoji: '🃏', badgeBg: 'rgba(56,189,248,0.2)', badgeColor: '#bae6fd' }
};
GAME_MODE_LOG_STYLES.codenames = { label: 'สายลับคำใบ้', emoji: '🕵️', badgeBg: 'rgba(96,165,250,0.2)', badgeColor: '#bfdbfe' };
GAME_MODE_LOG_STYLES.drawguess = { label: 'วาดแล้วทาย', emoji: '🎨', badgeBg: 'rgba(56,189,248,0.18)', badgeColor: '#bae6fd' };
GAME_MODE_LOG_STYLES.slave = { label: 'สลาฟ', emoji: '🃏', badgeBg: 'rgba(34,139,93,0.22)', badgeColor: '#c9f3dc' };
GAME_MODE_LOG_STYLES.setthi = { label: 'เศรษฐี', emoji: '💰', badgeBg: 'rgba(245,200,107,0.22)', badgeColor: '#fde68a' };
GAME_MODE_LOG_STYLES.hilo = { label: 'ไฮโล', emoji: '🎲', badgeBg: 'rgba(245,200,107,0.2)', badgeColor: '#fde68a' };
GAME_MODE_LOG_STYLES.fishprawncrab = { label: 'น้ำเต้าปูปลา', emoji: '🦀', badgeBg: 'rgba(229,57,53,0.2)', badgeColor: '#fecaca' };
GAME_MODE_LOG_STYLES.dummy = { label: 'ดัมมี่', emoji: '🃏', badgeBg: 'rgba(245,200,107,0.2)', badgeColor: '#fde68a' };
GAME_MODE_LOG_STYLES.liardice = { label: 'เต๋าโกหก', emoji: '🎲', badgeBg: 'rgba(229,57,53,0.2)', badgeColor: '#fecaca' };

function getGameModeLogStyle(gameMode) {
    const engine = getGameEngine(gameMode);
    const modeId = engine?.id || gameMode || 'insider';
    return GAME_MODE_LOG_STYLES[modeId] || {
        label: engine?.label || modeId,
        emoji: '🎮',
        badgeBg: 'rgba(255,255,255,0.1)',
        badgeColor: '#fff'
    };
}

function buildGameEndNotification(room) {
    if (!room?.gameState) {
        return null;
    }

    const mode = room.settings.gameMode;
    if (mode === 'slave') return slaveRuntime.gameEndNotification(room);
    const gameState = room.gameState;
    const playerCount = Array.isArray(gameState.players)
        ? gameState.players.length
        : (room.players?.length || 0);

    if (mode === 'werewolf') {
        const winner = gameState.winner;
        const winnerLabel = winner === 'werewolf'
            ? 'หมาป่า'
            : (winner === 'village' ? 'ชาวบ้าน' : (winner === 'fool' ? 'คนบ้า' : (winner === 'serialKiller' ? 'ฆาตกรต่อเนื่อง' : String(winner || 'ไม่ทราบ'))));
        return {
            chatMessage: `เกมจบ! ${winnerLabel} ชนะ (วันที่ ${gameState.dayNumber || 0})`,
            chatColor: winner === 'werewolf' ? '#e74c3c' : '#2ecc71',
            logMessage: `🐺 Werewolf จบ — ${winnerLabel} ชนะ · วัน ${gameState.dayNumber || 0} · ${playerCount} คน`,
            logType: winner === 'werewolf' ? 'error' : 'success',
            meta: { winner: winnerLabel, dayNumber: gameState.dayNumber || 0, playerCount }
        };
    }

    if (mode === 'blackmarket') {
        const winner = gameState.winner || {};
        const winnerName = winner.name || 'ไม่ทราบ';
        const winnerRole = winner.roleTitle || winner.roleId || '-';
        const reason = winner.reason || gameState.winner?.reason || '';
        return {
            chatMessage: `เกมจบ! ${winnerName} คุมโต๊ะ (${winnerRole})`,
            chatColor: '#f39c12',
            logMessage: `🎩 Black Market จบ — ${winnerName} ชนะ [${winnerRole}]${reason ? ` · ${reason}` : ''} · ${playerCount} คน`,
            logType: 'success',
            meta: { winnerName, winnerRole, reason, playerCount, roundNumber: gameState.roundNumber || 0 }
        };
    }

    if (mode === 'spyfall') {
        const winner = gameState.winner || {};
        const resultMsg = winner.team === 'citizens' ? 'จับสายลับได้!' : 'สายลับหลบรอด!';
        return {
            // เล่นหลายรอบ: บอกว่ารอบไหนจบ (ยังไม่จบเกม)
            chatMessage: `${winner.matchOver === false ? `จบรอบ ${winner.round}/${winner.totalRounds}!` : 'เกมจบ!'} ${winner.teamLabel || resultMsg} สถานที่: ${winner.locationName || gameState.locationName || '-'}`,
            chatColor: '#1abc9c',
            logMessage: `🕵️ Spyfall จบ — ${resultMsg} · ${winner.locationName || gameState.locationName || '-'} · ${playerCount} คน`,
            logType: winner.team === 'citizens' ? 'success' : 'warning',
            meta: {
                team: winner.team,
                location: winner.locationName || gameState.locationName,
                spyName: winner.spyName,
                playerCount
            }
        };
    }

    if (mode === 'undercover') {
        const winner = gameState.winner || {};
        const words = gameState.pair ? `${gameState.pair.civilian} / ${gameState.pair.undercover}` : '-';
        return {
            chatMessage: `เกมจบ! ${winner.name || 'จบเกม'} — คำของคนส่วนใหญ่ “${gameState.pair?.civilian || '-'}” · คำแปลก “${gameState.pair?.undercover || '-'}”`,
            chatColor: winner.team === 'civilians' ? '#38bdf8' : '#f5c86b',
            logMessage: `🫥 คำใครไม่เหมือน จบ — ${winner.name || '-'} · ${words} · ${playerCount} คน`,
            logType: winner.team === 'civilians' ? 'success' : 'warning',
            meta: { team: winner.team || null, reason: winner.reason || null, words, playerCount, round: gameState.round || 0 }
        };
    }

    if (mode === 'coup') {
        const winnerName = gameState.winner?.name || 'ไม่ทราบ';
        return {
            chatMessage: `เกมจบ! ${winnerName} เป็นผู้รอดคนสุดท้าย`,
            chatColor: '#f39c12',
            logMessage: `👑 Coup จบ — ${winnerName} ชนะ · ${playerCount} คน`,
            logType: 'success',
            meta: { winnerName, playerCount, turnNumber: gameState.turnNumber || 0 }
        };
    }

    if (mode === 'avalon') {
        const winner = gameState.winner || {};
        if (winner.abandoned || !winner.team) {
            return null;
        }
        const teamLabel = winner.team === 'good' ? 'ฝ่ายดี' : 'ฝ่ายร้าย';
        return {
            chatMessage: `เกมจบ! ${teamLabel}ชนะ — ${winner.text || ''}`,
            chatColor: winner.team === 'good' ? '#60a5fa' : '#ef4444',
            logMessage: `🏰 อวาลอน จบ — ${teamLabel}ชนะ · ${winner.text || ''} · ${playerCount} คน`,
            logType: winner.team === 'good' ? 'success' : 'warning',
            meta: { team: winner.team, reason: winner.reason || null, playerCount }
        };
    }

    if (mode === 'liar') {
        const winnerName = gameState.winner?.name || 'ไม่ทราบ';
        return {
            chatMessage: `เกมจบ! ${winnerName} เป็นผู้รอดคนสุดท้าย`,
            chatColor: '#ef4444',
            logMessage: `🃏 ไพ่โกหก จบ — ${winnerName} ชนะ · ${playerCount} คน`,
            logType: 'success',
            meta: { winnerName, playerCount, roundNumber: gameState.roundNumber || 0 }
        };
    }

    if (isPokerMode(mode)) {
        const winnerName = gameState.winner?.name || 'ไม่ทราบ';
        const label = mode === 'poker4' ? 'สี่ใบเก' : 'ไพ่ 5 ใบ';
        return {
            chatMessage: `มือนี้ ${winnerName} ชนะกอง ${gameState.lastResult?.pot || 0}`,
            chatColor: '#d4a017',
            logMessage: `♠ ${label} — ${winnerName} ชนะมือที่ ${gameState.handNumber || 1}`,
            logType: 'success',
            meta: { winnerName, playerCount, handNumber: gameState.handNumber || 0 }
        };
    }

    if (mode === 'pokdeng') {
        return pokdengRuntime.gameEndNotification(room);
    }

    if (mode === 'codenames') {
        return codenamesRuntime.gameEndNotification(room);
    }

    if (mode === 'wavelength') {
        return wavelengthRuntime.gameEndNotification(room);
    }
    if (mode === 'party') {
        return partyRuntime.gameEndNotification(room);
    }
    if (mode === 'mystery') {
        return mysteryRuntime.gameEndNotification(room);
    }
    if (diceRuntime.isMode(mode)) {
        return diceRuntime.gameEndNotification(room);
    }
    if (dummyRuntime.isMode(mode)) {
        return dummyRuntime.gameEndNotification(room);
    }
    if (liarDiceRuntime.isMode(mode)) {
        return liarDiceRuntime.gameEndNotification(room);
    }

    if (mode === 'drawguess') {
        return drawguessRuntime.gameEndNotification(room);
    }

    if (mode === 'colorcards') {
        return colorcardsRuntime.gameEndNotification(room);
    }

    if (mode === 'setthi') {
        return setthiRuntime.gameEndNotification(room);
    }

    if (mode === 'insider' && gameState.resultVote2) {
        const result = gameState.resultVote2;
        const traitorName = result.finalTraitorName || 'ไม่ทราบ';
        const citizensWon = !!result.hasWon;
        if (result.everyoneLoses) {
            return {
                chatMessage: 'เกมจบ! หมดเวลา — ทุกคนแพ้',
                chatColor: '#9b59b6',
                logMessage: `🎯 Insider จบ — หมดเวลา ทายคำไม่ได้ ทุกคนแพ้ (คนแอบรู้คำ: ${traitorName}) · ${playerCount} คน`,
                logType: 'error',
                meta: { citizensWon: false, everyoneLoses: true, traitor: traitorName, playerCount, word: gameState.word || null }
            };
        }
        return {
            chatMessage: `เกมจบ! ${citizensWon ? 'คนทายชนะ!' : 'คนแอบรู้คำชนะ!'}`,
            chatColor: '#9b59b6',
            logMessage: citizensWon
                ? `🎯 Insider จบ — คนทายชนะ! (คนแอบรู้คำ: ${traitorName}) · ${playerCount} คน`
                : `🎯 Insider จบ — คนแอบรู้คำชนะ! (คนแอบรู้คำ: ${traitorName}) · ${playerCount} คน`,
            logType: citizensWon ? 'success' : 'error',
            meta: { citizensWon, traitor: traitorName, playerCount, word: gameState.word || null }
        };
    }

    return null;
}

// options.chat === false: จดแค่ log หลังบ้าน ไม่ส่งข้อความในห้อง (เช่นโป๊กเกอร์ที่จบทุกมือ)
function notifyGameEndAfterRecord(room, options = {}) {
    if (!room?.roomId) return;
    invalidateAdminSnapshot(); // สถิติเพิ่งเปลี่ยน
    const notification = buildGameEndNotification(room);
    const style = getGameModeLogStyle(room.settings.gameMode);
    const people = summarizeRoomPeople(room);
    const activity = { participantIds:people.humanIds, ...roundMarks(room) };
    if (!notification) {
        // ทุกเกมต้องมีบรรทัด "จบเกม" แม้ไม่มีสรุปผล (เช่นโหมดใหม่ที่ยังไม่มี gameEndNotification)
        addServerLog(io, 'game', room.roomId, `${style.emoji} ${style.label} จบเกม · ${people.total} คน`, 'success', {
            gameMode: room.settings.gameMode,
            meta: { event: 'game_end', ...activity, playerCount: people.total, humans: people.humans, bots: people.bots }
        });
        return;
    }

    if (options.chat !== false) {
        sendChatMessageToRoom(io, room.roomId, 'System', notification.chatMessage, notification.chatColor);
    }
    // ผลเกม "แพ้หมด" ไม่ใช่ error ของระบบ — ไม่ให้ไปปนถัง Error
    const logType = notification.logType === 'error' ? 'warning' : (notification.logType || 'success');
    addServerLog(io, 'game', room.roomId, notification.logMessage, logType, {
        gameMode: room.settings.gameMode,
        meta: { event:'game_end', ...activity, humans:people.humans, bots:people.bots, ...(notification.meta || {}) }
    });
}

// คน/บอทในโต๊ะ — ใช้คนที่อยู่ในเกม (gameState.players) ก่อน ไม่มีก็ใช้คนในห้อง
function summarizeRoomPeople(room) {
    const inGame = Array.isArray(room?.gameState?.seats) && room.gameState.seats.length
        ? room.gameState.seats
        : Array.isArray(room?.gameState?.players) && room.gameState.players.length
        ? room.gameState.players
        : (room?.players || []);
    const ids = new Set();
    const names = [];
    const humanIds = [];
    let bots = 0;
    inGame.forEach(player => {
        const playerId = player.playerId || player.id;
        if (!playerId || ids.has(playerId)) return;
        ids.add(playerId);
        const isBot = playerManager.isBotPlayerId(playerId);
        if (isBot) bots += 1;
        else humanIds.push(String(playerId));
        names.push(`${player.playerName || player.name || playerId}${isBot ? ' 🤖' : ''}`);
    });
    return { total: ids.size, humans: ids.size - bots, bots, names, humanIds };
}

// ตั้งค่าห้องแบบย่อสำหรับ log เริ่มเกม — ไม่เอารหัสผ่านห้อง
const START_LOG_SETTING_SKIP = new Set(['password', 'locked', 'gameMode', 'name']);
function summarizeRoomSettings(settings = {}) {
    const parts = [];
    Object.entries(settings || {}).forEach(([key, value]) => {
        if (START_LOG_SETTING_SKIP.has(key) || value === undefined || value === null || value === '') return;
        if (Array.isArray(value)) {
            if (value.length) parts.push(`${key}=${value.slice(0, 12).join('/')}`);
        } else if (typeof value !== 'object' && value !== false) {
            parts.push(`${key}=${value}`);
        }
    });
    return parts.slice(0, 16).join(', ').slice(0, 380);
}

// ป้ายประจำรอบ: บรรทัดเริ่ม จบ หยุด และการใช้ /m ของรอบเดียวกันมีรหัสตรงกัน
// รอบที่ใช้ /m แก้เกมจึงตัดออกจากยอดหน้าแอดมินได้ทั้งรอบ ไม่ใช่แค่บรรทัดจบ
function roundMarks(room) {
    const state = room?.gameState;
    return { gameId:state?.gameId || state?.playId || null, debugUsed:!!state?.debugUsed };
}

function logGameStartFromRoom(room, extra = '') {
    if (!room?.roomId) {
        return;
    }
    // บางเกมใช้ state เดิมเล่นรอบต่อไป จึงออกรหัสใหม่ทุกครั้งที่เริ่ม (เศรษฐี/สลาฟมี gameId ของตัวเอง)
    if (room.gameState) room.gameState.playId = uuidv4();

    const style = getGameModeLogStyle(room.settings.gameMode);
    const people = summarizeRoomPeople(room);
    const playerCount = people.total || room.players.filter(player => player.socketId).length;
    addServerLog(
        io,
        'game',
        room.roomId,
        `${style.emoji} ${style.label} เริ่มเกม (${playerCount} คน${people.bots ? `, บอท ${people.bots}` : ''})${extra}`,
        'success',
        {
            gameMode: room.settings.gameMode,
            meta: {
                participantIds:people.humanIds,
                ...roundMarks(room),
                playerCount,
                humans: people.humans,
                bots: people.bots,
                players: people.names.join(', ').slice(0, 380),
                settings: summarizeRoomSettings(room.settings),
                event: 'game_start'
            }
        }
    );
}

/**
 * Add a server activity log
 * @param {Object} io - Socket.io instance  
 * @param {string} category - Log category: 'join', 'leave', 'game', 'admin', 'error', 'chat', 'system'
 * @param {string} roomId - Room ID (optional)
 * @param {string} message - Log message
 * @param {string} type - Log type: 'info', 'success', 'warning', 'error'
 * @param {Object} [options] - Optional: { gameMode, meta }
 */
function addServerLog(io, category, roomId, message, type = 'info', options = {}) {
    if (category === 'error' && !options.counted) healthWatch.countError(message);
    try {
        const room = roomId ? roomManager.getRoom(roomId) : null;
        const roomName = options.roomName || (room ? room.name : roomId || 'ระบบ');
        const gameMode = options.gameMode || room?.settings?.gameMode || null;
        const modeStyle = gameMode ? getGameModeLogStyle(gameMode) : null;
        let meta = options.meta && typeof options.meta === 'object' ? { ...options.meta } : null;
        if(meta?.playerId && !meta.playerName){const actor=playerManager.getPlayer(meta.playerId);if(actor)meta={...meta,playerName:actor.playerName};}

        // บรรทัดระหว่างเล่นที่บอทเป็นคนทำ → ติดป้าย bot (ไม่ขึ้นมุมมอง "สำคัญ" + มีเพดานต่อห้องของตัวเอง)
        if (category === 'game' && room && !(meta && (meta.bot !== undefined || meta.isBot !== undefined))
            && !serverLogStore.KEY_EVENTS.has(meta?.event) && isBotActorLine(room, message)) {
            meta = { ...(meta || {}), bot: true };
        }

        const logEntry = serverLogStore.add({
            timestamp: new Date().toISOString(),
            category,
            roomId: roomId || null,
            roomName,
            gameMode,
            gameModeLabel: options.gameModeLabel || (modeStyle ? `${modeStyle.emoji} ${modeStyle.label}` : null),
            message,
            type,
            meta
        });
        if (!logEntry) return null;

        adminSockets.forEach(socketId => {
            io.to(socketId).emit('adminLog', logEntry);
        });
        return logEntry;
    } catch (error) {
        // จด log ไม่ได้ ห้ามทำเกมพัง
        console.error('[serverLogs] add failed:', error.message);
        return null;
    }
}

// ใครเป็นคนทำในบรรทัดนี้: ชื่อผู้เล่นที่โผล่ก่อนสุดในข้อความ (history ของทุกเกมขึ้นต้นด้วยชื่อคนทำ)
function isBotActorLine(room, message) {
    const players = Array.isArray(room.players) ? room.players : [];
    if (!players.some(player => playerManager.isBotPlayerId(player.playerId))) return false;
    const text = String(message || '');
    let firstIndex = Infinity;
    let firstLength = 0;
    let actorIsBot = false;
    players.forEach(player => {
        const name = String(player.playerName || '').trim();
        if (!name) return;
        const index = text.indexOf(name);
        // ชื่อซ้อนกัน ("บอท" กับ "บอท2") ตำแหน่งเดียวกัน → เอาชื่อที่ยาวกว่า
        if (index >= 0 && (index < firstIndex || (index === firstIndex && name.length > firstLength))) {
            firstIndex = index;
            firstLength = name.length;
            actorIsBot = playerManager.isBotPlayerId(player.playerId);
        }
    });
    if (firstIndex !== Infinity) return actorIsBot;
    return /\[🤖|บอท/.test(text);
}

/**
 * ตาข่ายกันเซิร์ฟเวอร์ล้มทั้งตัว
 *
 * socket.io ไม่ได้ห่อ handler ด้วย try/catch — ถ้า handler ตัวไหน throw
 * error จะลอยขึ้นไปเป็น uncaughtException แล้ว Node ปิดโปรเซสทิ้ง
 * (ทดสอบแล้ว: throw ครั้งเดียวโปรเซสตายทันที)
 * แปลว่าบัคจุดเดียวในห้องเดียว = ผู้เล่น "ทุกห้อง" หลุดพร้อมกัน แล้วรอ Render บูตใหม่
 *
 * ตรงนี้เลยเลือกจดบันทึกแล้วอยู่ต่อ ดีกว่าตัดทุกคนกลางเกม
 * (พังจริงระดับ OOM ยังจบโปรเซสเองอยู่ดี Render จะรีสตาร์ตให้)
 */
// stdout/stderr ปิดไปแล้ว (เช่น โปรเซสแม่ที่เปิดเซิร์ฟเวอร์ตายไป) — เขียน log ไม่ได้อีกแล้ว
// ห้ามจด error ตัวนี้ซ้ำ: console.error → EPIPE → uncaughtException → console.error … วนไม่จบ กิน CPU ~90%
function isBrokenOutputPipe(error) {
    return Boolean(error) && (error.code === 'EPIPE' || error.code === 'ERR_STREAM_DESTROYED');
}

function installCrashGuards() {
    [process.stdout, process.stderr].forEach(stream => {
        stream.on('error', error => {
            if (!isBrokenOutputPipe(error)) throw error;
        });
    });

    process.on('uncaughtException', error => {
        if (isBrokenOutputPipe(error)) return;
        console.error('[FATAL] uncaughtException — เซิร์ฟเวอร์ทำงานต่อ:', error);
        try {
            addServerLog(io, 'error', null, `เซิร์ฟเวอร์เจอ error ที่ไม่ถูกดัก: ${error.message}`, 'error');
        } catch (logError) {
            console.error('[FATAL] จดบันทึก error ไม่ได้:', logError.message);
        }
    });

    process.on('unhandledRejection', reason => {
        const error = reason instanceof Error ? reason : new Error(String(reason));
        console.error('[FATAL] unhandledRejection — เซิร์ฟเวอร์ทำงานต่อ:', error);
        try {
            addServerLog(io, 'error', null, `Promise ที่ไม่ถูกดัก: ${error.message}`, 'error');
        } catch (logError) {
            console.error('[FATAL] จดบันทึก error ไม่ได้:', logError.message);
        }
    });
}

installCrashGuards();

/**
 * ลงทะเบียน socket handler แบบกัน error ไม่ให้ลามออกนอกคนที่กด
 *
 * socket.io ไม่ห่อ handler ด้วย try/catch — throw ข้างในลอยไปถึง uncaughtException
 * ถึงจะมี crash guard รับไว้แล้ว แต่ error ก็ยัง "หลุดกรอบ" ของคนที่กด
 * และถ้า handler นั้นมี callback ฝั่ง client จะค้างรอ ack ที่ไม่มีวันมา
 *
 * safeOn ทำให้ error กลายเป็นเรื่องของคนกดคนเดียว:
 *   - จดบันทึกพร้อมชื่อ event / playerId / roomId ให้ตามรอยได้
 *   - ถ้ามี callback ตอบ { success:false } กลับไป ไม่ปล่อยให้ค้าง
 *   - ผู้เล่นคนอื่นในห้อง (และห้องอื่น) ไม่รู้สึกอะไรเลย
 */
// error ใน timer/บอท/engine ที่เดิมแค่ console.error — ให้ขึ้นแท็บ Logs พร้อมห้อง/โหมดเกมด้วย
// กันสแปม: error ข้อความเดียวกันในห้องเดียวกัน จดได้ครั้งเดียวต่อ 30 วิ · true = จดแล้ว
const gameErrorThrottle = new Map(); // key → จดซ้ำได้อีกเมื่อไร
function reportGameError(roomOrId, label, error, quietMs = 30000) {
    try {
        const roomId = roomOrId && typeof roomOrId === 'object' ? roomOrId.roomId : (roomOrId || null);
        const message = error?.message || String(error);
        healthWatch.countError(`${label}: ${message}`); // นับทุกครั้ง แม้ log จดแค่บรรทัดเดียว
        const key = `${roomId}|${label}|${message}`;
        const now = Date.now();
        if (now < (gameErrorThrottle.get(key) || 0)) return false;
        gameErrorThrottle.set(key, now + quietMs);
        if (gameErrorThrottle.size > 500) {
            gameErrorThrottle.forEach((until, entryKey) => { if (now > until) gameErrorThrottle.delete(entryKey); });
        }
        let phase = null;
        try {
            const state = roomId ? roomManager.getRoom(roomId)?.gameState : null;
            phase = state?.phase || state?.status || null;
        } catch (stateError) { /* ห้องพังจนอ่านสถานะไม่ได้ ก็ยังต้องจด */ }
        addServerLog(io, 'error', roomId, `${label}: ${message}`, 'error', { counted: true, meta: { event: 'game_error', phase } });
    } catch (logError) {
        console.error('[serverLogs] reportGameError failed:', logError.message);
    }
    return true;
}

// งานประจำที่ไล่ทำทุกห้อง: ห้องที่พังไม่หยุดห้องอื่น · ห้องเดิมพังทุกรอบ จดไม่ถี่กว่าทุก 10 นาที
const ROOM_LOOP_QUIET_MS = 10 * 60 * 1000;
function roomLoopFailed(roomOrId, label, error) {
    if (!reportGameError(roomOrId, label, error, ROOM_LOOP_QUIET_MS)) return;
    console.error(`${label}:`, (roomOrId && roomOrId.roomId) || roomOrId, error?.message || error);
}
function forOneRoom(roomOrId, label, work) {
    try {
        work();
    } catch (error) {
        roomLoopFailed(roomOrId, label, error);
    }
}
roomManager.onRoomError(roomLoopFailed);

const SAFE_SOCKET_HANDLER = Symbol('safeSocketHandler');

function safeOn(socket, eventName, handler) {
    socket.on(eventName, wrapSocketHandler(socket, eventName, handler));
}

// ห่อ socket.on ทุกตัวของ connection นี้ด้วยตาข่ายเดียวกับ safeOn
// เดิม handler ที่ลงทะเบียนด้วย socket.on ตรงๆ (เกือบ 60 ตัว: werewolf/blackmarket/spyfall/admin/เริ่มเกม ฯลฯ)
// throw แล้วไม่มี log หลังบ้านเลย — ไปโผล่แค่ uncaughtException ไม่มีห้อง/โหมดเกม
function guardSocketHandlers(socket) {
    const rawOn = socket.on.bind(socket);
    socket.on = function(eventName, handler) {
        if (typeof handler !== 'function' || handler[SAFE_SOCKET_HANDLER]) return rawOn(eventName, handler);
        return rawOn(eventName, wrapSocketHandler(socket, eventName, handler));
    };
}

// ===== กันยิงรัว: โควตาเยอะกว่าที่คนกดจริงหลายเท่า =====
const TOO_FAST = 'เร็วเกินไป รอสักครู่แล้วลองใหม่';
const TAB_QUOTA = [400, 10 * 1000];
// คำสั่งที่มีโควตาของตัวเอง ไม่กินโควตารวมของแท็บ
const EVENT_QUOTAS = new Map([
    ['drawguess_stroke', [3000, 10 * 1000]], // วินาทีละ 25 ครั้งตอนลากเส้น · เน็ตค้างแล้วเส้นที่ค้างอยู่มาพร้อมกันหมด
    ['sendMessage', [20, 10 * 1000]],
    ['joinRoom', [60, MINUTE_MS]],
    ['leaveRoom', [60, MINUTE_MS]],
    ['setRoom', [60, MINUTE_MS]],
    ['updateRoom', [60, MINUTE_MS]]
]);

/** โควตาต่อที่อยู่ — ทั้งโรงเรียนหรือมือถือค่ายเดียวกันอาจใช้ที่อยู่เดียวกัน จึงต้องให้เยอะ · เครื่องของเซิร์ฟเวอร์เองไม่นับ */
function allowAddress(what, address, max, windowMs) {
    return /^(::1|(::ffff:)?127\.0\.0\.1)$/.test(address) || rateLimit.allow(`${what}@${address}`, max, windowMs);
}

/** นับทุกคำสั่งที่เข้ามาทาง socket นี้ ที่เกินโควตาไม่ถึง handler แต่คนกดยังได้คำตอบ */
function limitSocketEvents(socket) {
    const address = socketAddress(socket);
    socket.use(([event, ...args], next) => {
        const quota = EVENT_QUOTAS.get(event);
        const within = quota ? rateLimit.allow(`${event}:${socket.playerId || socket.id}`, ...quota) : rateLimit.allow('tab:' + socket.id, ...TAB_QUOTA);
        if (within && allowAddress('events', address, 20000, 10 * 1000)) return next();
        const done = args.at(-1);
        if (typeof done === 'function') done({ success: false, error: TOO_FAST });
        else if (event === 'sendMessage') socket.emit('chatError', { message: TOO_FAST });
    });
}

function wrapSocketHandler(socket, eventName, handler) {
    const wrapped = function(...args) {
        const done = typeof args[args.length - 1] === 'function' ? args[args.length - 1] : null;

        const report = error => {
            console.error(`[socket:${eventName}] player=${socket.playerId || '-'} room=${socket.roomId || '-'}`, error);
            try {
                const room = socket.roomId ? roomManager.getRoom(socket.roomId) : null;
                addServerLog(io, 'error', socket.roomId || null,
                    `event "${eventName}" ล้มเหลว: ${error?.message || error}`, 'error',
                    { meta: { event: 'socket_error', socketEvent: eventName, playerId: socket.playerId || null, phase: room?.gameState?.phase || room?.gameState?.status || null } });
            } catch (logError) {
                console.error('[socket] จดบันทึก error ไม่ได้:', logError.message);
            }
            if (done) {
                try {
                    done({ success: false, error: 'เกิดข้อผิดพลาดในระบบ ลองใหม่อีกครั้ง' });
                } catch (callbackError) {
                    console.error('[socket] ตอบ callback ไม่ได้:', callbackError.message);
                }
            }
        };

        try {
            const result = handler.apply(this, args);
            // handler ที่เป็น async: จับ rejection ด้วย ไม่งั้นหลุดไป unhandledRejection
            if (result && typeof result.catch === 'function') {
                result.catch(report);
            }
        } catch (error) {
            report(error);
        }
    };
    wrapped[SAFE_SOCKET_HANDLER] = true;
    return wrapped;
}

// ===== Ghost Admin god view =====
// แอดมินดูได้ทุกอย่างในเกม (บทบาท/สถานะ/ไพ่) ยกเว้นข้อมูลบัญชี และไพ่สลาฟ (ต้องใช้ /m ซึ่งตัดสถิติรอบนั้น)
const OBSERVER_SECRET_KEYS = new Set(['recoveryCode', 'googleSub', 'googleEmail', 'password', 'passwordHash', 'token', 'sessionId', 'socketId', 'ip', 'ipAddress', 'userAgent']);
const OBSERVER_SLAVE_PRIVATE_KEYS = new Set(['hand', 'hands', 'deck', 'returns']);
function observerSanitize(value, options, depth = 0, stack = new Set()) {
    if (value === null || value === undefined || typeof value === 'boolean') return value;
    if (typeof value === 'number') return Number.isFinite(value) ? value : null;
    if (typeof value === 'string') return value.length > 400 ? value.slice(0, 400) + '…' : value;
    if (typeof value !== 'object') return undefined;
    if (value instanceof Date) return value.toISOString();
    const ctor = value.constructor && value.constructor.name;
    if (ctor === 'Timeout' || ctor === 'Immediate' || ctor === 'Socket' || ctor === 'Server') return undefined;
    if (stack.has(value)) return '[อ้างอิงวนซ้ำ]';
    if (depth >= 7) return '[ซ้อนลึกเกินไป]';
    stack.add(value);
    let out;
    const source = value instanceof Map ? Object.fromEntries(value) : value instanceof Set ? [...value] : value;
    if (Array.isArray(source)) {
        out = source.slice(0, 80).map(item => observerSanitize(item, options, depth + 1, stack)).map(item => item === undefined ? null : item);
        if (source.length > 80) out.push(`…อีก ${source.length - 80} รายการ`);
    } else {
        out = {};
        for (const [key, item] of Object.entries(source)) {
            if (OBSERVER_SECRET_KEYS.has(key)) continue;
            if (options.redactSlaveHands && OBSERVER_SLAVE_PRIVATE_KEYS.has(key)) {
                if (Array.isArray(item)) out[key + 'Count'] = item.length;
                continue;
            }
            const clean = observerSanitize(item, options, depth + 1, stack);
            if (clean !== undefined) out[key] = clean;
        }
    }
    stack.delete(value);
    return out;
}
function observerLabel(value) {
    if (value === null || value === undefined || value === '') return null;
    if (typeof value !== 'object') return String(value);
    return value.name || value.label || value.title || value.id || null;
}
function buildAdminObserverSnapshot(room) {
    const state = room.gameState || {};
    const mode = room.settings?.gameMode || null;
    const options = { redactSlaveHands: mode === 'slave' };
    const statePlayers = Array.isArray(state.players) ? state.players : [];
    const seats = Array.isArray(state.seats) ? state.seats : [];
    const roleMaps = [state.roles, state.playerRoles, state.assignments].filter(map => map && typeof map === 'object' && !Array.isArray(map));
    const IDENTITY_KEYS = new Set(['playerId', 'id', 'playerName', 'name', 'displayName', 'color', 'avatar', 'avatarFrame', 'avatarImage', 'socketId', 'permission']);
    const players = room.players.map(member => {
        const entry = statePlayers.find(p => p && (p.playerId === member.playerId || p.id === member.playerId))
            || seats.find(p => p && (p.playerId === member.playerId || p.id === member.playerId)) || {};
        const mapped = roleMaps.map(map => map[member.playerId]).find(Boolean);
        const role = observerLabel(entry.role ?? entry.roleId ?? entry.character ?? entry.identity ?? mapped);
        const team = observerLabel(entry.team ?? entry.faction ?? entry.side ?? (typeof entry.role === 'object' ? entry.role?.team : null));
        const alive = entry.alive === false || entry.isAlive === false || entry.dead === true || entry.eliminated === true ? false
            : (entry.alive === true || entry.isAlive === true ? true : null);
        const details = {};
        for (const [key, item] of Object.entries(entry)) {
            if (IDENTITY_KEYS.has(key) || OBSERVER_SECRET_KEYS.has(key) || ['role', 'team', 'alive', 'isAlive'].includes(key)) continue;
            if (options.redactSlaveHands && OBSERVER_SLAVE_PRIVATE_KEYS.has(key)) { if (Array.isArray(item)) details[key + 'Count'] = item.length; continue; }
            if (item === null || ['string', 'number', 'boolean'].includes(typeof item)) details[key] = typeof item === 'string' && item.length > 120 ? item.slice(0, 120) + '…' : item;
            else if (Array.isArray(item)) details[key] = item.length <= 12 && item.every(v => v === null || typeof v !== 'object' || observerLabel(v))
                ? item.map(v => (v && typeof v === 'object') ? observerLabel(v) : v) : `[${item.length} รายการ]`;
            else if (item && typeof item === 'object' && observerLabel(item)) details[key] = observerLabel(item);
        }
        return {
            playerId: member.playerId,
            name: buildDisplayPlayerName(member.playerId, member.playerName),
            color: member.color || null,
            online: !!member.socketId,
            isHost: member.playerId === room.admin,
            role, team, alive, details
        };
    });
    const timerKey = ['phaseEndsAt', 'countdownEndsAt', 'endsAt', 'deadline', 'turnEndsAt', 'timerEndsAt', 'voteEndsAt'].find(key => Number(state[key]) > 0);
    return {
        roomId: room.roomId,
        roomName: room.name,
        gameMode: mode,
        gameModeLabel: getGameEngine(mode).label || mode,
        status: roomManager.getRoomGameStatusLabel(room),
        inProgress: roomManager.isRoomGameInProgress(room),
        phase: state.phase || state.status || null,
        round: state.round || state.day || state.night || null,
        endsAt: timerKey ? Number(state[timerKey]) : null,
        word: typeof state.word === 'string' ? state.word : (observerLabel(state.location) || observerLabel(state.secretWord) || null),
        players,
        history: (Array.isArray(state.history) ? state.history : Array.isArray(state.log) ? state.log : []).slice(-40)
            .map(item => typeof item === 'string' ? item : (item && (item.text || item.message || item.summary)) || JSON.stringify(observerSanitize(item, options))),
        state: observerSanitize(state, options) || {},
        slaveHandsHidden: options.redactSlaveHands,
        at: Date.now()
    };
}

/** การตั้งค่าห้องเท่าที่ทุกคนในห้องเห็นได้ — รหัสห้องกับคำที่ตั้งเอง หัวห้องขอดูผ่าน getRoomSecrets */
function publicRoomSettings({ password, drawguessCustomWords, ...settings }) {
    return { ...settings, drawguessCustomCount: drawguessCustomWords?.length || 0 };
}

function buildRoomUpdatePayload(room) {
    const gameEngine = getGameEngine(room.settings.gameMode);
    const gameStatus = roomManager.getRoomGameStatusLabel(room);

    return {
        roomId: room.roomId,
        roomName: room.name,
        players: room.players.map(player => ({
            playerId: player.playerId,
            playerName: player.playerName,
            displayName: buildDisplayPlayerName(player.playerId, player.playerName),
            color: player.color,
            avatar: player.avatar,
            avatarFrame: player.avatarFrame,
            ...avatarImageField(player),
            isSiteAdmin: isSiteAdminPlayer(player.playerId),
            permission: player.permission,
            online: !!player.socketId
        })),
        playerCount: roomManager.getOnlinePlayerCount(room),
        onlineCount: roomManager.getOnlinePlayerCount(room),
        totalPlayerCount: room.players.length,
        admin: room.admin,
        locked: room.settings.locked,
        gameMode: room.settings.gameMode,
        gameModeLabel: gameEngine.label,
        gameStatus,
        kicked: room.kicked || [],
        settings: publicRoomSettings(room.settings)
    };
}

function buildWerewolfStatePayload(room, playerId, options = {}) {
    if (!room || room.settings.gameMode !== 'werewolf') {
        return null;
    }

    finalizeWerewolfGameIfNeeded(room);
    const engine = getGameEngine('werewolf');
    return engine.buildClientState(room, playerId, options);
}

function buildBlackMarketStatePayload(room, playerId) {
    if (!room || room.settings.gameMode !== 'blackmarket') {
        return null;
    }

    finalizeBlackMarketGameIfNeeded(room);
    const engine = getGameEngine('blackmarket');
    return engine.buildClientState(room, playerId);
}

function buildSpyfallStatePayload(room, playerId) {
    if (!room || room.settings.gameMode !== 'spyfall') {
        return null;
    }

    finalizeSpyfallGameIfNeeded(room);
    const engine = getGameEngine('spyfall');
    return engine.buildClientState(room, playerId);
}

function buildWerewolfAdminRevealPayload(room) {
    if (!room || room.settings.gameMode !== 'werewolf') {
        return null;
    }

    const engine = getGameEngine('werewolf');
    const roleDefinitions = engine.ROLE_DEFINITIONS || {};
    const players = Array.isArray(room.gameState?.players)
        ? room.gameState.players.map(player => {
            const roleInfo = player.roleInfo || roleDefinitions[player.role] || null;
            return {
                playerId: player.playerId,
                name: buildDisplayPlayerName(player.playerId, player.name || player.playerName || resolveDisplayPlayerName(player.playerId, 'Unknown')),
                roleId: player.role || '',
                roleName: roleInfo?.thaiName || player.role || '-',
                team: roleInfo?.team || '-',
                alive: player.alive !== false
            };
        })
        : [];

    return {
        roomId: room.roomId,
        roomName: room.name,
        phase: room.gameState?.phase || 'lobby',
        dayNumber: Number(room.gameState?.dayNumber || 0),
        players
    };
}

function isWerewolfNightChatEligible(room, playerId) {
    if (!room || room.settings.gameMode !== 'werewolf' || room.gameState?.phase !== 'night' || !playerId) {
        return false;
    }

    const gamePlayer = room.gameState.players.find(player => player.playerId === playerId);
    return !!gamePlayer && gamePlayer.alive !== false && ['werewolf', 'alphaWolf'].includes(gamePlayer.role);
}

function isWerewolfTeamMember(room, playerId) {
    if (!room || room.settings.gameMode !== 'werewolf' || !playerId) {
        return false;
    }
    const gamePlayer = room.gameState?.players?.find(player => player.playerId === playerId);
    return !!gamePlayer && ['werewolf', 'alphaWolf'].includes(gamePlayer.role);
}

function buildWerewolfChatHistory(room, playerId) {
    if (!room || room.settings.gameMode !== 'werewolf') {
        return room?.chatHistory || [];
    }

    const publicHistory = Array.isArray(room.chatHistory) ? room.chatHistory : [];
    // ประวัติแชทหมาป่า: ให้สมาชิกทีมหมาป่าเห็นได้ทุกเฟส (ไม่ผูกกับ night) — กัน reconnect กลางวันแล้วแชทหาย
    const wolfHistory = isWerewolfTeamMember(room, playerId) && Array.isArray(room.werewolfChatHistory)
        ? room.werewolfChatHistory
        : [];
    const ghostHistory = isWerewolfGhostChatMember(room, playerId) && Array.isArray(room.werewolfGhostChatHistory)
        ? room.werewolfGhostChatHistory
        : [];

    return roomManager.mergeChats(publicHistory, wolfHistory, ghostHistory);
}

/**
 * Full room transcript for the admin dashboard: public chat plus the hidden
 * werewolf night chat, merged in send order and tagged by channel.
 */
function buildAdminChatHistory(room) {
    if (!room) {
        return [];
    }

    const publicHistory = (Array.isArray(room.chatHistory) ? room.chatHistory : [])
        .map(entry => ({ ...entry, channel: 'public' }));
    const wolfHistory = (Array.isArray(room.werewolfChatHistory) ? room.werewolfChatHistory : [])
        .map(entry => ({ ...entry, channel: 'werewolf' }));
    const ghostHistory = (Array.isArray(room.werewolfGhostChatHistory) ? room.werewolfGhostChatHistory : [])
        .map(entry => ({ ...entry, channel: 'ghost' }));

    return roomManager.mergeChats(publicHistory, wolfHistory, ghostHistory);
}

function emitWerewolfChatHistory(room, targetSocketId, playerId) {
    if (!room || room.settings.gameMode !== 'werewolf' || !targetSocketId) {
        return;
    }

    io.to(targetSocketId).emit('werewolfChatSync', buildWerewolfChatHistory(room, playerId));
}

function sendWerewolfNightTeamMessage(io, room, player, message, replyTo = null) {
    if (!room || room.settings.gameMode !== 'werewolf') {
        return;
    }

    const messageId = `${MESSAGE_ID_PREFIX}${nextMessageId++}`;
    const displayName = buildDisplayPlayerName(player.playerId, player.playerName);
    const payload = {
        messageId,
        message,
        playerName: player.playerName,
        displayName,
        color: player.color,
        playerId: player.playerId,
        avatar: player.avatar || '👤',
        avatarFrame: player.avatarFrame || 'none',
        ...avatarImageField(player),
        isSiteAdmin: isSiteAdminPlayer(player.playerId),
        messageType: 'wolf-team',
        timestamp: new Date().toLocaleTimeString('th-TH', {
            hour: '2-digit',
            minute: '2-digit',
            second: '2-digit',
            hour12: false,
            timeZone: 'Asia/Bangkok'
        }),
        replyTo
    };

    if (!Array.isArray(room.werewolfChatHistory)) {
        room.werewolfChatHistory = [];
    }
    room.werewolfChatHistory.push(payload);
    room.werewolfChatHistory = room.werewolfChatHistory.slice(-100);

    room.players.forEach(roomPlayer => {
        if (roomPlayer.socketId && isWerewolfNightChatEligible(room, roomPlayer.playerId)) {
            io.to(roomPlayer.socketId).emit('newMessage', payload);
        }
    });

    broadcastChatToAdmins(io, room.roomId, payload, 'werewolf');
}

// ===== แชทผี: คนตายคุยกันเองได้ คนที่ยังมีชีวิตไม่ได้รับเลย =====
function isWerewolfGhostChatMember(room, playerId) {
    if (!room || room.settings.gameMode !== 'werewolf' || !playerId || !room.gameState) {
        return false;
    }
    if (room.gameState.winner || !['night', 'day-discussion', 'day-vote'].includes(room.gameState.phase)) {
        return false;
    }
    const gamePlayer = room.gameState.players?.find(player => player.playerId === playerId);
    return !!gamePlayer && gamePlayer.alive === false;
}

function sendWerewolfGhostMessage(io, room, player, message, replyTo = null) {
    const payload = {
        messageId: `${MESSAGE_ID_PREFIX}${nextMessageId++}`,
        message,
        playerName: player.playerName,
        displayName: buildDisplayPlayerName(player.playerId, player.playerName),
        color: player.color,
        playerId: player.playerId,
        avatar: player.avatar || '👤',
        avatarFrame: player.avatarFrame || 'none',
        ...avatarImageField(player),
        isSiteAdmin: isSiteAdminPlayer(player.playerId),
        messageType: 'ghost',
        timestamp: new Date().toLocaleTimeString('th-TH', {
            hour: '2-digit',
            minute: '2-digit',
            second: '2-digit',
            hour12: false,
            timeZone: 'Asia/Bangkok'
        }),
        replyTo
    };

    if (!Array.isArray(room.werewolfGhostChatHistory)) {
        room.werewolfGhostChatHistory = [];
    }
    room.werewolfGhostChatHistory.push(payload);
    room.werewolfGhostChatHistory = room.werewolfGhostChatHistory.slice(-100);

    room.players.forEach(roomPlayer => {
        if (roomPlayer.socketId && isWerewolfGhostChatMember(room, roomPlayer.playerId)) {
            io.to(roomPlayer.socketId).emit('newMessage', payload);
        }
    });

    broadcastChatToAdmins(io, room.roomId, payload, 'ghost');
}

function finalizeWerewolfGameIfNeeded(room) {
    if (!room || room.settings.gameMode !== 'werewolf' || !room.gameState) {
        return;
    }

    if (room.gameState.status !== 'werewolf_finished' || !room.gameState.winner || room.gameState.statsRecordedAt) {
        return;
    }

    statsManager.recordGameEnd(room.roomId, {
        mode: 'werewolf',
        winner: room.gameState.winner,
        players: room.gameState.players,
        roomName: room.name,
        dayNumber: room.gameState.dayNumber
    });
    room.gameState.statsRecordedAt = new Date().toISOString();
    notifyGameEndAfterRecord(room);
}

function finalizeBlackMarketGameIfNeeded(room) {
    if (!room || room.settings.gameMode !== 'blackmarket' || !room.gameState) {
        return;
    }

    if (room.gameState.status !== 'blackmarket_finished' || !room.gameState.winner || room.gameState.statsRecordedAt) {
        return;
    }

    statsManager.recordGameEnd(room.roomId, {
        mode: 'blackmarket',
        winner: room.gameState.winner,
        players: room.gameState.players,
        roomName: room.name,
        roundNumber: room.gameState.roundNumber,
        maxRounds: room.gameState.maxRounds,
        reason: room.gameState.winner.reason
    });
    room.gameState.statsRecordedAt = new Date().toISOString();
    notifyGameEndAfterRecord(room);
}

function finalizeSpyfallGameIfNeeded(room) {
    if (!room || room.settings.gameMode !== 'spyfall' || !room.gameState) {
        return;
    }

    if (room.gameState.status !== 'spyfall_finished' || !room.gameState.winner || room.gameState.statsRecordedAt) {
        return;
    }

    // มีบอทในเกม = เกมทดสอบ ไม่นับสถิติ (ไม่พึ่งว่าผลลัพธ์มี id บอทติดมา)
    if (!isBotTestRoom(room)) statsManager.recordGameEnd(room.roomId, {
        mode: 'spyfall',
        winner: room.gameState.winner,
        // รวมคนที่ออกกลางเกม (สายลับหนี = แพ้)
        players: getGameEngine('spyfall').getScoringPlayers(room),
        roomName: room.name,
        locationName: room.gameState.locationName
    });
    room.gameState.statsRecordedAt = new Date().toISOString();
    notifyGameEndAfterRecord(room);
}

// จำว่า socket ไหนได้ roleCatalog/rolePlan เวอร์ชันอะไรไปแล้ว
// ข้อมูลนิ่งพวกนี้กิน 2 ใน 3 ของ payload ส่งซ้ำทุก broadcast ไม่คุ้ม
const werewolfStaticSentBySocket = new Map();

function emitWerewolfStateToSocket(room, socketId, playerId) {
    const room_ = room;
    const lastVersion = werewolfStaticSentBySocket.get(socketId);
    // ลองสร้างแบบย่อก่อน ถ้าเวอร์ชันไม่ตรงค่อยส่งเต็ม
    let payload = buildWerewolfStatePayload(room_, playerId, { includeStatic: false });
    if (!payload) {
        return;
    }
    if (payload.staticVersion !== lastVersion) {
        payload = buildWerewolfStatePayload(room_, playerId, { includeStatic: true });
        werewolfStaticSentBySocket.set(socketId, payload.staticVersion);
    }
    io.to(socketId).emit('werewolfState', payload);
}

function emitWerewolfState(room, targetSocketId = null, playerId = null) {
    if (!room || room.settings.gameMode !== 'werewolf') {
        return;
    }

    if (targetSocketId && playerId) {
        emitWerewolfStateToSocket(room, targetSocketId, playerId);
        emitWerewolfChatHistory(room, targetSocketId, playerId);
        return;
    }

    room.players.forEach(player => {
        // บอทไม่มีหน้าจอ — ไม่ต้องสร้าง state ให้ (โต๊ะ 20 คนประหยัดไปเยอะ)
        if (player.socketId && !werewolfBots.isBotId(player.playerId)) {
            emitWerewolfStateToSocket(room, player.socketId, player.playerId);
            emitWerewolfChatHistory(room, player.socketId, player.playerId);
        }
    });
}

function clearWerewolfTransitionTimer(roomId) {
    const timer = werewolfTransitionTimeouts.get(roomId);
    if (!timer) {
        return;
    }

    clearTimeout(timer.timeoutId);
    werewolfTransitionTimeouts.delete(roomId);
}

function emitWerewolfRoomState(room) {
    if (!room || room.settings.gameMode !== 'werewolf') {
        return;
    }

    console.debug('[werewolf][emit] room state broadcast', {
        roomId: room.roomId,
        phase: room.gameState?.phase,
        dayNumber: room.gameState?.dayNumber,
        winner: room.gameState?.winner,
        phaseEndsAt: room.gameState?.phaseEndsAt,
        players: Array.isArray(room.gameState?.players) ? room.gameState.players.length : 0
    });

    clearWerewolfTransitionTimer(room.roomId);
    syncWerewolfPhaseTimer(room);
    emitWerewolfState(room);
    scheduleWerewolfBots(room);
    io.to(room.roomId).emit('roomUpdate', buildRoomUpdatePayload(room));
}

function clearWerewolfBotTimer(roomId) {
    const timer = werewolfBotTimeouts.get(roomId);
    if (timer) {
        clearTimeout(timer.timeoutId);
        werewolfBotTimeouts.delete(roomId);
    }
}

/**
 * บอทหมาป่าลงมือตามเวลาคิดของแต่ละตัว (games/werewolfBots.js) — ตั้งใหม่ทุกครั้งที่ state ถูกส่งออก
 * คำสั่งของบอทผ่าน engine ตัวเดียวกับคนกด แล้วเดินต่อแบบเดียวกับ socket handler (maybeAutoEndNight ฯลฯ)
 * นาฬิกาเฟส/หัวห้องกดข้ามยังทำงานเหมือนเดิม — บอทไม่ได้แทนที่ของเดิม
 */
function scheduleWerewolfBots(room) {
    if (!room || room.settings.gameMode !== 'werewolf') return;
    // ช่วงคั่นเฟส (หน้าจอยังไม่เห็นเฟสใหม่) — บอทรอให้ state ถูกส่งออกก่อน
    if (werewolfTransitionTimeouts.has(room.roomId)) return;
    werewolfBots.observe(room);
    const delay = werewolfBots.botDelay(room);
    if (delay === null) {
        clearWerewolfBotTimer(room.roomId);
        return;
    }
    const dueAt = Date.now() + delay;
    const key = `${room.gameState.phase}:${room.gameState.dayNumber}`;
    const existing = werewolfBotTimeouts.get(room.roomId);
    if (existing && existing.key === key && Math.abs(existing.dueAt - dueAt) < 40) return;
    clearWerewolfBotTimer(room.roomId);
    const timeoutId = setTimeout(() => {
        werewolfBotTimeouts.delete(room.roomId);
        const current = roomManager.getRoom(room.roomId);
        if (!current || current.settings.gameMode !== 'werewolf') return;
        try {
            const result = werewolfBots.playBotTurns(current);
            result.chats.forEach(chat => {
                const seat = current.players.find(player => player.playerId === chat.playerId);
                const gamePlayer = current.gameState.players.find(player => player.playerId === chat.playerId);
                // พูดได้เฉพาะบอทที่ยังมีชีวิต ในช่วงประชุมเช้า (แชทสาธารณะ)
                if (!seat || !gamePlayer || gamePlayer.alive === false || current.gameState.phase !== 'day-discussion') return;
                sendChatMessageToRoom(io, current.roomId, seat.playerName, chat.text, seat.color, null, seat.playerId, seat.avatar || '🤖', seat.avatarFrame || 'none');
            });
            if (result.changed) {
                emitWerewolfRoomState(current);
            } else {
                // ไม่มีอะไรเปลี่ยน (คำสั่งโดนปฏิเสธ) — พักสักวิ กันวนถี่ แล้วค่อยลองใหม่
                const retryId = setTimeout(() => {
                    if (werewolfBotTimeouts.get(current.roomId)?.timeoutId === retryId) werewolfBotTimeouts.delete(current.roomId);
                    const again = roomManager.getRoom(current.roomId);
                    if (again && again.settings.gameMode === 'werewolf') scheduleWerewolfBots(again);
                }, 1000);
                werewolfBotTimeouts.set(current.roomId, { timeoutId: retryId, dueAt: Date.now() + 1000, key: 'retry' });
            }
        } catch (error) {
            reportGameError(typeof room !== 'undefined' ? room : (typeof roomId !== 'undefined' ? roomId : null), '[werewolf] bots failed', error);
            console.error('[werewolf] bots failed:', error.message);
        }
    }, delay + 20);
    werewolfBotTimeouts.set(room.roomId, { timeoutId, dueAt, key });
}

function clearBlackMarketPhaseTimer(roomId, resetPhaseEndsAt = true) {
    const timer = blackMarketPhaseTimeouts.get(roomId);
    if (timer) {
        clearTimeout(timer.timeoutId);
        blackMarketPhaseTimeouts.delete(roomId);
    }

    if (!resetPhaseEndsAt) {
        return;
    }

    const room = roomManager.getRoom(roomId);
    if (room?.gameState) {
        room.gameState.phaseEndsAt = null;
    }
}

function syncBlackMarketPhaseTimer(room) {
    if (!room || room.settings.gameMode !== 'blackmarket') {
        return;
    }

    const phase = room.gameState.phase;
    const activePhase = phase === 'market' || phase === 'action';
    if (!activePhase || room.gameState.winner) {
        clearBlackMarketPhaseTimer(room.roomId);
        return;
    }

    const blackMarketEngine = getGameEngine('blackmarket');
    const now = Date.now();
    const existingTimer = blackMarketPhaseTimeouts.get(room.roomId);
    if (existingTimer && existingTimer.phase === phase && room.gameState.phaseEndsAt && room.gameState.phaseEndsAt > now) {
        return;
    }

    if (room.gameState.phaseEndsAt && room.gameState.phaseEndsAt <= now) {
        clearBlackMarketPhaseTimer(room.roomId, false);
        try {
            const resolution = blackMarketEngine.autoResolvePhase(room);
            if (resolution && resolution.resolved === false) {
                console.warn('[blackmarket][timer] auto resolve incomplete', {
                    roomId: room.roomId,
                    phase,
                    resolution
                });
            }
            emitBlackMarketState(room);
            syncBlackMarketPhaseTimer(roomManager.getRoom(room.roomId) || room);
            scheduleBlackMarketBots(room.roomId);
        } catch (error) {
            reportGameError(typeof room !== 'undefined' ? room : (typeof roomId !== 'undefined' ? roomId : null), '[blackmarket] overdue auto resolve failed', error);
            console.error('[blackmarket] overdue auto resolve failed:', {
                roomId: room.roomId,
                phase,
                error: error?.message || error
            });
        }
        return;
    }

    clearBlackMarketPhaseTimer(room.roomId, false);

    const defaultDurationMs = phase === 'market'
        ? blackMarketEngine.getMarketPhaseMs(room)
        : blackMarketEngine.getActionPhaseMs(room);
    const targetEndsAt = room.gameState.phaseEndsAt && room.gameState.phaseEndsAt > now
        ? room.gameState.phaseEndsAt
        : now + defaultDurationMs;
    const delayMs = Math.max(0, targetEndsAt - now);
    room.gameState.phaseEndsAt = targetEndsAt;

    const timeoutId = setTimeout(() => {
        blackMarketPhaseTimeouts.delete(room.roomId);

        const currentRoom = roomManager.getRoom(room.roomId);
        if (!currentRoom || currentRoom.settings.gameMode !== 'blackmarket') {
            return;
        }

        if (currentRoom.gameState.phase !== phase || currentRoom.gameState.winner) {
            return;
        }

        try {
            const resolution = blackMarketEngine.autoResolvePhase(currentRoom);
            if (resolution && resolution.resolved === false) {
                console.warn('[blackmarket][timer] auto resolve incomplete', {
                    roomId: currentRoom.roomId,
                    phase,
                    resolution
                });
            }
            sendChatMessageToRoom(
                io,
                currentRoom.roomId,
                'System',
                phase === 'market'
                    ? 'หมดเวลาตลาดแล้ว ระบบพาเข้าช่วงลงมือ'
                    : 'หมดเวลาลงมือแล้ว ระบบสรุปผลยกนี้',
                '#95a5a6'
            );
            emitBlackMarketState(currentRoom);
            syncBlackMarketPhaseTimer(roomManager.getRoom(currentRoom.roomId) || currentRoom);
            scheduleBlackMarketBots(currentRoom.roomId);
        } catch (error) {
            reportGameError(typeof room !== 'undefined' ? room : (typeof roomId !== 'undefined' ? roomId : null), '[blackmarket] auto resolve failed', error);
            console.error('[blackmarket] auto resolve failed:', {
                roomId: room.roomId,
                phase,
                error: error?.message || error
            });
        }
    }, delayMs);

    blackMarketPhaseTimeouts.set(room.roomId, { phase, timeoutId });
}

// onlyOverdue: หยุดทันทีที่ deadline ของ phase ใหม่ยังไม่ถึง — ใช้ตอนกู้หลัง restart
function forceResolveStuckBlackMarketRoom(room, { onlyOverdue = false } = {}) {
    if (!room || room.settings.gameMode !== 'blackmarket' || !roomManager.isRoomGameInProgress(room)) {
        return;
    }

    const blackMarketEngine = getGameEngine('blackmarket');
    const activePhases = new Set(['market', 'action']);
    let safety = 0;

    while (safety < 12 && roomManager.isRoomGameInProgress(room) && activePhases.has(room.gameState.phase)
        && (!onlyOverdue || (room.gameState.phaseEndsAt && room.gameState.phaseEndsAt <= Date.now()))) {
        try {
            const resolution = blackMarketEngine.autoResolvePhase(room);
            if (resolution && resolution.resolved === false) {
                console.warn('[blackmarket] force resolve incomplete', {
                    roomId: room.roomId,
                    phase: room.gameState.phase,
                    resolution
                });
                break;
            }
        } catch (error) {
            reportGameError(typeof room !== 'undefined' ? room : (typeof roomId !== 'undefined' ? roomId : null), '[blackmarket] force resolve failed', error);
            console.error('[blackmarket] force resolve failed:', {
                roomId: room.roomId,
                phase: room.gameState.phase,
                error: error?.message || error
            });
            break;
        }
        safety += 1;
    }
}

function emitBlackMarketState(room, targetSocketId = null, playerId = null) {
    if (!room || room.settings.gameMode !== 'blackmarket') {
        return;
    }

    syncBlackMarketPhaseTimer(room);

    if (targetSocketId && playerId) {
        io.to(targetSocketId).emit('blackmarketState', buildBlackMarketStatePayload(room, playerId));
        return;
    }

    room.players.forEach(player => {
        if (player.socketId) {
            io.to(player.socketId).emit('blackmarketState', buildBlackMarketStatePayload(room, player.playerId));
        }
    });
}

// คนหลุดสายไม่ถูกนับว่าต้องรอ (everyoneCommitted ข้ามคนออฟไลน์) — ถ้าที่เหลือล็อกครบแล้วให้ปิด phase ทันที
function advanceBlackMarketAfterDisconnect(room) {
    if (!room || room.settings.gameMode !== 'blackmarket' || !roomManager.isRoomGameInProgress(room)) {
        return;
    }
    try {
        const result = getGameEngine('blackmarket').resolveIfAllCommitted(room);
        if (result?.resolved) {
            emitBlackMarketState(room);
            scheduleBlackMarketBots(room.roomId);
        }
    } catch (error) {
        reportGameError(typeof room !== 'undefined' ? room : (typeof roomId !== 'undefined' ? roomId : null), '[blackmarket] resolve after disconnect failed', error);
        console.error('[blackmarket] resolve after disconnect failed:', error?.message || error);
    }
}

// ให้บอทเดินต่อหลังทุกการเปลี่ยน phase ที่ไม่ได้มาจากบอทเอง (หมดเวลา/คนออก/คนหลุด)
function scheduleBlackMarketBots(roomId, delayMs = 800) {
    setTimeout(() => {
        const r = roomManager.getRoom(roomId);
        if (r && r.settings.gameMode === 'blackmarket') runBotsForRoom(r).catch(console.error);
    }, delayMs);
}

async function runBotsForRoom(room) {
    if (!room || room.settings.gameMode !== 'blackmarket') return;
    if (room.gameState.phase === 'finished') return;

    // Find all bots in the room
    const bots = room.gameState.players.filter(player => player.playerId.startsWith('bot_') && player.alive !== false);
    if (bots.length === 0) return;

    const delay = ms => new Promise(resolve => setTimeout(resolve, ms));
    const blackMarketEngine = getGameEngine('blackmarket');

    // Run bots turns
    if (room.gameState.phase === 'market') {
        let hasResolved = false;
        for (const bot of bots) {
            // Check if already made a choice
            if (room.gameState.marketChoices[bot.playerId]) continue;

            // Wait a small randomized delay
            await delay(300 + Math.random() * 400);
            if (room.gameState.phase !== 'market' || room.gameState.marketChoices[bot.playerId]) continue;

            // Fetch current client state to check affordability
            const clientState = blackMarketEngine.buildClientState(room, bot.playerId);
            if (!clientState) continue;
            
            const chosenItemId = blackMarketBots.choosePurchase(clientState);

            try {
                const result = blackMarketEngine.submitMarketPurchase(room, bot.playerId, chosenItemId);
                const roundNum = room.gameState?.roundNumber || 1;
                addServerLog(io, 'game', room.roomId, `[🤖 บอท] ${bot.name} ซื้อของ: ${chosenItemId === '__pass__' ? 'ผ่าน (ไม่ซื้อ)' : chosenItemId} (ยกที่ ${roundNum})`, 'info', {
                    gameMode: 'blackmarket',
                    meta: { playerId: bot.playerId, itemId: chosenItemId, roundNumber: roundNum, isBot: true }
                });

                if (result.resolved) {
                    hasResolved = true;
                    addServerLog(io, 'game', room.roomId, `[BlackMarket] ตลาดปิดแล้ว! เริ่มช่วงลงมือ (ยกที่ ${roundNum})`, 'success', {
                        gameMode: 'blackmarket',
                        meta: { roundNumber: roundNum }
                    });
                    emitBlackMarketState(room);
                    // If the phase resolved, run bots for the next phase after a short delay
                    setTimeout(() => {
                        const r = roomManager.getRoom(room.roomId);
                        if (r) runBotsForRoom(r).catch(console.error);
                    }, 1000);
                    break;
                }
            } catch (err) {
                reportGameError(typeof room !== 'undefined' ? room : (typeof roomId !== 'undefined' ? roomId : null), `Bot ${bot.name} failed market purchase`, err);
                console.error(`Bot ${bot.name} failed market purchase:`, err.message);
            }
        }
        
        if (!hasResolved) {
            emitBlackMarketState(room);
        }
    } else if (room.gameState.phase === 'action') {
        let hasResolved = false;
        for (const bot of bots) {
            // Check if already made a choice
            if (room.gameState.actionChoices[bot.playerId]) continue;

            // Wait a small randomized delay
            await delay(300 + Math.random() * 400);
            if (room.gameState.phase !== 'action' || room.gameState.actionChoices[bot.playerId]) continue;

            const clientState = blackMarketEngine.buildClientState(room, bot.playerId);
            if (!clientState) continue;

            const { actionType, targetPlayerId = null, itemId = null } = blackMarketBots.chooseAction(clientState);

            try {
                const result = blackMarketEngine.submitAction(room, bot.playerId, actionType, targetPlayerId, itemId);
                const roundNum = room.gameState?.roundNumber || 1;
                const targetPlayer = targetPlayerId ? (room.players.find(p => p.playerId === targetPlayerId)?.playerName || targetPlayerId) : null;
                const targetText = targetPlayer ? ` เล็งเป้า: ${targetPlayer}` : '';
                const itemText = itemId ? ` ของ: ${itemId}` : '';
                addServerLog(io, 'game', room.roomId, `[🤖 บอท] ${bot.name} ล็อกแผน: ${actionType}${targetText}${itemText} (ยกที่ ${roundNum})`, 'info', {
                    gameMode: 'blackmarket',
                    meta: { playerId: bot.playerId, actionType, targetPlayerId, itemId, roundNumber: roundNum, isBot: true }
                });

                if (result.resolved) {
                    hasResolved = true;
                    addServerLog(io, 'game', room.roomId, `[BlackMarket] ล็อกแผนครบทุกคน! สรุปผลยกที่ ${roundNum}`, 'success', {
                        gameMode: 'blackmarket',
                        meta: { roundNumber: roundNum }
                    });
                    if (room.gameState.lastRoundReport && room.gameState.lastRoundReport.length) {
                        room.gameState.lastRoundReport.forEach(reportItem => {
                            addServerLog(io, 'game', room.roomId, `[BlackMarket] สรุปยก ${roundNum}: ${reportItem.text}`, 'info', {
                                gameMode: 'blackmarket',
                                meta: { roundNumber: roundNum, icon: reportItem.icon }
                            });
                        });
                    }
                    emitBlackMarketState(room);
                    // If the phase resolved, run bots for the next phase
                    setTimeout(() => {
                        const r = roomManager.getRoom(room.roomId);
                        if (r) runBotsForRoom(r).catch(console.error);
                    }, 1000);
                    break;
                }
            } catch (err) {
                reportGameError(typeof room !== 'undefined' ? room : (typeof roomId !== 'undefined' ? roomId : null), `Bot ${bot.name} failed action submission`, err);
                console.error(`Bot ${bot.name} failed action submission:`, err.message);
            }
        }
        
        if (!hasResolved) {
            emitBlackMarketState(room);
        }
    }
}

function clearSpyfallPhaseTimer(roomId, resetPhaseEndsAt = true) {
    const timer = spyfallPhaseTimeouts.get(roomId);
    if (timer) {
        clearTimeout(timer.timeoutId);
        spyfallPhaseTimeouts.delete(roomId);
    }

    if (!resetPhaseEndsAt) {
        return;
    }

    const room = roomManager.getRoom(roomId);
    if (room?.gameState) {
        room.gameState.phaseEndsAt = null;
    }
}

function clearSpyfallReturnTimer(roomId) {
    const timers = spyfallReturnTimeouts.get(roomId);
    if (!timers) {
        return;
    }

    if (timers.returnTimeoutId) {
        clearTimeout(timers.returnTimeoutId);
    }
    if (timers.redirectTimeoutId) {
        clearTimeout(timers.redirectTimeoutId);
    }
    if (timers.nextRoundTimeoutId) {
        clearTimeout(timers.nextRoundTimeoutId);
    }
    spyfallReturnTimeouts.delete(roomId);
}

function scheduleSpyfallReturnToLobby(room) {
    if (!room || spyfallReturnTimeouts.has(room.roomId)) {
        return;
    }

    const roomId = room.roomId;
    if (room.gameState) {
        room.gameState.returnLobbyAt = Date.now() + SPYFALL_RETURN_DELAY_MS + SPYFALL_RETURN_COUNTDOWN_MS;
        room.gameState.nextRoundAt = null;
    }
    const returnTimeoutId = setTimeout(() => {
        io.to(roomId).emit('returnToLobby', { countdown: Math.round(SPYFALL_RETURN_COUNTDOWN_MS / 1000), roomId });

        const redirectTimeoutId = setTimeout(() => {
            roomManager.resetRoomGame(roomId);
            const refreshedRoom = roomManager.getRoom(roomId);
            if (refreshedRoom) {
                io.to(roomId).emit('roomUpdate', buildRoomUpdatePayload(refreshedRoom));
            }
            io.to(roomId).emit('redirectToLobby', { roomId });
            spyfallReturnTimeouts.delete(roomId);
        }, SPYFALL_RETURN_COUNTDOWN_MS);

        const entry = spyfallReturnTimeouts.get(roomId) || {};
        entry.redirectTimeoutId = redirectTimeoutId;
        spyfallReturnTimeouts.set(roomId, entry);
    }, SPYFALL_RETURN_DELAY_MS);

    spyfallReturnTimeouts.set(roomId, { returnTimeoutId });
}

// เริ่มรอบถัดไปของแมตช์ (คะแนนสะสม · สายลับรอบก่อนเป็นเจ้ามือ) — คนเหลือไม่พอ = จบแมตช์ กลับห้องรอ
function startSpyfallNextRound(room) {
    if (!room || room.settings.gameMode !== 'spyfall') {
        return false;
    }
    const engine = getGameEngine('spyfall');
    clearSpyfallReturnTimer(room.roomId);
    clearSpyfallPhaseTimer(room.roomId, false);
    try {
        engine.startNextRound(room);
    } catch (error) {
        if (engine.endMatchEarly(room)) {
            sendChatMessageToRoom(io, room.roomId, 'System', `เริ่มรอบต่อไปไม่ได้ (${error.message}) — จบเกม กลับห้องรอ`, '#f39c12');
            addServerLog(io, 'game', room.roomId, `🕵️ Spyfall จบแมตช์ก่อนครบรอบ — ${error.message}`, 'warning', {
                gameMode: 'spyfall', meta: { event: 'game_abort', reason: 'next_round_failed' }
            });
        }
        scheduleSpyfallReturnToLobby(room);
        emitSpyfallRoomState(room);
        return false;
    }
    const match = room.gameState.match;
    sendChatMessageToRoom(io, room.roomId, 'System', `รอบ ${match.round}/${match.totalRounds} — สุ่มสถานที่ใหม่แล้ว`, '#1abc9c');
    logGameStartFromRoom(room, ` รอบ ${match.round}/${match.totalRounds}`);
    emitSpyfallRoomState(room);
    broadcastRoomList();
    return true;
}

function scheduleSpyfallNextRound(room) {
    if (!room || spyfallReturnTimeouts.has(room.roomId)) {
        return;
    }
    const roomId = room.roomId;
    room.gameState.nextRoundAt = Date.now() + SPYFALL_NEXT_ROUND_MS;
    room.gameState.returnLobbyAt = null;
    const roundId = room.gameState.roundStartedAt;
    const nextRoundTimeoutId = setTimeout(() => {
        spyfallReturnTimeouts.delete(roomId);
        const currentRoom = roomManager.getRoom(roomId);
        if (!currentRoom || currentRoom.settings.gameMode !== 'spyfall' || !currentRoom.gameState) return;
        if (currentRoom.gameState.phase !== 'finished' || currentRoom.gameState.roundStartedAt !== roundId) return;
        startSpyfallNextRound(currentRoom);
    }, SPYFALL_NEXT_ROUND_MS);
    spyfallReturnTimeouts.set(roomId, { nextRoundTimeoutId });
}

function handleSpyfallGameEnd(room) {
    if (!room || room.settings.gameMode !== 'spyfall') {
        return;
    }

    finalizeSpyfallGameIfNeeded(room);
    if (getGameEngine('spyfall').isMatchOver(room)) {
        scheduleSpyfallReturnToLobby(room);
    } else {
        scheduleSpyfallNextRound(room);
    }
}

const SPYFALL_TIMED_PHASES = new Set(['reveal', 'discussion', 'accuse', 'final', 'vote']);

function spyfallTimerKey(room) {
    return `${room.gameState.phase}:${room.gameState.phaseEndsAt || 0}`;
}

function runSpyfallAutoResolve(room, phase) {
    const spyfallEngine = getGameEngine('spyfall');
    const beforePhase = room.gameState.phase;
    const resolution = spyfallEngine.autoResolvePhase(room);
    if (beforePhase === 'discussion' && room.gameState.phase !== 'discussion' && room.gameState.phase !== 'finished') {
        sendChatMessageToRoom(io, room.roomId, 'System', room.gameState.phase === 'final'
            ? 'หมดเวลา — ผลัดกันชี้ตัวทีละคน เริ่มจากคนถามคนแรก'
            : 'หมดเวลาคุยแล้ว — เริ่มโหวตจับสายลับ', '#95a5a6');
    } else if (phase === 'vote' && room.gameState.phase === 'finished') {
        sendChatMessageToRoom(io, room.roomId, 'System', 'หมดเวลาโหวต — ระบบสรุปผล', '#95a5a6');
    }
    const current = roomManager.getRoom(room.roomId) || room;
    if (resolution?.phase === 'finished' || current.gameState.phase === 'finished') {
        emitSpyfallRoomState(current);
        return;
    }
    emitSpyfallState(current);
}

function syncSpyfallPhaseTimer(room) {
    if (!room || room.settings.gameMode !== 'spyfall') {
        return;
    }
    spyfallBots.schedule(room);

    const phase = room.gameState.phase;
    const activePhase = SPYFALL_TIMED_PHASES.has(phase);
    if (!activePhase || room.gameState.winner) {
        clearSpyfallPhaseTimer(room.roomId);
        if (room.gameState.phase === 'finished') {
            handleSpyfallGameEnd(room);
        }
        return;
    }

    const spyfallEngine = getGameEngine('spyfall');
    // คนที่ยังไม่โหวตหลุด/ออก แล้วที่เหลือโหวตครบ → สรุปผลเลย ไม่ต้องรอหมดเวลา
    if (phase === 'vote' && Object.keys(room.gameState.votes || {}).length > 0 && spyfallEngine.everyoneVoted(room)) {
        clearSpyfallPhaseTimer(room.roomId, false);
        spyfallEngine.autoResolvePhase(room);
        handleSpyfallGameEnd(room);
        return;
    }
    const now = Date.now();
    const existingTimer = spyfallPhaseTimeouts.get(room.roomId);
    if (existingTimer && existingTimer.key === spyfallTimerKey(room) && room.gameState.phaseEndsAt && room.gameState.phaseEndsAt > now) {
        return;
    }

    if (room.gameState.phaseEndsAt && room.gameState.phaseEndsAt <= now) {
        clearSpyfallPhaseTimer(room.roomId, false);
        try {
            runSpyfallAutoResolve(room, phase);
        } catch (error) {
            reportGameError(typeof room !== 'undefined' ? room : (typeof roomId !== 'undefined' ? roomId : null), '[spyfall] overdue auto resolve failed', error);
            console.error('[spyfall] overdue auto resolve failed:', {
                roomId: room.roomId,
                phase,
                error: error?.message || error
            });
        }
        return;
    }

    clearSpyfallPhaseTimer(room.roomId, false);

    const defaultDurationMs = spyfallEngine.getPhaseDurationMs(room, phase);
    const targetEndsAt = room.gameState.phaseEndsAt && room.gameState.phaseEndsAt > now
        ? room.gameState.phaseEndsAt
        : now + defaultDurationMs;
    const delayMs = Math.max(0, targetEndsAt - now);
    room.gameState.phaseEndsAt = targetEndsAt;
    const key = spyfallTimerKey(room);

    const timeoutId = setTimeout(() => {
        spyfallPhaseTimeouts.delete(room.roomId);

        const currentRoom = roomManager.getRoom(room.roomId);
        if (!currentRoom || currentRoom.settings.gameMode !== 'spyfall') {
            return;
        }

        // เฟส/เส้นตายเปลี่ยนไปแล้ว (เช่นกล่าวหาแล้วเวลาเดินต่อ) — timer ใหม่ดูแลแทน
        if (spyfallTimerKey(currentRoom) !== key || currentRoom.gameState.winner) {
            return;
        }

        try {
            runSpyfallAutoResolve(currentRoom, phase);
        } catch (error) {
            reportGameError(typeof room !== 'undefined' ? room : (typeof roomId !== 'undefined' ? roomId : null), '[spyfall] auto resolve failed', error);
            console.error('[spyfall] auto resolve failed:', {
                roomId: room.roomId,
                phase,
                error: error?.message || error
            });
        }
    }, delayMs);

    spyfallPhaseTimeouts.set(room.roomId, { phase, key, timeoutId });
}

function emitSpyfallState(room, targetSocketId = null, playerId = null) {
    if (!room || room.settings.gameMode !== 'spyfall') {
        return;
    }

    syncSpyfallPhaseTimer(room);

    if (targetSocketId && playerId) {
        io.to(targetSocketId).emit('spyfallState', buildSpyfallStatePayload(room, playerId));
        return;
    }

    room.players.forEach(player => {
        if (player.socketId) {
            io.to(player.socketId).emit('spyfallState', buildSpyfallStatePayload(room, player.playerId));
        }
    });
}

function emitSpyfallRoomState(room) {
    if (!room || room.settings.gameMode !== 'spyfall') {
        return;
    }

    emitSpyfallState(room);
    io.to(room.roomId).emit('roomUpdate', buildRoomUpdatePayload(room));
}

// ==================== UNDERCOVER ====================
// คำใครไม่เหมือน — timer ของเฟส / ส่ง state รายคน / บันทึกสถิติครั้งเดียว / พากลับห้องรอหลังจบ

const UNDERCOVER_RETURN_MS = Number(process.env.UNDERCOVER_RETURN_MS) || 25000;
const undercoverReturnTimeouts = new Map();

function clearUndercoverPhaseTimer(roomId, resetPhaseEndsAt = true) {
    const timer = undercoverPhaseTimeouts.get(roomId);
    if (timer) {
        clearTimeout(timer.timeoutId);
        undercoverPhaseTimeouts.delete(roomId);
    }
    if (!resetPhaseEndsAt) return;
    const room = roomManager.getRoom(roomId);
    if (room?.gameState && room.settings?.gameMode === 'undercover') room.gameState.phaseEndsAt = null;
}

function clearUndercoverReturnTimer(roomId) {
    const timeoutId = undercoverReturnTimeouts.get(roomId);
    if (timeoutId) {
        clearTimeout(timeoutId);
        undercoverReturnTimeouts.delete(roomId);
    }
}

function returnUndercoverGameToLobby(roomId) {
    clearUndercoverReturnTimer(roomId);
    clearUndercoverPhaseTimer(roomId);
    const room = roomManager.getRoom(roomId);
    if (!room || room.settings?.gameMode !== 'undercover' || room.gameState?.phase !== 'finished') {
        return false;
    }
    roomManager.resetRoomGame(roomId);
    const refreshedRoom = roomManager.getRoom(roomId);
    io.to(roomId).emit('redirectToLobby', { roomId });
    if (refreshedRoom) {
        io.to(roomId).emit('roomUpdate', buildRoomUpdatePayload(refreshedRoom));
    }
    broadcastRoomList();
    return true;
}

function scheduleUndercoverReturnToLobby(room) {
    if (!room?.roomId || undercoverReturnTimeouts.has(room.roomId)) return;
    const roomId = room.roomId;
    const endsAt = Date.now() + UNDERCOVER_RETURN_MS;
    room.gameState.returnLobbyEndsAt = endsAt;
    io.to(roomId).emit('returnToLobby', { countdown: Math.round(UNDERCOVER_RETURN_MS / 1000), roomId, endsAt });
    undercoverReturnTimeouts.set(roomId, setTimeout(() => {
        undercoverReturnTimeouts.delete(roomId);
        returnUndercoverGameToLobby(roomId);
    }, UNDERCOVER_RETURN_MS));
}

function syncUndercoverPhaseTimer(room) {
    if (!room || room.settings.gameMode !== 'undercover') return;
    undercoverBots.schedule(room);
    const state = room.gameState;
    if (!state || state.phase === 'finished' || state.phase === 'lobby' || !state.phaseEndsAt) {
        clearUndercoverPhaseTimer(room.roomId, false);
        return;
    }
    const existing = undercoverPhaseTimeouts.get(room.roomId);
    if (existing && existing.endsAt === state.phaseEndsAt) return;

    clearUndercoverPhaseTimer(room.roomId, false);
    const delay = Math.max(250, state.phaseEndsAt - Date.now());
    const timeoutId = setTimeout(() => {
        undercoverPhaseTimeouts.delete(room.roomId);
        const current = roomManager.getRoom(room.roomId);
        if (!current || current.settings.gameMode !== 'undercover') return;
        try {
            getGameEngine('undercover').autoResolvePhase(current);
        } catch (error) {
            reportGameError(typeof room !== 'undefined' ? room : (typeof roomId !== 'undefined' ? roomId : null), '[undercover] auto resolve failed', error);
            console.error('[undercover] auto resolve failed:', error.message);
        }
        emitUndercoverRoomState(current);
    }, delay);
    undercoverPhaseTimeouts.set(room.roomId, { timeoutId, endsAt: state.phaseEndsAt });
}

function buildUndercoverStatePayload(room, playerId) {
    if (!room || room.settings.gameMode !== 'undercover') return null;
    return getGameEngine('undercover').buildClientState(room, playerId);
}

function emitUndercoverState(room, targetSocketId = null, playerId = null) {
    if (!room || room.settings.gameMode !== 'undercover') return;
    syncUndercoverPhaseTimer(room);
    if (targetSocketId && playerId) {
        io.to(targetSocketId).emit('undercoverState', buildUndercoverStatePayload(room, playerId));
        return;
    }
    room.players.forEach(player => {
        if (player.socketId) {
            io.to(player.socketId).emit('undercoverState', buildUndercoverStatePayload(room, player.playerId));
        }
    });
}

function flushUndercoverHistoryToLogs(room) {
    const history = room?.gameState?.history;
    if (!Array.isArray(history) || !history.length) return;
    const lastAt = Number(room.gameState.lastLoggedHistoryAt) || 0;
    const fresh = history
        .filter(item => item && item.at && new Date(item.at).getTime() > lastAt)
        .sort((left, right) => new Date(left.at) - new Date(right.at));
    fresh.forEach(item => {
        addServerLog(
            io, 'game', room.roomId,
            `🕵️ ${item.icon || ''} ${item.text || ''}`.replace(/\s+/g, ' ').trim(),
            item.kind === 'winner' ? 'success' : 'info',
            { gameMode: 'undercover', meta: { kind: item.kind || null, event: 'undercover_history' } }
        );
    });
    if (fresh.length) {
        room.gameState.lastLoggedHistoryAt = new Date(fresh[fresh.length - 1].at).getTime();
    }
}

function finalizeUndercoverGameIfNeeded(room) {
    const state = room?.gameState;
    if (!state || room.settings?.gameMode !== 'undercover') return;
    if (state.phase !== 'finished' || !state.winner || state.statsRecordedAt) return;

    state.statsRecordedAt = new Date().toISOString();
    try {
        // มีบอทในเกม = เกมทดสอบ ไม่นับสถิติ (ไม่พึ่งว่าผลลัพธ์มี id บอทติดมา)
        if (!isBotTestRoom(room)) statsManager.recordGameEnd(room.roomId, {
            mode: 'undercover',
            winner: state.winner,
            players: getGameEngine('undercover').getScoringPlayers(room),
            pair: state.pair,
            roomName: room.name
        });
    } catch (error) {
        reportGameError(typeof room !== 'undefined' ? room : (typeof roomId !== 'undefined' ? roomId : null), '[undercover] record stats failed', error);
        console.error('[undercover] record stats failed:', error.message);
    }
    clearUndercoverPhaseTimer(room.roomId);
    notifyGameEndAfterRecord(room);
    scheduleUndercoverReturnToLobby(room);
}

function emitUndercoverRoomState(room) {
    if (!room || room.settings.gameMode !== 'undercover') return;
    flushUndercoverHistoryToLogs(room);
    finalizeUndercoverGameIfNeeded(room);
    emitUndercoverState(room);
    io.to(room.roomId).emit('roomUpdate', buildRoomUpdatePayload(room));
}

// ==================== COUP ====================

function clearCoupPhaseTimer(roomId, resetPhaseEndsAt = true) {
    const timer = coupPhaseTimeouts.get(roomId);
    if (timer) {
        clearTimeout(timer.timeoutId);
        coupPhaseTimeouts.delete(roomId);
    }
    if (!resetPhaseEndsAt) return;
    clearCoupBotTimer(roomId);
    const room = roomManager.getRoom(roomId);
    if (room?.gameState) room.gameState.phaseEndsAt = null;
}

/**
 * ทุกเฟสของ Coup มีเวลาจำกัด ถ้าใครหายไปกลางคันเกมต้องเดินต่อเองได้
 * (engine.autoResolvePhase ตัดสินใจแทนให้ เช่นถือว่าปล่อยผ่าน / รับรายได้)
 */
function syncCoupPhaseTimer(room) {
    if (!room || room.settings.gameMode !== 'coup') return;

    const state = room.gameState;
    if (!state || state.phase === 'finished' || state.phase === 'lobby' || !state.phaseEndsAt) {
        clearCoupPhaseTimer(room.roomId);
        return;
    }

    const existing = coupPhaseTimeouts.get(room.roomId);
    if (existing && existing.endsAt === state.phaseEndsAt) return;

    clearCoupPhaseTimer(room.roomId, false);
    const delay = Math.max(250, state.phaseEndsAt - Date.now());
    const timeoutId = setTimeout(() => {
        coupPhaseTimeouts.delete(room.roomId);
        const current = roomManager.getRoom(room.roomId);
        if (!current || current.settings.gameMode !== 'coup') return;
        try {
            getGameEngine('coup').autoResolvePhase(current);
            emitCoupRoomState(current);
        } catch (error) {
            reportGameError(typeof room !== 'undefined' ? room : (typeof roomId !== 'undefined' ? roomId : null), '[coup] auto resolve failed', error);
            console.error('[coup] auto resolve failed:', error.message);
        }
    }, delay);
    coupPhaseTimeouts.set(room.roomId, { timeoutId, endsAt: state.phaseEndsAt });
}

function clearCoupBotTimer(roomId) {
    const timer = coupBotTimeouts.get(roomId);
    if (timer) {
        clearTimeout(timer.timeoutId);
        coupBotTimeouts.delete(roomId);
    }
}

/**
 * บอท Coup ตัดสินใจตามเวลาคิดของตัวเอง (games/coupBots.js) — ตั้งนาฬิกาใหม่ทุกครั้งที่ state ถูกส่งออก
 * นาฬิกาเฟสปกติ (syncCoupPhaseTimer) ยังทำงานเหมือนเดิม ถ้าบอทพลาดอะไร เกมก็ไม่ค้าง
 */
function scheduleCoupBots(room) {
    if (!room || room.settings.gameMode !== 'coup') return;
    coupBots.observe(room);
    const delay = coupBots.botDelay(room);
    if (delay === null) {
        clearCoupBotTimer(room.roomId);
        return;
    }
    const dueAt = Date.now() + delay;
    const step = room.gameState.step;
    const existing = coupBotTimeouts.get(room.roomId);
    if (existing && existing.step === step && Math.abs(existing.dueAt - dueAt) < 40) return;
    clearCoupBotTimer(room.roomId);
    const timeoutId = setTimeout(() => {
        coupBotTimeouts.delete(room.roomId);
        const current = roomManager.getRoom(room.roomId);
        if (!current || current.settings.gameMode !== 'coup') return;
        try {
            if (coupBots.playBotTurns(current)) emitCoupRoomState(current);
            else scheduleCoupBots(current);
        } catch (error) {
            reportGameError(typeof room !== 'undefined' ? room : (typeof roomId !== 'undefined' ? roomId : null), '[coup] bot turn failed', error);
            console.error('[coup] bot turn failed:', error.message);
        }
    }, delay + 20);
    coupBotTimeouts.set(room.roomId, { timeoutId, dueAt, step });
}

function buildCoupStatePayload(room, playerId) {
    if (!room || room.settings.gameMode !== 'coup') return null;
    return getGameEngine('coup').buildClientState(room, playerId);
}

function emitCoupState(room, targetSocketId = null, playerId = null) {
    if (!room || room.settings.gameMode !== 'coup') return;

    syncCoupPhaseTimer(room);

    if (targetSocketId && playerId) {
        io.to(targetSocketId).emit('coupState', buildCoupStatePayload(room, playerId));
        return;
    }

    room.players.forEach(player => {
        if (player.socketId && !coupBots.isBotId(player.playerId)) {
            io.to(player.socketId).emit('coupState', buildCoupStatePayload(room, player.playerId));
        }
    });
}

function flushCoupHistoryToLogs(room) {
    if (!room || room.settings?.gameMode !== 'coup') return;
    const history = room.gameState?.history;
    if (!Array.isArray(history) || !history.length) return;

    const lastAt = Number(room.gameState.lastLoggedHistoryAt) || 0;
    const fresh = history
        .filter(item => item && item.at && new Date(item.at).getTime() > lastAt)
        .sort((left, right) => new Date(left.at) - new Date(right.at));

    fresh.forEach(item => {
        addServerLog(
            io,
            'game',
            room.roomId,
            `👑 ${item.icon || ''} ${item.text || ''}`.replace(/\s+/g, ' ').trim(),
            item.kind === 'winner' ? 'success' : 'info',
            { gameMode: 'coup', meta: { kind: item.kind || null, event: 'coup_history' } }
        );
    });

    if (fresh.length) {
        room.gameState.lastLoggedHistoryAt = new Date(fresh[fresh.length - 1].at).getTime();
    }
}

// คนหลุดออฟไลน์ระหว่างช่วงท้า/ขวาง = ถือว่าปล่อยผ่าน ไม่ต้องให้ทั้งวงรอครบ 20 วิ
// เผื่อเวลาไว้ก่อน (รีเฟรชหน้า/สลับแอปแป๊บเดียวต้องไม่โดนนับว่าผ่าน)
const COUP_OFFLINE_GRACE_MS = Number(process.env.COUP_OFFLINE_GRACE_MS) || 5000;
const coupOfflineChecks = new Map();

function applyCoupOfflineAutoPass(room) {
    if (!room || room.settings?.gameMode !== 'coup') return false;
    const phase = room.gameState?.phase;
    if (phase !== 'respond' && phase !== 'block-respond') return false;

    const now = Date.now();
    const offline = [];
    let nextAt = null;
    room.players.forEach(player => {
        if (player.socketId || !player.disconnectedAt) return;
        const readyAt = (Date.parse(player.disconnectedAt) || now) + COUP_OFFLINE_GRACE_MS;
        if (readyAt <= now) offline.push(player.playerId);
        else nextAt = Math.min(nextAt ?? Infinity, readyAt);
    });
    if (nextAt) scheduleCoupOfflineCheck(room.roomId, nextAt - now + 50);
    if (!offline.length) return false;
    try {
        return getGameEngine('coup').autoPassOffline(room, offline);
    } catch (error) {
        reportGameError(typeof room !== 'undefined' ? room : (typeof roomId !== 'undefined' ? roomId : null), '[coup] offline auto-pass failed', error);
        console.error('[coup] offline auto-pass failed:', error.message);
        return false;
    }
}

function scheduleCoupOfflineCheck(roomId, delayMs) {
    if (coupOfflineChecks.has(roomId)) return;
    const timeoutId = setTimeout(() => {
        coupOfflineChecks.delete(roomId);
        const room = roomManager.getRoom(roomId);
        if (room && room.settings?.gameMode === 'coup' && applyCoupOfflineAutoPass(room)) {
            emitCoupRoomState(room);
        }
    }, Math.max(100, delayMs));
    coupOfflineChecks.set(roomId, timeoutId);
}

function emitCoupRoomState(room) {
    if (!room || room.settings.gameMode !== 'coup') return;
    // วนได้ไม่เกินไม่กี่รอบ: ผ่านครบแล้วเฟสถัดไปไม่ใช่ช่วงท้า/ขวางอีก
    for (let guard = 0; guard < 3 && applyCoupOfflineAutoPass(room); guard += 1) { /* resolve ต่อ */ }
    flushCoupHistoryToLogs(room);
    finalizeCoupGameIfNeeded(room);
    emitCoupState(room);
    scheduleCoupBots(room);
    io.to(room.roomId).emit('roomUpdate', buildRoomUpdatePayload(room));
}

function finalizeCoupGameIfNeeded(room) {
    const state = room?.gameState;
    if (!state || state.phase !== 'finished' || !state.winner || state.statsRecordedAt) return;

    statsManager.recordGameEnd(room.roomId, {
        mode: 'coup',
        winner: state.winner,
        players: state.players,
        roomName: room.name
    });
    state.statsRecordedAt = new Date().toISOString();
    clearCoupPhaseTimer(room.roomId);
    notifyGameEndAfterRecord(room);
    scheduleFinishedGameReturnToLobby(room);
}

// ==================== AVALON ====================

function clearAvalonPhaseTimer(roomId, resetPhaseEndsAt = true) {
    const timer = avalonPhaseTimeouts.get(roomId);
    if (timer) {
        clearTimeout(timer.timeoutId);
        avalonPhaseTimeouts.delete(roomId);
    }
    if (!resetPhaseEndsAt) return;
    const room = roomManager.getRoom(roomId);
    if (room?.gameState && room.settings?.gameMode === 'avalon') room.gameState.phaseEndsAt = null;
}

/**
 * ทุกเฟสของอวาลอนมีเวลาจำกัด — คนหลุด/ไม่กด เกมต้องเดินต่อเองได้
 * (engine.autoResolvePhase ตัดสินแทน: พร้อมให้ / เลือกทีมให้ / โหวตเห็นด้วย / การ์ดสำเร็จ / สุ่มเป้า)
 */
// บอทเกมวง — แผนของแต่ละโหมดอยู่ใน games/<mode>Bots.js · ตั้งเวลาใหม่ทุกครั้งที่ sync timer (รวมตอนกู้ห้องหลังรีสตาร์ต)
function createModeBots(mode, makePlan, emit) {
    let plan = null;
    return partyBotKit.createBotScheduler({
        label: mode,
        getRoom: roomId => roomManager.getRoom(roomId),
        isRoom: room => room?.settings?.gameMode === mode,
        plan: room => (plan || (plan = makePlan(getGameEngine(mode), emit)))(room),
        report: (room, error) => reportGameError(room, `[${mode}] bot action failed`, error)
    });
}
const avalonBots = createModeBots('avalon', require('./games/avalonBots').createAvalonBotPlan, room => emitAvalonRoomState(room));
const undercoverBots = createModeBots('undercover', require('./games/undercoverBots').createUndercoverBotPlan, room => emitUndercoverRoomState(room));
// บอทพูดในแชทห้อง (ชื่อ/อวาตาร์ของบอทเอง) — ใช้กับเกมที่คุยกันทางแชท
function sayAsBot(room, botId, text) {
    const player = (room?.players || []).find(entry => entry.playerId === botId);
    if (!player || !text) return;
    sendChatMessageToRoom(io, room.roomId, player.playerName || 'บอท', String(text).slice(0, 120), player.color || '#95a5a6', null, botId, player.avatar || '🤖', player.avatarFrame || 'none', null);
}
const spyfallBots = createModeBots('spyfall', (engine, emit) => require('./games/spyfallBots').createSpyfallBotPlan(engine, { emit, say: sayAsBot }), room => emitSpyfallRoomState(room));

function syncAvalonPhaseTimer(room) {
    if (!room || room.settings.gameMode !== 'avalon') return;
    avalonBots.schedule(room);

    const state = room.gameState;
    if (!state || state.phase === 'finished' || state.phase === 'lobby' || !state.phaseEndsAt) {
        const existing = avalonPhaseTimeouts.get(room.roomId);
        if (existing) {
            clearTimeout(existing.timeoutId);
            avalonPhaseTimeouts.delete(room.roomId);
        }
        return;
    }

    const existing = avalonPhaseTimeouts.get(room.roomId);
    if (existing && existing.endsAt === state.phaseEndsAt) return;

    clearAvalonPhaseTimer(room.roomId, false);
    const delay = Math.max(250, state.phaseEndsAt - Date.now());
    const timeoutId = setTimeout(() => {
        avalonPhaseTimeouts.delete(room.roomId);
        const current = roomManager.getRoom(room.roomId);
        if (!current || current.settings.gameMode !== 'avalon') return;
        try {
            getGameEngine('avalon').autoResolvePhase(current);
            emitAvalonRoomState(current);
        } catch (error) {
            reportGameError(typeof room !== 'undefined' ? room : (typeof roomId !== 'undefined' ? roomId : null), '[avalon] auto resolve failed', error);
            console.error('[avalon] auto resolve failed:', error.message);
        }
    }, delay);
    avalonPhaseTimeouts.set(room.roomId, { timeoutId, endsAt: state.phaseEndsAt });
}

function buildAvalonStatePayload(room, playerId) {
    if (!room || room.settings.gameMode !== 'avalon') return null;
    return getGameEngine('avalon').buildClientState(room, playerId);
}

// ส่งทีละ socket — แต่ละคนเห็นข้อมูลลับเฉพาะของบทตัวเอง ห้าม broadcast ทั้งห้อง
function emitAvalonState(room, targetSocketId = null, playerId = null) {
    if (!room || room.settings.gameMode !== 'avalon') return;

    syncAvalonPhaseTimer(room);

    if (targetSocketId && playerId) {
        io.to(targetSocketId).emit('avalonState', buildAvalonStatePayload(room, playerId));
        return;
    }

    room.players.forEach(player => {
        if (player.socketId) {
            io.to(player.socketId).emit('avalonState', buildAvalonStatePayload(room, player.playerId));
        }
    });
}

function flushAvalonHistoryToLogs(room) {
    if (!room || room.settings?.gameMode !== 'avalon') return;
    const history = room.gameState?.history;
    if (!Array.isArray(history) || !history.length) return;

    const lastAt = Number(room.gameState.lastLoggedHistoryAt) || 0;
    const fresh = history
        .filter(item => item && item.at && new Date(item.at).getTime() > lastAt)
        .sort((left, right) => new Date(left.at) - new Date(right.at));

    fresh.forEach(item => {
        addServerLog(
            io,
            'game',
            room.roomId,
            `🏰 ${item.icon || ''} ${item.text || ''}`.replace(/\s+/g, ' ').trim(),
            item.kind === 'winner' ? 'success' : 'info',
            { gameMode: 'avalon', meta: { kind: item.kind || null, event: 'avalon_history' } }
        );
    });

    if (fresh.length) {
        room.gameState.lastLoggedHistoryAt = new Date(fresh[fresh.length - 1].at).getTime();
    }
}

function emitAvalonRoomState(room) {
    if (!room || room.settings.gameMode !== 'avalon') return;
    flushAvalonHistoryToLogs(room);
    finalizeAvalonGameIfNeeded(room);
    emitAvalonState(room);
    io.to(room.roomId).emit('roomUpdate', buildRoomUpdatePayload(room));
}

// บันทึกสถิติครั้งเดียวต่อเกม (statsRecordedAt กันซ้ำ) · เกมที่ยกเลิกเพราะคนไม่พอไม่นับสถิติ
function finalizeAvalonGameIfNeeded(room) {
    const state = room?.gameState;
    if (!state || state.mode !== 'avalon' || state.phase !== 'finished' || !state.winner || state.statsRecordedAt) return;

    if (!state.winner.abandoned && state.winner.team && !isBotTestRoom(room)) {
        const roles = getGameEngine('avalon').ROLE_DEFINITIONS;
        statsManager.recordGameEnd(room.roomId, {
            mode: 'avalon',
            winner: state.winner,
            players: (state.seats || [])
                .filter(seat => !seat.left)
                .map(seat => ({
                    playerId: seat.playerId,
                    name: seat.name,
                    team: seat.team,
                    roleName: roles[seat.role]?.thaiName || null
                })),
            roomName: room.name
        });
    }
    state.statsRecordedAt = new Date().toISOString();
    clearAvalonPhaseTimer(room.roomId);
    if (state.winner.abandoned) {
        sendChatMessageToRoom(io, room.roomId, 'System', state.winner.text || 'เกมถูกยกเลิก', '#f39c12');
        addServerLog(io, 'game', room.roomId, `🏰 อวาลอน ยกเลิกกลางคัน — ${state.winner.text || 'คนไม่พอ'}`, 'warning', {
            gameMode: 'avalon', meta: { event: 'game_abort', reason: state.winner.reason || 'abandoned' }
        });
    } else {
        notifyGameEndAfterRecord(room);
    }
    scheduleFinishedGameReturnToLobby(room);
}

// ==================== บอท (Coup / Werewolf) ====================
// หน้าตาบอทชุดเดียวกับเกมอื่น (ชื่อ "บอท…" + เลขท้าย id กันชื่อซ้ำ) — รองรับโต๊ะใหญ่ถึง 20 ที่
// เลขท้าย 3 หลักซ้ำกับบอทห้องอื่นได้ (ชื่อห้ามซ้ำทั้งเว็บ) ซ้ำเมื่อไรก็สุ่มเลขใหม่ ไม่ใช่เพิ่มบอทไม่ได้
async function nameBot(botId, base) {
    let tail = botId.slice(-3);
    for (let tries = 0; ; tries += 1) {
        try { return await playerManager.updatePlayerName(botId, `${base} ${tail}`); } catch (error) {
            if (tries >= 20 || !/ถูกใช้แล้ว/.test(error.message)) throw error;
            tail = uuidv4().slice(0, tries < 5 ? 3 : 6);
        }
    }
}

const PARTY_BOT_NAMES = ['บอทสมชาย', 'บอทสมหญิง', 'บอทสมศักดิ์', 'บอทวิชัย', 'บอทปราณี', 'บอทมานี', 'บอทชูใจ', 'บอทสายฝน', 'บอทแก้วตา', 'บอทก้องภพ',
    'บอทมะลิ', 'บอทเอกชัย', 'บอทจันทร์เพ็ญ', 'บอทธนา', 'บอทนภา', 'บอทปิติ', 'บอทวีระ', 'บอทอรุณ', 'บอทพิมพ์ใจ', 'บอทกล้า'];
// อวาตาร์/สีต้องอยู่ในชุดที่ playerManager อนุญาต (AVAILABLE_AVATARS / AVAILABLE_COLORS) ไม่งั้นโดนปฏิเสธ
const PARTY_BOT_AVATARS = ['🤖', '👻', '🦊', '🐼', '👽', '🐸', '🐯', '🦄', '🐲', '🦁', '😀', '😎', '🎭', '🐱', '🐶', '🐵', '🤡', '🧙', '🦸', '🎩'];
const PARTY_BOT_COLORS = ['#f39c12', '#9b59b6', '#e74c3c', '#2ecc71', '#1abc9c', '#3498db', '#e67e22', '#8e44ad', '#e91e63', '#00bcd4', '#ff5722', '#ffeb3b'];

/**
 * หัวห้อง (หรือแอดมินเว็บ) เติมบอทในห้องรอ — กติกาเดียวกับ liar/colorcards_addBots
 * บอทเป็นผู้เล่นปลอมที่ socketId ขึ้นต้น bot_socket_ (นับว่าออนไลน์) และไม่ถูกบันทึกลงไฟล์ผู้เล่น/สถิติ
 */
/**
 * ที่นั่งสำหรับเพิ่มบอท
 * - ห้องยังมีที่ว่าง → เติมได้ถึง "จำนวนผู้เล่นสูงสุด" ที่หัวห้องตั้งไว้ (ปุ่มเติมเต็มห้องไม่ขยายห้องเอง)
 * - ห้องเต็มตามที่ตั้งไว้แล้ว แต่เกมยังรับได้อีก → หัวห้องกดเพิ่มบอท = ตั้งใจให้มีคนเพิ่ม ขยายห้องเท่าที่ขอ (ไม่เกินขีดของเกม)
 * เดิมห้องเศรษฐีตั้งไว้ 4 ที่ → ใส่บอทได้แค่ 3 ทั้งที่เกมเล่นได้ 6 คน
 */
function botSeatCap(room, modeCap, requested) {
    const cap = Math.max(1, Number(modeCap) || 10);
    const current = Math.min(cap, Number(room.settings.maxPlayers || cap));
    if (room.players.length < current) return current;
    const wanted = Math.max(1, Math.floor(Number(requested) || 1));
    const grown = Math.min(cap, room.players.length + wanted);
    if (grown > current) room.settings.maxPlayers = grown;
    return Math.max(current, grown);
}

// [event, mode, seatCap()] ของเกมวงที่บอทอยู่ใน games/partyBotKit.js
const partyModeBotAddInFlight = new Set();
const PARTY_MODE_BOT_EVENTS = [
    ['party_addBots', 'party', () => partyRuntime.engine.maxPlayers || 20],
    ['avalon_addBots', 'avalon', () => getGameEngine('avalon').maxPlayers],
    ['undercover_addBots', 'undercover', () => getGameEngine('undercover').maxPlayers],
    ['spyfall_addBots', 'spyfall', () => getGameEngine('spyfall').maxPlayers],
    ['insider_addBots', 'insider', () => insiderEngine.maxPlayers],
    // สายลับคำใบ้: บอทลงทีมที่คนน้อยกว่าให้เลย (ไม่งั้นเริ่มเกมไม่ได้เพราะ "ยังไม่ได้เลือกทีม")
    ['codenames_addBots', 'codenames', () => codenamesRuntime.engine.maxPlayers, (room, botId) => codenamesRuntime.seatBots(room, [botId])],
    ['wavelength_addBots', 'wavelength', () => wavelengthRuntime.engine.maxPlayers],
    ['drawguess_addBots', 'drawguess', () => drawguessRuntime.engine.maxPlayers]
];
// เกมที่มีบอทนั่งอยู่ = เกมทดสอบ ไม่บันทึกสถิติ/อันดับของใครเลย (เหมือนปริศนาฆาตกรรม)
function isBotTestRoom(room) {
    return (room?.players || []).some(player => playerManager.isBotPlayerId(player.playerId))
        || (room?.gameState?.players || []).some(player => playerManager.isBotPlayerId(player?.playerId || player?.id));
}

// มีคำสั่งเพิ่มบอทค้างอยู่ไหม (ทุกโหมด) — ระหว่างนี้ห้ามเปลี่ยนเกม บอทของเกมเก่าจะหลุดเข้าเกมใหม่
function isAddingBots(roomId) {
    return [partyModeBotAddInFlight, werewolfBotAddInFlight, coupBotAddInFlight, pokerBotAddInFlight, liarBotAddInFlight,
        pokdengRuntime.botAddInFlight, setthiRuntime.botAddInFlight, colorcardsRuntime.botAddInFlight, slaveRuntime.botAddInFlight,
        mysteryRuntime.botAddInFlight, diceRuntime.botAddInFlight, dummyRuntime.botAddInFlight, liarDiceRuntime.botAddInFlight
    ].some(set => set.has(roomId));
}

async function addPartyBotsToRoom(socket, data, { mode, seatCap: modeCap, inFlight, afterJoin = null }) {
    const roomId = data?.roomId || socket.roomId;
    const requesterId = socket.playerId;
    const room = roomManager.getRoom(roomId);
    if (!room) throw new Error('ไม่พบห้อง');
    if (room.settings.gameMode !== mode) throw new Error('โหมดนี้เพิ่มบอทไม่ได้');
    if (room.admin !== requesterId && !isSiteAdminPlayer(requesterId)) {
        throw new Error('เฉพาะหัวหน้าห้องหรือแอดมินที่เพิ่มบอทได้');
    }
    if (roomManager.isRoomGameInProgress(room) || room.gameStarting) throw new Error('เกมเริ่มไปแล้ว เพิ่มบอทไม่ได้');
    if (inFlight.has(room.roomId)) throw new Error('กำลังเพิ่มบอทอยู่ รอสักครู่');

    const seatCap = botSeatCap(room, modeCap, data?.count);
    const remaining = Math.max(0, seatCap - room.players.length);
    if (!remaining) throw new Error('ห้องเต็มแล้ว');
    const wanted = Math.min(remaining, Math.max(1, Math.floor(Number(data?.count) || 1)));

    inFlight.add(room.roomId);
    let added = 0;
    try {
        for (let i = 0; i < wanted; i += 1) {
            if (roomManager.getRoom(roomId) !== room) break;
            if (roomManager.isRoomGameInProgress(room) || room.gameStarting || room.players.length >= seatCap) break;
            const botId = `bot_${uuidv4()}`;
            // ชื่อไม่ซ้ำกับบอทที่นั่งอยู่แล้ว (โต๊ะหมาป่า 20 คนจะได้ไม่มีบอทสมชาย 3 ตัว)
            const usedNames = new Set(room.players.map(player => String(player.playerName || '').split(' ')[0]));
            let slot = room.players.length % PARTY_BOT_NAMES.length;
            for (let tries = 0; tries < PARTY_BOT_NAMES.length && usedNames.has(PARTY_BOT_NAMES[slot]); tries += 1) {
                slot = (slot + 1) % PARTY_BOT_NAMES.length;
            }
            await playerManager.createOrGetPlayer(botId, { approved: true });
            await nameBot(botId, PARTY_BOT_NAMES[slot]);
            await playerManager.updatePlayerColor(botId, PARTY_BOT_COLORS[slot % PARTY_BOT_COLORS.length]);
            await playerManager.updatePlayerAvatar(botId, PARTY_BOT_AVATARS[slot]);
            if (roomManager.isRoomGameInProgress(room) || room.gameStarting || room.players.length >= seatCap) break;
            roomManager.joinRoom(roomId, botId, `bot_socket_${uuidv4()}`, null, { bypassLock: true });
            if (typeof afterJoin === 'function') afterJoin(room, botId);
            added += 1;
        }
    } finally {
        inFlight.delete(room.roomId);
    }
    io.to(roomId).emit('roomUpdate', buildRoomUpdatePayload(room));
    broadcastRoomList();
    return { added };
}

// ==================== LIAR / โกหก ====================

const liarBotTimeouts = new Map();
const liarBotAddInFlight = new Set();

function clearLiarBotTimer(roomId) {
    const timer = liarBotTimeouts.get(roomId);
    if (timer) {
        clearTimeout(timer.timeoutId);
        liarBotTimeouts.delete(roomId);
    }
}

// บอทเล่นตามจังหวะ engine.botDelay — ตั้งใหม่เมื่อเปลี่ยนตา (turnNumber) เท่านั้น
function scheduleLiarBots(room) {
    if (!room || room.settings.gameMode !== 'liar') return;
    const engine = getGameEngine('liar');
    if (!engine.botNeedsTurn(room)) {
        clearLiarBotTimer(room.roomId);
        return;
    }
    const turn = room.gameState.turnNumber;
    const existing = liarBotTimeouts.get(room.roomId);
    if (existing && existing.turn === turn) return;
    clearLiarBotTimer(room.roomId);
    const delay = engine.botDelay(room);
    if (delay === null) return;
    const timeoutId = setTimeout(() => {
        liarBotTimeouts.delete(room.roomId);
        const current = roomManager.getRoom(room.roomId);
        if (!current || current.settings.gameMode !== 'liar' || current.gameState?.turnNumber !== turn) return;
        try {
            if (engine.playBotTurn(current)) emitLiarRoomState(current);
        } catch (error) {
            reportGameError(typeof room !== 'undefined' ? room : (typeof roomId !== 'undefined' ? roomId : null), '[liar] bot turn failed', error);
            console.error('[liar] bot turn failed:', error.message);
        }
    }, delay);
    liarBotTimeouts.set(room.roomId, { timeoutId, turn });
}

function clearLiarPhaseTimer(roomId, resetPhaseEndsAt = true) {
    const timer = liarPhaseTimeouts.get(roomId);
    if (timer) {
        clearTimeout(timer.timeoutId);
        liarPhaseTimeouts.delete(roomId);
    }
    if (!resetPhaseEndsAt) return;
    clearLiarBotTimer(roomId);
    const room = roomManager.getRoom(roomId);
    if (room?.gameState) room.gameState.phaseEndsAt = null;
}

function syncLiarPhaseTimer(room) {
    if (!room || room.settings.gameMode !== 'liar') return;

    const state = room.gameState;
    if (!state || state.phase === 'finished' || state.phase === 'lobby' || !state.phaseEndsAt) {
        clearLiarPhaseTimer(room.roomId);
        return;
    }

    const existing = liarPhaseTimeouts.get(room.roomId);
    if (existing && existing.endsAt === state.phaseEndsAt) return;

    clearLiarPhaseTimer(room.roomId, false);
    const delay = Math.max(250, state.phaseEndsAt - Date.now());
    const timeoutId = setTimeout(() => {
        liarPhaseTimeouts.delete(room.roomId);
        const current = roomManager.getRoom(room.roomId);
        if (!current || current.settings.gameMode !== 'liar') return;
        try {
            getGameEngine('liar').autoResolvePhase(current);
            emitLiarRoomState(current);
        } catch (error) {
            reportGameError(typeof room !== 'undefined' ? room : (typeof roomId !== 'undefined' ? roomId : null), '[liar] auto resolve failed', error);
            console.error('[liar] auto resolve failed:', error.message);
        }
    }, delay);
    liarPhaseTimeouts.set(room.roomId, { timeoutId, endsAt: state.phaseEndsAt });
}

function buildLiarStatePayload(room, playerId) {
    if (!room || room.settings.gameMode !== 'liar') return null;
    return getGameEngine('liar').buildClientState(room, playerId);
}

function emitLiarState(room, targetSocketId = null, playerId = null) {
    if (!room || room.settings.gameMode !== 'liar') return;

    syncLiarPhaseTimer(room);
    scheduleLiarBots(room);

    if (targetSocketId && playerId) {
        io.to(targetSocketId).emit('liarState', buildLiarStatePayload(room, playerId));
        return;
    }

    room.players.forEach(player => {
        if (player.socketId) {
            io.to(player.socketId).emit('liarState', buildLiarStatePayload(room, player.playerId));
        }
    });
}

function flushLiarHistoryToLogs(room) {
    if (!room || room.settings?.gameMode !== 'liar') return;
    const history = room.gameState?.history;
    if (!Array.isArray(history) || !history.length) return;

    const lastAt = Number(room.gameState.lastLoggedHistoryAt) || 0;
    const fresh = history
        .filter(item => item && item.at && new Date(item.at).getTime() > lastAt)
        .sort((left, right) => new Date(left.at) - new Date(right.at));

    fresh.forEach(item => {
        addServerLog(
            io,
            'game',
            room.roomId,
            `🃏 ${item.icon || ''} ${item.text || ''}`.replace(/\s+/g, ' ').trim(),
            item.kind === 'winner' ? 'success' : 'info',
            { gameMode: 'liar', meta: { kind:item.kind || null, event:'liar_history', playerId:item.playerId || null, playerName:item.playerName || null } }
        );
    });

    if (fresh.length) {
        room.gameState.lastLoggedHistoryAt = new Date(fresh[fresh.length - 1].at).getTime();
    }
}

function emitLiarRoomState(room) {
    if (!room || room.settings.gameMode !== 'liar') return;
    flushLiarHistoryToLogs(room);
    finalizeLiarGameIfNeeded(room);
    emitLiarState(room);
    io.to(room.roomId).emit('roomUpdate', buildRoomUpdatePayload(room));
}

function finalizeLiarGameIfNeeded(room) {
    const state = room?.gameState;
    if (!state || state.phase !== 'finished' || !state.winner || state.statsRecordedAt) return;

    statsManager.recordGameEnd(room.roomId, {
        mode: 'liar',
        winner: state.winner,
        players: state.players,
        roomName: room.name
    });
    state.statsRecordedAt = new Date().toISOString();
    clearLiarPhaseTimer(room.roomId);
    notifyGameEndAfterRecord(room);
    scheduleFinishedGameReturnToLobby(room);
}

function getPokerRoom(socket) {
    const room = getSocketRoom(socket);
    if (!room || !isPokerMode(room.settings.gameMode)) return null;
    return room;
}

function clearPokerPhaseTimer(roomId, resetPhaseEndsAt = true) {
    const timer = pokerPhaseTimeouts.get(roomId);
    if (timer) {
        clearTimeout(timer.timeoutId);
        pokerPhaseTimeouts.delete(roomId);
    }
    if (!resetPhaseEndsAt) return;
    const room = roomManager.getRoom(roomId);
    if (room?.gameState) room.gameState.phaseEndsAt = null;
}

function clearPokerBotTimer(roomId) {
    const timeoutId = pokerBotTimeouts.get(roomId);
    if (timeoutId) {
        clearTimeout(timeoutId);
        pokerBotTimeouts.delete(roomId);
    }
}

// /m โป๊กเกอร์: แอดมินเว็บเท่านั้น (ทั้งโต๊ะสนุกและโต๊ะเงิน) — หัวห้องเป็นผู้เล่นด้วย ปล่อยให้ส่องไพ่/เสกชิปคือโกง
function canPokerDebug(room, playerId) {
    if (!room || !playerId) return false;
    return isSiteAdminPlayer(playerId);
}

function isPokerCashRoom(room) {
    return room?.gameState?.tableType === 'cash' || room?.settings?.pokerTableType === 'cash';
}

// ===== โต๊ะเงิน: คืนชิปของมือที่ไม่ได้เล่นจนจบ =====
// ทุกชิปที่หักจากกระเป๋าเข้ามือถูกจดเป็นเงินพัก (walletManager.pokerEscrow) ในแถวเดียวกับยอดเงิน
// มือจบปกติ engine ล้างเงินพักทันทีตอนจ่ายกอง → เงินพักที่ยังค้าง = มือนั้นไม่มีวันจบแล้ว
// (หัวห้องจบโต๊ะ / แอดมินปิดห้อง / ห้องถูกเก็บกวาด / เซิร์ฟเวอร์รีสตาร์ต) → คืนให้เจ้าของ
// ตัดสินจากเงินพักในกระเป๋า ไม่ใช่ snapshot ห้อง (เซฟแค่นาทีละครั้ง อาจเก่ากว่ากระเป๋า)
function isLivePokerHand(room, handKey) {
    const state = room && room.gameState;
    return !!(state && isPokerMode(room.settings.gameMode) && state.handUid === handKey
        && state.status === 'playing' && state.phase !== 'finished' && state.phase !== 'lobby');
}

function refundStalePokerEscrows(reason) {
    let total = 0;
    walletManager.listEscrows().forEach(entry => forOneRoom(entry.roomId, '[poker] คืนชิปมือค้างไม่สำเร็จ', () => {
        const room = entry.roomId ? roomManager.getRoom(entry.roomId) : null;
        if (isLivePokerHand(room, entry.key)) return;
        const amount = walletManager.refundEscrow(entry.playerId, entry.key);
        if (amount <= 0) return;
        total += amount;
        addServerLog(io, 'system', entry.roomId || null,
            `[โป๊กเกอร์] คืนชิป ${amount.toLocaleString('th-TH')} จากมือที่ไม่จบ (${reason})`, 'warning',
            { gameMode: room?.settings?.gameMode || null, meta: { event: 'poker_escrow_refund', playerId: entry.playerId, amount, reason } });
    }));
    return total;
}

// บูตใหม่: มือโต๊ะเงินที่ค้างจาก snapshot ห้อง เชื่อไม่ได้ว่าตรงกับกระเป๋า → ยกเลิกมือ คืนชิป กลับห้องรอ
function voidCashPokerHandsOnBoot() {
    roomManager.forEachRoom(room => {
        if (!isPokerMode(room.settings.gameMode) || !isPokerCashRoom(room)) return;
        const state = room.gameState;
        if (!state || state.status !== 'playing') return;
        roomManager.resetRoomGame(room.roomId);
        console.log(`[poker] boot: voided unfinished cash hand in room ${room.roomId}`);
    }, '[poker] ยกเลิกมือค้างไม่สำเร็จ');
    return refundStalePokerEscrows('เซิร์ฟเวอร์รีสตาร์ต');
}

// บอทลงชิปช้าลงให้คนอ่านทัน (เดิม 0.7–1.2 วิ บอท 3 ตัวจบรอบใน 2 วิ) — ตอนเลือกทิ้งยังเร็วเหมือนเดิม
const POKER_BOT_BET_MS = Number(process.env.POKER_BOT_BET_MS) >= 0 && process.env.POKER_BOT_BET_MS !== '' && process.env.POKER_BOT_BET_MS != null ? Number(process.env.POKER_BOT_BET_MS) : 1400;
function pokerBotDelayMs(phase) {
    if (phase === 'bet') return POKER_BOT_BET_MS + Math.floor(Math.random() * 600);
    return 700 + Math.floor(Math.random() * 500);
}

function schedulePokerBots(room) {
    if (!room || !isPokerMode(room.settings.gameMode)) return;
    clearPokerBotTimer(room.roomId);
    const state = room.gameState;
    if (!state || state.status !== 'playing' || !['select', 'bet'].includes(state.phase)) {
        return;
    }
    const needsBot = (state.players || []).some(player => {
        if (!String(player.playerId || '').startsWith('bot_') || player.sittingOut) return false;
        if (state.phase === 'select') return !player.ready;
        return state.phase === 'bet' && state.toActPlayerId === player.playerId;
    });
    if (!needsBot) return;

    const timeoutId = setTimeout(() => {
        pokerBotTimeouts.delete(room.roomId);
        const current = roomManager.getRoom(room.roomId);
        if (!current || !isPokerMode(current.settings.gameMode)) return;
        try {
            const changed = getGameEngine(current.settings.gameMode).playBotTurns(current);
            if (changed) emitPokerRoomState(current);
        } catch (error) {
            reportGameError(typeof room !== 'undefined' ? room : (typeof roomId !== 'undefined' ? roomId : null), '[poker] bots failed', error);
            console.error('[poker] bots failed:', error.message);
        }
    }, pokerBotDelayMs(state.phase));
    pokerBotTimeouts.set(room.roomId, timeoutId);
}

function syncPokerPhaseTimer(room) {
    if (!room || !isPokerMode(room.settings.gameMode)) return;
    const state = room.gameState;
    if (!state || state.phase === 'finished' || state.phase === 'lobby' || !state.phaseEndsAt) {
        clearPokerPhaseTimer(room.roomId);
        return;
    }
    const existing = pokerPhaseTimeouts.get(room.roomId);
    if (existing && existing.endsAt === state.phaseEndsAt) return;
    clearPokerPhaseTimer(room.roomId, false);
    const delay = Math.max(250, state.phaseEndsAt - Date.now());
    const timeoutId = setTimeout(() => {
        pokerPhaseTimeouts.delete(room.roomId);
        const current = roomManager.getRoom(room.roomId);
        if (!current || !isPokerMode(current.settings.gameMode)) return;
        try {
            getGameEngine(current.settings.gameMode).autoResolvePhase(current);
            emitPokerRoomState(current);
        } catch (error) {
            reportGameError(typeof room !== 'undefined' ? room : (typeof roomId !== 'undefined' ? roomId : null), '[poker] auto resolve failed', error);
            console.error('[poker] auto resolve failed:', error.message);
        }
    }, delay);
    pokerPhaseTimeouts.set(room.roomId, { timeoutId, endsAt: state.phaseEndsAt });
}

function buildPokerStatePayload(room, playerId) {
    if (!room || !isPokerMode(room.settings.gameMode)) return null;
    const payload = getGameEngine(room.settings.gameMode).buildClientState(room, playerId);
    if (!payload) return null;
    payload.canDebug = canPokerDebug(room, playerId);
    payload.debugPeek = payload.canDebug
        && Array.isArray(room.gameState?.adminPeekIds)
        && room.gameState.adminPeekIds.includes(playerId);
    if (!payload.debugPeek && Array.isArray(payload.players)) {
        payload.players.forEach(player => {
            player.peekHand = null;
            player.peekKept = null;
            player.peekCards = null;
            player.peekTitle = null;
            player.peekCategory = null;
            player.peekRank = null;
        });
    }
    return payload;
}

function emitPokerState(room, targetSocketId = null, playerId = null) {
    if (!room || !isPokerMode(room.settings.gameMode)) return;
    syncPokerPhaseTimer(room);
    if (targetSocketId && playerId) {
        io.to(targetSocketId).emit('pokerState', buildPokerStatePayload(room, playerId));
        return;
    }
    room.players.forEach(player => {
        if (player.socketId) {
            io.to(player.socketId).emit('pokerState', buildPokerStatePayload(room, player.playerId));
        }
    });
}

function emitPokerRoomState(room) {
    if (!room || !isPokerMode(room.settings.gameMode)) return;
    finalizePokerHandIfNeeded(room);
    emitPokerState(room);
    schedulePokerBots(room);
    io.to(room.roomId).emit('roomUpdate', buildRoomUpdatePayload(room));
}

function finalizePokerHandIfNeeded(room) {
    const state = room?.gameState;
    if (!state) return;
    if (state.lastResult && !state.statsRecordedAt
        && (state.phase === 'reveal' || state.phase === 'between' || state.phase === 'finished')) {
        statsManager.recordGameEnd(room.roomId, {
            mode: room.settings.gameMode,
            winner: state.winner,
            winners: state.lastResult.winners,
            players: state.players,
            roomName: room.name,
            handNumber: state.handNumber
        });
        state.statsRecordedAt = new Date().toISOString();
        // เดิมโป๊กเกอร์ไม่มี log จบมือ/จบโต๊ะเลย (ข้อความในห้องมีอยู่แล้ว เลยจดแค่หลังบ้าน)
        notifyGameEndAfterRecord(room, { chat: false });
    }
    if (state.phase === 'finished' && !state.tableEndLoggedAt) {
        state.tableEndLoggedAt = new Date().toISOString();
        addServerLog(io, 'game', room.roomId, `${getGameModeLogStyle(room.settings.gameMode).emoji} ${getGameModeLogStyle(room.settings.gameMode).label} ปิดโต๊ะ — ${state.winner?.name ? state.winner.name + ' ชนะทั้งโต๊ะ' : 'เหลือผู้เล่นไม่พอ'} (มือที่ ${state.handNumber || 0})`, 'success', {
            gameMode: room.settings.gameMode,
            meta: { event: 'table_end', handNumber: state.handNumber || 0, winnerName: state.winner?.name || null }
        });
    }
    if (state.phase === 'finished') {
        clearPokerPhaseTimer(room.roomId);
        clearPokerBotTimer(room.roomId);
        scheduleFinishedGameReturnToLobby(room);
    }
}

// Broadcast เกมตามโหมดของห้อง ใช้เวลา state เปลี่ยนนอก flow ปกติ (เช่น คนออก/หลุดกลางเกม)
function broadcastGameStateForRoom(room) {
    if (!room || !room.settings) {
        return;
    }
    if (room.settings.gameMode === 'werewolf') {
        emitWerewolfRoomState(room);
    } else if (room.settings.gameMode === 'blackmarket') {
        emitBlackMarketState(room);
    } else if (room.settings.gameMode === 'spyfall') {
        emitSpyfallRoomState(room);
    } else if (room.settings.gameMode === 'undercover') {
        emitUndercoverRoomState(room);
    } else if (room.settings.gameMode === 'coup') {
        emitCoupRoomState(room);
    } else if (room.settings.gameMode === 'avalon') {
        emitAvalonRoomState(room);
    } else if (room.settings.gameMode === 'liar') {
        emitLiarRoomState(room);
    } else if (isPokerMode(room.settings.gameMode)) {
        emitPokerRoomState(room);
    } else if (room.settings.gameMode === 'pokdeng') {
        pokdengRuntime.emitRoomState(room);
    } else if (room.settings.gameMode === 'codenames') {
        codenamesRuntime.emitRoomState(room);
    } else if (room.settings.gameMode === 'party') {
        partyRuntime.emitRoomState(room);
    } else if (room.settings.gameMode === 'mystery') {
        mysteryRuntime.emitRoomState(room);
    } else if (diceRuntime.isMode(room.settings.gameMode)) {
        diceRuntime.emitRoomState(room);
    } else if (dummyRuntime.isMode(room.settings.gameMode)) {
        dummyRuntime.emitRoomState(room);
    } else if (liarDiceRuntime.isMode(room.settings.gameMode)) {
        liarDiceRuntime.emitRoomState(room);
    } else if (room.settings.gameMode === 'wavelength') {
        wavelengthRuntime.emitRoomState(room);
    } else if (room.settings.gameMode === 'drawguess') {
        drawguessRuntime.emitRoomState(room);
    } else if (room.settings.gameMode === 'slave') {
        slaveRuntime.emitRoomState(room);
    } else if (room.settings.gameMode === 'colorcards') {
        colorcardsRuntime.emitRoomState(room);
    } else if (room.settings.gameMode === 'setthi') {
        setthiRuntime.emitRoomState(room);
    }
}

// เรียกหลังผู้เล่นถูกเอาออกจากห้องกลางเกม (ออกเอง/ถูกเตะ/แบน/ถูกลบ) —
// ให้ engine รับรู้ (เช่น สายลับหนี → จบเกม) แล้วดัน state ใหม่ให้ทุกคน
// ไม่งั้นบอร์ดของคนที่เหลือยังโชว์คนที่ออกไปแล้วเป็นเป้าโหวต/เป้าแอคชันอยู่
// Insider: ผู้ดำเนินเกมออกกลางรอบ = ไม่มีใครเปิดคำ/คุมเวลาได้ ห้องค้าง
// ยกเลิกรอบนี้แบบไม่นับสถิติ แล้วพาทุกคนกลับห้องรอ
function cancelInsiderRoundWithoutMaster(room) {
    const status = room?.gameState?.status;
    if (!['role', 'word', 'in_progress'].includes(status)) return false;
    if ((room.gameState.players || []).some(p => p.role === gameMasterRole)) return false;

    const roomId = room.roomId;
    if (roomCountdowns.has(roomId)) {
        clearInterval(roomCountdowns.get(roomId));
        roomCountdowns.delete(roomId);
    }
    clearInsiderVoteTimer(roomId);
    clearInsiderReturnTimer(roomId);
    resetInsiderRoomAfterGame(room);
    addServerLog(io, 'game', roomId, '🎯 Insider ยกเลิกรอบ — คนตอบออกจากห้อง (ไม่นับสถิติ)', 'warning', {
        gameMode: 'insider', meta: { event: 'game_abort', reason: 'master_left' }
    });
    sendChatMessageToRoom(io, roomId, 'System', 'คนตอบออกจากห้อง รอบนี้ยกเลิก (ไม่นับสถิติ) เริ่มรอบใหม่ได้เลย', '#f39c12');
    io.to(roomId).emit('redirectToLobby', { roomId, reason: 'master-left' });
    io.to(roomId).emit('roomUpdate', buildRoomUpdatePayload(room));
    broadcastRoomList();
    return true;
}

// ---------- log การออกจากห้อง (ทุกทาง: ออกเอง/ปิดหน้า/หลุด/ถูกเตะ/แบน/ลบบัญชี/ย้ายห้อง) ----------
const LEAVE_REASON_LABELS = {
    leave: 'ออกเอง',
    beacon: 'ปิดหน้าเว็บ',
    disconnect: 'หลุดการเชื่อมต่อนานเกินเวลา',
    kick: 'หัวห้องเตะออก',
    admin_kick: 'แอดมินเตะออก',
    ban: 'ถูกแบน',
    deleted: 'บัญชีถูกลบ',
    switch_room: 'ย้ายไปห้องอื่น'
};

// ถ่ายข้อมูลห้องไว้ก่อนเอาคนออก — ห้องอาจถูกลบไปพร้อมคนสุดท้าย
function snapshotRoomForLog(roomId) {
    const room = roomId ? roomManager.getRoom(roomId) : null;
    if (!room) return null;
    return {
        roomId: room.roomId,
        roomName: room.name,
        gameMode: room.settings?.gameMode || null,
        inProgress: roomManager.isRoomGameInProgress(room),
        phase: room.gameState?.phase || room.gameState?.status || null
    };
}

function logPlayerRemoval(snapshot, roomAfter, playerId, reason = 'leave', extraMeta = {}) {
    if (!snapshot) return;
    try {
        const player = playerManager.getPlayer(playerId);
        const name = deletedPlayers.isDeleted(playerId) ? deletedPlayers.DELETED_NAME : player?.playerName || extraMeta.playerName || playerId;
        const reasonLabel = LEAVE_REASON_LABELS[reason] || reason;
        const closed = !roomAfter;
        const isKick = reason === 'kick' || reason === 'admin_kick';
        let message;
        let event = null;
        if (snapshot.inProgress) {
            event = isKick ? 'player_kicked' : 'player_left_midgame';
            message = `${name} ${isKick ? 'ถูกเตะออก' : 'ออก'}กลางเกม (${reasonLabel})${closed ? ' — ไม่มีคนเหลือ ห้องปิด เกมจบกลางคัน' : ''}`;
        } else if (isKick) {
            event = 'player_kicked';
            message = `${name} ถูก${reason === 'admin_kick' ? 'แอดมิน' : 'หัวห้อง'}เตะออกจากห้อง${closed ? ' — ห้องปิด' : ''}`;
        } else {
            message = `${name} ออกจากห้อง${reason === 'leave' ? '' : ` (${reasonLabel})`}${closed ? ' — ห้องปิด' : ''}`;
        }
        const meta = {
            playerId,
            reason,
            ...(snapshot.inProgress ? { phase: snapshot.phase } : {}),
            ...(closed ? { roomClosed: true } : {}),
            ...(playerManager.isBotPlayerId(playerId) ? { bot: true } : {}),
            ...extraMeta,
            ...(event ? { event } : {})
        };
        meta.playerName = name;
        addServerLog(io, 'leave', snapshot.roomId, message, snapshot.inProgress || isKick ? 'warning' : 'info', {
            roomName: snapshot.roomName,
            gameMode: snapshot.gameMode,
            meta
        });
    } catch (error) {
        console.error('[serverLogs] leave log failed:', error.message);
    }
}

function handleMidGamePlayerRemoval(room, playerId) {
    // helper เสริม — ห้าม throw ออกไปทำ flow ออกห้อง/เตะ/แบนพัง (callback จะไม่ถูกส่ง client ค้าง)
    try {
        if (!room || !roomManager.isRoomGameInProgress(room)) {
            return;
        }
        if (!room.settings.gameMode || room.settings.gameMode === 'insider') {
            try {
                if (!cancelInsiderRoundWithoutMaster(room)) {
                    // คนที่ออกเป็นคนสุดท้ายที่ยังไม่โหวต → สรุปผลเลย ไม่ต้องรอหมดเวลา
                    const gs = room.gameState;
                    if (gs.status === 'vote1' && insiderEngine.hasEveryoneVoted(gs, 'vote1')) finalizeInsiderVote1(room);
                    else if (gs.status === 'vote2' && insiderEngine.hasEveryoneVoted(gs, 'vote2')) finalizeInsiderVote2(room);
                    else if (gs.status === 'tiebreak' && !insiderEngine.findGuesser(gs)) finalizeInsiderTiebreak(room);
                }
            } catch (error) {
                reportGameError(typeof room !== 'undefined' ? room : (typeof roomId !== 'undefined' ? roomId : null), '[insider] cancel without master failed', error);
                console.error('[insider] cancel without master failed:', error?.message || error);
            }
        }
        if (room.settings.gameMode === 'spyfall') {
            try {
                getGameEngine('spyfall').handlePlayerLeft(room, playerId);
            } catch (error) {
                reportGameError(typeof room !== 'undefined' ? room : (typeof roomId !== 'undefined' ? roomId : null), '[spyfall] handlePlayerLeft failed', error);
                console.error('[spyfall] handlePlayerLeft failed:', error?.message || error);
            }
        }
        if (room.settings.gameMode === 'undercover') {
            try {
                getGameEngine('undercover').handlePlayerLeft(room, playerId);
            } catch (error) {
                reportGameError(typeof room !== 'undefined' ? room : (typeof roomId !== 'undefined' ? roomId : null), '[undercover] handlePlayerLeft failed', error);
                console.error('[undercover] handlePlayerLeft failed:', error?.message || error);
            }
        }
        if (room.settings.gameMode === 'coup') {
            try {
                getGameEngine('coup').handlePlayerLeft(room, playerId);
            } catch (error) {
                reportGameError(typeof room !== 'undefined' ? room : (typeof roomId !== 'undefined' ? roomId : null), '[coup] handlePlayerLeft failed', error);
                console.error('[coup] handlePlayerLeft failed:', error?.message || error);
            }
        }
        if (room.settings.gameMode === 'avalon') {
            try {
                getGameEngine('avalon').handlePlayerLeft(room, playerId);
            } catch (error) {
                reportGameError(typeof room !== 'undefined' ? room : (typeof roomId !== 'undefined' ? roomId : null), '[avalon] handlePlayerLeft failed', error);
                console.error('[avalon] handlePlayerLeft failed:', error?.message || error);
            }
        }
        if (room.settings.gameMode === 'liar') {
            try {
                getGameEngine('liar').handlePlayerLeft(room, playerId);
            } catch (error) {
                reportGameError(typeof room !== 'undefined' ? room : (typeof roomId !== 'undefined' ? roomId : null), '[liar] handlePlayerLeft failed', error);
                console.error('[liar] handlePlayerLeft failed:', error?.message || error);
            }
        }
        if (isPokerMode(room.settings.gameMode)) {
            try {
                getGameEngine(room.settings.gameMode).handlePlayerLeft(room, playerId);
            } catch (error) {
                reportGameError(typeof room !== 'undefined' ? room : (typeof roomId !== 'undefined' ? roomId : null), '[poker] handlePlayerLeft failed', error);
                console.error('[poker] handlePlayerLeft failed:', error?.message || error);
            }
        }
        if (room.settings.gameMode === 'pokdeng') {
            try {
                pokdengRuntime.handleLeft(room, playerId);
            } catch (error) {
                reportGameError(typeof room !== 'undefined' ? room : (typeof roomId !== 'undefined' ? roomId : null), '[pokdeng] handlePlayerLeft failed', error);
                console.error('[pokdeng] handlePlayerLeft failed:', error?.message || error);
            }
        }
        if (room.settings.gameMode === 'codenames') {
            try {
                codenamesRuntime.handleLeft(room, playerId);
            } catch (error) {
                reportGameError(typeof room !== 'undefined' ? room : (typeof roomId !== 'undefined' ? roomId : null), '[codenames] handlePlayerLeft failed', error);
                console.error('[codenames] handlePlayerLeft failed:', error?.message || error);
            }
        }
        if (room.settings.gameMode === 'party') {
            try {
                partyRuntime.handleLeft(room, playerId);
            } catch (error) {
                reportGameError(room, '[party] handlePlayerLeft failed', error);
            }
        }
        if (room.settings.gameMode === 'mystery') {
            try {
                mysteryRuntime.handleLeft(room, playerId);
            } catch (error) {
                reportGameError(room, '[mystery] handlePlayerLeft failed', error);
            }
        }
        if (diceRuntime.isMode(room.settings.gameMode)) {
            try {
                diceRuntime.handleLeft(room, playerId);
            } catch (error) {
                reportGameError(room, '[dice] handlePlayerLeft failed', error);
            }
        }
        // ดัมมี่: ทางนี้มาจากการออกจริงเท่านั้น (กดออก/เตะ/แบน/sweep หลังหลุดเกินเวลาพัก) — รีเฟรช/เน็ตหลุดไม่ผ่านที่นี่
        if (dummyRuntime.isMode(room.settings.gameMode)) {
            try {
                dummyRuntime.handleLeft(room, playerId);
            } catch (error) {
                reportGameError(room, '[dummy] handlePlayerLeft failed', error);
            }
        }
        // เต๋าโกหก: เหมือนดัมมี่ — ออกจริงเท่านั้น (3+ คน เต๋าคนออกถูกเอาออก เกมเดินต่อ · 2 คน จบ "มีคนออก")
        if (liarDiceRuntime.isMode(room.settings.gameMode)) {
            try {
                liarDiceRuntime.handleLeft(room, playerId);
            } catch (error) {
                reportGameError(room, '[liardice] handlePlayerLeft failed', error);
            }
        }
        if (room.settings.gameMode === 'wavelength') {
            try {
                wavelengthRuntime.handleLeft(room, playerId);
            } catch (error) {
                reportGameError(typeof room !== 'undefined' ? room : (typeof roomId !== 'undefined' ? roomId : null), '[wavelength] handlePlayerLeft failed', error);
                console.error('[wavelength] handlePlayerLeft failed:', error?.message || error);
            }
        }
        if (room.settings.gameMode === 'drawguess') {
            try {
                drawguessRuntime.handleLeft(room, playerId);
            } catch (error) {
                reportGameError(typeof room !== 'undefined' ? room : (typeof roomId !== 'undefined' ? roomId : null), '[drawguess] handlePlayerLeft failed', error);
                console.error('[drawguess] handlePlayerLeft failed:', error?.message || error);
            }
        }
        if (room.settings.gameMode === 'slave') slaveRuntime.handleLeft(room, playerId);
        if (room.settings.gameMode === 'colorcards') {
            try {
                colorcardsRuntime.handleLeft(room, playerId);
            } catch (error) {
                reportGameError(typeof room !== 'undefined' ? room : (typeof roomId !== 'undefined' ? roomId : null), '[colorcards] handlePlayerLeft failed', error);
                console.error('[colorcards] handlePlayerLeft failed:', error?.message || error);
            }
        }
        if (room.settings.gameMode === 'setthi') {
            try {
                setthiRuntime.handleLeft(room, playerId);
            } catch (error) {
                reportGameError(typeof room !== 'undefined' ? room : (typeof roomId !== 'undefined' ? roomId : null), '[setthi] handlePlayerLeft failed', error);
                console.error('[setthi] handlePlayerLeft failed:', error?.message || error);
            }
        }
        if (room.settings.gameMode === 'werewolf') {
            try {
                getGameEngine('werewolf').handlePlayerLeft(room, playerId);
            } catch (error) {
                reportGameError(typeof room !== 'undefined' ? room : (typeof roomId !== 'undefined' ? roomId : null), '[werewolf] handlePlayerLeft failed', error);
                console.error('[werewolf] handlePlayerLeft failed:', error?.message || error);
            }
        }
        if (room.settings.gameMode === 'blackmarket') {
            try {
                getGameEngine('blackmarket').handlePlayerLeft(room, playerId);
            } catch (error) {
                reportGameError(typeof room !== 'undefined' ? room : (typeof roomId !== 'undefined' ? roomId : null), '[blackmarket] handlePlayerLeft failed', error);
                console.error('[blackmarket] handlePlayerLeft failed:', error?.message || error);
            }
            scheduleBlackMarketBots(room.roomId);
        }
        broadcastGameStateForRoom(room);
    } catch (error) {
        reportGameError(typeof room !== 'undefined' ? room : (typeof roomId !== 'undefined' ? roomId : null), '[game] mid-game removal resync failed', error);
        console.error('[game] mid-game removal resync failed:', error?.message || error);
    }
}

function scheduleWerewolfStateBroadcast(room, delayMs = WEREWOLF_PHASE_TRANSITION_DELAY_MS) {
    if (!room || room.settings.gameMode !== 'werewolf') {
        return;
    }

    clearWerewolfPhaseTimer(room.roomId);
    clearWerewolfTransitionTimer(room.roomId);

    if (!delayMs || delayMs <= 0) {
        emitWerewolfRoomState(room);
        return;
    }

    room.gameState.phaseEndsAt = null;
    const expectedPhase = room.gameState.phase;
    const expectedDayNumber = room.gameState.dayNumber;
    const expectedWinner = room.gameState.winner || null;

    const timeoutId = setTimeout(() => {
        werewolfTransitionTimeouts.delete(room.roomId);

        const currentRoom = roomManager.getRoom(room.roomId);
        if (!currentRoom || currentRoom.settings.gameMode !== 'werewolf') {
            return;
        }

        if (
            currentRoom.gameState.phase !== expectedPhase ||
            currentRoom.gameState.dayNumber !== expectedDayNumber ||
            (currentRoom.gameState.winner || null) !== expectedWinner
        ) {
            return;
        }

        emitWerewolfRoomState(currentRoom);
    }, delayMs);

    werewolfTransitionTimeouts.set(room.roomId, {
        timeoutId,
        phase: expectedPhase,
        dayNumber: expectedDayNumber
    });
}

function clearWerewolfPhaseTimer(roomId, resetPhaseEndsAt = true) {
    const timer = werewolfPhaseTimeouts.get(roomId);
    if (timer) {
        clearTimeout(timer.timeoutId);
        werewolfPhaseTimeouts.delete(roomId);
    }

    if (!resetPhaseEndsAt) {
        return;
    }
    clearWerewolfBotTimer(roomId);

    const room = roomManager.getRoom(roomId);
    if (room && room.settings.gameMode === 'werewolf' && room.gameState) {
        room.gameState.phaseEndsAt = null;
    }
}

function syncWerewolfPhaseTimer(room) {
    if (!room || room.settings.gameMode !== 'werewolf') {
        return;
    }

    if (werewolfTransitionTimeouts.has(room.roomId)) {
        console.debug('[werewolf][timer] skip sync during transition', {
            roomId: room.roomId,
            phase: room.gameState?.phase
        });
        return;
    }

    const phase = room.gameState.phase;
    const activePhase = phase === 'night' || phase === 'day-discussion' || phase === 'day-vote';
    if (!activePhase || room.gameState.winner) {
        clearWerewolfPhaseTimer(room.roomId);
        return;
    }

    const now = Date.now();
    const existingTimer = werewolfPhaseTimeouts.get(room.roomId);
    if (existingTimer && existingTimer.phase === phase && room.gameState.phaseEndsAt && room.gameState.phaseEndsAt > now
        && (!existingTimer.endsAt || existingTimer.endsAt === room.gameState.phaseEndsAt)) {
        return;
    }

    if (room.gameState.phaseEndsAt && room.gameState.phaseEndsAt <= now) {
        clearWerewolfPhaseTimer(room.roomId, false);
        try {
            const werewolfEngine = getGameEngine('werewolf');
            console.debug('[werewolf][timer] overdue resolve start', {
                roomId: room.roomId,
                phase,
                dayNumber: room.gameState.dayNumber,
                phaseEndsAt: room.gameState.phaseEndsAt
            });
            const resolution = werewolfEngine.autoResolvePhase(room);
            console.debug('[werewolf][timer] overdue resolve done', {
                roomId: room.roomId,
                phase,
                resolution,
                nextPhase: room.gameState.phase,
                winner: room.gameState.winner
            });
            sendChatMessageToRoom(
                io,
                room.roomId,
                'System',
                phase === 'night'
                    ? 'หมดคืนแล้ว เกมกำลังพาเข้าสู่ช่วงเช้า'
                    : (phase === 'day-discussion' ? 'หมดเวลาพูดคุยแล้ว เปิดให้ทุกคนโหวตทันที' : 'หมดเวลาโหวตแล้ว เกมกำลังสรุปผลโหวต'),
                '#95a5a6'
            );
            emitWerewolfRoomState(room);
        } catch (error) {
            reportGameError(typeof room !== 'undefined' ? room : (typeof roomId !== 'undefined' ? roomId : null), '[werewolf] overdue auto resolve failed', error);
            console.error('[werewolf] overdue auto resolve failed:', {
                roomId: room.roomId,
                phase,
                error: error?.message || error
            });
        }
        return;
    }

    clearWerewolfPhaseTimer(room.roomId, false);

    // เวลาแต่ละช่วงมาจากการตั้งค่าห้อง (ค่าเริ่มต้น 60 / 180 / 60 วิ)
    const werewolfTimerEngine = getGameEngine('werewolf');
    const NIGHT_DURATION_MS = werewolfTimerEngine.getPhaseDurationMs(room, 'night');
    const DISCUSSION_DURATION_MS = werewolfTimerEngine.getPhaseDurationMs(room, 'day-discussion');
    const VOTE_DURATION_MS = werewolfTimerEngine.getPhaseDurationMs(room, 'day-vote');
    const recapBufferMs = phase === 'day-discussion'
        ? Math.max(0, Number(room.gameState.phaseTimerBufferMs || 0))
        : 0;
    if (recapBufferMs > 0) {
        room.gameState.phaseTimerBufferMs = 0;
    }
    const durationMs = (phase === 'night'
        ? NIGHT_DURATION_MS
        : (phase === 'day-discussion' ? DISCUSSION_DURATION_MS : VOTE_DURATION_MS)) + recapBufferMs;
    const targetEndsAt = room.gameState.phaseEndsAt && room.gameState.phaseEndsAt > now
        ? room.gameState.phaseEndsAt
        : now + durationMs;
    const delayMs = Math.max(0, targetEndsAt - now);
    room.gameState.phaseEndsAt = targetEndsAt;

    console.debug('[werewolf][timer] scheduled', {
        roomId: room.roomId,
        phase,
        durationMs: delayMs,
        phaseEndsAt: room.gameState.phaseEndsAt,
        players: Array.isArray(room.gameState.players) ? room.gameState.players.length : 0
    });

    const timeoutId = setTimeout(() => {
        werewolfPhaseTimeouts.delete(room.roomId);

        const currentRoom = roomManager.getRoom(room.roomId);
        if (!currentRoom || currentRoom.settings.gameMode !== 'werewolf') {
            console.debug('[werewolf][timer] aborted, room missing or wrong mode', { roomId: room.roomId, phase });
            return;
        }

        if (currentRoom.gameState.phase !== phase || currentRoom.gameState.winner) {
            console.debug('[werewolf][timer] aborted, phase changed or winner already set', {
                roomId: room.roomId,
                expectedPhase: phase,
                actualPhase: currentRoom.gameState.phase,
                winner: currentRoom.gameState.winner
            });
            return;
        }

        try {
            const werewolfEngine = getGameEngine('werewolf');
            console.debug('[werewolf][timer] auto resolve start', {
                roomId: currentRoom.roomId,
                phase,
                dayNumber: currentRoom.gameState.dayNumber
            });
            const wasVoteLastCall = phase === 'day-vote' && !!currentRoom.gameState.voteClosesAt;
            const resolution = werewolfEngine.autoResolvePhase(currentRoom);
            if (resolution && resolution.resolved === false) {
                console.warn('[werewolf][timer] auto resolve incomplete', {
                    roomId: currentRoom.roomId,
                    phase,
                    resolution,
                    nextPhase: currentRoom.gameState.phase
                });
            }
            console.debug('[werewolf][timer] auto resolve done', {
                roomId: currentRoom.roomId,
                phase,
                resolution,
                nextPhase: currentRoom.gameState.phase,
                winner: currentRoom.gameState.winner
            });
            sendChatMessageToRoom(
                io,
                currentRoom.roomId,
                'System',
                phase === 'night'
                    ? 'หมดคืนแล้ว เกมกำลังพาเข้าสู่ช่วงเช้า'
                    : (phase === 'day-discussion'
                        ? 'หมดเวลาพูดคุยแล้ว เปิดให้ทุกคนโหวตทันที'
                        : (wasVoteLastCall ? 'ปิดโหวตแล้ว เกมกำลังสรุปผลโหวต' : 'หมดเวลาโหวตแล้ว เกมกำลังสรุปผลโหวต')),
                '#95a5a6'
            );

            emitWerewolfRoomState(currentRoom);
        } catch (error) {
            reportGameError(typeof room !== 'undefined' ? room : (typeof roomId !== 'undefined' ? roomId : null), '[werewolf] auto resolve failed', error);
            console.error('[werewolf] auto resolve failed:', {
                roomId: room.roomId,
                phase,
                error: error?.message || error
            });
        }
    }, delayMs);

    werewolfPhaseTimeouts.set(room.roomId, { phase, timeoutId, endsAt: targetEndsAt });
}

// onlyOverdue: หยุดทันทีที่ deadline ของ phase ใหม่ยังไม่ถึง — ใช้ตอนกู้หลัง restart
// (ไม่ใส่แล้วจะไล่ resolve หลาย phase รวด โหวต/สกิลถูกเติมอัตโนมัติทั้งที่ผู้เล่นยังออนไลน์)
function forceResolveStuckWerewolfRoom(room, { onlyOverdue = false } = {}) {
    if (!room || room.settings.gameMode !== 'werewolf' || !roomManager.isRoomGameInProgress(room)) {
        return;
    }

    const werewolfEngine = getGameEngine('werewolf');
    const timedPhases = new Set(['night', 'day-discussion', 'day-vote']);
    let safety = 0;

    while (safety < 20 && roomManager.isRoomGameInProgress(room) && timedPhases.has(room.gameState.phase)
        && (!onlyOverdue || (room.gameState.phaseEndsAt && room.gameState.phaseEndsAt <= Date.now()))) {
        try {
            werewolfEngine.autoResolvePhase(room);
        } catch (error) {
            reportGameError(typeof room !== 'undefined' ? room : (typeof roomId !== 'undefined' ? roomId : null), '[werewolf] force resolve failed', error);
            console.error('[werewolf] force resolve failed:', {
                roomId: room.roomId,
                phase: room.gameState.phase,
                error: error?.message || error
            });
            break;
        }
        safety += 1;
    }
}

function recoverGamePhaseTimers() {
    roomManager.forEachRoom((room) => {
        if (roomManager.getOnlinePlayerCount(room) === 0) {
            return;
        }

        if (room.settings.gameMode === 'werewolf') {
            if (room.gameState.phaseEndsAt && room.gameState.phaseEndsAt <= Date.now()) {
                forceResolveStuckWerewolfRoom(room, { onlyOverdue: true });
            }
            syncWerewolfPhaseTimer(room);
            return;
        }

        if (room.settings.gameMode === 'blackmarket') {
            if (room.gameState.phaseEndsAt && room.gameState.phaseEndsAt <= Date.now()) {
                forceResolveStuckBlackMarketRoom(room, { onlyOverdue: true });
            }
            syncBlackMarketPhaseTimer(room);
            return;
        }

        if (room.settings.gameMode === 'spyfall') {
            if (room.gameState.phaseEndsAt && room.gameState.phaseEndsAt <= Date.now()) {
                const spyfallEngine = getGameEngine('spyfall');
                spyfallEngine.autoResolvePhase(room);
            }
            syncSpyfallPhaseTimer(room);
        }

        if (room.settings.gameMode === 'undercover') {
            if (room.gameState.phaseEndsAt && room.gameState.phaseEndsAt <= Date.now()) {
                getGameEngine('undercover').autoResolvePhase(room);
            }
            // resolve อาจจบเกม — emit จะ finalize (สถิติ/กลับห้อง) และตั้ง timer ใหม่ให้เอง
            emitUndercoverRoomState(room);
            // จบไปแล้วก่อนรีสตาร์ต — ตั้งนับถอยหลังกลับห้องรอใหม่ ไม่งั้นห้องค้างหน้าผล
            if (room.gameState.phase === 'finished') scheduleUndercoverReturnToLobby(room);
            return;
        }

        if (room.settings.gameMode === 'coup') {
            if (room.gameState.phaseEndsAt && room.gameState.phaseEndsAt <= Date.now()) {
                getGameEngine('coup').autoResolvePhase(room);
                // resolve อาจจบเกม — ต้อง finalize (บันทึกสถิติ/นับถอยหลังกลับห้อง) + ตั้ง timer ใหม่
                emitCoupRoomState(room);
                return;
            }
            syncCoupPhaseTimer(room);
            scheduleCoupBots(room);
        }

        if (room.settings.gameMode === 'avalon') {
            if (room.gameState.phaseEndsAt && room.gameState.phaseEndsAt <= Date.now()) {
                getGameEngine('avalon').autoResolvePhase(room);
                // resolve อาจจบเกม — ต้อง finalize (บันทึกสถิติ/นับถอยหลังกลับห้อง) + ตั้ง timer ใหม่
                emitAvalonRoomState(room);
                return;
            }
            syncAvalonPhaseTimer(room);
        }

        if (room.settings.gameMode === 'liar') {
            if (room.gameState.phaseEndsAt && room.gameState.phaseEndsAt <= Date.now()) {
                getGameEngine('liar').autoResolvePhase(room);
                // resolve อาจจบเกม — ต้อง finalize (บันทึกสถิติ/นับถอยหลังกลับห้อง) + ตั้ง timer ใหม่
                emitLiarRoomState(room);
                return;
            }
            syncLiarPhaseTimer(room);
        }

        if (isPokerMode(room.settings.gameMode)) {
            if (room.gameState.phaseEndsAt && room.gameState.phaseEndsAt <= Date.now()) {
                getGameEngine(room.settings.gameMode).autoResolvePhase(room);
            }
            syncPokerPhaseTimer(room);
        }

        if (room.settings.gameMode === 'pokdeng') {
            pokdengRuntime.recover(room);
        }

        if (room.settings.gameMode === 'codenames') {
            codenamesRuntime.recover(room);
        }

        if (room.settings.gameMode === 'party') {
            partyRuntime.recover(room);
        }
        if (room.settings.gameMode === 'mystery') {
            mysteryRuntime.recover(room);
        }
        if (diceRuntime.isMode(room.settings.gameMode)) {
            diceRuntime.recover(room);
        }
        if (dummyRuntime.isMode(room.settings.gameMode)) {
            dummyRuntime.recover(room);
        }
        if (liarDiceRuntime.isMode(room.settings.gameMode)) {
            liarDiceRuntime.recover(room);
        }
        if (room.settings.gameMode === 'wavelength') {
            wavelengthRuntime.recover(room);
        }

        if (room.settings.gameMode === 'drawguess') {
            drawguessRuntime.recover(room);
        }

        if (room.settings.gameMode === 'slave') slaveRuntime.recover(room);
        if (room.settings.gameMode === 'colorcards') {
            colorcardsRuntime.recover(room);
        }

        if (room.settings.gameMode === 'setthi') {
            setthiRuntime.recover(room);
        }

        if (!room.settings.gameMode || room.settings.gameMode === 'insider') {
            // ถาม–ตอบ / คุย / โหวต — เดิมกู้แค่ vote2 นาฬิกาถาม–ตอบหายหลัง restart ห้องค้างตลอด
            syncInsiderPhaseTimers(room);
        }
    }, '[recover] เดินเกมต่อไม่สำเร็จ');
}

function runRoomCleanupSweep() {
    if (startup.getPhase() === 'stopping') return; // ตัดสายทุกคนแล้ว อย่าเข้าใจผิดว่าห้องร้าง
    // เกม engine แก้ room.gameState ตรงๆ โดยไม่ผ่าน roomManager จึงไม่มีใครสั่งเซฟ
    // ถ้าเซิร์ฟเวอร์รีสตาร์ตกลางเกม (Render รีบ่อย) ห้องจะถูกกู้คืนด้วย state เก่า
    // ยิงเซฟตามรอบ sweep เพื่อจำกัดความเก่าไว้ไม่เกิน 1 รอบ
    roomManager.schedulePersistRooms();
    refundStalePokerEscrows('ห้องถูกปิด/เก็บกวาด');

    const activeSocketIds = new Set(Array.from(io.sockets.sockets.keys()));
    const staleSocketPlayers = roomManager.reconcileSocketState(activeSocketIds, ROOM_OFFLINE_GRACE_MS);
    const removedOfflinePlayers = roomManager.purgeDisconnectedPlayers(ROOM_OFFLINE_GRACE_MS);
    const affectedRoomIds = new Set();

    // ทาง sweep ลบคนด้วย leaveRoom ตรงๆ — ต้องแจ้ง engine เหมือนทาง timeout
    // (ไม่งั้นที่นั่งค้าง "ยังไม่ออก" แล้วเกมที่รอตาคนนั้นค้างตลอด เช่น สลาฟ) · broadcast ทีเดียวต่อห้องท้าย sweep
    const notifyEngineOfRemoval = entry => {
        const removedFromRoom = roomManager.getRoom(entry.roomId);
        if (removedFromRoom) handleMidGamePlayerRemoval(removedFromRoom, entry.playerId);
    };

    staleSocketPlayers.forEach(entry => forOneRoom(entry.roomId, '[sweep] แจ้งเกมว่ามีคนออกไม่สำเร็จ', () => {
        affectedRoomIds.add(entry.roomId);
        addServerLog(io, 'system', entry.roomId, `[Cleanup] ${entry.playerName} (${entry.reason})`, 'warning');
        if (entry.reason === 'stale-socket-removed') notifyEngineOfRemoval(entry);
    }));

    removedOfflinePlayers.forEach(entry => forOneRoom(entry.roomId, '[sweep] แจ้งเกมว่ามีคนออกไม่สำเร็จ', () => {
        affectedRoomIds.add(entry.roomId);
        addServerLog(io, 'system', entry.roomId, `[Cleanup] ลบ ${entry.playerName} ออกจากห้องเพราะ offline นานเกินกำหนด`, 'warning');
        // หลังรีสตาร์ต timer ตัดคนหลุดหายไป ทางนี้จึงเป็นทางเดียวที่ลบคน
        notifyEngineOfRemoval(entry);
    }));

    roomManager.collectAbandonCandidates().forEach(candidate => forOneRoom(candidate.roomId, '[sweep] ปิดห้องร้างไม่สำเร็จ', () => {
        const room = roomManager.getRoom(candidate.roomId);
        if (!room) {
            return;
        }

        // engine ห้องเดียวที่ throw ต้องไม่ทำ sweep ทั้งรอบพัง (เคยทำให้ห้องสลาฟค้างถาวร)
        try {
        if (room.settings.gameMode === 'werewolf' && roomManager.isRoomGameInProgress(room)) {
            forceResolveStuckWerewolfRoom(room);
        }
        if (room.settings.gameMode === 'blackmarket' && roomManager.isRoomGameInProgress(room)) {
            forceResolveStuckBlackMarketRoom(room);
        }
        if (room.settings.gameMode === 'spyfall' && roomManager.isRoomGameInProgress(room)) {
            const spyfallEngine = getGameEngine('spyfall');
            spyfallEngine.autoResolvePhase(room);
            emitSpyfallRoomState(room);
        }
        if (room.settings.gameMode === 'undercover' && roomManager.isRoomGameInProgress(room)) {
            getGameEngine('undercover').autoResolvePhase(room);
            emitUndercoverRoomState(room);
        }
        if (room.settings.gameMode === 'coup' && roomManager.isRoomGameInProgress(room)) {
            getGameEngine('coup').autoResolvePhase(room);
            emitCoupRoomState(room);
        }
        if (room.settings.gameMode === 'avalon' && roomManager.isRoomGameInProgress(room)) {
            getGameEngine('avalon').autoResolvePhase(room);
            emitAvalonRoomState(room);
        }
        if (room.settings.gameMode === 'liar' && roomManager.isRoomGameInProgress(room)) {
            getGameEngine('liar').autoResolvePhase(room);
            emitLiarRoomState(room);
        }
        if (isPokerMode(room.settings.gameMode) && roomManager.isRoomGameInProgress(room)) {
            getGameEngine(room.settings.gameMode).autoResolvePhase(room);
            emitPokerRoomState(room);
        }
        if (room.settings.gameMode === 'pokdeng' && roomManager.isRoomGameInProgress(room)) {
            pokdengRuntime.forceResolve(room);
        }
        if (room.settings.gameMode === 'drawguess') {
            drawguessRuntime.forceResolve(room);
        }
        if (room.settings.gameMode === 'party' && roomManager.isRoomGameInProgress(room)) {
            partyRuntime.forceResolve(room);
        }
        if (room.settings.gameMode === 'mystery' && roomManager.isRoomGameInProgress(room)) {
            mysteryRuntime.forceResolve(room);
        }
        if (diceRuntime.isMode(room.settings.gameMode) && roomManager.isRoomGameInProgress(room)) {
            diceRuntime.forceResolve(room);
        }
        if (dummyRuntime.isMode(room.settings.gameMode) && roomManager.isRoomGameInProgress(room)) {
            dummyRuntime.forceResolve(room);
        }
        if (liarDiceRuntime.isMode(room.settings.gameMode) && roomManager.isRoomGameInProgress(room)) {
            liarDiceRuntime.forceResolve(room);
        }
        if (room.settings.gameMode === 'wavelength' && roomManager.isRoomGameInProgress(room)) {
            wavelengthRuntime.forceResolve(room);
        }
        if (room.settings.gameMode === 'slave' && roomManager.isRoomGameInProgress(room)) slaveRuntime.forceResolve(room);
        if (room.settings.gameMode === 'colorcards' && roomManager.isRoomGameInProgress(room)) {
            colorcardsRuntime.forceResolve(room);
        }
        if (room.settings.gameMode === 'setthi' && roomManager.isRoomGameInProgress(room)) {
            setthiRuntime.forceResolve(room);
        }
        if (!room.settings.gameMode || room.settings.gameMode === 'insider') {
            syncInsiderPhaseTimers(room, { onlyOverdue: true });
        }
        } catch (error) {
            roomLoopFailed(room, '[sweep] force-resolve failed', error);
        }

        clearCoupPhaseTimer(candidate.roomId);
        clearAvalonPhaseTimer(candidate.roomId);
        clearLiarPhaseTimer(candidate.roomId);
        clearPokerPhaseTimer(candidate.roomId);
        clearPokerBotTimer(candidate.roomId);
        pokdengRuntime.clearTimers(candidate.roomId);
        codenamesRuntime.clearTimers(candidate.roomId);
        wavelengthRuntime.clearTimers(candidate.roomId);
        partyRuntime.clearTimers(candidate.roomId);
        mysteryRuntime.clearTimers(candidate.roomId);
        diceRuntime.clearTimers(candidate.roomId);
        dummyRuntime.clearTimers(candidate.roomId);
        liarDiceRuntime.clearTimers(candidate.roomId);
        colorcardsRuntime.clearTimers(candidate.roomId);
        slaveRuntime.clearTimers(candidate.roomId);
        setthiRuntime.clearTimers(candidate.roomId);
        clearWerewolfPhaseTimer(candidate.roomId);
        clearWerewolfTransitionTimer(candidate.roomId);
        clearBlackMarketPhaseTimer(candidate.roomId);
        clearSpyfallPhaseTimer(candidate.roomId);
        clearSpyfallReturnTimer(candidate.roomId);
        clearUndercoverPhaseTimer(candidate.roomId); clearUndercoverReturnTimer(candidate.roomId);
        clearFinishedReturnTimer(candidate.roomId);
        if (roomCountdowns.has(candidate.roomId)) {
            clearInterval(roomCountdowns.get(candidate.roomId));
            roomCountdowns.delete(candidate.roomId);
        }

        const { room: refreshedRoom, removedPlayers } = roomManager.finalizeAbandonedRoom(candidate.roomId);
        affectedRoomIds.add(candidate.roomId);

        addServerLog(
            io,
            'system',
            candidate.roomId,
            `[Cleanup] ปิดเกมค้าง "${candidate.roomName}" (ไม่มีคนออนไลน์) ลบ offline ${removedPlayers.length} คน`,
            'warning',
            { gameMode: candidate.gameMode || room.settings.gameMode }
        );

        if (refreshedRoom) {
            sendChatMessageToRoom(
                io,
                candidate.roomId,
                'System',
                'ไม่มีผู้เล่นออนไลน์นานเกินกำหนด — รีเซ็ตเกมและลบผู้เล่นที่หลุดออกแล้ว',
                '#e74c3c'
            );
            io.to(candidate.roomId).emit('tableAbandoned', {
                message: 'เกมถูกรีเซ็ตเพราะไม่มีใครออนไลน์'
            });
            io.to(candidate.roomId).emit('restartGame');
            io.to(candidate.roomId).emit('roomUpdate', buildRoomUpdatePayload(refreshedRoom));
            if (refreshedRoom.settings.gameMode === 'werewolf') {
                emitWerewolfRoomState(refreshedRoom);
            }
        } else {
            clearWerewolfPhaseTimer(candidate.roomId);
            clearWerewolfTransitionTimer(candidate.roomId);
        }
    }));

    recoverGamePhaseTimers();

    affectedRoomIds.forEach(roomId => forOneRoom(roomId, '[sweep] ส่งห้องล่าสุดไม่สำเร็จ', () => {
        const room = roomManager.getRoom(roomId);
        if (room) {
            io.to(roomId).emit('roomUpdate', buildRoomUpdatePayload(room));
        } else {
            clearAllRoomTimers(roomId);
        }
    }));

    if (affectedRoomIds.size > 0) {
        broadcastRoomList();
    }
}

async function ensurePersistedPlayer(playerId) {
    if (!playerManager.isValidPlayerId(playerId)) {
        throw new Error('Invalid player ID');
    }

    const existingPlayer = playerManager.getPlayer(playerId);
    if (existingPlayer) {
        await playerManager.updateLastSeen(playerId);
        return existingPlayer;
    }

    const needsApproval = gameSettingsManager.isApprovalRequired();
    return playerManager.createOrGetPlayer(playerId, { approved: !needsApproval });
}

function getRenderablePlayer(playerId) {
    if (playerId === SEO_PREVIEW_PLAYER_ID) {
        return {
            playerId: SEO_PREVIEW_PLAYER_ID,
            playerName: 'ผู้มาเยือน',
            color: '#3498db',
            avatar: '👤',
            avatarFrame: 'none',
            createdAt: null,
            lastSeen: null,
            isTransient: true,
            isSeoPreview: true
        };
    }

    return playerManager.buildTransientPlayer(playerId);
}

function resolveDisplayPlayerName(playerId, fallbackName = 'Unknown') {
    const player = playerManager.getPlayer(playerId);
    if (player && player.playerName && player.playerName.trim()) {
        return player.playerName;
    }
    return fallbackName;
}

function getPlayerRoomMembership(playerId) {
    const memberships = [];
    roomManager.getAllRooms().forEach(roomInfo => {
        const room = roomManager.getRoom(roomInfo.roomId);
        if (!room) return;

        const member = room.players.find(p => p.playerId === playerId);
        if (member) {
            memberships.push({
                roomId: room.roomId,
                roomName: room.name,
                online: !!member.socketId,
                isAdmin: room.admin === playerId
            });
        }
    });
    return memberships;
}

// ห้องของผู้เล่นทุกคนในรอบเดียว — เดิมเรียก getPlayerRoomMembership ต่อคน (ซึ่งไล่ getAllRooms ทั้งหมดทุกครั้ง)
// ผู้เล่น 8,000 × ห้อง 150 = ล้านกว่ารอบ บล็อก event loop ~25 วิ ทุกครั้งที่เปิด/รีเฟรชหลังบ้าน
function buildRoomMembershipIndex() {
    const index = new Map();
    roomManager.forEachRoom(room => {
        (room.players || []).forEach(member => {
            if (!member?.playerId) return;
            const list = index.get(member.playerId) || [];
            list.push({ roomId: room.roomId, roomName: room.name, online: !!member.socketId, isAdmin: room.admin === member.playerId });
            index.set(member.playerId, list);
        });
    });
    return index;
}

// guest ที่ไม่ได้ใช้งาน: ป้ายในตาราง พรีวิว และตอนลบจริงใช้กฎเดียวกัน
const { progressOf, keepReason: guestKeepReason } = require('./managers/guestCleanup')({ playerManager, walletManager, soloStats, setthiGold, adminMessageManager, seasonManager });
const connectedPlayerIds = () => new Set(Array.from(io.sockets.sockets.values(), connected => connected.playerId));

function classifyPlayerForAdmin(player, stat, bannedPlayerIds = new Set(), membershipIndex = null, onlineIds = connectedPlayerIds(), soloPlayers = soloStats.playerIds()) {
    const memberships = membershipIndex ? (membershipIndex.get(player.playerId) || []) : getPlayerRoomMembership(player.playerId);
    const totalGames = stat?.totalGames || 0;
    const isAutoNamed = playerManager.isAutoGeneratedName(player.playerName);
    const defaultProfile = playerManager.isDefaultProfile(player);
    const isBanned = bannedPlayerIds.has(player.playerId);
    const isPendingApproval = gameSettingsManager.isApprovalRequired() && player.approved === false;
    const lastSeenMs = player.lastSeen ? new Date(player.lastSeen).getTime() : 0;
    const ageHours = lastSeenMs > 0 ? (Date.now() - lastSeenMs) / (1000 * 60 * 60) : null;
    const isCleanupCandidate = !guestKeepReason(player, { stat, inRoom: memberships.length > 0, banned: isBanned, online: onlineIds.has(player.playerId), soloPlayers });

    let category = 'real';
    let categoryLabel = 'ผู้เล่นจริง';

    if (playerManager.isBotPlayerId(player.playerId)) {
        category = 'bot';
        categoryLabel = 'บอท';
    } else if (isCleanupCandidate) {
        category = 'ghost';
        categoryLabel = 'ghost/cleanup';
    } else if (isAutoNamed) {
        category = totalGames > 0 ? 'guest-active' : 'guest-idle';
        categoryLabel = totalGames > 0 ? 'guest ที่เคยเล่น' : 'guest อัตโนมัติ';
    }

    // ข้อมูล Google เห็นเฉพาะหลังบ้าน (snapshot นี้ส่งให้แอดมินเท่านั้น)
    const googleLink = playerManager.getGoogleLink(player.playerId);

    return {
        ...player,
        displayName: buildDisplayPlayerName(player.playerId, player.playerName),
        googleLinked: Boolean(googleLink),
        googleEmail: googleLink?.email || null,
        googlePicture: googleLink?.picture || null,
        useGooglePhoto: Boolean(player.useGooglePhoto),
        totalGames,
        hasStats: !!stat,
        statsLastPlayedAt: stat?.lastPlayedAt || null,
        inRooms: memberships,
        category,
        categoryLabel,
        isCleanupCandidate,
        isAutoGenerated: isAutoNamed,
        isDefaultProfile: defaultProfile,
        isBanned,
        isPendingApproval,
        isSiteAdmin: Boolean(player.isSiteAdmin),
        ageHours
    };
}

function getAdminPlayersData() {
    const players = playerManager.getAllPlayers();
    const stats = statsManager.getAllStats();
    const statsByPlayerId = new Map(stats.map(stat => [stat.playerId, stat]));
    const bannedPlayerIds = new Set(playerManager.getAllBannedPlayers().map(ban => ban.playerId));
    const membershipIndex = buildRoomMembershipIndex();
    const onlineIds = connectedPlayerIds();
    const soloPlayers = soloStats.playerIds();

    const annotatedPlayers = players
        .filter(player => !playerManager.isBotPlayerId(player.playerId))
        .map(player => classifyPlayerForAdmin(player, statsByPlayerId.get(player.playerId), bannedPlayerIds, membershipIndex, onlineIds, soloPlayers));
    const cleanupCandidates = annotatedPlayers.filter(player => player.isCleanupCandidate);
    const siteAdmins = annotatedPlayers
        .filter(player => player.isSiteAdmin)
        .sort((left, right) => (left.playerName || '').localeCompare(right.playerName || '', 'th'));

    return {
        annotatedPlayers,
        cleanupCandidates,
        siteAdmins,
        statsByPlayerId,
        summary: {
            realPlayers: annotatedPlayers.filter(player => player.category === 'real').length,
            guestActivePlayers: annotatedPlayers.filter(player => player.category === 'guest-active').length,
            guestIdlePlayers: annotatedPlayers.filter(player => player.category === 'guest-idle').length,
            cleanupCandidates: cleanupCandidates.length,
            siteAdmins: siteAdmins.length,
            googleLinkedPlayers: annotatedPlayers.filter(player => player.googleLinked).length,
            googlePhotoPlayers: annotatedPlayers.filter(player => player.googleLinked && player.useGooglePhoto && player.googlePicture).length
        }
    };
}

// ---------- ข้อมูลหลังบ้าน: คำนวณครั้งเดียว ใช้ซ้ำสั้นๆ ----------
// หลายแท็บ/หลายแอดมิน/รีเฟรชทุก 15 วิ ไม่ต้องคำนวณใหม่ทุกครั้ง · แอดมินแก้อะไร → ล้าง cache ทันที
const ADMIN_SNAPSHOT_TTL_MS = Number(process.env.ADMIN_SNAPSHOT_TTL_MS) || 3000;
let adminSnapshotCache = null;

function invalidateAdminSnapshot() {
    adminSnapshotCache = null;
}

function getAdminSnapshot(options = {}) {
    const now = Date.now();
    if (!options.fresh && adminSnapshotCache && now - adminSnapshotCache.at < ADMIN_SNAPSHOT_TTL_MS) return adminSnapshotCache;
    const playersData = getAdminPlayersData();
    const rooms = roomManager.getAllRooms().map(room => {
        const fullRoom = roomManager.getRoom(room.roomId);
        return { ...room, playerNames: fullRoom ? fullRoom.players.map(p => p.playerName) : [] };
    });
    const playerStats = statsManager.getAllStats().map(stat => ({
        ...stat,
        playerName: resolveDisplayPlayerName(stat.playerId, stat.playerName)
    }));
    const bannedPlayers = playerManager.getAllBannedPlayers();
    adminSnapshotCache = {
        at: now,
        playersData,
        rooms,
        playerStats,
        bannedPlayers,
        summary: {
            totalPlayers: playersData.annotatedPlayers.length,
            totalRooms: rooms.length,
            playingRooms: rooms.filter(room => room.gameStatus === 'playing').length,
            bannedPlayers: bannedPlayers.length,
            totalGames: playerStats.reduce((sum, stat) => sum + (stat.totalGames || 0), 0),
            statsRows: playerStats.length,
            siteAdmins: playersData.siteAdmins.length,
            cleanupCandidates: playersData.cleanupCandidates.length,
            playerSummary: playersData.summary,
            unreadMessages: adminMessageManager.getUnreadAdminCount()
        }
    };
    return adminSnapshotCache;
}

function emitRoomUpdatesForPlayer(playerId) {
    roomManager.getAllRooms().forEach(roomInfo => {
        const room = roomManager.getRoom(roomInfo.roomId);
        if (!room) {
            return;
        }

        if (room.players.some(player => player.playerId === playerId)) {
            io.to(room.roomId).emit('roomUpdate', buildRoomUpdatePayload(room));
        }
    });
}

// รูป Google ที่คนอื่นเห็น (player.avatarImage) เปลี่ยน — เปิด/ปิดใช้รูป, ล็อกอินได้รูปใหม่, ยกเลิกผูก
// อัปเดตก๊อปปี้ในห้อง/สถานะเกม แล้วส่ง state ใหม่ให้ห้องที่ผู้เล่นอยู่ (emoji กลับมาทันทีตอนปิด)
function broadcastAvatarImageChange(playerId) {
    const player = playerManager.getPlayer(playerId);
    roomManager.syncPlayerProfile(playerId, { avatarImage: player?.avatarImage || null });
    emitRoomUpdatesForPlayer(playerId);
    roomManager.findRoomIdsForPlayer(playerId).forEach(roomId => {
        const room = roomManager.getRoom(roomId);
        if (!room) return;
        try {
            broadcastGameStateForRoom(room);
        } catch (error) {
            console.error('[avatar] broadcast game state failed:', error.message);
        }
    });
}

// ลบบัญชี: ปุ่มลบทุกปุ่มใช้ทางนี้ทางเดียว (managers/playerErasure.js)
const playerErasure = require('./managers/playerErasure')({
    worldChat: worldChatStore,
    serverLogs: serverLogStore,
    activity: activityArchive,
    disconnect: (ids, message) => ids.forEach(playerId => disconnectPlayer(playerId, 'playerDeleted', { message })),
    leaveRooms(people) {
        roomManager.forgetPlayers(people, deletedPlayers.DELETED_NAME);
        people.forEach(({ playerId }) => {
            clearTimeout(disconnectTimeouts.get(playerId));
            disconnectTimeouts.delete(playerId);
            detachPlayerFromOtherRooms(null, playerId, null, 'deleted');
        });
    },
    chatRemoved: messageIds => worldChatHub.broadcastRemoved(messageIds),
    onResult: error => healthWatch.report('erase', error)
});

async function deletePlayers(playerIds, message = 'บัญชีของคุณถูกลบโดยแอดมิน', stillUnused = undefined) {
    const result = await playerErasure.erase(playerIds, message, stillUnused);
    broadcastRoomList();
    return result;
}

// คนนี้ยังล้างได้อยู่ไหมในวินาทีนี้ — ตารางที่แอดมินเห็นอาจเก่าแล้ว ระหว่างนั้นบางคนอาจกลับมาหรือผูก Google
function isStillUnusedGuest(playerId, minAgeHours) {
    const player = playerManager.getPlayer(playerId);
    if (!player || (player.lastSeen && Date.now() - new Date(player.lastSeen).getTime() < minAgeHours * 3600000)) return false;
    return !guestKeepReason(player, {
        stat: statsManager.getStats(playerId),
        inRoom: roomManager.findRoomIdsForPlayer(playerId).length > 0,
        banned: playerManager.isPlayerBanned(playerId),
        online: connectedPlayerIds().has(playerId)
    });
}

async function cleanupGhostPlayers(options = {}) {
    // ข้อมูลบางส่วนยังโหลดไม่ได้ = บอกไม่ได้ว่าใครมีอะไรจะเสีย → ไม่ล้างใคร
    if (!soloStats.isReady() || !setthiGold.isReady()) throw new Error('ข้อมูลผู้เล่นยังโหลดไม่ครบ ลองใหม่อีกครั้ง');
    const minAgeHours = Number.isFinite(Number(options.minAgeHours)) ? Number(options.minAgeHours) : 24;
    const brief = ({ playerId, playerName, lastSeen, ageHours }) => ({ playerId, playerName, lastSeen, ageHours });
    const targets = getAdminPlayersData().cleanupCandidates.filter(player => player.ageHours === null || player.ageHours >= minAgeHours);
    if (options.dryRun) return { deletedCount: 0, candidates: targets.map(brief), minAgeHours };

    const stillUnused = playerId => isStillUnusedGuest(playerId, minAgeHours);
    const { deletedCount, ids, removed } = await deletePlayers(targets.map(player => player.playerId).filter(stillUnused), 'บัญชี ghost/auto-generated ถูกล้างโดยแอดมิน', stillUnused);
    const deleted = new Set(ids);
    return { deletedCount, removed, candidates: targets.filter(player => deleted.has(player.playerId)).map(brief), minAgeHours };
}

// ==================== EXPRESS MIDDLEWARE & ROUTES ====================

app.set('trust proxy', 1);
app.use(startup.frontGate);

// โดเมนหลักเดียว (SEO): www.<โดเมน> → <โดเมน> แบบ 301 ทั้งหน้าและไฟล์ — ไม่งั้น Google เห็นหน้าซ้ำ 2 ชุด
// ข้าม /ping (healthcheck) และ socket.io (ต่อ websocket ค้างอยู่ไม่ต้องย้าย)
const CANONICAL_HOST = (() => { try { return new URL(PUBLIC_BASE_URL).host.toLowerCase(); } catch (e) { return ''; } })();
app.use(function(req, res, next) {
    const host = String(req.headers.host || '').toLowerCase();
    if (CANONICAL_HOST && host === 'www.' + CANONICAL_HOST && req.path !== '/ping' && !req.path.startsWith('/socket.io')) {
        return res.redirect(301, 'https://' + CANONICAL_HOST + req.originalUrl);
    }
    next();
});

const sessionStore = new session.MemoryStore();
// สิทธิ์จากการล็อกอิน dashboard ต้องหายทันทีเมื่อ logout/หมดอายุ ไม่จำค่าตอนเริ่มดู
function isAdminSessionActive(sessionId) {
    if (!sessionId) return Promise.resolve(false);
    return new Promise(resolve => sessionStore.get(sessionId, (error, data) => resolve(!error && !!data?.isAdmin)));
}
const sessionMiddleware = session({
    store: sessionStore,
    secret: SESSION_SECRET,
    resave: false,
    saveUninitialized: false,
    cookie: {
        // 30 วัน — เดิม 24 ชม. สั้นเกิน ผู้เล่นหายไปสองวันกลับมา session หมดอายุ
        // แล้วลิงก์เก่าที่มี playerId คนอื่นจะยึด identity ได้ทันที
        maxAge: 30 * 24 * 60 * 60 * 1000,
        httpOnly: true,
        sameSite: 'lax',
        secure: process.env.NODE_ENV === 'production'
    }
});
const identityCookieParser = cookieParser(SESSION_SECRET);
io.engine.use(identityCookieParser);
io.engine.use(sessionMiddleware);

// อายุ cache ของ static:
// - รูป/เสียง (เปลี่ยนนานๆ ครั้ง) 7 วัน — รูปบทเกม 70-100KB/รูป เดิม max-age=0
//   ทำให้โหลดใหม่ทุกหน้า กินเน็ตมือถือและหน่วงกระดานเกมชัดเจน
// - css/js 1 ชม. (เผื่อ deploy บ่อย) + etag ให้ revalidate เป็น 304 ถูกๆ
// - ฟอนต์ 1 ปี (ชื่อไฟล์มีเลขรุ่น เนื้อไฟล์จึงไม่เปลี่ยนใต้ชื่อเดิม) — ถ้าสั้นกว่านี้ตัวหนังสือจะกระพริบทุกครั้งที่ต้องถามใหม่
const STATIC_MEDIA_MAX_AGE = 7 * 24 * 60 * 60 * 1000;
const STATIC_CODE_MAX_AGE = 60 * 60 * 1000;
const STATIC_FONT_MAX_AGE = 365 * 24 * 60 * 60 * 1000;
const staticCacheOptions = {
    etag: true,
    setHeaders(res, filePath) {
        // ไฟล์สาธารณะ: กระดานใน iframe sandbox (origin null) ต้องโหลด mask/ฟอนต์/เสียงได้
        res.setHeader('Access-Control-Allow-Origin', '*');
        res.setHeader('X-Content-Type-Options', 'nosniff');
        if (/\.woff2$/i.test(filePath)) {
            res.setHeader('Cache-Control', `public, max-age=${STATIC_FONT_MAX_AGE / 1000}, immutable`);
            return;
        }
        const isMedia = /\.(jpe?g|png|webp|svg|gif|mp3)$/i.test(filePath);
        res.setHeader('Cache-Control', `public, max-age=${Math.floor((isMedia ? STATIC_MEDIA_MAX_AGE : STATIC_CODE_MAX_AGE) / 1000)}`);
    }
};

app.disable('x-powered-by');
app.locals.safeJson = safeJsonForScript; // ทุกหน้าใช้พิมพ์ค่าลงในสคริปต์

// หน้าเว็บโหลดของจากที่อื่นได้เฉพาะเจ้าที่ใช้จริงในรายการนี้ (เพิ่มเจ้าใหม่หรือเปลี่ยนเวอร์ชัน ต้องแก้ที่นี่ด้วย — browser-headers.js จะเตือน)
const CONTENT_POLICY = [
    "default-src 'self'",
    "script-src 'self' 'unsafe-inline' https://cdn.jsdelivr.net/npm/sweetalert2@11.26.33/ https://accounts.google.com/gsi/client",
    "style-src 'self' 'unsafe-inline' https://cdnjs.cloudflare.com/ajax/libs/font-awesome/ https://accounts.google.com/gsi/style",
    "font-src 'self' https://cdnjs.cloudflare.com/ajax/libs/font-awesome/",
    "img-src 'self' https: data: blob:", // รูปโปรไฟล์เป็นลิงก์จากเว็บไหนก็ได้
    "connect-src 'self' ws: wss: https://accounts.google.com/gsi/",
    "frame-src 'self' https://accounts.google.com/gsi/",
    "frame-ancestors 'self'",
    "form-action 'self'",
    "base-uri 'self'",
    "object-src 'none'"
].join('; ');
function pageHeaders(req, res, next) {
    res.set({
        'Content-Security-Policy': CONTENT_POLICY,
        'X-Frame-Options': 'SAMEORIGIN',
        'X-Content-Type-Options': 'nosniff',
        'Referrer-Policy': 'strict-origin-when-cross-origin'
    });
    if (req.secure) res.set('Strict-Transport-Security', 'max-age=15552000'); // 180 วัน
    next();
}

app.use(compression()) // หน้า board ~250KB → เหลือราว 1 ใน 5 เดิมไม่เคยบีบอัดเลย
   .use(expressLayouts)
   .use(identityCookieParser)
   .use(sessionMiddleware)
   .use('/static', express.static(__dirname + '/public', staticCacheOptions))
   .use('/assets', express.static(path.join(__dirname, 'public', 'assets'), staticCacheOptions))
   .use('/js', express.static(path.join(__dirname, 'public', 'js'), staticCacheOptions))
   .use(pageHeaders)
   .use(bodyParser.urlencoded({ extended: true }))
   .use(bodyParser.json())
   .set('view engine', 'ejs')
   .set('layout', 'layouts/layout');

// SEO: Serve robots.txt and sitemap.xml
app.get('/robots.txt', (req, res) => {
    res.type('text/plain');
    res.sendFile(__dirname + '/public/robots.txt');
});

// sitemap สร้างสดจากรายชื่อเกม (games/sitemap.js) — เพิ่มเกมใหม่แล้วขึ้นเอง
app.get('/sitemap.xml', (req, res) => {
    res.type('application/xml');
    res.set('Cache-Control', 'public, max-age=3600');
    res.send(buildSitemapXml(buildCanonicalUrl));
});

app.get(['/llms.txt', '/ai.txt'], (req, res) => {
    res.type('text/plain');
    res.sendFile(__dirname + '/public/llms.txt');
});

// หน้า landing ของแต่ละเกม /games/:gameId — หน้า public สำหรับค้นหา ไม่ต้องมีบัญชี ไม่ใช้ socket
// ต้องอยู่ก่อน middleware ผูก playerId (ไม่งั้นคนมาใหม่/บอทค้นหาจะได้หน้า bootstrap แทนเนื้อหา)
registerSeoGameRoutes(app, { buildCanonicalUrl, buildId: BUILD_ID });

// In INSIDER_DEV_FAST mode the HTTP server accepts requests before the
// player/stats managers finish loading — hold requests until they are ready,
// otherwise approved players are validated against empty state.
app.use(startup.pageGate);

app.use(function(req, res, next) {
    res.locals.seo = buildSeoMetadata(req);
    res.locals.seoPreviewMode = shouldUseSeoPreview(req);
    res.locals.publicBaseUrl = PUBLIC_BASE_URL;
    // แถบเตือนใน layout.ejs: มีเรื่องด่วน + คนดูเป็นแอดมินเว็บ + ไม่ได้อยู่ที่โต๊ะ · คนอื่นไม่ได้อะไรจากเซิร์ฟเวอร์เรื่องนี้เลย
    res.locals.healthNotice = () => (healthWatch.isSerious() && isSiteAdminPlayer(req.playerId) && !/^\/(admin$|(admin|room|game|solo)\/.)/.test(req.path) ? healthWatch.seriousTitle() : '');
    res.locals.googleClientId = googleAuth.GOOGLE_CLIENT_ID || null;
    // EJS: <%- renderPlayerAvatar(player, { size: 64 }) %> — HTML ชุดเดียวกับ window.renderPlayerAvatar
    res.locals.renderPlayerAvatar = PlayerAvatar.render;
    res.locals.renderAvatarContent = PlayerAvatar.renderContent;
    res.locals.buildId = BUILD_ID;
    next();
});

// Middleware: ใครเปิดหน้านี้ (คุกกี้ที่ server เซ็น) — ดูหัวข้อ PLAYER IDENTITY
app.use(async function(req, res, next) {
    // Skip สำหรับ static files, admin, API, health checks และ socket.io
    if (
        req.path === '/ping' ||
        req.path === '/restore' ||
        req.path.startsWith('/static') ||
        req.path.startsWith('/admin') ||
        req.path.startsWith('/socket.io') ||
        req.path.startsWith('/api/')
    ) {
        return next();
    }
    
    // หน้า /banned ไม่ต้องสร้าง player ใหม่ — เหตุผลที่แบนให้เจ้าตัวเห็นคนเดียว
    if (req.path === '/banned') {
        req.playerId = getTrustedPlayerId(req);
        return next();
    }

    if (req.path === '/how-to-play' || req.path === '/privacy' || req.path === '/terms') {
        return next();
    }

    if (shouldUseSeoPreview(req)) {
        req.playerId = SEO_PREVIEW_PLAYER_ID;
        return next();
    }
    
    // เชื่อเฉพาะคุกกี้ที่ server เซ็นให้ · playerId ใน URL ไม่มีผลกับตัวตน (ลิงก์ที่มี id คนอื่นติดมายึดบัญชีใครไม่ได้)
    const trustedPlayerId = getTrustedPlayerId(req);
    const queryPlayerId = playerManager.isValidPlayerId(req.query.playerId) && !playerManager.isBotPlayerId(req.query.playerId)
        ? req.query.playerId
        : null;
    let playerId = trustedPlayerId;

    // บัญชีที่ลบไปแล้วเปิดเว็บอีกครั้งเป็นคนใหม่ (คุกกี้เดิมใช้ไม่ได้) ยกเว้นถูกแบนไว้ก่อนลบ: การแบนอยู่ตามรหัส
    const deletedId = formerPlayerId(req);
    if (!trustedPlayerId && deletedPlayers.isDeleted(deletedId) && isPlayerBanEnforced(deletedId)) {
        return res.status(403).render('banned.ejs', { banInfo: playerManager.getBanInfo(deletedId) });
    }

    if (queryPlayerId && queryPlayerId !== trustedPlayerId) {
        // เทสเปิดหน้าเว็บเป็นใครก็ได้ด้วย ?playerId= (เว็บจริงไม่เคยตั้งค่านี้)
        if (ALLOW_LEGACY_SOCKET_IDENTITY) playerId = queryPlayerId;
        // เครื่องนี้มีบัญชีผูกอยู่แล้ว ลิงก์พาไปบัญชีอื่นไม่ได้ — แต่ถ้าเครื่องจำรหัสของบัญชีนั้นไว้ก็กลับไปได้
        else if (trustedPlayerId) return renderIdentityPage(res, { mode: 'mismatch', playerId: trustedPlayerId });
    }

    if (playerId) {
        const existingPlayer = playerManager.getPlayer(playerId);
        if (existingPlayer) {
            await playerManager.updateLastSeen(playerId);
            // จองบัญชีเก่า (ก่อนมีระบบรหัส) ให้เครื่องนี้ตั้งแต่ครั้งแรกที่เข้า
            await playerManager.ensureRecoveryCode(playerId);
        }
        req.playerId = playerId;
        issueIdentityCookie(res, playerId);
        res.locals.viewerPlayerId = playerId;
        res.locals.viewerRecoveryCode = playerManager.getRecoveryCode(playerId);
        res.locals.viewerGoogleEmail = playerManager.getGoogleLink(playerId)?.email || null;
        res.locals.viewerGoogleLinked = Boolean(playerManager.getGoogleLink(playerId));
        // รูป Google ของตัวเอง (ไว้โชว์ตัวอย่าง/ปุ่มเปิดใช้ในหน้าโปรไฟล์) — เห็นแค่เจ้าของ
        res.locals.viewerGooglePicture = playerManager.getGooglePicture(playerId);
        res.locals.viewerUseGooglePhoto = Boolean(playerManager.getPlayer(playerId)?.useGooglePhoto);
    } else {
        // เครื่องนี้ยังไม่เป็นใคร → หน้าคั่นถาม /api/identity/start แล้วโหลดหน้าเดิมใหม่
        return renderIdentityPage(res, { mode: 'start' });
    }

    next();
});

// Middleware: ตรวจสอบว่าผู้เล่นถูกแบนหรือไม่
app.use(function(req, res, next) {
    // ไม่ต้องเช็คหน้า banned และ static files
    if (req.path === '/banned' || req.path.startsWith('/static') || req.path.startsWith('/admin')) {
        return next();
    }
    
    // เช็คว่าถูกแบนไหม
    if (req.playerId && isPlayerBanEnforced(req.playerId)) {
        return res.redirect('/banned');
    }
    
    next();
});

app.use(function(req, res, next) {
    const skipPaths = ['/banned', '/static', '/admin', '/socket.io', '/settings', '/profile', '/support', '/how-to-play'];
    if (skipPaths.some(p => req.path.startsWith(p)) || !req.playerId || isPlayerApproved(req.playerId)) {
        return next();
    }
    // คนที่เพิ่งเปิดเว็บครั้งแรกยังไม่มีชื่อในระบบ — ต้องมีก่อน แอดมินถึงจะเห็นและกดอนุมัติได้
    ensurePersistedPlayer(req.playerId).then(() => res.status(403).send(`
            <!DOCTYPE html><html lang="th"><head><meta charset="UTF-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>รออนุมัติ</title>
            <link rel="stylesheet" href="/static/css/ui-kit.css">
            <style>body{font-family:sans-serif;background:#111;color:#eee;display:flex;align-items:center;justify-content:center;min-height:100vh;margin:0;padding:20px;box-sizing:border-box;}
            .box{max-width:420px;background:#1e1e1e;border:1px solid #333;border-radius:12px;padding:24px;text-align:center;}
            h1{font-size:1.5rem;}</style></head><body><div class="box">
            <h1>⏳ รอแอดมินอนุมัติ</h1>
            <p>อนุมัติแล้วเปิดหน้านี้ใหม่ก็เข้าเล่นได้เลย</p>
            <a class="ui-btn ui-btn--primary" href="/settings">ตั้งชื่อรอไว้ก่อน</a>
            </div></body></html>
        `)).catch(next);
});

// Middleware: ดึงผู้เล่นกลับห้องเกมถ้าเกมกำลังดำเนินอยู่
app.use(function(req, res, next) {
    // ไม่ต้องเช็คหน้าเหล่านี้
    const skipPaths = ['/banned', '/static', '/admin', '/socket.io', '/support', '/game/', '/room/'];
    if (skipPaths.some(p => req.path.startsWith(p)) || req.path.includes('/game/') || req.path.includes('/room/')) {
        return next();
    }
    
    // เช็คว่าผู้เล่นกำลังอยู่ในห้องที่เกมกำลังดำเนินอยู่หรือไม่
    if (req.playerId) {
        const allRooms = roomManager.getAllRooms();
        for (const roomInfo of allRooms) {
            const room = roomManager.getRoom(roomInfo.roomId);
            if (room) {
                const playerInRoom = room.players.find(p => p.playerId === req.playerId);
                if (playerInRoom) {
                    // ผู้เล่นอยู่ในห้องนี้
                    const gameStatus = room.gameState.status;
                    
                    // ถ้าเกมกำลังดำเนินอยู่ (ไม่ใช่ '' หรือ 'waiting') ให้ดึงกลับ
                    // เศรษฐีจบแล้ว (หน้าจบเกมกด 🏪 ร้าน) = ให้เข้าร้านได้ ไม่ดึงกลับ
                    if (req.path === '/setthi/shop' && room.gameState.phase === 'finished') break;
                    if (gameStatus && gameStatus !== '' && gameStatus !== 'waiting' && gameStatus !== 'ended') {
                        // ดึงกลับไปหน้าเกม
                        return res.redirect('/game/' + room.roomId);
                    }
                    break;
                }
            }
        }
    }
    
    next();
});

// หน้าแจ้งว่าถูกแบน
app.get('/banned', function(req, res) {
    const banInfo = playerManager.getBanInfo(req.playerId);
    
    // ถ้าไม่ได้ถูกแบน (หรือหมดอายุแล้ว) ให้กลับหน้าแรก
    if (!banInfo) {
        return res.redirect('/');
    }
    
    res.render('banned.ejs', { banInfo: banInfo });
});

// ฟอร์มจากเว็บอื่นส่ง JSON ไม่ได้ — ไม่งั้นแค่เปิดเว็บแปลกๆ บัญชีบนเครื่องนี้ก็โดนสลับหรือออกจากระบบได้
app.post(['/api/identity/*', '/api/auth/*'], function(req, res, next) {
    if (req.is('application/json')) return next();
    return res.status(415).json({ success: false, error: 'โหลดหน้าใหม่แล้วลองอีกครั้ง' });
});

/** ให้เครื่องนี้เป็นบัญชีนี้ แล้วคืนสิ่งที่หน้าเว็บต้องจำไว้ */
function signInDevice(res, playerId) {
    issueIdentityCookie(res, playerId);
    return { success: true, playerId, recoveryCode: playerManager.getRecoveryCode(playerId) };
}

// เครื่องที่ยังไม่มีคุกกี้ส่งสิ่งที่จำได้ (id + รหัสกู้บัญชี) มา แล้วเซิร์ฟเวอร์ตัดสินว่าเป็นบัญชีไหน
// ยังไม่บันทึกผู้เล่นใหม่ลงฐานข้อมูลตรงนี้ — คนที่เปิดเว็บแล้วปิดเลยจะได้ไม่กองเป็นบัญชีร้าง
app.post('/api/identity/start', async function(req, res) {
    res.set('Cache-Control', 'no-store');
    // หน้าเว็บอ่านใบนี้เพื่อรู้ว่าเบราว์เซอร์รับคุกกี้ไหม (ใบจริงอ่านจากหน้าเว็บไม่ได้)
    res.cookie('insider_ok', '1', identityCookieOptions({ maxAge: 60 * 1000 }));
    const trustedPlayerId = getTrustedPlayerId(req);
    if (trustedPlayerId) return res.json(signInDevice(res, trustedPlayerId));

    const { code, fresh } = req.body || {};
    const formerId = formerPlayerId(req);
    const savedId = req.body?.playerId || formerId; // เบราว์เซอร์อาจล้างที่หน้าเว็บจำไว้ แต่คุกกี้ยังอยู่
    if (!fresh) {
        const byCode = code && !tooManyWrongTries(req.ip) ? playerManager.findPlayerByRecoveryCode(code) : null;
        if (byCode) return res.json(signInDevice(res, byCode.playerId));
        if (code) noteWrongTry(req.ip);
        if (canReturnById(savedId)) {
            await playerManager.ensureRecoveryCode(savedId).catch(error => console.error('[identity] save code failed:', error.message));
            return res.json(signInDevice(res, savedId));
        }
        const saved = playerManager.isBotPlayerId(savedId) ? null : playerManager.getPlayer(savedId);
        if (saved) return res.json({ success: false, needsCheck: true, signedOut: savedId === formerId, account: { playerId: savedId, playerName: saved.playerName } });
    }
    if (!allowAddress('new-account', req.ip, 500, 60 * MINUTE_MS)) {
        return res.status(429).json({ success: false, error: 'มีคนเข้าเว็บใหม่จากเน็ตเส้นนี้เยอะมาก รอสักพักแล้วลองใหม่ หรือสลับไปใช้เน็ตอื่น' });
    }
    return res.json(signInDevice(res, uuidv4()));
});

// กู้บัญชีด้วยรหัส (หน้าคั่นตัวตน / หน้าโปรไฟล์)
// ถ้าเครื่องนี้มีบัญชีอื่นที่มีของอยู่ ตอบ needsConfirm ให้ถามก่อน แล้วส่งมาใหม่พร้อม confirmSwitch
app.post('/api/identity/restore', async function(req, res) {
    if (tooManyWrongTries(req.ip)) return res.status(429).json({ success: false, error: TOO_MANY_TRIES });
    const player = playerManager.findPlayerByRecoveryCode(req.body?.code);
    if (!player) {
        noteWrongTry(req.ip);
        return res.status(400).json({ success: false, error: 'รหัสกู้บัญชีไม่ถูกต้อง' });
    }
    const question = req.body.confirmSwitch === true ? null : await switchQuestion(req, player.playerId);
    if (question) return res.json({ success: false, needsConfirm: true, ...question });
    return res.json(signInDevice(res, player.playerId));
});

// รหัสหลุดหรืออยากให้เครื่องอื่นออก: รหัสเดิมกับทุกเครื่องที่ล็อกอินไว้ใช้ไม่ได้อีก เหลือเครื่องที่กด
app.post('/api/identity/new-code', async function(req, res) {
    const playerId = getTrustedPlayerId(req);
    if (!playerId || !playerManager.getPlayer(playerId)) {
        return res.status(403).json({ success: false, error: 'เปิดหน้าใหม่แล้วลองอีกครั้ง' });
    }
    try {
        await signOutEverywhere(playerId);
        return res.json(signInDevice(res, playerId));
    } catch (error) {
        console.error('[identity] new code failed:', error.message);
        return res.status(503).json({ success: false, error: 'บันทึกรหัสใหม่ไม่สำเร็จ รหัสเดิมยังใช้ได้ ลองใหม่อีกครั้ง' });
    }
});

// ล็อกอินด้วย Google (ไม่บังคับ)
// - Google นี้ผูกกับบัญชีไหนอยู่แล้ว → สลับเครื่องนี้ไปใช้บัญชีนั้น (เครื่องใหม่/ล้างเบราว์เซอร์)
//   ถ้าเครื่องนี้มีบัญชีอื่นที่มีของอยู่ ตอบ needsConfirm ให้ถามก่อน แล้วส่งมาใหม่พร้อม confirmSwitch
// - ยังไม่เคยผูก → ผูกกับบัญชีที่เล่นอยู่บนเครื่องนี้ (หรือสร้างบัญชีใหม่ถ้ายังไม่มี)
//   ยกเว้น existingOnly (หน้ากลับเข้าบัญชีเดิม): คนกดกำลังหาบัญชีเดิม ต้องไม่ได้บัญชีว่างใหม่แทน
app.post('/api/auth/google', async function(req, res) {
    try {
        const triesKey = `google:${req.ip}`;
        if (tooManyWrongTries(triesKey)) return res.status(429).json({ success: false, error: TOO_MANY_TRIES });
        const google = await googleAuth.verifyGoogleIdToken(req.body?.credential).catch(error => {
            noteWrongTry(triesKey);
            throw error;
        });

        const linkedPlayer = playerManager.findPlayerByGoogleSub(google.sub);
        let playerId;
        let action;
        if (linkedPlayer) {
            playerId = linkedPlayer.playerId;
            const question = req.body.confirmSwitch === true ? null : await switchQuestion(req, playerId);
            if (question) return res.json({ success: false, needsConfirm: true, ...question });
            action = 'login';
            // รูป Google อัปเดตทุกครั้งที่ล็อกอิน — ถ้าเปิดใช้รูปอยู่ ห้องที่เล่นอยู่เห็นรูปใหม่ทันที
            if (await playerManager.refreshGoogleProfile(playerId, { email: google.email, picture: google.picture })) {
                broadcastAvatarImageChange(playerId);
            }
        } else if (req.body.existingOnly === true) {
            return res.status(404).json({ success: false, error: 'Google นี้ยังไม่เคยผูกกับบัญชีไหน ใส่รหัสกู้บัญชี หรือให้แอดมินช่วย' });
        } else {
            const currentId = getTrustedPlayerId(req);
            if (currentId && playerManager.getGoogleLink(currentId)) {
                return res.status(409).json({
                    success: false,
                    error: 'บัญชีเกมนี้ผูกกับ Google อีกอันอยู่แล้ว ใช้ Gmail อันเดิม หรือยกเลิกการผูกในหน้าโปรไฟล์ก่อน'
                });
            }
            playerId = currentId || uuidv4();
            await ensurePersistedPlayer(playerId);
            await playerManager.ensureRecoveryCode(playerId);
            await playerManager.linkGoogleAccount(playerId, google.sub, google.email, google.picture);
            action = 'linked';
        }

        return res.json({
            ...signInDevice(res, playerId),
            action,
            email: google.email,
            hasPicture: Boolean(playerManager.getGooglePicture(playerId)),
            useGooglePhoto: Boolean(playerManager.getPlayer(playerId)?.useGooglePhoto)
        });
    } catch (error) {
        console.error('[auth] google sign-in failed:', error.message);
        return res.status(400).json({ success: false, error: error.message || 'ล็อกอินไม่สำเร็จ' });
    }
});

app.post('/api/auth/google/unlink', async function(req, res) {
    const playerId = getTrustedPlayerId(req);
    if (!playerId) return res.status(403).json({ success: false, error: 'เปิดหน้าใหม่แล้วลองอีกครั้ง' });
    const hadImage = Boolean(playerManager.getPlayer(playerId)?.avatarImage);
    await playerManager.unlinkGoogleAccount(playerId);
    if (hadImage) broadcastAvatarImageChange(playerId);
    return res.json({ success: true });
});

// ออกจากระบบเครื่องนี้ — ลบแค่ตัวตนผู้เล่นบนเครื่อง ไม่ลบบัญชี (กลับเข้าได้ด้วย Google หรือรหัสกู้บัญชี)
// ไม่แตะ req.session.isAdmin: แอดมินที่ล็อกอินหน้า /admin ไว้ยังอยู่
app.post('/api/auth/logout', function(req, res) {
    res.clearCookie(IDENTITY_COOKIE, identityCookieOptions({ signed: true, httpOnly: true }));
    res.set('Cache-Control', 'no-store');
    return res.json({ success: true });
});

// ข้อมูลบัญชีของเครื่องนี้ — client เก็บรหัสไว้ใน localStorage เผื่อ cookie หาย
app.get('/api/identity/me', function(req, res) {
    res.set('Cache-Control', 'no-store');
    const playerId = getTrustedPlayerId(req);
    if (!playerId || !playerManager.getPlayer(playerId)) {
        return res.json({ success: false });
    }
    return res.json({ success: true, playerId, recoveryCode: playerManager.getRecoveryCode(playerId) });
});

// ลิงก์กู้บัญชีจากหน้า admin (เช่น ย้าย site admin ไปเครื่องใหม่)
// เครื่องที่มีบัญชีอื่นซึ่งมีของอยู่จะเห็นหน้าถามก่อน — กดลิงก์ที่ใครส่งมาทีเดียวแล้วบัญชีเดิมหายไม่ได้
app.get('/restore', async function(req, res) {
    if (tooManyWrongTries(req.ip)) return renderIdentityPage(res, { mode: 'badlink', error: TOO_MANY_TRIES }, 429);
    const player = playerManager.findPlayerByRecoveryCode(req.query.code);
    if (!player) {
        noteWrongTry(req.ip);
        return renderIdentityPage(res, { mode: 'badlink', error: 'ลิงก์นี้ใช้ไม่ได้แล้ว ขอลิงก์ใหม่จากแอดมิน' }, 400);
    }
    const question = await switchQuestion(req, player.playerId);
    if (question) return renderIdentityPage(res, { mode: 'switch', code: playerManager.getRecoveryCode(player.playerId), ...question });
    return renderIdentityPage(res, { mode: 'done', ...signInDevice(res, player.playerId) });
});

// Keep-alive endpoint for UptimeRobot (Glitch)
app.get('/ping', function(req, res) {
    res.status(200).json({ 
        status: 'alive', 
        timestamp: new Date().toISOString(),
        uptime: process.uptime()
    });
});

// Lobby page
app.get('/', function(req, res) {
    const player = getRenderablePlayer(req.playerId);
    const stats = statsManager.getStats(req.playerId);
    // season ที่เพิ่งปิดไป + แชมป์ 3 อันดับแรก ใช้ประกาศรีแรงค์ในหน้าแรก
    const lastSeasonSummary = seasonManager.listArchivedSeasons()[0] || null;
    const lastSeasonFull = lastSeasonSummary ? seasonManager.getArchivedSeason(lastSeasonSummary.number) : null;

    res.render('lobby.ejs', {
        player: player,
        stats: stats,
        seoGames: listSeoGames(),
        seoCategories: SEO_GAME_CATEGORIES,
        currentSeason: seasonManager.getCurrentSeason(),
        lastSeason: lastSeasonFull
            ? { ...lastSeasonSummary, topThree: rankedSeasonEntries(lastSeasonFull).slice(0, 3) }
            : null
    });
});

// API: Leave room (สำหรับ sendBeacon เมื่อปิดหน้า)
app.post('/api/leave-room', express.text({ type: '*/*' }), function(req, res) {
    try {
        const data = JSON.parse(req.body);
        const { roomId } = data;
        const playerId = getTrustedPlayerId(req);
        if (!playerId || (data.playerId && data.playerId !== playerId)) {
            return res.status(403).send('เปิดหน้าห้องใหม่แล้วลองอีกครั้ง');
        }
        
        if (roomId && playerId) {
            const snapshot = roomManager.getRoom(roomId)?.players?.some(p => p.playerId === playerId) ? snapshotRoomForLog(roomId) : null;
            const updatedRoom = roomManager.leaveRoom(roomId, playerId);
            logPlayerRemoval(snapshot, updatedRoom, playerId, 'beacon');
            closeRoomTabs(roomId, playerId);
            if (updatedRoom) {
                handleMidGamePlayerRemoval(updatedRoom, playerId);
                io.to(roomId).emit('roomUpdate', buildRoomUpdatePayload(updatedRoom));
                broadcastRoomList();
                const player = playerManager.getPlayer(playerId);
                if (player) {
                    sendChatMessageToRoom(io, roomId, 'System', `${player.playerName} ออกจากห้อง`, '#e74c3c');
                }
                console.log(`[API] Player ${playerId} left room ${roomId} via sendBeacon`);
            } else {
                // null = ห้องปิด หรือคนนี้ไม่ได้อยู่ในห้อง — clearAllRoomTimers เช็คเองว่าห้องหายจริง
                clearAllRoomTimers(roomId);
                broadcastRoomList();
                console.log(`[API] Player ${playerId} left room ${roomId} via sendBeacon`);
            }
        }
        res.status(200).send('OK');
    } catch (e) {
        res.status(200).send('OK'); // ส่ง OK เสมอเพื่อไม่ให้ browser retry
    }
});

// API: Create room over HTTP so create→lobby does not depend on socket session race
app.post('/api/rooms', async function(req, res) {
    try {
        const body = req.body || {};
        const trustedPlayerId = getTrustedPlayerId(req);
        const requestedPlayerId = playerManager.isValidPlayerId(body.playerId) ? body.playerId : null;
        // ไม่เชื่อ playerId จาก body ถ้าไม่มี cookie (ยกเว้นโหมด smoke test)
        const playerId = trustedPlayerId || (ALLOW_LEGACY_SOCKET_IDENTITY ? requestedPlayerId : null);

        if (!playerId) {
            return res.status(401).json({ success: false, error: 'Not authenticated' });
        }
        if (trustedPlayerId && requestedPlayerId && trustedPlayerId !== requestedPlayerId) {
            return res.status(403).json({ success: false, error: 'เปิดหน้าห้องใหม่แล้วลองอีกครั้ง' });
        }

        await ensurePersistedPlayer(playerId);

        const refusal = whyNoNewRoom(playerId, req.ip);
        if (refusal) {
            return res.status(403).json({ success: false, error: refusal });
        }

        const room = roomManager.createRoom(body, playerId);
        broadcastRoomList();

        return res.json({ success: true, roomId: room.roomId });
    } catch (error) {
        console.error('[API] create room failed:', error);
        return res.status(400).json({ success: false, error: error.message || 'สร้างห้องไม่สำเร็จ' });
    }
});

// Settings page
app.get('/settings', function(req, res) {
    const player = getRenderablePlayer(req.playerId);
    res.render('settings.ejs', { player: player });
});

// Room List page
app.get('/rooms', function(req, res) {
    const player = getRenderablePlayer(req.playerId);
    const rooms = roomManager.getAllRooms();
    res.render('roomList.ejs', {
        player: player,
        rooms: rooms,
        gameModes: getAvailableGameModes(),
        gameModeDefaults: gameSettingsManager.getModeDefaultsForClient(),
        defaultRoomNames: roomManager.DEFAULT_ROOM_NAMES,
        werewolfRoleOptions: getGameEngine('werewolf').getConfigurableRoles(),
        pokerRankGuide: rankGuideForClient()
    });
});

// หน้านโยบาย — Google OAuth และ app store บังคับให้มี ต้องเปิดได้โดยไม่ต้องมีบัญชี
app.get('/privacy', function(req, res) {
    res.render('legal.ejs', { doc: 'privacy' });
});

app.get('/terms', function(req, res) {
    res.render('legal.ejs', { doc: 'terms' });
});

// ==================== SOLO GAMES (เล่นคนเดียว) ====================
// แต่ละเกมอยู่ใน games/solo/<id>.js + views/solo/<id>.ejs (ดูรายละเอียดใน games/solo/index.js)
function soloSummaries(playerId) {
    return soloGames.listSoloGames().map(meta => {
        const game = soloGames.getSoloGame(meta.id);
        const data = playerId ? soloStats.getData(playerId, meta.id) : null;
        let summary = null;
        try {
            summary = data && typeof game.summary === 'function' ? game.summary(data) : null;
        } catch (error) {
            summary = null;
        }
        return { ...meta, summary };
    });
}

// entryOf/order: ตารางอันดับเสริมของเกม (เช่น รายวัน) ถ้าไม่ใช่ตารางหลัก
function soloLeaderboard(gameId, limit = 20, entryOf = null, order = null) {
    const game = soloGames.getSoloGame(gameId);
    const toEntry = entryOf || (game && game.leaderboardEntry);
    if (!game || typeof toEntry !== 'function') return [];
    const asc = (order || game.leaderboardOrder) === 'asc';
    const entries = soloStats.listGame(gameId)
        .map(row => {
            let entry = null;
            try { entry = toEntry(row.data); } catch (error) { entry = null; }
            if (!entry || !Number.isFinite(Number(entry.score))) return null;
            const player = playerManager.getPlayer(row.playerId);
            if (!player) return null;
            return {
                playerId: row.playerId,
                playerName: player.playerName,
                color: player.color,
                avatar: player.avatar || '👤',
                avatarFrame: player.avatarFrame || 'none',
                ...avatarImageField(player),
                score: Number(entry.score),
                label: entry.label || String(entry.score)
            };
        })
        .filter(Boolean)
        .sort((a, b) => (asc ? a.score - b.score : b.score - a.score) || (a.playerId < b.playerId ? -1 : 1));
    return withRanks(entries, (a, b) => a.score - b.score).slice(0, limit);
}

app.get('/solo', function(req, res) {
    const player = getRenderablePlayer(req.playerId);
    res.render('solo.ejs', { player, soloGames: soloSummaries(req.playerId) });
});

/** ข้อมูลเกมเดี่ยวที่ส่งให้เบราว์เซอร์ได้ (เกมที่เก็บของภายในไว้ตัดออกเองด้วย clientData) */
function soloClientData(game, data) {
    // publicData: เกมที่เซฟมีของที่ผู้เล่นไม่ควรเห็น (เช่น seed) ตัดออกก่อนส่งเข้าหน้า
    if (typeof game.publicData === 'function') return game.publicData(data);
    return data && typeof game.clientData === 'function' ? game.clientData(data) : data;
}

app.get('/solo/:gameId', function(req, res, next) {
    const game = soloGames.getSoloGame(req.params.gameId);
    if (!game) return next();
    const player = getRenderablePlayer(req.playerId);
    res.render(`solo/${game.meta.id}.ejs`, {
        player,
        soloGame: game.meta,
        soloData: req.playerId ? soloClientData(game, soloStats.getData(req.playerId, game.meta.id)) : null,
        soloPage: game.pageData ? game.pageData() : null, // ข้อมูลของหน้าเกมนั้นเอง (ศึกปากซอย: รุ่นของเครื่องเกม)
        isSiteAdmin: isSiteAdminPlayer(req.playerId)
    });
});

// เกมเดี่ยวไม่มีห้อง — log ใช้ gameMode "solo_<id>" ให้กรองตามเกมในแท็บ Logs ได้
function logSoloGame(playerId, gameMeta, message, type = 'info', meta = {}) {
    if (!gameMeta) return;
    const name = resolveDisplayPlayerName(playerId, playerId);
    addServerLog(io, 'game', null, `${gameMeta.emoji || '🎮'} ${gameMeta.title} — ${name} ${message}`, type, {
        roomName: 'เกมเดี่ยว',
        gameMode: `solo_${gameMeta.id}`,
        gameModeLabel: `${gameMeta.emoji || '🎮'} ${gameMeta.title}`,
        meta: { playerId, ...meta }
    });
}

function pickPrimitiveFields(source, skip = []) {
    const out = {};
    Object.entries(source || {}).forEach(([key, value]) => {
        if (skip.includes(key)) return;
        if (['string', 'number', 'boolean'].includes(typeof value)) out[key] = typeof value === 'string' ? value.slice(0, 60) : value;
    });
    return out;
}

const soloApi = express.Router({ mergeParams: true });
soloApi.use(function(req, res, next) {
    const game = soloGames.getSoloGame(req.params.gameId);
    if (!game) return res.status(404).json({ success: false, error: 'ไม่พบเกมนี้' });
    req.soloGame = game;
    next();
});
soloApi.post('/result', async function(req, res) {
    const playerId = getTrustedPlayerId(req);
    if (!playerId) return res.status(403).json({ success: false, error: 'เปิดหน้าใหม่แล้วลองอีกครั้ง' });
    if (!rateLimit.allow(`result:${playerId}`, 30, MINUTE_MS)) {
        return res.status(429).json({ success: false, error: 'ส่งผลถี่เกินไป รอสักครู่', retry: true });
    }
    try {
        await ensurePersistedPlayer(playerId);
    } catch (error) {
        // ฐานข้อมูลสะดุด ไม่ใช่ผลผิด: ให้ client เก็บรอบไว้ส่งใหม่ และไม่โชว์ข้อความของฐานข้อมูล
        console.error('[solo] player store unavailable:', error.message);
        return res.status(503).json({ success: false, error: 'ระบบไม่ว่างชั่วคราว ลองใหม่อีกครั้ง', retry: true });
    }
    try {
        const game = req.soloGame;
        const now = new Date();
        // งานตรวจที่กินเวลา (เช่น เล่นซ้ำทั้งรอบ) ทำแบบ async ก่อน แล้วค่อยอ่าน-แก้-เขียนสถิติโดยไม่มี await คั่น
        const verified = typeof game.verifyResult === 'function'
            ? await game.verifyResult(soloStats.getData(playerId, game.meta.id) || null, req.body || {}, { playerId, now })
            : null;
        const prev = soloStats.getData(playerId, game.meta.id) || null;
        const next = game.recordResult(prev, req.body || {}, { playerId, now, verified });
        soloStats.setData(playerId, game.meta.id, next);
        const repeated = typeof game.isRepeat === 'function' && game.isRepeat(prev, req.body);
        if (!repeated) logSoloGame(playerId, game.meta, 'จบเกม', 'success', {
            event: 'game_end',
            ...(typeof game.logFields === 'function' ? game.logFields(next) : pickPrimitiveFields(req.body, ['log', 'seed', 'runId']))
        });
        return res.json({
            success: true,
            data: soloClientData(game, next),
            summary: typeof game.summary === 'function' ? game.summary(next) : null
        });
    } catch (error) {
        // retry: ยังไม่ได้ตรวจผล (ระบบไม่ว่าง) ส่งรอบเดิมใหม่ได้ · ไม่มี = ผลนี้ถูกปฏิเสธ
        // ข้อความที่เกมเขียนเองเป็นภาษาไทยเสมอ อย่างอื่นคือ error ภายใน
        return res.status(error.retry ? error.status || 503 : 400).json({ success: false, error: /[ก-๙]/.test(error.message || '') ? error.message : 'บันทึกผลไม่สำเร็จ', ...(error.retry ? { retry: true } : {}) });
    }
});
soloApi.get('/stats', function(req, res) {
    res.set('Cache-Control', 'no-store');
    const playerId = getTrustedPlayerId(req);
    res.json({ success: true, data: playerId ? soloClientData(req.soloGame, soloStats.getData(playerId, req.soloGame.meta.id)) : null });
});
soloApi.get('/leaderboard', function(req, res) {
    res.set('Cache-Control', 'no-store');
    res.json({ success: true, entries: soloLeaderboard(req.soloGame.meta.id) });
});
// API เฉพาะของแต่ละเกม (เช่น ตรวจคำทายรายวันฝั่ง server)
soloGames.listSoloGames().forEach(meta => {
    const game = soloGames.getSoloGame(meta.id);
    if (typeof game.registerRoutes !== 'function') return;
    const router = express.Router();
    game.registerRoutes(router, {
        getPlayerId: getTrustedPlayerId,
        soloStats,
        rateLimit: rateLimit.allow,
        ensurePersistedPlayer,
        isSiteAdmin: isSiteAdminPlayer,
        leaderboard: (entryOf, { order = 'desc', limit = 20 } = {}) => soloLeaderboard(game.meta.id, limit, entryOf, order),
        // การใช้สิทธิ์แอดมินในเกมเดี่ยว → หมวด admin (ขึ้นแท็บแอดมินเหมือนเศรษฐี/สลาฟ)
        // debug: การกด /m ไม่ใช่การเล่น ยอดหน้าแอดมินไม่นับ
        adminLog: (playerId, message, extra) => addServerLog(io, 'admin', null, `${resolveDisplayPlayerName(playerId, playerId)} ${game.meta.title}: ${message}`, 'warning', { gameMode: `solo_${meta.id}`, meta: { playerId, debug: true, ...(extra || {}) } }),
        // จด log หลังบ้าน (เริ่ม/จบ/ผลแต่ละตา) ของเกมนี้
        log: (playerId, message, type, meta) => logSoloGame(playerId, game.meta, message, type, meta || {})
    });
    app.use(`/api/solo/${meta.id}`, router);
});
app.use('/api/solo/:gameId', soloApi);

// ===== เศรษฐี 🏪 ร้านสกิล + 🪙 เหรียญทอง =====
// ทุกยอดคิดที่ setthiGoldManager ฝั่งเซิร์ฟเวอร์ · client ส่งได้แค่ "สกิลไหน + เลเวลที่เห็น" / รายชื่อช่องติดตั้ง
// identity มาจาก signed cookie/session เท่านั้น (ไม่รับ playerId จาก body/query)
const setthiSkillDefs = require('./games/setthiSkills');

function setthiShopBackHref(req) {
    const roomId = String(req.query.room || '');
    return /^[A-Za-z0-9_-]{1,64}$/.test(roomId) && roomManager.getRoom(roomId) ? `/room/${roomId}` : '/rooms';
}

app.get('/setthi/shop', function(req, res) {
    const player = getRenderablePlayer(req.playerId);
    const playerId = playerManager.isValidPlayerId(req.playerId) ? req.playerId : null;
    res.set('Cache-Control', 'no-store');
    res.render('setthiShop.ejs', {
        player,
        shop: {
            profile: setthiGold.publicProfile(playerId),
            skills: setthiSkillDefs.publicSkills(),
            reward: setthiSkillDefs.REWARD,
            loadoutSize: setthiSkillDefs.LOADOUT_SIZE,
            maxLevel: setthiSkillDefs.MAX_LEVEL,
            isSiteAdmin: isSiteAdminPlayer(playerId),
            backHref: setthiShopBackHref(req)
        }
    });
});

/** คำขอแก้ยอดต้องเป็น JSON (ฟอร์มข้ามเว็บส่ง JSON ไม่ได้ถ้าไม่ผ่าน CORS) + มี identity ที่เซิร์ฟเวอร์ออกให้ */
function setthiShopActor(req, res, kind) {
    if (!req.is('application/json')) {
        res.status(415).json({ success: false, error: 'ส่งข้อมูลผิดรูปแบบ' });
        return null;
    }
    const playerId = getTrustedPlayerId(req);
    if (!playerId || playerManager.isBotPlayerId(playerId)) {
        res.status(403).json({ success: false, error: 'เปิดหน้าใหม่แล้วลองอีกครั้ง' });
        return null;
    }
    if (!rateLimit.allow(`setthiShop:${kind}:${playerId}`, 40, MINUTE_MS)) {
        res.status(429).json({ success: false, error: 'กดถี่เกินไป รอสักครู่' });
        return null;
    }
    return playerId;
}

function setthiShopReply(res, result) {
    res.set('Cache-Control', 'no-store');
    if (result && result.ok) return res.json({ success: true, ...result, ok: undefined });
    const status = result && ['gold', 'stale', 'max', 'locked', 'dup', 'loadout'].includes(result.code) ? 409 : result && result.code === 'loading' ? 503 : 400;
    return res.status(status).json({ success: false, code: result && result.code, error: (result && result.error) || 'ทำรายการไม่สำเร็จ', profile: result && result.profile });
}

app.get('/api/setthi/gold', function(req, res) {
    res.set('Cache-Control', 'no-store');
    const playerId = getTrustedPlayerId(req);
    res.json({ success: true, profile: setthiGold.publicProfile(playerId), skills: setthiSkillDefs.publicSkills() });
});

app.post('/api/setthi/shop/upgrade', async function(req, res) {
    const playerId = setthiShopActor(req, res, 'upgrade');
    if (!playerId) return;
    try { await ensurePersistedPlayer(playerId); } catch (error) { return res.status(400).json({ success: false, error: 'ไม่พบผู้เล่น' }); }
    const skill = typeof req.body?.skill === 'string' ? req.body.skill.slice(0, 32) : null;
    const result = setthiGold.upgrade(playerId, skill, req.body?.expectLv);
    if (result.ok) addServerLog(io, 'game', null, `🏪 ${resolveDisplayPlayerName(playerId, playerId)} อัปสกิลเศรษฐี ${skill} → Lv${result.level} (−${result.cost} 🪙)`, 'info', { gameMode: 'setthi', meta: { event: 'setthi_shop_upgrade', playerId, skill, level: result.level, cost: result.cost } });
    return setthiShopReply(res, result);
});

app.post('/api/setthi/shop/loadout', async function(req, res) {
    const playerId = setthiShopActor(req, res, 'loadout');
    if (!playerId) return;
    try { await ensurePersistedPlayer(playerId); } catch (error) { return res.status(400).json({ success: false, error: 'ไม่พบผู้เล่น' }); }
    return setthiShopReply(res, setthiGold.setLoadout(playerId, req.body?.loadout));
});

// เทส: เสกเหรียญ / ล้างสกิล — แอดมินเว็บเท่านั้น (ข้อมูลถาวร ไม่ใช่เงินในเกม) · ลงบันทึกแอดมินทุกครั้ง
function setthiGoldDebug(playerId, action, amount) {
    if (!isSiteAdminPlayer(playerId)) return { ok: false, code: 'forbidden', error: 'เฉพาะแอดมินเว็บ' };
    const result = action === 'reset' ? setthiGold.resetSkills(playerId, playerId) : action === 'grant' ? setthiGold.debugGrant(playerId, Number(amount), playerId) : { ok: false, code: 'action', error: 'ไม่รู้จักคำสั่ง' };
    if (result.ok) {
        const note = action === 'reset' ? `ล้างสกิลเศรษฐี (คืน ${result.refund} 🪙)` : `เสกเหรียญทอง +${result.granted} 🪙`;
        addServerLog(io, 'admin', null, `${resolveDisplayPlayerName(playerId, playerId)} ${note}`, 'warning', { gameMode: 'setthi', meta: { event: 'setthi_gold_debug', action, playerId } });
    }
    return result;
}

app.post('/api/setthi/shop/debug', function(req, res) {
    const playerId = setthiShopActor(req, res, 'debug');
    if (!playerId) return;
    const result = setthiGoldDebug(playerId, String(req.body?.action || ''), req.body?.amount);
    if (!result.ok && result.code === 'forbidden') return res.status(403).json({ success: false, error: result.error });
    return setthiShopReply(res, result);
});
// ===== END เศรษฐี ร้าน =====

app.get('/how-to-play', function(req, res) {
    const werewolfDefs = getGameEngine('werewolf').ROLE_DEFINITIONS || {};
    const teamOrder = { werewolf: 0, village: 1, solo: 2 };
    const werewolfRoleGallery = Object.values(werewolfDefs)
        .filter(role => role && role.id && role.image)
        .map(role => ({ id: role.id, thaiName: role.thaiName, team: role.team, image: role.image }))
        .sort((a, b) => (teamOrder[a.team] ?? 9) - (teamOrder[b.team] ?? 9));
    // จำนวนผู้เล่นของแต่ละเกม อ่านจาก engine ตรง ๆ หน้าวิธีเล่นจะได้ไม่ค้างตัวเลขเก่า
    const gameLimits = {};
    ['insider', 'werewolf', 'spyfall', 'undercover', 'avalon', 'blackmarket', 'coup', 'liar', 'poker5', 'poker4',
        'pokdeng', 'colorcards', 'codenames', 'wavelength', 'drawguess', 'setthi', 'slave', 'party', 'mystery', 'hilo', 'fishprawncrab', 'dummy', 'liardice'].forEach(id => {
        const engine = getGameEngine(id);
        if (engine && engine.minPlayers) gameLimits[id] = { min: engine.minPlayers, max: engine.maxPlayers };
    });
    res.render('howToPlay.ejs', {
        pokerRankGuide: rankGuideForClient(),
        werewolfRoleGallery,
        gameLimits,
        setthiGuide: howToSetthiGuide(),
        soloOpen: soloGames.listSoloGames().map(game => game.id) // เกมเดี่ยวที่ยังไม่เปิดไม่มีในคู่มือ
    });
});

// การ์ดโอกาส + ไอคอนของเศรษฐีสำหรับหน้าวิธีเล่น: ใช้ข้อมูลการ์ดจริง (setthiBoard.CARDS)
// และวาดไอคอนด้วย setthi-art.js ตัวเดียวกับกระดาน (รันในกล่อง vm ครั้งเดียวแล้วจำไว้)
let howToSetthiGuideCache = null;
function howToSetthiGuide() {
    if (howToSetthiGuideCache) return howToSetthiGuideCache;
    let icons = {};
    try {
        const src = fs.readFileSync(path.join(__dirname, 'public', 'assets', 'games', 'setthi', 'setthi-art.js'), 'utf8');
        const sandbox = { window: {} };
        require('vm').runInNewContext(src, sandbox, { timeout: 500 });
        icons = (sandbox.window.SetthiArt && sandbox.window.SetthiArt.ICONS) || {};
    } catch (err) {
        icons = {};
    }
    const board = require('./games/setthiBoard');
    howToSetthiGuideCache = {
        icons,
        cards: board.CARDS.map(card => ({ id: card.id, title: card.title, type: card.effect.type, icon: card.icon })),
        skills: setthiSkillDefs.SKILLS.map(s => ({ id: s.id, icon: s.icon, name: s.name, detail: s.detail, unit: s.unit, values: s.values })),
        upgradeCost: setthiSkillDefs.UPGRADE_COST,
        loadout: setthiSkillDefs.LOADOUT_SIZE
    };
    return howToSetthiGuideCache;
}

// Game/Board page จริง
app.get('/game/:roomId', async function(req, res) {
    const roomId = req.params.roomId;
    const playerId = req.playerId;
    const room = roomManager.getRoom(roomId);
    
    // ถ้าห้องไม่มี → กลับไป rooms
    if (!room) {
        return res.redirect('/rooms?msg=room_not_found');
    }

    const player = await ensurePersistedPlayer(playerId);
    if (!player) {
        return res.redirect('/');
    }

    const playerInRoom = room.players.find(p => p.playerId === playerId);
    // แอดมินเว็บที่ไม่ได้นั่งในห้อง: เกมเดินอยู่/ห้องเต็ม → ดูแบบ Ghost, ไม่งั้นไป lobby ให้เข้าร่วมเล่นได้เหมือนคนอื่น
    if (!playerInRoom && shouldSiteAdminObserve(room, playerId)) return res.redirect('/admin/observe/' + encodeURIComponent(roomId));
    
    // ถ้าไม่อยู่ในห้อง → กลับไป room lobby (ให้ join ใหม่)
    // ยกเว้นคนที่กดออกเอง (เช่นกดย้อนกลับหลังออก) — ส่งไปหน้ารวมห้อง ไม่ดึงกลับเข้าห้อง
    if (!playerInRoom) {
        if (msSinceExplicitLeave(room.roomId, playerId) !== null) {
            return res.redirect('/rooms?msg=left_room');
        }
        return res.redirect('/room/' + roomId + '?playerId=' + playerId);
    }

    const gameStatePlayer = room.gameState.players.find(p => p.playerId === playerId);
    if (!gameStatePlayer) {
        return res.redirect('/room/' + roomId + '?playerId=' + playerId);
    }

    return renderGameBoard(res, room, playerId, playerInRoom, gameStatePlayer);
});

// render กระดานจริงของทุกเกม — ใช้ร่วมกันทั้งผู้เล่นและ Ghost (spectator = อ่านอย่างเดียว ไม่มีสิทธิ์หัวห้อง/แอดมิน)
function renderGameBoard(res, room, playerId, playerInRoom, gameStatePlayer, { spectator = false } = {}) {
    if (room.settings.gameMode === 'werewolf') {
        return res.render('werewolfBoard.ejs', {
            player: gameStatePlayer,
            playerInfo: playerInRoom,
            room: {
                roomId: room.roomId,
                name: room.name,
                playerCount: room.players.filter(p => p.socketId).length,
                maxPlayers: room.settings.maxPlayers,
                locked: room.settings.locked,
                admin: !spectator && room.admin === playerId,
                isSiteAdmin: !spectator && isSiteAdminPlayer(playerId),
                settings: room.settings
            },
            werewolfState: buildWerewolfStatePayload(room, playerId),
            chatHistory: buildWerewolfChatHistory(room, playerId)
        });
    }

    if (room.settings.gameMode === 'blackmarket') {
        return res.render('blackMarketBoard.ejs', {
            player: gameStatePlayer,
            playerInfo: playerInRoom,
            room: {
                roomId: room.roomId,
                name: room.name,
                playerCount: room.players.filter(p => p.socketId).length,
                maxPlayers: room.settings.maxPlayers,
                locked: room.settings.locked,
                admin: !spectator && room.admin === playerId,
                isSiteAdmin: !spectator && isSiteAdminPlayer(playerId),
                settings: room.settings
            },
            blackMarketState: buildBlackMarketStatePayload(room, playerId),
            chatHistory: Array.isArray(room.chatHistory) ? room.chatHistory : []
        });
    }

    if (room.settings.gameMode === 'coup') {
        return res.render('coupBoard.ejs', {
            player: gameStatePlayer,
            playerInfo: playerInRoom,
            room: {
                roomId: room.roomId,
                name: room.name,
                playerCount: room.players.filter(p => p.socketId).length,
                maxPlayers: room.settings.maxPlayers,
                locked: room.settings.locked,
                admin: !spectator && room.admin === playerId,
                isSiteAdmin: !spectator && isSiteAdminPlayer(playerId),
                settings: room.settings
            },
            coupState: buildCoupStatePayload(room, playerId),
            chatHistory: Array.isArray(room.chatHistory) ? room.chatHistory : []
        });
    }

    if (room.settings.gameMode === 'avalon') {
        return res.render('avalonBoard.ejs', {
            player: gameStatePlayer,
            playerInfo: playerInRoom,
            room: {
                roomId: room.roomId,
                name: room.name,
                playerCount: room.players.filter(p => p.socketId).length,
                maxPlayers: room.settings.maxPlayers,
                locked: room.settings.locked,
                admin: !spectator && room.admin === playerId,
                isSiteAdmin: !spectator && isSiteAdminPlayer(playerId),
                settings: room.settings
            },
            avalonState: buildAvalonStatePayload(room, playerId),
            chatHistory: Array.isArray(room.chatHistory) ? room.chatHistory : []
        });
    }

    if (room.settings.gameMode === 'liar') {
        return res.render('liarBoard.ejs', {
            player: gameStatePlayer,
            playerInfo: playerInRoom,
            room: {
                roomId: room.roomId,
                name: room.name,
                playerCount: room.players.filter(p => p.socketId).length,
                maxPlayers: room.settings.maxPlayers,
                locked: room.settings.locked,
                admin: !spectator && room.admin === playerId,
                isSiteAdmin: !spectator && isSiteAdminPlayer(playerId),
                settings: room.settings
            },
            liarState: buildLiarStatePayload(room, playerId),
            chatHistory: Array.isArray(room.chatHistory) ? room.chatHistory : []
        });
    }

    if (isPokerMode(room.settings.gameMode)) {
        return res.render('pokerBoard.ejs', {
            player: gameStatePlayer,
            playerInfo: playerInRoom,
            room: {
                roomId: room.roomId,
                name: room.name,
                playerCount: room.players.filter(p => p.socketId).length,
                maxPlayers: room.settings.maxPlayers,
                locked: room.settings.locked,
                admin: !spectator && room.admin === playerId,
                isSiteAdmin: !spectator && isSiteAdminPlayer(playerId),
                settings: room.settings
            },
            pokerState: buildPokerStatePayload(room, playerId),
            chatHistory: Array.isArray(room.chatHistory) ? room.chatHistory : []
        });
    }

    if (room.settings.gameMode === 'pokdeng') {
        return res.render('pokdengBoard.ejs', {
            player: gameStatePlayer,
            playerInfo: playerInRoom,
            room: {
                roomId: room.roomId,
                name: room.name,
                playerCount: room.players.filter(p => p.socketId).length,
                maxPlayers: room.settings.maxPlayers,
                locked: room.settings.locked,
                admin: !spectator && room.admin === playerId,
                isSiteAdmin: !spectator && isSiteAdminPlayer(playerId),
                settings: room.settings
            },
            pokdengState: pokdengRuntime.buildPayload(room, playerId),
            chatHistory: Array.isArray(room.chatHistory) ? room.chatHistory : []
        });
    }

    if (room.settings.gameMode === 'codenames') {
        return res.render('codenamesBoard.ejs', {
            player: gameStatePlayer,
            playerInfo: playerInRoom,
            room: {
                roomId: room.roomId,
                name: room.name,
                playerCount: room.players.filter(p => p.socketId).length,
                maxPlayers: room.settings.maxPlayers,
                locked: room.settings.locked,
                admin: !spectator && room.admin === playerId,
                isSiteAdmin: !spectator && isSiteAdminPlayer(playerId)
            },
            codenamesState: codenamesRuntime.buildPayload(room, playerId),
            chatHistory: Array.isArray(room.chatHistory) ? room.chatHistory : []
        });
    }

    if (room.settings.gameMode === 'mystery') {
        return res.render('mysteryBoard.ejs', {
            player: gameStatePlayer,
            playerInfo: playerInRoom,
            room: {
                roomId: room.roomId,
                name: room.name,
                playerCount: room.players.filter(p => p.socketId).length,
                maxPlayers: room.settings.maxPlayers,
                locked: room.settings.locked,
                admin: !spectator && room.admin === playerId,
                isSiteAdmin: !spectator && isSiteAdminPlayer(playerId),
                settings: room.settings
            },
            mysteryState: mysteryRuntime.buildPayload(room, playerId),
            chatHistory: Array.isArray(room.chatHistory) ? room.chatHistory : []
        });
    }

    if (diceRuntime.isMode(room.settings.gameMode)) {
        return res.render('diceTableBoard.ejs', {
            player: gameStatePlayer,
            playerInfo: playerInRoom,
            room: {
                roomId: room.roomId,
                name: room.name,
                playerCount: room.players.filter(p => p.socketId).length,
                maxPlayers: room.settings.maxPlayers,
                locked: room.settings.locked,
                admin: !spectator && room.admin === playerId,
                isSiteAdmin: !spectator && isSiteAdminPlayer(playerId),
                settings: room.settings
            },
            diceState: diceRuntime.buildPayload(room, playerId),
            chatHistory: Array.isArray(room.chatHistory) ? room.chatHistory : []
        });
    }

    if (dummyRuntime.isMode(room.settings.gameMode)) {
        return res.render('dummyBoard.ejs', {
            player: gameStatePlayer,
            playerInfo: playerInRoom,
            room: {
                roomId: room.roomId,
                name: room.name,
                playerCount: room.players.filter(p => p.socketId).length,
                maxPlayers: room.settings.maxPlayers,
                locked: room.settings.locked,
                admin: !spectator && room.admin === playerId,
                isSiteAdmin: !spectator && isSiteAdminPlayer(playerId),
                settings: room.settings
            },
            dummyState: dummyRuntime.buildPayload(room, playerId),
            chatHistory: Array.isArray(room.chatHistory) ? room.chatHistory : []
        });
    }

    if (liarDiceRuntime.isMode(room.settings.gameMode)) {
        return res.render('liarDiceBoard.ejs', {
            player: gameStatePlayer,
            playerInfo: playerInRoom,
            room: {
                roomId: room.roomId,
                name: room.name,
                playerCount: room.players.filter(p => p.socketId).length,
                maxPlayers: room.settings.maxPlayers,
                locked: room.settings.locked,
                admin: !spectator && room.admin === playerId,
                isSiteAdmin: !spectator && isSiteAdminPlayer(playerId),
                settings: room.settings
            },
            liarDiceState: liarDiceRuntime.buildPayload(room, playerId),
            chatHistory: Array.isArray(room.chatHistory) ? room.chatHistory : []
        });
    }

    if (room.settings.gameMode === 'party') {
        return res.render('partyBoard.ejs', {
            player: gameStatePlayer,
            playerInfo: playerInRoom,
            room: {
                roomId: room.roomId,
                name: room.name,
                playerCount: room.players.filter(p => p.socketId).length,
                maxPlayers: room.settings.maxPlayers,
                locked: room.settings.locked,
                admin: !spectator && room.admin === playerId,
                isSiteAdmin: !spectator && isSiteAdminPlayer(playerId),
                settings: room.settings
            },
            partyState: partyRuntime.buildPayload(room, playerId),
            chatHistory: Array.isArray(room.chatHistory) ? room.chatHistory : []
        });
    }
    if (room.settings.gameMode === 'wavelength') {
        return res.render('wavelengthBoard.ejs', {
            player: gameStatePlayer,
            playerInfo: playerInRoom,
            room: {
                roomId: room.roomId,
                name: room.name,
                playerCount: room.players.filter(p => p.socketId).length,
                maxPlayers: room.settings.maxPlayers,
                locked: room.settings.locked,
                admin: !spectator && room.admin === playerId,
                isSiteAdmin: !spectator && isSiteAdminPlayer(playerId),
                settings: room.settings
            },
            wavelengthState: wavelengthRuntime.buildPayload(room, playerId),
            chatHistory: Array.isArray(room.chatHistory) ? room.chatHistory : []
        });
    }

    if (room.settings.gameMode === 'drawguess') {
        return res.render('drawguessBoard.ejs', {
            player: gameStatePlayer,
            playerInfo: playerInRoom,
            room: {
                roomId: room.roomId,
                name: room.name,
                playerCount: room.players.filter(p => p.socketId).length,
                maxPlayers: room.settings.maxPlayers,
                locked: room.settings.locked,
                admin: !spectator && room.admin === playerId,
                isSiteAdmin: !spectator && isSiteAdminPlayer(playerId),
                settings: room.settings
            },
            drawguessState: drawguessRuntime.buildPayload(room, playerId)
        });
    }

    if (room.settings.gameMode === 'slave') {
        return res.render('slaveBoard.ejs', {
            player: gameStatePlayer, playerInfo: playerInRoom,
            room: { roomId: room.roomId, name: room.name, admin: !spectator && room.admin === playerId },
            slaveState: slaveRuntime.buildPayload(room, playerId),
            isStaging: process.env.APP_ENV === 'staging',
            slaveDebugAllowed: (!spectator && isSiteAdminPlayer(playerId)) || (process.env.APP_ENV === 'staging' && room.admin === playerId && !spectator)
        });
    }

    if (room.settings.gameMode === 'colorcards') {
        return res.render('colorcardsBoard.ejs', {
            player: gameStatePlayer,
            playerInfo: playerInRoom,
            room: {
                roomId: room.roomId,
                name: room.name,
                playerCount: room.players.filter(p => p.socketId).length,
                maxPlayers: room.settings.maxPlayers,
                locked: room.settings.locked,
                admin: !spectator && room.admin === playerId,
                isSiteAdmin: !spectator && isSiteAdminPlayer(playerId),
                settings: room.settings
            },
            colorcardsState: colorcardsRuntime.buildPayload(room, playerId),
            chatHistory: Array.isArray(room.chatHistory) ? room.chatHistory : []
        });
    }

    if (room.settings.gameMode === 'setthi') {
        return res.render('setthiBoard.ejs', {
            player: gameStatePlayer,
            playerInfo: playerInRoom,
            room: {
                roomId: room.roomId,
                name: room.name,
                playerCount: room.players.filter(p => p.socketId).length,
                maxPlayers: room.settings.maxPlayers,
                locked: room.settings.locked,
                admin: !spectator && room.admin === playerId,
                isSiteAdmin: !spectator && isSiteAdminPlayer(playerId),
                settings: room.settings
            },
            setthiState: setthiRuntime.buildPayload(room, playerId),
            setthiBoard: setthiRuntime.boardDef(),
            chatHistory: Array.isArray(room.chatHistory) ? room.chatHistory : []
        });
    }

    if (room.settings.gameMode === 'spyfall') {
        return res.render('spyfallBoard.ejs', {
            player: gameStatePlayer,
            playerInfo: playerInRoom,
            room: {
                roomId: room.roomId,
                name: room.name,
                playerCount: room.players.filter(p => p.socketId).length,
                maxPlayers: room.settings.maxPlayers,
                locked: room.settings.locked,
                admin: !spectator && room.admin === playerId,
                isSiteAdmin: !spectator && isSiteAdminPlayer(playerId),
                settings: room.settings
            },
            spyfallState: buildSpyfallStatePayload(room, playerId),
            chatHistory: Array.isArray(room.chatHistory) ? room.chatHistory : []
        });
    }

    if (room.settings.gameMode === 'undercover') {
        return res.render('undercoverBoard.ejs', {
            player: gameStatePlayer,
            playerInfo: playerInRoom,
            room: {
                roomId: room.roomId,
                name: room.name,
                playerCount: room.players.filter(p => p.socketId).length,
                maxPlayers: room.settings.maxPlayers,
                locked: room.settings.locked,
                admin: !spectator && room.admin === playerId,
                isSiteAdmin: !spectator && isSiteAdminPlayer(playerId),
                settings: room.settings
            },
            undercoverState: buildUndercoverStatePayload(room, playerId),
            chatHistory: Array.isArray(room.chatHistory) ? room.chatHistory : []
        });
    }

    res.render('board.ejs', {
        player: gameStatePlayer,
        playerInfo: playerInRoom,
        room: {
            roomId: room.roomId,
            name: room.name,
            playerCount: room.players.filter(p => p.socketId).length,
            maxPlayers: room.settings.maxPlayers,
            locked: room.settings.locked,
            admin: !spectator && room.admin === playerId,
            isSiteAdmin: !spectator && isSiteAdminPlayer(playerId),
            settings: room.settings // เพิ่ม settings เพื่อให้ board.ejs เข้าถึงได้
        },
        status: room.gameState.status,
        resultVote1: room.gameState.resultVote1,
        resultVote2: room.gameState.resultVote2,
        // R2: ผู้ดำเนินเกมเปิดเผยตัว — ทุกคนรู้ว่าใครคุมเกม (ใช้ตอนเลือกคนทายถูก/ข้อความรอ)
        insiderMasterForPage: (function() {
            const master = (!room.settings.gameMode || room.settings.gameMode === 'insider') ? getInsiderMaster(room.gameState) : null;
            return master ? { playerId: master.playerId, name: master.name } : null;
        })(),
        // คำลับสำหรับปุ่ม "ดูบทของฉัน" — เฉพาะผู้ดำเนินเกม/จอมบงการ และหลังเปิดเผยคำแล้วเท่านั้น
        secretWordForPage: gameStatePlayer
            && (gameStatePlayer.role === gameMasterRole || gameStatePlayer.role === traitorRole)
            && ['word', 'in_progress', 'discussion', 'vote1', 'vote2', 'tiebreak', 'end'].includes(room.gameState.status)
            ? (room.gameState.word || null)
            : null
    });
}

// กระดานจริงแบบอ่านอย่างเดียว ฝังใน iframe ของหน้า Ghost
app.get('/admin/watch/:roomId/:targetId', async function(req, res) {
    const adminPlayerId = getTrustedPlayerId(req);
    const grant = { roomId: req.params.roomId, targetId: req.params.targetId, adminPlayerId,
        sessionId: req.session?.isAdmin ? req.sessionID : null, expiresAt: Date.now() + 60000 };
    // sandbox จาก server ด้วย: แม้เปิดลิงก์ตรงๆ หน้านี้ก็แตะ cookie/localStorage ของแอดมินไม่ได้
    res.set({ 'Cache-Control': 'no-store', 'Referrer-Policy': 'no-referrer',
        'Content-Security-Policy': "sandbox allow-scripts; frame-ancestors 'self'" });
    if (!await adminSpectator.valid(grant)) return res.status(403).send('ไม่มีสิทธิ์ดูกระดานนี้');
    const room = roomManager.getRoom(grant.roomId);
    const member = room.players.find(p => p.playerId === grant.targetId);
    const statePlayer = room.gameState.players.find(p => p.playerId === grant.targetId);
    if (!statePlayer || !(roomManager.isRoomGameInProgress(room) || roomManager.isRoomGameFinished(room))) {
        return res.render('adminWatchWaiting.ejs', { layout: false });
    }
    const slave = room.settings.gameMode === 'slave';
    const viewId = slave ? adminSpectator.SLAVE_OBSERVER_ID : grant.targetId;
    res.locals.spectatorToken = adminSpectator.issue(grant);
    res.locals.viewerPlayerId = viewId;
    res.locals.googleClientId = null;
    return renderGameBoard(res, room, viewId, member,
        slave ? { playerId: viewId, name: 'Ghost', playerName: 'Ghost' } : statePlayer, { spectator: true });
});

// Room Lobby page (ก่อนเริ่มเกม)
app.get('/room/:roomId', async function(req, res) {
    const roomId = req.params.roomId;
    const playerId = req.playerId;
    const room = roomManager.getRoom(roomId);
    
    // ถ้าห้องไม่มี → ส่งไป rooms พร้อมแจ้งเตือน
    if (!room) {
        return res.redirect('/rooms?msg=room_not_found');
    }

    const player = await ensurePersistedPlayer(playerId);
    if (!player) {
        return res.redirect('/');
    }

    // ถ้าเกมกำลังเล่นอยู่ → ส่งผู้เล่นที่อยู่ในห้องไปหน้าเกมเลย
    // ต้องเช็คด้วย isRoomGameInProgress ไม่ใช่ status ดิบ — สถานะ "จบเกมแล้ว"
    // (werewolf_finished ฯลฯ) ไม่ใช่ waiting แต่ก็ไม่ใช่กำลังเล่น
    // เดิมเช็คดิบทำให้ปุ่ม "กลับห้อง" ตอนจบเกมเด้งกลับหน้าเกมทันที กดยังไงก็ไม่ไป
    const playerInRoomAlready = room.players.find(p => p.playerId === playerId);
    if (!playerInRoomAlready && shouldSiteAdminObserve(room, playerId)) return res.redirect('/admin/observe/' + encodeURIComponent(roomId));
    if (playerInRoomAlready && roomManager.isRoomGameInProgress(room)) {
        return res.redirect('/game/' + roomId + '?playerId=' + playerId);
    }

    // ตรวจสอบว่าผู้เล่นอยู่ในห้องนี้หรือไม่
    let playerInRoom = playerInRoomAlready;
    
    // ถ้าผู้เล่นยังไม่อยู่ในห้อง → พยายาม join ห้องให้อัตโนมัติ
    if (!playerInRoom) {
        // เพิ่งกดออกจากห้องนี้เอง (ย้อนกลับ/เด้งจากหน้าเกม) — ไม่ auto-join กลับ
        // อยากกลับจริงให้แตะห้องในรายการ (socket joinRoom ล้างเครื่องหมายนี้)
        const sinceLeave = msSinceExplicitLeave(room.roomId, playerId);
        if (sinceLeave !== null && sinceLeave < EXPLICIT_LEAVE_AUTOJOIN_BLOCK_MS) {
            return res.redirect('/rooms?msg=left_room');
        }
        const canBypassLock = isSiteAdminPlayer(playerId);
        if (roomManager.isKicked(room, playerId) && !canBypassLock) {
            return res.redirect('/rooms?msg=kicked');
        }
        // เช็คว่าห้องเต็มหรือยัง
        if (room.players.length >= room.settings.maxPlayers) {
            return res.redirect('/rooms?msg=room_full');
        }
        
        // เช็คว่าห้องล็อคหรือไม่
        if (room.settings.locked && !canBypassLock) {
            return res.redirect('/rooms?msg=room_locked');
        }
        
        // เช็คว่าเกมเริ่มแล้วหรือยัง (เกมจบแล้วถือว่า join ได้ — รอเริ่มรอบใหม่)
        if (roomManager.isRoomGameInProgress(room) && !getGameEngine(room.settings.gameMode).allowsLateJoin) {
            return res.redirect('/rooms?msg=game_in_progress');
        }
        
        // Auto-join room
        try {
            const joinResult = roomManager.joinRoom(roomId, playerId, null, null, { bypassLock: canBypassLock });
            if (!joinResult) {
                return res.redirect('/rooms?msg=join_failed');
            }
            
            playerInRoom = room.players.find(p => p.playerId === playerId);
            // เข้ากลางเกมที่รับคนเพิ่มได้ (คลื่นความคิด) → ไปหน้าเกมเลย ได้เล่นตั้งแต่รอบหน้า
            if (roomManager.isRoomGameInProgress(room) && getGameEngine(room.settings.gameMode).allowsLateJoin) {
                return res.redirect('/game/' + roomId + '?playerId=' + playerId);
            }
        } catch (error) {
            console.error('Error auto-joining room:', error);
            return res.redirect('/rooms?msg=' + encodeURIComponent(error.message));
        }
    }

    const gameStatePlayer = room.gameState.players.find(p => p.playerId === playerId);
    if (!gameStatePlayer) {
        return res.redirect('/rooms?msg=game_state_error');
    }

    res.render('roomLobby.ejs', {
        player: gameStatePlayer,
        playerInfo: playerInRoom,
        initialRoomPayload: buildRoomUpdatePayload(room),
        room: {
            roomId: room.roomId,
            name: room.name,
            playerCount: room.players.length,
            maxPlayers: room.settings.maxPlayers,
            roundTime: Math.floor(room.settings.roundTime / 60), // แปลงกลับเป็นนาที
            locked: room.settings.locked,
            gameMode: room.settings.gameMode,
            gameModeLabel: getGameEngine(room.settings.gameMode).label,
            dualTraitorMode: room.settings.dualTraitorMode || false, // โหมด 2 จอมบงการ
            werewolfRoles: room.settings.werewolfRoles || [],
            adminId: room.admin,
            isAdmin: room.admin === req.playerId,
            isSiteAdmin: isSiteAdminPlayer(req.playerId)
        },
        status: room.gameState.status,
        gameModes: getAvailableGameModes(),
        werewolfRoleOptions: getGameEngine('werewolf').getConfigurableRoles(),
        // วิธีเล่น Coup ในหน้ารอห้องโชว์รูปการ์ดเหมือนในเกม เลยต้องมี catalog ตั้งแต่ตอนนี้
        // (โหมดสลับได้จากฝั่ง client เลยส่งไปเสมอ ไม่ผูกกับ gameMode ปัจจุบัน)
        coupCardCatalog: Object.values(getGameEngine('coup').CARD_DEFINITIONS),
        pokerRankGuide: rankGuideForClient()
    });
});

// บทหมาป่าทั้งหมดไว้โชว์สถิติแยกบท (โปรไฟล์ + หลังบ้าน)
const werewolfRoleList = () => Object.values(getGameEngine('werewolf').ROLE_DEFINITIONS || {})
    .map(role => ({ id: role.id, icon: role.icon, label: role.thaiName || role.name }));

// Profile page
app.get('/profile', function(req, res) {
    const player = getRenderablePlayer(req.playerId);
    const stats = statsManager.getStats(req.playerId);
    let chips = null;
    try {
        chips = playerManager.isValidPlayerId(req.playerId) ? walletManager.publicWallet(req.playerId).balance : null;
    } catch (error) {
        chips = null;
    }
    res.render('profile.ejs', {
        player: player,
        stats: stats,
        availableColors: playerManager.AVAILABLE_COLORS,
        werewolfRoles: werewolfRoleList(),
        chips,
        profileModes: profileModes.PROFILE_MODES,
        historyLimit: profileModes.HISTORY_PAGE_SIZE
    });
});

// Player support inbox. Messages remain available when admins are offline.
app.get('/support', function(req, res) {
    res.render('support.ejs', { player: getRenderablePlayer(req.playerId) });
});

app.get('/api/admin-messages/thread', async function(req, res) {
    try {
        const playerId = resolveSupportPlayerId(req);
        if (!playerId) {
            return res.status(403).json({ success: false, error: 'เปิดหน้าติดต่อแอดมินใหม่อีกครั้ง' });
        }
        const thread = await adminMessageManager.markRead(playerId, 'user');
        return res.json({ success: true, thread });
    } catch (error) {
        console.error('[AdminMessages] Could not load player thread:', error);
        return res.status(500).json({ success: false, error: 'โหลดข้อความไม่สำเร็จ' });
    }
});

app.post('/api/admin-messages', async function(req, res) {
    try {
        const playerId = resolveSupportPlayerId(req);
        const body = normalizeSupportBody(req.body?.message);
        if (!playerId) {
            return res.status(403).json({ success: false, error: 'เปิดหน้าติดต่อแอดมินใหม่อีกครั้ง' });
        }
        if (!body || body.length > 2000) {
            return res.status(400).json({ success: false, error: 'ข้อความต้องมี 1–2,000 ตัวอักษร' });
        }
        if (!rateLimit.allow(`support:${playerId}`, 8, MINUTE_MS) || !rateLimit.allow(`support@${req.ip}`, 30, MINUTE_MS)) {
            return res.status(429).json({ success: false, error: 'ส่งถี่เกินไป กรุณารอสักครู่' });
        }

        const player = playerManager.getPlayer(playerId) || playerManager.buildTransientPlayer(playerId);
        if (!player) {
            return res.status(400).json({ success: false, error: 'Invalid player ID' });
        }
        const result = await adminMessageManager.appendMessage(playerId, player.playerName, 'user', body);
        emitAdminInboxUpdate({ playerId, thread: result.thread });
        addServerLog(io, 'admin', null, `มีข้อความใหม่จาก ${player.playerName}`, 'info', { meta: { playerId } });
        return res.status(201).json({ success: true, message: result.message, thread: result.thread });
    } catch (error) {
        console.error('[AdminMessages] Could not send player message:', error);
        return res.status(500).json({ success: false, error: 'ส่งข้อความไม่สำเร็จ' });
    }
});

// Admin Login page
app.get('/admin/login', function(req, res) {
    if (req.session.isAdmin) {
        return res.redirect('/admin');
    }
    res.render('adminLogin.ejs', { error: null });
});

// Admin Login POST
// กันเดารหัส: ผิดเกิน 10 ครั้งใน 15 นาทีต่อ IP = ล็อก
const adminLoginFails = new Map();
const ADMIN_LOGIN_WINDOW_MS = 15 * 60 * 1000;
const ADMIN_LOGIN_MAX_FAILS = 10;
app.post('/admin/login', function(req, res) {
    const ip = req.ip || 'unknown';
    const now = Date.now();
    const rec = adminLoginFails.get(ip);
    if (rec && now - rec.first > ADMIN_LOGIN_WINDOW_MS) adminLoginFails.delete(ip);
    const current = adminLoginFails.get(ip);
    if (current && current.count >= ADMIN_LOGIN_MAX_FAILS) {
        return res.status(429).render('adminLogin.ejs', { error: 'ลองผิดหลายครั้งเกินไป รอ 15 นาทีแล้วลองใหม่' });
    }
    const password = req.body.password;
    if (ADMIN_PASSWORD && typeof password === 'string' && password === ADMIN_PASSWORD) {
        adminLoginFails.delete(ip);
        req.session.isAdmin = true;
        res.redirect('/admin');
    } else {
        if (current) current.count += 1; else adminLoginFails.set(ip, { first: now, count: 1 });
        if (adminLoginFails.size > 5000) adminLoginFails.clear();
        res.render('adminLogin.ejs', { error: 'รหัสผ่านไม่ถูกต้อง' });
    }
});

// Admin Logout
app.get('/admin/logout', function(req, res) {
    req.session.isAdmin = false;
    res.redirect('/admin/login');
});

// Admin Dashboard (protected)
app.get('/admin/observe/:roomId', function(req, res) {
    if (!req.session.isAdmin && !isSiteAdminPlayer(getTrustedPlayerId(req))) return res.status(403).send('เฉพาะแอดมินเว็บ');
    const room = roomManager.getRoom(req.params.roomId);
    if (!room) return res.status(404).send('ไม่พบห้อง');
    res.set('Cache-Control', 'no-store');
    res.render('adminObserver.ejs', { roomId:room.roomId, roomName:room.name, gameMode:room.settings?.gameMode || 'insider' });
});

app.get('/admin', function(req, res) {
    if (!req.session.isAdmin) {
        return res.redirect('/admin/login');
    }
    res.set('Cache-Control', 'no-store');
    // สร้าง token ชั่วคราวสำหรับ authenticate socket
    const adminToken = generateAdminToken();
    res.render('admin.ejs', { adminToken: adminToken, werewolfRoles: werewolfRoleList() });
});

// Insights are read-only and require the same authenticated admin session as exports.
app.get('/admin/insights', function(req, res) {
    if (!req.session.isAdmin) return res.redirect('/admin/login');
    res.set('Cache-Control', 'no-store');
    res.render('adminInsights.ejs');
});
app.get('/admin/api/insights', requireAdminSession, async function(req, res) {
    res.set('Cache-Control', 'no-store');
    try {
        const analytics = await adminAnalytics.get(req.query, { players:playerManager.getAllPlayers() });
        const rooms = roomManager.getAllRooms();
        const connected = new Set();
        rooms.forEach(info => (roomManager.getRoom(info.roomId)?.players || []).forEach(p => {
            if (p.socketId && !playerManager.isBotPlayerId(p.playerId)) connected.add(p.playerId);
        }));
        res.json({ success:true, ...analytics, live:{ rooms:rooms.length,
            playingRooms:rooms.filter(r => r.gameStatus === 'playing').length, humansInRooms:connected.size } });
    } catch (error) {
        console.error('[admin insights]', error.message);
        res.status(503).json({ success:false, error:'โหลดข้อมูลไม่สำเร็จ ลองอีกครั้ง' });
    }
});

// การ์ดสุขภาพของเว็บบนสุดของหน้าภาพรวม (managers/healthWatch.js)
app.get('/admin/api/health', requireAdminSession, function(req, res) {
    res.set('Cache-Control', 'no-store');
    res.json({ success: true, ...healthWatch.snapshot() });
});

// ===== "เกมที่เล่น": วันไหนก็ได้ · เกมไหนกี่คน · มีใครบ้าง · ทีละรอบ · ตอนนี้ =====
function adminPlaysRoute(answer) {
    return async function(req, res) {
        res.set('Cache-Control', 'no-store');
        try {
            res.json({ success:true, ...await answer(req.query, { players:playerManager.getAllPlayers() }) });
        } catch (error) {
            console.error('[admin plays]', error.message);
            res.status(503).json({ success:false, starting:activityArchive.isStarting(), error:'โหลดข้อมูลไม่สำเร็จ' });
        }
    };
}
app.get('/admin/api/plays', requireAdminSession, adminPlaysRoute((query, context) => activityArchive.getPlays(query, context)));
app.get('/admin/api/plays/people', requireAdminSession, adminPlaysRoute((query, context) => activityArchive.getPlayers(query, context)));
app.get('/admin/api/plays/rounds', requireAdminSession, adminPlaysRoute((query, context) => activityArchive.getRounds(query, {
    ...context,
    liveRooms: new Map(roomManager.getAllRooms().filter(room => room.gameStatus === 'playing').map(room => [room.roomId, room.gameMode]))
})));
app.get('/admin/api/plays/live', requireAdminSession, adminPlaysRoute(() => adminPlayingNow()));

// ใครเล่นอะไรอยู่ตอนนี้: ห้องที่มีคนต่ออยู่ + หน้าเกมเดี่ยวที่เปิดอยู่ (ดู query.solo ใน layout.ejs) · Ghost admin ไม่นับ
function adminPlayingNow() {
    const online = new Set(), solo = new Map();
    for (const socket of io.of('/').sockets.values()) {
        if (!socket.connected || !socket.playerId || socket.observerRoomId) continue;
        online.add(socket.playerId);
        const game = soloGames.getSoloGame(socket.handshake.query?.solo);
        if (!game) continue;
        if (!solo.has(game.meta.id)) solo.set(game.meta.id, { meta:game.meta, ids:new Set() });
        solo.get(game.meta.id).ids.add(socket.playerId);
    }
    const person = playerId => ({ playerId, playerName:resolveDisplayPlayerName(playerId, 'ผู้เล่นใหม่'), ...profileFields(playerManager.getPlayer(playerId)) });
    const rooms = roomManager.getAllRooms().map(info => {
        const seats = roomManager.getRoom(info.roomId)?.players || [], style = getGameModeLogStyle(info.gameMode);
        return { roomId:info.roomId, room:info.name, mode:info.gameMode, icon:style.emoji, name:style.label, status:info.gameStatus,
            bots:seats.filter(seat => playerManager.isBotPlayerId(seat.playerId)).length,
            people:seats.filter(seat => seat.socketId && !playerManager.isBotPlayerId(seat.playerId)).map(seat => person(seat.playerId)) };
    }).concat([...solo.values()].map(({ meta, ids }) => ({ roomId:null, room:null, mode:`solo_${meta.id}`, icon:meta.emoji || '🎮', name:meta.title,
        status:'playing', bots:0, people:[...ids].map(person) }))).filter(room => room.people.length);
    rooms.sort((a, b) => (b.status === 'playing') - (a.status === 'playing') || b.people.length - a.people.length);
    return { at:new Date().toISOString(), online:online.size, rooms,
        playing:new Set(rooms.filter(room => room.status === 'playing').flatMap(room => room.people.map(p => p.playerId))).size };
}

// ดาวน์โหลดข้อมูลหลังบ้านทั้งก้อน — ดึงเฉพาะตอนกดปุ่ม ไม่ได้โหลดมาค้างไว้บนหน้า
app.get('/admin/api/export/:kind', requireAdminSession, function(req, res) {
    res.setHeader('Cache-Control', 'no-store');
    const snapshot = getAdminSnapshot();
    if (req.params.kind === 'stats') {
        return res.json({ success: true, playerStats: snapshot.playerStats.map(adminQueries.projectStat) });
    }
    if (req.params.kind === 'all') {
        return res.json({
            success: true,
            players: snapshot.playersData.annotatedPlayers,
            siteAdmins: snapshot.playersData.siteAdmins,
            rooms: snapshot.rooms,
            playerStats: snapshot.playerStats,
            bannedPlayers: snapshot.bannedPlayers,
            playerSummary: snapshot.playersData.summary,
            cleanupCandidates: snapshot.playersData.cleanupCandidates
        });
    }
    return res.status(404).json({ success: false, error: 'unknown export' });
});

// ดาวน์โหลด log ตามตัวกรองที่เลือก — เดินทีละหน้าจากที่เก็บ (ไม่ใช่แค่ที่โหลดไว้บนหน้าเว็บ)
app.get('/admin/api/logs/export', requireAdminSession, async function(req, res) {
    const query = {
        cat: String(req.query.cat || 'all'),
        mode: req.query.mode ? String(req.query.mode) : null,
        roomId: req.query.roomId ? String(req.query.roomId) : null,
        q: req.query.q ? String(req.query.q) : ''
    };
    const stamp = new Date().toISOString().slice(0, 10);
    res.setHeader('Content-Type', 'text/plain; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="server_logs_${stamp}.txt"`);
    res.setHeader('Cache-Control', 'no-store');
    try {
        for await (const entry of serverLogStore.exportEntries(query)) {
            const time = new Date(entry.timestamp).toLocaleString('th-TH', { timeZone: 'Asia/Bangkok', hour12: false });
            const mode = entry.gameModeLabel ? `[${entry.gameModeLabel}] ` : '';
            const room = entry.roomId ? `[${entry.roomName}] ` : '';
            const meta = entry.meta ? ` ${JSON.stringify(entry.meta)}` : '';
            const bot = entry.bot ? ' [bot]' : '';
            if (!res.write(`[${time}] [${String(entry.category || '').toUpperCase()}]${bot} ${mode}${room}${entry.message}${meta}\n`)) {
                await new Promise(resolve => res.once('drain', resolve));
            }
        }
        res.end();
    } catch (error) {
        console.error('[logs export]', error);
        res.end(`\n[export failed: ${error.message}]\n`);
    }
});

app.get('/admin/api/messages', requireAdminSession, function(req, res) {
    res.json({
        success: true,
        threads: adminMessageManager.listThreads(),
        unreadCount: adminMessageManager.getUnreadAdminCount()
    });
});

app.get('/admin/api/messages/:playerId', requireAdminSession, async function(req, res) {
    try {
        const playerId = String(req.params.playerId || '');
        if (!playerManager.isValidPlayerId(playerId)) {
            return res.status(400).json({ success: false, error: 'Invalid player ID' });
        }
        const thread = await adminMessageManager.markRead(playerId, 'admin');
        return res.json({ success: true, thread, unreadCount: adminMessageManager.getUnreadAdminCount() });
    } catch (error) {
        console.error('[AdminMessages] Could not open admin thread:', error);
        return res.status(500).json({ success: false, error: 'เปิดบทสนทนาไม่สำเร็จ' });
    }
});

app.post('/admin/api/messages/:playerId/reply', requireAdminSession, async function(req, res) {
    try {
        const playerId = String(req.params.playerId || '');
        const body = normalizeSupportBody(req.body?.message);
        if (!playerManager.isValidPlayerId(playerId)) {
            return res.status(400).json({ success: false, error: 'Invalid player ID' });
        }
        if (!body || body.length > 2000) {
            return res.status(400).json({ success: false, error: 'ข้อความต้องมี 1–2,000 ตัวอักษร' });
        }

        const player = playerManager.getPlayer(playerId);
        const result = await adminMessageManager.appendMessage(playerId, player?.playerName, 'admin', body);
        emitAdminInboxUpdate({ playerId, thread: result.thread });
        return res.status(201).json({ success: true, message: result.message, thread: result.thread });
    } catch (error) {
        console.error('[AdminMessages] Could not send admin reply:', error);
        return res.status(500).json({ success: false, error: 'ตอบข้อความไม่สำเร็จ' });
    }
});

// Update player name
app.post('/profile/updateName', async function(req, res) {
    try {
        await ensurePersistedPlayer(req.playerId);
        const { playerName } = await playerManager.updatePlayerName(req.playerId, req.body?.name);
        roomManager.syncPlayerProfile(req.playerId, { playerName });
        statsManager.updatePlayerNameInStats(req.playerId, playerName);
        res.json({ success: true, name: playerName });
    } catch (error) {
        res.json({ success: false, error: error.message });
    }
});

// Update player color
app.post('/profile/updateColor', async function(req, res) {
    try {
        const color = req.body.color;
        await ensurePersistedPlayer(req.playerId);
        const updatedPlayer = await playerManager.updatePlayerColor(req.playerId, color);
        roomManager.syncPlayerProfile(req.playerId, { color: updatedPlayer.color });
        res.json({ success: true });
    } catch (error) {
        res.json({ success: false, error: error.message });
    }
});

// Update player avatar
app.post('/profile/updateAvatar', async function(req, res) {
    try {
        const avatar = req.body.avatar;
        await ensurePersistedPlayer(req.playerId);
        const updatedPlayer = await playerManager.updatePlayerAvatar(req.playerId, avatar);
        roomManager.syncPlayerProfile(req.playerId, { avatar: updatedPlayer.avatar });
        res.json({ success: true });
    } catch (error) {
        res.json({ success: false, error: error.message });
    }
});

// Update player avatar frame
app.post('/profile/updateAvatarFrame', async function(req, res) {
    try {
        const frameId = req.body.frameId;
        await ensurePersistedPlayer(req.playerId);
        const updatedPlayer = await playerManager.updatePlayerAvatarFrame(req.playerId, frameId);
        roomManager.syncPlayerProfile(req.playerId, { avatarFrame: updatedPlayer.avatarFrame });
        res.json({ success: true });
    } catch (error) {
        res.json({ success: false, error: error.message });
    }
});

// เปิด/ปิดใช้รูปจาก Google เป็นรูปโปรไฟล์ (ต้องผูก Google และมีรูปแล้ว)
// เปลี่ยนแล้วส่ง state ใหม่ให้ห้องที่อยู่ทันที — ปิด = emoji กลับมาใน broadcast ถัดไป
app.post('/profile/useGooglePhoto', async function(req, res) {
    try {
        const playerId = req.playerId;
        if (!playerId || playerId === SEO_PREVIEW_PLAYER_ID) {
            return res.status(403).json({ success: false, error: 'เปิดหน้าใหม่แล้วลองอีกครั้ง' });
        }
        const before = playerManager.getPlayer(playerId)?.avatarImage || null;
        const player = await playerManager.setUseGooglePhoto(playerId, req.body?.enabled === true || req.body?.enabled === 'true');
        if ((player.avatarImage || null) !== before) broadcastAvatarImageChange(playerId);
        return res.json({ success: true, useGooglePhoto: Boolean(player.useGooglePhoto), avatarImage: player.avatarImage || null });
    } catch (error) {
        return res.status(400).json({ success: false, error: error.message || 'บันทึกไม่สำเร็จ' });
    }
});

// Get available avatars and frames
app.get('/api/avatars', function(req, res) {
    res.json({
        avatars: playerManager.AVAILABLE_AVATARS,
        frames: playerManager.AVAILABLE_FRAMES
    });
});

// Get leaderboard
// คนที่เปิดเว็บอยู่ตอนนี้ (หน้าแรก) — ข้อมูลสาธารณะชุดเดียวกับที่เห็นในห้อง · Ghost admin ไม่ถูกนับ
app.get('/api/online', function(req, res) {
    const ids = new Set();
    for (const socket of io.of('/').sockets.values()) {
        if (socket.connected && socket.playerId && !socket.observerRoomId) ids.add(socket.playerId);
    }
    const players = [...ids].map(id => playerManager.getPlayer(id)).filter(Boolean);
    res.set('Cache-Control', 'no-store');
    // แขกที่ยังไม่มีโปรไฟล์นับจำนวนด้วย แต่ไม่มีรูปให้โชว์
    res.json({ count: ids.size, players: players.slice(0, 24).map(player => ({
        playerId: player.playerId,
        playerName: buildDisplayPlayerName(player.playerId, player.playerName),
        color: player.color, avatar: player.avatar, avatarFrame: player.avatarFrame, ...avatarImageField(player)
    })) });
});

app.get('/api/leaderboard', function(req, res) {
    const rawLimit = typeof req.query.limit === 'string' ? req.query.limit.trim() : '';
    const parsedLimit = rawLimit ? parseInt(rawLimit, 10) : NaN;
    const limit = Number.isFinite(parsedLimit) && parsedLimit > 0 ? parsedLimit : undefined;
    const mode = typeof req.query.mode === 'string' ? req.query.mode.trim().toLowerCase() : '';
    const leaderboard = statsManager.getLeaderboard(limit, mode);

    // เพิ่มข้อมูล avatar จาก playerManager
    res.json(enrichLeaderboardEntries(leaderboard));
});

// ตารางของ season ที่ปิดแล้ว: คนล้วน อันดับคิดใหม่จากตัวเลขที่เก็บไว้ (season เก่าเก็บเลขอันดับแบบไม่มีอันดับร่วม)
function rankedSeasonEntries(season) {
    return withRanks((season.entries || []).filter(entry => !playerManager.isBotPlayerId(entry.playerId)).sort(compareWins));
}

// เติม avatar/สีให้ตารางอันดับ (ใช้ร่วมกันระหว่าง season ปัจจุบันกับประวัติ)
function enrichLeaderboardEntries(entries) {
    return entries.map(entry => {
        const player = playerManager.getPlayer(entry.playerId);
        return {
            ...entry,
            playerName: resolveDisplayPlayerName(entry.playerId, entry.playerName),
            avatar: player?.avatar || '👤',
            avatarFrame: player?.avatarFrame || 'none',
            ...avatarImageField(player),
            color: player?.color || '#3498db'
        };
    });
}

// รายชื่อ season: ปัจจุบัน + ที่ปิดไปแล้ว (ไว้ทำแท็บใน leaderboard)
app.get('/api/seasons', function(req, res) {
    res.json({
        current: seasonManager.getCurrentSeason(),
        archived: seasonManager.listArchivedSeasons()
    });
});

// ตารางอันดับของ season ที่ปิดไปแล้ว
app.get('/api/seasons/:number/leaderboard', function(req, res) {
    const seasonNumber = parseInt(req.params.number, 10);
    const season = Number.isFinite(seasonNumber) ? seasonManager.getArchivedSeason(seasonNumber) : null;

    if (!season) {
        return res.status(404).json({ error: 'Season not found' });
    }

    res.json({
        number: season.number,
        name: season.name,
        startedAt: season.startedAt,
        endedAt: season.endedAt,
        totalPlayers: season.totalPlayers,
        totalGames: season.totalGames,
        entries: enrichLeaderboardEntries(rankedSeasonEntries(season))
    });
});

// Get player profile (for viewing other players)
// ประวัติเกมทีละหน้า (โปรไฟล์ "โหลดเพิ่ม" + ชิปกรองโหมด) → JSON + html แถวชุดเดียวกับหน้าโปรไฟล์
// ข้อมูลระดับเดียวกับ /api/player/:playerId/profile (สาธารณะ) · limit ≤ 50
app.get('/api/player/:playerId/history', function(req, res) {
    const { playerId } = req.params;
    if (!playerManager.getPlayer(playerId)) {
        return res.status(404).json({ error: 'Player not found' });
    }
    const mode = typeof req.query.mode === 'string' && req.query.mode ? req.query.mode.slice(0, 32) : null;
    const page = statsManager.getGameHistoryPage(playerId, {
        offset: req.query.offset,
        limit: req.query.limit || profileModes.HISTORY_PAGE_SIZE,
        mode
    });
    ejs.renderFile(path.join(__dirname, 'views', 'partials', 'historyRows.ejs'), { games: page.rows, modes: profileModes.PROFILE_MODES }, { cache: process.env.NODE_ENV !== 'development' }, function(error, html) {
        if (error) {
            console.error('history rows render failed:', error.message);
            return res.status(500).json({ error: 'render failed' });
        }
        res.set('Cache-Control', 'no-store');
        res.json({ ...page, html });
    });
});

app.get('/api/player/:playerId/profile', function(req, res) {
    const { playerId } = req.params;
    const player = playerManager.getPlayer(playerId);
    
    if (!player) {
        return res.status(404).json({ error: 'Player not found' });
    }
    
    const stats = statsManager.getStats(playerId);
    
    res.json({
        playerId: player.playerId,
        playerName: player.playerName,
        color: player.color,
        avatar: player.avatar || '👤',
        avatarFrame: player.avatarFrame || 'none',
        ...avatarImageField(player),
        createdAt: player.createdAt,
        stats: stats ? {
            totalGames: stats.totalGames,
            wins: stats.wins,
            losses: stats.losses,
            winRate: stats.totalGames > 0 ? Math.round((stats.wins / stats.totalGames) * 100) : 0,
            roleStats: stats.roleStats,
            winByRole: stats.winByRole,
            modeStats: stats.modeStats,
            lastPlayedAt: stats.lastPlayedAt,
            gameHistory: Array.isArray(stats.gameHistory) ? stats.gameHistory.slice(0, 20) : []
        } : null,
        soloGames: soloGames.listSoloGames().map(meta => {
            let summary = null;
            try {
                const game = soloGames.getSoloGame(meta.id);
                const data = soloStats.getData(player.playerId, meta.id);
                summary = data && game && typeof game.summary === 'function' ? game.summary(data) : null;
            } catch (error) {
                summary = null;
            }
            return { id: meta.id, title: meta.title, emoji: meta.emoji, summary };
        })
    });
});

// Legacy routes (for backward compatibility - redirect to lobby)
app.get('/game', function(req, res) {
    res.redirect('/');
});

app.get('/adminPlayer', function(req, res) {
    res.redirect('/');
});

// ==================== WORLD CHAT ====================

const worldChatService = createWorldChatService({
    store: worldChatStore,
    getPlayer: playerId => playerManager.getPlayer(playerId),
    getGamesPlayed: playerId => statsManager.getStats(playerId)?.totalGames || 0,
    isGoogleLinked: playerId => Boolean(playerManager.getGoogleLink(playerId)),
    isBanned: playerId => isPlayerBanEnforced(playerId),
    isApproved: playerId => isPlayerApproved(playerId),
    isSiteAdmin: playerId => isSiteAdminPlayer(playerId),
    isBot: playerId => playerManager.isBotPlayerId(playerId),
    avatarImageField
});

// สถานะห้องสดๆ สำหรับการ์ด "เชิญมาเล่น" (ห้องเต็ม/เริ่มเกมแล้ว/ปิดไปแล้ว)
function worldChatLiveRoom(roomId) {
    const room = roomManager.getRoom(roomId);
    if (!room) return { status: 'closed' };
    const count = room.players.filter(player => !playerManager.isBotPlayerId(player.playerId)).length;
    const max = room.settings.maxPlayers;
    let status = 'open';
    if (!roomManager.isRoomJoinable(room)) {
        status = roomManager.getRoomGameStatusLabel(room) === 'playing' ? 'playing' : 'full';
    }
    return { status, count: room.players.length, max, humans: count };
}

// ห้องที่ผู้เล่นอยู่ตอนนี้ (จากฝั่ง server เท่านั้น) — ต้องยังรับคนเพิ่มได้ถึงจะชวน
function worldChatInviteRoom(socket, playerId) {
    const candidates = [];
    if (socket.roomId) candidates.push(socket.roomId);
    getPlayerRoomMembership(playerId).forEach(entry => candidates.push(entry.roomId));
    for (const roomId of candidates) {
        const room = roomManager.getRoom(roomId);
        if (!room || !room.players.some(player => player.playerId === playerId)) continue;
        if (roomManager.getRoomGameStatusLabel(room) === 'playing') continue;
        if (room.players.length >= room.settings.maxPlayers) continue;
        const style = getGameModeLogStyle(room.settings.gameMode);
        return {
            roomId: room.roomId,
            roomName: room.name,
            gameMode: room.settings.gameMode,
            gameLabel: style.label,
            emoji: style.emoji,
            count: room.players.length,
            max: room.settings.maxPlayers,
            locked: Boolean(room.settings.locked)
        };
    }
    return null;
}

const worldChatHub = createWorldChatHub({
    io,
    service: worldChatService,
    store: worldChatStore,
    getPlayerId: socket => socket.playerId || getTrustedPlayerId(socket.request) || null,
    describeInviteRoom: worldChatInviteRoom,
    liveRoom: worldChatLiveRoom,
    getPlayerName: playerId => playerManager.getPlayer(playerId)?.playerName || null,
    getAdminSocketIds: () => adminSockets,
    log: (category, message, type, meta) => addServerLog(io, category, null, message, type, { roomName: 'แชทโลก', meta })
});

// ==================== SOCKET.IO HANDLERS ====================

// ส่งสถานะเกมปัจจุบันทั้งหมดให้ socket เดียว (reconnect ของผู้เล่น / Ghost ที่ดูกระดาน)
function syncGameStateToSocket(room, socketId, playerId, { spectator = false } = {}) {
    // Sync game state: ส่ง players array แบบเดิม
    const gameStatePlayer = room.gameState.players.find(p => p.playerId === playerId);
    if (room.settings.gameMode === 'coup') {
        emitCoupState(room, socketId, playerId);
    } else if (room.settings.gameMode === 'avalon') {
        emitAvalonState(room, socketId, playerId);
    } else if (room.settings.gameMode === 'liar') {
        emitLiarState(room, socketId, playerId);
    } else if (isPokerMode(room.settings.gameMode)) {
        emitPokerState(room, socketId, playerId);
    } else if (room.settings.gameMode === 'pokdeng') {
        pokdengRuntime.emitState(room, socketId, playerId);
    } else if (room.settings.gameMode === 'codenames') {
        codenamesRuntime.emitState(room, socketId, playerId);
    } else if (room.settings.gameMode === 'wavelength') {
        // full resync ให้คนที่ต่อกลับ + บอกทุกคนว่าออนไลน์แล้ว (ผู้ใบ้กลับมาทัน = นาฬิกาเดินต่อ)
        if (spectator) wavelengthRuntime.emitState(room, socketId, playerId);
        else wavelengthRuntime.handlePresence(room);
    } else if (room.settings.gameMode === 'drawguess') {
        drawguessRuntime.emitState(room, socketId, playerId);
        drawguessRuntime.emitCanvas(room, socketId);
    } else if (room.settings.gameMode === 'slave') {
        slaveRuntime.emitState(room, socketId, playerId);
    } else if (room.settings.gameMode === 'colorcards') {
        colorcardsRuntime.emitState(room, socketId, playerId);
    } else if (room.settings.gameMode === 'setthi') {
        setthiRuntime.emitState(room, socketId, playerId);
    } else if (room.settings.gameMode === 'mystery') {
        // คนเปิดจอกลับมา: ได้ state ของตัวเอง + ทั้งห้องเห็นว่าออนไลน์ (ผู้เล่ากลับมาทัน = เล่าต่อ)
        if (spectator) mysteryRuntime.emitState(room, socketId, playerId);
        else mysteryRuntime.handlePresence(room, socketId, playerId);
    } else if (diceRuntime.isMode(room.settings.gameMode)) {
        diceRuntime.emitState(room, socketId, playerId);
        if (!spectator) diceRuntime.ensureRunning(room);
    } else if (dummyRuntime.isMode(room.settings.gameMode)) {
        dummyRuntime.emitState(room, socketId, playerId);
        if (!spectator) dummyRuntime.ensureRunning(room);
    } else if (liarDiceRuntime.isMode(room.settings.gameMode)) {
        liarDiceRuntime.emitState(room, socketId, playerId);
        if (!spectator) liarDiceRuntime.ensureRunning(room);
    } else if (gameStatePlayer && gameStatePlayer.role) {
        if (room.settings.gameMode === 'werewolf') {
            emitWerewolfState(room, socketId, playerId);
            emitWerewolfChatHistory(room, socketId, playerId);
        } else if (room.settings.gameMode === 'blackmarket') {
            emitBlackMarketState(room, socketId, playerId);
        } else if (room.settings.gameMode === 'spyfall') {
            emitSpyfallState(room, socketId, playerId);
        } else if (room.settings.gameMode === 'undercover') {
            emitUndercoverState(room, socketId, playerId);
        } else {
            // Insider: resync ให้ตรงเฟสจริง (ไม่ replay role/startGame ผิดเฟส)
            const gs = room.gameState;
            const insiderStatus = gs.status;
            if (insiderStatus === 'in_progress') {
                // ช่วงถาม–ตอบ — คืนค่า countdown ที่เหลือ (+ ตั้งนาฬิกาใหม่ถ้าหาย เช่นหลัง restart)
                let remaining = 0;
                if (gs.countdownEndsAt) {
                    remaining = Math.max(0, Math.ceil((gs.countdownEndsAt - Date.now()) / 1000));
                }
                io.to(socketId).emit('countdownUpdate', remaining);
                if (!roomCountdowns.has(room.roomId)) syncInsiderPhaseTimers(room);
            } else if (insiderStatus === 'discussion') {
                io.to(socketId).emit('insiderDiscussion', buildInsiderDiscussionPayload(room));
                if (!insiderVoteTimeouts.has(room.roomId)) syncInsiderPhaseTimers(room);
            } else if (insiderStatus === 'vote1') {
                io.to(socketId).emit('displayVote1', buildInsiderVote1Payload(room));
                if (!insiderVoteTimeouts.has(room.roomId)) syncInsiderPhaseTimers(room);
            } else if (insiderStatus === 'vote2' || insiderStatus === 'tiebreak') {
                io.to(socketId).emit('displayVote2', buildInsiderVote2Payload(room));
                if (!insiderVoteTimeouts.has(room.roomId)) syncInsiderPhaseTimers(room);
            } else if (insiderStatus === 'end' && gs.resultVote2) {
                io.to(socketId).emit('vote2Ended', gs.resultVote2);
            } else if (insiderStatus === 'word' && gs.word) {
                emitInsiderWordState(room, socketId, playerId);
            } else {
                emitInsiderRoleState(room, socketId, playerId);
            }
        }
    }
}

const adminSpectator = require('./managers/adminSpectator')({
    io,
    roomManager,
    isAuthorized: grant => isSiteAdminPlayer(grant.adminPlayerId) || isAdminSessionActive(grant.sessionId),
    syncState: (room, socketId, playerId) => syncGameStateToSocket(room, socketId, playerId, { spectator: true })
});

// Ghost Admin: ส่ง god view ให้ผู้ดูแบบ realtime เฉพาะเมื่อสถานะเปลี่ยน (เช็คทุก 500ms เฉพาะห้องที่มีคนดูอยู่)
const ADMIN_OBSERVER_PUSH_MS = 500;
setInterval(async function pushAdminObserverSnapshots() {
    const cache = new Map();
    for (const observer of io.of('/').sockets.values()) {
        const roomId = observer.observerRoomId;
        if (!roomId) continue;
        const allowed = isSiteAdminPlayer(observer.playerId) || adminSockets.has(observer.id) || await isAdminSessionActive(observer.observerSessionId);
        const room = roomManager.getRoom(roomId);
        const seated = room && observer.playerId && room.players.some(p => p.playerId === observer.playerId);
        if (!allowed || !room || seated) {
            observer.leave(roomId);
            observer.observerRoomId = null;
            observer.emit('admin_observerEnded', { roomId, reason: !room ? 'ห้องปิดแล้ว' : seated ? 'คุณเข้าร่วมห้องนี้แล้ว' : 'สิทธิ์แอดมินถูกถอน' });
            continue;
        }
        try {
            if (!cache.has(roomId)) {
                const snapshot = buildAdminObserverSnapshot(room);
                cache.set(roomId, { snapshot, json: JSON.stringify({ ...snapshot, at: 0 }) });
            }
            const { snapshot, json } = cache.get(roomId);
            if (observer.observerLastJson === json) continue;
            observer.observerLastJson = json;
            observer.emit('admin_observerState', snapshot);
        } catch (error) {
            console.error('Error pushing observer snapshot:', error);
        }
    }
}, ADMIN_OBSERVER_PUSH_MS).unref();

io.sockets.on('connection', function(socket) {
    // Ghost ดูกระดาน: จบตรงนี้ ไม่ผูก handler ใดๆ = อ่านอย่างเดียวจริง
    if (socket.handshake.auth && socket.handshake.auth.spectatorToken) {
        adminSpectator.attach(socket, socket.handshake.auth.spectatorToken)
            .catch(error => { console.error('[spectator] attach failed:', error.message); socket.disconnect(true); });
        return;
    }
    guardSocketHandlers(socket);
    limitSocketEvents(socket);
    socket.emit('buildId', BUILD_ID);
    console.log('Socket connected:', socket.id);
    const trustedPlayerId = getTrustedPlayerId(socket.request);
    if (trustedPlayerId) socket.playerId = trustedPlayerId;
    worldChatHub.attach(socket);
    worldChatHub.attachAdmin(socket, {
        isAdmin: target => adminSockets.has(target.id),
        audit: (message, meta, type) => addServerLog(io, 'admin', null, `Admin ${message}`, type || 'warning', { roomName: 'แชทโลก', meta })
    });

    // ========== ROOM MANAGEMENT EVENTS ==========

    // Create room
    socket.on('createRoom', function(roomData, callback) {
        (async function() {
        try {
            // รับ playerId จาก client (ถ้ามี) หรือจาก socket เก่า
            const playerId = bindSocketPlayer(socket, roomData?.playerId || socket.playerId);
            if (!playerId) {
                if (typeof callback === 'function') callback({ success: false, error: 'Not authenticated' });
                return;
            }

            await ensurePersistedPlayer(playerId);

            const refusal = whyNoNewRoom(playerId, socketAddress(socket));
            if (refusal) {
                if (typeof callback === 'function') callback({ success: false, error: refusal });
                return;
            }

            const room = roomManager.createRoom(roomData, playerId);
            detachPlayerFromOtherRooms(socket, playerId, room.roomId);
            socketRoomMap.set(socket.id, room.roomId);
            socket.join(room.roomId);
            
            // Update socket info
            socket.playerId = playerId;
            socket.roomId = room.roomId;

            // The creator was added during room creation before this socket was bound.
            // Mark them online now so room list counts are correct immediately.
            roomManager.updatePlayerSocketId(room.roomId, playerId, socket.id);
            roomManager.markPlayerActive(room.roomId, playerId);
            
            // Emit to room list
            broadcastRoomList();
            
            // Send success response
            if (typeof callback === 'function') {
                callback({ success: true, roomId: room.roomId });
            }
        } catch (error) {
            console.error('Error creating room:', error);
            if (typeof callback === 'function') {
                callback({ success: false, error: error.message });
            }
        }
        })();
    });

    // Join room
    socket.on('joinRoom', function(data, callback) {
        (async function() {
        try {
            const { roomId, password, playerId: clientPlayerId } = data || {};
            const playerId = bindSocketPlayer(socket, clientPlayerId || socket.playerId);
            
            if (!playerId) {
                if (typeof callback === 'function') callback({ success: false, error: 'Not authenticated' });
                return;
            }

            await ensurePersistedPlayer(playerId);

            const refusal = whyNoRooms(playerId);
            if (refusal) {
                if (typeof callback === 'function') callback({ success: false, error: refusal });
                return;
            }
            
            // Set socket.playerId for future use
            socket.playerId = playerId;

            const roomBeforeJoin = roomManager.getRoom(roomId);
            const alreadyInRoom = !!(roomBeforeJoin && roomBeforeJoin.players.some(p => p.playerId === playerId));
            if (roomBeforeJoin && !alreadyInRoom && shouldSiteAdminObserve(roomBeforeJoin, playerId, { requested: data?.observe === true })) {
                if (typeof callback === 'function') callback({ success:true, roomId, observer:true, url:'/admin/observe/' + encodeURIComponent(roomId) });
                return;
            }
            const bypassLock = isSiteAdminPlayer(playerId);
            if (roomBeforeJoin && !alreadyInRoom && !bypassLock) guardRoomPassword(roomBeforeJoin, password, playerId, socketAddress(socket));
            const room = roomManager.joinRoom(roomId, playerId, socket.id, password, { bypassLock });
            // Always use canonical string roomId — clients may send numeric 6-digit IDs
            const joinedRoomId = room.roomId;
            clearExplicitLeave(joinedRoomId, playerId); // กดเข้าห้องเอง — กลับเข้าได้ตามปกติ
            detachPlayerFromOtherRooms(socket, playerId, joinedRoomId);
            roomManager.markPlayerActive(joinedRoomId, playerId);
            socketRoomMap.set(socket.id, joinedRoomId);
            socket.join(joinedRoomId);
            
            // Update socket info
            socket.playerId = playerId;
            socket.roomId = joinedRoomId;
            
            // Send room data to client
            const playerInRoom = room.players.find(p => p.playerId === playerId);
            socket.emit('roomJoined', {
                room: {
                    roomId: room.roomId,
                    name: room.name,
                    players: room.players.map(p => ({
                        playerId: p.playerId,
                        playerName: p.playerName,
                        displayName: buildDisplayPlayerName(p.playerId, p.playerName),
                        color: p.color,
                        permission: p.permission,
                        isSiteAdmin: isSiteAdminPlayer(p.playerId)
                    })),
                    admin: room.admin,
                    settings: publicRoomSettings(room.settings)
                },
                player: playerInRoom
            });

            // Emit to all in room
            io.to(joinedRoomId).emit('roomUpdate', {
                ...buildRoomUpdatePayload(room)
            });

            // เข้าจากหน้ารายชื่อ: socket มี socketId แล้ว แล้ว redirect ไป /room
            // setRoom รอบหน้าจะมองว่าออนไลน์อยู่แล้วเลยไม่ยิง "เข้าห้อง" — ต้องยิงตรงนี้ตอนเข้าใหม่จริง
            if (!alreadyInRoom) {
                const joinedPlayer = playerManager.getPlayer(playerId);
                if (joinedPlayer) {
                    sendChatMessageToRoom(io, joinedRoomId, 'System', `${joinedPlayer.playerName} เข้าห้อง`, '#3498db');
                    addServerLog(io, 'join', joinedRoomId, `${joinedPlayer.playerName} เข้าห้อง`, 'info', { meta:{ playerId, playerName:joinedPlayer.playerName } });
                }
            }

            // Update room list
            broadcastRoomList();
            
            if (typeof callback === 'function') {
                callback({ success: true });
            }
        } catch (error) {
            console.error('Error joining room:', error);
            if (typeof callback === 'function') {
                callback({ success: false, error: error.message });
            }
        }
        })();
    });

    // Request room update (for re-rendering after admin change)
    safeOn(socket, 'requestRoomUpdate', function(data) {
        const room = getSocketRoom(socket);
        if (!room || (data?.roomId && data.roomId !== room.roomId)) return;
        
        // Send room update to requesting socket
        io.to(socket.id).emit('roomUpdate', {
            ...buildRoomUpdatePayload(room)
        });
    });

    safeOn(socket, 'requestChatHistory', function(data) {
        const playerId = socket.playerId || getTrustedPlayerId(socket.request);
        const roomId = data?.roomId || socket.roomId;
        if (!playerId || !roomId) return;
        const room = roomManager.getRoom(roomId);
        if (!room || !room.players.some(player => player.playerId === playerId)) return;
        io.to(socket.id).emit('chatHistory', Array.isArray(room.chatHistory) ? room.chatHistory : []);
    });

    // Check room status (เมื่อ user กลับมาจาก background)
    safeOn(socket, 'checkRoomStatus', function(data) {
        const roomId = data?.roomId || socket.roomId;
        const playerId = socket.playerId || getTrustedPlayerId(socket.request);
        if (!roomId || !playerId || (data?.playerId && data.playerId !== playerId)) {
            sayNotInRoom(socket, 'เซสชันผู้เล่นไม่ตรงกัน กรุณาเปิดห้องใหม่');
            return;
        }
        const room = roomManager.getRoom(roomId);
        
        if (!room) {
            // ห้องถูกลบไปแล้ว → ส่งกลับไป roomList
            socket.emit('roomClosed', { message: 'ห้องถูกปิดไปแล้ว' });
            return;
        }
        
        // ตรวจสอบว่า player ยังอยู่ในห้องไหม
        const playerInRoom = room.players.find(p => p.playerId === playerId);
        if (!playerInRoom) {
            // ไม่ได้อยู่ในห้องแล้ว → ส่งกลับไป roomList
            sayNotInRoom(socket, 'คุณไม่ได้อยู่ในห้องนี้แล้ว');
            return;
        }
        
        // ถ้ายังอยู่ → อัปเดต socketId และ rejoin room
        roomManager.updatePlayerSocketId(roomId, playerId, socket.id);
        roomManager.markPlayerActive(roomId, playerId);
        socket.join(roomId);
        socket.roomId = roomId;
        socket.playerId = playerId;
        
        const refreshedRoom = roomManager.getRoom(roomId);
        io.to(roomId).emit('roomUpdate', buildRoomUpdatePayload(refreshedRoom || room));

        if (refreshedRoom?.settings?.gameMode === 'werewolf') {
            emitWerewolfState(refreshedRoom, socket.id, playerId);
            syncWerewolfPhaseTimer(refreshedRoom);
        } else if (refreshedRoom?.settings?.gameMode === 'blackmarket') {
            emitBlackMarketState(refreshedRoom, socket.id, playerId);
        } else if (refreshedRoom?.settings?.gameMode === 'spyfall') {
            emitSpyfallState(refreshedRoom, socket.id, playerId);
        } else if (refreshedRoom?.settings?.gameMode === 'undercover') {
            emitUndercoverState(refreshedRoom, socket.id, playerId);
        } else if (refreshedRoom?.settings?.gameMode === 'coup') {
            emitCoupState(refreshedRoom, socket.id, playerId);
        } else if (refreshedRoom?.settings?.gameMode === 'avalon') {
            emitAvalonState(refreshedRoom, socket.id, playerId);
        } else if (refreshedRoom?.settings?.gameMode === 'liar') {
            emitLiarState(refreshedRoom, socket.id, playerId);
        } else if (isPokerMode(refreshedRoom?.settings?.gameMode)) {
            emitPokerState(refreshedRoom, socket.id, playerId);
        } else if (refreshedRoom?.settings?.gameMode === 'pokdeng') {
            pokdengRuntime.emitState(refreshedRoom, socket.id, playerId);
        } else if (refreshedRoom?.settings?.gameMode === 'codenames') {
            codenamesRuntime.emitState(refreshedRoom, socket.id, playerId);
        } else if (refreshedRoom?.settings?.gameMode === 'party') {
            partyRuntime.handlePresence(refreshedRoom);
        } else if (refreshedRoom?.settings?.gameMode === 'mystery') {
            mysteryRuntime.handlePresence(refreshedRoom, socket.id, playerId);
        } else if (diceRuntime.isMode(refreshedRoom?.settings?.gameMode)) {
            diceRuntime.emitState(refreshedRoom, socket.id, playerId);
            diceRuntime.ensureRunning(refreshedRoom);
        } else if (dummyRuntime.isMode(refreshedRoom?.settings?.gameMode)) {
            dummyRuntime.emitState(refreshedRoom, socket.id, playerId);
            dummyRuntime.ensureRunning(refreshedRoom);
        } else if (liarDiceRuntime.isMode(refreshedRoom?.settings?.gameMode)) {
            liarDiceRuntime.emitState(refreshedRoom, socket.id, playerId);
            liarDiceRuntime.ensureRunning(refreshedRoom);
        } else if (refreshedRoom?.settings?.gameMode === 'wavelength') {
            wavelengthRuntime.handlePresence(refreshedRoom);
        } else if (refreshedRoom?.settings?.gameMode === 'drawguess') {
            drawguessRuntime.emitState(refreshedRoom, socket.id, playerId);
            drawguessRuntime.emitCanvas(refreshedRoom, socket.id);
        } else if (refreshedRoom?.settings?.gameMode === 'slave') {
            slaveRuntime.emitState(refreshedRoom, socket.id, playerId);
        } else if (refreshedRoom?.settings?.gameMode === 'colorcards') {
            colorcardsRuntime.emitState(refreshedRoom, socket.id, playerId);
        } else if (refreshedRoom?.settings?.gameMode === 'setthi') {
            setthiRuntime.emitState(refreshedRoom, socket.id, playerId);
        }
    });

    socket.on('endTableSession', function(data, callback) {
        try {
            const roomId = socket.roomId;
            const playerId = socket.playerId;
            const room = roomManager.getRoom(roomId);

            if (!room) {
                throw new Error('ไม่พบห้อง');
            }

            if (!playerId || room.admin !== playerId) {
                throw new Error('มีแค่หัวหน้าห้องที่จบเกมได้');
            }

            clearWerewolfPhaseTimer(roomId);
            clearWerewolfTransitionTimer(roomId);
            clearBlackMarketPhaseTimer(roomId);
            clearSpyfallPhaseTimer(roomId);
            clearSpyfallReturnTimer(roomId);
            clearUndercoverPhaseTimer(roomId); clearUndercoverReturnTimer(roomId);
            clearCoupPhaseTimer(roomId);
            clearAvalonPhaseTimer(roomId);
            clearLiarPhaseTimer(roomId);
            clearPokerPhaseTimer(roomId);
            clearPokerBotTimer(roomId);
            pokdengRuntime.clearTimers(roomId);
            codenamesRuntime.clearTimers(roomId);
            wavelengthRuntime.clearTimers(roomId);
    partyRuntime.clearTimers(roomId);
    mysteryRuntime.clearTimers(roomId);
    diceRuntime.clearTimers(roomId);
    dummyRuntime.clearTimers(roomId);
    liarDiceRuntime.clearTimers(roomId);
            drawguessRuntime.clearTimers(roomId);
            colorcardsRuntime.clearTimers(roomId);
            slaveRuntime.clearTimers(roomId);
            setthiRuntime.clearTimers(roomId);
            clearInsiderVoteTimer(roomId);
            clearInsiderReturnTimer(roomId);
            clearFinishedReturnTimer(roomId);
            if (roomCountdowns.has(roomId)) {
                clearInterval(roomCountdowns.get(roomId));
                roomCountdowns.delete(roomId);
            }

            const wasPlaying = roomManager.isRoomGameInProgress(room);
            const endedMode = room.settings.gameMode;
            const endedName = room.name;
            const endedRound = roundMarks(room); // ต้องอ่านก่อนล้างเกม
            const { room: refreshedRoom, removedPlayers } = roomManager.endTableSession(roomId, playerId);
            refundStalePokerEscrows('หัวห้องจบโต๊ะ');
            {
                const style = getGameModeLogStyle(endedMode);
                addServerLog(io, 'game', roomId, `${style.emoji} ${style.label} หัวห้องจบโต๊ะ${wasPlaying ? ' ระหว่างเกม (จบกลางคัน)' : ''}${refreshedRoom ? '' : ' — ห้องปิด'}`, 'warning', {
                    roomName: endedName,
                    gameMode: endedMode,
                    meta: { event: wasPlaying ? 'game_abort' : 'table_end', reason: 'host_end_table', playerId, ...endedRound, removedOffline: removedPlayers.length }
                });
            }

            if (!refreshedRoom) {
                broadcastRoomList();
                if (typeof callback === 'function') {
                    callback({ success: true, roomClosed: true });
                }
                return;
            }

            const offlineCount = removedPlayers.length;
            sendChatMessageToRoom(
                io,
                roomId,
                'System',
                `หัวหน้าห้องจบเกมแล้ว${offlineCount > 0 ? ` (ลบผู้เล่นที่หลุด ${offlineCount} คน)` : ''}`,
                '#e67e22'
            );
            io.to(roomId).emit('restartGame');
            io.to(roomId).emit('roomUpdate', buildRoomUpdatePayload(refreshedRoom));
            broadcastRoomList();

            if (refreshedRoom.settings.gameMode === 'werewolf') {
                emitWerewolfRoomState(refreshedRoom);
            } else if (refreshedRoom.settings.gameMode === 'blackmarket') {
                emitBlackMarketState(refreshedRoom);
            } else if (refreshedRoom.settings.gameMode === 'spyfall') {
                emitSpyfallRoomState(refreshedRoom);
            } else if (refreshedRoom.settings.gameMode === 'undercover') {
                emitUndercoverRoomState(refreshedRoom);
            } else if (refreshedRoom.settings.gameMode === 'coup') {
                emitCoupRoomState(refreshedRoom);
            } else if (refreshedRoom.settings.gameMode === 'avalon') {
                emitAvalonRoomState(refreshedRoom);
            } else if (refreshedRoom.settings.gameMode === 'liar') {
                emitLiarRoomState(refreshedRoom);
            } else if (isPokerMode(refreshedRoom.settings.gameMode)) {
                emitPokerRoomState(refreshedRoom);
            } else if (refreshedRoom.settings.gameMode === 'pokdeng') {
                pokdengRuntime.emitRoomState(refreshedRoom);
            } else if (refreshedRoom.settings.gameMode === 'codenames') {
                codenamesRuntime.emitRoomState(refreshedRoom);
            } else if (refreshedRoom.settings.gameMode === 'party') {
                partyRuntime.emitRoomState(refreshedRoom);
            } else if (refreshedRoom.settings.gameMode === 'mystery') {
                mysteryRuntime.emitRoomState(refreshedRoom);
            } else if (diceRuntime.isMode(refreshedRoom.settings.gameMode)) {
                diceRuntime.emitRoomState(refreshedRoom);
            } else if (dummyRuntime.isMode(refreshedRoom.settings.gameMode)) {
                dummyRuntime.emitRoomState(refreshedRoom);
            } else if (liarDiceRuntime.isMode(refreshedRoom.settings.gameMode)) {
                liarDiceRuntime.emitRoomState(refreshedRoom);
            } else if (refreshedRoom.settings.gameMode === 'wavelength') {
                wavelengthRuntime.emitRoomState(refreshedRoom);
            } else if (refreshedRoom.settings.gameMode === 'drawguess') {
                drawguessRuntime.emitRoomState(refreshedRoom);
            } else if (refreshedRoom.settings.gameMode === 'slave') {
                slaveRuntime.emitRoomState(refreshedRoom);
            } else if (refreshedRoom.settings.gameMode === 'colorcards') {
                colorcardsRuntime.emitRoomState(refreshedRoom);
            } else if (refreshedRoom.settings.gameMode === 'setthi') {
                setthiRuntime.emitRoomState(refreshedRoom);
            }

            if (typeof callback === 'function') {
                callback({ success: true, removedCount: offlineCount });
            }
        } catch (error) {
            if (typeof callback === 'function') {
                callback({ success: false, error: error.message });
            }
        }
    });

    // Leave room
    safeOn(socket, 'leaveRoom', function(data, callback) {
        const playerId = bindSocketPlayer(socket, (data && data.playerId) || socket.playerId);
        
        if (!playerId) {
            if (typeof callback === 'function') callback({ success: true });
            return;
        }

        const hintedRoomId = (data && data.roomId) || socket.roomId;
        roomManager.findRoomIdsForPlayer(playerId).forEach(roomId => markExplicitLeave(roomId, playerId));
        const result = detachPlayerFromOtherRooms(socket, playerId, null, 'leave');
        socketRoomMap.delete(socket.id);
        socket.roomId = null;

        const player = playerManager.getPlayer(playerId);
        (result.updated || []).forEach(room => {
            if (player) {
                sendChatMessageToRoom(io, room.roomId, 'System', `${player.playerName} ออกจากห้อง`, '#e74c3c');
            }
        });
        // timer ของห้องที่ปิดถูกเคลียร์ใน detachPlayerFromOtherRooms แล้ว
        // (เดิมเคลียร์ hintedRoomId ด้วยแม้ห้องยังเล่นอยู่ → คนหนึ่งออก นาฬิกาทั้งห้องหยุด)
        if (hintedRoomId) clearAllRoomTimers(hintedRoomId);

        broadcastRoomList();
        
        if (typeof callback === 'function') callback({ success: true });
    });

    // Kick player
    safeOn(socket, 'kickPlayer', function(data, callback) {
        const done = typeof callback === 'function' ? callback : function() {};
        const room = getSocketRoom(socket);
        if (!isAdminSocket(room, socket)) return done({ success: false, error: 'หัวห้องเท่านั้นที่เตะได้' });
        if (data?.targetPlayerId === socket.playerId) return done({ success: false, error: 'เตะตัวเองไม่ได้' });
        done(kickFromRoom(room, data?.targetPlayerId, { by: socket.playerId, reason: 'kick', who: 'หัวห้อง' }));
    });

    // หัวห้องให้คนที่เคยเตะกลับเข้าได้
    safeOn(socket, 'allowKickedPlayer', function(data, callback) {
        const done = typeof callback === 'function' ? callback : function() {};
        const room = getSocketRoom(socket);
        const player = isAdminSocket(room, socket) ? roomManager.allowKickedPlayer(room, data?.playerId) : null;
        if (!player) return done({ success: false });
        io.to(room.roomId).emit('roomUpdate', buildRoomUpdatePayload(room));
        sendChatMessageToRoom(io, room.roomId, 'System', `${player.playerName} กลับเข้าห้องได้แล้ว`, '#2ecc71');
        done({ success: true });
    });

    // รหัสห้องกับคำที่หัวห้องตั้งเอง — ไม่ส่งไปกับ roomUpdate หัวห้องขอตอนจะแก้
    safeOn(socket, 'getRoomSecrets', function(data, callback) {
        const room = getSocketRoom(socket);
        if (typeof callback !== 'function') return;
        if (!isAdminSocket(room, socket)) return callback({ success: false });
        callback({ success: true, password: room.settings.password || '', drawguessCustomWords: room.settings.drawguessCustomWords || [] });
    });

    // Transfer admin
    socket.on('transferAdmin', function(data, callback) {
        try {
            const { newAdminPlayerId } = data;
            const roomId = socket.roomId;
            const currentAdminId = socket.playerId;
            
            if (!roomId || !currentAdminId) {
                if (typeof callback === 'function') callback({ success: false, error: 'Not in room' });
                return;
            }

            const room = roomManager.transferAdmin(roomId, currentAdminId, newAdminPlayerId);
            
            // Emit to room
            io.to(roomId).emit('roomUpdate', {
                ...buildRoomUpdatePayload(room)
            });
            if (room.settings.gameMode === 'werewolf' && roomManager.isRoomGameInProgress(room)) {
                emitWerewolfState(room); // ปุ่มหัวห้องข้ามช่วงย้ายไปหาหัวห้องคนใหม่ทันที
            }

            // เศรษฐี: สิทธิ์ /m ย้ายตามหัวห้อง — ส่ง state ใหม่ให้ทุกคน
            if (room.settings.gameMode === 'setthi') setthiRuntime.emitState(room);

            // Send chat notification
            const newAdmin = playerManager.getPlayer(newAdminPlayerId);
            sendChatMessageToRoom(io, roomId, 'System', `👑 สิทธิ์ Admin ถูกโอนให้ ${newAdmin.playerName}`, '#f39c12');
            
            // Notify all players in room about admin change
            io.to(roomId).emit('adminTransferred', { 
                message: `${newAdmin.playerName} เป็น Admin คนใหม่แล้ว`,
                newAdminId: newAdminPlayerId,
                newAdminName: newAdmin.playerName,
                oldAdminId: currentAdminId
            });

            // Update room list ให้ทุกคนเห็นว่า admin เปลี่ยน
            broadcastRoomList();
            
            if (typeof callback === 'function') {
                callback({ success: true });
            }
        } catch (error) {
            console.error('Error transferring admin:', error);
            if (typeof callback === 'function') {
                callback({ success: false, error: error.message });
            }
        }
    });

    // Update room settings
    socket.on('updateRoom', function(data, callback) {
        try {
            const roomId = socket.roomId;
            const adminPlayerId = socket.playerId;
            
            if (!roomId || !adminPlayerId) {
                if (typeof callback === 'function') callback({ success: false, error: 'Not in room' });
                return;
            }

            const room = roomManager.updateRoom(roomId, adminPlayerId, data);
            
            // Emit to room
            io.to(roomId).emit('roomUpdate', {
                ...buildRoomUpdatePayload(room)
            });

            // Send chat notification
            sendChatMessageToRoom(io, roomId, 'System', 'การตั้งค่าห้องถูกอัปเดต', '#2ecc71');
            
            // Update room list
            broadcastRoomList();
            
            if (typeof callback === 'function') {
                // ห้ามส่ง room ทั้งก้อน — มี gameState (คำลับ/บทของทุกคน) หัวห้องกดแก้ห้องกลางเกมแล้วส่องได้
                callback({ success: true, room: buildRoomUpdatePayload(room) });
            }
        } catch (error) {
            console.error('Error updating room:', error);
            if (typeof callback === 'function') {
                callback({ success: false, error: error.message });
            }
        }
    });
    
    // เปลี่ยนเกมในห้องเดิม (หัวห้อง) — หน้าห้องรอของทุกคนรีโหลดเองเมื่อ roomUpdate บอกว่าเกมไม่ตรงกับหน้าที่เปิดอยู่
    safeOn(socket, 'changeRoomGame', function(data, callback) {
        const done = typeof callback === 'function' ? callback : function() {};
        const room = getSocketRoom(socket);
        if (!room) return done({ success: false, error: 'ไม่พบห้อง' });
        try {
            if (room.settings.gameMode === data?.gameMode) return done({ success: true, unchanged: true });
            if (!isAdminSocket(room, socket)) throw new Error('หัวห้องเท่านั้นที่เปลี่ยนเกมได้');
            if (isAddingBots(room.roomId)) throw new Error('กำลังเพิ่มบอทอยู่ รอสักครู่');
            // จบรอบแล้วแต่ยังไม่จบแมตช์ (สายลับระหว่างรอบ / สลาฟรอแมตช์ต่อ) = ยังเล่นกันอยู่
            if (roomManager.isRoomGameFinished(room) && !tableGameOver(room)) throw new Error('เกมกำลังเล่นอยู่ จบก่อนแล้วค่อยเปลี่ยน');
            roomManager.assertCanChangeRoomGame(room.roomId, socket.playerId, data?.gameMode);
            // ยังมีคนค้างหน้าจบเกมเก่า → ปิดโต๊ะตามทางปกติก่อน (บันทึกผล + พากลับห้องรอ)
            if (roomManager.isRoomGameFinished(room)) returnEndedTableToLobby(room);
            clearRoomTimersNow(room.roomId);
            roomManager.changeRoomGame(room.roomId, socket.playerId, data?.gameMode);
        } catch (error) {
            return done({ success: false, error: error.message });
        }
        io.to(room.roomId).emit('roomUpdate', buildRoomUpdatePayload(room));
        sendChatMessageToRoom(io, room.roomId, 'System', `🔁 เปลี่ยนเกมเป็น ${getGameEngine(room.settings.gameMode).label}`, '#f5c86b');
        broadcastRoomList();
        done({ success: true });
    });

    // Quick toggle dual traitor mode
    socket.on('toggleDualTraitorMode', function(data) {
        try {
            const roomId = socket.roomId;
            const adminPlayerId = socket.playerId;
            const enabled = data?.enabled === true;
            
            if (!roomId || !adminPlayerId) return;
            
            const room = roomManager.getRoom(roomId);
            if (!room) return;
            
            // Check if player is admin
            if (room.admin !== adminPlayerId) return;
            
            // Check player count
            if (enabled && room.players.length < 5) return;
            
            // Update setting
            room.settings.dualTraitorMode = enabled;
            
            // Emit to room
            io.to(roomId).emit('roomUpdate', {
                ...buildRoomUpdatePayload(room)
            });

            // Send chat notification
            const modeText = enabled ? '🔴🔴 เปิดโหมด 2 คนแอบรู้คำ!' : '🔴 ปิดโหมด 2 คนแอบรู้คำ (ใช้โหมดปกติ)';
            sendChatMessageToRoom(io, roomId, 'System', modeText, '#e74c3c');
            
            // Update room list for all clients
            broadcastRoomList();
            
            console.log(`[toggleDualTraitorMode] Room ${roomId}: ${enabled ? 'enabled' : 'disabled'}`);
        } catch (error) {
            console.error('Error toggling dual traitor mode:', error);
        }
    });

    // Get room list
    safeOn(socket, 'getRoomList', function(callback) {
        const rooms = roomManager.getAllRooms();
        if (typeof callback === 'function') {
            callback({ success: true, rooms: rooms });
        }
    });

    // ==================== ADMIN SOCKET AUTHENTICATION ====================
    
    // Admin: Authenticate socket ด้วย token (ต้องเรียกก่อนใช้ admin functions อื่นๆ)
    socket.on('admin_authenticate', function(data, callback) {
        try {
            const { token } = data;
            
            // ตรวจสอบ token
            if (token && adminTokens.has(token)) {
                const tokenData = adminTokens.get(token);
                
                // อนุญาตให้ reuse token ภายในอายุ 60 วินาที เพื่อให้ reconnect แล้ว dashboard ไม่หลุดง่าย
                if ((Date.now() - tokenData.createdAt) < 60000) {
                    adminSockets.add(socket.id);
                    console.log(`[Admin] Socket ${socket.id} authenticated as admin via token`);
                    if (typeof callback === 'function') {
                        callback({ success: true });
                    }
                } else {
                    console.log(`[Admin] Token expired from socket ${socket.id}`);
                    if (typeof callback === 'function') {
                        callback({ success: false, error: 'Token หมดอายุ กรุณา refresh หน้า' });
                    }
                }
            } else {
                console.log(`[Admin] Invalid token from socket ${socket.id}`);
                if (typeof callback === 'function') {
                    callback({ success: false, error: 'Token ไม่ถูกต้อง' });
                }
            }
        } catch (error) {
            if (typeof callback === 'function') {
                callback({ success: false, error: error.message });
            }
        }
    });

    // Helper function: ตรวจสอบว่า socket เป็น admin หรือไม่
    function isAdminAuthenticated(socketId) {
        return adminSockets.has(socketId);
    }

    async function observerAuthorized() {
        if (isSiteAdminPlayer(socket.playerId) || isAdminAuthenticated(socket.id)) return true;
        const session = socket.request.session;
        if (!session?.reload) return false;
        return new Promise(resolve => session.reload(error => resolve(!error && !!session.isAdmin)));
    }
    safeOn(socket, 'admin_observeRoom', async (data, callback) => {
        const done = typeof callback === 'function' ? callback : () => {};
        if (!await observerAuthorized()) {
            if (socket.observerRoomId) socket.leave(socket.observerRoomId);
            socket.observerRoomId = null;
            return done({ success:false, error:'เฉพาะแอดมินเว็บ' });
        }
        const room = roomManager.getRoom(data?.roomId);
        if (!room) return done({ success:false, error:'ไม่พบห้อง' });
        // Observers use their own sockets and never enter player/presence maps.
        if (socket.roomId) return done({ success:false, error:'เปิดโหมด Ghost ในแท็บใหม่' });
        // คนที่นั่งเล่นอยู่ในห้องนี้ห้ามเปิด god view ของเกมตัวเอง (กันแอบดูบทบาทคนอื่น)
        if (socket.playerId && room.players.some(p => p.playerId === socket.playerId)) {
            return done({ success:false, error:'คุณนั่งเล่นอยู่ในห้องนี้ — ออกจากห้องก่อนถึงจะดูแบบ Ghost ได้' });
        }
        socket.observerSessionId = socket.request.session?.id || null;
        if (socket.observerRoomId && socket.observerRoomId !== room.roomId) socket.leave(socket.observerRoomId);
        socket.observerRoomId = room.roomId;
        socket.join(room.roomId);
        const s = room.gameState || {};
        const snapshot = buildAdminObserverSnapshot(room);
        socket.observerLastJson = JSON.stringify({ ...snapshot, at:0 });
        done({ success:true, room:buildRoomUpdatePayload(room), chat:room.chatHistory || [], snapshot,
            game:{ phase:s.phase || s.status, round:s.round || null,
                history:Array.isArray(s.history) ? s.history.filter(item=>typeof item==='string').slice(-20) : [] },
            slave:room.settings.gameMode === 'slave' && s.seats?.length ? slaveRuntime.buildPayload(room, '__admin_observer__') : null });
    });
    safeOn(socket, 'admin_observerMessage', async (data, callback) => {
        const done = typeof callback === 'function' ? callback : () => {};
        if (!await observerAuthorized()) return done({ success:false, error:'เฉพาะแอดมินเว็บ' });
        const room = roomManager.getRoom(socket.observerRoomId);
        if (!room || data?.roomId !== room.roomId) return done({ success:false, error:'เปิดห้องแบบ Ghost ก่อน' });
        const message = typeof data.message === 'string' ? data.message.trim() : '';
        if (!message || message.length > 500) return done({ success:false, error:'พิมพ์ข้อความ 1–500 ตัวอักษร' });
        if (Date.now() - (socket.observerMessageAt || 0) < 800) return done({ success:false, error:'รอสักครู่ก่อนส่งอีกครั้ง' });
        socket.observerMessageAt = Date.now();
        if (message.toLowerCase() === '/m') {
            if (room.settings.gameMode !== 'slave' || !room.gameState.seats?.length) return done({ success:false, error:'/m ใช้หลังแจกไพ่สลาฟ' });
            slaveDebug.run(room, socket.playerId, 'inspect');
            slaveRuntime.emitRoomState(room);
            addServerLog(io, 'admin', room.roomId, 'Admin Ghost /m inspect', 'warning', { gameMode:'slave' });
            return done({ success:true, debug:slaveDebug.snapshot(room) });
        }
        const player = playerManager.getPlayer(socket.playerId);
        const safe = gameSettingsManager.filterProfanity(message.replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c])));
        sendChatMessageToRoom(io, room.roomId, (player?.playerName || 'Admin') + ' [Ghost Admin]', safe, player?.color || '#f5c86b', null, socket.playerId || null);
        addServerLog(io, 'admin', room.roomId, 'Admin Ghost ส่งข้อความในห้อง', 'info', { meta:{ event:'admin_observer_message' } });
        done({ success:true });
    });

    // แอดมินสั่งอะไรที่เปลี่ยนข้อมูล → ตาราง/ตัวเลขต้องเห็นผลทันที ไม่รอ cache หมดอายุ
    const ADMIN_READ_EVENTS = new Set(['admin_authenticate', 'admin_getData', 'admin_getSummary', 'admin_getPlayers', 'admin_getSiteAdmins',
        'admin_getRooms', 'admin_getBanned', 'admin_getStats', 'admin_getPlayerStat', 'admin_searchPlayers', 'admin_getLogs',
        'admin_getRoomDetails', 'admin_getGameSettings', 'admin_getWords', 'admin_seasonPreview', 'admin_getRecoveryCode',
        'admin_worldChatGet', 'admin_worldChatTest']);
    socket.use((packet, next) => {
        const eventName = packet[0];
        if (typeof eventName === 'string' && eventName.startsWith('admin_') && !ADMIN_READ_EVENTS.has(eventName) && adminSockets.has(socket.id)) {
            invalidateAdminSnapshot();
            // ล้างอีกรอบตอนตอบกลับ (handler async อาจแก้ข้อมูลเสร็จทีหลัง) — หน้าเว็บโหลดใหม่หลังได้คำตอบเสมอ
            const last = packet[packet.length - 1];
            if (typeof last === 'function') {
                packet[packet.length - 1] = (...args) => {
                    invalidateAdminSnapshot();
                    last(...args);
                };
            }
        }
        next();
    });

    // จดทุกอย่างที่แอดมินทำ (แท็บ Logs → แอดมิน) — เดิมหลาย action ไม่จดเลย
    function adminAudit(message, meta = {}, roomId = null, type = 'warning') {
        const room = roomId ? roomManager.getRoom(roomId) : null;
        addServerLog(io, 'admin', roomId, `Admin ${message}`, type, {
            roomName: meta.roomName || room?.name,
            gameMode: meta.gameMode || room?.settings?.gameMode || null,
            meta: { ...meta, roomName: undefined, gameMode: undefined }
        });
    }

    // Admin: Get all data for dashboard
    socket.on('admin_getData', function(callback) {
        try {
            // ตรวจสอบสิทธิ์ admin
            if (!isAdminAuthenticated(socket.id)) {
                if (typeof callback === 'function') {
                    callback({ success: false, error: 'Unauthorized - กรุณา login ก่อน' });
                }
                return;
            }
            
            // (รูปแบบเดิม — หน้าแอดมินใหม่ไม่ได้ใช้แล้ว เก็บไว้ให้สคริปต์/เทสเก่า) ใช้ snapshot เดียวกับแท็บต่างๆ
            const snapshot = getAdminSnapshot({ fresh: true });
            const adminPlayersData = snapshot.playersData;
            const roomsWithPlayers = snapshot.rooms;
            const playerStats = snapshot.playerStats;

            if (typeof callback === 'function') {
                callback({
                    success: true,
                    players: adminPlayersData.annotatedPlayers,
                    siteAdmins: adminPlayersData.siteAdmins,
                    rooms: roomsWithPlayers,
                    playerStats: playerStats,
                    bannedPlayers: snapshot.bannedPlayers,
                    playerSummary: adminPlayersData.summary,
                    cleanupCandidates: adminPlayersData.cleanupCandidates
                });
            }
        } catch (error) {
            console.error('Error getting admin data:', error);
            if (typeof callback === 'function') {
                callback({ success: false, error: error.message });
            }
        }
    });

    // ---------- หลังบ้านแบบโหลดทีละแท็บ/ทีละหน้า (แทน admin_getData ก้อนใหญ่) ----------
    function adminHandler(eventName, produce) {
        socket.on(eventName, async function(data, callback) {
            const done = typeof data === 'function' ? data : callback;
            if (typeof done !== 'function') return;
            if (!isAdminAuthenticated(socket.id)) {
                done({ success: false, error: 'Unauthorized - กรุณา login ก่อน' });
                return;
            }
            try {
                done({ success: true, ...(await produce(data && typeof data === 'object' ? data : {})) });
            } catch (error) {
                console.error(`[${eventName}]`, error);
                done({ success: false, error: error.message });
            }
        });
    }

    adminHandler('admin_getSummary', () => ({ summary: getAdminSnapshot().summary }));
    adminHandler('admin_getPlayers', query => adminQueries.queryPlayers(getAdminSnapshot().playersData.annotatedPlayers, query));
    adminHandler('admin_getSiteAdmins', () => ({ siteAdmins: getAdminSnapshot().playersData.siteAdmins.map(adminQueries.projectPlayer) }));
    adminHandler('admin_getRooms', query => adminQueries.queryRooms(getAdminSnapshot().rooms, query));
    adminHandler('admin_getBanned', () => ({ bannedPlayers: getAdminSnapshot().bannedPlayers }));
    adminHandler('admin_getStats', query => adminQueries.queryStats(getAdminSnapshot().playerStats, query));
    // แก้สถิติรายคน — ดึงเต็มเฉพาะคนที่กดแก้
    adminHandler('admin_getPlayerStat', query => {
        const playerId = String(query.playerId || '');
        const stat = statsManager.getStats(playerId);
        return { stat: stat ? { ...stat, playerName: resolveDisplayPlayerName(playerId, stat.playerName) } : null };
    });
    // เลือกผู้เล่นมาตั้ง site admin — ค้นทีละน้อย ไม่ส่งรายชื่อทั้งเว็บ
    adminHandler('admin_searchPlayers', query => {
        const text = String(query.search || '').trim().toLowerCase();
        const limit = Math.max(1, Math.min(300, Number(query.limit) || 100));
        const rows = getAdminSnapshot().playersData.annotatedPlayers
            .filter(player => !(query.excludeSiteAdmins && player.isSiteAdmin))
            .filter(player => !text || `${player.playerName || ''} ${player.playerId}`.toLowerCase().includes(text))
            .sort((a, b) => new Date(b.lastSeen || 0) - new Date(a.lastSeen || 0))
            .slice(0, limit)
            .map(player => ({ playerId: player.playerId, playerName: player.playerName, displayName: player.displayName, lastSeen: player.lastSeen }));
        return { players: rows };
    });

    // Admin: Get server logs — กรอง/แบ่งหน้าฝั่ง server จากที่เก็บจริง (Mongo หรือไฟล์)
    // { cat, mode, q, roomId, before, limit } · รองรับรูปแบบเก่า { filter, gameMode, limit }
    socket.on('admin_getLogs', async function(data, callback) {
        const done = typeof data === 'function' ? data : callback;
        try {
            if (!isAdminAuthenticated(socket.id)) {
                if (typeof done === 'function') done({ success: false, error: 'Unauthorized' });
                return;
            }
            const result = await serverLogStore.query(data && typeof data === 'object' ? data : {});
            if (typeof done === 'function') {
                done({ success: true, ...result, retention: serverLogStore.retention() });
            }
        } catch (error) {
            console.error('[admin_getLogs]', error);
            if (typeof done === 'function') done({ success: false, error: error.message });
        }
    });

    // Admin: Clear server logs (ลบจากที่เก็บจริงด้วย ไม่ใช่แค่ memory)
    socket.on('admin_clearLogs', async function(callback) {
        try {
            if (!isAdminAuthenticated(socket.id)) {
                if (typeof callback === 'function') callback({ success: false, error: 'Unauthorized' });
                return;
            }
            await serverLogStore.clear();
            addServerLog(io, 'admin', null, 'Logs ถูกล้างโดย Admin', 'warning', { meta: { event: 'logs_cleared' } });
            if (typeof callback === 'function') callback({ success: true });
        } catch (error) {
            if (typeof callback === 'function') callback({ success: false, error: error.message });
        }
    });

    // Admin: Ban player
    socket.on('admin_banPlayer', function(data, callback) {
        try {
            console.log(`[Admin Ban] Attempt from socket ${socket.id}, isAuthenticated: ${isAdminAuthenticated(socket.id)}`);
            
            // ตรวจสอบสิทธิ์ admin
            if (!isAdminAuthenticated(socket.id)) {
                console.log(`[Admin Ban] REJECTED - socket ${socket.id} is not authenticated`);
                if (typeof callback === 'function') {
                    callback({ success: false, error: 'Unauthorized - กรุณา login ก่อน' });
                }
                return;
            }
            
            const { playerId, reason, durationHours } = data;
            const player = playerManager.getPlayer(playerId);
            if (!player) {
                return callback({ success: false, error: 'ไม่พบผู้เล่น' });
            }
            
            // แบนผู้เล่น พร้อมระยะเวลา
            playerManager.banPlayer(playerId, player.playerName, reason || 'ไม่ระบุเหตุผล', 'Admin', durationHours);
            adminAudit(`แบน ${player.playerName} (${durationHours ? durationHours + ' ชม.' : 'ถาวร'}) — ${reason || 'ไม่ระบุเหตุผล'}`, { event: 'admin_ban', playerId, durationHours: durationHours || null });
            worldChatHub.notifyPlayerStatus(playerId);
            
            // สร้างข้อความแจ้งเตือน
            const durationText = durationHours === null ? 'ถาวร' : `${durationHours} ชั่วโมง`;
            const banMessage = `คุณถูกแบนโดยผู้ดูแลระบบ\nเหตุผล: ${reason}\nระยะเวลา: ${durationText}`;
            
            // ปิดทุกแท็บของเขา (หน้าเว็บพาไปหน้า /banned) แล้วเอาออกจากทุกห้อง
            disconnectPlayer(playerId, 'banned', { reason, durationHours, message: banMessage });
            detachPlayerFromOtherRooms(null, playerId, null, 'ban');
            broadcastRoomList();

            callback({ success: true });
        } catch (error) {
            console.error('Error banning player:', error);
            callback({ success: false, error: error.message });
        }
    });

    // Admin: Unban player
    socket.on('admin_unbanPlayer', function(data, callback) {
        try {
            // ตรวจสอบสิทธิ์ admin
            if (!isAdminAuthenticated(socket.id)) {
                if (typeof callback === 'function') {
                    callback({ success: false, error: 'Unauthorized - กรุณา login ก่อน' });
                }
                return;
            }
            
            const { playerId } = data;
            playerManager.unbanPlayer(playerId);
            worldChatHub.notifyPlayerStatus(playerId);
            adminAudit(`ปลดแบน ${resolveDisplayPlayerName(playerId, playerId)}`, { event: 'admin_unban', playerId }, null, 'info');
            callback({ success: true });
        } catch (error) {
            console.error('Error unbanning player:', error);
            callback({ success: false, error: error.message });
        }
    });

    // Admin: Edit player name
    socket.on('admin_editPlayerName', async function(data, callback) {
        try {
            // ตรวจสอบสิทธิ์ admin
            if (!isAdminAuthenticated(socket.id)) {
                if (typeof callback === 'function') {
                    callback({ success: false, error: 'Unauthorized - กรุณา login ก่อน' });
                }
                return;
            }
            
            const { playerId, newName } = data;
            const updateResult = await playerManager.adminUpdatePlayerName(playerId, newName);
            roomManager.syncPlayerProfile(playerId, { playerName: updateResult.newName });
            adminAudit(`เปลี่ยนชื่อผู้เล่นเป็น ${updateResult.newName}`, { event: 'admin_rename', playerId }, null, 'info');
            statsManager.updatePlayerNameInStats(playerId, updateResult.newName);
            callback({ success: true });
        } catch (error) {
            console.error('Error editing player name:', error);
            callback({ success: false, error: error.message });
        }
    });

    socket.on('admin_setSiteAdmin', async function(data, callback) {
        try {
            if (!isAdminAuthenticated(socket.id)) {
                if (typeof callback === 'function') {
                    callback({ success: false, error: 'Unauthorized - กรุณา login ก่อน' });
                }
                return;
            }

            const { playerId, isSiteAdmin } = data || {};
            const updatedPlayer = await playerManager.setSiteAdmin(playerId, isSiteAdmin);
            adminAudit(`${isSiteAdmin ? 'ตั้ง' : 'ถอด'} site admin: ${updatedPlayer?.playerName || playerId}`, { event: 'admin_set_site_admin', playerId, isSiteAdmin: Boolean(isSiteAdmin) });
            emitRoomUpdatesForPlayer(playerId);
            broadcastRoomList();
            callback({ success: true, player: updatedPlayer });
        } catch (error) {
            console.error('Error updating site admin:', error);
            callback({ success: false, error: error.message });
        }
    });

    // Admin: รหัสกู้บัญชีของผู้เล่น (ช่วยผู้เล่นที่ล้างเครื่อง / ย้ายเครื่อง site admin)
    socket.on('admin_getRecoveryCode', async function(data, callback) {
        if (typeof callback !== 'function') return;
        if (!isAdminAuthenticated(socket.id)) {
            return callback({ success: false, error: 'Unauthorized - กรุณา login ก่อน' });
        }
        const playerId = String(data?.playerId || '');
        if (!playerManager.getPlayer(playerId)) {
            return callback({ success: false, error: 'ไม่พบผู้เล่น' });
        }
        // ไม่จดรหัสลง log — จดแค่ว่ามีการขอดู
        adminAudit(`ขอดูลิงก์กู้บัญชีของ ${resolveDisplayPlayerName(playerId, playerId)}`, { event: 'admin_recovery_code', playerId });
        callback({ success: true, recoveryCode: await playerManager.ensureRecoveryCode(playerId) });
    });

    // Admin: รหัสของผู้เล่นหลุด → รหัสใหม่ และทุกเครื่องของบัญชีนั้นออกจากระบบ
    socket.on('admin_newRecoveryCode', async function(data, callback) {
        if (typeof callback !== 'function') return;
        if (!isAdminAuthenticated(socket.id)) {
            return callback({ success: false, error: 'Unauthorized - กรุณา login ก่อน' });
        }
        const playerId = String(data?.playerId || '');
        if (!playerManager.getPlayer(playerId)) {
            return callback({ success: false, error: 'ไม่พบผู้เล่น' });
        }
        try {
            const recoveryCode = await signOutEverywhere(playerId);
            adminAudit(`ออกรหัสกู้บัญชีใหม่ให้ ${resolveDisplayPlayerName(playerId, playerId)} และให้ออกจากระบบทุกเครื่อง`, { event: 'admin_new_recovery_code', playerId });
            callback({ success: true, recoveryCode });
        } catch (error) {
            console.error('[identity] admin new code failed:', error.message);
            callback({ success: false, error: 'บันทึกรหัสใหม่ไม่สำเร็จ รหัสเดิมยังใช้ได้ ลองใหม่อีกครั้ง' });
        }
    });

    socket.on('admin_createSiteAdmin', async function(data, callback) {
        try {
            if (!isAdminAuthenticated(socket.id)) {
                if (typeof callback === 'function') {
                    callback({ success: false, error: 'Unauthorized - กรุณา login ก่อน' });
                }
                return;
            }

            const { playerName } = data || {};
            const createdPlayer = await playerManager.createSiteAdmin(playerName);
            adminAudit(`สร้างบัญชี site admin ${createdPlayer.playerName}`, { event: 'admin_create_site_admin', playerId: createdPlayer.playerId });
            broadcastRoomList();
            callback({
                success: true,
                player: createdPlayer,
                recoveryCode: await playerManager.ensureRecoveryCode(createdPlayer.playerId)
            });
        } catch (error) {
            console.error('Error creating site admin:', error);
            callback({ success: false, error: error.message });
        }
    });

    // Admin: Delete player
    socket.on('admin_deletePlayer', async function(data, callback) {
        try {
            // ตรวจสอบสิทธิ์ admin
            if (!isAdminAuthenticated(socket.id)) {
                if (typeof callback === 'function') {
                    callback({ success: false, error: 'Unauthorized - กรุณา login ก่อน' });
                }
                return;
            }
            
            const { deletedCount, removed } = await deletePlayers([data?.playerId]);
            if (!deletedCount) return callback({ success: false, error: 'ไม่พบผู้เล่นคนนี้ อาจถูกลบไปแล้ว' });
            // บันทึกว่าลบอะไรไปบ้าง แต่ไม่บอกว่าใคร
            adminAudit(`ลบผู้เล่น 1 คน (${removed.join(' · ')})`, { event: 'admin_delete_player', count: 1 });
            callback({ success: true, removed });
        } catch (error) {
            console.error('Error deleting player:', error);
            callback({ success: false, error: error.message });
        }
    });

    // Admin: Bulk delete players
    socket.on('admin_bulkDeletePlayers', async function(data, callback) {
        try {
            // ตรวจสอบสิทธิ์ admin
            if (!isAdminAuthenticated(socket.id)) {
                if (typeof callback === 'function') {
                    callback({ success: false, error: 'Unauthorized - กรุณา login ก่อน' });
                }
                return;
            }
            
            const { playerIds } = data;
            if (!playerIds || !Array.isArray(playerIds)) {
                return callback({ success: false, error: 'ไม่มี playerIds' });
            }
            
            const { deletedCount, removed } = await deletePlayers(playerIds);
            adminAudit(`ลบผู้เล่น ${deletedCount} คน (${removed.join(' · ')})`, { event: 'admin_bulk_delete_players', count: deletedCount });
            callback({ success: true, deletedCount, removed });
        } catch (error) {
            console.error('Error bulk deleting players:', error);
            callback({ success: false, error: error.message });
        }
    });

    // Admin: Delete all players
    socket.on('admin_deleteAllPlayers', async function(data, callback) {
        try {
            // ตรวจสอบสิทธิ์ admin
            if (!isAdminAuthenticated(socket.id)) {
                if (typeof callback === 'function') {
                    callback({ success: false, error: 'Unauthorized - กรุณา login ก่อน' });
                }
                return;
            }
            
            const { deletedCount, removed } = await deletePlayers(playerManager.getAllPlayers().map(player => player.playerId));
            adminAudit(`ลบผู้เล่น ${deletedCount} คน (${removed.join(' · ')})`, { event: 'admin_bulk_delete_players', count: deletedCount });
            callback({ success: true, deletedCount, removed });
        } catch (error) {
            console.error('Error deleting all players:', error);
            callback({ success: false, error: error.message });
        }
    });

    // Admin: Close room
    socket.on('admin_closeRoom', function(data, callback) {
        try {
            // ตรวจสอบสิทธิ์ admin
            if (!isAdminAuthenticated(socket.id)) {
                if (typeof callback === 'function') {
                    callback({ success: false, error: 'Unauthorized - กรุณา login ก่อน' });
                }
                return;
            }
            
            const { roomId } = data;
            const room = roomManager.getRoom(roomId);
            
            if (!room) {
                return callback({ success: false, error: 'ไม่พบห้อง' });
            }
            
            // Kick all players
            room.players.forEach(player => {
                if (player.socketId) {
                    io.to(player.socketId).emit('kicked', { reason: 'ห้องถูกปิดโดยผู้ดูแลระบบ' });
                }
            });
            
            adminAudit(`ปิดห้อง "${room.name}" (${room.players.length} คน${roomManager.isRoomGameInProgress(room) ? ', กำลังเล่นอยู่' : ''})`,
                { event: 'admin_close_room', wasPlaying: roomManager.isRoomGameInProgress(room) }, roomId);
            roomManager.forceCloseRoom(roomId);
            refundStalePokerEscrows('แอดมินปิดห้อง');
            broadcastRoomList();
            
            callback({ success: true });
        } catch (error) {
            console.error('Error closing room:', error);
            callback({ success: false, error: error.message });
        }
    });

    // Admin: Unlock room
    socket.on('admin_unlockRoom', function(data, callback) {
        try {
            // ตรวจสอบสิทธิ์ admin
            if (!isAdminAuthenticated(socket.id)) {
                if (typeof callback === 'function') {
                    callback({ success: false, error: 'Unauthorized - กรุณา login ก่อน' });
                }
                return;
            }
            
            const { roomId } = data;
            roomManager.unlockRoom(roomId);
            adminAudit('ปลดล็อกห้อง', { event: 'admin_unlock_room' }, roomId, 'info');
            broadcastRoomList();
            callback({ success: true });
        } catch (error) {
            console.error('Error unlocking room:', error);
            callback({ success: false, error: error.message });
        }
    });

    // Admin: Reset room game
    socket.on('admin_resetRoom', function(data, callback) {
        try {
            // ตรวจสอบสิทธิ์ admin
            if (!isAdminAuthenticated(socket.id)) {
                if (typeof callback === 'function') {
                    callback({ success: false, error: 'Unauthorized - กรุณา login ก่อน' });
                }
                return;
            }
            
            const { roomId } = data;
            const room = roomManager.getRoom(roomId);
            
            if (!room) {
                return callback({ success: false, error: 'ไม่พบห้อง' });
            }
            
            // Stop countdown if running
            if (roomCountdowns.has(roomId)) {
                clearInterval(roomCountdowns.get(roomId));
                roomCountdowns.delete(roomId);
            }
            
            adminAudit(`รีเซ็ตเกมในห้อง "${room.name}"${roomManager.isRoomGameInProgress(room) ? ' (เกมกำลังเล่นอยู่ — จบกลางคัน)' : ''}`,
                { event: 'admin_reset_room', wasPlaying: roomManager.isRoomGameInProgress(room) }, roomId);
            // Reset game state
            roomManager.resetRoomGame(roomId);
            
            // Notify all players in room
            io.to(roomId).emit('restartGame');
            broadcastRoomList();
            
            callback({ success: true });
        } catch (error) {
            console.error('Error resetting room:', error);
            callback({ success: false, error: error.message });
        }
    });

    // Admin: Reset player stats
    socket.on('admin_resetPlayerStats', async function(data, callback) {
        try {
            // ตรวจสอบสิทธิ์ admin
            if (!isAdminAuthenticated(socket.id)) {
                if (typeof callback === 'function') {
                    callback({ success: false, error: 'Unauthorized - กรุณา login ก่อน' });
                }
                return;
            }
            
            const { playerId } = data;
            await statsManager.resetPlayerStats(playerId);
            adminAudit(`รีเซ็ตสถิติของ ${resolveDisplayPlayerName(playerId, playerId)}`, { event: 'admin_reset_stats', playerId });
            callback({ success: true });
        } catch (error) {
            console.error('Error resetting player stats:', error);
            callback({ success: false, error: error.message });
        }
    });

    // Admin: Edit player stats (เทพ!)
    socket.on('admin_editPlayerStats', async function(data, callback) {
        try {
            if (!isAdminAuthenticated(socket.id)) {
                if (typeof callback === 'function') {
                    callback({ success: false, error: 'Unauthorized - กรุณา login ก่อน' });
                }
                return;
            }
            
            const { playerId, playerName, totalGames, wins, losses, roleStats, modeStats } = data;
            await statsManager.editPlayerStats(playerId, {
                playerName,
                totalGames,
                wins,
                losses,
                roleStats,
                modeStats
            });
            addServerLog(io, 'admin', null, `Admin แก้ไขสถิติ ${playerName}: ${wins}W/${losses}L`, 'warning');
            callback({ success: true });
        } catch (error) {
            console.error('Error editing player stats:', error);
            callback({ success: false, error: error.message });
        }
    });

    // Admin: Clear all player stats
    socket.on('admin_clearAllStats', async function(callback) {
        try {
            if (!isAdminAuthenticated(socket.id)) {
                if (typeof callback === 'function') {
                    callback({ success: false, error: 'Unauthorized - กรุณา login ก่อน' });
                }
                return;
            }
            
            const count = await statsManager.clearAllStats();
            addServerLog(io, 'admin', null, `Admin ล้างสถิติทั้งหมด (${count} รายการ)`, 'warning');
            callback({ success: true, count });
        } catch (error) {
            console.error('Error clearing all stats:', error);
            callback({ success: false, error: error.message });
        }
    });

    // Admin: สรุปสถานะ season ปัจจุบัน (ใช้ยืนยันก่อนกดรีแรงค์)
    socket.on('admin_seasonPreview', function(callback) {
        if (typeof callback !== 'function') {
            return;
        }

        try {
            if (!isAdminAuthenticated(socket.id)) {
                callback({ success: false, error: 'Unauthorized - กรุณา login ก่อน' });
                return;
            }

            const preview = seasonManager.getSeasonResetPreview();
            const topThree = statsManager.getLeaderboard(3);
            callback({ success: true, ...preview, topThree });
        } catch (error) {
            console.error('Error building season preview:', error);
            callback({ success: false, error: error.message });
        }
    });

    // Admin: ใส่ season ย้อนหลังด้วยมือ (กู้ Season 1 ที่ archive หายไปกับดิสก์ Render)
    // entries: [{playerName, wins, totalGames}] — เลขซ้ำ = ทับของเดิม แก้ซ้ำได้
    socket.on('admin_importSeason', async function(data, callback) {
        if (typeof callback !== 'function') {
            return;
        }

        try {
            if (!isAdminAuthenticated(socket.id)) {
                callback({ success: false, error: 'Unauthorized - กรุณา login ก่อน' });
                return;
            }

            const payload = typeof data === 'object' && data !== null ? data : {};
            const result = await seasonManager.importArchivedSeason({
                number: payload.number,
                name: payload.name,
                endedAt: payload.endedAt,
                entries: payload.entries
            }, {
                setCurrentNumber: payload.setCurrentNumber
            });

            addServerLog(io, 'admin', null,
                `Admin นำเข้า ${result.archived.name} ย้อนหลัง (${result.archived.entries.length} คน) — season ปัจจุบัน: ${result.current.name}`,
                'warning');
            callback({ success: true, archived: {
                number: result.archived.number,
                name: result.archived.name,
                totalPlayers: result.archived.totalPlayers
            }, current: result.current });
        } catch (error) {
            console.error('Error importing season:', error);
            callback({ success: false, error: error.message });
        }
    });

    // Admin: ปิด season ปัจจุบัน เก็บอันดับเป็นประวัติ แล้วรีเซ็ตสถิติทุกคน
    socket.on('admin_resetSeason', async function(data, callback) {
        const done = typeof callback === 'function' ? callback : (typeof data === 'function' ? data : function() {});
        const payload = typeof data === 'object' && data !== null ? data : {};

        try {
            if (!isAdminAuthenticated(socket.id)) {
                done({ success: false, error: 'Unauthorized - กรุณา login ก่อน' });
                return;
            }

            // กันกดพลาด: ต้องพิมพ์ชื่อ season ที่กำลังจะปิดให้ตรง
            const currentSeason = seasonManager.getCurrentSeason();
            const typedName = typeof payload.confirmName === 'string' ? payload.confirmName.trim() : '';
            if (typedName.toLowerCase() !== currentSeason.name.toLowerCase()) {
                done({ success: false, error: `ต้องพิมพ์ "${currentSeason.name}" ให้ตรงเพื่อยืนยัน` });
                return;
            }

            const result = await seasonManager.runSeasonReset();
            addServerLog(
                io,
                'admin',
                null,
                `Admin ปิด ${result.archived.name} (เก็บอันดับ ${result.archived.entries.length} คน) และรีเซ็ตสถิติ ${result.resetCount} คน เริ่ม ${result.current.name}`,
                'warning'
            );

            done({
                success: true,
                archivedName: result.archived.name,
                archivedCount: result.archived.entries.length,
                currentName: result.current.name,
                resetCount: result.resetCount,
                backupFile: result.backupFile
            });
        } catch (error) {
            console.error('Error resetting season:', error);
            done({ success: false, error: error.message });
        }
    });

    // Admin: Bulk delete player stats
    socket.on('admin_bulkDeleteStats', async function(data, callback) {
        try {
            if (!isAdminAuthenticated(socket.id)) {
                if (typeof callback === 'function') {
                    callback({ success: false, error: 'Unauthorized - กรุณา login ก่อน' });
                }
                return;
            }
            
            const { playerIds } = data;
            if (!Array.isArray(playerIds) || playerIds.length === 0) {
                callback({ success: false, error: 'ไม่มีรายการที่เลือก' });
                return;
            }
            
            const count = await statsManager.bulkDeleteStats(playerIds);
            addServerLog(io, 'admin', null, `Admin ลบสถิติ ${count} รายการ`, 'warning');
            callback({ success: true, count });
        } catch (error) {
            console.error('Error bulk deleting stats:', error);
            callback({ success: false, error: error.message });
        }
    });

    // Admin: Delete single player stats
    socket.on('admin_deletePlayerStats', async function(data, callback) {
        try {
            if (!isAdminAuthenticated(socket.id)) {
                if (typeof callback === 'function') {
                    callback({ success: false, error: 'Unauthorized - กรุณา login ก่อน' });
                }
                return;
            }
            
            const { playerId, playerName } = data;
            const success = await statsManager.deletePlayerStats(playerId);
            if (success) {
                addServerLog(io, 'admin', null, `Admin ลบสถิติของ ${playerName || playerId}`, 'warning');
            }
            callback({ success });
        } catch (error) {
            console.error('Error deleting player stats:', error);
            callback({ success: false, error: error.message });
        }
    });

    socket.on('admin_cleanupGhostPlayers', async function(data, callback) {
        try {
            if (!isAdminAuthenticated(socket.id)) {
                if (typeof callback === 'function') {
                    callback({ success: false, error: 'Unauthorized - กรุณา login ก่อน' });
                }
                return;
            }

            const result = await cleanupGhostPlayers({
                minAgeHours: data?.minAgeHours,
                dryRun: data?.dryRun
            });

            if (!data?.dryRun) {
                addServerLog(io, 'admin', null, `Admin cleanup ghost players ${result.deletedCount} คน (เก่ากว่า ${result.minAgeHours} ชม.)`, 'warning');
            }

            callback({ success: true, ...result });
        } catch (error) {
            console.error('Error cleaning ghost players:', error);
            callback({ success: false, error: error.message });
        }
    });

    // Admin: Clear empty rooms
    socket.on('admin_clearEmptyRooms', function(callback) {
        try {
            // ตรวจสอบสิทธิ์ admin
            if (!isAdminAuthenticated(socket.id)) {
                if (typeof callback === 'function') {
                    callback({ success: false, error: 'Unauthorized - กรุณา login ก่อน' });
                }
                return;
            }
            
            const count = roomManager.clearEmptyRooms();
            adminAudit(`ลบห้องว่าง ${count} ห้อง`, { event: 'admin_clear_empty_rooms', count }, null, 'info');
            broadcastRoomList();
            callback({ success: true, count });
        } catch (error) {
            console.error('Error clearing empty rooms:', error);
            callback({ success: false, error: error.message, count: 0 });
        }
    });

    // Admin: Clear all rooms
    socket.on('admin_clearAllRooms', function(callback) {
        try {
            // ตรวจสอบสิทธิ์ admin
            if (!isAdminAuthenticated(socket.id)) {
                if (typeof callback === 'function') {
                    callback({ success: false, error: 'Unauthorized - กรุณา login ก่อน' });
                }
                return;
            }
            
            // Kick all players from all rooms first
            const allRooms = roomManager.getAllRooms();
            allRooms.forEach(roomInfo => {
                const room = roomManager.getRoom(roomInfo.roomId);
                if (room) {
                    room.players.forEach(player => {
                        if (player.socketId) {
                            io.to(player.socketId).emit('kicked', { reason: 'ห้องทั้งหมดถูกปิดโดยผู้ดูแลระบบ' });
                        }
                    });
                }
            });
            
            const playingCount = allRooms.filter(roomInfo => roomInfo.gameStatus === 'playing').length;
            const count = roomManager.clearAllRooms();
            adminAudit(`ปิดห้องทั้งหมด ${count} ห้อง (กำลังเล่น ${playingCount})`, { event: 'admin_clear_all_rooms', count, playingCount });
            broadcastRoomList();
            callback({ success: true, count });
        } catch (error) {
            console.error('Error clearing all rooms:', error);
            callback({ success: false, error: error.message, count: 0 });
        }
    });

    // Admin: Broadcast message
    socket.on('admin_broadcast', function(data, callback) {
        try {
            // ตรวจสอบสิทธิ์ admin
            if (!isAdminAuthenticated(socket.id)) {
                if (typeof callback === 'function') {
                    callback({ success: false, error: 'Unauthorized - กรุณา login ก่อน' });
                }
                return;
            }
            
            const { message } = data;
            io.emit('systemBroadcast', { message, timestamp: Date.now() });
            adminAudit(`ประกาศถึงทุกคน: ${String(message || '').slice(0, 200)}`, { event: 'admin_broadcast' }, null, 'info');
            callback({ success: true });
        } catch (error) {
            console.error('Error broadcasting:', error);
            callback({ success: false, error: error.message });
        }
    });

    // Admin: Get room details
    socket.on('admin_getRoomDetails', function(data, callback) {
        try {
            // ตรวจสอบสิทธิ์ admin
            if (!isAdminAuthenticated(socket.id)) {
                if (typeof callback === 'function') {
                    callback({ success: false, error: 'Unauthorized - กรุณา login ก่อน' });
                }
                return;
            }
            
            const { roomId } = data;
            const room = roomManager.getRoom(roomId);
            if (!room) {
                return callback({ success: false, error: 'ไม่พบห้อง' });
            }

            const isPlaying = roomManager.isRoomGameInProgress(room);
            const isCoup = room.settings?.gameMode === 'coup';
            
            const players = room.players.map(p => ({
                id: p.playerId,
                name: p.playerName,
                color: p.color,
                isAdmin: p.playerId === room.admin,
                role: isPlaying ? (room.gameState.players.find(gp => gp.playerId === p.playerId)?.role || null) : null
            }));

            callback({
                success: true,
                room: {
                    roomId: room.roomId,
                    name: room.name,
                    gameMode: room.settings?.gameMode || null,
                    gameStatus: isPlaying ? 'playing' : (roomManager.isRoomGameFinished(room) ? 'finished' : 'waiting'),
                    gamePhase: room.gameState.phase || room.gameState.status || null,
                    locked: room.settings?.locked || false,
                    maxPlayers: room.settings?.maxPlayers,
                    currentWord: isPlaying ? room.gameState.word : null,
                    players,
                    chatHistory: buildAdminChatHistory(room),
                    gameHistory: isCoup ? (room.gameState.history || []).slice(0, 25) : null
                }
            });
        } catch (error) {
            console.error('Error getting room details:', error);
            callback({ success: false, error: error.message });
        }
    });

    // Admin: Kick player from room
    socket.on('admin_kickPlayerFromRoom', function(data, callback) {
        try {
            // ตรวจสอบสิทธิ์ admin
            if (!isAdminAuthenticated(socket.id)) {
                if (typeof callback === 'function') {
                    callback({ success: false, error: 'Unauthorized - กรุณา login ก่อน' });
                }
                return;
            }
            
            const { roomId, playerId } = data;
            const room = roomManager.getRoom(roomId);
            if (!room) {
                return callback({ success: false, error: 'ไม่พบห้อง' });
            }
            
            callback(kickFromRoom(room, playerId, { by: 'admin', reason: 'admin_kick', who: 'แอดมิน' }));
        } catch (error) {
            console.error('Error kicking player:', error);
            callback({ success: false, error: error.message });
        }
    });

    socket.on('admin_getGameSettings', function(data, callback) {
        try {
            if (!isAdminAuthenticated(socket.id)) {
                if (typeof callback === 'function') {
                    callback({ success: false, error: 'Unauthorized' });
                }
                return;
            }
            if (typeof callback === 'function') {
                callback({ success: true, ...gameSettingsManager.buildAdminPayload() });
            }
        } catch (error) {
            if (typeof callback === 'function') {
                callback({ success: false, error: error.message });
            }
        }
    });

    socket.on('admin_saveSettings', function(data, callback) {
        try {
            if (!isAdminAuthenticated(socket.id)) {
                if (typeof callback === 'function') {
                    callback({ success: false, error: 'Unauthorized - กรุณา login ก่อน' });
                }
                return;
            }

            const normalized = gameSettingsManager.normalizeIncomingSettings(data);
            const previousWordFile = gameSettingsManager.getSettings().insider?.wordFile;
            gameSettingsManager.updateSettings(normalized);
            if (normalized.insider?.wordFile && normalized.insider.wordFile !== previousWordFile) {
                gameSettingsManager.reloadInsiderWords();
            }

            addServerLog(io, 'admin', null, 'Admin บันทึกการตั้งค่าเกม (ทุกโหมด)', 'success');
            if (typeof callback === 'function') {
                callback({ success: true, ...gameSettingsManager.buildAdminPayload() });
            }
        } catch (error) {
            if (typeof callback === 'function') {
                callback({ success: false, error: error.message });
            }
        }
    });

    socket.on('admin_addWords', function(data, callback) {
        try {
            if (!isAdminAuthenticated(socket.id)) {
                if (typeof callback === 'function') {
                    callback({ success: false, error: 'Unauthorized - กรุณา login ก่อน' });
                }
                return;
            }

            const { words, wordFile } = data || {};
            const fileId = wordFile || gameSettingsManager.getSettings().insider?.wordFile || 'famille';
            const result = gameSettingsManager.addWordsToFile(fileId, words || []);
            if (fileId === (gameSettingsManager.getSettings().insider?.wordFile || 'famille')) {
                gameSettingsManager.reloadInsiderWords();
            }

            addServerLog(io, 'admin', null, `Admin เพิ่มคำ Insider ${result.addedCount} คำ (${fileId}.csv)`, 'success');
            if (typeof callback === 'function') {
                callback({ success: true, addedCount: result.addedCount, total: result.total, wordFile: fileId });
            }
        } catch (error) {
            console.error('Error adding words:', error);
            if (typeof callback === 'function') {
                callback({ success: false, error: error.message });
            }
        }
    });

    socket.on('admin_setPlayerApproval', function(data, callback) {
        (async function() {
            try {
                if (!isAdminAuthenticated(socket.id)) {
                    if (typeof callback === 'function') {
                        callback({ success: false, error: 'Unauthorized' });
                    }
                    return;
                }
                const { playerId, approved } = data || {};
                if (!playerId) {
                    if (typeof callback === 'function') {
                        callback({ success: false, error: 'playerId required' });
                    }
                    return;
                }
                const player = await playerManager.setPlayerApproved(playerId, approved !== false);
                addServerLog(
                    io,
                    'admin',
                    null,
                    `Admin ${approved !== false ? 'อนุมัติ' : 'ยกเลิกอนุมัติ'} ${player.playerName}`,
                    'success'
                );
                if (typeof callback === 'function') {
                    callback({ success: true, playerId, approved: player.approved });
                }
            } catch (error) {
                if (typeof callback === 'function') {
                    callback({ success: false, error: error.message });
                }
            }
        })();
    });

    socket.on('admin_getWords', function(data, callback) {
        try {
            if (!isAdminAuthenticated(socket.id)) {
                if (typeof callback === 'function') {
                    callback({ success: false, error: 'Unauthorized - กรุณา login ก่อน' });
                }
                return;
            }

            const fileId = (data && data.wordFile) || gameSettingsManager.getSettings().insider?.wordFile || 'famille';
            const words = gameSettingsManager.getWordsFromFile(fileId);
            callback({ success: true, words, wordFile: fileId });
        } catch (error) {
            console.error('Error getting words:', error);
            callback({ success: false, error: error.message });
        }
    });

    // ========== GAME EVENTS (Modified to work with rooms) ==========

    // Initialize player (when joining board page)
    safeOn(socket, 'initPlayer', function(playerId) {
        const boundPlayerId = bindSocketPlayer(socket, playerId);
        if (!boundPlayerId) {
            socket.emit('identityError', { message: 'เซสชันผู้เล่นไม่ตรงกัน กรุณารีเฟรชหน้า' });
            return;
        }
        const player = playerManager.getPlayer(boundPlayerId);
        if (player) {
            socket.playerName = player.playerName;
            socket.playerColor = player.color;
        }
    });

    // Set room context (when joining board page)
    safeOn(socket, 'setRoom', function(data) {
        const roomId = typeof data === 'string' ? data : data?.roomId;
        const requestedPlayerId = typeof data === 'object' ? data?.playerId : null;
        const playerId = bindSocketPlayer(socket, requestedPlayerId || socket.playerId);
        
        if (!playerId) {
            console.error('setRoom called without playerId');
            return;
        }

        // ตรวจสอบว่า player มีอยู่จริง
        const validPlayer = playerManager.getPlayer(playerId);
        if (!validPlayer) {
            console.error('setRoom called with invalid playerId:', playerId);
            return;
        }
        
        // ยกเลิก disconnect timeout ถ้ามี (ผู้เล่น reconnect มาแล้ว)
        if (disconnectTimeouts.has(playerId)) {
            clearTimeout(disconnectTimeouts.get(playerId));
            disconnectTimeouts.delete(playerId);
            console.log(`[setRoom] Cancelled disconnect timeout for ${playerId}`);
        }
        
        socket.playerId = playerId;
        const room = roomManager.getRoom(roomId);
        if (room) {
            // เช็คว่าเป็นการเข้าใหม่หรือ reconnect/duplicate setRoom
            const playerInRoom = room.players.find(p => p.playerId === playerId);
            if (!playerInRoom) {
                console.warn(`[setRoom] Player ${playerId} is not a member of room ${roomId}`);
                sayNotInRoom(socket, 'คุณไม่ได้อยู่ในห้องนี้แล้ว');
                socketRoomMap.delete(socket.id);
                return;
            }

            const wasOnline = playerInRoom && playerInRoom.socketId;
            const isDuplicate = playerInRoom && playerInRoom.socketId === socket.id;

            socket.roomId = roomId;
            socket.join(roomId);
            socketRoomMap.set(socket.id, roomId);
            
            // Make sure player is in room (in case they joined via HTTP redirect)
            roomManager.updatePlayerSocketId(roomId, playerId, socket.id);
            roomManager.markPlayerActive(roomId, playerId);
            
            // Emit room update to all
            io.to(roomId).emit('roomUpdate', buildRoomUpdatePayload(room));

            // Also refresh the global room list because onlineCount depends on socket binding.
            broadcastRoomList();

            // ส่ง chat notification เฉพาะกรณีเข้าใหม่จริงๆ (ไม่ใช่ reconnect หรือ duplicate)
            if (!wasOnline && !isDuplicate) {
                const player = playerManager.getPlayer(playerId);
                if (player) {
                    sendChatMessageToRoom(io, roomId, 'System', `${player.playerName} เข้าห้อง`, '#3498db');
                    addServerLog(io, 'join', roomId, `${player.playerName} เข้าห้อง`, 'info', { meta:{ playerId, playerName:player.playerName } });
                }
            }

            io.to(socket.id).emit('chatHistory', Array.isArray(room.chatHistory) ? room.chatHistory : []);

            syncGameStateToSocket(room, socket.id, playerId);
        } else {
            io.to(socket.id).emit('roomClosed', { message: 'ห้องถูกปิดไปแล้ว' });
        }
    });

    safeOn(socket, 'werewolf_requestState', function(data) {
        const room = getSocketRoom(socket, 'werewolf');
        const playerId = socket.playerId;
        if (!room || (data?.roomId && data.roomId !== room.roomId) || (data?.playerId && data.playerId !== playerId)) {
            return;
        }

        syncWerewolfPhaseTimer(room);
        emitWerewolfState(room, socket.id, playerId);
    });

    safeOn(socket, 'spyfall_requestState', function(data) {
        const room = getSocketRoom(socket, 'spyfall');
        const playerId = socket.playerId;
        if (!room || (data?.roomId && data.roomId !== room.roomId) || (data?.playerId && data.playerId !== playerId)) {
            return;
        }

        syncSpyfallPhaseTimer(room);
        emitSpyfallState(room, socket.id, playerId);
    });

    // ==================== COUP ====================

    safeOn(socket, 'coup_requestState', function(data) {
        const room = getSocketRoom(socket, 'coup');
        const playerId = socket.playerId;
        if (!room || (data?.roomId && data.roomId !== room.roomId) || (data?.playerId && data.playerId !== playerId)) {
            return;
        }
        syncCoupPhaseTimer(room);
        emitCoupState(room, socket.id, playerId);
        scheduleCoupBots(room);
    });

    // ทุก action ของ Coup ใช้ทางเดียวกัน: เรียก engine แล้ว broadcast state ใหม่
    // engine โยน Error พร้อมข้อความไทยเมื่อทำผิดกติกา ส่งกลับให้คนกดเห็น
    function handleCoupCommand(socket, callback, run) {
        const done = typeof callback === 'function' ? callback : function() {};
        const room = getSocketRoom(socket, 'coup');
        if (!room) {
            done({ success: false, error: 'ไม่พบห้อง Coup' });
            return;
        }
        try {
            run(room, socket.playerId);
            emitCoupRoomState(room);
            done({ success: true });
        } catch (error) {
            done({ success: false, error: error.message || 'ทำรายการไม่สำเร็จ' });
        }
    }

    safeOn(socket, 'coup_submitAction', function(data, callback) {
        handleCoupCommand(socket, callback, (room, playerId) =>
            getGameEngine('coup').submitAction(room, playerId, data?.actionId, data?.targetPlayerId || null));
    });

    safeOn(socket, 'coup_respond', function(data, callback) {
        handleCoupCommand(socket, callback, (room, playerId) =>
            getGameEngine('coup').submitResponse(room, playerId, data?.response, data?.claimCard || null,
                { step: data?.step, phase: data?.phase, turnNumber: data?.turnNumber }));
    });

    safeOn(socket, 'coup_loseInfluence', function(data, callback) {
        handleCoupCommand(socket, callback, (room, playerId) =>
            getGameEngine('coup').submitInfluenceLoss(room, playerId, data?.cardId));
    });

    safeOn(socket, 'coup_exchange', function(data, callback) {
        handleCoupCommand(socket, callback, (room, playerId) =>
            getGameEngine('coup').submitExchange(room, playerId, data?.keepCardIds));
    });

    // /m — แอดมินเว็บ (เท่านั้น) ขอดูการ์ดในมือทุกคน (เหมือน /m ของ Insider)
    // ส่งกลับเฉพาะ socket ที่ขอ ไม่ broadcast เด็ดขาด
    safeOn(socket, 'coup_admin_reveal', function() {
        const room = getSocketRoom(socket, 'coup');
        if (!room) return;
        // ส่องไพ่ได้เฉพาะแอดมินเว็บ — หัวห้องเป็นผู้เล่นด้วย ปล่อยให้ส่องคือโกงได้
        if (!isSiteAdminPlayer(socket.playerId)) {
            io.to(socket.id).emit('coup_admin_reveal_denied');
            return;
        }

        const cards = getGameEngine('coup').CARD_DEFINITIONS;
        const describe = cardId => {
            const card = cards[cardId];
            return card ? { id: cardId, icon: card.icon, name: card.thaiName } : { id: cardId, icon: '❔', name: cardId };
        };

        const state = room.gameState;
        const requester = playerManager.getPlayer(socket.playerId);
        addServerLog(
            io,
            'admin',
            room.roomId,
            `${requester?.playerName || socket.playerId} ใช้ /m ดูการ์ด Coup ทั้งโต๊ะ`,
            'warning',
            { gameMode: 'coup', meta: { event: 'coup_admin_reveal', playerId: socket.playerId } }
        );

        io.to(socket.id).emit('coup_admin_reveal', {
            turnPlayerId: state.currentPlayerId || null,
            deckCount: Array.isArray(state.deck) ? state.deck.length : 0,
            players: (state.players || []).map(p => ({
                playerId: p.playerId,
                name: buildDisplayPlayerName(p.playerId, p.name),
                coins: p.coins,
                alive: p.alive,
                influence: (p.influence || []).map(describe),
                revealed: (p.revealed || []).map(describe)
            }))
        });
    });

    // ==================== AVALON ====================

    safeOn(socket, 'avalon_requestState', function(data) {
        const room = getSocketRoom(socket, 'avalon');
        const playerId = socket.playerId;
        if (!room || (data?.roomId && data.roomId !== room.roomId) || (data?.playerId && data.playerId !== playerId)) {
            return;
        }
        syncAvalonPhaseTimer(room);
        emitAvalonState(room, socket.id, playerId);
    });

    // ทุก action ของอวาลอนผ่านทางเดียว: engine ตรวจกติกา (เฟส/บท/step) แล้ว broadcast state รายคน
    // engine โยน Error ภาษาไทยเมื่อทำผิดกติกา — ส่งกลับให้คนกดเห็น แล้วส่ง state ล่าสุดให้เขาด้วย
    function handleAvalonCommand(socket, callback, run) {
        const done = typeof callback === 'function' ? callback : function() {};
        const room = getSocketRoom(socket, 'avalon');
        if (!room) {
            done({ success: false, error: 'ไม่พบห้องอวาลอน' });
            return;
        }
        try {
            run(room, socket.playerId);
            emitAvalonRoomState(room);
            done({ success: true });
        } catch (error) {
            emitAvalonState(room, socket.id, socket.playerId);
            done({ success: false, error: error.message || 'ทำรายการไม่สำเร็จ' });
        }
    }

    function avalonContext(data) {
        return { step: data?.step };
    }

    safeOn(socket, 'avalon_ready', function(data, callback) {
        handleAvalonCommand(socket, callback, (room, playerId) =>
            getGameEngine('avalon').submitReady(room, playerId, avalonContext(data)));
    });

    safeOn(socket, 'avalon_team', function(data, callback) {
        handleAvalonCommand(socket, callback, (room, playerId) =>
            getGameEngine('avalon').submitTeam(room, playerId, data?.teamIds, avalonContext(data)));
    });

    safeOn(socket, 'avalon_vote', function(data, callback) {
        handleAvalonCommand(socket, callback, (room, playerId) =>
            getGameEngine('avalon').submitVote(room, playerId, data?.vote, avalonContext(data)));
    });

    safeOn(socket, 'avalon_quest', function(data, callback) {
        handleAvalonCommand(socket, callback, (room, playerId) =>
            getGameEngine('avalon').submitQuestCard(room, playerId, data?.card, avalonContext(data)));
    });

    safeOn(socket, 'avalon_assassinate', function(data, callback) {
        handleAvalonCommand(socket, callback, (room, playerId) =>
            getGameEngine('avalon').submitAssassination(room, playerId, data?.targetId, avalonContext(data)));
    });

    // แว่นส่องฝ่าย — ผลส่อง (ฝ่ายดี/ร้าย) ไปถึงคนส่องคนเดียวผ่าน buildClientState รายคน
    safeOn(socket, 'avalon_lady', function(data, callback) {
        handleAvalonCommand(socket, callback, (room, playerId) =>
            getGameEngine('avalon').submitLady(room, playerId, data?.targetId, avalonContext(data)));
    });

    // /m — แอดมินเว็บ (เท่านั้น) ขอดูบททั้งโต๊ะ ส่งกลับเฉพาะ socket ที่ขอ
    safeOn(socket, 'avalon_admin_reveal', function() {
        const room = getSocketRoom(socket, 'avalon');
        if (!room) return;
        if (!isSiteAdminPlayer(socket.playerId)) {
            io.to(socket.id).emit('avalon_admin_reveal_denied');
            return;
        }

        const roles = getGameEngine('avalon').ROLE_DEFINITIONS;
        const state = room.gameState;
        const requester = playerManager.getPlayer(socket.playerId);
        addServerLog(
            io,
            'admin',
            room.roomId,
            `${requester?.playerName || socket.playerId} ใช้ /m ดูบทอวาลอนทั้งโต๊ะ`,
            'warning',
            { gameMode: 'avalon', meta: { event: 'avalon_admin_reveal', playerId: socket.playerId } }
        );

        io.to(socket.id).emit('avalon_admin_reveal', {
            phase: state.phase,
            players: (state.seats || []).map(seat => ({
                playerId: seat.playerId,
                name: buildDisplayPlayerName(seat.playerId, seat.name),
                role: roles[seat.role] ? { icon: roles[seat.role].icon, name: roles[seat.role].thaiName } : null,
                team: seat.team,
                left: !!seat.left
            }))
        });
    });

    // ==================== LIAR / โกหก ====================

    safeOn(socket, 'liar_requestState', function(data) {
        const room = getSocketRoom(socket, 'liar');
        const playerId = socket.playerId;
        if (!room || (data?.roomId && data.roomId !== room.roomId) || (data?.playerId && data.playerId !== playerId)) {
            return;
        }
        syncLiarPhaseTimer(room);
        emitLiarState(room, socket.id, playerId);
    });

    function handleLiarCommand(socket, callback, run) {
        const done = typeof callback === 'function' ? callback : function() {};
        const room = getSocketRoom(socket, 'liar');
        if (!room) {
            done({ success: false, error: 'ไม่พบห้องไพ่โกหก' });
            return;
        }
        try {
            run(room, socket.playerId);
            emitLiarRoomState(room);
            done({ success: true });
        } catch (error) {
            done({ success: false, error: error.message || 'ทำรายการไม่สำเร็จ' });
        }
    }

    safeOn(socket, 'liar_play', function(data, callback) {
        handleLiarCommand(socket, callback, (room, playerId) =>
            getGameEngine('liar').submitPlay(room, playerId, data?.cardIds || []));
    });

    safeOn(socket, 'liar_challenge', function(data, callback) {
        handleLiarCommand(socket, callback, (room, playerId) =>
            getGameEngine('liar').submitChallenge(room, playerId));
    });

    safeOn(socket, 'returnFinishedToLobby', function(data, callback) {
        const done = typeof callback === 'function' ? callback : function() {};
        const room = getSocketRoom(socket);
        if (!room || (data?.roomId && data.roomId !== room.roomId)) {
            done({ success: false, error: 'ไม่พบห้อง' });
            return;
        }
        if (!isFinishedTableReturnMode(room.settings?.gameMode)) {
            done({ success: false, error: 'โหมดนี้กลับห้องเองไม่ได้' });
            return;
        }
        if (room.gameStarting) {
            done({ success: false, error: 'กำลังเริ่มเกมใหม่' });
            return;
        }
        if (!roomManager.isRoomGameFinished(room) && room.gameState?.phase !== 'finished') {
            done({ success: false, error: 'เกมยังไม่จบ' });
            return;
        }
        if (!canReturnEveryoneToLobby(room, socket)) {
            done({ success: false, error: RETURN_ALL_DENIED, canReturnSelf: true });
            return;
        }
        const ok = returnFinishedGameToLobby(room.roomId);
        done({ success: ok });
    });

    safeOn(socket, 'liar_addBots', async function(data, callback) {
        const done = typeof callback === 'function' ? callback : function() {};
        try {
            const roomId = data?.roomId || socket.roomId;
            const requesterId = socket.playerId;
            const room = roomManager.getRoom(roomId);
            if (!room) throw new Error('ไม่พบห้อง');
            if (room.settings.gameMode !== 'liar') throw new Error('โหมดนี้เพิ่มบอทไม่ได้');
            if (room.admin !== requesterId && !isSiteAdminPlayer(requesterId)) {
                throw new Error('เฉพาะหัวหน้าห้องที่เพิ่มบอทได้');
            }
            if (roomManager.isRoomGameInProgress(room)) throw new Error('เกมเริ่มไปแล้ว เพิ่มบอทไม่ได้');
            if (liarBotAddInFlight.has(room.roomId)) throw new Error('กำลังเพิ่มบอทอยู่ รอสักครู่');

            const seatCap = botSeatCap(room, 8, data?.count);
            const remaining = Math.max(0, seatCap - room.players.length);
            if (!remaining) throw new Error('ห้องเต็มแล้ว');
            const wanted = Math.min(remaining, Math.max(1, Math.floor(Number(data?.count) || 1)));
            const botNames = ['บอทสมชาย', 'บอทสมหญิง', 'บอทสมศักดิ์', 'บอทวิชัย', 'บอทปราณี', 'บอทมานี', 'บอทชูใจ', 'บอทแก้วตา'];
            const botAvatars = ['🤖', '👻', '🦊', '🐼', '👽', '🐸', '🐯', '🦄'];
            const botColors = ['#f39c12', '#9b59b6', '#e74c3c', '#2ecc71', '#1abc9c', '#3498db', '#e67e22', '#16a085'];

            liarBotAddInFlight.add(room.roomId);
            let added = 0;
            try {
                for (let i = 0; i < wanted; i += 1) {
                    if (roomManager.getRoom(roomId) !== room) break;
                    if (roomManager.isRoomGameInProgress(room) || room.players.length >= seatCap) break;
                    const botId = `bot_${uuidv4()}`;
                    const slot = room.players.length % botNames.length;
                    await playerManager.createOrGetPlayer(botId, { approved: true });
                    await nameBot(botId, botNames[slot]);
                    await playerManager.updatePlayerColor(botId, botColors[slot]);
                    await playerManager.updatePlayerAvatar(botId, botAvatars[slot]);
                    if (roomManager.isRoomGameInProgress(room) || room.players.length >= seatCap) break;
                    roomManager.joinRoom(roomId, botId, `bot_socket_${uuidv4()}`, null, { bypassLock: true });
                    added += 1;
                }
            } finally {
                liarBotAddInFlight.delete(room.roomId);
            }
            io.to(roomId).emit('roomUpdate', buildRoomUpdatePayload(room));
            broadcastRoomList();
            done({ success: true, added });
        } catch (error) {
            done({ success: false, error: error.message || 'เพิ่มบอทไม่สำเร็จ' });
        }
    });

    safeOn(socket, 'coup_addBots', async function(data, callback) {
        const done = typeof callback === 'function' ? callback : function() {};
        try {
            const result = await addPartyBotsToRoom(socket, data, {
                mode: 'coup', seatCap: getGameEngine('coup').maxPlayers, inFlight: coupBotAddInFlight
            });
            done({ success: true, ...result });
        } catch (error) {
            done({ success: false, error: error.message || 'เพิ่มบอทไม่สำเร็จ' });
        }
    });

    safeOn(socket, 'werewolf_addBots', async function(data, callback) {
        const done = typeof callback === 'function' ? callback : function() {};
        try {
            const result = await addPartyBotsToRoom(socket, data, {
                mode: 'werewolf', seatCap: getGameEngine('werewolf').maxPlayers, inFlight: werewolfBotAddInFlight
            });
            done({ success: true, ...result });
        } catch (error) {
            done({ success: false, error: error.message || 'เพิ่มบอทไม่สำเร็จ' });
        }
    });

    // เกมวงที่เพิ่มบอทภายหลัง: หัวห้องเติมทีละตัวในห้องรอ · เกมที่มีบอท = เกมทดสอบ ไม่นับสถิติ/อันดับ
    PARTY_MODE_BOT_EVENTS.forEach(([eventName, mode, seatCap, afterJoin]) => {
        safeOn(socket, eventName, async function(data, callback) {
            const done = typeof callback === 'function' ? callback : function() {};
            try {
                const result = await addPartyBotsToRoom(socket, data, { mode, seatCap: seatCap(), inFlight: partyModeBotAddInFlight, afterJoin });
                done({ success: true, ...result });
            } catch (error) {
                done({ success: false, error: error.message || 'เพิ่มบอทไม่สำเร็จ' });
            }
        });
    });

    safeOn(socket, 'liar_admin_reveal', function() {
        const room = getSocketRoom(socket, 'liar');
        if (!room) return;
        // ส่องไพ่ได้เฉพาะแอดมินเว็บ — หัวห้องเป็นผู้เล่นด้วย ปล่อยให้ส่องคือโกงได้
        if (!isSiteAdminPlayer(socket.playerId)) {
            io.to(socket.id).emit('liar_admin_reveal_denied');
            return;
        }

        const cards = getGameEngine('liar').CARD_DEFINITIONS;
        const describe = cardId => {
            const card = cards[cardId];
            return card ? { id: cardId, icon: card.icon, name: card.thaiName } : { id: cardId, icon: '❔', name: cardId };
        };

        const state = room.gameState;
        const requester = playerManager.getPlayer(socket.playerId);
        addServerLog(
            io,
            'admin',
            room.roomId,
            `${requester?.playerName || socket.playerId} ใช้ /m ดูไพ่โกหกทั้งโต๊ะ`,
            'warning',
            { gameMode: 'liar', meta: { event: 'liar_admin_reveal', playerId: socket.playerId } }
        );

        io.to(socket.id).emit('liar_admin_reveal', {
            turnPlayerId: state.currentPlayerId || null,
            targetRank: state.targetRank || null,
            deckCount: Array.isArray(state.deck) ? state.deck.length : 0,
            lastPlay: state.lastPlay
                ? { playerId: state.lastPlay.playerId, cards: (state.lastPlay.cards || []).map(describe) }
                : null,
            players: (state.players || []).map(p => ({
                playerId: p.playerId,
                name: buildDisplayPlayerName(p.playerId, p.name),
                lives: p.lives,
                alive: p.alive,
                hand: (p.hand || []).map(describe)
            }))
        });
    });

    // ==================== POKER ====================

    safeOn(socket, 'poker_requestState', function(data) {
        const room = getPokerRoom(socket);
        const playerId = socket.playerId;
        if (!room || (data?.roomId && data.roomId !== room.roomId) || (data?.playerId && data.playerId !== playerId)) {
            return;
        }
        syncPokerPhaseTimer(room);
        emitPokerState(room, socket.id, playerId);
    });

    function handlePokerCommand(socket, callback, run) {
        const done = typeof callback === 'function' ? callback : function() {};
        const room = getPokerRoom(socket);
        if (!room) {
            done({ success: false, error: 'ไม่พบห้องโป๊กเกอร์' });
            return;
        }
        try {
            run(room, socket.playerId);
            emitPokerRoomState(room);
            done({ success: true });
        } catch (error) {
            done({ success: false, error: error.message || 'ทำรายการไม่สำเร็จ' });
        }
    }

    safeOn(socket, 'poker_select', function(data, callback) {
        handlePokerCommand(socket, callback, (room, playerId) =>
            getGameEngine(room.settings.gameMode).submitSelect(room, playerId, data?.cardIds || []));
    });

    safeOn(socket, 'poker_bet', function(data, callback) {
        handlePokerCommand(socket, callback, (room, playerId) =>
            getGameEngine(room.settings.gameMode).submitBet(room, playerId, data?.action, data?.amount));
    });

    safeOn(socket, 'poker_nextHand', function(data, callback) {
        handlePokerCommand(socket, callback, (room, playerId) => {
            if (room.admin !== playerId && !isSiteAdminPlayer(playerId)) {
                throw new Error('มีแค่หัวหน้าห้องที่เริ่มมือถัดไปได้');
            }
            getGameEngine(room.settings.gameMode).nextHand(room);
        });
    });

    safeOn(socket, 'poker_debug_peek', function(data, callback) {
        handlePokerCommand(socket, callback, (room, playerId) => {
            if (!canPokerDebug(room, playerId)) {
                throw new Error('/m ใช้ได้เฉพาะแอดมินเว็บ');
            }
            if (!room.gameState.adminPeekIds) room.gameState.adminPeekIds = [];
            const enabled = data?.enabled !== false;
            room.gameState.adminPeekIds = enabled
                ? [...new Set([...room.gameState.adminPeekIds, playerId])]
                : room.gameState.adminPeekIds.filter(id => id !== playerId);
            const requester = playerManager.getPlayer(playerId);
            addServerLog(
                io,
                'admin',
                room.roomId,
                `${requester?.playerName || playerId} ${enabled ? 'เปิด' : 'ปิด'} ดูไพ่ทุกคน (/m)`,
                'warning',
                { gameMode: room.settings.gameMode, meta: { event: 'poker_debug_peek', playerId, enabled } }
            );
        });
    });

    safeOn(socket, 'poker_debug_credit', function(data, callback) {
        handlePokerCommand(socket, callback, (room, playerId) => {
            if (!canPokerDebug(room, playerId)) {
                throw new Error('/m ใช้ได้เฉพาะแอดมินเว็บ');
            }
            const amount = Math.min(100000, Math.max(1, Math.floor(Number(data?.amount) || 1000)));
            const player = (room.gameState.players || []).find(p => p.playerId === playerId);
            if (isPokerCashRoom(room)) {
                // โต๊ะเงินจริง (site admin เท่านั้น ผ่าน canPokerDebug) — เติมเข้ากระเป๋าจริง
                walletManager.debugCredit(playerId, amount, 'poker-debug', { roomId: room.roomId });
                if (player) player.stack = walletManager.publicWallet(playerId).balance;
            } else if (player) {
                // โต๊ะเล่นสนุก — เติมแค่ชิปบนโต๊ะ ไม่แตะกระเป๋า
                player.stack += amount;
            }
            const requester = playerManager.getPlayer(playerId);
            addServerLog(
                io,
                'admin',
                room.roomId,
                `${requester?.playerName || playerId} เติมชิป debug +${amount}`,
                'warning',
                { gameMode: room.settings.gameMode, meta: { event: 'poker_debug_credit', playerId, amount } }
            );
        });
    });

    safeOn(socket, 'wallet_claimDaily', function(data, callback) {
        const done = typeof callback === 'function' ? callback : function() {};
        const playerId = socket.playerId;
        if (!playerId) {
            done({ success: false, error: 'ยังไม่ได้เข้าสู่ระบบ' });
            return;
        }
        try {
            const wallet = walletManager.claimDaily(playerId);
            done({ success: true, wallet });
        } catch (error) {
            done({ success: false, error: error.message || 'รับชิปไม่ได้' });
        }
    });

    safeOn(socket, 'blackmarket_requestState', function(data) {
        const room = getSocketRoom(socket, 'blackmarket');
        const playerId = socket.playerId;
        if (!room || (data?.roomId && data.roomId !== room.roomId) || (data?.playerId && data.playerId !== playerId)) {
            return;
        }

        emitBlackMarketState(room, socket.id, playerId);
    });

    safeOn(socket, 'werewolf_admin_request_roles', function(data, callback) {
        const roomId = data?.roomId || socket.roomId;
        const room = roomManager.getRoom(roomId);

        if (!room || room.settings.gameMode !== 'werewolf') {
            if (typeof callback === 'function') {
                callback({ success: false, error: 'ไม่พบห้อง Werewolf' });
            }
            return;
        }

        const isSiteAdmin = isSiteAdminPlayer(socket.playerId);
        const canRevealFinishedRoom = room.gameState?.phase === 'finished' && isAdminSocket(room, socket);
        if (!isSiteAdmin && !canRevealFinishedRoom) {
            if (typeof callback === 'function') {
                callback({ success: false, error: 'เปิดดูบทบาทได้หลังจบเกมเท่านั้น (site admin ตรวจสอบได้ตลอด)' });
            }
            return;
        }

        io.to(socket.id).emit('werewolf_admin_roles', buildWerewolfAdminRevealPayload(room));
        if (typeof callback === 'function') {
            callback({ success: true });
        }
    });

    socket.on('werewolf_submitNightAction', function(data, callback) {
        try {
            const roomId = socket.roomId;
            const playerId = socket.playerId;
            const targetPlayerId = data?.targetPlayerId;
            const actionType = data?.actionType || null;
            const room = roomManager.getRoom(roomId);

            if (!room || room.settings.gameMode !== 'werewolf') {
                throw new Error('ไม่พบห้อง Werewolf');
            }

            if (!playerId || !targetPlayerId) {
                throw new Error('ข้อมูล action ไม่ครบ');
            }

            const werewolfEngine = getGameEngine('werewolf');
            let result = werewolfEngine.submitNightAction(room, playerId, targetPlayerId, actionType);
            // ทุกบทที่มีสกิลตัดสินใจครบ + คนส่วนใหญ่พร้อม → เช้าเลย ไม่ต้องรอหมดเวลา
            if (!result?.resolved && !result?.unvoted) {
                const early = werewolfEngine.maybeAutoEndNight(room);
                if (early?.resolved) {
                    result = { ...result, ...early };
                }
            }
            emitWerewolfRoomState(room);

            if (typeof callback === 'function') {
                callback({ success: true, ...result });
            }
        } catch (error) {
            if (typeof callback === 'function') {
                callback({ success: false, error: error.message });
            }
        }
    });

    socket.on('werewolf_submitDayVote', function(data, callback) {
        try {
            const roomId = socket.roomId;
            const playerId = socket.playerId;
            const targetPlayerId = data?.targetPlayerId;
            const room = roomManager.getRoom(roomId);

            if (!room || room.settings.gameMode !== 'werewolf') {
                throw new Error('ไม่พบห้อง Werewolf');
            }

            if (!playerId || !targetPlayerId) {
                throw new Error('ข้อมูลการโหวตไม่ครบ');
            }

            const werewolfEngine = getGameEngine('werewolf');
            const result = werewolfEngine.submitDayVote(room, playerId, targetPlayerId, { lastCall: true });
            emitWerewolfRoomState(room);

            if (typeof callback === 'function') {
                callback({ success: true, ...result });
            }
        } catch (error) {
            if (typeof callback === 'function') {
                callback({ success: false, error: error.message });
            }
        }
    });

    socket.on('werewolf_revealMayor', function(data, callback) {
        try {
            const roomId = socket.roomId;
            const playerId = socket.playerId;
            const room = roomManager.getRoom(roomId);

            if (!room || room.settings.gameMode !== 'werewolf') {
                throw new Error('ไม่พบห้อง Werewolf');
            }

            if (!playerId) {
                throw new Error('ข้อมูลนายกไม่ครบ');
            }

            const werewolfEngine = getGameEngine('werewolf');
            const result = werewolfEngine.submitMayorReveal(room, playerId, { lastCall: true });
            emitWerewolfRoomState(room);

            if (typeof callback === 'function') {
                callback({ success: true, ...result });
            }
        } catch (error) {
            if (typeof callback === 'function') {
                callback({ success: false, error: error.message });
            }
        }
    });

    socket.on('werewolf_clericBless', function(data, callback) {
        try {
            const roomId = socket.roomId;
            const playerId = socket.playerId;
            const targetPlayerId = data?.targetPlayerId;
            const room = roomManager.getRoom(roomId);

            if (!room || room.settings.gameMode !== 'werewolf') {
                throw new Error('ไม่พบห้อง Werewolf');
            }

            if (!playerId || !targetPlayerId) {
                throw new Error('ข้อมูลพรของนักบวชไม่ครบ');
            }

            const werewolfEngine = getGameEngine('werewolf');
            const result = werewolfEngine.submitClericBless(room, playerId, targetPlayerId);
            emitWerewolfRoomState(room);

            if (typeof callback === 'function') {
                callback({ success: true, ...result });
            }
        } catch (error) {
            if (typeof callback === 'function') {
                callback({ success: false, error: error.message });
            }
        }
    });

    socket.on('werewolf_skipDiscussion', function(data, callback) {
        try {
            const roomId = socket.roomId;
            const playerId = socket.playerId;
            const room = roomManager.getRoom(roomId);

            if (!room || room.settings.gameMode !== 'werewolf') {
                throw new Error('ไม่พบห้อง Werewolf');
            }

            if (!playerId) {
                throw new Error('ข้อมูลการกดข้ามไม่ครบ');
            }

            const werewolfEngine = getGameEngine('werewolf');
            const result = werewolfEngine.submitDiscussionSkip(room, playerId);
            emitWerewolfRoomState(room);

            if (typeof callback === 'function') {
                callback({ success: true, ...result });
            }
        } catch (error) {
            if (typeof callback === 'function') {
                callback({ success: false, error: error.message });
            }
        }
    });

    socket.on('werewolf_skipNight', function(data, callback) {
        try {
            const roomId = socket.roomId;
            const playerId = socket.playerId;
            const room = roomManager.getRoom(roomId);

            if (!room || room.settings.gameMode !== 'werewolf') {
                throw new Error('ไม่พบห้อง Werewolf');
            }

            if (!playerId) {
                throw new Error('ข้อมูลการกดข้ามไม่ครบ');
            }

            const werewolfEngine = getGameEngine('werewolf');
            let result = werewolfEngine.submitNightSkip(room, playerId);
            if (!result?.resolved) {
                const early = werewolfEngine.maybeAutoEndNight(room);
                if (early?.resolved) {
                    result = { ...result, ...early, skippedToMorning: true };
                }
            }
            emitWerewolfRoomState(room);

            if (typeof callback === 'function') {
                callback({ success: true, ...result });
            }
        } catch (error) {
            if (typeof callback === 'function') {
                callback({ success: false, error: error.message });
            }
        }
    });

    socket.on('werewolf_useRevealAction', function(data, callback) {
        try {
            const roomId = socket.roomId;
            const playerId = socket.playerId;
            const targetPlayerId = data?.targetPlayerId;
            const room = roomManager.getRoom(roomId);

            if (!room || room.settings.gameMode !== 'werewolf') {
                throw new Error('ไม่พบห้อง Werewolf');
            }

            if (!playerId || !targetPlayerId) {
                throw new Error('ข้อมูลการเปิดโปงไม่ครบ');
            }

            const werewolfEngine = getGameEngine('werewolf');
            const result = werewolfEngine.useRevealAction(room, playerId, targetPlayerId, { lastCall: true });
            emitWerewolfRoomState(room);

            if (typeof callback === 'function') {
                callback({ success: true, ...result });
            }
        } catch (error) {
            if (typeof callback === 'function') {
                callback({ success: false, error: error.message });
            }
        }
    });

    // หัวห้อง (คนปัจจุบัน) ข้ามช่วงได้ — ใช้กติกาเดียวกับหมดเวลา (autoResolvePhase)
    socket.on('werewolf_hostSkipPhase', function(data, callback) {
        try {
            const roomId = socket.roomId;
            const room = roomManager.getRoom(roomId);

            if (!room || room.settings.gameMode !== 'werewolf') {
                throw new Error('ไม่พบห้อง Werewolf');
            }
            if (!isAdminSocket(room, socket)) {
                throw new Error('เฉพาะหัวห้องเท่านั้นที่ข้ามช่วงได้');
            }
            const phase = room.gameState?.phase;
            if (room.gameState?.winner || !['night', 'day-discussion', 'day-vote'].includes(phase)) {
                throw new Error('ตอนนี้ไม่มีช่วงให้ข้าม');
            }
            if (data?.phase && data.phase !== phase) {
                throw new Error('ช่วงเปลี่ยนไปแล้ว ลองดูหน้าจออีกครั้ง');
            }

            clearWerewolfPhaseTimer(roomId);
            clearWerewolfTransitionTimer(roomId);
            const result = getGameEngine('werewolf').autoResolvePhase(room);
            const host = room.players.find(player => player.playerId === socket.playerId);
            const phaseText = phase === 'night'
                ? 'กลางคืน — ไปเปิดข่าวตอนเช้า'
                : (phase === 'day-discussion' ? 'ประชุม — เปิดโหวตเลย' : 'โหวต — ปิดโหวตและนับผล');
            sendChatMessageToRoom(io, roomId, 'System', `⏭️ หัวห้อง ${host?.playerName || ''} ข้ามช่วง${phaseText}`.replace('  ', ' '), '#f59e0b');
            emitWerewolfRoomState(room);

            if (typeof callback === 'function') {
                callback({ success: true, skippedPhase: phase, ...result });
            }
        } catch (error) {
            if (typeof callback === 'function') {
                callback({ success: false, error: error.message });
            }
        }
    });

    socket.on('werewolf_restartGame', function(data, callback) {
        try {
            const roomId = socket.roomId;
            const room = roomManager.getRoom(roomId);

            if (!room || room.settings.gameMode !== 'werewolf') {
                throw new Error('ไม่พบห้อง Werewolf');
            }

            if (!isAdminSocket(room, socket)) {
                throw new Error('ต้องเป็นหัวหน้าห้องเท่านั้น');
            }

            // No mid-game restarts: only allowed once the current game has finished.
            const wwState = room.gameState;
            if (wwState && wwState.phase && !['lobby', 'finished'].includes(wwState.phase) && !wwState.winner) {
                throw new Error('เกมยังไม่จบ เริ่มใหม่ได้หลังจบเกมเท่านั้น');
            }

            const onlinePlayers = room.players.filter(p => p.socketId);
            if (onlinePlayers.length < 3) {
                throw new Error('ต้องมีผู้เล่นออนไลน์อย่างน้อย 3 คน');
            }

            clearWerewolfPhaseTimer(roomId);
            clearWerewolfTransitionTimer(roomId);
            getGameEngine('werewolf').startGame(room);
            room.chatHistory = (room.chatHistory || []).filter(entry => entry.playerName !== 'System');
            room.werewolfChatHistory = [];
            room.werewolfGhostChatHistory = [];

            sendChatMessageToRoom(io, roomId, 'System', 'เล่นอีกรอบแล้ว คืนแรกกำลังเริ่ม', '#2ecc71');
            logGameStartFromRoom(room);
            emitWerewolfRoomState(room);
            io.to(roomId).emit('roomUpdate', buildRoomUpdatePayload(room));
            broadcastRoomList();

            if (typeof callback === 'function') {
                callback({ success: true });
            }
        } catch (error) {
            if (typeof callback === 'function') {
                callback({ success: false, error: error.message });
            }
        }
    });

    socket.on('blackmarket_buyOffer', function(data, callback) {
        try {
            const roomId = socket.roomId;
            const playerId = socket.playerId;
            const itemId = data?.itemId;
            const room = roomManager.getRoom(roomId);

            if (!room || room.settings.gameMode !== 'blackmarket') {
                throw new Error('ไม่พบตลาดนี้');
            }

            const blackMarketEngine = getGameEngine('blackmarket');
            const result = blackMarketEngine.submitMarketPurchase(room, playerId, itemId);

            // Server activity logs
            const player = room.players.find(p => p.playerId === playerId);
            const playerName = player ? player.playerName : playerId;
            const roundNum = room.gameState?.roundNumber || 1;
            addServerLog(io, 'game', roomId, `[BlackMarket] ${playerName} ซื้อของ: ${itemId === '__pass__' ? 'ผ่าน (ไม่ซื้อ)' : itemId} (ยกที่ ${roundNum})`, 'info', {
                gameMode: 'blackmarket',
                meta: { playerId, itemId, roundNumber: roundNum }
            });

            if (result.resolved) {
                addServerLog(io, 'game', roomId, `[BlackMarket] ตลาดปิดแล้ว! เริ่มช่วงลงมือ (ยกที่ ${roundNum})`, 'success', {
                    gameMode: 'blackmarket',
                    meta: { roundNumber: roundNum }
                });
            }

            emitBlackMarketState(room);
            runBotsForRoom(room).catch(console.error);

            if (typeof callback === 'function') {
                callback({ success: true, ...result });
            }
        } catch (error) {
            if (typeof callback === 'function') {
                callback({ success: false, error: error.message });
            }
        }
    });

    socket.on('blackmarket_submitAction', function(data, callback) {
        try {
            const roomId = socket.roomId;
            const playerId = socket.playerId;
            const room = roomManager.getRoom(roomId);

            if (!room || room.settings.gameMode !== 'blackmarket') {
                throw new Error('ไม่พบโต๊ะนี้');
            }

            const blackMarketEngine = getGameEngine('blackmarket');
            const result = blackMarketEngine.submitAction(
                room,
                playerId,
                data?.actionType,
                data?.targetPlayerId || null,
                data?.itemId || null
            );

            // Server activity logs
            const player = room.players.find(p => p.playerId === playerId);
            const playerName = player ? player.playerName : playerId;
            const roundNum = room.gameState?.roundNumber || 1;
            const targetPlayer = data?.targetPlayerId ? (room.players.find(p => p.playerId === data.targetPlayerId)?.playerName || data.targetPlayerId) : null;
            const targetText = targetPlayer ? ` เล็งเป้า: ${targetPlayer}` : '';
            const itemText = data?.itemId ? ` ของ: ${data.itemId}` : '';
            addServerLog(io, 'game', roomId, `[BlackMarket] ${playerName} ล็อกแผน: ${data?.actionType}${targetText}${itemText} (ยกที่ ${roundNum})`, 'info', {
                gameMode: 'blackmarket',
                meta: { playerId, actionType: data?.actionType, targetPlayerId: data?.targetPlayerId, itemId: data?.itemId, roundNumber: roundNum }
            });

            if (result.resolved) {
                addServerLog(io, 'game', roomId, `[BlackMarket] ล็อกแผนครบทุกคน! สรุปผลยกที่ ${roundNum}`, 'success', {
                    gameMode: 'blackmarket',
                    meta: { roundNumber: roundNum }
                });
                if (room.gameState.lastRoundReport && room.gameState.lastRoundReport.length) {
                    room.gameState.lastRoundReport.forEach(reportItem => {
                        addServerLog(io, 'game', roomId, `[BlackMarket] สรุปยก ${roundNum}: ${reportItem.text}`, 'info', {
                            gameMode: 'blackmarket',
                            meta: { roundNumber: roundNum, icon: reportItem.icon }
                        });
                    });
                }
            }

            emitBlackMarketState(room);
            runBotsForRoom(room).catch(console.error);

            if (typeof callback === 'function') {
                callback({ success: true, ...result });
            }
        } catch (error) {
            if (typeof callback === 'function') {
                callback({ success: false, error: error.message });
            }
        }
    });

    // เปลี่ยนใจก่อนเฉลย — ของ/แผนที่ล็อกไว้ยังไม่ถูกคิดผล จึงยกเลิกได้ฟรี
    socket.on('blackmarket_cancelChoice', function(data, callback) {
        const done = typeof callback === 'function' ? callback : function() {};
        try {
            const room = roomManager.getRoom(socket.roomId);
            if (!room || room.settings.gameMode !== 'blackmarket') {
                throw new Error('ไม่พบโต๊ะนี้');
            }
            getGameEngine('blackmarket').cancelChoice(room, socket.playerId, {
                phase: data?.phase,
                roundNumber: data?.roundNumber
            });
            emitBlackMarketState(room);
            done({ success: true });
        } catch (error) {
            done({ success: false, error: error.message });
        }
    });

    // หัวห้องข้ามคนที่ยังไม่เลือก (เช่น วางมือถือไปแล้ว) ไม่ต้องรอ timer 2-3 นาที — คนที่ยังไม่เลือกถือว่าผ่าน
    const BLACKMARKET_FORCE_ADVANCE_MIN_MS = Number.isFinite(Number(process.env.BLACKMARKET_FORCE_ADVANCE_MIN_MS))
        && process.env.BLACKMARKET_FORCE_ADVANCE_MIN_MS !== ''
        ? Number(process.env.BLACKMARKET_FORCE_ADVANCE_MIN_MS)
        : 15 * 1000;
    socket.on('blackmarket_forceAdvance', function(data, callback) {
        const done = typeof callback === 'function' ? callback : function() {};
        try {
            const room = roomManager.getRoom(socket.roomId);
            if (!room || room.settings.gameMode !== 'blackmarket') {
                throw new Error('ไม่พบโต๊ะนี้');
            }
            if (!isAdminSocket(room, socket) && !isSiteAdminPlayer(socket.playerId)) {
                throw new Error('มีแค่หัวหน้าห้องที่ข้ามคนที่ยังไม่เลือกได้');
            }
            const phase = room.gameState?.phase;
            if (phase !== 'market' && phase !== 'action') {
                throw new Error('ตอนนี้ไม่มีเฟสให้ข้าม');
            }
            if ((data?.phase && data.phase !== phase)
                || (data?.roundNumber && Number(data.roundNumber) !== Number(room.gameState.roundNumber))) {
                throw new Error('เฟสนี้ปิดไปแล้ว');
            }
            const startedAt = Number(room.gameState.lastAction || 0);
            const waitMs = startedAt + BLACKMARKET_FORCE_ADVANCE_MIN_MS - Date.now();
            if (waitMs > 0) {
                throw new Error(`ให้เวลาเพื่อนอีก ${Math.ceil(waitMs / 1000)} วินาทีก่อนข้าม`);
            }
            const roundNum = room.gameState.roundNumber;
            clearBlackMarketPhaseTimer(room.roomId, false);
            getGameEngine('blackmarket').autoResolvePhase(room);
            addServerLog(io, 'game', room.roomId, `[BlackMarket] หัวห้องข้ามคนที่ยังไม่เลือก (${phase} ยกที่ ${roundNum})`, 'info', {
                gameMode: 'blackmarket',
                meta: { roundNumber: roundNum, phase }
            });
            sendChatMessageToRoom(io, room.roomId, 'System', 'หัวห้องข้ามคนที่ยังไม่เลือก — ถือว่าผ่านยกนี้', '#95a5a6');
            emitBlackMarketState(room);
            scheduleBlackMarketBots(room.roomId);
            done({ success: true });
        } catch (error) {
            done({ success: false, error: error.message });
        }
    });

    socket.on('blackmarket_restartGame', function(data, callback) {
        try {
            const roomId = socket.roomId;
            const room = roomManager.getRoom(roomId);

            if (!room || room.settings.gameMode !== 'blackmarket') {
                throw new Error('ไม่พบโต๊ะนี้');
            }

            if (!isAdminSocket(room, socket)) {
                throw new Error('มีแค่หัวหน้าห้องที่สั่งเปิดเมืองใหม่ได้');
            }

            // เปิดใหม่ได้เฉพาะตอนโต๊ะปิดแล้ว — กันล้างเกมกลางคันโดยไม่บันทึกสถิติ
            if (room.gameState?.phase !== 'finished') {
                throw new Error('เปิดเมืองใหม่ได้หลังโต๊ะนี้ปิดแล้วเท่านั้น');
            }

            const onlinePlayers = room.players.filter(p => p.socketId);
            if (onlinePlayers.length < 4) {
                throw new Error('ต้องมีผู้เล่นออนไลน์อย่างน้อย 4 คน');
            }

            finalizeBlackMarketGameIfNeeded(room);
            clearBlackMarketPhaseTimer(roomId);
            getGameEngine('blackmarket').startGame(room);
            room.chatHistory = (room.chatHistory || []).filter(entry => entry.playerName !== 'System');

            sendChatMessageToRoom(io, roomId, 'System', 'เปิดเมืองใหม่แล้ว รีบล็อกของก่อนคู่แข่ง', '#f39c12');
            logGameStartFromRoom(room);
            emitBlackMarketState(room);
            io.to(roomId).emit('roomUpdate', buildRoomUpdatePayload(room));
            broadcastRoomList();
            setTimeout(() => {
                const r = roomManager.getRoom(roomId);
                if (r) runBotsForRoom(r).catch(console.error);
            }, 1200);

            if (typeof callback === 'function') {
                callback({ success: true });
            }
        } catch (error) {
            if (typeof callback === 'function') {
                callback({ success: false, error: error.message });
            }
        }
    });

    socket.on('blackmarket_addBots', async function(data, callback) {
        try {
            const roomId = socket.roomId;
            const adminPlayerId = socket.playerId;
            const room = roomManager.getRoom(roomId);
            
            if (!room) {
                throw new Error('ไม่พบห้อง');
            }
            if (room.admin !== adminPlayerId) {
                throw new Error('เฉพาะหัวหน้าห้องเท่านั้นที่เพิ่มบอทได้');
            }
            if (room.settings.gameMode !== 'blackmarket') {
                throw new Error('โหมดนี้ไม่รองรับบอท');
            }
            if (roomManager.isRoomGameInProgress(room)) {
                throw new Error('เกมเริ่มไปแล้ว ไม่สามารถเพิ่มบอทได้');
            }

            const needed = Math.max(0, 4 - room.players.length);
            if (needed === 0) {
                throw new Error('ห้องมีผู้เล่นพอสำหรับเริ่มเกมแล้ว');
            }

            const botNames = ['บอทสมชาย 🤖', 'บอทสมหญิง 🤖', 'บอทสมศักดิ์ 🤖', 'บอทวิชัย 🤖', 'บอทปราณี 🤖'];
            const botAvatars = ['🤖', '👻', '🦊', '🐼', '👽'];
            const botColors = ['#f39c12', '#9b59b6', '#e74c3c', '#2ecc71', '#1abc9c'];

            for (let i = 0; i < needed; i++) {
                const botId = `bot_${uuidv4()}`;
                const botName = botNames[i % botNames.length] + ' ' + botId.substring(botId.length - 4);
                
                // Create player
                await playerManager.createOrGetPlayer(botId, { approved: true });
                await playerManager.updatePlayerName(botId, botName);
                await playerManager.updatePlayerColor(botId, botColors[i % botColors.length]);
                await playerManager.updatePlayerAvatar(botId, botAvatars[i % botAvatars.length]);

                // Join the bot to the room
                const botSocketId = `bot_socket_${uuidv4()}`;
                roomManager.joinRoom(roomId, botId, botSocketId, null, { bypassLock: true });
            }

            // Broadcast roomUpdate
            io.to(roomId).emit('roomUpdate', {
                ...buildRoomUpdatePayload(room)
            });
            broadcastRoomList();

            if (typeof callback === 'function') {
                callback({ success: true });
            }
        } catch (error) {
            console.error('Error adding bots:', error);
            if (typeof callback === 'function') {
                callback({ success: false, error: error.message });
            }
        }
    });

    safeOn(socket, 'poker_addBots', async function(data, callback) {
        const done = typeof callback === 'function' ? callback : function() {};
        try {
            const roomId = data?.roomId || socket.roomId;
            const adminPlayerId = socket.playerId;
            const room = roomManager.getRoom(roomId);

            if (!room) throw new Error('ไม่พบห้อง');
            roomManager.repairRoomGameMode(room);
            if (!isPokerMode(room.settings.gameMode)) {
                const hinted = roomManager.inferGameModeFromRoomData({
                    gameMode: room.settings.gameMode,
                    name: room.name
                });
                if (isPokerMode(hinted)) room.settings.gameMode = hinted;
            }
            if (!isPokerMode(room.settings.gameMode)) throw new Error('โหมดนี้เพิ่มบอทไม่ได้');
            if (room.admin !== adminPlayerId && !isSiteAdminPlayer(adminPlayerId)) {
                throw new Error('เฉพาะหัวหน้าห้องหรือแอดมินที่เพิ่มบอทได้');
            }
            if (roomManager.isRoomGameInProgress(room)) {
                throw new Error('เกมเริ่มไปแล้ว เพิ่มบอทไม่ได้');
            }
            if (room.settings.pokerTableType === 'cash') {
                throw new Error('โต๊ะเงินจริงใส่บอทไม่ได้ เปลี่ยนเป็นโต๊ะเล่นสนุกก่อน');
            }
            if (pokerBotAddInFlight.has(room.roomId)) {
                throw new Error('กำลังเพิ่มบอทอยู่ รอสักครู่');
            }

            const seatCap = botSeatCap(room, Number(getGameEngine(room.settings.gameMode)?.maxPlayers || 10), data?.count);
            const remaining = Math.max(0, seatCap - room.players.length);
            const wanted = Math.min(remaining, Math.max(1, Math.floor(Number(data?.count) || 1)));
            if (!remaining) throw new Error('ห้องเต็มแล้ว');

            const botNames = ['บอทสมชาย', 'บอทสมหญิง', 'บอทสมศักดิ์', 'บอทวิชัย', 'บอทปราณี', 'บอทมานี', 'บอทชูใจ', 'บอทสายฝน'];
            const botAvatars = ['🤖', '👻', '🦊', '🐼', '👽', '🐸', '🐯', '🦄'];
            const botColors = ['#f39c12', '#9b59b6', '#e74c3c', '#2ecc71', '#1abc9c', '#3498db', '#e67e22', '#8e44ad'];

            // กันกดรัว: ระหว่าง await ด้านล่าง อีก request อาจเข้ามาเพิ่มซ้อนจนเกินที่นั่ง
            pokerBotAddInFlight.add(room.roomId);
            let added = 0;
            try {
                for (let i = 0; i < wanted; i += 1) {
                    // เช็คใหม่ทุกรอบ — ระหว่าง await อาจมีคนเข้าห้อง/กดเริ่มเกม/สลับเป็นโต๊ะเงินจริง
                    if (roomManager.getRoom(roomId) !== room) break;
                    if (roomManager.isRoomGameInProgress(room)) break;
                    if (room.settings.pokerTableType === 'cash') break;
                    if (room.players.length >= seatCap) break;

                    const botId = `bot_${uuidv4()}`;
                    const botName = `${botNames[i % botNames.length]} ${botId.slice(-4)}`;
                    await playerManager.createOrGetPlayer(botId, { approved: true });
                    await playerManager.updatePlayerName(botId, botName);
                    await playerManager.updatePlayerColor(botId, botColors[i % botColors.length]);
                    await playerManager.updatePlayerAvatar(botId, botAvatars[i % botAvatars.length]);
                    if (roomManager.isRoomGameInProgress(room) || room.players.length >= seatCap) break;
                    const botSocketId = `bot_socket_${uuidv4()}`;
                    roomManager.joinRoom(roomId, botId, botSocketId, null, { bypassLock: true });
                    added += 1;
                }
            } finally {
                pokerBotAddInFlight.delete(room.roomId);
            }

            io.to(roomId).emit('roomUpdate', buildRoomUpdatePayload(room));
            broadcastRoomList();
            done({ success: true, added });
        } catch (error) {
            console.error('Error adding poker bots:', error);
            done({ success: false, error: error.message || 'เพิ่มบอทไม่สำเร็จ' });
        }
    });

    // ==================== POK DENG ====================

    safeOn(socket, 'pokdeng_requestState', function(data) {
        const room = getSocketRoom(socket, 'pokdeng');
        const playerId = socket.playerId;
        if (!room || (data?.roomId && data.roomId !== room.roomId) || (data?.playerId && data.playerId !== playerId)) {
            return;
        }
        pokdengRuntime.emitState(room, socket.id, playerId);
        pokdengRuntime.scheduleBots(room);
    });

    function handlePokDengCommand(socket, callback, run) {
        const done = typeof callback === 'function' ? callback : function() {};
        const room = getSocketRoom(socket, 'pokdeng');
        if (!room) {
            done({ success: false, error: 'ไม่พบโต๊ะป๊อกเด้ง' });
            return;
        }
        try {
            run(room, socket.playerId);
            pokdengRuntime.emitRoomState(room);
            done({ success: true });
        } catch (error) {
            done({ success: false, error: error.message || 'ทำรายการไม่สำเร็จ' });
        }
    }

    function pokdengContext(data) {
        return { step: data?.step, phase: data?.phase || null, handNumber: data?.handNumber };
    }

    safeOn(socket, 'pokdeng_bet', function(data, callback) {
        handlePokDengCommand(socket, callback, (room, playerId) =>
            pokdengRuntime.engine.submitBet(room, playerId, data?.amount, pokdengContext(data)));
    });

    safeOn(socket, 'pokdeng_skip', function(data, callback) {
        handlePokDengCommand(socket, callback, (room, playerId) =>
            pokdengRuntime.engine.submitSkip(room, playerId, pokdengContext(data)));
    });

    safeOn(socket, 'pokdeng_rebuy', function(data, callback) {
        handlePokDengCommand(socket, callback, (room, playerId) =>
            pokdengRuntime.engine.submitRebuy(room, playerId));
    });

    safeOn(socket, 'pokdeng_sitin', function(data, callback) {
        handlePokDengCommand(socket, callback, (room, playerId) =>
            pokdengRuntime.engine.submitSitIn(room, playerId));
    });

    safeOn(socket, 'pokdeng_draw', function(data, callback) {
        handlePokDengCommand(socket, callback, (room, playerId) =>
            pokdengRuntime.engine.submitDraw(room, playerId, data?.draw === true, pokdengContext(data)));
    });

    safeOn(socket, 'pokdeng_dealer', function(data, callback) {
        handlePokDengCommand(socket, callback, (room, playerId) =>
            pokdengRuntime.engine.submitDealerDecision(room, playerId, data?.draw === true, pokdengContext(data)));
    });

    // เจ้ามือ "จับ" ขา 3 ใบ / 2 ใบ ก่อนจั่ว
    safeOn(socket, 'pokdeng_dealer_catch', function(data, callback) {
        handlePokDengCommand(socket, callback, (room, playerId) =>
            pokdengRuntime.engine.submitDealerCatch(room, playerId, data?.group, pokdengContext(data)));
    });

    safeOn(socket, 'pokdeng_next', function(data, callback) {
        handlePokDengCommand(socket, callback, (room, playerId) =>
            pokdengRuntime.engine.nextHand(room, playerId));
    });

    // ดูผลจบแล้วกด "พร้อม" — คนจริงพร้อมครบ = มือต่อไปเลย ไม่ต้องรอนาฬิกา
    safeOn(socket, 'pokdeng_ready', function(data, callback) {
        handlePokDengCommand(socket, callback, (room, playerId) =>
            pokdengRuntime.engine.submitReady(room, playerId));
    });

    safeOn(socket, 'pokdeng_end', function(data, callback) {
        handlePokDengCommand(socket, callback, (room, playerId) =>
            pokdengRuntime.engine.endTable(room, playerId));
    });

    safeOn(socket, 'pokdeng_rotate', function(data, callback) {
        handlePokDengCommand(socket, callback, (room, playerId) =>
            pokdengRuntime.engine.setRotateDealer(room, playerId, data?.enabled === true));
    });

    safeOn(socket, 'pokdeng_admin_reveal', function() {
        const room = getSocketRoom(socket, 'pokdeng');
        if (!room) return;
        // ส่องไพ่ได้เฉพาะแอดมินเว็บ — หัวห้องเป็นเจ้ามือ/ผู้เล่นด้วย ปล่อยให้ส่องคือโกง
        if (!isSiteAdminPlayer(socket.playerId)) {
            io.to(socket.id).emit('pokdeng_admin_reveal_denied');
            return;
        }
        const requester = playerManager.getPlayer(socket.playerId);
        addServerLog(io, 'admin', room.roomId, `${requester?.playerName || socket.playerId} ใช้ /m ดูไพ่ป๊อกเด้งทั้งโต๊ะ`, 'warning',
            { gameMode: 'pokdeng', meta: { event: 'pokdeng_admin_reveal', playerId: socket.playerId } });
        io.to(socket.id).emit('pokdeng_admin_reveal', pokdengRuntime.adminRevealPayload(room));
    });

    safeOn(socket, 'pokdeng_addBots', async function(data, callback) {
        const done = typeof callback === 'function' ? callback : function() {};
        const inFlight = pokdengRuntime.botAddInFlight;
        try {
            const roomId = data?.roomId || socket.roomId;
            const adminPlayerId = socket.playerId;
            const room = roomManager.getRoom(roomId);
            if (!room) throw new Error('ไม่พบห้อง');
            if (room.settings.gameMode !== 'pokdeng') throw new Error('โหมดนี้เพิ่มบอทไม่ได้');
            if (room.admin !== adminPlayerId && !isSiteAdminPlayer(adminPlayerId)) {
                throw new Error('เฉพาะหัวหน้าห้องหรือแอดมินที่เพิ่มบอทได้');
            }
            if (roomManager.isRoomGameInProgress(room)) throw new Error('เกมเริ่มไปแล้ว เพิ่มบอทไม่ได้');
            if (inFlight.has(room.roomId)) throw new Error('กำลังเพิ่มบอทอยู่ รอสักครู่');

            const seatCap = botSeatCap(room, 10, data?.count);
            const remaining = Math.max(0, seatCap - room.players.length);
            if (!remaining) throw new Error('ห้องเต็มแล้ว');
            const wanted = Math.min(remaining, Math.max(1, Math.floor(Number(data?.count) || 1)));
            const botNames = ['บอทสมชาย', 'บอทสมหญิง', 'บอทสมศักดิ์', 'บอทวิชัย', 'บอทปราณี', 'บอทมานี', 'บอทชูใจ', 'บอทสายฝน'];
            const botAvatars = ['🤖', '👻', '🦊', '🐼', '👽', '🐸', '🐯', '🦄'];
            const botColors = ['#f39c12', '#9b59b6', '#e74c3c', '#2ecc71', '#1abc9c', '#3498db', '#e67e22', '#8e44ad'];

            inFlight.add(room.roomId);
            let added = 0;
            try {
                for (let i = 0; i < wanted; i += 1) {
                    if (roomManager.getRoom(roomId) !== room) break;
                    if (roomManager.isRoomGameInProgress(room) || room.players.length >= seatCap) break;
                    const botId = `bot_${uuidv4()}`;
                    const slot = room.players.length % botNames.length;
                    await playerManager.createOrGetPlayer(botId, { approved: true });
                    await playerManager.updatePlayerName(botId, `${botNames[slot]} ${botId.slice(-4)}`);
                    await playerManager.updatePlayerColor(botId, botColors[slot]);
                    await playerManager.updatePlayerAvatar(botId, botAvatars[slot]);
                    if (roomManager.isRoomGameInProgress(room) || room.players.length >= seatCap) break;
                    roomManager.joinRoom(roomId, botId, `bot_socket_${uuidv4()}`, null, { bypassLock: true });
                    added += 1;
                }
            } finally {
                inFlight.delete(room.roomId);
            }
            io.to(roomId).emit('roomUpdate', buildRoomUpdatePayload(room));
            broadcastRoomList();
            done({ success: true, added });
        } catch (error) {
            done({ success: false, error: error.message || 'เพิ่มบอทไม่สำเร็จ' });
        }
    });
    // ==================== END POK DENG ====================

    // ===== SETTHI (เศรษฐี) =====
    // state ส่งทีละ socket ผ่าน setthiRuntime.emitState · ลำดับกองการ์ดอยู่ฝั่งเซิร์ฟเวอร์
    // ทุกคำสั่งตรวจตา/เฟส/เงิน/กติกาใน engine — client แก้ JS ก็โกงไม่ได้

    safeOn(socket, 'setthi_requestState', function(data) {
        const room = getSocketRoom(socket, 'setthi');
        const playerId = socket.playerId;
        if (!room || (data?.roomId && data.roomId !== room.roomId) || (data?.playerId && data.playerId !== playerId)) {
            return;
        }
        setthiRuntime.emitState(room, socket.id, playerId);
        setthiRuntime.scheduleBots(room);
    });

    function handleSetthiCommand(socket, callback, run) {
        const done = typeof callback === 'function' ? callback : function() {};
        const room = getSocketRoom(socket, 'setthi');
        if (!room) {
            done({ success: false, error: 'ไม่พบโต๊ะเศรษฐี' });
            return;
        }
        try {
            run(room, socket.playerId);
            setthiRuntime.emitRoomState(room);
            done({ success: true });
        } catch (error) {
            done({ success: false, error: error.message || 'ทำรายการไม่สำเร็จ' });
        }
    }

    function setthiContext(data) {
        return { seq: Number.isFinite(Number(data?.seq)) ? Number(data.seq) : null };
    }

    function setthiSquare(data) {
        return Number.isInteger(Number(data?.square)) ? Number(data.square) : -1;
    }

    safeOn(socket, 'setthi_roll', function(data, callback) {
        handleSetthiCommand(socket, callback, (room, playerId) => setthiRuntime.engine.rollDice(room, playerId, setthiContext(data)));
    });
    // กดค้างทอย: เซิร์ฟเวอร์จับเวลาเอง ส่งพารามิเตอร์เข็มให้คนทอยคนเดียว (ผ่าน ack) · เวลาจาก client ที่เพี้ยนถูกหนีบ
    safeOn(socket, 'setthi_rollHoldStart', function(data, callback) {
        const done = typeof callback === 'function' ? callback : function() {};
        const room = getSocketRoom(socket, 'setthi');
        if (!room) { done({ success: false, error: 'ไม่พบโต๊ะเศรษฐี' }); return; }
        try {
            const meter = setthiRuntime.engine.startRollHold(room, socket.playerId, setthiContext(data));
            setthiRuntime.emitRoomState(room);
            done({ success: true, meter });
        } catch (error) {
            done({ success: false, error: error.message || 'ทำรายการไม่สำเร็จ' });
        }
    });
    safeOn(socket, 'setthi_rollRelease', function(data, callback) {
        handleSetthiCommand(socket, callback, (room, playerId) => setthiRuntime.engine.releaseRoll(room, playerId, Number(data?.elapsedMs)));
    });
    safeOn(socket, 'setthi_rollHoldCancel', function(data, callback) {
        handleSetthiCommand(socket, callback, (room, playerId) => setthiRuntime.engine.cancelRollHold(room, playerId));
    });
    socket.on('disconnect', function() {
        if (startup.getPhase() === 'stopping') return;
        // หลุดระหว่างกดค้าง = ยกเลิกการกดค้าง (ตาหมดเวลาก็ทอยปกติให้)
        try {
            const room = socket.roomId ? roomManager.getRoom(socket.roomId) : null;
            if (room && room.settings && room.settings.gameMode === 'setthi' && setthiRuntime.engine.cancelRollHold(room, socket.playerId)) {
                setthiRuntime.emitRoomState(room);
            }
        } catch (error) {
            reportGameError(socket.roomId || null, '[setthi] cancel hold on disconnect failed', error);
            console.error('[setthi] cancel hold on disconnect failed:', error.message);
        }
    });
    safeOn(socket, 'setthi_useEscape', function(data, callback) {
        handleSetthiCommand(socket, callback, (room, playerId) => setthiRuntime.engine.useEscape(room, playerId, setthiContext(data)));
    });
    safeOn(socket, 'setthi_payIsland', function(data, callback) {
        handleSetthiCommand(socket, callback, (room, playerId) => setthiRuntime.engine.payIsland(room, playerId, setthiContext(data)));
    });
    safeOn(socket, 'setthi_build', function(data, callback) {
        handleSetthiCommand(socket, callback, (room, playerId) => setthiRuntime.engine.buildTo(room, playerId, Number(data?.level), setthiContext(data)));
    });
    safeOn(socket, 'setthi_pass', function(data, callback) {
        handleSetthiCommand(socket, callback, (room, playerId) => setthiRuntime.engine.passBuild(room, playerId, setthiContext(data)));
    });
    safeOn(socket, 'setthi_takeover', function(data, callback) {
        handleSetthiCommand(socket, callback, (room, playerId) => setthiRuntime.engine.acceptTakeover(room, playerId, setthiContext(data)));
    });
    safeOn(socket, 'setthi_declineTakeover', function(data, callback) {
        handleSetthiCommand(socket, callback, (room, playerId) => setthiRuntime.engine.declineTakeover(room, playerId, setthiContext(data)));
    });
    safeOn(socket, 'setthi_pick', function(data, callback) {
        handleSetthiCommand(socket, callback, (room, playerId) => setthiRuntime.engine.pickSquare(room, playerId, setthiSquare(data), setthiContext(data)));
    });
    safeOn(socket, 'setthi_skipPick', function(data, callback) {
        handleSetthiCommand(socket, callback, (room, playerId) => setthiRuntime.engine.skipPick(room, playerId, setthiContext(data)));
    });
    safeOn(socket, 'setthi_sell', function(data, callback) {
        handleSetthiCommand(socket, callback, (room, playerId) => setthiRuntime.engine.sellSquare(room, playerId, setthiSquare(data)));
    });
    safeOn(socket, 'setthi_fast', function(data, callback) {
        handleSetthiCommand(socket, callback, (room, playerId) => setthiRuntime.engine.setFast(room, playerId, data?.on === true));
    });
    safeOn(socket, 'setthi_end', function(data, callback) {
        handleSetthiCommand(socket, callback, (room, playerId) => setthiRuntime.engine.endGame(room, playerId));
    });
    // เมนูทดสอบ /m: แอดมินเว็บหรือหัวห้อง · เกมนี้ไม่บันทึกสถิติ
    // ไม่ส่งข้อความเข้าแชทห้อง (เจ้าของสั่ง "ไม่ต้องแจ้งเตือนตรงนี้") — ลงแค่บันทึกแอดมิน + ป้าย 🛠 เล็ก ๆ ที่แถบคนใช้
    function handleSetthiDebug(socket, callback, label, run) {
        let note = '';
        const done = typeof callback === 'function' ? callback : function() {};
        // ack กลับไปที่คนกดคนเดียว พร้อมข้อความยืนยัน (แสดงในเมนูของคนนั้นเท่านั้น)
        const reply = res => done(res && res.success ? { ...res, note } : res);
        handleSetthiCommand(socket, reply, (room, playerId) => {
            if (!setthiRuntime.canDebug(room, playerId)) throw new Error('/m ใช้ได้เฉพาะแอดมินหรือหัวห้อง');
            note = run(room, playerId) || '';
            if (!note) return;
            const requester = playerManager.getPlayer(playerId);
            const name = requester?.playerName || playerId;
            addServerLog(io, 'admin', room.roomId, `${name} ${note} (/m เศรษฐี)`, 'warning', { gameMode: 'setthi', meta: { event: 'setthi_debug_' + label, playerId, ...roundMarks(room) } });
        });
    }
    safeOn(socket, 'setthi_debug_dice', function(data, callback) {
        handleSetthiDebug(socket, callback, 'dice', (room, playerId) => {
            const before = { ...((room.gameState.debug || {})[playerId] || {}) };
            const opts = {};
            if (typeof data?.six === 'boolean') opts.six = data.six;
            if (typeof data?.doubles === 'boolean') opts.doubles = data.doubles;
            setthiRuntime.engine.setDebugDice(room, playerId, opts);
            const after = room.gameState.debug[playerId] || {};
            const parts = [];
            if (!!after.six !== !!before.six) parts.push(`${after.six ? 'เปิด' : 'ปิด'} ทอยได้ 6+6 ทุกครั้ง`);
            if (!!after.doubles !== !!before.doubles) parts.push(`${after.doubles ? 'เปิด' : 'ปิด'} ได้ดับเบิลทุกครั้ง`);
            return parts.join(' · ');
        });
    });
    safeOn(socket, 'setthi_debug_mint', function(data, callback) {
        handleSetthiDebug(socket, callback, 'mint', (room, playerId) => {
            const amount = Number(data?.amount);
            setthiRuntime.engine.debugMint(room, playerId, amount);
            return `เสกเงิน +฿${amount.toLocaleString('en-US')}`;
        });
    });
    // เมนูทดสอบแบบเต็ม: { action, target?, square?, level?, amount?, a?, b?, land?, cardId?, now?, mult?, on?, type?, minutes?, bank? }
    // engine ตรวจค่าทุกตัวเอง · ส่งต่อเฉพาะฟิลด์ที่รู้จัก
    safeOn(socket, 'setthi_debug', function(data, callback) {
        const action = String(data?.action || '');
        handleSetthiDebug(socket, callback, action || 'unknown', (room, playerId) => {
            if (!setthiRuntime.engine.DEBUG_ACTIONS.includes(action)) throw new Error('ไม่รู้จักคำสั่งทดสอบ');
            const args = {};
            ['square', 'level', 'amount', 'a', 'b', 'mult', 'minutes'].forEach(k => { if (data && data[k] !== undefined) args[k] = Number(data[k]); });
            ['land', 'now', 'on', 'bank', 'six', 'doubles'].forEach(k => { if (data && typeof data[k] === 'boolean') args[k] = data[k]; });
            ['target', 'cardId', 'type'].forEach(k => { if (data && typeof data[k] === 'string') args[k] = data[k].slice(0, 80); });
            return setthiRuntime.engine.debugAction(room, playerId, action, args);
        });
    });
    // /m 🪙 เสกเหรียญทอง / ล้างสกิล — แอดมินเว็บเท่านั้น (หัวห้องไม่ได้: เหรียญเป็นข้อมูลถาวร) · ไม่แตะเกมที่เล่นอยู่
    safeOn(socket, 'setthi_debug_gold', function(data, callback) {
        const done = typeof callback === 'function' ? callback : function() {};
        const playerId = socket.playerId;
        if (!playerId || !isSiteAdminPlayer(playerId)) { done({ success: false, error: 'เฉพาะแอดมินเว็บ' }); return; }
        const result = setthiGoldDebug(playerId, String(data?.action || ''), data?.amount);
        if (result.ok) done({ success: true, granted: result.granted, refund: result.refund, profile: result.profile });
        else done({ success: false, error: result.error || 'ไม่สำเร็จ' });
    });
    if (process.env.SETTHI_TEST_HOOKS === '1') {
        // เทสเท่านั้น — ไม่ลงทะเบียนเลยถ้าไม่ได้ตั้ง env
        safeOn(socket, 'setthi_testSetup', function(data, callback) {
            handleSetthiCommand(socket, callback, room => setthiRuntime.testSetup(room, data && data.spec));
        });
    }

    safeOn(socket, 'setthi_addBots', async function(data, callback) {
        const done = typeof callback === 'function' ? callback : function() {};
        const inFlight = setthiRuntime.botAddInFlight;
        try {
            const roomId = data?.roomId || socket.roomId;
            const adminPlayerId = socket.playerId;
            const room = roomManager.getRoom(roomId);
            if (!room) throw new Error('ไม่พบห้อง');
            if (room.settings.gameMode !== 'setthi') throw new Error('โหมดนี้เพิ่มบอทไม่ได้');
            if (room.admin !== adminPlayerId && !isSiteAdminPlayer(adminPlayerId)) {
                throw new Error('เฉพาะหัวหน้าห้องหรือแอดมินที่เพิ่มบอทได้');
            }
            if (roomManager.isRoomGameInProgress(room)) throw new Error('เกมเริ่มไปแล้ว เพิ่มบอทไม่ได้');
            if (inFlight.has(room.roomId)) throw new Error('กำลังเพิ่มบอทอยู่ รอสักครู่');

            const seatCap = botSeatCap(room, setthiRuntime.engine.maxPlayers, data?.count);
            const remaining = Math.max(0, seatCap - room.players.length);
            if (!remaining) throw new Error('ห้องเต็มแล้ว');
            const wanted = Math.min(remaining, Math.max(1, Math.floor(Number(data?.count) || 1)));
            const botNames = ['บอทเสี่ยหนุ่ม', 'บอทเจ๊ทองคำ', 'บอทป๋าที่ดิน', 'บอทน้าเงินล้าน', 'บอทพี่นายหน้า', 'บอทคุณนายบ้านสวย'];
            const botAvatars = ['🤖', '🦊', '🐼', '🐯', '🦁', '🐵'];
            const botColors = ['#f39c12', '#e74c3c', '#3498db', '#2ecc71', '#9b59b6', '#e67e22'];

            inFlight.add(room.roomId);
            let added = 0;
            try {
                for (let i = 0; i < wanted; i += 1) {
                    if (roomManager.getRoom(roomId) !== room) break;
                    if (roomManager.isRoomGameInProgress(room) || room.players.length >= seatCap) break;
                    const botId = `bot_${uuidv4()}`;
                    const slot = room.players.length % botNames.length;
                    await playerManager.createOrGetPlayer(botId, { approved: true });
                    await nameBot(botId, botNames[slot]);
                    await playerManager.updatePlayerColor(botId, botColors[slot]);
                    await playerManager.updatePlayerAvatar(botId, botAvatars[slot]);
                    if (roomManager.isRoomGameInProgress(room) || room.players.length >= seatCap) break;
                    roomManager.joinRoom(roomId, botId, `bot_socket_${uuidv4()}`, null, { bypassLock: true });
                    added += 1;
                }
            } finally {
                inFlight.delete(room.roomId);
            }
            io.to(roomId).emit('roomUpdate', buildRoomUpdatePayload(room));
            broadcastRoomList();
            done({ success: true, added });
        } catch (error) {
            done({ success: false, error: error.message || 'เพิ่มบอทไม่สำเร็จ' });
        }
    });
    // ===== END SETTHI =====

    // ===== CODENAMES (สายลับคำใบ้) =====
    // กุญแจกระดานส่งทีละ socket ผ่าน codenamesRuntime.emitState เท่านั้น — ห้าม broadcast ทั้งห้อง

    safeOn(socket, 'codenames_requestState', function(data) {
        const room = getSocketRoom(socket, 'codenames');
        const playerId = socket.playerId;
        if (!room || (data?.roomId && data.roomId !== room.roomId) || (data?.playerId && data.playerId !== playerId)) {
            return;
        }
        // หน้าจบ: ถ้าตัวจับเวลากลับห้องหายไป (รีสตาร์ต) ตั้งใหม่ · มีอยู่แล้วไม่ทับ นับต่อจากเดิม
        if (room.gameState?.phase === 'finished') codenamesRuntime.recover(room);
        codenamesRuntime.emitState(room, socket.id, playerId);
    });

    function handleCodenamesCommand(socket, callback, run) {
        const done = typeof callback === 'function' ? callback : function() {};
        const room = getSocketRoom(socket, 'codenames');
        if (!room) {
            done({ success: false, error: 'ไม่พบห้องสายลับคำใบ้' });
            return;
        }
        try {
            run(room, socket.playerId);
            codenamesRuntime.emitRoomState(room);
            done({ success: true });
        } catch (error) {
            done({ success: false, error: error.message || 'ทำรายการไม่สำเร็จ' });
        }
    }

    function codenamesContext(data) {
        return { step: data?.step };
    }

    function handleCodenamesLobbyCommand(socket, callback, run) {
        const done = typeof callback === 'function' ? callback : function() {};
        const room = getSocketRoom(socket, 'codenames');
        if (!room) {
            done({ success: false, error: 'ไม่พบห้องสายลับคำใบ้' });
            return;
        }
        if (room.gameStarting) {
            done({ success: false, error: 'กำลังเริ่มเกม รอสักครู่' });
            return;
        }
        try {
            run(room, socket.playerId);
            roomManager.schedulePersistRooms();
            io.to(room.roomId).emit('roomUpdate', buildRoomUpdatePayload(room));
            done({ success: true });
        } catch (error) {
            done({ success: false, error: error.message || 'ทำรายการไม่สำเร็จ' });
        }
    }

    safeOn(socket, 'codenames_pickTeam', function(data, callback) {
        handleCodenamesLobbyCommand(socket, callback, (room, playerId) =>
            codenamesRuntime.pickTeam(room, playerId, { team: data?.team, role: data?.role }));
    });

    safeOn(socket, 'codenames_shuffleTeams', function(data, callback) {
        handleCodenamesLobbyCommand(socket, callback, (room, playerId) => {
            codenamesRuntime.shuffleTeams(room, playerId);
            sendChatMessageToRoom(io, room.roomId, 'System', '🎲 สุ่มทีมใหม่แล้ว — ดูว่าตัวเองอยู่ทีมไหน', '#f5c86b');
        });
    });

    safeOn(socket, 'codenames_clue', function(data, callback) {
        handleCodenamesCommand(socket, callback, (room, playerId) => {
            const word = typeof data?.word === 'string' ? data.word : '';
            // คำใบ้ทุกคนเห็น — ใช้คำต้องห้ามชุดเดียวกับแชท
            if (gameSettingsManager.filterProfanity(word) !== word) throw new Error('คำนี้ใช้เป็นคำใบ้ไม่ได้');
            codenamesRuntime.engine.submitClue(room, playerId, { word, number: data?.number }, codenamesContext(data), Date.now());
        });
    });

    safeOn(socket, 'codenames_propose', function(data, callback) {
        handleCodenamesCommand(socket, callback, (room, playerId) =>
            codenamesRuntime.engine.proposeCard(room, playerId, data?.index, codenamesContext(data), Date.now()));
    });

    safeOn(socket, 'codenames_reveal', function(data, callback) {
        handleCodenamesCommand(socket, callback, (room, playerId) =>
            codenamesRuntime.engine.confirmReveal(room, playerId, data?.index, codenamesContext(data), Date.now()));
    });

    safeOn(socket, 'codenames_endTurn', function(data, callback) {
        handleCodenamesCommand(socket, callback, (room, playerId) =>
            codenamesRuntime.engine.endTurn(room, playerId, codenamesContext(data), Date.now()));
    });

    // หัวหน้าห้องข้ามเทิร์นที่ค้าง (คน AFK ตอนปิดนาฬิกา) — ได้หลังเฟสนั้นนานเกินกำหนดเท่านั้น
    safeOn(socket, 'codenames_hostSkip', function(data, callback) {
        handleCodenamesCommand(socket, callback, (room, playerId) =>
            codenamesRuntime.hostSkipTurn(room, playerId, codenamesContext(data)));
    });

    // หัวหน้าอีกทีมทักว่าคำใบ้ผิดกติกา (ทีมละ 1 ครั้ง) → จบเทิร์น + ได้ปิดคำตัวเอง 1 ใบ
    safeOn(socket, 'codenames_flag', function(data, callback) {
        handleCodenamesCommand(socket, callback, (room, playerId) =>
            codenamesRuntime.engine.flagClue(room, playerId, codenamesContext(data), Date.now()));
    });

    // หัวหน้าปิดคำ: โหมดร่วมมือ (ตาฝ่ายตรงข้าม) หรือโบนัสทักท้วง
    safeOn(socket, 'codenames_cover', function(data, callback) {
        handleCodenamesCommand(socket, callback, (room, playerId) =>
            codenamesRuntime.engine.coverCard(room, playerId, data?.index, codenamesContext(data), Date.now()));
    });
    // ===== END CODENAMES =====

    // ===== WAVELENGTH (คลื่นความคิด) =====
    // ทุกคำสั่งเช็คฝั่งเซิร์ฟเวอร์ (ใครเป็นผู้ใบ้ เฟส รอบ) · state ส่งทีละ socket เพราะเป้าลับเห็นแค่ผู้ใบ้

    safeOn(socket, 'wavelength_requestState', function(data) {
        const room = getSocketRoom(socket, 'wavelength');
        const playerId = socket.playerId;
        if (!room || (data?.roomId && data.roomId !== room.roomId) || (data?.playerId && data.playerId !== playerId)) {
            return;
        }
        wavelengthRuntime.emitState(room, socket.id, playerId);
    });

    function handleWavelengthCommand(socket, callback, run) {
        const done = typeof callback === 'function' ? callback : function() {};
        const room = getSocketRoom(socket, 'wavelength');
        if (!room) {
            done({ success: false, error: 'ไม่พบห้องคลื่นความคิด' });
            return;
        }
        try {
            run(room, socket.playerId);
            wavelengthRuntime.emitRoomState(room);
            done({ success: true });
        } catch (error) {
            done({ success: false, error: error.message || 'ทำรายการไม่สำเร็จ' });
        }
    }

    function wavelengthContext(data) {
        return { round: data?.round, phase: data?.phase || null };
    }

    safeOn(socket, 'wavelength_pickCard', function(data, callback) {
        handleWavelengthCommand(socket, callback, (room, playerId) =>
            wavelengthRuntime.engine.pickCard(room, playerId, data?.index, wavelengthContext(data)));
    });

    safeOn(socket, 'wavelength_reroll', function(data, callback) {
        handleWavelengthCommand(socket, callback, (room, playerId) =>
            wavelengthRuntime.engine.rerollCards(room, playerId, wavelengthContext(data)));
    });

    safeOn(socket, 'wavelength_clue', function(data, callback) {
        handleWavelengthCommand(socket, callback, (room, playerId) =>
            wavelengthRuntime.engine.submitClue(room, playerId, typeof data?.text === 'string' ? data.text.slice(0, 200) : '', wavelengthContext(data)));
    });

    // ลากเข็ม: เก็บตำแหน่งล่าสุดไว้ (หมดเวลาจะล็อกให้ตรงนี้) — ไม่กระจายให้ใคร ตำแหน่งเข็มเป็นความลับจนเปิด
    safeOn(socket, 'wavelength_pin', function(data, callback) {
        const done = typeof callback === 'function' ? callback : function() {};
        const room = getSocketRoom(socket, 'wavelength');
        if (!room) return done({ success: false, error: 'ไม่พบห้องคลื่นความคิด' });
        try {
            wavelengthRuntime.movePin(room, socket.playerId, data?.value, wavelengthContext(data));
            done({ success: true });
        } catch (error) {
            done({ success: false, error: error.message || 'ขยับเข็มไม่สำเร็จ' });
        }
    });

    safeOn(socket, 'wavelength_lock', function(data, callback) {
        handleWavelengthCommand(socket, callback, (room, playerId) =>
            wavelengthRuntime.engine.lockPin(room, playerId, data?.value, wavelengthContext(data)));
    });

    // ทีมตรงข้ามทาย ⬅️/➡️ ว่าเป้าอยู่ซ้ายหรือขวาของเข็มที่ล็อก
    safeOn(socket, 'wavelength_vote', function(data, callback) {
        handleWavelengthCommand(socket, callback, (room, playerId) =>
            wavelengthRuntime.engine.voteSide(room, playerId, data?.side, wavelengthContext(data)));
    });

    safeOn(socket, 'wavelength_unlock', function(data, callback) {
        handleWavelengthCommand(socket, callback, (room, playerId) =>
            wavelengthRuntime.engine.unlockPin(room, playerId, wavelengthContext(data)));
    });

    safeOn(socket, 'wavelength_next', function(data, callback) {
        handleWavelengthCommand(socket, callback, (room, playerId) =>
            wavelengthRuntime.engine.nextRound(room, playerId, wavelengthContext(data)));
    });

    safeOn(socket, 'wavelength_skip', function(data, callback) {
        handleWavelengthCommand(socket, callback, (room, playerId) =>
            wavelengthRuntime.engine.skipPhase(room, playerId, wavelengthContext(data)));
    });

    safeOn(socket, 'wavelength_end', function(data, callback) {
        handleWavelengthCommand(socket, callback, (room, playerId) =>
            wavelengthRuntime.engine.endGame(room, playerId));
    });
    // ===== END WAVELENGTH =====

    // ===== PARTY (ใครน่าจะ… / ไม่เคย / ไพ่วงเหล้า) =====
    // โหวตเก็บที่เซิร์ฟเวอร์ ส่งกลับเฉพาะของตัวเอง · ทุกคำสั่งเช็ค step กันกดจากจอเก่า
    safeOn(socket, 'party_requestState', function(data) {
        const room = getSocketRoom(socket, 'party');
        if (!room || (data?.roomId && data.roomId !== room.roomId)) return;
        partyRuntime.emitState(room, socket.id, socket.playerId);
    });
    function handlePartyCommand(socket, callback, run) {
        const done = typeof callback === 'function' ? callback : function() {};
        const room = getSocketRoom(socket, 'party');
        if (!room) return done({ success: false, error: 'ไม่พบห้องเกมนี้' });
        try {
            run(room, socket.playerId);
            partyRuntime.emitRoomState(room);
            done({ success: true });
        } catch (error) {
            done({ success: false, error: error.message || 'ทำรายการไม่สำเร็จ' });
        }
    }
    const partyContext = data => ({ step: data?.step });
    safeOn(socket, 'party_vote', function(data, callback) {
        handlePartyCommand(socket, callback, (room, playerId) => partyRuntime.engine.submitVote(room, playerId, typeof data?.value === 'string' ? data.value.slice(0, 80) : null, partyContext(data)));
    });
    safeOn(socket, 'party_next', function(data, callback) {
        handlePartyCommand(socket, callback, (room, playerId) => partyRuntime.engine.nextRound(room, playerId, partyContext(data)));
    });
    safeOn(socket, 'party_configure', function(data, callback) {
        handlePartyCommand(socket, callback, (room, playerId) => partyRuntime.engine.configure(room, playerId, { kind: data?.kind, level: data?.level, penalty: data?.penalty }));
    });
    safeOn(socket, 'party_end', function(data, callback) {
        handlePartyCommand(socket, callback, (room, playerId) => partyRuntime.engine.endGame(room, playerId));
    });
    // ===== END PARTY =====

    // ===== MYSTERY (ปริศนาฆาตกรรม) =====
    // การ์ด/เบาะแสส่วนตัว/โหวต ส่งเฉพาะเจ้าของ · ทุกคำสั่งในเกมเช็ค step กันกดจากจอเก่า
    safeOn(socket, 'mystery_requestState', function(data) {
        const room = getSocketRoom(socket, 'mystery');
        if (!room || (data?.roomId && data.roomId !== room.roomId)) return;
        mysteryRuntime.emitState(room, socket.id, socket.playerId);
    });
    function handleMysteryCommand(socket, callback, run) {
        const done = typeof callback === 'function' ? callback : function() {};
        const room = getSocketRoom(socket, 'mystery');
        if (!room) return done({ success: false, error: 'ไม่พบห้องเกมนี้' });
        try {
            const result = run(room, socket.playerId);
            mysteryRuntime.emitRoomState(room);
            done({ success: true, ...(result && result.reply ? result.reply : {}) });
        } catch (error) {
            done({ success: false, error: error.message || 'ทำรายการไม่สำเร็จ' });
        }
    }
    const mysteryContext = data => ({ step: data?.step });
    const mysteryId = value => (typeof value === 'string' ? value.slice(0, 80) : null);
    safeOn(socket, 'mystery_ready', function(data, callback) {
        handleMysteryCommand(socket, callback, (room, playerId) => { mysteryRuntime.engine.markReady(room, playerId, mysteryContext(data)); });
    });
    safeOn(socket, 'mystery_narrated', function(data, callback) {
        handleMysteryCommand(socket, callback, (room, playerId) => { mysteryRuntime.engine.finishNarration(room, playerId, mysteryContext(data)); });
    });
    safeOn(socket, 'mystery_skip', function(data, callback) {
        handleMysteryCommand(socket, callback, (room, playerId) => { mysteryRuntime.engine.voteSkip(room, playerId, mysteryContext(data)); });
    });
    safeOn(socket, 'mystery_vote', function(data, callback) {
        handleMysteryCommand(socket, callback, (room, playerId) => { mysteryRuntime.engine.submitVote(room, playerId, mysteryId(data?.characterId), mysteryContext(data)); });
    });
    safeOn(socket, 'mystery_share', function(data, callback) {
        handleMysteryCommand(socket, callback, (room, playerId) => { mysteryRuntime.engine.shareClue(room, playerId, mysteryId(data?.clueId), mysteryContext(data)); });
    });
    safeOn(socket, 'mystery_report', function(data, callback) {
        handleMysteryCommand(socket, callback, (room, playerId) => ({ reply: mysteryRuntime.reportCase(room, playerId) }));
    });
    safeOn(socket, 'mystery_configure', function(data, callback) {
        handleMysteryCommand(socket, callback, (room, playerId) => { mysteryRuntime.engine.configure(room, playerId, { discussMinutes: data?.discussMinutes }); });
    });
    // บอททดสอบ: หัวห้องเติมในห้องรอ (ถึง 8 ที่นั่ง) — เกมที่มีบอทไม่นับสถิติ/รอบเล่นของคดี (ดู mysteryRuntime)
    safeOn(socket, 'mystery_addBots', async (data, callback) => {
        const done = typeof callback === 'function' ? callback : () => {};
        try {
            // ไม่ระบุจำนวน = เติมให้ครบขั้นต่ำ 4 คน (ครบแล้วเพิ่มทีละ 1 จนถึง 8)
            const target = roomManager.getRoom(data?.roomId || socket.roomId);
            const fill = Math.max(1, 4 - ((target && target.players) || []).length);
            const result = await addPartyBotsToRoom(socket, { ...(data || {}), count: data?.count ?? fill }, { mode: 'mystery', seatCap: mysteryRuntime.engine.maxPlayers, inFlight: mysteryRuntime.botAddInFlight });
            const room = roomManager.getRoom(data?.roomId || socket.roomId);
            if (room) mysteryRuntime.emitState(room);
            done({ success: true, ...result });
        } catch (error) { done({ success: false, error: error.message }); }
    });
    safeOn(socket, 'mystery_end', function(data, callback) {
        handleMysteryCommand(socket, callback, (room, playerId) => { mysteryRuntime.engine.endGame(room, playerId); });
    });
    // ===== END MYSTERY =====

    // ===== DICE TABLE (ไฮโล + น้ำเต้าปูปลา) =====
    // state ส่งเฉพาะ socket ของแต่ละคน ('dice_state') · ทุกคำสั่งผู้เล่นต้องแนบ step (กันกดจากหน้าจอเก่า/กดเบิ้ล)
    function getDiceSocketRoom(socket) {
        const room = getSocketRoom(socket);
        return room && diceRuntime.isMode(room.settings.gameMode) ? room : null;
    }
    safeOn(socket, 'dice_requestState', function(data) {
        const room = getDiceSocketRoom(socket);
        if (!room || (data?.roomId && data.roomId !== room.roomId)) return;
        diceRuntime.emitState(room, socket.id, socket.playerId);
        // บูตใหม่แล้วยังไม่มีนาฬิกา = กู้เลย (ยิง state ใหม่ให้ทั้งห้อง) · ไม่งั้นแค่ตั้งบอท
        if (!diceRuntime.ensureRunning(room)) diceRuntime.scheduleBots(room);
    });
    function handleDiceCommand(socket, callback, run, { coalesce = false } = {}) {
        const done = typeof callback === 'function' ? callback : function() {};
        const room = getDiceSocketRoom(socket);
        if (!room) return done({ success: false, error: 'ไม่พบโต๊ะเต๋า' });
        try {
            const reply = run(room, socket.playerId);
            // ลงชิป: คนกดเห็นทันที ทั้งโต๊ะรวมเป็นรอบเดียว (กดรัวไม่ท่วมห้อง) · คำสั่งอื่นส่งทั้งโต๊ะทันที
            if (coalesce) diceRuntime.emitRoomStateSoon(room, socket.id, socket.playerId);
            else diceRuntime.emitRoomState(room);
            done({ success: true, step: room.gameState?.step, ...(reply && typeof reply === 'object' ? reply : {}) });
        } catch (error) {
            done({ success: false, error: error.message || 'ทำรายการไม่สำเร็จ', step: room.gameState?.step });
        }
    }
    // step: ไม่ส่งมา = null → engine ปฏิเสธ ("จังหวะเปลี่ยนไปแล้ว")
    const diceStep = data => (data && data.step !== undefined ? data.step : null);
    const diceSpot = data => (typeof data?.spot === 'string' ? data.spot.slice(0, 24) : null);
    safeOn(socket, 'dice_placeBet', function(data, callback) {
        handleDiceCommand(socket, callback, (room, playerId) => {
            diceRuntime.engine.placeBet(room, playerId, { spot: diceSpot(data), amount: data?.amount, step: diceStep(data) });
        }, { coalesce: true });
    });
    safeOn(socket, 'dice_clearBets', function(data, callback) {
        handleDiceCommand(socket, callback, (room, playerId) => { diceRuntime.engine.clearBets(room, playerId, diceStep(data)); });
    });
    safeOn(socket, 'dice_ready', function(data, callback) {
        handleDiceCommand(socket, callback, (room, playerId) => { diceRuntime.engine.setReady(room, playerId, diceStep(data)); });
    });
    safeOn(socket, 'dice_rebuy', function(data, callback) {
        handleDiceCommand(socket, callback, (room, playerId) => { diceRuntime.engine.rebuy(room, playerId, diceStep(data)); });
    });
    // บอท: หัวห้อง (หรือแอดมินเว็บ) เติมในห้องรอ ถึง 10 ที่นั่ง — เกมที่มีบอทไม่นับสถิติ
    safeOn(socket, 'dice_addBots', async (data, callback) => {
        const done = typeof callback === 'function' ? callback : () => {};
        try {
            const target = roomManager.getRoom(data?.roomId || socket.roomId);
            const mode = target && diceRuntime.isMode(target.settings?.gameMode) ? target.settings.gameMode : '__not_dice__';
            const result = await addPartyBotsToRoom(socket, { ...(data || {}), count: data?.count ?? 1 }, { mode, seatCap: diceRuntime.engine.maxPlayers, inFlight: diceRuntime.botAddInFlight });
            const room = roomManager.getRoom(data?.roomId || socket.roomId);
            if (room) diceRuntime.emitState(room);
            done({ success: true, ...result });
        } catch (error) { done({ success: false, error: error.message }); }
    });
    // /m ดูโต๊ะ: เต๋าถัดไป (ที่บังคับไว้) + ชิปทุกคน — แอดมินเว็บเท่านั้น ส่งกลับเฉพาะ socket ที่ขอ
    safeOn(socket, 'dice_admin_reveal', function() {
        const room = getDiceSocketRoom(socket);
        if (!room) return;
        if (!diceRuntime.canDebug(room, socket.playerId)) {
            io.to(socket.id).emit('dice_admin_reveal_denied');
            return;
        }
        const raw = diceRuntime.adminRevealPayload(room);
        if (!raw) {
            io.to(socket.id).emit('dice_admin_reveal_empty', { message: 'ยังไม่ได้เปิดโต๊ะ' });
            return;
        }
        const requester = playerManager.getPlayer(socket.playerId);
        addServerLog(io, 'admin', room.roomId, `${requester?.playerName || socket.playerId} ใช้ /m ดูโต๊ะ${diceRuntime.label(room.settings.gameMode)}`, 'warning',
            { gameMode: room.settings.gameMode, meta: { event: 'dice_admin_reveal', playerId: socket.playerId } });
        io.to(socket.id).emit('dice_admin_reveal', withDisplayNames(raw));
    });
    // /m เมนูทดสอบ: แอดมินเว็บเท่านั้น · ตีตรา debugUsed (ไม่นับสถิติ) · ลงแค่บันทึกแอดมิน ไม่ประกาศในห้อง
    // ack (พร้อม note) กลับไปที่คนกดคนเดียว · เต๋าบังคับไม่อยู่ใน state ของใคร
    const DICE_DEBUG_ACTIONS = ['nextRoll', 'addChips', 'setChips', 'finish', 'skipTimer', 'botBets'];
    function handleDiceDebug(socket, callback, action, data) {
        const done = typeof callback === 'function' ? callback : function() {};
        const room = getDiceSocketRoom(socket);
        if (!room) return done({ success: false, error: 'ไม่พบโต๊ะเต๋า' });
        const playerId = socket.playerId;
        if (!diceRuntime.canDebug(room, playerId)) return done({ success: false, error: '/m ใช้ได้เฉพาะแอดมินเว็บ' });
        if (!DICE_DEBUG_ACTIONS.includes(action)) return done({ success: false, error: 'ไม่รู้จักคำสั่งทดสอบ' });
        const args = {};
        if (Array.isArray(data?.dice)) args.dice = data.dice.slice(0, 3).map(Number);
        if (data && data.amount !== undefined) args.amount = Number(data.amount);
        if (typeof data?.target === 'string') args.target = data.target.slice(0, 80);
        let note = '';
        try {
            note = diceRuntime.debug(room, playerId, action, args) || '';
        } catch (error) {
            return done({ success: false, error: error.message || 'ทำรายการไม่สำเร็จ' });
        }
        const requester = playerManager.getPlayer(playerId);
        const label = diceRuntime.label(room.settings.gameMode);
        addServerLog(io, 'admin', room.roomId, `${requester?.playerName || playerId} ${note} (/m ${label})`, 'warning',
            { gameMode: room.settings.gameMode, meta: { event: 'dice_debug_' + action, playerId, ...roundMarks(room) } });
        diceRuntime.emitRoomState(room);
        done({ success: true, note });
    }
    DICE_DEBUG_ACTIONS.forEach(action => {
        safeOn(socket, 'dice_debug_' + action, function(data, callback) { handleDiceDebug(socket, callback, action, data); });
    });
    safeOn(socket, 'dice_debug', function(data, callback) { handleDiceDebug(socket, callback, String(data?.action || ''), data); });
    // ===== END DICE TABLE =====

    // ===== DUMMY (ดัมมี่) =====
    // state ส่งเฉพาะ socket ของแต่ละคน ('dummy_state') · ทุกคำสั่งผู้เล่นต้องแนบ step (กันกดจากหน้าจอเก่า/กดเบิ้ล/สองคนพร้อมกัน)
    function getDummySocketRoom(socket) {
        const room = getSocketRoom(socket);
        return room && dummyRuntime.isMode(room.settings.gameMode) ? room : null;
    }
    safeOn(socket, 'dummy_requestState', function(data) {
        const room = getDummySocketRoom(socket);
        if (!room || (data?.roomId && data.roomId !== room.roomId)) return;
        dummyRuntime.emitState(room, socket.id, socket.playerId);
        // บูตใหม่แล้วยังไม่มีนาฬิกา = กู้เลย (ยิง state ใหม่ให้ทั้งห้อง) · ไม่งั้นแค่ตั้งบอท
        if (!dummyRuntime.ensureRunning(room)) dummyRuntime.scheduleBots(room);
    });
    function handleDummyCommand(socket, callback, run) {
        const done = typeof callback === 'function' ? callback : function() {};
        const room = getDummySocketRoom(socket);
        if (!room) return done({ success: false, error: 'ไม่พบโต๊ะดัมมี่' });
        try {
            // engine คืน state ทั้งก้อน (มีมือทุกคน/กองจั่ว) — ห้ามส่งกลับใน ack · ตอบแค่ step ใหม่
            run(room, socket.playerId);
            dummyRuntime.emitRoomState(room);
            done({ success: true, step: room.gameState?.step });
        } catch (error) {
            done({ success: false, error: error.message || 'ทำรายการไม่สำเร็จ', step: room.gameState?.step });
        }
    }
    // step: ไม่ส่งมา = null → engine ปฏิเสธ ("จังหวะเปลี่ยนไปแล้ว")
    const dummyStep = data => (data && data.step !== undefined ? data.step : null);
    const dummyCardId = value => (typeof value === 'string' ? value.slice(0, 4).toUpperCase() : null);
    const dummyCardIds = value => (Array.isArray(value) ? value.slice(0, 13).map(dummyCardId) : null);
    safeOn(socket, 'dummy_draw', function(data, callback) {
        handleDummyCommand(socket, callback, (room, playerId) => { dummyRuntime.engine.drawStock(room, playerId, { step: dummyStep(data) }); });
    });
    safeOn(socket, 'dummy_take', function(data, callback) {
        handleDummyCommand(socket, callback, (room, playerId) => {
            // cardIds ส่งมาแต่ไม่ใช่ array = ปฏิเสธ (ห้ามกลายเป็นเก็บเฉย ๆ)
            if (data && data.cardIds !== undefined && data.cardIds !== null && !Array.isArray(data.cardIds)) throw new Error('เลือกไพ่ที่จะเกิด');
            const cardIds = data && data.cardIds !== undefined && data.cardIds !== null ? dummyCardIds(data.cardIds) : undefined;
            dummyRuntime.engine.takeDiscard(room, playerId, { index: Number(data?.index), step: dummyStep(data), cardIds });
        });
    });
    safeOn(socket, 'dummy_meld', function(data, callback) {
        handleDummyCommand(socket, callback, (room, playerId) => { dummyRuntime.engine.meld(room, playerId, { cardIds: dummyCardIds(data?.cardIds), step: dummyStep(data) }); });
    });
    safeOn(socket, 'dummy_layOff', function(data, callback) {
        handleDummyCommand(socket, callback, (room, playerId) => {
            const targetMeldId = typeof data?.targetMeldId === 'string' ? data.targetMeldId.slice(0, 16) : null;
            dummyRuntime.engine.layOff(room, playerId, { cardId: dummyCardId(data?.cardId), targetMeldId, step: dummyStep(data) });
        });
    });
    safeOn(socket, 'dummy_discard', function(data, callback) {
        handleDummyCommand(socket, callback, (room, playerId) => { dummyRuntime.engine.discard(room, playerId, { cardId: dummyCardId(data?.cardId), step: dummyStep(data) }); });
    });
    // บอท: หัวห้อง (หรือแอดมินเว็บ) เติมในห้องรอ ถึง 4 ที่นั่ง — เกมที่มีบอทไม่นับสถิติ
    safeOn(socket, 'dummy_addBots', async (data, callback) => {
        const done = typeof callback === 'function' ? callback : () => {};
        try {
            const target = roomManager.getRoom(data?.roomId || socket.roomId);
            const mode = target && dummyRuntime.isMode(target.settings?.gameMode) ? target.settings.gameMode : '__not_dummy__';
            const result = await addPartyBotsToRoom(socket, { ...(data || {}), count: data?.count ?? 1 }, { mode, seatCap: dummyRuntime.engine.maxPlayers, inFlight: dummyRuntime.botAddInFlight });
            const room = roomManager.getRoom(data?.roomId || socket.roomId);
            if (room) dummyRuntime.emitState(room);
            done({ success: true, ...result });
        } catch (error) { done({ success: false, error: error.message }); }
    });
    // /m ดูโต๊ะ: ทุกมือ + ลำดับกองจั่ว — แอดมินเว็บเท่านั้น ส่งกลับเฉพาะ socket ที่ขอ (ไม่ broadcast ไม่เก็บใน state)
    safeOn(socket, 'dummy_admin_reveal', function() {
        const room = getDummySocketRoom(socket);
        if (!room) return;
        if (!dummyRuntime.canDebug(room, socket.playerId)) {
            io.to(socket.id).emit('dummy_admin_reveal_denied');
            return;
        }
        const raw = dummyRuntime.adminRevealPayload(room);
        if (!raw) {
            io.to(socket.id).emit('dummy_admin_reveal_empty', { message: 'ยังไม่ได้เริ่มเกม' });
            return;
        }
        const requester = playerManager.getPlayer(socket.playerId);
        addServerLog(io, 'admin', room.roomId, `${requester?.playerName || socket.playerId} ใช้ /m ดูโต๊ะ${dummyRuntime.label()}`, 'warning',
            { gameMode: room.settings.gameMode, meta: { event: 'dummy_admin_reveal', playerId: socket.playerId } });
        io.to(socket.id).emit('dummy_admin_reveal', withDisplayNames(raw));
    });
    // /m เมนูทดสอบ: แอดมินเว็บเท่านั้น · ตีตรา debugUsed (ไม่นับสถิติ) · ลงแค่บันทึกแอดมิน ไม่ประกาศในห้อง
    // ack (พร้อม note) กลับไปที่คนกดคนเดียว · state ผู้เล่นไม่มีร่องรอย /m (engine แปลงเหตุจบมือเป็นกองหมด)
    const DUMMY_DEBUG_ACTIONS = ['giveCard', 'setNextStock', 'knockReady', 'skipTimer', 'endHand', 'botTurn'];
    function handleDummyDebug(socket, callback, action, data) {
        const done = typeof callback === 'function' ? callback : function() {};
        const room = getDummySocketRoom(socket);
        if (!room) return done({ success: false, error: 'ไม่พบโต๊ะดัมมี่' });
        const playerId = socket.playerId;
        if (!dummyRuntime.canDebug(room, playerId)) return done({ success: false, error: '/m ใช้ได้เฉพาะแอดมินเว็บ' });
        if (!DUMMY_DEBUG_ACTIONS.includes(action)) return done({ success: false, error: 'ไม่รู้จักคำสั่งทดสอบ' });
        const args = {};
        if (typeof data?.target === 'string') args.target = data.target.slice(0, 80);
        if (typeof data?.card === 'string') args.card = dummyCardId(data.card);
        if (typeof data?.replace === 'string') args.replace = dummyCardId(data.replace);
        let note = '';
        try {
            note = dummyRuntime.debug(room, playerId, action, args) || '';
        } catch (error) {
            return done({ success: false, error: error.message || 'ทำรายการไม่สำเร็จ' });
        }
        const requester = playerManager.getPlayer(playerId);
        addServerLog(io, 'admin', room.roomId, `${requester?.playerName || playerId} ${note} (/m ${dummyRuntime.label()})`, 'warning',
            { gameMode: room.settings.gameMode, meta: { event: 'dummy_debug_' + action, playerId, ...roundMarks(room) } });
        dummyRuntime.emitRoomState(room);
        done({ success: true, note });
    }
    DUMMY_DEBUG_ACTIONS.forEach(action => {
        safeOn(socket, 'dummy_debug_' + action, function(data, callback) { handleDummyDebug(socket, callback, action, data); });
    });
    safeOn(socket, 'dummy_debug', function(data, callback) { handleDummyDebug(socket, callback, String(data?.action || ''), data); });
    // ===== END DUMMY =====

    // ===== LIAR DICE (เต๋าโกหก) =====
    // state ส่งเฉพาะ socket ของแต่ละคน ('liardice_state' — เต๋าคนอื่นไม่มาก่อนเปิดถ้วย) · ทุกคำสั่งผู้เล่นต้องแนบ step
    function getLiarDiceSocketRoom(socket) {
        const room = getSocketRoom(socket);
        return room && liarDiceRuntime.isMode(room.settings.gameMode) ? room : null;
    }
    safeOn(socket, 'liardice_requestState', function(data) {
        const room = getLiarDiceSocketRoom(socket);
        if (!room || (data?.roomId && data.roomId !== room.roomId)) return;
        liarDiceRuntime.emitState(room, socket.id, socket.playerId);
        // บูตใหม่แล้วยังไม่มีนาฬิกา = กู้เลย (ยิง state ใหม่ให้ทั้งห้อง) · ไม่งั้นแค่ตั้งบอท
        if (!liarDiceRuntime.ensureRunning(room)) liarDiceRuntime.scheduleBots(room);
    });
    function handleLiarDiceCommand(socket, callback, run) {
        const done = typeof callback === 'function' ? callback : function() {};
        const room = getLiarDiceSocketRoom(socket);
        if (!room) return done({ success: false, error: 'ไม่พบโต๊ะเต๋าโกหก' });
        try {
            // engine คืน state ทั้งก้อน (มีเต๋าทุกคน) — ห้ามส่งกลับใน ack · ตอบแค่ step ใหม่
            run(room, socket.playerId);
            liarDiceRuntime.emitRoomState(room);
            done({ success: true, step: room.gameState?.step });
        } catch (error) {
            done({ success: false, error: error.message || 'ทำรายการไม่สำเร็จ', step: room.gameState?.step });
        }
    }
    // step: ไม่ส่งมา = null → engine ปฏิเสธ ("จังหวะเปลี่ยนไปแล้ว") · จำนวน/หน้าที่ไม่ใช่ตัวเลข → NaN → engine ปฏิเสธ
    const liarDiceStep = data => (data && data.step !== undefined ? data.step : null);
    const liarDiceInt = value => (typeof value === 'number' || (typeof value === 'string' && value.length <= 3) ? Number(value) : NaN);
    safeOn(socket, 'liardice_bid', function(data, callback) {
        handleLiarDiceCommand(socket, callback, (room, playerId) => {
            liarDiceRuntime.engine.bid(room, playerId, { quantity: liarDiceInt(data?.quantity), face: liarDiceInt(data?.face), step: liarDiceStep(data) });
        });
    });
    safeOn(socket, 'liardice_call', function(data, callback) {
        handleLiarDiceCommand(socket, callback, (room, playerId) => { liarDiceRuntime.engine.call(room, playerId, { step: liarDiceStep(data) }); });
    });
    // บอท: หัวห้อง (หรือแอดมินเว็บ) เติมในห้องรอ ถึง 6 ที่นั่ง — เกมที่มีบอทไม่นับสถิติ
    safeOn(socket, 'liardice_addBots', async (data, callback) => {
        const done = typeof callback === 'function' ? callback : () => {};
        try {
            const target = roomManager.getRoom(data?.roomId || socket.roomId);
            const mode = target && liarDiceRuntime.isMode(target.settings?.gameMode) ? target.settings.gameMode : '__not_liardice__';
            const result = await addPartyBotsToRoom(socket, { ...(data || {}), count: data?.count ?? 1 }, { mode, seatCap: liarDiceRuntime.engine.maxPlayers, inFlight: liarDiceRuntime.botAddInFlight });
            const room = roomManager.getRoom(data?.roomId || socket.roomId);
            if (room) liarDiceRuntime.emitState(room);
            done({ success: true, ...result });
        } catch (error) { done({ success: false, error: error.message }); }
    });
    // /m ดูเต๋าทุกคน — แอดมินเว็บเท่านั้น ส่งกลับเฉพาะ socket ที่ขอ (ไม่ broadcast) · แค่ดูไม่ตีตรา debugUsed (ยังนับสถิติ)
    safeOn(socket, 'liardice_admin_reveal', function() {
        const room = getLiarDiceSocketRoom(socket);
        if (!room) return;
        if (!liarDiceRuntime.canDebug(room, socket.playerId)) {
            io.to(socket.id).emit('liardice_admin_reveal_denied');
            return;
        }
        let raw = null;
        try {
            raw = liarDiceRuntime.adminRevealPayload(room);
        } catch (error) {
            reportGameError(room, '[liardice] admin reveal failed', error);
        }
        if (!raw) {
            io.to(socket.id).emit('liardice_admin_reveal_empty', { message: 'ยังไม่ได้เริ่มเกม' });
            return;
        }
        const requester = playerManager.getPlayer(socket.playerId);
        addServerLog(io, 'admin', room.roomId, `${requester?.playerName || socket.playerId} ใช้ /m ดูเต๋า${liarDiceRuntime.label()}`, 'warning',
            { gameMode: room.settings.gameMode, meta: { event: 'liardice_admin_reveal', playerId: socket.playerId } });
        io.to(socket.id).emit('liardice_admin_reveal', withDisplayNames(raw));
    });
    // /m เมนูทดสอบ (แก้เกม): แอดมินเว็บเท่านั้น · ตีตรา debugUsed (ไม่นับสถิติ) · ลงแค่บันทึกแอดมิน ไม่ประกาศในห้อง · ack ถึงคนกดคนเดียว
    // ดูเต๋าอยู่ที่ liardice_admin_reveal (ไม่ตีตรา) — revealAll จึงไม่อยู่ในรายการนี้
    const LIARDICE_DEBUG_ACTIONS = ['setDice', 'takeDie', 'giveDie', 'skipTimer', 'endRound', 'botTurn'];
    function handleLiarDiceDebug(socket, callback, action, data) {
        const done = typeof callback === 'function' ? callback : function() {};
        const room = getLiarDiceSocketRoom(socket);
        if (!room) return done({ success: false, error: 'ไม่พบโต๊ะเต๋าโกหก' });
        const playerId = socket.playerId;
        if (!liarDiceRuntime.canDebug(room, playerId)) return done({ success: false, error: '/m ใช้ได้เฉพาะแอดมินเว็บ' });
        if (!LIARDICE_DEBUG_ACTIONS.includes(action)) return done({ success: false, error: 'ไม่รู้จักคำสั่งทดสอบ' });
        const args = {};
        if (typeof data?.target === 'string') args.target = data.target.slice(0, 80);
        if (Array.isArray(data?.dice)) args.dice = data.dice.slice(0, 6).map(liarDiceInt);
        let note = '';
        try {
            note = liarDiceRuntime.debug(room, playerId, action, args) || '';
        } catch (error) {
            return done({ success: false, error: error.message || 'ทำรายการไม่สำเร็จ' });
        }
        const requester = playerManager.getPlayer(playerId);
        addServerLog(io, 'admin', room.roomId, `${requester?.playerName || playerId} ${note} (/m ${liarDiceRuntime.label()})`, 'warning',
            { gameMode: room.settings.gameMode, meta: { event: 'liardice_debug_' + action, playerId, ...roundMarks(room) } });
        liarDiceRuntime.emitRoomState(room);
        done({ success: true, note });
    }
    LIARDICE_DEBUG_ACTIONS.forEach(action => {
        safeOn(socket, 'liardice_debug_' + action, function(data, callback) { handleLiarDiceDebug(socket, callback, action, data); });
    });
    safeOn(socket, 'liardice_debug', function(data, callback) { handleLiarDiceDebug(socket, callback, String(data?.action || ''), data); });
    // ===== END LIAR DICE =====

    // /m — แอดมินเว็บ (เท่านั้น) ดูข้อมูลลับของเกม · ส่งกลับเฉพาะ socket ที่ขอ ไม่ broadcast ไม่เก็บใน state
    // (แบบเดียวกับ undercover_admin_reveal) · engine.buildAdminReveal คืน null = ยังไม่มีข้อมูลลับ
    const ADMIN_REVEAL_LOG = {
        mystery: 'ดูเฉลยปริศนาฆาตกรรมทั้งคดี',
        spyfall: 'ดูสถานที่และสายลับ Spyfall',
        codenames: 'ดูกุญแจกระดานสายลับคำใบ้',
        wavelength: 'ดูเป้าลับคลื่นความคิด',
        party: 'ดูโหวตลับใครน่าจะ…',
        blackmarket: 'ดูบทลับ Black Market ทั้งโต๊ะ'
    };
    const ADMIN_REVEAL_NAME_PAIRS = [['playerId', 'name'], ['targetId', 'targetName'], ['spyId', 'spyName'], ['giverId', 'giverName']];
    function withDisplayNames(value) {
        if (Array.isArray(value)) return value.map(withDisplayNames);
        if (!value || typeof value !== 'object') return value;
        const out = {};
        Object.keys(value).forEach(key => { out[key] = withDisplayNames(value[key]); });
        ADMIN_REVEAL_NAME_PAIRS.forEach(([idKey, nameKey]) => {
            if (typeof out[idKey] === 'string' && typeof out[nameKey] === 'string') out[nameKey] = buildDisplayPlayerName(out[idKey], out[nameKey]);
        });
        return out;
    }
    Object.keys(ADMIN_REVEAL_LOG).forEach(mode => {
        safeOn(socket, `${mode}_admin_reveal`, function() {
            const room = getSocketRoom(socket, mode);
            if (!room) return;
            // ดูความลับได้เฉพาะแอดมินเว็บ — หัวห้องเป็นผู้เล่นด้วย ปล่อยให้ดูคือโกง
            if (!isSiteAdminPlayer(socket.playerId)) {
                io.to(socket.id).emit(`${mode}_admin_reveal_denied`);
                return;
            }
            const raw = getGameEngine(mode).buildAdminReveal(room);
            if (!raw) {
                io.to(socket.id).emit(`${mode}_admin_reveal_empty`, { message: 'ยังไม่มีข้อมูลลับ — เกมยังไม่เริ่มหรือยังไม่แจกบท' });
                return;
            }
            const reveal = withDisplayNames(raw);
            // ปริศนาฆาตกรรม: แอดมินที่นั่งเล่นอยู่เห็นเฉลยแล้ว = เกมทดสอบ (ไม่นับสถิติ/รายงานคดีไม่ได้ แบบเกมที่มีบอท)
            if (mode === 'mystery' && mysteryRuntime.markAdminPeek(room, socket.playerId)) {
                roomManager.schedulePersistRooms();
                mysteryRuntime.emitState(room, socket.id, socket.playerId);
            }
            if (mode === 'mystery') reveal.testGame = mysteryRuntime.isTestGame(room);
            const requester = playerManager.getPlayer(socket.playerId);
            addServerLog(
                io, 'admin', room.roomId,
                `${requester?.playerName || socket.playerId} ใช้ /m ${ADMIN_REVEAL_LOG[mode]}`,
                'warning',
                { gameMode: mode, meta: { event: `${mode}_admin_reveal`, playerId: socket.playerId } }
            );
            io.to(socket.id).emit(`${mode}_admin_reveal`, reveal);
        });
    });

    // ===== DRAWGUESS (วาดแล้วทาย) =====

    safeOn(socket, 'drawguess_requestState', function(data) {
        const room = getSocketRoom(socket, 'drawguess');
        const playerId = socket.playerId;
        if (!room || (data?.roomId && data.roomId !== room.roomId) || (data?.playerId && data.playerId !== playerId)) {
            return;
        }
        drawguessRuntime.emitState(room, socket.id, playerId);
        drawguessRuntime.emitCanvas(room, socket.id);
    });

    function handleDrawGuessCommand(socket, callback, run) {
        const done = typeof callback === 'function' ? callback : function() {};
        const room = getSocketRoom(socket, 'drawguess');
        if (!room) {
            done({ success: false, error: 'ไม่พบห้องวาดแล้วทาย' });
            return;
        }
        let result;
        try {
            result = run(room, socket.playerId);
        } catch (error) {
            done({ success: false, error: error.message || 'ทำรายการไม่สำเร็จ' });
            return;
        }
        roomManager.markPlayerActive(room.roomId, socket.playerId);
        drawguessRuntime.emitRoomState(room);
        done({ success: true, result: result && result.result ? result : null });
    }

    safeOn(socket, 'drawguess_choose', function(data, callback) {
        handleDrawGuessCommand(socket, callback, (room, playerId) => {
            drawguessRuntime.chooseWord(room, playerId, data);
            return null;
        });
    });

    safeOn(socket, 'drawguess_guess', function(data, callback) {
        handleDrawGuessCommand(socket, callback, (room, playerId) => drawguessRuntime.guess(room, playerId, data));
    });

    safeOn(socket, 'drawguess_skip', function(data, callback) {
        handleDrawGuessCommand(socket, callback, (room, playerId) => {
            drawguessRuntime.skipTurn(room, playerId, data);
            return null;
        });
    });

    // คนวาดกด "วาดเสร็จแล้ว" — เซิร์ฟเวอร์ตรวจ (คนวาดตานี้ · ช่วงวาด · ครั้งเดียว) แล้วตัดเวลาเหลือช่วงทายสั้น ๆ
    safeOn(socket, 'drawguess_done', function(data, callback) {
        handleDrawGuessCommand(socket, callback, (room, playerId) => drawguessRuntime.finishDrawing(room, playerId, data));
    });

    // คนทายแจ้ง 🚩 "คนวาดเขียนตัวหนังสือ" — engine นับเสียง เกินครึ่ง = ตานี้โมฆะ
    safeOn(socket, 'drawguess_report', function(data, callback) {
        handleDrawGuessCommand(socket, callback, (room, playerId) => drawguessRuntime.reportDrawing(room, playerId, data));
    });

    // เส้นที่วาด — ยิงถี่ (ทุก ~40ms) ไม่ต้องส่ง state ทั้งก้อน แค่ตรวจแล้วส่งต่อ
    safeOn(socket, 'drawguess_stroke', function(data, callback) {
        const done = typeof callback === 'function' ? callback : null;
        const room = getSocketRoom(socket, 'drawguess');
        if (!room) {
            if (done) done({ success: false, error: 'ไม่พบห้องวาดแล้วทาย' });
            return;
        }
        try {
            const applied = drawguessRuntime.relayStrokes(socket, room, data);
            if (done) done({ success: true, applied });
        } catch (error) {
            if (done) done({ success: false, error: error.message || 'ส่งเส้นไม่สำเร็จ' });
            else io.to(socket.id).emit('drawguess_strokeRejected', { error: error.message || 'ส่งเส้นไม่สำเร็จ' });
        }
    });

    safeOn(socket, 'drawguess_admin_reveal', function() {
        const room = getSocketRoom(socket, 'drawguess');
        if (!room) return;
        // ดูคำได้เฉพาะแอดมินเว็บ — หัวห้องเป็นผู้เล่นด้วย ปล่อยให้ดูคือโกง
        if (!isSiteAdminPlayer(socket.playerId)) {
            io.to(socket.id).emit('drawguess_admin_reveal_denied');
            return;
        }
        const requester = playerManager.getPlayer(socket.playerId);
        addServerLog(io, 'admin', room.roomId, `${requester?.playerName || socket.playerId} ใช้ /m ดูคำวาดแล้วทาย`, 'warning',
            { gameMode: 'drawguess', meta: { event: 'drawguess_admin_reveal', playerId: socket.playerId } });
        io.to(socket.id).emit('drawguess_admin_reveal', drawguessRuntime.adminRevealPayload(room));
    });
    // ===== END DRAWGUESS =====

    // Slave: authenticated room context only; never accept a caller-supplied player identity.
    safeOn(socket, 'slave_requestState', data => {
        const room = getSocketRoom(socket, 'slave');
        if (room && (!data?.roomId || data.roomId === room.roomId)) slaveRuntime.emitState(room, socket.id, socket.playerId);
    });
    for (const [event, action] of Object.entries({
        slave_play: (r,id,d) => slaveRuntime.engine.playCards(r,id,d?.cardIds,d?.step),
        slave_pass: (r,id,d) => slaveRuntime.engine.passTurn(r,id,d?.step),
        slave_exchange: (r,id,d) => slaveRuntime.engine.exchangeCards(r,id,d?.cardIds,d?.step),
        slave_nextRound: (r,id) => slaveRuntime.engine.nextRound(r,id)
    })) safeOn(socket, event, (data, callback) => {
        const done = typeof callback === 'function' ? callback : () => {};
        try {
            const room = getSocketRoom(socket, 'slave');
            if (!room || data?.roomId !== room.roomId) throw new Error('ไม่พบโต๊ะของคุณ');
            action(room, socket.playerId, data);
            slaveRuntime.emitRoomState(room);
            done({ success: true });
        } catch (error) { done({ success:false, error:error.message }); }
    });
    // Returning a member to the lobby must stop the four-seat round before navigating.
    // Keep their room membership so /room does not rejoin or redirect them into the active board.
    safeOn(socket, 'slave_returnLobby', (data, callback) => {
        const done = typeof callback === 'function' ? callback : () => {};
        try {
            const room = getSocketRoom(socket, 'slave');
            if (!room || data?.roomId !== room.roomId) throw new Error('ไม่พบโต๊ะของคุณ');
            if (room.gameStarting) throw new Error('กำลังเริ่มเกมใหม่');
            if (roomManager.isRoomGameInProgress(room)) slaveRuntime.handleLeft(room, socket.playerId);
            slaveRuntime.clearTimers(room.roomId);
            slaveRuntime.emitRoomState(room);
            done({ success: true });
        } catch (error) { done({ success: false, error: error.message }); }
    });
    // Debug information is private to this authorized socket, never included in slaveState/roomUpdate.
    safeOn(socket, 'slave_debug', (data, callback) => {
        const done = typeof callback === 'function' ? callback : () => {};
        try {
            const room = getSocketRoom(socket, 'slave');
            if (!room || data?.roomId !== room.roomId) throw new Error('ไม่พบโต๊ะของคุณ');
            if (!(isSiteAdminPlayer(socket.playerId) || (process.env.APP_ENV === 'staging' && room.admin === socket.playerId))) throw new Error('/m ใช้ได้เฉพาะแอดมินเว็บ หรือหัวห้องบน staging');
            if (room.gameStarting || !room.gameState?.seats?.length) throw new Error('รอให้แจกไพ่ก่อน');
            const wasDebugUsed = !!room.gameState.debugUsed;
            slaveDebug.run(room, socket.playerId, data?.action, data?.step);
            if (data?.action !== 'inspect' || !wasDebugUsed) {
                slaveRuntime.emitRoomState(room);
                addServerLog(io, 'admin', room.roomId, 'Slave /m: ' + data.action, 'warning', { gameMode: 'slave', meta: { event: 'slave_debug', playerId: socket.playerId, action: data.action, ...roundMarks(room) } });
            }
            done({ success: true, ...slaveDebug.snapshot(room) });
        } catch (error) { done({ success: false, error: error.message }); }
    });
    safeOn(socket, 'slave_addBots', async (data, callback) => {
        const done = typeof callback === 'function' ? callback : () => {};
        try {
            const result = await addPartyBotsToRoom(socket, data, { mode:'slave', seatCap:4, inFlight:slaveRuntime.botAddInFlight });
            done({ success:true, ...result });
        } catch(error) { done({ success:false, error:error.message }); }
    });

    // ===== COLORCARDS (ไพ่ทิ้งสี) =====
    // ไพ่ในมือส่งทีละ socket ผ่าน colorcardsRuntime.emitState เท่านั้น · ทุกคำสั่งตรวจตา/เฟส/กติกาใน engine

    safeOn(socket, 'colorcards_requestState', function(data) {
        const room = getSocketRoom(socket, 'colorcards');
        const playerId = socket.playerId;
        if (!room || (data?.roomId && data.roomId !== room.roomId) || (data?.playerId && data.playerId !== playerId)) {
            return;
        }
        colorcardsRuntime.emitState(room, socket.id, playerId);
        colorcardsRuntime.scheduleBots(room);
    });

    function handleColorCardsCommand(socket, callback, run) {
        const done = typeof callback === 'function' ? callback : function() {};
        const room = getSocketRoom(socket, 'colorcards');
        if (!room) {
            done({ success: false, error: 'ไม่พบโต๊ะไพ่ทิ้งสี' });
            return;
        }
        try {
            run(room, socket.playerId);
            colorcardsRuntime.emitRoomState(room);
            done({ success: true });
        } catch (error) {
            done({ success: false, error: error.message || 'ทำรายการไม่สำเร็จ' });
        }
    }

    function colorcardsContext(data) {
        return { turnSeq: data?.turnSeq };
    }

    safeOn(socket, 'colorcards_play', function(data, callback) {
        handleColorCardsCommand(socket, callback, (room, playerId) =>
            colorcardsRuntime.engine.playCard(room, playerId, {
                cardId: typeof data?.cardId === 'string' ? data.cardId : '',
                // ลงหลายใบ: ส่งลำดับมาเป็น array (engine ตรวจทั้งกลุ่ม) · ไม่ใช่ string = '' → ถูกปฏิเสธ
                cardIds: Array.isArray(data?.cardIds) ? data.cardIds.slice(0, 16).map(id => (typeof id === 'string' ? id : '')) : undefined,
                color: typeof data?.color === 'string' ? data.color : null,
                callLast: data?.callLast === true
            }, colorcardsContext(data)));
    });

    safeOn(socket, 'colorcards_draw', function(data, callback) {
        handleColorCardsCommand(socket, callback, (room, playerId) =>
            colorcardsRuntime.engine.drawCard(room, playerId, colorcardsContext(data)));
    });

    safeOn(socket, 'colorcards_pass', function(data, callback) {
        handleColorCardsCommand(socket, callback, (room, playerId) =>
            colorcardsRuntime.engine.passTurn(room, playerId, colorcardsContext(data)));
    });

    safeOn(socket, 'colorcards_call', function(data, callback) {
        handleColorCardsCommand(socket, callback, (room, playerId) =>
            colorcardsRuntime.engine.callLast(room, playerId));
    });

    safeOn(socket, 'colorcards_catch', function(data, callback) {
        handleColorCardsCommand(socket, callback, (room, playerId) =>
            colorcardsRuntime.engine.catchPlayer(room, playerId, typeof data?.targetId === 'string' ? data.targetId : null));
    });

    safeOn(socket, 'colorcards_nextRound', function(data, callback) {
        handleColorCardsCommand(socket, callback, (room, playerId) =>
            colorcardsRuntime.engine.nextRound(room, playerId));
    });

    safeOn(socket, 'colorcards_ready', function(data, callback) {
        handleColorCardsCommand(socket, callback, (room, playerId) =>
            colorcardsRuntime.engine.readyNextRound(room, playerId));
    });

    safeOn(socket, 'colorcards_end', function(data, callback) {
        handleColorCardsCommand(socket, callback, (room, playerId) =>
            colorcardsRuntime.engine.endGame(room, playerId));
    });

    safeOn(socket, 'colorcards_admin_reveal', function() {
        const room = getSocketRoom(socket, 'colorcards');
        if (!room) return;
        // ส่องไพ่ได้เฉพาะแอดมินเว็บ — หัวห้องเป็นผู้เล่นด้วย ปล่อยให้ส่องคือโกง
        if (!isSiteAdminPlayer(socket.playerId)) {
            io.to(socket.id).emit('colorcards_admin_reveal_denied');
            return;
        }
        const requester = playerManager.getPlayer(socket.playerId);
        addServerLog(io, 'admin', room.roomId, `${requester?.playerName || socket.playerId} ใช้ /m ดูไพ่ทิ้งสีทั้งโต๊ะ`, 'warning',
            { gameMode: 'colorcards', meta: { event: 'colorcards_admin_reveal', playerId: socket.playerId } });
        io.to(socket.id).emit('colorcards_admin_reveal', colorcardsRuntime.adminRevealPayload(room));
    });

    safeOn(socket, 'colorcards_addBots', async function(data, callback) {
        const done = typeof callback === 'function' ? callback : function() {};
        const inFlight = colorcardsRuntime.botAddInFlight;
        try {
            const roomId = data?.roomId || socket.roomId;
            const adminPlayerId = socket.playerId;
            const room = roomManager.getRoom(roomId);
            if (!room) throw new Error('ไม่พบห้อง');
            if (room.settings.gameMode !== 'colorcards') throw new Error('โหมดนี้เพิ่มบอทไม่ได้');
            if (room.admin !== adminPlayerId && !isSiteAdminPlayer(adminPlayerId)) {
                throw new Error('เฉพาะหัวหน้าห้องหรือแอดมินที่เพิ่มบอทได้');
            }
            if (roomManager.isRoomGameInProgress(room)) throw new Error('เกมเริ่มไปแล้ว เพิ่มบอทไม่ได้');
            if (inFlight.has(room.roomId)) throw new Error('กำลังเพิ่มบอทอยู่ รอสักครู่');

            const seatCap = botSeatCap(room, 10, data?.count);
            const remaining = Math.max(0, seatCap - room.players.length);
            if (!remaining) throw new Error('ห้องเต็มแล้ว');
            const wanted = Math.min(remaining, Math.max(1, Math.floor(Number(data?.count) || 1)));
            const botNames = ['บอทสมชาย', 'บอทสมหญิง', 'บอทสมศักดิ์', 'บอทวิชัย', 'บอทปราณี', 'บอทมานี', 'บอทชูใจ', 'บอทสายฝน', 'บอทแก้วตา', 'บอทก้องภพ'];
            const botAvatars = ['🤖', '👻', '🦊', '🐼', '👽', '🐸', '🐯', '🦄', '🐲', '🦁'];
            const botColors = ['#f39c12', '#9b59b6', '#e74c3c', '#2ecc71', '#1abc9c', '#3498db', '#e67e22', '#8e44ad', '#e91e63', '#00bcd4'];

            inFlight.add(room.roomId);
            let added = 0;
            try {
                for (let i = 0; i < wanted; i += 1) {
                    if (roomManager.getRoom(roomId) !== room) break;
                    if (roomManager.isRoomGameInProgress(room) || room.players.length >= seatCap) break;
                    const botId = `bot_${uuidv4()}`;
                    const slot = room.players.length % botNames.length;
                    await playerManager.createOrGetPlayer(botId, { approved: true });
                    await playerManager.updatePlayerName(botId, `${botNames[slot]} ${botId.slice(-4)}`);
                    await playerManager.updatePlayerColor(botId, botColors[slot]);
                    await playerManager.updatePlayerAvatar(botId, botAvatars[slot]);
                    if (roomManager.isRoomGameInProgress(room) || room.players.length >= seatCap) break;
                    roomManager.joinRoom(roomId, botId, `bot_socket_${uuidv4()}`, null, { bypassLock: true });
                    added += 1;
                }
            } finally {
                inFlight.delete(room.roomId);
            }
            io.to(roomId).emit('roomUpdate', buildRoomUpdatePayload(room));
            broadcastRoomList();
            done({ success: true, added });
        } catch (error) {
            done({ success: false, error: error.message || 'เพิ่มบอทไม่สำเร็จ' });
        }
    });
    // ===== END COLORCARDS =====

    socket.on('spyfall_endDiscussion', function(data, callback) {
        try {
            const roomId = socket.roomId;
            const room = roomManager.getRoom(roomId);

            if (!room || room.settings.gameMode !== 'spyfall') {
                throw new Error('ไม่พบเกมนี้');
            }

            if (!isAdminSocket(room, socket)) {
                throw new Error('มีแค่หัวหน้าห้องที่จบช่วงคุยได้');
            }

            const spyfallEngine = getGameEngine('spyfall');
            const result = spyfallEngine.endDiscussionEarly(room);
            emitSpyfallRoomState(room);

            if (typeof callback === 'function') {
                callback({ success: true, ...result });
            }
        } catch (error) {
            if (typeof callback === 'function') {
                callback({ success: false, error: error.message });
            }
        }
    });

    // ส่งตาถาม: คนที่ถึงตา (หรือหัวหน้าห้องกดแทน) เลือกคนที่จะถาม → คนนั้นได้ถามต่อ
    socket.on('spyfall_passQuestion', function(data, callback) {
        try {
            const room = roomManager.getRoom(socket.roomId);
            if (!room || room.settings.gameMode !== 'spyfall') {
                throw new Error('ไม่พบเกมนี้');
            }
            const result = getGameEngine('spyfall').passQuestion(room, socket.playerId, data?.targetPlayerId, {
                isHost: isAdminSocket(room, socket)
            });
            emitSpyfallState(room);
            if (typeof callback === 'function') {
                callback({ success: true, ...result });
            }
        } catch (error) {
            if (typeof callback === 'function') {
                callback({ success: false, error: error.message });
            }
        }
    });

    // พร้อมโหวต: กดซ้ำ = ยกเลิก · เกินครึ่งของคนออนไลน์พร้อม → ไปโหวตทันที
    socket.on('spyfall_readyVote', function(data, callback) {
        try {
            const room = roomManager.getRoom(socket.roomId);
            if (!room || room.settings.gameMode !== 'spyfall') {
                throw new Error('ไม่พบเกมนี้');
            }
            const result = getGameEngine('spyfall').toggleReadyToVote(room, socket.playerId);
            if (result.advanced) {
                sendChatMessageToRoom(io, room.roomId, 'System', 'ผู้เล่นเกินครึ่งพร้อมโหวต — เริ่มโหวตจับสายลับ', '#95a5a6');
                emitSpyfallRoomState(room);
            } else {
                emitSpyfallState(room);
            }
            if (typeof callback === 'function') {
                callback({ success: true, ...result });
            }
        } catch (error) {
            if (typeof callback === 'function') {
                callback({ success: false, error: error.message });
            }
        }
    });

    // กติกาจริง: หยุดเวลากล่าวหา (คนละครั้ง/รอบ) · ไล่กล่าวหาตอนหมดเวลา · โหวตเห็นด้วย/ไม่เห็นด้วย
    function handleSpyfallAccusationCommand(socket, callback, run) {
        const done = typeof callback === 'function' ? callback : function() {};
        try {
            const room = roomManager.getRoom(socket.roomId);
            if (!room || room.settings.gameMode !== 'spyfall') {
                throw new Error('ไม่พบเกมนี้');
            }
            const result = run(room, getGameEngine('spyfall'), socket.playerId) || {};
            if (room.gameState.phase === 'finished') {
                emitSpyfallRoomState(room);
            } else {
                emitSpyfallState(room);
            }
            done({ success: true, ...result });
        } catch (error) {
            done({ success: false, error: error.message });
        }
    }

    socket.on('spyfall_accuse', function(data, callback) {
        handleSpyfallAccusationCommand(socket, callback, (room, engine, playerId) =>
            engine.stopClockAccuse(room, playerId, data?.targetPlayerId));
    });

    socket.on('spyfall_finalAccuse', function(data, callback) {
        handleSpyfallAccusationCommand(socket, callback, (room, engine, playerId) =>
            engine.finalAccuse(room, playerId, data?.targetPlayerId));
    });

    socket.on('spyfall_accuseVote', function(data, callback) {
        handleSpyfallAccusationCommand(socket, callback, (room, engine, playerId) =>
            engine.voteAccusation(room, playerId, data?.agree === true));
    });

    // หัวหน้าห้องเริ่มรอบถัดไปของแมตช์ได้เลย ไม่ต้องรอนับถอยหลัง
    socket.on('spyfall_nextRound', function(data, callback) {
        const done = typeof callback === 'function' ? callback : function() {};
        try {
            const room = roomManager.getRoom(socket.roomId);
            if (!room || room.settings.gameMode !== 'spyfall' || !room.gameState) {
                throw new Error('ไม่พบเกมนี้');
            }
            if (!isAdminSocket(room, socket)) {
                throw new Error('มีแค่หัวหน้าห้องที่เริ่มรอบต่อไปได้');
            }
            if (room.gameState.phase !== 'finished') {
                throw new Error('รอบนี้ยังไม่จบ');
            }
            if (getGameEngine('spyfall').isMatchOver(room)) {
                throw new Error('ครบทุกรอบแล้ว');
            }
            const started = startSpyfallNextRound(room);
            done({ success: started });
        } catch (error) {
            done({ success: false, error: error.message });
        }
    });

    socket.on('spyfall_vote', function(data, callback) {
        try {
            const roomId = socket.roomId;
            const playerId = socket.playerId;
            const targetPlayerId = data?.targetPlayerId;
            const room = roomManager.getRoom(roomId);

            if (!room || room.settings.gameMode !== 'spyfall') {
                throw new Error('ไม่พบเกมนี้');
            }

            const spyfallEngine = getGameEngine('spyfall');
            const result = spyfallEngine.submitVote(room, playerId, targetPlayerId);

            if (result.resolved && room.gameState.phase === 'finished') {
                emitSpyfallRoomState(room);
            } else {
                emitSpyfallState(room);
            }

            if (typeof callback === 'function') {
                callback({ success: true, ...result });
            }
        } catch (error) {
            if (typeof callback === 'function') {
                callback({ success: false, error: error.message });
            }
        }
    });

    // สายลับทายสถานที่: ถูก = สายลับชนะทันที, ผิด = แพ้ทันที (ทายได้ครั้งเดียว)
    socket.on('spyfall_guessLocation', function(data, callback) {
        try {
            const room = roomManager.getRoom(socket.roomId);
            if (!room || room.settings.gameMode !== 'spyfall') {
                throw new Error('ไม่พบเกมนี้');
            }
            const result = getGameEngine('spyfall').guessLocation(room, socket.playerId, data?.locationId);
            clearSpyfallPhaseTimer(room.roomId);
            emitSpyfallRoomState(room);
            if (typeof callback === 'function') {
                callback({ success: true, ...result });
            }
        } catch (error) {
            if (typeof callback === 'function') {
                callback({ success: false, error: error.message });
            }
        }
    });

    socket.on('spyfall_restartGame', function(data, callback) {
        try {
            const roomId = socket.roomId;
            const room = roomManager.getRoom(roomId);

            if (!room || room.settings.gameMode !== 'spyfall') {
                throw new Error('ไม่พบเกมนี้');
            }

            if (!isAdminSocket(room, socket)) {
                throw new Error('มีแค่หัวหน้าห้องที่จบเกมได้');
            }

            clearSpyfallPhaseTimer(roomId);
            clearSpyfallReturnTimer(roomId);

            if (data?.rematch) {
                getGameEngine('spyfall').startGame(room);
                room.chatHistory = (room.chatHistory || []).filter(entry => entry.playerName !== 'System');
                sendChatMessageToRoom(io, roomId, 'System', 'เล่นอีกรอบแล้ว — จำสถานที่หรือเล่นให้เนียน', '#1abc9c');
                logGameStartFromRoom(room);
                emitSpyfallRoomState(room);
                io.to(roomId).emit('roomUpdate', buildRoomUpdatePayload(room));
                broadcastRoomList();
                if (typeof callback === 'function') {
                    callback({ success: true });
                }
                return;
            }

            roomManager.resetRoomGame(roomId);

            const refreshedRoom = roomManager.getRoom(roomId);
            if (!refreshedRoom) {
                throw new Error('ไม่พบเกมนี้');
            }

            sendChatMessageToRoom(io, roomId, 'System', 'รอบ Spyfall จบแล้ว กลับไปตั้งเกมใหม่ในห้อง', '#1abc9c');
            io.to(roomId).emit('restartGame');
            io.to(roomId).emit('roomUpdate', buildRoomUpdatePayload(refreshedRoom));
            broadcastRoomList();

            if (typeof callback === 'function') {
                callback({ success: true });
            }
        } catch (error) {
            if (typeof callback === 'function') {
                callback({ success: false, error: error.message });
            }
        }
    });

    // ==================== UNDERCOVER ====================
    // คำใครไม่เหมือน — ทุกคำสั่งต้องแนบ step (engine ปัดคำสั่งค้างจากจอเก่า)

    safeOn(socket, 'undercover_requestState', function(data) {
        const room = getSocketRoom(socket, 'undercover');
        const playerId = socket.playerId;
        if (!room || (data?.roomId && data.roomId !== room.roomId) || (data?.playerId && data.playerId !== playerId)) {
            return;
        }
        syncUndercoverPhaseTimer(room);
        emitUndercoverState(room, socket.id, playerId);
    });

    function handleUndercoverCommand(socket, callback, run) {
        const done = typeof callback === 'function' ? callback : function() {};
        const room = getSocketRoom(socket, 'undercover');
        if (!room) {
            done({ success: false, error: 'ไม่พบห้องคำใครไม่เหมือน' });
            return;
        }
        try {
            run(room, socket.playerId);
        } catch (error) {
            done({ success: false, error: error.message || 'ทำรายการไม่สำเร็จ' });
            return;
        }
        emitUndercoverRoomState(room);
        done({ success: true });
    }

    function undercoverContext(data, extra = {}) {
        return { step: data?.step, ...extra };
    }

    safeOn(socket, 'undercover_ready', function(data, callback) {
        handleUndercoverCommand(socket, callback, (room, playerId) =>
            getGameEngine('undercover').submitReady(room, playerId, undercoverContext(data)));
    });

    safeOn(socket, 'undercover_clueDone', function(data, callback) {
        handleUndercoverCommand(socket, callback, (room, playerId) =>
            getGameEngine('undercover').submitClueDone(room, playerId, undercoverContext(data, { text: data?.text })));
    });

    safeOn(socket, 'undercover_skipSpeaker', function(data, callback) {
        handleUndercoverCommand(socket, callback, (room, playerId) =>
            getGameEngine('undercover').skipSpeaker(room, playerId, undercoverContext(data)));
    });

    safeOn(socket, 'undercover_vote', function(data, callback) {
        handleUndercoverCommand(socket, callback, (room, playerId) =>
            getGameEngine('undercover').submitVote(room, playerId, data?.targetPlayerId, undercoverContext(data)));
    });

    safeOn(socket, 'undercover_mrWhiteGuess', function(data, callback) {
        handleUndercoverCommand(socket, callback, (room, playerId) =>
            getGameEngine('undercover').submitMrWhiteGuess(room, playerId, data?.guess, undercoverContext(data)));
    });

    safeOn(socket, 'undercover_continue', function(data, callback) {
        handleUndercoverCommand(socket, callback, (room, playerId) =>
            getGameEngine('undercover').continueAfterResult(room, playerId, undercoverContext(data)));
    });

    safeOn(socket, 'undercover_backToLobby', function(data, callback) {
        const done = typeof callback === 'function' ? callback : function() {};
        const room = getSocketRoom(socket, 'undercover');
        if (!room || room.gameState?.phase !== 'finished') {
            done({ success: false, error: 'เกมยังไม่จบ' });
            return;
        }
        if (room.gameStarting) {
            done({ success: false, error: 'กำลังเริ่มเกมใหม่' });
            return;
        }
        if (!canReturnEveryoneToLobby(room, socket)) {
            done({ success: false, error: RETURN_ALL_DENIED, canReturnSelf: true });
            return;
        }
        done({ success: returnUndercoverGameToLobby(room.roomId) });
    });

    safeOn(socket, 'undercover_admin_reveal', function() {
        const room = getSocketRoom(socket, 'undercover');
        if (!room) return;
        // ดูคำทั้งวงได้เฉพาะแอดมินเว็บ — หัวห้องเป็นผู้เล่นด้วย ปล่อยให้ดูคือโกง
        if (!isSiteAdminPlayer(socket.playerId)) {
            io.to(socket.id).emit('undercover_admin_reveal_denied');
            return;
        }
        const requester = playerManager.getPlayer(socket.playerId);
        addServerLog(
            io, 'admin', room.roomId,
            `${requester?.playerName || socket.playerId} ใช้ /m ดูคำคำใครไม่เหมือนทั้งวง`,
            'warning',
            { gameMode: 'undercover', meta: { event: 'undercover_admin_reveal', playerId: socket.playerId } }
        );
        const reveal = getGameEngine('undercover').buildAdminReveal(room);
        reveal.players = reveal.players.map(p => ({ ...p, name: buildDisplayPlayerName(p.playerId, p.name) }));
        io.to(socket.id).emit('undercover_admin_reveal', reveal);
    });

    // Start game from lobby (redirect all players to game board)
    // ตั้งชื่อไว้ให้ "เล่นอีก" (endgame_rematch) ใช้ทางเริ่มเกมเดียวกันทุกโหมด
    const startGameFromLobbyHandler = function(data, callback) {
        try {
            const roomId = socket.roomId;
            if (!roomId) {
                if (typeof callback === 'function') callback({ success: false, error: 'ไม่พบห้อง' });
                return;
            }

            const room = roomManager.getRoom(roomId);
            if (!room) {
                if (typeof callback === 'function') callback({ success: false, error: 'ห้องไม่มีอยู่แล้ว' });
                return;
            }

            // ตรวจสอบสิทธิ์ admin
            if (!isAdminSocket(room, socket)) {
                if (typeof callback === 'function') callback({ success: false, error: 'ต้องเป็น admin เท่านั้น' });
                return;
            }

            // ตรวจสอบจำนวนผู้เล่นตามโหมดเกม
            const onlinePlayers = room.players.filter(p => p.socketId);
            const currentEngine = getGameEngine(room.settings.gameMode);
            const requiredPlayers = Number(currentEngine?.minPlayers || 3);
            const modeMaxPlayers = Number(currentEngine?.maxPlayers || 10);
            if (onlinePlayers.length < requiredPlayers) {
                if (typeof callback === 'function') callback({ success: false, error: `ต้องมีผู้เล่นออนไลน์อย่างน้อย ${requiredPlayers} คน` });
                return;
            }
            if (onlinePlayers.length > modeMaxPlayers) {
                if (typeof callback === 'function') callback({ success: false, error: `โหมดนี้เล่นได้ไม่เกิน ${modeMaxPlayers} คน` });
                return;
            }

            // สายลับคำใบ้: ทีมต้องครบก่อนนับถอยหลัง (หัวหน้าทีมละ 1 + ลูกทีม ≥1)
            if (room.settings.gameMode === 'codenames') {
                const codenamesBlock = codenamesRuntime.startBlockReason(room);
                if (codenamesBlock) {
                    if (typeof callback === 'function') callback({ success: false, error: codenamesBlock });
                    return;
                }
            }

            // ป้องกันกดซ้ำ
            if (room.gameStarting) {
                if (typeof callback === 'function') callback({ success: false, error: 'เกมกำลังเริ่มอยู่แล้ว' });
                return;
            }
            room.gameStarting = true;
            // ล้างตัวนับกลับห้องหลังผ่านการตรวจแล้วเท่านั้น — กด "เล่นอีก" แล้วไม่ผ่าน หน้าจบยังกลับห้องเองตามเดิม
            clearInsiderVoteTimer(roomId);
            clearInsiderReturnTimer(roomId);
            clearFinishedReturnTimer(roomId);

            // แจ้งให้ทุกคนรู้ว่ากำลังจะเริ่มเกม (แสดง countdown)
            io.to(roomId).emit('gameStartingCountdown', { countdown: 3 });
            onlinePlayers.forEach(p => {
                if (p.socketId) {
                    io.to(p.socketId).emit('gameStartingCountdown', { countdown: 3 });
                }
            });

            // รอ 3 วินาทีให้ผู้เล่นทุกคน sync ก่อนเริ่มเกมจริง
            setTimeout(() => {
                try {
                // ตรวจสอบอีกครั้งหลังรอ
                const currentRoom = roomManager.getRoom(roomId);
                if (!currentRoom) {
                    room.gameStarting = false;
                    return;
                }

                const currentOnlinePlayers = currentRoom.players.filter(p => p.socketId);
                if (currentOnlinePlayers.length < requiredPlayers) {
                    io.to(roomId).emit('gameStartCancelled', { error: `ผู้เล่นไม่ครบ ${requiredPlayers} คน` });
                    room.gameStarting = false;
                    resumeEndedTableReturn(currentRoom);
                    return;
                }
                if (currentOnlinePlayers.length > modeMaxPlayers) {
                    io.to(roomId).emit('gameStartCancelled', { error: `โหมดนี้เล่นได้ไม่เกิน ${modeMaxPlayers} คน` });
                    room.gameStarting = false;
                    resumeEndedTableReturn(currentRoom);
                    return;
                }

                if (currentRoom.settings.gameMode === 'werewolf') {
                    const werewolfEngine = getGameEngine('werewolf');
                    clearWerewolfTransitionTimer(roomId);
                    werewolfEngine.startGame(currentRoom);
                    currentRoom.chatHistory = (currentRoom.chatHistory || []).filter(entry => entry.playerName !== 'System');
                    currentRoom.werewolfChatHistory = [];
                    currentRoom.werewolfGhostChatHistory = [];

                    io.to(roomId).emit('gameStarting', { roomId: roomId });
                    currentOnlinePlayers.forEach(p => {
                        if (p.socketId) {
                            io.to(p.socketId).emit('gameStarting', { roomId: roomId });
                        }
                    });

                    sendChatMessageToRoom(io, roomId, 'System', 'เกม Werewolf เริ่มแล้ว คืนแรกกำลังเริ่ม ทุกคนเช็กบทของตัวเองได้เลย', '#2ecc71');
                    logGameStartFromRoom(currentRoom);
                    emitWerewolfRoomState(currentRoom);
                    room.gameStarting = false;
                    return;
                }

                if (currentRoom.settings.gameMode === 'blackmarket') {
                    const blackMarketEngine = getGameEngine('blackmarket');
                    blackMarketEngine.startGame(currentRoom);
                    currentRoom.chatHistory = (currentRoom.chatHistory || []).filter(entry => entry.playerName !== 'System');

                    io.to(roomId).emit('gameStarting', { roomId: roomId });
                    currentOnlinePlayers.forEach(p => {
                        if (p.socketId) {
                            io.to(p.socketId).emit('gameStarting', { roomId: roomId });
                        }
                    });

                    sendChatMessageToRoom(io, roomId, 'System', 'ตลาดมืดเปิดแล้ว รีบล็อกของก่อนคู่แข่งจะคว้าไป', '#f39c12');
                    logGameStartFromRoom(currentRoom);
                    emitBlackMarketState(currentRoom);

                    // Trigger bots after 5 seconds to let the human client redirect and load
                    setTimeout(() => {
                        const r = roomManager.getRoom(roomId);
                        if (r) runBotsForRoom(r).catch(console.error);
                    }, 5000);

                    room.gameStarting = false;
                    return;
                }

                if (currentRoom.settings.gameMode === 'coup') {
                    clearCoupPhaseTimer(roomId);
                    getGameEngine('coup').startGame(currentRoom);
                    currentRoom.chatHistory = (currentRoom.chatHistory || []).filter(entry => entry.playerName !== 'System');

                    io.to(roomId).emit('gameStarting', { roomId: roomId });
                    currentOnlinePlayers.forEach(p => {
                        if (p.socketId) {
                            io.to(p.socketId).emit('gameStarting', { roomId: roomId });
                        }
                    });

                    sendChatMessageToRoom(io, roomId, 'System',
                        'เกมโค่นอำนาจเริ่มแล้ว — โกหกได้ ท้าได้ ใครรอดคนสุดท้ายชนะ', '#a855f7');
                    logGameStartFromRoom(currentRoom);
                    emitCoupRoomState(currentRoom);
                    currentRoom.gameStarting = false;
                    return;
                }

                if (currentRoom.settings.gameMode === 'avalon') {
                    clearAvalonPhaseTimer(roomId);
                    getGameEngine('avalon').startGame(currentRoom);
                    currentRoom.chatHistory = (currentRoom.chatHistory || []).filter(entry => entry.playerName !== 'System');

                    io.to(roomId).emit('gameStarting', { roomId: roomId });
                    currentOnlinePlayers.forEach(p => {
                        if (p.socketId) {
                            io.to(p.socketId).emit('gameStarting', { roomId: roomId });
                        }
                    });

                    sendChatMessageToRoom(io, roomId, 'System',
                        'อวาลอนเริ่มแล้ว — ดูบทของคุณเงียบ ๆ แล้วกดพร้อม', '#60a5fa');
                    logGameStartFromRoom(currentRoom);
                    emitAvalonRoomState(currentRoom);
                    currentRoom.gameStarting = false;
                    return;
                }

                if (currentRoom.settings.gameMode === 'liar') {
                    clearLiarPhaseTimer(roomId);
                    getGameEngine('liar').startGame(currentRoom);
                    currentRoom.chatHistory = (currentRoom.chatHistory || []).filter(entry => entry.playerName !== 'System');

                    io.to(roomId).emit('gameStarting', { roomId: roomId });
                    currentOnlinePlayers.forEach(p => {
                        if (p.socketId) {
                            io.to(p.socketId).emit('gameStarting', { roomId: roomId });
                        }
                    });

                    sendChatMessageToRoom(io, roomId, 'System',
                        'ไพ่โกหกเริ่มแล้ว — ลงไพ่คว่ำ แล้วบอกว่าเป็นไพ่รอบนี้ คนอื่นท้าได้', '#ef4444');
                    logGameStartFromRoom(currentRoom);
                    emitLiarRoomState(currentRoom);
                    currentRoom.gameStarting = false;
                    return;
                }

                if (isPokerMode(currentRoom.settings.gameMode)) {
                    clearPokerPhaseTimer(roomId);
                    getGameEngine(currentRoom.settings.gameMode).startGame(currentRoom);
                    currentRoom.chatHistory = (currentRoom.chatHistory || []).filter(entry => entry.playerName !== 'System');

                    io.to(roomId).emit('gameStarting', { roomId: roomId });
                    currentOnlinePlayers.forEach(p => {
                        if (p.socketId) {
                            io.to(p.socketId).emit('gameStarting', { roomId: roomId });
                        }
                    });

                    const pokerLabel = currentRoom.settings.gameMode === 'poker4' ? 'สี่ใบเก' : 'ไพ่ 5 ใบ';
                    sendChatMessageToRoom(io, roomId, 'System',
                        pokerLabel + ' เริ่มแล้ว — แจกไพ่ ทิ้งคืนกลาง แล้ววัด 3 ใบที่ดีสุด', '#d4a017');
                    logGameStartFromRoom(currentRoom);
                    emitPokerRoomState(currentRoom);
                    currentRoom.gameStarting = false;
                    return;
                }

                if (currentRoom.settings.gameMode === 'setthi') {
                    setthiRuntime.startGame(currentRoom);
                    currentRoom.chatHistory = (currentRoom.chatHistory || []).filter(entry => entry.playerName !== 'System');
                    io.to(roomId).emit('gameStarting', { roomId: roomId });
                    currentOnlinePlayers.forEach(p => {
                        if (p.socketId) io.to(p.socketId).emit('gameStarting', { roomId: roomId });
                    });
                    sendChatMessageToRoom(io, roomId, 'System',
                        'เศรษฐีเริ่มแล้ว — ทอยเต๋า ซื้อเมือง สร้างแลนด์มาร์ก ผูกขาดชนะ (เงินในเกม ไม่มีมูลค่าจริง)', '#f5c86b');
                    logGameStartFromRoom(currentRoom);
                    setthiRuntime.emitRoomState(currentRoom);
                    currentRoom.gameStarting = false;
                    return;
                }

                if (currentRoom.settings.gameMode === 'slave') {
                    slaveRuntime.startGame(currentRoom);
                    io.to(roomId).emit('gameStarting', { roomId });
                    currentOnlinePlayers.forEach(p => { if (p.socketId) io.to(p.socketId).emit('gameStarting', { roomId }); });
                    logGameStartFromRoom(currentRoom);
                    slaveRuntime.emitRoomState(currentRoom);
                    currentRoom.gameStarting = false;
                    return;
                }

                if (currentRoom.settings.gameMode === 'colorcards') {
                    colorcardsRuntime.startGame(currentRoom);
                    currentRoom.chatHistory = (currentRoom.chatHistory || []).filter(entry => entry.playerName !== 'System');
                    io.to(roomId).emit('gameStarting', { roomId: roomId });
                    currentOnlinePlayers.forEach(p => {
                        if (p.socketId) io.to(p.socketId).emit('gameStarting', { roomId: roomId });
                    });
                    sendChatMessageToRoom(io, roomId, 'System',
                        'ไพ่ทิ้งสีเริ่มแล้ว — ลงสีหรือเลขให้ตรง ทิ้งให้หมดมือ เหลือใบเดียวอย่าลืมกดบอก!', '#f5c86b');
                    logGameStartFromRoom(currentRoom);
                    colorcardsRuntime.emitRoomState(currentRoom);
                    currentRoom.gameStarting = false;
                    return;
                }

                if (currentRoom.settings.gameMode === 'pokdeng') {
                    pokdengRuntime.startGame(currentRoom);
                    currentRoom.chatHistory = (currentRoom.chatHistory || []).filter(entry => entry.playerName !== 'System');
                    io.to(roomId).emit('gameStarting', { roomId: roomId });
                    currentOnlinePlayers.forEach(p => {
                        if (p.socketId) io.to(p.socketId).emit('gameStarting', { roomId: roomId });
                    });
                    sendChatMessageToRoom(io, roomId, 'System',
                        'ป๊อกเด้งเปิดโต๊ะแล้ว — ลงเดิมพัน แจก 2 ใบ ป๊อกเปิดเลย (ชิปในโต๊ะ ไม่มีมูลค่าจริง)', '#f5c86b');
                    logGameStartFromRoom(currentRoom);
                    pokdengRuntime.emitRoomState(currentRoom);
                    currentRoom.gameStarting = false;
                    return;
                }

                if (currentRoom.settings.gameMode === 'codenames') {
                    codenamesRuntime.startGame(currentRoom);
                    currentRoom.chatHistory = (currentRoom.chatHistory || []).filter(entry => entry.playerName !== 'System');
                    io.to(roomId).emit('gameStarting', { roomId: roomId });
                    currentOnlinePlayers.forEach(p => {
                        if (p.socketId) io.to(p.socketId).emit('gameStarting', { roomId: roomId });
                    });
                    const firstTeam = currentRoom.gameState.startingTeam === 'blue' ? 'ทีมน้ำเงิน' : 'ทีมแดง';
                    sendChatMessageToRoom(io, roomId, 'System',
                        `สายลับคำใบ้เริ่มแล้ว — ${firstTeam}เริ่มก่อน · หัวหน้าใบ้ได้ทีละคำ ห้ามบอกใบ้ทางอื่น`, '#f5c86b');
                    logGameStartFromRoom(currentRoom);
                    codenamesRuntime.emitRoomState(currentRoom);
                    currentRoom.gameStarting = false;
                    return;
                }

                if (currentRoom.settings.gameMode === 'party') {
                    partyRuntime.startGame(currentRoom);
                    currentRoom.chatHistory = (currentRoom.chatHistory || []).filter(entry => entry.playerName !== 'System');
                    io.to(roomId).emit('gameStarting', { roomId: roomId });
                    currentOnlinePlayers.forEach(p => {
                        if (p.socketId) io.to(p.socketId).emit('gameStarting', { roomId: roomId });
                    });
                    const kindMeta = partyRuntime.engine.KIND_META[currentRoom.gameState.kind] || {};
                    sendChatMessageToRoom(io, roomId, 'System', `เริ่มวงแล้ว — ${kindMeta.icon || ''} ${kindMeta.label || ''} · ระดับ${partyRuntime.engine.LEVEL_META[currentRoom.gameState.level]}`, '#ef5350');
                    logGameStartFromRoom(currentRoom);
                    partyRuntime.emitRoomState(currentRoom);
                    currentRoom.gameStarting = false;
                    return;
                }

                if (dummyRuntime.isMode(currentRoom.settings.gameMode)) {
                    dummyRuntime.startGame(currentRoom);
                    currentRoom.chatHistory = (currentRoom.chatHistory || []).filter(entry => entry.playerName !== 'System');
                    io.to(roomId).emit('gameStarting', { roomId: roomId });
                    currentOnlinePlayers.forEach(p => {
                        if (p.socketId) io.to(p.socketId).emit('gameStarting', { roomId: roomId });
                    });
                    sendChatMessageToRoom(io, roomId, 'System',
                        'ดัมมี่เริ่มแล้ว — จั่วหรือเก็บ เกิด ฝาก แล้วทิ้ง · 3 มือ รวมแต้ม', '#f5c86b');
                    logGameStartFromRoom(currentRoom);
                    dummyRuntime.emitRoomState(currentRoom);
                    currentRoom.gameStarting = false;
                    return;
                }

                if (liarDiceRuntime.isMode(currentRoom.settings.gameMode)) {
                    liarDiceRuntime.startGame(currentRoom);
                    currentRoom.chatHistory = (currentRoom.chatHistory || []).filter(entry => entry.playerName !== 'System');
                    io.to(roomId).emit('gameStarting', { roomId: roomId });
                    currentOnlinePlayers.forEach(p => {
                        if (p.socketId) io.to(p.socketId).emit('gameStarting', { roomId: roomId });
                    });
                    sendChatMessageToRoom(io, roomId, 'System',
                        'เต๋าโกหกเริ่มแล้ว — ทายสูงขึ้นหรือจับโกหก · เต๋า 1 เป็นไวลด์', '#f5c86b');
                    logGameStartFromRoom(currentRoom);
                    liarDiceRuntime.emitRoomState(currentRoom);
                    currentRoom.gameStarting = false;
                    return;
                }

                if (diceRuntime.isMode(currentRoom.settings.gameMode)) {
                    diceRuntime.startGame(currentRoom);
                    currentRoom.chatHistory = (currentRoom.chatHistory || []).filter(entry => entry.playerName !== 'System');
                    io.to(roomId).emit('gameStarting', { roomId: roomId });
                    currentOnlinePlayers.forEach(p => {
                        if (p.socketId) io.to(p.socketId).emit('gameStarting', { roomId: roomId });
                    });
                    const diceLabel = diceRuntime.label(currentRoom.settings.gameMode);
                    sendChatMessageToRoom(io, roomId, 'System',
                        `${diceLabel}เปิดโต๊ะแล้ว — ลงชิปแล้วกด ✔ · 10 รอบ (ชิปในโต๊ะ ไม่มีมูลค่าจริง)`, '#f5c86b');
                    logGameStartFromRoom(currentRoom);
                    diceRuntime.emitRoomState(currentRoom);
                    currentRoom.gameStarting = false;
                    return;
                }

                if (currentRoom.settings.gameMode === 'mystery') {
                    mysteryRuntime.startGame(currentRoom);
                    currentRoom.chatHistory = (currentRoom.chatHistory || []).filter(entry => entry.playerName !== 'System');
                    io.to(roomId).emit('gameStarting', { roomId: roomId });
                    currentOnlinePlayers.forEach(p => {
                        if (p.socketId) io.to(p.socketId).emit('gameStarting', { roomId: roomId });
                    });
                    sendChatMessageToRoom(io, roomId, 'System', `เปิดคดี "${currentRoom.gameState.case.title}" — ดูการ์ดตัวละครของคุณ แล้วกดพร้อม`, '#ef5350');
                    logGameStartFromRoom(currentRoom);
                    mysteryRuntime.emitRoomState(currentRoom);
                    currentRoom.gameStarting = false;
                    return;
                }

                if (currentRoom.settings.gameMode === 'wavelength') {
                    wavelengthRuntime.startGame(currentRoom);
                    currentRoom.chatHistory = (currentRoom.chatHistory || []).filter(entry => entry.playerName !== 'System');
                    io.to(roomId).emit('gameStarting', { roomId: roomId });
                    currentOnlinePlayers.forEach(p => {
                        if (p.socketId) io.to(p.socketId).emit('gameStarting', { roomId: roomId });
                    });
                    const wlState = currentRoom.gameState || {};
                    const wlStartText = wlState.variant === 'teams'
                        ? `คลื่นความคิดเริ่มแล้ว — แข่งทีม ${wavelengthRuntime.engine.TEAM_META[wlState.startTeam]?.name || ''}เริ่มก่อน · ถึง ${wavelengthRuntime.engine.WIN_SCORE} แต้มก่อนชนะ`
                        : wlState.variant === 'coop'
                            ? `คลื่นความคิดเริ่มแล้ว — ร่วมมือกัน ${wavelengthRuntime.engine.COOP_CARDS} การ์ด ช่วยกันหมุนเข็ม`
                            : 'คลื่นความคิดเริ่มแล้ว — ผู้ใบ้ใบ้ 1 คำ แล้วทุกคนหมุนเข็มทายว่าเป้าอยู่ตรงไหน';
                    sendChatMessageToRoom(io, roomId, 'System', wlStartText, '#5eead4');
                    logGameStartFromRoom(currentRoom);
                    wavelengthRuntime.emitRoomState(currentRoom);
                    currentRoom.gameStarting = false;
                    return;
                }

                if (currentRoom.settings.gameMode === 'drawguess') {
                    drawguessRuntime.startGame(currentRoom);
                    currentRoom.chatHistory = (currentRoom.chatHistory || []).filter(entry => entry.playerName !== 'System');
                    io.to(roomId).emit('gameStarting', { roomId: roomId });
                    currentOnlinePlayers.forEach(p => {
                        if (p.socketId) io.to(p.socketId).emit('gameStarting', { roomId: roomId });
                    });
                    sendChatMessageToRoom(io, roomId, 'System',
                        'วาดแล้วทายเริ่มแล้ว — ตาใครวาดเลือกคำ ที่เหลือพิมพ์ทายให้ไวที่สุด', '#38bdf8');
                    logGameStartFromRoom(currentRoom);
                    drawguessRuntime.emitRoomState(currentRoom);
                    currentRoom.gameStarting = false;
                    return;
                }

                if (currentRoom.settings.gameMode === 'spyfall') {
                    const spyfallEngine = getGameEngine('spyfall');
                    clearSpyfallPhaseTimer(roomId);
                    clearSpyfallReturnTimer(roomId);
                    spyfallEngine.startGame(currentRoom);
                    currentRoom.chatHistory = (currentRoom.chatHistory || []).filter(entry => entry.playerName !== 'System');

                    io.to(roomId).emit('gameStarting', { roomId: roomId });
                    currentOnlinePlayers.forEach(p => {
                        if (p.socketId) {
                            io.to(p.socketId).emit('gameStarting', { roomId: roomId });
                        }
                    });

                    sendChatMessageToRoom(io, roomId, 'System', 'เกมสายลับเริ่มแล้ว — จำสถานที่หรือเล่นให้เนียน', '#1abc9c');
                    logGameStartFromRoom(currentRoom);
                    emitSpyfallRoomState(currentRoom);
                    currentRoom.gameStarting = false;
                    return;
                }

                if (currentRoom.settings.gameMode === 'undercover') {
                    clearUndercoverPhaseTimer(roomId);
                    clearUndercoverReturnTimer(roomId);
                    getGameEngine('undercover').startGame(currentRoom);
                    currentRoom.chatHistory = (currentRoom.chatHistory || []).filter(entry => entry.playerName !== 'System');

                    io.to(roomId).emit('gameStarting', { roomId: roomId });
                    currentOnlinePlayers.forEach(p => {
                        if (p.socketId) {
                            io.to(p.socketId).emit('gameStarting', { roomId: roomId });
                        }
                    });

                    const ucCounts = currentRoom.gameState.roleCounts || {};
                    sendChatMessageToRoom(io, roomId, 'System',
                        `คำใครไม่เหมือนเริ่มแล้ว — คนคำแปลก ${ucCounts.undercover || 1} คน${ucCounts.mrWhite ? ' + คนไม่มีคำ' : ''} · แตะการ์ดดูคำของตัวเอง`, '#f5c86b');
                    logGameStartFromRoom(currentRoom);
                    emitUndercoverRoomState(currentRoom);
                    currentRoom.gameStarting = false;
                    return;
                }

                // สุ่มบทบาทก่อนเริ่มเกม
                randomRoles(currentRoom.gameState, currentRoom.settings);
                currentRoom.gameState.status = 'role';
                // ตั้งคำอัตโนมัติทันที (GM ยังแก้ได้ก่อนเปิดเผย)
                currentRoom.gameState.word = pickInsiderWord(currentRoom);
                console.log('[startGameFromLobby] Auto-set word:', currentRoom.gameState.word);

                // ส่งบทบาทแบบส่วนตัวให้แต่ละคน (ไม่ broadcast)
                emitInsiderRoleState(currentRoom);

                // ส่ง event ให้ทุกคนใน room redirect ไปหน้าเกม
                // ส่ง 2 ทางเพื่อกันเคส client บางตัวไม่ได้ join socket.io room จริงๆ
                // 1) Broadcast ไปที่ socket.io room
                io.to(roomId).emit('gameStarting', { roomId: roomId });

                // 2) ยิงตรงไปที่ socketId ของผู้เล่นออนไลน์ทุกคน
                currentOnlinePlayers.forEach(p => {
                    if (p.socketId) {
                        io.to(p.socketId).emit('gameStarting', { roomId: roomId });
                    }
                });

                const insiderModeMsg = currentRoom.settings.dualTraitorMode ? ' · โหมด 2 คนแอบรู้คำ' : '';
                sendChatMessageToRoom(io, roomId, 'System', `เกม Insider เริ่มแล้ว${insiderModeMsg}`, '#9b59b6');
                announceInsiderMaster(currentRoom);
                logGameStartFromRoom(currentRoom, insiderModeMsg);

                room.gameStarting = false;
                } catch (deferredError) {
                    // ถ้า startGame ล้มกลางคัน ต้องปลดธง gameStarting เสมอ
                    // ไม่งั้นห้องนี้กดเริ่มเกมไม่ได้อีกเลย (ติด "เกมกำลังเริ่มอยู่แล้ว" ถาวร)
                    console.error('Error in deferred game start:', deferredError);
                    addServerLog(io, 'error', roomId, `เริ่มเกมไม่สำเร็จ: ${deferredError.message}`, 'error', {
                        meta: { event: 'game_start_failed', playerId: socket.playerId || null }
                    });
                    room.gameStarting = false;
                    io.to(roomId).emit('gameStartCancelled', { error: deferredError.message || 'เริ่มเกมไม่สำเร็จ ลองใหม่อีกครั้ง' });
                    resumeEndedTableReturn(roomManager.getRoom(roomId));
                }
            }, 3000); // รอ 3 วินาที
            
            if (typeof callback === 'function') callback({ success: true, message: 'เกมจะเริ่มใน 3 วินาที...' });
        } catch (error) {
            console.error('Error starting game from lobby:', error);
            addServerLog(io, 'error', socket.roomId || null, `เริ่มเกมไม่สำเร็จ: ${error.message}`, 'error', {
                meta: { event: 'game_start_failed', playerId: socket.playerId || null }
            });
            if (typeof callback === 'function') callback({ success: false, error: error.message });
        }
    };
    socket.on('startGameFromLobby', startGameFromLobbyHandler);

    // ==================== จบเกม: เล่นอีก (หัวห้อง) / กลับห้อง (ทุกคน) — ทุกโหมดใช้ชุดเดียว ====================
    // ฝั่งจอ: public/js/endGame.js (ปุ่ม data-eg="again" / data-eg="back") · กติกา: games/endgame.js
    safeOn(socket, 'endgame_rematch', function(data, callback) {
        const done = typeof callback === 'function' ? callback : function() {};
        const room = getSocketRoom(socket);
        if (room && data?.roomId && data.roomId !== room.roomId) return done({ success: false, error: 'ไม่พบห้อง' });
        const block = endgame.rematchBlockReason(room, {
            isHost: !!room && isAdminSocket(room, socket),
            gameOver: tableGameOver(room),
            starting: !!room?.gameStarting
        });
        if (block) return done({ success: false, error: block });
        const mode = room.settings?.gameMode || 'insider';
        // Insider เริ่มรอบใหม่บนหน้าเดิม (สุ่มบทใหม่ คำใหม่) ไม่ต้องย้ายหน้า
        if (mode === 'insider') {
            const error = startInsiderRematch(room);
            done(error ? { success: false, error } : { success: true, rematch: true });
            io.to(room.roomId).emit('roomUpdate', buildRoomUpdatePayload(room));
            return;
        }
        // ตลาดมืด: บันทึกผลโต๊ะที่ปิดแล้วก่อนเปิดเมืองใหม่ (กันล้างผลก่อนนับสถิติ)
        if (mode === 'blackmarket') {
            finalizeBlackMarketGameIfNeeded(room);
            clearBlackMarketPhaseTimer(room.roomId);
        }
        if (mode === 'werewolf') {
            clearWerewolfPhaseTimer(room.roomId);
            clearWerewolfTransitionTimer(room.roomId);
        }
        startGameFromLobbyHandler({ roomId: room.roomId }, function(res) {
            done(res && res.success ? { success: true, rematch: true } : (res || { success: false, error: 'เริ่มใหม่ไม่สำเร็จ' }));
        });
    });

    safeOn(socket, 'endgame_backToRoom', function(data, callback) {
        const done = typeof callback === 'function' ? callback : function() {};
        const room = getSocketRoom(socket);
        if (room && data?.roomId && data.roomId !== room.roomId) return done({ success: false, error: 'ไม่พบห้อง' });
        const result = endgame.backAction(room, {
            canReturnAll: !!room && canReturnEveryoneToLobby(room, socket),
            gameOver: tableGameOver(room),
            starting: !!room?.gameStarting
        });
        if (result.error) return done({ success: false, error: result.error });
        if (result.action === 'self') return done({ success: true, self: true });
        // หัวห้องพาทั้งโต๊ะกลับ = ทุกคนหลุดจากหน้าจบที่กำลังอ่าน → ต้องแตะยืนยันอีกครั้งก่อน (ภายใน 3 วิ ฝั่ง client)
        if (data?.confirm !== true) return done({ success: false, needConfirm: true });
        done({ success: returnEndedTableToLobby(room), all: true });
    });

    // Admin request word and roles
    safeOn(socket, 'admin_request_word_roles', function() {
        const roomId = socket.roomId;
        if (!roomId) return;

        const room = roomManager.getRoom(roomId);
        if (!room) return;

        // ส่องคำลับ/บทบาท = สิทธิ์ site admin เท่านั้น (หัวห้องเป็นผู้เล่นด้วย ห้ามเห็น) และเฉพาะ Insider
        const insiderMode = !room.settings?.gameMode || room.settings.gameMode === 'insider';
        if (!isSiteAdminPlayer(socket.playerId) || !insiderMode) {
            io.to(socket.id).emit('admin_word_roles_denied', { message: 'คำสั่งนี้ใช้ได้เฉพาะแอดมินเว็บในเกม Insider เท่านั้น' });
            return;
        }

        io.to(socket.id).emit('admin_word_roles', {
            word: room.gameState.word,
            players: room.gameState.players.map(p => ({ name: buildDisplayPlayerName(p.playerId, p.name), role: p.role }))
        });
    });

    // Insider: เริ่มรอบใหม่บนหน้าเดิม (ปุ่มเล่นอีกของหัวห้อง) — คืนข้อความ error หรือ null
    function startInsiderRematch(room) {
        const roomId = room.roomId;

        // ทายถูกแล้ว (คุย/โหวต) — หัวห้องสุ่มรอบใหม่ทับไม่ได้ ผลจะหาย (แอดมินเว็บยังทำได้เผื่อห้องค้าง)
        if (['discussion', 'vote1', 'vote2', 'tiebreak'].includes(room.gameState.status) && !isSiteAdminPlayer(socket.playerId)) {
            return 'กำลังโหวตอยู่ รอผลโหวตก่อนค่อยเริ่มรอบใหม่';
        }

        // R1: ต้องมีคนออนไลน์อย่างน้อย 4 (เล่นอีกรอบหลังมีคนออก)
        const onlineForRematch = (room.gameState.players || []).filter(p => !!p.socketId).length;
        if (onlineForRematch < insiderEngine.minPlayers) {
            return `ต้องมีผู้เล่นออนไลน์อย่างน้อย ${insiderEngine.minPlayers} คน`;
        }

        if (!actionAllowedCooldown(room.gameState, 2)) {
            return 'กดถี่เกินไป รอสักครู่';
        }

        // Clear existing countdown
        if (roomCountdowns.has(roomId)) {
            clearInterval(roomCountdowns.get(roomId));
            roomCountdowns.delete(roomId);
        }
        clearInsiderVoteTimer(roomId);
        clearInsiderReturnTimer(roomId);

        randomRoles(room.gameState, room.settings);
        room.gameState.word = pickInsiderWord(room, [room.gameState.word]);
        room.gameState.status = 'role';
        
        // นับจำนวนจอมบงการในเกมนี้
        const numTraitors = room.gameState.players.filter(p => p.role === traitorRole).length;

        emitInsiderRoleState(room);
        
        // Send chat notification
        const modeMsg = numTraitors === 2 ? ' (โหมด 2 คนแอบรู้คำ!)' : '';
        sendChatMessageToRoom(io, roomId, 'System', `เริ่มเกมใหม่! บทบาทถูกสุ่มแล้ว${modeMsg}`, '#9b59b6');
        announceInsiderMaster(room);
        logGameStartFromRoom(room, modeMsg);
        return null;
    }

    // Reset game (start new round)
    safeOn(socket, 'resetGame', function() {
        const roomId = socket.roomId;
        if (!roomId) return;

        const room = roomManager.getRoom(roomId);
        if (!room) return;

        if (!isAdminSocket(room, socket)) {
            io.to(socket.id).emit('notAuthorized', { message: 'ต้องเป็นแอดมินเท่านั้น' });
            return;
        }
        const error = startInsiderRematch(room);
        if (error && error !== 'กดถี่เกินไป รอสักครู่') io.to(socket.id).emit('notAuthorized', { message: error });
    });

    // Reveal word (only GM can do this, and only after word is set)
    safeOn(socket, 'revealWord', function() {
        const roomId = socket.roomId;
        if (!roomId) return;

        const room = roomManager.getRoom(roomId);
        if (!room) return;
        
        // เช็คว่าเป็น GM หรือไม่
        const playerId = socket.playerId;
        const player = room.gameState.players.find(p => p.playerId === playerId);
        if (!player || player.role !== gameMasterRole) {
            console.log('[revealWord] Not game master, playerId:', playerId);
            return;
        }
        
        // เช็คว่ามี word แล้วหรือยัง
        if ((room.gameState.status === 'role' || room.gameState.status === 'word') && !room.gameState.word) {
            console.log('[revealWord] No word set yet');
            io.to(socket.id).emit('error', { message: 'กรุณาตั้งคำก่อน' });
            return;
        }
        insiderRevealWord(room);
    });

    // Get 5 random word suggestions for GM to choose from
    safeOn(socket, 'getWordSuggestions', function(data, callback) {
        const roomId = socket.roomId;
        if (!roomId) {
            if (typeof callback === 'function') callback({ ok: false, error: 'not_in_room' });
            return;
        }
        const room = roomManager.getRoom(roomId);
        if (!room) {
            if (typeof callback === 'function') callback({ ok: false, error: 'room_not_found' });
            return;
        }
        const playerId = socket.playerId;
        const me = room.gameState.players.find(p => p.playerId === playerId);
        if (!me || me.role !== gameMasterRole) {
            if (typeof callback === 'function') callback({ ok: false, error: 'not_game_master' });
            return;
        }

        // สุ่ม 5 คำโดยไม่ซ้ำกัน
        const poolSize = getInsiderWordPool().length;
        const suggestions = [];
        while (suggestions.length < Math.min(5, poolSize)) {
            suggestions.push(pickInsiderWord(room, suggestions));
        }

        if (typeof callback === 'function') callback({ ok: true, words: suggestions });
    });

    // Set word
    safeOn(socket, 'setWord', function(data, callback) {
        const roomId = socket.roomId;
        if (!roomId) {
            if (typeof callback === 'function') callback({ ok: false, error: 'not_in_room' });
            return;
        }

        const room = roomManager.getRoom(roomId);
        if (!room) {
            if (typeof callback === 'function') callback({ ok: false, error: 'room_not_found' });
            return;
        }

        const playerId = socket.playerId;
        if (!playerId) {
            if (typeof callback === 'function') callback({ ok: false, error: 'not_authenticated' });
            return;
        }

        const me = room.gameState.players.find(p => p.playerId === playerId);
        if (!me || me.role !== gameMasterRole) {
            if (typeof callback === 'function') callback({ ok: false, error: 'not_game_master' });
            return;
        }

        // ตั้งคำได้เฉพาะก่อนเปิดคำ
        if (room.gameState.status !== 'role') {
            if (typeof callback === 'function') callback({ ok: false, error: 'wrong_phase' });
            return;
        }

        let wordToSet = '';
        if (data && typeof data.word === 'string' && data.word.trim() !== '') {
            wordToSet = data.word.trim();
            if (wordToSet.length > 100) {
                if (typeof callback === 'function') callback({ ok: false, error: 'คำต้องไม่เกิน 100 ตัวอักษร' });
                return;
            }
        } else {
            wordToSet = pickInsiderWord(room, [room.gameState.word]);
            if (!wordToSet) {
                if (typeof callback === 'function') callback({ ok: false, error: 'no_word_available' });
                return;
            }
        }
        
        room.gameState.word = wordToSet;
        
        if (typeof callback === 'function') callback({ ok: true });
    });

    // รายชื่อคนที่เป็น "คนทายถูก" ได้ (ทุกคนยกเว้นผู้ดำเนินเกม) — ให้ปุ่มทายถูกของผู้ดำเนินเกม/หัวห้อง
    safeOn(socket, 'insiderGuessCandidates', function(data, callback) {
        if (typeof callback !== 'function') return;
        const room = socket.roomId ? roomManager.getRoom(socket.roomId) : null;
        if (!room || room.gameState?.status !== 'in_progress') return callback({ ok: false, error: 'wrong_phase' });
        const caller = room.gameState.players.find(p => p.playerId === socket.playerId);
        const isMaster = !!caller && caller.role === gameMasterRole;
        if (!isMaster && !isAdminSocket(room, socket)) return callback({ ok: false, error: 'not_allowed' });
        callback({
            ok: true,
            players: room.gameState.players
                .filter(p => insiderEngine.canBeGuesser(p))
                .map(p => ({ playerId: p.playerId, name: p.name, online: !!p.socketId }))
        });
    });

    // ทายถูก (R6) — ผู้ดำเนินเกม (หรือหัวห้องกดแทน) บอกว่า "ใคร" พูดคำลับถูก → ไปช่วงคุย
    safeOn(socket, 'wordFound', function(data) {
        const roomId = socket.roomId;
        if (!roomId) return;

        const room = roomManager.getRoom(roomId);
        if (!room) return;

        // ผู้ดำเนินเกมคือคนที่รู้ว่ามีคนทายถูก — กดเองได้ (หัวห้องกดแทนได้ด้วย)
        const caller = room.gameState.players.find(p => p.playerId === socket.playerId);
        const isMaster = !!caller && caller.role === gameMasterRole;
        if (!isMaster && !isAdminSocket(room, socket)) {
            io.to(socket.id).emit('notAuthorized', { message: 'เฉพาะคนตอบหรือหัวห้องที่กดยืนยันว่าทายถูกได้' });
            return;
        }
        // เฉพาะช่วงถาม–ตอบเท่านั้น — กันเปิดโหวตก่อนเปิดคำ หรือ replay หลังจบเกม
        if (room.gameState.status !== 'in_progress') return;

        const guesserId = data && typeof data === 'object' ? String(data.guesserId || '') : '';
        if (!insiderWordFound(room, guesserId)) {
            io.to(socket.id).emit('notAuthorized', { message: 'เลือกคนที่ทายคำลับถูกก่อน (คนตอบทายเองไม่ได้)' });
        }
    });

    // จบช่วงคุยก่อนเวลา (กติกาจริง: คุยจนทุกคนพอใจ หรือทรายหมด) — ผู้ดำเนินเกม/หัวห้อง
    // ชื่อ event เดิม displayVote2 ยังรับไว้ (ปุ่มเก่าของหัวห้อง)
    function handleEndDiscussion() {
        const roomId = socket.roomId;
        if (!roomId) return;
        const room = roomManager.getRoom(roomId);
        if (!room || room.gameState.status !== 'discussion') return;
        const caller = room.gameState.players.find(p => p.playerId === socket.playerId);
        const isMaster = !!caller && caller.role === gameMasterRole;
        if (!isMaster && !isAdminSocket(room, socket)) {
            io.to(socket.id).emit('notAuthorized', { message: 'เฉพาะคนตอบหรือหัวห้องที่กดไปโหวตได้' });
            return;
        }
        endInsiderDiscussion(room, 'manual');
    }
    safeOn(socket, 'insiderEndDiscussion', handleEndDiscussion);
    safeOn(socket, 'displayVote2', handleEndDiscussion);

    // Vote1 (R7) — คนทายถูกคือจอมบงการไหม: ทุกคนยกเว้นคนทายถูก (ผู้ดำเนินเกมโหวตด้วย)
    safeOn(socket, 'vote1', function(object) {
        const roomId = socket.roomId;
        if (!roomId) return;

        const room = roomManager.getRoom(roomId);
        if (!room) return;

        const playerId = socket.playerId;
        if (!playerId) return;
        if (!object || typeof object !== 'object') return;
        if (room.gameState.status !== 'vote1') return;

        const player = room.gameState.players.find(p => p.playerId === playerId);
        const denied = insiderEngine.voteDenyReason(room.gameState, player, 'vote1');
        if (denied) {
            io.to(socket.id).emit('voteError', { phase: 'vote1', message: denied, locked: true });
            return;
        }
        const choice = object.vote === 'yes' || object.vote === true ? 'yes'
            : (object.vote === 'no' || object.vote === false ? 'no' : null);
        if (!choice) {
            io.to(socket.id).emit('voteError', { phase: 'vote1', message: 'เลือก ใช่ หรือ ไม่ใช่' });
            return;
        }
        applyInsiderVote1(room, player, choice);
    });

    // Vote2 (R8) — ชี้ตัวจอมบงการ: ทุกคนโหวต (รวมผู้ดำเนินเกม/คนทายถูก) · tiebreak = คนทายถูกเลือกจากคนที่เสมอ
    safeOn(socket, 'vote2', function(object) {
        const roomId = socket.roomId;
        if (!roomId) return;

        const room = roomManager.getRoom(roomId);
        if (!room) return;

        const playerId = socket.playerId;
        if (!playerId) return;

        if (!object || typeof object !== 'object' || Array.isArray(object)) {
            io.to(socket.id).emit('voteError', { message: 'รูปแบบคะแนนไม่ถูกต้อง กรุณาเลือกใหม่' });
            return;
        }

        const status = room.gameState.status;
        if (status !== 'vote2' && status !== 'tiebreak') return;

        const player = room.gameState.players.find(p => p.playerId === playerId);
        if (!player) return;
        const denied = insiderEngine.voteDenyReason(room.gameState, player, status);
        if (denied) {
            io.to(socket.id).emit('voteError', { message: denied, locked: true });
            return;
        }

        const rawChoices = Array.isArray(object.votes) ? object.votes : [object.vote];
        const candidateIds = buildInsiderVote2Payload(room).players.map(c => c.playerId);
        const candidateByKey = new Map();
        room.gameState.players.forEach(p => {
            if (!candidateIds.includes(p.playerId)) return;
            candidateByKey.set(p.playerId, p.playerId);
            candidateByKey.set(p.name, p.playerId);
        });
        const uniqueChoices = Array.from(new Set(rawChoices.map(choice => candidateByKey.get(choice)).filter(Boolean)));

        const error = applyInsiderVote2(room, player, rawChoices, uniqueChoices);
        if (error) io.to(socket.id).emit('voteError', { message: error });
    });

    // Start game — เริ่มนาฬิกาถาม–ตอบ (R4)
    safeOn(socket, 'startGame', function() {
        const roomId = socket.roomId;
        if (!roomId) return;

        const room = roomManager.getRoom(roomId);
        if (!room) return;

        if (!isAdminSocket(room, socket)) {
            io.to(socket.id).emit('notAuthorized', { message: 'ต้องเป็นแอดมินเท่านั้น' });
            return;
        }

        // เริ่มนับเวลาได้เฉพาะหลังเปิดคำแล้ว (กันเริ่มซ้ำ/รีสตาร์ทกลางโหวต)
        if (room.gameState.status !== 'word') return;
        if (!actionAllowedCooldown(room.gameState, 2)) return;

        const counter = Math.max(1, Math.round(Number(room.settings.roundTime) || 300));
        room.gameState.questionSeconds = counter;
        // เก็บเวลาหมดไว้เพื่อ resync ตอน reconnect/reload/restart
        room.gameState.countdownEndsAt = Date.now() + counter * 1000;
        room.gameState.status = 'in_progress';

        io.to(roomId).emit('countdownUpdate', counter);
        armInsiderQuestionCountdown(room);

        const master = getInsiderMaster(room.gameState);
        io.to(roomId).emit('startGame', { masterName: master ? master.name : null, masterId: master ? master.playerId : null });
        sendChatMessageToRoom(io, roomId, 'System', 'เริ่มจับเวลาถาม–ตอบแล้ว!', '#2ecc71');
    });

    // Send message
    safeOn(socket, 'sendMessage', function(data) {
        const room = getSocketRoom(socket);
        const player = room && playerManager.getPlayer(socket.playerId);
        if (!player) return;
        const { roomId } = room, { playerId } = player;
        roomManager.markPlayerActive(roomId, playerId);

        // XSS Protection: sanitize message (escape HTML special chars only, preserve Thai/Unicode)
        let safeMessage = data?.message;
        if (typeof safeMessage !== 'string') return;
        safeMessage = safeMessage.trim();
        if (!safeMessage) return;
        if (safeMessage.length > 500) return socket.emit('chatError', { message: 'ยาวเกินไป ส่งได้ครั้งละ 500 ตัวอักษร' });
        // Escape only HTML special characters: < > & " '
        safeMessage = safeMessage
            .replace(/&/g, '&amp;')
            .replace(/</g, '&lt;')
            .replace(/>/g, '&gt;')
            .replace(/"/g, '&quot;')
            .replace(/'/g, '&#39;');

        safeMessage = gameSettingsManager.filterProfanity(safeMessage);

        // วาดแล้วทาย: ระหว่างเกมพิมพ์ได้แค่ช่องทายคำ (แชทห้องจะหลุดคำตอบให้คนที่ยังทายไม่ถูก)
        if (room.settings.gameMode === 'drawguess' && roomManager.isRoomGameInProgress(room)) {
            io.to(socket.id).emit('chatError', { message: 'ระหว่างเกมพิมพ์ในช่องทายคำแทนนะ' });
            return;
        }

        // สายลับคำใบ้: หัวหน้า (เห็นกุญแจ) ห้ามแชทระหว่างเกม — คู่มือห้ามใบ้ทางอื่นนอกจากคำใบ้
        if (room.settings.gameMode === 'codenames') {
            const codenamesChatBlock = codenamesRuntime.engine.chatBlockReason(room, playerId);
            if (codenamesChatBlock) {
                io.to(socket.id).emit('chatError', { message: codenamesChatBlock });
                return;
            }
        }

        if (room.settings.gameMode === 'werewolf') {
            const gamePlayer = room.gameState?.players?.find(candidate => candidate.playerId === playerId);
            if (!gamePlayer) {
                io.to(socket.id).emit('chatError', { message: 'ไม่พบสถานะผู้เล่นในเกม Werewolf' });
                return;
            }

            if (gamePlayer.alive === false && !room.gameState?.winner) {
                if (isWerewolfGhostChatMember(room, playerId)) {
                    sendWerewolfGhostMessage(io, room, player, safeMessage, quoteFromRoom(room, 'ghost', data.replyTo));
                    return;
                }
                io.to(socket.id).emit('chatError', { message: 'คุณตายแล้ว จึงส่งข้อความในเกมนี้ไม่ได้' });
                return;
            }

            if (room.gameState?.phase === 'night') {
                if (!isWerewolfNightChatEligible(room, playerId)) {
                    io.to(socket.id).emit('chatError', { message: 'ตอนกลางคืนมีเฉพาะหมาป่าที่ยังมีชีวิตเท่านั้นที่คุยกันเองได้' });
                    return;
                }

                sendWerewolfNightTeamMessage(io, room, player, safeMessage, quoteFromRoom(room, 'werewolf', data.replyTo));
                return;
            }
        }

        // บอทหมาป่า "ฟัง" แชทกลางวันของคนจริง (ข้อมูลสาธารณะ: อ้างบท/ผลตรวจ/ชี้ตัว/ขอให้โหวต)
        if (room.settings.gameMode === 'werewolf' && ['day-discussion', 'day-vote'].includes(room.gameState?.phase)) {
            try { werewolfBots.noteChat(room, playerId, safeMessage); } catch (error) { /* อ่านไม่ออกก็ข้าม */ }
        }
        sendChatMessageToRoom(io, roomId, player.playerName, safeMessage, player.color, quoteFromRoom(room, 'public', data.replyTo), playerId, player.avatar || '👤', player.avatarFrame || 'none', player.avatarImage || null);
    });

    // ประวัติรอบ Insider 🕘 (เฉพาะรอบที่จบแล้ว) — ส่งให้คนที่เพิ่งเปิดหน้า/ต่อเน็ตใหม่
    safeOn(socket, 'insider_requestRoundLog', function(data, callback) {
        if (typeof callback !== 'function') return;
        const room = socket.roomId ? roomManager.getRoom(socket.roomId) : null;
        const member = room?.players?.some(p => p.playerId === socket.playerId);
        callback({ success: !!member, log: member && Array.isArray(room.insiderRoundLog) ? room.insiderRoundLog : [] });
    });

    // GM Quick Reaction (ผู้ดำเนินเกมตอบด่วน)
    safeOn(socket, 'gmReaction', function(data) {
        const room = getSocketRoom(socket);
        if (!room) return;
        const { roomId } = room, { playerId } = socket;

        // ตรวจสอบว่าเป็นผู้ดำเนินเกมจริงหรือไม่
        const gameStatePlayer = room.gameState.players.find(p => p.playerId === playerId);
        if (!gameStatePlayer || gameStatePlayer.role !== 'ผู้ดำเนินเกม') {
            return; // ไม่ใช่ผู้ดำเนินเกม
        }

        if (!data || !['yes', 'no', 'maybe'].includes(data.reactionType)) return;
        const targetMessageId = String(data.targetMessageId || '');
        // จำคำตอบไว้ในประวัติแชท — คนที่ refresh/ต่อเน็ตใหม่ยังเห็นว่าถามอะไรไปแล้ว ได้คำตอบอะไร
        const historyEntry = Array.isArray(room.chatHistory)
            ? room.chatHistory.find(entry => entry && entry.messageId === targetMessageId)
            : null;
        if (historyEntry) historyEntry.gmReaction = data.reactionType;
        // นับคำถามที่ GM ตอบในช่วงถาม–ตอบ (คำตอบเห็นกันทั้งห้องอยู่แล้ว) → ประวัติรอบ 🕘
        if (room.gameState.status === 'in_progress' && targetMessageId) {
            const answered = Array.isArray(room.gameState.answeredQuestionIds) ? room.gameState.answeredQuestionIds : [];
            if (!answered.includes(targetMessageId)) room.gameState.answeredQuestionIds = [...answered, targetMessageId].slice(-500);
        }

        // ส่ง reaction ไปให้ทุกคนในห้อง
        io.to(roomId).emit('gmReactionReceived', {
            targetMessageId: targetMessageId,
            reactionType: data.reactionType, // 'yes', 'no', 'maybe'
            gmName: gameStatePlayer.name
        });
    });

    // Disconnect
    socket.on('disconnect', function() {
        // เซิร์ฟเวอร์ตัดสายเองตอนปิด: ไม่มีใครออกจากห้อง ทุกคนกำลังต่อไปตัวใหม่
        if (startup.getPhase() === 'stopping') return;
        // ลบออกจาก adminSockets ถ้าเป็น admin
        adminSockets.delete(socket.id);
        werewolfStaticSentBySocket.delete(socket.id);
        
        const roomId = socket.roomId;
        const playerId = socket.playerId;

        if (roomId && playerId) {
            // เช็คว่า player มี socket อื่นที่ยัง active อยู่หรืสไม่ (เช่น เปิดหลายแท็บ)
            const hasOtherActiveSockets = Array.from(io.sockets.sockets.values()).some(
                s => s.playerId === playerId && s.id !== socket.id && s.connected && !s.observerRoomId
            );
            
            if (hasOtherActiveSockets) {
                console.log(`[Disconnect] Player ${playerId} has other active sockets, skipping cleanup`);
                socketRoomMap.delete(socket.id);
                // แท็บที่ปิดเป็นตัวที่ห้องจำไว้ → ย้ายไปแท็บที่ยังเปิดอยู่ ไม่งั้นข้อความส่วนตัว
                // (บท/คำลับ/ผลโหวต) ส่งไปหา socket ที่ตายแล้ว แท็บที่เหลือไม่ได้รับเลย
                const room = roomManager.getRoom(roomId);
                const member = room?.players?.find(p => p.playerId === playerId);
                if (member && member.socketId === socket.id) {
                    const others = Array.from(io.sockets.sockets.values())
                        .filter(s => s.playerId === playerId && s.id !== socket.id && s.connected && !s.observerRoomId);
                    const next = others.find(s => s.roomId === roomId) || others[0];
                    if (next) roomManager.updatePlayerSocketId(roomId, playerId, next.id);
                }
                return;
            }
            
            // แค่เคลียร์ socketId ไม่ลบผู้เล่นออก (รอให้ reconnect)
            const updatedRoom = roomManager.disconnectPlayer(roomId, playerId);
            if (updatedRoom) {
                // ส่ง roomUpdate ทันที (เพื่ออัปเดต online status)
                io.to(roomId).emit('roomUpdate', buildRoomUpdatePayload(updatedRoom));
                advanceBlackMarketAfterDisconnect(updatedRoom);
                if (updatedRoom.settings?.gameMode === 'wavelength') wavelengthRuntime.handlePresence(updatedRoom);
                if (updatedRoom.settings?.gameMode === 'party') partyRuntime.handlePresence(updatedRoom);
                if (updatedRoom.settings?.gameMode === 'mystery') mysteryRuntime.handlePresence(updatedRoom);
                if (updatedRoom.settings?.gameMode === 'coup') scheduleCoupOfflineCheck(roomId, COUP_OFFLINE_GRACE_MS + 50);

                // ตั้ง timeout ก่อนส่งข้อความ "หลุดการเชื่อมต่อ" และลบผู้เล่นออกจากห้อง
                const player = playerManager.getPlayer(playerId);
                if (player) {
                    // ยกเลิก timeout เก่าถ้ามี
                    if (disconnectTimeouts.has(playerId)) {
                        clearTimeout(disconnectTimeouts.get(playerId));
                    }
                    
                    const timeout = setTimeout(() => {
                        // เช็คว่ายังไม่ได้ reconnect จริงๆ (ยังไม่มี socketId ใหม่)
                        const currentRoom = roomManager.getRoom(roomId);
                        if (currentRoom) {
                            const playerInRoom = currentRoom.players.find(p => p.playerId === playerId);
                            if (playerInRoom && !playerInRoom.socketId) {
                                // ส่งข้อความแจ้งว่าหลุดการเชื่อมต่อ
                                sendChatMessageToRoom(io, roomId, 'System', `${player.playerName} หลุดการเชื่อมต่อ`, '#95a5a6');
                                
                                const removeDelayMs = roomManager.getDisconnectRemoveMs(currentRoom);
                                const removeTimeout = setTimeout(() => {
                                    const roomCheck = roomManager.getRoom(roomId);
                                    if (roomCheck) {
                                        const stillDisconnected = roomCheck.players.find(p => p.playerId === playerId && !p.socketId);
                                        if (stillDisconnected) {
                                            const disconnectSnapshot = snapshotRoomForLog(roomId);
                                            const updatedRoom = roomManager.leaveRoom(roomId, playerId);
                                            logPlayerRemoval(disconnectSnapshot, updatedRoom, playerId, 'disconnect');
                                            if (updatedRoom) {
                                                handleMidGamePlayerRemoval(updatedRoom, playerId);
                                                sendChatMessageToRoom(io, roomId, 'System', `${player.playerName} ออกจากห้อง (Timeout)`, '#e74c3c');
                                                io.to(roomId).emit('roomUpdate', buildRoomUpdatePayload(updatedRoom));
                                                // อัปเดต state เกมให้ client ไม่ค้างผู้เล่นที่ออกไปแล้วกลางเกม
                                                broadcastGameStateForRoom(updatedRoom);
                                                broadcastRoomList();
                                            } else {
                                                broadcastRoomList();
                                            }
                                            console.log(`[Timeout] Removed player ${player.playerName} from room ${roomId}`);
                                        }
                                    }
                                }, removeDelayMs);
                            }
                        }
                        disconnectTimeouts.delete(playerId);
                    }, 10000); // รอ 10 วินาที (เพิ่มจาก 3s เพื่อรองรับ mobile reconnect)
                    
                    disconnectTimeouts.set(playerId, timeout);
                }
            }

            broadcastRoomList();
        }

        socketRoomMap.delete(socket.id);
        console.log('Socket disconnected:', socket.id);
    });
});

// ==================== 404 ERROR HANDLER ====================
// ต้องอยู่หลัง routes ทั้งหมด
app.use(async function(req, res) {
    const playerId = req.playerId || req.query.playerId;
    res.status(404).render('error.ejs', { 
        playerId: playerId,
        broken: false,
        redirectUrl: playerId ? '/?playerId=' + playerId : '/'
    });
});

// ทำไม่สำเร็จกลางทาง: ตอบเสมอ (หน้าเว็บมีปุ่มลองใหม่ ปุ่มในหน้าได้เหตุผล) และขึ้นบันทึกหลังบ้าน
app.use(function(error, req, res, next) {
    if (error?.status < 500) return next(error); // คำขอที่ผิดเอง ให้ express ตอบตามปกติ
    console.error(`[page] ${req.method} ${req.path}:`, error);
    addServerLog(io, 'error', null, `เปิดหน้า ${req.path} ไม่ได้: ${error?.message || error}`, 'error', { meta: { event: 'page_error' } });
    if (res.headersSent) return res.writableEnded ? undefined : next(error); // ตอบไปแล้ว หรือส่งไปได้ครึ่งเดียว
    res.status(500).set('Cache-Control', 'no-store');
    if (!String(req.headers.accept || '').includes('text/html')) return res.json({ success: false, error: 'ระบบขัดข้องชั่วคราว ลองใหม่อีกครั้ง' });
    res.render('error.ejs', { playerId: req.playerId, broken: true, canRetry: req.method === 'GET' }, (renderError, html) => (renderError ? next(error) : res.send(html)));
});

// ==================== SERVER START ====================

const PORT = process.env.PORT || 8080;

// Initialize database and start server
function onServerListening() {
    console.log(`Server started on port ${PORT}`);
    console.log('Multi-Room Insider Game is ready!');

    addServerLog(io, 'system', null, '🚀 Server เริ่มทำงานแล้ว', 'success', {
        meta: { event: 'server_start', logStore: serverLogStore.isUsingDatabase() ? 'mongo' : 'file' }
    });

    voidCashPokerHandsOnBoot();
    recoverGamePhaseTimers();
    backupManager.start();
    healthWatch.start();
    activityTrim.start();
    playerErasure.resume().catch(error => console.error('[erase] resume failed:', error.message));
}

const STOP_SAVE_MS = 6500; // docker ให้เวลา 10 วินาทีก่อนตัดไฟ เหลือไว้ให้ส่งต่อหน้าที่

/** เซฟทุกอย่างจนไม่มีอะไรค้าง (เกมยังเดินระหว่างเซฟ จึงวนจนนิ่ง) · true = ลงครบ และยังไม่มีอะไรเปลี่ยนหลังจากนั้น */
async function saveEverything(ms) {
    const endsAt = performance.now() + ms;
    const left = () => Math.max(0, endsAt - performance.now());
    // ไม่ครบก็ไม่กระทบผู้เล่น: ลองครั้งเดียว ไม่รอนาน
    const extras = Promise.allSettled([contentMemory.persistNow(), mysteryCaseManager.persistNow(), worldChatStore.persistNow(), serverLogStore.flush(), activityArchive.flush()]);
    for (let force = true; ; force = false) { // รอบแรกเขียนทุกห้อง (เวลาที่หลุดของทุกคน = ตอนนี้)
        await Promise.all([playerManager.persistNow(left()), deletedPlayers.persistNow(left()), statsManager.saveStats(left()), seasonManager.persistNow(left()), adminMessageManager.persistNow(left()), walletManager.persistNow(left()), setthiGold.persistNow(left()), roomManager.flushPersistRooms({ force, ms: left() }), within(soloStats.persistNow({ final: true }), left())]);
        await within(extras, Math.min(2000, left()));
        roomManager.noteRoomChanges();
        if (!unsavedRows() && !soloStats.unsaved()) return true;
        if (!left()) return false;
        await new Promise(resolve => setTimeout(resolve, 100));
    }
}

// ระบบ deploy ส่ง SIGTERM ก่อนปิดเครื่อง: หยุดรับงานใหม่ → เซฟให้ครบ → ส่งต่อหน้าที่ให้ตัวใหม่ → ปิด
let shuttingDown = false;
async function flushAndExit(signal) {
    if (shuttingDown) return;
    shuttingDown = true;
    const wasActive = startup.isActive();
    const started = performance.now();
    startup.setPhase('stopping');
    if (!wasActive) {
        // ยังไม่เคยเปิดให้เล่น = ไม่มีอะไรใหม่ ห้ามเขียนอะไรทั้งนั้น
        console.log(`[insider] ${signal} received before the site was open here — nothing to save`);
        await serverLease.release();
        process.exit(0);
    }
    console.log(`[insider] ${signal} received — saving everything`);
    let saved = false;
    try {
        io.engine.close(); // หน้าเว็บต่อใหม่เอง (io.close/disconnect จะทำให้ไม่ต่อ)
        await startup.requestsDone(1000);
        saved = await saveEverything(STOP_SAVE_MS - (performance.now() - started));
    } catch (error) {
        console.error('[insider] flush on shutdown failed:', error.message);
    }
    if (saved) {
        console.log(`[insider] everything saved in ${Math.round(performance.now() - started)} ms`);
        await serverLease.release();
    } else {
        // ไม่ส่งต่อ: คำสั่งที่ค้างอยู่อาจยังลงได้ ตัวใหม่รออีกครู่แล้วค่อยรับช่วงเอง
        console.error(`[insider] เซฟไม่ครบก่อนปิด (ค้าง ${unsavedRows() + soloStats.unsaved()} แถว)`);
    }
    process.exit(0);
}
process.on('SIGTERM', () => flushAndExit('SIGTERM'));
// ตายแบบไม่มี SIGTERM (เช่น process.exit จากที่อื่น) — log ที่ค้างคิวเขียนลงไฟล์แบบ sync
process.on('exit', () => {
    serverLogStore.flushSyncOnExit();
    activityArchive.flushSyncOnExit();
    worldChatStore.flushSyncOnExit();
});
process.on('SIGINT', () => flushAndExit('SIGINT'));

// ปริศนาฆาตกรรม: คลังคดี (seed + คดี AI) · เติมคดีด้วย Groq เฉพาะเมื่อเปิด MYSTERY_AI_REFILL=1 และมีคีย์
let mysteryRefill = null;
async function initMysteryCases() {
    try {
        await mysteryCaseManager.init();
    } catch (error) {
        console.error('[mystery] case pool init failed:', error.message);
        throw error;
    }
    // อ่านคลังจากฐานข้อมูลไม่ขึ้น: เล่นคดีตั้งต้นไปก่อน แล้วค่อยลองอ่านใหม่
    if (!mysteryCaseManager.isLoaded()) throw new Error('อ่านคลังคดีไม่สำเร็จ');
    if (mysteryRefill || !process.env.GROQ_API_KEY || process.env.MYSTERY_AI_REFILL !== '1') return;
    try {
        const { createGroqClient, startRefill } = require('./games/mystery/generator');
        mysteryRefill = startRefill({ client: createGroqClient(process.env.GROQ_API_KEY), pool: mysteryCaseManager });
        console.log('[mystery] AI case refill started');
    } catch (error) {
        console.error('[mystery] AI case refill failed to start:', error.message);
    }
}

async function initializeActivityArchive() {
    try {
        console.log('[activity archive] initializing independent history');
        await activityArchive.init();
        console.log('[activity archive] importing retained logs');
        const imported = await activityArchive.importLogs(serverLogStore);
        console.log(`[activity archive] ready (${imported} retained records imported)`);
    } catch(error) {
        console.error('[activity archive] initialization unavailable:',error.message);
        const retry=setTimeout(initializeActivityArchive,30000);retry.unref?.();
    }
}

// ตั้ง MONGO_URL ไว้ = ข้อมูลอยู่ในฐานข้อมูลเท่านั้น ห้ามเปิดเว็บด้วยไฟล์หรือหน่วยความจำว่าง
const USE_DATABASE = Boolean(process.env.MONGO_URL);

/**
 * อ่านทุกรายการพร้อมกัน (เร็วกว่าต่อคิว) จบเมื่อครบ
 * rehearsal = เซิร์ฟเวอร์เดิมยังทำงานอยู่ อ่านให้รู้ว่าเวอร์ชันนี้อ่านข้อมูลได้ครบ ไม่เขียนและไม่เริ่มงานอะไร
 */
async function loadData({ rehearsal = false } = {}) {
    const fromFile = (name, read) => read().catch(error => console.error(`[startup] ${name}:`, error.message));
    // ต้องครบก่อนเปิดเว็บ
    const required = USE_DATABASE ? startup.untilDone : fromFile;
    // ไม่มีก็เปิดเว็บได้: ลองไม่กี่ครั้ง แล้วเปิดก่อน ค่อยกลับมาอ่านใหม่เอง
    const extra = USE_DATABASE ? startup.fewTries : fromFile;
    // ต้องรู้ก่อนอ่านอย่างอื่นว่าบัญชีไหนถูกลบไปแล้ว
    await required('deleted accounts', () => deletedPlayers.init());
    await Promise.all([
        required('players', () => playerManager.initPlayerManager())
            // ห้องใช้รูปของผู้เล่น → ต้องหลัง players
            .then(() => required('rooms', () => roomManager.initRoomManager())),
        required('stats', () => statsManager.initStatsManager()),
        required('season', () => seasonManager.initSeasonManager()),
        required('wallets', () => walletManager.initWalletManager()),
        required('solo', () => soloStats.initSoloStatsManager()),
        required('gold', () => setthiGold.initSetthiGoldManager()),
        ...(rehearsal ? [] : [
            extra('support inbox', () => adminMessageManager.initAdminMessageManager()),
            extra('server logs', () => serverLogStore.init()),
            extra('world chat', () => worldChatStore.init()),
            extra('content memory', () => contentMemory.init()), // แค่กันโจทย์ซ้ำ
            extra('mystery cases', initMysteryCases)
        ])
    ]);
    if (!rehearsal) seasonManager.resumeSeasonReset();
}

/** มีเซิร์ฟเวอร์เดิมทำงานอยู่ (ช่วง deploy): ซ้อมอ่านข้อมูล บอกระบบ deploy ว่าพร้อม แล้วรอจนตัวเดิมเซฟครบและส่งต่อ */
async function waitAsStandby() {
    console.log(`[insider] another server is in charge: ${await serverLease.holder()} — rehearsing the load`);
    setRehearsing(true);
    await loadData({ rehearsal: true });
    startup.setPhase('standby');
    console.log('[insider] standby: ready to take over');
    const tooLong = setTimeout(async () => {
        console.error(`[insider] รอมานานแล้ว ตัวที่ยังถือหน้าที่อยู่คือ ${await serverLease.holder()} — ปิดตัวนั้น หรือปิดตัวนี้ถ้าไม่ได้ใช้`);
    }, startup.STANDBY_PING_MS);
    await serverLease.waitForTurn();
    clearTimeout(tooLong);
    setRehearsing(false);
    startup.setPhase('takeover');
    // ไฟล์ที่ใช้ร่วมกัน แอดมินอาจเพิ่งแก้บนตัวเดิม
    gameSettingsManager.loadSettings();
    gameSettingsManager.reloadInsiderWords();
}

async function startServer() {
    const devFast = process.env.INSIDER_DEV_FAST === '1';
    console.log(`[insider] initializing (port ${PORT}${devFast ? ', fast dev' : ''})...`);

    // มีฐานข้อมูล: เปิดพอร์ตก่อนให้ /ping ตอบ 503 ระหว่างโหลด (ระบบ deploy รอ ตัวเก่ายังทำงานต่อ)
    if (devFast) startup.holdUntilLoaded();
    if (devFast || USE_DATABASE) {
        const cannotListen = error => {
            console.error(`[insider] เปิดพอร์ต ${PORT} ไม่ได้:`, error.message);
            process.exit(1);
        };
        server.once('error', cannotListen);
        server.listen(PORT, () => {
            server.off('error', cannotListen);
            console.log(`[insider] HTTP ready on port ${PORT} — loading players/stats in background...`);
        });
    }

    if (USE_DATABASE) {
        serverLease.begin({ build: BUILD_ID, whenLost: () => process.exit(1) });
        await startup.untilDone('database', async () => {
            if (!(await connectDB())) throw new Error('ยังต่อฐานข้อมูลไม่ได้');
        });
        if (!(await startup.untilDone('lease', () => serverLease.take()))) await waitAsStandby();
    }
    await loadData();

    if (!devFast) {
        const repairedStatsNames = await statsManager.repairStatsPlayerNames(playerManager.getAllPlayers());
        if (repairedStatsNames.repairedCount > 0) {
            console.log(`✅ Repaired ${repairedStatsNames.repairedCount} stats player names`);
        }
    }

    startup.setPhase('active');
    setInterval(runRoomCleanupSweep, ROOM_SWEEP_INTERVAL_MS);
    // Backfill must not delay HTTP/WebSocket readiness or deployment healthchecks.
    // Insights stay unavailable until the archive finishes importing.
    void initializeActivityArchive();

    if (devFast || USE_DATABASE) {
        console.log('[insider] background init done');
        onServerListening();
    } else {
        server.listen(PORT, onServerListening);
    }
}

startServer();


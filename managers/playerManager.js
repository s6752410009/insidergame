/**
 * PlayerManager - จัดการข้อมูลผู้เล่นและ identity
 * รองรับทั้ง MongoDB และ JSON fallback
 */

const crypto = require('crypto');
const uuidv4 = crypto.randomUUID;
const fs = require('fs');
const path = require('path');

// Try to load MongoDB models
let Player, BannedPlayer, useDatabase = false;
try {
    const models = require('./models');
    Player = models.Player;
    BannedPlayer = models.BannedPlayer;
} catch (e) {
    console.log('Models not loaded, will use JSON fallback');
}

const { PLAYERS_FILE, BANNED_FILE } = require('./dataPaths');
const { normalizeAvatarImageUrl } = require('../public/js/playerAvatar');
const { cleanName, isReservedName } = require('./displayText');
const deletedPlayers = require('./deletedPlayers');

// Memory cache
const players = new Map();
const bannedPlayers = new Map();
// playerId -> รหัสกู้บัญชี (ห้ามใส่ใน object ผู้เล่น เพราะ object นั้นถูกส่งให้ client)
const recoveryCodes = new Map();
// playerId -> รุ่นของการล็อกอิน (มีเฉพาะคนที่เคยกดออกจากระบบทุกเครื่อง) คุกกี้ต้องตรงรุ่นถึงจะใช้ได้
const loginVersions = new Map();
// playerId -> { sub, email, picture } บัญชี Google ที่ผูกไว้ (เก็บแยกด้วยเหตุผลเดียวกัน)
// picture อยู่ตรงนี้ ไม่อยู่ใน object ผู้เล่น — จะโผล่ไปหน้าเว็บคนอื่นเป็น player.avatarImage
// ก็ต่อเมื่อเจ้าของเปิด useGooglePhoto เท่านั้น (ดู refreshAvatarImage)
const googleLinks = new Map();

function isBotPlayerId(playerId) {
    return String(playerId || '').startsWith('bot_');
}

// สีที่ใช้ได้
const AVAILABLE_COLORS = [
    '#3498db', '#2ecc71', '#e74c3c', '#f39c12', '#9b59b6', '#1abc9c',
    '#e67e22', '#e91e63', '#ffeb3b', '#00bcd4', '#ff5722', '#8e44ad'
];

const PLAYER_ID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

// รูปและกรอบที่เลือกได้ — แหล่งเดียวกับตัววาดฝั่งเบราว์เซอร์
const { AVATAR_GROUPS, FRAMES: AVAILABLE_FRAMES } = require('../public/js/playerAvatar');
const AVAILABLE_AVATARS = AVATAR_GROUPS.flatMap(group => group.items.map(item => item.emoji));

// Create data directory
const dataDir = path.dirname(PLAYERS_FILE);
if (!fs.existsSync(dataDir)) {
    fs.mkdirSync(dataDir, { recursive: true });
}

// ============ Initialize ============
async function initPlayerManager() {
    // Check if MongoDB is available
    if (process.env.MONGO_URL && Player) {
        try {
            const { connectDB, isDBConnected } = require('./database');
            await connectDB();
            if (isDBConnected()) {
                useDatabase = true;
                console.log('✅ PlayerManager using MongoDB');
                await loadPlayersFromDB();
                await loadBannedFromDB();
                return;
            }
        } catch (e) {
            console.log('MongoDB not available:', e.message);
        }
    }
    
    // Fallback to JSON
    useDatabase = false;
    console.log('📁 PlayerManager using JSON files');
    loadPlayersFromFile();
    loadBannedFromFile();
}

// ============ Load Functions ============
async function loadPlayersFromDB() {
    try {
        const dbPlayers = await Player.find({});
        players.clear();
        recoveryCodes.clear();
        loginVersions.clear();
        googleLinks.clear();
        dbPlayers.forEach(p => {
            if (isBotPlayerId(p.playerId)) return;
            if (p.recoveryCode) recoveryCodes.set(p.playerId, p.recoveryCode);
            if (p.loginVersion) loginVersions.set(p.playerId, p.loginVersion);
            if (p.googleSub) {
                googleLinks.set(p.playerId, {
                    sub: p.googleSub,
                    email: p.googleEmail || null,
                    picture: normalizeAvatarImageUrl(p.googlePicture)
                });
            }
            players.set(p.playerId, {
                playerId: p.playerId,
                playerName: cleanName(p.playerName) || generateGuestNameFromPlayerId(p.playerId),
                color: p.color || '#3498db',
                avatar: p.avatar || '👤',
                avatarFrame: p.avatarFrame || 'none',
                useGooglePhoto: Boolean(p.useGooglePhoto),
                isSiteAdmin: Boolean(p.isSiteAdmin),
                approved: p.approved !== false,
                createdAt: p.createdAt,
                lastSeen: p.lastSeen
            });
            refreshAvatarImage(p.playerId);
        });
        console.log(`Loaded ${players.size} players from MongoDB`);
    } catch (e) {
        console.error('Error loading from MongoDB:', e.message);
    }
}

async function loadBannedFromDB() {
    try {
        const dbBanned = await BannedPlayer.find({});
        bannedPlayers.clear();
        dbBanned.forEach(b => {
            bannedPlayers.set(b.playerId, {
                playerId: b.playerId,
                playerName: b.playerName,
                reason: b.reason,
                bannedAt: b.bannedAt,
                bannedBy: b.bannedBy,
                expiresAt: b.expiresAt,
                isPermanent: b.isPermanent,
                durationHours: b.durationHours
            });
        });
        console.log(`Loaded ${bannedPlayers.size} banned players from MongoDB`);
    } catch (e) {
        console.error('Error loading banned from MongoDB:', e.message);
    }
}

function loadPlayersFromFile() {
    if (fs.existsSync(PLAYERS_FILE)) {
        try {
            const data = fs.readFileSync(PLAYERS_FILE, 'utf8');
            const playersData = JSON.parse(data);
            let droppedBots = 0;
            for (const [playerId, player] of Object.entries(playersData)) {
                if (isBotPlayerId(playerId)) {
                    droppedBots += 1;
                    continue;
                }
                // รหัสกู้บัญชีเก็บแยกจาก object ผู้เล่น — object นี้ถูกส่งออกไปหน้าเว็บหลายที่
                // avatarImage คำนวณใหม่ทุกครั้ง ไม่เชื่อค่าที่ค้างในไฟล์
                const { recoveryCode, loginVersion, googleSub, googleEmail, googlePicture, avatarImage, ...publicFields } = player || {};
                if (recoveryCode) recoveryCodes.set(playerId, recoveryCode);
                if (loginVersion) loginVersions.set(playerId, loginVersion);
                if (googleSub) {
                    googleLinks.set(playerId, {
                        sub: googleSub,
                        email: googleEmail || null,
                        picture: normalizeAvatarImageUrl(googlePicture)
                    });
                }
                publicFields.playerName = cleanName(publicFields.playerName) || generateGuestNameFromPlayerId(playerId);
                publicFields.useGooglePhoto = Boolean(publicFields.useGooglePhoto);
                players.set(playerId, publicFields);
                refreshAvatarImage(playerId);
            }
            console.log(`Loaded ${players.size} players from file`);
            if (droppedBots > 0) {
                console.log(`Dropped ${droppedBots} bot accounts from player list`);
                savePlayers();
            }
        } catch (error) {
            console.error('Error loading players:', error);
        }
    }
}

function loadBannedFromFile() {
    if (fs.existsSync(BANNED_FILE)) {
        try {
            const data = fs.readFileSync(BANNED_FILE, 'utf8');
            const bannedData = JSON.parse(data);
            for (const [playerId, banInfo] of Object.entries(bannedData)) {
                bannedPlayers.set(playerId, banInfo);
            }
            console.log(`Loaded ${bannedPlayers.size} banned players`);
        } catch (error) {
            console.error('Error loading banned players:', error);
        }
    }
}

// ============ Save Functions ============
async function savePlayers() {
    if (useDatabase && Player) {
        return;
    }
    try {
        const playersData = {};
        for (const [playerId, player] of players.entries()) {
            if (isBotPlayerId(playerId)) continue;
            const recoveryCode = recoveryCodes.get(playerId);
            const loginVersion = loginVersions.get(playerId);
            const google = googleLinks.get(playerId);
            const { avatarImage, ...storedFields } = player; // ค่าที่คำนวณได้ ไม่ต้องเก็บ
            playersData[playerId] = {
                ...storedFields,
                ...(recoveryCode ? { recoveryCode } : {}),
                ...(loginVersion ? { loginVersion } : {}),
                ...(google ? {
                    googleSub: google.sub,
                    googleEmail: google.email,
                    ...(google.picture ? { googlePicture: google.picture } : {})
                } : {})
            };
        }
        fs.writeFileSync(PLAYERS_FILE, JSON.stringify(playersData, null, 2), 'utf8');
    } catch (error) {
        console.error('Error saving players:', error);
    }
}

async function saveBannedPlayers() {
    if (useDatabase && BannedPlayer) {
        return;
    }
    try {
        const bannedData = {};
        for (const [playerId, banInfo] of bannedPlayers.entries()) {
            bannedData[playerId] = banInfo;
        }
        fs.writeFileSync(BANNED_FILE, JSON.stringify(bannedData, null, 2), 'utf8');
    } catch (error) {
        console.error('Error saving banned players:', error);
    }
}

// ============ Helper Functions ============
function generateRandomName() {
    const randomNum = Math.floor(Math.random() * 1000000);
    return `guest${randomNum}`;
}

function getRandomColor() {
    return AVAILABLE_COLORS[Math.floor(Math.random() * AVAILABLE_COLORS.length)];
}

// บัญชีที่ลบไปแล้วใช้ไม่ได้อีก: คุกกี้ ลิงก์ และแท็บเก่าทุกทางถามที่นี่
function isValidPlayerId(playerId) {
    if (typeof playerId !== 'string' || deletedPlayers.isDeleted(playerId)) return false;
    const cleanId = playerId.trim();
    if (cleanId.startsWith('bot_')) {
        return PLAYER_ID_REGEX.test(cleanId.substring(4));
    }
    return PLAYER_ID_REGEX.test(cleanId);
}

function hashPlayerId(playerId) {
    const normalizedId = String(playerId || '').replace(/-/g, '').toLowerCase();
    let hash = 0;
    for (let i = 0; i < normalizedId.length; i++) {
        hash = (hash * 31 + normalizedId.charCodeAt(i)) % 1000000;
    }
    return hash;
}

function generateGuestNameFromPlayerId(playerId, excludePlayerId = null) {
    let seed = hashPlayerId(playerId);

    for (let attempt = 0; attempt < 1000; attempt++) {
        const name = `guest${String(seed).padStart(6, '0')}`;
        if (!isNameTaken(name, excludePlayerId)) {
            return name;
        }
        seed = (seed + 7919) % 1000000;
    }

    return generateRandomName();
}

function getColorForPlayerId(playerId) {
    const colorIndex = hashPlayerId(playerId) % AVAILABLE_COLORS.length;
    return AVAILABLE_COLORS[colorIndex];
}

function buildTransientPlayer(playerId) {
    if (!isValidPlayerId(playerId)) return null;

    const existingPlayer = players.get(playerId);
    if (existingPlayer) {
        return existingPlayer;
    }

    return {
        playerId,
        playerName: generateGuestNameFromPlayerId(playerId, playerId),
        color: getColorForPlayerId(playerId),
        avatar: '👤',
        avatarFrame: 'none',
        isSiteAdmin: false,
        createdAt: null,
        lastSeen: null,
        isTransient: true
    };
}

// ============ Recovery Code ============
// ตัดตัวที่อ่านสับสนออก (0/O, 1/I/L) — ผู้เล่นต้องพิมพ์เองจากมือถืออีกเครื่อง
const RECOVERY_ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';

function generateRecoveryCode() {
    const bytes = crypto.randomBytes(12);
    let raw = '';
    for (let i = 0; i < 12; i++) raw += RECOVERY_ALPHABET[bytes[i] % RECOVERY_ALPHABET.length];
    return `${raw.slice(0, 4)}-${raw.slice(4, 8)}-${raw.slice(8, 12)}`;
}

function normalizeRecoveryCode(code) {
    const raw = String(code || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
    if (raw.length !== 12) return null;
    return `${raw.slice(0, 4)}-${raw.slice(4, 8)}-${raw.slice(8, 12)}`;
}

function generateUniqueRecoveryCode() {
    for (;;) {
        const code = generateRecoveryCode();
        if (!findPlayerByRecoveryCode(code)) return code;
    }
}

function findPlayerByRecoveryCode(code) {
    const normalized = normalizeRecoveryCode(code);
    if (!normalized) return null;
    for (const [playerId, stored] of recoveryCodes.entries()) {
        if (stored === normalized) return players.get(playerId) || null;
    }
    return null;
}

function getRecoveryCode(playerId) {
    return recoveryCodes.get(playerId) || null;
}

// บัญชีที่ยังไม่มีรหัส = บัญชีเก่าก่อนมีระบบนี้ ยังไม่เคยถูก "จอง" เข้ากับเครื่องไหน
function hasRecoveryCode(playerId) {
    return recoveryCodes.has(playerId);
}

async function ensureRecoveryCode(playerId) {
    const player = players.get(playerId);
    if (!player || isBotPlayerId(playerId)) return null;
    if (recoveryCodes.has(playerId)) return recoveryCodes.get(playerId);
    const code = generateUniqueRecoveryCode();
    recoveryCodes.set(playerId, code);
    if (useDatabase && Player) {
        await Player.updateOne({ playerId }, { recoveryCode: code });
    } else {
        savePlayers();
    }
    return code;
}

function getLoginVersion(playerId) {
    return loginVersions.get(playerId) || 0;
}

/** ออกรหัสกู้บัญชีใหม่ และทำให้ทุกเครื่องที่ล็อกอินไว้ใช้ต่อไม่ได้ — คืนรหัสใหม่หลังบันทึกแล้วเท่านั้น */
async function renewLogin(playerId) {
    if (!players.has(playerId) || isBotPlayerId(playerId)) throw new Error('Player not found');
    const recoveryCode = generateUniqueRecoveryCode();
    const loginVersion = getLoginVersion(playerId) + 1;
    if (useDatabase && Player) await Player.updateOne({ playerId }, { recoveryCode, loginVersion });
    recoveryCodes.set(playerId, recoveryCode);
    loginVersions.set(playerId, loginVersion);
    if (!useDatabase) savePlayers();
    return recoveryCode;
}

// ============ Google Link ============
function findPlayerByGoogleSub(sub) {
    if (!sub) return null;
    for (const [playerId, link] of googleLinks.entries()) {
        if (link.sub === sub) return players.get(playerId) || null;
    }
    return null;
}

function getGoogleLink(playerId) {
    return googleLinks.get(playerId) || null;
}

function getGooglePicture(playerId) {
    return googleLinks.get(playerId)?.picture || null;
}

/**
 * player.avatarImage = รูป Google ที่โชว์ให้คนอื่นเห็นได้
 * มีค่าเฉพาะตอนผูก Google + มีรูป + เจ้าของเปิด useGooglePhoto และไม่ใช่บอท
 * (ไม่เก็บลงไฟล์/DB — คำนวณจาก googleLinks ทุกครั้ง)
 */
function refreshAvatarImage(playerId) {
    const player = players.get(playerId);
    if (!player) return null;
    const picture = isBotPlayerId(playerId) ? null : getGooglePicture(playerId);
    if (player.useGooglePhoto && picture) {
        player.avatarImage = picture;
    } else {
        delete player.avatarImage;
    }
    return player.avatarImage || null;
}

async function persistGoogleLink(playerId) {
    const link = googleLinks.get(playerId);
    if (useDatabase && Player) {
        if (link) {
            await Player.updateOne({ playerId }, {
                googleSub: link.sub,
                googleEmail: link.email || null,
                ...(link.picture ? { googlePicture: link.picture } : { $unset: { googlePicture: 1 } })
            });
        } else {
            await Player.updateOne({ playerId }, { $unset: { googleSub: 1, googleEmail: 1, googlePicture: 1 }, useGooglePhoto: false });
        }
    } else {
        savePlayers();
    }
}

async function linkGoogleAccount(playerId, sub, email, picture = null) {
    if (!players.has(playerId) || isBotPlayerId(playerId)) throw new Error('Player not found');
    const owner = findPlayerByGoogleSub(sub);
    if (owner && owner.playerId !== playerId) throw new Error('บัญชี Google นี้ผูกกับผู้เล่นอื่นอยู่แล้ว');
    googleLinks.set(playerId, { sub, email: email || null, picture: normalizeAvatarImageUrl(picture) });
    refreshAvatarImage(playerId);
    await persistGoogleLink(playerId);
}

/**
 * ล็อกอิน Google ซ้ำ → อัปเดตอีเมล/รูปล่าสุด (คนเปลี่ยนรูปใน Google จะเห็นรูปใหม่)
 * คืน true ถ้า avatarImage ที่คนอื่นเห็นเปลี่ยน
 */
async function refreshGoogleProfile(playerId, { email, picture } = {}) {
    const link = googleLinks.get(playerId);
    if (!link) return false;
    const before = players.get(playerId)?.avatarImage || null;
    link.picture = normalizeAvatarImageUrl(picture);
    if (email) link.email = String(email);
    const after = refreshAvatarImage(playerId);
    await persistGoogleLink(playerId);
    return before !== after;
}

async function unlinkGoogleAccount(playerId) {
    if (!googleLinks.has(playerId)) return;
    googleLinks.delete(playerId);
    const player = players.get(playerId);
    if (player) player.useGooglePhoto = false;
    refreshAvatarImage(playerId);
    await persistGoogleLink(playerId);
}

/**
 * เปิด/ปิดใช้รูป Google เป็นรูปโปรไฟล์ — เปิดได้เฉพาะตอนผูก Google และมีรูปแล้ว
 */
async function setUseGooglePhoto(playerId, enabled) {
    if (isBotPlayerId(playerId)) throw new Error('Player not found');
    const next = Boolean(enabled);
    if (next) {
        if (!googleLinks.has(playerId)) throw new Error('ต้องผูกบัญชี Google ก่อน');
        if (!getGooglePicture(playerId)) throw new Error('ยังไม่มีรูปจาก Google — เข้าด้วย Google อีกครั้งเพื่อดึงรูป');
    }
    const player = players.get(playerId);
    if (!player) throw new Error('Player not found');
    player.useGooglePhoto = next;
    refreshAvatarImage(playerId);
    if (useDatabase && Player) {
        await Player.updateOne({ playerId }, { useGooglePhoto: next });
    } else {
        savePlayers();
    }
    return player;
}

// ============ Player Functions ============
async function createOrGetPlayer(playerId = null, options = {}) {
    if (playerId && !isValidPlayerId(playerId)) {
        throw new Error('Invalid player ID');
    }

    if (playerId && players.has(playerId)) {
        const player = players.get(playerId);
        player.lastSeen = new Date().toISOString();
        if (isBotPlayerId(playerId)) {
            return player;
        }
        
        if (useDatabase && Player) {
            await Player.updateOne({ playerId }, { lastSeen: new Date() });
        } else {
            savePlayers();
        }
        return player;
    }

    const newPlayerId = playerId || uuidv4();
    const newPlayer = {
        playerId: newPlayerId,
        playerName: generateGuestNameFromPlayerId(newPlayerId, newPlayerId),
        color: getColorForPlayerId(newPlayerId),
        avatar: '👤',
        avatarFrame: 'none',
        useGooglePhoto: false,
        isSiteAdmin: false,
        approved: options.approved !== false,
        isBot: isBotPlayerId(newPlayerId),
        createdAt: new Date().toISOString(),
        lastSeen: new Date().toISOString()
    };

    players.set(newPlayerId, newPlayer);
    if (isBotPlayerId(newPlayerId)) {
        return newPlayer;
    }
    recoveryCodes.set(newPlayerId, generateUniqueRecoveryCode());

    if (useDatabase && Player) {
        try {
            await Player.create({ ...newPlayer, recoveryCode: recoveryCodes.get(newPlayerId) });
        } catch (e) {
            if (e.code !== 11000) console.error('Error creating player in DB:', e.message);
        }
    } else {
        savePlayers();
    }
    
    return newPlayer;
}

function isNameTaken(name, excludePlayerId = null) {
    const normalizedName = name.trim().toLowerCase();
    for (const player of players.values()) {
        if (excludePlayerId && player.playerId === excludePlayerId) continue;
        if (player.playerName.toLowerCase() === normalizedName) return true;
    }
    return false;
}

/** ทุกทางที่ตั้งชื่อคนได้ผ่านตรงนี้ — คืนชื่อที่พร้อมใช้ หรือ throw เหตุผลที่คนอ่านเข้าใจ */
function checkPlayerName(value, { playerId = null, isSiteAdmin = false } = {}) {
    const name = cleanName(value);
    const length = Array.from(name).length;
    if (length < 2) throw new Error('ชื่อต้องมีอย่างน้อย 2 ตัวอักษร');
    if (length > 20) throw new Error('ชื่อต้องไม่เกิน 20 ตัวอักษร');
    if (!isSiteAdmin && isReservedName(name)) throw new Error('ชื่อนี้สงวนไว้ให้ระบบและทีมงาน กรุณาเลือกชื่ออื่น');
    if (isNameTaken(name, playerId)) throw new Error('ชื่อนี้ถูกใช้แล้ว กรุณาเลือกชื่ออื่น');
    return name;
}

async function updatePlayerName(playerId, newName) {
    if (!players.has(playerId)) throw new Error('Player not found');
    
    const player = players.get(playerId);
    const playerName = checkPlayerName(newName, player);
    player.playerName = playerName;
    player.lastSeen = new Date().toISOString();
    if (isBotPlayerId(playerId)) return player;
    
    if (useDatabase && Player) {
        await Player.updateOne({ playerId }, { playerName, lastSeen: new Date() });
    } else {
        savePlayers();
    }
    
    return player;
}

async function updatePlayerColor(playerId, color) {
    if (!players.has(playerId)) throw new Error('Player not found');
    if (!AVAILABLE_COLORS.includes(color)) throw new Error('Invalid color');

    const player = players.get(playerId);
    player.color = color;
    player.lastSeen = new Date().toISOString();
    if (isBotPlayerId(playerId)) return player;
    
    if (useDatabase && Player) {
        await Player.updateOne({ playerId }, { color, lastSeen: new Date() });
    } else {
        savePlayers();
    }
    
    return player;
}

async function updatePlayerAvatar(playerId, avatar) {
    if (!players.has(playerId)) throw new Error('Player not found');
    if (!AVAILABLE_AVATARS.includes(avatar)) throw new Error('Invalid avatar');

    const player = players.get(playerId);
    player.avatar = avatar;
    player.lastSeen = new Date().toISOString();
    if (isBotPlayerId(playerId)) return player;
    
    if (useDatabase && Player) {
        await Player.updateOne({ playerId }, { avatar, lastSeen: new Date() });
    } else {
        savePlayers();
    }
    
    return player;
}

async function updatePlayerAvatarFrame(playerId, frameId) {
    if (!players.has(playerId)) throw new Error('Player not found');
    const frame = AVAILABLE_FRAMES.find(f => f.id === frameId);
    if (!frame) throw new Error('Invalid frame');

    const player = players.get(playerId);
    player.avatarFrame = frameId;
    player.lastSeen = new Date().toISOString();
    if (isBotPlayerId(playerId)) return player;
    
    if (useDatabase && Player) {
        await Player.updateOne({ playerId }, { avatarFrame: frameId, lastSeen: new Date() });
    } else {
        savePlayers();
    }
    
    return player;
}

function getPlayer(playerId) {
    return players.get(playerId) || null;
}

function getPlayerByName(playerName) {
    for (const player of players.values()) {
        if (player.playerName === playerName) return player;
    }
    return null;
}

async function updateLastSeen(playerId) {
    if (players.has(playerId)) {
        players.get(playerId).lastSeen = new Date().toISOString();
        if (isBotPlayerId(playerId)) return;
        if (useDatabase && Player) {
            await Player.updateOne({ playerId }, { lastSeen: new Date() });
        } else {
            savePlayers();
        }
    }
}

function getAllPlayers() {
    return Array.from(players.values()).filter(player => !isBotPlayerId(player.playerId));
}

async function deletePlayer(playerId) {
    if (players.has(playerId)) {
        players.delete(playerId);
        recoveryCodes.delete(playerId);
        loginVersions.delete(playerId);
        googleLinks.delete(playerId);
        if (useDatabase && Player) {
            await Player.deleteOne({ playerId });
        } else {
            savePlayers();
        }
        return true;
    }
    return false;
}

function getPlayerCount() {
    return getAllPlayers().length;
}

function isSiteAdmin(playerId) {
    return Boolean(players.get(playerId)?.isSiteAdmin);
}

async function setSiteAdmin(playerId, nextValue) {
    if (!players.has(playerId)) throw new Error('Player not found');

    const player = players.get(playerId);
    player.isSiteAdmin = Boolean(nextValue);
    player.lastSeen = new Date().toISOString();

    if (useDatabase && Player) {
        await Player.updateOne(
            { playerId },
            { isSiteAdmin: player.isSiteAdmin, lastSeen: new Date() }
        );
    } else {
        savePlayers();
    }

    return player;
}

async function createSiteAdmin(playerName) {
    const name = checkPlayerName(playerName, { isSiteAdmin: true });

    const player = await createOrGetPlayer();
    player.playerName = name;
    player.isSiteAdmin = true;
    player.lastSeen = new Date().toISOString();

    if (useDatabase && Player) {
        await Player.updateOne(
            { playerId: player.playerId },
            {
                playerName: player.playerName,
                isSiteAdmin: true,
                lastSeen: new Date()
            }
        );
    } else {
        savePlayers();
    }

    return player;
}

function getAllSiteAdmins() {
    return Array.from(players.values()).filter(player => Boolean(player.isSiteAdmin));
}

function isAutoGeneratedName(playerName) {
    return typeof playerName === 'string' && /^guest\d{5,6}$/i.test(playerName.trim());
}

function isDefaultProfile(player) {
    if (!player) return false;
    return (player.avatar || '👤') === '👤' && (player.avatarFrame || 'none') === 'none';
}

// ============ Ban Functions ============
async function banPlayer(playerId, playerName, reason = 'ไม่ระบุเหตุผล', bannedBy = 'Admin', durationHours = null) {
    const player = players.get(playerId);
    const name = playerName || (player ? player.playerName : 'Unknown');
    
    const bannedAt = new Date();
    let expiresAt = null;
    
    if (durationHours !== null && durationHours > 0) {
        expiresAt = new Date(bannedAt.getTime() + (durationHours * 60 * 60 * 1000));
    }
    
    const banInfo = {
        playerId,
        playerName: name,
        reason,
        bannedAt: bannedAt.toISOString(),
        bannedBy,
        durationHours,
        expiresAt: expiresAt ? expiresAt.toISOString() : null,
        isPermanent: durationHours === null || durationHours === 0
    };
    
    bannedPlayers.set(playerId, banInfo);
    
    if (useDatabase && BannedPlayer) {
        await BannedPlayer.findOneAndUpdate(
            { playerId },
            banInfo,
            { upsert: true, new: true }
        );
    } else {
        saveBannedPlayers();
    }
    
    return banInfo;
}

async function unbanPlayer(playerId) {
    if (bannedPlayers.has(playerId)) {
        bannedPlayers.delete(playerId);
        if (useDatabase && BannedPlayer) {
            await BannedPlayer.deleteOne({ playerId });
        } else {
            saveBannedPlayers();
        }
        return true;
    }
    return false;
}

function isPlayerBanned(playerId) {
    if (!bannedPlayers.has(playerId)) return false;
    
    const banInfo = bannedPlayers.get(playerId);
    if (banInfo.isPermanent || !banInfo.expiresAt) return true;
    
    const now = new Date();
    const expiresAt = new Date(banInfo.expiresAt);
    
    if (now >= expiresAt) {
        bannedPlayers.delete(playerId);
        if (useDatabase && BannedPlayer) {
            BannedPlayer.deleteOne({ playerId }).catch(() => {});
        } else {
            saveBannedPlayers();
        }
        console.log(`Auto-unbanned player ${playerId} (ban expired)`);
        return false;
    }
    
    return true;
}

function getBanInfo(playerId) {
    if (!bannedPlayers.has(playerId)) return null;
    
    const banInfo = bannedPlayers.get(playerId);
    
    if (banInfo.expiresAt && !banInfo.isPermanent) {
        const now = new Date();
        const expiresAt = new Date(banInfo.expiresAt);
        const remainingMs = expiresAt - now;
        
        if (remainingMs <= 0) {
            bannedPlayers.delete(playerId);
            saveBannedPlayers();
            return null;
        }
        
        const remainingHours = Math.floor(remainingMs / (1000 * 60 * 60));
        const remainingMinutes = Math.floor((remainingMs % (1000 * 60 * 60)) / (1000 * 60));
        
        return {
            ...banInfo,
            remainingMs,
            remainingHours,
            remainingMinutes,
            remainingText: remainingHours > 0 
                ? `${remainingHours} ชั่วโมง ${remainingMinutes} นาที`
                : `${remainingMinutes} นาที`
        };
    }
    
    return { ...banInfo, remainingText: 'ถาวร' };
}

function getAllBannedPlayers() {
    return Array.from(bannedPlayers.values());
}

/** บัญชีถูกลบ: แบนยังอยู่ตามรหัส แต่ไม่เก็บชื่อ */
async function forgetBannedNames(playerIds) {
    const found = playerIds.filter(id => bannedPlayers.has(id) && bannedPlayers.get(id).playerName !== deletedPlayers.DELETED_NAME);
    if (!found.length) return 0;
    found.forEach(id => { bannedPlayers.get(id).playerName = deletedPlayers.DELETED_NAME; });
    if (useDatabase && BannedPlayer) await BannedPlayer.updateMany({ playerId: { $in: found } }, { playerName: deletedPlayers.DELETED_NAME });
    else saveBannedPlayers();
    return found.length;
}

async function setPlayerApproved(playerId, approved = true) {
    if (!players.has(playerId)) {
        throw new Error('Player not found');
    }
    const player = players.get(playerId);
    player.approved = !!approved;
    if (useDatabase && Player) {
        await Player.updateOne({ playerId }, { approved: player.approved });
    } else {
        savePlayers();
    }
    return player;
}

async function adminUpdatePlayerName(playerId, newName) {
    if (!players.has(playerId)) throw new Error('Player not found');
    const player = players.get(playerId);
    const oldName = player.playerName;
    player.playerName = checkPlayerName(newName, player);
    
    if (useDatabase && Player) {
        await Player.updateOne({ playerId }, { playerName: player.playerName });
    } else {
        savePlayers();
    }
    
    return { oldName, newName: player.playerName };
}

// Initialize on load (for JSON mode)
loadPlayersFromFile();
loadBannedFromFile();

module.exports = {
    initPlayerManager,
    createOrGetPlayer,
    buildTransientPlayer,
    updatePlayerName,
    updatePlayerColor,
    updatePlayerAvatar,
    updatePlayerAvatarFrame,
    getPlayer,
    getPlayerByName,
    updateLastSeen,
    getAllPlayers,
    deletePlayer,
    getPlayerCount,
    isSiteAdmin,
    setSiteAdmin,
    createSiteAdmin,
    getAllSiteAdmins,
    isNameTaken,
    isValidPlayerId,
    isBotPlayerId,
    isAutoGeneratedName,
    isDefaultProfile,
    AVAILABLE_COLORS,
    AVAILABLE_AVATARS,
    AVAILABLE_FRAMES,
    banPlayer,
    unbanPlayer,
    isPlayerBanned,
    getBanInfo,
    getAllBannedPlayers,
    forgetBannedNames,
    adminUpdatePlayerName,
    setPlayerApproved,
    normalizeRecoveryCode,
    findPlayerByRecoveryCode,
    hasRecoveryCode,
    ensureRecoveryCode,
    getRecoveryCode,
    getLoginVersion,
    renewLogin,
    findPlayerByGoogleSub,
    getGoogleLink,
    getGooglePicture,
    refreshAvatarImage,
    refreshGoogleProfile,
    setUseGooglePhoto,
    linkGoogleAccount,
    unlinkGoogleAccount
};

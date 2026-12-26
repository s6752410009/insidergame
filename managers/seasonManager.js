/**
 * SeasonManager - จัดการ season ของ leaderboard
 * - เก็บ snapshot อันดับของ season ที่ปิดไปแล้วไว้ใน data/seasons.json
 * - อันดับของ season ปัจจุบันยังคำนวณสดจาก statsManager.getLeaderboard() เหมือนเดิม
 * - ไฟล์นี้เก็บเฉพาะ "ประวัติ" ไม่แตะสถิติสด
 */

const fs = require('fs');
const path = require('path');

const { DATA_DIR, SEASONS_FILE, PLAYERS_FILE, BACKUP_DIR } = require('./dataPaths');
const { compareWins, withRanks } = require('./ranking');
const { createSaveQueue, within } = require('./saveQueue');

// { current: { number, name, startedAt }, archived: [ { number, name, ... , entries: [] } ],
//   resetPending: { endedAt } = ปิด season แล้วแต่ยังล้างสถิติลงไม่ครบทุกแถว }
let seasonData = null;

function createDefaultSeasonData() {
    return {
        current: {
            number: 1,
            name: 'Season 1',
            startedAt: null
        },
        archived: []
    };
}

function normalizeSeasonEntry(rawEntry, fallbackRank) {
    if (!rawEntry || typeof rawEntry !== 'object') {
        return null;
    }

    const totalGames = Number(rawEntry.totalGames) || 0;
    const wins = Number(rawEntry.wins) || 0;

    return {
        rank: Number(rawEntry.rank) || fallbackRank,
        playerId: rawEntry.playerId || null,
        playerName: rawEntry.playerName || 'Unknown',
        totalGames,
        wins,
        losses: Number(rawEntry.losses) || 0,
        winRate: Number.isFinite(Number(rawEntry.winRate))
            ? Number(rawEntry.winRate)
            : (totalGames > 0 ? Math.round((wins / totalGames) * 100) : 0)
    };
}

function normalizeArchivedSeason(rawSeason, fallbackNumber) {
    if (!rawSeason || typeof rawSeason !== 'object') {
        return null;
    }

    const number = Number(rawSeason.number) || fallbackNumber;
    const entries = Array.isArray(rawSeason.entries)
        ? rawSeason.entries.map((entry, index) => normalizeSeasonEntry(entry, index + 1)).filter(Boolean)
        : [];

    return {
        number,
        name: rawSeason.name || `Season ${number}`,
        startedAt: rawSeason.startedAt || null,
        endedAt: rawSeason.endedAt || null,
        totalPlayers: Number(rawSeason.totalPlayers) || entries.length,
        totalGames: Number(rawSeason.totalGames) || 0,
        backupFile: rawSeason.backupFile || null,
        entries
    };
}

function loadSeasons() {
    seasonData = createDefaultSeasonData();
    oldPlayers = null;

    if (!fs.existsSync(SEASONS_FILE)) {
        return seasonData;
    }

    try {
        applyLoadedSeasonPayload(JSON.parse(fs.readFileSync(SEASONS_FILE, 'utf8')));
    } catch (error) {
        console.error('Error loading seasons:', error.message);
        seasonData = createDefaultSeasonData();
    }

    return seasonData;
}

function getSeasonData() {
    if (!seasonData) {
        loadSeasons();
    }
    return seasonData;
}

const SEASON_DOC_KEY = 'seasons';
const STORE_WAIT_MS = 8000; // แอดมินรอคำตอบอยู่
let SeasonArchive = null;
let useDatabase = false;
let oldPlayers = null; // { ids, names } ของทุกคนในตารางซีซันเก่า สร้างเมื่อมีคนถาม
let proposed = null; // ชุดใหม่ที่กำลังเก็บ ยังไม่ใช้จนกว่าฐานข้อมูลยืนยันว่าลงแล้ว
let changing = false;
const seasonSaves = createSaveQueue({
    name: 'season',
    key: 'key',
    model: () => SeasonArchive,
    row: () => ({ payload: proposed || getSeasonData() }),
    soon: 0
});

try {
    ({ SeasonArchive } = require('./models'));
} catch (error) {
    SeasonArchive = null;
}

/**
 * โหลด season จาก Mongo ถ้าต่อได้ ไม่งั้นใช้ไฟล์
 *
 * ดิสก์ของ Render เป็น ephemeral — data/seasons.json หายทุกครั้งที่ deploy
 * ประวัติ Season ที่ปิดไปแล้วเลยหายเกลี้ยง ทั้งที่ผู้เล่นกับสถิติอยู่ใน Mongo รอดมาตลอด
 */
async function initSeasonManager() {
    let fromDatabase = false;
    try {
        const { isDBConnected } = require('./database');
        fromDatabase = Boolean(SeasonArchive && isDBConnected());
    } catch (error) {
        fromDatabase = false;
    }

    if (!fromDatabase) {
        useDatabase = false;
        loadSeasons();
        console.log(`📁 SeasonManager using JSON file (season ${getSeasonData().current.number})`);
        return getSeasonData();
    }

    // อ่าน/ย้ายไม่สำเร็จ = error ให้ผู้เรียกลองใหม่ — เคยถอยไปใช้ไฟล์แล้วเว็บเปิดมาเป็น Season 1
    const doc = await SeasonArchive.findOne({ key: SEASON_DOC_KEY }).lean();
    useDatabase = true;
    seasonSaves.reset();
    if (doc?.payload) {
        seasonData = null;
        applyLoadedSeasonPayload(doc.payload);
        console.log(`✅ SeasonManager using MongoDB (season ${getSeasonData().current.number}, archived ${getSeasonData().archived.length})`);
        return getSeasonData();
    }

    // ยังไม่มีใน Mongo — ย้ายของเดิมจากไฟล์ขึ้นไปครั้งเดียว
    loadSeasons();
    seasonSaves.mark(SEASON_DOC_KEY);
    await seasonSaves.flush();
    console.log(`✅ SeasonManager migrated ${getSeasonData().archived.length} archived season(s) to MongoDB`);
    return getSeasonData();
}

function applyLoadedSeasonPayload(raw) {
    seasonData = createDefaultSeasonData();
    oldPlayers = null;
    if (!raw || typeof raw !== 'object') {
        return;
    }

    if (Array.isArray(raw.archived)) {
        seasonData.archived = raw.archived
            .map((season, index) => normalizeArchivedSeason(season, index + 1))
            .filter(Boolean)
            .sort((a, b) => b.number - a.number);
    }

    if (raw.current && typeof raw.current === 'object') {
        const number = Number(raw.current.number) || (seasonData.archived.length + 1);
        seasonData.current = {
            number,
            name: raw.current.name || `Season ${number}`,
            startedAt: raw.current.startedAt || null
        };
    }

    if (raw.resetPending && raw.resetPending.endedAt) {
        seasonData.resetPending = { endedAt: raw.resetPending.endedAt };
    }
}

function writeSeasonsFile(data) {
    const temporaryFile = `${SEASONS_FILE}.${process.pid}.tmp`;
    fs.writeFileSync(temporaryFile, JSON.stringify(data, null, 2), 'utf8');
    fs.renameSync(temporaryFile, SEASONS_FILE);
}

/**
 * เก็บชุดใหม่ให้ลงก่อน ผู้เรียกค่อยเริ่มใช้ (useSeasons) · เก็บไม่ลง = throw และของเดิมอยู่ครบ
 */
async function storeSeasons(next) {
    if (!useDatabase) {
        try {
            writeSeasonsFile(next);
        } catch (error) {
            console.error('Error saving seasons:', error.message);
            throw new Error('เก็บข้อมูล season ไม่ได้ (เขียนไฟล์ไม่ได้)');
        }
        return;
    }
    proposed = next;
    seasonSaves.mark(SEASON_DOC_KEY);
    await seasonSaves.flush(STORE_WAIT_MS);
    const stored = seasonSaves.unsaved() === 0;
    proposed = null;
    if (stored) return;
    // ไม่ได้คำตอบ อาจลงไปแล้วก็ได้ → เขียนของเดิมกลับ (คิวลองเองจนกว่าจะลง)
    seasonSaves.mark(SEASON_DOC_KEY);
    throw new Error('เก็บข้อมูล season ไม่ได้ (ฐานข้อมูลไม่ตอบ)');
}

function useSeasons(next) {
    seasonData = next;
    oldPlayers = null;
    if (!useDatabase) return;
    // สำเนาในเครื่อง ตัวจริงอยู่ในฐานข้อมูล
    try {
        writeSeasonsFile(next);
    } catch (error) {
        console.error('Error saving seasons:', error.message);
    }
}

/** ทีละเรื่องเท่านั้น: ปิด season กับนำเข้าย้อนหลังแก้ข้อมูลก้อนเดียวกัน */
async function changeSeasons(work) {
    if (changing) throw new Error('กำลังปิด season อยู่ รอสักครู่แล้วลองใหม่');
    changing = true;
    try {
        return await work();
    } finally {
        changing = false;
    }
}

/**
 * season ที่กำลังเล่นอยู่ (อันดับสดมาจาก statsManager)
 */
function getCurrentSeason() {
    return { ...getSeasonData().current };
}

/**
 * รายการ season ที่ปิดไปแล้ว (ไม่รวมตารางอันดับ เอาไว้ทำแท็บ)
 */
function listArchivedSeasons() {
    return getSeasonData().archived.map(season => ({
        number: season.number,
        name: season.name,
        startedAt: season.startedAt,
        endedAt: season.endedAt,
        totalPlayers: season.totalPlayers,
        totalGames: season.totalGames
    }));
}

/**
 * ดึง season ที่ปิดไปแล้วพร้อมตารางอันดับเต็ม
 * @param {number} number - เลข season
 */
function getArchivedSeason(number) {
    const seasonNumber = Number(number);
    if (!Number.isFinite(seasonNumber)) {
        return null;
    }
    return getSeasonData().archived.find(season => season.number === seasonNumber) || null;
}

/** คนนี้อยู่ในตารางซีซันเก่าไหม · แถวที่แอดมินพิมพ์เองไม่มีรหัส เทียบจากชื่อ */
function playedBefore(playerId, playerName) {
    if (!oldPlayers) {
        const entries = getSeasonData().archived.flatMap(season => season.entries);
        oldPlayers = {
            ids: new Set(entries.map(entry => entry.playerId).filter(Boolean)),
            names: new Set(entries.filter(entry => !entry.playerId).map(entry => entry.playerName))
        };
    }
    return oldPlayers.ids.has(playerId) || oldPlayers.names.has(playerName);
}

/**
 * ข้อมูลหลังปิด season ปัจจุบัน: อันดับเป็นประวัติ และเปิด season ถัดไป (ยังไม่เก็บ ยังไม่ใช้)
 * @param {Object} options
 * @param {Array} options.entries - ผลอันดับจาก statsManager.getLeaderboard()
 * @param {number} [options.totalGames] - จำนวนเกมรวมของ season
 * @param {string} [options.backupFile] - path ไฟล์สำรอง playerStats ของ season นี้
 * @param {string} [options.startedAt] - เวลาเริ่ม season (ใช้เติมย้อนหลังถ้ายังไม่เคยบันทึก)
 * @param {string} options.endedAt - เวลาปิด season (ISO string)
 */
function closeCurrentSeason(options = {}) {
    const data = getSeasonData();
    const endedAt = options.endedAt || new Date().toISOString();
    const entries = Array.isArray(options.entries)
        ? options.entries.map((entry, index) => normalizeSeasonEntry(entry, index + 1)).filter(Boolean)
        : [];

    const archivedSeason = {
        number: data.current.number,
        name: data.current.name,
        startedAt: data.current.startedAt || options.startedAt || null,
        endedAt,
        totalPlayers: entries.length,
        totalGames: Number(options.totalGames) || 0,
        backupFile: options.backupFile || null,
        entries
    };

    const nextNumber = archivedSeason.number + 1;
    return {
        current: {
            number: nextNumber,
            name: `Season ${nextNumber}`,
            startedAt: endedAt
        },
        archived: [archivedSeason, ...data.archived].sort((a, b) => b.number - a.number),
        resetPending: { endedAt }
    };
}

/**
 * เดาเวลาเริ่ม season ย้อนหลัง ถ้ายังไม่เคยบันทึกไว้ (ใช้ createdAt ที่เก่าที่สุดใน players.json)
 */
function guessSeasonStartedAt() {
    if (!fs.existsSync(PLAYERS_FILE)) {
        return null;
    }

    try {
        const players = JSON.parse(fs.readFileSync(PLAYERS_FILE, 'utf8'));
        let earliest = null;

        for (const player of Object.values(players || {})) {
            const createdAt = player && player.createdAt ? new Date(player.createdAt) : null;
            if (createdAt && !Number.isNaN(createdAt.getTime())) {
                if (!earliest || createdAt < earliest) {
                    earliest = createdAt;
                }
            }
        }

        return earliest ? earliest.toISOString() : null;
    } catch (error) {
        console.warn('อ่าน players.json ไม่ได้:', error.message);
        return null;
    }
}

/**
 * สำรองสถิติดิบทั้งหมดก่อนรีเซ็ต
 * ดึงจาก statsManager แทนการ copy ไฟล์ เพื่อให้ได้ backup ครบทั้งตอนใช้ JSON และ MongoDB
 * (snapshot ใน seasons.json เก็บแค่ตารางอันดับ — roleStats/winByRole/modeStats/gameHistory
 * อยู่ในไฟล์นี้ที่เดียว ถ้าไม่สำรองไว้จะกู้ไม่ได้)
 * @param {number} seasonNumber
 * @param {Array} allStats - ผลจาก statsManager.getAllStats()
 * @returns {string | null} path แบบ relative หรือ null ถ้าสำรองไม่สำเร็จ
 */
function backupStatsFile(seasonNumber, allStats) {
    if (!Array.isArray(allStats) || allStats.length === 0) {
        return null;
    }

    try {
        if (!fs.existsSync(BACKUP_DIR)) {
            fs.mkdirSync(BACKUP_DIR, { recursive: true });
        }

        // เก็บรูปแบบเดียวกับ playerStats.json (object keyed by playerId) เพื่อให้กู้กลับได้ตรงๆ
        const snapshot = {};
        for (const stat of allStats) {
            if (stat && stat.playerId) {
                snapshot[stat.playerId] = stat;
            }
        }

        const backupPath = path.join(BACKUP_DIR, `playerStats-season-${seasonNumber}.json`);
        fs.writeFileSync(backupPath, JSON.stringify(snapshot, null, 2), 'utf8');
        return path.relative(path.join(__dirname, '..'), backupPath);
    } catch (error) {
        console.error('สำรองสถิติดิบไม่สำเร็จ:', error.message);
        return null;
    }
}

/**
 * สรุปสถานะ season ปัจจุบันก่อนรีเซ็ต (ไว้ให้หน้า admin ยืนยันก่อนกด)
 */
function getSeasonResetPreview() {
    const statsManager = require('./statsManager');
    const allStats = statsManager.getAllStats();

    return {
        season: getCurrentSeason(),
        rankedCount: statsManager.getLeaderboard().length,
        totalPlayers: allStats.length,
        totalGames: allStats.reduce((sum, stat) => sum + (Number(stat.totalGames) || 0), 0)
    };
}

/**
 * ปิด season ปัจจุบันแบบครบวงจร: สำรองสถิติดิบ → เก็บอันดับเป็นประวัติจนฐานข้อมูลยืนยัน → รีเซ็ตสถิติทุกคน
 * เก็บอันดับไม่ลง = throw โดยยังไม่ล้างอะไรเลย กดใหม่ได้ · ใช้ร่วมกันระหว่าง CLI (scripts/reset-season.js) กับปุ่มในหน้า admin
 * @param {Object} [options]
 * @param {boolean} [options.allowWithoutBackup=false] - ยอมรีเซ็ตแม้สำรองไฟล์ไม่สำเร็จ
 * @param {number} [options.waitMs=10000] - รอให้แถวที่ล้างลงฐานข้อมูลครบไม่เกินเท่านี้ (เกินแล้วล้างต่อเบื้องหลัง)
 * @returns {Promise<{ archived: Object, current: Object, resetCount: number, backupFile: string|null }>}
 */
function runSeasonReset(options = {}) {
    return changeSeasons(async () => {
        const statsManager = require('./statsManager');
        let next;
        let backupFile;
        for (let round = 1; ; round += 1) {
            const seen = statsManager.getChangeCount();
            const preview = getSeasonResetPreview();
            const entries = statsManager.getLeaderboard();
            if (entries.length === 0) {
                throw new Error('ยังไม่มีใครติดอันดับใน season นี้ — ไม่มีอะไรให้เก็บเป็นประวัติ');
            }

            backupFile = backupStatsFile(preview.season.number, statsManager.getAllStats());
            // ไม่มี backup = roleStats/gameHistory กู้ไม่ได้ ต้องยืนยันชัดเจนก่อนถึงจะยอมเดินต่อ
            if (!backupFile && !options.allowWithoutBackup) {
                throw new Error('สำรองสถิติดิบไม่สำเร็จ (เขียน data/backups/ ไม่ได้?) — ยกเลิกการรีเซ็ตเพื่อกันข้อมูลหาย');
            }

            next = closeCurrentSeason({
                entries,
                totalGames: preview.totalGames,
                backupFile,
                startedAt: guessSeasonStartedAt(),
                endedAt: new Date().toISOString()
            });
            await storeSeasons(next).catch(error => {
                throw new Error(`${error.message} — ไม่มีสถิติใครถูกล้าง ลองใหม่อีกครั้งได้เลย`);
            });
            // มีเกมจบระหว่างรอ → เก็บตารางใหม่ให้รวมเกมนั้น (ไม่งั้นเกมนั้นหายจากทั้งสอง season)
            if (statsManager.getChangeCount() === seen || round === 10) break;
        }

        // จากตรงนี้ถึงล้างในหน่วยความจำครบ ห้ามมี await คั่น
        useSeasons(next);
        const resetCount = statsManager.resetAllStatsForNewSeason();
        await within(finishReset(), options.waitMs === undefined ? 10000 : options.waitMs);
        return { archived: next.archived.find(season => season.number === next.current.number - 1), current: { ...next.current }, resetCount, backupFile };
    });
}

/** รอจนแถวที่ล้างลงฐานข้อมูลครบ แล้วเอาป้าย resetPending ออก */
async function finishReset() {
    const statsManager = require('./statsManager');
    const { resetPending } = getSeasonData();
    while (!(await statsManager.saveStats(10000))) {
        await new Promise(resolve => { setTimeout(resolve, 5000).unref(); });
    }
    const data = getSeasonData();
    if (data.resetPending !== resetPending) return; // โหลดใหม่ หรือปิด season ถัดไปแล้ว
    delete data.resetPending;
    if (useDatabase) seasonSaves.mark(SEASON_DOC_KEY);
    useSeasons(data);
}

/**
 * เรียกหลังโหลด season กับสถิติครบ: รอบก่อนปิดเครื่องไปก่อนล้างสถิติครบ → ล้างต่อให้จบ
 * คนที่เล่นใน season ใหม่ไปแล้วไม่ถูกแตะ
 */
function resumeSeasonReset() {
    const { resetPending } = getSeasonData();
    if (!resetPending) return;
    const count = require('./statsManager').resetAllStatsForNewSeason(resetPending.endedAt);
    console.log(`✅ SeasonManager ล้างสถิติของ season ก่อนต่อจากที่ค้าง (${count} คน)`);
    void finishReset();
}

loadSeasons();

/**
 * ใส่/ทับ season ย้อนหลังด้วยมือ (เครื่องมือกู้ข้อมูล)
 *
 * ทำไว้เพราะ Season 1 ของจริงบน production ถูกลบตอน reset (31 ก.ค. 2026)
 * โดย archive ตายไปกับดิสก์ ephemeral ของ Render — ตัวเลขต้นฉบับกู้ไม่ได้แล้ว
 * ทางเดียวที่เหลือคือให้ admin รวบรวมจาก screenshot ของกลุ่มแล้ววางกลับเข้ามา
 *
 * @param {Object} payload { number, name?, endedAt?, entries: [{playerName, wins, totalGames}] }
 * @param {Object} options { setCurrentNumber?: number } — เลื่อน season ปัจจุบันไปพร้อมกัน
 */
async function importArchivedSeason(payload, options = {}) {
    const number = Number(payload?.number);
    if (!Number.isFinite(number) || number < 1) {
        throw new Error('เลข season ไม่ถูกต้อง');
    }

    const entries = Array.isArray(payload?.entries) ? payload.entries : [];
    if (entries.length === 0) {
        throw new Error('ไม่มีรายชื่อผู้เล่นให้บันทึก');
    }

    const normalized = normalizeArchivedSeason({
        number,
        name: payload.name || `Season ${number}`,
        startedAt: payload.startedAt || null,
        endedAt: payload.endedAt || new Date().toISOString(),
        totalPlayers: entries.length,
        totalGames: entries.reduce((sum, e) => sum + (Number(e.totalGames) || 0), 0),
        entries: withRanks(entries
            .map(e => ({
                playerName: String(e.playerName || '').trim(),
                wins: Number(e.wins) || 0,
                losses: Math.max(0, (Number(e.totalGames) || 0) - (Number(e.wins) || 0)),
                totalGames: Number(e.totalGames) || 0,
                playerId: e.playerId || null
            }))
            .filter(e => e.playerName)
            .sort(compareWins))
    }, number);

    return changeSeasons(async () => {
        const data = getSeasonData();
        // ทับของเดิมถ้าเลขซ้ำ (ให้แก้ไขซ้ำได้จนกว่าจะพอใจ)
        const next = {
            ...data,
            archived: [normalized, ...data.archived.filter(s => s.number !== number)]
                .sort((a, b) => b.number - a.number)
        };

        const setCurrent = Number(options.setCurrentNumber);
        if (Number.isFinite(setCurrent) && setCurrent > number) {
            next.current = {
                number: setCurrent,
                name: `Season ${setCurrent}`,
                startedAt: data.current.startedAt || normalized.endedAt
            };
        }

        await storeSeasons(next);
        useSeasons(next);
        return { archived: normalized, current: { ...next.current } };
    });
}

/** ปิดเครื่อง: เขียนที่ค้างอยู่ให้หมด · true = ลงครบ */
function persistNow(ms) {
    return useDatabase ? seasonSaves.flush(ms) : Promise.resolve(true);
}

/**
 * บัญชีถูกลบ: แถวในตารางซีซันเก่ายังอยู่ (อันดับและตัวเลขเท่าเดิม) แต่ไม่มีชื่อและรหัส · คืนจำนวนแถวที่แก้
 * หายจากหน้าเว็บทันที · ยังไม่ลงฐานข้อมูล = throw (อยู่ในคิวต่อ)
 */
async function forgetEntries(isTheirs, name) {
    const found = getSeasonData().archived.flatMap(season => season.entries).filter(entry => isTheirs(entry.playerId, entry.playerName));
    found.forEach(entry => { entry.playerId = null; entry.playerName = name; });
    oldPlayers = null;
    if (!useDatabase) {
        if (found.length) writeSeasonsFile(getSeasonData());
        return found.length;
    }
    if (found.length) seasonSaves.mark(SEASON_DOC_KEY);
    if (!(await seasonSaves.flush(STORE_WAIT_MS))) throw new Error('season names not saved');
    return found.length;
}

module.exports = {
    initSeasonManager,
    forgetEntries,
    playedBefore,
    importArchivedSeason,
    SEASONS_FILE,
    loadSeasons,
    getCurrentSeason,
    listArchivedSeasons,
    getArchivedSeason,
    getSeasonResetPreview,
    runSeasonReset,
    resumeSeasonReset,
    persistNow
};

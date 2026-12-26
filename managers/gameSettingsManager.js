/**
 * Game settings — persisted defaults per mode, Insider word pools, security flags.
 */

const fs = require('fs');
const path = require('path');
const { dataFile } = require('./dataPaths');
const { getGameEngine, getAvailableGameModes, normalizeGameMode } = require('../games/engineRegistry');
const spyfallEngine = require('../games/spyfallEngine');

// ไฟล์ตั้งค่าเกมอยู่ในโฟลเดอร์ข้อมูล (GAME_DATA_DIR = volume ถาวรบนเซิร์ฟเวอร์) ไม่งั้นแอดมินตั้งค่าแล้วหายทุก deploy
// ครั้งแรกที่ยังไม่มีไฟล์ เริ่มจากค่าใน data/gameSettings.json ของ repo (อ่านอย่างเดียว บันทึกลงโฟลเดอร์ข้อมูลเสมอ)
const REPO_SETTINGS_FILE = path.join(__dirname, '../data/gameSettings.json');
const SETTINGS_FILE = dataFile('gameSettings.json');
const WORDS_DIR = path.join(__dirname, '../words');
// คำที่แอดมินเพิ่ม { ชุดคำ: [คำ] } — แยกจากชุดคำในโปรแกรม ซึ่งถูกแทนที่ทุก deploy
const ADDED_WORDS_FILE = dataFile('addedWords.json');

const DEFAULT_PROFANITY = [
    'fuck', 'shit', 'bitch', 'asshole',
    'ควย', 'เหี้ย', 'สัส', 'แม่ง', 'ไอสัส', 'ระยำ', 'ห่า', 'เย็ด'
];

const DEFAULT_SETTINGS = {
    version: 1,
    modes: {
        insider: {
            defaultMaxPlayers: 8,
            defaultRoundTimeMinutes: 5,
            // กล่องจริงมีจอมบงการทุกรอบ — "บางรอบไม่มีจอมบงการ" เป็นกติกาเสริม (rules/insider/rules.md)
            traitorOptional: false,
            dualTraitorDefault: false
        },
        werewolf: {
            defaultMaxPlayers: 10
        },
        blackmarket: {
            defaultMaxPlayers: 7,
            defaultRoundTimeMinutes: 5
        },
        spyfall: {
            defaultMaxPlayers: 8,
            defaultRoundTimeMinutes: 8,
            defaultVoteTimeMinutes: 1.5
        },
        avalon: {
            defaultMaxPlayers: 10
        },
        undercover: {
            defaultMaxPlayers: 8
        },
        liar: {
            defaultMaxPlayers: 6
        },
        poker5: {
            defaultMaxPlayers: 4
        },
        poker4: {
            defaultMaxPlayers: 4
        },
        pokdeng: {
            defaultMaxPlayers: 6
        },
        colorcards: {
            defaultMaxPlayers: 6
        },
        wavelength: {
            defaultMaxPlayers: 8
        },
        party: {
            defaultMaxPlayers: 12
        },
        drawguess: {
            defaultMaxPlayers: 8
        }
    },
    insider: {
        wordFile: 'famille'
    },
    spyfall: {
        extraLocations: []
    },
    security: {
        banSystemEnabled: true,
        profanityFilterEnabled: false,
        requireNewPlayerApproval: false,
        profanityWords: DEFAULT_PROFANITY
    }
};
DEFAULT_SETTINGS.modes.codenames = { defaultMaxPlayers: 10 };
DEFAULT_SETTINGS.modes.setthi = { defaultMaxPlayers: 4 };
DEFAULT_SETTINGS.modes.mystery = { defaultMaxPlayers: 8 };
DEFAULT_SETTINGS.modes.hilo = { defaultMaxPlayers: 6 };
DEFAULT_SETTINGS.modes.fishprawncrab = { defaultMaxPlayers: 6 };
DEFAULT_SETTINGS.modes.dummy = { defaultMaxPlayers: 4 };
DEFAULT_SETTINGS.modes.liardice = { defaultMaxPlayers: 6 };

let settings = null;
const wordPools = new Map();

function deepMerge(target, source) {
    const output = { ...target };
    if (!source || typeof source !== 'object') {
        return output;
    }
    Object.keys(source).forEach(key => {
        if (source[key] && typeof source[key] === 'object' && !Array.isArray(source[key])) {
            output[key] = deepMerge(target[key] || {}, source[key]);
        } else {
            output[key] = source[key];
        }
    });
    return output;
}

function writeJson(file, data) {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    const temporary = `${file}.${process.pid}.tmp`;
    fs.writeFileSync(temporary, JSON.stringify(data, null, 2), 'utf8');
    fs.renameSync(temporary, file);
}

function loadSettings() {
    const source = [SETTINGS_FILE, REPO_SETTINGS_FILE].find(file => fs.existsSync(file));
    try {
        const raw = source ? JSON.parse(fs.readFileSync(source, 'utf8')) : {};
        settings = deepMerge(JSON.parse(JSON.stringify(DEFAULT_SETTINGS)), raw);
    } catch (error) {
        console.error('[gameSettings] Failed to load, using defaults:', error.message);
        settings = JSON.parse(JSON.stringify(DEFAULT_SETTINGS));
    }
    if (source !== SETTINGS_FILE) {
        try {
            writeJson(SETTINGS_FILE, settings);
        } catch (error) {
            console.warn('[gameSettings] โฟลเดอร์ข้อมูลเขียนไม่ได้ ใช้ค่าเริ่มต้นไปก่อน:', error.message);
        }
    }
    return settings;
}

function getSettings() {
    if (!settings) {
        loadSettings();
    }
    return settings;
}

function updateSettings(partial) {
    const next = deepMerge(getSettings(), partial);
    writeJson(SETTINGS_FILE, next); // บันทึกไม่ลง = ยังใช้ค่าเดิม
    settings = next;
    return settings;
}

function listWordFiles() {
    if (!fs.existsSync(WORDS_DIR)) {
        return [];
    }
    return fs.readdirSync(WORDS_DIR)
        .filter(name => name.endsWith('.csv'))
        .map(name => ({
            id: name.replace(/\.csv$/i, ''),
            filename: name,
            label: name.replace(/\.csv$/i, '')
        }));
}

const wordListId = fileId => String(fileId || '').replace(/[^a-z0-9_-]/gi, '') || 'famille';

function readAddedWords() {
    if (!fs.existsSync(ADDED_WORDS_FILE)) {
        return {};
    }
    const text = fs.readFileSync(ADDED_WORDS_FILE, 'utf8');
    try {
        return JSON.parse(text) || {};
    } catch (error) {
        // ไฟล์เสีย: เก็บไว้ให้คนดู ไม่เขียนทับ
        console.error('[gameSettings] addedWords.json อ่านไม่ออก เก็บไว้เป็น addedWords.json.broken:', error.message);
        fs.renameSync(ADDED_WORDS_FILE, `${ADDED_WORDS_FILE}.broken`);
        return {};
    }
}

/** ชุดคำในโปรแกรม + คำที่แอดมินเพิ่ม ไม่ซ้ำกัน */
function loadWordPool(fileId) {
    const id = wordListId(fileId);
    const filePath = path.join(WORDS_DIR, `${id}.csv`);
    if (!fs.existsSync(filePath)) {
        return [];
    }
    let added = [];
    try {
        added = readAddedWords()[id] || [];
    } catch (error) {
        console.error('[gameSettings] อ่านคำที่แอดมินเพิ่มไม่ได้:', error.message);
    }
    const words = Array.from(new Set([...fs.readFileSync(filePath, 'utf8').split(/\r?\n/), ...added]
        .map(word => String(word).trim())
        .filter(word => word.length > 0)));
    wordPools.set(id, words);
    return words;
}

function getInsiderWordPool() {
    const fileId = wordListId(getSettings().insider?.wordFile);
    if (!wordPools.has(fileId)) {
        loadWordPool(fileId);
    }
    return wordPools.get(fileId) || [];
}

function reloadInsiderWords() {
    wordPools.clear();
    return getInsiderWordPool();
}

function getRandomInsiderWord() {
    const pool = getInsiderWordPool();
    if (!pool.length) {
        return 'คำ';
    }
    return pool[Math.floor(Math.random() * pool.length)];
}

function addWordsToFile(fileId, words) {
    const id = wordListId(fileId);
    if (!listWordFiles().some(file => file.id === id)) {
        throw new Error('ไม่พบชุดคำนี้');
    }
    const known = new Set(loadWordPool(id)), added = readAddedWords(), fresh = [];
    words.flatMap(word => String(word).split(/\r?\n/)).map(word => word.trim()).forEach(word => {
        if (!word || known.has(word)) {
            return;
        }
        known.add(word);
        fresh.push(word);
    });

    if (fresh.length) {
        writeJson(ADDED_WORDS_FILE, { ...added, [id]: [...(added[id] || []), ...fresh] });
    }
    return { addedCount: fresh.length, total: loadWordPool(id).length };
}

function getWordsFromFile(fileId) {
    return loadWordPool(fileId);
}

function getModeDefaults(modeId) {
    const engine = getGameEngine(modeId);
    const stored = getSettings().modes?.[modeId] || {};
    return {
        id: modeId,
        label: engine?.label || modeId,
        minPlayers: Number(engine?.minPlayers || 3),
        maxPlayers: Number(engine?.maxPlayers || 10),
        defaultMaxPlayers: Math.min(
            Number(engine?.maxPlayers || 10),
            Math.max(Number(engine?.minPlayers || 3), Number(stored.defaultMaxPlayers || engine?.maxPlayers || 8))
        ),
        defaultRoundTimeMinutes: stored.defaultRoundTimeMinutes != null
            ? Number(stored.defaultRoundTimeMinutes)
            : (modeId === 'spyfall' ? 8 : 5),
        defaultVoteTimeMinutes: stored.defaultVoteTimeMinutes != null
            ? Number(stored.defaultVoteTimeMinutes)
            : 1.5,
        traitorOptional: stored.traitorOptional === true,
        dualTraitorDefault: !!stored.dualTraitorDefault
    };
}

function getModeDefaultsForClient() {
    return getAvailableGameModes().map(mode => getModeDefaults(mode.id));
}

function applyCreateRoomDefaults(roomData) {
    const merged = { ...(roomData || {}) };
    merged.gameMode = normalizeGameMode(merged.gameMode || 'insider');
    const mode = merged.gameMode;
    const defaults = getModeDefaults(mode);

    if (merged.maxPlayers == null || merged.maxPlayers === '') {
        merged.maxPlayers = defaults.defaultMaxPlayers;
    }

    if (mode !== 'werewolf' && (merged.roundTime == null || merged.roundTime === '')) {
        merged.roundTime = defaults.defaultRoundTimeMinutes;
    }

    if (mode === 'insider') {
        if (merged.traitorOptional === undefined) {
            merged.traitorOptional = defaults.traitorOptional;
        }
        if (merged.dualTraitorMode === undefined) {
            merged.dualTraitorMode = defaults.dualTraitorDefault;
        }
    }

    if (mode === 'spyfall') {
        merged.spyfallVoteMinutes = merged.spyfallVoteMinutes != null
            ? merged.spyfallVoteMinutes
            : defaults.defaultVoteTimeMinutes;
    }

    return merged;
}

function getCreateRoomSettingsFromDefaults(modeId) {
    const defaults = getModeDefaults(modeId);
    const result = {
        maxPlayers: defaults.defaultMaxPlayers
    };

    if (modeId !== 'werewolf') {
        result.roundTime = defaults.defaultRoundTimeMinutes;
    }

    if (modeId === 'insider') {
        result.traitorOptional = defaults.traitorOptional;
        result.dualTraitorMode = defaults.dualTraitorDefault;
    }

    if (modeId === 'spyfall') {
        result.spyfallVoteMinutes = defaults.defaultVoteTimeMinutes;
    }

    return result;
}

function isBanSystemEnabled() {
    return getSettings().security?.banSystemEnabled !== false;
}

function isProfanityFilterEnabled() {
    return !!getSettings().security?.profanityFilterEnabled;
}

function isApprovalRequired() {
    return !!getSettings().security?.requireNewPlayerApproval;
}

function getProfanityWords() {
    const list = getSettings().security?.profanityWords;
    return Array.isArray(list) && list.length ? list : DEFAULT_PROFANITY;
}

function filterProfanity(text) {
    if (!isProfanityFilterEnabled() || typeof text !== 'string') {
        return text;
    }
    let result = text;
    getProfanityWords().forEach(word => {
        if (!word || word.length < 2) {
            return;
        }
        const escaped = word.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
        result = result.replace(new RegExp(escaped, 'gi'), '***');
    });
    return result;
}

function getSpyfallExtraLocations() {
    const extra = getSettings().spyfall?.extraLocations;
    return Array.isArray(extra) ? extra.filter(loc => loc && loc.id && loc.name) : [];
}

function buildAdminPayload() {
    const engines = getAvailableGameModes();
    return {
        settings: getSettings(),
        modeDefaults: engines.map(mode => getModeDefaults(mode.id)),
        wordFiles: listWordFiles(),
        insiderWordCount: getInsiderWordPool().length,
        spyfallLocationCount: (spyfallEngine.LOCATIONS?.length || 0) + getSpyfallExtraLocations().length
    };
}

function normalizeIncomingSettings(data) {
    if (!data || typeof data !== 'object') {
        return {};
    }

    const modes = {};
    const modeIds = ['insider', 'werewolf', 'blackmarket', 'spyfall'];
    modeIds.forEach(modeId => {
        const input = data.modes?.[modeId];
        if (!input) {
            return;
        }
        const engine = getGameEngine(modeId);
        const minP = Number(engine?.minPlayers || 3);
        const maxP = Number(engine?.maxPlayers || 10);
        modes[modeId] = {
            defaultMaxPlayers: Math.min(maxP, Math.max(minP, Number(input.defaultMaxPlayers) || minP))
        };
        if (input.defaultRoundTimeMinutes != null && modeId !== 'werewolf') {
            modes[modeId].defaultRoundTimeMinutes = Math.min(60, Math.max(1, Number(input.defaultRoundTimeMinutes) || 5));
        }
        if (modeId === 'spyfall' && input.defaultVoteTimeMinutes != null) {
            modes[modeId].defaultVoteTimeMinutes = Math.min(10, Math.max(0.5, Number(input.defaultVoteTimeMinutes) || 1.5));
        }
        if (modeId === 'insider') {
            modes[modeId].traitorOptional = !!input.traitorOptional;
            modes[modeId].dualTraitorDefault = !!input.dualTraitorDefault;
        }
    });

    return {
        modes,
        insider: data.insider?.wordFile ? { wordFile: String(data.insider.wordFile).replace(/[^a-z0-9_-]/gi, '') } : undefined,
        security: data.security ? {
            banSystemEnabled: !!data.security.banSystemEnabled,
            profanityFilterEnabled: !!data.security.profanityFilterEnabled,
            requireNewPlayerApproval: !!data.security.requireNewPlayerApproval
        } : undefined
    };
}

// Init on require
loadSettings();
reloadInsiderWords();

module.exports = {
    DEFAULT_PROFANITY,
    DEFAULT_SETTINGS,
    getSettings,
    loadSettings,
    updateSettings,
    normalizeIncomingSettings,
    listWordFiles,
    getInsiderWordPool,
    reloadInsiderWords,
    getRandomInsiderWord,
    addWordsToFile,
    getWordsFromFile,
    getModeDefaults,
    getModeDefaultsForClient,
    applyCreateRoomDefaults,
    getCreateRoomSettingsFromDefaults,
    isBanSystemEnabled,
    isProfanityFilterEnabled,
    isApprovalRequired,
    filterProfanity,
    getSpyfallExtraLocations,
    buildAdminPayload
};

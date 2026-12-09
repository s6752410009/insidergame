const insiderEngine = require('./insiderEngine');
const blackMarketEngine = require('./blackMarketEngine');
const werewolfEngine = require('./werewolfEngine');
const spyfallEngine = require('./spyfallEngine');
const undercoverEngine = require('./undercoverEngine');
const coupEngine = require('./coupEngine');
const avalonEngine = require('./avalonEngine');
const liarEngine = require('./liarEngine');
const { poker5, poker4 } = require('./pokerEngine');
const pokdengEngine = require('./pokdengEngine');
const codenamesEngine = require('./codenamesEngine');
const wavelengthEngine = require('./wavelengthEngine');
const drawguessEngine = require('./drawguessEngine');
const colorcardsEngine = require('./colorcardsEngine');
const setthiEngine = require('./setthiEngine');

const ENGINES = {
    insider: insiderEngine,
    blackmarket: blackMarketEngine,
    werewolf: werewolfEngine,
    spyfall: spyfallEngine,
    undercover: undercoverEngine,
    coup: coupEngine,
    avalon: avalonEngine,
    liar: liarEngine,
    poker5,
    poker4,
    pokdeng: pokdengEngine,
    wavelength: wavelengthEngine,
    colorcards: colorcardsEngine
};
ENGINES.codenames = codenamesEngine;
ENGINES.drawguess = drawguessEngine;
ENGINES.setthi = setthiEngine;
ENGINES.slave = require('./slaveEngine');
ENGINES.party = require('./partyEngine');
ENGINES.mystery = require('./mysteryEngine');
// โต๊ะเต๋า: engine เดียว 2 โหมด (id/label/state ห้องรอแยกตามโหมด)
const diceTableEngine = require('./diceTableEngine');
ENGINES.hilo = diceTableEngine.forVariant('hilo');
ENGINES.fishprawncrab = diceTableEngine.forVariant('fishprawncrab');
ENGINES.dummy = require('./dummyEngine');
ENGINES.liardice = require('./liarDiceEngine');

function isPokerMode(gameMode) {
    return gameMode === 'poker5' || gameMode === 'poker4';
}

function normalizeGameMode(gameMode) {
    if (typeof gameMode !== 'string') {
        return 'insider';
    }

    const normalizedMode = gameMode.trim().toLowerCase();
    if (ENGINES[normalizedMode]) {
        return normalizedMode;
    }

    const compactMode = normalizedMode.replace(/[\s_-]+/g, '');
    const aliases = {
        blackmarket: 'blackmarket',
        blackmkt: 'blackmarket',
        blackmarketmode: 'blackmarket',
        spyfall: 'spyfall',
        spy: 'spyfall',
        secretplace: 'spyfall',
        undercover: 'undercover',
        whoisundercover: 'undercover',
        spyword: 'undercover',
        คำใครไม่เหมือน: 'undercover',
        สายแฝง: 'undercover',
        coup: 'coup',
        coupgame: 'coup',
        avalon: 'avalon',
        avalongame: 'avalon',
        resistance: 'avalon',
        อวาลอน: 'avalon',
        อัศวินโต๊ะกลม: 'avalon',
        liar: 'liar',
        liarsbar: 'liar',
        liarbar: 'liar',
        cheat: 'liar',
        โกหก: 'liar',
        ไพ่โกหก: 'liar',
        poker5: 'poker5',
        poker4: 'poker4',
        holdem: 'poker5',
        texasholdem: 'poker5',
        ห้าใบเลือกสาม: 'poker5',
        โป๊กเกอร์5ใบ: 'poker5',
        ไพ่5ใบ: 'poker5',
        สี่ใบเก: 'poker4',
        '4ใบเก': 'poker4',
        fourcard: 'poker4',
        pokdeng: 'pokdeng',
        pokdang: 'pokdeng',
        ป๊อกเด้ง: 'pokdeng',
        ป็อกเด้ง: 'pokdeng',
        wavelength: 'wavelength',
        คลื่นความคิด: 'wavelength',
        party: 'party',
        mostlikely: 'party',
        whosmostlikely: 'party',
        neverhaveiever: 'party',
        ใครน่าจะ: 'party',
        'ใครน่าจะ…': 'party',
        ไม่เคย: 'party',
        ไพ่วงเหล้า: 'party',
        คลื่น: 'wavelength',
        colorcards: 'colorcards',
        colorcard: 'colorcards',
        ไพ่ทิ้งสี: 'colorcards',
        ทิ้งสี: 'colorcards'
    };
    Object.assign(aliases, {
        codenames: 'codenames',
        สายลับคำใบ้: 'codenames',
        คำใบ้สายลับ: 'codenames'
    });
    Object.assign(aliases, {
        drawguess: 'drawguess',
        drawandguess: 'drawguess',
        drawing: 'drawguess',
        skribbl: 'drawguess',
        pictionary: 'drawguess',
        วาดแล้วทาย: 'drawguess',
        วาดภาพทายคำ: 'drawguess',
        วาดรูปทายคำ: 'drawguess'
    });
    Object.assign(aliases, {
        setthi: 'setthi',
        sethi: 'setthi',
        เศรษฐี: 'setthi',
        เกมเศรษฐี: 'setthi'
    });
    Object.assign(aliases, {
        mystery: 'mystery',
        murder: 'mystery',
        murdermystery: 'mystery',
        ปริศนาฆาตกรรม: 'mystery'
    });
    Object.assign(aliases, {
        hilo: 'hilo',
        ไฮโล: 'hilo',
        fishprawncrab: 'fishprawncrab',
        namtao: 'fishprawncrab',
        น้ำเต้าปูปลา: 'fishprawncrab',
        hoohey: 'fishprawncrab'
    });
    Object.assign(aliases, {
        dummy: 'dummy',
        ดัมมี่: 'dummy',
        ดัมมี: 'dummy',
        ไพ่ดัมมี่: 'dummy'
    });
    Object.assign(aliases, {
        liardice: 'liardice',
        เต๋าโกหก: 'liardice',
        ลูกเต๋าโกหก: 'liardice'
    });

    return ENGINES[aliases[compactMode]] ? aliases[compactMode] : 'insider';
}

function getGameEngine(gameMode) {
    return ENGINES[normalizeGameMode(gameMode)];
}

function getAvailableGameModes() {
    return Object.values(ENGINES).map(engine => ({
        id: engine.id,
        label: engine.label,
        description: engine.description,
        minPlayers: Number(engine.minPlayers || 3),
        maxPlayers: Number(engine.maxPlayers || 10)
    }));
}

module.exports = {
    normalizeGameMode,
    getGameEngine,
    getAvailableGameModes,
    isPokerMode
};
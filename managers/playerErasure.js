'use strict';
/**
 * ลบบัญชี = หายจากทุกที่ · ปุ่มลบทุกปุ่ม (ทีละคน หลายคน ล้าง guest ลบทั้งหมด) ใช้ทางนี้ทางเดียว
 *
 * 1. จดก่อนว่าจะลบใคร (deletedPlayers.mark) — หลังจากนี้รหัสเดิมใช้ไม่ได้อีก และดับกลางทางก็ทำต่อได้
 * 2. ออกจากห้อง แล้วลบบัญชี สถิติ ชิป ฯลฯ ทันที แอดมินเห็นว่าลบอะไรไปบ้าง
 * 3. เบื้องหลัง: ประวัติกิจกรรม บันทึกหลังบ้าน ประวัติเกมของเพื่อน และสำเนาในโฟลเดอร์ข้อมูล
 *    แถวอยู่ครบ ยอดรวมเท่าเดิม แต่ไม่มีชื่อกับรหัส (กติกาอยู่ที่ anonymise.js)
 *    ทำซ้ำจนมีรอบที่ไม่เจออะไรเหลือ แล้วค่อยลืมว่าคนนั้นคือใคร
 *
 * สำรองรายวันไม่แตะ: ของเก่าหมดอายุเองใน 5 สัปดาห์ (บอกไว้ในหน้านโยบาย)
 */
const fs = require('fs');
const path = require('path');
const { isDeepStrictEqual } = require('util');
const { DATA_DIR, BACKUP_DIR } = require('./dataPaths');
const { isDBConnected } = require('./database');
const deletedPlayers = require('./deletedPlayers');
const { createAnonymiser } = require('./anonymise');
const playerManager = require('./playerManager');
const statsManager = require('./statsManager');
const walletManager = require('./walletManager');
const soloStats = require('./soloStatsManager');
const setthiGold = require('./setthiGoldManager');
const contentMemory = require('./contentMemory');
const seasonManager = require('./seasonManager');
const adminMessageManager = require('./adminMessageManager');
const mysteryCaseManager = require('./mysteryCaseManager');
const { WRITE_LIMIT_MS } = require('./saveQueue');

const { DELETED_NAME } = deletedPlayers;
const SOON_MS = WRITE_LIMIT_MS + 1000; // การเขียนที่ค้างอยู่ตอนกดลบจบหมดแล้ว แถวที่มันพากลับมางานเบื้องหลังจึงเห็น
const ANSWER_MS = 5000; // ฐานข้อมูลช้า: ตอบแอดมินเท่าที่รู้ ที่เหลืองานเบื้องหลังทำต่อ
const RETRY_MS = 60000;
const RETRY_MAX_MS = 30 * 60000;
const MAX_ROUNDS = 5;
// แถวที่เป็นของคนเดียวล้วนๆ ลบทั้งแถว
const OWN_ROWS = ['Player', 'PlayerStats', 'Wallet', 'SoloStat', 'SetthiGold', 'AdminMessageThread', 'ContentMemory'];
const NOT_A_NAME = /^(?:unknown(?: player)?|undefined|null)$/i;

const pause = () => new Promise(resolve => setTimeout(resolve, 25));
const sum = counts => counts.reduce((total, count) => total + count, 0);

async function deleteRows(ids) {
    if (!isDBConnected()) return 0;
    const models = require('./models');
    const done = await Promise.all(OWN_ROWS.map(name => models[name].deleteMany({ playerId: { $in: ids } })));
    return sum(done.map(result => result.deletedCount));
}

/**
 * สำเนาเก่าในโฟลเดอร์ข้อมูล มีได้แม้ของจริงอยู่ในฐานข้อมูล (ไฟล์สำรองตอนเซฟไม่ลง ตารางซีซันก่อนล้าง .bak)
 * อ่านแล้วเขียนกลับรวดเดียวต่อไฟล์ (โหมดไฟล์: เป็นของจริงที่กำลังใช้อยู่) พักระหว่างไฟล์
 */
async function scrubFiles(tool) {
    const list = (dir, pattern) => (fs.existsSync(dir) ? fs.readdirSync(dir) : []).filter(name => pattern.test(name)).map(name => path.join(dir, name));
    const files = [
        ...list(DATA_DIR, /^(?!deletedPlayers|rooms\.|gameSettings|addedWords|activityArchive).*\.json(?:\.bak|\.broken.*)?$/),
        ...list(BACKUP_DIR, /^playerStats-season-.*\.json$/)
    ];
    let cleaned = 0;
    for (const file of files) {
        if (scrubFile(tool, file)) cleaned += 1;
        await pause();
    }
    return cleaned;
}

/** true = มีอะไรต้องแก้ */
function scrubFile(tool, file) {
    const text = fs.readFileSync(file, 'utf8');
    let next;
    try {
        const data = JSON.parse(text), clean = tool.scrub(data, path.basename(file).startsWith('bannedPlayers'));
        next = isDeepStrictEqual(clean, data) ? text : JSON.stringify(clean, null, /^[[{]\n/.test(text) ? 2 : 0);
    } catch (error) {
        next = tool.plainText(text); // ไฟล์ที่พังอ่านเป็นข้อมูลไม่ได้
    }
    if (next === text) return false;
    const temporary = `${file}.${process.pid}.tmp`;
    fs.writeFileSync(temporary, next, { mode: fs.statSync(file).mode });
    fs.renameSync(temporary, file);
    return true;
}

/**
 * @param {Object} site ส่วนที่ app.js เป็นเจ้าของ
 *   worldChat, serverLogs, activity   ที่เก็บแชทโลก บันทึกหลังบ้าน ประวัติกิจกรรม
 *   disconnect(ids, message)          บอกหน้าที่เปิดค้างแล้วตัดสาย
 *   leaveRooms(people)                เอาออกจากห้อง เกมที่เหลือเดินต่อ
 *   chatRemoved(messageIds)           บอกทุกหน้าว่าข้อความแชทโลกหายไป
 *   onResult(error|null)              ผลของงานเบื้องหลังแต่ละครั้ง
 */
module.exports = function createPlayerErasure({ worldChat, serverLogs, activity, disconnect, leaveRooms, chatRemoved, onResult = () => {} }) {
    let timer = null, busy = false, failures = 0;

    /** ทุกชื่อที่รู้ว่าคนเหล่านี้เคยใช้ (ชื่อที่เก่ากว่านี้ anonymise.js อ่านเจอเองจากแถวเก่า) */
    function peopleOf(ids) {
        const names = new Map(ids.map(id => [id, new Set()]));
        const add = (id, name) => { if (name && name !== DELETED_NAME && !NOT_A_NAME.test(name)) names.get(id)?.add(name); };
        ids.forEach(id => [playerManager.getPlayer(id), statsManager.getStats(id), adminMessageManager.getThread(id), playerManager.getBanInfo(id)].forEach(row => add(id, row?.playerName)));
        const seasons = seasonManager.listArchivedSeasons().flatMap(season => seasonManager.getArchivedSeason(season.number)?.entries || []);
        [...worldChat.listMessages({ includeHidden: true }), ...worldChat.listMutes(), ...seasons].forEach(row => add(row.playerId, row.playerName));
        activity.namesOf(ids).forEach((found, id) => found.forEach(name => add(id, name)));
        return ids.map(playerId => ({ playerId, names: [...names.get(playerId)] }));
    }

    const anonymiserFor = people => createAnonymiser(people, playerManager.getAllPlayers().map(player => player.playerName));

    async function saveChat(changed) {
        // มีคนพิมพ์ระหว่างเซฟได้ ลองซ้ำนิดหน่อยก่อนถือว่าไม่ลง
        for (let i = 0; i < 3 && !worldChat.isSaved(); i++) await worldChat.persistNow();
        if (!worldChat.isSaved()) throw new Error('world chat not saved');
        return changed;
    }

    const dropAccounts = async ids => (await Promise.all(ids.map(id => playerManager.deletePlayer(id)))).filter(Boolean).length;

    /**
     * ของที่เป็นของคนเหล่านี้เอง: ออกจากหน่วยความจำทันที แถวในฐานข้อมูลตามไป · เรียกซ้ำได้
     * คืนคู่ [ชื่อที่แอดมินอ่าน (null = ไม่ต้องบอก), จำนวนที่เจอ]
     */
    function forgetOwn(ids, tool) {
        const chat = worldChat.forgetPlayers(ids);
        if (chat.removed.length) chatRemoved(chat.removed.map(message => message.id));
        return [
            ['สถิติและประวัติเกม', statsManager.bulkDeleteStats(ids)],
            ['กระเป๋าชิป', walletManager.forget(ids)],
            ['เกมเดี่ยว', soloStats.forget(ids)],
            ['เหรียญ 🪙', setthiGold.forget(ids)],
            ['โจทย์ที่เคยเล่น', ids.filter(id => contentMemory.forget(id)).length],
            ['ข้อความถึงแอดมิน', adminMessageManager.forget(ids)],
            ['ข้อความในแชทโลก', chat.removed.length],
            ['ชื่อในซีซันเก่า', seasonManager.forgetEntries(tool.isTheirs, DELETED_NAME)],
            ['ชื่อในรายการแบน', playerManager.forgetBannedNames(ids)],
            [null, mysteryCaseManager.forgetReporters(ids)],
            [null, saveChat(chat.changed)],
            [null, deleteRows(ids)]
        ];
    }

    /**
     * ลบบัญชี · คืนว่าลบใครไป กับรายการที่ลบไปแล้ว (ข้อความไทยให้แอดมินอ่าน)
     * stillUnused(id) = ถามอีกครั้งหลังจดเสร็จ (จดอาจใช้หลายวินาที): คนที่กลับมาแล้วไม่ลบ
     */
    async function erase(playerIds, message, stillUnused = () => true) {
        const asked = [...new Set(playerIds)].filter(id => playerManager.getPlayer(id) && !playerManager.isBotPlayerId(id));
        const marked = peopleOf(asked);
        if (marked.length) await deletedPlayers.mark(marked);
        const here = marked.filter(({ playerId }) => playerManager.getPlayer(playerId)); // กดซ้ำพร้อมกัน: อีกครั้งหนึ่งลบไปแล้ว
        const people = here.filter(({ playerId }) => stillUnused(playerId)), ids = people.map(person => person.playerId);
        deletedPlayers.takeBack(here.filter(person => !people.includes(person)).map(person => person.playerId));
        if (!ids.length) return { deletedCount: 0, ids, removed: [] };

        const accounts = dropAccounts(ids); // ออกจากหน่วยความจำก่อนอย่างอื่น: ห้องกับบันทึกหลังจากนี้ไม่รู้ชื่อเดิมแล้ว
        disconnect(ids, message);
        // ก่อนกระเป๋าชิป: โต๊ะโป๊กเกอร์คืนชิปเข้ากระเป๋าตอนลุก
        try { leaveRooms(people); } catch (error) { console.error('[erase] rooms:', error); }
        const parts = [['บัญชี', accounts], ...forgetOwn(ids, anonymiserFor(people))], counts = [];
        const known = parts.map(([, count], index) => Promise.resolve(count).then(value => { counts[index] = value; }, error => console.error('[erase] left for the background job:', error.message)));
        await Promise.race([Promise.all(known), new Promise(resolve => setTimeout(resolve, ANSWER_MS))]);
        clearTimeout(timer); // นับใหม่จากคนล่าสุด
        timer = null;
        schedule(SOON_MS);
        return { deletedCount: ids.length, ids, removed: parts.map(([label], index) => (label && counts[index] > 0 ? `${label} ${counts[index].toLocaleString('th-TH')}` : null)).filter(Boolean) };
    }

    /** หนึ่งรอบของงานเบื้องหลัง · คืนจำนวนที่ยังเจอ (0 = สะอาดแล้ว) */
    async function sweepOnce(people, tool) {
        const learnt = async () => {
            const found = tool.takeLearnt();
            if (found.length) await deletedPlayers.mark(found);
        };
        leaveRooms(people); // ห้องที่กู้คืนตอนเปิดเครื่องยังมีชื่อเดิมได้
        const own = await Promise.all([dropAccounts(tool.ids), ...forgetOwn(tool.ids, tool).map(([, count]) => count)]);
        return sum(own)
            + await activity.anonymise(tool, { pause, learnt })
            + await serverLogs.anonymise(tool, { pause, learnt })
            + await statsManager.rewriteHistories(tool.changeHistory, pause)
            + await scrubFiles(tool);
    }

    async function sweep(people) {
        const tool = anonymiserFor(people);
        for (let round = 0; await sweepOnce(people, tool) > 0; round++) if (round >= MAX_ROUNDS) throw new Error('rows keep coming back');
        deletedPlayers.finish(tool.ids);
    }

    function schedule(ms) {
        if (timer || busy) return;
        timer = setTimeout(run, ms);
        timer.unref?.();
    }

    async function run() {
        timer = null;
        const people = deletedPlayers.jobs();
        if (!people.length) return;
        if (activity.isStarting()) { // เพิ่งเปิดเครื่อง ประวัติยังอ่านไม่เสร็จ
            onResult(new Error('activity history is not ready')); // รอนานผิดปกติ = คนฟังเตือนเอง
            return schedule(SOON_MS);
        }
        busy = true;
        try {
            await sweep(people);
            failures = 0;
            onResult(null);
        } catch (error) {
            failures += 1;
            console.error('[erase] will try again:', error.message);
            onResult(error);
        }
        busy = false;
        // ลบคนเพิ่มระหว่างทำ หรือรอบนี้ไม่สำเร็จ
        if (deletedPlayers.jobs().length) schedule(failures ? Math.min(RETRY_MAX_MS, RETRY_MS * 2 ** (failures - 1)) : SOON_MS);
    }

    /** เปิดเครื่อง: งานค้างทำต่อ · แถวของบัญชีที่ลบแล้วแต่โผล่กลับมา (เช่นเพิ่งกู้ข้อมูลเก่า) ลบอีกครั้ง */
    async function resume() {
        const back = [...new Set([...playerManager.getAllPlayers(), ...statsManager.getAllStats()].map(row => row.playerId))].filter(deletedPlayers.isDeleted);
        if (back.length) {
            await deletedPlayers.mark(peopleOf(back)).catch(error => {
                console.error('[erase] will try again:', error.message);
                setTimeout(resume, RETRY_MS).unref(); // งานที่ค้างอยู่ก่อนแล้วทำต่อได้เลย ไม่ต้องรอ
            });
        }
        const people = deletedPlayers.jobs();
        if (!people.length) return;
        // ชื่อต้องไม่โผล่บนหน้าเว็บระหว่างรอ · แถวในฐานข้อมูลให้งานเบื้องหลังตรวจอีกที
        const ids = people.map(person => person.playerId);
        await Promise.allSettled([dropAccounts(ids), ...forgetOwn(ids, anonymiserFor(people)).map(([, count]) => count)]);
        schedule(SOON_MS);
    }

    return { erase, resume };
};

/**
 * ใครเป็นเซิร์ฟเวอร์หลัก: ตอน deploy ตัวเก่ากับตัวใหม่เปิดซ้อนกัน แต่ดูแลข้อมูลได้ทีละตัว
 *
 * แถวเดียวในฐานข้อมูล (serverleases / main) บอกว่าใครถือหน้าที่อยู่ · ใช้นาฬิกาของฐานข้อมูลเท่านั้น
 * - ผู้ถือต่ออายุทุก 3 วินาที · เซฟครบแล้วค่อยส่งต่อ (release) ตัวที่รออยู่รับช่วงทันที
 * - ผู้ถือเงียบเกิน 12 วินาที = ตายไปแล้ว ตัวที่รออยู่รับช่วงได้ (นับเฉพาะตอนที่ฐานข้อมูลตอบเราต่อเนื่อง
 *   ฐานข้อมูลเพิ่งกลับมา = ให้ผู้ถือต่ออายุก่อน เขามีของที่ยังไม่ได้เซฟ)
 * - ผู้ถือที่ต่ออายุไม่ได้ 6 วินาทีหยุดเขียนเอง + การเขียนหนึ่งครั้งใช้ไม่เกิน 6 วินาที → ของเก่าไม่มีทางลงหลังตัวใหม่รับช่วงแล้ว
 * - ไม่ได้ถือหน้าที่ = ทุกการเขียนผ่าน mongoose ถูกปฏิเสธที่ guardWrites
 * - ฐานข้อมูลที่เว็บจริงเคยใช้ (NODE_ENV=production) เครื่องอื่นรับช่วงไม่ได้เลย: เปิดแล้วบอกเหตุผลและปิดตัว
 * โหมดไฟล์ สคริปต์ และเทส ไม่ใช้ระบบนี้ เขียนได้ตามปกติ (ดู docs/start-stop-and-saving.md)
 */

'use strict';

const os = require('os');
const { randomUUID } = require('crypto');
const mongoose = require('mongoose');
const { WRITE_LIMIT_MS } = require('./saveQueue');

const LEASE_MS = 2 * WRITE_LIMIT_MS;
const BEAT_MS = LEASE_MS / 4;
const FRESH_MS = LEASE_MS - WRITE_LIMIT_MS; // ต่ออายุครั้งล่าสุดนานกว่านี้ = หยุดเขียน
const WATCH_MS = LEASE_MS / 2; // ฐานข้อมูลต้องตอบเราต่อเนื่องนานเท่านี้ก่อน จึงเชื่อว่าผู้ถือหายไปจริง
const SAME_HOST_MS = LEASE_MS * 0.4; // container เดิมเปิดใหม่หลังล้ม: ตัวก่อนหน้าคือเราเอง ขาดต่ออายุรอบเดียวก็พอ
const ASK_MS = Math.round(LEASE_MS / 5); // ถามฐานข้อมูลหนึ่งครั้งนานแค่ไหน
const AGAIN_MS = LEASE_MS / 48;
const LOOK_MS = 500;
const LOG_EVERY_MS = 60000;

const KEY = 'main';
const ME = randomUUID();
const HOST = process.env.SERVER_LEASE_HOST || os.hostname();
const LIVE = process.env.NODE_ENV === 'production';

// unused = ไม่ใช้ระบบนี้ · waiting = ยังไม่ได้รับหน้าที่ · held = ถืออยู่ · gone = ส่งต่อหรือเสียหน้าที่ไปแล้ว
let state = 'unused';
let build = '';
let mayUseLive = LIVE;
let whenLost = () => {};
let confirmed = null; // เวลาที่ส่งคำขอต่ออายุครั้งล่าสุดที่สำเร็จ
let asking = null;
let answersSince = null; // ฐานข้อมูลตอบเราต่อเนื่องตั้งแต่เมื่อไร
let timer = null;
let saidAt = -Infinity;

const pause = ms => new Promise(resolve => setTimeout(resolve, ms));
const leases = () => mongoose.connection.db.collection('serverleases');
// สองนาฬิกา: performance ไม่กระโดดเมื่อปรับเวลา · Date ยังเดินตอนเครื่องหลับ
const moment = () => ({ steady: performance.now(), wall: Date.now() });
const since = at => Math.max(performance.now() - at.steady, Date.now() - at.wall);

/** false = ห้ามเขียนฐานข้อมูลตอนนี้ */
function canWrite() {
    return state === 'unused' || (state === 'held' && since(confirmed) < FRESH_MS);
}

function check() {
    if (canWrite()) return;
    throw new Error(state === 'held' ? 'ติดต่อฐานข้อมูลไม่ได้ หยุดเขียนไว้ก่อน' : 'ไม่ใช่เซิร์ฟเวอร์หลัก จึงไม่เขียนฐานข้อมูล');
}

/** เรียกก่อนสร้าง model ตัวแรก (managers/models.js): ทุกการเขียนของทุก model ผ่านด่านนี้ */
function guardWrites() {
    mongoose.plugin(schema => {
        schema.pre(['updateOne', 'updateMany', 'replaceOne', 'findOneAndUpdate', 'findOneAndReplace', 'findOneAndDelete', 'deleteOne', 'deleteMany'], { document: false, query: true }, check);
        schema.pre(['bulkWrite', 'insertMany', 'save'], check);
    });
}

/** ใช้ระบบนี้ (มี MONGO_URL): จากบรรทัดนี้ห้ามเขียนจนกว่าจะได้รับหน้าที่ · script = คนสั่งเอง ทำกับฐานข้อมูลของเว็บจริงได้ */
function begin(options = {}) {
    state = 'waiting';
    build = String(options.build || '');
    mayUseLive = LIVE || Boolean(options.script);
    whenLost = options.whenLost || whenLost;
}

async function ask() {
    const sentAt = moment();
    // มีแถวไว้ก่อนเสมอ (upsert ใช้ร่วมกับ $expr ไม่ได้)
    await leases().updateOne({ _id: KEY }, { $setOnInsert: { releasedAt: new Date(0) } }, { upsert: true, timeoutMS: ASK_MS });
    if (!mayUseLive && (await leases().findOne({ _id: KEY }, { timeoutMS: ASK_MS })).live) {
        state = 'gone';
        console.error('[lease] ฐานข้อมูลนี้เป็นของเว็บจริง เครื่องที่ไม่ใช่ production ใช้ไม่ได้ — ตั้ง MONGO_URL เป็นฐานข้อมูลของตัวเอง (ถ้าเป็นสำเนาไว้ทดสอบ ลบแถวใน serverleases ก่อน)');
        whenLost();
        return false;
    }
    const age = { $subtract: ['$$NOW', { $ifNull: ['$heartbeatAt', new Date(0)] }] };
    const silent = answersSince && since(answersSince) > WATCH_MS ? LEASE_MS : Infinity;
    const before = await leases().findOneAndUpdate(
        { _id: KEY, ...(mayUseLive ? {} : { live: { $ne: true } }), $expr: { $or: [
            { $eq: ['$ownerId', ME] }, // ได้ไปแล้วแต่ไม่ได้รับคำตอบ
            { $ne: [{ $ifNull: ['$releasedAt', null] }, null] },
            { $gt: [age, { $cond: [{ $eq: ['$host', { $literal: HOST }] }, SAME_HOST_MS, silent] }] }
        ] } },
        [{ $set: { ownerId: ME, host: { $literal: HOST }, build: { $literal: build }, live: { $or: [LIVE, '$live'] }, takenAt: '$$NOW', heartbeatAt: '$$NOW', releasedAt: null } }],
        { returnDocument: 'before', timeoutMS: ASK_MS }
    );
    if (!before) {
        answersSince = answersSince || sentAt;
        return false;
    }
    if (state !== 'waiting') return true; // กำลังปิดตัว: release() จัดการต่อ
    state = 'held';
    confirmed = sentAt;
    beatIn(BEAT_MS);
    if (!before.heartbeatAt) console.log('[lease] เป็นเซิร์ฟเวอร์หลัก (ไม่มีตัวก่อนหน้า)');
    else if (before.releasedAt) console.log(`[lease] เป็นเซิร์ฟเวอร์หลัก ต่อจาก ${before.host} ที่เซฟครบแล้ว`);
    else if (before.ownerId !== ME) console.error(`[lease] เป็นเซิร์ฟเวอร์หลัก ต่อจาก ${before.host} ที่เงียบไปโดยไม่ได้ส่งต่อ — ใช้ข้อมูลล่าสุดที่มีในฐานข้อมูล`);
    return true;
}

/** ขอรับหน้าที่หนึ่งครั้ง: true = ได้ · false = มีตัวอื่นถืออยู่ · ฐานข้อมูลมีปัญหา = throw (ไม่ใช่ "ไม่มีใครถือ") */
function take() {
    asking = ask()
        .catch(error => { answersSince = null; throw error; })
        .finally(() => { asking = null; });
    return asking;
}

/** รอจนได้รับหน้าที่ (สั่งปิดระหว่างรอ = ไม่จบ) */
async function waitForTurn() {
    for (;;) {
        try {
            const mine = await take();
            if (state === 'gone') return new Promise(() => {});
            if (mine) return undefined;
        } catch (error) {
            complain(`ถามฐานข้อมูลไม่ได้ว่าใครเป็นเซิร์ฟเวอร์หลัก (รอต่อ): ${error.message}`);
        }
        await pause(LOOK_MS);
    }
}

/** ใครถือหน้าที่อยู่ (ไว้ให้คนอ่านในบันทึก) */
async function holder() {
    const row = await leases().findOne({ _id: KEY }, { timeoutMS: ASK_MS }).catch(() => null);
    return row && row.host ? `${row.host} (build ${row.build || '-'})` : 'ไม่ทราบชื่อ';
}

function complain(message) {
    if (performance.now() - saidAt < LOG_EVERY_MS) return;
    saidAt = performance.now();
    console.error(`[lease] ${message}`);
}

function beatIn(ms) {
    clearTimeout(timer);
    timer = setTimeout(beat, ms);
}

async function beat() {
    const sentAt = moment();
    let result;
    try {
        result = await leases().updateOne({ _id: KEY, ownerId: ME, releasedAt: null }, { $currentDate: { heartbeatAt: true } }, { timeoutMS: ASK_MS });
    } catch (error) {
        if (state !== 'held') return;
        complain(`ต่ออายุไม่สำเร็จ (ลองใหม่เรื่อยๆ): ${error.message}`);
        beatIn(AGAIN_MS);
        return;
    }
    if (state !== 'held') return;
    if (!result.matchedCount) {
        state = 'gone';
        console.error('[lease] เซิร์ฟเวอร์อื่นรับช่วงไปแล้ว — หยุดเขียนทันทีและปิดตัวเอง (Docker จะเปิดใหม่ให้มารอเป็นตัวสำรอง)');
        whenLost();
        return;
    }
    confirmed = sentAt;
    beatIn(Math.max(0, BEAT_MS - since(sentAt)));
}

/** ส่งต่อหน้าที่ (เซฟครบแล้ว): จากบรรทัดนี้เขียนอะไรไม่ได้อีก · true = ตัวถัดไปรับช่วงได้ทันที */
async function release(ms = 1000) {
    if (state === 'unused') return true;
    state = 'gone';
    clearTimeout(timer);
    try {
        // เพิ่งขอไปยังไม่รู้ผล: รอให้รู้ก่อน ไม่งั้นอาจได้หน้าที่หลังจากที่เราปิดตัวไปแล้ว
        if (asking) await Promise.race([asking, pause(ms)]).catch(() => {});
        if (!mongoose.connection.db) return false;
        await leases().updateOne({ _id: KEY, ownerId: ME }, { $currentDate: { releasedAt: true } }, { timeoutMS: ms });
        return true;
    } catch (error) {
        console.error(`[lease] ส่งต่อหน้าที่ไม่สำเร็จ (ตัวถัดไปรับช่วงเองใน ${LEASE_MS / 1000} วินาที): ${error.message}`);
        return false;
    }
}

module.exports = { guardWrites, begin, take, waitForTurn, holder, release, canWrite };

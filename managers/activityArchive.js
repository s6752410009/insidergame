'use strict';
const fs = require('node:fs'),
    path = require('node:path'),
    crypto = require('node:crypto');
const { buildReport, period } = require('./activityReport');
const { profileFields } = require('./activityIdentity');
const { toMongo, matcher } = require('./activityFilter');
const plays = require('./activityPlays');
const { DELETED_NAME } = require('./deletedPlayers');
const {
    createActivityDaily,
    VERSION,
    dayOf,
    gameKey,
    debugEntry,
} = require('./activityDaily');
const { reportSave, RETRY_LATER_MS } = require('./saveQueue');
const TRIM_BATCH = 200;
const RECOUNT_BATCH = 1000;
const START_OR_END = ['game_start', 'game_end', 'round_end'];
// รายการย่อยที่ลบได้: นับเข้ายอดแล้ว ไม่ใช่เริ่ม/จบเกม และไม่ใช่แถวที่บอกว่าเกมไหนเป็นเกมทดสอบ
const SMALL = {
    dailyVersion: VERSION,
    'entry.meta.event': { $nin: plays.PLAY_EVENTS },
    $and: [{ $or: [{ debug: { $ne: true } }, { gameKey: null }] }],
};
const fields = [
    'event',
    'kind',
    'playerId',
    'playerName',
    'actorId',
    'actorName',
    'participantIds',
    'players',
    'gameId',
    'resultId',
    'debugUsed',
    'debug',
    'bot',
    'isBot',
    'humans',
    'bots',
];
function project(log, resolvePlayer) {
    if (!log || !log.id || !Number.isFinite(Date.parse(log.timestamp)))
        return null;
    const meta = {};
    for (const key of fields) {
        const value = log.meta?.[key];
        if (key === 'participantIds' && Array.isArray(value))
            meta[key] = value
                .filter((v) => typeof v === 'string' && v.length <= 80)
                .slice(0, 20);
        else if (['string', 'number', 'boolean'].includes(typeof value))
            meta[key] = typeof value === 'string' ? value.slice(0, 400) : value;
    }
    const ids = [
        meta.playerId,
        meta.actorId,
        ...(Array.isArray(meta.participantIds) ? meta.participantIds : []),
    ]
        .filter((v) => typeof v === 'string' && v.length <= 80)
        .slice(0, 22);
    const names = {};
    for (const id of ids) {
        const player = resolvePlayer?.(id);
        const name = player?.playerName || log.meta?.participantNames?.[id];
        if (typeof name === 'string') names[id] = name.slice(0, 160);
    }
    if (Object.keys(names).length) meta.participantNames = names;
    return {
        id: String(log.id).slice(0, 160),
        timestamp: new Date(log.timestamp).toISOString(),
        category: log.category,
        type: log.type,
        roomId: log.roomId || null,
        roomName: String(log.roomName || '').slice(0, 160),
        gameMode: log.gameMode || null,
        gameModeLabel: String(log.gameModeLabel || '').slice(0, 160),
        message: String(log.message || '').slice(0, 1000),
        bot: log.bot === true,
        meta,
    };
}
function keyOf(entry) {
    const resultId =
        typeof entry.meta?.resultId === 'string'
            ? entry.meta.resultId.trim()
            : '';
    const hasResult =
        resultId &&
        resultId.length <= 80 &&
        !/^(?:null|undefined|unknown|none|0)$/i.test(resultId);
    return ['game_end', 'round_end'].includes(entry.meta?.event) && hasResult
        ? 'result:' +
              crypto
                  .createHash('sha256')
                  .update(
                      JSON.stringify([entry.roomId, entry.gameMode, resultId]),
                  )
                  .digest('hex')
        : 'log:' + entry.id;
}
function createActivityArchive(options = {}) {
    const file =
        options.file ||
        require('./dataPaths').dataFile('activityArchive.ndjson');
    let Model = options.model || null,
        usingDatabase = false,
        ready = false,
        unavailable = null,
        importing = false,
        timer = null,
        pending = new Map(),
        flushing = null;
    const memory = new Map(),
        cache = new Map(),
        inflight = new Map();
    let firstAt = null;
    const now = options.now || Date.now;
    const dailyFlags = new Map();
    let daily = null,
        dailyTask = null,
        dailyQueued = null, // ต่อคิวไว้แล้วแต่ยังไม่เริ่ม ใครขอเพิ่มใช้งานเดียวกัน
        dailyTimer = null,
        unsummed = true, // มีแถวที่ยังไม่ถูกบวกเข้ายอดรายวันไหม
        summedOnce = false, // ตั้งแต่เปิดเซิร์ฟเวอร์ เคยบวกยอดครบสักรอบหรือยัง
        behind = false; // บวกยอดครั้งล่าสุดไม่สำเร็จ ยอดที่มีอยู่จึงเก่ากว่าความจริง
    const envelope = (key, entry) => ({
        _id: key,
        at: new Date(entry.timestamp),
        entry,
        dailyVersion: 0,
        dailyRebuild: !!gameKey(entry) && debugEntry(entry),
        debug: debugEntry(entry),
        gameKey: gameKey(entry),
    });
    const bounds = (day) => {
        const start = Date.parse(day + 'T00:00:00+07:00');
        return { $gte: new Date(start), $lt: new Date(start + 86400000) };
    };
    // วันก่อน completeFrom ลบรายการย่อยไปแล้ว ยอดไม่คิดใหม่อีก
    const closedAt = () => new Date(plays.startOfDay(daily.completeFrom()));
    const records = () =>
        [...memory].map(([key, entry]) => ({
            ...envelope(key, entry),
            dailyVersion: dailyFlags.has(key) ? 0 : VERSION,
            dailyRebuild: dailyFlags.get(key) === true,
        }));
    const source = {
        async prepareDebug() {
            if (usingDatabase) {
                const dirty = await Model.distinct('gameKey', {
                    dailyVersion: 0,
                    debug: true,
                    gameKey: { $ne: null },
                });
                if (dirty.length)
                    await Model.updateMany(
                        {
                            gameKey: { $in: dirty },
                            ...(daily.completeFrom() && {
                                at: { $gte: closedAt() },
                            }),
                        },
                        { $set: { dailyVersion: 0, dailyRebuild: true } },
                    );
                return new Set(
                    await Model.distinct('gameKey', {
                        debug: true,
                        gameKey: { $ne: null },
                    }),
                );
            }
            const values = records(),
                dirty = new Set(
                    values
                        .filter(
                            (record) =>
                                record.dailyVersion === 0 &&
                                record.debug &&
                                record.gameKey,
                        )
                        .map((record) => record.gameKey),
                );
            for (const record of values)
                if (dirty.has(record.gameKey)) dailyFlags.set(record._id, true);
            return new Set(
                values
                    .filter((record) => record.debug && record.gameKey)
                    .map((record) => record.gameKey),
            );
        },
        async pending(limit, at) {
            if (usingDatabase)
                return Model.find({
                    dailyVersion: 0,
                    at: { $lte: new Date(at) },
                })
                    .sort({ at: -1, 'entry.id': -1 })
                    .limit(limit)
                    .lean();
            return records()
                .filter(
                    (record) => record.dailyVersion === 0 && record.at <= at,
                )
                .sort(
                    (a, b) =>
                        b.entry.timestamp.localeCompare(a.entry.timestamp) ||
                        b.entry.id.localeCompare(a.entry.id),
                )
                .slice(0, limit);
        },
        async ack(ids) {
            for (let i = 0; i < ids.length; i += 500) {
                const chunk = ids.slice(i, i + 500);
                if (usingDatabase)
                    await Model.updateMany(
                        { _id: { $in: chunk } },
                        {
                            $set: {
                                dailyVersion: VERSION,
                                dailyRebuild: false,
                            },
                        },
                    );
                else chunk.forEach((id) => dailyFlags.delete(id));
            }
        },
        async *bucket(day, mode, at) {
            if (usingDatabase) {
                const cursor = Model.find({
                    at: { ...bounds(day), $lte: new Date(at) },
                    'entry.gameMode': mode || null,
                })
                    .sort({ at: -1, 'entry.id': -1 })
                    .lean()
                    .cursor({ batchSize: 500 });
                try {
                    for await (const record of cursor) yield record;
                } finally {
                    await cursor.close();
                }
            } else
                for (const record of records()
                    .filter(
                        (record) =>
                            dayOf(record.at) === day &&
                            (record.entry.gameMode || '') === mode &&
                            record.at <= at,
                    )
                    .sort(
                        (a, b) =>
                            b.entry.timestamp.localeCompare(
                                a.entry.timestamp,
                            ) || b.entry.id.localeCompare(a.entry.id),
                    ))
                    yield record;
        },
        /** จำนวนแถวที่มีอยู่จริงของวันนั้น แยกตามเกม */
        async sizes(day) {
            const sizes = new Map();
            const cursor = Model.find(
                { at: bounds(day) },
                { 'entry.gameMode': 1 },
            )
                .lean()
                .cursor({ batchSize: 500 });
            try {
                for await (const { entry } of cursor) {
                    const mode = entry.gameMode || '';
                    sizes.set(mode, (sizes.get(mode) || 0) + 1);
                }
            } finally {
                await cursor.close();
            }
            return sizes;
        },
        async page(range, filter, offset, limit) {
            if (range.to < range.from) return [];
            if (usingDatabase)
                return Model.find(within(range, filter), { entry: 1, _id: 0 })
                    .sort({ at: -1, 'entry.id': -1 })
                    .skip(offset)
                    .limit(limit)
                    .lean();
            return stored(range, filter)
                .slice(offset, offset + limit)
                .map((entry) => ({ entry }));
        },
        async count(range, filter) {
            if (range.to < range.from) return 0;
            return usingDatabase
                ? Model.countDocuments(within(range, filter))
                : stored(range, filter).length;
        },
    };
    const within = (range, filter) => ({
        at: { $gte: new Date(range.from), $lte: new Date(range.to) },
        ...toMongo(filter),
    });
    // ไม่มีฐานข้อมูล: คัดจากไฟล์ที่โหลดไว้ในหน่วยความจำ ใหม่ → เก่า
    function stored(range, filter) {
        const wanted = matcher(filter);
        return [...memory.values()]
            .filter((entry) => {
                const at = Date.parse(entry.timestamp);
                return at >= range.from && at <= range.to && wanted(entry);
            })
            .sort(
                (a, b) =>
                    b.timestamp.localeCompare(a.timestamp) ||
                    b.id.localeCompare(a.id),
            );
    }
    // แก้หรือลบทุกแถวที่ตรงเงื่อนไข ทีละชุด: การเขียนแต่ละครั้งสั้น ไม่ว่าประวัติจะยาวแค่ไหน
    // write ต้องทำให้แถวนั้นไม่ตรงเงื่อนไขอีก
    async function inBatches(filter, size, write) {
        for (;;) {
            const rows = await Model.find(filter, { _id: 1 })
                .limit(size)
                .lean();
            if (!rows.length) return;
            await write({
                ...filter,
                _id: { $in: rows.map((row) => row._id) },
            });
        }
    }
    // ทุกอย่างที่เขียนยอดรายวันต้องต่อคิวเดียวกัน
    function inDailyQueue(work) {
        const job = (dailyTask || Promise.resolve()).catch(() => {}).then(work);
        dailyTask = job;
        return job.finally(() => {
            if (dailyTask === job) dailyTask = null;
        });
    }
    function dailyJob() {
        if (dailyQueued) return dailyQueued;
        const job = (dailyTask || Promise.resolve())
            .catch(() => {})
            .then(async () => {
                dailyQueued = null;
                unsummed = false;
                try {
                    await daily.refresh(now());
                    summedOnce = true;
                    behind = false;
                } catch (error) {
                    unsummed = behind = true;
                    throw error;
                }
            });
        dailyTask = dailyQueued = job;
        return job.finally(() => {
            if (dailyTask === job) dailyTask = null;
        });
    }
    function scheduleDaily() {
        if (options.dailyRefreshMs === 0 || importing || !daily || dailyTimer)
            return;
        dailyTimer = setTimeout(() => {
            dailyTimer = null;
            dailyJob().catch(() => {});
        }, 2000);
        dailyTimer.unref?.();
    }

    function add(raw) {
        const entry = project(raw, options.resolvePlayer);
        if (!entry) return;
        // รายการย่อยของวันที่ลบไปแล้ว (เช่นอ่าน log เก่ากลับเข้ามา) อยู่ในยอดแล้ว ไม่รับซ้ำ
        if (
            daily?.isClosed(dayOf(entry.timestamp)) &&
            !plays.PLAY_EVENTS.includes(entry.meta.event)
        )
            return;
        const key = keyOf(entry);
        if (!usingDatabase && memory.has(key)) return;
        if (!firstAt || entry.timestamp < firstAt) firstAt = entry.timestamp;
        if (!usingDatabase) {
            memory.set(key, entry);
            dailyFlags.set(key, false);
        }
        pending.set(key, entry);
        if (ready) flushSoon(500);
    }
    function flushSoon(ms) {
        if (timer) return;
        timer = setTimeout(() => {
            timer = null;
            flush().catch(() => {});
        }, ms);
        timer.unref?.();
    }
    async function flush() {
        if (flushing) {
            await flushing;
            return pending.size ? flush() : undefined;
        }
        if (!pending.size || !ready) return;
        if (timer) {
            clearTimeout(timer);
            timer = null;
        }
        const batch = [...pending];
        pending.clear();
        flushing = (async () => {
            if (usingDatabase) {
                await Model.bulkWrite(
                    batch.map(([key, entry]) => ({
                        updateOne: {
                            filter: { _id: key },
                            update: {
                                $setOnInsert: {
                                    ...envelope(key, entry),
                                },
                            },
                            upsert: true,
                        },
                    })),
                    { ordered: false },
                );
            } else {
                await fs.promises.mkdir(path.dirname(file), {
                    recursive: true,
                });
                await fs.promises.appendFile(
                    file,
                    batch
                        .map(([key, entry]) => JSON.stringify({ key, entry }))
                        .join('\n') + '\n',
                );
            }
        })();
        try {
            await flushing;
            unavailable = null;
            if (usingDatabase) reportSave('activity', null);
            unsummed = true;
            scheduleDaily();
        } catch (error) {
            for (const [key, entry] of batch)
                if (!pending.has(key)) pending.set(key, entry);
            unavailable = 'Activity archive write unavailable';
            if (usingDatabase) {
                reportSave('activity', error);
                flushSoon(RETRY_LATER_MS); // ไม่ต้องรอให้มีเหตุการณ์ใหม่
            }
            throw error;
        } finally {
            flushing = null;
        }
    }
    async function init() {
        usingDatabase =
            options.useDatabase !== undefined
                ? options.useDatabase
                : require('./database').isDBConnected();
        if (usingDatabase) {
            Model = Model || require('./models').ActivityArchive;
            await Model.init();
            const oldest = await Model.findOne({}, { at: 1 })
                .sort({ at: 1 })
                .lean();
            if (oldest) firstAt = new Date(oldest.at).toISOString();
        } else if (fs.existsSync(file)) {
            const readline = require('node:readline');
            for await (const line of readline.createInterface({
                input: fs.createReadStream(file),
                crlfDelay: Infinity,
            })) {
                if (!line.trim()) continue;
                let stored;
                try {
                    stored = JSON.parse(line);
                } catch (error) {
                    throw new Error(
                        'Activity archive contains an unreadable record',
                    );
                }
                const entry = project(stored.entry, options.resolvePlayer);
                if (entry) {
                    memory.set(stored.key || keyOf(entry), entry);
                    if (!firstAt || entry.timestamp < firstAt)
                        firstAt = entry.timestamp;
                }
            }
        }
        if (usingDatabase) {
            // Migrate envelopes once; raw entries stay unchanged and remain the repair source.
            const cursor = Model.find(
                { dailyVersion: { $exists: false } },
                { entry: 1 },
            )
                .lean()
                .cursor({ batchSize: 500 });
            let batch = [];
            try {
                for await (const record of cursor) {
                    const { _id, at, entry, ...metadata } = envelope(
                        record._id,
                        record.entry,
                    );
                    batch.push({
                        updateOne: {
                            filter: { _id: record._id },
                            update: { $set: metadata },
                        },
                    });
                    if (batch.length === 500) {
                        await Model.bulkWrite(batch, { ordered: false });
                        batch = [];
                    }
                }
                if (batch.length)
                    await Model.bulkWrite(batch, { ordered: false });
            } finally {
                await cursor.close();
            }
        }
        daily = createActivityDaily({
            source,
            model: usingDatabase
                ? options.dailyModel || require('./models').ActivityDaily
                : null,
            file: options.dailyFile || file + '.daily.json',
        });
        await daily.init(now());
        if (!usingDatabase && daily.loadedCount() !== memory.size) {
            await daily.resetFile();
            for (const key of memory.keys()) dailyFlags.set(key, false);
        }
        if (usingDatabase) {
            // VERSION ใหม่: นับทุกแถวใหม่ ยกเว้นวันที่ลบรายการย่อยไปแล้ว ใช้ยอดเดิมต่อ
            const older = { dailyVersion: { $nin: [0, VERSION] } },
                mark = (filter, dailyVersion) =>
                    inBatches(filter, RECOUNT_BATCH, (rows) =>
                        Model.updateMany(rows, { $set: { dailyVersion } }),
                    );
            if (daily.completeFrom())
                await mark({ ...older, at: { $lt: closedAt() } }, VERSION);
            await mark(older, 0);
        }
        // แถวแรกสุดอาจถูกลบไปแล้ว แต่ยอดของวันนั้นยังอยู่
        const oldest = daily.oldestAt();
        if (oldest && (!firstAt || oldest < firstAt)) firstAt = oldest;
        ready = true;
        await flush();
        // ให้ "ทีละรอบ" เร็วคงที่แม้ประวัติยาวเป็นปี (แถวเริ่ม/จบมีราว 7% ของทั้งหมด)
        // สร้างไม่สำเร็จก็ยังใช้งานได้ตามปกติ แค่ไม่ได้ตัวช่วย
        if (usingDatabase)
            Model.collection
                ?.createIndex(
                    { at: -1 },
                    {
                        name: 'plays_at',
                        partialFilterExpression: {
                            'entry.meta.event': { $in: plays.PLAY_EVENTS },
                        },
                    },
                )
                .catch((error) =>
                    console.warn('[activity archive] plays index:', error.message),
                );
        return {
            source: usingDatabase ? 'mongo-archive' : 'file-archive',
            firstAt,
        };
    }
    // เปิดเซิร์ฟเวอร์ใหม่ทุกครั้ง log 7 วันเกือบทั้งหมดอยู่ในประวัติแล้ว
    // ถามก่อนว่ามีอะไรอยู่ เขียนเฉพาะที่ขาด (เดิมเขียนซ้ำทั้งหมื่นกว่าแถว หน้าแอดมินรอราว 1 นาที)
    async function importBatch() {
        if (usingDatabase && pending.size) {
            const known = await Model.find(
                { _id: { $in: [...pending.keys()] } },
                { _id: 1 },
            ).lean();
            for (const record of known) pending.delete(record._id);
        }
        await flush();
    }
    async function importLogs(store) {
        importing = true;
        const probe = async () => {
            const source =
                typeof store.query === 'function'
                    ? (await store.query({ limit: 1 })).source
                    : null;
            if (source === 'memory-fallback')
                throw new Error('Full activity source unavailable');
            return source;
        };
        const before = await probe();
        let count = 0;
        for await (const entry of store.exportEntries(
            { requirePersistentSource: true },
            Number.MAX_SAFE_INTEGER,
        )) {
            add(entry);
            if (++count % 500 === 0) await importBatch();
        }
        const after = await probe();
        if (before && after && before !== after)
            throw new Error('Activity source changed during import');
        await importBatch();
        await dailyJob();
        cache.clear();
        importing = false;
        return count;
    }
    // รายการของคนเดียว — ฐานข้อมูลคัดมาให้แล้ว ไม่ต้องลากของทุกคนออกมา
    async function* streamPlayer(range) {
        const filter = { playerId: range.query.playerId };
        if (usingDatabase) {
            const cursor = Model.find(within(range, filter), {
                entry: 1,
                _id: 0,
            })
                .sort({ at: -1, 'entry.id': -1 })
                .lean()
                .cursor({ batchSize: 500 });
            try {
                for await (const record of cursor) yield record.entry;
            } finally {
                await cursor.close();
            }
        } else yield* stored(range, filter);
    }
    // fresh = รอให้ทุกอย่างที่เพิ่งเกิดถูกนับก่อน (ปุ่มรีเฟรช) รวมของที่เซิร์ฟเวอร์ตัวเก่าเพิ่งเขียนตอน deploy
    // ปกติไม่รอ: ยอดรายวันถูกบวกเพิ่มเบื้องหลังภายใน 2-3 วินาทีอยู่แล้ว
    // บวกไม่สำเร็จ = ไม่ตอบ ดีกว่าให้ยอดเก่าดูเหมือนยอดปัจจุบัน
    async function settle(fresh) {
        if (!ready || importing)
            throw new Error('Activity archive is not ready');
        if (fresh || behind || !summedOnce || options.dailyRefreshMs === 0) {
            await flush();
            if (fresh || unsummed) await dailyJob();
            else if (dailyTask) await dailyTask;
        } else if (pending.size) flush().catch(() => {});
        else if (unsummed) scheduleDaily();
        if (unavailable) throw new Error(unavailable);
        const synced = daily.syncRecent(now(), fresh);
        if (fresh) await synced;
    }
    // รูป/ชื่อปัจจุบันของผู้เล่น — ใส่ตอนส่งออกทุกครั้ง ไม่เก็บลงประวัติ
    function hydrator(context) {
        const profiles = new Map(
            (context.players || []).map((p) => [p.playerId, p]),
        );
        return (person) => {
            const profile = profiles.get(person.playerId);
            const { avatar, avatarFrame, color, avatarImage, ...rest } = person;
            return profile
                ? {
                      ...rest,
                      playerName: profile.playerName || person.playerName,
                      ...profileFields(profile),
                  }
                : rest;
        };
    }
    async function getReport(raw = {}, context = {}) {
        await settle(raw.fresh === '1');
        const range = period(raw, now(), firstAt),
            key = JSON.stringify(range.query),
            cached = cache.get(key);
        // Names/photos are public profile fields only; search always uses a fresh name map.
        let result;
        if (
            !range.query.search &&
            raw.fresh !== '1' &&
            cached &&
            now() - cached.at < 15000
        )
            result = cached.result;
        else {
            if (!inflight.has(key))
                inflight.set(
                    key,
                    (async () => {
                        const reportContext = {
                            now: now(),
                            firstAt,
                            source: usingDatabase
                                ? 'mongo-archive'
                                : 'file-archive',
                            players: context.players || [],
                            debugGames: daily.debugGames(),
                        };
                        if (!range.query.playerId)
                            return daily.report(raw, reportContext);
                        const report = await buildReport(
                            streamPlayer(range),
                            raw,
                            reportContext,
                        );
                        report.modes = daily.modes(range);
                        return report;
                    })()
                        .then((value) => {
                            cache.set(key, { at: now(), result: value });
                            while (cache.size > 16)
                                cache.delete(cache.keys().next().value);
                            return value;
                        })
                        .finally(() => inflight.delete(key)),
                );
            result = await inflight.get(key);
        }
        // Return independent DTOs and apply current profile preferences on every read.
        const copy = JSON.parse(JSON.stringify(result)),
            hydrate = hydrator(context);
        // รายการของช่วงนี้มีไม่ครบ: ก่อนวันนั้นเหลือแต่เริ่ม/จบเกม
        if (daily.isClosed(dayOf(range.from)))
            copy.coverage.completeFrom = daily.completeFrom();
        copy.people = copy.people.map(hydrate);
        copy.activity.rows.forEach((row) => {
            row.players = row.players.map(hydrate);
        });
        return copy;
    }

    // ===== "เกมที่เล่น" — ตอบจากยอดรายวันในหน่วยความจำ ไม่แตะฐานข้อมูล =====
    const FACES = 6, // รูปที่โชว์บนแถวเกมก่อนกดเปิด
        TOP_PEOPLE = 12,
        PEOPLE_PAGE = 300;
    function scope(raw) {
        // คนละชุดกับตัวกรองรายการบันทึก: ใช้แค่ช่วงวัน เกม และคน
        const { period: name, from, to, month, days, mode, playerId } = raw;
        return period(
            { period: name, from, to, month, days, mode, playerId },
            now(),
            firstAt,
        );
    }
    // รวมทุกวันก่อนหน้ามาด้วย ไว้แยกคนที่เล่นค้างข้ามเที่ยงคืน (อยู่ในหน่วยความจำอยู่แล้ว)
    const bucketsOf = (range) => daily.buckets(0, range.to);
    const totalsOf = (range) => plays.summarizePlays(bucketsOf(range), range);
    async function getPlays(raw = {}, context = {}) {
        await settle(raw.fresh === '1');
        const range = scope(raw),
            hydrate = hydrator(context),
            sum = totalsOf(range),
            bare = ({ modes, ...person }) => hydrate(person);
        const { playerId: me, mode } = range.query;
        // เกมที่เลือกค้างไว้แต่ช่วงนี้ไม่มีคนเล่น ยังต้องมีชื่อให้เห็น
        if (mode !== 'all' && !sum.modes.some((item) => item.mode === mode)) {
            const seen = daily
                .modes({ from: 0, to: now() })
                .find((item) => item.mode === mode);
            if (seen)
                sum.modes.push({
                    mode,
                    ...plays.splitLabel(seen.label, mode),
                    people: 0,
                    rounds: 0,
                });
        }
        return {
            generatedAt: new Date(now()).toISOString(),
            query: range.query,
            range: {
                from: plays.dayOf(range.from),
                to: plays.dayOf(Math.max(range.from, range.to)),
                today: plays.dayOf(now()),
                recordedSince: firstAt ? plays.dayOf(Date.parse(firstAt)) : null,
                days: sum.span,
            },
            totals: sum.totals,
            unit: sum.unit,
            points: sum.points,
            hours: sum.hours,
            modes: sum.modes,
            games: sum.games.map((game) => ({
                mode: game.mode,
                ...plays.splitLabel(game.label, game.mode),
                rounds: game.rounds,
                people: game.people.size,
                faces: me
                    ? []
                    : [...game.people.values()]
                          .sort(
                              (a, b) =>
                                  b.rounds - a.rounds ||
                                  b.lastAt.localeCompare(a.lastAt),
                          )
                          .slice(0, FACES)
                          .map(bare),
            })),
            people: sum.people.slice(0, TOP_PEOPLE).map((person) => ({
                ...bare(person),
                games: [...person.modes]
                    .sort((a, b) => b[1] - a[1])
                    .map(([mode]) => mode),
            })),
            person: me
                ? hydrate(
                      sum.people[0]
                          ? {
                                playerId: me,
                                playerName: sum.people[0].playerName,
                                lastAt: sum.people[0].lastAt,
                            }
                          : { playerId: me, playerName: '' },
                  )
                : null,
        };
    }
    // รายชื่อเต็มของเกมหนึ่ง (หรือทุกเกม) ในช่วงที่เลือก
    async function getPlayers(raw = {}, context = {}) {
        await settle(false);
        const range = scope({ ...raw, playerId: '' }),
            sum = totalsOf(range),
            hydrate = hydrator(context),
            offset = Math.max(0, Math.floor(Number(raw.offset) || 0));
        return {
            query: range.query,
            total: sum.people.length,
            offset,
            people: sum.people
                .slice(offset, offset + PEOPLE_PAGE)
                .map(({ modes, ...person }) => hydrate(person)),
        };
    }
    // แถวเริ่ม/จบ/หยุดของวันที่เลือก เก่า → ใหม่ · รอบที่คร่อมเที่ยงคืนต้องเห็นทั้งเริ่มและจบ
    // วันที่อยู่ห่างกันถามแยกกัน ไม่ลากทั้งปีออกมาเพื่อสองวัน
    async function playRows(days, filter) {
        const spans = [];
        for (const day of days) {
            const from = plays.startOfDay(day) - plays.FORGET_AFTER,
                to = plays.startOfDay(day) + plays.DAY + plays.FORGET_AFTER,
                later = spans.at(-1); // days เรียงใหม่ → เก่า
            if (later && to >= later.from) later.from = from;
            else spans.push({ from, to });
        }
        const wanted = { ...filter, events: plays.PLAY_EVENTS };
        const parts = await Promise.all(
            spans.map(async (span) =>
                usingDatabase
                    ? (
                          await Model.find(within(span, wanted), {
                              entry: 1,
                              _id: 0,
                          })
                              .sort({ at: 1 })
                              .limit(20000)
                              .batchSize(20000)
                              .lean()
                      ).map((record) => record.entry)
                    : stored(span, wanted),
            ),
        );
        // เวลาเดียวกันเป๊ะ (จบตา + ปิดโต๊ะ) ให้เรียงตามลำดับที่จด
        const order = (entry) => entry.timestamp + entry.id;
        return parts
            .flat()
            .sort((a, b) => (order(a) < order(b) ? -1 : 1));
    }
    // ดูคนเดียว: คนที่ออกก่อนไม่มีชื่อในบรรทัดจบ และบรรทัดหยุดไม่บอกว่าใครอยู่ จึงต้องอ่านทุกแถวของห้องที่เขาเล่น
    async function playRowsOf(playerId, days, mode) {
        const own = await playRows(days, { mode, playerId }),
            rooms = [...new Set(own.map((entry) => entry.roomId))].filter(
                Boolean,
            ),
            alone = own.filter((entry) => !entry.roomId);
        if (!rooms.length) return alone;
        // โต๊ะไพ่นับเฉพาะตาที่เขานั่งอยู่
        const sat = matcher({ playerId });
        const shared = (await playRows(days, { mode, rooms })).filter(
            (entry) => !plays.isHand(entry) || sat(entry),
        );
        return alone.concat(shared);
    }
    // ทีละรอบ ใหม่ → เก่า ครั้งละหนึ่งวันขึ้นไปจนได้ราว 40 รอบ · next = วันที่ให้ขอต่อ
    const ROUNDS_WANTED = 40,
        DAYS_AT_ONCE = 14;
    async function getRounds(raw = {}, context = {}) {
        await settle(raw.fresh === '1');
        const range = scope(raw),
            { mode, playerId } = range.query,
            before = /^\d{4}-\d{2}-\d{2}$/.test(String(raw.before || ''))
                ? raw.before
                : null;
        const days = plays
            .playDays(bucketsOf(range), range)
            .filter(({ day }) => !before || day < before);
        const picked = [];
        let expected = 0;
        for (const { day, rounds } of days) {
            picked.push(day);
            expected += rounds;
            if (expected >= ROUNDS_WANTED || picked.length >= DAYS_AT_ONCE)
                break;
        }
        const answer = { query: range.query, rounds: [], people: {}, next: null };
        if (!picked.length) return answer;
        if (days.length > picked.length) answer.next = picked.at(-1);
        const entries = playerId
            ? await playRowsOf(playerId, picked, mode)
            : await playRows(picked, { mode });
        const wanted = new Set(picked),
            tests = daily.debugGames(),
            isTest = (entry) => debugEntry(entry) || tests.has(gameKey(entry)),
            hydrate = hydrator(context),
            live = context.liveRooms || new Map();
        answer.rounds = plays
            .buildRounds(entries, isTest)
            .filter(
                (round) =>
                    wanted.has(round.day) &&
                    (!playerId || round.people.has(playerId)),
            )
            .sort((a, b) => b.at - a.at || b.id.localeCompare(a.id))
            .map((round) => {
                for (const [id, playerName] of round.people)
                    if (!answer.people[id]?.playerName)
                        answer.people[id] = hydrate({
                            playerId: id,
                            playerName,
                        });
                const playing =
                    round.latest &&
                    !round.stopped &&
                    now() - round.lastAt < plays.FORGET_AFTER &&
                    live.get(round.roomId) === round.mode &&
                    (round.state === 'open' || plays.manyHands(round.mode));
                return {
                    id: round.id,
                    mode: round.mode,
                    ...plays.splitLabel(round.label, round.mode),
                    roomId: round.roomId,
                    room: round.roomId ? round.roomName : null,
                    startAt: round.startAt && new Date(round.startAt).toISOString(),
                    endAt: round.endAt && new Date(round.endAt).toISOString(),
                    day: round.day,
                    rounds: round.rounds,
                    state: playing ? 'playing' : round.state,
                    carried: round.carried,
                    players: [...round.people.keys()],
                    bots: round.bots,
                    names: round.people.size ? '' : round.recorded.slice(0, 380),
                    result: round.result,
                    test: round.debug,
                };
            });
        return answer;
    }
    // ===== ลบบัญชี: แถวอยู่ครบ ยอดเท่าเดิม แต่ไม่มีชื่อกับรหัสของคนนั้นแล้ว (กติกาอยู่ที่ anonymise.js) =====
    async function* rowsOf(range, filter) {
        if (!usingDatabase) {
            const wanted = matcher(filter);
            for (const row of [...memory]) if (wanted(row[1])) yield row;
            return;
        }
        const cursor = Model.find(within(range, filter), { entry: 1 })
            .lean()
            .cursor({ batchSize: 500 });
        try {
            for await (const record of cursor) yield [record._id, record.entry];
        } finally {
            await cursor.close();
        }
    }
    async function rewriteFile() {
        while (flushing) await flushing.catch(() => {});
        const job = (async () => {
            const temporary = `${file}.${process.pid}.tmp`,
                lines = [];
            // แถวที่รอเขียนอยู่ flush จะต่อท้ายให้เอง
            for (const [key, entry] of memory)
                if (!pending.has(key)) lines.push(JSON.stringify({ key, entry }) + '\n');
            await fs.promises.writeFile(temporary, lines.join(''));
            await fs.promises.rename(temporary, file);
        })();
        flushing = job.catch(() => {}).finally(() => {
            flushing = null;
        });
        await job;
    }
    // เดินสองเที่ยว: เที่ยวแรกดูว่าเคยอยู่ห้องไหนวันไหนและใช้ชื่ออะไร เที่ยวหลังค่อยแก้ · คืนจำนวนแถวที่แก้
    // learnt = จดชื่อที่เพิ่งรู้ไว้ก่อนเขียนทับแถวที่บอกชื่อนั้น
    async function anonymise(tool, { pause, learnt }) {
        await flush();
        if (!firstAt) return 0;
        const spans = [];
        if (usingDatabase) {
            const last = now() + plays.DAY;
            for (let from = plays.startOfDay(plays.dayOf(Date.parse(firstAt))); from <= last; from += plays.DAY)
                spans.push({ from, to: from + plays.DAY - 1 });
        } else spans.push({ from: 0, to: 8.64e15 }); // ไฟล์: ทุกแถวอยู่ในหน่วยความจำอยู่แล้ว
        let seen = 0,
            changed = 0,
            batch = [];
        const breathe = async () => {
            if (++seen % 500 === 0) await pause();
        };
        for (const span of spans) {
            for await (const [, entry] of rowsOf(span, { who: tool.known })) {
                tool.learn(entry);
                await breathe();
            }
            await pause();
        }
        await learnt();
        const save = async () => {
            if (!batch.length) return;
            if (usingDatabase)
                await Model.bulkWrite(
                    batch.map(([key, entry]) => ({
                        updateOne: { filter: { _id: key }, update: { $set: { entry } } },
                    })),
                    { ordered: false },
                );
            else
                for (const [key, entry] of batch) {
                    memory.set(key, entry);
                    if (pending.has(key)) pending.set(key, entry);
                }
            changed += batch.length;
            batch = [];
        };
        for (const span of spans) {
            const near = { who: tool.known, rooms: tool.roomsBetween(span.from, span.to) };
            for await (const [key, entry] of rowsOf(span, { near })) {
                const next = tool.change(entry);
                if (next) batch.push([key, next]);
                if (batch.length >= 200) await save();
                await breathe();
            }
            await save();
            await pause();
        }
        if (changed && !usingDatabase) await rewriteFile();
        changed += await inDailyQueue(() =>
            daily.renamePeople(tool, DELETED_NAME),
        );
        cache.clear();
        return changed;
    }
    // ===== พื้นที่ใกล้เต็ม: ลบรายการย่อยของวันเก่าทีละวัน (เมื่อไรและกี่วัน activityTrim.js ตัดสิน) =====
    /** วันแรกที่ยังมีรายการย่อย ('' = ไม่มีฐานข้อมูล ยังไม่พร้อม หรือยังไม่มีประวัติ) */
    function firstDayToThin() {
        if (!usingDatabase || !ready || importing || !firstAt) return '';
        // วันล่าสุดที่ลบอาจดับไปกลางทาง เริ่มที่วันนั้นซ้ำ
        const from = daily.completeFrom();
        return from
            ? dayOf(plays.startOfDay(from) - plays.DAY)
            : dayOf(firstAt);
    }
    /** คืนจำนวนแถวที่ลบ · ยอดทุกหน้ากับ "ทีละรอบ" ต้องเท่าเดิม */
    async function thinDay(day, pause) {
        await inDailyQueue(async () => {
            await daily.refresh(now());
            await daily.close(day, now());
        });
        // รอบเก่ามากมีแต่ชื่อ ไม่มีรหัส: แถวเข้าห้องเป็นที่เดียวที่บอกว่าชื่อนั้นคือใคร (ลบบัญชีทีหลังต้องหาเจอ)
        const start = plays.startOfDay(day);
        const nameless = await Model.distinct('entry.roomId', {
            at: {
                $gte: new Date(start - plays.DAY),
                $lt: new Date(start + 2 * plays.DAY),
            },
            'entry.meta.event': { $in: START_OR_END },
            'entry.meta.participantIds': { $exists: false },
            'entry.meta.playerId': { $exists: false },
        });
        const small = {
            ...SMALL,
            at: bounds(day),
            $or: [
                { 'entry.category': { $ne: 'join' } },
                { 'entry.roomId': { $nin: nameless } },
            ],
        };
        let removed = 0;
        await inBatches(small, TRIM_BATCH, async (rows) => {
            removed += (await Model.deleteMany(rows)).deletedCount;
            await pause();
        });
        return removed;
    }
    function flushSyncOnExit() {
        if (usingDatabase || !ready || !pending.size) return;
        fs.mkdirSync(path.dirname(file), { recursive: true });
        fs.appendFileSync(
            file,
            [...pending]
                .map(([key, entry]) => JSON.stringify({ key, entry }))
                .join('\n') + '\n',
        );
        pending.clear();
    }
    return {
        add,
        init,
        flush,
        flushSyncOnExit,
        importLogs,
        getReport,
        getPlays,
        getPlayers,
        getRounds,
        anonymise,
        firstDayToThin,
        thinDay,
        completeFrom: () => daily?.completeFrom() || '',
        namesOf: (playerIds) => daily?.namesOf(playerIds) || new Map(),
        // เพิ่งเปิดเซิร์ฟเวอร์ ยังตรวจประวัติไม่เสร็จ (หน้าเว็บรอแล้วลองใหม่เอง)
        isStarting: () => !ready || importing,
        source: () => (usingDatabase ? 'mongo-archive' : 'file-archive'),
    };
}
module.exports = { createActivityArchive };

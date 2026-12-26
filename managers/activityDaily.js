'use strict';
const fs = require('node:fs');
const path = require('node:path');
const { buildReport, period, publicRow } = require('./activityReport');
const { DAY, startOfDay } = require('./activityPlays');
// เปลี่ยนวิธีนับ = เพิ่ม VERSION: ทุกวันที่แถวยังครบถูกนับใหม่ตอนเปิด (init ใน activityArchive.js)
const VERSION = 1;
const THINNED = 'thinned'; // แถวพิเศษใน ActivityDaily จดว่าแถวดิบอยู่ครบตั้งแต่วันไหน
const dayOf = (at) =>
    new Date(new Date(at).getTime() + 7 * 3600000).toISOString().slice(0, 10);
const gameKey = (entry) =>
    entry.meta?.gameId
        ? JSON.stringify([
              entry.roomId || null,
              entry.gameMode || '',
              entry.meta.gameId,
          ])
        : null;
const debugEntry = (entry) =>
    entry.meta?.debugUsed === true ||
    entry.meta?.debug === true ||
    /\bDEBUG\b/i.test(entry.message || '');
const idOf = (day, mode) => JSON.stringify([day, mode]);
const empty = (day, mode, label = '') => ({
    day,
    mode,
    label,
    counts: {
        starts: 0,
        ends: 0,
        uniqueHumans: 0,
        joins: 0,
        leaves: 0,
        errors: 0,
        botStarts: 0,
        testStarts: 0,
        soloEnds: 0,
    },
    people: [],
    total: 0,
    oldestAt: null,
});
function merge(target, delta) {
    for (const key of Object.keys(target.counts))
        if (key !== 'uniqueHumans')
            target.counts[key] += delta.counts[key] || 0;
    const people = new Map(
        target.people.map((person) => [person.playerId, { ...person }]),
    );
    for (const person of delta.people) {
        const previous = people.get(person.playerId);
        if (!previous) {
            people.set(person.playerId, { ...person });
            continue;
        }
        previous.events += person.events;
        previous.starts += person.starts;
        previous.ends += person.ends;
        previous.hourMask |= person.hourMask;
        previous.played ||= person.played;
        if (person.lastAt > previous.lastAt) {
            previous.lastAt = person.lastAt;
            previous.playerName = person.playerName;
        }
    }
    target.people = [...people.values()];
    target.counts.uniqueHumans = target.people.length;
    target.total += delta.total;
    if (
        delta.oldestAt &&
        (!target.oldestAt || delta.oldestAt < target.oldestAt)
    )
        target.oldestAt = delta.oldestAt;
    if (delta.label) target.label = delta.label;
    return target;
}
async function summarize(entries, day, mode, now, debugGames) {
    const report = await buildReport(
        entries,
        { period: 'month', month: day.slice(0, 7) },
        {
            now,
            firstAt: day,
            source: 'daily-build',
            debugGames,
            captureInternal: true,
        },
    );
    return {
        day,
        mode,
        label: report.modes.find((item) => item.mode === mode)?.label || mode,
        counts: report.summary,
        people: report.internalPeople,
        total: report.activity.total,
        oldestAt: report.coverage.oldestEventAt,
    };
}
// ยอดรายวันทั้งหมดอยู่ในหน่วยความจำ หน้าแอดมินจึงตอบได้ทันทีไม่ว่าจะเลือกช่วงไหน
// (ราว 1 MB ต่อ 2 เดือน) · ฐานข้อมูลยังเป็นตัวจริงตอนบวกยอดเพิ่ม
const RECENT_MS = 60000;
function createActivityDaily(options) {
    const { source, model: Model, file } = options;
    let documents = new Map(),
        loadedCount = 0,
        debugGames = new Set(),
        recentAt = 0,
        syncing = null,
        completeFrom = ''; // ก่อนวันนี้ลบรายการย่อยไปแล้ว ('' = ครบทุกวัน)
    // วันที่ลบรายการย่อยไปแล้ว: ยอดที่เก็บไว้คือของจริงชุดเดียว บวกเพิ่มได้ แต่ห้ามคิดใหม่จากแถวที่เหลือ
    const isClosed = (day) => day < completeFrom;
    async function load(filter, skip) {
        // ก้อนเดียวจบ — แบ่งทีละ 100 ต้องไป-กลับฐานข้อมูลหลายรอบ ช้ากว่าราว 4 เท่า
        const docs = await Model.find(filter, { day: 1, mode: 1, data: 1 })
            .limit(100000)
            .lean();
        for (const doc of docs)
            if (!skip?.has(doc._id))
                documents.set(doc._id, {
                    _id: doc._id,
                    day: doc.day,
                    mode: doc.mode,
                    data: doc.data,
                });
    }
    // ตอน deploy เซิร์ฟเวอร์เก่ากับใหม่ทำงานซ้อนกันครู่หนึ่ง ตัวเก่ายังเขียนยอดของวันนี้ได้
    // จึงอ่านสองวันล่าสุดซ้ำเป็นระยะ โดยไม่ให้หน้าเว็บรอ (นอกจากกดรีเฟรชเอง = must)
    function syncRecent(at, must) {
        if (!Model) return;
        if (syncing) return syncing.done;
        if (!must && Math.abs(at - recentAt) < RECENT_MS) return;
        recentAt = at;
        const written = new Set();
        syncing = { written };
        syncing.done = load(
            { version: VERSION, day: { $gte: dayOf(at - 86400000) } },
            written,
        )
            .catch(() => {})
            .finally(() => {
                syncing = null;
            });
        return syncing.done;
    }
    async function init(at) {
        if (Model) {
            await Model.init();
            const thinned = await Model.findById(THINNED).lean();
            completeFrom = thinned?.data.completeFrom || '';
            await load({
                $or: [{ version: VERSION }, { day: { $lt: completeFrom } }],
            });
            recentAt = at;
            return;
        }
        if (!fs.existsSync(file)) return;
        try {
            const stored = JSON.parse(await fs.promises.readFile(file, 'utf8'));
            if (stored.version !== VERSION || !Array.isArray(stored.documents))
                return;
            documents = new Map(
                stored.documents
                    .filter(
                        (doc) =>
                            doc.version === VERSION &&
                            doc.data &&
                            Array.isArray(doc.data.people),
                    )
                    .map((doc) => [doc._id, doc]),
            );
            loadedCount = [...documents.values()].reduce(
                (sum, doc) => sum + doc.data.total,
                0,
            );
        } catch (error) {
            documents.clear();
            loadedCount = 0;
        }
    }
    async function resetFile() {
        documents.clear();
        loadedCount = 0;
        await persistFile();
    }
    async function persistFile() {
        await fs.promises.mkdir(path.dirname(file), { recursive: true });
        const temporary = file + '.' + process.pid + '.tmp';
        await fs.promises.writeFile(
            temporary,
            JSON.stringify({
                version: VERSION,
                documents: [...documents.values()],
            }),
        );
        await fs.promises.rename(temporary, file);
    }
    async function get(day, mode) {
        return Model
            ? await Model.findById(idOf(day, mode)).lean()
            : documents.get(idOf(day, mode));
    }
    async function put(day, mode, data, checkpointIds) {
        const doc = {
            _id: idOf(day, mode),
            version: VERSION,
            day,
            mode,
            data,
            checkpointIds,
        };
        if (Model) {
            await Model.replaceOne({ _id: doc._id }, doc, { upsert: true });
            documents.set(doc._id, { _id: doc._id, day, mode, data });
            syncing?.written.add(doc._id);
        } else {
            const previous = documents.get(doc._id);
            documents.set(doc._id, doc);
            try {
                await persistFile();
            } catch (error) {
                if (previous) documents.set(doc._id, previous);
                else documents.delete(doc._id);
                throw error;
            }
        }
    }
    // คิดยอดของวันหนึ่งใหม่จากแถวจริงทั้งหมด · ids = แถวที่ยังไม่ได้ลงชื่อว่านับแล้ว
    async function recount(day, mode, now) {
        const ids = [];
        const rows = (async function* () {
            for await (const record of source.bucket(day, mode, now)) {
                if (record.dailyVersion !== VERSION) ids.push(record._id);
                yield record.entry;
            }
        })();
        const data = await summarize(rows, day, mode, now, debugGames);
        return { data, ids };
    }
    async function refresh(now) {
        debugGames = await source.prepareDebug();
        // The checkpoint is written with the counters, before source acknowledgement.
        // A crash at either step can replay acknowledgements without double counting.
        for (;;) {
            const pending = await source.pending(500, now);
            if (!pending.length) break;
            // A live write can arrive while earlier buckets are being acknowledged.
            // Discover its debug scope before acknowledging any affected source rows.
            if (
                pending.some(
                    (record) =>
                        record.debug &&
                        record.gameKey &&
                        !debugGames.has(record.gameKey),
                )
            )
                debugGames = await source.prepareDebug();
            const groups = new Map();
            for (const record of pending) {
                const day = dayOf(record.entry.timestamp),
                    mode = record.entry.gameMode || '',
                    key = idOf(day, mode);
                if (debugGames.has(record.gameKey)) record.dailyRebuild = true;
                if (isClosed(day)) record.dailyRebuild = false;
                if (!groups.has(key))
                    groups.set(key, { day, mode, records: [] });
                groups.get(key).records.push(record);
            }
            for (const { day, mode, records } of groups.values()) {
                const stored = await get(day, mode),
                    previous =
                        stored?.version === VERSION || isClosed(day)
                            ? stored
                            : null,
                    checkpoint = previous?.checkpointIds || [];
                const rebuilding = records.some(
                    (record) => record.dailyRebuild,
                );
                if (!rebuilding && checkpoint.length)
                    await source.ack(checkpoint);
                const checkpointSet = new Set(checkpoint),
                    fresh = rebuilding
                        ? records
                        : records.filter(
                              (record) => !checkpointSet.has(record._id),
                          );
                if (!fresh.length) continue;
                let data,
                    ids = [];
                if (fresh.some((record) => record.dailyRebuild)) {
                    ({ data, ids } = await recount(day, mode, now));
                } else {
                    ids = fresh.map((record) => record._id);
                    const rows = fresh
                        .map((record) => record.entry)
                        .sort(
                            (a, b) =>
                                b.timestamp.localeCompare(a.timestamp) ||
                                b.id.localeCompare(a.id),
                        );
                    data = merge(
                        previous
                            ? structuredClone(previous.data)
                            : empty(day, mode),
                        await summarize(rows, day, mode, now, debugGames),
                    );
                }
                await put(day, mode, data, ids);
                await source.ack(ids);
            }
        }
    }
    // เรียกก่อนลบรายการย่อยของวันหนึ่ง (ในคิวเดียวกับ refresh): ทุกแถวต้องอยู่ในยอดแล้ว
    // ขาด = คิดใหม่ตอนที่แถวยังครบ · จดวันไว้ก่อนลบแถวแรกเสมอ ดับกลางทางจึงไม่มีวันไหนถูกคิดจากแถวที่เหลือ
    async function close(day, now) {
        if (isClosed(day)) return;
        const docs = await Model.find(
                { version: VERSION, day },
                { mode: 1, data: 1 },
            ).lean(),
            counted = new Map(docs.map((doc) => [doc.mode, doc.data.total]));
        for (const [mode, rows] of await source.sizes(day)) {
            if ((counted.get(mode) || 0) >= rows) continue;
            const { data, ids } = await recount(day, mode, now);
            await put(day, mode, data, ids);
            await source.ack(ids);
        }
        const next = dayOf(startOfDay(day) + DAY);
        await Model.replaceOne(
            { _id: THINNED },
            { _id: THINNED, data: { completeFrom: next } },
            { upsert: true },
        );
        completeFrom = next;
    }
    function buckets(from, to) {
        const lower = dayOf(from),
            upper = dayOf(Math.max(from, to)),
            found = [];
        for (const doc of documents.values())
            if (doc.day >= lower && doc.day <= upper) found.push(doc.data);
        return found;
    }
    async function report(raw, context) {
        const window = period(raw, context.now, context.firstAt),
            q = window.query;
        const result = await buildReport([], raw, context),
            people = new Map(),
            games = new Map(),
            modes = new Map();
        const days = new Map(result.daily.map((item) => [item.date, item]));
        let total = 0,
            oldest = null;
        for (const bucket of buckets(window.from, window.to)) {
            if (window.to < window.from) continue;
            if (bucket.oldestAt && (!oldest || bucket.oldestAt < oldest))
                oldest = bucket.oldestAt;
            if (bucket.mode) modes.set(bucket.mode, bucket.label);
            if (q.mode !== 'all' && q.mode !== bucket.mode) continue;
            for (const key of Object.keys(result.summary))
                if (key !== 'uniqueHumans')
                    result.summary[key] += bucket.counts[key] || 0;
            total += bucket.total;
            const date = window.monthly
                    ? bucket.day.slice(0, 7) + '-01'
                    : bucket.day,
                day = days.get(date);
            if (day) {
                day.starts += bucket.counts.starts;
                day.ends += bucket.counts.ends;
            }
            if (bucket.mode && (bucket.counts.starts || bucket.counts.ends)) {
                let game = games.get(bucket.mode);
                if (!game) {
                    game = {
                        mode: bucket.mode,
                        label: bucket.label,
                        starts: 0,
                        ends: 0,
                        botStarts: 0,
                        humans: new Set(),
                    };
                    games.set(bucket.mode, game);
                }
                game.starts += bucket.counts.starts;
                game.ends += bucket.counts.ends;
                game.botStarts += bucket.counts.botStarts;
                bucket.people
                    .filter((person) => person.played)
                    .forEach((person) => game.humans.add(person.playerId));
            }
            for (const person of bucket.people) {
                const previous = people.get(person.playerId);
                if (!previous) people.set(person.playerId, { ...person });
                else {
                    previous.events += person.events;
                    previous.starts += person.starts;
                    previous.ends += person.ends;
                    previous.hourMask |= person.hourMask;
                    if (person.lastAt > previous.lastAt) {
                        previous.lastAt = person.lastAt;
                        previous.playerName = person.playerName;
                    }
                }
            }
        }
        result.summary.uniqueHumans = people.size;
        result.hourly = Array.from({ length: 24 }, (_, hour) => ({
            hour,
            uniqueHumans: [...people.values()].filter(
                (person) => person.hourMask & (1 << hour),
            ).length,
        }));
        result.people = [...people.values()]
            .sort(
                (a, b) =>
                    b.events - a.events ||
                    b.lastAt.localeCompare(a.lastAt) ||
                    a.playerId.localeCompare(b.playerId),
            )
            .slice(0, 20)
            .map(({ hourMask, played, ...person }) => person);
        result.games = [...games.values()]
            .map(({ humans, ...game }) => ({
                ...game,
                uniqueHumans: humans.size,
            }))
            .sort(
                (a, b) =>
                    b.starts - a.starts ||
                    b.ends - a.ends ||
                    a.mode.localeCompare(b.mode),
            );
        result.modes = [...modes]
            .map(([mode, label]) => ({ mode, label }))
            .sort((a, b) => a.mode.localeCompare(b.mode));
        const profiles = new Map(
            (context.players || []).map((person) => [person.playerId, person]),
        );
        // ยอดรวมไม่ขึ้นกับประเภท/คำค้น — ตัวกรองสองอย่างนี้ให้ฐานข้อมูลคัดเฉพาะรายการมาให้
        const feed = {
            mode: q.mode,
            kind: q.kind,
            search: q.search,
            ids: q.search ? namesLike(q.search, context.players) : [],
        };
        let page = q.page,
            records;
        // ช่วงที่ลบรายการย่อยไปแล้ว ยอดที่เก็บไว้มากกว่าแถวที่ยังเปิดดูได้
        if (
            q.kind === 'all' &&
            !q.search &&
            !isClosed(dayOf(window.from))
        ) {
            page = Math.min(page, Math.max(1, Math.ceil(total / 50)));
            records = await source.page(window, feed, (page - 1) * 50, 50);
        } else {
            [total, records] = await Promise.all([
                source.count(window, feed),
                source.page(window, feed, (page - 1) * 50, 50),
            ]);
            const last = Math.max(1, Math.ceil(total / 50));
            if (page > last) {
                page = last;
                records = await source.page(window, feed, (page - 1) * 50, 50);
            }
        }
        const pages = Math.max(1, Math.ceil(total / 50));
        result.query.page = page;
        const rows = records.map((record) => {
            const row = publicRow(record.entry, profiles);
            if (debugGames.has(gameKey(record.entry))) row.debug = true;
            return row;
        });
        result.activity = { rows, page, pages, total, pageSize: 50 };
        result.coverage.oldestEventAt = oldest;
        result.coverage.summarySource = 'daily';
        return result;
    }
    // เกมที่มีในช่วงนั้น (ใช้เติมตัวเลือก แม้กำลังดูคนเดียว)
    function modes(range) {
        const found = new Map();
        for (const bucket of buckets(range.from, range.to))
            if (bucket.mode) found.set(bucket.mode, bucket.label);
        return [...found]
            .map(([mode, label]) => ({ mode, label }))
            .sort((a, b) => a.mode.localeCompare(b.mode));
    }
    // ค้นด้วยชื่อ: หารหัสจากชื่อปัจจุบันและชื่อที่เคยบันทึกไว้ แล้วให้ฐานข้อมูลหาจากรหัส
    function namesLike(search, players) {
        const wanted = search.toLowerCase(),
            ids = new Set();
        const look = (person) => {
            if (String(person.playerName || '').toLowerCase().includes(wanted))
                ids.add(person.playerId);
        };
        (players || []).forEach(look);
        for (const doc of documents.values()) doc.data.people.forEach(look);
        return [...ids].slice(0, 2000);
    }
    // ลบบัญชี: ยอดเท่าเดิม ยังนับเป็นคนเดิมหนึ่งคน แต่ใช้รหัสแทนตัวและไม่มีชื่อ
    // ต้องเรียกในคิวเดียวกับ refresh เพราะเขียนเอกสารเดียวกัน
    async function renamePeople({ aliasOf, known }, name) {
        const isOld = ({ playerId, playerName }) => {
            const alias = aliasOf(playerId);
            return alias && (alias !== playerId || playerName !== name);
        };
        const found = (
            Model
                ? await Model.find({
                      'data.people.playerId': { $in: known },
                  }).lean()
                : [...documents.values()]
        ).filter((doc) => doc.data.people.some(isOld));
        for (const doc of found) {
            const renamed = doc.data.people.filter(isOld).map((person) => ({
                ...person,
                playerId: aliasOf(person.playerId),
                playerName: name,
            }));
            const data = merge(
                {
                    ...doc.data,
                    counts: { ...doc.data.counts },
                    people: doc.data.people.filter((person) => !isOld(person)),
                },
                { counts: {}, people: renamed, total: 0 },
            );
            if (Model) {
                await Model.updateOne(
                    { _id: doc._id },
                    {
                        $set: {
                            'data.people': data.people,
                            'data.counts': data.counts,
                        },
                    },
                );
                syncing?.written.add(doc._id);
            }
            if (documents.has(doc._id))
                documents.set(doc._id, { ...documents.get(doc._id), data });
        }
        if (!Model && found.length) await persistFile();
        return found.length;
    }
    const oldestAt = () =>
        [...documents.values()].reduce(
            (oldest, { data }) =>
                data.oldestAt && (!oldest || data.oldestAt < oldest)
                    ? data.oldestAt
                    : oldest,
            null,
        );
    // ชื่อที่คนเหล่านี้เคยใช้ในแต่ละวัน
    function namesOf(playerIds) {
        const found = new Map(playerIds.map((id) => [id, new Set()]));
        for (const doc of documents.values())
            for (const { playerId, playerName } of doc.data.people)
                if (playerName !== playerId)
                    found.get(playerId)?.add(playerName);
        return found;
    }
    return {
        init,
        refresh,
        close,
        isClosed,
        completeFrom: () => completeFrom,
        oldestAt,
        renamePeople,
        namesOf,
        report,
        modes,
        buckets,
        syncRecent,
        resetFile,
        debugGames: () => debugGames,
        loadedCount: () => loadedCount,
    };
}
module.exports = {
    createActivityDaily,
    VERSION,
    THINNED,
    dayOf,
    gameKey,
    debugEntry,
};

// Small in-memory Mongo adapter for deterministic fault injection; real Mongo is
// exercised separately by smoke-activity-daily-mongo.js against an isolated URL.
module.exports = function createTestModel(
    database = new Map(),
    onCursor = () => {},
) {
    const value = (row, key) =>
        key.split('.').reduce((part, name) => part?.[name], row);
    // ค่าที่เป็นรายการ: มีสักตัวตรงก็พอ ยกเว้น $ne/$nin ที่ต้องไม่มีเลย (เหมือน MongoDB)
    const compare = (got, want) => {
        if (Array.isArray(got)) {
            const negative =
                want && typeof want === 'object' && ('$ne' in want || '$nin' in want);
            return negative
                ? got.every((item) => compare(item, want))
                : got.some((item) => compare(item, want));
        }
        if (want && typeof want === 'object' && !(want instanceof Date))
            return Object.entries(want).every(([operator, expected]) => {
                if (operator === '$exists')
                    return (got !== undefined) === expected;
                if (operator === '$ne')
                    return expected === null ? got != null : got !== expected;
                if (operator === '$in') return expected.includes(got);
                if (operator === '$nin') return !expected.includes(got);
                if (operator === '$gte') return got >= expected;
                if (operator === '$lte') return got <= expected;
                if (operator === '$lt') return got < expected;
                if (operator === '$regex')
                    return (
                        typeof got === 'string' &&
                        new RegExp(expected, want.$options).test(got)
                    );
                if (operator === '$options') return true;
                throw new Error('Unsupported test operator: ' + operator);
            });
        return want === null ? got == null : got === want;
    };
    const matches = (row, filter) =>
        Object.entries(filter).every(([key, want]) => {
            if (key === '$and') return want.every((part) => matches(row, part));
            if (key === '$or') return want.some((part) => matches(row, part));
            return compare(value(row, key), want);
        });
    function query(filter, single = false) {
        let order = {},
            offset = 0,
            limit = Infinity;
        const values = () => {
            let rows = [...database.values()].filter((row) =>
                matches(row, filter),
            );
            const keys = Object.entries(order);
            if (keys.length)
                rows.sort((a, b) => {
                    for (const [key, direction] of keys) {
                        const av = value(a, key),
                            bv = value(b, key);
                        if (av < bv) return -direction;
                        if (av > bv) return direction;
                    }
                    return 0;
                });
            return rows
                .slice(offset, offset + limit)
                .map((row) => structuredClone(row));
        };
        return {
            sort(sort) {
                order = sort;
                return this;
            },
            skip(n) {
                offset = n;
                return this;
            },
            limit(n) {
                limit = n;
                return this;
            },
            lean() {
                return this;
            },
            batchSize() {
                return this;
            },
            then(resolve, reject) {
                const rows = values();
                return Promise.resolve(single ? rows[0] || null : rows).then(
                    resolve,
                    reject,
                );
            },
            cursor() {
                onCursor('open');
                return {
                    async *[Symbol.asyncIterator]() {
                        yield* values();
                    },
                    async close() {
                        onCursor('close');
                    },
                };
            },
        };
    }
    return {
        data: database,
        async init() {},
        find: (filter) => query(filter || {}),
        findOne: (filter) => query(filter || {}, true),
        findById: (id) => query({ _id: id }, true),
        async countDocuments(filter) {
            return [...database.values()].filter((row) =>
                matches(row, filter || {}),
            ).length;
        },
        async distinct(key, filter) {
            return [
                ...new Set(
                    [...database.values()]
                        .filter((row) => matches(row, filter))
                        .map((row) => value(row, key)),
                ),
            ];
        },
        async updateMany(filter, update) {
            for (const row of database.values())
                if (matches(row, filter))
                    Object.assign(row, structuredClone(update.$set));
        },
        async replaceOne(filter, doc) {
            database.set(filter._id, structuredClone(doc));
        },
        async deleteMany(filter) {
            let deletedCount = 0;
            for (const [key, row] of [...database])
                if (matches(row, filter)) {
                    database.delete(key);
                    deletedCount++;
                }
            return { deletedCount };
        },
        async bulkWrite(operations) {
            for (const { updateOne: item } of operations) {
                let row = database.get(item.filter._id);
                if (!row) {
                    row = {
                        _id: item.filter._id,
                        ...structuredClone(item.update.$setOnInsert || {}),
                    };
                    database.set(item.filter._id, row);
                }
                if (item.update.$set)
                    Object.assign(row, structuredClone(item.update.$set));
            }
        },
    };
};

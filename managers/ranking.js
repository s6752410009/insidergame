'use strict';
/** อันดับในตาราง: ตัวเลขเท่ากันได้อันดับเดียวกัน คนถัดไปข้ามไปตามจำนวนคน (1, 1, 3) */

/** ชนะมากกว่าก่อน แล้วดูอัตราชนะ · 0 = เสมอกัน (คูณไขว้แทนการหาร: 1/3 กับ 2/6 เท่ากันพอดี) */
function compareWins(a, b) {
    return b.wins - a.wins || b.wins * a.totalGames - a.wins * b.totalGames;
}

/** ใส่ rank ให้แถวที่เรียงมาแล้ว · compare ตัวเดียวกับที่ใช้เรียง */
function withRanks(rows, compare = compareWins) {
    let rank = 0;
    return rows.map((row, index) => {
        if (!index || compare(rows[index - 1], row) !== 0) rank = index + 1;
        return { ...row, rank };
    });
}

module.exports = { compareWins, withRanks };

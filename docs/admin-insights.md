# Admin insights

The default **ภาพรวม** in `/admin` answers four questions in this order: who is playing right now, how many people played in the chosen days, which games, and who. `/admin/insights` opens the same page on its own. The **บันทึกกิจกรรม** tab opens on **เกมที่เล่น** (one line per round, start and end merged) and keeps the old mixed log behind **บันทึกทุกอย่าง**. All of it is admin-session-only and read-only; every route answers with `Cache-Control: no-store`.

Files: `public/js/adminPlays.js` (page), `public/js/adminInsights.js` (only the raw list at the bottom, loaded when opened), `views/partials/adminPlaysFilters.ejs` (the filters shared by both tabs), `managers/activityPlays.js` (counting rules, no database), `managers/activityArchive.js` (queries), `managers/activityTrim.js` (makes room when the database is nearly full), `managers/activityFilter.js` (one filter definition for MongoDB and for the file fallback). The date presets, bar list and chart tooltip follow [Tremor](https://github.com/tremorlabs/tremor) (Apache-2.0) in behaviour; colours and controls are the admin page's own.

## Choosing days

- Presets **วันนี้ / เมื่อวาน / 7 วัน / 30 วัน / ทั้งหมด**, or any **ตั้งแต่–ถึง**. Both dates are included. A start after the end moves the end along; a date before the first record or in the future becomes the nearest day that can be chosen, and a line says so until the next choice. **‹ ›** moves by the length of the chosen range.
- All days are **Asia/Bangkok** days, whatever the browser's time zone. A page left open past midnight moves **วันนี้** to the new day.
- Typed dates are read after a short pause, so a half-typed year is never asked for. A half-typed day that would move the other end or raise the warning waits longer (typing 1, then 5, means 15); Enter or leaving the field settles it at once. While a field is being typed in, nothing on the page writes to it: setting even the same `min`, `max` or `value` again makes the browser forget the digits. A Buddhist year (2569) is accepted.
- The address keeps the choice: `?range=today|yesterday|7|30|all` or `?from=YYYY-MM-DD&to=YYYY-MM-DD`, plus `mode` and `focusPlayer`. Older `period`, `days` and `month` links still open. `playerId` belongs to the browser identity flow and is never a filter here.

## What is counted

- **คนเล่น** is distinct people who were in a round: stable IDs from `game_start`, `game_end`, `round_end` and, for solo games, their own events. Opening a room, joining it, chatting or buying something in a solo game is not playing. Bots are left out, and so are rounds that only bots played. Someone who only finished last night's round after midnight belongs to yesterday, also when they play past midnight several nights in a row.
- **รอบ** belongs to the Bangkok day it **started**. `poker4`, `poker5` and `slave` log one start for many hands, so only finished hands with at least one person are counted, on the day each was played; a table closed before its first hand ends shows its line with 0 rounds. Solo games count a start, or an end when the game logs no start. The market game has neither: it is one visit per person per day (`solo_market_open`, `solo_market_move`, `solo_market_race`).
- A person's rounds are the rounds they were in, so people's rounds do not add up to the game's rounds. Solo games are the exception: there the game's rounds are the sum.
- The numbers above the list and the lines in the list agree, for everyone and for one person. Checked read-only on the real history (2026-12-26): 57 of 60 days, the other three off by one round or one person because of old test games (below) and a round that began before the first record. Two rare cases can still differ by one: someone who joins a running `party` or `wavelength` round late (no start row names them), and a round that runs more than six hours into the next day (the longest so far took under two hours).
- Test games (`/m` actions that change the game) are marked in the round list and left out of every number. Start, end and stop rows carry `gameId` and `debugUsed` for this. Rows written before 2026-12-26 lack them on some games, so a few old test games stay counted. Adding chips to a poker table with `/m` does not make it a test game: its hands count here as they do in the site's own statistics.
- **คนเข้ามาเล่นช่วงกี่โมง** counts a person in every hour in which they did something in that game that day, including waiting in the room.
- Up to 62 days the chart has one bar per day, beyond that one per month; a single day is shown by the hour.
- Rounds are paired from the raw log by room and game. An end on the same day closes the open round however late it comes (a word puzzle begun at breakfast and solved in the evening is one round); on the next day only within six hours. A line that old is never shown as still being played. Solo visits less than 30 minutes apart on the same day are one line. A table played past midnight gives one line per day. **เล่นไม่จบ** means the round was stopped or has no recorded end, nearly always because people left.
- The strip **ตอนนี้** reads rooms in memory every 15 seconds. Solo players have no room; they are seen through the page they have open. After two failed reads it says that it cannot see who is playing instead of keeping old names.
- When someone starts or stops, or after a minute, the numbers refresh by themselves unless something is being read (an opened round, an opened name list, a chart value). The time of the last update is next to the refresh button in both tabs.

## API

All need the admin session. They answer `503 {starting:true}` while the server is still checking its history after a restart (the page waits and retries) and `503 {starting:false}` when the data cannot be read.

| Route | Answers |
|---|---|
| `/admin/api/plays` | totals, one point per hour/day/month with its top games, games with the first faces, the most active people |
| `/admin/api/plays/people` | everyone who played in the range, 300 at a time (`offset`), for one game with `mode` |
| `/admin/api/plays/rounds` | rounds, newest first, about 40 at a time; `next` is the value for `before` |
| `/admin/api/plays/live` | rooms and solo pages open right now; works while the history is loading |
| `/admin/api/insights` | the raw list with kind, text, person and page filters, and the older report fields |

Shared query: `period=range&from=&to=` or `period=all`, `mode`, `playerId`; `fresh=1` counts what was logged a moment ago before answering. While the daily totals cannot be brought up to date, the routes answer an error rather than old numbers.

## Speed

`/plays` and `/plays/people` never touch the database: the daily summaries are loaded into memory once at start and kept up to date as events are written. Measured read-only on the real history (about 120,000 rows over 57 days, 2026-12-26): one day 2 ms, everything 9 ms; before, a filtered week took 8.5 s and everything about a minute. `/plays/rounds` reads only start/end rows of the days that have any, through the partial index `plays_at`; for one person it reads their own rows and then the rooms they were in. The index is partial on `PLAY_EVENTS`: changing that list later needs a new index name. The raw list asks MongoDB for the matching page instead of streaming the whole range through the game server. At start, only log rows missing from the archive are written.

## Meaning and limitations

- End events can represent a card round (including continuous Slave) or a complete game. End/start is **not** a completion rate. Do not present it as one.
- People are counted from stable recorded actor/participant IDs. These are observed games, not page visits. A few of the oldest rounds have names but no IDs: they count as rounds, show the recorded names, and add no people. Older logs contain names without stable IDs and cannot be reliably assigned to a particular account. Recognized join/leave/Liar history formats display their recorded name as plain text, without linking to a possibly unrelated account. New Liar actions record the actual actor ID and name.
- Start/end logs now carry a bounded `participantIds` list of human IDs (up to 20 seats). Join/leave logs carry actor ID/name. No recovery code, Google token, room password or private player object is added to analytics DTOs.
- Activity has its own `ActivityArchive` Mongo collection with a timestamp/order index and **no TTL**. Nothing is deleted while the database has room (see "When the database is nearly full"). Without Mongo it uses `GAME_DATA_DIR/activityArchive.ndjson`; this file must be on persistent storage. Every new normalized server log is captured before diagnostic pruning. Clearing diagnostic logs does not clear the archive. Startup imports all still-retained logs idempotently in the background, without delaying HTTP/WebSocket readiness or healthchecks; expired or previously deleted history cannot be reconstructed. A partial in-memory database fallback is rejected during import, and the API refuses incomplete history until import succeeds.
- The dashboard uses current public profile fields: emoji, frame, color and an allowed Google image URL only when the owner has enabled it. Private Google identity fields and recovery codes are never archived or returned. Cache reads reapply current profile preferences, including photo opt-out.
- The old admin summary used sum(player games)/2 as “games played”, which is not valid for variable-size multiplayer tables. It now shows the sum as **จำนวนครั้งที่เล่นรวม**. Player stats themselves are not rewritten.
- `ActivityDaily` stores incremental totals per Bangkok date and game mode separately from `ActivityArchive`, without a TTL. Unique humans and hourly activity are unions of stable IDs across days, not sums of daily distinct counts. In the raw list, kind, text and person filters run inside MongoDB with no fixed history cutoff; only the displayed 50 rows are sent.
- Startup backfills missing summary metadata in the background. Counter writes include source checkpoints before acknowledgement, so a restart between those writes does not count results twice. Late events update their original day; a later debug flag rebuilds affected day/mode summaries, including older months. Raw archive rows remain the repair source of every day whose small rows are still there; raising `VERSION` in `managers/activityDaily.js` counts those days again and keeps the stored totals of the others. Without Mongo, summaries use an atomic derived JSON file and rebuild if its raw-record count is incomplete or the file is unreadable.
- An LRU of 16 reports lasts 15 seconds; refresh bypasses it and text search always scans fresh. Archive/summary failures refuse reports rather than presenting incomplete counts. File fallback holds raw history in memory; Mongo is recommended for production.

## When the database is nearly full

`managers/activityTrim.js` looks every ten minutes. Only above 70 % of `DB_QUOTA_MB` (default 512, data plus indexes) does it delete **small rows** (joins, leaves, chat, one line per turn) that are older than 90 days, whole days at a time, the oldest first, until less than 60 % is used. Rows go in batches of 200 with a pause.

- Kept for ever: `PLAY_EVENTS` rows (starts and ends), the rows that mark a test game, the daily totals, and the join rows of the few rooms whose oldest rounds have names but no IDs (deleting an account needs them to find the name). So **เกมที่เล่น**, its people and its rounds stay the same; only **บันทึกทุกอย่าง** gets shorter, and it says from which day it is complete.
- Before the first row of a day goes, everything waiting is counted, the stored totals of that day are compared with its rows, and the day is closed: the row `_id: 'thinned'` in `ActivityDaily` holds the first complete day (`data.completeFrom`). It is written before anything is deleted, so an interruption leaves nothing half known.
- The totals of a closed day are final. A late event is only added to them; a new `VERSION`, a test-game correction or a restart never counts such a day again from what is left.
- The daily backup holds the totals but not the rows. `scripts/restore-backup.js` therefore closes the days whose rows are gone (`completeFrom` only ever moves forward) and lets the site count the day of the backup, which was made at five in the morning, again.
- The health card on the admin page shows whether everything is kept, or from which day.


## Verification

Run with database environment variables empty:

- `npm run smoke:admin:plays` — counting rules, pairing, filters, one case per known counting mistake, refusal of stale totals, and the same answers from a fake database and from the file.
- `npm run smoke:admin:live` — a real room: waiting, playing, stopped by the host, a solo player, and two test games (`/m`) that must not change the totals.
- `npm run smoke:admin:insights:browser` — the page at 1280, 390 (touch) and 320 px (browser in another time zone): dates by button and by typing, midnight, chart by mouse, keyboard and touch, games, people, rounds, live strip, raw list, hostile names, large numbers, empty, error and just-started states.
- `scripts/smoke-admin-logs-browser.js` — the log tab opens on rounds, still offers the raw log, and comes back to the same place.
- `npm run smoke:admin:trim` — nothing is deleted while there is room; what goes, what stays, and that the numbers on the page are the same before and after, also after an interruption, a restart, a late event and a new way of counting. With `DATA_TEST_MONGO_URL` also on a real MongoDB and with the running site.
- `npm run smoke:admin:archive`, `npm run smoke:admin:analytics`, `npm run smoke:admin:perf`, `scripts/smoke-admin-startup.js`.

All are part of release CI. Daily-summary parity, checkpoint-crash recovery, late-event/debug correction, the filters, the counting cases and index use also run against a real MongoDB service in CI. Locally, `DAILY_TEST_MONGO_URL=mongodb://127.0.0.1:27017 node scripts/smoke-activity-daily-mongo.js` creates and removes only a unique test database; it refuses non-local hosts. `smoke-admin-startup.js` delays both archive initialization and import under production feature gates, verifies HTTP/WebSocket readiness, and requires insights to refuse incomplete data until import finishes. `npm run smoke:admin:perf` verifies a many-thousand-player/log fixture while measuring concurrent `/ping` responsiveness.

The daily backup keeps `ActivityDaily`, not the raw rows (see [backup-and-health.md](backup-and-health.md)). Raw archive records can rebuild the daily summaries of the days that are still complete; previously expired diagnostic history cannot be recovered.

## Thai terms

Use ห้อง for a virtual room, เกม for a complete game, and รอบ for repeated card rounds. Visible states use เริ่มเล่น, เล่นจบ, รอบถัดไป and จบเกม. Keep established terms such as เจ้ามือ and ไพ่ในมือ, and proper names such as อัศวินโต๊ะกลม. Engine event names and persisted identifiers are unchanged.

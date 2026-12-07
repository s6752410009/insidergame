# ปริศนาฆาตกรรม (mystery) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Add a 4–8 player murder-mystery party game whose cases come from a pool of AI-written (Groq) cases that are automatically verified as solvable, with 3 hand-written fallback cases.

**Architecture:** Same shape as the party game added in commit `e448f18` (read `git show e448f18 --stat` and copy its wiring): a pure engine (`games/mysteryEngine.js`), a runtime that owns timers and socket emits (`games/mysteryRuntime.js`), a board view, and app.js socket handlers. Cases live behind `managers/mysteryCaseManager.js` (pool + draw + reports). Generation and verification live in `games/mystery/generator.js` with an injectable LLM client so tests never call Groq.

**Tech Stack:** Node 24, Express, Socket.IO, EJS, Mongoose (optional; JSON file fallback), Playwright for browser tests, Groq OpenAI-compatible chat API via `fetch`.

**Spec:** `docs/superpowers/specs/2026-12-07-mystery-game-design.md`

## Global Constraints

- Mode id `mystery`; Thai name `ปริศนาฆาตกรรม`; aliases `ปริศนาฆาตกรรม`, `murder`, `mystery`, `murdermystery`.
- Players: min 4, max 8. Case: exactly 5 characters (exactly 1 `isKiller`), exactly 3 witnesses, exactly 3 chapters.
- Discussion per chapter: default 5 min, room setting 3–8 min. Narrator auto-advance: 60 s. Role-reveal phase: 90 s or all ready.
- Vote options: the 5 main characters minus the voter's own character; witnesses not votable. Killer leaving mid-game ends the game, innocents win.
- Private clue sharing: `shareClue` puts the clue on every phone with the sharer's name. Reveal narrator: random among players who have not narrated, else random.
- Win: innocent side wins only if the character with the strictly highest vote count is the killer; a tie = killer wins.
- Pool: keep ≥ 12 verified AI cases with `plays = 0`; pool only grows; max 40 generation attempts per day; one generation at a time; never generate while a request waits.
- Writer model `openai/gpt-oss-120b`; solver model `qwen/qwen3.8-27b` (fallback `openai/gpt-oss-20b` on model-not-found); solve test runs 2× and both must name the killer.
- Report threshold: 3 distinct players → status `reported`, case leaves the pool.
- `GROQ_API_KEY` from env only. Never commit, log, or send it to the client. Missing key → seed cases only, no error.
- Content: Thai, fictional only, no gore, no sexual content, no real brands or public figures.
- Board UI must pass `docs/superpowers/specs/2026-12-07-one-screen-mobile-design.md` (390×844 and 360×740, no page scroll, primary action visible). Palette grey/red with gold for "your turn"; no green/teal, no cream/beige.
- Refinement of the spec (decided here): every `solution.keyClueIds` entry must be a **public** clue, and the solve test sees only public information (intro, bios, alibis, public clues). Reason: private clues of unseated characters disappear at 4 players, so solvability must not depend on them.

## Review Focus

1. Narrator's phone locks mid-chapter → after 60 s the chapter advances on its own, and any seated player can tap "อ่านแทน" before that; the game never stalls. (Task 2 test `narrator offline handoff`.)
2. Groq returns malformed JSON, English text, wrong counts, or times out → case is stored `rejected` with a reason, refill backs off, no exception escapes. (Task 4 tests.)
3. No key and every seed case already played by this group → a game still starts with the least-recently-seen seed. (Task 3 test `draw when all seen`.)
4. A stale phone sends a vote or "ready" for an earlier step → rejected with the step error, state unchanged. (Task 2 test `stale step rejected`.)
5. A seated player leaves mid-game → their character stays votable, narrator rotation skips them, the game finishes normally; if the room drops below 2 connected players the game ends with the reveal. (Task 2 test `player leaves mid game`.)

---

### Task 1: Case schema, validator and 3 seed cases

**Files:**
- Create: `games/mystery/caseSchema.js`
- Create: `data/mystery/seed/manor.json`, `data/mystery/seed/temple-fair.json`, `data/mystery/seed/night-bus.json`
- Test: `scripts/smoke-mystery-cases.js` (npm script `smoke:mystery:cases`)

**Interfaces:**
- Produces: `validateCase(obj) -> { ok: boolean, errors: string[] }`; `publicView(caseObj) -> { intro, characters:[{id,name,role,publicBio,alibi}], witnesses:[...], clues:[{chapter,id,text}] }` (used by the solve test); `loadSeedCases() -> Case[]` (reads `data/mystery/seed/*.json`); constants `CHARACTER_COUNT = 5`, `WITNESS_COUNT = 3`, `CHAPTER_COUNT = 3`, `NARRATION_MAX = 700`, `CLUE_MAX = 220`.

- [ ] **Step 1: Write the failing test** `scripts/smoke-mystery-cases.js`:
  - every seed: `validateCase(seed).ok === true`; ids unique across seeds; each seed `tone` in `classic|comedy|ghost`.
  - broken copies of `manor.json` each fail with an error mentioning the problem: two killers (`killer`), 4 characters (`characters`), 2 chapters (`chapters`), `keyClueIds` pointing to a private clue (`keyClue`), a `privateClues` key that is no character/witness id (`privateClues`), narration of 701 chars (`narration`), a case with no Thai script in `title` (`thai`).
  - `publicView(manor)` contains no `isKiller`, `motive`, `secret`, `solution` anywhere (JSON string search).
- [ ] **Step 2: Run** `node scripts/smoke-mystery-cases.js` → fails (module missing).
- [ ] **Step 3: Implement** `games/mystery/caseSchema.js` per the spec's case JSON, plus the rules above. Thai check: `/[฀-๿]/` on title, intro, every narration and clue.
- [ ] **Step 4: Write the 3 seed cases** in Thai (Claude writes them): a manor dinner (classic), a temple fair (comedy), a night bus to the north (ghost-flavoured but the killer is human). Each must be fair: the killer is provable from public clues across chapters 1–3, chapter 1 alone must not be enough, and every innocent's `secret` makes them look guilty.
- [ ] **Step 5: Run** the test → `MYSTERY_CASES OK`.
- [ ] **Step 6: Commit** `feat(mystery): case schema, validator and three seed cases`.

### Task 2: Game engine

**Files:**
- Create: `games/mysteryEngine.js`
- Test: `scripts/smoke-mystery-engine.js` (npm `smoke:mystery`)

**Interfaces:**
- Consumes: Task 1 `validateCase`, case objects.
- Produces (same calling style as `games/partyEngine.js`, `env = { now }`, `context = { step }`):
  `id='mystery'`, `label`, `description`, `minPlayers=4`, `maxPlayers=8`, `allowsLateJoin=false`,
  `createInitialState()`, `createPlayerState(player)`, `resetRoomGame(room)`,
  `startGame(room, caseObj, env)`, `markReady(room, playerId, context, env)` (role reveal),
  `finishNarration(room, playerId, context, env)` (narrator or "อ่านแทน" by any seated player),
  `voteSkip(room, playerId, context, env)` (majority of connected seated players ends discussion),
  `submitVote(room, playerId, characterId, context, env)`, `shareClue(room, playerId, clueId, context)`, `endGame(room, playerId)`,
  `autoResolvePhase(room, env)`, `handlePlayerLeft(room, playerId, env)`, `refreshPresence(room, env)`,
  `buildClientState(room, viewerId)`, `configure(room, playerId, { discussMinutes })`, `nextDeadline(room) -> ms|null`.
  Phases: `reveal → narrate(1) → discuss(1) → narrate(2) → discuss(2) → narrate(3) → discuss(3) → vote → finished`.
  `room.gameState.result = { killerId, caught: boolean, tally: { [characterId]: number }, caseId }`.

- [ ] **Step 1: Write failing tests** in `scripts/smoke-mystery-engine.js` using the manor seed:
  - `roles by count`: 4 players → 1 killer + 3 suspects, 0 witnesses, 1 unseated character; 5 → all 5 characters; 8 → 5 characters + 3 witnesses. The killer is always seated.
  - `flow`: phases advance in the order above; `step` increments on every phase change.
  - `narrator rotation`: with 4 players, the 3 chapter narrators plus the reveal narrator are 4 distinct players.
  - `narrator offline handoff`: narrator disconnected, another player calls `finishNarration` → advances; also `autoResolvePhase` at `now + 60000` advances.
  - `skip`: 3 of 4 connected `voteSkip` → discussion ends; 2 of 4 does not.
  - `win rules`: majority on killer → `caught=true`; majority on a suspect → false; 2–2 tie including killer → false.
  - `secrets hidden`: `buildClientState(room, suspectId)` contains that player's own `secret` but not other players' secrets, not `isKiller` of others, not `solution`, not other players' private clues (JSON string search); in `finished` the solution and killer are present for everyone.
  - `stale step rejected`: `submitVote` with an old `step` throws and the tally is unchanged.
  - `player leaves mid game`: a suspect leaves during discuss(2) → game reaches `finished`; their character is still in vote options. The killer leaving → `finished` with `caught=true`, reason `killer-left`.
  - `vote options`: a player cannot vote for their own character or a witness (throws).
  - `share clue`: after `shareClue`, every viewer's state lists the clue with the sharer's name; sharing someone else's clue throws.
  - `discuss timer`: `configure({discussMinutes: 9})` clamps to 8; `2` clamps to 3.
- [ ] **Step 2: Run** `node scripts/smoke-mystery-engine.js` → fails.
- [ ] **Step 3: Implement** `games/mysteryEngine.js`. Role assignment: shuffle seated players; first gets the killer character; next `min(n,5)-1` get random innocent characters; the rest get witnesses in order. Narrators: shuffle seated ids once at start, take in order, skip offline ones, wrap only when all have narrated.
- [ ] **Step 4: Run** → `MYSTERY_ENGINE OK (n checks)`.
- [ ] **Step 5: Commit** `feat(mystery): game engine with roles, chapters, narrator rotation and vote`.

### Task 3: Case pool manager

**Files:**
- Create: `managers/mysteryCaseManager.js`; Modify: `managers/models.js` (add `MysteryCase` schema: `caseId` unique, `source`, `status`, `case` Mixed, `checks` Mixed, `plays` Number, `reporters` [String], timestamps)
- Test: `scripts/smoke-mystery-pool.js` (npm `smoke:mystery:pool`)

**Interfaces:**
- Consumes: Task 1 `validateCase`, `loadSeedCases`; `managers/contentMemory.js` `pick(mode, items, playerIds, { idOf })`, `remember(mode, id, playerIds)`.
- Produces: `init()`; `addCase(caseObj, { source, checks }) -> record` (status `verified` if `checks.passed` else `rejected`); `drawCase(playerIds) -> caseObj` (verified AI + seeds, via `contentMemory.pick('mystery', …, { idOf: c => c.id })`, then `remember`, `plays += 1`); `report(caseId, playerId) -> { status }`; `freshAiCount() -> number` (verified AI cases with `plays = 0`); `list({ status }) -> record[]`; `onDrawn(listener)` (Task 4 refill hook).
  Storage: MongoDB when connected, else `data/mysteryCases.json` (env `MYSTERY_CASES_FILE`), following `managers/soloStatsManager.js`.

- [ ] **Step 1: Failing tests** with a temp `MYSTERY_CASES_FILE`: seeds drawable with an empty pool; `draw avoids seen` (after 2 draws for the same players, the 3rd is the unseen seed); `draw when all seen` (4th draw still returns a case); `report` from the same player twice counts once, 3 distinct players → `reported` and never drawn again; rejected cases never drawn; `freshAiCount` ignores seeds and drawn cases; data survives `init()` reload from file.
- [ ] **Step 2: Run** → fails. **Step 3: Implement.** **Step 4: Run** → `MYSTERY_POOL OK`.
- [ ] **Step 5: Commit** `feat(mystery): verified case pool with seen-case avoidance and reports`.

### Task 4: Groq generation, verification and refill

**Files:**
- Create: `games/mystery/generator.js`, `games/mystery/prompts.js`
- Create: `scripts/mystery-generate-once.js` (manual: reads `GROQ_API_KEY` or `~/.config/insidergame/groq.key`, generates and verifies 1 case, prints the verdict and the title; never prints the key)
- Test: `scripts/smoke-mystery-generator.js` (npm `smoke:mystery:generator`)

**Interfaces:**
- Consumes: Task 1 `validateCase`, `publicView`; Task 3 `addCase`, `freshAiCount`, `onDrawn`.
- Produces: `createGroqClient(apiKey, { fetchImpl }) -> { chat({ model, messages, json: boolean, timeoutMs }) -> Promise<string> }` (POST `https://api.groq.com/openai/v1/chat/completions`, `response_format: { type: 'json_object' }` when `json`); `generateCase(client, { seed }) -> Promise<Case>`; `verifyCase(client, caseObj) -> Promise<{ passed, reasons: string[], solveRuns: string[], earlyGuess }>`; `startRefill({ client, pool, target = 12, dailyCap = 40, backoffMs = 60000 }) -> { stop() }`.
  Checks in order: `validateCase`; content keyword filter (list in `prompts.js`); solve test ×2 with `solver` model on `publicView` (answer JSON `{ killerId, confidence }`); early test on chapter-1-only view must not return the killer with `confidence ≥ 0.7`.

- [ ] **Step 1: Failing tests** with a fake client returning canned strings: good case → `verified`; malformed JSON → `rejected` reason `json`; schema-invalid → reason from `validateCase`; solver wrong once of twice → `rejected` `solve`; early test confident & correct → `rejected` `too-easy`; banned keyword → `content`; client throws/timeout → refill logs, backs off (fake timers), no unhandled rejection; refill stops at `freshAiCount() >= 12`; refill stops after 40 attempts in one day and resumes the next day; solver model-not-found → retried with `openai/gpt-oss-20b`; `onDrawn` triggers another refill run; generator output never includes the API key in any stored `checks` (string search).
- [ ] **Step 2: Run** → fails. **Step 3: Implement.** Setting/tone seed: random pick from a list in `prompts.js` (≥ 20 Thai settings × 3 tones). The writer prompt includes the schema, content rules, the drawn seed and the manor seed case as the example.
- [ ] **Step 4: Run** → `MYSTERY_GENERATOR OK`.
- [ ] **Step 5: Real-key check (manual, local):** `node scripts/mystery-generate-once.js` 3 times. Expected: at least 1 `verified`. Read the verified case in full; if it reads badly, tune `prompts.js` and repeat. Record the pass rate in the commit message.
- [ ] **Step 6: Commit** `feat(mystery): Groq case writer, solvability checks and pool refill`.

### Task 5: Runtime and server wiring

**Files:**
- Create: `games/mysteryRuntime.js` (mirror `games/partyRuntime.js`)
- Modify: `games/engineRegistry.js` (ENGINES.mystery + aliases); `managers/roomManager.js` (settings `mysteryDiscussMinutes`, mode label map, finished-reason list — mirror every `party` entry); `managers/gameSettingsManager.js`; `app.js` (require runtime; at startup `mysteryCaseManager.init()` and, if `process.env.GROQ_API_KEY`, `startRefill`; mirror every `'party'` branch: lines ~758, 1797, 4224, 4415, 4821, 4913, 6119, 6346, 7527, 7638, 11835, 12518; socket events `mystery_requestState`, `mystery_ready`, `mystery_narrated`, `mystery_skip`, `mystery_vote`, `mystery_share`, `mystery_report`, `mystery_configure`, `mystery_end` with the `handlePartyCommand` pattern and `{ step }` context)
- Test: `scripts/smoke-mystery-play.js` (npm `smoke:mystery:play`, `ALLOW_LEGACY_SOCKET_IDENTITY=1`)

**Interfaces:**
- Consumes: Task 2 engine, Task 3 `drawCase`/`report`, Task 4 `startRefill`.
- Produces: `mysteryRuntime` with `{ MODE, engine, isRoom, startGame(room), emitState, emitRoomState, syncPhaseTimer, handlePresence, handleLeft, recover, gameEndNotification }`; client state event `mystery_state`.

- [ ] **Step 1: Failing socket test**: boot `app.js` on a free port with temp data files and no `GROQ_API_KEY`; 4 players create/join/start a `mystery` room; each receives its own role; play all phases via events; one player reports; assert `finished`, `result.caught` matches the votes, stats recorded; repeat with 8 players (3 witnesses). Also assert a stale-step `mystery_vote` returns `{ success:false }`.
- [ ] **Step 2: Run** → fails. **Step 3: Implement.** **Step 4: Run** → `MYSTERY_PLAY OK`.
- [ ] **Step 5: Run regression** `npm run smoke:screenlock` and `npm run test:release -- integration` → pass.
- [ ] **Step 6: Commit** `feat(mystery): runtime, sockets and room wiring`.

### Task 6: Board view (one-screen mobile)

**Files:**
- Create: `views/mysteryBoard.ejs`
- Test: `scripts/browser-mystery-mobile.js` (npm `smoke:mystery:mobile`)

**Interfaces:**
- Consumes: Task 5 events and `mystery_state`.

Layout per the one-screen spec (reference: `views/spyfallBoard.ejs` block "มือถือ: กระดานพอดีจอเดียว"): top bar of 44px icons (exit, chapter chip "บท 2/3", 🕵️ my character sheet, 🔎 clue sheet, chat); now bar (phase text + timer); play area:
- `reveal`: case title, victim, setting, my character card (hold to view secret), "พร้อม" pinned bottom.
- `narrate`: narrator sees chapter text large + "อ่านจบแล้ว ▶"; others see "ฟัง <name> อ่าน" + the text + "อ่านแทน".
- `discuss`: this chapter's new public clues + my private clue; "พร้อมไปต่อ (n/m)" pinned bottom.
- `vote`: 2-column grid of 5 characters (avatar initial, name, role), two-step select then confirm.
- `finished`: result banner, killer card, solution text (scrolls inside its panel), key clues highlighted, buttons "เล่นอีก", "กลับห้อง", "คดีนี้ไขไม่ได้".

- [ ] **Step 1: Failing browser test**: 4 Playwright pages at 390×844 play a full game; in every phase assert `document.scrollingElement.scrollHeight <= innerHeight + 1`, the primary action is fully in the viewport, no element wider than the viewport, no console errors; repeat `vote` at 360×740; screenshot each phase per role into a temp dir and print the path.
- [ ] **Step 2: Run** → fails. **Step 3: Implement.** **Step 4: Run** → pass; open the screenshots and fix anything clipped or unreadable.
- [ ] **Step 5: Commit** `feat(mystery): one-screen mobile board`.

### Task 7: Lobby, discovery and release integration

**Files:**
- Modify (mirror party in `e448f18`): `views/lobby.ejs`, `views/roomList.ejs`, `views/roomLobby.ejs` (discussion-minutes setting 3–8), `views/howToPlay.ejs`, `views/admin.ejs`, `views/adminObserver.ejs` if mode-specific, `games/seoContent.js`, `public/llms.txt`, `scripts/test-release.js` (add `smoke-mystery-cases`, `smoke-mystery-engine`, `smoke-mystery-pool`, `smoke-mystery-generator` to `rules`; `smoke-mystery-play` to `integration`; `browser-mystery-mobile` to `website-browser`), `scripts/smoke-boards-console.js`, `scripts/smoke-game-logs.js`, `CHANGELOG.md`, `package.json` scripts.
- Create: `scripts/build-mystery-cover.js` → `public/assets/games/mystery/cover.jpg` and `public/og/mystery.jpg` (pattern of `scripts/build-solo-covers.js`: dark navy/red, a magnifier and evidence cards, Fluent emoji 🔎/🕵️ if present in `public/assets/avatars`, else card art only).

- [ ] **Step 1:** Run `npm run test:release -- rules`, `integration`, `website-browser`, `slave-browser` → all pass, including the new scripts.
- [ ] **Step 2:** Look at the cover and the lobby card at 390 and 1280 widths.
- [ ] **Step 3: Commit** `feat(mystery): lobby card, how-to-play, SEO and release checks`.

### Task 8: Production key and release

- [ ] **Step 1:** Add `GROQ_API_KEY` to the Coolify app `om54lzgq0obvujd39rkenkmd` as a runtime (not build-time) env var via SSH + `php artisan tinker` (`App\Models\EnvironmentVariable` create, `is_buildtime=false`), value read from `~/.config/insidergame/groq.key` on the local machine and passed without printing it.
- [ ] **Step 2:** Release per memory `hosting-coolify` (CI is blocked by GitHub billing: run the 4 `test:release` groups locally, set `LOCAL_VERIFIED_RELEASE_COMMIT`, queue the deploy).
- [ ] **Step 3: Verify:** `/ping` uptime reset; production log shows the pool refill started (`[mystery]` lines); after ~10 min `freshAiCount ≥ 1` (read via a one-off `node -e` in the container using the manager, read-only).

# Dice Table (ไฮโล + น้ำเต้าปูปลา) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development.

**Goal:** Add two new modes, `hilo` and `fishprawncrab`. They share one engine and are built to setthi's visual quality bar.

**Spec:** docs/superpowers/specs/2026-12-08-dice-table-design.md. It is the binding authority; read it fully.

**Tech Stack:** Node/Express, Socket.IO, EJS, jQuery-free vanilla JS is fine for the new board, Playwright smokes.

## Global Constraints
- Work in `/Users/nursego/Developer/insidergame-main` on `main`. Never touch `/Users/nursego/Developer/insidergame` or the iCloud copy. Do not push or deploy.
- Every commit ends with a blank line, then `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`.
- Pokdeng is the closest model for structure: `games/pokdengEngine.js`, `games/pokdengRuntime.js`, `views/pokdengBoard.ejs`, the bots, rebuy, and app.js wiring. Copy its patterns; don't invent new ones.
- Setthi is the visual and `/m` model: `public/assets/games/setthi/setthi.css`, `setthi.js`, and `views/setthiBoard.ejs`, including its `/m` panel.
- Mobile: one screen with no page scroll at 390×844 and 360×740. The primary action stays fully visible.
- Visual-first. During play, no board text node may be longer than 60 characters. No green felt, no cream/beige/brown, no neo-brutalism.
- Payout table, round timings, chip values, start chips, rebuys and round count are all exactly as the spec says.

## Review Focus
1. Bets placed exactly as the timer expires, or a double-tap that sends two commands. The step token must reject stale commands, and chips must never go negative or be double-counted.
2. A player leaving mid-round with chips on the mat. Their bets are refunded or settled; the round never hangs.
3. A server restart mid-roll. The snapshot restores into a consistent phase, and nobody is paid twice.
4. A trick client sending a bet over the table max, on a nonexistent spot, or for the wrong mode (a hilo spot in fishprawncrab). The server rejects it.
5. Leaking the next roll. Nothing in client state or `/m` output for a non-admin reveals the forced or upcoming dice.

---

### Task 1: Pure engine + engine smoke
**Files:**
- Create: `games/diceTableEngine.js`
- Create: `scripts/smoke-dice-engine.js` (npm `smoke:dice:engine`, in the `rules` group of `scripts/test-release.js`)

**Produces** (later tasks rely on these exact names):
- `createGame(room, { variant: 'hilo'|'fishprawncrab', rng })` sets `room.gameState`.
- `placeBet(room, playerId, { spot, amount, step })`
- `clearBets(room, playerId, step)`
- `setReady(room, playerId, step)`
- `roll(room, rng)`: uses `state.debugNextRoll` if set.
- `settle(room)`
- `nextRound(room)`
- `rebuy(room, playerId)`
- `handlePlayerLeft(room, playerId)`
- `buildClientState(room, viewerId)`
- `buildAdminReveal(room)`
- `debugAction(room, actorId, action, args)`: actions `nextRoll`, `addChips`, `setChips`, `finish`, `skipTimer`. Each one sets `debugUsed`.
- `SPOTS[variant]`: an array of `{ id, kind, faces?, pays }`.
- Phases are `bet` → `roll` → `payout` → `finished`. Timers live in the runtime, not here.

- [ ] Step 1: Write the smoke.
  - Cover every payout row of both tables, each with an exact chip delta.
  - A triple must lose on สูง and ต่ำ.
  - Bets over the max, on a bad spot, or from the wrong variant are rejected.
  - A stale step is rejected.
  - The rebuy limit is 2.
  - After 10 rounds the game is `finished`, ranked by chips.
  - Forced roll via `debugAction('nextRoll')` gives the next dice exactly and sets `debugUsed`.
  - `buildClientState` never contains `debugNextRoll`.
  
  Run the smoke and confirm it fails.
- [ ] Step 2: Implement the engine until the smoke passes.
- [ ] Step 3: Commit `feat(dice): hilo / fish-prawn-crab engine`.

### Task 2: Runtime, registration, bots, stats, `/m` server
**Files:**
- Create: `games/diceTableRuntime.js` (timers, bot driver, snapshot recovery, stats recording)
- Modify:
  - `games/engineRegistry.js`: modes plus the aliases from the spec.
  - app.js: socket events `dice_placeBet`, `dice_clearBets`, `dice_ready`, `dice_rebuy`, `dice_requestState`, `dice_addBots`, `dice_admin_reveal`, and `dice_debug_*` (site admin only, admin log, never announced). Also lobby/start/leave/cleanup hooks, game-end notification, and log styles. Grep for every place `pokdeng` or `mystery` is wired and mirror it.
  - Profile, admin, CSV and filter labels. Find how mystery was added to `public/js/playerProfile.js`, `views/profile.ejs` and `views/admin.ejs`, and do the same.
  - The lobby/room-list game picker entry.
  - `managers/statsManager.js` if a per-mode recorder is needed.
- Test: `scripts/smoke-dice-play.js` (npm `smoke:dice:play`, `integration` group).
  - 1 human socket plus 3 bots in each variant plays to `finished`; bot games stay unranked.
  - A 2-human, no-bot game records stats for the winner.
  - A non-admin `dice_admin_reveal` or `dice_debug_nextRoll` is denied, and an admin's succeeds.
  - Restart mid-round via SIGTERM plus reboot resumes.
  - Another mode's smoke from the integration group still passes.

- [ ] Write the failing smoke, implement, run `npm run test:release -- rules` and `-- integration`, then commit `feat(dice): runtime, sockets, bots, stats and /m for dice table`.

### Task 3: Board (setthi quality) + cover + browser e2e
**Files:**
- Create:
  - `views/diceTableBoard.ejs`
  - `public/js/diceTableBoard.js`
  - `public/assets/games/hilo/cover.jpg` and `public/assets/games/fishprawncrab/cover.jpg`. See `scripts/build-mystery-cover.js` and `scripts/build-setthi-cover.js` for how covers are made. No third-party brand art.
  - Symbol art: Fluent 3D (MIT) webps for ปู, ปลา, ไก่, กุ้ง and เสือ, plus an in-house SVG น้ำเต้า. Put them in `public/assets/games/fishprawncrab/` with a `LICENSE.txt`.
- Test: `scripts/browser-dice-mobile.js` (npm `smoke:dice:mobile`).
  - For both variants, play a full game with bots.
  - Screenshot every phase at 390×844 and 360×740, including the `/m` panel, a forced triple banner, and the podium.
  - Assert no page scroll and the dock visible, plus the no-text-node-over-60-chars rule during play.
  - Assert that tapping a spot with a chip selected updates the stack, and that the payout delta animates.

- [ ] Build the board to the spec's visual section and quality bar.
- [ ] Look at every screenshot as a player would: can you tell what's happening without reading? Iterate until you can.
- [ ] Run all three dice smokes plus `rules`, then commit `feat(dice): setthi-style board for hilo and fish-prawn-crab`.

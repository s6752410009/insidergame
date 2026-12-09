# เต๋าโกหก (Liar's Dice, folk rules): design and plan

Date: 2026-12-09. Next game after the owner parked แคง ("แคงตัดออกก่อน เริ่มเกมต่อไปแทน").
เก้าเก was skipped: it plays almost the same as ป๊อกเด้ง, which the site already has. เต๋าโกหก is a different kind of game (bluffing with bids) and reuses the dice table's 3D dice art.

The quality bar is เศรษฐี and the dice table: visual-first, no text walls, a one-screen phone board, a setthi-style `/m` panel, and a visible history ("ประวัติ"), which the owner asked for in every gambling-style game.

## Why
Bluffing with dice under a cup is a folk pub game everywhere (public domain; no brand names used). It is quick (5–10 minutes), works with 2–6 players and bots, and needs no reading.

## Rules (one fixed ruleset in v1)
- 2–6 players. Each starts with 5 six-sided dice, hidden under their cup. Everyone rolls at the start of every round.
- **1 is wild:** a 1 counts as every face. Bids on face 1 are not allowed in v1.
- **Bid:** "จำนวน × หน้า" (e.g. 4 × ⚄) = "across ALL dice on the table there are at least 4 fives (ones count)".
- **On your turn** either
  - **raise:** a higher quantity with any face 2–6, or the same quantity with a higher face; or
  - **call โกหก!** on the previous bid (not allowed on the first move of a round).
- **Reveal:** all cups lift. Count the bid face plus ones.
  - count ≥ bid → the caller loses 1 die;
  - count < bid → the bidder loses 1 die.
- The loser of the round starts the next round. A player with 0 dice is out; if the loser is out, the next seat with dice starts.
- **Win:** the last player with dice. Placement = reverse order of elimination.
- **Timer:** 20 s per turn. Timeout auto-play: if the current bid quantity is more than the expected count (own matching dice + (unknown dice)/3), call โกหก; otherwise make the minimum legal raise on the face the player holds most of. Never hangs.
- **Bots:** host only, lobby only, via the shared `addPartyBotsToRoom`. Same expected-count logic as timeout, with a small random bluff (sometimes raise on a face they hold).
- Stats: like other modes, placement-based; bot games and `/m` games are unranked.

## History (owner's explicit ask)
- **Bid trail this round:** a row of bid chips (avatar + quantity × die face) in order, newest right, always visible above my dice.
- **Round history:** a 🕘 button opens a sheet listing every past round: the final bid, who called, the revealed dice of every player (mini dice), the true count, and who lost a die. Visual, short labels only.

## Board (visual-first, one screen at 390×844 and 360×740)
- Top bar: setthi icon row + "รอบ 3" chip + 🕘 history button.
- Opponents: avatar, a cup with N small dice pips showing how many dice they have left, gold ring on current turn.
- Center: the current bid as a big chip (quantity + 3D die face), with the bid trail underneath.
- My area: my dice (3D faces from the dice table art) visible only to me, a bid picker (die-face buttons 2–6 + quantity stepper −/+ that starts at the minimum legal bid), a big "ทาย" (bid) button and a big red "โกหก!" button.
- Reveal: cups lift, matching dice and ones glow, count ticks up to the total, then a ribbon "จริง!" or "โกหก!" and a die flies off the loser.
- Banners: "โกหก!", "จริง!", "เสียเต๋า −1", "ตกรอบ", "ชนะ!".
- Style: setthi tokens (`--st-*`), Chakra Petch, navy/gold, red accent. No green/teal felt, no beige.

## `/m` (site admin only; marks `debugUsed`; admin log; never announced)
Setthi/dummy-style panel with a target-player picker: see all dice; set the target's dice; take or give a die; skip the turn timer; let a bot play the turn; end the round now (no die lost).

## Architecture (copy dummy / dice table)
- `games/liarDiceEngine.js` (pure, step tokens), `games/liarDiceRuntime.js` (timers, bots, recovery, stats with `resultId` dedupe), app.js events `liardice_*`, `views/liarDiceBoard.ejs` + `public/js/liarDiceBoard.js` + `public/css/liarDiceBoard.css`, `public/assets/games/liardice/cover.jpg`.
- Mode id `liardice`; aliases `liardice`, `เต๋าโกหก`, `ลูกเต๋าโกหก`.
- Registration (lobby, profile, admin, CSV, SEO, how-to, llms, patch notes, smoke mode lists) mirrors how `dummy` was added (commits 3fe6c73..8af2dad). **Register in engineRegistry only in Task 2** so main is never deployable with a half-wired mode.

## Tasks (subagent-driven; review after each)
1. **Engine and engine smoke** (`smoke:liardice:engine`, rules group). Cover: bid legality (higher qty any face; same qty higher face; face 1 rejected; first move cannot call); wild-one counting; reveal outcomes both ways and exact-count = bid → caller loses; loser starts next round; elimination and skip of empty seats; winner and placements; timeout auto-play; bot move always legal; stale step and out-of-turn rejection; hidden-dice leak check (no other player's dice in any client state before reveal); round history contents after reveal.
2. **Runtime, wiring, bots, stats, server `/m`** (`smoke:liardice:play`, integration group). Cover: 1 human + 5 bots to the end (unranked); 2 humans → stats once with resultId dedupe; `/m` denied to non-admin, works for admin, reveal only to admin socket; timeout auto-play; leaver (3+: their dice are removed and the game continues; 2: the game ends "มีคนออก", no stats); SIGTERM mid-turn and during reveal, restart and resume, the round resolves exactly once.
3. **Board, cover, SEO, browser e2e** (`smoke:liardice:mobile`). Cover: every phase at both sizes, the bid picker, a โกหก reveal, the history sheet, the `/m` panel, the podium; no page scroll; no board text node over 60 characters; real taps bid and call.

## Review Focus
1. Hidden information: other players' dice must never reach a non-admin client before the reveal, including via `/m` markup, history, or test hooks.
2. Exact count equal to the bid: the bid stands and the caller loses.
3. Double taps / two players acting at once: step token and turn guard.
4. A player leaving while it is their turn, or while they are the bidder being challenged.
5. Restart during the reveal pause: the die is taken exactly once.

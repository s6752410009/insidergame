# ดัมมี่ (Dummy): design and plan

Date: 2026-12-09. Game 2 of 9 from the owner's "ทำทุกเกมเลย".

The quality bar is เศรษฐี: visual-first, no text walls, a one-screen phone board, and a setthi-style `/m` panel. The dice table that was just built is the closest recent example. It covers the setthi look, the `/m` panel, bots, stats, restart recovery and tests.

## Why
Dummy is one of the most-played Thai card games. Players already know the rules and come back daily. The game is folk and public-domain, so there is no naming or IP problem.

## Rules (common Thai online rules; one fixed ruleset in v1)
**Players, deck, deal:**
- 2–4 players, one standard 52-card deck.
- Deal 11 cards each for 2 players, 9 for 3, 7 for 4.
- The next stock card is turned face-up as the first discard. This is the **หัว** (head) card.

**On your turn:**
1. **Draw.** Take the top stock card, OR take a card from the discard pile together with every card discarded on top of it.
   - You must meld the deepest card you took (the one you chose) immediately, in the same turn. Otherwise the take is illegal and the server rejects it.
2. **Meld (เกิด)** any sets or runs from your hand.
   - A set (ตอง) is 3–4 cards of the same rank.
   - A run (เรียง) is 3+ consecutive cards of the same suit. A is low only (A-2-3); there is no wrap-around.
3. **Lay off (ฝาก)** single cards onto any melds on the table, your own or others'.
   - You may lay off only after you have melded at least once.
4. **Discard** one card. The turn ends.

**Card points:**

| Card | Points |
|---|---|
| A | 15 |
| 2–9 | 5 |
| 10, J, Q, K | 10 |
| **สเปโต** (2♣ and Q♠) | 50 each |
| หัว card, when melded by the player who picked it up | +50 extra |

**Ending a hand:**
- **Knock (น็อก):** a player gets rid of their last card by discarding it. The hand ends and the knocker gets **+50**.
  - If the knocker had not melded before that turn (**น็อกมืด**), the knock bonus is doubled to **+100**.
  - If the final discard can be laid off, the knock still counts. The discard rule stays simple in v1.
- **Stock runs out:** if the stock is empty when a player must draw from it, the hand ends with no knock.
- **Hand score:** each player scores the sum of the points they melded and laid off, minus the points of the cards still in their hand.
  - Once a hand ends, สเปโต and the หัว card still in a hand subtract their full value.
  - Any player who never melded has their in-hand points doubled as a penalty (**ไม่เกิด**).
- **โง่ (−50):**
  - If you discard a card that could have been laid off onto a table meld, the next player may take it and lay it off. You then lose 50.
  - Discarding a สเปโต that the next player picks up and melds also counts as โง่ (−50 to the discarder).

**Match:** 3 hands with a running total. The highest total wins. Stats work like the other modes; bot games and games where `/m` was used are unranked.

**Timer:** 30 seconds per turn. On timeout the game auto-plays the turn: draw from stock, meld anything possible, discard the highest-point non-สเปโต card.

**Bots:** host only, lobby only, via the shared `addPartyBotsToRoom`. Bots use a greedy strategy: take from the discard when it completes a meld, meld everything they can, lay off, and discard the highest card that doesn't help them.

## Board (visual-first, one screen at 390×844 and 360×740)
- **Top bar:** setthi icon row, plus a chip showing "มือ 2/3" and a 🏆 score sheet button.
- **Opponents:** cards across the top. Each shows an avatar, the number of cards left as a fanned card-back stack, the score, and a gold ring on the player whose turn it is.
- **Table center:**
  - Each player's melds are grouped under their avatar as mini fanned card groups.
  - Laying off onto a meld lights it up, then the card slides onto it.
  - The discard pile is a fanned row so every card is visible. Tapping a card selects it together with all cards above it, and they lift.
  - The stock shows a card-back count.
  - The หัว card has a gold crown badge. สเปโต cards have a red "50" badge.
- **My hand:** a bottom fan sorted by suit and rank, with an auto-sort button.
  - Tap cards to select them. Valid melds glow, and a big "เกิด" button appears.
  - Drag a selected card onto a table meld to lay it off. Tap-to-target also works.
  - Discard by dragging to the pile or with a "ทิ้ง" button.
- **Feedback banners (setthi-style ribbons):** "เกิด!", "ฝาก!", "สเปโต +50!", "หัว +50!", "น็อก!", "น็อกมืด! x2", "โง่! −50".
- **End of hand:** each player's row shows melded cards (+) and remaining cards (−) as card images with a net total. No prose.
- **Card art:** reuse whatever card faces and backs slave, pokdeng or poker already use. Find them and pick the cleanest. No green felt; use the setthi navy table.

## `/m` (site admin only; marks `debugUsed`; admin log; never announced)
The panel follows setthi's layout, with a target-player picker and these sections:
- See all hands and the stock order.
- Give a chosen card to a target: swap it in from the stock.
- Set the next stock card.
- Force a knock-ready hand.
- Skip the turn timer.
- End the hand now.
- Let a bot play the turn.

## Architecture (copy the dice table, which copies pokdeng)
- Code:
  - `games/dummyEngine.js`: pure functions with step tokens.
  - `games/dummyRuntime.js`: timers, bots, recovery, stats with `resultId` dedupe.
  - app.js events `dummy_*`.
  - `views/dummyBoard.ejs` + `public/js/dummyBoard.js`.
  - `public/assets/games/dummy/cover.jpg`.
- Registration:
  - engineRegistry aliases: `dummy` and `ดัมมี่`.
  - Lobby, profile, admin, CSV, SEO, how-to, llms and patch notes.
  - Mode lists in smoke-game-logs, smoke-boards-console, smoke-screen-lock and browser-play-flow.
  - Grep how `hilo` was added in commits 2d51c02 and c44d11e, and mirror that.

## Tasks (subagent-driven; review after each)
1. **Engine and engine smoke** (`smoke:dummy:engine`, rules group). Cover:
   - meld validation: sets, runs, A-low only, no wrap;
   - the take-from-discard rule: you must meld the deepest taken card;
   - lay-off only after your first meld;
   - every scoring row: สเปโต, หัว, knock, น็อกมืด, ไม่เกิด ×2, โง่;
   - stock exhaustion;
   - the 3-hand match total;
   - stale step rejection, playing out of turn, and a hidden-hand leak check, so no opponent's cards ever appear in another player's client state.
2. **Runtime, wiring, bots, stats and server `/m`** (`smoke:dummy:play`, integration group). Cover:
   - 1 human + 3 bots play to the end (unranked);
   - 2 humans record stats once, with resultId dedupe;
   - `/m` is denied to a non-admin and works for an admin;
   - SIGTERM mid-turn, then restart and resume.
3. **Board, cover, SEO and browser e2e** (`smoke:dummy:mobile`). Cover:
   - every phase at both sizes, plus the `/m` panel, a knock banner and the end-of-hand screen;
   - no page scroll; no board text node over 60 characters;
   - drag and tap both work.

## Review Focus
1. **Taking from discard without a legal meld,** or taking the wrong depth: the server must reject it and leave the state unchanged.
2. **Hidden-information leaks:** the opponents' hands and the stock order, including through `/m` markup or test hooks.
3. **Simultaneous commands from two players,** or one player double-tapping: guarded by the step token.
4. **A player leaving mid-hand:**
   - with 3+ players, the leaver's turns are auto-played and the hand continues;
   - with 2 players, the hand ends with a "มีคนออก" result, no stats are recorded, and the game never hangs.
5. **A hand that stalls** if the stock runs out during a discard-pickup turn.

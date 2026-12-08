# Dice table: ไฮโล + น้ำเต้าปูปลา

Date: 2026-12-08. Status: the owner asked for "ทำทุกเกมเลย". This is game 1 of 9 and is visual-first ("ใช้รูปสื่อสารในการเล่นจริง ห้าม text").

## Why
These are fast Thai dice games everyone already knows. A round takes under a minute and suits any group size. The site has no dice game yet.

## Goals
- Two new modes share one engine:
  - `hilo` (ไฮโล)
  - `fishprawncrab` (น้ำเต้าปูปลา), registered with the aliases `namtao`, `น้ำเต้าปูปลา`, `hoohey`.
- 1–10 players. Each player bets against the house bank: no dealer seat, no waiting on a host.
- Chips live only at the table, like pokdeng. There is no wallet link and no real value.
  - Everyone starts with 1,000 chips.
  - A broke player can rebuy 1,000 at most twice.
- A game lasts 10 rounds, then a podium by chips. The winner is recorded in stats/history like other modes. Games with bots or `/m` are unranked.
- Bots: `<mode>_addBots` (host, lobby only, up to 10 seats) via the shared `addPartyBotsToRoom`. Bots place 1–3 random legal bets.
- `/m` (site admin only, per the every-game rule): a setthi-style test panel (see Quality bar).
  - Using it marks `debugUsed`, so the game goes unranked.
  - Writes an admin log. It is never announced to the room.

## Rules
**Round flow:**
- **Bet:** 20 seconds, ends early when every active seat taps ✔. A player may place several bets on different spots. Chip denominations are 10, 50, 100 and 500. The table max is 500 per spot.
- **Roll:** about 2.5 seconds of dice-shaking animation, then reveal.
- **Payout:** 4 seconds. Winning spots glow, and chips fly to the winners.
- Then the next round starts.

**ไฮโล bets (3 dice):**

| Spot | Wins when | Pays |
|---|---|---|
| ต่ำ | total 4–10, not a triple | 1:1 |
| สูง | total 12–17, not a triple | 1:1 |
| ไฮ (11) | total exactly 11 | 5:1 |
| เต็ง 1–6 | the chosen face shows | 1:1 per matching die (2:1 for two, 3:1 for three) |
| โต๊ด | both chosen faces show (15 pairs) | 5:1 |
| ตองใดก็ได้ | any triple | 24:1 |

**น้ำเต้าปูปลา (3 symbol dice):**
- The symbols are น้ำเต้า, ปู, ปลา, ไก่, กุ้ง and เสือ.
- A bet on a symbol pays 1:1 for each matching die (2:1 for two, 3:1 for three). The stake comes back on any match.

**Randomness:** server-side `crypto.randomInt`. The client never sees an upcoming roll.

## Visual-first board (one screen, 390×844, no page scroll)
- **Top bar:** the standard icon row (exit, round chip "รอบ 3/10", 🏆 standings sheet, chat).
- **Now bar:** one short line plus the timer, e.g. "ลงชิป" or "เขย่า!".
- **Center:** (setthi-style) a dish with 3 large 3D dice. ไฮโล shows pips; น้ำเต้าปูปลา shows symbol faces. Fluent Emoji 3D (MIT) art is used for crab, fish, chicken, shrimp and tiger. น้ำเต้า gets a simple in-house SVG gourd in the same 3D style, since no emoji exists for it.
  - While shaking, the dish lid wobbles.
  - The total shows as a big number badge (ไฮโล).
- **Betting mat:** a grid of large tappable spots.
  - Each spot shows icons or dice faces plus the payout as a small chip, e.g. "x5". Labels are 1–2 words maximum.
  - Stacked chip art shows the total on each spot. Tiny avatars show who bet there.
  - The table uses setthi navy with gold accents. NO green felt.
- **Dock:** a chip selector (4 chip coins with denominations), plus "ล้าง" (undo my bets this round) and "✔ พร้อม".
- **My balance:** a chip counter with an animated delta (+300 / −100) after each payout.
- **Results:** a podium with avatars and chip stacks, plus "เล่นอีก" and "กลับห้อง".
- **No paragraphs anywhere.** The rules sheet is a visual payout table (icons → xN), not prose.

## Quality bar: เศรษฐี (setthi)
The owner pointed at setthi as the model ("ดูเกมเศรษฐีได้เลยทำมาดีมาก"). Match it:
- **Look:** navy surfaces with a subtle Thai pattern, gold display type (Chakra Petch), and big glossy 3D dice in the centre. Reuse setthi's colour tokens from `public/assets/games/setthi/setthi.css` (`--st-bg`, `--st-navy*`, `--st-gold*`, `--st-red`) and its easing (`--st-pop`). This overrides the grey/red palette below for this game.
- **Player strip:** player cards across the top (avatar, name, chips) with a gold ring on whoever is acting or just won.
- **Juice:** setthi uses celebratory banners and ribbons on special rolls, such as "ดับเบิล!" or "สุดยอด 12!!", plus a pop-in tier label. Do the same here. Show a big banner on ตอง ("ตอง! x24"), on "ไฮ 11!", and on a 3-of-a-kind symbol in น้ำเต้าปูปลา. A big win (≥ 5× stake) gets coins flying to that player's card.
- **`/m` panel:** setthi has a target-player picker plus collapsible sections (เต๋า: force next roll · เงิน: set or add chips · บอท · จบเกม · เวลา). Build the same panel shape here. Dice: force the next roll's 3 faces. Chips: add or set chips for a target. Bots: add or let a bot bet. Finish: end the game now. Time: skip the bet timer.

## References
- Material Design 3 (https://m3.material.io, Apache 2.0) for layout, chips, bottom sheets and the dark color roles. Keep the site palette: grey #121418 / #1d2026, red #e53935, gold #ffd66b.
- Fluent Emoji 3D (https://github.com/microsoft/fluentui-emoji, MIT) for symbol art.
- Dice and chip art is in-house SVG/CSS. Do not copy any casino brand art.

## Constraints
- Follow the existing mode architecture:
  - `games/diceTableEngine.js` (pure; variant is decided from the mode)
  - `games/diceTableRuntime.js` (timers, bots, recovery, stats)
  - registration in `games/engineRegistry.js` and app.js
  - `views/diceTableBoard.ejs` + `public/js/diceTableBoard.js`
  - lobby or room-list entries with covers in `public/assets/games/<mode>/cover.jpg`
  
  Pokdeng (table chips, bots, rebuy) is the closest model to copy.
- Step tokens on every command, so commands from an old screen are rejected.
- Room snapshot/restore must survive a restart, as the other runtimes do.
- Profile and admin screens must label the new modes. Check how mystery was added to profile, admin, CSV and filters.

## Tests
- Engine smoke: every payout in both tables, triple rules, max bet, rebuy limit, a 10-round finish, the bot-only unranked rule, and the debug forced roll.
- Socket smoke: 1 human + 3 bots play to the finish. Stats are recorded only for a human-only ranked game. `/m` denied for a non-admin and allowed for an admin.
- Browser mobile e2e at 390×844 and 360×740 for both modes, with screenshots of every phase. Each one gets a "no paragraph" check: no text node over 60 characters on the board during play.

## Non-goals
- No real-money link, wallet, or shop.
- No player-dealer (เจ้ามือ) seat in v1.

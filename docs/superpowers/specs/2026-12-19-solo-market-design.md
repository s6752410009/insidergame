# ตลาดนัดไม่มีวันหลับ (solo id: `market`)

Owner, 2026-12-19: "อยากเล่นแนว idle", then "เอาเหมาะกับจอมือถือ". Earlier and still binding for new solo games:
"เน้นลูกเล่น และความซับซ้อนเยอะๆ จะได้ไม่เบื่อ".

## Intent
An idle night-market game made for a phone held in one hand. A session is 1-3 minutes, several times a day; every return has something
collected, something to decide and something new in sight. Original name, art and content.

## Approach
Portrait, DOM for panels and a canvas market scene, pure shared engine, server-authoritative time.
Rejected: client-computed offline income (clock cheating); landscape (an idle game is checked one-handed).

## Core
- Market grid (3x4 growing to 5x6). 24 stall types in 5 categories (food, drink, fashion, games, services). Each has level, queue, speed and price.
- Customers are visible, have tastes, walk, queue and leave; popular layouts visibly fill up.
- Layout matters: adjacency bonuses and nuisances (drinks next to spicy food sell more; BBQ smoke hurts clothes; music draws crowds but tires guests).
  At least 30 pair/zone rules, shown by icons when a stall is dragged. Rearranging is free.
- 24 staff with distinct abilities, level and mood; the right person at the right stall matters. No gacha: recruited by goals and events.
- Milestones at levels 10/25/50/100... with a visual upgrade; at 50 the player picks 1 of 2 specialisations.
- Skill tree with three playstyles: active (tap bursts, combos), premium (few rich customers), offline (long absence). Respec allowed.

## Why come back
- Offline income with a storage cap (2 h growing to 12 h); the return screen shows what happened and offers one choice (for example double the cash or keep the event).
- Decisions, not chores: 30+ events with 2-3 choices and consequences (rain, celebrity visit, viral review, inspector, power cut, rival market, lost child).
  Thai calendar: Songkran, Loy Krathong, New Year, school holidays change rules for some days.
- 3 daily orders and one weekly project.
- Prestige: move location for reputation. 6 locations with different rules (floating market with boats and tides, railway market where stalls fold when the train comes,
  mall rooftop with weather, temple fair, beach, airport). Second layer later: franchise cards that carry over.
- Weekly race: everybody starts a fresh mini-market on Monday (Thai time) under the same modifier; ranked by value. New players compete equally.
- 40+ achievements, sticker album of customers.
- Pacing target: something new to unlock at least every 2 minutes in the first 20, every session in the first week, and no dead walls for a month. Verified by simulated
  casual (4 visits a day), engaged and neglectful players.

## Honest design
No real money, ads, gacha, streak punishment or pushy notifications. Missing a day never costs progress. Coins are separate from the site's wallet and gold.

## Engine and cheating
`public/js/solo/market-core.js`: deterministic, closed-form or coarse-step accrual so 12 h away costs < 20 ms. The server holds the save and the clock; the client sends
actions (buy, move, choose, collect, prestige) in batches with a sequence number and predicts locally. The server applies them at server time and returns the truth.
Changing the device clock, replaying a batch or editing the save gains nothing. Two tabs or devices: latest session wins with a clear message, no lost progress.
Big numbers: mantissa/exponent with Thai-friendly short units. Saves are versioned and migrate.

## /m (owner rule)
Site admin only, rendered only for admins and enforced on the server: add cash, skip hours, trigger event, unlock stalls/staff/locations, finish goals, reset. A save touched by a
game-changing action is marked and left out of rankings; a separate test save is offered. Admin log (category admin), never announced.

## UI
- One hand, portrait, 360x640, 360x740, 390x844: the market is always visible; panels are bottom sheets; main actions in the lower half; targets >= 44px; no page scroll.
- Buy x1/x10/max, hold to repeat, one clear "best next step" glow, number changes animated calmly.
- MD3 (Apache-2.0) with site tokens, brand red. Night market in deep blue, neon red, violet, gold. No cream/beige/brown, no green/teal theme, no thick outlines or toy look.
- Pictures over sentences; teach by letting the first minute play itself.
- Battery and heat matter for a game left open: 30 fps scene, 5 fps when idle, zero work when hidden.

## Integration
games/solo/market.js, views/solo/market.ejs, public/js/solo/market-*.js, public/assets/games/solo/market/ (CREDITS.md), cover, SEO, how-to-play, admin logs, smokes in
scripts/test-release.js. The /solo card shows cash waiting to be collected.

## Non-goals
No multiplayer trading, real money, or push notifications.

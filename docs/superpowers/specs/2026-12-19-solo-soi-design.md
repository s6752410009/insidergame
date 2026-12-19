# ศึกปากซอย (solo id: `soi`)

Owner asked for a single-player game in the lane-defence genre and, on 2026-12-19, approved the sketch with:
"ได้เอาเลย แต่เน้นลูกเล่น และความซับซ้อนเยอะๆ จะได้ไม่เบื่อ". Depth and variety come first.

## Intent
The stray animals of a soi defend their street-food cart against a gang of night spirits. Send units along a lane, push to the
enemy base, win. Same genre as other lane-defence games; every name, character, level, sound and drawing is original.
Nothing may resemble LINE characters or any existing game's roster, UI skin or stage layout.

## Approach
Canvas 2D + pure deterministic engine with server replay, the same pattern as solo `traffic` and `memory`.

## Battle
- Side view, one screen, base to base. Every battlefield is 1000 world units long, so a landscape phone shows the whole lane with no camera drag. Two lanes (street and rooftop) from district 2:
  some units climb, jump down or hit both lanes. Choosing the lane is the main tactical decision.
- Money flows in; tap a unit card to deploy (cost + cooldown). Tap the cart to upgrade income (5 steps). Wait for units or invest?
- Aim skill: the cart's food cannon, dragged to aim; ammo is the dish equipped (chilli = burn, ice = slow, sticky rice = root,
  fish sauce = armour down).
- Elements triangle: spicy > sweet > sour > spicy (1.5x / 0.75x), shown by card colour and icon.
- Roles: tank, melee, ranged, splash, healer, support, assassin, summoner, siege.
- Status: burn, slow, root, stun, knockback, shield, fear, armour down. Statuses combine (ice + chilli = steam burst, and at least 6 combos).
- Order buttons: charge / hold / retreat for the whole squad, so the player controls the front rather than only spawning.
- Squad synergies: 2 or 4 units of the same clan give a bonus (market, temple, canal, rooftop, night shift).

## Roster
24 units, each with a distinct active behaviour, not a stat change. Examples: soi dog (howl buffs nearby dogs), cat (climbs, crits from behind),
water monitor (tank, tail sweep knocks back), rooster (dawn crow stuns), buffalo (charge through the line), pigeon flock (flying, splash),
elephant (siege, ignores knockback), gecko (wall lane, sticky), squirrel (steals money on kill), turtle (shield wall), otter (heals with fish),
cobra (poison stack), mynah bird (copies the last unit deployed), goat, crow, frog (rain buff), mongoose, hornbill, macaque (throws coconuts), bat,
pangolin (reflects), civet (coffee haste), fighting fish in a bag (duel), ox cart (carries units).
Each evolves twice (look + new ability), and at the second evolution the player picks 1 of 2 branches.
Deck of 6 units + 1 dish + 1 cart ability. Units are earned by playing stages and with coins. No gacha, no real money.

## Enemies
18 types in 5 families with counterplay (shielded, splitting, burrowing, flying, healer, thief that steals money, bomber, mimic of your units,
aura buffer ...) and 6 bosses with 2-3 phases and telegraphed moves.

## Modes
1. Campaign: 50 stages in 5 districts (market, canal, rooftops, railway, haunted mall). Each stage has a twist: rain, flood tide that closes the street lane,
   train crossing the lane, darkness, moving stalls, escort the cart, defend two sides, boss rush, fixed deck puzzle, no-income challenge.
   Three goals per stage for 3 stars. Hard mode unlocks per district with remixed rules.
2. Tower: endless floors, roguelite: choose 1 of 3 relics after each floor (30+ relics with real synergies and drawbacks), boss every 5. Ranked.
3. Daily battle: same deck, seed and modifier for everyone. Ranked for the day; first run counts.
4. Cart meta: upgrade cart parts, dish book, unit collection, 25+ achievements, daily missions (3 short goals).
Ranked modes use normalised unit levels, so they are fair to new players.

## Engine and cheating
public/js/solo/soi-core.js and friends: fixed ticks, seeded RNG, no Date/Math.random/trig. Client posts the action log; the server replays it and computes result,
stars and coins; bounded and chunked so it never blocks the event loop. Duplicate runId idempotent. Purchases, evolutions and decks are validated on the server.
An autoplayer proves every stage is winnable with units obtainable by then, and flags units that are never or always picked (balance).

## /m (owner rule)
Site admin only, rendered only for admins and enforced on the server: unlock stages/units, add money, kill all, spawn anything, skip time, freeze, boss HP,
pick relic. Runs with a game-changing action are never recorded. Admin log only, never announced.

## UI
- Battles are landscape first (owner, 2026-12-19) and fill the screen: 640x360, 740x360, 844x390 (about 2.16:1). The whole lane, street and rooftop together,
  is visible without dragging. HUD and card tray take about the bottom quarter.
- Entering a battle asks for fullscreen and locks landscape where the browser allows it. Where it can't (iPhone Safari), the page draws the battle rotated
  90 degrees so the player just turns the phone; if the device then rotates itself, the drawn rotation is dropped. Pointer input is mapped the same way.
- Portrait stays playable as a fallback. Hub, deck, collection and shop stay portrait (360x640, 360x740, 390x844), no page scroll to play. Touch targets >= 44px.
- The simulation knows nothing about screen size or orientation.
- Visual-first: pictures and numbers, not sentences. The first 3 stages teach with a pulsing hand.
- MD3 (Apache-2.0) components and site tokens, brand red. No cream/beige/brown palette, no green/teal theme, no thick outlines or hard-offset shadows.
  Night-market look: deep blue sky, neon red, violet and gold lights.
- Animated units (idle, walk, attack, hit, skill, death), readable at about 48 CSS px, hit sparks, damage numbers, light shake, reduced-motion respected.
- Sound through the site's helper. Auto-pause on hidden tab, 3-2-1 resume, speed x1/x2, auto-battle only on stages already cleared with 3 stars.
- 60 fps target with 50 units on a mid phone.

## Integration
games/solo/soi.js, views/solo/soi.ejs, public/js/solo/soi-*.js, public/assets/games/solo/soi/ (with CREDITS.md), cover, SEO, how-to-play, admin logs,
smokes in scripts/test-release.js.

## Non-goals
No multiplayer, gacha, energy timer or real money.

# สี่แยกวุ่นวาย (solo id: `traffic`)

Approved by the owner on 2026-12-19: "ได้เอาเลย แต่เน้นลูกเล่น และความซับซ้อนเยอะๆ จะได้ไม่เบื่อ".
The priority is therefore depth and variety: something new in every level, and replay value after the campaign.

## Intent
Single-player traffic-light game on /solo/traffic. The player sees a city block from above and taps
junctions to switch lights, keeping traffic moving without crashes or gridlock. Original name, art and levels.

## Approach
Canvas 2D + a pure deterministic engine shared by client and server (same pattern as solo/memory-core).
Rejected: Phaser/Three (heavy download, no need); DOM/SVG (too slow with 60+ vehicles).

## Core rules
- Thailand: traffic drives on the LEFT.
- Tap a junction: active direction goes amber (0.8 s), all-red (0.4 s), then the other direction goes green.
- Press and hold a junction: all red (lets pedestrians/emergencies clear). Tap to resume.
- Vehicles follow a lane, keep distance, brake for red/amber when they can stop, and turn at junctions.
- A vehicle may already be inside the junction when lights change: switching carelessly causes real crashes.
- Lose a heart (3 in total) for: a crash, a vehicle whose patience runs out, a failed special event.
  A crash also blocks its junction until towed (tap the wreck; 3 s).
- Patience shows as a small ring that fills over the vehicle, yellow then red. Spillback is real: a full road blocks the
  junction behind it.
- Score: vehicle points x combo. Combo rises with every vehicle that clears without stopping and drops on
  long waits. "Green wave": one vehicle crossing 3+ junctions without stopping gives a bonus.

## Vehicles (each behaves differently)
car; motorbike (short, quick, filters to the front of a queue); tuk-tuk (stops briefly kerbside to pick up);
songthaew (kerb stops, blocks its lane); bus (long, 5x points, patient); truck (slow start, long braking);
ambulance (countdown, must not wait, siren); police chase pair; delivery rider (very impatient, double points);
ice-cream van (slow, raises patience of vehicles nearby); parade (long convoy that must not be split by a red light);
learner driver (hesitates on green).

## Junctions and roads
4-way, T-junction, roundabout (no light; the player meters its feeders), right-turn phase junction (3 phases),
pedestrian crossing with a waiting crowd, railway crossing (train cannot stop; barrier must be down),
bridge that opens for boats, one-lane bridge/soi (alternating), bus lane.

## Events / modifiers
rain (longer braking), night (vehicles visible mainly by headlights), power cut (a junction goes dark; tap fast to restart),
flooded lane, roadworks, broken-down car, football-crowd surge, school time (many pedestrians), market street (tuk-tuks),
fog. Events are telegraphed by icon at least 3 s ahead.

## Player tools (cooldown buttons, bottom bar, max 3 equipped)
traffic officer (runs one junction well for 12 s), freeze (all vehicles stop 4 s), tow truck (clears wrecks instantly),
green wave (aligns one axis green for 6 s), calm (resets patience).

## Modes
1. Campaign: 40 levels in 5 districts of 8; every level introduces or combines a mechanic; level 8 of each district is a boss
   (train rush, stadium night, flood, parade day, total rush hour). 1-3 stars from stated goals; stars unlock districts.
2. Endless: the city grows (1 to 6 junctions) and every 45 s the player picks 1 of 3 random perks (at least 16 perks, some with a
   drawback). Ranked by score.
3. Daily: same seed and modifiers for everyone (Thai date), ranked for the day, unlimited practice, first run counts.
Coins from play buy permanent tool/upgrade levels (5 tools x 3 levels, plus city skins). Endless and daily rankings ignore
permanent upgrades so ranking is fair.
At least 20 achievements.

## Engine and cheating
- `public/js/solo/traffic-core.js`: pure, fixed 30 Hz ticks, seeded RNG, no Date/Math.random/trig, so server replay is identical in every browser.
- Client posts { runId, mode, levelId, seed, loadout, log:[[tick, action, target]] }. Server replays and computes score,
  stars, coins itself; it never trusts client totals. Replay of a 10-minute run must take < 1.5 s and must be bounded
  (max ticks, max actions) so it cannot block the event loop; long replays yield or are chunked.
- Progress lives in soloStats (existing). Duplicate runId is idempotent. Purchases are validated server-side.
- A bot/autoplayer script proves every level is winnable with 3 stars reachable, and that doing nothing loses every level.

## /m (owner rule: every game has it)
Site admin only, rendered only for admins and enforced server-side: unlock levels, add hearts, trigger any event, spawn any vehicle, skip
time, reveal upcoming events. Any run where a game-changing action was used is never recorded. Written to the admin log, never announced.

## UI
- One phone screen at 360x640, 360x740 and 390x844, no scroll while playing; landscape and desktop also work. Touch targets >= 44px.
- Visual-first: icons, not sentences. First three levels teach by a pulsing hand on the junction, no text tutorial.
- MD3 (Apache-2.0) components with the site tokens; brand red. No cream/beige/earth tones, no green or teal THEME (signal lights
  themselves are naturally green). No thick outlines or toy UI. City art: cool asphalt, blue-grey buildings, vivid vehicles.
- Art: Kenney City Kit (Roads) and car packs, CC0, rendered top-down to sprites, or original canvas art of equal quality. Record licences in
  public/assets/games/solo/traffic/CREDITS.md.
- Juice: smooth easing, headlights, rain, tyre marks, screen shake on crash (respect prefers-reduced-motion), combo pop, haptic tap.
- Sound through the site's existing sound helper: engines hum low, siren, horn when impatient, light click, crash. Mute works.
- Auto-pause when the tab is hidden; resume with a 3-2-1.
- 60 fps target on a mid phone with 60 vehicles.

## Integration
games/solo/traffic.js, views/solo/traffic.ejs, public/js/solo/traffic-core.js + traffic.js, cover.jpg, SEO content, how-to-play entry,
admin logs, smokes in scripts/test-release.js (rules: engine/levels/replay; website-browser: mobile play).

## Non-goals
No multiplayer, no real money, no level editor.

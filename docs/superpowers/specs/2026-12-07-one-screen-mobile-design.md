# One-screen mobile boards (every game)

Date: 2026-12-07 · Status: requested by owner ("ไม่ให้เลื่อนขึ้นลงเพื่อเล่นเกม ให้ครบจบในหน้าจอเดียว")

## Why
Players sit at one table, one phone each. Today most boards are long pages: you scroll
down to find your action, scroll up to see your role, and miss what is happening.
The owner wants every game playable on one phone screen with no vertical page scrolling.

## Rule
On a phone (≤640px wide; verify at 390×844 and 360×740), during every phase where a player
acts or watches play, `document.scrollingElement.scrollHeight <= window.innerHeight + 1`,
and the phase's primary action (the button that moves the game forward) is fully inside the viewport.
Desktop (≥641px) is unchanged.

Allowed exceptions: the end-of-game results/scoreboard screen and long logs may scroll
*inside* their own panel, never the page.

## Pattern (reference implementation: views/spyfallBoard.ejs, the "มือถือ: กระดานพอดีจอเดียว" block)
1. Page shell is a `100dvh` flex column; `html`/`body` overflow hidden on phones.
2. Top bar is ONE row of 44px icon buttons (exit, round/score chip, role/hand sheet, help, players, chat).
   Hide room name, subtitles, kickers and chips that repeat what the "now" bar says. Move the floating
   chat button into the top bar so it never covers the primary action.
3. A one-line "now" bar (what to do + timer) under the top bar.
4. The play area takes the remaining height (`flex:1; min-height:0`).
5. Secondary panels — role card, history/log, rules, full scoreboard, location lists, hand details —
   become a bottom sheet (fixed, max-height ~88dvh, backdrop, ✕) opened from a top-bar button.
   During a "look at your role" phase the role card may fill the play area instead.
6. Player lists become a compact 2-column grid (avatar | name / small tag), ≥44px tall.
7. The primary action is pinned to the bottom of the play area (`margin-top:auto`); explanatory
   notes under buttons are hidden on phones.
8. Touch targets stay ≥44px; text ≥0.8rem.

## Constraints
- No game-rule, engine, socket or scoring changes. View/CSS/client-JS only.
- Do not edit shared files (public/js/partyPlay.js, public/css/uiFeedback.css, views/layouts/*,
  public/js/chatPanel.js, app.js) — scope changes to the game's own board view and its own client JS/CSS.
- Keep the existing palette of each game (no recolouring), except never introduce green/teal themes,
  cream/beige/brown, or washed-out styles.
- Card games whose table already fits (hand + pile + action) need only verification, not redesign.

## Verification per game
- Extend (or add) the game's browser test so every playable phase asserts the no-scroll rule and
  primary-action visibility at 390×844, and screenshot each phase.
- Look at the screenshots; fix anything clipped, overlapping, or unreadable.
- Run the game's existing smoke/browser tests.

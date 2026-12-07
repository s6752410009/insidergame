# Spyfall UX: question prompts and a tighter board

Date: 2026-12-06 · Status: approved by owner

## Why
Players who know the rules still stall when it is their turn to ask: the board says
"ตาคุณถาม — เลือกคนแล้วถามเขา" and nothing else, so they must invent every question.
The header is also so tall that the "what to do now" area and the Q&A sit far below the fold,
and the spy's 36-tile location grid sits above the Q&A.

## Goals
- The asker always has something to say: 3 suggested questions + a reshuffle button.
- The answerer gets one short line: answer vaguely, don't name the place.
- What-to-do-now and Q&A are visible without scrolling on a 390×844 phone.

## Non-goals
- No rule, vote, scoring or timer changes.
- No per-location questions.
- No first-time tutorial (owner: most players already know the rules; repeated tips are annoying).

## Anti-goals
- Suggestions must never leak role or location: every asker (spy or citizen) sees the same
  generic pool, chosen client-side, so the prompt itself carries no information.

## Approaches considered
- **Generic question pool, client-side (chosen).** Works for any location, cannot leak, no server change.
- Per-location question lists. Rejected: citizens' prompts would hint the location to a spy reading over shoulders or hearing them, and it needs ~36× the content.
- Server-pushed shared question per turn. Rejected: needs engine change for no player-visible gain.

## Design
1. `public/js/spyfallQuestions.js`: ~50 Thai generic questions. During `discussion`, when it is
   my turn to ask, show 3 random ones as tappable cards (tap = highlight it so I can read it out) and a 🔄 button.
2. When I was just picked to answer, a small hint line: "ตอบกลาง ๆ อย่าเฉลยสถานที่".
3. Header collapsed to one compact row (title/round + icon buttons); the "ตอนนี้" bar and Q&A come first.
4. Spy's location grid moves below Q&A inside a collapsible section (open by default on the guess step).

## Left to the builder
Exact markup/CSS within the existing board style; question wording.

# ปริศนาฆาตกรรม (mystery): story game for friends at one table

Date: 2026-12-07 · Status: approved by owner 2026-12-07 (seed cases and Groq pool both in v1)

## Why
The owner wants a story game. The site's strength is friends at one table, one phone each, playing
deduction games (Insider, Spyfall, Werewolf). Solo games get little play. A murder-mystery party game
adds a story to that strength: every player gets a character and a secret, the table hears the case
unfold, argues, and votes on the killer.

## Goals
- 4–8 players, one phone each, sitting together. One game takes 20–30 minutes in 3 chapters.
- The system runs the game: roles, chapter flow, timers, clue reveals, the vote and the reveal.
  Nobody has to host or prepare. Everyone plays.
- Each chapter one player is picked as **narrator** and reads the chapter aloud from their phone.
  This keeps the table talking. Narration holds only public information, so anyone, the killer
  included, can narrate. Reading aloud is optional: every phone also shows the same text.
- Cases are fresh: an AI (Groq) writes new cases into a **verified pool** ahead of time. A case enters
  the pool only after automatic checks prove it is solvable. Games draw from the pool instantly.
- A group does not get a case any of its players has already played (reuse managers/contentMemory.js).

## Non-goals (v1)
- Live AI generation while players wait.
- Admin case editor. Bad cases are removed by player reports and the admin can delete by id later.
- Voice/TTS, images per case, remote (non-table) play tuning, bots.
- Scoring into seasons/wallet beyond the existing per-game stats.

## Anti-goals (failure even if it works)
- A case that cannot be solved from its clues, or is solved by chapter 1.
- One player sitting out (no human game master).
- Any waiting at the table for AI.
- The Groq key in the repo (the repo is public).
- Long scrolling boards: must follow docs/superpowers/specs/2026-12-07-one-screen-mobile-design.md.

## Approaches considered (owner picked C)
- **A. Hand-written cases only.** Highest quality, but repeats once a group has played them all.
- **B. AI writes a case live when the game starts.** Always fresh, but 10–30 s waits and no
  protection against an unsolvable case mid-game.
- **C. AI writes cases into a verified pool ahead of time, with hand-written fallback (chosen).**
  Fresh cases, instant start, and broken cases never reach players. Cost: a generation pipeline
  and a verifier.

## Game design

### Roles
- **Killer (ฆาตกร):** 1 player. Knows they did it, has an alibi story to defend, and a secret
  objective: avoid the majority vote.
- **Suspects (ผู้ต้องสงสัย):** every other main character. Each has a public bio, an alibi and a
  personal **secret** that makes them look guilty (red herring) and that they would rather hide.
  They are innocent and win if the killer is caught.
- **Witnesses (พยาน):** only when there are more players than the case's main characters. A witness
  holds one private clue per chapter and is on the innocent side.

A case defines 5 main characters (killer included) plus 3 witness slots. With 4 players the
system uses the killer plus 3 suspects; the unused suspects become non-player characters that are
mentioned in the story. With 6–8 players the extra players are witnesses.

### Flow
1. **Role reveal:** each phone shows the case title, setting, victim, and the player's character
   card: who you are, your alibi, your secret, and what you know. "Hold to view" like Spyfall.
2. **Chapter 1–3:** the narrator's phone shows the chapter text in large type with "อ่านจบแล้ว ▶".
   Everyone else sees "ฟัง <name> อ่าน" with the text available. After the narrator taps (or 60 s),
   public clues for the chapter appear on all phones. Each player also gets that chapter's private
   clue (if any), to share or keep. Discussion timer runs (default 5 min, room setting 3–8 min).
   Players can tap "พร้อมไปต่อ" and a majority ends discussion early (like Werewolf skip).
   The majority counts every seat that has not left, locked phones included; the timer covers absent players.
3. **Vote:** after chapter 3, each player secretly votes for one character. Two-step select then
   confirm, like Spyfall.
4. **Reveal:** the result, the killer's identity, and the **solution story** that explains which
   clues proved it. The narrator for the reveal is the last player who has not narrated.
   Buttons: play again, back to lobby, "คดีนี้ไขไม่ได้" (report).

### Winning
- Innocent side wins if the character with the most votes is the killer. A tie counts as not caught.
- The killer wins otherwise.
- Per-player stats: games, wins, times caught as killer, correct votes (statsManager pattern).

### Narrator rotation
Narrators are picked so no player narrates twice before everyone has narrated once
across the 3 chapters plus the reveal. If the narrator is offline or locked, any player can tap
"อ่านแทน" and the role passes to them.

## Case data
One case is a JSON document. The same schema is used for AI cases and hand-written cases.

```
{
  id, title, setting, era, tone,                 // tone: "classic" | "comedy" | "ghost"
  victim: { name, description },
  intro: string,                                  // narrator text for the role-reveal / opening
  characters: [                                   // exactly 5
    { id, name, role, publicBio, alibi, secret, isKiller, motive }
  ],
  witnesses: [ { id, name, role, publicBio } ],   // exactly 3
  chapters: [                                     // exactly 3
    {
      narration: string,
      publicClues: [ { id, text } ],
      privateClues: { <characterOrWitnessId>: { id, text } }
    }
  ],
  solution: { killerId, explanation, keyClueIds: [ ... ] }
}
```

Content rules: Thai language, fictional people and places only, no graphic gore, no sexual content,
no real brands or public figures, suitable for a mixed group of adults.

## Case pool

### Storage
A `MysteryCase` store following the soloStatsManager / contentMemory pattern: MongoDB when
connected, else `data/mysteryCases.json`. Each case record: `{ id, source: "ai" | "seed", status:
"verified" | "rejected" | "reported", case, checks, createdAt, plays, reports }`.

Hand-written seed cases (3, written by Claude for v1) live in `data/mystery/seed/*.json`, are
committed, and are always available as fallback.

### Generation (Groq)
- A server background job keeps at least **12 verified AI cases** in the pool. It runs at startup and
  after any case is drawn, one generation at a time, and only if `GROQ_API_KEY` is set.
  With no key the game runs on seed cases only.
- Writer model: `openai/gpt-oss-120b` with JSON output. The prompt gives the schema, content rules,
  a randomly drawn setting/tone seed (to keep cases varied), and one seed case as an example.
- Rate limits and errors back off; generation never blocks a game.

### Verification (a case must pass all)
1. **Schema check in code:** exact counts (5 characters, 1 killer, 3 witnesses, 3 chapters), all ids
   unique and resolvable, `keyClueIds` exist, text lengths within limits (narration fits one phone
   screen), Thai script present.
2. **Solve test:** a separate solver call (`qwen/qwen3.8-27b`, different prompt) gets only what the
   players would collectively know after chapter 3 (intro, bios, alibis, all clues, but no
   `isKiller`, `motive`, secrets marked as such, or solution) and must name the killer. Run twice;
   both must be correct.
3. **Not-too-easy test:** the solver given only chapter 1 information must not name the killer
   with high confidence (or must name a wrong suspect).
4. **Content check:** the writer output passes a keyword filter for the content rules.
Failed cases are stored as `rejected` with the reason, for tuning prompts.

### Drawing a case
At game start: pick a verified case none of the seated players has played (contentMemory mode
`mystery`), preferring fewer plays. Else the least-recently-seen one. Seed cases are in the same
selection. Cases with 3+ distinct-player reports become `reported`; AI cases then leave the pool, seed cases stay drawable (they are the whole pool while AI refill is off) and keep the `reported` status for the admin.

## Integration (follows existing games)
- `games/mysteryEngine.js` with the engine interface used by partyEngine/spyfallEngine
  (createInitialState, startGame, …, buildClientState, autoResolvePhase, handlePlayerLeft).
- Register in `games/engineRegistry.js` (mode `mystery`, aliases ปริศนาฆาตกรรม, murder, mystery).
- Wire into roomManager settings, lobby/roomList cards, howToPlay, seoContent, statsManager, admin
  observer, like Spyfall.
- `views/mysteryBoard.ejs`: one-screen mobile layout per the one-screen spec, grey/red palette
  with gold for "your turn", no green/teal. Character card and clue list in bottom sheets.
- `managers/mysteryCaseManager.js` for pool, generation and verification.
- Groq key: production env `GROQ_API_KEY` in Coolify; locally `~/.config/insidergame/groq.key`.
  Never committed or logged.
- Screen-lock hold already covers this game (in-game offline hold in roomManager).

## Tests
- Engine unit smoke: roles per player count 4–8, chapter flow, narrator rotation, vote and win rules,
  offline narrator handoff.
- Case validator tests on the seed cases and on deliberately broken cases.
- Pool tests with a mocked Groq client: refill, reject on failed solve test, report removal,
  draw avoids seen cases.
- Socket play smoke for 4 and 8 players, and a 390×844 browser test asserting the no-scroll rule
  in every phase (screenshots reviewed).

## Decisions made after the builder check (Claude's calls, owner may override)
- **Clues and solvability:** every `solution.keyClueIds` entry must be a public clue. The solve test sees
  only public information. Private clues are flavour and pressure; clues of unseated characters are dropped.
  This keeps every case solvable at any player count even if players hide their private clues.
- **Sharing a private clue:** a "เปิดให้ทุกคนเห็น" button adds it to every phone's clue list with the
  sharer's name. Players may also just say it aloud or keep it.
- **Vote options:** the 5 main characters (seated or not), minus the voter's own character. Witnesses
  cannot be voted for.
- **Reveal narrator:** a random player who has not narrated yet; if everyone has, a random player.
- **Pool refill:** the target is 12 verified AI cases that have never been drawn (`plays = 0`). The pool keeps
  growing; nothing is deleted. Generation is capped at 40 attempts per day to stay inside Groq limits.
- **Models:** writer `openai/gpt-oss-120b`, solver `qwen/qwen3.8-27b` (both listed by the owner's key on
  2026-12-07); if the solver model returns a model-not-found error, fall back to `openai/gpt-oss-20b`.
- **Killer leaves mid-game:** the game ends and the innocent side wins (same as Spyfall when the spy leaves).

## Left to the builder
- Exact prompt wording, length limits, timer defaults within the stated ranges.
- Card visuals within the stated palette; cover art via the HTML→JPG cover script pattern.
- Whether verification calls run in parallel.

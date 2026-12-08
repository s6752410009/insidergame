# Mystery Visual Redesign Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development. Steps use checkbox (`- [ ]`) syntax.

**Goal:** Make ปริศนาฆาตกรรม readable at a glance: every character, witness, and victim gets a 3D portrait, and long text becomes short visual cards and bubbles.

**Why:** The user (owner) played it and said: "เล่นยังงงๆ ไม่มีตัวละคร ไม่มีรูป การสื่อสารไม่มีเลย มีแต่ text เยอะๆให้อ่าน". Right now every person is a letter in a grey circle, and the reveal screen is a wall of prose.

**Approach (chosen by user, option ก):**
- Portraits come from Fluent Emoji 3D people (Microsoft, MIT). That is the same art family as the site's existing avatars in `public/assets/avatars`.
- Layout follows Material Design 3 cards, chips, and carousel (m3.material.io, Apache-2.0). Keep the current dark grey, red, and gold palette.
- Rejected: AI-painted portraits (inconsistent across cases, heavy on phones, need new art per case). Rejected: text-only restyling (no characters).

**Tech Stack:** Node/Express, Socket.IO, EJS, jQuery client (`public/js/mysteryBoard.js`), Playwright smoke tests, `cwebp` for image conversion.

## Global Constraints
- Work in `/Users/nursego/Developer/insidergame-main` on `main`. Never touch `/Users/nursego/Developer/insidergame` or the iCloud copy.
- Commits end with `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`. Do not push or deploy.
- Palette: no green or teal, no cream, beige, or brown, no neo-brutalism. Keep the existing CSS variables in `views/mysteryBoard.ejs` (`--bg #121418`, `--card #1d2026`, `--red #e53935`, `--gold #ffd66b`).
- Every phase must fit one phone screen (390×844) without page scroll. Only inner boxes may scroll. Primary button in the dock stays fully visible.
- No tutorials or onboarding overlays.
- Portrait images are served at `/assets/games/mystery/people/<key>.webp`. Size is 160×160 WebP, each file ≤ 20 KB. The folder also holds the upstream MIT `LICENSE.txt` with a source line, like `public/assets/avatars/LICENSE.txt`.
- The `portrait` field is OPTIONAL in the schema, so AI-generated or older cases keep working. A missing or unknown key falls back to the current initial-letter circle. Every seed case must set it for all 5 characters, all 3 witnesses, and the victim.

## Review Focus
1. A case without `portrait` (AI refill, old data), or a key not in the catalog. The board must render initials and must never show a broken image. Pin this in Task 3's browser test by deleting one portrait from the state.
2. Long Thai names, 8 seats, or a 6-character narration chunk on a 360px-wide phone. Nothing may be wider than the viewport and the dock may not be pushed off-screen. Covered by the existing `browser-mystery-mobile.js` measurements, which must keep passing.
3. Name matching in narration bubbles. Short name cores (≤1 Thai character, or a prefix only, like "ป้า") must never match. Pin this with a unit test of the pure splitter.
4. A secret leaking through portraits. Portrait keys are public, and the killer's portrait must look like everyone else's until finished. No `isKiller` styling before the `finished` phase.
5. Screen readers. Each `<img>` gets `alt` = the person's name. Decorative duplicates get `alt=""`.

---

### Task 1: Portrait asset catalog

**Files:**
- Create: `games/mystery/portraits.js`
- Create: `public/assets/games/mystery/people/*.webp` and `LICENSE.txt`
- Create: `scripts/build-mystery-portraits.js` (re-runnable download and convert script; documents the source paths)
- Test: `scripts/smoke-mystery-portraits.js` (add npm script `smoke:mystery:portraits` and add it to the `rules` group of `test:release`; find how other mystery smokes are registered in `package.json` / the release runner)

**Interfaces — Produces:**
- `games/mystery/portraits.js` exports `PORTRAIT_KEYS` (a frozen array of strings) and `isPortraitKey(key) → boolean`.
- The client duplicates nothing. It builds the URL `'/assets/games/mystery/people/' + key + '.webp'`.

**Catalog:** use the Fluent Emoji 3D PNGs from `https://raw.githubusercontent.com/microsoft/fluentui-emoji/main/assets/<Folder>/<Skin>/3D/<file>.png`. Use the `Medium-Light` skin tone where the emoji has skin tones, otherwise `3D` directly. Verify each folder name exists (GitHub tree API or HEAD request) before relying on it. Resize to 160×160 with `sips`, then `cwebp -q 80`. Keys are kebab-case. Provide at least these keys. If one cannot be found, pick the nearest emoji and note it.
`old-man 👴, old-woman 👵, man 👨, woman 👩, young-man 👦(boy) , young-woman 👧(girl), bearded-man 🧔, blond-man 👱‍♂️, blond-woman 👱‍♀️, man-cook 👨‍🍳, woman-cook 👩‍🍳, man-doctor 👨‍⚕️, woman-doctor 👩‍⚕️, policeman 👮‍♂️, policewoman 👮‍♀️, guard 💂, detective 🕵️, man-farmer 👨‍🌾, woman-farmer 👩‍🌾, man-office 👨‍💼, woman-office 👩‍💼, man-student 👨‍🎓, woman-student 👩‍🎓, man-singer 👨‍🎤, woman-singer 👩‍🎤, man-artist 👨‍🎨, woman-artist 👩‍🎨, man-mechanic 👨‍🔧, man-teacher 👨‍🏫, woman-teacher 👩‍🏫, man-technologist 👨‍💻, woman-technologist 👩‍💻, man-pilot 👨‍✈️, construction-worker 👷, man-tuxedo 🤵, woman-veil 👰, woman-headscarf 🧕, man-turban 👳, man-cap 👲, man-scientist 👨‍🔬, woman-scientist 👩‍🔬, man-judge 👨‍⚖️, man-firefighter 👨‍🚒, person-lotus 🧘 (monk / meditating), prince 🤴, princess 👸`.

- [ ] Step 1: Write `smoke-mystery-portraits.js`. It asserts: `PORTRAIT_KEYS.length >= 40`; keys are unique kebab-case; each `public/assets/games/mystery/people/<key>.webp` exists, starts with RIFF/WEBP magic, and is ≤ 20480 bytes; `LICENSE.txt` exists and contains "MIT"; `isPortraitKey('old-man') === true`, `isPortraitKey('nope') === false`, `isPortraitKey(undefined) === false`. Run it and watch it fail.
- [ ] Step 2: Write the build script, run it, and write the catalog module. Run the smoke until it passes.
- [ ] Step 3: Commit `feat(mystery): add Fluent 3D portrait catalog for case characters`.

### Task 2: Portrait field in schema, engine views, seeds, and AI prompt

**Files:**
- Modify: `games/mystery/caseSchema.js`. `validateCase` accepts an optional `portrait` on each character, each witness, and on `victim`. If present it must satisfy `isPortraitKey`; otherwise error `<label>.portrait: unknown portrait "<key>"`. `publicView` passes `portrait` through for characters, witnesses, and the victim (check how the victim reaches the client).
- Modify: `games/mysteryEngine.js`. Every client-facing person object (`me`, the reveal `characters`, `voteOptions`, the killer in reveal, roster) carries `portrait` when the case has it. Grep for every place `name`/`role` are copied out of the case.
- Modify: `games/mystery/prompts.js`. The AI output schema gets an optional `portrait` with an enum of `PORTRAIT_KEYS` on characters, witnesses, and the victim. Add one line in the instructions: "choose the portrait that matches the person's age, gender and job".
- Modify: `data/mystery/seed/*.json` (7 files). Give every character, witness, and victim a fitting portrait key, judged from name prefix, role, and bio (age and gender). Within one case, no two people share a key, so they can be told apart. The victim's key may repeat a suspect's.
- Modify: `scripts/smoke-mystery-cases.js`. Every seed person and victim has a valid portrait, with no duplicates among the 8 people in a case. `validateCase` rejects an unknown portrait and accepts a missing one.
- Modify: `scripts/smoke-mystery-engine.js` (or the closest engine smoke). Client state for a seed game exposes `portrait` on `me`, `characters[]`, `witnesses[]`, `voteOptions[]`, `case.victim` and, in finished, `reveal.characters[]`.

- [ ] Step 1: Add the failing assertions to both smokes, then run them and watch them fail.
- [ ] Step 2: Implement the schema, engine, and prompt changes, then the seed data.
- [ ] Step 3: Run `npm run test:release -- rules` and the mystery smokes, which must all pass.
- [ ] Step 4: Commit `feat(mystery): portraits for every case character, witness and victim`.

### Task 3: Visual board

**Files:**
- Modify: `public/js/mysteryBoard.js`, `views/mysteryBoard.ejs` (bump `mysteryBoard.js?v=`)
- Create: `public/js/mysteryText.js`, a UMD pure helper (works in the browser as `window.mysteryText` and in Node via `require`). Load it before `mysteryBoard.js`.
- Test: `scripts/smoke-mystery-text.js` (npm `smoke:mystery:text`, in the `rules` group). Extend `scripts/browser-mystery-mobile.js`.

**Interfaces — Produces (`mysteryText`):**
- `nameCores(name) → string[]` gives the match tokens for a person, such as `"ป้าบุญ"` → `["บุญ"]` and `"ภัทร ศรีธาราวงศ์"` → `["ภัทร"]`. It strips the same honorific prefixes as `initial()` in mysteryBoard.js. It drops cores shorter than 2 code points.
- `splitStory(text, people) → [{ text, personId|null }]`. It splits on whitespace into chunks of about 50–130 characters. It never cuts inside a `"…"` quote and never produces an empty chunk. Each chunk's `personId` is the first person (in `people` order, as `{id,name}`) whose core appears in the chunk, or `null`. The chunks joined with a space equal the input with its whitespace normalized.

**Visual spec (MD3 cards, chips, and horizontal carousel):**
- `portrait(person, size, opts)` renders a circular `<img class="my-face" src=… alt=name>` on a tinted ring. The ring colour comes from a deterministic hash of the id into a non-green palette: red, amber, blue, indigo, violet, pink, grey. If there is no key, or on `onerror`, fall back to the initial circle. This replaces every `.my-initial` usage.
- **Reveal:**
  - The case card holds the title, then the victim row: portrait greyed (`filter: grayscale(1)`), a 🕯️ tag, and the name.
  - Then a row "ผู้ต้องสงสัย" with 5 small portraits (44px) and first names under them.
  - Then MY character card with a large portrait (88px), name, and role chip. The bio is clamped to 2 lines. The hold-to-peek secret stays.
  - The story becomes a horizontal scroll-snap carousel. The first card is 📍 setting and era. Then come `splitStory(intro, characters+witnesses)` cards, each with the matched person's portrait or a 📖 icon. Dots or "1/5" show position.
  - The prose block is removed from reveal.
- **Narrate:** the narration renders as a vertical list of bubbles from `splitStory(narration, …)`. A bubble with a person shows their 36px portrait on the left. A bubble without one has no avatar and is styled as narrator text. The reader view keeps the large font. The listener view keeps the narrator's avatar header. The inner box scrolls; the page does not.
- **Discuss:** a compact suspects strip of 5 portraits at the top, with seat-owner names. Tapping one opens the clues sheet. In each clue card, show up to 2 mini portraits (24px) of people the clue mentions (via `nameCores`) next to the tag.
- **Vote:** tiles use a 56px portrait in place of the initial. The selected tile gets a red ring.
- **Finished:** the killer card shows a 72px portrait with a red ring and 🔪. Roster rows use portraits, the killer's with a red ring. The solution explanation is split into bubbles with `splitStory`, like narrate.
- **Sheets:** the person lists use portraits.

- [ ] Step 1: Write `smoke-mystery-text.js` with these cases:
  - `nameCores('ป้าบุญ')` deep-equals `['บุญ']`; `nameCores('คุณ')` deep-equals `[]`.
  - For every seed's intro, every chapter narration, and every solution explanation: the joined chunks equal the normalized text; every chunk is ≤ 160 chars except an unbreakable quote; there are no empty chunks.
  - A crafted text mentioning "ภัทร" yields `personId` `'phat'`.
  - A text containing "บุญคุณ" with only a person "ป้า" yields no match.
  
  Run it and watch it fail.
- [ ] Step 2: Implement `mysteryText.js` until the test passes.
- [ ] Step 3: Implement the board changes.
- [ ] Step 4: Extend `browser-mystery-mobile.js`:
  - Assert `.my-face` images exist and have loaded (`naturalWidth > 0`) on the reveal, narrate, vote, and finished screens.
  - Assert the reveal screen has no `.my-prose`.
  - Assert narrate has ≥ 2 `.my-bubble`.
  - Add a case where the state's portrait is stripped (or the img src 404s) and the initial fallback renders with no broken image.
  - Existing viewport and dock assertions keep passing at 390×844 and 360×740.
  
  Save screenshots.
- [ ] Step 5: Run `npm run test:release -- rules` and `node scripts/browser-mystery-mobile.js`, which must both pass.
- [ ] Step 6: Commit `feat(mystery): visual board with portraits, story cards and narration bubbles`.

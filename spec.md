# Specification

> EDITING DIRECTIVE: DEVELOPER AND AGENT EDIT THIS FILE COLLABORATIVELY. THE DEVELOPER MUST REVIEW AND APPROVE ITS CONTENT.

Purpose: Keep a concise, testable description of what the project should do now and how the system is structured to do it.

## Working agreement

Developer: Approve the intended behavior and the system's structure, test directly, understand each part well enough to explain it in your own words, and update this file whenever either changes.

Agent: Read the project documents and inspect the project. Turn the Developer's decisions into acceptance checks without inventing product choices or freezing details that still need testing. Propose structures suited to the project's scope, with their trade-offs, in plain language. Keep the architecture consistent with the actual project and point out where they have drifted apart. Do not restructure the project without the Developer's approval.

When you begin this step, start a fresh chat so its transcript stays clean. For example:

`Read the project documents, inspect the project, and help me specify what the next version should do.`

## Intended experience

Phase 2 MVP (approved 2026-11-09). A player opens the public URL, presses Play, and sees two artworks. Within 10 seconds they choose **Left is AI**, **Right is AI**, **Both**, or **Neither**. A correct answer adds to the streak; a wrong answer or timeout ends the run. After every answer the game reveals which work is AI, credits and links each work's source, and shows what percentage of earlier players judged each work as AI. The personal best is kept on the device.

## Behavior and acceptance checks

Approved for Phase 2:

| Behavior | Counts as working |
|---|---|
| Pair selection | Each round picks an AI chance uniformly in 20–60%; each slot is independently AI with that chance. Over many rounds all four answers occur (about Neither 37%, Left 23%, Right 23%, Both 17%). |
| No answer leak | The round response holds only a round ID and two neutral image URLs. All images are 640×640 JPEGs with no metadata, so shape and file properties don't reveal the answer. |
| Server-checked answer | The server compares the choice with D1 and returns the truth. A second answer to the same round is rejected (409). Unknown rounds (404) and invalid choices (400) are rejected. |
| Timer | 10 s on the client, starting once both images have loaded. The server records any answer later than 13 s after the round was served as a timeout. A timeout ends the run and casts no votes. |
| Crowd stats | Each answer adds one vote (AI or human) per image. The reveal shows "X% of N players got it right" (for AI: share who said AI; for human: share who said human), counted from before this vote, and hides it until an image has at least 3 votes. |
| Streak and best | Streak resets on a new run; best is stored in `localStorage` and the game still works if storage is blocked. |
| One vote per device per image | The browser keeps the IDs of images it has voted on (`localStorage`, up to 5,000) and sends `countLeft` / `countRight: false` for repeats; the Worker then records the answer but adds no vote for that image, and stores `left_counted` / `right_counted` on the round. No device identifier is sent or stored. Missing flags (older pages) count. If storage is blocked (private windows), repeats count. Votes cast before 2026-11-17 can't be de-duplicated. |
| Shared across devices | Two devices playing the deployed URL see each other's votes in the stats. |
| Reports | After a round is answered, each image has a Report button. One report counts per image per round; reporting before answering is refused (409). Each device reports an image once: the browser remembers reported image IDs (`localStorage`) and shows "Already reported" when the image comes up again. At 3 reports an image stops being served. |
| Catalog growth | The ingest job adds new images with no manual review, using only the fixed rules below. It ran nightly until 2026-11-29; now it runs only by hand ("Run workflow"), since the catalog (485 human, 245 AI) is enough. |
| Fixed catalog rules | Human: AIC public-domain painting. AI: the Commons file page names a generator or carries `{{PD-algorithm}}`, and no robot or machine subject (title or page text names a robot, android, cyborg, droid, mecha, mechanical, automaton, humanoid, exoskeleton, steampunk, clockwork, cybernetic or cyberpunk subject, or the title says machine; Developer, 2026-11-17: too easy to spot). Both: free license, JPEG/PNG/WebP, no more than 1.6:1 before the square crop, no "not artwork" title words. Every refused source is recorded and never fetched again. |
| Image checks | After normalization: refused if its dHash is within 6 bits of any stored image (near-duplicate), or if Tesseract reads 3 or more confident words (text). `--recheck-images` applies the same checks to the active catalog. |
| Logo | The logo is on the start screen, at the top of the clock post on desktop (75 px), at the start of the top row on phones (36 px), and as a square icon in the browser tab. The clock-post logo, labelled "◂ Menu", goes back to the start screen from any game screen (a page reload, so every mode starts clean); it asks first only when leaving would end a solo streak or drop the player from a room (Developer, 2026-12-06). |
| Cost | The whole system runs on free tiers with no payment method: Cloudflare Workers + D1 and GitHub Actions. |

Approved for Phase 3 (2026-11-16):

| Behavior | Counts as working |
|---|---|
| Difficulty tiers | Every image has tier 1 (easy), 2 (medium) or 3 (hard), set by fixed rules in `ingest.py`. Human: AIC `is_boosted` (famous) = easy, `has_not_been_viewed_much` = hard, other = medium. AI: Commons upload year 2022 or earlier = easy, 2023 = medium, 2024 or later = hard. `--retier` applies the rules to existing images. |
| Difficulty ramp | The page sends its streak with `/api/round`. Each slot picks a tier with odds by streak (easy/medium/hard): 0 → 50/30/20, 5 → 30/45/25, 10 → 15/40/45, 15+ → 10/25/65, linear in between. If the tier has no image of the needed kind, any tier is used. A local run of 1,000 rounds per streak matches the odds within a few percent. |
| Tier growth | The nightly human picks rotate through the three AIC groups, so each tier grows. |

Approved for Phase 3, museum redesign (2026-11-16):

| Behavior | Counts as working |
|---|---|
| Gallery look | Quartz wall, a gold frame per piece, red velvet curtains, wall labels, metal answer plaques (brass, bronze, copper, pewter, each a different finish). All drawn in CSS/SVG, no texture images. Logo recolored to the same palette. |
| Curtain sequence | Start: curtains closed behind the start card. Play: the pair loads, curtains slide open, then the clock starts. After the answer the curtains stay open for the reveal. Next / Play again: curtains slide closed, labels clear, the next pair loads behind them, curtains open. The curtains always slide (Developer: slide, not fade, also with reduced motion). No artwork is visible before its curtain opens. |
| Clock | Between the pieces: an analog face whose hand sweeps once over the 10 s, with the countdown number in the centre (red for the last 3 s). Desktop: streak above the clock, best below. Phone: streak left, best right. |
| Layout | Desktop: frame, clock post, frame in one row; answers at the bottom; the round fits a 1280×800 window without scrolling. Phone (≤ 700 px), top to bottom: a row with the logo, streak, clock and best; the top piece; the answer plaques (2×2, 44 px tall) or the result; the bottom piece. The round fits 390×844 with 307 px artwork, and the reveal may scroll. No horizontal scrolling. |
| No repeats in a run | The page sends the IDs already shown this run (`seen`); the Worker skips them. Repeats are allowed again only if a run has seen every image of a kind. |
| Unservable images | An image that can't be shown is hidden (`active = 0`). In play: if an image fails to load, the page calls `/api/missing`, and the Worker hides the image only if the deployed file is really missing (checked through the `ASSETS` binding, so a player can't hide a working image). The page then loads a different pair, up to 3 tries, before opening the curtains. Nightly: every ingest first checks that each active image is served (`--remote`: over HTTP from the live site; `--local`: the file exists) and hides the rest. `--check-files` runs that check alone. |
| Reveal credit | Human works: title, artist, and a Source link. AI images: no title, artist, or link (Developer, 2026-11-17), except that an AI image whose license requires attribution (CC BY, CC BY-SA) shows a small License link. The Worker sends only what is shown. |
| Developer's own AI images | `ingest.py --add-own DIR --tool NAME` adds the developer's own generated images (pitch: "a small number of images I generate myself"). They pass the same normalization and image checks and are tier 3 (hard). The generator is recorded in the AI evidence (ChatGPT so far; `--set-own-tool` changes it); like other AI images they show no credit. Originals stay in `scripts/raw/` (not in git). |
| Speed bonus | A correct answer within 0.5 s of the clock starting adds +2 bonus points, within 1 s +1. A `+N` badge to the right of the streak number appears with the first bonus of a run (hidden before) and shows the run's total bonus. Points total = streak + bonus, shown in the end-of-run verdict. Best is the best points total (`localStorage`). "New best!" shows once per run, on the answer that first passes the record held at the start of the run, and not when there was no record. Timing is measured in the browser; only this device's best depends on it. Difficulty still follows the streak. |
| Accessibility | Keys L / ← left, R / → right, B both, N neither; visible focus ring; focus moves to Next after the reveal; round start and verdict announced to screen readers; text contrast at least 4.5:1; buttons at least 44 px tall; image alt text neutral until the reveal, then title and artist. |

Approved for Phase 4, multiplayer (2026-11-30):

| Behavior | Counts as working |
|---|---|
| Rooms | From the start card a player with a nickname (up to 16 characters, remembered on the device) creates a **Party** or **Head-to-head** room and gets a 4-letter code (no I or O) and an invite link (`?room=CODE`). Others join with the code. Everyone plays on their own device. The first player is the host; if the host leaves, the next connected player is. |
| Shared rounds | The room picks every pair (same tier ramp, by round number, no repeats in a game) and sends it to everyone. Players load it behind closed curtains; when all have loaded (or after 8 s) the curtains open and the 10 s clock runs. The answer stays on the server until the reveal, which shows the wall labels to everyone and waits: only the host (who made the room) has a Next round button (Final scores after the last round); on phones it floats at the bottom of the screen so the host never scrolls for it. Everyone else sees "Waiting for the host…" (Developer, 2026-12-07; was 7 s then automatic). The host stays host after a reload or dropped connection (rejoin with Join). If the host's connection is gone for 10 s, the other players see "Lost connection to the host. Going back to the menu…" and their page returns to the menu 3 s later (Developer, 2026-12-07; replaced handing host to the next player). |
| Rounds | The host sets 1–50 rounds in the lobby (default 10). |
| Party scoring | Up to 30 players; everyone plays every round. A correct answer scores 500–1000 points (1000 at once, 500 at the end of the clock), a wrong one 0. Each reveal shows your points and place, plus Kahoot-style answer meters: one bar per answer (in the order of that screen's answer buttons, in the button's metal), as tall as its share of the most-picked answer, with the count above it; the correct bar is bright with a ✓ and the others dim; players who didn't answer show as "N no answer". The end shows a podium (ties share a place). |
| Head-to-head scoring | Exactly 2 players. The faster correct answer wins the round; if both are wrong, nobody does. Most round wins after the last round takes the match; equal is a draw. A third player is refused, and nobody can join once the match has started. |
| Reconnect | A reload or dropped connection rejoins with the same score (player ID kept for the tab session); the page retries up to 8 times. A party can be joined mid-game. |
| Multiplayer and stats | Multiplayer answers don't count toward the crowd stats. Nicknames exist only in the room. |
| Multiplayer reports | In a room's reveal only the host has Report buttons, whether or not they play along (Developer, 2026-12-07). The room files the report like solo (`fileReport` in catalog.js, 3 to hide), under a stand-in round `room-<game id>-<round>` that holds no votes, so each image counts once per room round. The host's browser remembers reported images, as in solo. |

Approved for Phase 5 (2026-12-06):

| Behavior | Counts as working |
|---|---|
| Tiers from votes | `ingest.py --retier-votes` re-tiers every active image with 5+ votes by the share of players it fooled (judged an AI image human, or a human work AI): under 25% easy, 25–50% medium, over 50% hard. Images with fewer votes keep their rule tier. `--retier` (rules) ends by applying the vote tiers again, so votes always win. |
| Most Fooling gallery | A button on the start card opens the 10 active AI images (5+ votes) that the largest share of players judged human-made (AI only, Developer 2026-12-06: mixed lists fell below 50% fooled fast). An image this device has seen revealed (solo or multiplayer; `localStorage` list `pencilslop-seen`, seeded from earlier votes) shows the picture, AI-generated or Human-made, title and artist for human works, and "% of N fooled". The rest show closed curtains, rank and share; the server (`POST /api/fooling` with the seen IDs) sends no image or answer for them. "N of 10 found" counter; Escape or Back closes. |
| Countdown | Party and Head-to-head only: a large 3-2-1 over the closed curtains before round 1 of a room's first game; answers are refused until it ends. Play again (same room, same people) and solo runs start without it (Developer, 2026-12-07). |
| Party streak flame | A player with 3+ correct answers in a row gets "🔥N in a row!" in their result line, and the reveal lists up to 5 players on a streak ("On fire: Ana 🔥4"). Kept by the room, reset by a wrong answer or no answer. |
| Topic runs (solo) | Started from the topic buttons below (the API still takes any 2–40 character topic). The Worker returns the 60 closest AI and 60 closest human images by title meaning (Workers AI embeddings, `src/topics.js`), as one list closest-first. Each slot still picks AI or human with the normal odds, then one of the 5 closest unseen matches of that kind; when those run out the run continues with normal picks. Tiers don't apply. Generator names and other giveaways ("Midjourney", "SDXL", "AI generated", file numbers) are removed from titles and from the search before matching; a search with nothing left ("AI generated") is refused. The clock post shows the topic in place of Best, topic runs never change the best score, votes count as usual. Play again keeps the topic. |
| Topic buttons | Ten topic buttons below Play, under "Or pick any topics, then Play" (ruins, city, forest, the sea, war, space, portraits, flowers, ships, night); there is no typed search (Developer, 2026-12-07). Each toggles on (grey, with a tick) and off. Several topics mean "or": a round's images can fit any of them (each topic's closest matches are taken in turn). The clock post shows one topic's name, or "N picked" with the list ("the sea or night") as its tooltip, so nothing is cut off. Play again keeps them. Chosen 2026-12-07 by checking 25 topics against the live catalog: these had the most on-topic AI matches. Known limit: AI titles are often vague, so even these have only about 2–6 on-topic AI images; later AI picks drift off-topic while human picks stay on-topic, which a player could read as a hint. Developer chose buttons without extra filtering; matching by image content (a vision model) would fix it but costs more than a day's free AI allowance. |
| Phone start card | Fits a phone screen without scrolling in any direction: a compact layout below 700 px (smaller logo and heading, tighter spacing), and on short screens gallery.js scales the card down (CSS zoom) to fit, no smaller than 0.7 (then it scrolls). The lobby gets the same: a compact phone layout plus scale-to-fit, refitted as players join. The Join button sits inside the right end of the room-code box (Developer, 2026-12-07). |
| Room QR code | The lobby shows the room's invite link (`?room=CODE`, which fills in the code) as a QR code under the room code, captioned "Scan to join". Drawn in the browser as SVG by `public/vendor/qrcode.js` (qrcode-generator 1.4.4 by Kazuhiko Arase, MIT license, kept unmodified with its header); nothing is sent to an outside service (Developer, 2026-12-07). |
| Play along (Party host) | The Party lobby gives the host a "Play along" checkbox, ticked by default. Unticked, the host's screen is a big display for a projector or TV: it shows the pair, the clock, "N of M answered", the reveal with meters and the leader, and keeps the Next button, but has no answer buttons, isn't scored, isn't in the standings or podium, and the room doesn't wait for it to answer. The lobby tags it "big screen", and Start needs one other player. Head-to-head has no such option (Developer, 2026-12-07). |
| Challenge links (solo) | After a solo run ends, "Challenge a friend" (beside Play again) saves the run on the server (`challenges` table, migration 0006) and opens a popup with the link `/?challenge=ID`, its QR code, Copy link, Share… (the system share sheet, where the browser has one) and Close (Developer, 2026-12-07). The server rebuilds the run from its answered rounds (all correct but the last, so a run can't be made up); the speed bonus is the browser's, capped at 2 per correct answer. The friend's start card says "Ana challenged you: beat 9 points on the same pairs." (name from the nickname field, else "A friend"); Accept challenge plays the same pairs in the same order (topic buttons hidden), the clock post shows "To beat", "You passed Ana!" marks the moment, and past the last saved pair the run keeps going with normal pairs. The end shows who won. A challenge run counts toward Best unless it came from a topic run; Play again retries it; the logo/Menu returns to a normal start (Developer, 2026-12-07). |

## Architecture

### Overview

One Cloudflare Worker serves the game; multiplayer rooms are Durable Objects (`src/room.js`, one per room code, SQLite-backed as the Free plan requires, WebSocket hibernation); a GitHub Actions job grew the catalog (now run by hand only).

```
Browser (public/: index.html, game.js, style.css, img/<id>.jpg)
   |  static files served directly by Cloudflare's asset handler
   |  POST /api/round, /api/answer, /api/report
   v
Worker (src/worker.js) --> D1 database "pencilslop" (images, rounds, reports, rejected)

Nightly (GitHub Actions, .github/workflows/nightly-ingest.yml):
  scripts/ingest.py: fetch candidates -> fixed rules -> normalize -> image checks
                     (duplicate hash, OCR text) -> save to public/img/
                     -> git commit + push -> wrangler deploy -> insert D1 rows
```

### Data and state

- **D1 `images`**: the catalog. It is the source of truth for whether an image is AI, its credit and license, its evidence, whether it is active, its report count, and its vote counts. `topic_vec` holds each title's meaning vector for topic runs (filled by the Worker on the first search after an image is added; migration 0005).
- **D1 `rejected`**: every source refused by a rule or a reject command. The ingest never fetches these again.
- **D1 `rounds`**: every served pair, its timestamp, and its choice once answered. This lets the server check answers and reject repeats.
- **D1 `reports`**: one row per (round, image) report. `images.reports` is the running count.
- **`public/img/`**: the image files, committed to git and deployed as static assets. A file without an `images` row is never served in a round.
- **Browser**: only the current streak, the image IDs seen this run, the topic match list, the timer, and in `localStorage` the personal best and the IDs of images this device has seen, voted on and reported.

### Interaction loop

Play → curtains closed → `POST /api/round` with streak and seen IDs (active images only) → load both images → curtains open → timer starts → player chooses (or the timer ends) → `POST /api/answer` → the server checks, records votes, and returns the reveal → captions show the truth, credit, crowd percentages, and a Report button → Next (if correct) or Play again → curtains close.

### Visual and content rules

- Museum gallery look with the art first (2026-11-16, replaces the Phase 2 quiz-show look). Layout is a column: top line (phone: the logo; desktop: a margin only), then the exhibit (frame, clock post, frame), then the console (answer plaques during a round, result after it). The layout model is described at the top of `public/style.css`; every artwork is a square of side `--art`.
- Colors and sizes are tokens in `public/style.css` (`--wall`, `--ink`, `--gold`, `--velvet`, `--ai`, `--human`, ...).
- Left and right answers sit at the outer ends of the plaque row (top row of the 2×2 grid on phones). On phones, where the pieces stack, every side name reads Top / Bottom instead of Left / Right: plaques, verdict, and image descriptions (`sideName` in `game.js`, same 700 px breakpoint as `style.css`).
- Reveal: a red ring and "AI-generated" label for AI, a green ring and "Human-made" for human. The label text means color is never the only cue.
- Every image goes through the same normalization in `ingest.py`: a 640×640 centre crop, JPEG quality 82, no metadata.
- Logo (Developer's new design, 2026-11-16): `branding/logo.png` is the master (white background, no wordmark; the page shows the name as text beside it). The served files are built from it with the background made transparent, at three sizes of the same design: `public/logo.png` (start screen), `public/logo-mark.png` (header) and `public/favicon.png` (64 px, browser tab). Rebuild all three when the master changes.

### Structure rules

- Server code in `src/`: `worker.js` (solo API and routing), `room.js` (multiplayer rooms), `catalog.js` (pair picking and reveal rules shared by both), `topics.js` (topic matching). Presentation only in `public/`: `gallery.js` (shared screen pieces), `game.js` (solo), `party.js` (multiplayer), `fooling.js` (Most Fooling gallery). Catalog changes only through `scripts/ingest.py`, never hand-written SQL.
- Schema changes are new files in `migrations/`, applied with `wrangler d1 migrations apply`.
- Publish order is images live first, then rows. Always `git pull` before deploying by hand, because the nightly job commits images.
- Images are hidden (`active = 0`), never deleted, so past rounds stay valid.
- Tunable constants (timer, grace period, AI chance range, tier odds, AI tier years, minimum votes, reports to hide, crop size) are named at the top of the file that uses them.

### Decisions and changes

- **Topic search by meaning, on the free tier** (2026-12-06, Developer chose meaning over plain word match). Workers AI `bge-small-en-v1.5` (1,841 neurons per million tokens; free allocation 10,000 neurons a day, shared with any other project on the account). Embedding the whole catalog costs about 20 neurons once; a search well under 1. Vectors are stored 8-bit so a search stays inside the free plan's 10 ms CPU. Trade-off: titles are the only text, many AI titles are vague, and sci-fi subjects are mostly AI images, so a topic like "robot" finds few human matches (the AI/human odds stay the normal ones).
- **Vote tiers replace rule tiers where votes exist** (2026-12-06, Developer approved cutoffs 25% / 50%). On the first live run 161 images had 5+ votes and 118 changed tier, 101 of them to an easier tier: players spot most images more often than the rules predicted.
- **Museum redesign** (2026-11-16, Developer). Replaced the Kahoot-style look with a gallery: frames, curtains, a clock between the pieces. The pitch listed a gallery as one of its branding options.
- **One vote per device without tracking** (2026-11-17, Developer asked for one vote per device per image). The browser remembers its own votes instead of the server storing a device ID: it's equally easy to defeat by clearing storage, but keeps the pitch's "no personal data" promise.
- **Rule-based tiers until votes exist** (2026-11-16, Developer). The pitch planned hand-assigned tiers, but the catalog grows with no manual review, and only 8 images had 3+ votes. Tiers come from source signals instead (museum popularity flags, AI upload year as a proxy for generator quality). Phase 4 is meant to re-rank by how often each image fooled players. Trade-off: upload year is only a rough stand-in for how convincing an AI image is.
- **Single Worker with static assets** (2026-11-09). One deploy, no separate host.
- **Square 640 px crop for all images** (2026-11-09). The first catalog showed every AI image was square and no human one was, which gave the answer away. Trade-off: the edges of non-square works are trimmed.
- **Vote counters on `images`** rather than computing stats from `rounds` each time. Cheap reads; `rounds` still keeps each choice.
- **AI proof must be on the file page** (2026-11-09). Category membership is user-editable and let 4 unconfirmed images in.
- **Automated growth with no manual review** (2026-11-09, Developer). The final catalog has no set size, so review by hand can't scale. D1 replaced `catalog.json` as the source of truth, and player reports were added as the backstop.
- **Free design: no R2, no paid screening** (2026-11-09, Developer has no budget). R2 (images outside the deploy) and Claude vision screening were built and tested locally, then dropped: R2 may need a card and the Claude API is paid. Images stay in the repo as static assets (the free plan allows 20,000 files), and screening is fixed rules plus reports. Trade-off: photorealistic images, text inside images, watermarks without text, and near-duplicates can get in until players report them.
- **Nightly job on GitHub Actions, not a Cloudflare cron** (2026-11-09). The Workers free plan allows 10 ms CPU per run, too little to process images.

# Plan

> EDITING DIRECTIVE: DEVELOPER AND AGENT EDIT THIS FILE COLLABORATIVELY. THE DEVELOPER MUST REVIEW AND APPROVE ITS CONTENT.

Purpose: Track the five-week map, the next build checkpoints, testing, and simplification reviews.

## Working agreement

Developer: Choose priorities, plan only the next few checkpoints in detail, test results directly, and keep the map current.

Agent: Read the project documents and inspect the project. Where practical, keep each checkpoint small enough to run and judge. Do not expand scope or mark the Developer's verification complete.

When you begin this step, start a fresh chat so its transcript stays clean. For example:

`Read the project documents, inspect the project, and help me complete the next checkpoint.`

## Five-week map

As in the approved pitch. Phase 2 (Nov 2–9): MVP deployed to a public Cloudflare URL.

## Checkpoints

Phase 2:

1. [x] Install tooling: Node.js 26.13 LTS and Wrangler 4.159.
2. [x] D1 schema and seed catalog: 10 human (Art Institute of Chicago, CC0) and 10 AI (Wikimedia Commons), normalized to 640×640.
3. [x] API: `/api/round` and `/api/answer`, tested with curl locally.
4. [x] Game page: timer, streak, best, and reveal, tested in headless Edge on desktop and phone sizes.
5. [x] Seed image review. The Developer delegated the choice; the Agent rejected 6 images, listed with reasons in `db/rejected.json`: 2 with DALL·E watermarks, 3 non-artworks (infographics, a photograph), and 1 framed photo that hints human. Replacements were fetched and checked by eye.
6. [x] Deploy: Cloudflare login, create the remote D1 database, load the schema and seed, `wrangler deploy`. Live at https://pencilslop.pencilslop.workers.dev
7. [x] Phone test on the public URL. The Developer confirmed "it works on phone" (2026-11-09). The network check was done by the Agent in headless Edge: the browser's round response holds no answer. A Developer DevTools check is still open.

Phase 2, automated catalog (approved 2026-11-09):

8. [x] D1 migrations (`active`, `reports`, `added_at`, `screening`; `rejected` and `reports` tables). Applied live; 254 rows and their votes kept.
9. [x] Worker: serve active images only; `/api/report` with auto-hide at 3 reports.
10. [x] `scripts/ingest.py` (fixed rules, publish order) and the nightly workflow.
11. [x] Developer: create a Cloudflare API token and add the two GitHub secrets, then trigger one manual workflow run.
12. [x] Logo on the page: full logo on the start screen, mark-only version in the header and browser tab (checked in headless Edge).
13. [x] Free image checks: near-duplicate (dHash) and text (Tesseract), calibrated, in ingest and `--recheck-images`; migration 0003 applied live. Obsolete `db/` files removed.

Phase 3, difficulty tiers (approved 2026-11-16):

14. [x] Tiers by fixed rules in `ingest.py` (new images and `--retier`), streak-based odds in the Worker, streak sent by the page. Tested locally.
15. [x] Deploy, `--retier` on the live catalog, and check a live round.
16. [ ] Developer: play a run and judge whether the early rounds feel easier.

Phase 3, museum redesign (approved 2026-11-16), with repeat avoidance and an accessibility pass:

17. [x] Gallery page: frames, curtains, clock post, wall labels, metal plaques, recolored logo. Worker skips images already seen in the run. Tested locally in headless Edge.
18. [ ] Deploy and check the live page.
19. [ ] Developer: play on desktop and phone and judge the look and the curtain timing.
20. [x] Speed bonus (+2 within 0.5 s, +1 within 1 s), points total, best = best points. Tested locally.
21. [x] Deploy the speed bonus and the logo changes.
22. [x] Hide images that can't be shown: `/api/missing` in play, plus a served-file check before every ingest (`--check-files`). Tested locally, then deployed.

Phase 4, multiplayer (approved 2026-11-30): Party and Head-to-head, own devices, 1–50 rounds:

23. [x] Room engine (Durable Object), shared catalog module, shared screen pieces; Head-to-head and Party on the page. Tested locally.
24. [x] Deploy and test live with simulated players.
25. [ ] Developer: play a Party and a Head-to-head with real people, on phone and desktop.
26. [x] Party answer meters after each round (Developer request, 2026-12-02). Tested locally.

Phase 5, final features (approved 2026-12-06):

27. [x] Tiers from votes (`--retier-votes`), run on the live catalog (old tiers saved in `scripts/raw/tiers-before-votes.json`).
28. [x] Party countdown and streak flame. Tested locally (3 players).
29. [x] Most Fooling gallery. Tested locally (desktop and phone).
30. [x] Topic runs. Tested locally (desktop and phone).
31. [x] Deploy (migration 0005 first), check live. 2026-12-06: migration confirmed remote; live /api/topic "the sea" 3.3 s on first search (embeds catalog), "cats" 0.3 s after, "AI generated" refused; /api/fooling on a fresh device: 30 entries, 0 found, nothing leaked. No live votes cast.
32. [x] Back to the menu from anywhere (Developer, 2026-12-06: a topic or mode couldn't be left without losing on purpose). The logo, labelled "◂ Menu", reloads to the start screen; it asks first only if a streak or a room would be lost. Phone bonus badge no longer overlaps the clock.
33. [x] Most Fooling: top 10, AI images only (Developer, 2026-12-06: mixed top 30 fell below 50% fooled fast).
34. [x] Topic buttons (10, pick several, then Play); 3-2-1 only before a room's first game, not solo or Play again (Developer, 2026-12-07).
35. [x] Host reports images in rooms, playing along or not; challenge popup with link and QR code (Developer, 2026-12-07).
36. [x] Developer: play-tested the new features in class (2026-12-07): topic runs, gallery, rooms, countdown, challenges.

## Testing and evidence

2026-11-09, local (`wrangler dev`, local D1):
- `/api/round` returned only `roundId`, two `/img/<hex>.jpg` paths, and `seconds`. The page and images were served (200).
- `/api/answer`: the first answer returned the truth and credits. A repeat gave 409, an invalid choice 400, and an unknown round 404.
- An answer sent 14 s after the round started was recorded as `timeout` and counted as wrong.
- Over 200 rounds the answers were Neither 70, Left 52, Right 41, Both 37. The design expects about 37% / 23% / 23% / 17%.
- Vote counts built up across rounds and appeared in later reveals.
- Headless Edge at 1280×800 and 390×844: start, round, and reveal screens rendered. A bug showed the Next button during the round, because CSS `display` overrode `hidden`. Fixed with a global `[hidden]` rule and re-checked.
- The first catalog build revealed AI images by their square shape. Fixed by square-cropping all images; all 20 are now 640×640.

2026-11-09, deployed:
- The first requests failed with a TLS handshake error while the new `workers.dev` certificate was being issued. The site was up within minutes.
- Live API: the round response held only an ID and image paths, images were served (200 image/jpeg), the answer returned the truth, and a repeat answer gave 409.
- Headless Edge against the live URL (desktop and phone): the full round and reveal worked, and "Not enough votes yet" showed on the fresh database.
- Agent test rounds cast about 5 votes in the live database.

2026-11-09, automated pipeline:
- Local: migrations applied. R2 serving, reports (409 before answering, one per round, 400 on a bad side), auto-hide at the 3rd report, and the report button in Edge all worked. The R2 path was later removed (free design).
- Local rules-only ingest of 2 + 2: the AI pair included a protest sign with text and a near-duplicate of an existing image. Rules alone let both through.
- Live: migrations applied with votes kept (116, then 122 with live play). 58 rejections imported. Round, image, and answer worked, and a report before answering was refused.
- Live end-to-end ingest of 1 + 1: images were committed and pushed (`a00a7f0`), deployed, served (200), and their rows added. The text-sign image was then hidden with `--reject`.

2026-11-16, nightly workflow:
- The scheduled runs from Nov 12 to 16 all failed because the repository had no secrets (wrangler: "set a CLOUDFLARE_API_TOKEN").
- The Developer created a custom token (Account: Workers Scripts Edit, D1 Edit) and added `CLOUDFLARE_API_TOKEN` and `CLOUDFLARE_ACCOUNT_ID`.
- Manual run 43967068822 (2 human + 1 AI) passed in 52 s. It committed `4de44f7`, deployed, and added the rows. The active catalog is now 195 human and 63 AI. All 3 new images were served live (200 image/jpeg).

2026-11-16, difficulty tiers (local):
- `--retier --local` set tiers on 262 of 263 images (one AI file no longer found on Commons; left unchanged). Human: all 195 medium, because the earlier ingest took the museum's top search results, which are all "regular" works. AI: 23 easy, 21 medium, 24 hard.
- 1,000 rounds per streak, tiers of the AI slots served (target in brackets): streak 0: 49/31/20 (50/30/20); 5: 31/43/26 (30/45/25); 10: 14/39/47 (15/40/45); 15: 11/24/65 (10/25/65).
- `/api/round` with no body or a non-number streak is served as streak 0.
- The first 6 human candidates alternate tiers 1, 2, 3, 1, 2, 3.

2026-11-16, difficulty tiers (live):
- Deployed. `--retier --remote` set tiers on 258 of 259 images. A one-time `--human 30` added 19 famous (easy) and 11 rarely viewed (hard) works; 3 downloads returned HTTP 403 and will be retried. Nearly all early medium candidates were already in the catalog, so their turns went to easy and hard. Live human tiers: 19 / 195 / 11; AI: 20 / 20 / 23.
- Live `/api/round` at streak 0 and 15 served pairs.

2026-11-16, museum redesign (local, headless Edge at 1280×800 and 390×844):
- The curtains start opening about 50–100 ms after Play. The drapes fully cover both artworks until then. The clock and answers start 940–970 ms after opening begins, when the drapes are fully clear (offset −231 px desktop, −129 px phone).
- At 2.5 s the timer shows 8 and the hand is at about 90°.
- Key N answered the round. Focus moved to Next. The wall labels showed the verdict, title, artist, votes, source and Report.
- Next closed the curtains, cleared the labels and opened on a new pair.
- Round layout: desktop page width 1280 (artwork 448 px, console bottom 740 of 800); phone width 390 (artwork 250 px, console bottom 817 of 844).
- A first run found a 1344 px page width, caused by the spotlight glow, and visible seams in the wall texture. Both were fixed and re-checked.
- Contrast: the bronze and copper plaques first measured 3.4–3.5:1 at their darkest corner. After darker text and lighter corner colors, every text pair measures 4.7:1 or more.
- Developer feedback: "New best!" now shows only on the round that first passes the record held at the start of the run, and only when there was a record. Artwork bigger and clock smaller. Desktop: art 448 → 460 px, clock 136 → 96 px. Phone: art 250 → 272 px, clock 80 → 60 px. The wall labels were clipping their last line; their box is now sized to the content (118 of 118 px, no line clipped).
- Local-only: 9 local D1 rows from old ingest tests have no image file, which shows a broken image locally. All 288 live active images have their files.
- Speed bonus (headless Edge, answers forced correct by wrapping the page's fetch; stored best 3): the badge was hidden at the start. Answers at about 150 ms, 700 ms and 2 s gave the badge +2, then +3, then +3, and Best 3 → 5 → 6. "New best!" appeared only on the second answer (points 3 → 5, first past 3). The losing round said "Streak 3 + speed bonus 3 = 6 points" and stored 6. A new run hid the badge again. Same results on desktop and phone.
- Logo (Developer request): the eyes now mirror each other about the head's centre (x 210 and 330; the open eye was at 300). The open eye is now an empty socket with the pencil tip stabbed into it, and the cracks and sparks moved with it. Masters and served copies were updated together. The start-screen logo grew from 150 to 230 px (phone about 195 px), and the header mark from 36 to 42 px (phone 30 to 38) within the same header height, so artwork size is unchanged (460 / 272 px).
- Logo, second pass (Developer request): cracks and sparks removed; teeth are now five separate white teeth (colors reversed from the dark bar); the pencil has no tip and comes out of the eye socket, with the socket widened to r 30 to fit the 52 px pencil and shaded fully dark inside so the buried end reads as deep. Checked in headless Edge at 300 px, 200 px and 44 px.
- New logo (Developer's PS design, PNG): it is the master `branding/logo.png`. The served `logo.png` (480 px, 24 KB), `logo-mark.png` (192 px tall, 7 KB) and `favicon.png` (64 px) were built with a transparent background. The page now uses them instead of the SVGs. Checked on the start card and in the header in headless Edge; the layout is unchanged (art 460 / 272 px). The old SVG logo files are no longer used and were kept until the Developer decides.
- Party answer meters (local, headless Edge, 3 players): after each round both screens showed 1 / 1 / 1 / 0, matching the picks. The correct bar had the ✓ and the others were dimmed. Desktop order was Left, Both, Neither, Right; the phone showed Top, Bottom, Both, Neither. Head-to-head showed no meters. A first desktop layout pushed the result line to the bottom edge of an 800 px window, so on desktop the line now sits beside the meters.
- Multiplayer (live, 2026-11-30): deployed as `6313acf` with the ROOMS Durable Object binding. Against the live site, the simulated head-to-head (3 rounds, a reconnect, a refused third player, a refused unknown code) and the 10-player party passed every check. The live vote total stayed at 2,440. The page serves gallery.js, game.js and party.js, and the solo round endpoint still answers.
- Multiplayer (local, 2026-11-30):
  - Server test over real WebSockets. Head-to-head, 3 rounds: each round went to the fastest correct answer, and a player who dropped in round 2 rejoined and kept his score. A third player was refused ("This match has already started") and an unknown room code was refused. Party, 10 players, 3 rounds: everyone got the same final standings; correct answers scored 809–984 by speed, wrong ones 0. In both, no message before a reveal contained the answer.
  - Host-only settings: rounds set to 99 were ignored and set to 3 were kept; a non-host's change was ignored.
  - Headless Edge, two separate browser sessions (desktop host, phone guest). Head-to-head: the guest joined with a lower-case code; only the host saw the Start controls; scores stayed in sync (1–0, then 1–1); the phone read "Top is AI"; the 1–1 ending showed "It's a draw!"; Play again returned both to the lobby. Party with 3 players: points and places updated per round; the podium showed 1978 / 922 / 0.
  - Solo still works after the move to `gallery.js` (desktop 500 px, phone 307 px art).
  - Fixed during testing: the duel score wrapped on phones ("0–" / "0"); tied players got different places; the taller start card was cut off at the top on desktop (cards are now centred on the screen and scroll inside when needed).
- One report per device per image (local, headless Edge): a fresh device saw two Report buttons. Reporting one sent 1 report and remembered the image. A device that had reported every image saw "Already reported" (disabled) on both, and clicking sent nothing. Votes still sent their flags.
- Developer hid every reported image and the remaining robot images (2026-11-17), all AI: 16 hidden with `--reject`, so their sources are blocked. That makes 22 hidden after the 6 removed by player reports. Afterwards no active image had reports and `--find-robots` matched 0 of 39. Active catalog: 225 human, 51 AI.
- No robot subjects in new AI images (Developer request): new rule in `ingest.py`, plus a read-only `--find-robots` scan. The scan found 7 of the 56 active Commons AI images; "AIBRAIN" (a mechanical brain) was missed by the words and found by eye. Text such as "machine-generated" or "Midjourney Bot" does not trigger the rule.
- Answer labels now read "Both are AI" / "Neither are AI" (Developer wording), in the plaques and the verdict. They stay on one line at 320, 390 and 1280 px.
- Reports so far (2026-11-17): 25 reports. 2 images hidden at 3 reports, 5 at 2, 9 at 1. All 16 reported images are AI.
- One vote per device per image (local tests): with a repeat flag on the left only, the left image gained 0 votes and the right 1 (flags 0/1 stored); with both flags, 0 and 0; with an old page sending no flags, 1 and 1. The reveal was returned each time. In headless Edge a fresh device sent `countLeft/Right: true` and remembered 2 images; a device that had voted on every image sent `false` for both. Migration 0004 was applied live: 630 past rounds, all marked counted. `--void-rounds` now skips uncounted sides.
- Phone layout (Developer request): the logo (40 px), streak, clock (52 px) and best now share one top row. The answer plaques (44 px, smaller text) sit between the two pieces, and the bottom bar is gone. Artwork grew from 259 to 307 px at 390×844, with everything on screen (bottom piece ends at 828 of 844). The reveal puts the verdict and Next between the pieces. The start card reads "Either one, both, or neither". Desktop is unchanged (500 px). Tested locally in headless Edge.
- Test votes removed (Developer approved): 71 live rounds were automated tests. 44 were answered faster than the page allows (under 0.9 s, including 40 "Both" answers from a reveal check). 27 were the Agent's headless-Edge runs on Nov 16 (only "Neither", matching the test counts). `--void-rounds` subtracted their 142 votes from 97 images and marked the rounds `void`; a rerun voided 0. Afterwards the image vote total equalled 2 × real answered rounds (850 = 850). From now on the Agent runs browser tests against the local server only, or voids its live test rounds afterwards.
- Reveal credit (Developer: "don't credit the AI works, just the % who got it"): 11 live AI images were CC BY / BY-SA, so the Developer chose to keep them with a small License link. Over 40 local rounds the answer response carried no title, artist or link for uncredited AI images, and full credit for CC BY AI images and human works. The labels read "25% of 4 players got it right" (AI) and keep the full credit for human works (headless Edge, desktop and phone).
- Developer's own AI images: `--add-own` added. A local run passed all 6 (kitchen, rainy street, sleeping dog, pears, salt marsh, portrait) through the normalization, duplicate and text checks. The local test files were moved to `scripts/raw/local-test-img/` and their local rows hidden by `--check-files --local`.
- Nightly growth raised to 20 human + 15 AI per run (Developer, 2026-11-17), from 10 + 5. Before the change: 286 active images, 789 votes, 105 images with 3+ votes. Nothing is ever reset; images leave only by reports, `--reject`, or an unservable file.
- Logo 1.5× (Developer chose "logo above the streak"): on desktop the logo is 75 px at the top of the clock post and the header is gone, so the artwork grew from 460 to 500 px. On phones it stays in the header at 66 px, and the artwork shrank from 270 to 259 px.
- Phone side names: the plaques read "Top is AI" / "Bottom is AI", the verdict says "The answer was 'Top is AI'", and the image descriptions say Top/Bottom artwork. Desktop is unchanged (Left/Right). Resizing a desktop window to phone width switches the names live. Checked in headless Edge.
- Header (Developer request): the PENCILSLOP text was removed and the logo enlarged (desktop 42 → 50 px, phone 38 → 44 px). The console's reserved height shrank by the same amount, so the artwork stayed 460 px on desktop and went 272 → 270 px on phone.
- Unservable images (Developer: "if an image can't be used or doesn't appear, remove it"): all 286 live active images were fetched and decoded as 640×640 JPEGs, with no blank ones, so the missing images were the 9 local test rows with no file. `/api/missing`: a working image was kept, a missing one hidden and never served in the next 300 rounds, a bad side gave 400 and an unknown round 404. 40 local rounds in headless Edge: the page hit 1 broken image, reported it and swapped in another pair, and no round opened with a broken image. `--check-files --local` hid the other 7 local rows; `--check-files --remote` checked 286 and hid 0.
- Hid 2 seed AI images titled "logo" (`882b21b99e8733a5`, `295ba86aafa0d13d`, a round badge on white) with `--reject`. They predate the title rules. Live AI count: 61.
- Repeats: one simulated 40-round run with `seen` served 80 of 80 unique images; without `seen`, 65 of 80. A junk `seen` list is ignored (200).

## Simplification reviews

None yet (first review at the end of Phase 3).

2026-12-06, Phase 5 features (local `wrangler dev`, local D1; headless Edge, desktop 1280×800 and phone 390×844):
- `--retier-votes`, live: 161 images with 5+ votes, 118 changed tier (7 easy→medium, 67 medium→easy, 1 medium→hard, 34 hard→easy, 9 hard→medium). Active tiers after: easy 166 human / 47 AI, medium 171 / 90, hard 148 / 108.
- Party (3 players, 4 rounds): 3, 2, 1 shown before round 1 (~3.2 s until the curtains opened). The always-correct player got "🔥3 in a row!" at round 3 and "On fire: Ana 🔥3" in the reveal; no flame before 3. Head-to-head regression (3 rounds, Play again) unchanged.
- Most Fooling: a fresh device saw 0 found and only curtains; the API sent no image, kind or title for locked entries. With 3 seen IDs, exactly those 3 tiles showed. A solo round added its 2 images to the seen list. Escape returned to the start card.
- Topic runs: first search 2.3 s (embeds the 254 local titles), later searches 0.2–0.6 s. "the sea" matched Seascape, Étretat, A Marine, Sea View. "AI generated" was refused with "Try a different topic", shown on the start card. A "the sea" run showed sea paintings, the clock post read "Topic: the sea", and a 9-point topic run left a best of 7 unchanged. Found and fixed: after pressing Enter in the Topic field, keyboard answers typed into the field (focus now leaves it when a run starts).
- Back to the menu (desktop and phone): mid topic run at streak 1, the logo asked "Leave this run? Your streak of 1 ends here."; Cancel stayed in the run, OK returned to the start card with the Topic field empty. After a lost run it returned without asking. Mid party game it asked "Leave room PVDS?" and returned with ?room= gone. Party countdown/flame test rerun: unchanged.
- Phone bonus badge at 320 and 390 px, streaks 3/12/104 with bonuses +6/+14/+28: no overlap with the clock (it overlapped from 2-digit streaks before).
- Most Fooling now AI only: local catalog has 9 AI images with 5+ votes, all shown curtained, 100% to 33% fooled.

2026-12-07, topic buttons and solo countdown (local `wrangler dev`; headless Edge, desktop and phone):
- Topic choice: 25 candidate topics run against the live /api/topic (no votes), matches mapped to titles from a read-only export. Animals, food, music, angels, winter: 0–1 on-topic AI images. Best AI side: ruins ~6, city ~5, space ~5 (but ~2 human), forest 4, the sea ~4, war 3; portraits, flowers, ships, night ~2.
- Clicking "city": 3, 2, 1 shown, answers after 4.5 s, clock post "Topic: city". Next: no countdown (1.9 s). Play again: 3, 2, 1 again. Plain Play: 3, 2, 1, Best shown. Same on phone. Party test rerun after moving the countdown into gallery.js: unchanged.
- Revised the same day (Developer): topic buttons toggle instead of starting the run. Picking ruins, city, forest, then forest again left ruins and city grey (on) and forest off; Play started at once with no countdown (1.4 s), clock post "Topic: ruins, city", rounds showed e.g. "Pastoral Landscape with Ruins"; Play again kept both topics, no countdown. Plain Play: no countdown. Party (1 round): first game 3, 2, 1 (4.1 s); Play again, then Start: no countdown (1.0 s). Desktop and phone.
- Revised again (Developer): typed topic search removed; several topics are "or". Picking the sea and night: clock post "Topics: 2 picked" (tooltip "the sea or night"); rounds showed Seascape, A Marine, The Fates Gathering in the Stars, The Song of the Lark, A Witches' Sabbath (both topics). None of the 10 names, nor "10 picked", is cut off in the clock post on desktop or a 320 px phone.
- Phone start card (from disk, headless Edge): before, the content (~840 px) scrolled inside the card on 320×568, 375×667, 360×740 and 390×844 (and sideways at 320). After: fits at all five sizes (430×932 too) with no scrolling either way; 360 px and wider need no scaling, 375×667 scales to 0.93, 320×568 to 0.78. Join sits inside the room-code box; a phone player joined a party by code (party test passed).
- Host Next in rooms (local, 3-player party + head-to-head): after a reveal only the host had a "Next round" button, others "Waiting for the host…"; 10 s later the room was still on the reveal (the old rule moved on at 7 s). Next took everyone to round 2; the last reveal's button read "Final scores" and opened the final card for all. When the host left during a reveal, the next player got the button and moved the room on. Head-to-head the same.
- Room QR code (local, headless Edge): the lobby QR, read back with a separate decoder (jsQR 1.4.0, test only), gave exactly the room's invite link (e.g. http://127.0.0.1:8795/?room=XBYX) on desktop, a 390×844 phone (head-to-head) and a 375×667 phone (party). The lobby card still fits without scrolling on both phones. Library checked before adding: no network calls, no eval.
- Play along off (local, Party host + 2 players): the host's lobby had the checkbox (ticked by default; Ben's had none; Head-to-head host none). Unticked alone: Start read "Waiting for 1 more". In the game the big screen had no answer buttons, ignored a key press, showed "Players are answering… 1 of 2 answered", and the reveal came 0.6 s after the last player answered (no wait for it). Its reveal read "The answer was "Neither are AI". 1 of 2 got it. Cal leads with 906." with meters and the Next button; Ben was "2nd of 2"; the podium listed only Cal and Ben. Host-Next test with play along on: unchanged.
- Lobby on phones after adding the QR and checkbox: fits at 390×844, 375×667 and (scaled) 320×568; start card sizes unchanged.
- Challenge links (local, migration 0006 applied locally): Ana (desktop) answered 3 right then 1 wrong (9 points), clicked Challenge a friend: "Link copied!", link /?challenge=g2aj5vy3. Ben (phone) opened it: banner "Ana challenged you: beat 9 points on the same pairs.", button "Accept challenge", topic buttons hidden; clock post "To beat 9". His first 4 pairs were Ana's 4 in the same order; round 4 said "You passed Ana!"; pair 5 was new; he ended "15 points. You beat Ana: 15 vs 9!" and his Best became 15. Saving a made-up or an unanswered round: 400. An unknown link: "That challenge link doesn't exist. You can still play a normal run."
- Host leaves / Next on phones (local, 3 players, phone 390×664 = 844 minus browser bars): the host's Next floated at 598–650 px of 664 (non-hosts: no button). The phone answer meters now sit in one row (the console was 233 px wide on short screens; now at least 360 px when the screen allows), so the button no longer covers the result line. The host reloaded mid-reveal, pressed Join, got the Next button back and moved the room on. The host then closed the tab: 10.0 s later Ben saw "Lost connection to the host. Going back to the menu…" pinned at the bottom of his screen, and at 13.2 s both players were back at the menu. Next button on screen at 1280×720, 1366×657, 1536×730, 1920×960, 390×844, 375×667. Big-screen test rerun: unchanged.
- Host reports (local, headless Edge): in a Party with Play along on and then off, the host's reveal had two Report buttons and Ben's had none; the host's click showed "Reported, thanks". The local database had each report under a `room-` round and each image's count went to 1. Solo reporting still worked.
- Challenge popup (local): after Ana's run, Challenge a friend opened a popup; its QR decoded (jsQR) to the same link as the text field, Copy link put that link on the clipboard, Close and clicking outside closed it, and reopening showed the same link. The popup fit fully on screen at 1280×800, 390×844, 375×667 and 320×568. Ben then played the link as before (same 4 pairs, "You beat Ana: 15 vs 9!"). The lobby QR, now drawn by the shared `drawQR`, still decoded to the invite link on desktop and phones.

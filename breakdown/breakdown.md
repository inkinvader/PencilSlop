# Project Breakdown

> EDITING DIRECTIVE: THE DEVELOPER WRITES THIS FILE AND MAY ASK THE AGENT FOR HELP. THE DEVELOPER MUST REVIEW AND APPROVE ITS CONTENT.

Purpose: Present the finished project, its goals, the decisions behind it, and how it works, as a shareable document. It expands on your showcase stand-up.

## Working agreement

Developer: Write in your own voice. Choose what to show, select and caption the images, and make sure every claim matches the finished project.

Agent: Read the project documents and inspect the project. Help organize, draft diagrams, and tighten wording. Do not invent results, decisions, or evidence.

When you begin this step, start a fresh chat so its transcript stays clean. For example:

`Read the project documents, inspect the finished project, and help me develop my project breakdown.`

Replace the guidance under each heading below with your own content. Save images in this folder and reference them with relative paths. Aim for roughly 4–8 pages, including images.

---

<img src="logo.png" alt="PENCILSLOP logo: a knocked-out robot behind a yellow P and red S, with a pencil stabbed between them" width="160">

# PENCILSLOP

Niko Kahler\
AET 330T AI Explorations, Fall 2026\
December 7, 2026

Try it: <https://pencilslop.pencilslop.workers.dev>\
Repository: <https://github.com/inkinvader/PencilSlop>

![A round on desktop: an AI image on the left and Claude Monet's Irises on the right, with the clock between them and the four answer plaques below](round-desktop.jpg)
*A round in progress. Left, right, both, or neither could be AI. You have ten seconds.*

## Overview

PENCILSLOP is a web game about one question: which one is AI? Two artworks hang side by side in a gallery, and you have ten seconds to say whether the left, the right, both, or neither is AI-generated. One wrong answer ends your run. Each reveal credits the real artist and shows how many other players got it right. It's for classmates and anyone online who thinks they can spot AI art. I built it because I think it's important to be able to tell what's real and what isn't.

## Goals

**Experience goals.** Players should feel the pressure of a ten-second decision and want to beat their personal best. After each round they should see how they compare with everyone else, rounds should get harder as a run goes on, and they should learn who made every human work they saw.

**Technical goals.** The answer is checked on the server and never reaches the browser early. Each side of a pair is independently AI, so all four answers come up and no pattern can be learned. Images are normalized so size or shape can't give the answer away. Votes are shared and anonymous. Difficulty comes in tiers, and every image's source, license and AI evidence is on record. No accounts and no personal data.

**How they changed after the pitch.**
- The look went from a Kahoot-style quiz show to a museum gallery (see Design).
- I pitched hand-assigned tiers. Because the catalog grew automatically, tiers came from fixed rules and then from how often each image actually fooled players.
- I added multiplayer (Party and Head-to-head), which wasn't in the pitch, because the game was more fun with people in the room. Phase 5 added topic runs, challenge links, the Most Fooling gallery, QR codes for joining and a big-screen mode.

## Starting point and tech stack

I started from scratch.

- **Frontend: plain HTML, CSS and JavaScript.** No framework, as in my earlier projects. The game is a few screens, so a framework would only add weight.
- **Backend: one Cloudflare Worker.** It serves the page, the images and the game API from a single deploy, on the free plan.
- **Database: Cloudflare D1 (SQLite).** It holds the catalog, every round, the votes and reports.
- **Multiplayer: Cloudflare Durable Objects.** Each room code is one small server object that keeps the room's state and talks to every player over a WebSocket.
- **Topic matching: Workers AI** (the `bge-small-en-v1.5` embedding model), which matches a topic like "the sea" to artwork titles by meaning, within the free daily allowance.
- **Catalog pipeline: Python** (Pillow for image processing, Tesseract for finding text in images), run by GitHub Actions.
- **AI tools:** Claude Code as my coding agent for the whole build. Claude for the logo concept and ChatGPT for the final logo. ChatGPT for the twelve AI images I made myself.

One constraint shaped most of these choices: I have no budget, so everything runs on free tiers with no payment method on file.

## Design

**Art style.** The pitch planned a loud, Kahoot-style quiz show. Once the game worked, I wanted it to feel like a museum instead: each piece in a gold frame, unveiled by a red velvet curtain, with the timer as a clock hanging between the two pieces. The answer buttons became metal plaques (brass, bronze, copper, pewter), and the credits became wall labels. Everything is drawn in CSS and SVG, with no texture images, and the colors and sizes live as named tokens in one stylesheet so every screen stays consistent. The art is always the biggest thing on the screen.

**Logo.** A knocked-out robot behind a big P and S, with a pencil stabbed between them: human art beating AI slop. I worked out the concept with Claude, then had ChatGPT make a better version, which became the final logo. The same design appears on the start screen, above the clock and as the browser icon.

![The start screen: logo, Play button, ten topic buttons, the Most Fooling gallery button, and Play with friends](start-desktop.jpg)
*The start screen. The curtains stay closed until you press Play.*

**Interaction design.** The curtains slide open on a new pair and the clock starts only when they're fully open, so nobody sees the art early. Each answer plaque sits where it makes sense: "Left is AI" under the left piece, "Right is AI" under the right. Keys work too (L, R, B, N). After you answer, red rings mark AI images and green rings mark human ones, with the words "AI-generated" and "Human-made" so color is never the only cue.

![The reveal for the same pair: the AI image with a red ring and "100% of 22 players got it right", and Monet's Irises with a green ring, its title, artist, Source link and "80% of 5 players got it right"](reveal-desktop.jpg)
*The reveal. Human works get their title, artist and source; AI images get only the crowd's score.*

**Phones.** On phones the pieces stack, so the answers sit between them and the streak, clock and best share one row at the top. A peer pointed out that "Left" and "Right" make no sense when the pieces are stacked, so on phones every label reads "Top" and "Bottom".

<p>
<img src="round-phone.jpg" alt="A round on a phone: logo, streak, clock and best in a top row, the top piece, the four answer plaques reading Top is AI, Bottom is AI, Both are AI and Neither are AI, then the bottom piece" width="240">
<img src="reveal-phone.jpg" alt="A reveal on a phone: the top piece marked AI-generated, 79% of 14 players got it right, and the Next button" width="240">
</p>

*The phone layout, with Top/Bottom wording.*

**Multiplayer.** In Party mode everyone plays on their own phone. The host's lobby shows a room code and a QR code to join, and after each round answer meters show how many people picked each answer.

<p>
<img src="lobby-desktop.jpg" alt="The Party lobby: room code BAFA, a QR code to join, four players, rounds set to 10, a Play along checkbox, and Start" width="380">
<img src="party-reveal-phone.jpg" alt="A Party reveal on a phone: the AI image, answer meters showing 3 correct and 1 wrong, and 'Correct! +901. You're 2nd of 4. Waiting for the host…'" width="180">
</p>

*A Party room. The lobby (left) and a player's reveal with answer meters (right).*

## How the system works

```
  Player's browser
  (page, game, party and gallery scripts)
        |  asks for a pair, sends an answer or a report
        |  rooms: a live WebSocket connection
        v
  Cloudflare Worker  ---------------------------+-------------------+
        |                                       |                   |
        v                                       v                   v
  D1 database                          Room objects            Workers AI
  catalog, rounds, votes,              one per room code       matches topics
  reports, challenges                  (Party, Head-to-head)   to artwork titles
        ^
        |  adds rows once the images are live
  Catalog pipeline (Python, GitHub Actions)
  museum + Wikimedia Commons -> fixed rules -> 640 px square crop
  -> duplicate and text checks -> publish images -> add rows
```

There are three main parts.

**The catalog pipeline** finds new images and adds them. Human works come from the Art Institute of Chicago's public-domain collection. AI images come from Wikimedia Commons, and an image only counts as AI if its own file page names the generator (Midjourney, DALL·E, Stable Diffusion and so on). Every image is cropped to the same 640 × 640 square and saved the same way, so shape or file size can't give the answer away. A duplicate check and a text check throw out near-copies and images full of words. It ran nightly until the catalog was big enough (485 human works and 245 AI images), and now runs only by hand.

**The Worker** runs the game. When you press Play, it picks two images, records the round, and sends your browser only a round ID and two meaningless image IDs. When you answer, it checks your choice against the database, records your vote, and only then sends back the truth, the credits and the crowd percentages. That way the answer is never in the page before you answer.

**The room objects** run multiplayer. Each room picks the pairs, waits until everyone's pictures have loaded, opens the curtains together, collects answers, scores them, and sends the reveal to everyone at once.

**The core loop:** Play → curtains closed → the Worker sends a pair → both images load → curtains open → ten-second clock → you answer → the Worker checks it and records your vote → the reveal shows the truth, credits and crowd stats → Next (if you were right) or Play again.

**Keeping it lean.** One Worker serves everything, so there is one deploy and no separate web host. The images are plain files in the repository instead of a separate storage service. Vote counts are running totals on each image instead of being recounted every round. "One vote per device" is remembered by the browser, so the server needs no device IDs or accounts. The whole project is about 3,700 lines of code.

## Process and key decisions

**From pitch to finished game.**
- **Phase 1 (Oct 26–Nov 2):** I chose the AI-or-not game over an art-sharing site with authenticity voting, wrote the pitch, and made the first logo concept. The Studio director approved it.
- **Phase 2 (Nov 2–9):** the core loop worked and was deployed: a small catalog, server-checked answers and shared votes. The catalog then became an automated pipeline.
- **Phase 3 (Nov 9–16):** difficulty tiers, the museum redesign, the speed bonus, the new logo, and fixes for images that failed to load.
- **Phase 4 (Nov 16–30):** one vote per device, no robot images, my own ChatGPT images, the phone layout, then Party and Head-to-head multiplayer. I stopped catalog growth on Nov 29 because it had enough images.
- **Phase 5 (Nov 30–Dec 7):** tiers from votes, topic runs, the Most Fooling gallery, a way back to the menu from anywhere, host controls, QR codes, the big-screen mode and challenge links.

**Decision 1: Make it free, even where that cost quality.** The first version of the pipeline stored images in Cloudflare R2 and used the Claude API to screen each image. Both worked, but R2 might need a card on file and the Claude API costs money, and I don't have money for this. I chose the free design: images live in the repository, the image processing runs on GitHub Actions (the Worker's free plan is too small for it), and screening is fixed rules plus a free duplicate check, a free text check, and player reports. The trade-off is that a bad image can get in until someone reports it.

**Decision 2: Grow the catalog automatically, with strict proof of AI.** The final game has no set number of images, so reviewing each one by hand couldn't scale. I had the pipeline follow fixed rules instead. Early on I couldn't confirm that one of the Wikimedia images was really AI, and I asked the Agent whether it was sure. It audited them and found that 4 of the first 10 had no AI statement on their page at all; they had only been filed in an AI category, which anyone can edit. I had it change the rule: the file page itself has to name the generator, and the evidence is stored for every image. This was the most important correction I made, because a mislabeled image makes a correct player lose.

**Decision 3: Redesign it as a museum.** I could have kept the Kahoot look from the pitch, which worked but didn't fit art. I redesigned the whole game as a gallery instead: frames, curtains, a clock between the pieces, and wall labels. The curtains also solved a real problem, because they hide each new pair until both images have loaded.

**Decision 4: Let the players decide what's hard.** The pitch planned hand-assigned difficulty. With an automated catalog, the tiers first came from rules: famous museum works were easy, and newer AI images were harder, since generators keep improving. Once enough people had played, I re-tiered every image with at least 5 votes by how often it actually fooled players. That changed 118 of 161 images, and 101 of them got easier: players were better at spotting the images than the rules expected.

**Decision 5: Add multiplayer and stop adding images.** The nightly job could have kept growing the catalog, but in late November I decided the game had more than enough images and needed features more. I stopped the job and added Party (up to 30 players, scored by speed, Kahoot-style answer meters) and Head-to-head (two players, fastest correct answer wins the round). These weren't in the pitch, but they made it something people play together in a room.

**Correcting the Agent.** Besides the AI-proof rule above, I caught the Agent's automated tests counting as real votes. My stats jumped faster than real play could explain. 142 test votes were removed, and from then on the Agent tested only against a local copy. I also had it drop robot subjects from AI images, because players spotted them instantly and I kept reporting them as too easy.

**Cuts and changes.** R2 storage and the Claude screening were cut for cost. I replaced the typed topic search with ten topic buttons you can combine. The ten were chosen by testing 25 topics against the catalog and keeping the ones with the most matching AI images. Background generation of AI images (a stretch goal) was replaced by adding twelve of my own ChatGPT images by hand.

## Testing and results

**How I verified it.** Every feature was tested before it shipped, and the results are logged in `plan.md`. The Agent ran automated browser tests at desktop and phone sizes against a local copy of the game, and I played the live site on my laptop and phone after each change. Key checks:
- **No answer leak:** the round response holds only a round ID and two neutral image IDs.
- **Server rules:** a second answer to the same round is refused, and a late answer counts as a timeout.
- **Fair pairs:** over 200 test rounds, all four answers came up.
- **Multiplayer:** simulated rooms of up to 10 players, including a dropped connection that rejoined with its score.
- **Phone layout:** every screen fits on common phone sizes.

Testing also caught real problems. In the first build every AI image was square and no human image was, which gave the answer away, so every image is now cropped square. One screen was 64 pixels too wide. Two plaque colors were below readable contrast. And at one point you couldn't leave a run without losing on purpose, so the logo became a Menu button.

**Peer review and play-testing.** Peer review went smoothly. The one major change came from a peer: on phones the pieces are stacked, so "Left is AI" made no sense, and the labels now read "Top" and "Bottom". Otherwise I caught problems myself as I designed and played, and the game worked fine with other people. On December 7 I ran a Party game with a room of people in class, and it worked exactly as expected.

![The host's Party reveal on desktop: an AI image and Seymour Joseph Guy's The Squirrel, answer meters showing 3 picked Left (correct) and 1 picked Right, and "Correct! +932. You're 1st of 4"](party-reveal-desktop.jpg)
*A Party reveal from the host's screen, with answer meters.*

**Results.** As of December 7 the live catalog has 485 human works and 245 AI images; 26 AI images have been hidden by reports or by me. Players have played 1,931 solo rounds (40 of them ran out of time). They judged human works correctly 91% of the time and caught AI images 85% of the time. The most convincing AI image fooled all 5 players who saw it.

![The Most Fooling gallery: ten tiles ranked by the share of players fooled, six revealed and four still behind curtains](fooling-desktop.jpg)
*The Most Fooling gallery. An image unlocks once you've seen it in a game.*

**Against my goals.** Every pitched experience and technical goal was met, except that the difficulty tiers came from rules and then votes instead of by hand. The stretch goals:
1. **Difficulty re-ranking from votes:** done.
2. **Background generation of AI images:** not built. I added my own ChatGPT images instead.
3. **End-of-run summary:** partly covered by the Most Fooling gallery and the challenge result.
4. **Shareable result card:** became challenge links: a friend plays your exact run and tries to beat your score.

**Left unfinished.** Topic runs match by artwork title, and many AI titles are vague. Even the best topics have only a few matching AI images, so later rounds can drift off-topic for AI picks. Matching by image content would fix this, but it would cost more than the free daily AI allowance.

## Reflection

The biggest thing I learned is that with AI you can make a real website, or a small project for a niche personal use, at any time, without knowing much about code or computers. PENCILSLOP has a backend, a database, live multiplayer and an automated pipeline, and I directed all of it. What mattered was knowing what I wanted, testing it myself, and noticing when something was wrong, like the AI images I couldn't confirm.

If I did it again, I'd sketch the layouts myself for my own inspiration. I'd like to be more hands-on with the design side instead of describing it in words.

I don't have plans to take it further. The last things I added were quality-of-life features, and the game does what I wanted it to do.

## Credits and sources

**Art and data**
- Art Institute of Chicago API and public-domain images (CC0): https://api.artic.edu/docs/. Each work's title, artist and source link are shown in the game.
- Wikimedia Commons AI-generated images, under each file's license (public domain, CC0, CC BY or CC BY-SA): https://commons.wikimedia.org. Images whose license requires attribution show a License link in the reveal.
- Twelve AI images I generated with ChatGPT.

**Code and services**
- qrcode-generator 1.4.4 by Kazuhiko Arase, MIT license (draws the room and challenge QR codes): https://github.com/kazuhikoarase/qrcode-generator
- Cloudflare Workers, D1, Durable Objects and Workers AI (free plan): https://developers.cloudflare.com
- BAAI `bge-small-en-v1.5` embedding model, MIT license, run on Workers AI: https://huggingface.co/BAAI/bge-small-en-v1.5
- Wrangler (Cloudflare CLI), MIT/Apache-2.0: https://github.com/cloudflare/workers-sdk
- Pillow, MIT-CMU license: https://python-pillow.org
- Tesseract OCR, Apache-2.0: https://github.com/tesseract-ocr/tesseract; pytesseract, Apache-2.0: https://github.com/madmaze/pytesseract
- GitHub Actions (runs the catalog pipeline).

**Tools**
- Claude Code (Anthropic) as the coding agent throughout. Transcripts are in `transcripts/`.
- Claude (logo concept) and ChatGPT (final logo).
- Testing only, not part of the game: puppeteer-core with Microsoft Edge for automated browser tests, and jsQR for checking that the QR codes decode.

Fonts are the device's own system fonts; no web fonts are loaded.

---

## Exporting the PDF

When the breakdown is complete, work with the Agent to export it as `breakdown.pdf` in this folder. Check every page of the PDF before submitting.

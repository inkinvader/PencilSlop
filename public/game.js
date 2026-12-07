// PENCILSLOP solo game. Holds only presentation state; the server owns the answers
// and the crowd votes. Personal best lives in localStorage on this device. The
// screen pieces (curtains, clock, labels) come from gallery.js.
//
// Round sequence: curtains close → next pair loads behind them → curtains open →
// clock starts → answer → reveal (curtains stay open) → Next / Play again → repeat.

const BEST_KEY = "pencilslop-best";
// One vote and one report per device per image: the browser remembers the image IDs
// (VOTED_KEY, REPORTED_KEY, readIds and remember are in gallery.js).
const LOAD_ATTEMPTS = 3;                // pairs to try when an image fails to load
// Speed bonus for a correct answer, by time since the clock started (first match wins).
// Points total = streak + bonus. Best is the best points total.
const SPEED_BONUS = [{ withinMs: 500, points: 2 }, { withinMs: 1000, points: 1 }];
// Topic buttons above Play (pick any number, then Play): subjects with matching
// human AND AI images in the catalog (checked against the live catalog 2026-12-07).
const TOPIC_PICKS = ["ruins", "city", "forest", "the sea", "war", "space", "portraits", "flowers", "ships", "night"];

const solo = {
  streak: 0, best: readBest(), roundId: null, seconds: 10, clockStart: 0,
  runOver: false, busy: false, seen: [],
  topic: null,                // topic run: { label, ids } (image IDs closest first); null = normal run
  bonus: 0,                   // speed bonus points this run
  bestAtStart: 0,             // best when this run began; "New best!" shows once, on passing it
  pair: [],                   // image IDs of the current round [left, right]
  voted: readIds(VOTED_KEY),        // images this device has already voted on
  roundIds: [],               // this run's played rounds, in order (to save it as a challenge)
  shareLink: null,            // this run's challenge link, once made
  // Playing a friend's challenge link: { id, who, points, topic }; Play again retries it.
  challenge: null,
  challengeIndex: 0,          // which of the challenge's pairs comes next
};

$("best").textContent = solo.best;
$("share-run").addEventListener("click", shareRun);
loadChallenge(new URLSearchParams(location.search).get("challenge"));
// Going back to the menu mid-run ends the streak (best is already saved).
gallery.leaveChecks.push(() => (gallery.onAnswer === submit && !solo.runOver && solo.streak > 0
  ? `Leave this run? Your streak of ${solo.streak} ends here.` : null));
$("start-btn").addEventListener("click", startRun);
// Topic buttons toggle on and off; Play starts a run showing images that fit ANY
// picked topic.
for (const pick of TOPIC_PICKS) {
  const btn = document.createElement("button");
  btn.className = "topic-pick";
  btn.textContent = pick;
  btn.setAttribute("aria-pressed", "false");
  btn.addEventListener("click", () => btn.setAttribute("aria-pressed", String(btn.getAttribute("aria-pressed") !== "true")));
  $("topic-picks").append(btn);
}
$("next-btn").addEventListener("click", () => {
  if (gallery.onAnswer !== submit) return;           // the button belongs to solo play
  solo.runOver ? startRun() : nextRound();
});

// A run, or a topic run if topic buttons are picked on the start card (Play again
// keeps them). Topic runs never change the best score: their images aren't the
// usual difficulty mix.
async function startRun() {
  if (solo.busy) return;
  // A challenge plays the friend's pairs, so topic picks don't apply.
  const topics = solo.challenge ? [] : [...document.querySelectorAll(".topic-pick[aria-pressed=true]")].map((b) => b.textContent);
  const label = topics.join(" or ");
  if (!topics.length) solo.topic = null;
  else if (solo.topic?.label !== label) {
    solo.busy = true;
    $("start-btn").textContent = "Finding images…";
    const results = await Promise.all(topics.map((topic) =>
      fetch("/api/topic", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ topic }) })
        .then((r) => r.json()).catch(() => ({ error: "Couldn't search right now. Try again." }))));
    $("start-btn").textContent = "Play";
    solo.busy = false;
    const failed = results.findIndex((res) => !res.topicIds);
    $("topic-error").textContent = failed < 0 ? "" : `"${topics[failed]}": ${results[failed].error}`;
    $("topic-error").hidden = failed < 0;
    if (failed >= 0) return;
    solo.topic = { label, ids: mergeTopics(results.map((res) => res.topicIds)) };
  }
  document.activeElement?.blur();    // keyboard answers go to the game, not a start-card button
  answerTo(submit);
  solo.streak = 0;
  solo.bonus = 0;
  solo.runOver = false;
  solo.seen = [];
  solo.roundIds = [];
  solo.shareLink = null;
  solo.challengeIndex = 0;
  solo.bestAtStart = solo.best;
  // The clock post has room for one short name; several topics show as a count
  // (the full list is the tooltip).
  if (solo.challenge) setStats("Streak", 0, "To beat", solo.challenge.points);
  else if (topics.length === 1) setStats("Streak", 0, "Topic", topics[0]);
  else if (topics.length) setStats("Streak", 0, "Topics", `${topics.length} picked`);
  else setStats("Streak", 0, "Best", solo.best);
  $("best").title = solo.challenge ? `${solo.challenge.who}'s points`
    : solo.topic ? solo.topic.label : "Best points total (streak + speed bonus)";
  $("share-run").hidden = true;
  $("bonus").hidden = true;          // appears only once a bonus is earned
  $("start").hidden = true;
  nextRound();
}

// Several topics ("or"): take each list's closest image in turn, so an image can
// come from any picked topic and each is represented near the front (the server
// uses the first 120 IDs).
function mergeTopics(lists) {
  const merged = new Set();
  for (let i = 0; lists.some((list) => i < list.length); i++) {
    for (const list of lists) if (i < list.length) merged.add(list[i]);
  }
  return [...merged];
}

async function nextRound() {
  if (solo.busy) return;             // ignore double clicks while curtains move
  solo.busy = true;
  showError("");
  showAnswers(false);
  resetClock(solo.seconds);

  await setCurtains(false);
  clearPieces();

  // Load the pair behind the curtains. If an image fails to load, tell the server
  // (it hides the image if the file is really gone) and try a different pair.
  let round = null;
  for (let attempt = 0; attempt < LOAD_ATTEMPTS && !round; attempt++) {
    // A challenge's pairs come in order; a pair that fails to load is skipped.
    const next = await api("/api/round", {
      streak: solo.streak, seen: solo.seen, topicIds: solo.topic?.ids,
      challenge: solo.challenge?.id, challengeIndex: solo.challengeIndex++,
    });
    if (!next) { solo.busy = false; return; }
    solo.seen.push(imageId(next.left), imageId(next.right));
    const loaded = await Promise.all([loadImage($("left-img"), next.left), loadImage($("right-img"), next.right)]);
    if (loaded[0] && loaded[1]) round = next;
    ["left", "right"].forEach((side, i) => {
      if (!loaded[i]) api("/api/missing", { roundId: next.roundId, side }, { quiet: true });
    });
  }
  if (!round) {
    solo.busy = false;
    showError("The artwork couldn't be loaded. Check your connection and try again.");
    showResult("", "Try again");
    return;
  }
  solo.roundId = round.roundId;
  solo.roundIds.push(round.roundId);
  solo.seconds = round.seconds;
  solo.pair = [imageId(round.left), imageId(round.right)];

  // Both images are in; open the curtains, then start the clock.
  await setCurtains(true);
  solo.busy = false;
  setAnswersEnabled(true);
  announce(`New round. ${round.seconds} seconds.`);
  solo.clockStart = startClock(round.seconds, () => submit("timeout"));
}

async function submit(choice) {
  if (!solo.roundId) return;
  const roundId = solo.roundId;
  const answeredMs = performance.now() - solo.clockStart;
  solo.roundId = null;               // one submission per round
  stopClock();
  setAnswersEnabled(false);

  // Only this device's first vote on each image counts toward the crowd stats.
  const [leftId, rightId] = solo.pair;
  const res = await api("/api/answer", {
    roundId, choice, countLeft: !solo.voted.has(leftId), countRight: !solo.voted.has(rightId),
  });
  if (!res) return;
  if (choice !== "timeout") remember(solo.voted, VOTED_KEY, leftId, rightId);

  for (const [i, side] of ["left", "right"].entries()) {
    showReveal(side, res[side], {
      imageId: solo.pair[i],
      reported: gallery.reported,
      send: () => api("/api/report", { roundId, side }, { quiet: true }),
      onReported: () => remember(gallery.reported, REPORTED_KEY, solo.pair[i]),
    });
  }

  let verdict;
  if (res.correct) {
    const before = points();
    const earned = SPEED_BONUS.find((b) => answeredMs <= b.withinMs)?.points ?? 0;
    solo.streak += 1;
    if (earned) showBonus(earned);
    if (countsForBest() && points() > solo.best) {
      solo.best = points();
      writeBest(solo.best);
    }
    // Only the round that first passes the old record (and only if there was one).
    const passedRecord = countsForBest() && solo.bestAtStart > 0 && before <= solo.bestAtStart && points() > solo.bestAtStart;
    const target = solo.challenge?.points;
    const passedFriend = solo.challenge && before <= target && points() > target;
    verdict = (earned ? `Correct! Speed bonus +${earned}.` : "Correct!") + (passedRecord ? " New best!" : "")
      + (passedFriend ? ` You passed ${solo.challenge.who}!` : "");
  } else {
    solo.runOver = true;
    const why = res.choice === "timeout" ? "Time's up." : "Wrong.";
    const total = solo.bonus
      ? `Streak ${solo.streak} + speed bonus ${solo.bonus} = ${points()} points.`
      : `${points()} points.`;
    verdict = `${why} The answer was "${label(res.correctChoice)}". ${total}`;
    if (solo.challenge) {
      const { who, points: theirs } = solo.challenge;
      verdict += points() > theirs ? ` You beat ${who}: ${points()} vs ${theirs}!`
        : points() === theirs ? ` A tie with ${who}: ${theirs} each.`
        : ` ${who} wins: ${theirs} vs ${points()}.`;
    }
  }
  $("streak").textContent = solo.streak;
  if (!solo.topic && !solo.challenge) $("best").textContent = solo.best;   // else the post shows a topic or a target
  showResult(verdict, solo.runOver ? "Play again" : "Next");
  $("share-run").hidden = !solo.runOver;
  $("share-run").textContent = "Challenge a friend";
  $("next-btn").focus({ preventScroll: true });
  announce(verdict);
}

function points() {
  return solo.streak + solo.bonus;
}

// Topic runs (and challenges made from one) aren't the usual difficulty mix.
function countsForBest() {
  return !solo.topic && !solo.challenge?.topic;
}

// --------------------------------------------------------------------------
// Challenge links: a finished run saved on the server, played by a friend.

// Save this run (once), then open a popup with its link, a QR code, Copy, and
// (where the browser has one) the system share sheet.
async function shareRun() {
  const btn = $("share-run");
  if (!solo.shareLink) {
    btn.textContent = "Making link…";
    const name = $("nickname").value.trim();
    const res = await api("/api/challenge", { roundIds: solo.roundIds, bonus: solo.bonus, name, topic: !countsForBest() }, { quiet: true });
    btn.textContent = "Challenge a friend";
    if (!res) { btn.textContent = "Couldn't make a link. Try again"; return; }
    solo.shareLink = `${location.origin}${location.pathname}?challenge=${res.id}`;
  }
  $("share-pitch").textContent = `You scored ${points()}. Send this link or let a friend scan the code.`;
  $("share-link").value = solo.shareLink;
  drawQR($("share-qr"), solo.shareLink);
  $("share-copy").textContent = "Copy link";
  $("share-native").hidden = !navigator.share;
  $("share-box").showModal();
  $("share-link").select();
}

$("share-copy").addEventListener("click", async () => {
  try {
    await navigator.clipboard.writeText(solo.shareLink);
    $("share-copy").textContent = "Copied!";
  } catch {
    $("share-link").select();                  // clipboard blocked: leave it selected to copy by hand
    $("share-copy").textContent = "Press Ctrl+C";
  }
});
$("share-native").addEventListener("click", () => {
  navigator.share({ title: "PENCILSLOP challenge", text: `I scored ${points()} on PENCILSLOP. Can you beat me?`, url: solo.shareLink })
    .catch(() => {});                          // cancelled or unavailable: the popup stays open
});
$("share-close").addEventListener("click", () => $("share-box").close());
// Clicking the dimmed area outside the card closes it too.
$("share-box").addEventListener("click", (e) => { if (e.target === $("share-box")) $("share-box").close(); });

// A challenge link (?challenge=ID): show who to beat on the start card; Play plays
// their pairs. The topic buttons are hidden (the logo/Menu goes back to a normal start).
async function loadChallenge(id) {
  if (!id) return;
  const res = await fetch("/api/challenge/get", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ id }) })
    .then((r) => r.json()).catch(() => ({ error: "Couldn't load the challenge." }));
  const banner = $("challenge-banner");
  banner.hidden = false;
  if (res.error) { banner.textContent = `${res.error} You can still play a normal run.`; return; }
  const who = res.name || "A friend";
  solo.challenge = { id, who, points: res.points, topic: res.topic };
  banner.textContent = `${who} challenged you: beat ${res.points} point${res.points === 1 ? "" : "s"} on the same pairs.`;
  $("start-btn").textContent = "Accept challenge";
  $("topic-picks").hidden = true;
  fitCard($("start"));
}

// The +N badge next to the streak; replays its pop each time it grows.
function showBonus(earned) {
  solo.bonus += earned;
  const badge = $("bonus");
  badge.textContent = `+${solo.bonus}`;
  badge.hidden = false;
  badge.classList.remove("pop");
  void badge.offsetWidth;            // restart the animation
  badge.classList.add("pop");
}

// quiet: a failure doesn't interrupt the game (used for optional actions like reporting).
async function api(path, body = {}, { quiet = false } = {}) {
  try {
    const res = await fetch(path, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
    if (!res.ok) throw new Error((await res.json().catch(() => ({}))).error || res.statusText);
    return await res.json();
  } catch (err) {
    if (quiet) return null;
    showError(`Something went wrong: ${err.message}`);
    showResult("", "Try again");
    return null;
  }
}

function readBest() {
  try { return Number(localStorage.getItem(BEST_KEY)) || 0; } catch { return 0; }
}
function writeBest(n) {
  try { localStorage.setItem(BEST_KEY, String(n)); } catch { /* ignore */ }
}

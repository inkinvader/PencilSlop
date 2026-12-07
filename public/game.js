// PENCILSLOP solo game. Holds only presentation state; the server owns the answers
// and the crowd votes. Personal best lives in localStorage on this device. The
// screen pieces (curtains, clock, labels) come from gallery.js.
//
// Round sequence: curtains close → next pair loads behind them → curtains open →
// clock starts → answer → reveal (curtains stay open) → Next / Play again → repeat.

const BEST_KEY = "pencilslop-best";
// One vote and one report per device per image: the browser remembers the image IDs
// (VOTED_KEY, readIds and remember are in gallery.js).
const REPORTED_KEY = "pencilslop-reported";
const LOAD_ATTEMPTS = 3;                // pairs to try when an image fails to load
// Speed bonus for a correct answer, by time since the clock started (first match wins).
// Points total = streak + bonus. Best is the best points total.
const SPEED_BONUS = [{ withinMs: 500, points: 2 }, { withinMs: 1000, points: 1 }];

const solo = {
  streak: 0, best: readBest(), roundId: null, seconds: 10, clockStart: 0,
  runOver: false, busy: false, seen: [],
  topic: null,                // topic run: { label, ids } (image IDs closest first); null = normal run
  bonus: 0,                   // speed bonus points this run
  bestAtStart: 0,             // best when this run began; "New best!" shows once, on passing it
  pair: [],                   // image IDs of the current round [left, right]
  voted: readIds(VOTED_KEY),        // images this device has already voted on
  reported: readIds(REPORTED_KEY),  // images this device has already reported
};

$("best").textContent = solo.best;
// Going back to the menu mid-run ends the streak (best is already saved).
gallery.leaveChecks.push(() => (gallery.onAnswer === submit && !solo.runOver && solo.streak > 0
  ? `Leave this run? Your streak of ${solo.streak} ends here.` : null));
$("start-btn").addEventListener("click", startRun);
$("topic").addEventListener("keydown", (e) => { if (e.key === "Enter") startRun(); });
$("next-btn").addEventListener("click", () => {
  if (gallery.onAnswer !== submit) return;           // the button belongs to solo play
  solo.runOver ? startRun() : nextRound();
});

// A run, or a topic run if the start card's Topic field has text (Play again keeps
// the topic). Topic runs never change the best score: their images aren't the
// usual difficulty mix.
async function startRun() {
  if (solo.busy) return;
  const label = $("topic").value.trim();
  if (!label) solo.topic = null;
  else if (solo.topic?.label !== label) {
    solo.busy = true;
    $("start-btn").textContent = "Finding images…";
    const res = await fetch("/api/topic", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ topic: label }) })
      .then((r) => r.json()).catch(() => ({ error: "Couldn't search right now. Try again." }));
    const found = res.topicIds ? res : null;
    $("start-btn").textContent = "Play";
    solo.busy = false;
    $("topic-error").textContent = found ? "" : res.error;
    $("topic-error").hidden = !!found;
    if (!found) return;
    solo.topic = { label, ids: found.topicIds };
  }
  document.activeElement?.blur();    // keyboard answers go to the game, not the Topic field
  answerTo(submit);
  solo.streak = 0;
  solo.bonus = 0;
  solo.runOver = false;
  solo.seen = [];
  solo.bestAtStart = solo.best;
  if (solo.topic) setStats("Streak", 0, "Topic", solo.topic.label);
  else setStats("Streak", 0, "Best", solo.best);
  $("bonus").hidden = true;          // appears only once a bonus is earned
  $("start").hidden = true;
  nextRound();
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
    const next = await api("/api/round", { streak: solo.streak, seen: solo.seen, topicIds: solo.topic?.ids });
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
      reported: solo.reported,
      send: () => api("/api/report", { roundId, side }, { quiet: true }),
      onReported: () => remember(solo.reported, REPORTED_KEY, solo.pair[i]),
    });
  }

  let verdict;
  if (res.correct) {
    const before = points();
    const earned = SPEED_BONUS.find((b) => answeredMs <= b.withinMs)?.points ?? 0;
    solo.streak += 1;
    if (earned) showBonus(earned);
    if (!solo.topic && points() > solo.best) {
      solo.best = points();
      writeBest(solo.best);
    }
    // Only the round that first passes the old record (and only if there was one).
    const passedRecord = !solo.topic && solo.bestAtStart > 0 && before <= solo.bestAtStart && points() > solo.bestAtStart;
    verdict = (earned ? `Correct! Speed bonus +${earned}.` : "Correct!") + (passedRecord ? " New best!" : "");
  } else {
    solo.runOver = true;
    const why = res.choice === "timeout" ? "Time's up." : "Wrong.";
    const total = solo.bonus
      ? `Streak ${solo.streak} + speed bonus ${solo.bonus} = ${points()} points.`
      : `${points()} points.`;
    verdict = `${why} The answer was "${label(res.correctChoice)}". ${total}`;
  }
  $("streak").textContent = solo.streak;
  if (!solo.topic) $("best").textContent = solo.best;
  showResult(verdict, solo.runOver ? "Play again" : "Next");
  $("next-btn").focus({ preventScroll: true });
  announce(verdict);
}

function points() {
  return solo.streak + solo.bonus;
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

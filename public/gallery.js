// PENCILSLOP gallery: the screen pieces shared by solo play (game.js) and the
// multiplayer modes (party.js): curtains, clock, answer plaques, wall labels and
// side names. Loaded first; everything here is a plain global for the other scripts.

const MIN_VOTES_TO_SHOW = 3;   // hide crowd percentages until an image has this many votes
const CURTAIN_MS = 900;        // must match --curtain-ms in style.css and CURTAIN_MS in src/room.js
const LOW_TIME_S = 3;          // the clock number turns red at this many seconds left
// Must match the phone breakpoint in style.css: there the pieces stack, so the
// sides are called Top and Bottom instead of Left and Right.
const STACKED = window.matchMedia("(max-width: 700px)");
const KEYS = { l: "left", arrowleft: "left", r: "right", arrowright: "right", b: "both", n: "neither" };

const MAX_REMEMBERED = 5000;            // keep each remembered ID list bounded
// Images this device has seen revealed (solo or multiplayer); they unlock in the
// Most Fooling gallery. Votes cast before this list existed count as seen.
const SEEN_KEY = "pencilslop-seen";
const VOTED_KEY = "pencilslop-voted";
// One report per device per image (solo and multiplayer).
const REPORTED_KEY = "pencilslop-reported";

const $ = (id) => document.getElementById(id);
const gallery = {
  curtainsOpen: false, clockFrame: 0, onAnswer: null, seen: null,
  // Each mode adds a check here: it returns a question to confirm before going back
  // to the menu when leaving would lose something (a streak, a room), else null.
  leaveChecks: [],
};
gallery.seen = readIds(SEEN_KEY);
gallery.reported = readIds(REPORTED_KEY);
if (!gallery.seen.size) for (const id of readIds(VOTED_KEY)) gallery.seen.add(id);

buildClockTicks();
nameSides();
STACKED.addEventListener("change", nameSides);
// The topic buttons are added by game.js, so fit once everything has loaded
// (party.js refits the lobby whenever it changes).
const fitMenuCards = () => { fitCard($("start")); fitCard($("lobby")); };
window.addEventListener("load", fitMenuCards);
window.addEventListener("resize", fitMenuCards);

// Phones: a menu card (start, lobby) shrinks (CSS zoom) to fit a short screen
// instead of scrolling. Zoom scales the card's max-height too, so that limit is
// lifted while zoomed. Below MIN_CARD_ZOOM the text would be too small, so the
// card scrolls instead (e.g. a lobby with a long player list).
const MIN_CARD_ZOOM = 0.7;
function fitCard(card) {
  card.style.zoom = "";
  card.style.maxHeight = "";
  if (!STACKED.matches || card.hidden) return;
  const room = window.innerHeight - 24;          // the card's margin from the screen edges
  const zoom = room / card.scrollHeight;
  if (zoom < 1 && zoom >= MIN_CARD_ZOOM) {
    card.style.maxHeight = "none";
    card.style.zoom = String(zoom);
  }
}

// Answers go to whichever mode is playing (set with answerTo).
$("answers").addEventListener("click", (e) => {
  const btn = e.target.closest("button[data-choice]");
  if (btn && !btn.disabled) gallery.onAnswer?.(btn.dataset.choice);
});
// Keyboard answers: L / ← left, R / → right, B both, N neither (Enter/Space work on focused buttons).
document.addEventListener("keydown", (e) => {
  if (e.ctrlKey || e.metaKey || e.altKey || e.target.matches("input")) return;
  const choice = KEYS[e.key.toLowerCase()];
  const enabled = !$("answers").hidden && !$("answers").querySelector("button").disabled;
  if (choice && enabled && gallery.onAnswer) {
    e.preventDefault();
    gallery.onAnswer(choice);
  }
});

// The logo goes back to the menu (start screen) from any screen.
$("home-link").addEventListener("click", (e) => {
  e.preventDefault();
  const question = gallery.leaveChecks.map((check) => check()).find(Boolean);
  if (question && !confirm(question)) return;
  goHome();
});

// Reloading the page is the one way back to the menu: every mode starts clean,
// and a room connection closes with the page. Drops ?room= so it isn't rejoined.
function goHome() {
  location.href = location.pathname;
}

// A large 3, 2, 1 over the closed curtains before the first round of a room's first
// game (Party and Head-to-head only); resolves when it reaches zero.
function countdown(ms) {
  const box = $("countdown");
  const end = performance.now() + ms;
  announce("Get ready.");
  return new Promise((resolve) => {
    const tick = () => {
      const left = Math.ceil((end - performance.now()) / 1000);
      if (left <= 0) {
        box.hidden = true;
        return resolve();
      }
      if (box.textContent !== String(left)) {
        box.textContent = left;
        box.classList.remove("pop");
        void box.offsetWidth;                // restart the pop animation for each number
        box.classList.add("pop");
      }
      box.hidden = false;
      setTimeout(tick, 100);
    };
    tick();
  });
}

function answerTo(handler) {
  gallery.onAnswer = handler;
}

// --------------------------------------------------------------------------
// Curtains: both pieces open and close together. Resolves when the slide ends.

function setCurtains(open) {
  if (gallery.curtainsOpen === open) return Promise.resolve();
  gallery.curtainsOpen = open;
  document.body.classList.toggle("curtains-open", open);
  return new Promise((resolve) => setTimeout(resolve, CURTAIN_MS + 50));
}

// Behind closed curtains: clear last round's labels, rings and descriptions.
function clearPieces() {
  for (const side of ["left", "right"]) {
    $(`${side}-cap`).replaceChildren();
    $(`${side}-piece`).classList.remove("is-ai", "is-human");
    $(`${side}-img`).alt = `${sideName(side)} artwork`;
  }
}

// Resolves true when the image loaded, false when it failed.
function loadImage(img, src) {
  return new Promise((resolve) => {
    img.onload = () => resolve(true);
    img.onerror = () => resolve(false);
    img.src = src;
  });
}

// --------------------------------------------------------------------------
// Clock: the hand sweeps once over the round; the number counts down.

function buildClockTicks() {
  const ns = "http://www.w3.org/2000/svg";
  for (let i = 0; i < 60; i++) {
    const major = i % 5 === 0;
    const tick = document.createElementNS(ns, "line");
    tick.setAttribute("x1", 60); tick.setAttribute("x2", 60);
    tick.setAttribute("y1", 12); tick.setAttribute("y2", major ? 20 : 15);
    tick.setAttribute("class", major ? "tick tick-major" : "tick");
    tick.setAttribute("transform", `rotate(${i * 6} 60 60)`);
    $("clock-ticks").append(tick);
  }
}

function resetClock(seconds) {
  stopClock();
  drawClock(seconds, 0);
}

function stopClock() {
  cancelAnimationFrame(gallery.clockFrame);
}

function drawClock(secondsLeft, fraction) {
  $("clock-hand").setAttribute("transform", `rotate(${fraction * 360} 60 60)`);
  $("timer").textContent = secondsLeft;
  $("timer").classList.toggle("low", secondsLeft <= LOW_TIME_S && fraction > 0);
}

// Run the clock for `seconds` (a late joiner may get less than the full round);
// calls onTimeout when it reaches zero. Returns the start time (performance.now()).
function startClock(seconds, onTimeout, fullSeconds = seconds) {
  const start = performance.now() - (fullSeconds - seconds) * 1000;
  const end = start + fullSeconds * 1000;
  const frame = (now) => {
    const msLeft = Math.max(0, end - now);
    drawClock(Math.ceil(msLeft / 1000), 1 - msLeft / (fullSeconds * 1000));
    if (msLeft === 0) onTimeout();
    else gallery.clockFrame = requestAnimationFrame(frame);
  };
  gallery.clockFrame = requestAnimationFrame(frame);
  return start;
}

// --------------------------------------------------------------------------
// Console: answer plaques during a round, the result line after it.

function setAnswersEnabled(on) {
  for (const b of $("answers").querySelectorAll("button")) b.disabled = !on;
}

function showAnswers(enabled) {
  $("result").hidden = true;
  $("meters").hidden = true;                // the party answer meters belong to one reveal
  $("answers").hidden = false;
  setAnswersEnabled(enabled);
}

// The result line; `button` is the Next/Play again label, or null for none.
function showResult(text, button = null) {
  $("verdict").textContent = text;
  $("next-btn").hidden = !button;
  if (button) $("next-btn").textContent = button;
  $("answers").hidden = true;
  $("result").hidden = false;
}

// Clock post figures: two labelled numbers above and below the clock.
function setStats(topLabel, topValue, bottomLabel, bottomValue) {
  $("stat-top-label").textContent = topLabel;
  $("streak").textContent = topValue;
  $("stat-bottom-label").textContent = bottomLabel;
  $("best").textContent = bottomValue;
}

// --------------------------------------------------------------------------
// Wall labels

// Museum wall label under each frame. Human works: verdict, title, artist, crowd
// result, source link. AI images: verdict and crowd result only, plus a License
// link when the server sends one (licenses that require attribution).
// `report`: { imageId, reported (Set of reported IDs), send() -> ok, onReported() }
// to show a Report button (solo play, and the host in multiplayer), or null for none.
function showReveal(side, img, report = null) {
  remember(gallery.seen, SEEN_KEY, imageId($(`${side}-img`).src));
  $(`${side}-piece`).classList.add(img.isAI ? "is-ai" : "is-human");
  $(`${side}-img`).alt = img.isAI ? `AI-generated image (${sideName(side).toLowerCase()})` : `${img.title}, ${img.artist}`;
  const cap = $(`${side}-cap`);
  cap.replaceChildren();

  cap.append(el("span", "verdict-tag", img.isAI ? "AI-generated" : "Human-made"));
  if (!img.isAI) {
    cap.append(el("span", "art-title", img.title));
    cap.append(el("span", "art-artist", img.artist));
  }

  // Share of earlier players who judged this image correctly.
  const total = img.votesAI + img.votesReal;
  const right = img.isAI ? img.votesAI : img.votesReal;
  cap.append(el("span", "art-votes",
    total >= MIN_VOTES_TO_SHOW
      ? `${Math.round((right / total) * 100)}% of ${total} players got it right`
      : "Not enough votes yet"));

  const row = el("span", "placard-row");
  if (img.sourceUrl) {
    const link = el("a", "", img.isAI ? "License" : "Source");
    link.href = img.sourceUrl;
    link.target = "_blank";
    link.rel = "noopener";
    link.setAttribute("aria-label", img.isAI ? `Image source and license (${img.license})` : `Source and license for ${img.title}`);
    row.append(link);
  }

  // Players flag unfair images (watermark, text, wrong label); enough reports hide
  // it. Each device can report an image once, even if it comes up again later.
  if (report) {
    const flag = el("button", "flag", "Report image");
    if (report.reported.has(report.imageId)) {
      flag.textContent = "Already reported";
      flag.disabled = true;
    }
    flag.addEventListener("click", async () => {
      flag.disabled = true;
      const ok = await report.send();
      if (ok) report.onReported();
      flag.textContent = ok ? "Reported, thanks" : "Couldn't report";
    });
    row.append(flag);
  }
  cap.append(row);
}

// --------------------------------------------------------------------------
// Names and small helpers

function label(choice) {
  if (choice === "left" || choice === "right") return `${sideName(choice)} is AI`;
  return { both: "Both are AI", neither: "Neither are AI", timeout: "No answer" }[choice];
}

// "Left"/"Right" side by side; "Top"/"Bottom" when the pieces are stacked (phones).
function sideName(side) {
  if (STACKED.matches) return side === "left" ? "Top" : "Bottom";
  return side === "left" ? "Left" : "Right";
}

// Label the answer plaques and the artwork descriptions for the current layout.
function nameSides() {
  for (const node of document.querySelectorAll("[data-side]")) node.textContent = sideName(node.dataset.side);
  for (const side of ["left", "right"]) {
    if (!$(`${side}-piece`).matches(".is-ai, .is-human")) $(`${side}-img`).alt = `${sideName(side)} artwork`;
  }
}

// Remembered image ID lists (seen, voted, reported). localStorage can throw in
// private windows; the game still works without it.
function readIds(key) {
  try { return new Set(JSON.parse(localStorage.getItem(key) || "[]")); } catch { return new Set(); }
}
function remember(set, key, ...ids) {
  for (const id of ids) set.add(id);
  try { localStorage.setItem(key, JSON.stringify([...set].slice(-MAX_REMEMBERED))); } catch { /* ignore */ }
}

// "/img/0123456789abcdef.jpg" -> "0123456789abcdef"
function imageId(path) {
  return path.split("/").pop().split(".")[0];
}

function el(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text != null) node.textContent = text;
  return node;
}

function announce(msg) {
  $("announce").textContent = msg;
}

function showError(msg) {
  $("error").textContent = msg;
  $("error").hidden = !msg;
}

// Draw a link as a QR code (SVG squares) inside box and show it. Used by the room
// lobby and the challenge popup. public/vendor/qrcode.js (MIT) computes the pattern
// locally; nothing is sent anywhere. Returns false if the library didn't load.
function drawQR(box, link) {
  if (typeof qrcode !== "function") return false;
  const qr = qrcode(0, "M");                 // smallest size that fits; medium error correction
  qr.addData(link);
  qr.make();
  const n = qr.getModuleCount();
  const quiet = 2;                           // blank border scanners need, in squares
  let path = "";
  for (let r = 0; r < n; r++) for (let c = 0; c < n; c++) if (qr.isDark(r, c)) path += `M${c + quiet} ${r + quiet}h1v1h-1z`;
  const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
  svg.setAttribute("viewBox", `0 0 ${n + 2 * quiet} ${n + 2 * quiet}`);
  svg.setAttribute("shape-rendering", "crispEdges");
  const rect = document.createElementNS(svg.namespaceURI, "rect");
  rect.setAttribute("width", "100%"); rect.setAttribute("height", "100%"); rect.setAttribute("fill", "#fff");
  const dots = document.createElementNS(svg.namespaceURI, "path");
  dots.setAttribute("d", path); dots.setAttribute("fill", "#1b1410");
  svg.append(rect, dots);
  box.replaceChildren(svg);
  box.hidden = false;
  return true;
}

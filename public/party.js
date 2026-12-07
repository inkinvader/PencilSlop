// PENCILSLOP multiplayer: Party (up to 30 players, points for speed) and
// Head-to-head (2 players, the faster correct answer wins the round). The room on
// the server (src/room.js) runs the game; this page shows it and sends answers.
// Everyone plays on their own device. Multiplayer answers don't change the crowd stats.

const NAME_KEY = "pencilslop-nickname";
const RECONNECT_TRIES = 8;
// The host's connection dropped: wait this long for them to come back (a reload,
// a network blip), then tell the players and go back to the menu.
const HOST_GONE_MS = 10000;
const HOST_GONE_NOTICE_MS = 3000;            // how long "Lost connection to the host." shows first
const MODE_TITLE = { party: "Party room", duel: "Head-to-head" };
// Answer meters: each answer's plaque metal and symbol, as on the answer buttons.
const METER_STYLE = {
  left: { metal: "p-brass", symbol: "▲" }, both: { metal: "p-bronze", symbol: "◆" },
  neither: { metal: "p-copper", symbol: "●" }, right: { metal: "p-pewter", symbol: "■" },
};

const room = {
  code: null, mode: null, you: null, ws: null, lobby: null,
  round: 0, total: 0, answered: false, leaving: false, tries: 0,
  standings: [],              // [{id, name, score}] best first, from the latest lobby or reveal
};

$("nickname").value = readName();
$("party-btn").addEventListener("click", () => createRoom("party"));
$("duel-btn").addEventListener("click", () => createRoom("duel"));
$("join-btn").addEventListener("click", () => joinRoom($("join-code").value));
$("join-code").addEventListener("keydown", (e) => { if (e.key === "Enter") joinRoom($("join-code").value); });
$("join-code").addEventListener("input", (e) => { e.target.value = e.target.value.toUpperCase().replace(/[^A-Z]/g, ""); });
$("rounds").addEventListener("change", () => send({ type: "settings", rounds: Number($("rounds").value) }));
$("play-along").addEventListener("change", () => send({ type: "settings", playAlong: $("play-along").checked }));
$("room-start").addEventListener("click", () => send({ type: "start" }));
$("final-again").addEventListener("click", () => send({ type: "again" }));
$("lobby-leave").addEventListener("click", leaveRoom);
$("final-leave").addEventListener("click", leaveRoom);
$("copy-link").addEventListener("click", copyInvite);
gallery.leaveChecks.push(() => (room.lobby ? `Leave room ${room.code}?` : null));

// An invite link (?room=CODE) fills in the code.
const invited = new URLSearchParams(location.search).get("room");
if (invited) $("join-code").value = invited.toUpperCase().replace(/[^A-Z]/g, "").slice(0, 4);

// --------------------------------------------------------------------------
// Joining

async function createRoom(mode) {
  if (!nickname()) return;
  const res = await fetch("/api/rooms", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ mode }) })
    .then((r) => (r.ok ? r.json() : null)).catch(() => null);
  if (!res) return formError("Couldn't create a room. Try again.");
  connect(res.code);
}

function joinRoom(code) {
  code = (code || "").toUpperCase().trim();
  if (!nickname()) return;
  if (!/^[A-Z]{4}$/.test(code)) return formError("Room codes are 4 letters.");
  connect(code);
}

// The nickname is required for multiplayer and remembered on this device.
function nickname() {
  const name = $("nickname").value.trim().slice(0, 16);
  if (!name) {
    formError("Pick a nickname first.");
    $("nickname").focus();
    return null;
  }
  try { localStorage.setItem(NAME_KEY, name); } catch { /* ignore */ }
  return name;
}

function connect(code) {
  formError("");
  room.code = code;
  room.leaving = false;
  const ws = new WebSocket(`${location.protocol === "https:" ? "wss" : "ws"}://${location.host}/api/rooms/${code}/ws`);
  room.ws = ws;
  ws.onopen = () => {
    room.tries = 0;
    ws.send(JSON.stringify({ type: "hello", playerId: playerIdFor(code), name: nickname() }));
  };
  ws.onmessage = (e) => handle(JSON.parse(e.data));
  ws.onclose = (e) => {
    if (room.ws !== ws || room.leaving) return;
    if (!room.lobby) return formError("That room doesn't exist. Check the code.");
    // Dropped connection: come back with the same player ID (and score).
    if (e.code !== 4000 && room.tries < RECONNECT_TRIES) {
      room.tries += 1;
      showError("Connection lost. Reconnecting…");
      setTimeout(() => room.ws === ws && connect(code), 500 * room.tries);
    } else {
      showError(e.code === 4000 ? "This room is open in another tab." : "Lost the connection to the room.");
    }
  };
}

// One player ID per room per tab, kept for the session so a reload rejoins.
function playerIdFor(code) {
  const key = `pencilslop-player-${code}`;
  try {
    let id = sessionStorage.getItem(key);
    if (!id) sessionStorage.setItem(key, (id = crypto.randomUUID().replace(/-/g, "")));
    return id;
  } catch {
    return (room.fallbackId ??= crypto.randomUUID().replace(/-/g, ""));
  }
}

function send(msg) {
  if (room.ws?.readyState === WebSocket.OPEN) room.ws.send(JSON.stringify(msg));
}

function leaveRoom() {
  room.leaving = true;
  room.ws?.close();
  goHome();
}

// --------------------------------------------------------------------------
// Messages from the room

function handle(msg) {
  if (msg.type !== "error") showError("");
  if (msg.type === "welcome") {
    room.you = msg.you;
    answerTo(answer);                        // the plaques now answer for this room
    $("start").hidden = true;
    $("bonus").hidden = true;                // the solo speed bonus doesn't apply here
    history.replaceState(null, "", `?room=${room.code}`);
  } else if (msg.type === "lobby") showLobby(msg);
  else if (msg.type === "round") roundStarts(msg);
  else if (msg.type === "go") answersOpen(msg);
  else if (msg.type === "progress") progress(msg);
  else if (msg.type === "reveal") showRoundResult(msg);
  else if (msg.type === "final") showFinal(msg);
  else if (msg.type === "error") {
    if (!room.lobby || msg.fatal) {
      room.leaving = true;
      room.ws?.close();
      $("start").hidden = false;
      formError(msg.message);
    } else {
      $("lobby-error").textContent = msg.message;
      $("lobby-error").hidden = false;
    }
  }
}

function isHost() {
  return room.lobby?.hostId === room.you;
}

// A Party host who unticked "Play along": this screen is the big display.
function isPresenting() {
  return !!room.you && room.lobby?.presenterId === room.you;
}

// The lobby card while waiting; between rounds it only updates the player list.
function showLobby(lobby) {
  room.lobby = lobby;
  room.mode = lobby.mode;
  if (lobby.phase === "lobby" || !room.standings.length) {
    room.standings = lobby.players.filter((p) => p.id !== lobby.presenterId).sort((a, b) => b.score - a.score);
  }
  $("lobby-title").textContent = MODE_TITLE[lobby.mode];
  $("room-code").textContent = lobby.code;
  showRoomQR(lobby.code);
  $("rounds").max = lobby.maxRounds;
  if (document.activeElement !== $("rounds")) $("rounds").value = lobby.rounds;

  const list = $("player-list");
  list.replaceChildren(...lobby.players.map((p) => {
    const item = el("li", p.connected ? "" : "away", p.name);
    if (p.id === lobby.hostId) item.append(el("span", "tag", "host"));
    if (p.id === lobby.presenterId) item.append(el("span", "tag", "big screen"));
    if (p.id === room.you) item.append(el("span", "tag", "you"));
    return item;
  }));
  const here = lobby.players.filter((p) => p.connected && p.id !== lobby.presenterId).length;
  $("host-controls").hidden = !isHost();
  $("play-along-field").hidden = lobby.mode !== "party";
  $("play-along").checked = !isPresenting();
  $("room-start").disabled = here < lobby.minPlayers;
  $("room-start").textContent = here < lobby.minPlayers ? `Waiting for ${lobby.minPlayers - here} more` : "Start";
  $("lobby-wait").hidden = isHost();
  $("lobby-error").hidden = true;

  watchHost(lobby);

  const inLobby = lobby.phase === "lobby";
  $("lobby").hidden = !inLobby;
  fitCard($("lobby"));                       // phones: shrink to fit as players join
  if (inLobby) {
    $("final").hidden = true;
    setStats("Players", here, "Rounds", lobby.rounds);
    showAnswers(false);
    $("answers").hidden = true;
    setCurtains(false).then(clearPieces);
  }
}

// A new pair: close the curtains, load it behind them, then tell the room.
async function roundStarts(msg) {
  room.round = msg.n;
  room.total = msg.total;
  room.answered = false;
  $("lobby").hidden = true;
  $("final").hidden = true;
  resetClock(msg.seconds);
  showAnswers(false);
  if (isPresenting()) $("answers").hidden = true;
  renderStats();
  await setCurtains(false);
  clearPieces();
  await Promise.all([loadImage($("left-img"), msg.left), loadImage($("right-img"), msg.right)]);
  if (room.round === msg.n) send({ type: "loaded", round: msg.n });
}

// Everyone has the pair: (round 1: count down 3-2-1), open the curtains, then the
// clock runs. A late joiner gets only the time that's left.
async function answersOpen(msg) {
  if (msg.n !== room.round) return;
  if (msg.countdownMs > 0) await countdown(msg.countdownMs);
  if (msg.n !== room.round) return;
  await setCurtains(true);
  if (msg.n !== room.round || room.answered) return;
  const secondsLeft = Math.max(0, (msg.msLeft - CURTAIN_MS) / 1000);
  if (isPresenting()) {                      // the big screen shows the clock, not the buttons
    showResult("Players are answering…");
    startClock(secondsLeft, () => showResult("Time's up. Revealing…"), 10);
    return;
  }
  setAnswersEnabled(true);
  announce(`Round ${msg.n}. ${Math.ceil(secondsLeft)} seconds.`);
  startClock(secondsLeft, () => {
    setAnswersEnabled(false);
    if (!room.answered) showResult("Time's up. Waiting for the reveal…");
  }, 10);
}

function answer(choice) {
  if (room.answered || isPresenting()) return;
  room.answered = true;
  stopClock();
  setAnswersEnabled(false);
  send({ type: "answer", round: room.round, choice });
  showResult(`You said "${label(choice)}". Waiting for the others…`);
}

function progress(msg) {
  if (isPresenting()) $("verdict").textContent = `Players are answering… ${msg.answered} of ${msg.of} answered`;
  else if (room.answered) $("verdict").textContent = `Waiting for the others… ${msg.answered} of ${msg.of} answered`;
}

// The reveal: wall labels for both pieces, then this player's result and place.
function showRoundResult(msg) {
  stopClock();
  room.round = msg.n;
  room.total = msg.total;
  room.standings = msg.standings;
  renderStats();
  showReveal("left", msg.left);
  showReveal("right", msg.right);
  const mine = msg.results.find((r) => r.id === room.you);
  const truth = `The answer was "${label(msg.correctChoice)}".`;
  let line;
  if (msg.mode === "duel") {
    const winner = msg.results.find((r) => r.id === msg.roundWinner);
    const score = duelScore();
    line = !winner ? `Nobody got it. ${truth} ${score}`
      : winner.id === room.you ? `You won the round! ${score}`
      : `${winner.name} won the round. ${mine?.correct ? "You were right, but slower." : truth} ${score}`;
  } else if (isPresenting()) {
    const right = msg.results.filter((r) => r.correct).length;
    const leader = msg.standings[0];
    line = `${truth} ${right} of ${msg.results.length} got it.` + (leader ? ` ${leader.name} leads with ${leader.score}.` : "");
  } else {
    const place = placeOf(msg.standings, room.you);
    const flame = mine?.streak >= msg.streakFlame ? ` 🔥${mine.streak} in a row!` : "";
    line = (mine?.correct ? `Correct! +${mine.points}.${flame}` : mine?.choice === "timeout" ? `No answer. ${truth}` : `Wrong. ${truth}`)
      + ` You're ${ordinal(place)} of ${msg.standings.length}.`;
  }
  room.revealLine = line;
  showRevealControls();
  if (msg.mode === "party") showMeters(msg.results, msg.correctChoice, msg.streakFlame);
  announce(line);
}

// After a reveal the room waits for the host: the host gets the Next button
// (on phones it floats at the bottom of the screen, so no scrolling to find it),
// everyone else a waiting note.
function showRevealControls() {
  const last = room.round >= room.total;
  if (isHost()) showResult(room.revealLine, last ? "Final scores" : "Next round");
  else showResult(`${room.revealLine} Waiting for the host…`);
  $("next-btn").classList.toggle("float-next", isHost());
}

// The host's connection dropped (lobby update with the host not connected): wait
// HOST_GONE_MS for them to come back, then say so and return to the menu.
function watchHost(lobby) {
  const host = lobby.players.find((p) => p.id === lobby.hostId);
  const gone = lobby.hostId !== room.you && host && !host.connected;
  if (!gone) {
    clearTimeout(room.hostTimer);
    room.hostTimer = null;
    return;
  }
  if (room.hostTimer) return;
  room.hostTimer = setTimeout(() => {
    room.leaving = true;
    room.ws?.close();
    showError("Lost connection to the host. Going back to the menu…");
    announce("Lost connection to the host.");
    setTimeout(goHome, HOST_GONE_NOTICE_MS);
  }, HOST_GONE_MS);
}

// The host's Next button (shared with solo; game.js ignores it during a room).
$("next-btn").addEventListener("click", () => {
  if (gallery.onAnswer !== answer || !isHost()) return;
  $("next-btn").hidden = true;               // one click; the room sends the next round
  send({ type: "next", round: room.round });
});

// Kahoot-style meters: one bar per answer, as tall as its share of the players,
// in the same order as the answer buttons on this screen. The correct answer's bar
// stays bright with a check mark; the others dim.
function showMeters(results, correctChoice, streakFlame) {
  const order = STACKED.matches ? ["left", "right", "both", "neither"] : ["left", "both", "neither", "right"];
  const counts = Object.fromEntries(order.map((c) => [c, results.filter((r) => r.choice === c).length]));
  const most = Math.max(1, ...Object.values(counts));
  const meters = $("meters");
  meters.replaceChildren(...order.map((choice) => {
    const correct = choice === correctChoice;
    const meter = el("div", `meter${correct ? " is-correct" : ""}`);
    const bar = el("div", `meter-bar ${METER_STYLE[choice].metal}`);
    bar.style.setProperty("--share", 0);
    bar.dataset.share = counts[choice] / most;
    const name = choice === "left" || choice === "right" ? sideName(choice) : choice === "both" ? "Both" : "Neither";
    meter.append(el("span", "meter-count", `${counts[choice]}${correct ? " ✓" : ""}`), bar,
      el("span", "meter-label", `${METER_STYLE[choice].symbol} ${name}`));
    return meter;
  }));
  const silent = results.filter((r) => r.choice === "timeout").length;
  if (silent) meters.append(el("span", "meter-none", `${silent} no answer`));
  // Players on a streak of streakFlame+ correct answers, longest first (at most 5).
  const onFire = results.filter((r) => r.streak >= streakFlame)
    .sort((a, b) => b.streak - a.streak || a.name.localeCompare(b.name)).slice(0, 5);
  if (onFire.length) {
    meters.append(el("span", "meter-fire", "On fire: " + onFire.map((r) => `${r.name} 🔥${r.streak}`).join(" · ")));
  }
  meters.setAttribute("aria-label", "Answers: " + order.map((c) => `${counts[c]} ${label(c)}`).join(", ")
    + (silent ? `, ${silent} no answer` : "") + `. Correct: ${label(correctChoice)}.`);
  meters.hidden = false;
  // Grow the bars from zero on the next frame, so the height change animates.
  requestAnimationFrame(() => requestAnimationFrame(() => {
    for (const bar of meters.querySelectorAll(".meter-bar")) bar.style.setProperty("--share", bar.dataset.share);
  }));
}

// Clock post during a game. Party: your points and place. Head-to-head: rounds
// won, yours first, and who you're playing.
function renderStats() {
  const roundLabel = `Round ${room.round}/${room.total}`;
  if (room.mode === "duel") {
    const them = room.standings.find((s) => s.id !== room.you);
    setStats(roundLabel, duelScore(), "Against", them?.name ?? "–");
  } else if (isPresenting()) {
    const leader = room.standings[0];
    setStats(roundLabel, leader?.score ?? 0, "Leader", leader?.name ?? "–");
  } else {
    const place = placeOf(room.standings, room.you);
    const mine = room.standings.find((s) => s.id === room.you)?.score ?? 0;
    setStats(roundLabel, mine, "Place", place ? `${place}/${room.standings.length}` : "–");
  }
}

// "2–1": your rounds won, then your opponent's.
function duelScore() {
  const me = room.standings.find((s) => s.id === room.you)?.score ?? 0;
  const them = room.standings.find((s) => s.id !== room.you)?.score ?? 0;
  return `${me}⁠–⁠${them}`;      // word joiners: never split across lines
}

// Place by score, ties sharing a place (1, 1, 3, ...). 0 if not in the standings.
function placeOf(standings, id) {
  const me = standings.find((s) => s.id === id);
  return me ? 1 + standings.filter((s) => s.score > me.score).length : 0;
}

// Final scores: a podium card in front of the closed curtains.
async function showFinal(msg) {
  stopClock();
  room.standings = msg.standings;
  $("lobby").hidden = true;
  showAnswers(false);
  $("answers").hidden = true;
  $("result").hidden = true;
  const top = msg.standings[0];
  const tie = msg.standings[1] && msg.standings[1].score === top?.score;
  $("final-title").textContent = msg.mode === "duel"
    ? (tie ? "It's a draw!" : top.id === room.you ? "You win!" : `${top.name} wins!`)
    : (top?.id === room.you && !tie ? "You win!" : "Final scores");
  $("podium").replaceChildren(...msg.standings.map((s) => {
    const place = placeOf(msg.standings, s.id);
    const item = el("li", place <= 3 ? `place-${place}` : "", "");
    item.append(el("span", "podium-place", `${place}.`),
      el("span", "podium-name", s.name + (s.id === room.you ? " (you)" : "")), el("span", "podium-score", String(s.score)));
    return item;
  }));
  $("final-again").hidden = !isHost();
  $("final-wait").hidden = isHost();
  await setCurtains(false);
  clearPieces();
  $("final").hidden = false;
}

// --------------------------------------------------------------------------
// Small helpers

function ordinal(n) {
  const s = ["th", "st", "nd", "rd"], v = n % 100;
  return n + (s[(v - 20) % 10] || s[v] || s[0]);
}

// The link that opens this page with the room code filled in.
function inviteLink() {
  return `${location.origin}${location.pathname}?room=${room.code}`;
}

// The invite link as a QR code in the lobby, drawn as SVG squares
// (public/vendor/qrcode.js, MIT, computes the pattern locally; nothing is sent anywhere).
function showRoomQR(code) {
  const box = $("room-qr");
  if (box.dataset.code === code || typeof qrcode !== "function") return;
  const qr = qrcode(0, "M");                 // smallest size that fits; medium error correction
  qr.addData(inviteLink());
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
  box.dataset.code = code;
  box.hidden = false;
}

async function copyInvite() {
  const link = inviteLink();
  try {
    await navigator.clipboard.writeText(link);
    $("copy-link").textContent = "Link copied!";
  } catch {
    $("copy-link").textContent = link;      // clipboard blocked: show it to copy by hand
  }
}

function formError(msg) {
  $("mp-error").textContent = msg;
  $("mp-error").hidden = !msg;
}

function readName() {
  try { return localStorage.getItem(NAME_KEY) || ""; } catch { return ""; }
}

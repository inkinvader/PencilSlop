// PENCILSLOP Worker: game API. Static files in public/ (page, scripts, and the
// artwork images in public/img/) are served by Cloudflare's asset handler; only
// /api/* requests reach this code.
//
// Solo game:
//   POST /api/topic   { topic }        -> { topicIds }   images matching a topic, closest first
//   POST /api/round   { streak, seen, topicIds? } -> { roundId, left, right, seconds }   (no answer included)
//   POST /api/answer  { roundId, choice, countLeft, countRight } -> truth, credits, prior crowd votes
//                     (countLeft/countRight false: this device already voted on that image)
//   POST /api/report  { roundId, side }   -> flag an image from an answered round
//   POST /api/missing { roundId, side }   -> an image failed to load; hidden if its file is gone
//   POST /api/fooling { seen }            -> the Most Fooling gallery; only images in `seen`
//                                            (this device has seen them) are shown in full
//   POST /api/challenge { roundIds, bonus, name, topic } -> { id }   save a finished run
//   POST /api/challenge/get { id }        -> { name, streak, bonus, points, length, topic }
//                                            (/api/round with { challenge, challengeIndex }
//                                            then serves the run's pairs in order)
// Multiplayer (see room.js):
//   POST /api/rooms   { mode }            -> { code }   create a party or head-to-head room
//   GET  /api/rooms/CODE/ws               -> WebSocket into that room

import { pickPair, loadImages, correctChoiceFor, reveal, imagePath } from "./catalog.js";
import { Room, MODES, ROOM_CODE } from "./room.js";
import { topicMatches, TOPIC_MAX_CHARS } from "./topics.js";

export { Room };   // the Durable Object class must be exported by the main module

const ROUND_SECONDS = 10;
const GRACE_MS = 3000;                 // allowance for network latency on the timer
const REPORTS_TO_HIDE = 3;             // an image with this many reports stops being served
const MAX_SEEN = 300;                  // most image IDs a run can ask to skip
const MAX_TOPIC_IDS = 120;             // topics.js returns at most 60 of each kind
const CHOICES = ["left", "right", "both", "neither", "timeout"];
const FOOLING_TOP = 10;                // AI images in the Most Fooling gallery
const FOOLING_MIN_VOTES = 5;           // fewer votes than this is too little evidence
const MAX_SEEN_IDS = 5000;             // same bound as the page's remembered lists
const CODE_LETTERS = "ABCDEFGHJKLMNPQRSTUVWXYZ";   // no I or O: easy to read aloud
const CODE_ATTEMPTS = 10;
const CHALLENGE_LETTERS = "abcdefghjkmnpqrstuvwxyz23456789";   // no look-alikes (l/1, o/0, i)
const CHALLENGE_ID = /^[a-z2-9]{8}$/;
const MAX_CHALLENGE_ROUNDS = 300;      // same bound as a run's seen list
const NAME_MAX = 16;

export default {
  async fetch(request, env) {
    const { pathname } = new URL(request.url);
    try {
      if (request.method === "POST" && pathname === "/api/topic") return await topic(request, env);
      if (request.method === "POST" && pathname === "/api/round") return await newRound(request, env);
      if (request.method === "POST" && pathname === "/api/answer") return await answer(request, env);
      if (request.method === "POST" && pathname === "/api/report") return await report(request, env);
      if (request.method === "POST" && pathname === "/api/missing") return await missing(request, env);
      if (request.method === "POST" && pathname === "/api/fooling") return await fooling(request, env);
      if (request.method === "POST" && pathname === "/api/challenge") return await saveChallenge(request, env);
      if (request.method === "POST" && pathname === "/api/challenge/get") return await getChallenge(request, env);
      if (request.method === "POST" && pathname === "/api/rooms") return await createRoom(request, env);
      const ws = pathname.match(/^\/api\/rooms\/([A-Z]{4})\/ws$/);
      if (ws) return await roomStub(env, ws[1]).fetch(request);
      return json({ error: "Not found" }, 404);
    } catch (err) {
      console.error(err);
      return json({ error: "Server error" }, 500);
    }
  },
};

// --------------------------------------------------------------------------
// Solo game

// Serve a new pair for the player's streak, skipping the images in `seen` (this
// run's images). The streak comes from the browser; a faked streak only changes
// which images are shown, never the answer.
async function newRound(request, env) {
  const body = await request.json().catch(() => ({}));
  const streak = Number.isInteger(body.streak) && body.streak > 0 ? body.streak : 0;
  const seen = imageIds(body.seen).slice(-MAX_SEEN);
  const topicIds = imageIds(body.topicIds).slice(0, MAX_TOPIC_IDS);

  // A challenge serves the saved run's pairs in order, then normal pairs once the
  // player has got past them.
  let pair = null;
  if (typeof body.challenge === "string" && CHALLENGE_ID.test(body.challenge) && Number.isInteger(body.challengeIndex)) {
    const row = await env.DB.prepare("SELECT pairs FROM challenges WHERE id = ?").bind(body.challenge).first();
    pair = row ? JSON.parse(row.pairs)[body.challengeIndex] ?? null : null;
  }
  pair ??= await pickPair(env, streak, seen, topicIds.length ? topicIds : null);
  if (!pair) return json({ error: "Catalog too small" }, 500);
  const [left, right] = pair;

  const roundId = crypto.randomUUID();
  await env.DB.prepare(
    "INSERT INTO rounds (id, left_id, right_id, created_at) VALUES (?, ?, ?, ?)"
  ).bind(roundId, left, right, Date.now()).run();

  return json({ roundId, left: imagePath(left), right: imagePath(right), seconds: ROUND_SECONDS });
}

// A topic run: the images whose titles are closest in meaning to the topic. The
// page sends the list back with each /api/round. It holds only image IDs, mixed
// AI and human, so it doesn't reveal answers.
async function topic(request, env) {
  const { topic } = await request.json().catch(() => ({}));
  const text = typeof topic === "string" ? topic.replace(/[\u0000-\u001f\u007f]/g, "").trim() : "";
  if (text.length < 2 || text.length > TOPIC_MAX_CHARS) return json({ error: `Topics are 2 to ${TOPIC_MAX_CHARS} characters` }, 400);
  const topicIds = await topicMatches(env, text);
  if (!topicIds) return json({ error: "Try a different topic" }, 400);
  return json({ topicIds });
}

// Valid image IDs from a request field (anything else is dropped).
function imageIds(list) {
  return Array.isArray(list) ? list.filter((id) => typeof id === "string" && /^[0-9a-f]{16}$/.test(id)) : [];
}

// Check an answer, record votes, and reveal. Crowd numbers are the counts
// from before this vote ("what earlier players thought").
async function answer(request, env) {
  const body = await request.json().catch(() => ({}));
  const { roundId } = body;
  let { choice } = body;
  // One vote per device per image: the browser says which of its votes are repeats.
  // Older pages don't send these, so a missing flag means "count it".
  const countLeft = body.countLeft !== false;
  const countRight = body.countRight !== false;
  if (typeof roundId !== "string" || !CHOICES.includes(choice)) {
    return json({ error: "Bad request" }, 400);
  }

  const round = await env.DB.prepare("SELECT * FROM rounds WHERE id = ?").bind(roundId).first();
  if (!round) return json({ error: "Unknown round" }, 404);
  if (round.choice !== null) return json({ error: "Round already answered" }, 409);

  // The server, not the browser, decides whether time ran out.
  const now = Date.now();
  if (now - round.created_at > ROUND_SECONDS * 1000 + GRACE_MS) choice = "timeout";

  // Mark answered only if still unanswered, so two simultaneous submissions can't both count.
  const claim = await env.DB.prepare(
    "UPDATE rounds SET choice = ?, answered_at = ?, left_counted = ?, right_counted = ? WHERE id = ? AND choice IS NULL"
  ).bind(choice, now, countLeft ? 1 : 0, countRight ? 1 : 0, roundId).run();
  if (claim.meta.changes === 0) return json({ error: "Round already answered" }, 409);

  const byId = await loadImages(env, [round.left_id, round.right_id]);
  const left = byId[round.left_id];
  const right = byId[round.right_id];
  const correctChoice = correctChoiceFor(left, right);

  // A timeout casts no votes: the player didn't judge either image. A repeat vote
  // from the same device on the same image isn't counted either.
  if (choice !== "timeout") {
    const votes = [];
    if (countLeft) votes.push(voteStatement(env, left.id, choice === "left" || choice === "both"));
    if (countRight) votes.push(voteStatement(env, right.id, choice === "right" || choice === "both"));
    if (votes.length) await env.DB.batch(votes);
  }

  return json({
    correct: choice === correctChoice,
    choice,
    correctChoice,
    left: reveal(left),
    right: reveal(right),
  });
}

// A player flags an image as unfair (watermark, text, mislabeled...). Only images
// from a round that has been answered can be reported, once per image per round.
// At REPORTS_TO_HIDE reports the image stops being served.
async function report(request, env) {
  const { roundId, side } = await request.json().catch(() => ({}));
  if (typeof roundId !== "string" || (side !== "left" && side !== "right")) {
    return json({ error: "Bad request" }, 400);
  }
  const round = await env.DB.prepare("SELECT left_id, right_id, choice FROM rounds WHERE id = ?").bind(roundId).first();
  if (!round) return json({ error: "Unknown round" }, 404);
  if (round.choice === null) return json({ error: "Answer the round first" }, 409);

  const imageId = side === "left" ? round.left_id : round.right_id;
  const inserted = await env.DB.prepare(
    "INSERT OR IGNORE INTO reports (round_id, image_id, created_at) VALUES (?, ?, ?)"
  ).bind(roundId, imageId, Date.now()).run();
  if (inserted.meta.changes === 0) return json({ ok: true, duplicate: true });

  await env.DB.prepare(
    `UPDATE images SET reports = reports + 1,
       active = CASE WHEN reports + 1 >= ? THEN 0 ELSE active END
     WHERE id = ?`
  ).bind(REPORTS_TO_HIDE, imageId).run();
  return json({ ok: true });
}

// The page couldn't load an image. The Worker checks the deployed file itself, so
// a player can't hide a working image this way; only a missing file is hidden.
async function missing(request, env) {
  const { roundId, side } = await request.json().catch(() => ({}));
  if (typeof roundId !== "string" || (side !== "left" && side !== "right")) {
    return json({ error: "Bad request" }, 400);
  }
  const round = await env.DB.prepare("SELECT left_id, right_id FROM rounds WHERE id = ?").bind(roundId).first();
  if (!round) return json({ error: "Unknown round" }, 404);

  const imageId = side === "left" ? round.left_id : round.right_id;
  const file = await env.ASSETS.fetch(new URL(`/img/${imageId}.jpg`, request.url));
  if (file.ok) return json({ hidden: false });
  await env.DB.prepare("UPDATE images SET active = 0 WHERE id = ?").bind(imageId).run();
  return json({ hidden: true });
}

// The AI images that fooled the largest share of players (judged them human-made).
// AI only: the point is the fakes that passed. An entry this device hasn't seen is
// locked: rank and share only, no image, so the gallery can't be used to peek ahead.
async function fooling(request, env) {
  const body = await request.json().catch(() => ({}));
  const seen = new Set(imageIds(body.seen).slice(-MAX_SEEN_IDS));
  const { results } = await env.DB.prepare(
    `SELECT id, is_ai, title, artist, source_url, license, votes_ai, votes_real,
            CAST(votes_real AS REAL) / (votes_ai + votes_real) AS fooled
     FROM images WHERE active = 1 AND is_ai = 1 AND votes_ai + votes_real >= ?
     ORDER BY fooled DESC, votes_ai + votes_real DESC LIMIT ?`
  ).bind(FOOLING_MIN_VOTES, FOOLING_TOP).all();
  const entries = results.map((r, i) => {
    const entry = { rank: i + 1, fooledPct: Math.round(r.fooled * 100), votes: r.votes_ai + r.votes_real };
    if (seen.has(r.id)) Object.assign(entry, { unlocked: true, image: imagePath(r.id), ...reveal(r) });
    return entry;
  });
  return json({ entries, found: entries.filter((e) => e.unlocked).length });
}

// Save a finished solo run as a challenge. The pairs and the streak come from the
// run's rounds on the server: every round must be answered, all correct except the
// last (the one that ended the run). Round IDs are random UUIDs only the player's
// browser knows. The speed bonus is the browser's figure, capped at 2 per correct answer.
async function saveChallenge(request, env) {
  const body = await request.json().catch(() => ({}));
  const roundIds = Array.isArray(body.roundIds) ? body.roundIds.filter((id) => typeof id === "string") : [];
  if (!roundIds.length || roundIds.length > MAX_CHALLENGE_ROUNDS || new Set(roundIds).size !== roundIds.length) {
    return json({ error: "Bad request" }, 400);
  }
  // IDs as one JSON value: D1 allows at most 100 bound parameters per query.
  const { results } = await env.DB.prepare(
    "SELECT id, left_id, right_id, choice FROM rounds WHERE id IN (SELECT value FROM json_each(?))"
  ).bind(JSON.stringify(roundIds)).all();
  const byId = Object.fromEntries(results.map((r) => [r.id, r]));
  const rounds = roundIds.map((id) => byId[id]);
  if (rounds.some((r) => !r || r.choice === null)) return json({ error: "Not a finished run" }, 400);

  const images = await loadImages(env, rounds.flatMap((r) => [r.left_id, r.right_id]));
  const correct = rounds.map((r) => r.choice === correctChoiceFor(images[r.left_id], images[r.right_id]));
  const streak = rounds.length - 1;
  if (correct.slice(0, -1).some((c) => !c) || correct.at(-1)) return json({ error: "Not a finished run" }, 400);

  const bonus = Number.isInteger(body.bonus) ? Math.max(0, Math.min(body.bonus, 2 * streak)) : 0;
  const name = typeof body.name === "string" ? body.name.replace(/[\u0000-\u001f\u007f]/g, "").trim().slice(0, NAME_MAX) : "";
  const pairs = JSON.stringify(rounds.map((r) => [r.left_id, r.right_id]));
  for (let attempt = 0; attempt < CODE_ATTEMPTS; attempt++) {
    const id = Array.from(crypto.getRandomValues(new Uint8Array(8)), (b) => CHALLENGE_LETTERS[b % CHALLENGE_LETTERS.length]).join("");
    const saved = await env.DB.prepare(
      "INSERT OR IGNORE INTO challenges (id, pairs, streak, bonus, name, topic, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)"
    ).bind(id, pairs, streak, bonus, name, body.topic ? 1 : 0, Date.now()).run();
    if (saved.meta.changes) return json({ id });
  }
  return json({ error: "Try again" }, 503);
}

// What a challenge link shows before playing: who, their score, how many pairs.
// Never the pairs themselves.
async function getChallenge(request, env) {
  const { id } = await request.json().catch(() => ({}));
  if (typeof id !== "string" || !CHALLENGE_ID.test(id)) return json({ error: "Bad request" }, 400);
  const row = await env.DB.prepare("SELECT pairs, streak, bonus, name, topic FROM challenges WHERE id = ?").bind(id).first();
  if (!row) return json({ error: "That challenge link doesn't exist." }, 404);
  return json({
    name: row.name, streak: row.streak, bonus: row.bonus, points: row.streak + row.bonus,
    length: JSON.parse(row.pairs).length, topic: row.topic === 1,
  });
}

function voteStatement(env, id, judgedAI) {
  const column = judgedAI ? "votes_ai" : "votes_real";
  return env.DB.prepare(`UPDATE images SET ${column} = ${column} + 1 WHERE id = ?`).bind(id);
}

// --------------------------------------------------------------------------
// Multiplayer rooms

// Create a room with a fresh 4-letter code. Each code names one Durable Object;
// a code still in use is skipped.
async function createRoom(request, env) {
  const { mode } = await request.json().catch(() => ({}));
  if (!MODES.includes(mode)) return json({ error: "Bad request" }, 400);
  for (let attempt = 0; attempt < CODE_ATTEMPTS; attempt++) {
    const code = Array.from(crypto.getRandomValues(new Uint8Array(4)), (b) => CODE_LETTERS[b % CODE_LETTERS.length]).join("");
    const res = await roomStub(env, code).fetch("https://room/init", { method: "POST", body: JSON.stringify({ mode, code }) });
    if (res.ok) return json({ code });
  }
  return json({ error: "No free room code; try again" }, 503);
}

function roomStub(env, code) {
  if (!ROOM_CODE.test(code)) throw new Error("bad room code");
  return env.ROOMS.get(env.ROOMS.idFromName(code));
}

function json(data, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { "content-type": "application/json", "cache-control": "no-store" },
  });
}

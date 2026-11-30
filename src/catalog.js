// Catalog logic shared by the solo API (worker.js) and multiplayer rooms (room.js):
// choosing a fair pair of images, and deciding what a reveal shows.

const AI_CHANCE_MIN = 0.2;             // each pair picks its AI chance in this range
const AI_CHANCE_MAX = 0.6;

// Difficulty: each slot picks a tier (1 easy, 2 medium, 3 hard; set by ingest.py)
// with odds that depend on the level (solo: the player's streak; rooms: the round
// number). Between these rows the odds are interpolated linearly; past the last
// row they stay fixed. Approved 2026-11-16.
const TIER_ODDS = [
  // level  [easy, medium, hard]
  { level: 0,  odds: [0.50, 0.30, 0.20] },
  { level: 5,  odds: [0.30, 0.45, 0.25] },
  { level: 10, odds: [0.15, 0.40, 0.45] },
  { level: 15, odds: [0.10, 0.25, 0.65] },
];

// Pick a pair for a level, skipping `seen` image IDs. Each slot is independently AI
// with this pair's chance and independently picks a tier. Returns [leftId, rightId],
// or null if the catalog can't supply one.
export async function pickPair(env, level, seen) {
  const odds = tierOdds(level);
  const chance = AI_CHANCE_MIN + Math.random() * (AI_CHANCE_MAX - AI_CHANCE_MIN);
  const left = await randomImage(env, Math.random() < chance, pickTier(odds), seen);
  const right = await randomImage(env, Math.random() < chance, pickTier(odds), left ? [...seen, left] : seen);
  return left && right ? [left, right] : null;
}

// Odds for a level, interpolated between the TIER_ODDS rows.
function tierOdds(level) {
  const last = TIER_ODDS[TIER_ODDS.length - 1];
  if (level >= last.level) return last.odds;
  const i = TIER_ODDS.findIndex((row) => row.level > level);
  const lo = TIER_ODDS[i - 1], hi = TIER_ODDS[i];
  const t = (level - lo.level) / (hi.level - lo.level);
  return lo.odds.map((p, k) => p + t * (hi.odds[k] - p));
}

function pickTier(odds) {
  let r = Math.random();
  for (let k = 0; k < odds.length; k++) {
    r -= odds[k];
    if (r < 0) return k + 1;
  }
  return odds.length;
}

// A random active image of the given kind and tier, not in `excludeIds`. If that
// tier has none of this kind, any tier is used, so a thin tier never breaks a
// round. The exclusions go as one JSON parameter (D1 caps bound parameters at 100).
// If every image of this kind has been seen, repeats are allowed again.
async function randomImage(env, isAI, tier, excludeIds) {
  const pick = (exclude) => env.DB.prepare(
    `SELECT id FROM images WHERE active = 1 AND is_ai = ?
       AND id NOT IN (SELECT value FROM json_each(?))
     ORDER BY (tier = ?) DESC, RANDOM() LIMIT 1`
  ).bind(isAI ? 1 : 0, JSON.stringify(exclude), tier).first();
  const row = (await pick(excludeIds)) ?? (await pick(excludeIds.slice(-1)));
  return row?.id ?? null;
}

// Catalog rows for a pair, by ID, with the columns a reveal needs.
export async function loadImages(env, ids) {
  const { results } = await env.DB.prepare(
    `SELECT id, is_ai, title, artist, source_url, license, votes_ai, votes_real
     FROM images WHERE id IN (SELECT value FROM json_each(?))`
  ).bind(JSON.stringify(ids)).all();
  return Object.fromEntries(results.map((r) => [r.id, r]));
}

// The answer for a pair of catalog rows.
export function correctChoiceFor(left, right) {
  return left.is_ai && right.is_ai ? "both" : left.is_ai ? "left" : right.is_ai ? "right" : "neither";
}

// What the reveal shows. Human works are credited in full. AI images are not
// credited (Developer, 2026-11-17), except that a license requiring attribution
// (CC BY, CC BY-SA) still gets its source link.
const ATTRIBUTION_REQUIRED = /\bCC BY\b/i;

export function reveal(img) {
  const shown = {
    isAI: img.is_ai === 1,
    votesAI: img.votes_ai,
    votesReal: img.votes_real,
  };
  if (!shown.isAI || ATTRIBUTION_REQUIRED.test(img.license)) {
    Object.assign(shown, { title: img.title, artist: img.artist, sourceUrl: img.source_url, license: img.license });
  }
  return shown;
}

export const imagePath = (id) => `/img/${id}.jpg`;

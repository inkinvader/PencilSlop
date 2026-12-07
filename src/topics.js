// Topic runs: a player types a subject ("cats", "the sea") and the run favours
// images whose titles mean something close to it. Matching is by meaning, not
// spelling: Workers AI turns each title and the search into a vector (an
// "embedding"), and the closest vectors win. Free tier: titles are embedded once and
// stored in D1 (images.topic_vec); each search embeds only the search text.
//
// Fairness: many AI titles name their generator ("Midjourney", "SDXL", "AI
// generated"). Those words are removed before embedding (cleanTitle), so a search
// can't sort images by whether they're AI.

const MODEL = "@cf/baai/bge-small-en-v1.5";   // 384 dimensions, cheapest embedding model
const BATCH = 100;                            // most texts the model takes per call
const MAX_NEW_PER_SEARCH = 800;               // embed at most this many missing titles per search
const MATCHES_PER_KIND = 60;                  // closest AI and closest human images kept per search
// bge recommends this prefix for search queries (not for the texts being searched).
const QUERY_PREFIX = "Represent this sentence for searching relevant passages: ";
const NO_TITLE = "";                          // stored for titles with nothing left after cleaning

export const TOPIC_MAX_CHARS = 40;

// Words and patterns that reveal how an image was made, removed before embedding.
const GIVEAWAYS = [
  /\b(stable[ -]?diffusion|midjourney|mid journey|dall[-·\s]?e\s*\d*|chat\s?gpt|gpt-?\d*|grok|firefly|photoshop|copilot|craiyon|bing image creator)\b/gi,
  /\b(sdxl|sd\s?\d*(\.\d)?|mai-image-\d*|v\d+(\.\d+)?)\b/gi,
  /ИИ/gi,                                      // Russian "AI" (\b only knows Latin letters)
  /\b(a\.?i\.?|ia|artificial intelligence|neural( network)?s?|generated|generative|generator|prompts?|negative prompts?|txt2img|img2img|upscaled?|ai[- ]art(work)?)\b/gi,
  /\b[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\b/gi,   // generator file IDs
  /\b\d+\s?px\b|\b\d{4}-\d{2}-\d{2}\b|\(cropped\)|\.(png|jpe?g|webp)\b/gi,
  /\d+/g,
];

export function cleanTitle(title) {
  // Split joined words first ("AppleIntelligenceLandscape", "CodexBot") so the
  // giveaway patterns can see them.
  let t = title.replace(/(\p{Ll})(\p{Lu})/gu, "$1 $2").replace(/(\p{Lu})(\p{Lu}\p{Ll})/gu, "$1 $2");
  for (const re of GIVEAWAYS) t = t.replace(re, " ");
  t = t.replace(/[_\-–—:|()[\]"+]+/g, " ").replace(/\s+/g, " ").trim();
  return /\p{L}{3}/u.test(t) ? t : NO_TITLE;
}

// Image IDs for a topic: the closest MATCHES_PER_KIND AI and human images, as one
// list from closest to furthest (mixing both kinds, so the list alone doesn't say
// which images are AI). The topic is cleaned like the titles, so searching
// "AI art" can't pull out the AI images; returns null if nothing usable is left.
export async function topicMatches(env, topic) {
  const cleaned = cleanTitle(topic);
  if (cleaned === NO_TITLE) return null;
  await embedMissingTitles(env);
  const [query] = await embed(env, [QUERY_PREFIX + cleaned]);
  const { results } = await env.DB.prepare(
    "SELECT id, is_ai, topic_vec FROM images WHERE active = 1 AND topic_vec IS NOT NULL AND topic_vec != ''"
  ).all();
  const scored = results.map((r) => ({ id: r.id, isAI: r.is_ai === 1, score: similarity(query, r.topic_vec) }));
  scored.sort((a, b) => b.score - a.score);
  const ai = scored.filter((s) => s.isAI).slice(0, MATCHES_PER_KIND);
  const human = scored.filter((s) => !s.isAI).slice(0, MATCHES_PER_KIND);
  return [...ai, ...human].sort((a, b) => b.score - a.score).map((s) => s.id);
}

// Embed the titles of active images that don't have a vector yet (new images, or
// the whole catalog on the first search).
async function embedMissingTitles(env) {
  const { results } = await env.DB.prepare(
    "SELECT id, title FROM images WHERE active = 1 AND topic_vec IS NULL LIMIT ?"
  ).bind(MAX_NEW_PER_SEARCH).all();
  if (!results.length) return;
  const rows = results.map((r) => ({ id: r.id, text: cleanTitle(r.title) }));
  const usable = rows.filter((r) => r.text !== NO_TITLE);
  const updates = rows.filter((r) => r.text === NO_TITLE)
    .map((r) => env.DB.prepare("UPDATE images SET topic_vec = ? WHERE id = ?").bind(NO_TITLE, r.id));
  for (let i = 0; i < usable.length; i += BATCH) {
    const chunk = usable.slice(i, i + BATCH);
    const vectors = await embed(env, chunk.map((r) => r.text));
    chunk.forEach((r, k) => updates.push(
      env.DB.prepare("UPDATE images SET topic_vec = ? WHERE id = ?").bind(packVector(vectors[k]), r.id)));
  }
  await env.DB.batch(updates);
}

async function embed(env, texts) {
  const out = await env.AI.run(MODEL, { text: texts });
  return out.data.map(normalize);
}

function normalize(v) {
  const len = Math.hypot(...v) || 1;
  return v.map((x) => x / len);
}

// Stored compactly as 8-bit integers (base64, 512 characters): small to read and
// fast to compare, which keeps a search inside the free plan's CPU limit.
function packVector(v) {
  const bytes = new Uint8Array(v.length);
  v.forEach((x, i) => { bytes[i] = Math.max(-127, Math.min(127, Math.round(x * 127))) & 0xff; });
  return btoa(String.fromCharCode(...bytes));
}

// Cosine similarity of a normalized query with a stored vector.
function similarity(query, packed) {
  const raw = atob(packed);
  let dot = 0;
  for (let i = 0; i < raw.length; i++) {
    const b = raw.charCodeAt(i);
    dot += query[i] * (b > 127 ? b - 256 : b);
  }
  return dot / 127;
}

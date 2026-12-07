// Multiplayer room: one Durable Object per 4-letter room code. Players connect over
// WebSockets (hibernation API, so an idle room costs nothing). The room picks every
// pair, keeps the answer to itself until the reveal, runs the clock with alarms,
// and scores. Multiplayer answers never touch the crowd vote counts.
//
// Phases: lobby -> (loading -> open -> reveal) x rounds -> final -> (host) lobby
//   loading: everyone loads the pair behind closed curtains; "go" when all are in
//            (or after LOAD_WAIT_MS)
//   open:    round 1 of the room's first game only: a COUNTDOWN_MS 3-2-1 first
//            (Play again skips it); then the curtains open
//            (CURTAIN_MS), then ROUND_SECONDS to answer
//   reveal:  truth, credits and scores until the host sends "next" (the next round,
//            or the final scores after the last one)
//
// Messages (JSON). Page -> room:
//   hello {playerId, name}   settings {rounds}   start   loaded {round}
//   answer {round, choice}   next {round}   report {round, side} (host)   again
// Room -> page:
//   welcome {you}  lobby {...}  round {n, total, left, right, seconds}  go {n, countdownMs, msLeft}
//   progress {answered, of}  reveal {...}  final {standings}  error {message}

import { DurableObject } from "cloudflare:workers";
import { pickPair, loadImages, correctChoiceFor, reveal, imagePath, fileReport } from "./catalog.js";

export const MODES = ["party", "duel"];      // duel = head-to-head
export const ROOM_CODE = /^[A-Z]{4}$/;

const MAX_PLAYERS = { party: 30, duel: 2 };
const MIN_PLAYERS = { party: 1, duel: 2 };
const DEFAULT_ROUNDS = 10;
const MAX_ROUNDS = 50;                       // Developer, 2026-11-30
const ROUND_SECONDS = 10;
const CURTAIN_MS = 900;                      // must match CURTAIN_MS in public/gallery.js
const GRACE_MS = 1500;                       // network allowance after the clock ends
const LOAD_WAIT_MS = 8000;                   // longest wait for slow devices to load a pair
const COUNTDOWN_MS = 3000;                   // 3-2-1 before the curtains first open
const STREAK_FLAME = 3;                      // party: correct answers in a row that earn a flame
const POINTS_MIN = 500;                      // party: a correct answer at the last moment
const POINTS_MAX = 1000;                     // party: a correct answer at once
const ROOM_TTL_MS = 3 * 60 * 60 * 1000;      // an untouched room's code can be reused after this
const NAME_MAX = 16;
const CHOICES = ["left", "right", "both", "neither"];

export class Room extends DurableObject {
  // ------------------------------------------------------------------------
  // Entry points

  async fetch(request) {
    const url = new URL(request.url);
    if (url.pathname === "/init") return this.init(await request.json());

    if (request.headers.get("Upgrade") !== "websocket") return new Response("Expected WebSocket", { status: 426 });
    const s = await this.load();
    if (!s) return new Response("No such room", { status: 404 });
    const [client, server] = Object.values(new WebSocketPair());
    this.ctx.acceptWebSocket(server);        // the player identifies with "hello"
    return new Response(null, { status: 101, webSocket: client });
  }

  // Set up a new room under this code, unless the code is still in use.
  async init({ mode, code }) {
    const old = await this.load();
    if (old && old.phase !== "final" && Date.now() - old.touchedAt < ROOM_TTL_MS) {
      return new Response("Code in use", { status: 409 });
    }
    this.s = {
      code, mode, phase: "lobby", rounds: DEFAULT_ROUNDS, round: 0,
      hostId: null, players: {}, seen: [], current: null, last: null, touchedAt: Date.now(),
    };
    await this.save();
    return new Response("ok");
  }

  async webSocketMessage(ws, raw) {
    let msg;
    try { msg = JSON.parse(raw); } catch { return; }
    const s = await this.load();
    if (!s) return ws.close(1011, "Room closed");
    const me = ws.deserializeAttachment()?.id;

    if (msg.type === "hello") return this.hello(ws, msg);
    if (!me || !s.players[me]) return;       // must say hello first
    const isHost = me === s.hostId;

    if (msg.type === "settings" && isHost && s.phase === "lobby") {
      if (msg.rounds !== undefined) {
        const rounds = Math.round(Number(msg.rounds));
        if (rounds >= 1 && rounds <= MAX_ROUNDS) s.rounds = rounds;
      }
      // Party host: "Play along" off makes their screen the big display (no answers, no score).
      if (typeof msg.playAlong === "boolean" && s.mode === "party") s.presenterId = msg.playAlong ? null : me;
      await this.save();
      this.broadcastLobby();
    } else if (msg.type === "start" && isHost && (s.phase === "lobby" || s.phase === "final")) {
      if (this.answeringIds().length < MIN_PLAYERS[s.mode]) {
        return send(ws, { type: "error", message: s.mode === "duel" ? `Head-to-head needs ${MIN_PLAYERS.duel} players.` : "Someone needs to join to play (you're not playing along)." });
      }
      for (const p of Object.values(s.players)) { p.score = 0; p.wins = 0; p.streak = 0; }
      s.games = (s.games ?? 0) + 1;          // the 3-2-1 plays only in the room's first game
      s.gameId = crypto.randomUUID();        // names this game's rounds in the reports table
      s.round = 0;
      s.seen = [];
      await this.startRound();
    } else if (msg.type === "next" && isHost && s.phase === "reveal" && msg.round === s.round) {
      // The host moves everyone on (the round number stops a double click skipping one).
      if (s.round < s.rounds) await this.startRound();
      else await this.finish();
    } else if (msg.type === "report" && isHost && s.phase === "reveal" && msg.round === s.round
      && (msg.side === "left" || msg.side === "right")) {
      // The host (playing along or not) flags an image from the revealed pair. The
      // reports table keys on a `rounds` row, so the room's round gets one, marked
      // choice "room" (no answer, no votes).
      const roundId = `room-${s.gameId}-${s.round}`;
      const imageId = msg.side === "left" ? s.current.left : s.current.right;
      await this.env.DB.prepare(
        "INSERT OR IGNORE INTO rounds (id, left_id, right_id, created_at, choice, answered_at, left_counted, right_counted) VALUES (?, ?, ?, ?, 'room', ?, 0, 0)"
      ).bind(roundId, s.current.left, s.current.right, Date.now(), Date.now()).run();
      await fileReport(this.env, roundId, imageId);
    } else if (msg.type === "again" && isHost && s.phase === "final") {
      s.phase = "lobby";
      await this.save();
      this.broadcastLobby();
    } else if (msg.type === "loaded" && s.phase === "loading" && msg.round === s.round) {
      if (!s.current.loaded.includes(me)) s.current.loaded.push(me);
      await this.save();
      if (this.connectedIds().every((id) => s.current.loaded.includes(id))) await this.openRound();
    } else if (msg.type === "answer" && s.phase === "open" && msg.round === s.round) {
      const now = Date.now();
      if (me === s.presenterId) return;      // the big screen doesn't answer
      if (!CHOICES.includes(msg.choice) || s.current.answers[me] || now < s.current.openAt || now > s.current.closeAt) return;
      // Time taken counts from when the curtains finish opening.
      const ms = Math.min(ROUND_SECONDS * 1000, Math.max(0, now - s.current.openAt - CURTAIN_MS));
      s.current.answers[me] = { choice: msg.choice, ms };
      await this.save();
      const ids = this.answeringIds();
      this.broadcast({ type: "progress", answered: ids.filter((id) => s.current.answers[id]).length, of: ids.length });
      if (ids.every((id) => s.current.answers[id])) await this.endRound();
    }
  }

  async webSocketClose(ws) {
    await this.playerLeft(ws);
  }

  async webSocketError(ws) {
    await this.playerLeft(ws);
  }

  // Timed phase changes. The reveal has none: it waits for the host's "next".
  async alarm() {
    const s = await this.load();
    if (!s) return;
    if (s.phase === "loading") await this.openRound();
    else if (s.phase === "open") await this.endRound();
  }

  // ------------------------------------------------------------------------
  // Players

  // A player joins or comes back. The page keeps its playerId for the room, so a
  // reload or a dropped connection rejoins with the same score.
  async hello(ws, { playerId, name }) {
    const s = this.s;
    if (typeof playerId !== "string" || !/^[a-z0-9]{8,40}$/.test(playerId)) return ws.close(1008, "Bad player id");
    const clean = String(name ?? "").replace(/[\u0000-\u001f\u007f]/g, "").trim().slice(0, NAME_MAX);
    if (!clean) return send(ws, { type: "error", message: "Pick a nickname first." });

    let player = s.players[playerId];
    if (!player) {
      const joinable = s.mode === "party" || s.phase === "lobby";
      if (!joinable) return send(ws, { type: "error", message: "This match has already started.", fatal: true });
      if (Object.keys(s.players).length >= MAX_PLAYERS[s.mode]) {
        return send(ws, { type: "error", message: "This room is full.", fatal: true });
      }
      player = s.players[playerId] = { name: clean, score: 0, wins: 0, streak: 0 };
    }
    player.name = clean;
    // One connection per player: a new tab takes over from an old one.
    for (const other of this.ctx.getWebSockets()) {
      if (other !== ws && other.deserializeAttachment()?.id === playerId) other.close(4000, "Opened elsewhere");
    }
    ws.serializeAttachment({ id: playerId });
    // The room's maker stays host, also after a reload or a dropped connection. If
    // the host is gone for good, the other pages give up after HOST_GONE_MS (party.js).
    if (!s.hostId) s.hostId = playerId;
    await this.save();

    send(ws, { type: "welcome", you: playerId });
    this.broadcastLobby();
    // Catch a returning or late player up with the current phase.
    if (s.phase === "loading" || s.phase === "open") send(ws, this.roundMessage());
    if (s.phase === "open") send(ws, this.goMessage());
    if (s.phase === "reveal" && s.last) send(ws, s.last);
    if (s.phase === "final") send(ws, this.finalMessage());
  }

  async playerLeft(ws) {
    const s = await this.load();
    const id = ws.deserializeAttachment()?.id;
    if (!s || !id) return;
    const ids = this.connectedIds().filter((other) => other !== id);
    await this.save();
    this.broadcastLobby(ws);
    // Don't make everyone wait for someone who left.
    const answering = ids.filter((p) => p !== s.presenterId);
    if (ids.length && s.phase === "loading" && ids.every((p) => s.current.loaded.includes(p))) await this.openRound();
    if (answering.length && s.phase === "open" && answering.every((p) => s.current.answers[p])) await this.endRound();
  }

  connectedIds() {
    const ids = this.ctx.getWebSockets().map((ws) => ws.deserializeAttachment()?.id).filter(Boolean);
    return [...new Set(ids)];
  }

  // Connected players who answer and score (everyone but a presenting host).
  answeringIds() {
    return this.connectedIds().filter((id) => id !== this.s.presenterId);
  }

  // ------------------------------------------------------------------------
  // Rounds

  async startRound() {
    const s = this.s;
    const pair = await pickPair(this.env, s.round, s.seen);   // difficulty climbs with the round
    if (!pair) return this.finish();
    const rows = await loadImages(this.env, pair);
    s.round += 1;
    s.seen.push(...pair);
    s.phase = "loading";
    s.current = {
      left: pair[0], right: pair[1],
      truth: correctChoiceFor(rows[pair[0]], rows[pair[1]]),   // never sent before the reveal
      loaded: [], answers: {}, openAt: 0, closeAt: 0,
    };
    await this.save();
    this.broadcast(this.roundMessage());
    await this.ctx.storage.setAlarm(Date.now() + LOAD_WAIT_MS);
  }

  // openAt is when the curtains start opening: after the countdown in the first game's round 1.
  async openRound() {
    const s = this.s;
    s.phase = "open";
    s.current.openAt = Date.now() + (s.round === 1 && s.games === 1 ? COUNTDOWN_MS : 0);
    s.current.closeAt = s.current.openAt + CURTAIN_MS + ROUND_SECONDS * 1000 + GRACE_MS;
    await this.save();
    this.broadcast(this.goMessage());
    await this.ctx.storage.setAlarm(s.current.closeAt);
  }

  // Score the round and reveal it. Party: 500-1000 points for a correct answer,
  // more for a faster one. Head-to-head: the faster correct answer wins the round.
  async endRound() {
    const s = this.s;
    if (s.phase !== "open") return;
    const { truth, answers } = s.current;
    const results = Object.entries(s.players).filter(([id]) => id !== s.presenterId).map(([id, p]) => {
      const a = answers[id];
      const correct = a?.choice === truth;
      const points = correct ? Math.round(POINTS_MAX - (POINTS_MAX - POINTS_MIN) * (a.ms / (ROUND_SECONDS * 1000))) : 0;
      p.streak = correct ? (p.streak ?? 0) + 1 : 0;
      return { id, name: p.name, choice: a?.choice ?? "timeout", correct, ms: a?.ms ?? null, points, streak: p.streak };
    });

    let roundWinner = null;
    if (s.mode === "duel") {
      const fastest = results.filter((r) => r.correct).sort((a, b) => a.ms - b.ms)[0];
      if (fastest) {
        roundWinner = fastest.id;
        s.players[fastest.id].wins += 1;
      }
      for (const [id, p] of Object.entries(s.players)) p.score = p.wins;
    } else {
      for (const r of results) s.players[r.id].score += r.points;
    }

    const rows = await loadImages(this.env, [s.current.left, s.current.right]);
    s.phase = "reveal";
    s.last = {
      type: "reveal", n: s.round, total: s.rounds, mode: s.mode,
      correctChoice: truth,
      left: reveal(rows[s.current.left]), right: reveal(rows[s.current.right]),
      results, roundWinner, standings: this.standings(), streakFlame: STREAK_FLAME,
    };
    await this.save();
    this.broadcast(s.last);
    await this.ctx.storage.deleteAlarm();      // everyone answered early: drop the round's clock alarm
  }

  async finish() {
    this.s.phase = "final";
    await this.save();
    this.broadcast(this.finalMessage());
  }

  // ------------------------------------------------------------------------
  // Messages

  roundMessage() {
    const s = this.s;
    return { type: "round", n: s.round, total: s.rounds, left: imagePath(s.current.left), right: imagePath(s.current.right), seconds: ROUND_SECONDS };
  }

  // Sent when a round opens and to anyone who (re)joins mid-round. countdownMs: time
  // until the curtains open; msLeft: time from then (or from now, once they have
  // opened) until the clock runs out.
  goMessage() {
    const { round, current } = this.s;
    const now = Date.now();
    const full = CURTAIN_MS + ROUND_SECONDS * 1000;
    return {
      type: "go", n: round,
      countdownMs: Math.max(0, current.openAt - now),
      msLeft: Math.min(full, Math.max(0, current.closeAt - GRACE_MS - now)),
    };
  }

  finalMessage() {
    return { type: "final", mode: this.s.mode, standings: this.standings() };
  }

  standings() {
    const connected = this.connectedIds();
    return Object.entries(this.s.players)
      .filter(([id]) => id !== this.s.presenterId)
      .map(([id, p]) => ({ id, name: p.name, score: p.score, connected: connected.includes(id) }))
      .sort((a, b) => b.score - a.score || a.name.localeCompare(b.name));
  }

  // `leaving`: a socket that is closing and shouldn't be counted as connected.
  broadcastLobby(leaving = null) {
    const s = this.s;
    const connected = this.connectedIds().filter((id) => !leaving || id !== leaving.deserializeAttachment()?.id);
    this.broadcast({
      type: "lobby", code: s.code, mode: s.mode, phase: s.phase, rounds: s.rounds, maxRounds: MAX_ROUNDS,
      hostId: s.hostId, presenterId: s.presenterId ?? null, minPlayers: MIN_PLAYERS[s.mode], maxPlayers: MAX_PLAYERS[s.mode],
      players: Object.entries(s.players)
        .map(([id, p]) => ({ id, name: p.name, score: p.score, connected: connected.includes(id) })),
    }, leaving);
  }

  broadcast(msg, skip = null) {
    for (const ws of this.ctx.getWebSockets()) if (ws !== skip) send(ws, msg);
  }

  // ------------------------------------------------------------------------
  // Storage: the whole room is one small value, so it survives hibernation.

  async load() {
    if (this.s === undefined) this.s = (await this.ctx.storage.get("room")) ?? null;
    return this.s;
  }

  async save() {
    this.s.touchedAt = Date.now();
    await this.ctx.storage.put("room", this.s);
  }
}

function send(ws, msg) {
  try { ws.send(JSON.stringify(msg)); } catch { /* the socket is already closing */ }
}

// A stateful stand-in for the organisers' tournament API, built from the shared tournament fixtures
// (../tournaments, which it never changes), for the screenshot walk in web/e2e/organise-tournaments.shots.mjs.
//
// It plays "Spring open" (tn0000000000000004) from draft to a revealed semi-final: lock gives it the entrants
// of the eight-team fixture, start gives it that fixture's bracket with both semi-finals ready, queueing seals
// a semi-final (decided after one more read), and reveal makes it public with the result of the real sealed
// series s00000000000000a1 (ram 3-0 gyro, three real replays on the local stack). Writes answer as the
// contract says, including its 409s. Anything it does not know goes to the server.

import { readFileSync } from "node:fs";

const read = (file) => JSON.parse(readFileSync(new URL(`../tournaments/${file}`, import.meta.url), "utf8"));
const clone = (v) => structuredClone(v);

const LIST = read("list.json")["GET /v1/tournaments"].body;
const DRAFT = read("draft.organiser.json")["GET /v1/tournaments/tn0000000000000004"].body;
const LOCKED = read("locked.organiser.json")["GET /v1/tournaments/tn0000000000000005"].body;
const SINGLE = read("single8-live2.running.organiser.json");
const RUNNING = SINGLE["GET /v1/tournaments/tn0000000000000001"].body;
export const SERIES = SINGLE["GET /v1/series/s00000000000000a1"].body;
const DOUBLE = read("double4-live1.running.organiser.json")["GET /v1/tournaments/tn0000000000000003"].body;

export const SPRING = "tn0000000000000004";
export const CREATED = "tn0000000000000010";

const err = (status, error, message) => ({ status, body: { error, message } });

/** Spring open, locked: the eight entrants of the running fixture, idle left out. */
function locked(t) {
  return { ...t, status: "locked", locked_at: "2026-12-03T03:00:00Z", entrants: clone(RUNNING.entrants), excluded: clone(LOCKED.excluded) };
}

/** Started: the running fixture's bracket, with semi-final 1 ready too (nothing is queued yet). */
function started(t) {
  const rounds = clone(RUNNING.rounds);
  const semi1 = rounds[1].pairings[0];
  Object.assign(semi1, { state: "ready", series_id: null, decided: false });
  return { ...t, status: "running", started_at: "2026-12-03T03:05:00Z", rounds };
}

function pairing(t, idx) {
  for (const r of t.rounds) for (const p of r.pairings) if (p.idx === idx) return p;
  return null;
}

/** Ram 3-0 gyro, as the sealed series says; the final gets ram in seat a. */
function revealSemi1(t) {
  const p = pairing(t, 4);
  Object.assign(p, { state: "done", revealed: true, winner: p.a, games_won: [3, 0], score: [112, 0], decided_by: "games" });
  const final = pairing(t, 6);
  Object.assign(final, { a: p.a, a_name: p.a_name, seed_a: p.seed_a });
}

export function createState() {
  const tournaments = new Map([
    [SPRING, { ...clone(DRAFT), live_rounds: 2 }],
    ["tn0000000000000005", clone(LOCKED)],
    ["tn0000000000000001", clone(RUNNING)],
    ["tn0000000000000003", clone(DOUBLE)],
  ]);
  return {
    tournaments,
    list: clone(LIST),
    /** Reads of a queued pairing before its games are decided. */
    reads: 0,
    /** Make the next reveal fail with this response once. */
    failReveal: null,
    queueRefusal: null,
  };
}

/** Put Spring open straight at a stage of the walk. */
export function setStage(state, stage) {
  let t = { ...clone(DRAFT), live_rounds: 2 };
  if (stage === "draft") return void state.tournaments.set(SPRING, t);
  t = locked(t);
  if (stage !== "locked") t = started(t);
  if (stage === "sealed" || stage === "revealed") Object.assign(pairing(t, 4), { state: "sealed", series_id: SERIES.series_id, decided: true });
  if (stage === "revealed") revealSemi1(t);
  state.tournaments.set(SPRING, t);
}

/** Answer one API request from the state, or `null` to let the server answer. */
export function answer(state, method, path, body) {
  if (method === "GET" && path === "/v1/tournaments") return { body: state.list };
  if (method === "GET" && path === `/v1/series/${SERIES.series_id}`) return { body: SERIES };
  let m = path.match(/^\/v1\/tournaments\/([^/]+)$/);
  if (method === "GET" && m) {
    const t = state.tournaments.get(m[1]);
    if (!t) return err(404, "not_found", "no such tournament");
    const semi = t.rounds.length ? pairing(t, 4) : null;
    if (semi && semi.state === "sealed" && !semi.decided && ++state.reads >= 2) semi.decided = true;
    return { body: t };
  }
  if (method === "POST" && path === "/v1/admin/tournaments") {
    const req = JSON.parse(body || "{}");
    const t = { ...clone(DRAFT), id: CREATED, name: req.name, format: req.format, field: req.field, games: req.games, live_rounds: req.live_rounds ?? 0, created_at: new Date().toISOString() };
    state.tournaments.set(CREATED, t);
    const { view, maps, map_count, excluded, rounds, ranked_paused_until, ...summary } = t;
    state.list.tournaments.unshift({ ...summary, entrants: 0 });
    return { status: 201, body: t };
  }
  m = path.match(/^\/v1\/admin\/tournaments\/([^/]+)\/(lock|start|resume-ranked|live-rounds)$/);
  if (method === "POST" && m) {
    const t = state.tournaments.get(m[1]);
    if (!t) return err(404, "not_found", "no such tournament");
    if (m[2] === "lock") return t.status === "draft" ? save(state, locked(t)) : err(409, "wrong_status", "the tournament is not a draft");
    if (m[2] === "start") return t.status === "locked" ? save(state, started(t)) : err(409, "wrong_status", "the tournament is not locked");
    if (m[2] === "live-rounds") {
      if (t.status !== "draft" && t.status !== "locked") return err(409, "wrong_status", "live rounds are fixed once a tournament starts");
      return save(state, { ...t, live_rounds: JSON.parse(body).live_rounds });
    }
    return save(state, { ...t, ranked_paused_until: null });
  }
  m = path.match(/^\/v1\/admin\/tournaments\/([^/]+)\/pairings\/(\d+)\/(queue|reveal)$/);
  if (method === "POST" && m) {
    const t = clone(state.tournaments.get(m[1]));
    const p = t && pairing(t, Number(m[2]));
    if (!p) return err(404, "not_found", "no such pairing");
    if (m[3] === "queue") {
      if (state.queueRefusal) {
        const r = state.queueRefusal;
        state.queueRefusal = null;
        return r;
      }
      if (p.state === "sealed") return err(409, "already_queued", "this pairing is already queued");
      if (p.state !== "ready") return err(409, "not_ready", "both teams are not known yet");
      Object.assign(p, { state: "sealed", series_id: p.idx === 4 ? SERIES.series_id : "s00000000000000a2", decided: false });
      state.reads = 0;
      return save(state, t);
    }
    if (state.failReveal) {
      const r = state.failReveal;
      state.failReveal = null;
      return r;
    }
    if (p.state === "done") return err(409, "already_revealed", "this pairing is already revealed");
    if (p.state !== "sealed" || !p.decided) return err(409, "not_decided", "its games are not finished");
    revealSemi1(t);
    return save(state, t);
  }
  return null;
}

function save(state, t) {
  state.tournaments.set(t.id, t);
  return { body: t };
}

/** Route a Playwright page's `/v1` requests through the state. */
/** A finished public game on the stack being shot: the fixture's own match ids belong to an older stack. */
let realReplay;
async function stackReplay(origin) {
  realReplay ??= fetch(`${origin}/v1/matches?limit=20`)
    .then((r) => r.json())
    .then((list) => (list.matches ?? list).find((m) => m.state === "done" && m.replay_url)?.replay_url);
  return realReplay;
}

export async function route(page, state) {
  await page.route("**/v1/**", async (r) => {
    const req = r.request();
    const url = new URL(req.url());
    if (/^\/v1\/matches\/[^/]+\/replay$/.test(url.pathname) && SERIES.matches.some((m) => m.replay_url === url.pathname)) {
      const replay = await stackReplay(url.origin).catch(() => undefined);
      if (replay) return r.fallback({ url: new URL(replay, url.origin).href });
    }
    const a = answer(state, req.method(), new URL(req.url()).pathname, req.postData());
    if (!a) return r.fallback();
    await r.fulfill({ status: a.status ?? 200, contentType: "application/json", body: JSON.stringify(a.body) });
  });
}

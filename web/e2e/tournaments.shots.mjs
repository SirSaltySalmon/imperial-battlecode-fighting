// The public tournament pages, as screenshots: the list in every state, the bracket of each fixture, the field
// before a start, and the reveal (before, during, after) when a sealed semi-final becomes public.
//
//   node web/e2e/tournaments.shots.mjs        (SHOTS_BASE defaults to this unit's dev server, port 5209)
//
// The shared stack does not serve the tournament contract, so every tournament response is a mock from
// web/test/fixtures/tournaments/, plus a few generated here under out/ (empty list, failure, 16 and 32 teams).
// Exits 1 if a page threw.

import { mkdir, readFile, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { forEachVariant, open } from "../../tools/shots/shots.mjs";

const base = process.env.SHOTS_BASE ?? "http://127.0.0.1:5209";
const out = process.env.SHOTS_OUT ?? "out/shots/tournaments";
const fx = join(dirname(fileURLToPath(import.meta.url)), "..", "test", "fixtures", "tournaments");
const f = (name) => join(fx, name);
let failed = false;

// Generated mocks.
const gen = join(out, "mocks");
await mkdir(gen, { recursive: true });
async function mock(name, entries) {
  const path = join(gen, name);
  await writeFile(path, JSON.stringify(entries));
  return path;
}
const body = async (name) => Object.values(JSON.parse(await readFile(f(name), "utf8")))[0].body;

const emptyList = await mock("empty.json", { "GET /v1/tournaments": { body: { tournaments: [], ranked_paused_until: null } } });
const failedList = await mock("failed.json", {
  "GET /v1/tournaments": { status: 503, body: { error: "unavailable", message: "the coordinator is restarting" } },
});
const missing = await mock("missing.json", {
  "GET /v1/tournaments/tn404": { status: 404, body: { error: "not_found", message: "no such tournament" } },
});

const LONG = "The Exceedingly Long Named Robotics Club";
function seat(j, n) {
  return { a: `tg${2 * j}`, b: `tg${2 * j + 1}`, a_name: j === 0 ? LONG : `team ${2 * j + 1}`, b_name: `team ${2 * j + 2}`, seed_a: j + 1, seed_b: n - j };
}
const blank = (idx, over = {}) => ({
  idx, held: false, revealed: false, state: "waiting", a: null, b: null, a_name: null, b_name: null, seed_a: null, seed_b: null,
  winner: null, games_won: null, score: null, decided_by: null, series_id: null, decided: null, ...over,
});
/** A big single-elimination bracket: first round decided, second round playing, the last `live` rounds held. */
function bigSingle(n, live) {
  const rounds = [];
  let idx = 0;
  const total = Math.log2(n);
  for (let r = 0; r < total; r++) {
    const count = n >> (r + 1);
    const from_end = total - 1 - r;
    rounds.push({
      name: count === 1 ? "Final" : count === 2 ? "Semi-finals" : count === 4 ? "Quarter-finals" : `Round of ${count * 2}`,
      stage: "winners", round: r + 1, from_end,
      pairings: Array.from({ length: count }, (_, j) => {
        const held = from_end < live;
        if (r === 0) {
          const s = seat(j, n);
          return blank(idx++, { ...s, state: "done", revealed: true, winner: s.a, games_won: [2, 1], score: [120, 80], decided_by: "games", series_id: `sgen${idx}` });
        }
        if (r === 1) return blank(idx++, { a: `tg${4 * j}`, b: `tg${4 * j + 2}`, a_name: j === 0 ? LONG : `team ${4 * j + 1}`, b_name: `team ${4 * j + 3}`, seed_a: 2 * j + 1, seed_b: 2 * j + 2, state: held ? "ready" : "running", held });
        return blank(idx++, { held });
      }),
    });
  }
  return rounds;
}
function bigDouble(n) {
  const rounds = [];
  let idx = 0;
  const w = Math.log2(n);
  for (let r = 0; r < w; r++)
    rounds.push({ name: `Winners round ${r + 1}`, stage: "winners", round: r + 1, from_end: 2 * w - r - 1, pairings: Array.from({ length: n >> (r + 1) }, (_, j) => (r === 0 ? blank(idx++, { ...seat(j, n), state: "running" }) : blank(idx++))) });
  for (let r = 0; r < 2 * (w - 1); r++)
    rounds.push({ name: `Losers round ${r + 1}`, stage: "losers", round: r + 1, from_end: 2 * (w - 1) - r, pairings: Array.from({ length: n >> (2 + Math.floor(r / 2)) }, () => blank(idx++)) });
  rounds.push({ name: "Grand final", stage: "final", round: 1, from_end: 0, pairings: [blank(idx++, { held: true })] });
  rounds.push({ name: "Grand final reset", stage: "final", round: 2, from_end: 0, pairings: [blank(idx++, { held: true })] });
  return rounds;
}
const live = await body("single8-live2.running.public.json");
const big = (id, name, format, n, rounds, liveRounds) => ({
  [`GET /v1/tournaments/${id}`]: {
    body: { ...live, id, name, format, field: { kind: "top", n }, live_rounds: liveRounds, entrants: [], rounds },
  },
});
const bigMocks = await mock("big.json", {
  ...big("tn32", "Open of thirty-two", "single", 32, bigSingle(32, 2), 2),
  ...big("tn16d", "Double sixteen", "double", 16, bigDouble(16), 1),
});

const list = f("list.json");
const s8 = f("single8-live2.running.public.json");

await forEachVariant({}, async ({ theme, size }) => {
  // The list, and the brackets, as a member of Quorum (whose rows are marked).
  const s = await open({ base, as: "captain", theme, size, out, mocks: [list, s8, f("single6.running.public.json"), f("double4-live1.running.public.json"), bigMocks, missing] });
  await s.goto("/tournaments");
  await s.shot("list");
  await s.page.getByRole("link", { name: "Live Finals" }).first().click();
  await s.page.waitForURL("**/tournaments/tn0000000000000001");
  await s.page.getByRole("heading", { name: "Semi-finals" }).waitFor();
  await s.shot("single8-live", { full: true });
  for (const [id, name] of [["tn0000000000000002", "single6"], ["tn0000000000000003", "double4"], ["tn32", "single32"], ["tn16d", "double16"], ["tn404", "not-found"]]) {
    await s.goto(`/tournaments/${id}`);
    await s.shot(name, { full: true });
  }
  if (s.problems().pageErrors.length > 0) failed = true;
  await s.close();

  // Finished, signed out.
  const done = await open({ base, as: "none", theme, size, out, mocks: [list, f("single8-live2.finished.public.json")] });
  await done.goto("/tournaments/tn0000000000000001");
  await done.shot("single8-finished", { full: true });
  if (done.problems().pageErrors.length > 0) failed = true;
  await done.close();

  // Before the start, as an organiser: the field, and the one link to the organisers' page.
  const org = await open({ base, as: "organiser", theme, size, out, mocks: [list, f("draft.organiser.json"), f("locked.organiser.json"), f("single8-live2.running.organiser.json")] });
  for (const [id, name] of [["tn0000000000000004", "draft"], ["tn0000000000000005", "locked"], ["tn0000000000000001", "single8-organiser"]]) {
    await org.goto(`/tournaments/${id}`);
    await org.shot(name, { full: true });
  }
  if (org.problems().pageErrors.length > 0) failed = true;
  await org.close();

  // The list empty, and failing.
  for (const [file, name] of [[emptyList, "list-empty"], [failedList, "list-error"]]) {
    const e = await open({ base, as: "solo", theme, size, out, mocks: [file] });
    await e.goto("/tournaments");
    await e.shot(name);
    if (e.problems().pageErrors.length > 0) failed = true;
    await e.close();
  }
});

// The reveal: the page polls; between two polls semi-final 1 goes from sealed to done.
for (const [theme, size] of [["dark", "desktop"], ["light", "desktop"], ["dark", "mobile"]]) {
  const r = await open({ base, as: "captain", theme, size, out, motion: true, mocks: [list] });
  const responses = {
    before: JSON.stringify(await body("single8-live2.running.public.json")),
    after: JSON.stringify(await body("single8-live2.semi1-revealed.public.json")),
  };
  let current = "before";
  await r.page.route("**/v1/tournaments/tn0000000000000001", (route) =>
    route.fulfill({ status: 200, headers: { "content-type": "application/json" }, body: responses[current] }),
  );
  await r.goto("/tournaments/tn0000000000000001");
  await r.page.getByRole("heading", { name: "Semi-finals" }).waitFor();
  if (size === "mobile") await r.page.locator('section[aria-label="Bracket"]').evaluate((el) => (el.scrollLeft = 200));
  await r.shot("reveal-1-before");
  current = "after";
  await r.page.waitForResponse("**/v1/tournaments/tn0000000000000001", { timeout: 10_000 });
  await r.page.waitForTimeout(150);
  await r.shot("reveal-2-during");
  await r.page.waitForTimeout(900);
  await r.shot("reveal-3-after");
  if (r.problems().pageErrors.length > 0) failed = true;
  await r.close();
}

process.exit(failed ? 1 : 0);

// The matches area as screenshots: the list (filters, a series opened in place, paging), a series, and the
// page that plays one game, against the shared stack's real games; states the stack cannot produce (scrim and
// tournament series, queued, running and failed games, an empty list, a failed request) from the mocks in
// web/test/fixtures/matches/.
//
//   node web/e2e/matches.shots.mjs        (SHOTS_BASE defaults to this unit's dev server)

import { forEachVariant, open } from "../../tools/shots/shots.mjs";

const base = process.env.SHOTS_BASE ?? "http://127.0.0.1:5208";
const out = process.env.SHOTS_OUT ?? "out/shots/matches";
const fixtures = new URL("../test/fixtures/matches/", import.meta.url).pathname;
let failed = false;

function check(s, where) {
  const p = s.problems({ reset: true });
  if (p.pageErrors.length > 0) {
    failed = true;
    console.error(`page error on ${where}:`, p.pageErrors);
  }
  if (p.consoleErrors.length > 0) console.warn(`console errors on ${where}:`, p.consoleErrors);
}

/** A real finished game of Quorum's (the captain's team) and its series, from the stack. */
async function realGame() {
  const ladder = await (await fetch(`${base}/v1/ladder`)).json();
  const quorum = ladder.find((t) => t.team_name === "Quorum");
  const res = await fetch(`${base}/v1/matches?limit=6&kind=ranked&team=${quorum.team_id}`);
  const { matches } = await res.json();
  const m = matches.find((x) => x.state === "done" && x.index === 1) ?? matches[0];
  return { matchId: m.match_id, seriesId: m.series_id };
}

const real = await realGame();

await forEachVariant({}, async ({ theme, size }) => {
  // The captain of Quorum: real data, "My team", their own logs.
  const s = await open({ base, as: "captain", theme, size, out });
  const { page } = s;

  await s.goto("/matches");
  await s.shot("list");
  await page.getByRole("button", { name: "Show games" }).first().click();
  await page.waitForTimeout(300);
  await s.shot("list-open");
  await page.getByRole("button", { name: "My team" }).click();
  await page.waitForURL(/team=/);
  await page.getByRole("table", { name: "Series" }).or(page.getByText("No series")).first().waitFor();
  await s.shot("list-my-team");
  const older = page.getByRole("link", { name: "Older" });
  if (await older.count()) {
    await older.click();
    await page.waitForURL(/before=/);
    await page.waitForLoadState("networkidle");
    await s.shot("list-older");
    await page.getByRole("link", { name: "Newer" }).click();
    await page.waitForLoadState("networkidle");
  }
  check(s, "list");

  await s.goto(`/series/${real.seriesId}`);
  await s.shot("series", { full: true });
  check(s, "series");

  await s.goto(`/matches/${real.matchId}`);
  await page.waitForTimeout(1500); // the viewer loads its engine
  await s.shot("watch");
  await page.getByRole("button", { name: "Show result" }).click();
  await s.shot("watch-facts", { full: true });
  const logs = page.getByRole("switch", { name: "Show our bot's logs" });
  if (await logs.count()) {
    await logs.click();
    await page.waitForURL(/view=team/);
    await page.waitForTimeout(1500);
    await s.shot("watch-team-view");
  }
  check(s, "watch");
  await s.close();

  // Scrim and tournament series, queued, running and failed games: mocks.
  const k = await open({ base, as: "solo", theme, size, out, mocks: [fixtures + "kinds.json"] });
  await k.goto("/matches");
  await k.shot("mock-list", { full: true });
  await k.page.getByRole("button", { name: "Show games" }).last().click();
  await k.page.waitForTimeout(300);
  await k.shot("mock-list-partial", { full: true });
  await k.goto("/series/smocktourn0001");
  await k.shot("mock-series-tournament", { full: true });
  await k.goto("/series/smockscrim0001");
  await k.shot("mock-series-scrim", { full: true });
  await k.goto("/series/smockfail00001");
  await k.shot("mock-series-void", { full: true });
  await k.goto("/matches/smockscrim0001-1");
  await k.shot("mock-watch-running");
  await k.goto("/matches/smockscrim0001-2");
  await k.shot("mock-watch-queued");
  await k.goto("/matches/smockfail00001-0");
  await k.shot("mock-watch-failed", { full: true });
  await k.goto("/matches/smocktourn0001-1");
  await k.page.waitForTimeout(1500);
  await k.shot("mock-watch-tournament");
  check(k, "mocks");
  await k.close();
});

// Empty, failed and not-found states, signed out, in one variant each way.
for (const [theme, size] of [
  ["dark", "desktop"],
  ["light", "mobile"],
]) {
  const e = await open({ base, as: "none", theme, size, out, mocks: [fixtures + "empty.json"] });
  await e.goto("/matches");
  await e.shot("empty");
  await e.goto("/matches?kind=tournament&team=Quorum");
  await e.shot("empty-filtered");
  check(e, "empty");
  await e.close();

  const f = await open({ base, as: "none", theme, size, out, mocks: [fixtures + "error.json"] });
  await f.goto("/matches");
  // A 5xx is asked twice more before the page gives up.
  await f.page.getByText("The matches did not load").waitFor({ timeout: 15000 });
  await f.shot("error");
  await f.goto("/series/smockgone00001");
  await f.shot("series-not-found");
  await f.goto("/matches/no-such-game");
  await f.shot("watch-not-found");
  check(f, "errors");
  await f.close();
}

process.exit(failed ? 1 : 0);

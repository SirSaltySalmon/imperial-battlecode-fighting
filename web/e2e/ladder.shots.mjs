// The ladder and team profiles, as screenshots.
//
//   node web/e2e/ladder.shots.mjs            (SHOTS_BASE defaults to this unit's dev server)
//
// Walks: the live ladder as Quorum's captain; the filter typed and cleared; a 200-team ladder with ties,
// 40-character names and the jump to Quorum far down; an empty ladder; a failed one; Quorum's own profile;
// another team's; a long-named team with every kind and result of series; a team with no series; an unknown
// id. Exits 1 if a page threw.

import { forEachVariant, open } from "../../tools/shots/shots.mjs";
import { LONG_TEAM, writeMocks } from "./ladder-mocks.mjs";

const base = process.env.SHOTS_BASE ?? "http://127.0.0.1:5207";
const out = process.env.SHOTS_OUT ?? "out/shots/ladder";
const fx = (name) => new URL(`../test/fixtures/ladder/${name}.json`, import.meta.url).pathname;
// The captain's team as this stack names it, so the 200-team ladder can place it 112th.
const quorumId = await fetch(`${base}/v1/ladder`)
  .then((r) => r.json())
  .then((rows) => rows.find((r) => r.team_name === "Quorum")?.team_id)
  .catch(() => undefined);
const generated = writeMocks({ quorumId });
let failed = false;

function check(s, label) {
  const p = s.problems({ reset: true });
  if (p.pageErrors.length > 0) {
    console.error(`${label}: page errors`, p.pageErrors);
    failed = true;
  }
}

await forEachVariant({}, async ({ theme, size }) => {
  // The running stack, signed in as Quorum's captain.
  const s = await open({ base, as: "captain", theme, size, out });
  const { page } = s;
  await s.goto("/ladder");
  await s.shot("ladder");
  await page.getByRole("searchbox", { name: "Filter teams by name" }).fill("si");
  await page.waitForURL("**/ladder?q=si");
  await s.shot("ladder-filtered");
  await page.getByRole("searchbox", { name: "Filter teams by name" }).fill("no such team");
  await s.shot("ladder-no-match");
  await page.getByRole("button", { name: "Clear filter" }).click();

  // Quorum's own profile, reached from its row.
  await page.getByRole("link", { name: /Quorum/ }).first().click();
  await page.waitForURL("**/teams/**");
  await page.getByRole("table", { name: "Recent series" }).waitFor();
  await s.shot("team-own", { full: true });

  // Another team's profile.
  await s.goto("/ladder");
  await page.getByRole("link", { name: "gyro" }).first().click();
  await page.getByRole("table", { name: "Recent series" }).waitFor();
  await s.shot("team-other", { full: true });
  await page.getByRole("link", { name: "Older" }).click();
  await page.waitForURL("**before=**");
  await page.getByRole("table", { name: "Recent series" }).waitFor();
  await s.shot("team-other-older");

  await s.goto("/teams/tnosuchteam00");
  await s.shot("team-unknown");
  check(s, `live ${theme} ${size}`);
  await s.close();

  // 200 teams: ties, long names, Quorum 112th.
  const big = await open({ base, as: "captain", theme, size, out, mocks: [generated.ladder200] });
  await big.goto("/ladder");
  await big.shot("ladder-200");
  await big.page.getByRole("button", { name: /^Jump to Quorum/ }).click();
  await big.page.waitForTimeout(200);
  await big.shot("ladder-200-jumped");
  check(big, `200 ${theme} ${size}`);
  await big.close();

  const long = await open({ base, as: "captain", theme, size, out, mocks: [generated.teamLong] });
  await long.goto(`/teams/${LONG_TEAM}`);
  await long.shot("team-long", { full: true });
  check(long, `long ${theme} ${size}`);
  await long.close();

  const none = await open({ base, as: "none", theme, size, out, mocks: [fx("team-no-series")] });
  await none.goto("/teams/tfcc7b13cc27d");
  await none.page.getByText("No series yet").waitFor();
  await none.shot("team-no-series");
  check(none, `no series ${theme} ${size}`);
  await none.close();

  const empty = await open({ base, as: "solo", theme, size, out, mocks: [fx("ladder-empty")] });
  await empty.goto("/ladder");
  await empty.shot("ladder-empty");
  check(empty, `empty ${theme} ${size}`);
  await empty.close();

  const broken = await open({ base, as: "none", theme, size, out, mocks: [fx("ladder-error")] });
  await broken.goto("/ladder");
  // A 5xx is asked again twice before the page gives up.
  await broken.page.getByRole("alert").waitFor({ timeout: 15_000 });
  await broken.shot("ladder-error");
  check(broken, `error ${theme} ${size}`);
  await broken.close();
});

process.exit(failed ? 1 : 0);

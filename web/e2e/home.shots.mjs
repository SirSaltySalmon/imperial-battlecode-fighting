// The overview at `/`, as each kind of reader sees it, in both themes and both sizes.
//
//   node web/e2e/home.shots.mjs            (SHOTS_BASE defaults to this unit's dev server)
//
// Signed out, signed in without a team, an organiser, and a team's dashboard; the dashboard also in the states
// the shared stack does not have (from web/test/fixtures/home/): no live version, an invalid live version in
// and after its grace time, ranked play paused for a tournament, an empty ladder with no games, failed
// requests, and a 40-character team name. Exits 1 if a page threw or scrolled sideways.

import { forEachVariant, open } from "../../tools/shots/shots.mjs";

const base = process.env.SHOTS_BASE ?? "http://127.0.0.1:5203";
const out = process.env.SHOTS_OUT ?? "out/shots/home";
const fx = (name) => new URL(`../test/fixtures/home/${name}.json`, import.meta.url).pathname;
const tournament = new URL("../test/fixtures/tournaments/single8-live2.running.public.json", import.meta.url).pathname;

const CASES = [
  { name: "signed-out", as: "none" },
  { name: "signed-out-downloads", as: "none", mocks: [fx("distribution")] },
  { name: "signed-out-errors", as: "none", mocks: [fx("errors")] },
  { name: "no-team", as: "solo" },
  { name: "organiser", as: "organiser", mocks: [fx("paused"), tournament] },
  { name: "team", as: "captain" },
  { name: "team-no-live", as: "captain", mocks: [fx("no-live")] },
  { name: "team-invalid", as: "captain", mocks: [fx("invalid")] },
  { name: "team-grace-over", as: "captain", mocks: [fx("expired")] },
  { name: "team-paused", as: "captain", mocks: [fx("paused"), tournament] },
  { name: "team-empty", as: "captain", mocks: [fx("empty")] },
  { name: "team-errors", as: "captain", mocks: [fx("errors")] },
  { name: "team-long-name", as: "captain", mocks: [fx("long-name")] },
];

let failed = false;

async function check(s, what) {
  const p = s.problems({ reset: true });
  if (p.pageErrors.length > 0) {
    console.error(`${what}: page errors`, p.pageErrors);
    failed = true;
  }
  const sideways = await s.page.evaluate(() => document.documentElement.scrollWidth > document.documentElement.clientWidth);
  if (sideways) {
    console.error(`${what}: the page scrolls sideways`);
    failed = true;
  }
}

await forEachVariant({}, async ({ theme, size }) => {
  for (const c of CASES) {
    const s = await open({ base, as: c.as, theme, size, out, mocks: c.mocks ?? [] });
    await s.goto("/");
    // A failed 5xx is retried twice before the page says so.
    if (c.name.endsWith("errors")) await s.page.getByText("Could not load the ladder").waitFor({ timeout: 15_000 });
    await s.shot(c.name, { full: true });
    await check(s, `${c.name} ${theme} ${size}`);

    if (c.name === "signed-out") {
      // The quick start follows the chosen language, and the choice is in the address.
      await s.page.getByRole("button", { name: "Python", exact: true }).click();
      await s.page.waitForURL("**/?lang=python");
      await s.shot("signed-out-python", { full: true });
      await s.page.getByRole("button", { name: "C++", exact: true }).click();
      await s.page.waitForURL("**/?lang=cpp");
      await s.page.reload();
      await s.page.getByRole("button", { name: "C++", pressed: true }).waitFor();
      await check(s, `language ${theme} ${size}`);
    }
    await s.close();
  }
});

process.exit(failed ? 1 : 0);

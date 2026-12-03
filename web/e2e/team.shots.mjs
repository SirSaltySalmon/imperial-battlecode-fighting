// The team page, as screenshots: getting into a team, the team page, and its writes.
//
//   node web/e2e/team.shots.mjs        (SHOTS_BASE defaults to http://127.0.0.1:5205)
//
// The seeded team Quorum is only read: its rotate and token answers come from mocks. The real writes (create,
// join, rotate, new token, leave) run once, in the dark desktop variant, with two accounts registered for the
// run (`u5-…@example.test`). Exits 1 if a page threw.

import { forEachVariant, open } from "../../tools/shots/shots.mjs";

const base = process.env.SHOTS_BASE ?? "http://127.0.0.1:5205";
const out = process.env.SHOTS_OUT ?? "out/shots/team";
const fx = (name) => new URL(`../test/fixtures/team/${name}.json`, import.meta.url).pathname;
let failed = false;

function check(s, where) {
  const p = s.problems({ reset: true });
  if (p.pageErrors.length > 0) {
    failed = true;
    console.error(`${where}: page errors`, p.pageErrors);
  }
  if (p.consoleErrors.length > 0) console.log(`${where}: console`, p.consoleErrors);
}

async function dialog(page) {
  await page.getByRole("alertdialog").waitFor();
}

await forEachVariant({}, async ({ theme, size }) => {
  // In a team, as the owner, with the team's writes mocked.
  const cap = await open({ base, as: "captain", theme, size, out, mocks: [fx("writes")] });
  await cap.goto("/team");
  await cap.shot("captain", { full: true });
  await cap.page.getByRole("button", { name: "Make a new token" }).click();
  await dialog(cap.page);
  await cap.shot("token-confirm");
  await cap.page.getByRole("button", { name: "Make new token" }).click();
  await cap.page.getByRole("button", { name: "Copy team token" }).waitFor();
  await cap.shot("token-shown", { full: true });
  await cap.page.getByRole("button", { name: "Rotate code" }).click();
  await dialog(cap.page);
  await cap.shot("rotate-confirm");
  await cap.page.getByRole("button", { name: "Cancel" }).click();
  await cap.page.getByRole("button", { name: "Leave team" }).click();
  await dialog(cap.page);
  await cap.shot("leave-confirm");
  await cap.page.getByRole("button", { name: "Cancel" }).click();
  check(cap, `captain ${theme} ${size}`);
  await cap.close();

  // A member, read only.
  const mate = await open({ base, as: "mate", theme, size, out });
  await mate.goto("/team");
  await mate.shot("mate", { full: true });
  check(mate, `mate ${theme} ${size}`);
  await mate.close();

  // A full team with a 40-character name and long member names, and no live version.
  const full = await open({ base, as: "captain", theme, size, out, mocks: [fx("full")] });
  await full.goto("/team");
  await full.shot("full-long-name", { full: true });
  check(full, `full ${theme} ${size}`);
  await full.close();

  // No team: the two forms, then their errors.
  const solo = await open({ base, as: "solo", theme, size, out });
  await solo.goto("/team");
  await solo.shot("no-team");
  const name = solo.page.getByLabel("Team name");
  await name.fill("two words");
  await name.press("Enter");
  await solo.page.getByLabel("Join code").fill("nosuchcode");
  await solo.page.getByRole("button", { name: "Join team" }).click();
  await solo.page.getByText("No team has this join code").waitFor();
  await solo.shot("no-team-errors");
  await name.fill("Quorum");
  await name.press("Enter");
  await solo.page.getByText("A team named Quorum already exists").waitFor();
  await solo.shot("no-team-name-taken");
  check(solo, `solo ${theme} ${size}`);
  await solo.close();

  const limit = await open({ base, as: "solo", theme, size, out, mocks: [fx("errors")] });
  await limit.goto("/team");
  await limit.page.getByLabel("Team name").fill("u5-limit");
  await limit.page.getByRole("button", { name: "Create team" }).click();
  await limit.page.getByLabel("Join code").fill("ABCDEFGHJK");
  await limit.page.getByRole("button", { name: "Join team" }).click();
  await limit.page.getByText("the most a team can have").waitFor();
  await limit.shot("no-team-limit-full");
  check(limit, `limit ${theme} ${size}`);
  await limit.close();
});

// The organisers' token: no user, no team.
for (const size of ["desktop", "mobile"]) {
  const org = await open({ base, as: "none", theme: "dark", size, out, mocks: [fx("organiser-token")] });
  await org.context.addInitScript(() => sessionStorage.setItem("ibc-token", "organisers-token-for-shots"));
  await org.goto("/team");
  await org.shot("organiser-token");
  check(org, `organiser ${size}`);
  await org.close();
}

// The real writes, once, with two accounts of this run's own.
const run = Date.now().toString(36);
async function register(s, who) {
  const res = await s.context.request.post(`${base}/v1/auth/register`, {
    headers: { "X-IBC-CSRF": "1" },
    data: { email: `u5-${who}-${run}@example.test`, password: "local-dev-pass", display_name: `U5 ${who} ${run}` },
  });
  if (!res.ok()) throw new Error(`register ${who}: ${res.status()} ${await res.text()}`);
}

const a = await open({ base, as: "none", theme: "dark", size: "desktop", out });
await register(a, "a");
await a.goto("/team");
await a.page.getByLabel("Team name").fill(`u5-${run}`);
await a.page.getByRole("button", { name: "Create team" }).click();
await a.page.getByText(`You created u5-${run}`).waitFor();
await a.shot("real-created", { full: true });
const code = (await a.page.locator("code").filter({ hasText: /^[A-Z0-9]{10}$/ }).first().textContent())?.trim();
if (!code) throw new Error("no join code on the new team's page");

const b = await open({ base, as: "none", theme: "dark", size: "desktop", out });
await register(b, "b");
await b.goto("/team");
await b.page.getByLabel("Join code").fill(code.toLowerCase());
await b.page.getByRole("button", { name: "Join team" }).click();
await b.page.getByText(`You joined u5-${run}`).waitFor();
await b.shot("real-joined", { full: true });

await a.page.getByRole("button", { name: "Rotate code" }).click();
await a.page.getByRole("alertdialog").getByRole("button", { name: "Rotate code" }).click();
await a.page.getByRole("alertdialog").waitFor({ state: "detached" });
await a.page.waitForFunction((old) => !document.body.textContent.includes(old), code);
await a.page.getByRole("button", { name: "Make a new token" }).click();
await a.page.getByRole("button", { name: "Make new token" }).click();
await a.page.getByRole("button", { name: "Copy team token" }).waitFor();
await a.goto("/team"); // a reload: two members now, and the token is gone from the page
await a.shot("real-two-members", { full: true });

await b.page.getByRole("button", { name: "Leave team" }).click();
await b.page.getByRole("alertdialog").getByRole("button", { name: "Leave team" }).click();
await b.page.getByRole("button", { name: "Join team" }).waitFor();
await b.shot("real-left");
// The old code no longer admits anyone.
await b.page.getByLabel("Join code").fill(code);
await b.page.getByRole("button", { name: "Join team" }).click();
await b.page.getByText("No team has this join code").waitFor();
check(a, "real a");
check(b, "real b");
await a.close();
await b.close();

process.exit(failed ? 1 : 0);

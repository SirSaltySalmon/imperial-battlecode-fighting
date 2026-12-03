// The organisers' console, as screenshots.
//
//   node web/e2e/organise.shots.mjs        (SHOTS_BASE defaults to http://127.0.0.1:5210)
//
// Reads as the organiser against the running stack; trouble, empty and failing states come from the mocks in
// web/test/fixtures/organise/. The one flow that writes acts only on an account and team it registers itself
// (u10-…), and undoes every sanction it applies. Exits 1 if a page threw.

import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { forEachVariant, open } from "../../tools/shots/shots.mjs";

const base = process.env.SHOTS_BASE ?? "http://127.0.0.1:5210";
const out = process.env.SHOTS_OUT ?? "out/shots/organise";
const fx = (name) => new URL(`../test/fixtures/organise/${name}.json`, import.meta.url).pathname;
let failed = false;

function check(s, where) {
  const p = s.problems({ reset: true });
  if (p.pageErrors.length > 0) {
    failed = true;
    console.log(`page errors on ${where}:`, p.pageErrors);
  }
}

// SHOTS_ONLY=read or SHOTS_ONLY=write runs one half.
const only = process.env.SHOTS_ONLY ?? "";

// ---- reading, in every variant ----

if (only !== "write") await forEachVariant({}, async ({ theme, size }) => {
  const live = await open({ base, as: "organiser", theme, size, out });
  for (const [path, name] of [
    ["/organise", "overview"],
    ["/organise/flags", "flags"],
    ["/organise/sanctions", "sanctions"],
    ["/organise/workers", "workers"],
    ["/organise/audit", "audit"],
  ]) {
    await live.goto(path);
    await live.shot(name, { full: true });
    check(live, path);
  }
  await live.page.getByRole("button", { name: "Show the body" }).first().click();
  await live.shot("audit-open");
  await live.close();

  const trouble = await open({ base, as: "organiser", theme, size, out, mocks: [fx("trouble")] });
  await trouble.goto("/organise");
  await trouble.shot("overview-trouble", { full: true });
  await trouble.goto("/organise/flags");
  await trouble.shot("flags-trouble", { full: true });
  await trouble.goto("/organise/workers");
  await trouble.shot("workers-trouble", { full: true });
  const rows = trouble.page.getByRole("button", { name: "Requeue" });
  await rows.nth(1).click();
  await trouble.page.getByText("was not requeued").waitFor();
  await trouble.shot("workers-requeue-refused");
  await rows.nth(0).click();
  await trouble.page.getByText("Requeued job").waitFor();
  await trouble.shot("workers-requeued");
  await trouble.goto("/organise/jobs/j3f9a1c2e4b6d8f0a1c3e5b7d");
  await trouble.shot("job-dead", { full: true });
  await trouble.goto("/organise/jobs/jdone000000000000000000001");
  await trouble.shot("job-done", { full: true });
  await trouble.goto("/organise/jobs/jnosuchjob");
  await trouble.shot("job-missing");
  check(trouble, "trouble");
  await trouble.close();

  const quiet = await open({ base, as: "organiser", theme, size, out, mocks: [fx("no-workers")] });
  await quiet.goto("/organise");
  await quiet.shot("overview-no-workers");
  check(quiet, "no-workers");
  await quiet.close();

  const empty = await open({ base, as: "organiser", theme, size, out, mocks: [fx("empty")] });
  for (const [path, name] of [
    ["/organise", "overview-healthy"],
    ["/organise/flags", "flags-empty"],
    ["/organise/workers", "workers-empty"],
    ["/organise/audit", "audit-empty"],
  ]) {
    await empty.goto(path);
    await empty.shot(name, { full: true });
  }
  check(empty, "empty");
  await empty.close();

  const broken = await open({ base, as: "organiser", theme, size, out, mocks: [fx("errors")] });
  for (const [path, name] of [
    ["/organise", "overview-error"],
    ["/organise/workers", "workers-error"],
    ["/organise/sanctions", "sanctions-error"],
  ]) {
    // A 500 is retried twice; wait for the error to show.
    await broken.goto(path, { waitFor: "[role=alert]" });
    await broken.shot(name, { full: true });
  }
  check(broken, "errors");
  await broken.close();

  const listed = await open({ base, as: "organiser", theme, size, out, mocks: [fx("sanctions")] });
  await listed.goto("/organise/sanctions?team=tlong00000001");
  await listed.shot("sanctions-listed", { full: true });
  check(listed, "sanctions listed");
  await listed.close();

  // Not an organiser.
  const captain = await open({ base, as: "captain", theme, size, out });
  await captain.goto("/organise");
  await captain.shot("not-organiser");
  check(captain, "captain");
  await captain.close();
});

if (only !== "write") {
const anon = await open({ base, as: "none", theme: "dark", size: "desktop", out });
await anon.goto("/organise/flags");
await anon.shot("signed-out");
check(anon, "signed out");
await anon.close();
}

// ---- writing: on our own team and account only, every sanction undone ----

const own = only === "read" ? null : await ownTeam();
if (own) {
console.log(`acting on ${own.email} and team ${own.team}`);
for (const variant of [
  { theme: "dark", size: "desktop" },
  { theme: "light", size: "mobile" },
]) {
  const s = await open({ base, as: "organiser", ...variant, out });
  const { page } = s;
  await s.goto("/organise/sanctions");
  await page.getByLabel("Team", { exact: true }).fill("u10-no-such-team");
  await page.getByRole("button", { name: "Find team" }).click();
  await page.getByText("No team is named").waitFor();
  await s.shot("act-not-found");

  await page.getByLabel("Team", { exact: true }).fill(own.team);
  await page.getByRole("button", { name: "Find team" }).click();
  await page.getByRole("heading", { name: own.team }).waitFor();
  await page.getByRole("button", { name: "Suspend team" }).click();
  await page.getByLabel("Until").fill("tomorrow");
  await page.getByRole("button", { name: "Suspend team" }).click();
  await s.shot("act-invalid", { full: true });

  await page.getByLabel("Reason", { exact: true }).fill("Screenshot check of the console; lifted at once.");
  await page.getByLabel("Until").fill("2h");
  await page.getByRole("button", { name: "Suspend team" }).click();
  await page.getByRole("alertdialog").waitFor();
  await s.shot("act-confirm");
  await page.getByRole("alertdialog").getByRole("button", { name: "Suspend team" }).click();
  await page.getByText(`Suspended ${own.team}`).first().waitFor();
  await s.shot("act-suspended", { full: true });
  await page.getByRole("button", { name: "Undo" }).click();
  await page.getByText("Undone.").waitFor();
  await s.shot("act-undone");

  await page.getByLabel("Action").selectOption("ban");
  await page.getByLabel("Reason", { exact: true }).fill("Screenshot check of a ban; lifted at once.");
  await page.getByRole("button", { name: "Ban team" }).click();
  await page.getByRole("alertdialog").getByRole("button", { name: "Ban team" }).click();
  await page.getByRole("button", { name: "Lift sanction" }).waitFor();
  await s.shot("act-banned", { full: true });
  await page.getByRole("button", { name: "Lift sanction" }).click();
  await page.getByRole("alertdialog").getByRole("button", { name: "Lift sanction" }).click();
  await page.getByText(`Lifted the sanction on ${own.team}`).waitFor();

  await page.getByLabel("Account").fill(own.email);
  await page.getByRole("button", { name: "Ban account", exact: true }).click();
  await page.getByRole("alertdialog").getByRole("button", { name: "Ban account", exact: true }).click();
  await page.getByText("Banned u10").waitFor();
  await s.shot("user-banned", { full: true });
  await page.getByRole("button", { name: "Undo" }).last().click();
  await page.getByText("Undone. Unbanned").waitFor();
  check(s, "write flow");
  await s.close();
}
}

process.exit(failed ? 1 : 0);

/** An account and team of this unit, registered once and remembered under out/. */
async function ownTeam() {
  const file = "out/organise-own.json";
  if (existsSync(file)) {
    // Kept from an earlier run, unless the stack has been wiped since.
    const kept = JSON.parse(readFileSync(file, "utf8"));
    const res = await fetch(`${base}/v1/auth/login`, {
      method: "POST",
      headers: { "Content-Type": "application/json", "X-IBC-CSRF": "1" },
      body: JSON.stringify({ email: kept.email, password: "local-dev-pass" }),
    });
    if (res.ok) return kept;
  }
  const stamp = Date.now().toString(36);
  const email = `u10-console-${stamp}@example.test`;
  const team = `u10-console-${stamp}`;
  const call = async (method, path, json, token) => {
    const res = await fetch(`${base}/v1/${path}`, {
      method,
      headers: { "Content-Type": "application/json", "X-IBC-CSRF": "1", ...(token ? { Authorization: `Bearer ${token}` } : {}) },
      body: JSON.stringify(json),
    });
    const body = await res.json();
    if (!res.ok) throw new Error(`${method} ${path}: ${res.status} ${JSON.stringify(body)}`);
    return body;
  };
  const { session_token } = await call("POST", "auth/register", { email, password: "local-dev-pass", display_name: "u10 console check" });
  await call("POST", "teams", { name: team }, session_token);
  mkdirSync("out", { recursive: true });
  writeFileSync(file, JSON.stringify({ email, team }));
  return { email, team };
}

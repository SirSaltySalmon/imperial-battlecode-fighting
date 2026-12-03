// /scrims as screenshots: the opponent picked by typing, a scrim requested and followed until it finishes, a
// rematch; and, from mocks, a used-up quota, an opponent without a live version and a list that failed.
//
//   SHOTS_BASE=http://127.0.0.1:5206 node web/e2e/scrims.shots.mjs
//
// It signs in as its own account (SHOTS_EMAIL, default u6-sub@example.test, whose team must have a live
// version: run submissions.shots.mjs first), never as a seeded one, because it requests scrims. SHOTS_FLOWS=0
// skips the request and shoots the read-only states only. Exits 1 if a page threw.

import { forEachVariant, open } from "../../tools/shots/shots.mjs";

const base = process.env.SHOTS_BASE ?? "http://127.0.0.1:5206";
const out = process.env.SHOTS_OUT ?? "out/shots/scrims";
const email = process.env.SHOTS_EMAIL ?? "u6-sub@example.test";
const opponent = process.env.SHOTS_OPPONENT ?? "gyro";
const flows = process.env.SHOTS_FLOWS !== "0";
const fx = (name) => `web/test/fixtures/scrims/${name}.json`;
let failed = false;

async function session(variant, mocks = []) {
  const s = await open({ base, as: "none", ...variant, mocks, out });
  const res = await s.context.request.post(`${base}/v1/auth/login`, {
    data: { email, password: process.env.SHOTS_PASSWORD || "local-dev-pass" },
    headers: { "X-IBC-CSRF": "1" },
    failOnStatusCode: false,
  });
  if (!res.ok()) throw new Error(`sign-in as ${email} failed: HTTP ${res.status()} ${await res.text()}`);
  return s;
}

function check(s, label) {
  const p = s.problems({ reset: true });
  for (const e of p.pageErrors) console.log(`  [${label}] page error: ${e}`);
  for (const e of p.consoleErrors) console.log(`  [${label}] console error: ${e}`);
  for (const e of p.failedRequests) console.log(`  [${label}] failed request: ${e}`);
  if (p.pageErrors.length > 0) failed = true;
}

/** Type part of the opponent's name and pick the first match with the keyboard. */
async function pickOpponent(page, text = opponent.slice(0, 3)) {
  const box = page.getByRole("combobox", { name: "Opponent" });
  await box.fill(text);
  await page.getByRole("listbox").waitFor();
  await box.press("Enter");
}

if (flows) {
  const s = await session({ theme: "dark", size: "desktop" });
  const { page } = s;
  try {
  await s.goto("/scrims");
  await s.shot("flow-1-start", { full: true });

  // Submitting without an opponent says what is missing.
  await page.getByRole("button", { name: "Request scrim" }).click();
  await page.getByText("Pick a team from the list.").waitFor();

  await page.getByRole("combobox", { name: "Opponent" }).fill(opponent.slice(0, 2));
  await page.getByRole("listbox").waitFor();
  await s.shot("flow-2-picker");
  await page.getByRole("combobox", { name: "Opponent" }).press("Enter");
  await page.getByLabel("Games").selectOption("1");
  await page.getByRole("button", { name: "Request scrim" }).click();
  await page.getByText("queued.").waitFor();
  await s.shot("flow-3-requested", { full: true });

  // The list polls until the series is done.
  await page.getByText(/playing; this list updates/).waitFor({ state: "detached", timeout: 240_000 });
  await s.shot("flow-4-finished", { full: true });

  await page.getByRole("button", { name: "Rematch" }).first().click();
  await page.getByText("plays the version it fielded in series").waitFor();
  await s.shot("flow-5-rematch", { full: true });

  // Leaving the rematch keeps the opponent, on its live version.
  await page.getByRole("button", { name: "Play their live version" }).click();
  await page.getByText("plays the version it fielded in series").waitFor({ state: "detached" });
  const kept = await page.getByRole("combobox", { name: "Opponent" }).inputValue();
  if (kept === "") throw new Error("leaving the rematch emptied the opponent");
  } catch (e) {
    console.log(`flow stopped; the page as it was: ${await s.shot("flow-stopped", { full: true })}`);
    throw e;
  }
  check(s, "flows");
  await s.close();
}

await forEachVariant({}, async (variant) => {
  const tag = `${variant.theme}.${variant.size}`;
  let s = await session(variant);
  await s.goto("/scrims");
  await s.shot("page", { full: true });
  check(s, `page.${tag}`);
  await s.close();

  s = await session(variant, [fx("quota")]);
  await s.goto("/scrims");
  await pickOpponent(s.page);
  await s.page.getByRole("button", { name: "Request scrim" }).click();
  await s.page.getByText("Daily scrim quota used up").waitFor();
  await s.shot("quota");
  check(s, `quota.${tag}`);
  await s.close();

  if (variant.size === "desktop") {
    s = await session(variant, [fx("opponent-no-live")]);
    await s.goto("/scrims");
    await pickOpponent(s.page);
    await s.page.getByRole("button", { name: "Request scrim" }).click();
    await s.page.getByText("has no live version").waitFor();
    await s.shot("opponent-no-live");
    check(s, `opponent-no-live.${tag}`);
    await s.close();

    s = await session(variant, [fx("load-error")]);
    await s.goto("/scrims");
    await s.shot("load-error", { full: true });
    check(s, `load-error.${tag}`);
    await s.close();
  }
});

process.exit(failed ? 1 : 0);

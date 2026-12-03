// Accounts: /signin, /signup and /device, walked the way a person would, as screenshots.
//
//   node web/e2e/auth.shots.mjs        (SHOTS_BASE: the dev server; IBC_COORDINATOR: the stack behind it)
//
// It registers its own u4-… accounts on the stack (never a wrong password on a seeded account), starts real
// CLI sign-ins with POST /v1/auth/device, and answers the refusals the stack cannot be made to give (a
// rate-limited or banned account) from web/test/fixtures/auth. Exits 1 if a page threw.

import { fileURLToPath } from "node:url";
import { forEachVariant, open } from "../../tools/shots/shots.mjs";

const base = process.env.SHOTS_BASE ?? "http://127.0.0.1:5204";
const out = process.env.SHOTS_OUT ?? "out/shots/auth";
const fixture = (name) => fileURLToPath(new URL(`../test/fixtures/auth/${name}.json`, import.meta.url));
const run = Date.now().toString(36);
const password = "local-dev-pass";
let failed = false;

async function api(path, body) {
  const res = await fetch(`${base}/v1/${path}`, {
    method: "POST",
    headers: { "Content-Type": "application/json", "X-IBC-CSRF": "1" },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const json = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(`${path}: ${res.status} ${JSON.stringify(json)}`);
  return json;
}

function check(s, label) {
  const p = s.problems({ reset: true });
  if (p.pageErrors.length > 0) {
    failed = true;
    console.error(`[${label}] page errors:`, p.pageErrors);
  }
}

await forEachVariant({}, async ({ theme, size }) => {
  const tag = `${theme}-${size}`;
  const email = `u4-${run}-${tag}@example.test`;
  // A 40-character display name: the longest the server takes.
  const name = size === "mobile" ? "Ada Lovelace-Byron of the Analytical Eng" : "Ada";

  // ---- sign up ----
  const s = await open({ base, as: "none", theme, size, out });
  const { page } = s;
  await s.goto("/signup");
  await s.shot("signup");
  await page.getByLabel("Display name", { exact: true }).fill(name);
  await page.getByLabel("Email", { exact: true }).fill("ada-at-example");
  await page.getByLabel("Password", { exact: true }).fill("short");
  await page.keyboard.press("Enter");
  await s.shot("signup-invalid");
  await page.getByLabel("Email", { exact: true }).fill("solo@example.test");
  await page.getByLabel("Password", { exact: true }).fill(password);
  await page.getByRole("button", { name: "Create account" }).click();
  await page.getByText("already exists").waitFor();
  await s.shot("signup-email-taken");
  await page.getByLabel("Email", { exact: true }).fill(email);
  await page.getByRole("button", { name: "Create account" }).click();
  await page.waitForURL("**/team");
  await s.shot("signup-done-team");
  await s.goto("/signin");
  await s.shot("signin-already");
  check(s, `signup ${tag}`);
  await s.close();

  // ---- sign in: errors, the token form, then a real sign-in that goes on to the CLI approval ----
  const a = await open({ base, as: "none", theme, size, out });
  const ap = a.page;
  const cli = await api("auth/device");
  await a.goto(`/device?code=${cli.user_code}`);
  await a.shot("device-signed-out");
  await ap.getByRole("link", { name: "Sign in" }).last().click();
  await ap.waitForURL("**/signin?next=*");
  await ap.getByRole("button", { name: "Sign in", exact: true }).click();
  await a.shot("signin-empty");
  await ap.getByLabel("Email", { exact: true }).fill(email);
  await ap.getByLabel("Password", { exact: true }).fill("not-the-password");
  await ap.getByLabel("Password", { exact: true }).press("Enter");
  await ap.getByText("The email or the password is wrong").waitFor();
  await a.shot("signin-wrong");
  await ap.getByRole("button", { name: "Sign in with a token instead" }).click();
  await ap.getByLabel("Token", { exact: true }).fill("ibt_0000000000000000000000000000000000000000000000000000000000000000");
  await ap.getByRole("button", { name: "Use token" }).click();
  await ap.getByText("does not accept this token").waitFor();
  await a.shot("signin-token-refused", { full: true });
  await ap.getByLabel("Password", { exact: true }).fill(password);
  await ap.getByRole("button", { name: "Sign in", exact: true }).click();
  await ap.waitForURL("**/device?code=*");
  await ap.getByRole("button", { name: "Approve sign-in" }).waitFor();
  await a.shot("device-form");
  await ap.getByRole("button", { name: "Approve sign-in" }).click();
  await ap.getByRole("button", { name: "Approve another code" }).waitFor();
  await a.shot("device-approved");
  // The same code again: approved by this tab already.
  await a.goto(`/device?code=${cli.user_code.toLowerCase().replace("-", "")}`);
  await ap.getByRole("button", { name: "Approve sign-in" }).click();
  await ap.getByText("Already approved").waitFor();
  await a.shot("device-already");
  // A code nobody issued, and one that is not a code at all.
  await a.goto("/device?code=BCDF-GHJK");
  await ap.getByRole("button", { name: "Approve sign-in" }).click();
  await ap.getByText("No sign-in is waiting").waitFor();
  await a.shot("device-unknown");
  await a.goto("/device");
  await ap.getByLabel("Code", { exact: true }).fill("1234");
  await ap.getByLabel("Code", { exact: true }).press("Enter");
  await a.shot("device-bad-format");
  const token = await api("auth/device/token", { device_code: cli.device_code });
  if (!token.token?.startsWith("ibu_")) throw new Error("the approved code gave no user token");
  check(a, `signin+device ${tag}`);
  await a.close();

  // ---- refusals the stack cannot give on demand ----
  for (const [mock, text, shot] of [
    ["login-rate-limited", "Too many failed sign-ins", "signin-rate-limited"],
    ["login-banned", "This account is banned", "signin-banned"],
  ]) {
    const m = await open({ base, as: "none", theme, size, out, mocks: [fixture(mock)] });
    await m.goto("/signin");
    await m.page.getByLabel("Email", { exact: true }).fill(email);
    await m.page.getByLabel("Password", { exact: true }).fill(password);
    await m.page.getByRole("button", { name: "Sign in", exact: true }).click();
    await m.page.getByText(text).waitFor();
    await m.shot(shot);
    check(m, `${shot} ${tag}`);
    await m.close();
  }
});

console.log(`shots in ${out}`);
process.exit(failed ? 1 : 0);

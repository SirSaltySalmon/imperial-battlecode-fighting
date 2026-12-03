// /submissions as screenshots: a team with nothing uploaded, a wrong file refused before sending, a module
// the server rejects, a valid one uploaded without going live, then made live; and, from mocks, a live
// version in grace, one past it, a failed list and the limits from `GET config`.
//
//   SHOTS_BASE=http://127.0.0.1:5206 node web/e2e/submissions.shots.mjs
//
// It signs in as its own account (SHOTS_EMAIL, default u6-sub@example.test, which must own a team), never as a
// seeded one, because it uploads. SHOTS_FLOWS=0 skips the uploads and shoots the read-only states only. Exits
// 1 if a page threw.

import { readFile } from "node:fs/promises";
import { forEachVariant, open } from "../../tools/shots/shots.mjs";

const base = process.env.SHOTS_BASE ?? "http://127.0.0.1:5206";
const out = process.env.SHOTS_OUT ?? "out/shots/submissions";
const email = process.env.SHOTS_EMAIL ?? "u6-sub@example.test";
const flows = process.env.SHOTS_FLOWS !== "0";
const fx = (name) => `web/test/fixtures/submissions/${name}.json`;
let failed = false;

/** A session signed in as the unit's own account. */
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

async function choose(page, name, buffer) {
  await page.getByLabel("Bot module").setInputFiles({ name, mimeType: "application/octet-stream", buffer });
}

if (flows) {
  const s = await session({ theme: "dark", size: "desktop" });
  const { page } = s;
  try {
  await s.goto("/submissions");
  await s.shot("flow-1-start", { full: true });

  // A text file is refused before anything is sent.
  await choose(page, "notes.txt", Buffer.from("not a bot\n"));
  await page.getByRole("button", { name: "Upload version" }).click();
  await page.getByText("is not a .wasm file").waitFor();
  await s.shot("flow-2-wrong-file");

  // A .wasm that is not a module is refused too: it does not start with \0asm.
  await choose(page, "bot.wasm", Buffer.from("<html>404</html>"));
  await page.getByText("is not a WebAssembly module").waitFor();

  // A module the server rejects: the right header, nothing valid after it. The rejected row appears.
  await choose(page, "broken.wasm", Buffer.from([0x00, 0x61, 0x73, 0x6d, 0x01, 0x00, 0x00, 0x00, 0xff, 0x01]));
  await page.getByRole("button", { name: "Upload version" }).click();
  await page.getByText("The module did not validate").waitFor();
  await s.shot("flow-3-rejected", { full: true });

  // A real bot, kept but not made live.
  await choose(page, "ram.wasm", await readFile("fixtures/bots/ram.wasm"));
  await page.getByRole("textbox", { name: /^Note/ }).fill("ram, reference bot");
  await page.getByLabel("Make it live once it validates").uncheck();
  await page.getByRole("button", { name: "Upload version" }).click();
  // The server keeps one row per module: uploading ram again answers with that row, live if it already is.
  await page.getByText(/validated(\. It was not made live\.| and was made live\.)/).waitFor();
  await s.shot("flow-4-uploaded", { full: true });

  // Make it live from the table (on a later run it may be live already).
  const makeLive = page.getByRole("button", { name: "Make live" });
  if ((await makeLive.count()) > 0) await makeLive.first().click();
  await page.getByText("Live and valid").waitFor();
  await s.shot("flow-5-live", { full: true });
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
  await s.goto("/submissions");
  await s.shot("page", { full: true });
  check(s, `page.${tag}`);
  await s.close();

  s = await session(variant, [fx("grace")]);
  await s.goto("/submissions");
  await s.shot("grace", { full: true });
  check(s, `grace.${tag}`);
  await s.close();

  if (variant.size === "desktop") {
    s = await session(variant, [fx("grace"), fx("invalid")]);
    await s.goto("/submissions");
    await s.shot("invalid");
    check(s, `invalid.${tag}`);
    await s.close();

    s = await session(variant, [fx("load-error")]);
    await s.goto("/submissions");
    await s.shot("load-error", { full: true });
    check(s, `load-error.${tag}`);
    await s.close();
  }
});

process.exit(failed ? 1 : 0);

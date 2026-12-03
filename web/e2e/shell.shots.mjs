// The shell and the component kit, as screenshots: the model for every other *.shots.mjs here.
//
//   node web/e2e/shell.shots.mjs            (SHOTS_BASE defaults to the dev server of web/README.md)
//
// It walks the flows a person would, shoots each state in both themes and both sizes, and exits 1 if a page
// threw. Look at the PNGs it prints before calling the work done.

import { forEachVariant, open } from "../../tools/shots/shots.mjs";

const base = process.env.SHOTS_BASE ?? "http://127.0.0.1:5200";
const out = process.env.SHOTS_OUT ?? "out/shots/shell";
let failed = false;

await forEachVariant({}, async ({ theme, size }) => {
  const s = await open({ base, as: "captain", theme, size, out });
  const { page } = s;

  await s.goto("/dev/kit");
  await s.shot("kit", { full: true });

  // Overlays: each opened the way a person opens it.
  await page.getByRole("button", { name: "Open a dialog" }).click();
  await page.getByRole("dialog").waitFor();
  await s.shot("kit-dialog");
  await page.keyboard.press("Escape");

  await page.getByRole("button", { name: "Confirm" }).click();
  await page.getByRole("alertdialog").waitFor();
  await s.shot("kit-confirm");
  await page.getByRole("button", { name: "Cancel" }).click();

  await page.keyboard.press("ControlOrMeta+k");
  await page.getByPlaceholder("Go to a page or a team…").fill("lad");
  await s.shot("palette");
  await page.keyboard.press("Enter");
  await page.waitForURL("**/ladder");

  if (size === "mobile") {
    await page.getByRole("button", { name: "Open navigation" }).click();
    await page.getByRole("dialog", { name: "Navigation" }).waitFor();
    await s.shot("nav-drawer");
    await page.keyboard.press("Escape");
  }

  if (s.problems().pageErrors.length > 0) failed = true;
  await s.close();
});

// Signed out, and an address that does not exist.
const anon = await open({ base, as: "none", theme: "dark", size: "desktop", out });
await anon.goto("/no-such-page");
await anon.shot("not-found");
if (anon.problems().pageErrors.length > 0) failed = true;
await anon.close();

process.exit(failed ? 1 : 0);

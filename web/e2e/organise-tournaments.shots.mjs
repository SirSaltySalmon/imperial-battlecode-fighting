// Running a tournament, as screenshots: create, lock, start, queue, and the live show of a held pairing.
//
//   SHOTS_BASE=http://127.0.0.1:5211 node web/e2e/organise-tournaments.shots.mjs
//
// The shared stack serves neither the tournament contract nor a viewer with live mode, so every /v1 call of
// these pages is answered by test/fixtures/organise-tournaments/mock-api.mjs (nothing is created, locked or
// started on the server). The replays are real: the viewer loads them through the dev server's /viewer
// proxy. The viewer's messages are posted from inside its frame, so the page's origin and source checks run
// for real. Exits 1 if a page threw.

import { forEachVariant, open } from "../../tools/shots/shots.mjs";
import { CREATED, SERIES, SPRING, createState, route, setStage } from "../test/fixtures/organise-tournaments/mock-api.mjs";

const base = process.env.SHOTS_BASE ?? "http://127.0.0.1:5211";
const out = process.env.SHOTS_OUT ?? "out/shots/organise-tournaments";
const only = process.env.SHOTS_ONLY; // e.g. "dark.desktop" while iterating
let failed = false;

const games = [...SERIES.matches].sort((a, b) => a.index - b.index);
const sheet = `/organise/tournaments/${SPRING}`;
const watch = `${sheet}/watch/4`;

/** Post a viewer message from inside the framed viewer, as the viewer itself would. */
async function viewerSays(page, type, game, message) {
  const want = encodeURIComponent(game.replay_url);
  let frame;
  for (let i = 0; i < 50 && !frame; i++) {
    frame = page.frames().find((f) => f.url().includes("/viewer/") && f.url().includes(want));
    if (!frame) await page.waitForTimeout(200);
  }
  if (!frame) throw new Error(`no viewer frame for ${game.replay_url}`);
  await frame.waitForLoadState("load");
  await frame.evaluate(
    ([type, replay, message]) => parent.postMessage({ source: "ibc-viewer", type, replay, message }, location.origin),
    [type, game.replay_url, message],
  );
}

/** A stranger in the same window: a message the page must ignore. */
async function strangerSays(page, game) {
  await page.evaluate((replay) => window.postMessage({ source: "ibc-viewer", type: "ended", replay }, location.origin), game.replay_url);
}

async function playGame(s, i, shotName) {
  await viewerSays(s.page, "ready", games[i]);
  await s.page.getByText(`Playing game ${i + 1} of 3.`).waitFor();
  if (shotName) await s.shot(shotName);
  await viewerSays(s.page, "ended", games[i]);
  await s.page.getByText(`Game ${i + 1} has ended.`).waitFor();
}

async function walkCreate(s) {
  const { page } = s;
  const shot = (name, opts) => s.shot(name, opts);

  // The list, then the create form with each live-rounds choice.
  await s.goto("/organise/tournaments");
  await shot("list");
  await page.getByRole("button", { name: "Create a tournament" }).click();
  await page.getByLabel("Name", { exact: true }).fill("Winter finals, a long name for a tournament that must not break");
  await page.getByRole("button", { name: "Create tournament" }).waitFor();
  for (const [label, name] of [
    ["Play everything automatically", "create-live-0"],
    ["Hold the final", "create-live-1"],
    ["Hold from the semi-finals", "create-live-2"],
    ["Hold from the quarter-finals", "create-live-3"],
  ]) {
    await page.getByLabel(label, { exact: true }).check();
    await shot(name, { full: true });
  }
  await page.getByLabel("Number of live rounds", { exact: true }).fill("5");
  await page.getByLabel("Format", { exact: true }).selectOption("double");
  await shot("create-live-custom-double", { full: true });
  await page.getByLabel("Teams I choose", { exact: true }).check();
  await page.getByLabel("Games per pairing", { exact: true }).fill("4");
  await page.getByRole("button", { name: "Create tournament" }).click();
  await shot("create-errors", { full: true });
  await page.getByLabel("Games per pairing", { exact: true }).fill("3");
  await page.getByLabel("ram", { exact: true }).check();
  await page.getByLabel("gyro", { exact: true }).check();
  await page.getByLabel("Quorum", { exact: true }).check();
  await page.getByRole("button", { name: "Create tournament" }).click();
  await page.waitForURL(`**/organise/tournaments/${CREATED}`);
  await page.getByRole("button", { name: "Lock entrants" }).waitFor();
  await shot("created-draft", { full: true });

}

async function walkLockAndStart(s, state) {
  const { page } = s;
  const shot = (name, opts) => s.shot(name, opts);

  // Spring open: draft, lock, locked, change live rounds, start.
  setStage(state, "draft");
  await s.goto(sheet);
  await shot("draft", { full: true });
  await page.getByRole("button", { name: "Lock entrants" }).click();
  await page.getByRole("alertdialog").waitFor();
  await shot("lock-confirm");
  await page.getByRole("alertdialog").getByRole("button", { name: "Lock entrants" }).click();
  await page.getByRole("button", { name: "Start" }).waitFor();
  await shot("locked", { full: true });
  await page.getByRole("button", { name: "Change live rounds" }).click();
  await page.getByLabel("Hold the final", { exact: true }).check();
  await shot("locked-live-rounds");
  await page.getByRole("button", { name: "Save live rounds" }).click();
  await page.getByText("The final waits for you").waitFor();
  await page.getByRole("button", { name: "Start" }).click();
  await page.getByRole("alertdialog").getByRole("button", { name: "Start" }).click();
  await page.getByRole("button", { name: "Queue games" }).first().waitFor();

}

async function walkRunning(s, state) {
  const { page } = s;
  const shot = (name, opts) => s.shot(name, opts);

  // Running: a refused queue, then a queue that goes through and plays.
  setStage(state, "running");
  await s.goto(sheet);
  await shot("running", { full: true });
  state.queueRefusal = { status: 409, body: { error: "no_patch", message: "no patch is set" } };
  await page.getByRole("button", { name: "Queue games" }).first().click();
  await page.getByText("was not queued").waitFor();
  await shot("queue-refused", { full: true });
  await page.getByRole("button", { name: "Queue games" }).first().click();
  await page.getByText("Playing…").filter({ visible: true }).waitFor();
  await shot("queued-playing", { full: true });
  await page.getByRole("link", { name: "Watch" }).waitFor({ timeout: 15_000 });
  await shot("queued-decided", { full: true });
  await page.getByRole("button", { name: "Reveal without watching" }).click();
  await page.getByRole("alertdialog").waitFor();
  await shot("reveal-without-watching");
  await page.keyboard.press("Escape");

}

async function walkShow(s, state) {
  const { page } = s;
  const shot = (name, opts) => s.shot(name, opts);

  // The show, with "Reveal when playback ends" on.
  await page.evaluate(() => sessionStorage.clear());
  await page.getByRole("link", { name: "Watch" }).click();
  await page.waitForURL(`**${watch}`);
  // The real viewer may say `ready` before this looks: either state will do.
  await page.getByText("Loading game 1…").or(page.getByText("Playing game 1 of 3.")).waitFor();
  await shot("watch-loading");
  await strangerSays(page, games[0]);
  await playGame(s, 0, "watch-game1-playing");
  await page.getByRole("button", { name: "Next game" }).waitFor();
  await shot("watch-game1-ended");
  await page.getByRole("button", { name: "Next game" }).click();
  await playGame(s, 1, "watch-game2-playing");
  await page.reload({ waitUntil: "networkidle" });
  await shot("watch-game2-after-reload");
  await page.getByRole("button", { name: "Next game" }).click();
  await playGame(s, 2);
  await page.getByText("Result is public").waitFor();
  await shot("watch-auto-revealed");

}

async function walkManualReveal(s, state) {
  const { page } = s;
  const shot = (name, opts) => s.shot(name, opts);

  // Again with the switch off, a reveal that fails once, then the manual button.
  setStage(state, "sealed");
  await page.evaluate(() => sessionStorage.clear());
  await s.goto(watch);
  await page.getByLabel("Reveal when playback ends", { exact: true }).click();
  await page.getByRole("button", { name: "Reveal result" }).click();
  await page.getByRole("alertdialog").waitFor();
  await shot("watch-early-reveal-confirm");
  await page.keyboard.press("Escape");
  for (let i = 0; i < 3; i++) {
    await playGame(s, i);
    if (i < 2) await page.getByRole("button", { name: "Next game" }).click();
  }
  await shot("watch-ended-manual");
  state.failReveal = { status: 503, body: { error: "unavailable", message: "the coordinator is shutting down" } };
  await page.getByRole("button", { name: "Reveal result" }).click();
  await page.getByText("The result was not revealed").waitFor();
  await shot("watch-reveal-failed");
  await page.getByRole("button", { name: "Try again" }).click();
  await page.getByText("Result is public").waitFor();
  await shot("watch-manual-revealed");
  await page.evaluate(() => localStorage.removeItem("ibc-watch-auto-reveal"));

}

async function walkEdges(s, state) {
  const { page } = s;
  const shot = (name, opts) => s.shot(name, opts);

  // A viewer that reports an error.
  setStage(state, "sealed");
  await page.evaluate(() => sessionStorage.clear());
  await s.goto(watch);
  await viewerSays(page, "error", games[0], "the replay could not be fetched (HTTP 404)");
  await page.getByText("The viewer could not play this game").waitFor();
  await shot("watch-viewer-error");

  // Opened after the reveal on a screen that never showed it: plain replays.
  setStage(state, "revealed");
  await page.evaluate(() => sessionStorage.clear());
  await s.goto(watch);
  await shot("watch-already-revealed");

  // Not queued yet, and waiting on an earlier round.
  await s.goto(`${sheet}/watch/5`);
  await shot("watch-not-queued");
  await s.goto(`${sheet}/watch/6`);
  await shot("watch-waiting");
}

await forEachVariant({}, async ({ theme, size }) => {
  if (only && only !== `${theme}.${size}`) return;
  const s = await open({ base, as: "organiser", theme, size, out });
  const state = createState();
  await route(s.page, state);
  try {
    await walkCreate(s);
    for (const step of [walkLockAndStart, walkRunning, walkShow, walkManualReveal, walkEdges]) await step(s, state);
  } catch (e) {
    failed = true;
    console.error(`[${theme}.${size}] ${e.stack || e}`);
    await s.shot("failure", { full: true });
  }
  const p = s.problems();
  if (p.pageErrors.length > 0) failed = true;
  if (p.pageErrors.length || p.consoleErrors.length) console.log(`[${theme}.${size}]`, p);
  await s.close();
});

// Not an organiser.
const captain = await open({ base, as: "captain", theme: "light", size: "desktop", out });
await captain.goto(sheet);
await captain.shot("not-organiser");
if (captain.problems().pageErrors.length > 0) failed = true;
await captain.close();

console.log(`shots in ${out}`);
process.exit(failed ? 1 : 0);

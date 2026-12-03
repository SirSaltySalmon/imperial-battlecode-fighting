// Browser check of live mode: nothing tells the result mid-match, seeking past the frontier is refused, the
// result shows at the end, and a framing page hears `ready` and `ended`. Shoots both themes, a desktop and a
// 390px-wide size, and normal mode for comparison.
//
// Needs the viewer's dev server (`npm run dev -- --host 127.0.0.1 --port 5202 --strictPort`) and Playwright
// from tools/shots (`cd tools/shots && npm install`). Copies the test fixtures (and any `.ibcr` given with
// --replay FILE) into public/live-e2e/ (ignored by git). PNGs go to out/live-e2e/ at the repo root.
//
//   node viewer/e2e/live.shots.mjs [--base http://127.0.0.1:5202/] [--replay out/some.ibcr]

import { copyFile, mkdir, writeFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { basename, dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const viewer = resolve(here, "..");
const repo = resolve(viewer, "..");
const { chromium } = createRequire(join(repo, "tools/shots/package.json"))("playwright");

const args = process.argv.slice(2);
const opt = (name, fallback) => {
  const i = args.indexOf(name);
  return i >= 0 ? args[i + 1] : fallback;
};
const BASE = opt("--base", "http://127.0.0.1:5202/");
const OUT = join(repo, "out/live-e2e");
const PUBLIC = join(viewer, "public/live-e2e");

const SIZES = {
  desktop: { viewport: { width: 1280, height: 900 }, deviceScaleFactor: 1 },
  mobile: { viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true },
};

let failures = 0;
let span = null;
function check(ok, what) {
  console.log(`${ok ? "ok  " : "FAIL"} ${what}`);
  if (!ok) failures++;
}

async function setup() {
  await mkdir(OUT, { recursive: true });
  await mkdir(PUBLIC, { recursive: true });
  const replays = [];
  for (const name of ["ko.ibcr", "random-vs-random.ibcr"]) {
    await copyFile(join(viewer, "test/fixtures", name), join(PUBLIC, name));
    replays.push(name);
  }
  const extra = opt("--replay", null);
  if (extra) {
    await copyFile(resolve(extra), join(PUBLIC, basename(extra)));
    replays.push(basename(extra));
  }
  // The framing page: iframes the viewer and records what it posts.
  await writeFile(
    join(PUBLIC, "frame.html"),
    `<!doctype html><meta charset="utf-8"><title>frame</title>
<body style="margin:0"><iframe id="v" style="width:100%;height:96vh;border:0"></iframe>
<script>
  window.msgs = [];
  addEventListener("message", (e) => { if (e.origin === location.origin) window.msgs.push(e.data); });
  document.getElementById("v").src = "../" + location.search;
</script>`,
  );
  return replays;
}

const url = (replay, extra = "") => `${BASE}?replay=${encodeURIComponent(`live-e2e/${replay}`)}${extra}`;
const positionText = (page) => page.locator(".controls .position").innerText();
const turnOf = (text) => Number(/Turn (\d+)/.exec(text)?.[1] ?? NaN);

async function open(browser, theme, size, address) {
  const context = await browser.newContext({ ...SIZES[size], colorScheme: theme, reducedMotion: "reduce" });
  const page = await context.newPage();
  const errors = [];
  page.on("pageerror", (e) => errors.push(String(e)));
  page.on("console", (m) => m.type() === "error" && errors.push(m.text()));
  await page.goto(address);
  await page.locator(".viewer").waitFor({ timeout: 20000 });
  return { context, page, errors };
}

/** The number of turns of a replay, read from normal mode at its end. */
async function turnCount(browser, replay) {
  const { context, page } = await open(browser, "light", "desktop", url(replay));
  await page.keyboard.press("End");
  const text = await positionText(page);
  await context.close();
  return Number(/End \((\d+) turns\)/.exec(text)?.[1]);
}

async function pause(page) {
  if ((await page.locator(".controls .play").innerText()) === "Pause") await page.locator(".controls .play").click();
}

async function liveRun(browser, replay, theme, size, total) {
  const tag = `${replay} ${theme} ${size}`;
  const { context, page, errors } = await open(browser, theme, size, url(replay, `&live=1&theme=${theme}`));
  check((await page.locator(".top select, .top button").count()) === 0, `${tag}: no replay menu or file picker`);

  // (a) Mid-match: let it play a little, pause, and look for anything that tells the end.
  await page.waitForFunction(() => /Turn ([3-9]|\d\d)/.test(document.querySelector(".controls .position")?.textContent ?? ""), null, {
    timeout: 20000,
  });
  await pause(page);
  const text = await page.locator("body").innerText();
  check(!/\bwins\b|\bdraw\b|turn limit|double K\.O\.|Final HP/.test(text), `${tag}: mid-match text names no result`);
  check(!new RegExp(`/\\s*${total - 1}\\b|${total} turns`).test(text), `${tag}: mid-match text has no turn total (${total})`);
  check(!/End \(/.test(text), `${tag}: position is not the end`);
  check((await page.locator(".markers .m-ko").count()) === 0, `${tag}: no K.O. marker`);
  check((await page.locator(".stats .sealed").count()) === 1, `${tag}: Match panel sealed`);
  check(!/K\.O\./.test(await page.locator(".turnlog tbody").innerText()), `${tag}: turn log has no K.O. row`);
  check(!(await page.title()).match(/wins|draw/), `${tag}: title names no result`);
  const max = Number(await page.locator(".scrubber input").getAttribute("max"));
  // The bar spans the turn limit: the same for every match, whatever its length.
  span ??= max;
  check(max >= total && max === span, `${tag}: scrubber spans the turn limit (${max}), not the match (${total})`);
  await page.screenshot({ path: join(OUT, `live-mid.${replay}.${theme}.${size}.png`) });

  // (b) Seeking past the frontier is refused: the range, the End key and a drag to the far end.
  const before = turnOf(await positionText(page));
  await page.locator(".scrubber input").fill(String(max));
  const afterFill = turnOf(await positionText(page));
  await page.keyboard.press("End");
  const afterEnd = turnOf(await positionText(page));
  const box = await page.locator(".scrubber input").boundingBox();
  await page.mouse.move(box.x + 4, box.y + box.height / 2);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width - 2, box.y + box.height / 2, { steps: 8 });
  await page.mouse.up();
  const afterDrag = turnOf(await positionText(page));
  const value = Number(await page.locator(".scrubber input").inputValue());
  check(
    afterFill <= before && afterEnd <= before && afterDrag <= before && value <= before,
    `${tag}: seek past the frontier refused (at ${before}; fill ${afterFill}, End ${afterEnd}, drag ${afterDrag}, value ${value})`,
  );
  check((await page.locator(".markers .m-ko").count()) === 0, `${tag}: still no K.O. marker after seeking`);
  // Back is allowed.
  await page.keyboard.press("Home");
  check(turnOf(await positionText(page)) === 0, `${tag}: seeking back to the start allowed`);
  await page.keyboard.press("End");
  check(turnOf(await positionText(page)) === before, `${tag}: End returns to the frontier`);

  // (c) Play to the end at the top speed: the result shows.
  await page.locator(".controls .speed select").selectOption("8");
  await page.locator(".controls .play").click();
  await page.locator(".stats .result").waitFor({ timeout: 60000 });
  const end = await page.locator("body").innerText();
  check(/\bwins\b|\bdraw\b/.test(end), `${tag}: result shown at the end`);
  check((await page.locator(".turnlog tbody tr").count()) === total, `${tag}: every turn has a row at the end`);
  await page.locator(".controls .play", { hasText: "Replay" }).waitFor({ timeout: 20000 });
  await page.screenshot({ path: join(OUT, `live-end.${replay}.${theme}.${size}.png`) });
  check(errors.length === 0, `${tag}: no page errors ${errors.join(" | ")}`);
  await context.close();
}

async function normalRun(browser, replay, theme, size) {
  const tag = `${replay} normal ${theme} ${size}`;
  const { context, page, errors } = await open(browser, theme, size, url(replay, `&theme=${theme}`));
  await pause(page);
  check((await page.locator(".stats .result").count()) === 1, `${tag}: result shown from the start`);
  check(/\//.test(await positionText(page)), `${tag}: position has the total`);
  check((await page.locator(".top button", { hasText: "Open replay" }).count()) === 1, `${tag}: file picker there`);
  await page.screenshot({ path: join(OUT, `normal.${replay}.${theme}.${size}.png`) });
  await page.screenshot({ path: join(OUT, `normal-full.${replay}.${theme}.${size}.png`), fullPage: true });
  check(errors.length === 0, `${tag}: no page errors ${errors.join(" | ")}`);
  await context.close();
}

/** (d) The messages a framing page hears. */
async function framed(browser, replay) {
  const context = await browser.newContext(SIZES.desktop);
  const page = await context.newPage();
  const value = `live-e2e/${replay}`;
  await page.goto(`${BASE}live-e2e/frame.html?replay=${encodeURIComponent(value)}&live=1`);
  await page.waitForFunction(() => window.msgs.some((m) => m.type === "ready"), null, { timeout: 20000 });
  const frame = page.frameLocator("#v");
  check((await page.evaluate(() => window.msgs.some((m) => m.type === "ended"))) === false, `frame ${replay}: no ended before the end`);
  await frame.locator(".controls .speed select").selectOption("8");
  await page.waitForFunction(() => window.msgs.some((m) => m.type === "ended"), null, { timeout: 60000 });
  // Seek back and play to the end again: ended is sent once.
  await frame.locator(".controls button", { hasText: "|<" }).click();
  await frame.locator(".controls .play").click();
  await frame.locator(".controls .play", { hasText: "Replay" }).waitFor({ timeout: 60000 });
  const msgs = await page.evaluate(() => window.msgs);
  console.log(`     messages: ${JSON.stringify(msgs)}`);
  check(
    JSON.stringify(msgs) ===
      JSON.stringify([
        { source: "ibc-viewer", type: "ready", replay: value },
        { source: "ibc-viewer", type: "ended", replay: value },
      ]),
    `frame ${replay}: exactly ready then ended, with replay "${value}"`,
  );
  await page.screenshot({ path: join(OUT, `frame.${replay}.png`) });

  const missing = "live-e2e/missing.ibcr";
  await page.goto(`${BASE}live-e2e/frame.html?replay=${encodeURIComponent(missing)}&live=1`);
  await page.waitForFunction(() => window.msgs.length > 0, null, { timeout: 20000 });
  const err = await page.evaluate(() => window.msgs);
  console.log(`     messages: ${JSON.stringify(err)}`);
  check(err.length === 1 && err[0].type === "error" && err[0].replay === missing && !!err[0].message, `frame: error for a missing replay`);
  await context.close();
}

const replays = await setup();
const browser = await chromium.launch();
try {
  for (const replay of replays) {
    const total = await turnCount(browser, replay);
    console.log(`${replay}: ${total} turns`);
    for (const theme of ["light", "dark"]) {
      for (const size of ["desktop", "mobile"]) {
        await liveRun(browser, replay, theme, size, total);
        if (replay === replays[0]) await normalRun(browser, replay, theme, size);
      }
    }
    await framed(browser, replay);
  }
} finally {
  await browser.close();
}
console.log(failures ? `${failures} check(s) failed` : "all checks passed");
process.exit(failures ? 1 : 0);

// A live final, for real: an organiser runs a four-team bracket whose every pairing is held, watching each one
// in the viewer's live mode and revealing it, while a member of the public keeps the bracket open.
//
//   node web/e2e/live-final.shots.mjs        (SHOTS_BASE defaults to the stack, http://127.0.0.1:18101)
//
// No mocks: it creates, locks and starts a tournament on the server, plays every game in the real viewer to
// its real `ended`, and resumes ranked play at the end. Everything is done through the pages; the server is
// asked directly only to wait where a person would wait, and once for the series id step 8 needs. Playback
// takes real time (a few minutes at the fastest speed). Exits 1 on a page error or a failed assertion.

import { chromium } from "../../tools/shots/node_modules/playwright/index.mjs";
import { open } from "../../tools/shots/shots.mjs";

const base = process.env.SHOTS_BASE ?? "http://127.0.0.1:18101";
const out = process.env.SHOTS_OUT ?? "out/shots/live-final";
const GAME_MS = 240_000; // one game at 8x, with room for a slow machine
const PLAY_MS = 300_000; // three games on the workers

const browser = await chromium.launch();
const sessions = [];
let failed = false;
const say = (...a) => console.log(`[${new Date().toISOString().slice(11, 19)}]`, ...a);

function check(ok, what) {
  if (ok) return say(`ok: ${what}`);
  failed = true;
  console.error(`FAIL: ${what}`);
}

async function session(as, opts = {}) {
  const s = await open({ base, as, out, browser, theme: "dark", size: "desktop", ...opts });
  s.name = `${as}.${opts.theme ?? "dark"}.${opts.size ?? "desktop"}`;
  sessions.push(s);
  return s;
}

/** A score in text: "2–1", "1½–½", "0-0". */
const SCORE = /\d½?\s*[–-]\s*\d½?|½\s*[–-]/;

/** The main column's text, without the sidebar and context bar. */
const mainText = (s) => s.page.locator("main").innerText();

/** The games-won cells of a pairing's box on the public bracket: [] while it has no public result. */
async function boxGames(s, a, b) {
  const box = s.page.locator("main div.rounded-sm.border").filter({ hasText: a }).filter({ hasText: b }).last();
  const lines = (await box.innerText()).split("\n").map((l) => l.trim()).filter(Boolean);
  // A seat reads "seed, name[, games won]": a number not followed by a name is a games cell.
  return lines.filter((l, i) => /^[\d.½]+$/.test(l) && lines[i + 1] !== a && lines[i + 1] !== b);
}

/** The organiser view through the browser's own session: used only to wait and to read a series id. */
async function serverView(s, id) {
  return s.page.evaluate(async (id) => (await fetch(`/v1/tournaments/${id}`)).json(), id);
}

async function waitServer(s, id, test, what, timeout = PLAY_MS) {
  const until = Date.now() + timeout;
  for (;;) {
    const t = await serverView(s, id);
    if (test(t)) return t;
    if (Date.now() > until) throw new Error(`timed out waiting for ${what}`);
    await s.page.waitForTimeout(2000);
  }
}

const pairingOf = (t, idx) => t.rounds.flatMap((r) => r.pairings).find((p) => p.idx === idx);

/** The viewer framed on the watch page, once it shows a replay. */
async function viewerFrame(s) {
  const iframe = s.page.locator("iframe[src*='/viewer/']");
  await iframe.waitFor({ timeout: 30_000 });
  const src = await iframe.getAttribute("src");
  return { src, frame: iframe.contentFrame() };
}

/** Scoreboard points: "ram 1, gyro 0" → 1. */
async function shownScore(s) {
  const label = await s.page.getByRole("group").filter({ hasText: /–/ }).first().getAttribute("aria-label");
  return [...label.matchAll(/ (\d+(?:\.5)?)(?:,|$)/g)].reduce((n, m) => n + Number(m[1]), 0);
}

/** Plays game n (1-based) of the pairing on the watch page to its real end. */
async function playGame(org, n, { shootMid, label }) {
  const { src, frame } = await viewerFrame(org);
  check(/[?&]live=1(&|$)/.test(src), `${label} game ${n}: the viewer frame is in live mode (${src})`);
  check(/[?&]theme=dark(&|$)/.test(src), `${label} game ${n}: the viewer frame gets the site's theme`);
  await org.page.getByText(`Playing game ${n} of 3.`).waitFor({ timeout: 60_000 });
  await frame.locator("label.speed select").selectOption("8");
  await org.page.waitForTimeout(1200);
  // Mid-game: nothing gives the game or the series away.
  const page = await mainText(org);
  const viewer = await frame.locator(".panel.stats").innerText();
  const ended = await org.page.getByText(`Game ${n} has ended.`).isVisible();
  if (!ended) {
    check(!/Result is public|\bwon\b/.test(page), `${label} game ${n} mid-game: the watch page shows no result`);
    check((await shownScore(org)) === n - 1, `${label} game ${n} mid-game: the score counts only the ${n - 1} ended game(s)`);
    check(!/Final HP|wins|after \d+ turns/.test(viewer) && (await frame.locator(".panel.stats .result, .panel.stats table").count()) === 0, `${label} game ${n} mid-game: the viewer's panels show no result`);
    check(/appear when the match ends/.test(viewer), `${label} game ${n} mid-game: the viewer's Match panel is sealed`);
    check(!/\d+ \/ \d+|End \(\d+ turns\)/.test(await frame.locator(".controls").innerText()), `${label} game ${n} mid-game: the viewer does not show the match length`);
  } else say(`${label} game ${n} ended before the mid-game check`);
  if (shootMid) await org.shot(shootMid);
  await org.page.getByText(`Game ${n} has ended.`).waitFor({ timeout: GAME_MS });
  const viewerAfter = await frame.locator(".panel.stats").innerText();
  check(/after \d+ turns/.test(viewerAfter), `${label} game ${n} ended: the viewer now shows the result`);
  check((await shownScore(org)) === n, `${label} game ${n} ended: the score counts it`);
}

async function playPairing(org, label, shots = {}) {
  for (let n = 1; n <= 3; n++) {
    await playGame(org, n, { label, shootMid: shots[n] });
    if (shots[`end${n}`]) await org.shot(shots[`end${n}`]);
    if (n < 3) await org.page.getByRole("button", { name: "Next game" }).click();
  }
}

/** The run sheet row of a held pairing, by its two team names. */
function row(org, a, b) {
  return org.page.getByRole("row").filter({ hasText: a }).filter({ hasText: b });
}

/** Light and mobile shots of the same moment, each in a session of its own. */
async function variants(moment, routes) {
  for (const [theme, size] of [
    ["light", "desktop"],
    ["dark", "mobile"],
    ["light", "mobile"],
  ]) {
    for (const [as, route, name, waitText] of routes) {
      const s = await open({ base, as, out, browser, theme, size });
      try {
        await s.goto(route);
        if (waitText) await s.page.getByText(waitText).filter({ visible: true }).first().waitFor({ timeout: 60_000 });
        await s.page.waitForTimeout(800);
        await s.shot(`${moment}-${name}`, { full: name !== "watch" });
      } finally {
        const p = s.problems();
        if (p.pageErrors.length) {
          failed = true;
          console.error(`page errors in ${moment}-${name}.${theme}.${size}`, p.pageErrors);
        }
        // Leave before anything autoplayed in this session can matter.
        await s.close();
      }
    }
  }
}

const org = await session("organiser");
const pub = await session("none", { motion: true });
const cap = await session("captain");
let id;

try {
  // 1. Create, lock, start.
  await org.goto("/organise/tournaments");
  // With no tournament yet, the page opens on the form.
  const create = org.page.getByRole("button", { name: "Create a tournament" });
  if ((await create.count()) > 0) await create.click();
  const name = `Live final ${new Date().toISOString().slice(11, 16)}`;
  await org.page.getByLabel("Name", { exact: true }).fill(name);
  await org.page.getByLabel("Format", { exact: true }).selectOption("single");
  await org.page.getByLabel("How many teams from the top of the ladder").fill("4");
  await org.page.getByLabel("Games per pairing", { exact: true }).fill("3");
  await org.page.getByLabel("Hold from the semi-finals", { exact: true }).check();
  await org.shot("1-create", { full: true });
  await org.page.getByRole("button", { name: "Create tournament" }).click();
  await org.page.waitForURL(/\/organise\/tournaments\/tn[0-9a-f]+$/);
  id = org.page.url().split("/").pop();
  say(`created ${name} (${id})`);
  await org.page.getByRole("button", { name: "Lock entrants" }).click();
  await org.page.getByRole("alertdialog").getByRole("button", { name: "Lock entrants" }).click();
  await org.page.getByRole("button", { name: "Start", exact: true }).waitFor();
  await org.shot("1-locked", { full: true });
  await org.page.getByRole("button", { name: "Start", exact: true }).click();
  await org.page.getByRole("alertdialog").getByRole("button", { name: "Start" }).click();
  await org.page.getByRole("button", { name: "Queue games" }).first().waitFor();
  await org.page.waitForTimeout(500);
  await org.shot("1-started", { full: true });

  const t0 = await serverView(org, id);
  const semis = t0.rounds.find((r) => r.name === "Semi-finals").pairings;
  const final = t0.rounds.find((r) => r.name === "Final").pairings[0];
  check(semis.length === 2 && semis.every((p) => p.held && p.state === "ready"), "both semi-finals are held and ready");
  check(final.held && final.state === "waiting", "the final is held and waiting");
  const [s1, s2] = semis;
  say(`semi-finals: ${s1.a_name} v ${s1.b_name}, ${s2.a_name} v ${s2.b_name}`);

  // 2. Public: held rounds marked, no results.
  await pub.goto(`/tournaments/${id}`);
  await pub.page.getByText(s1.a_name).first().waitFor();
  await pub.shot("2-public-started", { full: true });
  let text = await mainText(pub);
  check((text.match(/Up next/g) ?? []).length >= 2, "public bracket marks both held semi-finals (Up next)");
  check(!SCORE.test(text.replace(/\d{4}-\d{2}-\d{2}/g, "")) && !/won the tournament/.test(text), "public bracket shows no result");

  // 3. Queue the first semi-final; wait until it can be watched.
  await org.page.getByRole("button", { name: "Queue games" }).first().click();
  await row(org, s1.a_name, s1.b_name).getByText("Playing…").filter({ visible: true }).waitFor({ timeout: 30_000 });
  await org.shot("3-queued-playing", { full: true });
  await row(org, s1.a_name, s1.b_name).getByRole("link", { name: "Watch" }).waitFor({ timeout: PLAY_MS });
  await org.shot("3-decided-sealed", { full: true });
  await pub.page.getByText("Sealed").first().waitFor({ timeout: 15_000 });
  await pub.shot("3-public-sealed", { full: true });
  text = await mainText(pub);
  check((await boxGames(pub, s1.a_name, s1.b_name)).length === 0 && !/\bwon\b/.test(text), "public bracket: sealed semi-final shows no score");

  // 8. While it is sealed: the captain (Quorum) opens its series.
  const sealedSeries = pairingOf(await serverView(org, id), s1.idx).series_id;
  await cap.goto(`/series/${sealedSeries}`);
  await cap.page.waitForTimeout(800);
  await cap.shot("8-captain-sealed-series", { full: true });
  const capText = await mainText(cap);
  check(!SCORE.test(capText) && !/\bwon\b/i.test(capText), "captain: the sealed series shows no result");
  say(`captain on /series/${sealedSeries}: ${capText.replace(/\s+/g, " ").slice(0, 200)}`);

  // Light and mobile, one moment: sealed and decided, before anyone watched.
  await variants("3", [
    ["organiser", `/organise/tournaments/${id}`, "runsheet", "Sealed"],
    ["none", `/tournaments/${id}`, "public", "Sealed"],
    ["organiser", `/organise/tournaments/${id}/watch/${s1.idx}`, "watch", "Playing game 1 of 3."],
  ]);

  // 4 and 5. Watch the first semi-final with "Reveal when playback ends" on; the reveal happens on its own.
  await row(org, s1.a_name, s1.b_name).getByRole("link", { name: "Watch" }).click();
  await org.page.waitForURL(`**/watch/${s1.idx}`);
  check(await org.page.getByLabel("Reveal when playback ends").isChecked(), "Reveal when playback ends is on by default");
  await org.shot("4-watch-loading");
  await playPairing(org, "semi 1", { 1: "4-game1-mid", end1: "4-game1-ended", 2: "4-game2-mid", 3: "4-game3-mid" });
  await pub.shot("5-public-before-reveal", { full: true });
  await org.page.getByText("Result is public").waitFor({ timeout: 30_000 });
  await org.shot("5-watch-auto-revealed");
  // The public bracket, never reloaded, picks the result up within its polling interval.
  const t5 = await serverView(org, id);
  const r1 = pairingOf(t5, s1.idx);
  const w1 = r1.winner === r1.a ? r1.a_name : r1.b_name;
  await pub.page.waitForFunction(
    ([a, b]) => {
      const t = document.querySelector("main").innerText;
      return /\d½?\s*[–-]\s*\d/.test(t.split(a)[1] ?? "") || t.includes("Series");
    },
    [s1.a_name, s1.b_name],
    { timeout: 15_000 },
  );
  await pub.shot("5-public-revealing", { full: true });
  await pub.page.waitForTimeout(2500);
  await pub.shot("5-public-revealed", { full: true });
  text = await mainText(pub);
  check((await boxGames(pub, s1.a_name, s1.b_name)).length === 2, `public bracket shows the revealed semi-final (${w1} won ${r1.games_won}; box shows ${await boxGames(pub, s1.a_name, s1.b_name)})`);

  // 6. Second semi-final: switch off, watch, nothing revealed, then the button.
  await org.page.getByRole("link", { name: "Back to the run sheet" }).click();
  await row(org, s2.a_name, s2.b_name).getByRole("button", { name: "Queue games" }).click();
  await row(org, s2.a_name, s2.b_name).getByRole("link", { name: "Watch" }).waitFor({ timeout: PLAY_MS });
  await org.shot("6-runsheet-second-sealed", { full: true });
  await row(org, s2.a_name, s2.b_name).getByRole("link", { name: "Watch" }).click();
  await org.page.waitForURL(`**/watch/${s2.idx}`);
  await org.page.getByLabel("Reveal when playback ends").click();
  check(!(await org.page.getByLabel("Reveal when playback ends").isChecked()), "the switch is off");
  await playPairing(org, "semi 2", {});
  await org.page.waitForTimeout(6000); // longer than the public page's polling interval
  check(!(await org.page.getByText("Result is public").isVisible()), "switch off: nothing revealed after the last game");
  await org.shot("6-watch-ended-manual");
  check(pairingOf(await serverView(org, id), s2.idx).state === "sealed", "switch off: the server still has it sealed");
  text = await mainText(pub);
  check((await boxGames(pub, s2.a_name, s2.b_name)).length === 0, "switch off: public bracket still sealed");
  await pub.shot("6-public-still-sealed", { full: true });
  await org.page.getByRole("button", { name: "Reveal result" }).click();
  await org.page.getByText("Result is public").waitFor({ timeout: 30_000 });
  await org.shot("6-watch-manual-revealed");

  // 7. The final: queue, watch with the switch on again, reveal; the tournament finishes.
  const nextUp = org.page.getByRole("link", { name: /^Final,/ });
  if (await nextUp.isVisible()) await nextUp.click();
  else await org.page.getByRole("link", { name: "Back to the run sheet" }).click();
  await org.page.waitForTimeout(800);
  await org.shot("7-final-not-queued", { full: true });
  await org.page.getByRole("button", { name: "Queue games" }).click();
  await waitServer(org, id, (t) => pairingOf(t, final.idx).decided === true, "the final to be decided");
  await org.page.getByText("Playing game 1 of 3.").or(org.page.getByRole("link", { name: "Watch" })).first().waitFor({ timeout: 30_000 });
  if (await org.page.getByRole("link", { name: "Watch" }).isVisible()) await org.page.getByRole("link", { name: "Watch" }).click();
  await org.page.getByLabel("Reveal when playback ends").click();
  check(await org.page.getByLabel("Reveal when playback ends").isChecked(), "the switch is on again for the final");
  await playPairing(org, "final", { 2: "7-final-game2-mid" });
  await org.page.getByText("Result is public").waitFor({ timeout: 30_000 });
  await org.shot("7-watch-final-revealed");
  const tf = await waitServer(org, id, (t) => t.status === "finished", "the tournament to finish", 30_000);
  const champion = tf.entrants.find((e) => e.team_id === tf.winner)?.name;
  await pub.page.getByText("won the tournament").waitFor({ timeout: 15_000 });
  await pub.page.waitForTimeout(2500);
  await pub.shot("7-public-finished", { full: true });
  text = (await pub.page.locator("body").innerText()).replace(/\s+/g, " ");
  check(text.includes(`${champion} won the tournament`), `public page states the champion (${champion})`);

  await org.page.getByRole("link", { name: "Back to the run sheet" }).click();
  await org.page.getByText("Won by").waitFor();
  await org.shot("7-runsheet-finished", { full: true });
  const bar = () => org.page.locator("header, [role=banner]").first().innerText();
  say(`context bar before resuming: ${(await bar()).replace(/\s+/g, " ")}`);
  const resume = org.page.getByRole("button", { name: "Resume ranked play" });
  check(await resume.isVisible(), "the finished run sheet offers Resume ranked play");
  if (await resume.isVisible()) {
    await resume.click();
    await org.page.getByText("Ranked play is running.").waitFor({ timeout: 15_000 });
  }
  await org.page.waitForTimeout(1500);
  await org.shot("7-runsheet-resumed", { full: true });
  check(!(await org.page.getByText(/Ranked paused/).isVisible()), "context bar no longer says ranked play is paused");

  await variants("7", [
    ["organiser", `/organise/tournaments/${id}`, "runsheet", "Won by"],
    ["none", `/tournaments/${id}`, "public", "won the tournament"],
  ]);
} catch (e) {
  failed = true;
  console.error(e.stack || e);
  for (const s of sessions) await s.shot(`failure-${s.name}`, { full: true }).catch(() => undefined);
}

for (const s of sessions) {
  const p = s.problems();
  if (p.pageErrors.length) failed = true;
  if (p.pageErrors.length || p.consoleErrors.length || p.failedRequests.length) console.log(`[${s.name}]`, JSON.stringify(p, null, 1));
  await s.close();
}
await browser.close();
console.log(`tournament ${id}; shots in ${out}`);
process.exit(failed ? 1 : 0);

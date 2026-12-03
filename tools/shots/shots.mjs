#!/usr/bin/env node
// Screenshots of the website, signed in as a role, in each theme and size, optionally against mocked API
// responses. A CLI (see --help) and a library: open(), forEachVariant(), ROLES, SIZES. See README.md.
import { chromium } from "playwright";
import { mkdir, readFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const HELP = `Usage: node tools/shots/shots.mjs --base URL [options] ROUTE...

Opens BASE+ROUTE for each route x theme x size and writes OUT/<slug>.<theme>.<size>.png
(slug from the route: "/" -> home, "/teams/abc" -> teams-abc, "/#/ladder" -> ladder).

  --base URL          site to shoot, e.g. http://127.0.0.1:5201 (required)
  --as ROLE           none|solo|captain|mate|organiser (default none): sign in first
  --out DIR           where the PNGs go (default out/shots)
  --themes LIST       comma-separated, from dark,light (default dark,light)
  --sizes LIST        comma-separated, from desktop,mobile (default desktop,mobile)
  --mock FILE.json    answer matching API requests from FILE (repeatable; later files win)
  --full              full-page screenshot instead of the viewport
  --wait-for CSS      after network idle, also wait for this selector
  --motion            do not emulate prefers-reduced-motion (animations stay on)
  -h, --help          this text

Sign-in passwords come from SHOTS_PASSWORD (default local-dev-pass). Prints each PNG written, then any
console errors, page errors and failed (>=400) /v1 responses. Exits 1 if any page threw an uncaught error.`;

/** The accounts tools/webstack*.sh seeds, by role. `none` browses signed out. */
export const ROLES = {
  none: null,
  solo: "solo@example.test",
  captain: "captain@example.test",
  mate: "mate@example.test",
  organiser: "admin@example.test",
};

export const SIZES = {
  desktop: { viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1, isMobile: false, hasTouch: false },
  mobile: { viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true },
};
const THEMES = ["dark", "light"];

/** "/teams/abc" -> "teams-abc", "/" -> "home", "/#/ladder?x=1" -> "ladder-x-1". */
export function slug(route) {
  const s = route.replace(/[^A-Za-z0-9]+/g, "-").replace(/^-+|-+$/g, "");
  return s || "home";
}

/** Read mock files into a Map of "METHOD /v1/path" -> { status, body, headers }. */
export async function loadMocks(files = []) {
  const mocks = new Map();
  for (const file of files) {
    const json = JSON.parse(await readFile(file, "utf8"));
    for (const [key, value] of Object.entries(json)) {
      const m = /^([A-Z]+) (\/\S*)$/.exec(key);
      if (!m) throw new Error(`${file}: mock key "${key}" is not "METHOD /path"`);
      if (typeof value !== "object" || value === null || !("body" in value))
        throw new Error(`${file}: mock "${key}" needs { status?, body, headers? }`);
      mocks.set(`${m[1]} ${m[2]}`, value);
    }
  }
  return mocks;
}

async function signIn(context, base, role) {
  if (!(role in ROLES)) throw new Error(`unknown role "${role}" (one of ${Object.keys(ROLES).join(", ")})`);
  const email = ROLES[role];
  if (!email) return;
  const password = process.env.SHOTS_PASSWORD || "local-dev-pass";
  const res = await context.request.post(`${base}/v1/auth/login`, {
    data: { email, password },
    headers: { "X-IBC-CSRF": "1" },
    failOnStatusCode: false,
  });
  if (!res.ok()) throw new Error(`sign-in as ${role} (${email}) failed: HTTP ${res.status()} ${await res.text()}`);
}

/**
 * Open a browser page for one variant. Options: base (required), as, theme ("dark"|"light"), size
 * ("desktop"|"mobile"), mocks (file paths), out (directory), motion (bool), browser (a Playwright Browser to
 * share; otherwise one is launched and closed with the session).
 */
export async function open(opts) {
  const { as = "none", theme = "dark", size = "desktop", mocks = [], out = "out/shots", motion = false } = opts;
  const base = String(opts.base || "").replace(/\/+$/, "");
  if (!base) throw new Error("open: base is required");
  if (!SIZES[size]) throw new Error(`unknown size "${size}" (desktop or mobile)`);
  if (!THEMES.includes(theme)) throw new Error(`unknown theme "${theme}" (dark or light)`);
  const mockMap = await loadMocks(mocks);
  const browser = opts.browser || (await chromium.launch());
  const context = await browser.newContext({
    ...SIZES[size],
    colorScheme: theme,
    reducedMotion: motion ? "no-preference" : "reduce",
  });
  await context.addInitScript((t) => {
    try {
      localStorage.setItem("ibc-theme", t);
    } catch {}
  }, theme);
  if (mockMap.size) {
    await context.route("**/v1/**", async (route) => {
      const req = route.request();
      const mock = mockMap.get(`${req.method()} ${new URL(req.url()).pathname}`);
      if (!mock) return route.fallback();
      await route.fulfill({
        status: mock.status ?? 200,
        headers: { "content-type": "application/json", ...(mock.headers || {}) },
        body: typeof mock.body === "string" ? mock.body : JSON.stringify(mock.body),
      });
    });
  }
  try {
    await signIn(context, base, as);
  } catch (e) {
    await context.close();
    if (!opts.browser) await browser.close();
    throw e;
  }
  const page = await context.newPage();
  let found = { consoleErrors: [], pageErrors: [], failedRequests: [] };
  page.on("console", (m) => m.type() === "error" && found.consoleErrors.push(m.text()));
  page.on("pageerror", (e) => found.pageErrors.push(String(e.stack || e)));
  page.on("response", (r) => {
    const u = new URL(r.url());
    if (r.status() >= 400 && u.pathname.startsWith("/v1/"))
      found.failedRequests.push(`${r.request().method()} ${u.pathname}${u.search} -> ${r.status()}`);
  });
  return {
    page,
    context,
    variant: { theme, size },
    /** Navigate to base+route and wait for network idle (and waitFor, a CSS selector, if given). */
    async goto(route, { waitFor } = {}) {
      await page.goto(base + route, { waitUntil: "networkidle" });
      if (waitFor) await page.waitForSelector(waitFor);
    },
    /** Write <out>/<name>.<theme>.<size>.png and return its path. */
    async shot(name, { full = false } = {}) {
      await mkdir(out, { recursive: true });
      const path = join(out, `${name}.${theme}.${size}.png`);
      await page.screenshot({ path, fullPage: full, animations: motion ? "allow" : "disabled" });
      return path;
    },
    /** What went wrong since the session opened (or since the last { reset: true }). */
    problems({ reset = false } = {}) {
      const p = found;
      if (reset) found = { consoleErrors: [], pageErrors: [], failedRequests: [] };
      return p;
    },
    async close() {
      await context.close();
      if (!opts.browser) await browser.close();
    },
  };
}

/** Call fn({ theme, size }) for every theme x size, in order. */
export async function forEachVariant({ themes = THEMES, sizes = Object.keys(SIZES) } = {}, fn) {
  for (const theme of themes) for (const size of sizes) await fn({ theme, size });
}

function parseArgs(argv) {
  const a = { as: "none", out: "out/shots", themes: THEMES, sizes: Object.keys(SIZES), mocks: [], routes: [] };
  const list = (v) => v.split(",").map((s) => s.trim()).filter(Boolean);
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    const value = () => {
      if (i + 1 >= argv.length) throw new Error(`${arg} needs a value`);
      return argv[++i];
    };
    if (arg === "-h" || arg === "--help") a.help = true;
    else if (arg === "--base") a.base = value();
    else if (arg === "--as") a.as = value();
    else if (arg === "--out") a.out = value();
    else if (arg === "--themes") a.themes = list(value());
    else if (arg === "--sizes") a.sizes = list(value());
    else if (arg === "--mock") a.mocks.push(value());
    else if (arg === "--full") a.full = true;
    else if (arg === "--wait-for") a.waitFor = value();
    else if (arg === "--motion") a.motion = true;
    else if (arg.startsWith("-")) throw new Error(`unknown option ${arg} (see --help)`);
    else a.routes.push(arg);
  }
  return a;
}

function report(label, p) {
  for (const [kind, items] of [["console error", p.consoleErrors], ["page error", p.pageErrors], ["failed request", p.failedRequests]])
    for (const item of items) console.log(`  ${label} ${kind}: ${item}`);
}

async function main() {
  const a = parseArgs(process.argv.slice(2));
  if (a.help) return console.log(HELP), 0;
  if (!a.base) throw new Error("--base is required (see --help)");
  if (!a.routes.length) throw new Error("give at least one route, e.g. / (see --help)");
  const browser = await chromium.launch();
  let shots = 0, pageErrors = 0, otherProblems = 0;
  try {
    await forEachVariant({ themes: a.themes, sizes: a.sizes }, async (variant) => {
      const s = await open({ ...a, ...variant, browser });
      try {
        for (const route of a.routes) {
          await s.goto(route, { waitFor: a.waitFor });
          const path = await s.shot(slug(route), { full: a.full });
          console.log(path);
          shots++;
          const p = s.problems({ reset: true });
          report(`[${slug(route)}.${variant.theme}.${variant.size}]`, p);
          pageErrors += p.pageErrors.length;
          otherProblems += p.consoleErrors.length + p.failedRequests.length;
        }
      } finally {
        await s.close();
      }
    });
  } finally {
    await browser.close();
  }
  console.log(`shots: ${shots} written, ${pageErrors} uncaught page errors, ${otherProblems} console errors or failed requests`);
  return pageErrors ? 1 : 0;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().then(
    (code) => process.exit(code),
    (e) => {
      console.error(`shots: ${e.message}`);
      process.exit(2);
    },
  );
}

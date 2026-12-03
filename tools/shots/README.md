# tools/shots

Screenshots of the website, for agents and people looking at pages before calling UI work done. It opens
pages in headless Chromium, signed in as one of the local stack's accounts, in each theme (dark, light) and
size (desktop, mobile), optionally with some API responses replaced by fixtures, and writes PNGs. It also
reports what went wrong on the page: console errors, uncaught exceptions and failed `/v1` requests.

Screenshots go under `out/` (ignored by git), never into the repo.

## Install

Node 20 or later. Once per checkout:

```
cd tools/shots
npm install
npx playwright install chromium
```

`node_modules/` is ignored by the root `.gitignore`; Chromium lands in Playwright's own cache.

## CLI

```
node tools/shots/shots.mjs --base http://127.0.0.1:5201 --as captain --out out/shots/ladder \
  [--themes dark,light] [--sizes desktop,mobile] [--mock fixture.json]... [--full] [--wait-for "css"] \
  [--motion] /ladder /teams/abc
```

For each route, theme and size it opens `<base><route>`, waits for network idle (and for `--wait-for`, a CSS
selector, if given) and writes `<out>/<slug>.<theme>.<size>.png`. The slug comes from the route: `/` is
`home`, `/teams/abc` is `teams-abc`, `/#/ladder` is `ladder`.

| Option | Default | Meaning |
|---|---|---|
| `--base URL` | (required) | the site: the Vite dev server, or the stack at `http://127.0.0.1:18101` |
| `--as ROLE` | `none` | sign in first as a role (below) |
| `--out DIR` | `out/shots` | where the PNGs go |
| `--themes` | `dark,light` | sets `localStorage["ibc-theme"]` before any script runs, and emulates `prefers-color-scheme` |
| `--sizes` | `desktop,mobile` | desktop 1440x900 at 1x; mobile 390x844 at 2x, touch |
| `--mock FILE` | none | answer API requests from a fixture file (below); repeatable, later files win |
| `--full` | off | the whole page rather than the viewport |
| `--motion` | off | by default `prefers-reduced-motion: reduce` is emulated and animations are stopped, so shots are stable |

It prints each PNG path, then the problems seen on that page, then a summary line. The exit code is 1 if any
page threw an uncaught error, 2 on a usage error or a failed sign-in, 0 otherwise. A 401 from `/v1/me` while
signed out is normal and is listed like any other failed request.

## Roles

`--as` signs in by calling `POST <base>/v1/auth/login` from the browser context, so the session cookie is
in the browser before the first page loads. The accounts are those `tools/webstack.sh` and
`tools/webstack_full.sh` seed:

| Role | Account | What it is |
|---|---|---|
| `none` | | signed out |
| `solo` | `solo@example.test` | signed in, no team |
| `captain` | `captain@example.test` | owner of team "Quorum", which has a live submission |
| `mate` | `mate@example.test` | member of Quorum |
| `organiser` | `admin@example.test` | an organiser (in `IBC_ADMIN_EMAILS`), no team |

The password is `SHOTS_PASSWORD`, default `local-dev-pass`. A failed sign-in stops the run with the server's
message.

## Mocks

A mock file is a JSON object from `"METHOD /v1/path"` (the exact path, no query string) to a response:

```json
{
  "GET /v1/ladder": { "status": 200, "body": [] },
  "GET /v1/tournaments/tn0000000000000001": { "status": 200, "body": { "id": "tn0000000000000001" } },
  "POST /v1/teams": { "status": 409, "body": { "error": "conflict", "message": "name taken" }, "headers": { "x-test": "1" } }
}
```

`status` defaults to 200 and the content type to `application/json`; a string `body` is sent as is. Requests
that match no key go to the server. This shoots a page against responses the running server does not give
yet: `web/test/fixtures/tournaments/` holds such files for the tournament pages. Sign-in itself never goes
through mocks.

## Library

The same file exports `open`, `forEachVariant`, `ROLES`, `SIZES`, `slug` and `loadMocks`, for flows that click
before shooting:

```js
import { open, forEachVariant } from "../tools/shots/shots.mjs";

await forEachVariant({ themes: ["dark", "light"], sizes: ["desktop"] }, async (variant) => {
  const s = await open({ base: "http://127.0.0.1:5201", as: "captain", ...variant, out: "out/shots/upload" });
  await s.goto("/submissions");                 // waits for network idle; { waitFor: "css" } optional
  await s.page.getByRole("button", { name: "Upload" }).click();   // s.page is the Playwright Page
  await s.shot("upload-dialog");                // out/shots/upload/upload-dialog.dark.desktop.png; { full: true }
  console.log(s.problems());                    // { consoleErrors, pageErrors, failedRequests }
  await s.close();
});
```

`open` takes `base`, `as`, `theme`, `size`, `mocks` (file paths), `out`, `motion`, and `browser` (a Playwright
`Browser` to share between sessions; otherwise each session launches and closes its own). `problems()`
accumulates over the session; `problems({ reset: true })` returns them and starts afresh.

# Web platform

The human-facing site over the coordinator's `/v1` API: accounts, teams, submissions, the ladder, matches
with the replay viewer framed in the page, scrims, tournaments and the organisers' pages. React, built with
Vite. How it looks, moves and speaks is decided in `docs/DESIGN.md`; read that before changing a page.

## Build and test

```
cd web
npm ci
npm test          # vitest: API client, formatting helpers, token contrast, components
npm run build     # type-checks and writes dist/
```

## Development

```
IBC_COORDINATOR=http://127.0.0.1:18101 npm run dev -- --host 127.0.0.1 --port 5200 --strictPort
```

The dev server proxies `/v1` and `/viewer` to that coordinator (`tools/webstack_full.sh` starts one with
teams, matches and the accounts below). Pass `--host 127.0.0.1`: without it Vite listens on IPv6 `localhost`
only and the screenshot tool cannot reach it. `/dev/kit` (dev server only) shows every shared component in
every state.

| Account | Is |
|---|---|
| `solo@example.test` | signed in, no team |
| `captain@example.test` | owner of team Quorum, which has a live version |
| `mate@example.test` | member of Quorum |
| `admin@example.test` | an organiser, no team |

The password of all four is `local-dev-pass`.

## How it is put together

```
src/
  main.tsx        providers: query client, session, motion, tooltips, router
  styles/app.css  the design tokens (Tailwind 4 @theme) and base styles
  lib/            no components: api.ts (typed client and contract types), session.ts, app-context.tsx
                  (useApi, useSession), queries.ts (shared queries and their keys), format.ts (pure text
                  helpers), motion.ts (motion tokens), cn.ts
  ui/             the shared components, imported from "@/ui"
  app/            the shell: sidebar, context bar, command palette, guards, fallbacks, the route table
  routes/<area>/  one folder per area; routes.tsx exports its RouteObject[]
test/             vitest; fixtures/ holds API responses in the contract
e2e/              <area>.shots.mjs: flows walked in a real browser, as screenshots
```

- **Stack.** React 19, React Router 7 (data router, real paths), TanStack Query 5 for server state, Tailwind 4,
  Motion (`motion/react-m` under `LazyMotion`), Radix primitives with our own styling, cmdk, lucide icons,
  sonner toasts. `@` is `src`.
- **API.** `useApi()` gives the client. Cookie session (`credentials: "same-origin"`) with `X-IBC-CSRF: 1` on
  every write, or a bearer token pasted on the sign-in page (kept for the tab). Errors are `ApiError` with
  the server's code, message and the retry time of a 429. A call the client has no method for goes through
  `api.request`; contract types belong in `lib/api.ts`.
- **Session.** `useSession()` gives `{ session, loading, refresh, useToken, signOut }`. `session.via` is
  `"none"` when signed out; `session.team` is null without a team; `session.isAdmin` marks an organiser.
- **Server state** is TanStack Query: `useQuery` with a key from `keys` (add to it for data several areas
  read), `useMutation` that invalidates what it changed. No request in an effect, no server data copied into
  `useState`.
- **Client state** that should survive a reload or be shared goes in the URL (`useSearchParams`).
- **Guards.** A page that needs a session, a team or an organiser wraps itself in `RequireSignIn`,
  `RequireTeam` or `RequireOrganiser` from `@/app/guards`; they explain what is missing and link to it.
- **Every page** renders one `<Page title … crumbs …>`, which sets the browser title and the breadcrumbs.
- **Text** from the server is rendered as text. Server-supplied links pass through `safeUrl`.

## Addresses

Fixed: the sidebar, the palette, the CLI (`/device?code=…`) and other areas link to them.

| Path | Area folder |
|---|---|
| `/` | `home` |
| `/signin`, `/signup`, `/device` | `auth` |
| `/team` | `team` |
| `/submissions` | `submissions` |
| `/scrims` | `scrims` |
| `/ladder`, `/teams/:id` | `ladder` |
| `/matches`, `/matches/:id`, `/series/:id` | `matches` |
| `/tournaments`, `/tournaments/:id` | `tournaments` |
| `/organise`, `/organise/*` | `organise` |
| `/organise/tournaments`, `/organise/tournaments/:id`, `/organise/tournaments/:id/watch/:idx` | `organise-tournaments` |

The coordinator answers `/v1/…`, `/viewer/…`, `/assets/…`, `/metrics` and `/healthz` itself, and treats a
last path segment with a file extension as a file, so no page may use those. Route by id, never by a name.

## Adding or changing a page

1. Work inside the area's folder. Declare routes in its `routes.tsx`; load each page lazily
   (`{ path: "ladder", lazy: () => import("./Ladder") }`, the module exporting `Component`).
2. Build from `@/ui` and the tokens. A component only this area needs lives in this folder; it moves to
   `src/ui` when a second area needs it. A colour, size, radius or duration that is not a token is a bug.
3. Give the page all its states: loading (skeleton of the final size), empty, error (`ErrorNotice` with
   retry), full. Each section loads and fails on its own.
4. Put pure logic (grouping, text) in a function with a vitest test; a component test opts into the DOM with
   `// @vitest-environment jsdom` on its first line.
5. Write `e2e/<area>.shots.mjs` (copy `e2e/shell.shots.mjs`): sign in as the right account, walk the flows a
   person would, shoot each state. Run it, open the PNGs, and go through the review checklist in
   `docs/DESIGN.md`.

## Screenshots

`tools/shots` (see its README) drives headless Chromium: signs in as one of the accounts, opens pages in both
themes and at desktop and mobile sizes, can answer chosen `/v1` requests from a fixture file, and reports
console errors and failed requests.

```
cd tools/shots && npm install && npx playwright install chromium     # once
SHOTS_BASE=http://127.0.0.1:5200 node web/e2e/shell.shots.mjs        # PNGs under out/shots/shell
```

`test/fixtures/tournaments/` holds the tournament responses of the API contract in every state, as mock files
for that tool and as data for tests.

## Served by the coordinator

`ibc-coordinator` serves the built files itself, so a deployment is one binary plus two folders:

| Path | Files | Setting |
|---|---|---|
| `/` | `web/dist` | `IBC_WEB_DIR` / `--web-dir` |
| `/viewer/` | `viewer/dist` (see `viewer/README.md`) | `IBC_VIEWER_DIR` / `--viewer-dir` |
| `/v1/...` | the API | |

Without a setting the coordinator looks for `web/dist` (or `web/`) beside its binary, then `web/dist` under the
working directory; the same for `viewer`. A folder counts only if it holds an `index.html`. With neither found
it serves the API alone and says so at start.

Rules of the static serving (`platform/coordinator/src/api/static_files.rs`):

- Paths are percent-decoded per segment; `.`, `..`, separators, drive prefixes and NUL are refused, so nothing
  outside the two folders is reachable.
- `assets/*` (Vite's content-hashed files) are cached for a year as immutable; everything else is `no-cache`.
- Content types by extension, including `application/wasm` for the viewer's engine build.
- A web path with no file extension that names no file (`/device`, `/teams/x`) gets `index.html`, because the
  pages route on the client. Missing files with an extension are 404, and the viewer has no such fallback.
- An unknown `/v1/...` path is the API's JSON 404 with `"error": "no_route"`, never a page.

The viewer is framed as `/viewer/?replay=<encoded replay URL>` (`viewerUrl` in `lib/format.ts`; same origin, so
no CORS); `&live=1` is its live mode, which hides a game's result until playback reaches it.

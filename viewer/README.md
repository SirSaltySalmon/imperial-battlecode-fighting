# Duel replay viewer

A static page (Vite, React, TypeScript) that opens a `.ibcr` replay, re-simulates it with the engine built
for the browser (`game/engine-wasm`), and shows the fight turn by turn with the data of the match: stats,
a turn log, and each bot's log lines and fuel.

The art is a placeholder on purpose: robots are boxes with labels. The code is split so that real art,
animation and custom robot avatars can replace the placeholder without touching how replays are read or
how turns are timed.

## Build and run

```
npm ci
npm test
IBC_ENGINE_WASM=path/to/ibc_engine_wasm.wasm npm run build    # writes dist/
ibc view out/run/replay.ibcr                                   # serves dist/ on localhost
ibc view --replays out                                         # adds a menu of every replay under out/
```

`npm run build` first copies the engine into `public/engine/<engine version>.wasm` (`scripts/copy-engine.mjs`).
It takes the wasm from `IBC_ENGINE_WASM`, else from the cargo release build under `$CARGO_TARGET_DIR`
(default `../target`): `cargo build -p ibc-engine-wasm --release --target wasm32-unknown-unknown`. Engine
builds already in `public/engine` are kept, so one deployment can open replays of several engine versions;
each replay is opened with the build its header names.

`npm run dev` serves the page with live reload. Asset URLs are relative, so `dist/` works at `/` (`ibc view`),
at `/viewer/` (the coordinator) and anywhere else.

A replay is opened from `?replay=<url>` (absolute, or relative to the page), by dropping a file on the page,
with the *Open replay* button, or from the folder menu when `ibc view --replays DIR` serves
`replays/index.json`.

## Live mode

`?replay=<url>&live=1` opens a replay for a streamed final: nothing on the page tells how the match ends
before playback gets there. The page that frames the viewer chooses the replay and reveals the result when
the viewer says the match has ended. Live mode only hides what the engine produced; it decides nothing.

- Playback keeps a **frontier**, the furthest time watched. The playhead moves freely between the start and
  the frontier (scrubber, Left, Home, Shift+Left/Right, End, clicking a turn) and never past it. Only playing
  forward moves the frontier on, and *Turn >* (Right) may move it on by one turn. `>|` and End go to the
  frontier. Once the match has been watched to its end, seeking is free.
- Only turns fully watched (`settledTurns`: turns whose outcome is on screen) have a turn-log row and a marker
  on the scrubber. The scrubber spans the ruleset's `max_turns`, so its length does not tell when the match
  ends; the part not watched yet is hatched. The position reads "Turn 12", never "12 / 37".
- The Match panel names the bots and the replay only; the result and the statistics appear once the
  frontier reaches the last turn's outcome (`ended`).
- The source URL, the replay folder menu, the *Open replay* button and dropping a file are not there.
  Autoplay is as outside live mode.

When framed (`window.parent !== window`), a live viewer posts messages to its parent with
`window.parent.postMessage(msg, location.origin)`, so the framing page must be on the same origin:

```ts
{ source: "ibc-viewer", type: "ready" | "ended" | "error", replay: string | null, message?: string }
```

| `type` | When |
|---|---|
| `ready` | The replay is loaded and simulated, and can be played. |
| `ended` | Once, when the frontier first reaches the last turn's outcome. Seeking back afterwards does not send it again. |
| `error` | The replay could not be fetched, read or simulated, or no `?replay=` was given; `message` says why. |

`replay` is the value of the `?replay=` parameter as given (decoded), or null. Outside live mode nothing is
posted. The viewer calls nothing but the replay URL it was given.

## Theme

The panels take the website's tokens (`docs/DESIGN.md`): its colour roles, IBM Plex Sans and Mono (from
Fontsource, as on the site), its radii, hairlines and motion, Ember for robot 0 and Tide for robot 1. The page
follows the system's light or dark setting; `?theme=light` or `?theme=dark` overrides it, so a framing page
can pass its own. The stage keeps its placeholder look until it gets real art.

## Structure

The layers depend only downward: `app` uses everything, `stage` and `panels` use `timeline` and `data`,
`timeline` uses `data`, and `data` uses nothing. `data` and `timeline` have no React in them.

| Path | What it does |
|---|---|
| `src/data/types.ts` | The engine's JSON as types: frame, turn, summary, rules (mirror `game/engine/src/report.rs`), header |
| `src/data/ibcr.ts` | Reads the replay header without the engine, to know which engine build to load |
| `src/data/engine.ts` | Loads the engine wasm and reads frames, header, summary, rules and records out of it |
| `src/data/replay.ts` | The loaded match (`Replay`) every other layer reads; fetching replay bytes |
| `src/data/codes.ts` | Action ids and outcome bits decoded with the names the rules JSON carries |
| `src/data/records.ts` | Bot logs and fuel per turn |
| `src/data/library.ts` | The `ibc view --replays` folder listing |
| `src/timeline/classify.ts` | Names the exchange of a turn (`move`, `whiff`, `hit`, `trade`, `block`, `feint_break`, `counter`, `charged_win`, plus K.O. and reboot) from the outcome flags |
| `src/timeline/timing.ts` | Every duration of playback, in one object |
| `src/timeline/timeline.ts` | Lays turns out as phases on one time axis; locating a time, stepping |
| `src/timeline/pose.ts` | What each robot shows at a time: tile, picked action, phase, reactions, bars |
| `src/stage/` | The arena: `Stage`, the one `Robot` component, `Hud` (bars), `motion.ts` (animation), `avatars.ts`, `drawings.tsx` |
| `src/panels/` | Controls and scrubber, match stats, turn log, bot logs and fuel |
| `src/app/` | Loading, playback (`usePlayback`), keyboard, layout; `live.ts` reads the URL options and shapes the live messages |
| `test/` | Vitest tests of the data and timeline layers, against hand-built turns and recorded replays |
| `e2e/live.shots.mjs` | Browser check of live mode and both themes (Playwright from `tools/shots`) |

The viewer never decides an outcome. Everything it shows comes from the engine's frames: the actions, the
outcome flags, damage, and tiles before and after. If something cannot be shown from those, the field
belongs in `report.rs`, not in a rule written again in TypeScript.

## A turn on screen

Each turn becomes a short run of phases (`timeline.ts`):

- `startup`: the picked actions are announced, and robots step if they moved. Always present.
- `hitstop`: a held freeze when the actions met and one beat the other or both connected (`trade`, `block`,
  `feint_break`, `counter`, `charged_win`).
- `resolve`: damage, knockback and advance land, the bars change.
- `recover`: the result stays up; longer after a K.O. or a reboot.

Moves and idling are quick; a plain hit or a whiff is longer; a clash has a longer startup and the hit stop.
Stepping and the scrubber land on a turn's `recover`, where its outcome is fully on screen.

### Changing the timing

All durations are in `src/timeline/timing.ts`: one `PhaseDurations` per kind of turn, `koHold` and
`rebootHold`, and the playback speeds. A `hitstop` of 0 removes that phase. Nothing else holds a duration.

## Avatars and art

A robot is drawn by `Robot` (`src/stage/Robot.tsx`) for any avatar. `Robot` positions it, applies the motion
and writes the action label and reactions; the look comes from the avatar.

- **An avatar** (`src/stage/avatars.ts`) is data: `{ name, bodyColor, accentColor, parts, drawing }`.
  `DEFAULT_AVATARS` holds one per side. To add a look, add an avatar; to choose avatars per bot, pass a
  different pair to `Stage` from `src/app/Viewer.tsx`.
- **A drawing** (`src/stage/drawings.tsx`) is a component that receives `{ avatar, pose }` and draws one
  robot facing right; the stage mirrors it for the right side. Register it in `DRAWINGS` and name it in an
  avatar's `drawing`. The placeholder writes its pose on its body. Sprites or an SVG rig replace it here, and
  nothing else changes.
- **Motion** (`src/stage/motion.ts`) turns a robot's phase, action, role and reactions into a `pose`
  (`ready`, `step`, `windup`, `strike`, `feint`, `guard`, `stagger`, `rebooting`, `down`) and offsets (lunge,
  lift, shake, flash). Punchier animation goes here; it knows nothing about drawing.

## Keys

Space plays and pauses, Left and Right step a turn (Shift: 10 turns), Home and End jump to the start and
the end, `-` and `+` change speed.

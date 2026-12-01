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
| `src/app/` | Loading, playback (`usePlayback`), keyboard, layout |
| `test/` | Vitest tests of the data and timeline layers, against hand-built turns and recorded replays |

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

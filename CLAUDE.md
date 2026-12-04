# Working in this repo

A Battlecode-style competition platform and its game, Duel: a deterministic 1v1 fighting game between two
robots, played by bots, built for a contest of an hour or two. Read `docs/RULES.md` (the game), `docs/ABI.md`
(what bots see) and `docs/JOBS.md` (how matches are dispatched) before changing anything in those areas.
Use words as `docs/GLOSSARY.md` defines them; `docs/generated/` is written by `cargo xtask docs` (never by hand).

## Layout

Three directories of crates. `platform/` serves any bot game and names none; `game/` is Duel; `apps/` (and
`xtask`) bind the two. A platform crate depends on platform crates only, tests included: `cargo xtask deps`
fails otherwise, and `tools/platform_only.sh` builds and tests `platform/` alone. The game reaches the
platform through `ibc_game::Game` (`platform/game`); `docs/FORKING.md` says how to put another game there.

| Path | What it is |
|---|---|
| `platform/game` | The seam: the `Game` and `Rules` traits, `GameInfo`, bot limits, state hashes |
| `platform/testgame` | The smallest game behind the seam, which the platform's own tests play |
| `platform/replay` | Replay and summary formats, replay verification |
| `platform/runner` | Wasmtime host: fuel, suspend/resume, WASI shim |
| `platform/{coordinator,worker,rating}` | The online side: job queue and ladder (a library), match worker, ratings |
| `game/abi` | The bot ABI: actions, outcome flags, records, fuel prices. Until the first release it changes freely, with the three SDKs, the reference bots and `docs/ABI.md` in the same change; from then on, additive changes only, and only on purpose |
| `game/engine` | The game. `resolve.rs` is the rules of a turn, `lib.rs` the match state and host calls, `game.rs` the seam, `rules.rs` the ruleset, `report.rs` the JSON for viewers and tools |
| `game/engine-wasm` | The engine built for the browser, which the viewer uses to re-simulate replays |
| `game/sim` | Native harness: bots linked as Rust, no wasmtime. Use it for fast iteration |
| `game/cli` | The CLI's game module (not a crate): `apps/cli` compiles it in |
| `apps/cli` | The `ibc` binary |
| `apps/coordinator` | The `ibc-coordinator` binary (package `ibc-server`) |
| `sdk/`, `bots/`, `rules/`, `viewer/` | SDKs (Rust, C++, Python), reference bots, the ruleset, the replay viewer |

## Hard rules

- **Determinism.** In `game/engine`: integers only, no `f32`/`f64`, no `HashMap` iteration, no `usize` in
state or output, no clocks, no I/O, no randomness. A match is a pure function of (engine version, ruleset,
bots, seed); the seed reaches bots only, as their random numbers. If two runs differ, that is a bug, not noise.
- **One turn, one function.** Everything that decides a turn is in `game/engine/src/resolve.rs`, in the order
`docs/RULES.md` gives. Both robots are treated the same: a rule that reads differently for robot 0 and robot 1
is a bug.
- **Rules are data.** A tunable number goes in `rules/duel.toml`, not in code. Changing a rule changes the
ruleset hash, which is expected; say so in the PR.
- **Every state field is hashed.** If you add state that affects simulation, add it to `Match::state_hashes`,
or replays will verify when they should not.
- **The viewer shows, the engine decides.** The viewer draws frames the engine produced (`report.rs`); it never
recomputes an outcome. Avatars and animation are cosmetic and never enter simulation state.
- **Running cost matters.** Bot fuel dominates match cost, then storage. Do not store what can be recomputed
from a replay, and keep always-on services to one binary.

## How to check your work

```
cargo test -p ibc-engine                                   # the rules
cargo run -p ibc-sim --release -- league --seeds 20        # native league, seconds
ibc build bots/random && ibc build bots/idle
ibc run bots/random bots/idle --seed 1 -o out/e2e
ibc replay verify out/e2e/replay.ibcr                      # re-simulates and compares state hashes
```

Run the same match twice and compare the replay files: they must be byte-identical.

## Several agents on one machine

Builds are bounded by RAM before cores; a saturated machine makes every command slow, not just cargo. Read
`docs/parallel.md` before fanning work out. In short:

- **Check with the cheapest thing that proves the change.** `cargo check -p <crate>`, then `cargo test -p <crate>`
for the crate you touched, then `ibc-sim` for match behaviour. Only work in `platform/runner`, `apps/cli`,
`game/cli`, the services or the SDKs needs `ibc run` or a release `ibc`.
- **Workers do not run the whole-tree checks.** `cargo xtask check`, `cargo test --workspace`, `cargo xtask docs`
and the end-to-end match run once, by whoever integrates the branches.
- **Shared work is done once and handed over.** The base commit's binaries are built by the orchestrator and
passed to workers as paths (`IBC_BIN`). They are deterministic, so every worker would compute the same thing.
- **Every worker gets** its own `CARGO_TARGET_DIR`, `RUSTC_WRAPPER=sccache`, and a `CARGO_BUILD_JOBS` that keeps
the machine's total within its memory.
- **Wait for background jobs to notify.** No `until ...; do sleep` loops, and no foreground waits on a build.
- **Clean up when a worker's branch lands.** Each worker target directory is 4 to 8 GB and Cargo never deletes
one, so whoever integrates a branch deletes its `CARGO_TARGET_DIR` (`D:\ibc-targets\<name>`) and removes its
worktree (`git worktree remove`) once the branch is merged or dropped. Keep the branch and `D:\sccache`.
Before ending a fan-out, `git worktree list` should show only the worktrees still in use, and
`D:\ibc-targets` should hold only the targets of branches that are still open.

## Changing the game

- **Look up the known method first.** Most problems here have names (simultaneous-move games, mixed
strategies, rating systems). Implement the published approach rather than inventing one.
- **Build general systems, not patches.** One movement path, one combat table, one energy rule. A special case
for one action is a smell.
- **One change at a time.** Stack two balance changes and you cannot tell which one moved the numbers.
- **Know the noise.** Games are deterministic, so vary seeds, opponents and sides. Report a win rate with its
sample size and interval; do not act on differences inside it.
- **Bad bot results might be a bot bug.** Read the replay and the logs before dropping an idea.
- **Delete what lost.** No dead switches and no commented-out code; git is the archive.
- **Nothing is in production yet.** The game has never been released, so there is no old version to stay
compatible with. Break formats, APIs, schemas and stored data freely, and do not write readers, fallbacks or
migrations for older versions. If you find one, remove it.
- **Write down what you measured.** A balance change comes with the league table before and after.

## Conventions

- Rust stable, `cargo fmt`, no new `unsafe` outside `game/abi`, `platform/runner`, `game/engine-wasm` (its C
exports) and the SDK's import layer.
- Keep files under about 800 lines and functions under about 80; split by the decision the code makes.
- Text files are LF, except `.cmd` batch files, which are CRLF because cmd needs it (`.gitattributes`). Rules are hashed from their parsed content, not their bytes.
- Match output goes under `out/` (ignored), never the repo root.

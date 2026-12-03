# TODO

What is left to do for this repository: a short contest of Duel on the Imperial Battlecode platform. Each
item says what is missing, where it lives, and what "done" looks like. Sections are in the order the
contest needs them.

## 1. What the contest still needs

- [ ] **Art and animation for the viewer.** The viewer (`viewer/`) draws the engine's frames with
  stand-in shapes. It needs robot art, and animations for each outcome: a step, a blocked move, a strike
  that lands, is blocked or whiffs, a failed block, knockback, an advance, a reboot, a KO. Done when every
  outcome flag of a frame has a visible animation. The viewer only shows frames; it never decides an
  outcome (`CLAUDE.md`).
- [ ] **Robot avatar customisation.** A team chooses how its robot looks (colours, parts), from the site.
  Needs a field on the team (`platform/coordinator`, `docs/api/auth.md`), a page in `web/`, and the viewer
  reading it by team. Cosmetic only: an avatar never enters simulation state, a replay or a hash. Nothing is
  started.
- [ ] **Contest-day operations** ([CONTEST.md](CONTEST.md)):
  - Accounts: emails are not verified, so the organisers must register the `IBC_ADMIN_EMAILS` accounts
    before the site is public; login throttling is per email only (per-IP limits go in the reverse proxy).
  - A submission deadline the server enforces: today the tournament lock is the freeze. A switch that
    refuses uploads (or `live` changes) after a time would make the deadline exact.
  - The final tournament exists (`docs/api/tournaments.md`) but every step is called by hand. Run one on a
    test deployment with mapless games before the event.
  - Ladder cadence for an hour: `CONTEST.md` suggests a 60 s ranked interval. Measure queue length and
    worker load with a full field before the event.
- [ ] **Balance follow-ups.** Tune `rules/duel.toml` against the reference bots, one change at a time, with
  the league table before and after (`CLAUDE.md`, "Changing the game"). Check: no action dominates (the
  best mix of the triangle uses every action), draws and turn-limit endings are rare, side A and side B win
  equally often over seeds, and charged actions are worth their cost.
- [ ] **Full CPython as an alternative to pocketpy.** Python bots run on pocketpy inside the bot's wasm. For
  participants who want the standard library: stock CPython on WASI, a Wizer snapshot taken after importing
  the bot's modules (so start-up costs no fuel), and the host API through a statically linked extension
  module or a file descriptor the WASI shim implements. It needs its own `[[language]]` row; that
  multiplier is the main running-cost lever, so choose it deliberately.
- [ ] **One `act` input per call.** Every accepted `act` is recorded (`game/engine/src/lib.rs`), so a bot
  that calls it in a loop grows its replay by one input per call, bounded only by fuel. Record only the
  last action of a turn, or cap calls per turn. Changes replay bytes, so it is a patch.
- [ ] **Mapless by default.** The coordinator defaults to `IBC_SCENARIOS=required`, which Duel cannot play.
  Make Duel's binding start mapless without the flag (`apps/coordinator`), or refuse to start with
  `required`.
- [ ] **Map remnants in the CLI.** `ibc maps pull`, `ibc run --map` and the `MAP_EXT` of `game/cli` exist
  for games with maps. Keep them as platform features or hide them for a mapless game; either way,
  `ibc init --help` should not mention maps.
- [ ] **Serve `docs/generated/llm.md` from the platform** as a download for participants' AI agents.

## 2. Engine and runner

- [ ] **The `unsafe` in the fuel logic.** `platform/runner/src/vm.rs` reaches the store through a raw
  pointer to re-arm a suspended bot's fuel each turn; no safe Wasmtime API can do it. The SAFETY argument
  names the Wasmtime behaviours relied on, and `platform/runner/src/vm/tests.rs` pins them. Ask upstream
  for an out-of-fuel callback with store access, then drop the `unsafe`.
- [ ] **The native sim has no memory cap.** A bot over `memory_bytes` fails only on wasm (`game/sim`).
- [ ] **`ibc_runner::run_driven` is about 190 lines.** Split it by the decision each part makes.
- [ ] **Real numbers for the `[[language]]` rows,** measured on the reference bots in each language.

## 3. Platform

- [ ] **SQLite and local disk only.** Fine for one box, and decided to stay. `platform/coordinator` keeps
  SQL in `src/db/` and blobs behind a trait for a later Postgres and S3 backend.
- [ ] **A worker holding any lease can upload any content** up to the blob size limit.
- [ ] **An idle worker takes up to `--poll-ms` (25 s) to exit** on SIGTERM.
- [ ] **Shadow runs before a patch goes live:** replay recent ranked inputs on the new engine and compare
  outcome distributions (`docs/release.md` describes it; nothing implements it).
- [ ] **A user-level ban.** Sanctions apply to teams only (`docs/MODERATION.md`).
- [ ] **More bot languages** once the ABI has settled (Go, Zig, AssemblyScript are cheap on
  `wasm32-wasip1`).

## 4. Never executed

- [ ] **Cross-platform determinism.** `.github/workflows/determinism.yml` (Linux arm64, Windows, macOS arm64)
  has never run for Duel. Trigger it by hand; it is the proof behind "the same result on any machine".
- [ ] **Toolchain installs off macOS arm64.** The wasi-sdk download (first C++ build, or
  `ibc toolchain install cpp`) and the Rust install with `rustup-init` (first Rust build with no cargo, or
  `ibc toolchain install rust`) ran end to end on macOS arm64 only. The Linux and Windows paths, the other
  wasi-sdk pins, and `rustup-init.exe -y` on a Windows machine without the MSVC build tools have never run.
- [ ] **Release pipeline.** `.github/workflows/release.yml` has never run. Use its `workflow_dispatch` dry
  run before the first tag.
- [ ] **Workflow lint.** The YAML was parsed, not linted. Run `actionlint`.

## 5. Tests and code health

- [ ] **Flaky test:** `view::tests::serves_the_replay_over_http` in `apps/cli/src/view.rs` failed once under
  a full parallel run and passed alone.
- [ ] **CI needs wasi-sdk** for the C++ tests; without it they skip silently.
- [ ] **Formatting and lints are enforced on some packages only** (`xtask/src/check.rs`). Do one clean-up
  commit, then switch CI to `cargo xtask check --strict`.
- [ ] **`fixtures/sample.ibcr` is refreshed by hand** after a rules change (`fixtures/README.md`). Fold it
  into the golden recording.
- [ ] **Golden bot modules as committed binaries.** A compiled bot embeds host paths, so the goldens pin
  modules. Try `--remap-path-prefix` so the same source builds to the same bytes everywhere, then drop them.
- [ ] **Comments that name the game this repository replaced** remain in `platform/` and its tests. Reword
  them to name no game, as the platform should.

## 6. Decisions

- [ ] **Eligibility.** Who may enter, and how a team declares it. The platform records nothing about it.

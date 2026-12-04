# tools

Scripts that run the platform on one machine, and the check that the platform builds alone. Each runs from
any directory (it changes to the repo root) under bash: Git Bash on Windows, any shell on Linux and macOS.
They need curl; `ibc build` installs a compiler the reference bots need and the machine lacks.

| Script | What it does |
|---|---|
| `tools/devstack.sh [PORT] [--rounds N] [--exit] [--interval S] [--release]` | the online loop locally: a coordinator playing Duel without maps (`--scenarios none`), two workers, every reference bot in `bots/` as a team, ranked scheduler on. After every team has played N ranked series (default 3) it prints the ladder and the latest matches, then plays an unranked scrim between the first two teams and a single elimination tournament of every team to the end (`docs/DEPLOY.md`) |
| `tools/webstack.sh [--no-build] [--debug]` | the website locally: builds the binaries, the web front end and, if `viewer/package.json` exists, the viewer with the engine for the browser; serves them at `http://127.0.0.1:18101/` with one worker and one sparring team (`random-ref`) |
| `tools/webstack_full.sh [--no-build] [--debug] [--interval S] [--workers N]` | the website stack with every reference bot as a team, so the ladder fills in; prints the ladder every 30 s |
| `node tools/shots/shots.mjs --base URL [--as ROLE] ROUTE...` | screenshots of website pages in each theme and size, signed in as one of the seeded accounts, optionally against mocked API responses; reports console errors and failed requests. A Node package of its own (`npm install` in `tools/shots`); see `tools/shots/README.md` |
| `tools/platform_only.sh [cargo test args]` | copies `platform/` alone into `out/platform-only` (no game, apps, SDK, bots or rules) and runs its tests there: the proof that the platform builds without the game (`docs/FORKING.md`) |
| `tools/test_setup.sh` | the template's launcher and setup script (`apps/cli/templates/workspace/ibc`, `setup.sh`) against a fake template and a scratch home directory: the right binary for the machine, the PATH line written once, `update`. Run it under `sh`, `bash` and `dash` |
| `IBC=<ibc> tools/starters_agree.sh` | builds the three starter bots (`bots/rust-starter`, `cpp-starter`, `py-starter`) and plays each against the same opponents, seeds and sides: they are one bot, so every turn's action must match across the languages |
| `tools/publish_template.sh DIST_DIR TEMPLATE_DIR [--release]` | fills a checkout of the template repository for a release: checks each archive against `SHA256SUMS`, runs `ibc init`, writes the viewer under `sdk/viewer/`, the six participant archives' lines to `sdk/SHA256SUMS` and the template's `README.md`/`.gitignore`/`.gitattributes` (no binaries); `--release` uploads the eight archives and their `SHA256SUMS` to a draft release `v<version>` of the template repository, checks it and publishes it (the template's releases are immutable). `.github/workflows/publish-template.yml` runs it when a release is published (`docs/release.md`) |

`tools/lib/stack.sh` is what the three stack scripts share: building, starting the coordinator and workers,
seeding the patch and the teams, and reading the coordinator's JSON without jq.

The stack scripts find the reference bots by listing `bots/`: a directory with a `Cargo.toml` is a Rust bot,
one with `src/*.cpp` a C++ bot. A Rust bot that does not build stops the script; a C++ bot that does not build
is skipped with a note (`ibc build` installs a missing compiler itself), and so is any other directory.

Both website stacks also seed four accounts, all with the password `local-dev-pass`: `admin@example.test`
(Ada Organiser, an organiser through `IBC_ADMIN_EMAILS`), `captain@example.test` (Cass Captain, owner of team
"Quorum", whose live submission is the first Rust reference bot), `mate@example.test` (Mo Teammate, in
Quorum) and `solo@example.test` (Sol Newcomer, no team). `tools/shots` signs in as them by role.

Each stack starts from an empty output directory (`out/devstack/`, `out/stack/`, `out/stack-full/`), which
keeps the coordinator's data, the worker caches and the logs afterwards. The binaries run from copies in
its `bin/`, so a build sharing `CARGO_TARGET_DIR` cannot replace them while the stack is up. `devstack.sh`
builds debug binaries unless given `--release`; the website stacks build release ones unless given `--debug`.
Ctrl-C stops every process a script started.

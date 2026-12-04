# Releasing and patching

Duel is patched between events, and can be patched during one. This page says what a patch is, what has
to be true before one ships, and how to switch the ladder to it and back.

## Patch identity

A match is a pure function of `(patch, bot A, bot B, seed)`. The **patch identity** is four values:

| Part | Where it comes from | Why it is in the identity |
|---|---|---|
| engine version | `version` in the root `Cargo.toml` (`ibc_engine::ENGINE_VERSION`) | the mechanics |
| ruleset hash | hash of the parsed `rules/duel.toml` (`Ruleset::hash`) | every tunable number |
| Wasmtime version | the `=` pin in `platform/runner/Cargo.toml`, `WASMTIME_VERSION`, `Cargo.lock` | fuel accounting is version specific, so a bot can run out of fuel on a different turn |
| ABI version | `ibc_abi::ABI_VERSION` | what bots see and can do |

`ibc version --json` prints it for a binary; `cargo xtask patch-id` prints it for a checkout and fails if
the three places that state the Wasmtime version disagree. Every replay header and every match job carries
it, and a worker refuses a job whose patch is not its own (`docs/JOBS.md`).

The pinned Rust toolchain (`rust-toolchain.toml`) is not part of the identity, but it is treated like it:
it compiles the engine and the reference bots, and codegen and sort stability may change between versions.
A toolchain bump goes through the same checklist as a patch.

## What bumps when

| Change | Engine version | Ruleset hash | ABI version | Goldens |
|---|---|---|---|---|
| Balance only: numbers in `rules/duel.toml` | **patch** (0.3.1 -> 0.3.2) | changes | same | re-record |
| Mechanics: engine code that changes any state hash | **minor** (0.3.x -> 0.4.0) | may change | same | re-record |
| ABI, additive (new query, new action, new field at the end) | minor | same unless rules changed | **stays**; document the addition in `docs/ABI.md` with the engine version that introduced it | re-record only if state hashes move |
| ABI, breaking | major, new season only | - | bumps | re-record |
| Wasmtime bump | **patch**, even with no other change | same | same | re-record the wasm goldens (fuel counts change) |
| Stack limiter (`platform/runner/src/stack.rs`): what a frame costs, or the code it adds | **patch**, as a Wasmtime bump | same | same | re-record the wasm goldens (fuel counts change) |
| Host-call fees (`FUEL_*` in `game/abi`) or how the runner charges them | **patch**, as a Wasmtime bump | same | same | re-record the wasm goldens if a golden bot pays the fee |
| Toolchain bump | patch if any golden moves, otherwise none | same | same | verify; re-record if they move |
| Engine refactor with identical state hashes, CLI, worker, coordinator, viewer, docs | none required | same | same | must verify unchanged |

Rules of thumb:

- The ruleset hash alone already separates two balance patches. The engine patch bump is there so that
  people have a name for the patch, so that the release tag is unique, and so that the viewer can pick its
  engine build by version.
- An additive ABI change must leave every existing bot module valid and behaving the same: old bots do not
  call the new imports. That is why the ABI version stays.
- One change per patch where possible (see `CLAUDE.md`): if a balance change and a mechanics change ship
  together, the league table cannot tell which one moved the numbers.

The release tag is `v<engine version>`; `release.yml` refuses a tag that does not match.

## Golden determinism

`fixtures/golden/` holds a small set of matches with their expected results. `cases.json` (bot pair and
seed, one line per case) is edited by hand; everything else is generated (`fixtures/README.md`).

| | What runs | What is compared |
|---|---|---|
| native (`native.json`, `native/*.hashes`) | engine + reference bots linked as Rust (`ibc-sim`), no Wasmtime | state hash of every turn, HP, winner, turn count |
| wasm (`wasm.json`, `wasm/*.hashes`) | `ibc run` with the pinned bot modules in `fixtures/bots` | the same, plus the SHA-256 of `replay.ibcr`; the engine of the checkout must re-verify the replay, and the same case played natively must reach the same state hash on every turn |
| wasm, fresh bots | `ibc run` with the reference bots built from source by `ibc build` | state hash of every turn, HP, winner, turn count (skipped when the fresh modules are byte-identical to the pinned ones) |

```
cargo xtask golden verify            # both; --native or --wasm for one
cargo xtask golden record            # play every case and rewrite fixtures/golden, fixtures/bots, fixtures/sample.ibcr
```

The wasm path runs `--bin <ibc>`, else `$IBC_BIN`, else a release build of the checkout, and refuses a
binary whose patch identity is not the checkout's (`cargo xtask patch-id --bin <ibc>`). xtask itself never
links Wasmtime.

`verify` names the case and the first turn whose state hash differs, for example
`state diverged at turn 52: expected 1bd6..., got b160... (identical through turn 51)`. Dump both sides
with `ibc replay dump` and diff that turn to find the cause.

The bot modules are pinned because a compiled module can embed host paths, so two machines need not produce
the same bytes from the same source. With pinned modules every input is byte-identical everywhere, so the
replay SHA-256 must be too; that is what `determinism.yml` checks on four platforms. `record` keeps the
pinned modules as long as freshly built bots still behave identically, and rewrites them when they do not.
It refuses to record a case whose wasm run and native run differ: that is a determinism bug.

**A ruleset or mechanics change legitimately changes the goldens.** The workflow:

1. Make the change. `cargo xtask golden verify` now fails and shows where the matches diverge. Check that
   this is the divergence you expect (a balance change should not move tick 0; a refactor should move nothing).
2. `cargo xtask golden record` (it also rewrites `fixtures/sample.ibcr`, which `cargo xtask engine-wasm`
   loads) and `cargo xtask docs` (the ruleset page carries every number and the ruleset hash).
3. Commit `fixtures/` and `docs/generated/` with the change. The PR diff of `native.json` and `wasm.json` shows the old
   and new ruleset hash, scores and final hashes; say in the PR that the goldens moved and why.
4. A reviewer checks that the goldens moved only in PRs that meant to move them. **Never re-record to make
   an unexplained failure go away:** an unexplained difference is a determinism bug.

## CI and what it costs

| Workflow | Runs | Does |
|---|---|---|
| `ci.yml` | PRs and pushes to `main` that touch Rust, rules, bots, SDK or fixtures | one Linux job: `cargo xtask check` + native goldens; a second Linux job, only when something that can change a wasm match was touched: wasm goldens + `cargo xtask engine-wasm` |
| `viewer.yml` | changes under `viewer/` | builds the viewer |
| `determinism.yml` | by hand, on `v*` tags, weekly | `golden verify` + engine-wasm on Linux x64, Linux arm64, Windows x64, macOS arm64 |
| `release.yml` | `v*` tags; by hand as a dry run | six participant archives, two Linux server archives, `SHA256SUMS`, draft GitHub Release |
| `publish-template.yml` | a release of this repository is published; by hand with a tag | fills the template repository, smoke-tests it, publishes its `v<version>` release and pushes the template ("What is in a release") |

Docs-only changes start nothing. PRs never run a matrix. Superseded runs are cancelled. Dependabot opens at
most one grouped PR per ecosystem per month and never touches Wasmtime.

`cargo xtask check` enforces `fmt --check` and `clippy -D warnings` on the packages listed in
`xtask/src/check.rs` and reports the backlog of the rest; once the tree has had its one formatting and
lint clean-up commit, add `--strict` to the CI step.

## Release checklist

1. **Scope.** One patch, one purpose. Decide the version from the table above. On a clean checkout of the
   patch's changes (a Wasmtime bump moves the pin, constant and lockfile together, in its own commit),
   `cargo xtask release-prep X.Y.Z` does the rest of the release diff: it sets `version` in the root
   `Cargo.toml`, refreshes `Cargo.lock` and `bots/*/Cargo.lock`, builds the release `ibc`, re-records the
   goldens with it and regenerates `docs/generated`. It does not commit; it prints the commands to open the PR.
2. **Measure** (balance and mechanics patches). League table before and after on the whole reference pool,
   both sides, several seeds: `cargo run -p ibc-sim --release -- league --seeds 20`. It runs the bots
   natively, without fuel; a change that can move fuel (the SDK, host-call prices, a bot near its budget)
   also needs wasm matches with `ibc run-batch`. Put both tables in the PR, with the number of matches.
3. **Goldens re-recorded and reviewed.** `release-prep` (step 1) recorded them and says what moved since
   the previous release's tag (or `HEAD`, if the clone lacks the tag): for a version-only bump, just the
   engine version and each wasm case's `replay_sha256`. If it reports changed state hashes, scores or
   turns, that is a mechanics or balance change, and the PR explains it. The diff is in the PR and a second
   person has read it. `ci.yml` is green on the merge commit.
4. **Cross-platform determinism green.** Run `determinism.yml` by hand on the release commit and wait for
   all four platforms. Do not tag on a red or missing run.
5. **Shadow run.** Build the new `ibc` and re-run a sample of recent ranked inputs (same bots and seeds; a
   few thousand matches, `bench` priority so the ladder is not delayed) on the new patch. Compare the outcome
   distributions with the live ones: team A's win rate, mean turns, draw rate, the share of matches ended by
   KO and by the turn limit, out-of-fuel turns and faults per match, and how many results flipped. A balance patch is
   expected to move some of these, by about the amount the PR predicted; faults, out-of-fuel turns or
   unfinished matches appearing where there were none is a stop. Results of shadow jobs are never rated.
6. **Tag** `v<engine version>` on `main`, once the release-prep PR is merged. `release.yml` builds the six
   targets and opens a draft release whose notes contain the patch identity. Check that the identity in the notes is the one from step 3,
   check `SHA256SUMS`, then publish the draft.
7. **Keep the build forever.** Release assets are never deleted or replaced, and the worker image or
   binary of every patch that ever rated a match is kept. Old replays can only be re-verified, and old
   results can only be spot-checked, by the patch that produced them. A fix to an old patch is a new patch.
8. **Viewer.** The viewer ships one engine wasm per released engine version
   (`cargo build -p ibc-engine-wasm --release --target wasm32-unknown-unknown` at the tag) and picks the
   one named in the replay header. Add the new build; never remove an old one. A replay loaded with the
   wrong engine fails at load (every state hash is checked) instead of drifting.
   Both release archives carry the built viewer too (`release.yml` builds it once in its `viewer` job),
   so `ibc view` works offline right after install.
9. **Switch the ladder** (next section), then announce the patch with its identity and the balance table.
10. **Tell participants' `ibc`.** Nothing to copy: the switch in step 9 also changes what
    `GET /v1/distribution` serves (the current patch). From then on `ibc` warns participants on an older
    version within a day and `ibc update` tells them to run `./setup.sh update` (`docs/DEPLOY.md`,
    "Publishing a release to participants"). That command refreshes their workspace from the template
    repository and downloads the new `ibc` from its release, so the template must be published before
    step 9 ("What is in a release").

## What is in a release

Every archive is a `.tar.gz`, Windows included (Windows 10 and later ship `tar.exe`), and is flat: its
files sit at the archive root, with no wrapping directory.

| Asset | Targets | Contents |
|---|---|---|
| `ibc-<version>-<target>.tar.gz` (participant) | all six: `aarch64-apple-darwin`, `x86_64-apple-darwin`, `x86_64-unknown-linux-musl`, `aarch64-unknown-linux-musl`, `x86_64-pc-windows-msvc`, `aarch64-pc-windows-msvc` | `ibc` (`ibc.exe`) and `viewer/`, the built replay viewer with its engine wasm, which `ibc` finds beside its executable |
| `ibc-server-<version>-<target>.tar.gz` (organisers) | `x86_64-unknown-linux-musl`, `aarch64-unknown-linux-musl` | `ibc` (the workers' runner), `ibc-worker`, `ibc-coordinator`, `ibc-worker.service`, `ibc-coordinator.service`, `viewer/` and `web/` (the sites the coordinator serves beside its binary) |
| `SHA256SUMS` | | one `<sha256>  <file name>` line per asset |

Participants never download from this repository, which is private. Each version is published to the
public template repository (`SirSaltySalmon/ibc-fighting-template`) in two parts. Its files carry no
binaries: the SDKs, docs, ruleset, starter bots, scripts, the viewer (`sdk/viewer/`), `sdk/VERSION` and
`sdk/SHA256SUMS` (the six participant archives' lines). Its GitHub Release `v<version>` carries the six
participant archives, the two server archives (which rented workers download at boot,
`deploy/cloud-init.yaml`, with no credentials) and a `SHA256SUMS` of all eight. A participant's `setup.sh` (`setup.cmd`), which they must run
once after cloning, downloads the one archive for their machine from that release, checks it against
`sdk/SHA256SUMS` and keeps `ibc` at `sdk/bin/<target>/ibc[.exe]` (ignored by git). The file names and the
flat layout above are what setup is written against.

Publishing a release of this repository publishes the template too: `publish-template.yml` runs on
`release: published` (prereleases excepted) and

1. downloads the release's participant and server archives and `SHA256SUMS`, and checks out the template.
   A version older than the one the template holds stops the run: the template never goes back;
2. fills the template's files with `tools/publish_template.sh DIST_DIR TEMPLATE_DIR`;
3. on a copy of the filled template, runs `./setup.sh python` (with a scratch home directory, downloading
   from the archives just fetched), plays a py-starter match and verifies its replay. Nothing is published
   if this fails;
4. runs the script again with `--release`: it uploads the eight archives and their `SHA256SUMS` to a draft
   `v<version>` release on the template repository, checks that the draft lists all nine and publishes it.
   The template has immutable releases: once published, a release's assets and tag never change, so a
   version already published there with other archives fails the run (bump the version); a draft that a
   failed run left is completed;
5. commits the template's files as `ibc <version>` and pushes them. The release comes before the push: a
   participant who pulls a version whose release does not exist yet cannot run setup.

If a run fails, fix the cause and start the workflow by hand with the tag (`gh workflow run
publish-template.yml -f tag=v<version>`); a release it already published with the same archives is kept.
Run by hand, the same script fills a local clone without `--release` and prints what it would upload.

One-time setup: create a fine-grained personal access token with resource owner `SirSaltySalmon`, access to
the `ibc-fighting-template` repository only and the repository permission Contents: read and write, and add
it to this repository as the Actions secret `TEMPLATE_TOKEN`. Without it the workflow fails at its first
step and says so. When the token expires, replace the secret.

Each participant downloads one archive (about 6 MB), not all six. The game docs and the ruleset reach
participants through the template's files, not the archive. The patch identity is not a file in either
archive: `ibc version --json` prints it.

`cargo xtask dist --target <triple>` builds the archives for one target locally: the participant archive,
and on the two Linux targets (or with `--server` on any target) the server archive. It needs a built
viewer (`--viewer DIR`, default `viewer/dist`, or `--no-viewer`) and puts `web/dist` in the server archive
when it is built.

## Generated docs

`docs/generated/` is written by `cargo xtask docs` from the sources of truth: `rules.md` from
`rules/duel.toml` through the engine's `Ruleset` (every number, with the ruleset hash), `abi.md` from
`game/abi/src/lib.rs` read as Rust syntax (constants, records with offsets, host calls with fuel prices),
and `llm.md`, one file for coding agents (glossary, rules, ABI, both generated pages, the participants'
guide and a Rust SDK reference from `sdk/rust/src/lib.rs`). A hand-written page that does not exist yet is
left out of `llm.md` and named in it. `cargo xtask docs --check` fails when the committed pages differ from
what the sources give; a rules or ABI change regenerates them in the same PR.

## Switching the coordinator's current patch

The coordinator stamps every new match job with its **current patch** `{engine, ruleset_hash, wasmtime}`;
workers only run jobs whose patch equals their own `ibc version --json` and release others, so a mixed
fleet is safe, only slow. The switch is explicit, and what it does to running series, ratings and
submissions is fixed (docs/JOBS.md, "Patch boundary"):

1. Roll out workers with the new `ibc` next to the old ones (or register the new runner as `runner_blobs`).
   Nothing changes yet because no job asks for the new patch.
2. Set the coordinator's current patch to the new identity, exactly as printed by `ibc version --json` of
   the released binary: `POST /v1/admin/patch` with `{"engine", "ruleset_hash", "wasmtime"}`, plus
   `"balance": true` for a balance patch and `"imports": {"ibc": [...], "wasi": [...]}` if the patch changes
   what bots may import and the coordinator build does not know it yet. There is no need to pause ranked
   scheduling or drain the queue first:
   - series that have started finish on the old patch, and so does every tournament series; series that
     have not started are re-planned on the new patch. Nothing is voided;
   - old-patch jobs still queued after `IBC_PATCH_DRAIN_SECS` (default 1 h) are dead-lettered, except
     tournament jobs, so keep at least one old worker (or the old `runner_blobs`) for that long, and until
     every tournament on the old patch is over;
   - a balance patch widens every team's rating uncertainty (`IBC_BALANCE_SIGMA_FACTOR`, default 1.5), so
     ratings move faster while they settle on the new game. Other patches leave ratings alone;
   - every live submission is checked against the new patch. The response lists the ones that fail. Their
     teams keep playing for `IBC_INVALID_GRACE_SECS` (default 24 h, as Cambridge gave), then are left out of
     ranked pairing until they upload a valid bot. Tell those teams: `GET /v1/team` shows them
     `live_status: "grace"` and the reason.
   From here on every new job carries the new patch, and the idempotency key (which includes the patch)
   makes old results unreachable for new submissions.
3. Watch the first hour: `GET /v1/patch` (`draining_jobs`, `teams_in_grace`, `teams_invalid`), the
   dead-letter list, `patch mismatch` releases (a worker left on the old build), spot-verification
   mismatches (should be zero; a mismatch between two workers on the same patch is a determinism bug and
   stops the ladder).
4. Retire old workers when `draining_jobs` is 0. Keep the binary (checklist step 7).

A full rating reset is a competition decision, belongs in the patch announcement, and is not in the tooling.

## Rollback

A patch is rolled back by switching the current patch back; nothing is rebuilt.

1. Pause ranked scheduling.
2. Set the coordinator's current patch back to the previous identity (without `balance`). The old workers
   or the old binary are still there because builds are kept. The patch boundary applies as for any switch:
   started series finish on the bad patch, the rest are re-planned on the restored one.
3. Decide what happens to matches rated on the bad patch: they are identified exactly by the patch in
   their summaries, so they can be excluded from ratings and, if wanted, re-run on the restored patch
   (same bots and seeds).
4. Resume, and write down what the shadow run missed so the next one catches it.

Do not delete the bad release or reuse its version number: replays of it exist. Fix forward with the next
patch version.

## What only a real CI run proves

Local runs prove that the goldens are stable on one machine. Identical results on other operating systems
and CPU architectures, the six-target release build and the zig cross build are proven only by
`determinism.yml` and `release.yml` (the latter can be started by hand as a dry run without tagging).

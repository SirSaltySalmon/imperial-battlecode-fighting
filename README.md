# imperial-battlecode-fighting

A bot competition for a short contest (an hour or two): teams write bots for **Duel**, a deterministic 1v1
fighting game between two robots, and the platform plays them against each other on a ladder and in a
tournament. The platform is the Imperial Battlecode technology: bots are WebAssembly modules metered by fuel,
and matches are dispatched to workers, replayed, verified and rated.

In Duel two robots stand on a line of tiles. Every turn each bot picks one action (idle, attack, block,
feint, charged attack, charged feint, forward, back) and both happen at once. Block beats attack, feint
beats block, attack beats feint. Energy pays for actions, and a robot that runs out reboots for a few
turns. A robot wins by taking the other's HP to 0, or by having more HP when the turns run out.
[docs/RULES.md](docs/RULES.md) has the full rules.

## For participants

Participants do not need this repository. They start from the template repository,
[SirSaltySalmon/ibc-fighting-template](https://github.com/SirSaltySalmon/ibc-fighting-template), which holds
the SDKs, the docs and one starter bot written in Python, Rust and C++, and whose releases hold the compiled
`ibc` for six platforms. It needs git, curl and tar (curl and tar are built into macOS, Linux and Windows 10
and later):

```
git clone https://github.com/SirSaltySalmon/ibc-fighting-template && cd ibc-fighting-template
./setup.sh python                            # required, once: downloads ibc, puts it on PATH
./ibc run bots/py-starter bots/py-starter
./ibc view
```

`./setup.sh` (`setup.cmd` on Windows) downloads the `ibc` for the machine (about 6 MB) from the template's
release for the version in `sdk/VERSION`, checks it against `sdk/SHA256SUMS` and keeps it in `sdk/bin/`,
which git ignores; then `./ibc` (`ibc` or `.\ibc` on Windows) runs it. With no language named, setup also
installs the compilers for Rust and C++ bots; otherwise running a Rust or C++ bot (for example
`./ibc run bots/rust-starter bots/py-starter`) installs that language's compiler the first time (Rust
through rustup, C++'s wasi-sdk into ibc's cache). [docs/PARTICIPANTS.md](docs/PARTICIPANTS.md#what-gets-installed-and-when)
says what gets installed, and when. The template's files are what `ibc init` writes into an empty
directory. [docs/PARTICIPANTS.md](docs/PARTICIPANTS.md) is the guide: the loop, reading a match, strategy,
comparing bots fairly and submitting.

| Page | What it is |
|---|---|
| [docs/PARTICIPANTS.md](docs/PARTICIPANTS.md) | Writing a bot, from nothing to a submission |
| [docs/RULES.md](docs/RULES.md) | The game |
| [docs/ABI.md](docs/ABI.md) | What a bot sees and does each turn |
| [sdk/rust/README.md](sdk/rust/README.md), [sdk/cpp/README.md](sdk/cpp/README.md), [sdk/python/README.md](sdk/python/README.md) | The SDKs |
| [docs/CLI.md](docs/CLI.md) | Signing in, submitting and scrimming from the command line |

## For maintainers

From a checkout, with Rust and the `wasm32-wasip1` target:

```
cargo build --release -p ibc-cli                              # the ibc binary, target/release/ibc
cargo test -p ibc-engine                                      # the rules
cargo run -p ibc-sim --release -- league --seeds 20           # reference bots, natively, in seconds
target/release/ibc build bots/random
target/release/ibc build bots/idle
target/release/ibc run bots/random bots/idle --seed 1 -o out/e2e
target/release/ibc replay verify out/e2e/replay.ibcr          # re-simulates and compares every state hash
```

`tools/webstack.sh` boots the platform on this machine (coordinator, a worker, the web front end) for
trying the site; [docs/DEPLOY.md](docs/DEPLOY.md) puts it on a server and [docs/CONTEST.md](docs/CONTEST.md)
runs an event on it.

Duel has no maps: the coordinator runs it with `--scenarios none`. Platform features for games with maps
(the map pool, `ibc maps pull`, map pickers) stay in the platform and are unused here.

## Layout

| Path | What it is |
|---|---|
| `platform/` | Everything that serves any bot game and names none: the seam (`ibc-game`), the runner, replays, the coordinator library, the worker, ratings, a test game |
| `game/` | Duel: the bot ABI, the engine, its browser build, the native harness (`ibc-sim`) and the CLI's game module |
| `apps/` | The binaries that put Duel on the platform: `ibc` (`apps/cli`) and `ibc-coordinator` (`apps/coordinator`) |
| `sdk/`, `bots/`, `rules/`, `viewer/` | Bot SDKs, reference bots, the ruleset (`rules/duel.toml`: every number of the game), and the browser replay viewer |
| `web/`, `deploy/`, `tools/` | The web front end, deployment files, scripts |
| `docs/` | Everything else: [docs/README.md](docs/README.md) is the index |

Because bots are metered by fuel and the engine uses integers only, a match is a pure function of (engine
version, ruleset, bots, seed) and gives the same result on any machine. That makes match jobs idempotent,
cacheable and verifiable, which is what lets one coordinator hand work to any mix of owned and rented
machines.

Working conventions for people and agents are in [CLAUDE.md](CLAUDE.md); the words every page uses are in
[docs/GLOSSARY.md](docs/GLOSSARY.md); what is left to do is in [docs/TODO.md](docs/TODO.md).

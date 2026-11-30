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

1. Install `ibc` and, for a Rust bot, the wasm target: `rustup target add wasm32-wasip1`.
2. Make a workspace and play a first match:

   ```
   ibc init my-workspace
   cd my-workspace
   ibc build bots/starter
   ibc run bots/starter bots/starter --seed 1
   ```

3. Read [docs/PARTICIPANTS.md](docs/PARTICIPANTS.md): the loop, reading a match, strategy, comparing bots
   fairly and submitting. Bots can be written in Rust, C++ or Python.

| Page | What it is |
|---|---|
| [docs/PARTICIPANTS.md](docs/PARTICIPANTS.md) | Writing a bot, from nothing to a submission |
| [docs/RULES.md](docs/RULES.md) | The game |
| [docs/ABI.md](docs/ABI.md) | What a bot sees and does each turn |
| [sdk/rust/README.md](sdk/rust/README.md), [sdk/cpp/README.md](sdk/cpp/README.md) | The SDKs |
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
| `web/`, `deploy/`, `packaging/`, `tools/` | The web front end, deployment files, the pip package, scripts |
| `docs/` | Everything else: [docs/README.md](docs/README.md) is the index |

Because bots are metered by fuel and the engine uses integers only, a match is a pure function of (engine
version, ruleset, bots, seed) and gives the same result on any machine. That makes match jobs idempotent,
cacheable and verifiable, which is what lets one coordinator hand work to any mix of owned and rented
machines.

Working conventions for people and agents are in [CLAUDE.md](CLAUDE.md); the words every page uses are in
[docs/GLOSSARY.md](docs/GLOSSARY.md); what is left to do is in [docs/TODO.md](docs/TODO.md).

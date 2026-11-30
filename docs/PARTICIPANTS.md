# Writing a bot

You write a bot that fights another bot in [Duel](RULES.md). This page takes you from nothing to a fight you
can watch in a few minutes.

## Set up

Install `ibc` and the Rust toolchain with the `wasm32-wasip1` target (`rustup target add wasm32-wasip1`).
Then make a workspace:

```
ibc init my-workspace
cd my-workspace
```

`ibc init` writes the SDK (under `.ibc/`), these docs (under `docs/`), the rules (`rules/duel.toml`) and a
starter bot, `bots/starter`.

## The loop

```
ibc build bots/starter                      # compile the bot to WebAssembly
ibc run bots/starter bots/starter --seed 1  # play a match; prints the result
ibc report                                  # the match turn by turn, then its totals
ibc view out/run/replay.ibcr                # watch it in the browser
```

`ibc report [REPLAY]` re-simulates a replay (`out/run/replay.ibcr` when given none) and prints every turn:
both robots' actions, what came of them, damage, positions, HP, energy and fuel; then who won, how, and per
robot how often it chose each action and what happened to it. `--perspective a` (or `b`) prints it as `me`
and `opponent`, `--turns 40..60` prints only those turns (both included), and `--json` prints one JSON
object for scripts and coding agents: `labels`, `bots`, `seed`, `winner`, `end` and `hp`, then `turns` (one
object per turn with `actions`, `outcomes`, `damage`, `pos`, `hp`, `energy`, `reboot`, `fuel`, `out_of_fuel`
and `fault`, each a pair in `labels` order) and `robots` (the totals per robot). `ibc rules` prints every
number of the game.

`ibc run` writes into `out/run/`:

| File | |
|---|---|
| `summary.json` | who won, each robot's HP, how often each robot chose each action and what came of it, fuel used |
| `replay.ibcr` | the whole match; `ibc report` prints it as a table, `ibc view` plays it, `ibc replay dump` prints one JSON object per turn |
| `team-a.log`, `team-b.log` | what each bot logged |

Make a second bot to fight (`ibc new rival`), change one, and run again. A match is deterministic: the same
bots and seed always give the same result, so to learn something new change the seed, the opponent, or the
side (`ibc run A B` and `ibc run B A`).

## A bot

```rust
use ibc::{Action, Bot, Rules, State};

pub struct Player {
    rules: Rules,
}

impl Bot for Player {
    fn new() -> Self {
        Player { rules: ibc::rules() }
    }

    fn turn(&mut self, state: &State) -> Action {
        if !state.in_range() {
            return Action::Forward;
        }
        Action::Attack
    }
}
```

`turn` is called once per turn and returns what your robot does. `state` has both robots' position, HP,
energy and last action. `ibc::history(turn)` gives what both robots chose on any earlier turn, which is how a
bot learns its opponent's habits. `ibc::random_below(n)` gives random numbers that replay exactly.
[SDK-RUST.md](SDK-RUST.md) and [SDK-CPP.md](SDK-CPP.md) list everything.

Your bot value lives for the whole match, so anything you store in it is still there next turn.

## Things to try

- Block when the opponent tends to attack, feint when it tends to block, attack when it tends to feint.
- Step back as the opponent attacks: the attack misses and still costs it energy.
- Keep off your own wall. A robot against its wall is not knocked back, so it stays in range.
- Watch energy: an action you cannot pay for is a wasted turn, and reaching 0 costs you two.

## Limits

A bot gets a fuel budget every turn and a memory cap ([ABI.md](ABI.md)). A simple bot uses a tiny fraction of
either. A bot that runs out of fuel is paused and its robot idles that turn; `summary.json` reports how many
turns that happened (`out_of_fuel_turns`).

## Submitting

```
ibc login
ibc submit bots/starter
ibc ladder
```

`ibc --help` lists the remote commands: submissions, the ladder, scrims and replays of your matches.

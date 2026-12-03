# Writing a bot

You write a bot that fights another bot in [Duel](RULES.md): two robots on a line of tiles, one action
each per turn, both played at once. This page takes you from nothing to a bot you can measure and submit,
in the order a short contest needs it.

| Time | What you do | Section |
|---|---|---|
| First 10 minutes | install, make a workspace, play your first match | [Set up](#set-up), [The loop](#the-loop) |
| Next 20 minutes | read the rules and a replay, change the starter | [Reading a match](#reading-a-match), [Strategy](#strategy) |
| From then on | compare versions fairly, submit, scrim | [Comparing bots](#comparing-bots), [Submitting](#submitting) |

## Set up

1. Install `ibc` (the organisers say how: a release archive or `pip install imperial-battlecode`) and the
   toolchain for your language:

   | Language | You need | Guide |
   |---|---|---|
   | Rust | Rust with the wasm target: `rustup target add wasm32-wasip1` | [SDK-RUST.md](../sdk/rust/README.md) (`sdk/rust/README.md` in the repository) |
   | C++ | wasi-sdk: `ibc toolchain install` downloads the pinned release | [SDK-CPP.md](../sdk/cpp/README.md) (`sdk/cpp/README.md` in the repository) |
   | Python | nothing beyond `ibc`: the interpreter runs inside the bot | `SDK-PYTHON.md`, once Python support is in your `ibc` |

2. Make a workspace and go into it:

   ```
   ibc init my-workspace
   cd my-workspace
   ```

   `ibc init` writes the SDK (under `.ibc/`), these docs (under `docs/`), the rules (`rules/duel.toml`), a
   starter bot (`bots/starter`) and `ibc.toml`. `ibc init --lang cpp` makes the starter a C++ bot. Run
   `ibc init` again after updating `ibc`: it refreshes `.ibc/`, `docs/` and `rules/` and leaves your bots
   alone.

## The loop

```
ibc build bots/starter                      # compile the bot to WebAssembly
ibc run bots/starter bots/starter --seed 1  # play a match; prints the result
ibc new mine                                # a second bot to change, in bots/mine
ibc new rival --template example            # a reference bot that blocks and counters
```

`ibc run` builds the bots it is given if they are out of date. It prints one line. Two starters knock each
other out on the same turn (`draw 0-0 in 14 ticks`); `ibc run bots/starter bots/rival --seed 3` prints:

```
A (starter) wins 30-0 in 47 ticks | seed 3 | replay out/run/replay.ibcr sha256 ...
```

Team A is the first bot and plays the left robot, team B the second. The numbers are each robot's HP at the
end (the score). One tick is one turn. `ibc run BOT` alone plays BOT against the `opponent` of `ibc.toml`
(the starter at first). `-o DIR` writes somewhere other than `out/run/`.

A match is deterministic: the same bots and seed always give the same result. Running it again tells you
nothing new. To learn something, change the seed, the opponent, or the side (`ibc run A B` and `ibc run B A`).

## Reading a match

`ibc report` is the quickest way to read a match. It re-simulates a replay (`out/run/replay.ibcr` when
given none) and prints every turn: both robots' actions, what came of them, damage, positions, HP, energy
and fuel; then who won, how, and per robot how often it chose each action and what happened to it.
`--perspective a` (or `b`) prints it as `me` and `opponent`, `--turns 40..60` prints only those turns (both
included), and `--json` prints one JSON object for scripts and coding agents. `ibc rules` prints every number
of the game, and `ibc view out/run/replay.ibcr` plays the match in your browser.


`ibc run` writes into `out/run/`:

| File | What it holds |
|---|---|
| `summary.json` | who won, each robot's HP, how often each robot chose each action and what came of it, fuel used |
| `replay.ibcr` | the whole match; `ibc report` prints it as a table, `ibc view` plays it, `ibc replay dump` prints one JSON object per turn |
| `team-a.log`, `team-b.log` | what each bot logged |

Start with `summary.json`. Its `game` part says how the match ended (`end`: `ko`, `double_ko`, `turn_limit`)
and, per robot, the count of each action and of each outcome: `landed`, `hit`, `blocked`, `was_blocked`,
`whiffed`, `block_failed`, `unaffordable`, `reboots`, `turns_rebooting` and more. Questions it answers:

- Many `whiffed`: you strike out of range, or feint into things that are not blocks.
- Many `block_failed`: you block when no attack comes, and pay for it.
- Many `unaffordable` or `reboots`: you run out of energy. Every one of those turns is free for the
  opponent.
- `hit` far above `landed`: the opponent reads you. Look at what you chose just before.

Then read the turns. `ibc replay dump out/run/replay.ibcr` prints one JSON line per turn: both robots'
position, HP, energy and reboot state, and in `last` the actions both chose and the outcome flags of each
(numbers; `ibc rules` lists their names in order). [ABI.md](ABI.md) explains every field and flag. Log from
your bot to see why it chose what it chose: `ibc::log!("energy {}", state.me.energy)` in Rust; the line goes
to `team-a.log` or `team-b.log`. `ibc view out/run/replay.ibcr` serves the replay viewer in your browser
when your `ibc` ships one.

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
        if state.me.energy > Action::Attack.cost(&self.rules) {
            Action::Attack
        } else {
            Action::Idle
        }
    }
}
```

`turn` is called once per turn and returns what your robot does. `state` has both robots' position, HP,
energy, reboot state and last action and outcome. `ibc::history(turn)` gives what both robots chose on any
earlier turn and what came of it, which is how a bot learns its opponent's habits. `ibc::random_below(n)`
gives random numbers that replay exactly and change with the seed. Your bot value lives for the whole match,
so anything you store in it is still there next turn. The SDK pages list everything, for each language.

## Strategy

This section explains how the game works. It does not give you a winning bot.

**The triangle.** In range, three actions beat each other in a circle: block beats attack, feint beats
block, attack beats feint. Against a bot that always does the same thing, the answer is obvious and wins
every exchange. That is why a good bot is hard to predict and why it watches what the opponent does.

**Mixing.** If you choose by a fixed rule, a bot that reads `history` will find the rule and answer it.
Choosing at random with the right weights cannot be exploited this way. This is the mixed strategy of
rock-paper-scissors in game theory. The weights should depend on what each choice costs and gains: the
actions do not cost the same or do the same damage, so the best mix is not one third each. Work it out from
`rules/duel.toml`, or measure it. Then lean away from that mix, a little, toward what beats the opponent's
habits, and keep enough randomness that the opponent cannot do the same to you.

**Reading history.** Count what the opponent did in situations like the current one: at this distance,
with this much energy, after it was hit, after it was blocked. A bot that repeats itself after a given event
is easy to read. Make sure yours is not.

**Charged actions.** A charged strike costs more and does more damage (with the current numbers, more for
its energy than the plain form), and when it lands it drains the opponent's energy too, but it puts more
energy on one guess. A charged feint beats a plain feint.
A charged attack against a plain attack does not avoid the hit: both robots are hit, but the charged
attacker holds its ground and follows the plain attacker, who is pushed back. Otherwise a charged action
loses to the same things as the plain form: a block stops a charged attack, and an attack hits a charged
feint.

**Spacing.** A strike only connects at distance 1, and movement happens before combat. If you step back as
the opponent strikes, its strike whiffs and its energy is gone. Stepping forward into range is risky for the
same reason: you arrive and the opponent's strike lands on you.

**Ground.** A robot that lands a strike pushes the other back a tile and steps after it, so the two stay in
range and the fight moves toward the wall of the robot that was hit. Only a trade of attacks of equal charge
separates them: both are pushed back. A robot with its wall directly behind it is not pushed, but it cannot
step back out of range either; in a trade it is the other robot that is pushed, and the one at the wall
follows it out. Keep room behind you; push the opponent toward its wall.

**Energy is tempo.** Every action but idle, moving and blocking costs energy, and energy comes back slowly.
A block gains energy when it stops an attack and costs some when it stops nothing. An action you cannot pay
for is a wasted turn. Reaching 0 costs you several turns of reboot, during which the opponent strikes for
free. The opponent can take you there: a charged strike that lands and a block that stops your attack both
drain your energy (`rules.drain`), so keeping a little energy back is not enough when you attack into a
block or stand in front of a charged strike. Do the same to the opponent when its energy is low. Watch its
energy for another reason too: an opponent that cannot afford to attack is not going to attack, so do not
pay to block.

**The turn limit.** A match that reaches the last turn goes to the robot with more HP. A robot that is ahead
does not need to fight.

## Comparing bots

One match proves nothing: one seed, one side. To compare two versions, play many seeds on both sides.
`ibc run-batch` runs a manifest of matches in parallel, one per line (`botA botB seed outdir`, paths
relative to the manifest), and prints one result line per match. In a bash shell:

```
for s in $(seq 1 20); do
  echo "bots/mine bots/rival $s out/cmp/$s-a"
  echo "bots/rival bots/mine $s out/cmp/$s-b"
done > cmp.txt
ibc run-batch cmp.txt > cmp.out
grep -c "(mine) wins" cmp.out    # wins of bots/mine, out of 40
grep -c ": draw" cmp.out         # draws
```

Each match leaves its `summary.json` in its directory, for the counts behind the result.

Count a draw as half a win. With N matches the win rate is uncertain by about 1/sqrt(N) either way (95%
interval near an even score): 40 matches give 50% +/- 16 points, 400 give +/- 5. A change that moves the
win rate less than that may be noise. Play more seeds before you believe it.

Vary the opponent too. A bot tuned against one rival learns that rival's habits; keep a few opponents (your
old versions, the example bot, other styles) and check against all of them. A bot that ignores the seed
plays the same match under every seed, so against it more seeds add nothing; change the side or the
opponent instead.

## Limits

A bot gets a fuel budget every turn and a memory cap ([ABI.md](ABI.md), "Fuel, memory and other limits").
A simple bot uses a few hundred fuel a turn, a small part of the budget. A bot that runs out of fuel is
paused and resumes next turn; its robot idles that turn unless it had already chosen an action.
`summary.json` reports how many turns that happened (`teams[i].fuel.out_of_fuel_turns`). A bot that crashes
idles for the rest of the match. The budgets are scaled per language, since interpreted code costs more
fuel for the same work; `ibc rules` prints them. A Python bot still spends about its first 17 turns out of
fuel while its interpreter starts (`SDK-PYTHON.md`, "Fuel and memory").

Build with `ibc build` (optimised) for anything you measure. `ibc build --debug` is for finding a crash: an
arithmetic overflow panics with its file and line in your log, but the build costs more fuel and can play a
different match. `ibc submit` always builds in release.

## Submitting

```
ibc login                         # sign in: open the printed URL and enter the code
ibc submit bots/mine --live       # build in release mode, upload, and make it your live submission
ibc ladder                        # the ranking
ibc scrim OTHER_TEAM --games 3    # an unranked series against another team, from a daily quota
ibc matches --mine                # your matches, with their replays
ibc replay download MATCH_ID      # then ibc replay dump, as for a local match
```

Your live submission plays ranked matches against teams near your rating, on its own. Scrims do not change
ratings. Without `--live`, `ibc submit` stores the bot without playing it; `ibc submissions --live ID` makes
an older one live. `ibc <command> --help` lists every option; the repository's `docs/CLI.md` describes them
all.

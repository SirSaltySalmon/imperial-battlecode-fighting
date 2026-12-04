# Writing a bot

You write a bot that fights another bot in [Duel](RULES.md): two robots on a line of tiles, one action
each per turn, both played at once. This page takes you from nothing to a bot you can measure and submit,
in the order a short contest needs it.

| Time | What you do | Section |
|---|---|---|
| First 10 minutes | get the template, play your first match | [Set up](#set-up), [The loop](#the-loop) |
| Next 20 minutes | read the rules and a replay, change a starter | [Reading a match](#reading-a-match), [Strategy](#strategy) |
| From then on | compare versions fairly, submit, scrim | [Comparing bots](#comparing-bots), [Submitting](#submitting) |

## Set up

You need git, curl and tar (curl and tar are built into macOS, Linux and Windows 10 and later). Get the
template repository, run its setup script once, and play a match:

```
git clone https://github.com/SirSaltySalmon/ibc-fighting-template && cd ibc-fighting-template
./setup.sh python
./ibc run bots/py-starter bots/py-starter
./ibc view
```

To keep your work in a GitHub repository of your own, press "Use this template" on the template's page and
clone the copy it makes instead.

The template carries no binaries, so `./setup.sh` must run once before anything else. It downloads the
compiled `ibc` for your machine (about 6 MB) from the template repository's release for the version in
`sdk/VERSION`, checks it against `sdk/SHA256SUMS`, and keeps it in `sdk/bin/` (ignored by git). It then
copies `ibc` and the replay viewer to `~/.ibc/bin` (`%USERPROFILE%\.ibc\bin` on Windows) and adds that
directory to your PATH in your shell's profile, so a new terminal runs plain `ibc` from any directory.
Last, it installs the compilers for the languages you name (`./setup.sh rust`, `./setup.sh cpp`;
`./setup.sh python` installs none), or for all three when you name none. It needs no administrator rights
and no package manager. On Windows without bash, run `setup.cmd` (`.\setup.cmd` in PowerShell) with the
same arguments.

`./ibc` is a small launcher that runs the `ibc` setup downloaded; it works in a terminal that has not
picked up the new PATH yet. On Windows, type `ibc` in cmd or `.\ibc` in PowerShell instead of `./ibc`.
That first match downloads nothing more, because Python bots need no compiler. Running a Rust or C++ bot
(for example `./ibc run bots/rust-starter bots/py-starter`) installs that language's compiler the first
time if setup did not; [What gets installed, and when](#what-gets-installed-and-when) has the details. The
rest of this guide writes `ibc`.

The template holds:

| Path | What it is |
|---|---|
| `bots/py-starter/src/main.py`, `bots/rust-starter/src/main.rs`, `bots/cpp-starter/src/main.cpp` | the starter bot, in Python, Rust and C++ |
| `ibc`, `ibc.cmd` | the launchers |
| `setup.sh`, `setup.cmd` | the setup script: run it once after cloning, and to update |
| `sdk/` | the SDKs, these docs and the rules, and the `ibc` setup downloads; do not edit it |

The three starters are one bot written in three languages, and they play the same way. Each is a single
file that uses every call its SDK offers, so reading it top to bottom is a tour of the API. Pick the
language you know, read its starter, then change it. The starter is simple and is not meant to win: it
walks into range, counts what the opponent does there, and plays what beats the opponent's favourite
action, with some randomness, without spending its energy to 0.

`sdk/` holds the replay viewer (`sdk/viewer/`), the Rust SDK crate (`sdk/rust`, with the ABI crate it
depends on in `sdk/abi`), the C++ header (`sdk/cpp/ibc.h`), the Python module (`sdk/python/ibc.py`), each
SDK's README, these docs and the ruleset (`sdk/docs/`), the version of `ibc` they belong to (`sdk/VERSION`)
and the checksums of its downloads (`sdk/SHA256SUMS`). After setup it also holds the downloaded `ibc` for
your machine (`sdk/bin/`), which git ignores.

**Updating.** `./setup.sh update` downloads the current template, replaces `ibc`, `ibc.cmd`,
`setup.sh`, `setup.cmd` and `sdk/` with its copies, and downloads the `ibc` the new version names; it never
touches `bots/`. If you cloned the template, `git pull` followed by `./setup.sh` does the same. `ibc update` prints the command when the contest server runs a newer `ibc`.

### What gets installed, and when

A bot is compiled to WebAssembly. Python bots need no compiler; Rust and C++ bots need one, which `ibc`
installs the first time it builds such a bot, or `./setup.sh` ahead of time.

| Language | Installed on the first build | Guide |
|---|---|---|
| Python | nothing: the interpreter is inside `ibc`, and `ibc build` adds your `.py` files to it | [sdk/python/README.md](../sdk/python/README.md) |
| Rust | nothing if your `cargo` can build for `wasm32-wasip1`; the `wasm32-wasip1` target if you have rustup without it; otherwise Rust itself, with the official rustup installer, into `~/.cargo` and `~/.rustup` | [sdk/rust/README.md](../sdk/rust/README.md) |
| C++ | the pinned wasi-sdk, clang for WebAssembly (173 MB on macOS arm64), into ibc's cache | [sdk/cpp/README.md](../sdk/cpp/README.md) |

A Rust that `ibc` installs is an ordinary Rust install of your own: rustup adds `~/.cargo/bin` to your PATH
in your shell's profile, as it always does, and `rustup self uninstall` removes it. On a slow network,
install the compilers before the contest: `./setup.sh rust cpp` (or one of them), or
`ibc toolchain install rust cpp`. `ibc toolchain status` says what is installed and where. ibc's cache is
`~/Library/Caches/ibc` on macOS, `~/.cache/ibc` on Linux and `%LOCALAPPDATA%\ibc` on Windows; it holds
wasi-sdk and a few small files of `ibc`'s own. Deleting it is safe: the next C++ build downloads wasi-sdk
again.

## The loop

```
ibc build bots/py-starter                          # compile the bot to WebAssembly
ibc run bots/py-starter bots/rust-starter --seed 1 # play a match; prints the result
ibc view                                           # watch it in your browser
ibc new mine --lang python                         # a copy of the starter to change, in bots/mine
```

`--lang` is `python`, `rust` or `cpp`; `ibc new` always writes the starter. `ibc run` builds the bots it is given if they are out of date, and
always takes two bots. It prints one line like this one (the numbers here are only an illustration):

```
A (py-starter) wins 30-0 in 47 ticks | seed 1 | replay out/run/replay.ibcr sha256 ...
```

Team A is the first bot and plays the left robot, team B the second. The numbers are each robot's HP at the
end (the score). One tick is one turn. `-o DIR` writes somewhere other than `out/run/`. `ibc view` with no
arguments opens the last match (`out/run/replay.ibcr`) in your default browser; `ibc view FILE` opens
another replay, and `--no-open` only prints the address to open.

A match is deterministic: the same bots and seed always give the same result. Running it again tells you
nothing new. To learn something, change the seed, the opponent, or the side (`ibc run A B` and `ibc run B A`).

## Reading a match

`ibc report` is the quickest way to read a match. It re-simulates a replay (`out/run/replay.ibcr` when
given none) and prints every turn: both robots' actions, what came of them, damage, positions, HP, energy
and fuel; then who won, how, and per robot how often it chose each action and what happened to it.
`--perspective a` (or `b`) prints it as `me` and `opponent`, `--turns 40..60` prints only those turns (both
included), and `--json` prints one JSON object for scripts and coding agents. `ibc rules` prints every number
of the game, and `ibc view` plays the last match in your browser.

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
your bot to see why it chose what it chose: `ibc.log("energy " + str(state.me.energy))` in Python,
`ibc::log!("energy {}", state.me.energy)` in Rust, `ibc::log("energy ", state.me.energy)` in C++; the line
goes to `team-a.log` or `team-b.log`, and the viewer shows it too.

## A bot

In Rust (the [Python](../sdk/python/README.md) and [C++](../sdk/cpp/README.md) SDKs have the same calls):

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
the numbers ([duel.toml](../rules/duel.toml), or `ibc rules`), or measure it. Then lean away from that mix, a
little, toward what beats the opponent's habits, and keep enough randomness that the opponent cannot do the
same to you.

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
relative to the manifest), and prints one result line per match. In bash or zsh (macOS, Linux, Git Bash):

```
for s in $(seq 1 20); do
  echo "bots/mine bots/py-starter $s out/cmp/$s-a"
  echo "bots/py-starter bots/mine $s out/cmp/$s-b"
done > cmp.txt
ibc run-batch cmp.txt > cmp.out
grep -c "(mine) wins" cmp.out    # wins of bots/mine, out of 40
grep -c ": draw" cmp.out         # draws
```

In PowerShell on Windows:

```
1..20 | ForEach-Object { "bots/mine bots/py-starter $_ out/cmp/$_-a"; "bots/py-starter bots/mine $_ out/cmp/$_-b" } | Set-Content cmp.txt
$out = ibc run-batch cmp.txt
($out | Select-String "(mine) wins" -SimpleMatch).Count
($out | Select-String ": draw" -SimpleMatch).Count
```

Each match leaves its `summary.json` in its directory, for the counts behind the result.

Count a draw as half a win. With N matches the win rate is uncertain by about 1/sqrt(N) either way (95%
interval near an even score): 40 matches give 50% +/- 16 points, 400 give +/- 5. A change that moves the
win rate less than that may be noise. Play more seeds before you believe it.

Vary the opponent too. A bot tuned against one rival learns that rival's habits; keep a few opponents (your
old versions, the starters, other styles) and check against all of them. A bot that ignores the seed
plays the same match under every seed, so against it more seeds add nothing; change the side or the
opponent instead.

## Limits

A bot gets a fuel budget every turn and a memory cap ([ABI.md](ABI.md), "Fuel, memory and other limits").
A simple bot uses a few hundred fuel a turn, a small part of the budget. A bot that runs out of fuel is
paused and resumes next turn; its robot idles that turn unless it had already chosen an action.
`summary.json` reports how many turns that happened (`teams[i].fuel.out_of_fuel_turns`). A bot that crashes
idles for the rest of the match. The budgets are scaled per language, since interpreted code costs more
fuel for the same work; `ibc rules` prints them. So a Python bot gets more fuel per turn than a compiled
one, because interpreted code is slower. A Python bot's top-level code runs at the start of the match, within
the first turn's budget ([sdk/python/README.md](../sdk/python/README.md), "Fuel and memory").

Build with `ibc build` (optimised) for anything you measure. `ibc build --debug` is for finding a crash: an
arithmetic overflow panics with its file and line in your log, but the build costs more fuel and can play a
different match. `ibc submit` always builds in release.

## Submitting

```
ibc login --server URL            # once, with the organisers' address: open the printed URL, enter the code
ibc submit bots/mine --live       # build in release mode, upload, and make it your live submission
ibc ladder                        # the ranking
ibc scrim OTHER_TEAM --games 3    # an unranked series against another team, from a daily quota
ibc matches --mine                # your matches, with their replays
ibc replay download MATCH_ID      # then ibc replay dump, as for a local match
```

Your live submission plays ranked matches against teams near your rating, on its own. Scrims do not change
ratings. Without `--live`, `ibc submit` stores the bot without playing it; `ibc submissions --live ID` makes
an older one live. `ibc <command> --help` lists every option; the platform's
[CLI guide](https://github.com/SirSaltySalmon/imperial-battlecode-fighting/blob/main/docs/CLI.md) describes
them all.

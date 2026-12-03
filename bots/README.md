# Reference bots

Eight bots in Rust, each its own crate, and each a short example of one idea. They are also the pool the
native league plays (`game/sim`), which is how the ruleset in `rules/duel.toml` is balanced.

To build one as a wasm bot, build `ibc` from this checkout and point it at the bot:

```
cargo build --release -p ibc-cli
target/release/ibc build bots/piston
```

`ibc build` uses your `cargo` and adds the `wasm32-wasip1` target through rustup if it is missing. The
league below needs neither: `ibc-sim` links the bots natively.

| Bot | Idea |
|---|---|
| `idle` | Never acts. Anything should beat it. |
| `random` | A random affordable action every turn. Any bot that reads the state should beat it clearly. |
| `piston` | The aggressor. |
| `bulwark` | The counter-blocker. |
| `gyro` | The spacer. |
| `cortex` | The predictor. |
| `ram` | The cornerer. |
| `siphon` | The energy fighter. |

**Piston** walks in and keeps hitting: a hit pushes the opponent back and carries Piston forward, so its next
swing is already in range. It feints as often as the opponent has blocked, and at once when its attack was
just blocked, and when it has energy to spare it throws a charged attack, which does the most damage for its
energy and wins the trade against an opponent who swings back. A robot that steps back to make its attacks
whiff gets chased: a step forward in the same turn keeps it in range until its wall stops it. Two tiles apart
it waits out an opponent that swings at the tile in front of it and swings at one that likes to step in. When
its energy is low it steps back to recharge rather than risk a reboot, or blocks an opponent that keeps
swinging, which refills the tank. It attacks only with enough energy to survive a block, which drains the
attacker.

**Bulwark** blocks up close, which gains energy against an attack, and punishes everything else. It counts
what the opponent does in range: the more often that is a feint, a wait or a step, the more often it attacks
instead of blocking. The energy its blocks bring in pays for charged strikes: with a full tank its attacks
and feints are the charged ones. It feints a robot that blocked its attack, hits a robot too poor to attack
(or feints it, if that robot blocks when it is poor), and gives a rebooting robot a charged attack. It steps
in only when the opponent is unlikely to swing, and when ahead on HP it lets the opponent come to it, unless
its wall is close behind.

**Gyro** plays on movement happening before combat. A step back makes the opponent's attack whiff, and a
robot that steps into range walks into an attack thrown from two tiles away. Gyro counts what the opponent
does at each distance: when a strike is likely it steps back, when a step in is likely it swings first, and
when the opponent swings at empty air it waits and lets it spend its energy. A strike of its own that lands
carries it forward, which gives it back the room it stepped away.

**Cortex** reads `ibc::history` to count what the opponent chose in each situation (the distance, and the
opponent's previous action), turns the counts into a guess of what comes next, and scores each of its own
actions against that guess with a one-turn model of the rules (damage dealt minus taken, energy spent,
gained or drained, ground taken, reboot risk). It then picks among the actions that score close to the best, weighted by
how close, with `ibc::random_below`, so it cannot be read in turn.

**Ram** plays for ground. A strike that lands pushes the opponent a tile back and carries Ram a tile forward,
so one hit leads to the next until the opponent has its wall behind it and cannot step out of range. Ram
counts how the opponent answers in range (a swing, a block, a step back, or anything else) after each of its
answers the turn before, and plays what is worth most against that, counting every tile of ground as three
HP. That favours the charged attack into a swing (both are hit, but Ram does more damage and takes the
ground), the charged feint into a block, and a step forward after a robot that backs away. It throws more
charged attacks than plain ones.

**Siphon** plays for the opponent's energy. It scores its actions against a guess of the opponent's next one,
like Cortex, but counts energy on both sides: what a block gains it and drains from the attacker, what a
charged strike that lands drains, what a strike that is blocked or whiffs costs the opponent, and above all
a reboot. It also prices its own reserve: every point short of a charged attack that a block might stop
counts extra, so it does not spend itself poor. So it blocks and steps away from a robot that swings, feints
a robot too poor to survive a failed block, and throws mostly charged strikes, most of all when the drain
would empty the opponent's tank.

## The starter bot

`rust-starter`, `cpp-starter` and `py-starter` are one bot written three times, for participants to start
from: each is one source file (`src/main.rs`, `src/main.cpp`, `src/main.py`) with the same sections, names,
comments, branches and log lines. It walks into range, counts what the opponent chooses there (skipping
turns the opponent lost to a reboot), and plays what beats the opponent's favourite, one turn in four
something random instead. It never spends its energy to 0, rests when it is low, hits a rebooting opponent
with a charged attack and takes an attack that would knock the opponent out. Along the way it uses every
part of the SDK a bot needs: the state and its helpers, the rules, the history and an outcome flag, the
action helpers, the random numbers, the log and the remaining fuel. It is not one of the league's bots.

The three take the same random numbers from the host in the same order, so they play the same match:
`tools/starters_agree.sh` builds them, plays each against `idle`, `random`, `bulwark` and `cortex` over
seeds 1 to 10 from both sides, and fails if any turn of any match differs between the languages.

The Rust starter against six reference bots, seeds 1 to 20 from both sides (40 games each; score counts a
draw as 1/2; Wilson 95% interval):

| Opponent | Wins | Draws | Losses | Score % | 95% CI |
|---|---|---|---|---|---|
| `idle` | 40 | 0 | 0 | 100 | 91-100 |
| `random` | 32 | 0 | 8 | 80 | 65-90 |
| `piston` | 40 | 0 | 0 | 100 | 91-100 |
| `bulwark` | 34 | 3 | 3 | 89 | 75-95 |
| `cortex` | 15 | 1 | 24 | 39 | 25-54 |
| `siphon` | 12 | 0 | 28 | 30 | 18-45 |

| | Rust | C++ | Python |
|---|---|---|---|
| `bot.wasm` | 42 KB | 14 KB | 784 KB (the interpreter) |
| fuel per turn, median / 90th percentile | 674 / 846 | 663 / 901 | 62,000 / 82,000 |

## The league

Every ordered pair of bots (so each pair plays from both sides) over seeds 1 to 50, under the built-in rules:

```
cargo run -p ibc-sim --release -- league --seeds 50
```

```
bot         games   wins  draws losses  score%      95% CI
idle          700      0     20    680       1         1-3
random        700    102     21    577      16       14-19
piston        700    271     22    407      40       37-44
bulwark       700    373     19    308      55       51-58
gyro          700    443     18    239      65       61-68
cortex        700    379      9    312      55       51-58
ram           700    535     11    154      77       74-80
siphon        700    633      8     59      91       89-93

score % of the row bot against the column bot:
               idle   random   piston  bulwark     gyro   cortex      ram   siphon
idle              -       10        0        0        0        0        0        0
random           90        -        2        8        3        8        1        0
piston          100       98        -       18       34       29        2        1
bulwark         100       92       82        -       34       36       38        0
gyro            100       97       66       66        -       80       14       30
cortex          100       92       71       64       20        -       28       10
ram             100       99       98       62       86       72        -       22
siphon          100      100       99      100       70       90       78        -

            reboots/match    attack     feint ch.attack  ch.feint     block
idle                 0.00       0.0       0.0       0.0       0.0       0.0
random               6.72       9.1       9.7       5.0       7.1      14.1
piston               0.20       8.7       1.8       5.0       0.0       8.0
bulwark              0.89       7.1       1.2       2.1       0.1      13.1
gyro                 0.53      17.5       7.0       1.0       0.0       0.8
cortex               1.04       8.0       6.3       3.8       3.3       8.7
ram                  0.59       7.6       0.8       8.9       2.8       5.3
siphon               0.28       2.4       2.1       9.0       2.6       7.2
all                  1.28       7.4       3.8       4.1       2.1       7.3

average match length: 81.2 turns
ended by:  ko 2507 (90%)  turn_limit 265 (9%)  double_ko 28 (1%)
sides: left won 1378, right won 1358, 64 drawn; left's share of decided matches 50% (95% CI 48-52)
```

The score counts a win as 1 and a draw as 1/2; the interval is the Wilson 95% interval over the bot's 700
games. The third table says how each bot played: how often its robot rebooted in a match, and how many of
every 100 turns it chose each strike or a block. The command also prints, per pair, the share of matches that
ended by KO: 100% for every pair of the six real bots except `piston` against `bulwark` (73%), `cortex`
against `siphon` (86%) and `piston` against `cortex` (99%). The other turn-limit endings are matches with
`idle`, which never comes within reach, and with `random`.

`ram` and `siphon` were written for the current rules and beat each of the four older bots: `ram` scores 98,
62, 86 and 72% against `piston`, `bulwark`, `gyro` and `cortex`, `siphon` 99, 100, 70 and 90%. `siphon` beats
`ram` 78 to 22 and has no losing matchup: the rules reward the bot that counts energy on both sides. The
left robot wins 50% of the decided matches; the test `game/sim/tests/symmetry.rs` checks that a mirrored pair
plays the mirrored match turn for turn.

### Probes

`game/sim/src/probes.rs` has three one-idea strategies the rules must not reward: `spam` (attack in range,
walk in otherwise), `turtle` (block in range, never move) and `rebooter` (`spam` that blocks when it cannot
afford an attack: the block refills the tank if it stops an attack, and empties it if it does not, for a
reboot that brings energy back). They are not in the default pool:

```
cargo run -p ibc-sim --release -- league --seeds 50 --bots random,piston,bulwark,gyro,cortex,ram,siphon,spam,turtle,rebooter
```

Every real bot beats every probe 100%, except `piston` (94%) and `gyro` (99%) against `rebooter`. Overall the
probes score spam 21%, turtle 12%, rebooter 22%, all below the six real bots. Rebooting on purpose scores no
better than not doing it (the intervals of `spam`, 18 to 24, and `rebooter`, 19 to 25, overlap).

## How the rules were balanced

Each number is in `rules/duel.toml`, measured with `ibc-sim league --rules <file>`. To repeat a measurement,
copy `rules/duel.toml`, change one number and pass the copy with `--rules`; no rebuild is needed.

The current rules come from two changes to the mechanics and four to the numbers, made to give matches more
to watch: longer exchanges up close, charged strikes, and energy that matters.

**Before.** Six bots, the rules before the change (a hit only knocked back, a block that worked was free, a
charged attack beat a plain one outright; `energy_regen` 5, attack 12, feint 10, charged attack 30 for 18
damage, charged feint 26 for 15):

```
bot         games   wins  draws losses  score%      95% CI
idle          500      0     18    482       2         1-3
random        500    109     21    370      24       20-28
piston        500    282      6    212      57       53-61
bulwark       500    355      7    138      72       68-75
gyro          500    353      4    143      71       67-75
cortex        500    370      6    124      75       71-78
average match length: 78.6 turns
ended by:  ko 1242 (83%)  turn_limit 247 (16%)  double_ko 11 (1%)
```

**1. Advance, block gain, charged trade** (`resolve.rs`): a robot whose strike lands advances after the robot
it knocked back; a block that stops an attack gains `block_gain` energy, set to what a failed block costs
(14); a charged attack against a plain one hits both, and the charged attacker is not knocked back. With the
same bots, not yet changed for it, and the same numbers: matches are shorter (56.2 turns from 78.6) and more
of them end by KO (90% from 83%), because a hit no longer resets the distance.

**2. Energy: `energy_regen` 5 to 4, attack 12 to 16, feint 10 to 14.** Measured over 30 seeds with `random`
and the four older bots, of which only `cortex` had been changed for the new mechanics:

| | reboots per robot per match, all bots | bulwark | gyro | match length |
|---|---|---|---|---|
| regen 5, attack 12, feint 10 | 0.46 | 0.00 | 0.00 | 49.2 |
| regen 3 | 1.00 | 0.00 | 0.15 | 64.1 |
| attack 16, feint 14 | 0.74 | 0.27 | 0.14 | 55.9 |
| **attack 16, feint 14, regen 4** | 1.27 | 0.55 | 0.62 | 66.4 |
| attack 16, feint 14, regen 3 | 1.62 | 0.75 | 0.94 | 85.7 |

Kept: regen 4 with the dearer plain strikes. Regen 3 adds reboots but also 20 turns of waiting per match.

These numbers alone did not make a careful bot reboot. Without a drain a robot's energy only drops by its
own action (a strike it pays for, or a block that fails), so a bot that never spends its last energy and
never blocks with less than `block_fail_cost` never reboots. Once `piston`, `bulwark` and `gyro` kept that
margin their reboots went to 0, and stayed there under `energy_regen` 3 and 2 (which only lengthen matches,
to 86 and 130 turns), `block_fail` and `block_gain` 20, and `reboot_turns` 1. That is what change 5 is for.

**3. Charged damage: charged attack 18 to 22, charged feint 15 to 18.** With plain strikes dearer and the
charged costs unchanged, a charged attack does more damage per energy than a plain one (22 for 30 against 10
for 16). The older bots, which choose charged strikes by fixed habits, did not use them more for it; the
bots written or changed for the rules do.

**4. `charged_feint` cost 26 to 20.** At 26 the charged feint was the one strike nobody threw (at most 1
turn in 100). At 20 the three bots that score their actions used it two to three times as often (cortex 1.0
to 2.9, ram 0.8 to 1.6, siphon 1.0 to 1.5 per 100 turns), and no pairing among the six real bots changed
sides.

**5. Drain** (`resolve.rs`, `[drain]`): an action that succeeds takes energy from the opponent: a charged
strike that lands, and a block that stops an attack. A robot can now be taken to 0 energy by the other one.
Measured over 30 seeds with all eight bots, after `cortex`, `ram` and `siphon` were changed to count the
drain and before the other three were. Reboots are per robot per match:

| charged strikes drain, block drains | bulwark | gyro | cortex | ram | siphon | match length |
|---|---|---|---|---|---|---|
| 0, 0 | 0.00 | 0.00 | 0.02 | 0.00 | 0.00 | 71.4 |
| 12, 8 | 0.91 | 0.62 | 0.60 | 0.85 | 0.23 | 71.2 |
| **20, 14** | 1.08 | 0.94 | 0.82 | 0.98 | 0.45 | 74.0 |
| 30, 14 | 1.21 | 1.20 | 0.94 | 1.13 | 0.56 | 74.6 |

Kept: 20 for a charged strike and 14 for a block, the block's own gain. Reboots now happen between good
bots without longer matches; going to 30 adds little. With every bot changed for the rule (the league above)
the six real bots reboot between 0.2 and 1.0 times a match each. Under this rule `siphon` beats everything;
`piston`, `bulwark` and `gyro` only keep a margin for the block's drain and do not otherwise play for energy.

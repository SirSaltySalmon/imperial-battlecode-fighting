# Reference bots

Six bots in Rust, each its own crate (`ibc build bots/<name>`), and each a short example of one idea. They are
also the pool the native league plays (`game/sim`), which is how the ruleset in `rules/duel.toml` is balanced.

| Bot | Idea |
|---|---|
| `idle` | Never acts. Anything should beat it. |
| `random` | A random affordable action every turn. Any bot that reads the state should beat it clearly. |
| `piston` | The aggressor. |
| `bulwark` | The counter-blocker. |
| `gyro` | The spacer. |
| `cortex` | The predictor. |

**Piston** walks in and keeps hitting. When its attack is blocked it feints next, since a feint beats a
block, and when it has energy to spare it throws a charged attack, which also beats an opponent who swings
back. A robot that steps back to make its attacks whiff gets chased: a step forward in the same turn keeps it
in range until its wall stops it. Two tiles apart it waits out an opponent that swings at the tile in front of
it and swings at one that likes to step in. When its energy is low it steps back to recharge rather than risk
a reboot.

**Bulwark** blocks up close, which is free against an attack, and punishes everything else. It counts what the
opponent does in range: the more often that is a feint, a wait or a step, the more often it attacks instead of
blocking. It feints a robot that blocked its attack, hits a robot too poor to attack, and gives a rebooting
robot a charged attack. It steps in only when the opponent is unlikely to swing, and when ahead on HP it lets
the opponent come to it, unless its wall is close behind.

**Gyro** plays on movement happening before combat. A step back makes the opponent's attack whiff, and a
robot that steps into range walks into an attack thrown from two tiles away. Gyro counts what the opponent
does at each distance: when a strike is likely it steps back, when a step in is likely it swings first, and
when the opponent swings at empty air it waits and lets it spend its energy.

**Cortex** reads `ibc::history` to count what the opponent chose in each situation (the distance, and the
opponent's previous action), turns the counts into a guess of what comes next, and scores each of its own
actions against that guess with a one-turn model of the rules (damage dealt minus taken, energy spent,
reboot risk). It then picks among the actions that score close to the best, weighted by how close, with
`ibc::random_below`, so it cannot be read in turn.

## The league

Every ordered pair of bots (so each pair plays from both sides) over seeds 1 to 50, under the built-in rules:

```
cargo run -p ibc-sim --release -- league --seeds 50
```

```
bot         games   wins  draws losses  score%      95% CI
idle          500      0     18    482       2         1-3
random        500    109     21    370      24       20-28
piston        500    282      6    212      57       53-61
bulwark       500    355      7    138      72       68-75
gyro          500    353      4    143      71       67-75
cortex        500    370      6    124      75       71-78

score % of the row bot against the column bot:
               idle   random   piston  bulwark     gyro   cortex
idle              -        9        0        0        0        0
random           91        -        5        8        8        7
piston          100       95        -       34       34       22
bulwark         100       92       66        -       44       56
gyro            100       92       66       56        -       42
cortex          100       93       78       44       58        -

average match length: 78.6 turns
ended by:  ko 1242 (83%)  turn_limit 247 (16%)  double_ko 11 (1%)
sides: left won 742, right won 727, 31 drawn; left's share of decided matches 51% (95% CI 48-53)
```

The score counts a win as 1 and a draw as 1/2; the interval is the Wilson 95% interval over the bot's 500
games. The command also prints, per pair, the share of matches that ended by KO: every pair of the four real
bots ends by KO in 100% of its matches. The turn-limit endings are matches with `idle`, which never comes
within reach, and `random` against `cortex`, which `cortex` wins on HP.

Against the other three real bots only, the scores are piston 30%, bulwark 55%, gyro 55%, cortex 60%. Each
real bot has a losing matchup, and three of them form a cycle: bulwark beats cortex, cortex beats gyro, gyro
beats bulwark. Piston is the weakest, but it is the bot that punishes simple play hardest (95% against
`random`, 100% against every probe). The left robot wins 51% of the decided matches, inside the noise; the
test `game/sim/tests/symmetry.rs` checks that a mirrored pair plays the mirrored match turn for turn.

### Probes

`game/sim/src/probes.rs` has three one-idea strategies the rules must not reward: `spam` (attack in range,
walk in otherwise), `turtle` (block in range, never move) and `rebooter` (`spam` that empties its tank with a
failed block when it cannot afford an attack, to reboot and come back with energy). They are not in the
default pool:

```
cargo run -p ibc-sim --release -- league --seeds 50 --bots random,piston,bulwark,gyro,cortex,spam,turtle,rebooter
```

Every real bot beats every probe 100%. Overall the probes score spam 35%, turtle 8%, rebooter 28%, all below
the four real bots and above only `random`.

## How the rules were balanced

Each change is one number in `rules/duel.toml`, measured with the bots above held fixed, with
`ibc-sim league --seeds 50 --rules <file>`. "vs real" is a bot's mean score against the other three real bots.

**Before (the rules on `main`).** Cortex scores 84% against the other three (87, 76 and 90), above the 70%
goal, and has no losing matchup.

```
bot         games   wins  draws losses  score%      95% CI
idle          500      0     12    488       1         1-3
random        500    162     16    322      34       30-38
piston        500    301      6    193      61       56-65
bulwark       500    282      5    213      57       53-61
gyro          500    289      5    206      58       54-63
cortex        500    443      2     55      89       86-91
               idle   random   piston  bulwark     gyro   cortex
piston          100       84        -       60       48       13
bulwark         100       75       40        -       44       24
gyro            100       73       52       56        -       10
cortex          100       92       87       76       90        -
ended by:  ko 1253 (84%)  turn_limit 236 (16%)  double_ko 11 (1%)
```

**1. `energy_regen` 6 to 5: kept.** Energy is tighter, so a bot that spends on every edge it sees (cortex)
pays for it, and a bot that waits and makes the opponent spend (bulwark, gyro) gains. Cortex drops to 60% vs
real and loses to bulwark; KO endings are unchanged. 4 was also measured and overshoots: gyro reaches 81%
overall and beats piston 89%.

| `energy_regen` | piston | bulwark | gyro | cortex | random | KO % |
|---|---|---|---|---|---|---|
| 6 (main) | 61 | 57 | 58 | 89 | 34 | 84 |
| **5** | 56 | 71 | 69 | 74 | 30 | 83 |
| 4 | 56 | 77 | 81 | 54 | 31 | 80 |

**2. The reboot rule.** The real bots rarely reboot (0.04 reboots per robot per match among the four, final
rules), so the reboot rule does not decide matches between them: every variant below leaves every
real-bot pairing exactly as it was.
What it decides is how much a wasteful bot gets back. With a full refill (`reboot_energy` 100) emptying the
tank is cheap: `random` lives off it, and the `rebooter` probe does as well as plain `spam` (27% each), so
deliberately rebooting is not punished. Tested on top of change 1:

| Variant | piston | bulwark | gyro | cortex | random | spam | rebooter |
|---|---|---|---|---|---|---|---|
| full recharge, 2 turns (as in 1) | 56 | 71 | 69 | 74 | 30 | 27 | 27 |
| **`reboot_energy` 50** | 57 | 72 | 71 | 75 | 24 | 35 | 28 |
| `reboot_energy` 25 | 57 | 72 | 72 | 75 | 22 | 35 | 35 |
| `reboot_turns` 3 | 57 | 72 | 71 | 74 | 24 | 27 | 27 |
| `reboot_turns` 4 | 57 | 72 | 72 | 74 | 23 | 28 | 28 |

(Overall scores; the probe columns are from the league with the probes in the pool.)

**Kept: `reboot_energy` 50**, a partial recharge. It is the only variant where deliberately rebooting
scores clearly below not doing it (rebooter 28% against spam 35%), and `random` drops from 30% to 24%. At 25
the gap closes again (35% each). A longer stun hurts `random` about as much but does not separate the
rebooter from spam. Since partial recharge already makes the stun a net loss, the rule is not degenerate, and
no structural alternative (such as extra damage taken while rebooting) was needed.

**Rejected: cheaper attacks.** `[cost] attack` 12 to 10 put cortex back at 83% overall, and
`charged_attack` 30 to 24 at 90%: cheaper aggression rewards the bot that spends best.

To repeat a measurement, copy `rules/duel.toml`, change one number and pass the copy with `--rules`; no
rebuild is needed.

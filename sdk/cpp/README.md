# C++ SDK for Duel

One header, `ibc.h` (C++20). In the template repository it is `sdk/cpp/ibc.h`, and `ibc build` compiles
every `src/**/*.cpp` of a bot with it on the include path, using wasi-sdk's clang. It has the same calls as the
Rust SDK; where Rust has a method on `Action` (`from_id`, `name`, `cost`), C++ has a free function
(`ibc::action_from_id`, `ibc::name`, `ibc::cost`).

## Setup

The compiler is wasi-sdk, pinned to one release. `ibc` downloads it into its cache the first time it builds
a C++ bot (173 MB on macOS arm64), never onto your PATH; `./setup.sh cpp` or `ibc toolchain install cpp`
does it ahead of time.

```
ibc toolchain status                              # whether wasi-sdk is installed, and where
ibc build bots/cpp-starter                        # the C++ starter, which uses every call below
ibc run bots/cpp-starter bots/py-starter --seed 1
ibc new mybot --lang cpp                          # bots/mybot, a copy of the starter
```

`compile_flags.txt` in the bot directory lets clangd find the header, so an editor sees what the build sees.

## A bot

```cpp
#include "ibc.h"

struct Mine {
    ibc::Rules rules = ibc::rules();

    ibc::Action turn(const ibc::State& state) {
        if (!state.in_range()) return ibc::Action::Forward;
        if (state.me.energy > ibc::cost(ibc::Action::Attack, rules)) return ibc::Action::Attack;
        return ibc::Action::Idle;
    }
};

IBC_BOT(Mine)
```

A bot is a type that can be built with no arguments and has `ibc::Action turn(const ibc::State&)`.
`IBC_BOT(T)` writes `main`: it makes one `T` for the whole match and calls `turn` once per turn, also while
your robot is rebooting (the action is then ignored). Fields keep what you learn between turns. Read the
rules once, in a field initialiser or the constructor.

## Calls

| Call | Fuel | |
|---|---|---|
| `ibc::state()` | 200 | the match now (`IBC_BOT` passes it to `turn`) |
| `ibc::rules()` | 200 | every number of the game; it does not change during a match |
| `ibc::history(turn)` | 200 | `std::optional<TurnRecord>` of a finished turn, `0 .. state.turn - 1`; empty otherwise |
| `ibc::last_turn()` | 400 | the turn before this one; empty on the first turn |
| `ibc::act(action)` | 100 | choose this turn's action; the last call of a turn counts (`IBC_BOT` does it for you) |
| `ibc::end_turn()` | | finish this turn (`IBC_BOT` does it for you) |
| `ibc::fuel_remaining()` | | fuel left this turn |
| `ibc::random()`, `ibc::random_below(n)` | 50 | random numbers from the match seed and your side: a match replays exactly |
| `ibc::log(parts...)` | | one line in your robot's log, shown by `ibc run` and the viewer |

`ibc::log` joins strings, integers, bools, chars and actions without iostream or printf, which are large in
wasm: `ibc::log("turn ", state.turn, " energy ", state.me.energy, " plan ", ibc::Action::Block)`. A line
keeps 512 bytes at most.

## Records

| Type | Fields |
|---|---|
| `State` | `turn`, `side` (0: you started on the left), `me` and `opponent` (`RobotInfo`) |
| `RobotInfo` | `pos`, `hp`, `energy`, `reboot` (turns left, 0: it acts), `last_action` (-1 before turn 0), `last_outcome` |
| `TurnRecord` | `turn`, `my_action`, `opponent_action`, `my_outcome`, `opponent_outcome`, `my_damage`, `opponent_damage`, `my_pos`, `opponent_pos` |
| `Rules` | `arena_width`, `start_gap`, `max_hp`, `max_energy`, `energy_regen`, `max_turns`, `reboot_turns`, `reboot_energy`, `block_fail_cost`, `cost[8]`, `damage[8]`, `block_gain`, `drain[8]` |

Actions in records are ids (`int32_t`); outcomes are bit sets of the `O_*` flags.

`State` has helpers:

| | |
|---|---|
| `state.distance()` | tiles to the opponent; 1 is attack range |
| `state.in_range()` | whether an attack or feint can reach, if neither robot moves |
| `state.room_behind(rules)` | free tiles between you and your wall; 0: a hit will not knock you back |
| `state.opponent_room_behind(rules)` | the same for the opponent |

## Actions and outcomes

`ibc::Action` is an `enum class`: `Idle`, `Attack`, `Block`, `Feint`, `ChargedAttack`, `ChargedFeint`,
`Forward`, `Back`. `ibc::ALL_ACTIONS` lists them in id order; loop over it
(`for (ibc::Action a : ibc::ALL_ACTIONS)`) rather than up to `ACTION_COUNT`, which is a `size_t` as in the
ABI crate and draws a sign-compare warning against an `int`.

| | |
|---|---|
| `ibc::id(action)` | the ABI id (`A_*`), as records give it |
| `ibc::action_from_id(id)` | `std::optional<Action>`; empty for -1 or an unknown id |
| `ibc::name(action)` | `"idle"`, `"attack"`, ... |
| `ibc::cost(action, rules)`, `ibc::damage(action, rules)` | energy it costs, damage it does when it lands |
| `ibc::has(outcome, ibc::O_HIT)` | whether an outcome has a flag |

The flags are `O_REBOOTING`, `O_UNAFFORDABLE`, `O_MOVED`, `O_MOVE_BLOCKED`, `O_LANDED`, `O_HIT`, `O_BLOCKED`,
`O_WAS_BLOCKED`, `O_WHIFFED`, `O_BLOCK_FAILED`, `O_KNOCKED_BACK`, `O_REBOOT_START`, `O_KO` and
`O_ADVANCED`; their names are in `ibc::OUTCOME_NAMES`. The header also has every other constant of the ABI:
return codes (`OK`, `ERR_*`), action ids (`A_*`) and fuel prices (`FUEL_*`).

## Build options

`ibc build` compiles with `-std=c++20 -Wall`, and `-O2` unless you pass `--debug`. Exceptions are off
(`-fno-exceptions`), which gives smaller and cheaper wasm. To turn them on, put an `ibc.toml` in the bot
directory:

```toml
[cpp]
exceptions = true
```

Headers in the bot's `include/` directory are on the include path too. The standard library is there, but
avoid `<iostream>` and `printf`: they make a bot large for nothing, and `ibc::log` does the job.

The game is in [RULES.md](../../docs/RULES.md) and the calls and their fuel prices in
[ABI.md](../../docs/ABI.md).

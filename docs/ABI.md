# What a bot sees: the ABI

A bot is a WebAssembly module (`wasm32-wasip1`). It exports `_start` and `memory`, and it runs for the whole
match: `_start` is a loop that reads the state, chooses an action and ends its turn. The SDKs write that loop
for you; this page is for people writing an SDK or reading one.

The source of truth is the ABI crate, [`game/abi/src/lib.rs`](../game/abi/src/lib.rs). From the first
release, changes to it are additive: new fields go at the end of a record and new ids after the last one.

## Host calls

Imports come from module `ibc`. Every argument is an `i32` and every call returns one `i32`: `0` (`OK`) or a
length on success, a negative error code otherwise. Fuel is charged before the call runs.

| Import | Fuel | |
|---|---|---|
| `end_turn()` | free | Finish this turn. Returns when the next turn starts. |
| `fuel_remaining() -> i64` | free | Fuel left this turn. |
| `log(ptr, len) -> i32` | free | Append bytes to this robot's log. |
| `state(ptr, cap) -> i32` | 200 | Write a `State` record. |
| `history(turn, ptr, cap) -> i32` | 200 | Write the `TurnRecord` of a finished turn (`0 .. state.turn - 1`). |
| `rules(ptr, cap) -> i32` | 200 | Write the `Rules` record. |
| `act(action) -> i32` | 100 | Choose this turn's action. The last call of a turn counts. |

A record call writes at most `cap` bytes and returns how many it wrote, so a bot built against an older,
shorter record reads the part it knows.

| Code | Value | |
|---|---|---|
| `OK` | 0 | |
| `ERR_BAD_ARG` | -1 | An unknown action, or a turn that has not been played. |
| `ERR_BAD_PTR` | -2 | The pointer and length are not inside the bot's memory. |
| `ERR_NOT_ALLOWED` | -3 | The robot is rebooting, the match is over, or it has already called `act` 4 times this turn. |

## Actions

| Id | Name | Id | Name |
|---|---|---|---|
| 0 | `idle` | 4 | `charged_attack` |
| 1 | `attack` | 5 | `charged_feint` |
| 2 | `block` | 6 | `forward` |
| 3 | `feint` | 7 | `back` |

A robot that never calls `act` in a turn idles.

## Records

Records are sequences of little-endian `i32`.

**`State`**: `turn`, `side`, then two `RobotInfo`, yours (`me`) and the `opponent`'s.

- `turn` is the turn being played, from 0.
- `side` is 0 if you started on the left (your forward is +1 tile) and 1 if on the right (forward is -1).

**`RobotInfo`**: `pos`, `hp`, `energy`, `reboot`, `last_action`, `last_outcome`.

- `pos` is the tile, 0 at the left wall.
- `reboot` is the number of turns the robot still loses, the coming one included; 0 means it acts this turn.
- `last_action` is the action it chose last turn, or -1 on the first turn.
- `last_outcome` is what happened to it last turn (outcome flags, below).

**`TurnRecord`**: `turn`, `my_action`, `opponent_action`, `my_outcome`, `opponent_outcome`, `my_damage`,
`opponent_damage`, `my_pos`, `opponent_pos`.

- The actions are what each robot chose (idle if its bot never called `act`). If the action did not
  happen, the outcome says why (`rebooting`, `unaffordable`).
- Damage is what each robot took. Positions are after the turn.

**`Rules`**: `arena_width`, `start_gap`, `max_hp`, `max_energy`, `energy_regen`, `max_turns`, `reboot_turns`,
`reboot_energy`, `block_fail_cost`, then `cost[8]` and `damage[8]`, indexed by action id, then `block_gain`,
then `drain[8]`, indexed by action id: the energy the opponent loses when the action succeeds.

## Outcome flags

An outcome is a set of bits: what happened to one robot in one turn.

| Bit | Name | The robot... |
|---|---|---|
| 0 | `rebooting` | lost the turn to a reboot |
| 1 | `unaffordable` | chose an action it could not pay for, and idled |
| 2 | `moved` | moved one tile by its own action |
| 3 | `move_blocked` | tried to move and could not |
| 4 | `landed` | did damage with its attack or feint |
| 5 | `hit` | took damage |
| 6 | `blocked` | stopped an attack with its block, and gained energy |
| 7 | `was_blocked` | had its attack stopped by a block |
| 8 | `whiffed` | attacked or feinted and hit nothing |
| 9 | `block_failed` | blocked no attack, and paid for it |
| 10 | `knocked_back` | was pushed back a tile by a hit |
| 11 | `reboot_start` | reached 0 energy and starts rebooting |
| 12 | `ko` | reached 0 HP |
| 13 | `advanced` | landed a strike and stepped forward onto the tile the robot it knocked back left |

## Fuel, memory and other limits

Each bot gets a fuel budget every turn (`fuel_per_turn` in [`rules/duel.toml`](../rules/duel.toml)). Fuel is
a deterministic count of the wasm instructions executed, plus the price of each host call. A bot that runs
out is paused where it is and resumes next turn with a new budget; unused fuel is not carried over.

A bot's memory (`memory_bytes`) and call stack depth (`stack_limit`) are capped. A bot that exceeds them, or
traps, or returns from `_start`, has crashed: its robot idles for the rest of the match.

Fuel and memory are multiplied per language (the `[[language]]` rows of the rules file), so that an
interpreted language is not at a disadvantage against a compiled one.

## WASI

A bot may import the usual `wasi_snapshot_preview1` functions a standard library needs. What matters:

- `fd_write` to stdout or stderr appends to the robot's log (100 fuel per buffer).
- `random_get` returns seeded random bytes (50 fuel per 8 bytes): the same match seed gives the same bytes.
  Each robot's stream is derived one-way from the seed and its side, so it reveals neither the seed nor the
  opponent's bytes.
- `clock_time_get` returns the turn number as milliseconds. There is no real clock.
- There is no filesystem and no network.

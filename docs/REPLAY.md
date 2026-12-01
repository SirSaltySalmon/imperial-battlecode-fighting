# Replays (`.ibcr`, format 3)

A replay holds everything needed to re-simulate a match without the bots: the scenario, the rules, the seed
and the inputs of every tick, with the state hashes after every step. Next to that it carries what each
team's bot produced that is not a simulation input: logs and fuel per turn. That part is private to the
team, and a replay can be redacted so it only has one team's private data, or none.

The container is the platform's and knows no game: an input is the game's own bytes under the unit that made
it, marked public or private, and a reader re-simulates it with a game that implements `ibc_game::Game`
(`ibc_replay::verify::<G>`). The platform says "tick" and "unit"; in Duel a tick is one turn and a unit is
one robot (unit 0 is team A's robot, unit 1 team B's). What Duel puts in a replay is under [Duel in a
replay](#duel-in-a-replay); the JSON a viewer or tool reads is under [Frames](#frames), [The game
summary](#the-game-summary) and [The rules](#the-rules).

Code: `platform/replay` (format, verification, redaction), `platform/runner` (recording),
`game/engine/src/game.rs` (Duel's inputs and rules source), `game/engine/src/report.rs` (the JSON),
`game/engine-wasm` (the viewer's loader).

## What is public and what is private

| In every replay | Private to the team (removed by redaction) |
|---|---|
| scenario, rules, seed, result | private inputs (Duel has none) |
| every public input of both teams, in order | the team's memory hash per tick |
| bot crashes (`Fault`) | logs: what the bot wrote to `ibc.log`, stdout or stderr, per turn |
| the world hash per tick | fuel used per turn, and whether the turn ran out of fuel |
| | debug drawings (`debug_draw`) per tick, for games that have them (Duel has none) |
| | the bot's name and module hash in the header (they would let others count the team's versions); a redacted side reads `A` or `B` and an empty hash |

Every action stays public, so behaviour can be watched and imitated; what is protected is the bot's logs.
Workers see both modules, so this assumes trusted workers.

## Inputs

A tick's inputs are what re-simulation needs to reach the state the bots left, and no more: what the game
accepted (`Game::take_recorded`), in the order it must be re-applied (`Game::apply_recorded`). A call the game
refused changed nothing, so it is not stored. A private input may change only its team's memory hash (below),
which is what lets a replay drop it and still verify. A fault splits a tick: what came before it is stored
before the `Fault` event.

## Duel in a replay

| | |
|---|---|
| Inputs | One public input per accepted `act`: a single byte, the action id (`A_*`). A bot that calls `act` several times in a turn leaves one input per call, in order; the last one is the action. A refused call (`ERR_*`) leaves none. |
| Private inputs | None. Both memory hashes are always 0, so redaction removes logs and fuel only. |
| Scenario | None: the text is empty and `scenario_hash` is `0000000000000000`. A match given a scenario is refused (`Duel has no maps`). |
| Rules | One source named `duel`: the text of `rules/duel.toml` the match was played under. |
| Debug drawings | None. |
| Unit and team | Unit 0 is team A's robot (side 0, left), unit 1 team B's (side 1, right). `team_size` is 1. |

Duel's `Game::recorded_json` describes an input as `["act", "<action name>"]`. `ibc replay records` lists
private inputs only, so for Duel its `mem` list is always empty; the actions are in the frames.

## Split state hash

The per-tick hash is three numbers (`ibc_game::StateHashes`):

- `world`: every state field that affects simulation and that no private input can change;
- `memory[0]`, `memory[1]`: what one team's private inputs can change. A game with no private inputs, like
  Duel, leaves them 0.

Verification checks the world hash on every tick and the memory hash of every team that is not redacted.
Tampering with a kept team's private input fails verification; removing a team's private inputs only
verifies if the file says that team is redacted, and then nothing about its memory is claimed.
`Game::state_hash()` (summaries, goldens) is the three combined with FNV-1a.

Duel's world hash covers the turn number, both robots (position, HP, energy, reboot, fault flag, the action
chosen so far this turn) and a running hash of every finished turn (`Match::state_hashes`).

Logs, fuel and debug drawings never feed any hash.

## Header

One JSON line (`ibc_replay::Header`):

| Field | |
|---|---|
| `engine_version`, `ruleset_hash`, `seed`, `wasmtime_version`, `abi_version`, `result` | what was played and how it ended. `result` is `{winner, score, ticks, finished}` |
| `scenario`, `scenario_hash` | the scenario text `Game::new` was given and `Game::scenario_hash` of it: for Duel `""` and `"0000000000000000"` |
| `bots` | team A, team B: `name`, `sha256`, `fuel_multiplier` (applied), `language` and `memory_multiplier` (applied) |
| `team_size` | units per team: unit ids `0..team_size` are team A, the next `team_size` team B. Lets anyone redact without the game. 1 for Duel |
| `redacted` | `[bool, bool]`: teams whose private data was removed |
| `rules` | `[{name, text}, ...]`: the texts the rules were parsed from, in order (`Rules::sources`; for Duel one, `duel`). Omitted if the recorder could not vouch for them (rules changed in code after parsing) |

Re-simulation uses the header rules when present (they must hash to `ruleset_hash`), else the reader's
built-in rules (which must). So a replay stays verifiable and drawable after the built-in rules change, as
long as the engine version is the same. The viewer reads its numbers from these rules too.

Example (`random` against `random`, seed 7; the rules text is cut short):

```json
{"engine_version": "0.1.0", "ruleset_hash": "943abf840e7a744d", "scenario_hash": "0000000000000000",
 "scenario": "", "seed": 7, "wasmtime_version": "51.0.0", "abi_version": 1,
 "bots": [{"name": "random", "sha256": "9827cd84...", "fuel_multiplier": 1.0, "language": "rust",
           "memory_multiplier": 1.0}, {"name": "random", ...}],
 "result": {"winner": null, "score": [90, 90], "ticks": 200, "finished": true},
 "team_size": 1, "redacted": [false, false], "rules": [{"name": "duel", "text": "# Duel: every number..."}]}
```

## Bytes

```text
"IBCR" | u32 LE format version (3) | raw DEFLATE(header JSON '\n' body)

body = varint tick_count, then per tick:
  varint event_count, events:
    0x00 Input     varint unit, varint len, bytes   (public)
    0x01 Input     varint unit, varint len, bytes   (private to the unit's team)
    0x02 Fault     varint unit
  u64 LE world hash
  for team A, then team B, unless the header marks it redacted:
    u64 LE memory hash
    varint record_count, records:
      0x00 Log   varint unit, varint len, bytes      (the unit's log output during this tick's turn)
      0x01 Fuel  varint unit, varint used, u8 0|1    (1: the turn ran out of fuel)
      0x02 Draw  varint unit, varint kind, zigzag x0, y0, x1, y1, varint color
```

Records of tick `t` were made by bots looking at frame `t` (the state before the step), so the viewer shows
them with that frame. Readers accept format 3 only.

## Commands

```
ibc replay verify FILE                  # full or redacted; says which teams' memory was not checked
ibc replay dump FILE                    # re-simulates and prints one frame per line (below)
ibc replay info FILE                    # the header
ibc replay records FILE                 # logs, fuel and private inputs as JSON
ibc replay redact IN OUT --keep A|B|none
```

`ibc replay records` prints `{"redacted", "logs", "fuel", "draws", "mem"}`: per tick and unit, the logs
(`[tick, unit, "text"]`), the fuel (`[tick, unit, used, out_of_fuel]`) and the drawings, and in `mem` the
private inputs as the game describes them (`Game::recorded_json`). `ibc run --frames` also writes the frames
to `frames.jsonl` next to the replay.

## Frames

A frame is the state before turn `turn` is played, with the turn that led to it (`report::frame`,
`Game::frame_json`). `ibc replay dump` prints one per line, the viewer's engine build produces the same
bytes, and a match of N turns has N + 1 frames (0 to N).

| Field | |
|---|---|
| `turn` | the turn about to be played, from 0; in the last frame, the number of turns played |
| `width` | `arena_width` |
| `finished` | the match is over |
| `winner` | 0 or 1 once the match is over and someone won; `null` while it runs and for a draw |
| `robots[i]` | robot 0, then robot 1: `pos` (tile, 0 at the left wall), `hp`, `energy`, `reboot` (turns of reboot left), `faulted` (its bot crashed) |
| `last` | the turn just played, `null` in frame 0: `turn`, and per robot `actions` (the `A_*` id chosen), `outcomes` (the `O_*` flag set), `damage` (taken), `from` and `to` (tiles before and after) |

Actions and outcomes are numbers; [The rules](#the-rules) gives their names in id and bit order. Example,
frames 5 and 6 of a match:

```json
{"turn":5,"width":10,"finished":false,"winner":null,
 "robots":[{"pos":3,"hp":100,"energy":90,"reboot":0,"faulted":false},
           {"pos":5,"hp":100,"energy":68,"reboot":0,"faulted":false}],
 "last":{"turn":4,"actions":[2,6],"outcomes":[512,4],"damage":[0,0],"from":[3,6],"to":[3,5]}}
{"turn":6,"width":10,"finished":false,"winner":null,
 "robots":[{"pos":3,"hp":90,"energy":94,"reboot":0,"faulted":false},
           {"pos":4,"hp":100,"energy":56,"reboot":0,"faulted":false}],
 "last":{"turn":5,"actions":[6,1],"outcomes":[1060,8208],"damage":[10,0],"from":[3,5],"to":[3,4]}}
```

In turn 4 robot 0 blocked with nothing coming (`512`, `block_failed`) and robot 1 stepped forward (`4`,
`moved`). In turn 5 robot 0 stepped forward into range and robot 1 attacked: robot 0 is `moved`, `hit` and
`knocked_back` (`4 + 32 + 1024`) and ends the turn on the tile it started from, robot 1 `landed` and
`advanced` onto the tile robot 0 left (`16 + 8192`). (The dump prints each frame on one line; it is wrapped
here.)

## The game summary

`Game::summary_json` (`report::summary`): how the match ended and, per robot, what it chose and what
happened to it. It is the `game` field of `summary.json` (next section) and what the viewer's stats read.

| Field | |
|---|---|
| `end` | `ko` (one robot at 0 HP), `double_ko` (both on the same turn), `turn_limit`, or `unfinished` (stopped early with `--max-ticks`) |
| `turns` | turns played |
| `hp` | each robot's HP at the end |
| `robots[i].actions` | per action name, the turns the robot chose it. A turn lost to a reboot counts as `idle`; an unaffordable action counts as the action chosen |
| `robots[i].landed`, `hit`, `blocked`, `was_blocked`, `whiffed`, `block_failed`, `unaffordable` | the turns on which the outcome flag of that name was set ([ABI.md](ABI.md), "Outcome flags") |
| `robots[i].turns_rebooting`, `reboots` | turns with `rebooting`, and turns with `reboot_start` |
| `robots[i].knocked_back`, `advanced`, `moved`, `move_blocked` | the turns on which the outcome flag of that name was set |
| `robots[i].damage_dealt`, `damage_taken` | damage the robot did to the other, and damage it took |

The engine writes the fields in the order above; `summary.json` prints them sorted by name. A reader must
not depend on the order. Example (two starter bots, seed 1, which knock each other out on turn 20; robot 1
is the same and is left out):

```json
"game": {"end": "double_ko", "turns": 20, "hp": [0, 0],
         "robots": [{"actions": {"idle": 0, "attack": 10, "block": 0, "feint": 0, "charged_attack": 0,
                                 "charged_feint": 0, "forward": 10, "back": 0},
                     "landed": 10, "hit": 10, "blocked": 0, "was_blocked": 0, "whiffed": 0,
                     "block_failed": 0, "unaffordable": 0, "turns_rebooting": 0, "reboots": 0,
                     "knocked_back": 10, "advanced": 0, "moved": 10, "move_blocked": 0,
                     "damage_dealt": 100, "damage_taken": 100}, ...]}
```

## The rules

`report::rules`: the ruleset as one JSON object. `ibc rules` prints it for the built-in rules, and the
viewer's engine build gives it for the rules a replay was played under.

| Field | |
|---|---|
| `arena_width`, `start_gap`, `max_hp`, `max_energy`, `energy_regen`, `max_turns`, `reboot_turns`, `reboot_energy`, `block_fail_cost`, `block_gain` | the numbers of `rules/duel.toml`, as the `Rules` record of [ABI.md](ABI.md) has them |
| `cost`, `damage`, `drain` | eight numbers each, indexed by action id |
| `fuel_per_turn`, `memory_bytes`, `stack_limit` | the bot limits, before any language's multiplier |
| `actions` | the action names, in id order |
| `outcomes` | the outcome flag names, in bit order |

```json
{"arena_width":10,"start_gap":2,"max_hp":100,"max_energy":100,"energy_regen":4,"max_turns":200,
 "reboot_turns":2,"reboot_energy":50,"block_fail_cost":14,"block_gain":14,"cost":[0,16,0,14,30,20,0,0],
 "damage":[0,10,0,8,22,18,0,0],"drain":[0,0,14,0,20,20,0,0],"fuel_per_turn":20000,"memory_bytes":16777216,"stack_limit":65536,
 "actions":["idle","attack","block","feint","charged_attack","charged_feint","forward","back"],
 "outcomes":["rebooting","unaffordable","moved","move_blocked","landed","hit","blocked","was_blocked",
             "whiffed","block_failed","knocked_back","reboot_start","ko","advanced"]}
```

The values in this example are those of one version of the ruleset; `rules/duel.toml` holds the current
ones.

## Match summary (`summary.json`)

Written next to the replay by `ibc run`, `ibc run-batch` and the worker (`ibc_replay::Summary`), so a finished
match can be counted without re-simulating it. Deterministic: no times, no paths.

| Field | |
|---|---|
| `outcome`, `winner`, `score`, `ticks` | `"a"`, `"b"`, `"draw"` or `"unfinished"`; 0, 1 or null; each robot's HP; turns played |
| `teams[i]` | team A, then team B: `name`, `wasm_sha256`, `fuel_multiplier`, `language`, `memory_multiplier`, `faults` (count) and `fuel` |
| `faults` | every bot crash: `{unit, team, tick, reason}` |
| `seed`, `engine_version`, `wasmtime_version`, `abi_version`, `ruleset_hash`, `scenario_hash` | what was played (`scenario_hash` is the header's: `0000000000000000` for Duel) |
| `final_state_hash`, `replay_sha256` | `Game::state_hash()` after the last tick (it covers the seed); SHA-256 of `replay.ibcr` |
| `game` | the game summary above |

`teams[i].fuel`: `total` used, `granted` (the sum of the turn budgets), `turns`, `out_of_fuel_turns`,
`max_per_tick` (all the team's units in one tick), `max_unit_turn` (one unit in one turn; with one robot a
side the two are equal), and `turn_p50`, `turn_p90`, `turn_p99`: nearest-rank percentiles of the fuel the
bot used in one turn, over every turn it took.

```json
{"outcome": "draw", "winner": null, "score": [0, 0], "ticks": 20,
 "teams": [{"name": "starter", "wasm_sha256": "ef917319...", "fuel_multiplier": 1.0, "language": "rust",
            "memory_multiplier": 1.0, "faults": 0,
            "fuel": {"total": 7588, "granted": 40000000, "max_per_tick": 843, "max_unit_turn": 843,
                     "turns": 20, "out_of_fuel_turns": 0, "turn_p50": 355, "turn_p90": 355,
                     "turn_p99": 843}}, ...],
 "faults": [], "seed": 1, "engine_version": "0.1.0", "wasmtime_version": "51.0.0", "abi_version": 1,
 "ruleset_hash": "943abf840e7a744d", "scenario_hash": "0000000000000000",
 "final_state_hash": "d4dbd43a4f4f52d7", "replay_sha256": "dc463f5d...", "game": {...}}
```

## Platform

The coordinator stores the full replay as the record and redacts on request:
`GET /v1/matches/{id}/replay?view=public|team|full`.

| View | Who | Private data kept |
|---|---|---|
| `public` (default) | anyone, no token | none |
| `team` | a team token of a team that played the match | that team's |
| `full` | the admin token | both (the stored bytes) |

A team token on `view=full`, a team that did not play, or the admin token on `view=team` get 403; no token on
`team` or `full` gets 401. A team that played both sides gets both sides' data on `view=team`. A stored file
that does not decode as a replay is a corrupt record (a worker uploaded other bytes, or the blob was damaged):
`public` and `team` answer 500 `replay_corrupt`, and `full` still serves the stored bytes. The last 32 redacted
views are kept in memory, so a popular match is re-encoded once.

Workers never name bots, so the stored header names each side by a module hash prefix (docs/JOBS.md). The
`public` and `team` views replace both names with the current team names; `full` is the stored bytes, so it
keeps the prefixes and still hashes to `replay_sha256`.

Workers read only the blobs of a job they hold a live lease on ([JOBS.md](JOBS.md), `blobs`), but a worker
runs both bots and sees everything they log, so a worker token is as private as the admin token for replay
privacy.

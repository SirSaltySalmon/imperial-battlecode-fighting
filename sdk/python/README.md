# Python SDK for Duel

A Python bot is a directory with `src/main.py`. `ibc build` packs it, with a Python interpreter, into one
wasm module. You need nothing installed but `ibc`: no Python, no pip, no compiler. `src/main.py` defines `turn(state)`, which is called once per turn and returns the action your
robot takes:

```python
import ibc

rules = ibc.rules()          # top-level code runs once, before the first turn


def turn(state):
    if not state.in_range():
        return ibc.FORWARD
    if state.me.energy > rules.cost_of(ibc.ATTACK):
        return ibc.ATTACK
    return ibc.IDLE
```

```
ibc new mybot --lang python          # bots/mybot/src/main.py from the starter
ibc build bots/mybot                 # -> bots/mybot/.ibc/bot.wasm
ibc run bots/mybot                   # one match against the workspace's default opponent
```

`ibc new --lang python --template example` gives a bot that reads the history and counters the opponent's
favourite action. Other modules of your own go next to `main.py` (`src/tactics.py`, imported as
`import tactics`) or in packages (`src/plan/__init__.py`). A build takes about a second, the first one too.
Your sources, file names included, may take up to 256 KiB: far more than a match gives time to start (see
"Fuel and memory").

## The `ibc` module

| Name | |
|---|---|
| `ibc.state()` | the match now; `turn` receives the same object |
| `ibc.rules()` | every number of the game (read once, then cached) |
| `ibc.history(turn)` | the `TurnRecord` of a finished turn (`0 .. state.turn - 1`), or `None` |
| `ibc.last_turn()` | the previous turn's record, or `None` on the first turn |
| `ibc.act(action)` | choose this turn's action now; the runtime calls it with what `turn` returns |
| `ibc.random()`, `ibc.random_below(n)` | seeded random numbers: a 32-bit int, an int in `0 .. n-1` (0 if `n` is 0) |
| `ibc.log(text)` | a line in your robot's log (`print` also writes there) |
| `ibc.fuel_remaining()` | fuel left in this turn |
| `ibc.action_name(a)`, `ibc.outcome_names(flags)` | names for logging: `"attack"`, `["landed", "hit"]` |

Actions are ints: `IDLE, ATTACK, BLOCK, FEINT, CHARGED_ATTACK, CHARGED_FEINT, FORWARD, BACK`, all in
`ibc.ACTIONS`. Outcome flags are bits: `O_REBOOTING, O_UNAFFORDABLE, O_MOVED, O_MOVE_BLOCKED, O_LANDED, O_HIT,
O_BLOCKED, O_WAS_BLOCKED, O_WHIFFED, O_BLOCK_FAILED, O_KNOCKED_BACK, O_REBOOT_START, O_KO, O_ADVANCED`; test
one with `record.my_outcome & ibc.O_HIT`.

| Object | Attributes |
|---|---|
| `State` | `turn`, `side` (0: you started on the left), `me`, `opponent`; `distance()`, `in_range()`, `room_behind(rules)`, `opponent_room_behind(rules)` |
| `Robot` (`state.me`, `state.opponent`) | `pos`, `hp`, `energy`, `reboot` (turns of reboot left), `last_action` (-1 before the first turn), `last_outcome` |
| `TurnRecord` | `turn`, `my_action`, `opponent_action`, `my_outcome`, `opponent_outcome`, `my_damage`, `opponent_damage`, `my_pos`, `opponent_pos` |
| `Rules` | `arena_width`, `start_gap`, `max_hp`, `max_energy`, `energy_regen`, `max_turns`, `reboot_turns`, `reboot_energy`, `block_fail_cost`, `cost`, `damage` and `drain` (lists by action), `block_gain`; `cost_of(a)`, `damage_of(a)` |

The names are the Rust SDK's. The game is in [RULES.md](RULES.md) and the calls and their fuel prices in
[ABI.md](ABI.md).

`turn` returning `None` keeps the action an earlier `ibc.act` call of the turn chose, and idles if there was
none: a bot that may run out of fuel can `ibc.act` a safe action first and then keep thinking. Module-level variables keep state between turns (use `global` to rebind one
inside `turn`). Reading one history record a turn and keeping counts, as the example bot does, is far cheaper
than re-reading the whole history every turn.

## When something goes wrong

- **An exception in `turn`**: the robot's log gets `turn N: turn(state) raised an error` and the traceback,
  and the robot idles that turn. The next turn calls `turn` again as usual.
- **An error while importing** (a syntax error, an exception in top-level code): the log says `your bot
  failed to start`, with the traceback, and the robot idles for the whole match. A syntax error is only found
  here, on the first turn of the first match, so run one match (`ibc run`) after every build and read the log.
- **`turn` returns something that is not an action**: logged, and the robot idles that turn.
- **An import of a module that does not exist**: `ibc build` fails and names the file, line and module.
  An import inside a `try:` block is left to run time, so `try: import x` with `except ImportError:` works.
- **Out of fuel**: the bot is paused and continues next turn, as for any language; the robot idles if `turn`
  had not returned yet.

## Fuel and memory

A Python bot gets 25 times the fuel of a Rust or C++ bot per turn and twice the memory (the `python` row of
`rules/duel.toml`): 500,000 fuel a turn. Interpreted code is still much slower than compiled code: a Python
port of the Rust `random` bot spends about 32,000 fuel a turn where the Rust one spends about 400, 77 times
as much. A history-reading bot like the example spends about 70,000. One that re-reads all 200 turns of
history every turn needs up to 760,000, more than the budget, so it runs out of fuel late in a match: fold
each finished turn into your own counts instead, as the example does.

Start-up does not fit in one turn: about 8 million fuel to start the interpreter and load `ibc`, plus about
15,000 per line of your source to compile it. The bot is out of fuel, and its robot idles, until that is
paid: about the first 17 turns of every match for a short bot, and one turn more for every 33 lines.

## What Python this is

Bots run on [pocketpy](https://github.com/pocketpy/pocketpy) 2.2.0, a small Python 3 interpreter written in
C (https://github.com/pocketpy/pocketpy/releases/tag/v2.2.0, under the MIT licence, which ships with the SDK).
It is not CPython. Everything below was checked by running it in a bot.

**Modules you can import**: `array2d`, `base64`, `bisect`, `builtins`, `cmath`, `collections` (`deque`,
`Counter`, `defaultdict`), `dataclasses`, `datetime`, `dis`, `easing`, `enum`, `functools` (`reduce`, `cache`,
`lru_cache` with an int `maxsize`), `gc`, `heapq`, `importlib`, `inspect`, `json`, `long_v1`, `math`,
`operator`, `pickle`, `picoterm`, `pkpy`, `random`, `stdc`, `sys`, `time`, `traceback`, `typing`,
`unicodedata`, `vmath`, and `ibc`.

**Not available**: everything else, including `os`, `io`, `re`, `itertools`, `copy`, `string`, `struct`,
`abc`, `array`, `fractions`, `decimal`, `statistics`, `textwrap`, `threading`, `asyncio`, and every
third-party package (no numpy, no pip). There are no files, sockets, threads or `async`.

**Works**: classes with inheritance, `super()`, properties, `staticmethod` and `classmethod`, decorators,
`__slots__`, operator methods, generators and `yield from`, list, dict and set comprehensions, lambdas,
`*args` and `**kwargs`, keyword arguments with defaults, star unpacking, `with`, `try`/`except`, `match`
with literal cases, the walrus operator, f-strings with format specs, `str.format`, type hints, `global`, `eval` and `exec`,
`dataclasses`, `enum`, dicts that keep insertion order.

**Differs from CPython**:

- Ints are 64-bit and wrap silently: `2 ** 100` is `0`, `9223372036854775807 + 1` is negative.
- `None` is not hashable: `{None: 1}` and `d.get(None)` raise `TypeError`.
- No `try`/`finally`, no `else` on `try`, no `raise ... from`, no `nonlocal`, no keyword-only or
  positional-only parameters, no `f"{x=}"`.
- `match` cases are literals only: no capture, sequence or class patterns (`case (a, b):` fails).
- No generator expressions: write `sum([x for x in xs])`, not `sum(x for x in xs)`.
- `%` formatting takes only plain `%d`, `%s`, `%r` and the like: no widths or precisions (`"%.2f"` fails); use
  f-strings or `str.format` (`f"{x:.2f}"`).
- Missing built-ins and methods: `pow`, `frozenset`, `str.isdigit`, `dict.setdefault`, the `default=` of
  `max` and `min`, `filter(None, ...)`, `obj.__class__` (use `type(obj)`).
- A class that defines `__eq__` must also define `__ne__`.
- `round(2.5)` is `3` (CPython rounds halves to even: `2`).
- `random` and `time` work, but `random`'s default seed is the same in every match: use `ibc.random()`,
  which follows the match seed.

When in doubt, try it: `ibc.log(repr(x))` and one `ibc run` show what the interpreter does.

## How it is built

The participant-facing contract is the `ibc` module and `turn(state)` in `src/main.py`, not the interpreter.
The interpreter is compiled once per `ibc` version, by its maintainers, into a wasm module that `ibc` carries
inside it: pocketpy, `runtime/main.c` (the turn loop and the native half of `ibc`) and `runtime/ibc.py` (the
Python half). That module keeps a buffer of 256 KiB, filled with zeros, for a bot's files. `ibc build` checks
your imports, then writes every `src/**/*.py` (path and text, sorted by path) into that buffer, as one more data
segment of the module. Nothing is compiled on your machine, and the module is a function of your `ibc` version
and your sources alone: the same sources give the same bytes everywhere.

`ibc build --debug` gives the same code, so the same fuel, and keeps the interpreter's function names (the
wasm name section), which only matter if the interpreter itself crashes. Your own errors come as Python
tracebacks in the robot's log either way.

A different interpreter (CPython, for example) can replace or sit beside this runtime without changing a bot.

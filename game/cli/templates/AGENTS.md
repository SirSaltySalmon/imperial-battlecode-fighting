# Brief for a coding agent

This is a workspace for Duel, a deterministic 1v1 fighting game between two robots. Your job is to write a
bot that wins. Each bot is a directory under `bots/`; `ibc build` compiles it to WebAssembly and `ibc run`
plays it against another bot. This file is `sdk/docs/AGENTS.md` in the workspace; paths below are from the
workspace root.

## Read first

1. [sdk/docs/RULES.md](../../../docs/RULES.md): the game. Short; read all of it. Every number is in
   [sdk/docs/duel.toml](../../../rules/duel.toml), and `ibc rules` prints them as a table.
2. [sdk/rust/README.md](../../../sdk/rust/README.md) (or [sdk/cpp/README.md](../../../sdk/cpp/README.md),
   [sdk/python/README.md](../../../sdk/python/README.md)): the API a bot uses.
3. `bots/rust-starter/src/main.rs` (or `bots/cpp-starter/src/main.cpp`, `bots/py-starter/src/main.py`): a
   working bot to start from. The three are the same bot, and each uses every call of its SDK once.
4. [sdk/docs/ABI.md](../../../docs/ABI.md) when you need the exact records, outcome flags or fuel prices.

Do not edit `sdk/`: `ibc init` overwrites it. The docs and the rules file there are reference copies; editing
the rules changes nothing, the engine has its own copy.

## The loop

```
ibc build bots/NAME                      # compile; fix every error before going on
ibc run bots/NAME bots/OTHER --seed 1    # one match; prints the winner, HP and the replay path
ibc report                               # out/run/replay.ibcr turn by turn, then the match totals
ibc view                                 # the same match in the browser, for a human
```

`ibc run` writes `out/run/` (`-o DIR` for another directory): `replay.ibcr`, `summary.json` and each bot's
log (`team-a.log`, `team-b.log`, written with `ibc::log!`). `ibc report [REPLAY]` reads `out/run/replay.ibcr`
when given no file. Useful options:

- `ibc report --perspective a` (or `b`): columns `me` and `opponent` instead of `a` and `b`.
- `ibc report --turns 40..60`: only those turns, both included. The totals are always for the whole match.
- `ibc report --json`: one JSON object (`turns`, `robots`, `winner`, `end`), easier to parse than the table.

Bot A (the first bot named) is robot 0, on the left. In the report, `dmg` is damage taken that turn, and
pos, hp and energy are after the turn.

## Comparing two bots fairly

One match says little. Matches are deterministic: the same bots and seed always give the same match, so a
rerun teaches nothing. To learn something, vary the seed and the side:

```
ibc run bots/new bots/old --seed 1 -o out/n1      # new on the left
ibc run bots/old bots/new --seed 1 -o out/o1      # new on the right
```

For many matches at once, write a manifest, one match per line (`botA botB seed outdir`, paths relative
to the manifest file), and run it with `ibc run-batch`:

```
# vs.txt, in the workspace root
bots/new bots/old 1 out/n1
bots/old bots/new 1 out/o1
bots/new bots/old 2 out/n2
bots/old bots/new 2 out/o2
```

`ibc run-batch vs.txt` prints one result line per match (`A (new) wins 64-0 in 41 ticks`); each
directory has its own `replay.ibcr` for `ibc report`. Play at least 10 seeds on each side before you
decide a change helped, and count wins and losses, not single matches. Keep the old version of a bot
(`ibc new old`, copy the code in) so you always have something to compare against.

What else to test against: the starters of the other languages are fair first opponents, and so is every
old version of your own bot. The bot that beats only one opponent has learned that opponent, not the game.

## Determinism

The same bots and seed give the same match on every machine, so a bug you see once you can see again:
rerun the same command, add `ibc::log!` lines, and read `team-a.log`. `ibc::random_below(n)` gives random
numbers from the seed, so random play replays exactly too. There is no clock and no file or network
access in a bot.

## Limits

- **Fuel**: 20,000 per turn (`ibc rules` has the current number), counted in wasm instructions plus
  each host call's price (`state`, `history` and `rules` 200, `act` 100). Unused fuel is lost. A bot that
  runs out is paused where it is and goes on next turn; if it had not chosen an action yet, its robot
  idles. The report's `fuel` column and its `out-of-fuel turns` row show it. A simple bot uses about 1,000 a
  turn. Reading the whole history every turn (up to 200 calls, 40,000 fuel) does not fit: read the turn
  that just finished and keep your own counts.
- **Memory**: 16 MiB per bot, stack included. Store what you learn in the bot's struct: it lives for the
  whole match.
- **Crashes**: a bot that panics or traps idles for the rest of the match. The report marks the turn
  `FAULT` and the log says why.

## Common mistakes

- **Acting while rebooting.** For the turns after its energy hits 0 a robot does nothing, whatever the bot
  returns (`state.me.reboot > 0`). Do not count those turns as things your plan did.
- **Spending to exactly 0 energy.** 0 energy starts a reboot: two lost turns in which the opponent hits
  freely. Keep an action's cost below your energy, and remember a block that stops nothing costs
  `rules.block_fail_cost` (14), so blocking on low energy can reboot you too. The opponent can also drain
  you to 0: a charged strike that lands takes `rules.drain[charged_attack]` (20) and a block that stops
  your attack takes `rules.drain[block]` (14) on top of what the attack cost.
- **Standing on your wall.** With its wall behind it a robot cannot step back out of range, so it cannot
  make a strike miss: `Back` does nothing. (A robot that is hit stays in range anywhere, because the
  striker follows it.) `state.room_behind(&rules)` is the room you have.
- **Reading the wrong turn.** `ibc::history(t)` works for finished turns only, `0 .. state.turn - 1`;
  the current turn returns `None`.
- **Assuming the side.** Forward is +1 tile on the left (`side` 0) and -1 on the right. Use `Action::Forward`
  and `Action::Back`, which are relative, and test from both sides.
- **Changing two things at once.** Make one change, compare on many seeds and both sides, keep it only if
  it wins more.

## Submitting

`ibc login`, then `ibc submit bots/NAME`; `ibc ladder` shows the standings. [sdk/docs/PARTICIPANTS.md](../../../docs/PARTICIPANTS.md)
has the rest of the workflow.

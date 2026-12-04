# Glossary

The exact meaning of the words used in this repository, its docs, the API and the replays. People and AI
agents should use these words this way and no other; where two words name the same thing, the preferred one
is first.

This file holds words, not numbers. Every number of the game is in the ruleset, [duel.toml](../rules/duel.toml)
(`ibc rules` prints them); every id and flag is in the [ABI crate](../game/abi/src/lib.rs).

## Turns and ticks

**Turn.** One step of a match. Both bots choose an action, then the engine plays both at once
(`resolve.rs`, [RULES.md](RULES.md) "How a turn plays out"). Turns count from 0 (`State.turn`). A match lasts
at most `max_turns` turns. "Turn" is also one bot's share of that step: from the moment the host resumes the
bot until it calls `end_turn` or runs out of fuel. Duel has one robot a side, so the two meanings never
differ. `Bot::turn` in the Rust SDK is one turn.

**Tick.** The platform's name for one step of any game (`ibc_game::Game::tick`). In Duel one tick is one
turn, always. The word survives where the platform names things for every game: the replay format (a
replay stores events "per tick"), the runner summary (`ticks`), `ibc run --max-ticks`, the job field
`max_ticks`, and the line `ibc run` prints (`draw 0-0 in 20 ticks`). Use "turn" everywhere else, and write
"tick" only when quoting one of those names.

**Frame.** The state of a match before a turn is played, as JSON (`ibc replay dump` prints them). A
match of N turns has N + 1 frames: frame 0 is the start, frame N the end. Frame `t` also carries the turn
that led to it (`last`).

## The game

**Duel.** The game this repository puts on the platform: a deterministic 1v1 fighting game between two
robots ([RULES.md](RULES.md)). "A game" and "games" in the platform's sense are matches (below); say "Duel"
for the title.

**Robot.** One fighter. Each bot controls one robot for the whole match. Robot 0 starts on the left, robot
1 on the right.

**Arena.** The line of tiles the robots stand on, `arena_width` tiles wide. Duel has no maps: every match is
played in the same arena.

**Tile.** One position in the arena, numbered from 0 at the left wall (`pos`). Two robots never share a
tile and never pass each other.

**Wall.** Each end of the arena. A robot's **own wall** is the one behind it: tile 0 for robot 0, the last
tile for robot 1.

**Side.** Which robot a bot controls: 0 (left, forward is +1 tile) or 1 (right, forward is -1). `State.side`.
Team A of a match plays side 0 and team B side 1. "Playing both sides" means running `A B` and `B A`.

**Forward / back.** Forward is one tile toward the opponent, back one tile toward your own wall. Both are
actions and both are relative to the robot, never to the arena.

**Distance.** Tiles between the two robots' positions (`State::distance`): 1 when they stand on adjacent
tiles.

**Range.** Attacks and feints reach one tile: a robot is **in range** when the distance is 1
(`State::in_range`). Combat happens only in range, after movement.

**Room behind.** Free tiles between a robot and its own wall (`State::room_behind`). With no room behind, a
robot is **against the wall**.

**HP.** A robot's health, from `max_hp` down to 0.

**Energy.** What a robot pays its actions with, from `max_energy` down to 0.

**Regen.** The energy a robot that is not rebooting regains at the end of every turn (`energy_regen`), up
to `max_energy`.

### Actions

**Action.** What a robot does in one turn: one of eight, by id (`A_*`): idle, attack, block, feint, charged
attack, charged feint, forward, back. A bot chooses one with `act`; the last call of a turn counts, and a
bot that does not call it idles.

**Idle.** Do nothing. Free.

**Attack.** Hits a robot in range unless it blocks.

**Block.** Stops an attack. When it stops one it gains `block_gain` energy, up to `max_energy`, and drains
the attacker; when it stops none it **fails** and costs `block_fail_cost` energy.

**Feint.** Hits a robot in range that blocks. Against anything else it does nothing.

**Charged.** The stronger form of an attack or a feint: `charged_attack`, `charged_feint`. It costs more and
does more damage. A charged feint beats a plain feint: only the plain feinter is hit. A charged attack
against a plain attack hits and is hit, but **holds its ground**: it is not knocked back, and it advances.
Against everything else, a charged action behaves as the plain form.

**Move.** Forward or back. Free. A move into a wall or onto the other robot does not happen
(`move_blocked`).

**Strike.** An attack or a feint, plain or charged.

**Unaffordable.** An action that costs more energy than the robot has. The robot idles instead, with no
other penalty (outcome `unaffordable`).

### What happens

**Outcome.** What happened to one robot in one turn: a set of flag bits (`O_*`, [ABI.md](ABI.md) "Outcome
flags"). A frame, a `TurnRecord` and `last_outcome` carry one per robot.

**Hit.** A robot is hit when a strike lands on it: it loses HP (the damage of the strike, `damage[action]`)
and is knocked back while the striker advances, with the exceptions below. The striker's outcome is
`landed`, the target's `hit`.

**Knockback.** A robot that is hit is pushed one tile back (`knocked_back`), unless its own wall is
directly behind it or it holds its ground (its charged attack met a plain attack).

**Advance.** A robot whose strike landed, and that was not knocked back itself, steps one tile forward onto
the tile the robot it knocked back has just left (`advanced`), so the two stay in range. Nobody advances
when the target was not knocked back (its wall was behind it), or when both robots were (two attacks of
equal charge).

**Blocked.** A block stopped an attack: `blocked` for the blocker, which gains `block_gain` energy,
`was_blocked` for the attacker, which is drained.

**Drain.** The energy an action takes from the opponent when it succeeds (`drain[action]`): a strike when
it lands, a block when it stops an attack. Only the charged strikes and the block drain anything. A drain
takes at most what the robot has left; a robot drained to 0 starts rebooting like any other.

**Whiff.** A strike that hit nothing (`whiffed`): any strike out of range, or a feint in range against
anything but a block (a charged feint also lands on a plain feint). An attack in range never whiffs. Its
cost is still paid. **Whiff punishing** is making the opponent whiff (usually by stepping out of range) and
striking while it has spent the energy.

**Clash.** Both robots strike in range on the same turn. Attack against attack hits both: of equal charge,
both are knocked back; a charged attack against a plain one holds its ground and advances. A charged feint
against a plain feint hits only the plain feinter, and two feints of equal charge do nothing. An attack
against a feint hits the feinter.

**Rebooting.** A robot whose energy reaches 0 at the end of a turn starts a reboot (`reboot_start`): it
loses the next `reboot_turns` turns (`rebooting`), then has `reboot_energy`. It can be hit and knocked back
like any other robot. `RobotInfo.reboot` is the number of turns it still loses. "Stun" means the same; say
rebooting.

**KO** (knockout). A robot at 0 HP (`ko`). The match ends that turn.

**Turn limit.** `max_turns`. A match still running after its last turn ends on the turn limit.

**End.** How a match ended (`game.end` in the summary): `ko`, `double_ko` (both reached 0 HP on the same
turn), `turn_limit`, or `unfinished` (stopped early with `--max-ticks`).

**Winner.** After a KO, the robot still standing; after the turn limit, the robot with more HP. A double KO
or equal HP is a **draw**.

**Score.** Each robot's HP at the end (`Game::score`). It is the `score` of a match result, of a summary and
of a job, and what a tournament sums when a pairing is level on games won.

## Bots and their limits

**Bot.** The program a team writes: a `wasm32-wasip1` module that controls one robot for one match. It is
written in Rust, C++ or Python with the SDK of that language.

**Fuel.** The compute budget of a turn: WebAssembly instructions counted by Wasmtime, plus a price for each
host call (`FUEL_*`). Each bot gets `fuel_per_turn` times its language's multiplier every turn. Unused fuel
is lost. A bot that runs out is paused where it is and resumes next turn (**out of fuel**); its robot idles
that turn unless it had already chosen an action.

**Language.** What a bot is written in, as the `ibc.language` section `ibc build` writes into the module. A
`[[language]]` row of the rules multiplies fuel and memory for it (`fuel_milli`, `memory_milli`); a language
with no row gets `default`. Python runs inside the bot's own wasm on an interpreter, so its row allows more.

**Stack limit.** `stack_limit`, the deepest call stack a bot may build, in **stack units**: each call that
has not returned costs its function's parameters + locals + largest operand stack height + 2. Counted in the
module by the runner, so it is the same on every CPU.

**Fault** (crash). A bot that traps, exceeds its memory or stack limit, or returns from `_start` has
faulted. Its robot idles for the rest of the match, and the match goes on. A replay records a `Fault`
event; the summary counts `faults`.

**Log.** What a bot writes with `ibc::log`, stdout or stderr. Private to its team (`team-a.log`,
`team-b.log`, `ibc replay records`).

## Matches and the platform

**Match** (also **game**). One Duel fight played to its end. A match is a pure function of (engine version,
ruleset, bot A, bot B, seed). "Match" is the engine's word (`ibc_engine::Match`, `ibc run`); "game" is the
platform's (the `games` of a series, `IBC_RANKED_GAMES`). They mean the same thing. The trait
`ibc_game::Game` is one match as the platform drives it; `ibc_engine::Match` implements it (exported as
`ibc_engine::Entry`).

**Team** (slot). On the platform, a group of 1 to 4 people who share submissions and a rating, joined by a
join code. In a match, one of the two seats, **A** or **B**: team A plays side 0 (robot 0), team B side 1.

**Seed.** The 64-bit number that, with the patch and the bots, fixes a match. The game itself draws nothing
at random: the seed only seeds the random numbers each bot can ask for, separately per robot and one-way, so
a bot's numbers reveal neither the seed nor the opponent's. Bots that never ask play the same match under
every seed.

**Scenario.** What a match is played in, as text the platform hands the game (`MatchConfig::scenario`,
`ibc_game::Game::new`). Duel has none: its scenario is always the empty text, whose hash is 0. Platform
features about maps (the map pool, map pickers, `ibc maps pull`) exist for games that have them; for Duel the
coordinator runs with `--scenarios none` (`IBC_SCENARIOS=none`).

**Series.** Several matches between the same two submissions. The platform rates, lists and requests series
(`GET series/{id}`). Without maps, the matches of a series differ by seed and by side: the A/B slot alternates
match by match from a coin flip on the series id. A ranked series has `IBC_RANKED_GAMES` matches (default
3).

**Submission.** One uploaded, validated bot of a team. Every submission is kept; the archive is private to
the team.

**Live submission.** The one submission per team that ranked matches, other teams' scrims and tournaments
use. The team chooses it among its submissions; it cannot be unset once set.

**Ranked.** A series the platform schedules itself between live submissions, which changes ratings.

**Scrim** (unranked series). A series a team requests against another team, from a daily quota. It does not
change ratings. It uses the opponent's live submission, or exactly the submission they fielded in an earlier
series against you.

**Ladder.** The ranking of all teams by rating (`GET ladder`, `ibc ladder`).

**Rating.** A team's skill estimate, updated from ranked series. A new team starts at 1500.

**Placement.** The first few ranked series of a new live submission, played back to back as soon as it goes
live, so its rating is near its place within minutes. While placing, a team is **provisional**: the ladder
shows its rating but no tier.

**Tier.** The label for a rating band: Iron, Bronze, Silver, Gold, Platinum, Diamond, Ascendant, Immortal,
Radiant. Display only; matchmaking ignores it.

**Series cap.** The most ranked series a team starts per cap window. A team at its cap can still be drawn as
an opponent, a few series past it, when everyone near its rating is capped too.

**Round.** Only a platform word: one pass of the ranked scheduler (a **scheduler round**, every
`IBC_RANKED_INTERVAL_SECS`), or one stage of a bracket (a **tournament round**). A Duel match has turns,
not rounds.

**Tournament.** A bracket (single or double elimination) run by the organisers on submissions locked at a
set time, seeded from the ladder. Without maps, each pairing plays an odd number of matches.

**Pairing.** One bracket match-up in a tournament round: two teams play the tournament's matches.
**decided_by** records how the pairing was won: `games` (more matches won), `score` (matches level, the
larger score summed over its matches: for Duel, the HP left), or `seed` (both level, the higher seed
advanced; flagged for the organisers). `null` while unfinished.

**Live round.** One of the last rounds of a bracket, counted back from the end, that a tournament holds for
a streamed final (`live_rounds`, 0 by default). Rounds from the end are counted per pairing: 0 for the one
that decides the champion (a grand final and its reset share 0), otherwise one more than the furthest
pairing it feeds. In single elimination 1 holds the final, 2 the semi-finals too; in double elimination 1
holds the grand final, 2 adds the losers final, 3 the top 4.

**Held pairing.** A pairing of a live round. Nothing queues it on its own: an organiser does, when both its
teams are known, and its result stays **sealed** until the organiser reveals it. Every other pairing is
queued as soon as its teams are known and is public as soon as it is decided.

**Sealed.** A held pairing that was queued and is not revealed yet: playing, or decided with nobody but the
organisers able to watch. Its series, matches and replays are for the organisers only (404 to everyone
else, the two teams included), and its result shows nowhere, not even through the next pairing's seats.

**Reveal.** The organiser's step that makes a sealed pairing public: its result, series and matches. The
bracket only moves on revealed results, so a reveal is what fills the next seat; revealing the champion's
pairing finishes the tournament. A revealed result stands.

**Worker.** A machine process (`ibc-worker`) that leases match jobs from the coordinator and plays them with
`ibc`. **Trusted** workers give final results and spot-check untrusted ones.

**Coordinator.** The one always-on service (`ibc-coordinator`): API, job queue, ranked scheduler, ladder,
tournaments, and the web front end and viewer it serves.

**Replay.** A `.ibcr` file: everything needed to re-simulate a match without the bots, with the state hash
after every turn, plus each team's private records. **Verifying** a replay
re-simulates it and compares every hash (`ibc replay verify`).

**Summary.** `summary.json`: the result of a match and its statistics, written next to the replay.

**Workspace.** A participant's directory: a clone of the template repository
(`SirSaltySalmon/ibc-fighting-template`), which is what `ibc init` writes into an empty directory. It holds
the launchers (`ibc`, `ibc.cmd`), the setup scripts, bots under `bots/`, and `sdk/`, which belongs to `ibc`:
the replay viewer, the SDKs, these docs and the rules (`sdk/docs/`), and `sdk/SHA256SUMS`, the checksums of
the `ibc` archives in the template's release. It carries no binaries: `setup.sh` downloads the `ibc` for the
machine into `sdk/bin/`, which git ignores. The file `sdk/VERSION` marks a directory as a workspace and
names the `ibc` that wrote `sdk/`, the one setup downloads.

## Versions

**Engine version.** `version` in the root `Cargo.toml` (`ibc_engine::ENGINE_VERSION`). Names the mechanics.

**Ruleset.** Every tunable number of the game, parsed from [duel.toml](../rules/duel.toml) (`ibc_engine::Ruleset`). A
replay carries its text as one rules source named `duel`.

**Ruleset hash.** 16 hex digits hashed from every number of the parsed ruleset (`Ruleset::hash`). Changes
with any balance change, not with comments or formatting.

**Patch.** The identity a match is played under: engine version, ruleset hash, Wasmtime version and ABI
version (`ibc version --json`). Two binaries with the same patch play every match
identically. Do not use "patch" for a code change in general.

**ABI version.** `ibc_abi::ABI_VERSION`: what bots can see and do ([ABI.md](ABI.md)). From the
first release, grows only by addition.

<!-- developers only: ibc init and llm.md leave out everything below this line -->

## The code

**Platform.** The competition platform: the site and services where teams submit bots and matches are
played. In the code, the part of it that serves any bot game and names none: the crates under `platform/`
(the bot runner, replays, the coordinator, the worker, ratings, the seam `ibc-game` and the test game). It
meets a game only through `ibc_game::Game` and, outside a game, `ibc_game::GameInfo`. A platform crate
depends on platform crates only (`cargo xtask deps`).

**Binding** (app). A crate that puts the game on the platform and so depends on both: the binaries under
`apps/` (`ibc`, and `ibc-coordinator` in package `ibc-server`) and `xtask`. Which game they link is the one
line `the-game` in the root `Cargo.toml`.

**Game code.** Duel's code is under `game/`, with `sdk/`, `bots/`, `rules/` and `viewer/`.

**Test game.** `ibc-testgame` (`platform/testgame`): the smallest game behind `ibc_game::Game`, which the
platform's own tests play so that they need no real game. It is never played on a ladder.

## Keeping this file honest

Each entry was checked against the code when written. When a word changes meaning in the code, change it
here in the same commit; when a thing is removed, remove its entry.

The sections after the `developers only` comment (this one and "The code") are for this repository's
developers: `ibc init` and `llm.md` cut the glossary at that comment. Put a word participants need above it.

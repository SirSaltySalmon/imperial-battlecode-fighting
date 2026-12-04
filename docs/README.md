# Docs

Start with the glossary: every page uses its words in exactly its sense.

## The game and writing bots

| Page | What it is |
|---|---|
| [GLOSSARY.md](GLOSSARY.md) | Exact definitions: turn, tick, action, outcome, energy, rebooting, match, series, patch, ... |
| [RULES.md](RULES.md) | Duel: the arena, the actions, how a turn plays out, how a match ends |
| [ABI.md](ABI.md) | What bots see and do: host calls, records, action ids, outcome flags, fuel |
| [PARTICIPANTS.md](PARTICIPANTS.md) | Writing a bot: set up, the loop, reading a match, comparing bots, submitting |
| [STRATEGY.md](STRATEGY.md) | How to play Duel well, for organisers only: never shipped to participants |
| [REPLAY.md](REPLAY.md) | The replay format, and the frame, summary and rules JSON that tools and the viewer read |

Participants read these in the template repository
([SirSaltySalmon/ibc-fighting-template](https://github.com/SirSaltySalmon/ibc-fighting-template)), which is
what `ibc init` writes into an empty directory: RULES.md, ABI.md, PARTICIPANTS.md and CLI.md with the
ruleset in `sdk/docs/`, the pages of `generated/` in `sdk/docs/generated/`, and each SDK's README in its own
directory (`sdk/rust/README.md`, `sdk/cpp/README.md`, `sdk/python/README.md`). The template's own README is [apps/cli/templates/workspace/README.md](../apps/cli/templates/workspace/README.md).

## Running the platform and a contest

| Page | What it is |
|---|---|
| [CONTEST.md](CONTEST.md) | The organiser's runbook for a one- or two-hour event |
| [DEPLOY.md](DEPLOY.md) | Running the coordinator and workers: one machine, a server, releases, backups |
| [CLI.md](CLI.md) | `ibc` against the platform: sign in, submit, scrims, ladder, matches, replays |
| [JOBS.md](JOBS.md) | How matches are dispatched to workers |
| [MODERATION.md](MODERATION.md) | Watching the platform and acting on teams |
| [api/auth.md](api/auth.md), [api/league.md](api/league.md), [api/tournaments.md](api/tournaments.md), [api/moderation.md](api/moderation.md) | The HTTP API |
| [release.md](release.md) | What a patch is and how one ships |

## Working on the code

| Page | What it is |
|---|---|
| [FORKING.md](FORKING.md) | Putting another game on this platform: what to delete, what to implement, how to check |
| [DESIGN.md](DESIGN.md) | The website's design: tokens, structure, type, colour, motion, voice, components, review checklist |
| [parallel.md](parallel.md) | Several agents on one machine: what each should build and run, and what is done once |
| [TODO.md](TODO.md) | What is left to do |

## Generated

Written by `cargo xtask docs` from the sources of truth into `generated/`; never edit them by hand. CI fails
a PR whose change to a source leaves them stale.

| Page | Generated from |
|---|---|
| `generated/rules.md` | `rules/duel.toml` through the engine's ruleset loader: every number, with the ruleset hash |
| `generated/abi.md` | `game/abi/src/lib.rs`: every id and constant, every record with offsets and sizes |
| `generated/llm.md` | One file for AI agents: the glossary, the rules, the ABI, the generated pages and an SDK quick reference |

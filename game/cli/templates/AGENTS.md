# Brief for a coding agent

This is a workspace for Duel, a deterministic 1v1 fighting game between two robots, played by bots. Each bot
is a directory under `bots/`; `ibc build` compiles it to WebAssembly and `ibc run` plays it against another
bot. This file is `sdk/docs/AGENTS.md`; paths below are from the workspace root.

How to play well is for the person you work with to work out. This brief says where things are and how the
tools work, not what to play.

## Where things are

| Read | For |
|---|---|
| [sdk/docs/GLOSSARY.md](../../../docs/GLOSSARY.md) | What every word of the docs means, exactly |
| [sdk/docs/RULES.md](../../../docs/RULES.md) | The game. Every number is in [sdk/docs/duel.toml](../../../rules/duel.toml); `ibc rules` prints them |
| [sdk/rust/README.md](../../../sdk/rust/README.md), [sdk/cpp/README.md](../../../sdk/cpp/README.md), [sdk/python/README.md](../../../sdk/python/README.md) | The API a bot uses, per language |
| `bots/rust-starter`, `bots/cpp-starter`, `bots/py-starter` | One working bot in three languages; each uses every call of its SDK |
| [sdk/docs/ABI.md](../../../docs/ABI.md) | Exact records, outcome flags and fuel prices |
| [sdk/docs/PARTICIPANTS.md](../../../docs/PARTICIPANTS.md) | The full guide: reading a match, comparing bots, limits, submitting |
| [sdk/docs/CLI.md](../../../docs/CLI.md) | Every platform command, and the JSON its `--json` prints |
| [sdk/docs/generated/rules.md](../../../docs/generated/rules.md), [sdk/docs/generated/abi.md](../../../docs/generated/abi.md) | Every number and every ABI record, generated from the source |
| [sdk/docs/generated/llm.md](../../../docs/generated/llm.md) | The rules, the ABI, the guide and the Rust SDK in one file, to read in one go |

Do not edit `sdk/`: `ibc init` overwrites it, and the rules file there is a reference copy the engine does
not read.

## Commands

```
ibc new NAME --lang rust                 # bots/NAME, a copy of the starter (rust, cpp or python)
ibc build bots/NAME                      # compile; fix every error before going on
ibc run bots/NAME bots/OTHER --seed 1    # one match into out/run/: replay, summary, each bot's log
ibc report [--json] [--perspective a]    # the last match turn by turn
ibc run-batch FILE                       # many matches, one per line: botA botB seed outdir
ibc submit bots/NAME --live              # after ibc login
```

`ibc <command> --help` lists every option. Matches are deterministic: the same bots and seed give the same
match, so vary the seed and the side to learn anything.

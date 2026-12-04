# `ibc` and the platform

The same `ibc` binary that builds and runs bots locally also talks to the platform: sign in, submit, choose the
live version, request unranked scrims, read the ladder and matches, and download replays. Every command is
meant to be driven by a script or an AI agent as easily as by hand.

## Signing in

```
ibc login --server https://platform.example     # device code: open the printed URL, enter the code
ibc login --server https://platform.example --token ibt_…   # or paste a team token (ibt…) or user token (ibu…)
ibc whoami
ibc logout
```

`ibc login` without `--token` runs the device flow: it prints a verification URL and a short code on stderr,
then polls until you approve the code in the browser (or it expires). The token it receives, or the one you
pasted, is checked against the server before it is saved.

Credentials live in `credentials.json` in the per-user config directory: `%APPDATA%\ibc` on Windows,
`$XDG_CONFIG_HOME/ibc` or `~/.config/ibc` elsewhere (`IBC_CONFIG_DIR` overrides it). The file holds the server
URL and the token:

```json
{ "server": "https://platform.example", "token": "ibu_…" }
```

| Setting | Order of precedence |
|---|---|
| Server | `--server URL` > `IBC_SERVER` > the stored server |
| Token | `IBC_TOKEN` > the stored token, **only** if the chosen server is the one it was stored for |

So `--server` pointed somewhere else never leaks your stored token; set `IBC_TOKEN` to use a token with any
server (CI, several accounts).

## Commands

| Command | What it does |
|---|---|
| `ibc submit BOT_DIR [--live] [--note TEXT]` | Builds the bot in release mode (`ibc build`), uploads `.ibc/bot.wasm`, prints the submission id, sha256 and validation result. Without `--live` the new version is stored but not played; a prebuilt `.wasm` path is uploaded as is (`--language`, default `rust`). |
| `ibc submissions [--live ID]` | Lists your team's submissions (`*` marks the live one). `--live ID` makes an older one live without re-uploading. |
| `ibc ladder [--top N]` | The ladder. |
| `ibc matches [--mine \| --team T] [--series S] [--kind ranked\|unranked\|tournament] [--limit N] [--before ID]` | Matches, most recent first. A full page prints the `--before` value of the next one. |
| `ibc scrim OPPONENT [--games N] [--me SUBMISSION] [--rematch SERIES]` | Requests an unranked series of N matches against another team, from your daily quota. `--me` plays one of your older submissions; `--rematch` plays against the opponent bot of an earlier series. (`--maps` is for games with maps; a mapless coordinator refuses it.) |
| `ibc replay download MATCH_ID [-o FILE] [--view public\|team]` | Saves the replay (default `out/replays/<MATCH_ID>.ibcr`) and reads its header. Then `ibc replay verify FILE` or `ibc view FILE`. |
| `ibc maps pull [--dir maps] [--all]` | For games with maps: writes the platform's map pool into `<dir>`, checking each file's sha256 against the list. Duel has no maps, so its pool is empty. |

## Getting `ibc`

Participants get `ibc` through the template repository
([SirSaltySalmon/ibc-fighting-template](https://github.com/SirSaltySalmon/ibc-fighting-template)). Its files
carry no binaries; its release for each version carries `ibc` compiled for six platforms (macOS, Linux and
Windows, on x86_64 and arm64). After cloning, a participant runs `./setup.sh` (`setup.cmd` on Windows) once:
it downloads the one for their machine, checks it against `sdk/SHA256SUMS` and keeps it under `sdk/bin/`
(ignored by git), where the launcher at the template's root (`./ibc`; `ibc.cmd` for cmd and PowerShell)
runs it. It needs curl and tar, which macOS, Linux and Windows 10 and later have built in.

| Command | What it does |
|---|---|
| `./setup.sh [update] [python] [rust] [cpp]` | Required once after cloning. Downloads and checks the `ibc` for the machine (the version in `sdk/VERSION`), copies it and the viewer to `~/.ibc/bin` (`%USERPROFILE%\.ibc\bin`) and adds it to PATH in the shell's profile, then installs the compilers of the languages named, all three when none is. `setup.cmd` is the same for Windows without bash. |
| `./setup.sh update` | Downloads the current template, replaces `ibc`, `ibc.cmd`, `setup.sh`, `setup.cmd` and `sdk/` with its copies, and downloads the `ibc` the new version names; never touches `bots/`. In a clone, `git pull` followed by `./setup.sh` does the same. `ibc update` prints this command. |
| `ibc toolchain install [rust] [cpp]` | Installs a compiler now instead of on a bot's first build. Rust: the `wasm32-wasip1` target through rustup, or Rust itself with the official rustup installer when there is no `cargo`. C++: the pinned wasi-sdk, into ibc's cache. |
| `ibc toolchain status` | What is installed, and where. |
| `ibc init DIR` | Writes the template into an empty directory; `ibc init .` rewrites `sdk/` and never touches `bots/`. |

[PARTICIPANTS.md](PARTICIPANTS.md) walks a participant through it.

## Local matches

`ibc run BOT_A BOT_B` plays one match on this machine; `ibc run-batch` plays many ([JOBS.md](JOBS.md),
part A). `ibc view` opens the last match (`out/run/replay.ibcr`) in the default browser. Duel has no maps,
so neither `run` nor `run-batch` takes one: a manifest line of `run-batch` is `botA botB seed outdir`, and a
`--jsonl` job leaves out `"map"`. Given a map anyway (`--map`), Duel refuses the match with
`Duel has no maps: run it without a scenario`; `run-batch` reports that as the job's failure (`FAILED`, or
the `failed` event of `--jsonl`), like any match that cannot run.

The commands and files that belong to Duel rather than to the platform (`ibc rules`, the SDKs, docs and
rules that `ibc init` writes, the templates of `ibc new`, the game's lines of `ibc version`) all come from
one directory, `game/cli/`, through its `mod.rs`: the CLI's game module, which `apps/cli` compiles in
([FORKING.md](FORKING.md) lists what it provides).

## Debug builds and bot output

`ibc build --debug BOT_DIR` builds without optimisation and keeps debug info: cargo's `dev` profile for Rust,
`-O0 -g` for C++. Use it to find a crash, not to judge a bot:

- A Rust debug build checks arithmetic. An overflow that wraps silently in release panics instead: the panic
  message (file, line, `attempt to add with overflow`) goes to stderr and so to the bot's log, then the bot
  faults on that turn (`[ibc] unit N faulted at tick T: trap: ... unreachable ...`) and its robot idles for
  the rest of the match.
- It costs more fuel, by how much depends on the bot. The `random` example, whose turns are mostly host
  calls, used 1.5% more fuel over a whole match (87,145 against 85,870, seed 1); a bot that computes much
  pays several times its release cost, and may run out of fuel where the release build does not. The module
  is 2.3 MB instead of 37 KB.

So a debug build can play a different match. `ibc submit` always builds in release, and that is what the
platform plays.

Whatever a bot prints goes to its log: `ibc::log` / `log!`, stdout and stderr, in the order written.
A write to any other file descriptor fails with `EBADF`. Each bot's log holds 256 KiB per match; past that,
output is dropped (writes still succeed) and the log ends with `[ibc] log truncated at 262144 bytes`.
`ibc run` writes the logs to `team-a.log` and `team-b.log`, and the replay records each turn's output
(`ibc replay records FILE`). Rust's stdout is line buffered: what `print!` writes without a newline appears
only when a later write to stdout ends the line, and is lost if none does before the bot faults or the match
ends. `eprint!` and `log!` are written at once.

## For scripts and agents

**`--json`.** Every platform command takes `--json` and then prints exactly one JSON document on stdout. Human
progress (the device code prompt, "building…", notes) goes to stderr. The shapes:

| Command | stdout |
|---|---|
| `login`, `whoami` | `{server, token_kind: "user"\|"team", user: {id,email,display_name,is_admin}\|null, team: {id,name,…}\|null}`; `login` adds `saved_to` |
| `logout` | `{logged_out, path}` |
| `submit` | `{module: {path, sha256, language, bytes}, submission: <server answer: submission_id, sha256, status, live, …>}` |
| `submissions` | `{submissions: [{submission_id, sha256, size, language, status, reason, live, created_at, …}]}`; with `--live`: `{team_id, live_submission, changed}` |
| `ladder` | `{generated_at, teams: [{rank, team_id, team_name, rating, provisional, games, …}]}` |
| `matches` | `{matches: [{match_id, series_id, kind, map (null for Duel), bot_a: {team_id,name}, bot_b, state, outcome, score, replay_url, …}], next}` |
| `scrim` | the series: `{series_id, kind, team_a, team_b, games, state, matches, …}` |
| `replay download` | `{match_id, path, bytes, sha256, view, engine_version, result}`, or `decode_error` instead of the last two when this `ibc` cannot read the replay (it is saved anyway) |
| `maps pull` | `{dir, maps: [{name, path, sha256, status: "new"\|"updated"\|"unchanged"\|"failed", error?, message?}]}` (empty for Duel) |
| any failure | `{error, message, status, retry_after}` |

**Errors.** A failure prints the server's `{error, message}` (on stderr, or as the JSON above). `error` is the
server's code (`bad_request`, `invalid_wasm`, `quota_exceeded`, `rate_limited`, …), `http_<status>` for an
answer without one, or a local one: `usage`, `auth_required`, `network`, `bad_response`, `build_failed`,
`error`.

**Rate limits.** A 429 prints how long to wait (from `Retry-After`, or the body's `retry_after`). Add `--wait` to
sleep that long and retry once (up to an hour).

**Exit codes.**

| Code | Meaning |
|---|---|
| 0 | ok |
| 1 | the server refused (4xx/5xx, rate limited), the network failed, or a local step failed (build, file) |
| 2 | usage: bad arguments or flags |
| 3 | sign-in needed: no server or token configured, the server answered 401, or the device code expired |

## API used

All under `/v1` with `Authorization: Bearer <token>`: `POST auth/device`, `POST auth/device/token`,
`POST auth/logout`, `GET me`, `GET team`, `POST submissions?language=&live=&note=`, `GET submissions`,
`POST submissions/{id}/live`, `GET ladder`, `GET matches?team=&kind=&series=&before=&limit=`, `POST scrims`,
`GET matches/{id}/replay?view=`, `GET maps`, `GET maps/{name}`.

# Duel bots

Write a bot for Duel, a 1v1 fighting game between two robots: each turn both bots pick one action at
once, and the robot that takes the other's HP to 0 wins. This repository has three starter bots (Python,
Rust and C++), the SDKs, and `ibc`, the tool that builds bots, plays matches and submits your bot.

## Start

You need git, curl and tar; curl and tar are built into macOS, Linux and Windows 10 and later:

```
git clone https://github.com/SirSaltySalmon/ibc-fighting-template && cd ibc-fighting-template
./setup.sh python
./ibc run bots/py-starter bots/py-starter
./ibc view
```

To keep your work in a GitHub repository of your own, press "Use this template" on the template's GitHub
page and clone the copy it makes instead; only the URL and the directory name change.

This repository carries no binaries, so run `./setup.sh` once before anything else. It downloads the
compiled `ibc` for your machine (about 6 MB) from this repository's release for the version in
`sdk/VERSION`, checks it against `sdk/SHA256SUMS`, keeps it in `sdk/bin/` (ignored by git), and puts `ibc`
and the replay viewer on your PATH (`~/.ibc/bin`), so a new terminal runs plain `ibc` from any directory.
`./setup.sh python` stops there; `./setup.sh` with no language also installs the compilers for Rust and
C++ bots ([Compilers](#compilers)). On Windows, run `setup.cmd` (`.\setup.cmd` in PowerShell) with the
same arguments.

`./ibc` runs the `ibc` setup downloaded, even in a terminal that has not picked up the new PATH yet.
`./ibc run` plays one match and prints the result; `./ibc view` opens that match in your browser. On
Windows, type `ibc` in cmd or `.\ibc` in PowerShell instead of `./ibc`. This match downloads nothing
more, because Python bots need no compiler. Running a Rust or C++ bot (for example
`./ibc run bots/rust-starter bots/py-starter`) installs that language's compiler the first time if setup
did not. The rest of this page writes `ibc`.

## Write your bot

The three starters are one bot written in three languages, and they play the same way. Each is a single
file that uses every call its SDK offers, so reading it top to bottom is a tour of the API. Pick the
language you know and change its starter:

| Language | The file you edit |
|---|---|
| Python | `bots/py-starter/src/main.py` |
| Rust | `bots/rust-starter/src/main.rs` |
| C++ | `bots/cpp-starter/src/main.cpp` |

The starter is meant to be simple, not to win: it walks into range, counts what the opponent does there,
and plays what beats the opponent's favourite action, with some randomness.

Then go round this loop:

```
ibc build bots/py-starter                          # compile it; fix any error it prints
ibc run bots/py-starter bots/rust-starter --seed 1 # play a match against another bot
ibc view                                           # watch the match you just played
ibc report                                         # the same match as a table, turn by turn
```

`ibc run` builds out-of-date bots itself, so `ibc build` is only there to see errors sooner. The same two
bots and seed always play the same match: change the seed (`--seed 2`) or swap the sides to learn
something new.

[sdk/docs/PARTICIPANTS.md](sdk/docs/PARTICIPANTS.md) is the full guide: reading a match, strategy,
comparing two bots fairly. [sdk/docs/RULES.md](sdk/docs/RULES.md) has the rules of the game. The API of
each language is in [sdk/python/README.md](sdk/python/README.md), [sdk/rust/README.md](sdk/rust/README.md)
and [sdk/cpp/README.md](sdk/cpp/README.md).

## More bots

```
ibc new mybot --lang python      # or --lang rust, --lang cpp: bots/mybot, a copy of the starter
```

Keep old versions of your bot as separate bots, so you always have something to compare a change against,
and play against the other starters too.

## Submit

The organisers give you the server's address. Sign in once, then submit:

```
ibc login --server https://contest.example.org   # use the address the organisers gave you
ibc submit bots/mybot --live
ibc ladder
```

`ibc login` prints a link and a code: open the link, sign in, and enter the code. `--live` makes this
version the one that plays ranked matches. [sdk/docs/PARTICIPANTS.md](sdk/docs/PARTICIPANTS.md),
"Submitting", has the rest.

## Update

```
./setup.sh update
```

This downloads the current template, replaces `ibc`, `ibc.cmd`, `setup.sh`, `setup.cmd` and `sdk/` with
its copies, and downloads the `ibc` the new version names. It never touches `bots/`. If you cloned this
repository, `git pull` followed by `./setup.sh` does the same. Run it
when the organisers announce a new version; `ibc update` prints this command.

## What is in `sdk/`

`sdk/` belongs to `ibc`: an update replaces all of it, so do not edit anything there. It holds the replay
viewer (`sdk/viewer/`), the libraries your bot uses (`sdk/rust`, `sdk/abi`, `sdk/cpp/ibc.h`,
`sdk/python/ibc.py`) and their READMEs, the docs (`sdk/docs/`), the version of `ibc` they belong to
(`sdk/VERSION`) and the checksums of its downloads (`sdk/SHA256SUMS`). After setup it also holds the `ibc`
downloaded for your machine (`sdk/bin/`), which git ignores. `sdk/docs/duel.toml` lists every
number of the game for reference; editing it changes nothing, and `ibc rules` prints the same numbers.

## Compilers

Python bots need no compiler: the Python interpreter is inside `ibc`, so a match between two Python bots
needs no network at all. Rust and C++ bots need one. `ibc` installs it on the first build of such a bot, or
`./setup.sh` does it ahead of time:

| Language | What is installed | Where |
|---|---|---|
| Python | nothing | |
| Rust | if you have no `cargo`: Rust, with the official rustup installer; if you have rustup but not the `wasm32-wasip1` target: that target | `~/.cargo` and `~/.rustup`, a normal Rust install of your own |
| C++ | wasi-sdk, clang for WebAssembly (173 MB on macOS arm64) | ibc's cache (below) |

On slow wifi, install them before the contest starts:

```
./setup.sh rust cpp      # or just one of them
ibc toolchain status     # what is installed and where
```

`ibc toolchain install rust cpp` installs the same compilers without putting `ibc` on your PATH.

## Where things go, and removing them

| What | Where |
|---|---|
| This template: the SDKs, your bots, and `ibc` once setup has downloaded it | this directory |
| A bot's compiled module | `bots/NAME/.ibc/bot.wasm`; Rust bots also have `bots/NAME/target/` |
| Matches you play | `out/` |
| `ibc` and the viewer on your PATH | `~/.ibc/bin` (Windows: `%USERPROFILE%\.ibc\bin`) |
| ibc's cache: wasi-sdk and small files of its own | `~/Library/Caches/ibc` (macOS), `~/.cache/ibc` (Linux), `%LOCALAPPDATA%\ibc` (Windows) |
| Your sign-in | `~/.config/ibc` (Windows: `%APPDATA%\ibc`) |
| Rust, if `ibc` installed it | `~/.cargo` and `~/.rustup` |

To remove everything: delete this directory, `~/.ibc` and the cache and sign-in directories above, and
take the line that mentions `.ibc/bin` out of your shell profile (`~/.zshrc`, `~/.bashrc` or
`~/.profile`). On Windows, also remove `%USERPROFILE%\.ibc\bin` from your user PATH (Start, "Edit
environment variables for your account"). To remove Rust too, run `rustup self uninstall`.

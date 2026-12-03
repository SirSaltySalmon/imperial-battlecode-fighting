# Rust SDK for Duel

The crate `ibc`. In the template repository it is `sdk/rust`, next to the ABI crate it depends on
(`sdk/abi`), and a bot depends on it by path: `ibc = { path = "../../sdk/rust" }` in the bot's
`Cargo.toml`. `ibc new mybot --lang rust` writes `bots/mybot` with that line; `bots/rust-starter` is a
bot to start from, which uses every call below.

## Compiler

`ibc build` compiles a Rust bot with `cargo build --target wasm32-wasip1`. It uses your `cargo` if that can
build for `wasm32-wasip1`. If you have Rust through rustup but not that target, it runs
`rustup target add wasm32-wasip1`. If you have no `cargo`, it installs Rust with the official rustup
installer into `~/.cargo` and `~/.rustup`: a normal Rust install of your own, which rustup adds to your PATH
in your shell's profile and `rustup self uninstall` removes. This happens on the first build of a Rust bot;
`./setup.sh rust` or `ibc toolchain install rust` does it ahead of time, and `ibc toolchain status` says
what is there.

## A bot

```rust
use ibc::{Action, Bot, Rules, State};

pub struct Mine {
    rules: Rules,
}

impl Bot for Mine {
    fn new() -> Self {
        Mine { rules: ibc::rules() }
    }

    fn turn(&mut self, state: &State) -> Action {
        if !state.in_range() {
            return Action::Forward;
        }
        Action::Attack
    }
}

ibc::bot!(Mine);
```

`ibc::bot!(Mine)` writes `main`: it makes one `Mine` for the whole match and calls `turn` once per turn. Fields keep what you learn between turns.

| Call | |
|---|---|
| `state: &State` | the match now: `turn`, `side`, `me`, `opponent` (position, HP, energy, reboot, last action and outcome), with `distance()`, `in_range()`, `room_behind(&rules)` |
| `ibc::rules()` | every number of the game; read it once in `new` |
| `ibc::history(turn)`, `ibc::last_turn()` | what both robots chose in a finished turn and what happened |
| `Action::cost(&rules)`, `Action::from_id(id)`, `Action::ALL` | helpers on actions |
| `ibc::random()`, `ibc::random_below(n)` | seeded random numbers |
| `ibc::log(text)`, `ibc::log!(...)` | a line in your robot's log |
| `ibc::fuel_remaining()` | fuel left this turn |

The game is in [RULES.md](../../docs/RULES.md) and the calls and their fuel prices in
[ABI.md](../../docs/ABI.md).

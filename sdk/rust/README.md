# Rust SDK for Duel

The crate `ibc`. `ibc init` writes it to `.ibc/sdk/rust`, and a bot depends on it by path.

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
```

`src/main.rs` is one line, `ibc::bot!(my_crate::Mine);`.

| Call | |
|---|---|
| `state: &State` | the match now: `turn`, `side`, `me`, `opponent` (position, HP, energy, reboot, last action and outcome), with `distance()`, `in_range()`, `room_behind(&rules)` |
| `ibc::rules()` | every number of the game; read it once in `new` |
| `ibc::history(turn)`, `ibc::last_turn()` | what both robots chose in a finished turn and what happened |
| `Action::cost(&rules)`, `Action::from_id(id)`, `Action::ALL` | helpers on actions |
| `ibc::random()`, `ibc::random_below(n)` | seeded random numbers |
| `ibc::log(text)`, `ibc::log!(...)` | a line in your robot's log |
| `ibc::fuel_remaining()` | fuel left this turn |

The game is in [RULES.md](../../docs/RULES.md) and the calls and their fuel prices in [ABI.md](../../docs/ABI.md).

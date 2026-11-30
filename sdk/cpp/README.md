# C++ SDK for Duel

One header, `ibc.h` (C++20). `ibc init` writes it to `.ibc/include`, and `ibc build` compiles every
`src/**/*.cpp` of a bot with it on the include path.

```cpp
#include "ibc.h"

struct Mine {
    ibc::Rules rules = ibc::rules();

    ibc::Action turn(const ibc::State& state) {
        if (!state.in_range()) return ibc::Action::Forward;
        return ibc::Action::Attack;
    }
};

IBC_BOT(Mine)
```

| Call | |
|---|---|
| `ibc::state()` | the match now: `turn`, `side`, `me`, `opponent` (position, HP, energy, reboot, last action and outcome) |
| `ibc::rules()` | every number of the game; read it once |
| `ibc::history(turn)` | what both robots chose in a finished turn and what happened |
| `ibc::act(action)` | choose this turn's action (`IBC_BOT` does this with what `turn` returns) |
| `ibc::random()`, `ibc::random_below(n)` | seeded random numbers |
| `ibc::log(text)` | a line in your robot's log |
| `ibc::fuel_remaining()` | fuel left this turn |

The game is in [RULES.md](RULES.md) and the calls and their fuel prices in [ABI.md](ABI.md).

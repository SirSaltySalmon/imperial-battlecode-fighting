// {{name}}: a Duel bot. `turn` is called once per turn with the state of the match and returns the action
// your robot takes. sdk/docs/RULES.md says what beats what; sdk/cpp/README.md lists what you can read.
#include "ibc.h"

struct {{type}} {
    ibc::Rules rules = ibc::rules();

    ibc::Action turn(const ibc::State& state) {
        // Out of range: close the distance.
        if (!state.in_range()) return ibc::Action::Forward;
        // In range: attack while there is energy to spare, otherwise wait for it to come back.
        if (state.me.energy > ibc::cost(ibc::Action::Attack, rules)) return ibc::Action::Attack;
        return ibc::Action::Idle;
    }
};

IBC_BOT({{type}})

//! {{name}}: a Duel bot. `turn` is called once per turn with the state of the match and returns the
//! action your robot takes. docs/RULES.md says what beats what; docs/SDK-RUST.md lists what you can read.

use ibc::{Action, Bot, Rules, State};

pub struct {{type}} {
    rules: Rules,
}

impl Bot for {{type}} {
    fn new() -> Self {
        {{type}} {
            rules: ibc::rules(),
        }
    }

    fn turn(&mut self, state: &State) -> Action {
        // Out of range: close the distance.
        if !state.in_range() {
            return Action::Forward;
        }
        // In range: attack while there is energy to spare, otherwise wait for it to come back.
        // Ideas from here: block when the opponent likes to attack (`ibc::history`), feint when it
        // likes to block, step back to make an attack miss, keep your back off the wall.
        if state.me.energy > Action::Attack.cost(&self.rules) {
            Action::Attack
        } else {
            Action::Idle
        }
    }
}

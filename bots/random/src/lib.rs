//! The robot that picks a random action it can pay for. A baseline with no plan: a bot that reads the
//! state should beat it clearly.

use ibc::{Action, Bot, Rules, State};

pub struct Random {
    rules: Rules,
}

impl Bot for Random {
    fn new() -> Self {
        Random {
            rules: ibc::rules(),
        }
    }

    fn turn(&mut self, state: &State) -> Action {
        loop {
            let action = Action::ALL[ibc::random_below(Action::ALL.len() as u32) as usize];
            if action.cost(&self.rules) <= state.me.energy {
                return action;
            }
        }
    }
}

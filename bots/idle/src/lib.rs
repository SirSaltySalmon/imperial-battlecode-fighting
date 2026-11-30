//! The robot that never acts. A baseline: anything should beat it.

use ibc::{Action, Bot, State};

pub struct Idle;

impl Bot for Idle {
    fn new() -> Self {
        Idle
    }

    fn turn(&mut self, _state: &State) -> Action {
        Action::Idle
    }
}

//! Probes: one-idea strategies the balance is checked against. Each plays a degenerate loop the rules must
//! not reward, so a real bot should beat it. They are not reference bots and not in the default league.

use ibc::{Action, Bot, Rules, State};

/// Attacks whenever in range, walks in otherwise.
pub struct Spam;

impl Bot for Spam {
    fn new() -> Self {
        Spam
    }

    fn turn(&mut self, state: &State) -> Action {
        if state.in_range() {
            Action::Attack
        } else {
            Action::Forward
        }
    }
}

/// Blocks whenever in range and never moves: plays for the turn limit.
pub struct Turtle;

impl Bot for Turtle {
    fn new() -> Self {
        Turtle
    }

    fn turn(&mut self, state: &State) -> Action {
        if state.in_range() {
            Action::Block
        } else {
            Action::Idle
        }
    }
}

/// `Spam`, but when it cannot afford an attack it empties its tank with a failed block, to reboot and come
/// back with `reboot_energy` instead of waiting for energy.
pub struct Rebooter {
    rules: Rules,
}

impl Bot for Rebooter {
    fn new() -> Self {
        Rebooter {
            rules: ibc::rules(),
        }
    }

    fn turn(&mut self, state: &State) -> Action {
        if state.me.energy < Action::Attack.cost(&self.rules) {
            Action::Block
        } else if state.in_range() {
            Action::Attack
        } else {
            Action::Forward
        }
    }
}

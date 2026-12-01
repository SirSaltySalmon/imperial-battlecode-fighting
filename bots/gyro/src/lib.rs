//! Gyro, the spacer. Movement happens before combat, so a step back makes an attack whiff, and a robot that
//! steps forward into range walks into an attack thrown from two tiles away. Gyro plays on both: when the
//! opponent is about to strike it steps back, and when the opponent is about to step in it swings first.
//! It counts what the opponent does at each distance to decide which is coming. A strike of its own that
//! lands carries it forward after the opponent, so it has room behind it to step back into again.

use ibc::{Action, Bot, Rules, State, O_REBOOTING};

/// How many observations a count remembers before it starts forgetting the oldest.
const MEMORY: u32 = 24;

pub struct Gyro {
    rules: Rules,
    /// The distance at the start of the turn being played, to file the opponent's action under.
    distance: i32,
    /// At distance 1: strikes (attacks and feints), blocks, anything else.
    close: [u32; 3],
    /// At distance 2: steps forward, attacks, anything else.
    near: [u32; 3],
}

impl Gyro {
    /// File the opponent's last action under the distance it was chosen at.
    fn observe(&mut self) {
        let Some(last) = ibc::last_turn() else {
            return;
        };
        if last.opponent_outcome & O_REBOOTING != 0 {
            return;
        }
        let action = Action::from_id(last.opponent_action);
        match self.distance {
            1 => {
                let kind = match action {
                    Some(Action::Attack | Action::ChargedAttack) => 0,
                    Some(Action::Feint | Action::ChargedFeint) => 0,
                    Some(Action::Block) => 1,
                    _ => 2,
                };
                tally(&mut self.close, kind);
            }
            2 => {
                let kind = match action {
                    Some(Action::Forward) => 0,
                    Some(Action::Attack | Action::ChargedAttack) => 1,
                    _ => 2,
                };
                tally(&mut self.near, kind);
            }
            _ => {}
        }
    }

    /// Roll a chance of `count` in `total` (plus a small prior so early guesses stay mixed).
    fn chance(count: u32, total: u32) -> bool {
        ibc::random_below(total + 2) < count + 1
    }

    /// Whether Gyro can pay for `action` and have energy left, also if a block stops it and drains more:
    /// an empty tank starts a reboot.
    fn can(&self, state: &State, action: Action) -> bool {
        let attack = matches!(action, Action::Attack | Action::ChargedAttack);
        let blocked = attack as i32 * self.rules.drain[Action::Block as usize];
        action.cost(&self.rules) + blocked < state.me.energy
    }

    fn adjacent(&self, state: &State) -> Action {
        if state.opponent.reboot > 0 {
            return if self.can(state, Action::ChargedAttack) {
                Action::ChargedAttack
            } else if self.can(state, Action::Attack) {
                Action::Attack
            } else {
                Action::Idle
            };
        }
        let [strikes, blocks, others] = self.close;
        let total = strikes + blocks + others;
        let opponent_armed = state.opponent.energy >= self.rules.cost[Action::Feint as usize];
        let room = state.room_behind(&self.rules) > 0;
        if room && opponent_armed && Self::chance(strikes, total) {
            return Action::Back;
        }
        if Self::chance(blocks, total) && self.can(state, Action::Feint) {
            return Action::Feint;
        }
        if self.can(state, Action::Attack) {
            Action::Attack
        } else if room {
            Action::Back
        } else if state.me.energy > self.rules.block_fail_cost {
            Action::Block
        } else {
            // A failed block would empty the tank and start a reboot.
            Action::Idle
        }
    }

    fn two_away(&self, state: &State) -> Action {
        let [forwards, attacks, others] = self.near;
        let total = forwards + attacks + others;
        // It swings at the tile in front of it: let it whiff while I recharge.
        let armed = state.opponent.energy >= self.rules.cost[Action::Attack as usize];
        if armed && Self::chance(attacks, total) {
            return Action::Idle;
        }
        if Self::chance(forwards, total) && self.can(state, Action::Attack) {
            // It steps in, my attack meets it in range: the charged one if I have recharged enough.
            return if state.me.energy >= self.rules.max_energy * 3 / 4 {
                Action::ChargedAttack
            } else {
                Action::Attack
            };
        }
        // It waits: take the step myself, unless I have to recharge.
        if state.me.energy >= self.rules.max_energy / 3 {
            Action::Forward
        } else {
            Action::Idle
        }
    }
}

impl Bot for Gyro {
    fn new() -> Self {
        Gyro {
            rules: ibc::rules(),
            distance: 0,
            close: [0; 3],
            near: [0; 3],
        }
    }

    fn turn(&mut self, state: &State) -> Action {
        self.observe();
        self.distance = state.distance();
        match state.distance() {
            1 => self.adjacent(state),
            2 if state.opponent.reboot == 0 => self.two_away(state),
            _ => Action::Forward,
        }
    }
}

/// Count one more `kind` in `counts`, halving them all once they reach `MEMORY`, so recent turns weigh
/// more than old ones.
fn tally<const N: usize>(counts: &mut [u32; N], kind: usize) {
    counts[kind] += 2;
    if counts.iter().sum::<u32>() > MEMORY {
        counts.iter_mut().for_each(|c| *c /= 2);
    }
}

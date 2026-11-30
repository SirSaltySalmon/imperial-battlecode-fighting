//! Bulwark, the counter-blocker. Up close it blocks, which is free against an attack, and punishes
//! everything else: it counts what the opponent does in range, and the more often that is a feint, a
//! wait or a step, the more often Bulwark attacks instead of blocking (an attack beats all of those). A
//! robot too poor to attack gets hit, a robot that blocks Bulwark's attack gets a feint, and a rebooting
//! robot gets a charged attack. It steps in only when the opponent is not swinging at the tile in front of
//! it, and when ahead on HP it lets the opponent come to it, unless its wall is close behind.

use ibc::{Action, Bot, Rules, State, O_REBOOTING, O_WAS_BLOCKED};

/// How many observations a count remembers before it starts forgetting the oldest.
const MEMORY: u32 = 24;

pub struct Bulwark {
    rules: Rules,
    /// The distance at the start of the turn being played, to file the opponent's action under.
    distance: i32,
    /// In range: the opponent's attacks, and everything else it did.
    close: [u32; 2],
    /// Two tiles apart: the opponent's attacks, and everything else.
    near: [u32; 2],
}

impl Bulwark {
    fn cost(&self, action: Action) -> i32 {
        action.cost(&self.rules)
    }

    /// File the opponent's last action under the distance it was chosen at.
    fn observe(&mut self) {
        let Some(last) = ibc::last_turn() else {
            return;
        };
        if last.opponent_outcome & O_REBOOTING != 0 {
            return;
        }
        let attacked = matches!(
            Action::from_id(last.opponent_action),
            Some(Action::Attack | Action::ChargedAttack)
        );
        match self.distance {
            1 => tally(&mut self.close, !attacked as usize),
            2 => tally(&mut self.near, !attacked as usize),
            _ => {}
        }
    }

    /// A chance of `count` in `count + other`, with a small prior so early guesses stay mixed.
    fn chance([count, other]: [u32; 2]) -> bool {
        ibc::random_below(count + other + 2) < count + 1
    }

    /// Up close.
    fn close(&self, state: &State) -> Action {
        let (me, opp) = (&state.me, &state.opponent);
        let attack = self.cost(Action::Attack);
        if opp.reboot > 0 {
            return if me.energy >= self.cost(Action::ChargedAttack) + attack {
                Action::ChargedAttack
            } else if me.energy >= attack {
                Action::Attack
            } else {
                Action::Back
            };
        }
        // A failed block costs energy and an empty tank means a reboot: with little left, step away, or
        // at the wall wait it out.
        if me.energy <= self.rules.block_fail_cost {
            return if state.room_behind(&self.rules) > 0 {
                Action::Back
            } else {
                Action::Idle
            };
        }
        // My attack was blocked: a robot that blocks loses to a feint.
        if me.last_outcome & O_WAS_BLOCKED != 0 && me.energy >= self.cost(Action::Feint) {
            return Action::Feint;
        }
        // It cannot afford an attack, so my block can only fail.
        let armed = opp.energy >= attack;
        if me.energy >= attack && (!armed || !Self::chance(self.close)) {
            return Action::Attack;
        }
        Action::Block
    }
}

impl Bot for Bulwark {
    fn new() -> Self {
        Bulwark {
            rules: ibc::rules(),
            distance: 0,
            close: [0; 2],
            near: [0; 2],
        }
    }

    fn turn(&mut self, state: &State) -> Action {
        self.observe();
        self.distance = state.distance();
        if state.in_range() {
            return self.close(state);
        }
        let opp = &state.opponent;
        if opp.reboot > 0 || state.distance() > 2 {
            return Action::Forward;
        }
        // Two tiles apart, a step in walks into an attack thrown now. Wait while one is likely.
        let armed = opp.energy >= self.cost(Action::Attack);
        if armed && Self::chance(self.near) {
            return Action::Idle;
        }
        // Ahead on HP and clear of the wall, let the opponent come to me.
        if state.me.hp > opp.hp && state.room_behind(&self.rules) > 1 {
            return Action::Idle;
        }
        Action::Forward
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

//! Piston, the aggressor. It walks in and keeps hitting: a hit pushes the opponent back and carries Piston
//! forward, so the next swing is already in range. It switches to a feint when its attacks are being
//! blocked, and throws a charged attack when it has energy to spare, since a charged attack does the most
//! damage for its energy and wins the trade against an opponent who swings back. A robot that steps back
//! to make my attacks whiff gets chased: a step forward in the same turn keeps it in range, until its wall
//! stops it. Two tiles apart, Piston waits out an opponent that swings at the tile in front of it, and
//! swings itself at one that likes to step in. It watches its own energy: running dry means a reboot, free
//! turns for the opponent, so when the tank is low it steps back and recharges instead of swinging, or
//! blocks an opponent that keeps swinging, which refills the tank.

use ibc::{Action, Bot, Rules, State, O_HIT, O_REBOOTING, O_WAS_BLOCKED};

/// How many observations a count remembers before it starts forgetting the oldest.
const MEMORY: u32 = 24;

pub struct Piston {
    rules: Rules,
    /// Set while backing off to recharge; cleared once energy is back up.
    recharging: bool,
    /// The distance at the start of the turn being played, to file the opponent's action under.
    distance: i32,
    /// In range: how often the opponent stepped back, and how often not.
    retreats: [u32; 2],
    /// In range: how often the opponent blocked, and how often not.
    blocks: [u32; 2],
    /// Two tiles apart: how often the opponent swung at the tile in front of it, stepped in, or neither.
    near: [u32; 3],
}

impl Piston {
    /// Energy below which Piston stops pressing and recharges: two attacks' worth.
    fn low(&self) -> i32 {
        2 * self.rules.cost[Action::Attack as usize]
    }

    /// Energy it waits for before pressing again.
    fn full(&self) -> i32 {
        self.rules.max_energy * 3 / 4
    }

    /// Count the opponent's retreats in range and its swings from two tiles away.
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
                tally(&mut self.retreats, (action != Some(Action::Back)) as usize);
                tally(&mut self.blocks, (action != Some(Action::Block)) as usize);
            }
            2 => {
                let kind = match action {
                    Some(Action::Attack | Action::ChargedAttack) => 0,
                    Some(Action::Forward) => 1,
                    _ => 2,
                };
                tally(&mut self.near, kind);
            }
            _ => {}
        }
    }

    /// A chance of `count` in `count + other`, with a small prior so early guesses stay mixed.
    fn chance([count, other]: [u32; 2]) -> bool {
        ibc::random_below(count + other + 2) < count + 1
    }

    /// Two tiles apart: step in, unless the opponent is likely to swing at me as I arrive, or to step in
    /// itself, when an attack now meets it.
    fn approach(&self, state: &State) -> Action {
        let [swings, forwards, others] = self.near;
        let armed = state.opponent.energy >= self.rules.cost[Action::Attack as usize];
        if armed && Self::chance([swings, forwards + others]) {
            Action::Idle
        } else if Self::chance([forwards, swings + others])
            && self.affordable(state, Action::Attack)
        {
            Action::Attack
        } else {
            Action::Forward
        }
    }

    /// Whether Piston can pay for `action` and have energy left, also if a block stops it and drains
    /// more: an empty tank starts a reboot.
    fn affordable(&self, state: &State, action: Action) -> bool {
        let attack = matches!(action, Action::Attack | Action::ChargedAttack);
        let blocked = attack as i32 * self.rules.drain[Action::Block as usize];
        action.cost(&self.rules) + blocked < state.me.energy
    }

    /// The strike to throw when the robots are adjacent.
    fn strike(&self, state: &State) -> Action {
        let opp = &state.opponent;
        // A rebooting robot cannot block: hit it as hard as possible.
        if opp.reboot > 0 {
            return self.best_attack(state);
        }
        // It likes to step back: follow it, so it stays in range and runs out of room.
        if state.opponent_room_behind(&self.rules) > 0 && Self::chance(self.retreats) {
            return Action::Forward;
        }
        // My attack was stopped last turn: the opponent is blocking, and a feint beats a block.
        if state.me.last_outcome & O_WAS_BLOCKED != 0 && self.affordable(state, Action::Feint) {
            return Action::Feint;
        }
        let roll = ibc::random_below(100);
        // Rich enough: a charged attack does more for its energy, and against a plain attack it is hit
        // but not pushed back.
        let spare = state.me.energy - self.low() >= self.rules.cost[Action::ChargedAttack as usize];
        if spare && roll < 60 {
            return Action::ChargedAttack;
        }
        // A feint only beats a block: throw one as often as the opponent has blocked.
        let [blocks, others] = self.blocks;
        if ibc::random_below(blocks + others + 4) < blocks && self.affordable(state, Action::Feint)
        {
            Action::Feint
        } else {
            Action::Attack
        }
    }

    fn best_attack(&self, state: &State) -> Action {
        if self.affordable(state, Action::ChargedAttack) {
            Action::ChargedAttack
        } else {
            Action::Attack
        }
    }
}

impl Bot for Piston {
    fn new() -> Self {
        Piston {
            rules: ibc::rules(),
            recharging: false,
            distance: 0,
            retreats: [0; 2],
            blocks: [0; 2],
            near: [0; 3],
        }
    }

    fn turn(&mut self, state: &State) -> Action {
        self.observe();
        self.distance = state.distance();
        if state.me.energy < self.low() {
            self.recharging = true;
        } else if state.me.energy >= self.full() {
            self.recharging = false;
        }
        let adjacent = state.in_range();
        // A rebooting opponent is a free hit, whatever my plan was.
        if state.opponent.reboot > 0 && !self.recharging {
            return if adjacent {
                self.best_attack(state)
            } else {
                Action::Forward
            };
        }
        if self.recharging {
            // Out of reach, idling recharges safely. In reach, a block refills the tank if the opponent
            // swings, as one that just hit me will, but a failed one could empty it. Otherwise step away
            // while there is room.
            let can_block = state.me.energy > self.rules.block_fail_cost;
            let pressed = state.me.last_outcome & O_HIT != 0;
            return match (adjacent, state.room_behind(&self.rules) > 0) {
                (false, _) if state.distance() >= 3 => Action::Idle,
                (true, _) if can_block && pressed => Action::Block,
                (false, _) | (true, true) => Action::Back,
                (true, false) if can_block => Action::Block,
                (true, false) => Action::Idle,
            };
        }
        match state.distance() {
            1 => {}
            2 => return self.approach(state),
            _ => return Action::Forward,
        }
        self.strike(state)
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

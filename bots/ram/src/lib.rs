//! Ram, the cornerer. A strike that lands pushes the opponent a tile back and carries Ram a tile forward, so
//! one hit leads to the next until the opponent has its wall behind it and cannot step out of range. Ram
//! counts how the opponent answers in range (a swing, a block, a step back, or anything else) after each
//! of its answers the turn before, and plays what is worth most against that: damage, and every tile of
//! ground as much as three HP. That favours the charged attack into a swing (both are hit, but Ram does
//! more damage and takes the ground), the charged feint into a block, and a step forward after a robot
//! that backs away. When its energy is low a block into an expected swing is worth most, since a block
//! that stops an attack refills the tank.

use ibc::{Action, Bot, Rules, State, O_REBOOTING};

/// How many observations a count remembers before it starts forgetting the oldest.
const MEMORY: u32 = 40;
/// What a tile of ground and a point of energy are worth, in hundredths of an HP.
const GROUND: i32 = 300;
const ENERGY: i32 = 25;
/// Options scoring within this of the best are played too.
const SPREAD: i32 = 150;

/// What the opponent did in range.
#[derive(Clone, Copy, PartialEq, Eq)]
enum Answer {
    Attack,
    Block,
    Back,
    /// A feint, a wait or a step forward: an attack beats them all.
    Open,
}

const ANSWERS: [Answer; 4] = [Answer::Attack, Answer::Block, Answer::Back, Answer::Open];

fn answer(action: i32) -> Answer {
    match Action::from_id(action) {
        Some(Action::Attack | Action::ChargedAttack) => Answer::Attack,
        Some(Action::Block) => Answer::Block,
        Some(Action::Back) => Answer::Back,
        _ => Answer::Open,
    }
}

pub struct Ram {
    rules: Rules,
    /// The situation of the turn being played, or `None` out of range.
    spot: Option<usize>,
    /// In range, by situation (the opponent's answer the turn before): how often it gave each answer.
    close: [[u32; 4]; 4],
    /// Two tiles apart: how often the opponent swung at the tile in front of it, stepped in, or neither.
    near: [u32; 3],
    distance: i32,
}

impl Ram {
    fn cost(&self, action: Action) -> i32 {
        action.cost(&self.rules)
    }

    fn observe(&mut self) {
        let Some(last) = ibc::last_turn() else {
            return;
        };
        if last.opponent_outcome & O_REBOOTING != 0 {
            return;
        }
        let action = Action::from_id(last.opponent_action);
        if let Some(spot) = self.spot {
            tally(&mut self.close[spot], answer(last.opponent_action) as usize);
        } else if self.distance == 2 {
            let kind = match action {
                Some(Action::Attack | Action::ChargedAttack) => 0,
                Some(Action::Forward) => 1,
                _ => 2,
            };
            tally(&mut self.near, kind);
        }
    }

    /// How often the opponent gave each answer in this spot, plus one each, among those it can still
    /// give.
    fn expect(&self, state: &State, spot: usize) -> [i32; 4] {
        let mut weights = self.close[spot].map(|c| c as i32 + 1);
        if state.opponent.energy < self.cost(Action::Attack) {
            weights[Answer::Attack as usize] = 0;
        }
        if state.opponent_room_behind(&self.rules) == 0 {
            weights[Answer::Back as usize] = 0;
        }
        weights
    }

    /// What `mine` is worth against `answer`, in hundredths of an HP: damage dealt minus taken, the
    /// ground won or lost (`GROUND` per tile) and the energy it costs, gains or drains.
    fn worth(&self, mine: Action, answer: Answer) -> i32 {
        use Action::*;
        let r = &self.rules;
        let drain = |a: Action| ENERGY * r.drain[a as usize];
        let hit = |a: Action| 100 * r.damage[a as usize] + GROUND + drain(a);
        let swing = hit(Attack);
        let fight = match (mine, answer) {
            // Both are hit; the charged attack is not pushed back and follows.
            (ChargedAttack, Answer::Attack) => hit(mine) - 100 * r.damage[Attack as usize],
            (Attack, Answer::Attack) => 0,
            (Block, Answer::Attack) => ENERGY * r.block_gain + drain(Block),
            (Back, Answer::Attack) => 0,
            (_, Answer::Attack) => -swing,
            (Feint | ChargedFeint, Answer::Block) => hit(mine),
            (Attack | ChargedAttack, Answer::Block) => -drain(Block),
            (Forward, Answer::Back) => GROUND,
            (Attack | ChargedAttack, Answer::Open) => hit(mine),
            // An open opponent may be feinting.
            (Block, Answer::Open) => -hit(Feint) / 2,
            _ => 0,
        };
        let failed = mine == Block && answer != Answer::Attack;
        let step = if mine == Back { GROUND / 2 } else { 0 };
        fight - step - ENERGY * (mine.cost(r) + failed as i32 * r.block_fail_cost)
    }

    fn close(&self, state: &State, spot: usize) -> Action {
        use Action::*;
        let me = &state.me;
        if state.opponent.reboot > 0 {
            return self.swing(state).unwrap_or(Idle);
        }
        let weights = self.expect(state, spot);
        let total: i32 = weights.iter().sum();
        // Spending the last energy starts a reboot, and so can a block that fails.
        let options = [
            ChargedAttack,
            Attack,
            ChargedFeint,
            Feint,
            Block,
            Forward,
            Back,
            Idle,
        ];
        let scored = options.map(|mine| {
            let unsafe_block = mine == Block && me.energy <= self.rules.block_fail_cost;
            let walled = mine == Back && state.room_behind(&self.rules) == 0;
            // An attack that is blocked loses what the block drains, too.
            let attack = matches!(mine, Attack | ChargedAttack);
            let most = self.cost(mine) + attack as i32 * self.rules.drain[Block as usize];
            if most > 0 && most >= me.energy || unsafe_block || walled {
                return i32::MIN;
            }
            let sum: i32 = ANSWERS
                .iter()
                .zip(weights)
                .map(|(answer, w)| w * self.worth(mine, *answer))
                .sum();
            sum / total.max(1)
        });
        // Mix among the options close to the best, weighted by how close, so Ram cannot be read in turn.
        let best = scored.iter().copied().max().unwrap_or(0);
        let floor = best - SPREAD;
        let chances = scored.map(|v| (v.max(floor) - floor) as u32);
        let mut roll = ibc::random_below(chances.iter().sum());
        for (mine, c) in options.iter().zip(chances) {
            if roll < c {
                return *mine;
            }
            roll -= c;
        }
        Idle
    }

    /// The charged attack if Ram can pay for it, else the plain one, keeping some energy either way.
    fn swing(&self, state: &State) -> Option<Action> {
        [Action::ChargedAttack, Action::Attack]
            .into_iter()
            .find(|a| self.cost(*a) < state.me.energy)
    }

    /// A chance of `count` in `total`, with a small prior so early guesses stay mixed.
    fn chance(count: u32, total: u32) -> bool {
        ibc::random_below(total + 2) < count + 1
    }

    /// Two tiles apart: step in, unless the opponent is likely to swing at Ram as it arrives, or to step
    /// in itself, when an attack thrown now meets it.
    fn approach(&self, state: &State) -> Action {
        let [swings, forwards, others] = self.near;
        let total = swings + forwards + others;
        let armed = state.opponent.energy >= self.cost(Action::Attack);
        if armed && Self::chance(swings, total) {
            return Action::Idle;
        }
        if Self::chance(forwards, total) {
            if let Some(a) = self.swing(state) {
                return a;
            }
        }
        // Arrive with enough to strike.
        if state.me.energy >= self.rules.max_energy / 2 {
            Action::Forward
        } else {
            Action::Idle
        }
    }
}

impl Bot for Ram {
    fn new() -> Self {
        Ram {
            rules: ibc::rules(),
            spot: None,
            close: [[0; 4]; 4],
            near: [0; 3],
            distance: 0,
        }
    }

    fn turn(&mut self, state: &State) -> Action {
        self.observe();
        self.distance = state.distance();
        self.spot = state
            .in_range()
            .then_some(answer(state.opponent.last_action) as usize);
        match (self.spot, state.distance()) {
            (Some(spot), _) => self.close(state, spot),
            (None, 2) if state.opponent.reboot == 0 => self.approach(state),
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

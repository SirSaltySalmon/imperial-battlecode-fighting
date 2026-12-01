//! Siphon, the energy fighter. It plays for the opponent's tank instead of its HP: a robot at 0 energy
//! reboots and takes charged attacks for free. Siphon scores each of its actions against a guess of the
//! opponent's next one, like Cortex, but counts energy on both sides: what a block gains it and takes from
//! the attacker, what a charged strike that lands drains, what a strike that is blocked or whiffs costs the
//! opponent, and above all a reboot. So it blocks and steps away from a robot that swings, feints a robot
//! too poor to survive a failed block, and spends what it has saved on charged strikes, most of all when
//! the drain would empty the opponent's tank.

use ibc::{Action, Bot, Rules, State, ACTION_COUNT, O_REBOOTING};

/// Situations: distance 1, 2 or 3+, times what the opponent's energy still pays for (nothing, a plain
/// strike, a charged one).
const CONTEXTS: usize = 9;

/// Score units per HP of damage, and what one point of energy is worth in them, on either side.
const HP: i32 = 100;
const ENERGY: i32 = 30;
/// What each point of energy short of a charged attack that a block may stop is worth on top: a robot
/// that cannot throw one has no threat left, and a failed block or a drain away from a reboot.
const SHORT: i32 = 40;
/// What a reboot is worth to the robot that does not have it: the charged attacks it lands for free.
const REBOOT: i32 = 30 * HP;
/// What one tile of ground is worth.
const GROUND: i32 = 2 * HP;
/// What one tile nearer the opponent is worth.
const CLOSER: i32 = HP;

pub struct Siphon {
    rules: Rules,
    /// How often the opponent chose each action in each situation.
    counts: [[u32; ACTION_COUNT]; CONTEXTS],
    /// The situation of the turn being played.
    context: usize,
}

impl Siphon {
    fn context(&self, state: &State) -> usize {
        let distance = state.distance().min(3) as usize - 1;
        let energy = state.opponent.energy;
        let purse = (energy >= Action::Feint.cost(&self.rules)) as usize
            + (energy >= Action::ChargedFeint.cost(&self.rules)) as usize;
        distance * 3 + purse
    }

    /// The opponent's chances of playing each action now, in counts: this situation weighs four times as
    /// much as the same distance with another purse, and every affordable action keeps a little weight.
    fn guess(&self, state: &State) -> [u32; ACTION_COUNT] {
        let row = self.context / 3 * 3;
        let mut weights = [1; ACTION_COUNT];
        for (a, w) in weights.iter_mut().enumerate() {
            let same_distance: u32 = (row..row + 3).map(|c| self.counts[c][a]).sum();
            *w += 4 * self.counts[self.context][a] + same_distance;
            if Action::ALL[a].cost(&self.rules) > state.opponent.energy {
                *w = 0;
            }
        }
        weights
    }

    /// What playing `mine` against `theirs` is worth to me: damage dealt minus taken, energy the opponent
    /// loses minus energy I lose, reboots and ground.
    fn score(&self, state: &State, mine: Action, theirs: Action) -> i32 {
        let r = &self.rules;
        let robots = [&state.me, &state.opponent];
        let mut rooms = [state.room_behind(r), state.opponent_room_behind(r)];
        let acts = [mine, theirs];
        let mut gap = state.distance();
        for i in 0..2 {
            if acts[i] == Action::Back && rooms[i] > 0 {
                gap += 1;
                rooms[i] -= 1;
            }
        }
        let forwards = acts.iter().filter(|&&a| a == Action::Forward).count() as i32;
        gap = match (forwards, gap) {
            (2, 2) if rooms[0] == rooms[1] => 2,
            (_, g) => (g - forwards).max(1),
        };
        let lands = [0, 1].map(|i| gap == 1 && strike(acts[i], acts[1 - i]));
        let charged = [0, 1]
            .map(|i| lands[i] && matches!(acts[i], Action::ChargedAttack | Action::ChargedFeint));
        let pushed =
            [0, 1].map(|i| lands[1 - i] && rooms[i] > 0 && !(charged[i] && !charged[1 - i]));
        let in_range = gap == 1;
        let purse = Action::ChargedAttack.cost(r) + r.drain[Action::Block as usize];
        // Each robot's side of the turn, as that robot sees it.
        let side = |i: usize| {
            let mut score = 0;
            if lands[i] {
                score += HP * r.damage[acts[i] as usize];
            }
            let mut energy = robots[i].energy - acts[i].cost(r);
            if acts[i] == Action::Block {
                let attacked = matches!(acts[1 - i], Action::Attack | Action::ChargedAttack);
                energy = if in_range && attacked {
                    (energy + r.block_gain).min(r.max_energy)
                } else {
                    (energy - r.block_fail_cost).max(0)
                };
            }
            // What succeeds takes energy from the other robot: a strike that lands, a block that stops
            // an attack.
            let attacks = matches!(acts[i], Action::Attack | Action::ChargedAttack);
            if lands[1 - i] || (in_range && attacks && acts[1 - i] == Action::Block) {
                energy = (energy - r.drain[acts[1 - i] as usize]).max(0);
            }
            if energy == 0 {
                score -= REBOOT;
            }
            let short = |e: i32| (purse - e).max(0);
            score + ENERGY * (energy - robots[i].energy)
                - SHORT * (short(energy) - short(robots[i].energy))
                + GROUND * pushed[1 - i] as i32
        };
        if pushed[0] && pushed[1] {
            gap += 2;
        }
        side(0) - side(1) + CLOSER * (state.distance() - gap)
    }
}

/// Whether `a` lands on a robot doing `b`, when they are adjacent (`docs/RULES.md`, combat).
fn strike(a: Action, b: Action) -> bool {
    use Action::*;
    match a {
        Attack | ChargedAttack => b != Block,
        Feint => b == Block,
        ChargedFeint => matches!(b, Block | Feint),
        _ => false,
    }
}

impl Bot for Siphon {
    fn new() -> Self {
        Siphon {
            rules: ibc::rules(),
            counts: [[0; ACTION_COUNT]; CONTEXTS],
            context: 0,
        }
    }

    fn turn(&mut self, state: &State) -> Action {
        if let Some(last) = ibc::history(state.turn - 1) {
            if last.opponent_outcome & O_REBOOTING == 0 {
                self.counts[self.context][last.opponent_action as usize] += 1;
            }
        }
        self.context = self.context(state);
        let guess = if state.opponent.reboot > 0 {
            let mut idle = [0; ACTION_COUNT];
            idle[Action::Idle as usize] = 1;
            idle
        } else {
            self.guess(state)
        };
        let total: u32 = guess.iter().sum();
        // Expected score of each affordable action.
        let mut expected = [i32::MIN; ACTION_COUNT];
        for mine in Action::ALL {
            if mine.cost(&self.rules) > state.me.energy {
                continue;
            }
            let sum: i64 = Action::ALL
                .iter()
                .map(|&theirs| {
                    guess[theirs as usize] as i64 * self.score(state, mine, theirs) as i64
                })
                .sum();
            expected[mine as usize] = (sum / total as i64) as i32;
        }
        // Mix: every action within `spread` of the best is a candidate, weighted by how close it is.
        let best = expected.iter().copied().max().unwrap_or(0);
        let spread = 6 * HP;
        let weights = expected.map(|e| (e.max(best - spread) - (best - spread)) as u32);
        let mut roll = ibc::random_below(weights.iter().sum());
        for (a, w) in weights.iter().enumerate() {
            if roll < *w {
                return Action::ALL[a];
            }
            roll -= w;
        }
        Action::Idle
    }
}

//! Cortex, the predictor. It reads the match history to count what the opponent chose in each situation
//! (the distance between the robots and the opponent's previous action), turns those counts into a guess
//! of what comes next, and scores each of its own actions against that guess with a one-turn model of the
//! rules. It does not always play the best score: it picks among the actions that score close to the best,
//! weighted by how close, so an opponent cannot predict it in turn.

use ibc::{Action, Bot, Rules, State, ACTION_COUNT, O_REBOOTING};

/// Situations: distance 1, 2 or 3+, times the opponent's previous action (or none).
const CONTEXTS: usize = 3 * (ACTION_COUNT + 1);

/// Score units per HP of damage, and what one point of energy is worth in them.
const HP: i32 = 100;
const ENERGY: i32 = 25;
/// What ending a turn with an empty tank, and so rebooting, costs in score units.
const REBOOT: i32 = 20 * HP;
/// What one tile nearer the opponent is worth: the match is won up close.
const CLOSER: i32 = HP;
/// What one tile of ground is worth: a robot pushed to its wall can no longer step out of range.
const GROUND: i32 = 2 * HP;

pub struct Cortex {
    rules: Rules,
    /// How often the opponent chose each action in each situation.
    counts: [[u32; ACTION_COUNT]; CONTEXTS],
    /// The situation of the turn being played.
    context: usize,
}

fn context(state: &State) -> usize {
    let distance = state.distance().min(3) as usize - 1;
    let last = Action::from_id(state.opponent.last_action).map_or(ACTION_COUNT, |a| a as usize);
    distance * (ACTION_COUNT + 1) + last
}

impl Cortex {
    /// The opponent's chances of playing each action now, in counts: this situation weighs four times as
    /// much as the same distance after any action, and every action keeps a little weight.
    fn guess(&self, state: &State) -> [u32; ACTION_COUNT] {
        let row = self.context / (ACTION_COUNT + 1) * (ACTION_COUNT + 1);
        let mut weights = [1; ACTION_COUNT];
        for (a, w) in weights.iter_mut().enumerate() {
            let same_distance: u32 = (row..row + ACTION_COUNT + 1)
                .map(|c| self.counts[c][a])
                .sum();
            *w += 4 * self.counts[self.context][a] + same_distance;
            // It cannot do what it cannot pay for.
            if Action::ALL[a].cost(&self.rules) > state.opponent.energy {
                *w = 0;
            }
        }
        weights[Action::Idle as usize] += 1;
        weights
    }

    /// Damage I deal minus damage I take if I play `mine` and the opponent plays `theirs`, less the energy
    /// my action costs, plus the ground I take, in score units.
    fn score(&self, state: &State, mine: Action, theirs: Action) -> i32 {
        let r = &self.rules;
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
        let mut score = -ENERGY * mine.cost(r);
        if lands[0] {
            score += HP * r.damage[mine as usize];
        }
        if lands[1] {
            score -= HP * r.damage[theirs as usize];
        }
        // A robot that is hit is pushed back, unless its wall is behind it or its charged strike met a
        // plain one; a robot that lands and stays where it is follows the one it pushed.
        let charged = [0, 1]
            .map(|i| lands[i] && matches!(acts[i], Action::ChargedAttack | Action::ChargedFeint));
        let pushed =
            [0, 1].map(|i| lands[1 - i] && rooms[i] > 0 && !(charged[i] && !charged[1 - i]));
        score += GROUND * (pushed[1] as i32 - pushed[0] as i32);
        if pushed[0] && pushed[1] {
            gap += 2;
        }
        let attacked = matches!(theirs, Action::Attack | Action::ChargedAttack);
        let mut spent = mine.cost(r);
        if mine == Action::Block {
            if gap == 1 && attacked {
                score += ENERGY * r.block_gain.min(r.max_energy - state.me.energy);
            } else {
                score -= ENERGY * r.block_fail_cost;
                spent += r.block_fail_cost;
            }
        }
        // What succeeds takes energy from the other robot: a strike that lands, a block that stops an
        // attack.
        let stopped = |a: Action, b: Action| {
            gap == 1 && b == Action::Block && matches!(a, Action::Attack | Action::ChargedAttack)
        };
        if lands[0] || stopped(theirs, mine) {
            score += ENERGY * r.drain[mine as usize].min(state.opponent.energy);
        }
        if lands[1] || stopped(mine, theirs) {
            score -= ENERGY * r.drain[theirs as usize];
            spent += r.drain[theirs as usize];
        }
        if spent > 0 && spent >= state.me.energy {
            score -= REBOOT;
        }
        score += CLOSER * (state.distance() - gap);
        score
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

impl Bot for Cortex {
    fn new() -> Self {
        Cortex {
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
        self.context = context(state);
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
        let spread = 8 * HP;
        let weights = expected.map(|e| (e.max(best - spread) - (best - spread)) as u32);
        // The best action weighs `spread`, so the sum is never 0.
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

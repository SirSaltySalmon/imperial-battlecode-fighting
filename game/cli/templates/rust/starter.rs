//! {{name}}: a Duel bot. `turn` is called once per turn and returns what your robot does;
//! sdk/docs/RULES.md says what beats what, sdk/rust/README.md lists everything you can read.
//!
//! The plan: walk into range, count what the opponent chooses, and play the action that does the most
//! damage minus damage taken against those counts (a "best response", as in fictitious play), without
//! ever spending energy down to 0. Ideas worth trying, one at a time, checking each with `ibc report`:
//! - Count recent turns more than old ones: many opponents change plans during a match.
//! - Count what the opponent does after each of your actions, not overall: habits are often replies.
//! - Weigh energy: a charged attack that wins now may leave you unable to answer next turn.
//! - Count the energy a block gains when it stops an attack (`rules.block_gain`), not only damage, and
//!   the energy a charged strike or a block takes from the other robot (`rules.drain`).
//! - Keep room behind you (`state.room_behind(&self.rules)`): against your wall `Back` does nothing, so you
//!   cannot step out of range.

use ibc::{Action, Bot, Rules, State, ACTION_COUNT};

/// What the bot considers once in range. `Back` steps out of range: free, and every strike misses (unless
/// the robot is against its wall and cannot step back, which `turn` checks).
const OPTIONS: [Action; 6] = [
    Action::Attack,
    Action::Block,
    Action::Feint,
    Action::ChargedAttack,
    Action::ChargedFeint,
    Action::Back,
];

/// Whether `mine` hits a robot that chooses `theirs`, both on adjacent tiles (the combat table of
/// sdk/docs/RULES.md). A robot that steps back leaves range, so nothing hits it (this ignores walls).
fn hits(mine: Action, theirs: Action) -> bool {
    use Action::*;
    match mine {
        Attack => !matches!(theirs, Block | Back),
        ChargedAttack => !matches!(theirs, Block | Back),
        Feint => theirs == Block,
        ChargedFeint => matches!(theirs, Block | Feint),
        _ => false,
    }
}

pub struct {{type}} {
    rules: Rules,
    /// How many times the opponent chose each action, by action id. Starts at 1 for each: before it has
    /// seen anything, the bot takes every action as equally likely.
    seen: [i32; ACTION_COUNT],
}

impl {{type}} {
    /// Damage dealt minus damage taken by `mine`, summed over what the opponent has chosen.
    fn value(&self, mine: Action) -> i32 {
        let damage = |a: Action| self.rules.damage[a.id() as usize];
        let net = |theirs: Action| {
            damage(mine) * hits(mine, theirs) as i32 - damage(theirs) * hits(theirs, mine) as i32
        };
        Action::ALL
            .iter()
            .map(|&theirs| self.seen[theirs.id() as usize] * net(theirs))
            .sum()
    }

    /// Whether `action` leaves energy above 0 even in the worst case. At 0 a robot reboots and loses its
    /// next turns, and a block that stops nothing costs `block_fail_cost`.
    fn affordable(&self, action: Action, energy: i32) -> bool {
        let fail = match action {
            Action::Block => self.rules.block_fail_cost,
            _ => 0,
        };
        action.cost(&self.rules) + fail < energy
    }
}

impl Bot for {{type}} {
    fn new() -> Self {
        {{type}} {
            rules: ibc::rules(),
            seen: [1; ACTION_COUNT],
        }
    }

    fn turn(&mut self, state: &State) -> Action {
        // What the opponent chose last turn (`ibc::history` reads any finished turn).
        if let Some(last) = ibc::history(state.turn - 1) {
            if let Some(action) = Action::from_id(last.opponent_action) {
                self.seen[action.id() as usize] += 1;
            }
        }
        // While rebooting, nothing the robot chooses happens.
        if state.me.reboot > 0 {
            return Action::Idle;
        }
        if !state.in_range() {
            return Action::Forward;
        }
        let mut options: Vec<Action> = OPTIONS
            .into_iter()
            .filter(|&a| self.affordable(a, state.me.energy))
            .filter(|&a| a != Action::Back || state.room_behind(&self.rules) > 0)
            .collect();
        options.sort_by_key(|&a| -self.value(a));
        // One turn in eight, the second best: an opponent that reads you is then wrong sometimes.
        let pick = (options.len() > 1 && ibc::random_below(8) == 0) as usize;
        // Nothing affordable: idle, which regains energy.
        options.get(pick).copied().unwrap_or(Action::Idle)
    }
}

//! The starter bot. It walks into range, counts what the opponent does there, and plays the action that
//! beats its favourite, with some randomness so that it cannot be read in turn. It never lets its energy
//! reach 0, which would start a reboot. It is a starting point, not a strong bot: change anything.
//!
//! The same bot is written in Rust, C++ and Python, line for line (rust-starter, cpp-starter, py-starter).
//!
//!   ibc build bots/rust-starter                           # compile it
//!   ibc run bots/rust-starter bots/py-starter --seed 1    # play one match and print the result and the logs
//!   ibc view                                              # watch the match in the browser
//!
//! The rules: RULES.md. The SDK: the README in sdk/rust.
use ibc::{Action, Bot, Rules, State};

/// What beats each action the opponent may choose in range (RULES.md, "How a turn plays out").
const COUNTER: [(Action, Action); 5] = [
    (Action::Attack, Action::Block), // a block stops an attack and gains energy
    (Action::Block, Action::Feint),  // a feint hits a block
    (Action::Feint, Action::Attack), // an attack hits a feinter
    (Action::ChargedAttack, Action::Block), // a block stops a charged attack like any other
    (Action::ChargedFeint, Action::Attack), // an attack beats a charged feint like any other
];

pub struct Starter {
    /// Start-up. The rules do not change during a match: read them once.
    rules: Rules,
    /// How often the opponent chose each action on a turn that started in range, by action id.
    seen: [i32; ibc::ACTION_COUNT],
    /// Whether the robots were in range at the start of the previous turn.
    was_in_range: bool,
    /// The (opponent action, our answer) we play against, `None` until the opponent has shown one; kept to
    /// log when it changes. Logs cost fuel, so the bot writes few: one line here and one per change.
    predicted: Option<(Action, Action)>,
}

impl Bot for Starter {
    fn new() -> Self {
        let rules = ibc::rules();
        let start = ibc::state();
        ibc::log!(
            "starter: turn {}, side {}, {} tiles apart in {}, {} turns; attack costs {}, does {}; fuel left {}",
            start.turn, start.side, start.distance(), rules.arena_width, rules.max_turns,
            Action::Attack.cost(&rules), rules.damage[Action::Attack as usize], ibc::fuel_remaining()
        );
        Starter {
            rules,
            seen: [0; ibc::ACTION_COUNT],
            was_in_range: false,
            predicted: None,
        }
    }

    fn turn(&mut self, state: &State) -> Action {
        self.learn(state);
        // A rebooting robot's action is ignored.
        if state.me.reboot > 0 {
            return Action::Idle;
        }
        // Below the price of a charged attack, rest: 0 energy starts a reboot.
        let tired = state.me.energy <= Action::ChargedAttack.cost(&self.rules);
        if !state.in_range() {
            return if tired { Action::Idle } else { Action::Forward };
        }
        if tired {
            // Step out of reach, unless the wall is behind us; then block, which gains energy if an
            // attack comes but costs block_fail_cost if none does, or idle.
            if state.room_behind(&self.rules) > 0 {
                return Action::Back;
            }
            if state.me.energy > self.rules.block_fail_cost && ibc::random_below(2) == 0 {
                return Action::Block;
            }
            return Action::Idle;
        }
        // A rebooting opponent cannot block: hit it as hard as we can (not tired, so we can pay for it).
        if state.opponent.reboot > 0 {
            return Action::ChargedAttack;
        }
        // One attack would knock the opponent out: take the shot.
        if state.opponent.hp <= self.rules.damage[Action::Attack as usize] {
            return Action::Attack;
        }
        let best = self.favourite();
        // Counts only grow: once there is a favourite there always is one, so a change is never to None.
        if best != self.predicted {
            self.predicted = best;
            let (theirs, ours) = best.unwrap();
            ibc::log!(
                "turn {}, hp {} to {}: the opponent favours {}, so {}",
                state.turn,
                state.me.hp,
                state.opponent.hp,
                theirs.name(),
                ours.name()
            );
        }
        let mut choice = match best {
            Some((_, ours)) => ours,
            None => Action::Attack,
        };
        // One turn in four, something else, so the opponent cannot simply counter the counter.
        if ibc::random_below(4) == 0 {
            choice = [Action::Attack, Action::Block, Action::Feint][ibc::random_below(3) as usize];
        }
        // An opponent that cannot pay for an attack will not attack: a block would stop nothing.
        if choice == Action::Block && state.opponent.energy < Action::Attack.cost(&self.rules) {
            choice = Action::Attack;
        }
        // Never spend down to 0. A block costs block_fail_cost when it stops nothing.
        let worst = if choice == Action::Block {
            self.rules.block_fail_cost
        } else {
            choice.cost(&self.rules)
        };
        if worst >= state.me.energy {
            return Action::Idle;
        }
        choice
    }
}

impl Starter {
    /// Count the opponent's action in the turn that just finished, if that turn was close combat.
    fn learn(&mut self, state: &State) {
        // One record a turn, the one just finished (ibc::last_turn() reads the same): re-reading the whole
        // history every turn costs fuel.
        let last = ibc::history(state.turn - 1);
        // A turn the opponent lost to a reboot says nothing about what it likes to do.
        if let Some(last) = last {
            if self.was_in_range && last.opponent_outcome & ibc::O_REBOOTING == 0 {
                if let Some(theirs) = Action::from_id(last.opponent_action) {
                    self.seen[theirs as usize] += 1;
                }
            }
        }
        self.was_in_range = state.in_range();
    }

    /// The opponent's most frequent in-range action we have an answer to, as (its action, our answer).
    fn favourite(&self) -> Option<(Action, Action)> {
        let mut best: Option<(Action, Action)> = None;
        for (theirs, ours) in COUNTER {
            if self.seen[theirs as usize] > 0
                && best.is_none_or(|b| self.seen[theirs as usize] > self.seen[b.0 as usize])
            {
                best = Some((theirs, ours));
            }
        }
        best
    }
}

ibc::bot!(Starter);

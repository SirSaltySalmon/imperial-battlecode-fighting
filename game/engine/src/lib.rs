//! Duel: a deterministic 1v1 fighting game between two robots on a line of tiles. Each turn both bots choose
//! one action; `resolve` plays them at the same time. See `docs/RULES.md` for the game and `docs/ABI.md` for
//! what bots see.
//!
//! Rules of this crate (they keep matches bit-identical on every machine, natively and in wasm): integers
//! only, no floats, no `HashMap` iteration, no `usize` in state or output, no clocks, no I/O, no randomness.
//! The match seed never reaches the engine: it seeds the random numbers the platform gives each bot.

mod game;
mod report;
pub mod resolve;
pub mod rules;

pub use ibc_abi as abi;
pub use ibc_game::StateHashes;
pub use report::{frame as frame_json, rules as rules_json, summary as summary_json};
pub use resolve::{Robot, Turn};
pub use rules::Ruleset;

use ibc_abi::{
    bytes_of, Host, RobotInfo, State, TurnRecord, ACTION_COUNT, A_IDLE, ERR_BAD_ARG,
    ERR_NOT_ALLOWED, MAX_ACTS_PER_TURN, OK,
};
use ibc_game::{Fnv, RecordedInput};

pub const ENGINE_VERSION: &str = env!("CARGO_PKG_VERSION");

/// The game, as the platform's apps name it (`the-game` in the workspace manifest).
pub type Entry = Match;

/// One match. Drive it with: let each robot's bot call the `Host` methods, then `step()`.
pub struct Match {
    pub rules: Ruleset,
    turn: u32,
    robots: [Robot; 2],
    /// A robot whose bot crashed idles for the rest of the match.
    faulted: [bool; 2],
    /// The action each robot has chosen for the turn being played.
    chosen: [Option<i32>; 2],
    /// How many times each robot has chosen this turn (`MAX_ACTS_PER_TURN`).
    acts: [i32; 2],
    /// Every finished turn: what `history` reads and the summary counts.
    log: Vec<Turn>,
    /// Hash of `log`, extended a turn at a time so that hashing the state does not walk the log.
    log_hash: u64,
    /// Accepted inputs since they were last taken, for the replay.
    recorded: Vec<RecordedInput>,
}

impl Match {
    pub fn new(rules: Ruleset) -> Match {
        Match {
            robots: resolve::start(&rules.game),
            rules,
            turn: 0,
            faulted: [false; 2],
            chosen: [None; 2],
            acts: [0; 2],
            log: Vec::new(),
            log_hash: Fnv::new().finish(),
            recorded: Vec::new(),
        }
    }

    pub fn turn(&self) -> u32 {
        self.turn
    }

    pub fn robots(&self) -> &[Robot; 2] {
        &self.robots
    }

    /// Every finished turn, oldest first.
    pub fn log(&self) -> &[Turn] {
        &self.log
    }

    pub fn finished(&self) -> bool {
        self.robots.iter().any(|r| r.hp == 0) || self.turn >= self.rules.game.max_turns as u32
    }

    /// The robot with more HP once the match is over; `None` while it runs and for a draw.
    pub fn winner(&self) -> Option<i32> {
        let [a, b] = self.robots.map(|r| r.hp);
        (self.finished() && a != b).then_some((b > a) as i32)
    }

    /// Play the turn with what the robots chose, then clear the choices.
    pub fn step(&mut self) {
        if self.finished() {
            return;
        }
        let chosen = self.chosen.map(|c| c.unwrap_or(A_IDLE));
        let turn = resolve::resolve(&self.rules.game, &mut self.robots, chosen);
        let mut h = Fnv::new();
        h.u64(self.log_hash);
        let fields = [turn.actions, turn.outcomes, turn.damage, turn.from, turn.to];
        for v in fields.into_iter().flatten() {
            h.i32(v);
        }
        self.log_hash = h.finish();
        self.log.push(turn);
        self.chosen = [None; 2];
        self.acts = [0; 2];
        self.turn += 1;
    }

    /// The bot of `robot` crashed: the robot idles from the next turn on.
    pub fn fault(&mut self, robot: u32) {
        if let Some(f) = self.faulted.get_mut(robot as usize) {
            *f = true;
        }
    }

    pub fn state_hashes(&self) -> StateHashes {
        let mut h = Fnv::new();
        h.u64(self.turn as u64);
        for i in 0..2 {
            let r = &self.robots[i];
            for v in [r.pos, r.hp, r.energy, r.reboot] {
                h.i32(v);
            }
            h.i32(self.faulted[i] as i32);
            h.i32(self.chosen[i].unwrap_or(-1));
            h.i32(self.acts[i]);
        }
        h.u64(self.log_hash);
        // Duel has no private inputs, so nothing a team does changes a memory hash.
        StateHashes {
            world: h.finish(),
            memory: [0, 0],
        }
    }

    /// `OK` if `robot` may choose `action` now, else why not.
    fn may_act(&self, robot: u32, action: i32) -> i32 {
        let Some(r) = self.robots.get(robot as usize) else {
            return ERR_BAD_ARG;
        };
        if !(0..ACTION_COUNT as i32).contains(&action) {
            ERR_BAD_ARG
        } else if self.faulted[robot as usize]
            || r.reboot > 0
            || self.finished()
            || self.acts[robot as usize] >= MAX_ACTS_PER_TURN
        {
            ERR_NOT_ALLOWED
        } else {
            OK
        }
    }

    /// `act` without recording it: what a bot's call and a replayed input both do.
    fn choose(&mut self, robot: u32, action: i32) -> i32 {
        let code = self.may_act(robot, action);
        if code == OK {
            self.chosen[robot as usize] = Some(action);
            self.acts[robot as usize] += 1;
        }
        code
    }

    fn info(&self, robot: usize) -> RobotInfo {
        let r = &self.robots[robot];
        let last = self.log.last();
        RobotInfo {
            pos: r.pos,
            hp: r.hp,
            energy: r.energy,
            reboot: r.reboot,
            last_action: last.map_or(-1, |t| t.actions[robot]),
            last_outcome: last.map_or(0, |t| t.outcomes[robot]),
        }
    }
}

impl Host for Match {
    fn state(&self, robot: u32, out: &mut Vec<u8>) -> i32 {
        if robot > 1 {
            return ERR_BAD_ARG;
        }
        let me = robot as usize;
        let state = State {
            turn: self.turn as i32,
            side: me as i32,
            me: self.info(me),
            opponent: self.info(1 - me),
        };
        out.extend_from_slice(bytes_of(&state));
        core::mem::size_of::<State>() as i32
    }

    fn history(&self, robot: u32, turn: i32, out: &mut Vec<u8>) -> i32 {
        let Some(t) = usize::try_from(turn).ok().and_then(|i| self.log.get(i)) else {
            return ERR_BAD_ARG;
        };
        if robot > 1 {
            return ERR_BAD_ARG;
        }
        let (me, them) = (robot as usize, 1 - robot as usize);
        let record = TurnRecord {
            turn,
            my_action: t.actions[me],
            opponent_action: t.actions[them],
            my_outcome: t.outcomes[me],
            opponent_outcome: t.outcomes[them],
            my_damage: t.damage[me],
            opponent_damage: t.damage[them],
            my_pos: t.to[me],
            opponent_pos: t.to[them],
        };
        out.extend_from_slice(bytes_of(&record));
        core::mem::size_of::<TurnRecord>() as i32
    }

    fn rules(&self, out: &mut Vec<u8>) -> i32 {
        out.extend_from_slice(bytes_of(&self.rules.game));
        core::mem::size_of::<ibc_abi::Rules>() as i32
    }

    fn act(&mut self, robot: u32, action: i32) -> i32 {
        let code = self.choose(robot, action);
        if code == OK {
            self.recorded.push(RecordedInput {
                unit: robot,
                private: false,
                data: vec![action as u8],
            });
        }
        code
    }
}

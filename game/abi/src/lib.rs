//! The bot ABI of Duel: everything a bot and the host agree on. ABI.md (in the docs) explains it; this file is the
//! source of truth, and the C++ and Python SDKs mirror it.
//!
//! A bot is a wasm module that imports its host calls from module `IMPORT_MODULE`. Every call takes `i32`
//! arguments and returns one `i32`: `OK` (0) or a length on success, a negative `ERR_*` code otherwise.
//! Records are `#[repr(C)]` structs of `i32` only, written little-endian into the bot's memory.
//!
//! | Import | Fuel | |
//! |---|---|---|
//! | `end_turn()` | | platform: finish this turn |
//! | `fuel_remaining() -> i64` | | platform: fuel left this turn |
//! | `log(ptr, len) -> i32` | | platform: append to this robot's log |
//! | `state(ptr, cap) -> i32` | `FUEL_STATE` | write a `State`, return its length |
//! | `history(turn, ptr, cap) -> i32` | `FUEL_HISTORY` | write the `TurnRecord` of a finished turn |
//! | `rules(ptr, cap) -> i32` | `FUEL_RULES` | write the `Rules` of this match |
//! | `act(action) -> i32` | `FUEL_ACT` | choose this turn's action (`A_*`); the last accepted call of a turn counts |
//!
//! A record call writes at most `cap` bytes: a bot built against a shorter, older record reads the prefix it
//! knows. From the first release, changes to this file are additive: new fields go at the end of a record, new
//! ids after the last. Before it there are no participants' bots to keep working, so it changes freely.
#![cfg_attr(not(feature = "host"), no_std)]

pub const ABI_VERSION: u32 = 1;
pub const IMPORT_MODULE: &str = "ibc";

// ---- return codes ----

pub const OK: i32 = 0;
/// An argument is out of range: an unknown action, a turn that has not been played.
pub const ERR_BAD_ARG: i32 = -1;
/// A pointer and length that are not inside the bot's memory.
pub const ERR_BAD_PTR: i32 = -2;
/// The robot cannot do this now: it is rebooting, the match is over, or it has already called `act`
/// `MAX_ACTS_PER_TURN` times this turn.
pub const ERR_NOT_ALLOWED: i32 = -3;

// ---- actions ----

/// Do nothing. Free, and what a robot does when it chooses nothing.
pub const A_IDLE: i32 = 0;
pub const A_ATTACK: i32 = 1;
pub const A_BLOCK: i32 = 2;
pub const A_FEINT: i32 = 3;
pub const A_CHARGED_ATTACK: i32 = 4;
pub const A_CHARGED_FEINT: i32 = 5;
/// One tile toward the opponent.
pub const A_FORWARD: i32 = 6;
/// One tile toward your own wall.
pub const A_BACK: i32 = 7;
pub const ACTION_COUNT: usize = 8;
/// Most `act` calls a robot may make in one turn; later ones return `ERR_NOT_ALLOWED`. A replay records
/// every accepted call, so this bounds what a bot can add to it.
pub const MAX_ACTS_PER_TURN: i32 = 4;

/// Lower-case names of the actions, by id.
pub const ACTION_NAMES: [&str; ACTION_COUNT] = [
    "idle",
    "attack",
    "block",
    "feint",
    "charged_attack",
    "charged_feint",
    "forward",
    "back",
];

// ---- outcome flags ----
// What happened to one robot in one turn: a bit set of these.

/// The turn was lost to a reboot: the robot did nothing.
pub const O_REBOOTING: i32 = 1 << 0;
/// The chosen action cost more energy than the robot had: it idled instead.
pub const O_UNAFFORDABLE: i32 = 1 << 1;
/// The robot moved one tile by its own action.
pub const O_MOVED: i32 = 1 << 2;
/// The robot tried to move and could not: a wall, the opponent, or it lost the tile to the opponent.
pub const O_MOVE_BLOCKED: i32 = 1 << 3;
/// The robot's attack or feint did damage.
pub const O_LANDED: i32 = 1 << 4;
/// The robot took damage.
pub const O_HIT: i32 = 1 << 5;
/// The robot's block stopped an attack, and gained energy.
pub const O_BLOCKED: i32 = 1 << 6;
/// The robot's attack was stopped by a block.
pub const O_WAS_BLOCKED: i32 = 1 << 7;
/// The robot's attack or feint did nothing: out of range, or a feint that met nothing it beats.
pub const O_WHIFFED: i32 = 1 << 8;
/// The robot's block met no attack and cost energy.
pub const O_BLOCK_FAILED: i32 = 1 << 9;
/// The robot was pushed back one tile by a hit.
pub const O_KNOCKED_BACK: i32 = 1 << 10;
/// The robot's energy reached 0 this turn: it reboots for the next turns.
pub const O_REBOOT_START: i32 = 1 << 11;
/// The robot's HP reached 0.
pub const O_KO: i32 = 1 << 12;
/// The robot stepped forward after its strike landed, onto the tile the robot it knocked back left.
pub const O_ADVANCED: i32 = 1 << 13;
pub const OUTCOME_COUNT: usize = 14;

/// Lower-case names of the outcome flags, by bit.
pub const OUTCOME_NAMES: [&str; OUTCOME_COUNT] = [
    "rebooting",
    "unaffordable",
    "moved",
    "move_blocked",
    "landed",
    "hit",
    "blocked",
    "was_blocked",
    "whiffed",
    "block_failed",
    "knocked_back",
    "reboot_start",
    "ko",
    "advanced",
];

// ---- fuel prices ----

pub const FUEL_STATE: u64 = 200;
pub const FUEL_HISTORY: u64 = 200;
pub const FUEL_RULES: u64 = 200;
pub const FUEL_ACT: u64 = 100;
/// Per iovec of a WASI `fd_write`.
pub const FUEL_IOV: u64 = 100;
/// Per 8 bytes of a WASI `random_get`.
pub const FUEL_RANDOM: u64 = 50;

// ---- records ----

/// One robot, as both bots see it.
#[repr(C)]
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq)]
pub struct RobotInfo {
    /// Tile, 0 at the left wall.
    pub pos: i32,
    pub hp: i32,
    pub energy: i32,
    /// Turns of reboot left, the coming one included. 0: the robot acts this turn.
    pub reboot: i32,
    /// The action it chose last turn (`A_*`), -1 before the first turn.
    pub last_action: i32,
    /// What happened to it last turn (`O_*` flags).
    pub last_outcome: i32,
}

/// The match as the calling robot sees it at the start of a turn. Nothing is hidden.
#[repr(C)]
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq)]
pub struct State {
    /// The turn being played, from 0. Also the number of finished turns `history` can read.
    pub turn: i32,
    /// 0 if the calling robot started on the left (its forward is +1), 1 if on the right (forward is -1).
    pub side: i32,
    pub me: RobotInfo,
    pub opponent: RobotInfo,
}

/// One finished turn, as the calling robot sees it.
#[repr(C)]
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq)]
pub struct TurnRecord {
    pub turn: i32,
    /// What each robot chose (`A_*`). A rebooting or unaffordable turn keeps the choice; the outcome says
    /// it did not happen.
    pub my_action: i32,
    pub opponent_action: i32,
    /// `O_*` flags.
    pub my_outcome: i32,
    pub opponent_outcome: i32,
    /// Damage each robot took.
    pub my_damage: i32,
    pub opponent_damage: i32,
    /// Tiles after the turn.
    pub my_pos: i32,
    pub opponent_pos: i32,
}

/// Every number of the game, as the ruleset sets it (`ibc rules` prints them). Costs and damage are indexed by action id.
#[repr(C)]
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq)]
pub struct Rules {
    /// Tiles of the arena.
    pub arena_width: i32,
    /// Free tiles between the robots at the start.
    pub start_gap: i32,
    pub max_hp: i32,
    pub max_energy: i32,
    /// Energy a robot that is not rebooting regains at the end of every turn.
    pub energy_regen: i32,
    /// The match ends after this many turns.
    pub max_turns: i32,
    /// Turns a robot loses when its energy reaches 0.
    pub reboot_turns: i32,
    /// Energy a robot has when its reboot ends.
    pub reboot_energy: i32,
    /// Energy a block costs when it stops no attack.
    pub block_fail_cost: i32,
    /// Energy each action costs when chosen.
    pub cost: [i32; ACTION_COUNT],
    /// Damage each action does when it lands.
    pub damage: [i32; ACTION_COUNT],
    /// Energy a block gains when it stops an attack.
    pub block_gain: i32,
    /// Energy the opponent loses when the action succeeds: a strike that lands, a block that stops an
    /// attack.
    pub drain: [i32; ACTION_COUNT],
}

impl State {
    /// Tiles from the calling robot to its opponent: 1 when they are adjacent, which is attack range.
    pub fn distance(&self) -> i32 {
        (self.me.pos - self.opponent.pos).abs()
    }

    /// Whether an attack or feint this turn can reach, if neither robot moves.
    pub fn in_range(&self) -> bool {
        self.distance() == 1
    }

    /// Free tiles between the calling robot and its own wall. 0: a hit will not knock it back.
    pub fn room_behind(&self, rules: &Rules) -> i32 {
        match self.side {
            0 => self.me.pos,
            _ => rules.arena_width - 1 - self.me.pos,
        }
    }

    /// Free tiles between the opponent and its wall.
    pub fn opponent_room_behind(&self, rules: &Rules) -> i32 {
        match self.side {
            0 => rules.arena_width - 1 - self.opponent.pos,
            _ => self.opponent.pos,
        }
    }
}

/// Bytes of a record. Sound only for the `repr(C)` all-`i32` records in this crate.
pub fn bytes_of<T: Copy>(v: &T) -> &[u8] {
    // SAFETY: records here are repr(C), contain only i32 and so have no padding or invalid bit patterns.
    unsafe { core::slice::from_raw_parts(v as *const T as *const u8, core::mem::size_of::<T>()) }
}

/// The game as a host sees it. Implemented by the engine; used by the wasm runner's host calls and by the
/// native simulator, so both go through the same code. `robot` is the calling robot's id (0 or 1). Record
/// calls append the record to `out` and return its length.
#[cfg(feature = "host")]
pub trait Host {
    fn state(&self, robot: u32, out: &mut Vec<u8>) -> i32;
    fn history(&self, robot: u32, turn: i32, out: &mut Vec<u8>) -> i32;
    fn rules(&self, out: &mut Vec<u8>) -> i32;
    fn act(&mut self, robot: u32, action: i32) -> i32;
}

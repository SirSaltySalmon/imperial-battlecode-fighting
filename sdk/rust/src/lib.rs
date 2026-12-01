//! `ibc`: the Rust bot SDK for Duel.
//!
//! A bot is a type with `new` and `turn`. Every turn it gets the `State` of the match and returns the
//! `Action` its robot takes:
//!
//! ```ignore
//! use ibc::{Action, Bot, State};
//!
//! pub struct Mine;
//! impl Bot for Mine {
//!     fn new() -> Self { Mine }
//!     fn turn(&mut self, state: &State) -> Action {
//!         if state.in_range() { Action::Attack } else { Action::Forward }
//!     }
//! }
//! ```
//!
//! and `src/main.rs` is `ibc::bot!(my_crate::Mine);`. The same code runs as a `wasm32-wasip1` binary (host
//! calls are wasm imports from module `"ibc"`) and natively inside the simulator (`ibc::native`).
//!
//! Every constant and record of the ABI (`ibc-abi`) is re-exported at the crate root.

mod sys;

#[cfg(not(target_arch = "wasm32"))]
pub mod native;

pub use ibc_abi as abi;
pub use ibc_abi::*;

/// A bot: one instance per match. `turn` is called once per turn, also while the robot is rebooting (the
/// action it returns is then ignored).
pub trait Bot {
    fn new() -> Self
    where
        Self: Sized;
    fn turn(&mut self, state: &State) -> Action;
}

/// Defines `main` for a bot binary: `ibc::bot!(MyBot);` in `src/main.rs`.
#[macro_export]
macro_rules! bot {
    ($bot:ty) => {
        #[cfg(target_arch = "wasm32")]
        fn main() {
            let mut bot = <$bot as $crate::Bot>::new();
            loop {
                let state = $crate::state();
                $crate::act($crate::Bot::turn(&mut bot, &state));
                $crate::end_turn();
            }
        }
        #[cfg(not(target_arch = "wasm32"))]
        fn main() {
            // Bots only run as wasm or inside the native simulator; keep the type checked here.
            let _ = <$bot as $crate::Bot>::new;
            eprintln!("this is a Duel bot: build it with `ibc build`");
        }
    };
}

/// What a robot can do in a turn. `docs/RULES.md` says what beats what.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Hash)]
#[repr(i32)]
pub enum Action {
    /// Do nothing. Free.
    Idle = A_IDLE,
    /// Hits anything in range except a block.
    Attack = A_ATTACK,
    /// Stops an attack, gains energy and drains the attacker's; costs energy if no attack comes.
    Block = A_BLOCK,
    /// Hits only a block.
    Feint = A_FEINT,
    /// An attack that costs more, hits harder and drains energy when it lands. Against a plain attack
    /// both are hit, but it holds its ground: the plain attacker is pushed back and it follows.
    ChargedAttack = A_CHARGED_ATTACK,
    /// A feint that costs more, hits harder, drains energy when it lands and beats a plain feint.
    ChargedFeint = A_CHARGED_FEINT,
    /// One tile toward the opponent.
    Forward = A_FORWARD,
    /// One tile toward your own wall.
    Back = A_BACK,
}

impl Action {
    pub const ALL: [Action; ACTION_COUNT] = [
        Action::Idle,
        Action::Attack,
        Action::Block,
        Action::Feint,
        Action::ChargedAttack,
        Action::ChargedFeint,
        Action::Forward,
        Action::Back,
    ];

    /// The action with this ABI id (`A_*`), as records give it. `None` for -1 ("no turn yet") or an id
    /// this SDK does not know.
    pub fn from_id(id: i32) -> Option<Action> {
        usize::try_from(id)
            .ok()
            .and_then(|i| Action::ALL.get(i).copied())
    }

    pub fn id(self) -> i32 {
        self as i32
    }

    pub fn name(self) -> &'static str {
        ACTION_NAMES[self as usize]
    }

    /// Energy this action costs when chosen.
    pub fn cost(self, rules: &Rules) -> i32 {
        rules.cost[self as usize]
    }
}

fn record<T: Copy + Default>(read: impl FnOnce(&mut [u8]) -> i32) -> Option<T> {
    let mut v = T::default();
    // SAFETY: only called for the ABI's plain i32 records, for which any bytes are a valid value.
    let buf = unsafe {
        core::slice::from_raw_parts_mut(&mut v as *mut T as *mut u8, core::mem::size_of::<T>())
    };
    (read(buf) >= 0).then_some(v)
}

/// The match as your robot sees it now.
pub fn state() -> State {
    record(sys::sys_state).unwrap_or_default()
}

/// The numbers of the game. They do not change during a match: read them once in `new`.
pub fn rules() -> Rules {
    record(sys::sys_rules).unwrap_or_default()
}

/// What happened in a finished turn (`0..state.turn`), or `None` for a turn not yet played.
pub fn history(turn: i32) -> Option<TurnRecord> {
    record(|buf| sys::sys_history(turn, buf))
}

/// The turn before this one, or `None` on the first turn.
pub fn last_turn() -> Option<TurnRecord> {
    history(state().turn - 1)
}

/// Choose this turn's action. `bot!` calls this with what `turn` returns; the last call of a turn counts.
/// Returns `OK` or an `ERR_*` code (`ERR_NOT_ALLOWED` while rebooting).
pub fn act(action: Action) -> i32 {
    sys::sys_act(action as i32)
}

/// Finish this turn. Called for you by `bot!`; a no-op natively.
pub fn end_turn() {
    sys::sys_end_turn()
}

/// Fuel left in this turn's budget (`i64::MAX` natively).
pub fn fuel_remaining() -> i64 {
    sys::sys_fuel_remaining()
}

/// A random number. The stream is seeded from the match seed and your side, so a match replays exactly,
/// and a different seed gives different numbers.
pub fn random() -> u32 {
    (sys::sys_random() >> 32) as u32
}

/// A random number in `0..n` (0 if `n` is 0).
pub fn random_below(n: u32) -> u32 {
    ((random() as u64 * n as u64) >> 32) as u32
}

/// Append a line to your robot's log (shown by `ibc run` and in the viewer).
pub fn log(msg: &str) {
    sys::sys_log(msg.as_bytes());
}

/// `ibc::log!("energy {}", state.me.energy)`.
#[macro_export]
macro_rules! log {
    ($($arg:tt)*) => { $crate::log(&::std::format!($($arg)*)) };
}

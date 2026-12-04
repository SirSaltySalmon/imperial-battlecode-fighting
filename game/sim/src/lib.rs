//! Native simulation harness. Bots are plain Rust values driven through `ibc::native::with_host`, so a
//! match runs at native speed with a normal debugger and no wasm runtime. The engine calls made are
//! exactly the ones the wasm runner makes (`ibc_abi::Host`) and the random numbers are the runner's, so
//! results match hash for hash as long as the bots stay within their fuel budget (fuel is not modelled
//! here).

pub mod probes;

use ibc::Bot;
use ibc_engine::abi::{ACTION_COUNT, O_REBOOT_START};
use ibc_engine::{Match, Ruleset};
use ibc_game::unit_random_state;

/// The reference bots, which the league plays by default. A new one is added here, in `make_bot` and in
/// Cargo.toml.
pub const BOTS: [&str; 8] = [
    "idle", "random", "piston", "bulwark", "gyro", "cortex", "ram", "siphon",
];

/// The probes (`probes`), which `make_bot` also knows.
pub const PROBES: [&str; 3] = ["spam", "turtle", "rebooter"];

/// Construct a reference bot or a probe by name. Must be called inside `ibc::native::with_host` (bots may
/// read the rules in `new`).
pub fn make_bot(name: &str) -> Option<Box<dyn Bot>> {
    Some(match name {
        "idle" => Box::new(idle::Idle::new()),
        "random" => Box::new(random::Random::new()),
        "piston" => Box::new(piston::Piston::new()),
        "bulwark" => Box::new(bulwark::Bulwark::new()),
        "gyro" => Box::new(gyro::Gyro::new()),
        "cortex" => Box::new(cortex::Cortex::new()),
        "ram" => Box::new(ram::Ram::new()),
        "siphon" => Box::new(siphon::Siphon::new()),
        "spam" => Box::new(probes::Spam::new()),
        "turtle" => Box::new(probes::Turtle::new()),
        "rebooter" => Box::new(probes::Rebooter::new()),
        _ => return None,
    })
}

/// Every name `make_bot` accepts, for messages.
pub fn known() -> String {
    [&BOTS[..], &PROBES[..]].concat().join(", ")
}

#[derive(Clone, Debug)]
pub struct SimResult {
    pub winner: Option<i32>,
    /// HP of each robot at the end.
    pub hp: [i32; 2],
    pub turns: u32,
    pub final_hash: u64,
    pub summary_json: String,
    /// How often each robot chose each action, by action id.
    pub actions: [[u32; ACTION_COUNT]; 2],
    /// How often each robot started a reboot.
    pub reboots: [u32; 2],
}

/// Play two bots by name under `rules`: `names[0]` is robot 0, on the left.
pub fn run_named(rules: Ruleset, seed: u64, names: [&str; 2]) -> Result<SimResult, String> {
    for name in names {
        if !is_known(name) {
            return Err(format!("unknown bot '{name}' (known: {})", known()));
        }
    }
    let make = |robot: usize| make_bot(names[robot]).expect("name checked above");
    Ok(run_custom(rules, seed, make, |_| {}))
}

/// Whether `make_bot` knows `name`, without building the bot (building one needs a host).
pub fn is_known(name: &str) -> bool {
    BOTS.iter().chain(&PROBES).any(|&n| n == name)
}

/// The general form: `make(robot)` builds the bot of robot 0 or 1, so tests and experiments can pit their
/// own `ibc::Bot` types against the reference bots, under any ruleset. `on_turn` sees the match before
/// the first turn and after every one.
pub fn run_custom(
    rules: Ruleset,
    seed: u64,
    make: impl FnMut(usize) -> Box<dyn Bot>,
    on_turn: impl FnMut(&Match),
) -> SimResult {
    let rng = [unit_random_state(seed, 0), unit_random_state(seed, 1)];
    run_streams(rules, rng, make, on_turn)
}

/// `run_custom` with each robot's random stream given (`ibc_game::unit_random_state`) instead of derived from a
/// seed. A side-symmetry test swaps the bots and their streams and expects the mirrored match.
pub fn run_streams(
    rules: Ruleset,
    mut rng: [u64; 2],
    mut make: impl FnMut(usize) -> Box<dyn Bot>,
    mut on_turn: impl FnMut(&Match),
) -> SimResult {
    let mut m = Match::new(rules);
    let mut bots: [Option<Box<dyn Bot>>; 2] = [None, None];
    on_turn(&m);
    while !m.finished() {
        for robot in 0..2 {
            let slot = &mut bots[robot];
            ibc::native::with_host(&mut m, robot as u32, &mut rng[robot], || {
                // Like a wasm instance, a bot is created on its first turn.
                let bot = slot.get_or_insert_with(|| make(robot));
                ibc::act(bot.turn(&ibc::state()));
            });
        }
        m.step();
        on_turn(&m);
    }
    let mut actions = [[0; ACTION_COUNT]; 2];
    let mut reboots = [0; 2];
    for t in m.log() {
        for i in 0..2 {
            actions[i][t.actions[i] as usize] += 1;
            reboots[i] += (t.outcomes[i] & O_REBOOT_START != 0) as u32;
        }
    }
    SimResult {
        actions,
        reboots,
        winner: m.winner(),
        hp: m.robots().map(|r| r.hp),
        turns: m.turn(),
        final_hash: m.state_hashes().combined(),
        summary_json: ibc_engine::summary_json(&m),
    }
}

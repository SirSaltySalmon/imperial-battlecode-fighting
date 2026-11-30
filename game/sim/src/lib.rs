//! Native simulation harness. Bots are plain Rust values driven through `ibc::native::with_host`, so a
//! match runs at native speed with a normal debugger and no wasm runtime. The engine calls made are
//! exactly the ones the wasm runner makes (`ibc_abi::Host`) and the random numbers are the runner's, so
//! results match hash for hash as long as the bots stay within their fuel budget (fuel is not modelled
//! here).

use ibc::Bot;
use ibc_engine::{Match, Ruleset};

/// Names accepted by `make_bot`. A new reference bot is added here, in `make_bot` and in Cargo.toml.
pub const BOTS: [&str; 2] = ["idle", "random"];

/// Construct a reference bot by name. Must be called inside `ibc::native::with_host` (bots may read the
/// rules in `new`).
pub fn make_bot(name: &str) -> Option<Box<dyn Bot>> {
    Some(match name {
        "idle" => Box::new(idle::Idle::new()),
        "random" => Box::new(random::Random::new()),
        _ => return None,
    })
}

#[derive(Clone, Debug)]
pub struct SimResult {
    pub winner: Option<i32>,
    /// HP of each robot at the end.
    pub hp: [i32; 2],
    pub turns: u32,
    pub final_hash: u64,
    pub summary_json: String,
}

/// Play `bot_a` (robot 0, on the left) against `bot_b` (robot 1) under the built-in ruleset.
pub fn run(seed: u64, bot_a: &str, bot_b: &str) -> Result<SimResult, String> {
    for name in [bot_a, bot_b] {
        if !BOTS.contains(&name) {
            return Err(format!("unknown bot '{name}' (known: {})", BOTS.join(", ")));
        }
    }
    let names = [bot_a, bot_b];
    let make = |robot: usize| make_bot(names[robot]).expect("name checked above");
    Ok(run_custom(Ruleset::builtin(), seed, make, |_| {}))
}

/// The general form: `make(robot)` builds the bot of robot 0 or 1, so tests and experiments can pit their
/// own `ibc::Bot` types against the reference bots, under any ruleset. `on_turn` sees the match before
/// the first turn and after every one.
pub fn run_custom(
    rules: Ruleset,
    seed: u64,
    mut make: impl FnMut(usize) -> Box<dyn Bot>,
    mut on_turn: impl FnMut(&Match),
) -> SimResult {
    let mut m = Match::new(rules);
    let mut bots: [Option<Box<dyn Bot>>; 2] = [None, None];
    let mut rng = [ibc::native::rng(seed, 0), ibc::native::rng(seed, 1)];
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
    SimResult {
        winner: m.winner(),
        hp: m.robots().map(|r| r.hp),
        turns: m.turn(),
        final_hash: m.state_hashes().combined(),
        summary_json: ibc_engine::summary_json(&m),
    }
}

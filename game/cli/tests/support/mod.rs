//! What the Duel tests through the real runner share: WAT bots, a match runner, and readers for what a bot
//! logged and what the replay recorded.

#![allow(dead_code)]

use ibc_replay::Record;
use ibc_runner::{run_match, BotSpec, MatchConfig, MatchOutput};
use the_game::{Match, Ruleset, Turn};

/// Ends its turn immediately, forever.
pub const IDLE: &str = r#"(module
  (import "ibc" "end_turn" (func $end_turn))
  (memory (export "memory") 1)
  (func (export "_start") (loop $l (call $end_turn) (br $l))))"#;

/// The imports and helpers every test bot here uses: `$put` appends an i32 to a results area at address 0,
/// `$flush` logs the results as raw little-endian i32s (one log call, so one line) and empties the area.
/// `{body}` is the body of `_start`.
const PRELUDE: &str = r#"(module
  (import "ibc" "end_turn" (func $end_turn))
  (import "ibc" "fuel_remaining" (func $fuel (result i64)))
  (import "ibc" "log" (func $log (param i32 i32) (result i32)))
  (import "ibc" "state" (func $state (param i32 i32) (result i32)))
  (import "ibc" "history" (func $history (param i32 i32 i32) (result i32)))
  (import "ibc" "rules" (func $rules (param i32 i32) (result i32)))
  (import "ibc" "act" (func $act (param i32) (result i32)))
  (memory (export "memory") 1)
  (data (i32.const 3000) "abcd")
  (global $p (mut i32) (i32.const 0))
  (func $put (param i32)
    (i32.store (global.get $p) (local.get 0))
    (global.set $p (i32.add (global.get $p) (i32.const 4))))
  (func $flush
    (drop (call $log (i32.const 0) (global.get $p)))
    (global.set $p (i32.const 0)))
  (func (export "_start") (local $f i64) (local $i i32)
    {body}))"#;

/// A bot whose `_start` is `body`, with the helpers of `PRELUDE`.
pub fn wat_bot(name: &str, body: &str) -> BotSpec {
    let wat = PRELUDE.replace("{body}", body);
    BotSpec::new(
        name,
        wat::parse_str(&wat).unwrap_or_else(|e| panic!("{e}\n{wat}")),
    )
}

pub fn bot(name: &str, wat: &str) -> BotSpec {
    BotSpec::new(name, wat::parse_str(wat).unwrap())
}

pub fn run_with(rules: Ruleset, a: BotSpec, b: BotSpec, max_ticks: Option<u32>) -> MatchOutput {
    run_match::<Match>(MatchConfig {
        rules,
        scenario: String::new(),
        seed: 7,
        bots: [a, b],
        log_limit: 1 << 20,
        max_ticks,
        frames: false,
    })
    .unwrap()
}

pub fn run(a: BotSpec, b: BotSpec, max_ticks: Option<u32>) -> MatchOutput {
    run_with(Ruleset::builtin(), a, b, max_ticks)
}

/// What robot `unit` logged in each tick, as the i32s `$flush` wrote (the newline the host adds dropped).
/// `skip` bytes at the start of a tick's log are not read.
pub fn logged(out: &MatchOutput, unit: u32, skip: usize) -> Vec<Vec<i32>> {
    out.replay
        .ticks
        .iter()
        .map(|t| {
            let text: Vec<u8> = t.private[unit as usize]
                .iter()
                .filter_map(|r| match r {
                    Record::Log { unit: u, text } if *u == unit => Some(text.clone()),
                    _ => None,
                })
                .flatten()
                .collect();
            let text = text.get(skip..).unwrap_or_default();
            let n = text.len() / 4 * 4;
            text[..n]
                .chunks(4)
                .map(|c| i32::from_le_bytes(c.try_into().unwrap()))
                .collect()
        })
        .collect()
}

/// (fuel used, ran out of fuel) of robot `unit` in each tick it ran, from the replay.
pub fn fuel(out: &MatchOutput, unit: u32) -> Vec<(u64, bool)> {
    out.replay
        .ticks
        .iter()
        .flat_map(|t| &t.private[unit as usize])
        .filter_map(|r| match r {
            Record::Fuel {
                unit: u,
                used,
                out_of_fuel,
            } if *u == unit => Some((*used, *out_of_fuel)),
            _ => None,
        })
        .collect()
}

/// Every turn the match played, re-simulated from its replay (which must verify).
pub fn turns(out: &MatchOutput) -> Vec<Turn> {
    ibc_replay::verify::<Match>(&out.replay).unwrap();
    let m: Match = out.replay.simulate(|_: &Match| {}).unwrap();
    m.log().to_vec()
}

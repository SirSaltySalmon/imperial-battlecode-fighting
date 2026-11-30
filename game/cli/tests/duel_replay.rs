//! Duel matches through the real runner, end to end: a bot that runs out of fuel keeps the action it chose
//! earlier in the turn, a crashing bot idles for the rest of the match, and every replay re-simulates to the
//! same hashes and encodes to the same bytes.

#[path = "support/mod.rs"]
mod support;

use ibc_replay::Replay;
use support::{bot, fuel, run, turns, wat_bot, IDLE};
use the_game::abi::{A_ATTACK, A_BLOCK, A_FORWARD, A_IDLE};
use the_game::Ruleset;

/// Turn 0: blocks, then spins for more than one turn's budget (each iteration costs a few fuel), then
/// steps forward and ends the turn it is in by then. Idles after that.
const SPINNER: &str = r#"
    (drop (call $act (i32.const 2)))
    (local.set $i (i32.const 500000))
    (loop $spin
      (local.set $i (i32.sub (local.get $i) (i32.const 1)))
      (br_if $spin (local.get $i)))
    (drop (call $act (i32.const 6)))
    (loop $l (call $end_turn) (br $l))"#;

#[test]
fn a_bot_out_of_fuel_keeps_the_action_it_chose() {
    let budget = Ruleset::builtin().fuel_per_turn;
    let out = run(wat_bot("spinner", SPINNER), bot("idle", IDLE), Some(6));
    let f = fuel(&out, 0);
    assert!(f[0].1 && f[0].0 >= budget, "turn 0 runs out: {f:?}");
    // The turn the spin ends in, and from then on every turn ends by `end_turn`.
    let done = f.iter().position(|t| !t.1).expect("the spin ends");
    assert!(f[done..].iter().all(|t| !t.1), "{f:?}");
    let mut want = vec![A_IDLE; f.len()];
    (want[0], want[done]) = (A_BLOCK, A_FORWARD);
    let actions: Vec<i32> = turns(&out).iter().map(|t| t.actions[0]).collect();
    assert_eq!(actions, want, "fuel per turn: {f:?}");
    assert_eq!(out.summary.teams[0].fuel.out_of_fuel_turns, done as u64);
}

/// Attacks on turn 0, then traps on turn 1.
const CRASHER: &str = r#"
    (drop (call $act (i32.const 1)))
    (call $end_turn)
    unreachable"#;

#[test]
fn a_crashed_bot_idles_and_the_replay_still_verifies() {
    let out = run(wat_bot("crasher", CRASHER), bot("idle", IDLE), Some(6));
    let faults = &out.summary.faults;
    assert_eq!(faults.len(), 1, "{faults:?}");
    assert_eq!((faults[0].unit, faults[0].tick), (0, 1));
    assert!(out.units[0].faulted);
    let actions: Vec<i32> = turns(&out).iter().map(|t| t.actions[0]).collect();
    assert_eq!(actions, [A_ATTACK, A_IDLE, A_IDLE, A_IDLE, A_IDLE, A_IDLE]);
    // It ran on turns 0 and 1 and never again.
    assert_eq!(fuel(&out, 0).len(), 2);
    assert_eq!(fuel(&out, 1).len(), 6);
}

/// Steps forward until the robots are adjacent, then chooses action `(turn + offset) mod 6`: idle and every
/// combat action, so two cyclers with different offsets meet many pairings.
fn cycler(offset: i32) -> String {
    format!(
        r#"
    (loop $l
      (drop (call $state (i32.const 1024) (i32.const 1024)))
      (local.set $i (i32.sub (i32.load (i32.const 1032)) (i32.load (i32.const 1056))))
      (drop (call $act
        (if (result i32) (i32.eq (i32.mul (local.get $i) (local.get $i)) (i32.const 1))
          (then (i32.rem_u (i32.add (i32.load (i32.const 1024)) (i32.const {offset})) (i32.const 6)))
          (else (i32.const 6)))))
      (call $end_turn)
      (br $l))"#
    )
}

#[test]
fn a_replay_round_trips_and_a_rerun_is_byte_identical() {
    let play = || run(wat_bot("c0", &cycler(0)), wat_bot("c3", &cycler(3)), None);
    let out = play();
    assert!(out.summary.ticks > 0);
    ibc_replay::verify::<the_game::Match>(&out.replay).unwrap();
    let decoded = Replay::decode(&out.replay_bytes).unwrap();
    assert_eq!(decoded, out.replay);
    assert_eq!(decoded.encode(), out.replay_bytes);
    ibc_replay::verify::<the_game::Match>(&decoded).unwrap();
    let again = play();
    assert_eq!(again.replay_bytes, out.replay_bytes);
    assert_eq!(again.summary, out.summary);
    let played = turns(&out);
    assert!(
        played.iter().any(|t| t.damage != [0, 0]),
        "the cyclers never hit each other"
    );
}

//! Duel's host calls through the real runner, with tiny hand-written WAT bots: what each call answers good
//! and bad arguments, a short buffer, a turn not yet played, `act` while rebooting, and the fuel each call
//! costs (docs/ABI.md).

#[path = "support/mod.rs"]
mod support;

use support::{bot, fuel, logged, run, run_with, turns, wat_bot, IDLE};
use the_game::abi::{
    Rules, State, TurnRecord, A_BLOCK, A_FEINT, A_FORWARD, ERR_BAD_ARG, ERR_BAD_PTR,
    ERR_NOT_ALLOWED, FUEL_ACT, FUEL_HISTORY, FUEL_RULES, FUEL_STATE, OK, O_REBOOTING,
    O_REBOOT_START,
};
use the_game::Ruleset;

const fn size<T>() -> i32 {
    std::mem::size_of::<T>() as i32
}

/// Turn 0 asks every record call good and bad questions, chooses twice, then turn 1 reads the history of
/// turn 0. Memory is one page (65536 bytes); records are read into address 1024.
const CHECKS: &str = r#"
    ;; turn 0: the state, whole
    (call $put (call $state (i32.const 1024) (i32.const 1024)))
    (call $put (i32.load (i32.const 1024)))
    (call $put (i32.load (i32.const 1028)))
    ;; a 6-byte buffer gets the first 6 bytes and nothing past them
    (i32.store (i32.const 2048) (i32.const -7))
    (i32.store (i32.const 2052) (i32.const -7))
    (call $put (call $state (i32.const 2048) (i32.const 6)))
    (call $put (i32.load (i32.const 2052)))
    ;; a record that would end past memory, a pointer past memory, and an empty buffer
    (call $put (call $state (i32.const 65530) (i32.const 1024)))
    (call $put (call $state (i32.const -16) (i32.const 16)))
    (call $put (call $state (i32.const 4000) (i32.const 0)))
    ;; the rules, whole and a prefix
    (call $put (call $rules (i32.const 1024) (i32.const 1024)))
    (call $put (i32.load (i32.const 1024)))
    (call $put (call $rules (i32.const 1024) (i32.const 4)))
    (call $put (call $rules (i32.const 65534) (i32.const 1024)))
    ;; no turn has been played: the turn is refused before the pointer is looked at
    (call $put (call $history (i32.const 0) (i32.const 1024) (i32.const 1024)))
    (call $put (call $history (i32.const -1) (i32.const 1024) (i32.const 1024)))
    (call $put (call $history (i32.const 0) (i32.const -16) (i32.const 16)))
    ;; unknown actions, then two good ones: the last counts
    (call $put (call $act (i32.const 8)))
    (call $put (call $act (i32.const -1)))
    (call $put (call $act (i32.const 1)))
    (call $put (call $act (i32.const 2)))
    (call $flush)
    (call $end_turn)
    ;; turn 1: the history of turn 0, whole, a prefix, past memory; turn 1 itself is not played yet
    (call $put (call $history (i32.const 0) (i32.const 1024) (i32.const 1024)))
    (call $put (i32.load (i32.const 1024)))
    (call $put (i32.load (i32.const 1028)))
    (call $put (i32.load (i32.const 1032)))
    (call $put (call $history (i32.const 0) (i32.const 1024) (i32.const 8)))
    (call $put (call $history (i32.const 0) (i32.const 65532) (i32.const 1024)))
    (call $put (call $history (i32.const 1) (i32.const 1024) (i32.const 1024)))
    (call $put (call $state (i32.const 1024) (i32.const 1024)))
    (call $put (i32.load (i32.const 1024)))
    (call $put (call $act (i32.const 6)))
    (call $flush)
    (loop $l (call $end_turn) (br $l))"#;

#[test]
fn every_call_answers_good_and_bad_arguments() {
    let out = run(wat_bot("checks", CHECKS), bot("idle", IDLE), Some(3));
    assert!(out.summary.faults.is_empty(), "{:?}", out.summary.faults);
    let log = logged(&out, 0, 0);
    let width = Ruleset::builtin().game.arena_width;
    // The bytes after the first 6 of the state: the side's top half (0) is written, the -7 after it is not.
    let prefix_tail = i32::from_le_bytes([0, 0, 0xff, 0xff]);
    #[rustfmt::skip]
    let turn0 = [
        size::<State>(), 0, 0,
        6, prefix_tail,
        ERR_BAD_PTR, ERR_BAD_PTR, 0,
        size::<Rules>(), width, 4, ERR_BAD_PTR,
        ERR_BAD_ARG, ERR_BAD_ARG, ERR_BAD_ARG,
        ERR_BAD_ARG, ERR_BAD_ARG, OK, OK,
    ];
    assert_eq!(log[0], turn0);
    #[rustfmt::skip]
    let turn1 = [
        size::<TurnRecord>(), 0, A_BLOCK, 0,
        8, ERR_BAD_PTR, ERR_BAD_ARG,
        size::<State>(), 1,
        OK,
    ];
    assert_eq!(log[1], turn1);
    let played = turns(&out);
    assert_eq!(
        played[0].actions,
        [A_BLOCK, 0],
        "the last act of a turn counts"
    );
    assert_eq!(played[1].actions, [A_FORWARD, 0]);
    assert_eq!(played[2].actions, [0, 0], "a turn without act idles");
}

/// Feints every turn and logs what `act` answered and the reboot count it read first.
const FEINTER: &str = r#"
    (loop $l
      (drop (call $state (i32.const 1024) (i32.const 1024)))
      (call $put (call $act (i32.const 3)))
      (call $put (i32.load (i32.const 1044)))
      (call $flush)
      (call $end_turn)
      (br $l))"#;

#[test]
fn act_is_refused_while_rebooting() {
    // No regen and feints at half the energy: the second feint spends it to exactly 0.
    let text = include_str!("../../../rules/duel.toml");
    let text = text.replace("energy_regen = 6", "energy_regen = 0");
    let text = text.replace("\nfeint = 10\n", "\nfeint = 50\n");
    let rules = Ruleset::from_toml(&text).unwrap();
    let g = &rules.game;
    assert_eq!(
        (g.energy_regen, g.reboot_turns, g.cost[A_FEINT as usize]),
        (0, 2, 50)
    );
    let out = run_with(
        rules,
        wat_bot("feinter", FEINTER),
        bot("idle", IDLE),
        Some(5),
    );
    let log = logged(&out, 0, 0);
    let want = [
        [OK, 0],
        [OK, 0],
        [ERR_NOT_ALLOWED, 2],
        [ERR_NOT_ALLOWED, 1],
        [OK, 0],
    ];
    assert_eq!(log, want.map(|t| t.to_vec()));
    let played = turns(&out);
    let outcome = |t: usize| played[t].outcomes[0];
    assert_ne!(outcome(1) & O_REBOOT_START, 0);
    assert!((2..4).all(|t| outcome(t) & O_REBOOTING != 0));
    assert_eq!(outcome(4) & O_REBOOTING, 0);
    // A refused act is not an input: the rebooting turns replay as the idle they were.
    assert_eq!(
        played.iter().map(|t| t.actions[0]).collect::<Vec<_>>(),
        [3, 3, 0, 0, 3]
    );
}

/// Measures the fuel of each call as the drop in `fuel_remaining` across it, after a baseline with no call
/// in between. Logs 4 bytes first, so the measurement of `log` is in the same turn.
const METER: &str = r#"
    (local.set $f (call $fuel))
    (call $put (i32.wrap_i64 (i64.sub (local.get $f) (call $fuel))))
    (local.set $f (call $fuel))
    (drop (call $state (i32.const 1024) (i32.const 1024)))
    (call $put (i32.wrap_i64 (i64.sub (local.get $f) (call $fuel))))
    (local.set $f (call $fuel))
    (drop (call $history (i32.const 0) (i32.const 1024) (i32.const 1024)))
    (call $put (i32.wrap_i64 (i64.sub (local.get $f) (call $fuel))))
    (local.set $f (call $fuel))
    (drop (call $rules (i32.const 1024) (i32.const 1024)))
    (call $put (i32.wrap_i64 (i64.sub (local.get $f) (call $fuel))))
    (local.set $f (call $fuel))
    (drop (call $act (i32.const 2)))
    (call $put (i32.wrap_i64 (i64.sub (local.get $f) (call $fuel))))
    (local.set $f (call $fuel))
    (drop (call $log (i32.const 3000) (i32.const 4)))
    (call $put (i32.wrap_i64 (i64.sub (local.get $f) (call $fuel))))
    (call $flush)
    (loop $l (call $end_turn) (br $l))"#;

#[test]
fn each_call_costs_its_price() {
    let out = run(wat_bot("meter", METER), bot("idle", IDLE), Some(1));
    // "abcd" and the newline the host adds, then the measurements.
    let got = &logged(&out, 0, 5)[0];
    let [base, ref rest @ ..] = got[..] else {
        panic!("{got:?}")
    };
    assert!(
        (0..8).contains(&base),
        "two fuel_remaining calls cost {base}"
    );
    let prices = [FUEL_STATE, FUEL_HISTORY, FUEL_RULES, FUEL_ACT, 0];
    assert_eq!(rest.len(), prices.len());
    for (name, (&used, price)) in ["state", "history", "rules", "act", "log"]
        .iter()
        .zip(rest.iter().zip(prices))
    {
        // The call's price, plus the few instructions that push its arguments and drop its result.
        let extra = used - base - price as i32;
        assert!(
            (0..8).contains(&extra),
            "{name}: used {used}, price {price}, baseline {base}"
        );
    }
    let (used, out_of_fuel) = fuel(&out, 0)[0];
    assert!(!out_of_fuel);
    assert!(
        used >= FUEL_STATE + FUEL_HISTORY + FUEL_RULES + FUEL_ACT,
        "{used}"
    );
}

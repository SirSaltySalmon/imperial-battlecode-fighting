//! The match as the platform drives it: host calls, recorded inputs, hashes, the end of a match, and the
//! ruleset as data.

use ibc_engine::abi::{
    bytes_of, Host, State, TurnRecord, A_ATTACK, A_BACK, A_FORWARD, A_IDLE, ERR_BAD_ARG,
    ERR_NOT_ALLOWED, OK, O_LANDED,
};
use ibc_engine::{Match, Ruleset};
use ibc_game::{import_names, Game, Rules};

fn new() -> Match {
    Match::new(Ruleset::builtin())
}

/// A record as a host call returns it.
fn read<T: Copy + Default>(call: impl FnOnce(&mut Vec<u8>) -> i32) -> T {
    let mut out = Vec::new();
    assert_eq!(call(&mut out) as usize, std::mem::size_of::<T>());
    let mut v = T::default();
    // SAFETY: T is one of the ABI's i32-only records, and `out` holds exactly its bytes.
    unsafe { std::ptr::copy_nonoverlapping(out.as_ptr(), &mut v as *mut T as *mut u8, out.len()) };
    assert_eq!(out, bytes_of(&v));
    v
}

/// Play one turn with these actions.
fn play(m: &mut Match, a: i32, b: i32) {
    assert_eq!((m.act(0, a), m.act(1, b)), (OK, OK));
    Match::step(m);
}

#[test]
fn the_imports_are_the_platforms_and_the_four_calls() {
    assert_eq!(
        import_names::<Match>(),
        [
            "end_turn",
            "fuel_remaining",
            "state",
            "history",
            "rules",
            "act",
            "log"
        ]
    );
    assert_eq!(Match::IMPORT_MODULE, "ibc");
}

#[test]
fn each_robot_sees_itself_as_me() {
    let mut m = new();
    play(&mut m, A_FORWARD, A_IDLE);
    let (a, b): (State, State) = (read(|o| m.state(0, o)), read(|o| m.state(1, o)));
    assert_eq!((a.turn, a.side, b.side), (1, 0, 1));
    assert_eq!((a.me, a.opponent), (b.opponent, b.me));
    assert_eq!(a.me.last_action, A_FORWARD);
    assert_eq!(a.distance(), b.distance());
    let rules = m.rules.game;
    assert_eq!(a.room_behind(&rules), a.me.pos);
    assert_eq!(b.room_behind(&rules), rules.arena_width - 1 - b.me.pos);
    assert_eq!(a.opponent_room_behind(&rules), b.room_behind(&rules));
}

#[test]
fn history_is_each_finished_turn_from_the_callers_side() {
    let mut m = new();
    let gap = m.rules.game.start_gap;
    for _ in 0..gap {
        play(&mut m, A_FORWARD, A_IDLE);
    }
    play(&mut m, A_ATTACK, A_IDLE);
    let turn = gap;
    let (a, b): (TurnRecord, TurnRecord) = (
        read(|o| m.history(0, turn, o)),
        read(|o| m.history(1, turn, o)),
    );
    assert_eq!((a.my_action, a.opponent_action), (A_ATTACK, A_IDLE));
    assert_eq!((b.my_action, b.opponent_action), (A_IDLE, A_ATTACK));
    assert!(a.my_outcome & O_LANDED != 0 && b.opponent_outcome & O_LANDED != 0);
    assert_eq!(a.opponent_damage, b.my_damage);
    assert!(b.my_damage > 0);
    assert_eq!((a.my_pos, a.opponent_pos), (b.opponent_pos, b.my_pos));
    let mut out = Vec::new();
    assert_eq!(m.history(0, turn + 1, &mut out), ERR_BAD_ARG);
    assert_eq!(m.history(0, -1, &mut out), ERR_BAD_ARG);
}

#[test]
fn act_takes_known_actions_and_the_last_one_counts() {
    let mut m = new();
    assert_eq!(m.act(0, 8), ERR_BAD_ARG);
    assert_eq!(m.act(0, -1), ERR_BAD_ARG);
    assert_eq!(m.act(2, A_IDLE), ERR_BAD_ARG);
    assert_eq!((m.act(0, A_ATTACK), m.act(0, A_FORWARD)), (OK, OK));
    Match::step(&mut m);
    assert_eq!(m.log()[0].actions, [A_FORWARD, A_IDLE]);
    assert_eq!(
        m.take_recorded().len(),
        2,
        "only accepted calls are recorded"
    );
}

#[test]
fn a_robot_may_act_only_so_often_in_a_turn() {
    use ibc_engine::abi::MAX_ACTS_PER_TURN;
    let mut m = new();
    for _ in 0..MAX_ACTS_PER_TURN {
        assert_eq!(m.act(0, A_ATTACK), OK);
    }
    assert_eq!(m.act(0, A_FORWARD), ERR_NOT_ALLOWED);
    assert_eq!(m.act(1, A_IDLE), OK, "the cap is per robot");
    assert_eq!(m.take_recorded().len() as i32, MAX_ACTS_PER_TURN + 1);
    Match::step(&mut m);
    assert_eq!(
        m.log()[0].actions[0],
        A_ATTACK,
        "the refused call changed nothing"
    );
    assert_eq!(m.act(0, A_FORWARD), OK, "a new turn, a new allowance");
}

#[test]
fn a_faulted_or_rebooting_robot_cannot_act() {
    let mut m = new();
    Match::fault(&mut m, 1);
    assert_eq!(m.act(1, A_ATTACK), ERR_NOT_ALLOWED);
    assert_eq!(m.act(0, A_ATTACK), OK);
}

#[test]
fn a_replay_of_the_recorded_inputs_reaches_the_same_hashes() {
    let script = [
        (A_FORWARD, A_FORWARD),
        (A_FORWARD, A_ATTACK),
        (A_ATTACK, A_ATTACK),
        (A_FORWARD, A_IDLE),
    ];
    let mut live = new();
    let mut replayed = new();
    for (a, b) in script {
        assert_eq!((live.act(0, a), live.act(1, b)), (OK, OK));
        for input in live.take_recorded() {
            assert_eq!(
                Match::recorded_json(&input.data)
                    .unwrap()
                    .starts_with("[\"act\""),
                !input.private
            );
            replayed
                .apply_recorded(input.unit, input.private, &input.data)
                .unwrap();
        }
        assert!(
            replayed.take_recorded().is_empty(),
            "nothing is recorded twice"
        );
        Match::step(&mut live);
        Match::step(&mut replayed);
        assert_eq!(live.state_hashes(), replayed.state_hashes());
    }
    assert!(replayed.apply_recorded(0, true, &[1]).is_err());
    assert!(replayed.apply_recorded(0, false, &[99]).is_err());
    assert!(replayed.apply_recorded(0, false, &[1, 1]).is_err());
}

#[test]
fn the_hash_covers_every_field_of_the_state() {
    let base = new().state_hashes();
    let mut m = new();
    assert_eq!(m.act(0, A_ATTACK), OK);
    assert_ne!(m.state_hashes(), base, "a pending choice");
    let mut m = new();
    Match::fault(&mut m, 0);
    assert_ne!(m.state_hashes(), base, "a fault");
    // Two ways to the same robots: the log differs, so the hash does.
    let (mut a, mut b) = (new(), new());
    play(&mut a, A_FORWARD, A_IDLE);
    play(&mut a, A_BACK, A_IDLE);
    play(&mut b, A_IDLE, A_IDLE);
    play(&mut b, A_IDLE, A_IDLE);
    assert_eq!(a.robots(), b.robots());
    assert_ne!(a.state_hashes(), b.state_hashes());
}

#[test]
fn a_ko_ends_the_match_for_the_robot_left_standing() {
    let mut m = new();
    let mut guard = 0;
    while !Match::finished(&m) {
        let state: State = read(|o| m.state(0, o));
        let action = if state.in_range() {
            A_ATTACK
        } else {
            A_FORWARD
        };
        // A rebooting robot's choice is refused; it idles.
        m.act(0, action);
        Match::step(&mut m);
        guard += 1;
        assert!(guard < 1000);
    }
    assert_eq!(Match::winner(&m), Some(0));
    assert_eq!(m.score()[1], 0);
    assert!(m.summary_json().contains("\"end\":\"ko\""));
    let turns = m.turn();
    Match::step(&mut m);
    assert_eq!(m.turn(), turns, "a finished match does not step");
    assert_eq!(m.act(0, A_IDLE), ERR_NOT_ALLOWED);
}

#[test]
fn the_turn_limit_ends_a_match_and_equal_hp_is_a_draw() {
    let mut m = new();
    for _ in 0..m.rules.game.max_turns {
        assert!(!Match::finished(&m));
        Match::step(&mut m);
    }
    assert!(Match::finished(&m));
    assert_eq!(Match::winner(&m), None);
    assert!(m.summary_json().contains("\"end\":\"turn_limit\""));
}

#[test]
fn frames_and_summary_are_json_the_tools_can_read() {
    let mut m = new();
    assert!(m.frame_json().ends_with("\"last\":null}"));
    play(&mut m, A_FORWARD, A_IDLE);
    let frame = m.frame_json();
    assert!(frame.starts_with("{\"turn\":1,\"width\":"), "{frame}");
    assert!(
        frame.contains("\"last\":{\"turn\":0,\"actions\":[6,0]"),
        "{frame}"
    );
    let summary = m.summary_json();
    assert!(
        summary.contains("\"forward\":1") && summary.contains("\"moved\":1"),
        "{summary}"
    );
    for text in [frame, summary, ibc_engine::rules_json(&m.rules)] {
        let (open, close) = (
            text.matches(['{', '[']).count(),
            text.matches(['}', ']']).count(),
        );
        assert_eq!(open, close, "{text}");
    }
}

#[test]
fn there_are_no_scenarios() {
    assert!(Match::scenario_hash("").is_ok());
    assert!(Match::scenario_hash("name: crossfire").is_err());
    assert!(<Match as Game>::new(Ruleset::builtin(), "", 7).is_ok());
}

#[test]
fn the_rules_are_data_with_one_identity() {
    let rules = Ruleset::builtin();
    let sources = rules.sources();
    let borrowed: Vec<(&str, &str)> = sources
        .iter()
        .map(|(n, t)| (n.as_str(), t.as_str()))
        .collect();
    let again = <Ruleset as Rules>::from_sources(&borrowed).unwrap();
    assert_eq!(again.hash(), rules.hash());
    let text = &sources[0].1;
    let changed = Ruleset::from_toml(&text.replace("max_hp = 100", "max_hp = 101")).unwrap();
    assert_ne!(
        changed.hash(),
        rules.hash(),
        "every number is part of the hash"
    );
    // A typo is an error, not a default.
    assert!(Ruleset::from_toml(&text.replace("energy_regen", "energy_regne")).is_err());
    assert!(Ruleset::from_toml(&text.replace("[damage]", "[damage]\nidle = 3")).is_err());
    assert!(<Ruleset as Rules>::from_sources(&[("core", text.as_str())]).is_err());
    let limits = rules.limits();
    assert!(limits.memory_bytes > 0 && limits.stack_limit > 0);
    assert!(Match::new(rules).fuel_budget(0) > 0);
}

//! The rules of a turn, one case at a time. Robots are placed by hand; numbers come from the built-in
//! ruleset, so a balance change does not break these tests.

use ibc_engine::abi::{
    Rules, A_ATTACK, A_BACK, A_BLOCK, A_CHARGED_ATTACK, A_CHARGED_FEINT, A_FEINT, A_FORWARD,
    A_IDLE, O_ADVANCED, O_BLOCKED, O_BLOCK_FAILED, O_HIT, O_KNOCKED_BACK, O_KO, O_LANDED, O_MOVED,
    O_MOVE_BLOCKED, O_REBOOTING, O_REBOOT_START, O_UNAFFORDABLE, O_WAS_BLOCKED, O_WHIFFED,
};
use ibc_engine::resolve::{resolve, start};
use ibc_engine::{Robot, Ruleset, Turn};

fn rules() -> Rules {
    Ruleset::builtin().game
}

/// Two fresh robots at these tiles.
fn at(rules: &Rules, a: i32, b: i32) -> [Robot; 2] {
    let mut robots = start(rules);
    robots[0].pos = a;
    robots[1].pos = b;
    robots
}

/// Adjacent robots in the middle of the arena play `a` and `b`.
fn clash(a: i32, b: i32) -> (Rules, [Robot; 2], Turn) {
    let r = rules();
    let mut robots = at(&r, 3, 4);
    let turn = resolve(&r, &mut robots, [a, b]);
    (r, robots, turn)
}

fn has(outcome: i32, flag: i32) -> bool {
    outcome & flag != 0
}

#[test]
fn robots_start_either_side_of_the_centre() {
    let r = rules();
    let [a, b] = start(&r);
    assert_eq!(b.pos - a.pos, r.start_gap + 1);
    assert_eq!(a.pos, r.arena_width - 1 - b.pos, "the start is symmetric");
    assert_eq!((a.hp, a.energy, a.reboot), (r.max_hp, r.max_energy, 0));
}

#[test]
fn block_beats_attack_and_gains_energy() {
    let r = rules();
    let mut robots = at(&r, 3, 4);
    robots[1].energy = 1;
    let t = resolve(&r, &mut robots, [A_ATTACK, A_BLOCK]);
    assert!(has(t.outcomes[0], O_WAS_BLOCKED) && has(t.outcomes[1], O_BLOCKED));
    assert_eq!(t.damage, [0, 0]);
    assert_eq!(robots[1].energy, 1 + r.block_gain + r.energy_regen);
    assert_eq!(
        robots[0].energy,
        r.max_energy - r.cost[A_ATTACK as usize] - r.drain[A_BLOCK as usize] + r.energy_regen,
        "the attacker pays for the attack and loses what the block drains"
    );
    assert_eq!(
        (robots[0].pos, robots[1].pos),
        (3, 4),
        "nobody is knocked back"
    );
}

#[test]
fn feint_beats_block_and_the_block_is_paid_for() {
    let (r, robots, t) = clash(A_FEINT, A_BLOCK);
    assert!(has(t.outcomes[0], O_LANDED));
    assert!(has(t.outcomes[1], O_HIT | O_BLOCK_FAILED | O_KNOCKED_BACK));
    assert_eq!(t.damage, [0, r.damage[A_FEINT as usize]]);
    assert_eq!(robots[1].hp, r.max_hp - r.damage[A_FEINT as usize]);
    assert_eq!(
        robots[1].energy,
        r.max_energy - r.block_fail_cost + r.energy_regen
    );
    assert_eq!(robots[1].pos, 5);
}

#[test]
fn a_strike_that_lands_advances_into_the_tile_its_target_left() {
    for strike in [A_ATTACK, A_CHARGED_ATTACK] {
        let (_, robots, t) = clash(strike, A_IDLE);
        assert!(has(t.outcomes[0], O_ADVANCED) && has(t.outcomes[1], O_KNOCKED_BACK));
        assert_eq!((robots[0].pos, robots[1].pos), (4, 5), "still in range");
    }
    for feint in [A_FEINT, A_CHARGED_FEINT] {
        let (_, robots, t) = clash(A_BLOCK, feint);
        assert!(has(t.outcomes[1], O_ADVANCED));
        assert_eq!((robots[0].pos, robots[1].pos), (2, 3), "the mirror image");
    }
    let (_, robots, t) = clash(A_ATTACK, A_BLOCK);
    assert!(!has(t.outcomes[0], O_ADVANCED) && !has(t.outcomes[1], O_ADVANCED));
    assert_eq!((robots[0].pos, robots[1].pos), (3, 4));
}

#[test]
fn a_strike_that_lands_drains_its_drain_and_can_start_a_reboot() {
    for strike in [A_ATTACK, A_CHARGED_ATTACK] {
        let (r, robots, _) = clash(strike, A_IDLE);
        assert_eq!(
            robots[1].energy,
            (r.max_energy - r.drain[strike as usize] + r.energy_regen).min(r.max_energy),
            "{strike}"
        );
    }
    let (r, robots, _) = clash(A_BLOCK, A_CHARGED_FEINT);
    assert_eq!(
        robots[0].energy,
        r.max_energy - r.block_fail_cost - r.drain[A_CHARGED_FEINT as usize] + r.energy_regen
    );
    // A strike that does not land drains nothing.
    let (r, robots, _) = clash(A_CHARGED_ATTACK, A_BACK);
    assert_eq!(robots[1].energy, r.max_energy);
    // Draining the last energy starts a reboot.
    let mut robots = at(&r, 3, 4);
    robots[1].energy = 1;
    let t = resolve(&r, &mut robots, [A_CHARGED_ATTACK, A_IDLE]);
    if r.drain[A_CHARGED_ATTACK as usize] > 0 {
        assert!(has(t.outcomes[1], O_REBOOT_START));
        assert_eq!((robots[1].energy, robots[1].reboot), (0, r.reboot_turns));
    }
}

#[test]
fn attack_beats_feint() {
    let (r, _, t) = clash(A_ATTACK, A_FEINT);
    assert!(has(t.outcomes[0], O_LANDED) && has(t.outcomes[1], O_HIT | O_WHIFFED));
    assert_eq!(t.damage, [0, r.damage[A_ATTACK as usize]]);
}

#[test]
fn two_attacks_hit_both_and_knock_both_back() {
    let (r, robots, t) = clash(A_ATTACK, A_ATTACK);
    let d = r.damage[A_ATTACK as usize];
    assert_eq!(t.damage, [d, d]);
    assert_eq!((robots[0].pos, robots[1].pos), (2, 5));
    assert!(!has(t.outcomes[0] | t.outcomes[1], O_ADVANCED));
}

#[test]
fn two_feints_do_nothing() {
    let (_, robots, t) = clash(A_FEINT, A_FEINT);
    assert!(has(t.outcomes[0], O_WHIFFED) && has(t.outcomes[1], O_WHIFFED));
    assert_eq!(t.damage, [0, 0]);
    assert_eq!((robots[0].pos, robots[1].pos), (3, 4));
}

#[test]
fn a_charged_attack_trades_with_a_plain_one_and_takes_the_ground() {
    let (r, robots, t) = clash(A_CHARGED_ATTACK, A_ATTACK);
    assert_eq!(
        t.damage,
        [
            r.damage[A_ATTACK as usize],
            r.damage[A_CHARGED_ATTACK as usize]
        ],
        "both are hit"
    );
    assert!(has(t.outcomes[0], O_LANDED | O_HIT | O_ADVANCED));
    assert!(!has(t.outcomes[0], O_KNOCKED_BACK));
    assert!(has(t.outcomes[1], O_LANDED | O_HIT | O_KNOCKED_BACK));
    assert_eq!((robots[0].pos, robots[1].pos), (4, 5));

    let (r, robots, t) = clash(A_CHARGED_ATTACK, A_CHARGED_ATTACK);
    let d = r.damage[A_CHARGED_ATTACK as usize];
    assert_eq!(t.damage, [d, d], "equal charge hits both");
    assert_eq!((robots[0].pos, robots[1].pos), (2, 5), "and pushes both");
}

#[test]
fn a_charged_feint_beats_a_plain_one_and_advances() {
    let (r, robots, t) = clash(A_FEINT, A_CHARGED_FEINT);
    assert_eq!(t.damage, [r.damage[A_CHARGED_FEINT as usize], 0]);
    assert!(has(t.outcomes[0], O_WHIFFED | O_HIT | O_KNOCKED_BACK));
    assert!(has(t.outcomes[1], O_LANDED | O_ADVANCED));
    assert_eq!((robots[0].pos, robots[1].pos), (2, 3));
}

#[test]
fn a_block_still_stops_a_charged_attack_and_a_charged_feint_still_loses_to_an_attack() {
    let (_, _, t) = clash(A_CHARGED_ATTACK, A_BLOCK);
    assert!(has(t.outcomes[1], O_BLOCKED));
    assert_eq!(t.damage, [0, 0]);
    let (r, _, t) = clash(A_CHARGED_FEINT, A_ATTACK);
    assert_eq!(t.damage, [r.damage[A_ATTACK as usize], 0]);
}

#[test]
fn an_attack_hits_a_robot_that_idles_or_walks_in_and_a_feint_does_not() {
    for other in [A_IDLE, A_FORWARD] {
        let (r, _, t) = clash(A_ATTACK, other);
        assert_eq!(t.damage, [0, r.damage[A_ATTACK as usize]], "{other}");
        let (_, _, t) = clash(A_FEINT, other);
        assert_eq!(t.damage, [0, 0], "{other}");
        assert!(has(t.outcomes[0], O_WHIFFED));
    }
}

#[test]
fn a_block_that_meets_no_attack_costs_energy() {
    for other in [A_IDLE, A_BLOCK, A_BACK] {
        let (r, robots, t) = clash(A_BLOCK, other);
        assert!(has(t.outcomes[0], O_BLOCK_FAILED), "{other}");
        assert_eq!(
            robots[0].energy,
            r.max_energy - r.block_fail_cost + r.energy_regen
        );
    }
}

#[test]
fn movement_comes_first_so_stepping_back_makes_an_attack_miss() {
    let (r, robots, t) = clash(A_ATTACK, A_BACK);
    assert!(has(t.outcomes[0], O_WHIFFED) && has(t.outcomes[1], O_MOVED));
    assert_eq!(t.damage, [0, 0]);
    assert_eq!(robots[1].pos, 5);
    assert_eq!(
        robots[0].energy,
        r.max_energy - r.cost[A_ATTACK as usize] + r.energy_regen,
        "a miss still costs"
    );
}

#[test]
fn stepping_forward_into_range_gets_hit_by_an_attack() {
    let r = rules();
    let mut robots = at(&r, 2, 4);
    let t = resolve(&r, &mut robots, [A_FORWARD, A_ATTACK]);
    assert!(has(t.outcomes[0], O_MOVED | O_HIT | O_KNOCKED_BACK));
    assert_eq!(
        (t.from[0], robots[0].pos),
        (2, 2),
        "walked in, knocked back out"
    );
    assert_eq!(robots[1].pos, 3, "and followed");
}

#[test]
fn a_contested_tile_goes_to_the_robot_nearer_its_own_wall() {
    let r = rules();
    // One free tile between them, robot 0 nearer its wall.
    let mut robots = at(&r, 1, 3);
    let t = resolve(&r, &mut robots, [A_FORWARD, A_FORWARD]);
    assert!(has(t.outcomes[0], O_MOVED) && has(t.outcomes[1], O_MOVE_BLOCKED));
    assert_eq!((robots[0].pos, robots[1].pos), (2, 3));
    // The mirror image.
    let w = r.arena_width - 1;
    let mut robots = at(&r, w - 3, w - 1);
    let t = resolve(&r, &mut robots, [A_FORWARD, A_FORWARD]);
    assert!(has(t.outcomes[0], O_MOVE_BLOCKED) && has(t.outcomes[1], O_MOVED));
    // Equally far from their walls (an arena with a middle tile): neither moves.
    let r = Rules {
        arena_width: 9,
        ..r
    };
    let mid = 4;
    let mut robots = at(&r, mid - 1, mid + 1);
    let t = resolve(&r, &mut robots, [A_FORWARD, A_FORWARD]);
    assert!(has(t.outcomes[0], O_MOVE_BLOCKED) && has(t.outcomes[1], O_MOVE_BLOCKED));
    assert_eq!((robots[0].pos, robots[1].pos), (mid - 1, mid + 1));
}

#[test]
fn robots_never_share_or_swap_tiles_and_walls_stop_a_step_back() {
    let r = rules();
    let mut robots = at(&r, 3, 4);
    let t = resolve(&r, &mut robots, [A_FORWARD, A_FORWARD]);
    assert!(has(t.outcomes[0], O_MOVE_BLOCKED) && has(t.outcomes[1], O_MOVE_BLOCKED));
    // Following a robot that steps back works: the tile is free by then.
    let mut robots = at(&r, 3, 4);
    resolve(&r, &mut robots, [A_FORWARD, A_BACK]);
    assert_eq!((robots[0].pos, robots[1].pos), (4, 5));
    let mut robots = at(&r, 0, 4);
    let t = resolve(&r, &mut robots, [A_BACK, A_IDLE]);
    assert!(has(t.outcomes[0], O_MOVE_BLOCKED));
    assert_eq!(robots[0].pos, 0);
}

#[test]
fn a_robot_on_its_wall_is_not_knocked_back() {
    let r = rules();
    let w = r.arena_width - 1;
    let mut robots = at(&r, w - 1, w);
    let t = resolve(&r, &mut robots, [A_ATTACK, A_IDLE]);
    assert!(has(t.outcomes[1], O_HIT) && !has(t.outcomes[1], O_KNOCKED_BACK));
    assert!(!has(t.outcomes[0], O_ADVANCED));
    assert_eq!((robots[0].pos, robots[1].pos), (w - 1, w), "in range");
    // In a trade against the wall only the other robot is pushed, and the cornered one follows it out.
    let t = resolve(&r, &mut robots, [A_ATTACK, A_ATTACK]);
    assert!(has(t.outcomes[0], O_KNOCKED_BACK) && has(t.outcomes[1], O_ADVANCED));
    assert_eq!((robots[0].pos, robots[1].pos), (w - 2, w - 1));
}

#[test]
fn an_action_that_costs_too_much_is_an_idle_turn_and_nothing_more() {
    let r = rules();
    let mut robots = at(&r, 3, 4);
    robots[0].energy = r.cost[A_ATTACK as usize] - 1;
    let t = resolve(&r, &mut robots, [A_ATTACK, A_IDLE]);
    assert!(has(t.outcomes[0], O_UNAFFORDABLE) && !has(t.outcomes[0], O_REBOOT_START));
    assert_eq!(t.actions[0], A_ATTACK, "the record keeps what was chosen");
    assert_eq!(t.damage, [0, 0]);
    assert_eq!(robots[0].reboot, 0);
    assert_eq!(
        robots[0].energy,
        r.cost[A_ATTACK as usize] - 1 + r.energy_regen
    );
}

#[test]
fn energy_at_zero_starts_a_reboot_that_ends_with_reboot_energy() {
    let r = rules();
    let mut robots = at(&r, 1, 6);
    robots[0].energy = r.cost[A_ATTACK as usize];
    let t = resolve(&r, &mut robots, [A_ATTACK, A_IDLE]);
    assert!(has(t.outcomes[0], O_REBOOT_START));
    assert_eq!((robots[0].energy, robots[0].reboot), (0, r.reboot_turns));
    for left in (0..r.reboot_turns).rev() {
        let t = resolve(&r, &mut robots, [A_FORWARD, A_IDLE]);
        assert!(has(t.outcomes[0], O_REBOOTING) && !has(t.outcomes[0], O_MOVED));
        assert_eq!(robots[0].reboot, left);
    }
    assert_eq!(robots[0].energy, r.reboot_energy);
    let t = resolve(&r, &mut robots, [A_FORWARD, A_IDLE]);
    assert!(has(t.outcomes[0], O_MOVED), "it acts again");
}

#[test]
fn a_failed_block_can_drain_the_last_energy() {
    let r = rules();
    let mut robots = at(&r, 3, 4);
    robots[0].energy = r.block_fail_cost - 1;
    let t = resolve(&r, &mut robots, [A_BLOCK, A_IDLE]);
    assert!(has(t.outcomes[0], O_BLOCK_FAILED | O_REBOOT_START));
    assert_eq!(robots[0].energy, 0);
}

#[test]
fn a_rebooting_robot_can_be_hit() {
    let r = rules();
    let mut robots = at(&r, 3, 4);
    robots[1].reboot = 1;
    robots[1].energy = 0;
    let t = resolve(&r, &mut robots, [A_ATTACK, A_BLOCK]);
    assert!(has(t.outcomes[1], O_REBOOTING | O_HIT));
    assert!(!has(t.outcomes[1], O_BLOCKED));
}

#[test]
fn hp_stops_at_zero_with_a_ko() {
    let r = rules();
    let mut robots = at(&r, 3, 4);
    robots[1].hp = 1;
    let t = resolve(&r, &mut robots, [A_CHARGED_ATTACK, A_IDLE]);
    assert!(has(t.outcomes[1], O_KO));
    assert_eq!(robots[1].hp, 0);
}

#[test]
fn energy_never_passes_the_maximum() {
    let r = rules();
    let mut robots = at(&r, 1, 6);
    resolve(&r, &mut robots, [A_IDLE, A_IDLE]);
    assert_eq!(robots[0].energy, r.max_energy);
}

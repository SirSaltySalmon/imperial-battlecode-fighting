//! The game is side-symmetric: swapping the bots, and the random streams they draw from, must give the
//! mirrored match. A rule or a bot that reads left and right differently fails here.

use ibc_engine::Ruleset;
use ibc_sim::{make_bot, run_streams, BOTS, PROBES};

/// Every turn of a match: tiles measured from each robot's own wall, HP and energy, by robot.
fn play(names: [&str; 2], rng: [u64; 2]) -> (Vec<[[i32; 3]; 2]>, Option<i32>) {
    let rules = Ruleset::builtin();
    let width = rules.game.arena_width;
    let mut frames = Vec::new();
    let make = |robot: usize| make_bot(names[robot]).expect("a known bot");
    let result = run_streams(rules, rng, make, |m| {
        let [a, b] = m.robots();
        frames.push([[a.pos, a.hp, a.energy], [width - 1 - b.pos, b.hp, b.energy]]);
    });
    (frames, result.winner)
}

#[test]
fn a_mirrored_pair_plays_the_mirrored_match() {
    let pool: Vec<&str> = BOTS.iter().chain(&PROBES).copied().collect();
    for (i, &a) in pool.iter().enumerate() {
        for &b in &pool[i + 1..] {
            for seed in 1..=3u64 {
                let rng = [
                    ibc_game::unit_random_state(seed, 0),
                    ibc_game::unit_random_state(seed, 1),
                ];
                let (frames, winner) = play([a, b], rng);
                let (mirror, mirror_winner) = play([b, a], [rng[1], rng[0]]);
                let flipped: Vec<_> = mirror.iter().map(|[l, r]| [*r, *l]).collect();
                assert_eq!(frames, flipped, "{a} vs {b}, seed {seed}");
                assert_eq!(
                    winner,
                    mirror_winner.map(|w| 1 - w),
                    "{a} vs {b}, seed {seed}"
                );
            }
        }
    }
}

//! Elimination brackets: the shape of a single or double elimination bracket for `n` seeded entrants, who
//! reaches each match given the results so far, and how a pairing that played several games is decided.
//!
//! A bracket is a pure function of (format, number of entrants), so the coordinator stores only the results
//! and rebuilds the shape when it needs it.
//!
//! - **Seeding** is the standard one: the bracket is padded to the next power of two `P`, and the first round
//!   puts seed 1 against seed `P`, 2 against `P - 1`, ... in the line order that keeps 1 and 2 apart until the
//!   final ([`seed_order`]). Seeds past `n` are byes: their opponent advances without playing.
//! - **Double elimination** adds a losers bracket of `2 (k - 1)` rounds for `P = 2^k`: round 1 pairs the
//!   losers of winners round 1, then every even round takes the losers dropping from the next winners round
//!   (in reversed order every other time, so a team does not meet the one that just beat it), and every odd
//!   round halves the field. The grand final is winners champion (seat A) against losers champion (seat B).
//!   The winners champion has not lost yet, so if it wins the grand final it is champion; if the losers
//!   champion wins, both have lost once and the **bracket reset** decides: a second grand final between the
//!   same two teams in the same seats. The reset is a fixed match of the bracket whose seats are filled only
//!   when it is needed ([`Source::Reset`]); otherwise both are empty and nobody plays it. With two entrants a
//!   double elimination bracket is a single match.
//! - **Byes cascade**: a seat whose feeder had nobody (a bye, or the loser of a bye) is empty, and a match
//!   with one empty seat sends its other seat through. One rule covers byes in both brackets.

use crate::Outcome;

/// Single or double elimination.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
#[cfg_attr(feature = "serde", derive(serde::Serialize, serde::Deserialize))]
pub enum Format {
    Single,
    Double,
}

/// Which part of the bracket a match belongs to.
#[derive(Clone, Copy, Debug, PartialEq, Eq, PartialOrd, Ord)]
#[cfg_attr(feature = "serde", derive(serde::Serialize, serde::Deserialize))]
pub enum Stage {
    Winners,
    Losers,
    /// The grand final of a double elimination bracket (round 1) and its bracket reset (round 2).
    Final,
}

/// Where one seat of a match comes from. `Winner(m)` / `Loser(m)` name a match by its index in the bracket,
/// which is always smaller than the index of the match it feeds.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
#[cfg_attr(feature = "serde", derive(serde::Serialize, serde::Deserialize))]
pub enum Source {
    /// Seed `s` (0-based: 0 is the top seed).
    Seed(u32),
    /// Nobody: the bracket was padded to a power of two.
    Bye,
    Winner(u32),
    Loser(u32),
    /// The bracket reset after grand final `m`: the team in seat `side` of `m` again, if the losers champion
    /// (seat B) won `m`; nobody if the winners champion did.
    Reset(u32, Side),
}

/// One match of the bracket. `round` counts from 1 within its stage.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
#[cfg_attr(feature = "serde", derive(serde::Serialize, serde::Deserialize))]
pub struct BracketMatch {
    pub stage: Stage,
    pub round: u32,
    pub sources: [Source; 2],
}

/// Who sits in a seat, or who won or lost a match.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
#[cfg_attr(feature = "serde", derive(serde::Serialize, serde::Deserialize))]
pub enum Seat {
    /// Not known yet: a feeding match has not been decided.
    Pending,
    /// Nobody will sit here (a bye, or the loser of a match that had a bye).
    Empty,
    /// The entrant with this 0-based seed.
    Team(u32),
}

/// A side of a match: the seat fed by `sources[0]` (A) or `sources[1]` (B).
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
#[cfg_attr(feature = "serde", derive(serde::Serialize, serde::Deserialize))]
pub enum Side {
    A,
    B,
}

/// A match given the results so far.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
#[cfg_attr(feature = "serde", derive(serde::Serialize, serde::Deserialize))]
pub struct MatchState {
    pub seats: [Seat; 2],
    pub winner: Seat,
    pub loser: Seat,
}

impl MatchState {
    /// Both seats are teams and no result is in: this match should be played now.
    pub fn playable(&self) -> bool {
        matches!(self.seats, [Seat::Team(_), Seat::Team(_)]) && self.winner == Seat::Pending
    }
}

/// Bracket line order of the 0-based seeds for a bracket of `size` (a power of two): consecutive pairs meet
/// in round 1. For 8: 1v8, 4v5, 2v7, 3v6 (as 0-based seeds `[0, 7, 3, 4, 1, 6, 2, 5]`).
pub fn seed_order(size: u32) -> Vec<u32> {
    assert!(
        size.is_power_of_two(),
        "bracket size must be a power of two"
    );
    let mut order = vec![0u32];
    while (order.len() as u32) < size {
        let n = order.len() as u32 * 2;
        order = order.iter().flat_map(|&s| [s, n - 1 - s]).collect();
    }
    order
}

/// The matches of a bracket for `entrants` seeded teams, in an order where every match comes after the
/// matches that feed it: winners rounds, then losers rounds, then the grand final and its reset. Empty below
/// two entrants.
pub fn build(format: Format, entrants: u32) -> Vec<BracketMatch> {
    if entrants < 2 {
        return Vec::new();
    }
    let size = entrants.next_power_of_two();
    let mut out = Vec::new();
    let winners = winners_rounds(&mut out, entrants, size);
    if format == Format::Double && entrants > 2 {
        let losers_champion = losers_rounds(&mut out, &winners);
        let winners_champion = *winners.last().and_then(|r| r.first()).expect("a final");
        let grand_final = push(
            &mut out,
            Stage::Final,
            1,
            [
                Source::Winner(winners_champion),
                Source::Winner(losers_champion),
            ],
        );
        push(
            &mut out,
            Stage::Final,
            2,
            [
                Source::Reset(grand_final, Side::A),
                Source::Reset(grand_final, Side::B),
            ],
        );
    }
    out
}

/// Push the winners bracket; returns the match indices of each round.
fn winners_rounds(out: &mut Vec<BracketMatch>, entrants: u32, size: u32) -> Vec<Vec<u32>> {
    let seat = |s: u32| {
        if s < entrants {
            Source::Seed(s)
        } else {
            Source::Bye
        }
    };
    let order = seed_order(size);
    let mut rounds: Vec<Vec<u32>> = Vec::new();
    let first = order
        .chunks(2)
        .map(|pair| push(out, Stage::Winners, 1, [seat(pair[0]), seat(pair[1])]))
        .collect();
    rounds.push(first);
    while rounds.last().map_or(0, Vec::len) > 1 {
        let round = rounds.len() as u32 + 1;
        let prev = rounds.last().expect("a round").clone();
        let next = prev
            .chunks(2)
            .map(|p| {
                push(
                    out,
                    Stage::Winners,
                    round,
                    [Source::Winner(p[0]), Source::Winner(p[1])],
                )
            })
            .collect();
        rounds.push(next);
    }
    rounds
}

/// Push the losers bracket fed by `winners` (at least two rounds); returns the losers final's index.
fn losers_rounds(out: &mut Vec<BracketMatch>, winners: &[Vec<u32>]) -> u32 {
    let mut round = 1;
    let mut current: Vec<u32> = winners[0]
        .chunks(2)
        .map(|p| {
            push(
                out,
                Stage::Losers,
                round,
                [Source::Loser(p[0]), Source::Loser(p[1])],
            )
        })
        .collect();
    for (r, dropping) in winners.iter().enumerate().skip(1) {
        // Drop-in round: the survivors meet this winners round's losers, reversed every other round.
        round += 1;
        let reversed = r % 2 == 1;
        let len = dropping.len();
        current = (0..len)
            .map(|j| {
                let from = if reversed {
                    dropping[len - 1 - j]
                } else {
                    dropping[j]
                };
                push(
                    out,
                    Stage::Losers,
                    round,
                    [Source::Winner(current[j]), Source::Loser(from)],
                )
            })
            .collect();
        if r + 1 < winners.len() {
            // Consolidation round: the survivors play each other.
            round += 1;
            current = current
                .chunks(2)
                .map(|p| {
                    push(
                        out,
                        Stage::Losers,
                        round,
                        [Source::Winner(p[0]), Source::Winner(p[1])],
                    )
                })
                .collect();
        }
    }
    current[0]
}

fn push(out: &mut Vec<BracketMatch>, stage: Stage, round: u32, sources: [Source; 2]) -> u32 {
    out.push(BracketMatch {
        stage,
        round,
        sources,
    });
    out.len() as u32 - 1
}

/// Who sits where and who won, given `results[m]` for each match `m` (`None`: not decided). A result for a
/// match that does not have two teams in it is ignored: byes decide themselves, and a bracket reset that is
/// not needed is empty.
pub fn resolve(bracket: &[BracketMatch], results: &[Option<Side>]) -> Vec<MatchState> {
    let mut states: Vec<MatchState> = Vec::with_capacity(bracket.len());
    for (i, m) in bracket.iter().enumerate() {
        let seat = |s: Source| match s {
            Source::Seed(t) => Seat::Team(t),
            Source::Bye => Seat::Empty,
            Source::Winner(j) => states[j as usize].winner,
            Source::Loser(j) => states[j as usize].loser,
            Source::Reset(j, side) => reset_seat(&states[j as usize], side),
        };
        let seats = [seat(m.sources[0]), seat(m.sources[1])];
        let (winner, loser) = match seats {
            [Seat::Pending, _] | [_, Seat::Pending] => (Seat::Pending, Seat::Pending),
            [Seat::Empty, Seat::Empty] => (Seat::Empty, Seat::Empty),
            [team @ Seat::Team(_), Seat::Empty] | [Seat::Empty, team @ Seat::Team(_)] => {
                (team, Seat::Empty)
            }
            [a, b] => match results.get(i).copied().flatten() {
                Some(Side::A) => (a, b),
                Some(Side::B) => (b, a),
                None => (Seat::Pending, Seat::Pending),
            },
        };
        states.push(MatchState {
            seats,
            winner,
            loser,
        });
    }
    states
}

/// Seat `side` of the bracket reset after `grand_final`: the same team as in the grand final when the
/// losers champion (seat B) beat the winners champion there, nobody when the winners champion won (or the
/// grand final was a bye), `Pending` until it is decided.
fn reset_seat(grand_final: &MatchState, side: Side) -> Seat {
    match (grand_final.seats, grand_final.winner) {
        (_, Seat::Pending) => Seat::Pending,
        ([Seat::Team(_), losers_champion @ Seat::Team(_)], winner) if winner == losers_champion => {
            grand_final.seats[usize::from(side == Side::B)]
        }
        _ => Seat::Empty,
    }
}

/// The bracket's champion: the winner of its last match that is not empty, which is the grand final when
/// its bracket reset was not needed (`Pending` until it is decided).
pub fn champion(states: &[MatchState]) -> Seat {
    states
        .iter()
        .rev()
        .map(|s| s.winner)
        .find(|&w| w != Seat::Empty)
        .unwrap_or(Seat::Pending)
}

/// How far each match of `bracket` is from the end: 0 for the match that decides the champion, otherwise one
/// more than the furthest match it feeds. A grand final feeds its bracket reset with no step, so the two share
/// 0. In single elimination the final is 0, the semi-finals 1, the quarter-finals 2; in double elimination
/// the grand final (and its reset) 0, the losers final 1, and so on back through both brackets.
pub fn rounds_from_end(bracket: &[BracketMatch]) -> Vec<u32> {
    let mut from_end = vec![0u32; bracket.len()];
    for i in (0..bracket.len()).rev() {
        let here = from_end[i];
        for source in bracket[i].sources {
            let (feeder, step) = match source {
                Source::Winner(j) | Source::Loser(j) => (j, 1),
                Source::Reset(j, _) => (j, 0),
                Source::Seed(_) | Source::Bye => continue,
            };
            let slot = &mut from_end[feeder as usize];
            *slot = (*slot).max(here + step);
        }
    }
    from_end
}

/// One game of a pairing, from the pairing's side A: the game's outcome (`None`: it has no result, e.g. it
/// could not be run or ended unfinished) and each side's score in it.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
#[cfg_attr(feature = "serde", derive(serde::Serialize, serde::Deserialize))]
pub struct PairingGame {
    pub outcome: Option<Outcome>,
    pub score: [u32; 2],
}

/// What decided a pairing.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
#[cfg_attr(feature = "serde", derive(serde::Serialize, serde::Deserialize))]
pub enum DecidedBy {
    /// More games won.
    Games,
    /// Level on games; the larger score summed over all games.
    Score,
    /// Level on both; the higher seed advanced. Organisers should look at it.
    Seed,
}

impl DecidedBy {
    pub fn name(self) -> &'static str {
        match self {
            DecidedBy::Games => "games",
            DecidedBy::Score => "score",
            DecidedBy::Seed => "seed",
        }
    }
}

/// A decided pairing. Games are counted in halves so that a drawn game is half a game to each side.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
#[cfg_attr(feature = "serde", derive(serde::Serialize, serde::Deserialize))]
pub struct PairingResult {
    pub game_halves: [u32; 2],
    pub score: [u32; 2],
    pub winner: Side,
    pub decided_by: DecidedBy,
}

/// Decide a pairing: more games won (a draw is half to each); if level, the larger score summed over the
/// games; if still level, the higher seed (smaller 0-based `seeds` entry) advances.
pub fn decide(games: &[PairingGame], seeds: [u32; 2]) -> PairingResult {
    let mut halves = [0u32; 2];
    let mut score = [0u32; 2];
    for g in games {
        match g.outcome {
            Some(Outcome::AWins) => halves[0] = halves[0].saturating_add(2),
            Some(Outcome::BWins) => halves[1] = halves[1].saturating_add(2),
            Some(Outcome::Draw) => {
                halves[0] = halves[0].saturating_add(1);
                halves[1] = halves[1].saturating_add(1);
            }
            None => {}
        }
        // Scores come from workers: saturate rather than overflow on nonsense.
        score[0] = score[0].saturating_add(g.score[0]);
        score[1] = score[1].saturating_add(g.score[1]);
    }
    let by = |x: [u32; 2]| (x[0] != x[1]).then_some(if x[0] > x[1] { Side::A } else { Side::B });
    let (winner, decided_by) = if let Some(side) = by(halves) {
        (side, DecidedBy::Games)
    } else if let Some(side) = by(score) {
        (side, DecidedBy::Score)
    } else if seeds[0] <= seeds[1] {
        (Side::A, DecidedBy::Seed)
    } else {
        (Side::B, DecidedBy::Seed)
    };
    PairingResult {
        game_halves: halves,
        score,
        winner,
        decided_by,
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    /// Play every playable match until the bracket is decided; `pick` chooses the winner of each.
    fn play(bracket: &[BracketMatch], pick: impl Fn(u32, u32) -> u32) -> (Vec<MatchState>, usize) {
        let mut results = vec![None; bracket.len()];
        let mut played = 0;
        loop {
            let states = resolve(bracket, &results);
            let ready: Vec<usize> = (0..states.len())
                .filter(|&i| states[i].playable())
                .collect();
            if ready.is_empty() {
                return (states, played);
            }
            for i in ready {
                let [Seat::Team(a), Seat::Team(b)] = states[i].seats else {
                    unreachable!()
                };
                results[i] = Some(if pick(a, b) == a { Side::A } else { Side::B });
                played += 1;
            }
        }
    }

    fn better(a: u32, b: u32) -> u32 {
        a.min(b)
    }

    #[test]
    fn seed_order_is_standard() {
        assert_eq!(seed_order(1), vec![0]);
        assert_eq!(seed_order(2), vec![0, 1]);
        assert_eq!(seed_order(4), vec![0, 3, 1, 2]);
        assert_eq!(seed_order(8), vec![0, 7, 3, 4, 1, 6, 2, 5]);
        // Every first-round pair sums to size - 1 (1 v N, 2 v N-1, ...).
        for size in [16, 32, 64] {
            let order = seed_order(size);
            assert!(order.chunks(2).all(|p| p[0] + p[1] == size - 1));
            let mut sorted = order.clone();
            sorted.sort();
            assert_eq!(sorted, (0..size).collect::<Vec<_>>());
        }
    }

    #[test]
    fn single_elimination_with_byes() {
        let b = build(Format::Single, 5);
        // 8-slot bracket: 4 + 2 + 1 matches.
        assert_eq!(b.len(), 7);
        assert_eq!(b[0].sources, [Source::Seed(0), Source::Bye]);
        assert_eq!(b[1].sources, [Source::Seed(3), Source::Seed(4)]);
        assert_eq!(b[2].sources, [Source::Seed(1), Source::Bye]);
        assert_eq!(b[3].sources, [Source::Seed(2), Source::Bye]);
        let states = resolve(&b, &vec![None; b.len()]);
        // Byes decide themselves; only 4v5 is playable at first, then 2v3 once its feeders are known.
        assert_eq!(states[0].winner, Seat::Team(0));
        assert!(states[1].playable());
        assert!(states[5].playable());
        assert_eq!(states[5].seats, [Seat::Team(1), Seat::Team(2)]);
        assert_eq!(states[4].seats, [Seat::Team(0), Seat::Pending]);
        let (states, played) = play(&b, better);
        // n - 1 series in single elimination.
        assert_eq!(played, 4);
        assert_eq!(champion(&states), Seat::Team(0));
    }

    #[test]
    fn single_elimination_sizes() {
        for n in 2..=40 {
            let b = build(Format::Single, n);
            let (states, played) = play(&b, better);
            assert_eq!(played as u32, n - 1, "n = {n}");
            assert_eq!(champion(&states), Seat::Team(0));
            // The underdog always winning crowns the lowest seed.
            let (states, _) = play(&b, |a, b| a.max(b));
            assert_eq!(champion(&states), Seat::Team(n - 1), "n = {n}");
        }
        assert!(build(Format::Single, 1).is_empty());
        assert_eq!(champion(&[]), Seat::Pending);
    }

    #[test]
    fn double_elimination_shape() {
        let b = build(Format::Double, 8);
        let count = |s: Stage| b.iter().filter(|m| m.stage == s).count();
        assert_eq!(count(Stage::Winners), 7);
        // 2 (k - 1) = 4 losers rounds of 2, 2, 1, 1 matches.
        assert_eq!(count(Stage::Losers), 6);
        // The grand final and its reset, which replays the grand final's seats.
        assert_eq!(count(Stage::Final), 2);
        let rounds: Vec<u32> = b
            .iter()
            .filter(|m| m.stage == Stage::Losers)
            .map(|m| m.round)
            .collect();
        assert_eq!(rounds, vec![1, 1, 2, 2, 3, 4]);
        let grand_final = b.len() as u32 - 2;
        assert_eq!(b[grand_final as usize].round, 1);
        assert_eq!(
            b[grand_final as usize + 1],
            BracketMatch {
                stage: Stage::Final,
                round: 2,
                sources: [
                    Source::Reset(grand_final, Side::A),
                    Source::Reset(grand_final, Side::B)
                ],
            }
        );
        // Every feeder comes before the match it feeds.
        for (i, m) in b.iter().enumerate() {
            for s in m.sources {
                if let Source::Winner(j) | Source::Loser(j) | Source::Reset(j, _) = s {
                    assert!((j as usize) < i);
                }
            }
        }
        // Every winners-bracket loser drops into the losers bracket exactly once; no other loser goes on.
        for j in 0..b.len() as u32 {
            let fed = b
                .iter()
                .flat_map(|m| m.sources)
                .filter(|s| *s == Source::Loser(j))
                .count();
            let expected = usize::from(b[j as usize].stage == Stage::Winners);
            assert_eq!(fed, expected, "match {j}");
        }
    }

    /// Losses per team in the matches that were played (two teams in them).
    fn losses(states: &[MatchState], entrants: u32) -> Vec<u32> {
        let mut losses = vec![0; entrants as usize];
        for s in states {
            if let (Seat::Team(l), [Seat::Team(_), Seat::Team(_)]) = (s.loser, s.seats) {
                losses[l as usize] += 1;
            }
        }
        losses
    }

    #[test]
    fn double_elimination_everyone_loses_twice() {
        for n in 3..=33 {
            let b = build(Format::Double, n);
            let (states, played) = play(&b, better);
            assert_eq!(champion(&states), Seat::Team(0), "n = {n}");
            // The winners champion wins the grand final, so the reset is not played: every team but the
            // champion loses twice, the champion never. 2n - 2 series.
            assert_eq!(played as u32, 2 * n - 2, "n = {n}");
            let losses = losses(&states, n);
            assert_eq!(losses[0], 0);
            assert!(losses[1..].iter().all(|&l| l == 2), "n = {n}: {losses:?}");
            let [grand_final, reset] = &states[states.len() - 2..] else {
                unreachable!()
            };
            assert_eq!(grand_final.seats, [Seat::Team(0), Seat::Team(1)]);
            assert_eq!(
                (reset.seats, reset.winner),
                ([Seat::Empty, Seat::Empty], Seat::Empty)
            );
        }
    }

    #[test]
    fn bracket_reset_when_the_losers_champion_wins_the_grand_final() {
        for n in 3..=33 {
            for reset_winner in [0, 1] {
                // The higher seed wins everything, except that seed 2 (index 1) beats seed 1 the second time
                // they meet (the grand final); the reset, their third meeting, goes to `reset_winner`.
                let b = build(Format::Double, n);
                let meetings = std::cell::Cell::new(0);
                let (states, played) = play(&b, |a, b| {
                    if (a, b) != (0, 1) {
                        return a.min(b);
                    }
                    meetings.set(meetings.get() + 1);
                    match meetings.get() {
                        1 => 0,
                        2 => 1,
                        _ => reset_winner,
                    }
                });
                assert_eq!(meetings.get(), 3, "n = {n}");
                let [grand_final, reset] = &states[states.len() - 2..] else {
                    unreachable!()
                };
                assert_eq!(grand_final.winner, Seat::Team(1));
                // The same two teams in the same seats; its winner is champion and its loser second.
                assert_eq!(reset.seats, grand_final.seats);
                assert_eq!(champion(&states), Seat::Team(reset_winner), "n = {n}");
                assert_eq!(reset.loser, Seat::Team(1 - reset_winner));
                // One series more than without the reset; the champion has lost once.
                assert_eq!(played as u32, 2 * n - 1, "n = {n}");
                let losses = losses(&states, n);
                assert_eq!(losses[reset_winner as usize], 1);
                assert_eq!(losses.iter().sum::<u32>(), 2 * n - 1);
            }
        }
        // Until the grand final is decided the reset waits, and so does the champion.
        let b = build(Format::Double, 4);
        let mut results = vec![Some(Side::A); b.len() - 2];
        results.extend([None, None]);
        let states = resolve(&b, &results);
        assert!(states[b.len() - 2].playable());
        assert_eq!(states[b.len() - 1].seats, [Seat::Pending, Seat::Pending]);
        assert_eq!(champion(&states), Seat::Pending);
        // Seat B won the grand final: the reset is playable and the champion still pending.
        results[b.len() - 2] = Some(Side::B);
        let states = resolve(&b, &results);
        assert!(states[b.len() - 1].playable());
        assert_eq!(champion(&states), Seat::Pending);
    }

    #[test]
    fn double_elimination_upset_path() {
        // Seed 2 (index 1) loses early in the winners bracket, wins the losers bracket, the grand final and
        // the reset.
        let b = build(Format::Double, 4);
        let met_three = std::cell::Cell::new(false);
        let (states, played) = play(&b, |a, b| {
            if (a, b) == (1, 2) && !met_three.replace(true) {
                return 2;
            }
            if a == 1 || b == 1 {
                return 1;
            }
            a.min(b)
        });
        assert_eq!(champion(&states), Seat::Team(1));
        // Two winners round 1 matches, losers 1, winners final, losers final, grand final, reset.
        assert_eq!(played, 7);
        assert_eq!(states.last().unwrap().seats, [Seat::Team(0), Seat::Team(1)]);
    }

    #[test]
    fn two_entrants_double_is_one_match() {
        assert_eq!(build(Format::Double, 2), build(Format::Single, 2));
        assert_eq!(build(Format::Double, 2).len(), 1);
    }

    #[test]
    fn rounds_from_end_single() {
        assert_eq!(rounds_from_end(&build(Format::Single, 2)), vec![0]);
        assert_eq!(rounds_from_end(&build(Format::Single, 4)), vec![1, 1, 0]);
        assert_eq!(
            rounds_from_end(&build(Format::Single, 8)),
            vec![2, 2, 2, 2, 1, 1, 0]
        );
        // Six entrants pad to eight: the byes are still quarter-finals.
        assert_eq!(
            rounds_from_end(&build(Format::Single, 6)),
            vec![2, 2, 2, 2, 1, 1, 0]
        );
        assert!(rounds_from_end(&[]).is_empty());
    }

    /// How many of `bracket`'s matches are held with `live` live rounds, by stage.
    fn held(bracket: &[BracketMatch], live: u32) -> Vec<(Stage, u32)> {
        bracket
            .iter()
            .zip(rounds_from_end(bracket))
            .filter(|(_, e)| *e < live)
            .map(|(m, _)| (m.stage, m.round))
            .collect()
    }

    #[test]
    fn rounds_from_end_double() {
        use Stage::*;
        let b = build(Format::Double, 4);
        // W1 x2, winners final, L1, losers final, grand final, reset.
        assert_eq!(rounds_from_end(&b), vec![3, 3, 2, 2, 1, 0, 0]);
        assert_eq!(held(&b, 1), vec![(Final, 1), (Final, 2)]);
        assert_eq!(held(&b, 2), vec![(Losers, 2), (Final, 1), (Final, 2)]);
        // Top 4: the winners final and losers round 1, each between two of the last four teams.
        assert_eq!(held(&b, 3).len(), 5);
        let b = build(Format::Double, 8);
        assert_eq!(
            rounds_from_end(&b),
            vec![5, 5, 5, 5, 4, 4, 2, 4, 4, 3, 3, 2, 1, 0, 0]
        );
        // Teams still in when the held matches begin: one per seat of a held match that a match played
        // before them (or a seed) fills.
        let e = rounds_from_end(&b);
        let teams = |live: u32| -> usize {
            b.iter()
                .zip(&e)
                .filter(|(_, &x)| x < live)
                .flat_map(|(m, _)| m.sources)
                .filter(|s| match *s {
                    Source::Winner(j) | Source::Loser(j) => e[j as usize] >= live,
                    Source::Seed(_) => true,
                    Source::Bye | Source::Reset(..) => false,
                })
                .count()
        };
        assert_eq!(held(&b, 2), vec![(Losers, 4), (Final, 1), (Final, 2)]);
        assert_eq!(teams(3), 4);
        assert_eq!(teams(4), 6);
        assert_eq!(teams(5), 8);
        assert_eq!(held(&b, 6).len(), b.len());
    }

    fn game(outcome: Option<Outcome>, a: u32, b: u32) -> PairingGame {
        PairingGame {
            outcome,
            score: [a, b],
        }
    }

    #[test]
    fn tie_break_chain() {
        use Outcome::*;
        // Games first, whatever the score says.
        let r = decide(
            &[
                game(Some(AWins), 7, 6),
                game(Some(BWins), 0, 7),
                game(Some(AWins), 7, 5),
            ],
            [1, 0],
        );
        assert_eq!(
            (r.winner, r.decided_by, r.game_halves),
            (Side::A, DecidedBy::Games, [4, 2])
        );
        assert_eq!(r.score, [14, 18]);
        // A drawn game is half each: 1.5 - 1.5, then score.
        let r = decide(
            &[
                game(Some(AWins), 7, 3),
                game(Some(BWins), 5, 7),
                game(Some(Draw), 6, 6),
            ],
            [0, 1],
        );
        assert_eq!(
            (r.winner, r.decided_by, r.game_halves),
            (Side::A, DecidedBy::Score, [3, 3])
        );
        // Level on games and score: the higher seed (smaller index) advances, from either side.
        let level = [
            game(Some(AWins), 7, 5),
            game(Some(BWins), 5, 7),
            game(Some(Draw), 6, 6),
        ];
        let r = decide(&level, [3, 2]);
        assert_eq!((r.winner, r.decided_by), (Side::B, DecidedBy::Seed));
        let r = decide(&level, [2, 3]);
        assert_eq!((r.winner, r.decided_by), (Side::A, DecidedBy::Seed));
        // Games without a result count no game but keep their score.
        let r = decide(&[game(None, 4, 2), game(Some(Draw), 6, 6)], [1, 0]);
        assert_eq!(
            (r.winner, r.decided_by, r.game_halves),
            (Side::A, DecidedBy::Score, [1, 1])
        );
        // Nothing played at all: seed.
        let r = decide(&[], [1, 0]);
        assert_eq!((r.winner, r.decided_by), (Side::B, DecidedBy::Seed));
    }
}

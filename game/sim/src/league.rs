//! The league: every ordered pair of a pool of bots, so each pair plays from both sides, over a range of
//! seeds, and the tables that summarise it.

use ibc_engine::abi::{
    ACTION_COUNT, A_ATTACK, A_BLOCK, A_CHARGED_ATTACK, A_CHARGED_FEINT, A_FEINT,
};
use ibc_engine::Ruleset;
use ibc_sim::run_named;
use std::fmt::Write;

/// How a match ended, as the summary's `end` says.
#[derive(Clone, Copy, PartialEq, Eq)]
pub enum End {
    Ko,
    TurnLimit,
    DoubleKo,
}

const ENDS: [(End, &str); 3] = [
    (End::Ko, "ko"),
    (End::TurnLimit, "turn_limit"),
    (End::DoubleKo, "double_ko"),
];

/// One match: `left` and `right` index the pool.
pub struct Game {
    pub left: usize,
    pub right: usize,
    /// 0 or 1 for the winning side, `None` for a draw.
    pub winner: Option<i32>,
    pub turns: u32,
    pub end: End,
    /// Of the left and the right robot: how often it chose each action, and how often it rebooted.
    pub actions: [[u32; ACTION_COUNT]; 2],
    pub reboots: [u32; 2],
}

fn end_of(summary: &str) -> Result<End, String> {
    let rest = summary
        .split_once("\"end\":\"")
        .ok_or("summary without an end")?
        .1;
    let name = rest.split('"').next().unwrap_or("");
    ENDS.iter()
        .find(|(_, n)| *n == name)
        .map(|(e, _)| *e)
        .ok_or_else(|| format!("match did not finish: end `{name}`"))
}

pub fn play(rules: &Ruleset, pool: &[&str], seeds: u64) -> Result<Vec<Game>, String> {
    let mut games = Vec::new();
    for left in 0..pool.len() {
        for right in 0..pool.len() {
            if left == right {
                continue;
            }
            for seed in 1..=seeds {
                let r = run_named(rules.clone(), seed, [pool[left], pool[right]])?;
                games.push(Game {
                    left,
                    right,
                    winner: r.winner,
                    turns: r.turns,
                    end: end_of(&r.summary_json)?,
                    actions: r.actions,
                    reboots: r.reboots,
                });
            }
        }
    }
    Ok(games)
}

/// Wins, draws and losses.
#[derive(Clone, Copy, Default)]
struct Record {
    wins: u64,
    draws: u64,
    losses: u64,
}

impl Record {
    fn add(&mut self, won: Option<bool>) {
        match won {
            Some(true) => self.wins += 1,
            Some(false) => self.losses += 1,
            None => self.draws += 1,
        }
    }

    fn games(&self) -> u64 {
        self.wins + self.draws + self.losses
    }

    /// Score: a win is 1, a draw a half.
    fn score(&self) -> f64 {
        (self.wins as f64 + self.draws as f64 / 2.0) / self.games().max(1) as f64
    }
}

/// The Wilson score interval at 95% for a proportion `p` of `n` trials, as (low, high).
pub fn wilson(p: f64, n: u64) -> (f64, f64) {
    if n == 0 {
        return (0.0, 1.0);
    }
    let (z, n) = (1.96f64, n as f64);
    let z2n = z * z / n;
    let centre = (p + z2n / 2.0) / (1.0 + z2n);
    let half = z * (p * (1.0 - p) / n + z2n / (4.0 * n)).sqrt() / (1.0 + z2n);
    (centre - half, centre + half)
}

fn pct(p: f64) -> String {
    format!("{:.0}", 100.0 * p)
}

/// Every table, as text.
pub fn report(pool: &[&str], seeds: u64, games: &[Game]) -> String {
    let n = pool.len();
    let mut pairs = vec![vec![Record::default(); n]; n];
    let mut kos = vec![vec![0u64; n]; n];
    for g in games {
        let left_won = g.winner.map(|w| w == 0);
        pairs[g.left][g.right].add(left_won);
        pairs[g.right][g.left].add(left_won.map(|w| !w));
        let ko = (g.end != End::TurnLimit) as u64;
        kos[g.left][g.right] += ko;
        kos[g.right][g.left] += ko;
    }
    let mut out = String::new();
    let _ = writeln!(
        out,
        "{} matches: {} bots, every ordered pair, seeds 1..={seeds}\n",
        games.len(),
        n
    );
    bots_table(&mut out, pool, &pairs);
    matrix(
        &mut out,
        pool,
        "score % of the row bot against the column bot",
        |i, j| pct(pairs[i][j].score()),
    );
    matrix(
        &mut out,
        pool,
        "% of the pair's matches that ended by KO",
        |i, j| pct(kos[i][j] as f64 / pairs[i][j].games().max(1) as f64),
    );
    play_table(&mut out, pool, games);
    endings(&mut out, games);
    sides(&mut out, games);
    out
}

/// How each bot played: reboots per match, and what it chose in every 100 turns.
fn play_table(out: &mut String, pool: &[&str], games: &[Game]) {
    let _ = writeln!(
        out,
        "{:<10} {:>14} {:>9} {:>9} {:>9} {:>9} {:>9}",
        "", "reboots/match", "attack", "feint", "ch.attack", "ch.feint", "block"
    );
    let shown = [
        A_ATTACK,
        A_FEINT,
        A_CHARGED_ATTACK,
        A_CHARGED_FEINT,
        A_BLOCK,
    ];
    let mut all = (0u64, 0u64, 0u64, [0u64; ACTION_COUNT]);
    for (i, name) in pool.iter().chain(&["all"]).enumerate() {
        let (mut matches, mut turns, mut reboots) = (0u64, 0u64, 0u64);
        let mut actions = [0u64; ACTION_COUNT];
        for g in games {
            for side in 0..2 {
                if [g.left, g.right][side] != i {
                    continue;
                }
                matches += 1;
                turns += g.turns as u64;
                reboots += g.reboots[side] as u64;
                for (sum, n) in actions.iter_mut().zip(g.actions[side]) {
                    *sum += n as u64;
                }
            }
        }
        if i == pool.len() {
            (matches, turns, reboots, actions) = all;
        } else {
            all.0 += matches;
            all.1 += turns;
            all.2 += reboots;
            for (sum, n) in all.3.iter_mut().zip(actions) {
                *sum += n;
            }
        }
        let _ = write!(
            out,
            "{name:<10} {:>14.2}",
            reboots as f64 / matches.max(1) as f64
        );
        for a in shown {
            let share = 100.0 * actions[a as usize] as f64 / turns.max(1) as f64;
            let _ = write!(out, " {share:>9.1}");
        }
        let _ = writeln!(out);
    }
    let _ = writeln!(out);
}

fn bots_table(out: &mut String, pool: &[&str], pairs: &[Vec<Record>]) {
    let _ = writeln!(
        out,
        "{:<10} {:>6} {:>6} {:>6} {:>6} {:>7} {:>11}",
        "bot", "games", "wins", "draws", "losses", "score%", "95% CI"
    );
    for (i, name) in pool.iter().enumerate() {
        let mut total = Record::default();
        for r in &pairs[i] {
            total.wins += r.wins;
            total.draws += r.draws;
            total.losses += r.losses;
        }
        let (lo, hi) = wilson(total.score(), total.games());
        let _ = writeln!(
            out,
            "{name:<10} {:>6} {:>6} {:>6} {:>6} {:>7} {:>11}",
            total.games(),
            total.wins,
            total.draws,
            total.losses,
            pct(total.score()),
            format!("{}-{}", pct(lo), pct(hi))
        );
    }
    let _ = writeln!(
        out,
        "(score: a win is 1, a draw 1/2; the interval is Wilson's)\n"
    );
}

fn matrix(out: &mut String, pool: &[&str], title: &str, cell: impl Fn(usize, usize) -> String) {
    let _ = writeln!(out, "{title}:");
    let _ = write!(out, "{:<10}", "");
    for name in pool {
        let _ = write!(out, " {name:>8}");
    }
    let _ = writeln!(out);
    for (i, name) in pool.iter().enumerate() {
        let _ = write!(out, "{name:<10}");
        for j in 0..pool.len() {
            let text = if i == j { "-".to_string() } else { cell(i, j) };
            let _ = write!(out, " {text:>8}");
        }
        let _ = writeln!(out);
    }
    let _ = writeln!(out);
}

fn endings(out: &mut String, games: &[Game]) {
    let total = games.len().max(1) as f64;
    let turns: u64 = games.iter().map(|g| g.turns as u64).sum();
    let _ = writeln!(
        out,
        "average match length: {:.1} turns",
        turns as f64 / total
    );
    let _ = write!(out, "ended by:");
    for (end, name) in ENDS {
        let count = games.iter().filter(|g| g.end == end).count();
        let _ = write!(out, "  {name} {count} ({}%)", pct(count as f64 / total));
    }
    let _ = writeln!(out, "\n");
}

fn sides(out: &mut String, games: &[Game]) {
    let left = games.iter().filter(|g| g.winner == Some(0)).count() as u64;
    let right = games.iter().filter(|g| g.winner == Some(1)).count() as u64;
    let decided = left + right;
    let share = left as f64 / decided.max(1) as f64;
    let (lo, hi) = wilson(share, decided);
    let _ = writeln!(
        out,
        "sides: left won {left}, right won {right}, {} drawn; left's share of decided matches {}% \
         (95% CI {}-{})",
        games.len() as u64 - decided,
        pct(share),
        pct(lo),
        pct(hi)
    );
}

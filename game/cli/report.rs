//! `ibc report`: a match turn by turn and its totals, computed by re-simulating its replay with this
//! build's engine. `report_text.rs` renders a `Report` for people and as JSON; this file only computes it.

use ibc_replay::{Event, Record, Replay, TeamFuel};
use std::ops::RangeInclusive;
use the_game::abi::{ACTION_COUNT, ACTION_NAMES, OUTCOME_COUNT, OUTCOME_NAMES};
use the_game::Match;

/// Whose side a report is told from: `a` (robot 0, team A, started left) or `b`.
#[derive(Clone, Copy, Debug, PartialEq, Eq, clap::ValueEnum)]
pub enum Side {
    A,
    B,
}

/// One played turn. Every pair is in the report's column order (`Report::labels`).
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct TurnRow {
    /// The turn played, from 0: the `turn` of `ibc::history` and of `ibc replay dump`'s `last`.
    pub turn: u32,
    /// The action each robot chose (`A_*`). The outcome says whether it happened.
    pub actions: [i32; 2],
    /// `O_*` flags.
    pub outcomes: [i32; 2],
    /// Damage each robot took.
    pub damage: [i32; 2],
    /// Position, HP, energy and reboot turns left, after the turn.
    pub pos: [i32; 2],
    pub hp: [i32; 2],
    pub energy: [i32; 2],
    pub reboot: [i32; 2],
    /// Fuel each bot used in this turn; `None` if the replay has no fuel record for it (a redacted team, a
    /// bot that had crashed).
    pub fuel: [Option<u64>; 2],
    /// The bot's turn ended because its fuel ran out, not by `end_turn`.
    pub out_of_fuel: [bool; 2],
    /// The bot crashed in this turn: its robot idles from here on.
    pub fault: [bool; 2],
}

/// Fuel one bot used over the match, from the replay's fuel records.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct FuelTotals {
    pub p50: u64,
    pub p90: u64,
    pub p99: u64,
    pub max: u64,
    pub out_of_fuel_turns: u64,
}

/// One robot over the whole match.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct RobotTotals {
    /// Times each action was chosen, by `A_*` id.
    pub actions: [u32; ACTION_COUNT],
    /// Turns each outcome flag was set, by bit.
    pub outcomes: [u32; OUTCOME_COUNT],
    pub damage_dealt: i32,
    pub damage_taken: i32,
    /// `None` if the replay has no fuel records for this bot (a redacted team).
    pub fuel: Option<FuelTotals>,
    pub faults: u32,
}

#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Report {
    /// Who each column is: `["a", "b"]`, or `["me", "opponent"]` from one side.
    pub labels: [&'static str; 2],
    /// The side the report is told from, if any.
    pub perspective: Option<Side>,
    /// Bot names, in column order.
    pub bots: [String; 2],
    pub seed: u64,
    /// The label of the winner, `draw` or `unfinished`.
    pub winner: &'static str,
    /// How the match ended: `ko`, `double_ko`, `turn_limit` or `unfinished` (the engine's summary).
    pub end: String,
    /// Turns played in the whole match.
    pub played: u32,
    pub hp: [i32; 2],
    /// The rows asked for (`--turns`); the totals are always over the whole match.
    pub turns: Vec<TurnRow>,
    pub robots: [RobotTotals; 2],
}

/// The names of the flags set in `outcome`, in bit order.
pub fn outcome_names(outcome: i32) -> Vec<&'static str> {
    (0..OUTCOME_COUNT)
        .filter(|&bit| outcome & (1 << bit) != 0)
        .map(|bit| OUTCOME_NAMES[bit])
        .collect()
}

/// The name of an action id, `?` for one this build does not know.
pub fn action_name(action: i32) -> &'static str {
    usize::try_from(action)
        .ok()
        .and_then(|a| ACTION_NAMES.get(a).copied())
        .unwrap_or("?")
}

/// `A..B` (both included), `A..`, `..B` or `N`.
pub fn parse_turns(s: &str) -> Result<RangeInclusive<u32>, String> {
    let num = |t: &str, default: u32| match t.trim() {
        "" => Ok(default),
        t => t
            .parse::<u32>()
            .map_err(|_| format!("{s:?}: use A..B, A.., ..B or N (turn numbers from 0)")),
    };
    let range = match s.split_once("..") {
        Some((a, b)) => num(a, 0)?..=num(b, u32::MAX)?,
        None if !s.trim().is_empty() => {
            let n = num(s, 0)?;
            n..=n
        }
        None => return Err("an empty --turns: use A..B, A.., ..B or N".into()),
    };
    if range.is_empty() {
        return Err(format!("{s:?}: the first turn is after the last"));
    }
    Ok(range)
}

/// Re-simulate `replay` and report it: every turn in `turns`, from `perspective`'s side if given.
pub fn build(
    replay: &Replay,
    turns: Option<RangeInclusive<u32>>,
    perspective: Option<Side>,
) -> Result<Report, String> {
    let mut rows = Vec::new();
    let m = replay.simulate::<Match>(|m| {
        if let Some(t) = m.log().last().filter(|_| m.log().len() > rows.len()) {
            let r = m.robots();
            rows.push(TurnRow {
                turn: rows.len() as u32,
                actions: t.actions,
                outcomes: t.outcomes,
                damage: t.damage,
                pos: r.map(|r| r.pos),
                hp: r.map(|r| r.hp),
                energy: r.map(|r| r.energy),
                reboot: r.map(|r| r.reboot),
                fuel: [None; 2],
                out_of_fuel: [false; 2],
                fault: [false; 2],
            });
        }
    })?;
    let end = serde_json::from_str::<serde_json::Value>(&the_game::summary_json(&m))
        .ok()
        .and_then(|v| v["end"].as_str().map(String::from))
        .unwrap_or_else(|| "unfinished".into());
    add_records(replay, &mut rows);
    let robots = [0, 1].map(|i| totals(replay, &rows, i));
    let winner = match (m.finished(), m.winner()) {
        (false, _) => "unfinished",
        (true, None) => "draw",
        (true, Some(w)) => ["a", "b"][w as usize],
    };
    let mut report = Report {
        labels: ["a", "b"],
        perspective: None,
        bots: replay.header.bots.clone().map(|b| b.name),
        seed: replay.header.seed,
        winner,
        end,
        played: m.turn(),
        hp: m.robots().map(|r| r.hp),
        turns: rows,
        robots,
    };
    if let Some(range) = turns {
        report.turns.retain(|t| range.contains(&t.turn));
    }
    if let Some(side) = perspective {
        report.tell_from(side);
    }
    Ok(report)
}

/// Fill in each row's fuel and faults from the replay's events and records. A robot is unit `i` of team `i`.
fn add_records(replay: &Replay, rows: &mut [TurnRow]) {
    for (tick, row) in replay.ticks.iter().zip(rows.iter_mut()) {
        for e in &tick.events {
            if let Event::Fault(unit) = e {
                if let Some(f) = row.fault.get_mut(*unit as usize) {
                    *f = true;
                }
            }
        }
        for rec in tick.private.iter().flatten() {
            if let Record::Fuel {
                unit,
                used,
                out_of_fuel,
            } = rec
            {
                let i = *unit as usize;
                if let (Some(f), Some(o)) = (row.fuel.get_mut(i), row.out_of_fuel.get_mut(i)) {
                    (*f, *o) = (Some(*used), *out_of_fuel);
                }
            }
        }
    }
}

/// Robot `i` over every row of the match.
fn totals(replay: &Replay, rows: &[TurnRow], i: usize) -> RobotTotals {
    let mut t = RobotTotals {
        actions: [0; ACTION_COUNT],
        outcomes: [0; OUTCOME_COUNT],
        damage_dealt: 0,
        damage_taken: 0,
        fuel: None,
        faults: 0,
    };
    for row in rows {
        if let Some(n) = usize::try_from(row.actions[i])
            .ok()
            .and_then(|a| t.actions.get_mut(a))
        {
            *n += 1;
        }
        for (bit, n) in t.outcomes.iter_mut().enumerate() {
            *n += (row.outcomes[i] & (1 << bit) != 0) as u32;
        }
        t.damage_dealt += row.damage[1 - i];
        t.damage_taken += row.damage[i];
        t.faults += row.fault[i] as u32;
    }
    let used: Vec<u64> = rows.iter().filter_map(|r| r.fuel[i]).collect();
    if !used.is_empty() {
        let mut pct = TeamFuel::default();
        pct.set_turn_percentiles(replay, i);
        t.fuel = Some(FuelTotals {
            p50: pct.turn_p50,
            p90: pct.turn_p90,
            p99: pct.turn_p99,
            max: used.iter().copied().max().unwrap_or(0),
            out_of_fuel_turns: rows.iter().filter(|r| r.out_of_fuel[i]).count() as u64,
        });
    }
    t
}

impl Report {
    /// Retell the report from `side`'s robot: it becomes `me`, the other `opponent`, and every pair puts
    /// `me` first.
    fn tell_from(&mut self, side: Side) {
        self.perspective = Some(side);
        self.labels = ["me", "opponent"];
        self.winner = match (self.winner, side) {
            ("a", Side::A) | ("b", Side::B) => "me",
            ("a", Side::B) | ("b", Side::A) => "opponent",
            (other, _) => other,
        };
        if side == Side::B {
            self.bots.swap(0, 1);
            self.hp.swap(0, 1);
            self.robots.swap(0, 1);
            for t in &mut self.turns {
                t.actions.swap(0, 1);
                t.outcomes.swap(0, 1);
                t.damage.swap(0, 1);
                t.pos.swap(0, 1);
                t.hp.swap(0, 1);
                t.energy.swap(0, 1);
                t.reboot.swap(0, 1);
                t.fuel.swap(0, 1);
                t.out_of_fuel.swap(0, 1);
                t.fault.swap(0, 1);
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::super::report_text;
    use super::*;
    use ibc_runner::{run_match, BotSpec, MatchConfig};
    use the_game::abi::{A_ATTACK, A_FORWARD, A_IDLE, O_KO, O_LANDED};
    use the_game::Ruleset;

    /// Steps forward until adjacent, then attacks.
    const BRAWLER: &str = r#"(module
  (import "ibc" "end_turn" (func $end_turn))
  (import "ibc" "state" (func $state (param i32 i32) (result i32)))
  (import "ibc" "act" (func $act (param i32) (result i32)))
  (memory (export "memory") 1)
  (func (export "_start") (local $d i32)
    (loop $l
      (drop (call $state (i32.const 0) (i32.const 64)))
      (local.set $d (i32.sub (i32.load (i32.const 8)) (i32.load (i32.const 32))))
      (drop (call $act (select (i32.const 1) (i32.const 6)
        (i32.eq (i32.mul (local.get $d) (local.get $d)) (i32.const 1)))))
      (call $end_turn)
      (br $l))))"#;

    const IDLE: &str = r#"(module
  (import "ibc" "end_turn" (func $end_turn))
  (memory (export "memory") 1)
  (func (export "_start") (loop $l (call $end_turn) (br $l))))"#;

    fn replay() -> Replay {
        let bot = |name: &str, wat: &str| BotSpec::new(name, wat::parse_str(wat).unwrap());
        run_match::<Match>(MatchConfig {
            rules: Ruleset::builtin(),
            scenario: String::new(),
            seed: 5,
            bots: [bot("brawler", BRAWLER), bot("idle", IDLE)],
            log_limit: 1 << 16,
            max_ticks: None,
            frames: false,
        })
        .unwrap()
        .replay
    }

    #[test]
    fn every_turn_matches_the_engine() {
        let replay = replay();
        let r = build(&replay, None, None).unwrap();
        let m: Match = replay.simulate(|_: &Match| {}).unwrap();
        assert_eq!(r.turns.len(), m.log().len());
        assert_eq!(r.played as usize, replay.ticks.len());
        for (row, t) in r.turns.iter().zip(m.log()) {
            assert_eq!(
                (row.actions, row.outcomes, row.damage, row.pos),
                (t.actions, t.outcomes, t.damage, t.to)
            );
            assert!(row.fuel.iter().all(Option::is_some), "turn {}", row.turn);
        }
        assert_eq!(r.turns[0].actions, [A_FORWARD, A_IDLE]);
        let last = r.turns.last().unwrap();
        assert_eq!((last.hp[1], last.outcomes[1] & O_KO), (0, O_KO));
        assert_eq!((r.winner, r.end.as_str(), r.hp), ("a", "ko", [r.hp[0], 0]));
        let [a, b] = &r.robots;
        assert_eq!(a.actions.iter().sum::<u32>(), r.played);
        assert_eq!(b.actions[A_IDLE as usize], r.played);
        assert_eq!(a.damage_dealt, b.damage_taken);
        assert_eq!(b.damage_taken, Ruleset::builtin().game.max_hp);
        let landed = O_LANDED.trailing_zeros() as usize;
        assert_eq!(
            a.outcomes[landed] as usize,
            r.turns
                .iter()
                .filter(|t| t.outcomes[0] & O_LANDED != 0)
                .count()
        );
        assert!(a.actions[A_ATTACK as usize] >= a.outcomes[landed]);
        let fuel = a.fuel.as_ref().unwrap();
        assert!(fuel.p50 <= fuel.p99 && fuel.p99 <= fuel.max && fuel.out_of_fuel_turns == 0);
        assert_eq!((a.faults, b.faults), (0, 0));
    }

    #[test]
    fn a_perspective_puts_its_robot_first() {
        let replay = replay();
        let whole = build(&replay, None, None).unwrap();
        let b = build(&replay, None, Some(Side::B)).unwrap();
        assert_eq!((b.labels, b.winner), (["me", "opponent"], "opponent"));
        assert_eq!(b.bots, ["idle", "brawler"]);
        assert_eq!(b.robots[0], whole.robots[1]);
        for (x, y) in whole.turns.iter().zip(&b.turns) {
            assert_eq!(y.actions, [x.actions[1], x.actions[0]]);
            assert_eq!(y.hp, [x.hp[1], x.hp[0]]);
            assert_eq!(y.fuel, [x.fuel[1], x.fuel[0]]);
        }
        let a = build(&replay, None, Some(Side::A)).unwrap();
        assert_eq!(
            (a.winner, &a.turns, &a.robots),
            ("me", &whole.turns, &whole.robots)
        );
    }

    #[test]
    fn a_range_keeps_its_turns_and_the_whole_totals() {
        let replay = replay();
        let whole = build(&replay, None, None).unwrap();
        let part = build(&replay, Some(2..=4), None).unwrap();
        assert_eq!(
            part.turns.iter().map(|t| t.turn).collect::<Vec<_>>(),
            [2, 3, 4]
        );
        assert_eq!(part.turns[..], whole.turns[2..=4]);
        assert_eq!(part.robots, whole.robots);
        let none = build(&replay, Some(10_000..=10_001), None).unwrap();
        assert!(report_text::text(&none).contains("(no turns in the range asked for)"));
    }

    #[test]
    fn text_and_json_say_the_same() {
        let r = build(&replay(), None, None).unwrap();
        let text = report_text::text(&r);
        assert!(
            text.contains(&format!("a (brawler) wins by KO on turn {}", r.played - 1)),
            "{text}"
        );
        assert!(
            text.lines()
                .any(|l| l.starts_with("0 ") && l.contains("forward") && l.contains("moved")),
            "{text}"
        );
        let json = report_text::json(&r);
        assert_eq!(json["turns"].as_array().unwrap().len(), r.turns.len());
        assert_eq!(json["winner"], "a");
        assert_eq!(json["end"], "ko");
        assert_eq!(
            json["turns"][0]["actions"],
            serde_json::json!(["forward", "idle"])
        );
        assert_eq!(
            json["turns"][0]["outcomes"][0],
            serde_json::json!(["moved"])
        );
        assert_eq!(json["robots"][1]["actions"]["idle"], r.played);
        assert_eq!(
            json["robots"][0]["fuel"]["p99"],
            r.robots[0].fuel.as_ref().unwrap().p99
        );
    }

    #[test]
    fn turn_ranges() {
        assert_eq!(parse_turns("3..7"), Ok(3..=7));
        assert_eq!(parse_turns("3.."), Ok(3..=u32::MAX));
        assert_eq!(parse_turns("..7"), Ok(0..=7));
        assert_eq!(parse_turns("5"), Ok(5..=5));
        for bad in ["", "x", "7..3", "-1..2", "1..2..3"] {
            assert!(parse_turns(bad).is_err(), "{bad:?}");
        }
    }

    #[test]
    fn outcome_and_action_names() {
        assert_eq!(outcome_names(0), Vec::<&str>::new());
        assert_eq!(outcome_names(O_LANDED | O_KO), ["landed", "ko"]);
        assert_eq!(
            (action_name(A_ATTACK), action_name(-1), action_name(99)),
            ("attack", "?", "?")
        );
    }
}

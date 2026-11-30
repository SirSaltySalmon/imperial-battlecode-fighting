//! Golden determinism: `cargo xtask golden record | verify [--native] [--wasm] [--bin <ibc>]`.
//!
//! `fixtures/golden/cases.json` lists the cases (bot pair and seed, one line each); it is the only file
//! edited by hand. `record` plays them and writes what happened; `verify` plays them again and reports the
//! first turn at which anything differs.
//!
//! - native (`native.json`, `native/*.hashes`): the engine driven by the reference bots linked as Rust
//!   (`ibc-sim`), no Wasmtime. Seconds to build and run.
//! - wasm (`wasm.json`, `wasm/*.hashes`): `ibc run` with the pinned bot modules in `fixtures/bots`,
//!   compared down to the SHA-256 of the replay file. Every wasm run is also played natively in this
//!   process and must reach the same state hash on every turn: that is the determinism check between the
//!   two ways of running a bot.
//!
//! `record` also rewrites `fixtures/sample.ibcr` (the replay of the case `cases.json` names as `sample`) and
//! the pinned modules `fixtures/bots/*.wasm`. A ruleset or mechanics change legitimately changes the
//! goldens: run `record`, commit `fixtures/`, and the PR diff shows the new hashes. See docs/release.md.

mod native;
mod wasm;

use crate::util::{self, Args, Result};
use serde::{Deserialize, Serialize};
use std::path::{Path, PathBuf};

pub fn dir() -> PathBuf {
    util::root().join("fixtures/golden")
}

/// One case of `cases.json`: robot 0 played by bot `a`, robot 1 by bot `b` (reference bots, directories
/// under `bots/`), with this seed.
#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
pub struct Case {
    pub a: String,
    pub b: String,
    pub seed: u64,
}

impl Case {
    /// `<a>-<b>-s<seed>`: the name of its hash files and output directories.
    pub fn name(&self) -> String {
        format!("{}-{}-s{}", self.a, self.b, self.seed)
    }
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Cases {
    /// The case whose wasm replay `record` copies to `fixtures/sample.ibcr`.
    pub sample: String,
    pub cases: Vec<Case>,
}

/// What a match ended with.
#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
pub struct Outcome {
    pub winner: Option<i32>,
    /// Each robot's HP at the end.
    pub score: [i32; 2],
    pub turns: u32,
    pub final_state_hash: String,
}

/// A case together with its recorded outcome, as stored in `native.json` / `wasm.json`.
#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
pub struct Recorded {
    pub name: String,
    #[serde(flatten)]
    pub case: Case,
    #[serde(flatten)]
    pub outcome: Outcome,
    /// Wasm cases only: SHA-256 of the bytes of `replay.ibcr`.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub replay_sha256: Option<String>,
}

/// (turn, state hash after that many turns), in turn order.
pub type TurnHashes = Vec<(u32, u64)>;

/// What one run of a case produced.
pub struct Observed {
    pub outcome: Outcome,
    pub hashes: TurnHashes,
}

pub fn load_cases() -> Result<Cases> {
    let path = dir().join("cases.json");
    let cases: Cases = serde_json::from_str(&util::read_text(&path)?)
        .map_err(|e| format!("{}: {e}", util::rel(&path)))?;
    check_cases(&cases)?;
    Ok(cases)
}

fn check_cases(cases: &Cases) -> Result<()> {
    if cases.cases.is_empty() {
        return Err("cases.json: no cases".to_string());
    }
    for (i, c) in cases.cases.iter().enumerate() {
        for bot in [&c.a, &c.b] {
            if !ibc_sim::BOTS.contains(&bot.as_str()) {
                return Err(format!(
                    "cases.json: unknown bot {bot:?} (the simulator knows {})",
                    ibc_sim::BOTS.join(", ")
                ));
            }
        }
        if cases.cases[..i].contains(c) {
            return Err(format!("cases.json: case {} is listed twice", c.name()));
        }
    }
    if !cases.cases.iter().any(|c| c.name() == cases.sample) {
        return Err(format!(
            "cases.json: sample {:?} is not one of the cases",
            cases.sample
        ));
    }
    Ok(())
}

pub fn hashes_to_text(hashes: &TurnHashes) -> String {
    hashes
        .iter()
        .map(|(turn, hash)| format!("{turn} {hash:016x}\n"))
        .collect()
}

pub fn hashes_from_text(text: &str, what: &str) -> Result<TurnHashes> {
    text.lines()
        .filter(|l| !l.trim().is_empty())
        .map(|line| {
            let (turn, hash) = line
                .trim()
                .split_once(' ')
                .ok_or_else(|| format!("{what}: bad line {line:?}"))?;
            let turn = turn
                .parse()
                .map_err(|_| format!("{what}: bad turn in {line:?}"))?;
            Ok((
                turn,
                ibc_replay::parse_hash_hex(hash).map_err(|e| format!("{what}: {e}"))?,
            ))
        })
        .collect()
}

pub fn read_hashes(path: &Path) -> Result<TurnHashes> {
    hashes_from_text(&util::read_text(path)?, &util::rel(path))
}

pub fn write_json<T: Serialize>(path: &Path, value: &T) -> Result<()> {
    let mut text = serde_json::to_string_pretty(value).map_err(|e| e.to_string())?;
    text.push('\n');
    util::write(path, text.as_bytes())
}

pub fn read_json<T: for<'de> Deserialize<'de>>(path: &Path) -> Result<T> {
    let text = std::fs::read_to_string(path).map_err(|e| {
        format!(
            "{}: {e}. Record the goldens first: cargo xtask golden record",
            util::rel(path)
        )
    })?;
    serde_json::from_str(&text).map_err(|e| format!("{}: {e}", util::rel(path)))
}

/// Remove `*.hashes` files in `dir` that no case owns.
pub fn prune_hashes(dir: &Path, keep: &[Case]) -> Result<()> {
    let Ok(entries) = std::fs::read_dir(dir) else {
        return Ok(());
    };
    for entry in entries {
        let path = entry.map_err(|e| e.to_string())?.path();
        let stale = path.extension().is_some_and(|x| x == "hashes")
            && !keep.iter().any(|c| {
                path.file_stem()
                    .is_some_and(|s| s.to_string_lossy() == c.name())
            });
        if stale {
            std::fs::remove_file(&path).map_err(|e| format!("{}: {e}", path.display()))?;
        }
    }
    Ok(())
}

/// Error unless a recording lists exactly the cases of `cases.json`, in order.
pub fn same_cases(recorded: &[Recorded], cases: &[Case], file: &str) -> Result<()> {
    let listed: Vec<&Case> = recorded.iter().map(|r| &r.case).collect();
    if listed == cases.iter().collect::<Vec<_>>() {
        Ok(())
    } else {
        Err(format!(
            "fixtures/golden/cases.json and {file} list different cases. Record the goldens: cargo xtask golden record"
        ))
    }
}

/// Where the hashes first differ: one line, or `None` when every compared turn matches. Turns are compared
/// by number, so a run that has no initial state (a replay starts after turn 1) compares from turn 1.
fn first_divergence(expected: &TurnHashes, got: &TurnHashes) -> Option<String> {
    let skip =
        |h: &TurnHashes, from: u32| h.iter().position(|(t, _)| *t >= from).unwrap_or(h.len());
    let start = expected.first().max(got.first()).map_or(0, |(t, _)| *t);
    let (e, g) = (&expected[skip(expected, start)..], &got[skip(got, start)..]);
    if let Some(i) = e.iter().zip(g).position(|(x, y)| x != y) {
        let ((turn, want), (got_turn, have)) = (e[i], g[i]);
        return Some(if turn != got_turn {
            format!("turn numbering differs: expected turn {turn}, got turn {got_turn}")
        } else if turn == 0 {
            format!(
                "the INITIAL state differs (turn 0: expected {want:016x}, got {have:016x}): the ruleset or the start setup changed"
            )
        } else if i == 0 {
            format!(
                "state differs at turn {turn}, the first one compared (expected {want:016x}, got {have:016x})"
            )
        } else {
            format!(
                "state diverged at turn {turn}: expected {want:016x}, got {have:016x} (identical through turn {})",
                e[i - 1].0
            )
        });
    }
    (e.len() != g.len()).then(|| {
        let through = e[..e.len().min(g.len())]
            .last()
            .map_or("no turn".to_string(), |(t, _)| format!("turn {t}"));
        format!(
            "state identical through {through}, but one side has {} hashed turns and the other {}",
            e.len(),
            g.len()
        )
    })
}

/// Every difference between an expected and an observed run: where the per-turn hashes first differ, then
/// the outcome fields. Empty means identical.
pub fn compare_state(
    expected: &Outcome,
    expected_hashes: &TurnHashes,
    got: &Observed,
) -> Vec<String> {
    let mut out: Vec<String> = first_divergence(expected_hashes, &got.hashes)
        .into_iter()
        .collect();
    let (e, g) = (expected, &got.outcome);
    if e.turns != g.turns {
        out.push(format!("turns: expected {}, got {}", e.turns, g.turns));
    }
    if e.score != g.score {
        out.push(format!(
            "score (HP): expected {}-{}, got {}-{}",
            e.score[0], e.score[1], g.score[0], g.score[1]
        ));
    }
    if e.winner != g.winner {
        out.push(format!(
            "winner: expected {:?}, got {:?}",
            e.winner, g.winner
        ));
    }
    if e.final_state_hash != g.final_state_hash {
        out.push(format!(
            "final state hash: expected {}, got {}",
            e.final_state_hash, g.final_state_hash
        ));
    }
    out
}

/// Collects the result of a verify run and prints it case by case.
#[derive(Default)]
pub struct Report {
    pub checked: usize,
    pub failed: usize,
    /// Problems that are not about one case (patch identity, case list, pinned modules, sample).
    pub general: Vec<String>,
}

impl Report {
    pub fn case(&mut self, kind: &str, case: &Case, outcome: &Outcome, problems: &[String]) {
        self.checked += 1;
        let what = format!(
            "{kind} {} ({} vs {}, seed {})",
            case.name(),
            case.a,
            case.b,
            case.seed
        );
        if problems.is_empty() {
            println!(
                "ok    {what}: {} turns, HP {}-{}, final hash {}",
                outcome.turns, outcome.score[0], outcome.score[1], outcome.final_state_hash
            );
        } else {
            self.failed += 1;
            println!("FAIL  {what}");
            for p in problems {
                println!("        {p}");
            }
        }
    }

    pub fn problem(&mut self, message: String) {
        println!("FAIL  {message}");
        self.general.push(message);
    }

    pub fn ok(&self) -> bool {
        self.failed == 0 && self.general.is_empty()
    }
}

const USAGE: &str = "usage: cargo xtask golden record|verify [--native] [--wasm] [--bin <ibc>]
  record       play every case and rewrite fixtures/golden, fixtures/bots and fixtures/sample.ibcr
  verify       play every case and report the first turn that differs from fixtures/golden
  --native     only the native path (engine + reference bots as Rust, no Wasmtime)
  --wasm       only the wasm path (`ibc run`; every run is also played natively and must agree)
  --bin <ibc>  the ibc to run (default: $IBC_BIN, else a release build of this checkout)";

fn verify(cases: &Cases, native: bool, wasm: Option<&Path>) -> Result<()> {
    let mut report = Report::default();
    if native {
        native::verify(&cases.cases, &mut report)?;
    }
    if let Some(ibc) = wasm {
        wasm::verify(ibc, cases, &mut report)?;
    }
    if report.ok() {
        println!("golden verify OK: {} checks", report.checked);
        return Ok(());
    }
    Err(format!(
        "golden verify FAILED: {} of {} checks differ{}.\n  \
         Changed the rules, the mechanics, the bots, the toolchain or Wasmtime on purpose? Then this is expected:\n    \
         cargo xtask golden record     # then commit fixtures/ and say so in the PR\n  \
         Did not? Then behaviour changed by accident, or the same match no longer gives the same\n  \
         result (a determinism bug). Find the cause; do not re-record.",
        report.failed,
        report.checked,
        if report.general.is_empty() {
            String::new()
        } else {
            format!(", plus {} general problem(s)", report.general.len())
        }
    ))
}

/// `cargo xtask golden ...`
pub fn main(args: &[String]) -> Result<()> {
    let mut args = Args::new(args);
    let (only_native, only_wasm) = (args.switch("--native"), args.switch("--wasm"));
    let bin = args.value("--bin")?;
    let (do_native, do_wasm) = (only_native || !only_wasm, only_wasm || !only_native);
    let rest = args.rest().map_err(|e| format!("{e}\n{USAGE}"))?;
    let record = match rest.iter().map(String::as_str).collect::<Vec<_>>()[..] {
        ["record"] => true,
        ["verify"] => false,
        _ => return Err(USAGE.to_string()),
    };
    if bin.is_some() && !do_wasm {
        return Err("--bin only applies to the wasm path; drop --native".to_string());
    }
    let cases = load_cases()?;
    let ibc = match do_wasm {
        true => Some(wasm::find_ibc(bin.as_deref())?),
        false => None,
    };
    if !record {
        return verify(&cases, do_native, ibc.as_deref());
    }
    // Wasm first: it checks every case against a native run before it writes anything, so a determinism
    // bug stops the record before either recording is touched.
    if let Some(ibc) = &ibc {
        wasm::record(ibc, &cases)?;
    }
    if do_native {
        native::record(&cases.cases)?;
    }
    println!("goldens recorded. Review `git diff --stat fixtures` and commit it.");
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    fn outcome(turns: u32, hash: u64) -> Outcome {
        Outcome {
            winner: Some(0),
            score: [70, 0],
            turns,
            final_state_hash: format!("{hash:016x}"),
        }
    }

    /// A run with hashes for turns `from..`.
    fn run(from: u32, hashes: &[u64]) -> Observed {
        let list: TurnHashes = hashes
            .iter()
            .enumerate()
            .map(|(i, h)| (from + i as u32, *h))
            .collect();
        Observed {
            outcome: outcome(list.last().unwrap().0, *hashes.last().unwrap()),
            hashes: list,
        }
    }

    fn diff(expected: &Observed, got: &Observed) -> Vec<String> {
        compare_state(&expected.outcome, &expected.hashes, got)
    }

    #[test]
    fn identical_runs_have_no_differences() {
        let a = run(0, &[1, 2, 3]);
        assert!(diff(&a, &run(0, &[1, 2, 3])).is_empty());
    }

    #[test]
    fn the_first_diverging_turn_is_named() {
        let d = diff(&run(0, &[1, 2, 3, 4]), &run(0, &[1, 2, 9, 8]));
        assert!(d[0].starts_with("state diverged at turn 2:"), "{d:?}");
        assert!(d[0].contains("identical through turn 1"));
        assert!(d.iter().any(|l| l.starts_with("final state hash")));
    }

    #[test]
    fn a_different_initial_state_and_a_different_length_are_told_apart() {
        let a = run(0, &[1, 2, 3]);
        assert!(diff(&a, &run(0, &[7, 2, 3]))[0].contains("INITIAL state"));
        let d = diff(&a, &run(0, &[1, 2, 3, 4]));
        assert!(
            d[0].starts_with("state identical through turn 2, but"),
            "{d:?}"
        );
        assert!(d.iter().any(|l| l == "turns: expected 2, got 3"));
    }

    #[test]
    fn a_native_run_and_a_replay_are_compared_from_turn_one() {
        // Native runs hash the initial state too; a replay starts after the first turn.
        let native = run(0, &[5, 10, 20]);
        assert!(diff(&native, &run(1, &[10, 20])).is_empty());
        let d = diff(&native, &run(1, &[11, 20]));
        assert!(
            d[0].starts_with("state differs at turn 1, the first one compared"),
            "{d:?}"
        );
    }

    #[test]
    fn turn_hashes_round_trip_as_text() {
        let hashes: TurnHashes = vec![(0, 0xdead_beef), (1, u64::MAX)];
        let text = hashes_to_text(&hashes);
        assert_eq!(text, "0 00000000deadbeef\n1 ffffffffffffffff\n");
        assert_eq!(hashes_from_text(&text, "t").unwrap(), hashes);
        assert!(hashes_from_text("nonsense\n", "t").is_err());
    }

    #[test]
    fn cases_are_checked_and_named() {
        let case = |a: &str, b: &str, seed| Case {
            a: a.into(),
            b: b.into(),
            seed,
        };
        let ok = Cases {
            sample: "random-idle-s3".into(),
            cases: vec![case("random", "idle", 3), case("idle", "idle", 1)],
        };
        assert!(check_cases(&ok).is_ok());
        let unknown = Cases {
            cases: vec![case("random", "idle", 3), case("nobody", "idle", 1)],
            ..ok
        };
        assert!(check_cases(&unknown).unwrap_err().contains("unknown bot"));
        let twice = Cases {
            sample: "random-idle-s3".into(),
            cases: vec![case("random", "idle", 3), case("random", "idle", 3)],
        };
        assert!(check_cases(&twice).unwrap_err().contains("twice"));
        let no_sample = Cases {
            sample: "x".into(),
            cases: vec![case("random", "idle", 3)],
        };
        assert!(check_cases(&no_sample).unwrap_err().contains("sample"));
    }

    #[test]
    fn the_committed_case_list_is_valid() {
        load_cases().unwrap();
    }

    #[test]
    fn recorded_cases_are_flat_json() {
        let rec = Recorded {
            name: "x-y-s1".into(),
            case: Case {
                a: "x".into(),
                b: "y".into(),
                seed: 1,
            },
            outcome: outcome(5, 1),
            replay_sha256: None,
        };
        let json = serde_json::to_value(&rec).unwrap();
        assert_eq!(json["name"], "x-y-s1");
        assert_eq!(json["turns"], 5);
        assert!(json.get("replay_sha256").is_none());
        assert_eq!(serde_json::from_value::<Recorded>(json).unwrap(), rec);
    }
}

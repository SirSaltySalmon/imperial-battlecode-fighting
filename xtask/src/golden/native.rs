//! Native goldens: the engine driven by the reference bots linked as Rust (`ibc-sim`), in this process.

use super::{compare_state, Case, Observed, Outcome, Recorded, Report, TurnHashes};
use crate::util::Result;
use ibc_game::Game;
use serde::{Deserialize, Serialize};
use std::path::PathBuf;

type TheGame = the_game::Entry;

/// The part of the patch identity that the native path depends on (no Wasmtime).
#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
struct NativePatch {
    engine: String,
    ruleset_hash: String,
    abi: u32,
}

#[derive(Serialize, Deserialize)]
struct NativeGolden {
    patch: NativePatch,
    cases: Vec<Recorded>,
}

fn current_patch() -> NativePatch {
    NativePatch {
        engine: TheGame::ENGINE_VERSION.to_string(),
        ruleset_hash: ibc_replay::hash_hex(the_game::Ruleset::builtin().hash()),
        abi: TheGame::ABI_VERSION,
    }
}

/// Play a case natively. The hashes start at turn 0, the state before the first turn.
pub fn play(case: &Case) -> Result<Observed> {
    let names = [case.a.as_str(), case.b.as_str()];
    for name in names {
        if !ibc_sim::BOTS.contains(&name) {
            return Err(format!("case {}: unknown bot {name:?}", case.name()));
        }
    }
    let mut hashes = TurnHashes::new();
    let r = ibc_sim::run_custom(
        the_game::Ruleset::builtin(),
        case.seed,
        |robot| ibc_sim::make_bot(names[robot]).expect("names are checked above"),
        |m| hashes.push((m.turn(), m.state_hashes().combined())),
    );
    let outcome = Outcome {
        winner: r.winner,
        score: r.hp,
        turns: r.turns,
        final_state_hash: ibc_replay::hash_hex(r.final_hash),
    };
    Ok(Observed { outcome, hashes })
}

fn hashes_path(case: &Case) -> PathBuf {
    super::dir()
        .join("native")
        .join(format!("{}.hashes", case.name()))
}

pub fn record(cases: &[Case]) -> Result<()> {
    let mut recorded = Vec::new();
    for case in cases {
        let run = play(case)?;
        crate::util::write(
            &hashes_path(case),
            super::hashes_to_text(&run.hashes).as_bytes(),
        )?;
        println!(
            "recorded native {}: {} turns, final hash {}",
            case.name(),
            run.outcome.turns,
            run.outcome.final_state_hash
        );
        recorded.push(Recorded {
            name: case.name(),
            case: case.clone(),
            outcome: run.outcome,
            replay_sha256: None,
        });
    }
    super::prune_hashes(&super::dir().join("native"), cases)?;
    super::write_json(
        &super::dir().join("native.json"),
        &NativeGolden {
            patch: current_patch(),
            cases: recorded,
        },
    )
}

pub fn verify(cases: &[Case], report: &mut Report) -> Result<()> {
    let golden: NativeGolden = super::read_json(&super::dir().join("native.json"))?;
    let now = current_patch();
    if golden.patch != now {
        let (was, is) = (&golden.patch, &now);
        let changed: Vec<String> = [
            ("ruleset hash", &was.ruleset_hash, &is.ruleset_hash),
            ("engine", &was.engine, &is.engine),
        ]
        .into_iter()
        .filter(|(_, a, b)| a != b)
        .map(|(name, a, b)| format!("{name} {a} -> {b}"))
        .chain((was.abi != is.abi).then(|| format!("abi {} -> {}", was.abi, is.abi)))
        .collect();
        report.problem(format!(
            "native goldens were recorded for another patch (recorded -> this checkout): {}",
            changed.join("; ")
        ));
    }
    if let Err(e) = super::same_cases(&golden.cases, cases, "native.json") {
        report.problem(e);
        return Ok(());
    }
    for rec in &golden.cases {
        let expected_hashes = super::read_hashes(&hashes_path(&rec.case))?;
        let run = play(&rec.case)?;
        let problems = compare_state(&rec.outcome, &expected_hashes, &run);
        report.case("native", &rec.case, &run.outcome, &problems);
    }
    Ok(())
}

//! Wasm goldens: the same cases through `ibc run` (Wasmtime, fuel metering, the replay writer).
//!
//! The pinned modules in `fixtures/bots` make the inputs byte-identical on every machine, so the SHA-256 of
//! the replay file must be too: that is the cross-platform determinism proof. Every run is also played
//! natively (`native::play`) and must reach the same state hash on every turn. A last pass builds the
//! reference bots from source with `ibc build` and requires the same state hashes, which catches SDK, bot
//! and toolchain changes that alter behaviour.

use super::{compare_state, native, Case, Cases, Observed, Outcome, Recorded, Report};
use crate::patch_id::{self, PatchId};
use crate::util::{self, Result};
use serde::{Deserialize, Serialize};
use std::collections::{BTreeMap, BTreeSet};
use std::path::{Path, PathBuf};
use std::process::Command;

/// Bots pinned whatever the cases use: the tests of `apps/cli` read `fixtures/bots/idle.wasm`.
const ALWAYS_PINNED: &[&str] = &["idle"];

#[derive(Serialize, Deserialize)]
struct WasmGolden {
    patch: PatchId,
    /// SHA-256 of each pinned module in `fixtures/bots`.
    bots: BTreeMap<String, String>,
    cases: Vec<Recorded>,
}

/// The `ibc` binary under test: `--bin`, else `$IBC_BIN`, else a release build of this checkout. It must
/// have been built from sources with this checkout's patch identity.
pub fn find_ibc(flag: Option<&str>) -> Result<PathBuf> {
    let given = flag.map(PathBuf::from).or_else(|| {
        std::env::var_os("IBC_BIN")
            .filter(|v| !v.is_empty())
            .map(PathBuf::from)
    });
    let bin = match given {
        // Absolute: the binary is started from the repository root, not from the caller's directory.
        Some(bin) => std::path::absolute(&bin).map_err(|e| format!("{}: {e}", bin.display()))?,
        None => {
            util::run(util::cargo().args(["build", "--release", "-p", "ibc-cli"]))?;
            util::target_dir()
                .join("release")
                .join(util::exe_name("ibc", cfg!(windows)))
        }
    };
    if !bin.is_file() {
        return Err(format!("{}: no such file", bin.display()));
    }
    let id = patch_id::check_binary(&bin)?;
    println!("ibc under test: {} ({})", bin.display(), id.one_line());
    Ok(bin)
}

fn pinned_bot(bot: &str) -> PathBuf {
    util::root().join(format!("fixtures/bots/{bot}.wasm"))
}

fn hashes_path(case: &Case) -> PathBuf {
    super::dir()
        .join("wasm")
        .join(format!("{}.hashes", case.name()))
}

fn bots_of(cases: &[Case]) -> BTreeSet<String> {
    cases
        .iter()
        .flat_map(|c| [c.a.clone(), c.b.clone()])
        .chain(ALWAYS_PINNED.iter().map(|b| b.to_string()))
        .collect()
}

/// `ibc build bots/<bot>`: the module path and its SHA-256.
fn build_bot(ibc: &Path, bot: &str) -> Result<(PathBuf, String)> {
    let out = util::capture(
        Command::new(ibc)
            .current_dir(util::root())
            .arg("build")
            .arg(format!("bots/{bot}")),
    )?;
    let line = out
        .lines()
        .next()
        .ok_or_else(|| format!("`ibc build bots/{bot}` printed nothing"))?;
    let path = util::root().join(line.trim());
    let sha = ibc_replay::sha256_hex(&util::read(&path)?);
    Ok((path, sha))
}

fn build_bots(ibc: &Path, bots: &BTreeSet<String>) -> Result<BTreeMap<String, (PathBuf, String)>> {
    bots.iter()
        .map(|bot| Ok((bot.clone(), build_bot(ibc, bot)?)))
        .collect()
}

struct WasmRun {
    observed: Observed,
    replay: PathBuf,
    replay_sha256: String,
    /// Problems with the artifacts themselves, independent of any golden.
    self_check: Vec<String>,
}

/// Run one case through `ibc run` and read the result back from the replay it wrote.
fn play(ibc: &Path, case: &Case, bots: [&Path; 2], pass: &str) -> Result<WasmRun> {
    let out_dir = util::root().join("out/golden").join(pass).join(case.name());
    // A stale replay must never be mistaken for the result of this run.
    if out_dir.exists() {
        std::fs::remove_dir_all(&out_dir).map_err(|e| format!("{}: {e}", out_dir.display()))?;
    }
    let mut cmd = Command::new(ibc);
    cmd.current_dir(util::root())
        .arg("run")
        .args(bots)
        .arg("--seed")
        .arg(case.seed.to_string())
        .arg("-o")
        .arg(&out_dir);
    util::capture(&mut cmd).map_err(|e| format!("case {}: {e}", case.name()))?;

    let replay_path = out_dir.join("replay.ibcr");
    let bytes = util::read(&replay_path)?;
    let replay_sha256 = ibc_replay::sha256_hex(&bytes);
    let replay = ibc_replay::Replay::decode(&bytes)
        .map_err(|e| format!("case {}: the replay does not decode: {e}", case.name()))?;
    let hashes = replay
        .ticks
        .iter()
        .enumerate()
        .map(|(i, t)| (i as u32 + 1, t.state_hash()))
        .collect::<Vec<_>>();
    let result = &replay.header.result;
    let outcome = Outcome {
        winner: result.winner,
        score: result.score,
        turns: result.ticks,
        final_state_hash: hashes
            .last()
            .map_or_else(String::new, |(_, h)| ibc_replay::hash_hex(*h)),
    };

    let mut self_check = Vec::new();
    if !result.finished {
        self_check.push("the match did not finish".to_string());
    }
    if let Err(e) = ibc_replay::verify::<the_game::Entry>(&replay) {
        self_check.push(format!(
            "the engine of this checkout does not reproduce the replay `ibc run` wrote: {e}"
        ));
    }
    let summary: serde_json::Value =
        serde_json::from_slice(&util::read(&out_dir.join("summary.json"))?)
            .map_err(|e| format!("case {}: summary.json: {e}", case.name()))?;
    if summary["replay_sha256"].as_str() != Some(replay_sha256.as_str()) {
        self_check.push(format!(
            "summary.json says replay_sha256 {} but replay.ibcr hashes to {replay_sha256}",
            summary["replay_sha256"]
        ));
    }
    Ok(WasmRun {
        observed: Observed { outcome, hashes },
        replay: replay_path,
        replay_sha256,
        self_check,
    })
}

fn play_pinned(ibc: &Path, case: &Case) -> Result<WasmRun> {
    // Relative paths: nothing about this machine reaches the command line or the replay.
    let a = PathBuf::from(format!("fixtures/bots/{}.wasm", case.a));
    let b = PathBuf::from(format!("fixtures/bots/{}.wasm", case.b));
    play(ibc, case, [&a, &b], "wasm")
}

/// Differences between a wasm run and the same case played natively: empty when they agree.
fn against_native(case: &Case, wasm: &Observed) -> Result<Vec<String>> {
    let native = native::play(case)?;
    Ok(compare_state(&native.outcome, &native.hashes, wasm)
        .into_iter()
        .map(|p| format!("native (expected) and wasm (got) disagree: {p}"))
        .collect())
}

fn same_state(a: &Observed, b: &Observed) -> bool {
    a.outcome == b.outcome && a.hashes == b.hashes
}

/// True if every case ends in the same state with the pinned modules as with freshly built bots. A pinned
/// module that is missing or no longer runs counts as "behaves differently".
fn pinned_still_match(
    ibc: &Path,
    cases: &[Case],
    fresh: &BTreeMap<String, (PathBuf, String)>,
) -> Result<bool> {
    if !fresh.keys().all(|b| pinned_bot(b).is_file()) {
        return Ok(false);
    }
    let pinned_sha = |b: &str| util::read(&pinned_bot(b)).map(|x| ibc_replay::sha256_hex(&x));
    if fresh
        .iter()
        .all(|(b, (_, sha))| pinned_sha(b).as_ref() == Ok(sha))
    {
        return Ok(true);
    }
    for case in cases {
        let pinned = match play_pinned(ibc, case) {
            Ok(run) if run.self_check.is_empty() => run,
            Ok(_) | Err(_) => return Ok(false),
        };
        let fresh_run = play(ibc, case, [&fresh[&case.a].0, &fresh[&case.b].0], "fresh")?;
        if !same_state(&pinned.observed, &fresh_run.observed) {
            return Ok(false);
        }
    }
    Ok(true)
}

/// The modules to pin, by bot: the pinned ones while freshly built bots behave exactly like them (a module
/// may embed host paths, so re-pinning on every record could churn committed binaries for nothing),
/// otherwise the fresh build.
fn modules_to_pin(ibc: &Path, cases: &[Case]) -> Result<BTreeMap<String, Vec<u8>>> {
    let fresh = build_bots(ibc, &bots_of(cases))?;
    let keep = pinned_still_match(ibc, cases, &fresh)?;
    if keep {
        println!("pinned bot modules kept: freshly built bots behave identically in every case");
    } else {
        let names: Vec<&str> = fresh.keys().map(String::as_str).collect();
        println!(
            "pinned bot modules will be rewritten from a fresh build: {}",
            names.join(", ")
        );
    }
    fresh
        .iter()
        .map(|(bot, (path, _))| {
            let from = if keep { pinned_bot(bot) } else { path.clone() };
            Ok((bot.clone(), util::read(&from)?))
        })
        .collect()
}

/// Play a case with the modules `record` staged in `out/golden/bots`. Same file names as the pinned
/// modules, so the replay is the one the pinned modules give.
fn play_staged(ibc: &Path, case: &Case) -> Result<WasmRun> {
    let a = PathBuf::from(format!("out/golden/bots/{}.wasm", case.a));
    let b = PathBuf::from(format!("out/golden/bots/{}.wasm", case.b));
    play(ibc, case, [&a, &b], "wasm")
}

/// Play every case first, and write `fixtures/` only once every one of them passed its checks, so that a
/// failed record leaves the committed goldens as they were.
pub fn record(ibc: &Path, cases: &Cases) -> Result<()> {
    let patch = patch_id::check_binary(ibc)?;
    let modules = modules_to_pin(ibc, &cases.cases)?;
    for (bot, bytes) in &modules {
        util::write(
            &util::root().join(format!("out/golden/bots/{bot}.wasm")),
            bytes,
        )?;
    }
    let mut runs = Vec::new();
    for case in &cases.cases {
        let run = play_staged(ibc, case)?;
        let mut problems = run.self_check.clone();
        problems.extend(against_native(case, &run.observed)?);
        if !problems.is_empty() {
            return Err(format!(
                "case {}: the run is not reproducible (a determinism bug); nothing in fixtures/ was written:\n  {}",
                case.name(),
                problems.join("\n  ")
            ));
        }
        println!(
            "played wasm {}: {} turns, final hash {}, replay sha256 {}, agrees with native",
            case.name(),
            run.observed.outcome.turns,
            run.observed.outcome.final_state_hash,
            run.replay_sha256
        );
        runs.push(run);
    }

    let mut bots = BTreeMap::new();
    for (bot, bytes) in &modules {
        util::write(&pinned_bot(bot), bytes)?;
        bots.insert(bot.clone(), ibc_replay::sha256_hex(bytes));
    }
    let mut recorded = Vec::new();
    for (case, run) in cases.cases.iter().zip(runs) {
        util::write(
            &hashes_path(case),
            super::hashes_to_text(&run.observed.hashes).as_bytes(),
        )?;
        if case.name() == cases.sample {
            util::write(
                &util::root().join("fixtures/sample.ibcr"),
                &util::read(&run.replay)?,
            )?;
            println!("fixtures/sample.ibcr is the replay of {}", case.name());
        }
        recorded.push(Recorded {
            name: case.name(),
            case: case.clone(),
            outcome: run.observed.outcome,
            replay_sha256: Some(run.replay_sha256),
        });
    }
    super::prune_hashes(&super::dir().join("wasm"), &cases.cases)?;
    super::write_json(
        &super::dir().join("wasm.json"),
        &WasmGolden {
            patch,
            bots,
            cases: recorded,
        },
    )?;
    println!("recorded {} wasm cases", cases.cases.len());
    Ok(())
}

/// The checks that are not about one case: patch identity, case list, pinned modules, the sample replay.
/// False if the cases cannot be played against this recording.
fn verify_general(golden: &WasmGolden, cases: &Cases, report: &mut Report) -> Result<bool> {
    let moved = golden.patch.diff(&patch_id::source()?);
    if !moved.is_empty() {
        report.problem(format!(
            "wasm goldens were recorded for another patch (recorded -> this checkout): {}",
            moved.join("; ")
        ));
    }
    if let Err(e) = super::same_cases(&golden.cases, &cases.cases, "wasm.json") {
        report.problem(e);
        return Ok(false);
    }
    for (bot, want) in &golden.bots {
        let have = util::read(&pinned_bot(bot)).map(|b| ibc_replay::sha256_hex(&b));
        if have.as_ref() != Ok(want) {
            report.problem(format!(
                "fixtures/bots/{bot}.wasm is not the module wasm.json pinned (sha256 {want})"
            ));
        }
    }
    let sample = golden.cases.iter().find(|r| r.name == cases.sample);
    let want = sample.and_then(|r| r.replay_sha256.clone());
    let have =
        util::read(&util::root().join("fixtures/sample.ibcr")).map(|b| ibc_replay::sha256_hex(&b));
    if want.is_none() || have.ok() != want {
        report.problem(format!(
            "fixtures/sample.ibcr is not the recorded replay of {}",
            cases.sample
        ));
    }
    Ok(true)
}

pub fn verify(ibc: &Path, cases: &Cases, report: &mut Report) -> Result<()> {
    let golden: WasmGolden = super::read_json(&super::dir().join("wasm.json"))?;
    if !verify_general(&golden, cases, report)? {
        return Ok(());
    }
    let mut passed = BTreeSet::new();
    for rec in &golden.cases {
        let expected_hashes = super::read_hashes(&hashes_path(&rec.case))?;
        let run = play_pinned(ibc, &rec.case)?;
        let mut problems = compare_state(&rec.outcome, &expected_hashes, &run.observed);
        let want_sha = rec.replay_sha256.as_deref().unwrap_or("(none recorded)");
        if problems.is_empty() && want_sha != run.replay_sha256 {
            problems.push(format!(
                "every state hash matches but the replay bytes differ: replay_sha256 expected {want_sha}, got {}. \
                 Something outside the simulation changed (replay format, header fields, fuel accounting)",
                run.replay_sha256
            ));
        }
        problems.extend(run.self_check);
        problems.extend(against_native(&rec.case, &run.observed)?);
        if problems.is_empty() {
            passed.insert(rec.name.clone());
        }
        report.case("wasm", &rec.case, &run.observed.outcome, &problems);
    }
    verify_fresh(ibc, &golden, &passed, report)
}

/// Last pass: reference bots built from source must reach the recorded state hashes. `passed` names the
/// cases the pinned modules passed in this run.
fn verify_fresh(
    ibc: &Path,
    golden: &WasmGolden,
    passed: &BTreeSet<String>,
    report: &mut Report,
) -> Result<()> {
    let fresh = build_bots(ibc, &golden.bots.keys().cloned().collect())?;
    let differs = |bot: &String| golden.bots.get(bot) != fresh.get(bot).map(|(_, sha)| sha);
    if !golden.bots.keys().any(differs) {
        println!("ok    freshly built bots are byte-identical to the pinned modules");
        return Ok(());
    }
    println!("note: freshly built bot modules differ in bytes from the pinned ones; comparing state hashes");
    for rec in &golden.cases {
        if !differs(&rec.case.a) && !differs(&rec.case.b) {
            continue;
        }
        let expected_hashes = super::read_hashes(&hashes_path(&rec.case))?;
        let bots = [
            fresh[&rec.case.a].0.as_path(),
            fresh[&rec.case.b].0.as_path(),
        ];
        let run = play(ibc, &rec.case, bots, "fresh")?;
        let mut problems = compare_state(&rec.outcome, &expected_hashes, &run.observed);
        if !problems.is_empty() && passed.contains(&rec.name) {
            problems.push(
                "the pinned modules still match, so the bots, the SDK or the toolchain changed behaviour"
                    .to_string(),
            );
        }
        problems.extend(run.self_check);
        report.case(
            "wasm, fresh bots",
            &rec.case,
            &run.observed.outcome,
            &problems,
        );
    }
    Ok(())
}

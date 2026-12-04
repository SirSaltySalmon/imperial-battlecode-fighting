//! `cargo xtask release-prep <X.Y.Z>`: everything a release PR changes, from a clean checkout.
//!
//! Sets `version` in the root `Cargo.toml`, refreshes the lockfiles (root and `bots/*/Cargo.lock`, which
//! lock the SDK's path dependency on `ibc-abi`), builds the release `ibc`, re-records the goldens with it,
//! regenerates `docs/generated`, then says what moved in the fixtures and how to open the PR. It never
//! commits or pushes. See docs/release.md, "Release checklist".
//!
//! The goldens and the docs are recorded by a fresh `cargo xtask`, not in this process: this binary was
//! compiled with the old engine version.

use crate::util::{self, Args, Result};
use serde_json::Value;
use std::path::Path;
use std::process::Command;

/// `major.minor.patch`, plain numbers without leading zeros (no pre-release or build suffix).
pub fn parse_version(text: &str) -> Result<[u64; 3]> {
    let bad = || format!("{text:?} is not a version X.Y.Z (three plain numbers)");
    let parts: Vec<&str> = text.split('.').collect();
    if parts.len() != 3 {
        return Err(bad());
    }
    let mut out = [0; 3];
    for (slot, part) in out.iter_mut().zip(&parts) {
        let digits = !part.is_empty() && part.bytes().all(|b| b.is_ascii_digit());
        if !digits || (part.len() > 1 && part.starts_with('0')) {
            return Err(bad());
        }
        *slot = part.parse().map_err(|_| bad())?;
    }
    Ok(out)
}

/// Error unless `new` is a version strictly greater than `old`.
pub fn check_bump(old: &str, new: &str) -> Result<()> {
    if parse_version(new)? > parse_version(old)? {
        Ok(())
    } else {
        Err(format!(
            "{new} is not greater than the current version {old}"
        ))
    }
}

/// The `version = "..."` line of `[workspace.package]`: (byte range of the value, the value).
fn workspace_version(manifest: &str) -> Result<(std::ops::Range<usize>, String)> {
    let mut in_section = false;
    let mut offset = 0;
    for line in manifest.split_inclusive('\n') {
        let trimmed = line.trim();
        if trimmed.starts_with('[') {
            in_section = trimmed == "[workspace.package]";
        } else if in_section && trimmed.starts_with("version") {
            let start = line.find('"').map(|i| i + 1);
            let end = start.and_then(|s| line[s..].find('"').map(|i| s + i));
            if let (Some(s), Some(e)) = (start, end) {
                return Ok((offset + s..offset + e, line[s..e].to_string()));
            }
        }
        offset += line.len();
    }
    Err("Cargo.toml: no `version = \"...\"` in [workspace.package]".to_string())
}

pub fn set_workspace_version(manifest: &str, new: &str) -> Result<String> {
    let (range, _) = workspace_version(manifest)?;
    let mut out = manifest.to_string();
    out.replace_range(range, new);
    Ok(out)
}

/// Remove what a version-only bump is expected to change: the engine version in `patch` and every case's
/// `replay_sha256` (the replay header carries the version).
fn without_version(mut v: Value) -> Value {
    if let Some(patch) = v.get_mut("patch").and_then(Value::as_object_mut) {
        patch.remove("engine");
    }
    if let Some(cases) = v.get_mut("cases").and_then(Value::as_array_mut) {
        for case in cases.iter_mut().filter_map(Value::as_object_mut) {
            case.remove("replay_sha256");
        }
    }
    v
}

/// Paths of the values that differ between two JSON documents, ignoring the version-only fields.
pub fn unexpected_changes(old: &str, new: &str) -> Result<Vec<String>> {
    let parse = |t: &str| serde_json::from_str::<Value>(t).map_err(|e| e.to_string());
    let mut out = Vec::new();
    diff_paths(
        "",
        &without_version(parse(old)?),
        &without_version(parse(new)?),
        &mut out,
    );
    Ok(out)
}

fn diff_paths(path: &str, a: &Value, b: &Value, out: &mut Vec<String>) {
    match (a, b) {
        (Value::Object(x), Value::Object(y)) => {
            let keys: std::collections::BTreeSet<&String> = x.keys().chain(y.keys()).collect();
            for k in keys {
                let at = format!("{path}.{k}");
                match (x.get(k), y.get(k)) {
                    (Some(va), Some(vb)) => diff_paths(&at, va, vb, out),
                    (Some(va), None) => {
                        out.push(format!("{}: {va} removed", at.trim_start_matches('.')))
                    }
                    (None, Some(vb)) => {
                        out.push(format!("{}: {vb} added", at.trim_start_matches('.')))
                    }
                    (None, None) => {}
                }
            }
        }
        (Value::Array(x), Value::Array(y)) if x.len() == y.len() => {
            for (i, (va, vb)) in x.iter().zip(y).enumerate() {
                diff_paths(&format!("{path}[{i}]"), va, vb, out);
            }
        }
        _ if a != b => out.push(format!("{}: {a} -> {b}", path.trim_start_matches('.'))),
        _ => {}
    }
}

fn git(args: &[&str]) -> Result<String> {
    util::capture(Command::new("git").current_dir(util::root()).args(args))
}

/// Error unless no file is modified or untracked (ignored files do not count).
fn check_clean() -> Result<()> {
    let dirty = git(&["status", "--porcelain"])?;
    if dirty.trim().is_empty() {
        Ok(())
    } else {
        Err(format!(
            "the working tree is not clean; commit or discard these first, so the diff is only the release's:\n{dirty}"
        ))
    }
}

/// Windows cannot overwrite a running executable, but it can rename one: move this one aside, once, so
/// cargo can rebuild xtask.exe.
#[cfg(windows)]
fn move_self_aside() -> Result<()> {
    static MOVED: std::sync::Once = std::sync::Once::new();
    let mut result = Ok(());
    MOVED.call_once(|| {
        if let Ok(me) = std::env::current_exe() {
            let aside = me.with_extension("exe.old");
            let _ = std::fs::remove_file(&aside);
            result = std::fs::rename(&me, &aside).map_err(|e| format!("{}: {e}", me.display()));
        }
    });
    result
}

/// Run `cargo xtask <args>` with a freshly built xtask (the one that knows the new version).
fn fresh_xtask(args: &[&str]) -> Result<()> {
    #[cfg(windows)]
    move_self_aside()?;
    util::run(util::cargo().arg("xtask").args(args))
}

/// Bump, refresh the lockfiles, build `ibc`, record the goldens with it and write the docs.
fn prepare(root: &Path, manifest: &str, new: &str) -> Result<()> {
    util::write(
        &root.join("Cargo.toml"),
        set_workspace_version(manifest, new)?.as_bytes(),
    )?;
    util::run(util::cargo().args(["update", "--offline", "--workspace"]))?;
    let mut bots: Vec<_> = std::fs::read_dir(root.join("bots"))
        .map_err(|e| format!("bots: {e}"))?
        .filter_map(|e| e.ok().map(|e| e.path().join("Cargo.lock")))
        .filter(|lock| lock.is_file())
        .collect();
    bots.sort();
    for lock in bots {
        let manifest = lock.with_file_name("Cargo.toml");
        util::run(
            util::cargo()
                .args(["update", "--offline", "--workspace", "--manifest-path"])
                .arg(&manifest),
        )?;
    }
    util::run(util::cargo().args(["build", "--release", "-p", "ibc-cli"]))?;
    let ibc = util::target_dir()
        .join("release")
        .join(util::exe_name("ibc", cfg!(windows)));
    fresh_xtask(&["golden", "record", "--bin", &ibc.to_string_lossy()])?;
    fresh_xtask(&["docs"])
}

/// What the fixtures are compared with: the previous release's tag if this clone has it (so mechanics
/// changes merged since then show up), else `HEAD`.
fn baseline(old: &str) -> String {
    let tag = format!("v{old}");
    match git(&[
        "rev-parse",
        "--verify",
        "--quiet",
        &format!("{tag}^{{commit}}"),
    ]) {
        Ok(_) => tag,
        Err(_) => "HEAD".to_string(),
    }
}

/// What moved in `fixtures/` since `base`: lines for the summary, and whether anything beyond the version
/// moved.
fn fixture_report(base: &str) -> Result<(Vec<String>, bool)> {
    let root = util::root();
    let golden = ["fixtures/golden/native.json", "fixtures/golden/wasm.json"];
    let mut lines = Vec::new();
    for file in golden {
        let Ok(old) = git(&["show", &format!("{base}:{file}")]) else {
            continue; // new since `base`: the file list below names it
        };
        let changes = unexpected_changes(&old, &util::read_text(&root.join(file))?)?;
        lines.extend(changes.iter().map(|c| format!("{file}: {c}")));
    }
    let changed = git(&["diff", "--name-only", "-z", base, "--", "fixtures"])?;
    let untracked = git(&[
        "ls-files",
        "--others",
        "--exclude-standard",
        "-z",
        "--",
        "fixtures",
    ])?;
    for file in changed.split('\0').chain(untracked.split('\0')) {
        let expected =
            golden.contains(&file) && git(&["cat-file", "-e", &format!("{base}:{file}")]).is_ok();
        if !file.is_empty() && !expected && file != "fixtures/sample.ibcr" {
            lines.push(format!("{file} changed"));
        }
    }
    let mechanics = !lines.is_empty();
    Ok((lines, mechanics))
}

/// `cargo xtask release-prep <X.Y.Z>`
pub fn main(args: &[String]) -> Result<()> {
    let rest = Args::new(args).rest()?;
    let [new] = rest.as_slice() else {
        return Err("usage: cargo xtask release-prep <X.Y.Z>".to_string());
    };
    let root = util::root();
    let manifest = util::read_text(&root.join("Cargo.toml"))?;
    let (_, old) = workspace_version(&manifest)?;
    parse_version(&old).map_err(|e| format!("the current version in Cargo.toml: {e}"))?;
    check_bump(&old, new)?;
    check_clean()?;
    prepare(&root, &manifest, new).map_err(|e| {
        format!(
            "{e}\nThe checkout is half-prepared. Fix the cause, discard it \
             (git checkout -- . && git clean -fd fixtures docs/generated) and run release-prep again."
        )
    })?;
    let base = baseline(&old);
    let (lines, mechanics) = fixture_report(&base)?;
    println!("\nrelease-prep: version {old} -> {new}");
    print!("{}", git(&["status", "--short"])?);
    if mechanics {
        println!("\n!!! MECHANICS CHANGED since {base}: the goldens moved beyond the engine version and replay_sha256:");
        for l in &lines {
            println!("!!!   {l}");
        }
        println!("!!! That is a mechanics or balance change. Explain it in the PR, with the league table.");
    } else {
        println!(
            "\nfixtures since {base}: only the engine version and replay_sha256 moved (no mechanics change)."
        );
    }
    println!(
        "\nnext:\n  git switch -c release-{new}\n  git add -A\n  git commit -m \"Release {new}\"\n  git push -u origin release-{new}\n  gh pr create --fill --base main"
    );
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn versions_are_three_plain_numbers() {
        assert_eq!(parse_version("0.2.10").unwrap(), [0, 2, 10]);
        for bad in [
            "0.2",
            "0.2.1.0",
            "v0.2.1",
            "0.02.1",
            "0.2.1-rc1",
            "0..1",
            "a.b.c",
            "",
        ] {
            assert!(parse_version(bad).is_err(), "{bad}");
        }
    }

    #[test]
    fn a_bump_must_go_up() {
        assert!(check_bump("0.2.0", "0.2.1").is_ok());
        assert!(check_bump("0.2.9", "0.10.0").is_ok());
        assert!(check_bump("0.2.0", "0.2.0").is_err());
        assert!(check_bump("0.2.0", "0.1.9").is_err());
    }

    #[test]
    fn only_the_workspace_version_is_replaced() {
        let m = "[package]\nversion = \"9.9.9\"\n\n[workspace.package]\nedition = \"2021\"\nversion = \"0.2.0\"\n\n[x]\nversion = \"1\"\n";
        assert_eq!(workspace_version(m).unwrap().1, "0.2.0");
        let out = set_workspace_version(m, "0.3.0").unwrap();
        assert_eq!(out, m.replace("\"0.2.0\"", "\"0.3.0\""));
        assert!(workspace_version("[package]\nversion = \"1.0.0\"\n").is_err());
    }

    const OLD: &str = r#"{"patch":{"engine":"0.2.0","ruleset_hash":"aa"},
        "cases":[{"name":"x","turns":10,"final_state_hash":"01","replay_sha256":"s1"}]}"#;

    #[test]
    fn a_version_only_bump_moves_nothing_unexpected() {
        let new = OLD.replace("0.2.0", "0.2.1").replace("s1", "s2");
        assert!(unexpected_changes(OLD, &new).unwrap().is_empty());
    }

    #[test]
    fn added_and_removed_fields_are_reported_even_when_null() {
        let new = OLD.replace("\"turns\":10", "\"winner\":null");
        assert_eq!(
            unexpected_changes(OLD, &new).unwrap(),
            ["cases[0].turns: 10 removed", "cases[0].winner: null added"]
        );
    }

    #[test]
    fn state_hashes_turns_and_ruleset_are_reported() {
        let new = OLD
            .replace("\"turns\":10", "\"turns\":11")
            .replace("\"01\"", "\"02\"")
            .replace("\"aa\"", "\"bb\"");
        let got = unexpected_changes(OLD, &new).unwrap();
        assert_eq!(
            got,
            [
                "cases[0].final_state_hash: \"01\" -> \"02\"",
                "cases[0].turns: 10 -> 11",
                "patch.ruleset_hash: \"aa\" -> \"bb\"",
            ]
        );
    }
}

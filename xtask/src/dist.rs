//! `cargo xtask dist --target <triple> [--builder cargo|zigbuild|cross] [--out dist] [--no-build]
//!                   [--viewer DIR | --no-viewer] [--server] [--base-url URL]`
//! `cargo xtask dist sums [dir]`
//! `cargo xtask dist distribution [dir] [--base-url URL]`
//!
//! Builds the release binaries for one target, stripped, and packs the archives `dist_contents` describes
//! into `dist/`: the participant archive `ibc-<version>-<target>.tar.gz` always, the server archive
//! `ibc-server-<version>-<target>.tar.gz` for the Linux targets (or any target with `--server`). Then it
//! rewrites `dist/distribution.json` (`distribution`). Every archive is a `.tar.gz`, Windows included
//! (Windows 10 and later ship `tar.exe`). `sums` writes `SHA256SUMS` over everything in the directory, in
//! the format `sha256sum -c` reads.

use crate::dist_contents::{self, Archive, Sources};
use crate::distribution;
use crate::patch_id;
use crate::util::{self, Args, Result};
use std::path::{Path, PathBuf};
use std::process::Command;

/// The version of `ibc` (package `ibc-cli`), which names the archives and the release tag.
fn version() -> Result<String> {
    let text =
        util::capture(util::cargo().args(["metadata", "--no-deps", "--format-version", "1"]))?;
    let meta: serde_json::Value =
        serde_json::from_str(&text).map_err(|e| format!("cargo metadata: {e}"))?;
    version_from(&meta)
}

fn version_from(meta: &serde_json::Value) -> Result<String> {
    meta["packages"]
        .as_array()
        .and_then(|ps| ps.iter().find(|p| p["name"] == "ibc-cli"))
        .and_then(|p| p["version"].as_str())
        .filter(|v| !v.is_empty())
        .map(str::to_string)
        .ok_or_else(|| {
            "package ibc-cli (the `ibc` binary) was not found in the workspace".to_string()
        })
}

/// Every package the archives need, each once, in the order the archives name them.
fn packages(kinds: &[Archive]) -> Vec<&'static str> {
    let mut out: Vec<&'static str> = Vec::new();
    for p in kinds.iter().flat_map(|k| k.packages()) {
        if !out.contains(p) {
            out.push(p);
        }
    }
    out
}

fn build(builder: &str, target: &str, packages: &[&str]) -> Result<()> {
    let mut cmd = match builder {
        "cargo" => {
            let mut c = util::cargo();
            c.arg("build");
            c
        }
        "zigbuild" => {
            let mut c = util::cargo();
            c.arg("zigbuild");
            c
        }
        "cross" => {
            let mut c = Command::new("cross");
            c.current_dir(util::root()).arg("build");
            c
        }
        other => {
            return Err(format!(
                "dist: unknown builder {other:?} (cargo, zigbuild, cross)"
            ))
        }
    };
    cmd.args(["--release", "--locked", "--target", target]);
    for p in packages {
        cmd.args(["-p", p]);
    }
    // Strip through the profile, so no target-specific strip tool is needed when cross-compiling.
    cmd.env("CARGO_PROFILE_RELEASE_STRIP", "symbols");
    util::run(&mut cmd)
}

/// The archives say which version they are by name only, so the binary packed must have been built from
/// these sources. A binary for another platform cannot be asked; that case is said out loud instead of
/// passing silently.
fn check_staged_ibc(ibc: &Path, source: &patch_id::PatchId) -> Result<()> {
    let started = Command::new(ibc)
        .args(["version", "--json"])
        .stdin(std::process::Stdio::null())
        .output();
    let Ok(out) = started else {
        println!("note: {} does not run on this host; its patch identity was not checked against the sources", ibc.display());
        return Ok(());
    };
    let reported: patch_id::PatchId = serde_json::from_slice(&out.stdout).map_err(|e| {
        format!(
            "`{} version --json` did not print a patch identity: {e}",
            ibc.display()
        )
    })?;
    let diff = source.diff(&reported);
    if diff.is_empty() {
        Ok(())
    } else {
        Err(format!(
            "{} was not built from these sources (source -> binary): {}. Build without --no-build",
            ibc.display(),
            diff.join("; ")
        ))
    }
}

/// Pack the top-level `names` of directory `stage` into `<stage>.tar.gz` next to it, with no wrapping
/// directory, and return the archive path.
fn archive(stage: &Path, names: &[String]) -> Result<PathBuf> {
    let name = stage
        .file_name()
        .ok_or_else(|| format!("{}: no directory name", stage.display()))?
        .to_string_lossy()
        .into_owned();
    let file = stage.with_file_name(format!("{name}.tar.gz"));
    let _ = std::fs::remove_file(&file);
    // On Windows the system tar (bsdtar) is used, not a GNU tar from Git Bash that may be first on PATH.
    let tar = if cfg!(windows) {
        PathBuf::from(std::env::var_os("SystemRoot").unwrap_or_else(|| "C:\\Windows".into()))
            .join("System32/tar.exe")
    } else {
        PathBuf::from("tar")
    };
    let mut cmd = Command::new(tar);
    cmd.current_dir(stage)
        .args(["-czf", &format!("../{name}.tar.gz")])
        .args(names)
        // macOS tar would add an AppleDouble `._<name>` file for every file with extended attributes.
        .env("COPYFILE_DISABLE", "1");
    util::run(&mut cmd)?;
    Ok(file)
}

/// `<sha256>  <file name>` for every file in `dir` except SHA256SUMS itself, sorted by name.
fn sums_text(dir: &Path) -> Result<String> {
    let mut names = Vec::new();
    for entry in std::fs::read_dir(dir).map_err(|e| format!("{}: {e}", dir.display()))? {
        let entry = entry.map_err(|e| e.to_string())?;
        let name = entry.file_name().to_string_lossy().into_owned();
        if entry.path().is_file() && name != "SHA256SUMS" {
            names.push(name);
        }
    }
    names.sort();
    if names.is_empty() {
        return Err(format!("{}: nothing to sum", dir.display()));
    }
    let mut text = String::new();
    for name in names {
        text.push_str(&format!(
            "{}  {name}\n",
            ibc_replay::sha256_hex(&util::read(&dir.join(&name))?)
        ));
    }
    Ok(text)
}

fn sums(dir: &Path) -> Result<()> {
    let text = sums_text(dir)?;
    util::write(&dir.join("SHA256SUMS"), text.as_bytes())?;
    print!("{text}");
    Ok(())
}

const USAGE: &str =
    "usage: cargo xtask dist --target <triple> [--builder cargo|zigbuild|cross] [--out dir] \
[--no-build] [--viewer DIR | --no-viewer] [--server] [--base-url URL] | dist sums [dir] \
| dist distribution [dir] [--base-url URL]";

/// The built viewer to ship: `--viewer DIR`, else `viewer/dist`; `None` with `--no-viewer`.
fn viewer(flag: Option<String>, skip: bool) -> Result<Option<PathBuf>> {
    if skip {
        println!(
            "note: --no-viewer: the replay viewer is left out, so `ibc view` will not find one"
        );
        return Ok(None);
    }
    let dir = flag.map_or_else(|| util::root().join("viewer/dist"), PathBuf::from);
    dist_contents::check_viewer(&dir)?;
    Ok(Some(dir))
}

/// The built web front end for the server archive, `web/dist`, when it has been built.
fn web() -> Option<PathBuf> {
    let dir = util::root().join("web/dist");
    if dir.join("index.html").is_file() {
        Some(dir)
    } else {
        println!(
            "note: {} is not built (cd web && npm ci && npm run build): the server archive has no web front end",
            dir.display()
        );
        None
    }
}

pub fn main(args: &[String]) -> Result<()> {
    let mut args = Args::new(args);
    let target = args.value("--target")?;
    let builder = args
        .value("--builder")?
        .unwrap_or_else(|| "cargo".to_string());
    let out = args
        .value("--out")?
        .map_or_else(|| util::root().join("dist"), PathBuf::from);
    let no_build = args.switch("--no-build");
    let viewer_flag = args.value("--viewer")?;
    let no_viewer = args.switch("--no-viewer");
    let force_server = args.switch("--server");
    let base_url = args.value("--base-url")?;
    let rest = args.rest()?;
    let base = |version: &str| {
        base_url
            .clone()
            .unwrap_or_else(|| distribution::default_base_url(version))
    };
    match rest.iter().map(String::as_str).collect::<Vec<_>>()[..] {
        ["sums"] => return sums(&out),
        ["sums", dir] => return sums(Path::new(dir)),
        ["distribution"] | ["distribution", _] => {
            let dir = rest.get(1).map_or_else(|| out.clone(), PathBuf::from);
            let version = version()?;
            return distribution::write(&dir, &version, &patch_id::source()?, &base(&version));
        }
        [] => {}
        _ => return Err(USAGE.to_string()),
    }
    let target = target
        .ok_or("dist: --target <triple> is required (for example x86_64-unknown-linux-musl)")?;
    let windows = target.contains("windows");
    let viewer = viewer(viewer_flag, no_viewer)?;
    let kinds = Archive::for_target(&target, force_server);
    let web = if kinds.contains(&Archive::Server) {
        web()
    } else {
        None
    };
    let version = version()?;
    let patch = patch_id::source()?;
    let packages = packages(&kinds);
    println!(
        "dist {version} for {target}: packages {}; {}",
        packages.join(", "),
        patch.one_line()
    );
    if !no_build {
        build(&builder, &target, &packages)?;
    }

    let built = util::target_dir().join(&target).join("release");
    let src = Sources {
        root: &util::root(),
        built: &built,
        target: &target,
        viewer: viewer.as_deref(),
        web: web.as_deref(),
    };
    let ibc = built.join(util::exe_name("ibc", windows));
    if !ibc.is_file() {
        return Err(format!("{}: not built (drop --no-build)", ibc.display()));
    }
    check_staged_ibc(&ibc, &patch)?;
    for kind in kinds {
        let stage = out.join(kind.stem(&version, &target));
        let entries = dist_contents::manifest(kind, &src)?;
        dist_contents::stage(&entries, &stage)?;
        #[cfg(unix)]
        for bin in kind.bins() {
            use std::os::unix::fs::PermissionsExt;
            let file = stage.join(util::exe_name(bin, windows));
            std::fs::set_permissions(&file, std::fs::Permissions::from_mode(0o755))
                .map_err(|e| format!("{}: {e}", file.display()))?;
        }
        let packed = archive(&stage, &dist_contents::top_level(&entries))?;
        std::fs::remove_dir_all(&stage).map_err(|e| format!("{}: {e}", stage.display()))?;
        println!("{} ({} files)", packed.display(), entries.len());
    }
    distribution::write(&out, &version, &patch, &base(&version))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_version_is_ibc_clis() {
        let meta = serde_json::json!({"packages": [
            {"name": "ibc-engine", "version": "0.3.2", "targets": []},
            {"name": "ibc-cli", "version": "0.3.1", "targets": [{"kind": ["bin"], "name": "ibc"}]},
        ]});
        assert_eq!(version_from(&meta).unwrap(), "0.3.1");
        assert!(version_from(&serde_json::json!({"packages": []})).is_err());
    }

    #[test]
    fn each_package_is_built_once() {
        assert_eq!(packages(&[Archive::Participant]), ["ibc-cli"]);
        assert_eq!(
            packages(&[Archive::Participant, Archive::Server]),
            ["ibc-cli", "ibc-worker", "ibc-server"]
        );
    }

    #[test]
    fn sums_are_sorted_and_skip_the_sums_file() {
        let dir = std::env::temp_dir().join(format!("ibc-xtask-sums-{}", std::process::id()));
        std::fs::create_dir_all(&dir).unwrap();
        std::fs::write(dir.join("b.tar.gz"), b"b").unwrap();
        std::fs::write(dir.join("a.tar.gz"), b"abc").unwrap();
        std::fs::write(dir.join("SHA256SUMS"), b"old").unwrap();
        let text = sums_text(&dir).unwrap();
        std::fs::remove_dir_all(&dir).unwrap();
        assert_eq!(
            text,
            "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad  a.tar.gz\n\
             3e23e8160039594a33894f6564e1b1348bbd7a0088d42c4acb73eeaed59c009d  b.tar.gz\n"
        );
    }
}

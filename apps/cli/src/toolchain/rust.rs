//! Rust, which builds Rust bots. `ibc` uses the participant's own cargo and, when there is none, installs
//! Rust for them the standard way: rustup, into rustup's default location, as if they had run the
//! installer from rustup.rs themselves.
//!
//! Which cargo `ibc build` uses, in order:
//! 1. `$CARGO` when set, unchecked (cargo sets it for anything it runs, so `cargo run -p ibc-cli` builds
//!    bots with the same cargo).
//! 2. `cargo` on PATH, else rustup's default `$CARGO_HOME/bin/cargo` (`~/.cargo/bin/cargo`): a Rust installed
//!    a minute ago is not on the current shell's PATH yet.
//! 3. When that cargo has no `wasm32-wasip1` standard library and is rustup's, `rustup target add` it.
//! 4. No cargo at all: download `rustup-init`, check it against the `.sha256` published beside it (a
//!    check that the transfer is complete, as rustup's own `rustup-init.sh` does, not a pin), run it
//!    non-interactively.

use super::download;
use super::{cache_dir, EXE};
use anyhow::{anyhow, bail, Context, Result};
use std::ffi::OsString;
use std::path::{Path, PathBuf};
use std::process::{Command, Stdio};

/// The target every bot is compiled for.
pub const TARGET: &str = "wasm32-wasip1";

/// The repository's pinned toolchain: the version the organisers tested the bots and the SDK with.
const TOOLCHAIN_FILE: &str = include_str!("../../../../rust-toolchain.toml");

/// The Rust version a fresh install gets as its default toolchain: the `channel` of the root
/// `rust-toolchain.toml`, so there is one source of truth. (To give participants the latest Rust
/// instead, return `"stable"` here.)
pub fn default_toolchain() -> String {
    let parsed: toml::Table = toml::from_str(TOOLCHAIN_FILE).expect("rust-toolchain.toml parses");
    parsed["toolchain"]["channel"]
        .as_str()
        .expect("rust-toolchain.toml has a toolchain.channel")
        .to_string()
}

/// rustup's name for the machine `ibc` runs on: which `rustup-init` to download. The Linux `ibc` is a
/// static musl binary, but it fetches the `-linux-gnu` rustup-init (and with it a glibc toolchain), which
/// is what rustup.rs installs on every glibc distribution; a musl distribution (Alpine) needs Rust from its
/// package manager.
fn host_triple(os: &str, arch: &str) -> Option<&'static str> {
    Some(match (os, arch) {
        ("macos", "aarch64") => "aarch64-apple-darwin",
        ("macos", "x86_64") => "x86_64-apple-darwin",
        ("linux", "x86_64") => "x86_64-unknown-linux-gnu",
        ("linux", "aarch64") => "aarch64-unknown-linux-gnu",
        ("windows", "x86_64") => "x86_64-pc-windows-msvc",
        ("windows", "aarch64") => "aarch64-pc-windows-msvc",
        _ => return None,
    })
}

fn rustup_init_url(host: &str) -> String {
    format!("https://static.rust-lang.org/rustup/dist/{host}/rustup-init{EXE}")
}

fn var(key: &str) -> Option<OsString> {
    std::env::var_os(key).filter(|v| !v.is_empty())
}

/// rustup's `CARGO_HOME`: the variable when set, else `~/.cargo` (`%USERPROFILE%\.cargo` on Windows).
fn cargo_home() -> Option<PathBuf> {
    let home = if cfg!(windows) {
        var("USERPROFILE")
    } else {
        var("HOME")
    };
    var("CARGO_HOME")
        .map(PathBuf::from)
        .or_else(|| home.map(|h| PathBuf::from(h).join(".cargo")))
}

/// `name` (plus `.exe` on Windows) in the first PATH directory that has it.
fn on_path(name: &str) -> Option<PathBuf> {
    let file = format!("{name}{EXE}");
    std::env::split_paths(&var("PATH")?)
        .map(|dir| dir.join(&file))
        .find(|p| p.is_file())
}

/// The cargo to build with, where it came from, and the rustup toolchain to run it with.
#[derive(Clone, Debug)]
pub struct Cargo {
    pub program: PathBuf,
    /// `$CARGO`, `PATH` or the rustup default location, for messages.
    pub origin: &'static str,
    /// `RUSTUP_TOOLCHAIN` for every command run through this cargo: set to the pinned toolchain when the
    /// user's rustup has none active for the bot's directory (no default, override or toolchain file), so a
    /// build works without changing their default.
    pub toolchain: Option<String>,
}

/// Steps 1 and 2: the cargo `ibc build` would use, without checking or installing anything.
pub fn find() -> Option<Cargo> {
    let found = |program: PathBuf, origin| Cargo {
        program,
        origin,
        toolchain: None,
    };
    if let Some(cargo) = var("CARGO") {
        return Some(found(cargo.into(), "$CARGO"));
    }
    if let Some(cargo) = on_path("cargo") {
        return Some(found(cargo, "PATH"));
    }
    let cargo = cargo_home()?.join("bin").join(format!("cargo{EXE}"));
    cargo
        .is_file()
        .then(|| found(cargo, "rustup's default location"))
}

impl Cargo {
    /// `program` run in `dir` the way this cargo is: with its `RUSTUP_TOOLCHAIN`, if any.
    pub fn command(&self, program: &Path, dir: &Path) -> Command {
        let mut cmd = Command::new(program);
        cmd.current_dir(dir).stdin(Stdio::null());
        if let Some(t) = &self.toolchain {
            cmd.env("RUSTUP_TOOLCHAIN", t);
        }
        cmd
    }

    fn sibling(&self, name: &str) -> Option<PathBuf> {
        let path = self.program.parent()?.join(format!("{name}{EXE}"));
        path.is_file().then_some(path)
    }

    /// The rustc this cargo runs: `$RUSTC`, else the one beside it, else the one on PATH.
    fn rustc(&self) -> PathBuf {
        var("RUSTC")
            .map(PathBuf::from)
            .or_else(|| self.sibling("rustc"))
            .unwrap_or_else(|| PathBuf::from(format!("rustc{EXE}")))
    }

    /// The rustup that manages this cargo, if any: the `rustup` beside a rustup proxy.
    fn rustup(&self) -> Option<PathBuf> {
        self.sibling("rustup")
    }

    /// Where rustc looks for the target's standard library (run in `dir`, so a rustup toolchain file there
    /// is honoured), and whether it is there.
    fn wasm_std(&self, dir: &Path) -> Result<(PathBuf, bool)> {
        let rustc = self.rustc();
        let out = self
            .command(&rustc, dir)
            .args(["--print", "target-libdir", "--target", TARGET])
            .stderr(Stdio::inherit())
            .output()
            .with_context(|| format!("running {}", rustc.display()))?;
        if !out.status.success() {
            bail!(
                "{} --print target-libdir failed ({})",
                rustc.display(),
                out.status
            );
        }
        let libdir = PathBuf::from(String::from_utf8_lossy(&out.stdout).trim());
        // rustc prints the directory whether or not the target is installed.
        let present = std::fs::read_dir(&libdir).is_ok_and(|entries| {
            entries
                .flatten()
                .any(|e| e.file_name().to_string_lossy().starts_with("libstd-"))
        });
        Ok((libdir, present))
    }

    /// First line of `<program> <arg>`'s output.
    fn first_line(&self, program: &Path, args: &[&str], dir: &Path) -> Result<String> {
        let out = self
            .command(program, dir)
            .args(args)
            .stderr(Stdio::null())
            .output()
            .with_context(|| format!("running {}", program.display()))?;
        if !out.status.success() {
            bail!(
                "{} {} failed ({})",
                program.display(),
                args.join(" "),
                out.status
            );
        }
        Ok(String::from_utf8_lossy(&out.stdout)
            .lines()
            .next()
            .unwrap_or("")
            .trim()
            .to_string())
    }

    fn version(&self, dir: &Path) -> Result<String> {
        self.first_line(&self.program, &["--version"], dir)
    }

    /// The toolchain rustup runs in `dir` and why (`1.98.0-... (default)`), `None` when it has none
    /// configured there (no default, override or toolchain file), an error for any other failure (such as
    /// a toolchain file naming a toolchain that is not installed). Never installs anything.
    fn active_toolchain(&self, rustup: &Path, dir: &Path) -> Result<Option<String>> {
        let out = Command::new(rustup)
            .current_dir(dir)
            .args(["show", "active-toolchain"])
            .env("RUSTUP_AUTO_INSTALL", "0")
            .stdin(Stdio::null())
            .output()
            .with_context(|| format!("running {}", rustup.display()))?;
        let stdout = String::from_utf8_lossy(&out.stdout);
        let line = stdout.lines().next().unwrap_or("").trim();
        if out.status.success() && !line.is_empty() {
            return Ok(Some(line.to_string()));
        }
        let stderr = String::from_utf8_lossy(&out.stderr);
        // `show active-toolchain` says "no active toolchain"; rustup's proxies say "no default is configured".
        if stderr.contains("no active toolchain") || stderr.contains("no default") {
            return Ok(None);
        }
        bail!(
            "{} show active-toolchain failed ({}): {}",
            rustup.display(),
            out.status,
            stderr.trim()
        )
    }
}

/// Is `toolchain` (a channel or version such as `1.98.0`) installed in this rustup?
fn has_toolchain(rustup: &Path, toolchain: &str) -> bool {
    let Ok(out) = Command::new(rustup)
        .args(["toolchain", "list"])
        .stdin(Stdio::null())
        .stderr(Stdio::null())
        .output()
    else {
        return false;
    };
    let prefix = format!("{toolchain}-");
    out.status.success()
        && String::from_utf8_lossy(&out.stdout)
            .lines()
            .any(|l| l.starts_with(&prefix))
}

/// The cargo to build the Rust bot in `dir` with, made able to build `wasm32-wasip1` first if needed.
pub fn ensure(dir: &Path) -> Result<Cargo> {
    let mut cargo = match find() {
        Some(cargo) => cargo,
        None => {
            install_rustup()?;
            find().ok_or_else(|| {
                anyhow!(
                    "rustup finished, but there is no cargo in {}",
                    cargo_bin_display()
                )
            })?
        }
    };
    if cargo.origin != "$CARGO" {
        ensure_target(&mut cargo, dir)?;
    }
    Ok(cargo)
}

fn cargo_bin_display() -> String {
    cargo_home().map_or_else(
        || "~/.cargo/bin".into(),
        |h| h.join("bin").display().to_string(),
    )
}

/// Step 3: make the cargo able to build `wasm32-wasip1`. A rustup with no toolchain active for `dir` gets
/// the pinned one (installed if needed, used through `RUSTUP_TOOLCHAIN`, the default left alone); a
/// missing target is added with rustup; a Rust not managed by rustup gets an error saying what is missing.
fn ensure_target(cargo: &mut Cargo, dir: &Path) -> Result<()> {
    let rustup = cargo.rustup();
    if let Some(rustup) = &rustup {
        // On an error (say a toolchain file naming a toolchain that is not installed) the bot's own choice
        // stands, and the build shows rustup's message.
        if let Ok(None) = cargo.active_toolchain(rustup, dir) {
            let pin = default_toolchain();
            cargo.toolchain = Some(pin.clone());
            if !matches!(cargo.wasm_std(dir), Ok((_, true))) {
                eprintln!(
                    "your rustup has no default toolchain: installing Rust {pin} to build with \
                     (rustup toolchain install {pin} --profile minimal --target {TARGET}; your default stays unset)"
                );
                let mut cmd = cargo.command(rustup, dir);
                cmd.env_remove("RUSTUP_TOOLCHAIN").args([
                    "toolchain",
                    "install",
                    &pin,
                    "--profile",
                    "minimal",
                    "--target",
                    TARGET,
                ]);
                download::run(&mut cmd, "rustup toolchain install")?;
            }
        }
    }
    let (libdir, present) = cargo.wasm_std(dir)?;
    if present {
        return Ok(());
    }
    let Some(rustup) = rustup else {
        bail!(
            "{} cannot build {TARGET} bots: rustc {} has no {TARGET} standard library (looked in {}). \
             Install it with your Rust's package manager, or install Rust with rustup (https://rustup.rs)",
            cargo.program.display(),
            cargo.rustc().display(),
            libdir.display()
        );
    };
    eprintln!("adding the {TARGET} target to your Rust: rustup target add {TARGET}");
    let mut cmd = cargo.command(&rustup, dir);
    cmd.args(["target", "add", TARGET]);
    download::run(&mut cmd, "rustup target add")?;
    if !cargo.wasm_std(dir)?.1 {
        bail!(
            "rustup added {TARGET}, but rustc still has no standard library for it in {}",
            libdir.display()
        );
    }
    Ok(())
}

/// Step 4: install Rust with rustup into its default location (`CARGO_HOME`/`RUSTUP_HOME`, normally
/// `~/.cargo` and `~/.rustup`), letting it add itself to PATH in the shell profile as it normally does.
fn install_rustup() -> Result<()> {
    let host = host_triple(std::env::consts::OS, std::env::consts::ARCH).ok_or_else(|| {
        anyhow!(
            "no rustup for {}-{}: install Rust yourself (https://rustup.rs) and add the {TARGET} target",
            std::env::consts::ARCH,
            std::env::consts::OS
        )
    })?;
    let cache = cache_dir()?;
    let _lock = download::lock(&cache.join("rustup.lock"), "Rust")?;
    if find().is_some() {
        // Another ibc installed it while this one waited.
        return Ok(());
    }
    let toolchain = default_toolchain();
    eprintln!(
        "installing Rust {toolchain} with rustup into {} (with the {TARGET} target; rustup adds it to PATH in your shell profile)",
        cargo_home().map_or_else(|| "~/.cargo".into(), |h| h.display().to_string())
    );
    let url = rustup_init_url(host);
    let published = download::fetch_text(&format!("{url}.sha256"))?;
    let sha256 = published
        .split_whitespace()
        .next()
        .filter(|s| s.len() == 64 && s.bytes().all(|b| b.is_ascii_hexdigit()))
        .ok_or_else(|| anyhow!("{url}.sha256 holds no sha256"))?
        .to_ascii_lowercase();
    let fetched = download::fetch(&url, &sha256, &cache.join("rustup"))?;
    // rustup picks what to do from the name it is run as, and Windows runs only `.exe` files.
    let rustup_init = fetched.with_file_name(format!("rustup-init{EXE}"));
    std::fs::rename(&fetched, &rustup_init)
        .with_context(|| format!("renaming {}", fetched.display()))?;
    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        std::fs::set_permissions(&rustup_init, std::fs::Permissions::from_mode(0o755))
            .with_context(|| format!("making {} executable", rustup_init.display()))?;
    }
    // Windows: `-y` proceeds without the MSVC build tools; the wasm target links with rust-lld and does
    // not need them.
    let mut cmd = Command::new(&rustup_init);
    cmd.args(["-y", "--profile", "minimal", "--default-toolchain"])
        .arg(&toolchain)
        .args(["--target", TARGET]);
    let ran = download::run(&mut cmd, "rustup-init");
    let _ = std::fs::remove_file(&rustup_init);
    let _ = std::fs::remove_dir(rustup_init.parent().unwrap_or(&cache));
    ran
}

/// `ibc toolchain install rust`: make sure `ibc build` has a cargo that builds `wasm32-wasip1`, installing
/// Rust or the target as needed. Checked from the current directory.
pub fn install() -> Result<()> {
    let dir = std::env::current_dir().context("reading the current directory")?;
    let cargo = ensure(&dir)?;
    println!(
        "Rust ready: {} ({}, from {})",
        cargo.program.display(),
        cargo.version(&dir).unwrap_or_else(|e| format!("{e:#}")),
        cargo.origin
    );
    Ok(())
}

/// `ibc toolchain status` for Rust: prints what it finds; false when `ibc build` would have to install
/// something first.
pub fn status() -> bool {
    println!(
        "rust pinned {} (what ibc installs with rustup when there is no cargo)",
        default_toolchain()
    );
    let Some(mut cargo) = find() else {
        println!(
            "rust missing: no cargo on PATH or in {}; `ibc build` installs Rust with rustup, or run `ibc toolchain install rust`",
            cargo_bin_display()
        );
        return false;
    };
    println!("cargo {} (from {})", cargo.program.display(), cargo.origin);
    let dir = std::env::current_dir().unwrap_or_else(|_| PathBuf::from("."));
    match (&cargo.origin, cargo.rustup()) {
        (&"$CARGO", _) => {}
        (_, None) => {
            println!("rust toolchain the one this cargo belongs to (not managed by rustup)")
        }
        (_, Some(rustup)) => match cargo.active_toolchain(&rustup, &dir) {
            Ok(Some(active)) => println!("rust toolchain {active}"),
            Ok(None) => {
                let pin = default_toolchain();
                println!(
                    "rust toolchain {pin} (your rustup has none active here, so `ibc build` runs RUSTUP_TOOLCHAIN={pin})"
                );
                if !has_toolchain(&rustup, &pin) {
                    println!("rust missing: Rust {pin} is not installed (`ibc build` installs it with rustup)");
                    return false;
                }
                cargo.toolchain = Some(pin);
            }
            Err(e) => {
                println!("rust broken: {e:#}");
                return false;
            }
        },
    }
    match cargo.version(&dir) {
        Ok(v) => println!("cargo version {v}"),
        Err(e) => {
            println!("rust broken: {e:#}");
            return false;
        }
    }
    if cargo.origin == "$CARGO" {
        println!("rust ok ({TARGET} not checked: $CARGO is used as it is)");
        return true;
    }
    match cargo.wasm_std(&dir) {
        Ok((libdir, true)) => {
            println!("{TARGET} {}", libdir.display());
            println!("rust ok");
            true
        }
        Ok((libdir, false)) => {
            let fix = if cargo.rustup().is_some() {
                format!("`ibc build` runs `rustup target add {TARGET}`")
            } else {
                "not managed by rustup: install it with your Rust's package manager".into()
            };
            println!(
                "rust missing: no {TARGET} standard library in {} ({fix})",
                libdir.display()
            );
            false
        }
        Err(e) => {
            println!("rust broken: {e:#}");
            false
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_fresh_install_gets_the_pinned_toolchain() {
        let v = default_toolchain();
        assert!(
            v == "stable"
                || v.split('.').count() == 3 && v.split('.').all(|p| p.parse::<u32>().is_ok()),
            "{v}"
        );
    }

    #[test]
    fn every_released_host_has_a_rustup_init() {
        for (os, arch) in [
            ("macos", "aarch64"),
            ("macos", "x86_64"),
            ("linux", "x86_64"),
            ("linux", "aarch64"),
            ("windows", "x86_64"),
            ("windows", "aarch64"),
        ] {
            let host = host_triple(os, arch).unwrap();
            assert!(host.starts_with(arch), "{host}");
        }
        assert!(host_triple("plan9", "x86_64").is_none());
        assert!(rustup_init_url("aarch64-apple-darwin").starts_with(
            "https://static.rust-lang.org/rustup/dist/aarch64-apple-darwin/rustup-init"
        ));
    }
}

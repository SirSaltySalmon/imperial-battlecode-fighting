//! The compilers `ibc build` needs, found or installed on first use so a participant never sets one up by
//! hand: Rust (cargo with the `wasm32-wasip1` target, `rust.rs`) for Rust bots, and wasi-sdk (clang for
//! `wasm32-wasip1`, `wasi_sdk.rs`) for C++ bots. `ibc toolchain install` does the same ahead of time.

mod download;
mod rust;
mod wasi_sdk;

pub use rust::Cargo;
/// Finding wasi-sdk without installing it: the SDK tests skip when there is none.
#[cfg(test)]
pub use wasi_sdk::locate;
pub use wasi_sdk::WasiSdk;

use anyhow::{bail, Result};
use std::path::{Path, PathBuf};

const EXE: &str = std::env::consts::EXE_SUFFIX;

/// A toolchain `ibc toolchain install` can install.
#[derive(Clone, Copy, Debug, PartialEq, Eq, clap::ValueEnum)]
pub enum Tool {
    /// cargo with the wasm32-wasip1 target, for Rust bots (installed with rustup when missing)
    Rust,
    /// wasi-sdk, for C++ bots
    #[value(alias = "wasi-sdk")]
    Cpp,
}

/// The per-user cache directory of `ibc` (not created here).
pub fn cache_dir() -> Result<PathBuf> {
    let var = |k: &str| {
        std::env::var_os(k)
            .filter(|v| !v.is_empty())
            .map(PathBuf::from)
    };
    let base = if cfg!(windows) {
        var("LOCALAPPDATA")
    } else if cfg!(target_os = "macos") {
        var("HOME").map(|h| h.join("Library").join("Caches"))
    } else {
        var("XDG_CACHE_HOME").or_else(|| var("HOME").map(|h| h.join(".cache")))
    };
    match base {
        Some(b) => Ok(b.join("ibc")),
        None => bail!(
            "cannot find a per-user cache directory: set {}",
            if cfg!(windows) {
                "LOCALAPPDATA"
            } else {
                "HOME"
            }
        ),
    }
}

/// The wasi-sdk to build C++ bots with, downloaded into the cache first if it is not there.
pub fn wasi_sdk() -> Result<WasiSdk> {
    wasi_sdk::ensure()
}

/// The cargo to build the Rust bot in `dir` with, after installing Rust or its wasm target if needed.
pub fn cargo(dir: &Path) -> Result<Cargo> {
    rust::ensure(dir)
}

/// `ibc toolchain install [rust] [cpp]`: no name means both. `force` reinstalls wasi-sdk (Rust belongs to
/// rustup: `rustup update` and `rustup self uninstall` manage it); `archive` installs wasi-sdk from a
/// release archive already on disk.
pub fn install(tools: &[Tool], force: bool, archive: Option<&Path>) -> Result<()> {
    let tools = match (tools, archive) {
        ([], Some(_)) => vec![Tool::Cpp],
        ([], None) => vec![Tool::Rust, Tool::Cpp],
        (t, _) => t.to_vec(),
    };
    if archive.is_some() && tools != [Tool::Cpp] {
        bail!("--archive is a wasi-sdk release archive: use it with `ibc toolchain install cpp` alone");
    }
    if force && !tools.contains(&Tool::Cpp) {
        bail!("--force reinstalls wasi-sdk (`cpp`); Rust belongs to rustup: `rustup update` or `rustup self uninstall`");
    }
    for tool in tools {
        match tool {
            Tool::Rust => rust::install()?,
            Tool::Cpp => {
                let fresh = wasi_sdk::install(force, archive)?;
                let how = if fresh {
                    "installed"
                } else {
                    "already installed"
                };
                println!(
                    "wasi-sdk {} {how} at {}",
                    wasi_sdk::WASI_SDK_VERSION,
                    wasi_sdk::installed_path()?.display()
                );
            }
        }
    }
    Ok(())
}

/// `ibc toolchain status`: what each toolchain resolves to and whether it works. Exits 1 when either one
/// is missing or broken.
pub fn status() -> Result<()> {
    let rust = rust::status();
    println!();
    let cpp = wasi_sdk::status();
    println!();
    if rust && cpp {
        println!("status ok");
        return Ok(());
    }
    let missing: Vec<&str> = [(rust, "rust"), (cpp, "wasi-sdk")]
        .into_iter()
        .filter(|(ok, _)| !ok)
        .map(|(_, name)| name)
        .collect();
    println!("status missing: {}", missing.join(", "));
    std::process::exit(1);
}

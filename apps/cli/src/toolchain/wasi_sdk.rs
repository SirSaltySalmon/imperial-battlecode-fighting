//! wasi-sdk (clang for `wasm32-wasip1`), which builds C++ bots.
//!
//! Lookup order: the `IBC_WASI_SDK` environment variable (a wasi-sdk root), else the copy in the per-user
//! cache directory, which the first C++ build (or `ibc toolchain install cpp`) downloads and unpacks.

use super::download::{self, Archive};
use super::{cache_dir, EXE};
use anyhow::{anyhow, bail, Context, Result};
use std::path::{Path, PathBuf};
use std::process::Command;

/// The wasi-sdk release every C++ bot is built with. Part of what makes a build reproducible.
pub const WASI_SDK_MAJOR: &str = "33";
pub const WASI_SDK_VERSION: &str = "33.0";
/// Overrides the lookup with an existing wasi-sdk root.
pub const ENV_WASI_SDK: &str = "IBC_WASI_SDK";

/// One official release archive: `wasi-sdk-<version>-<platform>.tar.gz`.
struct Pin {
    os: &'static str,
    arch: &'static str,
    /// The `<arch>-<os>` part of the asset name.
    platform: &'static str,
    sha256: &'static str,
    bytes: u64,
}

/// Assets of https://github.com/WebAssembly/wasi-sdk/releases/tag/wasi-sdk-33 with the sha256 digests and
/// sizes GitHub publishes for them. Bump together with `WASI_SDK_VERSION`.
const PINS: &[Pin] = &[
    Pin {
        os: "windows",
        arch: "x86_64",
        platform: "x86_64-windows",
        sha256: "df14ca2a2127c2d6b6be07e6f5549b3af9c1b3c0112430c200a4749970c59f06",
        bytes: 655_445_038,
    },
    Pin {
        os: "windows",
        arch: "aarch64",
        platform: "arm64-windows",
        sha256: "2f457a62da1ce1a55e2ba77c450401b3551f27f04f0a87112b74c5aa8dd9504f",
        bytes: 656_888_750,
    },
    Pin {
        os: "linux",
        arch: "x86_64",
        platform: "x86_64-linux",
        sha256: "0ba8b5bfaeb2adf3f29bab5841d76cf5318ab8e1642ea195f88baba1abd47bce",
        bytes: 193_563_606,
    },
    Pin {
        os: "linux",
        arch: "aarch64",
        platform: "arm64-linux",
        sha256: "4f98ee738c7abb45c81a94d1461fc53cc569d1cd01498951c8184d841a027844",
        bytes: 193_332_886,
    },
    Pin {
        os: "linux",
        arch: "riscv64",
        platform: "riscv64-linux",
        sha256: "f0399061bbedb918bc32f0c311bb3a140f5eafc4ea8cdd0d5fc18f283a42d8b3",
        bytes: 192_522_727,
    },
    Pin {
        os: "macos",
        arch: "x86_64",
        platform: "x86_64-macos",
        sha256: "18f3f201ba9734e6a4455b0b6410690395a55e9ffa9f6f5066f66083a94b93b3",
        bytes: 183_982_696,
    },
    Pin {
        os: "macos",
        arch: "aarch64",
        platform: "arm64-macos",
        sha256: "85c997a2665ead91673b5bb88b7d0df3fc8900df3bfa244f720d478187bbdc78",
        bytes: 181_708_059,
    },
];

fn pin_for(os: &str, arch: &str) -> Result<&'static Pin> {
    PINS.iter()
        .find(|p| p.os == os && p.arch == arch)
        .ok_or_else(|| anyhow!("no wasi-sdk {WASI_SDK_VERSION} release for {arch}-{os}; build it yourself and set {ENV_WASI_SDK}"))
}

fn asset_url(pin: &Pin) -> String {
    format!(
        "https://github.com/WebAssembly/wasi-sdk/releases/download/wasi-sdk-{WASI_SDK_MAJOR}/wasi-sdk-{WASI_SDK_VERSION}-{}.tar.gz",
        pin.platform
    )
}

/// An unpacked wasi-sdk.
#[derive(Clone, Debug)]
pub struct WasiSdk {
    pub root: PathBuf,
}

impl WasiSdk {
    /// `root` if it looks like a wasi-sdk (has clang++ and the sysroot), else an error saying what is missing.
    pub fn at(root: &Path) -> Result<WasiSdk> {
        let sdk = WasiSdk {
            root: root.to_path_buf(),
        };
        for needed in [sdk.clangxx(), sdk.sysroot()] {
            if !needed.exists() {
                bail!(
                    "{} is not a wasi-sdk: {} is missing",
                    root.display(),
                    needed.display()
                );
            }
        }
        Ok(sdk)
    }

    pub fn clangxx(&self) -> PathBuf {
        self.root.join("bin").join(format!("clang++{EXE}"))
    }

    /// The C compiler, for the Python runtime (`build::python`).
    pub fn clang(&self) -> PathBuf {
        self.root.join("bin").join(format!("clang{EXE}"))
    }

    pub fn sysroot(&self) -> PathBuf {
        self.root.join("share").join("wasi-sysroot")
    }

    /// First line of the SDK's `VERSION` file, e.g. `33.0`.
    pub fn version(&self) -> Option<String> {
        let text = std::fs::read_to_string(self.root.join("VERSION")).ok()?;
        text.lines().next().map(|l| l.trim().to_string())
    }
}

/// Where the installed wasi-sdk lives.
pub fn installed_path() -> Result<PathBuf> {
    Ok(cache_dir()?.join(format!("wasi-sdk-{WASI_SDK_MAJOR}")))
}

fn env_root() -> Option<std::ffi::OsString> {
    std::env::var_os(ENV_WASI_SDK).filter(|v| !v.is_empty())
}

/// Find wasi-sdk without installing it, or explain how to get it.
pub fn locate() -> Result<WasiSdk> {
    if let Some(root) = env_root() {
        return WasiSdk::at(Path::new(&root)).with_context(|| format!("{ENV_WASI_SDK} is set"));
    }
    let path = installed_path()?;
    if !path.exists() {
        bail!(
            "wasi-sdk {WASI_SDK_VERSION} is not installed (looked in {}). Run `ibc toolchain install cpp`, or set {ENV_WASI_SDK} to a wasi-sdk root",
            path.display()
        );
    }
    WasiSdk::at(&path)
}

/// The wasi-sdk to build with: `IBC_WASI_SDK` when set, else the cached copy, downloaded first if absent.
pub fn ensure() -> Result<WasiSdk> {
    match locate() {
        Ok(sdk) => Ok(sdk),
        Err(e) if env_root().is_some() => Err(e),
        Err(_) => {
            install(false, None)?;
            locate()
        }
    }
}

/// Install wasi-sdk into the per-user cache unless it is there (or `force`). `archive` is an already
/// downloaded release archive (still verified against the pin); without it the archive is downloaded.
pub fn install(force: bool, archive: Option<&Path>) -> Result<bool> {
    let pin = pin_for(std::env::consts::OS, std::env::consts::ARCH)?;
    let check = |dir: &Path| WasiSdk::at(dir).map(drop);
    download::install_archive(
        &Archive {
            what: format!("wasi-sdk {WASI_SDK_VERSION}"),
            url: asset_url(pin),
            sha256: pin.sha256.to_string(),
            bytes: pin.bytes,
            dest: installed_path()?,
            check: &check,
        },
        force,
        archive,
    )
}

/// `ibc toolchain status` for wasi-sdk: prints what it finds; false when it is missing or broken.
pub fn status() -> bool {
    println!("wasi-sdk pinned {WASI_SDK_VERSION}");
    match env_root() {
        Some(v) => println!("{ENV_WASI_SDK} {}", Path::new(&v).display()),
        None => println!("{ENV_WASI_SDK} (not set)"),
    }
    match installed_path() {
        Ok(p) => println!("wasi-sdk cache {}", p.display()),
        Err(e) => println!("wasi-sdk cache unavailable: {e}"),
    }
    let sdk = match locate() {
        Ok(sdk) => sdk,
        Err(e) => {
            println!("wasi-sdk missing: {e:#}");
            return false;
        }
    };
    println!("wasi-sdk root {}", sdk.root.display());
    let version = sdk.version().unwrap_or_else(|| "unknown".into());
    println!("wasi-sdk version {version}");
    if !version.starts_with(WASI_SDK_VERSION) {
        println!("warning: builds are only reproducible with wasi-sdk {WASI_SDK_VERSION}");
    }
    match Command::new(sdk.clangxx()).arg("--version").output() {
        Ok(out) if out.status.success() => {
            println!(
                "clang {}",
                String::from_utf8_lossy(&out.stdout)
                    .lines()
                    .next()
                    .unwrap_or("")
                    .trim()
            );
            println!("wasi-sdk ok");
            true
        }
        Ok(out) => {
            println!(
                "wasi-sdk broken: {} --version failed ({})",
                sdk.clangxx().display(),
                out.status
            );
            false
        }
        Err(e) => {
            println!("wasi-sdk broken: running {}: {e}", sdk.clangxx().display());
            false
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn every_pin_is_a_distinct_sha256_and_names_a_release_asset() {
        for (i, p) in PINS.iter().enumerate() {
            assert_eq!(p.sha256.len(), 64, "{}", p.platform);
            assert!(
                p.sha256
                    .bytes()
                    .all(|b| b.is_ascii_digit() || (b'a'..=b'f').contains(&b)),
                "{}",
                p.platform
            );
            assert!(p.bytes > 100_000_000, "{}", p.platform);
            assert!(PINS[..i]
                .iter()
                .all(|q| q.sha256 != p.sha256 && (q.os, q.arch) != (p.os, p.arch)));
        }
        let pin = pin_for("linux", "x86_64").unwrap();
        assert_eq!(
            asset_url(pin),
            "https://github.com/WebAssembly/wasi-sdk/releases/download/wasi-sdk-33/wasi-sdk-33.0-x86_64-linux.tar.gz"
        );
        assert!(pin_for("plan9", "x86_64").is_err());
    }
}

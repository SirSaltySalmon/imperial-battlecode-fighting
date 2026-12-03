//! `cargo xtask python-runtime [--check] [--wasi-sdk DIR]`
//!
//! Builds the Python bots' runtime, `sdk/python/prebuilt/runtime.wasm`, which `ibc` embeds so that a
//! participant builds a Python bot with no compiler (`apps/cli/src/build/python.rs` adds the bot's files to
//! it). The module is pocketpy (`sdk/python/vendor`), the turn loop and native half of the `ibc` module
//! (`sdk/python/runtime/main.c`) and its Python half (`runtime/ibc.py`, compiled in), linked with wasi-sdk
//! for `wasm32-wasip1`. Run it after changing any of those files and commit the result; `--check` rebuilds
//! and fails if the committed module differs, which CI runs.
//!
//! wasi-sdk comes from `--wasi-sdk`, else `IBC_WASI_SDK`, else where `ibc toolchain install` puts it. The
//! sources are copied into a scratch directory (LF line ends) and compiled there by relative path, so the
//! bytes depend on the sources and the wasi-sdk version, not on where the repository is.

use crate::util::{self, Args, Result};
use std::path::{Path, PathBuf};
use std::process::{Command, Stdio};

/// The wasi-sdk release the runtime is built with: `ibc toolchain install`'s (apps/cli/src/toolchain).
const WASI_SDK_MAJOR: &str = "33";
const WASI_SDK_VERSION: &str = "33.0";
const ENV_WASI_SDK: &str = "IBC_WASI_SDK";

/// The committed module, relative to the repository root.
pub const OUTPUT: &str = "sdk/python/prebuilt/runtime.wasm";
/// Room for a bot's files (`ibc_py_bundle` in main.c). 256 KiB is about 8,000 lines of Python; `ibc build`
/// compiles them into the snapshot, so their size costs build time and memory, not match fuel.
const BUNDLE_BYTES: u32 = 256 * 1024;
/// Stack of a bot instance, the same as Rust and C++ bots get.
const STACK_BYTES: u32 = 1 << 20;

/// (source, relative to the repository root): what the runtime is compiled from.
const SOURCES: &[&str] = &[
    "sdk/python/runtime/main.c",
    "sdk/python/runtime/ibc.py",
    "sdk/python/vendor/pocketpy.c",
    "sdk/python/vendor/pocketpy.h",
];

pub fn main(args: &[String]) -> Result<()> {
    let mut args = Args::new(args);
    let check = args.switch("--check");
    let sdk = args.value("--wasi-sdk")?;
    if let Some(extra) = args.rest()?.first() {
        return Err(format!("python-runtime takes no argument `{extra}`"));
    }
    let sdk = wasi_sdk(sdk)?;
    let built = build(&sdk)?;
    let path = util::root().join(OUTPUT);
    if check {
        let committed = util::read(&path)?;
        if committed != built {
            return Err(format!(
                "{OUTPUT} is not what its sources build ({} bytes committed, {} built): run `cargo xtask \
                 python-runtime` and commit the result",
                committed.len(),
                built.len()
            ));
        }
        eprintln!("{OUTPUT} matches its sources ({} bytes)", built.len());
    } else {
        util::write(&path, &built)?;
        eprintln!("wrote {OUTPUT} ({} bytes)", built.len());
    }
    Ok(())
}

/// The wasi-sdk root to build with, checked to be the pinned release.
fn wasi_sdk(flag: Option<String>) -> Result<PathBuf> {
    let root = match flag.or_else(|| std::env::var(ENV_WASI_SDK).ok().filter(|v| !v.is_empty())) {
        Some(dir) => PathBuf::from(dir),
        None => cache_dir()?.join(format!("wasi-sdk-{WASI_SDK_MAJOR}")),
    };
    let version = util::read_text(&root.join("VERSION")).map_err(|e| {
        format!("no wasi-sdk at {} ({e}): run `cargo run -p ibc-cli -- toolchain install`, or pass --wasi-sdk or set {ENV_WASI_SDK}", root.display())
    })?;
    let version = version.lines().next().unwrap_or("").trim();
    // `33.0`, or a build of it such as `33.0+m`.
    let pinned = version == WASI_SDK_VERSION
        || version
            .strip_prefix(WASI_SDK_VERSION)
            .is_some_and(|rest| rest.starts_with('+'));
    if !pinned {
        return Err(format!(
            "wasi-sdk at {} is {version}, but the runtime is built with {WASI_SDK_VERSION}",
            root.display()
        ));
    }
    Ok(root)
}

/// The per-user cache directory of `ibc`, as apps/cli/src/toolchain finds it.
fn cache_dir() -> Result<PathBuf> {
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
    base.map(|b| b.join("ibc")).ok_or_else(|| {
        format!("no per-user cache directory: pass --wasi-sdk or set {ENV_WASI_SDK}")
    })
}

/// Flags of every compilation and of the link.
fn c_flags(sdk: &Path) -> Vec<String> {
    vec![
        "--target=wasm32-wasip1".into(),
        format!(
            "--sysroot={}",
            sdk.join("share").join("wasi-sysroot").display()
        ),
        "-std=gnu11".into(),
        // `#embed` (C23) pulls ibc.py into main.c; clang takes it in C11 mode as an extension.
        "-Wno-c23-extensions".into(),
        "-O2".into(),
        "-DNDEBUG".into(),
        "-mbulk-memory".into(),
        // No files, sockets or processes: the runner gives a bot none.
        "-DPK_ENABLE_OS=0".into(),
        // pocketpy's `time.process_time` uses `clock()`, which WASI offers only emulated (through
        // `clock_time_get`, which the runner provides).
        "-D_WASI_EMULATED_PROCESS_CLOCKS".into(),
        format!("-DIBC_PY_BUNDLE_BYTES={BUNDLE_BYTES}"),
    ]
}

/// Run wasi-sdk's clang in `cwd`, the environment cleared of what could add flags or paths.
fn clang(sdk: &Path, cwd: &Path, args: &[String]) -> Result<()> {
    let mut cmd = Command::new(sdk.join("bin").join(util::exe_name("clang", cfg!(windows))));
    cmd.current_dir(cwd).args(args).stdin(Stdio::null());
    for var in [
        "CPATH",
        "C_INCLUDE_PATH",
        "LIBRARY_PATH",
        "CCC_OVERRIDE_OPTIONS",
        "CLANG_CONFIG_FILE_SYSTEM_DIR",
        "SOURCE_DATE_EPOCH",
    ] {
        cmd.env_remove(var);
    }
    util::run(&mut cmd)
}

/// Compile and link the runtime in a scratch directory under `out/` and return the module's bytes.
fn build(sdk: &Path) -> Result<Vec<u8>> {
    let work = util::root().join("out").join("python-runtime");
    if work.exists() {
        std::fs::remove_dir_all(&work).map_err(|e| format!("{}: {e}", work.display()))?;
    }
    for src in SOURCES {
        let text = util::read_text(&util::root().join(src))?;
        let name = src.rsplit('/').next().unwrap_or(src);
        util::write(&work.join(name), text.replace("\r\n", "\n").as_bytes())?;
    }
    // One translation unit: main.c includes pocketpy.c, whose internals its import hook uses.
    let mut args = c_flags(sdk);
    args.extend(
        [
            "main.c",
            "-lwasi-emulated-process-clocks",
            // A reactor: `_initialize` (the C constructors) and `ibc_py_init` run when `ibc build` takes
            // the snapshot, and main.c exports its own `_start`, which the runner calls.
            "-mexec-model=reactor",
            // The bot's files go in here, and `ibc build` finds it by these exports.
            "-Wl,--export=ibc_py_bundle",
            "-Wl,--export=ibc_py_bundle_capacity",
        ]
        .map(String::from),
    );
    args.push(format!("-Wl,-z,stack-size={STACK_BYTES}"));
    // wasi-libc's DWARF goes (nothing here is compiled with -g); the name section stays, for `ibc build
    // --debug`, and a release build drops it. Never let a wasm-opt that happens to be on PATH rewrite the
    // module: fuel use must not depend on it.
    args.extend(["-Wl,--strip-debug", "--no-wasm-opt", "-o", "runtime.wasm"].map(String::from));
    clang(sdk, &work, &args)?;
    util::read(&work.join("runtime.wasm"))
}

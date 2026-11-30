//! Python bots: `src/main.py` and any other `src/**/*.py`, run by pocketpy (a small Python interpreter in
//! C, vendored under `sdk/python/vendor`) compiled with wasi-sdk's clang for `wasm32-wasip1`.
//!
//! The runtime (`sdk/python/runtime`: the turn loop and the `ibc` module) and pocketpy are embedded in this
//! binary (`game::python_runtime`). They do not depend on the bot, so they are compiled once into objects
//! in the per-user cache, keyed by their content, the flags and the wasi-sdk version. A build then only
//! turns the bot's sources into a generated C file (`.ibc/build/bot_sources.c`: module path -> source
//! text), compiles that and links: seconds, not the minute pocketpy takes.
//!
//! Bots see the `ibc` module and the `turn(state)` entry point, never the interpreter, so a different
//! runtime (CPython) can replace this one without changing a bot.

mod imports;

use crate::{game, toolchain};
use anyhow::{bail, Context, Result};
use std::fmt::Write as _;
use std::path::{Path, PathBuf};
use std::process::{Command, Stdio};

use super::cpp::TARGET;

/// Stack of a bot instance, the same as Rust and C++ bots get.
const STACK_BYTES: u32 = 1 << 20;
/// What the runtime's cache entries are named after: bump it when the way they are built changes in a
/// way the key does not see.
const CACHE_FORMAT: &str = "python-runtime-1";

/// Flags of every C compilation of the runtime and of the generated sources.
fn c_flags(sysroot: &Path) -> Vec<String> {
    vec![
        format!("--target={TARGET}"),
        format!("--sysroot={}", sysroot.display()),
        "-std=gnu11".into(),
        "-O2".into(),
        "-DNDEBUG".into(),
        "-mbulk-memory".into(),
        // No files, sockets or processes: the runner gives a bot none.
        "-DPK_ENABLE_OS=0".into(),
        // pocketpy's `time.process_time` uses `clock()`, which WASI offers only emulated (through
        // `clock_time_get`, which the runner provides).
        "-D_WASI_EMULATED_PROCESS_CLOCKS".into(),
    ]
}

/// Does `dir` hold a Python bot?
pub fn is_python_bot(dir: &Path) -> bool {
    dir.join("src").join("main.py").is_file()
}

/// A `.py` file of the bot: its path relative to `src/` (`/`-separated) and its text.
struct Source {
    path: String,
    text: String,
}

/// Every `.py` under `dir/src`, sorted by path, with `\r\n` read as `\n`.
fn sources(dir: &Path) -> Result<Vec<Source>> {
    fn walk(at: &Path, rel: &str, out: &mut Vec<Source>) -> Result<()> {
        for entry in std::fs::read_dir(at).with_context(|| format!("reading {}", at.display()))? {
            let entry = entry.with_context(|| format!("reading {}", at.display()))?;
            let (path, name) = (
                entry.path(),
                entry.file_name().to_string_lossy().into_owned(),
            );
            if name.starts_with('.') || name == "__pycache__" {
                continue;
            }
            let rel = if rel.is_empty() {
                name
            } else {
                format!("{rel}/{name}")
            };
            // `file_type` does not follow symlinks: a link to a parent directory cannot loop the walk.
            let kind = entry
                .file_type()
                .with_context(|| format!("reading {}", path.display()))?;
            if kind.is_dir() {
                walk(&path, &rel, out)?;
            } else if rel.ends_with(".py") {
                let text = std::fs::read_to_string(&path).with_context(|| {
                    format!("reading {} (Python sources must be UTF-8)", path.display())
                })?;
                if text.contains('\0') {
                    bail!("{} contains a NUL byte", path.display());
                }
                out.push(Source {
                    path: rel,
                    text: text.replace("\r\n", "\n"),
                });
            }
        }
        Ok(())
    }
    let mut out = Vec::new();
    walk(&dir.join("src"), "", &mut out)?;
    out.sort_by(|a, b| a.path.cmp(&b.path));
    Ok(out)
}

/// Refuse what the runtime cannot load: a module that shadows a built-in one, an import of a package
/// directory without `__init__.py`, an import of a module pocketpy does not have.
fn check_sources(sources: &[Source]) -> Result<()> {
    let local = imports::local_modules(sources.iter().map(|s| s.path.as_str()));
    let scanned: Vec<(&Source, Vec<imports::Import>)> = sources
        .iter()
        .map(|s| (s, imports::scan(&s.text)))
        .collect();
    let imported = |name: &str| {
        scanned
            .iter()
            .any(|(_, found)| found.iter().any(|i| i.module == name))
    };
    for name in &local {
        if name == imports::SDK_MODULE || imports::BUILTIN_MODULES.contains(&name.as_str()) {
            bail!("src/{name}: a bot module may not be named `{name}`, which is a built-in module; rename it");
        }
        let is_file = sources.iter().any(|s| s.path == format!("{name}.py"));
        let has_init = sources
            .iter()
            .any(|s| s.path == format!("{name}/__init__.py"));
        if !is_file && !has_init && imported(name) {
            bail!("src/{name}/ holds Python files but no __init__.py: add an empty one to import it as a package");
        }
    }
    let mut missing = Vec::new();
    for (source, found) in &scanned {
        for import in found {
            if !imports::available(&import.module, &local) {
                missing.push(format!(
                    "  src/{}:{}: {}",
                    source.path, import.line, import.module
                ));
            }
        }
    }
    if !missing.is_empty() {
        bail!(
            "these imports name modules a Python bot cannot use:\n{}\n\
             Bots run on pocketpy, a small Python interpreter: no third-party packages, and of the standard \
             library only {}. Your own modules go in src/. docs/SDK-PYTHON.md lists what is supported.",
            missing.join("\n"),
            imports::BUILTIN_MODULES.join(", ")
        );
    }
    Ok(())
}

/// `text` as a C string literal, one source line per literal line (adjacent literals concatenate).
fn c_string(text: &str) -> String {
    let mut out = String::from("\"");
    for byte in text.bytes() {
        match byte {
            b'\n' => out.push_str("\\n\"\n    \""),
            b'"' => out.push_str("\\\""),
            b'\\' => out.push_str("\\\\"),
            b' '..=b'~' if byte != b'?' => out.push(byte as char),
            // Octal, always three digits: never continues into the next character, unlike `\x`; `?` too,
            // so no trigraph ever forms.
            _ => write!(out, "\\{byte:03o}").unwrap(),
        }
    }
    out.push('"');
    out
}

/// The generated C file: the Python half of the `ibc` module and the bot's files, as `main.c` declares them.
fn generated_sources(prelude: &str, sources: &[Source]) -> String {
    let mut out = String::from(
        "// Generated by `ibc build` from src/**/*.py: do not edit.\n\
         typedef struct { const char* path; const char* source; } ibc_py_file;\n\n",
    );
    writeln!(
        out,
        "const char ibc_py_prelude[] =\n    {};\n",
        c_string(prelude)
    )
    .unwrap();
    out.push_str("const ibc_py_file ibc_py_files[] = {\n");
    for s in sources {
        writeln!(
            out,
            "  {{{},\n    {}}},",
            c_string(&s.path),
            c_string(&s.text)
        )
        .unwrap();
    }
    writeln!(out, "}};\nconst int ibc_py_file_count = {};", sources.len()).unwrap();
    out
}

/// Write `content` unless the file already holds it (keeps mtimes quiet for editors and build caches).
fn write_if_changed(path: &Path, content: &[u8]) -> Result<()> {
    if std::fs::read(path).ok().as_deref() != Some(content) {
        std::fs::write(path, content).with_context(|| format!("writing {}", path.display()))?;
    }
    Ok(())
}

/// Run clang with `args`, the build's environment cleared of what could add flags or paths.
fn clang(sdk: &toolchain::WasiSdk, cwd: &Path, args: &[String]) -> Result<()> {
    let mut cmd = Command::new(sdk.clang());
    cmd.current_dir(cwd).args(args);
    for var in [
        "CPATH",
        "C_INCLUDE_PATH",
        "LIBRARY_PATH",
        "CCC_OVERRIDE_OPTIONS",
        "CLANG_CONFIG_FILE_SYSTEM_DIR",
    ] {
        cmd.env_remove(var);
    }
    let status = cmd
        .stdin(Stdio::null())
        .stdout(Stdio::inherit())
        .stderr(Stdio::inherit())
        .status()
        .with_context(|| format!("running {}", sdk.clang().display()))?;
    if !status.success() {
        bail!("clang failed in {} ({status})", cwd.display());
    }
    Ok(())
}

/// The compiled runtime, `[main.o, pocketpy.o]`, from the per-user cache, compiling it the first time.
fn runtime_objects(sdk: &toolchain::WasiSdk) -> Result<[PathBuf; 2]> {
    let flags = c_flags(&sdk.sysroot());
    // The SDK's root as well as its version: an SDK without a VERSION file still gets its own entry.
    let mut key = format!(
        "{CACHE_FORMAT}\n{}\n{}\n{}\n",
        sdk.root.display(),
        sdk.version().unwrap_or_default(),
        flags.join(" ")
    );
    for (rel, content) in game::python_runtime() {
        write!(
            key,
            "{rel} {}\n",
            ibc_replay::sha256_hex(content.as_bytes())
        )
        .unwrap();
    }
    let hash = ibc_replay::sha256_hex(key.as_bytes());
    let dir = toolchain::cache_dir()?.join("python").join(&hash[..16]);
    let objects = [dir.join("main.o"), dir.join("pocketpy.o")];
    if objects.iter().all(|o| o.is_file()) {
        return Ok(objects);
    }
    // Compiled in a directory of this process's own, and each object renamed into place when complete:
    // a build that stops halfway, or runs beside another, never leaves or reads a partial file.
    let work = dir.join(format!("tmp-{}", std::process::id()));
    std::fs::create_dir_all(&work).with_context(|| format!("creating {}", work.display()))?;
    for (rel, content) in game::python_runtime() {
        let name = rel.rsplit('/').next().unwrap_or(rel);
        std::fs::write(work.join(name), content)
            .with_context(|| format!("writing {}", work.join(name).display()))?;
    }
    eprintln!(
        "compiling the Python runtime (once per ibc version) into {}",
        dir.display()
    );
    for (src, obj) in ["main.c", "pocketpy.c"].iter().zip(&objects) {
        let built = work.join(obj.file_name().unwrap());
        let mut args = flags.clone();
        args.extend(["-I.".into(), "-c".into(), src.to_string(), "-o".into()]);
        args.push(built.file_name().unwrap().to_string_lossy().into_owned());
        clang(sdk, &work, &args)?;
        std::fs::rename(&built, obj).with_context(|| format!("renaming {}", built.display()))?;
    }
    // Best effort: what is left is a few sources, and the next compile of this entry uses a new directory.
    let _ = std::fs::remove_dir_all(&work);
    Ok(objects)
}

/// Build the bot in `dir` and return the path of the linked wasm.
pub fn build(dir: &Path, release: bool) -> Result<PathBuf> {
    let sources = sources(dir)?;
    check_sources(&sources)?;
    let sdk = toolchain::locate().context("Python bots are built with wasi-sdk")?;
    let objects = runtime_objects(&sdk)?;

    let out_dir = dir.join(".ibc").join("build");
    std::fs::create_dir_all(&out_dir).with_context(|| format!("creating {}", out_dir.display()))?;
    let generated = generated_sources(game::python_prelude(), &sources);
    write_if_changed(&out_dir.join("bot_sources.c"), generated.as_bytes())?;

    let mut args = c_flags(&sdk.sysroot());
    args.push("bot_sources.c".into());
    args.extend(objects.iter().map(|o| o.display().to_string()));
    args.push("-lwasi-emulated-process-clocks".into());
    args.push(format!("-Wl,-z,stack-size={STACK_BYTES}"));
    if release {
        args.push("-Wl,--strip-all".into());
    }
    // Never let a wasm-opt that happens to be on PATH rewrite the module: fuel use must not depend on it.
    args.extend(["--no-wasm-opt".into(), "-o".into(), "bot.wasm".into()]);
    clang(&sdk, &out_dir, &args)?;
    Ok(out_dir.join("bot.wasm"))
}

#[cfg(test)]
mod tests {
    use super::*;

    fn source(path: &str, text: &str) -> Source {
        Source {
            path: path.into(),
            text: text.into(),
        }
    }

    #[test]
    fn c_strings_escape_everything_c_could_misread() {
        assert_eq!(c_string("a\"b\\c"), r#""a\"b\\c""#);
        assert_eq!(c_string("x\ny"), "\"x\\n\"\n    \"y\"");
        assert_eq!(c_string("é?\t1"), "\"\\303\\251\\077\\0111\"");
    }

    #[test]
    fn generated_sources_declare_what_the_runtime_reads() {
        let c = generated_sources(
            "P = 1\n",
            &[source("main.py", "def turn(s):\n    return 0\n")],
        );
        for want in [
            "const char ibc_py_prelude[]",
            "const ibc_py_file ibc_py_files[]",
            "\"main.py\"",
            "ibc_py_file_count = 1;",
        ] {
            assert!(c.contains(want), "{want} missing from:\n{c}");
        }
    }

    #[test]
    fn checks_name_the_offending_file_and_module() {
        let ok = [
            source("main.py", "import ibc\nimport math\nimport util\n"),
            source("util.py", ""),
        ];
        check_sources(&ok).unwrap();
        let bad = [source("main.py", "import ibc\n\nimport numpy as np\n")];
        let err = format!("{:#}", check_sources(&bad).unwrap_err());
        assert!(
            err.contains("src/main.py:3: numpy") && err.contains("docs/SDK-PYTHON.md"),
            "{err}"
        );
        let shadow = [source("main.py", ""), source("random.py", "")];
        assert!(format!("{:#}", check_sources(&shadow).unwrap_err()).contains("built-in module"));
        let package = [
            source("main.py", "import tactics.x\n"),
            source("tactics/x.py", ""),
        ];
        assert!(format!("{:#}", check_sources(&package).unwrap_err()).contains("__init__.py"));
        check_sources(&[source("main.py", ""), source("scratch/x.py", "")]).unwrap();
    }
}

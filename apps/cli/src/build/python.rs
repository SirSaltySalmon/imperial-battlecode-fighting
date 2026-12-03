//! Python bots: `src/main.py` and any other `src/**/*.py`, run by pocketpy (a small Python interpreter in
//! C, vendored under `sdk/python/vendor`).
//!
//! No compiler is involved. The interpreter, the turn loop and the `ibc` module are compiled once, by
//! `cargo xtask python-runtime`, into a wasm module that this binary embeds (`game::python_runtime`). A build
//! checks the bot's imports, writes its files into the module's memory and runs the module's start-up in
//! wasmtime: start the interpreter, load `ibc`, compile every file, import the standard modules the bot
//! names (`snapshot`). The module it writes starts from that state, so a match pays no fuel for any of it,
//! and is a function of this `ibc` and the bot's sources only.
//!
//! Bots see the `ibc` module and the `turn(state)` entry point, never the interpreter, so a different
//! runtime (CPython) can replace this one without changing a bot.

mod imports;
mod snapshot;

use crate::game::{self, TheGame};
use anyhow::{bail, Context, Result};
use ibc_replay::Game;
use std::path::{Path, PathBuf};
use wasm_encoder::{Module, RawSection};
use wasmparser::{Parser, Payload};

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

/// The bot as the runtime's `ibc_py_bundle` takes it (`sdk/python/runtime/main.c`): `path\0source\0` for
/// each file, in order, then an empty path; then `name\0` for each standard module to import ahead, then an
/// empty name.
fn bundle(sources: &[Source], modules: &[String]) -> Vec<u8> {
    let mut out = Vec::new();
    for s in sources {
        for part in [&s.path, &s.text] {
            out.extend_from_slice(part.as_bytes());
            out.push(0);
        }
    }
    out.push(0);
    for name in modules {
        out.extend_from_slice(name.as_bytes());
        out.push(0);
    }
    out.push(0);
    out
}

/// The standard modules the bot's files import, sorted: imported at build time, so their Python code is
/// compiled then and not during a match.
fn standard_imports(sources: &[Source]) -> Vec<String> {
    let mut out: Vec<String> = sources
        .iter()
        .flat_map(|s| imports::scan(&s.text))
        .map(|i| i.module)
        .filter(|m| imports::BUILTIN_MODULES.contains(&m.as_str()))
        .collect();
    out.sort();
    out.dedup();
    out
}

/// `wasm` without its custom sections (the name section, the producers): what a release build ships.
fn without_custom_sections(wasm: &[u8]) -> Result<Vec<u8>> {
    let mut module = Module::new();
    for payload in Parser::new(0).parse_all(wasm) {
        let payload = payload?;
        if matches!(payload, Payload::CustomSection(_)) {
            continue;
        }
        if let Some((id, range)) = payload.as_section() {
            module.section(&RawSection {
                id,
                data: &wasm[range.start as usize..range.end as usize],
            });
        }
    }
    Ok(module.finish())
}

/// The memory a Python bot may have under the built-in rules: the snapshot may not need more.
fn memory_cap() -> u64 {
    let limits = <TheGame as Game>::Rules::builtin().limits();
    limits.language("python").memory_cap(limits.memory_bytes)
}

/// The built module of a bot made of `sources`. `release` drops the custom sections; `--debug` keeps the
/// runtime's name section, so a trap inside the interpreter names its functions. Either way the code, and
/// so the fuel the bot uses, is the same.
fn built(sources: &[Source], release: bool) -> Result<Vec<u8>> {
    let bundle = bundle(sources, &standard_imports(sources));
    let wasm = snapshot::initialise(game::python_runtime(), &bundle, memory_cap())?;
    if release {
        without_custom_sections(&wasm)
    } else {
        Ok(wasm)
    }
}

/// Build the bot in `dir` and return the path of the built wasm.
pub fn build(dir: &Path, release: bool) -> Result<PathBuf> {
    let sources = sources(dir)?;
    check_sources(&sources)?;
    let wasm = built(&sources, release)?;
    let out_dir = dir.join(".ibc").join("build");
    std::fs::create_dir_all(&out_dir).with_context(|| format!("creating {}", out_dir.display()))?;
    let path = out_dir.join("bot.wasm");
    std::fs::write(&path, wasm).with_context(|| format!("writing {}", path.display()))?;
    Ok(path)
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
    fn the_bundle_is_files_then_modules() {
        let b = bundle(
            &[source("main.py", "x = 1\n"), source("p/__init__.py", "")],
            &["math".into()],
        );
        assert_eq!(b, b"main.py\0x = 1\n\0p/__init__.py\0\0\0math\0\0");
        let srcs = [source(
            "main.py",
            "import math\nimport ibc\nimport util\nimport math\n",
        )];
        assert_eq!(standard_imports(&srcs), ["math"]);
    }

    #[test]
    fn a_bot_is_built_initialised_and_the_same_every_time() {
        let files = [
            source(
                "main.py",
                "import ibc\nimport util\nimport heapq\n\ndef turn(s):\n    return ibc.IDLE\n",
            ),
            source("util.py", "X = 1\n"),
        ];
        let release = built(&files, true).unwrap();
        ibc_runner::check_wasm::<TheGame>(&release).unwrap();
        assert_eq!(built(&files, true).unwrap(), release, "deterministic");
        let mut exports = Vec::new();
        let mut custom = 0;
        for payload in Parser::new(0).parse_all(&release) {
            match payload.unwrap() {
                Payload::ExportSection(reader) => {
                    exports = reader
                        .into_iter()
                        .map(|e| e.unwrap().name.to_string())
                        .collect();
                }
                Payload::CustomSection(_) => custom += 1,
                _ => {}
            }
        }
        for gone in ["ibc_py_init", "_initialize"] {
            assert!(!exports.iter().any(|e| e == gone), "{gone} in {exports:?}");
        }
        assert!(exports.iter().any(|e| e == "_start"), "{exports:?}");
        assert_eq!(custom, 0, "a release build has no custom sections");
        let debug = built(&files, false).unwrap();
        assert!(
            debug.len() > release.len(),
            "--debug keeps the name section"
        );
        assert_eq!(without_custom_sections(&debug).unwrap(), release);
    }

    #[test]
    fn a_syntax_error_fails_the_build() {
        let files = [source(
            "main.py",
            "import ibc\n\ndef turn(s)\n    return 0\n",
        )];
        let err = format!("{:#}", built(&files, true).unwrap_err());
        assert!(
            err.contains("src/main.py does not compile") && err.contains("SyntaxError"),
            "{err}"
        );
    }

    #[test]
    fn sources_that_do_not_fit_are_an_error() {
        let big = "x = 1\n".repeat(50_000);
        let err = built(&[source("main.py", &big)], true).unwrap_err();
        assert!(
            format!("{err:#}").contains("more than the 262144"),
            "{err:#}"
        );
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

//! Python bots: `src/main.py` and any other `src/**/*.py`, run by pocketpy (a small Python interpreter in
//! C, vendored under `sdk/python/vendor`).
//!
//! No compiler is involved. The interpreter, the turn loop and the `ibc` module are compiled once, by
//! `cargo xtask python-runtime`, into a wasm module that this binary embeds (`game::python_runtime`). The
//! module reserves a zero-filled buffer, `ibc_py_bundle`, and exports its address; a build packs the bot's
//! files into it by appending one active data segment, which the module applies over the zeros when it is
//! instantiated. The result is a function of this `ibc` and the bot's sources only.
//!
//! Bots see the `ibc` module and the `turn(state)` entry point, never the interpreter, so a different
//! runtime (CPython) can replace this one without changing a bot.

mod imports;

use crate::game;
use anyhow::{anyhow, bail, Context, Result};
use std::path::{Path, PathBuf};
use wasm_encoder::{ConstExpr, DataCountSection, DataSection, Module, RawSection};
use wasmparser::{DataKind, ExternalKind, Operator, Parser, Payload, TypeRef};

/// The runtime's exports that locate the buffer: its address, and the address of its size (a `u32`).
const BUNDLE: &str = "ibc_py_bundle";
const BUNDLE_CAPACITY: &str = "ibc_py_bundle_capacity";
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

/// The bot's files as the runtime reads them (`ibc_py_bundle` in `sdk/python/runtime/main.c`):
/// `path\0source\0` for each, in order, then an empty path.
fn bundle(sources: &[Source]) -> Vec<u8> {
    let mut out = Vec::new();
    for s in sources {
        for part in [&s.path, &s.text] {
            out.extend_from_slice(part.as_bytes());
            out.push(0);
        }
    }
    out.push(0);
    out
}

/// Where the runtime's buffer is and how many bytes it holds.
struct Slot {
    address: u32,
    capacity: u32,
}

/// The value of the exported global `name`, an `i32.const` address.
fn exported_address(wasm: &[u8], name: &str) -> Result<u32> {
    let mut imported_globals = 0u32;
    let mut index = None;
    let mut globals = Vec::new();
    for payload in Parser::new(0).parse_all(wasm) {
        match payload? {
            Payload::ImportSection(reader) => {
                for import in reader.into_imports() {
                    if matches!(import?.ty, TypeRef::Global(_)) {
                        imported_globals += 1;
                    }
                }
            }
            Payload::GlobalSection(reader) => {
                for global in reader {
                    globals.push(global?.init_expr);
                }
            }
            Payload::ExportSection(reader) => {
                for export in reader {
                    let export = export?;
                    if export.name == name && export.kind == ExternalKind::Global {
                        index = Some(export.index);
                    }
                }
            }
            _ => {}
        }
    }
    let index = index.ok_or_else(|| anyhow!("the Python runtime exports no global `{name}`"))?;
    let expr = index
        .checked_sub(imported_globals)
        .and_then(|i| globals.get(i as usize))
        .ok_or_else(|| anyhow!("the Python runtime's `{name}` is not a global it defines"))?;
    match expr.get_operators_reader().read()? {
        Operator::I32Const { value } => Ok(value as u32),
        _ => bail!("the Python runtime's `{name}` is not a constant address"),
    }
}

/// The 4 bytes at `address` in the module's initial memory, little-endian, from its active data segments.
fn initial_u32(wasm: &[u8], address: u32) -> Result<u32> {
    for payload in Parser::new(0).parse_all(wasm) {
        let Payload::DataSection(reader) = payload? else {
            continue;
        };
        for data in reader {
            let data = data?;
            let DataKind::Active {
                memory_index: 0,
                offset_expr,
            } = data.kind
            else {
                continue;
            };
            let Operator::I32Const { value } = offset_expr.get_operators_reader().read()? else {
                continue;
            };
            let at = (address as usize).checked_sub(value as u32 as usize);
            if let Some(bytes) = at.and_then(|at| data.data.get(at..at + 4)) {
                return Ok(u32::from_le_bytes(bytes.try_into().unwrap()));
            }
        }
    }
    bail!("the Python runtime has no data at {address:#x}")
}

fn slot(runtime: &[u8]) -> Result<Slot> {
    let capacity_at = exported_address(runtime, BUNDLE_CAPACITY)?;
    Ok(Slot {
        address: exported_address(runtime, BUNDLE)?,
        capacity: initial_u32(runtime, capacity_at)?,
    })
}

/// `runtime` with `bundle` written into its buffer: every section as it was, the data section with one
/// more active segment (and the data count, if there is one, counting it). `keep_custom` keeps the custom
/// sections (the name section: function names in a trap's backtrace); otherwise they are dropped.
fn with_bundle(runtime: &[u8], bundle: &[u8], keep_custom: bool) -> Result<Vec<u8>> {
    let slot = slot(runtime)?;
    if bundle.len() > slot.capacity as usize {
        bail!(
            "the bot's Python sources take {} bytes, more than the {} a Python bot can hold: make them \
             smaller (every line also costs start-up fuel)",
            bundle.len(),
            slot.capacity
        );
    }
    let mut module = Module::new();
    let mut added = false;
    for payload in Parser::new(0).parse_all(runtime) {
        let payload = payload?;
        let Some((id, range)) = payload.as_section() else {
            continue;
        };
        let body = &runtime[range.start as usize..range.end as usize];
        match payload {
            Payload::CustomSection(_) if !keep_custom => {}
            Payload::DataCountSection { count, .. } => {
                module.section(&DataCountSection { count: count + 1 });
            }
            Payload::DataSection(reader) => {
                let mut data = DataSection::new();
                for segment in reader {
                    let segment = segment?;
                    data.raw(&runtime[segment.range.start as usize..segment.range.end as usize]);
                }
                data.active(
                    0,
                    &ConstExpr::i32_const(slot.address as i32),
                    bundle.iter().copied(),
                );
                module.section(&data);
                added = true;
            }
            _ => {
                module.section(&RawSection { id, data: body });
            }
        }
    }
    if !added {
        bail!("the Python runtime has no data section");
    }
    Ok(module.finish())
}

/// Build the bot in `dir` and return the path of the built wasm. `release` drops the runtime's name
/// section; `--debug` keeps it, so a trap inside the interpreter names its functions. Either way the code,
/// and so the fuel the bot uses, is the same.
pub fn build(dir: &Path, release: bool) -> Result<PathBuf> {
    let sources = sources(dir)?;
    check_sources(&sources)?;
    let wasm = with_bundle(game::python_runtime(), &bundle(&sources), !release)?;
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
    fn the_bundle_is_paths_and_sources_then_an_empty_path() {
        let b = bundle(&[source("main.py", "x = 1\n"), source("p/__init__.py", "")]);
        assert_eq!(b, b"main.py\0x = 1\n\0p/__init__.py\0\0\0");
    }

    #[test]
    fn the_runtime_has_a_buffer_and_a_bot_goes_into_it() {
        let runtime = game::python_runtime();
        let slot = slot(runtime).unwrap();
        assert_eq!(slot.capacity, 256 * 1024);
        let files = bundle(&[source("main.py", "def turn(s):\n    return 0\n")]);
        let built = with_bundle(runtime, &files, false).unwrap();
        // The appended segment is the last of the data section and carries the bundle at the buffer.
        let mut last = None;
        let mut custom = 0;
        for payload in Parser::new(0).parse_all(&built) {
            match payload.unwrap() {
                Payload::DataSection(reader) => last = reader.into_iter().last(),
                Payload::CustomSection(_) => custom += 1,
                _ => {}
            }
        }
        let last = last.unwrap().unwrap();
        assert_eq!(last.data, &files[..]);
        assert!(matches!(
            last.kind,
            DataKind::Active {
                memory_index: 0,
                ..
            }
        ));
        assert_eq!(custom, 0, "a release build has no custom sections");
        assert_eq!(slot.address, exported_address(&built, BUNDLE).unwrap());
        ibc_runner::check_wasm::<game::TheGame>(&built).unwrap();
        let debug = with_bundle(runtime, &files, true).unwrap();
        assert!(debug.len() > built.len(), "--debug keeps the name section");
        assert_eq!(with_bundle(runtime, &files, false).unwrap(), built);
    }

    #[test]
    fn sources_that_do_not_fit_are_an_error() {
        let runtime = game::python_runtime();
        let big = "x = 1\n".repeat(50_000);
        let err = with_bundle(runtime, &bundle(&[source("main.py", &big)]), false).unwrap_err();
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

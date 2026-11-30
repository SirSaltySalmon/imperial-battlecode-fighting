//! The C++ SDK checked against the game. `sdk/cpp/ibc.h` mirrors the ABI crate between its "ABI mirror"
//! markers: every constant with its type and value, every record with its fields in order and its size. The
//! header also declares every host import once. Where wasi-sdk is present, both bot templates build with and
//! without exceptions, warning-free, into modules the runner accepts.

use crate::build::cpp::{build, CONFIG_FILE, TARGET};
use crate::game::{bot_files, Template, TheGame};
use crate::new::Lang;
use crate::toolchain;
use std::collections::BTreeMap;
use std::path::{Path, PathBuf};
use std::process::Command;
use the_game::abi;

const RUST_ABI: &str = include_str!("../abi/src/lib.rs");
const HEADER: &str = include_str!("../../sdk/cpp/ibc.h");
const MIRROR_BEGIN: &str = "// ==== ABI mirror ====";
const MIRROR_END: &str = "// ==== end of ABI mirror ====";

/// The part of the header that mirrors the ABI crate.
fn mirror() -> &'static str {
    let (_, rest) = HEADER
        .split_once(MIRROR_BEGIN)
        .expect("ibc.h has no ABI mirror marker");
    let (block, _) = rest
        .split_once(MIRROR_END)
        .expect("ibc.h has no end of ABI mirror marker");
    block
}

/// A value with integers and `a << b` evaluated and lists as `[a, b]`; anything else is kept as text.
fn value(rhs: &str) -> String {
    let int = |s: &str| s.trim().replace('_', "").parse::<i128>().ok();
    let rhs = rhs.trim();
    if let Some(inner) = rhs
        .strip_prefix('[')
        .and_then(|r| r.strip_suffix(']'))
        .or_else(|| rhs.strip_prefix('{').and_then(|r| r.strip_suffix('}')))
    {
        let items: Vec<String> = inner
            .split(',')
            .map(value)
            .filter(|s| !s.is_empty())
            .collect();
        return format!("[{}]", items.join(", "));
    }
    match rhs.split_once("<<") {
        Some((a, b)) => match (int(a), int(b)) {
            (Some(a), Some(b)) => (a << b).to_string(),
            _ => rhs.to_string(),
        },
        None => int(rhs).map_or(rhs.to_string(), |v| v.to_string()),
    }
}

/// The C++ spelling of a Rust constant's type.
fn cpp_type(rust: &str) -> String {
    let rust = rust.trim();
    if let Some(inner) = rust.strip_prefix('[').and_then(|r| r.strip_suffix(']')) {
        let (elem, n) = inner.split_once(';').expect("array type without a length");
        return format!("{}[{}]", cpp_type(elem), n.trim());
    }
    match rust {
        "i32" => "int32_t",
        "u32" => "uint32_t",
        "u64" => "uint64_t",
        "usize" => "size_t",
        "&str" => "std::string_view",
        other => panic!("teach this test (and ibc.h) the C++ spelling of {other}"),
    }
    .to_string()
}

/// `(decl, value)` of every item in `text` that starts a line with `prefix`, up to the `;` after its `=`.
fn items<'a>(text: &'a str, prefix: &str) -> Vec<(&'a str, &'a str)> {
    let mut out = Vec::new();
    for (i, _) in text.match_indices(prefix) {
        if i > 0 && !text[..i].ends_with('\n') {
            continue;
        }
        let item = &text[i + prefix.len()..];
        let eq = item.find('=').expect("constant without a value");
        let end = eq + item[eq..].find(';').expect("constant without a `;`");
        out.push((&item[..eq], &item[eq + 1..end]));
    }
    out
}

/// `pub const NAME: T = V;` of the Rust crate, as name -> (C++ type, value).
fn rust_consts() -> BTreeMap<String, (String, String)> {
    items(RUST_ABI, "pub const ")
        .into_iter()
        .map(|(decl, rhs)| {
            let (name, ty) = decl.split_once(':').expect("constant without a type");
            (name.trim().to_string(), (cpp_type(ty), value(rhs)))
        })
        .collect()
}

/// `inline constexpr T NAME = V;` of the header's mirror, as name -> (type, value).
fn cpp_consts() -> BTreeMap<String, (String, String)> {
    let mut out = BTreeMap::new();
    for (decl, rhs) in items(mirror(), "inline constexpr ") {
        let (ty, name) = decl
            .trim()
            .rsplit_once(' ')
            .expect("constant without a name");
        let (name, ty) = match name.split_once('[') {
            Some((n, len)) => (n, format!("{ty}[{len}")),
            None => (name, ty.to_string()),
        };
        let old = out.insert(name.to_string(), (ty, value(rhs)));
        assert!(old.is_none(), "ibc.h defines {name} twice");
    }
    out
}

/// A field as both sides spell it: `pos`, `cost[ACTION_COUNT]`, `me: RobotInfo`.
fn field(name: &str, ty: &str) -> String {
    match ty {
        "i32" | "int32_t" => name.to_string(),
        _ => format!("{name}: {ty}"),
    }
}

/// `pub struct` records of the Rust crate, as name -> fields.
fn rust_records() -> BTreeMap<String, Vec<String>> {
    let mut out = BTreeMap::new();
    let mut current: Option<(String, Vec<String>)> = None;
    for line in RUST_ABI.lines() {
        if let Some(rest) = line.strip_prefix("pub struct ") {
            current = Some((rest.trim_end_matches('{').trim().to_string(), Vec::new()));
        } else if line.starts_with('}') {
            if let Some((name, fields)) = current.take() {
                out.insert(name, fields);
            }
        } else if let (Some((_, fields)), Some(rest)) =
            (current.as_mut(), line.trim().strip_prefix("pub "))
        {
            let (name, ty) = rest
                .trim_end_matches(',')
                .split_once(':')
                .expect("field without a type");
            let ty = ty.trim();
            fields.push(match ty.strip_prefix("[i32; ") {
                Some(n) => format!("{name}[{}]", n.trim_end_matches(']')),
                None => field(name, ty),
            });
        }
    }
    out
}

/// Records of the header's mirror, as name -> (fields, the size its `static_assert` claims). Fields are the
/// declarations directly inside a struct; member functions (anything with a `(`) are skipped.
fn cpp_records() -> BTreeMap<String, (Vec<String>, usize)> {
    let mut out: BTreeMap<String, (Vec<String>, usize)> = BTreeMap::new();
    let mut current: Option<(String, Vec<String>)> = None;
    let mut depth = 0usize;
    for line in mirror().lines() {
        let code = line.split("//").next().unwrap().trim();
        let at = depth;
        depth = depth + code.matches('{').count() - code.matches('}').count();
        if let Some(rest) = code.strip_prefix("struct ") {
            current = Some((rest.trim_end_matches('{').trim().to_string(), Vec::new()));
        } else if let Some(rest) = code.strip_prefix("static_assert(sizeof(") {
            let (name, size) = rest
                .split_once(") == ")
                .expect("static_assert(sizeof(T) == N);");
            out.get_mut(name)
                .expect("static_assert before its struct")
                .1 = size.trim_end_matches(");").parse().unwrap();
        } else if code == "};" && at == 1 {
            // Also the end of a constant's initializer list, outside any struct.
            if let Some((name, fields)) = current.take() {
                out.insert(name, (fields, 0));
            }
        } else if let (Some((_, fields)), 1, false) = (current.as_mut(), at, code.is_empty()) {
            if code.contains('(') || code.contains('{') || code.contains('}') {
                continue;
            }
            let decl = code.strip_suffix(';').unwrap_or_else(|| {
                panic!("a record field is one `type name;` per line, found `{code}`")
            });
            let (ty, name) = decl.rsplit_once(' ').expect("field without a type");
            fields.push(field(name, ty.trim()));
        }
    }
    out
}

#[test]
fn header_constants_match_the_abi_crate() {
    let (rust, cpp) = (rust_consts(), cpp_consts());
    assert!(rust.len() > 30, "the parser lost the Rust constants");
    for (name, want) in &rust {
        assert_eq!(
            cpp.get(name),
            Some(want),
            "sdk/cpp/ibc.h: {name} is missing or differs from game/abi"
        );
    }
    for name in cpp.keys() {
        assert!(
            rust.contains_key(name),
            "sdk/cpp/ibc.h: {name} is in the ABI mirror but not in game/abi"
        );
    }
    // The parsers read values, not just text: spot-check them against the compiled crate.
    assert_eq!(cpp["O_KO"].1, abi::O_KO.to_string());
    assert_eq!(cpp["ERR_NOT_ALLOWED"].1, abi::ERR_NOT_ALLOWED.to_string());
    assert_eq!(cpp["A_BACK"].1, abi::A_BACK.to_string());
    assert_eq!(cpp["ABI_VERSION"].1, abi::ABI_VERSION.to_string());
    let names = format!("[\"{}\"]", abi::OUTCOME_NAMES.join("\", \""));
    assert_eq!(cpp["OUTCOME_NAMES"].1, names);
}

#[test]
fn header_records_match_the_abi_crate() {
    use std::mem::size_of;
    let real = BTreeMap::from([
        ("RobotInfo", size_of::<abi::RobotInfo>()),
        ("State", size_of::<abi::State>()),
        ("TurnRecord", size_of::<abi::TurnRecord>()),
        ("Rules", size_of::<abi::Rules>()),
    ]);
    let (rust, cpp) = (rust_records(), cpp_records());
    assert_eq!(
        rust.keys().map(String::as_str).collect::<Vec<_>>(),
        real.keys().copied().collect::<Vec<_>>(),
        "game/abi has records this test does not size"
    );
    assert_eq!(
        cpp.keys().collect::<Vec<_>>(),
        rust.keys().collect::<Vec<_>>(),
        "sdk/cpp/ibc.h: the set of records differs from game/abi"
    );
    for (name, fields) in &rust {
        let (cpp_fields, asserted) = &cpp[name];
        assert_eq!(
            cpp_fields, fields,
            "sdk/cpp/ibc.h: the fields of {name} differ from game/abi"
        );
        assert_eq!(
            *asserted,
            real[name.as_str()],
            "sdk/cpp/ibc.h: static_assert(sizeof({name})) is wrong or missing"
        );
    }
}

#[test]
fn header_declares_every_host_import() {
    let imports = ibc_runner::import_names::<TheGame>();
    for name in &imports {
        let decl = format!("IBC_IMPORT({name})");
        assert_eq!(
            HEADER.matches(&decl).count(),
            1,
            "sdk/cpp/ibc.h must declare {decl} exactly once"
        );
    }
    let declared = HEADER.matches("IBC_IMPORT(").count() - 1; // the #define
    assert_eq!(
        declared,
        imports.len(),
        "sdk/cpp/ibc.h declares an unknown import"
    );
    assert!(HEADER.contains(&format!("import_module(\"{}\")", abi::IMPORT_MODULE)));
    assert!(HEADER.contains("import_name(\"random_get\")"));
    assert!(ibc_runner::WASI_IMPORTS.contains(&"random_get"));
}

fn repo() -> PathBuf {
    Path::new(env!("CARGO_MANIFEST_DIR")).join("../..")
}

/// Write a template bot into `dir`, with exceptions on or off.
fn write_bot(dir: &Path, template: Template, exceptions: bool) {
    for (rel, content) in bot_files("sdk-test", Lang::Cpp, template) {
        let path = dir.join(rel);
        std::fs::create_dir_all(path.parent().unwrap()).unwrap();
        std::fs::write(path, content).unwrap();
    }
    let config = format!("[cpp]\nexceptions = {exceptions}\n");
    std::fs::write(dir.join(CONFIG_FILE), config).unwrap();
}

/// Needs wasi-sdk: skipped, with a note, where `ibc toolchain status` would fail. Under CI it fails instead,
/// so the C++ SDK cannot go uncompiled there.
#[test]
fn templates_build_warning_free_when_toolchain_present() {
    let Ok(sdk) = toolchain::locate() else {
        assert!(
            std::env::var_os("CI").is_none(),
            "CI must have wasi-sdk: run `ibc toolchain install` before the tests"
        );
        eprintln!("skipped: no wasi-sdk (set IBC_WASI_SDK or run `ibc toolchain install`)");
        return;
    };
    let scratch = std::env::temp_dir().join(format!("ibc-cpp-sdk-test-{}", std::process::id()));
    for template in [Template::Starter, Template::Example] {
        for exceptions in [false, true] {
            let dir = scratch.join(format!("{template:?}-{exceptions}"));
            write_bot(&dir, template, exceptions);
            let eh: &[&str] = if exceptions {
                &["-fwasm-exceptions", "-mllvm", "-wasm-use-legacy-eh=false"]
            } else {
                &["-fno-exceptions"]
            };
            let status = Command::new(sdk.clangxx())
                .current_dir(&dir)
                .arg(format!("--target={TARGET}"))
                .arg(format!("--sysroot={}", sdk.sysroot().display()))
                .args(["-std=c++20", "-fsyntax-only", "-Wall", "-Wextra", "-Werror"])
                .arg(format!("-I{}", repo().join("sdk/cpp").display()))
                .args(eh)
                .arg("src/main.cpp")
                .status()
                .unwrap();
            assert!(
                status.success(),
                "{template:?} (exceptions {exceptions}) has warnings"
            );
            let wasm = std::fs::read(build(&dir, true).unwrap()).unwrap();
            ibc_runner::check_wasm::<TheGame>(&wasm).unwrap();
            assert!(
                wasm.len() < 64 << 10,
                "{template:?} grew to {} bytes: did something pull in iostream or printf?",
                wasm.len()
            );
        }
    }
    std::fs::remove_dir_all(&scratch).ok();
}

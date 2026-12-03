//! Duel's participant kit, made from the files `participant_kit_files.rs` lists: what `ibc init` writes
//! under a workspace's `sdk/` (the SDK crates, the C++ header, the Python module, the docs and the rules)
//! and the bots `ibc new` renders.

use crate::embedded::{file, under, KitFile};
use crate::new::Lang;

/// The file extension the platform's map commands use. Duel has no maps.
pub const MAP_EXT: &str = "ibcmap";
/// The participant guide `ibc init` points to.
pub const GUIDE: &str = "sdk/docs/PARTICIPANTS.md";
/// The SDK's crate names (with `-` read as `_`): no bot may take one.
pub const SDK_CRATES: &[&str] = &["ibc", "ibc_abi"];
const TEMPLATES: &str = "game/cli/templates";

/// The SDK crate's manifest. It depends on the ABI crate by path; in a workspace that sits next to it.
fn sdk_manifest() -> String {
    let (from, to) = ("\"../../game/abi\"", "\"../abi\"");
    let text = file("sdk/rust/Cargo.toml");
    assert!(
        text.contains(from),
        "sdk/rust/Cargo.toml no longer names {from}"
    );
    text.replace(from, to)
}

/// The ABI crate's manifest inherits from the repo workspace; a vendored copy states the values itself and
/// is its own workspace, so cargo never goes looking for a parent one.
fn standalone_abi_manifest() -> String {
    let edition = file("sdk/rust/Cargo.toml")
        .lines()
        .find(|l| l.starts_with("edition"))
        .expect("sdk/rust/Cargo.toml states its edition")
        .to_string();
    let mut out = String::new();
    for line in file("game/abi/Cargo.toml").lines() {
        let line = match line.split_once(".workspace = true") {
            Some(("version", _)) => format!("version = \"{}\"", env!("CARGO_PKG_VERSION")),
            Some(("license", _)) => format!("license = \"{}\"", env!("CARGO_PKG_LICENSE")),
            Some(("edition", _)) => edition.clone(),
            _ => line.to_string(),
        };
        out.push_str(&line);
        out.push('\n');
    }
    out.push_str("\n[workspace]\n");
    out
}

/// The C++ SDK headers, as (file name, content): `ibc build` writes them into a C++ bot's `.ibc/include`.
pub fn cpp_headers() -> impl Iterator<Item = (&'static str, &'static str)> {
    under("sdk/cpp").filter(|(r, _)| r.ends_with(".h"))
}

/// The C sources of the Python runtime, as (path under `sdk/python`, content): the turn loop and pocketpy.
/// `ibc build` compiles them once per version into its cache (`build::python`).
pub fn python_runtime() -> impl Iterator<Item = (&'static str, &'static str)> {
    under("sdk/python").filter(|(r, _)| {
        (r.starts_with("runtime/") || r.starts_with("vendor/"))
            && (r.ends_with(".c") || r.ends_with(".h"))
    })
}

/// The Python half of the `ibc` module, which `ibc build` embeds in every Python bot.
pub fn python_prelude() -> &'static str {
    file("sdk/python/runtime/ibc.py")
}

/// A kit file that is a copy of the repo file `source`.
fn copy(path: String, source: &str) -> KitFile {
    KitFile {
        path,
        content: file(source).to_string(),
        source: Some(source.to_string()),
    }
}

/// Everything `ibc init` writes under `sdk/` except the marker, sorted by path: the Rust SDK and ABI
/// crates, the C++ header, the Python module (for reading: `ibc build` embeds its own copy) and
/// pocketpy's licence, each SDK's README, and under `sdk/docs/` the participant docs, the ruleset of this
/// patch (the engine uses its built-in copy, so editing it changes nothing) and the brief for coding
/// agents.
pub fn sdk_files() -> Vec<KitFile> {
    let mut out = Vec::new();
    for (rel, _) in under("sdk/rust").filter(|(r, _)| r.starts_with("src/") || *r == "README.md") {
        out.push(copy(format!("sdk/rust/{rel}"), &format!("sdk/rust/{rel}")));
    }
    out.push(KitFile {
        path: "sdk/rust/Cargo.toml".into(),
        content: sdk_manifest(),
        source: Some("sdk/rust/Cargo.toml".into()),
    });
    for (rel, _) in under("game/abi").filter(|(r, _)| r.starts_with("src/")) {
        out.push(copy(format!("sdk/abi/{rel}"), &format!("game/abi/{rel}")));
    }
    out.push(KitFile {
        path: "sdk/abi/Cargo.toml".into(),
        content: standalone_abi_manifest(),
        source: Some("game/abi/Cargo.toml".into()),
    });
    for (rel, _) in cpp_headers() {
        out.push(copy(format!("sdk/cpp/{rel}"), &format!("sdk/cpp/{rel}")));
    }
    out.push(copy("sdk/cpp/README.md".into(), "sdk/cpp/README.md"));
    out.push(copy(
        "sdk/python/ibc.py".into(),
        "sdk/python/runtime/ibc.py",
    ));
    out.push(copy("sdk/python/README.md".into(), "sdk/python/README.md"));
    out.push(copy(
        "sdk/python/pocketpy-LICENSE".into(),
        "sdk/python/vendor/LICENSE",
    ));
    for (rel, _) in under("docs") {
        out.push(copy(format!("sdk/docs/{rel}"), &format!("docs/{rel}")));
    }
    for (rel, _) in under("rules") {
        out.push(copy(format!("sdk/docs/{rel}"), &format!("rules/{rel}")));
    }
    out.push(copy(
        "sdk/docs/AGENTS.md".into(),
        &format!("{TEMPLATES}/AGENTS.md"),
    ));
    out.sort_by(|a, b| a.path.cmp(&b.path));
    out
}

/// The bundled map pool, as (file name, content). Duel has no maps.
pub fn maps() -> impl Iterator<Item = (&'static str, &'static str)> {
    std::iter::empty()
}

/// The starter bot of each language: the reference bot of that name under `bots/`, and its files as (source
/// file in the repo, path under `bots/NAME/`). The three are one bot written three times. `ibc init` writes
/// each under its own name and `ibc new NAME --lang L` as `bots/NAME`: there the bot's directory is named
/// anew wherever a file names it (`bots/rust-starter` in a comment), a Rust bot's `Cargo.toml` gets the
/// bot's name as its package name, and a `Cargo.lock` is made for it.
const STARTERS: &[(Lang, &str, &[(&str, &str)])] = &[
    (
        Lang::Rust,
        "rust-starter",
        &[
            ("bots/rust-starter/Cargo.toml", "Cargo.toml"),
            ("bots/rust-starter/src/main.rs", "src/main.rs"),
        ],
    ),
    (
        Lang::Cpp,
        "cpp-starter",
        &[
            ("bots/cpp-starter/compile_flags.txt", "compile_flags.txt"),
            ("bots/cpp-starter/src/main.cpp", "src/main.cpp"),
        ],
    ),
    (
        Lang::Python,
        "py-starter",
        &[("bots/py-starter/src/main.py", "src/main.py")],
    ),
];

/// `manifest` with its `[package] name` set to `name`.
fn renamed(manifest: &str, name: &str) -> String {
    let mut section = "";
    let mut out = String::with_capacity(manifest.len());
    for line in manifest.split_inclusive('\n') {
        let trimmed = line.trim();
        if trimmed.starts_with('[') {
            section = trimmed;
        }
        let is_name = section == "[package]"
            && trimmed
                .split_once('=')
                .is_some_and(|(k, _)| k.trim() == "name");
        match is_name {
            true => out.push_str(&format!(
                "name = \"{name}\"{}",
                if line.ends_with('\n') { "\n" } else { "" }
            )),
            false => out.push_str(line),
        }
    }
    out
}

/// A package of a manifest, as `Cargo.lock` lists it: (name, version, the names it depends on).
fn package(manifest: &str) -> (String, String, Vec<String>) {
    let t: toml::Table = toml::from_str(manifest).expect("a kit manifest parses");
    let field = |key: &str| t["package"][key].as_str().expect(key).to_string();
    // `[dependencies]` and every `[target.'cfg(..)'.dependencies]`.
    let mut sections = vec![&t];
    if let Some(targets) = t.get("target").and_then(|v| v.as_table()) {
        sections.extend(targets.values().filter_map(|v| v.as_table()));
    }
    let mut deps: Vec<String> = sections
        .iter()
        .filter_map(|s| s.get("dependencies")?.as_table())
        .flat_map(|deps| deps.keys().cloned())
        .collect();
    deps.sort();
    deps.dedup();
    (field("name"), field("version"), deps)
}

/// The `Cargo.lock` of a Rust bot with this manifest, as cargo writes it, so the first build leaves the
/// bot's files as they were. A bot depends on the SDK crates only, all by path, so nothing is downloaded.
fn lockfile(bot_manifest: &str) -> String {
    let mut packages: Vec<_> = [
        bot_manifest,
        sdk_manifest().as_str(),
        standalone_abi_manifest().as_str(),
    ]
    .map(package)
    .into();
    packages.sort();
    let mut out = String::from(
        "# This file is automatically @generated by Cargo.\n# It is not intended for manual editing.\nversion = 4\n",
    );
    for (name, version, deps) in &packages {
        out.push_str(&format!(
            "\n[[package]]\nname = \"{name}\"\nversion = \"{version}\"\n"
        ));
        if !deps.is_empty() {
            out.push_str("dependencies = [\n");
            for dep in deps {
                assert!(
                    packages.iter().any(|(n, _, _)| n == dep),
                    "{name} depends on {dep}, which a bot's Cargo.lock cannot list without a source"
                );
                out.push_str(&format!(" \"{dep}\",\n"));
            }
            out.push_str("]\n");
        }
    }
    out
}

/// The files of a new bot called `name` in `lang`, as (path relative to the bot directory, content),
/// sorted: the language's starter (`STARTERS`).
pub fn bot_files(name: &str, lang: Lang) -> Vec<(String, String)> {
    let (_, starter, sources) = STARTERS
        .iter()
        .find(|(l, _, _)| *l == lang)
        .expect("every language has a starter");
    let mut out: Vec<(String, String)> = sources
        .iter()
        .map(|(src, dest)| {
            let text = file(src).replace(&format!("bots/{starter}"), &format!("bots/{name}"));
            let text = match *dest == "Cargo.toml" {
                true => renamed(&text, name),
                false => text,
            };
            (dest.to_string(), text)
        })
        .collect();
    if let Some((_, manifest)) = out.iter().find(|(dest, _)| dest == "Cargo.toml") {
        let lock = lockfile(manifest);
        out.push(("Cargo.lock".into(), lock));
    }
    out.sort();
    out
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn vendored_manifests_point_inside_the_kit() {
        let files = sdk_files();
        let manifest = |p: &str| &files.iter().find(|f| f.path == p).unwrap().content;
        let sdk = manifest("sdk/rust/Cargo.toml");
        assert!(sdk.contains("path = \"../abi\"") && !sdk.contains("game/abi"));
        let abi = manifest("sdk/abi/Cargo.toml");
        let parsed: toml::Table = toml::from_str(abi).expect("vendored abi manifest parses");
        assert!(!abi.contains("workspace = true"), "{abi}");
        assert_eq!(parsed["package"]["name"].as_str(), Some("ibc-abi"));
        assert_eq!(
            parsed["package"]["version"].as_str(),
            Some(env!("CARGO_PKG_VERSION"))
        );
        assert!(parsed.contains_key("workspace"));
        for want in [
            "sdk/rust/src/lib.rs",
            "sdk/rust/README.md",
            "sdk/abi/src/lib.rs",
            "sdk/cpp/ibc.h",
            "sdk/cpp/README.md",
            "sdk/python/ibc.py",
            "sdk/python/README.md",
            "sdk/python/pocketpy-LICENSE",
            "sdk/docs/RULES.md",
            "sdk/docs/ABI.md",
            "sdk/docs/PARTICIPANTS.md",
            "sdk/docs/duel.toml",
            "sdk/docs/AGENTS.md",
            GUIDE,
        ] {
            assert!(files.iter().any(|f| f.path == want), "{want} missing");
        }
        assert!(files.iter().all(|f| f.path.starts_with("sdk/")));
        assert!(
            files.windows(2).all(|w| w[0].path < w[1].path),
            "sorted, unique"
        );
        assert_eq!(maps().count(), 0);
    }

    #[test]
    fn python_runtime_is_the_c_sources() {
        let names: Vec<_> = python_runtime().map(|(r, _)| r).collect();
        assert_eq!(
            names,
            ["runtime/main.c", "vendor/pocketpy.c", "vendor/pocketpy.h"]
        );
        assert!(python_prelude().contains("def state()"));
    }

    #[test]
    fn a_rust_bot_comes_locked_to_the_sdk() {
        let files = bot_files("my-bot", Lang::Rust);
        let lock: toml::Table = toml::from_str(&files[0].1).expect("Cargo.lock parses");
        let names: Vec<_> = lock["package"]
            .as_array()
            .unwrap()
            .iter()
            .map(|p| p["name"].as_str().unwrap())
            .collect();
        assert_eq!(names, ["ibc", "ibc-abi", "my-bot"]);
        assert_eq!(lock["version"].as_integer(), Some(4));
        assert_eq!(files[0].1, lockfile(&files[1].1));
    }

    #[test]
    fn renaming_touches_only_the_package_name() {
        let manifest = "[package]\nname = \"rust-starter\" # x\nversion = \"0.1.0\"\n\n[dependencies]\nname = { path = \"n\" }\n";
        assert_eq!(
            renamed(manifest, "mine"),
            manifest.replace("\"rust-starter\" # x", "\"mine\"")
        );
    }

    #[test]
    fn every_starter_renders_completely() {
        for &(lang, starter, sources) in STARTERS {
            let files = bot_files("my-bot", lang);
            assert!(files.len() >= sources.len());
            for (path, content) in &files {
                assert!(
                    !content.contains(&format!("bots/{starter}")),
                    "{lang:?} {path} still names the starter's directory"
                );
            }
            let own = bot_files(starter, lang);
            for (src, dest) in sources {
                let written = &own.iter().find(|(p, _)| p == dest).unwrap().1;
                assert_eq!(written, file(src), "{starter} is written as it is in bots/");
            }
            let names: Vec<_> = files.iter().map(|(p, _)| p.as_str()).collect();
            match lang {
                Lang::Rust => {
                    assert_eq!(&names[..2], ["Cargo.lock", "Cargo.toml"]);
                    assert!(names.contains(&"src/main.rs"), "{names:?}");
                    let manifest: toml::Table = toml::from_str(&files[1].1).unwrap();
                    assert_eq!(manifest["package"]["name"].as_str(), Some("my-bot"));
                    let dep = manifest["dependencies"]["ibc"]["path"].as_str();
                    assert_eq!(dep, Some("../../sdk/rust"));
                    let main = &files.iter().find(|(p, _)| p == "src/main.rs").unwrap().1;
                    assert!(main.contains("ibc::bot!("));
                }
                Lang::Cpp => {
                    assert_eq!(names, ["compile_flags.txt", "src/main.cpp"]);
                    assert!(files[0].1.contains("-I../../sdk/cpp"));
                    assert!(files[1].1.contains("IBC_BOT("));
                }
                Lang::Python => {
                    assert_eq!(names, ["src/main.py"]);
                    assert!(files[0].1.contains("def turn(state)"));
                }
            }
        }
    }
}

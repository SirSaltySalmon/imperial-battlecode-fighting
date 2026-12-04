//! `cargo xtask docs [--check]`
//!
//! Writes the generated pages in `docs/generated/` from their sources of truth, by computation rather than
//! by hand: the ruleset through the engine's own loader, the ABI and the SDK from their Rust source. Output is
//! deterministic (source order, no timestamps, LF), so `--check` can compare it with the committed files and
//! fail when someone changed a source without regenerating.
//!
//! The hand-written pages bundled into `llm.md` are optional: one that does not exist yet is left out and
//! named, so the generator never fails on a page another part of the project is still writing.

mod abi;
mod bundle;
mod md;
mod rules;
mod source;

use crate::util::{self, Args, Result};
use source::Module;
use std::path::Path;

/// Where the pages go, relative to the repository root.
pub const OUT_DIR: &str = "docs/generated";

const ABI: &str = "game/abi/src/lib.rs";
const ENGINE_RULES: &str = "game/engine/src/rules.rs";
const TOML: &str = "rules/duel.toml";
const SDK: &str = "sdk/rust/src/lib.rs";
/// Hand-written pages bundled into `llm.md` before the generated ones, in reading order.
const BEFORE: [&str; 3] = ["docs/GLOSSARY.md", "docs/RULES.md", "docs/ABI.md"];
/// Hand-written pages bundled after the generated ones.
const AFTER: [&str; 1] = ["docs/PARTICIPANTS.md"];

/// Every input file, read once with line ends normalised, so generation itself does no I/O.
pub struct Sources {
    files: Vec<(String, String)>,
}

fn read_normalised(root: &Path, rel: &str) -> Result<Option<String>> {
    match std::fs::read_to_string(root.join(rel)) {
        Ok(text) => Ok(Some(text.replace("\r\n", "\n"))),
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => Ok(None),
        Err(e) => Err(format!("{rel}: {e}")),
    }
}

impl Sources {
    pub fn load(root: &Path) -> Result<Sources> {
        let mut files = Vec::new();
        for rel in [ABI, ENGINE_RULES, TOML, SDK] {
            let text = read_normalised(root, rel)?.ok_or_else(|| format!("{rel}: not found"))?;
            files.push((rel.to_string(), text));
        }
        for rel in BEFORE.into_iter().chain(AFTER) {
            if let Some(text) = read_normalised(root, rel)? {
                files.push((rel.to_string(), text));
            }
        }
        Ok(Sources { files })
    }

    fn get(&self, rel: &str) -> &str {
        self.opt(rel)
            .unwrap_or_else(|| panic!("{rel} was not loaded"))
    }

    fn opt(&self, rel: &str) -> Option<&str> {
        self.files
            .iter()
            .find(|(p, _)| p == rel)
            .map(|(_, t)| t.as_str())
    }

    #[cfg(test)]
    fn set(&mut self, rel: &str, text: Option<String>) {
        self.files.retain(|(p, _)| p != rel);
        if let Some(text) = text {
            self.files.push((rel.to_string(), text));
        }
    }
}

/// One generated page: its path relative to the repository root and its full text.
pub struct Page {
    pub path: String,
    pub text: String,
}

/// The pages, and the optional hand-written pages that `llm.md` left out because they do not exist.
pub fn generate(src: &Sources) -> Result<(Vec<Page>, Vec<&'static str>)> {
    let abi = Module::parse(src.get(ABI), ABI)?;
    let engine = Module::parse(src.get(ENGINE_RULES), ENGINE_RULES)?;
    let ruleset =
        the_game::Ruleset::from_toml(src.get(TOML)).map_err(|e| format!("{TOML}: {e}"))?;
    let rules_md = rules::render(&rules::Inputs {
        ruleset: &ruleset,
        abi: &abi,
        engine: &engine,
    })?;
    let abi_md = abi::render(&abi);
    let sdk_md = bundle::sdk_reference(SDK, src.get(SDK));

    let rules_path = format!("{OUT_DIR}/rules.md");
    let abi_path = format!("{OUT_DIR}/abi.md");
    let present = |list: &[&'static str]| -> Vec<(&'static str, &str)> {
        list.iter()
            .filter_map(|p| src.opt(p).map(|t| (*p, t)))
            .collect()
    };
    let mut parts: Vec<(&str, &str)> = present(&BEFORE);
    parts.push((&rules_path, &rules_md));
    parts.push((&abi_path, &abi_md));
    parts.extend(present(&AFTER));
    parts.push((SDK, &sdk_md));
    let missing: Vec<&'static str> = BEFORE
        .into_iter()
        .chain(AFTER)
        .filter(|p| src.opt(p).is_none())
        .collect();
    let llm_md = bundle::render(&parts, &missing);
    let pages = vec![
        Page {
            path: abi_path,
            text: abi_md,
        },
        Page {
            path: format!("{OUT_DIR}/llm.md"),
            text: llm_md,
        },
        Page {
            path: rules_path,
            text: rules_md,
        },
    ];
    Ok((pages, missing))
}

/// Pages whose committed copy under `root` differs from `pages`, and files in the output directory that
/// nothing generates. Empty when the committed pages are fresh.
pub fn stale(root: &Path, pages: &[Page]) -> Result<Vec<String>> {
    let mut out = Vec::new();
    for p in pages {
        let on_disk = std::fs::read_to_string(root.join(&p.path)).map(|t| t.replace("\r\n", "\n"));
        match on_disk {
            Ok(text) if text == p.text => {}
            Ok(_) => out.push(p.path.clone()),
            Err(_) => out.push(format!("{} (missing)", p.path)),
        }
    }
    let dir = root.join(OUT_DIR);
    if dir.is_dir() {
        let entries = std::fs::read_dir(&dir).map_err(|e| format!("{}: {e}", dir.display()))?;
        let mut extra: Vec<String> = entries
            .filter_map(|e| e.ok())
            .map(|e| format!("{OUT_DIR}/{}", e.file_name().to_string_lossy()))
            .filter(|path| !pages.iter().any(|p| &p.path == path))
            .collect();
        extra.sort();
        out.extend(
            extra
                .into_iter()
                .map(|p| format!("{p} (not generated; delete it)")),
        );
    }
    Ok(out)
}

pub fn main(args: &[String]) -> Result<()> {
    let mut args = Args::new(args);
    let check = args.switch("--check");
    if let Some(extra) = args.rest()?.first() {
        return Err(format!(
            "docs: unexpected argument {extra:?} (usage: cargo xtask docs [--check])"
        ));
    }
    let root = util::root();
    let (pages, missing) = generate(&Sources::load(&root)?)?;
    if !missing.is_empty() {
        println!(
            "note: not in llm.md because they do not exist: {}",
            missing.join(", ")
        );
    }
    if check {
        let stale = stale(&root, &pages)?;
        if !stale.is_empty() {
            return Err(format!(
                "generated docs are out of date: {}\n  run `cargo xtask docs` and commit the result",
                stale.join(", ")
            ));
        }
        println!("docs OK: {} pages in {OUT_DIR} are up to date", pages.len());
        return Ok(());
    }
    for p in &pages {
        util::write(&root.join(&p.path), p.text.as_bytes())?;
        println!("wrote {}", p.path);
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    pub fn abi() -> Module {
        Module::parse(&util::read_text(&util::root().join(ABI)).unwrap(), ABI).unwrap()
    }

    pub fn engine() -> Module {
        let text = util::read_text(&util::root().join(ENGINE_RULES)).unwrap();
        Module::parse(&text, ENGINE_RULES).unwrap()
    }

    fn page<'a>(pages: &'a [Page], name: &str) -> &'a str {
        &pages.iter().find(|p| p.path.ends_with(name)).unwrap().text
    }

    fn scratch(name: &str) -> std::path::PathBuf {
        let dir = util::root().join("out/xtask-docs-test").join(name);
        let _ = std::fs::remove_dir_all(&dir);
        dir
    }

    #[test]
    fn generation_is_deterministic_and_lf_only() {
        let src = Sources::load(&util::root()).unwrap();
        let (a, b) = (generate(&src).unwrap().0, generate(&src).unwrap().0);
        for (x, y) in a.iter().zip(&b) {
            assert_eq!(x.path, y.path);
            assert!(x.text == y.text, "{} differs between two runs", x.path);
            assert!(!x.text.contains('\r'), "{} has CR line ends", x.path);
            assert!(!x.text.contains('\u{2014}'), "{} has an em dash", x.path);
        }
    }

    #[test]
    fn check_names_the_pages_a_rules_change_makes_stale() {
        let root = scratch("stale");
        let mut src = Sources::load(&util::root()).unwrap();
        let pages = generate(&src).unwrap().0;
        for p in &pages {
            util::write(&root.join(&p.path), p.text.as_bytes()).unwrap();
        }
        assert!(stale(&root, &pages).unwrap().is_empty());

        let toml = src.get(TOML).replacen("max_hp = ", "max_hp = 1", 1);
        src.set(TOML, Some(toml));
        let changed = generate(&src).unwrap().0;
        let names = stale(&root, &changed).unwrap();
        assert_eq!(names, ["docs/generated/llm.md", "docs/generated/rules.md"]);

        util::write(&root.join(OUT_DIR).join("old.md"), b"x").unwrap();
        assert!(stale(&root, &pages).unwrap()[0].starts_with("docs/generated/old.md"));
    }

    #[test]
    fn rules_page_shows_loaded_values_and_names() {
        let pages = generate(&Sources::load(&util::root()).unwrap()).unwrap().0;
        let rules = page(&pages, "rules.md");
        let ruleset = the_game::Ruleset::builtin();
        let g = &ruleset.game;
        assert!(rules.contains(&ibc_replay::hash_hex(ruleset.hash())));
        assert!(rules.contains(&format!("| `max_turns` | {} |", g.max_turns)));
        let attack = the_game::abi::A_ATTACK as usize;
        assert!(rules.contains(&format!(
            "| {attack} | `attack` | {} | {} |",
            g.cost[attack], g.damage[attack]
        )));
        assert!(rules.contains(&format!("| `fuel_per_turn` | {} |", ruleset.fuel_per_turn)));
        assert!(rules.contains("| `rust` |"));
    }

    #[test]
    fn missing_hand_written_pages_are_left_out_and_named() {
        let mut src = Sources::load(&util::root()).unwrap();
        src.set("docs/PARTICIPANTS.md", None);
        src.set(
            "docs/GLOSSARY.md",
            Some("# Glossary\n\nWords.\n".to_string()),
        );
        let (pages, missing) = generate(&src).unwrap();
        assert_eq!(missing, ["docs/PARTICIPANTS.md"]);
        let llm = page(&pages, "llm.md");
        assert!(llm.contains("\n1. Glossary\n"));
        assert!(llm.contains("---\n\n# Glossary\n\nWords."));
        assert!(
            !llm.contains("<!-- part"),
            "parts are named by title, not by path"
        );
        assert!(llm.contains("do not exist yet: `docs/PARTICIPANTS.md`"));
        assert!(llm.contains("# Rust SDK quick reference") && llm.contains("`Action::Attack`"));
    }
}

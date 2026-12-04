//! `ibc init [DIR]`: make (or refresh) a participant workspace from the kit inside this binary.
//!
//! ```text
//! README.md, .gitignore   from the platform's workspace templates       only when missing
//! .gitattributes, ibc,    the other workspace templates                 refreshed
//! setup.sh, ...
//! bots/*-starter/         one starter bot per language                  only when bots/ has no bot yet
//! maps/                   the game's map pool (Duel has none)           missing maps added, others kept
//! sdk/                    SDK crates, header, Python module, docs,      refreshed (kit-owned: do not edit),
//!                         rules, and VERSION last                       except sdk/bin/ and sdk/viewer/
//! ```
//!
//! Re-running it after updating `ibc` moves the workspace to the new version without touching bots or
//! custom maps.

use crate::embedded::{self, KitFile};
use crate::game;
use crate::new::{self, Lang};
use crate::workspace;
use anyhow::{bail, Context, Result};
use std::collections::BTreeSet;
use std::path::{Path, PathBuf};

#[derive(clap::Args)]
pub struct InitArgs {
    /// Workspace directory (created if missing)
    #[arg(default_value = ".")]
    dir: PathBuf,
}

/// The bots a new workspace starts with, one per language.
const STARTERS: [(&str, Lang); 3] = [
    ("rust-starter", Lang::Rust),
    ("cpp-starter", Lang::Cpp),
    ("py-starter", Lang::Python),
];
/// The platform's workspace templates (the game's files are in its kit).
const TEMPLATES: &str = "apps/cli/templates/workspace";
/// Directories under `sdk/` that `ibc init` neither writes nor prunes: `sdk/bin`, where `setup.sh` keeps
/// the `ibc` it downloads, and `sdk/viewer`, the built replay viewer whoever publishes the template fills.
const PUBLISHED: [&str; 2] = ["sdk/bin", "sdk/viewer"];

/// Write `content` unless the file already holds it (keeps mtimes, and with them cargo's cache, quiet).
fn write_if_changed(path: &Path, content: &str) -> Result<bool> {
    if std::fs::read(path).ok().as_deref() == Some(content.as_bytes()) {
        return Ok(false);
    }
    if let Some(parent) = path.parent() {
        std::fs::create_dir_all(parent)
            .with_context(|| format!("creating {}", parent.display()))?;
    }
    std::fs::write(path, content).with_context(|| format!("writing {}", path.display()))?;
    Ok(true)
}

/// Mark a script executable (no-op off Unix).
fn make_executable(path: &Path) -> Result<()> {
    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        let mode = std::fs::metadata(path)?.permissions().mode();
        if mode & 0o111 != 0o111 {
            std::fs::set_permissions(path, std::fs::Permissions::from_mode(mode | 0o755))
                .with_context(|| format!("making {} executable", path.display()))?;
        }
    }
    let _ = path;
    Ok(())
}

/// Files under `root/dir` that are not in `keep` (paths relative to `root`, `/`-separated), leaving out
/// the `PUBLISHED` directories: whatever an older kit wrote there and this one does not.
fn strays(root: &Path, dir: &str, keep: &BTreeSet<String>, out: &mut Vec<String>) -> Result<()> {
    let at = root.join(dir);
    let Ok(entries) = std::fs::read_dir(&at) else {
        return Ok(());
    };
    for entry in entries {
        let entry = entry.with_context(|| format!("reading {}", at.display()))?;
        let rel = format!("{dir}/{}", entry.file_name().to_string_lossy());
        if PUBLISHED.contains(&rel.as_str()) {
            continue;
        }
        if entry.file_type()?.is_dir() {
            strays(root, &rel, keep, out)?;
        } else if !keep.contains(&rel) {
            out.push(rel);
        }
    }
    Ok(())
}

/// Remove the directories under `root/dir` that are empty once their empty subdirectories are gone.
fn remove_empty_dirs(root: &Path, dir: &str) {
    let Ok(entries) = std::fs::read_dir(root.join(dir)) else {
        return;
    };
    for entry in entries.flatten() {
        let rel = format!("{dir}/{}", entry.file_name().to_string_lossy());
        if entry.file_type().is_ok_and(|t| t.is_dir()) && !PUBLISHED.contains(&rel.as_str()) {
            remove_empty_dirs(root, &rel);
            // Fails (and the directory stays) when something is left in it.
            let _ = std::fs::remove_dir(entry.path());
        }
    }
}

/// `sdk/`: the kit, then the marker last (so an interrupted init still reads as stale), then whatever an
/// older kit left there goes. Refuses a `sdk/` that `ibc init` did not write, rather than empty it.
fn write_sdk(root: &Path) -> Result<bool> {
    let files = embedded::kit();
    let mut keep: BTreeSet<String> = files.iter().map(|f| f.path.clone()).collect();
    keep.insert(embedded::MARKER.into());
    let mut old = Vec::new();
    strays(root, embedded::SDK, &keep, &mut old)?;
    if !old.is_empty() && !root.join(embedded::MARKER).is_file() {
        bail!(
            "{} holds files `ibc init` did not write ({}{}), and `ibc init` owns that directory: move them \
             away, or make the workspace somewhere else",
            root.join(embedded::SDK).display(),
            old[..old.len().min(3)].join(", "),
            if old.len() > 3 { ", ..." } else { "" }
        );
    }
    let mut changed = false;
    for KitFile { path, content, .. } in &files {
        changed |= write_if_changed(&root.join(path), content)?;
    }
    changed |= write_if_changed(&root.join(embedded::MARKER), &embedded::marker())?;
    for rel in &old {
        let path = root.join(rel);
        std::fs::remove_file(&path).with_context(|| format!("removing {}", path.display()))?;
        changed = true;
    }
    remove_empty_dirs(root, embedded::SDK);
    Ok(changed)
}

/// Templates written as dot-files (`gitignore` as `.gitignore`): a dot-file in the repo would act on the
/// repo itself.
const DOTFILES: [&str; 2] = ["gitignore", "gitattributes"];
/// Templates the participant makes their own: written only when missing.
const ONCE: [&str; 2] = [".gitignore", "README.md"];

/// Write the workspace templates, as (name, content), byte for byte: `DOTFILES` under their dot-names, the
/// `ONCE` files only when missing, every other file whenever it differs. A file that starts with `#!` is a
/// script and made executable.
fn write_templates<'a>(
    root: &Path,
    templates: impl IntoIterator<Item = (&'a str, &'a str)>,
) -> Result<Vec<String>> {
    let mut notes = Vec::new();
    for (name, content) in templates {
        let rel = match DOTFILES.contains(&name) {
            true => format!(".{name}"),
            false => name.to_string(),
        };
        let path = root.join(&rel);
        if ONCE.contains(&rel.as_str()) && path.exists() {
            continue;
        }
        if write_if_changed(&path, content)? {
            notes.push(format!("wrote {rel}"));
        }
        if content.starts_with("#!") {
            make_executable(&path)?;
        }
    }
    Ok(notes)
}

/// Add bundled maps that are missing; leave any existing file alone. Returns notes for the participant.
fn write_maps(root: &Path) -> Result<Vec<String>> {
    let mut notes = Vec::new();
    for (name, content) in game::maps() {
        let path = root.join("maps").join(name);
        match std::fs::read(&path) {
            Ok(bytes) if bytes != content.as_bytes() => notes.push(format!(
                "kept maps/{name} (it differs from the bundled one; delete it to get that)"
            )),
            Ok(_) => {}
            Err(_) => {
                write_if_changed(&path, content)?;
                notes.push(format!("added maps/{name}"));
            }
        }
    }
    Ok(notes)
}

/// Make or refresh the workspace at `root`. Returns what it did, one line each.
pub fn init(root: &Path) -> Result<Vec<String>> {
    std::fs::create_dir_all(root).with_context(|| format!("creating {}", root.display()))?;
    let mut notes = Vec::new();
    if write_sdk(root)? {
        notes.push(format!(
            "wrote sdk/ (the SDK and docs of ibc {}; `ibc init` refreshes it)",
            env!("CARGO_PKG_VERSION")
        ));
    }
    notes.extend(write_maps(root)?);
    if workspace::bots(root).is_empty() {
        for (name, lang) in STARTERS {
            new::create(root, name, lang)?;
            notes.push(format!("created bots/{name}"));
        }
    }
    notes.extend(write_templates(root, embedded::under(TEMPLATES))?);
    Ok(notes)
}

pub fn run(args: InitArgs) -> Result<()> {
    let notes = init(&args.dir)?;
    for note in &notes {
        println!("{note}");
    }
    if notes.is_empty() {
        println!("{} is up to date", args.dir.display());
    }
    let bots = workspace::suggested_bots(&args.dir);
    if let Some(a) = bots.first() {
        let b = bots.get(1).unwrap_or(a);
        let cd = match args.dir == Path::new(".") {
            true => String::new(),
            false => format!("cd {} && ", args.dir.display()),
        };
        println!("next: {cd}ibc run bots/{a} bots/{b} && ibc view");
    }
    println!("guide: {}", game::GUIDE);
    Ok(())
}

#[cfg(test)]
pub(crate) mod tests {
    use super::*;
    use std::sync::atomic::{AtomicU32, Ordering};

    /// A fresh empty directory under the system temp dir (outside any workspace).
    pub fn temp_dir(tag: &str) -> PathBuf {
        static N: AtomicU32 = AtomicU32::new(0);
        let dir = std::env::temp_dir().join(format!(
            "ibc-cli-test-{}-{tag}-{}",
            std::process::id(),
            N.fetch_add(1, Ordering::Relaxed)
        ));
        let _ = std::fs::remove_dir_all(&dir);
        std::fs::create_dir_all(&dir).unwrap();
        dir
    }

    fn read(path: &Path) -> String {
        std::fs::read_to_string(path).unwrap_or_else(|e| panic!("{}: {e}", path.display()))
    }

    /// Every file under `root`, relative to it, `/`-separated, sorted.
    fn listing(root: &Path) -> Vec<String> {
        fn walk(root: &Path, dir: &Path, out: &mut Vec<String>) {
            for entry in std::fs::read_dir(dir).unwrap().flatten() {
                let path = entry.path();
                if path.is_dir() {
                    walk(root, &path, out);
                } else {
                    let rel = path.strip_prefix(root).unwrap();
                    out.push(rel.to_string_lossy().replace('\\', "/"));
                }
            }
        }
        let mut out = Vec::new();
        walk(root, root, &mut out);
        out.sort();
        out
    }

    /// What `init` writes into an empty directory, relative to it, sorted.
    fn expected() -> Vec<String> {
        let starters = STARTERS.iter().flat_map(|&(name, lang)| {
            game::bot_files(name, lang)
                .into_iter()
                .map(move |(rel, _)| format!("bots/{name}/{rel}"))
        });
        let templates =
            embedded::under(TEMPLATES).map(|(name, _)| match DOTFILES.contains(&name) {
                true => format!(".{name}"),
                false => name.to_string(),
            });
        let mut out: Vec<String> = embedded::kit()
            .into_iter()
            .map(|f| f.path)
            .chain([embedded::MARKER.to_string()])
            .chain(game::maps().map(|(name, _)| format!("maps/{name}")))
            .chain(starters)
            .chain(templates)
            .collect();
        out.sort();
        out
    }

    #[test]
    fn init_writes_the_workspace() {
        let root = temp_dir("init");
        init(&root).unwrap();
        assert_eq!(listing(&root), expected());
        for (name, _) in STARTERS {
            assert!(new::validate_name(name).is_ok(), "{name}");
        }
        assert_eq!(
            workspace::find(&root.join("bots/py-starter/src")),
            Some(std::path::absolute(&root).unwrap())
        );
        assert_eq!(workspace::staleness(&root.join("bots/py-starter")), None);
        let marker = read(&root.join(embedded::MARKER));
        assert_eq!(marker.lines().next(), Some(env!("CARGO_PKG_VERSION")));
        let gitignore = read(&root.join(".gitignore"));
        for pattern in [".ibc/", "target/", "out/", "*.wasm"] {
            assert!(gitignore.lines().any(|l| l == pattern), "{pattern}");
        }
        // Nothing the workspace builds from points back into the repo: every path dependency is a crate of
        // the workspace.
        let mut deps = 0;
        for manifest in expected().iter().filter(|p| p.ends_with("Cargo.toml")) {
            let text = read(&root.join(manifest));
            let dir = root.join(manifest).parent().unwrap().to_path_buf();
            for dep in text
                .split("path = \"")
                .skip(1)
                .filter_map(|s| s.split('"').next())
            {
                assert!(
                    dir.join(dep).join("Cargo.toml").is_file(),
                    "{manifest}: {dep}"
                );
                deps += 1;
            }
        }
        assert!(deps > 0, "no manifest has a path dependency");
        let flags = read(&root.join("bots/cpp-starter/compile_flags.txt"));
        let include = flags.lines().find_map(|l| l.strip_prefix("-I../")).unwrap();
        assert!(root
            .join("bots/cpp-starter/..")
            .join(include)
            .join("ibc.h")
            .is_file());
        std::fs::remove_dir_all(&root).unwrap();
    }

    #[test]
    fn every_link_in_the_workspace_resolves_to_a_file_init_writes() {
        let root = temp_dir("links");
        init(&root).unwrap();
        let written = listing(&root);
        let (mut checked, mut broken) = (0, Vec::new());
        for path in written.iter().filter(|p| p.ends_with(".md")) {
            let text = read(&root.join(path));
            for range in embedded::relative_links(&text) {
                let target = &text[range];
                let to = embedded::resolve(path, target.trim_end_matches('/'));
                let found = to.as_deref().is_some_and(|to| {
                    written
                        .iter()
                        .any(|w| w == to || w.starts_with(&format!("{to}/")))
                });
                if !found {
                    broken.push(format!("{path} -> {target}"));
                }
                checked += 1;
            }
        }
        assert!(
            broken.is_empty(),
            "links to files the workspace does not have (ship the file in the kit, or link to it some \
             other way): {broken:#?}"
        );
        assert!(checked > 5, "only {checked} links found");
        std::fs::remove_dir_all(&root).unwrap();
    }

    /// The source repository goes private at release, so a workspace (and the template repository made
    /// from one) carries every doc it points to instead of linking back to it.
    #[test]
    fn no_file_in_the_workspace_points_to_the_source_repository() {
        const SOURCE: &str = "SirSaltySalmon/imperial-battlecode-fighting";
        let root = temp_dir("source-links");
        init(&root).unwrap();
        let offending: Vec<String> = listing(&root)
            .into_iter()
            .filter(|p| std::fs::read_to_string(root.join(p)).is_ok_and(|t| t.contains(SOURCE)))
            .collect();
        assert!(
            offending.is_empty(),
            "these name {SOURCE}, which participants cannot read: ship the doc in the kit (\
             game/cli/participant_kit_files.rs) and link to it relatively: {offending:#?}"
        );
        std::fs::remove_dir_all(&root).unwrap();
    }

    #[test]
    fn the_glossary_stops_where_its_developer_part_begins() {
        let root = temp_dir("glossary");
        init(&root).unwrap();
        let glossary = read(&root.join("sdk/docs/GLOSSARY.md"));
        assert!(
            glossary.contains("## Versions"),
            "the participants' part is kept"
        );
        assert!(!glossary.contains("## The code") && !glossary.contains("developers only"));
        let llm = read(&root.join("sdk/docs/generated/llm.md"));
        assert!(!llm.contains("## The code") && !llm.contains("developers only"));
        std::fs::remove_dir_all(&root).unwrap();
    }

    #[test]
    fn workspace_templates_are_written_by_their_rules() {
        let root = temp_dir("templates");
        let v1 = [
            ("gitignore", "a\n"),
            ("gitattributes", "* text=auto\n"),
            ("README.md", "readme\n"),
            ("tool.sh", "#!/bin/sh\necho 1\n"),
            ("launcher", "#!/bin/sh\necho 1\n"),
            ("tool.cmd", "@echo 1\r\n"),
        ];
        let notes = write_templates(&root, v1).unwrap();
        assert_eq!(notes.len(), 6, "{notes:?}");
        assert_eq!(read(&root.join(".gitignore")), "a\n");
        assert_eq!(read(&root.join(".gitattributes")), "* text=auto\n");
        assert_eq!(read(&root.join("tool.cmd")), "@echo 1\r\n", "byte for byte");
        assert!(!root.join("gitignore").exists() && !root.join("gitattributes").exists());
        #[cfg(unix)]
        {
            use std::os::unix::fs::PermissionsExt;
            let mode = |p: &str| {
                std::fs::metadata(root.join(p))
                    .unwrap()
                    .permissions()
                    .mode()
            };
            assert_eq!(mode("tool.sh") & 0o755, 0o755);
            assert_eq!(mode("launcher") & 0o755, 0o755);
            assert_eq!(mode("tool.cmd") & 0o111, 0);
        }
        std::fs::write(root.join("README.md"), "mine\n").unwrap();
        std::fs::write(root.join(".gitignore"), "mine\n").unwrap();
        std::fs::write(root.join("tool.cmd"), "edited\n").unwrap();
        let v2 = [
            ("gitignore", "b\n"),
            ("gitattributes", "* text=auto eol=lf\n"),
            ("README.md", "readme 2\n"),
            ("tool.sh", "#!/bin/sh\necho 2\n"),
            ("launcher", "#!/bin/sh\necho 1\n"),
            ("tool.cmd", "@echo 1\r\n"),
        ];
        let notes = write_templates(&root, v2).unwrap();
        assert_eq!(
            notes,
            ["wrote .gitattributes", "wrote tool.sh", "wrote tool.cmd"]
        );
        assert_eq!(read(&root.join("README.md")), "mine\n");
        assert_eq!(read(&root.join(".gitignore")), "mine\n");
        assert_eq!(read(&root.join("tool.sh")), "#!/bin/sh\necho 2\n");
        assert_eq!(read(&root.join("tool.cmd")), "@echo 1\r\n");
        std::fs::remove_dir_all(&root).unwrap();
    }

    #[test]
    fn reinit_keeps_user_files_and_refreshes_the_kit() {
        let root = temp_dir("reinit");
        init(&root).unwrap();
        let user_bot = root.join("bots/cpp-starter/src/main.cpp");
        std::fs::write(&user_bot, "// mine\n").unwrap();
        std::fs::remove_dir_all(root.join("bots/rust-starter")).unwrap();
        // The map pool, if the game has one: a map the user edited and one they deleted.
        let pool: Vec<&str> = game::maps().map(|(name, _)| name).collect();
        let touched = match pool[..] {
            [edited, removed, ..] => Some((edited, removed)),
            _ => None,
        };
        std::fs::create_dir_all(root.join("maps")).unwrap();
        std::fs::write(root.join("maps/custom-map"), "mine").unwrap();
        if let Some((edited, removed)) = touched {
            std::fs::write(root.join("maps").join(edited), "edited").unwrap();
            std::fs::remove_file(root.join("maps").join(removed)).unwrap();
        }
        std::fs::write(root.join(".gitignore"), "mine\n").unwrap();
        // What the publisher adds: init leaves it alone.
        let published = [
            ("sdk/bin/x/ibc", "binary"),
            ("sdk/viewer/index.html", "viewer"),
            ("sdk/viewer/engine/0.1.0.wasm", "wasm"),
        ];
        for (rel, content) in published {
            write_if_changed(&root.join(rel), content).unwrap();
        }
        // An old kit: an edited SDK file, files this kit no longer has, a different marker.
        let sdk = embedded::kit().pop().unwrap();
        std::fs::write(root.join(&sdk.path), "old").unwrap();
        std::fs::write(root.join("sdk/rust/gone.rs"), "old").unwrap();
        write_if_changed(&root.join("sdk/old/mod.rs"), "old").unwrap();
        std::fs::write(root.join(embedded::MARKER), "0.0.0\n").unwrap();
        let warning = workspace::staleness(&root.join("bots/py-starter")).unwrap();
        assert!(warning.contains("ibc 0.0.0"), "{warning}");

        let notes = init(&root).unwrap();
        assert_eq!(read(&user_bot), "// mine\n");
        assert!(
            !root.join("bots/rust-starter").exists(),
            "re-init must not add a bot when there is one"
        );
        assert_eq!(read(&root.join("maps/custom-map")), "mine");
        if let Some((edited, removed)) = touched {
            assert_eq!(read(&root.join("maps").join(edited)), "edited");
            assert!(root.join("maps").join(removed).is_file());
            assert!(
                notes.iter().any(|n| *n == format!("added maps/{removed}")),
                "{notes:?}"
            );
            assert!(
                notes
                    .iter()
                    .any(|n| n.starts_with(&format!("kept maps/{edited}"))),
                "{notes:?}"
            );
        }
        assert_eq!(read(&root.join(".gitignore")), "mine\n");
        assert_eq!(read(&root.join(&sdk.path)), sdk.content);
        assert!(!root.join("sdk/rust/gone.rs").exists());
        assert!(!root.join("sdk/old").exists());
        assert_eq!(read(&root.join(embedded::MARKER)), embedded::marker());
        assert_eq!(workspace::staleness(&root.join("bots/py-starter")), None);

        // A second run has nothing left to do, and the publisher's files survive both.
        assert!(init(&root).unwrap().iter().all(|n| n.starts_with("kept ")));
        for (rel, content) in published {
            assert_eq!(read(&root.join(rel)), content, "{rel}");
        }
        std::fs::remove_dir_all(&root).unwrap();
    }

    #[test]
    fn init_refuses_an_sdk_directory_it_did_not_write() {
        let root = temp_dir("foreign");
        write_if_changed(&root.join("sdk/python/runtime/main.c"), "mine").unwrap();
        let err = init(&root).unwrap_err().to_string();
        assert!(err.contains("sdk/python/runtime/main.c"), "{err}");
        assert_eq!(read(&root.join("sdk/python/runtime/main.c")), "mine");
        // The publisher's directories are not foreign.
        let root2 = temp_dir("published-first");
        write_if_changed(&root2.join("sdk/bin/x/ibc"), "binary").unwrap();
        init(&root2).unwrap();
        assert_eq!(read(&root2.join("sdk/bin/x/ibc")), "binary");
        for dir in [root, root2] {
            std::fs::remove_dir_all(&dir).unwrap();
        }
    }

    #[test]
    fn new_bots_land_in_the_workspace() {
        use clap::ValueEnum;
        let root = temp_dir("new");
        init(&root).unwrap();
        for lang in Lang::value_variants() {
            let name = format!("{lang:?}-bot").to_lowercase();
            let dir = new::create(&root, &name, *lang).unwrap();
            assert_eq!(dir, root.join("bots").join(&name));
            for (rel, content) in game::bot_files(&name, *lang) {
                assert_eq!(read(&dir.join(&rel)), content, "{lang:?} {rel}");
            }
        }
        assert!(
            new::create(&root, "cpp-bot", Lang::Rust).is_err(),
            "must not overwrite a bot"
        );
        std::fs::remove_dir_all(&root).unwrap();
    }
}

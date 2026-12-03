//! The participant kit inside the binary (packed by `build.rs`): the files `ibc init` writes into a
//! workspace and the templates `ibc new` renders, which the game turns into a kit (`game::sdk_files` and
//! the rest). Because the files are compiled in, a workspace's SDK always matches the engine and ABI of the
//! `ibc` that wrote it.

use crate::game::{self, TheGame};
use ibc_replay::Game;
use sha2::{Digest, Sha256};
use std::collections::BTreeMap;

include!(concat!(env!("OUT_DIR"), "/kit_files.rs"));

/// The embedded file at `path` (relative to the repo root). Every caller names a path `build.rs` packs,
/// so a miss is a bug in this binary.
pub fn file(path: &str) -> &'static str {
    match FILES.binary_search_by(|(p, _)| p.cmp(&path)) {
        Ok(i) => FILES[i].1,
        Err(_) => panic!("{path} is not embedded in this ibc (see apps/cli/build.rs)"),
    }
}

/// Embedded files under `dir/`, as (path relative to `dir`, content), sorted.
pub fn under(dir: &str) -> impl Iterator<Item = (&'static str, &'static str)> + '_ {
    FILES
        .iter()
        .filter_map(move |(p, c)| p.strip_prefix(dir)?.strip_prefix('/').map(|rel| (rel, *c)))
}

/// A file `ibc init` owns: written on every init, never edited by the participant.
pub struct KitFile {
    /// Relative to the workspace root, `/`-separated.
    pub path: String,
    pub content: String,
    /// The repository file it is a copy of (relative to the repo root, `/`-separated), if any: its
    /// relative markdown links are written for that place, and `kit` moves them to `path`.
    pub source: Option<String>,
}

/// The kit-owned directory of a workspace: `ibc init` writes the game's `sdk_files` there and removes
/// anything else.
pub const SDK: &str = "sdk";
/// Marker naming the ibc that wrote `sdk/` (see `marker`). A workspace is the directory that holds it.
pub const MARKER: &str = "sdk/VERSION";

/// The game's `sdk_files`, with each markdown link moved from the file's place in the repo to its place in
/// the workspace (`relink`).
pub fn kit() -> Vec<KitFile> {
    let mut files = game::sdk_files();
    relink(&mut files);
    files
}

/// What `sdk/VERSION` holds: first line the version of this ibc, then the identity of its patch and a
/// hash of the files `kit` writes, so two builds of the same version with a different SDK are told apart.
pub fn marker() -> String {
    let mut h = Sha256::new();
    for KitFile { path, content, .. } in kit() {
        h.update((path.len() as u64).to_le_bytes());
        h.update(path.as_bytes());
        h.update((content.len() as u64).to_le_bytes());
        h.update(content.as_bytes());
    }
    let kit: String = h
        .finalize()
        .iter()
        .take(8)
        .map(|b| format!("{b:02x}"))
        .collect();
    format!(
        "{}\nengine {}\nabi {}\nruleset {}\nkit {kit}\n",
        env!("CARGO_PKG_VERSION"),
        TheGame::ENGINE_VERSION,
        TheGame::ABI_VERSION,
        crate::ruleset_hash(),
    )
}

/// `to` (a `/`-separated path, possibly with `.` and `..`) read from the directory of the file `from`,
/// normalised; `None` if it climbs above the root.
pub fn resolve(from: &str, to: &str) -> Option<String> {
    let mut parts: Vec<&str> = from.split('/').collect();
    parts.pop();
    for p in to.split('/') {
        match p {
            "." | "" => {}
            ".." => {
                parts.pop()?;
            }
            p => parts.push(p),
        }
    }
    Some(parts.join("/"))
}

/// The relative path from the file `from` to `to`, both relative to the same root.
fn relative(from: &str, to: &str) -> String {
    let from: Vec<&str> = from.split('/').collect();
    let from = &from[..from.len() - 1];
    let to: Vec<&str> = to.split('/').collect();
    let common = from.iter().zip(&to).take_while(|(a, b)| a == b).count();
    let mut out: Vec<&str> = vec![".."; from.len() - common];
    out.extend(&to[common..]);
    match out.is_empty() {
        true => ".".into(),
        false => out.join("/"),
    }
}

/// The targets of the inline markdown links in `text` (`[text](target)` or `[text](target "title")`), as
/// byte ranges of `text`. Absolute URLs and in-page anchors are left out, and so is any `#fragment`.
pub fn relative_links(text: &str) -> Vec<std::ops::Range<usize>> {
    let mut out = Vec::new();
    let mut at = 0;
    while let Some(i) = text[at..].find("](") {
        let start = at + i + 2;
        let rest = &text[start..];
        let len = rest
            .find(|c: char| c == ')' || c == '#' || c.is_whitespace())
            .unwrap_or(rest.len());
        let target = &rest[..len];
        at = start + len;
        if target.is_empty() || target.contains(':') || target.starts_with('/') {
            continue;
        }
        out.push(start..start + len);
    }
    out
}

/// Move the relative links of every markdown file with a `source`: a link whose target, read from the
/// source's place in the repo, is a file (or a directory of files) the kit also writes now points to where
/// the kit writes it. Any other link is left as written (`init`'s tests check that it resolves).
fn relink(files: &mut [KitFile]) {
    let place: BTreeMap<String, String> = files
        .iter()
        .filter_map(|f| Some((f.source.clone()?, f.path.clone())))
        .collect();
    // A directory the kit writes whole keeps its contents' layout: `sdk/rust` in the repo for `sdk/rust/`.
    let dir_place = |dir: &str| {
        let (src, path) = place
            .iter()
            .find(|(src, _)| src.starts_with(&format!("{dir}/")))?;
        path.strip_suffix(&src[dir.len()..]).map(str::to_string)
    };
    for f in files.iter_mut() {
        let Some(source) = f.source.as_deref().filter(|s| s.ends_with(".md")) else {
            continue;
        };
        let mut text = String::with_capacity(f.content.len());
        let mut last = 0;
        for range in relative_links(&f.content) {
            let target = &f.content[range.clone()];
            let moved = resolve(source, target).and_then(|repo| {
                let at = place.get(&repo).cloned().or_else(|| dir_place(&repo))?;
                let mut rel = relative(&f.path, &at);
                if target.ends_with('/') {
                    rel.push('/');
                }
                Some(rel)
            });
            text.push_str(&f.content[last..range.start]);
            text.push_str(moved.as_deref().unwrap_or(target));
            last = range.end;
        }
        text.push_str(&f.content[last..]);
        f.content = text;
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn files_are_sorted_and_unique() {
        assert!(
            FILES.windows(2).all(|w| w[0].0 < w[1].0),
            "build.rs must emit sorted, unique paths"
        );
    }

    #[test]
    fn paths_resolve_and_relate() {
        assert_eq!(
            resolve("docs/A.md", "../rules/x.toml").as_deref(),
            Some("rules/x.toml")
        );
        assert_eq!(resolve("docs/A.md", "./B.md").as_deref(), Some("docs/B.md"));
        assert_eq!(resolve("A.md", "../B.md"), None);
        assert_eq!(relative("sdk/docs/A.md", "sdk/docs/B.md"), "B.md");
        assert_eq!(
            relative("sdk/docs/A.md", "sdk/abi/src/lib.rs"),
            "../abi/src/lib.rs"
        );
        assert_eq!(relative("README.md", "sdk/docs/A.md"), "sdk/docs/A.md");
        assert_eq!(relative("sdk/rust/README.md", "bots/x/y"), "../../bots/x/y");
        assert_eq!(relative("sdk/docs/A.md", "sdk/docs"), ".");
    }

    #[test]
    fn links_move_with_the_files_they_point_to() {
        let kit = |path: &str, source: &str, content: &str| KitFile {
            path: path.into(),
            content: content.into(),
            source: Some(source.into()),
        };
        let mut files = vec![
            kit(
                "sdk/docs/A.md",
                "docs/A.md",
                "[r](../rules/r.toml#x), [b](B.md \"t\"), [l](../game/abi/src/lib.rs), [s](../sdk/rust/), \
                 [web](https://x.org/a.md), [here](#top), [gone](../NOPE.md), [w](../bots/x/y)",
            ),
            kit("sdk/docs/B.md", "docs/B.md", "[a](./A.md)"),
            kit("sdk/docs/r.toml", "rules/r.toml", "[not](md.md)"),
            kit("sdk/abi/src/lib.rs", "game/abi/src/lib.rs", ""),
            kit("sdk/rust/src/lib.rs", "sdk/rust/src/lib.rs", ""),
        ];
        relink(&mut files);
        assert_eq!(
            files[0].content,
            "[r](r.toml#x), [b](B.md \"t\"), [l](../abi/src/lib.rs), [s](../rust/), \
             [web](https://x.org/a.md), [here](#top), [gone](../NOPE.md), [w](../bots/x/y)"
        );
        assert_eq!(files[1].content, "[a](A.md)");
        assert_eq!(
            files[2].content, "[not](md.md)",
            "only markdown is relinked"
        );
    }
}

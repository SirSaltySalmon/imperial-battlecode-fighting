//! What goes into each release archive.
//!
//! - The **participant archive** `ibc-<version>-<target>.tar.gz` is what the template repository's
//!   release carries and its `setup.sh` downloads (the template's files take only the viewer from it):
//!   `ibc` and the built replay viewer (with the engine wasm inside it, so `ibc view` works offline) at the archive
//!   root, nothing else. `ibc` finds the viewer at `<directory of the executable>/viewer`.
//! - The **server archive** `ibc-server-<version>-<target>.tar.gz` is what an organiser installs: `ibc`
//!   (the workers' runner), `ibc-worker`, `ibc-coordinator`, the systemd units, and the two sites the
//!   coordinator serves beside its binary (`viewer/`, `web/`). Built for Linux only (`SERVER_TARGETS`).
//!
//! Both are flat: the files sit at the archive root, with no wrapping directory. `manifest` only decides
//! which file goes where; `stage` copies. Keeping the decision pure is what lets the listing be tested
//! without building anything.

use crate::util::{self, Result};
use std::path::{Path, PathBuf};

/// One file of the archive: copied from `from` to `to` (relative, forward slashes) inside the staging dir.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Entry {
    pub from: PathBuf,
    pub to: String,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Archive {
    Participant,
    Server,
}

/// The targets a server archive is built for by default: the organisers' servers run Linux, on x86_64 or
/// on Arm (Graviton and the like are the cheaper spot instances). Both are already built for participants,
/// so the server binaries cost two more link steps on runners that are running anyway.
pub const SERVER_TARGETS: &[&str] = &["x86_64-unknown-linux-musl", "aarch64-unknown-linux-musl"];

/// systemd units, in the server archive next to the binary they start.
const UNITS: &[&str] = &[
    "deploy/ibc-worker.service",
    "deploy/ibc-coordinator.service",
];

impl Archive {
    /// Cargo packages to build, and the binaries of them that the archive carries.
    pub fn packages(self) -> &'static [&'static str] {
        match self {
            Archive::Participant => &["ibc-cli"],
            Archive::Server => &["ibc-cli", "ibc-worker", "ibc-server"],
        }
    }

    pub fn bins(self) -> &'static [&'static str] {
        match self {
            Archive::Participant => &["ibc"],
            Archive::Server => &["ibc", "ibc-worker", "ibc-coordinator"],
        }
    }

    /// The archive's file name without `.tar.gz`.
    pub fn stem(self, version: &str, target: &str) -> String {
        match self {
            Archive::Participant => format!("ibc-{version}-{target}"),
            Archive::Server => format!("ibc-server-{version}-{target}"),
        }
    }

    /// Which archives `cargo xtask dist --target <target>` packs: the participant archive always, the
    /// server archive for `SERVER_TARGETS` or when asked for (`--server`).
    pub fn for_target(target: &str, server: bool) -> Vec<Archive> {
        let mut kinds = vec![Archive::Participant];
        if server || SERVER_TARGETS.contains(&target) {
            kinds.push(Archive::Server);
        }
        kinds
    }
}

pub struct Sources<'a> {
    /// Repository root.
    pub root: &'a Path,
    /// Where cargo put the release binaries for the target.
    pub built: &'a Path,
    pub target: &'a str,
    /// A built viewer (`viewer/dist`); `None` leaves it out.
    pub viewer: Option<&'a Path>,
    /// The built web front end (`web/dist`) for the server archive; `None` leaves it out.
    pub web: Option<&'a Path>,
}

/// Every file of the archive, binaries first, then the rest sorted by destination.
pub fn manifest(kind: Archive, src: &Sources) -> Result<Vec<Entry>> {
    let windows = src.target.contains("windows");
    let mut entries: Vec<Entry> = kind
        .bins()
        .iter()
        .map(|bin| {
            let file = util::exe_name(bin, windows);
            Entry {
                from: src.built.join(&file),
                to: file,
            }
        })
        .collect();
    let mut rest = Vec::new();
    if let Some(viewer) = src.viewer {
        rest.extend(walk(viewer, "viewer")?);
    }
    if kind == Archive::Server {
        for unit in UNITS {
            let from = src.root.join(unit);
            if !from.is_file() {
                return Err(format!("{}: not found", from.display()));
            }
            rest.push(Entry {
                from,
                to: file_name(unit),
            });
        }
        // The web front end the coordinator serves at `/` (it looks for `web/` beside its binary).
        if let Some(web) = src.web {
            rest.extend(walk(web, "web")?);
        }
    }
    rest.sort_by(|a, b| a.to.cmp(&b.to));
    entries.extend(rest);
    Ok(entries)
}

/// The names at the archive root (`ibc`, `viewer`, ...), in the order the manifest gives them.
pub fn top_level(entries: &[Entry]) -> Vec<String> {
    let mut names: Vec<String> = Vec::new();
    for e in entries {
        let top = e.to.split('/').next().unwrap_or(&e.to).to_string();
        if !names.contains(&top) {
            names.push(top);
        }
    }
    names
}

/// A built viewer directory, checked: `index.html` and at least one engine build in `engine/`.
pub fn check_viewer(dir: &Path) -> Result<()> {
    if !dir.join("index.html").is_file() {
        return Err(format!(
            "{} is not a built viewer (no index.html). Build it: cargo build -p ibc-engine-wasm --release \
             --target wasm32-unknown-unknown && (cd viewer && npm ci && npm run build); or pass --no-viewer",
            dir.display()
        ));
    }
    let has_engine = read_dir(&dir.join("engine"))
        .unwrap_or_default()
        .iter()
        .any(|e| e.file_name().to_string_lossy().ends_with(".wasm"));
    if !has_engine {
        return Err(format!(
            "{} has no engine/*.wasm: the viewer could not open replays. Build ibc-engine-wasm before the viewer",
            dir.display()
        ));
    }
    Ok(())
}

/// Copy every entry into `dest` (which is replaced).
pub fn stage(entries: &[Entry], dest: &Path) -> Result<()> {
    if dest.exists() {
        std::fs::remove_dir_all(dest).map_err(|e| format!("{}: {e}", dest.display()))?;
    }
    for e in entries {
        util::write(&dest.join(&e.to), &util::read(&e.from)?)?;
    }
    Ok(())
}

fn file_name(path: &str) -> String {
    path.rsplit('/').next().unwrap_or(path).to_string()
}

fn read_dir(dir: &Path) -> Result<Vec<std::fs::DirEntry>> {
    let mut entries: Vec<_> = std::fs::read_dir(dir)
        .map_err(|e| format!("{}: {e}", dir.display()))?
        .collect::<std::io::Result<_>>()
        .map_err(|e| format!("{}: {e}", dir.display()))?;
    entries.sort_by_key(|e| e.file_name());
    Ok(entries)
}

/// Every file under `dir`, as entries below `prefix`.
fn walk(dir: &Path, prefix: &str) -> Result<Vec<Entry>> {
    let mut out = Vec::new();
    for entry in read_dir(dir)? {
        let name = entry.file_name().to_string_lossy().into_owned();
        let to = format!("{prefix}/{name}");
        let path = entry.path();
        if path.is_dir() {
            out.extend(walk(&path, &to)?);
        } else {
            out.push(Entry { from: path, to });
        }
    }
    Ok(out)
}

#[cfg(test)]
mod tests {
    use super::*;

    /// The release matrix of `.github/workflows/release.yml`: the template carries one `ibc` for each.
    const RELEASE_TARGETS: &[&str] = &[
        "aarch64-apple-darwin",
        "x86_64-apple-darwin",
        "x86_64-unknown-linux-musl",
        "aarch64-unknown-linux-musl",
        "x86_64-pc-windows-msvc",
        "aarch64-pc-windows-msvc",
    ];

    fn tree(name: &str, files: &[&str]) -> PathBuf {
        let dir =
            std::env::temp_dir().join(format!("ibc-xtask-contents-{}-{name}", std::process::id()));
        let _ = std::fs::remove_dir_all(&dir);
        for f in files {
            util::write(&dir.join(f), f.as_bytes()).unwrap();
        }
        dir
    }

    fn names(entries: &[Entry]) -> Vec<&str> {
        entries.iter().map(|e| e.to.as_str()).collect()
    }

    /// A repository with everything a release ships, plus files that must stay home.
    fn repo(name: &str) -> PathBuf {
        tree(
            name,
            &[
                "README.md",
                "docs/RULES.md",
                "rules/duel.toml",
                "deploy/ibc-worker.service",
                "deploy/ibc-coordinator.service",
                "deploy/cloud-init.yaml",
                "viewer/dist/index.html",
                "viewer/dist/engine/0.1.0.wasm",
                "viewer/dist/assets/app.js",
                "web/dist/index.html",
                "web/dist/assets/web.js",
            ],
        )
    }

    const VIEWER: &[&str] = &[
        "viewer/assets/app.js",
        "viewer/engine/0.1.0.wasm",
        "viewer/index.html",
    ];

    #[test]
    fn the_participant_archive_is_ibc_and_the_viewer_on_every_target() {
        let root = repo("participant");
        let viewer = root.join("viewer/dist");
        let web = root.join("web/dist");
        check_viewer(&viewer).unwrap();
        let built = root.join("built");
        for target in RELEASE_TARGETS {
            let src = Sources {
                root: &root,
                built: &built,
                target,
                viewer: Some(&viewer),
                web: Some(&web),
            };
            let entries = manifest(Archive::Participant, &src).unwrap();
            let ibc = if target.contains("windows") {
                "ibc.exe"
            } else {
                "ibc"
            };
            let mut want = vec![ibc];
            want.extend(VIEWER);
            assert_eq!(names(&entries), want, "{target}");
            assert_eq!(entries[0].from, built.join(ibc));
            assert_eq!(top_level(&entries), [ibc, "viewer"]);
            assert_eq!(
                Archive::Participant.stem("0.3.1", target),
                format!("ibc-0.3.1-{target}")
            );
        }
        let none = Sources {
            root: &root,
            built: &built,
            target: "aarch64-apple-darwin",
            viewer: None,
            web: None,
        };
        assert_eq!(
            names(&manifest(Archive::Participant, &none).unwrap()),
            ["ibc"]
        );

        let files = manifest(Archive::Participant, &none).unwrap();
        util::write(&built.join("ibc"), b"bin").unwrap();
        stage(&files, &root.join("stage")).unwrap();
        assert!(root.join("stage/ibc").is_file());
        std::fs::remove_dir_all(&root).unwrap();
    }

    #[test]
    fn the_server_archive_is_built_for_linux_and_carries_what_an_organiser_installs() {
        let root = repo("server");
        let viewer = root.join("viewer/dist");
        let web = root.join("web/dist");
        let built = root.join("built");
        for target in RELEASE_TARGETS {
            let kinds = Archive::for_target(target, false);
            let linux = target.ends_with("-unknown-linux-musl");
            assert_eq!(kinds.contains(&Archive::Server), linux, "{target}");
            assert_eq!(kinds[0], Archive::Participant);
            assert!(Archive::for_target(target, true).contains(&Archive::Server));
        }
        let src = Sources {
            root: &root,
            built: &built,
            target: "aarch64-unknown-linux-musl",
            viewer: Some(&viewer),
            web: Some(&web),
        };
        let entries = manifest(Archive::Server, &src).unwrap();
        let mut want = vec![
            "ibc",
            "ibc-worker",
            "ibc-coordinator",
            "ibc-coordinator.service",
            "ibc-worker.service",
        ];
        want.extend(VIEWER);
        want.extend(["web/assets/web.js", "web/index.html"]);
        assert_eq!(names(&entries), want);
        assert_eq!(
            top_level(&entries),
            [
                "ibc",
                "ibc-worker",
                "ibc-coordinator",
                "ibc-coordinator.service",
                "ibc-worker.service",
                "viewer",
                "web"
            ]
        );
        assert_eq!(
            Archive::Server.stem("0.3.1", "aarch64-unknown-linux-musl"),
            "ibc-server-0.3.1-aarch64-unknown-linux-musl"
        );
        assert_eq!(
            Archive::Server.packages(),
            ["ibc-cli", "ibc-worker", "ibc-server"]
        );

        std::fs::remove_file(root.join("deploy/ibc-worker.service")).unwrap();
        let e = manifest(Archive::Server, &src).unwrap_err();
        assert!(e.contains("ibc-worker.service"), "{e}");
        std::fs::remove_dir_all(&root).unwrap();
    }

    #[test]
    fn a_viewer_without_an_engine_or_index_is_refused() {
        let root = tree("viewer", &["viewer/dist/index.html", "docs/RULES.md"]);
        assert!(check_viewer(&root.join("viewer/dist"))
            .unwrap_err()
            .contains("engine"));
        assert!(check_viewer(&root.join("docs"))
            .unwrap_err()
            .contains("index.html"));
        std::fs::remove_dir_all(&root).unwrap();
    }
}

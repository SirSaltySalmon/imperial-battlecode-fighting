//! A participant workspace: the nearest directory at or above a path that holds `sdk/VERSION`, which
//! `ibc init` writes (`embedded::MARKER`). Found by walking up from a path, like cargo finds `Cargo.toml`.

use crate::embedded;
use std::collections::BTreeSet;
use std::path::{Path, PathBuf};
use std::sync::Mutex;

/// The workspace containing `start` (a file or directory, relative to the current directory or absolute).
pub fn find(start: &Path) -> Option<PathBuf> {
    let start = std::path::absolute(start).ok()?;
    start
        .ancestors()
        .find(|dir| dir.join(embedded::MARKER).is_file())
        .map(Path::to_path_buf)
}

/// Directory names under `root/bots`, sorted.
pub fn bots(root: &Path) -> Vec<String> {
    let mut out: Vec<String> = std::fs::read_dir(root.join("bots"))
        .into_iter()
        .flatten()
        .flatten()
        .filter(|e| e.path().is_dir())
        .map(|e| e.file_name().to_string_lossy().into_owned())
        .collect();
    out.sort();
    out
}

/// `path` as the participant would type it: relative to the current directory when it is below it (the
/// usual case: run from the workspace root), absolute otherwise.
pub fn shown(path: &Path) -> String {
    let path = std::path::absolute(path).unwrap_or_else(|_| path.to_path_buf());
    let cwd = std::path::absolute(".").unwrap_or_default();
    path.strip_prefix(&cwd)
        .unwrap_or(&path)
        .display()
        .to_string()
}

/// `bots`, in the order a hint names them: the Python and Rust starters first (Python needs no compiler,
/// and Rust is the one participants most often have already), then the rest.
pub fn suggested_bots(root: &Path) -> Vec<String> {
    let mut out = bots(root);
    out.sort_by_key(|b| !matches!(b.as_str(), "py-starter" | "rust-starter"));
    out
}

/// A bot of the workspace at `root` other than `bot`, as `shown`, to suggest as its opponent.
pub fn opponent(root: &Path, bot: &Path) -> Option<String> {
    let bot = std::path::absolute(bot).ok()?;
    suggested_bots(root)
        .into_iter()
        .map(|name| root.join("bots").join(name))
        .find(|other| std::path::absolute(other).ok().as_ref() != Some(&bot))
        .map(|other| shown(&other))
}

/// A warning for building in a workspace whose `sdk/` does not match this binary (`None` when it matches,
/// or when `bot_dir` is not in a workspace at all).
pub fn staleness(bot_dir: &Path) -> Option<String> {
    let root = find(bot_dir)?;
    // A checkout may have turned the file's line ends into CRLF.
    let marker = std::fs::read_to_string(root.join(embedded::MARKER))
        .unwrap_or_default()
        .replace("\r\n", "\n");
    if marker == embedded::marker() {
        return None;
    }
    let me = env!("CARGO_PKG_VERSION");
    let sdk = root.join(embedded::SDK);
    Some(match marker.lines().next().unwrap_or_default().trim() {
        v if v == me => format!(
            "{} was written by a different build of ibc {me}: run `ibc init` to refresh it",
            sdk.display()
        ),
        "" => format!(
            "{} does not say which ibc wrote it: run `ibc init` to refresh it",
            sdk.display()
        ),
        v => format!(
            "{} was written by ibc {v} but this is ibc {me}: run `ibc init` to refresh it for this ibc, or \
             build with ibc {v}",
            sdk.display()
        ),
    })
}

/// Print the `staleness` warning for the workspace around `bot_dir`, once per workspace per process
/// (`ibc run` builds two bots, a batch many).
pub fn warn_if_stale(bot_dir: &Path) {
    static WARNED: Mutex<BTreeSet<PathBuf>> = Mutex::new(BTreeSet::new());
    let Some(root) = find(bot_dir) else { return };
    if !WARNED
        .lock()
        .unwrap_or_else(|e| e.into_inner())
        .insert(root)
    {
        return;
    }
    if let Some(warning) = staleness(bot_dir) {
        eprintln!("warning: {warning}");
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_workspace_is_where_sdk_version_is() {
        let dir = crate::init::tests::temp_dir("find");
        // A bot's own ibc.toml (build settings) or a bare sdk/ is not a workspace; the temp dir's
        // ancestors have no sdk/VERSION either.
        std::fs::write(dir.join("ibc.toml"), "[cpp]\nexceptions = true\n").unwrap();
        std::fs::create_dir_all(dir.join("sdk")).unwrap();
        assert_eq!(find(&dir.join("bots/x")), None);
        std::fs::write(dir.join(embedded::MARKER), embedded::marker()).unwrap();
        assert_eq!(
            find(&dir.join("bots/x")),
            Some(std::path::absolute(&dir).unwrap())
        );
        assert_eq!(staleness(&dir.join("bots/x")), None);
        let crlf = embedded::marker().replace('\n', "\r\n");
        std::fs::write(dir.join(embedded::MARKER), crlf).unwrap();
        assert_eq!(
            staleness(&dir.join("bots/x")),
            None,
            "CRLF line ends are no change"
        );
        for (marker, says) in [
            ("0.0.0\nkit 1\n", "ibc 0.0.0 but this is"),
            (
                &format!("{}\nkit 1\n", env!("CARGO_PKG_VERSION")),
                "a different build",
            ),
            ("", "does not say"),
        ] {
            std::fs::write(dir.join(embedded::MARKER), marker).unwrap();
            let warning = staleness(&dir.join("bots/x")).unwrap();
            assert!(warning.contains(says), "{warning}");
        }
        std::fs::remove_dir_all(&dir).unwrap();
    }

    #[test]
    fn an_opponent_is_another_bot() {
        let dir = crate::init::tests::temp_dir("opponent");
        for bot in ["a", "b"] {
            std::fs::create_dir_all(dir.join("bots").join(bot)).unwrap();
        }
        let other = opponent(&dir, &dir.join("bots/a")).unwrap();
        assert!(other.ends_with("b"), "{other}");
        let other = opponent(&dir, &dir.join("bots/b")).unwrap();
        assert!(other.ends_with("a"), "{other}");
        std::fs::remove_dir_all(dir.join("bots/b")).unwrap();
        assert_eq!(opponent(&dir, &dir.join("bots/a")), None);
        std::fs::remove_dir_all(&dir).unwrap();
    }
}

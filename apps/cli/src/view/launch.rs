//! Getting the viewer in front of the participant: the directory it is served from, the port it listens on,
//! and the browser that opens it.

use anyhow::{bail, Context, Result};
use std::net::TcpListener;
use std::path::{Path, PathBuf};
use std::process::{Command, Stdio};

const HOST: &str = "127.0.0.1";
const VIEWER_DIR_ENV: &str = "IBC_VIEWER_DIR";
/// The port `ibc view` listens on unless told otherwise, so a restarted viewer has the same address and an
/// open tab only needs a reload. When it is taken (often by another `ibc view`), any free port is used.
pub const DEFAULT_PORT: u16 = 8778;

/// The directory to serve: the first of `--viewer-dir`, the viewer beside the binary, `IBC_VIEWER_DIR`,
/// and a `viewer/dist` above the working directory or the binary.
pub fn find_viewer_dir(flag: Option<&Path>) -> Result<PathBuf> {
    let env = std::env::var_os(VIEWER_DIR_ENV).map(PathBuf::from);
    locate_viewer(
        flag,
        std::env::current_exe().ok().as_deref(),
        env.as_deref(),
        std::env::current_dir().ok().as_deref(),
    )
}

/// `find_viewer_dir` with its inputs given. A directory named by flag or variable must hold the viewer (a
/// wrong one is an error, not a reason to look further); the others are skipped when they do not.
fn locate_viewer(
    flag: Option<&Path>,
    exe: Option<&Path>,
    env: Option<&Path>,
    cwd: Option<&Path>,
) -> Result<PathBuf> {
    let has_index = |dir: &Path| dir.join("index.html").is_file();
    // A release archive, as `setup.sh` installs it: `ibc` and `viewer/` side by side.
    let beside_exe = exe
        .and_then(Path::parent)
        .map(|dir| dir.join("viewer"))
        .filter(|dir| has_index(dir));
    let named = flag
        .map(Path::to_path_buf)
        .or(beside_exe)
        .or_else(|| env.map(Path::to_path_buf));
    if let Some(dir) = named {
        if !has_index(&dir) {
            bail!(
                "{} has no index.html: give the built viewer, the `viewer` folder beside ibc or a \
                 repository's `viewer/dist` (built with `npm run build` in viewer/)",
                dir.display()
            );
        }
        return dir
            .canonicalize()
            .with_context(|| format!("resolving {}", dir.display()));
    }
    // A checkout: `viewer/dist` above the working directory or the binary (target/debug/ibc).
    for start in cwd.into_iter().chain(exe) {
        for dir in start.ancestors() {
            let candidate = dir.join("viewer").join("dist");
            if has_index(&candidate) {
                return candidate
                    .canonicalize()
                    .with_context(|| format!("resolving {}", candidate.display()));
            }
        }
    }
    bail!(
        "the replay viewer was not found. It ships beside ibc: run `./setup.sh` again (`setup.cmd` on \
         Windows) to reinstall both. Working in the ibc repository? Build it (`cd viewer && npm install && \
         npm run build`) and run `ibc view` inside the repository. Or point --viewer-dir or \
         {VIEWER_DIR_ENV} at a built viewer."
    )
}

/// Listen on `port` if one was asked for (taken is an error then), else on `DEFAULT_PORT` or a free one.
pub fn bind(port: Option<u16>) -> Result<TcpListener> {
    match port {
        Some(port) => {
            TcpListener::bind((HOST, port)).with_context(|| format!("listening on {HOST}:{port}"))
        }
        None => bind_preferred(DEFAULT_PORT),
    }
}

/// `preferred`, or any free port when it cannot be had (in use, or reserved as some Windows ports are).
pub fn bind_preferred(preferred: u16) -> Result<TcpListener> {
    match TcpListener::bind((HOST, preferred)) {
        Ok(listener) => Ok(listener),
        Err(e) => {
            let listener =
                TcpListener::bind((HOST, 0)).with_context(|| format!("listening on {HOST}"))?;
            let port = listener.local_addr()?.port();
            match e.kind() {
                std::io::ErrorKind::AddrInUse => {
                    eprintln!("port {preferred} is in use (another `ibc view`?), using {port}")
                }
                _ => eprintln!("port {preferred} is not available ({e}), using {port}"),
            }
            Ok(listener)
        }
    }
}

/// The command that opens `url` in the default browser on `os` (`std::env::consts::OS`), or `None` where
/// there is no standard one. On Windows `rundll32 url.dll,FileProtocolHandler` hands the URL to the shell
/// as one argument, where `cmd /c start` would split it at `&`.
pub fn browser_command(os: &str, url: &str) -> Option<Command> {
    let (program, before): (&str, &[&str]) = match os {
        "macos" => ("open", &[]),
        "windows" => ("rundll32", &["url.dll,FileProtocolHandler"]),
        "linux" | "freebsd" | "openbsd" | "netbsd" | "dragonfly" | "illumos" | "solaris" => {
            ("xdg-open", &[])
        }
        _ => return None,
    };
    let mut command = Command::new(program);
    command.args(before).arg(url);
    Some(command)
}

/// Open `url` in the default browser without waiting for it. Not managing to is a note, never an error:
/// the URL is printed anyway.
pub fn open_browser(url: &str) {
    const NOTE: &str = "could not open a browser: open the URL above";
    let Some(mut command) = browser_command(std::env::consts::OS, url) else {
        eprintln!("{NOTE}");
        return;
    };
    let program = command.get_program().to_string_lossy().into_owned();
    command
        .stdin(Stdio::null())
        .stdout(Stdio::null())
        .stderr(Stdio::null());
    match command.spawn() {
        // Reaped on a thread: `xdg-open` can take a moment, and the server must start now.
        Ok(mut child) => {
            std::thread::spawn(move || {
                if !child.wait().is_ok_and(|status| status.success()) {
                    eprintln!("{NOTE} ({program} failed)");
                }
            });
        }
        Err(e) => eprintln!("{NOTE} ({program}: {e})"),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn parts(command: &Command) -> Vec<String> {
        std::iter::once(command.get_program())
            .chain(command.get_args())
            .map(|s| s.to_string_lossy().into_owned())
            .collect()
    }

    /// A built viewer at `dir`.
    fn viewer_at(dir: &Path) -> PathBuf {
        std::fs::create_dir_all(dir).unwrap();
        std::fs::write(dir.join("index.html"), "viewer").unwrap();
        dir.canonicalize().unwrap()
    }

    #[test]
    fn looks_for_the_viewer_in_order() {
        let base = std::env::temp_dir().join(format!("ibc-view-test-{}-order", std::process::id()));
        let _ = std::fs::remove_dir_all(&base);
        let flag = viewer_at(&base.join("flag"));
        let env = viewer_at(&base.join("env"));
        let exe = base.join("install").join("bin").join("ibc");
        let cwd = base.join("work").join("bots");
        std::fs::create_dir_all(&cwd).unwrap();
        let (exe, cwd) = (Some(exe.as_path()), Some(cwd.as_path()));
        let none: Option<&Path> = None;

        // Nothing anywhere: the error speaks to a participant and to someone in the repository.
        let err = locate_viewer(none, exe, none, cwd).unwrap_err().to_string();
        assert!(
            err.contains("./setup.sh") && err.contains("npm run build"),
            "{err}"
        );
        // A checkout's `viewer/dist`, above the binary, then above the working directory.
        let above_exe = viewer_at(&base.join("install").join("viewer").join("dist"));
        assert_eq!(locate_viewer(none, exe, none, cwd).unwrap(), above_exe);
        let above_cwd = viewer_at(&base.join("work").join("viewer").join("dist"));
        assert_eq!(locate_viewer(none, exe, none, cwd).unwrap(), above_cwd);
        // IBC_VIEWER_DIR, then the viewer beside the binary, then --viewer-dir.
        assert_eq!(locate_viewer(none, exe, Some(&env), cwd).unwrap(), env);
        let beside = viewer_at(&base.join("install").join("bin").join("viewer"));
        assert_eq!(locate_viewer(none, exe, Some(&env), cwd).unwrap(), beside);
        assert_eq!(
            locate_viewer(Some(&flag), exe, Some(&env), cwd).unwrap(),
            flag
        );
        // A named directory without the viewer is an error, even with others to fall back on.
        let empty = base.join("work");
        assert!(locate_viewer(Some(&empty), exe, none, cwd).is_err());
        std::fs::remove_dir_all(&beside).unwrap();
        assert!(locate_viewer(none, exe, Some(&empty), cwd).is_err());
        std::fs::remove_dir_all(base).unwrap();
    }

    #[test]
    fn builds_the_browser_command_of_each_platform() {
        let url = "http://127.0.0.1:8778/?replay=/replay.ibcr&x=1";
        let on = |os| browser_command(os, url).map(|c| parts(&c));
        assert_eq!(on("macos").unwrap(), ["open", url]);
        assert_eq!(on("linux").unwrap(), ["xdg-open", url]);
        assert_eq!(on("freebsd").unwrap(), ["xdg-open", url]);
        // The URL stays one argument, `&` included, and no shell is involved.
        assert_eq!(
            on("windows").unwrap(),
            ["rundll32", "url.dll,FileProtocolHandler", url]
        );
        assert_eq!(on("plan9"), None);
    }

    #[test]
    fn falls_back_to_a_free_port_unless_one_was_asked_for() {
        let taken = TcpListener::bind((HOST, 0)).unwrap();
        let port = taken.local_addr().unwrap().port();
        let other = bind_preferred(port).unwrap();
        assert_ne!(other.local_addr().unwrap().port(), port);
        let err = bind(Some(port)).unwrap_err().to_string();
        assert!(err.contains(&port.to_string()), "{err}");
        // Not asserted: that the port is taken again once free. Another test's listener can claim it in
        // between, and the branch is a plain bind.
    }
}

//! The one downloader behind every toolchain: fetch a file over https, verify its sha256, and for an
//! archive unpack it into a directory of the per-user cache. wasi-sdk is installed with it, and so is
//! `rustup-init` fetched before it installs Rust.
//!
//! Downloading and unpacking are delegated to the system `curl` and `tar` (both ship with Windows 10+,
//! macOS and every Linux we target), so the CLI carries no HTTP or archive code.

use anyhow::{anyhow, bail, Context, Result};
use sha2::{Digest, Sha256};
use std::fs::File;
use std::io::Read;
use std::path::{Path, PathBuf};
use std::process::{Command, Stdio};

/// A pinned release archive (`.tar.gz`) that unpacks into one toolchain directory.
pub(super) struct Archive<'a> {
    /// Name and version, for messages, e.g. `wasi-sdk 33.0`.
    pub what: String,
    pub url: String,
    pub sha256: String,
    /// Size of the download, for the line printed before it starts.
    pub bytes: u64,
    /// The directory that holds the toolchain once installed. It only ever holds a complete one.
    pub dest: PathBuf,
    /// Is this a usable toolchain? Run on the unpacked tree before it replaces `dest`.
    pub check: &'a dyn Fn(&Path) -> Result<()>,
}

/// `dest` with `suffix` appended to its name (`wasi-sdk-33` -> `wasi-sdk-33.lock`).
pub(super) fn sibling(dest: &Path, suffix: &str) -> PathBuf {
    let mut name = dest.file_name().unwrap_or_default().to_os_string();
    name.push(suffix);
    dest.with_file_name(name)
}

/// Megabytes, for messages.
pub(super) fn megabytes(bytes: u64) -> String {
    format!("{} MB", (bytes + 500_000) / 1_000_000)
}

/// Hold an exclusive lock on `path` (created with its directory) until the returned file is dropped, so
/// only one ibc installs a given thing at a time. The OS drops the lock if the process dies, so it cannot
/// go stale.
pub(super) fn lock(path: &Path, what: &str) -> Result<File> {
    if let Some(dir) = path.parent() {
        std::fs::create_dir_all(dir).with_context(|| format!("creating {}", dir.display()))?;
    }
    let file = File::create(path).with_context(|| format!("creating {}", path.display()))?;
    if file.try_lock().is_err() {
        eprintln!("another ibc is installing {what}; waiting for it");
        file.lock()
            .with_context(|| format!("locking {}", path.display()))?;
    }
    Ok(file)
}

/// Install `archive` unless `dest` already holds a usable toolchain (or `force`). `local` is the same
/// archive already on disk (still verified) instead of a download. Returns whether anything was installed.
pub(super) fn install_archive(
    archive: &Archive,
    force: bool,
    local: Option<&Path>,
) -> Result<bool> {
    let dest = &archive.dest;
    let cache = dest
        .parent()
        .ok_or_else(|| anyhow!("bad cache path {}", dest.display()))?;
    let _lock = lock(&sibling(dest, ".lock"), &archive.what)?;
    if !force && (archive.check)(dest).is_ok() {
        return Ok(false);
    }
    let file = match local {
        Some(file) => file.to_path_buf(),
        None => {
            eprintln!(
                "downloading {} ({}) into {}",
                archive.what,
                megabytes(archive.bytes),
                dest.display()
            );
            fetch(&archive.url, &archive.sha256, cache)?
        }
    };
    let staging = sibling(dest, ".unpack");
    let unpacked = unpack(archive, &file, &staging);
    if local.is_none() {
        // Keep nothing: a good download is no longer needed, and one that does not unpack is suspect.
        let _ = std::fs::remove_file(&file);
    }
    unpacked?;
    if dest.exists() {
        std::fs::remove_dir_all(dest).with_context(|| format!("removing {}", dest.display()))?;
    }
    std::fs::rename(&staging, dest)
        .with_context(|| format!("moving {} to {}", staging.display(), dest.display()))?;
    (archive.check)(dest)?;
    Ok(true)
}

/// Download `url` into `dir` and verify it against `sha256`; returns the file, named
/// `<file>.partial`. An interrupted download is resumed, a corrupt one deleted.
pub(super) fn fetch(url: &str, sha256: &str, dir: &Path) -> Result<PathBuf> {
    std::fs::create_dir_all(dir).with_context(|| format!("creating {}", dir.display()))?;
    let name = url.rsplit('/').next().unwrap_or(url);
    let partial = dir.join(format!("{name}.partial"));
    // A complete file left by an interrupted install must not be "resumed" (curl would fail).
    if partial.is_file() && sha256_file(&partial)? == sha256 {
        return Ok(partial);
    }
    // Resume a partial download; if that fails (e.g. the partial is stale, or complete but corrupt, which
    // curl cannot resume), start over once from nothing.
    if download(url, &partial).is_err() {
        let _ = std::fs::remove_file(&partial);
        download(url, &partial)?;
    }
    if let Err(e) = verify(&partial, sha256) {
        // A bad download must not be resumed.
        let _ = std::fs::remove_file(&partial);
        return Err(e.context(format!("downloaded from {url}")));
    }
    Ok(partial)
}

/// The body of a small text file at `url` (a published `.sha256`).
pub(super) fn fetch_text(url: &str) -> Result<String> {
    let out = curl()
        .args(["--silent", "--show-error"])
        .arg(url)
        .stdin(Stdio::null())
        .stderr(Stdio::inherit())
        .output()
        .context("download with curl: could not start curl")?;
    if !out.status.success() {
        bail!("download of {url} with curl failed ({})", out.status);
    }
    String::from_utf8(out.stdout).with_context(|| format!("{url} is not text"))
}

fn verify(file: &Path, sha256: &str) -> Result<()> {
    let actual = sha256_file(file)?;
    if actual != sha256 {
        bail!(
            "{}: sha256 mismatch\n  expected {sha256}\n  actual   {actual}\nrefusing to use it",
            file.display()
        );
    }
    Ok(())
}

/// Verify `file` and unpack it into a fresh `staging` (dropping the archive's single top-level
/// directory), then check the result.
fn unpack(archive: &Archive, file: &Path, staging: &Path) -> Result<()> {
    verify(file, &archive.sha256)?;
    if staging.exists() {
        std::fs::remove_dir_all(staging)
            .with_context(|| format!("removing {}", staging.display()))?;
    }
    std::fs::create_dir_all(staging).with_context(|| format!("creating {}", staging.display()))?;
    let mut tar = Command::new(tar_program());
    tar.arg("-xzf")
        .arg(file)
        .arg("-C")
        .arg(staging)
        .arg("--strip-components=1");
    run(&mut tar, "unpack with tar")?;
    (archive.check)(staging).context("the unpacked archive")
}

/// sha256 of a file, streamed (the Windows wasi-sdk archive is over 600 MB).
fn sha256_file(path: &Path) -> Result<String> {
    let mut file = File::open(path).with_context(|| format!("opening {}", path.display()))?;
    let mut hasher = Sha256::new();
    let mut buf = vec![0u8; 1 << 20];
    loop {
        let n = file
            .read(&mut buf)
            .with_context(|| format!("reading {}", path.display()))?;
        if n == 0 {
            break;
        }
        hasher.update(&buf[..n]);
    }
    Ok(hasher
        .finalize()
        .iter()
        .map(|b| format!("{b:02x}"))
        .collect())
}

/// The system tar. On Windows the bsdtar in System32 is used on purpose: a GNU tar found on PATH
/// (Git Bash, MSYS) reads `C:\...` as a remote host.
fn tar_program() -> PathBuf {
    if cfg!(windows) {
        if let Some(root) = std::env::var_os("SystemRoot") {
            let tar = Path::new(&root).join("System32").join("tar.exe");
            if tar.is_file() {
                return tar;
            }
        }
    }
    PathBuf::from("tar")
}

pub(super) fn run(cmd: &mut Command, what: &str) -> Result<()> {
    let status = cmd
        .stdin(Stdio::null())
        .status()
        .with_context(|| format!("{what}: could not start {:?}", cmd.get_program()))?;
    if !status.success() {
        bail!("{what} failed ({status})");
    }
    Ok(())
}

fn curl() -> Command {
    let mut cmd = Command::new("curl");
    cmd.args(["--fail", "--location", "--proto", "=https", "--retry", "3"]);
    cmd
}

fn download(url: &str, to: &Path) -> Result<()> {
    let mut cmd = curl();
    cmd.args(["--continue-at", "-", "--output"])
        .arg(to)
        .arg(url);
    run(&mut cmd, "download with curl")
}

#[cfg(test)]
mod tests {
    use super::*;

    fn has_tool(dir: &Path) -> Result<()> {
        if dir.join("bin").join("tool").is_file() {
            Ok(())
        } else {
            bail!("no bin/tool")
        }
    }

    #[test]
    fn checks_the_hash_strips_the_top_directory_and_replaces_what_is_there() {
        let tmp = std::env::temp_dir().join(format!("ibc-install-test-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&tmp);
        let top = tmp.join("src").join("sdk-0.0");
        std::fs::create_dir_all(top.join("bin")).unwrap();
        std::fs::write(top.join("bin").join("tool"), b"not a tool").unwrap();
        std::fs::write(top.join("VERSION"), b"0.0\n").unwrap();
        let file = tmp.join("sdk.tar.gz");
        let mut tar = Command::new(tar_program());
        tar.arg("-czf")
            .arg(&file)
            .arg("-C")
            .arg(tmp.join("src"))
            .arg("sdk-0.0");
        run(&mut tar, "tar").unwrap();
        let sha = sha256_file(&file).unwrap();
        assert_eq!(sha, ibc_replay::sha256_hex(&std::fs::read(&file).unwrap()));

        let mut archive = Archive {
            what: "test sdk".into(),
            // Never fetched: the test installs from the file on disk.
            url: "https://invalid.example/sdk.tar.gz".into(),
            sha256: "0".repeat(64),
            bytes: 0,
            dest: tmp.join("cache").join("sdk-0"),
            check: &has_tool,
        };
        let wrong = install_archive(&archive, false, Some(&file)).unwrap_err();
        assert!(
            format!("{wrong:#}").contains("sha256 mismatch"),
            "{wrong:#}"
        );
        assert!(!archive.dest.exists());

        archive.sha256 = sha;
        assert!(install_archive(&archive, false, Some(&file)).unwrap());
        assert!(archive.dest.join("VERSION").is_file());
        // Installed: a second run does nothing, a forced one replaces it.
        assert!(!install_archive(&archive, false, Some(&file)).unwrap());
        assert!(install_archive(&archive, true, Some(&file)).unwrap());
        assert!(!sibling(&archive.dest, ".unpack").exists());
        // A file already downloaded and verified is reused, not fetched again.
        let cached = tmp.join("cache").join("sdk.tar.gz.partial");
        std::fs::copy(&file, &cached).unwrap();
        assert_eq!(
            fetch(&archive.url, &archive.sha256, &tmp.join("cache")).unwrap(),
            cached
        );
        std::fs::remove_dir_all(&tmp).unwrap();
    }

    #[test]
    fn names_sit_next_to_the_destination() {
        let dest = Path::new("cache").join("wasi-sdk-33");
        assert_eq!(
            sibling(&dest, ".lock"),
            Path::new("cache").join("wasi-sdk-33.lock")
        );
        assert_eq!(megabytes(181_708_059), "182 MB");
    }
}

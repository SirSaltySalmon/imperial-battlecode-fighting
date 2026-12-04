//! `distribution.json`: what the coordinator serves at `GET /v1/distribution` (set `IBC_DISTRIBUTION` to
//! the file) and what `ibc update` reads to tell a participant that their `ibc` is not the ladder's: the
//! version and the patch identity. It names no downloads: participants get `ibc` through the template
//! repository, whose setup script downloads it from the template's own release (`./setup.sh update`),
//! never from this repository's, so this repository can stay private.
//!
//! `cargo xtask dist` rewrites it after every archive it packs; `cargo xtask dist distribution [dir]`
//! writes it on its own (the release job runs it once).

use crate::patch_id::PatchId;
use crate::util::{self, Result};
use serde::{Deserialize, Serialize};
use std::path::Path;

pub const FILE: &str = "distribution.json";

#[derive(Debug, Serialize, Deserialize)]
pub struct Distribution {
    /// Version of `ibc` (the engine version).
    pub version: String,
    pub patch: PatchId,
}

pub fn write(dir: &Path, version: &str, patch: &PatchId) -> Result<()> {
    let dist = Distribution {
        version: version.to_string(),
        patch: patch.clone(),
    };
    let mut text = serde_json::to_string_pretty(&dist).map_err(|e| e.to_string())?;
    text.push('\n');
    util::write(&dir.join(FILE), text.as_bytes())?;
    println!("{}", dir.join(FILE).display());
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn writes_the_version_and_patch() {
        let patch = PatchId {
            engine: "0.3.1".into(),
            ruleset_hash: "00d2cae8a4f4c61b".into(),
            wasmtime: "36.0.2".into(),
            abi: 1,
        };
        let dir =
            std::env::temp_dir().join(format!("ibc-xtask-distribution-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&dir);
        std::fs::create_dir_all(&dir).unwrap();
        write(&dir, "0.3.1", &patch).unwrap();
        let text = std::fs::read_to_string(dir.join(FILE)).unwrap();
        std::fs::remove_dir_all(&dir).unwrap();
        let d: Distribution = serde_json::from_str(&text).unwrap();
        assert_eq!(d.version, "0.3.1");
        assert_eq!(d.patch, patch);
    }
}

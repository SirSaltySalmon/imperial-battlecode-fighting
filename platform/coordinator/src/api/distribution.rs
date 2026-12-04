//! `GET /v1/distribution`: the version and patch identity of the `ibc` the ladder runs, read from the
//! current patch (`POST /v1/admin/patch`), so switching the patch is also what tells participants. `ibc`
//! reads it to warn participants that they are out of date; they upgrade from the template repository, so it
//! names no downloads. Rented workers read `version` to pick the server archive to install.

use super::AppState;
use crate::db;
use crate::error::{ApiError, ApiResult};
use crate::model::Patch;
use axum::extract::State;
use axum::Json;
use serde_json::{json, Value};

pub async fn distribution(State(app): AppState) -> ApiResult<Json<Value>> {
    let patch = app.db.tx(db::current_patch)?.ok_or_else(|| {
        ApiError::not_found(
            "this server publishes no distribution yet: no current patch is set (POST /v1/admin/patch)",
        )
    })?;
    Ok(Json(document(&patch)))
}

/// The engine version is the release version: one tag, `v<engine>`, builds every archive.
fn document(patch: &Patch) -> Value {
    json!({"version": patch.engine, "patch": patch})
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_version_is_the_patch_engine() {
        let patch = Patch {
            engine: "0.2.0".into(),
            ruleset_hash: "abc".into(),
            wasmtime: "30.0.0".into(),
        };
        assert_eq!(
            document(&patch),
            json!({"version": "0.2.0",
                   "patch": {"engine": "0.2.0", "ruleset_hash": "abc", "wasmtime": "30.0.0"}})
        );
    }
}

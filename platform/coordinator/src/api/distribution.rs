//! `GET /v1/distribution`: the version and patch of the `ibc` the ladder runs, as written by
//! `cargo xtask dist` (`distribution.json`). `ibc` reads it to tell participants that they are out of
//! date; they upgrade from the template repository, so the file names no downloads.
//!
//! The file named by `IBC_DISTRIBUTION` is read on every request, so publishing a release is replacing that
//! file: no restart. It is small and requested at most once a day per participant.

use super::AppState;
use crate::error::{ApiError, ApiResult};
use axum::extract::State;
use axum::Json;
use serde_json::Value;
use std::fmt::Display;
use std::io;
use std::path::Path;

pub async fn distribution(State(app): AppState) -> ApiResult<Json<Value>> {
    let Some(path) = app.cfg.distribution_file.clone() else {
        return Err(ApiError::not_found(
            "this server publishes no distribution: set IBC_DISTRIBUTION to a distribution.json written by \
             `cargo xtask dist`",
        ));
    };
    let doc = tokio::task::spawn_blocking(move || load(&path))
        .await
        .map_err(ApiError::internal)??;
    Ok(Json(doc))
}

/// Read and check the file: an object with a `version` string. A file
/// that is not there yet is a 404, like no file configured; one that cannot be read or is malformed is a
/// 500, for the operator to fix.
pub fn load(path: &Path) -> ApiResult<Value> {
    let broken =
        |e: &dyn Display| ApiError::internal(format!("IBC_DISTRIBUTION {}: {e}", path.display()));
    let text = std::fs::read_to_string(path).map_err(|e| match e.kind() {
        io::ErrorKind::NotFound => ApiError::not_found(format!(
            "this server publishes no distribution: IBC_DISTRIBUTION names {}, which does not exist; put \
             the distribution.json written by `cargo xtask dist` there",
            path.display()
        )),
        _ => broken(&e),
    })?;
    let doc: Value = serde_json::from_str(&text).map_err(|e| broken(&e))?;
    check(&doc).map_err(|e| broken(&e))?;
    Ok(doc)
}

fn check(doc: &Value) -> Result<(), String> {
    if !doc["version"].as_str().is_some_and(|v| !v.is_empty()) {
        return Err("`version` must be a non-empty string".into());
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn a_distribution_needs_a_version() {
        assert!(check(&json!({"version": "0.2.0", "patch": {}})).is_ok());
        assert!(check(&json!({"version": "0.2.0"})).is_ok());
        assert!(check(&json!({"version": ""})).is_err());
        assert!(check(&json!({"patch": {}})).is_err());
    }
}

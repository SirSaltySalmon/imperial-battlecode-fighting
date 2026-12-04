//! What the operators run around the server: the published distribution, backups and replay retention.
//! The binary's environment is tested with the binary (apps/coordinator/tests/environment.rs).

mod common;

use axum::http::StatusCode;
use common::{Harness, MockWorker, ADMIN};
use ibc_coordinator::maintenance::{self, BackupReport};
use ibc_coordinator::model::Class;
use ibc_coordinator::util::{now_ms, random_hex};
use serde_json::{json, Value};

fn scratch(tag: &str) -> std::path::PathBuf {
    std::env::temp_dir().join(format!("ibc-ops-{tag}-{}", random_hex(6)))
}

#[tokio::test]
async fn the_distribution_is_the_current_patch() {
    let h = Harness::new(|_| {});
    let (status, err) = h.call("GET", "/v1/distribution", None, Value::Null).await;
    assert_eq!(status, StatusCode::NOT_FOUND);
    let message = err["message"].as_str().unwrap();
    assert!(
        message.contains("no current patch") && message.contains("/v1/admin/patch"),
        "{err}"
    );

    // Switching the patch is publishing the release: no file, no restart.
    for engine in ["0.2.0", "0.3.0"] {
        let patch =
            json!({"engine": engine, "ruleset_hash": "00112233aabbccdd", "wasmtime": "51.0.0"});
        h.admin("POST", "/v1/admin/patch", patch.clone()).await;
        assert_eq!(
            h.ok("GET", "/v1/distribution", None, Value::Null).await,
            json!({"version": engine, "patch": patch})
        );
    }
}

/// One unranked and one ranked series of two games between alpha and beta, all played.
async fn played_league(h: &Harness) -> (Value, Value) {
    let teams = h.league(&["alpha", "beta"]).await;
    let unranked = h
        .ok(
            "POST",
            "/v1/scrims",
            Some(&teams[0].1),
            json!({"opponent_team_id": "beta", "games": 2}),
        )
        .await;
    let batch = h
        .admin(
            "POST",
            "/v1/admin/ranked-batch",
            json!({"pairings": [["alpha", "beta"]], "games": 2}),
        )
        .await;
    let w = MockWorker::register(h, "w", true).await;
    for job in w.lease(h, 8, 0).await {
        let (status, out) = w.complete(h, &job).await;
        assert!(status.is_success(), "{out}");
    }
    h.app.sweep().unwrap();
    let path = format!("/v1/series/{}", batch["series"][0].as_str().unwrap());
    let ranked = h.ok("GET", &path, None, Value::Null).await;
    let path = format!("/v1/series/{}", unranked["series_id"].as_str().unwrap());
    let unranked = h.ok("GET", &path, None, Value::Null).await;
    assert_eq!(
        (ranked["state"].as_str(), unranked["state"].as_str()),
        (Some("done"), Some("done"))
    );
    (unranked, ranked)
}

async fn replay_status(h: &Harness, series: &Value) -> Vec<StatusCode> {
    let mut out = Vec::new();
    for m in series["matches"].as_array().unwrap() {
        // The stored record: the mock worker's replays are not real .ibcr files, so only view=full serves them.
        let url = format!("{}?view=full", m["replay_url"].as_str().unwrap());
        out.push(h.raw("GET", &url, Some(ADMIN), Vec::new()).await.0);
    }
    out
}

#[tokio::test]
async fn backups_snapshot_the_database_and_copy_only_new_blobs() {
    let h = Harness::new(|_| {});
    played_league(&h).await;
    let dest = scratch("backup");
    let first = maintenance::backup(h.data_dir(), &dest).unwrap();
    assert!(
        first.database_bytes > 0 && first.blobs_copied >= 6,
        "{first:?}"
    );
    assert_eq!(first.blobs_present, 0);
    let again = maintenance::backup(h.data_dir(), &dest).unwrap();
    assert_eq!(
        again,
        BackupReport {
            database_bytes: again.database_bytes,
            blobs_copied: 0,
            blobs_present: first.blobs_copied,
            bytes_copied: 0,
        }
    );

    // The backup is a working data directory: open it and find the same ladder.
    let restored = ibc_coordinator::App::open(h.app.cfg.clone(), &dest).unwrap();
    let ladder = |app: &ibc_coordinator::App| {
        app.db
            .tx(|tx| ibc_coordinator::db::ratings::public_ladder(tx, app.rating.as_ref(), &app.cfg))
            .unwrap()
    };
    assert_eq!(ladder(&restored), ladder(&h.app));
    drop(restored);
    std::fs::remove_dir_all(&dest).unwrap();
}

#[tokio::test]
async fn pruning_deletes_old_replays_of_the_chosen_kinds_only() {
    let h = Harness::new(|_| {});
    let (unranked, ranked) = played_league(&h).await;
    // A stand-alone bench job: its result is a cache for re-submissions, so its replay is never pruned.
    h.enqueue("bench", 7).await;
    let w = MockWorker::register(&h, "bench-worker", true).await;
    let job = w.lease_one(&h).await;
    assert!(w.complete(&h, &job).await.0.is_success());
    let ok = vec![StatusCode::OK; 2];
    assert_eq!(replay_status(&h, &unranked).await, ok);

    // Nothing is older than a day yet.
    let day_ago = now_ms() - 86_400_000;
    let r = maintenance::prune_replays(h.data_dir(), &[Class::Unranked], day_ago, false).unwrap();
    assert_eq!((r.replays, r.deleted), (0, 0));

    let later = now_ms() + 1_000;
    let dry =
        maintenance::prune_replays(h.data_dir(), &[Class::Unranked, Class::Bench], later, true)
            .unwrap();
    assert_eq!((dry.replays, dry.deleted), (2, 2));
    assert_eq!(replay_status(&h, &unranked).await, ok);

    let r =
        maintenance::prune_replays(h.data_dir(), &[Class::Unranked, Class::Bench], later, false)
            .unwrap();
    assert_eq!(r, dry);
    let gone = vec![StatusCode::NOT_FOUND; 2];
    assert_eq!(replay_status(&h, &unranked).await, gone);
    assert_eq!(replay_status(&h, &ranked).await, ok);
    // Results stay: the series still shows who won.
    let path = format!("/v1/series/{}", unranked["series_id"].as_str().unwrap());
    let after = h.ok("GET", &path, None, Value::Null).await;
    assert_eq!(
        after["matches"][0]["outcome"],
        unranked["matches"][0]["outcome"]
    );

    // Running it again finds the same matches but nothing left to delete.
    let r = maintenance::prune_replays(h.data_dir(), &[Class::Unranked], later, false).unwrap();
    assert_eq!((r.replays, r.deleted), (2, 0));
}

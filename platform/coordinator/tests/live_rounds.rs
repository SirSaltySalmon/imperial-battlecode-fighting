//! Live rounds: the last rounds of a bracket are held for a streamed final. An organiser queues each held
//! pairing, its games are for the organisers only (sealed), and its result is public once revealed.

mod common;

use axum::body::Body;
use axum::http::{HeaderMap, Request, StatusCode};
use common::{bot_wasm, Harness, MockWorker, ADMIN};
use http_body_util::BodyExt;
use ibc_coordinator::config::Scenarios;
use ibc_coordinator::util::sha256_hex;
use serde_json::{json, Value};
use tower::ServiceExt;

const OK: StatusCode = StatusCode::OK;
const NOT_FOUND: StatusCode = StatusCode::NOT_FOUND;
const CONFLICT: StatusCode = StatusCode::CONFLICT;
const BOSS: &str = "boss@x.org";

/// How a request authenticates.
#[derive(Clone, Copy)]
enum Auth<'a> {
    Anon,
    Bearer(&'a str),
    /// Session cookie, with the CSRF header.
    Cookie(&'a str),
}
use Auth::{Anon, Bearer, Cookie};

struct Res {
    status: StatusCode,
    headers: HeaderMap,
    body: Value,
}

impl Res {
    #[track_caller]
    fn is(self, status: StatusCode, error: Option<&str>) -> Res {
        assert_eq!(self.status, status, "{}", self.body);
        if let Some(error) = error {
            assert_eq!(self.body["error"], error, "{}", self.body);
        }
        self
    }

    fn cache(&self) -> Option<&str> {
        self.headers
            .get("cache-control")
            .map(|v| v.to_str().unwrap())
    }
}

async fn send(h: &Harness, method: &str, path: &str, auth: Auth<'_>, body: Value) -> Res {
    let mut req = Request::builder().method(method).uri(path);
    match auth {
        Anon => {}
        Bearer(t) => req = req.header("authorization", format!("Bearer {t}")),
        Cookie(s) => {
            req = req
                .header("cookie", format!("ibc_session={s}"))
                .header("x-ibc-csrf", "1")
        }
    }
    let bytes = if body.is_null() {
        Vec::new()
    } else {
        body.to_string().into_bytes()
    };
    let res = ibc_coordinator::api::router(h.app.clone())
        .oneshot(req.body(Body::from(bytes)).unwrap())
        .await
        .unwrap();
    let (status, headers) = (res.status(), res.headers().clone());
    let bytes = res.into_body().collect().await.unwrap().to_bytes();
    Res {
        status,
        headers,
        body: serde_json::from_slice(&bytes).unwrap_or(Value::Null),
    }
}

/// A coordinator whose games are played without maps, `BOSS` an organiser by email.
fn harness() -> Harness {
    Harness::new(|c| {
        c.scenarios = Scenarios::None;
        c.auth.argon2_memory_kib = 64;
        c.auth.admin_emails = vec![BOSS.into()];
    })
}

/// Register a user; returns their session token.
async fn register(h: &Harness, email: &str) -> String {
    let body = json!({"email": email, "password": "hunter2hunter2", "display_name": "x"});
    let res = send(h, "POST", "/v1/auth/register", Anon, body).await;
    res.is(StatusCode::CREATED, None).body["session_token"]
        .as_str()
        .unwrap()
        .to_string()
}

/// A locked and started tournament of every team, one game per pairing.
async fn started(h: &Harness, format: &str, live_rounds: Option<u32>) -> String {
    let mut body = json!({"name": "cup", "format": format, "games": 1});
    if let Some(n) = live_rounds {
        body["live_rounds"] = json!(n);
    }
    let t = h.admin("POST", "/v1/admin/tournaments", body).await;
    assert_eq!(t["live_rounds"], live_rounds.unwrap_or(0));
    let id = t["id"].as_str().unwrap().to_string();
    act(h, &id, "lock").await;
    act(h, &id, "start").await;
    id
}

async fn act(h: &Harness, id: &str, action: &str) -> Value {
    let path = format!("/v1/admin/tournaments/{id}/{action}");
    h.admin("POST", &path, Value::Null).await
}

/// `POST .../pairings/{idx}/{queue|reveal}` as the admin token.
async fn pairing(h: &Harness, id: &str, idx: u32, action: &str) -> Res {
    let path = format!("/v1/admin/tournaments/{id}/pairings/{idx}/{action}");
    send(h, "POST", &path, Bearer(ADMIN), Value::Null).await
}

async fn view(h: &Harness, id: &str, auth: Auth<'_>) -> Value {
    let res = send(
        h,
        "GET",
        &format!("/v1/tournaments/{id}"),
        auth,
        Value::Null,
    )
    .await;
    res.is(OK, None).body
}

fn pairings(view: &Value) -> Vec<Value> {
    view["rounds"]
        .as_array()
        .unwrap()
        .iter()
        .flat_map(|r| r["pairings"].as_array().unwrap().clone())
        .collect()
}

/// Play every queued job with a trusted worker (the bot with the smaller hash wins), closing series, until
/// nothing is left.
async fn run_out(h: &Harness, w: &MockWorker) -> usize {
    let mut played = 0;
    loop {
        let n = w.drain(h).await;
        h.app.sweep().unwrap();
        if n == 0 {
            return played;
        }
        played += n;
    }
}

/// The paths of a series, its first game and that game's stored replay.
fn sealed_paths(series: &str) -> [String; 3] {
    [
        format!("/v1/series/{series}"),
        format!("/v1/matches/{series}-0"),
        format!("/v1/matches/{series}-0/replay?view=full"),
    ]
}

/// Nobody but the organisers reads the games of `series`: 404 to the public and to `teams` (whatever
/// view they ask for), 200 and never cached for the admin token and the organiser `boss`'s session.
async fn only_organisers_read(h: &Harness, series: &str, teams: &[&str], boss: &str) {
    for path in sealed_paths(series) {
        let public = path.replace("?view=full", "");
        send(h, "GET", &public, Anon, Value::Null)
            .await
            .is(NOT_FOUND, None);
        for token in teams {
            for p in [&public, &path.replace("full", "team")] {
                send(h, "GET", p, Bearer(token), Value::Null)
                    .await
                    .is(NOT_FOUND, None);
            }
        }
        for auth in [Bearer(ADMIN), Cookie(boss)] {
            let res = send(h, "GET", &path, auth, Value::Null).await.is(OK, None);
            assert_eq!(res.cache(), Some("private, no-store"), "{path}");
        }
    }
    // Never listed, for anyone.
    for auth in [Anon, Bearer(ADMIN), Cookie(boss)] {
        let path = format!("/v1/matches?series={series}");
        let list = send(h, "GET", &path, auth, Value::Null).await.is(OK, None);
        assert_eq!(list.body["matches"], json!([]));
        let all = send(h, "GET", "/v1/matches", auth, Value::Null).await;
        let all = all.body["matches"].as_array().unwrap().clone();
        assert!(all.iter().all(|m| m["series_id"] != series), "{all:?}");
    }
}

/// No result of a pairing that is not revealed shows: no winner, score, games or decision, and for the
/// public no series either.
fn shows_no_result(p: &Value, public: bool) {
    for field in ["winner", "games_won", "score", "decided_by"] {
        assert!(p[field].is_null(), "{field}: {p}");
    }
    assert_eq!(p["revealed"], false, "{p}");
    if public {
        assert!(p["series_id"].is_null() && p["decided"].is_null(), "{p}");
    }
}

#[tokio::test]
async fn a_held_final_is_queued_sealed_and_revealed_by_an_organiser() {
    let h = harness();
    let teams = h.league(&["alpha", "beta", "gamma", "delta"]).await;
    let boss = register(&h, BOSS).await;
    let id = started(&h, "single", Some(1)).await;
    let w = MockWorker::register(&h, "w", true).await;

    // The semi-finals play as usual; the final is held, so nothing queues it.
    assert_eq!(run_out(&h, &w).await, 2);
    let public = view(&h, &id, Anon).await;
    assert_eq!(public["view"], "public");
    let rounds = public["rounds"].as_array().unwrap();
    let names: Vec<_> = rounds
        .iter()
        .map(|r| (&r["name"], &r["from_end"]))
        .collect();
    assert_eq!(
        names,
        [
            (&json!("Semi-finals"), &json!(1)),
            (&json!("Final"), &json!(0))
        ]
    );
    let [semi, _, final_] = &pairings(&public)[..] else {
        panic!("{public}")
    };
    assert_eq!(
        (&semi["state"], &semi["held"]),
        (&json!("done"), &json!(false))
    );
    assert!(semi["series_id"].is_string() && semi["winner"].is_string());
    assert_eq!(
        (&final_["state"], &final_["held"], &final_["idx"]),
        (&json!("ready"), &json!(true), &json!(2))
    );
    assert!(final_["a"].is_string() && final_["b"].is_string());
    assert_eq!(public["status"], "running");
    assert!(w.lease(&h, 16, 0).await.is_empty());

    // The organiser's errors: a pairing that is not held, one with no result, an unknown one.
    pairing(&h, &id, 0, "queue")
        .await
        .is(CONFLICT, Some("not_held"));
    pairing(&h, &id, 2, "reveal")
        .await
        .is(CONFLICT, Some("not_decided"));
    pairing(&h, &id, 0, "reveal")
        .await
        .is(CONFLICT, Some("already_revealed"));
    pairing(&h, &id, 3, "queue").await.is(NOT_FOUND, None);
    // Anyone else may not.
    let path = format!("/v1/admin/tournaments/{id}/pairings/2/queue");
    for token in [&teams[0].1, &register(&h, "ada@x.org").await] {
        let res = send(&h, "POST", &path, Bearer(token), Value::Null).await;
        assert_eq!(res.status, StatusCode::UNAUTHORIZED);
    }

    // Queued by an admin user's session: sealed, and its series is for the organisers only.
    let res = send(&h, "POST", &path, Cookie(&boss), Value::Null)
        .await
        .is(OK, None);
    let final_ = pairings(&res.body).remove(2);
    assert_eq!(
        (&final_["state"], &final_["decided"]),
        (&json!("sealed"), &json!(false))
    );
    let series = final_["series_id"].as_str().unwrap().to_string();
    pairing(&h, &id, 2, "queue")
        .await
        .is(CONFLICT, Some("already_queued"));
    // Whoever plays a sealed game sees who won: only a trusted worker gets one.
    let volunteer = MockWorker::register(&h, "volunteer", false).await;
    assert!(volunteer.lease(&h, 16, 0).await.is_empty());
    assert_eq!(run_out(&h, &w).await, 1);

    // Decided, still sealed: the organiser sees it is ready to watch, nobody sees who won.
    let organiser = view(&h, &id, Cookie(&boss)).await;
    assert_eq!(organiser["view"], "organiser");
    let final_ = pairings(&organiser).remove(2);
    assert_eq!(
        (&final_["state"], &final_["decided"]),
        (&json!("sealed"), &json!(true))
    );
    assert_eq!(final_["series_id"], series.as_str());
    shows_no_result(&final_, false);
    for v in [&organiser, &view(&h, &id, Anon).await] {
        assert_eq!(v["status"], "running");
        assert!(v["winner"].is_null() && v["finished_at"].is_null());
    }
    shows_no_result(&pairings(&view(&h, &id, Anon).await)[2], true);
    let finalists: Vec<&str> = teams.iter().map(|t| t.1.as_str()).collect();
    only_organisers_read(&h, &series, &finalists, &boss).await;
    let res = send(
        &h,
        "GET",
        &format!("/v1/tournaments/{id}"),
        Bearer(ADMIN),
        Value::Null,
    )
    .await;
    assert_eq!(res.cache(), Some("private, no-store"));

    // Revealed: public, and the champion's pairing finishes the tournament. Once only.
    let revealed = pairing(&h, &id, 2, "reveal").await.is(OK, None).body;
    assert_eq!(revealed["status"], "finished");
    let final_ = pairings(&revealed).remove(2);
    assert_eq!(
        (&final_["state"], &final_["revealed"]),
        (&json!("done"), &json!(true))
    );
    assert_eq!(revealed["winner"], final_["winner"]);
    pairing(&h, &id, 2, "reveal")
        .await
        .is(CONFLICT, Some("already_revealed"));
    let public = view(&h, &id, Anon).await;
    assert_eq!(pairings(&public)[2]["series_id"], series.as_str());
    assert!(public["winner"].is_string() && public["finished_at"].is_string());
    for path in sealed_paths(&series) {
        let res = send(
            &h,
            "GET",
            &path.replace("?view=full", ""),
            Anon,
            Value::Null,
        )
        .await;
        if path.ends_with("view=full") {
            // Found, not hidden: the stored record is for the organisers, as for any game. (The mock's
            // replay is not a real one, so the public view of it could not be made.)
            assert_eq!(
                send(&h, "GET", &path, Anon, Value::Null).await.status,
                StatusCode::UNAUTHORIZED
            );
        } else {
            assert_eq!(res.is(OK, None).cache(), None);
        }
    }
}

#[tokio::test]
async fn a_sealed_result_never_shows_through_a_later_seat() {
    let h = harness();
    h.league(&["alpha", "beta", "gamma", "delta"]).await;
    let id = started(&h, "single", Some(2)).await;
    let w = MockWorker::register(&h, "w", true).await;
    // Everything is held: nothing is queued at start.
    assert!(w.lease(&h, 16, 0).await.is_empty());
    let organiser = view(&h, &id, Bearer(ADMIN)).await;
    let states: Vec<_> = pairings(&organiser)
        .iter()
        .map(|p| p["state"].clone())
        .collect();
    assert_eq!(states, [json!("ready"), json!("ready"), json!("waiting")]);
    pairing(&h, &id, 2, "queue")
        .await
        .is(CONFLICT, Some("not_ready"));
    pairing(&h, &id, 0, "queue").await.is(OK, None);
    pairing(&h, &id, 1, "queue").await.is(OK, None);
    run_out(&h, &w).await;

    // Both semi-finals are decided and sealed: the final's seats are unknown, for the organisers too.
    for auth in [Anon, Bearer(ADMIN)] {
        let v = view(&h, &id, auth).await;
        let all = pairings(&v);
        for semi in &all[..2] {
            assert_eq!(semi["state"], "sealed");
            shows_no_result(semi, matches!(auth, Anon));
        }
        assert_eq!(all[2]["state"], "waiting");
        assert!(all[2]["a"].is_null() && all[2]["b"].is_null() && all[2]["a_name"].is_null());
    }
    pairing(&h, &id, 2, "queue")
        .await
        .is(CONFLICT, Some("not_ready"));
    // One revealed: one seat of the final is known.
    pairing(&h, &id, 0, "reveal").await.is(OK, None);
    let v = view(&h, &id, Anon).await;
    let final_ = pairings(&v).remove(2);
    assert_eq!(final_["state"], "waiting");
    assert!(final_["a"].is_string() && final_["b"].is_null());
    pairing(&h, &id, 2, "queue")
        .await
        .is(CONFLICT, Some("not_ready"));
    pairing(&h, &id, 1, "reveal").await.is(OK, None);
    assert_eq!(pairings(&view(&h, &id, Anon).await)[2]["state"], "ready");
    pairing(&h, &id, 2, "queue").await.is(OK, None);
}

#[tokio::test]
async fn live_rounds_are_set_before_the_start_and_only_on_a_running_bracket_are_pairings_queued() {
    let h = harness();
    h.league(&["alpha", "beta", "gamma"]).await;
    let created = h
        .admin(
            "POST",
            "/v1/admin/tournaments",
            json!({"name": "cup", "format": "double", "games": 1}),
        )
        .await;
    let id = created["id"].as_str().unwrap().to_string();
    let path = format!("/v1/admin/tournaments/{id}/live-rounds");
    let set = |n: Value| send(&h, "POST", &path, Bearer(ADMIN), json!({"live_rounds": n}));
    set(json!(65)).await.is(StatusCode::BAD_REQUEST, None);
    set(json!(-1)).await.is(StatusCode::BAD_REQUEST, None);
    let draft = set(json!(3)).await.is(OK, None).body;
    assert_eq!(
        (&draft["live_rounds"], &draft["rounds"]),
        (&json!(3), &json!([]))
    );
    pairing(&h, &id, 0, "queue")
        .await
        .is(CONFLICT, Some("wrong_status"));
    pairing(&h, &id, 0, "reveal")
        .await
        .is(CONFLICT, Some("wrong_status"));
    act(&h, &id, "lock").await;
    set(json!(64)).await.is(OK, None);
    set(json!(2)).await.is(OK, None);
    act(&h, &id, "start").await;
    set(json!(1)).await.is(CONFLICT, Some("wrong_status"));
    // The old tournament-wide reveal is gone.
    let reveal = format!("/v1/admin/tournaments/{id}/reveal");
    send(&h, "POST", &reveal, Bearer(ADMIN), Value::Null)
        .await
        .is(NOT_FOUND, None);
    let list = send(&h, "GET", "/v1/tournaments", Anon, Value::Null)
        .await
        .body;
    assert_eq!(list["tournaments"][0]["live_rounds"], 2);
    assert!(list.get("ranked_paused_until").is_some());
    assert_eq!(
        list,
        send(&h, "GET", "/v1/tournaments", Bearer(ADMIN), Value::Null)
            .await
            .body
    );
    // Double elimination: 2 holds the grand final, its reset and the losers final.
    let v = view(&h, &id, Anon).await;
    let held: Vec<_> = v["rounds"]
        .as_array()
        .unwrap()
        .iter()
        .filter(|r| r["pairings"][0]["held"] == true)
        .map(|r| r["name"].as_str().unwrap().to_string())
        .collect();
    assert_eq!(held, ["Losers round 2", "Grand final", "Grand final reset"]);
}

#[tokio::test]
async fn live_rounds_zero_plays_and_publishes_as_it_goes() {
    let h = harness();
    h.league(&["alpha", "beta", "gamma"]).await;
    let loner = register(&h, "loner@x.org").await;
    let id = started(&h, "single", None).await;
    let w = MockWorker::register(&h, "w", true).await;
    // A running pairing's games are not public until it is decided.
    let running = pairings(&view(&h, &id, Bearer(ADMIN)).await)
        .into_iter()
        .find(|p| p["state"] == "running")
        .unwrap();
    assert!(running["held"] == false && running["decided"] == false);
    let series = running["series_id"].as_str().unwrap().to_string();
    send(
        &h,
        "GET",
        &format!("/v1/series/{series}"),
        Anon,
        Value::Null,
    )
    .await
    .is(NOT_FOUND, None);
    run_out(&h, &w).await;
    let v = view(&h, &id, Anon).await;
    assert_eq!(v["status"], "finished");
    assert!(pairings(&v).iter().all(|p| p["held"] == false
        && p["decided"].is_null()
        && (p["state"] == "bye" || p["state"] == "done" && p["revealed"] == true)));
    // Public games: listed, and readable by anyone, a signed-in user without a team too.
    let list = send(&h, "GET", "/v1/matches?kind=tournament", Anon, Value::Null).await;
    assert_eq!(list.body["matches"].as_array().unwrap().len(), 2);
    for path in [
        format!("/v1/series/{series}"),
        format!("/v1/matches/{series}-0"),
    ] {
        for auth in [Anon, Cookie(&loner)] {
            send(&h, "GET", &path, auth, Value::Null).await.is(OK, None);
        }
    }
}

/// Complete one leased job with seat `winner_sha`'s bot winning.
async fn complete_for(h: &Harness, w: &MockWorker, job: &Value, winner_sha: &str) {
    let a_wins = job["bot_a"]["sha256"] == winner_sha;
    let replay = format!("custom|{}", job["job_id"]).into_bytes();
    let sha = sha256_hex(&replay);
    let (status, _) = h
        .raw("PUT", &format!("/v1/blobs/{sha}"), Some(&w.token), replay)
        .await;
    assert!(status.is_success());
    let (winner, outcome, score) = if a_wins {
        (0, "a", [7, 3])
    } else {
        (1, "b", [3, 7])
    };
    let result = json!({"winner": winner, "outcome": outcome, "score": score, "ticks": 100, "wall_ms": 40,
                        "replay_sha256": sha, "summary": {"outcome": outcome}});
    let path = format!("/v1/jobs/{}/complete", job["job_id"].as_str().unwrap());
    let body = json!({"lease_token": job["lease_token"], "result": result});
    let (status, out) = h.call("POST", &path, Some(&w.token), body).await;
    assert_eq!(status, OK, "{out}");
}

#[tokio::test]
async fn the_bracket_reset_waits_for_the_grand_final_reveal_and_plays_only_when_needed() {
    let h = harness();
    h.league(&["alpha", "beta", "gamma", "delta"]).await;
    let id = started(&h, "double", Some(1)).await;
    let w = MockWorker::register(&h, "w", true).await;
    run_out(&h, &w).await;
    let v = view(&h, &id, Bearer(ADMIN)).await;
    let all = pairings(&v);
    let (gf, reset) = (all.len() - 2, all.len() - 1);
    assert_eq!(all[gf]["state"], "ready");
    assert_eq!(
        (&all[reset]["state"], &all[reset]["held"]),
        (&json!("waiting"), &json!(true))
    );

    // The losers-bracket champion (seat B) wins the grand final; until that is revealed the reset waits.
    pairing(&h, &id, gf as u32, "queue").await.is(OK, None);
    let b_sha = sha256_hex(&bot_wasm(all[gf]["b_name"].as_str().unwrap()));
    for job in w.lease(&h, 16, 0).await {
        complete_for(&h, &w, &job, &b_sha).await;
    }
    h.app.sweep().unwrap();
    for auth in [Anon, Bearer(ADMIN)] {
        let all = pairings(&view(&h, &id, auth).await);
        assert_eq!(all[gf]["state"], "sealed");
        assert_eq!(all[reset]["state"], "waiting");
        assert!(all[reset]["a"].is_null() && all[reset]["b"].is_null());
    }
    pairing(&h, &id, reset as u32, "queue")
        .await
        .is(CONFLICT, Some("not_ready"));
    let revealed = pairing(&h, &id, gf as u32, "reveal")
        .await
        .is(OK, None)
        .body;
    // Not the champion's pairing: the reset is needed, held, and ready.
    assert_eq!(revealed["status"], "running");
    let all = pairings(&revealed);
    assert_eq!(all[gf]["winner"], all[gf]["b"]);
    assert_eq!(all[reset]["state"], "ready");
    assert_eq!(
        (&all[reset]["a"], &all[reset]["b"]),
        (&all[gf]["a"], &all[gf]["b"])
    );
    assert!(w.lease(&h, 16, 0).await.is_empty());
    pairing(&h, &id, reset as u32, "queue").await.is(OK, None);
    run_out(&h, &w).await;
    assert_eq!(view(&h, &id, Anon).await["status"], "running");
    let done = pairing(&h, &id, reset as u32, "reveal")
        .await
        .is(OK, None)
        .body;
    assert_eq!(done["status"], "finished");
    assert_eq!(done["winner"], pairings(&done)[reset]["winner"]);

    // Had seat A won the grand final, its reveal would have finished the tournament, the reset empty.
    let id = started(&h, "double", Some(1)).await;
    run_out(&h, &w).await;
    pairing(&h, &id, gf as u32, "queue").await.is(OK, None);
    run_out(&h, &w).await;
    let all = pairings(&view(&h, &id, Anon).await);
    assert_eq!(
        (&all[gf]["state"], &all[reset]["state"]),
        (&json!("sealed"), &json!("waiting"))
    );
    let done = pairing(&h, &id, gf as u32, "reveal")
        .await
        .is(OK, None)
        .body;
    assert_eq!(done["status"], "finished");
    let all = pairings(&done);
    assert_eq!(all[reset]["state"], "empty");
    assert_eq!(
        (&done["winner"], &all[gf]["winner"]),
        (&all[gf]["a"], &all[gf]["a"])
    );
    assert!(all[reset]["series_id"].is_null());
}

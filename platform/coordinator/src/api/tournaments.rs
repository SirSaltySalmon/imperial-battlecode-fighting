//! Tournaments (docs/api/tournaments.md): organisers create, lock and start them, and queue and reveal the
//! held pairings of a live final; anyone reads.

use super::{auth_admin, parse, reader, AppState};
use crate::db::tournaments::{self, Audience, Field, NewTournament};
use crate::error::{ApiError, ApiResult};
use crate::util::now_ms;
use axum::body::Bytes;
use axum::extract::{Path, State};
use axum::http::{header, HeaderMap, StatusCode};
use axum::response::{IntoResponse, Response};
use axum::Json;
use serde::Deserialize;
use serde_json::{json, Value};

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct CreateReq {
    name: String,
    format: String,
    field: Option<Field>,
    /// Required where games are played on maps; left out (or empty) where they are not.
    #[serde(default)]
    maps: Vec<String>,
    /// Games per pairing: one per map where games are played on maps (if given, it must agree), else
    /// required.
    games: Option<i64>,
    /// Rounds held for a live final, counted back from the end.
    #[serde(default)]
    live_rounds: i64,
}

/// `POST /v1/admin/tournaments`: a draft. The field defaults to every team.
pub async fn create(
    State(app): AppState,
    headers: HeaderMap,
    body: Bytes,
) -> ApiResult<(StatusCode, Json<Value>)> {
    auth_admin(&app, &headers)?;
    let req: CreateReq = parse(&body)?;
    let format = tournaments::parse_format(&req.format)
        .ok_or_else(|| ApiError::bad_request("format must be \"single\" or \"double\""))?;
    let new = NewTournament {
        name: req.name,
        format,
        field: req.field.unwrap_or(Field::All),
        maps: req.maps,
        games: req.games,
        live_rounds: req.live_rounds,
    };
    let now = now_ms();
    let view = app.db.tx(|tx| {
        let id = tournaments::create(tx, &app.cfg, new, now)?;
        tournaments::view(tx, &id, Audience::Organiser, now)
    })?;
    Ok((StatusCode::CREATED, Json(view)))
}

/// `POST /v1/admin/tournaments/{id}/{lock|start|resume-ranked}`. Returns the organiser view.
pub async fn action(
    State(app): AppState,
    Path((id, action)): Path<(String, String)>,
    headers: HeaderMap,
) -> ApiResult<Json<Value>> {
    auth_admin(&app, &headers)?;
    let now = now_ms();
    let view = app.db.tx(|tx| {
        match action.as_str() {
            "lock" => tournaments::lock(
                tx,
                app.rating.as_ref(),
                &id,
                app.cfg.tournament_pause_ms,
                now,
            )?,
            "start" => tournaments::start(tx, &id, now)?,
            // The pause is global; the id only says which tournament the organiser is looking at.
            "resume-ranked" => tournaments::resume_ranked(tx)?,
            other => {
                return Err(ApiError::not_found(format!(
                    "no tournament action {other:?} (lock, start, resume-ranked)"
                )))
            }
        }
        tournaments::view(tx, &id, Audience::Organiser, now)
    })?;
    if action == "start" {
        app.queue_changed.notify_waiters();
    }
    Ok(Json(view))
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct LiveRoundsReq {
    live_rounds: i64,
}

/// `POST /v1/admin/tournaments/{id}/live-rounds` `{live_rounds}`: while draft or locked.
pub async fn live_rounds(
    State(app): AppState,
    Path(id): Path<String>,
    headers: HeaderMap,
    body: Bytes,
) -> ApiResult<Json<Value>> {
    auth_admin(&app, &headers)?;
    let req: LiveRoundsReq = parse(&body)?;
    let now = now_ms();
    let view = app.db.tx(|tx| {
        tournaments::set_live_rounds(tx, &id, req.live_rounds)?;
        tournaments::view(tx, &id, Audience::Organiser, now)
    })?;
    Ok(Json(view))
}

/// `POST /v1/admin/tournaments/{id}/pairings/{idx}/{queue|reveal}`: queue a held pairing, or publish a
/// decided one. Returns the organiser view.
pub async fn pairing_action(
    State(app): AppState,
    Path((id, idx, action)): Path<(String, String, String)>,
    headers: HeaderMap,
) -> ApiResult<Json<Value>> {
    auth_admin(&app, &headers)?;
    let idx: i64 = idx
        .parse()
        .map_err(|_| ApiError::not_found(format!("no pairing {idx:?}")))?;
    let now = now_ms();
    let view = app.db.tx(|tx| {
        match action.as_str() {
            "queue" => tournaments::queue_held(tx, &id, idx, now)?,
            "reveal" => tournaments::reveal_pairing(tx, &id, idx, now)?,
            other => {
                return Err(ApiError::not_found(format!(
                    "no pairing action {other:?} (queue, reveal)"
                )))
            }
        }
        tournaments::view(tx, &id, Audience::Organiser, now)
    })?;
    // Both can add jobs: the held pairing, or the pairings a reveal lets start.
    app.queue_changed.notify_waiters();
    Ok(Json(view))
}

/// `GET /v1/tournaments`: the same for everyone.
pub async fn list(State(app): AppState) -> ApiResult<Json<Value>> {
    let now = now_ms();
    let (list, paused) = app
        .db
        .tx(|tx| Ok((tournaments::list(tx)?, tournaments::ranked_paused(tx, now)?)))?;
    Ok(Json(json!({
        "tournaments": list,
        "ranked_paused_until": paused.map(crate::util::rfc3339),
    })))
}

/// `GET /v1/tournaments/{id}`: the organiser view for an organiser (not cached), else the public view.
pub async fn get(
    State(app): AppState,
    Path(id): Path<String>,
    headers: HeaderMap,
) -> ApiResult<Response> {
    // A credential that cannot read (a banned user's session) still reads the public bracket.
    let organiser = reader(&app, &headers).is_ok_and(|r| r.organiser);
    let audience = if organiser {
        Audience::Organiser
    } else {
        Audience::Public
    };
    let now = now_ms();
    let view = Json(app.db.tx(|tx| tournaments::view(tx, &id, audience, now))?);
    Ok(if organiser {
        ([(header::CACHE_CONTROL, "private, no-store")], view).into_response()
    } else {
        view.into_response()
    })
}

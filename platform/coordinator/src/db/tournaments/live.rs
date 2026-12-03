//! The live final: how many rounds are held, and the organiser's two actions on a held pairing, queueing
//! it and revealing its result.

use super::{
    advance, live_rounds, load, load_entrants, load_matches, queue_seats, wrong_status, Bracket,
    Tournament,
};
use crate::error::{ApiError, ApiResult};
use rusqlite::{params, Transaction};

/// Set how many rounds, counted back from the end, are held. Only before the bracket is built.
pub fn set_live_rounds(tx: &Transaction, id: &str, n: i64) -> ApiResult<()> {
    let t = load(tx, id)?;
    if !matches!(t.status.as_str(), "draft" | "locked") {
        return Err(wrong_status(&t, "draft or locked"));
    }
    tx.execute(
        "UPDATE tournaments SET live_rounds = ?2 WHERE id = ?1",
        params![id, live_rounds(n)?],
    )?;
    Ok(())
}

/// The running tournament `id` and pairing `idx` of its bracket, or 404.
fn pairing(tx: &Transaction, id: &str, idx: i64) -> ApiResult<(Tournament, usize)> {
    let t = load(tx, id)?;
    let count: i64 = tx.query_row(
        "SELECT COUNT(*) FROM tournament_matches WHERE tournament_id = ?1",
        [id],
        |r| r.get(0),
    )?;
    if !matches!(t.status.as_str(), "running" | "finished") {
        return Err(wrong_status(&t, "running"));
    }
    if !(0..count).contains(&idx) {
        return Err(ApiError::not_found(format!(
            "tournament {id:?} has no pairing {idx}"
        )));
    }
    Ok((t, idx as usize))
}

/// Queue held pairing `idx`: both its teams known from revealed results, and not queued yet.
pub fn queue_held(tx: &Transaction, id: &str, idx: i64, now: i64) -> ApiResult<()> {
    let (t, idx) = pairing(tx, id, idx)?;
    if t.status != "running" {
        return Err(wrong_status(&t, "running"));
    }
    let entrants = load_entrants(tx, id)?;
    let rows = load_matches(tx, id)?;
    let b = Bracket::new(&t, entrants.len(), &rows);
    if !b.held(&t, idx) {
        return Err(ApiError::conflict(
            "not_held",
            format!("pairing {idx} is not held: it is queued when its teams are known"),
        ));
    }
    if rows[idx].series_id.is_some() {
        return Err(ApiError::conflict(
            "already_queued",
            format!("pairing {idx} is already queued"),
        ));
    }
    let state = &b.states[idx];
    if !state.playable() {
        return Err(ApiError::conflict(
            "not_ready",
            format!("pairing {idx} does not have two teams known from revealed results"),
        ));
    }
    queue_seats(tx, &t, idx, state, &entrants, now)
}

/// Publish the result of decided pairing `idx`, then queue what it lets start; the tournament finishes when
/// this was the champion's last pairing.
pub fn reveal_pairing(tx: &Transaction, id: &str, idx: i64, now: i64) -> ApiResult<()> {
    let (t, idx) = pairing(tx, id, idx)?;
    let rows = load_matches(tx, id)?;
    let row = &rows[idx];
    if row.revealed {
        return Err(ApiError::conflict(
            "already_revealed",
            format!("pairing {idx} is already public"),
        ));
    }
    if !row.decided() {
        return Err(ApiError::conflict(
            "not_decided",
            format!("pairing {idx} has no result yet, or its games are being played again"),
        ));
    }
    tx.execute(
        "UPDATE tournament_matches SET revealed_at = ?3 WHERE tournament_id = ?1 AND idx = ?2",
        params![id, idx as i64, now],
    )?;
    advance(tx, &t, now)
}

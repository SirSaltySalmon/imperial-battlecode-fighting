//! Closing a pairing: decide it from its games when its series closes, or play it again when games could
//! not be run.

use super::{advance, is_held, load, queue_pairing, Pairing};
use crate::db::league::slot_winner;
use crate::error::ApiResult;
use crate::rating::Outcome;
use ibc_rating::bracket::{self, PairingGame, Side};
use ibc_rating::Winner;
use rusqlite::{params, OptionalExtension, Transaction};
use serde_json::Value;

/// Series one pairing may use before it is decided on the games that finished, when games keep failing to
/// run (dead-lettered: timeouts on two machines, missing blobs). Patch changes do not count against it.
const MAX_PAIRING_SERIES: i64 = 3;

/// Called with the series `league::finalize_ready` just closed: decide the bracket matches they belong to,
/// reveal the decision unless the pairing is held, and queue what follows. A pairing with games that could
/// not be run is played again, whole, until it has used `MAX_PAIRING_SERIES` series. A revealed decision
/// stands; a sealed one is decided again if its series closes again.
pub fn on_series_closed(tx: &Transaction, series: &[String], now: i64) -> ApiResult<()> {
    for series_id in series {
        let found: Option<(String, i64)> = tx
            .query_row(
                "SELECT tournament_id, idx FROM tournament_matches WHERE series_id = ?1 AND revealed_at IS NULL",
                [series_id],
                |r| Ok((r.get(0)?, r.get(1)?)),
            )
            .optional()?;
        let Some((tournament_id, idx)) = found else {
            continue;
        };
        let t = load(tx, &tournament_id)?;
        let games = series_games(tx, series_id)?;
        let (team_a, team_b, sub_a, sub_b): (String, String, String, String) = tx.query_row(
            "SELECT team_a, team_b, sub_a, sub_b FROM series WHERE id = ?1",
            [series_id],
            |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?, r.get(3)?)),
        )?;
        if needs_replay(tx, &tournament_id, idx, &games)? {
            let pairing = Pairing {
                a: (&team_a, &sub_a),
                b: (&team_b, &sub_b),
            };
            let replay = queue_pairing(tx, &t, idx, &pairing, now)?;
            tx.execute(
                "UPDATE tournament_matches SET series_id = ?3 WHERE tournament_id = ?1 AND idx = ?2",
                params![tournament_id, idx, replay],
            )?;
            continue;
        }
        let seed = |team: &str| -> ApiResult<u32> {
            Ok(tx.query_row(
                "SELECT seed FROM tournament_entrants WHERE tournament_id = ?1 AND team_id = ?2",
                params![tournament_id, team],
                |r| r.get(0),
            )?)
        };
        let results: Vec<PairingGame> = games.iter().filter_map(|g| g.result).collect();
        let r = bracket::decide(&results, [seed(&team_a)?, seed(&team_b)?]);
        let held = is_held(tx, &t, idx)?;
        tx.execute(
            "UPDATE tournament_matches SET game_halves_a = ?3, game_halves_b = ?4, score_a = ?5, score_b = ?6,
               winner_side = ?7, decided_by = ?8, revealed_at = ?9 WHERE tournament_id = ?1 AND idx = ?2",
            params![
                tournament_id,
                idx,
                r.game_halves[0],
                r.game_halves[1],
                r.score[0],
                r.score[1],
                i64::from(r.winner == Side::B),
                r.decided_by.name(),
                (!held).then_some(now)
            ],
        )?;
        advance(tx, &t, now)?;
    }
    Ok(())
}

/// Whether a closed pairing series is played again instead of decided.
fn needs_replay(
    tx: &Transaction,
    tournament_id: &str,
    idx: i64,
    games: &[SeriesGame],
) -> ApiResult<bool> {
    if !games.iter().any(|g| g.dead) {
        return Ok(false);
    }
    let used: i64 = tx.query_row(
        "SELECT COUNT(*) FROM tournament_series WHERE tournament_id = ?1 AND idx = ?2",
        params![tournament_id, idx],
        |r| r.get(0),
    )?;
    Ok(used < MAX_PAIRING_SERIES)
}

struct SeriesGame {
    /// From the series' team A; `None` if the game was not played.
    result: Option<PairingGame>,
    /// Dead-lettered: it could not be run.
    dead: bool,
}

fn series_games(tx: &Transaction, series_id: &str) -> ApiResult<Vec<SeriesGame>> {
    let mut st = tx.prepare_cached(
        "SELECT g.swapped, j.state, j.result FROM games g JOIN jobs j ON j.id = g.job_id
         WHERE g.series_id = ?1 ORDER BY g.idx",
    )?;
    let rows = st.query_map([series_id], |r| {
        Ok((
            r.get::<_, bool>(0)?,
            r.get::<_, String>(1)?,
            r.get::<_, Option<String>>(2)?,
        ))
    })?;
    let mut out = Vec::new();
    for row in rows {
        let (swapped, state, result) = row?;
        let result = (state == "done")
            .then(|| result.and_then(|s| serde_json::from_str::<Value>(&s).ok()))
            .flatten();
        out.push(SeriesGame {
            result: result.map(|v| game_result(&v, swapped)),
            dead: state == "dead",
        });
    }
    Ok(out)
}

/// One finished game from the series' team A (`swapped`: team A played in engine slot B). The result's
/// `score` is by engine slot; an unfinished game keeps its score but has no outcome.
fn game_result(result: &Value, swapped: bool) -> PairingGame {
    let score = |i: usize| {
        result
            .get("score")
            .and_then(|s| s.get(i))
            .and_then(Value::as_u64)
            .map_or(0, |n| u32::try_from(n).unwrap_or(u32::MAX))
    };
    let (slot_a, slot_b) = (score(0), score(1));
    let outcome = slot_winner(result).map(|w| match (w, swapped) {
        (Winner::Draw, _) => Outcome::Draw,
        (Winner::SlotA, false) | (Winner::SlotB, true) => Outcome::AWins,
        (Winner::SlotA, true) | (Winner::SlotB, false) => Outcome::BWins,
    });
    PairingGame {
        outcome,
        score: if swapped {
            [slot_b, slot_a]
        } else {
            [slot_a, slot_b]
        },
    }
}

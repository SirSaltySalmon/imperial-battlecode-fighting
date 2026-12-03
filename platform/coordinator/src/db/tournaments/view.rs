//! What the tournament endpoints show: the summary list and one tournament with its bracket, as the public
//! or an organiser sees it. Both are drawn from the bracket resolved over revealed results only
//! (`Bracket`), so neither shows a sealed result, nor a later seat that one decides.

use super::{format_name, load, load_entrants, load_matches, ranked_paused, Bracket};
use super::{Entrant, MatchRow, Tournament};
use crate::error::ApiResult;
use crate::util::{opt_rfc3339, rfc3339};
use ibc_rating::bracket::{BracketMatch, Format, MatchState, Seat, Stage};
use rusqlite::Transaction;
use serde_json::{json, Value};

/// Who a tournament view is for. Organisers also see each entrant's locked submission, the series of a
/// pairing once it is queued, and whether a sealed pairing's games are done.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Audience {
    Public,
    Organiser,
}

/// All tournaments, newest first. The same for everyone.
pub fn list(tx: &Transaction) -> ApiResult<Vec<Value>> {
    let ids: Vec<String> = {
        let mut st =
            tx.prepare("SELECT id FROM tournaments ORDER BY created_at DESC, id LIMIT 200")?;
        let rows = st.query_map([], |r| r.get(0))?;
        rows.collect::<Result<_, _>>()?
    };
    ids.iter()
        .map(|id| {
            let t = load(tx, id)?;
            let entrants: i64 = tx.query_row(
                "SELECT COUNT(*) FROM tournament_entrants WHERE tournament_id = ?1",
                [id],
                |r| r.get(0),
            )?;
            let mut v = summary(&t);
            v["entrants"] = json!(entrants);
            Ok(v)
        })
        .collect()
}

fn summary(t: &Tournament) -> Value {
    let [created, locked, started, finished] = t.times;
    json!({
        "id": t.id, "name": t.name, "format": format_name(t.format), "status": t.status,
        "field": t.field, "winner": t.winner, "games": t.games, "live_rounds": t.live_rounds,
        "created_at": opt_rfc3339(created), "locked_at": opt_rfc3339(locked), "started_at": opt_rfc3339(started),
        "finished_at": opt_rfc3339(finished),
    })
}

/// One tournament with its entrants and bracket. `maps` is empty for a tournament played without maps.
pub fn view(tx: &Transaction, id: &str, audience: Audience, now: i64) -> ApiResult<Value> {
    let t = load(tx, id)?;
    let entrants = load_entrants(tx, id)?;
    let rows = load_matches(tx, id)?;
    let organiser = audience == Audience::Organiser;
    let mut v = summary(&t);
    v["view"] = json!(if organiser { "organiser" } else { "public" });
    v["maps"] = json!(t.maps);
    v["map_count"] = json!(t.maps.len());
    v["excluded"] = t.excluded.clone();
    v["entrants"] = entrants
        .iter()
        .enumerate()
        .map(|(i, e)| {
            let mut row = json!({"seed": i + 1, "team_id": e.team_id, "name": e.name,
                                 "rating": e.rating, "provisional": e.provisional});
            if organiser {
                row["submission_id"] = json!(e.submission_id);
            }
            row
        })
        .collect();
    v["rounds"] = if rows.is_empty() {
        json!([])
    } else {
        rounds_view(&t, &entrants, &rows, audience)
    };
    v["ranked_paused_until"] = json!(ranked_paused(tx, now)?.map(rfc3339));
    Ok(v)
}

fn stage_name(stage: Stage) -> &'static str {
    match stage {
        Stage::Winners => "winners",
        Stage::Losers => "losers",
        Stage::Final => "final",
    }
}

/// A round's name. Single elimination names a round by the teams it starts with.
fn round_name(t: &Tournament, m: &BracketMatch, from_end: u32) -> String {
    match m.stage {
        Stage::Final if m.round == 1 => "Grand final".to_string(),
        Stage::Final => "Grand final reset".to_string(),
        Stage::Winners if t.format == Format::Single => match from_end {
            0 => "Final".to_string(),
            1 => "Semi-finals".to_string(),
            2 => "Quarter-finals".to_string(),
            n => format!("Round of {}", 2u64 << n.min(62)),
        },
        Stage::Winners => format!("Winners round {}", m.round),
        Stage::Losers => format!("Losers round {}", m.round),
    }
}

/// The bracket grouped by (stage, round), in play order within each stage.
fn rounds_view(t: &Tournament, entrants: &[Entrant], rows: &[MatchRow], who: Audience) -> Value {
    let b = Bracket::new(t, entrants.len(), rows);
    let mut rounds: Vec<Value> = Vec::new();
    let mut current: Option<(Stage, u32)> = None;
    for (idx, ((m, state), row)) in b.shape.iter().zip(&b.states).zip(rows).enumerate() {
        let from_end = b.from_end[idx];
        if current != Some((m.stage, m.round)) {
            current = Some((m.stage, m.round));
            rounds.push(
                json!({"name": round_name(t, m, from_end), "stage": stage_name(m.stage),
                               "round": m.round, "from_end": from_end, "pairings": []}),
            );
        }
        let pairing = Pairing {
            idx,
            held: b.held(t, idx),
            state,
            row,
        };
        if let Some(Value::Array(list)) = rounds.last_mut().map(|r| &mut r["pairings"]) {
            list.push(pairing.view(entrants, who));
        }
    }
    Value::Array(rounds)
}

struct Pairing<'a> {
    idx: usize,
    held: bool,
    /// Resolved over revealed results.
    state: &'a MatchState,
    row: &'a MatchRow,
}

impl Pairing<'_> {
    /// `waiting`: a team is not publicly known yet; `bye`/`empty`: one or no team will sit here; `done`:
    /// revealed; `running`: not held, being played; `ready`: held, both teams known, not queued; `sealed`:
    /// held and queued, playing or decided but not revealed.
    fn state(&self) -> &'static str {
        match (self.state.seats, self.row.series_id.is_some()) {
            ([Seat::Pending, _] | [_, Seat::Pending], _) => "waiting",
            ([Seat::Empty, Seat::Empty], _) => "empty",
            ([Seat::Empty, _] | [_, Seat::Empty], _) => "bye",
            _ if self.row.revealed => "done",
            (_, false) if self.held => "ready",
            (_, true) if self.held => "sealed",
            (_, true) => "running",
            (_, false) => "waiting",
        }
    }

    fn view(&self, entrants: &[Entrant], who: Audience) -> Value {
        let team = |s: Seat| match s {
            Seat::Team(i) => json!(entrants[i as usize].team_id),
            _ => Value::Null,
        };
        let name = |s: Seat| match s {
            Seat::Team(i) => json!(entrants[i as usize].name),
            _ => Value::Null,
        };
        let seed = |s: Seat| match s {
            Seat::Team(i) => json!(i + 1),
            _ => Value::Null,
        };
        let state = self.state();
        let [a, b] = self.state.seats;
        // A bye's winner is known from the shape alone; any other result only once revealed.
        let shows_winner = self.row.revealed || state == "bye";
        let row = self.row;
        let shown = |v: Value| if row.revealed { v } else { Value::Null };
        let organiser = who == Audience::Organiser;
        let series_id = if organiser || row.revealed {
            json!(row.series_id)
        } else {
            Value::Null
        };
        json!({
            "idx": self.idx, "held": self.held, "revealed": self.row.revealed, "state": state,
            "a": team(a), "b": team(b), "a_name": name(a), "b_name": name(b), "seed_a": seed(a), "seed_b": seed(b),
            "winner": if shows_winner { team(self.state.winner) } else { Value::Null },
            "games_won": shown(json!(row.game_halves.map(|h| [f64::from(h[0]) / 2.0, f64::from(h[1]) / 2.0]))),
            "score": shown(json!(row.score)),
            "decided_by": shown(json!(row.decided_by)),
            "series_id": series_id,
            "decided": if organiser { json!(row.decided()) } else { Value::Null },
        })
    }
}

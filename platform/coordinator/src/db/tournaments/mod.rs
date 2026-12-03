//! Tournaments: a draft (name, format, field, maps, live rounds), a lock that snapshots each entrant's live
//! submission and ladder seed and pauses ranked matchmaking, and a single or double elimination bracket
//! (`ibc_rating::bracket`) whose pairings are `tournament` series of an odd number of games (one per
//! tournament map, or as many as the draft says where games are played without maps).
//!
//! The bracket's shape is a pure function of (format, number of entrants), so only the result of each
//! bracket match is stored (`tournament_matches`); the seats are recomputed from the results. A pairing is
//! decided when its series closes (`on_series_closed`, called by `league::finalize_ready`): more games won,
//! then the larger summed score, then the higher seed (flagged as `decided_by = "seed"`).
//!
//! **Live rounds.** The last `live_rounds` rounds, counted back from the end (`bracket::rounds_from_end`),
//! are held for a streamed final: an organiser queues each held pairing (`live::queue_held`), and its result
//! is sealed until an organiser reveals it (`live::reveal_pairing`). Every other pairing is queued as soon as
//! its seats are known and revealed in the transaction that decides it. The bracket is always resolved over
//! revealed results only, for scheduling and for every view, so a sealed result never shows through a later
//! seat. A tournament game or series is public once its pairing is revealed (`VISIBLE_GAME`). A decision
//! stands once revealed: a series that a quarantine reopens later can change a sealed result, never a
//! revealed one. Views live in `view`.

use super::jobs::{self, Enqueued};
use super::{current_patch, find_team, ratings, set_setting, setting, TRUSTED_LABEL};
use crate::config::{Config, Scenarios};
use crate::error::{ApiError, ApiResult};
use crate::model::{BotRef, Class, JobSpec, MapRef};
use crate::rating::RatingHook;
use crate::util::random_hex;
use ibc_rating::bracket::{self, BracketMatch, Format, MatchState, Seat, Side};
use ibc_rating::rng::mix64;
use rusqlite::{params, OptionalExtension, Transaction};
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use std::collections::BTreeSet;

mod closed;
mod live;
mod view;
pub use closed::on_series_closed;
pub use live::{queue_held, reveal_pairing, set_live_rounds};
pub use view::{list, view, Audience};

/// Settings key: ranked matchmaking is paused until this time (ms since the epoch).
const RANKED_PAUSED_UNTIL: &str = "ranked_paused_until";

/// Live rounds a tournament may hold: more than any bracket has rounds.
pub const MAX_LIVE_ROUNDS: u32 = 64;

/// SQL condition, over a games row `g`, that the game is public: not part of a tournament pairing that is
/// not revealed yet (sealed).
pub const VISIBLE_GAME: &str =
    "NOT EXISTS (SELECT 1 FROM tournament_series ts JOIN tournament_matches tm
    ON tm.tournament_id = ts.tournament_id AND tm.idx = ts.idx
    WHERE ts.series_id = g.series_id AND tm.revealed_at IS NULL)";

/// SQL condition, over a series row `s`, that the series is public (as `VISIBLE_GAME`).
pub const VISIBLE_SERIES: &str =
    "NOT EXISTS (SELECT 1 FROM tournament_series ts JOIN tournament_matches tm
    ON tm.tournament_id = ts.tournament_id AND tm.idx = ts.idx
    WHERE ts.series_id = s.id AND tm.revealed_at IS NULL)";

/// Who may enter, resolved to a team list at lock.
#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(tag = "kind", rename_all = "lowercase", deny_unknown_fields)]
pub enum Field {
    /// Every team with a live submission.
    All,
    /// The top `n` of the ladder.
    Top { n: u32 },
    /// These teams (ids or names on input, ids once stored).
    List { team_ids: Vec<String> },
}

pub struct NewTournament {
    pub name: String,
    pub format: Format,
    pub field: Field,
    pub maps: Vec<String>,
    /// Games per pairing, as asked for (`pairing_games`).
    pub games: Option<i64>,
    /// Rounds held for a live final, counted back from the end (`live_rounds`).
    pub live_rounds: i64,
}

fn format_name(f: Format) -> &'static str {
    match f {
        Format::Single => "single",
        Format::Double => "double",
    }
}

pub fn parse_format(s: &str) -> Option<Format> {
    match s {
        "single" => Some(Format::Single),
        "double" => Some(Format::Double),
        _ => None,
    }
}

struct Tournament {
    id: String,
    name: String,
    format: Format,
    field: Field,
    /// Empty where games are played without maps.
    maps: Vec<String>,
    /// SHA-256 of each map, fixed at lock.
    map_shas: Option<Vec<String>>,
    /// Games per pairing: one per map, or all of them without one when `maps` is empty.
    games: u32,
    /// Rounds held for a live final, counted back from the end: a pairing is held when its
    /// `bracket::rounds_from_end` is below this.
    live_rounds: u32,
    status: String,
    excluded: Value,
    winner: Option<String>,
    /// Created, locked, started, finished.
    times: [Option<i64>; 4],
}

fn from_json<T: serde::de::DeserializeOwned>(text: &str) -> ApiResult<T> {
    serde_json::from_str(text).map_err(ApiError::internal)
}

fn load(tx: &Transaction, id: &str) -> ApiResult<Tournament> {
    // JSON columns are read as text here and parsed below, where a parse error can be an `ApiError`.
    let mut text: [Option<String>; 5] = Default::default();
    let mut t = tx
        .query_row(
            "SELECT id, name, status, winner, created_at, locked_at, started_at, finished_at, live_rounds,
                    format, field, maps, map_shas, excluded, games
             FROM tournaments WHERE id = ?1",
            [id],
            |r| {
                for (i, slot) in text.iter_mut().enumerate() {
                    *slot = r.get(9 + i)?;
                }
                Ok(Tournament {
                    id: r.get(0)?,
                    name: r.get(1)?,
                    format: Format::Single,
                    field: Field::All,
                    maps: Vec::new(),
                    map_shas: None,
                    games: r.get(14)?,
                    live_rounds: r.get(8)?,
                    status: r.get(2)?,
                    excluded: json!([]),
                    winner: r.get(3)?,
                    times: [r.get(4)?, r.get(5)?, r.get(6)?, r.get(7)?],
                })
            },
        )
        .optional()?
        .ok_or_else(|| ApiError::not_found(format!("no tournament {id:?}")))?;
    let [format, field, maps, shas, excluded] = text;
    t.format = format
        .as_deref()
        .and_then(parse_format)
        .ok_or_else(|| ApiError::internal("bad tournament format"))?;
    t.field = from_json(field.as_deref().unwrap_or("null"))?;
    t.maps = from_json(maps.as_deref().unwrap_or("null"))?;
    t.map_shas = shas.as_deref().map(from_json).transpose()?;
    if let Some(excluded) = excluded {
        t.excluded = from_json(&excluded)?;
    }
    Ok(t)
}

fn wrong_status(t: &Tournament, wanted: &str) -> ApiError {
    ApiError::conflict(
        "wrong_status",
        format!("tournament {:?} is {}, not {wanted}", t.id, t.status),
    )
}

// ---- organiser actions ----

/// Store a draft. Every map must exist (upload a map ranked play should not use with `?in_pool=false`),
/// games per pairing must be odd (`pairing_games`), and a team list is resolved to ids now.
pub fn create(tx: &Transaction, cfg: &Config, req: NewTournament, now: i64) -> ApiResult<String> {
    let name = req.name.trim();
    if name.is_empty() || name.chars().count() > 80 {
        return Err(ApiError::bad_request("name must be 1..=80 characters"));
    }
    let games = pairing_games(&req.maps, req.games, cfg)?;
    let live_rounds = live_rounds(req.live_rounds)?;
    let mut seen = BTreeSet::new();
    for map in &req.maps {
        if !seen.insert(map) {
            return Err(ApiError::bad_request(format!(
                "map {map:?} is listed twice"
            )));
        }
        map_sha(tx, map)?;
    }
    let field = match req.field {
        Field::Top { n } if n < 2 => {
            return Err(ApiError::bad_request("field.n must be at least 2"));
        }
        Field::List { team_ids } => {
            let mut ids = Vec::new();
            for t in &team_ids {
                let id = find_team(tx, t)?.id;
                if !ids.contains(&id) {
                    ids.push(id);
                }
            }
            if ids.len() < 2 {
                return Err(ApiError::bad_request(
                    "field.team_ids needs at least two teams",
                ));
            }
            Field::List { team_ids: ids }
        }
        f => f,
    };
    let id = format!("tn{}", random_hex(8));
    tx.execute(
        "INSERT INTO tournaments(id, name, format, field, maps, games, live_rounds, status, created_at)
         VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, 'draft', ?8)",
        params![
            id,
            name,
            format_name(req.format),
            serde_json::to_string(&field).map_err(ApiError::internal)?,
            serde_json::to_string(&req.maps).map_err(ApiError::internal)?,
            games,
            live_rounds,
            now
        ],
    )?;
    Ok(id)
}

/// Live rounds as asked for: 0 (nothing held) to `MAX_LIVE_ROUNDS`.
fn live_rounds(n: i64) -> ApiResult<u32> {
    u32::try_from(n)
        .ok()
        .filter(|&n| n <= MAX_LIVE_ROUNDS)
        .ok_or_else(|| ApiError::bad_request(format!("live_rounds must be 0..={MAX_LIVE_ROUNDS}")))
}

/// Games per pairing, odd so that a pairing cannot split them evenly. Where games are played on maps, one
/// per tournament map (`games`, if given, must agree); where they are not, no map is named and `games` says
/// how many, at most `max_series_games`.
fn pairing_games(maps: &[String], games: Option<i64>, cfg: &Config) -> ApiResult<u32> {
    match cfg.scenarios {
        Scenarios::Required => {
            if maps.len().is_multiple_of(2) {
                return Err(ApiError::bad_request(
                    "a tournament needs an odd number of maps (at least one), so a pairing cannot split them evenly",
                ));
            }
            match games {
                Some(n) if n != maps.len() as i64 => Err(ApiError::bad_request(format!(
                    "games is {n} but {} maps are named: a pairing plays one game per map",
                    maps.len()
                ))),
                _ => Ok(maps.len() as u32),
            }
        }
        Scenarios::None => {
            if !maps.is_empty() {
                return Err(ApiError::bad_request(
                    "this ladder's games are played without maps: leave `maps` out and give `games`",
                ));
            }
            let n = games.ok_or_else(|| {
                ApiError::bad_request(
                    "games (per pairing) is required: this ladder's games are played without maps",
                )
            })?;
            if n < 1 || n > cfg.max_series_games || n % 2 == 0 {
                return Err(ApiError::bad_request(format!(
                    "games must be odd and between 1 and {}, so a pairing cannot split them evenly",
                    cfg.max_series_games
                )));
            }
            Ok(n as u32)
        }
    }
}

fn map_sha(tx: &Transaction, name: &str) -> ApiResult<String> {
    tx.query_row("SELECT sha256 FROM maps WHERE name = ?1", [name], |r| {
        r.get(0)
    })
    .optional()?
    .ok_or_else(|| ApiError::bad_request(format!("no map {name:?} (upload it first)")))
}

/// A team on the ladder with its live submission, in seed order.
struct Seeded {
    team_id: String,
    submission_id: String,
    rating: i64,
    provisional: bool,
}

/// Every team with a live submission, in seed order: rated teams by displayed rating, then provisional
/// teams by displayed rating (ties by name, as on the ladder).
fn seeding(tx: &Transaction, hook: &dyn RatingHook) -> ApiResult<Vec<Seeded>> {
    let mut rows: Vec<Seeded> = ratings::ladder_rows(tx, hook)?
        .into_iter()
        .map(|row| Seeded {
            rating: hook.display(&row.standing.rating).round() as i64,
            provisional: hook.is_provisional(&row.standing.rating),
            team_id: row.team_id,
            submission_id: row.submission,
        })
        .collect();
    rows.sort_by_key(|s| s.provisional);
    Ok(rows)
}

/// Freeze the field: resolve it to teams, snapshot each entrant's live submission and seed, fix the map
/// hashes, and pause ranked matchmaking for `pause_ms`. Teams of the field without a live submission, and
/// teams under a moderation sanction, are left out and listed in `excluded`.
pub fn lock(
    tx: &Transaction,
    hook: &dyn RatingHook,
    id: &str,
    pause_ms: i64,
    now: i64,
) -> ApiResult<()> {
    let t = load(tx, id)?;
    if t.status != "draft" {
        return Err(wrong_status(&t, "draft"));
    }
    let shas = t
        .maps
        .iter()
        .map(|m| map_sha(tx, m))
        .collect::<ApiResult<Vec<_>>>()?;
    // Teams under a suspension or ban (moderation) are not entered; they are listed in `excluded`.
    let blocked = super::moderation::blocked_teams(tx, now)?;
    let ladder: Vec<Seeded> = seeding(tx, hook)?
        .into_iter()
        .filter(|s| !blocked.contains(&s.team_id))
        .collect();
    let on_ladder: BTreeSet<&str> = ladder.iter().map(|s| s.team_id.as_str()).collect();
    // The teams the field names explicitly; the top N is taken from the ladder, which only holds teams
    // with a live submission.
    let named: Vec<String> = match &t.field {
        Field::All => all_team_ids(tx)?,
        Field::Top { .. } => Vec::new(),
        Field::List { team_ids } => team_ids.clone(),
    };
    let mut entrants: Vec<&Seeded> = ladder
        .iter()
        .filter(|s| !matches!(t.field, Field::List { .. }) || named.contains(&s.team_id))
        .collect();
    if let Field::Top { n } = t.field {
        entrants.truncate(n as usize);
    }
    if entrants.len() < 2 {
        return Err(ApiError::conflict(
            "not_enough_entrants",
            format!(
                "{} team(s) of the field have a live submission; a bracket needs two",
                entrants.len()
            ),
        ));
    }
    for (seed, e) in entrants.iter().enumerate() {
        tx.execute(
            "INSERT INTO tournament_entrants(tournament_id, seed, team_id, submission_id, rating, provisional)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6)",
            params![id, seed as i64 + 1, e.team_id, e.submission_id, e.rating, e.provisional],
        )?;
    }
    let mut excluded = Vec::new();
    for team_id in named.iter().filter(|id| !on_ladder.contains(id.as_str())) {
        let team = find_team(tx, team_id)?;
        let reason = if blocked.contains(team_id) {
            "sanctioned"
        } else {
            "no live submission"
        };
        excluded.push(json!({"team_id": team.id, "name": team.name, "reason": reason}));
    }
    tx.execute(
        "UPDATE tournaments SET status = 'locked', locked_at = ?2, map_shas = ?3, excluded = ?4 WHERE id = ?1",
        params![id, now, json!(shas).to_string(), json!(excluded).to_string()],
    )?;
    let until = now.saturating_add(pause_ms.max(0));
    if ranked_paused(tx, now)?.is_none_or(|current| current < until) {
        set_setting(tx, RANKED_PAUSED_UNTIL, &until.to_string())?;
    }
    Ok(())
}

fn all_team_ids(tx: &Transaction) -> ApiResult<Vec<String>> {
    let mut st = tx.prepare("SELECT id FROM teams ORDER BY name")?;
    let rows = st.query_map([], |r| r.get(0))?;
    Ok(rows.collect::<Result<_, _>>()?)
}

/// Build the bracket and queue the first pairings.
pub fn start(tx: &Transaction, id: &str, now: i64) -> ApiResult<()> {
    let t = load(tx, id)?;
    if t.status != "locked" {
        return Err(wrong_status(&t, "locked"));
    }
    if current_patch(tx)?.is_none() {
        return Err(ApiError::conflict("no_patch", "no current patch is set"));
    }
    let entrants = load_entrants(tx, id)?;
    let shape = bracket::build(t.format, entrants.len() as u32);
    for idx in 0..shape.len() {
        tx.execute(
            "INSERT INTO tournament_matches(tournament_id, idx) VALUES (?1, ?2)",
            params![id, idx as i64],
        )?;
    }
    tx.execute(
        "UPDATE tournaments SET status = 'running', started_at = ?2 WHERE id = ?1",
        params![id, now],
    )?;
    advance(tx, &t, now)
}

/// Lift the ranked pause at once.
pub fn resume_ranked(tx: &Transaction) -> ApiResult<()> {
    tx.execute("DELETE FROM settings WHERE key = ?1", [RANKED_PAUSED_UNTIL])?;
    Ok(())
}

/// `Some(until)` while ranked matchmaking is paused by a tournament lock.
pub fn ranked_paused(tx: &Transaction, now: i64) -> ApiResult<Option<i64>> {
    Ok(setting(tx, RANKED_PAUSED_UNTIL)?
        .and_then(|v| v.parse::<i64>().ok())
        .filter(|&until| until > now))
}

// ---- the bracket ----

struct Entrant {
    team_id: String,
    name: String,
    submission_id: String,
    rating: Option<i64>,
    provisional: bool,
}

/// Entrants in seed order (index = 0-based seed).
fn load_entrants(tx: &Transaction, id: &str) -> ApiResult<Vec<Entrant>> {
    let mut st = tx.prepare_cached(
        "SELECT e.team_id, t.name, e.submission_id, e.rating, e.provisional FROM tournament_entrants e
         JOIN teams t ON t.id = e.team_id WHERE e.tournament_id = ?1 ORDER BY e.seed",
    )?;
    let rows = st.query_map([id], |r| {
        Ok(Entrant {
            team_id: r.get(0)?,
            name: r.get(1)?,
            submission_id: r.get(2)?,
            rating: r.get(3)?,
            provisional: r.get(4)?,
        })
    })?;
    Ok(rows.collect::<Result<_, _>>()?)
}

/// The stored state of one bracket match. `winner` is set once it is decided, sealed or not.
#[derive(Default)]
struct MatchRow {
    series_id: Option<String>,
    game_halves: Option<[u32; 2]>,
    score: Option<[u32; 2]>,
    winner: Option<Side>,
    decided_by: Option<String>,
    revealed: bool,
    /// Its series is closed. A quarantine can reopen a decided pairing's series to re-run its games.
    closed: bool,
}

impl MatchRow {
    /// Decided, and its games are all in: ready to watch and reveal.
    fn decided(&self) -> bool {
        self.winner.is_some() && self.closed
    }
}

fn load_matches(tx: &Transaction, id: &str) -> ApiResult<Vec<MatchRow>> {
    let mut st = tx.prepare_cached(
        "SELECT m.series_id, m.game_halves_a, m.game_halves_b, m.score_a, m.score_b, m.winner_side,
                m.decided_by, m.revealed_at IS NOT NULL, COALESCE(s.state != 'running', 0)
         FROM tournament_matches m LEFT JOIN series s ON s.id = m.series_id
         WHERE m.tournament_id = ?1 ORDER BY m.idx",
    )?;
    let rows = st.query_map([id], |r| {
        let pair = |i: usize| -> rusqlite::Result<Option<[u32; 2]>> {
            Ok(
                match (r.get::<_, Option<u32>>(i)?, r.get::<_, Option<u32>>(i + 1)?) {
                    (Some(a), Some(b)) => Some([a, b]),
                    _ => None,
                },
            )
        };
        Ok(MatchRow {
            series_id: r.get(0)?,
            game_halves: pair(1)?,
            score: pair(3)?,
            winner: r
                .get::<_, Option<i64>>(5)?
                .map(|s| if s == 0 { Side::A } else { Side::B }),
            decided_by: r.get(6)?,
            revealed: r.get(7)?,
            closed: r.get(8)?,
        })
    })?;
    Ok(rows.collect::<Result<_, _>>()?)
}

/// The bracket resolved over the revealed results (a sealed result counts as not decided yet), and how
/// far each match is from the end.
struct Bracket {
    states: Vec<MatchState>,
    from_end: Vec<u32>,
    shape: Vec<BracketMatch>,
}

impl Bracket {
    fn new(t: &Tournament, entrants: usize, rows: &[MatchRow]) -> Bracket {
        let shape = bracket::build(t.format, entrants as u32);
        let results: Vec<Option<Side>> = rows
            .iter()
            .map(|r| r.winner.filter(|_| r.revealed))
            .collect();
        Bracket {
            states: bracket::resolve(&shape, &results),
            from_end: bracket::rounds_from_end(&shape),
            shape,
        }
    }

    /// Held for the live final: queued and revealed by an organiser.
    fn held(&self, t: &Tournament, idx: usize) -> bool {
        self.from_end[idx] < t.live_rounds
    }
}

/// Queue every pairing that is not held, whose two seats are known and that has no series yet (the bracket
/// reset only once the losers champion's grand final win is revealed); close the tournament once its
/// champion is revealed.
fn advance(tx: &Transaction, t: &Tournament, now: i64) -> ApiResult<()> {
    let entrants = load_entrants(tx, &t.id)?;
    let rows = load_matches(tx, &t.id)?;
    let b = Bracket::new(t, entrants.len(), &rows);
    for (idx, (state, row)) in b.states.iter().zip(&rows).enumerate() {
        if !state.playable() || row.series_id.is_some() || b.held(t, idx) {
            continue;
        }
        queue_seats(tx, t, idx, state, &entrants, now)?;
    }
    if let Seat::Team(champion) = bracket::champion(&b.states) {
        tx.execute(
            "UPDATE tournaments SET status = 'finished', finished_at = ?2, winner = ?3
             WHERE id = ?1 AND status = 'running'",
            params![t.id, now, entrants[champion as usize].team_id],
        )?;
    }
    Ok(())
}

/// Queue bracket match `idx`, whose seats are both teams, with the entrants' locked submissions.
fn queue_seats(
    tx: &Transaction,
    t: &Tournament,
    idx: usize,
    state: &MatchState,
    entrants: &[Entrant],
    now: i64,
) -> ApiResult<()> {
    let [Seat::Team(a), Seat::Team(b)] = state.seats else {
        return Err(ApiError::internal("queued a pairing without two teams"));
    };
    let (a, b) = (&entrants[a as usize], &entrants[b as usize]);
    let pairing = Pairing {
        a: (&a.team_id, &a.submission_id),
        b: (&b.team_id, &b.submission_id),
    };
    let series = queue_pairing(tx, t, idx as i64, &pairing, now)?;
    tx.execute(
        "UPDATE tournament_matches SET series_id = ?3 WHERE tournament_id = ?1 AND idx = ?2",
        params![t.id, idx as i64, series],
    )?;
    Ok(())
}

/// Whether bracket match `idx` is held, from the number of entrants alone.
fn is_held(tx: &Transaction, t: &Tournament, idx: i64) -> ApiResult<bool> {
    let entrants: u32 = tx.query_row(
        "SELECT COUNT(*) FROM tournament_entrants WHERE tournament_id = ?1",
        [&t.id],
        |r| r.get(0),
    )?;
    let from_end = bracket::rounds_from_end(&bracket::build(t.format, entrants));
    Ok(from_end
        .get(idx as usize)
        .is_some_and(|&e| e < t.live_rounds))
}

/// Two seats of a pairing: (team id, locked submission id).
struct Pairing<'a> {
    a: (&'a str, &'a str),
    b: (&'a str, &'a str),
}

/// Queue one pairing as a `tournament` series of `t.games` games with the locked submissions: one per
/// tournament map, in map order, or every one without a map when the tournament has none. Engine slots
/// alternate from a coin flip on the series id, seeds as in ranked series.
fn queue_pairing(
    tx: &Transaction,
    t: &Tournament,
    idx: i64,
    p: &Pairing,
    now: i64,
) -> ApiResult<String> {
    let patch = current_patch(tx)?
        .ok_or_else(|| ApiError::conflict("no_patch", "no current patch is set"))?;
    let held = is_held(tx, t, idx)?;
    let shas = t
        .map_shas
        .as_ref()
        .ok_or_else(|| ApiError::internal("tournament started without map hashes"))?;
    let bot = |sub: &str| -> ApiResult<BotRef> {
        Ok(tx.query_row(
            "SELECT sha256, language FROM submissions WHERE id = ?1",
            [sub],
            |r| Ok(BotRef::submission(r.get(0)?, r.get(1)?)),
        )?)
    };
    let (bot_a, bot_b) = (bot(p.a.1)?, bot(p.b.1)?);
    let number = u64::from_str_radix(&random_hex(8), 16).expect("16 hex digits");
    let id = format!("s{number:016x}");
    tx.execute(
        "INSERT INTO series(id, kind, team_a, team_b, sub_a, sub_b, games, state, created_at)
         VALUES (?1, 'tournament', ?2, ?3, ?4, ?5, ?6, 'running', ?7)",
        params![id, p.a.0, p.b.0, p.a.1, p.b.1, t.games, now],
    )?;
    tx.execute(
        "INSERT INTO tournament_series(series_id, tournament_id, idx) VALUES (?1, ?2, ?3)",
        params![id, t.id, idx],
    )?;
    let a_first = mix64(number) & 1 == 0;
    for i in 0..t.games {
        // `(name, sha256)`; a game without a map stores an empty `map_name`, as in the league.
        let map = t.maps.get(i as usize).zip(shas.get(i as usize));
        let swapped = a_first != (i % 2 == 0);
        let (first, second) = if swapped {
            (&bot_b, &bot_a)
        } else {
            (&bot_a, &bot_b)
        };
        let seed = ibc_rating::game_seed(number, i);
        let spec = JobSpec {
            patch: patch.clone(),
            bot_a: first.clone(),
            bot_b: second.clone(),
            map: map.map(|(_, sha)| MapRef {
                sha256: sha.clone(),
            }),
            seed,
            max_ticks: None,
        }
        .normalize()
        .map_err(ApiError::internal)?;
        let Enqueued { job_id, .. } = jobs::enqueue(tx, Class::Tournament, &spec, now)?;
        if held {
            // A sealed game is played by a trusted worker only: whoever plays it sees who won.
            tx.execute(
                "UPDATE jobs SET require_label = ?2 WHERE id = ?1 AND state = 'queued'",
                params![job_id, TRUSTED_LABEL],
            )?;
        }
        tx.execute(
            "INSERT INTO games(id, series_id, idx, job_id, map_name, seed, swapped, created_at)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8)",
            params![
                format!("{id}-{i}"),
                id,
                i,
                job_id,
                map.map_or("", |(name, _)| name.as_str()),
                seed.to_string(),
                swapped,
                now
            ],
        )?;
    }
    Ok(id)
}

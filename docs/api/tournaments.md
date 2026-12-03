# Tournaments API

Organisers run a tournament by hand: create a draft, lock it, start it, and, for a streamed final, queue
and reveal each pairing of its live rounds. Nothing schedules a tournament automatically. Code: `platform/coordinator/src/api/tournaments.rs` and
`platform/coordinator/src/db/tournaments/`, bracket logic in `platform/rating/src/bracket.rs` (pure, tested on
its own).

Where games are played without maps (the coordinator's `scenarios = none`, `docs/JOBS.md`), as Duel is, a
tournament names a number of games per pairing instead of maps; everything else is the same. The map
options below are for games played on maps.

An **organiser** is the admin token, or a signed-in user with `is_admin` by any credential (session cookie,
`ibs_` or `ibu_` token), in a team or not. Cookie writes send `X-IBC-CSRF: 1`. Errors are
`{"error": "<code>", "message"}` with the status given below.

## Lifecycle

| Step | Call | What happens |
|---|---|---|
| Draft | `POST /v1/admin/tournaments` | Stored with `status: "draft"`. Nothing else changes |
| Live rounds | `POST /v1/admin/tournaments/{id}/live-rounds` `{"live_rounds": 2}` | How many rounds, counted back from the end, are held for a live final. Draft or locked only |
| Lock | `POST /v1/admin/tournaments/{id}/lock` | Field resolved to teams, each entrant's live submission and ladder seed snapshotted, map hashes fixed, ranked matchmaking paused. `status: "locked"` |
| Start | `POST /v1/admin/tournaments/{id}/start` | Bracket built, first pairings that are not held queued. `status: "running"`, then `"finished"` when the champion is public |
| Queue | `POST /v1/admin/tournaments/{id}/pairings/{idx}/queue` | Queues held pairing `idx` (below) |
| Reveal | `POST /v1/admin/tournaments/{id}/pairings/{idx}/reveal` | Publishes decided held pairing `idx` (below) |
| Resume ranked | `POST /v1/admin/tournaments/{id}/resume-ranked` | Lifts the ranked pause now (the pause is global) |

Every admin action answers with the organiser view of the tournament (below). Wrong order: `409
wrong_status`. An unknown action is `404`.

### Create

```json
POST /v1/admin/tournaments
{"name": "Week 3", "format": "single" | "double",
 "field": {"kind": "all"} | {"kind": "top", "n": 16} | {"kind": "list", "team_ids": ["t..", "team-name"]},
 "maps": ["m1", "m2", "m3"], "games": 3, "live_rounds": 0}
```

- `field` defaults to `all`. `top.n` is at least 2; a list needs two teams (ids or names, resolved to ids).
- `maps` (games played on maps, the default): an odd number of distinct map names, each already uploaded.
  Maps are not secret: a tournament's maps are listed in its views from the draft on. Upload a map with
  `PUT /v1/admin/maps/{name}?in_pool=false` to keep ranked play off it.
  `games` (games per pairing) is one per map: it may be left out, and if given must equal the number of maps.
- Without maps (`scenarios = none`): leave `maps` out (or empty) and give `games`, an odd number from 1 to
  the coordinator's `max_series_games` (20).
- `live_rounds` (default 0: nothing held): 0 to 64; see "Live rounds". It can be changed with
  `POST .../live-rounds` while the tournament is a draft or locked (`409 wrong_status` after the start).
- `400` for an even or empty map list, `games` that is not the number of maps, an unknown map or format,
  `live_rounds` out of range; without maps, for named maps or a missing, even or out-of-range `games`.
  `404` for an unknown team.

### Lock

- **Seeds** come from the ladder at lock: rated teams by displayed rating, then provisional teams by displayed
  rating, ties by name.
- **Entrants**: `all` = every team with a live submission; `top` = the first `n` in seed order; `list` = the
  listed teams in seed order. Teams of the field without a live submission are left out and listed in
  `excluded` (`{team_id, name, reason}`). Fewer than two entrants: `409 not_enough_entrants`.
- **The snapshot is immutable**: the tournament plays the submission that was live at lock, whatever the team
  uploads or selects afterwards. Map hashes are fixed at lock too (none for a tournament without maps).
- **Ranked pause**: ranked matchmaking (the periodic scheduler and automatic `ranked-batch` rounds) creates no
  series until `IBC_TOURNAMENT_PAUSE_SECS` (default 3600) have passed or an organiser calls `resume-ranked`.
  Ranked series already running finish; unranked series and explicit `ranked-batch` pairings are not paused.
  The tournament keeps running after ranked play resumes; its jobs are in the `tournament` class, which always
  leases first.

### Start and advancing

- **Bracket**: padded to the next power of two, standard seeding (1 v N, 2 v N-1, ... placed so 1 and 2 meet
  only in the final), byes for the missing seeds. Double elimination adds a losers bracket of `2(k-1)` rounds
  and a grand final: the winners-bracket champion (seat `a`) against the losers-bracket champion (seat `b`).
  With two entrants double elimination is one match.
- **Bracket reset**: the winners-bracket champion has not lost yet. If it wins the grand final, it is champion
  and the tournament ends. If the losers-bracket champion wins, both teams have lost once and the reset, a
  second grand final between the same two teams in the same seats, is queued; its winner is champion and its
  loser second. The reset is in `rounds` from the start (`"Grand final reset"`, stage `final`, round 2):
  `waiting` until the grand final is revealed, then played and `done`, or `empty` if it was not needed.
- **A pairing** is one `tournament` series of `games` games with the locked submissions: one per tournament
  map, in map order, or, without maps, every game on none. Engine slots alternate from a coin flip on the
  series id. Tournament series are never rated.
- **Deciding a pairing** when its series closes: more games won (a drawn game is half to each); if level, the
  larger score summed over all its games (the job result's `score`: for Duel, the HP each robot had left); if
  still level, the higher seed advances and `decided_by` is `"seed"`, so organisers can filter for it. A game
  that ended unfinished counts no game but keeps its score; one that could not be run counts for nothing.
- **Games that could not be run** (dead-lettered: timed out on two machines, a missing blob, out of attempts):
  the pairing is played again, whole, as a new series, until it has used three series; then it is decided on
  the games that did finish (by seed, flagged, if none did).
- A pairing that is not held is queued as soon as both of its seats are known, and its result is public
  (revealed) as soon as it is decided.
- **Patch change mid-bracket**: the patch lifecycle never re-plans or drains tournament series. A pairing
  already queued plays all its games on the patch it was queued on; a pairing queued after the switch plays
  on the new one.
- A revealed decision stands: a series that a quarantine reopens later does not change it. A sealed one
  (below) is decided again if its series closes again.

### Live rounds

A tournament streamed live holds its last rounds: `live_rounds` says how many, counted back from the end.
Each pairing has `from_end`: 0 for the pairing that decides the champion (a grand final and its reset share
0), otherwise one more than the furthest pairing it feeds. A pairing is **held** when `from_end <
live_rounds`. Single elimination: 1 holds the final, 2 the semi-finals too, 3 the quarter-finals too. Double
elimination: 1 holds the grand final (and its reset), 2 adds the losers final, 3 is the top 4, 4 the top 6,
5 the top 8. Everything before the held pairings plays automatically, as with `live_rounds` 0.

- **Queue**: `POST /v1/admin/tournaments/{id}/pairings/{idx}/queue` queues held pairing `idx` (the `idx` of
  the views) once it is `ready`. `409`: `wrong_status` (not running), `not_held`, `already_queued`,
  `not_ready` (a team is not known from revealed results yet), `no_patch`; `404 not_found` for an unknown
  tournament or pairing. Its games are leased to trusted workers only, since whoever plays a game sees
  who won it: a live final needs at least one trusted worker.
- **Watch**: while it plays and once it is decided, the pairing is **sealed**: its series, matches and
  replays answer organisers only, through the ordinary `GET /v1/series/{id}`, `GET /v1/matches/{id}` and
  `GET /v1/matches/{id}/replay` (with `Cache-Control: private, no-store`). Everyone else, the two teams
  included, gets `404`. `GET /v1/matches` never lists a sealed game, for anyone. The organiser view shows
  `decided: true` once all its games are in (and `false` again while a quarantine has its games re-run).
- **Reveal**: `POST /v1/admin/tournaments/{id}/pairings/{idx}/reveal` makes the result, series and games
  public, fills the seats it decides, and queues what that lets start (or makes the next held pairing
  `ready`). Revealing the champion's pairing finishes the tournament. `409`: `wrong_status` (not started),
  `not_decided`, `already_revealed` (a client may treat it as success); `404 not_found`.

The bracket is always resolved over **revealed** results only, for scheduling and for both views: a seat fed
by a sealed pairing stays unknown (`waiting`), for organisers too, so the organiser's bracket can be shown on
a shared screen without spoiling a result. A tournament's game or series is public once its pairing is
revealed; with `live_rounds` 0 that is when it is decided.

## Reading

`GET /v1/tournaments` (no credential needed; the same for everyone):

```json
{"tournaments": [{"id", "name", "format", "status", "field", "winner", "games", "live_rounds", "entrants",
                  "created_at", "locked_at", "started_at", "finished_at"}],
 "ranked_paused_until": "2026-..." | null}
```

`GET /v1/tournaments/{id}`: the public view, or for an organiser the organiser view (answered
`Cache-Control: private, no-store`). They differ only where marked.

```json
{"id", "name", "format": "single" | "double", "status": "draft" | "locked" | "running" | "finished",
 "view": "public" | "organiser",
 "field", "winner": "<team id>" | null, "games": 3, "live_rounds": 1, "maps": ["..."], "map_count": 3,
 "entrants": [{"seed": 1, "team_id", "name", "rating", "provisional", "submission_id" /* organiser */}],
 "excluded": [{"team_id", "name", "reason"}],
 "rounds": [{"name": "Final", "stage": "winners" | "losers" | "final", "round": 2, "from_end": 0,
             "pairings": [{"idx": 6, "held": true, "revealed": false,
                           "state": "empty" | "bye" | "waiting" | "running" | "ready" | "sealed" | "done",
                           "a", "b", "a_name", "b_name", "seed_a", "seed_b",
                           "winner": "<team id>" | null, "games_won": [2.5, 0.5] | null,
                           "score": [19, 11] | null, "decided_by": "games" | "score" | "seed" | null,
                           "series_id": "s..." | null,
                           "decided": true | false | null}]}],
 "ranked_paused_until": "..." | null, "created_at", "locked_at", "started_at", "finished_at"}
```

- `status` `finished` means the champion is public; `winner` is set then.
- `games` is games per pairing. A tournament without maps has `maps` `[]` and `map_count` 0.
- Round names: single elimination `Final`, `Semi-finals`, `Quarter-finals`, `Round of N`; double elimination
  `Winners round N`, `Losers round N`, `Grand final`, `Grand final reset`. `rounds` is empty before start.
- `idx` is the pairing's index in the bracket, the one the queue and reveal routes take.
- `state`, the same in both views: `waiting` a team is not publicly known yet; `running` not held, being
  played; `ready` held, both teams known, not queued; `sealed` held and queued, playing or decided, not
  revealed; `done` revealed; `bye` one seat is empty (its team goes through: `winner` is set at once, `revealed` stays false);
  `empty` nobody reached it (a losers-bracket slot emptied by byes, or a reset that was not needed).
- `a`/`b` are team ids (`null` for a seat not known yet or a bye); `seed_*` are 1-based.
- The result fields `winner`, `games_won`, `score`, `decided_by` are `null` unless `revealed` (a bye's
  `winner` excepted). `games_won`
  counts a drawn game as half to each side; `score` is each side's summed game `score`.
- `series_id`: public view `null` unless revealed; organiser view set once the pairing is queued.
- `decided`: organiser view only (`null` in the public view): the pairing's games are all in, so it is ready
  to watch and reveal.

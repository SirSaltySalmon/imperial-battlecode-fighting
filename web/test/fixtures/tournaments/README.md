# Tournament fixtures

Hand-checked API responses for the tournament pages, in the tournament API contract (`TournamentSummary`,
`Tournament`, `Round`, `Pairing`, and `GET /v1/series/{id}` for a tournament series). Each file is a mock
file for `tools/shots` (`{"GET /v1/path": {"status": 200, "body": ...}}`), so it can be passed straight to
`--mock`, and test code can read `body` out of it.

```
node tools/shots/shots.mjs --base http://127.0.0.1:5201 --as organiser \
  --mock web/test/fixtures/tournaments/list.json \
  --mock web/test/fixtures/tournaments/single8-live2.running.organiser.json \
  --out out/shots/tournaments /tournaments /tournaments/tn0000000000000001
```

Team ids and names are the real ones on the local stack (`tools/webstack_full.sh`: ram, siphon, Quorum, gyro,
cortex, piston, bulwark, random, idle), so team links resolve there. Entrants are seeded by their ladder
rating at the time the fixtures were written. Times are fixed RFC 3339 values on 2026-12-03; series ids
other than `s00000000000000a1` and submission ids are made up and do not exist on the server.

| File | Shows |
|---|---|
| `list.json` | `GET /v1/tournaments`: a draft (`tn…04`), a locked (`tn…05`), a running with `live_rounds: 2` (`tn…01`) and a finished tournament (`tn…06`, summary only: no detail fixture), with entrant counts; ranked play paused until 04:00 |
| `single8-live2.running.public.json` | `tn0000000000000001` "Live Finals", single elimination, 8 entrants (top 8), best of 3, the last two rounds held. Quarter-finals all `done` and revealed: ram 3-0 random (`games`), gyro over cortex 1.5-1.5 on score 118-96 (`score`), siphon over bulwark 1.5-1.5 and 120-120 on seed 2 v 7 (`seed`), Quorum 2-1 piston. Semi-final 1 (ram v gyro) `sealed`, semi-final 2 (siphon v Quorum) `ready`, the final `waiting`. As the public sees it: nothing of the held rounds is shown |
| `single8-live2.running.organiser.json` | the same as organisers see it: entrants carry `submission_id`, every pairing has `decided`, semi-final 1 has `series_id: "s00000000000000a1"` and `decided: true`. Also `GET /v1/series/s00000000000000a1`, the sealed series ram v gyro, 3-0 for ram, whose three matches are real finished matches on the local stack (their `match_id` and `replay_url` are the real ones, so the viewer loads them; only `series_id` and `kind` were changed) |
| `single8-live2.semi1-revealed.public.json` | `single8-live2.running.public.json` one reveal later: semi-final 1 `done`, ram 3-0 gyro, ram in seat A of the final |
| `single8-live2.finished.public.json` | the same tournament finished: everything `done`, ram beat gyro 3-0 and Quorum beat siphon 2-1 in the semi-finals, ram beat Quorum 2-1 in the final; `winner` ram, `status: "finished"`, ranked play no longer paused |
| `single6.running.public.json` | `tn0000000000000002` "Top six cup", single elimination of 6 padded to 8, `live_rounds: 0`: seeds 1 and 2 have `bye`s (their winner is set at once), 4 v 5 is `running`, Quorum beat piston 2.5-0.5 (`done`). Semi-final 1 is `waiting` with only ram known; semi-final 2 (siphon v Quorum) is already `running`; the final is `waiting` |
| `double4-live1.running.organiser.json` | `tn0000000000000003` "Double trouble", double elimination of 4 listed teams, `live_rounds: 1` (only the grand finals held), organiser view. Winners round 1: ram beat gyro, Quorum beat siphon; winners round 2: ram beat Quorum; losers round 1: siphon beat gyro; losers round 2: Quorum beat siphon. Grand final ram v Quorum `ready`, grand final reset `waiting` |
| `double4-live1.running.public.json` | the same, public view (no `submission_id`, `decided` null) |
| `draft.organiser.json` | `tn0000000000000004` "Spring open", a draft over every team: no entrants, no rounds, no times but `created_at` |
| `locked.organiser.json` | `tn0000000000000005` "Night bracket", double elimination, locked: 8 entrants with `submission_id`, idle excluded with a reason, no rounds yet, ranked play paused until an hour after locking |

Invariants every file keeps: `held === (from_end < live_rounds)`; `revealed` exactly when `state` is `done`;
`winner`, `games_won`, `score` and `decided_by` are null unless revealed (a bye has its winner at once);
`games_won` sums to `games`, and `decided_by` names the first of games won, summed score, then seed that
separates the two teams; a public view shows no `series_id` before the reveal and has `decided: null`; a
`ready` pairing has no series; pairing `idx` runs 0..n-1 in bracket order (single 8: quarter-finals 0-3,
semi-finals 4-5, final 6). A `waiting` pairing shows only the teams publicly known, in both views.

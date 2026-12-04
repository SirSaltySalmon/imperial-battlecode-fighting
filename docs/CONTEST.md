# Running a contest

An organiser's runbook for a one- or two-hour Duel event on this platform: what to do before, during and
after. It uses only what exists; steps the platform cannot do yet are marked **not implemented**, with the
workaround. The deployment itself is in [DEPLOY.md](DEPLOY.md), the routes in [api/](api/league.md), the
moderation terminal in [MODERATION.md](MODERATION.md).

In the commands below, `S` is the server URL and `A` the organiser header; `ibc admin` reads the URL and
the token from `IBC_COORDINATOR` and `IBC_ADMIN_TOKEN`:

```sh
S=https://contest.example.org
A="Authorization: Bearer $IBC_ADMIN_TOKEN"
export IBC_COORDINATOR=$S IBC_ADMIN_TOKEN
```

## Before: the day before

1. **Deploy** one coordinator and at least one trusted worker ([DEPLOY.md](DEPLOY.md), "On a server"). Set,
   beyond the required variables:

   | Variable | For a short event | Why |
   |---|---|---|
   | `IBC_SCENARIOS` | `none` | Duel has no maps; its runner fails any job that has one |
   | `IBC_ADMIN_EMAILS` | the organisers' emails | they become admins when they register |
   | `IBC_RANKED_INTERVAL_SECS` | `60` | the default (600) is one round per ten minutes, too slow for an hour |
   | `IBC_RANKED_GAMES` | `3` (default) or `5` | matches per ranked series; more is less noise per series |
   | `IBC_VERIFY_FRACTION` | `0` if every worker is trusted | untrusted results wait for a trusted re-run |

   The other defaults (series cap, placement, scrim quota) suit an hour as they are.
2. **Set the patch.** The workers' `ibc` decides what is played; tell the coordinator:

   ```sh
   ibc version --json         # with the workers' ibc
   curl -X POST -H "$A" -H 'Content-Type: application/json' $S/v1/admin/patch \
     -d '{"engine": "...", "ruleset_hash": "...", "wasmtime": "..."}'
   ```

3. **Register the organisers' accounts** on the site before it is public. Emails are not verified, so an
   address in `IBC_ADMIN_EMAILS` that someone else registers first becomes theirs.
4. **Bring the template repository up to date.** Participants start from
   [SirSaltySalmon/ibc-fighting-template](https://github.com/SirSaltySalmon/ibc-fighting-template), which
   carries the SDKs and the starter bots, and whose release for each version carries the compiled `ibc`
   for six platforms; it is what you hand them. In a fresh clone, after `./setup.sh python`,
   `./ibc version --json` must give the same engine, ruleset hash
   and wasmtime as the workers' `ibc` (the patch of step 2), so that local matches play like the
   platform's. If it does not, publish the workers' release to the template before the contest
   (`docs/release.md`, "What is in a release").
5. **Add sparring teams.** Make a team for each reference bot so that the first submissions have opponents:

   ```sh
   ibc build bots/random
   curl -X POST -H "$A" -H 'Content-Type: application/json' $S/v1/admin/teams -d '{"name": "house-random"}'
   # the answer holds the team's token
   curl -X POST -H "Authorization: Bearer <token>" --data-binary @bots/random/.ibc/bot.wasm \
     "$S/v1/submissions?language=rust&live=true"
   ```

6. **Test a submission end to end**, as a participant would, from a fresh clone of the template:
   `./setup.sh`, `./ibc run bots/py-starter bots/rust-starter`, register on the site, make a team, then
   `./ibc login --server $S`, `./ibc submit bots/py-starter --live`, wait for its placement series,
   `./ibc ladder`, `./ibc matches --mine`, `./ibc replay download MATCH_ID`, `./ibc replay verify` on the
   file. Then `ibc admin overview` should show the jobs done and no dead letters.
7. **Check the first run on the venue's machines and network**, on macOS, Linux and Windows if you can:
   - Setup downloads the `ibc` for the machine (about 6 MB) from the template's release on `github.com`;
     after that, a first Python match needs no network: `./ibc run bots/py-starter bots/py-starter`.
   - A Rust or C++ bot installs its compiler on its first build: Rust from `sh.rustup.rs` and
     `static.rust-lang.org` (the official rustup installer, unless the machine already has `cargo`), C++'s wasi-sdk from `github.com`
     (173 MB on macOS arm64). Either the venue network reaches both, or tell participants who will write
     Rust or C++ to run `./setup.sh` before they come.
   - Setup downloads `ibc` with curl, so it gets no quarantine flag on macOS and no Mark of the Web on
     Windows: Gatekeeper and SmartScreen do not stop it, even though it is unsigned.

## Before: the hour before

- Check the workers are live and the queue is empty: `ibc admin overview` and `ibc admin workers`.
- Take a backup (`ibc-coordinator backup DIR`), so a bad start can be rolled back.
- Have the participants' page ready: the server URL and the template repository's URL. The template's
  README has the first commands, and [PARTICIPANTS.md](PARTICIPANTS.md) is the full guide (the template has
  it as `sdk/docs/PARTICIPANTS.md`).

## During

What participants do, ten minutes at a time, for a two-hour event (squeeze the middle for one hour):

| Minutes | Participants | Organisers |
|---|---|---|
| 0 to 10 | Clone the template, run setup, first local match, sign up, make or join a team (join code) | Help with first runs; watch sign-ups |
| 10 to 20 | Read RULES.md, change the starter, play it against the other starters | Announce the ladder and the deadline |
| 20 to 30 | First `ibc submit --live`; its placement series run within minutes | Watch `ibc admin overview`: queue, workers, dead letters |
| 30 to 90 | Iterate: compare versions locally over many seeds, submit, read ranked matches, scrim teams near them | Watch `ibc admin flags` and dead letters; answer questions |
| 90 to 110 | Final versions: last submission well before the deadline | Remind at 20 and 5 minutes |
| 110 to 120 | Deadline: the live submission at lock is the one that plays the tournament | Lock and start the tournament (below) |

**Ranked or scrim.** A team's live submission plays the ranked ladder on its own: the scheduler pairs teams
near in rating every round, and a new live submission places in a few series. Ratings move only there.
Scrims (`ibc scrim TEAM --games N`) are unranked series a team asks for, from a daily quota
(`IBC_UNRANKED_DAILY_GAMES`): use them to test against a specific opponent without moving ratings. Tell
participants that local matches (`ibc run`, `ibc run-batch`) are free, instant and identical to the
platform's, so most comparing should happen there.

If something goes wrong: `ibc admin dead` and `ibc admin requeue JOB` for failed jobs; `ibc admin suspend
TEAM --reason R` for a team that abuses the platform.

## End

1. **Freeze submissions.** **Not implemented**: there is no switch that refuses uploads after a deadline.
   Locking the tournament does the job that matters: it snapshots every entrant's live submission, and
   uploads after the lock change only the ladder. Announce that the live submission at the deadline is the
   one that counts, and lock at the deadline.
2. **Create and lock the tournament** at the deadline. Without maps, give an odd number of games per
   pairing, and say how many rounds at the end to hold for the live final (`live_rounds`; 0 plays everything
   at once) ([api/tournaments.md](api/tournaments.md)):

   ```sh
   curl -X POST -H "$A" -H 'Content-Type: application/json' $S/v1/admin/tournaments \
     -d '{"name": "Final", "format": "double", "field": {"kind": "all"}, "games": 5, "live_rounds": 3}'
   curl -X POST -H "$A" $S/v1/admin/tournaments/<id>/lock
   ```

   Lock seeds the field from the ladder and pauses ranked matchmaking (`IBC_TOURNAMENT_PAUSE_SECS`, default
   an hour). Leave the sparring teams out with `"field": {"kind": "list", "team_ids": [...]}`. Live rounds
   count back from the end: in double elimination 1 holds the grand final, 2 adds the losers final, 3 the top
   4; in single elimination 1 is the final, 2 the semi-finals too. Change it before the start with
   `POST /v1/admin/tournaments/<id>/live-rounds` `{"live_rounds": 2}`. The site's admin page has the same
   form.
3. **Start it**: `POST /v1/admin/tournaments/<id>/start`. Tournament jobs lease before everything else, and
   every one is re-run by a trusted worker. Every pairing before the live rounds starts as soon as both its
   teams are known and is public as soon as it is decided; the bracket is public at
   `GET /v1/tournaments/<id>` and on the site throughout. Its games can be listed (`ibc matches --kind
   tournament`), downloaded (`ibc replay download`) and watched in the viewer the site serves at `/viewer/`.
4. **Run the live final**, one held pairing at a time, on the screen everyone watches. The organiser's
   bracket (signed in as an organiser, or with the admin token) shows no sealed result either, so it can be
   on that screen.
   1. When a held pairing is `ready` (both teams known), queue it:
      `POST /v1/admin/tournaments/<id>/pairings/<idx>/queue` (`idx` is the pairing's `idx` in the view), or
      its button on the organiser's bracket. Its games run now, on trusted workers only, sealed: nobody but
      the organisers can read them, the two teams included.
   2. Watch it at `/organise/tournaments/<id>/watch/<idx>` once its `decided` is true: the page plays its
      games in the viewer one after another and shows no result before a game's playback ends.
   3. Reveal it: the watch page does it when the last game's playback ends (unless "Reveal when playback
      ends" is off), or `POST /v1/admin/tournaments/<id>/pairings/<idx>/reveal`. The result, series and
      games become public, the next seat fills, and the next held pairing becomes `ready`. Revealing the
      champion's pairing finishes the tournament. In double elimination a bracket reset is only played when
      the losers-bracket champion wins the grand final: after that reveal, queue the reset like any held
      pairing.
5. **Resume ranked** if the ladder should keep running: `POST /v1/admin/tournaments/<id>/resume-ranked`.
6. **Back up** the data directory ([DEPLOY.md](DEPLOY.md), "Backups"). Every result can be re-run from it.

## Not implemented

| Wanted | Today |
|---|---|
| A submission deadline the server enforces | Lock the tournament at the deadline (above) |
| Verified emails and per-IP login throttling | Register the organisers first; put per-IP limits in the reverse proxy |
| A scheduled tournament | Organisers call each step by hand |
| Per-team robot avatars | Not started ([TODO.md](TODO.md)) |

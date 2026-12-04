# Running the platform

The whole online side is two binaries: `ibc-coordinator` (API, job queue, ranked scheduler, ladder; one
process, one data directory) and `ibc-worker` (leases matches and plays them with `ibc`). Participants use
one more, `ibc`, which the template repository's releases carry for every platform (its `setup.sh`
downloads the one for the machine and puts it on PATH). This page is the operator's guide: try it locally, put it on a server, publish releases to
participants, back it up.

Worker details (spot instances, the security model, measured throughput) are in `deploy/README.md`; the
protocol between the two is `docs/JOBS.md`; releasing a patch is `docs/release.md`.

## Try it on one machine

```sh
tools/devstack.sh                        # port 18016; keeps running until Ctrl-C
tools/devstack.sh 18016 --rounds 3 --exit
```

`devstack.sh` builds the three binaries (debug), starts a coordinator without maps (`--scenarios none`) and two workers, loads the patch of the
built `ibc`, builds every reference bot in `bots/` with `ibc build` (skipping one whose toolchain is
missing), makes each a team with a live submission, and turns the ranked scheduler on (a round every 30 s). It waits until every team has played
`--rounds` ranked series, prints the ladder and the latest matches, and then either exits or keeps the
stack up for you to point `ibc`, a browser or the web front end at (`IBC_SERVER=http://127.0.0.1:18016`).
Everything lives in `out/devstack/` (data directory, worker caches, logs) and is wiped at the next start.
It needs bash (Git Bash on Windows), curl, and the `wasm32-wasip1` Rust target.

Both devstack workers register with the trusted registration token, so the stack runs unattended. With only
untrusted workers it would not: a share of their results (`IBC_VERIFY_FRACTION`, default 0.05, and every
tournament job) is re-run by a trusted worker before the series closes, and with no trusted worker those
series wait. On a real deployment keep at least one trusted worker running, or set `IBC_VERIFY_FRACTION=0`
if every worker is trusted.

## On a server

Pick one of the two. Both run the coordinator behind a TLS-terminating proxy (Caddy or nginx) and keep all
state in one directory.

**Docker Compose** (one box, coordinator + two trusted workers):

```sh
export IBC_ADMIN_TOKEN=$(openssl rand -hex 24)
export IBC_REGISTRATION_TOKEN=$(openssl rand -hex 24)          # for workers on other machines
export IBC_TRUSTED_REGISTRATION_TOKEN=$(openssl rand -hex 24)  # for the two workers in the file
docker compose -f deploy/docker-compose.yml up -d --build
```

`deploy/Dockerfile` has two targets: `worker` (`ibc` + `ibc-worker`) and `coordinator` (`ibc-coordinator`
plus the built replay viewer and web front end, at `/srv/viewer` and `/srv/web`, announced to the coordinator
through `IBC_VIEWER_DIR` and `IBC_WEB_DIR`: it serves the web front end at `/` and the viewer at `/viewer/`;
unknown `/v1/...` paths stay a JSON 404). The coordinator's data is the `coordinator-data` volume, mounted
at `/data`. The server archive carries the same two sites as `viewer/` and `web/` beside the binaries,
where the coordinator finds them without the variables.

**systemd** (no containers): unpack the server archive and install the units it contains. Each release
has one for `x86_64-unknown-linux-musl` and one for `aarch64-unknown-linux-musl` (static binaries, any
distribution); participants' archives hold `ibc` alone and are not for servers.

```sh
mkdir ibc-server && tar -xzf ibc-server-<version>-x86_64-unknown-linux-musl.tar.gz -C ibc-server && cd ibc-server
install -m 755 ibc ibc-worker ibc-coordinator /usr/local/bin/
install -m 644 ibc-coordinator.service ibc-worker.service /etc/systemd/system/
install -d /usr/local/share/ibc && cp -r viewer web /usr/local/share/ibc/
# /etc/ibc-coordinator/env: IBC_ADMIN_TOKEN=..., the registration tokens, IBC_RANKED_INTERVAL_SECS=300,
#   IBC_VIEWER_DIR=/usr/local/share/ibc/viewer, IBC_WEB_DIR=/usr/local/share/ibc/web
systemctl enable --now ibc-coordinator
```

Workers on the same box register with the trusted token (`deploy/README.md`); rented machines boot from
`deploy/cloud-init.yaml` with the untrusted one. They install the coordinator's current version (its
`GET /v1/distribution`, unless `IBC_SERVER_VERSION` names another), downloading the server archive and
`SHA256SUMS` from the public template repository's release (`docs/release.md`, "What is in a release"),
since this repository is private.

### Configuration

Every flag has an `IBC_*` variable (`ibc-coordinator --help`); one set to the empty string counts as unset.
The ones a deployment sets:

| Variable | Meaning |
|---|---|
| `IBC_ADMIN_TOKEN` | the organisers' bearer token (required) |
| `IBC_DATA` | data directory: `coordinator.sqlite` and `blobs/` |
| `IBC_LISTEN` | `127.0.0.1:8080` by default; `0.0.0.0:8080` in the container |
| `IBC_REGISTRATION_TOKEN`, `IBC_TRUSTED_REGISTRATION_TOKEN` | what workers register with; the trusted one gives final results and runs spot verification |
| `IBC_RANKED_INTERVAL_SECS` | seconds between ranked rounds, default 600; 0 = off, rounds only by `POST /v1/admin/ranked-batch` |
| `IBC_RANKED_BACKLOG_SECS` | between rounds, queue more ranked series while the workers have less than this much work queued, default 120; 0 = interval rounds only |
| `IBC_RANKED_CAP_SERIES`, `IBC_RANKED_CAP_OVERFLOW`, `IBC_RANKED_CAP_WINDOW_SECS` | a team starts at most 5 ranked series per 900 s, and is drawn as an opponent at most 5 past that; together the most any one team costs an idle fleet |
| `IBC_RANKED_GAMES` | games per ranked series, default 3. The A/B slot alternates game by game from a coin flip on the series id, so an odd count is as fair as an even one |
| `IBC_SCENARIOS` | `required` (default): every game is played on a pool map; `none`: games are played without maps. **Duel needs `none`**: its runner refuses a job with a map (`docs/JOBS.md`, "Matches without a map") |
| `IBC_DISTRIBUTION` | `distribution.json` served at `GET /v1/distribution` (below) |
| `IBC_WEB_DIR`, `IBC_VIEWER_DIR` | built web front end (served at `/`) and replay viewer (at `/viewer/`); default `web/` and `viewer/` (or their `dist/`) beside the binary, then under the working directory |

### First start

The coordinator starts empty. As the organisers (`-H "Authorization: Bearer $IBC_ADMIN_TOKEN"`):

```sh
ibc version --json                                      # the patch the workers' ibc plays
curl -X POST $S/v1/admin/patch -d '{"engine":"0.1.0","ruleset_hash":"...","wasmtime":"..."}'
curl -X POST $S/v1/admin/teams -d '{"name":"alpha"}'    # until sign-up replaces it
```

Duel has no maps, so there is no map pool to upload; start the coordinator with `IBC_SCENARIOS=none`. For a
game played on maps, upload each one with `PUT /v1/admin/maps/{name}` before the first series.
`tools/devstack.sh` does this sequence; read it for the details.

## Publishing a release to participants

A participant's `ibc` asks the server once a day what it runs (`GET /v1/distribution`) and warns when it is
older; `ibc update` prints how to upgrade: `./setup.sh update` in their workspace (`setup.cmd update` on
Windows). Nothing is ever downloaded automatically.
`./setup.sh update` refreshes their workspace from the template repository, so the template must carry
the release the ladder runs (`docs/release.md`, "What is in a release").

1. The release workflow (`docs/release.md`) attaches `distribution.json` to the GitHub Release: the
   version and the patch identity, and no download URLs, since participants install only from the
   template. Locally, `cargo xtask dist --target <triple>` writes it next to the archives
   (`dist/distribution.json`).
2. Put it on the server and point `IBC_DISTRIBUTION` at it: with Compose, `deploy/release/distribution.json`
   and `IBC_DISTRIBUTION=/release/distribution.json`; with systemd, a file the service can read, for example
   `/var/lib/ibc-coordinator/distribution.json` (`/etc/ibc-coordinator` is root-only).
3. The file is read on every request: replacing it publishes the new release, no restart needed.

`GET /v1/distribution` answers 404 with an explanation while `IBC_DISTRIBUTION` is unset or names a file that
does not exist yet (the coordinator warns about the latter at start), and 500 while the file is malformed.

## Backups

Everything is in the data directory: `coordinator.sqlite` (teams, submissions, jobs, results, ratings) and
`blobs/` (bot modules, replays, addressed by SHA-256). Workers keep nothing worth saving.

```sh
ibc-coordinator backup /var/backups/ibc-coordinator     # IBC_DATA must point at the data directory
deploy/backup.sh                                        # the same, plus retention and dated snapshots
```

`backup DIR` is safe while the coordinator runs: the database is snapshotted with SQLite's `VACUUM INTO`
(consistent, compact, no lock held for long) to `DIR/coordinator.sqlite`, then blobs are copied to
`DIR/blobs/`. Blobs never change, so only new ones are copied and an hourly backup into the same directory
is cheap. `deploy/backup.sh` also keeps the last `KEEP_SNAPSHOTS` database snapshots in
`DIR/snapshots/` and prunes old replays first (below); run it from cron or a systemd timer, then ship `DIR`
off the box with restic, rclone or rsync. With Compose: `COMPOSE="docker compose -f
deploy/docker-compose.yml exec -T coordinator" BACKUP_DIR=/data/backup deploy/backup.sh`, and copy the
volume's `backup/` out; in this mode only the latest database snapshot is kept (the image has no shell
to make dated copies), so keep dated copies on the side you copy it to.

**Restore:** stop the coordinator, copy `DIR/coordinator.sqlite` (or a snapshot, renamed) and `DIR/blobs/`
into an empty data directory, delete any `coordinator.sqlite-wal`/`-shm` left from before, start it.
Jobs that were leased at backup time are leased again once their leases expire.

## Replay retention

Replays are most of the disk (a 200-turn match of two `random` bots is 3.9 KB; a million such matches is
about 4 GB) and all of them can be regenerated: a match is a pure function of (patch, bots, seed), which the
database keeps.

```sh
ibc-coordinator prune-replays --older-than 14 --kinds unranked [--dry-run]
```

deletes the replay blobs of finished matches of those kinds older than the given number of days. Results,
ratings and match lists stay; downloading a pruned replay answers 404. A replay shared with a match that
is kept (another kind, or a verification run of a kept match) is kept. Ranked and tournament replays are
kept unless you name them. To regenerate a pruned replay, run the match again with `ibc run` on the same
patch: the bots' modules are still blobs, and the seed is in `GET /v1/matches/{id}`.

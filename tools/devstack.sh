#!/usr/bin/env bash
# The whole online loop on this machine: a coordinator playing Duel without maps, two workers, every
# reference bot in bots/ as a team, and the ranked scheduler playing round after round. Once every team has
# played its ranked series it prints the ladder, then plays an unranked scrim and a single elimination
# tournament to the end. Proof that games run online repeatedly, and a local server to point `ibc` and the
# web front end at.
#
#   tools/devstack.sh [PORT] [--rounds N] [--exit] [--interval SECS] [--release]
#
#   PORT          coordinator port on 127.0.0.1 (default 18016)
#   --rounds N    wait until every team has played N ranked series, then print the ladder (default 3)
#   --exit        stop everything after the scrim and the tournament; without it the stack keeps running
#                 until Ctrl-C
#   --interval S  seconds between full ranked scheduler rounds (default 30); between them the scheduler
#                 tops the queue up whenever the workers run low, until each team reaches its series cap
#                 (5 per 15 minutes). Until it has timed games it assumes 2 core-seconds per game.
#   --release     build release binaries instead of debug ones
#
# Builds natively (honours CARGO_TARGET_DIR). Starts from an empty out/devstack/ every time; logs and the
# data directory stay there afterwards. Needs bash, curl and the wasm32-wasip1 Rust target; a C++ bot is
# skipped unless its toolchain is installed (`ibc toolchain install`).
set -euo pipefail
cd "$(dirname "$0")/.."

PORT=18016
ROUNDS=3
EXIT=0
INTERVAL=30
PROFILE=debug
while [ $# -gt 0 ]; do
  case "$1" in
    --rounds) ROUNDS="$2"; shift 2 ;;
    --exit) EXIT=1; shift ;;
    --interval) INTERVAL="$2"; shift 2 ;;
    --release) PROFILE=release; shift ;;
    -h|--help) sed -n '2,21p' "$0"; exit 0 ;;
    [0-9]*) PORT="$1"; shift ;;
    *) echo "devstack: unknown argument $1 (see --help)" >&2; exit 2 ;;
  esac
done

STACK_NAME=devstack
GAMES=2 # games per ranked series
OUT=out/devstack
URL="http://127.0.0.1:$PORT"
ADMIN=devstack-admin
TRUSTED=devstack-trusted
BIN="$OUT/bin"
# shellcheck source=tools/lib/stack.sh
. tools/lib/stack.sh
IBC="$BIN/ibc$EXE"
log() { stack_log "$@"; }

PIDS=()
trap stop_all EXIT
trap 'exit 130' INT TERM

rm -rf "$OUT"
mkdir -p "$OUT"
build_binaries "$PROFILE" "$BIN"
build_bots "$IBC"

log "coordinator on $URL (data $OUT/data, log $OUT/coordinator.log)"
start_coordinator "$BIN" IBC_REGISTRATION_TOKEN=devstack-untrusted IBC_TRUSTED_REGISTRATION_TOKEN="$TRUSTED" \
  IBC_RANKED_INTERVAL_SECS="$INTERVAL" IBC_RANKED_GAMES="$GAMES"
load_patch "$IBC"
seed_teams

start_workers "$BIN" "$IBC" "$TRUSTED" 2
log "2 workers (logs $OUT/worker-*.log); ranked scheduler every ${INTERVAL}s, $GAMES games per series"

# Ranked games of the team that has played least (0 until every team is on the ladder).
fewest_games() {
  local body counts
  body="$(curl -fsS "$URL/v1/ladder")"
  counts="$(grep -o '"games":[0-9]*' <<<"$body" | cut -d: -f2 || true)"
  if [ "$(grep -c . <<<"$counts" || true)" -lt "${#BOTS[@]}" ]; then echo 0; return; fi
  sort -n <<<"$counts" | head -n1
}

print_matches() {
  printf '\n%-10s %-12s %-12s %-8s %s\n' kind "side A" "side B" score winner
  # One match per line: array elements are the only objects that follow "},".
  curl -fsS "$URL/v1/matches?limit=12" | awk '{ gsub(/\},\{/, "}\n{"); print }' |
    { grep '"match_id"' || true; } | while IFS= read -r row; do
      names="$(grep -o '"name":"[^"]*"' <<<"$row" | cut -d'"' -f4 || true)"
      a="$(sed -n 1p <<<"$names")"
      b="$(sed -n 2p <<<"$names")"
      score="$(sed -n 's/.*"score":\[\([0-9]*\),\([0-9]*\)\].*/\1-\2/p' <<<"$row")"
      case "$(str outcome "$row")" in a) winner="$a" ;; b) winner="$b" ;; *) winner="$(str outcome "$row")" ;; esac
      printf '%-10s %-12s %-12s %-8s %s\n' "$(str kind "$row")" "$a" "$b" "${score:--}" "${winner:--}"
    done
}

# wait_until WHAT SECONDS COMMAND...: poll COMMAND every second until it succeeds, or fail after SECONDS.
wait_until() {
  local what="$1" limit="$2" start=$SECONDS
  shift 2
  until "$@"; do
    if [ $((SECONDS - start)) -gt "$limit" ]; then
      log "timed out after $limit s waiting for $what; see $OUT/*.log"
      exit 1
    fi
    sleep 1
  done
}

WANT=$((ROUNDS * GAMES))
START=$SECONDS
LAST=-1
while :; do
  have="$(fewest_games)"
  [ "$have" -ge "$WANT" ] && break
  if [ $((SECONDS - START)) -gt 900 ]; then
    log "timed out after 900 s (fewest games $have of $WANT); see $OUT/*.log"
    exit 1
  fi
  if [ "$have" != "$LAST" ]; then
    log "every team has played at least $have of $WANT ranked games ($((SECONDS - START)) s)"
    LAST="$have"
  fi
  sleep 2
done
log "$ROUNDS ranked series per team played in $((SECONDS - START)) s"
print_ladder
print_matches
echo

# An unranked scrim: the first team challenges the second, three games, as a team would with `ibc scrim`.
SCRIM="$(curl -fsS -X POST -H "Authorization: Bearer ${TEAM_TOKENS[0]}" -H 'Content-Type: application/json' \
  -d "{\"opponent_team_id\":\"${TEAM_IDS[1]}\",\"games\":3}" "$URL/v1/scrims")"
SCRIM_ID="$(str series_id "$SCRIM")"
log "scrim $SCRIM_ID: ${BOTS[0]} vs ${BOTS[1]}, 3 games"
# `state` sorts after `matches`, so its last value is the series' own, not a game's.
scrim_done() { [ "$(last_str state "$(curl -fsS "$URL/v1/series/$SCRIM_ID")")" = done ]; }
wait_until "the scrim" 300 scrim_done
SERIES="$(curl -fsS "$URL/v1/series/$SCRIM_ID")"
log "scrim done: ${BOTS[0]} $(num wins_a "$SERIES") - $(num wins_b "$SERIES") ${BOTS[1]}, $(num draws "$SERIES") drawn"

# A single elimination tournament of every team, three games per pairing (no maps: `games` instead).
CUP="$(api POST /v1/admin/tournaments -H 'Content-Type: application/json' \
  -d '{"name":"devstack cup","format":"single","games":3}')"
CUP_ID="$(str id "$CUP")"
api POST "/v1/admin/tournaments/$CUP_ID/lock" >/dev/null
api POST "/v1/admin/tournaments/$CUP_ID/start" >/dev/null
log "tournament $CUP_ID: ${#BOTS[@]} entrants, single elimination, 3 games per pairing"
cup_done() { grep -q '"status":"finished"' <<<"$(curl -fsS "$URL/v1/tournaments/$CUP_ID")"; }
wait_until "the tournament" 600 cup_done
api POST "/v1/admin/tournaments/$CUP_ID/reveal" >/dev/null
api POST "/v1/admin/tournaments/$CUP_ID/resume-ranked" >/dev/null
CUP="$(curl -fsS "$URL/v1/tournaments/$CUP_ID")"
# `winner` sorts after `rounds`, so its last value is the tournament's own.
CHAMPION="$(last_str winner "$CUP")"
entrant() { tr '{' '\n' <<<"$CUP" | grep '"seed"' | grep "\"team_id\":\"$1\"" | head -n1; }
log "tournament finished: champion $(str name "$(entrant "$CHAMPION")")"
tr '{' '\n' <<<"$CUP" | { grep '"series_id":"' || true; } | while IFS= read -r p; do
  won="$(sed -n 's/.*"games_won":\[\([0-9.]*\),\([0-9.]*\)\].*/\1-\2/p' <<<"$p")"
  printf '  %-12s %-7s %-12s (decided by %s)\n' "$(str a_name "$p")" "$won" "$(str b_name "$p")" "$(str decided_by "$p")"
done
echo

if [ "$EXIT" = 1 ]; then
  log "stopping (--exit)"
  exit 0
fi
log "still running at $URL (admin token $ADMIN); Ctrl-C stops everything"
wait

#!/usr/bin/env bash
# The website stack of tools/webstack.sh, with every reference bot in bots/ as its own team with a live
# submission, so the ranked scheduler plays them against each other and you can watch the ladder, the ratings
# and the matches fill in on the website. Serves the web app at http://127.0.0.1:18101/ and, when the
# checkout has a viewer, the viewer at /viewer/, with two workers playing the matches. Duel, no maps. Data
# is wiped on every start.
#
#   tools/webstack_full.sh [--no-build] [--debug] [--interval SECS] [--workers N]
#   --no-build      skip the build step on later runs (binaries, viewer and web app already built)
#   --debug         use debug binaries instead of release ones
#   --interval S    seconds between full ranked scheduler rounds (default 30)
#   --workers N     workers to start, two matches each (default 2)
# The terminal prints the ladder every 30 s. A C++ bot makes `ibc build` download wasi-sdk the first
# time; it is skipped if that fails. Ctrl+C stops everything.
set -euo pipefail
cd "$(dirname "$0")/.."
BUILD=1
PROFILE=release
INTERVAL=30
WORKERS=2
while [ $# -gt 0 ]; do
  case "$1" in
    --no-build) BUILD=0; shift ;;
    --debug) PROFILE=debug; shift ;;
    --interval) INTERVAL="$2"; shift 2 ;;
    --workers) WORKERS="$2"; shift 2 ;;
    -h|--help) sed -n '2,14p' "$0"; exit 0 ;;
    *) echo "webstack_full: unknown argument $1 (see --help)" >&2; exit 2 ;;
  esac
done
STACK_NAME=stack
PORT=18101; URL="http://127.0.0.1:$PORT"; OUT=out/stack-full; BIN=$OUT/bin; ADMIN=local-admin
# shellcheck source=tools/lib/stack.sh
. tools/lib/stack.sh
IBC="$BIN/ibc$EXE"
require_free_port

# Built binaries live in the target directory; the stack runs copies under $BIN.
rm -rf "$OUT"; mkdir -p "$OUT"
if [ "$BUILD" = 1 ]; then
  build_binaries "$PROFILE" "$BIN"
  build_sites
else
  T="${CARGO_TARGET_DIR:-target}/$PROFILE"
  mkdir -p "$BIN"; cp "$T/ibc$EXE" "$T/ibc-coordinator$EXE" "$T/ibc-worker$EXE" "$BIN/"
fi
build_bots "$IBC"

PIDS=()
trap 'stop_all; echo "[stack] stopped"' EXIT
trap 'exit 130' INT TERM

SITES=(IBC_WEB_DIR=web/dist)
[ -d viewer/dist ] && SITES+=(IBC_VIEWER_DIR=viewer/dist)
start_coordinator "$BIN" IBC_ADMIN_EMAILS=admin@example.test IBC_REGISTRATION_TOKEN=local-untrusted \
  IBC_TRUSTED_REGISTRATION_TOKEN=local-trusted IBC_RANKED_INTERVAL_SECS="$INTERVAL" "${SITES[@]}"
load_patch "$IBC"
seed_teams
seed_people
start_workers "$BIN" "$IBC" local-trusted "$WORKERS"

echo
echo "[stack] ready: open $URL/   sign in with password $PEOPLE_PASSWORD as admin@example.test (organiser),"
echo "[stack]   captain@example.test (owns Quorum), mate@example.test (in Quorum) or solo@example.test (no team)"
echo "[stack] placement series start at once, then ranked rounds every ${INTERVAL}s; logs in $OUT/; Ctrl+C to stop"
while :; do
  sleep 30
  printf '\n[stack] ladder at %s' "$(date +%H:%M:%S)"
  print_ladder || true
done

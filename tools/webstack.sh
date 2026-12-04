#!/usr/bin/env bash
# Local platform for trying the website: builds everything, then runs a coordinator (Duel, no maps) that
# serves the web app at http://127.0.0.1:18101/ and, when the checkout has a viewer, the viewer at /viewer/,
# plus one worker that plays the matches. Seeds a sparring team "random-ref" with the random bot live, and the
# accounts of seed_people in tools/lib/stack.sh (password local-dev-pass). Data is wiped on every start.
#
#   tools/webstack.sh [--no-build] [--debug]
#   --no-build    skip the build step on later runs (binaries, viewer and web app already built)
#   --debug       use debug binaries instead of release ones
# Ctrl+C stops everything.
set -euo pipefail
cd "$(dirname "$0")/.."
BUILD=1
PROFILE=release
while [ $# -gt 0 ]; do
  case "$1" in
    --no-build) BUILD=0; shift ;;
    --debug) PROFILE=debug; shift ;;
    -h|--help) sed -n '2,10p' "$0"; exit 0 ;;
    *) echo "webstack: unknown argument $1 (see --help)" >&2; exit 2 ;;
  esac
done
STACK_NAME=stack
PORT=18101; URL="http://127.0.0.1:$PORT"; OUT=out/stack; BIN=$OUT/bin; ADMIN=local-admin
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
"$IBC" build bots/random >"$OUT/build-random.log" 2>&1 || { cat "$OUT/build-random.log" >&2; exit 1; }

PIDS=()
trap 'stop_all; echo "[stack] stopped"' EXIT
trap 'exit 130' INT TERM

SITES=(IBC_WEB_DIR=web/dist)
[ -d viewer/dist ] && SITES+=(IBC_VIEWER_DIR=viewer/dist)
start_coordinator "$BIN" IBC_ADMIN_EMAILS=admin@example.test IBC_REGISTRATION_TOKEN=local-untrusted \
  IBC_TRUSTED_REGISTRATION_TOKEN=local-trusted IBC_RANKED_INTERVAL_SECS=30 "${SITES[@]}"
load_patch "$IBC"
TEAM="$(api POST /v1/admin/teams -H 'Content-Type: application/json' -d '{"name":"random-ref"}')"
curl -fsS -X POST -H "Authorization: Bearer $(str token "$TEAM")" --data-binary @bots/random/.ibc/bot.wasm \
  "$URL/v1/submissions?language=rust&live=true" >/dev/null
BOTS=(random)
seed_people

start_workers "$BIN" "$IBC" local-trusted 1

echo
echo "[stack] ready: open $URL/   sign in with password $PEOPLE_PASSWORD as admin@example.test (organiser),"
echo "[stack]   captain@example.test (owns Quorum), mate@example.test (in Quorum) or solo@example.test (no team)"
echo "[stack] logs in $OUT/; Ctrl+C to stop"
wait

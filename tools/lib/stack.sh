# Shared by tools/devstack.sh, tools/webstack.sh and tools/webstack_full.sh: a local coordinator with
# workers, playing Duel without maps, with every reference bot in bots/ as a team. Source it from the repo
# root after setting URL (the coordinator), ADMIN (its admin token) and OUT (the stack's output directory).
# Needs bash, curl and, for Rust bots, the wasm32-wasip1 target. No jq: the JSON is read with grep and sed.

# `.exe` under Git Bash, MSYS and Cygwin; nothing elsewhere.
EXE=""
case "$(uname -s)" in MINGW* | MSYS* | CYGWIN*) EXE=".exe" ;; esac

stack_log() { printf '[%s] %s\n' "${STACK_NAME:-stack}" "$*" >&2; }

# --- JSON without jq ---
# The first string value of KEY in JSON (empty if none).
str() { grep -o "\"$1\":\"[^\"]*\"" <<<"$2" | head -n1 | cut -d'"' -f4 || true; }
# The last string value of KEY: the top-level one when KEY sorts after every key holding nested objects
# (the coordinator writes keys in sorted order).
last_str() { grep -o "\"$1\":\"[^\"]*\"" <<<"$2" | tail -n1 | cut -d'"' -f4 || true; }
num() { sed -n "s/.*\"$1\":\(-\{0,1\}[0-9][0-9.]*\).*/\1/p" <<<"$2" | head -n1; }

# METHOD PATH [curl args...]: as the organisers.
api() {
  local method="$1" path="$2"
  shift 2
  curl -fsS -X "$method" -H "Authorization: Bearer $ADMIN" "$@" "$URL$path"
}

# Build the binaries with cargo (PROFILE debug or release) and copy them into DIR: run copies, so a later
# build sharing CARGO_TARGET_DIR cannot replace a running binary.
build_binaries() {
  local profile="$1" dir="$2" flag="" target="${CARGO_TARGET_DIR:-target}"
  [ "$profile" = release ] && flag="--release"
  stack_log "building ibc, ibc-worker and ibc-coordinator ($profile)"
  cargo build -q $flag -p ibc-cli -p ibc-worker -p ibc-server
  mkdir -p "$dir"
  cp "$target/$profile/ibc$EXE" "$target/$profile/ibc-worker$EXE" "$target/$profile/ibc-coordinator$EXE" "$dir/"
}

# Build the replay viewer (with the engine for the browser) when the checkout has one, and the web front
# end. Each lands in its own dist/, which the coordinator serves.
build_sites() {
  local target="${CARGO_TARGET_DIR:-target}"
  if [ -f viewer/package.json ]; then
    stack_log "building the engine wasm and the viewer"
    cargo build -q -p ibc-engine-wasm --release --target wasm32-unknown-unknown
    local wasm
    wasm="$(cd "$target/wasm32-unknown-unknown/release" && pwd)/ibc_engine_wasm.wasm"
    (cd viewer && npm ci --silent && IBC_ENGINE_WASM="$wasm" npm run -s build >/dev/null)
  else
    stack_log "no viewer/package.json: the stack serves no viewer"
  fi
  stack_log "building the web front end"
  (cd web && npm ci --silent && npm run -s build >/dev/null)
}

# Stop unless nothing answers on URL. Call it before wiping OUT: a stack still running there (another
# terminal, or one that did not stop) would otherwise lose its files, and the new coordinator, unable to
# bind, would leave this script seeding the old one.
require_free_port() {
  curl -fsS -m 2 "$URL/healthz" >/dev/null 2>&1 || return 0
  stack_log "something already answers on $URL: an earlier stack still running? Stop it (Ctrl+C in its"
  stack_log "terminal, or: kill \$(lsof -t -iTCP:${URL##*:} -sTCP:LISTEN)) and start again"
  exit 1
}

# Start the coordinator in the background, mapless, with OUT/data as its data directory and the extra
# environment given as NAME=VALUE arguments; wait until it answers. Appends its pid to PIDS.
start_coordinator() {
  local bin="$1" pid
  shift
  env IBC_DATA="$OUT/data" IBC_LISTEN="${URL#http://}" IBC_ADMIN_TOKEN="$ADMIN" IBC_SCENARIOS=none "$@" \
    "$bin/ibc-coordinator$EXE" >"$OUT/coordinator.log" 2>&1 &
  pid=$!
  PIDS+=("$pid")
  for _ in $(seq 100); do
    # The coordinator answering must be ours: one that exited (a port taken since require_free_port, say)
    # is a failure even if something else answers on URL.
    kill -0 "$pid" 2>/dev/null || { cat "$OUT/coordinator.log" >&2; return 1; }
    curl -fsS "$URL/healthz" >/dev/null 2>&1 && return 0
    sleep 0.2
  done
  curl -fsS "$URL/healthz" >/dev/null || { cat "$OUT/coordinator.log" >&2; return 1; }
}

# Register the patch of this ibc with the coordinator.
load_patch() {
  local ibc="$1" version
  version="$("$ibc" version --json)"
  api POST /v1/admin/patch -H 'Content-Type: application/json' \
    -d "{\"engine\":\"$(str engine "$version")\",\"ruleset_hash\":\"$(str ruleset_hash "$version")\",\"wasmtime\":\"$(str wasmtime "$version")\"}" \
    >/dev/null
  stack_log "patch $(str engine "$version")/$(str ruleset_hash "$version"), no maps"
}

# The language `ibc build` would build bots/NAME as (rust, cpp or python), or nothing if it is none of them.
bot_language() {
  if [ -f "bots/$1/Cargo.toml" ]; then
    echo rust
  elif compgen -G "bots/$1/src/*.cpp" >/dev/null; then
    echo cpp
  elif [ -f "bots/$1/src/main.py" ]; then
    echo python
  fi
}

# Build every reference bot in bots/ with IBC and set BOTS to the names of those built. A Rust bot that fails
# to build stops the stack; a bot in another language is skipped when it does not build (`ibc build`
# installs a missing compiler itself, so this means the download or the bot failed), and so is a directory
# `ibc build` cannot build at all.
build_bots() {
  local ibc="$1" dir name lang
  BOTS=()
  for dir in bots/*/; do
    name="$(basename "$dir")"
    lang="$(bot_language "$name")"
    if [ -z "$lang" ]; then
      stack_log "skipping bots/$name: not a bot ibc can build"
      continue
    fi
    if "$ibc" build "bots/$name" >"$OUT/build-$name.log" 2>&1; then
      BOTS+=("$name")
    elif [ "$lang" = rust ]; then
      cat "$OUT/build-$name.log" >&2
      return 1
    else
      stack_log "skipping bots/$name: ibc build failed (see $OUT/build-$name.log; is the $lang toolchain installed?)"
    fi
  done
  [ "${#BOTS[@]}" -ge 2 ] || { stack_log "fewer than two bots built"; return 1; }
}

# Make each bot of BOTS a team named after it with a live submission. Sets TEAM_IDS and TEAM_TOKENS (same
# order as BOTS).
seed_teams() {
  local bot team lang
  TEAM_IDS=()
  TEAM_TOKENS=()
  for bot in "${BOTS[@]}"; do
    team="$(api POST /v1/admin/teams -H 'Content-Type: application/json' -d "{\"name\":\"$bot\"}")"
    TEAM_IDS+=("$(str team_id "$team")")
    TEAM_TOKENS+=("$(str token "$team")")
    lang="$(bot_language "$bot")"
    curl -fsS -X POST -H "Authorization: Bearer $(str token "$team")" --data-binary "@bots/$bot/.ibc/bot.wasm" \
      "$URL/v1/submissions?language=$lang&live=true" >/dev/null
  done
  stack_log "${#BOTS[@]} teams with live submissions: ${BOTS[*]}"
}

# The password of every account seed_people makes.
PEOPLE_PASSWORD=local-dev-pass

# EMAIL "DISPLAY NAME": register an account with PEOPLE_PASSWORD and print its session token.
register_person() {
  local reply
  reply="$(curl -fsS -X POST -H 'Content-Type: application/json' -H 'X-IBC-CSRF: 1' \
    -d "{\"email\":\"$1\",\"password\":\"$PEOPLE_PASSWORD\",\"display_name\":\"$2\"}" "$URL/v1/auth/register")"
  str session_token "$reply"
}

# Accounts for trying the website as each kind of person: an organiser (admin@example.test, which the stack
# lists in IBC_ADMIN_EMAILS), the captain of team "Quorum" with the first Rust bot of BOTS as its live
# submission, a teammate in Quorum, and someone with no team. All use PEOPLE_PASSWORD.
seed_people() {
  local bot="" b captain mate team code
  for b in "${BOTS[@]}"; do
    if [ "$(bot_language "$b")" = rust ]; then bot="$b"; break; fi
  done
  [ -n "$bot" ] || { stack_log "seed_people: no Rust bot in BOTS"; return 1; }
  register_person admin@example.test "Ada Organiser" >/dev/null
  captain="$(register_person captain@example.test "Cass Captain")"
  mate="$(register_person mate@example.test "Mo Teammate")"
  register_person solo@example.test "Sol Newcomer" >/dev/null
  team="$(curl -fsS -X POST -H "Authorization: Bearer $captain" -H 'Content-Type: application/json' \
    -d '{"name":"Quorum"}' "$URL/v1/teams")"
  code="$(str join_code "$team")"
  curl -fsS -X POST -H "Authorization: Bearer $captain" --data-binary "@bots/$bot/.ibc/bot.wasm" \
    "$URL/v1/submissions?language=rust&live=true&note=first+upload" >/dev/null
  curl -fsS -X POST -H "Authorization: Bearer $mate" -H 'Content-Type: application/json' \
    -d "{\"join_code\":\"$code\"}" "$URL/v1/teams/join" >/dev/null
  stack_log "accounts (password $PEOPLE_PASSWORD): admin@example.test (organiser), captain@example.test" \
    "(owner of Quorum, live bot $bot), mate@example.test (in Quorum), solo@example.test (no team)"
}

# Start N workers on the trusted registration token TOKEN, two matches each, logging to OUT/worker-*.log.
# Appends their pids to PIDS.
start_workers() {
  local bin="$1" ibc="$2" token="$3" n="$4" i
  for i in $(seq "$n"); do
    "$bin/ibc-worker$EXE" --coordinator "$URL" --registration-token "$token" --name "${STACK_NAME:-stack}-$i" \
      --runner "$ibc" --cache "$OUT/worker-$i" --concurrency 2 --poll-ms 1000 \
      >"$OUT/worker-$i.log" 2>&1 &
    PIDS+=($!)
  done
}

# Stop every process in PIDS. Windows: kill the whole tree (workers keep `ibc run-batch` children);
# elsewhere SIGTERM, which drains.
stop_all() {
  local pid
  for pid in "${PIDS[@]}"; do
    if [ -r "/proc/$pid/winpid" ] && command -v taskkill >/dev/null 2>&1; then
      taskkill //T //F //PID "$(cat "/proc/$pid/winpid")" >/dev/null 2>&1 || true
    else
      kill "$pid" 2>/dev/null || true
    fi
  done
  wait 2>/dev/null || true
}

print_ladder() {
  printf '\n%-5s %-12s %7s %-11s %6s %5s %7s %6s\n' rank team rating tier games wins losses draws
  curl -fsS "$URL/v1/ladder" | tr '{' '\n' | { grep '"rank"' || true; } | while IFS= read -r row; do
    local name rating tier
    name="$(str team_name "$row")"
    rating="$(num rating "$row")"
    tier="$(str tier "$row")"
    # A provisional team is still placing its live submission: a rating but no tier yet.
    grep -q '"provisional":true' <<<"$row" && tier="Provisional"
    printf '%-5s %-12s %7s %-11s %6s %5s %7s %6s\n' "$(num rank "$row")" "$name" "${rating:--}" "${tier:--}" \
      "$(num games "$row")" "$(num wins "$row")" "$(num losses "$row")" "$(num draws "$row")"
  done
}

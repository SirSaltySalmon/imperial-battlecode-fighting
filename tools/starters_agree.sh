#!/usr/bin/env bash
# Proof that bots/rust-starter, bots/cpp-starter and bots/py-starter are one bot: builds the three, plays
# each against the same opponents over the same seeds from both sides, and checks that every match is the
# same in all three languages, turn for turn: the actions both robots chose on every turn. The bots take the
# same random numbers from the host in the same order, so one bot written three times plays one match.
#
#   tools/starters_agree.sh [--seeds N] [--opponents a,b,c]
#
#   --seeds N        seeds 1 to N (default 10)
#   --opponents ...  reference bots in bots/ to play (default idle,random,bulwark,cortex)
#   IBC              the ibc binary to use (default: `ibc` on PATH)
#
# Needs bash, the wasm32-wasip1 Rust target and wasi-sdk (`ibc toolchain install`). Matches go to
# out/starters/. Prints the first turn where a language differs from Rust and exits 1 if any match does.
set -euo pipefail
cd "$(dirname "$0")/.."

IBC="${IBC:-ibc}"
SEEDS=10
OPPONENTS=idle,random,bulwark,cortex
while [ $# -gt 0 ]; do
  case "$1" in
    --seeds) SEEDS="$2"; shift 2 ;;
    --opponents) OPPONENTS="$2"; shift 2 ;;
    *) echo "unknown argument: $1" >&2; exit 2 ;;
  esac
done
IFS=, read -r -a OPPONENTS <<<"$OPPONENTS"
STARTERS=(rust-starter cpp-starter py-starter)
OUT=out/starters
rm -rf "$OUT"
mkdir -p "$OUT"

for bot in "${STARTERS[@]}" "${OPPONENTS[@]}"; do
  "$IBC" build "bots/$bot" >"$OUT/build-$bot.log" 2>&1 || { cat "$OUT/build-$bot.log"; exit 1; }
done

# One line per turn, "turn: <robot a's action> <robot b's action>", from the report of a replay.
actions() {
  "$IBC" report --json "$1" | { grep -o '"actions":\["[a-z_]*","[a-z_]*"\]' || true; } |
    sed 's/"actions":\["\([a-z_]*\)","\([a-z_]*\)"\]/\1 \2/' | awk '{ print NR - 1 ": " $0 }'
}

matches=0
differ=0
for opponent in "${OPPONENTS[@]}"; do
  for seed in $(seq 1 "$SEEDS"); do
    for side in a b; do
      for bot in "${STARTERS[@]}"; do
        dir="$OUT/$opponent-$seed-$side-$bot"
        if [ "$side" = a ]; then pair=("bots/$bot" "bots/$opponent"); else pair=("bots/$opponent" "bots/$bot"); fi
        "$IBC" run "${pair[@]}" --seed "$seed" -o "$dir" >"$dir.log" 2>&1 || { cat "$dir.log"; exit 1; }
        actions "$dir/replay.ibcr" >"$dir.actions"
        [ -s "$dir.actions" ] || { echo "no turns read from $dir/replay.ibcr" >&2; exit 1; }
      done
      matches=$((matches + 1))
      rust="$OUT/$opponent-$seed-$side-rust-starter.actions"
      for bot in cpp-starter py-starter; do
        other="$OUT/$opponent-$seed-$side-$bot.actions"
        first=$(diff "$rust" "$other" | grep -m1 '^[<>]' || true)
        if [ -n "$first" ]; then
          differ=$((differ + 1))
          turn=$(echo "$first" | sed 's/^[<>] \([0-9]*\):.*/\1/')
          echo "DIFFER $bot vs rust-starter, against $opponent, seed $seed, starter on side $side:" \
            "turn $turn: rust [$(grep -m1 "^$turn: " "$rust" || echo 'no turn')]," \
            "$bot [$(grep -m1 "^$turn: " "$other" || echo 'no turn')]"
        fi
      done
    done
  done
done

echo "$matches matches per language (${#OPPONENTS[@]} opponents, seeds 1-$SEEDS, both sides);" \
  "$differ comparisons with Rust differ"
[ "$differ" -eq 0 ]

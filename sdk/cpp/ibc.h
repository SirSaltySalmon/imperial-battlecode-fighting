// ibc.h: the C++ bot SDK for Duel. Header-only, C++20, built for wasm32-wasip1 by `ibc build`, with or
// without exceptions.
//
//   #include "ibc.h"
//   struct Mine {
//       ibc::Action turn(const ibc::State& state) {
//           return state.in_range() ? ibc::Action::Attack : ibc::Action::Forward;
//       }
//   };
//   IBC_BOT(Mine)
//
// A bot is a default-constructible type with `ibc::Action turn(const ibc::State&)`. IBC_BOT makes one
// instance per match and calls `turn` once per turn, also while the robot is rebooting (the action it
// returns is then ignored). It is the C++ twin of the Rust SDK (sdk/rust/src/lib.rs): the same calls, with
// free functions where Rust has methods on `Action`.
#pragma once

#include <charconv>
#include <cstddef>
#include <cstdint>
#include <optional>
#include <string_view>
#include <type_traits>

namespace ibc {

// ==== ABI mirror ====
// Everything from here to "end of ABI mirror" copies game/abi/src/lib.rs, the source of truth: the same
// constants with the same values, the same records with the same fields in the same order. A test in
// game/cli (cpp_sdk_tests.rs) parses this block and fails if it drifts. docs/ABI.md explains it all.

inline constexpr uint32_t ABI_VERSION = 1;
inline constexpr std::string_view IMPORT_MODULE = "ibc";

// ---- return codes ----
inline constexpr int32_t OK = 0;
inline constexpr int32_t ERR_BAD_ARG = -1;     // an unknown action, or a turn that has not been played
inline constexpr int32_t ERR_BAD_PTR = -2;     // a pointer and length outside the bot's memory
inline constexpr int32_t ERR_NOT_ALLOWED = -3; // rebooting, match over, or too many act calls this turn

// ---- actions ----
inline constexpr int32_t A_IDLE = 0;
inline constexpr int32_t A_ATTACK = 1;
inline constexpr int32_t A_BLOCK = 2;
inline constexpr int32_t A_FEINT = 3;
inline constexpr int32_t A_CHARGED_ATTACK = 4;
inline constexpr int32_t A_CHARGED_FEINT = 5;
inline constexpr int32_t A_FORWARD = 6;
inline constexpr int32_t A_BACK = 7;
inline constexpr size_t ACTION_COUNT = 8;
// Most act calls a robot may make in one turn; later ones return ERR_NOT_ALLOWED.
inline constexpr int32_t MAX_ACTS_PER_TURN = 4;

// Lower-case names of the actions, by id.
inline constexpr std::string_view ACTION_NAMES[ACTION_COUNT] = {
    "idle",
    "attack",
    "block",
    "feint",
    "charged_attack",
    "charged_feint",
    "forward",
    "back",
};

// ---- outcome flags: what happened to one robot in one turn, as a bit set ----
inline constexpr int32_t O_REBOOTING = 1 << 0;      // the turn was lost to a reboot
inline constexpr int32_t O_UNAFFORDABLE = 1 << 1;   // the action cost more energy than it had: it idled
inline constexpr int32_t O_MOVED = 1 << 2;          // it moved one tile by its own action
inline constexpr int32_t O_MOVE_BLOCKED = 1 << 3;   // it tried to move and could not
inline constexpr int32_t O_LANDED = 1 << 4;         // its attack or feint did damage
inline constexpr int32_t O_HIT = 1 << 5;            // it took damage
inline constexpr int32_t O_BLOCKED = 1 << 6;        // its block stopped an attack, and gained energy
inline constexpr int32_t O_WAS_BLOCKED = 1 << 7;    // its attack was stopped by a block
inline constexpr int32_t O_WHIFFED = 1 << 8;        // its attack or feint did nothing
inline constexpr int32_t O_BLOCK_FAILED = 1 << 9;   // its block met no attack and cost energy
inline constexpr int32_t O_KNOCKED_BACK = 1 << 10;  // it was pushed back one tile by a hit
inline constexpr int32_t O_REBOOT_START = 1 << 11;  // its energy reached 0: it reboots for the next turns
inline constexpr int32_t O_KO = 1 << 12;            // its HP reached 0
inline constexpr int32_t O_ADVANCED = 1 << 13;      // its strike landed: it followed the robot it pushed
inline constexpr size_t OUTCOME_COUNT = 14;

// Lower-case names of the outcome flags, by bit.
inline constexpr std::string_view OUTCOME_NAMES[OUTCOME_COUNT] = {
    "rebooting",
    "unaffordable",
    "moved",
    "move_blocked",
    "landed",
    "hit",
    "blocked",
    "was_blocked",
    "whiffed",
    "block_failed",
    "knocked_back",
    "reboot_start",
    "ko",
    "advanced",
};

// ---- fuel prices ----
inline constexpr uint64_t FUEL_STATE = 200;
inline constexpr uint64_t FUEL_HISTORY = 200;
inline constexpr uint64_t FUEL_RULES = 200;
inline constexpr uint64_t FUEL_ACT = 100;
inline constexpr uint64_t FUEL_IOV = 100;   // per iovec of a WASI fd_write
inline constexpr uint64_t FUEL_RANDOM = 50; // per 8 bytes of a WASI random_get

// ---- records: int32 only, written by the host as they are laid out here ----

// One robot, as both bots see it.
struct RobotInfo {
    int32_t pos;          // tile, 0 at the left wall
    int32_t hp;
    int32_t energy;
    int32_t reboot;       // turns of reboot left, the coming one included; 0: the robot acts this turn
    int32_t last_action;  // the action it chose last turn (A_*), -1 before the first turn
    int32_t last_outcome; // what happened to it last turn (O_* flags)
};
static_assert(sizeof(RobotInfo) == 24);

// Every number of the game, as rules/duel.toml sets it. Costs and damage are indexed by action id.
struct Rules {
    int32_t arena_width;     // tiles of the arena
    int32_t start_gap;       // free tiles between the robots at the start
    int32_t max_hp;
    int32_t max_energy;
    int32_t energy_regen;    // energy a robot that is not rebooting regains at the end of every turn
    int32_t max_turns;       // the match ends after this many turns
    int32_t reboot_turns;    // turns a robot loses when its energy reaches 0
    int32_t reboot_energy;   // energy a robot has when its reboot ends
    int32_t block_fail_cost; // energy a block costs when it stops no attack
    int32_t cost[ACTION_COUNT];
    int32_t damage[ACTION_COUNT];
    int32_t block_gain;      // energy a block gains when it stops an attack
    // Energy the opponent loses when the action succeeds: a strike that lands, a block that stops an attack.
    int32_t drain[ACTION_COUNT];
};
static_assert(sizeof(Rules) == 136);

// The match as the calling robot sees it at the start of a turn. Nothing is hidden.
struct State {
    int32_t turn; // the turn being played, from 0; also the number of finished turns `history` can read
    int32_t side; // 0: you started on the left (forward is +1); 1: on the right (forward is -1)
    RobotInfo me;
    RobotInfo opponent;

    // Tiles to the opponent: 1 when adjacent, which is attack range.
    int32_t distance() const {
        int32_t d = me.pos - opponent.pos;
        return d < 0 ? -d : d;
    }
    // Whether an attack or feint this turn can reach, if neither robot moves.
    bool in_range() const { return distance() == 1; }
    // Free tiles between you and your own wall. 0: a hit will not knock you back.
    int32_t room_behind(const Rules& r) const { return side == 0 ? me.pos : r.arena_width - 1 - me.pos; }
    // Free tiles between the opponent and its wall.
    int32_t opponent_room_behind(const Rules& r) const {
        return side == 0 ? r.arena_width - 1 - opponent.pos : opponent.pos;
    }
};
static_assert(sizeof(State) == 56);

// One finished turn, as the calling robot sees it.
struct TurnRecord {
    int32_t turn;
    int32_t my_action;       // what each robot chose (A_*); a rebooting or unaffordable turn keeps the
    int32_t opponent_action; // choice, and the outcome says it did not happen
    int32_t my_outcome;      // O_* flags
    int32_t opponent_outcome;
    int32_t my_damage;       // damage each robot took
    int32_t opponent_damage;
    int32_t my_pos;          // tiles after the turn
    int32_t opponent_pos;
};
static_assert(sizeof(TurnRecord) == 36);

// ==== end of ABI mirror ====

// What a robot can do in a turn. docs/RULES.md says what beats what.
enum class Action : int32_t {
    Idle = A_IDLE,                    // do nothing; free
    Attack = A_ATTACK,                // hits anything in range except a block
    Block = A_BLOCK,                  // stops an attack and gains energy; costs energy if no attack comes
    Feint = A_FEINT,                  // hits only a block
    ChargedAttack = A_CHARGED_ATTACK, // costs more, hits harder; against a plain attack, holds its ground
    ChargedFeint = A_CHARGED_FEINT,   // costs more, hits harder, beats a plain feint
    Forward = A_FORWARD,              // one tile toward the opponent
    Back = A_BACK,                    // one tile toward your own wall
};

// Every action, in id order.
inline constexpr Action ALL_ACTIONS[ACTION_COUNT] = {
    Action::Idle,          Action::Attack,       Action::Block,   Action::Feint,
    Action::ChargedAttack, Action::ChargedFeint, Action::Forward, Action::Back,
};

// The ABI id (A_*) of an action, as records give it.
constexpr int32_t id(Action a) { return static_cast<int32_t>(a); }

// The action with this ABI id; empty for -1 ("no turn yet") or an id this SDK does not know.
constexpr std::optional<Action> action_from_id(int32_t value) {
    if (value < 0 || static_cast<size_t>(value) >= ACTION_COUNT) return std::nullopt;
    return ALL_ACTIONS[value];
}

// "idle", "attack", ...
constexpr std::string_view name(Action a) { return ACTION_NAMES[id(a)]; }

// Energy this action costs when chosen.
constexpr int32_t cost(Action a, const Rules& rules) { return rules.cost[id(a)]; }

// Damage this action does when it lands (0 for actions that never do damage).
constexpr int32_t damage(Action a, const Rules& rules) { return rules.damage[id(a)]; }

// Whether an outcome (O_* bit set) has a flag: `ibc::has(record.my_outcome, ibc::O_HIT)`.
constexpr bool has(int32_t outcome, int32_t flag) { return (outcome & flag) != 0; }

// ---- raw host calls ----
namespace sys {
#define IBC_IMPORT(name) __attribute__((import_module("ibc"), import_name(#name)))
extern "C" {
IBC_IMPORT(end_turn) void ibc_sys_end_turn();
IBC_IMPORT(fuel_remaining) int64_t ibc_sys_fuel_remaining();
IBC_IMPORT(state) int32_t ibc_sys_state(void* out, uint32_t cap);
IBC_IMPORT(history) int32_t ibc_sys_history(int32_t turn, void* out, uint32_t cap);
IBC_IMPORT(rules) int32_t ibc_sys_rules(void* out, uint32_t cap);
IBC_IMPORT(act) int32_t ibc_sys_act(int32_t action);
IBC_IMPORT(log) int32_t ibc_sys_log(const char* ptr, uint32_t len);
__attribute__((import_module("wasi_snapshot_preview1"), import_name("random_get")))
int32_t ibc_sys_random_get(void* buf, uint32_t len);
}
#undef IBC_IMPORT
} // namespace sys

// The match as your robot sees it now.
inline State state() {
    State s{};
    sys::ibc_sys_state(&s, static_cast<uint32_t>(sizeof s));
    return s;
}

// The numbers of the game. They do not change during a match: read them once, in your bot's constructor.
inline Rules rules() {
    Rules r{};
    sys::ibc_sys_rules(&r, static_cast<uint32_t>(sizeof r));
    return r;
}

// What happened in a finished turn (0 .. state.turn - 1); empty for a turn not yet played.
inline std::optional<TurnRecord> history(int32_t turn) {
    TurnRecord t{};
    if (sys::ibc_sys_history(turn, &t, static_cast<uint32_t>(sizeof t)) < 0) return std::nullopt;
    return t;
}

// The turn before this one; empty on the first turn.
inline std::optional<TurnRecord> last_turn() { return history(state().turn - 1); }

// Choose this turn's action. IBC_BOT calls this with what `turn` returns; the last call of a turn counts.
// Returns OK or an ERR_* code (ERR_NOT_ALLOWED while rebooting).
inline int32_t act(Action a) { return sys::ibc_sys_act(id(a)); }

// Finish this turn. IBC_BOT calls it for you.
inline void end_turn() { sys::ibc_sys_end_turn(); }

// Fuel left in this turn's budget.
inline int64_t fuel_remaining() { return sys::ibc_sys_fuel_remaining(); }

// A random number. The stream is seeded from the match seed and your side, so a match replays exactly, and
// a different seed gives different numbers.
inline uint32_t random() {
    uint8_t b[8] = {};
    sys::ibc_sys_random_get(b, sizeof b);
    uint64_t v = 0;
    for (int i = 7; i >= 0; --i) v = (v << 8) | b[i];
    return static_cast<uint32_t>(v >> 32);
}

// A random number in 0 .. n-1 (0 if n is 0).
inline uint32_t random_below(uint32_t n) { return static_cast<uint32_t>((uint64_t{random()} * n) >> 32); }

namespace detail {
// One log line being put together, without iostream or printf (both are large in wasm).
struct Line {
    char buf[512];
    size_t len = 0;

    void put(std::string_view s) {
        size_t n = s.size() < sizeof buf - len ? s.size() : sizeof buf - len;
        for (size_t i = 0; i < n; ++i) buf[len + i] = s[i];
        len += n;
    }
    template <class T> void put(const T& v) {
        if constexpr (std::is_same_v<T, bool>) {
            put(std::string_view(v ? "true" : "false"));
        } else if constexpr (std::is_same_v<T, char>) {
            put(std::string_view(&v, 1));
        } else if constexpr (std::is_same_v<T, Action>) {
            put(name(v));
        } else if constexpr (std::is_enum_v<T>) {
            put(static_cast<std::underlying_type_t<T>>(v));
        } else if constexpr (std::is_integral_v<T>) {
            char digits[24];
            char* end = digits + sizeof digits;
            auto r = std::is_signed_v<T> ? std::to_chars(digits, end, static_cast<int64_t>(v))
                                         : std::to_chars(digits, end, static_cast<uint64_t>(v));
            put(std::string_view(digits, static_cast<size_t>(r.ptr - digits)));
        } else if constexpr (std::is_convertible_v<const T&, const char*>) {
            const char* s = v;
            put(s ? std::string_view(s) : std::string_view("(null)"));
        } else {
            static_assert(std::is_convertible_v<const T&, std::string_view>,
                          "ibc::log takes strings, integers, bools, chars and actions");
            put(std::string_view(v));
        }
    }
};
} // namespace detail

// Append a line to your robot's log (shown by `ibc run` and in the viewer). The parts are joined as they
// are: `ibc::log("energy ", state.me.energy, " plan ", ibc::Action::Block)`. A line keeps 512 bytes at most.
template <class... Parts> void log(const Parts&... parts) {
    detail::Line line;
    (line.put(parts), ...);
    sys::ibc_sys_log(line.buf, static_cast<uint32_t>(line.len));
}

} // namespace ibc

// Defines main for a bot type: default-constructible, with `ibc::Action turn(const ibc::State&)`.
#define IBC_BOT(T)                           \
    int main() {                             \
        T bot;                               \
        for (;;) {                           \
            ibc::State state = ibc::state(); \
            ibc::act(bot.turn(state));       \
            ibc::end_turn();                 \
        }                                    \
    }

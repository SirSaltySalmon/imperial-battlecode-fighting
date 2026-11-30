// ibc.h: the C++ bot SDK for Duel. Header-only, C++20, built for wasm32-wasip1 by `ibc build`.
//
//   #include "ibc.h"
//   struct Mine {
//       ibc::Action turn(const ibc::State& state) {
//           return state.in_range() ? ibc::Action::Attack : ibc::Action::Forward;
//       }
//   };
//   IBC_BOT(Mine)
//
// The constants and records mirror the ABI crate (game/abi/src/lib.rs), which is the source of truth.
#pragma once

#include <cstdint>
#include <optional>
#include <string_view>

namespace ibc {

inline constexpr int32_t ABI_VERSION = 1;

// ---- return codes ----
inline constexpr int32_t OK = 0;
inline constexpr int32_t ERR_BAD_ARG = -1;
inline constexpr int32_t ERR_BAD_PTR = -2;
inline constexpr int32_t ERR_NOT_ALLOWED = -3;

// ---- actions ----
inline constexpr int32_t ACTION_COUNT = 8;
enum class Action : int32_t {
    Idle = 0,          // do nothing; free
    Attack = 1,        // hits anything in range except a block
    Block = 2,         // stops an attack for free; costs energy if no attack comes
    Feint = 3,         // hits only a block
    ChargedAttack = 4, // costs more, hits harder, beats a plain attack
    ChargedFeint = 5,  // costs more, hits harder, beats a plain feint
    Forward = 6,       // one tile toward the opponent
    Back = 7,          // one tile toward your own wall
};

// ---- outcome flags: what happened to one robot in one turn ----
inline constexpr int32_t O_REBOOTING = 1 << 0;
inline constexpr int32_t O_UNAFFORDABLE = 1 << 1;
inline constexpr int32_t O_MOVED = 1 << 2;
inline constexpr int32_t O_MOVE_BLOCKED = 1 << 3;
inline constexpr int32_t O_LANDED = 1 << 4;
inline constexpr int32_t O_HIT = 1 << 5;
inline constexpr int32_t O_BLOCKED = 1 << 6;
inline constexpr int32_t O_WAS_BLOCKED = 1 << 7;
inline constexpr int32_t O_WHIFFED = 1 << 8;
inline constexpr int32_t O_BLOCK_FAILED = 1 << 9;
inline constexpr int32_t O_KNOCKED_BACK = 1 << 10;
inline constexpr int32_t O_REBOOT_START = 1 << 11;
inline constexpr int32_t O_KO = 1 << 12;

// ---- records (int32 only, as the host writes them) ----
struct Rules {
    int32_t arena_width;
    int32_t start_gap;
    int32_t max_hp;
    int32_t max_energy;
    int32_t energy_regen;
    int32_t max_turns;
    int32_t reboot_turns;
    int32_t reboot_energy;
    int32_t block_fail_cost;
    int32_t cost[ACTION_COUNT];
    int32_t damage[ACTION_COUNT];

    int32_t cost_of(Action a) const { return cost[static_cast<int32_t>(a)]; }
    int32_t damage_of(Action a) const { return damage[static_cast<int32_t>(a)]; }
};

struct RobotInfo {
    int32_t pos;          // tile, 0 at the left wall
    int32_t hp;
    int32_t energy;
    int32_t reboot;       // turns of reboot left; 0: the robot acts this turn
    int32_t last_action;  // Action id it chose last turn, -1 before the first turn
    int32_t last_outcome; // O_* flags of last turn
};

struct State {
    int32_t turn; // the turn being played, from 0
    int32_t side; // 0: you started on the left, 1: on the right
    RobotInfo me;
    RobotInfo opponent;

    // Tiles to the opponent: 1 when adjacent, which is attack range.
    int32_t distance() const {
        int32_t d = me.pos - opponent.pos;
        return d < 0 ? -d : d;
    }
    bool in_range() const { return distance() == 1; }
    // Free tiles between you and your own wall. 0: a hit will not knock you back.
    int32_t room_behind(const Rules& r) const { return side == 0 ? me.pos : r.arena_width - 1 - me.pos; }
    int32_t opponent_room_behind(const Rules& r) const {
        return side == 0 ? r.arena_width - 1 - opponent.pos : opponent.pos;
    }
};

struct TurnRecord {
    int32_t turn;
    int32_t my_action;
    int32_t opponent_action;
    int32_t my_outcome;
    int32_t opponent_outcome;
    int32_t my_damage;
    int32_t opponent_damage;
    int32_t my_pos;
    int32_t opponent_pos;
};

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
    sys::ibc_sys_state(&s, sizeof s);
    return s;
}

// The numbers of the game. They do not change during a match.
inline Rules rules() {
    Rules r{};
    sys::ibc_sys_rules(&r, sizeof r);
    return r;
}

// What happened in a finished turn (0 .. state.turn - 1); empty for a turn not yet played.
inline std::optional<TurnRecord> history(int32_t turn) {
    TurnRecord t{};
    if (sys::ibc_sys_history(turn, &t, sizeof t) < 0) return std::nullopt;
    return t;
}

// Choose this turn's action. IBC_BOT calls this with what `turn` returns; the last call of a turn counts.
inline int32_t act(Action a) { return sys::ibc_sys_act(static_cast<int32_t>(a)); }
inline void end_turn() { sys::ibc_sys_end_turn(); }
inline int64_t fuel_remaining() { return sys::ibc_sys_fuel_remaining(); }

// A random number, seeded from the match seed and your side: a match replays exactly.
inline uint32_t random() {
    uint64_t v = 0;
    sys::ibc_sys_random_get(&v, sizeof v);
    return static_cast<uint32_t>(v >> 32);
}
// A random number in 0 .. n-1 (0 if n is 0).
inline uint32_t random_below(uint32_t n) { return static_cast<uint32_t>((uint64_t{random()} * n) >> 32); }

// Append a line to your robot's log (shown by `ibc run` and in the viewer).
inline void log(std::string_view msg) { sys::ibc_sys_log(msg.data(), static_cast<uint32_t>(msg.size())); }

} // namespace ibc

// Defines main for a bot type with `ibc::Action turn(const ibc::State&)`.
#define IBC_BOT(T)                         \
    int main() {                           \
        T bot;                             \
        for (;;) {                         \
            ibc::State state = ibc::state(); \
            ibc::act(bot.turn(state));     \
            ibc::end_turn();               \
        }                                  \
    }

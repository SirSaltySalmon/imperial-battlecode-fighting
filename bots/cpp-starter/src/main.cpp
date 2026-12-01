// Counter: a C++ reference bot for Duel. It keeps count of what the opponent does in close combat and, each
// turn in range, plays the action that does best against that mix (a best response to the observed
// frequencies, the idea behind "fictitious play"). It never spends its energy down to a reboot.
//
// Build and run it from the repo or workspace root, with wasi-sdk from `ibc toolchain install` (a copy made
// by `ibc new` lives in bots/NAME instead):
//
//   ibc build bots/cpp-starter
//   ibc run bots/cpp-starter bots/random --seed 1
//
// `ibc new NAME --lang cpp --template example` makes a copy of it to grow from. docs/RULES.md says what
// beats what; sdk/cpp/README.md (docs/SDK-CPP.md in a workspace) lists everything ibc.h offers.
#include "ibc.h"

using ibc::Action;

// The actions this bot considers when the robots are adjacent.
constexpr Action CLOSE_ACTIONS[] = {Action::Idle,          Action::Attack,       Action::Block,
                                    Action::Feint,         Action::ChargedAttack, Action::ChargedFeint,
                                    Action::Back};

constexpr bool is_strike(Action a) { return a == Action::Attack || a == Action::ChargedAttack; }
constexpr bool is_feint(Action a) { return a == Action::Feint || a == Action::ChargedFeint; }
constexpr bool is_charged(Action a) { return a == Action::ChargedAttack || a == Action::ChargedFeint; }

// Damage dealt and taken when two adjacent robots play `mine` against `theirs` (docs/RULES.md, combat).
struct Exchange {
    int32_t dealt = 0;
    int32_t taken = 0;
};

Exchange exchange(Action mine, Action theirs, const ibc::Rules& rules) {
    int32_t give = ibc::damage(mine, rules), get = ibc::damage(theirs, rules);
    if (mine == Action::Back || theirs == Action::Back) return {}; // out of range after the step
    if (is_strike(mine) && is_strike(theirs)) return {give, get}; // charged or not, both are hit
    if (is_feint(mine) && is_feint(theirs)) {
        if (is_charged(mine) == is_charged(theirs)) return {};
        return is_charged(mine) ? Exchange{give, 0} : Exchange{0, get};
    }
    if (is_strike(mine)) return theirs == Action::Block ? Exchange{} : Exchange{give, 0};
    if (is_strike(theirs)) return mine == Action::Block ? Exchange{} : Exchange{0, get};
    if (is_feint(mine)) return theirs == Action::Block ? Exchange{give, 0} : Exchange{};
    if (is_feint(theirs)) return mine == Action::Block ? Exchange{0, get} : Exchange{};
    return {};
}

struct Counter {
    ibc::Rules rules = ibc::rules();
    // How often the opponent chose each action on turns that started in range. Recent turns weigh more.
    int32_t seen[ibc::ACTION_COUNT] = {};
    // Whether the last turn started in range, so that its record says something about close combat.
    bool was_in_range = false;

    Action turn(const ibc::State& state) {
        if (state.turn == 0) {
            ibc::log("counter: ", rules.arena_width, " tiles, ", rules.max_turns, " turns, side ",
                     state.side);
        }
        learn(state);
        was_in_range = state.in_range();
        if (state.me.reboot > 0) return Action::Idle; // ignored while rebooting
        return state.in_range() ? fight(state) : approach(state);
    }

    // Read the turn that just finished and remember what the opponent chose, if it was close combat.
    void learn(const ibc::State& state) {
        std::optional<ibc::TurnRecord> last = ibc::history(state.turn - 1);
        if (!last || !was_in_range || ibc::has(last->opponent_outcome, ibc::O_REBOOTING)) return;
        std::optional<Action> chosen = ibc::action_from_id(last->opponent_action);
        if (!chosen) return;
        for (int32_t& w : seen) w -= w / 4;
        seen[ibc::id(*chosen)] += 100;
    }

    // Out of range. Stepping in against an attack gets hit (movement comes before combat), so when ahead
    // on HP, or low on energy, wait and let the opponent come. Otherwise close in.
    Action approach(const ibc::State& state) const {
        if (state.opponent.reboot > 0) return Action::Forward;
        bool tired = state.me.energy <= ibc::cost(Action::ChargedAttack, rules);
        bool ahead = state.me.hp > state.opponent.hp;
        if (tired || (ahead && state.distance() == 2)) return Action::Idle;
        return Action::Forward;
    }

    // In range: the safe action with the best expected value against the opponent's observed mix.
    Action fight(const ibc::State& state) const {
        int32_t weight[ibc::ACTION_COUNT];
        for (Action a : ibc::ALL_ACTIONS) weight[ibc::id(a)] = opponent_weight(a, state);
        Action best = Action::Idle;
        int32_t best_value = value(Action::Idle, weight);
        for (Action mine : CLOSE_ACTIONS) {
            if (!safe(mine, state)) continue;
            if (mine == Action::Back && state.room_behind(rules) == 0) continue;
            int32_t v = value(mine, weight);
            if (v > best_value) {
                best = mine;
                best_value = v;
            }
        }
        return best;
    }

    // How likely the opponent is to play `a` now: what it did before, plus a little of everything, and
    // nothing it cannot pay for. A rebooting opponent does nothing.
    int32_t opponent_weight(Action a, const ibc::State& state) const {
        if (state.opponent.reboot > 0) return a == Action::Idle ? 1 : 0;
        if (ibc::cost(a, rules) > state.opponent.energy) return 0;
        if (a == Action::Back && state.opponent_room_behind(rules) == 0) return 0;
        return seen[ibc::id(a)] + 20;
    }

    // Expected HP swing of `mine` against the weighted mix, less the energy it spends (3 energy ~ 1 HP). A
    // block that stops an attack gains energy, so it spends a negative amount.
    int32_t value(Action mine, const int32_t (&weight)[ibc::ACTION_COUNT]) const {
        int32_t total = 0, sum = 0;
        for (Action theirs : ibc::ALL_ACTIONS) {
            int32_t w = weight[ibc::id(theirs)];
            Exchange e = exchange(mine, theirs, rules);
            int32_t spent = mine == Action::Block
                                ? (is_strike(theirs) ? -rules.block_gain : rules.block_fail_cost)
                                : ibc::cost(mine, rules);
            total += w * (3 * (e.dealt - e.taken) - spent);
            sum += w;
        }
        return sum == 0 ? 0 : total / sum;
    }

    // Whether the action leaves energy above 0 even in the worst case (a block that stops nothing).
    bool safe(Action a, const ibc::State& state) const {
        int32_t worst = a == Action::Block ? rules.block_fail_cost : ibc::cost(a, rules);
        return worst < state.me.energy;
    }
};

IBC_BOT(Counter)

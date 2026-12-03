// The starter bot. It walks into range, counts what the opponent does there, and plays the action that
// beats its favourite, with some randomness so that it cannot be read in turn. It never lets its energy
// reach 0, which would start a reboot. It is a starting point, not a strong bot: change anything.
//
// The same bot is written in Rust, C++ and Python, line for line (rust-starter, cpp-starter, py-starter).
//
//   ibc build bots/cpp-starter                           # compile it
//   ibc run bots/cpp-starter bots/py-starter --seed 1    # play one match and print the result and the logs
//   ibc view                                             # watch the match in the browser
//
// The rules: RULES.md. The SDK: the README in sdk/cpp.
#include <utility>

#include "ibc.h"

using ibc::Action;

// What beats each action the opponent may choose in range (RULES.md, "How a turn plays out").
constexpr std::pair<Action, Action> COUNTER[] = {
    {Action::Attack, Action::Block},        // a block stops an attack and gains energy
    {Action::Block, Action::Feint},         // a feint hits a block
    {Action::Feint, Action::Attack},        // an attack hits a feinter
    {Action::ChargedAttack, Action::Block}, // a block stops a charged attack like any other
    {Action::ChargedFeint, Action::Attack}, // an attack beats a charged feint like any other
};

struct Starter {
    // Start-up. The rules do not change during a match: read them once.
    ibc::Rules rules = ibc::rules();
    // How often the opponent chose each action on a turn that started in range, by action id.
    int32_t seen[ibc::ACTION_COUNT] = {};
    // Whether the robots were in range at the start of the previous turn.
    bool was_in_range = false;
    // The (opponent action, our answer) we play against, empty until the opponent has shown one; kept to
    // log when it changes. Logs cost fuel, so the bot writes few: one line here and one per change.
    std::optional<std::pair<Action, Action>> predicted;

    Starter() {
        ibc::State start = ibc::state();
        ibc::log("starter: turn ", start.turn, ", side ", start.side, ", ", start.distance(),
                 " tiles apart in ", rules.arena_width, ", ", rules.max_turns, " turns; attack costs ",
                 ibc::cost(Action::Attack, rules), ", does ", ibc::damage(Action::Attack, rules),
                 "; fuel left ", ibc::fuel_remaining());
    }

    Action turn(const ibc::State& state) {
        learn(state);
        // A rebooting robot's action is ignored.
        if (state.me.reboot > 0) return Action::Idle;
        // Below the price of a charged attack, rest: 0 energy starts a reboot.
        bool tired = state.me.energy <= ibc::cost(Action::ChargedAttack, rules);
        if (!state.in_range()) return tired ? Action::Idle : Action::Forward;
        if (tired) {
            // Step out of reach, unless the wall is behind us; then block, which gains energy if an
            // attack comes but costs block_fail_cost if none does, or idle.
            if (state.room_behind(rules) > 0) return Action::Back;
            if (state.me.energy > rules.block_fail_cost && ibc::random_below(2) == 0) return Action::Block;
            return Action::Idle;
        }
        // A rebooting opponent cannot block: hit it as hard as we can (not tired, so we can pay for it).
        if (state.opponent.reboot > 0) return Action::ChargedAttack;
        // One attack would knock the opponent out: take the shot.
        if (state.opponent.hp <= ibc::damage(Action::Attack, rules)) return Action::Attack;
        std::optional<std::pair<Action, Action>> best = favourite();
        // Counts only grow: once there is a favourite there always is one, so a change is never to empty.
        if (best != predicted) {
            predicted = best;
            ibc::log("turn ", state.turn, ", hp ", state.me.hp, " to ", state.opponent.hp,
                     ": the opponent favours ", ibc::name(best->first), ", so ", ibc::name(best->second));
        }
        Action choice = best ? best->second : Action::Attack;
        // One turn in four, something else, so the opponent cannot simply counter the counter.
        if (ibc::random_below(4) == 0) {
            constexpr Action OTHERS[] = {Action::Attack, Action::Block, Action::Feint};
            choice = OTHERS[ibc::random_below(3)];
        }
        // An opponent that cannot pay for an attack will not attack: a block would stop nothing.
        if (choice == Action::Block && state.opponent.energy < ibc::cost(Action::Attack, rules)) {
            choice = Action::Attack;
        }
        // Never spend down to 0. A block costs block_fail_cost when it stops nothing.
        int32_t worst = choice == Action::Block ? rules.block_fail_cost : ibc::cost(choice, rules);
        if (worst >= state.me.energy) return Action::Idle;
        return choice;
    }

    // Count the opponent's action in the turn that just finished, if that turn was close combat.
    void learn(const ibc::State& state) {
        // One record a turn, the one just finished (ibc::last_turn() reads the same): re-reading the whole
        // history every turn costs fuel.
        std::optional<ibc::TurnRecord> last = ibc::history(state.turn - 1);
        // A turn the opponent lost to a reboot says nothing about what it likes to do.
        if (last && was_in_range && !ibc::has(last->opponent_outcome, ibc::O_REBOOTING)) {
            if (std::optional<Action> theirs = ibc::action_from_id(last->opponent_action)) {
                seen[ibc::id(*theirs)] += 1;
            }
        }
        was_in_range = state.in_range();
    }

    // The opponent's most frequent in-range action we have an answer to, as (its action, our answer).
    std::optional<std::pair<Action, Action>> favourite() const {
        std::optional<std::pair<Action, Action>> best;
        for (auto [theirs, ours] : COUNTER) {
            if (seen[ibc::id(theirs)] > 0 &&
                (!best || seen[ibc::id(theirs)] > seen[ibc::id(best->first)])) {
                best = std::pair(theirs, ours);
            }
        }
        return best;
    }
};

IBC_BOT(Starter)

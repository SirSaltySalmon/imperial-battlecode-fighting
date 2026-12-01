# A Python bot that learns from history: it counts what the opponent does when the robots are in range
# and plays the action that beats its favourite, with some randomness so it cannot be read in turn.
import ibc

rules = ibc.rules()

# What beats each action the opponent might choose (docs/RULES.md, "Combat").
COUNTER = {
    ibc.ATTACK: ibc.BLOCK,
    ibc.BLOCK: ibc.FEINT,
    ibc.FEINT: ibc.ATTACK,
    ibc.CHARGED_ATTACK: ibc.BLOCK,
    ibc.CHARGED_FEINT: ibc.ATTACK,
}

# How often the opponent chose each action on a turn that started in range, by action id.
seen = [0] * len(ibc.ACTIONS)
# Whether the robots were in range at the start of the previous turn.
was_in_range = False


def learn(state):
    """Fold the last finished turn into `seen`: one history call a turn, not the whole history."""
    last = ibc.history(state.turn - 1)
    if last is not None and was_in_range:
        seen[last.opponent_action] += 1


def favourite():
    """The opponent's most frequent in-range action that some action beats, or None before any is seen."""
    best = None
    for action in COUNTER:
        if seen[action] > 0 and (best is None or seen[action] > seen[best]):
            best = action
    return best


def turn(state):
    global was_in_range
    learn(state)
    was_in_range = state.in_range()
    if state.me.reboot > 0:
        return ibc.IDLE
    if not state.in_range():
        return ibc.FORWARD
    # Low on energy: block, which gains energy when an attack comes, or idle, and let energy come back. A
    # block that stops nothing costs block_fail_cost, and 0 energy starts a reboot, so only block above it.
    if state.me.energy <= rules.cost_of(ibc.CHARGED_ATTACK):
        if state.me.energy > rules.block_fail_cost and ibc.random_below(2) == 0:
            return ibc.BLOCK
        return ibc.IDLE
    predicted = favourite()
    choice = ibc.ATTACK if predicted is None else COUNTER[predicted]
    # One turn in four, something else, so the opponent cannot simply counter the counter.
    if ibc.random_below(4) == 0:
        choice = [ibc.ATTACK, ibc.BLOCK, ibc.FEINT][ibc.random_below(3)]
    # Never spend down to 0.
    if rules.cost_of(choice) >= state.me.energy:
        return ibc.IDLE
    return choice

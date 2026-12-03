# The starter bot. It walks into range, counts what the opponent does there, and plays the action that
# beats its favourite, with some randomness so that it cannot be read in turn. It never lets its energy
# reach 0, which would start a reboot. It is a starting point, not a strong bot: change anything.
#
# The same bot is written in Rust, C++ and Python, line for line (rust-starter, cpp-starter, py-starter).
#
#   ibc build bots/py-starter                           # compile it
#   ibc run bots/py-starter bots/py-starter --seed 1    # play one match and print the result and the logs
#   ibc view                                            # watch the match in the browser
#
# The rules: RULES.md. The SDK: the README in sdk/python.
import ibc

# What beats each action the opponent may choose in range (RULES.md, "How a turn plays out").
COUNTER = [
    (ibc.ATTACK, ibc.BLOCK),  # a block stops an attack and gains energy
    (ibc.BLOCK, ibc.FEINT),  # a feint hits a block
    (ibc.FEINT, ibc.ATTACK),  # an attack hits a feinter
    (ibc.CHARGED_ATTACK, ibc.BLOCK),  # a block stops a charged attack like any other
    (ibc.CHARGED_FEINT, ibc.ATTACK),  # an attack beats a charged feint like any other
]

# Start-up. The rules do not change during a match: read them once.
rules = ibc.rules()
# How often the opponent chose each action on a turn that started in range, by action id.
seen = [0] * len(ibc.ACTIONS)
# Whether the robots were in range at the start of the previous turn.
was_in_range = False
# The (opponent action, our answer) we play against, None until the opponent has shown one; kept to log
# when it changes. Logs cost fuel, so the bot writes few: one line here and one per change.
predicted = None
start = ibc.state()
ibc.log(f"starter: turn {start.turn}, side {start.side}, {start.distance()} tiles apart in "
        + f"{rules.arena_width}, {rules.max_turns} turns; attack costs {rules.cost_of(ibc.ATTACK)}, "
        + f"does {rules.damage_of(ibc.ATTACK)}; fuel left {ibc.fuel_remaining()}")


def turn(state):
    global predicted
    learn(state)
    # A rebooting robot's action is ignored.
    if state.me.reboot > 0:
        return ibc.IDLE
    # Below the price of a charged attack, rest: 0 energy starts a reboot.
    tired = state.me.energy <= rules.cost_of(ibc.CHARGED_ATTACK)
    if not state.in_range():
        return ibc.IDLE if tired else ibc.FORWARD
    if tired:
        # Step out of reach, unless the wall is behind us; then block, which gains energy if an attack
        # comes but costs block_fail_cost if none does, or idle.
        if state.room_behind(rules) > 0:
            return ibc.BACK
        if state.me.energy > rules.block_fail_cost and ibc.random_below(2) == 0:
            return ibc.BLOCK
        return ibc.IDLE
    # A rebooting opponent cannot block: hit it as hard as we can (not tired, so we can pay for it).
    if state.opponent.reboot > 0:
        return ibc.CHARGED_ATTACK
    # One attack would knock the opponent out: take the shot.
    if state.opponent.hp <= rules.damage_of(ibc.ATTACK):
        return ibc.ATTACK
    best = favourite()
    # Counts only grow: once there is a favourite there always is one, so a change is never to None.
    if best != predicted:
        predicted = best
        ibc.log(f"turn {state.turn}, hp {state.me.hp} to {state.opponent.hp}: the opponent favours "
                + f"{ibc.action_name(best[0])}, so {ibc.action_name(best[1])}")
    choice = ibc.ATTACK if best is None else best[1]
    # One turn in four, something else, so the opponent cannot simply counter the counter.
    if ibc.random_below(4) == 0:
        choice = [ibc.ATTACK, ibc.BLOCK, ibc.FEINT][ibc.random_below(3)]
    # An opponent that cannot pay for an attack will not attack: a block would stop nothing.
    if choice == ibc.BLOCK and state.opponent.energy < rules.cost_of(ibc.ATTACK):
        choice = ibc.ATTACK
    # Never spend down to 0. A block costs block_fail_cost when it stops nothing.
    worst = rules.block_fail_cost if choice == ibc.BLOCK else rules.cost_of(choice)
    if worst >= state.me.energy:
        return ibc.IDLE
    return choice


def learn(state):
    """Count the opponent's action in the turn that just finished, if that turn was close combat."""
    global was_in_range
    # One record a turn, the one just finished (ibc.last_turn() reads the same): re-reading the whole
    # history every turn costs fuel.
    last = ibc.history(state.turn - 1)
    # A turn the opponent lost to a reboot says nothing about what it likes to do.
    if last is not None and was_in_range and (last.opponent_outcome & ibc.O_REBOOTING) == 0:
        if last.opponent_action in ibc.ACTIONS:
            seen[last.opponent_action] += 1
    was_in_range = state.in_range()


def favourite():
    """The opponent's most frequent in-range action we have an answer to, as (its action, our answer)."""
    best = None
    for theirs, ours in COUNTER:
        if seen[theirs] > 0 and (best is None or seen[theirs] > seen[best[0]]):
            best = (theirs, ours)
    return best


# {{name}}: a Duel bot. `turn` is called once per turn with the state of the match and returns the action
# your robot takes. sdk/docs/RULES.md says what beats what; sdk/python/README.md lists what you can read.
import ibc

# Code at the top level runs once, before the first turn.
rules = ibc.rules()


def turn(state):
    # Out of range: close the distance.
    if not state.in_range():
        return ibc.FORWARD
    # In range: attack while there is energy to spare, otherwise wait for it to come back.
    if state.me.energy > rules.cost_of(ibc.ATTACK):
        return ibc.ATTACK
    return ibc.IDLE

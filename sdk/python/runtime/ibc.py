# The Python half of module `ibc`, run inside it after the runtime has bound the host calls:
# `_raw_state`, `_raw_rules`, `_raw_history` (records as tuples of ints), `act`, `random`,
# `random_below`, `log` and `fuel_remaining`. The names mirror the Rust SDK (sdk/rust/src/lib.rs) and
# the constants the ABI crate (game/abi/src/lib.rs).

ABI_VERSION = 1

OK = 0
ERR_BAD_ARG = -1
ERR_BAD_PTR = -2
ERR_NOT_ALLOWED = -3

# ---- actions ----
IDLE = 0
ATTACK = 1
BLOCK = 2
FEINT = 3
CHARGED_ATTACK = 4
CHARGED_FEINT = 5
FORWARD = 6
BACK = 7
ACTIONS = [IDLE, ATTACK, BLOCK, FEINT, CHARGED_ATTACK, CHARGED_FEINT, FORWARD, BACK]
ACTION_NAMES = ["idle", "attack", "block", "feint", "charged_attack", "charged_feint", "forward", "back"]

# ---- outcome flags: what happened to one robot in one turn ----
O_REBOOTING = 1 << 0
O_UNAFFORDABLE = 1 << 1
O_MOVED = 1 << 2
O_MOVE_BLOCKED = 1 << 3
O_LANDED = 1 << 4
O_HIT = 1 << 5
O_BLOCKED = 1 << 6
O_WAS_BLOCKED = 1 << 7
O_WHIFFED = 1 << 8
O_BLOCK_FAILED = 1 << 9
O_KNOCKED_BACK = 1 << 10
O_REBOOT_START = 1 << 11
O_KO = 1 << 12
O_ADVANCED = 1 << 13
OUTCOME_NAMES = [
    "rebooting", "unaffordable", "moved", "move_blocked", "landed", "hit", "blocked",
    "was_blocked", "whiffed", "block_failed", "knocked_back", "reboot_start", "ko", "advanced",
]


def action_name(action):
    """The lower-case name of an action id, e.g. "attack"; "none" for -1 (no turn yet)."""
    if 0 <= action < len(ACTION_NAMES):
        return ACTION_NAMES[action]
    return "none"


def outcome_names(flags):
    """The names of the O_* flags set in `flags`, e.g. ["landed", "knocked_back"]."""
    return [name for i, name in enumerate(OUTCOME_NAMES) if flags & (1 << i)]


class Robot:
    """One robot, as both bots see it."""

    def __init__(self, w, at):
        self.pos = w[at]                    # tile, 0 at the left wall
        self.hp = w[at + 1]
        self.energy = w[at + 2]
        self.reboot = w[at + 3]             # turns of reboot left; 0: the robot acts this turn
        self.last_action = w[at + 4]        # action it chose last turn, -1 before the first turn
        self.last_outcome = w[at + 5]       # O_* flags of last turn

    def __repr__(self):
        return "Robot(pos=%d, hp=%d, energy=%d, reboot=%d, last_action=%s)" % (
            self.pos, self.hp, self.energy, self.reboot, action_name(self.last_action))


class State:
    """The match as your robot sees it at the start of a turn. Nothing is hidden."""

    def __init__(self, w):
        self.turn = w[0]                    # the turn being played, from 0
        self.side = w[1]                    # 0: you started on the left (forward is +1), 1: on the right
        self.me = Robot(w, 2)
        self.opponent = Robot(w, 8)

    def distance(self):
        """Tiles to the opponent: 1 when adjacent, which is attack range."""
        return abs(self.me.pos - self.opponent.pos)

    def in_range(self):
        """Whether an attack or feint this turn can reach, if neither robot moves."""
        return self.distance() == 1

    def room_behind(self, rules):
        """Free tiles between you and your own wall. 0: a hit will not knock you back."""
        return self.me.pos if self.side == 0 else rules.arena_width - 1 - self.me.pos

    def opponent_room_behind(self, rules):
        """Free tiles between the opponent and its wall."""
        return rules.arena_width - 1 - self.opponent.pos if self.side == 0 else self.opponent.pos

    def __repr__(self):
        return "State(turn=%d, side=%d, me=%r, opponent=%r)" % (self.turn, self.side, self.me, self.opponent)


class TurnRecord:
    """One finished turn, as your robot sees it."""

    def __init__(self, w):
        self.turn = w[0]
        self.my_action = w[1]               # what each robot chose; the outcome says if it happened
        self.opponent_action = w[2]
        self.my_outcome = w[3]              # O_* flags
        self.opponent_outcome = w[4]
        self.my_damage = w[5]               # damage each robot took
        self.opponent_damage = w[6]
        self.my_pos = w[7]                  # tiles after the turn
        self.opponent_pos = w[8]

    def __repr__(self):
        return "TurnRecord(turn=%d, me=%s, opponent=%s)" % (
            self.turn, action_name(self.my_action), action_name(self.opponent_action))


class Rules:
    """Every number of the game, as rules/duel.toml sets it. `cost`, `damage` and `drain` are indexed by
    action."""

    def __init__(self, w):
        self.arena_width = w[0]
        self.start_gap = w[1]
        self.max_hp = w[2]
        self.max_energy = w[3]
        self.energy_regen = w[4]            # regained at the end of every turn when not rebooting
        self.max_turns = w[5]
        self.reboot_turns = w[6]
        self.reboot_energy = w[7]
        self.block_fail_cost = w[8]         # energy a block costs when it stops no attack
        self.cost = list(w[9:17])
        self.damage = list(w[17:25])
        self.block_gain = w[25]             # energy a block gains when it stops an attack
        # Energy the opponent loses when the action succeeds: a strike that lands, a block that stops an
        # attack. By action.
        self.drain = list(w[26:34])

    def cost_of(self, action):
        return self.cost[action]

    def damage_of(self, action):
        return self.damage[action]


def state():
    """The match as your robot sees it now. The runtime passes it to `turn` every turn."""
    return State(_raw_state())


_rules = None


def rules():
    """The numbers of the game. They do not change during a match, so this reads them once."""
    global _rules
    if _rules is None:
        _rules = Rules(_raw_rules())
    return _rules


def history(turn):
    """What happened in a finished turn (0 .. state.turn - 1), or None for a turn not yet played."""
    w = _raw_history(turn)
    return None if w is None else TurnRecord(w)


def last_turn():
    """The turn before this one, or None on the first turn."""
    return history(_raw_state()[0] - 1)

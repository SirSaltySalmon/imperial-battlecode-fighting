# Duel: the rules

Two robots fight on a line of tiles. Every turn each bot picks one action; both actions happen at the same
time. A robot wins by taking the other's HP to 0, or by having more HP when the turns run out.

Every number (arena size, HP, energy, costs, damage, turn limit) is in [`rules/duel.toml`](../rules/duel.toml)
and a bot can read all of them at run time; `ibc rules` prints them. This page gives the rules; that file
gives the values. The rules are implemented in one place, `game/engine/src/resolve.rs` in the repository.

## The arena

The arena is a line of tiles numbered from 0 at the left wall. Robot 0 starts on the left and robot 1 on the
right, the same distance from their walls, with a few free tiles between them. A robot's **forward** is
toward its opponent and **back** is toward its own wall. Two robots never share a tile and never pass each
other.

Attacks and feints reach one tile: they only connect when the robots stand on adjacent tiles.

## A robot

| | |
|---|---|
| HP | Starts at the maximum. At 0 the robot is knocked out. |
| Energy | Starts at the maximum. Actions cost energy, a block that stops an attack gains some, and a charged strike or a block can drain the opponent's; a robot regains some at the end of every turn, up to the maximum. |
| Rebooting | A robot whose energy reaches 0 reboots: it loses its next few turns (`reboot_turns`), then comes back with part of its energy (`reboot_energy`). |

## Actions

| Action | Cost | What it does |
|---|---|---|
| idle | free | Nothing. |
| attack | energy | Hits a robot in range, unless it blocks. |
| block | gains energy if it stops an attack, costs energy if it does not | Stops an attack, and drains the attacker's energy. |
| feint | energy | Hits a robot in range that blocks. Does nothing otherwise. |
| charged attack | more energy | An attack that does more damage, drains energy when it lands, and holds its ground against a plain attack. |
| charged feint | more energy | A feint that does more damage, drains energy when it lands, and beats a plain feint. |
| forward | free | One tile toward the opponent. |
| back | free | One tile toward your own wall. |

## How a turn plays out

1. **Energy.** A rebooting robot does nothing this turn. A robot that chose an action that costs more
   than its energy idles instead, with no other penalty. Otherwise the robot pays the cost; an action that
   costs exactly what the robot has is allowed and leaves it at 0.
2. **Movement.** Steps back happen first, then steps forward. A robot cannot step into a wall or onto the
   other robot. If both step forward onto the same tile, the robot nearer its own wall gets it and the other
   stays; if they are equally far from their walls, neither moves.
3. **Combat**, if the robots are on adjacent tiles after movement:

   | | vs attack | vs block | vs feint | vs idle or a move |
   |---|---|---|---|---|
   | **attack** | both are hit | stopped | the attack hits | the attack hits |
   | **block** | stops it, gains energy | both blocks fail | the feint hits, the block fails | the block fails |
   | **feint** | the feinter is hit | the feint hits | nothing | nothing |

   A charged attack against a plain attack: both are hit, but the charged attacker holds its ground (see
   step 4). A charged feint against a plain feint: only the plain feinter is hit. Charged against charged
   is the same as plain against plain. A block stops a charged attack like any other, and an attack beats
   a charged feint like any other.

   A block that stops an attack gains energy (`block_gain`, up to the maximum). A block **fails** when it
   stops no attack, and then costs energy (at most what the robot has left). Out of range, attacks and
   feints miss (their cost is still paid) and a block fails.

   **Drain.** An action that succeeds can take energy from the opponent (`drain`, at most what it has
   left): a charged attack or charged feint that lands drains the robot it hits, and a block that stops an
   attack drains the attacker. A robot drained to 0 starts rebooting in step 5, so a reboot can be forced.
4. **Damage, knockback and advance.** A robot that is hit loses HP and is pushed one tile back, unless its
   own wall is directly behind it or it holds its ground (its charged attack met a plain attack). Then a
   robot whose strike landed, and that was not pushed itself, **advances**: it steps one tile forward, onto
   the tile the robot it pushed has just left, so the two are still in range next turn. When two attacks
   of equal charge trade, both robots are pushed, neither advances, and they end the turn out of range; if
   one of them has its wall behind it, only the other is pushed, and the one at the wall follows it. A
   robot hit with its wall behind it is not pushed, so its opponent does not advance and the two stay in
   range. Knockback comes after movement: a robot that steps forward into range and is hit ends the turn
   where it started, and the striker follows it.
5. **Energy again.** A robot whose energy is now 0 starts rebooting (it does not regain energy this turn).
   A robot whose reboot just ended comes back with `reboot_energy`. Every other robot regains energy, up to
   the maximum.

A rebooting robot can be hit and knocked back like any other.

## The end

- A robot at 0 HP is knocked out and the other wins. If both reach 0 on the same turn, the match is a draw.
- After the last turn the robot with more HP wins; equal HP is a draw.

A match's score is each robot's HP at the end.

## What a bot knows

Nothing is hidden. Each turn a bot can read both robots' position, HP, energy and reboot state, what both
chose on every earlier turn and what came of it, and every number of the rules ([ABI.md](ABI.md)). What it
cannot know is what the opponent chooses this turn.

A bot that runs out of fuel in a turn is paused and continues next turn; if it had not chosen an action yet,
its robot idles. A bot that crashes idles for the rest of the match.

## Randomness

The game itself has no randomness. A bot can ask for random numbers: each robot has its own stream, derived
one-way (SHA-256) from the match seed and the bot's side, so the same bots with the same seed play the same
match, a different seed gives different numbers, and a bot's numbers reveal neither the seed nor the
opponent's numbers.

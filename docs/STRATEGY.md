# Strategy notes

What the organisers know about playing Duel well, kept here and not distributed: the template repository and
`ibc init` never ship this page. Participants work it out for themselves. Use it to judge what a strong
participant is likely to try, to read a surprising ladder, and to check that a balance change still leaves
several ways to win.

The reference bots in [bots/](../bots/) play some of these ideas; the starters a participant gets play one
(they counter the opponent's most frequent action in range).

## How the game plays

**The triangle.** In range, three actions beat each other in a circle: block beats attack, feint beats
block, attack beats feint. Against a bot that always does the same thing, the answer is obvious and wins
every exchange. That is why a good bot is hard to predict and why it watches what the opponent does.

**Mixing.** If you choose by a fixed rule, a bot that reads `history` will find the rule and answer it.
Choosing at random with the right weights cannot be exploited this way. This is the mixed strategy of
rock-paper-scissors in game theory. The weights should depend on what each choice costs and gains: the
actions do not cost the same or do the same damage, so the best mix is not one third each. Work it out from
the numbers ([duel.toml](../rules/duel.toml), or `ibc rules`), or measure it. Then lean away from that mix, a
little, toward what beats the opponent's habits, and keep enough randomness that the opponent cannot do the
same to you.

**Reading history.** Count what the opponent did in situations like the current one: at this distance,
with this much energy, after it was hit, after it was blocked. A bot that repeats itself after a given event
is easy to read. Make sure yours is not.

**Charged actions.** A charged strike costs more and does more damage (with the current numbers, more for
its energy than the plain form), and when it lands it drains the opponent's energy too, but it puts more
energy on one guess. A charged feint beats a plain feint.
A charged attack against a plain attack does not avoid the hit: both robots are hit, but the charged
attacker holds its ground and follows the plain attacker, who is pushed back. Otherwise a charged action
loses to the same things as the plain form: a block stops a charged attack, and an attack hits a charged
feint.

**Spacing.** A strike only connects at distance 1, and movement happens before combat. If you step back as
the opponent strikes, its strike whiffs and its energy is gone. Stepping forward into range is risky for the
same reason: you arrive and the opponent's strike lands on you.

**Ground.** A robot that lands a strike pushes the other back a tile and steps after it, so the two stay in
range and the fight moves toward the wall of the robot that was hit. Only a trade of attacks of equal charge
separates them: both are pushed back. A robot with its wall directly behind it is not pushed, but it cannot
step back out of range either; in a trade it is the other robot that is pushed, and the one at the wall
follows it out. Keep room behind you; push the opponent toward its wall.

**Energy is tempo.** Every action but idle, moving and blocking costs energy, and energy comes back slowly.
A block gains energy when it stops an attack and costs some when it stops nothing. An action you cannot pay
for is a wasted turn. Reaching 0 costs you several turns of reboot, during which the opponent strikes for
free. The opponent can take you there: a charged strike that lands and a block that stops your attack both
drain your energy (`rules.drain`), so keeping a little energy back is not enough when you attack into a
block or stand in front of a charged strike. Do the same to the opponent when its energy is low. Watch its
energy for another reason too: an opponent that cannot afford to attack is not going to attack, so do not
pay to block.

**The turn limit.** A match that reaches the last turn goes to the robot with more HP. A robot that is ahead
does not need to fight.

## What the match summary says about a bot

In `summary.json`, per robot:

- Many `whiffed`: you strike out of range, or feint into things that are not blocks.
- Many `block_failed`: you block when no attack comes, and pay for it.
- Many `unaffordable` or `reboots`: you run out of energy. Every one of those turns is free for the
  opponent.
- `hit` far above `landed`: the opponent reads you. Look at what you chose just before.

## Common mistakes

- **Acting while rebooting.** For the turns after its energy hits 0 a robot does nothing, whatever the bot
  returns (`state.me.reboot > 0`). Do not count those turns as things your plan did.
- **Spending to exactly 0 energy.** 0 energy starts a reboot: two lost turns in which the opponent hits
  freely. Keep an action's cost below your energy, and remember a block that stops nothing costs
  `rules.block_fail_cost` (14), so blocking on low energy can reboot you too. The opponent can also drain
  you to 0: a charged strike that lands takes `rules.drain[charged_attack]` (20) and a block that stops
  your attack takes `rules.drain[block]` (14) on top of what the attack cost.
- **Standing on your wall.** With its wall behind it a robot cannot step back out of range, so it cannot
  make a strike miss: `Back` does nothing. (A robot that is hit stays in range anywhere, because the
  striker follows it.) `state.room_behind(&rules)` is the room you have.
- **Reading the wrong turn.** `ibc::history(t)` works for finished turns only, `0 .. state.turn - 1`;
  the current turn returns `None`.
- **Assuming the side.** Forward is +1 tile on the left (`side` 0) and -1 on the right. Use `Action::Forward`
  and `Action::Back`, which are relative, and test from both sides.
- **Changing two things at once.** Make one change, compare on many seeds and both sides, keep it only if
  it wins more.

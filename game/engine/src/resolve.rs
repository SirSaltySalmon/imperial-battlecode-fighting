//! One turn of Duel: both robots' chosen actions in, the new robots and what happened out. A pure function,
//! and the only place the rules of the fight are written (`docs/RULES.md` describes them in words).
//!
//! The order within a turn:
//! 1. **Energy.** A rebooting robot does nothing. An action that costs more than the robot has does not
//!    happen. Otherwise the cost is paid.
//! 2. **Movement.** Steps back apply first, then steps forward; a tile both robots step onto goes to the
//!    robot nearer its own wall.
//! 3. **Combat**, between robots on adjacent tiles after movement (`attack`, `feint`, the block). A block
//!    that stops an attack gains energy; one that stops none pays. A strike that lands and a block that
//!    stops an attack take energy from the opponent (`drain`).
//! 4. **Damage, knockback and advance.** A robot that took a hit moves one tile back unless its wall is
//!    behind it or it holds its ground (`holds`); a robot that landed a strike and was not knocked back
//!    follows the robot it knocked back (`advance`).
//! 5. **Energy again.** A robot at 0 energy starts a reboot; a reboot that ends gives `reboot_energy`;
//!    anyone else regains.

use ibc_abi::{
    Rules, A_ATTACK, A_BACK, A_BLOCK, A_CHARGED_ATTACK, A_CHARGED_FEINT, A_FEINT, A_FORWARD,
    A_IDLE, O_ADVANCED, O_BLOCKED, O_BLOCK_FAILED, O_HIT, O_KNOCKED_BACK, O_KO, O_LANDED, O_MOVED,
    O_MOVE_BLOCKED, O_REBOOTING, O_REBOOT_START, O_UNAFFORDABLE, O_WAS_BLOCKED, O_WHIFFED,
};

/// A robot's state between turns.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct Robot {
    pub pos: i32,
    pub hp: i32,
    pub energy: i32,
    /// Turns of reboot left.
    pub reboot: i32,
}

/// What happened in one turn, by robot.
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq)]
pub struct Turn {
    /// The actions chosen (`A_*`).
    pub actions: [i32; 2],
    /// `O_*` flags.
    pub outcomes: [i32; 2],
    /// Damage taken.
    pub damage: [i32; 2],
    /// Tiles before and after.
    pub from: [i32; 2],
    pub to: [i32; 2],
}

/// The direction robot `i` calls forward: robot 0 starts on the left and faces right.
pub const FORWARD: [i32; 2] = [1, -1];

/// What an action is in combat.
#[derive(Clone, Copy, PartialEq, Eq)]
enum Combat {
    None,
    Attack { charged: bool },
    Feint { charged: bool },
    Block,
}

fn combat(action: i32) -> Combat {
    match action {
        A_ATTACK => Combat::Attack { charged: false },
        A_CHARGED_ATTACK => Combat::Attack { charged: true },
        A_FEINT => Combat::Feint { charged: false },
        A_CHARGED_FEINT => Combat::Feint { charged: true },
        A_BLOCK => Combat::Block,
        _ => Combat::None,
    }
}

/// Where the two robots start: `start_gap` free tiles apart, the same distance from their walls (the
/// ruleset checks that the tiles divide evenly).
pub fn start(rules: &Rules) -> [Robot; 2] {
    let left = (rules.arena_width - rules.start_gap - 2) / 2;
    let at = |pos| Robot {
        pos,
        hp: rules.max_hp,
        energy: rules.max_energy,
        reboot: 0,
    };
    [at(left), at(left + rules.start_gap + 1)]
}

/// Play one turn. `chosen[i]` is the action robot `i` chose, an `A_*` id.
pub fn resolve(rules: &Rules, robots: &mut [Robot; 2], chosen: [i32; 2]) -> Turn {
    let mut turn = Turn {
        actions: chosen,
        from: [robots[0].pos, robots[1].pos],
        ..Turn::default()
    };
    let done = pay(rules, robots, chosen, &mut turn.outcomes);
    step(rules, robots, done, &mut turn.outcomes);
    let adjacent = (robots[0].pos - robots[1].pos).abs() == 1;
    for i in 0..2 {
        let (mine, theirs) = (combat(done[i]), combat(done[1 - i]));
        let hits = match mine {
            Combat::Attack { .. } => attack(theirs, adjacent),
            Combat::Feint { charged } => feint(charged, theirs, adjacent),
            Combat::Block => {
                if adjacent && matches!(theirs, Combat::Attack { .. }) {
                    robots[i].energy = (robots[i].energy + rules.block_gain).min(rules.max_energy);
                    drain(rules, &mut robots[1 - i], done[i]);
                } else {
                    turn.outcomes[i] |= O_BLOCK_FAILED;
                    robots[i].energy = (robots[i].energy - rules.block_fail_cost).max(0);
                }
                continue;
            }
            Combat::None => continue,
        };
        match hits {
            Strike::Lands => {
                turn.outcomes[i] |= O_LANDED;
                turn.outcomes[1 - i] |= O_HIT;
                turn.damage[1 - i] += rules.damage[done[i] as usize];
                drain(rules, &mut robots[1 - i], done[i]);
            }
            Strike::Blocked => {
                turn.outcomes[i] |= O_WAS_BLOCKED;
                turn.outcomes[1 - i] |= O_BLOCKED;
            }
            Strike::Whiffs => turn.outcomes[i] |= O_WHIFFED,
        }
    }
    let holds = holds(done, turn.outcomes);
    for i in 0..2 {
        hurt(
            rules,
            &mut robots[i],
            i,
            turn.damage[i],
            holds[i],
            &mut turn.outcomes[i],
        );
    }
    advance(robots, &mut turn.outcomes);
    for (robot, out) in robots.iter_mut().zip(&mut turn.outcomes) {
        recharge(rules, robot, out);
    }
    turn.to = [robots[0].pos, robots[1].pos];
    turn
}

/// Step 1: the actions that happen, after paying for them.
fn pay(rules: &Rules, robots: &mut [Robot; 2], chosen: [i32; 2], out: &mut [i32; 2]) -> [i32; 2] {
    let mut done = [A_IDLE; 2];
    for i in 0..2 {
        let cost = rules.cost[chosen[i] as usize];
        if robots[i].reboot > 0 {
            out[i] |= O_REBOOTING;
        } else if cost > robots[i].energy {
            out[i] |= O_UNAFFORDABLE;
        } else {
            robots[i].energy -= cost;
            done[i] = chosen[i];
        }
    }
    done
}

/// Step 2: movement. A step back never meets the other robot, so those go first.
fn step(rules: &Rules, robots: &mut [Robot; 2], done: [i32; 2], out: &mut [i32; 2]) {
    for i in 0..2 {
        if done[i] == A_BACK {
            let to = robots[i].pos - FORWARD[i];
            if (0..rules.arena_width).contains(&to) {
                robots[i].pos = to;
                out[i] |= O_MOVED;
            } else {
                out[i] |= O_MOVE_BLOCKED;
            }
        }
    }
    let forward = [done[0] == A_FORWARD, done[1] == A_FORWARD];
    let target = [robots[0].pos + FORWARD[0], robots[1].pos + FORWARD[1]];
    // Tiles between each robot and its own wall: the smaller number wins a contested tile.
    let room = [robots[0].pos, rules.arena_width - 1 - robots[1].pos];
    for i in 0..2 {
        if !forward[i] {
            continue;
        }
        let contested = forward[1 - i] && target[0] == target[1];
        let free = target[i] != robots[1 - i].pos && (!contested || room[i] < room[1 - i]);
        out[i] |= if free { O_MOVED } else { O_MOVE_BLOCKED };
    }
    for i in 0..2 {
        if forward[i] && out[i] & O_MOVED != 0 {
            robots[i].pos = target[i];
        }
    }
}

/// The energy `action` takes from `robot`, the opponent of the robot whose action it is, when it succeeds.
fn drain(rules: &Rules, robot: &mut Robot, action: i32) {
    robot.energy = (robot.energy - rules.drain[action as usize]).max(0);
}

enum Strike {
    Lands,
    Blocked,
    Whiffs,
}

/// An attack lands on anything in range but a block.
fn attack(theirs: Combat, adjacent: bool) -> Strike {
    match theirs {
        _ if !adjacent => Strike::Whiffs,
        Combat::Block => Strike::Blocked,
        _ => Strike::Lands,
    }
}

/// A feint lands only on a block, or, charged, on a feint that is not.
fn feint(charged: bool, theirs: Combat, adjacent: bool) -> Strike {
    match theirs {
        _ if !adjacent => Strike::Whiffs,
        Combat::Block => Strike::Lands,
        Combat::Feint { charged: false } if charged => Strike::Lands,
        _ => Strike::Whiffs,
    }
}

/// Whether each robot holds its ground when hit: its charged strike landed and its opponent's strike, if
/// that landed too, was not charged. Both strikes land only as attack against attack, so this is the
/// charged attack that meets a plain one.
fn holds(done: [i32; 2], out: [i32; 2]) -> [bool; 2] {
    let charged =
        |i: usize| out[i] & O_LANDED != 0 && matches!(done[i], A_CHARGED_ATTACK | A_CHARGED_FEINT);
    [charged(0) && !charged(1), charged(1) && !charged(0)]
}

/// Step 4: damage, knockback and KO of robot `i`.
fn hurt(rules: &Rules, robot: &mut Robot, i: usize, damage: i32, holds: bool, out: &mut i32) {
    if *out & O_HIT == 0 {
        return;
    }
    robot.hp = (robot.hp - damage).max(0);
    if robot.hp == 0 {
        *out |= O_KO;
    }
    let back = robot.pos - FORWARD[i];
    if !holds && (0..rules.arena_width).contains(&back) {
        robot.pos = back;
        *out |= O_KNOCKED_BACK;
    }
}

/// Step 4, after knockback: a robot that landed a strike and was not knocked back steps onto the tile the
/// robot it knocked back has left, so the two are still in range.
fn advance(robots: &mut [Robot; 2], out: &mut [i32; 2]) {
    for i in 0..2 {
        let pushed = out[1 - i] & O_KNOCKED_BACK != 0;
        if out[i] & O_LANDED != 0 && pushed && out[i] & O_KNOCKED_BACK == 0 {
            robots[i].pos += FORWARD[i];
            out[i] |= O_ADVANCED;
        }
    }
}

/// Step 5: the robot's energy at the end of the turn.
fn recharge(rules: &Rules, robot: &mut Robot, out: &mut i32) {
    if robot.reboot > 0 {
        robot.reboot -= 1;
        if robot.reboot == 0 {
            robot.energy = rules.reboot_energy;
        }
    } else if robot.energy == 0 {
        robot.reboot = rules.reboot_turns;
        *out |= O_REBOOT_START;
    } else {
        robot.energy = (robot.energy + rules.energy_regen).min(rules.max_energy);
    }
}

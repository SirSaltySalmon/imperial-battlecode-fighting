//! `ibc rules` as text: every number of the ruleset this `ibc` plays, in a few small tables. `--json` prints
//! the engine's own JSON instead (`the_game::rules_json`).

use super::report_text::table;
use the_game::abi::{ACTION_NAMES, A_BLOCK};
use the_game::Ruleset;

fn cells(row: &[&dyn std::fmt::Display]) -> Vec<String> {
    row.iter().map(|c| c.to_string()).collect()
}

fn actions(r: &Ruleset) -> String {
    let g = &r.game;
    let mut rows = vec![cells(&[&"action", &"id", &"energy", &"damage", &"drains"])];
    for (id, name) in ACTION_NAMES.iter().enumerate() {
        let cost = match id as i32 {
            A_BLOCK => format!(
                "{} if it stops no attack; gains {} if it stops one",
                g.block_fail_cost, g.block_gain
            ),
            _ => g.cost[id].to_string(),
        };
        let damage = match g.damage[id] {
            0 => "-".to_string(),
            d => d.to_string(),
        };
        let drain = match g.drain[id] {
            0 => "-".to_string(),
            d => d.to_string(),
        };
        rows.push(cells(&[name, &id, &cost, &damage, &drain]));
    }
    table(&rows)
}

fn numbers(r: &Ruleset) -> String {
    let g = &r.game;
    let rows = [
        cells(&[
            &"arena",
            &format!("{} tiles, 0 at the left wall", g.arena_width),
        ]),
        cells(&[
            &"start",
            &format!("{} free tiles between the robots", g.start_gap),
        ]),
        cells(&[&"hp", &g.max_hp]),
        cells(&[
            &"energy",
            &format!(
                "{} at the start, and the most a robot can have",
                g.max_energy
            ),
        ]),
        cells(&[
            &"regen",
            &format!(
                "{} energy at the end of every turn not rebooting",
                g.energy_regen
            ),
        ]),
        cells(&[
            &"reboot",
            &format!(
                "at 0 energy: {} turns lost, then {} energy",
                g.reboot_turns, g.reboot_energy
            ),
        ]),
        cells(&[
            &"turns",
            &format!("{} at most, then the robot with more HP wins", g.max_turns),
        ]),
        cells(&[
            &"fuel",
            &format!("{} per turn, unused fuel is lost", r.fuel_per_turn),
        ]),
        cells(&[
            &"memory",
            &format!("{} bytes ({} MiB)", r.memory_bytes, r.memory_bytes >> 20),
        ]),
        cells(&[&"stack", &format!("{} units of call stack", r.stack_limit)]),
    ];
    table(&rows)
}

/// The per-language rows, as multipliers of the fuel and memory above.
fn languages(r: &Ruleset) -> String {
    let milli = |m: i32| format!("x{}.{:03}", m / 1000, m % 1000);
    let mut rows = vec![cells(&[&"language", &"fuel", &"memory"])];
    for l in &r.languages {
        rows.push(cells(&[
            &l.name,
            &milli(l.fuel_milli),
            &milli(l.memory_milli),
        ]));
    }
    table(&rows)
}

/// Every table, with a line on where the numbers come from.
pub fn text(r: &Ruleset) -> String {
    format!(
        "Duel rules of this ibc (rules/duel.toml; `ibc rules --json` for the raw numbers)\n\n{}\n{}\n{}",
        actions(r),
        numbers(r),
        languages(r)
    )
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn every_number_is_shown() {
        let r = Ruleset::builtin();
        let out = text(&r);
        for name in ACTION_NAMES {
            assert!(out.contains(name), "{name} missing:\n{out}");
        }
        for n in [
            r.fuel_per_turn.to_string(),
            r.memory_bytes.to_string(),
            r.game.max_turns.to_string(),
            format!(
                "{} if it stops no attack; gains {} if it stops one",
                r.game.block_fail_cost, r.game.block_gain
            ),
        ] {
            assert!(out.contains(&n), "{n} missing:\n{out}");
        }
        for l in &r.languages {
            assert!(out.contains(&l.name), "{} missing:\n{out}", l.name);
        }
        assert!(out.contains("x1.000"));
    }
}

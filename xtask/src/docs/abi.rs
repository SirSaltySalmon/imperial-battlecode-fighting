//! `docs/generated/abi.md`: every constant, every `repr(C)` record and every helper method of
//! `game/abi/src/lib.rs`, and the host calls with their fuel prices.

use super::md::{self, cell, code};
use super::source::{Const, Module, Struct};
use ibc_game::Game;

/// How constants are grouped on the page. An entry ending in `_` is a name prefix, anything else an exact
/// name; the first group that matches wins. Constants no group claims are listed under "Other constants", so
/// a new group of ids is never left out, only left unnamed.
const GROUPS: &[(&str, &[&str], &str)] = &[
    ("General", &["ABI_VERSION", "IMPORT_MODULE"], ""),
    (
        "Return codes",
        &["OK", "ERR_"],
        "What every host call returns on failure; `OK` or a length on success.",
    ),
    (
        "Actions",
        &["A_", "ACTION_"],
        "The argument of `act`, and `RobotInfo.last_action`, `TurnRecord.my_action`, `TurnRecord.opponent_action`.",
    ),
    (
        "Outcome flags",
        &["O_", "OUTCOME_"],
        "Bits of `RobotInfo.last_outcome`, `TurnRecord.my_outcome` and `TurnRecord.opponent_outcome`.",
    ),
    (
        "Fuel prices",
        &["FUEL_"],
        "Charged on top of the WebAssembly instructions the call itself runs.",
    ),
];

fn matches(name: &str, pattern: &str) -> bool {
    if pattern.ends_with('_') {
        name.starts_with(pattern)
    } else {
        name == pattern
    }
}

/// The index into `GROUPS` of a constant, or `GROUPS.len()` for "Other constants".
fn group_of(name: &str) -> usize {
    GROUPS
        .iter()
        .position(|(_, patterns, _)| patterns.iter().any(|p| matches(name, p)))
        .unwrap_or(GROUPS.len())
}

fn value_cell(c: &Const) -> String {
    match c.value {
        Some(v) if c.expr != v.to_string() => format!("`{}` = {v}", c.expr),
        _ => code(&c.expr),
    }
}

fn constants(abi: &Module) -> String {
    let mut out = String::from("## Constants\n\n");
    for g in 0..=GROUPS.len() {
        let members: Vec<&Const> = abi
            .consts
            .iter()
            .filter(|c| group_of(&c.name) == g)
            .collect();
        if members.is_empty() {
            continue;
        }
        let (title, _, blurb) = GROUPS
            .get(g)
            .copied()
            .unwrap_or(("Other constants", &[], ""));
        out += &format!("### {title}\n\n");
        if !blurb.is_empty() {
            out += &format!("{blurb}\n\n");
        }
        let rows: Vec<Vec<String>> = members
            .iter()
            .map(|c| vec![code(&c.name), value_cell(c), code(&c.ty), c.doc.clone()])
            .collect();
        out += &md::table(&["Name", "Value", "Type", "Meaning"], &rows);
    }
    out
}

/// The game's host calls, from the table the runner registers, with the `FUEL_*` constant of each fee.
fn host_calls(abi: &Module) -> String {
    let mut out = String::from("## Host calls\n\n");
    out += &format!(
        "The game's imports from module `{}`, as the runner registers them. Every argument is an `i32`, and \
         every call returns one `i32`. The fee is charged before the arguments are checked. The platform \
         also provides `end_turn`, `fuel_remaining` and `log` (see the overview above) and a small WASI \
         shim, whose fees are `FUEL_IOV` and `FUEL_RANDOM`.\n\n",
        the_game::Entry::IMPORT_MODULE
    );
    let rows: Vec<Vec<String>> = the_game::Entry::host_calls()
        .iter()
        .map(|h| {
            let constant = abi
                .consts
                .iter()
                .find(|c| c.name == format!("FUEL_{}", h.name.to_uppercase()))
                .map_or(String::new(), |c| code(&c.name));
            vec![
                code(h.name),
                h.arity.to_string(),
                h.fuel.to_string(),
                constant,
            ]
        })
        .collect();
    out + &md::table(&["Import", "Arguments", "Fuel", "Constant"], &rows)
}

fn record(abi: &Module, s: &Struct) -> String {
    let mut out = format!("### {}\n\n", s.name);
    if !s.doc.is_empty() {
        out += &format!("{}\n\n", cell(&s.doc));
    }
    out += &format!("{} bytes, {} fields.\n\n", s.size, s.fields.len());
    let rows: Vec<Vec<String>> = s
        .fields
        .iter()
        .map(|f| {
            vec![
                f.offset.to_string(),
                code(&f.name),
                code(&f.ty),
                f.size.map(|n| n.to_string()).unwrap_or_default(),
                f.doc.clone(),
            ]
        })
        .collect();
    out += &md::table(&["Offset", "Field", "Type", "Bytes", "Meaning"], &rows);
    let methods: Vec<Vec<String>> = abi
        .methods
        .iter()
        .filter(|m| m.owner == s.name)
        .map(|m| vec![code(&m.signature), m.doc.clone()])
        .collect();
    if !methods.is_empty() {
        out += &format!("Helpers on `{}` (Rust SDK):\n\n", s.name);
        out += &md::table(&["Method", "Meaning"], &methods);
    }
    out
}

pub fn render(abi: &Module) -> String {
    let mut out = md::banner("`game/abi/src/lib.rs` and the engine's host call table");
    out += "# Bot ABI reference\n\n";
    out += "Every constant and every `repr(C)` record of the ABI, read from its source. [ABI.md](../ABI.md) explains \
            how a bot uses them; words are defined in [GLOSSARY.md](../GLOSSARY.md).\n\n";
    out += "## Overview\n\n";
    out += &abi.doc;
    out += "\n\n";
    out += &constants(abi);
    out += &host_calls(abi);
    out += "## Records\n\n";
    out += "What the record calls write: `#[repr(C)]`, little-endian, fields at the offsets below. A record \
            only ever grows at the end, so a bot built against an older ABI reads the prefix it knows.\n\n";
    for s in abi.structs.iter().filter(|s| s.repr_c) {
        out += &record(abi, s);
    }
    out
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn constants_are_grouped_and_unknown_ones_are_still_listed() {
        assert_eq!(group_of("ABI_VERSION"), 0);
        assert_eq!(
            group_of("OUTCOME_NAMES"),
            GROUPS.iter().position(|g| g.0 == "Outcome flags").unwrap()
        );
        let m = Module::parse("/// New.\npub const NEW_THING: i32 = 3;", "test").unwrap();
        let page = constants(&m);
        assert!(
            page.contains("### Other constants")
                && page.contains("| `NEW_THING` | `3` | `i32` | New. |")
        );
    }

    #[test]
    fn parsed_layout_equals_the_compiled_one() {
        use std::mem::{offset_of, size_of};
        use the_game::abi::*;
        let abi = super::super::tests::abi();
        let sizes = [
            ("RobotInfo", size_of::<RobotInfo>()),
            ("State", size_of::<State>()),
            ("TurnRecord", size_of::<TurnRecord>()),
            ("Rules", size_of::<Rules>()),
        ];
        for (name, size) in sizes {
            assert_eq!(abi.record(name).unwrap().size as usize, size, "{name}");
        }
        let offset =
            |rec: &str, field: &str| abi.record(rec).unwrap().field(field).unwrap().offset as usize;
        assert_eq!(offset("State", "opponent"), offset_of!(State, opponent));
        assert_eq!(offset("Rules", "damage"), offset_of!(Rules, damage));
        assert_eq!(
            offset("TurnRecord", "opponent_pos"),
            offset_of!(TurnRecord, opponent_pos)
        );
    }

    #[test]
    fn every_host_call_has_its_fee_constant() {
        let page = host_calls(&super::super::tests::abi());
        assert!(page.contains("| `act` | 1 | 100 | `FUEL_ACT` |"), "{page}");
        assert!(page.contains("| `history` | 3 |"));
    }
}

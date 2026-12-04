//! `docs/generated/rules.md`: every number of the ruleset, as the engine's loader reads it.
//!
//! Values come from `Ruleset::from_toml` (so they are what the engine plays), read out of the `Rules`
//! record at the offsets its ABI source gives, so a new field shows up without a change here. Meanings come
//! from the doc comments of the ABI record `Rules` and of the engine's `Ruleset`. A field with no doc
//! comment gets an empty Meaning cell: document the field and regenerate.

use super::md::{self, code};
use super::source::{Module, Struct};
use crate::util::Result;
use the_game::abi::{bytes_of, ACTION_COUNT, ACTION_NAMES};
use the_game::Ruleset;

/// Tables of the single-number fields of `Rules`, by field name. A field no table claims goes under
/// "Other numbers", so it is never left out.
const SECTIONS: &[(&str, &[&str])] = &[
    ("Arena", &["arena_width", "start_gap"]),
    (
        "Robot",
        &[
            "max_hp",
            "max_energy",
            "energy_regen",
            "block_gain",
            "reboot_turns",
            "reboot_energy",
        ],
    ),
    ("Match", &["max_turns"]),
    ("Costs outside the action table", &["block_fail_cost"]),
];

/// The fields of `Ruleset` shown under "Limits"; the others are `game` (above), `languages` (their own
/// table) and `source` (the text itself).
const LIMITS: [&str; 3] = ["fuel_per_turn", "memory_bytes", "stack_limit"];

pub struct Inputs<'a> {
    pub ruleset: &'a Ruleset,
    pub abi: &'a Module,
    /// `game/engine/src/rules.rs`, which documents `Ruleset`.
    pub engine: &'a Module,
}

/// The fields of the `Rules` record, read from its bytes at the offsets the ABI source gives.
fn values(rules: &the_game::abi::Rules, s: &Struct) -> Result<Vec<Vec<i32>>> {
    let bytes = bytes_of(rules);
    if bytes.len() != s.size as usize {
        return Err(format!(
            "{}: the ABI source says {} bytes, the compiled record has {}",
            s.name,
            s.size,
            bytes.len()
        ));
    }
    s.fields
        .iter()
        .map(|f| {
            if f.ty != "i32" && !f.ty.starts_with("[i32;") {
                return Err(format!(
                    "{}.{}: only i32 fields are supported",
                    s.name, f.name
                ));
            }
            let start = f.offset as usize;
            let end = start + f.size.unwrap_or(0) as usize;
            Ok(bytes[start..end]
                .as_chunks::<4>()
                .0
                .iter()
                .map(|c| i32::from_le_bytes(*c))
                .collect())
        })
        .collect()
}

/// `5` for one number, `[1, 2, 3]` for several.
fn show(v: &[i32]) -> String {
    match v {
        [one] => one.to_string(),
        _ => {
            let items: Vec<String> = v.iter().map(i32::to_string).collect();
            format!("[{}]", items.join(", "))
        }
    }
}

/// The fields of `Rules` that are not per action, in the tables of `SECTIONS` and then "Other numbers".
fn scalars(s: &Struct, vals: &[Vec<i32>]) -> String {
    let mut out = String::new();
    let claimed = |name: &str| SECTIONS.iter().any(|(_, fs)| fs.contains(&name));
    let others: Vec<&str> = s
        .fields
        .iter()
        .zip(vals)
        .filter(|(f, v)| v.len() != ACTION_COUNT && !claimed(&f.name))
        .map(|(f, _)| f.name.as_str())
        .collect();
    let sections = SECTIONS
        .iter()
        .map(|(t, fs)| (*t, fs.to_vec()))
        .chain((!others.is_empty()).then_some(("Other numbers", others)));
    for (title, names) in sections {
        let rows: Vec<Vec<String>> = names
            .iter()
            .filter_map(|n| {
                let i = s.fields.iter().position(|f| f.name == *n)?;
                Some(vec![code(n), show(&vals[i]), s.fields[i].doc.clone()])
            })
            .collect();
        if !rows.is_empty() {
            out += &format!("## {title}\n\n");
            out += &md::table(&["Field", "Value", "Meaning"], &rows);
        }
    }
    out
}

/// One row per action, one column per per-action field (`cost`, `damage`).
fn actions(s: &Struct, vals: &[Vec<i32>]) -> String {
    let cols: Vec<usize> = (0..s.fields.len())
        .filter(|&i| vals[i].len() == ACTION_COUNT)
        .collect();
    let mut header = vec!["Id".to_string(), "Action".to_string()];
    header.extend(cols.iter().map(|&i| s.fields[i].name.clone()));
    let rows: Vec<Vec<String>> = ACTION_NAMES
        .iter()
        .enumerate()
        .map(|(a, name)| {
            let mut row = vec![a.to_string(), code(name)];
            row.extend(cols.iter().map(|&i| vals[i][a].to_string()));
            row
        })
        .collect();
    let mut out = String::from("## Actions\n\n");
    for &i in &cols {
        out += &format!("- `{}`: {}\n", s.fields[i].name, md::cell(&s.fields[i].doc));
    }
    out.push('\n');
    let header: Vec<&str> = header.iter().map(String::as_str).collect();
    out + &md::table(&header, &rows)
}

fn limits(i: &Inputs) -> Result<String> {
    let r = i.ruleset;
    let ruleset = i.engine.record("Ruleset")?;
    let value = |key: &str| match key {
        "fuel_per_turn" => r.fuel_per_turn.to_string(),
        "memory_bytes" => r.memory_bytes.to_string(),
        _ => r.stack_limit.to_string(),
    };
    let rows: Vec<Vec<String>> = LIMITS
        .iter()
        .map(|key| {
            let doc = ruleset.field(key).map_or("", |f| f.doc.as_str());
            vec![code(key), value(key), doc.to_string()]
        })
        .collect();
    Ok(String::from("## Limits\n\n") + &md::table(&["Field", "Value", "Meaning"], &rows))
}

/// `1.5` for 1500 thousandths.
fn milli(m: i32) -> String {
    let (whole, frac) = (m / 1000, m % 1000);
    if frac == 0 {
        format!("x{whole}")
    } else {
        format!("x{whole}.{}", format!("{frac:03}").trim_end_matches('0'))
    }
}

/// The `[[language]]` rows: what a bot of each language gets.
fn languages(r: &Ruleset) -> String {
    let rows: Vec<Vec<String>> = r
        .languages
        .iter()
        .map(|l| {
            vec![
                code(&l.name),
                milli(l.fuel_milli),
                milli(l.memory_milli),
                l.memory_cap(r.memory_bytes).to_string(),
            ]
        })
        .collect();
    let mut out = String::from("## Languages\n\n");
    out += &md::table(&["Language", "Fuel", "Memory", "Memory cap (bytes)"], &rows);
    out += "A bot's language is the `ibc.language` section `ibc build` writes; a module of a language with no \
            row gets the `default` row. The fuel multiplier scales `fuel_per_turn` and the memory multiplier \
            `memory_bytes`.\n\n";
    out
}

pub fn render(i: &Inputs) -> Result<String> {
    let r = i.ruleset;
    let s = i.abi.record("Rules")?;
    let vals = values(&r.game, s)?;
    let mut out =
        md::banner("`rules/duel.toml` (through the engine's `Ruleset`) and `game/abi/src/lib.rs`");
    out += "# Ruleset reference\n\n";
    out += &format!(
        "Ruleset hash `{}`. Every number as the engine loads it. Bots read the same numbers at run time with \
         the `rules` host call (the `Rules` record): never hard-code them. [RULES.md](../RULES.md) explains what they \
         do.\n\n",
        ibc_replay::hash_hex(r.hash())
    );
    out += &actions(s, &vals);
    out += &scalars(s, &vals);
    out += &limits(i)?;
    out += &languages(r);
    Ok(out)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn thousandths_read_as_multipliers() {
        assert_eq!(milli(1000), "x1");
        assert_eq!(milli(1500), "x1.5");
        assert_eq!(milli(2250), "x2.25");
    }

    #[test]
    fn every_ruleset_field_has_a_place_on_the_page() {
        let engine = super::super::tests::engine();
        let shown = ["game", "languages", "source"];
        for f in &engine.record("Ruleset").unwrap().fields {
            assert!(
                shown.contains(&f.name.as_str()) || LIMITS.contains(&f.name.as_str()),
                "Ruleset.{} is not on the rules page (xtask/src/docs/rules.rs)",
                f.name
            );
        }
    }
}

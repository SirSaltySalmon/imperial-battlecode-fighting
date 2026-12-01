//! The ruleset: every tunable number of the game, parsed from `rules/duel.toml`. A balance change is a
//! change to that file. Bots read the same numbers through the `rules` host call.
//!
//! Parsing is strict: every key must be present and no other key may be, so a typo in the file is an error
//! instead of a silent default.

use ibc_abi::{
    Rules as AbiRules, ACTION_COUNT, ACTION_NAMES, A_ATTACK, A_BLOCK, A_CHARGED_ATTACK,
    A_CHARGED_FEINT, A_FEINT,
};
use ibc_game::limits::{self, LanguageRules, Limits, RawRow};
use ibc_game::Fnv;
use toml::{Table, Value};

/// The name of the one source a replay carries (`ibc_game::Rules::sources`).
pub const SOURCE: &str = "duel";

/// The actions that do damage, as `[damage]` names them.
const DAMAGING: [i32; 4] = [A_ATTACK, A_FEINT, A_CHARGED_ATTACK, A_CHARGED_FEINT];

/// The actions that can take energy from the opponent, as `[drain]` names them.
const DRAINING: [i32; 5] = [
    A_ATTACK,
    A_FEINT,
    A_CHARGED_ATTACK,
    A_CHARGED_FEINT,
    A_BLOCK,
];

#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Ruleset {
    /// The numbers of the game, in the record bots read.
    pub game: AbiRules,
    /// Fuel each bot gets every turn, before its language's multiplier.
    pub fuel_per_turn: u64,
    /// Most linear memory a bot's wasm instance may have, in bytes. Enforced by the runner.
    pub memory_bytes: i32,
    /// Deepest call stack a bot may build, in stack units. Enforced by the runner.
    pub stack_limit: u32,
    /// Per-language allowances, sorted by name.
    pub languages: Vec<LanguageRules>,
    /// The text these rules were parsed from. Stale if a field above was changed after parsing (tests do
    /// that); `hash()` is the identity.
    pub source: String,
}

/// The table `name` of `root`, with exactly the keys `keys`.
fn table<'a>(root: &'a Table, name: &str, keys: &[&str]) -> Result<&'a Table, String> {
    let t = root
        .get(name)
        .and_then(Value::as_table)
        .ok_or_else(|| format!("missing table [{name}]"))?;
    if let Some(extra) = t.keys().find(|k| !keys.contains(&k.as_str())) {
        return Err(format!("[{name}] has an unknown key `{extra}`"));
    }
    Ok(t)
}

/// The integer `key` of table `name`, within `min..=max`.
fn int(t: &Table, name: &str, key: &str, min: i64, max: i64) -> Result<i64, String> {
    let v = t
        .get(key)
        .and_then(Value::as_integer)
        .ok_or_else(|| format!("[{name}] needs an integer `{key}`"))?;
    if !(min..=max).contains(&v) {
        return Err(format!("[{name}] {key} = {v} is outside {min}..={max}"));
    }
    Ok(v)
}

/// One `[[language]]` row as written.
fn language_row(row: &Value) -> Result<RawRow<'_>, String> {
    let t = row.as_table().ok_or("every [[language]] must be a table")?;
    let int = |key: &str| t.get(key).and_then(Value::as_integer);
    Ok(RawRow {
        name: t.get("name").and_then(Value::as_str).unwrap_or(""),
        fuel_milli: int("fuel_milli"),
        memory_milli: int("memory_milli"),
    })
}

impl Ruleset {
    /// The ruleset compiled into this engine build.
    pub fn builtin() -> Ruleset {
        Ruleset::from_toml(include_str!("../../../rules/duel.toml"))
            .expect("the built-in ruleset parses")
    }

    pub fn from_toml(text: &str) -> Result<Ruleset, String> {
        const TOP: [&str; 8] = [
            "arena", "robot", "match", "cost", "damage", "drain", "limits", "language",
        ];
        const BIG: i64 = 1_000_000;
        let root: Table = text.parse().map_err(|e| format!("rules: {e}"))?;
        if let Some(extra) = root.keys().find(|k| !TOP.contains(&k.as_str())) {
            return Err(format!("rules: unknown table [{extra}]"));
        }
        let arena = table(&root, "arena", &["width", "start_gap"])?;
        let robot = table(
            &root,
            "robot",
            &[
                "max_hp",
                "max_energy",
                "energy_regen",
                "block_gain",
                "reboot_turns",
                "reboot_energy",
            ],
        )?;
        let matches = table(&root, "match", &["max_turns"])?;
        let mut cost_keys = ACTION_NAMES.to_vec();
        cost_keys.push("block_fail");
        let cost_t = table(&root, "cost", &cost_keys)?;
        let damage_keys = DAMAGING.map(|a| ACTION_NAMES[a as usize]);
        let damage_t = table(&root, "damage", &damage_keys)?;
        let drain_keys = DRAINING.map(|a| ACTION_NAMES[a as usize]);
        let drain_t = table(&root, "drain", &drain_keys)?;
        let lim = table(
            &root,
            "limits",
            &["fuel_per_turn", "memory_bytes", "stack_limit"],
        )?;

        let width = int(arena, "arena", "width", 3, 1000)?;
        let start_gap = int(arena, "arena", "start_gap", 0, width - 2)?;
        if (width - start_gap) % 2 != 0 {
            return Err(
                "[arena] width and start_gap must both be even or both be odd, so that the robots \
                 start the same distance from their walls"
                    .into(),
            );
        }
        let max_energy = int(robot, "robot", "max_energy", 1, BIG)?;
        let mut cost = [0; ACTION_COUNT];
        for (c, name) in cost.iter_mut().zip(ACTION_NAMES) {
            *c = int(cost_t, "cost", name, 0, BIG)? as i32;
        }
        if cost[A_BLOCK as usize] != 0 {
            return Err("[cost] block must be 0: a block is paid for only when it fails".into());
        }
        let mut damage = [0; ACTION_COUNT];
        for a in DAMAGING {
            damage[a as usize] = int(damage_t, "damage", ACTION_NAMES[a as usize], 0, BIG)? as i32;
        }
        let mut drain = [0; ACTION_COUNT];
        for a in DRAINING {
            drain[a as usize] = int(drain_t, "drain", ACTION_NAMES[a as usize], 0, BIG)? as i32;
        }
        let rows = match root.get("language") {
            None => Vec::new(),
            Some(v) => v
                .as_array()
                .ok_or("rules: `language` must be [[language]] tables")?
                .iter()
                .map(language_row)
                .collect(),
        };
        Ok(Ruleset {
            game: AbiRules {
                arena_width: width as i32,
                start_gap: start_gap as i32,
                max_hp: int(robot, "robot", "max_hp", 1, BIG)? as i32,
                max_energy: max_energy as i32,
                energy_regen: int(robot, "robot", "energy_regen", 0, BIG)? as i32,
                max_turns: int(matches, "match", "max_turns", 1, 100_000)? as i32,
                reboot_turns: int(robot, "robot", "reboot_turns", 1, 1000)? as i32,
                reboot_energy: int(robot, "robot", "reboot_energy", 1, max_energy)? as i32,
                block_fail_cost: int(cost_t, "cost", "block_fail", 0, BIG)? as i32,
                cost,
                damage,
                block_gain: int(robot, "robot", "block_gain", 0, BIG)? as i32,
                drain,
            },
            fuel_per_turn: int(lim, "limits", "fuel_per_turn", 1, 1 << 40)? as u64,
            memory_bytes: int(lim, "limits", "memory_bytes", 65536, i32::MAX as i64)? as i32,
            stack_limit: int(lim, "limits", "stack_limit", 1, u32::MAX as i64)? as u32,
            languages: limits::parse(rows).map_err(|e| format!("rules: {e}"))?,
            source: text.to_string(),
        })
    }

    /// Hash of every number here. Part of a match's identity.
    pub fn hash(&self) -> u64 {
        let mut h = Fnv::new();
        h.bytes(ibc_abi::bytes_of(&self.game));
        h.u64(self.fuel_per_turn);
        h.i32(self.memory_bytes);
        h.u64(self.stack_limit as u64);
        limits::hash(&self.languages, &mut h);
        h.finish()
    }

    pub fn limits(&self) -> Limits {
        Limits {
            languages: self.languages.clone(),
            memory_bytes: self.memory_bytes,
            stack_limit: self.stack_limit,
        }
    }
}

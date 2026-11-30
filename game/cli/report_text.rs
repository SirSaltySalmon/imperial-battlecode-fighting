//! A `Report` as text for people and coding agents, or as one JSON object (`--json`). Computing it is
//! `report.rs`.

use super::report::{action_name, outcome_names, FuelTotals, Report, RobotTotals, TurnRow};
use serde_json::{json, Map, Value};
use the_game::abi::{ACTION_NAMES, OUTCOME_NAMES};

/// Rows of cells as left-aligned columns two spaces apart, without trailing spaces.
pub fn table(rows: &[Vec<String>]) -> String {
    let cols = rows.iter().map(Vec::len).max().unwrap_or(0);
    let width = |c: usize| {
        rows.iter()
            .filter_map(|r| r.get(c))
            .map(|s| s.chars().count())
            .max()
            .unwrap_or(0)
    };
    let widths: Vec<usize> = (0..cols).map(width).collect();
    let mut out = String::new();
    for row in rows {
        let line: Vec<String> = row
            .iter()
            .zip(&widths)
            .map(|(cell, w)| format!("{cell:<w$}"))
            .collect();
        out.push_str(line.join("  ").trim_end());
        out.push('\n');
    }
    out
}

fn pair<T: std::fmt::Display>(v: [T; 2]) -> String {
    format!("{}/{}", v[0], v[1])
}

/// What happened to one robot: its outcome flags, `-` for none, and `FAULT` on the turn its bot crashed.
fn happened(row: &TurnRow, i: usize) -> String {
    let mut names = outcome_names(row.outcomes[i]);
    if row.fault[i] {
        names.push("FAULT");
    }
    match names.is_empty() {
        true => "-".into(),
        false => names.join(","),
    }
}

/// Energy after the turn, with the reboot turns left: `0r2` is 0 energy and two turns of reboot to come.
fn energy(row: &TurnRow, i: usize) -> String {
    match row.reboot[i] {
        0 => row.energy[i].to_string(),
        r => format!("{}r{r}", row.energy[i]),
    }
}

/// Fuel used this turn; `!` when the budget ran out, `?` when the replay has no record.
fn fuel(row: &TurnRow, i: usize) -> String {
    match (row.fuel[i], row.out_of_fuel[i]) {
        (Some(f), true) => format!("{f}!"),
        (Some(f), false) => f.to_string(),
        (None, _) => "?".into(),
    }
}

fn turn_table(r: &Report) -> String {
    let [a, b] = r.labels;
    let head = [
        "turn".to_string(),
        format!("{a} action"),
        format!("{a} outcome"),
        format!("{b} action"),
        format!("{b} outcome"),
        "dmg".into(),
        "pos".into(),
        "hp".into(),
        "energy".into(),
        "fuel".into(),
    ];
    let mut rows = vec![head.to_vec()];
    for t in &r.turns {
        rows.push(vec![
            t.turn.to_string(),
            action_name(t.actions[0]).into(),
            happened(t, 0),
            action_name(t.actions[1]).into(),
            happened(t, 1),
            pair(t.damage),
            pair(t.pos),
            pair(t.hp),
            pair([energy(t, 0), energy(t, 1)]),
            pair([fuel(t, 0), fuel(t, 1)]),
        ]);
    }
    table(&rows)
}

/// "a (random) wins by KO after 57 turns, HP 34-0"
fn result_line(r: &Report) -> String {
    let who = |i: usize| format!("{} ({})", r.labels[i], r.bots[i]);
    let hp = format!("HP {}-{}", r.hp[0], r.hp[1]);
    let winner = r.labels.iter().position(|l| *l == r.winner);
    match (r.end.as_str(), winner) {
        ("double_ko", _) => format!("draw: both knocked out on turn {}", r.played - 1),
        ("ko", Some(w)) => format!("{} wins by KO on turn {}, {hp}", who(w), r.played - 1),
        ("turn_limit", Some(w)) => format!("{} wins on HP after {} turns, {hp}", who(w), r.played),
        ("turn_limit", None) => format!("draw on HP after {} turns, {hp}", r.played),
        _ => format!("unfinished after {} turns, {hp}", r.played),
    }
}

fn fuel_cells(f: &Option<FuelTotals>) -> [String; 3] {
    match f {
        Some(f) => [
            format!("{} / {}", f.p50, f.p99),
            f.max.to_string(),
            f.out_of_fuel_turns.to_string(),
        ],
        None => ["?".into(), "?".into(), "?".into()],
    }
}

fn totals_table(r: &Report) -> String {
    let [a, b] = &r.robots;
    let who = |i: usize| format!("{} ({})", r.labels[i], r.bots[i]);
    let mut rows = vec![vec![String::new(), who(0), who(1)]];
    let mut row = |name: &str, x: String, y: String| rows.push(vec![name.to_string(), x, y]);
    row("chose:", String::new(), String::new());
    for (id, name) in ACTION_NAMES.iter().enumerate() {
        row(name, a.actions[id].to_string(), b.actions[id].to_string());
    }
    row("turns with outcome:", String::new(), String::new());
    for (bit, name) in OUTCOME_NAMES.iter().enumerate() {
        row(
            name,
            a.outcomes[bit].to_string(),
            b.outcomes[bit].to_string(),
        );
    }
    row(
        "damage dealt",
        a.damage_dealt.to_string(),
        b.damage_dealt.to_string(),
    );
    row(
        "damage taken",
        a.damage_taken.to_string(),
        b.damage_taken.to_string(),
    );
    let [fa, fb] = [fuel_cells(&a.fuel), fuel_cells(&b.fuel)];
    let labels = [
        "fuel per turn p50 / p99",
        "fuel max turn",
        "out-of-fuel turns",
    ];
    for (k, label) in labels.iter().enumerate() {
        row(label, fa[k].clone(), fb[k].clone());
    }
    row("faults", a.faults.to_string(), b.faults.to_string());
    table(&rows)
}

/// The whole report as text: a legend, the turn table, the result and the totals.
pub fn text(r: &Report) -> String {
    let mut out = format!(
        "{} ({}) vs {} ({}), seed {}\n",
        r.labels[0], r.bots[0], r.labels[1], r.bots[1], r.seed
    );
    out.push_str(
        "dmg is damage taken this turn; pos, hp and energy are after the turn (0r2: rebooting, 2 turns \
         left); fuel ! means the bot ran out\n\n",
    );
    if r.turns.is_empty() {
        out.push_str("(no turns in the range asked for)\n");
    } else {
        out.push_str(&turn_table(r));
    }
    out.push('\n');
    out.push_str(&result_line(r));
    out.push_str("\n\n");
    out.push_str(&totals_table(r));
    out
}

fn named<T: Copy + Into<Value>>(names: &[&str], counts: &[T]) -> Value {
    let map: Map<String, Value> = names
        .iter()
        .zip(counts)
        .map(|(n, c)| (n.to_string(), (*c).into()))
        .collect();
    Value::Object(map)
}

fn robot_json(t: &RobotTotals) -> Value {
    json!({
        "actions": named(&ACTION_NAMES, &t.actions),
        "outcomes": named(&OUTCOME_NAMES, &t.outcomes),
        "damage_dealt": t.damage_dealt,
        "damage_taken": t.damage_taken,
        "fuel": t.fuel.as_ref().map(|f| json!({
            "p50": f.p50, "p90": f.p90, "p99": f.p99, "max": f.max,
            "out_of_fuel_turns": f.out_of_fuel_turns,
        })),
        "faults": t.faults,
    })
}

fn turn_json(t: &TurnRow) -> Value {
    json!({
        "turn": t.turn,
        "actions": t.actions.map(action_name),
        "outcomes": t.outcomes.map(outcome_names),
        "damage": t.damage,
        "pos": t.pos,
        "hp": t.hp,
        "energy": t.energy,
        "reboot": t.reboot,
        "fuel": t.fuel,
        "out_of_fuel": t.out_of_fuel,
        "fault": t.fault,
    })
}

/// The report as one JSON object (`docs/PARTICIPANTS.md` describes it). Every pair is in `labels` order.
pub fn json(r: &Report) -> Value {
    json!({
        "labels": r.labels,
        "perspective": r.perspective.map(|s| ["a", "b"][s as usize]),
        "bots": r.bots,
        "seed": r.seed,
        "winner": r.winner,
        "end": r.end,
        "turns_played": r.played,
        "hp": r.hp,
        "turns": r.turns.iter().map(turn_json).collect::<Vec<_>>(),
        "robots": r.robots.iter().map(robot_json).collect::<Vec<_>>(),
    })
}

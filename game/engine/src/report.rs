//! The match as JSON, for viewers and tools: one frame per turn, the end-of-match summary, and the rules.
//! `docs/REPLAY.md` documents these objects. The text is built by hand so that its bytes are the same in
//! every build (the browser engine must produce exactly the frames the native one does).

use crate::{Match, Ruleset, Turn};
use ibc_abi::{
    ACTION_COUNT, ACTION_NAMES, OUTCOME_NAMES, O_ADVANCED, O_BLOCKED, O_BLOCK_FAILED, O_HIT,
    O_KNOCKED_BACK, O_LANDED, O_MOVED, O_MOVE_BLOCKED, O_REBOOTING, O_REBOOT_START, O_UNAFFORDABLE,
    O_WAS_BLOCKED, O_WHIFFED,
};
use std::fmt::Display;

fn pair<T: Display>(v: [T; 2]) -> String {
    format!("[{},{}]", v[0], v[1])
}

fn list<T: Display>(items: impl IntoIterator<Item = T>) -> String {
    let items: Vec<String> = items.into_iter().map(|v| v.to_string()).collect();
    format!("[{}]", items.join(","))
}

fn names(names: &[&str]) -> String {
    list(names.iter().map(|n| format!("\"{n}\"")))
}

fn opt(v: Option<i32>) -> String {
    v.map_or("null".into(), |v| v.to_string())
}

/// The turn that was just played, as the frame after it carries it.
fn turn_json(index: usize, t: &Turn) -> String {
    format!(
        "{{\"turn\":{index},\"actions\":{},\"outcomes\":{},\"damage\":{},\"from\":{},\"to\":{}}}",
        pair(t.actions),
        pair(t.outcomes),
        pair(t.damage),
        pair(t.from),
        pair(t.to)
    )
}

/// The state before turn `turn` is played, and in `last` the turn that led to it (`null` at the start):
///
/// ```json
/// {"turn":3,"width":9,"finished":false,"winner":null,
///  "robots":[{"pos":3,"hp":100,"energy":82,"reboot":0,"faulted":false}, ...],
///  "last":{"turn":2,"actions":[1,2],"outcomes":[128,64],"damage":[0,0],"from":[3,4],"to":[3,4]}}
/// ```
///
/// Actions are `A_*` ids and outcomes `O_*` flag sets of the ABI; `rules` gives their names.
pub fn frame(m: &Match) -> String {
    let robots = (0..2).map(|i| {
        let r = &m.robots()[i];
        format!(
            "{{\"pos\":{},\"hp\":{},\"energy\":{},\"reboot\":{},\"faulted\":{}}}",
            r.pos, r.hp, r.energy, r.reboot, m.faulted[i]
        )
    });
    let last = match m.log().last() {
        Some(t) => turn_json(m.log().len() - 1, t),
        None => "null".into(),
    };
    format!(
        "{{\"turn\":{},\"width\":{},\"finished\":{},\"winner\":{},\"robots\":{},\"last\":{last}}}",
        m.turn(),
        m.rules.game.arena_width,
        m.finished(),
        opt(m.winner()),
        list(robots)
    )
}

/// How the match ended.
fn end(m: &Match) -> &'static str {
    let down = m.robots().map(|r| r.hp == 0);
    match (m.finished(), down) {
        (false, _) => "unfinished",
        (true, [true, true]) => "double_ko",
        (true, [false, false]) => "turn_limit",
        (true, _) => "ko",
    }
}

/// End-of-match statistics: how it ended, and per robot how often it chose each action and how often each
/// thing happened to it.
///
/// ```json
/// {"end":"ko","turns":57,"hp":[34,0],
///  "robots":[{"actions":{"idle":3,"attack":20,...},"landed":14,"hit":9,...,"damage_dealt":100,
///             "damage_taken":66}, ...]}
/// ```
pub fn summary(m: &Match) -> String {
    const COUNTED: [(&str, i32); 13] = [
        ("landed", O_LANDED),
        ("hit", O_HIT),
        ("blocked", O_BLOCKED),
        ("was_blocked", O_WAS_BLOCKED),
        ("whiffed", O_WHIFFED),
        ("block_failed", O_BLOCK_FAILED),
        ("unaffordable", O_UNAFFORDABLE),
        ("turns_rebooting", O_REBOOTING),
        ("reboots", O_REBOOT_START),
        ("knocked_back", O_KNOCKED_BACK),
        ("advanced", O_ADVANCED),
        ("moved", O_MOVED),
        ("move_blocked", O_MOVE_BLOCKED),
    ];
    let robots = (0..2).map(|i| {
        let mut actions = [0u32; ACTION_COUNT];
        let mut counts = [0u32; COUNTED.len()];
        let mut damage = [0i32; 2];
        for t in m.log() {
            actions[t.actions[i] as usize] += 1;
            for (count, (_, flag)) in counts.iter_mut().zip(COUNTED) {
                *count += (t.outcomes[i] & flag != 0) as u32;
            }
            damage[0] += t.damage[1 - i];
            damage[1] += t.damage[i];
        }
        let actions: Vec<String> = ACTION_NAMES
            .iter()
            .zip(actions)
            .map(|(name, n)| format!("\"{name}\":{n}"))
            .collect();
        let counts: Vec<String> = COUNTED
            .iter()
            .zip(counts)
            .map(|((name, _), n)| format!("\"{name}\":{n}"))
            .collect();
        format!(
            "{{\"actions\":{{{}}},{},\"damage_dealt\":{},\"damage_taken\":{}}}",
            actions.join(","),
            counts.join(","),
            damage[0],
            damage[1]
        )
    });
    format!(
        "{{\"end\":\"{}\",\"turns\":{},\"hp\":{},\"robots\":{}}}",
        end(m),
        m.turn(),
        pair(m.robots().map(|r| r.hp)),
        list(robots)
    )
}

/// The rules as one JSON object: every number of the game, the fuel and memory limits, and the names of
/// the action ids and outcome flag bits.
pub fn rules(rules: &Ruleset) -> String {
    let g = &rules.game;
    format!(
        "{{\"arena_width\":{},\"start_gap\":{},\"max_hp\":{},\"max_energy\":{},\"energy_regen\":{},\
         \"max_turns\":{},\"reboot_turns\":{},\"reboot_energy\":{},\"block_fail_cost\":{},\"block_gain\":{},\
         \"cost\":{},\"damage\":{},\"drain\":{},\"fuel_per_turn\":{},\"memory_bytes\":{},\"stack_limit\":{},\"actions\":{},\
         \"outcomes\":{}}}",
        g.arena_width,
        g.start_gap,
        g.max_hp,
        g.max_energy,
        g.energy_regen,
        g.max_turns,
        g.reboot_turns,
        g.reboot_energy,
        g.block_fail_cost,
        g.block_gain,
        list(g.cost),
        list(g.damage),
        list(g.drain),
        rules.fuel_per_turn,
        rules.memory_bytes,
        rules.stack_limit,
        names(&ACTION_NAMES),
        names(&OUTCOME_NAMES)
    )
}

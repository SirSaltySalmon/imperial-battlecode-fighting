//! Duel behind the platform's seam: `ibc_game::Game` for `Match`, `ibc_game::Rules` for `Ruleset`, and the
//! host call table the runner registers as wasm imports.
//!
//! An input is one byte, the action id, and always public: a replay records every accepted `act`.

use crate::rules::SOURCE;
use crate::{Match, Ruleset};
use ibc_abi::{
    Host, ACTION_NAMES, ERR_BAD_PTR, FUEL_ACT, FUEL_HISTORY, FUEL_IOV, FUEL_RANDOM, FUEL_RULES,
    FUEL_STATE, OK,
};
use ibc_game::limits::Limits;
use ibc_game::{DebugDraw, Game, Guest, HostCall, RecordedInput, Rules, StateHashes};

impl Rules for Ruleset {
    fn builtin() -> Ruleset {
        Ruleset::builtin()
    }

    fn hash(&self) -> u64 {
        Ruleset::hash(self)
    }

    fn limits(&self) -> Limits {
        Ruleset::limits(self)
    }

    fn sources(&self) -> Vec<(String, String)> {
        vec![(SOURCE.to_string(), self.source.clone())]
    }

    fn from_sources(sources: &[(&str, &str)]) -> Result<Ruleset, String> {
        match sources {
            [(SOURCE, text)] => Ruleset::from_toml(text),
            _ => Err(format!("the rules are one source named {SOURCE:?}")),
        }
    }
}

static HOST_CALLS: [HostCall<Match>; 4] = [
    HostCall {
        name: "state",
        arity: 2,
        fuel: FUEL_STATE,
        handler: |m, robot, a, guest| write(guest, a[0], a[1], |out| m.state(robot, out)),
    },
    HostCall {
        name: "history",
        arity: 3,
        fuel: FUEL_HISTORY,
        handler: |m, robot, a, guest| write(guest, a[1], a[2], |out| m.history(robot, a[0], out)),
    },
    HostCall {
        name: "rules",
        arity: 2,
        fuel: FUEL_RULES,
        handler: |m, _, a, guest| write(guest, a[0], a[1], |out| Host::rules(m, out)),
    },
    HostCall {
        name: "act",
        arity: 1,
        fuel: FUEL_ACT,
        handler: |m, robot, a, _| m.act(robot, a[0]),
    },
];

/// A record call: stage the record in the scratch buffer, then copy at most `cap` bytes of it to `ptr`.
/// Returns the bytes written, or the error of `fill` or `ERR_BAD_PTR`.
fn write(guest: &mut Guest<'_>, ptr: i32, cap: i32, fill: impl FnOnce(&mut Vec<u8>) -> i32) -> i32 {
    let code = fill(guest.scratch);
    if code < 0 {
        return code;
    }
    let n = guest.scratch.len().min(cap as u32 as usize);
    if !guest.memory.write(ptr as u32, &guest.scratch[..n]) {
        return ERR_BAD_PTR;
    }
    n as i32
}

/// The action a recorded input holds.
fn decode(data: &[u8]) -> Result<i32, String> {
    match data {
        [action] if (*action as usize) < ACTION_NAMES.len() => Ok(*action as i32),
        _ => Err("an input is one byte, an action id".into()),
    }
}

impl Game for Match {
    const ENGINE_VERSION: &'static str = crate::ENGINE_VERSION;
    const ABI_VERSION: u32 = ibc_abi::ABI_VERSION;
    const IMPORT_MODULE: &'static str = ibc_abi::IMPORT_MODULE;
    const OK: i32 = OK;
    const ERR_BAD_PTR: i32 = ERR_BAD_PTR;
    const FUEL_IOV: u64 = FUEL_IOV;
    const FUEL_RANDOM: u64 = FUEL_RANDOM;

    type Rules = Ruleset;

    /// Duel has no scenarios: the only one is the empty text.
    fn scenario_hash(text: &str) -> Result<u64, String> {
        if text.trim().is_empty() {
            Ok(0)
        } else {
            Err("Duel has no maps: run it without a scenario".into())
        }
    }

    fn new(rules: Ruleset, scenario: &str, _seed: u64) -> Result<Match, String> {
        Match::scenario_hash(scenario)?;
        Ok(Match::new(rules))
    }

    fn host_calls() -> &'static [HostCall<Match>] {
        &HOST_CALLS
    }

    fn unit_count(&self) -> u32 {
        2
    }

    fn unit_team(&self, unit: u32) -> i32 {
        (unit >= 1) as i32
    }

    fn turn_order(&self) -> Vec<u32> {
        vec![0, 1]
    }

    fn fuel_budget(&self, _unit: u32) -> u64 {
        self.rules.fuel_per_turn
    }

    fn tick(&self) -> u32 {
        self.turn()
    }

    fn step(&mut self) {
        Match::step(self)
    }

    fn finished(&self) -> bool {
        Match::finished(self)
    }

    fn winner(&self) -> Option<i32> {
        Match::winner(self)
    }

    /// Each robot's HP.
    fn score(&self) -> [i32; 2] {
        self.robots().map(|r| r.hp)
    }

    fn state_hash(&self) -> u64 {
        self.state_hashes().combined()
    }

    fn state_hashes(&self) -> StateHashes {
        Match::state_hashes(self)
    }

    fn take_recorded(&mut self) -> Vec<RecordedInput> {
        std::mem::take(&mut self.recorded)
    }

    fn apply_recorded(&mut self, unit: u32, private: bool, data: &[u8]) -> Result<(), String> {
        if private {
            return Err("Duel has no private inputs".into());
        }
        match self.choose(unit, decode(data)?) {
            OK => Ok(()),
            e => Err(format!(
                "refused with error {e} where it was recorded as accepted"
            )),
        }
    }

    /// `["act", "<action name>"]`.
    fn recorded_json(data: &[u8]) -> Result<String, String> {
        Ok(format!(
            "[\"act\",\"{}\"]",
            ACTION_NAMES[decode(data)? as usize]
        ))
    }

    fn fault(&mut self, unit: u32) {
        Match::fault(self, unit)
    }

    /// Duel has no debug drawings.
    fn take_debug(&mut self) -> Vec<DebugDraw> {
        Vec::new()
    }

    fn frame_json(&self) -> String {
        crate::report::frame(self)
    }

    fn summary_json(&self) -> String {
        crate::report::summary(self)
    }
}

//! The game this `ibc` plays, Duel, as the rest of the CLI sees it. This directory is the CLI's game module:
//! `apps/cli` compiles it in (`#[path]` in its main.rs, the kit list in its build.rs), and reaches it only
//! through what this file declares: the game itself (`TheGame`, driven through `ibc_game::Game`), its own
//! commands, the routes it adds to `ibc view` and its participant kit. A fork for another game writes this
//! file for its own game, with the same items (docs/FORKING.md), and replaces the rest of the directory.

#[cfg(test)]
mod cpp_sdk_tests;
mod participant_kit;
mod report;
mod report_text;
mod rules_text;

pub use participant_kit::{
    bot_files, cpp_headers, default_map, doc_files, maps, python_prelude, python_runtime,
    sdk_files, starting_files, Template, GUIDE, MAP_EXT, SDK_CRATES, SDK_DIRS,
};

use crate::view::{Request, Response};
use std::path::{Path, PathBuf};

/// The game: `the-game` in the workspace's Cargo.toml.
pub type TheGame = the_game::Entry;

/// The game's own commands, beside the platform's.
#[derive(clap::Subcommand)]
pub enum Command {
    /// Print the rules of this build: action costs and damage, arena, HP, energy, reboot, turn limit, fuel
    /// and memory limits, language multipliers
    Rules {
        /// Print the rules as one JSON object instead
        #[arg(long)]
        json: bool,
    },
    /// Re-simulate a replay and print it turn by turn (actions, outcomes, damage, positions, HP, energy,
    /// fuel), then the totals of the match
    Report {
        /// The replay; `ibc run` writes out/run/replay.ibcr by default
        #[arg(default_value = "out/run/replay.ibcr")]
        replay: PathBuf,
        /// Print one JSON object instead of tables
        #[arg(long)]
        json: bool,
        /// Only these turns of the table, both included: A..B, A.., ..B or N (the totals stay whole)
        #[arg(long, value_parser = report::parse_turns)]
        turns: Option<std::ops::RangeInclusive<u32>>,
        /// Tell it from one robot's side: its columns are `me`, the other's `opponent`
        #[arg(long, value_enum)]
        perspective: Option<report::Side>,
    },
}

pub fn run(command: Command) -> anyhow::Result<()> {
    match command {
        Command::Rules { json } => {
            let rules = the_game::Ruleset::builtin();
            match json {
                true => println!("{}", the_game::rules_json(&rules)),
                false => print!("{}", rules_text::text(&rules)),
            }
        }
        Command::Report {
            replay,
            json,
            turns,
            perspective,
        } => {
            if !replay.exists() {
                anyhow::bail!(
                    "{}: no such replay (play a match with `ibc run`, or name a replay file)",
                    replay.display()
                );
            }
            let r = crate::load_replay(&replay)?;
            let report = report::build(&r, turns, perspective)
                .map_err(|e| anyhow::anyhow!("{}: {e}", replay.display()))?;
            match json {
                true => println!("{}", report_text::json(&report)),
                false => print!("{}", report_text::text(&report)),
            }
        }
    }
    Ok(())
}

/// The name a scenario gives itself, for listings. Duel has no scenarios.
pub fn scenario_name(_text: &str) -> String {
    String::new()
}

/// Duel adds no options to `ibc view`.
#[derive(clap::Args, Debug)]
pub struct ViewArgs {}

/// Duel adds no routes to `ibc view`.
#[derive(Default)]
pub struct ViewRoutes;

impl ViewRoutes {
    pub fn new(_args: &ViewArgs, _root: &Path) -> anyhow::Result<ViewRoutes> {
        Ok(ViewRoutes)
    }

    /// The page to open instead of the viewer, if any.
    pub fn page(&self) -> Option<&'static str> {
        None
    }

    /// What to tell the user once the server is up.
    pub fn notes(&self) -> Vec<String> {
        Vec::new()
    }

    pub fn get(&self, _path: &str) -> Option<Response> {
        None
    }

    pub fn post(&self, _request: &Request) -> Option<Response> {
        None
    }
}

//! The game this `ibc` plays, Duel, as the rest of the CLI sees it. This directory is the CLI's game module:
//! `apps/cli` compiles it in (`#[path]` in its main.rs, the kit list in its build.rs), and reaches it only
//! through what this file declares: the game itself (`TheGame`, driven through `ibc_game::Game`), its own
//! commands, the routes it adds to `ibc view` and its participant kit. A fork for another game writes this
//! file for its own game, with the same items (docs/FORKING.md), and replaces the rest of the directory.

#[cfg(test)]
mod cpp_sdk_tests;
mod participant_kit;

pub use participant_kit::{
    bot_files, cpp_headers, default_map, doc_files, maps, sdk_files, starting_files, Template,
    GUIDE, MAP_EXT, SDK_CRATES, SDK_DIRS,
};

use crate::view::{Request, Response};
use std::path::Path;

/// The game: `the-game` in the workspace's Cargo.toml.
pub type TheGame = the_game::Entry;

/// The game's own commands, beside the platform's.
#[derive(clap::Subcommand)]
pub enum Command {
    /// Print the rules of this build as JSON: every number of the game, the fuel and memory limits
    Rules,
}

pub fn run(command: Command) -> anyhow::Result<()> {
    match command {
        Command::Rules => println!("{}", the_game::rules_json(&the_game::Ruleset::builtin())),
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

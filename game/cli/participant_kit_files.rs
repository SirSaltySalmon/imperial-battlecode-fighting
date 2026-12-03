// The game's part of the participant kit, as `build.rs` packs it: not a module, `build.rs` reads it with
// `include!`. `participant_kit.rs` turns these files into what `ibc init` and `ibc new` write.

/// (directory relative to the repo root, file pattern), as `build.rs` documents the patterns: the Rust SDK
/// and the ABI crate it depends on, the C++ header, the participant docs and the ruleset they link to, and
/// the starter bots. Python: the SDK's README, its runtime and the vendored pocketpy, which `ibc build`
/// compiles.
const GAME_KIT: &[(&str, &str)] = &[
    ("sdk/rust", "Cargo.toml"),
    ("sdk/rust", "README.md"),
    ("sdk/rust/src", "**/*.rs"),
    ("game/abi", "Cargo.toml"),
    ("game/abi/src", "**/*.rs"),
    ("sdk/cpp", "*.h"),
    ("sdk/cpp", "README.md"),
    ("docs", "RULES.md"),
    ("docs", "ABI.md"),
    ("docs", "PARTICIPANTS.md"),
    ("rules", "*.toml"),
    ("game/cli/templates", "**"),
    ("bots/rust-starter", "Cargo.toml"),
    ("bots/rust-starter/src", "*.rs"),
    ("bots/cpp-starter", "compile_flags.txt"),
    ("bots/cpp-starter/src", "*.cpp"),
    ("sdk/python", "README.md"),
    ("sdk/python/runtime", "**"),
    ("sdk/python/vendor", "**"),
    ("bots/py-starter/src", "*.py"),
];

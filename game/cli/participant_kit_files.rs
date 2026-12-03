// The game's part of the participant kit, as `build.rs` packs it: not a module, `build.rs` reads it with
// `include!`. `participant_kit.rs` turns these files into what `ibc init` and `ibc new` write.

/// (directory relative to the repo root, file pattern), as `build.rs` documents the patterns: the Rust SDK
/// and the ABI crate it depends on, the C++ header, the participant docs and the ruleset they link to, the
/// reference bots the `example` templates come from, and the bot templates. Python: the SDK's README and the
/// Python half of the `ibc` module, to read, and pocketpy's licence, which every Python bot carries (the
/// runtime itself is prebuilt: `python_runtime`).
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
    ("bots/bulwark/src", "*.rs"),
    ("bots/cpp-starter/src", "*.cpp"),
    ("game/cli/templates", "**"),
    ("sdk/python", "README.md"),
    ("sdk/python/runtime", "ibc.py"),
    ("sdk/python/vendor", "LICENSE"),
    ("bots/py-starter/src", "*.py"),
];

//! `ibc-coordinator`: the platform's coordinator (`ibc_coordinator::cli`) running a ladder of the game this
//! build links (`the-game` in the workspace's Cargo.toml).

use ibc_game::{GameInfo, Rules};

/// The game this coordinator runs a ladder of, under the rules compiled into this build.
fn game() -> GameInfo {
    GameInfo::of::<the_game::Entry>(&Rules::builtin())
}

fn main() -> anyhow::Result<()> {
    ibc_coordinator::cli::run(game())
}

#[cfg(test)]
mod tests {
    use super::*;
    use ibc_coordinator::config::Config;

    /// The game's `GameInfo` gives the upload check its import list and its per-language limits.
    #[test]
    fn the_game_is_described_to_the_upload_check() {
        let cfg = Config::new(game());
        let imports = [
            "end_turn",
            "fuel_remaining",
            "state",
            "history",
            "rules",
            "act",
            "log",
        ];
        assert_eq!(
            (cfg.game.import_module, &cfg.game.imports[..]),
            ("ibc", &imports[..])
        );
        assert_eq!(ibc_coordinator::wasmcheck::Abi::of(&cfg.game).ibc, imports);

        let limits = the_game::Ruleset::builtin().limits();
        assert!(cfg.languages().contains(&"rust"));
        for language in ["rust", "cpp", "default", "zig"] {
            let cap = limits.language(language).memory_cap(limits.memory_bytes);
            assert_eq!(cfg.memory_cap(language), cap, "{language}");
        }
        assert_eq!(cfg.allowance("rust"), Some(limits.language("rust")));
        assert_eq!(cfg.allowance("default"), None);
    }

    /// A module that uses the standard encoding of exception handling passes the upload check; the legacy
    /// encoding does not. The runner agrees (platform/runner/tests/exceptions.rs).
    #[test]
    fn the_upload_check_takes_standard_exceptions_only() {
        use ibc_coordinator::wasmcheck::{check_wasm, Limits};
        let limits = Limits {
            max_bytes: 1 << 20,
            max_memory_bytes: 1 << 20,
        };
        let module = |wat: &str| wat::parse_str(wat).unwrap();
        let thrower = module(include_str!("../tests/exceptions/thrower.wat"));
        assert_eq!(check_wasm(&thrower, &limits, &game()), Ok(()));
        let legacy = module(include_str!("../tests/exceptions/legacy.wat"));
        let err = check_wasm(&legacy, &limits, &game()).unwrap_err();
        assert!(err.contains("legacy_exceptions"), "{err}");
    }
}

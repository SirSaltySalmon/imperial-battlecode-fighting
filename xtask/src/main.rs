//! Repository tasks, run as `cargo xtask <task>` (alias in `.cargo/config.toml`).

mod check;
mod deps;
mod dist;
mod dist_contents;
mod distribution;
mod docs;
mod engine_wasm;
mod golden;
mod patch_id;
mod python_runtime;
mod release_prep;
mod util;

use std::process::ExitCode;

const USAGE: &str = "usage: cargo xtask <task>
  check [deps] [fmt] [clippy] [test]                              what CI runs on every PR
        [--exclude <pkg>]... [--strict]
  deps                                                            platform crates depend on platform/ only (deps.rs)
  golden record|verify [--native] [--wasm] [--bin <ibc>]          golden matches in fixtures/golden; native and wasm must agree
  docs [--check]                                                  write docs/generated (rules, ABI, the LLM bundle)
  engine-wasm [--require-node] [replay.ibcr ...]                  build the browser engine, compare it with native
  dist --target <triple> [--builder cargo|zigbuild|cross]         release archives + distribution.json in dist/
       [--viewer DIR | --no-viewer] [--server]                    (the server archive on Linux, or --server)
  dist sums [dir]                                                 write SHA256SUMS
  dist distribution [dir]                                         write distribution.json (version and patch)
  patch-id [--json | --markdown] [--bin <ibc>]                    engine, ruleset hash, wasmtime and ABI versions
  python-runtime [--check] [--wasi-sdk DIR]                       build sdk/python/prebuilt/runtime.wasm (--check: compare)
  release-prep <X.Y.Z>                                            bump the version; lockfiles, goldens, docs (no commit)";

fn main() -> ExitCode {
    let args: Vec<String> = std::env::args().skip(1).collect();
    let rest = args.get(1..).unwrap_or_default();
    let result = match args.first().map(String::as_str) {
        Some("check") => check::main(rest),
        Some("deps") => deps::main(rest),
        Some("golden") => golden::main(rest),
        Some("docs") => docs::main(rest),
        Some("engine-wasm") => engine_wasm::main(rest),
        Some("dist") => dist::main(rest),
        Some("patch-id") => patch_id::main(rest),
        Some("python-runtime") => python_runtime::main(rest),
        Some("release-prep") => release_prep::main(rest),
        _ => Err(USAGE.to_string()),
    };
    match result {
        Ok(()) => ExitCode::SUCCESS,
        Err(e) => {
            eprintln!("error: {e}");
            ExitCode::FAILURE
        }
    }
}

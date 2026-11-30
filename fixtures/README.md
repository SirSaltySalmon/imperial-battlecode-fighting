# Fixtures

Files the tests of `apps/cli` and `xtask` read, and the golden matches. They are outputs of this repository,
so remake them when the engine, the ruleset, the SDK or the reference bots change (a replay of another
engine version does not verify). One command remakes all of them:

```
cargo xtask golden record      # uses $IBC_BIN or --bin <ibc>, else builds a release ibc
cargo xtask golden verify      # what CI checks
```

Only `golden/cases.json` is edited by hand. A case is one line, `{ "a": <bot>, "b": <bot>, "seed": <n> }`,
with reference bots that `ibc-sim` knows (`game/sim/src/lib.rs`); `sample` names the case whose replay is
`sample.ibcr`.

| File | What it is |
|---|---|
| `golden/cases.json` | the golden cases: bot pair and seed |
| `golden/native.json`, `golden/native/*.hashes` | each case played natively (`ibc-sim`): result and the state hash of every turn, from turn 0 |
| `golden/wasm.json`, `golden/wasm/*.hashes` | each case played by `ibc run` with the pinned modules: result, replay SHA-256 and the state hash of every turn, from turn 1 |
| `bots/*.wasm` | the reference bots built with `ibc build`, pinned so that replays are byte-identical on every machine; `idle.wasm` is also a module that passes the upload check |
| `sample.ibcr` | the replay of the `sample` case (`random` against `idle`, seed 3) |

`record` keeps the pinned modules while freshly built bots behave the same, and rewrites them when they do
not. It refuses to record when a wasm run and the native run of the same case differ in any turn: that is a
determinism bug, not a new golden.

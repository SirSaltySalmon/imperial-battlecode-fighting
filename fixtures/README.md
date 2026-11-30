# Fixtures

Files the tests of `apps/cli` and `xtask` read. They are outputs of this repository, so remake them when
the engine, the ruleset or the SDK changes (a replay of another engine version does not verify):

```
ibc build bots/idle && ibc build bots/random
cp bots/idle/.ibc/bot.wasm fixtures/bots/idle.wasm
ibc run bots/random bots/idle --seed 3 -o out/sample && cp out/sample/replay.ibcr fixtures/sample.ibcr
```

| File | What it is |
|---|---|
| `bots/idle.wasm` | `bots/idle` built with `ibc build`: a module that passes the upload check |
| `sample.ibcr` | a replay of `random` against `idle`, seed 3 |

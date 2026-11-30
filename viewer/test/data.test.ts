import { existsSync, readFileSync, readdirSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { forwardDir, makeCodes } from "../src/data/codes";
import { Engine, engineFile } from "../src/data/engine";
import { deflatedPayload, parseHeaderJson, readHeader } from "../src/data/ibcr";
import { currentIndex, entryLabel, entryUrl, type LibraryEntry } from "../src/data/library";
import { parseRecords, upTo } from "../src/data/records";
import { buildReplay } from "../src/data/replay";
import { classify } from "../src/timeline/classify";
import { flags, NAMES } from "./helpers";

const fixture = (name: string) => new Uint8Array(readFileSync(fileURLToPath(new URL(`fixtures/${name}`, import.meta.url))));

describe("codes", () => {
  const codes = makeCodes(NAMES);

  it("describes actions from their names", () => {
    expect(codes.action(4)).toMatchObject({ name: "charged_attack", label: "charged attack", family: "attack", charged: true });
    expect(codes.action(7)).toMatchObject({ family: "move", step: -1 });
    expect(codes.action(6)).toMatchObject({ family: "move", step: 1 });
    expect(codes.action(42)).toMatchObject({ family: "unknown", name: "action_42" });
  });

  it("follows the names the rules carry, not a fixed numbering", () => {
    const swapped = makeCodes({ actions: ["block", "idle"], outcomes: ["hit", "landed"] });
    expect(swapped.action(0).family).toBe("block");
    expect(swapped.has(1, "hit")).toBe(true);
    expect(swapped.has(1, "landed")).toBe(false);
    expect(swapped.has(1, "ko")).toBe(false);
  });

  it("names every set bit", () => {
    expect(codes.outcomeNames(flags("hit", "knocked_back", "ko"))).toEqual(["hit", "knocked_back", "ko"]);
    expect(codes.outcomeNames(1 << 20)).toEqual(["bit_20"]);
  });

  it("knows which way each side faces", () => {
    expect([forwardDir(0), forwardDir(1)]).toEqual([1, -1]);
  });
});

describe("container and header", () => {
  it("reads the header without the engine", async () => {
    const header = await readHeader(fixture("random-vs-random.ibcr"));
    expect(header.engine_version).toBe("0.1.0");
    expect(header.bots.map((b) => b.name)).toEqual(["random", "random"]);
    expect(header.seed).toBe("7");
  });

  it("rejects what is not a replay", () => {
    expect(() => deflatedPayload(new TextEncoder().encode("hello world"))).toThrow(/bad magic/);
    const v2 = new Uint8Array([73, 66, 67, 82, 2, 0, 0, 0, 0]);
    expect(() => deflatedPayload(v2)).toThrow(/format version 2/);
  });

  it("reports a corrupt body", async () => {
    const bytes = new Uint8Array([73, 66, 67, 82, 3, 0, 0, 0, 255, 255, 255, 255]);
    await expect(readHeader(bytes)).rejects.toThrow(/corrupt/);
  });

  it("keeps a u64 seed exact", () => {
    const h = parseHeaderJson('{"engine_version":"0.1.0","seed":18446744073709551615,"bots":[{},{}]}');
    expect(h.seed).toBe("18446744073709551615");
    expect(() => parseHeaderJson('{"seed":1}')).toThrow(/engine_version/);
  });

  it("only lets plain versions become file names", () => {
    expect(engineFile("0.1.0")).toBe("engine/0.1.0.wasm");
    expect(() => engineFile("../x")).toThrow();
  });
});

describe("records", () => {
  it("splits logs and fuel by robot, in turn order", () => {
    const r = parseRecords(
      JSON.stringify({
        redacted: [false, true],
        logs: [[3, 0, "b"], [1, 0, "a"], [2, 5, "bad unit"]],
        fuel: [[0, 0, 100, false], [1, 0, 200, true], ["x", 0, 1]],
        draws: [],
      }),
    );
    expect(r[0].present).toBe(true);
    expect(r[1].present).toBe(false);
    expect(r[0].logs.map((l) => l.text)).toEqual(["a", "b"]);
    expect(r[0].fuel).toEqual([
      { turn: 0, used: 100, outOfFuel: false },
      { turn: 1, used: 200, outOfFuel: true },
    ]);
    expect(upTo(r[0].logs, 2, 10).map((l) => l.text)).toEqual(["a"]);
    expect(parseRecords("not json")[0].present).toBe(false);
  });
});

describe("library", () => {
  const entry: LibraryEntry = {
    path: "runs/a b/replay.ibcr",
    bots: ["random", "idle"],
    map: "",
    score: [100, 72],
    winner: 0,
    ticks: 200,
    finished: true,
  };

  it("links entries relative to the page", () => {
    expect(entryUrl(entry)).toBe("replays/runs/a%20b/replay.ibcr");
    expect(currentIndex([entry], "replays/runs/a%20b/replay.ibcr")).toBe(0);
    expect(currentIndex([entry], "./replays/runs/a b/replay.ibcr")).toBe(0);
    expect(currentIndex([entry], null)).toBe(-1);
    expect(entryLabel(entry)).toContain("random 100-72 idle");
  });
});

// The real engine, when `npm run engine` has copied a build into public/engine.
const engineDir = fileURLToPath(new URL("../public/engine/", import.meta.url));
const wasm = existsSync(engineDir) ? readdirSync(engineDir).find((f) => f === "0.1.0.wasm") : undefined;

describe.skipIf(!wasm)("engine 0.1.0 on a recorded match", () => {
  it("re-simulates the replay into frames, summary, rules and records", async () => {
    const engine = await Engine.instantiate(readFileSync(engineDir + wasm));
    expect(engine.version()).toBe("0.1.0");
    const replay = buildReplay(engine.load(fixture("random-vs-random.ibcr")));
    expect(replay.turns.length).toBe(replay.summary.turns);
    expect(replay.frames.length).toBe(replay.turns.length + 1);
    expect(replay.rules.actions).toContain("charged_feint");
    expect(replay.records[0].present).toBe(true);
    expect(replay.records[0].fuel.length).toBe(replay.turns.length);
    // The classifier agrees with the engine's own counts.
    const classes = replay.turns.map((t) => classify(t, replay.codes));
    const [a, b] = replay.summary.robots;
    expect(classes.filter((c) => c.kind === "block").length).toBe(a.blocked + b.blocked);
    expect(classes.filter((c) => c.kind === "trade").length * 2 + classes.filter((c) => c.winner !== null && c.kind !== "block").length)
      .toBe(a.landed + b.landed);
    expect(classes.filter((c) => c.rebootStart).length).toBeLessThanOrEqual(a.reboots + b.reboots);
  });

  it("ends a knockout on the KO turn, with the bots' logs", async () => {
    const engine = await Engine.instantiate(readFileSync(engineDir + wasm));
    const replay = buildReplay(engine.load(fixture("rusher-ko.ibcr")));
    expect(replay.summary.end).toBe("ko");
    const last = classify(replay.turns[replay.turns.length - 1], replay.codes);
    expect(last.ko).toBe(true);
    expect(replay.records[1].logs[0]).toMatchObject({ turn: 0 });
    expect(replay.records[1].logs[0].text).toContain("gap");
  });

  it("explains a file it rejects", async () => {
    const engine = await Engine.instantiate(readFileSync(engineDir + wasm));
    const bytes = fixture("random-vs-random.ibcr").slice(0, 200);
    expect(() => engine.load(bytes)).toThrow(/./);
  });
});

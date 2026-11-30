import { describe, expect, it } from "vitest";
import { buildReplay } from "../src/data/replay";
import type { Frame, Rules, RobotState, Summary, TurnRecord } from "../src/data/types";
import { classify } from "../src/timeline/classify";
import { stageView } from "../src/timeline/pose";
import { NAMES, turn } from "./helpers";

const robot = (pos: number, hp = 100): RobotState => ({ pos, hp, energy: 100, reboot: 0, faulted: false });

/** A one-turn match from a turn record and the robots after it. */
function oneTurn(t: TurnRecord, hpAfter: [number, number]) {
  const start: Frame = {
    turn: 0,
    width: 10,
    finished: false,
    winner: null,
    robots: [robot(t.from[0]), robot(t.from[1])],
    last: null,
  };
  const end: Frame = {
    turn: 1,
    width: 10,
    finished: true,
    winner: null,
    robots: [robot(t.to[0], hpAfter[0]), robot(t.to[1], hpAfter[1])],
    last: t,
  };
  const replay = buildReplay({
    header: {
      engine_version: "0.1.0",
      ruleset_hash: "",
      seed: "1",
      bots: [
        { name: "a", sha256: "", fuel_multiplier: 1, language: "rust", memory_multiplier: 1 },
        { name: "b", sha256: "", fuel_multiplier: 1, language: "rust", memory_multiplier: 1 },
      ],
      result: { winner: null, score: [0, 0], ticks: 1, finished: true },
      redacted: [false, false],
    },
    frames: [start, end],
    summary: {} as Summary,
    rules: NAMES as unknown as Rules,
    recordsJson: "{}",
  });
  return { replay, classes: replay.turns.map((x) => classify(x, replay.codes)) };
}

describe("stage view", () => {
  // Robot 0 steps forward from 3 to 4 into robot 1's attack and is knocked back to 3.
  const t = turn(
    { action: "forward", outcomes: ["moved", "hit", "knocked_back"], damage: 10, from: 3, to: 3 },
    { action: "attack", outcomes: ["landed"], from: 5, to: 5 },
  );
  const { replay, classes } = oneTurn(t, [90, 100]);
  const at = (phase: "startup" | "resolve" | "recover", progress: number) =>
    stageView(replay, classes, { kind: "turn", turn: 0, phase, progress });

  it("moves along the engine's path: the step in the startup, the knockback in the resolve", () => {
    expect(at("startup", 0).robots[0].x).toBe(3);
    expect(at("startup", 1).robots[0].x).toBe(4);
    expect(at("resolve", 0.5).robots[0].x).toBe(3.5);
    expect(at("recover", 0).robots[0].x).toBe(3);
    expect(at("startup", 0.5).robots[1].x).toBe(5);
  });

  it("always names the picked action, and shows the result once it resolves", () => {
    const early = at("startup", 0.2);
    expect(early.robots.map((r) => r.chosen?.name)).toEqual(["forward", "attack"]);
    expect(early.robots[0].feedback).toEqual([]);
    expect(early.robots[0].state.hp).toBe(100);
    const late = at("recover", 0);
    expect(late.robots[0].feedback).toEqual(["hit", "knocked_back"]);
    expect(late.robots[1].feedback).toEqual(["landed"]);
    expect(late.robots[0].state.hp).toBe(90);
    expect(late.robots[0].damage).toBe(10);
    expect(late.robots.map((r) => r.role)).toEqual(["loser", "winner"]);
  });

  it("shows the final frame at the end", () => {
    const end = stageView(replay, classes, { kind: "end" });
    expect(end.turn).toBe(1);
    expect(end.robots[0]).toMatchObject({ x: 3, chosen: null, phase: "end" });
  });

  it("announces an unaffordable action from the startup on", () => {
    const u = oneTurn(turn({ action: "charged_attack", outcomes: ["unaffordable"] }, { action: "idle" }), [100, 100]);
    const v = stageView(u.replay, u.classes, { kind: "turn", turn: 0, phase: "startup", progress: 0 });
    expect(v.robots[0].feedback).toEqual(["unaffordable"]);
    expect(v.robots[0].chosen?.name).toBe("charged_attack");
    expect(v.robots[0].performed?.family).toBe("idle");
  });
});

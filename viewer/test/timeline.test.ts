import { describe, expect, it } from "vitest";
import { classify, type TurnClass } from "../src/timeline/classify";
import {
  buildTimeline,
  locate,
  stepBack,
  stepForward,
  timeOfTurn,
  turnAt,
  turnPhases,
} from "../src/timeline/timeline";
import { TIMING, type Timing } from "../src/timeline/timing";
import { codes, turn } from "./helpers";

const MOVE = classify(turn({ action: "forward", outcomes: ["moved"], to: 5 }, { action: "idle", from: 7 }), codes);
const HIT = classify(
  turn({ action: "attack", outcomes: ["landed"] }, { action: "idle", outcomes: ["hit", "knocked_back"], damage: 10 }),
  codes,
);
const BLOCK = classify(turn({ action: "attack", outcomes: ["was_blocked"] }, { action: "block", outcomes: ["blocked"] }), codes);
const KO: TurnClass = { ...HIT, ko: true };

const total = (cls: TurnClass, timing: Timing = TIMING) =>
  turnPhases(cls, timing, 0).reduce((n, p) => n + p.duration, 0);
const names = (cls: TurnClass) => turnPhases(cls, TIMING, 0).map((p) => p.name);

describe("turn phases", () => {
  it("every turn has a startup; only clashes have a hit stop", () => {
    expect(names(MOVE)).toEqual(["startup", "resolve", "recover"]);
    expect(names(HIT)).toEqual(["startup", "resolve", "recover"]);
    expect(names(BLOCK)).toEqual(["startup", "hitstop", "resolve", "recover"]);
  });

  it("movement is short, combat longer, clashes longest with a longer startup", () => {
    expect(total(MOVE)).toBeLessThan(total(HIT));
    expect(total(HIT)).toBeLessThan(total(BLOCK));
    const startup = (cls: TurnClass) => turnPhases(cls, TIMING, 0)[0].duration;
    expect(startup(BLOCK)).toBeGreaterThan(startup(HIT));
  });

  it("a knockout holds the result", () => {
    expect(total(KO) - total(HIT)).toBe(TIMING.koHold);
  });

  it("phases follow each other without gaps from the start given", () => {
    const phases = turnPhases(BLOCK, TIMING, 1000);
    expect(phases[0].start).toBe(1000);
    for (let i = 1; i < phases.length; i++) {
      expect(phases[i].start).toBe(phases[i - 1].start + phases[i - 1].duration);
    }
  });

  it("durations come from the config", () => {
    const flat: Timing = {
      ...TIMING,
      kinds: Object.fromEntries(
        Object.keys(TIMING.kinds).map((k) => [k, { startup: 10, hitstop: 0, resolve: 10, recover: 10 }]),
      ) as Timing["kinds"],
    };
    expect(total(BLOCK, flat)).toBe(30);
    expect(turnPhases(BLOCK, flat, 0).map((p) => p.name)).not.toContain("hitstop");
  });
});

describe("match timeline", () => {
  const tl = buildTimeline([MOVE, BLOCK, HIT], TIMING);

  it("lays turns end to end", () => {
    expect(tl.turns.map((t) => t.start)).toEqual([0, total(MOVE), total(MOVE) + total(BLOCK)]);
    expect(tl.duration).toBe(total(MOVE) + total(BLOCK) + total(HIT));
  });

  it("locates a time in a turn and phase", () => {
    expect(locate(tl, 0)).toEqual({ kind: "turn", turn: 0, phase: "startup", progress: 0 });
    const hitstop = tl.turns[1].phases[1];
    expect(locate(tl, hitstop.start + hitstop.duration / 2)).toEqual({
      kind: "turn",
      turn: 1,
      phase: "hitstop",
      progress: 0.5,
    });
    expect(locate(tl, tl.duration)).toEqual({ kind: "end" });
    expect(locate(tl, -5)).toMatchObject({ turn: 0, phase: "startup", progress: 0 });
    expect(turnAt(tl, tl.turns[2].start - 1)).toBe(1);
  });

  it("steps between settled turns and the end", () => {
    let t = 0;
    const seen: number[] = [];
    for (let i = 0; i < 5; i++) {
      t = stepForward(tl, t);
      seen.push(t);
    }
    expect(seen).toEqual([tl.turns[0].settled, tl.turns[1].settled, tl.turns[2].settled, tl.duration, tl.duration]);
    expect(stepBack(tl, tl.duration)).toBe(tl.turns[2].settled);
    expect(stepBack(tl, tl.turns[0].settled)).toBe(0);
    expect(locate(tl, timeOfTurn(tl, 1))).toMatchObject({ turn: 1, phase: "recover" });
    expect(timeOfTurn(tl, 3)).toBe(tl.duration);
  });

  it("an empty match is only its end", () => {
    const empty = buildTimeline([], TIMING);
    expect(empty.duration).toBe(0);
    expect(locate(empty, 0)).toEqual({ kind: "end" });
  });
});

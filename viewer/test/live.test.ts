import { describe, expect, it } from "vitest";
import { liveMessage, postToParent, readOptions } from "../src/app/live";
import { classify, type TurnClass } from "../src/timeline/classify";
import {
  buildTimeline,
  clampTime,
  moveTo,
  scrubberSpan,
  settledTurns,
  stepBack,
  stepForward,
  timeOfTurn,
  watchedToEnd,
} from "../src/timeline/timeline";
import { TIMING } from "../src/timeline/timing";
import { codes, turn } from "./helpers";

const MOVE = classify(turn({ action: "forward", outcomes: ["moved"], to: 5 }, { action: "idle", from: 7 }), codes);
const HIT = classify(
  turn({ action: "attack", outcomes: ["landed"] }, { action: "idle", outcomes: ["hit", "knocked_back"], damage: 10 }),
  codes,
);
const KO: TurnClass = { ...HIT, ko: true };
const tl = buildTimeline([MOVE, HIT, MOVE, KO], TIMING);
const last = tl.turns.length - 1;

describe("settled turns", () => {
  it("counts the turns whose outcome is fully on screen", () => {
    expect(settledTurns(tl, 0)).toBe(0);
    expect(settledTurns(tl, tl.turns[0].settled - 1)).toBe(0);
    expect(settledTurns(tl, tl.turns[0].settled)).toBe(1);
    expect(settledTurns(tl, tl.turns[2].start)).toBe(2);
    expect(settledTurns(tl, tl.duration)).toBe(tl.turns.length);
  });

  it("agrees with stepping: a turn's stop is the first time it counts", () => {
    for (const t of tl.turns) {
      expect(settledTurns(tl, timeOfTurn(tl, t.turn))).toBe(t.turn + 1);
    }
  });

  it("ends when the last turn has settled, not before", () => {
    expect(watchedToEnd(tl, tl.turns[last].settled - 1)).toBe(false);
    expect(watchedToEnd(tl, tl.turns[last].start)).toBe(false);
    expect(watchedToEnd(tl, tl.turns[last].settled)).toBe(true);
    expect(watchedToEnd(tl, tl.duration)).toBe(true);
  });

  it("an empty match has nothing to hide", () => {
    const empty = buildTimeline([], TIMING);
    expect(settledTurns(empty, 0)).toBe(0);
    expect(watchedToEnd(empty, 0)).toBe(true);
  });
});

describe("the frontier", () => {
  const start = { time: 0, frontier: 0 };

  it("a seek is held between the start and the frontier", () => {
    const at = { time: 100, frontier: 500 };
    expect(moveTo(tl, at, 2000, false)).toEqual({ time: 500, frontier: 500 });
    expect(moveTo(tl, at, tl.duration, false)).toEqual({ time: 500, frontier: 500 });
    expect(moveTo(tl, at, -10, false)).toEqual({ time: 0, frontier: 500 });
    expect(moveTo(tl, at, 300, false)).toEqual({ time: 300, frontier: 500 });
  });

  it("seeking back keeps the frontier where it was", () => {
    const watched = moveTo(tl, start, 900, true);
    const back = moveTo(tl, watched, 10, false);
    expect(back).toEqual({ time: 10, frontier: 900 });
    expect(moveTo(tl, back, 900, false).time).toBe(900);
  });

  it("playing forward carries the frontier, up to the end and no further", () => {
    let at = start;
    for (let i = 0; i < 1000 && at.time < tl.duration; i++) at = moveTo(tl, at, at.time + 16, true);
    expect(at).toEqual({ time: tl.duration, frontier: tl.duration });
    expect(moveTo(tl, at, tl.duration + 50, true).time).toBe(tl.duration);
  });

  it("stepping forward from the frontier watches one more turn", () => {
    const at = moveTo(tl, start, tl.turns[1].settled, true);
    expect(settledTurns(tl, at.frontier)).toBe(2);
    const next = moveTo(tl, at, stepForward(tl, at.time), true);
    expect(settledTurns(tl, next.frontier)).toBe(3);
    expect(next.time).toBe(tl.turns[2].settled);
  });

  it("stepping back never moves the frontier", () => {
    const at = moveTo(tl, start, tl.turns[2].settled, true);
    const back = moveTo(tl, at, stepBack(tl, at.time), false);
    expect(back.frontier).toBe(at.frontier);
    expect(back.time).toBe(tl.turns[1].settled);
  });

  it("once the last turn has settled, a seek may reach the end frame", () => {
    const at = { time: 0, frontier: tl.turns[last].settled };
    expect(moveTo(tl, at, tl.duration, false)).toEqual({ time: tl.duration, frontier: tl.duration });
  });

  it("outside live mode the frontier is the end, so any seek is allowed", () => {
    expect(moveTo(tl, { time: 0, frontier: tl.duration }, tl.duration, false).time).toBe(tl.duration);
    expect(clampTime(tl, tl.duration, 1e9)).toBe(tl.duration);
  });
});

describe("the scrubber", () => {
  it("spans the turn limit in live mode, so its length does not tell when the match ends", () => {
    expect(scrubberSpan(tl, 200, true)).toBe(200);
    expect(scrubberSpan(tl, 200, false)).toBe(tl.turns.length);
    // A limit lower than the match (a replay of older rules) still fits every turn.
    expect(scrubberSpan(tl, 2, true)).toBe(tl.turns.length);
  });
});

describe("options", () => {
  it("reads live, theme and the replay as given", () => {
    expect(readOptions("?replay=/v1/m/1/replay&live=1&theme=dark")).toEqual({
      replay: "/v1/m/1/replay",
      live: true,
      theme: "dark",
    });
    expect(readOptions("?live=true").live).toBe(true);
    expect(readOptions("")).toEqual({ replay: null, live: false, theme: null });
    expect(readOptions("?live=0&theme=sepia")).toEqual({ replay: null, live: false, theme: null });
  });

  it("keeps an encoded replay URL decoded, as the parameter's value", () => {
    expect(readOptions(`?replay=${encodeURIComponent("https://h/r?id=7&x=1")}&live=1`).replay).toBe("https://h/r?id=7&x=1");
  });
});

describe("messages", () => {
  it("have the shapes the framing page reads", () => {
    expect(liveMessage("ready", "r.ibcr")).toEqual({ source: "ibc-viewer", type: "ready", replay: "r.ibcr" });
    expect(liveMessage("ended", "r.ibcr")).toEqual({ source: "ibc-viewer", type: "ended", replay: "r.ibcr" });
    expect(liveMessage("error", null, "404")).toEqual({ source: "ibc-viewer", type: "error", replay: null, message: "404" });
  });

  it("go to the parent, same origin only, and nowhere outside a frame", () => {
    const sent: [unknown, string][] = [];
    const parent = { postMessage: (m: unknown, o: string) => sent.push([m, o]) };
    const framed = { parent, location: { origin: "http://127.0.0.1:5202" } } as unknown as Window;
    postToParent(liveMessage("ready", "x"), framed);
    expect(sent).toEqual([[{ source: "ibc-viewer", type: "ready", replay: "x" }, "http://127.0.0.1:5202"]]);

    const top = { location: { origin: "http://h" } } as unknown as Window & { parent: Window };
    (top as { parent: unknown }).parent = top;
    postToParent(liveMessage("ready", "x"), top);
    expect(sent).toHaveLength(1);

    // A sandboxed frame has no origin to name; a throwing parent does not throw here.
    const sandboxed = { parent, location: { origin: "null" } } as unknown as Window;
    postToParent(liveMessage("ready", "x"), sandboxed);
    expect(sent).toHaveLength(1);
    const broken = {
      parent: { postMessage: () => { throw new Error("no"); } },
      location: { origin: "http://h" },
    } as unknown as Window;
    expect(() => postToParent(liveMessage("ended", "x"), broken)).not.toThrow();
  });
});

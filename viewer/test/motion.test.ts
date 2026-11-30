import { describe, expect, it } from "vitest";
import { motionOf } from "../src/stage/motion";
import type { RobotView } from "../src/timeline/pose";
import { codes } from "./helpers";

const view = (over: Partial<RobotView>): RobotView => ({
  side: 0,
  x: 4,
  state: { pos: 4, hp: 100, energy: 100, reboot: 0, faulted: false },
  chosen: codes.action(0),
  performed: codes.action(0),
  phase: "startup",
  progress: 0,
  feedback: [],
  role: "none",
  damage: 0,
  ...over,
});

describe("motion", () => {
  it("winds up, strikes in the hit stop and returns", () => {
    const attack = { chosen: codes.action(1), performed: codes.action(1) };
    expect(motionOf(view({ ...attack, phase: "startup", progress: 0.2 })).pose).toBe("windup");
    const strike = motionOf(view({ ...attack, phase: "hitstop", feedback: ["landed"] }));
    expect(strike.pose).toBe("strike");
    expect(strike.lunge).toBeGreaterThan(0);
    expect(motionOf(view({ ...attack, phase: "recover" })).lunge).toBe(0);
  });

  it("a hit shows on a rebooting robot, and a K.O. puts it down", () => {
    expect(motionOf(view({ phase: "startup", feedback: ["rebooting"] })).pose).toBe("rebooting");
    expect(motionOf(view({ phase: "resolve", feedback: ["rebooting", "hit"] })).pose).toBe("stagger");
    expect(motionOf(view({ phase: "recover", feedback: ["rebooting", "hit", "ko"] })).pose).toBe("down");
    expect(motionOf(view({ phase: "end", feedback: ["ko"] })).pose).toBe("down");
  });
});

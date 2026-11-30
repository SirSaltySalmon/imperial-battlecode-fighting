// How a robot moves at a moment, from its view (phase, action, role, feedback). This is the animation: it
// knows nothing about how a robot is drawn, and a drawing knows nothing about timing. A drawing receives
// the `pose` and draws it however it likes; the stage applies the offsets to whatever is drawn.

import type { RobotView } from "../timeline/pose";

/** What a drawing should look like. A new drawing must handle every pose (falling back to `ready` is fine). */
export type Pose =
  | "ready"
  | "step"
  | "windup"
  | "strike"
  | "feint"
  | "guard"
  | "stagger"
  | "rebooting"
  | "down";

export interface Motion {
  pose: Pose;
  /** Offset toward the opponent, in tiles. */
  lunge: number;
  /** Vertical offset in tiles, up is positive. */
  lift: number;
  /** Horizontal shake in tiles (alternating sign is the drawing's job; this is the amplitude). */
  shake: number;
  /** A flash colour cue, or none. */
  flash: "hit" | "block" | "ko" | null;
}

const STILL: Motion = { pose: "ready", lunge: 0, lift: 0, shake: 0, flash: null };

const ease = (t: number) => 1 - (1 - t) * (1 - t);

export function motionOf(view: RobotView): Motion {
  const has = (f: RobotView["feedback"][number]) => view.feedback.includes(f);
  if (view.phase === "end") return has("ko") ? { ...STILL, pose: "down", flash: "ko" } : STILL;
  const family = view.performed?.family ?? "idle";
  const { phase, progress } = view;
  // Taking a hit wins over whatever the robot was doing, rebooting included, once the exchange happens.
  if (has("hit") && phase !== "startup") {
    if (has("ko") && phase === "recover") return { ...STILL, pose: "down", flash: "ko" };
    const amount = phase === "hitstop" ? 0.08 : phase === "resolve" ? 0.08 * (1 - progress) : 0;
    return { ...STILL, pose: "stagger", shake: amount, flash: phase === "recover" ? null : "hit" };
  }
  if (has("rebooting")) return { ...STILL, pose: "rebooting" };
  const reach = view.performed?.charged ? 0.32 : 0.24;
  switch (family) {
    case "attack":
    case "feint": {
      const strikePose: Pose = family === "attack" ? "strike" : "feint";
      const depth = family === "attack" ? reach : reach * 0.6;
      if (phase === "startup") {
        // Wind up for most of the startup, then go.
        return progress < 0.7
          ? { ...STILL, pose: "windup", lunge: -0.08 * ease(progress / 0.7) }
          : { ...STILL, pose: strikePose, lunge: depth * ease((progress - 0.7) / 0.3) };
      }
      if (phase === "hitstop") return { ...STILL, pose: strikePose, lunge: depth, flash: has("was_blocked") ? "block" : null };
      if (phase === "resolve") return { ...STILL, pose: strikePose, lunge: depth * (1 - ease(progress)) };
      return STILL;
    }
    case "block":
      return { ...STILL, pose: "guard", flash: has("blocked") && phase === "hitstop" ? "block" : null };
    case "move":
      return phase === "startup" ? { ...STILL, pose: "step", lift: 0.12 * Math.sin(Math.PI * progress) } : STILL;
    default:
      return STILL;
  }
}

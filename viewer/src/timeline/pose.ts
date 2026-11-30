// What the stage shows of each robot at a cursor: where it stands, what it picked, which phase it is in
// and what happened to it. Derived from the engine's frames and turn records only; the stage turns this
// into pixels and motion.

import { forwardDir, type ActionInfo } from "../data/codes";
import type { Replay } from "../data/replay";
import type { RobotState } from "../data/types";
import { performed, type TurnClass } from "./classify";
import type { Cursor, PhaseName } from "./timeline";

/** A visible reaction of one robot. Each maps to one outcome flag of the engine. */
export type Feedback =
  | "landed"
  | "hit"
  | "blocked"
  | "was_blocked"
  | "whiffed"
  | "block_failed"
  | "knocked_back"
  | "move_blocked"
  | "unaffordable"
  | "rebooting"
  | "reboot_start"
  | "ko";

/** Feedback known before combat (step 1 of a turn), shown from the startup on. */
const EARLY: readonly Feedback[] = ["unaffordable", "rebooting"];
/** Feedback of combat and after, shown once the exchange happens. */
const LATE: readonly Feedback[] = [
  "landed",
  "hit",
  "blocked",
  "was_blocked",
  "whiffed",
  "block_failed",
  "knocked_back",
  "move_blocked",
  "reboot_start",
  "ko",
];

/** The role of a robot in the exchange, for the stage's reaction. */
export type Role = "winner" | "loser" | "even" | "none";

export interface RobotView {
  side: 0 | 1;
  /** Tile, fractional while moving. */
  x: number;
  /** HP, energy and reboot to display: before the turn until it resolves, after it from then. */
  state: RobotState;
  /** The action the bot chose this turn; null at the end of the match. */
  chosen: ActionInfo | null;
  /** The action that happened (idle when rebooting or unaffordable). */
  performed: ActionInfo | null;
  phase: PhaseName | "end";
  /** 0..1 within the phase. */
  progress: number;
  feedback: Feedback[];
  role: Role;
  /** HP lost this turn, shown from the resolve on. */
  damage: number;
}

export interface StageView {
  /** The turn being played, or the number of turns at the end. */
  turn: number;
  cls: TurnClass | null;
  robots: [RobotView, RobotView];
}

const lerp = (a: number, b: number, t: number) => a + (b - a) * t;

function roleOf(cls: TurnClass, side: 0 | 1): Role {
  if (cls.kind === "trade") return "even";
  if (cls.winner === null) return "none";
  return cls.winner === side ? "winner" : "loser";
}

export function stageView(replay: Replay, classes: TurnClass[], cursor: Cursor): StageView {
  if (cursor.kind === "end") {
    const last = replay.frames[replay.frames.length - 1];
    const robots = ([0, 1] as const).map(
      (side): RobotView => ({
        side,
        x: last.robots[side].pos,
        state: last.robots[side],
        chosen: null,
        performed: null,
        phase: "end",
        progress: 1,
        feedback: replay.codes.has(replay.turns[replay.turns.length - 1]?.outcomes[side] ?? 0, "ko") ? ["ko"] : [],
        role: "none",
        damage: 0,
      }),
    ) as [RobotView, RobotView];
    return { turn: replay.turns.length, cls: null, robots };
  }
  const t = cursor.turn;
  const turn = replay.turns[t];
  const cls = classes[t];
  const before = replay.frames[t];
  const after = replay.frames[t + 1];
  const { phase, progress } = cursor;
  const resolved = phase === "resolve" || phase === "recover";
  const robots = ([0, 1] as const).map((side): RobotView => {
    const codes = replay.codes;
    const did = performed(turn, side, codes);
    const flags = turn.outcomes[side];
    // Where the robot stands after its own step and before any knockback (steps 2 and 4 of a turn).
    const stepped = codes.has(flags, "moved") ? turn.from[side] + did.step * forwardDir(side) : turn.from[side];
    let x: number;
    if (phase === "startup") x = lerp(turn.from[side], stepped, progress);
    else if (phase === "hitstop") x = stepped;
    else if (phase === "resolve") x = lerp(stepped, turn.to[side], progress);
    else x = turn.to[side];
    const shown = phase === "startup" ? EARLY : [...EARLY, ...LATE];
    const feedback = shown.filter((name) => codes.has(flags, name));
    return {
      side,
      x,
      state: resolved ? after.robots[side] : before.robots[side],
      chosen: codes.action(turn.actions[side]),
      performed: did,
      phase,
      progress,
      feedback,
      role: roleOf(cls, side),
      damage: resolved ? turn.damage[side] : 0,
    };
  }) as [RobotView, RobotView];
  return { turn: t, cls, robots };
}

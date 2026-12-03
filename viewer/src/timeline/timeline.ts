// A match as one strip of time: each turn a short sequence of phases, laid end to end. Pure functions of
// the classified turns and the timing config; playback only moves a time cursor along the strip.

import type { TurnClass } from "./classify";
import type { Timing } from "./timing";

export type PhaseName = "startup" | "hitstop" | "resolve" | "recover";

export interface Phase {
  name: PhaseName;
  /** Milliseconds from the start of the match. */
  start: number;
  duration: number;
}

export interface TurnTimeline {
  turn: number;
  start: number;
  duration: number;
  cls: TurnClass;
  phases: Phase[];
  /** When the outcome is fully on screen (the start of `recover`): where stepping and the scrubber land. */
  settled: number;
}

export interface MatchTimeline {
  turns: TurnTimeline[];
  /** Total length; at this time the final frame is shown. */
  duration: number;
}

/** The phases of one turn, starting at `start`. */
export function turnPhases(cls: TurnClass, timing: Timing, start: number): Phase[] {
  const d = timing.kinds[cls.kind];
  const recover = d.recover + (cls.ko ? timing.koHold : 0) + (cls.rebootStart ? timing.rebootHold : 0);
  const list: [PhaseName, number][] = [
    ["startup", d.startup],
    ["hitstop", d.hitstop],
    ["resolve", d.resolve],
    ["recover", recover],
  ];
  const out: Phase[] = [];
  let at = start;
  for (const [name, duration] of list) {
    if (name !== "startup" && duration <= 0) continue;
    out.push({ name, start: at, duration: Math.max(duration, 1) });
    at += Math.max(duration, 1);
  }
  return out;
}

export function buildTimeline(classes: TurnClass[], timing: Timing): MatchTimeline {
  const turns: TurnTimeline[] = [];
  let at = 0;
  classes.forEach((cls, turn) => {
    const phases = turnPhases(cls, timing, at);
    const last = phases[phases.length - 1];
    const duration = last.start + last.duration - at;
    const recover = phases.find((p) => p.name === "recover");
    turns.push({ turn, start: at, duration, cls, phases, settled: recover ? recover.start : at + duration });
    at += duration;
  });
  return { turns, duration: at };
}

/** Where a time falls: a phase of a turn, or past the end. */
export type Cursor =
  | { kind: "turn"; turn: number; phase: PhaseName; progress: number }
  | { kind: "end" };

/** The turn whose span holds `time` (binary search); turns.length past the end. */
export function turnAt(tl: MatchTimeline, time: number): number {
  if (time >= tl.duration) return tl.turns.length;
  let lo = 0;
  let hi = tl.turns.length - 1;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (tl.turns[mid].start <= time) lo = mid;
    else hi = mid - 1;
  }
  return lo;
}

export function locate(tl: MatchTimeline, time: number): Cursor {
  const index = turnAt(tl, Math.max(0, time));
  if (index >= tl.turns.length) return { kind: "end" };
  const t = tl.turns[index];
  const phase = [...t.phases].reverse().find((p) => p.start <= time) ?? t.phases[0];
  const progress = Math.min(1, Math.max(0, (time - phase.start) / phase.duration));
  return { kind: "turn", turn: index, phase: phase.name, progress };
}

/** The stops of stepping: each turn's settled time, then the end. */
function stops(tl: MatchTimeline): number[] {
  return [...tl.turns.map((t) => t.settled), tl.duration];
}

/** The next stop after `time`, or the end. */
export function stepForward(tl: MatchTimeline, time: number): number {
  return stops(tl).find((s) => s > time + 0.5) ?? tl.duration;
}

/** The last stop before `time`, or the start of the match. */
export function stepBack(tl: MatchTimeline, time: number): number {
  const before = stops(tl).filter((s) => s < time - 0.5);
  return before.length ? before[before.length - 1] : 0;
}

/** The time that shows turn `turn` settled; the end for `turn >= turns.length`. */
export function timeOfTurn(tl: MatchTimeline, turn: number): number {
  if (turn >= tl.turns.length) return tl.duration;
  return tl.turns[Math.max(0, turn)].settled;
}

// Live mode: the viewer of a streamed final must not show how a match ends before playback gets there. The
// frontier is the furthest time watched; nothing past it may be shown or reached by seeking.

/** How many turns are fully watched by `time`: turns 0 to n - 1 have reached their settled time. */
export function settledTurns(tl: MatchTimeline, time: number): number {
  let lo = 0;
  let hi = tl.turns.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (tl.turns[mid].settled <= time) lo = mid + 1;
    else hi = mid;
  }
  return lo;
}

/** Whether the frontier has reached the last turn's outcome, so the result may be shown. */
export function watchedToEnd(tl: MatchTimeline, frontier: number): boolean {
  return settledTurns(tl, frontier) >= tl.turns.length;
}

/** A seek target held between the start and `limit` (the frontier in live mode, else the end). */
export function clampTime(tl: MatchTimeline, limit: number, time: number): number {
  return Math.max(0, Math.min(tl.duration, limit, time));
}

/** The turns the scrubber spans: in live mode the ruleset's turn limit, so the bar does not tell when the
 * match ends; otherwise the match's own length. */
export function scrubberSpan(tl: MatchTimeline, maxTurns: number, live: boolean): number {
  return live ? Math.max(maxTurns, tl.turns.length) : tl.turns.length;
}

export interface Watch {
  time: number;
  /** The furthest time watched. */
  frontier: number;
}

/** Move the playhead to `target`. A seek (`advance` false) is held to the frontier; playing and stepping
 * forward (`advance` true) may pass it and carry it along. Once the match has been watched to its end, nothing
 * is left to hide and a seek may reach the end frame too. */
export function moveTo(tl: MatchTimeline, at: Watch, target: number, advance: boolean): Watch {
  const free = advance || watchedToEnd(tl, at.frontier);
  const time = clampTime(tl, free ? tl.duration : at.frontier, target);
  return { time, frontier: Math.max(at.frontier, time) };
}

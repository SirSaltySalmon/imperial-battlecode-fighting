// What each bot produced that is not a simulation input: its log lines and the fuel it used per turn
// (`ibc_replay::records_json`). A replay has these only for the sides it was not redacted for. Records of
// tick t were made by the bot choosing turn t's action (docs/REPLAY.md). Duel has one robot per side, so a
// record's unit is the robot's index.

import type { Pair } from "./types";

export interface LogLine {
  turn: number;
  text: string;
}

export interface FuelTurn {
  turn: number;
  used: number;
  /** The bot ran out of fuel in this turn and was paused. */
  outOfFuel: boolean;
}

export interface RobotRecords {
  /** False when the replay was redacted for this side: it has no logs or fuel. */
  present: boolean;
  logs: LogLine[];
  /** Turn-sorted. */
  fuel: FuelTurn[];
}

export type Records = Pair<RobotRecords>;

const empty = (present: boolean): RobotRecords => ({ present, logs: [], fuel: [] });

export const NO_RECORDS: Records = [empty(false), empty(false)];

const isNum = (v: unknown): v is number => typeof v === "number";

/** Parse the engine's records JSON. Malformed rows are skipped; unparseable text gives no records. */
export function parseRecords(text: string): Records {
  let raw: Record<string, unknown>;
  try {
    raw = JSON.parse(text);
  } catch {
    return NO_RECORDS;
  }
  if (typeof raw !== "object" || raw === null) return NO_RECORDS;
  const rows = (key: string) => (Array.isArray(raw[key]) ? (raw[key] as unknown[]) : []).filter(Array.isArray);
  const red = Array.isArray(raw.redacted) ? raw.redacted : [true, true];
  const out: Records = [empty(red[0] !== true), empty(red[1] !== true)];
  for (const r of rows("logs") as unknown[][]) {
    const [turn, unit, text] = r;
    if (isNum(turn) && (unit === 0 || unit === 1) && typeof text === "string") {
      out[unit].logs.push({ turn, text });
    }
  }
  for (const r of rows("fuel") as unknown[][]) {
    const [turn, unit, used, outOfFuel] = r;
    if (isNum(turn) && (unit === 0 || unit === 1) && isNum(used)) {
      out[unit].fuel.push({ turn, used, outOfFuel: outOfFuel === true });
    }
  }
  for (const robot of out) {
    robot.logs.sort((a, b) => a.turn - b.turn);
    robot.fuel.sort((a, b) => a.turn - b.turn);
  }
  return out;
}

/** The entries of a turn-sorted list for turns up to and including `turn`, the last `max` of them. */
export function upTo<T extends { turn: number }>(list: T[], turn: number, max: number): T[] {
  let end = 0;
  while (end < list.length && list[end].turn <= turn) end++;
  return list.slice(Math.max(0, end - max), end);
}

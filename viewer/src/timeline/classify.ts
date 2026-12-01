// What kind of exchange a turn was, read from the engine's outcome flags. The engine decided everything;
// this only names it, so the timeline can pick a tempo and the stage a reaction. The table of
// docs/RULES.md maps onto the kinds like this (an action that did not happen, because the robot was
// rebooting or could not pay, counts as idle):
//
//   a charged action met the plain one         -> charged_win  (charged attack vs attack: both are hit, the
//                                                 charged one takes the ground; charged feint vs feint)
//   both landed otherwise                      -> trade        (attack vs attack, charged vs charged)
//   a block stopped an attack                  -> block
//   a feint landed on a block                  -> feint_break
//   an attack landed on a feint                -> counter
//   any other landing                          -> hit          (on idle, a move, a failed block, a reboot)
//   nothing landed, but something was tried    -> whiff        (out of range, feint vs feint, block vs block)
//   otherwise                                  -> move         (moves and idling)

import type { ActionInfo, Codes } from "../data/codes";
import type { TurnRecord } from "../data/types";

export type TurnKind = "move" | "whiff" | "hit" | "trade" | "block" | "feint_break" | "counter" | "charged_win";

export interface TurnClass {
  kind: TurnKind;
  /** The robot that won the exchange (landed alone, or blocked); null when nobody or both did. */
  winner: 0 | 1 | null;
  /** The kinds where actions met and one beat the other or both connected: these get the hit stop. */
  clash: boolean;
  /** Some robot was hit. */
  damage: boolean;
  /** Some robot reached 0 HP. */
  ko: boolean;
  /** Some robot reached 0 energy and starts rebooting. */
  rebootStart: boolean;
}

const CLASHES: ReadonlySet<TurnKind> = new Set(["trade", "block", "feint_break", "counter", "charged_win"]);

/** The action robot `i` actually performed: its choice, or idle if the outcome says it did not happen. */
export function performed(turn: TurnRecord, i: 0 | 1, codes: Codes): ActionInfo {
  const flags = turn.outcomes[i];
  if (codes.has(flags, "rebooting") || codes.has(flags, "unaffordable")) {
    return { ...codes.action(turn.actions[i]), family: "idle", charged: false, step: 0 };
  }
  return codes.action(turn.actions[i]);
}

function kindOf(turn: TurnRecord, codes: Codes): { kind: TurnKind; winner: 0 | 1 | null } {
  const has = (i: 0 | 1, name: Parameters<Codes["has"]>[1]) => codes.has(turn.outcomes[i], name);
  const landed = [has(0, "landed"), has(1, "landed")];
  const did = [performed(turn, 0, codes), performed(turn, 1, codes)];
  for (const l of [0, 1] as const) {
    const [mine, theirs] = [did[l], did[1 - l]];
    if (landed[l] && mine.charged && theirs.family === mine.family && !theirs.charged) {
      return { kind: "charged_win", winner: l };
    }
  }
  if (landed[0] && landed[1]) return { kind: "trade", winner: null };
  for (const i of [0, 1] as const) {
    if (has(i, "blocked")) return { kind: "block", winner: i };
  }
  for (const l of [0, 1] as const) {
    if (!landed[l]) continue;
    const [mine, theirs] = [did[l], did[1 - l]];
    if (mine.family === "feint" && theirs.family === "block") return { kind: "feint_break", winner: l };
    if (mine.family === "attack" && theirs.family === "feint") return { kind: "counter", winner: l };
    return { kind: "hit", winner: l };
  }
  const tried = ([0, 1] as const).some((i) => has(i, "whiffed") || has(i, "block_failed") || has(i, "was_blocked"));
  return { kind: tried ? "whiff" : "move", winner: null };
}

export function classify(turn: TurnRecord, codes: Codes): TurnClass {
  const { kind, winner } = kindOf(turn, codes);
  const any = (name: Parameters<Codes["has"]>[1]) => codes.has(turn.outcomes[0], name) || codes.has(turn.outcomes[1], name);
  return {
    kind,
    winner,
    clash: CLASHES.has(kind),
    damage: any("hit"),
    ko: any("ko"),
    rebootStart: any("reboot_start"),
  };
}

/** Short words for a kind, for logs and markers. */
export const KIND_LABELS: Record<TurnKind, string> = {
  move: "move",
  whiff: "whiff",
  hit: "hit",
  trade: "trade",
  block: "block",
  feint_break: "feint breaks block",
  counter: "counter",
  charged_win: "charged wins",
};

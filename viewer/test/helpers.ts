// Test inputs in the engine's shapes. The names are the rules JSON of engine 0.1.0 (`ibc_abi::ACTION_NAMES`,
// `OUTCOME_NAMES`); tests build flags from names so they read like the combat table.

import { makeCodes } from "../src/data/codes";
import type { TurnRecord } from "../src/data/types";

export const NAMES = {
  actions: ["idle", "attack", "block", "feint", "charged_attack", "charged_feint", "forward", "back"],
  outcomes: [
    "rebooting",
    "unaffordable",
    "moved",
    "move_blocked",
    "landed",
    "hit",
    "blocked",
    "was_blocked",
    "whiffed",
    "block_failed",
    "knocked_back",
    "reboot_start",
    "ko",
    "advanced",
  ],
};

export const codes = makeCodes(NAMES);

export function id(action: string): number {
  const i = NAMES.actions.indexOf(action);
  if (i < 0) throw new Error(`no action ${action}`);
  return i;
}

export function flags(...names: string[]): number {
  return names.reduce((f, n) => {
    const bit = NAMES.outcomes.indexOf(n);
    if (bit < 0) throw new Error(`no outcome ${n}`);
    return f | (1 << bit);
  }, 0);
}

export interface Side {
  action: string;
  outcomes?: string[];
  damage?: number;
  from?: number;
  to?: number;
}

/** A turn of two adjacent robots at tiles 4 and 5 unless the sides say otherwise. */
export function turn(a: Side, b: Side, index = 0): TurnRecord {
  return {
    turn: index,
    actions: [id(a.action), id(b.action)],
    outcomes: [flags(...(a.outcomes ?? [])), flags(...(b.outcomes ?? []))],
    damage: [a.damage ?? 0, b.damage ?? 0],
    from: [a.from ?? 4, b.from ?? 5],
    to: [a.to ?? a.from ?? 4, b.to ?? b.from ?? 5],
  };
}

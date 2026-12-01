// Action ids and outcome bits, decoded with the names the rules JSON carries (`rules.actions`,
// `rules.outcomes`), so the viewer holds no copy of the ABI's numbering. What the viewer needs to know about
// an action (is it an attack, a feint, a block, a move, and is it charged) is read from its name.

import type { Rules } from "./types";

/** What an action is, for the viewer's purposes. */
export type ActionFamily = "idle" | "attack" | "feint" | "block" | "move" | "unknown";

export interface ActionInfo {
  id: number;
  /** The ABI name, e.g. `charged_attack`. */
  name: string;
  /** Shown to people: `charged attack`. */
  label: string;
  family: ActionFamily;
  charged: boolean;
  /** For a move: +1 toward the opponent (`forward`), -1 toward the robot's own wall (`back`); else 0. */
  step: number;
}

/** Outcome names this viewer reads. Any other name the rules carry is still shown, just not interpreted. */
export type OutcomeName =
  | "rebooting"
  | "unaffordable"
  | "moved"
  | "move_blocked"
  | "landed"
  | "hit"
  | "blocked"
  | "was_blocked"
  | "whiffed"
  | "block_failed"
  | "knocked_back"
  | "reboot_start"
  | "ko"
  | "advanced";

export interface Codes {
  action(id: number): ActionInfo;
  /** Every outcome name set in `flags`, in bit order. */
  outcomeNames(flags: number): string[];
  /** Whether `flags` has the named bit. A name the rules do not carry is never set. */
  has(flags: number, name: OutcomeName): boolean;
}

function describe(id: number, name: string | undefined): ActionInfo {
  if (name === undefined) {
    return { id, name: `action_${id}`, label: `action ${id}`, family: "unknown", charged: false, step: 0 };
  }
  const charged = name.startsWith("charged_");
  const base = charged ? name.slice("charged_".length) : name;
  let family: ActionFamily = "unknown";
  let step = 0;
  if (base === "idle") family = "idle";
  else if (base === "attack") family = "attack";
  else if (base === "feint") family = "feint";
  else if (base === "block") family = "block";
  else if (base === "forward" || base === "back") {
    family = "move";
    step = base === "forward" ? 1 : -1;
  }
  return { id, name, label: name.replace(/_/g, " "), family, charged, step };
}

export function makeCodes(rules: Pick<Rules, "actions" | "outcomes">): Codes {
  const actions = new Map<number, ActionInfo>();
  const bits = new Map<string, number>();
  rules.outcomes.forEach((name, bit) => bits.set(name, bit));
  return {
    action(id) {
      let info = actions.get(id);
      if (!info) {
        info = describe(id, rules.actions[id]);
        actions.set(id, info);
      }
      return info;
    },
    outcomeNames(flags) {
      const out: string[] = [];
      rules.outcomes.forEach((name, bit) => {
        if (flags & (1 << bit)) out.push(name);
      });
      for (let bit = rules.outcomes.length; bit < 31; bit++) {
        if (flags & (1 << bit)) out.push(`bit_${bit}`);
      }
      return out;
    },
    has(flags, name) {
      const bit = bits.get(name);
      return bit !== undefined && (flags & (1 << bit)) !== 0;
    },
  };
}

/** The direction robot `side` calls forward (docs/ABI.md: side 0 starts on the left, forward is +1 tile). */
export function forwardDir(side: number): number {
  return side === 0 ? 1 : -1;
}

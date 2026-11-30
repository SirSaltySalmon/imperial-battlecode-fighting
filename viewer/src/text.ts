// Words shared by the stage and the panels.

import type { MatchEnd } from "./data/types";

export const END_TEXT: Record<MatchEnd, string> = {
  ko: "K.O.",
  double_ko: "double K.O.",
  turn_limit: "turn limit",
  unfinished: "unfinished",
};

/** "random wins (K.O.)", "draw (turn limit)". */
export function resultText(names: [string, string], winner: number | null, end: MatchEnd): string {
  const who = winner === 0 || winner === 1 ? `${names[winner]} wins` : "draw";
  return `${who} (${END_TEXT[end] ?? end})`;
}

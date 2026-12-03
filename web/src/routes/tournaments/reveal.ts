// What changed between two responses for the same bracket, so the page can play the reveal on exactly those
// pairings, once. Pure, tested in test/tournaments/reveal.test.ts.

import type { Tournament } from "@/lib/api";

export interface RevealDiff {
  /** Pairings whose result was not public and now is. Usually sealed or running before; ready or waiting when
   * it was queued, played and revealed between two responses (or while the tab was hidden). */
  pairings: ReadonlySet<number>;
  /** Seats ("6:a") that were not known and now hold the winner of one of those pairings. */
  seats: ReadonlySet<string>;
}

export const NO_REVEAL: RevealDiff = { pairings: new Set(), seats: new Set() };

export function seatKey(idx: number, side: "a" | "b"): string {
  return `${idx}:${side}`;
}

/** Nothing on the first response (`prev` undefined), nothing for another tournament, nothing for pairings that
 * were already done. */
export function diffReveal(prev: Tournament | undefined, next: Tournament): RevealDiff {
  if (!prev || prev.id !== next.id) return NO_REVEAL;
  const before = new Map(prev.rounds.flatMap((r) => r.pairings).map((p) => [p.idx, p]));
  const pairings = new Set<number>();
  for (const r of next.rounds)
    for (const p of r.pairings) {
      const was = before.get(p.idx)?.state;
      if (p.state === "done" && was !== undefined && was !== "done" && was !== "bye" && was !== "empty") pairings.add(p.idx);
    }
  if (pairings.size === 0) return NO_REVEAL;
  const winners = new Set(
    next.rounds.flatMap((r) => r.pairings).filter((p) => pairings.has(p.idx) && p.winner !== null).map((p) => p.winner),
  );
  const seats = new Set<string>();
  for (const r of next.rounds)
    for (const p of r.pairings) {
      const was = before.get(p.idx);
      if (!was || pairings.has(p.idx)) continue;
      if (was.a === null && p.a !== null && winners.has(p.a)) seats.add(seatKey(p.idx, "a"));
      if (was.b === null && p.b !== null && winners.has(p.b)) seats.add(seatKey(p.idx, "b"));
    }
  return { pairings, seats };
}

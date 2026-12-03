// The tournament fixtures (test/fixtures/tournaments), read as the API responses they hold, and a generator
// of larger brackets for checking size.

import { readFileSync } from "node:fs";
import { join } from "node:path";
import type { Pairing, Round, Tournament, TournamentList } from "../../src/lib/api";

const DIR = join(__dirname, "..", "fixtures", "tournaments");

/** The body of the first (or the named) response in a fixture file. */
export function fixture<T = Tournament>(file: string, key?: string): T {
  const all = JSON.parse(readFileSync(join(DIR, file), "utf8")) as Record<string, { body: unknown }>;
  const entry = key ? all[key] : Object.values(all)[0];
  if (!entry) throw new Error(`${file}: no response ${key ?? ""}`);
  return structuredClone(entry.body) as T;
}

export const list = () => fixture<TournamentList>("list.json");

function pairing(idx: number, over: Partial<Pairing> = {}): Pairing {
  return {
    idx,
    held: false,
    revealed: false,
    state: "waiting",
    a: null,
    b: null,
    a_name: null,
    b_name: null,
    seed_a: null,
    seed_b: null,
    winner: null,
    games_won: null,
    score: null,
    decided_by: null,
    series_id: null,
    decided: null,
    ...over,
  };
}

/** A single-elimination bracket of `n` (a power of two) entrants, first round in play, the rest waiting. */
export function singleRounds(n: number): Round[] {
  const rounds: Round[] = [];
  let idx = 0;
  const total = Math.log2(n);
  for (let r = 0; r < total; r++) {
    const count = n >> (r + 1);
    rounds.push({
      name: count === 1 ? "Final" : count === 2 ? "Semi-finals" : `Round of ${count * 2}`,
      stage: "winners",
      round: r + 1,
      from_end: total - 1 - r,
      pairings: Array.from({ length: count }, (_, j) =>
        r === 0
          ? pairing(idx++, { state: "running", a: `t${2 * j}`, b: `t${2 * j + 1}`, a_name: `team ${2 * j}`, b_name: `team ${2 * j + 1}`, seed_a: j + 1, seed_b: n - j })
          : pairing(idx++),
      ),
    });
  }
  return rounds;
}

/** A double-elimination bracket of `n` (a power of two, at least 4) entrants, every pairing waiting. */
export function doubleRounds(n: number): Round[] {
  const rounds: Round[] = [];
  let idx = 0;
  const w = Math.log2(n);
  for (let r = 0; r < w; r++)
    rounds.push({ name: `Winners round ${r + 1}`, stage: "winners", round: r + 1, from_end: 0, pairings: Array.from({ length: n >> (r + 1) }, () => pairing(idx++)) });
  const l = 2 * (w - 1);
  for (let r = 0; r < l; r++) {
    const count = n >> (2 + Math.floor(r / 2));
    rounds.push({ name: `Losers round ${r + 1}`, stage: "losers", round: r + 1, from_end: 0, pairings: Array.from({ length: count }, () => pairing(idx++)) });
  }
  rounds.push({ name: "Grand final", stage: "final", round: 1, from_end: 0, pairings: [pairing(idx++)] });
  rounds.push({ name: "Grand final reset", stage: "final", round: 2, from_end: 0, pairings: [pairing(idx++)] });
  return rounds;
}

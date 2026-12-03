// The "Live Finals" fixture after semi-final 1 (ram v gyro, sealed) is revealed: ram 3-0, into the final.
// The same response is test/fixtures/tournaments/single8-live2.semi1-revealed.public.json, which the screenshots
// serve after the running one to play the reveal (web/e2e/tournaments.shots.mjs).

import type { Tournament } from "../../src/lib/api";

export function revealSemiFinal(t: Tournament): Tournament {
  const next = structuredClone(t);
  const semi = next.rounds[1]!.pairings[0]!;
  Object.assign(semi, {
    state: "done",
    revealed: true,
    winner: semi.a,
    games_won: [3, 0],
    score: [240, 30],
    decided_by: "games",
    series_id: "s00000000000000a1",
  });
  const final = next.rounds[2]!.pairings[0]!;
  Object.assign(final, { a: semi.a, a_name: semi.a_name, seed_a: semi.seed_a });
  return next;
}

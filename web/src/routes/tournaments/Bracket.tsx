// The bracket: rounds as columns, left to right, with lines from each pairing to the one its winner moves to.
// Positions come from `layoutBracket`; this draws them. It scrolls sideways inside its own box, the round
// names at the top of their columns.

import { useReducedMotion } from "motion/react";
import * as m from "motion/react-m";
import { useMemo } from "react";
import type { Pairing, Tournament } from "@/lib/api";
import { transition } from "@/lib/motion";
import { layoutBracket, type LaidBox } from "./layout";
import { PairingBox, REVEAL_DELAY } from "./PairingBox";
import { NO_REVEAL, seatKey, type RevealDiff } from "./reveal";

/** The winner of this pairing is publicly known, so the line from it carries a team. */
const carries = (p: Pairing | undefined) => p !== undefined && p.winner !== null && (p.state === "done" || p.state === "bye");

export function Bracket({ t, ownTeam, reveal = NO_REVEAL }: { t: Pick<Tournament, "rounds" | "live_rounds">; ownTeam: string | null; reveal?: RevealDiff }) {
  const layout = useMemo(() => layoutBracket(t.rounds, t.live_rounds), [t.rounds, t.live_rounds]);
  const pairings = useMemo(() => new Map(t.rounds.flatMap((r) => r.pairings).map((p) => [p.idx, p])), [t.rounds]);
  const reduced = useReducedMotion() ?? false;
  const play = reduced ? NO_REVEAL : reveal;

  const boxesByRound = new Map<number, LaidBox[]>();
  for (const b of layout.boxes) boxesByRound.set(b.round, [...(boxesByRound.get(b.round) ?? []), b]);

  return (
    <section aria-label="Bracket" className="-mx-4 overflow-x-auto px-4 pb-2 sm:-mx-6 sm:px-6">
      <div className="relative" style={{ width: layout.width, height: layout.height }}>
        <svg aria-hidden className="absolute inset-0 overflow-visible" width={layout.width} height={layout.height} fill="none">
          {layout.connectors.map((c) => (
            <path key={`${c.from}-${c.to}`} d={c.d} className="stroke-line" strokeWidth={1} />
          ))}
          {layout.connectors
            .filter((c) => carries(pairings.get(c.from)))
            .map((c) =>
              play.pairings.has(c.from) ? (
                <m.path
                  key={`${c.from}-${c.to}-on`}
                  d={c.d}
                  className="stroke-line-strong"
                  strokeWidth={1}
                  initial={{ pathLength: 0 }}
                  animate={{ pathLength: 1 }}
                  transition={{ ...transition.slow, delay: REVEAL_DELAY.line }}
                />
              ) : (
                <path key={`${c.from}-${c.to}-on`} d={c.d} className="stroke-line-strong" strokeWidth={1} />
              ),
            )}
        </svg>
        {layout.headings.map((h) => (
          <div key={h.round}>
            <h3 className="absolute flex h-6 items-center gap-1.5 text-sm font-medium whitespace-nowrap text-ink-2" style={{ left: h.x, top: h.y }}>
              {t.rounds[h.round]!.name}
              {h.held && <span className="font-normal text-ink-3">· live</span>}
            </h3>
            {(boxesByRound.get(h.round) ?? []).map((b) => {
              const p = pairings.get(b.idx)!;
              return (
                <PairingBox
                  key={b.idx}
                  p={p}
                  x={b.x}
                  y={b.y}
                  ownTeam={ownTeam}
                  reveal={play.pairings.has(p.idx)}
                  filled={{ a: play.seats.has(seatKey(p.idx, "a")), b: play.seats.has(seatKey(p.idx, "b")) }}
                />
              );
            })}
          </div>
        ))}
      </div>
    </section>
  );
}

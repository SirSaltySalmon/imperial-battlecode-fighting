// One pairing on the bracket: two seat rows (seed, team, games won) and a caption line under them that says
// how it stands. `reveal` plays the one authored moment of the site on it (docs/DESIGN.md, "Motion").

import { Flag } from "lucide-react";
import * as m from "motion/react-m";
import type { ReactNode } from "react";
import type { Pairing } from "@/lib/api";
import { cn } from "@/lib/cn";
import { decidedText, isFlagged, pairingSide, pairingStateText } from "@/lib/format";
import { transition } from "@/lib/motion";
import { Tag, TeamLink, TextLink } from "@/ui";
import { BOX_H, BOX_W, CAPTION_H } from "./layout";
import { gamesText } from "./text";

/** When each part of the reveal starts, in seconds: the hatching fades at once, the games won arrive, the line
 * to the next round draws, and the seat it feeds fills. All of it is over in under 0.7 s. */
export const REVEAL_DELAY = { score: 0.12, line: 0.2, seat: 0.4 } as const;

export interface PairingBoxProps {
  p: Pairing;
  x: number;
  y: number;
  /** The signed-in team, whose rows are marked. */
  ownTeam: string | null;
  /** Play the reveal: this pairing became public while the page was open. */
  reveal: boolean;
  /** Seats that just became known because of a reveal: they fade in. */
  filled: { a: boolean; b: boolean };
}

export function PairingBox({ p, x, y, ownTeam, reveal, filled }: PairingBoxProps) {
  const unused = p.state === "empty";
  return (
    <div className="absolute" style={{ left: x, top: y, width: BOX_W }}>
      <div
        className={cn("flex flex-col overflow-hidden rounded-sm border border-line", unused ? "hatch bg-canvas" : "bg-surface")}
        style={{ height: BOX_H }}
      >
        <Seat p={p} side="a" ownTeam={ownTeam} reveal={reveal} filled={filled.a} />
        <div className="border-t border-line" />
        <Seat p={p} side="b" ownTeam={ownTeam} reveal={reveal} filled={filled.b} />
      </div>
      <Caption p={p} />
    </div>
  );
}

function Seat({ p, side, ownTeam, reveal, filled }: { p: Pairing; side: "a" | "b"; ownTeam: string | null; reveal: boolean; filled: boolean }) {
  const id = side === "a" ? p.a : p.b;
  const name = side === "a" ? p.a_name : p.b_name;
  const seed = side === "a" ? p.seed_a : p.seed_b;
  const won = p.winner !== null && p.winner === id;
  const own = id !== null && id === ownTeam;
  const unknown = id === null && p.state !== "bye" && p.state !== "empty";
  const body = (
    <>
      <span className="nums w-5 shrink-0 text-right text-xs text-ink-3">{seed ?? ""}</span>
      <span className="flex min-w-0 flex-1" title={name ?? undefined}>
        {id !== null && name !== null ? (
          <TeamLink id={id} name={name} winner={won} own={own} className={cn("text-sm", p.state === "done" && !won && "text-ink-2")} />
        ) : (
          <span className="truncate text-sm text-ink-3">{p.state === "empty" ? "" : pairingSide(p, side)}</span>
        )}
      </span>
      <Score p={p} side={side} won={won} reveal={reveal} />
    </>
  );
  const classes = cn("flex min-h-0 flex-1 items-center gap-2 pl-1", unknown && "hatch", own && "bg-accent-soft");
  if (filled)
    return (
      <m.div className={classes} initial={{ opacity: 0 }} animate={{ opacity: 1 }} transition={{ ...transition.base, delay: REVEAL_DELAY.seat }}>
        {body}
      </m.div>
    );
  return (
    <div className={classes}>
      {body}
    </div>
  );
}

/** The games-won cell. Hatched where a held result will be; empty while it is played. */
function Score({ p, side, won, reveal }: { p: Pairing; side: "a" | "b"; won: boolean; reveal: boolean }) {
  const cell = "relative flex h-full w-9 shrink-0 items-center justify-end border-l border-line pr-2 text-sm nums";
  if (p.state === "ready" || p.state === "sealed") return <span aria-hidden className={cn(cell, "hatch")} />;
  if (p.state !== "done" || !p.games_won) return <span aria-hidden className={cn(cell, "border-transparent")} />;
  const n = gamesText(p.games_won[side === "a" ? 0 : 1]);
  const weight = won ? "font-semibold text-ink" : "text-ink-2";
  if (!reveal) return <span className={cn(cell, weight)}>{n}</span>;
  return (
    <span className={cn(cell, weight)}>
      <m.span aria-hidden className="hatch absolute inset-0" initial={{ opacity: 1 }} animate={{ opacity: 0 }} transition={transition.slow} />
      <m.span initial={{ opacity: 0, y: 4 }} animate={{ opacity: 1, y: 0 }} transition={{ ...transition.slow, delay: REVEAL_DELAY.score }}>
        {n}
      </m.span>
    </span>
  );
}

function Caption({ p }: { p: Pairing }) {
  let left: ReactNode = null;
  switch (p.state) {
    case "empty":
      left = <span className="text-ink-3">{pairingStateText(p.state)}</span>;
      break;
    case "running":
    case "ready":
    case "sealed":
      left = <Tag>{pairingStateText(p.state)}</Tag>;
      break;
    case "done":
      if (p.decided_by && p.decided_by !== "games") {
        const flagged = isFlagged(p);
        left = (
          <span title={`Decided on ${decidedText(p)}`} className={cn("flex min-w-0 items-center gap-1", flagged ? "text-warn" : "text-ink-3")}>
            {flagged && <Flag aria-hidden size={12} strokeWidth={1.75} className="shrink-0" />}
            <span className="truncate">{p.decided_by === "seed" ? "Won on seed" : `Won on ${decidedText(p)}`}</span>
          </span>
        );
      }
      break;
  }
  const series = p.revealed && p.series_id ? `/series/${encodeURIComponent(p.series_id)}` : null;
  if (!left && !series) return null;
  return (
    <div className="flex items-end gap-2 text-xs" style={{ height: CAPTION_H }}>
      <div className="flex min-w-0 flex-1">{left}</div>
      {series && (
        <TextLink to={series} className="shrink-0">
          Series
        </TextLink>
      )}
    </div>
  );
}

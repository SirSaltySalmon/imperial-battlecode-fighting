// The parts every list of matches, series and pairings is built from: the two sides, and how the games split
// between them. Side A is always Ember and side B always Tide, here and in the replay viewer.

import type { ReactNode } from "react";
import { Link } from "react-router";
import { cn } from "@/lib/cn";
import { formatAgo, formatTime } from "@/lib/format";

export type Side = "a" | "b";

/** The square that says which side a team is on. The colour is doubled by a letter for screen readers. */
export function SideMark({ side, className }: { side: Side; className?: string }) {
  return (
    <span className={cn("inline-block size-2 shrink-0 rounded-[2px]", side === "a" ? "bg-ember" : "bg-tide", className)}>
      <span className="sr-only">{side === "a" ? "Side A" : "Side B"}</span>
    </span>
  );
}

/** A team's name as a link to its profile. `side` adds its mark; `winner` sets it in the stronger weight. */
export function TeamLink({
  id,
  name,
  side,
  winner = false,
  own = false,
  className,
}: {
  id: string;
  name: string;
  side?: Side;
  winner?: boolean;
  /** The signed-in team. */
  own?: boolean;
  className?: string;
}) {
  return (
    <Link
      to={`/teams/${encodeURIComponent(id)}`}
      className={cn("inline-flex max-w-full min-w-0 items-center gap-1.5 text-ink hover:underline", winner && "font-semibold", className)}
    >
      {side && <SideMark side={side} />}
      <span className="truncate">{name}</span>
      {own && <span className="shrink-0 text-xs font-normal text-ink-3">you</span>}
    </Link>
  );
}

/**
 * How a series split: side A's wins, a bar divided in the same proportion, side B's wins. Draws are the
 * neutral stretch in the middle. The numbers carry the fact; the bar lets a column of them be compared.
 */
export function ScoreRail({ a, b, draws = 0, className }: { a: number; b: number; draws?: number; className?: string }) {
  const total = a + b + draws;
  const label = `${a}–${b}${draws ? `, ${draws} drawn` : ""}`;
  return (
    <span className={cn("inline-flex items-center gap-2", className)} role="img" aria-label={label}>
      <span aria-hidden className={cn("nums w-4 text-right text-sm", a > b ? "font-semibold text-ink" : "text-ink-2")}>
        {a}
      </span>
      <span aria-hidden className="flex h-1.5 w-16 overflow-hidden rounded-[2px] bg-line">
        {total > 0 && (
          <>
            <span className="bg-ember" style={{ width: `${(a / total) * 100}%` }} />
            <span className="bg-line-strong" style={{ width: `${(draws / total) * 100}%` }} />
            <span className="bg-tide" style={{ width: `${(b / total) * 100}%` }} />
          </>
        )}
      </span>
      <span aria-hidden className={cn("nums w-4 text-sm", b > a ? "font-semibold text-ink" : "text-ink-2")}>
        {b}
      </span>
    </span>
  );
}

/** A moment: "3 min ago" in a list, with the exact local time on hover and for machines. */
export function Time({ iso, exact = false, className }: { iso: string | null | undefined; exact?: boolean; className?: string }) {
  if (!iso) return <span className={cn("text-ink-3", className)}>—</span>;
  return (
    <time dateTime={iso} title={formatTime(iso)} className={cn("nums", className)}>
      {exact ? formatTime(iso) : formatAgo(iso)}
    </time>
  );
}

/** Text links inside prose and tables: the accent colour, underlined on hover. */
export function TextLink({ to, external = false, className, children }: { to: string; external?: boolean; className?: string; children: ReactNode }) {
  const classes = cn("text-accent-text underline-offset-2 hover:underline", className);
  if (external || /^(https?:)?\/\//.test(to) || to.startsWith("/v1/") || to.startsWith("/viewer/")) {
    return (
      <a href={to} className={classes}>
        {children}
      </a>
    );
  }
  return (
    <Link to={to} className={classes}>
      {children}
    </Link>
  );
}

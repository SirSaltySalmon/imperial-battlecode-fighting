// "Game 2 of 3", with the games either side and the series. No scores: the watch page does not spoil.

import { ChevronLeft, ChevronRight } from "lucide-react";
import { Link } from "react-router";
import type { Match } from "@/lib/api";
import { cn } from "@/lib/cn";
import { neighbours } from "./lib";
import type { SeriesDetail } from "./queries";

const step = "inline-flex h-8 items-center gap-1 rounded-sm px-2 text-base text-accent-text hover:bg-wash";

export function GameNav({ m, series }: { m: Pick<Match, "index" | "series_id">; series: SeriesDetail | undefined }) {
  const { prev, next } = series ? neighbours(series.matches, m.index) : { prev: null, next: null };
  const href = (g: Match) => `/matches/${encodeURIComponent(g.match_id)}`;
  return (
    <nav aria-label="Games of this series" className="flex items-center gap-1">
      {prev ? (
        <Link to={href(prev)} className={step}>
          <ChevronLeft aria-hidden size={16} strokeWidth={1.5} />
          Game {prev.index + 1}
        </Link>
      ) : (
        <span className={cn(step, "invisible")} aria-hidden>
          <ChevronLeft size={16} /> Game 0
        </span>
      )}
      <Link to={`/series/${encodeURIComponent(m.series_id)}`} className="inline-flex h-8 items-center px-2 text-base whitespace-nowrap text-ink hover:underline">
        Game {m.index + 1}
        {series ? ` of ${series.games}` : ""}
        <span className="sr-only">, open the series</span>
      </Link>
      {next ? (
        <Link to={href(next)} className={step}>
          Game {next.index + 1}
          <ChevronRight aria-hidden size={16} strokeWidth={1.5} />
        </Link>
      ) : (
        <span className={cn(step, "invisible")} aria-hidden>
          Game 0 <ChevronRight size={16} />
        </span>
      )}
    </nav>
  );
}

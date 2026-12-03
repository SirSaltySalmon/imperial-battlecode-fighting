// A team's recent series, from its own side: the opponent, the result in words, the kind, when. Each links to
// the series. No score rail: Ember and Tide name the sides of one game, and a team changes side game by game,
// so a bar coloured from one team's point of view would claim a side it did not keep.

import type { UseQueryResult } from "@tanstack/react-query";
import { Swords } from "lucide-react";
import { Link } from "react-router";
import type { MatchPage } from "@/lib/api";
import { cn } from "@/lib/cn";
import { Button, EmptyState, ErrorNotice, Panel, SkeletonRows, TD, TH, TR, Table, TeamLink, Time } from "@/ui";
import { kindLabel, pageSeries, resultText, seriesFrom, type SeriesFromTeam } from "./logic";

export function TeamSeries({ teamId, query, before }: { teamId: string; query: UseQueryResult<MatchPage>; before: string | null }) {
  const page = query.data ? pageSeries(query.data.matches, query.data.next) : undefined;
  const series = page ? page.series.map((s) => seriesFrom(s, teamId)) : [];
  const paging = page && (before !== null || page.next !== null);
  return (
    <Panel title={before ? "Older series" : "Recent series"} flush>
      {query.isError && !page ? (
        <div className="p-4">
          <ErrorNotice error={query.error} retry={() => void query.refetch()} title="The series did not load" />
        </div>
      ) : !page ? (
        <SkeletonRows rows={8} />
      ) : series.length === 0 ? (
        <EmptyState icon={<Swords aria-hidden size={20} strokeWidth={1.5} />} title={before ? "No older series" : "No series yet"}>
          {before ? "This team played nothing before these." : "Series appear here once this team plays a ranked series or a scrim."}
        </EmptyState>
      ) : (
        <div aria-busy={query.isPlaceholderData || undefined}>
          <SeriesTable rows={series} />
        </div>
      )}
      {paging && (
        <nav aria-label="Pages" className="flex items-center justify-between gap-2 border-t border-line px-4 py-2">
          {before !== null ? (
            <Button asChild variant="ghost" size="sm">
              <Link to={{ search: "" }}>Latest</Link>
            </Button>
          ) : (
            <span />
          )}
          {page.next !== null && (
            <Button asChild variant="ghost" size="sm">
              <Link to={{ search: `?before=${encodeURIComponent(page.next)}` }}>Older</Link>
            </Button>
          )}
        </nav>
      )}
    </Panel>
  );
}

function SeriesTable({ rows }: { rows: SeriesFromTeam[] }) {
  return (
    <Table label="Recent series">
      <thead>
        <tr>
          <TH>Result</TH>
          <TH>Opponent</TH>
          <TH className="hidden sm:table-cell">Kind</TH>
          <TH align="right">When</TH>
        </tr>
      </thead>
      <tbody>
        {rows.map((s) => (
          <TR key={s.series_id} interactive>
            <TD>
              <Link
                to={`/series/${encodeURIComponent(s.series_id)}`}
                className={cn(
                  "nums hover:underline",
                  s.result === "won" ? "font-semibold text-ink" : s.result === "playing" ? "text-ink-3" : "text-ink-2",
                )}
              >
                {resultText(s)}
              </Link>
            </TD>
            <TD className="w-full max-w-0">
              <span title={s.opponent.name} className="flex min-w-0">
                <TeamLink id={s.opponent.team_id} name={s.opponent.name} />
              </span>
            </TD>
            <TD className="hidden text-ink-2 sm:table-cell">{kindLabel(s.kind)}</TD>
            <TD align="right" className="text-ink-3">
              <Time iso={s.when} />
            </TD>
          </TR>
        ))}
      </tbody>
    </Table>
  );
}

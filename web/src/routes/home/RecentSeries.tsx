// The team's latest series, newest first: who against whom, how the games split, and the result from the
// team's side. Each opens its series page.

import { useQuery } from "@tanstack/react-query";
import { Swords } from "lucide-react";
import { Link } from "react-router";
import { useApi } from "@/lib/app-context";
import { cn } from "@/lib/cn";
import { groupSeries } from "@/lib/format";
import { Button, EmptyState, ErrorNotice, Panel, ScoreRail, SkeletonRows, TD, TH, TR, Table, TeamLink, Time } from "@/ui";
import { kindLabel, seriesResultText } from "./logic";

/** Enough games for the last few series (a ranked series is three games by default). */
const GAMES = 40;
const SHOWN = 6;

export function recentSeriesKey(teamId: string) {
  return ["home", "series", teamId] as const;
}

export function RecentSeries({ teamId }: { teamId: string }) {
  const api = useApi();
  const q = useQuery({
    queryKey: recentSeriesKey(teamId),
    queryFn: async () => groupSeries((await api.matches({ team: teamId, limit: GAMES })).matches),
    refetchInterval: 30_000,
  });
  const more = (
    <Button asChild size="sm" variant="ghost">
      <Link to="/matches">All matches</Link>
    </Button>
  );
  return (
    <Panel title="Recent series" actions={more} flush>
      {q.isPending ? (
        <SkeletonRows rows={SHOWN} />
      ) : q.isError ? (
        <div className="p-4">
          <ErrorNotice error={q.error} retry={() => void q.refetch()} title="Could not load your matches" />
        </div>
      ) : q.data.length === 0 ? (
        <EmptyState
          icon={<Swords aria-hidden size={20} strokeWidth={1.5} />}
          title="No games yet"
          action={
            <Button asChild>
              <Link to="/scrims">Request scrim</Link>
            </Button>
          }
        >
          A valid live version plays ranked series on its own. A scrim plays one now, against a team you choose.
        </EmptyState>
      ) : (
        <Table label="Recent series of your team">
          <thead>
            <tr>
              <TH>Result</TH>
              <TH className="hidden sm:table-cell">Kind</TH>
              <TH>Side A</TH>
              <TH align="center">Games</TH>
              <TH>Side B</TH>
              <TH align="right" className="hidden sm:table-cell">
                When
              </TH>
            </tr>
          </thead>
          <tbody>
            {q.data.slice(0, SHOWN).map((s) => {
              const r = seriesResultText(s, teamId);
              return (
                <TR key={s.series_id}>
                  <TD>
                    <Link
                      to={`/series/${encodeURIComponent(s.series_id)}`}
                      className={cn("hover:underline", r.word === "Won" ? "font-medium text-ink" : "text-ink-2")}
                    >
                      {r.word} {r.score}
                    </Link>
                  </TD>
                  <TD className="hidden text-ink-2 sm:table-cell">{kindLabel(s.kind)}</TD>
                  <TD className="max-w-36 sm:max-w-52">
                    <TeamLink id={s.team_a.team_id} name={s.team_a.name} side="a" own={s.team_a.team_id === teamId} winner={s.state === "done" && s.wins_a > s.wins_b} />
                  </TD>
                  <TD align="center">
                    <ScoreRail a={s.wins_a} b={s.wins_b} draws={s.draws} />
                  </TD>
                  <TD className="max-w-36 sm:max-w-52">
                    <TeamLink id={s.team_b.team_id} name={s.team_b.name} side="b" own={s.team_b.team_id === teamId} winner={s.state === "done" && s.wins_b > s.wins_a} />
                  </TD>
                  <TD align="right" className="hidden text-ink-3 sm:table-cell">
                    <Time iso={s.when} />
                  </TD>
                </TR>
              );
            })}
          </tbody>
        </Table>
      )}
    </Panel>
  );
}

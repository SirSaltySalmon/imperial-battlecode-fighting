// The list's table: one row per series (team, score rail, team), opening in place to its games. Which rows
// are open is in the query string (`open`), so a reload or a shared link shows the same.

import { ChevronRight } from "lucide-react";
import { Fragment } from "react";
import { Link, useSearchParams } from "react-router";
import { cn } from "@/lib/cn";
import { seriesResultFor } from "@/lib/format";
import { Collapse, IconButton, ScoreRail, TD, TH, TR, Table, Tag, TeamLink, Time, Tooltip } from "@/ui";
import { GameList } from "./GameList";
import { gameStateText, isFailed, kindText, type ListedSeries } from "./lib";

export function SeriesTable({ series, ownTeam, perspective }: { series: ListedSeries[]; ownTeam: string | null; perspective: string | null }) {
  const [query, setQuery] = useSearchParams();
  const open = new Set((query.get("open") ?? "").split(",").filter(Boolean));
  const toggle = (id: string) => {
    const next = new Set(open);
    if (next.has(id)) next.delete(id);
    else next.add(id);
    setQuery(
      (q) => {
        const out = new URLSearchParams(q);
        if (next.size > 0) out.set("open", [...next].join(","));
        else out.delete("open");
        return out;
      },
      { replace: true, preventScrollReset: true },
    );
  };
  const columns = perspective ? 7 : 6;

  return (
    <Table label="Series">
      <thead>
        <tr>
          <TH className="w-10">
            <span className="sr-only">Games</span>
          </TH>
          <TH>Team</TH>
          <TH align="center">Games won</TH>
          <TH>Team</TH>
          {perspective && <TH>Result</TH>}
          <TH className="max-sm:hidden">Kind</TH>
          <TH align="right">When</TH>
        </tr>
      </thead>
      <tbody>
        {series.map((s) => (
          <Fragment key={s.series_id}>
            <SeriesRow s={s} ownTeam={ownTeam} perspective={perspective} open={open.has(s.series_id)} onToggle={() => toggle(s.series_id)} />
            <tr className={cn(open.has(s.series_id) && "border-b border-line")}>
              <td colSpan={columns} className="p-0">
                <Collapse open={open.has(s.series_id)}>
                  <div id={`games-${s.series_id}`} className="bg-canvas py-2 pr-4 pl-14 max-sm:pl-4">
                    <GameList games={s.matches} ownTeam={ownTeam} />
                    {s.partial && <PartialNote s={s} />}
                  </div>
                </Collapse>
              </td>
            </tr>
          </Fragment>
        ))}
      </tbody>
    </Table>
  );
}

function SeriesRow({
  s,
  ownTeam,
  perspective,
  open,
  onToggle,
}: {
  s: ListedSeries;
  ownTeam: string | null;
  perspective: string | null;
  open: boolean;
  onToggle: () => void;
}) {
  const done = s.state === "done";
  const result = perspective ? seriesResultFor(s, perspective) : "";
  const label = `Series ${s.team_a.name} ${s.wins_a}–${s.wins_b} ${s.team_b.name}`;
  return (
    <TR interactive current={ownTeam !== null && (s.team_a.team_id === ownTeam || s.team_b.team_id === ownTeam) && perspective !== ownTeam}>
      <TD className="pr-0">
        <IconButton size="sm" label={open ? "Hide games" : "Show games"} aria-expanded={open} aria-controls={`games-${s.series_id}`} onClick={onToggle}>
          <ChevronRight aria-hidden size={16} strokeWidth={1.5} className={cn("transition-transform duration-180 ease-out motion-reduce:transition-none", open && "rotate-90")} />
        </IconButton>
      </TD>
      <TD className="max-w-48">
        <TeamLink id={s.team_a.team_id} name={s.team_a.name} winner={done && s.wins_a > s.wins_b} own={s.team_a.team_id === ownTeam} />
      </TD>
      <TD align="center">
        <Link to={`/series/${encodeURIComponent(s.series_id)}`} aria-label={label} className="inline-flex rounded-sm px-1 py-1.5 hover:bg-wash">
          <ScoreRail a={s.wins_a} b={s.wins_b} draws={s.draws} />
        </Link>
      </TD>
      <TD className="max-w-48">
        <TeamLink id={s.team_b.team_id} name={s.team_b.name} winner={done && s.wins_b > s.wins_a} own={s.team_b.team_id === ownTeam} />
      </TD>
      {perspective && <TD className="capitalize">{result || "—"}</TD>}
      <TD className="text-ink-2 max-sm:hidden">{kindText(s.kind)}</TD>
      <TD align="right" className="text-ink-2">
        <span className="inline-flex items-center gap-2">
          {!done && <Tag tone={isFailed(s.state) ? "bad" : "neutral"}>{gameStateText(s.state)}</Tag>}
          {s.partial && (
            <Tooltip label="Only some of this series' games are on this page; the score counts those alone.">
              <span tabIndex={0} className="inline-flex">
                <Tag tone="warn">Partial</Tag>
              </span>
            </Tooltip>
          )}
          <Time iso={s.when} />
        </span>
      </TD>
    </TR>
  );
}

/** Said under the games of a partial series, where touch screens see it too. */
function PartialNote({ s }: { s: ListedSeries }) {
  return (
    <p className="py-1.5 text-sm text-ink-3">
      Only {s.matches.length === 1 ? "one game" : `${s.matches.length} games`} of this series {s.matches.length === 1 ? "is" : "are"} on this page, and the score
      above counts {s.matches.length === 1 ? "it" : "them"} alone.{" "}
      <Link to={`/series/${encodeURIComponent(s.series_id)}`} className="text-accent-text hover:underline">
        Open the series
      </Link>{" "}
      for its full score.
    </p>
  );
}

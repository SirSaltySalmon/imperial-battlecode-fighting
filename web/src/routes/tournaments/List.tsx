// `/tournaments`: every tournament, running first, then upcoming, then finished with its champion.

import { useQueries, useQuery } from "@tanstack/react-query";
import { Trophy } from "lucide-react";
import { Fragment } from "react";
import { Link } from "react-router";
import type { TournamentSummary } from "@/lib/api";
import { useApi, useSession } from "@/lib/app-context";
import { formatTime, shortId } from "@/lib/format";
import { keys, useLadder } from "@/lib/queries";
import { Button, EmptyState, ErrorNotice, Page, Panel, SkeletonRows, TD, TH, TR, Table, Tag, TeamLink, Time } from "@/ui";
import { untilText, bestOfText, championName, formatText, GROUP_TITLES, groupTournaments, progressText, statusText, statusTone, whenOf } from "./text";

const COLUMNS = 6;

export function Component() {
  const api = useApi();
  // The shared list query, polled while something is happening so a row changes group when its tournament does.
  const list = useQuery({
    queryKey: keys.tournaments,
    queryFn: () => api.tournaments(),
    refetchInterval: (q) => (q.state.data?.tournaments.some((t) => t.status === "running" || t.status === "locked") ? 15_000 : 60_000),
  });
  const { session } = useSession();
  return (
    <Page title="Tournaments">
      {list.isPending ? (
        <Panel flush>
          <SkeletonRows rows={4} />
        </Panel>
      ) : list.isError ? (
        <ErrorNotice error={list.error} retry={() => void list.refetch()} />
      ) : list.data.tournaments.length === 0 ? (
        <Panel>
          <EmptyState
            icon={<Trophy aria-hidden size={20} strokeWidth={1.5} />}
            title="No tournaments yet"
            action={
              session.isAdmin && (
                <Button asChild>
                  <Link to="/organise/tournaments">Create a tournament</Link>
                </Button>
              )
            }
          >
            Organisers create them; each appears here from its draft on.
          </EmptyState>
        </Panel>
      ) : (
        <>
          <Panel flush>
            <TournamentTable items={list.data.tournaments} />
          </Panel>
          <PausedLine until={list.data.ranked_paused_until} />
        </>
      )}
    </Page>
  );
}

/** Said once, quietly: the context bar already shows it everywhere. */
function PausedLine({ until }: { until: string | null }) {
  if (!until || Date.parse(until) <= Date.now()) return null;
  return (
    <p className="-mt-3 text-sm text-ink-3">
      Ranked play is paused while a tournament is locked or running, until{" "}
      <time dateTime={until} title={formatTime(until)} className="nums">
        {untilText(until)}
      </time>
      .
    </p>
  );
}

function TournamentTable({ items }: { items: TournamentSummary[] }) {
  const api = useApi();
  const ladder = useLadder();
  const names = new Map((ladder.data ?? []).map((r) => [r.team_id, r.team_name]));
  // Few tournaments exist at once. A running one's bracket says how far it is; a finished one's entrants name its
  // champion when the ladder no longer lists that team.
  const needed = items.filter((t) => t.status === "running" || (t.status === "finished" && t.winner && !ladder.isPending && !names.has(t.winner)));
  const details = useQueries({
    queries: needed.map((t) => ({
      queryKey: keys.tournament(t.id),
      queryFn: () => api.tournament(t.id),
      refetchInterval: t.status === "running" ? 15_000 : (false as const),
    })),
  });
  const detail = new Map(needed.map((t, i) => [t.id, details[i]?.data]));
  const progress = new Map(running(items).map((t) => [t.id, detail.get(t.id) ? progressText(detail.get(t.id)!) : null]));
  const winnerName = (t: TournamentSummary) => {
    if (!t.winner) return null;
    const d = detail.get(t.id);
    return names.get(t.winner) ?? (d ? championName(d) : null);
  };

  return (
    <Table label="Tournaments">
      <thead>
        <tr>
          <TH>Tournament</TH>
          <TH>State</TH>
          <TH className="hidden md:table-cell">Format</TH>
          <TH align="right" className="hidden sm:table-cell">
            Entrants
          </TH>
          <TH className="hidden sm:table-cell">Progress</TH>
          <TH align="right" className="hidden md:table-cell">
            When
          </TH>
        </tr>
      </thead>
      {groupTournaments(items).map(({ group, items: rows }) => (
        <Fragment key={group}>
          <tbody>
            <tr className="border-b border-line">
              <th scope="rowgroup" colSpan={COLUMNS} className="h-8 bg-sunken px-4 text-left text-xs font-medium text-ink-3">
                {GROUP_TITLES[group]}
              </th>
            </tr>
            {rows.map((t) => (
              <Row key={t.id} t={t} progress={progress.get(t.id) ?? null} winnerName={winnerName(t)} />
            ))}
          </tbody>
        </Fragment>
      ))}
    </Table>
  );
}

const running = (items: TournamentSummary[]) => items.filter((t) => t.status === "running");

function Row({ t, progress, winnerName }: { t: TournamentSummary; progress: string | null; winnerName: string | null }) {
  const when = whenOf(t);
  return (
    <TR interactive>
      <TD className="max-w-0 w-full">
        <Link to={`/tournaments/${encodeURIComponent(t.id)}`} className="block truncate font-medium text-ink hover:underline" title={t.name}>
          {t.name}
        </Link>
        {t.status !== "draft" && (
          <span className="block truncate text-xs text-ink-3 sm:hidden">
            <Outcome t={t} progress={progress} winnerName={winnerName} />
          </span>
        )}
      </TD>
      <TD>
        <Tag tone={statusTone(t.status)}>{statusText(t.status)}</Tag>
      </TD>
      <TD className="hidden text-ink-2 md:table-cell">
        {formatText(t.format)} · {bestOfText(t.games).toLowerCase()}
      </TD>
      <TD align="right" className="nums hidden sm:table-cell">
        {t.entrants ? t.entrants : <span className="text-ink-3">—</span>}
      </TD>
      <TD className="hidden text-ink-2 sm:table-cell">
        <Outcome t={t} progress={progress} winnerName={winnerName} />
      </TD>
      <TD align="right" className="hidden text-ink-2 md:table-cell">
        {when.label} <Time iso={when.at} />
      </TD>
    </TR>
  );
}

function Outcome({ t, progress, winnerName }: { t: TournamentSummary; progress: string | null; winnerName: string | null }) {
  if (t.status === "finished" && t.winner) {
    return (
      <span className="inline-flex items-center gap-1">
        <span>Won by</span>
        <TeamLink id={t.winner} name={winnerName ?? shortId(t.winner)} winner />
      </span>
    );
  }
  if (t.status === "running") return <>{progress ?? "Running"}</>;
  if (t.status === "locked") return <>Field locked, not started</>;
  return <span className="text-ink-3">—</span>;
}

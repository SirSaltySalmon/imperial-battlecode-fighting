// `/tournaments/:id`: one tournament. Before it starts, its field; after, the bracket, refetched every few
// seconds while it runs, with the reveal played on a pairing whose result became public while the page was open.

import { useQuery } from "@tanstack/react-query";
import { SearchX } from "lucide-react";
import { useState, type ReactNode } from "react";
import { Link, useParams } from "react-router";
import { ApiError, type Tournament } from "@/lib/api";
import { useApi, useSession } from "@/lib/app-context";
import { formatTime, liveRoundsText } from "@/lib/format";
import { keys } from "@/lib/queries";
import { Button, EmptyState, ErrorNotice, Page, Skeleton, Tag, TeamLink, Time } from "@/ui";
import { Bracket } from "./Bracket";
import { Field } from "./Field";
import { diffReveal, NO_REVEAL, type RevealDiff } from "./reveal";
import { bestOfText, championName, untilText, fieldText, formatText, statusText, statusTone } from "./text";

const CRUMBS = [{ label: "Tournaments", to: "/tournaments" }];

/** How often to ask again: often while pairings are being decided, now and then until a locked one starts. */
function refetchEvery(t: Tournament | undefined): number | false {
  if (t?.status === "running") return 4_000;
  if (t?.status === "locked") return 15_000;
  if (t?.status === "draft") return 60_000;
  return false;
}

/** The tournament, and what the latest response revealed compared with the one before it on this page. */
function useTournament(id: string) {
  const api = useApi();
  const q = useQuery({
    queryKey: keys.tournament(id),
    queryFn: () => api.tournament(id),
    refetchInterval: (query) => refetchEvery(query.state.data),
  });
  // Derived during render, not in an effect, so the frame that shows the new result is the one that animates it.
  // Only a response this page fetched is compared: one cached before it opened (by the list) was never seen here.
  const [mountedAt] = useState(() => Date.now());
  const [seen, setSeen] = useState<{ data: Tournament | undefined; reveal: RevealDiff }>({ data: undefined, reveal: NO_REVEAL });
  if (q.data !== undefined && q.data !== seen.data) {
    const prev = seen.data !== undefined && q.dataUpdatedAt >= mountedAt ? seen.data : undefined;
    setSeen({ data: q.data, reveal: diffReveal(prev, q.data) });
  }
  return { q, reveal: q.data === seen.data ? seen.reveal : NO_REVEAL };
}

export function Component() {
  const { id = "" } = useParams();
  const { q, reveal } = useTournament(id);
  const { session } = useSession();

  if (q.isPending) {
    return (
      <Page title="Tournament" crumbs={CRUMBS}>
        <div role="status" aria-label="Loading" className="flex flex-col gap-6">
          <Skeleton className="h-10 w-full max-w-page" />
          <Skeleton className="h-72 w-full" />
        </div>
      </Page>
    );
  }
  // A failed refetch keeps the last bracket on screen (below); only a first load that failed ends here.
  if (q.data === undefined) {
    if (q.error instanceof ApiError && q.error.status === 404) {
      return (
        <Page title="Tournament not found" crumbs={CRUMBS}>
          <EmptyState
            icon={<SearchX aria-hidden size={20} strokeWidth={1.5} />}
            title="There is no tournament with this id"
            action={
              <Button asChild>
                <Link to="/tournaments">All tournaments</Link>
              </Button>
            }
          >
            It may have been deleted, or the link is wrong.
          </EmptyState>
        </Page>
      );
    }
    return (
      <Page title="Tournament" crumbs={CRUMBS}>
        <ErrorNotice error={q.error} retry={() => void q.refetch()} />
      </Page>
    );
  }

  const t = q.data;
  const champion = championName(t);
  const started = t.rounds.length > 0;
  return (
    <Page
      title={t.name}
      crumbs={CRUMBS}
      width={started ? "full" : "page"}
      meta={<Tag tone={statusTone(t.status)}>{statusText(t.status)}</Tag>}
      description={
        t.status === "finished" && t.winner && champion ? (
          <>
            <TeamLink id={t.winner} name={champion} winner own={t.winner === session.team?.id} className="text-ink" /> won the tournament.
          </>
        ) : undefined
      }
      actions={
        t.view === "organiser" && (
          <Button asChild>
            <Link to={`/organise/tournaments/${encodeURIComponent(t.id)}`}>Run this tournament</Link>
          </Button>
        )
      }
    >
      <TournamentFacts t={t} />
      {q.isError && <ErrorNotice title="Could not refresh the bracket" error={q.error} retry={() => void q.refetch()} />}
      {started ? <Bracket t={t} ownTeam={session.team?.id ?? null} reveal={reveal} /> : <Field t={t} ownTeam={session.team?.id ?? null} />}
    </Page>
  );
}

function TournamentFacts({ t }: { t: Tournament }) {
  const paused = t.ranked_paused_until && Date.parse(t.ranked_paused_until) > Date.now() ? t.ranked_paused_until : null;
  const facts: [string, ReactNode][] = [
    ["Format", formatText(t.format)],
    ["Pairings", bestOfText(t.games)],
    ["Entrants", t.entrants.length > 0 ? t.entrants.length : fieldText(t.field)],
    ["Held for the live show", liveRoundsText(t.live_rounds) || "Nothing"],
  ];
  if (t.maps.length > 0) facts.push(["Maps", t.maps.join(", ")]);
  if (t.finished_at) facts.push(["Finished", <Time iso={t.finished_at} exact />]);
  else if (t.started_at) facts.push(["Started", <Time iso={t.started_at} />]);
  else if (t.locked_at) facts.push(["Locked", <Time iso={t.locked_at} />]);
  else facts.push(["Created", <Time iso={t.created_at} />]);
  if (paused) facts.push(["Ranked play", <span title={formatTime(paused)}>Paused until {untilText(paused)}</span>]);
  return (
    <dl className="grid grid-cols-2 gap-x-6 gap-y-3 sm:flex sm:flex-wrap sm:gap-x-8">
      {facts.map(([label, value]) => (
        <div key={label} className="flex min-w-0 flex-col gap-0.5">
          <dt className="text-sm text-ink-3">{label}</dt>
          <dd className="text-base text-ink">{value}</dd>
        </div>
      ))}
    </dl>
  );
}

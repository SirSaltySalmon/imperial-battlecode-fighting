// /organise/tournaments/:id/watch/:idx: a held pairing on a stream. It frames the sealed games in the viewer's
// live mode one by one, and reveals the result when the last one has played. Before that, nothing on the page
// gives a result away. A pairing not queued or not decided yet is waited for; a revealed one is just replays.

import { useQuery } from "@tanstack/react-query";
import { Clock, ListPlus } from "lucide-react";
import type { ReactNode } from "react";
import { Link, useParams } from "react-router";
import { RequireOrganiser } from "@/app/guards";
import { ApiError, type Series, type Tournament } from "@/lib/api";
import { useApi } from "@/lib/app-context";
import { Button, EmptyState, ErrorNotice, Notice, Page, Skeleton, Spinner } from "@/ui";
import { Replays } from "./Replays";
import { LiveShow } from "./LiveShow";
import { findPairing, refusalText, type PlacedPairing } from "./logic";
import { useOrganiserTournament, useTournamentWrite } from "./queries";
import { hasShow, sessionStore } from "./watch-state";

const TITLE = "Watch a pairing";

export function Component() {
  const { id = "", idx = "" } = useParams();
  return (
    <RequireOrganiser title={TITLE}>
      <Watch id={id} idx={Number(idx)} />
    </RequireOrganiser>
  );
}

/** Waits by polling while the pairing has nothing to watch yet. */
function waiting(t: Tournament, idx: number): boolean {
  const p = findPairing(t, idx)?.pairing;
  if (!p?.held) return false;
  return p.state === "waiting" || p.state === "ready" || (p.state === "sealed" && !p.decided);
}

function Watch({ id, idx }: { id: string; idx: number }) {
  const q = useOrganiserTournament(id, (t) => waiting(t, idx));
  const crumbs = [{ label: "Run tournaments", to: "/organise/tournaments" }, ...(q.data ? [{ label: q.data.name, to: sheet(id) }] : [])];

  if (q.isPending) {
    return (
      <Page title={TITLE} width="full" crumbs={crumbs}>
        <div role="status" aria-label="Loading" className="flex flex-col gap-4">
          <Skeleton className="h-10 w-full" />
          <Skeleton className="mx-auto aspect-[3/4] sm:aspect-video h-auto w-full max-w-[calc((100dvh-14rem)*16/9)]" />
        </div>
      </Page>
    );
  }
  if (q.isError && q.data === undefined) {
    return (
      <Page title={TITLE} crumbs={crumbs}>
        <ErrorNotice
          error={q.error}
          retry={q.error instanceof ApiError && q.error.status === 404 ? undefined : () => void q.refetch()}
          title={q.error instanceof ApiError && q.error.status === 404 ? "There is no tournament with this id" : "The tournament did not load"}
        />
      </Page>
    );
  }

  const t = q.data!;
  const placed = Number.isInteger(idx) ? findPairing(t, idx) : null;
  if (!placed) {
    return (
      <Page title={TITLE} crumbs={crumbs}>
        <EmptyState title="This tournament has no such pairing" action={<BackButton id={id} />}>
          {t.rounds.length === 0 ? "Its bracket is drawn when it starts." : "Pick a pairing from the run sheet."}
        </EmptyState>
      </Page>
    );
  }
  const p = placed.pairing;
  const title = `${placed.label}: ${p.a_name ?? "to be decided"} v ${p.b_name ?? "to be decided"}`;
  const pageCrumbs = [...crumbs, { label: placed.label }];

  if (p.state === "done" && p.series_id && !hasShow(sessionStore(), p.series_id)) {
    return (
      <Page title={title} width="full" crumbs={pageCrumbs} description="Revealed: its games are public, so they play in the ordinary viewer.">
        <SeriesLoader id={p.series_id}>{(series) => <Replays series={series} pairing={p} />}</SeriesLoader>
      </Page>
    );
  }
  if ((p.state === "sealed" && p.decided) || (p.state === "done" && p.series_id)) {
    return (
      <Page title={title} width="full" crumbs={pageCrumbs} bare>
        <SeriesLoader id={p.series_id!}>{(series) => <LiveShow t={t} placed={placed} series={series} />}</SeriesLoader>
      </Page>
    );
  }
  return (
    <Page title={title} crumbs={pageCrumbs}>
      <NotYet t={t} placed={placed} />
    </Page>
  );
}

const sheet = (id: string) => `/organise/tournaments/${encodeURIComponent(id)}`;

function BackButton({ id }: { id: string }) {
  return (
    <Button asChild>
      <Link to={sheet(id)}>Back to the run sheet</Link>
    </Button>
  );
}

function SeriesLoader({ id, children }: { id: string; children: (s: Series) => ReactNode }) {
  const api = useApi();
  // Sealed games do not change: one fetch is enough.
  const q = useQuery({ queryKey: ["organise-tournaments", "series", id], queryFn: () => api.series(id), staleTime: Infinity });
  if (q.isPending) return <Skeleton className="mx-auto aspect-[3/4] sm:aspect-video h-auto w-full max-w-[calc((100dvh-14rem)*16/9)]" />;
  if (q.isError) return <ErrorNotice error={q.error} retry={() => void q.refetch()} title="The pairing's games did not load" />;
  return <>{children(q.data)}</>;
}

/** Not queued, or queued and still playing: say so and wait. Nothing is framed. */
function NotYet({ t, placed }: { t: Tournament; placed: PlacedPairing }) {
  const api = useApi();
  const p = placed.pairing;
  const queue = useTournamentWrite(t.id, () => api.queuePairing(t.id, p.idx));
  if (!p.held) {
    return (
      <EmptyState title="This pairing is not in a live round" action={<BackButton id={t.id} />}>
        It plays and is revealed by itself, and its games are on the public bracket once it is decided.
      </EmptyState>
    );
  }
  if (p.state === "sealed") {
    return (
      <Notice title="Its games are being played" action={<Spinner label="Waiting for the games" />}>
        This page opens the viewer by itself when the last game is done.
      </Notice>
    );
  }
  if (p.state === "ready") {
    return (
      <div className="flex flex-col gap-3">
        <EmptyState
          icon={<ListPlus aria-hidden size={20} strokeWidth={1.5} />}
          title="Not queued yet"
          action={
            <Button variant="primary" loading={queue.isPending} onClick={() => queue.mutate()}>
              Queue games
            </Button>
          }
        >
          Both teams are known. Queue its games; this page opens the viewer when they are done.
        </EmptyState>
        {queue.error && (
          <Notice tone="bad" title="The games were not queued">
            {refusalText(queue.error)}
          </Notice>
        )}
      </div>
    );
  }
  return (
    <EmptyState icon={<Clock aria-hidden size={20} strokeWidth={1.5} />} title="Its teams are not known yet" action={<BackButton id={t.id} />}>
      {placed.waitingFor
        ? `A seat waits for the ${placed.waitingFor.toLowerCase()} to be revealed. This page follows along by itself.`
        : "A seat waits for an earlier pairing to be revealed. This page follows along by itself."}
    </EmptyState>
  );
}

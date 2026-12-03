// /organise/tournaments/:id: the run sheet. It always says what to do next: lock, start, the held pairings
// one by one, then resume ranked play.

import { ExternalLink } from "lucide-react";
import { Link, useParams } from "react-router";
import { RequireOrganiser } from "@/app/guards";
import type { Tournament } from "@/lib/api";
import { ApiError } from "@/lib/api";
import { Button, EmptyState, ErrorNotice, Page, Panel, Skeleton, TD, TH, TR, Table, Tag } from "@/ui";
import { Entrants } from "./Entrants";
import { HeldPairings } from "./HeldPairings";
import { NextStep } from "./NextStep";
import { Settings } from "./Settings";
import { StatusTag } from "./StatusTag";
import { automaticProgress } from "./logic";
import { useOrganiserTournament } from "./queries";

const LIST = { label: "Run tournaments", to: "/organise/tournaments" };

export function Component() {
  return (
    <RequireOrganiser title="Run a tournament">
      <RunSheet id={useParams().id ?? ""} />
    </RequireOrganiser>
  );
}

function RunSheet({ id }: { id: string }) {
  const q = useOrganiserTournament(id, (t) => t.status === "running");
  if (q.isPending) {
    return (
      <Page title="Run a tournament" crumbs={[LIST, { label: "Loading…" }]}>
        <div role="status" aria-label="Loading" className="flex flex-col gap-6">
          <Skeleton className="h-24 w-full" />
          <Skeleton className="h-64 w-full" />
        </div>
      </Page>
    );
  }
  if (q.isError && q.data === undefined) {
    const missing = q.error instanceof ApiError && q.error.status === 404;
    return (
      <Page title={missing ? "No such tournament" : "Run a tournament"} crumbs={[LIST]}>
        {missing ? (
          <EmptyState
            title="There is no tournament with this id"
            action={
              <Button asChild>
                <Link to="/organise/tournaments">All tournaments</Link>
              </Button>
            }
          >
            It may have been mistyped, or the link is from another server.
          </EmptyState>
        ) : (
          <ErrorNotice error={q.error} retry={() => void q.refetch()} title="The tournament did not load" />
        )}
      </Page>
    );
  }
  const t = q.data!;
  return (
    <Page
      title={t.name}
      crumbs={[LIST, { label: t.name }]}
      meta={<StatusTag status={t.status} />}
      actions={
        t.status !== "draft" && t.status !== "locked" ? (
          <Button asChild variant="ghost">
            <Link to={`/tournaments/${encodeURIComponent(t.id)}`}>
              <ExternalLink aria-hidden size={16} strokeWidth={1.5} />
              Public bracket
            </Link>
          </Button>
        ) : undefined
      }
    >
      <NextStep t={t} />
      {(t.status === "running" || t.status === "finished") && (
        <>
          <AutomaticRounds t={t} />
          <HeldPairings t={t} />
        </>
      )}
      <div className="grid grid-cols-1 items-start gap-6 lg:grid-cols-[minmax(0,2fr)_minmax(0,3fr)]">
        <Settings t={t} />
        <Entrants t={t} />
      </div>
    </Page>
  );
}

function AutomaticRounds({ t }: { t: Tournament }) {
  const rounds = automaticProgress(t);
  if (rounds.length === 0) return null;
  return (
    <Panel title="Automatic rounds" description="They play and are revealed by themselves." flush>
      <Table label="Automatic rounds">
        <thead>
          <tr>
            <TH>Round</TH>
            <TH align="right">Decided</TH>
            <TH>State</TH>
          </tr>
        </thead>
        <tbody>
          {rounds.map((r) => (
            <TR key={r.name}>
              <TD className="font-medium">{r.name}</TD>
              <TD align="right">
                {r.decided} of {r.total}
              </TD>
              <TD>
                {r.decided === r.total ? (
                  <Tag tone="ok">Done</Tag>
                ) : r.playing > 0 ? (
                  <Tag>{r.playing} playing</Tag>
                ) : (
                  <span className="text-ink-3">Waiting for teams</span>
                )}
              </TD>
            </TR>
          ))}
        </tbody>
      </Table>
    </Panel>
  );
}

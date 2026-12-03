// /organise/tournaments: every tournament with its state and its next step, and the form that creates one.

import { Plus, Trophy } from "lucide-react";
import { Link, useSearchParams } from "react-router";
import { RequireOrganiser } from "@/app/guards";
import type { TournamentSummary } from "@/lib/api";
import { useLadder, useTournaments } from "@/lib/queries";
import { Button, EmptyState, ErrorNotice, Panel, Page, SkeletonRows, TD, TH, TR, Table, Time } from "@/ui";
import { CreateForm } from "./CreateForm";
import { StatusTag } from "./StatusTag";
import { liveRoundsLabel, nextStepText } from "./logic";

const TITLE = "Run tournaments";

export function Component() {
  return (
    <RequireOrganiser title={TITLE}>
      <ListPage />
    </RequireOrganiser>
  );
}

function ListPage() {
  const [params, setParams] = useSearchParams();
  const creating = params.get("create") === "1";
  const list = useTournaments();
  const setCreating = (on: boolean) => setParams(on ? { create: "1" } : {}, { replace: true });
  const empty = list.data?.tournaments.length === 0;

  return (
    <Page
      title={TITLE}
      description="Create a tournament, lock its entrants, start it, then queue and reveal its live rounds."
      actions={
        !creating &&
        !empty && (
          <Button variant="primary" icon={<Plus aria-hidden size={16} strokeWidth={1.75} />} onClick={() => setCreating(true)}>
            Create a tournament
          </Button>
        )
      }
    >
      {(creating || empty) && (
        <Panel title="Create a tournament">
          <CreateForm onCancel={empty ? undefined : () => setCreating(false)} />
        </Panel>
      )}
      {list.isPending ? (
        <Panel flush>
          <SkeletonRows rows={4} />
        </Panel>
      ) : list.isError ? (
        <ErrorNotice error={list.error} retry={() => void list.refetch()} title="The tournaments did not load" />
      ) : empty ? null : (
        <Tournaments rows={list.data.tournaments} pausedUntil={list.data.ranked_paused_until} />
      )}
      {empty && !creating && (
        <EmptyState icon={<Trophy aria-hidden size={20} strokeWidth={1.5} />} title="No tournament yet">
          Fill in the form above to create the first one.
        </EmptyState>
      )}
    </Page>
  );
}

function Tournaments({ rows, pausedUntil }: { rows: TournamentSummary[]; pausedUntil: string | null }) {
  const ladder = useLadder();
  const nameOf = (id: string) => ladder.data?.find((r) => r.team_id === id)?.team_name ?? null;
  // While another tournament is locked or running, the pause is that one's, not a finished one's to lift.
  const pauseOwner = rows.some((t) => t.status === "locked" || t.status === "running");
  const next = (t: TournamentSummary) => nextStepText(t, pauseOwner ? null : pausedUntil);
  return (
    <Panel flush>
      <Table label="Tournaments">
        <thead>
          <tr>
            <TH>Tournament</TH>
            <TH>State</TH>
            <TH>Next step</TH>
            <TH align="right" className="hidden sm:table-cell">
              Entrants
            </TH>
            <TH className="hidden md:table-cell">Live rounds</TH>
            <TH className="hidden md:table-cell">Created</TH>
          </tr>
        </thead>
        <tbody>
          {rows.map((t) => {
            const winner = t.winner ? nameOf(t.winner) : null;
            return (
              <TR key={t.id} interactive>
                <TD className="max-w-64">
                  <Link to={`/organise/tournaments/${encodeURIComponent(t.id)}`} className="block truncate font-medium text-ink hover:underline" title={t.name}>
                    {t.name}
                  </Link>
                </TD>
                <TD>
                  <StatusTag status={t.status} />
                </TD>
                <TD className="text-ink-2">
                  {t.status === "finished" && winner ? (
                    <span className="truncate">
                      Won by <span className="font-medium text-ink">{winner}</span>
                      {next(t) !== "Nothing left to do" && ` · ${next(t)}`}
                    </span>
                  ) : (
                    next(t)
                  )}
                </TD>
                <TD align="right" className="hidden sm:table-cell">
                  {t.status === "draft" ? <span className="text-ink-3">—</span> : (t.entrants ?? "—")}
                </TD>
                <TD className="hidden text-ink-2 md:table-cell">{liveRoundsLabel(t.format, t.live_rounds)}</TD>
                <TD className="hidden md:table-cell">
                  <Time iso={t.created_at} className="text-ink-2" />
                </TD>
              </TR>
            );
          })}
        </tbody>
      </Table>
    </Panel>
  );
}

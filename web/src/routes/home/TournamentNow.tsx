// The tournament running now, or the next one: its format and field, and whether the signed-in team is in it.
// Nothing at all when there is none, since the tournaments page holds the history.

import { useQuery } from "@tanstack/react-query";
import { Link } from "react-router";
import type { TournamentSummary } from "@/lib/api";
import { useApi } from "@/lib/app-context";
import { liveRoundsText, tournamentFacts } from "@/lib/format";
import { keys, useTournaments } from "@/lib/queries";
import { Button, ErrorNotice, Fact, Facts, Panel, Skeleton, Tag, Time, type Tone } from "@/ui";
import { currentTournament, fieldText } from "./logic";

const STATUS: Record<TournamentSummary["status"], { label: string; tone: Tone }> = {
  draft: { label: "Draft", tone: "neutral" },
  locked: { label: "Locked", tone: "neutral" },
  running: { label: "Running", tone: "ok" },
  finished: { label: "Finished", tone: "neutral" },
};

/** "Seed 3", "Not in the field", or nothing while the field is open (a draft) or unknown. */
function YourSeat({ t, teamId }: { t: TournamentSummary; teamId: string }) {
  const api = useApi();
  const q = useQuery({ queryKey: keys.tournament(t.id), queryFn: () => api.tournament(t.id), enabled: t.status !== "draft" });
  if (t.status === "draft") return null;
  let value;
  if (q.isPending) value = <Skeleton className="h-4 w-24" />;
  else if (q.isError) value = <span className="text-ink-3">Could not load the field</span>;
  else {
    const seat = q.data.entrants.find((e) => e.team_id === teamId);
    const out = q.data.excluded.find((e) => e.team_id === teamId);
    value = seat ? `Seed ${seat.seed}` : out ? `Left out: ${out.reason}` : "Not in the field";
  }
  return <Fact label="Your team">{value}</Fact>;
}

export function TournamentNow({ teamId }: { teamId?: string }) {
  const q = useTournaments();
  if (q.isPending) return null;
  if (q.isError) return <ErrorNotice error={q.error} retry={() => void q.refetch()} title="Could not load the tournaments" />;
  const t = currentTournament(q.data);
  if (!t) return null;
  const status = STATUS[t.status];
  const live = liveRoundsText(t.live_rounds);
  return (
    <Panel
      title={
        <span className="flex min-w-0 items-center gap-2">
          <span className="truncate">{t.name}</span>
          <Tag tone={status.tone}>{status.label}</Tag>
        </span>
      }
      description="Tournament"
      actions={
        <Button asChild size="sm" variant="ghost">
          <Link to={`/tournaments/${encodeURIComponent(t.id)}`}>{t.status === "running" ? "Open bracket" : "Open"}</Link>
        </Button>
      }
    >
      <Facts>
        <Fact label="Format">{tournamentFacts({ ...t, maps: [] }).join(", ")}</Fact>
        <Fact label="Field">
          {fieldText(t)}
          {t.entrants !== undefined && t.status !== "draft" ? `: ${t.entrants} teams` : ""}
        </Fact>
        {live && <Fact label="Held for the live show">{live}</Fact>}
        {t.started_at ? (
          <Fact label="Started">
            <Time iso={t.started_at} />
          </Fact>
        ) : t.locked_at ? (
          <Fact label="Locked">
            <Time iso={t.locked_at} />
          </Fact>
        ) : null}
        {teamId && <YourSeat t={t} teamId={teamId} />}
      </Facts>
    </Panel>
  );
}

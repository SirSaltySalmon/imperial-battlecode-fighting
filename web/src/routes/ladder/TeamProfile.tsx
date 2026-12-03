// `/teams/:id`: how a team is doing. Its standing from the ladder, then its recent series. Only what the public
// API says about a team: no members, no versions.

import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { SearchX } from "lucide-react";
import { Link, useParams, useSearchParams } from "react-router";
import { ApiError, type LadderRow } from "@/lib/api";
import { useApi, useSession } from "@/lib/app-context";
import { useLadder } from "@/lib/queries";
import { Button, EmptyState, ErrorNotice, Notice, Page, Skeleton, Stat, Tag, TextLink } from "@/ui";
import { nameFromMatches, ordinal, recordDashes } from "./logic";
import { TeamSeries } from "./TeamSeries";

/** Games per page: about ten ranked series. */
const PAGE = 30;

export function Component() {
  const { id = "" } = useParams();
  const api = useApi();
  const { session } = useSession();
  const [params] = useSearchParams();
  const before = params.get("before");
  const ladder = useLadder();
  const matches = useQuery({
    queryKey: ["ladder", "team-matches", id, before],
    queryFn: () => api.matches({ team: id, before: before ?? undefined, limit: PAGE }),
    placeholderData: keepPreviousData,
  });

  // `id` is a team id; the API also takes a name, so a typed `/teams/Quorum` finds its row too.
  const row = ladder.data?.find((r) => r.team_id === id) ?? ladder.data?.find((r) => r.team_name === id);
  const teamId = row?.team_id ?? id;
  const own = session.team?.id === teamId;
  const unknown = matches.error instanceof ApiError && matches.error.status === 404 && ladder.isSuccess && !row;
  const name =
    row?.team_name ?? nameFromMatches(matches.data?.matches ?? [], teamId) ?? (own ? session.team?.name : undefined) ?? "Team";

  if (unknown) {
    return (
      <Page title="Team not found" crumbs={[{ label: "Ladder", to: "/ladder" }, { label: "Team not found" }]}>
        <EmptyState
          icon={<SearchX aria-hidden size={20} strokeWidth={1.5} />}
          title="No team has this id"
          action={
            <Button asChild>
              <Link to="/ladder">Go to the ladder</Link>
            </Button>
          }
        >
          The link may be old or mistyped. Every team with a live version is on the ladder.
        </EmptyState>
      </Page>
    );
  }

  return (
    <Page
      title={name}
      crumbs={[{ label: "Ladder", to: "/ladder" }, { label: name }]}
      meta={<StandingTags row={row} loading={ladder.isPending} own={own} />}
      actions={
        own ? (
          <Button asChild>
            <Link to="/team">Manage team</Link>
          </Button>
        ) : session.team ? (
          <Button asChild>
            <Link to={`/scrims?opponent=${encodeURIComponent(teamId)}`}>Request scrim</Link>
          </Button>
        ) : undefined
      }
    >
      {ladder.isError ? (
        <ErrorNotice error={ladder.error} retry={() => void ladder.refetch()} title="The standing did not load" />
      ) : ladder.isPending ? (
        <StatsSkeleton />
      ) : row ? (
        <Stats row={row} teams={ladder.data.length} />
      ) : (
        <Notice title="Not on the ladder">
          {own ? (
            <>
              Your team has no live version, so it plays no ranked games. <TextLink to="/submissions">Upload a version</TextLink> to
              join the ladder.
            </>
          ) : (
            "This team has no live version, so it plays no ranked games."
          )}
        </Notice>
      )}
      <TeamSeries teamId={teamId} query={matches} before={before} />
    </Page>
  );
}

function StandingTags({ row, loading, own }: { row: LadderRow | undefined; loading: boolean; own: boolean }) {
  if (loading) return null;
  return (
    <>
      {row ? row.provisional ? <Tag>Provisional</Tag> : row.tier && <Tag>{row.tier}</Tag> : <Tag>Not on the ladder</Tag>}
      {own && <Tag tone="accent">Your team</Tag>}
    </>
  );
}

function Stats({ row, teams }: { row: LadderRow; teams: number }) {
  const series = (row as LadderRow & { series?: number }).series;
  return (
    <div className="grid max-w-xl grid-cols-3 gap-x-6 gap-y-4">
      <Stat label="Rank" value={ordinal(row.rank)} hint={`of ${teams} team${teams === 1 ? "" : "s"}`} />
      <Stat label="Rating" value={Math.round(row.rating)} hint={row.provisional ? "Provisional, placing" : (row.tier ?? undefined)} />
      <Stat
        label="Record"
        value={recordDashes(row)}
        hint={`${row.games} game${row.games === 1 ? "" : "s"}${series !== undefined ? ` in ${series} series` : ""}`}
      />
    </div>
  );
}

function StatsSkeleton() {
  return (
    <div className="grid max-w-xl grid-cols-3 gap-x-6 gap-y-4" role="status" aria-label="Loading">
      {[0, 1, 2].map((i) => (
        <div key={i} className="flex flex-col gap-1.5">
          <Skeleton className="h-4 w-12" />
          <Skeleton className="h-6 w-20" />
          <Skeleton className="h-4 w-16" />
        </div>
      ))}
    </div>
  );
}

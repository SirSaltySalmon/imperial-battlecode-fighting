// `/matches/:id`: watch one game. The viewer comes first and nothing above it gives the result away: someone
// opening a game link wants to watch it. The result sits in the facts below, behind "Show result".
// `?view=team` plays the replay with the signed-in team's own bot logs, for a team that played the game.

import { Download, ExternalLink, SearchX } from "lucide-react";
import { Link, useParams, useSearchParams } from "react-router";
import { ApiError } from "@/lib/api";
import { useSession } from "@/lib/app-context";
import { replayPath, safeUrl, viewerUrl } from "@/lib/format";
import { Button, EmptyState, ErrorNotice, Notice, Page, Skeleton, Spinner, Switch, Tag, TeamLink, ViewerFrame } from "@/ui";
import { gameStateText, isFailed, isPending, kindText, playedBy } from "./lib";
import { MatchFacts } from "./MatchFacts";
import { GameNav } from "./GameNav";
import { useMatch, useSeries, type MatchDetail } from "./queries";
import { FramePlaceholder } from "./FramePlaceholder";

const matchesCrumb = { label: "Matches", to: "/matches" };

export function Component() {
  const { id } = useParams();
  const match = useMatch(id);

  if (match.isPending) {
    return (
      <Page title="Game" crumbs={[matchesCrumb]} width="full">
        <Skeleton className="h-6 w-80 max-w-full" />
        <Skeleton className="aspect-[3/4] h-auto sm:aspect-video w-full rounded-md" />
      </Page>
    );
  }
  if (match.isError) {
    if (match.error instanceof ApiError && match.error.status === 404) return <NotFound />;
    return (
      <Page title="Game" crumbs={[matchesCrumb]}>
        <ErrorNotice error={match.error} retry={() => void match.refetch()} title="This game did not load" />
      </Page>
    );
  }
  return <Watch m={match.data} />;
}

function Watch({ m }: { m: MatchDetail }) {
  const { session } = useSession();
  const [query, setQuery] = useSearchParams();
  const series = useSeries(m.series_id);
  const own = session.team?.id ?? null;
  const mayUseTeamView = m.state === "done" && playedBy(m, own) && !session.isAdmin;
  const teamView = mayUseTeamView && query.get("view") === "team";
  const replay = teamView ? replayPath(m.match_id, "team") : (m.replay_url && safeUrl(m.replay_url)) || replayPath(m.match_id);
  const title = `${m.bot_a.name} v ${m.bot_b.name}`;
  const setTeamView = (on: boolean) =>
    setQuery(
      (q) => {
        const out = new URLSearchParams(q);
        if (on) out.set("view", "team");
        else out.delete("view");
        return out;
      },
      { replace: true },
    );

  return (
    <Page
      title={title}
      width="full"
      crumbs={[matchesCrumb, { label: "Series", to: `/series/${encodeURIComponent(m.series_id)}` }, { label: `Game ${m.index + 1}` }]}
      meta={
        <>
          <Tag>{kindText(m.kind)}</Tag>
          {m.state !== "done" && <Tag tone={isFailed(m.state) ? "bad" : "neutral"}>{gameStateText(m.state)}</Tag>}
        </>
      }
    >
      <div className="flex flex-col gap-3">
        <div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-2">
          <Sides m={m} own={own} />
          <GameNav m={m} series={series.data} />
        </div>
        <Frame m={m} replay={replay} title={`Replay of ${title}, game ${m.index + 1}`} />
        {m.state === "done" && (
          <div className="flex flex-wrap items-center gap-x-4 gap-y-3">
            <Button asChild>
              <a href={replay} download={`${m.match_id}.ibcr`}>
                <Download aria-hidden size={16} strokeWidth={1.5} />
                Download replay
              </a>
            </Button>
            <Button asChild variant="ghost">
              <a href={viewerUrl(replay)} target="_blank" rel="noopener">
                <ExternalLink aria-hidden size={16} strokeWidth={1.5} />
                Open the viewer in its own tab
              </a>
            </Button>
            {mayUseTeamView && (
              <Switch
                label="Show our bot's logs"
                hint="Plays your team's replay, with what your bot logged."
                checked={teamView}
                onCheckedChange={setTeamView}
              />
            )}
          </div>
        )}
      </div>
      <MatchFacts m={m} gamesInSeries={series.data?.games ?? null} />
    </Page>
  );
}

/** Which team played which side in this game: the colours the viewer draws them in. */
function Sides({ m, own }: { m: MatchDetail; own: string | null }) {
  return (
    <p className="flex min-w-0 flex-wrap items-center gap-x-5 gap-y-1 text-base">
      <span className="flex min-w-0 items-center gap-2">
        <span className="text-ink-3">Ember</span>
        <TeamLink id={m.bot_a.team_id} name={m.bot_a.name} side="a" own={m.bot_a.team_id === own} className="max-w-80" />
      </span>
      <span className="flex min-w-0 items-center gap-2">
        <span className="text-ink-3">Tide</span>
        <TeamLink id={m.bot_b.team_id} name={m.bot_b.name} side="b" own={m.bot_b.team_id === own} className="max-w-80" />
      </span>
    </p>
  );
}

function Frame({ m, replay, title }: { m: MatchDetail; replay: string; title: string }) {
  if (m.state === "done") return <ViewerFrame replay={replay} title={title} />;
  if (isPending(m.state)) {
    return (
      <FramePlaceholder>
        <p className="flex items-center gap-2 text-base font-medium text-ink">
          <Spinner />
          {m.state === "queued" ? "Waiting for a worker" : "Being played"}
        </p>
        <p className="text-sm text-ink-2">The replay appears here when the game finishes. This page checks every few seconds.</p>
      </FramePlaceholder>
    );
  }
  // Nothing will ever play here, so no frame is reserved for it.
  return (
    <Notice tone="bad" title="This game could not be run">
      {m.error || "There is no replay. Its series counts only the games that were played."}
    </Notice>
  );
}

function NotFound() {
  return (
    <Page title="Game not found" crumbs={[matchesCrumb]}>
      <EmptyState
        icon={<SearchX aria-hidden size={20} strokeWidth={1.5} />}
        title="There is no game with this id"
        action={
          <Button asChild>
            <Link to="/matches">Go to matches</Link>
          </Button>
        }
      >
        The link may be wrong, or the game belongs to a tournament whose results are not public yet.
      </EmptyState>
    </Page>
  );
}

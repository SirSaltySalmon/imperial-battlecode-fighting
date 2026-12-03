// `/series/:id`: one series. The score and its result in words, the facts, then the games in order with who
// played which side in each (sides alternate from game to game).

import { SearchX } from "lucide-react";
import { Link, useParams } from "react-router";
import { ApiError } from "@/lib/api";
import { useSession } from "@/lib/app-context";
import { Button, CopyButton, EmptyState, ErrorNotice, Fact, Facts, Mono, Notice, Page, Panel, Skeleton, SkeletonRows, Tag, Time } from "@/ui";
import { BigScore } from "./BigScore";
import { GameTable } from "./GameList";
import { gameStateText, isFailed, kindText, scoreFromGames, seriesResultText } from "./lib";
import { useSeries, type SeriesDetail } from "./queries";

const crumbs = [{ label: "Matches", to: "/matches" }];

export function Component() {
  const { id } = useParams();
  const series = useSeries(id);
  const { session } = useSession();

  if (series.isPending) {
    return (
      <Page title="Series" crumbs={crumbs}>
        <Skeleton className="h-16 w-full max-w-xl" />
        <Panel flush title="Games">
          <SkeletonRows rows={3} />
        </Panel>
      </Page>
    );
  }
  if (series.isError) {
    if (series.error instanceof ApiError && series.error.status === 404) return <NotFound />;
    return (
      <Page title="Series" crumbs={crumbs}>
        <ErrorNotice error={series.error} retry={() => void series.refetch()} title="This series did not load" />
      </Page>
    );
  }
  const s = series.data;
  const own = session.team?.id ?? null;
  const done = s.state === "done";
  const score = done ? s : { ...s, ...scoreFromGames(s.team_a.team_id, s.matches) };
  return (
    <Page title={`${s.team_a.name} v ${s.team_b.name}`} crumbs={crumbs} meta={<SeriesTags s={s} />}>
      <div className="flex flex-col gap-2">
        <BigScore a={s.team_a} b={s.team_b} winsA={score.wins_a} winsB={score.wins_b} draws={score.draws} done={done} own={own} />
        <p className="text-base text-ink-2">{seriesResultText(score)}</p>
      </div>
      {s.note && (
        <Notice tone={isFailed(s.state) ? "warn" : "info"}>{sentence(s.note)}</Notice>
      )}
      <Facts>
        <Fact label="Kind">
          {kindText(s.kind)}
          {done && s.kind !== "tournament" && <span className="text-ink-3">{s.rated ? ", rated" : ", not rated"}</span>}
        </Fact>
        <Fact label="Games">{s.games}</Fact>
        <Fact label="Started">
          <Time iso={s.created_at} exact />
        </Fact>
        {s.finished_at && (
          <Fact label="Finished">
            <Time iso={s.finished_at} exact />
          </Fact>
        )}
        <Fact label="Series id">
          <span className="inline-flex items-center gap-1">
            <Mono>{s.series_id}</Mono>
            <CopyButton value={s.series_id} label="Copy series id" />
          </span>
        </Fact>
      </Facts>
      <Panel flush title="Games" description="Sides alternate from game to game: the square says who played Ember (A) and who Tide (B).">
        {s.matches.length === 0 ? (
          <EmptyState title="No games yet">The games are listed once the series is queued.</EmptyState>
        ) : (
          <GameTable games={[...s.matches].sort((x, y) => x.index - y.index)} ownTeam={own} />
        )}
      </Panel>
    </Page>
  );
}

function SeriesTags({ s }: { s: SeriesDetail }) {
  return (
    <>
      <Tag>{kindText(s.kind)}</Tag>
      {s.state !== "done" && (
        <Tag tone={isFailed(s.state) ? "bad" : "neutral"}>{gameStateText(s.state)}</Tag>
      )}
    </>
  );
}

/** The server's notes start in lower case ("no game could be run …"); a notice starts a sentence. */
function sentence(text: string): string {
  const t = text.trim();
  return t.charAt(0).toUpperCase() + t.slice(1) + (/[.!?]$/.test(t) ? "" : ".");
}

function NotFound() {
  return (
    <Page title="Series not found" crumbs={crumbs}>
      <EmptyState
        icon={<SearchX aria-hidden size={20} strokeWidth={1.5} />}
        title="There is no series with this id"
        action={
          <Button asChild>
            <Link to="/matches">Go to matches</Link>
          </Button>
        }
      >
        The link may be wrong, or the series belongs to a tournament whose results are not public yet.
      </EmptyState>
    </Page>
  );
}

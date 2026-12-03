// What the team must deal with before anything else: no live version, a live version the patch refused, ranked
// play paused. When nothing is wrong it says so in one quiet line, so the reader does not have to look.

import { CircleCheck } from "lucide-react";
import { Link } from "react-router";
import type { TeamInfo } from "@/lib/api";
import { formatTime, shortId } from "@/lib/format";
import { useTeamInfo, useTournaments } from "@/lib/queries";
import { Button, ErrorNotice, Mono, Notice, Skeleton, TextLink, Time } from "@/ui";
import { attention, untilText, type Attention as Item } from "./logic";

function UploadButton() {
  return (
    <Button asChild variant="primary" size="sm">
      <Link to="/submissions">Upload version</Link>
    </Button>
  );
}

function ItemNotice({ item }: { item: Item }) {
  switch (item.kind) {
    case "no-live":
      return (
        <Notice tone="warn" title="Your team has no live version" action={<UploadButton />}>
          It plays no ranked series until it has one. Upload a version here, or run <Mono>ibc submit bots/NAME --live</Mono>.
        </Notice>
      );
    case "invalid":
      return (
        <Notice tone="bad" title="Your live version cannot play on this patch" action={<UploadButton />}>
          <p>The server says: {(item.reason ?? "no reason given").replace(/\.$/, "")}.</p>
          {item.graceUntil && !item.expired && (
            <p>
              It keeps its place until <time dateTime={item.graceUntil}>{formatTime(item.graceUntil)}</time> ({untilText(item.graceUntil)}).
              Upload a version that validates before then.
            </p>
          )}
          {item.graceUntil && item.expired && (
            <p>
              Its grace time ended <Time iso={item.graceUntil} />. Your team is not scheduled until a new version validates.
            </p>
          )}
        </Notice>
      );
    case "paused":
      return (
        <Notice
          tone="info"
          title={
            item.tournament ? (
              <>
                Ranked play is paused for <TextLink to={`/tournaments/${encodeURIComponent(item.tournament.id)}`}>{item.tournament.name}</TextLink>
              </>
            ) : (
              "Ranked play is paused for a tournament"
            )
          }
        >
          Ranked series start again at <time dateTime={item.until}>{formatTime(item.until)}</time> ({untilText(item.until)}).
        </Notice>
      );
  }
}

function AllClear({ team }: { team: TeamInfo }) {
  return (
    <p className="flex min-h-10 items-start gap-2 py-2.5 text-base text-ink-2">
      <CircleCheck aria-hidden size={16} strokeWidth={1.75} className="mt-0.5 shrink-0 text-ok" />
      <span className="min-w-0">
        Live version <Mono title={team.live_submission ?? undefined}>{shortId(team.live_submission ?? "")}</Mono> is valid and plays ranked
        series on its own. <TextLink to="/submissions">Submissions</TextLink>
      </span>
    </p>
  );
}

export function Attention() {
  const team = useTeamInfo();
  const tournaments = useTournaments();
  if (team.isPending) return <Skeleton className="h-10 w-full" />;
  if (team.isError) return <ErrorNotice error={team.error} retry={() => void team.refetch()} title="Could not load your team's live version" />;
  const items = attention(team.data, tournaments.data);
  const teamProblem = items.some((i) => i.kind !== "paused");
  return (
    <div className="flex flex-col gap-3">
      {items.map((i) => (
        <ItemNotice key={i.kind} item={i} />
      ))}
      {!teamProblem && <AllClear team={team.data} />}
    </div>
  );
}

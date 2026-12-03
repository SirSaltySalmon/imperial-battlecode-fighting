// The answer to "is my bot in?": the team's live version and whether the current patch accepts it.

import { CopyButton, ErrorNotice, Mono, Notice, Skeleton, Time } from "@/ui";
import { shortId } from "@/lib/format";
import { useTeamInfo } from "@/lib/queries";
import { liveSummary } from "./model";

export function LiveState() {
  const team = useTeamInfo();
  if (team.isPending) return <Skeleton className="h-16 w-full rounded-md" />;
  if (team.isError) return <ErrorNotice error={team.error} retry={() => void team.refetch()} title="Could not load your team's live version" />;
  const t = team.data;
  const s = liveSummary(t);
  const id = t.live_submission;
  return (
    <Notice
      tone={s.tone}
      title={
        <span className="flex flex-wrap items-center gap-x-2">
          {s.title}
          {id && (
            <span className="inline-flex items-center font-normal">
              <Mono title={id}>{shortId(id)}</Mono>
              <CopyButton value={id} label="Copy version id" className="-my-1" />
            </span>
          )}
        </span>
      }
    >
      <p>{s.detail}</p>
      {(s.since || s.until) && (
        <p className="mt-1">
          {s.since && (
            <>
              Invalid since <Time iso={s.since} exact className="text-ink" />.{" "}
            </>
          )}
          {s.until && (
            <>
              {t.live_status === "grace" ? "Plays until" : "Grace ended"} <Time iso={s.until} exact className="font-medium text-ink" />.
            </>
          )}
        </p>
      )}
    </Notice>
  );
}

// /organise: is the platform healthy, and does anything need an organiser? What needs action first, then the
// numbers that say whether games are being played.

import { Link } from "react-router";
import { formatBytes } from "@/lib/format";
import { Button, ErrorNotice, Fact, Facts, Notice, Panel, Skeleton, Stat, TextLink } from "@/ui";
import { ConsolePage } from "./Console";
import { useFlags, useOverview } from "./data";
import { Freshness } from "./Freshness";
import { attention, BACKED_UP_SECS, queueTotals, waitText, type Attention } from "./logic";
import type { AdminOverview, Flag } from "./types";

export function Component() {
  const overview = useOverview();
  const flags = useFlags();
  return (
    <ConsolePage title="Console" actions={<Freshness queries={[overview, flags]} every="10 s" />}>
      {overview.isPending ? (
        <Loading />
      ) : overview.isError && !overview.data ? (
        <ErrorNotice error={overview.error} retry={() => void overview.refetch()} title="The overview did not load" />
      ) : (
        <Health o={overview.data} flags={flags.data ?? null} flagsError={flags.isError && !flags.data ? flags.error : null} />
      )}
    </ConsolePage>
  );
}

function Loading() {
  return (
    <>
      <Skeleton className="h-11 w-full rounded-md" />
      <Panel>
        <div className="grid grid-cols-2 gap-4 sm:grid-cols-4">
          {[0, 1, 2, 3].map((i) => (
            <div key={i} className="flex flex-col gap-1.5">
              <Skeleton className="w-20" />
              <Skeleton className="h-7 w-14" />
              <Skeleton className="w-24" />
            </div>
          ))}
        </div>
      </Panel>
    </>
  );
}

function Health({ o, flags, flagsError }: { o: AdminOverview; flags: Flag[] | null; flagsError: unknown }) {
  const items = attention(o, flags);
  return (
    <>
      <section aria-label="Needs you" className="flex flex-col gap-2">
        {items.length === 0 ? (
          <Notice tone="ok" title="Nothing needs you">
            {o.workers.live} {o.workers.live === 1 ? "worker" : "workers"} live, no job queued longer than {waitText(BACKED_UP_SECS)}, no dead
            jobs{flags ? ", no open flags" : ""}.
          </Notice>
        ) : (
          items.map((a) => <AttentionNotice key={a.id} a={a} />)
        )}
        {flagsError !== null && <ErrorNotice error={flagsError} title="Flags did not load; they are not counted above" />}
      </section>
      <Vitals o={o} />
      <div className="grid gap-6 lg:grid-cols-2">
        <Panel title="Teams">
          <Facts>
            <Fact label="Teams">{o.teams.total}</Fact>
            <Fact label="With a live version">
              {o.teams.with_live_submission} <span className="text-ink-3">of {o.teams.total}</span>
            </Fact>
            <Fact label="Sanctioned now">
              {o.teams.sanctioned > 0 ? <TextLink to="/organise/sanctions">{o.teams.sanctioned}</TextLink> : "None"}
            </Fact>
            <Fact label="Uploads in the last hour">{o.uploads_last_hour}</Fact>
          </Facts>
        </Panel>
        <Panel title="Scheduling and limits">
          <Facts>
            <Fact label="Ranked rounds">{o.pause.ranked_scheduler === "off" ? "Off" : o.pause.ranked_scheduler}</Fact>
            {Object.entries(o.pause)
              .filter(([k]) => k !== "ranked_scheduler")
              .map(([k, v]) => (
                <Fact key={k} label={k.replace(/_/g, " ")}>
                  <span className="font-mono text-ink-2">{v}</span>
                </Fact>
              ))}
            <Fact label="Mean time per game">
              {o.mean_core_seconds_per_game === null ? "No games in the last day" : `${o.mean_core_seconds_per_game.toFixed(3)} core-seconds`}
            </Fact>
            <Fact label="Upload limit">{o.limits.uploads_per_hour > 0 ? `${o.limits.uploads_per_hour} per team per hour` : "Off"}</Fact>
            <Fact label="Request limit">
              {o.limits.api_per_minute > 0 ? `${o.limits.api_per_minute} per token per minute` : "Off"}, {o.limits.public_per_minute > 0 ? `${o.limits.public_per_minute} per IP` : "none per IP"}
            </Fact>
            <Fact label="Largest module">{formatBytes(o.limits.max_wasm_bytes)}</Fact>
          </Facts>
        </Panel>
      </div>
    </>
  );
}

function AttentionNotice({ a }: { a: Attention }) {
  return (
    <Notice
      tone={a.tone}
      title={a.title}
      action={
        <Button asChild size="sm">
          <Link to={a.to}>{a.action}</Link>
        </Button>
      }
    >
      {a.detail}
    </Notice>
  );
}

function Vitals({ o }: { o: AdminOverview }) {
  const q = queueTotals(o.queue);
  return (
    <Panel>
      <div className="grid grid-cols-2 gap-x-4 gap-y-5 sm:grid-cols-4">
        <Stat label="Queued" value={q.queued} hint={q.oldestQueuedSecs === null ? "Nothing waiting" : `Oldest waited ${waitText(q.oldestQueuedSecs)}`} />
        <Stat label="Running" value={q.running} hint={`On ${o.workers.live_cores} live ${o.workers.live_cores === 1 ? "core" : "cores"}`} />
        <Stat
          label="Workers live"
          value={
            <>
              {o.workers.live}
              <span className="text-base font-normal text-ink-3"> of {o.workers.total}</span>
            </>
          }
          hint={o.workers.quarantined > 0 ? `${o.workers.quarantined} quarantined` : "None quarantined"}
        />
        <Stat label="Games in the last hour" value={o.games.last_hour} hint={`${o.games.last_day} in the last 24 h`} />
      </div>
    </Panel>
  );
}

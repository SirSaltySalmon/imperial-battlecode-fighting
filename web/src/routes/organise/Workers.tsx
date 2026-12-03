// /organise/workers: who is playing the games (workers), what waits for them (the queue), and what failed
// for good (dead jobs), with a requeue for each. All three refresh themselves.

import { Skull } from "lucide-react";
import { useState, type FormEvent } from "react";
import { Link, useNavigate } from "react-router";
import { shortId } from "@/lib/format";
import { Button, CopyButton, EmptyState, ErrorNotice, Field, Input, Mono, Notice, Panel, SkeletonRows, TD, TH, TR, Table, Tag, TextLink, Time } from "@/ui";
import { ConsolePage } from "./Console";
import { useDeadJobs, useOverview, useRequeue, useWorkers } from "./data";
import { Freshness } from "./Freshness";
import { queueLines, sortWorkers, waitText, workerState } from "./logic";
import type { Job, Worker } from "./types";

export function Component() {
  const overview = useOverview();
  const workers = useWorkers();
  const dead = useDeadJobs();
  return (
    <ConsolePage title="Workers and queue" actions={<Freshness queries={[overview, workers, dead]} every="10 s" />}>
      <Panel title="Queue" description="Jobs waiting for a worker and jobs being played, by priority." flush>
        {overview.isPending ? (
          <SkeletonRows rows={2} />
        ) : overview.isError && !overview.data ? (
          <div className="p-4">
            <ErrorNotice error={overview.error} retry={() => void overview.refetch()} title="The queue did not load" />
          </div>
        ) : (
          <QueueTable o={overview.data.queue} />
        )}
      </Panel>
      <Panel title="Workers" flush>
        {workers.isPending ? (
          <SkeletonRows rows={2} />
        ) : workers.isError && !workers.data ? (
          <div className="p-4">
            <ErrorNotice error={workers.error} retry={() => void workers.refetch()} title="Workers did not load" />
          </div>
        ) : workers.data.length === 0 ? (
          <EmptyState title="No worker has ever registered">Start one with a worker secret; it appears here when it first calls in.</EmptyState>
        ) : (
          <WorkerTable rows={sortWorkers(workers.data)} />
        )}
      </Panel>
      <DeadJobs dead={dead} />
    </ConsolePage>
  );
}

function QueueTable({ o }: { o: Parameters<typeof queueLines>[0] }) {
  const lines = queueLines(o);
  if (lines.length === 0) return <p className="px-4 py-3 text-base text-ink-3">Nothing queued or running.</p>;
  return (
    <Table label="Queue by class">
      <thead>
        <tr>
          <TH>Class</TH>
          <TH align="right">Queued</TH>
          <TH align="right">Running</TH>
          <TH align="right">Oldest waiting</TH>
        </tr>
      </thead>
      <tbody>
        {lines.map((l) => (
          <TR key={l.class}>
            <TD className="capitalize">{l.class}</TD>
            <TD align="right">{l.queued}</TD>
            <TD align="right">{l.running}</TD>
            <TD align="right">{l.oldestQueuedSecs === null ? <span className="text-ink-3">—</span> : waitText(l.oldestQueuedSecs)}</TD>
          </TR>
        ))}
      </tbody>
    </Table>
  );
}

function WorkerTable({ rows }: { rows: Worker[] }) {
  return (
    <Table label="Workers">
      <thead>
        <tr>
          <TH>Worker</TH>
          <TH>State</TH>
          <TH align="right">Cores</TH>
          <TH align="right">Running</TH>
          <TH>Last seen</TH>
          <TH>Trust</TH>
          <TH>Id</TH>
        </tr>
      </thead>
      <tbody>
        {rows.map((w) => {
          const st = workerState(w);
          return (
            <TR key={w.worker_id}>
              <TD className="max-w-48 truncate font-medium" title={w.name}>
                {w.name}
              </TD>
              <TD className="max-w-72">
                <span className="flex min-w-0 items-center gap-2">
                  <Tag tone={st.tone}>{st.label}</Tag>
                  {w.quarantine_reason && (
                    <span className="truncate text-ink-3" title={w.quarantine_reason}>
                      {w.quarantine_reason}
                    </span>
                  )}
                </span>
              </TD>
              <TD align="right">{w.cores}</TD>
              <TD align="right">{w.leased_jobs > 0 ? `${w.leased_jobs} ${w.leased_jobs === 1 ? "job" : "jobs"}` : <span className="text-ink-3">Idle</span>}</TD>
              <TD>
                <Time iso={w.last_seen} />
              </TD>
              <TD className="text-ink-2">{w.trusted ? "Trusted" : "Untrusted"}</TD>
              <TD>
                <span className="inline-flex items-center">
                  <Mono title={w.worker_id}>{shortId(w.worker_id, 10)}</Mono>
                  <CopyButton value={w.worker_id} label="Copy worker id" />
                </span>
              </TD>
            </TR>
          );
        })}
      </tbody>
    </Table>
  );
}

function DeadJobs({ dead }: { dead: ReturnType<typeof useDeadJobs> }) {
  const requeue = useRequeue();
  const [last, setLast] = useState<{ job: Job; error: unknown } | null>(null);
  const run = (job: Job) =>
    requeue.mutate(job.job_id, {
      onSuccess: () => setLast({ job, error: null }),
      onError: (error) => setLast({ job, error }),
    });

  return (
    <section id="dead" className="flex scroll-mt-16 flex-col gap-3">
      {last &&
        (last.error ? (
          <ErrorNotice error={last.error} title={`Job ${shortId(last.job.job_id)} was not requeued`} />
        ) : (
          <Notice tone="ok" title={`Requeued job ${shortId(last.job.job_id)}`}>
            It is back in the {last.job.class} queue with fresh attempts. <TextLink to={`/organise/jobs/${encodeURIComponent(last.job.job_id)}`}>Follow it</TextLink>
          </Notice>
        ))}
      <Panel title="Dead jobs" description="Games that failed every attempt. They are never retried on their own." flush>
        {dead.isPending ? (
          <SkeletonRows rows={3} />
        ) : dead.isError && !dead.data ? (
          <div className="p-4">
            <ErrorNotice error={dead.error} retry={() => void dead.refetch()} title="Dead jobs did not load" />
          </div>
        ) : dead.data.length === 0 ? (
          <EmptyState icon={<Skull aria-hidden size={20} strokeWidth={1.5} />} title="No dead jobs">
            A job lands here after three failed attempts, two timeouts or one failure a retry cannot fix.
          </EmptyState>
        ) : (
          <Table label="Dead jobs">
            <thead>
              <tr>
                <TH>Job</TH>
                <TH>Class</TH>
                <TH align="right">Attempts</TH>
                <TH>Error</TH>
                <TH>Died</TH>
                <TH className="relative">
                  <span className="sr-only">Actions</span>
                </TH>
              </tr>
            </thead>
            <tbody>
              {dead.data.map((j) => (
                <TR key={j.job_id}>
                  <TD>
                    <Link to={`/organise/jobs/${encodeURIComponent(j.job_id)}`} className="text-accent-text hover:underline" title={j.job_id}>
                      <code translate="no">{shortId(j.job_id, 10)}</code>
                    </Link>
                  </TD>
                  <TD className="capitalize">{j.class}</TD>
                  <TD align="right">{j.attempts}</TD>
                  <TD className="max-w-md truncate text-ink-2" title={j.error ?? undefined}>
                    {j.error ?? <span className="text-ink-3">No error recorded</span>}
                  </TD>
                  <TD>
                    <Time iso={j.finished_at} />
                  </TD>
                  <TD align="right">
                    <Button size="sm" loading={requeue.isPending && requeue.variables === j.job_id} disabled={requeue.isPending} onClick={() => run(j)}>
                      Requeue
                    </Button>
                  </TD>
                </TR>
              ))}
            </tbody>
          </Table>
        )}
      </Panel>
      <OpenJob />
    </section>
  );
}

/** Go to any job by its id, for one quoted in a log or an error. */
function OpenJob() {
  const navigate = useNavigate();
  const [id, setId] = useState("");
  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (id.trim()) navigate(`/organise/jobs/${encodeURIComponent(id.trim())}`);
  };
  return (
    <form onSubmit={submit} className="flex max-w-form items-end gap-2">
      <Field label="Open a job by its id" className="min-w-0 flex-1">
        {(c) => <Input {...c} value={id} onChange={(e) => setId(e.target.value)} spellCheck={false} autoComplete="off" className="font-mono" />}
      </Field>
      <Button type="submit">Open job</Button>
    </form>
  );
}

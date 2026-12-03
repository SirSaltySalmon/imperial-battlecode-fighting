// /organise/jobs/:jobId: one job of the queue, as the coordinator holds it. The facts first; what it plays and
// what the worker sent back follow as the raw JSON, since their shape belongs to the runner.

import { useParams } from "react-router";
import { ApiError } from "@/lib/api";
import { shortId } from "@/lib/format";
import { Button, CodeBlock, CopyButton, EmptyState, ErrorNotice, Fact, Facts, Mono, Notice, Panel, Skeleton, Tag, TextLink, Time, type Tone } from "@/ui";
import { ConsolePage } from "./Console";
import { useJob, useRequeue } from "./data";
import type { Job, JobState } from "./types";

const STATE: Record<JobState, { label: string; tone: Tone }> = {
  queued: { label: "Queued", tone: "neutral" },
  leased: { label: "Running", tone: "accent" },
  done: { label: "Done", tone: "ok" },
  dead: { label: "Dead", tone: "bad" },
};

export function Component() {
  const { jobId = "" } = useParams();
  const job = useJob(jobId);
  const requeue = useRequeue();
  const title = `Job ${shortId(jobId, 12)}`;
  const crumbs = [{ label: "Workers and queue", to: "/organise/workers" }];
  const state = job.data ? (STATE[job.data.state] ?? { label: job.data.state, tone: "neutral" as Tone }) : null;

  return (
    <ConsolePage
      title={title}
      crumbs={crumbs}
      tabs={false}
      meta={state && <Tag tone={state.tone}>{state.label}</Tag>}
      actions={
        job.data?.state === "dead" && (
          <Button variant="primary" loading={requeue.isPending} onClick={() => requeue.mutate(jobId)}>
            Requeue
          </Button>
        )
      }
    >
      {requeue.isSuccess && <Notice tone="ok" title="Requeued">The job is back in the queue with fresh attempts.</Notice>}
      {requeue.isError && <ErrorNotice error={requeue.error} title="The job was not requeued" />}
      {job.isPending ? (
        <Panel>
          <div className="flex flex-col gap-3">
            {[0, 1, 2, 3, 4].map((i) => (
              <Skeleton key={i} className="w-2/3" />
            ))}
          </div>
        </Panel>
      ) : job.isError ? (
        job.error instanceof ApiError && job.error.status === 404 ? (
          <EmptyState title="There is no job with this id">
            Check the id. <TextLink to="/organise/workers">Back to workers and queue</TextLink>
          </EmptyState>
        ) : (
          <ErrorNotice error={job.error} retry={() => void job.refetch()} title="The job did not load" />
        )
      ) : (
        <JobBody job={job.data} />
      )}
    </ConsolePage>
  );
}

function Id({ value, label }: { value: string; label: string }) {
  return (
    <span className="inline-flex max-w-full min-w-0 items-center">
      <Mono className="truncate" title={value}>
        {value}
      </Mono>
      <CopyButton value={value} label={label} />
    </span>
  );
}

function JobBody({ job }: { job: Job }) {
  const spec = job.spec;
  const seed = spec?.seed;
  return (
    <>
      {job.error && (
        <Notice tone={job.state === "dead" ? "bad" : "warn"} title="Last error">
          <span className="font-mono break-words whitespace-pre-wrap">{job.error}</span>
        </Notice>
      )}
      <div className="grid gap-6 lg:grid-cols-2">
        <Panel title="Job">
          <Facts>
            <Fact label="Id">
              <Id value={job.job_id} label="Copy job id" />
            </Fact>
            <Fact label="Kind">
              {job.kind}, <span className="capitalize">{job.class}</span> class
            </Fact>
            <Fact label="Attempts">
              {job.attempts} {job.timeouts > 0 && <span className="text-ink-3">({job.timeouts} timed out)</span>}
            </Fact>
            <Fact label="Worker">{job.worker_id ? <Id value={job.worker_id} label="Copy worker id" /> : <span className="text-ink-3">None</span>}</Fact>
            {job.lease_expires_at && (
              <Fact label="Lease ends">
                <Time iso={job.lease_expires_at} exact />
              </Fact>
            )}
            <Fact label="Verified">{job.verified ? "Yes, by a trusted worker" : "No"}</Fact>
            {job.verifies && (
              <Fact label="Re-runs">
                <TextLink to={`/organise/jobs/${encodeURIComponent(job.verifies)}`}>
                  <code translate="no">{shortId(job.verifies, 12)}</code>
                </TextLink>
              </Fact>
            )}
            <Fact label="Created">
              <Time iso={job.created_at} exact />
            </Fact>
            <Fact label="Finished">
              <Time iso={job.finished_at} exact />
            </Fact>
            <Fact label="Key">
              <Id value={job.key} label="Copy job key" />
            </Fact>
          </Facts>
        </Panel>
        <Panel title="What it plays">
          {spec ? (
            <Facts>
              <Fact label="Side A">
                <Id value={spec.bot_a.sha256} label="Copy module hash" />
              </Fact>
              <Fact label="Side B">
                <Id value={spec.bot_b.sha256} label="Copy module hash" />
              </Fact>
              <Fact label="Map">{spec.map ? <Id value={spec.map.sha256} label="Copy map hash" /> : <span className="text-ink-3">None</span>}</Fact>
              <Fact label="Seed">
                {typeof seed === "number" && !Number.isSafeInteger(seed) ? (
                  <span className="text-ink-3">Too large for the browser to show exactly; read it from the CLI</span>
                ) : (
                  <Mono>{String(seed)}</Mono>
                )}
              </Fact>
              <Fact label="Engine">
                <Mono>{spec.patch.engine}</Mono>
              </Fact>
              <Fact label="Ruleset">
                <Id value={spec.patch.ruleset_hash} label="Copy ruleset hash" />
              </Fact>
            </Facts>
          ) : (
            <p className="text-base text-ink-3">The job's payload is not JSON the console can read.</p>
          )}
        </Panel>
      </div>
      {job.result !== null && job.result !== undefined && (
        <Panel title="Result" description="As the worker sent it.">
          <CodeBlock>{JSON.stringify(job.result, null, 2)}</CodeBlock>
        </Panel>
      )}
    </>
  );
}

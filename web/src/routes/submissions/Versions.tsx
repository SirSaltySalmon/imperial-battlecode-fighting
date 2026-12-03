// The team's versions, newest first: which one is live, which validated, and why a rejected one did not.

import { Box } from "lucide-react";
import { formatBytes, shortId } from "@/lib/format";
import { Button, CopyButton, EmptyState, ErrorNotice, Mono, Panel, SkeletonRows, Table, Tag, TD, TH, TR, Time } from "@/ui";
import { useMakeLive, useVersions } from "./data";
import { canMakeLive, LANGUAGES, newestFirst, versionState, type Version } from "./model";

export function Versions() {
  const versions = useVersions();
  const makeLive = useMakeLive();
  const pendingId = makeLive.isPending ? makeLive.variables : null;

  return (
    <Panel
      title="Versions"
      description="Making a version live starts its placement series. Series already created keep the version they began with."
      flush
    >
      {makeLive.isError && (
        <ErrorNotice
          className="m-3"
          title={`Could not make ${shortId(makeLive.variables ?? "")} live`}
          error={makeLive.error}
          retry={() => makeLive.variables && makeLive.mutate(makeLive.variables)}
        />
      )}
      {versions.isPending ? (
        <SkeletonRows rows={4} />
      ) : versions.isError ? (
        <ErrorNotice className="m-3" error={versions.error} retry={() => void versions.refetch()} title="Could not load your versions" />
      ) : versions.data.length === 0 ? (
        <EmptyState icon={<Box aria-hidden size={20} strokeWidth={1.5} />} title="No versions yet">
          Upload the module ibc build writes above, or run ibc submit BOT_DIR --live from your bot's folder.
        </EmptyState>
      ) : (
        <Table label="Versions" className="relative">
          <thead>
            <tr>
              <TH>Version</TH>
              <TH>State</TH>
              <TH className="max-sm:hidden">Language</TH>
              <TH align="right" className="max-sm:hidden">
                Size
              </TH>
              <TH className="max-md:hidden">Note</TH>
              <TH className="max-sm:hidden">Uploaded</TH>
              <TH align="right">
                <span className="sr-only">Live</span>
              </TH>
            </tr>
          </thead>
          <tbody>
            {newestFirst(versions.data).map((v) => (
              <Row key={v.submission_id} v={v} busy={pendingId === v.submission_id} disabled={makeLive.isPending} onMakeLive={() => makeLive.mutate(v.submission_id)} />
            ))}
          </tbody>
        </Table>
      )}
    </Panel>
  );
}

function Row({ v, busy, disabled, onMakeLive }: { v: Version; busy: boolean; disabled: boolean; onMakeLive: () => void }) {
  const state = versionState(v);
  return (
    <TR>
      <TD>
        <span className="inline-flex items-center gap-0.5">
          <Mono title={v.submission_id} className={v.live ? "font-medium text-ink" : undefined}>
            {shortId(v.submission_id)}
          </Mono>
          <CopyButton value={v.submission_id} label="Copy version id" />
        </span>
      </TD>
      <TD className="align-top whitespace-normal">
        <div className="flex min-h-9 flex-col items-start justify-center gap-0.5 py-1.5">
          <Tag tone={state.tone}>{state.word}</Tag>
          {state.reason && <p className="max-w-md min-w-40 text-sm break-words text-ink-2">{state.reason}</p>}
        </div>
      </TD>
      <TD className="max-sm:hidden">{LANGUAGES.find((l) => l.value === v.language)?.label ?? v.language}</TD>
      <TD align="right" className="nums max-sm:hidden">
        {formatBytes(v.size)}
      </TD>
      <TD className="max-w-64 truncate text-ink-2 max-md:hidden" title={v.note ?? undefined}>
        {v.note || <span className="text-ink-4" aria-hidden>—</span>}
      </TD>
      <TD className="text-ink-2 max-sm:hidden">
        <Time iso={v.created_at} />
      </TD>
      <TD align="right">
        {v.live ? (
          <Tag tone="accent">Live</Tag>
        ) : canMakeLive(v) ? (
          <Button size="sm" variant="ghost" loading={busy} disabled={disabled && !busy} onClick={onMakeLive}>
            Make live
          </Button>
        ) : null}
      </TD>
    </TR>
  );
}

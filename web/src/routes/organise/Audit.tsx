// /organise/audit: every organiser write the coordinator recorded, newest first. Filters (`actor`, `action`)
// and the page (`before`, a sequence number) live in the URL.

import { ChevronDown, ChevronRight, ScrollText } from "lucide-react";
import { Fragment, useState } from "react";
import { Link, useSearchParams } from "react-router";
import { Button, CodeBlock, CopyButton, EmptyState, ErrorNotice, Field, IconButton, Mono, Panel, Select, SkeletonRows, TD, TH, TR, Table, Tag, Time } from "@/ui";
import { ConsolePage } from "./Console";
import { AUDIT_PAGE, useAudit } from "./data";
import { actionSubject, distinct, filterAudit, parseAction, payloadSummary, statusTone } from "./logic";
import type { AuditEntry } from "./types";

export function Component() {
  const [params] = useSearchParams();
  const beforeParam = Number(params.get("before"));
  const before = Number.isSafeInteger(beforeParam) && beforeParam > 0 ? beforeParam : null;
  const actor = params.get("actor") ?? "";
  const route = params.get("action") ?? "";
  const audit = useAudit(before);

  const entries = audit.data ?? [];
  const rows = filterAudit(entries, { actor, route });

  return (
    <ConsolePage title="Audit log" description="Writes made with the organisers' token, as the server recorded them. The log cannot be edited.">
      <AuditFilters entries={entries} actor={actor} route={route} />
      <Panel flush>
        {audit.isPending ? (
          <SkeletonRows rows={8} />
        ) : audit.isError ? (
          <div className="p-4">
            <ErrorNotice error={audit.error} retry={() => void audit.refetch()} title="The audit log did not load" />
          </div>
        ) : rows.length === 0 ? (
          <EmptyState icon={<ScrollText aria-hidden size={20} strokeWidth={1.5} />} title={entries.length === 0 ? "Nothing recorded yet" : "No entry on this page matches"}>
            {entries.length === 0
              ? "Every write made with the organisers' token is recorded here with its body and the server's answer."
              : "Filters apply to the entries on this page; look at older ones, or clear the filters."}
          </EmptyState>
        ) : (
          <AuditTable rows={rows} />
        )}
      </Panel>
      <AuditPager entries={entries} before={before} />
    </ConsolePage>
  );
}

/** Actor and action, as select boxes of the values on this page (plus the one in the URL). */
function AuditFilters({ entries, actor, route }: { entries: AuditEntry[]; actor: string; route: string }) {
  const [params, setParams] = useSearchParams();
  const set = (key: string, value: string) => {
    const next = new URLSearchParams(params);
    if (value) next.set(key, value);
    else next.delete(key);
    setParams(next, { replace: true });
  };
  const clear = () => {
    const next = new URLSearchParams(params);
    next.delete("actor");
    next.delete("action");
    setParams(next, { replace: true });
  };
  const actors = distinct([...entries.map((e) => e.actor), ...(actor ? [actor] : [])]);
  const routes = distinct([...entries.map((e) => parseAction(e.action).route), ...(route ? [route] : [])]);
  return (
    <div className="flex flex-wrap items-end gap-3">
      <Field label="Actor" className="w-40">
        {(c) => (
          <Select {...c} value={actor} onChange={(e) => set("actor", e.target.value)}>
            <option value="">Anyone</option>
            {actors.map((a) => (
              <option key={a} value={a}>
                {a}
              </option>
            ))}
          </Select>
        )}
      </Field>
      <Field label="Action" className="w-full max-w-md min-w-0 sm:w-96">
        {(c) => (
          <Select {...c} value={route} onChange={(e) => set("action", e.target.value)}>
            <option value="">Every action</option>
            {routes.map((r) => (
              <option key={r} value={r}>
                {r}
              </option>
            ))}
          </Select>
        )}
      </Field>
      {(actor || route) && (
        <Button variant="ghost" onClick={clear}>
          Clear filters
        </Button>
      )}
    </div>
  );
}

/** "Newest" back to the top, "Older" past the last entry of a full page. */
function AuditPager({ entries, before }: { entries: AuditEntry[]; before: number | null }) {
  const [params] = useSearchParams();
  const oldest = entries.at(-1)?.seq;
  const older = new URLSearchParams(params);
  if (oldest !== undefined) older.set("before", String(oldest));
  const newest = new URLSearchParams(params);
  newest.delete("before");
  return (
    <nav aria-label="Pages of the audit log" className="flex items-center justify-between gap-3">
      <Button asChild variant="ghost" size="sm" aria-disabled={before === null}>
        {before === null ? <span>Newest</span> : <Link to={{ search: newest.toString() }}>Newest</Link>}
      </Button>
      <span className="text-sm text-ink-3">{entries.length > 0 && `${AUDIT_PAGE} entries a page`}</span>
      {entries.length === AUDIT_PAGE && oldest !== undefined ? (
        <Button asChild variant="ghost" size="sm">
          <Link to={{ search: older.toString() }}>Older</Link>
        </Button>
      ) : (
        <Button asChild variant="ghost" size="sm" aria-disabled>
          <span>Older</span>
        </Button>
      )}
    </nav>
  );
}

function AuditTable({ rows }: { rows: AuditEntry[] }) {
  const [open, setOpen] = useState<number | null>(null);
  return (
    <Table label="Audit log">
      <thead>
        <tr>
          <TH className="relative">
            <span className="sr-only">Details</span>
          </TH>
          <TH>When</TH>
          <TH>Actor</TH>
          <TH>Action</TH>
          <TH align="right">Answer</TH>
          <TH>Body</TH>
          <TH align="right">Seq</TH>
        </tr>
      </thead>
      <tbody>
        {rows.map((e) => {
          const { method, path } = parseAction(e.action);
          const subject = actionSubject(path);
          const isOpen = open === e.seq;
          return (
            <Fragment key={e.seq}>
              <TR className={isOpen ? "border-b-0" : undefined}>
                <TD className="w-0 pr-0">
                  <IconButton label={isOpen ? "Hide the body" : "Show the body"} size="sm" aria-expanded={isOpen} onClick={() => setOpen(isOpen ? null : e.seq)}>
                    {isOpen ? <ChevronDown aria-hidden size={16} strokeWidth={1.5} /> : <ChevronRight aria-hidden size={16} strokeWidth={1.5} />}
                  </IconButton>
                </TD>
                <TD>
                  <Time iso={e.at} />
                </TD>
                <TD className="text-ink-2">{e.actor}</TD>
                <TD className="max-w-md">
                  <span className="flex min-w-0 items-center gap-2">
                    <span className="w-10 shrink-0 text-xs font-medium text-ink-3">{method}</span>
                    <Mono className="truncate text-ink" title={path}>
                      {path}
                    </Mono>
                    {subject && <CopyButton value={subject} label={`Copy ${subject}`} />}
                  </span>
                </TD>
                <TD align="right">
                  <Tag tone={statusTone(e.status)}>{e.status}</Tag>
                </TD>
                <TD className="max-w-64 truncate text-ink-2" title={payloadSummary(e.payload)}>
                  {payloadSummary(e.payload) || <span className="text-ink-3">—</span>}
                </TD>
                <TD align="right" className="text-ink-3">
                  {e.seq}
                </TD>
              </TR>
              {isOpen && (
                <tr className="border-b border-line">
                  <td colSpan={7} className="px-4 pb-3">
                    <CodeBlock>{JSON.stringify(e.payload, null, 2) ?? "null"}</CodeBlock>
                  </td>
                </tr>
              )}
            </Fragment>
          );
        })}
      </tbody>
    </Table>
  );
}

// /organise/flags: what the platform noticed about teams and workers, most severe first. Flags are computed
// on each call and disappear once their condition stops holding; there is nothing to dismiss.

import { Flag as FlagIcon } from "lucide-react";
import { Link, useSearchParams } from "react-router";
import { shortId } from "@/lib/format";
import { Button, EmptyState, ErrorNotice, Fact, Facts, Field, Mono, Panel, Select, SkeletonRows, TD, TH, TR, Table, Tag, TeamLink, Time } from "@/ui";
import { ConsolePage } from "./Console";
import { useFlags } from "./data";
import { Freshness } from "./Freshness";
import { FLAG_INFO, flagInfo, sortFlags } from "./logic";
import type { Flag, FlagKind } from "./types";

export function Component() {
  const flags = useFlags();
  const [params, setParams] = useSearchParams();
  const kind = params.get("kind") ?? "";
  const rows = sortFlags(flags.data ?? []).filter((f) => kind === "" || f.kind === kind);

  return (
    <ConsolePage title="Flags" actions={<Freshness queries={[flags]} every="30 s" />}>
      <div className="flex flex-wrap items-end gap-3">
        <Field label="Kind" className="w-56">
          {(c) => (
            <Select
              {...c}
              value={kind}
              onChange={(e) => {
                const next = new URLSearchParams(params);
                if (e.target.value) next.set("kind", e.target.value);
                else next.delete("kind");
                setParams(next, { replace: true });
              }}
            >
              <option value="">Every kind</option>
              {(Object.keys(FLAG_INFO) as FlagKind[]).map((k) => (
                <option key={k} value={k}>
                  {FLAG_INFO[k].label}
                </option>
              ))}
            </Select>
          )}
        </Field>
        {kind !== "" && flagInfo(kind).meaning && <p className="pb-1.5 text-sm text-ink-3">{flagInfo(kind).meaning}</p>}
      </div>
      <Panel flush>
        {flags.isPending ? (
          <SkeletonRows rows={4} />
        ) : flags.isError && !flags.data ? (
          <div className="p-4">
            <ErrorNotice error={flags.error} retry={() => void flags.refetch()} title="Flags did not load" />
          </div>
        ) : rows.length === 0 ? (
          <EmptyState icon={<FlagIcon aria-hidden size={20} strokeWidth={1.5} />} title={kind ? `No ${flagInfo(kind).many} now` : "No open flags"}>
            A flag appears here while its condition holds: upload bursts, shared modules, rejected uploads, failing live versions and
            quarantined workers.
          </EmptyState>
        ) : (
          <FlagTable rows={rows} />
        )}
      </Panel>
      <Panel title="What raises a flag">
        <Facts>
          {(Object.keys(FLAG_INFO) as FlagKind[]).map((k) => (
            <Fact key={k} label={FLAG_INFO[k].label}>
              <span className="text-ink-2">{FLAG_INFO[k].meaning}</span>
            </Fact>
          ))}
        </Facts>
      </Panel>
    </ConsolePage>
  );
}

function FlagTable({ rows }: { rows: Flag[] }) {
  return (
    <Table label="Open flags">
      <thead>
        <tr>
          <TH>Flag</TH>
          <TH>Team or worker</TH>
          <TH>Detail</TH>
          <TH>First seen</TH>
          <TH className="relative">
            <span className="sr-only">Actions</span>
          </TH>
        </tr>
      </thead>
      <tbody>
        {rows.map((f) => {
          const info = flagInfo(f.kind);
          return (
            <TR key={`${f.kind}:${f.team ?? f.worker}:${f.detail}`}>
              <TD>
                <Tag tone={info.tone}>{info.label}</Tag>
              </TD>
              <TD className="max-w-56">
                {f.team ? (
                  <TeamLink id={f.team} name={f.team_name ?? f.team} />
                ) : f.worker ? (
                  <Mono title={f.worker}>{shortId(f.worker, 10)}</Mono>
                ) : (
                  <span className="text-ink-3">—</span>
                )}
              </TD>
              <TD className="max-w-md truncate text-ink-2" title={f.detail}>
                {f.detail}
              </TD>
              <TD>
                <Time iso={f.first_seen} />
              </TD>
              <TD align="right">
                {f.team ? (
                  <Button asChild size="sm" variant="ghost">
                    <Link to={`/organise/sanctions?team=${encodeURIComponent(f.team)}`}>Act on team</Link>
                  </Button>
                ) : f.worker ? (
                  <Button asChild size="sm" variant="ghost">
                    <Link to="/organise/workers">See worker</Link>
                  </Button>
                ) : null}
              </TD>
            </TR>
          );
        })}
      </tbody>
    </Table>
  );
}

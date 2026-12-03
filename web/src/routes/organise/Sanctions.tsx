// /organise/sanctions: the sanctions on record, and acting on a team or an account. The team being acted on
// is `?team=<id>` (a name also works: the server takes either).

import { Search } from "lucide-react";
import { useEffect, useId, useState, type FormEvent } from "react";
import { useSearchParams } from "react-router";
import { Button, EmptyState, ErrorNotice, Field, Input, Panel, SkeletonRows, TD, TH, TR, Table, Tag, TextLink, Time } from "@/ui";
import { ConsolePage } from "./Console";
import { useAdminTeams, useSanctions } from "./data";
import { findTeam, sanctionTag, sortSanctions } from "./logic";
import { TeamActions, type TeamTarget } from "./TeamActions";
import type { Sanction } from "./types";
import { UserActions } from "./UserActions";

export function Component() {
  const [params, setParams] = useSearchParams();
  const wanted = params.get("team") ?? "";
  const teams = useAdminTeams();
  const sanctions = useSanctions();

  const choose = (team: string) => {
    const next = new URLSearchParams(params);
    if (team) next.set("team", team);
    else next.delete("team");
    setParams(next);
  };

  // A sanctioned team is on record even when the team list is missing it (or has not loaded).
  const found = (teams.data ? findTeam(teams.data, wanted) : null) ?? findTeam(sanctions.data ?? [], wanted);
  // Without the team list, act on what was typed: the server resolves an id or a name.
  const target: TeamTarget | null = found ?? (wanted && teams.isError ? { team_id: wanted, name: wanted } : null);

  return (
    <ConsolePage title="Sanctions">
      <Panel title="Act on a team" description="Find it by name or id.">
        <div className="flex flex-col gap-5">
          <FindTeam initial={wanted} names={teams.data?.map((t) => t.name) ?? []} onFind={choose} />
          {teams.isError && <ErrorNotice error={teams.error} retry={() => void teams.refetch()} title="The team list did not load; names are matched by the server" />}
          {wanted !== "" && teams.isPending && <SkeletonRows rows={2} />}
          {wanted !== "" && teams.data && !sanctions.isPending && !found && (
            <p role="alert" className="text-base text-bad">
              No team is named or numbered “{wanted}”. Check the spelling, or copy the id from its profile.
            </p>
          )}
          {target && (
            <div className="border-t border-line pt-5">
              {sanctions.data ? (
                <TeamActions key={target.team_id} team={target} sanctions={sanctions.data} />
              ) : sanctions.isError ? (
                <ErrorNotice
                  error={sanctions.error}
                  retry={() => void sanctions.refetch()}
                  title="Actions wait for the sanctions on record, so that a ban in force is not replaced unseen"
                />
              ) : (
                <SkeletonRows rows={3} />
              )}
            </div>
          )}
        </div>
      </Panel>

      <Panel title="Sanctions on record" description="In force first. An expired suspension stays listed until the team is sanctioned again." flush>
        {sanctions.isPending ? (
          <SkeletonRows rows={3} />
        ) : sanctions.isError ? (
          <div className="p-4">
            <ErrorNotice error={sanctions.error} retry={() => void sanctions.refetch()} title="Sanctions did not load" />
          </div>
        ) : sanctions.data.length === 0 ? (
          <EmptyState title="No team has been sanctioned">Suspend or ban a team above; it is listed here while the sanction is on record.</EmptyState>
        ) : (
          <SanctionTable rows={sortSanctions(sanctions.data)} />
        )}
      </Panel>

      <Panel title="Act on an account" description="For one person rather than their team.">
        <UserActions />
      </Panel>
    </ConsolePage>
  );
}

function FindTeam({ initial, names, onFind }: { initial: string; names: string[]; onFind: (team: string) => void }) {
  const [value, setValue] = useState(initial);
  const list = useId();
  // Back and Forward change the URL under the field.
  useEffect(() => setValue(initial), [initial]);
  const submit = (e: FormEvent) => {
    e.preventDefault();
    onFind(value.trim());
  };
  return (
    <form onSubmit={submit} className="flex max-w-form items-end gap-2" role="search">
      <Field label="Team" className="min-w-0 flex-1">
        {(c) => <Input {...c} list={list} value={value} spellCheck={false} autoComplete="off" placeholder="Name or id" onChange={(e) => setValue(e.target.value)} />}
      </Field>
      <datalist id={list}>
        {names.map((n) => (
          <option key={n} value={n} />
        ))}
      </datalist>
      <Button type="submit" icon={<Search aria-hidden size={16} strokeWidth={1.5} />}>
        Find team
      </Button>
    </form>
  );
}

function SanctionTable({ rows }: { rows: Sanction[] }) {
  return (
    <Table label="Sanctions on record">
      <thead>
        <tr>
          <TH>Team</TH>
          <TH>State</TH>
          <TH>Reason</TH>
          <TH>Since</TH>
          <TH>Until</TH>
        </tr>
      </thead>
      <tbody>
        {rows.map((s) => {
          const tag = sanctionTag(s);
          return (
            <TR key={s.team_id}>
              <TD className="max-w-56 truncate" title={s.name}>
                <TextLink to={`/organise/sanctions?team=${encodeURIComponent(s.team_id)}`}>{s.name}</TextLink>
              </TD>
              <TD>
                <Tag tone={tag.tone}>{tag.label}</Tag>
              </TD>
              <TD className="max-w-md truncate text-ink-2" title={s.reason}>
                {s.reason}
              </TD>
              <TD>
                <Time iso={s.since} />
              </TD>
              <TD>{s.until ? <Time iso={s.until} exact /> : <span className="text-ink-3">Until lifted</span>}</TD>
            </TR>
          );
        })}
      </tbody>
    </Table>
  );
}

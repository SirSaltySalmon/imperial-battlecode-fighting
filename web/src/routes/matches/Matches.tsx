// `/matches`: what has been played. One row per series, newest first, filtered and paged in the query string.

import { Swords } from "lucide-react";
import { Link, useSearchParams } from "react-router";
import { useSession } from "@/lib/app-context";
import { useLadder } from "@/lib/queries";
import { Button, EmptyState, ErrorNotice, Field, Page, Panel, Select, SkeletonRows } from "@/ui";
import { KINDS, kindText, newerPage, olderPage, readParams, withFilter, writeParams, type ListParams } from "./lib";
import { useMatchList } from "./queries";
import { SeriesTable } from "./SeriesTable";

export function Component() {
  const [query, setQuery] = useSearchParams();
  const p = readParams(query);
  const list = useMatchList(p);
  const { session } = useSession();
  const ownTeam = session.team?.id ?? null;
  const set = (next: ListParams) => setQuery(writeParams(next));

  return (
    <Page title="Matches" description="Every series played on the ladder, in scrims and in tournaments, newest first.">
      <Filters p={p} ownTeam={ownTeam} onChange={(change) => set(withFilter(p, change))} />
      <Panel flush>
        {list.isPending ? (
          <SkeletonRows rows={10} />
        ) : list.isError ? (
          <div className="p-4">
            <ErrorNotice error={list.error} retry={() => void list.refetch()} title="The matches did not load" />
          </div>
        ) : list.data.series.length === 0 ? (
          <Empty p={p} onClear={() => set(withFilter(p, { team: null, kind: null }))} />
        ) : (
          <SeriesTable series={list.data.series} ownTeam={ownTeam} perspective={p.team} />
        )}
      </Panel>
      {list.data && <Pager p={p} next={list.data.next} />}
    </Page>
  );
}

function Filters({ p, ownTeam, onChange }: { p: ListParams; ownTeam: string | null; onChange: (c: Partial<Pick<ListParams, "team" | "kind">>) => void }) {
  const ladder = useLadder();
  const teams = [...(ladder.data ?? [])].sort((x, y) => x.team_name.localeCompare(y.team_name));
  // A team in the address that the ladder does not list (no live version yet) still shows as chosen.
  const unlisted = p.team !== null && !teams.some((t) => t.team_id === p.team);
  return (
    <div className="flex flex-wrap items-end gap-3">
      <Field label="Team" className="w-full sm:w-56">
        {(c) => (
          <Select {...c} value={p.team ?? ""} onChange={(e) => onChange({ team: e.target.value || null })}>
            <option value="">Any team</option>
            {unlisted && <option value={p.team!}>{p.team}</option>}
            {teams.map((t) => (
              <option key={t.team_id} value={t.team_id}>
                {t.team_name}
              </option>
            ))}
          </Select>
        )}
      </Field>
      <Field label="Kind" className="w-full sm:w-40">
        {(c) => (
          <Select {...c} value={p.kind ?? ""} onChange={(e) => onChange({ kind: (e.target.value || null) as ListParams["kind"] })}>
            <option value="">Any kind</option>
            {KINDS.map((k) => (
              <option key={k} value={k}>
                {kindText(k)}
              </option>
            ))}
          </Select>
        )}
      </Field>
      {ownTeam && p.team !== ownTeam && (
        <Button variant="ghost" onClick={() => onChange({ team: ownTeam })}>
          My team
        </Button>
      )}
      {(p.team !== null || p.kind !== null) && (
        <Button variant="ghost" onClick={() => onChange({ team: null, kind: null })}>
          Clear filters
        </Button>
      )}
    </div>
  );
}

function Empty({ p, onClear }: { p: ListParams; onClear: () => void }) {
  const filtered = p.team !== null || p.kind !== null;
  if (p.before !== null) {
    return (
      <EmptyState icon={<Swords aria-hidden size={20} strokeWidth={1.5} />} title="No older series">
        Everything before this point is on the newer pages.
      </EmptyState>
    );
  }
  return (
    <EmptyState
      icon={<Swords aria-hidden size={20} strokeWidth={1.5} />}
      title={filtered ? "No series match these filters" : "No series played yet"}
      action={filtered && <Button onClick={onClear}>Clear filters</Button>}
    >
      {filtered
        ? "Try another team or kind."
        : "Ranked series start on their own once two teams have a live version."}
    </EmptyState>
  );
}

function Pager({ p, next }: { p: ListParams; next: string | null }) {
  const newer = newerPage(p);
  if (!newer && next === null) return null;
  return (
    <nav aria-label="Pages" className="flex items-center justify-between gap-3">
      {newer ? (
        <Button asChild size="sm">
          <Link to={{ search: writeParams(newer).toString() }}>Newer</Link>
        </Button>
      ) : (
        <span />
      )}
      {next !== null && (
        <Button asChild size="sm">
          <Link to={{ search: writeParams(olderPage(p, next)).toString() }}>Older</Link>
        </Button>
      )}
    </nav>
  );
}

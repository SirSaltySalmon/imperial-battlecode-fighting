// For an organiser: the two consoles, and the patch's effect on the field (teams whose live version a new patch
// refused), which is the one league-wide number an organiser acts on.

import { ChevronRight } from "lucide-react";
import { Link } from "react-router";
import { formatDuration } from "@/lib/format";
import { usePatch } from "@/lib/queries";
import { ErrorNotice, Fact, Facts, Mono, Panel, Skeleton } from "@/ui";

const PLACES = [
  { to: "/organise", label: "Console", what: "Teams, sanctions, flags, the audit log and the patch." },
  { to: "/organise/tournaments", label: "Run tournaments", what: "Create, lock and start tournaments; queue and reveal the live rounds." },
];

function PatchFacts() {
  const q = usePatch();
  if (q.isPending) return <Skeleton className="h-16 w-full" />;
  if (q.isError) return <ErrorNotice error={q.error} retry={() => void q.refetch()} title="Could not load the patch" />;
  const p = q.data;
  return (
    <Facts>
      <Fact label="Patch">
        {p.patch ? (
          <Mono title={p.patch.ruleset_hash}>
            {p.patch.engine}·{p.patch.ruleset_hash.slice(0, 8)}
          </Mono>
        ) : (
          "None set"
        )}
      </Fact>
      <Fact label="Live versions refused">
        <span className="nums">
          {p.teams_invalid} {p.teams_invalid === 1 ? "team" : "teams"}, {p.teams_in_grace} still in grace
        </span>
      </Fact>
      <Fact label="Grace time">{formatDuration(p.invalid_grace_secs)}</Fact>
      {p.draining_jobs > 0 && (
        <Fact label="Draining">
          <span className="nums">{p.draining_jobs} jobs of the previous patch</span>
        </Fact>
      )}
    </Facts>
  );
}

export function Organising() {
  return (
    <Panel title="Organising" flush>
      <ul>
        {PLACES.map((p) => (
          <li key={p.to} className="border-b border-line">
            <Link to={p.to} className="group flex items-center gap-3 px-4 py-3 transition-colors duration-120 ease-out hover:bg-wash">
              <span className="min-w-0 flex-1">
                <span className="block text-base font-medium text-accent-text">{p.label}</span>
                <span className="block text-sm text-ink-3">{p.what}</span>
              </span>
              <ChevronRight aria-hidden size={16} strokeWidth={1.5} className="shrink-0 text-ink-4" />
            </Link>
          </li>
        ))}
      </ul>
      <div className="p-4">
        <PatchFacts />
      </div>
    </Panel>
  );
}

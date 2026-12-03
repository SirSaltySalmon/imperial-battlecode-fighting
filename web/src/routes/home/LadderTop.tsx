// The head of the ladder, live: who leads right now. The whole table is on /ladder.

import { ListOrdered } from "lucide-react";
import { Link } from "react-router";
import type { LadderRow } from "@/lib/api";
import { ratingText, recordText, tierLabel } from "@/lib/format";
import { useLadder } from "@/lib/queries";
import { Button, EmptyState, ErrorNotice, Panel, SkeletonRows, TD, TH, TR, Table, TeamLink } from "@/ui";

/** Rows of a ladder table; `own` is the signed-in team, highlighted and marked. */
export function LadderRows({ rows, own, label }: { rows: readonly LadderRow[]; own?: string; label: string }) {
  return (
    <Table label={label}>
      <thead>
        <tr>
          <TH align="right" className="w-12">
            Rank
          </TH>
          <TH>Team</TH>
          <TH align="right">Rating</TH>
          <TH className="hidden sm:table-cell">Tier</TH>
          <TH align="right" title="Games won, lost and drawn">
            Record
          </TH>
        </tr>
      </thead>
      <tbody>
        {rows.map((r) => (
          <TR key={r.team_id} current={r.team_id === own}>
            <TD align="right" className="nums text-ink-3">
              {r.rank}
            </TD>
            <TD className="max-w-36 sm:max-w-64">
              <TeamLink id={r.team_id} name={r.team_name} own={r.team_id === own} />
            </TD>
            <TD align="right" className="nums font-medium">
              {ratingText(r)}
            </TD>
            <TD className="hidden text-ink-2 sm:table-cell">{tierLabel(r)}</TD>
            <TD align="right" className="nums text-ink-2">
              {recordText(r)}
            </TD>
          </TR>
        ))}
      </tbody>
    </Table>
  );
}

export function LadderTop({ count = 8, own, className }: { count?: number; own?: string; className?: string }) {
  const q = useLadder();
  const more = (
    <Button asChild size="sm" variant="ghost">
      <Link to="/ladder">Full ladder</Link>
    </Button>
  );
  return (
    <Panel title="Ladder" description={`The top ${count} by rating, live`} actions={more} flush className={className}>
      {q.isPending ? (
        <SkeletonRows rows={count} />
      ) : q.isError ? (
        <div className="p-4">
          <ErrorNotice error={q.error} retry={() => void q.refetch()} title="Could not load the ladder" />
        </div>
      ) : q.data.length === 0 ? (
        <EmptyState icon={<ListOrdered aria-hidden size={20} strokeWidth={1.5} />} title="No team is on the ladder yet">
          A team appears here once it has a live version.
        </EmptyState>
      ) : (
        <LadderRows rows={q.data.slice(0, count)} own={own} label="Top of the ladder" />
      )}
    </Panel>
  );
}

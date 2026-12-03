// Where the team stands: its rank, rating, tier and record, and the teams just above and below it.

import { ListOrdered } from "lucide-react";
import { Link } from "react-router";
import { ratingText, recordText, tierLabel } from "@/lib/format";
import { useLadder } from "@/lib/queries";
import { Button, EmptyState, ErrorNotice, Panel, Skeleton, SkeletonRows, Stat } from "@/ui";
import { LadderRows } from "./LadderTop";
import { standing, winRateText } from "./logic";

function StatsSkeleton() {
  return (
    <div className="grid grid-cols-2 gap-4 border-b border-line p-4 sm:grid-cols-4">
      {[0, 1, 2, 3].map((i) => (
        <div key={i} className="flex flex-col gap-1.5">
          <Skeleton className="h-3.5 w-12" />
          <Skeleton className="h-6 w-20" />
          <Skeleton className="h-3.5 w-24" />
        </div>
      ))}
    </div>
  );
}

export function Standing({ teamId }: { teamId: string }) {
  const q = useLadder();
  const more = (
    <Button asChild size="sm" variant="ghost">
      <Link to="/ladder">Full ladder</Link>
    </Button>
  );
  let body;
  if (q.isPending) {
    body = (
      <>
        <StatsSkeleton />
        <SkeletonRows rows={5} />
      </>
    );
  } else if (q.isError) {
    body = (
      <div className="p-4">
        <ErrorNotice error={q.error} retry={() => void q.refetch()} title="Could not load the ladder" />
      </div>
    );
  } else {
    const { row, nearby } = standing(q.data, teamId);
    body = row ? (
      <>
        <div className="grid grid-cols-2 gap-4 border-b border-line p-4 sm:grid-cols-4">
          <Stat label="Rank" value={row.rank} hint={`of ${q.data.length} teams`} />
          <Stat label="Rating" value={ratingText(row)} />
          <Stat
            label="Tier"
            value={tierLabel(row)}
            hint={row.provisional ? "Placement series under way" : undefined}
          />
          <Stat label="Record" value={recordText(row)} hint={winRateText(row) ?? "No games yet"} />
        </div>
        <LadderRows rows={nearby} own={teamId} label="Teams near yours on the ladder" />
      </>
    ) : (
      <EmptyState icon={<ListOrdered aria-hidden size={20} strokeWidth={1.5} />} title="Your team is not on the ladder yet">
        A team appears on the ladder once it has a live version.
      </EmptyState>
    );
  }
  return (
    <Panel title="Standing" actions={more} flush>
      {body}
    </Panel>
  );
}

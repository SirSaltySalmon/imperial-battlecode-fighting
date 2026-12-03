// When a self-refreshing read last answered, and a way to ask now. A refresh that fails keeps the last data
// on screen and says how old it is, so nobody acts on a stale number without knowing.

import { RefreshCw } from "lucide-react";
import { cn } from "@/lib/cn";
import { errorText, formatTime } from "@/lib/format";
import { IconButton } from "@/ui";

interface Watched {
  dataUpdatedAt: number;
  isFetching: boolean;
  isError: boolean;
  error: unknown;
  refetch: () => unknown;
}

function clock(ms: number): string {
  return formatTime(new Date(ms).toISOString());
}

export function Freshness({ queries, every }: { queries: Watched[]; every: string }) {
  const fetching = queries.some((q) => q.isFetching);
  const failed = queries.find((q) => q.isError && q.dataUpdatedAt > 0);
  const updated = Math.min(...queries.map((q) => q.dataUpdatedAt).filter((t) => t > 0));
  return (
    <div className="flex items-center gap-1.5">
      <span className={cn("nums text-sm", failed ? "text-bad" : "text-ink-3")} title={failed ? errorText(failed.error) : undefined} aria-live="polite">
        {failed ? `Refresh failed; showing ${clock(updated)}` : Number.isFinite(updated) ? `Every ${every} · updated ${clock(updated).slice(11)}` : `Every ${every}`}
      </span>
      <IconButton label="Refresh now" size="sm" loading={fetching} onClick={() => queries.forEach((q) => void q.refetch())}>
        <RefreshCw aria-hidden size={16} strokeWidth={1.5} />
      </IconButton>
    </div>
  );
}

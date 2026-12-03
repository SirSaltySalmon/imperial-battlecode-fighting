// `/ladder`: who is winning, and where the signed-in team stands. One table, refreshed while the tab is visible.

import { useQuery } from "@tanstack/react-query";
import { ListOrdered } from "lucide-react";
import { useEffect, useState } from "react";
import { flushSync } from "react-dom";
import { Link, useSearchParams } from "react-router";
import type { LadderRow } from "@/lib/api";
import { useApi, useSession } from "@/lib/app-context";
import { keys } from "@/lib/queries";
import { Button, EmptyState, ErrorNotice, Input, Page, Panel, SkeletonRows } from "@/ui";
import { useHeldWhile } from "./held";
import { LadderTable } from "./LadderTable";
import { filterRows, ordinal } from "./logic";

/** Ranked rounds finish every few seconds on a busy stack; asking more often than this shows nothing new. */
const REFRESH_MS = 20_000;

export function Component() {
  const api = useApi();
  const { session } = useSession();
  // Polls only while the tab is visible (TanStack Query's default for intervals).
  const ladder = useQuery({ queryKey: keys.ladder, queryFn: () => api.ladder(), refetchInterval: REFRESH_MS });
  // New standings wait while the pointer is over the table, so a row is not swapped under a click.
  const [pointerIn, setPointerIn] = useState(false);
  const rows = useHeldWhile(ladder.data, pointerIn);
  const [query, setQuery] = useFilterParam();

  const mine = session.team?.id ?? null;
  const myRow = rows?.find((r) => r.team_id === mine);
  const shown = rows ? filterRows(rows, query) : [];

  function jumpToMine() {
    if (!myRow) return;
    // Draw the whole ladder now if a filter hides the row, so it can be scrolled to at once.
    if (!shown.includes(myRow)) flushSync(() => setQuery(""));
    const row = document.getElementById(rowId(myRow.team_id));
    row?.scrollIntoView({ block: "center" });
    row?.querySelector<HTMLAnchorElement>("a")?.focus({ preventScroll: true });
  }

  return (
    <Page
      title="Ladder"
      description="Teams in rating order. Every team starts at 1500; tiers are bands of the rating and do not change who plays whom."
    >
      {ladder.isError && !rows ? (
        <ErrorNotice error={ladder.error} retry={() => void ladder.refetch()} title="The ladder did not load" />
      ) : rows && rows.length === 0 ? (
        <Panel>
          <LadderEmpty via={session.via} hasTeam={mine !== null} isAdmin={session.isAdmin} />
        </Panel>
      ) : (
        <section aria-label="Standings" className="flex flex-col gap-3">
          <Toolbar query={query} setQuery={setQuery} shown={shown.length} total={rows?.length} myRow={myRow} jump={jumpToMine} />
          <Panel flush>
            <div onPointerEnter={() => setPointerIn(true)} onPointerLeave={() => setPointerIn(false)}>
              {!rows ? (
                <SkeletonRows rows={9} />
              ) : shown.length === 0 ? (
                <EmptyState title={`No team matches “${query.trim()}”`} action={<Button onClick={() => setQuery("")}>Clear filter</Button>} />
              ) : (
                <LadderTable rows={shown} mine={mine} rowId={rowId} />
              )}
            </div>
          </Panel>
          {ladder.isError && rows && (
            <ErrorNotice error={ladder.error} retry={() => void ladder.refetch()} title="The ladder stopped updating" />
          )}
          <p className="max-w-prose text-sm text-ink-3">
            <span className="font-medium text-ink-2">Provisional</span> means the team’s live version is still playing
            its placement series: its rating is shown, but it has no tier until they finish. Record is games won, lost
            and drawn.
          </p>
        </section>
      )}
    </Page>
  );
}

/**
 * The filter text, kept in the page as it is typed (so the caret never jumps) and written to `?q=` for reload
 * and sharing.
 */
function useFilterParam(): [string, (q: string) => void] {
  const [params, setParams] = useSearchParams();
  const [query, setQuery] = useState(() => params.get("q") ?? "");
  useEffect(() => {
    if ((params.get("q") ?? "") === query) return;
    const next = new URLSearchParams(params);
    if (query) next.set("q", query);
    else next.delete("q");
    setParams(next, { replace: true });
  }, [query, params, setParams]);
  return [query, setQuery];
}

function Toolbar({
  query,
  setQuery,
  shown,
  total,
  myRow,
  jump,
}: {
  query: string;
  setQuery: (q: string) => void;
  shown: number;
  total: number | undefined;
  myRow: LadderRow | undefined;
  jump: () => void;
}) {
  return (
    <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
      <Input
        type="search"
        aria-label="Filter teams by name"
        placeholder="Filter teams"
        value={query}
        onChange={(e) => setQuery(e.target.value)}
        className="w-full sm:w-64"
      />
      {total !== undefined && <span className="nums text-sm text-ink-3">{countText(shown, total)}</span>}
      {myRow && (
        <Button variant="ghost" size="sm" className="sm:ml-auto" onClick={jump}>
          Jump to {myRow.team_name} ({ordinal(myRow.rank)})
        </Button>
      )}
    </div>
  );
}

function rowId(teamId: string): string {
  return `standing-${teamId}`;
}

function countText(shown: number, total: number): string {
  const teams = `${total} team${total === 1 ? "" : "s"}`;
  return shown === total ? teams : `${shown} of ${teams}`;
}

/** Why the ladder is empty, and the one step this reader can take towards filling it. */
function LadderEmpty({ via, hasTeam, isAdmin }: { via: "session" | "token" | "none"; hasTeam: boolean; isAdmin: boolean }) {
  const to = via === "none" ? "/signin" : hasTeam ? "/submissions" : isAdmin ? null : "/team";
  const label = via === "none" ? "Sign in" : hasTeam ? "Upload version" : "Create a team";
  return (
    <EmptyState
      icon={<ListOrdered aria-hidden size={20} strokeWidth={1.5} />}
      title="No team is on the ladder yet"
      action={
        to && (
          <Button asChild>
            <Link to={to}>{label}</Link>
          </Button>
        )
      }
    >
      A team appears here once it has a live version, and gets a tier after its placement series.
    </EmptyState>
  );
}

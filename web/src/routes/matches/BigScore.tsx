// The score of one series as the number its page is about: team, games won, the rail, games won, team. The
// same proportions as `ScoreRail`, at the size DESIGN.md gives a final score. The rail's colours belong to
// the left and right of this line, not to a side: sides change from game to game.

import type { MatchTeam } from "@/lib/api";
import { cn } from "@/lib/cn";
import { TeamLink } from "@/ui";

export function BigScore({
  a,
  b,
  winsA,
  winsB,
  draws,
  done,
  own,
}: {
  a: MatchTeam;
  b: MatchTeam;
  winsA: number;
  winsB: number;
  draws: number;
  done: boolean;
  own: string | null;
}) {
  const total = winsA + winsB + draws;
  const label = `${a.name} ${winsA}, ${b.name} ${winsB}${draws ? `, ${draws} drawn` : ""}`;
  return (
    <div className="flex min-w-0 flex-wrap items-center gap-x-4 gap-y-2">
      <TeamLink id={a.team_id} name={a.name} winner={done && winsA > winsB} own={a.team_id === own} className="max-w-64 text-lg" />
      <div role="img" aria-label={label} className="flex items-center gap-3">
        <span aria-hidden className={cn("nums w-8 text-right text-3xl", winsA > winsB ? "font-semibold text-ink" : "text-ink-2")}>
          {winsA}
        </span>
        <span aria-hidden className="flex h-2 w-24 overflow-hidden rounded-[2px] bg-line sm:w-40">
          {total > 0 && (
            <>
              <span className="bg-ember" style={{ width: `${(winsA / total) * 100}%` }} />
              <span className="bg-line-strong" style={{ width: `${(draws / total) * 100}%` }} />
              <span className="bg-tide" style={{ width: `${(winsB / total) * 100}%` }} />
            </>
          )}
        </span>
        <span aria-hidden className={cn("nums w-8 text-3xl", winsB > winsA ? "font-semibold text-ink" : "text-ink-2")}>
          {winsB}
        </span>
      </div>
      <TeamLink id={b.team_id} name={b.name} winner={done && winsB > winsA} own={b.team_id === own} className="max-w-64 text-lg" />
    </div>
  );
}

// A revealed pairing's games: public now, so they play in the ordinary viewer, with results, in any order.

import { useSearchParams } from "react-router";
import type { Pairing, Series } from "@/lib/api";
import { cn } from "@/lib/cn";
import { scoreText } from "@/lib/format";
import { ScoreRail, SideMark, ViewerFrame } from "@/ui";
import { FIT } from "./ShowParts";

export function Replays({ series, pairing }: { series: Series; pairing: Pairing }) {
  const [params, setParams] = useSearchParams();
  const games = [...series.matches].sort((x, y) => x.index - y.index);
  const n = Number(params.get("game") ?? "1");
  const i = Number.isInteger(n) && n >= 1 && n <= games.length ? n - 1 : 0;
  const current = games[i];
  const [a, b] = pairing.games_won ?? [series.wins_a, series.wins_b];
  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center gap-x-6 gap-y-3">
        <span className="flex min-w-0 items-center gap-3 text-base">
          <span className="truncate font-medium text-ink">{pairing.a_name}</span>
          <ScoreRail a={a} b={b} />
          <span className="truncate font-medium text-ink">{pairing.b_name}</span>
        </span>
        <nav aria-label="Games" className="flex flex-wrap gap-1">
          {games.map((g, k) => (
            <button
              key={g.match_id}
              type="button"
              aria-current={k === i ? "true" : undefined}
              onClick={() => setParams({ game: String(k + 1) }, { replace: true })}
              className={cn(
                "inline-flex h-7 items-center gap-1.5 rounded-sm border px-2 text-sm",
                k === i ? "border-accent-text bg-accent-soft text-ink" : "border-line text-ink-2 hover:bg-wash",
              )}
            >
              Game {k + 1}
              <span className="nums text-ink-3">{scoreText(g)}</span>
            </button>
          ))}
        </nav>
      </div>
      {current?.replay_url ? (
        <>
          <ViewerFrame key={current.match_id} replay={current.replay_url} title={`Game ${i + 1} of ${games.length}`} className={FIT} />
          <p className="flex items-center gap-3 text-sm text-ink-2">
            <span className="inline-flex items-center gap-1.5">
              <SideMark side="a" /> {current.bot_a.name}
            </span>
            <span className="inline-flex items-center gap-1.5">
              <SideMark side="b" /> {current.bot_b.name}
            </span>
          </p>
        </>
      ) : (
        <p className="text-base text-ink-3">This game has no replay.</p>
      )}
    </div>
  );
}

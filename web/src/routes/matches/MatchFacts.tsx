// The facts of one game, under the viewer. The result is here, behind "Show result", rather than beside the
// player: a person who opens a game link wants to watch it, and a score in large type above the fold would
// end the game before it starts. Whoever only wants the result finds it one press away; the series page and
// the list show results openly.

import { useState } from "react";
import { Link } from "react-router";
import { Button, CopyButton, Fact, Facts, Mono, Time } from "@/ui";
import { shortId } from "@/lib/format";
import { endText, gameResultText, isFailed, kindText } from "./lib";
import type { MatchDetail } from "./queries";

export function MatchFacts({ m, gamesInSeries }: { m: MatchDetail; gamesInSeries: number | null }) {
  const summary = m.summary ?? null;
  return (
    <section aria-labelledby="game-facts" className="flex flex-col gap-3 border-t border-line pt-4">
      <h2 id="game-facts" className="text-base font-semibold text-ink">
        This game
      </h2>
      <Facts>
        {m.state === "done" && (
          <Fact label="Result">
            <ResultReveal key={m.match_id} m={m} />
          </Fact>
        )}
        <Fact label="Kind">{kindText(m.kind)}</Fact>
        <Fact label="Series">
          <Link to={`/series/${encodeURIComponent(m.series_id)}`} className="text-accent-text hover:underline">
            Game {m.index + 1}
            {gamesInSeries !== null ? ` of ${gamesInSeries}` : ""}
          </Link>{" "}
          <Mono title={m.series_id}>{shortId(m.series_id, 12)}</Mono>
        </Fact>
        <Fact label="Game id">
          <IdValue value={m.match_id} label="Copy game id" />
        </Fact>
        <Fact label="Seed">
          <IdValue value={m.seedText} label="Copy seed" />
        </Fact>
        {m.ticks !== null && <Fact label="Turns">{m.ticks}</Fact>}
        {summary?.engine_version && (
          <Fact label="Engine">
            {summary.engine_version}
            {summary.ruleset_hash && (
              <>
                <span className="text-ink-3">, ruleset </span>
                <Mono>{summary.ruleset_hash}</Mono>
              </>
            )}
          </Fact>
        )}
        {m.map && <Fact label="Map">{m.map}</Fact>}
        <Fact label={m.state === "done" ? "Played" : isFailed(m.state) ? "Failed" : "Queued"}>
          <Time iso={m.state === "queued" ? m.created_at : (m.finished_at ?? m.created_at)} exact />
        </Fact>
        {m.state === "done" && <Fact label="Replay">{m.verified ? "Confirmed" : "Provisional until a trusted worker confirms it"}</Fact>}
      </Facts>
    </section>
  );
}

function IdValue({ value, label }: { value: string; label: string }) {
  return (
    <span className="inline-flex max-w-full min-w-0 items-center gap-1">
      <Mono className="truncate">{value}</Mono>
      <CopyButton value={value} label={label} />
    </span>
  );
}

function ResultReveal({ m }: { m: MatchDetail }) {
  const [shown, setShown] = useState(false);
  if (!shown) {
    return (
      <Button size="sm" variant="secondary" onClick={() => setShown(true)}>
        Show result
      </Button>
    );
  }
  const end = endText(m.summary?.game?.end);
  return (
    <span>
      <span className="font-medium">{gameResultText(m)}</span>
      {end && ` ${end}`}
      {m.score && <span className="nums text-ink-2">, HP {m.score[0]}–{m.score[1]}</span>}
    </span>
  );
}

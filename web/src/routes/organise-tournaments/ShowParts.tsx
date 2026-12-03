// The parts of the live show around the viewer: the scoreboard, where the current game is, and the
// revealed result.

import type { Ref } from "react";
import { Link } from "react-router";
import type { Match, Tournament } from "@/lib/api";
import { Button, Notice, SideMark, TextLink, type Side } from "@/ui";
import { points, type PlacedPairing } from "./logic";

/** The two teams in the pairing's order, each with its side in this game, and the points of ended games. */
export function Scoreboard({ p, game, a, b }: { p: PlacedPairing; game: Pick<Match, "bot_a">; a: number; b: number }) {
  const q = p.pairing;
  const side = (team: string | null): Side => (team !== null && game.bot_a.team_id === team ? "a" : "b");
  return (
    <div className="flex min-w-0 items-center gap-3 text-lg" aria-label={`${q.a_name} ${points(a)}, ${q.b_name} ${points(b)}`} role="group">
      <span className="flex min-w-0 items-center gap-2">
        <SideMark side={side(q.a)} />
        <span className="truncate font-medium text-ink" title={q.a_name ?? undefined}>
          {q.a_name}
        </span>
      </span>
      <span className="nums text-2xl font-semibold text-ink">
        {points(a)}–{points(b)}
      </span>
      <span className="flex min-w-0 items-center gap-2">
        <span className="truncate font-medium text-ink" title={q.b_name ?? undefined}>
          {q.b_name}
        </span>
        <SideMark side={side(q.b)} />
      </span>
    </div>
  );
}

export function Revealed({ t, placed, toNext }: { t: Tournament; placed: PlacedPairing; toNext: PlacedPairing | null }) {
  const p = placed.pairing;
  const winner = p.winner === p.a ? p.a_name : p.winner === p.b ? p.b_name : null;
  const games = p.games_won ? `${points(p.games_won[0])}–${points(p.games_won[1])}` : null;
  return (
    <Notice
      tone="ok"
      title="Result is public"
      action={
        <Button size="sm" asChild>
          <Link to={`/organise/tournaments/${encodeURIComponent(t.id)}`}>Back to the run sheet</Link>
        </Button>
      }
    >
      {winner ? (
        <>
          <span className="font-medium text-ink">{winner}</span> won {placed.label.toLowerCase()} {games}.{" "}
        </>
      ) : (
        "The bracket now shows it. "
      )}
      {toNext && (
        <>
          Next up:{" "}
          <TextLink to={`/organise/tournaments/${encodeURIComponent(t.id)}/watch/${toNext.pairing.idx}`}>
            {toNext.label}, {toNext.pairing.a_name} v {toNext.pairing.b_name}
          </TextLink>
        </>
      )}
    </Notice>
  );
}

/** For the viewer frame: its width follows the height left under the page's own strip, so the whole 16:9 frame
 * stays in view. */
export const FIT = "mx-auto max-w-[calc((100dvh-14rem)*16/9)]";

export type FrameStatus = "loading" | "ready" | "error";

/** Where the current game is, and what the caster can do about it: move on, load it again, or skip it. */
export function GameStatus({
  game,
  of,
  status,
  message,
  ended,
  hasReplay,
  nextRef,
  onNext,
  onReload,
  onSkip,
}: {
  game: number;
  of: number;
  status: FrameStatus;
  message?: string;
  ended: boolean;
  hasReplay: boolean;
  /** Focus goes to "Next game" when it appears. */
  nextRef: Ref<HTMLButtonElement>;
  onNext: () => void;
  onReload: () => void;
  onSkip: () => void;
}) {
  const skip = (
    <Button size="sm" variant="ghost" onClick={onSkip}>
      Skip game
    </Button>
  );
  const stuck = !ended && (!hasReplay || status === "error");
  return (
    <div className="flex min-h-9 flex-wrap items-center gap-x-4 gap-y-2" aria-live="polite">
      {stuck ? (
        <Notice
          tone="bad"
          className="min-w-0 flex-1"
          title={hasReplay ? "The viewer could not play this game" : "This game has no replay"}
          action={
            <span className="flex gap-2">
              {skip}
              {hasReplay && (
                <Button size="sm" onClick={onReload}>
                  Load again
                </Button>
              )}
            </span>
          }
        >
          {hasReplay ? (message ?? "It reported an error without a message.") : "Its replay was not stored."} Skipping the
          game counts its result in the score without showing it.
        </Notice>
      ) : (
        <p className="text-base text-ink-2">
          {ended ? `Game ${game} has ended.` : status === "loading" ? `Loading game ${game}…` : `Playing game ${game} of ${of}.`}
        </p>
      )}
      {ended && game < of && (
        <Button ref={nextRef} variant="primary" onClick={onNext}>
          Next game
        </Button>
      )}
    </div>
  );
}

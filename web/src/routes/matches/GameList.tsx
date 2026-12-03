// The games of one series, in order: who played which side, the result, and a link to watch. Used under a
// series row of the list (compact) and as the table of the series page.

import { Play } from "lucide-react";
import { Link } from "react-router";
import { SideMark, TD, TH, TR, Table, Tag, TeamLink, Time } from "@/ui";
import type { Match } from "@/lib/api";
import { gameResultText, gameStateText, isFailed, isPending } from "./lib";

function watchHref(m: Pick<Match, "match_id">): string {
  return `/matches/${encodeURIComponent(m.match_id)}`;
}

function Result({ m }: { m: Match }) {
  if (m.state === "done") return <span className={m.outcome === "a" || m.outcome === "b" ? "font-medium" : "text-ink-2"}>{gameResultText(m)}</span>;
  return <Tag tone={isFailed(m.state) ? "bad" : "neutral"}>{gameStateText(m.state)}</Tag>;
}

/** Under a series row: one line per game. */
export function GameList({ games, ownTeam }: { games: Match[]; ownTeam: string | null }) {
  return (
    <ol className="flex flex-col">
      {games.map((m) => (
        <li key={m.match_id} className="flex min-h-8 flex-wrap items-center gap-x-3 gap-y-1 py-1 text-sm">
          <span className="w-14 shrink-0 text-ink-3">Game {m.index + 1}</span>
          <span className="flex min-w-0 basis-72 items-center gap-2">
            <TeamLink id={m.bot_a.team_id} name={m.bot_a.name} side="a" own={m.bot_a.team_id === ownTeam} className="max-w-36" />
            <span className="text-ink-3">v</span>
            <TeamLink id={m.bot_b.team_id} name={m.bot_b.name} side="b" own={m.bot_b.team_id === ownTeam} className="max-w-36" />
          </span>
          <span className="min-w-0 flex-1 truncate">
            <Result m={m} />
          </span>
          <WatchLink m={m} />
        </li>
      ))}
    </ol>
  );
}

function WatchLink({ m }: { m: Match }) {
  if (isFailed(m.state)) return null;
  const pending = isPending(m.state);
  return (
    <Link to={watchHref(m)} className="inline-flex shrink-0 items-center gap-1 text-accent-text hover:underline">
      {!pending && <Play aria-hidden size={14} strokeWidth={1.5} />}
      {pending ? "Open" : "Watch"}
      <span className="sr-only"> game {m.index + 1}</span>
    </Link>
  );
}

/** The series page's table: everything about each game in a row. */
export function GameTable({ games, ownTeam }: { games: Match[]; ownTeam: string | null }) {
  return (
    <Table label="Games">
      <thead>
        <tr>
          <TH>Game</TH>
          <TH>
            <span className="inline-flex items-center gap-1.5">
              <SideMark side="a" /> Side A
            </span>
          </TH>
          <TH>
            <span className="inline-flex items-center gap-1.5">
              <SideMark side="b" /> Side B
            </span>
          </TH>
          <TH>Result</TH>
          <TH align="right">HP left</TH>
          <TH align="right">Turns</TH>
          <TH align="right" className="max-sm:hidden">
            Finished
          </TH>
          <TH align="right">
            <span className="sr-only">Watch</span>
          </TH>
        </tr>
      </thead>
      <tbody>
        {games.map((m) => (
          <TR key={m.match_id} interactive>
            <TD className="nums text-ink-2">{m.index + 1}</TD>
            <TD className="max-w-48">
              <TeamLink id={m.bot_a.team_id} name={m.bot_a.name} side="a" winner={m.outcome === "a"} own={m.bot_a.team_id === ownTeam} />
            </TD>
            <TD className="max-w-48">
              <TeamLink id={m.bot_b.team_id} name={m.bot_b.name} side="b" winner={m.outcome === "b"} own={m.bot_b.team_id === ownTeam} />
            </TD>
            <TD>
              <Result m={m} />
            </TD>
            <TD align="right" className="nums">
              {m.score ? `${m.score[0]}–${m.score[1]}` : "—"}
            </TD>
            <TD align="right" className="nums">
              {m.ticks ?? "—"}
            </TD>
            <TD align="right" className="text-ink-2 max-sm:hidden">
              <Time iso={m.finished_at} />
            </TD>
            <TD align="right">
              <WatchLink m={m} />
            </TD>
          </TR>
        ))}
      </tbody>
    </Table>
  );
}

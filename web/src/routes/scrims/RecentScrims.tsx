// The team's recent scrims, one row per series: the two teams around the score rail, how it went, when. A
// series still playing keeps the list polling until it finishes.

import { Swords } from "lucide-react";
import { Link } from "react-router";
import type { SeriesSummary } from "@/lib/format";
import { shortId } from "@/lib/format";
import { Button, EmptyState, ErrorNotice, Mono, Panel, ScoreRail, SkeletonRows, Table, Tag, TD, TH, TR, TeamLink, Time } from "@/ui";
import { useRecentScrims } from "./data";
import { isActive, opponentOf, resultWord, seriesState, stateWord } from "./model";

export function RecentScrims({ teamId, onRematch }: { teamId: string; onRematch: (s: SeriesSummary) => void }) {
  const scrims = useRecentScrims(teamId);
  const playing = scrims.data?.filter(isActive).length ?? 0;
  return (
    <Panel title="Recent scrims" description={playing > 0 ? `${playing} playing; this list updates until ${playing === 1 ? "it finishes" : "they finish"}.` : undefined} flush>
      {scrims.isPending ? (
        <SkeletonRows rows={4} />
      ) : scrims.isError ? (
        <ErrorNotice className="m-3" error={scrims.error} retry={() => void scrims.refetch()} title="Could not load your scrims" />
      ) : scrims.data.length === 0 ? (
        <EmptyState icon={<Swords aria-hidden size={20} strokeWidth={1.5} />} title="No scrims yet">
          Pick an opponent above and request one; its games show here as they play.
        </EmptyState>
      ) : (
        <Table label="Recent scrims" className="relative">
          <thead>
            <tr>
              <TH className="max-sm:hidden">Series</TH>
              <TH colSpan={3}>
                <span className="sr-only">Teams and games won</span>
              </TH>
              <TH>Result</TH>
              <TH className="max-sm:hidden">When</TH>
              <TH align="right">
                <span className="sr-only">Actions</span>
              </TH>
            </tr>
          </thead>
          <tbody>{scrims.data.map((s) => <Row key={s.series_id} s={s} teamId={teamId} onRematch={() => onRematch(s)} />)}</tbody>
        </Table>
      )}
    </Panel>
  );
}

function Row({ s, teamId, onRematch }: { s: SeriesSummary; teamId: string; onRematch: () => void }) {
  const state = stateWord(seriesState(s));
  const result = resultWord(s, teamId);
  const aWon = s.state === "done" && s.wins_a > s.wins_b;
  const bWon = s.state === "done" && s.wins_b > s.wins_a;
  return (
    <TR interactive>
      <TD className="max-sm:hidden">
        <Link to={`/series/${encodeURIComponent(s.series_id)}`} className="text-accent-text underline-offset-2 hover:underline">
          <Mono title={s.series_id} className="text-accent-text">
            {shortId(s.series_id)}
          </Mono>
        </Link>
      </TD>
      <TD align="right" className="max-w-32 sm:max-w-48">
        <TeamLink id={s.team_a.team_id} name={s.team_a.name} side="a" winner={aWon} own={s.team_a.team_id === teamId} className="justify-end" />
      </TD>
      <TD align="center">
        <Link to={`/series/${encodeURIComponent(s.series_id)}`} aria-label={`Series ${shortId(s.series_id)}: ${s.wins_a}–${s.wins_b}`} className="inline-flex rounded-sm hover:bg-wash">
          <ScoreRail a={s.wins_a} b={s.wins_b} draws={s.draws} />
        </Link>
      </TD>
      <TD className="max-w-32 sm:max-w-48">
        <TeamLink id={s.team_b.team_id} name={s.team_b.name} side="b" winner={bWon} own={s.team_b.team_id === teamId} />
      </TD>
      <TD>{result ? <span className={result === "Won" ? "font-semibold" : "text-ink-2"}>{result}</span> : <Tag tone={state.tone}>{state.word}</Tag>}</TD>
      <TD className="text-ink-2 max-sm:hidden">
        <Time iso={s.when} />
      </TD>
      <TD align="right">
        <Button size="sm" variant="ghost" onClick={onRematch} title={`Request a scrim against ${opponentOf(s, teamId).name}'s version from this series`}>
          Rematch
        </Button>
      </TD>
    </TR>
  );
}

// The decisions behind the ladder and a team's profile, as pure functions: what a filter keeps, where one tier
// ends, and how a series reads from one team's side.

import type { LadderRow, Match } from "@/lib/api";
import { groupSeries, type SeriesSummary } from "@/lib/format";

/** "1st", "2nd", "3rd", "11th", "112th". */
export function ordinal(n: number): string {
  const tens = n % 100;
  if (tens >= 11 && tens <= 13) return `${n}th`;
  switch (n % 10) {
    case 1:
      return `${n}st`;
    case 2:
      return `${n}nd`;
    case 3:
      return `${n}rd`;
    default:
      return `${n}th`;
  }
}

/** "14–1–0": wins, losses, draws of games. */
export function recordDashes(row: Pick<LadderRow, "wins" | "losses" | "draws">): string {
  return `${row.wins}–${row.losses}–${row.draws}`;
}

/** The rows whose team name contains `query`, ignoring case and surrounding space. */
export function filterRows(rows: readonly LadderRow[], query: string): LadderRow[] {
  const q = query.trim().toLowerCase();
  if (q === "") return [...rows];
  return rows.filter((r) => r.team_name.toLowerCase().includes(q));
}

/** A run of rows under one tier's label. `tier` is null for rows above the first settled team. */
export interface Band {
  tier: string | null;
  rows: LadderRow[];
}

/**
 * The rows cut where the tier changes. Rows come in rating order and tiers are bands of the rating, so a
 * provisional row (no tier yet) stays in the band it sits in and never starts one.
 */
export function bandRows(rows: readonly LadderRow[]): Band[] {
  const bands: Band[] = [];
  for (const row of rows) {
    const last = bands.at(-1);
    const starts = !row.provisional && row.tier !== null && row.tier !== last?.tier;
    if (!last || starts) bands.push({ tier: row.provisional ? null : row.tier, rows: [row] });
    else last.rows.push(row);
  }
  return bands;
}

export type SeriesResult = "won" | "lost" | "drew" | "playing";

/** A series as one team saw it: who it played and how its games split. */
export interface SeriesFromTeam {
  series_id: string;
  kind: string;
  opponent: { team_id: string; name: string };
  own: number;
  other: number;
  draws: number;
  result: SeriesResult;
  when: string;
}

export function seriesFrom(s: SeriesSummary, teamId: string): SeriesFromTeam {
  const isA = s.team_a.team_id === teamId;
  const own = isA ? s.wins_a : s.wins_b;
  const other = isA ? s.wins_b : s.wins_a;
  let result: SeriesResult = "playing";
  if (s.state === "done") result = own > other ? "won" : own < other ? "lost" : "drew";
  return {
    series_id: s.series_id,
    kind: s.kind,
    opponent: isA ? s.team_b : s.team_a,
    own,
    other,
    draws: s.draws,
    result,
    when: s.when,
  };
}

/** "Won 2–1", "Lost 0–3", "Drew 1–1, 1 drawn", "Playing, 1–0". */
export function resultText(s: Pick<SeriesFromTeam, "result" | "own" | "other" | "draws">): string {
  const score = `${s.own}–${s.other}${s.draws ? `, ${s.draws} drawn` : ""}`;
  switch (s.result) {
    case "won":
      return `Won ${score}`;
    case "lost":
      return `Lost ${score}`;
    case "drew":
      return `Drew ${score}`;
    case "playing":
      return `Playing, ${score}`;
  }
}

/** The glossary's word for a series kind: an unranked series between teams is a scrim. */
export function kindLabel(kind: string): string {
  switch (kind) {
    case "ranked":
      return "Ranked";
    case "unranked":
      return "Scrim";
    case "tournament":
      return "Tournament";
    default:
      return kind;
  }
}

/** The team's name as its matches give it, for a team that is not on the ladder. */
export function nameFromMatches(matches: readonly Match[], teamId: string): string | null {
  for (const m of matches) {
    if (m.bot_a.team_id === teamId) return m.bot_a.name;
    if (m.bot_b.team_id === teamId) return m.bot_b.name;
  }
  return null;
}

/**
 * One page of a team's matches as whole series. The server lists a series' games together (newest series first),
 * so only the last series on a page can run on to the next one. When there is a next page, that series is left
 * for it, and the next page starts after the last game kept here. A page that is one series keeps it.
 */
export function pageSeries(matches: readonly Match[], next: string | null): { series: SeriesSummary[]; next: string | null } {
  const series = groupSeries(matches);
  if (next === null || series.length < 2) return { series, next };
  const cut = series.at(-1)!.series_id;
  const firstCut = matches.findIndex((m) => m.series_id === cut);
  return { series: series.slice(0, -1), next: matches[firstCut - 1]!.match_id };
}

// The decisions behind the matches pages, as pure functions: which games make a page, when a series on it is
// partial, the words for kinds, states and results, and the "Newer / Older" trail in the URL.

import type { Match, MatchKind, MatchPage, MatchQuery } from "@/lib/api";
import { groupSeries, type SeriesSummary } from "@/lib/format";

/** Games asked for per page. A ranked series is 3 games, so this is about twenty series. */
export const PAGE_GAMES = 60;

/** How often a page with a queued or running game asks again, in ms. */
export const POLL_MS = 5000;

export const KINDS: readonly MatchKind[] = ["ranked", "unranked", "tournament"];

/** The glossary's word for each kind: an unranked series is a scrim. */
export function kindText(kind: string): string {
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

/**
 * A game's state in words. The API passes the job's own state through: `queued`, `leased` (a worker is
 * playing it), `done`, `dead` (it could not be run).
 */
export function gameStateText(state: string): string {
  switch (state) {
    case "queued":
      return "Queued";
    case "leased":
    case "running":
      return "Running";
    case "done":
      return "Finished";
    case "dead":
    case "failed":
      return "Failed";
    case "void":
      return "Void";
    default:
      return state;
  }
}

export function isPending(state: string): boolean {
  return state === "queued" || state === "leased" || state === "running";
}

export function isFailed(state: string): boolean {
  return state === "dead" || state === "failed" || state === "void";
}

/** Whether a list of games should be asked for again: something on it is still queued or being played. */
export function needsPolling(matches: readonly Pick<Match, "state">[]): boolean {
  return matches.some((m) => isPending(m.state));
}

/** "Quorum won", "Draw", "Unfinished", or the state while it is not done. */
export function gameResultText(m: Pick<Match, "state" | "outcome" | "bot_a" | "bot_b">): string {
  if (m.state !== "done") return gameStateText(m.state);
  if (m.outcome === "a") return `${m.bot_a.name} won`;
  if (m.outcome === "b") return `${m.bot_b.name} won`;
  if (m.outcome === "draw") return "Draw";
  return "Unfinished";
}

/** How a game ended (`summary.game.end`), in words. */
export function endText(end: string | null | undefined): string {
  switch (end) {
    case "ko":
      return "by knockout";
    case "double_ko":
      return "by double knockout";
    case "turn_limit":
      return "on the turn limit";
    case "unfinished":
      return "unfinished";
    default:
      return "";
  }
}

/** One series' result in words, from the series' own counts: "bulwark won 2–1", "Drawn 1–1, 1 draw". */
export function seriesResultText(s: {
  state: string;
  team_a: { name: string };
  team_b: { name: string };
  wins_a: number;
  wins_b: number;
  draws: number;
}): string {
  const draws = s.draws ? `, ${s.draws} draw${s.draws > 1 ? "s" : ""}` : "";
  const score = `${Math.max(s.wins_a, s.wins_b)}–${Math.min(s.wins_a, s.wins_b)}${draws}`;
  if (isFailed(s.state)) return "No result";
  if (s.state !== "done") return `${s.wins_a}–${s.wins_b}${draws} so far`;
  if (s.wins_a > s.wins_b) return `${s.team_a.name} won ${score}`;
  if (s.wins_b > s.wins_a) return `${s.team_b.name} won ${score}`;
  return `Drawn ${score}`;
}

/** A series on a page, and whether the page holds only some of its games. */
export interface ListedSeries extends SeriesSummary {
  partial: boolean;
}

/**
 * The series of one page of games. The API pages by game, newest first, and a series' games sit together, so
 * a page can end in the middle of a series. When the API says there is more, the games of the last series are
 * held back and the cursor becomes the game before them: the next page then starts with that series whole.
 * A series that still shows only some of its games (it is longer than a page, or the address was made by
 * hand) is marked `partial`, and its score counts only the games shown.
 */
export function seriesPage(page: MatchPage): { series: ListedSeries[]; next: string | null } {
  let games = page.matches;
  let next = page.next;
  if (next !== null && games.length > 0) {
    const lastSeries = games[games.length - 1]!.series_id;
    let cut = games.length;
    while (cut > 0 && games[cut - 1]!.series_id === lastSeries) cut--;
    if (cut > 0) {
      games = games.slice(0, cut);
      next = games[cut - 1]!.match_id;
    }
  }
  const series = groupSeries(games).map((s) => ({ ...s, state: listedState(s.matches), partial: !isWhole(s.matches) }));
  return { series, next };
}

/**
 * A listed series' state from its games: the first pending game's state while one is queued or running, failed
 * when no game could be run, else done. The server leaves a game that could not be run out of the result, so
 * one failed game does not fail the series.
 */
export function listedState(games: readonly Pick<Match, "state">[]): string {
  const pending = games.find((m) => isPending(m.state));
  if (pending) return pending.state;
  return games.length > 0 && games.every((m) => isFailed(m.state)) ? "dead" : "done";
}

/**
 * A series' score from its games, for the series' own team A and B (sides change from game to game). The
 * server writes the series' counts only when it closes, so while it runs they read 0–0.
 */
export function scoreFromGames(
  teamA: string,
  games: readonly Pick<Match, "state" | "outcome" | "bot_a" | "bot_b">[],
): { wins_a: number; wins_b: number; draws: number } {
  const out = { wins_a: 0, wins_b: 0, draws: 0 };
  for (const m of games) {
    if (m.state !== "done") continue;
    if (m.outcome === "draw") out.draws++;
    const winner = m.outcome === "a" ? m.bot_a.team_id : m.outcome === "b" ? m.bot_b.team_id : null;
    if (winner === null) continue;
    if (winner === teamA) out.wins_a++;
    else out.wins_b++;
  }
  return out;
}

/** Whether the server has closed a series (with a result, or void). */
export function isClosed(state: string): boolean {
  return state === "done" || state === "void";
}

/** A series' games are all here when their numbers run 0, 1, 2… without a gap. The last game cannot be told
 * missing from the games alone; `seriesPage` makes sure the newer end of a series is never cut. */
function isWhole(games: readonly Pick<Match, "index">[]): boolean {
  return games.every((m, i) => m.index === i);
}

// ---- the list's address ----

/** What `/matches` shows, as its query string holds it. */
export interface ListParams {
  team: string | null;
  kind: MatchKind | null;
  before: string | null;
  /** The cursors of the newer pages, oldest last; `FIRST` stands for the newest page. */
  trail: string[];
}

const FIRST = "~";

export function readParams(q: URLSearchParams): ListParams {
  const kind = q.get("kind");
  return {
    team: q.get("team") || null,
    kind: kind && (KINDS as readonly string[]).includes(kind) ? (kind as MatchKind) : null,
    before: q.get("before") || null,
    trail: (q.get("newer") ?? "").split(",").filter(Boolean),
  };
}

export function writeParams(p: ListParams): URLSearchParams {
  const q = new URLSearchParams();
  if (p.team) q.set("team", p.team);
  if (p.kind) q.set("kind", p.kind);
  if (p.before) q.set("before", p.before);
  if (p.trail.length > 0) q.set("newer", p.trail.join(","));
  return q;
}

/** The query to the API for these params. */
export function toQuery(p: ListParams): MatchQuery {
  return { team: p.team ?? undefined, kind: p.kind ?? undefined, before: p.before ?? undefined, limit: PAGE_GAMES };
}

/** A filter changed: back to the newest page. */
export function withFilter(p: ListParams, change: Partial<Pick<ListParams, "team" | "kind">>): ListParams {
  return { ...p, ...change, before: null, trail: [] };
}

/** The next page back in time. */
export function olderPage(p: ListParams, next: string): ListParams {
  return { ...p, before: next, trail: [...p.trail, p.before ?? FIRST] };
}

/** The page before this one, or `null` on the newest. An address without a trail goes to the newest page. */
export function newerPage(p: ListParams): ListParams | null {
  if (p.before === null) return null;
  const prev = p.trail.at(-1);
  return { ...p, before: prev === undefined || prev === FIRST ? null : prev, trail: p.trail.slice(0, -1) };
}

// ---- one game ----

/**
 * The seed exactly as the server wrote it. Seeds are 64-bit, and `JSON.parse` rounds anything past 2^53, so
 * the number in the parsed object can be wrong in its last digits. The first `"seed"` key of a match is its
 * own (keys are sorted, and `seed` comes before `summary`).
 */
export function exactSeed(json: string): string | null {
  return /"seed"\s*:\s*"?(\d+)/.exec(json)?.[1] ?? null;
}

/** The games either side of `index` in a series, for "previous" and "next". */
export function neighbours<T extends Pick<Match, "index">>(games: readonly T[], index: number): { prev: T | null; next: T | null } {
  const sorted = [...games].sort((x, y) => x.index - y.index);
  const at = sorted.findIndex((m) => m.index === index);
  if (at < 0) return { prev: null, next: null };
  return { prev: sorted[at - 1] ?? null, next: sorted[at + 1] ?? null };
}

/** Whether the signed-in team played this game, so it may watch it with its own bot's logs. */
export function playedBy(m: Pick<Match, "bot_a" | "bot_b">, teamId: string | null | undefined): boolean {
  return !!teamId && (m.bot_a.team_id === teamId || m.bot_b.team_id === teamId);
}

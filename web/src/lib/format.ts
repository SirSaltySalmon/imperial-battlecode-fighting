// Pure text helpers behind the pages: error messages, ladder labels, match results, links.

import { ApiError, type LadderRow, type Match, type MatchTeam, type Pairing, type Tournament } from "./api";

/** "45 s", "3 min", "2 h 5 min". */
export function formatDuration(seconds: number): string {
  const s = Math.max(0, Math.ceil(seconds));
  if (s < 60) return `${s} s`;
  const minutes = Math.ceil(s / 60);
  if (minutes < 60) return `${minutes} min`;
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  return m === 0 ? `${h} h` : `${h} h ${m} min`;
}

/** What to tell a person about a failed call. */
export function errorText(e: unknown): string {
  if (e instanceof ApiError) {
    if (e.status === 429) {
      const wait = e.retryAfter !== null ? `Try again in ${formatDuration(e.retryAfter)}.` : "Try again later.";
      return `${e.message.replace(/\.$/, "")}. ${wait}`;
    }
    if (e.status === 401) return `Not signed in (${e.message}).`;
    return e.message;
  }
  if (e instanceof Error) return e.message;
  return String(e);
}

/** The tier column: provisional teams show that instead of a tier. */
export function tierLabel(row: Pick<LadderRow, "tier" | "provisional">): string {
  if (row.provisional) return "Provisional";
  return row.tier ?? "—";
}

export function ratingText(row: Pick<LadderRow, "rating">): string {
  return String(Math.round(row.rating));
}

export function recordText(row: Pick<LadderRow, "wins" | "losses" | "draws">): string {
  return `${row.wins}-${row.losses}-${row.draws}`;
}

/** "2026-11-25 14:03" in local time; the input as is if it is not a date. */
export function formatTime(iso: string | null | undefined): string {
  if (!iso) return "—";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  const p = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}`;
}

export function formatBytes(n: number): string {
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KiB`;
  return `${(n / 1024 / 1024).toFixed(1)} MiB`;
}

/**
 * The replay of a match as the API serves it (same origin, so the viewer can fetch it). `view: "team"` keeps
 * the signed-in team's own memory and logs; leave it out for the public view.
 */
export function replayPath(matchId: string, view?: "team"): string {
  const base = `/v1/matches/${encodeURIComponent(matchId)}/replay`;
  return view ? `${base}?view=${view}` : base;
}

/** The embedded viewer opened on a match. */
export function viewerHref(matchId: string, view?: "team"): string {
  return viewerUrl(replayPath(matchId, view));
}

/**
 * The viewer opened on a replay URL. `live`: the spoiler-free mode organisers watch a sealed pairing in, where
 * markers appear as playback passes them and the result only at the end. `theme`: the site's, so the frame
 * matches the page around it.
 */
export function viewerUrl(replayUrl: string, opts: { live?: boolean; theme?: "dark" | "light" } = {}): string {
  return `/viewer/?replay=${encodeURIComponent(replayUrl)}${opts.live ? "&live=1" : ""}${opts.theme ? `&theme=${opts.theme}` : ""}`;
}

/** "7–4", or the state while the match is not done. */
export function scoreText(m: Pick<Match, "state" | "score">): string {
  if (m.state !== "done" || !m.score) return m.state;
  return `${m.score[0]}–${m.score[1]}`;
}

/** The result from one team's side: "won", "lost", "draw", or "" when it is not that team's match or not done. */
export function resultFor(m: Pick<Match, "state" | "outcome" | "bot_a" | "bot_b">, teamId: string): string {
  if (m.state !== "done") return "";
  const side = m.bot_a.team_id === teamId ? "a" : m.bot_b.team_id === teamId ? "b" : null;
  if (side === null) return "";
  if (m.outcome === "draw") return "draw";
  if (m.outcome === "a" || m.outcome === "b") return m.outcome === side ? "won" : "lost";
  return "";
}

/** The listed games of one series, scored from those games alone (a page of matches may hold only some). */
export interface SeriesSummary {
  series_id: string;
  kind: string;
  /** The sides of its first listed game; later games may swap them. */
  team_a: MatchTeam;
  team_b: MatchTeam;
  wins_a: number;
  wins_b: number;
  draws: number;
  /**
   * "running" while a listed game is being played, else "queued" while one waits, else "dead" when none could
   * be run, else "done". One game that could not be run does not fail the series: the server leaves it out of
   * the result.
   */
  state: string;
  /** When its latest game finished (or was created, if none has). */
  when: string;
  /** By index. */
  matches: Match[];
}

/** Matches grouped by series, in the order each series first appears. */
export function groupSeries(matches: readonly Match[]): SeriesSummary[] {
  const byId = new Map<string, Match[]>();
  for (const m of matches) {
    const games = byId.get(m.series_id);
    if (games) games.push(m);
    else byId.set(m.series_id, [m]);
  }
  return [...byId.values()].map(summarise);
}

function summarise(games: Match[]): SeriesSummary {
  const sorted = [...games].sort((x, y) => x.index - y.index);
  const first = sorted[0]!;
  let wins_a = 0;
  let wins_b = 0;
  let draws = 0;
  for (const m of sorted) {
    if (m.state !== "done") continue;
    const winner = m.outcome === "a" ? m.bot_a.team_id : m.outcome === "b" ? m.bot_b.team_id : null;
    if (m.outcome === "draw") draws++;
    else if (winner === first.bot_a.team_id) wins_a++;
    else if (winner === first.bot_b.team_id) wins_b++;
  }
  const has = (...states: string[]) => sorted.some((m) => states.includes(m.state));
  const state = has("leased", "running") ? "running" : has("queued") ? "queued" : sorted.every((m) => m.state === "dead") ? "dead" : "done";
  const when = sorted.map((m) => m.finished_at ?? m.created_at).reduce((x, y) => (y > x ? y : x));
  return {
    series_id: first.series_id,
    kind: first.kind,
    team_a: first.bot_a,
    team_b: first.bot_b,
    wins_a,
    wins_b,
    draws,
    state,
    when,
    matches: sorted,
  };
}

/** "2–1", "1–1, 1 draw", with the state appended while the series is not done. */
export function seriesScoreText(s: SeriesSummary): string {
  const draws = s.draws ? `, ${s.draws} draw${s.draws > 1 ? "s" : ""}` : "";
  const score = `${s.wins_a}–${s.wins_b}${draws}`;
  return s.state === "done" ? score : `${score} (${s.state})`;
}

/** "won", "lost", "draw" from one team's side; "" when it is not that team's series or not done. */
export function seriesResultFor(s: SeriesSummary, teamId: string): string {
  if (s.state !== "done") return "";
  const [own, other] =
    s.team_a.team_id === teamId ? [s.wins_a, s.wins_b] : s.team_b.team_id === teamId ? [s.wins_b, s.wins_a] : [];
  if (own === undefined || other === undefined) return "";
  return own > other ? "won" : own < other ? "lost" : "draw";
}

/** A pairing side's display name: the team's name, else "To be decided" while the seat waits on an earlier
 * pairing, else "Bye". */
export function pairingSide(p: Pick<Pairing, "a_name" | "b_name" | "state">, side: "a" | "b"): string {
  const name = side === "a" ? p.a_name : p.b_name;
  return name ?? (p.state === "waiting" ? "To be decided" : "Bye");
}

/** What a pairing's state means, in words a spectator reads on the bracket. */
export function pairingStateText(state: Pairing["state"]): string {
  switch (state) {
    case "empty":
      return "Not needed";
    case "bye":
      return "Bye";
    case "waiting":
      return "Waiting";
    case "running":
      return "Playing";
    case "ready":
      return "Up next";
    case "sealed":
      return "Sealed";
    case "done":
      return "Final";
  }
}

/** "The final", "The last 2 rounds", or "" when no round is held. */
export function liveRoundsText(liveRounds: number): string {
  if (liveRounds <= 0) return "";
  return liveRounds === 1 ? "The final" : `The last ${liveRounds} rounds`;
}

/** "games 2–1", "score 25–24", "higher seed (...)": how the winner of a pairing was decided. */
export function decidedText(p: Pick<Pairing, "decided_by" | "games_won" | "score">): string {
  switch (p.decided_by) {
    case "games":
      return p.games_won ? `games ${p.games_won[0]}–${p.games_won[1]}` : "games";
    case "score":
      return p.score ? `score ${p.score[0]}–${p.score[1]}` : "score";
    case "seed":
      return "higher seed (level on games and score)";
    default:
      return "";
  }
}

/** The organisers review every pairing a seed decided. */
export function isFlagged(p: Pick<Pairing, "decided_by">): boolean {
  return p.decided_by === "seed";
}

/** Columns for a table of objects whose shape is not fixed: every key, in first-seen order. */
export function objectColumns(rows: readonly Record<string, unknown>[]): string[] {
  const seen = new Set<string>();
  for (const row of rows) for (const k of Object.keys(row)) seen.add(k);
  return [...seen];
}

/** One cell of such a table. */
export function cellText(v: unknown): string {
  if (v === null || v === undefined) return "—";
  if (typeof v === "string") return v;
  if (typeof v === "number" || typeof v === "boolean") return String(v);
  return JSON.stringify(v);
}

/** Odd and non-empty: a tournament pairing must not end level on maps. */
export function checkTournamentMaps(maps: readonly string[]): string | null {
  if (maps.length === 0) return "Pick at least one map.";
  if (maps.length % 2 === 0) return "Use an odd number of maps, so a pairing cannot end level on maps.";
  return null;
}

/** A whole, odd number of at least one, where games are played without maps. */
export function checkTournamentGames(games: number): string | null {
  if (!Number.isInteger(games) || games < 1) return "Give a whole number of games, at least one.";
  if (games % 2 === 0) return "Use an odd number of games, so a pairing cannot end level on games.";
  return null;
}

/** ["Single elimination", "3 games per pairing", "maps: a, b, c"]; no maps part when there are none. */
export function tournamentFacts(t: Pick<Tournament, "format" | "games" | "maps">): string[] {
  const parts = [`${t.format === "single" ? "Single" : "Double"} elimination`, `${t.games} game${t.games === 1 ? "" : "s"} per pairing`];
  if (t.maps.length > 0) parts.push(`maps: ${t.maps.join(", ")}`);
  return parts;
}

/** "3 min ago", "2 h ago", "yesterday", then the date: for lists where the exact minute does not matter. */
export function formatAgo(iso: string | null | undefined, now = Date.now()): string {
  if (!iso) return "—";
  const at = Date.parse(iso);
  if (Number.isNaN(at)) return iso;
  const s = Math.round((now - at) / 1000);
  if (s < 0) return formatTime(iso);
  if (s < 45) return "just now";
  if (s < 3600) return `${Math.max(1, Math.round(s / 60))} min ago`;
  if (s < 86400) return `${Math.round(s / 3600)} h ago`;
  if (s < 172800) return "yesterday";
  if (s < 7 * 86400) return `${Math.round(s / 86400)} days ago`;
  return formatTime(iso).slice(0, 10);
}

/** The first eight characters of an id or hash, for a table cell; the full value goes in a title or a copy
 * button. */
export function shortId(id: string, n = 8): string {
  return id.length <= n ? id : id.slice(0, n);
}

/** A link target from the server, if it is http(s) or same-origin; `null` for anything else (`javascript:`). */
export function safeUrl(url: string): string | null {
  if (url.startsWith("/") && !url.startsWith("//")) return url;
  return /^https?:\/\//i.test(url) ? url : null;
}

/** "a, b ,, c" -> ["a", "b", "c"] */
export function splitList(s: string): string[] {
  return s
    .split(/[,\s]+/)
    .map((x) => x.trim())
    .filter(Boolean);
}

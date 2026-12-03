// What the scrims page decides, without React: which teams can be picked, the limits of a request, what a
// refused request means, and how a series is going.

import { ApiError, type LadderRow, type ServerConfig } from "@/lib/api";
import { errorText, type SeriesSummary } from "@/lib/format";

/** `games` of a scrim runs 1 to this (`IBC_MAX_SCRIM_GAMES`, 5 unless `GET config` says otherwise). */
export function maxGames(config: ServerConfig | undefined): number {
  const v = (config as Record<string, unknown> | undefined)?.max_scrim_games;
  return typeof v === "number" && v >= 1 ? Math.floor(v) : 5;
}

/** The daily game quota, when `GET config` carries it. */
export function dailyQuota(config: ServerConfig | undefined): number | null {
  const v = (config as Record<string, unknown> | undefined)?.unranked_daily_games;
  return typeof v === "number" && v > 0 ? v : null;
}

/** Ladder teams other than your own whose name contains the query; names that start with it first. */
export function filterTeams(rows: readonly LadderRow[], query: string, ownTeamId: string | null, limit = 8): LadderRow[] {
  const q = query.trim().toLowerCase();
  const others = rows.filter((r) => r.team_id !== ownTeamId);
  if (q === "") return others.slice(0, limit);
  const hits = others.filter((r) => r.team_name.toLowerCase().includes(q));
  const starts = hits.filter((r) => r.team_name.toLowerCase().startsWith(q));
  const rest = hits.filter((r) => !r.team_name.toLowerCase().startsWith(q));
  return [...starts, ...rest].slice(0, limit);
}

/** The team whose name is exactly the text typed (any case), so typing a whole name picks it. */
export function exactTeam(rows: readonly LadderRow[], text: string, ownTeamId: string | null): LadderRow | null {
  const t = text.trim().toLowerCase();
  return rows.find((r) => r.team_id !== ownTeamId && r.team_name.toLowerCase() === t) ?? null;
}

export interface Refusal {
  title: string;
  detail: string;
  /** Where the fix is, when it is on another page. */
  link?: { to: string; label: string };
}

/** What a refused scrim request means. `ownCanPlay`: the request named one of the team's versions, or the team
 * has a live one; it tells which side a `no_live_submission` is about. */
export function refusal(e: unknown, opponentName: string, ownCanPlay: boolean): Refusal {
  const code = e instanceof ApiError ? e.code : "";
  const status = e instanceof ApiError ? e.status : 0;
  const detail = errorText(e);
  if (code === "quota_exceeded") return { title: "Daily scrim quota used up", detail };
  if (status === 429) return { title: "Too many requests", detail };
  if (code === "no_live_submission" && !ownCanPlay)
    return { title: "Your team has no live version", detail, link: { to: "/submissions", label: "Make a version live" } };
  if (code === "no_live_submission") return { title: `${opponentName || "The opponent"} has no live version`, detail: `${detail}. Pick another team.` };
  if (code === "not_validated") return { title: "That version cannot play", detail };
  if (status === 404) return { title: "Not found", detail };
  return { title: "The scrim was not created", detail };
}

const PLAYING = ["leased", "running"];

/** The state of a series as a whole: playing while any game plays, queued while any waits, and only then the
 * state its games ended in (`groupSeries` takes the first unfinished game's, so a failed first game would hide
 * the queued ones after it). */
export function seriesState(s: Pick<SeriesSummary, "state" | "matches">): string {
  if (s.matches.some((m) => PLAYING.includes(m.state))) return "running";
  if (s.matches.some((m) => m.state === "queued")) return "queued";
  return s.state;
}

/** A series still has games to play. */
export function isActive(s: Pick<SeriesSummary, "state" | "matches">): boolean {
  const state = seriesState(s);
  return state === "queued" || state === "running";
}

export function stateWord(state: string): { word: string; tone: "neutral" | "accent" | "ok" | "bad" } {
  switch (state) {
    case "queued":
      return { word: "Queued", tone: "neutral" };
    case "leased":
    case "running":
      return { word: "Playing", tone: "accent" };
    case "done":
      return { word: "Done", tone: "ok" };
    case "dead":
      return { word: "Failed", tone: "bad" };
    default:
      return { word: state, tone: "neutral" };
  }
}

/** "Won", "Lost", "Drawn" from one team's side; "" while it plays or when the team did not play. */
export function resultWord(s: SeriesSummary, teamId: string): string {
  if (s.state !== "done") return "";
  const [own, other] = s.team_a.team_id === teamId ? [s.wins_a, s.wins_b] : s.team_b.team_id === teamId ? [s.wins_b, s.wins_a] : [];
  if (own === undefined || other === undefined) return "";
  return own > other ? "Won" : own < other ? "Lost" : "Drawn";
}

/** The other team of a series, seen from `teamId`. */
export function opponentOf(s: SeriesSummary, teamId: string) {
  return s.team_a.team_id === teamId ? s.team_b : s.team_a;
}

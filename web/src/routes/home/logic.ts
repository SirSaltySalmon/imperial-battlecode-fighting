// The decisions behind the overview, as pure functions: what needs doing, where a team stands, which
// tournament to show, and the quick start's commands.

import type { LadderRow, Language, TeamInfo, TournamentList, TournamentSummary } from "@/lib/api";
import { formatDuration, type SeriesSummary } from "@/lib/format";

export type { Language } from "@/lib/api";

export const LANGUAGES: { id: Language; label: string }[] = [
  { id: "rust", label: "Rust" },
  { id: "cpp", label: "C++" },
  { id: "python", label: "Python" },
];

/** `?lang=` as a language; Rust for anything else. */
export function parseLanguage(v: string | null): Language {
  return v === "cpp" || v === "python" ? v : "rust";
}

/** The template repository participants start from: its `setup.sh` downloads `ibc` from its release. */
export const TEMPLATE_URL = "https://github.com/SirSaltySalmon/ibc-fighting-template";

const STARTERS: Record<Language, string> = { rust: "rust-starter", cpp: "cpp-starter", python: "py-starter" };

/** The starter bot of a language, as the template names it. The three are the same bot. */
export function starterBot(lang: Language): string {
  return `bots/${STARTERS[lang]}`;
}

/**
 * Getting the template and running its setup for one language: `ibc` on PATH, and the language's compiler
 * (none for Python). The language ids are the names `setup.sh` takes.
 */
export function setupCommand(lang: Language): string {
  return `git clone ${TEMPLATE_URL}\ncd ibc-fighting-template\n./setup.sh ${lang}        # Windows without bash: setup.cmd ${lang}`;
}

/** The server part of `ibc login`, from the address the site is served on. */
export function loginCommand(origin: string): string {
  return `ibc login --server ${origin}`;
}

/** A thing the team must deal with, most urgent first. */
export type Attention =
  | { kind: "no-live" }
  | { kind: "invalid"; reason: string | null; graceUntil: string | null; expired: boolean }
  | { kind: "paused"; until: string; tournament: TournamentSummary | null };

/** What needs action, from the team's live version and the tournaments list. Either may still be loading. */
export function attention(team: TeamInfo | undefined, tournaments: TournamentList | undefined, now = Date.now()): Attention[] {
  const out: Attention[] = [];
  if (team) {
    if (team.live_submission === null) out.push({ kind: "no-live" });
    else if (team.live_status !== null && team.live_status !== "ok") {
      // The server decides: `grace` while the version keeps its place, `invalid` once the team is left out.
      const expired = team.live_status !== "grace";
      out.push({ kind: "invalid", reason: team.invalid_reason ?? team.live_status, graceUntil: team.grace_until, expired });
    }
  }
  const until = tournaments?.ranked_paused_until ?? null;
  if (until !== null && Date.parse(until) > now) {
    const t = currentTournament(tournaments);
    out.push({ kind: "paused", until, tournament: t && t.status !== "draft" ? t : null });
  }
  return out;
}

/** "in 3 h 20 min", "in 45 s", "in 28 days"; "now" once it has passed. */
export function untilText(iso: string, now = Date.now()): string {
  const s = (Date.parse(iso) - now) / 1000;
  if (Number.isNaN(s)) return iso;
  if (s <= 0) return "now";
  // Rounded down, so the wait is never overstated.
  const days = Math.floor(s / 86400);
  return days >= 2 ? `in ${days} days` : `in ${formatDuration(s)}`;
}

/** The team's row and the rows just above and below it (`around` each way), in ladder order. */
export function standing(ladder: readonly LadderRow[], teamId: string, around = 2): { row: LadderRow | null; nearby: LadderRow[] } {
  const i = ladder.findIndex((r) => r.team_id === teamId);
  if (i < 0) return { row: null, nearby: [] };
  const from = Math.max(0, Math.min(i - around, ladder.length - (2 * around + 1)));
  return { row: ladder[i]!, nearby: ladder.slice(from, from + 2 * around + 1) };
}

/** The tournament worth showing on the overview: the running one, else the one locked and about to start,
 * else the newest draft. Finished ones are history and live on the tournaments page. */
export function currentTournament(list: TournamentList | undefined): TournamentSummary | null {
  if (!list) return null;
  for (const status of ["running", "locked", "draft"] as const) {
    const found = list.tournaments.filter((t) => t.status === status).sort((a, b) => b.created_at.localeCompare(a.created_at))[0];
    if (found) return found;
  }
  return null;
}

/** "Won 2–1", "Lost 0–2", "Drew 1–1", from one team's side; the series state while it is not done. */
export function seriesResultText(s: SeriesSummary, teamId: string): { word: string; score: string; decided: boolean } {
  const ownA = s.team_a.team_id === teamId;
  const [own, other] = ownA ? [s.wins_a, s.wins_b] : [s.wins_b, s.wins_a];
  const draws = s.draws ? `, ${s.draws} drawn` : "";
  const score = `${own}–${other}${draws}`;
  if (s.state !== "done") return { word: stateWord(s.state), score, decided: false };
  return { word: own > other ? "Won" : own < other ? "Lost" : "Drew", score, decided: true };
}

/** A game's state while it is not done, as a word. */
export function stateWord(state: string): string {
  switch (state) {
    case "queued":
      return "Queued";
    case "leased":
    case "running":
      return "Playing";
    case "failed":
    case "dead":
      return "Failed";
    default:
      return state.charAt(0).toUpperCase() + state.slice(1);
  }
}

/** "Ranked", "Scrim", "Tournament" for a series kind. */
export function kindLabel(kind: string): string {
  if (kind === "ranked") return "Ranked";
  if (kind === "unranked") return "Scrim";
  if (kind === "tournament") return "Tournament";
  return kind;
}

/** "The top 8 of the ladder", "All teams with a live version", "6 invited teams". */
export function fieldText(t: Pick<TournamentSummary, "field">): string {
  switch (t.field.kind) {
    case "all":
      return "Every team with a valid live version";
    case "top":
      return `The top ${t.field.n} of the ladder`;
    case "list":
      return `${t.field.team_ids.length} invited teams`;
  }
}

/** "70 % of 30 games", a draw counting half; null before the first game. */
export function winRateText(row: Pick<LadderRow, "wins" | "draws" | "games">): string | null {
  if (row.games <= 0) return null;
  const pct = Math.round(((row.wins + row.draws / 2) / row.games) * 100);
  return `${pct} % of ${row.games} game${row.games === 1 ? "" : "s"}`;
}

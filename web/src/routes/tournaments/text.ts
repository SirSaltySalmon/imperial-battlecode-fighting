// The words of the tournament pages, and the order of the list: pure, tested in test/tournaments/text.test.ts.

import type { Pairing, Tournament, TournamentField, TournamentStatus, TournamentSummary } from "@/lib/api";
import { formatTime } from "@/lib/format";
import type { Tone } from "@/ui";

export function statusText(s: TournamentStatus): string {
  return { draft: "Draft", locked: "Locked", running: "Running", finished: "Finished" }[s];
}

export function statusTone(s: TournamentStatus): Tone {
  return s === "running" ? "ok" : "neutral";
}

export function formatText(f: TournamentSummary["format"]): string {
  return f === "single" ? "Single elimination" : "Double elimination";
}

/** "Best of 3"; one game is not a "best of". */
export function bestOfText(games: number): string {
  return games === 1 ? "One game" : `Best of ${games}`;
}

export function fieldText(f: TournamentField): string {
  switch (f.kind) {
    case "all":
      return "Every team with a valid live version";
    case "top":
      return `The top ${f.n} of the ladder`;
    case "list":
      return `${f.team_ids.length} chosen team${f.team_ids.length === 1 ? "" : "s"}`;
  }
}

export type ListGroup = "running" | "upcoming" | "finished";

export const GROUP_TITLES: Record<ListGroup, string> = { running: "Running", upcoming: "Upcoming", finished: "Finished" };

export function groupOf(s: TournamentStatus): ListGroup {
  return s === "running" ? "running" : s === "finished" ? "finished" : "upcoming";
}

const desc = (x: string | null, y: string | null) => (y ?? "").localeCompare(x ?? "");

/** Running first, then upcoming (locked before drafts), then finished, the latest first in each. */
export function groupTournaments(list: readonly TournamentSummary[]): { group: ListGroup; items: TournamentSummary[] }[] {
  const order: ListGroup[] = ["running", "upcoming", "finished"];
  return order
    .map((group) => {
      const items = list.filter((t) => groupOf(t.status) === group);
      items.sort((a, b) => {
        if (group === "upcoming" && a.status !== b.status) return a.status === "locked" ? -1 : 1;
        if (group === "running") return desc(a.started_at, b.started_at);
        if (group === "finished") return desc(a.finished_at, b.finished_at);
        return desc(a.locked_at ?? a.created_at, b.locked_at ?? b.created_at);
      });
      return { group, items };
    })
    .filter((g) => g.items.length > 0);
}

/** The moment that matters for a tournament in a list, and its label. */
export function whenOf(t: TournamentSummary): { label: string; at: string | null } {
  switch (t.status) {
    case "draft":
      return { label: "Created", at: t.created_at };
    case "locked":
      return { label: "Locked", at: t.locked_at };
    case "running":
      return { label: "Started", at: t.started_at };
    case "finished":
      return { label: "Finished", at: t.finished_at };
  }
}

/** A pairing anyone will play: not a bye, not one that is not needed. */
const counts = (p: Pairing) => p.state !== "bye" && p.state !== "empty";

/** How far a running tournament is: the rounds being played now, and pairings whose result is public. */
export function progressOf(t: Pick<Tournament, "rounds">): { current: string[]; done: number; total: number } {
  let done = 0;
  let total = 0;
  const current: string[] = [];
  for (const r of t.rounds) {
    const ps = r.pairings.filter(counts);
    total += ps.length;
    done += ps.filter((p) => p.state === "done").length;
    if (ps.some((p) => p.state === "running" || p.state === "ready" || p.state === "sealed")) current.push(r.name);
  }
  return { current, done, total };
}

/** "Semi-finals · 4 of 7 pairings decided". */
export function progressText(t: Pick<Tournament, "rounds">): string {
  const { current, done, total } = progressOf(t);
  const count = `${done} of ${total} pairings decided`;
  return current.length ? `${current.join(", ")} · ${count}` : count;
}

/** Games won as the bracket prints them: a drawn game is half to each side. */
export function gamesText(n: number): string {
  return Number.isInteger(n) ? String(n) : n.toFixed(1);
}

/** The champion's name, from the entrants. */
export function championName(t: Pick<Tournament, "winner" | "entrants">): string | null {
  if (!t.winner) return null;
  return t.entrants.find((e) => e.team_id === t.winner)?.name ?? null;
}

/** Until when ranked play is paused: "04:00" today, the date and time on another day. */
export function untilText(iso: string, now = new Date()): string {
  const at = formatTime(iso);
  return at.slice(0, 10) === formatTime(now.toISOString()).slice(0, 10) ? at.slice(11) : at;
}

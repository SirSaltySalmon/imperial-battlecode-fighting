// The watch page's bookkeeping, kept pure: which games of a sealed series have finished playing on screen,
// the score those games alone add up to (by team, since sides swap between games), the viewer's messages, and
// the copy of the show's progress that survives a reload.

import type { Match } from "@/lib/api";

/** Points per team id over the games whose playback has ended: a win is 1, a draw a half each. Games that
 * have not ended on screen count for nothing, whatever their result. */
export function scoreByTeam(games: readonly Pick<Match, "match_id" | "outcome" | "bot_a" | "bot_b">[], ended: ReadonlySet<string>): Map<string, number> {
  const score = new Map<string, number>();
  const add = (team: string, n: number) => score.set(team, (score.get(team) ?? 0) + n);
  for (const g of games) {
    if (!ended.has(g.match_id)) continue;
    if (g.outcome === "a") add(g.bot_a.team_id, 1);
    else if (g.outcome === "b") add(g.bot_b.team_id, 1);
    else if (g.outcome === "draw") {
      add(g.bot_a.team_id, 0.5);
      add(g.bot_b.team_id, 0.5);
    }
  }
  return score;
}

// ---- the viewer's messages ----

export type ViewerMessageType = "ready" | "ended" | "error";

export interface ViewerMessage {
  type: ViewerMessageType;
  replay: string;
  message?: string;
}

/** The parts of a `MessageEvent` the check reads. */
export interface MessageLike {
  origin: string;
  source: unknown;
  data: unknown;
}

/**
 * The viewer's message about the replay this page framed, or `null` for anything else: another origin,
 * another window, another sender on the same window, or another replay (a game the page has moved on from).
 */
export function acceptViewerMessage(e: MessageLike, expect: { origin: string; source: unknown; replay: string }): ViewerMessage | null {
  if (e.origin !== expect.origin || e.source === null || e.source !== expect.source) return null;
  const d = e.data;
  if (!d || typeof d !== "object") return null;
  const m = d as Record<string, unknown>;
  if (m.source !== "ibc-viewer" || m.replay !== expect.replay) return null;
  if (m.type !== "ready" && m.type !== "ended" && m.type !== "error") return null;
  return { type: m.type, replay: m.replay, message: typeof m.message === "string" ? m.message : undefined };
}

// ---- the show's progress ----

export interface ShowState {
  /** 0-based index into the series' games, in game order. */
  game: number;
  /** Match ids whose playback has ended on this screen. */
  ended: string[];
}

export const EMPTY_SHOW: ShowState = { game: 0, ended: [] };

const showKey = (seriesId: string) => `ibc-watch:${seriesId}`;

/** Read back a show from `storage`, kept to the games of this series; an empty show if there is none. */
export function loadShow(storage: Pick<Storage, "getItem"> | null, seriesId: string, games: readonly Pick<Match, "match_id">[]): ShowState {
  try {
    const raw = storage?.getItem(showKey(seriesId));
    if (!raw) return EMPTY_SHOW;
    const v: unknown = JSON.parse(raw);
    if (!v || typeof v !== "object") return EMPTY_SHOW;
    const s = v as Record<string, unknown>;
    const ids = new Set(games.map((g) => g.match_id));
    const ended = Array.isArray(s.ended) ? s.ended.filter((x): x is string => typeof x === "string" && ids.has(x)) : [];
    const game = typeof s.game === "number" && Number.isInteger(s.game) ? Math.min(Math.max(s.game, 0), Math.max(games.length - 1, 0)) : 0;
    return { game, ended };
  } catch {
    return EMPTY_SHOW;
  }
}

export function saveShow(storage: Pick<Storage, "setItem"> | null, seriesId: string, show: ShowState): void {
  try {
    storage?.setItem(showKey(seriesId), JSON.stringify(show));
  } catch {
    // Storage may be full or blocked; the show goes on, it just does not survive a reload.
  }
}

/** Whether this screen has begun showing the series (a reload mid-show, or after its reveal). */
export function hasShow(storage: Pick<Storage, "getItem"> | null, seriesId: string): boolean {
  try {
    return Boolean(storage?.getItem(showKey(seriesId)));
  } catch {
    return false;
  }
}

/** `sessionStorage`, or `null` where reading it throws. */
export function sessionStore(): Storage | null {
  try {
    return window.sessionStorage;
  } catch {
    return null;
  }
}

const AUTO_REVEAL_KEY = "ibc-watch-auto-reveal";

/** "Reveal when playback ends": on unless this browser turned it off. */
export function loadAutoReveal(): boolean {
  try {
    return window.localStorage.getItem(AUTO_REVEAL_KEY) !== "off";
  } catch {
    return true;
  }
}

export function saveAutoReveal(on: boolean): void {
  try {
    window.localStorage.setItem(AUTO_REVEAL_KEY, on ? "on" : "off");
  } catch {
    // Remembered for this page only.
  }
}

// What the organisers' tournament pages decide, as pure functions: what live rounds mean, what to do next,
// the order held pairings are played in, what each pairing's one action is, and what a refused call means.

import { ApiError, type Pairing, type Round, type Tournament, type TournamentField, type TournamentSummary } from "@/lib/api";
import { errorText } from "@/lib/format";

type Format = TournamentSummary["format"];

// ---- live rounds ----

export interface LiveRoundsPreset {
  value: number;
  label: string;
}

const AUTOMATIC: LiveRoundsPreset = { value: 0, label: "Play everything automatically" };

/** The choices a person is offered, named after the rounds of the format they hold. */
export function liveRoundPresets(format: Format): readonly LiveRoundsPreset[] {
  if (format === "double") {
    return [
      AUTOMATIC,
      { value: 1, label: "Hold the grand final" },
      { value: 2, label: "Hold from the losers final" },
      { value: 3, label: "Hold the top 4" },
    ];
  }
  return [
    AUTOMATIC,
    { value: 1, label: "Hold the final" },
    { value: 2, label: "Hold from the semi-finals" },
    { value: 3, label: "Hold from the quarter-finals" },
  ];
}

export const MAX_LIVE_ROUNDS = 64;

/** The preset's label, or "Hold the last 5 rounds" for a number no preset names. */
export function liveRoundsLabel(format: Format, n: number): string {
  return liveRoundPresets(format).find((p) => p.value === n)?.label ?? `Hold the last ${n} rounds`;
}

/** Rounds of a single-elimination bracket of `teams` (padded to a power of two). */
export function singleRounds(teams: number): number {
  let rounds = 0;
  while (2 ** rounds < teams) rounds++;
  return rounds;
}

/**
 * One sentence on what `n` live rounds hold in this format (`from_end < n` is held). `teams`, when known,
 * says when every round would be held.
 */
export function liveRoundsMeaning(format: Format, n: number, teams?: number): string {
  if (n <= 0) return "Every pairing plays as soon as both its teams are known, and its result is public at once.";
  if (format === "single" && teams !== undefined && teams >= 2 && n >= singleRounds(teams)) {
    return "Every round is held: you queue and reveal each pairing yourself.";
  }
  if (format === "single" && n === 1) return "The final waits for you to queue it, and is revealed when you choose.";
  const held = format === "single" ? singleHeld(n) : doubleHeld(n);
  return `${held} wait for you to queue them, and are revealed when you choose.`;
}

function singleHeld(n: number): string {
  if (n === 2) return "The semi-finals and the final";
  if (n === 3) return "The quarter-finals, semi-finals and final";
  return `The last ${n} rounds, from the round of ${2 ** n},`;
}

function doubleHeld(n: number): string {
  if (n === 1) return "The grand final and its reset";
  if (n === 2) return "The losers final and the grand finals";
  return `The pairings among the last ${2 * (n - 1)} teams`;
}

// ---- the field ----

export function fieldText(field: TournamentField, entrants?: number): string {
  switch (field.kind) {
    case "all":
      return entrants ? `Every team with a valid live version (${entrants})` : "Every team with a valid live version";
    case "top":
      return `The top ${field.n} of the ladder`;
    case "list":
      return `${field.team_ids.length} chosen teams`;
  }
}

// ---- the next step ----

export type Step = "draft" | "locked" | "running" | "finished";
export const STEPS: readonly { step: Step; label: string }[] = [
  { step: "draft", label: "Draft" },
  { step: "locked", label: "Entrants locked" },
  { step: "running", label: "Running" },
  { step: "finished", label: "Finished" },
];

/** Ranked play is still paused by a tournament (the server's time has not passed). */
export function rankedPaused(until: string | null, now = Date.now()): boolean {
  if (!until) return false;
  const t = Date.parse(until);
  return !Number.isNaN(t) && t > now;
}

/** The one next step, in a few words, for the list of tournaments. */
export function nextStepText(t: TournamentSummary, rankedPausedUntil: string | null, now = Date.now()): string {
  switch (t.status) {
    case "draft":
      return "Lock entrants";
    case "locked":
      return "Start";
    case "running":
      return t.live_rounds > 0 ? "Run the live rounds" : "Plays by itself";
    case "finished":
      return rankedPaused(rankedPausedUntil, now) ? "Resume ranked play" : "Nothing left to do";
  }
}

// ---- pairings ----

/** "Semi-final 2", "Final", "Winners round 1, pairing 2". */
export function pairingLabel(round: Pick<Round, "name" | "pairings">, position: number): string {
  if (round.pairings.length <= 1) return round.name;
  if (/finals$/i.test(round.name)) return `${round.name.slice(0, -1)} ${position + 1}`;
  return `${round.name}, pairing ${position + 1}`;
}

export interface PlacedPairing {
  pairing: Pairing;
  round: Round;
  /** "Semi-final 1" */
  label: string;
  /** Where a seat waits on an earlier round: its name, for "waiting for the semi-finals". */
  waitingFor: string | null;
}

/** Every pairing with its round and label, in bracket order. */
export function placePairings(t: Pick<Tournament, "rounds">): PlacedPairing[] {
  const out: PlacedPairing[] = [];
  t.rounds.forEach((round, r) => {
    round.pairings.forEach((pairing, i) => {
      out.push({ pairing, round, label: pairingLabel(round, i), waitingFor: waitingFor(t.rounds, r, pairing) });
    });
  });
  return out;
}

/** The round a pairing's unknown seat comes from: the latest earlier round, at most one step further from the
 * end, that is not all revealed. */
function waitingFor(rounds: readonly Round[], index: number, p: Pairing): string | null {
  if (p.state !== "waiting" && p.state !== "empty") return null;
  const from = rounds[index]!.from_end;
  for (let r = index - 1; r >= 0; r--) {
    const round = rounds[r]!;
    if (round.from_end > from + 1 || round.from_end < from) continue;
    if (round.pairings.some((q) => q.state !== "done" && q.state !== "bye" && q.state !== "empty")) return round.name;
  }
  return null;
}

/** Held pairings in the order they can be played: furthest from the end first, then bracket order. */
export function heldInPlayOrder(t: Pick<Tournament, "rounds">): PlacedPairing[] {
  return placePairings(t)
    .map((p, order) => ({ p, order }))
    .filter(({ p }) => p.pairing.held)
    .sort((x, y) => y.p.round.from_end - x.p.round.from_end || x.order - y.order)
    .map(({ p }) => p);
}

/** What an organiser can do with a held pairing now. */
export type PairingAction = "queue" | "playing" | "watch" | "result" | "none";

export function pairingAction(p: Pick<Pairing, "state" | "decided">): PairingAction {
  switch (p.state) {
    case "ready":
      return "queue";
    case "sealed":
      return p.decided ? "watch" : "playing";
    case "done":
      return "result";
    default:
      return "none";
  }
}

export interface RoundProgress {
  name: string;
  total: number;
  decided: number;
  playing: number;
}

/** How far the rounds that play by themselves have got. Byes and unneeded pairings count as decided. */
export function automaticProgress(t: Pick<Tournament, "rounds">): RoundProgress[] {
  return t.rounds
    .filter((r) => r.pairings.some((p) => !p.held))
    .map((r) => {
      const own = r.pairings.filter((p) => !p.held);
      return {
        name: r.name,
        total: own.length,
        decided: own.filter((p) => p.state === "done" || p.state === "bye" || p.state === "empty").length,
        playing: own.filter((p) => p.state === "running").length,
      };
    });
}

/** The next held pairing to queue, other than `exceptIdx`. */
export function nextReady(t: Pick<Tournament, "rounds">, exceptIdx?: number): PlacedPairing | null {
  return heldInPlayOrder(t).find((p) => p.pairing.state === "ready" && p.pairing.idx !== exceptIdx) ?? null;
}

export function findPairing(t: Pick<Tournament, "rounds">, idx: number): PlacedPairing | null {
  return placePairings(t).find((p) => p.pairing.idx === idx) ?? null;
}

/** "1.5" for a half, "2" for a whole. */
export function points(n: number): string {
  return Number.isInteger(n) ? String(n) : n.toFixed(1);
}

/** Games won, the winner's first, as "X won 2–1" reads: "" without a result. */
export function wonText(p: Pick<Pairing, "a" | "winner" | "games_won">): string {
  if (!p.games_won) return "";
  const [a, b] = p.games_won;
  const [w, l] = p.winner !== null && p.winner !== p.a ? [b, a] : [a, b];
  return `${points(w)}–${points(l)}`;
}

// ---- refusals ----

const SENTENCES: Record<string, string> = {
  wrong_status: "The tournament has moved on since this page loaded. The page now shows where it is.",
  not_held: "This pairing is not in a live round: it plays and is revealed by itself.",
  already_queued: "This pairing is already queued, perhaps by another organiser.",
  not_ready: "Both teams of this pairing are not known yet. Reveal the pairings that feed it first.",
  no_patch: "The server has no patch to play on. Set one in the console, then queue again.",
  not_decided: "Its games are not finished yet. Reveal it once they are.",
  not_enough_entrants: "Fewer than two teams in the field have a valid live version, so there is nothing to lock.",
  not_found: "There is no such pairing in this tournament.",
};

/** A refused organiser call in one sentence, with the server's own words after it. */
export function refusalText(e: unknown): string {
  if (e instanceof ApiError && SENTENCES[e.code]) return `${SENTENCES[e.code]} (${e.message})`;
  return errorText(e);
}

/** Another organiser revealed it first: the outcome wanted. */
export function isAlreadyRevealed(e: unknown): boolean {
  return e instanceof ApiError && e.status === 409 && e.code === "already_revealed";
}

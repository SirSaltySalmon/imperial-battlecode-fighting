// Where every pairing of a bracket goes, and the lines between them: rounds in, positioned boxes and connector
// paths out. Pure, so its geometry is tested without a browser (test/tournaments/layout.test.ts).
//
// Each stage (winners, losers, final) is laid out on its own. Inside a stage a round sits one column right of
// the round before it. A round with half the pairings of the one before is fed two to one (pairing j by 2j and
// 2j+1, as in single elimination); a round with as many is fed one to one (the losers bracket, where the other
// seat drops in from the winners bracket and is not drawn). Each box is centred on the boxes that feed it, so
// the lines meet exactly. The losers bracket sits under the winners bracket; the final stage follows both, the
// grand final halfway between the two pairings that feed it, its reset beside it.

import type { Round } from "@/lib/api";

/** Pixels. The two seat rows of a pairing, the caption line under it, and the gaps. */
export const SEAT_H = 28;
export const BOX_W = 208;
export const BOX_H = 2 * SEAT_H;
export const CAPTION_H = 24;
export const SLOT_GAP = 16;
export const COL_GAP = 40;
export const HEAD_H = 32;
export const STAGE_GAP = 32;
/** Vertical distance between first-round pairings, and horizontal distance between rounds. */
export const ROW_PITCH = BOX_H + CAPTION_H + SLOT_GAP;
export const COL_PITCH = BOX_W + COL_GAP;

export interface LaidBox {
  idx: number;
  /** Index into the tournament's `rounds`. */
  round: number;
  x: number;
  /** Top of the two seat rows; the caption is under them. */
  y: number;
}

export interface LaidHeading {
  /** Index into the tournament's `rounds`. */
  round: number;
  name: string;
  /** A live round: its pairings are held for the organisers to reveal. */
  held: boolean;
  x: number;
  y: number;
}

export interface LaidConnector {
  /** The pairing whose winner moves on, and the pairing it moves to. */
  from: number;
  to: number;
  /** An SVG path in the layout's pixels, on half pixels so a 1px stroke is sharp. */
  d: string;
}

export interface BracketLayout {
  width: number;
  height: number;
  boxes: LaidBox[];
  headings: LaidHeading[];
  connectors: LaidConnector[];
}

interface Placed {
  idx: number;
  round: number;
  col: number;
  /** Centre of the seat rows, in layout pixels. */
  cy: number;
}

/** Feeders of each pairing of `next`, by position in `prev`, or null when the counts do not follow a rule. */
function feedersOf(prevCount: number, nextCount: number, j: number): number[] | null {
  if (prevCount === 2 * nextCount) return [2 * j, 2 * j + 1];
  if (prevCount === nextCount) return [j];
  return null;
}

/** One stage: its rounds side by side from column 0, the first round's pairings one pitch apart from `top`. */
function layStage(rounds: { round: Round; index: number }[], top: number, feeds: [number, number][]): Placed[][] {
  const columns: Placed[][] = [];
  rounds.forEach(({ round, index }, col) => {
    const prev = columns[col - 1];
    const n = round.pairings.length;
    columns.push(
      round.pairings.map((p, j) => {
        let cy = top + j * ROW_PITCH + BOX_H / 2;
        const feeders = prev ? feedersOf(prev.length, n, j) : null;
        if (prev && feeders) {
          const from = feeders.map((f) => prev[f]!);
          cy = Math.round(from.reduce((s, f) => s + f.cy, 0) / from.length);
          for (const f of from) feeds.push([f.idx, p.idx]);
        } else if (prev && prev.length > 0) {
          // No rule links the two rounds: spread this one over the height of the one before.
          const first = prev[0]!.cy;
          const last = prev[prev.length - 1]!.cy;
          cy = n === 1 ? Math.round((first + last) / 2) : Math.round(first + ((last - first) * j) / (n - 1));
        }
        return { idx: p.idx, round: index, col, cy };
      }),
    );
  });
  return columns;
}

function bottomOf(columns: Placed[][]): number {
  let max = 0;
  for (const c of columns) for (const p of c) max = Math.max(max, p.cy + BOX_H / 2 + CAPTION_H);
  return max;
}

const half = (v: number) => v + 0.5;

function connectorPath(from: Placed, to: Placed): string {
  const x1 = from.col * COL_PITCH + BOX_W;
  const x2 = to.col * COL_PITCH;
  const xm = x2 - COL_GAP / 2;
  if (from.cy === to.cy) return `M${x1} ${half(from.cy)}H${x2}`;
  return `M${x1} ${half(from.cy)}H${half(xm)}V${half(to.cy)}H${x2}`;
}

/** The bracket of `rounds` (the tournament's, in its order). `liveRounds` marks the held rounds' headings. */
export function layoutBracket(rounds: readonly Round[], liveRounds: number): BracketLayout {
  const byStage = (stage: Round["stage"]) =>
    rounds.map((round, index) => ({ round, index })).filter((r) => r.round.stage === stage && r.round.pairings.length > 0);
  const winners = byStage("winners");
  const losers = byStage("losers");
  const finals = byStage("final");

  const feeds: [number, number][] = [];
  const headings: LaidHeading[] = [];
  const heading = (r: { round: Round; index: number }, col: number, y: number) =>
    headings.push({ round: r.index, name: r.round.name, held: r.round.from_end < liveRounds, x: col * COL_PITCH, y });

  const winnerCols = layStage(winners, HEAD_H, feeds);
  winners.forEach((r, col) => heading(r, col, 0));
  let bottom = winnerCols.length ? bottomOf(winnerCols) : 0;

  let loserCols: Placed[][] = [];
  if (losers.length) {
    const top = winnerCols.length ? bottom + STAGE_GAP : 0;
    loserCols = layStage(losers, top + HEAD_H, feeds);
    losers.forEach((r, col) => heading(r, col, top));
    bottom = bottomOf(loserCols);
  }

  // The final stage: fed by the last pairing of each other stage, then each final round by the one before.
  const finalCols: Placed[][] = [];
  let col = Math.max(winnerCols.length, loserCols.length);
  for (const r of finals) {
    const before = finalCols.at(-1);
    const from = before ? [before[0]!] : [winnerCols.at(-1)?.[0], loserCols.at(-1)?.[0]].filter((p): p is Placed => p !== undefined);
    const cy0 = from.length ? Math.round(from.reduce((s, f) => s + f.cy, 0) / from.length) : HEAD_H + BOX_H / 2;
    finalCols.push(
      r.round.pairings.map((p, j) => {
        if (j === 0) for (const f of from) feeds.push([f.idx, p.idx]);
        return { idx: p.idx, round: r.index, col, cy: cy0 + j * ROW_PITCH };
      }),
    );
    heading(r, col, 0);
    col++;
  }
  if (finalCols.length) bottom = Math.max(bottom, bottomOf(finalCols));

  const placed = [...winnerCols, ...loserCols, ...finalCols].flat();
  const at = new Map(placed.map((p) => [p.idx, p]));
  const columns = Math.max(col, 1);
  return {
    width: columns * COL_PITCH - COL_GAP,
    height: bottom,
    boxes: placed.map((p) => ({ idx: p.idx, round: p.round, x: p.col * COL_PITCH, y: p.cy - BOX_H / 2 })),
    headings,
    connectors: feeds.map(([from, to]) => ({ from, to, d: connectorPath(at.get(from)!, at.get(to)!) })),
  };
}

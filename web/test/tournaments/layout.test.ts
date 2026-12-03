import { describe, expect, it } from "vitest";
import { BOX_H, BOX_W, CAPTION_H, COL_GAP, COL_PITCH, HEAD_H, layoutBracket, ROW_PITCH, type BracketLayout } from "../../src/routes/tournaments/layout";
import { doubleRounds, fixture, singleRounds } from "./fixtures";

const box = (l: BracketLayout, idx: number) => l.boxes.find((b) => b.idx === idx)!;
const centre = (l: BracketLayout, idx: number) => box(l, idx).y + BOX_H / 2;
/** The numbers of an SVG path, in order. */
const coords = (d: string) => d.match(/-?\d+(\.\d+)?/g)!.map(Number);

/** Every connector starts at the right edge of its feeder, at its middle, and ends at the left edge of the
 * pairing it feeds, at its middle: the lines meet the boxes exactly. */
function expectLinesMeetBoxes(l: BracketLayout) {
  for (const c of l.connectors) {
    const from = box(l, c.from);
    const to = box(l, c.to);
    const n = coords(c.d);
    expect(n[0]).toBe(from.x + BOX_W);
    expect(n[1]).toBe(from.y + BOX_H / 2 + 0.5);
    expect(n.at(-1)).toBe(to.x);
    // The last vertical position reached is the target's middle.
    const ys = c.d.includes("V") ? Number(c.d.split("V")[1]!.split("H")[0]) : n[1];
    expect(ys).toBe(to.y + BOX_H / 2 + 0.5);
  }
}

function expectNoOverlap(l: BracketLayout) {
  for (const a of l.boxes)
    for (const b of l.boxes) {
      if (a === b || a.x !== b.x) continue;
      expect(Math.abs(a.y - b.y)).toBeGreaterThanOrEqual(BOX_H);
    }
}

describe("layoutBracket: single elimination of 8", () => {
  const t = fixture("single8-live2.running.public.json");
  const l = layoutBracket(t.rounds, t.live_rounds);

  it("puts the rounds in columns, left to right", () => {
    expect([0, 1, 2, 3].map((i) => box(l, i).x)).toEqual([0, 0, 0, 0]);
    expect([4, 5].map((i) => box(l, i).x)).toEqual([COL_PITCH, COL_PITCH]);
    expect(box(l, 6).x).toBe(2 * COL_PITCH);
    expect(l.width).toBe(3 * COL_PITCH - COL_GAP);
  });

  it("stacks the first round a pitch apart under the headings", () => {
    expect(box(l, 0).y).toBe(HEAD_H);
    expect(box(l, 3).y - box(l, 0).y).toBe(3 * ROW_PITCH);
  });

  it("centres each pairing on the two that feed it", () => {
    expect(centre(l, 4)).toBe((centre(l, 0) + centre(l, 1)) / 2);
    expect(centre(l, 5)).toBe((centre(l, 2) + centre(l, 3)) / 2);
    expect(centre(l, 6)).toBe((centre(l, 4) + centre(l, 5)) / 2);
  });

  it("draws one line from every pairing to the next, meeting the boxes", () => {
    expect(l.connectors.map((c) => [c.from, c.to])).toEqual([
      [0, 4],
      [1, 4],
      [2, 5],
      [3, 5],
      [4, 6],
      [5, 6],
    ]);
    expectLinesMeetBoxes(l);
  });

  it("marks the held rounds on their headings only", () => {
    expect(l.headings.map((h) => [h.name, h.held])).toEqual([
      ["Quarter-finals", false],
      ["Semi-finals", true],
      ["Final", true],
    ]);
  });

  it("is tall enough for every box", () => {
    for (const b of l.boxes) expect(b.y + BOX_H).toBeLessThanOrEqual(l.height);
    expectNoOverlap(l);
  });
});

describe("layoutBracket: single elimination of 6 with byes", () => {
  const t = fixture("single6.running.public.json");
  const l = layoutBracket(t.rounds, t.live_rounds);

  it("lays out the padded bracket of 8, byes included", () => {
    expect(l.boxes).toHaveLength(7);
    expect(l.connectors).toHaveLength(6);
    expect(centre(l, 4)).toBe((centre(l, 0) + centre(l, 1)) / 2);
    expectLinesMeetBoxes(l);
  });

  it("holds nothing", () => {
    expect(l.headings.every((h) => !h.held)).toBe(true);
  });
});

describe("layoutBracket: double elimination of 4", () => {
  const t = fixture("double4-live1.running.public.json");
  const l = layoutBracket(t.rounds, t.live_rounds);
  // idx: 0-1 winners round 1, 2 winners round 2, 3 losers round 1, 4 losers round 2, 5 grand final, 6 reset.

  it("puts the losers bracket under the winners bracket", () => {
    expect(box(l, 3).x).toBe(0);
    expect(box(l, 3).y).toBeGreaterThan(box(l, 1).y + BOX_H);
    expect(box(l, 4).x).toBe(COL_PITCH);
    const losersHeading = l.headings.find((h) => h.name === "Losers round 1")!;
    expect(losersHeading.y).toBe(box(l, 3).y - HEAD_H);
  });

  it("feeds the losers rounds one to one, at the same height", () => {
    expect(centre(l, 4)).toBe(centre(l, 3));
    expect(l.connectors.find((c) => c.from === 3)!.d).toMatch(/^M\d+ [\d.]+H\d+$/);
  });

  it("puts the grand final after both brackets, between their finals, and the reset beside it", () => {
    expect(box(l, 5).x).toBe(2 * COL_PITCH);
    expect(centre(l, 5)).toBe(Math.round((centre(l, 2) + centre(l, 4)) / 2));
    expect(box(l, 6).x).toBe(3 * COL_PITCH);
    expect(box(l, 6).y).toBe(box(l, 5).y);
  });

  it("draws the flow into the grand final and its reset, and nothing from winners to losers", () => {
    expect(l.connectors.map((c) => [c.from, c.to])).toEqual([
      [0, 2],
      [1, 2],
      [3, 4],
      [2, 5],
      [4, 5],
      [5, 6],
    ]);
    expectLinesMeetBoxes(l);
  });

  it("holds only the grand finals", () => {
    expect(l.headings.filter((h) => h.held).map((h) => h.name)).toEqual(["Grand final", "Grand final reset"]);
  });
});

describe("layoutBracket: larger fields", () => {
  for (const n of [16, 32]) {
    it(`single elimination of ${n}: one column per round, lines meeting, quickly`, () => {
      const rounds = singleRounds(n);
      const start = performance.now();
      const l = layoutBracket(rounds, 2);
      expect(performance.now() - start).toBeLessThan(20);
      expect(l.width).toBe(Math.log2(n) * COL_PITCH - COL_GAP);
      expect(l.height).toBe(HEAD_H + (n / 2 - 1) * ROW_PITCH + BOX_H + CAPTION_H);
      expect(l.connectors).toHaveLength(n - 2);
      expectLinesMeetBoxes(l);
      expectNoOverlap(l);
    });

    it(`double elimination of ${n}`, () => {
      const l = layoutBracket(doubleRounds(n), 1);
      const w = Math.log2(n);
      // Losers rounds outnumber winners rounds; the grand final and reset follow them.
      expect(l.width).toBe((2 * (w - 1) + 2) * COL_PITCH - COL_GAP);
      expectLinesMeetBoxes(l);
      expectNoOverlap(l);
    });
  }
});

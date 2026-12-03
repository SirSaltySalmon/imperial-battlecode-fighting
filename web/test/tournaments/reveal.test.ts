import { describe, expect, it } from "vitest";
import type { Tournament } from "../../src/lib/api";
import { diffReveal, NO_REVEAL } from "../../src/routes/tournaments/reveal";
import { fixture } from "./fixtures";
import { revealSemiFinal } from "./revealed";

const before = () => fixture<Tournament>("single8-live2.running.public.json");

describe("diffReveal", () => {
  it("plays nothing on the first response", () => {
    expect(diffReveal(undefined, before())).toBe(NO_REVEAL);
  });

  it("plays nothing when nothing was revealed", () => {
    expect(diffReveal(before(), before())).toBe(NO_REVEAL);
  });

  it("finds the sealed pairing that is now done, and the seat it fills", () => {
    const d = diffReveal(before(), revealSemiFinal(before()));
    expect([...d.pairings]).toEqual([4]);
    expect([...d.seats]).toEqual(["6:a"]);
  });

  it("counts a running pairing that finished", () => {
    const prev = fixture<Tournament>("single6.running.public.json");
    const next = structuredClone(prev);
    const p = next.rounds[0]!.pairings[1]!;
    Object.assign(p, { state: "done", revealed: true, winner: p.a, games_won: [2, 1], score: [100, 80], decided_by: "games" });
    expect([...diffReveal(prev, next).pairings]).toEqual([1]);
  });

  it("matches the fixture the screenshots use", () => {
    expect(revealSemiFinal(before())).toEqual(fixture("single8-live2.semi1-revealed.public.json"));
  });

  it("counts a held pairing queued, played and revealed between two responses", () => {
    const prev = before();
    Object.assign(prev.rounds[1]!.pairings[0]!, { state: "ready" });
    expect([...diffReveal(prev, revealSemiFinal(before())).pairings]).toEqual([4]);
  });

  it("fades in only the seats a revealed pairing filled", () => {
    const next = revealSemiFinal(before());
    // Another seat becomes known in the same response, but not from a reveal.
    Object.assign(next.rounds[2]!.pairings[0]!, { b: "tother", b_name: "other" });
    expect([...diffReveal(before(), next).seats]).toEqual(["6:a"]);
  });

  it("never replays a pairing that was already done", () => {
    const once = revealSemiFinal(before());
    expect(diffReveal(once, structuredClone(once))).toBe(NO_REVEAL);
  });

  it("ignores another tournament", () => {
    const other = { ...revealSemiFinal(before()), id: "tn9" };
    expect(diffReveal(before(), other)).toBe(NO_REVEAL);
  });
});

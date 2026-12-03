import { describe, expect, it } from "vitest";
import type { Tournament } from "../../src/lib/api";
import { untilText, bestOfText, championName, fieldText, gamesText, groupTournaments, progressText, whenOf } from "../../src/routes/tournaments/text";
import { fixture, list } from "./fixtures";

describe("groupTournaments", () => {
  it("puts running first, then upcoming with the locked one before the draft, then finished", () => {
    const groups = groupTournaments(list().tournaments);
    expect(groups.map((g) => [g.group, g.items.map((t) => t.name)])).toEqual([
      ["running", ["Live Finals"]],
      ["upcoming", ["Night bracket", "Spring open"]],
      ["finished", ["Practice cup"]],
    ]);
  });

  it("leaves out empty groups", () => {
    expect(groupTournaments([])).toEqual([]);
  });
});

describe("progressText", () => {
  it("names the rounds in play and counts public results", () => {
    expect(progressText(fixture("single8-live2.running.public.json"))).toBe("Semi-finals · 4 of 7 pairings decided");
  });

  it("does not count byes", () => {
    expect(progressText(fixture("single6.running.public.json"))).toBe("Quarter-finals, Semi-finals · 1 of 5 pairings decided");
  });
});

describe("words", () => {
  it("says best of, the field, the games won", () => {
    expect(bestOfText(3)).toBe("Best of 3");
    expect(bestOfText(1)).toBe("One game");
    expect(fieldText({ kind: "top", n: 8 })).toBe("The top 8 on the ladder");
    expect(fieldText({ kind: "list", team_ids: ["a"] })).toBe("1 chosen team");
    expect(gamesText(2)).toBe("2");
    expect(gamesText(1.5)).toBe("1.5");
  });

  it("names the champion once the tournament is finished", () => {
    expect(championName(fixture<Tournament>("single8-live2.finished.public.json"))).toBe("ram");
    expect(championName(fixture<Tournament>("single8-live2.running.public.json"))).toBeNull();
  });

  it("dates each state by the moment that matters", () => {
    const [draft, locked, running, finished] = list().tournaments;
    expect(whenOf(draft!)).toEqual({ label: "Created", at: draft!.created_at });
    expect(whenOf(locked!).label).toBe("Locked");
    expect(whenOf(running!).label).toBe("Started");
    expect(whenOf(finished!)).toEqual({ label: "Finished", at: finished!.finished_at });
  });
});

describe("untilText", () => {
  it("gives the time today and the date on another day", () => {
    const now = new Date(2026, 11, 3, 2, 0);
    expect(untilText(new Date(2026, 11, 3, 4, 0).toISOString(), now)).toBe("04:00");
    expect(untilText(new Date(2026, 11, 4, 9, 30).toISOString(), now)).toBe("2026-12-04 09:30");
  });
});

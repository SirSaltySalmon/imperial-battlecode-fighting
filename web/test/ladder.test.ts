import { describe, expect, it } from "vitest";
import type { LadderRow, Match } from "../src/lib/api";
import { groupSeries } from "../src/lib/format";
import { bandRows, filterRows, pageSeries, kindLabel, nameFromMatches, ordinal, recordDashes, resultText, seriesFrom } from "../src/routes/ladder/logic";

function row(over: Partial<LadderRow>): LadderRow {
  return { rank: 1, team_id: "t1", team_name: "ram", rating: 1500, tier: "Diamond", provisional: false, games: 3, wins: 2, losses: 1, draws: 0, series: 1, ...over };
}

/** A ladder in rating order: some ratings tie, some teams are provisional, nine tiers in equal bands. */
function bigLadder(n: number): LadderRow[] {
  const tiers = ["Radiant", "Immortal", "Ascendant", "Diamond", "Platinum", "Gold", "Silver", "Bronze", "Iron"];
  let rating = 2010;
  return Array.from({ length: n }, (_, i) => {
    if (i > 0 && i % 17 !== 0) rating -= 4 + ((i * 7) % 5);
    const provisional = i % 23 === 7;
    return row({ rank: i + 1, team_id: `t${i}`, rating, provisional, tier: provisional ? null : tiers[Math.floor((i * tiers.length) / n)]! });
  });
}

function game(over: Partial<Match> & Pick<Match, "series_id" | "index" | "outcome">): Match {
  return {
    match_id: `${over.series_id}-${over.index}`,
    kind: "ranked",
    map: null,
    seed: 1,
    bot_a: { team_id: "me", name: "Quorum" },
    bot_b: { team_id: "op", name: "gyro" },
    state: "done",
    winner: null,
    winner_team: null,
    score: null,
    ticks: 10,
    replay_url: null,
    verified: true,
    created_at: "2026-12-01T10:00:00Z",
    finished_at: "2026-12-01T10:01:00Z",
    ...over,
  };
}

describe("ordinal", () => {
  it("uses the right suffix, teens included", () => {
    expect([1, 2, 3, 4, 11, 12, 13, 21, 22, 23, 101, 111, 112, 113, 200].map(ordinal)).toEqual([
      "1st", "2nd", "3rd", "4th", "11th", "12th", "13th", "21st", "22nd", "23rd", "101st", "111th", "112th", "113th", "200th",
    ]);
  });
});

describe("recordDashes", () => {
  it("is wins, losses, draws with en dashes", () => {
    expect(recordDashes({ wins: 14, losses: 1, draws: 0 })).toBe("14–1–0");
  });
});

describe("filterRows", () => {
  const rows = [row({ team_name: "Quorum" }), row({ team_id: "t2", team_name: "siphon" }), row({ team_id: "t3", team_name: "gyro" })];
  it("matches part of a name, ignoring case and outer space", () => {
    expect(filterRows(rows, "  QUO ").map((r) => r.team_name)).toEqual(["Quorum"]);
    expect(filterRows(rows, "o").map((r) => r.team_name)).toEqual(["Quorum", "siphon", "gyro"]);
  });
  it("keeps every row for an empty query, and none for no match", () => {
    expect(filterRows(rows, "")).toHaveLength(3);
    expect(filterRows(rows, "zzz")).toEqual([]);
  });
});

describe("bandRows", () => {
  it("starts a band where the tier changes", () => {
    const bands = bandRows([
      row({ team_id: "a", tier: "Radiant" }),
      row({ team_id: "b", tier: "Radiant" }),
      row({ team_id: "c", tier: "Gold" }),
    ]);
    expect(bands.map((b) => [b.tier, b.rows.map((r) => r.team_id)])).toEqual([
      ["Radiant", ["a", "b"]],
      ["Gold", ["c"]],
    ]);
  });
  it("keeps a provisional row in the band it sits in", () => {
    const bands = bandRows([
      row({ team_id: "a", tier: "Radiant" }),
      row({ team_id: "p", tier: null, provisional: true }),
      row({ team_id: "b", tier: "Radiant" }),
    ]);
    expect(bands).toHaveLength(1);
    expect(bands[0]!.rows.map((r) => r.team_id)).toEqual(["a", "p", "b"]);
  });
  it("puts provisional rows above the first settled team in a band without a label", () => {
    const bands = bandRows([row({ team_id: "p", tier: null, provisional: true }), row({ team_id: "a", tier: "Gold" })]);
    expect(bands.map((b) => b.tier)).toEqual([null, "Gold"]);
  });
  it("loses no row of a 200-team ladder and labels each tier once", () => {
    const rows = bigLadder(200);
    const bands = bandRows(rows);
    expect(bands.flatMap((b) => b.rows)).toEqual(rows);
    const tiers = bands.map((b) => b.tier);
    expect(new Set(tiers).size).toBe(tiers.length);
  });
});

describe("seriesFrom", () => {
  it("reads a series from either side, whichever side the team started on", () => {
    // Quorum is side A in game 1 and side B in game 2; it wins both.
    const games = [
      game({ series_id: "s", index: 1, outcome: "a" }),
      game({ series_id: "s", index: 2, outcome: "b", bot_a: { team_id: "op", name: "gyro" }, bot_b: { team_id: "me", name: "Quorum" } }),
    ];
    const [s] = groupSeries(games);
    expect(seriesFrom(s!, "me")).toMatchObject({ opponent: { team_id: "op" }, own: 2, other: 0, result: "won" });
    expect(seriesFrom(s!, "op")).toMatchObject({ opponent: { team_id: "me" }, own: 0, other: 2, result: "lost" });
  });
  it("is playing while a game is not done, and drew on a level score", () => {
    const [open] = groupSeries([game({ series_id: "s", index: 1, outcome: "a" }), game({ series_id: "s", index: 2, outcome: null, state: "running" })]);
    expect(seriesFrom(open!, "me").result).toBe("playing");
    const [level] = groupSeries([game({ series_id: "t", index: 1, outcome: "a" }), game({ series_id: "t", index: 2, outcome: "b" })]);
    expect(seriesFrom(level!, "me").result).toBe("drew");
  });
});

describe("resultText", () => {
  it("says the result in words, own score first", () => {
    expect(resultText({ result: "won", own: 2, other: 1, draws: 0 })).toBe("Won 2–1");
    expect(resultText({ result: "lost", own: 0, other: 3, draws: 0 })).toBe("Lost 0–3");
    expect(resultText({ result: "drew", own: 1, other: 1, draws: 1 })).toBe("Drew 1–1, 1 drawn");
    expect(resultText({ result: "playing", own: 1, other: 0, draws: 0 })).toBe("Playing, 1–0");
  });
});

describe("kindLabel", () => {
  it("calls an unranked series a scrim", () => {
    expect(["ranked", "unranked", "tournament", "other"].map(kindLabel)).toEqual(["Ranked", "Scrim", "Tournament", "other"]);
  });
});

describe("nameFromMatches", () => {
  it("finds the team on either side, or nothing", () => {
    const m = [game({ series_id: "s", index: 1, outcome: "a" })];
    expect(nameFromMatches(m, "op")).toBe("gyro");
    expect(nameFromMatches(m, "me")).toBe("Quorum");
    expect(nameFromMatches(m, "x")).toBeNull();
  });
});

describe("pageSeries", () => {
  const page = [
    game({ series_id: "s3", index: 1, outcome: "a" }),
    game({ series_id: "s3", index: 0, outcome: "a" }),
    game({ series_id: "s2", index: 0, outcome: "b" }),
    game({ series_id: "s1", index: 2, outcome: "a" }),
  ];
  it("leaves the last series, which may go on, for the next page", () => {
    const p = pageSeries(page, "s1-2");
    expect(p.series.map((s) => s.series_id)).toEqual(["s3", "s2"]);
    expect(p.next).toBe("s2-0");
  });
  it("keeps every series on the last page", () => {
    expect(pageSeries(page, null).series.map((s) => s.series_id)).toEqual(["s3", "s2", "s1"]);
  });
  it("keeps a page that is a single series", () => {
    const one = page.slice(0, 2);
    expect(pageSeries(one, "s3-0")).toMatchObject({ next: "s3-0" });
    expect(pageSeries(one, "s3-0").series).toHaveLength(1);
  });
});

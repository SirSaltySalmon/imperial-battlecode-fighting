import { describe, expect, it } from "vitest";
import type { LadderRow, TeamInfo, TournamentList, TournamentSummary } from "../src/lib/api";
import type { SeriesSummary } from "../src/lib/format";
import {
  attention,
  currentTournament,
  fieldText,
  kindLabel,
  parseLanguage,
  seriesResultText,
  setupCommand,
  standing,
  starterBot,
  stateWord,
  untilText,
  winRateText,
} from "../src/routes/home/logic";

const NOW = Date.parse("2026-12-03T12:00:00Z");

const okTeam: TeamInfo = {
  team_id: "t1",
  name: "Quorum",
  live_submission: "sub1",
  live_status: "ok",
  invalid_reason: null,
  invalid_since: null,
  grace_until: null,
};

function tournament(id: string, status: TournamentSummary["status"], created_at: string): TournamentSummary {
  return {
    id,
    name: id,
    format: "single",
    status,
    field: { kind: "all" },
    winner: null,
    games: 3,
    live_rounds: 0,
    created_at,
    locked_at: null,
    started_at: null,
    finished_at: null,
  };
}

const list = (ts: TournamentSummary[], paused: string | null = null): TournamentList => ({ tournaments: ts, ranked_paused_until: paused });

function row(rank: number, team_id = `t${rank}`): LadderRow {
  return { rank, team_id, team_name: team_id, rating: 2000 - rank, tier: "Gold", provisional: false, games: 10, wins: 6, losses: 3, draws: 1, series: 5 };
}

describe("attention", () => {
  it("is empty when the live version is fine and nothing is paused", () => {
    expect(attention(okTeam, list([]), NOW)).toEqual([]);
  });

  it("asks for a live version when there is none", () => {
    expect(attention({ ...okTeam, live_submission: null, live_status: null }, undefined, NOW)).toEqual([{ kind: "no-live" }]);
  });

  it("reports an invalid live version with its reason and whether its grace time is over", () => {
    const grace = { ...okTeam, live_status: "grace", invalid_reason: "bad import", grace_until: "2026-12-04T00:00:00Z" };
    expect(attention(grace, undefined, NOW)).toEqual([{ kind: "invalid", reason: "bad import", graceUntil: "2026-12-04T00:00:00Z", expired: false }]);
    // The server's word counts, not this machine's clock.
    expect(attention({ ...grace, live_status: "invalid" }, undefined, NOW)[0]).toMatchObject({ expired: true });
  });

  it("falls back to the status when the server gives no reason", () => {
    expect(attention({ ...okTeam, live_status: "invalid" }, undefined, NOW)[0]).toMatchObject({ reason: "invalid" });
  });

  it("says ranked play is paused only while the pause lasts, naming the running tournament", () => {
    const running = tournament("tn1", "running", "2026-12-02T00:00:00Z");
    const paused = attention(okTeam, list([tournament("tn0", "draft", "2026-12-03T00:00:00Z"), running], "2026-12-03T13:00:00Z"), NOW);
    expect(paused).toEqual([{ kind: "paused", until: "2026-12-03T13:00:00Z", tournament: running }]);
    expect(attention(okTeam, list([running], "2026-12-03T11:00:00Z"), NOW)).toEqual([]);
  });

  it("lists a team problem before the pause", () => {
    const kinds = attention({ ...okTeam, live_submission: null }, list([], "2026-12-03T13:00:00Z"), NOW).map((a) => a.kind);
    expect(kinds).toEqual(["no-live", "paused"]);
  });
});

describe("standing", () => {
  const ladder = [1, 2, 3, 4, 5, 6, 7].map((r) => row(r));

  it("gives the row and two teams each side", () => {
    const s = standing(ladder, "t4");
    expect(s.row?.rank).toBe(4);
    expect(s.nearby.map((r) => r.rank)).toEqual([2, 3, 4, 5, 6]);
  });

  it("keeps five rows at either end of the ladder", () => {
    expect(standing(ladder, "t1").nearby.map((r) => r.rank)).toEqual([1, 2, 3, 4, 5]);
    expect(standing(ladder, "t7").nearby.map((r) => r.rank)).toEqual([3, 4, 5, 6, 7]);
  });

  it("copes with a short ladder and a team not on it", () => {
    expect(standing(ladder.slice(0, 2), "t2").nearby).toHaveLength(2);
    expect(standing(ladder, "nope")).toEqual({ row: null, nearby: [] });
  });
});

describe("currentTournament", () => {
  it("prefers running, then locked, then the newest draft, and never a finished one", () => {
    const d1 = tournament("d1", "draft", "2026-12-01T00:00:00Z");
    const d2 = tournament("d2", "draft", "2026-12-02T00:00:00Z");
    const l = tournament("l", "locked", "2026-11-01T00:00:00Z");
    const r = tournament("r", "running", "2026-10-01T00:00:00Z");
    const f = tournament("f", "finished", "2026-12-03T00:00:00Z");
    expect(currentTournament(list([d1, l, r, f]))?.id).toBe("r");
    expect(currentTournament(list([d1, l, f]))?.id).toBe("l");
    expect(currentTournament(list([d1, d2, f]))?.id).toBe("d2");
    expect(currentTournament(list([f]))).toBeNull();
    expect(currentTournament(undefined)).toBeNull();
  });
});

describe("seriesResultText", () => {
  const s = (wins_a: number, wins_b: number, draws = 0, state = "done"): SeriesSummary => ({
    series_id: "s1",
    kind: "ranked",
    team_a: { team_id: "t1", name: "a" },
    team_b: { team_id: "t2", name: "b" },
    wins_a,
    wins_b,
    draws,
    state,
    when: "2026-12-03T00:00:00Z",
    matches: [],
  });

  it("reads from the team's own side", () => {
    expect(seriesResultText(s(2, 1), "t1")).toEqual({ word: "Won", score: "2–1", decided: true });
    expect(seriesResultText(s(2, 1), "t2")).toEqual({ word: "Lost", score: "1–2", decided: true });
    expect(seriesResultText(s(1, 1, 1), "t2")).toEqual({ word: "Drew", score: "1–1, 1 drawn", decided: true });
  });

  it("gives the state while the series is not done", () => {
    expect(seriesResultText(s(1, 0, 0, "leased"), "t1")).toMatchObject({ word: "Playing", decided: false });
    expect(seriesResultText(s(0, 0, 0, "queued"), "t1").word).toBe("Queued");
  });
});

describe("words", () => {
  it("names states, kinds and fields", () => {
    expect(stateWord("dead")).toBe("Failed");
    expect(stateWord("odd")).toBe("Odd");
    expect(kindLabel("unranked")).toBe("Scrim");
    expect(kindLabel("ranked")).toBe("Ranked");
    expect(fieldText({ field: { kind: "top", n: 8 } })).toBe("The top 8 of the ladder");
    expect(fieldText({ field: { kind: "list", team_ids: ["a", "b"] } })).toBe("2 invited teams");
  });

  it("counts a draw as half a win", () => {
    expect(winRateText({ wins: 6, draws: 1, games: 10 })).toBe("65 % of 10 games");
    expect(winRateText({ wins: 1, draws: 0, games: 1 })).toBe("100 % of 1 game");
    expect(winRateText({ wins: 0, draws: 0, games: 0 })).toBeNull();
  });

  it("says how long until a time", () => {
    expect(untilText("2026-12-03T13:20:00Z", NOW)).toBe("in 1 h 20 min");
    expect(untilText("2026-12-03T11:00:00Z", NOW)).toBe("now");
  });
});

describe("quick start", () => {
  it("defaults to Rust", () => {
    expect(parseLanguage(null)).toBe("rust");
    expect(parseLanguage("go")).toBe("rust");
    expect(parseLanguage("cpp")).toBe("cpp");
  });

  it("names each language's starter bot and passes the language to setup.sh", () => {
    expect(starterBot("rust")).toBe("bots/rust-starter");
    expect(starterBot("cpp")).toBe("bots/cpp-starter");
    expect(starterBot("python")).toBe("bots/py-starter");
    expect(setupCommand("python")).toContain("\n./setup.sh python ");
    expect(setupCommand("cpp")).toContain("setup.cmd cpp");
    expect(setupCommand("rust")).toMatch(/^git clone https:\/\/github\.com\/SirSaltySalmon\/ibc-fighting-template\n/);
  });
});

describe("untilText in days", () => {
  it("counts days past two", () => {
    expect(untilText("2026-12-31T12:00:00Z", Date.parse("2026-12-03T12:00:00Z"))).toBe("in 28 days");
    expect(untilText("2026-12-06T11:00:00Z", Date.parse("2026-12-03T12:00:00Z"))).toBe("in 2 days");
  });
});

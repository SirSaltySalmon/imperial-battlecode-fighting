import { describe, expect, it } from "vitest";
import { ApiError, type LadderRow, type Match } from "../src/lib/api";
import { groupSeries } from "../src/lib/format";
import { dailyQuota, exactTeam, filterTeams, isActive, maxGames, seriesState, opponentOf, refusal, resultWord, stateWord } from "../src/routes/scrims/model";

function row(team_id: string, team_name: string, rank: number): LadderRow {
  return { rank, team_id, team_name, rating: 1500, tier: null, provisional: false, games: 0, wins: 0, losses: 0, draws: 0 };
}

const ladder = [row("t1", "Quorum", 1), row("t2", "gyro", 2), row("t3", "Ram Gyrate", 3), row("t4", "siphon", 4)];

function game(index: number, state: string, outcome: Match["outcome"]): Match {
  return {
    match_id: `m${index}`,
    series_id: "s1",
    index,
    kind: "unranked",
    map: null,
    seed: 1,
    bot_a: { team_id: "me", name: "Mine" },
    bot_b: { team_id: "t2", name: "gyro" },
    state,
    winner: null,
    winner_team: null,
    outcome,
    score: null,
    ticks: null,
    replay_url: null,
    verified: false,
    created_at: "2026-12-03T10:00:00Z",
    finished_at: null,
  };
}

describe("filterTeams", () => {
  it("leaves out your own team and puts names that start with the query first", () => {
    expect(filterTeams(ladder, "gyr", "t1").map((r) => r.team_id)).toEqual(["t2", "t3"]);
    expect(filterTeams(ladder, "", "t1").map((r) => r.team_id)).toEqual(["t2", "t3", "t4"]);
    expect(filterTeams(ladder, "QUO", "t1")).toEqual([]);
    expect(filterTeams(ladder, "", null, 2)).toHaveLength(2);
  });
  it("picks a team typed in full, in any case", () => {
    expect(exactTeam(ladder, " GYRO ", "t1")?.team_id).toBe("t2");
    expect(exactTeam(ladder, "gyr", "t1")).toBeNull();
    expect(exactTeam(ladder, "quorum", "t1")).toBeNull();
  });
});

describe("limits", () => {
  it("defaults to 1–5 games and no known quota", () => {
    expect(maxGames(undefined)).toBe(5);
    expect(maxGames({ scenarios: "none", max_scrim_games: 7 } as never)).toBe(7);
    expect(dailyQuota({ scenarios: "none" })).toBeNull();
    expect(dailyQuota({ scenarios: "none", unranked_daily_games: 100 } as never)).toBe(100);
  });
});

describe("refusal", () => {
  it("names the quota and the rate limit", () => {
    const quota = refusal(new ApiError(429, "quota_exceeded", "99 of 100 used", 90), "gyro", true);
    expect(quota.title).toBe("Daily scrim quota used up");
    expect(quota.detail).toBe("99 of 100 used. Try again in 2 min.");
    expect(refusal(new ApiError(429, "rate_limited", "slow down", null), "gyro", true).title).toBe("Too many requests");
  });
  it("tells which side has no live version", () => {
    const e = new ApiError(409, "no_live_submission", 'team "x" has no live submission', null);
    expect(refusal(e, "gyro", false)).toMatchObject({ title: "Your team has no live version", link: { to: "/submissions" } });
    expect(refusal(e, "gyro", true).title).toBe("gyro has no live version");
  });
  it("falls back to the server's words", () => {
    expect(refusal(new ApiError(400, "bad_request", "a team cannot play itself", null), "x", true)).toEqual({
      title: "The scrim was not created",
      detail: "a team cannot play itself",
    });
    expect(refusal(new ApiError(404, "not_found", "no team", null), "x", true).title).toBe("Not found");
  });
});

describe("series", () => {
  it("is active while a game is queued or playing", () => {
    const [running] = groupSeries([game(0, "done", "a"), game(1, "running", null)]);
    const [done] = groupSeries([game(0, "done", "a"), game(1, "done", "b"), game(2, "done", "a")]);
    const [dead] = groupSeries([game(0, "dead", null)]);
    expect(isActive(running!)).toBe(true);
    expect(isActive(done!)).toBe(false);
    expect(isActive(dead!)).toBe(false);
    const [failedFirst] = groupSeries([game(0, "dead", null), game(1, "queued", null)]);
    expect(isActive(failedFirst!)).toBe(true);
    expect(seriesState(failedFirst!)).toBe("queued");
    expect(stateWord("leased").word).toBe("Playing");
    expect(stateWord("dead")).toEqual({ word: "Failed", tone: "bad" });
    expect(resultWord(done!, "me")).toBe("Won");
    expect(resultWord(done!, "t2")).toBe("Lost");
    expect(resultWord(running!, "me")).toBe("");
    expect(opponentOf(done!, "me").team_id).toBe("t2");
    expect(opponentOf(done!, "t2").team_id).toBe("me");
  });
});

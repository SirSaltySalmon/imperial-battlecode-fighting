import { describe, expect, it } from "vitest";
import { ApiError, type Member } from "@/lib/api";
import { createErrorText, joinErrorText, leaveConsequences, normaliseJoinCode, sortMembers, teamNameProblem } from "@/routes/team/logic";

const m = (user_id: string, display_name: string, role: Member["role"] = "member"): Member => ({ user_id, display_name, role });

describe("teamNameProblem", () => {
  it("accepts the server's alphabet up to 40 characters", () => {
    expect(teamNameProblem("Quorum")).toBeNull();
    expect(teamNameProblem("a.b-c_1")).toBeNull();
    expect(teamNameProblem("x".repeat(40))).toBeNull();
  });
  it("refuses empty, long and spaced names", () => {
    expect(teamNameProblem("")).toMatch(/name/);
    expect(teamNameProblem("x".repeat(41))).toMatch(/41 characters/);
    expect(teamNameProblem("two words")).toMatch(/no spaces/);
    expect(teamNameProblem("équipe")).toMatch(/Only letters/);
  });
});

describe("error text", () => {
  it("names the field's problem by code", () => {
    expect(createErrorText(new ApiError(409, "team_exists", "a team named \"x\" already exists", null), "x")).toMatch(/already exists/);
    expect(createErrorText(new ApiError(403, "team_limit", "limit", null), "x")).toMatch(/at most 3 teams/);
    expect(joinErrorText(new ApiError(404, "not_found", "no team has this join code", null))).toMatch(/No team has this join code/);
    expect(joinErrorText(new ApiError(409, "team_full", 'team "q" already has 4 members', null))).toMatch(/^Team "q" already has 4 members, the most/);
  });
  it("falls back to the server's message", () => {
    expect(createErrorText(new ApiError(400, "bad_request", "team name must be 1..=40", null), "x")).toBe("team name must be 1..=40");
  });
});

describe("members", () => {
  it("puts the owner first, then you, then by name", () => {
    const sorted = sortMembers([m("3", "Zed"), m("2", "Bea"), m("1", "Ann", "owner"), m("4", "Cy")], "3");
    expect(sorted.map((x) => x.display_name)).toEqual(["Ann", "Zed", "Bea", "Cy"]);
  });
  it("normalises join codes", () => {
    expect(normaliseJoinCode("  abcd123xyz ")).toBe("ABCD123XYZ");
  });
});

describe("leaveConsequences", () => {
  it("says the token goes and the others stay", () => {
    const lines = leaveConsequences("Quorum", [m("1", "Ann", "owner"), m("2", "Bea")], "1");
    expect(lines.join(" ")).toMatch(/token is replaced/);
    expect(lines.join(" ")).toMatch(/other member stays/);
  });
  it("tells the last member the team stays empty", () => {
    expect(leaveConsequences("Quorum", [m("1", "Ann", "owner")], "1").join(" ")).toMatch(/last member/);
  });
});
